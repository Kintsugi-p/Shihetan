import {WorkspaceCore,loadWorkspace,text} from '../../src/workspace-core.mjs';
import {AppError} from '../../src/errors.mjs';
import {normalizeLiteSong,pictureReferences,audioReferences} from './song-data.mjs';
import {MAX_BACKUP,asBase64,validPictureId,verifyPicture} from './pictures.mjs';
import {fontProfile,verifyFont} from './font-files.mjs';
import {validAudioExt,validAudioId,verifyAudio} from './audio-files.mjs';
export {blankWorkspace} from '../../src/workspace-core.mjs';

export class LiteStore extends WorkspaceCore {
  constructor(driver){super({songExtras:normalizeLiteSong});this.driver=driver;}
  async init(){this.state=loadWorkspace(await this.driver.read());this.recovered=!!this.driver.recovered;return this;}
  mutate(fn){const operation=this.queue.then(async()=>{const draft=structuredClone(this.state),result=await fn(draft);await this.driver.write(draft);this.state=draft;return structuredClone(result);});this.queue=operation.catch(()=>{});return operation;}
  async addPicture(encoded) {
    const id=await verifyPicture(encoded);
    await this.driver.writePicture(id,encoded);
    return id;
  }
  async picture(id) {
    return this.driver.readPicture(validPictureId(id));
  }
  async addAudio(encoded,ext='m4a') {
    const cleanExt=validAudioExt(ext);
    const id=await verifyAudio(encoded,undefined,cleanExt);
    await this.driver.writeAudio(id,cleanExt,encoded);
    return {id,ext:cleanExt};
  }
  async audio(id,ext='m4a') {
    return this.driver.readAudio(validAudioId(id),validAudioExt(ext));
  }
  trash(id) {
    return this.mutate(draft=>{
      const index=draft.songs.findIndex(song=>song.id===id);
      if(index===-1)throw new AppError('作品不存在。',404);
      const [song]=draft.songs.splice(index,1);
      (draft.liteTrash??=[]).unshift({song,deletedAt:new Date().toISOString()});
      return {id:song.id};
    });
  }
  restoreTrash(id) {
    return this.mutate(draft=>{
      const index=(draft.liteTrash||[]).findIndex(item=>item.song.id===id);
      if(index===-1)throw new AppError('这首作品已恢复或已不存在。',404);
      const [entry]=draft.liteTrash.splice(index,1);
      draft.songs.unshift(entry.song);
      return entry.song;
    });
  }
  deleteTrash(id) {
    return this.mutate(draft=>{
      const index=(draft.liteTrash||[]).findIndex(item=>item.song.id===id);
      if(index===-1)throw new AppError('这首作品已不存在。',404);
      draft.liteTrash.splice(index,1);
      return {id};
    });
  }
  clearTrash() {
    return this.mutate(draft=>{
      const count=(draft.liteTrash||[]).length;
      draft.liteTrash=[];
      return {cleared:count};
    });
  }
  favoriteTunes(){return [...(this.state.liteFavoriteTunes||[])];}
  toggleFavoriteTune(name) {
    const clean=text(name,80).trim();
    if(!clean)throw new AppError('词牌名称无效。');
    return this.mutate(draft=>{
      const list=new Set(draft.liteFavoriteTunes||[]);
      if(list.has(clean))list.delete(clean);
      else list.add(clean);
      draft.liteFavoriteTunes=[...list];
      return [...list];
    });
  }
  fonts(){return structuredClone(this.state.liteFonts||[]);}
  font(id){
    const entry=this.fonts().find(item=>item.id===id);
    if(!entry)throw new AppError('本机未找到这个字体。',404);
    return fontProfile(entry);
  }
  async addFont(body) {
    const profile=fontProfile(body);
    await verifyFont(body.encoded,profile);
    await this.driver.writeFont(profile,body.encoded);
    return this.mutate(draft=>{
      const fonts=draft.liteFonts??=[];
      const known=fonts.find(font=>font.id===profile.id);
      if(known)return known;
      fonts.push(profile);
      return profile;
    });
  }
  async exportBundle() {
    await this.queue;
    const backup=this.export(),ids=pictureReferences(backup.songs),audioRefs=audioReferences(backup.songs);
    const fonts=this.fonts();
    const favTunes=this.favoriteTunes();
    if(favTunes.length)backup.liteFavoriteTunes=favTunes;
    if(!ids.size&&!fonts.length&&!audioRefs.size)return backup;
    if(ids.size)backup.litePictures={};
    if(fonts.length)backup.liteFonts=[];
    if(audioRefs.size)backup.liteAudio={};
    let size=new TextEncoder().encode(JSON.stringify(backup)).length;
    function expand(bytes) {
      size+=bytes;
      if(size>MAX_BACKUP)throw new AppError('配图、字体或录音使这份备份超过 72 MB。');
    }
    for(const id of ids){
      const picture=await this.picture(id);
      if(!picture)throw new AppError('作品中的配图未能读取，请检查后再备份。');
      expand(picture.length+id.length+8);
      backup.litePictures[id]=picture;
    }
    for(const profile of fonts){
      const encoded=await this.driver.readFont(profile);
      if(!encoded)throw new AppError('未能读取本机导入的字体。');
      const entry={...profile,encoded};
      expand(new TextEncoder().encode(JSON.stringify(profile)).length+encoded.length+14);
      backup.liteFonts.push(entry);
    }
    for(const [id,ext] of audioRefs){
      const encoded=await this.audio(id,ext);
      if(!encoded)throw new AppError('作品中的语音备忘未能读取，请检查后再备份。');
      expand(encoded.length+id.length+ext.length+24);
      backup.liteAudio[id]={ext,encoded};
    }
    return backup;
  }
  async import(payload) {
    if(payload?.liteFonts===undefined&&payload?.liteAudio===undefined&&payload?.liteFavoriteTunes===undefined&&!payload?.songs?.some?.(song=>song?.lite||song?.versions?.some?.(version=>version?.lite)))return super.import(payload);
    if(payload.format!=='yuyun-backup'||payload.schemaVersion!==1||!Array.isArray(payload.songs)||payload.songs.length>500)
      throw new AppError('请选择诗鹤滩导出的备份文件。');
    const pictures=payload.litePictures||{};
    const audioMap=payload.liteAudio||{};
    const prepared=payload.songs.map(song=>({
      lite:normalizeLiteSong(song.lite,text(song.content)),
      versions:(Array.isArray(song.versions)?song.versions:[]).slice(0,50).map(version=>({lite:normalizeLiteSong(version.lite,text(version.content))}))
    }));
    const ids=pictureReferences(prepared);
    const audioRefs=audioReferences(prepared);
    const files=payload.liteFonts??[];
    if(!Array.isArray(files))throw new AppError('备份中的字体资料格式不正确。');
    const fonts=files.map(fontProfile);
    const importedFavTunes=Array.isArray(payload.liteFavoriteTunes)?payload.liteFavoriteTunes.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim().slice(0,80)):[];
    // Stage content-addressed files before committing any song references.
    // If the workspace transaction fails, no existing song is changed.
    for(const id of ids)await verifyPicture(pictures[id],id);
    for(const [i,font] of fonts.entries())await verifyFont(files[i].encoded,font);
    for(const [id,ext] of audioRefs){
      const entry=audioMap[id];
      if(!entry||entry.ext!==ext)throw new AppError('备份中的语音备忘校验失败。');
      await verifyAudio(entry.encoded,id,ext);
    }
    for(const id of ids)await this.driver.writePicture(id,pictures[id]);
    for(const [i,font] of fonts.entries())await this.driver.writeFont(font,files[i].encoded);
    for(const [id,ext] of audioRefs)await this.driver.writeAudio(id,ext,audioMap[id].encoded);
    return super.import(payload,{augment(draft){
      if(fonts.length){
        const byId=new Map(fonts.map(font=>[font.id,font]));
        for(const font of draft.liteFonts||[])byId.set(font.id,font);
        draft.liteFonts=[...byId.values()];
      }
      if(importedFavTunes.length){
        draft.liteFavoriteTunes=[...new Set([...(draft.liteFavoriteTunes||[]),...importedFavTunes])];
      }
    }});
  }
}

export function createBrowserDriver() {
  let database;
  const open=()=>database||(database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('shihetan-lite',4);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('workspace'))db.createObjectStore('workspace');
      if(!db.objectStoreNames.contains('pictures'))db.createObjectStore('pictures');
      if(!db.objectStoreNames.contains('fonts'))db.createObjectStore('fonts');
      if(!db.objectStoreNames.contains('audio'))db.createObjectStore('audio');
    };
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(new Error('无法打开本机作品存储。'));
  }));
  async function read(store,key){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const request=db.transaction(store).objectStore(store).get(key);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  async function write(store,key,value){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const transaction=db.transaction(store,'readwrite');
      transaction.objectStore(store).put(value,key);
      transaction.oncomplete=()=>resolve();
      transaction.onerror=()=>reject(transaction.error);
      transaction.onabort=()=>reject(transaction.error||new Error('作品保存未完成。'));
    });
  }
  return {
    read:()=>read('workspace','current'),write:value=>write('workspace','current',value),
    readPicture:id=>read('pictures',id),writePicture:(id,value)=>write('pictures',id,value),
    readFont:profile=>read('fonts',profile.id),writeFont:(profile,encoded)=>write('fonts',profile.id,encoded),
    readAudio:(id,ext)=>read('audio',id+'.'+ext),writeAudio:(id,ext,encoded)=>write('audio',id+'.'+ext,encoded)
  };
}

export function createNativeDriver(bridge) {
  const unpack=result=>{const value=JSON.parse(result);if(!value.ok)throw new AppError(value.error||'作品读写失败。');return value;};
  const driver={
    recovered:false,
    async read(){const result=unpack(bridge.readWorkspace());driver.recovered=!!result.recovered;return result.workspace;},
    async write(state){unpack(bridge.writeWorkspace(JSON.stringify(state)));},
    async writePicture(id,encoded){unpack(bridge.writePicture(id,encoded));},
    async writeFont(profile,encoded){unpack(bridge.writeFont(profile.id,profile.extension,encoded));},
    async readFont(profile){
      const response=await fetch('/user-fonts/'+profile.id+'.'+profile.extension);
      if(!response.ok)throw new AppError('未能读取本机导入的字体。');
      return asBase64(await response.blob());
    },
    async readPicture(id){
      const response=await fetch('/pictures/'+validPictureId(id));
      if(!response.ok)throw new AppError('未能读取作品配图。');
      return asBase64(await response.blob());
    },
    async writeAudio(id,ext,encoded){
      if(!bridge.writeAudio)throw new AppError('当前安装包不支持语音备忘，请升级新版 APK。');
      unpack(bridge.writeAudio(id,ext,encoded));
    },
    async readAudio(id,ext){
      const response=await fetch('/audio/'+validAudioId(id)+'.'+validAudioExt(ext));
      if(!response.ok)throw new AppError('未能读取语音备忘。');
      return asBase64(await response.blob());
    }
  };
  return driver;
}
