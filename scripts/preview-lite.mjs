import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,relative} from 'node:path';
const root=fileURLToPath(new URL('../dist/lite-web/',import.meta.url));
const host=process.env.HOST||'127.0.0.1';
const port=Number(process.env.PORT||4323);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.txt':'text/plain; charset=utf-8','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf','.m4a':'audio/mp4','.webm':'audio/webm'};
const server=http.createServer(async(req,res)=>{
  try{
    if(host==='127.0.0.1'&&!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||'')){res.writeHead(403).end();return;}
    const url=new URL(req.url,'http://localhost');
    const file=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
    if(relative(root,file).startsWith('..'))throw new Error('invalid path');
    const data=await readFile(file);
    const mime=file.endsWith('manifest.json')?'application/manifest+json; charset=utf-8':(types[extname(file)]||'application/octet-stream');
    res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Service-Worker-Allowed':'/'});
    res.end(data);
  }catch{res.writeHead(404).end('Not found');}
});
server.listen(port,host,()=>console.log(`Lite preview on http://${host}:${port}`));
