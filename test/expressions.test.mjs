import test from 'node:test';
import assert from 'node:assert/strict';
import {ExpressionCore,mergeExpressionEntries} from '../src/expression-core.mjs';
import {LexiconCore} from '../src/lexicon-core.mjs';
import {enrichEnglishEntries} from '../src/lexicon-core.mjs';

function fixture(){
  const rows=[['归','歸',0,['gui1'],3,[[0,0,3,4]],[['0:0',['归来']]],false],['归来','歸來',1,['gui1 lai2'],2,[[1,0,0,2]],[],false],['回来','回來',2,['hui2 lai2'],0,[],[],false],['兮归','兮归',-1,[],10,[[0,0,2,4]],[],true]];
  const original=[{title:'歸',heteronyms:[{pinyin:'guī',definitions:[{def:'返回。',synonyms:'歸來',quote:['古典用例。']},{def:'归属。'}]}]},{title:'歸來',heteronyms:[{pinyin:'guī lái',definitions:[{def:'回来。'}]}]},{title:'回來',heteronyms:[{pinyin:'huí lái',definitions:[{def:'返回原处。'}]}]}];
  const poems=[{id:0,collection:'shijing',title:'测试一',author:'',paragraphs:['我心兮归']},{id:1,collection:'chuci',title:'测试二',author:'',paragraphs:['归来秋兰']}];
  const docs={'manifest.json':{schema:1,version:'test-1',chunkSize:512,counts:{poems:2},collections:[{id:'shijing',start:0,end:1},{id:'chuci',start:1,end:2}]},'words.json':{version:'test-1',chars:[['歸','归'],['來','来']],rows},'dictionary/0000.json':original,'poems/0000.json':poems,'synsets.json':[['00000001-v',['回来','归来']]]};
  const shard=token=>[...token].reduce((sum,char)=>sum+char.codePointAt(0),0)%32;
  for(const token of ['归','归来','回来','返回']){const file=`meaning/${String(shard(token)).padStart(2,'0')}.json`;docs[file]??={};docs[file][token]=token==='返回'?[0,2]:token==='回来'?[1,2]:[0,1];}
  for(const [token,ids] of [['归',[0,1]],['归来',[1]],['秋兰',[1]]]){const file=`poem-index/${String(shard(token)).padStart(2,'0')}.json`;docs[file]??={};docs[file][token]=ids;}
  const accessed=[];
  const core=new ExpressionCore(async path=>{accessed.push(path);return structuredClone(docs[path]||{});});
  const lexicon=new LexiconCore(async()=>[{text:'归',aliases:['歸'],reading:'gui1',definition:'return',rank:5},{text:'归来',aliases:['歸來'],reading:'gui1 lai2',definition:'come back',rank:5}]);
  return {core,lexicon,original,accessed};
}

test('expression dictionary preserves original senses and points to a mid-line character',async()=>{
  const {core,original,accessed}=fixture();const before=structuredClone(original),detail=await core.detail(0);
  assert.equal(detail.text,'归');assert.equal(detail.entry.title,'歸');assert.equal(detail.entry.heteronyms[0].definitions.length,2);
  assert.equal([...detail.references[0].line].slice(detail.references[0].start,detail.references[0].end).join(''),'归');
  assert.deepEqual(original,before);assert.ok(accessed.includes('dictionary/0000.json'));assert.equal(accessed.filter(path=>path.startsWith('poems/')).length,1);
});
test('near meanings, length and classical scope work without a model and unknown fragments are opt-in',async()=>{
  const {core,lexicon}=fixture();const result=await core.search({query:'回來',style:'classical'},lexicon);
  assert.ok(result.results.some(row=>row.text==='归来'&&row.relationship.includes('词义集合')));assert.ok(!result.results.some(row=>row.text==='回来'));
  const short=await core.search({query:'归',length:1},lexicon);assert.deepEqual(short.results.map(row=>row.text),['归']);
  assert.ok(!(await core.search({query:'归'},lexicon)).results.some(row=>row.exploration));
  assert.ok((await core.search({query:'归',includeFragments:true},lexicon)).results.some(row=>row.exploration));
});
test('rhyme filtering independently rejects incompatible sounds and missing readings',async()=>{
  const {core,lexicon}=fixture();const result=await core.search({query:'归',includeFragments:true,rhyme:{query:'归',count:1,looseness:'strict'}},lexicon);
  assert.deepEqual(result.results.map(row=>row.text),['归']);assert.equal(result.results[0].sound.count,1);
  await assert.rejects(core.search({query:'归',rhyme:{query:'归',count:2}},lexicon),/长度不足/);
});
test('original-text lookup accepts simplified or traditional text and limits collections',async()=>{
  const {core}=fixture();const all=await core.searchPoems({query:'歸'});assert.equal(all.results.length,2);
  const chu=await core.searchPoems({query:'秋兰',collection:'chuci'});assert.equal(chu.results[0].collection,'chuci');
  assert.equal((await core.searchPoems({query:'秋兰',collection:'shijing'})).results.length,0);
  await assert.rejects(core.poem(-1));await assert.rejects(core.detail('../../workspace'));await assert.rejects(core.searchPoems({query:'归',collection:'bad'}));
});
test('ordinary rhyme keeps base definitions and classical metadata, with scope-specific caches',async()=>{
  const base=[{text:'归来',aliases:[],reading:'gui1 lai2',definition:'original definition',rank:5},{text:'回来',aliases:[],reading:'hui2 lai2',definition:'return',rank:5}],extra=[{text:'归来',aliases:['歸來'],reading:'gui1 lai2',definition:'other',rank:1,attested:true,expressionId:1}];
  const engine=new LexiconCore(async()=>mergeExpressionEntries(structuredClone(base),extra));
  const all=await engine.search({query:'归来',language:'zh',count:1});assert.ok(all.results.some(row=>row.text==='回来'));
  const classical=await engine.search({query:'回来',language:'zh',count:1,vocabulary:'classical'});assert.equal(classical.results[0].text,'归来');assert.equal(classical.results[0].definition,'original definition');assert.equal(classical.results[0].expressionId,1);
  assert.equal((await engine.search({query:'归来',language:'zh',count:1,vocabulary:'classical'})).total,0);
});
test('choosing a word sense does not mix in other senses or unrelated semantic groups',async()=>{
  const {core,lexicon}=fixture();const first=await core.search({query:'归',sense:'0:0:0'},lexicon);
  assert.ok(first.results.some(row=>row.text==='归来'));assert.ok(!first.results.some(row=>row.text==='回来'));
  const second=await core.search({query:'归',sense:'0:0:1'},lexicon);assert.deepEqual(second.results.map(row=>row.text),['归']);
  await assert.rejects(core.search({query:'归',sense:'2:0:0'},lexicon),/义项/);
});
test('English enrichment preserves dictionary phones and never invents a reading for missing words',async()=>{
  const base=[{text:'night',aliases:[],reading:'N AY1 T',definition:'',rank:5}];
  const entries=enrichEnglishEntries(base,[{text:'night',meanings:['the time after sunset'],readings:['incorrect'],composed:false},{text:'late night',meanings:['a late part of the night'],readings:['L EY1 T N AY1 T'],composed:true},{text:'unknownword',meanings:['unpronounced entry'],readings:[],composed:false}]);
  assert.equal(entries[0].reading,'N AY1 T');assert.ok(entries[0].definition.includes('sunset'));assert.ok(!entries.some(entry=>entry.text==='unknownword'));
  const engine=new LexiconCore(async()=>entries);const phrase=await engine.analyze('en','late night');assert.match(phrase.note,/重音/);
});
test('compact posting lists retain exact IDs across large gaps',async()=>{
  const {core}=fixture();await core.load();
  const shard='meaning/'+String('归'.codePointAt(0)%32).padStart(2,'0')+'.json';core.cache.set(shard,{'归':btoa(String.fromCharCode(0,129,1,255,127))});
  assert.deepEqual(await core.posting('meaning','归'),[0,129,16512]);
});
test('classical guide cards, collocations and phrase-aware t2s preserve literary disambiguation',async()=>{
  const rows=[['阑珊','闌珊',0,['lan2 shan1'],12,[[0,0,2,4]],[],false]];
  const poems=[{id:0,collection:'ci',title:'青玉案',author:'辛棄疾',paragraphs:['燈火闌珊處','乾坤與皇后皆安']}];
  const docs={
    'manifest.json':{schema:1,version:'test-2',chunkSize:512,counts:{poems:1},collections:[{id:'ci',start:0,end:1}]},
    'words.json':{version:'test-2',chars:[['燈','灯'],['處','处'],['與','与'],['闌','阑']],rows},
    'dictionary/0000.json':[{title:'闌珊',heteronyms:[{pinyin:'lán shān',definitions:[{def:'衰落零落。'}]}]}],
    'poems/0000.json':poems,
    'synsets.json':[],
    't2s.json':{phrases:{'乾坤':'乾坤','皇后':'皇后'},chars:{'燈':'灯','處':'处','與':'与','闌':'阑','棄':'弃'}},
    'cards.json':{'阑珊':{g:'将尽、稀疏冷清',m:'凄美 · 尾声',o:'辛弃疾名句',u:'常放句尾',e:'灯火正阑珊'}},
    'collocations.json':{'阑珊':[0,0,100,['灯火'],['处'],[[0,0,2,4]]]}
  };
  const core=new ExpressionCore(async path=>structuredClone(docs[path]||{}));
  await core.load();await core.loadGuides();
  assert.equal(core.toSimplified('燈火闌珊處'),'灯火阑珊处');
  assert.equal(core.toSimplified('乾坤與皇后'),'乾坤与皇后');
  const detail=await core.detail(0);
  assert.equal(detail.card.g,'将尽、稀疏冷清');
  assert.equal(detail.collocation.endPct,100);
  assert.equal(detail.references[0].simplifiedLine,'灯火阑珊处');
  assert.equal(detail.references[0].simplifiedAuthor,'辛弃疾');
  const poem=await core.poem(0);
  assert.deepEqual(poem.simplifiedParagraphs,['灯火阑珊处','乾坤与皇后皆安']);
  const byMood=await core.search({query:'尾声'});
  assert.ok(byMood.results.some(r=>r.text==='阑珊'&&r.hasCard));
});

test('unigram poem-index mode matches contiguous terms without requiring bigram postings',async()=>{
  const manifest={schema:1,version:'uni-1',chunkSize:10,poemIndexMode:'unigram',counts:{poems:2},collections:[{id:'ci',start:0,end:2,count:2}]};
  const poems=[
    {id:0,collection:'ci',title:'青玉案',author:'辛弃疾',paragraphs:['灯火阑珊处']},
    {id:1,collection:'ci',title:'散字示例',author:'佚名',paragraphs:['阑干外珊瑚碎']}
  ];
  const postings={'阑':[0,1],'珊':[0,1]};
  const shard={};
  const shardOf=ch=>ch.codePointAt(0)%32;
  for(const [k,v] of Object.entries(postings)){const s=String(shardOf(k)).padStart(2,'0');shard[s]={...(shard[s]||{}),[k]:v};}
  const core=new ExpressionCore(async path=>{
    if(path==='manifest.json')return manifest;
    if(path==='words.json')return {version:'uni-1',chars:[],rows:[]};
    if(path==='poems/0000.json')return poems;
    if(path.startsWith('poem-index/'))return shard[path.slice(11,13)]||{};
    return {};
  });
  const res=await core.searchPoems({query:'阑珊'});
  assert.deepEqual(res.results.map(r=>r.id),[0]);
});
