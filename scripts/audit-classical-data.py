"""Download bounded public samples and measure their structure; does not build app data.

Run with Python 3.10+. All original bytes remain in artifacts/classical-data-audit/raw.
Dictionary records are measured without rewriting definitions or converting characters.
"""

from __future__ import annotations

import concurrent.futures
import gzip
import hashlib
import json
import lzma
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "artifacts" / "classical-data-audit"
RAW = OUT / "raw"
MAX_FILE_BYTES = 40 * 1024 * 1024
HEADERS = {"User-Agent": "Shihetan-classical-source-audit/1.0"}
REPOSITORIES = {
    "poetry": ("chinese-poetry/chinese-poetry", "b8594f81a89752241442f2ce267d6f66f96704ee"),
    "moe": ("g0v/moedict-data", "a6dc997417507eb510fc29822bc514de2c92728c"),
    "cow": ("omwn/omw-data", "406bf83b3c507a3d1f26e88252d5d66893fd36bf"),
    "peiwen": ("kanripo/KR3k0059", "c1beb4face831f092bb20d5e4a1abb20ea2d891e"),
}


def download(url: str, name: str) -> tuple[bytes, dict]:
    target = RAW / name
    receipt = RAW / (name + ".source.json")
    if target.exists() and receipt.exists():
        meta = json.loads(receipt.read_text("utf-8"))
        content = target.read_bytes()
        if meta["url"] == url and hashlib.sha256(content).hexdigest() == meta["sha256"]:
            return content, meta
    error = None
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(request, timeout=35) as response:
                content = response.read(MAX_FILE_BYTES + 1)
            if len(content) > MAX_FILE_BYTES:
                raise ValueError("Sample exceeds the 40 MiB per-file cap")
            meta = {"url": url, "file": str(target.relative_to(ROOT)).replace("\\", "/"),
                    "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest(),
                    "downloadedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
            receipt.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", "utf-8")
            return content, meta
        except Exception as caught:
            error = caught
            if attempt < 2:
                time.sleep(1)
    raise RuntimeError(f"{name}: {error}")


def tree(name: str) -> dict:
    repo, ref = REPOSITORIES[name]
    raw, receipt = download(f"https://api.github.com/repos/{repo}/git/trees/{ref}?recursive=1",
                            name + "-tree.json")
    data = json.loads(raw)
    if data.get("truncated"):
        raise ValueError("Git tree is incomplete")
    return {"repository": repo, "revision": data["sha"], "files": data["tree"], "receipt": receipt}


def repo_file(info: dict, path: str, name: str):
    url = f"https://raw.githubusercontent.com/{info['repository']}/{info['revision']}/" + urllib.parse.quote(path)
    return download(url, name)


def inspect_poetry(info: dict) -> dict:
    # Whitelist actual poem records. strains/, rank/ and error/ have similar names.
    selected = [("全唐诗/poet.tang.0.json", "poetry-tang-sample.json"),
                ("全唐诗/poet.song.0.json", "poetry-song-sample.json"),
                ("宋词/ci.song.0.json", "poetry-ci-sample.json")]
    available = {file["path"] for file in info["files"] if file["type"] == "blob"}
    result = {"revision": info["revision"], "sampleFiles": [], "sampleRecords": 0,
              "warning": "Sample record count is not the full corpus or a count of independent expressions."}
    for path, filename in selected:
        if path not in available:
            raise ValueError("Missing canonical poem sample: " + path)
        raw, receipt = repo_file(info, path, filename)
        data = json.loads(raw)
        if not isinstance(data, list) or not all(isinstance(item.get("paragraphs"), list) and item.get("author") for item in data):
            raise ValueError("Poetry sample has no source text or author: " + path)
        result["sampleFiles"].append({"path": path, "records": len(data),
                                      "recordFields": sorted(data[0]) if data else [], "receipt": receipt})
        result["sampleRecords"] += len(data)
    _, notice = repo_file(info, "LICENSE", "poetry-LICENSE.txt")
    result["licenseReceipt"] = notice
    result["excludedAuxiliaryPaths"] = ["strains/", "rank/", "全唐诗/error/"]
    groups = defaultdict(lambda: {"files": 0, "bytes": 0})
    for file in info["files"]:
        if file["type"] == "blob" and file["path"].endswith(".json"):
            group = file["path"].split("/")[0]
            groups[group]["files"] += 1
            groups[group]["bytes"] += file.get("size", 0)
    result["repositoryJsonGroups"] = dict(groups)
    return result


def inspect_moe(info: dict) -> dict:
    raw, receipt = repo_file(info, "dict-revised.json.xz", "moe-dict-revised.json.xz")
    # Cap expanded input too. Use the JSON original without normalizing any entry text.
    decompressor = lzma.LZMADecompressor()
    decoded = decompressor.decompress(raw, max_length=160 * 1024 * 1024)
    if not decompressor.eof:
        raise ValueError("Expanded MOE source exceeds audit cap")
    data = json.loads(decoded)
    field_counts = Counter()
    title_fields = Counter()
    readings = senses = citations = synonym_fields = synonym_items = 0
    for entry in data:
        title_fields.update(entry.keys())
        for reading in entry.get("heteronyms", []):
            readings += 1
            for sense in reading.get("definitions", []):
                senses += 1
                field_counts.update(sense.keys())
                citations += len(sense.get("quote", []))
                if sense.get("synonyms"):
                    synonym_fields += 1
                    synonym_items += len(re.split(r"[、,，;；]", sense["synonyms"]))
    probes = ["歸", "念", "故人", "歸舟", "薄暮", "相思", "懷人", "明月", "回來", "思念", "還"]
    probe_result = []
    for word in probes:
        entries = [entry for entry in data if entry.get("title") == word]
        probe_result.append({"query": word, "entries": len(entries),
                             "readings": sum(len(entry.get("heteronyms", [])) for entry in entries),
                             "senses": sum(len(reading.get("definitions", [])) for entry in entries for reading in entry.get("heteronyms", [])),
                             "quotes": sum(len(sense.get("quote", [])) for entry in entries for reading in entry.get("heteronyms", []) for sense in reading.get("definitions", []))})
    _, readme = repo_file(info, "README.md", "moe-README.txt")
    _, notice = download("https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/reviseddict_10312.pdf", "moe-original-use-notice.pdf")
    return {"revision": info["revision"], "receipt": receipt, "readmeReceipt": readme,
            "licenseReceipt": notice, "decodedBytes": len(decoded), "entries": len(data),
            "distinctTitles": len({entry.get("title") for entry in data}),
            "singleCharacterTitles": len({entry.get("title") for entry in data if len(entry.get("title", "")) == 1}),
            "readings": readings, "senses": senses, "quoteItems": citations,
            "synonymFields": synonym_fields, "synonymItemsBeforeDeduplication": synonym_items,
            "entryFieldCounts": dict(title_fields), "senseFieldCounts": dict(field_counts),
            "probes": probe_result,
            "warning": "All-dictionary totals include modern and specialist vocabulary. Synonym counts are not disambiguated replacement pairs. Upstream text must remain unmodified, including traditional characters."}


def inspect_cow(info: dict) -> dict:
    raw, receipt = repo_file(info, "wns/cow/wn-data-cmn.tab", "cow-wn-data-cmn.tab")
    groups = defaultdict(set)
    words = set()
    rows = 0
    for line in raw.decode("utf-8-sig").splitlines():
        if line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) == 3 and parts[1] == "cmn:lemma":
            groups[parts[0]].add(parts[2])
            words.add(parts[2])
            rows += 1
    _, notice = repo_file(info, "wns/cow/LICENSE", "cow-LICENSE.txt")
    return {"revision": info["revision"], "receipt": receipt, "licenseReceipt": notice,
            "lemmaRows": rows, "distinctWords": len(words), "synsets": len(groups),
            "multiWordSynsets": sum(len(group) > 1 for group in groups.values()),
            "warning": "Modern lexical-semantic groups; not a classical dictionary or proof that all group members can replace each other in a sentence."}


def inspect_peiwen(info: dict) -> dict:
    raw, receipt = repo_file(info, "KR3k0059_002.txt", "peiwen-volume-sample.txt")
    text = raw.decode("utf-8-sig")
    return {"revision": info["revision"], "receipt": receipt, "sampleCharacters": len(text),
            "repositoryTextFiles": sum(file["type"] == "blob" and file["path"].endswith(".txt") for file in info["files"]),
            "repositoryRootLicenseFiles": [file["path"] for file in info["files"] if "/" not in file["path"] and re.search(r"license|copyright|copying", file["path"], re.I)],
            "warning": "Ancient lexicographic source worth exploring; edition/permissions and entry parsing are not yet cleared for redistribution. Not an approved app dataset."}


def inspect_intersection(results: dict) -> dict:
    """Measure literal coverage, without asserting segmentation or sense agreement."""
    data = json.loads(lzma.decompress((RAW / "moe-dict-revised.json.xz").read_bytes()))
    han = r"[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U0003134f]"
    heads = {entry["title"] for entry in data
             if 1 <= len(entry.get("title", "")) <= 8 and re.fullmatch(han + "+", entry["title"])}
    found = Counter()
    per_file = []
    for sample in results["sources"]["poetry"]["sampleFiles"]:
        poems = json.loads((ROOT / sample["receipt"]["file"]).read_text("utf-8"))
        local = set()
        for poem in poems:
            for paragraph in poem["paragraphs"]:
                for segment in re.findall(han + "+", paragraph):
                    for start in range(len(segment)):
                        for size in range(1, min(8, len(segment) - start) + 1):
                            text = segment[start:start + size]
                            if text in heads:
                                found[text] += 1
                                local.add(text)
        per_file.append({"path": sample["path"], "distinctDictionaryHeads": len(local),
                         "multiCharacterHeads": sum(len(text) > 1 for text in local)})
    existing = set()
    path = ROOT / "data" / "dictionaries" / "cedict.txt.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as stream:
            for line in stream:
                match = re.match(r"^(\S+) (\S+) \[", line)
                if match:
                    existing.update(match.groups())
    multi = {text for text in found if len(text) > 1}
    return {"method": "Exact traditional-character dictionary-head occurrence inside Han runs; lengths 1-8; overlapping occurrences included.",
            "distinctHeadsInSamples": len(found), "singleCharacterHeads": sum(len(text) == 1 for text in found),
            "multiCharacterHeads": len(multi),
            "multiCharacterHeadsAbsentFromCurrentCedictByExactSpelling": len(multi - existing) if existing else None,
            "perSample": per_file,
            "warning": "Literal occurrence is not validated word segmentation, a count of classical senses, or proof of safe substitution. No conversion or changes to source dictionary text were made."}


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    RAW.mkdir(parents=True, exist_ok=True)
    results = {"generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
               "scope": "Source research only. No application data, workspace or release modified.",
               "sources": {}, "errors": {}}
    inspectors = {"poetry": inspect_poetry, "moe": inspect_moe, "cow": inspect_cow, "peiwen": inspect_peiwen}

    def inspect(name):
        return inspectors[name](tree(name))

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        jobs = {executor.submit(inspect, name): name for name in REPOSITORIES}
        for job in concurrent.futures.as_completed(jobs):
            name = jobs[job]
            try:
                results["sources"][name] = job.result()
                print(name + ": source audit complete", flush=True)
            except Exception as error:
                results["errors"][name] = str(error)
                print(name + ": " + str(error), flush=True)
    if "moe" in results["sources"] and "poetry" in results["sources"]:
        results["literalDictionaryPoetryIntersection"] = inspect_intersection(results)
    target = OUT / "audit.json"
    target.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(str(target), flush=True)
    return 1 if results["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
