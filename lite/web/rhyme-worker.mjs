import {LexiconCore,composeMultiRhymes} from '../../src/lexicon-core.mjs';
import {crossRhymes,analyzeMixed} from '../../src/cross-language.mjs';
import {analyzeLyrics} from '../../src/writing-analysis.mjs';
import {applyPersonalFeedback} from '../../src/feedback.mjs';
import {ExpressionCore,mergeExpressionEntries} from '../../src/expression-core.mjs';
import {cilinIndex,checkCi,ciRhymes} from './ci-rules.mjs';
import {findFormAsync} from './ci-store.mjs';
const expressions=new ExpressionCore(async path=>{const response=await fetch('/classical/'+path);if(!response.ok)throw new Error('表达词库未能载入，请安装完整更新。');return response.json();});
let personal=[],wordRevision=-1;
let cilinPromise;
const cilin=()=>cilinPromise||(cilinPromise=fetch('/metrical/cilin.json').then(async response=>{
  if(!response.ok)throw new Error('词林正韵未能载入。');
  return cilinIndex(await response.json());
}).catch(error=>{cilinPromise=null;throw error;}));
const engine=new LexiconCore(async language=>{
  const response=await fetch('/lexicon/'+language+'.json');if(!response.ok)throw new Error('内置词典无法载入，请刷新重试或重新安装完整 APK。');
  const raw=await response.json();
  const data=Array.isArray(raw)?raw:(await Promise.all((raw.parts||[]).map(async part=>{
    const partRes=await fetch('/lexicon/'+part);
    if(!partRes.ok)throw new Error('内置词典分片无法载入，请刷新重试。');
    return partRes.json();
  }))).flat();
  const words=personal.filter(word=>word.language===language).map(word=>({...word,aliases:[],definition:word.meaning,rank:150,source:'个人词库'}));return mergeExpressionEntries([...words,...data.map(([text,aliases,reading,definition,rank,source,note,pos,noise])=>({text,aliases,reading,definition,rank,source:source||undefined,note:note||undefined,pos:pos||undefined,noise:!!noise}))],language==='zh'?await expressions.rhymeEntries():[]);
},{lite:true,maxLanguages:3,cacheLimit:12});
// Serialize jobs so dictionary eviction and personal-word updates cannot race.
let queue=Promise.resolve();
self.onmessage=event=>{queue=queue.then(()=>run(event.data));};
async function run({id,operation,params,words,revision,feedback}) {
  try{
    if(wordRevision!==revision){personal=words||[];wordRevision=revision;engine.invalidate();}
    let result;
    if(operation==='/rhymes')result=await engine.search(params);
    else if(operation==='/rhymes/compose')result=await composeMultiRhymes(engine,params);
    else if(operation==='/compare-rhymes')result=await engine.compare(params);
    else if(operation==='/rhymes/cross')result=await crossRhymes(engine,{...params,revision});
    else if(operation==='/reading-options')result=await engine.analyze(params.language,params.query,params.reading,params.readingChoices);
    else if(operation==='/ci-rhymes')result=await ciRhymes(engine,await cilin(),params);
    else if(operation==='/check-meter'){
      const form=await findFormAsync(params.meter.form,params.meter.version);
      if(!form)throw new Error('未找到该版本的词谱。');
      result=await checkCi(form,params.meter,params.content,params.readings||[],await cilin(),engine);
    }
    else if(operation==='/analyze-mixed')result=await analyzeMixed(engine,params.query,params);
    else if(operation==='/analyze-lyrics')result=await analyzeLyrics(engine,params);
    else if(operation==='/snippets/match-rhyme'){
      const target=String(params.target||'').trim();
      const snippets=Array.isArray(params.snippets)?params.snippets:[];
      const lastLine=txt=>String(txt||'').split('\n').map(s=>s.trim()).filter(Boolean).at(-1)||'';
      const lines=[target,...snippets.map(s=>lastLine(s.text)||'？')];
      const analyzed=await analyzeLyrics(engine,{content:lines.join('\n'),language:params.language||'zh',count:1,singingCross:true,joinJapanese:true});
      const targetGroup=analyzed.lines[0]?.group;
      const matches=[];
      if(targetGroup&&targetGroup!=='?'){
        for(let i=0;i<snippets.length;i++){
          const row=analyzed.lines[i+1];
          if(!row||row.group!==targetGroup)continue;
          const peer=analyzed.lines[0]?.groupMembers?.find(m=>m.lineIndex===i+1);
          matches.push({
            id:snippets[i].id,
            group:row.tailGroup||'',
            tailText:row.end?row.text.slice(row.end.start,row.end.end):'',
            tailReading:row.tailReading||'',
            rhymeKind:row.rhymeKind||'exact',
            relation:peer?.relation||(row.tailGroup?'同辙 · '+row.tailGroup:'同韵')
          });
        }
      }
      result={matches,targetGroup:analyzed.lines[0]?.tailGroup||'',targetReading:analyzed.lines[0]?.tailReading||''};
    }
    else if(operation==='/expressions/status')result=await expressions.status();
    else if(operation==='/expressions/search')result=await expressions.search(params,engine);
    else if(operation==='/expressions/poems')result=await expressions.searchPoems(params);
    else if(/^\/expressions\/(entry|poem)\/\d+$/.test(operation)){const [,kind,id]=operation.match(/^\/expressions\/(entry|poem)\/(\d+)$/);result=await expressions[kind==='entry'?'detail':'poem'](Number(id));}
    else throw new Error('当前版本不支持这个查韵任务。');
    if(operation==='/rhymes/cross')result=applyPersonalFeedback(result,feedback,params.personalFeedback!==false);
    self.postMessage({id,result});
  }catch(error){self.postMessage({id,error:error.message,status:error.status||400});}
}
