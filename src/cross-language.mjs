import {AppError} from './errors.mjs';
import {analyzeLine,analyzeMandarinLine} from './line-analysis.mjs';
import {pageBounds} from './lexicon-core.mjs';
import {unitsFor} from './phonetics.mjs';
import {crossBlocks,compareCross,compareCrossUnit,crossCount,romajiToKana} from './cross-phonetics.mjs';

const languages=['zh','en','ja'];
const ignorable=text=>/^[\s\p{P}\p{S}]*$/u.test(text);
const indexes=new WeakMap();
export function mixedSegments(text,preferred='zh') {
  const segments=[];
  for(let start=0;start<text.length;) {
    const tail=text.slice(start),char=String.fromCodePoint(text.codePointAt(start));
    if(ignorable(char)){start+=char.length;continue;}
    const word=tail.match(/^[A-Za-z]+(?:['’-][A-Za-z]+)*/)?.[0];
    const cjk=tail.match(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/u)?.[0];
    const value=word||cjk||char;
    const language=word?'en':/[\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(value)||preferred==='ja'?'ja':'zh';
    segments.push({text:value,start,end:start+value.length,language,reading:''});start+=value.length;
  }
  return segments;
}
function validatedSegments(text,preferred,supplied) {
  if(supplied===undefined||supplied===null)return mixedSegments(text,preferred);
  if(!Array.isArray(supplied)||!supplied.length||supplied.length>200)throw new AppError('分段读音格式无效。');
  let cursor=0;
  const result=supplied.map(segment=>{
    const {start,end,language}=segment||{};
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<cursor||end<=start||end>text.length||!languages.includes(language)||!ignorable(text.slice(cursor,start)))throw new AppError('读音分段与目标文本不一致，请重新核对。');
    const value=text.slice(start,end);if(segment.text!==value||typeof segment.reading!=='string'||segment.reading.length>3000)throw new AppError('分段文字或读音无效，请重新核对。');
    cursor=end;return {text:value,start,end,language,reading:segment.reading.trim()};
  });
  if(!ignorable(text.slice(cursor)))throw new AppError('分段读音没有覆盖全部文字。');return result;
}

export async function analyzeMixed(lexicon,text,{language='zh',segments,reading='',joinJapanese=false,readingChoices=[],romajiFallback=false,forceLanguage=false}={}) {
  if(typeof text!=='string'||!text.trim()||text.length>(lexicon.lite?100000:2000)||!languages.includes(language)||typeof reading!=='string')throw new AppError('混写文本或语言无效。');
  const pieces=validatedSegments(text,language,segments),tokens=[],units=[],blocks=[],unknown=[],resolved=[];let ambiguous=false;
  if(forceLanguage&&!segments)for(const piece of pieces)piece.language=language;
  if(reading.trim()) {
    if(pieces.length!==1)throw new AppError('混写需要逐段确认读音，请清空「指定读音」并使用「核对混写读音」。');
    pieces[0].reading=reading.trim();
  }
  for(const segment of pieces) {
    let analyzed,effectiveLang=segment.language;
    if(romajiFallback&&segment.language==='ja'&&!segment.reading&&/^[A-Za-z']+$/.test(segment.text)) {
      const kana=romajiToKana(segment.text);
      if(kana){
        const kUnits=unitsFor('ja',kana);
        analyzed={units:kUnits.map(u=>({...u,surface:segment.text})),tokens:[{text:segment.text,start:0,end:segment.text.length,reading:kana,units:kUnits,source:'罗马音转假名'}],unknown:[],ambiguous:false,source:'罗马音转假名'};
      }
    }
    if(!analyzed) {
      try {
        const choices=readingChoices.filter(item=>item.at>=segment.start&&item.at<segment.end).map(item=>({...item,at:item.at-segment.start}));
        analyzed=lexicon.lite&&segment.language==='zh'
          ?await analyzeMandarinLine(lexicon,segment.text,segment.reading,choices)
          :await analyzeLine(lexicon,segment.text,segment.language,segment.reading,{long:lexicon.lite});
      }catch(error){throw new AppError(`「${segment.text}」：${error.message}`,422);}
    }
    if(romajiFallback&&segment.language==='en'&&analyzed.unknown?.length&&analyzed.tokens.every(t=>t.unknown)) {
      const kana=romajiToKana(segment.text);
      if(kana) {
        const kUnits=unitsFor('ja',kana);
        effectiveLang='ja';
        analyzed={units:kUnits.map(u=>({...u,surface:segment.text})),tokens:[{text:segment.text,start:0,end:segment.text.length,reading:kana,units:kUnits,source:'罗马音识别'}],unknown:[],ambiguous:false,source:'罗马音识别'};
      }
    }
    unknown.push(...analyzed.unknown);ambiguous||=analyzed.ambiguous;
    let chunk=[];
    const flush=()=>{
      if(!chunk.length)return;
      for(const block of crossBlocks(chunk,effectiveLang,{joinJapanese})) {
        const originals=block.unitIndices.map(index=>chunk[index]);blocks.push({...block,start:originals[0].start,end:originals.at(-1).end,surface:[...new Set(originals.map(u=>u.surface))].join('')});
      }
      chunk=[];
    };
    for(const original of analyzed.tokens) {
      const token={...original,start:original.start+segment.start,end:original.end+segment.start,language:effectiveLang};
      token.units=original.units.filter(unit=>unit.key).map(unit=>({...unit,language:effectiveLang,surface:original.text,start:(unit.start??original.start)+segment.start,end:(unit.end??original.end)+segment.start}));
      tokens.push(token);units.push(...token.units);if(token.unknown)flush();else chunk.push(...token.units);
    }
    flush();
    resolved.push({...segment,language:effectiveLang,reading:analyzed.tokens.map(t=>t.reading||'').join(effectiveLang==='ja'?'':' '),source:analyzed.source,unknown:analyzed.unknown,ambiguous:analyzed.ambiguous,manual:!!segment.reading});
  }
  return {text,tokens,units,blocks,unknown,ambiguous,segments:resolved,source:'多语词典 / 用户确认读音',note:'拉丁字母按英语，含假名的片段按日语；纯汉字段采用所选语言。可逐段纠正语言和读音。'};
}
function tailIndex(dictionary,language,joinJapanese) {
  let variants=indexes.get(dictionary);if(!variants){variants=new Map();indexes.set(dictionary,variants);}
  const variant=language==='ja'&&joinJapanese;
  if(variants.has(variant))return variants.get(variant);
  const groups=new Map();
  for(const entry of dictionary.entries) {
    const last=crossBlocks(entry.units.slice(-4),language,{joinJapanese}).at(-1);if(!last)continue;
    const key=[last.vowel,last.coda,last.stress,...last.conditions].join('|');
    if(!groups.has(key))groups.set(key,{last,entries:[]});groups.get(key).entries.push(entry);
  }
  variants.set(variant,groups);return groups;
}
export async function crossRhymes(lexicon,params) {
  if(!lexicon.lite)return collectCrossRhymes(lexicon,params);
  const {offset,limit}=pageBounds(params);
  const key=JSON.stringify({...params,offset:undefined,limit:undefined});
  let stored=crossPageCache.get(lexicon);
  const cached=stored?.key===key;
  if(!cached) {
    const result=await collectCrossRhymes(lexicon,params);
    stored={key,result};
    crossPageCache.set(lexicon,stored);
  }
  const {results:all,...info}=stored.result;
  const results=all.slice(offset,offset+limit);
  return {...info,results,cached,nextOffset:offset+results.length<all.length?offset+results.length:null};
}
const crossPageCache=new WeakMap();

async function collectCrossRhymes(lexicon,params) {
  if(params.rhymePattern&&params.rhymePattern.mode!=='full')throw new AppError('重心模式暂用于同语言查韵，请先关闭跨语言选项。');
  const started=performance.now(),query=typeof params.query==='string'?params.query.trim():'';
  if(!query||query.length>(lexicon.lite?100000:100))throw new AppError(lexicon.lite?'请选择作品中的一段文字。':'请输入 1–100 个字符的词或混写短语。');
  const selected=params.candidateLanguages??languages;
  if(!Array.isArray(selected)||!selected.length||selected.length>3||new Set(selected).size!==selected.length||selected.some(l=>!languages.includes(l)))throw new AppError('至少选择一种候选语言。');
  const looseness=params.looseness??'natural';if(!['strict','natural','wide'].includes(looseness))throw new AppError('未知的宽松度。');
  let count=Number(params.count??1);if(!Number.isInteger(count)||count<1||count>8)throw new AppError('跨语言匹配长度应为 1–8。');
  if(params.length&&(!Number.isInteger(Number(params.length))||Number(params.length)<1||Number(params.length)>64))throw new AppError('候选发音长度无效。');
  const targetAnalysis=await analyzeMixed(lexicon,query,params);
  if(targetAnalysis.unknown.length)throw new AppError('这些片段的读音待确认：'+targetAnalysis.unknown.join('、')+'。请核对混写读音或加入个人词库。',422);
  if(lexicon.lite&&params.fitSelection&&targetAnalysis.blocks.length)count=Math.min(count,targetAnalysis.blocks.length);
  count=crossCount(targetAnalysis.blocks,count);
  if(targetAnalysis.blocks.length<count)throw new AppError(`目标只有 ${targetAnalysis.blocks.length} 个可比较尾音块，请缩短匹配长度。`,422);
  const target={...targetAnalysis,phoneticUnits:targetAnalysis.units,units:targetAnalysis.blocks,reading:targetAnalysis.segments.map(s=>s.reading).join(' | '),options:[]};
  const matches=[],perLanguage={};
  for(const language of selected) {
    const dictionary=await lexicon.load(language),seen=new Set(),found=[];
    for(const group of tailIndex(dictionary,language,!!params.joinJapanese).values()) {
      if(!compareCrossUnit(target.units.at(-1),group.last,looseness).accepted)continue;
      for(const entry of group.entries) {
        if(entry.text.toLowerCase()===query.toLowerCase()||params.length&&entry.units.length!==Number(params.length))continue;
        const key=entry.text+'|'+entry.reading;if(seen.has(key))continue;
        const blocks=crossBlocks(entry.units,language,{joinJapanese:!!params.joinJapanese}),match=compareCross(target.units,blocks,{count,looseness});if(!match)continue;
        seen.add(key);
        found.push({text:entry.text,reading:entry.reading,language,unitCount:entry.units.length,blockCount:blocks.length,source:entry.source||dictionary.name,definition:entry.definition,homophone:false,...match,rank:match.score*4+entry.rank-Math.abs(blocks.length-target.units.length)*3});
      }
    }
    found.sort((a,b)=>b.rank-a.rank||a.text.localeCompare(b.text));perLanguage[language]=found.length;matches.push(found);
  }
  // Keep a visible sample from each selected language, rather than burying one language.
  const max=lexicon.lite?Infinity:100;
  const results=[];for(let index=0;results.length<max;index++){let added=false;for(const found of matches)if(found[index]&&results.length<max){const {rank,...item}=found[index];results.push(item);added=true;}if(!added)break;}
  return {language:'mixed',crossLanguage:true,target,count,results,total:Object.values(perLanguage).reduce((sum,n)=>sum+n,0),perLanguage,source:'CC-CEDICT / CMUdict / JMdict 的跨语言近似规则',elapsedMs:Math.round(performance.now()-started),notes:['比较韵腹、韵尾与尾部顺序；不把跨语言近似标成完全同音。','声调与日语高低重音不跨语等同；英语保留末个主重读音起的尾部。','候选长度按该语言原有音节 / 音拍计，匹配长度按尾音块计。']};
}
