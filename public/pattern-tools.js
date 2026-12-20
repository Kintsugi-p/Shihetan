const $=selector=>document.querySelector(selector);
const node=(tag,className='',text)=>{const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=text;return element;};
const roles={core:'核心',weak:'可放宽',normal:'普通'};
function positions(text){if(!text.trim())return null;if(text.trim()==='无')return [];if(!/^\s*\d+(?:\s*[,，、\s]\s*\d+)*\s*$/.test(text))throw new Error('位置请用数字和逗号填写，例如 2, 7。');return [...new Set(text.trim().split(/[,，、\s]+/).map(Number))];}

export function createPatternControls({prefix,count,onChange=()=>{},analysis=false}) {
  const root=node('details','tool-details rhyme-pattern-controls');
  root.innerHTML=`<summary>${analysis?'多押的核心与局部差异':'多押：位置与重心'}</summary><div class="tool-form"><label>多押匹配方式<select id="${prefix}PatternMode" aria-label="${analysis?'分析':'查韵'}多押匹配方式"><option value="full">逐位匹配</option><option value="focus">按重心匹配</option></select></label><div id="${prefix}PatternFields" class="tool-form" hidden><label>核心位置<input id="${prefix}PatternAnchors" aria-label="${analysis?'分析':'查韵'}核心位置" placeholder="默认末位，例如 2, 7" maxlength="120"></label><label>可放宽的位置<input id="${prefix}PatternWeak" aria-label="${analysis?'分析':'查韵'}可放宽的位置" placeholder="空白时由软件提出；例如 4" maxlength="120"></label><label>最多局部差异<select id="${prefix}PatternBudget" aria-label="${analysis?'分析':'查韵'}最多局部差异"><option value="0">不允许差异</option><option value="1" selected>1 处</option><option value="2">2 处（至少比较 6 位）</option></select></label>${analysis?`<label class="checkbox-label"><input id="${prefix}PatternStress" type="checkbox" checked>把已标记的重音作为核心</label>`:''}<p class="small-text">位置从所比较的尾部范围左起计数。核心必须达到声音条件；其他位置只允许有限差异，不能连续。空白可放宽位置表示待试听建议，不代表软件已识别出弱读。</p></div></div>`;
  const find=ending=>root.querySelector('#'+prefix+'Pattern'+ending);
  function refresh(){const focused=find('Mode').value==='focus';find('Fields').hidden=!focused;if(focused&&Number(count.value)<2){count.value='2';count.dispatchEvent(new Event('change',{bubbles:true}));}find('Budget').querySelector('[value="2"]').disabled=Number(count.value)<6;if(Number(count.value)<6&&find('Budget').value==='2')find('Budget').value='1';}
  root.addEventListener('input',()=>{refresh();onChange();});count.addEventListener('change',()=>{refresh();onChange();});
  return {element:root,refresh,options(){if(find('Mode').value==='full')return {mode:'full'};return {mode:'focus',anchors:positions(find('Anchors').value),weak:positions(find('Weak').value),maxDifferences:Number(find('Budget').value),useStressMarks:analysis?find('Stress').checked:true};},set(value={mode:'full'}){find('Mode').value=value.mode||'full';find('Anchors').value=value.anchors?.join(', ')||'';find('Weak').value=Array.isArray(value.weak)&&!value.weak.length?'无':value.weak?.join(', ')||'';find('Budget').value=String(value.maxDifferences??1);if(analysis)find('Stress').checked=value.useStressMarks!==false;refresh();}};
}

export function patternSummary(pattern){return `覆盖 ${pattern.span} 位 · ${pattern.matched} 处呼应 · ${pattern.differences.length} 处局部差异`;}
export function renderPatternEvidence(result,{diagnostic=false}={}) {
  const root=node('div','pattern-evidence');
  if(result.pattern){root.append(node('p','pattern-summary',patternSummary(result.pattern)));if(result.pattern.differences.length)root.append(node('p','small-text',`差异在第 ${result.pattern.differences.join('、')} 位${result.accepted===false?'，未满足当前比较条件':result.pattern.provisional?'，是软件提出的待试听位置':'，按你指定的位置放宽'}。`));}
  if(diagnostic)root.append(node('p','comparison-verdict'+(result.accepted?' passed':' failed'),result.accepted?(result.pattern?.differences.length?'可作为有条件候选，仍需试听':'当前条件通过'):'当前条件未通过'));
  const grid=node('div','pattern-pair-grid');
  for(const [index,pair] of result.pairs.entries()){
    const row=node('div','pattern-pair'+(pair.accepted?'':' different')+(pair.role==='core'?' core':''));
    row.append(node('span','pattern-position',String(index+1)),node('span','pattern-reading',`${pair.targetText?pair.targetText+' · ':''}${pair.target} → ${pair.candidateText?pair.candidateText+' · ':''}${pair.candidate}`),node('span','pattern-pair-status',`${pair.relation||(pair.accepted?(pair.exact?'同韵':'近似'):'有差异')}${pair.role?' · '+roles[pair.role]:''}`));
    if(pair.condition&&!pair.accepted)row.append(node('small','pattern-condition',pair.condition));grid.append(row);
  }
  root.append(grid);
  if(diagnostic&&result.reasons?.length){const list=node('ul','pattern-reasons');for(const reason of result.reasons)list.append(node('li','',reason));root.append(list);}
  return root;
}

export function mountRhymePatternTools(host) {
  let controller=null,sequence=0,lastLanguage=host.getRhymeQuery().language;
  const output=node('div','pattern-comparison-output');output.setAttribute('role','status');
  const invalidate=()=>{sequence++;controller?.abort();controller=null;if($('#compareRhymePattern'))$('#compareRhymePattern').textContent='比较这两句';host.cancelSearch();if(output.childNodes.length)output.replaceChildren(node('p','small-text','条件已变化，请重新比较。'));};
  const controls=createPatternControls({prefix:'query',count:$('#rhymeCount'),onChange:invalidate});
  $('#rhymeForm .paired-fields').after(controls.element);
  const form=node('div','tool-form pattern-comparison');form.innerHTML='<label>对照的词或句子<textarea id="patternCandidate" aria-label="对照的词或句子" maxlength="100" placeholder="填入另一句，逐位检查多押。"></textarea></label><label>对照句读音（可选）<input id="patternCandidateReading" aria-label="对照句读音" maxlength="3000" placeholder="拼音 / CMU 音素 / 假名"></label><div class="button-row"><button id="compareRhymePattern" class="secondary-button" type="button">比较这两句</button><button id="loadRhymePatternExample" class="text-button" type="button">载入七字例子</button></div>';
  controls.element.append(form,output);
  if(LITE)$('#patternCandidate').removeAttribute('maxlength');
  for(const id of ['query','reading','rhymeCount','matchTones','patternCandidate','patternCandidateReading'])$('#'+id).addEventListener('input',invalidate);
  document.querySelectorAll('[data-looseness]').forEach(button=>button.addEventListener('click',invalidate));
  $('#compareRhymePattern').addEventListener('click',async()=>{
    if(controller){invalidate();return;}
    const id=++sequence,active=new AbortController(),button=$('#compareRhymePattern');controller=active;button.textContent='正在比较 · 点击取消';
    try{if($('#crossEnabled')?.checked)throw new Error('两句对照目前比较同一种语言，请先关闭跨语言选项。');const result=await host.api('/compare-rhymes',{method:'POST',body:{...host.getRhymeQuery(),candidate:$('#patternCandidate').value.trim(),candidateReading:$('#patternCandidateReading').value.trim(),rhymePattern:controls.options()},signal:active.signal});if(id!==sequence)return;output.replaceChildren(renderPatternEvidence(result,{diagnostic:true}),node('p','small-text','声音条件和位置权重用于筛选，实际听感请按你的念法确认。'));}
    catch(error){if(id===sequence&&error.name!=='AbortError')output.replaceChildren(node('p','comparison-verdict failed',error.message));}
    finally{if(controller===active){controller=null;button.textContent='比较这两句';}}
  });
  $('#loadRhymePatternExample').addEventListener('click',()=>{
    invalidate();$('[data-language="zh"]').click();if(!LITE)$('[data-looseness="wide"]').click();
    if($('#crossEnabled').checked){$('#crossEnabled').checked=false;$('#crossEnabled').dispatchEvent(new Event('change',{bubbles:true}));}
    $('#query').value='金秋雨露旱逢甘';$('#query').dispatchEvent(new Event('input',{bubbles:true}));$('#reading').value='jin1 qiu1 yu3 lu4 han4 feng2 gan1';$('#rhymeCount').value='7';
    $('#patternCandidate').value='轻舟已过万重山';$('#patternCandidateReading').value='qing1 zhou1 yi3 guo4 wan4 chong2 shan1';controls.set({mode:'focus',anchors:[7],weak:LITE?[1,4]:[4],maxDifferences:LITE?2:1});
    output.replaceChildren(node('p','small-text','已载入七字例子和明确读音，点击“比较这两句”。只改变查韵条件，歌词原稿保留。'));
  });
  return {options:()=>({rhymePattern:controls.options()}),languageChanged(){const language=host.getRhymeQuery().language;if(language!==lastLanguage){controls.set({mode:'full'});$('#patternCandidateReading').value='';lastLanguage=language;}controls.refresh();invalidate();}};
}
import {LITE} from './edition.js';

