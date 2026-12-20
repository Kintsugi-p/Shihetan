import {action,dialogFrame,element,selectField} from './ui.mjs';
import {mountLyricSurface} from './lyric-surface.mjs';
import {choosePinyin} from './query-input.mjs';
import {defaultPaper} from './song-data.mjs';
import {changeTextFormat,selectionStyles} from './text-format.mjs';
import {fontControl} from './font-studio.mjs';
import {lineKey} from '../../src/music-utils.mjs';

const han=/^\p{Script=Han}$/u;
const toneNames={p:'平',z:'仄','?':'待确认'};
const langNames={zh:'中文',ja:'日语',en:'英语'};

export function mountWritingView(host,navigate) {
  const native=document.querySelector('#lyrics');
  const title=document.querySelector('#songTitle');
  let marksEnterTimer=0;
  function flashMarksEnter(){
    const el=surface.scrollElement();
    if(!el)return;
    clearTimeout(marksEnterTimer);
    el.classList.add('sh-marks-enter');
    marksEnterTimer=setTimeout(()=>el.classList.remove('sh-marks-enter'),360);
  }
  const toneButton=action('平仄',()=>{
    const song=host.getSong();
    if(!song)return;
    const next=!showsTones(song);
    if(next)flashMarksEnter();
    host.updateLiteMetadata({...song.lite,showTones:next},{undoable:false});
  },'quiet-button tone-switch');
  toneButton.setAttribute('aria-label','平仄');

  const rhymeButton=action('韵色',()=>{
    const song=host.getSong();
    if(!song)return;
    const next=!showsRhymeColors(song);
    if(next)flashMarksEnter();
    host.updateLiteMetadata({...song.lite,showRhymeColors:next},{undoable:false});
  },'quiet-button rhyme-color-switch');
  rhymeButton.setAttribute('aria-label','韵色');

  const depthLabels=['','单押','双押','三押'];
  const rhymeDepthButton=action('单押',()=>{
    const song=host.getSong();
    if(!song)return;
    const current=song.lite?.rhymeColor?.count||1;
    const next=(current%3)+1;
    const rc={count:next,internal:!!song.lite?.rhymeColor?.internal};
    flashMarksEnter();
    host.updateLiteMetadata({...song.lite,rhymeColor:rc},{undoable:false});
  },'quiet-button rhyme-sub-switch');
  rhymeDepthButton.hidden=true;

  const internalButton=action('句中',()=>{
    const song=host.getSong();
    if(!song)return;
    const rc={count:song.lite?.rhymeColor?.count||1,internal:!song.lite?.rhymeColor?.internal};
    flashMarksEnter();
    host.updateLiteMetadata({...song.lite,rhymeColor:rc},{undoable:false});
  },'quiet-button rhyme-sub-switch');
  internalButton.hidden=true;

  document.querySelector('.document-actions').prepend(toneButton,rhymeButton,rhymeDepthButton,internalButton);

  let readingKey,readingTimer,request=0,ordinary=new Map();
  let rhymeKey,rhymeTimer,rhymeSeq=0,rhymeMarks=new Map();
  let latestOrdinary,latestBound,displayed,marks;
  let ghost=null;

  const surface=mountLyricSurface(native,{
    onInput:host.acceptRichInput,
    onSelect:({start,end})=>{host.mirrorSelection(start,end);navigate.selectionChanged();},
    onHistory:redo=>redo?host.redo():host.undo(),
    onCompose:()=>navigate.selectionChanged(),
    onMark:({inspect})=>inspect(),
    onRhymeInspect:({inspect})=>inspect()
  });
  host.registerTextView({
    active:surface.active,select:surface.select,
    composing:()=>surface.composing()||navigate.ci.composing()
  });
  function showsTones(song){return song?.lite?.showTones??!!song?.lite?.meters?.some(meter=>!meter.hidden);}
  function showsRhymeColors(song){return !!song?.lite?.showRhymeColors;}
  function showsLineCounts(song){return song?.lite?.showLineCounts??true;}

  function titleHeight() {
    if(!title.getClientRects().length)return;
    title.style.height='0px';
    title.style.height=title.scrollHeight+'px';
  }
  title.addEventListener('input',titleHeight);
  title.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){
      event.preventDefault();
      const end=host.content().length;
      host.selectWriting(end,end,true);
    }
  });
  window.addEventListener('resize',titleHeight);
  document.fonts.addEventListener('loadingdone',titleHeight);
  function showReading(unit,songId,content) {
    if(host.getSong()?.id!==songId||host.content()!==content)return;
    const tone=toneNames[toneFor(unit)];
    const {dialog,body}=dialogFrame('「'+unit.char+'」');
    body.append(element('p','',unit.label==='?'?tone:unit.label+' · '+tone));
    body.append(action('选音',()=>{
      dialog.close();
      choosePinyin(unit,value=>{
        const song=host.getSong();
        if(song?.id!==songId||host.content()!==content)return;
        const lite=song.lite||{};
        const previous=lite.readings?.find(item=>item.at===unit.start);
        const reading={...previous,at:unit.start,char:unit.char,reading:value};
        const readings=[...(lite.readings||[]).filter(item=>item.at!==unit.start),reading];
        host.updateLiteMetadata({...lite,readings});
      });
    },'secondary-button'));
    dialog.showModal();
  }
  const toneFor=unit=>['1','2'].includes(unit.tone)?'p':['3','4'].includes(unit.tone)?'z':'?';

  function queueReadings(song,content,show) {
    const key=JSON.stringify([song?.id,content,song?.lite?.readings,show]);
    if(key===readingKey)return;
    readingKey=key;ordinary=new Map();clearTimeout(readingTimer);
    const sequence=++request;
    if(!show||!content||!/[\p{Script=Han}]/u.test(content))return;
    const read=async()=>{
      if(sequence!==request)return;
      try {
        const result=await host.api('/reading-options',{method:'POST',body:{language:'zh',query:content,readingChoices:song.lite?.readings}});
        if(sequence!==request)return;
        ordinary=new Map(result.units.filter(unit=>han.test(unit.char)).map(unit=>[unit.start,{
          tone:toneFor(unit),inspect:()=>showReading(unit,song.id,content)
        }]));
        refresh();
      } catch(error) {
        if(sequence!==request)return;
        if(error.name==='AbortError')readingTimer=setTimeout(read,350);
        else host.toast(error.message);
      }
    };
    readingTimer=setTimeout(read,140);
  }

  function buildLineSettings(content,lineLanguages) {
    if(!lineLanguages||!Object.keys(lineLanguages).length)return {};
    const settings={},occurrences=new Map();
    for(const text of content.split('\n')){
      if(!text.trim()||/^\s*[\[【].+[\]】]\s*$/.test(text))continue;
      const occurrence=occurrences.get(text)||0;occurrences.set(text,occurrence+1);
      const key=lineKey(text,occurrence);
      const lang=lineLanguages[key];
      if(lang)settings[key]={sourceText:text,language:lang};
    }
    return settings;
  }

  function inspectRhymeTail(line,tailText,charAt,char,songId,content) {
    if(host.getSong()?.id!==songId||host.content()!==content)return;
    const {dialog,body}=dialogFrame('「'+tailText+'」');
    const langLabel=langNames[line.tailLanguage]||langNames[line.language]||'';
    const parts=[langLabel,line.tailReading].filter(Boolean);
    if(line.tailGroup)parts.push(line.tailGroup+'辙');
    else if(line.tailBlock?.vowel&&line.tailBlock.vowel!=='unknown'){
      parts.push('音核 '+line.tailBlock.vowel+(line.tailBlock.coda?'+'+line.tailBlock.coda:''));
    }
    body.append(element('p','small-text',parts.join(' · ')));

    const peers=(line.groupMembers||[]).filter(m=>m.lineIndex!==line.index);
    if(peers.length){
      body.append(element('p','rhyme-inspect-heading','同色押韵行（'+line.group+' 组）'));
      const list=element('div','rhyme-inspect-list');
      for(const peer of peers){
        const row=element('div','rhyme-inspect-item');
        const head=element('div','rhyme-inspect-row');
        head.append(
          element('strong','',`第 ${peer.lineIndex+1} 行 · ${peer.text}`),
          element('span','rhyme-inspect-lang',langNames[peer.language]||peer.language)
        );
        const detail=[peer.reading,peer.group?peer.group+'辙':'',peer.relation].filter(Boolean).join(' · ');
        row.append(head,element('p','small-text',detail));
        if(peer.conditions?.length){
          row.append(element('p','small-text rhyme-inspect-note',peer.conditions[0]));
        }
        list.append(row);
      }
      body.append(list);
    }

    const currentLang=host.getSong()?.lite?.lineLanguages?.[line.key]||'';
    const langField=selectField('此行语言识别',[['','自动识别'],['zh','中文'],['ja','日语 / 罗马音'],['en','英语']],currentLang);
    langField.input.addEventListener('change',()=>{
      const song=host.getSong();
      if(!song||song.id!==songId||host.content()!==content)return;
      const lite={...(song.lite||{})};
      const nextLangs={...(lite.lineLanguages||{})};
      if(langField.input.value)nextLangs[line.key]=langField.input.value;
      else delete nextLangs[line.key];
      if(Object.keys(nextLangs).length)lite.lineLanguages=nextLangs;
      else delete lite.lineLanguages;
      host.updateLiteMetadata(lite,{undoable:false});
      dialog.close();
    });
    body.append(langField.label);

    if(han.test(char)&&(line.tailLanguage==='zh'||line.language==='zh')){
      body.append(action('多音字选音',async()=>{
        dialog.close();
        try{
          const res=await host.api('/reading-options',{method:'POST',body:{language:'zh',query:char,readingChoices:host.getSong()?.lite?.readings?.filter(r=>r.at===charAt).map(r=>({...r,at:0}))}});
          const unit=res.units?.[0];
          if(unit&&host.getSong()?.id===songId&&host.content()===content){
            choosePinyin({...unit,start:charAt},value=>{
              const song=host.getSong();
              if(song?.id!==songId||host.content()!==content)return;
              const lite=song.lite||{};
              const previous=lite.readings?.find(item=>item.at===charAt);
              const reading={...previous,at:charAt,char,reading:value};
              const readings=[...(lite.readings||[]).filter(item=>item.at!==charAt),reading];
              host.updateLiteMetadata({...lite,readings});
            });
          }
        }catch(err){host.toast(err.message);}
      },'secondary-button'));
    }
    dialog.showModal();
  }

  function queueRhymeColors(song,content,show) {
    const rcCount=song?.lite?.rhymeColor?.count||1;
    const rcInternal=!!song?.lite?.rhymeColor?.internal;
    const key=JSON.stringify([song?.id,song?.language,content,song?.lite?.readings,song?.lite?.lineLanguages,rcCount,rcInternal,show]);
    if(key===rhymeKey)return;
    rhymeKey=key;rhymeMarks=new Map();clearTimeout(rhymeTimer);
    const seq=++rhymeSeq;
    if(!show||!content.trim())return;
    const run=async()=>{
      if(seq!==rhymeSeq)return;
      try{
        const lang=song.language||'zh';
        const lineSettings=buildLineSettings(content,song.lite?.lineLanguages);
        const result=await host.api('/analyze-lyrics',{method:'POST',body:{
          content,language:lang,count:rcCount,looseness:'natural',
          crossLanguage:false,singingCross:true,includeInternal:rcInternal,joinJapanese:true,
          writingData:{repeatExceptions:[],lineSettings},
          readingChoices:song.lite?.readings
        }});
        if(seq!==rhymeSeq)return;
        const next=new Map();
        const rawLines=content.split('\n');
        const lineStarts=[];
        let cursor=0;
        for(const raw of rawLines){lineStarts.push(cursor);cursor+=raw.length+1;}
        // Only color rhyme groups shared by 2+ lines so every colored tail represents an actual rhyme resonance.
        const groupCounts=new Map();
        for(const line of result.lines){
          if(line.blank||!line.group||line.group==='?')continue;
          groupCounts.set(line.group,(groupCounts.get(line.group)||0)+1);
        }
        const groupPalette=new Map();
        let nextColor=0;
        for(const line of result.lines){
          if(line.blank||!line.end||!line.group||line.group==='?')continue;
          if((groupCounts.get(line.group)||0)<2)continue;
          if(!groupPalette.has(line.group))groupPalette.set(line.group,nextColor++%6);
          const colorIdx=groupPalette.get(line.group);
          const base=lineStarts[line.index]??0;
          if(rcInternal&&line.internal?.length){
            for(const span of line.internal){
              const innerText=content.slice(base+span.start,base+span.end);
              let innerPos=base+span.start;
              for(const ch of innerText){
                const chAt=innerPos;
                next.set(chAt,{groupIndex:colorIdx,groupName:line.group,rhymeKind:span.rhymeKind||'exact',internal:true,label:line.tailReading,inspect:()=>inspectRhymeTail(line,innerText,chAt,ch,song.id,content)});
                innerPos+=ch.length;
              }
            }
          }
          const tailText=content.slice(base+line.end.start,base+line.end.end);
          let pos=base+line.end.start;
          for(const char of tailText){
            const charAt=pos;
            const inspect=()=>inspectRhymeTail(line,tailText,charAt,char,song.id,content);
            next.set(charAt,{groupIndex:colorIdx,groupName:line.group,rhymeKind:line.rhymeKind||'exact',label:line.tailReading,inspect});
            pos+=char.length;
          }
        }
        rhymeMarks=next;
        refresh();
      }catch(error){
        if(seq!==rhymeSeq)return;
        if(error.name==='AbortError')rhymeTimer=setTimeout(run,350);
      }
    };
    rhymeTimer=setTimeout(run,180);
  }

  function setGhost(preview) {
    ghost=preview?{...preview}:null;
    refresh();
  }

  function refresh() {
    const song=host.getSong(),content=host.content(),lite=song?.lite;
    const independent=navigate.ci.independent(),show=showsTones(song),showRhyme=showsRhymeColors(song)&&!independent;
    const showCounts=showsLineCounts(song)&&!independent;
    const actual=show&&!independent&&song?.language!=='ja';
    toneButton.setAttribute('aria-pressed',show);
    rhymeButton.setAttribute('aria-pressed',showsRhymeColors(song));
    rhymeButton.hidden=independent;
    const rcCount=lite?.rhymeColor?.count||1,rcInternal=!!lite?.rhymeColor?.internal;
    rhymeDepthButton.hidden=!showRhyme;
    rhymeDepthButton.textContent=depthLabels[rcCount]||'单押';
    rhymeDepthButton.setAttribute('aria-pressed',rcCount>1);
    internalButton.hidden=!showRhyme;
    internalButton.setAttribute('aria-pressed',rcInternal);
    queueReadings(song,content,actual);
    queueRhymeColors(song,content,showRhyme);
    const bound=navigate.ci.marks();
    if(displayed!==show||latestOrdinary!==ordinary||latestBound!==bound){
      displayed=show;latestOrdinary=ordinary;latestBound=bound;
      marks=show?new Map([...ordinary,...bound]):undefined;
    }
    const activeGhost=ghost&&ghost.songId===song?.id&&ghost.content===content?ghost:null;
    surface.sync({
      id:song?.id,text:content,formats:lite?.formats,paragraphs:lite?.paragraphs,marks,
      rhymeMarks:showRhyme?rhymeMarks:undefined,
      ghost:activeGhost,
      showLineCounts:showCounts,
      language:song?.language||'zh',
      visible:!!song&&!independent,
      active:!!(show||showRhyme||showCounts||activeGhost||lite?.formats?.length||lite?.paragraphs?.length),
      selection:{start:native.selectionStart,end:native.selectionEnd,backward:native.selectionDirection==='backward'},
      placeholder:native.placeholder
    });
  }
  return {...surface,refresh,titleHeight,setGhost};
}

export function openSelectionFormat(host,source,validate,restore) {
  if(!validate(source))return;
  const song=host.getSong(),lite=song.lite||{},paper={...defaultPaper,...lite.paper};
  const settings=selectionStyles(lite,source.content,source.start,source.end),patch={};
  const {dialog,body}=dialogFrame('选区排版','format-dialog');
  const set=(key,value)=>{patch[key]=value||undefined;};
  const font=fontControl(host,'字体',settings.font,key=>set('font',key));
  const inherit=action('继承纸面字体',()=>{set('font');font.show(undefined);});
  const preview=element('p','format-example',source.text.trim().replace(/\s+/g,' ').slice(0,32));
  const sizeLabel=element('label','standalone-label','字号');
  const size=element('input','format-size');
  size.type='number';size.min=14;size.max=48;size.placeholder=String(paper.size);size.value=settings.size??'';
  sizeLabel.append(size);
  size.addEventListener('input',()=>set('size',size.value?Number(size.value):undefined));
  const inkLabel=element('label','standalone-label','字色');
  const ink=element('input');
  ink.type='color';ink.value=settings.ink||paper.ink;inkLabel.append(ink);
  ink.addEventListener('input',()=>set('ink',ink.value));
  const inkReset=action('继承纸面字色',()=>{ink.value=paper.ink;set('ink');});
  const align=selectField('段落对齐',[['','沿用默认'],['left','左对齐'],['center','居中'],['right','右对齐']],settings.align||'');
  const spacing=selectField('行距',[['','沿用默认'],['1.5','紧凑'],['1.85','标准'],['2.2','宽松']],settings.spacing||'');
  align.input.addEventListener('change',()=>set('align',align.input.value));
  spacing.input.addEventListener('change',()=>set('spacing',Number(spacing.input.value)));
  const hint=element('p','field-error');hint.setAttribute('role','status');
  function apply(changes) {
    if(!validate(source)){hint.textContent='选区已变化，请重新选中字词。';return;}
    host.updateLiteMetadata(changeTextFormat(host.getSong().lite,source.content,source.start,source.end,changes));
    dialog.close();
  }
  const save=action('应用排版',()=>{
    if(!size.checkValidity()){hint.textContent='字号可输入 14 到 48 的整数。';return;}
    if(Object.keys(patch).length)apply(patch);else dialog.close();
  },'primary-button');
  const reset=action('恢复默认',()=>apply({font:undefined,size:undefined,ink:undefined,align:undefined,spacing:undefined}),'secondary-button');
  const buttons=element('div','button-row format-actions');buttons.append(reset,save);
  body.append(preview,font.label,inherit,sizeLabel,inkLabel,inkReset,align.label,spacing.label,hint,buttons);
  dialog.addEventListener('close',()=>restore(source),{once:true});
  dialog.showModal();
}
