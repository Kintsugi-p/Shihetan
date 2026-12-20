import {saveDocument} from '../../public/runtime.js';
import {defaultPaper} from './song-data.mjs';
import {action,dialogFrame,element,selectField} from './ui.mjs';
import {fontStack,paperColors,paperTints,swatchLabel,textures} from './paper-colors.mjs';
import {ensureFont,fontControl} from './font-studio.mjs';
import {canvasBlob,croppedDraw,drawPoster,planPoster} from './poster.mjs';
import {asBase64,MAX_PICTURE} from './pictures.mjs';

const $=selector=>document.querySelector(selector);
const paperFor=song=>({...defaultPaper,...song?.lite?.paper});
const inkPresets=[
  ['#294652','青墨'],
  ['#222c34','松烟'],
  ['#4e4238','焦茶'],
  ['#4b3d59','黛紫'],
  ['#373c3f','石炭']
];

function slider(name,min,max,value) {
  const label=element('label','paper-field',name);
  const input=element('input');
  input.type='range';input.min=min;input.max=max;input.value=value;
  input.setAttribute('aria-label',name);
  label.append(input);
  return {label,input};
}

function visualColorField(name,value,presets=[]) {
  const wrap=element('div','paper-field visual-color-field');
  const head=element('div','visual-color-head');
  const title=element('span','',name);
  const picker=element('input','visual-color-picker');
  picker.type='color';picker.value=/^#[0-9a-f]{6}$/i.test(value)?value:'#294652';
  picker.setAttribute('aria-label',name+'取色器');
  const hex=element('input','visual-color-hex');
  hex.type='text';hex.value=picker.value;hex.maxLength=7;hex.autocomplete='off';hex.spellcheck=false;
  hex.pattern='#[a-fA-F0-9]{6}';hex.required=true;hex.setAttribute('aria-label',name+'色码');
  const controls=element('div','visual-color-controls');
  controls.append(picker,hex);
  head.append(title,controls);
  wrap.append(head);
  let swatchRow=null;
  if(presets.length){
    swatchRow=element('div','paper-swatches');
    for(const [colorValue,label] of presets){
      const swatch=action(label,()=>{
        picker.value=colorValue;hex.value=colorValue;
        hex.dispatchEvent(new Event('input',{bubbles:true}));
      },'paper-swatch secondary-button');
      swatch.style.setProperty('--swatch',colorValue);
      swatch.style.setProperty('--swatch-label',swatchLabel(colorValue));
      swatch.dataset.tint=colorValue.toLowerCase();
      swatchRow.append(swatch);
    }
    wrap.append(swatchRow);
  }
  picker.addEventListener('input',()=>{
    hex.value=picker.value;
    hex.dispatchEvent(new Event('input',{bubbles:true}));
  });
  hex.addEventListener('input',()=>{
    if(/^#[0-9a-f]{6}$/i.test(hex.value))picker.value=hex.value;
  });
  return {
    label:wrap,input:hex,picker,swatchRow,
    syncSwatches(){
      if(!swatchRow)return;
      const current=hex.value.toLowerCase();
      for(const sw of swatchRow.children)sw.setAttribute('aria-pressed',sw.dataset.tint===current);
    }
  };
}

export function mountPaperStudio(host) {
  const paper=$('.paper');
  const banner=element('img','work-banner');
  banner.alt='';banner.hidden=true;
  paper.querySelector('#songTitle').before(banner);
  $('.document-actions').prepend(action('纸面',openAppearance,'quiet-button'));
  const images=new Map();
  function picture(id) {
    if(!id)return Promise.resolve('');
    if(!images.has(id)) {
      const loader=host.api('/pictures/'+id).catch(error=>{images.delete(id);throw error;});
      images.set(id,loader);
      if(images.size>20)images.delete(images.keys().next().value);
    }
    return images.get(id);
  }
  function pictureNode(node,id) {
    if(node.dataset.renderedPicture===id)return;
    node.dataset.renderedPicture=id;
    node.hidden=true;
    node.parentElement?.classList.remove('has-cover');
    if(!id)return;
    picture(id).then(url=>{
      if(node.dataset.renderedPicture!==id||!url)return;
      node.src=url;node.hidden=false;
      if(node.parentElement?.classList.contains('song-thumb'))node.parentElement.classList.add('has-cover');
    }).catch(()=>{if(node.dataset.renderedPicture===id)node.removeAttribute('data-rendered-picture');});
  }
  function fillCovers() {
    for(const image of document.querySelectorAll('.song-cover[data-picture]'))pictureNode(image,image.dataset.picture);
  }
  function renderPaper(surface,settings) {
    const colors=paperColors(settings);
    const style=surface.style;
    style.setProperty('--paper-color',colors.ground);
    style.setProperty('--paper-ink',colors.ink);
    style.setProperty('--paper-font',fontStack(settings.font));
    style.setProperty('--paper-size',settings.size+'px');
    style.setProperty('--title-size',settings.titleSize+'px');
    surface.dataset.texture=settings.texture;
  }
  let lastStyle,lastSong;
  function refresh() {
    const song=host.getSong();
    if(!song)return;
    const appearance=paperFor(song),lite=song.lite||{};
    if(lastSong!==song.id||JSON.stringify(appearance)!==lastStyle){
      renderPaper(paper,appearance);
      lastSong=song.id;lastStyle=JSON.stringify(appearance);
    }
    const fonts=new Set([appearance.font,...(lite.formats||[]).map(run=>run.font)]);
    for(const key of fonts)ensureFont(host,key).catch(()=>{});
    pictureNode(banner,lite.hideBanner?'':lite.banner||lite.cover||'');
  }

  function openAppearance() {
    const song=host.getSong();
    if(!song)return;
    const draft=paperFor(song);
    let showLineCounts=song.lite?.showLineCounts??true;
    const {dialog,body}=dialogFrame('作品纸面','paper-dialog');
    const preview=element('div','paper-preview');
    preview.append(element('span','',host.content().split('\n').find(line=>line.trim())?.slice(0,48)||'远山渐入暮色'));
    const font=fontControl(host,'正文字体',draft.font,key=>{draft.font=key;updatePreview();});
    const size=slider('正文字号',14,38,draft.size),title=slider('标题字号',16,56,draft.titleSize);
    const sizeValue=element('output','paper-value',String(draft.size)),titleValue=element('output','paper-value',String(draft.titleSize));
    size.label.prepend(sizeValue);
    title.label.prepend(titleValue);
    const ink=visualColorField('文字颜色',draft.ink,inkPresets);
    const tint=visualColorField('纸面底色',draft.tint,paperTints);
    const strength=slider('色彩浓淡',0,100,draft.depth);
    const texture=selectField('纹理',textures,draft.texture);
    const countToggleLabel=element('label','checkbox-label paper-toggle');
    const countToggle=element('input');
    countToggle.type='checkbox';countToggle.checked=showLineCounts;
    countToggle.addEventListener('change',()=>{showLineCounts=countToggle.checked;});
    countToggleLabel.append(countToggle,document.createTextNode('行尾静默显示每行字数 / 音节数'));
    const hint=element('p','small-text');
    const apply=action('保存纸面',async()=>{
      if(host.getSong()?.id!==song.id)return;
      if(!ink.input.checkValidity()||!tint.input.checkValidity()){hint.textContent='请使用取色器，或输入 # 加六位色码。';return;}
      updatePreview();
      apply.disabled=true;
      try{
        host.updateLiteMetadata({...host.getSong().lite,paper:draft,showLineCounts});
        if(await host.flushSave())dialog.close();
      }catch(error){hint.textContent=error.message;}
      finally{apply.disabled=false;}
    },'primary-button');
    body.append(preview,font.label,size.label,title.label,ink.label,tint.label,strength.label,texture.label,countToggleLabel,hint,apply);
    function updatePreview(){
      const config=draft;
      config.size=Number(size.input.value);config.titleSize=Number(title.input.value);
      config.texture=texture.input.value;config.depth=Number(strength.input.value);
      if(ink.input.checkValidity()&&ink.input.value)config.ink=ink.input.value;
      if(tint.input.checkValidity()&&tint.input.value)config.tint=tint.input.value;
      sizeValue.textContent=String(config.size);
      titleValue.textContent=String(config.titleSize);
      ink.syncSwatches();
      tint.syncSwatches();
      ensureFont(host,config.font).catch(()=>{});
      renderPaper(preview,config);
    }
    for(const field of [size,title,ink,tint,strength,texture])field.input.addEventListener('input',updatePreview);
    updatePreview();dialog.showModal();
  }

  function openPictures(song,field) {
    const draft={cover:song.lite?.cover,banner:song.lite?.banner,hideBanner:!!song.lite?.hideBanner};
    const {dialog,body}=dialogFrame(field==='cover'?'作品封面':'编辑页小图','work-pictures');
    const sources=element('div','paper-images'),hint=element('p','field-error');
    const save=action('保存',async()=>{
      save.disabled=true;
      const patch=field==='cover'?{cover:draft.cover}:{banner:draft.banner,hideBanner:draft.hideBanner};
      try{if(await host.changeWorkPictures(song.id,patch))dialog.close();}
      catch(error){hint.textContent=error.message;}
      finally{save.disabled=false;}
    },'primary-button');
    body.append(sources,hint,save);
    function updateImages(){
      sources.replaceChildren();
        const row=element('div','paper-image-row');
        const avatar=element('img');
        avatar.alt='';avatar.hidden=true;
        pictureNode(avatar,field==='banner'&&draft.hideBanner?'':draft[field]||(field==='banner'?draft.cover:'')||'');
        const area=element('div','');
        const picker=element('input');
        picker.type='file';picker.accept='image/*';picker.hidden=true;
        picker.addEventListener('change',async()=>{
          const file=picker.files[0];
          picker.value='';
          if(!file)return;
          try{await crop(file,field,id=>{draft[field]=id;if(field==='banner')draft.hideBanner=false;updateImages();},host);}
          catch(error){hint.textContent=error.message;}
        });
        const controls=element('div','button-row');
        controls.append(action('选择图片',()=>picker.click(),'secondary-button'));
        if(draft[field])controls.append(action(field==='cover'?'清除封面':'沿用封面',()=>{draft[field]=undefined;updateImages();}));
        if(field==='banner')controls.append(action(draft.hideBanner?'显示顶图':'收起顶图',()=>{draft.hideBanner=!draft.hideBanner;updateImages();}));
        area.append(picker,controls);
        row.append(avatar,area);
        sources.append(row);
    }
    updateImages();dialog.showModal();
  }

  async function openPoster(context) {
    if(!context?.text.trim()){host.toast('先选中要做成海报的歌词。');return;}
    const song=host.getSong();
    const {dialog,body}=dialogFrame('歌词海报','paper-poster');
    const layout=selectField('排版',[['gallery','画廊展签'],['center','素纸居中'],['cover','封面配文'],['left','长段左对齐']]);
    const background=selectField('底图',[['gallery','画廊素白'],['paper','随作品纸面'],['mist','雾蓝纸'],['warm','暖米纸'],['gray','月灰纸'],['picture','封面淡铺']]);
    const stamp=selectField('水印',[['none','无'],['author','作品署名'],['brand','诗鹤滩']]);
    const authorLabel=element('label','paper-field','署名');
    const author=element('input');author.value=song.title;author.maxLength=40;
    authorLabel.append(author);authorLabel.hidden=true;
    const canvas=element('canvas','poster-preview');
    canvas.setAttribute('aria-label','歌词海报预览');
    const hint=element('p','small-text');
    hint.setAttribute('role','status');
    const pageControls=element('div','button-row poster-pages');
    pageControls.hidden=true;
    const previous=action('上一页',()=>page(-1),'secondary-button'),next=action('下一页',()=>page(1),'secondary-button');
    const pageNumber=element('span','small-text');
    pageControls.append(previous,pageNumber,next);
    let plan,index=0,sequence=0;
    const save=action('保存 PNG',async()=>{
      if(!plan)return;
      save.disabled=true;
      try{
        const filename=(song.title||'歌词').replace(/[\\/:*?"<>|]/g,'_').slice(0,60)+'-海报'+(plan.pages.length>1?'-'+(index+1):'')+'.png';
        if(await saveDocument(filename,await canvasBlob(canvas),'image/png'))host.toast('海报图片已保存');
      }catch(error){hint.textContent=error.message;}
      finally{save.disabled=false;}
    },'primary-button');
    const fields=element('div','poster-options');
    fields.append(layout.label,background.label,stamp.label,authorLabel);
    body.append(fields,canvas,hint,pageControls,save);
    function page(delta){
      if(!plan)return;
      index=Math.max(0,Math.min(plan.pages.length-1,index+delta));
      drawPoster(canvas,plan,index);
      pageControls.hidden=plan.pages.length<2;
      pageNumber.textContent=(index+1)+' / '+plan.pages.length;
      previous.disabled=index===0;
      next.disabled=index===plan.pages.length-1;
    }
    async function render(){
      const id=++sequence;plan=null;save.disabled=true;
      authorLabel.hidden=stamp.input.value!=='author';
      try{
        const cover=layout.input.value==='gallery'||layout.input.value==='cover'||background.input.value==='picture'?await picture(song.lite?.cover):'';
        const watermark=stamp.input.value==='brand'?'诗鹤滩':stamp.input.value==='author'?author.value.trim():'';
        const fonts=new Set([paperFor(song).font,...(song.lite?.formats||[]).filter(run=>run.end>context.start&&run.start<context.end).map(run=>run.font)]);
        await Promise.all([...fonts].map(key=>ensureFont(host,key).catch(()=>{})));
        const current=await planPoster({text:context.text,source:context.content,start:context.start,typography:song.lite,
          paper:paperFor(song),layout:layout.input.value,background:background.input.value,cover,watermark});
        if(id!==sequence||!dialog.open)return;
        plan=current;index=0;page(0);
        hint.textContent=plan.pages.length>1?'选区共 '+plan.pages.length+' 页，可逐页保存 PNG。':'保存为 1080 像素宽的 PNG。';
        save.disabled=false;
      }catch(error){if(id===sequence)hint.textContent=error.message;}
    }
    for(const input of [layout.input,background.input,stamp.input,author])input.addEventListener('input',render);
    dialog.showModal();render();
  }
  document.addEventListener('shihetan-work',refresh);
  $('#songList').addEventListener('shihetan-covers',fillCovers);
  fillCovers();refresh();
  return {openPoster,openPictures};
}

async function crop(file,field,update,host) {
  if(file.size>30*1024*1024)throw new Error('请选择小于 30 MB 的图片。');
  let image;
  try{image=await createImageBitmap(file);}catch{throw new Error('此图片无法打开，可试试 JPG、PNG 或 WebP。');}
  const {dialog,body}=dialogFrame(field==='cover'?'裁切作品封面':'裁切页顶图','crop-dialog');
  const canvas=element('canvas','crop-preview');
  canvas.width=field==='cover'?720:1080;
  canvas.height=field==='cover'?720:300;
  const x=slider('水平位置',0,100,50),y=slider('垂直位置',0,100,50),zoom=slider('缩放',100,250,100);
  const hint=element('p','small-text');
  const apply=action('采用裁切',async()=>{
    apply.disabled=true;
    try{
      let blob=await canvasBlob(canvas,'image/jpeg',.87);
      if(blob.size>MAX_PICTURE)blob=await canvasBlob(canvas,'image/jpeg',.69);
      const {id}=await host.api('/pictures',{method:'POST',body:{encoded:await asBase64(blob)}});
      if(dialog.open){update(id);dialog.close();}
    }catch(error){hint.textContent=error.message;}
    finally{apply.disabled=false;}
  },'primary-button');
  function draw(){
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#f7fbfd';ctx.fillRect(0,0,canvas.width,canvas.height);
    croppedDraw(ctx,image,0,0,canvas.width,canvas.height,Number(x.input.value)/100,Number(y.input.value)/100,Number(zoom.input.value)/100);
  }
  for(const field of [x,y,zoom])field.input.addEventListener('input',draw);
  dialog.addEventListener('close',()=>image.close(),{once:true});
  body.append(canvas,x.label,y.label,zoom.label,hint,apply);
  dialog.showModal();draw();
}
