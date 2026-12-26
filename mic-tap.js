/* Hands the microphone's samples to the page. */
registerProcessor('mic-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process([[x]]) {
    if (x) for (const v of x) { this.buf[this.n++] = v; if (this.n === 1024) { this.port.postMessage(this.buf); this.n = 0; } }
    return true;
  }
});
