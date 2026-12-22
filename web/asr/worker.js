/* عامل محرك التلاوة: يحمّل النموذج مرة واحدة، ويفك الصوت بعيداً عن الواجهة فلا يتجمد المصحف.
   كل شيء يجري على جهاز القارئ. الصوت يبقى في الذاكرة ثوانيَ معدودة ثم يُهمل، ولا يُرسل ولا يُحفظ.
   الرسائل الداخلة: load · start{rate} · pcm{x} · stop · drop. الخارجة: progress · ready · partial · final · stats · stopped · error */
importScripts('core.js','ort.wasm.min.js');
const A=self.AtharASR,post=(t,o)=>self.postMessage(Object.assign({t},o));
let cfg=null,sess=null,tokens=null,stream=null,rs=null,running=false,loading=null;

const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
/* التنزيل مرة واحدة إلى مخزن الجهاز. لا نستعمل ملفاً إلا إذا طابقت بصمته ما هو مسجل في model.json */
async function getModel(c){
  const store=await caches.open(c.cache).catch(()=>null),key=new URL(c.url,self.location.href).href;
  const good=async b=>b.byteLength===c.bytes&&hex(await crypto.subtle.digest('SHA-256',b))===c.sha256;
  if(store){const h=await store.match(key);if(h){const b=await h.arrayBuffer();if(await good(b))return b;await store.delete(key)}}
  const r=await fetch(key).catch(()=>{throw new Error('download')});if(!r.ok||!r.body)throw new Error('download');
  const rd=r.body.getReader(),out=new Uint8Array(c.bytes);let n=0,last=0;
  for(;;){const{done,value}=await rd.read().catch(()=>{throw new Error('download')});if(done)break;if(n+value.length>c.bytes)throw new Error('checksum');out.set(value,n);n+=value.length;const p=Math.floor(n/c.bytes*100);if(p!==last){last=p;post('progress',{pct:p,mb:n/1048576})}}
  if(!(await good(out.buffer)))throw new Error('checksum');
  if(store)await store.put(key,new Response(out.slice().buffer)).catch(()=>{});/* مساحة ممتلئة: نعمل هذه المرة ونعيد التنزيل لاحقاً */
  return out.buffer}

async function load(){
  if(sess)return;if(loading)return loading;
  return loading=(async()=>{
    cfg=await(await fetch('model.json')).json();
    const[buf,tk]=await Promise.all([getModel(cfg),fetch(cfg.tokens).then(r=>r.text())]);
    tokens=[];tk.split('\n').forEach(l=>{const m=l.match(/^(.*?)\s+(\d+)\s*$/);if(m)tokens[+m[2]]=m[1]});
    ort.env.wasm.wasmPaths=new URL('./',self.location.href).href;ort.env.wasm.numThreads=self.crossOriginIsolated?Math.min(4,navigator.hardwareConcurrency||1):1;
    sess=await ort.InferenceSession.create(buf,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
    /* تسخين وقياس: سرعة الجهاز تحدد كم مرة نعيد الفك */
    const t=performance.now();await decode(new Float32Array(A.SR*3));const t1=performance.now();await decode(new Float32Array(A.SR*3));
    cfg.ms3=performance.now()-t1;post('ready',{ms3:Math.round(cfg.ms3),warm:Math.round(t1-t),model:cfg.name,version:cfg.version})
  })().catch(e=>{loading=null;sess=null;throw e})}

async function decode(x){
  const f=A.fbank(x),T=f.length/A.NMEL;if(T<9)return{words:[],sub:A.HOP*4};
  const inp={[sess.inputNames[0]]:new ort.Tensor('float32',f,[1,T,A.NMEL]),[sess.inputNames[1]]:new ort.Tensor('int64',BigInt64Array.from([BigInt(T)]),[1])};
  const o=await sess.run(inp),lp=o[sess.outputNames[0]],n=Number(o[sess.outputNames[1]].data[0]),V=lp.dims[2];
  return{words:A.ctcWords(lp.data,Math.min(n,lp.dims[1]),V,tokens,cfg.blank||0),sub:A.HOP*(cfg.subsampling||4)}}

/* حلقة واحدة: تفك ما دام هناك جديد، فإن تأخر الجهاز تُدمج الأجزاء المتراكمة تلقائياً */
let pump=false;async function drain(){if(pump||!stream)return;pump=true;try{const s=stream;while(stream===s&&await s.step());}catch(e){post('error',{why:'decode',msg:String(e&&e.message||e)})}finally{pump=false}}

self.onmessage=async e=>{const m=e.data;try{
  if(m.t==='load')await load();
  else if(m.t==='start'){await load();rs=new A.Resampler(m.rate);const step=Math.min(1200,Math.max(cfg.stepMs||320,cfg.ms3*1.5));stream=new A.Stream(decode,o=>post(o.type,o),Object.assign({},cfg.stream,{stepMs:step}));running=true;post('started',{stepMs:Math.round(step)})}
  else if(m.t==='pcm'){if(running&&stream){stream.push(rs.push(m.x));drain()}}
  else if(m.t==='stop'){running=false;const s=stream;if(s){while(pump)await new Promise(r=>setTimeout(r,5));await s.flush();post('stats',{dec:s.stats.dec,ms:s.stats.ms,audio:s.stats.audio})}stream=null;post('stopped')}
  else if(m.t==='drop'){running=false;stream=null}
}catch(err){running=false;stream=null;post('error',{why:{checksum:'checksum',download:'network'}[err.message]||'failed',msg:String(err.message||err)})}};
