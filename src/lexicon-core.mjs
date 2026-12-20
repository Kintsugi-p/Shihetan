import {unitsFor,compareReadings,inspectReadings} from './phonetics.mjs';
import {AppError} from './errors.mjs';
import {normalizeRhymePattern,RHYME_RULE_VERSION} from './rhyme-pattern.mjs';
import {analyzeLine,analyzeMandarinLine} from './line-analysis.mjs';
import {mandarinGroup,MANDARIN_RHYME_VERSION,pinyinIdentity} from './mandarin-rhyme.mjs';

const COMMON_ZH = new Set('你 我 他 她 是 在 和 日记 秘密 回忆 记忆 意义 距离 痕迹 呼吸 空气 雨滴 安静 寂静 约定 风景 背影 眼睛 黎明 清醒 旅行 过去 自己 一起 继续 练习 勇气 放弃 逃离 相遇 惦记 珍惜 可惜 美丽 消息 结局 命运 余地 生命 熟悉'.split(' '));
const COMMON = new Set(('city pretty easy busy really maybe slowly lonely only baby crazy kiwi 心跳 音调 低调 微笑 依靠 预告 拥抱 燃烧 思考 寻找 知道 迟到 逃跑 骄傲 喧嚣 远方 月光 时光 流浪 梦想 想象 生长 回响 海洋 温柔 自由 理由 停留 守候 宇宙 夜空 天空 星空 晴空 失控 感动 冲动 心动 再见 想念 怀念 眷恋 留恋 明天 雨天 冬天 夏天 今天 昨天 从前 时间 瞬间 人间 之间 语言 谎言 诺言 心愿 永远 仍然 黯然 释然 勇敢 答案 不安 黑暗 浪漫 灵感 遗憾 孤单 简单 平凡 喜欢 晚安 未来 温暖 星光 晴朗 方向 迷惘 信仰 绽放 模样 night light bright sight flight right time rhyme climb dream stream gleam sky high fly cry try love above dove heart start art apart fire desire higher sea free me tree blue true you moon soon tune rain pain again remain believe receive leave alive survive life wife today away stay tomorrow sorrow hollow follow forever together weather memory melody story glory future nature adventure 未来 嫌い 世界 願い 出会い 言葉 心 夜空 光 明日 涙 夢 愛 希望 孤独 奇跡 景色 季節 記憶 時間 永遠 笑顔 音楽 声 思い').split(/\s+/));
function xmlText(str='') { return str.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").trim(); }
function tags(block,tag) { return [...block.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([\\s\\S]*?)<\/${tag}>`,'g'))].map(m=>xmlText(m[1])); }

const ZH_NOISE_DEF = /surname|county|province|prefecture|district in|district of|town in|township in|city in|autonomous region|variant of|old variant|archaic|obsolete|Taiwan pr\.|pr\. \[|abbr\. for|abbr\. of|see also|erhua variant|Japanese|Korean|transliteration|dynasty|Emperor |emperor of|mytholog|Buddhis|Taois|chem\.|astron\.|zool\.|bot\.|med\.|math\.|phys\.|elec\.|comp\.|slang \(TW\)|dialect|cantonese/i;
export function posCategory(pos='') {
  if(!pos)return '';
  if(/^(?:n|ng|nr|ns|nt|nz|s|t|f)$/.test(pos))return 'n';
  if(/^(?:v|vg|vd|vn)$/.test(pos))return 'v';
  if(/^(?:a|ag|ad|an|z|b)$/.test(pos))return 'a';
  if(/^(?:i|l)$/.test(pos))return 'l';
  return '';
}
export function parseChinese(raw) {
  const entries=[];
  for(const line of raw.split('\n')) {
    if(line.startsWith('#'))continue;
    const m=line.trimEnd().match(/^(\S+) (\S+) \[([^\]]+)\] \/(.*)\/$/);if(!m)continue;
    const [,traditional,text,reading,definition]=m;
    if(!/^[\p{Script=Han}·]+$/u.test(text)||text.length>16)continue;
    const properReading=/^[A-Z]/.test(reading.trim());
    const rare=properReading||ZH_NOISE_DEF.test(definition)||/^(?:only )?used in\b/i.test(definition)||(/^classifier for\b/i.test(definition)&&!definition.includes('/'));
    entries.push({text,aliases:[traditional],reading,definition:definition.split('/').slice(0,3).join(' · '),rank:(rare?-55:10)+(COMMON.has(text)||COMMON_ZH.has(text)?80:0),...(rare?{noise:true}:{}),...(properReading?{properReading:true}:{})});
  }
  return entries;
}
export function enrichChineseEntries(entries,extra) {
  if(!extra)return entries;
  const ranks=extra.ranks||{},seen=new Set(entries.map(entry=>entry.text+'|'+entry.reading.toLowerCase()));
  const hasLower=new Set(entries.filter(e=>!e.properReading).map(e=>e.text));
  for(const entry of entries) {
    if(entry.properReading&&hasLower.has(entry.text)){entry.noise=true;entry.rank=Math.min(entry.rank,-55);continue;}
    const info=ranks[entry.text];
    if(!info)continue;
    const [rank,pos,noise]=info;
    if(Number.isFinite(rank))entry.rank=rank;
    if(pos)entry.pos=pos;
    if(noise!==undefined)entry.noise=!!noise;
  }
  for(const item of extra.added||[]) {
    const key=item.text+'|'+String(item.reading||'').toLowerCase();
    if(seen.has(key))continue;
    seen.add(key);
    entries.push({text:item.text,aliases:[],reading:item.reading,definition:item.definition||'',rank:item.rank??80,source:item.source||'现代白话常用表达',...(item.pos?{pos:item.pos}:{}),noise:false});
  }
  return entries;
}
export function parseEnglish(raw) {
  const entries=[];
  for(const line of raw.split('\n')) {
    const m=line.match(/^([^\s]+)\s+(.+)$/);if(!m||m[1].startsWith(';;;'))continue;
    const text=m[1].replace(/\(\d+\)$/,'');
    if(!/^[a-z][a-z'-]*$/.test(text))continue;
    entries.push({text,aliases:[],reading:m[2].split('#')[0].trim(),definition:'',rank:(COMMON.has(text)?100:0)-text.length/10});
  }
  return entries;
}
export function enrichEnglishEntries(entries,extra){
  const meanings=new Map(extra.map(item=>[item.text,item])),known=new Set(entries.map(entry=>entry.text));
  for(const entry of entries){const item=meanings.get(entry.text);if(item){entry.definition=item.meanings.join(' · ');entry.source='CMUdict · Open English Wordnet 2025 释义';}}
  for(const item of extra){if(known.has(item.text))continue;for(const reading of item.readings||[])entries.push({text:item.text,aliases:[],reading,definition:item.meanings.join(' · '),rank:item.composed?-8:0,source:item.composed?'Open English Wordnet 2025 · CMUdict 词组拼接':'Open English Wordnet 2025 · CMUdict',...(item.composed?{note:'由词典音素拼接，短语实际重音需要结合念法确认。'}:{})});}
  return entries;
}
export function parseJapanese(raw) {
  const entries=[];
  for(const match of raw.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const block=match[1];const kanji=tags(block,'keb');
    const definition=tags(block,'gloss').slice(0,3).join(' · ');
    const popular=/<(?:ke|re)_pri>(?:ichi1|news1|spec1|gai1|nf0[1-9])<\//.test(block);
    for(const r of block.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)) {
      const reading=tags(r[1],'reb')[0];if(!reading)continue;
      const restrictions=tags(r[1],'re_restr');
      const spellings=/<re_nokanji\s*\/>/.test(r[1])?[]:kanji.filter(k=>!restrictions.length||restrictions.includes(k));
      const text=spellings[0]||reading;
      entries.push({text,aliases:[...spellings.slice(1),reading],reading,definition,rank:(popular?50:0)+(COMMON.has(text)?80:0)});
    }
  }
  return entries;
}


export class LexiconCore {
  constructor(loadEntries,{maxLanguages=3,cacheLimit=200,lite=false}={}) { this.loadEntries=loadEntries;this.maxLanguages=maxLanguages;this.cacheLimit=cacheLimit;this.lite=lite;this.loaded=new Map();this.pending=new Map();this.cache=new Map(); }
  invalidate() {this.loaded.clear();this.pending.clear();this.cache.clear();}
  remember(key,value) {
    this.cache.set(key,value);
    if(this.cache.size>this.cacheLimit)this.cache.delete(this.cache.keys().next().value);
    return value;
  }
  async load(language) {
    if(!['zh','en','ja'].includes(language))throw new AppError('请选择中文、英文或日文。');
    if(this.loaded.has(language))return this.loaded.get(language);
    if(this.pending.has(language))return this.pending.get(language);
    if(this.loaded.size>=this.maxLanguages){this.loaded.clear();this.cache.clear();}
    const p=this.#load(language).finally(()=>this.pending.delete(language));this.pending.set(language,p);return p;
  }
  async #load(language) {
    const parsed=await this.loadEntries(language);
    const entries=[],lookup=new Map(),tailIndex=new Map(),readings=new Map();
    for(const entry of parsed) {
      let units=readings.get(entry.reading);
      if(!units) {try{units=unitsFor(language,entry.reading);readings.set(entry.reading,units);}catch{continue;}}
      if(units.length>24)continue;
      entry.units=units;entries.push(entry);
      for(const alias of new Set([entry.text,...entry.aliases])) {
        const key=alias.toLowerCase();if(!lookup.has(key))lookup.set(key,[]);lookup.get(key).push(entry);
      }
      const last=units.at(-1);
      const tail=this.lite&&language==='zh'?mandarinGroup(last):last.family;
      if(!tailIndex.has(tail))tailIndex.set(tail,[]);tailIndex.get(tail).push(entry);
    }
    const result={entries,lookup,tailIndex,name:{zh:'CC-CEDICT',en:'CMUdict',ja:'JMdict'}[language]};this.loaded.set(language,result);return result;
  }
  async analyze(language,input,override='',readingChoices=[]) {
    if(this.lite) {
      if(typeof input!=='string'||!input.trim()||input.length>100000)throw new AppError('请选择作品中的一段文字。');
      if(language==='zh')return analyzeMandarinLine(this,input,override,readingChoices);
      const analysis=await analyzeLine(this,input,language,override,{long:true});
      if(analysis.unknown.length)throw new AppError('这些片段的读音待确认：'+[...new Set(analysis.unknown)].slice(0,12).join('、')+'。可填入读音或加入个人词库。',422);
      const reading=override.trim()||analysis.tokens.map(token=>token.reading).join(language==='ja'?'':' ');
      const exact=(await this.load(language)).lookup.get(input.toLowerCase())||[];
      const options=[...new Set(exact.map(entry=>entry.reading))];
      return {...analysis,text:input,reading,options,note:exact.find(entry=>entry.reading===reading)?.note};
    }
    const text=input.trim();if(!text||text.length>100)throw new AppError('请输入 1–100 个字符的词或短语。');
    const lexicon=await this.load(language);
    const known=(lexicon.lookup.get(text.toLowerCase())||[]).sort((a,b)=>b.rank-a.rank);
    const options=[...new Set(known.map(x=>x.reading))].slice(0,12);
    if(override.trim())return {text,reading:override.trim(),units:unitsFor(language,override),options,source:'用户指定读音',note:'按你指定的读音比较。'};
    if(known.length)return {text,reading:known[0].reading,units:known[0].units,options,source:known[0].source||lexicon.name,note:(known[0].note||'')+(options.length>1?'这个词有多个读音，请选择符合上下文的一项。':'')};
    if(language==='ja'&&/^[\p{Script=Hiragana}\p{Script=Katakana}ー\s・]+$/u.test(text))return {text,reading:text,units:unitsFor(language,text),options:[],source:'输入的假名',note:'按假名书写计算；连写母音的实际长音读法可手动修正。'};
    const pieces=[];let ambiguous=false;
    if(language==='en') {
      for(const word of text.toLowerCase().match(/[a-z]+(?:['-][a-z]+)*/g)||[]) {
        const entries=lexicon.lookup.get(word);if(!entries?.length)throw new AppError(`词典未收录「${word}」，可在读音栏填写 CMU 音素。`,422);
        pieces.push(entries[0].reading);ambiguous ||= entries.length>1;
      }
      if(text.replace(/[a-z\s'-]/gi,'').length)throw new AppError('英文短语包含无法分析的字符，请选择一个词或填写读音。',422);
    } else {
      const compact=text.replace(/[\s，。！？、,.!?·]/g,'');
      for(let i=0;i<compact.length;) {
        let found=false;
        for(let n=Math.min(16,compact.length-i);n>=1;n--) {
          const word=compact.slice(i,i+n);const entries=lexicon.lookup.get(word);
          if(entries?.length) {const best=[...entries].sort((a,b)=>b.rank-a.rank)[0];pieces.push(best.reading);ambiguous ||= entries.length>1;i+=n;found=true;break;}
        }
        if(!found)throw new AppError(`「${compact[i]}」的读音无法确定，请手动填写完整读音。`,422);
      }
    }
    const reading=pieces.join(language==='ja'?'':' ');
    if(!reading)throw new AppError('没有找到可分析的发音。',422);
    return {text,reading,units:unitsFor(language,reading),options:[],source:lexicon.name+' 词组拼接',note:`由词典读音拼接，需核对实际${language==='en'?'短语重音':'读法'}。${ambiguous?'含多读音词，可在读音栏纠正。':''}`};
  }
  async compare(params) {
    const {language='zh',query='',candidate='',reading='',candidateReading='',looseness='natural',tones=false}=params;
    let count=Number(params.count??2);
    if(!Number.isInteger(count)||count<1||count>8||!['strict','natural','wide'].includes(looseness))throw new AppError('比较长度或宽松度无效。');
    if([query,candidate,reading,candidateReading].some(value=>typeof value!=='string'))throw new AppError('请填写要比较的两段文字及读音。');
    const target=await this.analyze(language,query,reading,params.readingChoices);
    const other=await this.analyze(language,candidate,candidateReading,params.candidateChoices);
    if(language==='en'&&params.rhymePattern?.mode!=='focus'){const stress=target.units.findLastIndex(unit=>unit.stress==='1');if(stress>=0)count=Math.max(count,target.units.length-stress);}
    const pattern=normalizeRhymePattern(params.rhymePattern,count);
    const rhymeSystem=this.lite&&language==='zh'?'thirteen':undefined;
    const comparison=inspectReadings(target.units,other.units,{language,count,looseness,tones,rhymePattern:pattern,rhymeSystem});
    if(language==='zh')for(const [data,field] of [[target,'targetText'],[other,'candidateText']]){const glyphs=[...data.text].filter(char=>/\p{Script=Han}/u.test(char));if(glyphs.length===data.units.length)comparison.pairs.forEach((pair,i)=>{pair[field]=glyphs[glyphs.length-count+i];});}
    return {target,candidate:other,language,...comparison,ruleVersion:rhymeSystem?MANDARIN_RHYME_VERSION:RHYME_RULE_VERSION};
  }
  async search(params) {
    if(this.lite)return this.searchPage(params);
    const {language='zh',query='',reading='',looseness='natural',tones=false}=params;
    let count=Number(params.count??(language==='en'?1:2));
    if(!Number.isInteger(count)||count<1||count>8)throw new AppError('匹配长度应为 1–8。');
    if(!['strict','natural','wide'].includes(looseness))throw new AppError('未知的宽松度。');
    const started=performance.now();const target=await this.analyze(language,query,reading);
    if(language==='en'&&params.rhymePattern?.mode!=='focus') {
      const lastStress=target.units.findLastIndex(u=>u.stress==='1');
      if(lastStress>=0)count=Math.max(count,target.units.length-lastStress);
    }
    if(target.units.length<count)throw new AppError(`目标只有 ${target.units.length} 个${language==='ja'?'音拍':'音节'}，请缩短匹配长度。`,422);
    const rhymePattern=normalizeRhymePattern(params.rhymePattern,count);
    const vocabulary=language==='zh'?(params.vocabulary||'all'):'all';
    if(!['all','general','classical'].includes(vocabulary))throw new AppError('词库范围无效。');
    const cacheKey=JSON.stringify({language,query,reading:target.reading,count,looseness,tones,length:params.length,vocabulary,preferCommon:!!params.preferCommon,rhymePattern,ruleVersion:RHYME_RULE_VERSION});
    if(this.cache.has(cacheKey))return {...structuredClone(this.cache.get(cacheKey)),cached:true,elapsedMs:Math.round(performance.now()-started)};
    const lexicon=await this.load(language);const matches=[];const seen=new Set();
    for(const entries of lexicon.tailIndex.values()) {
      // A quick tail-family pass avoids expensive full comparisons for impossible groups.
      const first=entries[0].units.at(-1),last=target.units.at(-1);
      const fixedTail=rhymePattern.mode==='full'||rhymePattern.anchors.includes(count);
      if(fixedTail&&looseness==='strict'&&first.family!==last.family)continue;
      if(fixedTail&&looseness==='natural'&&first.family!==last.family)continue;
      for(const entry of entries) {
        if(vocabulary==='classical'&&!entry.attested||vocabulary==='general'&&(entry.extended||entry.noise))continue;
        if(entry.text.toLowerCase()===query.trim().toLowerCase())continue;
        if(params.length&&entry.units.length!==Number(params.length))continue;
        const comparison=compareReadings(target.units,entry.units,{language,count,looseness,tones,rhymePattern});if(!comparison)continue;
        const key=entry.text+'|'+entry.reading;if(seen.has(key))continue;seen.add(key);
        const homophone=entry.reading.toLowerCase()===target.reading.toLowerCase();
        matches.push({text:entry.text,reading:entry.reading,definition:entry.definition,source:entry.source||lexicon.name,unitCount:entry.units.length,homophone,...(Number.isInteger(entry.expressionId)?{expressionId:entry.expressionId,attested:!!entry.attested}:{}),...comparison,noiseTier:entry.noise?1:0,rank:comparison.score*(params.preferCommon?2:100)+entry.rank-Math.abs(entry.units.length-target.units.length)*4});
      }
    }
    matches.sort((a,b)=>a.noiseTier-b.noiseTier||Number(a.category==='partial')-Number(b.category==='partial')||b.rank-a.rank||a.text.localeCompare(b.text));
    const result={target,count,language,results:matches.slice(0,100).map(({rank,noiseTier,...x})=>x),total:matches.length,source:lexicon.name,elapsedMs:Math.round(performance.now()-started),notes:language==='en'?['英文按末个主重读元音起的尾部比较；短语重音需结合唱法确认。']:language==='ja'?['日文按音拍和母音序列比较；未自动推断所有连写母音的长音和无声化。']:['声调默认独立处理；自然模式允许部分介音差异。探索模式会加入需试听的近似音。']};
    if(rhymePattern.mode==='focus'){result.rhymePattern=rhymePattern;result.ruleVersion=RHYME_RULE_VERSION;result.notes.push('重心模式保留核心门槛并有条件放宽局部差异；覆盖长度不等于全部位置押住。实际念法需试听确认。');}
    this.cache.set(cacheKey,result);if(this.cache.size>this.cacheLimit)this.cache.delete(this.cache.keys().next().value);
    return result;
  }

  async searchPage(params) {
    const {language='zh',query='',reading='',looseness='natural',tones=false,ending}=params;
    const started=performance.now();
    const {offset,limit}=pageBounds(params);
    const key=JSON.stringify({ ...params,offset:undefined,limit:undefined });
    let computed=this.cache.get(key);
    const cached=!!computed;
    if(!computed) {
      let count=Number(params.count??(language==='en'?1:2));
      if(!Number.isInteger(count)||count<1||count>8)throw new AppError('匹配长度应为 1–8。');
      if(!['strict','natural','wide'].includes(looseness))throw new AppError('未知的宽松度。');
      const vocabulary=language==='zh'?(params.vocabulary||'all'):'all';
      if(!['all','general','classical'].includes(vocabulary))throw new AppError('词库范围无效。');
      const target=await this.analyze(language,query,reading,params.readingChoices);
      if(params.fitSelection&&params.rhymePattern?.mode!=='focus'&&target.units.length)count=Math.min(count,target.units.length);
      if(language==='en'&&params.rhymePattern?.mode!=='focus') {
        const lastStress=target.units.findLastIndex(unit=>unit.stress==='1');
        if(lastStress>=0)count=Math.max(count,target.units.length-lastStress);
      }
      const rhymePattern=normalizeRhymePattern(params.rhymePattern,count);
      const lexicon=await this.load(language);
      const tail=target.units.at(-1),rhymeSystem=language==='zh'?'thirteen':undefined;
      const compare={language,count,looseness,tones,rhymePattern,rhymeSystem};
      const fixedTail=rhymePattern.mode==='full'||rhymePattern.anchors.includes(count);
      const matches=[],seen=new Set();
      const feedback=new Map((params.feedback||[]).map(item=>[item.candidate,item.verdict]));
      let groups;
      if(ending) {
        if(language!=='zh'||!/^\p{Script=Han}$/u.test(ending.char)||typeof ending.reading!=='string')throw new AppError('请选择一个汉字及读音来组词。');
        groups=[endingEntries(lexicon,ending.char)];
      } else if (target.units.slice(-count).some(unit=>!unit.key)||target.units.length<count) {
        groups=[];
      } else if (fixedTail&&language==='zh') {
        groups=[lexicon.tailIndex.get(mandarinGroup(tail))||[]];
      } else if (fixedTail&&looseness!=='wide') {
        groups=[lexicon.tailIndex.get(tail?.family)||[]];
      } else {
        groups=lexicon.tailIndex.values();
      }
      const endingReading=ending?pinyinIdentity(ending.reading):'';
      const wantPos=language==='zh'?(params.pos||''):'';
      for(const group of groups)for(const entry of group) {
        if(ending) {
          if(entry.units.length<2||endingReading&&pinyinIdentity(entry.units.at(-1).label)!==endingReading)continue;
        } else if(entry.text.toLowerCase()===query.toLowerCase())continue;
        if(vocabulary==='classical'&&!entry.attested||vocabulary==='general'&&(entry.extended||entry.noise))continue;
        if(wantPos&&posCategory(entry.pos)!==wantPos)continue;
        if(params.length&&entry.units.length!==Number(params.length))continue;
        const id=entry.text+'|'+entry.reading;
        if(seen.has(id))continue;
        const match=compareReadings(target.units,entry.units,compare);
        if(!match&&!ending)continue;
        seen.add(id);
        const tier=match?.category==='strict'?0:match?.category==='near'?1:match?2:3;
        const noiseTier=entry.noise?1:0;
        const rank=(match?.score||0)*(params.preferCommon?2:100)+entry.rank-Math.abs(entry.units.length-count)*4;
        matches.push({entry,tier,noiseTier,rank,verdict:feedback.get(entry.text)||''});
      }
      const preference={yes:1,maybe:-1,no:-2};
      matches.sort((a,b)=>a.noiseTier-b.noiseTier||a.tier-b.tier||
        (preference[b.verdict]||0)-(preference[a.verdict]||0)||b.rank-a.rank||
        a.entry.text.localeCompare(b.entry.text)||a.entry.reading.localeCompare(b.entry.reading));
      if(language==='zh'&&!tones){
        const deduped=[],seenTexts=new Set();
        for(const item of matches){if(seenTexts.has(item.entry.text))continue;seenTexts.add(item.entry.text);deduped.push(item);}
        computed=this.remember(key,{matches:deduped,target,compare,source:lexicon.name});
      }else{
        computed=this.remember(key,{matches,target,compare,source:lexicon.name});
      }
    }
    const {matches,target,compare,source}=computed;
    const {count,rhymePattern,rhymeSystem}=compare;
    const results=matches.slice(offset,offset+limit).map(({entry,tier,verdict})=>{
      const match=inspectReadings(target.units,entry.units,compare);
      if(ending&&!match.pairs.length) {
        const getCount=Math.min(count,target.units.length,entry.units.length);
        if(getCount)match.pairs=inspectReadings(target.units,entry.units,{...compare,count:getCount,rhymePattern:{mode:'full'}}).pairs;
      }
      const chars=[...entry.text].filter(char=>/\p{Script=Han}/u.test(char));
      if(language==='zh')match.pairs.forEach((pair,i)=>{
        pair.targetText=target.units.at(i-match.pairs.length)?.char;
        if(chars.length===entry.units.length)pair.candidateText=chars.at(i-match.pairs.length);
      });
      return {
        text:entry.text,reading:entry.reading,tailReading:entry.units.at(-1).label,
        definition:entry.definition,source:entry.source||source,unitCount:entry.units.length,
        homophone:entry.reading.toLowerCase()===target.reading.toLowerCase(),
        ...match,...(tier===3?{category:'unmatched'}:{}),personalVerdict:verdict,
        ...(Number.isInteger(entry.expressionId)?{expressionId:entry.expressionId,attested:!!entry.attested}:{})
      };
    });
    const nextOffset=offset+results.length<matches.length?offset+results.length:null;
    const notes=language==='zh'?['普通话十三辙。可展开查看每个位置的归辙。']:
      language==='en'?['英文按末个主重读元音起的尾部比较。']:['日文按音拍和母音序列比较。'];
    if(rhymePattern.mode==='focus')notes.push('核心位必须押中，符合条件的弱位可保留局部差异。');
    return {
      target,count,language,results,total:matches.length,source,elapsedMs:Math.round(performance.now()-started),
      notes,rhymePattern,nextOffset,cached,ruleVersion:rhymeSystem?MANDARIN_RHYME_VERSION:RHYME_RULE_VERSION
    };
  }
}

export function pageBounds({offset=0,limit=20}={}) {
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw new AppError('候选页码无效。');
  return {offset,limit};
}

function endingEntries(dictionary,char) {
  if(!dictionary.endingIndex) {
    dictionary.endingIndex=new Map();
    for(const entry of dictionary.entries) {
      const last=[...entry.text].at(-1);
      if(!last||!/^\p{Script=Han}$/u.test(last))continue;
      if(!dictionary.endingIndex.has(last))dictionary.endingIndex.set(last,[]);
      dictionary.endingIndex.get(last).push(entry);
    }
  }
  return dictionary.endingIndex.get(char)||[];
}

const COMPOSE_POS_BONUS = {'v+n':55,'a+n':48,'d+v':40,'n+v':32,'n+a':26,'v+v':20,'a+v':18,'n+n':4};
const COMPOSE_SKIP_CHAR = new Set('党政委局厅办省市区县股税项某其所以于之者而则乃即若既非员长款'.split(''));
export async function composeMultiRhymes(lexiconCore,{query='',reading='',readingChoices=[],count=2,lockLeft='',lockRight='',tones=false,limit=40}={}) {
  count=Number(count);
  if(!Number.isInteger(count)||count<2||count>4)throw new AppError('多押拼词支持 2–4 字。');
  const target=await lexiconCore.analyze('zh',query,reading,readingChoices);
  if(target.units.length<count||target.units.slice(-count).some(u=>!u.key))throw new AppError('目标读音不足或待确认，无法拼词。',422);
  const dict=await lexiconCore.load('zh');
  const tailUnits=target.units.slice(-count);

  const byLenGroup=(len,group)=>{
    const key=`${len}|${group}`;
    if(!dict.composePools)dict.composePools=new Map();
    if(dict.composePools.has(key))return dict.composePools.get(key);
    const seen=new Map();
    for(const entry of dict.entries){
      if(entry.noise||entry.extended&&!entry.attested)continue;
      if(entry.units.length!==len)continue;
      if(entry.rank<20)continue;
      if(!/^[\p{Script=Han}]+$/u.test(entry.text))continue;
      if(len===1&&COMPOSE_SKIP_CHAR.has(entry.text))continue;
      if(mandarinGroup(entry.units.at(-1))!==group)continue;
      const prev=seen.get(entry.text);
      if(!prev||entry.rank>prev.rank)seen.set(entry.text,entry);
    }
    const sorted=[...seen.values()].sort((a,b)=>b.rank-a.rank).slice(0,220);
    dict.composePools.set(key,sorted);
    return sorted;
  };

  const singleLookup=word=>{
    const list=(dict.lookup.get(word)||[]).filter(e=>!e.noise&&e.units.length===[...word].length).sort((a,b)=>b.rank-a.rank);
    if(list.length)return list[0];
    return null;
  };

  const templates=count===2?[[1,1]]:count===3?[[1,2],[2,1]]:[[2,2]];
  const existingWords=new Set(dict.entries.filter(e=>!e.noise&&e.units.length===count).map(e=>e.text));
  const results=[],seenOut=new Set();

  for(const [leftLen,rightLen] of templates){
    const leftUnits=tailUnits.slice(0,leftLen),rightUnits=tailUnits.slice(leftLen);
    const leftGroup=mandarinGroup(leftUnits.at(-1)),rightGroup=mandarinGroup(rightUnits.at(-1));
    if(!leftGroup||!rightGroup)continue;

    let leftPool;
    if(lockLeft){
      if([...lockLeft].length!==leftLen)continue;
      const fixed=singleLookup(lockLeft);
      if(fixed)leftPool=[fixed];
      else{
        const analyzed=await lexiconCore.analyze('zh',lockLeft);
        if(analyzed.units.length!==leftLen||analyzed.units.some(u=>!u.key))continue;
        leftPool=[{text:lockLeft,reading:analyzed.reading,units:analyzed.units,rank:80,pos:''}];
      }
    }else{
      leftPool=byLenGroup(leftLen,leftGroup).filter(entry=>{
        const res=inspectReadings(leftUnits,entry.units,{language:'zh',count:leftLen,tones,rhymeSystem:'thirteen'});
        return res.accepted;
      }).slice(0,60);
    }

    let rightPool;
    if(lockRight){
      if([...lockRight].length!==rightLen)continue;
      const fixed=singleLookup(lockRight);
      if(fixed)rightPool=[fixed];
      else{
        const analyzed=await lexiconCore.analyze('zh',lockRight);
        if(analyzed.units.length!==rightLen||analyzed.units.some(u=>!u.key))continue;
        rightPool=[{text:lockRight,reading:analyzed.reading,units:analyzed.units,rank:80,pos:''}];
      }
    }else{
      rightPool=byLenGroup(rightLen,rightGroup).filter(entry=>{
        const res=inspectReadings(rightUnits,entry.units,{language:'zh',count:rightLen,tones,rhymeSystem:'thirteen'});
        return res.accepted;
      }).slice(0,60);
    }

    for(const l of leftPool){
      for(const r of rightPool){
        if(!lockLeft&&!lockRight&&l.text===r.text)continue;
        const text=l.text+r.text;
        if(text===query.trim()||existingWords.has(text)||seenOut.has(text))continue;
        seenOut.add(text);
        const lp=posCategory(l.pos),rp=posCategory(r.pos);
        const combo=lp&&rp?`${lp}+${rp}`:'';
        const posBonus=COMPOSE_POS_BONUS[combo]??(lp&&rp?8:0);
        const fullUnits=[...l.units,...r.units];
        const match=inspectReadings(tailUnits,fullUnits,{language:'zh',count,tones,rhymeSystem:'thirteen'});
        if(!match.accepted)continue;
        const chars=[...text];
        match.pairs.forEach((pair,i)=>{pair.targetText=tailUnits[i]?.char;pair.candidateText=chars[i];});
        results.push({
          text,left:l.text,right:r.text,
          reading:`${l.reading} · ${r.reading}`,
          pattern:`${leftLen}+${rightLen}`,
          combo,
          pairs:match.pairs,
          score:l.rank+r.rank+posBonus+(match.category==='strict'?15:0)
        });
      }
    }
  }

  results.sort((a,b)=>b.score-a.score||a.text.localeCompare(b.text));
  return {target,count,results:results.slice(0,limit).map(({score,...item})=>item),total:results.length};
}
