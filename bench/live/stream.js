/* بث كل مقطع كما يصل من ميكروفون حقيقي (40ms في كل مرة)، وتسجيل ما يصل إلى التطبيق ومتى.
   node bench/live/stream.js <data> <manifest> <events.jsonl> shard n lat [json opts]
   lat: ثوانٍ من الحساب لكل ثانية صوت (0.08 على حاسوب بخيط واحد). للهاتف الأبطأ ضع رقماً أكبر */
const fs=require('fs'),path=require('path'),{make,wav,A}=require('./asr.js');const[,,d,mf,out,sh,ns,lat='0.1',opt='{}']=process.argv;
(async()=>{const M=await make(),man=fs.readFileSync(path.join(d,mf),'utf8').trim().split('\n').map(JSON.parse).filter((_,i)=>i%ns==sh);fs.writeFileSync(out,'');const o={write:s=>fs.appendFileSync(out,s)},K=640;
 for(const c of man){const x=wav(path.join(d,'clips',c.id+'.wav')),pad=new Float32Array(16000*.4+x.length+16000*1.5);for(let i=0;i<pad.length;i++)pad[i]=(Math.random()-.5)*2e-4;for(let i=0;i<x.length;i++)pad[6400+i]+=x[i];
  const ev=[];let L=0,now=0,cost=0;const st=new A.Stream(async y=>{cost=y.length/16000*+lat;return M.decode(y)},e=>ev.push({t:+(now+cost).toFixed(3),k:e.type[0],n:e.cont?1:0,x:e.text,o:e.open?1:0,c:e.words.map(w=>+w.conf.toFixed(3)),e:e.words.length?+(e.words[e.words.length-1].e).toFixed(2):0}),JSON.parse(opt));
  for(let i=0;i<pad.length;i+=K){st.push(pad.subarray(i,i+K));now=(i+K)/16000;if(now>=L&&await st.step())L=now+cost}await st.flush();
  o.write(JSON.stringify({id:c.id,ev,len:pad.length/16000,dec:st.stats.dec})+'\n')}})();
