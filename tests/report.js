/* ملخص نتائج الاختبارات في GitHub Actions.
   المستودع عام، فما يُطبع هنا يراه أي أحد. العلني (annotations): أسماء الخطوات والاختبارات والتصنيف والأعداد فقط.
   نص الخطأ الكامل يُكتب في test-results/failures.md، ويُرفع فقط كملف نتيجة التشغيل (artifact).

   كل فشل له تصنيف من اثنين، ولا يُعتبر أحدهما دليلاً على الآخر:
   - ENVIRONMENT: جهاز الاختبار لم يجهز (تنزيل، تثبيت، محاكي، متصفح). التطبيق لم يُختبر، فلا نعرف عنه شيئاً.
   - APP: الفحوص اشتغلت على التطبيق ووجدت مشكلة حقيقية في الكود.
   بيانات الاختبار كلها وهمية (محاكي Firebase وحسابات example.com). */
const fs=require('fs'),path=require('path');
const R='test-results',out=[],md=['# ATHAR test details (private run artifact)',''];
const clean=s=>String(s).replace(/\x1b\[[0-9;]*m/g,'').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,'<email>').replace(/Bearer\s+\S+/gi,'Bearer <hidden>').replace(/[A-Za-z0-9_\-]{24,}/g,'<id>').replace(/https?:\/\/(?!127\.0\.0\.1|localhost)\S+/g,'<url>').replace(/[\r\n]+/g,' ').slice(0,240);
const note=(t,m)=>out.push(`::notice title=${t}::${clean(m)}`),err=(t,m)=>out.push(`::error title=${t}::${clean(m)}`);
let S={};try{S=JSON.parse(process.env.STEPS||'{}')}catch(e){}
const oc=id=>(S[id]||{}).outcome||'not run';
let env=0,app=0;
const ENV=(what,m)=>{env++;err('ENVIRONMENT - '+what,m+' (the app was not tested by this step)');md.push(`## ENVIRONMENT - ${what}`,'',m,'')};
const APP=(what,m,detail)=>{app++;err('APP - '+what,m);md.push(`## APP - ${what}`,'',m,'',...(detail?['```',String(detail).slice(0,20000),'```','']:[]))};

/* ١. تجهيز جهاز الاختبار */
for(const[id,name]of[['node','Node.js setup'],['java','Java setup'],['install','npm install'],['tools','tool versions'],['pwinstall','browser download for tests'],['model','recitation model download']])
 if(oc(id)==='failure')ENV(name,`step "${name}" failed`);

/* ٢. فحوص الكود التي لا تحتاج شيئاً خارجياً */
if(oc('lint')==='failure')APP('lint and secret scan','syntax error or a secret-looking value in the code; see the run log');
if(oc('tjsrc')==='failure')APP('tajweed source','web/tajweed.json is not what tools/convert_tajweed.ps1 builds from the published source');if(oc('build')==='failure')APP('build','the app could not be built from web/');

/* ٣. اختبارات المزامنة وقواعد الأمان (ملفات TAP) */
const tap=(f,id,needsEmu)=>{const p=path.join(R,f+'.tap');
 if(!fs.existsSync(p)){if(oc(id)==='failure')(needsEmu?ENV:APP)(f,needsEmu?'the Firebase emulator did not start, so the tests never ran':'the test runner crashed before writing results');else if(oc(id)!=='success')note(f,`not run (step ${oc(id)})`);return}
 const t=fs.readFileSync(p,'utf8'),n=k=>(t.match(new RegExp(`^# ${k} (\\d+)`,'m'))||[])[1]||'?';note(f,`tests=${n('tests')} pass=${n('pass')} fail=${n('fail')} skipped=${n('skipped')}`);
 const L=t.split('\n');L.forEach((l,i)=>{if(/^\s*not ok /.test(l)){let j=i+1;const d=[];while(j<L.length&&!/^\s*(not )?ok /.test(L[j])&&!/^# /.test(L[j]))d.push(L[j++]);APP(f,l.trim().replace(/^not ok \d+ - /,'FAILED: '),d.join('\n'))}})};
tap('unit','unit',false);tap('data','data',false);tap('rules','rules',true);

/* ٤. اختبارات المتصفح */
const e=path.join(R,'e2e.json');
if(!fs.existsSync(e)){if(oc('e2e')==='failure')ENV('e2e','the browser or the emulator did not start, so the browser tests never ran');else if(oc('e2e')!=='success')note('e2e',`not run (step ${oc('e2e')})`)}
else{const r=JSON.parse(fs.readFileSync(e,'utf8')),s=r.stats||{};note('e2e',`passed=${s.expected} failed=${s.unexpected} flaky=${s.flaky} skipped=${s.skipped}`);
 const w=x=>{for(const p of x.suites||[])w(p);for(const sp of x.specs||[])for(const q of sp.tests){const st=q.results.map(z=>z.status).join(',');
  if(q.status==='unexpected')APP('e2e '+q.projectName,`${sp.title}: ${st}`,q.results.map(z=>(z.error&&(z.error.stack||z.error.message))||'').join('\n---\n'));else note('e2e '+q.projectName,`${sp.title}: ${st}`)}};w(r);
 if((r.errors||[]).length)ENV('e2e setup',`${r.errors.length} error(s) before the tests started`)}
if(fs.existsSync(path.join(R,'perf.txt')))for(const l of fs.readFileSync(path.join(R,'perf.txt'),'utf8').split('\n'))if(l.trim())note('performance',l);

/* الحكم النهائي */
const verdict=env?`ENVIRONMENT problem in ${env} place(s): the app was not fully tested. Re-run; this says nothing about the app.`:app?`APP problem in ${app} place(s): details in failures.md inside the test-results artifact.`:'All checks ran and passed.';
(env||app?err:note)('verdict',verdict);
md.splice(2,0,`**${verdict}**`,'');if(!env&&!app)md.push('No failures.');
fs.mkdirSync(R,{recursive:true});fs.writeFileSync(path.join(R,'failures.md'),md.join('\n'));
console.log(out.join('\n'));
if(app||env)process.exitCode=1;
