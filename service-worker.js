'use strict';
// Stable router. No skipWaiting, no implicit version change on install/activate.
// The only mutable routing decision is a single IndexedDB transaction per switch.
const base=self.registration.scope;
const prefix='nc-pwa/v1/'+new URL(base).pathname+'|';
const paths=['index.html','game.html','app.js','app.css','changelog.json','manifest.webmanifest',
 'icons/icon-192.png','icons/icon-512.png','icons/icon-maskable.png'];
const url=p=>new URL(p,base).href;
const fail=s=>{throw new Error(s)};
let dbPromise, route, busy=false, staging=null;
function database(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const req=indexedDB.open(prefix+'state',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('state');
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>resolve(req.result);
 }).catch(e=>{dbPromise=null;throw e});
 return dbPromise;
}
async function read(key){
 const db=await database();
 return new Promise((resolve,reject)=>{
   const req=db.transaction('state').objectStore('state').get(key);
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
 });
}
async function write(changes){
 const db=await database();
 await new Promise((resolve,reject)=>{
   const tx=db.transaction('state','readwrite');
   tx.oncomplete=resolve;
   tx.onabort=()=>reject(tx.error||Error('저장 공간을 확인해 주세요.'));
   const store=tx.objectStore('state');
   for(const [key,value] of Object.entries(changes)){
     if(value===null)store.delete(key);else store.put(value,key);
   }
 });
 if(changes.route)route=changes.route;
}
async function state(){
 if(!route)route=(await read('route'))||{current:null,previous:null};
 return route;
}
const compare=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]};
const hex=async buf=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),x=>x.toString(16).padStart(2,'0')).join('');
function validate(m){
 if(m?.format!==1||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(m.version)||m.notes?.version!==m.version||
   !Array.isArray(m.files)||m.files.length!==paths.length||!paths.every(path=>m.files.some(f=>
    f.path===path&&Number.isSafeInteger(f.bytes)&&f.bytes>0&&f.bytes<=33554432&&/^[0-9a-f]{64}$/.test(f.sha256))))fail('배포 목록이 올바르지 않아요.');
 if(m.saveSchema!==1||m.runSchema!==21)fail('저장 형식이 호환되지 않아요. 데이터 관리에서 먼저 내보내세요.');
}
const mimeFor=path=>({'html':'text/html; charset=utf-8','js':'text/javascript; charset=utf-8','css':'text/css; charset=utf-8','png':'image/png','json':'application/json','webmanifest':'application/manifest+json'})[path.split('.').pop()];
async function checked(cache,version){
 const manifest=await cache.match(url('version.json'));
 if(!manifest)fail('설치 파일 목록을 찾지 못했어요.');
 const meta=await manifest.json();validate(meta);
 if(meta.version!==version)fail('설치 버전이 일치하지 않아요.');
 for(const f of meta.files){
   const body=await cache.match(url(f.path));
   if(!body||await hex(await body.arrayBuffer())!==f.sha256)fail(f.path+' 검증 실패');
 }
}
async function stage(m,from,port){
 validate(m);
 const s=await state();
 if(s.current ? s.current.version!==from||compare(m.version,from)<=0 : m.version!==from)fail('실행 버전이 달라요. 로비를 다시 열어 주세요.');
 if(s.trial||s.restore)fail('먼저 현재 버전 실행을 완료해 주세요.');
 if(staging)await caches.delete(staging);
 const key=prefix+m.version+'-'+crypto.randomUUID();
 staging=key;
 const cache=await caches.open(key);
 const total=m.files.reduce((sum,f)=>sum+f.bytes,0);
 let done=0, reported=0;
 const progress=(verify=false)=>{
   const now=Date.now();
   if(verify||now-reported>=70){port.postMessage({progress:true,done,total,verify});reported=now}
 };
 try{
  // Two bounded downloads. Counts are decoded bytes against the build's exact sizes.
  const queue=m.files.slice(), ctrl=new AbortController();
  async function channel(){
   while(queue.length){
    const f=queue.shift();
    const timeout=setTimeout(()=>ctrl.abort(),25000);
    try{
     const res=await fetch(url(f.path)+'?nc='+m.version+'-'+f.sha256.slice(0,16),{cache:'no-store',redirect:'error',signal:ctrl.signal});
     if(!res.ok||res.status!==200)fail(f.path+' 다운로드 실패');
     const reader=res.body?.getReader();
     const data=new Uint8Array(f.bytes);
     let offset=0;
     if(reader){
      for(;;){
       const {done:stop,value}=await reader.read();if(stop)break;
       if(offset+value.length>data.length)fail(f.path+' 크기 불일치');
       data.set(value,offset);offset+=value.length;done+=value.length;progress();
      }
     }else{
       const buf=new Uint8Array(await res.arrayBuffer());data.set(buf);
       offset=buf.length;done+=offset;progress();
     }
     if(offset!==f.bytes||await hex(data)!==f.sha256)fail(f.path+' 무결성 검증 실패');
     if(f.path==='index.html'&&!new TextDecoder().decode(data).includes('data-release="'+m.version+'"'))fail('배포 화면 버전 불일치');
     if(f.path==='changelog.json'&&JSON.parse(new TextDecoder().decode(data))[0].version!==m.version)fail('업데이트 내역 불일치');
     const mime=mimeFor(f.path);
     const headers=new Headers(res.headers);
     for(const k of ['content-encoding','content-length','vary','transfer-encoding','etag','content-range','expires'])headers.delete(k);
     headers.set('content-type',mime);headers.set('cache-control','no-store');
     await cache.put(url(f.path),new Response(data,{headers}));
    }catch(e){ctrl.abort();throw e}finally{clearTimeout(timeout)}
   }
  }
  const results=await Promise.allSettled([channel(),channel()]);
  const error=results.find(r=>r.status==='rejected'&&r.reason.name!=='AbortError')||results.find(r=>r.status==='rejected');
  if(error)throw error.reason;
  progress(true);
  await cache.put(url('version.json'),new Response(JSON.stringify(m),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
  await checked(cache,m.version);
  return key;
 }catch(e){await caches.delete(key);staging=null;throw e}
}
async function alone(client){
 const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 if(!all.some(c=>c.id===client.id))fail('설치 요청이 끝났어요.');
 if(all.some(c=>c.id!==client.id&&c.url.startsWith(base)))fail('다른 NULL CIRCUIT 탭이나 앱을 닫고 다시 시도하세요.');
}
async function prune(s){
 const keep=[s.current?.key,s.previous?.key,staging];
 for(const name of await caches.keys())if(name.startsWith(prefix)&&!keep.includes(name))await caches.delete(name);
}
async function operation(d,client,port){
 const s=await state();
 if(d.type==='STATUS')return {...s,audit213:true};
 if(d.type==='AUDIT'){
   if(!s.current || d.from!==s.current.version || busy)return false;
   const cache=await caches.open(s.current.key);
   const stored=new Set((await cache.keys()).map(request=>request.url));
   for(const path of ['version.json',...paths]){
     if(stored.has(url(path)))continue;
     if(!await repair(cache,s,path))return false;
   }
   return true;
 }
 if(d.type==='BACKUP')return await read(d.emergency?'emergency':'backup');
 if(busy)fail('다른 설치 작업이 진행 중이에요.');
 busy=true;
 try{
   if(s.current&&s.current.version!==d.from)fail('다른 창에서 앱 버전이 바뀌었어요. 다시 열어 주세요.');
   if(d.type==='STAGE'){
     if(!staging)await prune(s).catch(()=>{});
     if(s.current)await alone(client);
     return await stage(d.release,d.from,port);
   }
   if(d.type==='COMMIT'){
     if(!d.key?.startsWith(prefix)||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(d.version)||
        (s.current?compare(d.version,d.from)<=0:d.version!==d.from))fail('설치 대상 오류');
     if(s.current&&(!d.snapshot||d.snapshot.version!==d.from||d.snapshot.schema!==1||!d.snapshot.data))fail('업데이트 백업을 확인하지 못했어요.');
     const cache=await caches.open(d.key);
     await checked(cache,d.version);
     if(s.current)await alone(client);
     const next={current:{version:d.version,key:d.key},previous:s.current,trial:!!s.current,restore:false};
     await write({route:next,backup:d.snapshot||null});
     staging=null;
     if(!s.current)await prune(next).catch(()=>{});
     return next;
   }
   if(d.type==='ACK'){
     if(s.trial||s.restore){
      const next={...s,trial:false,restore:false};
      await write({route:next});await prune(next).catch(()=>{});return next;
     }
     if(!staging)await prune(s).catch(()=>{});
     return s;
   }
   if(d.type==='REVERT'){
     if(!s.previous)fail('복구할 직전 버전이 없어요.');
     await checked(await caches.open(s.previous.key),s.previous.version);
     if(d.restore&&!(await read('backup'))?.data)fail('저장 백업을 찾지 못했어요.');
     await alone(client);
     const next={current:s.previous,previous:null,restore:!!d.restore,trial:false,skip:s.current.version};
     const change={route:next};
     if(d.snapshot)change.emergency=d.snapshot;
     await write(change);
     if(!d.restore)await prune(next).catch(()=>{});
     return next;
   }
   fail('알 수 없는 작업');
 }finally{busy=false}
}
self.addEventListener('message',event=>{
 const port=event.ports[0],client=event.source;
 if(!port||!client?.url?.startsWith(base))return;
 event.waitUntil(operation(event.data,client,port).then(value=>port.postMessage({ok:true,value}),e=>port.postMessage({ok:false,error:e.message||'설치 실패'})));
});
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 await self.clients.claim();
 try{const s=await state();if(!busy&&!staging)await prune(s)}catch{}
})()));
// Fill holes only from bytes pinned to the installed descriptor. No latest-file fallback.
async function repair(cache,s,path){
 const ctrl=new AbortController();
 const timeout=setTimeout(()=>ctrl.abort(),7000);
 try{
   const req=p=>fetch(url(p)+'?repair='+s.current.version,{signal:ctrl.signal,cache:'no-store',redirect:'error'});
   const local=await cache.match(url('version.json'));
   const meta=await (local||await req('version.json')).json();
   validate(meta);
   if(meta.version!==s.current.version)return;
   if(!local && path!=='version.json')return;
   if(!local){
     // Loss of the descriptor requires a complete, consistent installed release.
     for(const f of meta.files){
       const body=await cache.match(url(f.path));
       if(!body||await hex(await body.arrayBuffer())!==f.sha256)return;
     }
     const restored=new Response(JSON.stringify(meta),{headers:{'content-type':'application/json','cache-control':'no-store'}});
     await cache.put(url('version.json'),restored.clone());
     return restored;
   }
   const f=meta.files.find(item=>item.path===path);
   if(!f)return;
   const source=await req(path);
   if(source.status!==200)return;
   const data=await source.arrayBuffer();
   if(data.byteLength!==f.bytes||await hex(data)!==f.sha256)return;
   const output=new Response(data,{headers:{'content-type':mimeFor(path),'cache-control':'no-store'}});
   await cache.put(url(path),output.clone());
   return output;
 }finally{clearTimeout(timeout)}
}
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const target=new URL(event.request.url);
 if(!target.href.startsWith(base))return;
 let path=target.pathname.slice(new URL(base).pathname.length)||'index.html';
 if(path==='version.json'&&target.searchParams.has('check'))return;
 if(path!=='version.json'&&!paths.includes(path))return;
 event.respondWith((async()=>{
   const s=await state();
   if(!s.current)return fetch(event.request,{cache:'no-cache'});
   const cache=await caches.open(s.current.key);
   const cached=await cache.match(url(path));
   if(cached)return cached;
   try{
     const restored=await repair(cache,s,path);
     if(restored)return restored;
   }catch{/* Follow the normal recovery path if offline or the host has changed. */}
   // Never mix a newer server file into an installed release.
   if(path==='index.html'){
     const rescue='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#060b14;color:#80f5da;font:16px system-ui;padding:30px"><h2>NULL CIRCUIT</h2><p>시작 파일이 손상됐어요.</p><button>직전 버전 복구</button> <button onclick="location.reload()">다시 열기</button><script>document.querySelector("button").onclick=()=>{const c=new MessageChannel();c.port1.onmessage=e=>e.data.ok?location.reload():alert(e.data.error);navigator.serviceWorker.controller.postMessage({type:"REVERT",from:"'+s.current.version+'",restore:true},[c.port2])}</script></body></html>';
     return new Response(rescue,{headers:{'Content-Type':'text/html;charset=utf-8'}});
   }
   return new Response('Incomplete local release',{status:503});
 })());
});
