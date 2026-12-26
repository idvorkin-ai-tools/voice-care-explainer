/* The workout as a list, and a synth that plays its hums. Kinds: breath, hum (the tone sounds), turn (the tone is silent
   and it is your turn), quiet (nobody makes a sound, so the room can be measured), rest (after the last turn).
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
  /** Seconds to breathe before a hum, and more after a long one. */
  const breathAfter = (len = 0) => 3 + Math.min(2, len / 4);

  /** Breaths and hums, in seconds from the start. Never runs past the chosen time. */
  function plan(minutes) {
    const list = []; let t = 0, edge = 0, before = 0;
    PHASES.forEach((p, sound) => {
      edge += p.share * minutes * 60;
      for (let i = 0; ; i++) {
        const hum = p.hums[i % p.hums.length], breath = breathAfter(before);
        if (t + breath + hum.len > edge + .01) break;
        list.push({ kind: 'breath', from: t, to: t += breath, phase: p.name, sound });
        list.push({ kind: 'hum', from: t, to: t += before = hum.len, phase: p.name, sound, at: hum.at });
      }
    });
    return list;
  }

  /** One sound on its own, tone only: 0 to 3, in the order of PHASES. The song plays its first two lines. */
  function sample(i) {
    const p = PHASES[i], list = []; let t = 0;
    for (const hum of p.hums.slice(0, 2)) {
      list.push({ kind: 'breath', from: t, to: t += 3, phase: p.name, sound: i });
      list.push({ kind: 'hum', from: t, to: t += hum.len, phase: p.name, sound: i, at: hum.at });
    }
    return list;
  }

  const QUIET = 2.6;
  /** Copy me, then your turn. minutes: the whole workout. only: one round of one sound. */
  function turns({ minutes = 0, only = null }) {
    const list = [{ kind: 'quiet', from: 0, to: QUIET, phase: '', sound: only ?? 0 }]; let t = QUIET, edge = 0, long = 0; // long: the hum you just did
    const add = (kind, len, i, hum) => list.push({ kind, from: t, to: t += len, phase: PHASES[i].name, sound: i, ...(kind !== 'breath' && hum && { at: hum.at }) });
    PHASES.forEach((p, i) => {
      if (only !== null && i !== only) return;
      edge += p.share * minutes * 60;
      p.hums.slice(0, 2).forEach((hum, j) => { add('breath', breathAfter(j ? 0 : long), i, hum); add('hum', hum.len, i, hum); });
      long = 0;
      const most = only === null ? Infinity : Math.min(2, p.hums.length);
      for (let n = 0; n < most; n++) {
        const hum = p.hums[n % p.hums.length], gap = breathAfter(long);
        if (only === null && n && t + gap + hum.len > edge + 0.01) break;
        add('breath', gap, i, hum); add('turn', long = hum.len, i, hum);
      }
    });
    add('rest', 1.2, list.at(-1).sound);
    return list;
  }

  /** Puts the whole plan on one oscillator, ahead of time. Works on live and offline contexts. */
  function schedule(ctx, out, list, base, start) {
    const osc = ctx.createOscillator(), env = ctx.createGain();
    // A soft, hum-like mix. The upper parts are what a phone speaker can actually play.
    osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(7), new Float32Array([0, 1, .55, .3, .14, .07, .03])));
    env.gain.value = 0;
    // Chromium's oscillator can put out one wild sample (14 times full scale) in a slide. Nothing louder than full scale gets past this.
    const lid = ctx.createWaveShaper(); lid.curve = new Float32Array([-1, 0, 1]);
    osc.connect(env).connect(lid).connect(out);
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
  const api = { plan, sample, turns, schedule };
  if (typeof module !== 'undefined') module.exports = api; else window.StrawGuide = api;
})();
