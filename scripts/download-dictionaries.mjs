import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

export const sources = [
  { language: 'zh', name: 'CC-CEDICT', file: 'cedict.txt.gz', url: 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz', license: 'CC BY-SA 4.0', attribution: 'CC-CEDICT contributors / MDBG', licenseUrl: 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict' },
  { language: 'en', name: 'CMUdict', file: 'cmudict.dict', url: 'https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict', license: 'BSD-2-Clause', attribution: 'Carnegie Mellon University / CMUSphinx contributors', licenseUrl: 'https://raw.githubusercontent.com/cmusphinx/cmudict/master/LICENSE' },
  { language: 'ja', name: 'JMdict', file: 'jmdict.xml.gz', url: 'https://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz', license: 'CC BY-SA 4.0', attribution: 'James William BREEN and the Electronic Dictionary Research and Development Group', licenseUrl: 'https://www.edrdg.org/edrdg/licence.html' }
];

export async function downloadDictionaries(directory, onProgress = console.log, force = false) {
  await mkdir(directory, { recursive: true });
  let manifest = {};
  try { manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8')); } catch {}
  const outcomes = await Promise.allSettled(sources.map(async source => {
    if (!force && manifest[source.language]) {
      try { await readFile(resolve(directory, source.file)); onProgress(`${source.name} 已就绪`); return; } catch {}
    }
    onProgress(`正在下载 ${source.name}…`);
    const urls = source.language === 'ja' ? [source.url, 'https://www.edrdg.org/pub/Nihongo/JMdict_e.gz', 'http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz'] : [source.url];
    let response, lastError, usedUrl;
    for (const url of urls) {
      try {
        const result = await fetch(url, { signal: AbortSignal.timeout(90000), headers: { 'User-Agent': 'YuyunLyrics/0.1 (personal dictionary client)' } });
        if (!result.ok) throw new Error(`HTTP ${result.status}`);
        response = result; usedUrl = url; break;
      } catch (error) { lastError = error; }
    }
    if (!response) throw new Error(`${source.name}: ${lastError?.message}`);
    if (!response.ok) throw new Error(`${source.name}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10000 || bytes.length > 100 * 1024 * 1024) throw new Error(`${source.name}: 数据大小不符合预期`);
    const decoded = source.file.endsWith('.gz') ? gunzipSync(bytes, { maxOutputLength: 250 * 1024 * 1024 }).toString('utf8') : bytes.toString('utf8');
    if (source.language === 'zh' && !decoded.includes('CEDICT')) throw new Error('CC-CEDICT 格式错误');
    if (source.language === 'en' && !decoded.includes(' AH0 ')) throw new Error('CMUdict 格式错误');
    if (source.language === 'ja' && !decoded.includes('<JMdict>')) throw new Error('JMdict 格式错误');
    const target = resolve(directory, source.file);
    await writeFile(target + '.tmp', bytes);
    await rename(target + '.tmp', target);
    manifest[source.language] = { ...source, url: usedUrl, downloadedAt: new Date().toISOString(), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    // Retain the original dataset and its attribution. Derived indexes are rebuilt in memory.
    try {
      const notice = await fetch(source.licenseUrl, { signal: AbortSignal.timeout(20000) });
      if (notice.ok) await writeFile(resolve(directory, `${source.language}-license.txt`), await notice.text());
    } catch { /* The manifest retains the upstream license link if the notice endpoint is unavailable. */ }
    onProgress(`${source.name} 下载完成 (${(bytes.length / 1024 / 1024).toFixed(1)} MB)`);
  }));
  await writeFile(resolve(directory, 'manifest.json.tmp'), JSON.stringify(manifest, null, 2));
  await rename(resolve(directory, 'manifest.json.tmp'), resolve(directory, 'manifest.json'));
  const errors = outcomes.filter(x => x.status === 'rejected').map(x => x.reason.message);
  if (errors.length) throw new Error(errors.join('\n'));
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../data/dictionaries/', import.meta.url));
  downloadDictionaries(root).catch(error => { console.error(error.message); process.exitCode = 1; });
}
