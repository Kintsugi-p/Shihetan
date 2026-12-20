import {element} from './ui.mjs';
import {formatPieces} from './text-format.mjs';
import {fontStack} from './paper-colors.mjs';

const isBlock=node=>node.nodeType===1&&/^(DIV|P|LI)$/.test(node.tagName);
const markText={p:'○',z:'●','*':'◎','?':'◌'};

export function countLineUnits(line,language='zh') {
  const trimmed=line.trim();
  if(!trimmed)return 0;
  let total=0;
  const han=trimmed.match(/\p{Script=Han}/gu);
  if(han)total+=han.length;
  const kana=trimmed.match(/[\p{Script=Hiragana}\p{Script=Katakana}ー]/gu);
  if(kana){
    for(const ch of kana){
      if(!/[ゃゅょぁぃぅぇぉャュョァィゥェォゎヮ]/.test(ch))total+=1;
    }
  }
  const latin=trimmed.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g);
  if(latin){
    for(const word of latin){
      if(language==='en'||!han){
        const clean=word.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/,'').replace(/^y/,'');
        const groups=clean.match(/[aeiouy]+/g);
        total+=Math.max(1,groups?groups.length:1);
      }else total+=1;
    }
  }
  const digits=trimmed.match(/\d+/g);
  if(digits)total+=digits.length;
  return total;
}

// Browser input and IME may split text nodes or create blocks. This map gives
// native DOM selections the same UTF-16 offsets as the plain-text workspace.
export function readEditable(root) {
  const offsets=new WeakMap(),points=[];
  const chunks=[];
  let length=0;
  function write(text){chunks.push(text);length+=text.length;}
  function walk(node) {
    if(node.nodeType===3){
      offsets.set(node,length);
      points.push({node,start:length,end:length+node.length});
      write(node.data);
      return;
    }
    const boundaries=[];
    let previous;
    for(const [index,child] of [...node.childNodes].entries()){
      if(index&&(isBlock(child)||isBlock(previous)))write('\n');
      boundaries.push(length);
      if(child.nodeName==='BR'){
        offsets.set(child,[length]);
        if(child.nextSibling||node!==root&&!isBlock(node))write('\n');
      }else walk(child);
      previous=child;
    }
    if(!node.firstChild||node.firstChild.nodeName==='BR')points.push({node,start:length,end:length});
    boundaries.push(length);offsets.set(node,boundaries);
  }
  walk(root);
  function offset(node,index) {
    const base=offsets.get(node);
    return typeof base==='number'?base+index:base?.[index];
  }
  function point(at) {
    const value=Math.min(Math.max(at,0),length);
    let previous;
    for(const item of points){
      if(item.start>value)break;
      previous=item;
      if(item.end>=value)return [item.node,value-item.start];
    }
    return previous?[previous.node,previous.end-previous.start]:[root,0];
  }
  return {text:chunks.join(''),offset,point};
}

export function mountLyricSurface(native,{onInput,onSelect,onMark,onRhymeInspect,onHistory,onCompose,onEnter}={}) {
  const surface=element('div','lite-lyrics');
  surface.contentEditable='true';
  surface.setAttribute('role','textbox');
  surface.setAttribute('aria-multiline','true');
  surface.setAttribute('aria-label',native.getAttribute('aria-label'));
  surface.spellcheck=false;
  surface.hidden=true;
  native.before(surface);
  let model,queued,key='',marks,rhymeMarks,ghostState,composing=false,compositionTimer,preEdit,committing=false,markPress;
  const atDocumentSelection=()=>surface.ownerDocument.getSelection();

  function getRange(reader=readEditable(surface)) {
    if(ghostState)return null;
    const selection=atDocumentSelection();
    if(!selection?.anchorNode||!surface.contains(selection.anchorNode)||!surface.contains(selection.focusNode))return null;
    const anchor=reader.offset(selection.anchorNode,selection.anchorOffset);
    const focus=reader.offset(selection.focusNode,selection.focusOffset);
    if(anchor===undefined||focus===undefined)return null;
    return {start:Math.min(anchor,focus),end:Math.max(anchor,focus),backward:focus<anchor};
  }
  function select(start,end,focus=false,backward=false) {
    if(surface.hidden||ghostState)return;
    if(focus)surface.focus({preventScroll:true});
    if(document.activeElement!==surface)return;
    const reader=readEditable(surface);
    const head=reader.point(backward?end:start),tail=reader.point(backward?start:end);
    atDocumentSelection().setBaseAndExtent(...head,...tail);
  }
  function updateSelection() {
    if(surface.hidden||ghostState||document.activeElement!==surface||composing||committing)return;
    const range=getRange();
    if(range)onSelect?.(range);
  }
  function commit() {
    if(ghostState)return;
    const reader=readEditable(surface);
    const {start,end}=getRange(reader)||{start:reader.text.length,end:reader.text.length};
    const changed=model?.text!==reader.text;
    if(changed)key='';
    committing=true;
    onInput(reader.text,{start,end},preEdit);
    preEdit=undefined;committing=false;
    if(queued){const latest=queued;queued=null;sync(latest);}
    else if(changed&&model?.text===reader.text)sync(model);
    updateSelection();
  }
  function change(value) {
    if(ghostState)return;
    const range=getRange();
    if(!range||!model)return;
    const {start,end}=range;
    const text=model.text.slice(0,start)+value+model.text.slice(end);
    const cursor=start+value.length;
    onInput(text,{start:cursor,end:cursor},{start,end});
  }
  function history(event,redo) {event.preventDefault();onHistory?.(redo);}
  surface.addEventListener('beforeinput',event=>{
    if(ghostState){event.preventDefault();return;}
    if(event.isComposing||composing)return;
    if(event.cancelable&&['historyUndo','historyRedo'].includes(event.inputType)){
      history(event,event.inputType==='historyRedo');return;
    }
    if(event.cancelable&&['insertParagraph','insertLineBreak'].includes(event.inputType)){
      event.preventDefault();
      if(onEnter)onEnter();
      else change('\n');
      return;
    }
    const range=getRange();
    preEdit=range&&{...range,type:event.inputType};
  });
  surface.addEventListener('input',event=>{if(!ghostState&&!event.isComposing&&!composing)commit();});
  surface.addEventListener('compositionstart',()=>{
    if(ghostState)return;
    preEdit=getRange();composing=true;onCompose?.(true);
  });
  surface.addEventListener('compositionend',()=>{
    clearTimeout(compositionTimer);
    compositionTimer=setTimeout(()=>{
      composing=false;commit();onCompose?.(false);
    },0);
  });
  surface.addEventListener('paste',event=>{
    if(ghostState||!event.clipboardData)return;
    event.preventDefault();
    change(event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n'));
  });
  surface.addEventListener('drop',event=>event.preventDefault());
  surface.addEventListener('keydown',event=>{
    if(ghostState||event.isComposing||composing)return;
    const key=event.key.toLowerCase();
    if((event.ctrlKey||event.metaKey)&&(key==='z'||key==='y'))history(event,key==='y'||event.shiftKey);
  });
  surface.addEventListener('pointerdown',event=>{
    if(ghostState||composing)return;
    const glyph=event.target.closest('[data-tone-at]');
    if(glyph){
      const rect=glyph.getBoundingClientRect(),font=parseFloat(getComputedStyle(glyph).fontSize);
      if(event.clientY<=rect.top+font*.65){
        event.preventDefault();
        markPress={kind:'tone',at:Number(glyph.dataset.toneAt),id:event.pointerId,x:event.clientX,y:event.clientY};
        return;
      }
    }
    const rhymeNode=event.target.closest('[data-rhyme-at]');
    if(rhymeNode){
      markPress={kind:'rhyme',at:Number(rhymeNode.dataset.rhymeAt),id:event.pointerId,x:event.clientX,y:event.clientY};
    }
  });
  surface.addEventListener('pointercancel',()=>markPress=null);
  surface.addEventListener('pointerup',event=>{
    const press=markPress;markPress=null;
    if(press?.id!==event.pointerId||Math.hypot(event.clientX-press.x,event.clientY-press.y)>8)return;
    if(press.kind==='tone'){
      const mark=marks?.get(press.at);
      if(mark)onMark?.(mark);
      return;
    }
    if(press.kind==='rhyme'){
      const sel=atDocumentSelection();
      if(sel&&!sel.isCollapsed)return;
      const info=rhymeMarks?.get(press.at);
      if(info?.inspect)onRhymeInspect?.(info);
    }
  });
  document.addEventListener('selectionchange',updateSelection);
  surface.addEventListener('keyup',updateSelection);

  function sync(next) {
    if(composing||committing){queued=next;return;}
    const {text,formats,paragraphs,offset=0,visible,active=true,selection,ghost=null,showLineCounts=false,language='zh'}=next;
    const effectiveActive=active||!!ghost||!!showLineCounts||!!next.rhymeMarks?.size;
    const switching=!surface.hidden!==effectiveActive;
    const wasFocused=document.activeElement===surface||document.activeElement===native;
    const caret=document.activeElement===surface&&!ghostState&&model?.id===next.id&&model.text===text?getRange()||selection:selection;
    const scroll=(surface.hidden?native:surface).scrollTop;
    model=next;
    surface.hidden=!effectiveActive||!visible;
    native.hidden=effectiveActive||!visible;
    surface.contentEditable=ghost?'false':'true';
    surface.classList.toggle('has-line-counts',!!showLineCounts);
    surface.classList.toggle('has-ghost-preview',!!ghost);
    if(!effectiveActive||!visible){
      ghostState=null;
      if(visible&&wasFocused&&switching){
        native.focus({preventScroll:true});
        native.setSelectionRange(caret.start,caret.end,caret.backward?'backward':'forward');
        native.scrollTop=scroll;
      }
      return;
    }
    const currentKey=JSON.stringify([next.id,text,formats,paragraphs,offset,next.placeholder,!!showLineCounts,language,ghost]);
    if(key!==currentKey||marks!==next.marks||rhymeMarks!==next.rhymeMarks) {
      key=currentKey;marks=next.marks;rhymeMarks=next.rhymeMarks;ghostState=ghost;
      const rows=renderLyricRows(next);
      surface.replaceChildren(...rows);
      if(ghost){
        const previewNode=surface.querySelector('.lyric-ghost');
        previewNode?.scrollIntoView({block:'center',behavior:'smooth'});
      }
    }
    surface.dataset.placeholder=text?'':next.placeholder||'';
    if(wasFocused&&!ghost){
      if(switching)surface.focus({preventScroll:true});
      select(caret.start,caret.end,false,caret.backward);
    }
    if(!ghost)surface.scrollTop=scroll;
  }
  return {
    surface,sync,getRange,select,
    active:()=>!surface.hidden,composing:()=>composing,
    scrollElement:()=>surface.hidden?native:surface,
    destroy(){clearTimeout(compositionTimer);document.removeEventListener('selectionchange',updateSelection);}
  };
}

function renderLyricRows({text,formats,paragraphs,marks,rhymeMarks,ghost,showLineCounts=false,language='zh',offset=0}) {
  const rows=[],byLine=new Map(paragraphs?.map(row=>[row.at,row]));
  let at=offset;
  for(const line of text.split('\n')){
    const row=element('div','lyric-line');
    const layout=byLine.get(at);
    if(layout?.align)row.dataset.align=layout.align;
    if(layout?.spacing)row.style.setProperty('--lyric-spacing',layout.spacing);
    if(showLineCounts){
      const count=countLineUnits(line,language);
      if(count>0)row.dataset.count=String(count);
    }
    const lineEnd=at+line.length;
    if(!line){
      if(ghost&&ghost.start===at&&ghost.end===at){
        row.append(element('span','lyric-ghost',ghost.text));
      }else row.append(element('br'));
      rows.push(row);at=lineEnd+1;continue;
    }
    if(ghost&&ghost.start<=lineEnd&&ghost.end>=at){
      const gStart=Math.max(at,ghost.start),gEnd=Math.min(lineEnd,ghost.end);
      if(gStart>at)row.append(document.createTextNode(text.slice(at-offset,gStart-offset)));
      if(ghost.start>=at&&ghost.start<=lineEnd){
        const wrap=element('span','lyric-ghost-wrap');
        if(gEnd>gStart)wrap.append(element('span','lyric-ghost-old',text.slice(gStart-offset,gEnd-offset)));
        wrap.append(element('span','lyric-ghost',ghost.text));
        row.append(wrap);
      }
      if(gEnd<lineEnd)row.append(document.createTextNode(text.slice(gEnd-offset,lineEnd-offset)));
      rows.push(row);at=lineEnd+1;continue;
    }
    for(const run of formatPieces(formats,at,lineEnd)) {
      const span=element('span');
      if(run.font)span.style.fontFamily=fontStack(run.font);
      if(run.size)span.style.fontSize=run.size+'px';
      if(run.ink)span.style.color=run.ink;
      const textRun=text.slice(run.start-offset,run.end-offset);
      if(!marks?.size&&!rhymeMarks?.size)span.textContent=textRun;
      else{
        let position=run.start,buffer='';
        for(const char of textRun){
          const mark=marks?.get(position);
          const rhyme=rhymeMarks?.get(position);
          if(mark||rhyme){
            if(buffer){span.append(buffer);buffer='';}
            const cls=mark?(rhyme?'lyric-glyph lyric-rhyme-char':'lyric-glyph'):'lyric-rhyme-char';
            const glyph=element('span',cls,char);
            if(mark){
              glyph.dataset.toneAt=position;
              glyph.dataset.mark=markText[mark.tone]||markText['?'];
              if(mark.rhyme)glyph.dataset.rhyme=mark.rhyme;
              if(mark.issue)glyph.dataset.issue=mark.issue;
            }
            if(rhyme){
              glyph.dataset.rhymeGroup=String(rhyme.groupIndex);
              if(rhyme.rhymeKind==='cross')glyph.dataset.rhymeKind='cross';
              if(rhyme.internal)glyph.dataset.rhymeInternal='true';
              if(rhyme.inspect)glyph.dataset.rhymeAt=position;
            }
            span.append(glyph);
          }else buffer+=char;
          position+=char.length;
        }
        if(buffer)span.append(buffer);
      }
      row.append(span);
    }
    rows.push(row);at=lineEnd+1;
  }
  return rows;
}
