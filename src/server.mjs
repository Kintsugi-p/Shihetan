import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, AppError } from './store.mjs';
import { Lexicon } from './lexicon.mjs';
import { createRequest, listRequests, respond } from './assistant.mjs';
import { DEFAULT_MODEL, validateModelSettings, modelStatus, generateSuggestions } from './local-model.mjs';
import { downloadDictionaries } from '../scripts/download-dictionaries.mjs';
import {analyzeLyrics} from './writing-analysis.mjs';
import {saveWritingData,saveResource} from './writing-data.mjs';
import {semanticRhymes,crossSemanticRhymes,creativeTask,applyPersonalFeedback} from './creative.mjs';
import {analyzeMixed,crossRhymes} from './cross-language.mjs';
import {ExpressionCore} from './expression-core.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
export async function createApp({dataDirectory=join(root,'data'),classicalDirectory=join(dataDirectory,'classical'),store:providedStore}={}) {
  const store=providedStore||await new Store(dataDirectory).init();
  const expressions=new ExpressionCore(async path=>JSON.parse(await readFile(join(classicalDirectory,path),'utf8')));
  const lexicon=new Lexicon(join(dataDirectory,'dictionaries'),{personalEntries:()=>store.state.resources?.words||[],extraEntries:language=>language==='zh'?expressions.rhymeEntries():[]});
  let update={running:false,messages:[],error:null};
  let activeGeneration=null;
  async function withModel(label,res,operation) {
    if(activeGeneration)throw new AppError('另一项 AI 生成正在进行，请等待完成或取消。',409);
    const controller=new AbortController();activeGeneration=label;res.once('close',()=>{if(!res.writableEnded)controller.abort();});
    try{return await operation(controller.signal);}finally{activeGeneration=null;}
  }
  const staticFiles=new Map([['/',['index.html','text/html; charset=utf-8']],['/app.js',['app.js','text/javascript; charset=utf-8']],['/style.css',['style.css','text/css; charset=utf-8']],['/favicon.svg',['favicon.svg','image/svg+xml']],['/cover.png',['cover.png','image/png']]]);
  staticFiles.set('/studio-tools.js',['studio-tools.js','text/javascript; charset=utf-8']);staticFiles.set('/cross-tools.js',['cross-tools.js','text/javascript; charset=utf-8']);staticFiles.set('/tools.css',['tools.css','text/css; charset=utf-8']);staticFiles.set('/music-utils.mjs',['../src/music-utils.mjs','text/javascript; charset=utf-8']);
  for(const file of ['edition.js','runtime.js','ai-studio.js','pattern-tools.js','expression-tools.js'])staticFiles.set('/'+file,[file,'text/javascript; charset=utf-8']);
  const server=http.createServer(async(req,res)=>{
    const json=(payload,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(payload));};
    try {
      const host=req.headers.host||'';
      if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))throw new AppError('仅允许本机访问。',403);
      if(req.headers.origin&&req.headers.origin!==`http://${host}`)throw new AppError('请求来源不匹配。',403);
      const url=new URL(req.url,`http://${host}`),p=url.pathname;
      let body={};
      if(['POST','PUT','PATCH','DELETE'].includes(req.method)) {
        if(req.headers['x-yuyun-client']!=='1')throw new AppError('请从诗鹤滩工作台提交操作。',403);
        if(!req.headers['content-type']?.startsWith('application/json'))throw new AppError('请求需要 JSON 格式。',415);
        const chunks=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>5*1024*1024)throw new AppError('请求内容过大。',413);chunks.push(chunk);}
        try{body=JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw new AppError('JSON 格式不正确。');}
      }
      if(req.method==='GET'&&p==='/api/bootstrap')return json({songs:store.state.songs.map(({versions,content,notes,writingData,...song})=>({...song,preview:content.slice(0,60)})),favorites:store.state.favorites,feedback:store.state.feedback,recovered:!!store.recovered,dictionaries:await lexicon.status(),dataDirectory,projectDirectory:root});
      if(p==='/api/expressions/status'&&req.method==='GET')return json(await expressions.status());
      if(p==='/api/expressions/search'&&req.method==='POST')return json(await expressions.search(body,lexicon));
      if(p==='/api/expressions/poems'&&req.method==='POST')return json(await expressions.searchPoems(body));
      const expressionRoute=p.match(/^\/api\/expressions\/(entry|poem)\/(\d+)$/);
      if(expressionRoute&&req.method==='GET')return json(await expressions[expressionRoute[1]==='entry'?'detail':'poem'](Number(expressionRoute[2])));
      if(req.method==='POST'&&p==='/api/songs')return json(await store.create(body),201);
      const songRoute=p.match(/^\/api\/songs\/([0-9a-f-]{36})$/);
      if(songRoute&&req.method==='GET')return json(store.song(songRoute[1]));
      if(songRoute&&req.method==='PUT')return json(await store.save(songRoute[1],body));
      const versionRoute=p.match(/^\/api\/songs\/([0-9a-f-]{36})\/versions$/);
      if(versionRoute&&req.method==='POST')return json(await store.snapshot(versionRoute[1],body.label));
      const restoreRoute=p.match(/^\/api\/songs\/([0-9a-f-]{36})\/restore$/);
      if(restoreRoute&&req.method==='POST')return json(await store.restore(restoreRoute[1],body.versionId,body.revision));
      if(p==='/api/export'&&req.method==='GET')return json(store.export());
      if(p==='/api/import'&&req.method==='POST')return json(await store.import(body));
      if(p==='/api/favorites'&&req.method==='POST')return json(await store.favorite(body));
      if(p==='/api/feedback'&&req.method==='POST')return json(await store.feedback(body));
      if(p==='/api/rhymes'&&req.method==='POST')return json(applyPersonalFeedback(await lexicon.search(body),store.state.feedback,body.personalFeedback!==false));
      if(p==='/api/compare-rhymes'&&req.method==='POST')return json(await lexicon.compare(body));
      if(p==='/api/analyze-mixed'&&req.method==='POST')return json(await analyzeMixed(lexicon,body.query,{...body}));
      if(p==='/api/rhymes/cross'&&req.method==='POST')return json(applyPersonalFeedback(await crossRhymes(lexicon,body),store.state.feedback,body.personalFeedback!==false));
      if(p==='/api/rhymes/cross-semantic'&&req.method==='POST')return json(await withModel('cross-semantic',res,async signal=>applyPersonalFeedback(await crossSemanticRhymes(lexicon,store.state.settings.localModel||DEFAULT_MODEL,body,{signal}),store.state.feedback,body.personalFeedback!==false)));
      if(p==='/api/rhymes/semantic'&&req.method==='POST')return json(await withModel('semantic',res,async signal=>applyPersonalFeedback(await semanticRhymes(lexicon,store.state.settings.localModel||DEFAULT_MODEL,body,{signal}),store.state.feedback,body.personalFeedback!==false)));
      if(p==='/api/analyze-lyrics'&&req.method==='POST')return json(await analyzeLyrics(lexicon,body));
      const writingRoute=p.match(/^\/api\/songs\/([0-9a-f-]{36})\/writing-data$/);
      if(writingRoute&&req.method==='GET'){const song=store.song(writingRoute[1]);return json({data:song.writingData||{repeatExceptions:[],lineSettings:{}},revision:song.writingRevision||0});}
      if(writingRoute&&req.method==='POST')return json(await saveWritingData(store,writingRoute[1],body));
      if(p==='/api/library'&&req.method==='GET')return json(structuredClone(store.state.resources));
      const resourceRoute=p.match(/^\/api\/library\/(words|snippets)(?:\/([0-9a-f-]{36}))?$/);
      if(resourceRoute&&req.method==='POST'&&!resourceRoute[2]){const item=await saveResource(store,resourceRoute[1],body);if(resourceRoute[1]==='words')lexicon.invalidate();return json(item,201);}
      if(resourceRoute&&req.method==='DELETE'&&resourceRoute[2]){await store.mutate(d=>{d.resources[resourceRoute[1]]=d.resources[resourceRoute[1]].filter(x=>x.id!==resourceRoute[2]);});if(resourceRoute[1]==='words')lexicon.invalidate();return json({ok:true});}
      if(p==='/api/creative'&&req.method==='POST'){
        const song=store.song(body.songId);if(song.revision!==body.revision)throw new AppError('作品已更新，请读取当前原句后重试。',409);
        return json(await withModel('creative-'+body.task,res,signal=>creativeTask(lexicon,store.state.settings.localModel||DEFAULT_MODEL,song,body,{signal})));
      }
      if(p==='/api/dictionaries'&&req.method==='GET')return json({sources:await lexicon.status(),update});
      if(p==='/api/dictionaries/update'&&req.method==='POST') {
        if(!update.running) {
          update={running:true,messages:[],error:null};
          downloadDictionaries(join(dataDirectory,'dictionaries'),message=>{update.messages.push(message);update.messages=update.messages.slice(-10);},true)
            .then(()=>{lexicon.invalidate();update.running=false;})
            .catch(error=>{lexicon.invalidate();update.running=false;update.error='更新未全部完成：'+error.message;});
        }
        return json(update,202);
      }
      if(p==='/api/assistant-requests'&&req.method==='GET')return json(await listRequests(dataDirectory));
      if(p==='/api/assistant-requests'&&req.method==='POST')return json(await createRequest(dataDirectory,store.song(body.songId),body.instruction,body.selection),201);
      if(p==='/api/local-model/settings'&&req.method==='GET')return json(store.state.settings.localModel||DEFAULT_MODEL);
      if(p==='/api/local-model/settings'&&req.method==='POST') {
        const settings=validateModelSettings(body);await store.mutate(d=>{d.settings.localModel=settings;});return json(settings);
      }
      if(p==='/api/local-model/status'&&req.method==='GET')return json({...await modelStatus(store.state.settings.localModel||DEFAULT_MODEL),activeRequestId:activeGeneration});
      if(p==='/api/local-model/generate'&&req.method==='POST') {
        if(activeGeneration)throw new AppError('另一项本地生成正在进行，请等待完成或先取消。',409);
        const request=(await listRequests(dataDirectory)).find(x=>x.id===body.requestId);
        if(!request)throw new AppError('写作请求不存在。',404);
        const controller=new AbortController();activeGeneration=request.id;
        res.once('close',()=>{if(!res.writableEnded)controller.abort();});
        try {
          const {result,provider}=await generateSuggestions(store.state.settings.localModel||DEFAULT_MODEL,request,{signal:controller.signal});
          if(controller.signal.aborted)throw new AppError('已取消生成。',499);
          const completed=await respond(dataDirectory,request.id,{...result,provider});
          return json(completed);
        }finally{activeGeneration=null;}
      }
      if(req.method==='GET'&&p.startsWith('/classical/')){
        await expressions.load();const file=p.slice('/classical/'.length);
        if(file!=='manifest.json'&&!Object.hasOwn(expressions.manifest.files,file))throw new AppError('资料文件不存在。',404);
        res.writeHead(200,{'Content-Type':file.endsWith('.json')?'application/json; charset=utf-8':file.endsWith('.pdf')?'application/pdf':'text/plain; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
        res.end(await readFile(join(classicalDirectory,file)));return;
      }
      if(req.method==='GET'&&staticFiles.has(p)) {
        const [file,mime]=staticFiles.get(p);
        res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'});
        res.end(await readFile(join(root,'public',file)));return;
      }
      throw new AppError('找不到这个页面。',404);
    }catch(error){if(!res.headersSent)json({error:error.status?error.message:'操作失败，已有作品仍保留。请重试并查看服务窗口。'},error.status||500);if(!error.status)console.error(error);}
  });
  return {server,store,lexicon,expressions};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT||4321);
  const {server}=await createApp({dataDirectory:process.env.YUYUN_DATA_DIR?resolve(process.env.YUYUN_DATA_DIR):join(root,'data')});
  server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`端口 ${port} 已占用。如果诗鹤滩已启动，请打开 http://127.0.0.1:${port}`:error.message);process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>console.log(`诗鹤滩已启动\nLocal: http://127.0.0.1:${port}\n作品保存在 ${process.env.YUYUN_DATA_DIR||join(root,'data')}\n按 Ctrl+C 关闭服务。`));
}
