/* Hands the microphone's samples to the page, with the second they started at. Missing sound becomes zeros, so the clock stays true. */
registerProcessor('mic-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; this.begun = false; }
  process([[x]]) {
    if (!x && !this.begun) return true;
    this.begun = true;
    const size = x ? x.length : 128;
    for (let i = 0; i < size; i++) {
      this.buf[this.n++] = x ? x[i] : 0;
      if (this.n === 1024) { this.port.postMessage({ samples: this.buf, at: currentTime + (i + 1 - 1024) / sampleRate }); this.n = 0; }
    }
    return true;
  }
});
