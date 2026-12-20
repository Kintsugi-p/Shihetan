import {LITE,REMOTE_API} from './edition.js';
const localPlatform=LITE&&!REMOTE_API?import('../lite/web/platform.mjs'):null;
export async function platformApi(path,{method='GET',body,signal}={}) {
  if(localPlatform)return (await localPlatform).liteApi(path,{method,body,signal});
  const response=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json','X-Yuyun-Client':'1'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal});
  const result=await response.json();if(!response.ok){const error=new Error(result.error||'操作失败');error.status=response.status;throw error;}return result;
}
export async function saveDocument(filename,content,type='text/plain;charset=utf-8') {
  if(localPlatform)return (await localPlatform).exportDocument(filename,content,type);
  const blob=content instanceof Blob?content:new Blob([content],{type});
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1500);return true;
}
