import {REMOTE_API} from '../../public/edition.js';
import {getLyricsSelection,isLyricsSelectionCurrent,restoreLyricsSelection,searchLyricsSelection,openExpressionSelection,liteEditorHost} from '../../public/app.js';
import {enhanceSheetDialog} from './ui.mjs';
import {mountCiStudio} from './ci-studio.mjs';
import {mountPaperStudio} from './paper-studio.mjs';
import {mountWritingView,openSelectionFormat} from './writing-view.mjs';
import {mountWorkLibrary} from './work-library.mjs';
import {mountVoiceMemo} from './voice-memo.mjs';
import {mountToolSheet} from './tool-sheet.mjs';
import {mountCompactRhymeUi} from './rhyme-ui.mjs';

const $=selector=>document.querySelector(selector);
const scrollPositions={write:0,rhyme:0,library:0};
let selection=null,pressedSelection=null,pressTimer,origin=null,composing=false,selectionFrame=0;
const editor=$('#lyrics');
const writer=liteEditorHost();
let writing;
const writingSurface=()=>writing?.scrollElement()||editor;

// Selection shortcut bar with unified 2-char Scheme A labels.
const selectionBar=document.createElement('div');selectionBar.className='selection-shortcut';selectionBar.hidden=true;
const selectionText=document.createElement('span');selectionText.className='selection-preview-text';
const selectionActions=document.createElement('div');selectionActions.className='selection-actions-row';
function makeSelBtn(label,className=''){
  const btn=document.createElement('button');btn.type='button';if(className)btn.className=className;btn.textContent=label;return btn;
}
const lookupButton=makeSelBtn('寻韵','selection-lookup');
const expressionButton=makeSelBtn('炼字');
const meterButton=makeSelBtn('套谱');
const formatButton=makeSelBtn('排版');
const posterButton=makeSelBtn('海报');
const stashButton=makeSelBtn('暂存');
selectionActions.append(lookupButton,expressionButton,meterButton,formatButton,posterButton,stashButton);
selectionBar.append(selectionText,selectionActions);
document.body.append(selectionBar);

const returnBar=document.createElement('div');returnBar.className='selection-shortcut selection-return';returnBar.hidden=true;
const returnText=document.createElement('span'),returnButton=makeSelBtn('回到原稿');
returnBar.append(returnText,returnButton);document.body.append(returnBar);

const preview=text=>[...text.trim().replace(/\s+/g,' ')].slice(0,12).join('')+([...text.trim().replace(/\s+/g,' ')].length>12?'…':'');

// Soft keyboard / visualViewport adaptation so bottom nav & selection bar never collide.
const baseHeight=window.innerHeight;
function syncViewport(){
  const vv=window.visualViewport;
  const focused=document.activeElement?.matches('textarea,input,[contenteditable="true"]');
  const shrunk=vv?vv.height<Math.max(baseHeight,window.innerHeight)*0.78:false;
  const keyboardOpen=Boolean(focused&&(shrunk||window.innerHeight<520));
  document.body.dataset.keyboard=keyboardOpen?'open':'';
  if(vv){
    const bottomGap=Math.max(0,window.innerHeight-vv.height-vv.offsetTop);
    document.documentElement.style.setProperty('--vv-bottom',bottomGap+'px');
  }else{
    document.documentElement.style.setProperty('--vv-bottom','0px');
  }
}
window.visualViewport?.addEventListener('resize',syncViewport);
window.visualViewport?.addEventListener('scroll',syncViewport);
document.addEventListener('focusin',()=>setTimeout(syncViewport,80));
document.addEventListener('focusout',()=>setTimeout(syncViewport,80));

const compactRhyme=mountCompactRhymeUi({
  triggerSearch:()=>writer.triggerRhymeSearch(),
  onCancel:()=>writer.cancelRhymeSearch()
});

const sheet=mountToolSheet({
  onClose({restoreFocus,context}){
    writing?.setGhost(null);
    if(restoreFocus&&context){
      if(context.fieldIndex!==undefined)ci.restoreRow(context,true);
      else restoreLyricsSelection(context,{focus:true});
    }
    origin=null;
    refreshSelection();
  },
  onApplyPreview(data){
    if(data?.text&&data?.context){
      writer.insertText(data.text,data.context);
    }
  },
  onClearPreview(data){
    if(data?.text&&data?.context){
      writing?.setGhost({
        songId:data.context.songId,
        content:data.context.content,
        start:data.context.start,
        end:data.context.end,
        text:data.text
      });
    }else{
      writing?.setGhost(null);
    }
  },
  onTabChange(name){
    if(name==='ci')ci.openCatalog();
    else writer.openToolTab(name);
  }
});

writer.registerPreviewHandler(data=>{
  if(sheet.isOpen()){
    sheet.setPreview(data);
  }
});
writer.registerReturnToWrite(()=>{
  if(sheet.isOpen())sheet.close({restoreFocus:false});
  else setView('write');
});

function refreshSelection(){
  selectionFrame=0;
  if(document.activeElement===writingSurface()&&!pressedSelection)selection=getLyricsSelection();
  const show=document.body.dataset.view==='write'&&!sheet.isOpen()&&!composing&&!writing?.composing()&&selection?.text.trim()&&isLyricsSelectionCurrent(selection)&&!document.querySelector('dialog[open]');
  selectionBar.hidden=!show;
  if(show){
    selectionText.textContent='选中 · '+preview(selection.text);
    lookupButton.setAttribute('aria-label','寻韵：'+preview(selection.text));
    expressionButton.setAttribute('aria-label','炼字：'+preview(selection.text));
    meterButton.hidden=!!selection.field;
  }
  returnBar.hidden=document.body.dataset.view!=='rhyme'||!origin||sheet.isOpen();
  if(origin)returnText.textContent='来自原稿 · '+preview(origin.text);
}
function scheduleSelection(){if(!selectionFrame)selectionFrame=requestAnimationFrame(refreshSelection);}

function setView(name){
  if(sheet.isOpen())sheet.close({restoreFocus:false,immediate:true});
  const previous=document.body.dataset.view;
  if(previous!==name)scrollPositions[previous]=scrollY;
  document.body.dataset.view=name;
  document.querySelectorAll('[data-view-button]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.viewButton===name));
  window.scrollTo(0,scrollPositions[name]||0);
  writing?.titleHeight();
  refreshSelection();
  compactRhyme?.syncModePills();
}

function returnToWriting(focus=false){
  if(sheet.isOpen()){sheet.close({restoreFocus:focus});return;}
  const source=origin;origin=null;selection=null;setView('write');
  if(source?.fieldIndex!==undefined){
    ci.restoreRow(source,focus);
  }else if(source){
    writingSurface().scrollTop=source.editorScrollTop;
    if(!restoreLyricsSelection(source,{focus})&&focus)writingSurface().focus({preventScroll:true});
  }
  refreshSelection();
}

document.addEventListener('selectionchange',scheduleSelection);
for(const event of ['select','keyup','mouseup','touchend','input'])editor.addEventListener(event,scheduleSelection);
editor.addEventListener('compositionstart',()=>{composing=true;selection=null;refreshSelection();});
editor.addEventListener('compositionend',()=>{composing=false;scheduleSelection();});
document.addEventListener('pointerdown',event=>{
  if(!writingSurface().contains(event.target)&&!event.target.closest('.ci-line-input,.ci-line-rich')&&!selectionBar.contains(event.target)){
    selection=null;pressedSelection=null;clearTimeout(pressTimer);selectionBar.hidden=true;
  }
});
document.addEventListener('selectionchange',()=>{
  const field=document.activeElement;
  if(field?.matches('.ci-line-input')&&!pressedSelection){
    const line=Number(field.dataset.line);
    const range=writer.getSong()?.lite?.meters?.find(m=>m.independent)?.ranges.find(item=>item.line===line);
    selectMeterField(field,range,line);
  }
});
function selectMeterField(field,range,index) {
  if(!range||pressedSelection)return;
  const start=field.selectionStart,end=field.selectionEnd;
  selection=start===end?null:{...writer.selection(range.start+start,range.start+end),field,fieldIndex:index};
  refreshSelection();
}

const isDesktopWide=()=>document.body.dataset.desktop==='true'&&window.innerWidth>=1024;
function openHalfSheet(tabName,source){
  origin={...source,editorScrollTop:writingSurface().scrollTop};
  selection=null;
  if(isDesktopWide()){
    if(tabName==='ci')ci.openCatalog();
    else writer.openToolTab(tabName);
    refreshSelection();
    return;
  }
  if(document.activeElement?.matches('textarea,[contenteditable="true"]'))document.activeElement.blur();
  if(document.body.dataset.view!=='write')setView('write');
  sheet.openSheet(tabName,origin,{initialDetent:'half'});
  refreshSelection();
}

function lookup(source,constraint,label,index) {
  if(!source)return;
  const ctx=index===undefined?source:{...source,fieldIndex:index};
  openHalfSheet('rhyme',ctx);
  if(label)writer.showCandidates(label,constraint,ctx);
  else searchLyricsSelection(ctx,constraint);
  compactRhyme?.syncModePills();
  compactRhyme?.syncClearButton();
}

const ci=mountCiStudio(writer,{
  tools:()=>setView('rhyme'),write:()=>setView('write'),rhyme:lookup,
  selection:()=>selection||getLyricsSelection(),
  selectField:selectMeterField,
  refreshMarks:()=>writing?.refresh(),
  clearSelection:()=>{selection=null;refreshSelection();}
});
writing=mountWritingView(writer,{ci,selectionChanged:scheduleSelection});
const paper=mountPaperStudio(writer);
mountVoiceMemo(writer);
mountWorkLibrary(writer,paper);
writing.refresh();
writing.titleHeight();
document.addEventListener('shihetan-work',writing.titleHeight);
for(const control of document.querySelectorAll('.editor-toolbar button'))
  control.addEventListener('mousedown',event=>event.preventDefault());

document.addEventListener('shihetan-replaced',({detail})=>{
  writing?.setGhost(null);
  sheet.clearPreview();
  if(origin?.songId===detail.previous.songId&&origin.content===detail.previous.content&&detail.current){
    origin={...origin,...detail.current};
    sheet.updateContext(origin);
  }
});

// Touching a button can collapse Android's native selection before click.
for(const action of [lookupButton,expressionButton,meterButton,posterButton,formatButton,stashButton]){
  action.addEventListener('pointerdown',()=>{pressedSelection=selection?{...selection}:null;clearTimeout(pressTimer);pressTimer=setTimeout(()=>{pressedSelection=null;scheduleSelection();},700);});
  action.addEventListener('pointercancel',()=>{pressedSelection=null;clearTimeout(pressTimer);scheduleSelection();});
  action.addEventListener('mousedown',event=>event.preventDefault());
  action.addEventListener('click',()=>{
    const source=pressedSelection||selection;pressedSelection=null;clearTimeout(pressTimer);
    if(!source||!isLyricsSelectionCurrent(source)){selection=null;refreshSelection();return;}
    if(action===meterButton){ci.openBinding(source);return;}
    if(action===posterButton){paper.openPoster(source);return;}
    if(action===stashButton){writer.openStashSelection(source);return;}
    if(action===formatButton){
      openSelectionFormat(writer,source,isLyricsSelectionCurrent,current=>{
        if(current.field)ci.restoreRow(current,true);
        else restoreLyricsSelection(current,{focus:true});
        scheduleSelection();
      });
      return;
    }
    if(action===expressionButton){
      openHalfSheet('expression',source);
      openExpressionSelection(source);
      return;
    }
    lookup(source,ci.rhymeContext(source));
  });
}

returnButton.addEventListener('click',()=>returnToWriting(true));
document.querySelectorAll('[data-view-button]').forEach(button=>button.addEventListener('click',()=>button.dataset.viewButton==='write'&&origin?returnToWriting():setView(button.dataset.viewButton)));
$('#songList').addEventListener('shihetan-enter-work',()=>{origin=null;selection=null;setView('write');});
$('#writeNew').addEventListener('click',async()=>{if(await writer.newSong())setView('write');});
if(!writer.getSong())setView('library');

globalThis.shihetanBack=()=>{
  const dialog=[...document.querySelectorAll('dialog[open]')].at(-1);
  if(dialog){dialog.close();scheduleSelection();return true;}
  if(sheet.isOpen()){sheet.close({restoreFocus:true});return true;}
  if(document.body.dataset.view!=='write'){returnToWriting();return true;}
  return false;
};

const licenseButton=document.createElement('button');licenseButton.className='secondary-button';licenseButton.textContent='查看完整许可文本';$('#dataDialog .dialog-body').append(licenseButton);
licenseButton.addEventListener('click',async()=>{try{const texts=await Promise.all(['zh','en','ja','metrical','MaShanZheng-OFL','ChironSung-LICENSE','Zhuque-LICENSE','WenKai-OFL','SourceHanSans-LICENSE','SourceHanSerif-LICENSE'].map(async name=>{const response=await fetch('/licenses/'+name+'.txt');if(!response.ok)throw new Error('许可文本未能载入');return await response.text();}));$('#noticeText').textContent=texts.join('\n\n────────────────\n\n');$('#noticeDialog').showModal();}catch(error){$('#updateMessage').textContent=error.message;}});

// PWA mode (iOS Safari / standalone Home Screen / mobile web preview): skip on native Android and local desktop HTTP server.
if(!globalThis.ShiheTan&&!REMOTE_API){
  const isStandalone=window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
  const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  navigator.storage?.persist?.().catch(()=>{});
  const guideEl=document.createElement('p');
  guideEl.className='small-text pwa-guide';
  guideEl.textContent=isStandalone
    ?'已作为主屏幕独立应用运行，数据保存在本机，建议定期导出完整备份。'
    :isIOS
      ?'在 iPhone / iPad 上点 Safari 底部「分享 → 添加到主屏幕」，可全屏独立运行并避免系统自动清理本机数据。'
      :'PWA 网页离线模式：手机上可通过浏览器「添加到主屏幕」作为独立应用使用。';
  const updateMsg=$('#updateMessage');
  if(updateMsg)updateMsg.after(guideEl);
  else $('#dataDialog .dialog-body').prepend(guideEl);

  if('serviceWorker' in navigator){
    const offlineBtn=document.createElement('button');
    offlineBtn.type='button';
    offlineBtn.id='cacheOfflineCore';
    offlineBtn.className='secondary-button pwa-offline-btn';
    offlineBtn.textContent='缓存离线中文韵库与词谱（约 30 MB）';
    const updateBtn=$('#updateDictionaries');
    if(updateBtn)updateBtn.after(offlineBtn);
    else guideEl.before(offlineBtn);

    let swReg=null;
    const syncOfflineStatus=async()=>{
      const worker=swReg?.active||navigator.serviceWorker.controller;
      if(!worker)return;
      const channel=new MessageChannel();
      channel.port1.onmessage=({data})=>{
        if(data?.type==='OFFLINE_STATUS'&&data.ready){
          offlineBtn.textContent='核心离线包已就绪（中文韵库 + 词谱 + 主字体）';
        }
      };
      worker.postMessage({type:'CHECK_OFFLINE_STATUS'},[channel.port2]);
    };
    navigator.serviceWorker.addEventListener('message',({data})=>{
      if(data?.type==='PRECACHE_PROGRESS'){
        offlineBtn.textContent=`正在缓存核心离线包 (${data.done}/${data.total})…`;
      }else if(data?.type==='PRECACHE_DONE'){
        offlineBtn.disabled=false;
        if(data.ok){
          offlineBtn.textContent='核心离线包已就绪（中文韵库 + 词谱 + 主字体）';
          writer.toast('离线包已缓存：断网也能写词、查中文韵与填词谱');
        }else{
          offlineBtn.textContent='重试缓存离线包';
          guideEl.textContent=data.error||'缓存未完成，请检查网络后重试。';
        }
      }
    });
    offlineBtn.addEventListener('click',async()=>{
      offlineBtn.disabled=true;
      offlineBtn.textContent='正在准备离线缓存…';
      try{
        const ready=await navigator.serviceWorker.ready;
        const worker=ready.active||navigator.serviceWorker.controller;
        if(!worker)throw new Error('离线服务尚未就绪，请刷新页面后再试。');
        worker.postMessage({type:'PRECACHE_OFFLINE'});
      }catch(error){
        offlineBtn.disabled=false;
        offlineBtn.textContent='缓存离线中文韵库与词谱（约 30 MB）';
        guideEl.textContent=error.message;
      }
    });
    navigator.serviceWorker.register('/sw.js').then(reg=>{
      swReg=reg;
      navigator.serviceWorker.ready.then(syncOfflineStatus);
    }).catch(()=>{
      offlineBtn.hidden=true;
    });
  }
}

// Upgrade static / shared dialogs with mobile bottom-sheet drag-to-dismiss and backdrop tap.
for(const dlg of document.querySelectorAll('dialog'))enhanceSheetDialog(dlg);

// Subtle breathing pulse on save status dot when a save lands.
const saveStatusEl=$('#saveStatus');
if(saveStatusEl){
  let lastSavedText=saveStatusEl.textContent;
  new MutationObserver(()=>{
    const next=saveStatusEl.textContent;
    if(next!==lastSavedText){
      lastSavedText=next;
      if(next==='已保存到本机'&&!saveStatusEl.classList.contains('error')){
        saveStatusEl.classList.remove('sh-pulse');
        void saveStatusEl.offsetWidth;
        saveStatusEl.classList.add('sh-pulse');
      }
    }
  }).observe(saveStatusEl,{characterData:true,childList:true,subtree:true});
}
