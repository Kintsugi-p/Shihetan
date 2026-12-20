import { mkdir, readFile, writeFile, rename, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {WorkspaceCore,blankWorkspace,loadWorkspace} from './workspace-core.mjs';
export {text} from './workspace-core.mjs';

import { AppError } from './errors.mjs';
export { AppError } from './errors.mjs';

export class Store extends WorkspaceCore {
  constructor(directory, io={}) { super(); this.directory=directory; this.file=join(directory,'workspace.json'); this.queue=Promise.resolve(); this.io={writeFile,rename,copyFile,...io}; }
  async init() {
    await mkdir(this.directory,{recursive:true});
    try { this.state=JSON.parse(await readFile(this.file,'utf8')); }
    catch(error) {
      if (error.code !== 'ENOENT') {
        try { this.state=JSON.parse(await readFile(this.file+'.bak','utf8')); this.recovered=true; }
        catch { throw new Error('作品文件损坏且备份无法读取，请保留 data 目录进行恢复。'); }
      } else this.state=blankWorkspace();
    }
    this.state=loadWorkspace(this.state);
    return this;
  }
  async mutate(fn) {
    const operation=this.queue.then(async()=>{
      const draft=structuredClone(this.state);
      const result=await fn(draft);
      const tmp=this.file+'.'+randomUUID()+'.tmp';
      await this.io.writeFile(tmp,JSON.stringify(draft,null,2),{encoding:'utf8',flush:true});
      // Back up the last validated state, including when it was recovered from .bak.
      await this.io.writeFile(this.file+'.bak.tmp',JSON.stringify(this.state,null,2),{encoding:'utf8',flush:true});
      await this.io.rename(this.file+'.bak.tmp',this.file+'.bak');
      await this.io.rename(tmp,this.file);
      this.state=draft;
      return result;
    });
    this.queue=operation.catch(()=>{});
    return operation;
  }
}
