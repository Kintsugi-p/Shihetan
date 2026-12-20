import {AI_ENABLED,LITE,REMOTE_API} from './edition.js';
import {platformApi,saveDocument} from './runtime.js';
import {mountStudioTools} from '/studio-tools.js';
const liteSongData=LITE?await import('../lite/web/song-data.mjs'):null;
const liteQueryTools=LITE?await import('../lite/web/query-input.mjs'):null;
const litePictures=LITE?await import('../lite/web/pictures.mjs'):null;
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const state = {songs:[],song:null,favorites:[],feedback:[],language:'zh',looseness:'natural',dirty:0,saved:0,savePromise:null,selection:null,resultContext:null,results:null,shown:20,history:[],redo:[],lastHistory:0,requestSeq:0,searchController:null,pendingDraft:null,requests:[],dataDirectory:'',dictionaries:[]};
let saveTimer,toastTimer,dictionaryTimer;
let generationController=null;
let studio;
let queryInput,queryOrigin,queryChoices=new Map(),verseConstraint=null,verseOrigin=null,editorEdit,imeDraft,activeRhymeRequest,loadingPage=false;
let liteWriterMounted=false;
let liteTextView;
let litePreviewCandidate=null;
let liteReturnToWrite=null;
function el(tag,className,content) {const node=document.createElement(tag);if(className)node.className=className;if(content!==undefined)node.textContent=content;return node;}
function button(label,className,action) {const node=el('button',className,label);node.type='button';node.addEventListener('click',action);return node;}
function toast(message,offer) {
  const notice=$('#toast');notice.textContent=message;
  if(offer)notice.append(button(offer.label,'toast-action',offer.run));
  notice.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>notice.hidden=true,offer?7500:4500);
}
function status(message,error=false) {$('#saveStatus').textContent=message;$('#saveStatus').classList.toggle('error',error);}
const api=platformApi;
function date(value) {return new Date(value).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});}
function draftKey(id) {return 'yuyun-draft-'+id;}
function rememberDraft() {if(!state.song)return;try{localStorage.setItem(draftKey(state.song.id),JSON.stringify({title:$('#songTitle').value,content:$('#lyrics').value,notes:$('#notes').value,language:state.song.language,style:state.song.style,...(LITE?{lite:state.song.lite}:{}),revision:state.song.revision,updatedAt:Date.now()}));}catch{status('本机草稿缓存不可用',true);}}
function dirty() {if(!state.song)return;state.dirty++;status('未保存');rememberDraft();clearTimeout(saveTimer);saveTimer=setTimeout(flushSave,650);updateStats();studio?.changed();}
async function flushSave() {
  clearTimeout(saveTimer);if(!state.song)return true;if(state.savePromise)return state.savePromise;
  if(LITE&&(imeDraft||liteTextView?.composing()))return false;
  state.savePromise=(async()=>{
    while(state.saved<state.dirty) {
      const version=state.dirty;const song=state.song;
      const payload={revision:song.revision,title:$('#songTitle').value,content:$('#lyrics').value,notes:$('#notes').value,language:song.language,style:song.style,...(LITE?{lite:song.lite??null}:{})};
      status('正在保存…');
      try {
        const saved=await api('/songs/'+song.id,{method:'PUT',body:payload});
        const ongoing={language:state.song.language,style:state.song.style,...(LITE?{lite:state.song.lite}:{})};
        state.song={...saved,...(state.dirty>version?ongoing:{})};state.saved=version;
        const i=state.songs.findIndex(x=>x.id===song.id);
        if(i>=0)state.songs[i]=LITE?saved:{...saved,preview:saved.content.slice(0,60)};
        renderSongs();
        if(state.saved===state.dirty){localStorage.removeItem(draftKey(song.id));status('已保存到本机');}else rememberDraft();
      }catch(error){status('保存失败 · 草稿已保留',true);toast(error.message);return false;}
    }
    return true;
  })();
  try{return await state.savePromise;}finally{state.savePromise=null;}
}
function renderSongs() {
  $('#songCount').textContent=state.songs.length;
  const filter=$('#songFilter').value.trim().toLowerCase();const list=$('#songList');list.replaceChildren();
  for(const song of [...state.songs].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).filter(x=>x.title.toLowerCase().includes(filter))) {
    const title=song.title||'未命名作品';
    const item=button('',`song-item${state.song?.id===song.id?' active':''}`,async()=>{
      if(await openSong(song.id)&&LITE)list.dispatchEvent(new Event('shihetan-enter-work'));
    });
    item.setAttribute('aria-label','打开作品 '+title);
    item.append(el('strong','',title));
    if(!LITE){
      item.append(el('small','',date(song.updatedAt)+' · '+({zh:'中文',en:'English',ja:'日本語'}[song.language])));
      list.append(item);continue;
    }
    const thumb=el('span','song-thumb');
    thumb.setAttribute('aria-hidden','true');
    thumb.dataset.initial=[...(song.title||'词').trim()][0]||'词';
    if(song.lite?.cover){const cover=el('img','song-cover');cover.alt='';cover.hidden=true;cover.dataset.picture=song.lite.cover;thumb.append(cover);}
    item.prepend(thumb);
    const more=button('⋯','work-menu-button',()=>list.dispatchEvent(new CustomEvent('shihetan-work-menu',{detail:song.id})));
    more.setAttribute('aria-label',title+'的作品菜单');
    const row=el('div','work-list-row');row.append(item,more);list.append(row);
  }
  if(LITE&&!list.childElementCount)list.append(el('p','work-list-empty',filter?'没有匹配的作品':'这里还没有作品'));
  if(LITE&&liteWriterMounted)list.dispatchEvent(new Event('shihetan-covers'));
}
async function openSong(id) {
  if(state.song?.id===id)return state.song;
  if(!await flushSave())return;
  try {const song=await api('/songs/'+id);applySong(song);localStorage.setItem('yuyun-current-song',id);return song;}
  catch(error){toast(error.message);}
}
function applySong(song) {
  state.song=song;state.dirty=0;state.saved=0;state.selection=null;state.resultContext=null;state.history=[];state.redo=[];state.lastHistory=0;state.lastContent=song.content;
  $('#songTitle').value=song.title;$('#lyrics').value=song.content;$('#notes').value=song.notes;$('#songLanguage').value=song.language;
  if(LITE){editorEdit=null;$('#lyrics').setSelectionRange(0,0);document.body.dataset.hasSong='true';}
  $$('[data-style]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.style===song.style));
  setLanguage(localStorage.getItem('yuyun-query-language')||song.language,false);renderSongs();updateStats();status('已保存到本机');
  $('#recoveryBar').hidden=true;state.pendingDraft=null;
  try{const draft=JSON.parse(localStorage.getItem(draftKey(song.id))||'null');if(draft&&(draft.content!==song.content||draft.title!==song.title||draft.notes!==song.notes||LITE&&JSON.stringify(draft.lite)!==JSON.stringify(song.lite))){state.pendingDraft=draft;$('#recoveryBar').hidden=false;}}catch{}
  if(AI_ENABLED)renderRequests();
  studio?.songOpened();
  if(LITE)dispatchLiteEdit('open');
}
function clearLiteSong() {
  state.song=null;
  state.dirty=state.saved=0;
  state.history=[];state.redo=[];state.selection=null;state.resultContext=null;state.lastContent='';
  $('#lyrics').value='';$('#songTitle').value='';$('#notes').value='';
  $('#recoveryBar').hidden=true;state.pendingDraft=null;
  document.body.dataset.hasSong='false';
  localStorage.removeItem('yuyun-current-song');
  status('');renderSongs();updateStats();dispatchLiteEdit('empty');
}
async function newSong(data={}) {
  if(!await flushSave())return;
  try {const song=await api('/songs',{method:'POST',body:data});state.songs.unshift(song);applySong(song);localStorage.setItem('yuyun-current-song',song.id);$('#songTitle').focus();$('#songTitle').select();return song;}
  catch(error){toast(error.message);}
}
function updateStats() {
  const value=$('#lyrics').value;const chars=[...value.replace(/\s/g,'')].length;const lines=value.split('\n').filter(x=>x.trim()).length;
  $('#writingStats').textContent=`${chars} 字符 · ${lines} 行`;
  const selection=state.selection;$('#selectionHint').textContent=selection?`已选中 ${[...selection.text].length} 个字符`:'选中文字，开始查韵';
  $('#undo').disabled=!state.history.length;$('#redo').disabled=!state.redo.length;
}
function captureSelection() {
  state.selection=getLyricsSelection();
  updateStats();
}
export function getLyricsSelection() {
  const editor=$('#lyrics'),start=editor.selectionStart,end=editor.selectionEnd;
  return state.song&&start!==end?{songId:state.song.id,start,end,text:editor.value.slice(start,end),content:editor.value}:null;
}
export function restoreLyricsSelection(context,{focus=false}={}) {
  if(!selectionValid(context))return false;
  selectWriting(context.start,context.end,focus);return true;
}
function selectWriting(start,end,focus=false) {
  const editor=$('#lyrics');
  if(LITE&&liteTextView?.active()){
    liteTextView.select(start,end,focus);
  }else if(focus&&!editor.hidden)editor.focus({preventScroll:true});
  editor.setSelectionRange(start,end);captureSelection();
}
export function searchLyricsSelection(context, constraint=null) {
  if(!selectionValid(context)){toast('选中的原文已变化，请重新选中后查韵。');return Promise.resolve(false);}
  const query=LITE?context.text:context.text.trim();
  if(!query.trim()||!LITE&&query.length>100){toast('请选择要查韵的文字。');return Promise.resolve(false);}
  cancelStaleSearch();
  const language=/[\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(query)?'ja':/\p{Script=Han}/u.test(query)?(state.song.language==='ja'?'ja':'zh'):/[A-Za-z]/.test(query)?'en':state.language;
  if(language!==state.language)setLanguage(language);
  state.selection={...context};$('#query').value=query;$('#reading').value='';
  $('#query').dispatchEvent(new Event('input',{bubbles:true}));showPanel('rhyme');
  if(LITE){queryOrigin={...context};verseConstraint=constraint;}
  return searchRhymes({selection:context,fitSelection:true});
}
export {selectionValid as isLyricsSelectionCurrent};
export function openExpressionSelection(context){
  if(!selectionValid(context)){toast('原选区已变化，请重新选择要替换的字词。');return;}
  studio?.openExpression(context);
}
function searchExpressionText(value){
  setLanguage('zh');$('#query').value=value;$('#query').dispatchEvent(new Event('input',{bubbles:true}));showPanel('rhyme');
  return searchRhymes({selection:null,fitSelection:true});
}
function recordHistory(force=false) {
  const now=Date.now();if(force||now-state.lastHistory>600){state.history.push(historyFrame(state.lastContent??$('#lyrics').value));if(state.history.length>100)state.history.shift();}
  state.lastHistory=now;state.redo=[];
}
function historyFrame(content){
  const editor=$('#lyrics');
  return LITE?{content,lite:state.song.lite,start:editorEdit?.start??editor.selectionStart,end:editorEdit?.end??editor.selectionEnd}:content;
}
function dispatchLiteEdit(kind) {
  document.dispatchEvent(new CustomEvent('shihetan-work',{detail:{kind}}));
}
function replaceContent(content,{history=true,edit,frame}={}) {
  const before=$('#lyrics').value;
  if(history){state.lastContent=before;recordHistory(true);}
  if(LITE)state.song.lite=frame?frame.lite:liteSongData.remapLiteSong(state.song.lite,before,content,edit);
  $('#lyrics').value=content;state.lastContent=content;state.selection=null;dirty();
  if(LITE){
    if(frame?.start!==undefined)$('#lyrics').setSelectionRange(frame.start,frame.end);
    dispatchLiteEdit('text');
  }
}
function undo() {if(!state.history.length)return;state.redo.push(historyFrame($('#lyrics').value));const frame=state.history.pop();replaceContent(LITE?frame.content:frame,{history:false,frame});state.lastHistory=0;}
function redo() {if(!state.redo.length)return;state.history.push(historyFrame($('#lyrics').value));const frame=state.redo.pop();replaceContent(LITE?frame.content:frame,{history:false,frame});state.lastHistory=0;}
function selectionValid(context) {return context&&state.song?.id===context.songId&&$('#lyrics').value===context.content&&$('#lyrics').value.slice(context.start,context.end)===context.text;}
function insertText(value,context=null) {
  if(LITE&&!state.song){toast('先新建或打开一首作品。');return;}
  if(context) {
    if(!selectionValid(context)){toast('正文已变化，原选区已失效。请重新选中后查韵，或使用「追加」。');return;}
    const current=$('#lyrics').value;replaceContent(current.slice(0,context.start)+value+current.slice(context.end),{edit:context});selectWriting(context.start,context.start+value.length,true);
    if(LITE)document.dispatchEvent(new CustomEvent('shihetan-replaced',{detail:{previous:context,current:getLyricsSelection()}}));
  }else {
    const current=$('#lyrics').value;replaceContent(current+(current&&!current.endsWith('\n')?'\n':'')+value);selectWriting($('#lyrics').value.length,$('#lyrics').value.length,true);
  }
  toast(context?'已替换选中片段，可撤回':'已追加到歌词末尾，可撤回');
  return true;
}
function setLanguage(language,save=true) {
  cancelStaleSearch();
  const sameLanguage=state.language===language,previousCount=$('#rhymeCount').value;
  if(LITE&&!sameLanguage){queryChoices.clear();verseConstraint=null;}
  state.language=language;$$('[data-language]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.language===language));
  const count=$('#rhymeCount');count.replaceChildren();
  for(let n=1;n<=8;n++){const label=language==='zh'?`${['','单押','双押','三押'][n]||n+' 音节'}${n<=3?' · '+n+' 音节':''}`:`${n} ${language==='ja'?'音拍':'音节'}`;const option=el('option','',label);option.value=n;count.append(option);}
  count.value=sameLanguage&&Number(previousCount)>=1&&Number(previousCount)<=8?previousCount:language==='en'?'1':language==='ja'?'3':'2';
  $('#query').placeholder={zh:'例如：心跳',en:'例如：night',ja:'例如：未来'}[language];
  if(!sameLanguage)$('#reading').value='';$('#reading').placeholder={zh:'如 xin1 tiao4',en:'如 N AY1 T',ja:'如 みらい'}[language];
  $('#readingHelp').textContent={zh:'拼音，音节间加空格',en:'CMU 音素，数字表示重音',ja:'平假名或片假名'}[language];
  $('#toneLabel').hidden=language!=='zh';$('#readingChoiceLabel').hidden=true;
  if(save)localStorage.setItem('yuyun-query-language',language);
  updateLoosenessHint();
  studio?.queryLanguageChanged();
}
function updateLoosenessHint() {
  const mandarin=LITE&&state.language==='zh'&&!$('#crossEnabled')?.checked;
  if(LITE){$('#loosenessHint').parentElement.hidden=mandarin;$('.looseness-switch').hidden=mandarin;}
  $('#loosenessHint').textContent=state.looseness==='strict'?'对应韵部严格匹配':state.looseness==='wide'?'加入需试听的近似音':state.language==='zh'?'允许部分介音差异':'按发音结构比较';
}
function cancelStaleSearch() {
  if(LITE){
    activeRhymeRequest=null;loadingPage=false;
    if(state.results){
      state.results=null;
      $('#rhymeResults').replaceChildren();
      $('#resultsHeader').hidden=true;
      $('#queryAnalysis').hidden=true;
    }
  }
  if(!state.searchController)return;
  state.requestSeq++;state.searchController.abort();state.searchController=null;
  $('#searchButton').classList.remove('busy');$('#searchButton span').textContent='查找押韵';
  $('#rhymeResults').inert=false;$('#rhymeResults').setAttribute('aria-busy','false');
}
function getRhymeQuery() {
  const basic={query:$('#query').value.trim(),language:state.language,count:Number($('#rhymeCount').value),reading:$('#reading').value.trim(),looseness:state.looseness,tones:$('#matchTones').checked};
  if(!LITE)return basic;
  const {text,start,end}=queryInput.active();
  const readingChoices=new Map();
  if(queryOrigin&&selectionValid(queryOrigin)) {
    for(const item of state.song.lite?.readings||[]) {
      if(item.at>=queryOrigin.start+start&&item.at<queryOrigin.start+end){
        const at=item.at-queryOrigin.start-start;
        readingChoices.set(at,{...item,at});
      }
    }
  }
  for(const [at,item] of queryChoices)readingChoices.set(at,item);
  return {...basic,query:text,looseness:state.language==='zh'&&!$('#crossEnabled')?.checked?'natural':basic.looseness,readingChoices:[...readingChoices.values()]};
}
function activeResultContext(selection,query) {
  if(!selection||!selectionValid(selection))return null;
  if(!LITE)return selection.text.trim()===query?{...selection}:null;
  if(selection.text!==$('#query').value)return null;
  const part=queryInput.active();
  return {...selection,start:selection.start+part.start,end:selection.start+part.end,text:part.text};
}
async function searchRhymes({selection=state.selection,fitSelection=false}={}) {
  if(state.searchController){state.searchController.abort();state.searchController=null;return;}
  const basic=getRhymeQuery(),{query}=basic;if(!query){$('#query').focus();return;}
  const seq=++state.requestSeq;const controller=new AbortController();state.searchController=controller;
  state.resultContext=LITE&&verseConstraint&&selectionValid(verseOrigin)?verseOrigin:activeResultContext(LITE?(queryOrigin||selection):selection,query);
  if(LITE){activeRhymeRequest=null;loadingPage=false;}
  $('#searchError').hidden=true;$('#searchButton').classList.add('busy');$('#searchButton span').textContent='正在查找 · 点击取消';
  $('#rhymeResults').inert=true;$('#rhymeResults').setAttribute('aria-busy','true');
  try {
    const path=LITE&&verseConstraint?'/ci-rhymes':studio?.searchPath()||'/rhymes',options=studio?.rhymeOptions()||{};
    if(!LITE&&fitSelection&&options.rhymePattern?.mode!=='focus'){
      const analyzed=await api('/analyze-mixed',{method:'POST',body:{query,language:state.language,joinJapanese:options.joinJapanese},signal:controller.signal});
      if(seq!==state.requestSeq)return;
      const available=path.includes('/cross')?analyzed.blocks.length:analyzed.units.length;
      if(!analyzed.unknown.length&&available>0&&Number($('#rhymeCount').value)>available)$('#rhymeCount').value=String(available);
    }
    const body={...basic,count:Number($('#rhymeCount').value),length:$('#wordLength').value||null,...options};
    if(LITE){
      body.fitSelection=true;
      body.limit=20;
      body.feedback=options.personalFeedback===false?[]:state.feedback.filter(item=>item.query===query&&item.language===state.language);
      if(verseConstraint)body.constraint=verseConstraint;
    }
    const result=await api(path,{method:'POST',body,signal:controller.signal});
    if(seq!==state.requestSeq)return;
    if(LITE){activeRhymeRequest={path,body};if(!result.crossLanguage&&result.count>=1&&result.count<=8)$('#rhymeCount').value=String(result.count);}
    state.results=result;state.shown=20;renderAnalysis(result);renderResults();studio?.showSemantic(result);
  }catch(error){if(seq===state.requestSeq&&error.name!=='AbortError'){$('#searchError').textContent=error.message;$('#searchError').hidden=false;}else if(seq===state.requestSeq)toast('已取消查询');}
  finally{if(seq===state.requestSeq){state.searchController=null;$('#searchButton').classList.remove('busy');$('#searchButton span').textContent='查找押韵';$('#rhymeResults').inert=false;$('#rhymeResults').setAttribute('aria-busy','false');}}
}
function renderAnalysis(result) {
  const box=$('#queryAnalysis');box.hidden=false;box.replaceChildren();const title=el('div','analysis-label');title.append(el('span','',LITE&&result.target.text.length>90?result.target.text.slice(0,38)+'…'+result.target.text.slice(-38):result.target.text),el('span','',`${result.count} ${result.crossLanguage?'尾音块':result.language==='ja'?'音拍':'音节'}匹配`));box.append(title);
  const chips=el('div','phoneme-chips');
  const units=result.target.units;
  function fillChips(first) {
    chips.replaceChildren();
    for(let i=first;i<units.length;i++){
      const u=units[i],className='phoneme-chip'+(i>=units.length-result.count?' match':'');
      if(LITE&&!result.crossLanguage&&result.language==='zh'&&/\p{Script=Han}/u.test(u.char||'')) {
        const choose=u.historical?liteQueryTools.chooseHistorical:liteQueryTools.choosePinyin;
        const option=button(u.char+' '+u.label,className,()=>choose(u,reading=>setQueryReading(u,reading,u.historical?'historical':'reading')));
        option.setAttribute('aria-label',u.char+' '+u.label+'，第 '+(i+1)+' 字读音');
        if(u.selected)option.dataset.confirmed='true';
        chips.append(option);
      }else chips.append(el('span',className,u.label));
    }
  }
  const first=LITE?Math.max(0,units.length-36):0;
  fillChips(first);
  if(first) {
    const more=button('展开这句全部读音','text-button',()=>{fillChips(0);more.remove();});
    box.append(more);
  }
  box.append(chips);
  if(LITE&&!result.crossLanguage&&result.language==='zh'&&units.at(-1)?.char&&units.at(-1)?.key&&!units.at(-1).historical) {
    const unit=units.at(-1);
    const toolsRow=el('div','analysis-extra-actions');
    toolsRow.append(button('以「'+unit.char+'」组词','text-button',()=>openEndingWords({text:unit.char,reading:unit.label,tailReading:unit.label,unitCount:1},result)));
    if(result.count>=2&&result.count<=4){
      toolsRow.append(button('多押拼词灵感','text-button',()=>openComposeWords(result)));
    }
    box.append(toolsRow);
  }
  if(result.target.note)box.append(el('p','analysis-note',result.target.note));
  if(result.target.options.length>1){$('#readingChoiceLabel').hidden=false;$('#readingChoice').replaceChildren();for(const reading of result.target.options){const o=el('option','',reading);o.value=reading;$('#readingChoice').append(o);}$('#readingChoice').value=result.target.reading;}
  else $('#readingChoiceLabel').hidden=true;
  if(result.rhymePattern?.mode==='focus')title.lastElementChild.textContent=`覆盖 ${result.count} 位 · 按重心比较`;
  $('#sourceNote').textContent=`${result.source} · ${result.target.source}。${result.notes.join(' ')}`;
}
function setQueryReading(unit,reading,field='reading') {
  const context=state.resultContext;
  try{
    if(reading&&field==='reading'&&!liteSongData.normalizeLiteSong({readings:[{at:0,char:unit.char,reading}]},unit.char)?.readings?.[0])invalidPinyin();
    const at=unit.start;
    if(context&&selectionValid(context)){
      const saved={...(state.song.lite||{})};
      const absolute=context.start+at;
      const previous=saved.readings?.find(item=>item.at===absolute);
      saved.readings=(saved.readings||[]).filter(item=>item.at!==absolute);
      saved.readings.push({...previous,at:absolute,char:unit.char,[field]:reading});
      updateLiteMetadata(saved);
      queryChoices.delete(at);
    }else queryChoices.set(at,{...queryChoices.get(at),at,char:unit.char,[field]:reading});
    cancelStaleSearch();searchRhymes({fitSelection:true});
  }catch(error){toast(error.message);}
}
function invalidPinyin(){throw new Error('请输入一个有效的拼音，例如 zhong4。');}
function updateLiteMetadata(value,{undoable=true}={}) {
  if(!state.song)return;
  const content=$('#lyrics').value;
  const normalized=liteSongData.normalizeLiteSong(value,content);
  if(undoable){state.lastContent=content;recordHistory(true);state.lastHistory=0;}
  state.song.lite=normalized;
  dirty();dispatchLiteEdit('metadata');
}
export function liteEditorHost() {
  liteWriterMounted=true;
  return {
    api,toast,flushSave,insertText,updateLiteMetadata,getSong:()=>state.song,
    getSongs:()=>state.songs,
    content:()=>$('#lyrics').value,
    currentLine(){
      const text=$('#lyrics').value;
      const pos=Number($('#lyrics').selectionEnd??text.length);
      const before=text.slice(0,pos).split('\n').at(-1)||'';
      const after=text.slice(pos).split('\n')[0]||'';
      const line=(before+after).trim();
      return line||text.split('\n').map(s=>s.trim()).filter(Boolean).at(-1)||'';
    },
    newSong,openSong,selectWriting,undo,redo,
    registerTextView(view){liteTextView=view;},
    registerPreviewHandler(fn){litePreviewCandidate=fn;},
    registerReturnToWrite(fn){liteReturnToWrite=fn;},
    triggerRhymeSearch:()=>searchRhymes({fitSelection:true}),
    cancelRhymeSearch:cancelStaleSearch,
    openStashSelection:source=>studio?.openStashSelection?.(source),
    openToolTab:name=>name==='rhyme'?showPanel('rhyme'):studio?.openPanel?.(name),
    removeSelection(context){
      if(!selectionValid(context))return false;
      const before=$('#lyrics').value;
      let start=context.start,end=context.end;
      if(start>0&&before[start-1]==='\n'&&before[end]==='\n')end++;
      else if(start===0&&before[end]==='\n')end++;
      replaceContent(before.slice(0,start)+before.slice(end),{edit:{start,end}});
      selectWriting(start,start,true);
      return true;
    },
    mirrorSelection(start,end){$('#lyrics').setSelectionRange(start,end);captureSelection();},
    acceptRichInput(content,selection,edit) {
      const editor=$('#lyrics');
      if(!state.song||editor.value===content)return false;
      state.lastContent=editor.value;editorEdit=edit;
      editor.value=content;editor.setSelectionRange(selection.start,selection.end);
      acceptEditorInput();
      return true;
    },
    async changeWorkPictures(id,patch) {
      if(!await flushSave())return false;
      if(state.song?.id===id){
        updateLiteMetadata({...state.song.lite,...patch},{undoable:false});
        return flushSave();
      }
      const song=await api('/songs/'+id);
      const saved=await api('/songs/'+id,{method:'PUT',body:{revision:song.revision,lite:{...song.lite,...patch}}});
      state.songs=state.songs.map(item=>item.id===id?saved:item);
      renderSongs();return true;
    },
    async trashWork(id) {
      if(!await flushSave())return false;
      const result=await api('/songs/'+id,{method:'DELETE'});
      state.songs=state.songs.filter(song=>song.id!==id);
      if(state.song?.id===id){
        if(state.songs.length){
          if(!await openSong(state.songs[0].id))clearLiteSong();
        }else clearLiteSong();
      }
      renderSongs();
      return result;
    },
    async restoreWork(id) {
      const song=await api('/trash/'+id,{method:'POST'});
      state.songs=[song,...state.songs.filter(item=>item.id!==id)];
      renderSongs();return song;
    },
    replaceRange(start,end,value,edit={start,end}) {
      const before=$('#lyrics').value,content=before.slice(0,start)+value+before.slice(end);
      if(before===content)return;
      const lite=liteSongData.remapLiteSong(state.song.lite,before,content,edit);
      replaceContent(content,{frame:{lite}});
    },
    selection(start,end) {
      const content=$('#lyrics').value;
      return state.song?{songId:state.song.id,start,end,text:content.slice(start,end),content}:null;
    },
    showCandidates(value,constraint,context) {
      setLanguage('zh');
      if($('#crossEnabled').checked){$('#crossEnabled').checked=false;$('#crossEnabled').dispatchEvent(new Event('change'));}
      $('#query').value=value;
      $('#query').dispatchEvent(new Event('input',{bubbles:true}));showPanel('rhyme');
      verseConstraint=constraint;
      verseOrigin=context;
      return searchRhymes({selection:null,fitSelection:true});
    },
    rerenderList:renderSongs
  };
}
async function loadRhymePage() {
  const request=activeRhymeRequest,data=state.results;
  if(!request||data.nextOffset==null||loadingPage)return;
  const more=$('#rhymeResults .show-more');
  loadingPage=true;if(more){more.disabled=true;more.textContent='正在加载…';}
  try{
    const page=await api(request.path,{method:'POST',body:{...request.body,offset:data.nextOffset}});
    if(request!==activeRhymeRequest||data!==state.results)return;
    data.results.push(...page.results);data.nextOffset=page.nextOffset;state.shown=data.results.length;renderResults({append:true});
  }catch(error){if(request===activeRhymeRequest)toast(error.message);}
  finally{if(request===activeRhymeRequest){loadingPage=false;if(more){more.textContent='再看一些候选';more.disabled=false;}}}
}
function favoriteKey(item,language) {return item.text+'|'+language+'|'+item.reading;}
function openEndingWords(result,data) {
  const original=activeRhymeRequest;
  if(!original||data!==state.results){toast('条件已变化，请重新查韵。');return;}
  const characters=[...result.text].filter(char=>/\p{Script=Han}/u.test(char)),last=characters.at(-1);
  if(!last)return;
  const readings=characters.length===result.unitCount?result.reading.split(/[\s'’·-]+/):[];
  const context=state.resultContext;
  const scroll=scrollY;
  const dialog=el('dialog','wide-dialog ending-dialog');
  dialog.innerHTML='<div class="dialog-header"><h2>按尾字组词</h2><button class="icon-button" aria-label="返回查韵">×</button></div><div class="dialog-body"><div class="paired-fields"><label>保留这个字<select aria-label="保留这个字"></select></label><label>词的长度<select aria-label="组词长度"><option value="">不限</option></select></label></div><p class="small-text" role="status"></p><div class="ending-results"></div></div>';
  const [letters,lengths]=dialog.querySelectorAll('select');
  const heading=dialog.querySelector('h2'),list=dialog.querySelector('.ending-results'),summary=dialog.querySelector('[role=status]');
  const possible=readings.length===characters.length?characters.map((char,i)=>({char,reading:readings[i]})):[{char:last,reading:result.tailReading||''}];
  for(const {char,reading} of possible)letters.append(el('option','',char+' · '+reading));
  letters.selectedIndex=possible.length-1;
  for(let n=2;n<=12;n++){const option=el('option','',String(n)+' 字');option.value=n;lengths.append(option);}
  let seq=0;
  async function load(offset=0) {
    const id=++seq;
    const ending=possible[letters.selectedIndex];
    heading.textContent='以「'+ending.char+'」结尾';
    const more=list.querySelector('.show-more');
    if(more){more.disabled=true;more.textContent='正在加载…';}
    if(!offset){list.replaceChildren();summary.textContent='正在组词…';}
    try{
      const page=await api(original.path==='/ci-rhymes'?original.path:'/rhymes',{method:'POST',body:{...original.body,language:'zh',length:lengths.value||null,ending,offset,limit:20}});
      if(id!==seq||!dialog.open)return;
      summary.textContent=page.total?String(page.total)+' 个词 · 优先显示更符合原查询的词':'暂无这个字音和长度的词';
      more?.remove();
      for(const item of page.results){
        const card=el('article','candidate ending-candidate');
        card.append(el('strong','candidate-text',item.text),el('div','candidate-reading',item.reading),rhymePairs(item.pairs));
        if(item.definition)card.append(el('p','definition',item.definition));
        card.append(el('p','small-text',item.source));
        studio?.decorateCandidate(card,item,page);
        if(context) {
          const lineStart=context.content.lastIndexOf('\n',Math.max(0,context.start-1))+1;
          const endAt=context.content.indexOf('\n',context.end);
          const lineEnd=endAt<0?context.content.length:endAt;
          const preview=el('p','ending-preview');
          preview.append(context.content.slice(Math.max(lineStart,context.start-48),context.start),el('mark','',item.text),context.content.slice(context.end,Math.min(lineEnd,context.end+48)));
          card.append(preview,button('替换这段','insert-button',()=>{if(insertText(item.text,context))dialog.close();}));
        }else card.append(button('插入末尾','insert-button',()=>{if(insertText(item.text))dialog.close();}));
        list.append(card);
      }
      if(page.nextOffset!==null)list.append(button('再看一些组词','show-more',()=>load(page.nextOffset)));
    }catch(error){
      if(id!==seq)return;
      summary.textContent=error.message;
      if(more){more.disabled=false;more.textContent='再试一次';}
    }
  }
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{seq++;dialog.remove();window.scrollTo(0,scroll);},{once:true});
  for(const control of [letters,lengths])control.addEventListener('change',()=>load());
  document.body.append(dialog);dialog.showModal();load();
}
function openComposeWords(data) {
  const original=activeRhymeRequest;
  if(!original||data!==state.results){toast('条件已变化，请重新查韵。');return;}
  const context=state.resultContext;
  const dialog=el('dialog','wide-dialog ending-dialog');
  dialog.innerHTML='<div class="dialog-header"><h2>多押拼词灵感</h2><button class="icon-button" aria-label="关闭拼词灵感">×</button></div><div class="dialog-body"><p class="small-text" role="status"></p><div class="compose-locks"></div><div class="ending-results"></div></div>';
  const summary=dialog.querySelector('[role=status]'),locksBar=dialog.querySelector('.compose-locks'),list=dialog.querySelector('.ending-results');
  let lockLeft='',lockRight='',seq=0;
  function renderLocks(){
    locksBar.replaceChildren();
    if(!lockLeft&&!lockRight)return;
    if(lockLeft)locksBar.append(button(`锁前半：${lockLeft} ×`,'filter-pill',()=>{lockLeft='';load();}));
    if(lockRight)locksBar.append(button(`锁后半：${lockRight} ×`,'filter-pill',()=>{lockRight='';load();}));
  }
  async function load(){
    const id=++seq;
    renderLocks();
    list.replaceChildren();
    summary.textContent='正在按十三辙与高频搭配组合…';
    try{
      const res=await api('/rhymes/compose',{method:'POST',body:{...original.body,count:data.count,lockLeft,lockRight}});
      if(id!==seq||!dialog.open)return;
      summary.textContent=res.results.length?`共组合出 ${res.total} 个自然短语 · 可锁住前半或后半换搭配`:'暂无合适组合，可取消锁定或缩短押韵长度';
      for(const item of res.results){
        const card=el('article','candidate ending-candidate');
        const head=el('div','compact-card-top');
        head.append(el('strong','candidate-text',item.text),el('span','rhyme-badge',item.pattern));
        card.append(head,el('div','candidate-reading',item.reading),rhymePairs(item.pairs));
        const actions=el('div','button-row');
        actions.append(
          button('锁前半',()=>{lockLeft=item.left;lockRight='';load();},'text-button'),
          button('锁后半',()=>{lockRight=item.right;lockLeft='';load();},'text-button'),
          button(context?'替换选中':'插入末尾','insert-button',()=>{if(insertText(item.text,context))dialog.close();})
        );
        card.append(actions);
        list.append(card);
      }
    }catch(error){
      if(id!==seq)return;
      summary.textContent=error.message;
    }
  }
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{seq++;dialog.remove();},{once:true});
  document.body.append(dialog);dialog.showModal();load();
}
function rhymePairs(pairs) {
  const row=el('div','match-pairs');
  for(const pair of pairs){
    const detail=pair.relation?(pair.accepted&&pair.candidateGroup?' · '+pair.relation+' · '+pair.candidateGroup:' · '+pair.relation):(!pair.accepted?' · 局部差异':'');
    const detailText=LITE&&pair.targetText?(pair.targetText+' '+pair.target+' → '+(pair.candidateText?pair.candidateText+' ':'')+pair.candidate):pair.target+' → '+pair.candidate;
    row.append(el('span','match-pair'+(!pair.accepted?' unmatched':!pair.exact?' near':''),detailText+detail));
  }
  return row;
}
async function toggleFavorite(item,language) {
  try{state.favorites=await api('/favorites',{method:'POST',body:{text:item.text,reading:item.reading,language}});$('#favoriteCount').textContent=state.favorites.length;renderResults();renderFavorites();}
  catch(error){toast(error.message);}
}
function openCandidateDetail(result,data,candidateLanguage,context){
  const dialog=el('dialog','wide-dialog candidate-detail-dialog');
  const head=el('div','dialog-header');
  const titleWrap=el('div');
  titleWrap.append(el('h2','',result.text),el('p','candidate-reading',result.reading));
  const closeBtn=button('×','icon-button',()=>dialog.close());closeBtn.setAttribute('aria-label','关闭');
  head.append(titleWrap,closeBtn);
  const body=el('div','dialog-body');
  body.append(rhymePairs(result.pairs));
  if(result.definition)body.append(el('p','definition',result.definition));
  body.append(el('p','small-text',`来源：${result.source} · ${result.unitCount} ${candidateLanguage==='ja'?'音拍':'音节'}`));
  studio?.decorateCandidate(body,result,data);
  const feedback=el('div','feedback');feedback.append(el('span','','你的听感'));
  const existing=state.feedback.find(x=>x.query===data.target.text&&x.candidate===result.text&&x.language===data.language&&(!x.candidateLanguage||x.candidateLanguage===candidateLanguage));
  for(const [verdict,label] of [['yes','认可'],['maybe','勉强'],['no','不认可']])feedback.append(button(label,existing?.verdict===verdict?'selected':'',async()=>{try{const entry=await api('/feedback',{method:'POST',body:{query:data.target.text,candidate:result.text,language:data.language,candidateLanguage:data.crossLanguage?candidateLanguage:undefined,verdict}});state.feedback=state.feedback.filter(x=>!(x.query===entry.query&&x.candidate===entry.candidate&&x.language===entry.language&&(x.candidateLanguage||'')===(entry.candidateLanguage||'')));state.feedback.push(entry);feedback.querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.textContent===label));toast('已记录你的判断');}catch(e){toast(e.message);}}));
  body.append(feedback);
  const actions=el('div','button-row candidate-detail-actions');
  if(candidateLanguage==='zh'&&!data.crossLanguage)actions.append(button('按尾字组词','secondary-button',()=>{dialog.close();openEndingWords(result,data);}));
  if(context)actions.append(button('追加末尾','secondary-button',()=>{if(insertText(result.text))dialog.close();}));
  actions.append(button(context?'替换选中':'插入正文','primary-button',()=>{if(insertText(result.text,context))dialog.close();}));
  body.append(actions);
  dialog.append(head,body);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  document.body.append(dialog);dialog.showModal();
}
function renderResults({append=false}={}) {
  const data=state.results;if(!data)return;
  $('#resultsHeader').hidden=false;$('#resultsHeader').replaceChildren(el('strong','',`${data.total.toLocaleString()} 个候选`),el('span','',data.cached?'缓存':`${data.elapsedMs} ms`));
  const list=$('#rhymeResults');
  if(LITE)list.classList.toggle('compact-results-grid',true);
  const start=append?list.querySelectorAll('.candidate').length:0;
  const more=append?list.querySelector('.show-more'):null;
  const moveFocus=more&&document.activeElement===more;
  // Keep existing cards in place: removing the list can reset Android's scroll
  // position and moving a focused load-more button can skip the appended batch.
  if(moveFocus)more.blur();
  if(!append)list.replaceChildren();
  let firstAdded;
  if(!data.results.length){const empty=el('div','search-empty');empty.append(el('h2','','暂时没有合适的词'),el('p','',LITE?'可以缩短匹配长度、解除字数限制，或点字核对读音。':'试试减少匹配长度、调整宽松度，或检查读音。'));list.append(empty);return;}
  for(const result of data.results.slice(start,state.shown)) {
    const candidateLanguage=result.language||data.language;
    const badge=data.crossLanguage?'跨语':result.category==='partial'?'局部差异':data.ciConstraint?result.rhymeLabel:result.homophone?'同音':result.category==='strict'?(candidateLanguage==='ja'?'同母音':'同韵'):result.pairs.some(pair=>pair.relation==='同辙通押')?'通押':'近似';
    const isFavorite=state.favorites.some(x=>x.key===favoriteKey(result,candidateLanguage));
    const context=state.resultContext?{...state.resultContext}:null;
    if(LITE){
      const wide=data.crossLanguage||[...result.text].length>5;
      const card=el('article','candidate compact-card'+(wide?' compact-card-wide':''));
      const top=el('div','compact-card-top');
      top.append(el('strong','compact-card-word',result.text),el('span','rhyme-badge'+(['near','partial'].includes(result.category)?' near':''),badge));
      card.append(top,el('div','compact-card-reading',result.reading));
      card.addEventListener('click',event=>{
        if(event.target.closest('button'))return;
        if(context&&litePreviewCandidate){
          litePreviewCandidate({text:result.text,context});
        }else openCandidateDetail(result,data,candidateLanguage,context);
      });
      const actions=el('div','compact-card-actions');
      const fav=button('',`favorite-button compact-fav-btn${isFavorite?' active':''}`,()=>toggleFavorite(result,candidateLanguage));
      fav.innerHTML=icon('star');fav.setAttribute('aria-label',(isFavorite?'取消收藏 ':'收藏 ')+result.text);
      const detailBtn=button('详情','text-button',()=>openCandidateDetail(result,data,candidateLanguage,context));
      const applyBtn=button(context?'替换':'插入','insert-button',()=>insertText(result.text,context));
      actions.append(fav,detailBtn,applyBtn);
      card.append(actions);
      list.insertBefore(card,more);firstAdded??=card;
      continue;
    }
    const card=el('article','candidate');const top=el('div','candidate-top'),word=el('div');word.append(el('div','candidate-text',result.text),el('div','candidate-reading',result.reading));
    top.append(word,el('span','rhyme-badge'+(['near','partial'].includes(result.category)?' near':''),badge));card.append(top);studio?.decorateCandidate(card,result,data);
    const details=el('details');details.append(el('summary','',`${result.unitCount} ${candidateLanguage==='ja'?'音拍':'音节'} · 查看匹配`));
    details.append(rhymePairs(result.pairs));
    if(result.definition)details.append(el('p','definition',result.definition));
    details.append(el('p','',`来源：${result.source}。${result.pairs.some(pair=>pair.relation==='同辙通押')?'同辙的不同韵母可以通押。':result.category==='near'?'存在音素或介音差异，建议结合唱法试听。':'按当前规则匹配。'}`));
    const feedback=el('div','feedback');feedback.append(el('span','','你的听感'));
    const existing=state.feedback.find(x=>x.query===data.target.text&&x.candidate===result.text&&x.language===data.language&&(!x.candidateLanguage||x.candidateLanguage===candidateLanguage));
    for(const [verdict,label] of [['yes','认可'],['maybe','勉强'],['no','不认可']])feedback.append(button(label,existing?.verdict===verdict?'selected':'',async()=>{try{const entry=await api('/feedback',{method:'POST',body:{query:data.target.text,candidate:result.text,language:data.language,candidateLanguage:data.crossLanguage?candidateLanguage:undefined,verdict}});state.feedback=state.feedback.filter(x=>!(x.query===entry.query&&x.candidate===entry.candidate&&x.language===entry.language&&(x.candidateLanguage||'')===(entry.candidateLanguage||'')));state.feedback.push(entry);feedback.querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.textContent===label));toast('已记录你的判断');}catch(e){toast(e.message);}}));
    details.append(feedback);card.append(details);
    const actions=el('div','candidate-actions');
    const favorite=button('',`favorite-button${isFavorite?' active':''}`,()=>toggleFavorite(result,candidateLanguage));favorite.innerHTML=icon('star');favorite.append(document.createTextNode(isFavorite?'已收藏':'收藏'));favorite.setAttribute('aria-label',(isFavorite?'取消收藏 ':'收藏 ')+result.text);actions.append(favorite);
    if(state.resultContext)actions.append(button('追加','text-button',()=>insertText(result.text)));
    actions.append(button(context?'替换选中':'插入末尾','insert-button',()=>insertText(result.text,context)));card.append(actions);list.insertBefore(card,more);firstAdded??=card;
  }
  if(LITE&&Object.hasOwn(data,'nextOffset')){
    if(data.nextOffset!=null&&activeRhymeRequest){if(!more)list.append(button('再看一些候选','show-more',loadRhymePage));}
    else more?.remove();
  }else if(state.shown<data.results.length){if(!more)list.append(button('再看一些候选','show-more',()=>{state.shown+=20;renderResults({append:true});}));}
  else {more?.remove();if(data.total>data.results.length)list.append(el('p','small-text','当前展示前 100 项，调整长度或读音可以缩小范围。'));}
  if(moveFocus&&firstAdded){firstAdded.tabIndex=-1;firstAdded.focus({preventScroll:true});}
}

const download=saveDocument;
function safeFilename(name) {return (name||'未命名作品').replace(/[\\/:*?"<>|]/g,'_').slice(0,100);}
function renderFavorites() {
  const list=$('#favoritesList');list.replaceChildren();
  if(!state.favorites.length){list.append(el('p','muted','看到喜欢的词，点一下收藏，它就会留在这里。'));return;}
  for(const item of state.favorites){const row=el('div','favorite-row'),text=el('div');text.append(el('strong','',item.text),el('small','',item.reading));row.append(text,button('追加','text-button',()=>{insertText(item.text);$('#favoritesDialog').close();}),button('移除','text-button',()=>toggleFavorite(item,item.language)));list.append(row);}
}
async function renderVersions() {
  if(!state.song)return;const song=await api('/songs/'+state.song.id);state.song.versions=song.versions;studio?.refreshVersionOptions(song);const list=$('#versionList');list.replaceChildren();
  if(!song.versions.length){list.append(el('p','muted','还没有手动版本。留下一个版本，之后可以放心尝试。'));return;}
  for(const version of song.versions){const item=el('details','version-item');item.append(el('summary','',version.label+' · '+date(version.createdAt)),el('pre','',version.content||'（空白歌词）'),button('恢复这个版本','',async()=>{
    if(!await flushSave())return;try{const restored=await api('/songs/'+song.id+'/restore',{method:'POST',body:{versionId:version.id,revision:state.song.revision}});state.songs=state.songs.map(s=>s.id===restored.id?restored:s);applySong(restored);$('#versionsDialog').close();toast('版本已恢复，恢复前的内容也已保留。');}catch(e){toast(e.message);}
  }));list.append(item);}
}
async function refreshDictionaries() {
  try {
    const result=await api('/dictionaries');state.dictionaries=result.sources;const ready=result.sources.filter(x=>x.ready).length;
    $('#dictionaryStatus').textContent=ready===3?'三语词典已就绪':`${ready} / 3 种语言已就绪`;$('#dictionaryCards').replaceChildren();
    for(const source of result.sources){const row=el('div','dictionary-card');const left=el('div');left.append(el('strong','',({zh:'中文 · CC-CEDICT',en:'English · CMUdict',ja:'日本語 · JMdict'})[source.language]),el('small','',source.ready?`下载于 ${date(source.downloadedAt)}${source.entries?' · '+source.entries.toLocaleString()+' 条读音':''}`:'尚未下载'));row.append(left,el('span','',source.ready?'已就绪':'待下载'));$('#dictionaryCards').append(row);}
    if(LITE&&!REMOTE_API){$('#updateDictionaries').hidden=true;$('#updateMessage').textContent='三语词典已内置；更新随新版安装包提供。';return;}
    $('#updateDictionaries').disabled=result.update.running;$('#updateDictionaries').textContent=result.update.running?'正在更新词典…':'联网更新词典';
    $('#updateMessage').textContent=result.update.error||result.update.messages.slice(-3).join(' / ');
    if(result.update.running){clearTimeout(dictionaryTimer);dictionaryTimer=setTimeout(refreshDictionaries,1500);}
  }catch(error){toast(error.message);}
}
function showPanel(name) {studio?.closeExtraPanels();const rhyme=name==='rhyme';$('#rhymeTab').setAttribute('aria-selected',rhyme);$('#assistantTab')?.setAttribute('aria-selected',!rhyme);$('#rhymePanel').hidden=!rhyme;if($('#assistantPanel'))$('#assistantPanel').hidden=rhyme;if(AI_ENABLED&&!rhyme){refreshRequests();refreshModelStatus();}}
async function refreshRequests() {try{state.requests=await api('/assistant-requests');renderRequests();}catch(error){toast(error.message);}}
function handoff(request) {
  $('#requestHandoff').hidden=false;
  $('#handoffText').value=`请处理诗鹤滩写作请求 ${request.id}。项目目录：${state.projectDirectory}。请求文件：${state.dataDirectory}/assistant/${request.id}.json。请按 docs/ASSISTANT_GUIDE.md 将候选写回工作台，保留我的原稿。`;
}
function renderRequests() {
  const list=$('#assistantRequests');list.replaceChildren();const requests=state.requests.filter(x=>x.songId===state.song?.id);
  if(!requests.length){list.append(el('p','muted','这首作品还没有写作请求。'));return;}
  for(const request of requests.slice(0,20)) {
    const card=el('div','request-card');card.append(el('small','',`${request.status==='completed'?(request.provider?.kind==='ollama'?'本地模型 · '+request.provider.model:'已收到回复'):'已保存 · 可生成或交给聊天助手'} · ${date(request.createdAt)}`),el('p','',request.instruction));
    if(request.status!=='completed')card.append(button('复制给助手的消息','text-button',()=>{handoff(request);copyText($('#handoffText').value);}));
    if(request.result){if(request.result.summary)card.append(el('p','',request.result.summary));for(const suggestion of request.result.suggestions||[]){const s=el('div','assistant-suggestion');s.append(el('p','',suggestion.text),el('small','',suggestion.explanation||''));const actions=el('div','button-row');actions.append(button('追加到歌词','text-button',()=>insertText(suggestion.text)));if(request.selection){const context={songId:request.songId,start:request.selection.start,end:request.selection.end,text:request.selection.text,content:request.song.content};actions.append(button('替换原片段','text-button',()=>insertText(suggestion.text,context)));}s.append(actions);card.append(s);}}
    list.append(card);
  }
}
async function copyText(value) {try{await navigator.clipboard.writeText(value);toast('已复制，回到当前聊天发送即可。');}catch{$('#handoffText').focus();$('#handoffText').select();toast('请按 Ctrl+C 复制选中的文字。');}}
async function refreshModelStatus() {
  $('#modelConnectionInfo').textContent='正在检测本机服务…';
  try {
    const result=await api('/local-model/status');
    const message=result.connected?(result.installed?`已连接 · ${result.model} 已安装`:`已连接 Ollama，尚未安装 ${result.model}`):result.message;
    $('#localModelStatus').textContent=message;$('#modelConnectionInfo').textContent=message;
    $('#installedModels').replaceChildren();for(const model of result.models){const o=el('option');o.value=model.name;$('#installedModels').append(o);}
    return result;
  }catch(error){$('#modelConnectionInfo').textContent=error.message;}
}
async function saveModelSettings() {return api('/local-model/settings',{method:'POST',body:{baseUrl:$('#modelBaseUrl').value.trim(),model:$('#modelName').value.trim()}});}

$('#newSong').addEventListener('click',async()=>{
  if(await newSong()&&LITE){
    $('#songList').dispatchEvent(new Event('shihetan-enter-work'));
    $('#songTitle').focus();$('#songTitle').select();
  }
});$('#songFilter').addEventListener('input',renderSongs);
$('#songTitle').addEventListener('input',dirty);$('#notes').addEventListener('input',dirty);
$('#songLanguage').addEventListener('change',()=>{state.song.language=$('#songLanguage').value;dirty();});
$('#lyrics').addEventListener('beforeinput',event=>{
  const editor=$('#lyrics');
  if(LITE){
    if(event.cancelable&&['historyUndo','historyRedo'].includes(event.inputType)){
      event.preventDefault();event.inputType==='historyUndo'?undo():redo();return;
    }
    if(imeDraft)return;
    editorEdit={start:editor.selectionStart,end:editor.selectionEnd,type:event.inputType};
  }
  state.lastContent=editor.value;
});
function acceptEditorInput() {
  if(!state.song)return;
  const content=$('#lyrics').value;
  if(LITE&&state.lastContent===content){editorEdit=null;return;}
  recordHistory();
  if(LITE)state.song.lite=liteSongData.remapLiteSong(state.song.lite,state.lastContent||'',content,editorEdit);
  state.lastContent=content;state.selection=null;dirty();
  if(LITE){editorEdit=null;dispatchLiteEdit('input');}
}
$('#lyrics').addEventListener('input',event=>{if(!LITE||!imeDraft&&!event.isComposing)acceptEditorInput();});
if(LITE){
  $('#lyrics').addEventListener('compositionstart',()=>{
    const editor=$('#lyrics');imeDraft=true;state.lastContent=editor.value;
    editorEdit={start:editor.selectionStart,end:editor.selectionEnd};
  });
  $('#lyrics').addEventListener('compositionend',()=>{
    imeDraft=false;acceptEditorInput();
    if(state.saved<state.dirty){clearTimeout(saveTimer);saveTimer=setTimeout(flushSave,650);}
  });
}
for(const event of ['mouseup','keyup','select'])$('#lyrics').addEventListener(event,captureSelection);
$('#lyrics').addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();event.shiftKey?redo():undo();}else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='y'){event.preventDefault();redo();}});
$('#undo').addEventListener('click',undo);$('#redo').addEventListener('click',redo);
$$('[data-section]').forEach(b=>b.addEventListener('click',()=>insertText('['+b.dataset.section+']\n')));
$$('[data-style]').forEach(b=>b.addEventListener('click',()=>{state.song.style=b.dataset.style;$$('[data-style]').forEach(x=>x.setAttribute('aria-pressed',x===b));dirty();}));
$$('[data-language]').forEach(b=>b.addEventListener('click',()=>setLanguage(b.dataset.language)));
$$('[data-looseness]').forEach(b=>b.addEventListener('click',()=>{cancelStaleSearch();state.looseness=b.dataset.looseness;$$('[data-looseness]').forEach(x=>x.setAttribute('aria-pressed',x===b));updateLoosenessHint();}));
$('#rhymeForm').addEventListener('submit',event=>{event.preventDefault();searchRhymes();});
$('#readingChoice').addEventListener('change',()=>{$('#reading').value=$('#readingChoice').value;searchRhymes();});
function resetQueryReading() {
  cancelStaleSearch();
  $('#reading').value='';$('#readingChoiceLabel').hidden=true;
  if(LITE){queryChoices.clear();$('#queryAnalysis').hidden=true;}
}
if(LITE)queryInput=liteQueryTools.mountQueryInput({input:$('#query'),onSegment:()=>{
  resetQueryReading();$('#crossEnabled')?.dispatchEvent(new Event('change'));searchRhymes({fitSelection:true});
}});
$('#query').addEventListener('input',()=>{
  resetQueryReading();
  if(LITE){queryOrigin=null;verseConstraint=null;verseOrigin=null;}
});
for(const selector of ['#reading','#rhymeCount','#wordLength','#matchTones'])$(selector).addEventListener('input',cancelStaleSearch);
$('#useSelection').addEventListener('click',()=>{if(!selectionValid(state.selection)){toast('先在歌词正文中选中文字。');return;}const source=state.selection;$('#query').value=LITE?source.text:source.text.trim();$('#query').dispatchEvent(new Event('input',{bubbles:true}));if(LITE)queryOrigin=source;$('#query').focus();});
$$('[data-example]').forEach(b=>b.addEventListener('click',()=>{setLanguage(b.dataset.lang);$('#query').value=b.dataset.example;$('#query').dispatchEvent(new Event('input',{bubbles:true}));searchRhymes();}));
$('#rhymeTab').addEventListener('click',()=>showPanel('rhyme'));if(AI_ENABLED){
$('#assistantTab').addEventListener('click',()=>showPanel('assistant'));
$$('[data-instruction]').forEach(b=>b.addEventListener('click',()=>{$('#assistantInstruction').value=b.dataset.instruction;$('#assistantInstruction').focus();}));
$('#createRequest').addEventListener('click',async()=>{
  if(!state.song||!await flushSave())return;const b=$('#createRequest');b.disabled=true;
  try{const request=await api('/assistant-requests',{method:'POST',body:{songId:state.song.id,instruction:$('#assistantInstruction').value,selection:selectionValid(state.selection)?state.selection:null}});handoff(request);await refreshRequests();toast('请求已准备好，请复制消息到当前聊天。');}catch(e){toast(e.message);}finally{b.disabled=false;}
});
$('#copyHandoff').addEventListener('click',()=>copyText($('#handoffText').value));$('#refreshRequests').addEventListener('click',refreshRequests);
$('#openLocalModel').addEventListener('click',async()=>{try{const settings=await api('/local-model/settings');$('#modelBaseUrl').value=settings.baseUrl;$('#modelName').value=settings.model;$('#localModelDialog').showModal();refreshModelStatus();}catch(e){toast(e.message);}});
$('#saveModelSettings').addEventListener('click',async()=>{try{await saveModelSettings();toast('本地模型设置已保存');await refreshModelStatus();}catch(e){toast(e.message);}});
$('#checkLocalModel').addEventListener('click',async()=>{const b=$('#checkLocalModel');b.disabled=true;try{await saveModelSettings();await refreshModelStatus();}catch(e){toast(e.message);}finally{b.disabled=false;}});
$('#generateLocal').addEventListener('click',async()=>{
  if(studio?.handlesGeneration()){await studio.generate();return;}
  if(generationController){generationController.abort();return;}
  if(!state.song||!await flushSave())return;
  const instruction=$('#assistantInstruction').value.trim();if(!instruction){$('#assistantInstruction').focus();toast('先写下你希望模型做什么。');return;}
  const controller=new AbortController();generationController=controller;
  $('#generateLocal span').textContent='正在生成 · 点击取消';$('#generationError').hidden=true;
  try {
    const request=await api('/assistant-requests',{method:'POST',body:{songId:state.song.id,instruction,selection:selectionValid(state.selection)?state.selection:null},signal:controller.signal});
    await api('/local-model/generate',{method:'POST',body:{requestId:request.id},signal:controller.signal});
    await refreshRequests();toast('本地模型已给出候选，挑选喜欢的写法即可。');
  }catch(error){if(error.name==='AbortError')toast('已取消生成，原稿已保留。');else{$('#generationError').textContent=error.message;$('#generationError').hidden=false;}await refreshRequests();}
  finally{if(generationController===controller){generationController=null;$('#generateLocal span').textContent='用本地模型生成';}}
});
}
$('#openFavorites').addEventListener('click',()=>{renderFavorites();$('#favoritesDialog').showModal();});
$('#openData').addEventListener('click',()=>{$('#dataPath').textContent=state.dataDirectory;refreshDictionaries();$('#dataDialog').showModal();});
$$('.close-dialog').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
$$('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
$('#versions').addEventListener('click',async()=>{if(!await flushSave())return;try{await renderVersions();$('#versionsDialog').showModal();}catch(e){toast(e.message);}});
$('#saveVersion').addEventListener('click',async()=>{if(!await flushSave())return;try{await api('/songs/'+state.song.id+'/versions',{method:'POST',body:{label:'写作快照'}});await renderVersions();toast('当前版本已保留');}catch(e){toast(e.message);}});
$('#exportText').addEventListener('click',async()=>{try{const saved=await download(safeFilename($('#songTitle').value)+'.txt',$('#songTitle').value+'\n\n'+$('#lyrics').value+($('#notes').value?'\n\n[灵感便签]\n'+$('#notes').value:''));if(saved)toast('已导出当前文本');}catch(error){toast(error.message);}});
$('#exportBackup').addEventListener('click',async()=>{if(!await flushSave())return;try{const saved=await download('诗鹤滩备份-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(await api('/export'),null,LITE?0:2),'application/json');if(saved)toast('完整备份已导出');}catch(e){toast(e.message);}});
$('#importBackup').addEventListener('click',()=>$('#importFile').click());
$('#importFile').addEventListener('change',async()=>{
  const file=$('#importFile').files[0];if(!file)return;try{const max=LITE?litePictures.MAX_BACKUP:5*1024*1024;if(file.size>max)throw new Error('请选择小于 '+Math.round(max/(1024*1024))+' MB 的作品文件。');if(!await flushSave())return;const content=await file.text();if(file.name.toLowerCase().endsWith('.txt'))await newSong({title:file.name.replace(/\.txt$/i,''),content});else{const imported=await api('/import',{method:'POST',body:JSON.parse(content)});const bootstrap=await api('/bootstrap');state.songs=bootstrap.songs;state.favorites=bootstrap.favorites;state.feedback=bootstrap.feedback;$('#favoriteCount').textContent=state.favorites.length;if(imported.length)applySong(imported[0]);toast(`已导入 ${imported.length} 首作品副本`);}$('#dataDialog').close();}catch(e){toast(e.message);}finally{$('#importFile').value='';}
});
if(REMOTE_API||!LITE)$('#updateDictionaries')?.addEventListener('click',async()=>{try{await api('/dictionaries/update',{method:'POST',body:{}});refreshDictionaries();}catch(e){toast(e.message);}});
$('#recoverDraft').addEventListener('click',async()=>{const draft=state.pendingDraft;if(!draft)return;const oldId=state.song.id;await newSong({...draft,title:(draft.title||'未命名作品')+' · 恢复草稿'});if(state.song.id!==oldId){localStorage.removeItem(draftKey(oldId));$('#recoveryBar').hidden=true;toast('未提交的草稿已恢复为独立作品');}});
$('#dismissDraft').addEventListener('click',()=>{localStorage.removeItem(draftKey(state.song.id));state.pendingDraft=null;$('#recoveryBar').hidden=true;});
document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();flushSave();}});
window.addEventListener('beforeunload',event=>{if(state.dirty>state.saved){rememberDraft();event.preventDefault();event.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.dirty>state.saved)flushSave();});
if(AI_ENABLED)setInterval(()=>{if(!document.hidden&&!$('#assistantPanel').hidden)refreshRequests();},5000);

studio=mountStudioTools({searchExpressionText,getRhymePattern:()=>({rhymePattern:studio?.rhymeOptions()?.rhymePattern}),api,toast,flushSave,insertText,cancelSearch:cancelStaleSearch,getRhymeQuery,getSong:()=>state.song,getSongs:()=>state.songs,previewCandidate:data=>litePreviewCandidate?.(data),returnToWrite:()=>liteReturnToWrite?.(),removeSelection:context=>{if(!selectionValid(context))return false;const before=$('#lyrics').value;let start=context.start,end=context.end;if(start>0&&before[start-1]==='\n'&&before[end]==='\n')end++;else if(start===0&&before[end]==='\n')end++;replaceContent(before.slice(0,start)+before.slice(end),{edit:{start,end}});selectWriting(start,start,true);return true;},getContent:()=>$('#lyrics').value,getSelection:()=>selectionValid(state.selection)?{...state.selection}:null,getLineContext:()=>{const editor=$('#lyrics'),content=editor.value,position=editor.selectionStart,start=position===0?0:content.lastIndexOf('\n',position-1)+1,stop=content.indexOf('\n',position),end=stop<0?content.length:stop;return {songId:state.song?.id,start,end,text:content.slice(start,end),content};},appendNote:text=>{$('#notes').value+=($('#notes').value?'\n':'')+text;dirty();}});
if(LITE)$('#crossEnabled').addEventListener('change',updateLoosenessHint);

try {
  const bootstrap=await api('/bootstrap');state.songs=bootstrap.songs;state.favorites=bootstrap.favorites;state.feedback=bootstrap.feedback;state.dataDirectory=bootstrap.dataDirectory;state.projectDirectory=bootstrap.projectDirectory;state.dictionaries=bootstrap.dictionaries;
  $('#favoriteCount').textContent=state.favorites.length;renderSongs();
  const remembered=localStorage.getItem('yuyun-current-song');const id=state.songs.find(s=>s.id===remembered)?.id||state.songs[0]?.id;
  if(id)await openSong(id);else if(LITE&&bootstrap.hasDeleted)clearLiteSong();else await newSong();
  if(!state.song&&!(LITE&&bootstrap.hasDeleted))throw new Error('未能打开作品，请刷新后重试。');
  $('.app-shell').inert=false;$('.app-shell').setAttribute('aria-busy','false');
  state.lastContent=$('#lyrics').value;refreshDictionaries();
  if(bootstrap.recovered)toast('已从上次有效备份恢复作品，请导出一份完整备份。');
}catch(error){status('未能连接本地服务',true);toast(error.message);$('#lyrics').disabled=true;$('#songTitle').disabled=true;}

const saveWhenHidden=()=>{rememberDraft();flushSave();};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveWhenHidden();});
addEventListener('shihetan-pause',saveWhenHidden);
