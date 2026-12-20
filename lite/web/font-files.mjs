import {AppError} from '../../src/errors.mjs';

export const MAX_FONT=32*1024*1024;
const idPattern=/^[a-f0-9]{64}$/;
export function fontProfile(value) {
  const {id,name,extension}=value||{};
  if(typeof id!=='string'||!idPattern.test(id)||typeof name!=='string'||!name.trim()||name.length>100||
      !['ttf','otf'].includes(extension))throw new AppError('字体资料格式不正确。');
  return {id,name:name.trim(),extension};
}
export function fontExtension(bytes) {
  if(bytes.byteLength<28||bytes.byteLength>MAX_FONT)throw new AppError('请选择 32 MB 以内的 TTF 或 OTF 字体。');
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const signature=data.getUint32(0),tables=data.getUint16(4);
  if(!tables||12+tables*16>bytes.byteLength||signature!==0x00010000&&signature!==0x4f54544f)
    throw new AppError('未能识别这一字体文件，请选择 TTF 或 OTF。');
  for(let i=0;i<tables;i++){
    const offset=12+i*16;
    if(data.getUint32(offset+8)+data.getUint32(offset+12)>bytes.byteLength)
      throw new AppError('字体表数据不完整。');
  }
  return signature===0x4f54544f?'otf':'ttf';
}
export async function fontDigest(bytes) {
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}
export async function verifyFont(encoded,profile) {
  if(typeof encoded!=='string'||encoded.length>Math.ceil(MAX_FONT/3)*4)throw new AppError('字体文件缺失或过大。');
  let raw;
  try{raw=atob(encoded);}catch{throw new AppError('字体文件编码不完整。');}
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  if(fontExtension(bytes)!==profile.extension||await fontDigest(bytes)!==profile.id)
    throw new AppError('字体文件校验未通过。');
}
