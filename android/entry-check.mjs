// The moving entry, alone and last: the emulator draws by software and may freeze on it. The result is information, not a verdict on the app.
import { execSync } from 'node:child_process';
const PKG = process.env.PKG, sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = c => { try { return execSync('adb ' + c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 }).trim(); } catch (e) { return (e.stdout || '').trim(); } };
adb('shell settings put global animator_duration_scale 1');
adb(`shell am force-stop ${PKG}`); await sleep(1500);
adb('logcat -c');
adb(`shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
let sock = '';
for (let i = 0; i < 30 && !sock; i++) { await sleep(1000); const pid = adb(`shell pidof ${PKG}`).split(/\s+/)[0]; if (/^\d+$/.test(pid) && adb('shell cat /proc/net/unix').includes('webview_devtools_remote_' + pid)) sock = 'webview_devtools_remote_' + pid; }
if (!sock) process.exit(1);
adb('forward --remove-all'); adb(`forward tcp:9222 localabstract:${sock}`);
const pg = (await (await fetch('http://127.0.0.1:9222/json', { signal: AbortSignal.timeout(15000) })).json()).find(p => p.type === 'page');
const ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let n = 0; const wait = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
const ev = e => new Promise(r => { const i = ++n; wait.set(i, d => r(d.result?.result?.value)); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: e, returnByValue: true } })); setTimeout(() => { if (wait.delete(i)) r(undefined); }, 20000); });
const run = await ev(`(()=>{const s=document.querySelector('#splash');return s?[s.getAnimations({subtree:true}).filter(a=>a.playState==='running').length,[...s.querySelectorAll('img')].filter(i=>i.naturalWidth>100).length]:null})()`);
let ended = false; for (let i = 0; i < 40 && !ended; i++) { await sleep(1000); ended = await ev(`!document.querySelector('#splash')&&!!document.querySelector('#hdr')`) === true; }
const crash = adb('logcat -d -b crash').includes('Process: ' + PKG);
console.log(`::notice title=moving entry::moving parts and pictures ${JSON.stringify(run)}, ended by itself: ${ended}, app crash: ${crash}`);
process.exit(run && ended && !crash ? 0 : 1);
