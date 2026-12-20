import {AppError} from '../../src/errors.mjs';

export const MAX_AUDIO=20*1024*1024;
export const AUDIO_EXTENSIONS=['m4a','webm','ogg','mp3','wav'];
export const audioId=/^[a-f0-9]{64}$/;

export function audioMime(ext){
  if(ext==='m4a')return 'audio/mp4';
  if(ext==='mp3')return 'audio/mpeg';
  if(ext==='wav')return 'audio/wav';
  if(ext==='ogg')return 'audio/ogg';
  return 'audio/webm';
}

export function audioExtensionFromMime(mime=''){
  const clean=String(mime).toLowerCase().split(';')[0].trim();
  if(clean==='audio/mp4'||clean==='audio/x-m4a'||clean==='audio/aac')return 'm4a';
  if(clean==='audio/mpeg'||clean==='audio/mp3')return 'mp3';
  if(clean==='audio/wav'||clean==='audio/x-wav'||clean==='audio/wave')return 'wav';
  if(clean==='audio/ogg')return 'ogg';
  return 'webm';
}

export function audioExtensionFromName(name='',mime=''){
  const ext=String(name).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if(ext&&AUDIO_EXTENSIONS.includes(ext))return ext;
  if(ext==='aac'||ext==='mp4')return 'm4a';
  if(mime)return audioExtensionFromMime(mime);
  return 'mp3';
}

export function validAudioId(id){
  if(typeof id!=='string'||!audioId.test(id))throw new AppError('语音备忘引用无效。');
  return id;
}

export function validAudioExt(ext){
  if(!AUDIO_EXTENSIONS.includes(ext))throw new AppError('语音备忘格式不受支持。');
  return ext;
}

export function audioBytes(value){
  if(typeof value!=='string'||!value||value.length>((MAX_AUDIO+2)/3)*4)throw new AppError('语音备忘文件过大或无效。');
  let raw;
  try{raw=atob(value);}catch{throw new AppError('语音备忘数据无法读取。');}
  if(raw.length<32||raw.length>MAX_AUDIO)throw new AppError('语音备忘文件大小异常。');
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}

export async function audioDigest(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

export async function verifyAudio(encoded,expectedId,ext='m4a'){
  validAudioExt(ext);
  const bytes=audioBytes(encoded);
  const id=await audioDigest(bytes);
  if(expectedId&&id!==validAudioId(expectedId))throw new AppError('语音备忘校验失败。');
  return id;
}
