import {ciFormLabel,filterCiTunes,findLoadedForm,getLoadedCiForms,getLoadedCiTuneCount,isCiCatalogLoaded,loadAllCiForms} from './ci-store.mjs';
import {action,dialogFrame,element,selectField} from './ui.mjs';
import {fixedRanges,suggestedRanges} from './ci-mapping.mjs';
import {choosePinyin,chooseHistorical} from './query-input.mjs';
import {splitCiLine} from './ci-rules.mjs';
import {mountLyricSurface} from './lyric-surface.mjs';

const $=selector=>document.querySelector(selector);
const systems=[['cilin','词林正韵'],['thirteen','普通话十三辙']];
const sectionName=(form,section)=>{
  const last=form.lines.at(-1).section;
  return last===0?'单调':last===1?(section?'下片':'上片'):'第 '+(section+1)+' 片';
};
const abbreviate=(text,max=34)=>text.length>max?text.slice(0,max)+'…':text;
const marks={p:'○',z:'●','*':'◎'};
const tones={p:'平',z:'仄','*':'可平可仄'};
const han=/^\p{Script=Han}$/u;
const formFor=meter=>findLoadedForm(meter.form,meter.version);

export function mountCiStudio(host,navigate) {
  const editor=$('#lyrics');
  const tab=action('词谱',openCatalog,'');
  tab.id='ciTab';
  tab.setAttribute('role','tab');
  tab.setAttribute('aria-selected','false');
  tab.setAttribute('aria-controls','ciPanel');
  const libraryTab=$('#libraryTab');
  if(libraryTab)libraryTab.before(tab);
  else $('.panel-tabs').append(tab);

  const panel=element('section','ci-catalog');
  panel.id='ciPanel';panel.hidden=true;
  panel.setAttribute('role','tabpanel');
  panel.setAttribute('aria-labelledby',tab.id);
  $('.tools-panel').append(panel);

  const settings=action('词谱',openSettings,'quiet-button');
  settings.hidden=true;
  $('.document-actions').append(settings);

  const fill=element('section','ci-editor');
  fill.hidden=true;
  editor.after(fill);

  let layoutKey,layouts=[],checkSequence=0,checkTimer,composing=false;
  let favoriteTunes=new Set(),catalogCategory='popular',catalogRendered=false,catalogFilterFn=null;
  let issueCursor=0,ciStatusBar=null,ciStatusSummary=null,ciJumpBtn=null;
  const checked=new Map();

  async function ensureFavorites(){
    try{
      const list=await host.api('/ci-favorites');
      favoriteTunes=new Set(list||[]);
    }catch{}
  }
  async function toggleFavoriteTune(name){
    try{
      const list=await host.api('/ci-favorites',{method:'POST',body:{name}});
      favoriteTunes=new Set(list||[]);
      catalogFilterFn?.();
      host.toast(favoriteTunes.has(name)?`已收藏《${name}》`:`已取消收藏《${name}》`);
      return favoriteTunes.has(name);
    }catch(error){
      host.toast(error.message);
      return favoriteTunes.has(name);
    }
  }
  async function ensureFullCatalog(onLoaded){
    if(isCiCatalogLoaded())return true;
    try{
      await loadAllCiForms();
      onLoaded?.();
      return true;
    }catch(error){
      host.toast(error.message);
      return false;
    }
  }

  function openCatalog(){
    document.querySelectorAll('.panel-tabs [role=tab]').forEach(control=>control.setAttribute('aria-selected',control===tab));
    document.querySelectorAll('.tools-panel > [role=tabpanel]').forEach(section=>section.hidden=section!==panel);
    if(!catalogRendered){
      catalogRendered=true;
      renderCatalog();
    }
    ensureFavorites().then(()=>catalogFilterFn?.());
    ensureFullCatalog(()=>catalogFilterFn?.());
  }

  function renderCatalog() {
    const sticky=element('div','compact-tool-head ci-catalog-head');
    const searchRow=element('div','compact-search-row');
    const search=element('input','compact-search-input');
    search.placeholder='搜索词牌、别名、作者或首句';
    search.setAttribute('aria-label','搜索词牌或别名');
    const clearBtn=action('×',()=>{search.value='';clearBtn.hidden=true;filter();search.focus();},'compact-clear-btn');
    clearBtn.hidden=true;clearBtn.setAttribute('aria-label','清空');
    const countBadge=element('span','ci-count-badge',isCiCatalogLoaded()?getLoadedCiTuneCount()+' 牌':'加载中…');
    searchRow.append(search,clearBtn,countBadge);

    const pills=element('div','compact-pill-row');
    const categories=[['popular','常用'],['favorite','收藏'],['short','小令'],['medium','中调'],['long','长调'],['all','全部']];
    const pillMap=new Map();
    for(const [key,label] of categories){
      const btn=action(label,()=>{
        catalogCategory=key;
        for(const [k,node] of pillMap)node.setAttribute('aria-pressed',k===catalogCategory);
        filter();
      },'filter-pill');
      btn.setAttribute('aria-pressed',key===catalogCategory);
      pillMap.set(key,btn);
      pills.append(btn);
    }
    sticky.append(searchRow,pills);

    const list=element('div','ci-form-list');
    const more=action('更多词牌',appendPage,'secondary-button ci-catalog-more');
    panel.replaceChildren(sticky,list,more);

    let found=[],offset=0;
    function appendPage(){
      const page=found.slice(offset,offset+24);
      for(const tune of page) {
        const {name,forms,aliases,minLen,maxLen,partsLabel,rhymeSummary}=tune;
        const card=element('article','ci-tune');
        const head=element('div','ci-tune-head');
        const titleBox=element('div','ci-tune-title-box');
        const lenText=minLen===maxLen?minLen+'字':minLen+'–'+maxLen+'字';
        titleBox.append(
          element('h2','',name),
          element('span','ci-tune-meta',[lenText,partsLabel,rhymeSummary].filter(Boolean).join(' · '))
        );
        const isFav=favoriteTunes.has(name);
        const favBtn=action(isFav?'★':'☆',async()=>{
          const next=await toggleFavoriteTune(name);
          favBtn.textContent=next?'★':'☆';
          favBtn.classList.toggle('active',next);
        },'ci-fav-btn'+(isFav?' active':''));
        favBtn.setAttribute('aria-label',(isFav?'取消收藏 ':'收藏 ')+name);
        head.append(titleBox,favBtn);
        card.append(head);
        if(aliases.length)card.append(element('p','small-text ci-tune-aliases','别名：'+aliases.slice(0,4).join(' · ')));

        const choices=element('div','button-row ci-variant-row');
        const primaryCount=2;
        const visible=forms.slice(0,primaryCount);
        const hiddenForms=forms.slice(primaryCount);
        for(const form of visible)choices.append(action(ciFormLabel(form),()=>showForm(form),'secondary-button ci-variant-btn'));
        if(hiddenForms.length){
          const expandBtn=action(`展开其余 ${hiddenForms.length} 体 ▾`,()=>{
            expandBtn.remove();
            for(const form of hiddenForms)choices.append(action(ciFormLabel(form),()=>showForm(form),'secondary-button ci-variant-btn'));
          },'text-button');
          choices.append(expandBtn);
        }
        card.append(choices);
        list.append(card);
      }
      offset+=page.length;
      more.hidden=offset>=found.length;
    }
    function filter(){
      clearBtn.hidden=!search.value;
      countBadge.textContent=isCiCatalogLoaded()?getLoadedCiTuneCount()+' 牌':'加载中…';
      list.replaceChildren();
      const hasQuery=!!search.value.trim();
      found=filterCiTunes(search.value,{
        category:hasQuery&&catalogCategory==='popular'?'all':catalogCategory,
        favorites:favoriteTunes
      });
      offset=0;appendPage();
      if(!found.length){
        const msg=catalogCategory==='favorite'&&!hasQuery?'还没有收藏词牌，点词牌右侧 ☆ 即可收藏。':'未找到匹配的词牌。';
        list.append(element('p','small-text',msg));
      }
    }
    catalogFilterFn=filter;
    search.addEventListener('input',filter);
    filter();
  }

  function renderAlignedSampleLine(line){
    const row=element('div','ci-aligned-line');
    const chars=[...line.example];
    let slot=0;
    for(const ch of chars){
      if(han.test(ch)&&slot<line.slots.length){
        const tone=line.slots[slot];
        const isRhyme=!!line.group&&slot===line.slots.length-1;
        const glyph=element('span','ci-aligned-glyph',ch);
        glyph.dataset.mark=marks[tone]||'◎';
        if(isRhyme)glyph.dataset.tone=line.tone;
        row.append(glyph);
        slot++;
      }else{
        row.append(element('span','ci-aligned-punct',ch));
      }
    }
    if(line.group){
      const tag=element('span','ci-group',line.group+(line.repeat?'·叠':''));
      tag.dataset.tone=line.tone;
      row.append(tag);
    }
    return row;
  }

  function showForm(form) {
    const {dialog,body}=dialogFrame(form.name,'ci-template');
    const isFav=favoriteTunes.has(form.name);
    const favBtn=action(isFav?'★ 已收藏':'☆ 收藏词牌',async()=>{
      const next=await toggleFavoriteTune(form.name);
      favBtn.textContent=next?'★ 已收藏':'☆ 收藏词牌';
    },'text-button');
    dialog.querySelector('.dialog-header').insertBefore(favBtn,dialog.querySelector('.dialog-header button'));

    const parts=form.lines.at(-1).section+1;
    body.append(element('p','ci-form-byline',form.author+'体 · '+form.length+' 字 · '+(parts===1?'单调':parts===2?'双调':parts+' 片')));
    const controls=element('div','button-row ci-form-actions');
    controls.append(action('按此谱填词',async()=>{
      const content='\n'.repeat(form.lines.length-1);
      const meter={id:crypto.randomUUID(),form:form.id,version:form.version,system:'cilin',ranges:fixedRanges(content,form.lines.length),independent:true};
      const song=await host.newSong({title:form.name+' · 填词',content,lite:{meters:[meter]}});
      if(!song)return;
      dialog.close();navigate.write();
      fill.querySelector('textarea')?.focus({preventScroll:true});
    },'primary-button'));
    const selection=navigate.selection();
    if(selection?.text.trim()&&!host.getSong()?.lite?.meters?.some(m=>m.independent)){
      controls.append(action('套用到选区',()=>{dialog.close();openBinding(selection,form);},'secondary-button'));
    }
    body.append(controls,legend());
    let section=-1;
    for(const line of form.lines) {
      if(section!==line.section){section=line.section;body.append(element('h3','ci-section-title',sectionName(form,section)));}
      const sample=element('div','ci-sample');
      sample.append(renderAlignedSampleLine(line));
      body.append(sample);
    }
    appendSource(body,form);
    dialog.showModal();
  }

  function legend(){return element('p','ci-legend','○ 平　● 仄　◎ 可平可仄　红仄韵／蓝平韵　字母为韵组');}
  function notation(line,lookup) {
    const grid=element('div','ci-notation');
    const rhymed=!!line.group;
    for(const [index,tone] of [...line.slots].entries()){
      const last=index===line.slots.length-1&&rhymed;
      const description=last?tones[line.tone]+'韵 '+line.group:tones[tone];
      const dot=last&&lookup?action(marks[tone],lookup,'ci-dot'):element('span','ci-dot',marks[tone]);
      dot.setAttribute('aria-label',description);
      dot.title=description;
      dot.dataset.slot=index;
      if(last)dot.dataset.tone=line.tone;
      grid.append(dot);
      if(line.stops.includes(index+1))grid.append(element('span','ci-rest','、'));
    }
    if(rhymed)grid.append(element('span','ci-group',line.group+(line.repeat?' · 叠':'')));
    return grid;
  }
  function appendSource(root,form) {
    if(form.notes)root.append(element('p','small-text',form.notes));
    const source=element('a','text-button','《御定词谱》原文');
    source.href=form.source;
    source.target='_blank';
    source.rel='noopener';
    root.append(source);
  }

  // Two-step binding wizard: Step 1 pick tune/form visually; Step 2 confirm auto-matched verse range.
  async function openBinding(source,initialForm,existing) {
    const song=host.getSong();
    if(!source||!source.text.trim()){host.toast('先选中要套谱的歌词。');return;}
    await ensureFavorites();
    const {dialog,body}=dialogFrame(existing?'重新指定谱句':'套用词谱','ci-binding');

    let chosenForm=initialForm||(existing?findLoadedForm(existing.form,existing.version):null)||null;
    let step=chosenForm?2:1;
    let bindCategory='popular';
    let selected=[],picked=[],capture,anchor;
    let selectedSystem=existing?.system||'cilin';

    const step1View=element('div','ci-bind-step');
    const step2View=element('div','ci-bind-step');
    body.append(step1View,step2View);

    // Step 1 UI
    const findInput=element('input','compact-search-input');
    findInput.placeholder='搜索词牌、别名或作者';
    findInput.setAttribute('aria-label','搜索词牌或别名');
    const bindPills=element('div','compact-pill-row');
    const bindPillMap=new Map();
    for(const [key,label] of [['popular','常用'],['favorite','收藏'],['short','小令'],['medium','中调'],['long','长调'],['all','全部']]){
      const btn=action(label,()=>{
        bindCategory=key;
        for(const [k,node] of bindPillMap)node.setAttribute('aria-pressed',k===bindCategory);
        renderStep1List();
      },'filter-pill');
      btn.setAttribute('aria-pressed',key===bindCategory);
      bindPillMap.set(key,btn);
      bindPills.append(btn);
    }
    const pickList=element('div','ci-bind-pick-list');
    step1View.append(element('p','small-text','第一步：选择要套用的词牌与谱体'),findInput,bindPills,pickList);

    function renderStep1List(){
      pickList.replaceChildren();
      const q=findInput.value.trim();
      const tunes=filterCiTunes(q,{category:q&&bindCategory==='popular'?'all':bindCategory,favorites:favoriteTunes}).slice(0,40);
      if(!tunes.length){
        pickList.append(element('p','small-text',isCiCatalogLoaded()?'没有匹配的词牌。':'正在加载完整词谱…'));
        return;
      }
      for(const tune of tunes){
        const row=element('div','ci-bind-tune-item');
        row.append(element('strong','',tune.name));
        const btns=element('div','button-row');
        for(const form of tune.forms.slice(0,4)){
          btns.append(action(ciFormLabel(form),()=>{
            chosenForm=form;anchor=undefined;selected=[];picked=[];
            autoSelectRange();
            showStep(2);
          },'secondary-button ci-variant-btn'));
        }
        if(tune.forms.length>4){
          const moreBtn=action(`+${tune.forms.length-4}体`,()=>{
            moreBtn.remove();
            for(const form of tune.forms.slice(4)){
              btns.append(action(ciFormLabel(form),()=>{
                chosenForm=form;anchor=undefined;selected=[];picked=[];
                autoSelectRange();
                showStep(2);
              },'secondary-button ci-variant-btn'));
            }
          },'text-button');
          btns.append(moreBtn);
        }
        row.append(btns);
        pickList.append(row);
      }
    }
    findInput.addEventListener('input',renderStep1List);

    // Step 2 UI
    const chosenHeader=element('div','ci-bind-chosen-bar');
    const chosenLabel=element('strong','');
    const changeBtn=action('换词牌',()=>showStep(1),'text-button');
    chosenHeader.append(chosenLabel,changeBtn);

    const systemSeg=element('div','compact-segment ci-system-seg');
    const sysButtons=new Map();
    for(const [val,label] of systems){
      const btn=action(label,()=>{
        selectedSystem=val;
        for(const [k,node] of sysButtons)node.setAttribute('aria-pressed',k===selectedSystem);
      },'');
      btn.setAttribute('aria-pressed',val===selectedSystem);
      sysButtons.set(val,btn);
      systemSeg.append(btn);
    }

    const quick=element('div','ci-quick-range');
    const verseList=element('div','ci-verse-options');
    verseList.setAttribute('aria-label','选择起止谱句');

    const sourceLabel=element('label','standalone-label','选中文字后指定对应的谱句');
    const original=element('textarea','ci-source-text');
    original.rows=4;original.readOnly=true;original.value=source.text;
    sourceLabel.append(original);

    const picker=element('details','ci-point-picker');
    picker.append(element('summary','','点字确定选区'));
    const chunks=[];
    let offset=0;
    for(const text of source.text.split('\n')){
      let lineOffset=offset;
      const chars=[...text];
      for(let i=0;i<chars.length;i+=48) {
        const value=chars.slice(i,i+48).join('');
        chunks.push({text:value,at:lineOffset});
        lineOffset+=value.length;
      }
      offset+=text.length+1;
    }
    const chunk=selectField('选择歌词片段',chunks.map((item,i)=>[i,abbreviate(item.text,26)]),'0');
    const characters=element('div','ci-letters');
    const pickHint=element('p','small-text','先点起点，再点终点，相同字点两次可选一个。');
    picker.append(chunk.label,characters,pickHint);
    let first=null,tapped=null;
    function drawCharacters() {
      characters.replaceChildren();
      const piece=chunks[Number(chunk.input.value)];
      if(!piece)return;
      let at=piece.at;
      for(const char of piece.text) {
        const cell={start:at,end:at+char.length};
        at=cell.end;
        const tile=action(char.trim()?char:'␣',()=>{
          if(!first){
            first=cell;tapped=null;pickHint.textContent='已选起点，再点终点。';
          }else {
            tapped={start:Math.min(first.start,cell.start),end:Math.max(first.end,cell.end)};
            original.setSelectionRange(tapped.start,tapped.end);
            first=null;
            pickHint.textContent='已选「'+abbreviate(source.text.slice(tapped.start,tapped.end),28)+'」，点下方「指定此句」。';
          }
          drawCharacters();
        },'ci-letter');
        tile.setAttribute('aria-label','选中'+(char.trim()||'空格')+' · 位置 '+(cell.start+1));
        if(first?.start===cell.start||tapped&&cell.start>=tapped.start&&cell.end<=tapped.end)tile.classList.add('ci-selected');
        characters.append(tile);
      }
    }
    chunk.input.addEventListener('change',drawCharacters);
    original.addEventListener('pointerdown',()=>{tapped=null;first=null;});
    drawCharacters();

    const map=element('div','ci-mapping');
    const mapping=element('details','ci-manual-map');
    const mappingTitle=element('summary','','手动调整句位');
    mapping.append(mappingTitle,sourceLabel,picker,map);

    const info=element('p','small-text');
    info.setAttribute('role','status');
    const save=action('套入原稿',commit,'primary-button');
    const footer=element('div','ci-binding-footer');footer.append(info,save);
    step2View.append(chosenHeader,systemSeg,quick,verseList,mapping,footer);

    function autoSelectRange(){
      if(!chosenForm)return;
      const nonEmptyLines=source.text.split(/\n+/).map(s=>s.trim()).filter(Boolean).length;
      const total=chosenForm.lines.length;
      const all=chosenForm.lines.map((_,i)=>i);
      const count=Math.max(1,Math.min(nonEmptyLines,total));
      selected=all.slice(0,count);
      picked=suggestedRanges(source,selected);
    }

    function drawOptions() {
      quick.replaceChildren();verseList.replaceChildren();
      if(!chosenForm)return;
      chosenLabel.textContent=chosenForm.name+' · '+ciFormLabel(chosenForm);
      const all=chosenForm.lines.map((_,i)=>i);
      const parts=chosenForm.lines.at(-1).section+1;
      const groups=[[parts>1?'全阕':'全谱',all]];
      if(parts>1)for(let section=0;section<parts;section++)
        groups.push([sectionName(chosenForm,section),all.filter(i=>chosenForm.lines[i].section===section)]);
      for(const [name,lines] of groups) {
        const button=action(name,()=>{anchor=undefined;pickLines(lines);},'secondary-button');
        button.setAttribute('aria-pressed',lines.length===selected.length&&lines.every((line,i)=>line===selected[i]));
        quick.append(button);
      }
      chosenForm.lines.forEach((line,index)=>{
        const option=action((index+1)+' · '+line.example,()=>{
          if(anchor===undefined){anchor=index;pickLines([index]);}
          else{
            const from=Math.min(anchor,index),to=Math.max(anchor,index);anchor=undefined;
            pickLines(all.slice(from,to+1));
          }
        },'ci-verse-option');
        option.setAttribute('aria-label','第 '+(index+1)+' 句 · '+line.example);
        option.setAttribute('aria-pressed',selected.includes(index));
        verseList.append(option);
      });
    }
    function pickLines(lines) {
      const top=verseList.scrollTop;
      selected=lines;picked=suggestedRanges(source,selected);
      drawOptions();verseList.scrollTop=top;
      drawMap();
    }
    function drawMap(){
      map.replaceChildren();
      if(!chosenForm)return;
      for(const index of selected) {
        const row=element('div','ci-map-row');
        const range=picked.find(item=>item.line===index);
        const text=range?source.content.slice(range.start,range.end):'未指定';
        row.append(element('strong','',(index+1)+' · '+chosenForm.lines[index].example),element('span','small-text',abbreviate(text)+(range?.review?' · 请重选':'')));
        const assign=action('指定此句',()=>{
          const chosen=tapped||capture||{start:original.selectionStart,end:original.selectionEnd};
          capture=null;
          if(chosen.start===chosen.end){info.textContent='先在上面原文里选中这句。';original.focus({preventScroll:true});return;}
          const start=source.start+chosen.start,end=source.start+chosen.end;
          const other=picked.filter(item=>item.line!==index);
          if(other.some(item=>item.line<index?item.end>start:item.start<end)){
            info.textContent='这段与其他谱句交叠或顺序颠倒。';return;
          }
          picked=[...other,{line:index,start,end}];
          tapped=null;dragClear();drawMap();
        },'secondary-button');
        assign.addEventListener('pointerdown',()=>{capture={start:original.selectionStart,end:original.selectionEnd};});
        assign.addEventListener('mousedown',e=>e.preventDefault());
        row.append(assign);
        if(range)row.append(action('清空',()=>{picked=picked.filter(item=>item.line!==index);drawMap();}));
        map.append(row);
      }
      const ready=picked.filter(range=>selected.includes(range.line)&&!range.review&&range.end>range.start).length;
      mapping.hidden=!selected.length;
      mappingTitle.textContent=ready===selected.length?'手动调整句位（已自动对齐）':'指定句位 · '+ready+'/'+selected.length;
      if(ready!==selected.length)mapping.open=true;
      info.textContent=selected.length?(ready===selected.length?'已对齐 '+selected.length+' 句，可直接套入':'有未对齐的句位，请在下方手动指定'):'点选起句和止句';
      save.disabled=!selected.length||ready!==selected.length;
    }
    function dragClear(){
      original.setSelectionRange(0,0);
      pickHint.textContent='先点起点，再点终点，相同字点两次可选一个。';
      drawCharacters();
    }
    function commit() {
      if(host.getSong()?.id!==song.id||host.content()!==source.content){
        host.toast('正文已变化，请重新选中并套谱。');return;
      }
      const ranges=selected.map(line=>picked.find(item=>item.line===line));
      const others=(host.getSong().lite?.meters||[]).filter(item=>item.id!==existing?.id);
      if(ranges.some(range=>others.some(item=>item.ranges.some(b=>range.start<b.end&&range.end>b.start)))) {
        info.textContent='这段已有词谱绑定，请先解除或调整原范围。';return;
      }
      const template={id:existing?.id||crypto.randomUUID(),form:chosenForm.id,version:chosenForm.version,system:selectedSystem,
        hidden:existing?.hidden,ranges,references:existing?.form===chosenForm.id?existing.references:{}};
      host.updateLiteMetadata({...host.getSong().lite,showTones:true,meters:[...others,{...template,hidden:false}]});
      dialog.close();navigate.write();
    }
    function showStep(n){
      step=n;
      step1View.hidden=step!==1;
      step2View.hidden=step!==2;
      if(step===1)renderStep1List();
      else{drawOptions();drawMap();}
    }

    if(existing&&chosenForm){
      selected=existing.ranges.map(range=>range.line);
      picked=existing.ranges.map(range=>({...range}));
      mapping.open=picked.some(range=>range.review);
    }else if(chosenForm){
      autoSelectRange();
    }
    showStep(step);
    dialog.showModal();
    ensureFullCatalog(()=>{
      if(!chosenForm&&existing){
        chosenForm=findLoadedForm(existing.form,existing.version);
        if(chosenForm){
          selected=existing.ranges.map(range=>range.line);
          picked=existing.ranges.map(range=>({...range}));
          showStep(2);
          return;
        }
      }
      if(step===1)renderStep1List();
    });
  }

  function alterMeter(id,patch) {
    const lite=host.getSong().lite;
    host.updateLiteMetadata({...lite,meters:lite.meters.map(item=>item.id===id?{...item,...patch}:item)});
  }
  function confirmSound(char,system) {
    const songId=host.getSong().id,content=host.content();
    const commit=(field,value)=>{
      if(host.getSong().id!==songId||host.content()!==content)return;
      const lite=host.getSong().lite,previous=(lite.readings||[]).find(item=>item.at===char.at)||{};
      const updated={at:char.at,char:char.char,reading:previous.reading,historical:previous.historical,[field]:value};
      const readings=[...(lite.readings||[]).filter(item=>item.at!==char.at),updated];
      host.updateLiteMetadata({...lite,readings});
    };
    if(system==='thirteen'){
      choosePinyin({char:char.char,options:char.options,label:char.reading},reading=>commit('reading',reading));
      return;
    }
    chooseHistorical(char,reading=>commit('historical',reading));
  }

  function chooseReference(meter,form) {
    const content=host.content(),songId=host.getSong().id;
    const {dialog,body}=dialogFrame('指定原稿韵脚');
    const groups=[...new Set(form.lines.map(line=>line.group).filter(Boolean))];
    const group=selectField('韵组',groups.map(letter=>[letter,letter+' 组']));
    const text=element('textarea','ci-source-text');
    text.readOnly=true;text.value=content;text.rows=6;
    text.setAttribute('aria-label','从原稿选中一个参照字');
    const hint=element('p','small-text','选中原稿里一个汉字作为参照。空缺的组也可由第一个可判韵脚定韵。');
    let focus;
    const use=action('使用选中的字',()=>{
      if(host.getSong().id!==songId||host.content()!==content)return;
      const {start,end}=focus||{start:text.selectionStart,end:text.selectionEnd};
      const char=content.slice(start,end);
      if(!han.test(char)){hint.textContent='请只选中一个汉字。';return;}
      alterMeter(meter.id,{references:{...meter.references,[group.input.value]:{at:start,char}}});
      dialog.close();
    },'secondary-button');
    use.addEventListener('pointerdown',()=>{focus={start:text.selectionStart,end:text.selectionEnd};});
    use.addEventListener('mousedown',event=>event.preventDefault());
    body.append(group.label,text,hint,use);
    if(Object.keys(meter.references).length)body.append(action('清除这组参照',()=>{
      const refs={...meter.references};delete refs[group.input.value];alterMeter(meter.id,{references:refs});dialog.close();
    }));
    dialog.showModal();
  }
  function openRhyme(layout,line,index) {
    const {meter,form}=layout;
    const state=checked.get(meter.id);
    const known=state?.groups[line.group];
    const previous=form.changes?.[line.group];
    const earlier=previous?state?.groups[previous]:null;
    const row=state?.rows.find(item=>item.line===index);
    const range=meter.ranges.find(item=>item.line===index);
    const tail=row?.characters.at(line.slots.length-1);
    const at=tail?.at??range.end;
    const context=host.selection(at,at+(tail?.char.length||0));
    navigate.rhyme(context,{system:meter.system,tone:line.tone,group:known?.group,
      exclude:earlier?.group,single:true},known?.char||line.group+' 组'+tones[line.tone]+'韵',meter.independent?index:undefined);
  }

  function wordDetail(layout,index,slot) {
    const {meter,form}=layout,line=form.lines[index];
    const row=checked.get(meter.id)?.rows.find(item=>item.line===index);
    const char=row?.characters[slot];
    const rhyme=!!line.group&&slot===line.slots.length-1;
    const heading=char?'「'+char.char+'」':'第 '+(slot+1)+' 字';
    const {dialog,body}=dialogFrame(heading,'ci-word-detail');
    const actual=char?.tone?tones[char.tone]+(char.reading?' · '+char.reading:''):'待确认';
    body.append(element('p','',char?'读音 '+actual:'谱位 '+(tones[line.slots[slot]]||'待核对')));
    if(char&&line.slots[slot])body.append(element('p','','谱面 '+tones[line.slots[slot]]+(rhyme?' · '+line.group+' 组'+tones[line.tone]+'韵':'')));
    for(const issue of row?.issues||[])if(issue.slot===slot||issue.slot===undefined)
      body.append(element('p','ci-issue '+issue.severity,issue.message));
    const controls=element('div','button-row');
    if(char&&(char.options.length||meter.system==='thirteen'))controls.append(action('选音',()=>{dialog.close();confirmSound(char,meter.system);},'secondary-button'));
    if(rhyme)controls.append(action('按此韵位寻韵',()=>{dialog.close();openRhyme(layout,line,index);},'primary-button'));
    body.append(controls);
    dialog.showModal();
  }

  function openSettings() {
    const {dialog,body}=dialogFrame('词谱','ci-settings');
    for(const layout of layouts){
      const {meter,form}=layout;
      const card=element('section','ci-settings-item');
      const head=element('h3','',form.name+' · '+form.author+'体');
      const system=selectField('韵系',systems,meter.system);
      system.input.addEventListener('change',()=>alterMeter(meter.id,{system:system.input.value}));
      const controls=element('div','button-row');
      if(!meter.independent)controls.append(action('调整句位',()=>{
        dialog.close();openBinding(host.selection(0,host.content().length),form,layout.meter);
      },'secondary-button'));
      controls.append(action('指定韵脚',()=>{dialog.close();chooseReference(layout.meter,form);},'secondary-button'));
      const check=checked.get(meter.id);
      const results=element('details','ci-check-details');
      const issues=check?.rows.flatMap(row=>row.issues.map(issue=>({line:row.line,...issue})))||[];
      const needsReview=issues.filter(issue=>issue.severity!=='info').length;
      results.append(element('summary','',check?(needsReview?'检查结果 · '+needsReview+' 处':'检查结果 · 已核对'):'检查结果'));
      if(check)for(const issue of issues){
        const row=check.rows.find(item=>item.line===issue.line);
        const sound=row?.characters[issue.slot];
        const item=element('p','ci-issue '+issue.severity,'第 '+(issue.line+1)+' 句 · '+issue.message);
        if(sound&&(sound.options.length||meter.system==='thirteen'))item.append(action('选音',()=>{
          dialog.close();confirmSound(sound,meter.system);
        }));
        results.append(item);
      }
      for(const [group,ref] of Object.entries(check?.referenceSounds||{}))if(!ref.group)
        results.append(action(group+' 组「'+ref.char+'」待定韵',()=>{dialog.close();confirmSound(ref,meter.system);},'text-button'));
      if(!meter.independent)controls.append(action('解除词谱',()=>{
        const lite=host.getSong().lite;
        host.updateLiteMetadata({...lite,meters:lite.meters.filter(item=>item.id!==meter.id)});
        dialog.close();
      },'quiet-button'));
      card.append(head,system.label,controls,results);
      body.append(card);
    }
    dialog.showModal();
  }

  function jumpToNextIssue(layout){
    const check=checked.get(layout.meter.id);
    const badLines=(check?.rows||[]).filter(r=>r.issues.some(i=>i.severity!=='info')).map(r=>r.line);
    if(!badLines.length){host.toast('当前已填内容合律');return;}
    const targetLine=badLines[issueCursor%badLines.length];
    issueCursor++;
    const layer=layout.layers.get(targetLine);
    if(!layer)return;
    const node=layer.view.scrollElement();
    node.scrollIntoView({block:'center',behavior:'smooth'});
    node.focus({preventScroll:true});
  }

  function buildLayout(meter,form) {
    const layout={meter,form,layers:new Map()};
    if(!meter.independent)return layout;
    ciStatusBar=element('div','ci-editor-status');
    ciStatusSummary=element('span','ci-status-text',`${form.name} · 0/${form.length} 字`);
    ciJumpBtn=action('定位出律',()=>jumpToNextIssue(layout),'text-button ci-jump-btn');
    ciJumpBtn.hidden=true;
    const detailBtn=action('格律详情',openSettings,'text-button');
    ciStatusBar.append(ciStatusSummary,ciJumpBtn,detailBtn);
    fill.append(ciStatusBar);

    for(const index of meter.ranges.map(range=>range.line).sort((a,b)=>a-b)){
      const line=form.lines[index];
      if(!line)continue;
      const root=element('div','ci-row');
      const top=notation(line,()=>openRhyme(layout,line,index));
      for(const dot of [...top.querySelectorAll('span.ci-dot')]){
        const slot=Number(dot.dataset.slot);
        const button=action(dot.textContent,()=>wordDetail(layout,index,slot),'ci-dot');
        for(const {name,value} of dot.attributes)button.setAttribute(name,value);
        dot.replaceWith(button);
      }
      const field=element('textarea','ci-line-input');
      field.rows=1;
      field.dataset.line=index;
      field.setAttribute('aria-label','填词第 '+(index+1)+' 句');
      field.setAttribute('enterkeyhint',index===form.lines.length-1?'done':'next');
      field.placeholder=line.slots.length+' 字';
      field.spellcheck=false;
      root.append(top,field);
      const findRange=()=>layout.meter.ranges.find(item=>item.line===index);
      const next=()=>{
        const subsequent=layout.layers.get(index+1);
        if(subsequent)subsequent.view.scrollElement().focus();
        else document.activeElement.blur();
      };
      function write(value,local,edit) {
        const range=findRange();
        if(!range)return;
        const firstRow=host.content().slice(0,range.start).split('\n').length;
        const pad='\n'.repeat(Math.max(0,index-firstRow+1));
        const changed=edit&&!pad?{...edit,start:edit.start+range.start,end:edit.end+range.start}:null;
        const normalized=value.replace(/[\r\n]+/g,'，');
        if(field.value!==normalized)field.value=normalized;
        field.setSelectionRange(local.start,local.end);
        host.replaceRange(range.start,range.end,pad+normalized,changed);
      }
      const view=mountLyricSurface(field,{
        onInput:write,
        onSelect:range=>{
          field.setSelectionRange(range.start,range.end);
          navigate.selectField(field,findRange(),index);
        },
        onHistory:redo=>redo?host.redo():host.undo(),
        onEnter:next,
        onCompose:active=>{composing=active;if(active)navigate.clearSelection();}
      });
      view.surface.classList.add('ci-line-rich');
      view.surface.dataset.line=index;
      view.surface.setAttribute('enterkeyhint',field.getAttribute('enterkeyhint'));
      layout.layers.set(index,{top,field,view});
      let edit;
      field.addEventListener('keydown',event=>{
        if(event.key==='Enter'&&!event.isComposing&&!composing){event.preventDefault();next();}
        if((event.ctrlKey||event.metaKey)&&!event.isComposing&&['z','y'].includes(event.key.toLowerCase())){
          event.preventDefault();
          if(event.shiftKey||event.key.toLowerCase()==='y')host.redo();
          else host.undo();
        }
      });
      field.addEventListener('beforeinput',event=>{
        if(['insertLineBreak','insertParagraph'].includes(event.inputType)&&!composing&&event.cancelable){event.preventDefault();next();return;}
        if(event.cancelable&&['historyUndo','historyRedo'].includes(event.inputType)){
          event.preventDefault();
          if(event.inputType==='historyRedo')host.redo();else host.undo();
          return;
        }
        if(!composing)edit={start:field.selectionStart,end:field.selectionEnd,type:event.inputType};
      });
      const commit=()=>{
        const local={start:field.selectionStart,end:field.selectionEnd};
        write(field.value,local,edit);edit=null;
      };
      field.addEventListener('compositionstart',()=>{composing=true;edit={start:field.selectionStart,end:field.selectionEnd};navigate.clearSelection();});
      field.addEventListener('compositionend',()=>{composing=false;commit();});
      field.addEventListener('input',event=>{if(!event.isComposing&&!composing)commit();});
      const capture=()=>{if(!composing)navigate.selectField(field,findRange(),index);};
      for(const event of ['select','keyup','mouseup','touchend'])field.addEventListener(event,capture);
      fill.append(root);
    }
    return layout;
  }

  let boundMarks=new Map(),requestedKey;
  function refreshBoundMarks() {
    boundMarks=new Map();
    const content=host.content(),song=host.getSong();
    for(const layout of layouts){
      const {meter,form}=layout,display=song?.lite?.showTones??!meter.hidden;
      const rows=checked.get(meter.id)?.rows||[];
      if(meter.independent&&ciStatusSummary){
        const filledChars=(content.match(/\p{Script=Han}/gu)||[]).length;
        const issueCount=rows.reduce((sum,r)=>sum+r.issues.filter(i=>i.severity!=='info').length,0);
        const statusTail=!filledChars?'待填词':issueCount?`${issueCount} 处待核/出律`:'已合律 ✓';
        ciStatusSummary.textContent=`${form.name} · ${filledChars}/${form.length} 字 · ${statusTail}`;
        if(ciJumpBtn)ciJumpBtn.hidden=!issueCount;
      }
      for(const range of meter.ranges){
        const line=form.lines[range.line];
        if(!line)continue;
        const row=rows.find(item=>item.line===range.line);
        if(meter.independent){
          const layer=layout.layers.get(range.line);
          if(!layer)continue;
          layer.top.hidden=!display;
          for(const dot of layer.top.querySelectorAll('.ci-dot'))
            dot.classList.toggle('ci-dot-warning',!!row?.issues.some(item=>item.severity!=='info'&&
              (item.slot===Number(dot.dataset.slot)||item.slot===undefined&&Number(dot.dataset.slot)===line.slots.length-1)));
          continue;
        }
        if(!display)continue;
        const characters=splitCiLine(content.slice(range.start,range.end),range.start).characters;
        characters.forEach(({at},slot)=>{
          const expected=range.review?'?':line.slots[slot]||'?';
          const rhyme=expected!=='?'&&slot===line.slots.length-1?line.tone:undefined;
          const issue=range.review?'pending':row?.issues.find(item=>item.severity!=='info'&&
            (item.slot===slot||item.slot===undefined&&slot===Math.min(line.slots.length,characters.length)-1))?.severity;
          boundMarks.set(at,{tone:expected,rhyme,issue,inspect:()=>wordDetail(layout,range.line,slot)});
        });
      }
    }
    navigate.refreshMarks?.();
  }

  function refresh() {
    const song=host.getSong(),content=host.content();
    const meters=song?.lite?.meters||[];
    if(meters.length&&meters.some(m=>!formFor(m))&&!isCiCatalogLoaded()){
      ensureFullCatalog(()=>refresh());
    }
    const independent=meters.some(meter=>meter.independent&&formFor(meter));
    fill.hidden=!independent;
    settings.hidden=!meters.some(formFor);
    const key=JSON.stringify([song?.id,meters.map(m=>[m.id,m.form,m.version,m.ranges.map(r=>r.line)]),isCiCatalogLoaded()]);
    if(layoutKey!==key) {
      layoutKey=key;
      for(const layout of layouts)for(const layer of layout.layers.values())layer.view.destroy();
      fill.replaceChildren();ciStatusBar=null;ciStatusSummary=null;ciJumpBtn=null;issueCursor=0;
      layouts=meters.filter(formFor).map(meter=>buildLayout(meter,formFor(meter)));
    }
    const lite=song?.lite;
    for(const layout of layouts){
      layout.meter=meters.find(item=>item.id===layout.meter.id);
      for(const range of layout.meter.ranges){
        const layer=layout.layers.get(range.line);
        if(!layer)continue;
        const {field,view}=layer,text=content.slice(range.start,range.end);
        if(!composing&&field.value!==text)field.value=text;
        const styled=lite.formats?.some(run=>run.end>range.start&&run.start<range.end)||lite.paragraphs?.some(p=>p.at===range.start);
        view.sync({id:song.id,text,offset:range.start,visible:true,active:!!styled,
          formats:lite.formats,paragraphs:lite.paragraphs,placeholder:field.placeholder,
          selection:{start:field.selectionStart,end:field.selectionEnd}});
      }
    }
    const request=JSON.stringify([song?.id,content,meters,lite?.readings]);
    if(request!==requestedKey){
      requestedKey=request;checked.clear();clearTimeout(checkTimer);
      const id=++checkSequence;
      if(layouts.length)checkTimer=setTimeout(async()=>{
        for(const layout of layouts){
          if(id!==checkSequence)return;
          try{
            const result=await host.api('/check-meter',{method:'POST',body:{meter:layout.meter,content,readings:lite?.readings}});
            if(id!==checkSequence)return;
            checked.set(layout.meter.id,result);
          }catch(error){
            if(id!==checkSequence)return;
            if(error.name==='AbortError'){requestedKey=undefined;refresh();return;}
            host.toast(error.message);
          }
          if(id===checkSequence)refreshBoundMarks();
        }
      },180);
    }
    refreshBoundMarks();
  }
  document.addEventListener('shihetan-work',refresh);
  refresh();
  return {
    openBinding,openCatalog,
    marks:()=>boundMarks,
    independent:()=>!fill.hidden,
    composing:()=>composing,
    restoreRow(source,focus) {
      const layout=layouts.find(item=>item.meter.independent);
      const layer=layout?.layers.get(source.fieldIndex);
      const range=layout?.meter.ranges.find(item=>item.line===source.fieldIndex);
      if(!layer||!range)return;
      const {field,view}=layer;
      if(source.content!==host.content())return;
      const start=Math.max(0,source.start-range.start),end=Math.max(0,source.end-range.start);
      if(view.active())view.select(start,end,focus);
      else if(focus)field.focus({preventScroll:true});
      field.setSelectionRange(start,end);
    },
    rhymeContext(source) {
      const meter=host.getSong()?.lite?.meters?.find(item=>item.ranges.some(range=>!range.review&&range.start<=source.start&&range.end>=source.end));
      return meter?.system==='cilin'?{system:'cilin',tone:'*',contextual:true}:null;
    }
  };
}
