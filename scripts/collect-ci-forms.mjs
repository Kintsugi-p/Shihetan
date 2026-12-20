import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseHTML} from 'linkedom';
import {cilinIndex,checkCi,historicalChoices} from '../lite/web/ci-rules.mjs';
import {fixedRanges} from '../lite/web/ci-mapping.mjs';

const sourceTitle='御定詞譜_(四庫全書本)';
const sourceUrl='https://zh.wikisource.org/wiki/'+sourceTitle+'/卷';
const listedNumber='零〇一二两三四五六七八九十百';
const digits={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
const toneSymbols={'○':'p','●':'z','⊙':'*','◎':'*'};
const pattern=/^[○●⊙◎\s]+$/u;
const han=/^\p{Script=Han}$/u;
const version='qinding-expanded-1';
const existing=new Set(['忆江南','如梦令','长相思','浣溪沙','菩萨蛮','卜算子','西江月','虞美人','贺新郎']);

function number(text) {
  let result=0,current;
  for(const char of text){
    if(char==='十'||char==='百'){
      result+=(current??1)*(char==='十'?10:100);current=undefined;
    }else if(Object.hasOwn(digits,char))current=digits[char];
    else return NaN;
  }
  return result+(current??0);
}

function paragraphs(html) {
  const {document}=parseHTML(html);
  return [...document.querySelectorAll('.markdown-content p')].map(block=>{
    const text=[...block.childNodes].map(node=>node.nodeName==='BR'?'\n':node.textContent).join('');
    return text.split('\n').map(line=>line.trim()).filter(Boolean);
  });
}

const titlePattern=/^[\p{Script=Han}　 ]{2,20}\s+(?:单调|双调|[三四五六]段)/u;
const headerPattern=new RegExp(`^([\\p{Script=Han}　 ]{2,20}?)\\s+(单调|双调|[三四五六]段)([${listedNumber}]+)字(.*?)(?:　+| {2,})([^<>]+)$`,'u');
const volumePattern=new RegExp(`^<钦定词谱\\s*卷([${listedNumber}]+)>`);
const rhymeNumber=new RegExp(`([${listedNumber}]+)(平韵|仄韵|叶韵|叠韵|叠句)`,'g');
function lineCounts(description,parts) {
  const counts=[...description.matchAll(new RegExp(`([${listedNumber}]+)句`,'g'))].map(match=>number(match[1]));
  if(counts.length===1&&parts===2&&description.includes('各'))return [counts[0],counts[0]];
  return counts.length===parts?counts:null;
}

function aliasesOf(intro) {
  return [...new Set([...intro.matchAll(/(?:^|[，；。》\s]|词)(?:本名|一名|又名|亦名|更名|改名|易名|名)《([\p{Script=Han}]{2,12})》/gu)].map(match=>match[1]))];
}

function readPair(verse,notation) {
  const chunks=notation.split(/\s+/u);
  const input=[...verse];
  const output=[];
  let at=0;
  for(const [i,chunk] of chunks.entries()) {
    let spaces=0;
    while(input[at]&&/\s/.test(input[at])){spaces++;at++;}
    const text=input.slice(at,at+chunk.length);
    if(text.length!==chunk.length||!text.every(char=>han.test(char)))return null;
    at+=chunk.length;
    let mark='';
    // A typeset line can wrap in the middle of a phrase. At the right
    // margin it may end with a glyph instead of a punctuation marker.
    if(at<input.length){
      mark=input.slice(at,at+3).join('').match(/^(?:换[平仄]韵|[平仄换叶]韵|叠[韵句]|[句读韵叶换叠])/u)?.[0];
      if(!mark)return null;
      at+=mark.length;
    }else if(i<chunks.length-1)return null;
    output.push({text:text.join(''),slots:[...chunk].map(c=>toneSymbols[c]).join(''),mark,wideGap:spaces>=2});
  }
  return at===input.length?output:null;
}

function readLines(fragments,expectedParts) {
  const result=[];
  let slots='',example='',stops=[],section=0,sectionLines=0;
  for(const {text,slots:tones,mark,wideGap} of fragments) {
    if(wideGap&&(!result.length||slots||sectionLines!==0))return null;
    example+=text;slots+=tones;
    if(mark==='读'){stops.push(slots.length);example+='、';continue;}
    if(!mark)continue;
    if(section>=expectedParts.length)return null;
    result.push({slots,stops,example,section,mark});
    slots='';example='';stops=[];
    sectionLines++;
    if(sectionLines===expectedParts[section]){section++;sectionLines=0;}
  }
  if(slots||section!==expectedParts.length)return null;
  return result;
}

function declaredRhymes(description,parts) {
  const matches=[...description.matchAll(/[^句]+句[，,]?([^句]*?)(?=第[一二三四五六]段|[前中后]段|$)/g)];
  if(!matches.length)return [];
  const declared=matches.map(([,text])=>Object.fromEntries([...text.matchAll(rhymeNumber)].map(([,n,key])=>[key,number(n)])));
  return declared.length===1&&description.includes('各')?Array(parts).fill(declared[0]):declared;
}

function lineTone(mark,line,declared) {
  const named=mark.includes('平')?'p':mark.includes('仄')?'z':null;
  const slot=line.slots.at(-1);
  if(slot==='*')return named||(!(declared?.平韵&&declared?.仄韵)&&(declared?.平韵?'p':declared?.仄韵?'z':null));
  return named&&named!==slot?null:slot;
}

function rhymeRules(rows,description,parts) {
  const lines=[],changes={},latestByTone=new Map(),stats=Array.from({length:parts},()=>({'平韵':0,'仄韵':0,'叶韵':0,'叠韵':0,'叠句':0}));
  const declared=declaredRhymes(description,parts);
  let active,activeTone,next=0;
  for(const {mark,...line} of rows){
    const lineNumber=lines.length;
    if(mark==='句'){lines.push(line);continue;}
    const tone=lineTone(mark,line,declared[line.section]);
    if(!tone)return null;
    const echo=mark.startsWith('叶'),change=mark.startsWith('换'),repeat=mark.startsWith('叠');
    if(echo||repeat){
      if(!active)return null;
      const previous=lines.at(-1);
      if(repeat){
        if(previous?.group!==active||previous.tone!==tone)return null;
        if(previous.example===line.example)line.repeat='line';
        else if(line.slots.length===1&&previous.example.endsWith(line.example))line.repeat='tail';
        else return null;
        line.repeatFrom=lineNumber-1;
      }
    }else if(!active||change||mark==='平韵'||mark==='仄韵'){
      const previous=active;
      active=change?null:latestByTone.get(tone);
      active??=String.fromCharCode(65+next++);
      if(change&&previous)changes[active]=previous;
      activeTone=tone;
      latestByTone.set(tone,active);
    }else if(tone!==activeTone)return null;
    const type=echo?'叶韵':repeat?(mark==='叠句'?'叠句':'叠韵'):tone==='p'?'平韵':'仄韵';
    stats[line.section][type]++;
    lines.push({...line,slots:line.slots.slice(0,-1)+tone,group:active,tone});
  }
  if(!active||next>26)return null;
  if(declared.length===parts&&declared.some((part,i)=>Object.entries(part).some(([type,n])=>stats[i][type]!==n)))return null;
  return {lines,...(Object.keys(changes).length?{changes}:{})};
}

function readForms(html) {
  let volume=0;
  const result=[],rejected={};
  function reject(name,author,reason){(rejected[name]??=[]).push([author,reason]);}
  for(const block of paragraphs(html)){
    let name='',aliases=[];
    for(let i=0;i<block.length;i++){
      const line=block[i];
      const header=line.match(volumePattern);
      if(header){volume=number(header[1]);continue;}
      let match=line.match(headerPattern),poemStart=i+1;
      if(titlePattern.test(line)&&!match&&block[i+1]&&!pattern.test(block[i+2]||'')){
        match=(line+block[i+1]).match(headerPattern);
        if(match)poemStart++;
      }
      if(!match)continue;
      const [,rawLabel,shape,lengthText,description,byline]=match;
      const label=rawLabel.replace(/\s/g,'');
      const author=byline.replace(/\s+/g,'');
      if(label!=='又一体'){
        const intro=block[i-1]?.match(/^([\p{Script=Han}]+(?:[　 ]\p{Script=Han}+)*)[　 ]{2,}(\S.*)/u);
        name=label;
        aliases=intro?.[1].replace(/\s/g,'')===name?aliasesOf(intro[2]):[];
      }
      if(!/^[\p{Script=Han}]{2,12}$/u.test(name)||existing.has(name)||volume<1||volume>39||!(/^[\p{Script=Han}《》]+$/u.test(author)))continue;
      const partCount=shape==='单调'?1:shape==='双调'?2:number(shape[0]);
      const parts=lineCounts(description,partCount);
      const length=number(lengthText);
      if(!parts||length<10||length>240){reject(name,author,'header');continue;}
      const fragments=[];
      for(let j=poemStart;j+1<block.length&&pattern.test(block[j+1]);j+=2){
        let verse=block[j];
        // The volume transcriptions of the 四庫本 preserve these 句 markers.
        if(name==='醉花阴')verse=verse.replace('人在翠阴中韵','人在翠阴中句');
        if(name==='鹊桥仙')verse=verse.replace('烟容明淡读','烟容明淡句').replace('细思怎得似嫦娥韵','细思怎得似嫦娥句');
        const pair=readPair(verse,block[j+1]);
        if(!pair){fragments.length=0;break;}
        fragments.push(...pair);
      }
      const rows=fragments.length&&readLines(fragments,parts);
      if(!rows||rows.reduce((sum,row)=>sum+row.slots.length,0)!==length){reject(name,author,'alignment');continue;}
      const dajiang=name==='念奴娇'&&author==='苏轼'&&rows[0].example==='大江东去';
      // This variant has four marked rhymes after the break, even where
      // the heading says five. Keep the marked rhyme feet in the poem.
      const rhymeDescription=dajiang?description.replace('后段十句五仄韵','后段十句四仄韵'):description;
      const rules=rhymeRules(rows,rhymeDescription,partCount);
      if(!rules){reject(name,author,'rhyme structure');continue;}
      const id='cipu-'+createHash('sha256').update(JSON.stringify([name,author,rules.lines])).digest('hex').slice(0,16);
      const exceptions=[];
      if(name==='雨霖铃'&&author==='柳永'){
        const line=rules.lines.findIndex(line=>line.example.startsWith('更那堪、'));
        if(line>=0)exceptions.push({line,slot:1,char:'那',note:'《广韵》「那」另有诺何切，平声。此句依原谱作平。'});
      }
      result.push({id,name,author,version,length,aliases:aliases.filter(alias=>alias!==name),...rules,
        ...(dajiang?{notes:'此体据范词的韵位，前后片各四仄韵。'}:{}),
        ...(exceptions.length?{exceptions}:{}),
        source:sourceUrl+String(volume).padStart(2,'0')});
    }
  }
  return {result,rejected};
}

async function checkedForms(forms,rejected,index) {
  const kept=new Map();
  for(const form of forms) {
    if(kept.has(form.id))continue;
    const content=form.lines.map(line=>line.example).join('\n');
    const meter={form:form.id,version,system:'cilin',ranges:fixedRanges(content,form.lines.length)};
    const result=await checkCi(form,meter,content,[],index);
    const bad=result.rows.flatMap(row=>row.issues.filter(issue=>issue.severity==='error'));
    const rhymeLines=form.lines.filter(line=>line.group);
    const groups=rhymeLines.map(line=>historicalChoices(index,[...line.example].at(-1)).filter(choice=>choice.tone===line.tone).map(choice=>choice.group));
    // Unindexed old graphs may stay pending, while known incompatible rhyme
    // feet must never be bundled as a same-group template.
    const byGroup=new Map();
    for(const [i,line] of rhymeLines.entries()) {
      if(!groups[i].length)continue;
      const current=byGroup.get(line.group);
      byGroup.set(line.group,current?current.filter(group=>groups[i].includes(group)):groups[i]);
    }
    const groupsInOrder=[...new Set(rhymeLines.map(line=>line.group))];
    const assigned=new Map();
    function fits(position) {
      if(position===groupsInOrder.length)return true;
      const group=groupsInOrder[position],previous=assigned.get(form.changes?.[group]);
      return byGroup.get(group)?.some(candidate=>{
        if(candidate===previous)return false;
        assigned.set(group,candidate);
        return fits(position+1);
      })||false;
    }
    if(bad.length||!fits(0)){
      (rejected[form.name]??=[]).push([form.author,bad[0]?.message||'词林正韵交集为空']);
      continue;
    }
    kept.set(form.id,form);
  }
  return [...kept.values()];
}

const [input='artifacts/ci-sources/qinding-cipu.html',output='lite/data/ci-forms-expanded.json',...inspect]=process.argv.slice(2);
const html=await readFile(input,'utf8');
const data=JSON.parse(await readFile(new URL('../lite/data/cilin.json',import.meta.url),'utf8'));
const {result,rejected}=readForms(html);
const forms=await checkedForms(result,rejected,cilinIndex(data));
console.log('Parsed '+result.length+' forms, verified '+forms.length+' ('+new Set(forms.map(form=>form.name)).size+' tunes).');
for(const name of inspect) {
  const found=forms.filter(form=>form.name===name||form.aliases.includes(name));
  console.log(name,found.map(form=>form.name+' '+form.author+' '+form.length).join(' / '));
  console.log(JSON.stringify(rejected[name]||[]));
}
await writeFile(output,'[\n'+forms.map(form=>JSON.stringify(form)).join(',\n')+'\n]\n');
