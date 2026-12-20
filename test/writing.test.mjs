import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {LexiconCore} from '../src/lexicon-core.mjs';
import {analyzeLyrics,analyzeLine} from '../src/writing-analysis.mjs';
import {parseRhythmTemplate,parseStoredRhythmTemplate,rhythmTemplate,buildPerformance,diffLines,lineKey} from '../src/music-utils.mjs';
import {rewriteConstraints,verifyRewrite,semanticRhymes,creativeTask,applyPersonalFeedback} from '../src/creative.mjs';
import {Store} from '../src/store.mjs';
import {saveWritingData,saveResource,normalizeResources} from '../src/writing-data.mjs';

function lexicon() {
  const fixtures={zh:[['远方','yuan3 fang1'],['天亮','tian1 liang4'],['原谅','yuan2 liang4'],['等','deng3'],['到','dao4'],['心跳','xin1 tiao4'],['音调','yin1 diao4']],en:[['night','N AY1 T'],['light','L AY1 T'],['moon','M UW1 N'],['soon','S UW1 N']],ja:[['未来','みらい'],['嫌い','きらい'],['光','ひかり']]};
  return new LexiconCore(async language=>fixtures[language].map(([text,reading])=>({text,reading,rank:0,definition:'',aliases:[]})));
}
const model=payload=>async()=>new Response(JSON.stringify({message:{content:JSON.stringify(payload)},done_reason:'stop',prompt_eval_count:100,eval_count:50}));
async function temporary(t){const base=resolve('artifacts/tests');await mkdir(base,{recursive:true});const directory=await mkdtemp(join(base,'writing-'));t.after(async()=>{const inside=relative(base,directory);assert.ok(inside&&!inside.startsWith('..')&&!isAbsolute(inside));await rm(directory,{recursive:true,force:true});});return directory;}

test('paragraph analysis detects AABB / ABAB from pronunciation and keeps unknown endings unassigned',async()=>{
  const engine=lexicon();
  const aabb=await analyzeLyrics(engine,{content:'night\nlight\nmoon\nsoon',language:'en',count:1});assert.equal(aabb.schemes[0].scheme,'AABB');assert.equal(aabb.changes.length,1);
  const abab=await analyzeLyrics(engine,{content:'night\nmoon\nlight\nsoon',language:'en',count:1});assert.equal(abab.schemes[0].scheme,'ABAB');assert.equal(abab.changes.length,3);
  const unknown=await analyzeLyrics(engine,{content:'night mystery\nlight',language:'en',count:1});assert.equal(unknown.lines[0].group,'?');assert.deepEqual(unknown.lines[0].unknown,['mystery']);
});
test('repetition exceptions persist by content and kana clusters preserve morae',async()=>{
  const engine=lexicon(),content='night\nnight';const result=await analyzeLyrics(engine,{content,language:'en',count:1});const warning=result.warnings.find(w=>w.kind==='line');assert.equal(warning.intentional,false);
  const intentional=await analyzeLyrics(engine,{content,language:'en',count:1,writingData:{repeatExceptions:[warning.key]}});assert.equal(intentional.warnings.find(w=>w.kind==='line').intentional,true);
  assert.equal((await analyzeLine(engine,'きゃく','ja')).units.length,2);assert.equal((await analyzeLine(engine,'キョー','ja')).units.length,2);
});
test('rhythm mapping retains rests and durations without pitch; equal unit counts can have different timing',()=>{
  const units=[{label:'a'},{label:'b'},{label:'c'},{label:'d'}];
  const regular=buildPerformance(units,{bpm:90,beats:4});assert.equal(regular.estimated,true);assert.equal(regular.totalBeats,4);
  const song=buildPerformance(units,{bpm:90,beats:4,template:'0.5 0.5 2 r1 1',events:[{index:3,type:'breath'},{index:3,type:'high'}]});assert.equal(song.totalBeats,5);assert.equal(song.unmappedUnits,0);assert.equal(song.cells[3].rest,true);assert.deepEqual(song.cells[4].marks,['breath']);assert.notEqual(song.unitsPerBeat,regular.unitsPerBeat);
  assert.equal(parseRhythmTemplate('1+1')[0].duration,2);assert.equal(buildPerformance(units,{template:'1 1'}).unmappedUnits,2);
  assert.throws(()=>parseRhythmTemplate('1 nope'));assert.throws(()=>parseRhythmTemplate('0'));assert.throws(()=>parseRhythmTemplate('C4:1'));assert.throws(()=>buildPerformance(units,{bpm:0}));
});
test('rewrite validation protects exact prefix, whitespace, suffix and ordered locked fragments',()=>{
  const tail=rewriteConstraints({original:'  等你走到远方',mode:'tail',tailCharacters:2});assert.equal(verifyRewrite('  等你走到天亮',tail),'');assert.ok(verifyRewrite('等你走到天亮',tail));assert.ok(verifyRewrite('  陪你走到天亮',tail));
  const ending=rewriteConstraints({original:'等你走到远方',mode:'keep-ending',fixedEnding:'远方'});assert.equal(verifyRewrite('风吹向远方',ending),'');assert.ok(verifyRewrite('风吹到天亮',ending));
  const locked=rewriteConstraints({original:'把沉默留给远方',mode:'rewrite',locks:[{start:1,end:3},{start:5,end:7}]});assert.equal(verifyRewrite('让沉默跟着你去远方',locked),'');assert.ok(verifyRewrite('远方带走沉默',locked));
  assert.throws(()=>rewriteConstraints({original:'abc',locks:[{start:0,end:2},{start:1,end:3}]}));
});
test('structured rewrite rejects model violations and independently verifies rhyme',async()=>{
  const song={language:'zh',style:'pop',content:'等到远方'};
  const result=await creativeTask(lexicon(),{},song,{task:'rewrite',original:'等到远方',mode:'tail',tailCharacters:2,rhymeTarget:'远方',rhymeCount:2},{fetchImpl:model({summary:'几个方向',suggestions:[{text:'等到天亮',explanation:'等待',direction:'时间'},{text:'走到天亮',explanation:'越界',direction:'行走'},{text:'等到音调',explanation:'不押韵',direction:'声音'}]})});
  assert.deepEqual(result.suggestions.map(x=>x.text),['等到天亮']);assert.equal(result.rejected.length,2);assert.equal(result.suggestions[0].rhyme.count,2);assert.equal(song.content,'等到远方');
});
test('semantic search filters AI attributes and rejects unverified or nonrhyming phrases',async()=>{
  const result=await semanticRhymes(lexicon(),{},{language:'zh',query:'远方',count:2,filters:{theme:'离别',emotion:'restrained'}},{fetchImpl:model({summary:'克制地写离别',phrases:[],candidates:[{text:'等到天亮',explanation:'把告别留在等待中',emotion:'restrained',partOfSpeech:'phrase',register:'neutral'},{text:'音调',explanation:'声音',emotion:'restrained',partOfSpeech:'noun',register:'neutral'},{text:'天亮',explanation:'强烈悲伤',emotion:'sad',partOfSpeech:'noun',register:'neutral'},{text:'未知新词',explanation:'未知',emotion:'restrained',partOfSpeech:'phrase',register:'neutral'}]})});
  assert.deepEqual(result.results.map(x=>x.text),['等到天亮']);assert.equal(result.rejected.length,3);assert.equal(result.results[0].unitCount,4);assert.equal(result.results[0].semantic.source,'AI 语义判断；声音已独立校验');
});
test('imagery returns typed concrete directions and expression reviews validate line references',async()=>{
  const song={language:'zh',style:'pop',content:'雨夜\n末班车'};
  const idea={title:'空下来的座位',text:'擦去玻璃上的雾，却没再回头',explanation:'用动作替代抽象想念'};
  const ideas=await creativeTask(lexicon(),{},song,{task:'imagery',seeds:'雨夜、末班车'},{fetchImpl:model({summary:'错过的细节',scene:idea,action:idea,detail:idea,metaphor:idea,nextLine:idea})});assert.deepEqual(ideas.cards.map(c=>c.kind),['scene','action','detail','metaphor','next-line']);
  const review=await creativeTask(lexicon(),{},song,{task:'review'},{fetchImpl:model({summary:'检查',warnings:[{line:2,kind:'meaning',message:'可加入具体动作',suggestion:'描述关门之前的动作'},{line:99,kind:'meaning',message:'不存在',suggestion:''}]})});assert.equal(review.warnings.length,1);
});
test('personal feedback changes ranking without relabeling phonetic evidence',()=>{
  const result={target:{text:'心跳'},language:'zh',results:[{text:'低调',score:100},{text:'音调',score:100}]};const ranked=applyPersonalFeedback(result,[{query:'心跳',language:'zh',candidate:'音调',verdict:'yes'}]);assert.equal(ranked.results[0].text,'音调');assert.equal(ranked.results[0].score,100);assert.equal(applyPersonalFeedback(result,[],false),result);
});
test('resources, alternatives, rhythm data and their snapshot state survive export/import',async t=>{
  const store=await new Store(await temporary(t)).init();const song=await store.create({content:'等到天亮'}),key=lineKey('等到天亮');
  await saveResource(store,'words',{text:'我的新词',language:'zh',reading:'wo3 de5 xin1 ci2',meaning:'测试词',tags:'个人'});
  await saveResource(store,'snippets',{kind:'alternative',text:'等到原谅',songId:song.id,sourceText:song.content});
  await saveWritingData(store,song.id,{content:song.content,revision:0,data:{repeatExceptions:['line:等到天亮'],lineSettings:{[key]:{sourceText:song.content,language:'zh',template:'1 1 ~2 ^1',bpm:96,beats:4,events:[{index:1,type:'breath'}]}}}});
  const snapshots=await store.snapshot(song.id,'节奏版');const exported=store.export();const imported=(await store.import(exported))[0];
  assert.equal(imported.writingData.lineSettings[key].bpm,96);assert.equal(imported.versions[0].writingData.lineSettings[key].events[0].type,'breath');assert.equal(store.state.resources.words.length,1);
  assert.equal(store.state.resources.snippets.find(s=>s.id!==exported.resources.snippets[0].id).songId,imported.id);
  const saved=await store.save(song.id,{revision:1,content:'另一句'});const restored=await store.restore(song.id,snapshots[0].id,saved.revision);assert.equal(restored.content,'等到天亮');assert.equal(restored.writingData.lineSettings[key].template,'1 1 ~2 ^1');
});
test('stale annotations and invalid personal readings fail without changing saved lyrics',async t=>{
  const store=await new Store(await temporary(t)).init(),song=await store.create({content:'心跳'});
  await assert.rejects(saveWritingData(store,song.id,{content:'旧正文',revision:0,data:{}}),{status:409});assert.equal(store.song(song.id).content,'心跳');
  assert.throws(()=>normalizeResources({words:[{text:'x',language:'zh',reading:'not-pinyin'}]}));
  const before=store.state.resources.snippets.length;await assert.rejects(store.import({format:'yuyun-backup',schemaVersion:1,songs:[],resources:{snippets:[{text:5}]}}));assert.equal(store.state.resources.snippets.length,before);
});
test('version diff distinguishes insertion, removal and preserved lines',()=>{
  const diff=diffLines('第一句\n原来的一句\n结尾','第一句\n另一种写法\n结尾');assert.deepEqual(diff.filter(x=>x.type==='same').map(x=>x.text),['第一句','结尾']);assert.equal(diff.find(x=>x.type==='removed').text,'原来的一句');assert.equal(diff.find(x=>x.type==='added').text,'另一种写法');
});

test('a correction attempt enforces the same locks and keeps token usage from both attempts',async()=>{
  let calls=0;const first={summary:'尝试',suggestions:[{text:'走到天亮',explanation:'越界',direction:'一'}]},second={summary:'修正',suggestions:[{text:'等到天亮',explanation:'等待',direction:'二'},{text:'等到原谅',explanation:'告别',direction:'三'}]};
  const result=await creativeTask(lexicon(),{},{language:'zh',style:'pop',content:'等到远方'},{task:'rewrite',original:'等到远方',mode:'tail',tailCharacters:2},{fetchImpl:async(...args)=>model(++calls===1?first:second)(...args)});
  assert.equal(calls,2);assert.deepEqual(result.suggestions.map(s=>s.text),['等到天亮','等到原谅']);assert.equal(result.provider.inputTokens,200);assert.equal(result.provider.attempts,2);
});
test('a failed correction never discards an already validated rewrite',async()=>{
  let calls=0;const result=await creativeTask(lexicon(),{},{language:'zh',style:'pop',content:'等到远方'},{task:'rewrite',original:'等到远方',mode:'tail',tailCharacters:2},{fetchImpl:async(...args)=>{if(++calls>1)throw new Error('offline');return model({summary:'尝试',suggestions:[{text:'等到天亮',explanation:'等待',direction:'一'},{text:'走到天亮',explanation:'越界',direction:'二'}]})(...args);}});
  assert.deepEqual(result.suggestions.map(s=>s.text),['等到天亮']);assert.match(result.generationNote,/补充生成未完成/);
});
test('long expression reviews cover all chunks and map local line numbers back to the original',async()=>{
  const song={language:'zh',style:'pop',content:Array.from({length:4},(_,i)=>String(i).repeat(650)).join('\n')};let calls=0;
  const result=await creativeTask(lexicon(),{},song,{task:'review'},{fetchImpl:async(...args)=>{calls++;return model({summary:'建议',warnings:[{line:1,kind:'meaning',message:'检查具体内容',suggestion:'更具体'}]})(...args);}});
  assert.equal(calls,2);assert.deepEqual(result.warnings.map(w=>w.line),[1,3]);
});
test('old templates remain importable as rhythm without exposing pitches or removed marks',()=>{
  assert.equal(rhythmTemplate('C4:0.5+D4:0.5 r1 ^G4:2 ~1'),'0.5+0.5 r1 2 1');
  const notes=parseStoredRhythmTemplate('C4:0.5+D4:0.5 r1 ^G4:2');assert.equal(notes[0].duration,1);assert.equal(notes[1].rest,true);assert.equal(notes[2].duration,2);assert.equal(notes[0].parts[0].midi,undefined);
  const mapped=buildPerformance([{label:'a'},{label:'b'}],{template:'C4:0.5+D4:0.5 r1 ^G4:2'});assert.equal(mapped.unmappedUnits,0);assert.equal(mapped.totalBeats,4);
});
