"""Add documented English meanings and dictionary-pronounced phrases, no G2P model."""
import gzip, hashlib, importlib.util, json, re, time, xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('audit',Path(__file__).with_name('audit-classical-data.py'))
audit=importlib.util.module_from_spec(spec);spec.loader.exec_module(audit)
audit.RAW=ROOT/'artifacts/basic-lexicon-audit/raw'

def main():
    raw,receipt=audit.download('https://en-word.net/static/english-wordnet-2025.xml.gz','english-wordnet-2025.xml.gz')
    notice,notice_receipt=audit.download('https://raw.githubusercontent.com/globalwordnet/english-wordnet/2025-edition/LICENSE.md','english-wordnet-LICENSE.md')
    wndb,wndb_receipt=audit.download('https://raw.githubusercontent.com/globalwordnet/english-wordnet/2025-edition/WNDB_License.txt','english-wordnet-WNDB.txt')
    readings=defaultdict(list)
    for line in (ROOT/'data/dictionaries/cmudict.dict').read_text('utf-8').splitlines():
        match=re.match(r"^([a-z][a-z'()-]*)\s+(.+)",line)
        if not match:continue
        word=re.sub(r'\(\d+\)$','',match[1]);phones=match[2].split('#')[0].strip()
        if phones not in readings[word]:readings[word].append(phones)
    tree=ET.fromstring(gzip.decompress(raw));entries=[];definitions={}
    for synset in tree.iter('Synset'):
        definitions[synset.attrib['id']]=[d.text or '' for d in synset.findall('Definition')]
    for entry in tree.iter('LexicalEntry'):
        lemma=entry.find('Lemma')
        if lemma is None:continue
        original=lemma.attrib.get('writtenForm','').replace('_',' ')
        text=original.lower()
        if not re.fullmatch(r"[a-z][a-z' -]*",text) or len(text)>100:continue
        meanings=[]
        for sense in entry.findall('Sense'):
            for definition in definitions.get(sense.attrib.get('synset'),[]):
                if definition not in meanings:meanings.append(definition)
        if not meanings:continue
        phones=readings.get(text,[])[:3];composed=False
        if not phones and (' ' in text or '-' in text):
            words=re.split(r'[ -]+',text)
            if 1<len(words)<=6 and all(word in readings for word in words):
                phones=[' '.join(readings[word][0] for word in words)];composed=True
        part=lemma.attrib.get('partOfSpeech','')
        entries.append({'text':text,'meanings':[part+'. '+meaning for meaning in meanings[:2]],'readings':phones,'composed':composed,'casePriority':int(original!=text),'part':part})
    buckets=defaultdict(list)
    for item in entries:
        buckets[item['text']].append(item)
    by_text={}
    for text,items in buckets.items():
        preferred=[item for item in items if item['casePriority']==0] or items
        preferred.sort(key=lambda item:'nvasr'.find(item['part']) if item['part'] in 'nvasr' else 10)
        first=preferred[0]
        by_text[text]={'text':text,'meanings':list(dict.fromkeys(meaning for item in preferred for meaning in item['meanings']))[:8],
                       'readings':first['readings'],'composed':first['composed']}
    destination=ROOT/'data/dictionaries'
    content=json.dumps(list(by_text.values()),ensure_ascii=False,separators=(',',':')).encode()
    (destination/'english-extra.json').write_bytes(content)
    (destination/'english-wordnet-license.txt').write_bytes(notice)
    (destination/'english-wordnet-wndb-license.txt').write_bytes(wndb)
    counts={'wordnetWordsWithMeanings':len(by_text),'withDictionaryPronunciation':sum(bool(item['readings']) for item in by_text.values()),
            'composedPhrases':sum(item['composed'] for item in by_text.values()),'extraBytes':len(content)}
    report={'source':'Open English Wordnet 2025','license':'CC BY 4.0 + original WordNet terms','receipt':receipt,'notices':[notice_receipt,wndb_receipt],'counts':counts,
            'note':'CMUdict supplies all rhyme pronunciations; phrases concatenate dictionary phones and require stress confirmation. No model invents missing readings.'}
    (ROOT/'artifacts/basic-lexicon-audit').mkdir(exist_ok=True)
    (ROOT/'artifacts/basic-lexicon-audit/english-expansion.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
    print(json.dumps(counts),flush=True)

if __name__=='__main__':main()
