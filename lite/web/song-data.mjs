import {AppError} from '../../src/errors.mjs';
import {unitsFor} from '../../src/phonetics.mjs';
import {fixedRanges} from './ci-mapping.mjs';
import {isFontKey,moveTextFormat,normalizeTextFormat} from './text-format.mjs';

import {AUDIO_EXTENSIONS,audioId} from './audio-files.mjs';

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const han=/^\p{Script=Han}$/u;
const color=/^#[0-9a-f]{6}$/i;
const identifier=/^[a-z0-9-]{1,60}$/;
export const pictureId=/^[a-f0-9]{64}$/;
export const defaultPaper=Object.freeze({
  font:'serif',size:20,titleSize:26,ink:'#294652',tint:'#e7f1f6',depth:38,texture:'plain'
});

function integer(value, min, max) {
  return Number.isInteger(value)&&value>=min&&value<=max;
}
function anchor(value,content) {
  return object(value)&&integer(value.at,0,content.length)&&han.test(value.char)&&content.startsWith(value.char,value.at);
}
function onePinyin(value) {
  try{return typeof value==='string'&&value.length<=16&&unitsFor('zh',value).length===1;}catch{return false;}
}
export function normalizeLiteSong(value,content) {
  if(value===undefined||value===null)return undefined;
  if(!object(value))throw new AppError('作品附加资料格式不正确。');
  const result=normalizeTextFormat(value,content);
  if(value.readings!==undefined) {
    if(!Array.isArray(value.readings)||value.readings.length>content.length)throw new AppError('逐字读音资料格式不正确。');
    const entries=new Map();
    for(const item of value.readings) {
      if(!anchor(item,content))continue;
      const reading=onePinyin(item.reading)?item.reading:undefined;
      const historical=/^(?:[1-9]|1[0-9]):[pz]$/.test(item.historical)?item.historical:undefined;
      if(reading||historical)entries.set(item.at,{at:item.at,char:item.char,...(reading?{reading}:{}),...(historical?{historical}:{})});
    }
    if(entries.size)result.readings=[...entries.values()].sort((a,b)=>a.at-b.at);
  }
  if(value.meters!==undefined) {
    if(!Array.isArray(value.meters)||value.meters.length>120)throw new AppError('词谱绑定资料格式不正确。');
    result.meters=value.meters.map(meter=>{
      if(!object(meter)||!identifier.test(meter.form)||!identifier.test(meter.version)||!identifier.test(meter.id)||
          !['cilin','thirteen'].includes(meter.system)||!Array.isArray(meter.ranges)||meter.ranges.length>128)throw new AppError('词谱绑定资料格式不正确。');
      const ranges=meter.ranges.map(range=>{
        if(!object(range)||!integer(range.line,0,127)||!integer(range.start,0,content.length)||!integer(range.end,range.start,content.length))throw new AppError('词谱和句子的对应范围不正确。');
        return {line:range.line,start:range.start,end:range.end,...(range.review?{review:true}:{})};
      });
      const references={};
      for(const [group,ref] of Object.entries(meter.references||{}))if(/^[A-Z]$/.test(group)&&anchor(ref,content))references[group]={at:ref.at,char:ref.char};
      return {id:meter.id,form:meter.form,version:meter.version,system:meter.system,ranges,references,
        hidden:!!meter.hidden,independent:!!meter.independent};
    });
  }
  if(object(value.paper)) {
    const paper=value.paper;
    result.paper={
      size:integer(paper.size,14,38)?paper.size:defaultPaper.size,
      font:isFontKey(paper.font)?paper.font:defaultPaper.font,
      ...(integer(paper.titleSize,16,56)?{titleSize:paper.titleSize}:{}),
      ink:color.test(paper.ink)?paper.ink:defaultPaper.ink,
      tint:color.test(paper.tint)?paper.tint:defaultPaper.tint,
      depth:integer(paper.depth,0,100)?paper.depth:defaultPaper.depth,
      texture:['plain','fiber','rice','water'].includes(paper.texture)?paper.texture:defaultPaper.texture
    };
  }
  for(const field of ['cover','banner']) {
    if(value[field]!==undefined) {
      if(!pictureId.test(value[field]))throw new AppError('作品配图引用格式不正确。');
      result[field]=value[field];
    }
  }
  if(value.hideBanner)result.hideBanner=true;
  if(typeof value.showTones==='boolean')result.showTones=value.showTones;
  if(typeof value.showRhymeColors==='boolean')result.showRhymeColors=value.showRhymeColors;
  if(typeof value.showLineCounts==='boolean')result.showLineCounts=value.showLineCounts;
  if(object(value.rhymeColor)) {
    const count=integer(value.rhymeColor.count,1,3)?value.rhymeColor.count:1;
    const internal=!!value.rhymeColor.internal;
    if(count!==1||internal)result.rhymeColor={count,internal};
  }
  if(object(value.lineLanguages)) {
    const langs={};
    for(const [k,v] of Object.entries(value.lineLanguages)) {
      if(typeof k==='string'&&k.length<=120&&['zh','en','ja'].includes(v)&&Object.keys(langs).length<500)langs[k]=v;
    }
    if(Object.keys(langs).length)result.lineLanguages=langs;
  }
  if(value.memos!==undefined){
    if(!Array.isArray(value.memos)||value.memos.length>20)throw new AppError('语音备忘资料格式不正确。');
    const memos=[];
    for(const memo of value.memos){
      if(!object(memo)||!audioId.test(memo.id)||!AUDIO_EXTENSIONS.includes(memo.ext))throw new AppError('语音备忘条目格式不正确。');
      const kind=memo.kind==='track'?'track':undefined;
      let markers;
      if(Array.isArray(memo.markers)&&memo.markers.length){
        markers=[];
        for(const mk of memo.markers.slice(0,30)){
          if(!object(mk)||typeof mk.timeSec!=='number'||!Number.isFinite(mk.timeSec)||mk.timeSec<0||mk.timeSec>3600)continue;
          const label=typeof mk.label==='string'?mk.label.trim().slice(0,30):'';
          if(label)markers.push({timeSec:Math.round(mk.timeSec*10)/10,label});
        }
        if(!markers.length)markers=undefined;
      }
      memos.push({
        id:memo.id,
        ext:memo.ext,
        ...(kind?{kind}:{}),
        title:typeof memo.title==='string'?memo.title.trim().slice(0,60):'',
        durationMs:integer(memo.durationMs,0,3600000)?memo.durationMs:0,
        createdAt:typeof memo.createdAt==='string'&&memo.createdAt.length<=40?memo.createdAt:new Date().toISOString(),
        ...(markers?{markers}:{})
      });
    }
    if(memos.length)result.memos=memos;
  }
  return Object.keys(result).length?result:undefined;
}

// A textarea selection lets us disambiguate insertion/deletion of repeated characters.
function changedSpan(before,after,edit) {
  const delta=after.length-before.length;
  if(edit) {
    let {start,end}=edit;
    if(start===end&&delta<0) {
      if(edit.type==='deleteContentBackward')start=Math.max(0,start+delta);
      if(edit.type==='deleteContentForward')end=Math.min(before.length,end-delta);
    }
    const newEnd=end+delta;
    if(newEnd>=start&&before.slice(0,start)===after.slice(0,start)&&before.slice(end)===after.slice(newEnd))return {start,end,newEnd};
  }
  let start=0,end=before.length,newEnd=after.length;
  while(start<end&&start<newEnd&&before[start]===after[start])start++;
  while(end>start&&newEnd>start&&before[end-1]===after[newEnd-1]){end--;newEnd--;}
  return {start,end,newEnd};
}

export function remapLiteSong(data,before,after,edit) {
  if(!data||before===after)return data;
  const {start,end,newEnd}=changedSpan(before,after,edit);
  const delta=newEnd-end;
  const point=at=>at<start?at:at>=end?at+delta:null;
  const updateAnchor=item=>{
    const at=point(item.at);
    return at!==null&&after.startsWith(item.char,at)?{...item,at}:null;
  };
  const result=moveTextFormat(data,before,after,{start,end,newEnd});
  if(data.readings)result.readings=data.readings.map(updateAnchor).filter(Boolean);
  if(data.meters)result.meters=data.meters.map(meter=>{
    const references=Object.fromEntries(Object.entries(meter.references||{}).map(([group,ref])=>[group,updateAnchor(ref)]).filter(([,ref])=>ref));
    // The dedicated editor has fixed slots. Its caller replaces the edited row and
    // rebuilds the ranges from those slots after this update moves the anchors.
    const structural=/[\r\n]/.test(before.slice(start,end)+after.slice(start,newEnd));
    const ranges=meter.ranges.map(range=>{
      const joinsAtStart=structural&&end===range.start&&end>start;
      const joinsAtEnd=structural&&start===range.end&&end>start;
      if((range.end<start||range.end===start&&end>start)&&!joinsAtEnd)return range;
      const insertionAtStart=start===end&&end===range.start;
      const ownsInsertion=insertionAtStart&&!structural&&!meter.ranges.some(other=>other!==range&&other.end===start);
      if(end<=range.start&&!ownsInsertion&&!joinsAtStart)return {...range,start:range.start+delta,end:range.end+delta};
      const from=Math.min(range.start,start);
      const to=range.end>=end?range.end+delta:newEnd;
      const uncertain=structural||start<range.start||end>range.end||to<=from;
      return {...range,start:from,end:Math.max(from,to),...(uncertain?{review:true}:{})};
    });
    return {...meter,ranges:meter.independent?fixedRanges(after,meter.ranges.length):ranges,references};
  });
  return normalizeLiteSong(result,after);
}

export function pictureReferences(songs) {
  const ids=new Set();
  for(const song of songs)for(const item of [song,...(song.versions||[])]) {
    if(item.lite?.cover)ids.add(item.lite.cover);
    if(item.lite?.banner)ids.add(item.lite.banner);
  }
  return ids;
}

export function audioReferences(songs) {
  const map=new Map();
  for(const song of songs)for(const item of [song,...(song.versions||[])]) {
    for(const memo of item.lite?.memos||[])map.set(memo.id,memo.ext);
  }
  return map;
}
