import {readdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const files=(await readdir(join(root,'test'))).filter(name=>name.endsWith('.test.mjs')).sort().map(name=>join(root,'test',name));
const child=spawn(process.execPath,['--test',...files],{cwd:root,stdio:'inherit'});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
