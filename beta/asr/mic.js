/* يجمع عينات الميكروفون في قطع صغيرة ويسلّمها للصفحة. لا يحفظ شيئاً. */
registerProcessor('athar-mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1600); this.n = 0; }
  process(i) {
    const c = i[0][0];
    if (c) for (let k = 0; k < c.length; k++) {
      this.b[this.n++] = c[k];
      if (this.n === this.b.length) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(1600); this.n = 0; }
    }
    return true;
  }
});
