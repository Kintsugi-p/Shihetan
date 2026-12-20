"""Collect pinned public texts and build the shared, model-free expression pack."""
from __future__ import annotations
import argparse, base64, concurrent.futures, gzip, hashlib, importlib.util, json, lzma, math, re, time
from collections import Counter, defaultdict
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
AUDIT=ROOT/'artifacts/classical-data-audit/raw'
CACHE=ROOT/'artifacts/classical-sources'
OUT=ROOT/'data/classical'
VERSION='classical-20261023-1'
POETRY_SHA='b8594f81a89752241442f2ce267d6f66f96704ee'
HAN=re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U0003134f]+')
CHUNK=512

spec=importlib.util.spec_from_file_location('source_audit',Path(__file__).with_name('audit-classical-data.py'))
audit=importlib.util.module_from_spec(spec);spec.loader.exec_module(audit)
audit.RAW=CACHE

def dump(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,separators=(',',':')),'utf-8')

def tasks():
    tree=json.loads((AUDIT/'poetry-tree.json').read_text('utf-8'))
    paths=['诗经/shijing.json','楚辞/chuci.json']
    paths += sorted(x['path'] for x in tree['tree'] if x['type']=='blob' and x['path'].count('/')==1
                    and (x['path'].startswith('全唐诗/poet.') or x['path'].startswith('宋词/ci.song.'))
                    and re.search(r'\.[0-9]+\.json$',x['path']))
    return paths

def fetch(path):
    import urllib.parse
    name=hashlib.sha256(path.encode()).hexdigest()[:20]+'.json'
    url=f'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/{POETRY_SHA}/'+urllib.parse.quote(path)
    tree=json.loads((AUDIT/'poetry-tree.json').read_text('utf-8'))
    expected=next(x for x in tree['tree'] if x['path']==path)
    for attempt in range(3):
        raw,receipt=audit.download(url,name)
        git_hash=hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
        if len(raw)==expected['size'] and git_hash==expected['sha']:
            value=json.loads(raw)
            if not isinstance(value,list):raise ValueError('Not an array: '+path)
            return path,name,receipt
        # A proxy can return a truncated body without an HTTP failure. Discard
        # only the two verified cache targets, then retry the immutable source.
        for target in [CACHE/name,CACHE/(name+'.source.json')]:
            if not target.resolve().is_relative_to(CACHE.resolve()):raise ValueError('Invalid cache path')
            target.unlink(missing_ok=True)
    raise ValueError('Source size/Git hash mismatch: '+path)

def build(files):
    started=time.monotonic()
    moe=json.loads(lzma.decompress((AUDIT/'moe-dict-revised.json.xz').read_bytes()))
    charmap={}; base=defaultdict(list)
    with gzip.open(ROOT/'data/dictionaries/cedict.txt.gz','rt',encoding='utf-8') as stream:
        for line in stream:
            match=re.match(r'^(\S+) (\S+) \[([^\]]+)\] /',line)
            if not match:continue
            trad,simp,reading=match.groups()
            if len(trad)==len(simp)==1 and trad!=simp:charmap.setdefault(trad,simp)
            if reading not in base[simp]:base[simp].append(reading)
    def norm(text):return ''.join(charmap.get(c,c) for c in text)
    heads={norm(e['title']) for e in moe if 1<=len(e['title'])<=8 and HAN.fullmatch(e['title'])}
    heads.update(word for word in base if 1<=len(word)<=8 and HAN.fullmatch(word))
    frequency=Counter(); references=defaultdict(list); grams=Counter(); gram_refs={}
    poem_postings=defaultdict(list); seen=set(); collections=[]; poem_chunk=[]; pid=0; rejected=Counter()
    group_previous=None; group_start=0
    original_counts=Counter(); counts=Counter()
    for file in files:
        path=file['path']; group='shijing' if path.startswith('诗经/') else 'chuci' if path.startswith('楚辞/') else 'ci' if path.startswith('宋词/') else 'tang' if '/poet.tang.' in path else 'song'
        if group_previous!=group:
            if group_previous is not None:collections.append({'id':group_previous,'start':group_start,'end':pid,'count':pid-group_start})
            group_previous=group;group_start=pid
        data=json.loads((CACHE/file['file']).read_text('utf-8'))
        for offset,item in enumerate(data):
            original_counts[group]+=1
            paragraphs=item.get('paragraphs',item.get('content'))
            if not isinstance(paragraphs,list) or not paragraphs or any(not isinstance(p,str) for p in paragraphs):
                rejected['invalidRecords']+=1;continue
            author=item.get('author',''); full=''.join(paragraphs)
            key=hashlib.sha256((author+'|'+''.join(HAN.findall(full))).encode()).digest()
            if key in seen:rejected['duplicateRecords']+=1;continue
            seen.add(key)
            title=item.get('title') or item.get('rhythmic') or ''
            record={'id':pid,'collection':group,'title':title,'author':author,'paragraphs':paragraphs,
                    'section':item.get('section',''),'chapter':item.get('chapter',''),'sourcePath':path,'sourceOffset':offset}
            poem_chunk.append(record); counts[group]+=1
            tokens=set()
            for line_index,line in enumerate(paragraphs):
                normalized=norm(line)
                for run in HAN.finditer(normalized):
                    segment=run.group()
                    for start in range(len(segment)):
                        absolute=run.start()+start
                        tokens.add(segment[start:start+1])
                        if start+1<len(segment):
                            token=segment[start:start+2]; tokens.add(token)
                            if token not in heads:
                                grams[token]+=1
                                gram_refs.setdefault(token,[pid,line_index,absolute,absolute+2])
                        for size in range(1,min(8,len(segment)-start)+1):
                            term=segment[start:start+size]
                            if term not in heads:continue
                            frequency[term]+=1
                            refs=references[term]
                            if len(refs)<4 and (not refs or refs[-1][0]!=pid):refs.append([pid,line_index,absolute,absolute+size])
            # These are retrieval postings, not an assertion of word boundaries.
            for token in tokens:poem_postings[token].append(pid)
            pid+=1
            if len(poem_chunk)==CHUNK:
                dump(OUT/'poems'/f'{(pid-1)//CHUNK:04d}.json',poem_chunk);poem_chunk=[]
        if len(seen)%10000<1000:print('Indexed poems: '+str(pid),flush=True)
    if poem_chunk:dump(OUT/'poems'/f'{(pid-1)//CHUNK:04d}.json',poem_chunk)
    collections.append({'id':group_previous,'start':group_start,'end':pid,'count':pid-group_start})
    for start in range(0,len(moe),CHUNK):dump(OUT/'dictionary'/f'{start//CHUNK:04d}.json',moe[start:start+CHUNK])

    rows=[]; meaning_postings=defaultdict(list); canonical=set()
    for index,entry in enumerate(moe):
        text=entry['title']; display=norm(text)
        readings=base.get(display,[])[:4] or list(dict.fromkeys(h.get('pinyin','') for h in entry.get('heteronyms',[]) if h.get('pinyin')))[:4]
        synonyms=[]; meanings=[]
        for hi,heteronym in enumerate(entry.get('heteronyms',[])):
            for di,sense in enumerate(heteronym.get('definitions',[])):
                meanings.append(norm(sense.get('def','')))
                if sense.get('synonyms'):synonyms.append([f'{hi}:{di}',[norm(s.strip()) for s in re.split('[、,，;；]',sense['synonyms']) if s.strip()]])
        rows.append([display,text,index,readings,frequency[display],references.get(display,[]),synonyms,False,sum(len(h.get('definitions',[])) for h in entry.get('heteronyms',[]))])
        canonical.add(display)
        tokens=set()
        for run in HAN.findall(display+' '+norm(' '.join(meanings))):
            if len(run)==1:tokens.add(run)
            tokens.update(run[i:i+2] for i in range(len(run)-1))
        for token in tokens:meaning_postings[token].append(index)
    for term in sorted(frequency):
        if term not in canonical:
            rows.append([term,term,-1,base.get(term,[])[:4],frequency[term],references[term],[],False]);canonical.add(term)
    # Repeated, non-dictionary bigrams are opt-in source fragments, not synonyms.
    for term,count in grams.most_common(12000):
        if count<10 or term in canonical:continue
        rows.append([term,term,-1,[],count,[gram_refs[term]],[],True])
    dump(OUT/'words.json',{'version':VERSION,'chars':list(charmap.items()),'rows':rows})
    def shards(name,index):
        values=[{} for _ in range(32)]
        for token,ids in index.items():
            encoded=bytearray();previous=0
            for value in ids:
                delta=value-previous;previous=value
                while delta>=128:encoded.append((delta&127)|128);delta>>=7
                encoded.append(delta)
            values[sum(map(ord,token))%32][token]=base64.b64encode(encoded).decode('ascii')
        for i,values in enumerate(values):dump(OUT/name/f'{i:02d}.json',values)
    shards('meaning',meaning_postings);shards('poem-index',poem_postings)
    groups=defaultdict(list)
    for line in (AUDIT/'cow-wn-data-cmn.tab').read_text('utf-8-sig').splitlines():
        p=line.split('\t')
        if len(p)==3 and p[1]=='cmn:lemma' and p[2] not in groups[p[0]]:groups[p[0]].append(p[2])
    dump(OUT/'synsets.json',list(groups.items()))
    licenses=OUT/'licenses';licenses.mkdir(exist_ok=True)
    for source,name in [('poetry-LICENSE.txt','poetry-MIT.txt'),('cow-LICENSE.txt','cow-LICENSE.txt'),('moe-README.txt','moe-README.txt'),('moe-original-use-notice.pdf','moe-original-use-notice.pdf')]:
        (licenses/name).write_bytes((AUDIT/source).read_bytes())
    (licenses/'CC-CEDICT-original-notice.txt').write_bytes((ROOT/'data/dictionaries/zh-license.txt').read_bytes())
    (licenses/'NOTICE.txt').write_text('诗鹤滩古典表达数据 '+VERSION+'\n'
        '诗文原文：chinese-poetry/chinese-poetry，MIT；原文从固定 revision 导入、去重、分片并建立索引。\n'
        '辞典本文：中華民國教育部（Ministry of Education, R.O.C.）。《重編國語辭典修訂本》。https://dict.revised.moe.edu.tw/\n'
        '使用 g0v/moedict-data 固定 JSON 快照；上游 README 标示中華民國110年11月臺灣學術網路第六版，未冒称官网最新版本。\n'
        '辞典本文 CC BY-ND 3.0 TW，dictionary/ 中完整条目保持原始文字与字段；请阅读附带使用说明。\n'
        '检索别名、归一化检索索引和词义关系与原始释义分开；不修改原始词目、音读或释义。\n'
        'COW：Francis Bond, Shan Wang，Chinese Open Wordnet；许可完整保留于 cow-LICENSE.txt。\n'
        '读音与检索字形映射亦使用 CC-CEDICT contributors / MDBG，CC BY-SA 4.0。\n'
        '相应 CC-CEDICT 派生检索数据按 CC BY-SA 4.0 提供，https://creativecommons.org/licenses/by-sa/4.0/\n'
        '频率与字面命中不是义项判断，探索片段不是已确认词语，词义集合不能保证任意语境可替换。\n','utf-8')
    manifest={'schema':1,'version':VERSION,'postingEncoding':'delta-varint-base64','builtAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'chunkSize':CHUNK,
              'collections':collections,'counts':{'poems':pid,'originalRecords':dict(original_counts),'collections':dict(counts),
              'dictionaryEntries':len(moe),'words':len(rows),'attestedWords':sum(r[4]>0 and not r[7] for r in rows),
              'explorationFragments':sum(r[7] for r in rows),'rejected':dict(rejected)},
              'sources':{'poetry':POETRY_SHA,'moe':'a6dc997417507eb510fc29822bc514de2c92728c','cow':'406bf83b3c507a3d1f26e88252d5d66893fd36bf'},
              'downloads':files,'files':{}}
    for path in sorted(OUT.rglob('*')):
        if not path.is_file() or path.name=='manifest.json':continue
        content=path.read_bytes();manifest['files'][path.relative_to(OUT).as_posix()]={'bytes':len(content),'sha256':hashlib.sha256(content).hexdigest()}
    dump(OUT/'manifest.json',manifest)
    print(json.dumps({'version':VERSION,'counts':manifest['counts'],'bytes':sum(x['bytes'] for x in manifest['files'].values()),'seconds':round(time.monotonic()-started)},ensure_ascii=True),flush=True)

def main():
    import sys
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    parser=argparse.ArgumentParser();parser.add_argument('--download-only',action='store_true');parser.add_argument('--build-only',action='store_true');args=parser.parse_args()
    CACHE.mkdir(parents=True,exist_ok=True);manifest=CACHE/'download-manifest.json'
    if args.build_only:files=json.loads(manifest.read_text('utf-8'))
    else:
        files=[];paths=tasks()
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
            jobs={executor.submit(fetch,path):path for path in paths}
            failures=[]
            for job in concurrent.futures.as_completed(jobs):
                try:path,name,receipt=job.result();files.append({'path':path,'file':name,'receipt':receipt})
                except Exception as error:failures.append(str(error));continue
                if len(files)%20==0:print(f'Downloaded {len(files)}/{len(paths)} source files',flush=True)
        if failures:dump(CACHE/'download-errors.json',failures);raise RuntimeError('Source downloads need retry: '+str(len(failures)))
        order={p:i for i,p in enumerate(paths)};files.sort(key=lambda f:order[f['path']]);dump(manifest,files)
    if not args.download_only:build(files)

if __name__=='__main__':main()
