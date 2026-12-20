import {randomUUID} from './identifiers.mjs';
import {AppError} from './errors.mjs';
import {unitsFor} from './phonetics.mjs';
import {parseStoredRhythmTemplate} from './music-utils.mjs';
import {normalizeRhymePattern} from './rhyme-pattern.mjs';

const string=(value,max=10000)=>{if(typeof value!=='string'||value.length>max)throw new AppError('写作资料的文本格式或长度不正确。');return value;};
const list=(value,max)=>{if(!Array.isArray(value)||value.length>max)throw new AppError('写作资料的项目数量不正确。');return value;};
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
export const emptyWritingData=()=>({repeatExceptions:[],lineSettings:{}});
export function normalizeWritingData(value={}) {
  if(!plain(value))throw new AppError('节奏或重复标记格式不正确。');
  const repeatExceptions=list(value.repeatExceptions??[],500).map(v=>string(v,2500));
  const settings=value.lineSettings??{};if(!plain(settings)||Object.keys(settings).length>500)throw new AppError('行标记数量不正确。');
  const lineSettings={};
  for(const [key,item] of Object.entries(settings)) {
    if(!/^[0-9a-f]{8}-\d+$/.test(key)||!plain(item))throw new AppError('行标记格式不正确。');
    const bpm=Number(item.bpm??90),beats=Number(item.beats??4);
    if(!Number.isFinite(bpm)||bpm<30||bpm>300||!Number.isInteger(beats)||beats<1||beats>12)throw new AppError('BPM 应为 30–300，每小节应为 1–12 拍。');
    const events=list(item.events??[],500).map(event=>{
      if(!Number.isInteger(event.index)||event.index<0||event.index>1000||!['stress','pause','breath','syncopation','sustain','high'].includes(event.type))throw new AppError('发音位置或节奏标记无效。');
      return {index:event.index,type:event.type};
    });
    const language=['zh','en','ja'].includes(item.language)?item.language:'';
    const template=string(item.template??'',3000);try{parseStoredRhythmTemplate(template);}catch(error){throw new AppError(error.message);}
    lineSettings[key]={sourceText:string(item.sourceText??'',2000),reading:string(item.reading??'',3000),language,template,bpm,beats,events};
  }
  const result={repeatExceptions,lineSettings};
  if(value.analysisSettings!==undefined){const settings=value.analysisSettings;if(!plain(settings)||!Number.isInteger(settings.count)||settings.count<1||settings.count>8||!['strict','natural','wide'].includes(settings.looseness))throw new AppError('多押分析设置无效。');result.analysisSettings={count:settings.count,looseness:settings.looseness,crossLanguage:!!settings.crossLanguage,joinJapanese:!!settings.joinJapanese,rhymePattern:normalizeRhymePattern(settings.rhymePattern,settings.count)};if(result.analysisSettings.crossLanguage&&result.analysisSettings.rhymePattern.mode==='focus')throw new AppError('混写分析暂使用逐位匹配。');}
  return result;
}
export function normalizeResources(value={},{newIds=false}={}) {
  if(!plain(value))throw new AppError('个人资料格式不正确。');
  const words=list(value.words??[],10000).map(item=>{
    const language=item.language;if(!['zh','en','ja'].includes(language))throw new AppError('个人词库需要指定语言。');
    const reading=string(item.reading,300).trim();let units;try{units=unitsFor(language,reading);}catch(error){throw new AppError(error.message);}
    if(units.length>24)throw new AppError('个人词条最多支持 24 个发音单位。');
    const text=string(item.text,100).trim();if(!text)throw new AppError('个人词条不能为空。');
    return {id:!newIds&&typeof item.id==='string'?string(item.id,50):randomUUID(),text,language,reading,meaning:string(item.meaning??'',2000),tags:string(item.tags??'',300),partOfSpeech:string(item.partOfSpeech??'',50),register:string(item.register??'',50),createdAt:string(item.createdAt??new Date().toISOString(),50)};
  });
  const snippets=list(value.snippets??[],10000).map(item=>({id:!newIds&&typeof item.id==='string'?string(item.id,50):randomUUID(),kind:item.kind==='alternative'?'alternative':'idea',text:string(item.text,20000),notes:string(item.notes??'',3000),tags:string(item.tags??'',300),songId:string(item.songId??'',50),sourceText:string(item.sourceText??'',20000),createdAt:string(item.createdAt??new Date().toISOString(),50)}));
  return {words,snippets};
}
export async function saveWritingData(store,id,body) {
  const normalized=normalizeWritingData(body.data);
  return store.mutate(d=>{
    const song=d.songs.find(s=>s.id===id);if(!song)throw new AppError('作品不存在。',404);
    if(song.content!==body.content||(song.writingRevision||0)!==body.revision)throw new AppError('正文或标记已变化，请重新分析后保存标记。',409);
    for(const item of Object.values(normalized.lineSettings))if(item.reading)try{unitsFor(item.language||song.language,item.reading);}catch(error){throw new AppError(error.message);}
    song.writingData=normalized;song.writingRevision=(song.writingRevision||0)+1;return {data:song.writingData,revision:song.writingRevision};
  });
}
export async function saveResource(store,kind,item) {
  if(!['words','snippets'].includes(kind))throw new AppError('资料类型无效。');
  const entry=normalizeResources({[kind]:[{...item,id:randomUUID(),createdAt:new Date().toISOString()}]})[kind][0];
  return store.mutate(d=>{d.resources??={words:[],snippets:[]};if(d.resources[kind].length>=10000)throw new AppError('资料库已满，请先导出整理。');d.resources[kind].unshift(entry);return entry;});
}
