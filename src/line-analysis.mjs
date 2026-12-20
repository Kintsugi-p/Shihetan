import {unitsFor} from './phonetics.mjs';
import {AppError} from './errors.mjs';
const punct=/^[\s\p{P}\p{S}]$/u;
const han=/^\p{Script=Han}$/u;

export async function analyzeLine(lexicon,text,language,override='',{long=false}={}) {
  const maxUnits=long?100000:64;
  if(override.trim()){
    const units=unitsFor(language,override,maxUnits);
    return {units,tokens:[{text,start:0,end:text.length,reading:override,units,source:'用户指定读音'}],unknown:[],ambiguous:false,source:'用户指定读音'};
  }
  const dictionary=await lexicon.load(language),tokens=[],unknown=[];let ambiguous=false;
  for(let start=0;start<text.length;) {
    const code=String.fromCodePoint(text.codePointAt(start));if(punct.test(code)){start+=code.length;continue;}
    if(language==='en') {
      const word=text.slice(start).match(/^[A-Za-z]+(?:['’-][A-Za-z]+)*/)?.[0];
      if(word){const known=dictionary.lookup.get(word.toLowerCase().replaceAll('’',"'"));if(known?.length){const entry=known[0];tokens.push({text:word,start,end:start+word.length,reading:entry.reading,units:entry.units,source:entry.source||dictionary.name});ambiguous||=known.length>1;}else{unknown.push(word);tokens.push({text:word,start,end:start+word.length,unknown:true,units:[]});}start+=word.length;continue;}
    } else {
      if(language==='ja'&&/^[\p{Script=Hiragana}\p{Script=Katakana}ー]$/u.test(code)) {
        const kana=text.slice(start).match(/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+/u)[0];const known=dictionary.lookup.get(kana);try{const entry=known?.[0];tokens.push({text:kana,start,end:start+kana.length,reading:entry?.reading||kana,units:entry?.units||unitsFor('ja',kana,maxUnits),source:entry?dictionary.name:'假名书写'});start+=kana.length;continue;}catch{}
      }
      let found=false;
      for(let size=Math.min(16,text.length-start);size>=1;size--) {
        const word=text.slice(start,start+size),known=dictionary.lookup.get(word.toLowerCase());if(!known?.length)continue;
        const entry=[...known].sort((a,b)=>b.rank-a.rank)[0];tokens.push({text:word,start,end:start+size,reading:entry.reading,units:entry.units,source:entry.source||dictionary.name});ambiguous||=known.length>1;start+=size;found=true;break;
      }
      if(found)continue;
      if(language==='ja'&&/^[\p{Script=Hiragana}\p{Script=Katakana}ー]$/u.test(code)) {
        const kana=text.slice(start).match(/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+/u)[0];try{tokens.push({text:kana,start,end:start+kana.length,reading:kana,units:unitsFor('ja',kana),source:'假名书写'});start+=kana.length;continue;}catch{}
      }
    }
    unknown.push(code);tokens.push({text:code,start,end:start+code.length,unknown:true,units:[]});start+=code.length;
  }
  return {units:tokens.flatMap(t=>t.units.map(u=>({...u,surface:t.text}))),tokens,unknown,ambiguous,source:dictionary.name};
}

export async function analyzeMandarinLine(lexicon, text, override='', readingChoices=[]) {
  const dictionary=await lexicon.load('zh');
  const analysis=await analyzeLine(lexicon,text,'zh',override,{long:true});
  const choices=new Map(readingChoices.map(item=>[item.at,item]));
  const characters=[];
  const unknown=[];
  for(const token of analysis.tokens) {
    const letters=[...token.text].filter(char=>!punct.test(char));
    let i=0,at=token.start;
    for(const char of token.text) {
      const start=at;
      at+=char.length;
      if(punct.test(char))continue;
      const available=han.test(char)?dictionary.lookup.get(char)||[]:[];
      const alternatives=new Map();
      for(const entry of available) {
        if(entry.units.length===1)alternatives.set(entry.units[0].label,entry.units[0]);
      }
      let unit=token.units.length===letters.length?token.units[i]:null;
      const saved=choices.get(start);
      if(saved?.char===char&&saved.reading) {
        const supplied=unitsFor('zh',saved.reading);
        if(supplied.length!==1)throw new AppError('每个字需指定一个拼音。');
        unit=supplied[0];
      }
      unit??=available.find(entry=>entry.units.length===1)?.units[0];
      if(unit)alternatives.set(unit.label,unit);
      else unknown.push(char);
      characters.push({
        ...unit,label:unit?.label||'?',char,start,end:at,
        options:[...alternatives.keys()],selected:!!(saved?.char===char&&saved.reading)
      });
      i++;
    }
  }
  if(override.trim()&&analysis.units.length!==characters.length) {
    throw new AppError('指定读音需要与这句文字逐字对应。');
  }
  let characterCursor=0;
  const tokens=override.trim()?characters.map(unit=>({
    text:unit.char,start:unit.start,end:unit.end,units:unit.key?[unit]:[],unknown:!unit.key
  })):analysis.tokens.map(token=>{
    const units=[];
    while(characters[characterCursor]?.start<token.end)units.push(characters[characterCursor++]);
    return {...token,units,unknown:units.some(unit=>!unit.key)};
  });
  const reading=characters.map(unit=>unit.label).join(' ');
  return {
    text,units:characters,tokens,unknown,reading,options:[],source:analysis.source,
    ambiguous:characters.some(unit=>unit.options.length>1&&!unit.selected),
    note:unknown.length?'部分字音待确认。可点字选择读音。':'点字可核对或指定读音。'
  };
}
