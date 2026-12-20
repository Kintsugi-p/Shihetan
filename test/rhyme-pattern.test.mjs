import test from 'node:test';
import assert from 'node:assert/strict';
import {unitsFor,compareReadings,inspectReadings} from '../src/phonetics.mjs';
import {normalizeRhymePattern} from '../src/rhyme-pattern.mjs';
import {LexiconCore,parseChinese} from '../src/lexicon-core.mjs';
import {analyzeLyrics} from '../src/writing-analysis.mjs';
import {lineKey} from '../src/music-utils.mjs';
import {normalizeWritingData} from '../src/writing-data.mjs';

const a='jin1 qiu1 yu3 lu4 han4 feng2 gan1',b='qing1 zhou1 yi3 guo4 wan4 chong2 shan1';
const options={language:'zh',count:7,looseness:'wide',rhymePattern:{mode:'focus',anchors:[7],weak:[4]}};
const inspect=(left=a,right=b,settings=options)=>inspectReadings(unitsFor(settings.language,left),unitsFor(settings.language,right),settings);
const lexicon=entries=>new LexiconCore(async()=>entries.map(([text,reading])=>({text,reading,aliases:[],rank:0,definition:''})));

test('seven-position example retains six rhyming positions and an explicitly conditional fourth position',()=>{
  assert.equal(compareReadings(unitsFor('zh',a),unitsFor('zh',b),{language:'zh',count:7,looseness:'wide'}),null);
  const result=inspect();assert.equal(result.accepted,true);assert.equal(result.category,'partial');assert.equal(result.pattern.span,7);assert.equal(result.pattern.matched,6);assert.deepEqual(result.pattern.differences,[4]);assert.equal(result.pairs[3].accepted,false);assert.equal(result.pairs[3].score,0);assert.ok(result.pairs[3].compatibility>=.65);assert.match(result.pairs[3].condition,/需试听/);
});
test('core failures cannot be averaged away and proposed exceptions do not assert observed stress',()=>{
  const proposed=inspect(a,b,{...options,rhymePattern:{mode:'focus',anchors:[7]}});assert.equal(proposed.accepted,true);assert.equal(proposed.pattern.provisional,true);
  const emphasized=inspect(a,b,{...options,rhymePattern:{mode:'focus',anchors:[4,7]}});assert.equal(emphasized.accepted,false);assert.ok(emphasized.reasons.some(reason=>reason.includes('核心')));
  assert.equal(inspect(a,b,{...options,looseness:'natural'}).accepted,false);
});
test('unrelated vowels, consecutive holes, excessive holes and short candidates are rejected',()=>{
  const target='lu4 lu4 lu4 lu4 lu4 lu4 gan1',common={language:'zh',count:7,looseness:'wide',rhymePattern:{mode:'focus',anchors:[7],maxDifferences:2}};
  const tooFar=inspect(target,'ma1 lu4 lu4 lu4 lu4 lu4 shan1',common);assert.equal(tooFar.accepted,false);assert.ok(tooFar.reasons.some(r=>r.includes('差异过大')));
  const consecutive=inspect(target,'guo4 guo4 lu4 lu4 lu4 lu4 shan1',common);assert.equal(consecutive.accepted,false);assert.ok(consecutive.reasons.some(r=>r.includes('连续')));
  assert.equal(inspect(target,'guo4 lu4 guo4 lu4 guo4 lu4 shan1',common).accepted,false);
  assert.equal(inspect(target,'lu4 gan1',common).accepted,false);
});
test('focus settings validate position ranges, overlap and bounded difference budgets',()=>{
  for(const value of [{mode:'bad'},{mode:'focus',anchors:[]},{mode:'focus',anchors:[8]},{mode:'focus',anchors:[4],weak:[4]},{mode:'focus',anchors:[7],maxDifferences:3}])assert.throws(()=>normalizeRhymePattern(value,7));
  assert.throws(()=>normalizeRhymePattern({mode:'focus'},1));
  assert.deepEqual(normalizeRhymePattern({mode:'full'},1),{mode:'full'});
});
test('lexicon search includes profiles in cache keys and preserves full-match defaults',async()=>{
  const engine=lexicon([['金秋雨露旱逢甘',a],['轻舟已过万重山',b]]),query={...options,query:'金秋雨露旱逢甘'};
  const result=await engine.search(query);assert.equal(result.results[0].text,'轻舟已过万重山');assert.equal(result.results[0].pattern.matched,6);
  assert.equal((await engine.search({...query,rhymePattern:{mode:'full'}})).total,0);
  assert.equal((await engine.search({...query,rhymePattern:{mode:'focus',anchors:[4,7]}})).total,0);
  assert.equal((await engine.search(query)).cached,true);
});
test('tail indexing does not discard permitted weak endings and Japanese special morae remain required',async()=>{
  const engine=lexicon([['target','M IY1 L UW0'],['candidate','M IY1 L UH0']]);
  const result=await engine.search({language:'en',query:'target',count:2,looseness:'natural',rhymePattern:{mode:'focus',anchors:[1],weak:[2]}});assert.equal(result.results[0].text,'candidate');assert.equal(result.results[0].pairs[1].accepted,false);
  const japanese=inspect('かん','かあ',{language:'ja',count:2,looseness:'wide',rhymePattern:{mode:'focus',anchors:[1],weak:[2]}});assert.equal(japanese.accepted,false);
});
test('two-phrase inspection returns rejected evidence instead of hiding failed pairs',async()=>{
  const engine=lexicon([['金秋雨露旱逢甘',a],['轻舟已过万重山',b]]);
  const result=await engine.compare({...options,query:'金秋雨露旱逢甘',candidate:'轻舟已过万重山',rhymePattern:{mode:'full'}});
  assert.equal(result.accepted,false);assert.equal(result.pairs.length,7);assert.equal(result.pairs[3].candidateText,'过');assert.equal(result.pairs[3].accepted,false);
});
test('paragraph focus grouping requires pairwise compatibility instead of transitive chaining',async()=>{
  const rows=[['甲甲甲甲甲甲甘','lu4 lu4 lu4 lu4 lu4 lu4 gan1'],['乙甲甲甲甲甲山','guo4 lu4 lu4 lu4 lu4 lu4 shan1'],['甲甲乙甲甲甲甘','lu4 lu4 guo4 lu4 lu4 lu4 gan1']],engine=lexicon(rows);
  const result=await analyzeLyrics(engine,{content:rows.map(row=>row[0]).join('\n'),language:'zh',count:7,looseness:'wide',rhymePattern:{mode:'focus',anchors:[7]}});
  assert.equal(result.schemes[0].scheme,'AAB');assert.equal(result.lines[1].rhyme.pattern.matched,6);assert.deepEqual(result.lines[1].rhyme.pattern.differences,[1]);
});
test('saved emphasis on either line becomes a core requirement and can be disabled explicitly',async()=>{
  const rows=[['甲甲甲甲甲甲甘','lu4 lu4 lu4 lu4 lu4 lu4 gan1'],['乙甲甲甲甲甲山','guo4 lu4 lu4 lu4 lu4 lu4 shan1']],content=rows.map(row=>row[0]).join('\n'),engine=lexicon(rows),writingData={lineSettings:{[lineKey(rows[1][0])]:{sourceText:rows[1][0],events:[{index:0,type:'stress'}]}}};
  const params={content,language:'zh',count:7,looseness:'wide',writingData,rhymePattern:{mode:'focus',anchors:[7]}};
  const stressed=await analyzeLyrics(engine,params);assert.equal(stressed.schemes[0].scheme,'AB');assert.ok(stressed.lines[1].rejectedRhyme.reasons.some(reason=>reason.includes('核心')));
  assert.equal((await analyzeLyrics(engine,{...params,rhymePattern:{...params.rhymePattern,useStressMarks:false}})).schemes[0].scheme,'AA');
});
test('analysis profile data normalizes for snapshots and backup without changing older data',()=>{
  assert.deepEqual(normalizeWritingData({}),{repeatExceptions:[],lineSettings:{}});
  const data=normalizeWritingData({analysisSettings:{count:7,looseness:'wide',rhymePattern:options.rhymePattern}});assert.deepEqual(data.analysisSettings.rhymePattern.anchors,[7]);assert.deepEqual(data.analysisSettings.rhymePattern.weak,[4]);
  assert.throws(()=>normalizeWritingData({analysisSettings:{count:7,looseness:'wide',crossLanguage:true,rhymePattern:options.rhymePattern}}));
});

test('dictionary readings restricted to a named expression do not outrank the ordinary standalone reading',async()=>{
  const entries=parseChinese('万 万 [mo4] /used in 万俟[Mo4 qi2]/\n萬 万 [wan4] /ten thousand/a great number/\n万俟 万俟 [Mo4 qi2] /two-character surname Moqi/');
  const engine=new LexiconCore(async()=>entries);
  assert.equal((await engine.analyze('zh','万')).reading,'wan4');assert.equal((await engine.analyze('zh','万俟')).reading,'Mo4 qi2');
});
