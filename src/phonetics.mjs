const TONES = { 'ā':'a1','á':'a2','ǎ':'a3','à':'a4','ē':'e1','é':'e2','ě':'e3','è':'e4','ī':'i1','í':'i2','ǐ':'i3','ì':'i4','ō':'o1','ó':'o2','ǒ':'o3','ò':'o4','ū':'u1','ú':'u2','ǔ':'u3','ù':'u4','ǖ':'v1','ǘ':'v2','ǚ':'v3','ǜ':'v4' };
const FINAL_SET = new Set('a o e ai ei ao ou an en ang eng ong i ia ie iao iou ian in iang ing iong u ua uo uai uei uan uen uang ueng v ve van vn er'.split(' '));
const FINALS = { ia:'a',ua:'a', uo:'o',ie:'E',ve:'E', iao:'ao',iou:'ou',uai:'ai',uei:'ei', ian:'En',van:'En',uan:'an',uen:'en',vn:'vn', iang:'ang',uang:'ang',ueng:'eng',iong:'ong' };

import {evaluateRhymePattern} from './rhyme-pattern.mjs';
import {compareMandarin} from './mandarin-rhyme.mjs';

export function chineseUnits(reading) {
  const tokens = reading.toLowerCase().replaceAll('u:', 'v').replaceAll('ü', 'v').split(/[\s'’·-]+/).filter(Boolean);
  return tokens.map(token => {
    let tone = token.match(/[1-5]$/)?.[0] || '';
    let plain = '';
    for (const char of token) { if (TONES[char]) { plain += TONES[char][0]; tone ||= TONES[char][1]; } else plain += char; }
    plain = plain.replace(/[0-5]/g, '');
    const onset = plain.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxzcsr])/i)?.[0] || '';
    let final = plain.slice(onset.length);
    if (plain.startsWith('y')) {
      final = ({yi:'i',yin:'in',ying:'ing',yu:'v',yue:'ve',yuan:'van',yun:'vn',yong:'iong'})[plain] || 'i' + plain.slice(1);
    } else if (plain.startsWith('w')) final = plain === 'wu' ? 'u' : 'u' + plain.slice(1);
    if (/^[jqx]u/.test(plain)) final = final.replace(/^u/, 'v');
    final = ({iu:'iou',ui:'uei',un:'uen'})[final] || final;
    if (final === 'i' && /^(zh|ch|sh|r)$/.test(onset)) final = 'apical-r';
    if (final === 'i' && /^(z|c|s)$/.test(onset)) final = 'apical-z';
    if (!FINAL_SET.has(final) && !final.startsWith('apical')) throw new Error(`无法识别拼音「${token}」，请用空格分隔每个音节，例如 xin1 tiao4。`);
    return { label: token, key: final, family: FINALS[final] || final, tone };
  });
}

const VOWELS = new Set('AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW'.split(' '));
const PHONES = new Set([...VOWELS, ...'B CH D DH F G HH JH K L M N NG P R S SH T TH V W Y Z ZH'.split(' ')]);
export function englishUnits(reading) {
  const phones = reading.toUpperCase().trim().split(/\s+/).filter(Boolean);
  const units = [];
  for (const phone of phones) {
    const base = phone.replace(/[012]$/, '');
    if (!PHONES.has(base)) throw new Error('英文读音需使用 CMU 音素，例如 N AY1 T。');
    if (VOWELS.has(base)) units.push({ label: phone, key: base, family: base, stress: phone.match(/[012]$/)?.[0] || '', coda: [] });
    else if (units.length) { units.at(-1).coda.push(base); units.at(-1).label += ' ' + phone; }
  }
  if (!units.length) throw new Error('英文读音中没有找到元音。');
  // These are vowel-anchored spans. Intervocalic consonants are retained in the
  // preceding span; we do not pretend this is a complete linguistic syllabifier.
  for (const unit of units) unit.key += ':' + unit.coda.join('-');
  return units;
}

const KANA_VOWELS = {};
for (const [vowel, chars] of Object.entries({a:'あかがさざただなはばぱまやらわぁゃ',i:'いきぎしじちぢにひびぴみりゐぃ',u:'うくぐすずつづぬふぶぷむゆるゔぅゅ',e:'えけげせぜてでねへべぺめれゑぇ',o:'おこごそぞとどのほぼぽもよろをぉょ'})) for (const char of chars) KANA_VOWELS[char] = vowel;
export function japaneseUnits(reading) {
  const text = reading.normalize('NFKC').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s・]/g, '');
  const units = [];
  for (const char of text) {
    if ('ゃゅょぁぃぅぇぉ'.includes(char) && units.length && !units.at(-1).special) {
      units.at(-1).label += char; units.at(-1).key = KANA_VOWELS[char]; units.at(-1).family = KANA_VOWELS[char];
    } else if (char === 'ん' || char === 'っ') {
      units.push({label:char,key:char === 'ん' ? 'N' : 'Q',family:char === 'ん' ? 'N' : 'Q',special:true});
    } else if (char === 'ー') {
      if (!units.length || units.at(-1).special) throw new Error('长音符号前需要一个可延长的假名。');
      units.push({label:char,key:units.at(-1).key,family:units.at(-1).family,long:true});
    } else if (KANA_VOWELS[char]) units.push({label:char,key:KANA_VOWELS[char],family:KANA_VOWELS[char]});
    else throw new Error(`无法识别日文读音「${char}」，请填写平假名或片假名。`);
  }
  if (!units.length) throw new Error('请填写日文读音。');
  return units;
}

export function unitsFor(language, reading, maxUnits = 64) {
  const units = ({zh:chineseUnits,en:englishUnits,ja:japaneseUnits})[language]?.(reading);
  if (!units?.length || units.length > maxUnits) throw new Error('读音长度不在支持范围内。');
  return units;
}

const NEAR = {
  zh: [['an','En'],['en','eng'],['in','ing'],['an','ang'],['En','ang'],['eng','ong'],['i','v'],['apical-r','apical-z']],
  en: [['AA','AO'],['EH','AE'],['IH','IY'],['UH','UW'],['AH','ER'],['EY','EH'],['OW','AO']],
  ja: [['i','e'],['o','u'],['a','o']]
};

export function compareUnits(a, b, language, looseness = 'natural', tones = false) {
  const af = a.family, bf = b.family;
  let score = a.key === b.key ? 1 : af === bf ? 0.9 : 0;
  if (!score && language === 'en' && af === bf) score = 0.8;
  if (!score && NEAR[language]?.some(pair => pair.includes(af) && pair.includes(bf))) score = 0.68;
  if (language === 'en') {
    if (af === bf && a.key !== b.key) score = 0.8;
    if (a.stress && b.stress && (a.stress === '0') !== (b.stress === '0')) score *= 0.72;
  }
  if (language === 'ja' && (a.special || b.special) && a.key !== b.key) score = 0;
  if (tones && language === 'zh' && a.tone && b.tone && a.tone !== b.tone) score *= 0.7;
  return {score, exact: score === 1, accepted: score >= ({strict:1,natural:0.88,wide:0.6}[looseness] || 0.88)};
}

export function inspectReadings(target, candidate, {language, count=1, looseness='natural', tones=false,rhymePattern,rhymeSystem}) {
  if (target.length < count || candidate.length < count) return {accepted:false,count,score:0,category:'none',pairs:[],reasons:['发音单位不足，不能删除或补造音节来凑匹配长度。']};
  const pairs = target.slice(-count).map((unit, i) => {
    const other = candidate[candidate.length - count + i];
    const match = language==='zh' && rhymeSystem==='thirteen'
      ? compareMandarin(unit,other,tones) : compareUnits(unit,other,language,looseness,tones);
    if(language==='zh'&&rhymeSystem==='thirteen'&&!match.accepted&&!match.unknown) {
      match.weakScore=compareUnits(unit,other,language,'wide',tones).score;
    }
    return {target:unit.label,candidate:other.label,...match};
  });
  return evaluateRhymePattern(pairs,target.slice(-count),candidate.slice(-count),{language,looseness,pattern:rhymePattern});
}

export function compareReadings(target,candidate,options) {
  const result=inspectReadings(target,candidate,options);if(!result.accepted)return null;
  const {accepted,reasons,...comparison}=result;return comparison;
}
