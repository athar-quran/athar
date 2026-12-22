/* AudioWorklet: ينقل عينات الميكروفون الخام إلى المحرك كل ~40ms. لا يحفظ شيئاً. */
registerProcessor('athar-mic',class extends AudioWorkletProcessor{
  constructor(){super();this.n=Math.round(sampleRate*.04);this.b=new Float32Array(this.n);this.i=0}
  process(inp){const c=inp[0]&&inp[0][0];if(c)for(let k=0;k<c.length;k++){this.b[this.i++]=c[k];if(this.i===this.n){const o=this.b;this.port.postMessage(o,[o.buffer]);this.b=new Float32Array(this.n);this.i=0}}return true}
});
