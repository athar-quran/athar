/* Downloads what the recitation engine needs but the repository does not hold, and checks every byte.
   node tools/fetch_model.js <folder>            the model, into the built app's asr/ folder
   node tools/fetch_model.js <folder> --audio    also the short recitation the browser test plays (test only, never shipped)
   A file that does not match its recorded SHA-256 is refused and not written. */
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const M=require('../web/asr/model.json'),dir=process.argv[2];if(!dir){console.error('usage: node tools/fetch_model.js <folder> [--audio]');process.exit(2)}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function get(url,file,want){if(fs.existsSync(file)&&(!want||sha(fs.readFileSync(file))===want)){console.log('have',path.basename(file));return}
 let err;for(let i=0;i<4;i++){try{const r=await fetch(url);if(!r.ok)throw new Error('HTTP '+r.status);const b=Buffer.from(await r.arrayBuffer()),h=sha(b);if(want&&h!==want)throw Object.assign(new Error('checksum mismatch: '+h),{stop:1});
   fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,b);console.log('ok',path.basename(file),b.length,'bytes',h);return}catch(e){err=e;if(e.stop)break;await new Promise(r=>setTimeout(r,2000*2**i))}}
 throw new Error(path.basename(file)+': '+err.message)}
(async()=>{await get(M.download,path.join(dir,M.url),M.sha256);
 if(process.argv.includes('--audio'))for(const a of require('../tests/data/audio.json').files)await get(a.url,path.join('test-results/audio',a.name),a.sha256)
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)});
