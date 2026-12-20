import {mandarinGroup,pinyinIdentity} from '../../src/mandarin-rhyme.mjs';
import {pageBounds} from '../../src/lexicon-core.mjs';
const han=/^\p{Script=Han}$/u;
export const isHan=char=>han.test(char);
const unitsChar=/[\p{L}\p{N}]/u;
const stopChar=/[\r\n，、。；：？！,.!?:;]/u;
const tones={p:'平',z:'仄'};
const sectionLabels='〇一二三四五六七八九十';
const chineseNumber=num=>num<=10?sectionLabels[num]:'十'+sectionLabels[num-10];
const historicalLabel=number=>'第'+chineseNumber(Number(number))+'部';
const toneOf=unit=>['1','2'].includes(unit?.tone)?'p':['3','4'].includes(unit?.tone)?'z':'';

export function cilinIndex(data) {
  const index=new Map();
  for(const {number,tone,label,characters} of data.groups) {
    for(const glyph of characters) {
      for(const char of new Set([glyph,data.aliases[glyph]||glyph])) {
        if(!index.has(char))index.set(char,new Map());
        const group=String(number),id=group+':'+tone,entry=index.get(char);
        if(!entry.has(id))entry.set(id,{id,group,tone,labels:[]});
        if(!entry.get(id).labels.includes(label))entry.get(id).labels.push(label);
      }
    }
  }
  return index;
}
export function historicalChoices(index,char) {
  return [...(index.get(char)?.values()||[])].map(option=>({...option,
    label:historicalLabel(option.group)+' · '+(Number(option.group)>=15?'入声':tones[option.tone]+'声')+
      ' · '+option.labels.join('、')
  }));
}
export function splitCiLine(text,start=0) {
  const characters=[],stops=new Set();
  let at=start;
  for(const char of text) {
    if(unitsChar.test(char))characters.push({char,at});
    else if(stopChar.test(char))stops.add(characters.length);
    at+=char.length;
  }
  return {characters,stops:[...stops].filter(n=>n>0&&n<characters.length)};
}

function classify(char,system,index,modern,choice) {
  if(system==='cilin') {
    const options=historicalChoices(index,char);
    const chosen=options.find(item=>item.id===choice?.historical);
    const possible=chosen?[chosen]:options;
    const tone=possible[0]?.tone||'';
    return {options,selected:chosen?.id,group:possible.length===1?possible[0].group:'',
      tone:possible.every(item=>item.tone===tone)?tone:'',possible};
  }
  const group=mandarinGroup(modern);
  const tone=toneOf(modern);
  return {options:modern?.options||[],reading:modern?.label,selected:modern?.selected,group,tone,
    possible:group?[{group,tone}]:[]};
}

async function modernUnits(lexicon,text,start,end,readings) {
  if(start>=end||!text.slice(start,end).trim())return new Map();
  const choices=readings.filter(item=>item.at>=start&&item.at<end).map(item=>({...item,at:item.at-start}));
  const analysis=await lexicon.analyze('zh',text.slice(start,end),'',choices);
  return new Map(analysis.units.map(unit=>[unit.start+start,unit]));
}

export async function checkCi(form, meter, content, readings, index, lexicon) {
  const saved=new Map(readings.map(item=>[item.at,item]));
  const byLine=new Map();
  const groupRefs={};
  const referenceSounds={};
  const rows=[];
  for(const [group,ref] of Object.entries(meter.references||{})) {
    if(!content.startsWith(ref.char,ref.at))continue;
    let modern;
    if(meter.system==='thirteen') {
      const map=await modernUnits(lexicon,content,ref.at,ref.at+ref.char.length,readings);
      modern=map.get(ref.at);
    }
    const sound=classify(ref.char,meter.system,index,modern,saved.get(ref.at));
    referenceSounds[group]={...sound,...ref};
    if(sound.group)groupRefs[group]={group:sound.group,char:ref.char,at:ref.at,external:true};
  }
  for(const range of [...meter.ranges].sort((a,b)=>a.line-b.line)) {
    const line=form.lines[range.line];
    if(!line)continue;
    const issues=[];
    const row={line:range.line,start:range.start,end:range.end,issues,characters:[]};
    const issue=(kind,severity,message,slot)=>issues.push({kind,severity,message,...(slot===undefined?{}:{slot})});
    rows.push(row);byLine.set(range.line,row);
    if(range.review) {
      issue('mapping','pending','正文结构已变动，请重新指定这句。');
      continue;
    }
    const text=content.slice(range.start,range.end);
    const {characters,stops}=splitCiLine(text,range.start);
    if(!characters.length) {
      issue('length','pending','尚未填写 · '+line.slots.length+' 字');
      continue;
    }
    if(characters.length!==line.slots.length) {
      const difference=characters.length-line.slots.length;
      issue('length','error',(difference>0?'多 ':'少 ')+Math.abs(difference)+' 字，谱定 '+line.slots.length+' 字。');
    }
    if(characters.length===line.slots.length) {
      const expected=line.restAlternatives?[line.restAlternatives]:line.stops.map(place=>[place]);
      for(const options of expected) {
        if(!stops.some(place=>options.includes(place)))issue('stops','error','请核对第 '+options.join('／')+' 字后的句读。',options[0]-1);
      }
      for(const stop of stops) {
        if(!expected.some(options=>options.includes(stop)))issue('stops','error','第 '+stop+' 字后的停顿与所选谱体不同。',stop-1);
      }
      if(line.restAlternatives&&stops.length>1)issue('stops','error','此句只设一处微读。');
    }
    const modern=meter.system==='thirteen'?await modernUnits(lexicon,content,range.start,range.end,readings):null;
    for(const [slot,{char,at}] of characters.entries()) {
      const sound=classify(char,meter.system,index,modern?.get(at),saved.get(at));
      row.characters.push({char,at,...sound});
      const expected=line.slots[slot];
      if(!expected||expected==='*')continue;
      const exception=meter.system==='cilin'&&form.exceptions?.find(item=>item.line===range.line&&item.slot===slot&&item.char===char);
      if(exception){issue('exception','info',exception.note,slot);continue;}
      if(!sound.tone) {
        issue('tone','pending','「'+char+'」待读音确认，此位需'+tones[expected]+'。',slot);
      }else if(sound.tone!==expected) {
        issue('tone','error','「'+char+'」需用'+tones[expected]+'声。',slot);
      }
    }
    if(line.group&&characters.length===line.slots.length) {
      const tail=row.characters.at(-1);
      if(!tail.group||!tail.tone)issue('rhyme','pending','韵脚「'+tail.char+'」待定韵，点字确认。',characters.length-1);
      else if(tail.tone===line.tone&&!groupRefs[line.group]&&!referenceSounds[line.group])groupRefs[line.group]={group:tail.group,char:tail.char,at:tail.at};
    }
  }
  for(const row of rows) {
    const line=form.lines[row.line],tail=row.characters.at(-1);
    if(!line.group||!tail||row.characters.length!==line.slots.length)continue;
    const target=groupRefs[line.group];
    if(target&&tail.group&&tail.group!==target.group) {
      row.issues.push({kind:'rhyme',severity:'error',slot:row.characters.length-1,
        message:'「'+tail.char+'」与 '+line.group+' 组「'+target.char+'」韵部不同。'});
    }
    if(referenceSounds[line.group]&&!target&&tail.group)row.issues.push({
      kind:'rhyme',severity:'pending',message:line.group+' 组的指定参照字尚待定韵。'
    });
    const previous=form.changes?.[line.group];
    if(previous&&!form.lines.slice(0,row.line).some(item=>item.group===line.group)) {
      const earlier=groupRefs[previous];
      if(earlier&&target&&earlier.group===target.group)
        row.issues.push({kind:'change',severity:'error',message:'此处应从 '+previous+' 组换韵。'});
      if(!earlier)row.issues.push({kind:'change',severity:'pending',message:'换韵的前一组未定。可指定原稿里的参照字。'});
    }
    if(line.repeat) {
      const reference=byLine.get(line.repeatFrom)?.characters;
      if(!reference?.length)row.issues.push({kind:'repeat',severity:'pending',message:'尚无叠句／叠韵的上一句。'});
      else {
        const same=line.repeat==='line'?reference.map(item=>item.char).join('')===row.characters.map(item=>item.char).join(''):
          reference.at(-1).char===tail.char;
        if(!same)row.issues.push({kind:'repeat',severity:'error',message:line.repeat==='line'?'此处应叠上一句。':'此处应复用上一句韵脚。'});
      }
    }
  }
  return {rows,groups:groupRefs,referenceSounds};
}

export async function ciRhymes(lexicon,index,params) {
  const {query='',constraint:{tone,group,system,exclude,single,contextual}= {},ending}=params;
  if(!['p','z','*'].includes(tone)||!['cilin','thirteen'].includes(system))throw new Error('请选择词谱中的韵位。');
  const {offset,limit}=pageBounds(params);
  const key=JSON.stringify({kind:'ci',...params,offset:undefined,limit:undefined});
  const choices=new Map((params.readingChoices||[]).map(item=>[item.at,item]));
  const units=contextual?splitCiLine(query).characters.map(({char,at})=>{
    const sound=classify(char,'cilin',index,null,choices.get(at));
    const option=sound.possible.length===1?sound.possible[0]:null;
    return {char,start:at,...sound,key:option?.id,label:option?.label||'古音待确认',historical:true};
  }):[];
  const count=contextual?Math.max(1,Math.min(Number(params.count)||1,units.length,8)):1;
  const tails=units.slice(-count);
  const needed=system==='cilin'&&contextual;
  function matchHistory(entry) {
    const characters=splitCiLine(entry.text).characters.slice(-count);
    return tails.map((unit,i)=>{
      const char=characters[i]?.char;
      const options=index.get(char);
      const accepted=!!unit.key&&characters.length===tails.length&&!!options?.has(unit.key);
      return {accepted,exact:accepted&&options.size===1,target:unit.label,targetText:unit.char,
        candidate:char||'—',relation:accepted?(options.size===1?'同部同声':'同部有对应古音，需核对'):unit.key?'不同韵部或声类':'待读音确认'};
    });
  }
  let candidates=lexicon.cache.get(key);
  if(!candidates) {
    const dictionary=await lexicon.load('zh'),seen=new Set();
    candidates=[];
    for(const entry of dictionary.entries) {
      if(needed&&!ending&&(tails.length<count||tails.some(unit=>!unit.key)))break;
      const n=entry.units.length;
      if(single&&!ending&&n!==1||ending&&(n<2||!entry.text.endsWith(ending.char)||
          ending.reading&&pinyinIdentity(entry.units.at(-1).label)!==pinyinIdentity(ending.reading)))continue;
      if(params.length&&(!single||ending)&&n!==Number(params.length))continue;
      if(params.vocabulary==='classical'&&!entry.attested||params.vocabulary==='general'&&entry.extended)continue;
      if(needed&&!ending&&entry.text===query)continue;
      const char=Array.from(entry.text).at(-1),unit=entry.units.at(-1);
      const possible=system==='cilin'?[...(index.get(char)?.values()||[])]:[{group:mandarinGroup(unit),tone:toneOf(unit)}];
      const matches=possible.filter(item=>item.group&&(!group||group===item.group)&&
        (!exclude||exclude!==item.group)&&(tone==='*'||item.tone===tone));
      if(!matches.length&&(!needed||!ending))continue;
      const pairs=needed?matchHistory(entry):[];
      const allMatched=!needed||pairs.every(pair=>pair.accepted);
      if(!allMatched&&!ending)continue;
      const id=entry.text+'|'+entry.reading;
      if(seen.has(id))continue;
      seen.add(id);
      const rhymeLabel=matches.map(item=>system==='cilin'?historicalLabel(item.group)+' · '+tones[item.tone]:item.group+'辙 · '+tones[item.tone]).join(' / ');
      candidates.push({entry,rhymeLabel,ambiguous:possible.length>1||pairs.some(pair=>!pair.exact),allMatched});
    }
    candidates.sort((a,b)=>Number(b.allMatched)-Number(a.allMatched)||Number(a.ambiguous)-Number(b.ambiguous)||b.entry.rank-a.entry.rank||a.entry.text.localeCompare(b.entry.text)||a.entry.reading.localeCompare(b.entry.reading));
    lexicon.remember(key,candidates);
  }
  const results=candidates.slice(offset,offset+limit).map(({entry,rhymeLabel,ambiguous,allMatched})=>({
    text:entry.text,reading:entry.reading,definition:entry.definition,source:entry.source||'CC-CEDICT',unitCount:entry.units.length,
    tailReading:entry.units.at(-1).label,category:allMatched?'strict':'unmatched',rhymeLabel,
    pairs:needed?matchHistory(entry):[{candidate:entry.units.at(-1).label,target:query,accepted:true,relation:ambiguous?'古音多解，请确认 '+rhymeLabel:rhymeLabel}],
    ...(Number.isInteger(entry.expressionId)?{expressionId:entry.expressionId,attested:!!entry.attested}:{})
  }));
  return {
    target:{text:query,units,options:[],source:system==='cilin'?'词林正韵':'普通话十三辙'},language:'zh',
    count,ciConstraint:true,source:needed?'词谱选区':'词谱韵位',elapsedMs:0,notes:needed?['逐位核对同部同声。古音有歧义时可点字确认。']:[],results,total:candidates.length,
    nextOffset:offset+results.length<candidates.length?offset+results.length:null
  };
}
