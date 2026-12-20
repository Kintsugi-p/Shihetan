import { mkdir, readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError, text } from './store.mjs';

function requestPath(directory,id) { if(!/^[0-9a-f-]{36}$/.test(id))throw new AppError('请求编号无效。');return join(directory,'assistant',id+'.json'); }
export async function listRequests(directory) {
  await mkdir(join(directory,'assistant'),{recursive:true});
  const files=await readdir(join(directory,'assistant'));
  const results=await Promise.all(files.filter(f=>/^[0-9a-f-]{36}\.json$/.test(f)).map(async file=>{try{return JSON.parse(await readFile(join(directory,'assistant',file),'utf8'));}catch{return null;}}));
  return results.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
export async function createRequest(directory,song,instruction,selection) {
  text(instruction,10000);if(!instruction.trim())throw new AppError('写下你希望助手做什么。');
  const id=randomUUID();const request={id,status:'pending',createdAt:new Date().toISOString(),songId:song.id,sourceRevision:song.revision,instruction,song:{title:song.title,content:song.content,notes:song.notes,language:song.language,style:song.style},selection:null,result:null};
  if(selection&&Number.isInteger(selection.start)&&Number.isInteger(selection.end)&&selection.start>=0&&selection.end<=song.content.length&&selection.end>selection.start)request.selection={start:selection.start,end:selection.end,text:song.content.slice(selection.start,selection.end)};
  await mkdir(join(directory,'assistant'),{recursive:true});
  await writeFile(requestPath(directory,id),JSON.stringify(request,null,2),'utf8');
  return request;
}
export async function respond(directory,id,result) {
  const filename=requestPath(directory,id);const request=JSON.parse(await readFile(filename,'utf8'));
  if(!Array.isArray(result.suggestions)||result.suggestions.length>30)throw new AppError('结果需要 suggestions 数组，最多 30 项。');
  const validated={summary:text(result.summary??'',10000),suggestions:result.suggestions.map(s=>({text:text(s.text,20000),explanation:text(s.explanation??'',3000)}))};
  request.result=validated;request.status='completed';request.completedAt=new Date().toISOString();
  if(result.provider)request.provider=result.provider;
  await writeFile(filename+'.tmp',JSON.stringify(request,null,2),'utf8');await rename(filename+'.tmp',filename);return request;
}
