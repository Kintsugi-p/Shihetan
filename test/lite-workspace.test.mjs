import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {Store} from '../src/store.mjs';
import {LiteStore,createNativeDriver} from '../lite/web/workspace.mjs';
import {saveWritingData,saveResource} from '../src/writing-data.mjs';
import {lineKey} from '../src/music-utils.mjs';

function driver(initial){let state=structuredClone(initial);return {fail:false,async read(){return structuredClone(state);},async write(value){if(this.fail)throw new Error('disk full');state=structuredClone(value);}};}
async function desktop(t){const base=resolve('artifacts/tests');await mkdir(base,{recursive:true});const directory=await mkdtemp(join(base,'lite-compat-'));t.after(async()=>{const inside=relative(base,directory);assert.ok(inside&&!inside.startsWith('..')&&!isAbsolute(inside));await rm(directory,{recursive:true,force:true});});return new Store(directory).init();}

test('desktop → Lite → desktop preserves all writing data and remaps imported references',async t=>{
  const computer=await desktop(t),song=await computer.create({title:'薄雾',content:'我想留住你\nStay with me',notes:'有意呼应',style:'rap'}),key=lineKey('Stay with me');
  await saveWritingData(computer,song.id,{content:song.content,revision:0,data:{repeatExceptions:['line:Stay with me'],lineSettings:{[key]:{sourceText:'Stay with me',language:'en',reading:'S T EY1 W IH0 DH M IY1',bpm:96,beats:4,template:'0.5 0.5 r1 2',events:[{index:2,type:'breath'}]}}}});
  await computer.snapshot(song.id,'保留原稿');
  await saveWritingData(computer,song.id,{content:song.content,revision:1,data:{...computer.song(song.id).writingData,analysisSettings:{count:2,looseness:'wide',rhymePattern:{mode:'focus',anchors:[2],weak:[1],maxDifferences:1}}}});
  await computer.favorite({text:'me',language:'en',reading:'M IY1'});
  await computer.feedback({query:'你',candidate:'me',language:'zh',candidateLanguage:'en',verdict:'yes'});
  await saveResource(computer,'words',{text:'雾岸',language:'zh',reading:'wu4 an4',meaning:'雾中的岸边',tags:'意象'});
  await saveResource(computer,'snippets',{kind:'alternative',text:'雾停在旧港湾',songId:song.id,sourceText:song.content,notes:'从电脑带来'});
  const phone=await new LiteStore(driver()).init(),[mobile]=await phone.import(computer.export());
  assert.notEqual(mobile.id,song.id);assert.deepEqual(mobile.writingData,computer.song(song.id).writingData);
  assert.equal(mobile.versions[0].label,'保留原稿');assert.equal(mobile.writingData.analysisSettings.rhymePattern.mode,'focus');assert.equal(mobile.writingData.analysisSettings.count,2);assert.equal(mobile.versions[0].writingData.analysisSettings,undefined);
  assert.equal(phone.state.feedback[0].candidateLanguage,'en');assert.equal(phone.state.resources.snippets[0].songId,mobile.id);
  await phone.save(mobile.id,{revision:1,notes:'手机增加的便签'});
  const reloaded=await new LiteStore(phone.driver).init();assert.equal(reloaded.song(mobile.id).notes,'手机增加的便签');
  const [returned]=await computer.import(reloaded.export());
  assert.equal(returned.notes,'手机增加的便签');assert.deepEqual(returned.writingData,mobile.writingData);
  assert.equal(computer.state.resources.words.length,1);assert.equal(computer.state.favorites.length,1);assert.equal(computer.state.feedback.length,1);
  assert.equal(computer.state.resources.snippets.at(-1).songId,returned.id);assert.equal(computer.song(song.id).notes,'有意呼应');
});

test('Lite commits are serialized; a failed native write does not replace the saved state',async()=>{
  const storage=driver(),phone=await new LiteStore(storage).init(),song=await phone.create({content:'原稿'});
  storage.fail=true;await assert.rejects(phone.save(song.id,{revision:1,content:'未提交'}),/disk full/);assert.equal(phone.song(song.id).content,'原稿');
  storage.fail=false;const outcomes=await Promise.allSettled([phone.save(song.id,{revision:1,content:'第一处修改'}),phone.save(song.id,{revision:1,content:'并发旧版本'})]);
  assert.equal(outcomes[0].status,'fulfilled');assert.equal(outcomes[1].reason.status,409);
  assert.equal((await new LiteStore(storage).init()).song(song.id).content,'第一处修改');
});

test('Lite imports older backups and rejects invalid resources atomically',async()=>{
  const phone=await new LiteStore(driver()).init();
  await phone.import({format:'yuyun-backup',schemaVersion:1,songs:[{title:'旧作品',content:'原来的歌词'}]});
  assert.deepEqual(phone.state.resources,{words:[],snippets:[]});assert.deepEqual(phone.state.songs[0].writingData,{repeatExceptions:[],lineSettings:{}});
  const before=phone.export();await assert.rejects(phone.import({format:'yuyun-backup',schemaVersion:1,songs:[{title:'不能留下的部分导入',content:'文字'}],resources:{words:[{text:'错误词',language:'zh',reading:'not-pinyin'}]}}));
  assert.deepEqual(phone.state.songs,before.songs);assert.deepEqual(phone.state.resources,before.resources);
});

test('native bridge recovery and write errors are exposed to Lite without losing existing data',async()=>{
  const bridge={readWorkspace:()=>JSON.stringify({ok:true,recovered:true,workspace:{schemaVersion:1,songs:[]}}),writeWorkspace:()=>JSON.stringify({ok:false,error:'手机存储空间不足'})};
  const phone=await new LiteStore(createNativeDriver(bridge)).init();assert.equal(phone.recovered,true);
  await assert.rejects(phone.create({content:'不能误报保存成功'}),/手机存储空间不足/);assert.equal(phone.state.songs.length,0);
});
