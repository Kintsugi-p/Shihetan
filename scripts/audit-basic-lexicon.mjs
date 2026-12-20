import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {Lexicon} from '../src/lexicon.mjs';
import {LexiconCore,parseChinese,parseEnglish,parseJapanese} from '../src/lexicon-core.mjs';
import {ExpressionCore} from '../src/expression-core.mjs';

const expressions=new ExpressionCore(async file=>JSON.parse(await readFile('data/classical/'+file,'utf8')));
const engine=new Lexicon('data/dictionaries',{extraEntries:language=>language==='zh'?expressions.rhymeEntries():[]});
const report={builtAt:new Date().toISOString(),languages:{},notes:['词形数与读音记录数分别统计。中文的辞典义项、古诗文用例与探索片段不混为同一种证据。','英语词组读音由 CMUdict 拼接，实际短语重音需结合念法确认；未知音素不生成。','日文数量已超过古典表达的非探索词目数量，保留现有完整 JMdict，不为增加数字合并无依据词表。']};
for(const [language,file,parse] of [['zh','cedict.txt.gz',parseChinese],['en','cmudict.dict',parseEnglish],['ja','jmdict.xml.gz',parseJapanese]]){
  const bytes=await readFile('data/dictionaries/'+file),base=parse(file.endsWith('.gz')?gunzipSync(bytes).toString('utf8'):bytes.toString('utf8'));
  const summarize=entries=>({readingRecords:entries.length,distinctSpellings:new Set(entries.map(entry=>entry.text)).size,recordsWithDefinition:entries.filter(entry=>entry.definition).length});
  const baseline=await new LexiconCore(async()=>base).load(language);
  const before=summarize(baseline.entries),loaded=await engine.load(language),after=summarize(loaded.entries);
  report.languages[language]={before,after,addedSpellings:after.distinctSpellings-before.distinctSpellings};
  console.log(JSON.stringify({language,...report.languages[language]}));engine.invalidate();
}
report.classical=(await expressions.status()).counts;
report.english=JSON.parse(await readFile('artifacts/basic-lexicon-audit/english-expansion.json','utf8')).counts;
await mkdir('artifacts/basic-lexicon-audit',{recursive:true});await writeFile('artifacts/basic-lexicon-audit/report.json',JSON.stringify(report,null,2));
