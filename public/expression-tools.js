import {LITE} from './edition.js';

const $=selector=>document.querySelector(selector);
const names={shijing:'诗经',chuci:'楚辞',tang:'唐诗',song:'宋诗',ci:'宋词'};
const node=(tag,className='',text)=>{const value=document.createElement(tag);value.className=className;if(text!==undefined)value.textContent=text;return value;};
const button=(text,action,className='text-button')=>{const value=node('button',className,text);value.type='button';value.addEventListener('click',action);return value;};

function splitPoemClauses(paragraph){
  const parts=String(paragraph||'').split(/(?<=[，。？！；、])/u).map(s=>s.trim()).filter(Boolean);
  return parts.length?parts:[paragraph];
}

export function mountExpressionTools(host,{openPanel}){
  const {api,toast,insertText,getSelection,getContent,getSong}=host;
  let context=null,result=null,shown=20,controller=null,sequence=0,statusLoaded=false,debounceTimer=null;
  const tab=button(LITE?'炼字':'换个表达',()=>{openPanel('expression');loadStatus();},'');
  tab.id='expressionTab';tab.setAttribute('role','tab');tab.setAttribute('aria-selected','false');tab.setAttribute('aria-controls','expressionPanel');
  $('.panel-tabs').append(tab);
  const panel=node('section');panel.id='expressionPanel';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);panel.hidden=true;

  if(LITE){
    panel.classList.add('lite-expression-panel');
    panel.innerHTML=`<form id="expressionForm" class="compact-tool-head">
      <div class="compact-search-row">
        <div class="compact-segment expr-mode-switch" role="group" aria-label="炼字模式">
          <button type="button" data-expr-mode="words" aria-pressed="true">近义</button>
          <button type="button" data-expr-mode="poems" aria-pressed="false">古诗</button>
        </div>
        <input id="expressionQuery" class="compact-search-input" placeholder="词语或意思，如：思念、芳草" maxlength="80" autocomplete="off" enterkeyhint="search">
        <button type="button" id="expressionClear" class="compact-clear-btn" aria-label="清空" hidden>×</button>
      </div>
      <div id="expressionWordPills" class="compact-pill-row">
        <button type="button" id="expressionStylePill" class="filter-pill" aria-pressed="false">仅古诗用例</button>
        <select id="expressionLength" class="filter-pill-select" aria-label="候选字数"><option value="">字数 不限</option>${Array.from({length:8},(_,i)=>`<option value="${i+1}">${i+1} 字</option>`).join('')}</select>
        <button type="button" id="expressionRhymePill" class="filter-pill" aria-pressed="false">同韵联动</button>
        <button type="button" id="expressionFragPill" class="filter-pill" aria-pressed="false">含待核片段</button>
      </div>
      <div id="expressionPoemPills" class="compact-pill-row" hidden>
        <button type="button" class="filter-pill" data-collection="" aria-pressed="true">全部</button>
        ${Object.entries(names).map(([id,name])=>`<button type="button" class="filter-pill" data-collection="${id}" aria-pressed="false">${name}</button>`).join('')}
      </div>
      <div id="expressionSenseChips" class="compact-pill-row sense-chips" hidden></div>
      <div hidden>
        <select id="expressionMode"><option value="words">字词</option><option value="poems">古诗文</option></select>
        <select id="expressionStyle"><option value="all">全部</option><option value="classical">古诗文</option></select>
        <select id="expressionSense"><option value="">全部</option></select>
        <select id="expressionCollection"><option value="">全部</option>${Object.entries(names).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select>
        <input id="expressionRhyme" type="checkbox">
        <input id="expressionFragments" type="checkbox">
        <button type="button" id="expressionUseSelection">读取选中</button>
        <button id="expressionSearch" type="submit">查找</button>
        <p id="expressionContext"></p>
        <p id="expressionStatus">诗经 · 楚辞 · 唐诗 · 宋诗 · 宋词</p>
      </div>
    </form>
    <p id="expressionMessage" class="compact-status-line" role="status"></p>
    <div id="expressionResults" class="compact-results-grid" aria-live="polite"></div>`;
  }else{
    panel.innerHTML=`<div class="panel-heading"><h1>换个表达</h1><p>从意思找字词，从古诗文找来处。</p></div><p id="expressionStatus" class="small-text" role="status">诗经 · 楚辞 · 唐诗 · 宋诗 · 宋词</p><form id="expressionForm"><div class="paired-fields"><label>查找内容<select id="expressionMode"><option value="words">字词与近义表达</option><option value="poems">古诗文原文</option></select></label><label id="expressionStyleLabel">表达范围<select id="expressionStyle"><option value="all">全部表达</option><option value="classical">古诗文有用例</option></select></label></div><div class="field-label"><label for="expressionQuery">词语或意思关键词</label><button type="button" id="expressionUseSelection" class="text-button">读取选中文字 ↗</button></div><input id="expressionQuery" class="query-input" placeholder="如：思念、归来、芳草" maxlength="80" autocomplete="off"><div id="expressionWordOptions"><label id="expressionSenseLabel" class="standalone-label" hidden>原词义项<select id="expressionSense"><option value="">全部词义线索 · 需核对</option></select></label><div class="paired-fields"><label>候选字数<select id="expressionLength"><option value="">不限</option>${Array.from({length:8},(_,i)=>`<option value="${i+1}">${i+1} 字</option>`).join('')}</select></label><label class="checkbox-label"><input id="expressionRhyme" type="checkbox">沿用查韵条件</label></div><details class="tool-details"><summary>更多表达来源</summary><label class="checkbox-label"><input id="expressionFragments" type="checkbox">包含待核定的原文片段</label><p class="small-text">重复出现的片段附原文依据，需结合上下文判断是否能独立使用。</p></details></div><label id="expressionCollectionLabel" class="standalone-label" hidden>文集<select id="expressionCollection"><option value="">全部文集</option>${Object.entries(names).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><p id="expressionContext" class="small-text"></p><button id="expressionSearch" type="submit" class="primary-button">查找表达</button></form><p id="expressionMessage" class="small-text" role="status"></p><div id="expressionResults" aria-live="polite"></div>`;
  }
  $('.tools-panel').append(panel);

  const dialog=node('dialog','expression-dialog');dialog.id='expressionEntryDialog';dialog.innerHTML='<div class="dialog-header"><h2 id="expressionEntryTitle">释义与出处</h2><button class="icon-button" aria-label="关闭释义与出处">×</button></div><div id="expressionEntryBody" class="dialog-body"></div>';document.body.append(dialog);dialog.querySelector('button').addEventListener('click',()=>dialog.close());
  const poemDialog=node('dialog','expression-dialog');poemDialog.id='expressionPoemDialog';poemDialog.innerHTML='<div class="dialog-header"><h2 id="expressionPoemTitle">原文</h2><button class="icon-button" aria-label="关闭古诗文原文">×</button></div><div id="expressionPoemBody" class="dialog-body"></div>';document.body.append(poemDialog);poemDialog.querySelector('button').addEventListener('click',()=>poemDialog.close());

  let poemText=null,poemSelection='',currentPoemMeta='',preferOriginalScript=false;
  let poemFooter=null,poemFooterPreview=null,poemSearch=null,poemStash=null,poemToggle=null;

  if(LITE){
    poemFooter=node('div','poem-reader-footer');
    poemFooter.hidden=true;
    poemFooterPreview=node('span','poem-selected-preview');
    poemSearch=button('寻韵',()=>{
      rememberPoemSelection();const chosen=poemSelection;if(!chosen){toast('先轻点一句诗或选中字词。');return;}
      if(chosen.length>100){toast('请选择不超过 100 个字符的片段。');return;}
      poemDialog.close();dialog.close();host.searchExpressionText(chosen);
    },'secondary-button');
    poemStash=button('收入拾遗',async()=>{
      rememberPoemSelection();const chosen=poemSelection;if(!chosen){toast('先轻点一句诗或选中字词。');return;}
      await host.saveSnippet?.(chosen,'idea','',host.getSong()?.id||'',currentPoemMeta);
    },'primary-button');
    const footerActions=node('div','button-row');
    footerActions.append(poemSearch,poemStash);
    poemFooter.append(poemFooterPreview,footerActions);
    poemDialog.append(poemFooter);
  }else{
    poemSearch=button('选段查韵',()=>{
      rememberPoemSelection();const chosen=poemSelection;if(!chosen){toast('先在原文中选中要查的字词。');return;}
      if(chosen.length>100){toast('请选择不超过 100 个字符的片段。');return;}
      poemDialog.close();dialog.close();host.searchExpressionText(chosen);
    });
    poemSearch.setAttribute('aria-label','查原文选段的韵');
    poemDialog.querySelector('.dialog-header').insertBefore(poemSearch,poemDialog.querySelector('.dialog-header button'));
  }

  function setPoemSelected(value){
    poemSelection=value.trim();
    if(LITE&&poemFooter){
      poemFooter.hidden=!poemSelection;
      if(poemSelection){
        const short=[...poemSelection].slice(0,14).join('')+([...poemSelection].length>14?'…':'');
        poemFooterPreview.textContent='已选 · '+short;
      }
    }else if(poemSelection){
      poemSearch.textContent='查选段：'+[...poemSelection].slice(0,5).join('')+(poemSelection.length>5?'…':'');
    }
  }
  function rememberPoemSelection(){
    const selection=window.getSelection();
    if(poemDialog.open&&poemText&&selection&&poemText.contains(selection.anchorNode)&&poemText.contains(selection.focusNode)&&selection.toString().trim()){
      poemText.querySelectorAll('.poem-clause.active').forEach(el=>el.classList.remove('active'));
      setPoemSelected(selection.toString());
    }
  }
  document.addEventListener('selectionchange',rememberPoemSelection);
  poemSearch.addEventListener('pointerdown',rememberPoemSelection);
  poemSearch.addEventListener('mousedown',event=>event.preventDefault());
  poemDialog.addEventListener('close',()=>{
    poemSelection='';poemText=null;currentPoemMeta='';
    if(LITE&&poemFooter)poemFooter.hidden=true;
    else poemSearch.textContent='选段查韵';
  });

  function invalidated(){sequence++;controller?.abort();controller=null;if($('#expressionSearch'))$('#expressionSearch').disabled=false;}
  function sourcePreview(){
    if(LITE)return;
    const valid=context&&getSong()?.id===context.songId&&getContent()===context.content;
    $('#expressionContext').textContent=valid?'已保留原选区，候选可预览并替换：'+context.text:'候选可以追加到歌词；选中原文后可局部替换。';
  }
  async function loadStatus(){
    if(statusLoaded)return;
    try{
      const status=await api('/expressions/status');
      if(status.ready){
        statusLoaded=true;
        $('#expressionStatus').textContent=`${status.counts.poems.toLocaleString()} 篇原文 · ${status.counts.dictionaryEntries.toLocaleString()} 个辞典词目 · ${status.version}`;
      }else $('#expressionStatus').textContent='表达资料尚未安装，请使用包含完整词库的更新。';
    }catch(error){$('#expressionStatus').textContent=error.message;}
  }
  function scheduleSearch(){
    clearTimeout(debounceTimer);
    if(!$('#expressionQuery').value.trim()){
      invalidated();
      $('#expressionResults').replaceChildren();
      $('#expressionMessage').textContent='';
      if(LITE)$('#expressionSenseChips').hidden=true;
      return;
    }
    debounceTimer=setTimeout(()=>search(),300);
  }
  function open(contextValue){
    context=contextValue?{...contextValue}:null;openPanel('expression');loadStatus();
    if(context){
      $('#expressionQuery').value=context.text.trim();
      if(LITE)$('#expressionClear').hidden=!$('#expressionQuery').value;
      $('#expressionSense').value='';
      $('#expressionMode').value='words';
      modeChanged();sourcePreview();search();
    }else sourcePreview();
  }
  function modeChanged(){
    invalidated();
    const words=$('#expressionMode').value==='words';
    if(LITE){
      panel.querySelectorAll('[data-expr-mode]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.exprMode===$('#expressionMode').value));
      $('#expressionWordPills').hidden=!words;
      $('#expressionPoemPills').hidden=words;
      $('#expressionSenseChips').hidden=true;
      $('#expressionQuery').placeholder=words?'词语或意思，如：思念、芳草':'古诗文关键词，如：怀人、秋兰';
      if($('#expressionQuery').value.trim())search();
      return;
    }
    $('#expressionStyleLabel').hidden=!words;$('#expressionWordOptions').hidden=!words;$('#expressionCollectionLabel').hidden=words;
    $('#expressionQuery').placeholder=words?'如：思念、归来、芳草':'原文关键词，如：怀人、秋兰';
  }

  if(LITE){
    panel.querySelectorAll('[data-expr-mode]').forEach(btn=>btn.addEventListener('click',()=>{
      $('#expressionMode').value=btn.dataset.exprMode;modeChanged();
    }));
    $('#expressionClear').addEventListener('click',()=>{
      $('#expressionQuery').value='';$('#expressionClear').hidden=true;
      $('#expressionQuery').dispatchEvent(new Event('input',{bubbles:true}));
      $('#expressionQuery').focus();
    });
    $('#expressionStylePill').addEventListener('click',()=>{
      const active=$('#expressionStyle').value==='classical';
      $('#expressionStyle').value=active?'all':'classical';
      $('#expressionStylePill').setAttribute('aria-pressed',!active);
      if($('#expressionQuery').value.trim())search();
    });
    $('#expressionRhymePill').addEventListener('click',()=>{
      const next=!$('#expressionRhyme').checked;
      $('#expressionRhyme').checked=next;
      $('#expressionRhymePill').setAttribute('aria-pressed',next);
      if($('#expressionQuery').value.trim())search();
    });
    $('#expressionFragPill').addEventListener('click',()=>{
      const next=!$('#expressionFragments').checked;
      $('#expressionFragments').checked=next;
      $('#expressionFragPill').setAttribute('aria-pressed',next);
      if($('#expressionQuery').value.trim())search();
    });
    $('#expressionLength').addEventListener('change',()=>{if($('#expressionQuery').value.trim())search();});
    panel.querySelectorAll('[data-collection]').forEach(btn=>btn.addEventListener('click',()=>{
      $('#expressionCollection').value=btn.dataset.collection;
      panel.querySelectorAll('[data-collection]').forEach(b=>b.setAttribute('aria-pressed',b===btn));
      if($('#expressionQuery').value.trim())search();
    }));
  }

  $('#expressionMode').addEventListener('change',modeChanged);
  $('#expressionUseSelection').addEventListener('click',()=>{const selected=getSelection();if(!selected?.text.trim()){toast('先在正文选中要替换的字词。');return;}open(selected);});
  $('#expressionQuery').addEventListener('input',event=>{
    invalidated();context=null;
    $('#expressionSense').replaceChildren(new Option('全部词义线索 · 需核对',''));
    if($('#expressionSenseLabel'))$('#expressionSenseLabel').hidden=true;
    if(LITE){
      $('#expressionSenseChips').hidden=true;
      $('#expressionClear').hidden=!$('#expressionQuery').value;
      if(event.isTrusted)scheduleSearch();
    }
    sourcePreview();
  });
  for(const id of ['expressionSense','expressionStyle','expressionLength','expressionRhyme','expressionFragments','expressionCollection'])$('#'+id).addEventListener('input',invalidated);
  $('#expressionForm').addEventListener('submit',event=>{event.preventDefault();clearTimeout(debounceTimer);search();});

  async function search(append=false){
    if(!append)invalidated();const query=$('#expressionQuery').value.trim();if(!query){$('#expressionQuery').focus();return;}
    if(context?.text.trim()!==query)context=null;sourcePreview();const words=$('#expressionMode').value==='words',id=++sequence,active=new AbortController();controller=active;
    $('#expressionSearch').disabled=true;$('#expressionMessage').textContent='正在查找…';
    try{
      const body={query,sense:$('#expressionSense').value,style:$('#expressionStyle').value,length:$('#expressionLength').value,includeFragments:$('#expressionFragments').checked,collection:$('#expressionCollection').value,...(!words&&append?{offset:result.nextOffset}:{})};
      if(words&&$('#expressionRhyme').checked){const sound=host.getRhymeQuery();if(sound.language!=='zh')throw new Error('同韵联动目前核对中文读音，请先在寻韵中选择中文。');body.rhyme={...sound,...host.getRhymePattern?.()};}
      const found=await api(words?'/expressions/search':'/expressions/poems',{method:'POST',body,signal:active.signal});if(id!==sequence)return;
      if(append&&!words){result={...found,results:[...result.results,...found.results]};shown=result.results.length;}else{result={...found,mode:words?'words':'poems'};shown=20;}
      result.mode=words?'words':'poems';
      if(words){
        const select=$('#expressionSense'),old=select.value;
        select.replaceChildren(new Option('全部词义线索 · 需核对',''));
        for(const meaning of found.meanings||[]){
          const brief=meaning.definition.split('。')[0];
          const option=new Option((meaning.type?meaning.type+' · ':'')+[...brief].slice(0,60).join('')+(brief.length>60?'…':''),meaning.id);
          option.title=meaning.definition;select.append(option);
        }
        select.value=[...select.options].some(option=>option.value===old)?old:'';
        if(LITE){
          const chipBar=$('#expressionSenseChips');
          chipBar.replaceChildren();
          const meanings=found.meanings||[];
          chipBar.hidden=!meanings.length;
          if(meanings.length){
            const makeChip=(label,val)=>{
              const chip=button(label,()=>{select.value=val;search();},'filter-pill sense-chip');
              chip.setAttribute('aria-pressed',select.value===val);
              chipBar.append(chip);
            };
            makeChip('全部义项','');
            for(const m of meanings){
              const short=m.definition.split(/[。；，]/)[0].trim();
              const label=(m.type?m.type+'·':'')+[...short].slice(0,10).join('')+([...short].length>10?'…':'');
              makeChip(label,m.id);
            }
          }
        }else{
          $('#expressionSenseLabel').hidden=!(found.meanings||[]).length;
        }
      }
      render(append);
      $('#expressionMessage').textContent=words?(LITE?`${found.total.toLocaleString()} 个候选`:`${found.total.toLocaleString()} 个候选 · 近义关系需结合原句核对；古诗文有用例表示字面出现。`):`已显示 ${result.results.length} 篇原文`;
    }catch(error){if(error.name!=='AbortError')$('#expressionMessage').textContent=error.message;}
    finally{if(sequence===id){controller=null;$('#expressionSearch').disabled=false;}}
  }

  function preview(text){
    const box=node('p','expression-preview');const current=context&&getSong()?.id===context.songId&&getContent()===context.content;
    if(!current){box.textContent=text;return box;}
    const before=context.content.slice(0,context.start).split('\n').at(-1),after=context.content.slice(context.end).split('\n')[0];box.append(document.createTextNode(before),node('mark','',text),document.createTextNode(after));return box;
  }

  function render(append=false){
    const root=$('#expressionResults'),existing=append?root.querySelectorAll('.expression-card').length:0,more=append?root.querySelector('.expression-more'):null;const focused=more&&document.activeElement===more;if(focused)more.blur();if(!append)root.replaceChildren();let first;
    if(LITE)root.classList.toggle('poem-mode',result.mode==='poems');
    for(const item of result.results.slice(existing,shown)){
      const card=node('article',LITE?'compact-card expression-card':'resource-card expression-card');
      if(result.mode==='poems'){
        const title=preferOriginalScript?(item.title||'未题名'):(item.simplifiedTitle||item.title||'未题名');
        const author=preferOriginalScript?(item.author||''):(item.simplifiedAuthor||item.author||'');
        const line=preferOriginalScript?item.line:(item.simplifiedLine||item.line);
        card.append(
          node('div','poem-card-head',`${names[item.collection]} · ${title}${author?' · '+author:''}`),
          node('p','expression-original',line),
          button('读原文 / 选句',()=>showPoem(item.id),'text-button')
        );
      }else if(LITE){
        const top=node('div','compact-card-top');
        top.append(node('strong','compact-card-word',item.text));
        if(item.hasCard)top.append(node('span','rhyme-badge near','用法卡'));
        else if(item.attested)top.append(node('span','rhyme-badge','古诗用例'));
        else if(item.exploration)top.append(node('span','rhyme-badge near','待核'));
        card.append(top);
        if(item.reading)card.append(node('div','compact-card-reading',item.reading));
        if(item.brief)card.append(node('p','compact-card-brief',item.brief));
        card.append(node('p','compact-card-note',item.mood?`${item.mood} · ${item.relationship}`:item.relationship));
        const source=context?{...context}:null;
        card.addEventListener('click',event=>{
          if(event.target.closest('button'))return;
          if(source&&host.previewCandidate){
            host.previewCandidate({text:item.text,context:source});
          }else showEntry(item.id);
        });
        const actions=node('div','compact-card-actions');
        actions.append(
          button('出处',()=>showEntry(item.id),'text-button'),
          button('寻韵',()=>host.searchExpressionText(item.text),'text-button'),
          button(source?'替换':'插入',()=>insertText(item.text,source),'insert-button')
        );
        card.append(actions);
      }else{
        card.append(node('h3','',item.text),node('p','candidate-reading',item.reading||'读音待核对'),node('p','small-text',item.relationship+(item.exploration?' · 待核片段':item.attested?' · 古诗文有用例':'')),preview(item.text));
        const actions=node('div','button-row');actions.append(button('释义与出处',()=>showEntry(item.id)),button('查这个词的韵',()=>host.searchExpressionText(item.text)));
        const source=context?{...context}:null;actions.append(button(source?'替换选中':'追加到歌词',()=>insertText(item.text,source),'secondary-button'));card.append(actions);
      }
      root.insertBefore(card,more);first??=card;
    }
    const hasMore=result.mode==='words'?shown<result.results.length:result.nextOffset!==null;
    if(hasMore&&!more)root.append(button(result.mode==='words'?'再看一些候选':'再看一些原文',()=>{if(result.mode==='poems')search(true);else{shown+=20;render(true);}},'show-more expression-more'));
    if(!hasMore)more?.remove();
    if(!hasMore&&result.mode==='words'&&result.total>result.results.length&&!root.querySelector('.expression-limit'))root.append(node('p','small-text expression-limit','当前展示前 120 项，可按义项或字数缩小范围。'));
    if(!result.results.length)root.append(node('p','small-text','暂未找到，可换个较短的关键词或切到古诗文检索。'));
    if(focused&&first){first.tabIndex=-1;first.focus({preventScroll:true});}
  }

  async function showEntry(id){
    $('#expressionEntryTitle').textContent='释义与出处';$('#expressionEntryBody').replaceChildren(node('p','','正在读取…'));dialog.showModal();
    try{
      const detail=await api('/expressions/entry/'+id);
      const body=$('#expressionEntryBody');
      const renderEntry=()=>{
        body.replaceChildren();
        const headText=detail.original&&detail.original!==detail.text?`${detail.text}（原字 ${detail.original}）`:detail.text;
        $('#expressionEntryTitle').textContent=headText;
        const bar=node('div','script-toggle-row');
        bar.append(node('span','small-text',detail.reading||''),button(preferOriginalScript?'切换简体显示':'查看原字形',()=>{preferOriginalScript=!preferOriginalScript;renderEntry();},'text-button'));
        body.append(bar);

        if(detail.card){
          const cardBox=node('section','classical-guide-card');
          const cTop=node('div','classical-guide-head');
          cTop.append(node('strong','','用法与典故速览'));
          if(detail.card.m)cTop.append(node('span','rhyme-badge near',detail.card.m));
          cardBox.append(cTop);
          cardBox.append(node('p','classical-guide-gloss',detail.card.g));
          if(detail.card.o)cardBox.append(node('p','classical-guide-row',`【典故来历】${detail.card.o}`));
          if(detail.card.u)cardBox.append(node('p','classical-guide-row',`【入句指南】${detail.card.u}`));
          if(detail.card.e)cardBox.append(node('p','classical-guide-example',`【化用示范】${detail.card.e}`));
          body.append(cardBox);
        }

        if(detail.collocation){
          const col=detail.collocation;
          const colBox=node('section','classical-collocation-box');
          colBox.append(node('strong','','古诗入句规律'));
          colBox.append(node('p','small-text',`句首 ${col.startPct}% · 句中 ${col.midPct}% · 句尾 ${col.endPct}%`));
          for(const [label,items] of [['常见前接',col.left],['常见后接',col.right]]){
            if(!items?.length)continue;
            const row=node('div','collocation-chips');
            row.append(node('span','small-text',label+'：'));
            for(const w of items){
              row.append(button(w,()=>{dialog.close();$('#expressionQuery').value=w;$('#expressionMode').value='words';search();},'filter-pill'));
            }
            colBox.append(row);
          }
          body.append(colBox);
        }

        if(detail.references?.length){
          body.append(node('h3','classical-subhead',preferOriginalScript?'古诗文出处（原字）':'古诗文出处（简体显示）'));
          for(const ref of detail.references){
            const block=node('div','expression-reference');
            const rTitle=preferOriginalScript?(ref.title||'未题名'):(ref.simplifiedTitle||ref.title||'未题名');
            const rAuthor=preferOriginalScript?(ref.author||''):(ref.simplifiedAuthor||ref.author||'');
            const rLine=preferOriginalScript?ref.line:(ref.simplifiedLine||ref.line);
            block.append(node('strong','',`${names[ref.collection]} · ${rTitle}${rAuthor?' · '+rAuthor:''}`));
            const text=node('p','expression-original'),chars=[...rLine];
            text.append(document.createTextNode(chars.slice(0,ref.start).join('')),node('mark','',chars.slice(ref.start,ref.end).join('')),document.createTextNode(chars.slice(ref.end).join('')));
            block.append(text,button('查看完整原文',()=>showPoem(ref.poemId)));
            body.append(block);
          }
        }

        if(detail.entry){
          const rawDetails=node('details','classical-raw-dict');
          rawDetails.open=!detail.card&&!detail.collocation;
          rawDetails.append(node('summary','','原典辞书原文（教育部《重編國語辭典修訂本》· 繁体）'));
          rawDetails.append(node('p','small-text','CC BY-ND 3.0 TW。保留原始字形、释义和音读。'));
          for(const reading of detail.entry.heteronyms||[]){
            rawDetails.append(node('h3','',reading.pinyin||reading.bopomofo||'原始音读'));
            for(const sense of reading.definitions||[]){
              const block=node('div','expression-sense');
              block.append(node('p','',(sense.type?sense.type+' · ':'')+sense.def));
              for(const quote of sense.quote||[])block.append(node('p','expression-quote',quote));
              for(const example of sense.example||[])block.append(node('p','small-text',example));
              if(sense.synonyms)block.append(node('p','small-text','原典近义：'+sense.synonyms));
              rawDetails.append(block);
            }
          }
          body.append(rawDetails);
        }else if(!detail.card){
          body.append(node('p','small-text','此表达暂无内置辞典独立义项，请结合原文使用。'));
        }
        body.append(node('p','small-text',detail.note));
        body.append(button('许可与资料来源',()=>{dialog.close();$('#dataDialog').showModal();}));
      };
      renderEntry();
    }catch(error){$('#expressionEntryBody').replaceChildren(node('p','',error.message));}
  }

  async function showPoem(id){
    poemSelection='';poemText=null;currentPoemMeta='';
    if(LITE&&poemFooter)poemFooter.hidden=true;
    else poemSearch.textContent='选段查韵';
    $('#expressionPoemTitle').textContent='古诗文原文';$('#expressionPoemBody').replaceChildren(node('p','','正在读取…'));poemDialog.showModal();
    try{
      const poem=await api('/expressions/poem/'+id),body=$('#expressionPoemBody');
      const renderPoem=()=>{
        body.replaceChildren();
        const title=preferOriginalScript?(poem.title||'原文'):(poem.simplifiedTitle||poem.title||'原文');
        const author=preferOriginalScript?(poem.author||''):(poem.simplifiedAuthor||poem.author||'');
        const paras=preferOriginalScript?(poem.paragraphs||[]):(poem.simplifiedParagraphs||poem.paragraphs||[]);
        $('#expressionPoemTitle').textContent=title;
        currentPoemMeta=[author,title].filter(Boolean).join('·');
        const metaRow=node('div','script-toggle-row');
        metaRow.append(
          node('p','small-text',[names[poem.collection],poem.chapter,poem.section,author].filter(Boolean).join(' · ')),
          button(preferOriginalScript?'切换简体':'看原字形',()=>{preferOriginalScript=!preferOriginalScript;renderPoem();},'text-button')
        );
        body.append(metaRow);
        if(LITE)body.append(node('p','small-text poem-tap-tip','轻点任意诗句可选中，用于寻韵或收入拾遗。'));
        const text=node('div','expression-fulltext');poemText=text;
        for(const line of paras){
          if(LITE){
            const p=node('p','poem-paragraph');
            for(const clause of splitPoemClauses(line)){
              const span=node('span','poem-clause',clause);
              span.addEventListener('click',()=>{
                const sel=window.getSelection();
                if(sel&&!sel.isCollapsed)return;
                const wasActive=span.classList.contains('active');
                text.querySelectorAll('.poem-clause.active').forEach(el=>el.classList.remove('active'));
                if(wasActive){setPoemSelected('');}
                else{span.classList.add('active');setPoemSelected(clause.replace(/[，。？！；、]+$/,''));}
              });
              p.append(span);
            }
            text.append(p);
          }else{
            text.append(node('p','',line));
          }
        }
        body.append(text,node('p','small-text',preferOriginalScript?'原文来源：chinese-poetry；保留上游字形与篇目归属。':'原文来源：chinese-poetry（默认已转为简体方便阅读，点上方可切回原字形）。'));
      };
      renderPoem();
    }catch(error){$('#expressionPoemBody').replaceChildren(node('p','',error.message));}
  }

  sourcePreview();
  const notices=button('古典表达资料与许可',async()=>{
    try{await loadStatus();const response=await fetch('/classical/licenses/NOTICE.txt');if(!response.ok)throw new Error('资料许可未能载入。');const text=await response.text();$('#expressionEntryTitle').textContent='古典表达资料与许可';$('#expressionEntryBody').replaceChildren(node('p','small-text',$('#expressionStatus').textContent),node('pre','expression-license',text));$('#dataDialog').close();dialog.showModal();}
    catch(error){toast(error.message);}
  },'secondary-button');$('#dataDialog .dialog-body').append(notices);
  return {panel,open,showEntry,songOpened(){invalidated();context=null;sourcePreview();}};
}
