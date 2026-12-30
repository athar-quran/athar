/* ===== محرك المزامنة =====
   مستقل عن الواجهة حتى يُختبر وحده (tests/). كل سجل وثيقة في users/{uid}/{مجموعة}/{معرّف}:
   {d: البيانات، del: محذوف؟، at: وقت التعديل على الجهاز، c: وقت الإنشاء، u: وقت الخادم}
   base = آخر نسخة اتفق عليها الجهاز والخادم. بها نعرف من غيّر ماذا، فلا يمسح جهاز عمل الآخر. */
const COLLS=['sessions','goals','bookmarks','progress','mistakes','badges','memlog','worship','settings'];
/* حقول هي مجموعات بلا ترتيب: الإضافة من جهازين تُجمع، والحذف من أحدهما يُحترم */
const SETS={progress:['r','l','mem'],settings:['ids'],worship:['x']};
/* Firestore لا يقبل مصفوفة داخل مصفوفة */
const fsEnc=v=>Array.isArray(v)?v.map(x=>Array.isArray(x)?{_:fsEnc(x)}:fsEnc(x)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,fsEnc(x)])):v;
const fsDec=v=>Array.isArray(v)?v.map(x=>x&&typeof x==='object'&&!Array.isArray(x)&&Array.isArray(x._)?fsDec(x._):fsDec(x)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fsDec(x)])):v;
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v===undefined?null:v);
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
/* دمج ثلاثي. ln = تعديل هذا الجهاز أحدث. عند تغيير الحقل نفسه في الجهازين يبقى الأحدث */
function merge3(b,l,r,ln,sets){const cb=canon(b),cl=canon(l),cr=canon(r);if(cl===cr)return l;if(b!==undefined&&cb===cl)return r;if(b!==undefined&&cb===cr)return l;
 if(isObj(l)&&isObj(r)){const o={},B=isObj(b)?b:{};for(const k of new Set([...Object.keys(l),...Object.keys(r)])){if(sets&&sets.includes(k)){const L=l[k]||[],R=r[k]||[],P=B[k]||[],gone=new Set(P.filter(x=>!L.includes(x)||!R.includes(x)));o[k]=[...new Set([...R,...L])].filter(x=>!gone.has(x));o[k].sort((x,y)=>typeof x==='number'?x-y:x<y?-1:x>y?1:0);continue}
  const il=k in l,ir=k in r,ib=k in B;if(il&&ir)o[k]=merge3(ib?B[k]:undefined,l[k],r[k],ln);else if(il){if(!ib||canon(B[k])!==canon(l[k]))o[k]=l[k]}else if(!ib||canon(B[k])!==canon(r[k]))o[k]=r[k]}return o}
 return ln?l:r}
/* الحالة ← سجلات. لا نرفع: إحداثيات الموقع، موافقة الطقس، قائمة التنزيلات، وعداد أذكار اليوم */
/* rd (آيات الجلسة المقروءة فعلاً) وkh (سجل الختمات) يبقيان على الجهاز: قواعد الخادم المنشورة لا تعرفهما بعد وترفض السجل كله. عند نشر firebase/firestore.rules الجديدة تُفرَّغ LONLY */
const LONLY={sessions:'rd',goals:'kh'},bare=(c,x)=>{const{[LONLY[c]]:_,...y}=x;return y};
function toRecords(S){const R=new Map(),put=(c,id,d)=>R.set(c+'/'+id,d);
 for(const x of S.sessions)if(/^[a-z0-9]{1,16}$/i.test(x.id))put('sessions',x.id,bare('sessions',x));
 for(const g of S.goals)put('goals',g.id,bare('goals',g));
 for(const k of S.marks){const[s,a]=k.split(':').map(Number);put('bookmarks',s+'-'+a,{s,a})}
 const P={},at=s=>P[s]||(P[s]={r:[],l:[],mem:[],rev:0});for(const w of ['r','l'])for(const s in S.prog[w])at(s)[w]=S.prog[w][s];for(const s in S.mem)at(s).mem=S.mem[s];for(const s in S.review)at(s).rev=S.review[s];for(const s in P)put('progress',s,P[s]);
 for(const s in S.errs)put('mistakes',s,{m:S.errs[s]});
 for(const k in S.bdg||{})put('badges',k,{t:S.bdg[k]});
 for(const x of S.memLog)put('memlog',x.ts+'-'+x.s,x);
 for(const k in S.wr.d)put('worship',k,S.wr.d[k]);
 const{d,loc,ct,wx,...wr}=S.wr;put('settings','app',S.prefs);put('settings','reading',{last:S.last,recent:S.recent});put('settings','plan',S.plan);put('settings','worship',wr);put('settings','groups',{ids:S.groups});put('settings','azkar',{ids:S.azf||[]});if(S.audio)put('settings','audio',S.audio);
 return R}
/* سجلات ← حالة خام. تمر بعدها على merge() في التطبيق لفحص كل حقل */
function fromRecords(R,S){const keep=(c,d)=>{const k=LONLY[c],x=k&&!(k in d)&&S[c].find(y=>y.id===d.id);return x&&x[k]!==undefined?{...d,[k]:x[k]}:d},o={v:1,updatedAt:S.updatedAt,prefs:S.prefs,last:S.last,recent:S.recent,plan:S.plan,groups:S.groups,azf:S.azf||[],hd:S.hd,audio:S.audio,dls:S.dls,sh:S.sh,test:S.test,marks:[],sessions:[],goals:[],mem:{},review:{},prog:{r:{},l:{}},errs:{},bdg:null,memLog:[],wr:{...S.wr,d:{}}};if(!o.audio)delete o.audio;if(!o.dls)delete o.dls;
 for(const[p,d]of R){const i=p.indexOf('/'),c=p.slice(0,i),id=p.slice(i+1);if(!isObj(d))continue;
  if(c==='sessions')o.sessions.push(keep('sessions',d));else if(c==='goals')o.goals.push(keep('goals',d));else if(c==='bookmarks')o.marks.push(d.s+':'+d.a);else if(c==='progress'){for(const w of ['r','l'])if((d[w]||[]).length)o.prog[w][id]=d[w];if((d.mem||[]).length)o.mem[id]=d.mem;if(d.rev)o.review[id]=d.rev}
  else if(c==='mistakes')o.errs[id]=d.m;else if(c==='badges')(o.bdg||(o.bdg={}))[id]=d.t;else if(c==='memlog')o.memLog.push(d);else if(c==='worship')o.wr.d[id]=d;
  else if(c==='settings'){if(id==='app')o.prefs=d;else if(id==='reading'){o.last=d.last;o.recent=d.recent}else if(id==='plan')o.plan=d;else if(id==='worship')o.wr={...d,d:o.wr.d,loc:S.wr.loc,ct:S.wr.ct,wx:S.wr.wx};else if(id==='groups')o.groups=d.ids;else if(id==='azkar')o.azf=d.ids;else if(id==='audio')o.audio=d}}
 o.sessions.sort((a,b)=>a.start-b.start);o.memLog.sort((a,b)=>a.ts-b.ts);o.goals.sort((a,b)=>(a.created||0)-(b.created||0));return o}
/* db: واجهة Firestore. get/set: قراءة حالة التطبيق وتطبيقها. mem: تخزين base على الجهاز. stamp: وقت الخادم */
function makeSync({db,uid,get,set,mem,stamp,ts=x=>x,now=Date.now,page=300,chunk=40}){
 const col=c=>db.collection('users').doc(uid).collection(c),ref=p=>{const i=p.indexOf('/');return col(p.slice(0,i)).doc(p.slice(i+1))},setsOf=p=>SETS[p.slice(0,p.indexOf('/'))];
 let m=mem.load();if(!m||m.uid!==uid)m={uid,cur:{},base:{}};
 const parse=s=>s===undefined?undefined:s===''?null:JSON.parse(s);/* '' = محذوف */
 const isSes=p=>p.startsWith('sessions/');
 /* أول دخول من جهاز: إعدادات الحساب تغلب إعدادات الجهاز، وما سواها يُدمج */
 const join3=(p,b,l,r,ln)=>b===undefined&&p.startsWith('settings/')&&p!=='settings/groups'&&p!=='settings/azkar'?r:merge3(b===null?undefined:b,l,r,ln,setsOf(p));
 /* سجلات تغيّرت على هذا الجهاز منذ آخر اتفاق */
 const dirty=()=>{const R=toRecords(get()),out=[];for(const[p,d]of R){const b=m.base[p];if(b===undefined||b===''||b!==canon(d))out.push([p,d])}
  for(const p in m.base)if(m.base[p]!==''&&!R.has(p)&&!isSes(p)&&!p.startsWith('settings/'))out.push([p,null]);return out};
 /* نطبّق نسخ الخادم على الحالة في خطوة واحدة بلا انتظار، فلا يضيع ما كُتب أثناء التنزيل */
 const apply=list=>{const S=get(),R=toRecords(S),lt=S.updatedAt||0;let ch=false;for(const{p,d,at}of list){const b=parse(m.base[p]),had=R.has(p),l=had?R.get(p):b===undefined?undefined:null;let v;
   if(l===undefined)v=d;else if(l===null)v=d!==null&&canon(d)!==canon(b)&&!isSes(p)?d:null;else if(d===null)v=b!==undefined&&b!==null&&canon(b)===canon(l)?null:l;else v=join3(p,b,l,d,lt>=at);
   m.base[p]=d===null?'':canon(d);const a=had?canon(R.get(p)):null,z=v===null?null:canon(v);if(a!==z){ch=true;if(v===null)R.delete(p);else R.set(p,v)}}
  if(ch)set(fromRecords(R,S));return ch};
 const ms=u=>u&&typeof u.toMillis==='function'?u.toMillis():typeof u==='number'?u:0;
 /* المؤشر = آخر وقت خادم رأيناه. نعيد قراءة آخر ١٠ ثوانٍ مرة واحدة، لأن كتابة متزامنة من جهاز آخر قد تظهر متأخرة */
 const LAP=10000;
 async function pull(){let ch=false;for(const c of COLLS){const k=m.cur[c],t0=now();let from=null,top=k?k.t:0;for(;;){let q=col(c).orderBy('u');if(k)q=k.ok?q.where('u','>',ts(k.t+1)):q.where('u','>=',ts(k.t-LAP));if(from)q=q.startAfter(from);const s=await q.limit(page).get();if(!s.docs.length)break;
   ch=apply(s.docs.map(x=>{const v=x.data();return{p:c+'/'+x.id,d:v.del?null:fsDec(v.d),at:v.at||0}}))||ch;from=s.docs[s.docs.length-1];top=Math.max(top,ms(from.data().u));if(s.docs.length<page)break}
   if(top)m.cur[c]={t:top,ok:t0-top>LAP}}mem.save(m);return ch} async function push(){let n=0;const L=dirty();for(let i=0;i<L.length;i+=chunk){const part=L.slice(i,i+chunk),at=get().updatedAt||now();
   const done=await db.runTransaction(async t=>{const snap=[];for(const[p]of part)snap.push(await t.get(ref(p)));const out=[];part.forEach(([p,d],j)=>{const ex=typeof snap[j].exists==='function'?snap[j].exists():snap[j].exists,r=ex?snap[j].data():null,rd=r?r.del?null:fsDec(r.d):undefined,b=parse(m.base[p]);let v=d;
      if(r&&canon(rd)!==canon(b)){if(d===null)v=rd;else if(rd===null)v=d;else v=join3(p,b,d,rd,at>=(r.at||0))}
      if(!r||canon(v)!==canon(rd))t.set(ref(p),{d:v===null?{}:fsEnc(v),del:v===null,at:Math.round(at),c:r?r.c:stamp(),u:stamp()});out.push({p,d:v,at})});return out});
   apply(done);n+=done.length;mem.save(m)}return n}
 let busy=null,again=false;
 const run=()=>{if(busy){again=true;return busy}busy=(async()=>{let ch=false;do{again=false;ch=await pull()||ch;await push()}while(again);return ch})().finally(()=>{busy=null});return busy};
 /* «حذف كل بياناتي»: علامة حذف لكل سجل حتى تصل إلى الأجهزة الأخرى. الإعدادات تبقى */
 async function clear(){for(const c of COLLS){if(c==='settings')continue;let from=null;for(;;){let q=col(c).orderBy('u');if(from)q=q.startAfter(from);const s=await q.limit(page).get();if(!s.docs.length)break;const b=db.batch();for(const x of s.docs){const v=x.data();if(!v.del)b.set(col(c).doc(x.id),{d:{},del:true,at:Math.round(now()),c:v.c,u:stamp()})}await b.commit();from=s.docs[s.docs.length-1];if(s.docs.length<page)break}}
  for(const p in m.base)if(!p.startsWith('settings/'))m.base[p]='';mem.save(m)}
 return{run,clear,pending:()=>dirty().length,uid}}
/* حذف كل وثائق المستخدم: أجزاء صغيرة، ويمكن إعادته إذا انقطع الاتصال */
async function wipeUser(db,uid){const U=db.collection('users').doc(uid);for(const c of [...COLLS,'consents'])for(;;){const s=await U.collection(c).limit(300).get();if(!s.docs.length)break;const b=db.batch();for(const d of s.docs)b.delete(U.collection(c).doc(d.id));await b.commit()}await U.delete()}
if(typeof module!=='undefined'&&module.exports)module.exports={COLLS,fsEnc,fsDec,canon,merge3,toRecords,fromRecords,makeSync,wipeUser};
