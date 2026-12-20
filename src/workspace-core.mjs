import {randomUUID} from './identifiers.mjs';
import {normalizeWritingData,normalizeResources} from './writing-data.mjs';
import {AppError} from './errors.mjs';
export function text(value,max=100000){if(typeof value!=='string'||value.length>max)throw new AppError('文本格式或长度不正确。');return value;}
export const blankWorkspace=()=>({schemaVersion:1,songs:[],favorites:[],feedback:[],resources:{words:[],snippets:[]},settings:{fontSize:22}});
export function loadWorkspace(value){const state=value??blankWorkspace();if(state.schemaVersion!==1||!Array.isArray(state.songs))throw new AppError('不支持的作品文件版本。');state.favorites??=[];state.feedback??=[];state.resources??={words:[],snippets:[]};state.settings??={};if(!Array.isArray(state.favorites)||!Array.isArray(state.feedback)||!Array.isArray(state.resources.words)||!Array.isArray(state.resources.snippets))throw new AppError('作品资料格式无效，请保留数据并导入备份。');return state;}
export class WorkspaceCore {
  constructor({songExtras}={}){this.queue=Promise.resolve();this.songExtras=songExtras;}
  extras(data,content) {
    const lite=this.songExtras?.(data.lite,content);
    return lite?{lite}:{};
  }
  song(id) { const song=this.state.songs.find(x=>x.id===id); if(!song) throw new AppError('作品不存在。',404); return structuredClone(song); }
  create(data={}) {
    return this.mutate(draft=>{
      const song={id:randomUUID(),title:text(data.title??'未命名作品',200),content:text(data.content??''),notes:text(data.notes??'',20000),language:['zh','en','ja'].includes(data.language)?data.language:'zh',style:data.style==='rap'?'rap':'pop',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),revision:1,versions:[]};
      Object.assign(song,this.extras(data,song.content));
      draft.songs.unshift(song);return song;
    });
  }
  save(id,data) {
    return this.mutate(draft=>{
      const song=draft.songs.find(x=>x.id===id);if(!song) throw new AppError('作品不存在。',404);
      if(data.revision!==song.revision) throw new AppError('这首作品已在其他页面更新。当前内容已保留，请先导出或另存一份。',409);
      if(data.title!==undefined)song.title=text(data.title,200);
      if(data.content!==undefined)song.content=text(data.content);
      if(data.notes!==undefined)song.notes=text(data.notes,20000);
      if(['zh','en','ja'].includes(data.language))song.language=data.language;
      if(['rap','pop'].includes(data.style))song.style=data.style;
      if(this.songExtras&&Object.hasOwn(data,'lite')){
        delete song.lite;
        Object.assign(song,this.extras(data,song.content));
      }
      song.revision++;song.updatedAt=new Date().toISOString();return song;
    });
  }
  snapshot(id,label='手动快照') {
    return this.mutate(draft=>{
      const song=draft.songs.find(x=>x.id===id);if(!song)throw new AppError('作品不存在。',404);
      song.versions.unshift({id:randomUUID(),label:text(label,100),title:song.title,content:song.content,notes:song.notes,writingData:structuredClone(song.writingData??{}),...this.extras(song,song.content),createdAt:new Date().toISOString()});
      song.versions=song.versions.slice(0,50);return song.versions;
    });
  }
  restore(id,versionId,revision) {
    return this.mutate(draft=>{
      const song=draft.songs.find(x=>x.id===id);if(!song)throw new AppError('作品不存在。',404);
      if(song.revision!==revision)throw new AppError('作品已更新，请刷新版本列表后再恢复。',409);
      const v=song.versions.find(x=>x.id===versionId);if(!v)throw new AppError('版本不存在。',404);
      song.versions.unshift({id:randomUUID(),label:'恢复前自动保存',title:song.title,content:song.content,notes:song.notes,writingData:structuredClone(song.writingData??{}),...this.extras(song,song.content),createdAt:new Date().toISOString()});
      song.title=v.title;song.content=v.content;song.notes=v.notes;song.writingData=normalizeWritingData(v.writingData??{});
      if(this.songExtras){delete song.lite;Object.assign(song,this.extras(v,v.content));}
      song.writingRevision=(song.writingRevision||0)+1;song.versions=song.versions.slice(0,50);song.revision++;song.updatedAt=new Date().toISOString();return song;
    });
  }
  favorite(item) { return this.mutate(d=>{ const key=text(item.text,100)+'|'+text(item.language,10)+'|'+text(item.reading,300);const i=d.favorites.findIndex(x=>x.key===key);if(i>=0)d.favorites.splice(i,1);else d.favorites.unshift({key,text:item.text,language:item.language,reading:item.reading,createdAt:new Date().toISOString()});return d.favorites; }); }
  feedback(item) { return this.mutate(d=>{ if(!['yes','maybe','no'].includes(item.verdict))throw new AppError('反馈类型错误。');const entry={query:text(item.query,100),candidate:text(item.candidate,100),language:text(item.language,10),...(item.candidateLanguage?{candidateLanguage:text(item.candidateLanguage,10)}:{}),verdict:item.verdict,createdAt:new Date().toISOString()};d.feedback=d.feedback.filter(x=>!(x.query===entry.query&&x.candidate===entry.candidate&&x.language===entry.language&&(x.candidateLanguage||'')===(entry.candidateLanguage||'')));d.feedback.push(entry);return entry; }); }
  async import(payload,{augment}={}) {
    if(payload?.format!=='yuyun-backup'||payload.schemaVersion!==1||!Array.isArray(payload.songs)||payload.songs.length>500)throw new AppError('请选择诗鹤滩导出的备份文件。');
    // Fully validate before making any changes. Imported copies never overwrite existing songs.
    const songs=payload.songs.map(s=>({title:text(s.title,200),content:text(s.content),notes:text(s.notes??'',20000),language:['zh','en','ja'].includes(s.language)?s.language:'zh',style:s.style==='rap'?'rap':'pop',writingData:normalizeWritingData(s.writingData??{}),writingRevision:0,...this.extras(s,s.content),versions:(Array.isArray(s.versions)?s.versions:[]).slice(0,50).map(v=>({id:randomUUID(),label:text(v.label??'导入版本',100),title:text(v.title,200),content:text(v.content),notes:text(v.notes??'',20000),writingData:normalizeWritingData(v.writingData??{}),...this.extras(v,v.content),createdAt:text(v.createdAt??new Date().toISOString(),50)}))}));
    const favorites=(Array.isArray(payload.favorites)?payload.favorites:[]).slice(0,10000).map(f=>({text:text(f.text,100),language:text(f.language,10),reading:text(f.reading,300),createdAt:text(f.createdAt??new Date().toISOString(),50)})).map(f=>({...f,key:f.text+'|'+f.language+'|'+f.reading}));
    const feedback=(Array.isArray(payload.feedback)?payload.feedback:[]).slice(0,10000).map(f=>{if(!['yes','maybe','no'].includes(f.verdict))throw new AppError('备份中的听感反馈格式不正确。');return {query:text(f.query,100),candidate:text(f.candidate,100),language:text(f.language,10),...(f.candidateLanguage?{candidateLanguage:text(f.candidateLanguage,10)}:{}),verdict:f.verdict,createdAt:text(f.createdAt??new Date().toISOString(),50)};});
    const resources=normalizeResources(payload.resources??{},{newIds:true});
    return this.mutate(d=>{
      const now=new Date().toISOString();const added=songs.map(s=>({...s,id:randomUUID(),createdAt:now,updatedAt:now,revision:1}));
      const songIds=new Map(payload.songs.map((s,index)=>[s.id,added[index].id]));
      d.songs.unshift(...added);for(const f of favorites)if(!d.favorites.some(x=>x.key===f.key))d.favorites.push(f);for(const f of feedback)if(!d.feedback.some(x=>x.query===f.query&&x.candidate===f.candidate&&x.language===f.language&&(x.candidateLanguage||'')===(f.candidateLanguage||'')))d.feedback.push(f);
      d.resources??={words:[],snippets:[]};for(const word of resources.words)if(!d.resources.words.some(w=>w.text===word.text&&w.language===word.language&&w.reading===word.reading))d.resources.words.push(word);
      d.resources.snippets.push(...resources.snippets.map(s=>({...s,songId:songIds.get(s.songId)||''})));
      augment?.(d);return added;
    });
  }
  export() { return {format:'yuyun-backup',schemaVersion:1,exportedAt:new Date().toISOString(),songs:structuredClone(this.state.songs),favorites:structuredClone(this.state.favorites),feedback:structuredClone(this.state.feedback),resources:structuredClone(this.state.resources??{words:[],snippets:[]})}; }
}
