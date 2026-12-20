// Modern Mandarin grouping, from the Beijing-based 十三辙 scheme.
// https://www.cp.com.cn/book/36974b70-9.html (凡例、附录五)
// https://www.sdshxy.edu.cn/news/jiaoxueguanli/jiaoxueyunxing/20080605/1571.html (四呼)
export const MANDARIN_RHYME_VERSION = 'thirteen-20261124-1';
const groups = {
  '麻沙（发花）': 'a ia ua', '梭波': 'o uo e', '乜斜': 'ie ve ê',
  '姑苏': 'u', '衣期': 'i v apical-r apical-z er',
  '怀来': 'ai uai', '灰堆': 'ei uei', '遥迢': 'ao iao', '由求': 'ou iou',
  '言前': 'an ian uan van', '人辰': 'en in uen vn', '江阳': 'ang iang uang',
  '中东': 'eng ing ueng ong iong'
};
const byFinal = new Map();
for (const [group, finals] of Object.entries(groups)) {
  for (const final of finals.split(' ')) byFinal.set(final, group);
}
export const mandarinGroup = unit => byFinal.get(unit?.key) || '';
const marks={'\u0304':'1','\u0301':'2','\u030c':'3','\u0300':'4'};
export function pinyinIdentity(label) {
  let tone='';
  const base=label.toLowerCase().normalize('NFD').replace(/u:|u\u0308/g,'v')
    .replace(/[\u0304\u0301\u030c\u0300]/g,mark=>{tone=marks[mark];return '';});
  return /[0-5]$/.test(base)?base.replace(/0$/,'5'):base+tone;
}

export function compareMandarin(a, b, tones) {
  const targetGroup = mandarinGroup(a), candidateGroup = mandarinGroup(b);
  const unknown = !targetGroup || !candidateGroup;
  const sameGroup = !unknown && targetGroup === candidateGroup;
  const toneMismatch = tones && a.tone && b.tone && a.tone !== b.tone;
  const accepted = sameGroup && !toneMismatch;
  const exact = accepted && a.key === b.key;
  return {
    accepted, exact, unknown, targetGroup, candidateGroup,
    score: exact ? 1 : accepted ? 0.95 : 0,
    relation: unknown ? '待读音确认' : toneMismatch && sameGroup ? '声调不同' : exact ? '同韵母' :
      sameGroup ? '同辙通押' : '不同辙'
  };
}
