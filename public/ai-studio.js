import {AI_ENABLED} from './edition.js';
const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const node=(tag,className='',text)=>{const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=text;return element;};
const button=(text,action,className='text-button')=>{const element=node('button',className,text);element.type='button';element.addEventListener('click',action);return element;};
const labelKind={scene:'场景',action:'动作',detail:'感官细节',metaphor:'隐喻','next-line':'下一句方向'};
const marks={stress:'重音',pause:'停顿',breath:'换气',syncopation:'切分'};

export function mountAiStudio(host,{openPanel,saveSnippet}) {
  const {api,toast,flushSave,getSong,getContent,getSelection,getLineContext,insertText}=host;
  let controller=null,locks=[],rewriteContext=null;
  const filters=node('details','meaning-filters');filters.innerHTML=`<summary>按意思找韵 <span>AI 可选</span></summary><div class="tool-form"><label>主题 / 想表达的意思<input id="semanticTheme" placeholder="离别、错过，或一句完整的写作意图" maxlength="300"></label><div class="paired-fields"><label>情绪<select id="semanticEmotion"><option value="any">不限</option><option value="restrained">克制</option><option value="sad">伤感</option><option value="warm">温柔</option><option value="angry">愤怒</option><option value="hopeful">希望</option></select></label><label>词性<select id="semanticPart"><option value="any">词和自然短语</option><option value="noun">名词</option><option value="verb">动词</option><option value="adjective">形容词</option><option value="phrase">自然短语</option></select></label></div><label>口语程度<select id="semanticRegister"><option value="any">不限</option><option value="spoken">口语</option><option value="neutral">自然中性</option><option value="poetic">偏诗意</option></select></label><label class="checkbox-label"><input id="semanticEnd" type="checkbox" checked>适合放在句尾</label><label class="checkbox-label"><input id="semanticEnabled" type="checkbox">用 AI 结合意思筛选、补充短语</label><p class="small-text">声音与长度由词典校验；主题、词性、情绪和自然度是 AI 判断。</p></div>`;
  $('#rhymeForm .paired-fields').after(filters);
  const properNames=node('label','checkbox-label');properNames.innerHTML='<input id="semanticProperNames" type="checkbox" checked>排除词典能识别的人名、地名';filters.querySelector('.tool-form').append(properNames);
  for(const id of ['semanticTheme','semanticEmotion','semanticPart','semanticRegister','semanticEnd','semanticEnabled','personalRanking','semanticProperNames'])queueMicrotask(()=>$('#'+id)?.addEventListener('input',()=>host.cancelSearch()));
  const semanticInfo=node('div','semantic-info');semanticInfo.id='semanticInfo';semanticInfo.hidden=true;$('#resultsHeader').before(semanticInfo);
  const modeControls=node('div','creative-controls');modeControls.innerHTML=`<label class="standalone-label" for="creativeMode">创作任务</label><select id="creativeMode"><option value="rewrite">保留意思，局部改写</option><option value="imagery">意象与表达联想</option><option value="review">整段表达检查</option><option value="free">自由创作 / 聊天协作</option></select><div id="rewriteControls"><div class="field-label"><span>对照原句</span><button type="button" id="readRewriteLine" class="text-button">读取选中句子 / 当前行</button></div><textarea id="rewriteOriginal" aria-label="需要改写的原句" placeholder="先在正文选中一句，或将光标放到这一行。"></textarea><div class="lock-actions"><button type="button" id="lockRewriteSelection" class="text-button">锁定这里选中的片段</button><button type="button" id="clearRewriteLocks" class="text-button">清除锁定</button></div><div id="rewriteLocks" class="lock-chips"></div><div class="paired-fields"><label>改写范围<select id="rewriteMode"><option value="tail">只改句尾几个字</option><option value="keep-ending">保留韵脚，调整整句</option><option value="rewrite">整句改写，保留锁定片段</option></select></label><label>句尾字符数<input id="rewriteTail" type="number" value="4" min="1" max="100"></label></div><label id="fixedEndingLabel" class="tool-label" hidden>固定韵脚<input id="fixedEnding" placeholder="必须与原句结尾一致" maxlength="100"></label><div class="paired-fields"><label>目标韵脚（可选）<input id="rewriteRhyme" placeholder="如：远方" maxlength="100"></label><label>匹配发音单位<input id="rewriteRhymeCount" type="number" value="2" min="1" max="6"></label></div><p class="small-text">锁定文本、句尾范围及指定韵脚会独立核对。意思是否保留，请结合原句比较。</p></div><div id="imageryControls" hidden><label class="tool-label">意象种子<input id="imagerySeeds" placeholder="雨夜、末班车、错过" maxlength="300"></label><p class="small-text">分别寻找场景、动作、感官细节、隐喻和下一句的内容方向。</p></div><div id="reviewControls" hidden><p class="small-text">从当前整段歌词检查意思推进、表达重复和句式。建议与确定的规则提示分开展示。</p></div>`;
  $('#assistantPanel .local-model-card').after(modeControls);
  const countLabel=node('label','tool-label');countLabel.innerHTML='候选方向数<select id="creativeCount"><option value="2">2 个 · 较快</option><option value="3">3 个</option><option value="4" selected>4 个</option><option value="5">5 个</option><option value="6">6 个</option></select>';$('#rewriteControls').append(countLabel);
  const creativeResults=node('div','creative-results');creativeResults.id='creativeResults';$('#generationError').after(creativeResults);

  function mode(){return $('#creativeMode').value;}
  function updateMode(){controller?.abort();const selected=mode();$('#assistantPanel').classList.toggle('structured-creative',selected!=='free');$('#rewriteControls').hidden=selected!=='rewrite';$('#imageryControls').hidden=selected!=='imagery';$('#reviewControls').hidden=selected!=='review';$('#generateLocal span').textContent=selected==='rewrite'?'生成几个改写方向':selected==='imagery'?'展开意象与表达':selected==='review'?'检查整段表达':'用本地模型生成';}
  if(AI_ENABLED){$('#creativeMode').addEventListener('change',updateMode);updateMode();}
  function loadRewriteLine(){const context=getSelection()||getLineContext();if(!context?.text.trim()){toast('先在正文写下一句，或选中需要改写的片段。');return;}rewriteContext={...context};$('#rewriteOriginal').value=context.text;locks=[];renderLocks();$('#fixedEnding').value=context.text.trimEnd().match(/[A-Za-z]+(?:['-][A-Za-z]+)*$/)?.[0]||[...context.text.trimEnd()].slice(-2).join('');}
  function renderLocks(){const box=$('#rewriteLocks');box.replaceChildren();if(!locks.length)box.append(node('span','small-text','尚未额外锁定片段'));else for(const lock of locks)box.append(node('span','locked-piece',lock.text));}
if(AI_ENABLED){
  $('#readRewriteLine').addEventListener('click',loadRewriteLine);
  $('#rewriteOriginal').addEventListener('input',()=>{locks=[];rewriteContext=null;renderLocks();});
  $('#lockRewriteSelection').addEventListener('click',()=>{const input=$('#rewriteOriginal'),start=input.selectionStart,end=input.selectionEnd;if(start===end){toast('先在对照原句里选中要保留的片段。');return;}if(locks.some(l=>start<l.end&&end>l.start)){toast('这段与已有锁定片段重叠。');return;}locks.push({start,end,text:input.value.slice(start,end)});locks.sort((a,b)=>a.start-b.start);renderLocks();});
  $('#clearRewriteLocks').addEventListener('click',()=>{locks=[];renderLocks();});
  $('#rewriteMode').addEventListener('change',()=>{$('#fixedEndingLabel').hidden=$('#rewriteMode').value!=='keep-ending';$('#rewriteTail').disabled=$('#rewriteMode').value!=='tail';});renderLocks();

}
  async function generate() {
    if(controller){controller.abort();return;}if(!await flushSave())return;
    if(mode()==='rewrite'&&!$('#rewriteOriginal').value.trim())loadRewriteLine();
    const song=structuredClone(getSong()),context=rewriteContext?{...rewriteContext}:null,task=mode();
    const body={songId:song.id,revision:song.revision,task,instruction:$('#assistantInstruction').value,count:Number($('#creativeCount').value)};
    if(task==='rewrite')Object.assign(body,{original:$('#rewriteOriginal').value,mode:$('#rewriteMode').value,tailCharacters:Number($('#rewriteTail').value),fixedEnding:$('#fixedEnding').value,locks:locks.map(({start,end})=>({start,end})),rhymeTarget:$('#rewriteRhyme').value.trim(),rhymeCount:Number($('#rewriteRhymeCount').value)});
    if(task==='imagery')body.seeds=$('#imagerySeeds').value.trim();
    const active=new AbortController();controller=active;$('#generateLocal span').textContent='正在生成 · 点击取消';$('#generationError').hidden=true;
    try{const result=await api('/creative',{method:'POST',body,signal:active.signal});renderCreative(result,song,context,body);}
    catch(error){if(error.name==='AbortError')toast('已取消，原稿已保留。');else{$('#generationError').textContent=error.message;$('#generationError').hidden=false;}}
    finally{if(controller===active){controller=null;updateMode();}}
  }
  function providerLabel(provider){return provider?`${provider.model} · 输入 ${provider.inputTokens??'—'} / 输出 ${provider.outputTokens??'—'} tokens`:'';}
  function candidateCard(item,song,context,original) {
    const card=node('article','direction-card');card.append(node('h3','',item.direction||'另一种写法'),node('p','direction-text',item.text),node('p','small-text',item.explanation||''));
    if(item.constraintsVerified)card.append(node('p','verified-note',item.rhyme?'锁定条件与韵脚已核对':'锁定条件已核对'));
    const actions=node('div','button-row');actions.append(button('保存备选',()=>saveSnippet(item.text,'alternative',original,song.id)),button('追加到歌词',()=>insertText(item.text)));
    if(context)actions.append(button('采用并替换原片段',()=>{insertText(item.text,context);if($('#compareDialog').open)$('#compareDialog').close();},'secondary-button'));card.append(actions);return card;
  }
  function renderCreative(result,song,context,body) {
    const root=$('#creativeResults');root.replaceChildren(node('p','creative-summary',result.summary),node('p','small-text',providerLabel(result.provider)));
    if(result.generationNote)root.append(node('p','small-text',result.generationNote));
    if(result.task==='rewrite') {
      const compare=()=>{const area=$('#compareBody');area.replaceChildren();$('#compareTitle').textContent='保留意思，比较几个方向';const original=node('div','original-comparison');original.append(node('strong','','原句'),node('p','',body.original),node('p','small-text','意思与自然度请对照判断；采用后可撤回。'));area.append(original);const grid=node('div','comparison-grid');for(const item of result.suggestions)grid.append(candidateCard(item,song,context,body.original));area.append(grid);$('#compareDialog').showModal();};
      root.append(button('并排比较这些写法',compare,'secondary-button'));
      if(!result.suggestions.length)root.append(node('p','inline-error','没有候选通过硬性条件校验。可以减少锁定范围或暂时移除目标韵脚，再试一次。'));
      else if(result.suggestions.length<2)root.append(node('p','small-text','本次只有一个候选通过全部条件。可再次生成，或自行调整锁定范围后重试。'));
      for(const item of result.suggestions)root.append(candidateCard(item,song,context,body.original));
      if(result.rejected.length){const details=node('details','rejected-candidates');details.append(node('summary','',`${result.rejected.length} 个候选未通过校验`));for(const item of result.rejected)details.append(node('p','small-text',`${item.text}：${item.reason}`));root.append(details);}
    } else if(result.task==='imagery') {
      for(const item of result.cards){const card=node('article','direction-card');card.append(node('span','rhyme-badge',labelKind[item.kind]),node('h3','',item.title),node('p','direction-text',item.text),node('p','small-text',item.explanation));const actions=node('div','button-row');actions.append(button('保存灵感',()=>saveSnippet(item.text,'idea',body.seeds,song.id)),button('放入便签',()=>{host.appendNote(item.text);toast('已放入灵感便签');}),button('追加到歌词',()=>insertText(item.text)));card.append(actions);root.append(card);}
    } else {
      if(!result.warnings.length)root.append(node('p','small-text','AI 没有给出具体问题；仍可自行核对表达。'));
      for(const warning of result.warnings){const card=node('article','direction-card');card.append(node('h3','',`第 ${warning.line} 行 · AI 建议`),node('p','',warning.message),node('p','small-text',warning.suggestion));root.append(card);}
    }
  }


  return {
    handlesGeneration:()=>mode()!=='free'||!!controller,generate,
    rhymeOptions:()=>({filters:{theme:$('#semanticTheme').value,emotion:$('#semanticEmotion').value,partOfSpeech:$('#semanticPart').value,register:$('#semanticRegister').value,sentenceEnd:$('#semanticEnd').checked,excludeProperNames:$('#semanticProperNames').checked},context:getContent().slice(-1200)}),
    searchPath:base=>$('#semanticEnabled').checked?(base==='/rhymes/cross'?'/rhymes/cross-semantic':'/rhymes/semantic'):base,
    showSemantic(result){const box=$('#semanticInfo');box.replaceChildren();box.hidden=!result.semanticSummary;if(result.semanticSummary){box.append(node('p','',result.semanticSummary),node('p','small-text',providerLabel(result.provider)));if(result.rejected?.length){const details=node('details');details.append(node('summary','',`查看 ${result.rejected.length} 个未通过的候选`));for(const item of result.rejected){details.append(node('p','small-text',`${item.text}：${item.reason}`));if(item.reason.includes('读音无法核实'))details.append(button('校正这个词的读音',()=>{openPanel('library');$('#personalWord').value=item.text;$('#personalLanguage').value=item.language||result.language;$('#personalReading').value='';$('#personalWord').closest('details').open=true;}));}box.append(details);}}},
    decorate(card,result,data){if(result.semantic){const explanation=node('p','semantic-explanation',result.semantic.explanation);explanation.append(node('small','',(result.semantic.kind==='phrase'?'自然短语':'词语')+' · AI 判断语义 · 词典核对声音'));card.append(explanation);const tags=[{restrained:'克制',sad:'伤感',warm:'温柔',angry:'愤怒',hopeful:'希望'}[result.semantic.emotion],{noun:'名词',verb:'动词',adjective:'形容词',phrase:'短语'}[result.semantic.partOfSpeech],{spoken:'口语',neutral:'自然中性',poetic:'偏诗意'}[result.semantic.register]].filter(Boolean);if(tags.length)card.append(node('p','candidate-meta','语义标签（AI）：'+tags.join(' · ')));if(data?.target.units)card.append(node('p','candidate-meta',`发音长度：${result.unitCount}，目标 ${data.target.units.length}；需结合节奏判断。`));}},
    songOpened(){controller?.abort();$('#creativeResults').replaceChildren();rewriteContext=null;locks=[];$('#rewriteOriginal').value='';renderLocks();}
  };
}
