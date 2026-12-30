/* ATHAR Android bridge. Runs before the app's own code, only on the app's local address.
   It gives the page the browser features an Android WebView lacks, done natively by MainActivity.java:
   speech recognition (recitation), the share sheet, saving files, and notifications. The app's code is not changed. */
(() => {
  const N = window.AtharNative;
  if (!N || window.__atharApp) return;
  window.__atharApp = { native: true, version: (() => { try { return N.version(); } catch (e) { return ''; } })() };
  const def = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); } catch (e) { try { o[k] = v; } catch (x) {} } };

  /* ---------- speech recognition: same shape as the browser's webkitSpeechRecognition ---------- */
  const live = {};
  let seq = 0;
  class Alt { constructor(t, c) { this.transcript = t; this.confidence = c; } }
  const result = (alts, fin) => { const r = alts.map(a => new Alt(String(a.t || ''), +a.c || 0)); r.isFinal = !!fin; r.item = i => r[i]; return r; };
  class AtharSpeech extends EventTarget {
    constructor() {
      super();
      this.lang = 'ar-SA'; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
      this.onstart = this.onaudiostart = this.onresult = this.onerror = this.onend = this.onnomatch = null;
      this._id = 0;
    }
    start() {
      if (this._id) throw new DOMException('recognition has already started', 'InvalidStateError');
      this._id = ++seq; live[this._id] = this; stat.starts++;
      N.srStart(this._id, String(this.lang || 'ar-SA'), !!this.interimResults, (this.maxAlternatives | 0) || 1);
    }
    stop() { if (this._id) N.srStop(this._id); }
    abort() { if (this._id) N.srAbort(this._id); }
    _fire(type, e) {
      e = e || new Event(type);
      const h = this['on' + type];
      if (typeof h === 'function') { try { h.call(this, e); } catch (x) { setTimeout(() => { throw x; }); } }
      this.dispatchEvent(e);
    }
  }
  // Counts only (no words), so the emulator test can see the recitation page really used the microphone path
  const stat = window.__atharApp.speech = { starts: 0, events: [] };
  window.__atharSR = (id, type, d) => {
    stat.events.push(type === 'error' ? 'error:' + d : type); if (stat.events.length > 30) stat.events.shift();
    const r = live[id];
    if (!r) return;
    if (type === 'start') { r._fire('start'); r._fire('audiostart'); }
    else if (type === 'result') { const e = new Event('result'); const list = [result(d.alts || [], d.final)]; list.item = i => list[i]; e.resultIndex = 0; e.results = list; r._fire('result', e); }
    else if (type === 'error') { const e = new Event('error'); e.error = d; e.message = ''; r._fire('error', e); }
    else if (type === 'end') { delete live[id]; r._id = 0; r._fire('end'); }
  };
  def(window, 'SpeechRecognition', AtharSpeech);
  def(window, 'webkitSpeechRecognition', AtharSpeech);

  /* ---------- files: share sheet and saving to Downloads ---------- */
  const b64 = b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] || ''); f.onerror = () => no(f.error); f.readAsDataURL(b); });
  const canShare = d => !!d && ((Array.isArray(d.files) && d.files.length > 0 && d.files.every(f => f instanceof Blob && f.size < 25e6)) || (!d.files && !!(d.text || d.url || d.title)));
  def(navigator, 'canShare', canShare);
  def(navigator, 'share', async d => {
    if (!canShare(d)) throw new TypeError('nothing to share');
    const files = [];
    for (const f of d.files || []) files.push({ name: f.name || 'athar-file', type: f.type || 'application/octet-stream', b64: await b64(f) });
    if (!N.share(JSON.stringify({ files, text: d.text || '', url: d.url || '', title: d.title || '' }))) throw new Error('share failed');
  });
  // A download link to a file made in the page (blob:) is saved by the app to Download/Athar
  const blobs = new Map(), mk = URL.createObjectURL.bind(URL), rv = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = o => { const u = mk(o); if (o instanceof Blob) blobs.set(u, o); return u; };
  URL.revokeObjectURL = u => { blobs.delete(u); rv(u); };
  const save = a => { const b = blobs.get(a.href); if (!b) return false; b64(b).then(x => N.saveFile(a.getAttribute('download') || 'athar-file', b.type || 'application/octet-stream', x)); return true; };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download') && save(this)) return; return click.call(this); };
  document.addEventListener('click', e => { const a = e.target && e.target.closest && e.target.closest('a[download]'); if (a && save(a)) e.preventDefault(); }, true);

  /* ---------- adhan at prayer times, also with the app closed (Adhan.java) ---------- */
  window.__atharApp.adhan = {
    set: o => N.adhanSet(JSON.stringify(o)), status: () => { try { return JSON.parse(N.adhanStatus()); } catch (e) { return {}; } },
    test: v => N.adhanTest(String(v)), testIn: s => N.adhanTestIn(s | 0), stop: () => N.adhanStop(), put: (id, b, first, last) => N.adhanPut(String(id), b, !!first, !!last), del: id => N.adhanDel(String(id)), pick: () => N.adhanPick(), open: w => N.adhanOpen(String(w))
  };
  window.__atharAdhan = what => dispatchEvent(new CustomEvent('athar-adhan', { detail: what || '' }));

  /* ---------- notifications (prayer reminders) ---------- */
  const wait = {};
  let nq = 0;
  function AtharNotification(title, o) { o = o || {}; N.notify(String(title), String(o.body || ''), String(o.tag || '')); }
  Object.defineProperty(AtharNotification, 'permission', { get: () => N.notifPerm() });
  AtharNotification.requestPermission = cb => new Promise(ok => { const i = ++nq; wait[i] = p => { ok(p); if (typeof cb === 'function') cb(p); }; N.notifRequest(i); });
  window.__atharNotif = (i, p) => { const f = wait[i]; delete wait[i]; if (f) f(p); };
  def(window, 'Notification', AtharNotification);
  const show = (t, o) => { o = o || {}; N.notify(String(t), String(o.body || ''), String(o.tag || '')); return Promise.resolve(); };
  if (window.ServiceWorkerRegistration) ServiceWorkerRegistration.prototype.showNotification = function (t, o) { return show(t, o); };
  // The prayer reminder waits for navigator.serviceWorker.ready. Inside the app the offline worker is not needed
  // (the files are in the APK) and may not be running, so "ready" answers at once with the native notification.
  if (navigator.serviceWorker) { try { Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => Promise.resolve({ showNotification: show }) }); } catch (e) {} }
})();
