// Checks the app's web content inside Android, through Chrome's debugging socket on the emulator.
// Usage: node android/twa-check.mjs <address the app must open>
// Writes android-check/stage.txt (so a failure names its stage), page.log (console and errors),
// and screenshots. These go only into the run artifact, never into public annotations.
import fs from 'node:fs';
const want = process.argv[2], dir = 'android-check', log = [], errs = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stage = s => { fs.writeFileSync(`${dir}/stage.txt`, s); console.log('== ' + s); };
const pages = async () => { try { return await (await fetch('http://127.0.0.1:9222/json')).json(); } catch { return []; } };

stage('the site opens inside the app');
let pg;
for (let i = 0; i < 60 && !pg; i++) { pg = (await pages()).find(p => p.type === 'page' && p.url.startsWith(want)); if (!pg) await sleep(2000); }
if (!pg) { fs.writeFileSync(`${dir}/pages.txt`, (await pages()).map(p => p.type + ' ' + p.url).join('\n')); throw new Error('the app did not open ' + want); }
console.log('opened: ' + pg.url);

const ws = new WebSocket(pg.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
let n = 0; const wait = new Map();
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); return; }
  if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errs.push((x.exception && x.exception.description) || x.text); }
  else if (d.method === 'Runtime.consoleAPICalled' && /error|warning/.test(d.params.type)) log.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' '));
  else if (d.method === 'Log.entryAdded') log.push(d.params.entry.level + ': ' + d.params.entry.text);
};
const call = (method, params = {}) => new Promise(r => { const i = ++n; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async e => { const r = await call('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
const shot = async f => { const r = await call('Page.captureScreenshot', { format: 'png' }); if (r.result) fs.writeFileSync(`${dir}/${f}.png`, Buffer.from(r.result.data, 'base64')); };
await call('Runtime.enable'); await call('Log.enable'); await call('Page.enable');
// Reload with the listeners on, so errors during start-up are caught too
await call('Page.reload', { ignoreCache: true });

stage('the Mushaf appears');
const mushaf = `(()=>{const a=[...document.querySelectorAll('#view .qa')].filter(e=>e.getBoundingClientRect().height>0&&e.textContent.trim().length>3);return a.length})()`;
let count = 0;
for (let i = 0; i < 90 && !count; i++) { await sleep(2000); count = await ev(mushaf) || 0; }
await shot('1-mushaf');
if (!count) { fs.writeFileSync(`${dir}/view.txt`, String(await ev(`(document.querySelector('#view')||{}).innerText||'(no #view)'`)).slice(0, 2000)); throw new Error('the Mushaf did not appear (blank or still loading)'); }
console.log(`Mushaf: ${count} ayahs visible, font: ${await ev(`getComputedStyle(document.querySelector('#view .qa')).fontFamily`)}`);

stage('moving between pages');
const filled = `(()=>{const v=document.querySelector('#view');return !!v&&v.children.length>0&&v.getBoundingClientRect().height>0})()`;
const bad = [];
for (const h of ['home', 'memorize', 'recite', 'goals', 'activity', 'worship', 'profile', 'prefs', 'search', 's2', 'p50', 'p604']) {
  await ev(`location.hash='#${h}'`); await sleep(1500);
  const ok = await ev(filled), here = await ev('location.hash');
  console.log(`#${h}: ${ok ? 'shown' : 'EMPTY'} (${here})`);
  if (!ok) bad.push(h);
}
const auto = await ev(`(location.hash='#recite',new Promise(r=>setTimeout(()=>r(!!document.querySelector('#rauto')),1200)))`);
console.log('recite from anywhere button: ' + (auto ? 'present' : 'MISSING'));
await ev(`location.hash='#p1'`); await sleep(1500);
const back = await ev(mushaf);
await shot('2-after-navigation');
fs.writeFileSync(`${dir}/page.log`, [`address: ${await ev('location.href')}`, `uncaught errors: ${errs.length}`, ...errs, '--- console warnings and errors ---', ...log].join('\n'));
if (bad.length) throw new Error('pages shown empty: ' + bad.join(', '));
if (!auto) throw new Error('the recitation page is missing its button');
if (!back) throw new Error('the Mushaf did not come back after moving between pages');

stage('no JavaScript errors');
if (errs.length) throw new Error(`${errs.length} uncaught JavaScript error(s); see page.log`);
ws.close();
console.log('web content check passed');
