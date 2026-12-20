import test from 'node:test';
import assert from 'node:assert/strict';
import {LexiconCore} from '../src/lexicon-core.mjs';
import {unitsFor} from '../src/phonetics.mjs';
import {crossBlocks,compareCross,romajiToKana} from '../src/cross-phonetics.mjs';
import {mixedSegments,analyzeMixed,crossRhymes} from '../src/cross-language.mjs';
import {analyzeLyrics} from '../src/writing-analysis.mjs';
import {lineKey} from '../src/music-utils.mjs';
import {crossSemanticRhymes,applyPersonalFeedback} from '../src/creative.mjs';

function engine(){
  const data={
    zh:[['你','ni3'],['爱','ai4'],['秘密','mi4 mi4'],['心','xin1'],['知','zhi1'],['糯','nuo4'],['走','zou3'],['远','yuan3'],['方','fang1'],['天','tian1'],['月','yue4'],['光','guang1'],['歌','ge1'],['微','wei1'],['风','feng1'],['吹','chui1'],['夜','ye4'],['空','kong1']],
    en:[['me','M IY1'],['free','F R IY1'],['high','HH AY1'],['night','N AY1 T'],['kiwi','K IY1 W IY0'],['window','W IH1 N D OW0'],['no','N OW1'],['say','S EY1'],['sky','S K AY1']],
    ja:[['君','きみ'],['愛','あい'],['快','かい'],['の','の'],['未来','みらい'],['君の','きみの']]
  };
  return new LexiconCore(async language=>data[language].map(([text,reading])=>({text,reading,definition:'test definition',aliases:[],rank:0})),{lite:true});
}
const blocks=(language,reading,options)=>crossBlocks(unitsFor(language,reading),language,options);

test('cross-language matches are based on verified sounds and keep languages separate',async()=>{
  const result=await crossRhymes(engine(),{query:'你',language:'zh',count:1});assert.equal(result.language,'mixed');
  assert.ok(result.results.some(item=>item.text==='me'&&item.language==='en'));assert.ok(result.results.some(item=>item.text==='君'&&item.language==='ja'));
  assert.ok(result.results.every(item=>item.category==='near'&&!item.homophone));
  const restricted=await crossRhymes(engine(),{query:'你',language:'zh',count:1,candidateLanguages:['en']});assert.ok(restricted.results.length);assert.ok(restricted.results.every(item=>item.language==='en'));
  await assert.rejects(()=>crossRhymes(engine(),{query:'你',count:1,candidateLanguages:[]}));
});
test('cross-language comparison distinguishes apical vowels and preserves final consonants',()=>{
  assert.ok(compareCross(blocks('zh','ni3'),blocks('en','M IY1')));
  assert.equal(compareCross(blocks('zh','zhi1'),blocks('en','S IY1')),null);
  assert.ok(compareCross(blocks('zh','ai4'),blocks('en','HH AY1')));
  assert.equal(compareCross(blocks('zh','ai4'),blocks('en','N AY1 T')),null);
  const exploratory=compareCross(blocks('zh','ai4'),blocks('en','N AY1 T'),{looseness:'wide'});assert.ok(exploratory.conditions.some(note=>note.includes('塞音')));
});
test('Japanese vowel joining is opt-in and never changes the original mora count',async()=>{
  const plain=await crossRhymes(engine(),{query:'爱',language:'zh',count:1,candidateLanguages:['ja']});assert.equal(plain.results.some(item=>item.text==='快'),false);
  const joined=await crossRhymes(engine(),{query:'爱',language:'zh',count:1,candidateLanguages:['ja'],joinJapanese:true});const item=joined.results.find(item=>item.text==='快');assert.equal(item.unitCount,2);assert.equal(item.blockCount,1);assert.ok(item.conditions.some(note=>note.includes('合成')));
  assert.equal(compareCross(blocks('ja','しん'),blocks('zh','xin1')),null);const nasal=compareCross(blocks('ja','しん'),blocks('zh','xin1'),{looseness:'wide'});assert.ok(nasal.conditions.some(note=>note.includes('鼻音')));
});
test('cross-language double rhyme handles inferred English onsets with explicit conditions',async()=>{
  const result=await crossRhymes(engine(),{query:'秘密',language:'zh',count:2});const kiwi=result.results.find(item=>item.text==='kiwi');assert.ok(kiwi);assert.ok(kiwi.conditions.some(note=>note.includes('音节边界')));assert.ok(kiwi.conditions.some(note=>note.includes('非重读')));
  const strict=await crossRhymes(engine(),{query:'秘密',language:'zh',count:2,looseness:'strict'});assert.equal(strict.results.some(item=>item.text==='kiwi'),false);
});
test('mixed input uses bounded spans and explicit readings; unknown sounds are never invented',async()=>{
  assert.deepEqual(mixedSegments('你，me！君は','zh').map(s=>[s.text,s.language,s.start,s.end]),[['你','zh',0,1],['me','en',2,4],['君は','ja',5,7]]);
  const analysis=await analyzeMixed(engine(),'你 me',{language:'zh'});assert.equal(analysis.units.length,2);assert.equal(analysis.blocks.length,2);assert.deepEqual(analysis.segments.map(s=>s.language),['zh','en']);
  const segments=[{text:'你',start:0,end:1,language:'zh',reading:'li3'},{text:'me',start:2,end:4,language:'en',reading:'M IY1'}];const corrected=await analyzeMixed(engine(),'你 me',{segments});assert.equal(corrected.segments[0].source,'用户指定读音');
  await assert.rejects(()=>analyzeMixed(engine(),'你 me',{segments:[segments[0]]}),/覆盖/);
  await assert.rejects(()=>analyzeMixed(engine(),'你 me',{segments:[{...segments[0],end:3},segments[1]]}));
  await assert.rejects(()=>crossRhymes(engine(),{query:'xyz',count:1}),/读音待确认/);
  await assert.rejects(()=>crossRhymes(engine(),{query:'你 me',reading:'ni3',count:1}),/逐段/);
});
test('paragraph mixed analysis groups cross-language sounds and leaves unknown tails unassigned',async()=>{
  const result=await analyzeLyrics(engine(),{content:'你 me\nきみ\n秘密\n你 xyz',language:'zh',count:2,crossLanguage:true});assert.equal(result.schemes[0].scheme,'AAA?');assert.equal(result.lines[1].units.length,2);assert.equal(result.lines[1].end.start,0);
  const single=await analyzeLyrics(engine(),{content:'你\nme\nきみ',language:'zh',count:1,crossLanguage:true});assert.equal(single.schemes[0].scheme,'AAA');
});
test('cross-language semantic AI can only select existing verified candidate IDs',async()=>{
  const lexicon=engine(),params={query:'你',language:'zh',count:1,candidateLanguages:['en'],filters:{theme:'自由'}};
  const base=await crossRhymes(lexicon,params),id=base.results.findIndex(item=>item.text==='free');assert.ok(id>=0);
  const response={summary:'按自由主题筛选',candidates:[{id,explanation:'自由',emotion:'any',partOfSpeech:'adjective',register:'neutral'},{id:9999,explanation:'造词',emotion:'any',partOfSpeech:'noun',register:'neutral'}]};
  const selected=await crossSemanticRhymes(lexicon,{},params,{fetchImpl:async()=>new Response(JSON.stringify({message:{content:JSON.stringify(response)},done_reason:'stop'}))});assert.equal(selected.results.length,1);assert.equal(selected.results[0].text,'free');assert.deepEqual(selected.results[0].pairs,base.results[id].pairs);
});
test('personal cross-language feedback distinguishes identical text in different languages',()=>{
  const base={target:{text:'爱'},language:'mixed',results:[{text:'愛',language:'zh'},{text:'愛',language:'ja'}]};
  const ranked=applyPersonalFeedback(base,[{query:'爱',language:'mixed',candidate:'愛',candidateLanguage:'ja',verdict:'yes'}]);assert.equal(ranked.results[0].language,'ja');assert.equal(ranked.results[1].personalVerdict,'');
});
test('romajiToKana parses valid Japanese romaji and rejects plain English clusters',()=>{
  assert.equal(romajiToKana('no'),'の');
  assert.equal(romajiToKana('kokoro'),'こころ');
  assert.equal(romajiToKana('arigatou'),'ありがとう');
  assert.equal(romajiToKana('shiawase'),'しあわせ');
  assert.equal(romajiToKana('natsu'),'なつ');
  assert.equal(romajiToKana('xyz'),null);
  assert.equal(romajiToKana('night'),null);
  assert.equal(romajiToKana('world'),null);
});
test('singingCross groups zh/ja/en tail rhymes cleanly without transitive false merges',async()=>{
  const lex=engine();
  const tri=await analyzeLyrics(lex,{content:'糯\n君の\nsay no',language:'zh',count:1,singingCross:true,joinJapanese:true});
  assert.equal(tri.schemes[0].scheme,'AAA');
  assert.equal(tri.lines[0].rhymeKind,'cross');
  assert.equal(tri.lines[2].tailLanguage,'en');

  const noFalseMerge=await analyzeLyrics(lex,{content:'糯\nsay no\n走',language:'zh',count:1,singingCross:true,joinJapanese:true});
  assert.equal(noFalseMerge.schemes[0].scheme,'AAB');

  const diphthongs=await analyzeLyrics(lex,{content:'爱\nみらい\nsky',language:'zh',count:1,singingCross:true,joinJapanese:true});
  assert.equal(diphthongs.schemes[0].scheme,'AAA');

  const kanjiJa=await analyzeLyrics(lex,{content:'爱\n未来\nsky',language:'zh',count:1,singingCross:true,joinJapanese:true,writingData:{lineSettings:{[lineKey('未来')]:{sourceText:'未来',language:'ja'}}}});
  assert.equal(kanjiJa.schemes[0].scheme,'AAA');
  assert.equal(kanjiJa.lines[1].tailLanguage,'ja');

  const pureZh=await analyzeLyrics(lex,{content:'远方\n月光',language:'zh',count:1,singingCross:true,joinJapanese:true});
  assert.equal(pureZh.schemes[0].scheme,'AA');
  assert.equal(pureZh.lines[0].rhymeKind,'exact');

  const forcedJa=await analyzeLyrics(lex,{content:'糯\nno',language:'zh',count:1,singingCross:true,joinJapanese:true,writingData:{lineSettings:{[lineKey('no')]:{sourceText:'no',language:'ja'}}}});
  assert.equal(forcedJa.schemes[0].scheme,'AA');
  assert.equal(forcedJa.lines[1].tailLanguage,'ja');
  assert.equal(forcedJa.lines[1].tailReading,'の');
});
test('singingCross supports multi-rhyme spans and internal mid-line rhyme detection',async()=>{
  const lex=engine();
  const multi=await analyzeLyrics(lex,{content:'远方\n天光',language:'zh',count:2,singingCross:true,joinJapanese:true});
  assert.equal(multi.schemes[0].scheme,'AA');

  const internal=await analyzeLyrics(lex,{content:'微风，吹风\n天风',language:'zh',count:1,singingCross:true,includeInternal:true,joinJapanese:true});
  assert.equal(internal.schemes[0].scheme,'AA');
  assert.ok(internal.lines[0].internal.some(span=>internal.lines[0].text.slice(span.start,span.end)==='风'));
});
