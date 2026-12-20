import {action,element} from './ui.mjs';

export function mountToolSheet({onClose,onApplyPreview,onClearPreview,onTabChange}={}) {
  const panel=document.querySelector('.tools-panel');
  const backdrop=element('div','sheet-backdrop');
  backdrop.hidden=true;
  panel.before(backdrop);

  const chrome=element('div','sheet-chrome');
  chrome.hidden=true;
  const handleArea=element('div','sheet-handle-area');
  handleArea.setAttribute('role','button');
  handleArea.setAttribute('aria-label','拖动或点击切换半屏与全屏');
  handleArea.append(element('span','sheet-handle'));

  const headerRow=element('div','sheet-header-row');
  const contextText=element('span','sheet-context');
  const controls=element('div','sheet-header-actions');
  const sizeBtn=action('展开',()=>setDetent(detent==='half'?'full':'half'),'text-button sheet-size-btn');
  const closeBtn=action('关闭',()=>close({restoreFocus:true}),'text-button sheet-close-btn');
  controls.append(sizeBtn,closeBtn);
  headerRow.append(contextText,controls);

  const previewStrip=element('div','sheet-preview-strip');
  previewStrip.hidden=true;
  const previewLabel=element('span','sheet-preview-label');
  const previewConfirm=action('确认替换',()=>{
    if(!previewData)return;
    const data=previewData;
    clearPreview();
    onApplyPreview?.(data);
  },'secondary-button sheet-preview-apply');
  const previewCancel=action('取消',()=>clearPreview(),'text-button');
  previewStrip.append(previewLabel,previewConfirm,previewCancel);

  chrome.append(handleArea,headerRow,previewStrip);
  panel.prepend(chrome);

  let open=false,detent='half',context=null,previewData=null;
  let dragStartY=null,dragMoved=false,leaveTimer=0;
  // Tabs ride inside the sticky sheet header while the sheet is open, so 寻韵/炼字
  // stay one tap away in half-screen; they return to the page flow on close.
  const tabs=panel.querySelector('.panel-tabs');
  const reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const brief=text=>{
    const clean=[...String(text||'').trim().replace(/\s+/g,' ')];
    return clean.slice(0,12).join('')+(clean.length>12?'…':'');
  };

  function settleClosed(){
    delete document.body.dataset.sheetLeaving;
    document.body.dataset.sheet='';
    panel.classList.remove('sh-dragging');
    panel.style.transform='';
    backdrop.hidden=true;
    chrome.hidden=true;
    if(tabs&&tabs.parentElement===chrome)chrome.after(tabs);
  }

  function syncBody({immediate=false}={}){
    clearTimeout(leaveTimer);
    if(open){
      delete document.body.dataset.sheetLeaving;
      document.body.dataset.sheet=detent;
      backdrop.hidden=false;
      chrome.hidden=false;
      if(tabs&&tabs.parentElement!==chrome)chrome.insertBefore(tabs,previewStrip);
    }else if(document.body.dataset.sheet&&!immediate&&!reducedMotion()){
      document.body.dataset.sheetLeaving='true';
      leaveTimer=setTimeout(settleClosed,220);
    }else{
      settleClosed();
    }
    sizeBtn.textContent=detent==='half'?'展开':'半屏';
    if(open&&context?.text){
      contextText.textContent='原稿 · '+brief(context.text);
    }else if(open){
      contextText.textContent='对照原稿';
    }
  }

  function setDetent(next){
    detent=next==='full'?'full':'half';
    syncBody();
  }

  function openSheet(tabName,nextContext,{initialDetent='half'}={}){
    context=nextContext?{...nextContext}:null;
    clearPreview();
    open=true;
    detent=initialDetent;
    syncBody();
    panel.scrollTop=0;
    onTabChange?.(tabName);
  }

  function close({restoreFocus=false,immediate=false}={}){
    if(!open)return false;
    const prevContext=context;
    clearPreview();
    open=false;
    context=null;
    syncBody({immediate});
    onClose?.({restoreFocus,context:prevContext});
    return true;
  }

  function setPreview(data){
    if(!open||!data?.text)return;
    previewData=data;
    previewLabel.textContent='试读：「'+brief(data.text)+'」';
    previewStrip.hidden=false;
    onClearPreview?.(data);
  }

  function clearPreview(){
    if(!previewData&&previewStrip.hidden)return;
    previewData=null;
    previewStrip.hidden=true;
    onClearPreview?.(null);
  }

  function updateContext(nextContext){
    context=nextContext?{...nextContext}:null;
    if(open)syncBody();
  }

  backdrop.addEventListener('click',()=>close({restoreFocus:false}));

  function bindDrag(target,{tapToggle=false}={}){
    target.addEventListener('pointerdown',event=>{
      if(!open||event.target.closest('button,a,input,select,textarea'))return;
      dragStartY=event.clientY;dragMoved=false;
      target.setPointerCapture?.(event.pointerId);
    });
    target.addEventListener('pointermove',event=>{
      if(dragStartY===null)return;
      const delta=event.clientY-dragStartY;
      if(Math.abs(delta)>10){
        dragMoved=true;
        panel.classList.add('sh-dragging');
        const shift=delta>=0?(detent==='full'?delta*0.72:delta):Math.max(delta*0.32,-34);
        panel.style.transform=`translateY(${shift}px)`;
      }
    });
    const finish=event=>{
      if(dragStartY===null)return;
      const delta=(event?.clientY??dragStartY)-dragStartY;
      dragStartY=null;
      panel.classList.remove('sh-dragging');
      panel.style.transform='';
      if(!dragMoved){
        if(tapToggle)setDetent(detent==='half'?'full':'half');
        return;
      }
      if(delta<-40)setDetent('full');
      else if(delta>90&&detent==='half')close({restoreFocus:false});
      else if(delta>40&&detent==='full')setDetent('half');
    };
    target.addEventListener('pointerup',finish);
    target.addEventListener('pointercancel',()=>finish(null));
  }
  bindDrag(handleArea,{tapToggle:true});
  bindDrag(headerRow,{tapToggle:false});

  return {
    openSheet,close,setDetent,setPreview,clearPreview,updateContext,
    isOpen:()=>open,
    detent:()=>detent,
    context:()=>context
  };
}
