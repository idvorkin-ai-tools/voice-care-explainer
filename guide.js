/* The guide tone: a list of breaths and hums, and a synth that plays the list.
   Everything here is plain data plus Web Audio, so tests can render it offline. */
(() => {
  const ease = (x) => (1 - Math.cos(Math.PI * x)) / 2;
  // Each shape maps 0..1 through a hum to semitones above the base pitch.
  const steady = () => 4;
  const slide = (x) => 12 * (x < 0.5 ? ease(2 * x) : ease(2 - 2 * x));
  const hills = (x) => { const i = Math.min(2, Math.floor(x * 3)); return [4, 7, 11][i] * Math.sin(Math.PI * (x * 3 - i)) ** 2; };
  // "Happy Birthday": [semitones, beats], one row per breath.
  const TUNE = [
    [[0, .75], [0, .25], [2, 1], [0, 1], [5, 1], [4, 2]],
    [[0, .75], [0, .25], [2, 1], [0, 1], [7, 1], [5, 2]],
    [[0, .75], [0, .25], [12, 1], [9, 1], [5, 1], [4, 1], [2, 2]],
    [[10, .75], [10, .25], [9, 1], [5, 1], [7, 1], [5, 2]],
  ];
  const BEAT = 0.6;
  const line = (row) => {
    const beats = row.reduce((s, n) => s + n[1], 0);
    return { len: beats * BEAT, at: (x) => {
      let b = x * beats, from = row[0][0];
      for (const [semi, len] of row) {
        if (b < len) return from + (semi - from) * ease(Math.min(1, b / 0.12)); // short glide into each note
        b -= len; from = semi;
      }
      return from;
    } };
  };
  const PHASES = [
    { name: 'One steady note', share: .2, hums: [{ len: 7, at: steady }] },
    { name: 'Slide up, slide down', share: .4, hums: [{ len: 8, at: slide }] },
    { name: 'Three hills, each one bigger', share: .22, hums: [{ len: 8, at: hills }] },
    { name: 'Happy Birthday', share: .18, hums: TUNE.map(line) },
  ];
  const BREATH = 3;

  /** Breaths and hums, in seconds from the start. Never runs past the chosen time. */
  function plan(minutes) {
    const list = []; let t = 0, edge = 0;
    for (const p of PHASES) {
      edge += p.share * minutes * 60;
      for (let i = 0; ; i++) {
        const hum = p.hums[i % p.hums.length];
        if (t + BREATH + hum.len > edge + .01) break;
        list.push({ kind: 'breath', from: t, to: t += BREATH, phase: p.name });
        list.push({ kind: 'hum', from: t, to: t += hum.len, phase: p.name, at: hum.at });
      }
    }
    return list;
  }

  /** One sound on its own, to listen to: 0 to 3, in the order of PHASES. The song plays its first two lines. */
  function sample(i) {
    const p = PHASES[i], list = []; let t = 0;
    for (const hum of p.hums.slice(0, 2)) {
      list.push({ kind: 'breath', from: t, to: t += 0.8, phase: p.name });
      list.push({ kind: 'hum', from: t, to: t += hum.len, phase: p.name, at: hum.at });
    }
    return list;
  }

  /** Puts the whole plan on one oscillator, ahead of time. Works on live and offline contexts. */
  function schedule(ctx, out, list, base, start) {
    const osc = ctx.createOscillator(), env = ctx.createGain();
    // A soft, hum-like mix. The upper parts are what a phone speaker can actually play.
    osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(7), new Float32Array([0, 1, .55, .3, .14, .07, .03])));
    env.gain.value = 0;
    osc.connect(env).connect(out);
    for (const e of list) {
      if (e.kind !== 'hum') continue;
      const len = e.to - e.from, n = Math.ceil(len * 40), curve = new Float32Array(n + 1), t = start + e.from;
      for (let i = 0; i <= n; i++) curve[i] = base * 2 ** (e.at(i / n) / 12);
      osc.frequency.setValueCurveAtTime(curve, t, len);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(.8, t + .3);
      env.gain.setValueAtTime(.8, t + len - .4);
      env.gain.linearRampToValueAtTime(0, t + len - .02);
    }
    osc.start(start);
    osc.stop(start + list.at(-1).to + .1);
    return osc;
  }
  window.StrawGuide = { plan, sample, schedule };
})();
