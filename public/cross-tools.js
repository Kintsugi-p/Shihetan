const $=selector=>document.querySelector(selector);
const names={zh:'中文',en:'English',ja:'日本語'};
const node=(tag,className='',text)=>{const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=text;return element;};

export function mountCrossTools({api,toast,cancelSearch,getRhymeQuery}) {
  let confirmed=null,readingController=null;
  const language=()=>$('.language-switch [aria-pressed=true]').dataset.language;
  const panel=node('details','meaning-filters cross-tools');
  panel.innerHTML=`<summary>跨语言混写 <span>中 / 英 / 日</span></summary><div class="tool-form"><label class="checkbox-label"><input id="crossEnabled" type="checkbox">开启跨语言近似查韵</label><div id="crossOptions" hidden><p class="small-text">中文接英文韵脚、日英声音呼应。先选纯汉字段的语言，再核对混写读音。</p><fieldset class="candidate-languages"><legend>候选语言</legend>${Object.entries(names).map(([key,name])=>`<label class="checkbox-label"><input type="checkbox" data-candidate-language="${key}" checked>${name}</label>`).join('')}</fieldset><label class="checkbox-label"><input id="crossJoinJapanese" type="checkbox">允许日语母音合读候选</label><p class="small-text">合读候选会标出条件；原有音拍数保留。跨语匹配长度按尾音块计，候选长度仍按各语言原有音节或音拍计。</p><button type="button" id="checkMixedReading" class="secondary-button">核对混写读音</button><p id="mixedReadingState" class="small-text" role="status"></p><div id="mixedReadingSegments"></div></div></div>`;
  $('#rhymeForm .paired-fields').after(panel);
  const queryText=()=>getRhymeQuery?.().query||$('#query').value.trim();
  function signature(){return JSON.stringify([queryText(),language(),$('#crossJoinJapanese').checked]);}
  function clearReading(){readingController?.abort();confirmed=null;$('#mixedReadingSegments').replaceChildren();$('#mixedReadingState').textContent='';}
  function refresh(){
    const enabled=$('#crossEnabled').checked;$('#crossOptions').hidden=!enabled;
    $('#reading').disabled=enabled;$('#readingChoice').disabled=enabled;$('#matchTones').disabled=enabled;
    const count=$('#rhymeCount');for(const option of count.options){const n=Number(option.value);option.textContent=enabled?`${n} 尾音块`:language()==='zh'?`${['','单押','双押','三押'][n]||n+' 音节'}${n<=3?' · '+n+' 音节':''}`:`${n} ${language()==='ja'?'音拍':'音节'}`;}
    if($('#semanticEnabled'))$('#semanticEnabled').parentElement.lastChild.textContent=enabled?'用 AI 按意思筛选多语词典候选':'用 AI 结合意思筛选、补充短语';
    clearReading();cancelSearch();
  }
  $('#crossEnabled').addEventListener('change',refresh);$('#crossJoinJapanese').addEventListener('change',()=>{clearReading();cancelSearch();});
  panel.querySelectorAll('[data-candidate-language]').forEach(input=>input.addEventListener('change',cancelSearch));
  $('#query').addEventListener('input',clearReading);
  $('#checkMixedReading').addEventListener('click',async()=>{
    const query=queryText();if(!query){toast('先输入一个词或混写短语。');return;}
    readingController?.abort();const active=new AbortController();readingController=active;const key=signature(),button=$('#checkMixedReading');button.disabled=true;$('#mixedReadingState').textContent='正在核对分段读音…';
    try {
      const result=await api('/analyze-mixed',{method:'POST',body:{query,language:language(),joinJapanese:$('#crossJoinJapanese').checked,readingChoices:getRhymeQuery?.().readingChoices},signal:active.signal});if(key!==signature())return;
      confirmed={key,segments:result.segments.map(segment=>({...segment,reading:segment.unknown.length?'':segment.reading}))};const root=$('#mixedReadingSegments');root.replaceChildren();
      confirmed.segments.forEach((segment,index)=>{
        const row=node('div','mixed-reading-row');row.append(node('strong','',segment.text));
        const languageLabel=node('label','','语言'),select=node('select');select.setAttribute('aria-label',`片段 ${index+1} ${segment.text} 的语言`);for(const [value,name] of Object.entries(names)){const option=node('option','',name);option.value=value;select.append(option);}select.value=segment.language;languageLabel.append(select);
        const readingLabel=node('label','','读音'),input=node('input');input.setAttribute('aria-label',`片段 ${index+1} ${segment.text} 的读音`);input.value=segment.reading;input.placeholder='拼音 / CMU 音素 / 假名';input.maxLength=3000;readingLabel.append(input);
        select.addEventListener('change',()=>{segment.language=select.value;segment.reading='';input.value='';cancelSearch();});input.addEventListener('input',()=>{segment.reading=input.value;cancelSearch();});row.append(languageLabel,readingLabel,node('small','',segment.unknown.length?'未知读音，请填写或加入个人词库':segment.source+(segment.ambiguous?' · 含多读音词，请确认':'')));root.append(row);
      });
      $('#mixedReadingState').textContent=result.note+(result.unknown.length?' 未确认：'+result.unknown.join('、'):' 修改后直接查韵；留空则使用该语言词典。');
    }catch(error){if(error.name!=='AbortError')$('#mixedReadingState').textContent=error.message;}
    finally{if(readingController===active){readingController=null;button.disabled=false;}}
  });
  return {
    enabled:()=>$('#crossEnabled').checked,
    languageChanged:refresh,
    options(){if(!$('#crossEnabled').checked)return {};return {reading:'',tones:false,candidateLanguages:[...panel.querySelectorAll('[data-candidate-language]:checked')].map(input=>input.dataset.candidateLanguage),joinJapanese:$('#crossJoinJapanese').checked,...(confirmed?.key===signature()?{segments:confirmed.segments.map(({text,start,end,language,reading})=>({text,start,end,language,reading}))}:{})};},
    decorate(card,item,data){if(!data.crossLanguage)return;card.append(node('p','cross-language-label',names[item.language]+' · 跨语近似'),node('p','candidate-meta',`${item.unitCount} ${item.language==='ja'?'音拍':'音节'} → ${item.blockCount} 尾音块`));for(const condition of item.conditions||[])card.append(node('p','cross-condition',condition));}
  };
}
