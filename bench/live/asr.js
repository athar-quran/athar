/* نواة محرك التطبيق نفسها (web/asr/core.js) في Node، على مقاطع كاملة.
   node bench/live/asr.js <data> <manifest> <out.jsonl> [shard n]
   النموذج: node tools/fetch_model.js out/asr */
const fs=require('fs'),path=require('path'),R=path.join(__dirname,'../../');const A=require(R+'web/asr/core.js'),ort=require(R+'node_modules/onnxruntime-web/dist/ort.node.min.js');
ort.env.wasm.numThreads=1;
const tokens=[];fs.readFileSync(R+'web/asr/tokens.txt','utf8').split('\n').forEach(l=>{const m=l.match(/^(.*?)\s+(\d+)\s*$/);if(m)tokens[+m[2]]=m[1]});
const wav=f=>{const b=fs.readFileSync(f);let o=12;while(b.toString('latin1',o,o+4)!=='data')o+=8+b.readUInt32LE(o+4);const n=b.readUInt32LE(o+4)/2,x=new Float32Array(n);for(let i=0;i<n;i++)x[i]=b.readInt16LE(o+8+i*2)/32768;return x};
async function make(){const sess=await ort.InferenceSession.create(fs.readFileSync(R+'out/asr/'+require(R+'web/asr/model.json').url));
 const raw=async x=>{const f=A.fbank(x),T=f.length/80;const o=await sess.run({x:new ort.Tensor('float32',f,[1,T,80]),x_lens:new ort.Tensor('int64',BigInt64Array.from([BigInt(T)]),[1])});return{lp:o.log_probs.data,n:Number(o.log_probs_len.data[0]),V:o.log_probs.dims[2]}};
 return{raw,decode:async x=>{const r=await raw(x);return{words:A.ctcWords(r.lp,r.n,r.V,tokens),sub:640}}}}
module.exports={make,wav,tokens,A};
if(require.main===module)(async()=>{const[,,d,mf,out,sh,ns]=process.argv,man=fs.readFileSync(path.join(d,mf),'utf8').trim().split('\n').map(JSON.parse).filter((_,i)=>!ns||i%ns==sh);const m=await make();let a=0,p=0;const o=fs.createWriteStream(out);
 for(const c of man){const x=wav(path.join(d,'clips',c.id+'.wav')),t=performance.now(),r=await m.decode(x),ms=performance.now()-t;a+=x.length/16000;p+=ms/1000;o.write(JSON.stringify({id:c.id,hyp:r.words.map(w=>w.w).join(' '),conf:r.words.map(w=>+w.conf.toFixed(3)),sec:+(ms/1000).toFixed(3)})+'\n')}
 console.log('clips',man.length,'rtf',(p/a).toFixed(3))})();
