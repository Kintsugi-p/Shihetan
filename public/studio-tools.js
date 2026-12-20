import {AI_ENABLED,LITE} from './edition.js';
import {mountAiStudio} from './ai-studio.js';
import {saveDocument} from './runtime.js';
import {buildPerformance,diffLines,parseRhythmTemplate,rhythmTemplate} from '/music-utils.mjs';
import {mountCrossTools} from '/cross-tools.js';
import {mountRhymePatternTools,createPatternControls,patternSummary,renderPatternEvidence} from '/pattern-tools.js';
import {mountExpressionTools} from '/expression-tools.js';
const scrapPoolMod=LITE?await import('../lite/web/scrap-pool.mjs'):null;

const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const node=(tag,className='',text)=>{const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=text;return element;};
const button=(text,action,className='text-button')=>{const element=node('button',className,text);element.type='button';element.addEventListener('click',action);return element;};
const marks={stress:'重音',pause:'停顿',breath:'换气',syncopation:'切分'};

export function mountStudioTools(host) {
  const {api,toast,flushSave,getSong,getContent,getSelection,getLineContext,insertText}=host;
  let analysis=null,analysisSource='',selectedLine=null,lineDraft=null;
  let writing={data:{repeatExceptions:[],lineSettings:{}},revision:0},metadataQueue=Promise.resolve();
  let resources={words:[],snippets:[]},metronome=null,audio=null,analysisSequence=0,analysisPending=0;

  const feedbackOption=node('label','checkbox-label feedback-option');feedbackOption.innerHTML='<input id="personalRanking" type="checkbox" checked>按我认可的听感优先排序';$('#pronunciationDetails').append(feedbackOption);
  const cross=mountCrossTools({api,toast,cancelSearch:()=>host.cancelSearch(),getRhymeQuery:host.getRhymeQuery});
  const patternTools=mountRhymePatternTools({api,cancelSearch:()=>host.cancelSearch(),getRhymeQuery:()=>host.getRhymeQuery()});

  const panels={};
  const compareDialog=node('dialog','wide-dialog');compareDialog.id='compareDialog';compareDialog.innerHTML='<div class="dialog-header"><div><span class="eyebrow">KEEP THE DIRECTIONS</span><h2 id="compareTitle">候选对照</h2></div><button class="icon-button" data-close aria-label="关闭">×</button></div><div id="compareBody" class="dialog-body"></div>';document.body.append(compareDialog);
  compareDialog.querySelector('[data-close]').addEventListener('click',()=>compareDialog.close());

  function openPanel(name) {
    $$('.panel-tabs [role=tab]').forEach(tab=>tab.setAttribute('aria-selected',tab.id===name+'Tab'));
    $$('.tools-panel > [role=tabpanel]').forEach(panel=>panel.hidden=panel.id!==name+'Panel');
    if(name==='library')loadLibrary();
  }
  function closeExtraPanels(){
    for(const name of Object.keys(panels)){
      $('#'+name+'Tab')?.setAttribute('aria-selected','false');
      if(panels[name])panels[name].hidden=true;
    }
    if(LITE&&$('#ciPanel')){$('#ciTab').setAttribute('aria-selected','false');$('#ciPanel').hidden=true;}
  }

  let scrapPool=null;
  async function saveSnippet(text,kind='alternative',sourceText='',songId=getSong()?.id||'',tags=''){
    try{
      if(LITE&&scrapPool){
        await scrapPool.quickSave(text,kind,tags,sourceText);
      }else{
        await api('/library/snippets',{method:'POST',body:{text,kind,sourceText,songId,tags:tags||$('#snippetTags')?.value||''}});
      }
      toast(kind==='alternative'?'已存入拾遗':'灵感已存入拾遗');
    }catch(error){toast(error.message);}
  }

  const ai=AI_ENABLED?mountAiStudio(host,{openPanel,saveSnippet}):null;
  const expressions=mountExpressionTools({...host,saveSnippet},{openPanel});
  panels.expression=expressions.panel;

  let analysisPattern=null;
  let refreshAnalysisRhymes=()=>{};

  if(!LITE){
    for(const [name,title] of [['analysis','分析'],['library','资料']]) {
      const tab=button(title,()=>openPanel(name),'');tab.id=name+'Tab';tab.setAttribute('role','tab');tab.setAttribute('aria-selected','false');tab.setAttribute('aria-controls',name+'Panel');$('.panel-tabs').append(tab);
      const section=node('section');section.id=name+'Panel';section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby',tab.id);section.hidden=true;$('.tools-panel').append(section);panels[name]=section;
    }
    panels.analysis.innerHTML=`<div class="panel-heading"><h1>听见整段的结构</h1><p>行尾韵式、重复位置，与每一句的节奏。</p></div><div class="paired-fields"><label>行尾匹配长度<select id="analysisCount"><option value="1">1 发音单位</option><option value="2" selected>2 发音单位</option><option value="3">3 发音单位</option><option value="4">4 发音单位</option><option value="5">5 发音单位</option><option value="6">6 发音单位</option></select></label><label>比较方式<select id="analysisLooseness"><option value="strict">严谨</option><option value="natural" selected>自然</option><option value="wide">探索</option></select></label></div><label class="checkbox-label"><input id="analysisCross" type="checkbox">识别混写并比较跨语言近似韵</label><label class="checkbox-label"><input id="analysisJoin" type="checkbox">允许日语母音合读候选（需核对）</label><button id="analyzeSong" class="primary-button">分析当前歌词</button><p id="analysisState" class="small-text" role="status">按作品语言分析，可逐行纠正读音。</p><div id="analysisResults"></div>`;
    panels.library.innerHTML=`<div class="panel-heading"><h1>留下有用的表达</h1><p>灵感、备选句与自己的词和读法。</p></div><details class="tool-details" open><summary>灵感与备选句</summary><div class="tool-form"><label>类型<select id="snippetKind"><option value="idea">灵感 / 意象</option><option value="alternative">备选句</option></select></label><textarea id="snippetText" aria-label="灵感或备选句" placeholder="先记下来，之后再成句。"></textarea><label>标签 / 使用说明<input id="snippetTags" placeholder="离别、桥段、克制…" maxlength="300"></label><div class="button-row"><button id="readSnippet" class="secondary-button">读取选中文字</button><button id="saveSnippet" class="secondary-button">保存到资料库</button></div></div></details><details class="tool-details"><summary>个人词库与读音</summary><div class="tool-form"><div class="paired-fields"><label>词或短语<input id="personalWord" maxlength="100"></label><label>语言<select id="personalLanguage"><option value="zh">中文</option><option value="en">English</option><option value="ja">日本語</option></select></label></div><label>读音<input id="personalReading" placeholder="xin1 tiao4 / N AY1 T / みらい" maxlength="300"></label><label>意思 / 使用条件<input id="personalMeaning" maxlength="2000"></label><label>主题标签<input id="personalTags" maxlength="300"></label><button id="savePersonalWord" class="secondary-button">加入个人词库</button><p class="small-text">支持人名、俚语和自造词；加入后可参与查韵和整段读音分析。</p></div></details><input id="libraryFilter" class="query-input library-filter" aria-label="搜索写作资料" placeholder="搜索灵感、备选句和词库"><div id="resourceList"></div>`;

    const musicDialog=node('dialog','wide-dialog');musicDialog.id='musicDialog';musicDialog.innerHTML=`<div class="dialog-header"><div><span class="eyebrow">WORDS IN TIME</span><h2>节奏与读音</h2></div><button class="icon-button" data-close aria-label="关闭">×</button></div><div class="dialog-body"><p id="musicLine" class="music-original"></p><div class="music-settings tool-form"><div class="paired-fields"><label>BPM<input id="lineBpm" type="number" min="30" max="300" value="90"></label><label>每小节拍数<input id="lineBeats" type="number" min="1" max="12" value="4"></label></div><label>节奏时值模板<input id="lineTemplate" placeholder="1 0.5 0.5 2 1 r1"></label><p class="small-text">一个数字对应一个发音单位的拍数；r1 休止一拍，0.5 是半拍。空格分隔，按实际节奏填写。</p><details class="tool-details"><summary>纠正这行的语言与读音</summary><label>语言<select id="lineLanguage"><option value="zh">中文</option><option value="en">English</option><option value="ja">日本語</option></select></label><label>完整读音（空白则用词典）<input id="lineReading" maxlength="3000"></label></details><label>点击发音格添加 / 取消标记<select id="markType">${Object.entries(marks).map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}</select></label></div><div id="performanceStats" class="performance-stats"></div><div id="performanceGrid" class="performance-grid"></div><p id="performanceHint" class="small-text"></p><div class="button-row"><button id="playMetronome" class="secondary-button">试听节拍</button><button id="clearLineMarks" class="secondary-button">清除标记</button><button id="saveLineSettings" class="secondary-button">保存标记并重新分析</button></div><p class="small-text">英文词典重音是读音参考。停顿、换气和切分标记由你结合实际表达确认；音节数相同也不代表节奏相同。</p></div>`;
    document.body.append(musicDialog);
    musicDialog.querySelector('[data-close]').addEventListener('click',()=>musicDialog.close());
    musicDialog.addEventListener('close',stopMetronome);

    for(const n of [7,8]){const option=node('option','',n+' 发音单位');option.value=n;$('#analysisCount').append(option);}
    analysisPattern=createPatternControls({prefix:'analysis',count:$('#analysisCount'),analysis:true,onChange:markAnalysisStale});
    $('#analyzeSong').before(analysisPattern.element);
    analysisPattern.element.append(button('使用查韵中的位置设置',()=>{try{const query=host.getRhymeQuery(),profile=patternTools.options().rhymePattern;$('#analysisCount').value=String(query.count);$('#analysisLooseness').value=query.looseness;if(profile.mode==='focus')$('#analysisCross').checked=false;analysisPattern.set(profile);markAnalysisStale();}catch(error){toast(error.message);}},'text-button'));
    for(const id of ['analysisLooseness','analysisCross','analysisJoin'])$('#'+id).addEventListener('input',markAnalysisStale);
    $('#analyzeSong').addEventListener('click',analyze);
    $('#analysisCross').addEventListener('change',()=>{for(const option of $('#analysisCount').options)option.textContent=option.value+($('#analysisCross').checked?' 尾音块':' 发音单位');});
    for(const id of ['lineBpm','lineBeats','lineTemplate'])$('#'+id).addEventListener('input',drawPerformance);
    $('#clearLineMarks').addEventListener('click',()=>{lineDraft.events=[];drawPerformance();});
    $('#saveLineSettings').addEventListener('click',async()=>{try{const key=selectedLine.key,settings=formLineSettings();parseRhythmTemplate(settings.template);if(settings.reading!==(selectedLine.settings.reading||'')||settings.language!==(selectedLine.settings.language||selectedLine.language))settings.events=[];await saveMetadata(next=>{next.lineSettings[key]=settings;});$('#musicDialog').close();await analyze();toast('节奏与读音标记已保存');}catch(error){toast(error.message);}});
    $('#playMetronome').addEventListener('click',async()=>{if(metronome){stopMetronome();return;}try{const bpm=Number($('#lineBpm').value),beats=Number($('#lineBeats').value);if(bpm<30||bpm>300||beats<1)throw new Error('先设置有效的 BPM 和拍数。');audio??=new AudioContext();await audio.resume();let beat=0;const tick=()=>{const oscillator=audio.createOscillator(),gain=audio.createGain();oscillator.frequency.value=beat++%beats===0?880:660;gain.gain.setValueAtTime(.07,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.05);oscillator.connect(gain);gain.connect(audio.destination);oscillator.start();oscillator.stop(audio.currentTime+.055);};tick();metronome=setInterval(tick,60000/bpm);$('#playMetronome').textContent='停止节拍';}catch(error){toast(error.message);}});
    $('#libraryFilter').addEventListener('input',renderLibrary);
    $('#readSnippet').addEventListener('click',()=>{const context=getSelection()||getLineContext();if(!context?.text.trim()){toast('先选中一句歌词或把光标放到这一行。');return;}$('#snippetText').value=context.text;});
    $('#saveSnippet').addEventListener('click',async()=>{const value=$('#snippetText').value.trim();if(!value){toast('先写下要保存的内容。');return;}await saveSnippet(value,$('#snippetKind').value,getSelection()?.text||'');await loadLibrary();});
    $('#savePersonalWord').addEventListener('click',async()=>{try{await api('/library/words',{method:'POST',body:{text:$('#personalWord').value.trim(),language:$('#personalLanguage').value,reading:$('#personalReading').value.trim(),meaning:$('#personalMeaning').value,tags:$('#personalTags').value}});await loadLibrary();toast('个人词条已加入，可立即查韵');}catch(error){toast(error.message);}});
  }else{
    const tab=button('拾遗',()=>openPanel('library'),'');
    tab.id='libraryTab';tab.setAttribute('role','tab');tab.setAttribute('aria-selected','false');tab.setAttribute('aria-controls','libraryPanel');
    $('.panel-tabs').append(tab);
    const section=node('section');section.id='libraryPanel';section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby',tab.id);section.hidden=true;
    $('.tools-panel').append(section);
    panels.library=section;
    scrapPool=scrapPoolMod.mountScrapPool(section,host);
  }

  const vocabulary=node('label','standalone-label');vocabulary.innerHTML='中文词库范围<select id="rhymeVocabulary"><option value="all">全部词库 · 含古典表达</option><option value="general">常用白话（隐藏专名冷僻词）</option><option value="classical">古诗文有用例</option></select>';
  const posFilter=node('label','standalone-label');posFilter.innerHTML='词性筛选<select id="rhymePos"><option value="">全部词性</option><option value="n">名词</option><option value="v">动词</option><option value="a">形容词</option><option value="l">短语 / 成语</option></select>';
  $('#wordLength').closest('.paired-fields').after(vocabulary,posFilter);
  const refreshVocabulary=()=>{const hide=host.getRhymeQuery().language!=='zh'||cross.enabled();vocabulary.hidden=hide;posFilter.hidden=hide;};
  $('#rhymeVocabulary').addEventListener('input',()=>host.cancelSearch());$('#rhymePos').addEventListener('input',()=>host.cancelSearch());$('#crossEnabled').addEventListener('change',refreshVocabulary);
  $('#personalRanking').addEventListener('input',()=>host.cancelSearch());
  const versionCompare=node('div','version-compare-controls');versionCompare.innerHTML='<div class="paired-fields"><label>左侧版本<select id="versionLeft"></select></label><label>右侧版本<select id="versionRight"></select></label></div><button id="compareVersions" class="secondary-button">比较这两个版本</button><p class="small-text">显示增删行，原稿和快照都保留。</p>';$('#versionList').before(versionCompare);
  const exportMarkdown=button('导出 Markdown',()=>downloadMarkdown(),'secondary-button');$('#exportBackup').parentElement.append(exportMarkdown);

  async function refreshWriting() {writing=await api('/songs/'+getSong().id+'/writing-data');return writing;}
  function analysisOptions(){return {count:Number($('#analysisCount').value),looseness:$('#analysisLooseness').value,crossLanguage:$('#analysisCross').checked,joinJapanese:$('#analysisJoin').checked,rhymePattern:analysisPattern.options()};}
  function markAnalysisStale(){analysisSequence++;if(analysis||analysisPending)$('#analysisState').textContent='比较条件已变化，请重新分析。';}
  async function analyze() {
    if(!await flushSave())return;const song=structuredClone(getSong()),content=getContent(),id=++analysisSequence;const b=$('#analyzeSong');analysisPending=id;b.disabled=true;$('#analysisState').textContent='正在核对整段读音…';
    try{refreshAnalysisRhymes();const options=analysisOptions(),signature=JSON.stringify(options);await refreshWriting();const result=await api('/analyze-lyrics',{method:'POST',body:{content,language:song.language,...options,writingData:writing.data,readingChoices:song.lite?.readings}});if(id!==analysisSequence||getSong().id!==song.id||getContent()!==content||signature!==JSON.stringify(analysisOptions())){if(analysisPending===id)$('#analysisState').textContent='正文或条件已经变化，请重新分析。';return;}await saveMetadata(next=>{next.analysisSettings=options;});if(id!==analysisSequence)return;analysis=result;analysisSource=content;renderAnalysis();$('#analysisState').textContent=result.note;}
    catch(error){if(id===analysisSequence)$('#analysisState').textContent=error.message;}finally{if(analysisPending===id){analysisPending=0;b.disabled=false;}}
  }
  async function saveMetadata(change) {const songId=getSong().id,content=getContent();metadataQueue=metadataQueue.catch(()=>{}).then(async()=>{if(getSong().id!==songId||getContent()!==content)throw new Error('正文已经变化，请重新分析。');const next=structuredClone(writing.data);change(next);writing=await api('/songs/'+songId+'/writing-data',{method:'POST',body:{content,revision:writing.revision,data:next}});getSong().writingData=writing.data;getSong().writingRevision=writing.revision;});return metadataQueue;}
  function renderColoredText(line) {
    if(line.rhyme?.pattern){const paragraph=node('p','colored-line'),characters=[...line.text],han=characters.filter(char=>/\p{Script=Han}/u.test(char));if(line.language==='zh'&&han.length===line.units.length){let index=0;const start=line.units.length-line.count;for(const char of characters){if(!/\p{Script=Han}/u.test(char)){paragraph.append(document.createTextNode(char));continue;}const pair=line.rhyme.pairs[index++-start];if(pair)paragraph.append(node(pair.accepted?'mark':'span',pair.accepted?'rhyme-color group-'+((line.group.charCodeAt(0)-65)%8):'rhyme-difference',char));else paragraph.append(document.createTextNode(char));}}else paragraph.textContent=line.text;return paragraph;}
    const paragraph=node('p','colored-line');const ranges=[...(line.internal||[]),...(line.end?[{...line.end,group:line.group}]:[])].sort((a,b)=>a.start-b.start);let cursor=0;
    for(const range of ranges){if(range.start<cursor||range.group==='?')continue;paragraph.append(document.createTextNode(line.text.slice(cursor,range.start)));const mark=node('mark','rhyme-color group-'+((range.group.charCodeAt(0)-65)%8),line.text.slice(range.start,range.end));paragraph.append(mark);cursor=range.end;}paragraph.append(document.createTextNode(line.text.slice(cursor)));return paragraph;
  }
  function renderAnalysis() {
    const root=$('#analysisResults');root.replaceChildren();
    const legend=node('div','rhyme-legend');for(const group of analysis.groups)legend.append(node('span','rhyme-badge group-'+((group.name.charCodeAt(0)-65)%8),`${group.name} · ${group.example}`));root.append(legend);
    for(const section of analysis.schemes)root.append(node('p','scheme-label',`${section.section} · ${section.scheme}`));
    root.append(node('p','small-text',analysis.changes.length?`换韵位置：${analysis.changes.slice(0,30).map(c=>`${c.to+1} 行 ${c.fromGroup}→${c.toGroup}`).join(' · ')}`:'当前可分析行没有换韵。'));
    for(const line of analysis.lines){if(line.blank)continue;if(line.sectionMarker){root.append(node('p','section-heading',line.text));continue;}const card=node('article','analysis-line');const heading=node('div','analysis-line-heading');heading.append(node('span','',`${line.index+1} · ${line.group}`),button('节奏 / 读音',()=>openMusic(line)));card.append(heading,renderColoredText(line),node('p','small-text',`${line.units.length} ${line.mixed?'发音单位':line.language==='ja'?'音拍':'音节'}${line.unknown.length?'（部分读音待确认）':''}${line.ambiguous?' · 含多读音词':''}`));for(const condition of line.conditions||[])card.append(node('p','cross-condition',condition));if(line.unknown.length)card.append(node('p','unknown-reading','待确认：'+line.unknown.join('、')));root.append(card);}
    if(analysis.rhymePattern?.mode==='focus')for(const line of analysis.lines.filter(line=>line.rhyme?.pattern)){const card=root.querySelectorAll('.analysis-line')[[...analysis.lines.filter(item=>item.key)].findIndex(item=>item.index===line.index)];if(!card)continue;card.append(node('p','pattern-summary',(line.referenceLine===line.index?'参考行 · ':`与第 ${line.referenceLine+1} 行对照 · `)+patternSummary(line.rhyme.pattern)));const detail=node('details','pattern-line-evidence');detail.append(node('summary','','逐位读音与差异'),renderPatternEvidence(line.rhyme));card.append(detail);if(line.rejectedRhyme){const rejected=node("details","pattern-line-evidence");rejected.append(node("summary","",`未归入第 ${line.rejectedReferenceLine+1} 行韵组的原因`),renderPatternEvidence(line.rejectedRhyme,{diagnostic:true}));card.append(rejected);}if(line.coreFromStress.length)card.append(node('p','small-text','已标记重音作为核心：'+line.coreFromStress.join('、')));}
    if(analysis.warnings.length)root.append(node('h3','tool-heading','重复与句式提示'));
    for(const warning of analysis.warnings){const box=node('div','repeat-warning'+(warning.intentional?' intentional':''));box.append(node('p','',`${warning.message} · 第 ${warning.lines.map(n=>n+1).join('、')} 行`));box.append(button(warning.intentional?'取消有意重复标记':'这里是有意重复',async()=>{try{await saveMetadata(next=>{next.repeatExceptions=warning.intentional?next.repeatExceptions.filter(k=>k!==warning.key):[...new Set([...next.repeatExceptions,warning.key])];});await analyze();}catch(error){toast(error.message);}}));root.append(box);}
  }
  function openMusic(line) {if(getContent()!==analysisSource){toast('正文已变化，请重新分析后标记。');return;}selectedLine=line;lineDraft={sourceText:line.text,reading:'',language:line.language,template:'',bpm:90,beats:4,events:[],...structuredClone(line.settings)};$('#musicLine').textContent=`第 ${line.index+1} 行 · ${line.text}`;$('#lineBpm').value=lineDraft.bpm;$('#lineBeats').value=lineDraft.beats;$('#lineTemplate').value=rhythmTemplate(lineDraft.template);$('#lineLanguage').value=lineDraft.language||line.language;$('#lineReading').value=lineDraft.reading;drawPerformance();$('#musicDialog').showModal();}
  function formLineSettings(){return {...lineDraft,sourceText:selectedLine.text,bpm:Number($('#lineBpm').value),beats:Number($('#lineBeats').value),template:$('#lineTemplate').value,reading:$('#lineReading').value.trim(),language:$('#lineLanguage').value};}
  function drawPerformance() {
    stopMetronome();if(!selectedLine)return;const root=$('#performanceGrid');root.replaceChildren();
    try{const settings=formLineSettings();parseRhythmTemplate(settings.template);const performance=buildPerformance(selectedLine.units,settings);$('#saveLineSettings').disabled=false;$('#performanceStats').textContent=`${selectedLine.units.length} 发音单位 · ${performance.totalBeats} 拍 · ${performance.seconds.toFixed(1)} 秒 · ${performance.unitsPerBeat.toFixed(2)} 单位/拍 · ${performance.unitsPerSecond.toFixed(2)} 单位/秒`;
      $('#performanceHint').textContent=performance.note+(performance.unmappedUnits?` 还有 ${performance.unmappedUnits} 个发音单位未对应时值。`:'')+(performance.extraSlots?` 有 ${performance.extraSlots} 个时值格尚未对应歌词。`:'');
      for(const cell of performance.cells){const tile=button('',()=>{if(cell.index===null||!cell.unit)return;const type=$('#markType').value;const exists=lineDraft.events.some(e=>e.index===cell.index&&e.type===type);lineDraft.events=exists?lineDraft.events.filter(e=>!(e.index===cell.index&&e.type===type)):[...lineDraft.events,{index:cell.index,type}];drawPerformance();},'beat-cell');tile.style.flexBasis=Math.min(180,Math.max(64,cell.duration*62))+'px';tile.append(node('small','',`${cell.bar}.${cell.beat.toFixed(2).replace(/\.00$/,'')} · ${cell.duration} 拍`),node('strong','',cell.rest?'休止':cell.unit?.label||'空位'));if(cell.unit?.surface)tile.append(node('span','unit-surface',cell.unit.surface));const tags=[...(cell.unit?.stress==='1'?['词典主重音']:[]),...cell.marks.map(mark=>marks[mark])];tile.append(node('span','beat-marks',tags.join(' · ')));tile.classList.toggle('has-marks',!!tags.length);tile.setAttribute('aria-label',(cell.unit?.label||'休止')+' '+tags.join(' '));root.append(tile);}
    }catch(error){$('#performanceHint').textContent=error.message;$('#saveLineSettings').disabled=true;}
  }
  function stopMetronome(){if(metronome)clearInterval(metronome);metronome=null;if($('#playMetronome'))$('#playMetronome').textContent='试听节拍';}

  async function loadLibrary(){
    if(LITE&&scrapPool){await scrapPool.load();return;}
    try{resources=await api('/library');renderLibrary();}catch(error){toast(error.message);}
  }
  function renderLibrary(){const query=$('#libraryFilter').value.trim().toLowerCase(),root=$('#resourceList');root.replaceChildren();const matches=item=>[item.text,item.tags,item.meaning,item.notes].filter(Boolean).join(' ').toLowerCase().includes(query);const snippets=resources.snippets.filter(matches),words=resources.words.filter(matches);root.append(node('h3','tool-heading',`灵感与备选句 · ${snippets.length}`));if(!snippets.length)root.append(node('p','small-text','保存的灵感、意象和备选句会留在这里。'));for(const item of snippets){const card=node('article','resource-card');card.append(node('span','rhyme-badge',item.kind==='alternative'?'备选句':'灵感'),node('p','direction-text',item.text),node('p','small-text',item.tags||item.notes||''));const actions=node('div','button-row');actions.append(button('追加到歌词',()=>insertText(item.text)),button('移除',()=>removeResource('snippets',item.id)));if(item.kind==='alternative'&&item.songId===getSong()?.id&&item.sourceText){const content=getContent(),start=content.indexOf(item.sourceText);if(start>=0&&content.indexOf(item.sourceText,start+1)<0)actions.append(button('替换原句',()=>insertText(item.text,{songId:item.songId,start,end:start+item.sourceText.length,text:item.sourceText,content})));}card.append(actions);root.append(card);}root.append(node('h3','tool-heading',`个人词库 · ${words.length}`));for(const item of words){const card=node('article','resource-card');card.append(node('h3','',item.text),node('p','candidate-reading',item.reading),node('p','small-text',[item.meaning,item.tags].filter(Boolean).join(' · ')),button('移除词条',()=>removeResource('words',item.id)));root.append(card);}}
  async function removeResource(kind,id){try{await api('/library/'+kind+'/'+id,{method:'DELETE',body:{}});await loadLibrary();toast('已移除，可从完整备份恢复。');}catch(error){toast(error.message);}}

  let versionSong=null;
  function refreshVersionOptions(song){versionSong=structuredClone(song);for(const id of ['versionLeft','versionRight']){const select=$('#'+id),old=select.value;select.replaceChildren();const current=node('option','','当前版本');current.value='current';select.append(current);for(const version of song.versions){const option=node('option','',version.label+' · '+new Date(version.createdAt).toLocaleString());option.value=version.id;select.append(option);}if([...select.options].some(o=>o.value===old))select.value=old;}if($('#versionLeft').value===$('#versionRight').value&&song.versions.length)$('#versionLeft').value=song.versions[0].id;}
  $('#compareVersions').addEventListener('click',async()=>{if(!await flushSave())return;const current=await api('/songs/'+getSong().id);versionSong=current;const choose=id=>id==='current'?current:current.versions.find(v=>v.id===id);const left=choose($('#versionLeft').value),right=choose($('#versionRight').value);if(!left||!right){toast('版本列表已更新，请重新打开。');return;}const root=$('#compareBody');root.replaceChildren();$('#compareTitle').textContent='版本差异';const meta=node('div','original-comparison');meta.append(node('p','',`左：${left.title} · 右：${right.title}`));if(left.notes!==right.notes)meta.append(node('p','small-text','灵感便签也有变化。'));root.append(meta);let added=0,removed=0;for(const part of diffLines(left.content,right.content)){added+=part.type==='added'?1:0;removed+=part.type==='removed'?1:0;root.append(node('pre','diff-line '+part.type,(part.type==='added'?'+ ':part.type==='removed'?'− ':'  ')+part.text));}root.prepend(node('p','small-text',`新增 ${added} 行，删除 ${removed} 行。原文与快照未改变。`));$('#compareDialog').showModal();});
  async function downloadMarkdown(){if(!await flushSave())return;const song=getSong(),text='# '+song.title+'\n\n'+song.content.replace(/^\[(.+)\]$/gm,'## $1')+(song.notes?'\n\n## 灵感便签\n\n'+song.notes:'');try{if(await saveDocument((song.title||'未命名作品').replace(/[\\/:*?"<>|]/g,'_')+'.md',text,'text/markdown;charset=utf-8'))toast('Markdown 已导出');}catch(error){toast(error.message);}}

  return {
    handlesGeneration:()=>ai?.handlesGeneration()||false,generate:ai?.generate,closeExtraPanels,openPanel,refreshVersionOptions,
    openExpression:expressions.open,
    openStashSelection:source=>scrapPool?.openStashSelection(source),
    saveSnippet,
    queryLanguageChanged:()=>{cross.languageChanged();patternTools.languageChanged();refreshVocabulary();},
    rhymeOptions:()=>({...ai?.rhymeOptions(),personalFeedback:$('#personalRanking').checked,vocabulary:vocabulary.hidden?'all':$('#rhymeVocabulary').value,pos:posFilter.hidden?'':$('#rhymePos').value,...cross.options(),...patternTools.options()}),
    searchPath:()=>{const base=cross.enabled()?'/rhymes/cross':'/rhymes';return ai?.searchPath(base)||base;},
    showSemantic:result=>ai?.showSemantic(result),
    decorateCandidate(card,result,data){cross.decorate(card,result,data);ai?.decorate(card,result,data);if(Number.isInteger(result.expressionId))card.append(button(result.attested?'古诗文用例与释义':'中文义项与出处',()=>expressions.showEntry(result.expressionId)));if(result.pattern)card.append(node('p','pattern-summary',patternSummary(result.pattern)),node('p','small-text',result.pattern.differences.length?'第 '+result.pattern.differences.join('、')+' 位有局部差异，需试听。':'核心和各位置均达到当前条件。'));if(result.personalVerdict)card.append(node('p','small-text','你的听感：'+({yes:'认可优先',maybe:'勉强',no:'不认可，已降低排序'}[result.personalVerdict])));},
    changed(){if(!LITE&&analysis&&analysisSource!==getContent())$('#analysisState').textContent='正文已变化，当前分析为旧版本，请重新分析。';},
    songOpened(){
      ai?.songOpened();expressions.songOpened();
      if(LITE){scrapPool?.render();return;}
      analysisSequence++;analysis=null;analysisSource='';writing={data:{repeatExceptions:[],lineSettings:{}},revision:0};$('#analysisResults').replaceChildren();$('#personalLanguage').value=getSong().language;const saved=getSong().writingData?.analysisSettings;$('#analysisCount').value=String(saved?.count??2);$('#analysisLooseness').value=saved?.looseness??'natural';$('#analysisCross').checked=!!saved?.crossLanguage;$('#analysisJoin').checked=!!saved?.joinJapanese;analysisPattern?.set(saved?.rhymePattern);refreshAnalysisRhymes();$('#analysisState').textContent='按作品语言分析，可逐行纠正读音。';
    }
  };
}
