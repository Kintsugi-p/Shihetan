import {action,dialogFrame,element} from './ui.mjs';
import {asBase64} from './pictures.mjs';
import {MAX_AUDIO,audioExtensionFromMime,audioExtensionFromName} from './audio-files.mjs';

const native=globalThis.ShiheTan;

function formatDuration(ms=0){
  const sec=Math.max(0,Math.round(ms/1000));
  const m=Math.floor(sec/60),s=sec%60;
  return m+':'+String(s).padStart(2,'0');
}
function formatSec(sec=0){
  return formatDuration(Math.max(0,sec)*1000);
}

export function mountVoiceMemo(host) {
  const trigger=action('',()=>{
    if(recording)stopRecording();
    else startRecording();
  },'quiet-button voice-trigger');
  trigger.setAttribute('aria-label','录制语音备忘');
  trigger.title='语音备忘';
  trigger.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6"/></svg>';

  const trackBtn=action('伴奏',()=>{
    const song=host.getSong();
    if(!song){host.toast('先打开一首作品。');return;}
    const hasTrack=(song.lite?.memos||[]).some(m=>m.kind==='track');
    if(!hasTrack&&!(song.lite?.memos?.length)){
      fileInput.click();
    }else{
      expanded=!expanded;
      renderList();
    }
  },'quiet-button track-trigger');
  trackBtn.setAttribute('aria-label','导入或播放伴奏');
  document.querySelector('.document-actions').append(trackBtn,trigger);

  const fileInput=element('input');
  fileInput.type='file';
  fileInput.accept='audio/*,.mp3,.m4a,.wav,.ogg,.webm';
  fileInput.hidden=true;
  document.body.append(fileInput);

  const bar=element('div','voice-bar');
  bar.hidden=true;
  const recordingPill=element('div','voice-recording-pill');
  recordingPill.hidden=true;
  const recTimer=element('span','voice-timer','● 0:00');
  const stopBtn=action('完成',stopRecording,'secondary-button voice-stop');
  const cancelBtn=action('取消',cancelRecording,'quiet-button');
  recordingPill.append(recTimer,stopBtn,cancelBtn);

  const summaryBtn=action('',()=>{expanded=!expanded;renderList();},'voice-summary-pill');
  const listEl=element('div','voice-memo-list');
  listEl.hidden=true;
  bar.append(recordingPill,summaryBtn,listEl);

  const toolbar=document.querySelector('.editor-toolbar');
  toolbar.after(bar);

  let recording=false,startedAt=0,tickTimer=null,expanded=false;
  let webRecorder=null,webChunks=[],webStream=null;
  let player=null,playingId=null,lastSongId=null;
  let loopA=null,loopB=null,playbackRate=1;
  let lastSeekTarget=null,lastSeekAt=0;
  const audioUrls=new Map();

  function seekPlayer(sec){
    if(!player||!Number.isFinite(sec))return;
    const dur=Number.isFinite(player.duration)&&player.duration>0?player.duration:Infinity;
    const clamped=Math.max(0,Math.min(sec,dur>0.2?dur-0.05:dur));
    const now=Date.now();
    if(lastSeekTarget!==null&&Math.abs(lastSeekTarget-clamped)<0.05&&now-lastSeekAt<180)return;
    lastSeekTarget=clamped;lastSeekAt=now;
    player.currentTime=clamped;
  }

  function stopPlayback(){
    if(player){player.pause();player.currentTime=0;player=null;}
    playingId=null;loopA=null;loopB=null;playbackRate=1;lastSeekTarget=null;lastSeekAt=0;
    renderList();
  }

  function updateTick(){
    recTimer.textContent='● '+formatDuration(Date.now()-startedAt);
  }

  async function startRecording(){
    const song=host.getSong();
    if(!song){host.toast('先打开一首作品。');return;}
    if((song.lite?.memos?.length||0)>=20){host.toast('单首作品最多保留 20 条语音备忘。');return;}
    stopPlayback();
    if(native?.startAudioRecord){
      const res=JSON.parse(native.startAudioRecord());
      if(!res.ok){
        host.toast(res.error||'无法启动录音。');
        return;
      }
      recording=true;startedAt=Date.now();
      updateBarState();
      tickTimer=setInterval(updateTick,500);
      return;
    }
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
      host.toast('当前预览环境不支持麦克风录音，请在手机安装包中使用。');
      return;
    }
    try{
      webStream=await navigator.mediaDevices.getUserMedia({audio:true});
      const mimeCandidates=['audio/webm;codecs=opus','audio/webm','audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/ogg;codecs=opus'];
      const mime=typeof MediaRecorder.isTypeSupported==='function'?(mimeCandidates.find(t=>MediaRecorder.isTypeSupported(t))||''):'';
      webChunks=[];
      webRecorder=mime?new MediaRecorder(webStream,{mimeType:mime}):new MediaRecorder(webStream);
      webRecorder.ondataavailable=e=>{if(e.data?.size)webChunks.push(e.data);};
      webRecorder.start();
      recording=true;startedAt=Date.now();
      updateBarState();
      tickTimer=setInterval(updateTick,500);
    }catch(error){
      cleanupWebStream();
      host.toast('未能获取麦克风权限：'+(error.message||'请检查权限设置'));
    }
  }

  function cleanupWebStream(){
    if(webStream){for(const t of webStream.getTracks())t.stop();webStream=null;}
    webRecorder=null;webChunks=[];
  }

  async function stopRecording(){
    if(!recording)return;
    clearInterval(tickTimer);tickTimer=null;
    const song=host.getSong();
    const elapsed=Date.now()-startedAt;
    recording=false;
    updateBarState();
    try{
      let saved;
      if(native?.stopAudioRecord){
        const res=JSON.parse(native.stopAudioRecord());
        if(!res.ok)throw new Error(res.error||'录音未能保存。');
        saved={id:res.id,ext:res.ext,durationMs:res.durationMs||elapsed};
      }else if(webRecorder){
        const fallbackType=webRecorder.mimeType||(/iPad|iPhone|iPod/.test(navigator.userAgent)?'audio/mp4':'audio/webm');
        const blob=await new Promise((resolve,reject)=>{
          webRecorder.onstop=()=>resolve(new Blob(webChunks,{type:webChunks[0]?.type||fallbackType}));
          webRecorder.onerror=e=>reject(e.error||new Error('录音中断。'));
          webRecorder.stop();
        });
        cleanupWebStream();
        if(!blob.size)throw new Error('录音时间太短，未采集到声音。');
        const ext=audioExtensionFromMime(blob.type||fallbackType);
        const encoded=await asBase64(blob);
        const res=await host.api('/audio',{method:'POST',body:{encoded,ext}});
        saved={id:res.id,ext:res.ext,durationMs:elapsed};
      }
      if(!saved||!song||host.getSong()?.id!==song.id)return;
      const existing=song.lite?.memos||[];
      const memo={
        id:saved.id,ext:saved.ext,
        title:'哼唱 '+(existing.length+1),
        durationMs:Math.round(saved.durationMs),
        createdAt:new Date().toISOString()
      };
      host.updateLiteMetadata({...song.lite,memos:[memo,...existing]},{undoable:false});
      await host.flushSave();
      expanded=true;
      renderList();
      host.toast('语音备忘已保存');
    }catch(error){
      cleanupWebStream();
      host.toast(error.message||'录音保存失败。');
    }
  }

  function cancelRecording(){
    if(!recording)return;
    clearInterval(tickTimer);tickTimer=null;
    recording=false;
    if(native?.cancelAudioRecord)native.cancelAudioRecord();
    if(webRecorder){try{webRecorder.stop();}catch{}}
    cleanupWebStream();
    updateBarState();
  }

  fileInput.addEventListener('change',async()=>{
    const file=fileInput.files?.[0];
    fileInput.value='';
    if(!file)return;
    const song=host.getSong();
    if(!song){host.toast('先打开一首作品。');return;}
    if((song.lite?.memos?.length||0)>=20){host.toast('单首作品最多保留 20 条音频。');return;}
    if(file.size>MAX_AUDIO){host.toast('音频文件不能超过 20 MB。');return;}
    try{
      const ext=audioExtensionFromName(file.name,file.type);
      const encoded=await asBase64(file);
      const res=await host.api('/audio',{method:'POST',body:{encoded,ext}});
      if(host.getSong()?.id!==song.id)return;
      const cleanTitle=file.name.replace(/\.[^.]+$/,'').slice(0,60)||'伴奏';
      let durationMs=0;
      try{
        const tempUrl=URL.createObjectURL(file);
        durationMs=await new Promise(resolve=>{
          const probe=new Audio(tempUrl);
          probe.addEventListener('loadedmetadata',()=>{resolve(Math.round((probe.duration||0)*1000));URL.revokeObjectURL(tempUrl);},{once:true});
          probe.addEventListener('error',()=>{resolve(0);URL.revokeObjectURL(tempUrl);},{once:true});
        });
      }catch{}
      const existing=host.getSong().lite?.memos||[];
      const track={id:res.id,ext:res.ext,kind:'track',title:cleanTitle,durationMs,createdAt:new Date().toISOString()};
      host.updateLiteMetadata({...host.getSong().lite,memos:[track,...existing]},{undoable:false});
      await host.flushSave();
      expanded=true;
      renderList();
      host.toast('伴奏已导入');
    }catch(error){
      host.toast(error.message||'伴奏导入失败。');
    }
  });

  function openMarkerDialog(memo,timeSec){
    const {dialog,body}=dialogFrame('标记段落位置 · '+formatSec(timeSec));
    const input=element('input','query-input');
    input.placeholder='段落名，如：主歌 / 副歌 / 桥段';
    input.maxLength=30;
    const presets=element('div','compact-pill-row');
    for(const name of ['前奏','主歌','预副歌','副歌','桥段','尾奏']){
      presets.append(action(name,()=>{input.value=name;},'filter-pill'));
    }
    const save=action('保存标记',()=>{
      const label=input.value.trim();
      if(!label){host.toast('先输入或选择一个段落名称。');return;}
      const song=host.getSong();if(!song)return;
      const memos=(song.lite?.memos||[]).map(item=>{
        if(item.id!==memo.id)return item;
        const markers=[...(item.markers||[]),{timeSec:Math.round(timeSec*10)/10,label}].sort((a,b)=>a.timeSec-b.timeSec).slice(0,30);
        return {...item,markers};
      });
      host.updateLiteMetadata({...song.lite,memos},{undoable:false});
      dialog.close();
      host.toast('已标点：'+label);
    },'primary-button');
    body.append(presets,input,save);
    dialog.showModal();
  }

  function removeMarker(memo,markerIndex){
    const song=host.getSong();if(!song)return;
    const memos=(song.lite?.memos||[]).map(item=>{
      if(item.id!==memo.id)return item;
      const markers=(item.markers||[]).filter((_,i)=>i!==markerIndex);
      return {...item,markers:markers.length?markers:undefined};
    });
    host.updateLiteMetadata({...song.lite,memos},{undoable:false});
  }

  async function togglePlay(memo,seekSec=null){
    if(playingId===memo.id&&player&&seekSec===null){
      stopPlayback();return;
    }
    if(playingId===memo.id&&player&&seekSec!==null){
      seekPlayer(seekSec);
      if(player.paused)await player.play();
      return;
    }
    stopPlayback();
    try{
      let src=audioUrls.get(memo.id);
      if(!src){
        src=await host.api('/audio/'+memo.id+'.'+memo.ext);
        if(!src)throw new Error('未能读取这条音频。');
        // iOS Safari plays Blob URLs much more reliably than long data: URIs.
        if(src.startsWith('data:')){
          const blob=await (await fetch(src)).blob();
          src=URL.createObjectURL(blob);
        }
        audioUrls.set(memo.id,src);
      }
      const audio=new Audio(src);
      audio.playsInline=true;
      audio.playbackRate=playbackRate;
      player=audio;playingId=memo.id;loopA=null;loopB=null;
      const syncScrubber=()=>{
        if(player!==audio)return;
        const scrubber=listEl.querySelector('.audio-scrubber');
        const timeLabel=listEl.querySelector('.audio-time-readout');
        const total=Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:(memo.durationMs/1000||0);
        if(scrubber&&!scrubber.dataset.dragging&&!audio.seeking){
          scrubber.max=String(Math.max(1,total));
          scrubber.value=String(audio.currentTime);
        }
        if(timeLabel&&!scrubber?.dataset.dragging)timeLabel.textContent=`${formatSec(audio.currentTime)} / ${formatSec(total)}`;
      };
      audio.addEventListener('timeupdate',()=>{
        if(player!==audio)return;
        if(loopA!==null&&loopB!==null&&loopB>loopA&&audio.currentTime>=loopB){
          audio.currentTime=loopA;
        }
        syncScrubber();
      });
      audio.addEventListener('loadedmetadata',()=>{
        if(player!==audio)return;
        if(seekSec!==null)seekPlayer(seekSec);
        syncScrubber();
      });
      audio.addEventListener('durationchange',syncScrubber);
      audio.addEventListener('seeked',syncScrubber);
      audio.addEventListener('ended',()=>{
        if(player!==audio)return;
        if(loopA!==null&&loopB!==null&&loopB>loopA){audio.currentTime=loopA;audio.play();return;}
        player=null;playingId=null;loopA=null;loopB=null;renderList();
      });
      audio.addEventListener('error',()=>{if(player===audio){player=null;playingId=null;loopA=null;loopB=null;renderList();host.toast('音频未能播放。');}});
      renderList();
      if(seekSec!==null&&audio.readyState>=1)seekPlayer(seekSec);
      await audio.play();
    }catch(error){
      stopPlayback();
      host.toast(error.message||'无法播放这条音频。');
    }
  }

  function renameMemo(memo){
    const {dialog,body}=dialogFrame('重命名语音备忘');
    const input=element('input','query-input');
    input.value=memo.title||'';input.maxLength=60;input.placeholder='如：副歌旋律草稿';
    const save=action('保存',()=>{
      const song=host.getSong();if(!song)return;
      const memos=(song.lite?.memos||[]).map(item=>item.id===memo.id?{...item,title:input.value.trim()||'语音备忘'}:item);
      host.updateLiteMetadata({...song.lite,memos},{undoable:false});
      dialog.close();
    },'primary-button');
    body.append(input,save);
    dialog.showModal();input.focus();input.select();
  }

  function removeMemo(memo){
    const song=host.getSong();if(!song)return;
    if(playingId===memo.id)stopPlayback();
    const memos=(song.lite?.memos||[]).filter(item=>item.id!==memo.id);
    host.updateLiteMetadata({...song.lite,memos:memos.length?memos:undefined},{undoable:false});
    host.toast('已移除语音备忘');
  }

  function updateBarState(){
    const memos=host.getSong()?.lite?.memos||[];
    trigger.classList.toggle('recording',recording);
    trigger.setAttribute('aria-pressed',recording);
    recordingPill.hidden=!recording;
    summaryBtn.hidden=!memos.length;
    bar.hidden=!recording&&!memos.length;
    if(memos.length){
      const hasTrack=memos.some(m=>m.kind==='track');
      summaryBtn.textContent=`${hasTrack?'伴奏与语音':'语音备忘'} · ${memos.length} 条 ${expanded?'▴':'▾'}`;
    }
    listEl.hidden=!expanded||!memos.length;
  }

  function renderList(){
    const memos=host.getSong()?.lite?.memos||[];
    listEl.replaceChildren();
    if(memos.length){
      const head=element('div','voice-drawer-head');
      head.append(
        element('span','small-text','点击标签跳段播放，播放时可设 A-B 循环'),
        action('+ 导入伴奏',()=>fileInput.click(),'text-button')
      );
      listEl.append(head);
    }
    for(const memo of memos){
      const wrap=element('div','voice-memo-entry');
      const row=element('div','voice-memo-row');
      const isPlaying=playingId===memo.id;
      const playBtn=action(isPlaying?'■':'▶',()=>togglePlay(memo),'secondary-button voice-play');
      playBtn.setAttribute('aria-label',(isPlaying?'停止 ':'播放 ')+(memo.title||'音频'));
      const meta=element('div','voice-memo-meta');
      const titleText=(memo.kind==='track'?'[伴奏] ':'')+(memo.title||'语音备忘');
      meta.append(element('strong','',titleText),element('span','small-text',formatDuration(memo.durationMs)));
      const renameBtn=action('改名',()=>renameMemo(memo),'text-button');
      const delBtn=action('删',()=>removeMemo(memo),'text-button work-delete');
      row.append(playBtn,meta,renameBtn,delBtn);
      wrap.append(row);

      if(memo.markers?.length){
        const markersRow=element('div','audio-markers-row');
        memo.markers.forEach((mk,idx)=>{
          const chip=element('span','audio-marker-chip');
          chip.append(
            action(`${mk.label} ${formatSec(mk.timeSec)}`,()=>togglePlay(memo,mk.timeSec),'text-button audio-marker-jump'),
            action('×',()=>removeMarker(memo,idx),'text-button audio-marker-del')
          );
          markersRow.append(chip);
        });
        wrap.append(markersRow);
      }

      if(isPlaying&&player){
        const controls=element('div','audio-player-strip');
        const total=Number.isFinite(player.duration)&&player.duration>0?player.duration:(memo.durationMs/1000||1);
        const scrubber=element('input','audio-scrubber');
        scrubber.type='range';scrubber.min='0';scrubber.max=String(Math.max(1,total));scrubber.step='0.1';scrubber.value=String(player.currentTime||0);
        const readout=element('span','small-text audio-time-readout',`${formatSec(player.currentTime||0)} / ${formatSec(total)}`);
        let pendingSeek=null;
        const commitSeek=()=>{
          delete scrubber.dataset.dragging;
          if(pendingSeek!==null){
            const target=pendingSeek;
            pendingSeek=null;
            seekPlayer(target);
          }
        };
        scrubber.addEventListener('pointerdown',()=>{scrubber.dataset.dragging='1';});
        scrubber.addEventListener('input',()=>{
          const val=Number(scrubber.value);
          const curTotal=Number.isFinite(player?.duration)&&player.duration>0?player.duration:total;
          readout.textContent=`${formatSec(val)} / ${formatSec(curTotal)}`;
          if(scrubber.dataset.dragging)pendingSeek=val;
          else seekPlayer(val);
        });
        scrubber.addEventListener('change',()=>{
          pendingSeek=Number(scrubber.value);
          commitSeek();
        });
        scrubber.addEventListener('pointerup',commitSeek);
        scrubber.addEventListener('pointercancel',commitSeek);
        const scrubRow=element('div','audio-scrub-row');
        scrubRow.append(scrubber,readout);

        const abRow=element('div','audio-ab-row');
        const speeds=[1,0.8,1.25];
        const speedBtn=action(`${playbackRate}x`,()=>{
          const next=speeds[(speeds.indexOf(playbackRate)+1)%speeds.length];
          playbackRate=next;
          if(player)player.playbackRate=next;
          speedBtn.textContent=`${next}x`;
        },'filter-pill');
        const setA=action(loopA!==null?`A ${formatSec(loopA)}`:'设 A',()=>{
          if(!player)return;
          loopA=player.currentTime;
          if(loopB!==null&&loopB<=loopA)loopB=null;
          renderList();
        },'filter-pill');
        setA.setAttribute('aria-pressed',loopA!==null);
        const setB=action(loopB!==null?`B ${formatSec(loopB)}`:'设 B',()=>{
          if(!player)return;
          if(loopA===null)loopA=0;
          if(player.currentTime<=loopA){host.toast('B 点需晚于 A 点。');return;}
          loopB=player.currentTime;
          player.currentTime=loopA;
          renderList();
        },'filter-pill');
        setB.setAttribute('aria-pressed',loopB!==null);
        const clearAb=action('取消循环',()=>{loopA=null;loopB=null;renderList();},'text-button');
        clearAb.hidden=loopA===null&&loopB===null;
        const markBtn=action('+ 标点',()=>{
          if(!player)return;
          openMarkerDialog(memo,player.currentTime);
        },'filter-pill');
        abRow.append(speedBtn,setA,setB,clearAb,markBtn);
        controls.append(scrubRow,abRow);
        wrap.append(controls);
      }

      listEl.append(wrap);
    }
    updateBarState();
  }

  function refresh(){
    const songId=host.getSong()?.id||null;
    if(songId!==lastSongId){
      lastSongId=songId;
      expanded=false;
      if(recording)cancelRecording();
      stopPlayback();
    }
    renderList();
  }

  addEventListener('shihetan-audio-permission',({detail})=>{
    if(detail?.granted)host.toast('已获麦克风权限，再点一下麦克风即可开始录音');
    else host.toast('未授予麦克风权限，无法录制语音备忘');
  });
  addEventListener('shihetan-pause',()=>{if(recording)cancelRecording();stopPlayback();});
  document.addEventListener('shihetan-work',refresh);
  refresh();

  return {refresh,stopPlayback,cancelRecording};
}
