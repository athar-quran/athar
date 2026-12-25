/* ===== للمعاينة الخاصة فقط =====
   build_preview.ps1 يضيف هذا الملف إلى صفحة المعاينة وحدها، ولا يدخل في نسخة الجوال.
   المجموعات تحتاج خادماً حقيقياً. هذه قاعدة بيانات وهمية على هذا الجهاز، بأسماء مكتوب عليها «تجريبي»، حتى تُرى الشاشات وتُجرَّب. */
{const KEY='athar-preview.gdemo',clone=x=>JSON.parse(JSON.stringify(x));let store,subs=[];
 try{store=new Map(JSON.parse(localStorage.getItem(KEY)||'[]'))}catch(e){store=new Map()}
 const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify([...store]))}catch(e){}subs.slice().forEach(f=>f())};
 const snap=p=>({id:p.split('/').pop(),exists:store.has(p),data:()=>store.has(p)?clone(store.get(p)):undefined});
 const doc=p=>({path:p,id:p.split('/').pop(),collection:c=>col(p+'/'+c),get:async()=>snap(p),set:async v=>{store.set(p,clone(v));keep()},delete:async()=>{store.delete(p);keep()}});
 const col=(p,o=null,d='asc',n=1e9)=>{const run=()=>{let r=[...store.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(snap);if(o)r.sort((a,b)=>(a.data()[o]-b.data()[o])*(d==='desc'?-1:1));r=r.slice(0,n);return{docs:r,size:r.length}};
  return{doc:i=>doc(p+'/'+i),orderBy:(f,x)=>col(p,f,x,n),limit:k=>col(p,o,d,k),get:async()=>run(),onSnapshot:f=>{const g=()=>f(run());subs.push(g);setTimeout(()=>{if(subs.includes(g))g()});return()=>{subs=subs.filter(x=>x!==g)}}}};
 const batch=()=>{const w=[];return{set:(r,v)=>w.push(()=>store.set(r.path,clone(v))),delete:r=>w.push(()=>store.delete(r.path)),commit:async()=>{w.forEach(f=>f());keep()}}};
 const db={collection:c=>col(c),batch,async runTransaction(f){const b=batch(),r=await f({get:d=>d.get(),set:b.set,delete:b.delete});await b.commit();return r}};
 const me='previewuser',id='demogroup22222222222',tk='demoinvite2222222222',now=Date.now(),mon=hKey(hMon(now)),day=864e5;
 if(!store.size){const g={name:'مجموعة تجريبية',emoji:'🚀',about:'أعضاء وأرقام غير حقيقية، لعرض شكل المجموعة فقط.',public:true,owner:'demomember1',created:now-9*day,token:tk},G='groups/'+id;
  store.set(G,g);store.set('invites/'+tk,{gid:id,name:g.name,emoji:g.emoji,about:g.about});
  let sec=0,kh=0;[[43,1,46],[27,1,12],[24,0,77],[18,0,61],[12,0,35],[3,0,8]].forEach(([h,k,pc],i)=>{const u='demomember'+(i+1);store.set(G+'/members/'+u,{name:'عضو تجريبي '+'١٢٣٤٥٦'[i],photo:'',role:i?'member':'owner',joined:now-(9-i)*day,token:tk,...(i>1&&i<5?{by:'demomember1'}:i===5?{by:'demomember2'}:{})});store.set(G+'/months/'+mon+'/contrib/'+u,{sec:h*3600,kh:k,pc,at:now});sec+=h*3600;kh+=k});
  store.set(G+'/members/'+me,{name:'قارئ',photo:'',role:'member',joined:now-day,token:tk,by:'demomember1'});
  store.set(G+'/months/'+mon,{sec,kh,at:now});
  [[id,g.name,g.emoji,sec/3600,kh],...[['📖',310,6],['⭐',188,3],['🌸',96,1],['🏆',61,1],['🌙',22,0]].map(([e,h,k],i)=>['demoboard'+i,'مجموعة تجريبية '+'٢٣٤٥٦'[i],e,h,k])].forEach(([k,name,emoji,h,c])=>store.set('board/'+mon+'/rows/'+k,{name,emoji,sec:h*3600,kh:c,at:now}));
  if(!S.groups.includes(id))S.groups.push(id);keep()}
 const st=document.createElement('style');st.textContent='body.gdemo .hdr::before{content:"تجربة شكل المجموعات: الأعضاء والأرقام غير حقيقية"!important}';document.head.append(st);
 const lab=()=>document.body.classList.toggle('gdemo',/^#(community|g-|group-|join-)/.test(location.hash));addEventListener('hashchange',lab);lab();
 wireCloud(db,{uid:me,name:S.prefs.name||'قارئ',photo:''})}

/* SKYDEMO: أزرار تجربة سماء قائمة الصلوات، بنسخة المعاينة بس */
{const v0=vPray;let ani=0,cur='now';const css=document.createElement('style');css.textContent='.skdm{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0;padding:10px 12px;border:1px dashed var(--line);border-radius:14px}.skdm small{width:100%;color:var(--mute);font-size:12px}.skdm button{min-height:34px;padding:0 11px;border:1px solid var(--line);border-radius:999px;font-size:13px;color:var(--ink)}.skdm button.on{border-color:var(--em);color:var(--em)}';document.head.append(css);
const B=[['now','الآن'],['f','فجر'],['r','شروق'],['d','ظهر'],['a','عصر'],['m','مغرب'],['n','ليل'],['all','يوم كامل بسرعة']];
const pick=c=>{cancelAnimationFrame(ani);const T=skTimes();{cur=c;SKYT=c==='now'||c==='all'?null:c==='n'?T.i+120:c==='r'?T.r+12:c==='m'?T.m-4:c==='d'?T.d+20:T[c]+4;if(c==='all'){let s0=0;const st=ts=>{s0=s0||ts;const p=(ts-s0)/24000;if(p>=1||!SKYE||!SKYE.isConnected){SKYT=null;cur='now';skyDraw();mark();return}SKYT=(T.f-60+p*1440)%1440;skyDraw();ani=requestAnimationFrame(st)};ani=requestAnimationFrame(st)}}skyDraw();mark()};
const mark=()=>document.querySelectorAll('.skdm button').forEach(b=>b.classList.toggle('on',b.dataset.k===cur));
vPray=()=>{v0();const w=document.querySelector('.wpray');if(!w)return;const d=document.createElement('div');d.className='skdm';d.innerHTML='<small>تجربة شكل السما (بنسخة المعاينة بس، مش بالتطبيق)</small>'+B.map(([k,l])=>'<button data-k="'+k+'">'+l+'</button>').join('');const at=w.querySelector('.wnx')||w.querySelector('.prs');w.insertBefore(d,at);d.onclick=e=>{const b=e.target.closest('button');if(b)pick(b.dataset.k)};mark()}}
