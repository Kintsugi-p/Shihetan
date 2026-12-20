import {action,dialogFrame,element,selectField} from './ui.mjs';

export function mountScrapPool(panel,host) {
  let resources={words:[],snippets:[]};
  let filterKind='all',rhymeMode=false,rhymeMap=new Map(),rhymeStatus='';

  panel.classList.add('scrap-pool-panel');
  panel.innerHTML='';

  const sticky=element('div','compact-tool-head scrap-head');
  const searchRow=element('div','compact-search-row');
  const searchInput=element('input','compact-search-input');
  searchInput.id='libraryFilter';
  searchInput.type='search';
  searchInput.placeholder='搜索废句、灵感或标签';
  searchInput.setAttribute('aria-label','搜索拾遗');

  const addBtn=action('+ 记一句',()=>openAddDialog(),'secondary-button compact-mini-btn');
  const dictBtn=action('自定词',()=>openCustomWordsDialog(),'quiet-button compact-mini-btn');
  searchRow.append(searchInput,addBtn,dictBtn);

  const pills=element('div','compact-pill-row');
  const tabs=[['all','全部'],['song','本首'],['alternative','废句'],['idea','灵感']];
  const pillButtons=new Map();
  for(const [key,label] of tabs){
    const btn=action(label,()=>{
      filterKind=key;
      for(const [k,node] of pillButtons)node.setAttribute('aria-pressed',k===filterKind);
      render();
    },'filter-pill');
    btn.setAttribute('aria-pressed',key===filterKind);
    pillButtons.set(key,btn);
    pills.append(btn);
  }
  const rhymeToggle=action('按韵筛',()=>{
    rhymeMode=!rhymeMode;
    rhymeToggle.setAttribute('aria-pressed',rhymeMode);
    rhymeBar.hidden=!rhymeMode;
    if(rhymeMode){
      if(!rhymeInput.value.trim()){
        const line=host.currentLine?.()||'';
        if(line)rhymeInput.value=line;
      }
      runRhymeFilter();
    }else{
      rhymeMap.clear();
      rhymeStatus='';
      render();
    }
  },'filter-pill');
  rhymeToggle.setAttribute('aria-pressed','false');
  pills.append(rhymeToggle);

  const rhymeBar=element('div','scrap-rhyme-bar');
  rhymeBar.hidden=true;
  const rhymeInput=element('input','compact-search-input');
  rhymeInput.placeholder='输入要押韵的字或句尾';
  rhymeInput.maxLength=100;
  const pickCurrentBtn=action('取当前句',()=>{
    const line=host.currentLine?.()||'';
    if(!line){host.toast('正文还没有内容。');return;}
    rhymeInput.value=line;
    runRhymeFilter();
  },'text-button');
  const rhymeGoBtn=action('筛选',()=>runRhymeFilter(),'secondary-button compact-mini-btn');
  const rhymeHint=element('p','small-text scrap-rhyme-status');
  rhymeBar.append(rhymeInput,pickCurrentBtn,rhymeGoBtn,rhymeHint);

  sticky.append(searchRow,pills,rhymeBar);

  const list=element('div','scrap-list');
  list.id='resourceList';
  panel.append(sticky,list);

  async function runRhymeFilter(){
    const target=rhymeInput.value.trim();
    rhymeMap.clear();
    if(!target){rhymeStatus='输入目标字或句子后筛选押韵拾遗。';render();return;}
    rhymeHint.textContent='正在匹配押韵…';
    try{
      const res=await host.api('/snippets/match-rhyme',{method:'POST',body:{
        target,
        language:host.getSong()?.language||'zh',
        snippets:(resources.snippets||[]).map(s=>({id:s.id,text:s.text}))
      }});
      rhymeMap=new Map((res.matches||[]).map(m=>[m.id,m]));
      rhymeStatus=res.matches?.length?`找到 ${res.matches.length} 条押韵拾遗${res.targetGroup?'（'+res.targetGroup+'辙）':''}`:'拾遗里暂无押这一韵的句子';
      render();
    }catch(error){
      rhymeStatus=error.message;
      render();
    }
  }

  async function load(){
    try{
      resources=await host.api('/library');
      if(rhymeMode&&rhymeInput.value.trim())await runRhymeFilter();
      else render();
    }catch(error){
      host.toast(error.message);
    }
  }

  function songTitleById(id){
    if(!id)return '';
    if(host.getSong()?.id===id)return host.getSong().title||'未命名作品';
    const found=host.getSongs?.().find(s=>s.id===id);
    return found?(found.title||'未命名作品'):'';
  }

  async function copyLine(value){
    try{
      await navigator.clipboard.writeText(value);
      host.toast('已复制到剪贴板');
    }catch{
      host.toast('未能直接复制，可使用「插回正文」');
    }
  }

  function render(){
    const q=searchInput.value.trim().toLowerCase();
    const currentSongId=host.getSong()?.id||'';
    if(rhymeMode)rhymeHint.textContent=rhymeStatus;
    const filtered=(resources.snippets||[]).filter(item=>{
      if(rhymeMode&&!rhymeMap.has(item.id))return false;
      if(filterKind==='song'&&item.songId!==currentSongId)return false;
      if(filterKind==='alternative'&&item.kind!=='alternative')return false;
      if(filterKind==='idea'&&item.kind!=='idea')return false;
      if(!q)return true;
      const sourceTitle=songTitleById(item.songId);
      return [item.text,item.tags,item.notes,sourceTitle].filter(Boolean).join(' ').toLowerCase().includes(q);
    });

    list.replaceChildren();
    if(!filtered.length){
      const empty=element('div','search-empty scrap-empty');
      empty.append(
        element('h2','',rhymeMode?'没有找到押这一韵的拾遗':q?'没有找到匹配的句子':filterKind==='song'?'这首歌还没有暂存的句子':'拾遗里还是空的'),
        element('p','','写词时选中舍不得删的句子点「暂存」，或在古诗原文中点句收藏，都会留在这里。')
      );
      list.append(empty);
      return;
    }

    for(const item of filtered){
      const card=element('article','scrap-card');
      const meta=element('div','scrap-card-meta');
      meta.append(element('span','rhyme-badge'+(item.kind==='idea'?' near':''),item.kind==='alternative'?'废句':'灵感'));
      const rhymeInfo=rhymeMode?rhymeMap.get(item.id):null;
      if(rhymeInfo)meta.append(element('span','rhyme-badge'+(rhymeInfo.rhymeKind==='cross'?' near':''),rhymeInfo.relation+(rhymeInfo.tailText?' · '+rhymeInfo.tailText:'')));
      const sourceTitle=songTitleById(item.songId);
      if(sourceTitle)meta.append(element('span','scrap-source',sourceTitle));
      if(item.tags)meta.append(element('span','scrap-tags',item.tags));
      card.append(meta,element('p','scrap-text',item.text));

      const actions=element('div','scrap-card-actions');
      actions.append(action('插回正文',()=>{
        if(host.insertText(item.text)){
          host.returnToWrite?.();
        }
      },'secondary-button compact-card-btn'));
      if(item.kind==='alternative'&&item.songId===currentSongId&&item.sourceText){
        const content=host.getContent(),start=content.indexOf(item.sourceText);
        if(start>=0&&content.indexOf(item.sourceText,start+1)<0){
          actions.append(action('替换原句',()=>{
            if(host.insertText(item.text,{songId:item.songId,start,end:start+item.sourceText.length,text:item.sourceText,content})){
              host.returnToWrite?.();
            }
          },'text-button'));
        }
      }
      actions.append(
        action('复制',()=>copyLine(item.text),'text-button'),
        action('移除',async()=>{
          try{
            await host.api('/library/snippets/'+item.id,{method:'DELETE',body:{}});
            await load();
            host.toast('已从拾遗移除');
          }catch(error){host.toast(error.message);}
        },'text-button work-delete')
      );
      card.append(actions);
      list.append(card);
    }
  }

  function openAddDialog(initialText='',initialKind='alternative',sourceContext=null){
    const {dialog,body}=dialogFrame(sourceContext?'暂存到拾遗':'记一句到拾遗','scrap-dialog');
    const kindRow=element('div','compact-segment');
    let kind=initialKind;
    const altBtn=action('废句 / 备选',()=>{kind='alternative';syncKind();},'');
    const ideaBtn=action('灵感 / 意象',()=>{kind='idea';syncKind();},'');
    const syncKind=()=>{
      altBtn.setAttribute('aria-pressed',kind==='alternative');
      ideaBtn.setAttribute('aria-pressed',kind==='idea');
    };
    kindRow.append(altBtn,ideaBtn);
    syncKind();

    const textArea=element('textarea','scrap-input');
    textArea.rows=3;
    textArea.placeholder='写下舍不得删的句子、意象或半句残稿…';
    textArea.value=initialText;

    const tagsInput=element('input','query-input');
    tagsInput.placeholder='标签（可选，如：副歌、雨夜、过渡）';
    tagsInput.maxLength=300;

    const hint=element('p','field-error');
    hint.setAttribute('role','status');

    async function commit(removeFromOriginal=false){
      const value=textArea.value.trim();
      if(!value){hint.textContent='先写下要保存的句子。';textArea.focus();return;}
      try{
        await host.api('/library/snippets',{method:'POST',body:{
          text:value,
          kind,
          sourceText:sourceContext?sourceContext.text:'',
          songId:host.getSong()?.id||'',
          tags:tagsInput.value.trim()
        }});
        if(removeFromOriginal&&sourceContext&&host.removeSelection){
          host.removeSelection(sourceContext);
        }
        dialog.close();
        await load();
        host.toast(removeFromOriginal?'已移出原稿并存入拾遗（可撤回）':'已存入拾遗');
      }catch(error){
        hint.textContent=error.message;
      }
    }

    const buttons=element('div','button-row scrap-dialog-actions');
    if(sourceContext){
      buttons.append(
        action('移出原稿并暂存',()=>commit(true),'primary-button'),
        action('保留原稿仅存副本',()=>commit(false),'secondary-button')
      );
    }else{
      buttons.append(action('存入拾遗',()=>commit(false),'primary-button'));
    }

    body.append(kindRow,textArea,tagsInput,hint,buttons);
    dialog.showModal();
    if(!initialText)textArea.focus();
  }

  function openCustomWordsDialog(){
    const {dialog,body}=dialogFrame('自定义词库','custom-words-dialog');
    const intro=element('p','small-text','添加人名、俚语或自造词后，会直接参与「寻韵」匹配。');
    const wordInput=element('input','query-input');
    wordInput.placeholder='词或短语（如：雾岸）';wordInput.maxLength=100;
    const lang=selectField('语言',[['zh','中文'],['en','English'],['ja','日本語']],host.getSong()?.language||'zh');
    const readingInput=element('input','query-input');
    readingInput.placeholder='读音（如 wu4 an4 / N AY1 T / みらい）';readingInput.maxLength=300;
    const meaningInput=element('input','query-input');
    meaningInput.placeholder='释义或备注（可选）';meaningInput.maxLength=2000;
    const hint=element('p','field-error');hint.setAttribute('role','status');
    const wordsList=element('div','custom-words-list');

    function renderWords(){
      wordsList.replaceChildren();
      const words=resources.words||[];
      if(!words.length){
        wordsList.append(element('p','small-text','还没有自定义词条。'));
        return;
      }
      for(const item of words){
        const row=element('div','custom-word-row');
        const info=element('div');
        info.append(element('strong','',item.text),element('span','candidate-reading',' '+item.reading));
        if(item.meaning)info.append(element('p','small-text',item.meaning));
        row.append(info,action('删除',async()=>{
          try{
            await host.api('/library/words/'+item.id,{method:'DELETE',body:{}});
            await load();renderWords();host.toast('已删除自定义词条');
          }catch(error){hint.textContent=error.message;}
        },'text-button work-delete'));
        wordsList.append(row);
      }
    }

    const saveBtn=action('加入自定义词库',async()=>{
      hint.textContent='';
      try{
        await host.api('/library/words',{method:'POST',body:{
          text:wordInput.value.trim(),
          language:lang.input.value,
          reading:readingInput.value.trim(),
          meaning:meaningInput.value.trim(),
          tags:''
        }});
        wordInput.value='';readingInput.value='';meaningInput.value='';
        await load();renderWords();host.toast('已加入自定义词库，可立即寻韵');
      }catch(error){hint.textContent=error.message;}
    },'primary-button');

    body.append(intro,wordInput,lang.label,readingInput,meaningInput,hint,saveBtn,element('hr'),wordsList);
    renderWords();
    dialog.showModal();
  }

  searchInput.addEventListener('input',render);

  return {
    load,
    render,
    openAddDialog,
    openStashSelection(source){openAddDialog(source.text,'alternative',source);},
    async quickSave(text,kind='idea',tags='',sourceText=''){
      await host.api('/library/snippets',{method:'POST',body:{
        text,kind,sourceText,songId:host.getSong()?.id||'',tags
      }});
      await load();
    }
  };
}
