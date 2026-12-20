const SHELL_CACHE='shihetan-shell-@CACHE_VERSION@';
const DATA_CACHE='shihetan-data-v1';
const CLASSICAL_CACHE='shihetan-classical-v1';
const MAX_CLASSICAL_ENTRIES=40;

const SHELL_FILES=[
  './',
  './index.html',
  './style.css',
  './tools.css',
  './lite.css',
  './app.js',
  './rhyme-worker.mjs',
  './favicon.svg',
  './cover.png',
  './manifest.json',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './lexicon/manifest.json',
  './metrical/cilin.json'
];

const CORE_OFFLINE_FILES=[
  './lexicon/zh.json',
  './metrical/ci-forms-expanded.json',
  './fonts/ChironSungHK-R.woff2',
  './fonts/MaShanZheng-Regular.woff2'
];

self.addEventListener('install',event=>{
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache=>cache.addAll(SHELL_FILES))
      .then(()=>self.skipWaiting())
  );
});

self.addEventListener('activate',event=>{
  const keep=new Set([SHELL_CACHE,DATA_CACHE,CLASSICAL_CACHE]);
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(k=>k.startsWith('shihetan-')&&!keep.has(k)).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

async function putSafe(cacheName,request,response,{maxEntries=0}={}){
  if(!response||!response.ok||response.type!=='basic')return;
  let copy;
  try{copy=response.clone();}catch{return;}
  try{
    const cache=await caches.open(cacheName);
    await cache.put(request,copy);
    if(maxEntries>0){
      const keys=await cache.keys();
      if(keys.length>maxEntries){
        const drop=keys.slice(0,keys.length-maxEntries);
        await Promise.all(drop.map(k=>cache.delete(k)));
      }
    }
  }catch{
    // Quota pressure on iOS Safari must never break live fetches.
  }
}

async function cacheFirst(request,cacheName,opts){
  const cache=await caches.open(cacheName);
  const hit=await cache.match(request);
  if(hit)return hit;
  const response=await fetch(request);
  await putSafe(cacheName,request,response,opts);
  return response;
}

self.addEventListener('fetch',event=>{
  const {request}=event;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;

  if(request.mode==='navigate'){
    event.respondWith(
      fetch(request)
        .then(res=>{
          if(res.ok)putSafe(SHELL_CACHE,'./index.html',res);
          return res;
        })
        .catch(async()=>(await caches.match('./index.html'))||(await caches.match('./')))
    );
    return;
  }

  const path=url.pathname;
  if(path.startsWith('/classical/')){
    event.respondWith(cacheFirst(request,CLASSICAL_CACHE,{maxEntries:MAX_CLASSICAL_ENTRIES}));
    return;
  }
  if(path.startsWith('/fonts/')||path.startsWith('/lexicon/')||path.startsWith('/metrical/')||path.startsWith('/licenses/')){
    if(path==='/lexicon/manifest.json'||path==='/metrical/cilin.json'){
      event.respondWith(cacheFirst(request,SHELL_CACHE));
    }else{
      event.respondWith(cacheFirst(request,DATA_CACHE));
    }
    return;
  }
  event.respondWith(cacheFirst(request,SHELL_CACHE));
});

self.addEventListener('message',event=>{
  const msg=event.data;
  if(!msg||typeof msg!=='object')return;
  const reply=payload=>{
    if(event.ports?.[0])event.ports[0].postMessage(payload);
    else event.source?.postMessage(payload);
  };
  if(msg.type==='CHECK_OFFLINE_STATUS'){
    event.waitUntil((async()=>{
      const cache=await caches.open(DATA_CACHE);
      const hits=await Promise.all(CORE_OFFLINE_FILES.map(url=>cache.match(url)));
      const cached=hits.filter(Boolean).length;
      reply({type:'OFFLINE_STATUS',cached,total:CORE_OFFLINE_FILES.length,ready:cached===CORE_OFFLINE_FILES.length});
    })());
    return;
  }
  if(msg.type==='PRECACHE_OFFLINE'){
    event.waitUntil((async()=>{
      const cache=await caches.open(DATA_CACHE);
      let done=0;
      const total=CORE_OFFLINE_FILES.length;
      try{
        for(const url of CORE_OFFLINE_FILES){
          const existing=await cache.match(url);
          if(!existing){
            const response=await fetch(url);
            if(!response.ok)throw new Error('下载失败：'+url);
            await cache.put(url,response);
          }
          done++;
          event.source?.postMessage({type:'PRECACHE_PROGRESS',done,total});
        }
        event.source?.postMessage({type:'PRECACHE_DONE',ok:true,done,total});
      }catch(error){
        event.source?.postMessage({type:'PRECACHE_DONE',ok:false,done,total,error:error?.message||'缓存空间不足或网络中断。'});
      }
    })());
  }
});
