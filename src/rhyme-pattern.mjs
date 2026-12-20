import {AppError} from './errors.mjs';

export const RHYME_RULE_VERSION='focus-1';
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
export function normalizeRhymePattern(value,count) {
  if(value==null)return {mode:'full'};
  if(!plain(value)||!['full','focus'].includes(value.mode))throw new AppError('多押匹配方式无效。');
  if(value.mode==='full')return {mode:'full'};
  if(!Number.isInteger(count)||count<2||count>64)throw new AppError('重心匹配至少需要两个发音位置。');
  const positions=(items,label)=>{if(!Array.isArray(items)||items.length>count||items.some(n=>!Number.isInteger(n)||n<1||n>count))throw new AppError(`${label}应是 1–${count} 范围内的位置。`);return [...new Set(items)].sort((a,b)=>a-b);};
  const anchors=value.anchors==null?[count]:positions(value.anchors,'核心位置');
  if(!anchors.length)throw new AppError('至少指定一个核心位置。');
  const weak=value.weak==null?null:positions(value.weak,'可放宽位置');
  if(weak?.some(n=>anchors.includes(n)))throw new AppError('同一个位置不能同时设为核心和可放宽位置。');
  const limit=Math.max(1,Math.floor(count/3)),maxDifferences=value.maxDifferences??1;
  if(!Number.isInteger(maxDifferences)||maxDifferences<0||maxDifferences>Math.min(2,limit))throw new AppError(`这个长度最多允许 ${Math.min(2,limit)} 处局部差异。`);
  return {mode:'focus',anchors,weak,maxDifferences,useStressMarks:value.useStressMarks!==false};
}

// A feature approximation for conditional weak positions only. Ordinary unit
// rhyme scores remain unchanged, and the candidate still requires audition.
const VOWEL={a:[2,1,0],o:[1,2,1],e:[1,2,0],E:[1,0,0],i:[0,0,0],u:[0,2,1],v:[0,0,1]};
const ZH_PARTS={a:['a',''],o:['o',''],e:['e',''],ai:['a','i'],ei:['e','i'],ao:['a','u'],ou:['o','u'],an:['a','n'],en:['e','n'],ang:['a','ng'],eng:['e','ng'],ong:['u','ng'],i:['i',''],ia:['a','','i'],ie:['E','','i'],iao:['a','u','i'],iou:['o','u','i'],ian:['E','n','i'],in:['i','n'],iang:['a','ng','i'],ing:['i','ng'],iong:['u','ng','i'],u:['u',''],ua:['a','','u'],uo:['o','','u'],uai:['a','i','u'],uei:['e','i','u'],uan:['a','n','u'],uen:['e','n','u'],uang:['a','ng','u'],ueng:['e','ng','u'],v:['v',''],ve:['E','','v'],van:['E','n','v'],vn:['v','n']};
function weakCompatibility(a,b,pair,language) {
  if(language==='ja'&&(a.special||b.special))return {score:0,note:'促音、拨音等特殊拍不能作为可忽略的差异。'};
  const nearby=pair.weakScore??pair.score;
  if(nearby>=0.6)return {score:nearby,note:pair.weakScore===undefined?'已有近似音依据，但没有达到当前逐位条件。':'声音接近，可考虑作为弱位差异。'};
  if(language!=='zh')return {score:0,note:'没有足够的发音近似依据。'};
  const left=ZH_PARTS[a.key],right=ZH_PARTS[b.key];
  if(!left||!right||left[1]!==right[1])return {score:0,note:'韵尾或发音结构差异过大。'};
  const x=VOWEL[left[0]],y=VOWEL[right[0]];
  const distance=.2*Math.abs(x[0]-y[0])+.25*Math.abs(x[1]-y[1])+.25*Math.abs(x[2]-y[2])+(left[2]!==right[2]?.1:0);
  return {score:Math.max(0,1-distance),note:'韵尾相同，元音结构接近；仅可作为需试听的局部差异。'};
}

export function evaluateRhymePattern(pairs,target,candidate,{language,looseness='natural',pattern}) {
  const count=pairs.length,profile=normalizeRhymePattern(pattern,count),reasons=[];
  if(profile.mode==='full')return {accepted:pairs.every(pair=>pair.accepted),score:Math.round(100*pairs.reduce((sum,pair)=>sum+pair.score,0)/count),category:pairs.every(pair=>pair.exact)?'strict':'near',count,pairs,reasons:pairs.flatMap((pair,i)=>pair.accepted?[]:[`第 ${i+1} 位未达到当前逐位条件。`])};
  const differences=[];let numerator=0,denominator=0;
  const annotated=pairs.map((pair,i)=>{
    const position=i+1,anchor=profile.anchors.includes(position),explicitWeak=profile.weak?.includes(position),role=anchor?'core':explicitWeak?'weak':'normal',weight=anchor?3:explicitWeak?0.5:1;
    const item={...pair,position,role,weight};numerator+=pair.score*weight;denominator+=weight;
    if(!pair.accepted){
      differences.push(position);
      if(pair.unknown)reasons.push(`第 ${position} 位读音或归辙待确认。`);
      if(anchor)reasons.push(`第 ${position} 位是核心位置，未达到当前声音条件。`);
      else if(profile.weak!==null&&!explicitWeak)reasons.push(`第 ${position} 位未设置为可放宽位置。`);
      const compatibility=weakCompatibility(target[i],candidate[i],pair,language);item.compatibility=compatibility.score;item.condition=anchor?'核心位置未达到声音条件，不能按弱位处理。':compatibility.note;
      if(pair.relation&&!anchor&&!pair.unknown)numerator+=compatibility.score*weight;
      if(compatibility.score<.65)reasons.push(`第 ${position} 位差异过大，不能仅按弱位放行。`);
      item.provisional=!anchor&&profile.weak===null&&compatibility.score>=.65;
    }
    return item;
  });
  if(differences.length>profile.maxDifferences)reasons.push(`有 ${differences.length} 处局部差异，超过设定的 ${profile.maxDifferences} 处。`);
  if(differences.some((position,i)=>i&&position===differences[i-1]+1))reasons.push('局部差异不能连续出现。');
  const score=Math.round(100*numerator/denominator),minimum={strict:82,natural:76,wide:72}[looseness]??76;
  if(differences.length&&score<minimum)reasons.push('整体相似度不足，未达到当前模式的排序门槛。');
  const patternInfo={...profile,ruleVersion:RHYME_RULE_VERSION,span:count,matched:count-differences.length,exact:pairs.filter(p=>p.exact).length,near:pairs.filter(p=>p.accepted&&!p.exact).length,differences,coreMatched:profile.anchors.filter(n=>pairs[n-1].accepted).length,provisional:reasons.length===0&&differences.length>0&&profile.weak===null};
  return {accepted:reasons.length===0,score,category:differences.length?'partial':pairs.every(p=>p.exact)?'strict':'near',count,pairs:annotated,pattern:patternInfo,reasons};
}
