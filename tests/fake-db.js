/* قاعدة بيانات في الذاكرة تقلّد ما يستخدمه أثر من Firestore. للاختبار فقط، ولا تدخل في التطبيق. */
function fakeDb(){const store=new Map(),clone=x=>JSON.parse(JSON.stringify(x));let T=1e12,reads=0,off=false,commits=0,hook=null;const STAMP={__ts:1};
 const net=()=>off?Promise.reject(Object.assign(new Error('offline'),{code:'unavailable'})):Promise.resolve();
 const put=(p,v,t)=>{const o={};for(const k in v)o[k]=v[k]&&v[k].__ts?t:v[k];const nested=x=>Array.isArray(x)?x.some(y=>Array.isArray(y)||nested(y)):x&&typeof x==='object'?Object.values(x).some(nested):x===undefined;if(nested(o))throw new Error('nested array or undefined in '+p);store.set(p,clone(o))};
 const snap=p=>({id:p.split('/').pop(),exists:store.has(p),data:()=>store.has(p)?clone(store.get(p)):undefined});
 const doc=p=>({path:p,id:p.split('/').pop(),collection:c=>col(p+'/'+c),get:async()=>{await net();reads++;return snap(p)},set:async v=>{await net();put(p,v,++T)},delete:async()=>{await net();store.delete(p)}});
 function col(p,w=[],o=null,n=1e9,a=null){return{doc:i=>doc(p+'/'+i),where:(f,op,v)=>col(p,[...w,[f,op,v]],o,n,a),orderBy:f=>col(p,w,f,n,a),limit:k=>col(p,w,o,k,a),startAfter:s=>col(p,w,o,n,s),
  get:async()=>{await net();let r=[...store.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(snap);for(const[f,op,v]of w)r=r.filter(d=>op==='>'?d.data()[f]>v:d.data()[f]>=v);
   if(o){r.sort((x,y)=>x.data()[o]-y.data()[o]||(x.id<y.id?-1:1));if(a){const i=r.findIndex(x=>x.data()[o]>a.data()[o]||(x.data()[o]===a.data()[o]&&x.id>a.id));r=i<0?[]:r.slice(i)}}r=r.slice(0,n);reads+=Math.max(1,r.length);return{docs:r,size:r.length}}}}
 const batch=()=>{const w=[];return{set:(r,v)=>w.push(t=>put(r.path,v,t)),delete:r=>w.push(()=>store.delete(r.path)),commit:async()=>{await net();if(w.length>500)throw new Error('batch too large');const t=++T;w.forEach(f=>f(t));commits++}}};
 return{store,stamp:()=>STAMP,collection:c=>col(c),batch,tick:n=>{T+=n},now:()=>T,set offline(v){off=v},get reads(){return reads},set reads(v){reads=v},get commits(){return commits},set beforeCommit(f){hook=f},
  /* تعارض: إذا تغيّرت وثيقة قُرئت، تُعاد العملية كما يفعل Firestore */
  async runTransaction(f){for(let i=0;i<5;i++){const seen=new Map(),b=batch();const r=await f({get:async d=>{const s=await d.get();seen.set(d.path,JSON.stringify(store.get(d.path)));return s},set:b.set,delete:b.delete});if(hook){const h=hook;hook=null;await h()}if([...seen].every(([p,v])=>JSON.stringify(store.get(p))===v)){await b.commit();return r}}throw new Error('aborted')}}}
if(typeof module!=='undefined'&&module.exports)module.exports={fakeDb};
