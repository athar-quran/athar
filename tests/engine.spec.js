/* محرك التلاوة. القسم الأول: المنطق بكلام مكتوب بدل الميكروفون. القسم الثاني: النموذج الحقيقي وصوت قارئ حقيقي في متصفح حقيقي.
   القسم الثاني يحتاج: node tools/fetch_model.js out/asr --audio ، ويُتخطى (ويظهر أنه متخطى) إن لم تكن الملفات موجودة. */
const{test,expect}=require('@playwright/test'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),MODEL=path.join(root,'out/asr',require('../web/asr/model.json').url),AUD=require('./data/audio.json').files.map(f=>path.join(root,'test-results/audio',f.name));
const watch=p=>{const e=[];p.on('pageerror',x=>e.push('pageerror '+x.message));p.on('console',m=>{if(m.type()==='error'&&!/cdn\.islamic\.network|fonts\.g|net::ERR/.test(m.text()+(m.location().url||'')))e.push(m.text())});return e};
const state=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('athar.state')||'{}')),ready=p=>expect(p.locator('#view > *').first()).toBeVisible({timeout:30000});
const fakeMic=p=>p.addInitScript(()=>{window.__n=0;window.SpeechRecognition=window.webkitSpeechRecognition=class{start(){window.__n++;window.__r=this}stop(){}}});
const say=(p,t)=>p.evaluate(t=>{const x=[{transcript:t,confidence:.9}];x.isFinal=true;window.__r.onresult({resultIndex:0,results:[x]})},t);
const startRec=async(p,h)=>{await p.goto('/#p1');await ready(p);await p.goto('/#'+h);await p.locator('#rmic').click();await p.locator('#vOk').click();await expect.poll(()=>p.evaluate(()=>window.__n)).toBe(1);await p.waitForTimeout(1500)};

test('following continues after a mistake, and correct words after it are not blamed',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 await say(page,'تبارك الذي بيده الكتاب وهو على كل شيء قدير');
 await expect(page.locator('.rcq .w.ok')).toHaveCount(8);await expect(page.locator('.rcq .w.bad')).toHaveCount(1);await expect(page.locator('.rcq .w.bad')).toContainText('ٱلۡمُلۡكُ');
 await say(page,'الذي خلق الموت والحياة ليبلوكم ايكم احسن عملا');await expect(page.locator('.rcq .w.ok')).toHaveCount(16);
 await page.locator('#rEnd').click();const st=await state(page),s=st.sessions[st.sessions.length-1];expect(s.mistakes.map(m=>[m.kind,m.a])).toEqual([['wrong',1]]);expect(e).toEqual([])});
test('another surah than the open one: moves there by itself only when nothing was read here',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r1-1-7');
 await say(page,'اذا جاء نصر الله والفتح ورايت الناس يدخلون في دين الله افواجا');
 await expect(page).toHaveURL(/#p603$/);await expect(page.locator('.rcq .w.bad')).toHaveCount(0);await expect.poll(()=>page.locator('.rcq .w.ok').count()).toBeGreaterThanOrEqual(12);
 await page.locator('#rEnd').click();const st=await state(page);expect(st.sessions.length).toBe(1);expect([st.sessions[0].s,st.sessions[0].mistakes.length]).toEqual([110,0]);expect(e).toEqual([])});
test('ayahs to review: appear after an uncorrected mistake, and leave once read correctly',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 await say(page,'تبارك الذي بيده الكتاب وهو على كل شيء قدير الذي خلق الموت والحياة');await page.locator('#rEnd').click();await page.goto('/#errs');await expect(page.locator('.wk')).toHaveCount(1);await expect(page.locator('.wk')).toContainText('آية ١');await expect(page.locator('.stat .grn').first()).toHaveText(/^[٠-٩٫.]+٪$/);
 await page.locator('.wk a').click();await page.locator('#rmic').click();if(await page.locator('#vOk').isVisible())await page.locator('#vOk').click();await page.waitForTimeout(1200);await say(page,'تبارك الذي بيده الملك وهو على كل شيء قدير');
 await expect.poll(async()=>Object.keys((await state(page)).errs?.['67']||{}).length).toBe(0);await page.goto('/#errs');await expect(page.locator('.wk')).toHaveCount(0);expect(e).toEqual([])});
test.describe('live text of the ATHAR engine',()=>{test.use({bypassCSP:true,serviceWorkers:'block'});
/* متغيرات التطبيق مغلقة على الصفحة، فنفتح للاختبار نافذة عليها: محرك أثر مختار، والكلام يصل كما يصل منه */
test('live text that drops a word for a moment does not hide swapped words',async({page})=>{const e=watch(page);await fakeMic(page);
 await page.route(u=>u.pathname==='/',async r=>{const h=fs.readFileSync(path.join(root,'out/index.html'),'utf8'),i=h.lastIndexOf('}\n</script>');expect(i).toBeGreaterThan(0);await r.fulfill({contentType:'text/html; charset=utf-8',body:h.slice(0,i)+'window.__ev=c=>eval(c);'+h.slice(i)})});
 await startRec(page,'r15-52-52');
 const on=await page.evaluate(()=>window.__ev(`(()=>{S.prefs.asr='quran';if(!aeOn())return false;for(const t of['اذ دخلوا عليه فقالوا','اذ دخلوا عليه فقالوا قال سلما','سلما انل','فقالوا قال سلما انا منكم'])partialText(t,false,[]);handleText('فقالوا قال سلما',.9,[],false,[]);handleText('انا منكم وجلون',.9,[],false,[]);return true})()`));expect(on).toBe(true);
 await page.locator('#rEnd').click();const st=await state(page);expect(st.sessions[0].mistakes.map(m=>[m.kind,m.a])).toEqual([['order',52]]);expect(e).toEqual([])})});
test('an unclear start never jumps',async({page})=>{await fakeMic(page);await startRec(page,'r1-1-7');await say(page,'قال ان الله');await page.waitForTimeout(800);await expect(page).toHaveURL(/#p1$|#r1-1-7$/);await expect(page.locator('#rHop')).toHaveCount(0)});
test('an interrupted session can be continued with its words and mistakes',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 await say(page,'تبارك الذي بيده الملك وهو على كل شيء قدير');await expect(page.locator('.rcq .w.ok')).toHaveCount(9);
 await page.reload();await ready(page);await page.goto('/#recite');await page.locator('#rsvGo').click();await expect(page.locator('.rcq .w.ok')).toHaveCount(9);
 await page.goto('/#home');await ready(page);expect(e).toEqual([])});

/* ===== النموذج الحقيقي ===== */
const have=[MODEL,...AUD].every(f=>fs.existsSync(f));
test.describe('real model, real recitation',()=>{test.use({serviceWorkers:'block'});test.skip(!have,'model or audio not fetched');
 /* الميكروفون: ملفات القارئ متتابعة تُشغّل في زمنها الطبيعي بدل المايك، وكل ما بعدها هو التطبيق نفسه */
 const mic=async page=>{await page.route('**/__t/*',r=>r.fulfill({contentType:'audio/mpeg',body:fs.readFileSync(AUD[+r.request().url().split('/').pop()])}));
  await page.addInitScript(n=>{navigator.mediaDevices.getUserMedia=async()=>{const c=new AudioContext(),d=c.createMediaStreamDestination();await c.resume();let t=c.currentTime+.8;
   for(let i=0;i<n;i++){const b=await c.decodeAudioData(await(await fetch('/__t/'+i)).arrayBuffer()),s=c.createBufferSource();s.buffer=b;s.connect(d);s.start(Math.max(t,c.currentTime+.1));t=Math.max(t,c.currentTime+.1)+b.duration+.3}return d.stream}},AUD.length)};
 test('An-Nasr is heard while Al-Fatihah is open: finds it, follows all of it, reports no mistake',async({page},info)=>{test.skip(info.project.name!=='phone','once is enough');test.setTimeout(150000);
  const e=watch(page);await mic(page);await page.goto('/#recite');await page.locator('#aeGet').click();await expect(page.locator('#aeDel')).toBeVisible({timeout:60000});
  /* الموافقة السابقة لا تكفي: محرك جديد، شرح جديد. لا طلب خارج موقع التطبيق أثناء التلاوة */
  const out=[];page.on('request',r=>{if(!/^(http:\/\/127\.0\.0\.1:5000|blob:|data:)/.test(r.url()))out.push(r.url())});page.on('request',r=>{if(r.method()!=='GET')out.push(r.method()+' '+r.url())});
  await page.goto('/#r1-1-7');await page.locator('#rmic').click();await page.locator('#vOk').click();
  await expect(page).toHaveURL(/#p603$/,{timeout:40000});await expect(page.locator('.rcq .w.ok')).toHaveCount(19,{timeout:60000});await expect(page.locator('.rcq .w.bad')).toHaveCount(0);
  if(await page.locator('#rEnd').isVisible())await page.locator('#rEnd').click();await page.waitForTimeout(1500);
  const st=await state(page),s=st.sessions[st.sessions.length-1];expect([s.s,s.from,s.to,s.okN,s.mistakes.length]).toEqual([110,1,3,19,0]);
  expect(out.filter(u=>!/fonts\.g/.test(u))).toEqual([]);expect(e).toEqual([])});
 test('a damaged model file is refused and the device service stays',async({page},info)=>{test.skip(info.project.name!=='phone','once is enough');await page.context().route('**/*.onnx',r=>{const b=Buffer.from(fs.readFileSync(MODEL));b[1000]^=1;r.fulfill({body:b,contentType:'application/octet-stream'})});
  await page.goto('/#recite');await page.locator('#aeGet').click();await expect(page.locator('#aeS')).toContainText('غير سليم',{timeout:60000});expect((await state(page)).prefs?.asr||'').toBe('')})});
