/* ===== للمعاينة الخاصة فقط =====
   build_preview.ps1 يضيف هذا الملف إلى صفحة المعاينة وحدها، ولا يدخل في نسخة الجوال.
   المجموعات تحتاج خادماً حقيقياً. هذه قاعدة بيانات وهمية على هذا الجهاز، بأسماء مكتوب عليها «تجريبي»، حتى تُرى الشاشات وتُجرَّب. */
{const KEY='athar-preview.gdemo2',clone=x=>JSON.parse(JSON.stringify(x));let store,subs=[];
 try{store=new Map(JSON.parse(localStorage.getItem(KEY)||'[]'))}catch(e){store=new Map()}
 const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify([...store]))}catch(e){}subs.slice().forEach(f=>f())};
 const snap=p=>({id:p.split('/').pop(),exists:store.has(p),data:()=>store.has(p)?clone(store.get(p)):undefined});
 const doc=p=>({path:p,id:p.split('/').pop(),collection:c=>col(p+'/'+c),get:async()=>snap(p),set:async v=>{store.set(p,clone(v));keep()},delete:async()=>{store.delete(p);keep()}});
 const col=(p,o=null,d='asc',n=1e9)=>{const run=()=>{let r=[...store.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(snap);if(o)r.sort((a,b)=>(a.data()[o]-b.data()[o])*(d==='desc'?-1:1));r=r.slice(0,n);return{docs:r,size:r.length}};
  return{doc:i=>doc(p+'/'+i),orderBy:(f,x)=>col(p,f,x,n),limit:k=>col(p,o,d,k),get:async()=>run(),onSnapshot:f=>{const g=()=>f(run());subs.push(g);setTimeout(()=>{if(subs.includes(g))g()});return()=>{subs=subs.filter(x=>x!==g)}}}};
 const batch=()=>{const w=[];return{set:(r,v)=>w.push(()=>store.set(r.path,clone(v))),delete:r=>w.push(()=>store.delete(r.path)),commit:async()=>{w.forEach(f=>f());keep()}}};
 const db={collection:c=>col(c),batch,async runTransaction(f){const b=batch(),r=await f({get:d=>d.get(),set:b.set,delete:b.delete});await b.commit();return r}};
 const me='previewuser',now=Date.now(),mon=hKey(hMon(now)),day=864e5,ids={m:'demogroupm2222222222',f:'demogroupf2222222222'};
 if(!store.size){for(const z of ['m','f']){const id=ids[z],tk='demoinvite'+z+'222222222',G='groups/'+id,g={name:'مجموعة تجريبية',emoji:z+(z==='f'?13:0),about:'أعضاء وأرقام غير حقيقية، لعرض شكل المجموعة فقط.',public:true,owner:'demomember1',created:now-9*day,token:tk};
  store.set(G,g);store.set('invites/'+tk,{gid:id,name:g.name,emoji:g.emoji,about:g.about});store.set(G+'/updates/demo1',{text:'البداية\nهذا تحديث تجريبي من المشرف.',at:now-day,by:'demomember1'});store.set(G+'/updates/demo2',{text:'ورد اليوم\n67:1-10',at:now,by:'demomember1'});
  let sec=0,kh=0;[[43,1,46],[27,1,12],[24,0,77],[18,0,61],[12,0,35],[3,0,8]].forEach(([h,k,pc],i)=>{const u='demomember'+(i+1);store.set(G+'/members/'+u,{name:(z==='f'?'عضوة تجريبية ':'عضو تجريبي ')+'١٢٣٤٥٦'[i],photo:'',role:i?'member':'owner',joined:now-(9-i)*day,token:tk,...(i>1&&i<5?{by:'demomember1'}:i===5?{by:'demomember2'}:{})});store.set(G+'/months/'+mon+'/contrib/'+u,{sec:h*3600,kh:k,pc,at:now});sec+=h*3600;kh+=k});
  store.set(G+'/members/'+me,{name:'قارئ',photo:'',role:'member',joined:now-day,token:tk,by:'demomember1'});store.set(G+'/months/'+mon,{sec,kh,at:now});
  [[id,g.name,g.emoji,sec/3600,kh],...[[4,310,6],[2,188,3],[7,96,1],[9,61,1],[1,22,0]].map(([e,h,k],i)=>['demoboard'+z+i,'مجموعة تجريبية '+'٢٣٤٥٦'[i],z+e,h,k])].forEach(([k,name,emoji,h,c])=>store.set('board/'+mon+'/rows/'+k,{name,emoji,sec:h*3600,kh:c,at:now}));
  store.set('groups/demojoin'+z+'22222222222',{...g,name:'مجموعة تجريبية ٢',emoji:z+4,token:'demojoinv'+z+'2222222222'});store.set('invites/demojoinv'+z+'2222222222',{gid:'demojoin'+z+'22222222222',name:'مجموعة تجريبية ٢',emoji:z+4,about:g.about});store.set('groups/demojoin'+z+'22222222222/members/demomember1',{name:z==='f'?'عضوة تجريبية ١':'عضو تجريبي ١',photo:'',role:'owner',joined:now,token:'demojoinv'+z+'2222222222'})}
  keep()}
 store.set('admins/'+me,{at:1});/* المعاينة خاصة بصاحب التطبيق: تظهر فيها لوحة المالك */
 /* المزامنة في صفحة Claude تستبدل S بعد الفتح، فنعيد المجموعات التجريبية إليها ونرسم الصفحة مرة */
 const mineG=()=>{const w=[...store.keys()].map(k=>/^groups\/([a-z0-9]{20})\/members\/previewuser$/.exec(k)).filter(Boolean).map(m=>m[1]);if(w.length===S.groups.length&&w.every(i=>S.groups.includes(i)))return;S.groups=w;if(Q&&location.hash==='#community')route()};mineG();setInterval(mineG,700);
 const st=document.createElement('style');st.textContent='body.gdemo::after{content:"معاينة: الأعضاء والأرقام غير حقيقية";position:fixed;z-index:31;left:50%;top:calc(env(safe-area-inset-top) + 2px);transform:translateX(-50%);padding:0 10px;border-radius:99px;background:#000a;color:#f3dfae;font:11.5px/18px sans-serif;white-space:nowrap;pointer-events:none}';document.head.append(st);
 const lab=()=>document.body.classList.toggle('gdemo',/^#(community|g-|group-|join-)/.test(location.hash));addEventListener('hashchange',lab);lab();
 wireCloud(db,{uid:me,name:S.prefs.name||'قارئ',photo:''})}

/* SKYDEMO: أزرار تجربة سماء قائمة الصلوات، بنسخة المعاينة بس */
{const v0=vPray;let ani=0,cur='now';const css=document.createElement('style');css.textContent='.skdm{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0;padding:10px 12px;border:1px dashed var(--line);border-radius:14px}.skdm small{width:100%;color:var(--mute);font-size:12px}.skdm button{min-height:34px;padding:0 11px;border:1px solid var(--line);border-radius:999px;font-size:13px;color:var(--ink)}.skdm button.on{border-color:var(--em);color:var(--em)}';document.head.append(css);
const B=[['now','الآن'],['f','فجر'],['r','شروق'],['d','ظهر'],['a','عصر'],['m','مغرب'],['n','ليل'],['all','يوم كامل بسرعة']],X=[['صافي',0,0,24],['غيوم متفرقة',2,50,18],['غائم',3,100,15],['ماطر',63,100,11],['رعد ومطر',95,100,10],['ضباب',45,100,8]];
const pick=c=>{cancelAnimationFrame(ani);const x=WR().loc&&wTimes(wNow().k),T=x?{f:x[0],r:x.rise,d:x[1],a:x[2],m:x[3],i:x[4]}:{f:300,r:380,d:725,a:930,m:1110,i:1190};{cur=c;SKYT=c==='now'||c==='all'?null:c==='n'?T.i+120:c==='r'?T.r+12:c==='m'?T.m-4:c==='d'?T.d+20:T[c]+4;if(c==='all'){let s0=0;const st=ts=>{s0=s0||ts;const p=(ts-s0)/24000;if(p>=1||!SKYE||!SKYE.isConnected){SKYT=null;cur='now';skyDraw();mark();return}SKYT=(T.f-60+p*1440)%1440;skyDraw();ani=requestAnimationFrame(st)};ani=requestAnimationFrame(st)}}skyDraw();mark()};
const mark=()=>document.querySelectorAll('.skdm button').forEach(b=>b.classList.toggle('on',b.dataset.k?b.dataset.k===cur:!!SKW&&X[b.dataset.x][1]===SKW.w));
vPray=()=>{v0();const w=document.querySelector('.wpray');if(!w)return;const d=document.createElement('div');d.className='skdm';d.innerHTML='<small>تجربة شكل السما (بنسخة المعاينة بس، مش بالتطبيق)</small>'+B.map(([k,l])=>'<button data-k="'+k+'">'+l+'</button>').join('')+'<small>تجربة الطقس (مش طقسك الحقيقي). اضغط الزر مرة ثانية ليرجع</small>'+X.map((x,i)=>'<button data-x="'+i+'">'+x[0]+'</button>').join('');d.style.cssText='background:#12130fad;color:#f6f1e4';const at=w.querySelector('.prs');w.insertBefore(d,at);d.onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.k)return pick(b.dataset.k);const x=X[b.dataset.x];SKW=SKW&&SKW.w===x[1]?null:{w:x[1],c:x[2],d:x[3]};skyDraw();mark()};mark()}}
/* v158: الحسابات غير مفعّلة في المعاينة، فزر Google هنا تمثيل فقط: يعرض دخلة 5 ثواني كما ستظهر بعد تسجيل الدخول */
addEventListener('click',ev=>{if(location.hash!=='#signin'||!ev.target.closest('.sgg'))return;ev.stopPropagation();ev.preventDefault();delete S.prefs.sex;entGo(5);sgAfter(true,false);setTimeout(()=>toast('تجربة فقط: لم يُسجَّل أي حساب'),6500)},true);
/* v258: والبريد كذلك: لا يُرسل ولا يُحفظ شيء، فقط نعرض الخطوة التي بعده */
addEventListener('submit',ev=>{if(ev.target.id!=='sgF')return;ev.stopPropagation();ev.preventDefault();delete S.prefs.sex;sgAfter(true,true);toast('تجربة فقط: لم يُسجَّل أي حساب')},true);
/* v160: التنزيل ممنوع داخل المعاينة، فهنا تمثيل يحرّك النسبة فقط */
if(IN_CLAUDE)DLGET=(ed,s,a)=>new Promise(r=>setTimeout(()=>r(EAF[ed][1]*13.5*A(s,a)[0].split(' ').length),160));

/* طقس تجريبي للمعاينة فقط: صفحة Claude تمنع الاتصال بخدمة الطقس. كل تشغيل يعطي حالة جديدة. النسخة الحقيقية تقرأ الطقس الحقيقي. */
{const of=window.fetch,W=[[0,3],[63,100],[2,50],[95,100],[3,100],[45,100]];let i=0;try{i=+localStorage.getItem('athar-preview.wxn')||0}catch(e){}
 window.fetch=function(u,o){if(!/^https:\/\/api\.open-meteo\.com\//.test(String(u)))return of.apply(this,arguments);const w=W[i++%W.length];try{localStorage.setItem('athar-preview.wxn',i)}catch(e){}
  const b=document.createElement('div');b.textContent='طقس تجريبي للمعاينة فقط';b.style.cssText='position:fixed;z-index:99;top:14px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:99px;background:#000c;color:#f3dfae;font:14px sans-serif';document.body.append(b);setTimeout(()=>b.remove(),6000);
  return Promise.resolve(new Response(JSON.stringify({current:{temperature_2m:w[0]===73?-1:14,weather_code:w[0],cloud_cover:w[1]}})))}}