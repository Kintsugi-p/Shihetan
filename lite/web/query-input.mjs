import {rhymeSegments} from '../../src/query-segments.mjs';
import {action,dialogFrame,element} from './ui.mjs';

export function mountQueryInput({input, onSegment}) {
  const panel=document.createElement('label');
  panel.className='query-segment';
  panel.hidden=true;
  panel.textContent='实际查这一句';
  const selector=document.createElement('select');
  panel.append(selector);
  input.after(panel);
  let segments=[],selected=0,original='';
  function sync() {
    if(original===input.value)return;
    original=input.value;
    segments=rhymeSegments(original);
    selected=Math.max(0,segments.length-1);
    selector.replaceChildren(...segments.map(({text},index)=>{
      const option=document.createElement('option');
      option.value=index;
      option.textContent=(index+1)+' · '+(text.length>42?text.slice(0,42)+'…':text);
      return option;
    }));
    selector.value=String(selected);
    panel.hidden=segments.length<2;
  }
  input.addEventListener('input',sync);
  selector.addEventListener('change',()=>{selected=Number(selector.value);onSegment();});
  return {active(){sync();return segments[selected]||{text:'',start:0,end:0};}};
}

export function choosePinyin(unit, apply) {
  const dialog=document.createElement('dialog');
  dialog.className='lite-pinyin-dialog';
  dialog.innerHTML='<form method="dialog"><div class="dialog-header"><h2></h2><button class="icon-button" value="cancel" aria-label="关闭">×</button></div><div class="dialog-body"><div class="pinyin-options"></div><label class="standalone-label">手动拼音<input aria-label="手动拼音" placeholder="如 zhong4"></label><div class="button-row"><button type="button" class="secondary-button" data-apply>使用拼音</button><button type="button" class="text-button" data-reset>用词典读音</button></div></div></form>';
  dialog.querySelector('h2').textContent='选择「'+unit.char+'」的读音';
  const use=reading=>{dialog.close();apply(reading);};
  for(const reading of unit.options||[]) {
    const button=document.createElement('button');
    button.type='button';
    button.className='secondary-button';
    button.textContent=reading;
    button.setAttribute('aria-pressed',reading===unit.label);
    button.addEventListener('click',()=>use(reading));
    dialog.querySelector('.pinyin-options').append(button);
  }
  dialog.querySelector('[data-apply]').onclick=()=>{
    const reading=dialog.querySelector('input').value.trim();
    if(reading)use(reading);
  };
  dialog.querySelector('[data-reset]').onclick=()=>use('');
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
}

export function chooseHistorical(unit,apply) {
  const {dialog,body}=dialogFrame('「'+unit.char+'」的古音','lite-pinyin-dialog');
  if(!unit.options.length)body.append(element('p','small-text','词林正韵索引暂缺这个字。'));
  for(const option of unit.options) {
    const control=action(option.label,()=>{dialog.close();apply(option.id);},'secondary-button');
    control.setAttribute('aria-pressed',unit.selected===option.id);
    body.append(control);
  }
  if(unit.selected)body.append(action('清除手选读音',()=>{dialog.close();apply('');}));
  dialog.showModal();
}
