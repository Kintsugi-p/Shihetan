import {readFile,writeFile,mkdir,copyFile,readdir,cp} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build,transform} from 'esbuild';
import {parseHTML} from 'linkedom';
import {Lexicon} from '../src/lexicon.mjs';
import {RHYME_RULE_VERSION} from '../src/rhyme-pattern.mjs';
import {MANDARIN_RHYME_VERSION} from '../src/mandarin-rhyme.mjs';
import {ciForms} from '../lite/data/ci-forms.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
async function copyLicense(language,metadata,destination){
  let content=await readFile(join(root,'data/dictionaries',language+'-license.txt'),'utf8');
  if(/<html\b/i.test(content)){const {document}=parseHTML(content);for(const element of document.querySelectorAll('script,style,noscript'))element.remove();content=document.body.innerText;}
  const canonical=metadata.license==='CC BY-SA 4.0'?'https://creativecommons.org/licenses/by-sa/4.0/':metadata.licenseUrl;
  const header=[metadata.name,metadata.attribution,metadata.license,canonical,'原始词典：'+metadata.url,'来源说明：'+metadata.licenseUrl,'本应用将公开词典转为检索数组，保留词条读音和释义，新增排序权重。'];
  await writeFile(destination,header.join('\n')+'\n\n'+content.replace(/\n[ \t]+/g,'\n').replace(/\n{4,}/g,'\n\n\n').trim()+'\n');
  if(language==='zh'){try{const extra=await readFile(join(root,'data/dictionaries/jieba-license.txt'),'utf8');await writeFile(destination,(await readFile(destination,'utf8'))+'\njieba (MIT License)\n'+extra);}catch(error){if(error.code!=='ENOENT')throw error;}}
  if(language==='en'){for(const name of ['english-wordnet-license.txt','english-wordnet-wndb-license.txt']){try{const extra=await readFile(join(root,'data/dictionaries',name),'utf8');await writeFile(destination,(await readFile(destination,'utf8'))+'\nOpen English Wordnet 2025 / Princeton WordNet\n'+extra);}catch(error){if(error.code!=='ENOENT')throw error;}}}
}
export async function buildLiteAssets({outdir=join(root,'dist/lite-web')}={}) {
  outdir=resolve(outdir);if(!relative(root,outdir)||relative(root,outdir).startsWith('..'))throw new Error('Build output must stay in the project');
  const pkg=JSON.parse(await readFile(join(root,'lite/release.json'),'utf8'));await mkdir(outdir,{recursive:true});
  const {document}=parseHTML(await readFile(join(root,'public/index.html'),'utf8'));
  for(const id of ['assistantTab','assistantPanel','localModelDialog'])document.getElementById(id).remove();
  const paper=document.querySelector('.paper');
  const hiddenFields=document.createElement('div');
  hiddenFields.id='lite-work-fields';
  hiddenFields.hidden=true;
  hiddenFields.append(document.getElementById('songLanguage'),document.getElementById('notes'));
  hiddenFields.insertAdjacentHTML('beforeend','<button id="versions" type="button">历史版本</button><button id="exportText" type="button">导出歌词</button>');
  document.querySelector('.paper-meta').remove();
  document.querySelector('.section-tools').remove();
  document.querySelector('.notes').remove();
  document.querySelector('.editor-foot').hidden=true;
  document.querySelector('.writing-caption').remove();
  paper.append(hiddenFields);
  const oldTitle=document.getElementById('songTitle'),title=document.createElement('textarea');
  for(const {name,value} of oldTitle.attributes)title.setAttribute(name,value);
  title.rows=1;title.setAttribute('enterkeyhint','next');
  oldTitle.replaceWith(title);
  document.getElementById('lyrics').setAttribute('placeholder','写歌词');
  paper.insertAdjacentHTML('afterend','<div class="write-empty"><button class="secondary-button" id="writeNew" type="button">新建作品</button></div>');
  const oldQuery=document.getElementById('query'),query=document.createElement('textarea');
  for(const {name,value} of oldQuery.attributes)if(name!=='maxlength')query.setAttribute(name,value);
  query.rows=2;
  oldQuery.replaceWith(query);
  document.title='诗鹤滩';document.body.setAttribute('data-view','write');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content','#f2f4f5');
  document.querySelector('meta[name=viewport]').setAttribute('content','width=device-width,initial-scale=1,viewport-fit=cover');
  const csp=document.createElement('meta');csp.setAttribute('http-equiv','Content-Security-Policy');csp.content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";document.head.prepend(csp);
  document.head.insertAdjacentHTML('beforeend','<link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="诗鹤滩"><meta name="format-detection" content="telephone=no">');
  const style=document.createElement('link');style.rel='stylesheet';style.href='/lite.css';document.head.append(style);
  document.querySelector('.topbar').innerHTML='<div class="lite-brand"><svg aria-hidden="true"><use href="#i-crane"/></svg><span>诗鹤滩</span></div><div class="top-actions"><span id="saveStatus" role="status" class="save-status">正在打开</span><button id="openFavorites" class="icon-button" aria-label="收藏的韵脚"><svg><use href="#i-star"/></svg><span id="favoriteCount">0</span></button><button id="openData" class="icon-button" aria-label="词典与备份"><svg><use href="#i-sliders"/></svg></button></div>';
  document.querySelector('.sidebar').innerHTML='<div class="library-heading"><h1>作品 <small id="songCount">0</small></h1><button id="newSong" class="new-song"><svg><use href="#i-plus"/></svg>新建作品</button></div><input id="songFilter" class="song-filter" aria-label="搜索作品" placeholder="搜索作品…"><nav id="songList" class="song-list" aria-label="作品列表"></nav><p id="dictionaryStatus" class="library-note" hidden></p>';
  document.querySelector('.studio').append(document.querySelector('.sidebar'));
  const actions=document.createElement('div');actions.className='document-actions';document.querySelector('.editor-toolbar').prepend(actions);
  const tabs=document.createElement('div');tabs.className='panel-tabs';tabs.setAttribute('role','tablist');const rhymeTab=document.getElementById('rhymeTab');rhymeTab.textContent='寻韵';tabs.append(rhymeTab);document.querySelector('.tools-panel').prepend(tabs);
  // Move the shared tools into a single mobile surface; keep shared IDs and handlers.
  for(const other of [...document.querySelectorAll('.panel-tabs')].slice(1))other.remove();
  const nav=document.createElement('nav');nav.className='bottom-nav';nav.setAttribute('aria-label','工作台切换');nav.innerHTML='<button data-view-button="write" aria-pressed="true"><svg><use href="#i-book"/></svg><span>写词</span></button><button data-view-button="rhyme" aria-pressed="false"><span class="rhyme-nav-icon">∿</span><span>工具</span></button><button data-view-button="library" aria-pressed="false"><svg><use href="#i-clock"/></svg><span>作品</span></button>';document.querySelector('.app-shell').append(nav);
  document.querySelector('#dataDialog .muted').textContent='三语词典已内置。编辑、查韵和资料管理均在手机上运行，无需模型或电脑服务。';
  const info=document.createElement('p');info.className='small-text';info.textContent=`诗鹤滩 ${pkg.version} · 资料通过完整备份手动互导。`;document.querySelector('#dataDialog .dialog-body').prepend(info);
  const notice=document.createElement('dialog');notice.id='noticeDialog';notice.innerHTML='<div class="dialog-header"><h2>词典许可与署名</h2><button class="icon-button close-dialog" aria-label="关闭">×</button></div><div class="dialog-body"><pre id="noticeText"></pre></div>';document.body.append(notice);
  await writeFile(join(outdir,'index.html'),'<!doctype html>\n'+document.documentElement.outerHTML);
  for(const file of ['style.css','tools.css','favicon.svg','cover.png'])await copyFile(join(root,'public',file),join(outdir,file));
  await copyFile(join(root,'lite/web/lite.css'),join(outdir,'lite.css'));
  await copyFile(join(root,'lite/web/manifest.json'),join(outdir,'manifest.json'));
  await cp(join(root,'lite/web/icons'),join(outdir,'icons'),{recursive:true});
  const options={bundle:true,format:'esm',platform:'browser',target:'chrome110',minifySyntax:true,minifyIdentifiers:false,charset:'utf8',legalComments:'eof',define:{SHIHETAN_AI:'false',SHIHETAN_LITE:'true'},plugins:[{name:'shared-browser-paths',setup(builder){builder.onResolve({filter:/^\//},args=>({path:join(root,args.path==='/music-utils.mjs'?'src/music-utils.mjs':'public'+args.path)}));}}]};
  const output=await build({...options,entryPoints:[join(root,'lite/web/mobile.js')],outfile:join(outdir,'app.js'),metafile:true});
  // A second pass removes branches after imported edition constants are inlined.
  const pruned=await transform(await readFile(join(outdir,'app.js'),'utf8'),{format:'esm',target:'chrome110',minifySyntax:true,treeShaking:true,charset:'utf8',legalComments:'eof'});await writeFile(join(outdir,'app.js'),pruned.code);
  await build({...options,entryPoints:[join(root,'lite/web/rhyme-worker.mjs')],outfile:join(outdir,'rhyme-worker.mjs')});
  const app=await readFile(join(outdir,'app.js'),'utf8');for(const forbidden of ['/local-model/','/assistant-requests','/creative','/rhymes/semantic','/rhymes/cross-semantic'])if(app.includes(forbidden))throw new Error('AI endpoint leaked into Lite: '+forbidden);
  const shellHash=createHash('sha256').update(app).update(await readFile(join(outdir,'lite.css'))).update(await readFile(join(outdir,'index.html'))).digest('hex').slice(0,8);
  const swSource=(await readFile(join(root,'lite/web/sw.js'),'utf8')).replaceAll('@CACHE_VERSION@',`${pkg.version}-${shellHash}`);
  await writeFile(join(outdir,'sw.js'),swSource);
  await mkdir(join(outdir,'lexicon'),{recursive:true});await mkdir(join(outdir,'licenses'),{recursive:true});
  await mkdir(join(outdir,'metrical'),{recursive:true});
  await copyFile(join(root,'lite/data/cilin.json'),join(outdir,'metrical/cilin.json'));
  await copyFile(join(root,'lite/data/ci-forms-expanded.json'),join(outdir,'metrical/ci-forms-expanded.json'));
  await copyFile(join(root,'lite/data/METRICAL-NOTICE.txt'),join(outdir,'licenses/metrical.txt'));
  await mkdir(join(outdir,'fonts'),{recursive:true});
  const fontFiles=await readdir(join(root,'lite/data/fonts'));
  const woffBases=new Set(fontFiles.filter(f=>f.endsWith('.woff2')).map(f=>f.slice(0,-6)));
  for(const file of fontFiles) {
    if(file.endsWith('.woff2'))await copyFile(join(root,'lite/data/fonts',file),join(outdir,'fonts',file));
    else if(/\.(ttf|otf)$/.test(file)&&!woffBases.has(file.slice(0,-4)))await copyFile(join(root,'lite/data/fonts',file),join(outdir,'fonts',file));
    if(file.endsWith('.txt'))await copyFile(join(root,'lite/data/fonts',file),join(outdir,'licenses',file));
  }
  const MAX_LEXICON_BYTES=20*1024*1024;
  const sourceManifest=JSON.parse(await readFile(join(root,'data/dictionaries/manifest.json'),'utf8')),lexicon=new Lexicon(join(root,'data/dictionaries')),sources=[];
  for(const language of ['zh','en','ja']){
    const dictionary=await lexicon.load(language),data=dictionary.entries.map(({text,aliases,reading,definition,rank,source,note,pos,noise})=>[text,aliases,reading,definition,rank,source||'',note||'',pos||'',noise?1:0]);
    const encoded=JSON.stringify(data);
    if(Buffer.byteLength(encoded)>MAX_LEXICON_BYTES){
      const chunkCount=Math.ceil(Buffer.byteLength(encoded)/(14*1024*1024));
      const chunkSize=Math.ceil(data.length/chunkCount);
      const parts=[];
      for(let i=0;i<chunkCount;i++){
        const partName=`${language}-${i}.json`;
        await writeFile(join(outdir,'lexicon',partName),JSON.stringify(data.slice(i*chunkSize,(i+1)*chunkSize)));
        parts.push(partName);
      }
      await writeFile(join(outdir,'lexicon',language+'.json'),JSON.stringify({parts}));
    }else{
      await writeFile(join(outdir,'lexicon',language+'.json'),encoded);
    }
    await copyLicense(language,sourceManifest[language],join(outdir,'licenses',language+'.txt'));
    sources.push({...sourceManifest[language],language,ready:true,entries:data.length,transformation:'公开词典转为可检索数组；读音和释义保留，新增本项目排序权重；相同共享许可适用'});
    lexicon.invalidate();console.log(language+': '+data.length+' entries');
  }
  await writeFile(join(outdir,'lexicon/manifest.json'),JSON.stringify({sources},null,2));
  await writeFile(join(outdir,'_headers'),[
    '/',
    '  Cache-Control: no-cache',
    '/index.html',
    '  Cache-Control: no-cache',
    '/sw.js',
    '  Cache-Control: no-cache',
    '  Service-Worker-Allowed: /',
    '/manifest.json',
    '  Content-Type: application/manifest+json; charset=utf-8',
    '  Cache-Control: public, max-age=3600',
    '/fonts/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '/classical/*',
    '  Cache-Control: public, max-age=604800',
    '/lexicon/*',
    '  Cache-Control: public, max-age=86400',
    '/metrical/*',
    '  Cache-Control: public, max-age=86400',
    ''
  ].join('\n'));
  const expressionManifest=JSON.parse(await readFile(join(root,'data/classical/manifest.json'),'utf8'));
  const classicalOut=join(outdir,'classical');
  await cp(join(root,'data/classical'),classicalOut,{recursive:true});
  const indexDir=join(classicalOut,'poem-index');
  for(const name of await readdir(indexDir)){
    if(!name.endsWith('.json'))continue;
    const raw=JSON.parse(await readFile(join(indexDir,name),'utf8')),slim={};
    for(const [k,v] of Object.entries(raw))if([...k].length===1)slim[k]=v;
    await writeFile(join(indexDir,name),JSON.stringify(slim));
  }
  const poemsDir=join(classicalOut,'poems');
  for(const name of await readdir(poemsDir)){
    if(!name.endsWith('.json'))continue;
    const items=JSON.parse(await readFile(join(poemsDir,name),'utf8'));
    const slim=items.map(({id,collection,title,author,paragraphs,section,chapter})=>{
      const entry={id,collection,title,author,paragraphs};
      if(section)entry.section=section;
      if(chapter)entry.chapter=chapter;
      return entry;
    });
    await writeFile(join(poemsDir,name),JSON.stringify(slim));
  }
  const {downloads:_downloads,files:_files,...liteExprManifest}=expressionManifest;
  await writeFile(join(classicalOut,'manifest.json'),JSON.stringify({...liteExprManifest,poemIndexMode:'unigram'}));
  const files={};for(const file of await readdir(outdir,{recursive:true})){if(file==='build-manifest.json')continue;try{const bytes=await readFile(join(outdir,file));files[file.replaceAll('\\','/')]=createHash('sha256').update(bytes).digest('hex');}catch(error){if(error.code!=='EISDIR')throw error;}}
  const manifest={version:pkg.version,edition:'lite',builtAt:new Date().toISOString(),ai:false,cloudSync:false,dataSchema:1,expressionVersion:expressionManifest.version,expressionCounts:expressionManifest.counts,rhymeRuleVersion:RHYME_RULE_VERSION,mandarinRhymeVersion:MANDARIN_RHYME_VERSION,ciForms:ciForms.map(({id,name,author,length})=>({id,name,author,length})),files,sharedInputs:Object.keys(output.metafile.inputs).filter(file=>file.startsWith('src/')||file.startsWith('public/'))};await writeFile(join(outdir,'build-manifest.json'),JSON.stringify(manifest,null,2));
  console.log('Lite assets: '+outdir);return {outdir,manifest};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildLiteAssets();
