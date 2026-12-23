const {JSDOM}=require('jsdom'),fs=require('fs'),dir=require('path').join(__dirname,'..')+'/',assert=require('assert');
const html=fs.readFileSync(dir+'index.html','utf8').replace(/<link[^>]*>/g,'').replace(/<script src.*<\/script>/,''),js=fs.readFileSync(dir+'app.js','utf8');
const DAY=864e5,w=ms=>new Promise(r=>setTimeout(r,ms));
const item=(id,d,x={})=>({_id:id,title:'記事'+id,excerpt:'説明'+id,link:'https://example.com/'+id,domain:'example.com',cover:'',created:new Date(Date.now()-d*DAY).toISOString(),...x});
function boot(srv,stored){
 const d=new JSDOM(html,{url:'http://localhost/',runScripts:'outside-only',pretendToBeVisual:true}).window;
 d.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};d.matchMedia=()=>({matches:true});d.Element.prototype.setPointerCapture=()=>{};
 Object.defineProperty(d.Element.prototype,'clientHeight',{get(){return 700}});
 Object.defineProperty(d.HTMLElement.prototype,'offsetTop',{get(){return this.parentElement?[...this.parentElement.children].indexOf(this)*700:0}});
 d.fetch=async(u,o)=>{
  const p=new URL(u),k=p.pathname.replace('/rest/v1',''),b=o.body&&JSON.parse(o.body);srv.log.push([o.method,k,b]);
  if(srv.down)throw new TypeError('offline');
  const R=(s,j)=>({ok:s<400,status:s,json:async()=>j});
  if(o.headers.Authorization!=='Bearer good')return R(401,{});
  if(k==='/collections')return R(200,{items:srv.cols});
  if(k==='/collection'){const c={_id:100+srv.cols.length,title:b.title};srv.cols.push(c);return R(200,{item:c})}
  if(k==='/raindrops/-1'&&o.method==='GET'){const l=srv.items.filter(x=>x.c===undefined),n=+p.searchParams.get('page');return R(200,{items:l.slice(n*50,n*50+50)})}
  if(k==='/raindrops/-1'){assert(b.ids.length>0&&b.ids.length<=50);for(const x of srv.items)if(b.ids.includes(x._id))x.c=b.collection.$id;return R(200,{result:true})}
  const m=k.match(/^\/raindrop\/(\d+)$/);if(m){srv.items.find(x=>x._id==m[1]).c=b.collection.$id;return R(200,{result:true})}
  throw Error('unknown '+k)};
 if(stored)d.localStorage.setItem('articletto-v1',JSON.stringify(stored));
 d.eval(js);
 const q=s=>d.document.querySelector(s);
 return{d,q,ids:()=>[...d.document.querySelectorAll('article')].map(c=>+c.dataset.id),st:()=>JSON.parse(d.localStorage.getItem('articletto-v1')),key:k=>d.document.body.dispatchEvent(new d.KeyboardEvent('keydown',{key:k,bubbles:true}))}
}
const srv=(items,cols=[])=>({items,cols,log:[]}),login=async(a,t)=>{a.q('#token').value=t;a.q('#setup form').dispatchEvent(new a.d.Event('submit',{bubbles:true,cancelable:true}));await w(80)};
const auth=(x={})=>({token:'good',ids:{archive:7,fav:8},since:0,items:[],seen:{},outbox:[],...x});
const tests={
 async '接続・コレクション作成・新しい順'(){const s=srv([item(1,3),item(2,1)]),a=boot(s);assert(!a.q('#setup').hidden);
  await login(a,'bad');assert.match(a.q('#error').textContent,/正しくない/);assert(!a.q('#setup').hidden);
  await login(a,'good');assert.deepEqual(a.ids(),[2,1]);assert.deepEqual(s.cols.map(c=>c.title),['アーカイブ','お気に入り']);assert(a.q('#setup').hidden);a.d.close()},
 async '既存コレクションは再利用'(){const s=srv([],[{_id:5,title:'アーカイブ'},{_id:6,title:'お気に入り'}]),a=boot(s);await login(a,'good');assert.equal(s.cols.length,2);assert.deepEqual(a.st().ids,{archive:5,fav:6});assert.match(a.q('#rest').textContent,/未読の記事はありません/);a.d.close()},
 async '左右の操作が4秒後に送信'(){const s=srv([item(1,1),item(2,2),item(3,3)]),a=boot(s,auth());await w(80);a.key('ArrowLeft');a.key('ArrowRight');await w(100);assert.deepEqual(a.ids(),[3]);assert(!s.log.some(l=>l[0]==='PUT'));await w(4500);assert.equal(s.items[0].c,7);assert.equal(s.items[1].c,8);assert.equal(a.st().outbox.length,0);a.d.close()},
 async '元に戻すと送信されない'(){const s=srv([item(1,1),item(2,2)]),a=boot(s,auth());await w(80);a.key('ArrowLeft');a.q('#undo').click();assert.deepEqual(a.ids(),[1,2]);await w(4500);assert(!s.log.some(l=>l[0]==='PUT'));a.d.close()},
 async '初回の古い記事は確認してから'(){const s=srv([item(1,1),item(2,30)]),a=boot(s);await login(a,'good');assert(!a.q('#old').hidden);assert.equal(a.q('#count').textContent,'1');assert.equal(s.items[1].c,undefined);a.q('#sweep').click();await w(50);assert.equal(s.items[1].c,100);assert.deepEqual(a.ids(),[1]);a.d.close()},
 async '残すを選ぶと古い記事も表示'(){const s=srv([item(1,1),item(2,30)]),a=boot(s);await login(a,'good');a.q('#leave').click();assert.deepEqual(a.ids(),[1,2]);const b=boot(s,a.st());await w(80);assert.deepEqual(b.ids(),[1,2]);assert.equal(s.items[1].c,undefined);a.d.close();b.d.close()},
 async '14日超を自動アーカイブ(120件)'(){const s=srv([item(999,1),...Array.from({length:120},(_,i)=>item(i+1,20))]),a=boot(s,auth());await w(150);assert.equal(s.items.filter(x=>x.c===7).length,120);assert.deepEqual(a.ids(),[999]);a.d.close()},
 async '期限切れなしなら一括更新を送らない'(){const s=srv([item(1,13)]),a=boot(s,auth());await w(80);assert(!s.log.some(l=>l[0]==='PUT'));a.d.close()},
 async '圏外でも前回の記事と未送信操作が残る'(){const s=srv([item(1,1),item(2,2)]),a=boot(s,auth());await w(80);s.down=true;a.key('ArrowLeft');await w(4300);assert.equal(a.st().outbox.length,1);const b=boot(s,a.st());await w(80);assert.deepEqual(b.ids(),[2]);assert.match(b.q('#toast span').textContent,/通信/);s.down=false;b.d.dispatchEvent(new b.d.Event('online'));await w(80);assert.equal(s.items[0].c,7);a.d.close();b.d.close()},
 async '危険なURLとHTMLを無害化'(){const s=srv([item(1,1,{title:'<img src=x onerror=1>',link:'javascript:alert(1)',cover:'javascript:1'})]),a=boot(s,auth());await w(80);assert.equal(a.q('.read').hasAttribute('href'),false);assert.equal(a.q('h2').children.length,0);assert.equal(a.q('.art img'),null);a.d.close()},
 async '見た記事は後ろへ'(){const s=srv([item(1,1),item(2,2)]),a=boot(s,auth({seen:{1:Date.now()}}));await w(80);assert.deepEqual(a.ids(),[2,1]);a.d.close()},
 async '期限切れトークンで接続画面へ'(){const a=boot(srv([]),auth({token:'dead'}));await w(80);assert(!a.q('#setup').hidden);a.d.close()},
 async '解除は2回押しで保存情報を消す'(){const a=boot(srv([item(1,1)]),auth());await w(80);a.q('#logout').click();assert(a.st());a.q('#logout').click();await w(50);assert.equal(a.d.localStorage.getItem('articletto-v1'),null);assert(!a.q('#setup').hidden);a.d.close()}
};
(async()=>{const r=await Promise.all(Object.entries(tests).map(async([n,f])=>{try{await f();return'OK  '+n}catch(e){return'NG  '+n+'\n    '+(e.stack||e).split('\n').slice(0,6).join('\n    ')}}));console.log(r.join('\n'));process.exit(r.some(x=>x[0]==='N')?1:0)})();
