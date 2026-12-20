import {AppError} from './errors.mjs';
import {unitsFor,compareReadings} from './phonetics.mjs';
import {normalizeRhymePattern} from './rhyme-pattern.mjs';

export const COLLECTION_NAMES={shijing:'诗经',chuci:'楚辞',tang:'唐诗',song:'宋诗',ci:'宋词'};
const validReading=reading=>{try{return unitsFor('zh',reading);}catch{return null;}};
export function mergeExpressionEntries(base,extra){
  const map=new Map(base.map(entry=>[entry.text+'|'+entry.reading,entry]));
  for(const entry of extra){const key=entry.text+'|'+entry.reading,old=map.get(key);if(old){old.expressionId=entry.expressionId;old.attested=entry.attested;}else{base.push(entry);map.set(key,entry);}}
  return base;
}

export class ExpressionCore{
  constructor(read){this.read=read;this.pending=null;this.cache=new Map();this.loading=new Map();}
  async file(path){
    if(this.cache.has(path)){const value=this.cache.get(path);this.cache.delete(path);this.cache.set(path,value);return value;}
    if(this.loading.has(path))return this.loading.get(path);
    const promise=this.read(path).then(value=>{this.cache.set(path,value);while(this.cache.size>12)this.cache.delete(this.cache.keys().next().value);return value;}).finally(()=>this.loading.delete(path));
    this.loading.set(path,promise);return promise;
  }
  async load(){
    if(this.pending)return this.pending;
    this.pending=(async()=>{
      this.manifest=await this.read('manifest.json');const words=await this.read('words.json');
      if(this.manifest.schema!==1||words.version!==this.manifest.version)throw new AppError('表达词库版本不一致，请安装完整更新。',503);
      this.rows=words.rows;this.characters=new Map(words.chars);this.lookup=new Map();
      this.rows.forEach((row,id)=>{for(const key of new Set([row[0],this.normalize(row[1])])){if(!this.lookup.has(key))this.lookup.set(key,[]);this.lookup.get(key).push(id);}});
      return this;
    })().catch(error=>{this.pending=null;throw error;});return this.pending;
  }
  async optional(path,fallback){
    try{return await this.file(path);}catch(error){if(error.code==='ENOENT'||error.status===404||/未能载入|无法读取/.test(error.message||''))return fallback;throw error;}
  }
  async loadGuides(){
    if(this.guidesPending)return this.guidesPending;
    this.guidesPending=(async()=>{
      const [t2s,cards,collocations]=await Promise.all([
        this.optional('t2s.json',{phrases:{},chars:{}}),
        this.optional('cards.json',{}),
        this.optional('collocations.json',{})
      ]);
      this.t2sPhrases=Object.entries(t2s.phrases||{}).sort((a,b)=>b[0].length-a[0].length);
      this.t2sPhraseRe=this.t2sPhrases.length?new RegExp(this.t2sPhrases.map(([k])=>k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g'):null;
      this.t2sPhraseMap=t2s.phrases||{};
      this.t2sChars=new Map([...this.characters,...Object.entries(t2s.chars||{})]);
      this.cards=cards||{};
      this.collocations=collocations||{};
    })();
    return this.guidesPending;
  }
  toSimplified(text){
    if(!text)return text;
    let value=String(text);
    if(this.t2sPhraseRe)value=value.replace(this.t2sPhraseRe,match=>this.t2sPhraseMap[match]||match);
    const map=this.t2sChars||this.characters;
    return [...value].map(char=>map.get(char)||char).join('');
  }
  normalize(text){return [...text].map(char=>this.characters.get(char)||char).join('');}
  async status(){try{await this.load();return {ready:true,version:this.manifest.version,counts:this.manifest.counts,collections:this.manifest.collections};}catch(error){if(error.code==='ENOENT'||error.status===404)return {ready:false};throw error;}}
  async rhymeEntries(){
    if(!(await this.status()).ready)return [];
    const entries=[],valid=new Map();this.rows.forEach((row,id)=>{if(row[7])return;const attested=row[4]>0;for(const reading of row[3]){if(!valid.has(reading))valid.set(reading,!!validReading(reading));if(!valid.get(reading))continue;entries.push({text:row[0],aliases:[row[1]],reading,definition:'可展开中文义项与原文用例。',rank:attested?Math.min(35,Math.log2(row[4]+1)*4):-45,noise:!attested,source:/\d/.test(reading)?'CC-CEDICT · 字词读音':'教育部历史语言辞典 · 原始音读',extended:true,expressionId:id,attested});}});return entries;
  }
  summary(id,relationship='字词匹配'){
    const row=this.rows[id];
    const card=this.cards?.[row[0]];
    const col=this.collocations?.[row[0]];
    let brief='';
    if(card)brief=card.g;
    else if(col){
      const [sp,,ep,left]=col;
      const pos=ep>=55?'常放句尾':sp>=45?'常放句首':left?.length?'诗文常用':'';
      const hint=left?.length?`前接 ${left.slice(0,3).join('、')}`:'';
      brief=[pos,hint].filter(Boolean).join(' · ');
    }
    return {id,text:row[0],original:row[1],reading:row[3].find(validReading)||'',attested:row[4]>0,frequency:row[4],exploration:!!row[7],hasDictionary:row[2]>=0,hasCard:!!card,mood:card?.m||'',brief,relationship};
  }
  async record(kind,id){
    if(!Number.isInteger(id)||id<0)throw new AppError('词条或原文编号无效。');
    const chunk=Math.floor(id/this.manifest.chunkSize),data=await this.file(`${kind}/${String(chunk).padStart(4,'0')}.json`);
    const record=data[id%this.manifest.chunkSize];if(!record)throw new AppError('没有找到该条资料。',404);return record;
  }
  async detail(id){
    await this.load();await this.loadGuides();id=Number(id);if(!Number.isInteger(id)||id<0||id>=this.rows.length)throw new AppError('词条编号无效。');
    const row=this.rows[id],entry=row[2]>=0?await this.record('dictionary',row[2]):null,references=[];
    const card=this.cards?.[row[0]]||null;
    const col=this.collocations?.[row[0]]||null;
    const refTuples=(col?.[5]?.length?col[5]:row[5])||[];
    for(const [pid,line,start,end] of refTuples){
      const poem=await this.record('poems',pid);
      const origLine=poem.paragraphs[line]||'';
      const simpLine=this.toSimplified(origLine);
      let s=start,e=end;
      if([...simpLine].slice(s,e).join('')!==row[0]){
        const hit=simpLine.indexOf(row[0]);
        if(hit>=0){s=[...simpLine.slice(0,hit)].length;e=s+[...row[0]].length;}
      }
      references.push({
        poemId:pid,title:poem.title,simplifiedTitle:this.toSimplified(poem.title),
        author:poem.author,simplifiedAuthor:this.toSimplified(poem.author),
        collection:poem.collection,line:origLine,simplifiedLine:simpLine,start:s,end:e
      });
    }
    const collocation=col?{startPct:col[0],midPct:col[1],endPct:col[2],left:col[3]||[],right:col[4]||[]}:null;
    return {...this.summary(id),entry,card,collocation,references,note:row[7]?'这是重复出现的原文片段，尚未核定为独立词语。':'原文字形出现仅证明用例位置；请结合上下文与用法卡选择。'};
  }
  async poem(id){
    await this.load();await this.loadGuides();id=Number(id);if(!Number.isInteger(id)||id<0||id>=this.manifest.counts.poems)throw new AppError('原文编号无效。');
    const record=await this.record('poems',id);
    return {
      ...record,
      simplifiedTitle:this.toSimplified(record.title),
      simplifiedAuthor:this.toSimplified(record.author),
      simplifiedParagraphs:(record.paragraphs||[]).map(p=>this.toSimplified(p))
    };
  }
  async posting(kind,token){
    const shard=[...token].reduce((sum,char)=>sum+char.codePointAt(0),0)%32,value=(await this.file(`${kind}/${String(shard).padStart(2,'0')}.json`))[token];
    if(!value)return [];if(Array.isArray(value))return value;
    const bytes=atob(value),ids=[];let previous=0,delta=0,shift=0;
    for(let i=0;i<bytes.length;i++){const byte=bytes.charCodeAt(i);delta+=(byte&127)*2**shift;if(byte&128)shift+=7;else{previous+=delta;ids.push(previous);delta=0;shift=0;}}
    return ids;
  }
  tokens(query,unigram=false){const tokens=[];for(const run of query.match(/[\p{Script=Han}]+/gu)||[]){const chars=[...run];if(unigram||chars.length===1)tokens.push(...chars);else tokens.push(...chars.slice(1).map((_,i)=>chars.slice(i,i+2).join('')));}return [...new Set(tokens)];}
  async matchingIds(kind,query){
    const unigram=kind==='poem-index'&&this.manifest?.poemIndexMode==='unigram';
    const tokens=this.tokens(query,unigram);if(!tokens.length)return [];
    const postings=await Promise.all(tokens.map(token=>this.posting(kind,token)));postings.sort((a,b)=>a.length-b.length);
    let ids=postings.shift()||[];for(const next of postings){const set=new Set(next);ids=ids.filter(id=>set.has(id));if(!ids.length)break;}return ids;
  }
  async cow(){
    if(this.cowLookup)return this.cowLookup;
    const groups=await this.read('synsets.json'),lookup=new Map();
    for(const [sense,words] of groups){if(words.length<2)continue;for(const word of words){const key=this.normalize(word);if(!lookup.has(key))lookup.set(key,[]);lookup.get(key).push({sense,words});}}
    this.cowLookup=lookup;return lookup;
  }
  async search(params,lexicon){
    await this.load();await this.loadGuides();const query=typeof params.query==='string'?params.query.trim():'';
    if(!query||query.length>80)throw new AppError('请输入 1–80 个字符的词语或意思关键词。');
    const normalized=this.normalize(query),style=params.style||'all';
    if(!['all','classical'].includes(style))throw new AppError('表达范围无效。');
    const length=params.length?Number(params.length):0;if(length&&(!Number.isInteger(length)||length<1||length>8))throw new AppError('候选长度应为 1–8 个字。');
    const scores=new Map(),relations=new Map();const add=(id,score,relation)=>{if(!scores.has(id)||scores.get(id)<score){scores.set(id,score);relations.set(id,relation);}};
    const exact=this.lookup.get(normalized)||[];let chosen=null;
    if(params.sense){const parts=String(params.sense).match(/^(\d+):(\d+):(\d+)$/);if(!parts||!exact.includes(Number(parts[1])))throw new AppError('原词义项已变化，请重新查询。');chosen={id:Number(parts[1]),reading:Number(parts[2]),definition:Number(parts[3])};const row=this.rows[chosen.id],entry=row[2]>=0?await this.record('dictionary',row[2]):null;if(!entry?.heteronyms?.[chosen.reading]?.definitions?.[chosen.definition])throw new AppError('原词义项不存在。');}
    for(const id of chosen?[chosen.id]:exact){
      add(id,100,'原词义项');const row=this.rows[id];
      for(const [sense,words] of row[6]){if(chosen&&sense!==chosen.reading+':'+chosen.definition)continue;for(const word of words)for(const next of this.lookup.get(this.normalize(word))||[])add(next,90,'词典近义 · 需核对搭配');}
    }
    if(!chosen){
      for(const group of (await this.cow()).get(normalized)||[])for(const word of group.words)for(const id of this.lookup.get(this.normalize(word))||[])if(!exact.includes(id))add(id,75,'词义集合 · 需核对用法');
      for(const id of await this.matchingIds('meaning',normalized))add(id,45,'释义关键词');
      for(const [term,card] of Object.entries(this.cards||{})){
        if(`${card.g} ${card.m} ${card.o}`.includes(normalized)){
          for(const id of this.lookup.get(term)||[])add(id,72,'典故用法卡');
        }
      }
    }
    // Phrase and single-character titles remain directly searchable, including
    // terms with no dictionary definition but an attested source fragment.
    if(!chosen)this.rows.forEach((row,id)=>{if(row[0]===normalized||row[0].includes(normalized))add(id,row[0]===normalized?100:35,row[7]?'待核原文片段':'字词包含');});
    let rhyme=null;
    if(params.rhyme){
      if(!lexicon)throw new AppError('声音校验未就绪。');const p=params.rhyme,count=Number(p.count||1);
      if(!Number.isInteger(count)||count<1||count>8)throw new AppError('押韵长度应为 1–8。');
      rhyme={target:await lexicon.analyze('zh',p.query||query,p.reading||'',p.readingChoices),count,looseness:p.looseness||'natural',tones:!!p.tones,rhymePattern:normalizeRhymePattern(p.rhymePattern,count),rhymeSystem:lexicon.lite?'thirteen':undefined};
      if(rhyme.target.units.length<count)throw new AppError('目标发音长度不足，请缩短查韵匹配长度。');
    }
    const matches=new Map();
    for(const [id,score] of scores){
      const row=this.rows[id];if(style==='classical'&&!row[4]||!params.includeFragments&&row[7]||length&&[...row[0]].length!==length)continue;
      let sound;
      if(rhyme){for(const reading of row[3]){const units=validReading(reading);if(!units)continue;const compared=compareReadings(rhyme.target.units,units,{language:'zh',...rhyme});if(compared){sound={...compared,reading,unitCount:units.length};break;}}if(!sound)continue;}
      const cardBoost=this.cards?.[row[0]]?12:0;
      const item={...this.summary(id,relations.get(id)),...(sound?{sound,reading:sound.reading}:{}),rank:score+cardBoost+(row[4]?Math.min(15,Math.log2(row[4]+1)):0)+Math.min(1,(row[8]||0)/100)};
      if(!matches.has(item.text)||matches.get(item.text).rank<item.rank)matches.set(item.text,item);
    }
    const ranked=[...matches.values()].sort((a,b)=>b.rank-a.rank||a.id-b.id),meanings=[];
    const principal=[...exact].filter(id=>this.rows[id][2]>=0).sort((a,b)=>(this.rows[b][8]||0)-(this.rows[a][8]||0))[0];
    if(principal!==undefined){const entry=await this.record('dictionary',this.rows[principal][2]);for(const [hi,reading] of (entry.heteronyms||[]).entries())for(const [di,sense] of (reading.definitions||[]).entries())meanings.push({id:`${principal}:${hi}:${di}`,definition:sense.def,type:sense.type||'',reading:reading.pinyin||''});}
    return {query,total:ranked.length,results:ranked.slice(0,120).map(({rank,...item})=>item),targetIds:exact,meanings,version:this.manifest.version,notes:['词典近义与词义集合仍需结合当前句子的意思和搭配判断。','古典范围表示在内置古诗文中有字面用例，未自动判定具体古义。']};
  }
  async searchPoems(params){
    await this.load();await this.loadGuides();const query=typeof params.query==='string'?params.query.trim():'';if(!query||query.length>80)throw new AppError('请输入 1–80 个字符的原文关键词。');
    const terms=this.normalize(query).split(/\s+/).filter(Boolean),ids=await this.matchingIds('poem-index',terms.join(' '));
    const range=params.collection&&this.manifest.collections.find(c=>c.id===params.collection);if(params.collection&&!range)throw new AppError('文集范围无效。');
    const candidates=range?ids.filter(id=>id>=range.start&&id<range.end):ids;
    let offset=Number(params.offset||0);if(!Number.isInteger(offset)||offset<0)throw new AppError('原文分页无效。');
    const results=[];for(;offset<candidates.length&&results.length<20;offset++){
      const poem=await this.record('poems',candidates[offset]),text=this.normalize(poem.paragraphs.join('\n'));
      if(!terms.every(term=>text.includes(term)))continue;
      const line=poem.paragraphs.find(p=>terms.some(term=>this.normalize(p).includes(term)))||poem.paragraphs[0];
      results.push({id:poem.id,collection:poem.collection,title:poem.title,simplifiedTitle:this.toSimplified(poem.title),author:poem.author,simplifiedAuthor:this.toSimplified(poem.author),line,simplifiedLine:this.toSimplified(line)});
    }
    return {query,results,nextOffset:offset<candidates.length?offset:null,indexMatches:candidates.length,version:this.manifest.version};
  }
}
