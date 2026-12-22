/* فحص سريع: صحة JavaScript، وعدم وجود أسرار في الملفات المرفوعة */
const fs=require('fs'),path=require('path'),vm=require('vm');let bad=0;const fail=m=>{console.error('FAIL',m);bad=1};
const html=fs.readFileSync('web/index.html','utf8'),sc=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if(sc.length!==1)fail('expected one inline script, found '+sc.length);
for(const[n,c]of[['web/index.html',sc[0]&&sc[0][1]],...['web/sync.js','web/cloud.js','mobile/sw.js','web/asr/core.js','web/asr/worker.js','web/asr/mic.js'].map(f=>[f,fs.readFileSync(f,'utf8')])])try{new vm.Script(c,{filename:n})}catch(e){fail(n+': '+e.message)}
if(html.includes('\r'))fail('web/index.html must use LF');
const SECRET=/-----BEGIN [A-Z ]*PRIVATE KEY-----|"private_key"\s*:|"type"\s*:\s*"service_account"|storePassword\s*=\s*["'][^"']+["']/,SKIP=/^(node_modules|\.git|out|dist|test-results)$/;
(function walk(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){if(SKIP.test(f.name))continue;const p=path.join(d,f.name);if(f.isDirectory())walk(p);else if(/\.(jks|keystore|p12|pem)$/i.test(f.name))fail('key file in repository: '+p);else if(/\.(json|js|mjs|yml|gradle|properties|xml|ps1|md|html)$/.test(f.name)&&fs.statSync(p).size<1e6&&p!==path.join('tests','lint.js')&&SECRET.test(fs.readFileSync(p,'utf8')))fail('possible secret in '+p)}})('.');
for(const f of['privacy','terms','support','delete-account'])if(!fs.readFileSync(`web/pages/${f}.html`,'utf8').includes('{{CONTACT}}'))fail(f+' has no contact line');
process.exit(bad);
