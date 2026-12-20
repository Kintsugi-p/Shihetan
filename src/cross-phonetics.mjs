// Broad rhyme features, not a narrow IPA transcription or an accent detector.
// The matching thresholds are conservative product rules; see docs/CROSS_LANGUAGE.md.
const chinese = {
  a:['a',''],o:['o',''],e:['ɤ',''],ai:['ai',''],ei:['ei',''],ao:['au',''],ou:['ou',''],
  an:['a','n'],en:['ə','n'],ang:['ɑ','ŋ'],eng:['ə','ŋ'],ong:['ʊ','ŋ'],
  i:['i',''],ia:['a',''],ie:['ɛ',''],iao:['au',''],iou:['ou',''],ian:['ɛ','n'],in:['i','n'],iang:['ɑ','ŋ'],ing:['i','ŋ'],iong:['ʊ','ŋ'],
  u:['u',''],ua:['a',''],uo:['o',''],uai:['ai',''],uei:['ei',''],uan:['a','n'],uen:['ə','n'],uang:['ɑ','ŋ'],ueng:['ə','ŋ'],
  v:['y',''],ve:['ɛ',''],van:['ɛ','n'],vn:['y','n'],er:['ɚ',''],'apical-r':['apical-r',''],'apical-z':['apical-z','']
};
const english={AA:'ɑ',AE:'æ',AH:'ʌ',AO:'ɔ',AW:'au',AY:'ai',EH:'ɛ',ER:'ɚ',EY:'ei',IH:'ɪ',IY:'i',OW:'ou',OY:'oi',UH:'ʊ',UW:'u'};
const consonants={N:'n',NG:'ŋ',M:'m',P:'p',B:'b',T:'t',D:'d',K:'k',G:'g',F:'f',V:'v',S:'s',Z:'z',SH:'ʃ',ZH:'ʒ',TH:'θ',DH:'ð',CH:'tʃ',JH:'dʒ',L:'l',R:'r',HH:'h',W:'w',Y:'j'};
const natural=[['a','ɑ'],['i','ɪ'],['u','ʊ'],['u','ɯ'],['o','ɔ'],['e','ɛ'],['ə','ɤ']];
const exploratory=[['a','æ'],['a','ʌ'],['ɑ','ʌ'],['ə','ʌ'],['e','ei'],['o','ou'],['y','i'],['y','u'],['ɯ','ʊ']];
const joined={ai:'ai',au:'au',oi:'oi',aa:'a',ii:'i',uu:'ɯ',ee:'e',oo:'o',ou:'o',ei:'e'};
const onsets=new Set(('B CH D DH F G HH JH K L M N P R S SH T TH V W Y Z ZH|P R|B R|T R|D R|K R|G R|F R|TH R|SH R|P L|B L|K L|G L|F L|S L|S M|S N|S P|S T|S K|S F|S W|T W|D W|K W|G W|TH W|S P R|S T R|S K R|S P L|S K L|S K W').split('|').flatMap((value,index)=>index===0?value.split(' '):[value]));

export function crossBlocks(units,language,{joinJapanese=false}={}) {
  const blocks=[];
  for(let index=0;index<units.length;index++) {
    const unit=units[index];let vowel,coda='',boundaryInferred=false;
    if(language==='zh')[vowel,coda]=chinese[unit.key]||['unknown',''];
    else if(language==='en'){
      vowel=english[unit.family]||'unknown';if(unit.family==='AH'&&unit.stress==='0')vowel='ə';let phones=unit.coda||[];
      // Only inside the same word: retain coda consonants, assign the longest legal
      // following onset provisionally. This inference is excluded in strict mode.
      const next=units[index+1],sameWord=next&&(!unit.surface||unit.surface===next.surface);
      if(sameWord)for(let cut=0;cut<phones.length;cut++)if(onsets.has(phones.slice(cut).join(' '))){phones=phones.slice(0,cut);boundaryInferred=true;break;}
      coda=phones.map(c=>consonants[c]||c).join('·');
    }
    else if(language==='ja') {
      if(unit.special) {
        // Preserve special morae. A nasal is never silently equated with n/ng.
        if(blocks.length&&!blocks.at(-1).coda){const previous=blocks.at(-1);previous.coda=unit.key;previous.label+=' '+unit.label;previous.unitIndices.push(index);if(unit.key==='N')previous.conditions.push('日语「ん」仍占一音拍；具体鼻音需按上下文核对');else previous.conditions.push('保留日语促音，不自动省略');continue;}
        vowel='special-'+unit.key;
      } else vowel=unit.key==='u'?'ɯ':unit.key;
      const previous=blocks.at(-1),pair=previous?.rawVowel+unit.key;
      if(joinJapanese&&previous&&!previous.coda&&!unit.special&&(/^[いうあえおー]$/.test(unit.label))&&(unit.long||joined[pair])) {
        previous.vowel=unit.long?previous.vowel:joined[pair];previous.label+=' '+unit.label;previous.unitIndices.push(index);previous.conditions.push('将日语母音序列合成一个尾音块比较；原音拍数与时值保留，需核对合读方式');previous.rawVowel='joined';continue;
      }
    } else throw new Error('不支持的跨语言读音。');
    blocks.push({label:unit.label,vowel,coda,language,stress:unit.stress||'',tone:unit.tone||'',rawVowel:unit.key,unitIndices:[index],boundaryInferred,conditions:boundaryInferred?['英语元音间辅音按可能的音节边界拆分；多押需按完整读音核对']:[]});
  }
  return blocks;
}

export function compareCrossUnit(a,b,looseness='natural') {
  const conditions=[...(a.conditions||[]),...(b.conditions||[])];
  let vowelScore=a.vowel===b.vowel&&a.vowel!=='unknown'?1:0;
  if(!vowelScore&&natural.some(pair=>pair.includes(a.vowel)&&pair.includes(b.vowel)))vowelScore=.91;
  if(!vowelScore&&looseness==='wide'&&exploratory.some(pair=>pair.includes(a.vowel)&&pair.includes(b.vowel)))vowelScore=.74;
  let codaScore=a.coda===b.coda?1:0;
  if(!codaScore&&looseness==='wide') {
    if((a.coda==='N'&&['n','ŋ','m'].includes(b.coda))||(b.coda==='N'&&['n','ŋ','m'].includes(a.coda))){codaScore=.78;conditions.push('日语鼻音部位不固定，只作探索性近似');}
    else if((!a.coda&&/^[ptkbdg]$/.test(b.coda))||(!b.coda&&/^[ptkbdg]$/.test(a.coda))){codaScore=.68;conditions.push('一侧多出末尾塞音，仅适合尝试弱化或不完全释放的读法；不是同韵');}
  }
  if(a.language==='en'&&a.stress==='0'||b.language==='en'&&b.stress==='0')conditions.push('涉及英语非重读尾音，需结合句中重音核对');
  const inferred=a.boundaryInferred||b.boundaryInferred;
  const score=vowelScore*codaScore*(inferred?(looseness==='strict'?0:.98):1),threshold={strict:1,natural:.88,wide:.6}[looseness]??.88;
  if(vowelScore&&vowelScore<1)conditions.push('母音音质相近，存在语言或口音差异');
  return {score,exact:score===1&&a.language===b.language,accepted:score>=threshold,conditions:[...new Set(conditions)]};
}

export function crossCount(blocks,count) {
  // Keep the final English stress domain, including an unstressed suffix.
  if(blocks.at(-1)?.language==='en') {
    let start=blocks.length-1;while(start>0&&blocks[start-1].language==='en')start--;
    const stressed=blocks.findLastIndex((b,i)=>i>=start&&b.stress==='1');if(stressed>=0)count=Math.max(count,blocks.length-stressed);
  }
  return count;
}
export function compareCross(target,candidate,{count=1,looseness='natural'}={}) {
  if(target.length<count||candidate.length<count)return null;
  const pairs=target.slice(-count).map((block,index)=>{const other=candidate[candidate.length-count+index];return {target:block.label,candidate:other.label,...compareCrossUnit(block,other,looseness)};});
  if(pairs.some(pair=>!pair.accepted))return null;
  return {score:Math.round(100*pairs.reduce((sum,p)=>sum+p.score,0)/count),category:'near',crossLanguage:true,count,pairs,conditions:[...new Set(pairs.flatMap(p=>p.conditions))]};
}

const ROMAJI_TABLE = Object.entries({
  kya:'きゃ',kyu:'きゅ',kyo:'きょ',sha:'しゃ',shu:'しゅ',sho:'しょ',sya:'しゃ',syu:'しゅ',syo:'しょ',
  cha:'ちゃ',chu:'ちゅ',cho:'ちょ',tya:'ちゃ',tyu:'ちゅ',tyo:'ちょ',nya:'にゃ',nyu:'にゅ',nyo:'にょ',
  hya:'ひゃ',hyu:'ひゅ',hyo:'ひょ',mya:'みゃ',myu:'みゅ',myo:'みょ',rya:'りゃ',ryu:'りゅ',ryo:'りょ',
  gya:'ぎゃ',gyu:'ぎゅ',gyo:'ぎょ',ja:'じゃ',ju:'じゅ',jo:'じょ',jya:'じゃ',jyu:'じゅ',jyo:'じょ',
  zya:'じゃ',zyu:'じゅ',zyo:'じょ',bya:'びゃ',byu:'びゅ',byo:'びょ',pya:'ぴゃ',pyu:'ぴゅ',pyo:'ぴょ',
  shi:'し',chi:'ち',tsu:'つ',fu:'ふ',ji:'じ',
  ka:'か',ki:'き',ku:'く',ke:'け',ko:'こ',sa:'さ',si:'し',su:'す',se:'せ',so:'そ',
  ta:'た',ti:'ち',tu:'つ',te:'て',to:'と',na:'な',ni:'に',nu:'ぬ',ne:'ね',no:'の',
  ha:'は',hi:'ひ',hu:'ふ',he:'へ',ho:'ほ',ma:'ま',mi:'み',mu:'む',me:'め',mo:'も',
  ya:'や',yu:'ゆ',yo:'よ',ra:'ら',ri:'り',ru:'る',re:'れ',ro:'ろ',wa:'わ',wo:'を',
  ga:'が',gi:'ぎ',gu:'ぐ',ge:'げ',go:'ご',za:'ざ',zi:'じ',zu:'ず',ze:'ぜ',zo:'ぞ',
  da:'だ',di:'ぢ',du:'づ',de:'で',do:'ど',ba:'ば',bi:'び',bu:'ぶ',be:'べ',bo:'ぼ',
  pa:'ぱ',pi:'ぴ',pu:'ぷ',pe:'ぺ',po:'ぽ',fa:'ふぁ',fi:'ふぃ',fe:'ふぇ',fo:'ふぉ',
  a:'あ',i:'い',u:'う',e:'え',o:'お'
}).sort((a,b)=>b[0].length-a[0].length);

export function romajiToKana(word) {
  const clean=String(word||'').toLowerCase().trim();
  if(!/^[a-z']+$/.test(clean)||clean.length>40)return null;
  let out='',i=0;
  while(i<clean.length) {
    if(clean[i]==="'"){i++;continue;}
    if(clean.startsWith('tch',i)){out+='っ';i++;continue;}
    if(i+1<clean.length&&clean[i]===clean[i+1]&&'kstpgdbzrfmch'.includes(clean[i])) {
      out+='っ';i++;continue;
    }
    if(clean[i]==='n') {
      const next=clean[i+1];
      if(!next||next==="'"||(!'aiueoyn'.includes(next))) {
        out+='ん';i+=next==="'"?2:1;continue;
      }
    }
    let matched=false;
    for(const [rom,kana] of ROMAJI_TABLE) {
      if(clean.startsWith(rom,i)){out+=kana;i+=rom.length;matched=true;break;}
    }
    if(!matched)return null;
  }
  return out||null;
}

const SINGING_VOWEL_PAIRS=[
  ['a','ɑ'],['a','æ'],['a','ʌ'],['ɑ','ʌ'],
  ['i','ɪ'],['y','i'],
  ['u','ʊ'],['u','ɯ'],['ɯ','ʊ'],
  ['o','ɔ'],['o','ou'],['ɔ','ou'],
  ['e','ɛ'],['e','ei'],['ɛ','ei'],
  ['ə','ɤ'],['ə','ʌ']
];

export function compareCrossSinging(a,b) {
  if(!a||!b||a.vowel==='unknown'||b.vowel==='unknown')return {score:0,exact:false,cross:true,accepted:false,relation:'待读音确认',conditions:[]};
  const conditions=[...(a.conditions||[]),...(b.conditions||[])];
  let vowelScore=a.vowel===b.vowel?1:0;
  if(!vowelScore&&SINGING_VOWEL_PAIRS.some(pair=>pair.includes(a.vowel)&&pair.includes(b.vowel))) {
    vowelScore=0.92;
    conditions.push('元音相近（跨语唱感匹配）');
  }
  let codaScore=a.coda===b.coda?1:0;
  if(!codaScore) {
    if((a.coda==='N'&&['n','ŋ','m'].includes(b.coda))||(b.coda==='N'&&['n','ŋ','m'].includes(a.coda))) {
      codaScore=0.85;
      conditions.push('日语拨音「ん」与鼻音韵尾跨语呼应');
    } else if(['n','ŋ','m'].includes(a.coda)&&['n','ŋ','m'].includes(b.coda)) {
      codaScore=0.82;
      conditions.push('鼻音韵尾相近（跨语唱感）');
    } else if((!a.coda&&b.coda==='r'&&b.language==='en')||(!b.coda&&a.coda==='r'&&a.language==='en')) {
      codaScore=0.82;
      conditions.push('英语尾音 -r 在演唱中常与开音节呼应');
    }
  }
  const score=vowelScore*codaScore;
  const accepted=score>=0.72;
  return {
    score,
    exact:score===1&&a.coda===b.coda,
    cross:true,
    accepted,
    relation:!accepted?'不同韵':score>=0.98?'跨语同音韵':'跨语近韵',
    conditions:[...new Set(conditions)]
  };
}
