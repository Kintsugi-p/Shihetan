import {AppError} from '../../src/errors.mjs';
import {pictureId} from './song-data.mjs';

export const MAX_PICTURE=512*1024;
export const MAX_BACKUP=72*1024*1024;
const base64=/^[A-Za-z0-9+/]+={0,2}$/;
const maxEncoded=Math.ceil(MAX_PICTURE/3)*4;

export function jpegBytes(value) {
  if(typeof value!=='string'||value.length>maxEncoded||!base64.test(value))throw new AppError('配图格式无效或文件过大。');
  let binary;
  try{binary=atob(value);}catch{throw new AppError('配图编码损坏。');}
  const bytes=Uint8Array.from(binary,character=>character.charCodeAt(0));
  if(bytes.length>MAX_PICTURE||bytes.length<12||bytes[0]!==255||bytes[1]!==216||
    bytes.at(-2)!==255||bytes.at(-1)!==217)throw new AppError('配图文件损坏，请重新导出备份。');
  // Cropped images are saved as JPEG. Check that an actual frame fits in the
  // editor's bounds before a backup can introduce a new image.
  let dimensions;
  for(let offset=2;offset+4<=bytes.length&&bytes[offset]===255;) {
    const marker=bytes[offset+1];
    const length=bytes[offset+2]*256+bytes[offset+3];
    if(length<2||offset+2+length>bytes.length)break;
    if([192,193,194].includes(marker)&&length>=8) {
      dimensions={height:bytes[offset+5]*256+bytes[offset+6],width:bytes[offset+7]*256+bytes[offset+8]};
      break;
    }
    if(marker===218)break;
    offset+=2+length;
  }
  if(!dimensions||dimensions.width<1||dimensions.height<1||dimensions.width>1600||dimensions.height>1600)
    throw new AppError('配图尺寸不正确。');
  return bytes;
}
export async function verifyPicture(value,expected) {
  const bytes=jpegBytes(value);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const id=Array.from(hash,byte=>byte.toString(16).padStart(2,'0')).join('');
  if(expected!==undefined&&id!==expected)throw new AppError('配图校验失败，请重新导出备份。');
  return id;
}
export function validPictureId(id) {
  if(typeof id!=='string'||!pictureId.test(id))throw new AppError('配图引用格式不正确。');
  return id;
}
export function asBase64(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('未能读取图片。'));
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
}
