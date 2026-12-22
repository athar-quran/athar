/* نواة محرك التلاوة في أثر: حساب بحت بلا DOM ولا شبكة، فتعمل في Worker وفي اختبارات Node.
   المسار: صوت الميكروفون → 16kHz → خصائص fbank → النموذج (خارج هذا الملف) → CTC → كلمات بأوقاتها وثقتها → مقاطع. */
(function(root,make){const m=make();if(typeof module!=='undefined'&&module.exports)module.exports=m;else root.AtharASR=m})(typeof self!=='undefined'?self:this,function(){
'use strict';
const SR=16000,HOP=160,WIN=400,NFFT=512,NMEL=80;

/* ===== تحويل معدل العينات (الأجهزة تعطي 44100 أو 48000 غالباً) =====
   مرشح sinc بنافذة Hann. يحتفظ بحالته بين الأجزاء، فلا طقطقة عند حدودها. */
class Resampler{
  constructor(from,to=SR){this.r=from/to;this.same=from===to;this.fc=Math.min(1,to/from)*.94;this.half=Math.ceil(16/this.fc);this.buf=new Float32Array(0);this.pos=0}
  push(x){
    if(this.same)return Float32Array.from(x);
    const b=new Float32Array(this.buf.length+x.length);b.set(this.buf);b.set(x,this.buf.length);
    const H=this.half,fc=this.fc,out=[];
    while(this.pos+H<b.length){
      const c=Math.floor(this.pos);let s=0,g=0;
      for(let i=Math.max(0,c-H+1);i<=c+H&&i<b.length;i++){const d=i-this.pos;if(Math.abs(d)>=H)continue;const a=Math.PI*d*fc,w=(d===0?1:Math.sin(a)/a)*(.5+.5*Math.cos(Math.PI*d/H));s+=w*b[i];g+=w}
      out.push(s/(g||1));this.pos+=this.r}
    const drop=Math.max(0,Math.floor(this.pos)-H);this.buf=b.slice(drop);this.pos-=drop;
    return Float32Array.from(out)}
}

/* ===== خصائص fbank مطابقة لـ Kaldi (التي دُرّبت عليها نماذج Zipformer) =====
   80 نطاقاً، نافذة povey، إطار كل 10ms، snip_edges=false. مُتحقق منها رقمياً في tests/asr-core.test.js */
const povey=(()=>{const w=new Float64Array(WIN);for(let i=0;i<WIN;i++)w[i]=Math.pow(.5-.5*Math.cos(2*Math.PI*i/(WIN-1)),.85);return w})();
const melF=f=>1127*Math.log(1+f/700);
const MEL=(()=>{const lo=melF(20),hi=melF(SR/2-400),d=(hi-lo)/(NMEL+1),B=[];
  for(let b=0;b<NMEL;b++){const l=lo+b*d,c=l+d,r=c+d;let first=-1;const w=[];
    for(let i=0;i<NFFT/2;i++){const m=melF(i*SR/NFFT);if(m>l&&m<r){if(first<0)first=i;w.push(m<=c?(m-l)/(c-l):(r-m)/(r-c))}}B.push({first,w})}
  return B})();
const COS=new Float64Array(NFFT/2),SIN=new Float64Array(NFFT/2),REV=new Uint16Array(NFFT);
for(let i=0;i<NFFT/2;i++){COS[i]=Math.cos(2*Math.PI*i/NFFT);SIN[i]=Math.sin(2*Math.PI*i/NFFT)}
for(let i=0;i<NFFT;i++){let r=0;for(let b=0;b<9;b++)if(i&(1<<b))r|=1<<(8-b);REV[i]=r}
const RE=new Float64Array(NFFT),IM=new Float64Array(NFFT),FR=new Float64Array(WIN);
function fft(){for(let n=2;n<=NFFT;n<<=1){const h=n>>1,st=NFFT/n;for(let i=0;i<NFFT;i+=n)for(let j=0;j<h;j++){const a=i+j,b=a+h,c=COS[j*st],s=SIN[j*st],x=RE[b]*c+IM[b]*s,y=IM[b]*c-RE[b]*s;RE[b]=RE[a]-x;IM[b]=IM[a]-y;RE[a]+=x;IM[a]+=y}}}
/* إطار واحد. get(i) تعطي العينة i */
function frame(get,start,out,o){
  let m=0;for(let i=0;i<WIN;i++){FR[i]=get(start+i);m+=FR[i]}m/=WIN;for(let i=0;i<WIN;i++)FR[i]-=m;
  for(let i=WIN-1;i>0;i--)FR[i]-=.97*FR[i-1];FR[0]-=.97*FR[0];
  for(let i=0;i<NFFT;i++){const k=REV[i];RE[i]=k<WIN?FR[k]*povey[k]:0;IM[i]=0}fft();
  for(let b=0;b<NMEL;b++){const{first,w}=MEL[b];let e=0;for(let i=0;i<w.length;i++){const k=first+i;e+=w[i]*(RE[k]*RE[k]+IM[k]*IM[k])}out[o+b]=Math.log(Math.max(e,1.1920928955078125e-7))}}
function fbank(x){const n=Math.floor((x.length+HOP/2)/HOP),out=new Float32Array(n*NMEL),N=x.length,
  get=i=>{while(i<0||i>=N)i=i<0?-i-1:2*N-1-i;return x[i]};for(let f=0;f<n;f++)frame(get,f*HOP+HOP/2-WIN/2,out,f*NMEL);return out}

/* ===== كشف الكلام (VAD) =====
   طاقة كل 10ms مقابل أرضية ضجيج تتكيف. دوره توفير الحساب وقت الصمت ومعرفة نهاية المقطع،
   وليس الحكم على الكلام: الضجيج الذي يتجاوزه لا يُنتج كلمات من النموذج. */
class VAD{
  constructor(){this.floor=null;this.on=false;this.run=0;this.silMs=0;this.level=-100;this.hist=[]}
  push(x){
    for(let i=0;i+HOP<=x.length;i+=HOP){let e=0;for(let k=i;k<i+HOP;k++)e+=x[k]*x[k];const db=10*Math.log10(e/HOP+1e-10);
      this.level=db;this.hist.push(db);if(this.hist.length>300)this.hist.shift();
      /* الأرضية: أهدأ عُشر من آخر 3 ثوانٍ، بحدود معقولة */
      if(this.hist.length%10===0||this.floor===null){const s=this.hist.slice().sort((a,b)=>a-b);this.floor=Math.min(-35,Math.max(-75,s[Math.floor(s.length*.1)]))}
      const hi=Math.max(this.floor+9,-60),lo=Math.max(this.floor+5,-63);
      if(this.on){if(db<lo){this.silMs+=10;if(this.silMs>=250)this.on=false}else this.silMs=0}
      else if(db>hi){if(++this.run>=4){this.on=true;this.silMs=0;this.run=0}}else{this.run=0;this.silMs+=10}}
    return this.on}
}

/* ===== فك CTC =====
   logp: [T×V] لوغاريتم الاحتمالات. نأخذ أعلى رمز لكل إطار، وندمج المكرر، ونجمع الرموز كلمات (▁ بداية كلمة).
   لكل كلمة: وقت أول وآخر رمز (إطارات)، وثقة = الوسط الهندسي لاحتمال رموزها. */
function ctcWords(logp,T,V,tokens,blank=0){
  const toks=[];let prev=-1;
  for(let t=0;t<T;t++){let b=0,bv=-Infinity;const o=t*V;for(let v=0;v<V;v++)if(logp[o+v]>bv){bv=logp[o+v];b=v}
    if(b!==blank){if(b===prev){const k=toks[toks.length-1];k.t1=t;if(bv>k.lp)k.lp=bv}else toks.push({id:b,t0:t,t1:t,lp:bv})}prev=b}
  const words=[];let w=null;
  for(const k of toks){const s=tokens[k.id]||'';if(/^<.*>$/.test(s))continue;const st=s[0]==='▁'||s[0]===' ',tx=s.replace(/[▁ ]/g,'');
    if(st||!w){w={w:'',t0:k.t0,t1:k.t1,lp:0,n:0,ids:[]};words.push(w)}
    if(!tx)continue;if(!w.w)w.t0=k.t0;w.w+=tx;w.t1=k.t1;w.lp+=k.lp;w.n++;w.ids.push(k.id)}
  return words.filter(x=>x.w).map(x=>({w:x.w,t0:x.t0,t1:x.t1,conf:Math.exp(x.lp/x.n),ids:x.ids}))}

/* احتمال أن الصوت في الإطارات [a,b) يقول هذا التسلسل من الرموز (خوارزمية forward).
   نستعمله لسؤال: هل ما سُمع أقرب للكلمة الصحيحة أم للكلمة التي كتبها النموذج؟ */
function ctcScore(logp,V,a,b,ids,blank=0){const L=ids.length*2+1,add=(x,y)=>x===-Infinity?y:y===-Infinity?x:Math.max(x,y)+Math.log1p(Math.exp(-Math.abs(x-y)));
  if(b<=a)return -Infinity;const sym=i=>i%2?ids[(i-1)/2]:blank;let p=new Float64Array(L).fill(-Infinity);p[0]=logp[a*V+blank];if(L>1)p[1]=logp[a*V+ids[0]];
  for(let t=a+1;t<b;t++){const q=new Float64Array(L).fill(-Infinity);for(let i=0;i<L;i++){let s=p[i];if(i>0)s=add(s,p[i-1]);if(i>1&&i%2&&sym(i)!==sym(i-2))s=add(s,p[i-2]);q[i]=s+logp[t*V+sym(i)]}p=q}
  return add(p[L-1],L>1?p[L-2]:-Infinity)}

/* ===== جلسة الاستماع المباشر =====
   النموذج ليس بثياً، فنعيد فك النافذة الجارية كل stepMs. النافذة لا تكبر بلا حد:
   عند تجاوز maxS نثبّت الكلمات القديمة ونقص عند فراغ بين كلمتين، مع إبقاء سياق صوتي قبل القص (تُهمل كلماته بأوقاتها).
   decode(x) → {words:[{w,t0,t1,conf,..}], sub} حيث الأوقات بإطارات النموذج و sub طول الإطار بالعينات. */
class Stream{
  constructor(decode,emit,o={}){this.decode=decode;this.emit=emit;this.o=Object.assign({stepMs:400,maxS:6,keepS:2,ctxMs:2200,endMs:650,preMs:300},o);
    this.vad=new VAD();this.buf=new Float32Array(0);this.off=0;this.cut=0;this.since=0;this.busy=false;this.last='';this.n=0;this.act=false;this.rem=new Float32Array(0);this.stats={dec:0,ms:0,audio:0}}
  /* off: رقم العينة المطلق لأول عينة في buf. cut: ما قبله مثبّت ولا يُعاد */
  push(x){
    const j=new Float32Array(this.rem.length+x.length);j.set(this.rem);j.set(x,this.rem.length);const m=j.length-j.length%HOP;this.rem=j.slice(m);if(!m)return;const y=j.subarray(0,m);
    const b=new Float32Array(this.buf.length+m);b.set(this.buf);b.set(y,this.buf.length);this.buf=b;this.n+=m;this.stats.audio+=m/SR;const was=this.act;this.vad.push(y);
    if(this.vad.on)this.act=true;
    if(!this.act){/* صمت: نحتفظ بقليل قبل الكلام فقط */this.trim(this.n-this.o.preMs*SR/1000);this.cut=this.off;return}
    if(!was)this.since=0;this.since+=m}
  trim(abs){const d=Math.floor(abs-this.off);if(d>0){this.buf=this.buf.slice(d);this.off+=d}}
  ready(){return this.act&&(this.since>=this.o.stepMs*SR/1000||this.ended())}
  ended(){return this.act&&!this.vad.on&&this.vad.silMs>=this.o.endMs}
  /* خطوة واحدة: تُستدعى كلما وصل صوت؛ لا تتداخل مع نفسها */
  async step(force){
    if(this.busy||!(force?this.act:this.ready()))return false;this.busy=true;
    try{const x=this.buf,off=this.off,end=this.n,fin=force||this.ended();this.since=0;const t=Date.now(),r=await this.decode(x);this.stats.dec++;this.stats.ms+=Date.now()-t;
      const ab=f=>off+f*r.sub,W=r.words.map(w=>({w:w.w,conf:w.conf,s:ab(w.t0),e:ab(w.t1+1),x:w.x})).filter(w=>(w.s+w.e)/2>=this.cut&&w.s>this.cut-.12*SR);
      if(fin){if(W.length)this.out('final',W);this.last='';this.act=this.vad.on;this.cut=end;this.trim(end-this.o.preMs*SR/1000);return true}
      if((end-Math.max(this.cut,off))/SR>this.o.maxS&&W.length>1){
        /* نثبّت كل كلمة انتهت قبل آخر keepS، ونقص عند أوسع فراغ قريب من ذلك الحد */
        const lim=end-this.o.keepS*SR;let k=-1,bg=-1;for(let i=0;i+1<W.length&&W[i].e<=lim;i++){const g=W[i+1].s-W[i].e,near=i+3>=W.findIndex(w=>w.e>lim);if(near&&g>=bg){bg=g;k=i}}
        if(k<0)for(let i=0;i+1<W.length;i++)if(W[i].e<=lim)k=i;
        if(k>=0){this.out('final',W.slice(0,k+1),false,true);this.cut=Math.round((W[k].e+W[k+1].s)/2);
          /* السياق الباقي يبدأ من حد كلمة لا من وسطها، وإلا ظهرت شظايا كلمات */
          const b=k>0?Math.round((W[k-1].e+W[k].s)/2):W[k].s-.2*SR;this.trim(Math.max(b,this.cut-this.o.ctxMs*SR/1000));W.splice(0,k+1);this.last=''}}
      else if((end-off)/SR>this.o.maxS*2.2){/* ضجيج طويل بلا كلمات: لا نترك النافذة تكبر */this.cut=end-SR;this.trim(this.cut)}
      const open=this.vad.on&&W.length>0&&end-W[W.length-1].e<.5*SR,key=W.map(w=>w.w).join(' ')+(open?'':'.');
      if(key!==this.last&&(W.length||this.last)){this.last=key;this.out('partial',W,open)}
      return true}finally{this.busy=false}}
  out(type,W,open,cont){this.emit({type,cont:!!cont,text:W.map(w=>w.w).join(' '),words:W.map(w=>({w:w.w,conf:w.conf,s:w.s/SR,e:w.e/SR,x:w.x})),open:!!open,at:this.n/SR})}
  /* إيقاف: نفك ما بقي ونعلنه نهائياً */
  async flush(){while(this.busy)await new Promise(r=>setTimeout(r,5));await this.step(true);this.reset()}
  reset(){this.buf=new Float32Array(0);this.off=this.cut=this.n;this.act=false;this.last='';this.since=0;this.vad=new VAD();this.rem=new Float32Array(0)}
}
return{SR,HOP,NMEL,Resampler,fbank,VAD,ctcWords,ctcScore,Stream}});
