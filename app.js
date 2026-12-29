/* NULL CIRCUIT | PWA boundary. The game remains an independent, unmodified HTML file. */
(()=>{
'use strict';
if(location.protocol==='file:')return;
const el=id=>document.getElementById(id), dlg=el('ncDialog'), root=document.documentElement;
const version=root.dataset.release;
const labels={content:'새로운 기능',changes:'변경 사항',balance:'밸런스',visual:'화면과 이펙트',fixes:'안정성 및 오류 수정',performance:'최적화'};
const escape=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const cmp=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]};
const valid=v=>typeof v==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
const message=e=>e.name==='AbortError'||/Failed to fetch|NetworkError|Load failed/i.test(e.message)?'네트워크 연결을 확인하세요.':e.message;
const inLobby=()=>!game&&mode==='menu'&&!!el('launch181');
const icon=p=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+p+'"/></svg>';
const syncIcon=icon('M20 10a8 8 0 0 0-14-4L4 9m0-6v6h6M4 14a8 8 0 0 0 14 4l2-3m0 6v-6h-6');
const installIcon=icon('M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4');
let route={},worker,registered,offReady=false,locked=false,checking=false,notice=null,deferred='',first=true;
const deferKey='nc-pwa/defer/'+new URL('./',location.href).pathname;
try{deferred=localStorage.getItem(deferKey)||''}catch{}
let pendingCheck=false, lastCheck=0;
function queueCheck(){
 if(root.dataset.started!=='yes')return;
 if(!inLobby()||document.hidden||dlg.open||locked||checking){pendingCheck=true;return}
 check();
}
function flushCheck(){
 if(pendingCheck && inLobby() && !checking && !locked && !document.hidden && !dlg.open)check();
}
dlg.addEventListener('close',flushCheck);
let statusText='업데이트 확인 중',tone='',logs;
// Restrict recovery to game keys, including the original import backup.
const storageKeys=/^(?:nc_(?:research24|bestCycle21|profile|profile_backup|profile_archive201|graphics201|continue_backup201|continue|continue19|settings18|fx|bgm|core181|history181|live181|map19|mode19|import_backup|record19_(?:normal|rush|fast|endless|deep)_[0-6]_[0-3])|null_(?:best|easy|hard|collapse))$/;
function snapshot(){
 const data={};
 for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);
   if(storageKeys.test(k))data[k]=localStorage.getItem(k);
 }
 return {schema:1,version,data,createdAt:Date.now()};
}
function restore(saved){
 if(!saved||saved.schema!==1||!saved.data||Object.entries(saved.data).some(([k,v])=>!storageKeys.test(k)||typeof v!=='string'))throw Error('복구 백업이 올바르지 않아요.');
 const before=snapshot();
 function apply(obj){
   const keys=Object.keys(snapshot().data);
   for(const k of keys)if(!Object.hasOwn(obj.data,k))localStorage.removeItem(k);
   for(const [k,v] of Object.entries(obj.data))if(localStorage.getItem(k)!==v){
     localStorage.setItem(k,v);
     if(localStorage.getItem(k)!==v)throw Error('저장을 확인하지 못했어요.');
   }
 }
 try{apply(saved)}catch(e){apply(before);throw e}
}
function safeRun(){
 let broken=false;
 for (const key of ['nc_continue','nc_continue_backup201','nc_continue19']){
   const raw=localStorage.getItem(key);
   if(!raw)continue;
   try{decode203(raw);return true}catch{broken=true}
 }
 if(broken)throw Error('이어하기 데이터가 손상됐어요. 데이터 관리에서 백업을 확인하세요.');
 return false;
}
function status(text,color=''){
 statusText=text;tone=color;
 if(el('ncStatus')){el('ncStatus').textContent=text;el('ncStatus').dataset.tone=color}
 if(!el('ncSplash').hidden)el('ncNet').textContent=text;
}
async function fetchFile(path,ms=8000){
 const ctrl=new AbortController(),t=setTimeout(()=>ctrl.abort(),ms);
 try{
   const r=await fetch(path,{cache:'no-store',signal:ctrl.signal,redirect:'error'});
   if(!r.ok)throw Error('파일을 열 수 없어요. ('+r.status+')');
   return await r.arrayBuffer();
 }finally{clearTimeout(t)}
}
const jsonFile=async (path,ms)=>JSON.parse(new TextDecoder().decode(await fetchFile(path,ms)));
async function register(){
 if(!navigator.serviceWorker||!isSecureContext)throw Error('앱 설치에는 HTTPS 주소가 필요해요.');
 const reg=await navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'});
 const ready=reg.active?reg:await navigator.serviceWorker.ready;
 worker=navigator.serviceWorker.controller||ready.active;
 if(!worker)throw Error('앱 설치를 준비하고 있어요. 다시 시도하세요.');
}
function rpc(type,payload={},onProgress){
 const sw=navigator.serviceWorker?.controller||worker;
 if(!sw)return Promise.reject(Error('오프라인 기능을 준비하지 못했어요.'));
 return new Promise((resolve,reject)=>{
   const {port1,port2}=new MessageChannel();
   let t;
   const clear=()=>{clearTimeout(t);port1.close()};
   const reset=()=>{clearTimeout(t);t=setTimeout(()=>{clear();reject(Error('응답이 없어요. 앱을 다시 열어 주세요.'))},type==='STAGE'?45000:12000)};
   port1.onmessage=({data})=>{
     if(data.progress){reset();onProgress?.(data);return}
     clear();if(data.ok)resolve(data.value);else reject(Error(data.error));
   };
   reset();
   try{sw.postMessage({type,from:version,...payload},[port2])}catch(e){clear();reject(e)}
 });
}
function action(id,label,primary=false){return '<button type="button" id="'+id+'" class="'+(primary?'ncPrimary':'')+'">'+label+'</button>'}
function panel(title,body,buttons='',tag='NULL CIRCUIT'){
 dlg.innerHTML='<header><img alt="" src="./icons/icon-192.png"><div><small>'+escape(tag)+'</small><h2 id="ncHeading">'+escape(title)+'</h2></div>'+
 '<svg viewBox="0 0 200 96" fill="none" stroke="#509691" aria-hidden="true"><path d="M35 0 76 41H142L202 101M200 12H151L132 31H86L55 0M200 26H162L147 41M83 96 123 56H141L181 96M200 65H184L159 40M26 96 57 65H93"/><g fill="#87ffe0"><circle cx="93" cy="65" r="3"/><circle cx="143" cy="41" r="3"/><circle cx="86" cy="31" r="3"/></g></svg></header>'+
 '<div class="ncBody">'+body+'</div>'+(buttons?'<div class="ncActs">'+buttons+'</div>':'');
 if(!dlg.open)dlg.showModal();
 dlg.scrollTop=0;
 if(el('ncClose'))el('ncClose').onclick=close;
}
function close(){if(!locked)dlg.close()}
function info(title,note,warning=false){
 panel(title,'<p class="ncNote'+(warning?' ncWarn':'')+'">'+escape(note)+'</p>',action('ncClose','확인',true));
}
dlg.addEventListener('cancel',e=>{e.preventDefault();close()});
window.addEventListener('keydown',e=>{if(dlg.open){e.stopImmediatePropagation();if(e.key==='Escape'){e.preventDefault();close()}}},true);
function notes(entry){
 return Object.entries(labels).map(([k,label])=>Array.isArray(entry[k])&&entry[k].length?
  '<h4>'+label+'</h4><ul>'+entry[k].map(x=>'<li>'+escape(x)+'</li>').join('')+'</ul>':'').join('');
}
function versions(next,right='최신 버전'){
 return '<div class="ncVersions"><span><small>현재 버전</small><b>'+version+'</b></span><i>→</i><span><small>'+right+'</small><b>'+escape(next)+'</b></span></div>';
}
async function history(){
 try{
  logs=logs||await jsonFile('./changelog.json');
  if(!inLobby()||dlg.open)return;
  const list=notice && !logs.some(e=>e.version===notice.version)?[notice.notes,...logs]:logs;
  const number=e=>e.initial?'초기 개발판':escape(e.version);
  panel('업데이트 내역',list.map((e,i)=>'<details '+(!i?'open':'')+'><summary><b>'+number(e)+'</b>'+(e.date?'<time>'+escape(e.date)+(e.version===version?' · 현재 버전':'')+'</time>':'')+'</summary>'+notes(e)+'</details>').join(''),action('ncClose','닫기',true));
 }catch(e){if(inLobby()&&!dlg.open)info('내역을 열 수 없어요',message(e),true)}
}
function offer(){
 if(!notice||document.hidden||locked||!inLobby()||dlg.open)return;
 const next=notice;
 let note='';
 try{if(safeRun())note='<p class="ncNote">이어하기 기록이 있어요. 현재 전투와 설정을 백업한 뒤 적용해요.</p>'}
 catch(e){return info('저장 확인 필요',message(e),true)}
 const ok=next.saveSchema===1&&next.runSchema===21;
 if(!ok)note='<p class="ncNote ncWarn">호환되지 않는 저장 형식이에요. 데이터 관리에서 JSON을 내보내고 호환 버전을 기다려 주세요.</p>';
 deferred=next.version;
 panel('새 버전이 있어요',versions(next.version)+'<h3>'+escape(next.notes.name)+'</h3><time>'+escape(next.notes.date)+'</time>'+notes(next.notes)+note,
   action('ncClose','나중에')+(ok?action('ncApply',installIcon+'업데이트',true):''),'NULL CIRCUIT  /  UPDATE');
 el('ncClose').onclick=()=>{
   try{localStorage.setItem(deferKey,next.version)}catch{}
   close();
 };
 if(ok)el('ncApply').onclick=()=>install(next,false);
}
function meter(text){
 panel('업데이트 중',versions(notice.version)+'<div class="ncRead" role="status"><span id="ncPhase">'+text+'</span><b id="ncPct"></b></div><div id="ncMeter" role="progressbar" aria-label="파일 다운로드"><div id="ncFill" class="indeterminate"></div></div>');
}
function progress(p){
 if(!el('ncPhase'))return;
 el('ncPhase').textContent=p.verify?'파일 무결성 확인 중':'필수 파일 다운로드 중';
 if(p.total>0&&p.done>=0&&p.done<=p.total){
   const pct=Math.floor(100*p.done/p.total);
   el('ncPct').textContent=pct+'%';el('ncFill').className='';
   el('ncFill').style.width=pct+'%';el('ncMeter').setAttribute('aria-valuenow',pct);
 }
}
async function install(meta,initial){
 if(locked||!inLobby())return;
 if(!initial){locked=true;meter('다운로드 준비 중')}
 else status('오프라인 준비 중');
 try{
  const key=await rpc('STAGE',{release:meta},initial?null:progress);
  // A lobby launch that has since entered battle must never switch the running game.
  if(!initial&&(!inLobby()||document.hidden||!dlg.open))throw Error('로비에서 다시 시도하세요.');
  if(!initial){el('ncPhase').textContent='저장 데이터 백업 중';safeRun()}
  const backup=initial?null:snapshot();
  if(!initial)el('ncPhase').textContent='백업 및 버전 적용 중';
  route=await rpc('COMMIT',{key,version:meta.version,snapshot:backup});
  if(initial){
    offReady=true;status('오프라인 준비 완료','ok');installButton();
  }else{
    el('ncPhase').textContent='새 버전을 여는 중';
    if(inLobby())location.reload();else{locked=false;close()}
  }
 }catch(e){
   locked=false;
   status(initial?'오프라인 준비 재시도 필요':'기존 버전 유지','note');
   if(!initial&&inLobby())info('업데이트 중단',message(e)+' 현재 버전에서 계속 플레이할 수 있어요.',true);
   if(initial)throw e;
 }
}
async function check(manual=false){
 if(checking||locked||!inLobby())return;
 checking=true;pendingCheck=false;lastCheck=Date.now();
 status('업데이트 확인 중');
 if(el('ncCheck'))el('ncCheck').disabled=true;
 let meta;
 try{
   if(!manual && !navigator.onLine && offReady){
     status('오프라인 · 설치 버전 사용','note');return;
   }
   meta=await jsonFile('./version.json?check='+Date.now(),6000);
   if(!valid(meta.version)||meta.format!==1||meta.notes?.version!==meta.version||!meta.notes?.name)throw Error('배포 정보를 확인할 수 없어요.');
   if(!registered)registered=register().catch(()=>{registered=null;return false});
   if(!navigator.serviceWorker?.controller)await Promise.race([registered,new Promise(resolve=>setTimeout(resolve,5000))]);
   if(worker||navigator.serviceWorker?.controller)route=await rpc('STATUS');
   offReady=route.current?.version===version;
   if(!route.current){
     if(meta.version!==version)throw Error('배포 파일이 바뀌었어요. 앱을 다시 열어 주세요.');
     if(!inLobby()){status('로비에서 오프라인 준비');return}
     await install(meta,true);
   }
   if(!offReady)throw Error('다른 창에서 버전이 바뀌었어요. 이 창을 다시 열어 주세요.');
   const newer=cmp(meta.version,version)>0;
   notice=newer?meta:null;
   if(newer){
      status('v'+meta.version+' 업데이트 가능','ok');
      if(manual||(deferred!==meta.version&&route.skip!==meta.version))offer();
   }else{
     // Older 2.1.2 routers do not implement AUDIT. Never wait on an unknown command.
     if(route.audit213 && inLobby() && !await rpc('AUDIT')){
       offReady=false;
       throw Error('오프라인 파일이 일부 누락됐어요. 연결 후 다시 확인하세요.');
     }
     status('최신 · 오프라인 가능','ok');
     if(manual&&inLobby()&&!dlg.open)panel('버전 확인',versions(meta.version,'배포 버전')+'<p>'+(cmp(version,meta.version)===0?'최신 버전을 사용 중이에요.':'설치된 버전이 더 최신이에요. 현재 버전을 유지해요.')+'</p>',action('ncClose','확인',true));
   }
 }catch(e){
   if(!meta)status(offReady?'오프라인 · 설치 버전 사용':'서버 연결 안 됨','note');
   else status(offReady?'업데이트 확인 필요':'오프라인 준비 재시도 필요','note');
   if(manual&&inLobby()&&!dlg.open)info('업데이트 확인 실패',message(e)+' 현재 버전으로 계속할 수 있어요.',true);
 }finally{
   checking=false;
   if(pendingCheck)queueMicrotask(flushCheck);
   if(el('ncCheck'))el('ncCheck').disabled=false;
   installButton();
 }
}
async function recover(){
 if(game||mode!=='settings'||locked||dlg.open)return;
 try{
  const current=await rpc('STATUS');
  const emergency=await rpc('BACKUP',{emergency:true});
  if(game||mode!=='settings'||dlg.open)return;
  const prev=current.previous;
  const msg=prev?versions(prev.version,'복구 버전')+'<p>직전 정상 버전으로 돌아갑니다. 현재 데이터는 복구 직전에 따로 보관해요.</p><label><input id="ncUseBackup" type="checkbox" checked>업데이트 직전의 전투·설정·기록도 함께 복원</label><p class="ncNote ncWarn">선택을 해제하면 현재 데이터를 유지해요. 호환 여부가 불확실하면 백업을 복원하세요.</p>':'<p>복구할 이전 버전이 없어요. 첫 업데이트가 끝나면 이곳에서 돌아갈 수 있어요.</p>';
  panel('이전 버전 복구',msg+(emergency?'<p>'+action('ncExportOld','복구 직전 JSON 내보내기')+'</p>':''),action('ncClose','닫기')+(prev?action('ncBack','복구하기',true):''));
  if(emergency)el('ncExportOld').onclick=()=>{
    const data=Object.fromEntries(Object.entries(emergency.data).filter(([k])=>allowedKey20(k)));
    const file={format:'NULL-CIRCUIT',schema:emergency.schema,gameVersion:emergency.version,data};
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}));
    a.download='NULL_CIRCUIT_'+emergency.version+'_backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
  };
  if(prev)el('ncBack').onclick=async()=>{
    if(game||mode!=='settings'||locked)return;
    locked=true;
    const use=el('ncUseBackup').checked;
    try{
      if(!use)safeRun();
      panel('버전 복구 중','<p>저장 데이터와 직전 버전을 확인하고 있어요.</p>');
      await rpc('REVERT',{restore:use,snapshot:snapshot()});
      location.reload();
    }catch(e){locked=false;info('복구 실패',message(e),true)}
  };
 }catch(e){if(!game&&mode==='settings')info('복구 불가',message(e),true)}
}
function installButton(){
 const b=el('ncInstall');if(!b)return;
 b.hidden=!!(window.ncInstalled||matchMedia('(display-mode: standalone)').matches||navigator.standalone);
 b.innerHTML=installIcon+(window.ncPrompt?'앱 설치':'설치 방법');
 b.onclick=async()=>{
   if(!inLobby()||dlg.open)return;
   if(!offReady)return info('오프라인 준비','연결된 상태에서 업데이트 확인을 눌러 준비를 완료해 주세요.');
   const p=window.ncPrompt;
   if(p){
     window.ncPrompt=null;
     try{await p.prompt();const a=await p.userChoice;if(a.outcome==='accepted')window.ncInstalled=true}catch{info('앱 설치','Chrome 메뉴에서 앱 설치를 선택해 주세요.')}
     installButton();
   }else panel('앱 설치','<h4>휴대폰 · 태블릿</h4><p>Chrome 메뉴에서 설치 및 바로가기 만들기 → 설치를 누르세요. 기기에 따라 홈 화면에 추가로 표시돼요.</p><h4>PC</h4><p>Chrome 또는 Edge 주소창의 설치 아이콘이나 브라우저 메뉴에서 앱 설치를 선택하세요.</p><p class="ncNote">이미 설치했다면 앱 목록에서 NULL CIRCUIT을 열어 주세요.</p>',action('ncClose','확인',true));
 };
}
window.addEventListener('ncinstall',installButton);
function attach(){
 if(inLobby()&&!el('ncTools')){
  const links=el('launch181').parentNode.querySelector('.links181');
  links.insertAdjacentHTML('beforeend','<button id="ncLog" class="secondary">↻ 업데이트 내역</button>');
  el('ncLog').onclick=history;
  el('shell').insertAdjacentHTML('afterbegin','<div id="ncTools" class="ncTools"><div class="ncIdentity"><img src="./icons/icon-192.png" alt=""><div><b>v'+version+'</b><span role="status" id="ncStatus"></span></div></div><button id="ncInstall"></button><button id="ncCheck">'+syncIcon+'업데이트 확인</button></div>');
  status(statusText,tone);installButton();
  el('ncCheck').disabled=checking;el('ncCheck').onclick=()=>check(true);
  if(first)el('data20').textContent='▤ 데이터 가져오기';
  if(notice&&deferred!==notice.version&&route.skip!==notice.version&&!pendingCheck)offer();
  if((pendingCheck||!offReady)&&!checking&&root.dataset.started==='yes'&&navigator.onLine)queueCheck();
 }
 if(!game&&mode==='settings'&&el('dataSettings20')&&!el('ncRecovery')){
    el('dataSettings20').insertAdjacentHTML('beforebegin','<button class="secondary" id="ncRecovery">이전 버전 복구</button>');
    el('ncRecovery').onclick=recover;
 }
}
function mount(text){
 const source=new DOMParser().parseFromString(text,'text/html');
 const original=source.title.match(/NULL CIRCUIT\s+(\d+\.\d+(?:\.\d+)?)/)?.[1];
 const scripts=source.querySelectorAll('script');
 if(!original||!source.getElementById('game')||scripts.length!==1||scripts[0].src)throw Error('게임 HTML 형식을 확인하세요.');
 const js=scripts[0].textContent;
 scripts[0].remove();
 for(const css of source.querySelectorAll('head style'))document.head.insertBefore(document.importNode(css,true),el('ncStyle'));
 const gameRoot=el('ncGame');
 gameRoot.append(...Array.from(source.body.childNodes,n=>document.importNode(n,true)));
 document.title='NULL CIRCUIT '+version;
 const script=document.createElement('script');
 // Only update the displayed release and exported version. No global replacement of gameplay numbers.
 script.textContent=js.replaceAll("gameVersion: '"+original+"'","gameVersion: '"+version+"'")
    .replaceAll(original+' · BEYOND THE LIMIT',version+' · BEYOND THE LIMIT')
    .replaceAll('게임 버전 '+original,'게임 버전 '+version)
    .replaceAll('NULL CIRCUIT / '+original,'NULL CIRCUIT / '+version)
    .replace('HTML 파일을 교체할 때 JSON을 내보내고 새 파일에서 가져오세요.','기존 HTML에서 내보낸 JSON을 여기서 가져올 수 있어요.');
 let fault='';
 const caught=e=>{fault=e.message};
 window.addEventListener('error',caught);
 document.body.append(script);
 window.removeEventListener('error',caught);
 if(fault||!el('launch181')||!el('shell')||!inLobby())throw Error(fault||'게임 로비 초기화 실패');
 if(original!==version||collectData20().gameVersion!==version)throw Error('게임 버전 연결을 확인하세요.');
 // React only when the game replaces the menu, never on its render or simulation loop.
 new MutationObserver(attach).observe(el('shell'),{childList:true});
 attach();
}
async function start(){
 const managed=navigator.serviceWorker?.controller;
 if(managed)worker=managed;
 else registered=register().catch(()=>{registered=null;return false});
 el('ncNet').textContent=navigator.onLine?'설치 버전 확인 중':'오프라인 실행';
 const [data,installed]=await Promise.all([fetchFile('./game.html',18000),managed?rpc('STATUS'):null]);
 if(!el('ncStyle').sheet)throw Error('앱 스타일 파일 오류');
 if(installed){
    route=installed;
    if(installed.current&&installed.current.version!==version)throw Error('실행 버전 불일치 · 다시 열어 주세요.');
    offReady=!!installed.current;
 }
 if(window.crypto?.subtle){
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
   if(hash!==root.dataset.game)throw Error('게임 파일이 배포 정보와 달라요. 잠시 뒤 다시 열어 주세요.');
 }
 if(route.restore){
    el('ncLoad').textContent='백업 복원 중';
    restore(await rpc('BACKUP'));
 }
 try{first=!localStorage.getItem('nc_settings18')&&!localStorage.getItem('nc_history181')&&!localStorage.getItem('nc_continue')}catch{}
 el('ncLoad').textContent='회로 연결 중';
 mount(new TextDecoder().decode(data));
 if(route.trial&&localStorage.getItem('nc_continue'))safeRun();
 if(route.trial||route.restore){
   // The menu and its version have been verified. A hidden page may not receive RAF.
   route=await rpc('ACK');
 }
 el('ncLoad').textContent='게임 준비 완료';
 root.dataset.started='yes';
 el('ncSplash').hidden=true;
 check(false);
}
window.addEventListener('online',queueCheck);
window.addEventListener('offline',()=>{
 if(offReady && !locked)status('오프라인 · 설치 버전 사용','note');
});
window.addEventListener('pageshow',e=>{if(e.persisted)queueCheck()});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden||root.dataset.started!=='yes')return;
 if(pendingCheck || (navigator.onLine && Date.now()-lastCheck>300000))queueCheck();
 else if(notice && deferred!==notice.version && route.skip!==notice.version)offer();
});
start().catch(e=>window.ncError(message(e)));
})();
