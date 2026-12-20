import {action,dialogFrame,element} from './ui.mjs';
import {fontStack} from './paper-colors.mjs';
import {fontDigest,fontExtension,MAX_FONT} from './font-files.mjs';
import {asBase64} from './pictures.mjs';

const builtins=[
  ['serif','宋体 · 昭源宋体'],['fangsong','仿宋 · 朱雀仿宋'],['wenkai','楷体 · 霞鹜文楷'],
  ['sans','黑体 · 思源黑体'],['source-serif','思源宋体'],
  ['kai','手写 · 马善政'],['mono','等宽']
];
const names=new Map(builtins);
const registered=new Map();
const sample='远山渐入暮色';
const importTypes='.ttf,.otf,font/ttf,font/otf,application/font-sfnt';

function fontKey(id){return 'font-'+id;}
async function decodeFace(key,source) {
  const face=new FontFace(key,source);
  await face.load();
  document.fonts.add(face);
}
export function ensureFont(host,key) {
  if(!/^font-[0-9a-f]{64}$/.test(key||''))return Promise.resolve();
  if(!registered.has(key)) {
    const loading=host.api('/fonts/'+key.slice(5)).then(({url,encoded})=>{
      if(url)return decodeFace(key,'url("'+url+'")');
      if(!encoded)throw new Error('未能读取这款已导入字体。');
      const raw=atob(encoded),bytes=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
      return decodeFace(key,bytes.buffer);
    }).catch(error=>{registered.delete(key);throw error;});
    registered.set(key,loading);
  }
  return registered.get(key);
}

export function fontControl(host,labelText,value,update,{fallback='继承纸面'}={}) {
  const label=element('div','font-control');
  const caption=element('span','',labelText);
  const choice=action('',()=>openFonts(host,value,set),'secondary-button');
  let version=0;
  function show(key) {
    value=key;
    const stamp=++version;
    const title=names.get(key)||(key?'已导入字体':fallback);
    choice.textContent=title;
    choice.setAttribute('aria-label',labelText+' · '+title);
    if(key&&!names.has(key))host.api('/fonts').then(entries=>{
      for(const entry of entries)names.set(fontKey(entry.id),entry.name);
      if(stamp===version&&names.has(key))show(key);
    }).catch(()=>{});
  }
  function set(key){show(key);update(key);}
  label.append(caption,choice);
  show(value);
  return {label,show};
}

async function openFonts(host,current,choose) {
  const {dialog,body}=dialogFrame('字体','font-dialog');
  const list=element('div','font-list');
  const notice=element('p','field-error');notice.setAttribute('role','status');
  const input=element('input');input.type='file';input.accept=importTypes;input.hidden=true;
  const importer=action('导入字体',()=>input.click(),'secondary-button');
  function add(key,name) {
    const item=action('',()=>{choose(key);dialog.close();},'font-option');
    item.setAttribute('aria-pressed',key===current);
    const title=element('strong','',name);
    const preview=element('span','',sample);
    preview.style.fontFamily=fontStack(key);
    item.append(title,preview);list.append(item);
    ensureFont(host,key).catch(()=>{
      preview.textContent='本机字体未能载入';
      item.disabled=true;
    });
  }
  function fill(custom) {
    list.replaceChildren();
    for(const [key,name] of builtins)add(key,name);
    for(const font of custom){const key=fontKey(font.id);names.set(key,font.name);add(key,font.name);}
  }
  input.addEventListener('change',async()=>{
    const file=input.files[0];input.value='';
    if(!file)return;
    notice.textContent='';
    importer.disabled=true;
    try{
      if(file.size>MAX_FONT)throw new Error('请选择 32 MB 以内的 TTF 或 OTF 字体。');
      const bytes=new Uint8Array(await file.arrayBuffer());
      const extension=fontExtension(bytes);
      const id=await fontDigest(bytes),key=fontKey(id);
      if(!registered.has(key)){
        const loaded=decodeFace(key,bytes.buffer);
        registered.set(key,loaded);
        try{await loaded;}catch{registered.delete(key);throw new Error('此字体无法使用，请换一个 TTF 或 OTF 文件。');}
      }
      const name=file.name.replace(/\.(ttf|otf)$/i,'').trim().slice(0,100)||'导入字体';
      const profile=await host.api('/fonts',{method:'POST',body:{id,extension,name,encoded:await asBase64(file)}});
      names.set(key,profile.name);
      if(dialog.open){choose(key);dialog.close();}
    }catch(error){notice.textContent=error.message;}
    finally{importer.disabled=false;}
  });
  fill([]);
  body.append(importer,input,notice,list);
  dialog.showModal();
  try{
    const fonts=await host.api('/fonts');
    if(dialog.open)fill(fonts);
  }catch(error){notice.textContent=error.message;}
}
