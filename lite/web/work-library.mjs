import {action,dialogFrame,element,selectField} from './ui.mjs';

export function mountWorkLibrary(host,paper) {
  const list=document.querySelector('#songList');
  const sidebar=document.querySelector('.sidebar');
  const layoutKey='shihetan-works-layout';
  const gridIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>';
  const listIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>';
  let layout=localStorage.getItem(layoutKey)==='grid'?'grid':'list';
  const layoutButton=element('button','icon-button library-layout-toggle');
  layoutButton.type='button';
  function syncLayout(){
    const isGrid=layout==='grid';
    sidebar.dataset.layout=isGrid?'grid':'';
    layoutButton.innerHTML=isGrid?listIcon:gridIcon;
    layoutButton.setAttribute('aria-pressed',String(isGrid));
    layoutButton.setAttribute('aria-label',isGrid?'切换为列表视图':'切换为封面画廊');
    layoutButton.title=isGrid?'列表视图':'封面画廊';
  }
  layoutButton.addEventListener('click',()=>{
    layout=layout==='grid'?'list':'grid';
    localStorage.setItem(layoutKey,layout);
    syncLayout();
  });
  syncLayout();

  const trashButton=action('最近删除',openTrash,'quiet-button');
  const newWork=document.querySelector('#newSong');
  const toolbar=element('div','library-actions');
  newWork.before(toolbar);
  toolbar.append(layoutButton,trashButton,newWork);
  const notes=document.querySelector('#notes'),holding=notes.parentElement;

  async function withSong(id,run) {
    try{await run(await host.api('/songs/'+id));}
    catch(error){host.toast(error.message);}
  }
  list.addEventListener('shihetan-work-menu',event=>withSong(event.detail,openMenu));
  function openMenu(song) {
    const {dialog,body}=dialogFrame(song.title||'未命名作品','work-menu');
    const items=element('div','work-menu-actions');
    function option(label,run,className='') {
      items.append(action(label,()=>{
        dialog.close();
        Promise.resolve().then(run).catch(error=>host.toast(error.message));
      },'work-menu-option '+className));
    }
    function edit(run){
      return async()=>{
        if(await host.openSong(song.id))run();
      };
    }
    option('更换封面',()=>paper.openPictures(song,'cover'));
    option('编辑页小图',()=>paper.openPictures(song,'banner'));
    option('历史版本',edit(()=>document.querySelector('#versions').click()));
    option('灵感便签',edit(openNotes));
    option('导出歌词',edit(()=>document.querySelector('#exportText').click()));
    option('作品语言',edit(openLanguage));
    option('删除作品',()=>confirmDelete(song),'work-delete');
    body.append(items);dialog.showModal();
  }
  function openNotes() {
    const {dialog,body}=dialogFrame('灵感便签','work-notes');
    body.append(notes);
    dialog.addEventListener('close',()=>holding.append(notes),{once:true});
    dialog.showModal();
  }
  function openLanguage() {
    const existing=document.querySelector('#songLanguage');
    const {dialog,body}=dialogFrame('作品语言');
    const language=selectField('语言',[['zh','中文'],['en','English'],['ja','日本語']],existing.value);
    body.append(language.label,action('保存',()=>{
      existing.value=language.input.value;
      existing.dispatchEvent(new Event('change'));
      dialog.close();
    },'primary-button'));
    dialog.showModal();
  }
  function confirmDelete(song) {
    const {dialog,body}=dialogFrame('删除作品');
    body.append(element('p','','将「'+(song.title||'未命名作品')+'」移到最近删除。'));
    const hint=element('p','field-error');hint.setAttribute('role','status');
    const confirm=action('移到最近删除',async()=>{
      confirm.disabled=true;
      try{
        if(!await host.trashWork(song.id))return;
        dialog.close();
        host.toast('已移到最近删除',{label:'撤回',run:()=>restore(song.id)});
      }catch(error){hint.textContent=error.message;}
      finally{confirm.disabled=false;}
    },'primary-button');
    body.append(hint,confirm);dialog.showModal();
  }
  async function restore(id) {
    try {await host.restoreWork(id);host.toast('作品已恢复');return true;}
    catch(error){host.toast(error.message);return false;}
  }
  function confirmPermanentDelete(title,onConfirm){
    const {dialog,body}=dialogFrame('彻底删除');
    body.append(element('p','',title));
    const confirm=action('确认彻底删除',async()=>{
      confirm.disabled=true;
      try{await onConfirm();dialog.close();}
      catch(error){host.toast(error.message);}
      finally{confirm.disabled=false;}
    },'primary-button danger-button');
    body.append(confirm);dialog.showModal();
  }
  async function openTrash() {
    const {dialog,body}=dialogFrame('最近删除','trash-dialog');
    const topBar=element('div','trash-topbar');
    const clearButton=action('清空最近删除',()=>{
      confirmPermanentDelete('彻底清空最近删除中的所有作品？清空后无法恢复。',async()=>{
        await host.api('/trash',{method:'DELETE'});
        entries.replaceChildren();
        entries.textContent='这里还没有已删除的作品';
        topBar.hidden=true;
        host.toast('已清空最近删除');
      });
    },'text-button work-delete');
    topBar.append(clearButton);
    topBar.hidden=true;
    const entries=element('div','deleted-works');
    body.append(topBar,entries);dialog.showModal();
    function updateEmpty(){
      const empty=!entries.querySelector('.deleted-work');
      topBar.hidden=empty;
      if(empty)entries.textContent='这里还没有已删除的作品';
    }
    try {
      const works=await host.api('/trash');
      for(const song of works){
        const row=element('div','deleted-work');
        const info=element('div','deleted-work-info');
        info.append(element('span','',song.title||'未命名作品'));
        if(song.deletedAt){
          info.append(element('small','muted',new Date(song.deletedAt).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})));
        }
        const actions=element('div','deleted-work-actions');
        const restoreButton=action('恢复',async()=>{
          restoreButton.disabled=true;
          if(await restore(song.id)){row.remove();updateEmpty();}
          else restoreButton.disabled=false;
        },'secondary-button');
        const purgeButton=action('彻底删除',()=>{
          confirmPermanentDelete('彻底删除「'+(song.title||'未命名作品')+'」？删除后无法恢复。',async()=>{
            await host.api('/trash/'+song.id,{method:'DELETE'});
            row.remove();updateEmpty();host.toast('已彻底删除');
          });
        },'text-button work-delete');
        actions.append(restoreButton,purgeButton);
        row.append(info,actions);
        entries.append(row);
      }
      updateEmpty();
    }catch(error){entries.textContent=error.message;}
  }
}
