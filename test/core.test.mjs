import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, rename } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { Store } from '../src/store.mjs';
import { unitsFor, compareReadings } from '../src/phonetics.mjs';
import { validateModelSettings, modelStatus, generateSuggestions } from '../src/local-model.mjs';
import { createRequest, respond, listRequests } from '../src/assistant.mjs';

async function temporary(t) {
  const base=resolve('artifacts','tests');await mkdir(base,{recursive:true});const directory=await mkdtemp(join(base,'case-'));
  t.after(async()=>{const inside=relative(base,resolve(directory));assert.ok(inside&&!inside.startsWith('..')&&!isAbsolute(inside));await rm(directory,{recursive:true,force:true});});return directory;
}
function match(language,a,b,count=1,looseness='strict',tones=false) {return compareReadings(unitsFor(language,a),unitsFor(language,b),{language,count,looseness,tones});}

test('Chinese compares sound components, keeps multi-rhyme length and tone separate',()=>{
  assert.equal(match('zh','jiang1','guang1'),null);
  assert.equal(match('zh','jiang1','guang1',1,'natural').category,'near');
  assert.equal(match('zh','xin1 tiao4','yin1 diao4',2).count,2);
  assert.equal(match('zh','xin1 tiao4','yu4 gao4',2,'wide'),null);
  assert.equal(match('zh','shi1','xi1'),null);
  assert.equal(match('zh','liu2','you2').category,'strict');
  assert.ok(match('zh','guang1','guang4'));
  assert.equal(match('zh','guang1','guang4',1,'strict',true),null);
  assert.equal(match('zh','xin1','yin1 diao4',2),null);
});
test('English uses phones rather than spelling and retains stress',()=>{
  assert.ok(match('en','N AY1 T','L AY1 T'));
  assert.equal(match('en','L AH1 V','M UW1 V'),null);
  assert.equal(match('en','P ER1 P AH0 L','T ER1 T AH0 L',2),null);
  assert.equal(match('en','P ER1 P AH0 L','T ER1 T AH0 L',2,'wide').category,'near');
  assert.ok(match('en','AY1 S K R IY1 M','AY1 S K R IY1 M',2));
});
test('Japanese counts morae and retains special morae',()=>{
  assert.equal(unitsFor('ja','きょう').length,2);
  assert.equal(unitsFor('ja','きゃく').length,2);
  assert.equal(unitsFor('ja','がっこう').length,4);
  assert.equal(unitsFor('ja','キョー').length,2);
  assert.equal(unitsFor('ja','がっこう')[1].key,'Q');
  assert.equal(unitsFor('ja','せんせい')[1].key,'N');
  assert.ok(match('ja','みらい','きらい',3));
  assert.equal(match('ja','かん','かあ',2,'wide'),null);
});
test('works persist, concurrent stale writes fail without replacing a valid save',async t=>{
  const directory=await temporary(t);const store=await new Store(directory).init();
  const song=await store.create({title:'多语言',content:'心跳 / night / 未来'});
  const saved=await store.save(song.id,{revision:1,content:'第二版'});
  await assert.rejects(store.save(song.id,{revision:1,content:'过期内容'}),{status:409});
  const reopened=await new Store(directory).init();assert.equal(reopened.song(song.id).content,'第二版');assert.equal(saved.revision,2);
});
test('failed final rename preserves on-disk content and recoverable state',async t=>{
  const directory=await temporary(t);const store=await new Store(directory).init();const song=await store.create({content:'安全原稿'});
  const failing=await new Store(directory,{rename:async(from,to)=>{if(to===join(directory,'workspace.json'))throw new Error('simulated storage failure');return rename(from,to);}}).init();
  await assert.rejects(failing.save(song.id,{revision:1,content:'失败写入'}));
  assert.equal(failing.song(song.id).content,'安全原稿');assert.equal((await new Store(directory).init()).song(song.id).content,'安全原稿');
  await writeFile(join(directory,'workspace.json'),'broken');
  const recovered=await new Store(directory).init();assert.equal(recovered.recovered,true);assert.equal(recovered.song(song.id).content,'安全原稿');
  await recovered.save(song.id,{revision:1,content:'恢复后继续写'});assert.equal(JSON.parse(await readFile(join(directory,'workspace.json.bak'),'utf8')).songs[0].content,'安全原稿');
});
test('full backup restores songs, snapshots, favorites and feedback as independent copies',async t=>{
  const store=await new Store(await temporary(t)).init();const original=await store.create({title:'原稿',content:'第一句'});
  await store.snapshot(original.id,'喜欢的版本');await store.favorite({text:'音调',reading:'yin1 diao4',language:'zh'});await store.feedback({query:'心跳',candidate:'音调',language:'zh',verdict:'yes'});
  const imported=await store.import(store.export());assert.equal(imported.length,1);assert.notEqual(imported[0].id,original.id);assert.equal(imported[0].versions[0].content,'第一句');assert.equal(store.state.favorites.length,1);assert.equal(store.state.feedback.length,1);
  const before=store.state.songs.length;await assert.rejects(store.import({format:'yuyun-backup',schemaVersion:1,songs:[{title:'ok',content:'ok'},{title:'invalid',content:5}]}));assert.equal(store.state.songs.length,before);
});
test('restoring a snapshot retains the current version for recovery',async t=>{
  const store=await new Store(await temporary(t)).init();const song=await store.create({content:'原版'});const versions=await store.snapshot(song.id);
  const saved=await store.save(song.id,{revision:1,content:'修改版'});const restored=await store.restore(song.id,versions[0].id,saved.revision);assert.equal(restored.content,'原版');assert.equal(restored.versions[0].content,'修改版');
});
test('assistant suggestions return to the request without changing the original lyrics',async t=>{
  const directory=await temporary(t);const song={id:'song',revision:1,title:'歌',content:'心跳',notes:'',language:'zh',style:'pop'};
  const request=await createRequest(directory,song,'提供其他写法',{start:0,end:2});
  await respond(directory,request.id,{summary:'候选',suggestions:[{text:'音调',explanation:'两个音节对应'}]});
  const result=(await listRequests(directory))[0];assert.equal(result.song.content,'心跳');assert.equal(result.result.suggestions[0].text,'音调');assert.equal(result.selection.text,'心跳');
  await assert.rejects(respond(directory,'../../escape',{}));
});
test('local model configuration remains on loopback and rejects embedded credentials',()=>{
  assert.equal(validateModelSettings({baseUrl:'http://localhost:11434',model:'qwen3.5:4b'}).model,'qwen3.5:4b');
  for(const baseUrl of ['https://example.com','http://192.168.0.1:11434','http://name:secret@localhost:11434','http://localhost:11434/path'])assert.throws(()=>validateModelSettings({baseUrl}));
});
test('local model adapter validates structured output and reports missing models',async()=>{
  const request={song:{title:'雨',content:'等下一次心跳',notes:'',language:'zh',style:'pop'},instruction:'写出下一句',selection:null};
  let body;
  const generated=await generateSuggestions({},request,{fetchImpl:async(url,options)=>{body=JSON.parse(options.body);return new Response(JSON.stringify({message:{content:JSON.stringify({summary:'建议',suggestions:[{text:'把沉默调成温柔的音调',explanation:'具体动作'}]})},done_reason:'stop',eval_count:50}));}});
  assert.equal(body.stream,false);assert.equal(body.options.num_ctx,4096);assert.equal(generated.result.suggestions.length,1);
  await assert.rejects(generateSuggestions({},request,{fetchImpl:async()=>new Response(JSON.stringify({error:'model not found'}),{status:404})}),{status:503});
  await assert.rejects(generateSuggestions({},request,{fetchImpl:async()=>new Response(JSON.stringify({message:{content:'not json'}}))}),{status:502});
  const absent=await modelStatus({}, {fetchImpl:async()=>{throw new Error('not running');}});assert.equal(absent.connected,false);
});
