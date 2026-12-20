import {LiteStore,createBrowserDriver,createNativeDriver} from './workspace.mjs';
import {AppError} from '../../src/errors.mjs';
import {saveWritingData,saveResource} from '../../src/writing-data.mjs';
import {asBase64,validPictureId} from './pictures.mjs';
import {audioMime,validAudioExt,validAudioId} from './audio-files.mjs';

const native=globalThis.ShiheTan;
let storePromise,manifestPromise,worker;
let workerSequence=0,wordRevision=0;
const jobs=new Map();
const store=()=>storePromise||(storePromise=new LiteStore(native?createNativeDriver(native):createBrowserDriver()).init());
const manifest=()=>manifestPromise||(manifestPromise=fetch('/lexicon/manifest.json').then(response=>{if(!response.ok)throw new Error('内置词典信息缺失。');return response.json();}));
function cancelWorker() {
  worker?.terminate();worker=null;
  for(const job of jobs.values()){job.cleanup();job.reject(new DOMException('查询已取消','AbortError'));}jobs.clear();
}
async function query(operation,params,signal) {
  if(signal?.aborted)return Promise.reject(new DOMException('查询已取消','AbortError'));
  const workspace=await store();
  if(signal?.aborted)throw new DOMException('查询已取消','AbortError');
  if(!worker){worker=new Worker('/rhyme-worker.mjs',{type:'module'});worker.onmessage=({data})=>{
    const job=jobs.get(data.id);if(!job)return;job.cleanup();jobs.delete(data.id);if(data.error)job.reject(new AppError(data.error,data.status));else job.resolve(data.result);
  };worker.onerror=()=>{for(const job of jobs.values()){job.cleanup();job.reject(new Error('查韵引擎未能载入，请重新打开应用。'));}jobs.clear();worker?.terminate();worker=null;};}
  return new Promise((resolve,reject)=>{const id=++workerSequence,abort=()=>cancelWorker(),cleanup=()=>signal?.removeEventListener('abort',abort);jobs.set(id,{resolve,reject,cleanup});signal?.addEventListener('abort',abort,{once:true});worker.postMessage({id,operation,params,words:workspace.state.resources.words,revision:wordRevision,feedback:workspace.state.feedback});});
}

export async function liteApi(path,{method='GET',body,signal}={}) {
  if(path.startsWith('/expressions/'))return query(path,body||{},signal);
  if(['/rhymes','/rhymes/compose','/rhymes/cross','/compare-rhymes','/analyze-mixed','/analyze-lyrics','/reading-options','/ci-rhymes','/check-meter','/snippets/match-rhyme'].includes(path)&&method==='POST')return query(path,body,signal);
  const workspace=await store();
  const isStandalone=globalThis.matchMedia?.('(display-mode: standalone)').matches||globalThis.navigator?.standalone===true;
  if(path==='/bootstrap')return {songs:workspace.state.songs.map(({content,notes,versions,writingData,lite,...song})=>({...song,...(lite?.cover?{lite:{cover:lite.cover}}:{})})),favorites:structuredClone(workspace.state.favorites),feedback:structuredClone(workspace.state.feedback),dataDirectory:native?'此手机上的应用私有存储':isStandalone?'此设备的独立应用本机存储':'此浏览器的本机离线存储',dictionaries:(await manifest()).sources,recovered:workspace.recovered,hasDeleted:!!workspace.state.liteTrash?.length};
  if(path==='/songs'&&method==='POST')return workspace.create(body);
  const songRoute=path.match(/^\/songs\/([0-9a-f-]{36})$/);
  if(songRoute&&method==='GET')return workspace.song(songRoute[1]);
  if(songRoute&&method==='PUT')return workspace.save(songRoute[1],body);
  if(songRoute&&method==='DELETE')return workspace.trash(songRoute[1]);
  if(path==='/trash'&&method==='GET')return (workspace.state.liteTrash||[]).map(({song,deletedAt})=>({id:song.id,title:song.title,deletedAt}));
  if(path==='/trash'&&method==='DELETE')return workspace.clearTrash();
  const trashRoute=path.match(/^\/trash\/([0-9a-f-]{36})$/);
  if(trashRoute&&method==='POST')return workspace.restoreTrash(trashRoute[1]);
  if(trashRoute&&method==='DELETE')return workspace.deleteTrash(trashRoute[1]);
  if(path==='/ci-favorites'&&method==='GET')return workspace.favoriteTunes();
  if(path==='/ci-favorites'&&method==='POST')return workspace.toggleFavoriteTune(body?.name);
  const versionRoute=path.match(/^\/songs\/([0-9a-f-]{36})\/versions$/);
  if(versionRoute&&method==='POST')return workspace.snapshot(versionRoute[1],body.label);
  const restoreRoute=path.match(/^\/songs\/([0-9a-f-]{36})\/restore$/);
  if(restoreRoute&&method==='POST')return workspace.restore(restoreRoute[1],body.versionId,body.revision);
  if(path==='/favorites'&&method==='POST')return workspace.favorite(body);
  if(path==='/feedback'&&method==='POST')return workspace.feedback(body);
  const writingRoute=path.match(/^\/songs\/([0-9a-f-]{36})\/writing-data$/);
  if(writingRoute&&method==='GET'){const song=workspace.song(writingRoute[1]);return {data:song.writingData||{repeatExceptions:[],lineSettings:{}},revision:song.writingRevision||0};}
  if(writingRoute&&method==='POST')return saveWritingData(workspace,writingRoute[1],body);
  if(path==='/library'&&method==='GET')return structuredClone(workspace.state.resources);
  const resourceRoute=path.match(/^\/library\/(words|snippets)(?:\/([0-9a-f-]{36}))?$/);
  if(resourceRoute&&method==='POST'&&!resourceRoute[2]){const item=await saveResource(workspace,resourceRoute[1],body);if(resourceRoute[1]==='words')wordRevision++;return item;}
  if(resourceRoute&&method==='DELETE'&&resourceRoute[2]){await workspace.mutate(d=>{d.resources[resourceRoute[1]]=d.resources[resourceRoute[1]].filter(item=>item.id!==resourceRoute[2]);});if(resourceRoute[1]==='words')wordRevision++;return {ok:true};}
  if(path==='/export')return workspace.exportBundle();
  if(path==='/fonts'&&method==='GET')return workspace.fonts();
  if(path==='/fonts'&&method==='POST')return workspace.addFont(body);
  const fontRoute=path.match(/^\/fonts\/([a-f0-9]{64})$/);
  if(fontRoute&&method==='GET'){
    const profile=workspace.font(fontRoute[1]);
    if(native)return {url:'/user-fonts/'+profile.id+'.'+profile.extension};
    return {encoded:await workspace.driver.readFont(profile)};
  }
  if(path==='/pictures'&&method==='POST')return {id:await workspace.addPicture(body.encoded)};
  if(path.startsWith('/pictures/')&&method==='GET') {
    const id=validPictureId(path.slice('/pictures/'.length));
    if(native)return '/pictures/'+id;
    const data=await workspace.picture(id);
    return data?'data:image/jpeg;base64,'+data:'';
  }
  if(path==='/audio'&&method==='POST')return workspace.addAudio(body.encoded,body.ext);
  const audioRoute=path.match(/^\/audio\/([a-f0-9]{64})\.(m4a|webm|ogg|mp3|wav)$/);
  if(audioRoute&&method==='GET'){
    const id=validAudioId(audioRoute[1]),ext=validAudioExt(audioRoute[2]);
    if(native)return '/audio/'+id+'.'+ext;
    const data=await workspace.audio(id,ext);
    return data?'data:'+audioMime(ext)+';base64,'+data:'';
  }
  if(path==='/import'&&method==='POST'){const imported=await workspace.import(body);wordRevision++;return imported;}
  if(path==='/dictionaries')return {sources:(await manifest()).sources,update:{running:false,messages:[],error:null}};
  throw new AppError('当前版本没有此功能。',404);
}

let exportSequence=0;
const exports=new Map();
addEventListener('shihetan-export',event=>{const job=exports.get(event.detail.id);if(!job)return;exports.delete(event.detail.id);if(event.detail.ok)job.resolve(true);else if(event.detail.cancelled)job.resolve(false);else job.reject(new Error(event.detail.error||'文件保存失败。'));});
export async function exportDocument(filename,content,type='text/plain') {
  if(native) {
    const data=content instanceof Blob?await asBase64(content):content;
    return new Promise((resolve,reject)=>{const id=String(++exportSequence);exports.set(id,{resolve,reject});try{native.exportDocument(id,filename,type.split(';')[0],data);}catch(error){exports.delete(id);reject(error);}});
  }
  const cleanType=type.split(';')[0];
  const blob=content instanceof Blob?content:new Blob([content],{type});
  const isTouchIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(isTouchIOS&&typeof File==='function'&&typeof navigator.share==='function'){
    try{
      const file=new File([blob],filename,{type:cleanType});
      if(navigator.canShare?.({files:[file]})){
        await navigator.share({files:[file],title:filename});
        return true;
      }
    }catch(error){
      if(error?.name==='AbortError')return false;
    }
  }
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),4000);return Promise.resolve(true);
}
