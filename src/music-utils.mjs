export function lineKey(text,occurrence=0) {let hash=2166136261;for(const c of text){hash^=c.codePointAt(0);hash=Math.imul(hash,16777619);}return (hash>>>0).toString(16).padStart(8,'0')+'-'+occurrence;}

export function parseRhythmTemplate(input) {
  const tokens=input.trim()?input.trim().split(/\s+/):[];
  if(tokens.length>256)throw new Error('节奏模板最多 256 项。');
  return tokens.map(token=>{
    const prefix=token.startsWith('r')?'r':'';
    const notation=prefix?token.slice(1):token;
    const parts=notation.split('+').map(part=>{
      if(!/^\d+(?:\.\d+)?$/.test(part))throw new Error('节奏模板只填写拍数和休止，例如：1 0.5 0.5 2 r1。');
      return {duration:Number(part)};
    });
    const durations=parts.map(part=>part.duration);
    if(durations.some(n=>n<0.125||n>16)||durations.reduce((a,b)=>a+b,0)>32)throw new Error('单个时值须为 0.125–16 拍，一字总时值不能超过 32 拍。');
    return {token,parts,durations,duration:durations.reduce((a,b)=>a+b,0),rest:prefix==='r'};
  });
}
// Read old backups without restoring the removed pitch or melody UI.
export function rhythmTemplate(input) {
  return input.trim().split(/\s+/).filter(Boolean).map(token=>token.replace(/^[~^]/,'').replace(/(^|\+)[A-Ga-g][#b]?[0-8]:/g,'$1')).join(' ');
}
export function parseStoredRhythmTemplate(input){return parseRhythmTemplate(rhythmTemplate(input));}
export function buildPerformance(units,{template='',bpm=90,beats=4,events=[]}={}) {
  bpm=Number(bpm);beats=Number(beats);
  if(!Number.isFinite(bpm)||bpm<30||bpm>300||!Number.isInteger(beats)||beats<1||beats>12)throw new Error('BPM 应为 30–300，每小节为 1–12 拍。');
  let notes=parseStoredRhythmTemplate(template),estimated=false;
  if(!notes.length){notes=units.map(()=>({token:'1',durations:[1],duration:1,rest:false}));estimated=true;}
  let index=0,position=0;const cells=notes.map(note=>{
    const unit=note.rest?null:units[index++];
    const cell={...note,index:note.rest?null:index-1,unit:unit??null,startBeat:position,bar:Math.floor(position/beats)+1,beat:position%beats+1,marks:events.filter(e=>e.index===index-1&&!note.rest&&['stress','pause','breath','syncopation'].includes(e.type)).map(e=>e.type)};position+=note.duration;return cell;
  });
  const used=notes.filter(n=>!n.rest).length;
  return {cells,totalBeats:position,seconds:position*60/bpm,unitsPerBeat:position?units.length/position:0,unitsPerSecond:position?units.length/(position*60/bpm):0,unmappedUnits:Math.max(0,units.length-used),extraSlots:Math.max(0,used-units.length),estimated,bpm,beats,note:estimated?'未设置模板，暂按每单位一拍展示；这不是节奏适配结论。':'模板是手动对应关系，请结合实际唱法核对。'};
}
export function diffLines(before,after) {
  const a=before.split('\n'),b=after.split('\n');
  if(a.length*b.length>250000){let prefix=0;while(prefix<a.length&&prefix<b.length&&a[prefix]===b[prefix])prefix++;return [...a.slice(0,prefix).map(text=>({type:'same',text})),...a.slice(prefix).map(text=>({type:'removed',text})),...b.slice(prefix).map(text=>({type:'added',text}))];}
  const cols=b.length+1,table=new Uint16Array((a.length+1)*cols);
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)table[i*cols+j]=a[i]===b[j]?1+table[(i+1)*cols+j+1]:Math.max(table[(i+1)*cols+j],table[i*cols+j+1]);
  const result=[];let i=0,j=0;
  while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&a[i]===b[j])result.push({type:'same',text:a[i++]}),j++;else if(j<b.length&&(i===a.length||table[i*cols+j+1]>=table[(i+1)*cols+j]))result.push({type:'added',text:b[j++]});else result.push({type:'removed',text:a[i++]});}
  return result;
}
