{
const API='https://api.raindrop.io/rest/v1',KEY='articletto-v1',DAY=864e5,EXPIRE=14*DAY,INBOX=-1,UNDO_MS=4000;
const NAMES={archive:'アーカイブ',fav:'お気に入り'},SAID={archive:'アーカイブしました',fav:'お気に入りに入れました'};
const $=q=>document.querySelector(q),feed=$('#feed'),toast=$('#toast');
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
const blank=()=>({token:'',ids:null,since:null,items:[],seen:{},outbox:[]});
let st=blank(),last=null,touched=false,dwell,toastTimer,sendTimer,glide,drag=null,moved=false,sending=false,loading=false;
try{st={...st,...JSON.parse(localStorage.getItem(KEY)||'{}')}}catch{}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(st))}catch{}};

class ApiError extends Error{constructor(status){super('HTTP '+status);this.status=status}}
async function api(path,method='GET',body){
 const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+st.token,...(body&&{'Content-Type':'application/json'})},body:body&&JSON.stringify(body)});
 if(!r.ok)throw new ApiError(r.status);
 const j=await r.json();
 if(j.result===false)throw new ApiError(j.status||500);
 return j;
}

async function connect(){
 const {items}=await api('/collections'),ids={};
 for(const k in NAMES){
  const hit=items.find(c=>c.title===NAMES[k]);
  ids[k]=hit?hit._id:(await api('/collection','POST',{title:NAMES[k]})).item._id;
 }
 st.ids=ids;save();
}

async function fetchInbox(){
 const out=[];
 for(let page=0;page<20;page++){
  const {items}=await api(`/raindrops/${INBOX}?perpage=50&page=${page}&sort=-created`);
  out.push(...items.map(x=>({id:x._id,title:x.title,sum:x.excerpt||'',link:x.link,host:x.domain||'',cover:x.cover||'',at:Date.parse(x.created)})));
  if(items.length<50)break;
 }
 return out;
}

async function archiveMany(ids){
 // idsが空のまま送ると、Raindropはコレクション内の全件を対象にする
 for(let i=0;i<ids.length;i+=50)await api(`/raindrops/${INBOX}`,'PUT',{ids:ids.slice(i,i+50),collection:{$id:st.ids.archive}});
}
const expired=x=>Date.now()-Math.max(x.at,st.since||0)>EXPIRE;

async function flush(){
 clearTimeout(sendTimer);
 if(sending||!st.token||!st.ids)return;
 sending=true;
 try{
  for(let op;op=st.outbox.find(o=>Date.now()>=o.due);){
   try{await api('/raindrop/'+op.id,'PUT',{collection:{$id:st.ids[op.to]}})}
   catch(e){if(e.status!==404)throw e}
   st.outbox=st.outbox.filter(o=>o!==op);save();
  }
 }catch(e){
  if(e.status===401)return setup('トークンが使えなくなっています。貼り直してください。');
  sendTimer=setTimeout(flush,30000);return;
 }finally{sending=false}
 if(st.outbox.length)sendTimer=setTimeout(flush,Math.max(50,Math.min(...st.outbox.map(o=>o.due))-Date.now()));
}

const show=id=>{for(const p of document.querySelectorAll('.panel'))p.hidden=p.id!==id;feed.hidden=$('#nav').hidden=!!id};
function setup(error=''){show('setup');$('#error').textContent=error}
function message(title,text,retry){show('message');$('#message h1').textContent=title;$('#message p').textContent=text;$('#retry').hidden=!retry}
const reason=e=>e.status===429?'Raindropの利用回数の上限に達しました。1分ほど待ってください。':e.status?`Raindropがエラーを返しました（${e.status}）。`:'通信できませんでした。電波の状態を確認してください。';

const ago=t=>{const d=Math.floor((Date.now()-t)/DAY);return d<1?'今日':d+'日前'};
const safeLink=u=>/^https?:\/\//i.test(u)?u:'';
function card(x){
 const el=$('#card').content.firstElementChild.cloneNode(true),art=el.querySelector('.art');
 el.dataset.id=x.id;el.classList.add('c'+x.id%8);
 const host=x.host.replace(/^www\./,'');
 el.querySelector('.src').textContent=[host,ago(x.at)].filter(Boolean).join('・');
 el.querySelector('h2').textContent=x.title||x.link;
 el.querySelector('.sum').textContent=x.sum;
 const a=el.querySelector('.read');if(safeLink(x.link))a.href=x.link;
 art.firstElementChild.textContent=host[0]||'';
 if(/^https:|^data:image\//.test(x.cover)){
  const img=new Image();img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
  const letter=art.firstElementChild;
  img.onerror=()=>img.replaceWith(letter);
  img.src=x.cover;art.replaceChildren(img);
 }
 return el;
}

const seenBy=new IntersectionObserver(es=>es.forEach(e=>{
 if(!e.isIntersecting)return;
 clearTimeout(dwell);
 const id=e.target.dataset.id;
 $('#prev').disabled=!e.target.previousElementSibling;$('#next').disabled=!e.target.nextElementSibling;
 if(id)dwell=setTimeout(()=>{st.seen[id]=Date.now();save()},2000);else rest();
}),{root:feed,threshold:.6});

const waiting=()=>{const gone=new Set(st.outbox.map(o=>o.id));return st.items.filter(x=>!gone.has(x.id))};
function rest(){
 const n=feed.querySelectorAll('article').length,p=$('#rest');
 if(p)p.textContent=n?'後回しにした記事は、上に戻るか次に開いた時に読めます。':'未読の記事はありません。';
}
function draw(){
 const seen=x=>st.seen[x.id]||0;
 const list=waiting().sort((a,b)=>seen(a)-seen(b)||b.at-a.at);
 seenBy.disconnect();
 feed.replaceChildren(...list.map(card),$('#last').content.firstElementChild.cloneNode(true));
 for(const c of feed.children)seenBy.observe(c);
 feed.scrollTop=0;rest();show('');
}
function append(list){
 const have=new Set([...feed.querySelectorAll('article')].map(c=>+c.dataset.id));
 for(const x of list)if(!have.has(x.id)){const c=card(x);$('#end').before(c);seenBy.observe(c)}
 rest();
}

async function load(force){
 if(loading)return;
 loading=true;
 const cached=!force&&st.items.length>0;
 touched=false;
 if(cached)draw();else message('読み込み中','記事を取りに行っています。',false);
 try{
  if(!st.ids)await connect();
  await flush();
  let items=await fetchInbox();
  const gone=new Set(st.outbox.map(o=>o.id));
  const old=items.filter(x=>expired(x)&&!gone.has(x.id));
  st.items=items;
  if(old.length&&st.since===null){save();$('#count').textContent=old.length;return show('old')}
  if(st.since===null)st.since=0;
  if(old.length){
   await archiveMany(old.map(x=>x.id));
   const o=new Set(old);items=items.filter(x=>!o.has(x));
   for(const x of old)feed.querySelector(`[data-id="${x.id}"]`)?.remove();
  }
  const alive=new Set(items.map(x=>String(x.id)));
  st.items=items;st.seen=Object.fromEntries(Object.entries(st.seen).filter(([id])=>alive.has(id)));save();
  if(cached&&touched)append(waiting());else draw();
 }catch(e){
  if(e.status===401)setup('トークンが正しくないようです。もう一度貼り付けてください。');
  else if(cached)say(reason(e),false);
  else message('読み込めませんでした',reason(e),true);
 }finally{loading=false}
}

function say(text,undo=true){
 toast.firstElementChild.textContent=text;$('#undo').hidden=!undo;toast.hidden=false;
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast.hidden=true;last=null},UNDO_MS);
}
function tags(el,x){
 el.querySelector('.k').style.opacity=Math.min(1,Math.max(0,x/80));
 el.querySelector('.n').style.opacity=Math.min(1,Math.max(0,-x/80));
}
function settle(el,to){
 const id=+el.dataset.id;
 touched=true;el.style.pointerEvents='none';
 const fin=()=>{
  last={el,id,next:el.nextElementSibling};
  seenBy.unobserve(el);el.remove();el.style.transform='';tags(el,0);
  st.outbox.push({id,to,due:Date.now()+UNDO_MS});save();
  say(SAID[to]);rest();flush();
 };
 if(still||!el.animate)return fin();
 const end=to==='fav'?'translateX(110%) rotate(8deg)':'translateX(-110%) rotate(-8deg)';
 el.animate({transform:[el.style.transform||'none',end]},{duration:200,easing:'ease-out'}).onfinish=fin;
}
$('#undo').onclick=()=>{
 if(!last)return;
 const {el,id,next}=last;last=null;toast.hidden=true;
 if(!st.outbox.some(o=>o.id===id))return;
 st.outbox=st.outbox.filter(o=>o.id!==id);save();
 el.style.pointerEvents='';
 (next?.isConnected?next:$('#end')).before(el);
 seenBy.observe(el);feed.scrollTop=el.offsetTop;rest();
};

const page=()=>Math.round(feed.scrollTop/feed.clientHeight);
function go(n){
 cancelAnimationFrame(glide);
 const from=feed.scrollTop,to=Math.max(0,Math.min(feed.children.length-1,n))*feed.clientHeight,t0=performance.now();
 feed.style.scrollSnapType='none';
 const step=()=>{
  const k=still?1:Math.min(1,(performance.now()-t0)/240);
  feed.scrollTop=from+(to-from)*(1-(1-k)**3);
  if(k<1)glide=requestAnimationFrame(step);else feed.style.scrollSnapType='';
 };
 step();
}
feed.addEventListener('scroll',()=>{if(feed.scrollTop>9)touched=true},{passive:true});
feed.addEventListener('dragstart',e=>e.preventDefault());
feed.addEventListener('pointerdown',e=>{
 moved=false;
 const el=e.target.closest('.card');
 if(!el||!e.isPrimary||e.button!==0)return;
 touched=true;cancelAnimationFrame(glide);
 drag={el,x:e.clientX,y:e.clientY,t:e.timeStamp,dx:0,dy:0,axis:'',top:feed.scrollTop,page:page()};
});
feed.addEventListener('pointermove',e=>{
 if(!drag||!e.isPrimary)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
 if(!drag.axis){
  if(Math.hypot(dx,dy)<10)return;
  drag.axis=drag.el.matches('article')&&Math.abs(dx)>Math.abs(dy)*1.3?'x':'y';
  moved=true;feed.setPointerCapture(e.pointerId);
  if(drag.axis==='y')feed.style.scrollSnapType='none';
 }
 drag.dx=dx;drag.dy=dy;
 if(drag.axis==='y'){feed.scrollTop=drag.top-dy;return}
 drag.el.style.transform=`translateX(${dx}px) rotate(${dx/40}deg)`;tags(drag.el,dx);
});
const drop=e=>{
 if(!drag||!e.isPrimary)return;
 const {el,dx,dy,axis,t,page:n}=drag,up=e.type==='pointerup';drag=null;
 if(axis!=='x'){
  const far=Math.abs(dy)>60||(Math.abs(dy)>20&&Math.abs(dy)/(e.timeStamp-t)>.3);
  return go(up&&axis&&far?n-Math.sign(dy):n);
 }
 go(n);
 const fast=Math.abs(dx)>40&&Math.abs(dx)/(e.timeStamp-t)>.5;
 if(up&&(Math.abs(dx)>90||fast))return settle(el,dx>0?'fav':'archive');
 if(!still)el.animate({transform:[el.style.transform,'none']},{duration:180,easing:'ease-out'});
 el.style.transform='';tags(el,0);
};
feed.addEventListener('pointerup',drop);feed.addEventListener('pointercancel',drop);
feed.addEventListener('click',e=>{
 if(moved){moved=false;e.preventDefault();return}
 if(e.target.id==='reload')return load(true);
 if(e.target.id==='logout')return logout(e.target);
 const b=e.target.closest('[data-do]');
 if(b)settle(b.closest('article'),b.dataset.do);
});
async function logout(b){
 if(b.dataset.sure!=='1'){b.dataset.sure='1';b.textContent='もう一度押すと解除します';return}
 for(const o of st.outbox)o.due=0;
 await flush();
 if(st.outbox.length)return say('未送信の操作があります。通信できる時に解除してください。',false);
 st=blank();try{localStorage.removeItem(KEY)}catch{}
 setup();
}

$('#prev').onclick=()=>go(page()-1);
$('#next').onclick=()=>go(page()+1);
$('#retry').onclick=()=>load(true);
$('#sweep').onclick=async e=>{
 const b=e.currentTarget;b.disabled=true;
 try{
  const old=st.items.filter(expired);
  await archiveMany(old.map(x=>x.id));
  const o=new Set(old);st.items=st.items.filter(x=>!o.has(x));st.since=0;save();draw();
 }catch(err){message('アーカイブできませんでした',reason(err),true)}
 b.disabled=false;
};
$('#leave').onclick=()=>{st.since=Date.now();save();draw()};
$('#setup form').onsubmit=async e=>{
 e.preventDefault();
 const b=e.submitter||$('#setup button'),was=st.token;
 b.disabled=true;$('#error').textContent='';
 st.token=$('#token').value.trim();
 try{await connect();$('#token').value='';load(true)}
 catch(err){st.token=was;$('#error').textContent=err.status===401?'トークンが正しくないようです。':reason(err)}
 b.disabled=false;
};
addEventListener('keydown',e=>{
 if(feed.hidden||e.ctrlKey||e.metaKey||e.altKey)return;
 const d={ArrowDown:1,ArrowUp:-1}[e.key],to={ArrowLeft:'archive',ArrowRight:'fav'}[e.key];
 if(!d&&!to&&e.key!=='Enter')return;
 const now=[...feed.querySelectorAll('article')].find(c=>Math.abs(c.offsetTop-feed.scrollTop)<9&&c.style.pointerEvents!=='none');
 if(d){e.preventDefault();touched=true;go(page()+d)}
 else if(now&&to){e.preventDefault();settle(now,to)}
 else if(now&&!e.target.closest?.('button,a'))now.querySelector('.read').click();
});
addEventListener('online',flush);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)flush()});

if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
if(st.token)load();else setup();
}
