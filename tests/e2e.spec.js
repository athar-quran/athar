/* التطبيق الحقيقي + مكتبات Firebase الحقيقية + المحاكي الرسمي */
const{test,expect}=require('@playwright/test');
/* apis.google.com/js/gen_204: إحصاء ترسله مكتبة Google أحياناً، وسياسة الأمان عندنا تمنعه كما نريد. ليس خطأ في التطبيق */
const watch=p=>{const e=[];p.on('pageerror',x=>e.push('pageerror '+x.message));p.on('console',m=>{if(m.type()==='error'&&!/cdn\.islamic\.network|fonts\.g|net::ERR|apis\.google\.com\/js\/gen_204/.test(m.text()+(m.location().url||'')))e.push(m.text())});return e};
/* الصفحة جاهزة إذا ظهر فيها أي عنصر. (صفحة البحث تبدأ بخانة بحث فارغة بلا نص، فلا نشترط وجود نص) */
const ready=p=>expect(p.locator('#view > *').first()).toBeVisible({timeout:30000});
const state=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('athar.state')||'{}'));
/* نافذة Google في محاكي Auth (عند حذف الحساب): نختار الحساب بالبريد، وإن لم يظهر نضيفه */
async function popup(page,click,who){const[w]=await Promise.all([page.waitForEvent('popup'),click()]);await w.waitForLoadState();const mail=who+'@example.com',acc=w.getByText(mail).first();if(await acc.isVisible({timeout:8000}).catch(()=>false))await acc.click();else{await w.locator('#add-account-button').click();await w.locator('#email-input').fill(mail);await w.locator('#display-name-input').fill(who);await w.locator('#sign-in').click()}}
/* الدخول: المحاكي الرسمي يقبل هوية Google تجريبية بلا نافذة، فنختبر التطبيق نفسه لا شكل نافذة المحاكي */
const signIn=async(page,who)=>{await page.goto('/#profile');await expect(page.locator('#cIn')).toBeEnabled({timeout:30000});await page.evaluate(w=>firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({sub:w,email:w+'@example.com',email_verified:true,name:w}))),who);await expect(page.locator('#cSt')).toContainText('تمت المزامنة',{timeout:30000})};
test('pages open without errors or sideways scrolling',async({page})=>{const e=watch(page);await page.goto('/');await ready(page);for(const h of['home','goals','memorize','activity','badges','hist','errs','worship','profile','prefs','community','search','goal-new','reciters','recite','pray','tasbih','mem-manage','s18','s114']){await page.goto('/#'+h);await page.waitForTimeout(400);await ready(page);const o=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);expect(o,h).toBeLessThanOrEqual(1)}expect(e).toEqual([])});
test('policy pages',async({page})=>{for(const f of['privacy','terms','support','delete-account']){const r=await page.goto(`/${f}.html`);expect(r.status()).toBe(200);await expect(page.locator('h1')).toBeVisible();expect(await page.content()).not.toContain('{{')}});
test('works offline after first visit',async({page,context})=>{await page.goto('/');await ready(page);await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(async()=>{for(const k of await caches.keys()){const c=await caches.open(k);if(await c.match('tafsir.json'))return true}return false},null,{timeout:30000});await page.reload();await context.setOffline(true);await page.reload();await ready(page);await page.goto('/#s2');await ready(page)});
test('voice consent comes before the microphone',async({page})=>{await page.addInitScript(()=>{window.__n=0;window.SpeechRecognition=window.webkitSpeechRecognition=class{start(){window.__n++}stop(){}}});await page.goto('/#recite');await page.locator('#rgo').click();await page.locator('#rmic').click();await expect(page.locator('#vOk')).toBeVisible();expect(await page.evaluate(()=>window.__n)).toBe(0);await page.locator('#vNo').click();expect(await page.evaluate(()=>window.__n)).toBe(0);await page.locator('#rmic').click();await page.locator('#vOk').click();await expect.poll(()=>page.evaluate(()=>window.__n)).toBe(1)});
test('recite from anywhere finds the surah and follows',async({page})=>{const e=watch(page);await page.addInitScript(()=>{window.__n=0;window.SpeechRecognition=window.webkitSpeechRecognition=class{start(){window.__n++;window.__r=this}stop(){}}});
 const say=(t,fin)=>page.evaluate(([t,fin])=>{const x=[{transcript:t,confidence:.9}];x.isFinal=fin;window.__r.onresult({resultIndex:0,results:[x]})},[t,fin]);
 /* ننتظر ألوان التجويد قبل التسميع، لأن فحص الألوان تحت بحاجتها */
 await page.goto('/#p1');await ready(page);await expect(page.locator('#view .qa .tw').first()).toBeAttached({timeout:30000});
 await page.goto('/#recite');await page.locator('#rauto').click();await page.locator('#vOk').click();await expect(page.locator('#dSt')).toBeVisible();await expect.poll(()=>page.evaluate(()=>window.__n)).toBe(1);
 /* نص عادي بلا تشكيل كما يكتبه محرك الصوت، من وسط سورة الملك */
 await say('الذي خلق الموت والحياة ليبلوكم ايكم احسن عملا',false);await expect(page.locator('#rcp')).toBeVisible({timeout:10000});await expect(page).toHaveURL(/#p562/);
 expect(await page.evaluate(()=>window.__n)).toBe(1);await expect(page.locator('.rcq .w.ok')).toHaveCount(8);await expect(page.locator('.rcq.now')).toHaveCount(1);
 await say('الذي خلق الموت والحياة ليبلوكم ايكم احسن عملا وهو العزيز الغفور',true);await expect(page.locator('.rcq .w.ok')).toHaveCount(11);
 /* طبقة التسميع لا تغيّر ألوان التجويد: الحروف الملونة داخل كلمة صحيحة مرسومة (Highlight)، ولون الكلمة الصحيحة نفسه لون النص،
    والكلمة نص واحد غير مقسوم (حتى لا تنفصل حروفها في Safari). الكلمة بتتلون بانتقال ٠٫٢٥ ثانية، فبنعيد الفحص لحد ما يخلص */
 const colors=()=>page.evaluate(()=>{let inOk=0;for(let i=0;i<18;i++)for(const g of CSS.highlights.get('t'+i)||[])if(g.startContainer.parentElement.closest('.rcq .w.ok'))inOk++;
  return{inOk:inOk>0,ok:getComputedStyle(document.querySelector('.rcq .w.ok')).color,ink:getComputedStyle(document.querySelector('.rcq')).color,split:[...document.querySelectorAll('.rcq .w *')].some(x=>!x.classList.contains('tw')||x.childNodes.length!==1)}});
 await expect.poll(async()=>{const c=await colors();return[c.inOk,c.ok===c.ink,c.split]}).toEqual([true,true,false]);
 await page.locator('#rEnd').click();const st=await state(page),s=st.sessions[st.sessions.length-1];expect([s.s,s.from,s.okN]).toEqual([67,2,11]);expect(e).toEqual([])});
/* أخطاء الحفظ الجديدة: تقديم وتأخير، كلمة زائدة، آخر كلمة مسموعة، والانتقال لموضع آخر. كلام مكتوب بدل الميكروفون: يفحص المنطق لا التعرف على الصوت */
const fakeMic=async page=>{await page.addInitScript(()=>{window.__n=0;window.SpeechRecognition=window.webkitSpeechRecognition=class{start(){window.__n++;window.__r=this}stop(){}}})};
const sayF=(page,t)=>page.evaluate(t=>{const x=[{transcript:t,confidence:.9}];x.isFinal=true;window.__r.onresult({resultIndex:0,results:[x]})},t);
const startRec=async(page,h)=>{await page.goto('/#p1');await ready(page);await page.goto('/#'+h);await page.locator('#rmic').click();await page.locator('#vOk').click();await expect.poll(()=>page.evaluate(()=>window.__n)).toBe(1);await page.waitForTimeout(1500)};
test('recitation: swapped words, extra word, last heard word',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r1-1-7');
 await sayF(page,'بسم الله الرحمن الرحيم');await expect(page.locator('.rcq .w.ok')).toHaveCount(4);await expect(page.locator('.rcq .w.lh')).toHaveCount(1);
 await sayF(page,'الحمد رب لله العالمين');await expect(page.locator('#rmsg')).toContainText('قدّمت وأخّرت');await expect(page.locator('.rcq .w.bad')).toHaveCount(2);
 await sayF(page,'لله رب العالمين');await expect(page.locator('.rcq .w.bad')).toHaveCount(0);
 await sayF(page,'الرحمن الرحيم مالك يوم كثيرا الدين');await expect(page.locator('#rmsg')).toContainText('كلمة زائدة');await expect(page.locator('.rcq .w.xg')).toHaveCount(1);
 /* كلمة ليست من القرآن (تردد) وتكرار صحيح: لا خطأ */
 await sayF(page,'اياك نعبد يعني واياك نستعين اهدنا الصراط المستقيم اهدنا الصراط المستقيم');await expect(page.locator('.rcq .w.xg')).toHaveCount(1);
 await page.locator('#rEnd').click();const st=await state(page),s=st.sessions[st.sessions.length-1];expect(s.mistakes.map(m=>m.kind)).toEqual(['order','extra']);expect(e).toEqual([])});
test('recitation: moving to another surah is pointed out, not counted',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 await sayF(page,'تبارك الذي بيده الملك وهو على كل شيء قدير');await expect(page.locator('.rcq .w.ok')).toHaveCount(9);
 await sayF(page,'الحمد لله رب العالمين الرحمن الرحيم مالك يوم الدين');await expect(page.locator('#rmsg')).toContainText('انتقلت إلى');await expect(page.locator('#rmsg')).toContainText('آية ٢');
 await expect(page.locator('.rcq .w.bad')).toHaveCount(0);expect(e).toEqual([])});
test('recitation: stop button, red recording pill and listening states',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 const mic=page.locator('#rmic'),pill=page.locator('#rtime'),st=page.locator('#rstate');
 await expect(mic).toHaveAttribute('aria-pressed','true');await expect(mic.locator('svg rect')).toHaveCount(1);await expect(pill).toHaveClass(/\bon\b/);await expect(page.locator('#rtl')).toHaveText('يستمع');
 await page.evaluate(()=>{const x=[{transcript:'تبارك الذي بيده',confidence:.9}];x.isFinal=false;window.__r.onresult({resultIndex:0,results:[x]})});
 await expect(st).toHaveText('أسمعك…');await expect(st).toHaveText('أتحقق من الكلمات…');
 await sayF(page,'تبارك الذي بيده الملك');await expect(st).toContainText('أستمع إليك');await expect(page.locator('.rcq .w.ok')).toHaveCount(4);
 await mic.click();await expect(mic).toHaveAttribute('aria-pressed','false');await expect(pill).toHaveClass(/\boff\b/);await expect(page.locator('#rtl')).toHaveText('متوقف');await expect(st).toContainText('اضغط الميكروفون لتكمل');
 const t=await pill.locator('b').textContent();await page.waitForTimeout(1500);await expect(pill.locator('b')).toHaveText(t);
 await mic.click();if(await page.locator('#vOk').isVisible())await page.locator('#vOk').click();await expect(mic).toHaveAttribute('aria-pressed','true');
 await sayF(page,'وهو على كل شيء قدير');await expect(page.locator('.rcq .w.ok')).toHaveCount(9);expect(e).toEqual([])});
test('recitation: live ayah number in the header and turning pages while reciting',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-30');
 const ay=page.locator('#mAy');await expect(ay).toHaveCount(0);
 /* نص الآيات من quran.json نفسه بلا تشكيل، كما يرجعه محرك الصوت */
 const txt=await page.evaluate(async()=>{const Q=await fetch('quran.json').then(r=>r.json());const p=t=>t.normalize('NFD').replace(/\u0671/g,'\u0627').replace(/[\u064b-\u0653\u0656-\u065f\u0670\u06d6-\u06ed\u0640]/g,'').normalize('NFC');return Q.surahs[66].a.slice(0,13).map((x,i)=>{const t=p(x[0]);return i?t:t.split(' ').slice(4).join(' ')})});
 await sayF(page,txt[0]);await expect(ay).toHaveText('آية ٢');await expect(page).toHaveURL(/#p562$/);
 for(let i=1;i<12;i++)await sayF(page,txt[i]);await expect(ay).toHaveText('آية ١٣');await expect(page).toHaveURL(/#p563$/);
 await sayF(page,txt[12]);await expect(ay).toHaveText('آية ١٤');await expect(page.locator('.rcq .w.bad')).toHaveCount(0);
 await page.locator('#rEnd').click();await expect(ay).toHaveCount(0);expect(e).toEqual([])});
test('memorizing: real hiding, hidden basmala, hint that hides again, reveal after the ayah',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 const bsm=page.locator('.bsm[data-s="67"]'),hd=page.locator('.rcq .w.hd');
 await expect(bsm).toHaveClass(/\brch\b/);await expect(bsm).toHaveAttribute('aria-hidden','true');
 expect(await hd.count()).toBeGreaterThan(20);await expect(hd.first()).toHaveAttribute('aria-hidden','true');
 expect(await hd.first().evaluate(el=>getComputedStyle(el).userSelect)).toBe('none');
 /* تحديد الصفحة كلها ونسخها لا يكشف الكلمات المخفية */
 expect(await page.evaluate(()=>{const s=getSelection();s.selectAllChildren(document.querySelector('#view'));const t=s.toString().normalize('NFD').replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g,'');s.removeAllRanges();return ['تبرك','تبارك','بيده','قدير','الرحيم'].filter(w=>t.includes(w))})).toEqual([]);
 await page.evaluate(()=>{const x=[{transcript:'بسم الله الرحمن',confidence:.9}];x.isFinal=false;window.__r.onresult({resultIndex:0,results:[x]})});await expect(bsm).not.toHaveClass(/\brch\b/);
 await sayF(page,'بسم الله الرحمن الرحيم تبارك الذي');await expect(page.locator('.rcq .w.ok')).toHaveCount(2);
 await page.locator('#rPeek').click();await expect(page.locator('.rcq .w.hint')).toHaveCount(1);await expect(page.locator('.rcq .w.hint')).toHaveCount(0,{timeout:5000});
 await page.locator('#rMore').click();await page.locator('#mAyah').click();await expect(page.locator('#mAyah .tg')).toHaveClass(/\bon\b/);await page.evaluate(()=>closeSheet());
 await expect(page.locator('.rcq .w.okh')).toHaveCount(2);await sayF(page,'بيده');await expect(page.locator('.rcq .w.okh')).toHaveCount(3);await expect(page.locator('.rcq .w.ok')).toHaveCount(0);
 await sayF(page,'الملك وهو على كل شيء قدير');await expect(page.locator('.rcq .w.ok')).toHaveCount(9);await expect(page.locator('.rcq .w.okh')).toHaveCount(0);
 await page.locator('#rEnd').click();await expect(page.locator('.bsm.rch')).toHaveCount(0);await expect(page.locator('.w.hd')).toHaveCount(0);expect(e).toEqual([])});
test('memorization mistakes: swap with attached waw, forgotten word, repeat and early stop are notes',async({page})=>{const e=watch(page);await fakeMic(page);await startRec(page,'r67-1-5');
 await sayF(page,'تبارك الذي بيده الملك وهو على كل شيء قدير');await expect(page.locator('.rcq .w.ok')).toHaveCount(9);
 /* «الموت والحياة» بعكس الترتيب، والواو انتقلت */
 await sayF(page,'الذي خلق الحياة الموت');await expect(page.locator('#rmsg')).toContainText('قدّمت وأخّرت');await expect(page.locator('#rmsg')).toContainText('الحياة الموت');await expect(page.locator('.rcq .w.bad')).toHaveCount(2);
 await sayF(page,'الموت والحياة ليبلوكم ايكم احسن عملا وهو العزيز الغفور');await expect(page.locator('.rcq .w.bad')).toHaveCount(0);
 /* تكرار للتثبيت: ملاحظة لا خطأ */
 await sayF(page,'العزيز الغفور الذي خلق سبع');await expect(page.locator('.rcq .w.bad')).toHaveCount(0);
 /* تلميح = كلمة منسية */
 await page.locator('#rPeek').click();await sayF(page,'سماوات طباقا');
 await page.locator('#rErr').click();const sh=page.locator('#sheetRoot');await expect(sh).toContainText('تقديم وتأخير');await expect(sh).toContainText('منسية');await expect(sh).toContainText('كرّرت');await expect(sh).toContainText('لا تُحسب أخطاء');
 await page.evaluate(()=>closeSheet());await page.locator('#rEnd').click();
 await expect(sh).toContainText('نسيت كلمة (طلبت تلميحاً)');await expect(sh).toContainText('قرأت:');await expect(sh).toContainText('قبل نهاية المقطع');
 const last=await page.evaluate(()=>{const st=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/\.state$/.test(k))));return st.sessions[st.sessions.length-1]});
 expect(last.mistakes.filter(m=>!m.rm).map(m=>m.kind)).toEqual(['order','forgot']);expect(last.notes.map(n=>n.kind).sort()).toEqual(['rep','stop']);expect(e).toEqual([])});
/* ===== المصحف: كل الصفحات، النص، الترتيب، ألوان التجويد ===== */
const tjReady=p=>expect(p.locator('#view .qa .tw').first()).toBeAttached({timeout:30000});
test('all 604 Mushaf pages: ayah order, source text and every tajweed colour',async({page})=>{const e=watch(page);await page.goto('/#p1');await ready(page);await tjReady(page);
 const r=await page.evaluate(async()=>{const [Q,H,T]=await Promise.all(['quran.json','hafs.json','tajweed.json'].map(f=>fetch(f).then(x=>x.json())));
  const P={};Q.surahs.forEach(s=>s.a.forEach((x,i)=>(P[x[2]]=P[x[2]]||[]).push([s.n,i+1])));const bad=[];let ay=0,chars=0;const used=new Set();
  /* الألوان مرسومة بـ CSS Custom Highlight API: نقرأ مواضعها من CSS.highlights ونقارنها بالبيانات حرفاً حرفاً */
  const off=(qa,node,o)=>{let p=0;const w=document.createTreeWalker(qa,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){if(n===node)return p+o;p+=n.data.length}return -1};
  for(let p=1;p<=604;p++){vPage(p);tjPaint();const q=[...document.querySelectorAll('#view .qa')],exp=P[p];if(!exp||q.length!==exp.length){bad.push('ayah count, page '+p);continue}
   const got=new Map(q.map(el=>[el,new Array(el.textContent.length).fill(-1)]));
   for(let r=0;r<18;r++)for(const g of CSS.highlights.get('t'+r)){const qa=g.startContainer.parentElement.closest('.qa');if(!got.has(qa))continue;const s0=off(qa,g.startContainer,g.startOffset),e0=off(qa,g.endContainer,g.endOffset);for(let k=s0;k<e0;k++)got.get(qa)[k]=r;used.add(r)}
   q.forEach((el,i)=>{const s=+el.dataset.s,a=+el.dataset.a;ay++;if(s!==exp[i][0]||a!==exp[i][1])bad.push('order, page '+p);const src=H.t[s-1][a-1];
    if(!el.textContent.trim())bad.push('empty '+s+':'+a);if(el.textContent!==src)bad.push('text '+s+':'+a);
    /* لا عنصر داخل الكلمة: كل كلمة ملونة <span class="tw"> فيه نص واحد */
    if([...el.querySelectorAll('*')].some(x=>!x.classList.contains('tw')||x.childNodes.length!==1||x.firstChild.nodeType!==3))bad.push('split word '+s+':'+a);
    const want=new Array(src.length).fill(-1),r=T.t[s-1][a-1];for(let k=0;k+2<r.length;k+=3)for(let c=r[k+1];c<r[k+2];c++)want[c]=r[k];
    const g=got.get(el);for(let k=0;k<src.length;k++){if(!/\s/.test(src[k])&&want[k]!==g[k])bad.push('colour '+s+':'+a+'@'+k);chars++}})}
  /* الخط المعروض هو خط حفص من المجمع، لا خط بديل */
  const ff=getComputedStyle(document.querySelector('#view .qtext')).fontFamily,font=document.fonts.check('26px "KFGQPC Hafs"');
  return{ay,chars,rules:used.size,bad:bad.slice(0,20),ff,font}});
 expect(r.bad).toEqual([]);expect(r.ay).toBe(6236);expect(r.rules).toBe(18);expect(r.chars).toBeGreaterThan(690000);expect(r.ff).toContain('KFGQPC Hafs');expect(r.font).toBe(true);expect(e).toEqual([])});
test('Mushaf: header numbers, sajda mark, turning pages, go to surah and ayah, zoom, legend and toggle',async({page})=>{const e=watch(page);
 await page.goto('/#p176');await ready(page);await tjReady(page);
 await expect(page.locator('.phead')).toContainText('الجزء ٩');await expect(page.locator('.sjd')).toHaveCount(1);
 await page.keyboard.press('ArrowLeft');await expect(page).toHaveURL(/#p177$/);await page.keyboard.press('ArrowRight');await expect(page).toHaveURL(/#p176$/);
 await page.locator('#pNext').click();await expect(page).toHaveURL(/#p177$/);await page.locator('#pPrev').click();await expect(page).toHaveURL(/#p176$/);
 await page.locator('#mIdx').click();await page.locator('#ixS').selectOption('18');await page.locator('#ixA').fill('10');await page.locator('#ixSA').click();
 await expect(page).toHaveURL(/#s18-10$/);await expect(page.locator('.qa[data-s="18"][data-a="10"]')).toHaveClass(/sel/);
 /* أكبر خط وأصغر شاشة: لا تمرير جانبي */
 for(const w of[320,1366]){await page.setViewportSize({width:w,height:900});await page.evaluate(()=>document.documentElement.style.setProperty('--qs','44px'));await page.waitForTimeout(200);expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),'width '+w).toBeLessThanOrEqual(1)}
 await page.locator('#dTj').click();await expect(page.locator('.tjr')).toHaveCount(18);await expect(page.locator('.tjr .tjx').first()).toBeVisible();
 await page.locator('#tjT').click();await expect(page.locator('#view .qa .tw')).toHaveCount(0);expect((await state(page)).prefs.tj).toBe(false);
 await page.locator('#dTj').click();await page.locator('#tjT').click();await tjReady(page);expect(e).toEqual([])});test('sign in, sync to a second device, sign out, delete account',async({browser},info)=>{const who='reader-'+info.project.name+Date.now(),A=await browser.newContext(),B=await browser.newContext(),a=await A.newPage(),b=await B.newPage(),e=watch(a);
 await a.goto('/');await ready(a);await a.getByLabel('إشارة مرجعية').first().click();expect((await state(a)).marks.length).toBe(1);
 await signIn(a,who);await signIn(b,who);expect((await state(b)).marks).toEqual((await state(a)).marks);
 await b.goto('/#group-new');await b.locator('#gn').fill('اختبار');await b.locator('#gab').fill('وصف');await b.locator('#gemo').click();await b.locator('[data-e]').first().click();await b.locator('#gsv').click();await expect(b.locator('#gIn')).toBeVisible({timeout:20000});
 await b.goto('/#profile');await b.locator('#cGo').click();await expect(b.locator('#cSt')).toContainText('تمت المزامنة');await a.goto('/#profile');await a.locator('#cGo').click();await expect.poll(async()=>(await state(a)).groups.length,{timeout:20000}).toBe(1);
 await b.locator('#cOut').click();await b.getByRole('button',{name:'نعم'}).click();await expect.poll(async()=>(await state(b)).marks.length).toBe(0);
 await a.locator('#cDel').click();await popup(a,()=>a.locator('#cDelOk').click(),who);await expect(a).toHaveURL(/#home/,{timeout:30000});expect((await state(a)).marks).toEqual([]);
 const left=await (await a.request.get('http://127.0.0.1:8080/v1/projects/demo-athar/databases/(default)/documents/groups',{headers:{Authorization:'Bearer owner'}})).json();expect((left.documents||[]).length).toBe(0);
 const us=await (await a.request.get('http://127.0.0.1:8080/v1/projects/demo-athar/databases/(default)/documents/users?showMissing=true',{headers:{Authorization:'Bearer owner'}})).json();expect((us.documents||[]).length).toBe(0);expect(e).toEqual([]);await A.close();await B.close()});
test('start time and memory',async({page},info)=>{const t=Date.now();await page.goto('/');await ready(page);const ms=Date.now()-t,c=await page.context().newCDPSession(page);await c.send('HeapProfiler.collectGarbage');const mb=(await c.send('Runtime.getHeapUsage')).usedSize/1048576;require('fs').appendFileSync(require('path').join(__dirname,'../test-results/perf.txt'),`${info.project.name}: first page ${ms} ms, memory ${mb.toFixed(1)} MB\n`);expect(ms).toBeLessThan(10000);expect(mb).toBeLessThan(200)});
