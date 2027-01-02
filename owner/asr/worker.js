/* محرك التلاوة على الجهاز: يستقبل صوتاً 16kHz ويرجع الكلمات المسموعة. لا يرسل أي شيء خارج الجهاز.
   النموذج: quran-asr-small (Abdeladim Fadheli، رخصة MIT). المشغّل: onnxruntime-web (Microsoft، رخصة MIT).
   النموذج يكتب ما سمعه حرفاً حرفاً، بلا نموذج لغة وبلا أن نعطيه النص المتوقع، حتى لا يصحّح خطأ القارئ من نفسه. */
importScripts('ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('./', self.location).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const TOK = ['', ...'ءابتثجحخدذرزسشصضطظعغفقكلمنهوي', ' '];
const SR = 16000, HOP = 160, WIN = 400, NFFT = 512, BINS = 80, EPS = 1.1920929e-7;

/* ===== log-mel، وصفة Kaldi نفسها التي تدرّب عليها النموذج ===== */
const mel = f => 1127 * Math.log(1 + f / 700);
const WINDOW = Float64Array.from({length: WIN}, (_, i) => Math.pow(.5 - .5 * Math.cos(2 * Math.PI * i / (WIN - 1)), .85));
const BANKS = (() => {
  const lo = mel(20), hi = mel(SR / 2 - 400), d = (hi - lo) / (BINS + 1), out = [];
  for (let b = 0; b < BINS; b++) {
    const l = lo + b * d, c = l + d, r = c + d, w = [];
    let at = -1;
    for (let i = 0; i < NFFT / 2; i++) {
      const m = mel(SR / NFFT * i);
      if (m > l && m < r) { if (at < 0) at = i; w.push(m <= c ? (m - l) / (c - l) : (r - m) / (r - c)); }
    }
    out.push([Math.max(0, at), w]);
  }
  return out;
})();
const REV = Uint16Array.from({length: NFFT}, (_, i) => { let r = 0; for (let b = 0; b < 9; b++) if (i >> b & 1) r |= 1 << (8 - b); return r; });
const COS = Float64Array.from({length: NFFT / 2}, (_, i) => Math.cos(2 * Math.PI * i / NFFT));
const SIN = Float64Array.from({length: NFFT / 2}, (_, i) => -Math.sin(2 * Math.PI * i / NFFT));
const re = new Float64Array(NFFT), im = new Float64Array(NFFT), fr = new Float64Array(WIN);
function fft() {
  for (let n = 2; n <= NFFT; n <<= 1) {
    const h = n >> 1, st = NFFT / n;
    for (let i = 0; i < NFFT; i += n) for (let j = 0, k = 0; j < h; j++, k += st) {
      const a = i + j, b = a + h, x = re[b] * COS[k] - im[b] * SIN[k], y = re[b] * SIN[k] + im[b] * COS[k];
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
function fbank(w) {
  const n = w.length, T = Math.floor((n + HOP / 2) / HOP), out = new Float32Array(T * BINS);
  for (let t = 0; t < T; t++) {
    let s = 0;
    for (let i = 0; i < WIN; i++) {
      let k = t * HOP + HOP / 2 - WIN / 2 + i;
      if (k < 0) k = -k - 1;
      if (k >= n) k = 2 * n - 1 - k;
      s += fr[i] = w[Math.max(0, Math.min(n - 1, k))];
    }
    s /= WIN;
    for (let i = 0; i < WIN; i++) fr[i] -= s;
    re.fill(0); im.fill(0);
    for (let i = WIN - 1; i >= 0; i--) { const v = (i ? fr[i] - .97 * fr[i - 1] : fr[0] * .03) * WINDOW[i]; fr[i] = v; }
    for (let i = 0; i < NFFT; i++) re[REV[i]] = i < WIN ? fr[i] : 0;
    fft();
    for (let b = 0; b < BINS; b++) {
      const [at, c] = BANKS[b];
      let e = 0;
      for (let i = 0; i < c.length; i++) { const k = at + i; e += c[i] * (re[k] * re[k] + im[k] * im[k]); }
      out[t * BINS + b] = Math.log(Math.max(EPS, e));
    }
  }
  return [out, T];
}

/* ===== القراءة: كلمات مع بدايتها ونهايتها (بالثواني) وثقة كل كلمة ===== */
let SES = null;
/* النموذج تدرّب على مقاطع أولها وآخرها سكون، ويخربط إذا انقطع الصوت فجأة: نضيف سكوناً خفيفاً قبل المقطع وبعده */
const LEAD = .3, TAIL = .5;
async function decode(s) {
  const w = new Float32Array(s.length + SR * (LEAD + TAIL));
  for (let i = 0; i < w.length; i++) w[i] = (Math.random() - .5) * .0015;
  w.set(s, SR * LEAD);
  const [x, T] = fbank(w);
  const r = await SES.run({x: new ort.Tensor('float32', x, [1, T, BINS]), x_lens: new ort.Tensor('int64', BigInt64Array.of(BigInt(T)), [1])});
  const p = r.log_probs.data, V = r.log_probs.dims[2], N = Number(r.log_probs_len.data[0]), dt = w.length / SR / Math.max(1, N);
  const words = [];
  let last = 0, cur = null;
  for (let t = 0; t < N; t++) {
    let b = 0, m = -1e9;
    for (let v = 0; v < V; v++) if (p[t * V + v] > m) { m = p[t * V + v]; b = v; }
    if (b && b !== last) {
      if (TOK[b] === ' ') cur = null;
      else {
        if (!cur) words.push(cur = {t: '', a: t * dt, b: 0, c: 0, n: 0});
        cur.t += TOK[b]; cur.c += Math.exp(m); cur.n++;
      }
    }
    if (b && cur && TOK[b] !== ' ') cur.b = (t + 1) * dt;
    last = b;
  }
  return {words: words.map(x => ({t: x.t, a: x.a - LEAD, b: x.b - LEAD, c: x.c / x.n}))};
}

/* ===== المتابعة المباشرة =====
   نقطّع التلاوة عند الوقفات. أثناء الكلام نعيد قراءة المقطع الجاري كل جزء من الثانية ونرسل الكلمات المكتملة،
   وعند الوقفة نرسل المقطع نهائياً. المقطع الطويل يُقطع بين كلمتين. */
const FRAME = 480, PAUSE = .55, MAXS = 9, PAD = .5;
let L = null;
function fresh() { return {buf: new Float32Array(SR * 60), n: 0, rest: new Float32Array(0), en: [], voice: 0, since: 0, speaking: false, silent: 0, busy: false, br: [], brs: [], sent: '', prev: [], skip: 0, ms: 0, end: false, endAt: 0, at: 0, seen: 0}; }
function level() {
  const e = [...L.en].sort((a, b) => a - b), q = e[Math.floor(e.length * .1)], h = e[Math.floor(e.length * .7)];
  return Math.max(q + .15 * (h - q), Math.min(q * 2, .02), .0025);
}
function feed(x) {
  if (!L) return;
  const all = new Float32Array(L.rest.length + x.length);
  all.set(L.rest); all.set(x, L.rest.length);
  let i = 0;
  for (; i + FRAME <= all.length; i += FRAME) {
    const f = all.subarray(i, i + FRAME);
    let s = 0;
    for (let k = 0; k < FRAME; k++) s += f[k] * f[k];
    const e = Math.sqrt(s / FRAME);
    L.en.push(e); if (L.en.length > 500) L.en.shift();
    if (L.seen++ % 8 === 0) L.voice = L.en.length < 12 ? .006 : level();
    const loud = e > L.voice;
    if (loud) { L.speaking = true; L.silent = 0; L.since++; } else L.silent += FRAME / SR;
    if (!L.speaking && L.n > PAD * SR) { L.buf.copyWithin(0, FRAME, L.n); L.n -= FRAME; }
    if (L.n + FRAME > L.buf.length) L.end = true;
    else { L.buf.set(f, L.n); L.n += FRAME; if (L.end && L.speaking) L.endAt = Math.min(L.endAt || L.n, L.n); }
    /* صوت النَّفَس كاملاً، لملاحظات التجويد فقط إذا شغّلها القارئ */
    if (L.tj) { L.br.push(f.slice()); if (!L.speaking && L.br.length > 17) L.br.shift(); }
    if (L.speaking && L.silent >= PAUSE && !L.end) { L.end = true; L.endAt = L.n - Math.round(.15 * SR); L.since = 0; if (L.tj) { L.brs.push(breath(L)); } }
  }
  L.rest = all.slice(i);
  pump();
}
function breath(S) {
  const b = S.br; S.br = [];
  if (b.length * FRAME > SR * 27) return null;
  const o = new Float32Array(b.length * FRAME); b.forEach((x, i) => o.set(x, i * FRAME)); return o;
}
async function pump() {
  const S = L;
  if (!S || !SES || S.busy || !S.speaking) return;
  /* على جهاز بطيء نباعد بين القراءات حتى لا نتأخر عن القارئ */
  if (!S.end && S.n - S.at < SR * Math.max(.28, S.ms * 1.2)) return;
  S.busy = true;
  /* عند الوقفة نقف عند السكوت نفسه، لا عند ما قيل بعده ونحن مشغولون */
  const done = S.end, n = done ? S.endAt || S.n : S.n, t0 = performance.now();
  S.at = n;
  try {
    const all = (await decode(S.buf.slice(0, n))).words;
    if (S !== L) return;
    const words = all.filter(x => x.a >= S.skip), ms = performance.now() - t0, sec = n / SR;
    S.ms = ms / 1000;
    if (done) { say('final', words, ms, sec, true, S.brs.shift()); drop(S, n); }
    else {
      /* الكلمة تُعتمد إذا بدأت كلمة بعدها، وتكررت في قراءتين متتاليتين أو مرّ عليها أكثر من ثانية ونصف */
      let c = 0;
      while (c < words.length - 1 && (S.prev[c] === words[c].t || words[c + 1].a < sec - 1.5)) c++;
      if (S.silent >= .25 && c === words.length - 1 && S.prev[c] === words[c].t) c++;
      S.prev = words.map(x => x.t);
      const k = Math.min(c, words.length - 1);
      if (sec > MAXS && k >= 1) {
        /* تلاوة طويلة بلا وقفة: نعتمد ما ثبت، ونُبقي صوت آخر كلمتين كي لا تُسمع التي بعدهما مبتورة، ثم نتجاهلهما بالوقت */
        say('final', words.slice(0, k), ms, sec);
        const i = all.indexOf(words[k]), from = i > 2 ? (all[i - 3].b + all[i - 2].a) / 2 : 0, next = words[k].a;
        drop(S, Math.floor(from * SR), true);
        S.skip = next - from - Math.min(.12, (next - words[k - 1].a) / 2);
        return;
      }
      if (sec > MAXS && !words.length) { drop(S, n - SR); return; } /* ضجيج بلا كلمات: لا نكدّسه */
      const tx = words.slice(0, c).map(x => x.t).join(' ');
      if (tx && tx !== S.sent) { S.sent = tx; say('partial', words.slice(0, c), ms, sec); }
    }
  } catch (e) { postMessage({k: 'fail', id: S.id, m: String(e && e.message || e)}); }
  finally { S.busy = false; if (S === L) setTimeout(pump, 0); }
}
function drop(S, upto, live) {
  S.buf.copyWithin(0, upto, S.n); S.n -= upto; S.at = 0; S.sent = ''; S.end = false; S.endAt = 0; S.skip = 0; S.prev = [];
  /* إذا رجع القارئ يقرأ ونحن نفحص المقطع السابق فلا نقصّ أول كلامه */
  if (!live) S.speaking = S.since > 0;
}
function say(k, w, ms, sec, end, pcm) { postMessage({k, id: L && L.id, w, text: w.map(x => x.t).join(' '), c: w.length ? w.reduce((s, x) => s + x.c, 0) / w.length : 0, ms, sec, end: !!end, pcm: pcm || null}, pcm ? [pcm.buffer] : []); }

onmessage = async e => {
  const d = e.data;
  try {
    if (d.k === 'load') {
      SES = await ort.InferenceSession.create(new Uint8Array(d.model), {executionProviders: ['wasm'], graphOptimizationLevel: 'all'});
      const t = performance.now(); await decode(new Float32Array(SR * 2)); postMessage({k: 'ready', ms: performance.now() - t, th: ort.env.wasm.numThreads}); pump();
    } else if (d.k === 'start') { L = fresh(); L.id = d.id; L.tj = !!d.tj; }
    else if (d.k === 'pcm') feed(d.x);
    else if (d.k === 'stop') {
      const S = L;
      if (S && SES && S.speaking && S.n > SR * .3) { while (S.busy) await new Promise(r => setTimeout(r, 15)); S.busy = true; const r = await decode(S.buf.slice(0, S.n)); if (S === L) say('final', r.words.filter(x => x.a >= S.skip), 0, S.n / SR, true, S.brs.shift() || (S.tj ? breath(S) : null)); }
      if (S === L) L = null;
      postMessage({k: 'stopped', id: S && S.id});
    } else if (d.k === 'file') { const t = performance.now(), r = await decode(d.x); postMessage({k: 'file', id: d.id, ms: performance.now() - t, ...r}); }
  } catch (x) { postMessage({k: d.k === 'load' ? 'noload' : 'fail', id: d.id, m: String(x && x.message || x)}); }
};
