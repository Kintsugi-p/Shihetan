import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {LexiconCore,parseChinese,parseEnglish,parseJapanese,enrichEnglishEntries,enrichChineseEntries} from './lexicon-core.mjs';
import {AppError} from './errors.mjs';
import {mergeExpressionEntries} from './expression-core.mjs';
export {parseChinese,parseEnglish,parseJapanese} from './lexicon-core.mjs';

export class Lexicon extends LexiconCore {
  constructor(directory,{personalEntries=()=>[],extraEntries=async()=>[]}={}) {
    super(async language=>{
      const filename={zh:'cedict.txt.gz',en:'cmudict.dict',ja:'jmdict.xml.gz'}[language];
      let bytes;try{bytes=await readFile(join(directory,filename));}catch{throw new AppError('这门语言的词典尚未就绪，请在「词典与数据」中下载。',503);}
      const raw=filename.endsWith('.gz')?gunzipSync(bytes).toString('utf8'):bytes.toString('utf8');
      const personal=personalEntries().filter(e=>e.language===language).map(e=>({...e,aliases:[],definition:e.meaning,rank:150,source:'个人词库'}));
      let entries=({zh:parseChinese,en:parseEnglish,ja:parseJapanese})[language](raw);
      if(language==='zh'){try{entries=enrichChineseEntries(entries,JSON.parse(await readFile(join(directory,'chinese-extra.json'),'utf8')));}catch(error){if(error.code!=='ENOENT')throw error;}}
      if(language==='en'){try{entries=enrichEnglishEntries(entries,JSON.parse(await readFile(join(directory,'english-extra.json'),'utf8')));}catch(error){if(error.code!=='ENOENT')throw error;}}
      return mergeExpressionEntries([...personal,...entries],await extraEntries(language));
    });
    this.directory=directory;
  }
  async status() {
    let manifest={};try{manifest=JSON.parse(await readFile(join(this.directory,'manifest.json'),'utf8'));}catch{}
    return ['zh','en','ja'].map(language=>({language,ready:!!manifest[language],...(manifest[language]||{}),entries:this.loaded.get(language)?.entries.length??null}));
  }
}
