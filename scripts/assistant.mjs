import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { listRequests, respond } from '../src/assistant.mjs';
const dataFlag=process.argv.indexOf('--data-dir');
const directory=dataFlag>=0?resolve(process.argv[dataFlag+1]):process.env.YUYUN_DATA_DIR?resolve(process.env.YUYUN_DATA_DIR):fileURLToPath(new URL('../data/',import.meta.url));
const [command,id,resultFile]=process.argv.slice(2);
try {
  if(command==='list')console.log(JSON.stringify((await listRequests(directory)).filter(x=>x.status==='pending'),null,2));
  else if(command==='respond'&&id&&resultFile) { await respond(directory,id,JSON.parse(await readFile(resultFile,'utf8')));console.log('结果已写回工作台，刷新「与助手一起写」即可看到。'); }
  else {console.log('查看请求：node scripts/assistant.mjs list\n写回结果：node scripts/assistant.mjs respond <请求编号> <结果JSON文件>');process.exitCode=1;}
}catch(error){console.error(error.message);process.exitCode=1;}
