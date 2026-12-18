/* ملخص نتائج الاختبارات.
   المستودع عام، فما يُكتب هنا يراه أي أحد. لذلك نكتب أسماء الاختبارات وحالتها وأعدادها فقط، ولا نكتب نص الخطأ.
   نص الخطأ الكامل في سجل الفحص. في مستودع عام يستطيع أي مستخدم GitHub مسجّل قراءته، لذلك لا يحوي الفحص أي سر،
   وبيانات الاختبار كلها وهمية (محاكي Firebase وحسابات example.com). */
const fs=require('fs'),out=[],note=(t,m)=>out.push(`::notice title=${t}::${clean(m)}`),err=(t,m)=>out.push(`::error title=${t}::${clean(m)}`);
/* حتى أسماء الاختبارات تمر على المرشح: لا بريد، ولا رموز طويلة، ولا عناوين خارجية */
const clean=s=>String(s).replace(/\x1b\[[0-9;]*m/g,'').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,'<email>').replace(/Bearer\s+\S+/gi,'Bearer <hidden>').replace(/[A-Za-z0-9_\-]{24,}/g,'<id>').replace(/https?:\/\/(?!127\.0\.0\.1|localhost)\S+/g,'<url>').replace(/[\r\n]+/g,' ').slice(0,300);
for(const f of['unit','rules']){const p=`test-results/${f}.tap`;if(!fs.existsSync(p)){err(f,'no result file: the step did not run');continue}
 const t=fs.readFileSync(p,'utf8'),n=k=>(t.match(new RegExp(`^# ${k} (\\d+)`,'m'))||[])[1]||'?';note(f,`tests=${n('tests')} pass=${n('pass')} fail=${n('fail')} skipped=${n('skipped')}`);
 for(const l of t.split('\n'))if(/^\s*not ok /.test(l))err(f,l.trim().replace(/^not ok \d+ - /,'FAILED: '))}
const e='test-results/e2e.json';
if(!fs.existsSync(e))err('e2e','no result file: the step did not run (often the emulator or the browser did not start)');
else{const r=JSON.parse(fs.readFileSync(e,'utf8')),s=r.stats||{};note('e2e',`passed=${s.expected} failed=${s.unexpected} flaky=${s.flaky} skipped=${s.skipped}`);
 const w=x=>{for(const p of x.suites||[])w(p);for(const sp of x.specs||[])for(const q of sp.tests){const st=q.results.map(z=>z.status).join(',');(q.status==='unexpected'?err:note)('e2e '+q.projectName,`${sp.title}: ${st}`)}};w(r);
 if((r.errors||[]).length)err('e2e',`${r.errors.length} error(s) outside the tests (setup). Details are in the run log.`)}
if(fs.existsSync('test-results/perf.txt'))for(const l of fs.readFileSync('test-results/perf.txt','utf8').split('\n'))if(l.trim())note('performance',l);
console.log(out.join('\n'));
