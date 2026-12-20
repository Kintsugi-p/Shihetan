import {action,dialogFrame,element} from './ui.mjs';

const $=selector=>document.querySelector(selector);

export function mountCompactRhymeUi({triggerSearch,onCancel}){
  const panel=$('#rhymePanel');
  const form=$('#rhymeForm');
  if(!panel||!form)return null;

  panel.classList.add('lite-rhyme-panel');
  panel.querySelector('.panel-heading')?.remove();

  const query=$('#query');
  query.rows=1;
  query.setAttribute('enterkeyhint','search');
  query.classList.add('compact-search-input');

  const clearBtn=action('×',()=>{
    query.value='';
    clearBtn.hidden=true;
    query.dispatchEvent(new Event('input',{bubbles:true}));
    query.focus();
  },'compact-clear-btn');
  clearBtn.setAttribute('aria-label','清空');
  clearBtn.hidden=!query.value;

  const langSwitch=form.querySelector('.language-switch');
  langSwitch.classList.add('compact-lang-switch');
  for(const btn of langSwitch.querySelectorAll('[data-language]')){
    const map={zh:'中',en:'En',ja:'日'};
    if(map[btn.dataset.language])btn.textContent=map[btn.dataset.language];
  }

  const searchRow=element('div','compact-search-row');
  searchRow.append(query,clearBtn,langSwitch);

  const countSelect=$('#rhymeCount');
  countSelect.classList.add('filter-pill-select');
  countSelect.setAttribute('aria-label','匹配长度');
  const shortCounts={'1':'单押','2':'双押','3':'三押','4':'4 押','5':'5 押','6':'6 押'};
  for(const opt of countSelect.options){
    if(shortCounts[opt.value])opt.textContent=shortCounts[opt.value];
  }

  const lengthSelect=$('#wordLength');
  lengthSelect.classList.add('filter-pill-select');
  lengthSelect.setAttribute('aria-label','候选字数');
  if(lengthSelect.options[0])lengthSelect.options[0].textContent='字数';
  for(let i=1;i<lengthSelect.options.length;i++){
    if(!lengthSelect.options[i].textContent.endsWith('字'))lengthSelect.options[i].textContent+=' 字';
  }

  const vocabSelect=$('#rhymeVocabulary');
  if(vocabSelect){
    vocabSelect.classList.add('filter-pill-select');
    vocabSelect.setAttribute('aria-label','中文词库范围');
    const shortLabels={all:'全库',general:'白话',classical:'古诗文'};
    for(const opt of vocabSelect.options){
      if(shortLabels[opt.value])opt.textContent=shortLabels[opt.value];
    }
  }

  const posSelect=$('#rhymePos');
  if(posSelect){
    posSelect.classList.add('filter-pill-select');
    posSelect.setAttribute('aria-label','词性筛选');
    const posLabels={'':'词性',n:'名词',v:'动词',a:'形容词',l:'短语'};
    for(const opt of posSelect.options){
      if(posLabels[opt.value])opt.textContent=posLabels[opt.value];
    }
  }

  const loosenessSwitch=form.querySelector('.looseness-switch');
  const loosenessSelect=element('select','filter-pill-select');
  loosenessSelect.setAttribute('aria-label','押韵宽松度');
  for(const [val,label] of [['strict','严谨'],['natural','自然'],['wide','探索']]){
    const opt=element('option','',label);opt.value=val;loosenessSelect.append(opt);
  }
  loosenessSelect.value='natural';
  loosenessSelect.addEventListener('change',()=>{
    const btn=loosenessSwitch?.querySelector(`[data-looseness="${loosenessSelect.value}"]`);
    btn?.click();
    if(query.value.trim())triggerSearch();
  });

  const advancedBtn=action('高级 ⚙',openAdvanced,'filter-pill compact-adv-btn');
  const pillRow=element('div','compact-pill-row');
  pillRow.append(countSelect,lengthSelect);
  if(vocabSelect)pillRow.append(vocabSelect);
  if(posSelect)pillRow.append(posSelect);
  pillRow.append(loosenessSelect,advancedBtn);

  // Move advanced options into a clean dialog while keeping all original IDs alive.
  const advDialog=element('dialog','rhyme-advanced-dialog');
  advDialog.id='rhymeAdvancedDialog';
  const advHeader=element('div','dialog-header');
  advHeader.append(element('h2','','高级寻韵选项'),action('×',()=>advDialog.close(),'icon-button'));
  const advBody=element('div','dialog-body');
  const pronunciation=$('#pronunciationDetails');
  if(pronunciation){
    pronunciation.open=true;
    advBody.append(pronunciation);
  }
  const extraDetails=[...form.querySelectorAll(':scope > details')];
  for(const det of extraDetails)advBody.append(det);
  const advApply=action('应用并寻韵',()=>{
    advDialog.close();
    updateAdvancedState();
    if(query.value.trim())triggerSearch();
  },'primary-button');
  advBody.append(advApply);
  advDialog.append(advHeader,advBody);
  document.body.append(advDialog);

  // Keep legacy hidden controls alive so existing bindings do not break.
  const hiddenBin=element('div','compact-hidden-controls');
  hiddenBin.hidden=true;
  const searchBtn=$('#searchButton');
  const useSel=$('#useSelection');
  const loosenessHint=$('#loosenessHint');
  const vocabLabel=vocabSelect?.closest('label');
  const posLabel=posSelect?.closest('label');
  for(const node of [...form.children]){
    if(node!==searchRow&&node!==pillRow)hiddenBin.append(node);
  }
  if(loosenessSwitch)hiddenBin.append(loosenessSwitch);
  if(vocabLabel&&vocabLabel!==vocabSelect)hiddenBin.append(vocabLabel);
  if(posLabel&&posLabel!==posSelect)hiddenBin.append(posLabel);
  if(useSel&&!hiddenBin.contains(useSel))hiddenBin.append(useSel);
  if(loosenessHint&&!hiddenBin.contains(loosenessHint))hiddenBin.append(loosenessHint);
  if(searchBtn&&!hiddenBin.contains(searchBtn))hiddenBin.append(searchBtn);

  form.classList.add('compact-tool-head');
  form.replaceChildren(searchRow,pillRow,hiddenBin);

  // Re-attach long-text segment selector right inside compact head if mounted by query-input.mjs.
  const segWrap=hiddenBin.querySelector('.query-segment');
  if(segWrap)searchRow.after(segWrap);

  const busyBar=element('div','compact-busy-bar');
  busyBar.hidden=true;
  busyBar.append(element('span','','正在寻韵…'),action('取消',()=>onCancel?.(),'text-button'));
  form.after(busyBar);

  function openAdvanced(){
    advDialog.showModal();
  }

  function syncModePills(){
    const lang=langSwitch.querySelector('[aria-pressed="true"]')?.dataset.language||'zh';
    const crossOn=!!$('#crossEnabled')?.checked;
    const isMandarin=lang==='zh'&&!crossOn;
    if(vocabSelect)vocabSelect.hidden=!isMandarin;
    if(posSelect)posSelect.hidden=!isMandarin;
    loosenessSelect.hidden=isMandarin;
    const activeLoose=loosenessSwitch?.querySelector('[aria-pressed="true"]')?.dataset.looseness;
    if(activeLoose)loosenessSelect.value=activeLoose;
    updateAdvancedState();
  }

  function updateAdvancedState(){
    const active=!!(
      $('#reading')?.value.trim()||
      $('#matchTones')?.checked||
      $('#crossEnabled')?.checked||
      $('#rhymePatternMode')?.value==='focus'||
      ($('#personalRanking')&&!$('#personalRanking').checked)
    );
    advancedBtn.classList.toggle('has-active',active);
    advancedBtn.setAttribute('aria-pressed',active);
  }

  // Auto-search with debounce (skip while IME composing) and immediate search on Enter / pill change.
  let timer=null,composing=false;
  query.addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);});
  query.addEventListener('compositionend',()=>{
    composing=false;
    clearBtn.hidden=!query.value;
    schedule();
  });
  function schedule(){
    clearTimeout(timer);
    if(!query.value.trim())return;
    timer=setTimeout(()=>triggerSearch(),340);
  }
  query.addEventListener('input',event=>{
    clearBtn.hidden=!query.value;
    if(event.isTrusted&&!composing)schedule();
  });
  query.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing&&!composing){
      event.preventDefault();
      clearTimeout(timer);
      if(query.value.trim())triggerSearch();
    }
  });

  for(const control of [countSelect,lengthSelect,vocabSelect,posSelect].filter(Boolean)){
    control.addEventListener('change',()=>{
      if(query.value.trim())triggerSearch();
    });
  }
  for(const btn of langSwitch.querySelectorAll('[data-language]')){
    btn.addEventListener('click',()=>{
      setTimeout(()=>{
        syncModePills();
        if(query.value.trim())triggerSearch();
      },0);
    });
  }
  advDialog.addEventListener('change',updateAdvancedState);
  advDialog.addEventListener('input',updateAdvancedState);
  advDialog.addEventListener('close',syncModePills);

  // Sync busy indicator with legacy #searchButton class changes.
  if(searchBtn){
    const obs=new MutationObserver(()=>{
      busyBar.hidden=!searchBtn.classList.contains('busy');
    });
    obs.observe(searchBtn,{attributes:true,attributeFilter:['class']});
  }

  syncModePills();
  return {
    syncModePills,
    updateAdvancedState,
    syncClearButton(){clearBtn.hidden=!query.value;}
  };
}
