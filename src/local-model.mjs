import { AppError, text } from './store.mjs';

export const DEFAULT_MODEL={baseUrl:'http://127.0.0.1:11434',model:'qwen3.5:4b'};
export function validateModelSettings(value) {
  const baseUrl=text(value.baseUrl||DEFAULT_MODEL.baseUrl,250).replace(/\/+$/,'');
  let url;try{url=new URL(baseUrl);}catch{throw new AppError('本地模型地址格式不正确。');}
  if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new AppError('请使用本机 Ollama 地址，例如 http://127.0.0.1:11434。');
  const model=text(value.model||DEFAULT_MODEL.model,150).trim();
  if(!model||!/^[\w./:-]+$/.test(model))throw new AppError('模型名称格式不正确。');
  return {baseUrl,model};
}
export async function modelStatus(settings=DEFAULT_MODEL,{fetchImpl=fetch}={}) {
  const config=validateModelSettings(settings);
  try {
    const response=await fetchImpl(config.baseUrl+'/api/tags',{signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw new Error();const data=await response.json();if(!Array.isArray(data.models))throw new Error();
    return {connected:true,...config,models:data.models.map(m=>({name:m.name,size:m.size})),installed:data.models.some(m=>m.name===config.model)};
  }catch{return {connected:false,...config,models:[],installed:false,message:'尚未连接 Ollama。安装并启动 Ollama 后，点击「检测连接」。'};}
}

export async function requestStructured(settings,{system,payload,schema,maxTokens=1800,temperature=0.65},{signal,fetchImpl=fetch}={}) {
  const config=validateModelSettings(settings);let response;
  try {
    response=await fetchImpl(config.baseUrl+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:config.model,messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(payload)}],format:schema,stream:false,think:false,keep_alive:'5m',options:{num_ctx:8192,num_predict:maxTokens,temperature}}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(240000)]):AbortSignal.timeout(240000)});
  }catch(error){if(signal?.aborted)throw new AppError('已取消生成，原稿已保留。',499);throw new AppError('本地模型没有响应。请在助手设置中检测 Ollama 与模型。',503);}
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw new AppError(data?.error?.includes('not found')?`尚未安装 ${config.model}，请在设置中选择已安装的模型。`:'本地模型运行失败，请检查 Ollama。',503);
  if(data?.done_reason==='length')throw new AppError('生成输出未完成，请减少候选数量或缩短输入后重试。',422);
  let result;try{result=JSON.parse(data.message.content.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));}catch{throw new AppError('模型输出格式不完整，请重试。',502);}
  if(!result||typeof result!=='object'||Array.isArray(result))throw new AppError('模型返回了无效结果。',502);
  return {result,provider:{kind:'ollama',model:config.model,generatedAt:new Date().toISOString(),inputTokens:data.prompt_eval_count??null,outputTokens:data.eval_count??null}};
}
const schema={type:'object',properties:{summary:{type:'string'},suggestions:{type:'array',minItems:1,maxItems:6,items:{type:'object',properties:{text:{type:'string'},explanation:{type:'string'}},required:['text','explanation'],additionalProperties:false}}},required:['summary','suggestions'],additionalProperties:false};
export async function generateSuggestions(settings,request,{signal,fetchImpl=fetch}={}) {
  const config=validateModelSettings(settings);const lang={zh:'中文',en:'English',ja:'日本語'}[request.song.language]||'中文';
  const full=request.song.content;const selected=request.selection?.text||'';let context=full;
  if(context.length>1600){const center=request.selection?.start??full.length;context=full.slice(Math.max(0,center-1000),Math.min(full.length,center+600));}
  const messages=[{role:'system',content:`你是细致的作词搭档。根据用户的作品和明确需求，用 ${lang} 给出 3–5 个原创候选写法。候选保持自然、具体，尊重叙事和情绪推进。解释采用中文。不要把未经词典核对的发音或押韵说成确定事实。只提出候选，不修改原稿。返回 JSON，结构为 ${JSON.stringify(schema)}。`},{role:'user',content:JSON.stringify({title:request.song.title,style:request.song.style==='rap'?'说唱':'流行歌词',context,contextTruncated:context!==full,selectedText:selected.slice(0,1000),notes:request.song.notes.slice(0,400),instruction:request.instruction.slice(0,1500)})}];
  let response;
  try {response=await fetchImpl(config.baseUrl+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:config.model,messages,format:schema,stream:false,think:false,keep_alive:'2m',options:{num_ctx:4096,num_predict:1400,temperature:0.8}}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):AbortSignal.timeout(180000)});}
  catch(error){if(signal?.aborted)throw new AppError('已取消本地生成。',499);throw new AppError('本地模型没有响应。请确认 Ollama 已启动，模型已下载，或稍后重试。',503);}
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw new AppError(data?.error?.includes('not found')?`尚未下载 ${config.model}。请先运行 ollama pull ${config.model}。`:'本地模型返回错误，请检查模型名称和 Ollama 运行状态。',503);
  if(data?.done_reason==='length')throw new AppError('模型输出达到长度限制，请缩短请求或减少候选数量后重试。',422);
  const content=data?.message?.content;
  if(typeof content!=='string')throw new AppError('模型未返回可读取的候选。',502);
  let result;try{result=JSON.parse(content.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));}catch{throw new AppError('模型输出格式不完整，请重试。原稿已保留。',502);}
  if(!Array.isArray(result.suggestions)||!result.suggestions.length||result.suggestions.length>6||typeof result.summary!=='string')throw new AppError('模型返回的候选格式不正确，请重试。',502);
  for(const suggestion of result.suggestions)if(typeof suggestion.text!=='string'||!suggestion.text.trim()||suggestion.text.length>10000||typeof suggestion.explanation!=='string')throw new AppError('模型返回了无效候选，请重试。',502);
  return {result,provider:{kind:'ollama',model:config.model,generatedAt:new Date().toISOString(),inputTokens:data.prompt_eval_count??null,outputTokens:data.eval_count??null}};
}
