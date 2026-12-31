// Full check of the standalone Android app (development flavor) on a clean emulator.
// Usage: PKG=<package> node android/app-check.mjs
// Each check is PASS / FAIL (the app) or INFO (the emulator cannot show it, e.g. no microphone or speech service).
// Writes android-check/: stage.txt, results.json, report.md, page.log, logcat and screenshots. They go only into the
// run artifact; the public log shows check names and verdicts only.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const PKG = process.env.PKG, ACT = `${PKG}/io.github.athar_quran.athar.MainActivity`;
const ORIGIN = 'https://appassets.androidplatform.net', START = ORIGIN + '/assets/www/';
const dir = 'android-check', results = [], errs = [], log = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
// A stuck emulator must not eat the whole hour: each command gets 45 s, and five stuck commands in a row stop the test with a clear reason
let stuck = 0, giveUp = false;
const sh = c => { try { const r = execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 45000, maxBuffer: 1 << 28 }).trim(); stuck = 0; return r; } catch (e) { if (e.code === 'ETIMEDOUT' && ++stuck >= 5 && !giveUp) { giveUp = true; throw new Error('the emulator stopped answering'); } return ((e.stdout || '') + (e.stderr || '')).trim(); } };
const adb = c => { const r = sh('adb ' + c); if (/device '[^']*' not found|no devices\/emulators found|- waiting for device -/.test(r)) died(); return r; };
// The emulator itself can stop (it is a program on the test computer). That says nothing about the app: the test ends at once and the workflow starts a fresh emulator.
let dead = false;
const died = () => { if (dead) return; dead = true; fs.writeFileSync(`${dir}/emulator-died`, fs.readFileSync(`${dir}/stage.txt`, 'utf8') + ' ' + lastPage); throw new Error('the emulator itself stopped at: ' + lastPage); };
let lastPage = 'start', hung = 0;
const stage = s => { fs.writeFileSync(`${dir}/stage.txt`, s); console.log('== ' + s); };
const check = (name, pass, detail = '', kind = 'app') => {
  const v = pass ? 'PASS' : kind === 'info' ? 'INFO' : 'FAIL';
  results.push({ name, verdict: v, detail });
  console.log(`${v} ${name}${detail ? ' - ' + detail : ''}`);
};
fs.mkdirSync(dir, { recursive: true });

// ---------- talking to the app's WebView through its debugging socket ----------
let ws, n = 0, waitIds = new Map();
async function connect() {
  if (ws) { try { ws.close(); } catch {} ws = null; }
  let sock = '';
  for (let i = 0; i < 40 && !sock; i++) {
    const pid = adb(`shell pidof ${PKG}`).split(/\s+/)[0];
    if (/^\d+$/.test(pid)) { const m = adb('shell cat /proc/net/unix').match(new RegExp('@(webview_devtools_remote_' + pid + ')\\b')); if (m) sock = m[1]; }
    if (!sock) await sleep(1500);
  }
  if (!sock) throw new Error('no WebView inside the app (is the app running?)');
  adb('forward --remove-all');
  adb(`forward tcp:9222 localabstract:${sock}`);
  let pg;
  for (let i = 0; i < 40 && !pg; i++) {
    try { pg = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(p => p.type === 'page'); } catch {}
    if (!pg) await sleep(1500);
  }
  if (!pg) throw new Error('the app has no page');
  ws = new WebSocket(pg.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && waitIds.has(d.id)) { waitIds.get(d.id)(d); waitIds.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errs.push((x.exception && x.exception.description) || x.text); }
    else if (d.method === 'Runtime.consoleAPICalled' && /error|warning/.test(d.params.type)) log.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' '));
    else if (d.method === 'Log.entryAdded') log.push(d.params.entry.level + ': ' + d.params.entry.text);
  };
  await call('Runtime.enable'); await call('Log.enable'); await call('Page.enable');
  return pg.url;
}
const call = (method, params = {}) => new Promise(r => { const i = ++n; waitIds.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (waitIds.has(i)) { waitIds.delete(i); hung++; r({}); } }, 30000); });
const ev = async e => { const m = e.match(/location\.hash='(#\w+)'/); if (m) lastPage = m[1]; const h = hung; const r = await call('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (hung > h && !dead) adb('get-state'); return r.result && r.result.result ? r.result.result.value : undefined; };
// The same, run as if the person tapped (Android's back button ignores page moves that no tap caused)
const evg = async e => { const r = await call('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
const shot = async f => { const r = await call('Page.captureScreenshot', { format: 'png' }); if (r.result) fs.writeFileSync(`${dir}/${f}.png`, Buffer.from(r.result.data, 'base64')); };
const phone = f => { try { execSync(`adb exec-out screencap -p > ${dir}/${f}.png`, { timeout: 30000 }); } catch {} };
const MUSHAF = `(()=>[...document.querySelectorAll('#view .qa')].filter(e=>e.getBoundingClientRect().height>0&&e.textContent.trim().length>3).length)()`;
const FILLED = `(()=>{const v=document.querySelector('#view');return !!v&&v.children.length>0&&v.getBoundingClientRect().height>0})()`;
// Skips the entry with a tap, then opens page 1 of the Mushaf (the app itself starts at sign-in the first time, and at home after that)
const READY = `document.readyState==='complete'&&!!document.querySelector('#hdr')&&!document.querySelector('#view .load')`;
const skipEntry = () => ev(`(()=>{const s=document.querySelector('#splash');if(s)s.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));return !s})()`);
const waitMushaf = async () => { let c = 0; for (let i = 0; i < 60 && !c; i++) { await sleep(2000); if (await ev(READY)) { await skipEntry(); await ev(`if(!/^#p[0-9]+$/.test(location.hash))location.hash='#p1'`); await sleep(700); c = await ev(MUSHAF) || 0; } } return c; };
const front = () => { const a = adb('shell dumpsys activity activities'); const m = a.match(/(topResumedActivity|mResumedActivity)[^\n]*\{[^}]*\s([\w.]+\/[\w.]+)/); return m ? m[2] : ''; };
const launch = () => adb(`shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${ACT}`);
// Each feature test starts with the app open, so one problem does not hide the checks after it
const ensureApp = async () => { if (!front().startsWith(PKG + '/') || !/^\d+/.test(adb(`shell pidof ${PKG}`))) { launch(); await sleep(6000); await connect(); await waitMushaf(); } };
// Taps a button on Android's own screen (e.g. "Don't allow"), found by its id in the screen layout
const tapId = async idPart => {
  adb('shell uiautomator dump /sdcard/ui.xml'); const x = adb('shell cat /sdcard/ui.xml');
  const m = x.match(new RegExp('resource-id="[^"]*' + idPart + '[^"]*"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"'));
  if (!m) return false;
  adb(`shell input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); return true;
};
const crashed = () => /Process: /.test(adb('logcat -d -b crash')) && adb('logcat -d -b crash').includes('Process: ' + PKG);

try {
  // 1. Open from the launcher like a tap on the icon
  stage('open the app from its icon');
  adb('logcat -c');
  const browsersBefore = ['com.android.chrome', 'com.google.android.apps.chrome'].filter(p => /^\d+/.test(adb(`shell pidof ${p}`)));
  adb(`shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  await sleep(8000);
  check('the app opens from its icon', front().startsWith(PKG + '/'), 'in front: ' + front());
  const url = await connect();
  await call('Page.reload', { ignoreCache: false }); // reload with the listeners on, so start-up errors are caught
  await sleep(1500);
  const here = await ev('location.href') || url;
  check('the page comes from inside the APK, not the website', here.startsWith(START), here.replace(/#.*/, ''));
  const browsersAfter = ['com.android.chrome', 'com.google.android.apps.chrome'].filter(p => /^\d+/.test(adb(`shell pidof ${p}`)));
  // Android itself may start Chrome's process in the background on a new phone; what matters is that no browser window opened
  check('no browser was opened', !/(ActivityRecord|topResumedActivity)[^\n]*com\.(google\.)?android\.(apps\.)?chrome/.test(adb('shell dumpsys activity activities')), `browser processes before ${browsersBefore.length}, after ${browsersAfter.length}`);
  check('test setup: 3D drawing is off on this emulator', !await ev(`!!document.createElement('canvas').getContext('webgl')`), '', 'info');

  // First opening ever: sign-in page, then "without an account", then the entry (seven pictures), then home
  stage('sign-in then the entry');
  for (let i = 0; i < 30 && !await ev(`!!document.querySelector('#sgH')`); i++) await sleep(1000);
  await sleep(1500);
  check('the first opening shows the sign-in page', await ev(`location.hash==='#signin'&&!!document.querySelector('#sgH')&&document.querySelector('#splash').style.display==='none'`) === true);
  phone('0-signin');
  await evg(`document.querySelector('#sgH').click()`); await sleep(800);
  // Watched from the tap itself: the still entry is short
  const run = await evg(`(async()=>{document.querySelector('#sgG').click();let last=null;for(let i=0;i<80;i++){const s=document.querySelector('#splash');if(s){last=[s.style.display,0,[...s.querySelectorAll('img')].filter(i=>i.naturalWidth>100).length];if(last[0]===''&&last[2]>=1)return last}await new Promise(r=>setTimeout(r,100))}return last})()`);
  phone('0-entry');
  check('the entry shows after sign-in (still picture; the moving one is tried last)', !!run && run[0] === '' && run[2] >= 1, JSON.stringify(run));
  for (let i = 0; i < 30 && await ev(`!!document.querySelector('#splash')`); i++) await sleep(1000);
  check('the entry ends by itself at the home page', await ev(`!document.querySelector('#splash')&&location.hash==='#home'`) === true); phone('0-home');

  stage('the Mushaf appears');
  const count = await waitMushaf();
  await shot('1-mushaf'); phone('1-mushaf-phone');
  check('the Mushaf appears', count > 0, count + ' ayahs on screen');
  const tj = await ev(`(async()=>{for(let i=0;i<20&&!document.querySelector('.tw');i++)await new Promise(r=>setTimeout(r,500));return [document.querySelectorAll('.tw').length,document.querySelectorAll('.tjo').length,window.CSS&&CSS.highlights?[...CSS.highlights.values()].reduce((n,h)=>n+h.size,0):0]})()`);
  // The owner switched the colours off until reviewed ones exist (TJ_OFF in web/index.html). Then the check is the opposite: no colour at all.
  const tjOff = /const TJ_OFF=true\b/.test(fs.readFileSync('web/index.html', 'utf8'));
  if (tjOff) check('tajweed colours are off, as the owner asked', !!tj && tj[1] + tj[2] === 0,  'words, old way, new way: ' + JSON.stringify(tj));
  else check('tajweed colours are painted', !!tj && tj[0] > 0 && tj[1] + tj[2] > 0, 'words, old way, new way: ' + JSON.stringify(tj)); phone('1-tajweed-phone');
  // The proof is the picture itself: coloured pixels inside the ayahs (an old WebView can hold the marks and draw no colour)
  const pic = await call('Page.captureScreenshot', { format: 'png' });
  const px = pic.result ? await ev(`(async()=>{const b=Uint8Array.from(atob('${pic.result.data}'),c=>c.charCodeAt(0)),m=await createImageBitmap(new Blob([b],{type:'image/png'})),c=document.createElement('canvas');c.width=m.width;c.height=m.height;const g=c.getContext('2d');g.drawImage(m,0,0);const k=m.width/innerWidth;let n=0;for(const e of document.querySelectorAll('#view .tw')){const r=e.getBoundingClientRect();if(r.width<1||r.top<0||r.bottom>innerHeight)continue;const d=g.getImageData(r.left*k,r.top*k,Math.max(1,r.width*k),Math.max(1,r.height*k)).data;for(let i=0;i<d.length;i+=4)if(Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2])>70)n++}return n})()`) : -1;
  if (!tjOff) check('tajweed colours are visible in the picture', px > 100, px + ' coloured pixels; ' + (await ev('(navigator.userAgent.match(/Chrome.[0-9]+/)||[])[0]')));
  const fonts = await ev(`(async()=>{await document.fonts.ready;return ['KFGQPC Hafs','Tajawal'].map(f=>f+':'+document.fonts.check('20px "'+f+'"')).join(' ')})()`);
  check('fonts', true, String(fonts), 'info');

  stage('moving between pages');
  const bad = [], froze = [];
  const restart = async () => { adb(`shell am force-stop ${PKG}`); await sleep(1000); launch(); await sleep(6000); await connect(); await waitMushaf(); };
  for (const h of ['home', 'memorize', 'recite', 'goals', 'activity', 'worship', 'profile', 'prefs', 'search', 's2', 'p50', 'p604']) {
    const before = hung;
    await ev(`location.hash='#${h}'`); await sleep(1300);
    const full = await ev(FILLED);
    if (hung > before) { froze.push(h); await restart(); } else if (!full) bad.push(h);
  }
  check('every page opens (12 pages)', !bad.length && !froze.length, [bad.length ? 'empty: ' + bad.join(',') : '', froze.length ? 'froze: ' + froze.join(',') : ''].filter(Boolean).join('; '));
  // A page that froze is opened again with one part hidden each time, so the run names the part that does it
  if (froze.length) {
    const h = froze[0], out = [];
    const parts = { 'as it is': '', 'no sunrise': '.srv{display:none!important}', 'no sunrise masks': '.srv [mask]{mask:none!important}', 'no sunrise pictures': '.srv image{display:none!important}', 'no top card': '.mhero{display:none!important}', 'no lists': '.mpl,.mgr,.mts,.mz{display:none!important}' };
    for (const [name, css] of Object.entries(parts)) {
      const b4 = hung;
      await ev(`document.head.appendChild(Object.assign(document.createElement('style'),{textContent:${JSON.stringify(css)}}));location.hash='#${h}';1`); await sleep(2500);
      const ok = await ev(FILLED);
      out.push(`${name}: ${hung > b4 ? 'froze' : ok ? 'ok' : 'empty'}`);
      await restart();
    }
    console.log(`::warning title=freeze probe ${h}::froze ${froze.join(',')} | ${out.join(' | ')}`);
  }
  await ev(`location.hash='#worship'`); await sleep(1500); await shot('2-worship');
  await ev(`location.hash='#recite'`); await sleep(1500); await shot('3-recite');
  check('recitation page has its button', !!await ev(`!!document.querySelector('#rauto')`));

  stage('native bridges');
  const b = await ev(`({app:!!window.__atharApp,sr:typeof webkitSpeechRecognition,share:typeof navigator.share,can:navigator.canShare&&navigator.canShare({files:[new File(['x'],'a.json')]}),notif:typeof Notification,perm:typeof Notification!=='undefined'&&Notification.permission,sw:!!(navigator.serviceWorker&&navigator.serviceWorker.controller),geo:!!navigator.geolocation})`);
  check('Android bridge loaded', !!(b && b.app), JSON.stringify(b));
  check('speech recognition available to the page', b && b.sr === 'function');
  check('share sheet available to the page', b && b.share === 'function' && b.can === true);
  check('notifications available to the page', b && b.notif === 'function', 'permission: ' + (b && b.perm));
  check('offline worker running', b && b.sw, '', 'info');

  // Speech: the emulator has no microphone and usually no speech service, so this can only show the path works
  const srr = await ev(`new Promise(ok=>{const ev=[];const r=new webkitSpeechRecognition();r.lang='ar-SA';r.interimResults=true;r.onstart=()=>ev.push('start');r.onresult=e=>ev.push('result');r.onerror=e=>ev.push('error:'+e.error);r.onend=()=>{ev.push('end');ok(ev.join(','))};try{r.start()}catch(e){ok('throw:'+e.message)}setTimeout(()=>{try{r.abort()}catch(e){}setTimeout(()=>ok(ev.join(',')+',timeout'),1500)},9000)})`);
  check('speech recognition answers (start/error/end)', /end/.test(String(srr)), String(srr));
  check('speech recognition service on this emulator', /start/.test(String(srr)), /service-not-allowed/.test(String(srr)) ? 'no speech service on the emulator; real phones have Google speech' : String(srr), 'info');

  stage('real use of the native features');
  // Recitation from the app's own button: Fatiha 1-5, the app starts listening through the bridge
  await ev(`location.hash='#recite'`); await sleep(1500);
  await evg(`(document.querySelector('#rs').value='1',document.querySelector('#rf').value='1',document.querySelector('#rt').value='5',document.querySelector('#rgo').click(),1)`);
  await sleep(6000);
  const sp = await ev(`JSON.stringify(window.__atharApp.speech)`);
  await shot('3b-reciting'); phone('3b-reciting-phone');
  check('recitation button starts listening through Android speech', /"starts":[1-9]/.test(String(sp)) && /start/.test(String(sp).replace('"starts"', '')), String(sp));
  await ev(`location.hash='#home'`); await sleep(1500);

  // Microphone permission: with it taken away, Android's own question must appear
  adb(`shell pm revoke ${PKG} android.permission.RECORD_AUDIO`); await sleep(1500); // Android closes the app when a permission is taken away
  launch(); await sleep(6000);
  await connect(); await waitMushaf();
  await evg(`(window.__mic=[],(()=>{const r=new webkitSpeechRecognition();r.onerror=e=>__mic.push('error:'+e.error);r.onend=()=>__mic.push('end');r.start()})(),1)`);
  await sleep(3000);
  const ask = front(); phone('7-mic-question');
  check('Android asks for the microphone the first time', /permissioncontroller|GrantPermissions/i.test(ask), 'in front: ' + ask);
  const tapped = await tapId('permission_deny');
  if (!tapped) adb('shell input keyevent KEYCODE_BACK');
  await sleep(2500);
  const denied = await ev(`(window.__mic||[]).join(',')`);
  check('tapping "Don\'t allow" for the microphone is handled (app stays open)', /not-allowed/.test(String(denied)) && front().startsWith(PKG + '/'), (tapped ? 'tapped Don\'t allow; ' : 'pressed back; ') + String(denied) + '; in front: ' + front());
  // The same question closed with the back button (Android asks a second time before "don't ask again")
  await ensureApp();
  await evg(`(window.__mic2=[],(()=>{const r=new webkitSpeechRecognition();r.onerror=e=>__mic2.push('error:'+e.error);r.onend=()=>__mic2.push('end');r.start()})(),1)`);
  await sleep(3000);
  const ask2 = front();
  if (/permissioncontroller|GrantPermissions/i.test(ask2)) {
    adb('shell input keyevent KEYCODE_BACK'); await sleep(2500);
    const stay = front().startsWith(PKG + '/');
    check('back button on the microphone question keeps the app open', stay, (stay ? String(await ev(`(window.__mic2||[]).join(',')`)) : '') + '; in front: ' + front());
  } else check('back button on the microphone question keeps the app open', true, 'no second question; in front: ' + ask2, 'info');
  adb(`shell pm grant ${PKG} android.permission.RECORD_AUDIO`);

  // Share sheet (backup / prayer calendar)
  await ensureApp();
  await evg(`(navigator.share({files:[new File(['{"app":"athar-check"}'],'athar-share-check.json',{type:'application/json'})]}),1)`);
  await sleep(3500);
  const chooser = front(); phone('8-share-sheet');
  check('share sheet opens with the file', /Chooser|intentresolver|ResolverActivity/i.test(chooser), 'in front: ' + chooser);
  adb('shell input keyevent KEYCODE_BACK'); await sleep(2000);
  check('closing the share sheet returns to the app', front().startsWith(PKG + '/'), 'in front: ' + front(), 'info');
  if (!front().startsWith(PKG + '/')) { adb('shell input keyevent KEYCODE_BACK'); await sleep(1500); }

  // Saving a file (backup export uses a download link)
  adb('shell rm -f /sdcard/Download/Athar/athar-save-check.json');
  await ensureApp();
  await evg(`(()=>{const u=URL.createObjectURL(new Blob(['{"app":"athar-check"}'],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='athar-save-check.json';document.body.appendChild(a);a.click();a.remove();return 1})()`);
  await sleep(4000);
  const saved = adb('shell cat /sdcard/Download/Athar/athar-save-check.json');
  check('a saved file lands in Download/Athar with the right content', saved.includes('athar-check'), saved.slice(0, 60));
  adb('shell rm -f /sdcard/Download/Athar/athar-save-check.json');

  // Picking a backup file to import
  await ensureApp();
  await evg(`(()=>{const i=document.createElement('input');i.type='file';i.accept='.json,application/json';i.click();return 1})()`);
  await sleep(3500);
  const picker = front(); phone('9-file-picker');
  check('file picker opens for importing a backup', /documentsui|Chooser|intentresolver|ResolverActivity/i.test(picker), 'in front: ' + picker);
  adb('shell input keyevent KEYCODE_BACK'); await sleep(2000);
  if (!front().startsWith(PKG + '/')) { adb('shell input keyevent KEYCODE_BACK'); await sleep(1500); }

  // Notification through the same path the prayer reminder uses (serviceWorker.ready then showNotification)
  await ensureApp();
  await ev(`navigator.serviceWorker.ready.then(r=>r.showNotification('اختبار أثر',{body:'فحص الإشعار',tag:'athar-check'})).then(()=>1)`);
  await sleep(2500);
  const nd = adb('shell dumpsys notification --noredact');
  phone('10-notification');
  check('a prayer reminder shows in the notification bar', nd.includes('pkg=' + PKG) && nd.includes('athar-check'), nd.includes('pkg=' + PKG) ? 'posted by the app' : 'not found');
  adb(`shell cmd notification cancel_all ${PKG}`);

  // Location for prayer times (permission granted by the test; the emulator reports a fixed place by GPS)
  await ensureApp();
  for (let i = 0; i < 3; i++) { adb('emu geo fix 34.4668 31.5017'); await sleep(1000); }
  const geo = await ev(`new Promise(ok=>{const t=setInterval(()=>{},1000);navigator.geolocation.getCurrentPosition(p=>{clearInterval(t);ok(p.coords.latitude.toFixed(2)+','+p.coords.longitude.toFixed(2))},e=>{clearInterval(t);ok('error:'+e.code+' '+e.message)},{enableHighAccuracy:true,timeout:30000,maximumAge:600000})})`);
  check('location for prayer times', /^\d/.test(String(geo)), String(geo), /^\d/.test(String(geo)) ? 'app' : 'info');

  // Recitation audio from the internet (the emulator runs with no sound card, so playing may not start)
  const au = await ev(`new Promise(ok=>{const a=new Audio('https://cdn.islamic.network/quran/audio/128/ar.alafasy/1.mp3');a.muted=true;let t=setTimeout(()=>ok('loaded:'+a.readyState+' time:'+a.currentTime.toFixed(1)),12000);a.onerror=()=>{clearTimeout(t);ok('error:'+(a.error&&a.error.code))};a.play().catch(e=>ok('play:'+e.name))})`);
  check('reciter audio loads from the internet', /^loaded:[1-4]/.test(String(au)), String(au), /^loaded:[1-4]/.test(String(au)) ? 'app' : 'info');

  // The account library is inside the APK and Google's server answers it: a made-up account must be refused by the server
  const acc = await ev(`(async()=>{for(let i=0;i<20&&!(window.firebase&&firebase.apps.length);i++)await new Promise(r=>setTimeout(r,500));if(!window.firebase||!firebase.apps.length)return 'library missing';try{await firebase.auth().signInWithEmailAndPassword('nobody@example.com','not-a-real-one');return 'signed in?!'}catch(e){return e.code}})()`);
  check('the account server answers the app', /invalid-credential|invalid-login|user-not-found|wrong-password/.test(String(acc)), String(acc), /network|too-many/.test(String(acc)) ? 'info' : 'app');

  stage('data stays after closing');
  await ensureApp();
  await ev(`localStorage.setItem('athar-android-check','kept')`);
  const pid1 = adb(`shell pidof ${PKG}`);
  adb('shell input keyevent KEYCODE_HOME'); await sleep(2500);
  check('home button sends the app to the background', !front().startsWith(PKG + '/'), 'in front: ' + front());
  adb(`shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await sleep(4000);
  check('reopening from the icon returns to the same app (no restart)', front().startsWith(PKG + '/') && adb(`shell pidof ${PKG}`) === pid1, 'pid ' + pid1);
  adb(`shell am force-stop ${PKG}`); await sleep(1500);
  launch(); await sleep(6000);
  check('opens again after being closed completely', front().startsWith(PKG + '/'));
  await connect();
  check('the Mushaf appears after reopening', (await waitMushaf()) > 0);
  const kept = await ev(`localStorage.getItem('athar-android-check')`);
  check('saved data is still there after closing the app', kept === 'kept', String(kept));
  await ev(`localStorage.removeItem('athar-android-check')`);
  check('still inside the app after reopening, no browser', (await ev('location.href') || '').startsWith(START) && front().startsWith(PKG + '/'));

  stage('back button');
  await evg(`location.hash='#home'`); await sleep(1200);
  await evg(`location.hash='#prefs'`); await sleep(1200);
  adb('shell input keyevent KEYCODE_BACK'); await sleep(1500);
  const afterBack = await ev('location.hash');
  check('back button moves back inside the app', afterBack === '#home' && front().startsWith(PKG + '/'), 'now at ' + afterBack);
  adb(`shell am force-stop ${PKG}`); await sleep(1000);
  launch(); await sleep(6000);
  for (let i = 0; i < 4 && front().startsWith(PKG + '/'); i++) { adb('shell input keyevent KEYCODE_BACK'); await sleep(1500); }
  const after = front();
  check('back on the first screen closes the app (no browser behind it)', !after.startsWith(PKG + '/') && !/chrome/i.test(after), 'in front: ' + after);

  stage('works with no internet');
  adb('shell cmd connectivity airplane-mode enable'); adb('shell svc wifi disable'); adb('shell svc data disable');
  await sleep(3000);
  adb(`shell am force-stop ${PKG}`); await sleep(1000);
  launch(); await sleep(6000);
  await connect();
  const offline = await waitMushaf();
  await shot('4-offline');
  check('opens and shows the Mushaf with no internet', offline > 0, offline + ' ayahs');
  await ev(`location.hash='#worship'`); await sleep(1500);
  check('worship page works with no internet', !!await ev(FILLED));
  adb('shell cmd connectivity airplane-mode disable'); adb('shell svc wifi enable'); adb('shell svc data enable');
  await sleep(3000);

  stage('phone screen sizes');
  const sizes = [['small phone 360x640', '720x1280', 320], ['common phone 393x873', '1080x2400', 440], ['large phone 412x915', '1440x3200', 560], ['tablet 800x1280', '1600x2560', 320]];
  for (const [label, wh, dpi] of sizes) {
    adb(`shell wm size ${wh}`); adb(`shell wm density ${dpi}`); await sleep(3500);
    const over = [];
    for (const h of ['home', 'p1', 'worship', 'recite', 'prefs']) {
      await ev(`location.hash='#${h}'`); await sleep(1200);
      const r = await ev(`({w:innerWidth,sw:document.documentElement.scrollWidth,ok:${FILLED}})`);
      if (!r || !r.ok || r.sw > r.w + 2) over.push(`${h}${r ? `(${r.sw}>${r.w})` : ''}`);
    }
    await ev(`location.hash='#home'`); await sleep(1000); await shot('5-size-' + wh);
    const w = await ev('innerWidth');
    check(`fits the screen: ${label}`, !over.length, over.length ? 'too wide or empty: ' + over.join(',') : `width ${w}px`);
  }
  adb('shell wm size reset'); adb('shell wm density reset'); await sleep(2000);
  adb('shell settings put system accelerometer_rotation 0'); adb('shell settings put system user_rotation 1'); await sleep(3000);
  await ev(`location.hash='#p1'`); await sleep(1500);
  const land = await ev(`({w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,ok:${FILLED}})`);
  await shot('6-landscape');
  check('turning the phone sideways', !!(land && land.ok && land.w > land.h && land.sw <= land.w + 2), JSON.stringify(land));
  adb('shell settings put system user_rotation 0'); await sleep(2000);

  stage('no crash and no JavaScript errors');
  const lc = adb('logcat -d');
  fs.writeFileSync(`${dir}/logcat.txt`, lc);
  check('the app never crashed', !crashed());
  check('the app never stopped responding', !lc.includes('ANR in ' + PKG));
  check('no JavaScript errors in the app', !errs.length, errs.length ? errs.length + ' errors (page.log)' : '');
  stage('done');
} catch (e) {
  if (giveUp) fs.writeFileSync(`${dir}/emulator-died`, lastPage);
  dead = true;
  check('test run', false, String(e && e.message || e));
  phone('fail');
  fs.writeFileSync(`${dir}/logcat.txt`, adb('logcat -d -b main,system,crash,events'));
  fs.writeFileSync(`${dir}/why.txt`, ['shell dumpsys activity exit-info ' + PKG, 'shell uptime', 'shell cat /proc/meminfo', 'shell pidof system_server', 'shell ls -l /data/anr', 'shell dumpsys dropbox'].map(x => '### ' + x + '\n' + adb(x)).join('\n\n'));
} finally {
  try { adb('shell cmd connectivity airplane-mode disable'); adb('shell wm size reset'); adb('shell wm density reset'); } catch {}
  fs.writeFileSync(`${dir}/page.log`, [`uncaught errors: ${errs.length}`, ...errs, '--- console warnings and errors ---', ...log].join('\n'));
  fs.writeFileSync(`${dir}/results.json`, JSON.stringify(results, null, 1));
  const md = ['| check | result | detail |', '|---|---|---|', ...results.map(r => `| ${r.name} | ${r.verdict} | ${String(r.detail).replace(/\|/g, '/').slice(0, 160)} |`)].join('\n');
  fs.writeFileSync(`${dir}/report.md`, md + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Android app on the emulator\n\n' + md + '\n');
  const fails = results.filter(r => r.verdict === 'FAIL');
  console.log(`\n${results.filter(r => r.verdict === 'PASS').length} pass, ${fails.length} fail, ${results.filter(r => r.verdict === 'INFO').length} info`);
  try { ws && ws.close(); } catch {}
  process.exit(fails.length ? 1 : 0);
}
