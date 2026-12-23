import http from 'node:http';
import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';

const origin = readFileSync('/run/oms-preview/origin', 'utf8').trim();
if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin)) throw Error('Invalid preview origin');
const host = new URL(origin).host;
const port = 3080;
Object.assign(process.env, {
  ORIGIN: origin, PUBLIC_BASE_URL: origin, PUBLIC_APP_URL: origin,
  OMS_TEST_LISTENER: '1', PUBLIC_OMS_TEST_LISTENER: '1',
  PUBLIC_SUPABASE_URL: 'http://127.0.0.1:8000', SUPABASE_HOST: '127.0.0.1',
  ADDRESS_HEADER: 'cf-connecting-ip', BODY_SIZE_LIMIT: '32M'
});
const {handler} = await import('./build/handler.js');
function check(req) {
  if(req.headers.host !== host || !req.url.startsWith('/') || req.url.startsWith('//')) return false;
  if(!['GET','HEAD'].includes(req.method) && req.headers.origin !== origin) return false;
  if(!isIP(req.headers['cf-connecting-ip'] || '')) req.headers['cf-connecting-ip']='127.0.0.1';
  return true;
}
async function active(req) {
  if(!req.headers.cookie) return false;
  const r=await fetch('http://127.0.0.1:'+port+'/api/auth', {
    headers:{cookie:req.headers.cookie, 'cf-connecting-ip':req.headers['cf-connecting-ip'], 'x-preview-internal': 'session'},
    signal:AbortSignal.timeout(6000), redirect:'error'
  });
  return r.ok && Boolean((await r.json()).user?.id);
}
function reject(res,code) {
  if(res.headersSent) return res.destroy();
  res.writeHead(code,{'Cache-Control':'no-store','Content-Type':'application/json'});
  res.end(JSON.stringify({error:code===401?'Sign in required':'Request unavailable'}));
}
const server=http.createServer(async(req,res)=>{
  try {
    if(req.headers.host==='127.0.0.1:'+port && req.url==='/api/auth' && req.headers['x-preview-internal']==='session') req.headers.host=host;
    if(!check(req)) return reject(res,403);
    const url=new URL(req.url,origin);
    if(url.origin!==origin) return reject(res,403);
    const path=decodeURIComponent(url.pathname);
    if(/^\/(?:screenshots\/|tableConvert\.|api\/telegram\/(?:dispatch|webhook))/.test(path) || /\.map$/i.test(path)) return reject(res,404);
    // Static SvelteKit prerenders are returned before server hooks run.
    if (/^\/(?:index|orders|files|chat|inventory|launchpad|settings|calendar)?(?:\.html)?\/?$/.test(path) && !await active(req)) {
      res.writeHead(303, {location:'/login','cache-control':'private, no-store'}); res.end(); return;
    }
    if (!path.startsWith('/_app/immutable/')) res.setHeader('Cache-Control','private, no-store');
    if(path.startsWith('/_oms/')) {
      const file=/^\/_oms\/storage\/v1\/object\/sign\/exports\/exports\/[\da-f-]+\/[\w.-]+$/i.test(path) && ['GET','HEAD'].includes(req.method);
      const sync=path==='/_oms/rest/v1/rpc/process_sync_queue_batch' && req.method==='POST';
      if(!file && !sync) return reject(res,404);
      if(!await active(req)) return reject(res,401);
      const headers = file ? {} : {apikey:process.env.PUBLIC_SUPABASE_ANON_KEY,authorization:'Bearer '+process.env.PUBLIC_SUPABASE_ANON_KEY,'content-type':'application/json'};
      const upstream=http.request({hostname:'127.0.0.1',port:8000,method:req.method,
        path:path.slice(5)+(file?'?token='+encodeURIComponent(url.searchParams.get('token') || ''):''),headers,timeout:30000},r=>{
        res.writeHead(r.statusCode,{'cache-control':'private, no-store','content-type':r.headers['content-type']||'application/octet-stream',
          'x-content-type-options':'nosniff',...(file?{'content-disposition':'attachment'}:{})});
        r.on('error',()=>res.destroy()).pipe(res);
      });
      upstream.on('timeout',()=>upstream.destroy()).on('error',()=>reject(res,502));
      req.pipe(upstream);return;
    }
    await handler(req,res);
  } catch {reject(res,400);}
});
server.on('upgrade',async(req,socket,head)=>{
  socket.on('error',()=>socket.destroy());
  try {
    if(!check(req)||req.headers.origin!==origin||req.headers.upgrade?.toLowerCase()!=='websocket'||
      new URL(req.url,origin).pathname!=='/_oms/realtime/v1/websocket'||!await active(req)) return socket.destroy();
    const u=new URL(req.url,origin);
    const query=new URLSearchParams({apikey:process.env.PUBLIC_SUPABASE_ANON_KEY,vsn:u.searchParams.get('vsn')||'1.0.0'});
    const up=http.request({hostname:'127.0.0.1',port:8000,path:'/realtime/v1/websocket?'+query,headers:{
      Connection:'Upgrade', Upgrade:'websocket','Sec-WebSocket-Key':req.headers['sec-websocket-key'],'Sec-WebSocket-Version':'13'
    }});
    up.on('upgrade',(r,remote,buf)=>{
      remote.on('error',()=>socket.destroy());
      socket.on('close',()=>remote.destroy());
      remote.on('close',()=>socket.destroy());
      socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+r.headers['sec-websocket-accept']+'\r\n\r\n');
      if(buf.length)socket.write(buf);
      if(head.length)remote.write(head);
      socket.pipe(remote).pipe(socket);
    });
    up.on('response',r=>{r.resume();socket.destroy();}).on('error',()=>socket.destroy()).end();
  } catch {socket.destroy();}
});
server.listen(port,'127.0.0.1');
