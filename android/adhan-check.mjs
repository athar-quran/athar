// Adhan checks on a clean emulator, after android/app-check.mjs. Usage: PKG=<package> node android/adhan-check.mjs
// The clock of the emulator is moved to just before each prayer, with the app closed, and the app's own record plus
// Android's alarm list show what happened. The emulator has no sound card: "played" means Android's player ran, not
// that a person heard it. Only a real phone can show that, and how its maker's battery saver behaves.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const PKG = process.env.PKG, ACT = `${PKG}/io.github.athar_quran.athar.MainActivity`;
const dir = 'android-check', results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (c, t = 60000) => { try { return execSync('adb ' + c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: t }).trim(); } catch (e) { return ((e.stdout || '') + (e.stderr || '')).trim(); } };
const check = (name, pass, detail = '', kind = 'app') => { const v = pass ? 'PASS' : kind === 'info' ? 'INFO' : 'FAIL'; results.push({ name, verdict: v, detail }); console.log(`${v} ${name}${detail ? ' - ' + detail : ''}`); };
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/stage.txt`, 'adhan');

let ws, n = 0; const wait = new Map();
const call = (method, params = {}) => new Promise(r => { const i = ++n; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (wait.delete(i)) r({}); }, 30000); });
const ev = async e => { const r = await call('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); return r.result?.result?.value; };
async function open() {
  if (ws) { try { ws.close(); } catch {} }
  adb(`shell am start -W -n ${ACT}`);
  for (let k = 0; k < 40; k++) {
    await sleep(1500);
    const pid = adb(`shell pidof ${PKG}`).split(/\s+/)[0];
    if (!/^\d+$/.test(pid) || !adb('shell cat /proc/net/unix').includes('webview_devtools_remote_' + pid)) continue;
    adb('forward --remove-all'); adb(`forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
    try {
      const p = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(x => x.type === 'page');
      if (!p) continue;
      ws = new WebSocket(p.webSocketDebuggerUrl);
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
      ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
      for (let j = 0; j < 30; j++) { if (await ev(`typeof vAdhan==='function'&&!!document.querySelector('#view').children.length`)) return; await sleep(1000); }
    } catch {}
  }
  throw new Error('the app did not open');
}
const status = () => ev('window.__atharApp.adhan.status()');
// Closed like a swipe from the recent apps list: in the background, then its process ended. (A "force stop" from
// Android's settings cancels every app's alarms by design, so it is not used here.)
const closeApp = async () => { if (ws) { try { ws.close(); } catch {} ws = null; } adb('shell input keyevent KEYCODE_HOME'); await sleep(1500); adb(`shell am kill ${PKG}`); await sleep(1000); return !/^\d+/.test(adb(`shell pidof ${PKG}`)); };
const setClock = ms => adb(`shell date -u @${Math.floor(ms / 1000)}`);
const alarms = () => { const a = adb('shell dumpsys alarm'); return { set: a.includes(PKG) && a.includes('ADHAN_FIRE'), text: a }; };
const logs = () => { const t = adb('logcat -d -s AtharAdhan:I'); return t.split('\n').filter(x => /event /.test(x)); };
const pickCity = (cc, i) => ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));location.hash='#worship-prefs';await w(600);let e=document.querySelector('#wCtry');e.value='${cc}';e.onchange({target:e});await w(400);e=document.querySelector('#wCity');e.value=[...e.options].filter(o=>o.value!=='')[${i}].value;const n=e.selectedOptions[0].textContent;e.onchange({target:e});await w(1500);return n})()`);

try {
  adb('root'); await sleep(4000); adb('wait-for-device');
  adb('shell settings put global auto_time 0'); adb('shell settings put global auto_time_zone 0');
  adb(`shell pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
  adb(`shell appops set ${PKG} SCHEDULE_EXACT_ALARM allow`);
  await open();
  const city = await pickCity('ps', 0);
  await ev(`(async()=>{location.hash='#adhan';await new Promise(r=>setTimeout(r,800));document.querySelector('[data-ad=on]').click();await new Promise(r=>setTimeout(r,1500))})()`);
  let st = await status();
  check('turning the adhan on sets an alarm in Android', !!st?.next && alarms().set, `city ${city}, exact alarms: ${st?.exact}`);
  check('about a year of prayer times is stored', st?.until - Date.now() > 300 * 864e5, new Date(st?.until || 0).toISOString().slice(0, 10));

  // The five prayers, each with the app closed. The next event comes from the app itself.
  const seen = new Set();
  for (let k = 0; k < 5 && st?.next; k++) {
    const [at, p] = st.next;
    adb('logcat -c');
    const closed = await closeApp();
    setClock(at - 12000);
    await sleep(17000);
    const l = logs(), svc = adb(`shell dumpsys activity services ${PKG}`), line = l.find(x => /event adhan/.test(x)) || '';
    const late = +(line.match(/late (-?\d+)ms/) || [])[1];
    const ok = /played/.test(line) && late < 5000 && /AdhanService/.test(svc) && /isForeground=true/.test(svc);
    seen.add(p === 5 ? 1 : p);
    check(`prayer ${p + 1} of 5: sound starts on time with the app closed`, ok && closed, `closed: ${closed}; ${line.replace(/^.*event /, '')}`);
    if (k === 0) { try { execSync(`adb exec-out screencap -p > ${dir}/11-adhan.png`); } catch {} }
    adb(`shell am stopservice -n ${PKG}/io.github.athar_quran.athar.AdhanService`);
    await open(); st = await status();
  }
  check('all five prayers were reached', seen.size === 5, [...seen].map(x => x + 1).join(','));

  // A recording chosen from the phone cannot be picked by a script here; the missing-file case can
  await ev(`window.__atharApp.adhan.test('qatami')`); await sleep(2500);
  st = await status();
  check('a muezzin without a file never plays another voice under his name', /recording missing, played tone/.test(st?.log?.[0]?.r), st?.log?.[0]?.r);
  await ev(`window.__atharApp.adhan.stop()`); await sleep(1500);
  check('the stop button stops the sound', (await status())?.playing === false);

  // A muezzin's recording downloaded inside the app: kept by Android and played under his name; deleting it works too
  const got = await ev(`azGet('quds').then(()=>'ok',e=>'failed '+e)`); st = await status();
  check('a downloaded muezzin is kept on the phone', got === 'ok' && !!st?.files?.includes('quds'), `${got}; files: ${st?.files}`);
  await ev(`window.__atharApp.adhan.test('quds')`); await sleep(2500);
  st = await status();
  check('the downloaded recording plays', /^played quds/.test(st?.log?.[0]?.r || ''), st?.log?.[0]?.r);
  await ev(`window.__atharApp.adhan.stop()`); // The delete button itself is pressed, as a person would (azDel is not visible outside the page's own script)
  const gone = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)),q=()=>document.querySelector('[data-azd="quds"]');location.hash='#home';await w(800);location.hash='#adhan';await w(1500);if(!q())return 'no button';const a=q().textContent;q().click();await w(1000);return a+' -> '+(q()?q().textContent:'no button')})()`); await sleep(500);
  st = await status();
  const again = st?.files?.includes('quds') ? await ev(`window.__atharApp.adhan.del('quds')`) : '';
  check('deleting it frees the space', !!st?.files && !st.files.includes('quds'), `${gone}; files: ${st?.files}${again ? '; asked again: ' + again : ''}`);

  // Another city and another time zone
  const a = (await status()).next; await pickCity('eg', 0); const b = (await status()).next;
  check('changing the city changes the alarm', !!a && !!b && a[0] !== b[0], `${new Date(a?.[0]).toISOString()} -> ${new Date(b?.[0]).toISOString()}`);
  adb('shell cmd alarm set-timezone America/New_York'); await sleep(3000);
  const c = await status();
  check('changing the phone time zone keeps the same moment', c?.next?.[0] === b?.[0], adb('shell getprop persist.sys.timezone'));

  // No internet, app closed
  adb('shell cmd connectivity airplane-mode enable'); adb('logcat -c');
  await closeApp(); setClock(c.next[0] - 12000); await sleep(17000);
  check('works with no internet', logs().some(x => /event adhan.*played/.test(x)), (logs()[0] || '').replace(/^.*event /, ''));
  adb('shell cmd connectivity airplane-mode disable');
  adb(`shell am stopservice -n ${PKG}/io.github.athar_quran.athar.AdhanService`);

  // Restart the phone; the app is not opened after it
  adb('reboot'); await sleep(8000); adb('wait-for-device', 180000);
  for (let k = 0; k < 90 && adb('shell getprop sys.boot_completed') !== '1'; k++) await sleep(2000);
  await sleep(15000); adb('root'); await sleep(4000); adb('wait-for-device');
  const re = alarms();
  check('after a phone restart the alarm is set again without opening the app', re.set);
  adb('shell settings put global auto_time 0');
  await open(); st = await status(); adb('logcat -c');
  // A phone that has just started is busy: in run 114 the adhan played 5.9 s late, after the log had been read at 5 s.
  // So wait for it up to 45 s, and accept at most 30 s of delay. The real delay is written in the result.
  await closeApp(); setClock(st.next[0] - 12000); await sleep(12000);
  let after = ''; for (let k = 0; k < 45 && !after; k++) { await sleep(1000); after = logs().find(x => /event adhan/.test(x)) || ''; }
  check('the adhan sounds after the restart (within 30 s)', /played/.test(after) && +(after.match(/late (-?\d+)ms/) || [])[1] < 30000, after.replace(/^.*event /, ''));

  // Permission taken away: still a notification, no crash
  adb(`shell appops set ${PKG} SCHEDULE_EXACT_ALARM deny`); await sleep(2000);
  await open(); st = await status();
  check('without the exact-alarm permission an alarm is still set', st?.exact === false && alarms().set);
  adb(`shell appops set ${PKG} SCHEDULE_EXACT_ALARM allow`);
  check('no crash', !adb('logcat -d -b crash').includes('Process: ' + PKG));
} catch (e) { check('the adhan test ran to its end', false, String(e.message || e)); }
fs.writeFileSync(`${dir}/adhan.json`, JSON.stringify(results, null, 1));
fs.writeFileSync(`${dir}/adhan-logcat.txt`, adb('logcat -d -s AtharAdhan:I AndroidRuntime:E'));
const bad = results.filter(r => r.verdict === 'FAIL');
for (const r of bad) console.log(`::error title=APP - adhan::${r.name} (${r.detail})`);
console.log(`::notice title=adhan::${results.filter(r => r.verdict === 'PASS').length} passed, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
