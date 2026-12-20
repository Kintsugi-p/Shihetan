import {analyzeLine,analyzeMandarinLine} from './line-analysis.mjs';
export {analyzeLine} from './line-analysis.mjs';
import {compareReadings,inspectReadings} from './phonetics.mjs';
import {AppError} from './errors.mjs';
import {lineKey,buildPerformance} from './music-utils.mjs';
import {analyzeMixed} from './cross-language.mjs';
import {crossBlocks,compareCross,compareCrossUnit,compareCrossSinging,crossCount} from './cross-phonetics.mjs';
import {compareMandarin,mandarinGroup} from './mandarin-rhyme.mjs';
import {normalizeRhymePattern} from './rhyme-pattern.mjs';

const clean=text=>text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
const label=index=>{let text='';do{text=String.fromCharCode(65+index%26)+text;index=Math.floor(index/26)-1;}while(index>=0);return text;};

function endRange(tokens,count) {let remaining=count,first=null,last=null;for(let i=tokens.length-1;i>=0&&remaining>0;i--){const token=tokens[i];if(token.unknown)return null;if(!token.units.length)continue;last??=token.end;first=token.start;remaining-=token.units.length;}return remaining<=0?{start:first,end:last}:null;}

export async function analyzeLyrics(lexicon,{content,language='zh',count=2,looseness='natural',writingData={},crossLanguage=false,singingCross=false,includeInternal=false,joinJapanese=false,rhymePattern,readingChoices=[]}) {
  if(typeof content!=='string'||content.length>100000||!['zh','en','ja'].includes(language))throw new AppError('歌词或语言无效。');
  count=Number(count);if(!Number.isInteger(count)||count<1||count>8)throw new AppError('分析匹配长度应为 1–8。');
  if(!['strict','natural','wide'].includes(looseness))throw new AppError('分析宽松度无效。');
  const effectiveCross=crossLanguage||singingCross;
  const profile=normalizeRhymePattern(rhymePattern,count),focused=profile.mode==='focus';
  if(effectiveCross&&focused)throw new AppError('重心模式暂用于同语言分析，请先关闭混写分析。');
  const withAnchors=(...lists)=>{if(!focused)return profile;const anchors=[...new Set([...profile.anchors,...lists.flat()])].sort((a,b)=>a-b);return {...profile,anchors,weak:profile.weak?.filter(n=>!anchors.includes(n))??null};};
  const texts=content.split('\n');if(texts.length>500)throw new AppError('每次最多分析 500 行，请分段分析。');
  const offsets=[];let position=0;
  for(const text of texts){offsets.push(position);position+=text.length+1;}
  const savedReadings=new Map(readingChoices.map(item=>[item.at,item]));
  const occurrences=new Map(),lines=[],groups=[];let section='正文';
  const compareSingingSpan=(leftBlocks,leftUnits,rightBlocks,rightUnits)=>{
    if(leftBlocks.length<count||rightBlocks.length<count)return null;
    const lb=leftBlocks.slice(-count),rb=rightBlocks.slice(-count);
    const leftLang=lb.at(-1)?.language,rightLang=rb.at(-1)?.language;
    if(leftLang==='zh'&&rightLang==='zh'&&leftUnits.length>=count&&rightUnits.length>=count&&lb.every(b=>b.language==='zh')&&rb.every(b=>b.language==='zh')){
      const lu=leftUnits.slice(-count),ru=rightUnits.slice(-count);
      const pairs=lu.map((u,i)=>compareMandarin(u,ru[i],false));
      if(pairs.some(p=>!p.accepted))return null;
      return {accepted:true,relation:pairs.every(p=>p.exact)?'同韵母':'同辙通押',conditions:[]};
    }
    if(leftLang===rightLang&&lb.every(b=>b.language===leftLang)&&rb.every(b=>b.language===rightLang)){
      const pairs=lb.map((b,i)=>compareCrossUnit(b,rb[i],looseness));
      if(pairs.some(p=>!p.accepted))return null;
      return {accepted:true,relation:pairs.every(p=>p.exact)?'同音韵':'同语近韵',conditions:[...new Set(pairs.flatMap(p=>p.conditions))]};
    }
    const pairs=lb.map((b,i)=>compareCrossSinging(b,rb[i]));
    if(pairs.some(p=>!p.accepted))return null;
    return {accepted:true,relation:pairs.every(p=>p.exact)?'跨语同音韵':'跨语近韵',conditions:[...new Set(pairs.flatMap(p=>p.conditions))]};
  };
  const compareSingingPair=(left,right)=>compareSingingSpan(left.tailBlocks,left.tailUnits,right.tailBlocks,right.tailUnits);
  for(let index=0;index<texts.length;index++) {
    const text=texts[index];if(!text.trim()){lines.push({index,text,blank:true});continue;}
    if(/^\s*[\[【].+[\]】]\s*$/.test(text)){section=text.trim();lines.push({index,text,sectionMarker:true});continue;}
    if(text.length>2000)throw new AppError(`第 ${index+1} 行过长，请分行后分析。`);
    const occurrence=occurrences.get(text)||0;occurrences.set(text,occurrence+1);const key=lineKey(text,occurrence),saved=writingData.lineSettings?.[key];
    const settings=saved?.sourceText===text?saved:{};const actualLanguage=settings.language||language;
    const rhymeSystem=lexicon.lite&&!effectiveCross&&actualLanguage==='zh'?'thirteen':undefined;
    const choices=[];
    if(savedReadings.size)for(let i=0;i<text.length;i++){
      const saved=savedReadings.get(offsets[index]+i);
      if(saved)choices.push({...saved,at:i});
    }
    let analysis;
    try {
      if(singingCross&&!settings.reading){
        const preferredLang=settings.language||(language==='zh'&&/^[\s\p{P}\p{S}\p{Script=Han}]+$/u.test(text)?'zh':language);
        analysis=await analyzeMixed(lexicon,text,{language:preferredLang,joinJapanese:true,readingChoices:choices,romajiFallback:true,forceLanguage:!!settings.language});
      }
      else if(crossLanguage&&!settings.reading)analysis=await analyzeMixed(lexicon,text,{language:actualLanguage,joinJapanese,readingChoices:choices});
      else if(rhymeSystem)analysis=await analyzeMandarinLine(lexicon,text,settings.reading||'',choices);
      else analysis=await analyzeLine(lexicon,text,actualLanguage,settings.reading||'');
    }catch(error){analysis={units:[],tokens:[],unknown:[error.message],ambiguous:false,source:'读音待确认'};}
    if(effectiveCross&&!analysis.blocks)analysis.blocks=analysis.tokens.flatMap(token=>crossBlocks(token.units,actualLanguage,{joinJapanese:joinJapanese||singingCross}).map(block=>({...block,start:token.start,end:token.end})));
    const compared=effectiveCross?analysis.blocks:analysis.units;
    let effectiveCount=count;if(effectiveCross&&!singingCross)effectiveCount=crossCount(compared,count);else if(actualLanguage==='en'&&!focused&&!singingCross){const lastStress=analysis.units.findLastIndex(u=>u.stress==='1');if(lastStress>=0)effectiveCount=Math.max(count,analysis.units.length-lastStress);}
    let end=endRange(analysis.tokens,effectiveCount);
    if(rhymeSystem&&analysis.units.length>=effectiveCount) {
      const tail=analysis.units.slice(-effectiveCount);
      end=tail.every(unit=>unit.key)?{start:tail[0].start,end:tail.at(-1).end}:null;
    }
    if(effectiveCross){
      const tail=compared.slice(-effectiveCount);
      end=tail.length===effectiveCount&&!analysis.tokens.some(token=>token.unknown&&token.end>tail[0].start)?{start:tail[0].start,end:tail.at(-1).end}:null;
    }
    const line={index,key,text,section,language:actualLanguage,...analysis,mixed:effectiveCross,count:effectiveCount,end,group:'?',settings,internal:[],conditions:[]};
    if(singingCross&&end){
      const tailBlocks=compared.slice(-effectiveCount);
      const tailUnits=analysis.units.slice(-effectiveCount);
      const tailBlock=tailBlocks.at(-1);
      const tailUnit=tailUnits.at(-1);
      const tailLang=tailBlock?.language||actualLanguage;
      const tailReading=tailLang==='zh'?tailUnits.map(u=>u.label).join(' '):tailBlocks.map(b=>b.label).join(' ');
      const tailGroup=tailLang==='zh'?tailUnits.map(u=>mandarinGroup(u)).filter(Boolean).join('·'):'';
      line.tailLanguage=tailLang;
      line.tailBlock=tailBlock;
      line.tailBlocks=tailBlocks;
      line.tailUnits=tailUnits;
      line.tailReading=tailReading;
      line.tailGroup=tailGroup;
      const memberData={index,text:text.slice(end.start,end.end),tailBlocks,tailUnits,tailLang,tailReading,tailGroup};
      let group=groups.find(g=>g.members.every(m=>compareSingingPair(m,memberData)?.accepted));
      if(!group){group={name:label(groups.length),language:'mixed',units:compared,count:effectiveCount,example:text.slice(end.start,end.end),members:[]};groups.push(group);}
      group.members.push(memberData);
      line.group=group.name;
      if(includeInternal&&compared.length>effectiveCount){
        // Scan non-overlapping pre-tail positions (clause boundaries and token boundaries) for internal rhymes.
        const candidateIndices=new Set();
        for(let i=effectiveCount;i<compared.length;i++){
          const prevEnd=compared[i-1]?.end??0;
          const nextStart=compared[i]?.start??prevEnd;
          if(/[，、；！？,.;!?]/.test(text.slice(prevEnd,nextStart)))candidateIndices.add(i);
        }
        for(const token of analysis.tokens.slice(0,-1)){
          const idx=compared.findIndex(b=>b.end===token.end);
          if(idx>=effectiveCount-1&&token.end<=end.start)candidateIndices.add(idx+1);
        }
        const sorted=[...candidateIndices].filter(pos=>pos>=effectiveCount&&(compared[pos-1]?.end??0)<=end.start).sort((a,b)=>a-b);
        let cursorEnd=0;
        for(const pos of sorted){
          const subBlocks=compared.slice(pos-effectiveCount,pos);
          const subStart=subBlocks[0]?.start,subEnd=subBlocks.at(-1)?.end;
          if(subStart===undefined||subEnd===undefined||subStart<cursorEnd||subEnd>end.start)continue;
          const subUnits=analysis.units.filter(u=>u.start>=subStart&&u.end<=subEnd);
          const res=compareSingingSpan(tailBlocks,tailUnits,subBlocks,subUnits);
          if(res?.accepted){
            const crossInternal=subBlocks.at(-1)?.language!==tailLang;
            line.internal.push({start:subStart,end:subEnd,group:group.name,rhymeKind:crossInternal?'cross':'exact'});
            cursorEnd=subEnd;
          }
        }
      }
    } else if(end&&compared.length>=effectiveCount) {
      const marked=focused&&profile.useStressMarks?(settings.events||[]).filter(event=>event.type==='stress').map(event=>event.index-(compared.length-effectiveCount)+1).filter(n=>n>=1&&n<=effectiveCount):[];
      const compare=(left,right,n,anchors=[])=>crossLanguage?compareCross(left,right,{count:n,looseness}):compareReadings(left,right,{language:actualLanguage,count:n,looseness,rhymePattern:withAnchors(anchors),rhymeSystem});
      const rejected=[];
      let group=groups.find(g=>(crossLanguage||g.language===actualLanguage)&&(focused?g.members.every(member=>{const anchors=[...member.anchors,...marked],match=compare(member.units,compared,effectiveCount,anchors);if(!match)rejected.push({index:member.index,result:inspectReadings(member.units,compared,{language:actualLanguage,count:effectiveCount,looseness,rhymePattern:withAnchors(anchors),rhymeSystem})});return !!match;}):compare(g.units,compared,Math.max(g.count,effectiveCount))));
      if(!group){if(focused&&rejected.length){const closest=rejected.sort((a,b)=>b.result.score-a.result.score)[0];if(closest.result.score>=50){line.rejectedRhyme=closest.result;line.rejectedReferenceLine=closest.index;}}group={name:label(groups.length),language:crossLanguage?'mixed':actualLanguage,units:compared,count:effectiveCount,example:text.slice(end.start,end.end),members:[]};groups.push(group);}
      line.group=group.name;
      if(focused){const first=group.members[0];line.rhyme=compare(first?.units||compared,compared,effectiveCount,[...(first?.anchors||[]),...marked]);line.referenceLine=first?.index??index;line.coreFromStress=marked;group.members.push({units:compared,anchors:marked,index});}
      if(crossLanguage)line.conditions=compare(group.units,compared,Math.max(group.count,effectiveCount))?.conditions||[];
      if(!focused)for(const token of analysis.tokens.slice(0,-1)){const tokenUnits=crossLanguage?crossBlocks(token.units,token.language||actualLanguage,{joinJapanese}):token.units;if(tokenUnits.length>=effectiveCount&&compare(compared,tokenUnits,effectiveCount))line.internal.push({start:token.start,end:token.end,group:group.name});}
    }
    try{line.performance=buildPerformance(analysis.units,settings);}catch(error){line.performance={error:error.message};}
    lines.push(line);
  }
  if(singingCross){
    const byName=new Map(groups.map(g=>[g.name,g]));
    for(const line of lines){
      const group=byName.get(line.group);
      if(!group||group.members.length<2)continue;
      const langs=new Set(group.members.map(m=>m.tailLang));
      line.rhymeKind=langs.size>1?'cross':'exact';
      const self=group.members.find(m=>m.index===line.index);
      line.groupMembers=group.members.map(m=>{
        const res=m.index===line.index?null:compareSingingPair(self,m);
        return {lineIndex:m.index,text:m.text,language:m.tailLang,reading:m.tailReading,group:m.tailGroup,relation:res?.relation||'',conditions:res?.conditions||[]};
      });
    }
  }
  const active=lines.filter(l=>l.key),warnings=[],exceptions=new Set(writingData.repeatExceptions||[]);
  const collect=(kind,keyFn,message)=>{const buckets=new Map();for(const line of active){const key=keyFn(line);if(!key)continue;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(line.index);}for(const [text,indices] of buckets)if(indices.length>1){const key=kind+':'+text;warnings.push({key,kind,text,lines:indices,intentional:exceptions.has(key),message:message(text)});}};
  collect('line',l=>clean(l.text),()=> '整句重复');
  collect('ending',l=>l.end?clean(l.text.slice(l.end.start,l.end.end)):'',text=>`重复韵脚「${text}」`);
  collect('opening',l=>{const value=l.language==='en'?l.text.toLowerCase().match(/[a-z']+/g)?.slice(0,2).join(' '):[...clean(l.text)].slice(0,3).join('');return value&&value.length>=3?value:'';},text=>`相同开头「${text}」；请核对是否有意使用相同句式`);
  const changes=[];for(let i=1;i<active.length;i++)if(active[i-1].group!=='?'&&active[i].group!=='?'&&active[i-1].group!==active[i].group)changes.push({from:active[i-1].index,to:active[i].index,fromGroup:active[i-1].group,toGroup:active[i].group});
  const schemes=[];for(const line of active){let item=schemes.at(-1);if(!item||item.section!==line.section){item={section:line.section,scheme:'',lines:[]};schemes.push(item);}item.scheme+=line.group;item.lines.push(line.index);}
  return {lines,groups:groups.map(({units,members,...g})=>g),schemes,warnings,changes,crossLanguage,rhymePattern:profile,note:focused?'按设置的核心和手动重音比较；同组各行两两通过，局部差异仍需试听。无法精确对齐到字的片段通过读音格显示。':(crossLanguage?'混写按分段读音比较跨语言尾音块，韵色表示近似关系；':'韵式按已知读音的行尾比较；')+'整词高亮覆盖匹配的发音单位。? 表示读音或长度不足。音节密度不等于节奏贴合度。'};
}
