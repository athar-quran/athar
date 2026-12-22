/* نواة محرك التلاوة: الخصائص الصوتية، تحويل المعدل، كشف الكلام، فك CTC، والمقاطع المباشرة */
const test=require('node:test'),assert=require('node:assert'),A=require('../web/asr/core.js');

test('fbank equals the reference Kaldi library (kaldi-native-fbank)',()=>{const R=require('./data/fbank-ref.json'),n=16000,x=new Float32Array(n);
 for(let i=0;i<n;i++){const t=i/16000;x[i]=.3*Math.sin(2*Math.PI*(200*t+900*t*t))+.05*Math.sin(i*i*.37)}
 const f=A.fbank(x);assert.strictEqual(f.length/80,R.frames);for(const r in R.rows)R.rows[r].forEach((v,b)=>assert.ok(Math.abs(v-f[r*80+b])<.001,`frame ${r} bin ${b}`))});

test('resampler: 48k and 44.1k tones keep frequency and level, high tones are removed, chunk size does not matter',()=>{
 for(const from of[48000,44100])for(const[hz,keep]of[[440,true],[3000,true],[11000,false]]){const n=from,x=Float32Array.from({length:n},(_,i)=>.5*Math.sin(2*Math.PI*hz*i/from));
  const run=k=>{const r=new A.Resampler(from),o=[];for(let i=0;i<n;i+=k)o.push(...r.push(x.subarray(i,i+k)));return o};const a=run(1920),b=run(777);
  assert.ok(Math.abs(a.length-16000)<40);for(let i=0;i<Math.min(a.length,b.length);i++)assert.ok(Math.abs(a[i]-b[i])<1e-5);
  let e=0,m=0;for(let i=200;i<a.length-200;i++){m=Math.max(m,Math.abs(a[i]));if(keep)e=Math.max(e,Math.abs(a[i]-.5*Math.sin(2*Math.PI*hz*i/16000)))}
  if(keep)assert.ok(e<.02,`${from}/${hz} error ${e}`);else assert.ok(m<.02,`${from}/${hz} leak ${m}`)}});

const tone=(s,a=.1)=>Float32Array.from({length:Math.round(s*16000)},(_,i)=>a*Math.sin(i*.2)*(.6+.4*Math.sin(i*.002)));
let seed=7;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647-.5};const quiet=(s,a=.001)=>Float32Array.from({length:Math.round(s*16000)},()=>rnd()*a);
const cat=(...p)=>{const o=new Float32Array(p.reduce((s,x)=>s+x.length,0));let i=0;for(const x of p){o.set(x,i);i+=x.length}return o};

test('VAD: silent in silence and steady noise, on during speech, off after it',()=>{
 let v=new A.VAD();assert.strictEqual(v.push(quiet(3)),false);assert.strictEqual(v.push(tone(.5)),true);assert.strictEqual(v.push(quiet(.6)),false);
 v=new A.VAD();v.push(quiet(4,.04));assert.strictEqual(v.on,false);assert.strictEqual(v.push(tone(.5,.2)),true)});

const lp=(rows,V)=>{const o=new Float32Array(rows.length*V).fill(Math.log(.02));rows.forEach((r,t)=>{o[t*V+r]=Math.log(.9)});return o};
test('CTC: merges repeats, keeps doubled letters split by blank, splits words, gives times and confidence',()=>{
 const tk=['<blk>','▁ا','ل','▁م'],w=A.ctcWords(lp([0,1,1,2,0,2,0,3,3,0],4),10,4,tk);
 assert.deepStrictEqual(w.map(x=>[x.w,x.t0,x.t1]),[['الل',1,5],['م',7,8]]);assert.ok(Math.abs(w[0].conf-.9)<.01)});
test('CTC score: the sequence that was said beats another one',()=>{const x=lp([0,1,0,2,0],4);assert.ok(A.ctcScore(x,4,0,5,[1,2])>A.ctcScore(x,4,0,5,[1,3])+2);assert.ok(A.ctcScore(x,4,0,5,[1,2])>A.ctcScore(x,4,0,5,[1])+2)});

/* نموذج وهمي: كل كلمة في الخط الزمني الحقيقي تظهر إذا كان وسطها داخل النافذة. يفحص منطق التقطيع لا دقة التعرف */
const script=[];for(let i=0;i<40;i++)script.push({w:'w'+i,s:1+i*.5+(i>=20?2:0),e:1.4+i*.5+(i>=20?2:0)});
function world(){const a=new Float32Array(26*16000);for(let i=0;i<a.length;i++)a[i]=rnd()*.001;for(const k of script)a.set(tone(k.e-k.s),Math.round(k.s*16000));return a}
async function live(o={},chunk=640,delay=0){const audio=world(),ev=[];let S;const dec=async x=>{if(delay)await new Promise(r=>setTimeout(r,delay));const off=S.off/16000,end=off+x.length/16000;assert.ok(x.length/16000<21,'window stays bounded');
  return{sub:640,words:script.filter(k=>k.s>=off-.05&&(k.s+k.e)/2<end).map(k=>({w:k.w,conf:.9,t0:Math.round((k.s-off)*25),t1:Math.round((Math.min(k.e,end)-off)*25)-1}))}};
 S=new A.Stream(dec,e=>ev.push(e),o);for(let i=0;i<audio.length;i+=chunk){S.push(audio.subarray(i,i+chunk));if(delay){S.step();if(i%6400===0)await new Promise(r=>setTimeout(r,1))}else while(await S.step());}await S.flush();return{ev,S}}
test('stream: every word is final exactly once and in order, whatever the chunk size or a slow device',async()=>{
 for(const[o,c,d]of[[{},640,0],[{},1777,0],[{maxS:5,keepS:2},640,0],[{stepMs:1000},640,0],[{},640,4]]){const{ev}=await live(o,c,d);assert.deepStrictEqual(ev.filter(e=>e.type==='final').flatMap(e=>e.words.map(w=>w.w)),script.map(k=>k.w))}});
test('stream: partials come early, are marked open while the last word is still sounding, and a pause closes the segment',async()=>{const{ev}=await live();
 const lag=script.map(k=>ev.find(e=>e.words.some(w=>w.w===k.w)).at-k.e);assert.ok(Math.max(...lag)<.45,'max lag '+Math.max(...lag));assert.ok(ev.some(e=>e.type==='partial'&&e.open));
 const pause=ev.find(e=>e.type==='final'&&e.words.some(w=>w.w==='w19'));assert.ok(pause.at<script[19].e+1.1&&!pause.words.some(w=>w.w==='w20'))});
test('stream: nothing is decoded in silence',async()=>{let n=0;const S=new A.Stream(async()=>{n++;return{words:[],sub:640}},()=>{});for(let i=0;i<200;i++){S.push(quiet(.05));await S.step()}assert.strictEqual(n,0);assert.ok(S.buf.length<16000)});
