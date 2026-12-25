/* أذن التجويد (تجريبي): يستقبل مقطعاً واحداً بين وقفتين (16kHz) ويكتبه بالكتابة الصوتية: المد حروف مكررة، والقلقلة ڇ، والإخفاء ں، والإقلاب ۾.
   النموذج: HisnLabs/tajweed-v2 (رخصة Apache-2.0). لا يُعطى النص المتوقع، والمقارنة تتم في الصفحة. الصوت لا يخرج من الجهاز. */
importScripts('ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('./', self.location).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
/* رموز النموذج بترتيب config.json، والأول فراغ */
const SYM = ['', ...'\u0621\u0628\u062a\u062b\u062c\u062d\u062e\u062f\u0630\u0631\u0632\u0633\u0634\u0635\u0636\u0637\u0638\u0639\u063a\u0641\u0642\u0643\u0644\u0645\u0646\u0647\u0648\u064a\u0627\u06e6\u06e5\u064e\u064f\u0650\u06ea\u0640\u0672\u0687\u06ba\u06fe\u06dc\u0619'];
const SR = 16000, N = 400, HOP = 160, BINS = 80, LEAD = SR * .4;

/* log-mel الخاص بـ Whisper */
const K = N / 2 + 1, HANN = Float64Array.from({length: N}, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
const C = Float32Array.from({length: N}, (_, i) => Math.cos(2 * Math.PI * i / N)), D = Float32Array.from({length: N}, (_, i) => Math.sin(2 * Math.PI * i / N));
const BANK = (() => {
  const hz = m => m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * Math.log(6.4) / 27), top = 15 + Math.log(8) / (Math.log(6.4) / 27);
  const f = Array.from({length: BINS + 2}, (_, i) => hz(top * i / (BINS + 1)));
  return Array.from({length: BINS}, (_, b) => {
    const w = []; let at = 0;
    for (let k = 0; k < K; k++) {
      const x = k * SR / N, v = Math.max(0, Math.min((x - f[b]) / (f[b + 1] - f[b]), (f[b + 2] - x) / (f[b + 2] - f[b + 1]))) * 2 / (f[b + 2] - f[b]);
      if (v > 0) { if (!w.length) at = k; w.push(v); }
    }
    return [at, w];
  });
})();
function melOf(x) {
  const n = x.length, T = Math.floor(Math.min(3000, Math.floor(n / HOP)) / 2) * 2, out = new Float32Array(BINS * T), fr = new Float64Array(N), e = new Float64Array(K);
  let top = -1e9;
  for (let t = 0; t < T; t++) {
    for (let i = 0; i < N; i++) { let k = t * HOP - N / 2 + i; if (k < 0) k = -k; if (k >= n) k = 2 * (n - 1) - k; fr[i] = x[k] * HANN[i]; }
    /* الإشارة حقيقية: نطوي النصفين */
    for (let k = 0; k < K; k++) {
      let r = fr[0] + (k & 1 ? -fr[N / 2] : fr[N / 2]), m = 0;
      for (let i = 1, p = k; i < N / 2; i++, p += k) { if (p >= N) p -= N; r += (fr[i] + fr[N - i]) * C[p]; m += (fr[i] - fr[N - i]) * D[p]; }
      e[k] = r * r + m * m;
    }
    for (let b = 0; b < BINS; b++) { const [at, w] = BANK[b]; let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * e[at + i]; const v = Math.log10(Math.max(1e-10, s)); out[b * T + t] = v; if (v > top) top = v; }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], top - 8) + 4) / 4;
  return [out, T];
}
let SES = null;
async function hear(x) {
  const a = new Float32Array(x.length + 2 * LEAD); a.set(x, LEAD);
  const [m, T] = melOf(a), o = await SES.run({mel: new ort.Tensor('float32', m, [1, BINS, T]), riwaya: new ort.Tensor('int64', BigInt64Array.of(0n), [1])});
  const p = o.logprobs.data, V = o.logprobs.dims[2], F = o.logprobs.dims[1], step = a.length / SR / F, s = [];
  let last = 0, end = 0;
  for (let t = 0; t < F; t++) {
    let b = 0, v = -1e9;
    for (let i = 0; i < V; i++) if (p[t * V + i] > v) { v = p[t * V + i]; b = i; }
    if (b && b !== last) s.push([SYM[b], +((t + .5) * step - LEAD / SR).toFixed(3), +Math.exp(v).toFixed(3)]);
    if (b) end = t + 1;
    last = b;
  }
  return {s, end: end * step - LEAD / SR};
}
onmessage = async e => {
  const d = e.data;
  try {
    if (d.k === 'load') { SES = await ort.InferenceSession.create(new Uint8Array(d.model), {executionProviders: ['wasm'], graphOptimizationLevel: 'all'}); postMessage({k: 'ready'}); }
    else if (d.k === 'hear') { const t = performance.now(), r = await hear(d.x); postMessage({k: 'heard', id: d.id, ms: performance.now() - t, ...r}); }
  } catch (x) { postMessage({k: d.k === 'load' ? 'noload' : 'fail', id: d.id, m: String(x && x.message || x)}); }
};
