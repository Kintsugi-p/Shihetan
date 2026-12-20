export function element(tag,className='',text) {
  const result=document.createElement(tag);
  if(className)result.className=className;
  if(text!==undefined)result.textContent=text;
  return result;
}
export function action(text,onClick,className='text-button') {
  const button=element('button',className,text);
  button.type='button';
  button.addEventListener('click',onClick);
  return button;
}
export function selectField(name,options,value) {
  const label=element('label','standalone-label',name);
  const input=element('select');
  for(const [key,title] of options) {
    const option=element('option','',title);
    option.value=key;
    input.append(option);
  }
  if(value!==undefined)input.value=String(value);
  label.append(input);
  return {label,input};
}
export function enhanceSheetDialog(dialog) {
  if(!dialog||dialog.dataset.sheetBound)return dialog;
  dialog.dataset.sheetBound='1';
  let backdropDown=false;
  dialog.addEventListener('pointerdown',event=>{
    if(event.target!==dialog){backdropDown=false;return;}
    const rect=dialog.getBoundingClientRect();
    backdropDown=event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;
  });
  dialog.addEventListener('click',event=>{
    if(!backdropDown||event.target!==dialog)return;
    backdropDown=false;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
  });

  const header=dialog.querySelector('.dialog-header');
  if(header){
    let startY=null,dragging=false;
    header.addEventListener('pointerdown',event=>{
      if(window.innerWidth>640)return;
      if(event.target.closest('button,a,input,select,textarea'))return;
      startY=event.clientY;dragging=false;
      header.setPointerCapture?.(event.pointerId);
    });
    header.addEventListener('pointermove',event=>{
      if(startY===null)return;
      const delta=Math.max(0,event.clientY-startY);
      if(delta>8){
        dragging=true;
        dialog.classList.add('sh-dragging');
        dialog.style.transform=`translateY(${delta}px)`;
      }
    });
    const finish=event=>{
      if(startY===null)return;
      const delta=Math.max(0,(event?.clientY??startY)-startY);
      startY=null;
      dialog.classList.remove('sh-dragging');
      if(dragging&&delta>90){
        dragging=false;
        dialog.style.transform='';
        dialog.close();
        return;
      }
      dragging=false;
      dialog.style.transform='';
    };
    header.addEventListener('pointerup',finish);
    header.addEventListener('pointercancel',()=>finish(null));
  }
  dialog.addEventListener('close',()=>{
    dialog.classList.remove('sh-dragging');
    dialog.style.transform='';
    backdropDown=false;
  });
  return dialog;
}
export function dialogFrame(title,className='') {
  const dialog=element('dialog','wide-dialog '+className);
  const heading=element('div','dialog-header');
  const close=action('×',()=>dialog.close(),'icon-button');
  close.setAttribute('aria-label','关闭'+title);
  heading.append(element('h2','',title),close);
  const body=element('div','dialog-body');
  dialog.append(heading,body);
  enhanceSheetDialog(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  return {dialog,body};
}
