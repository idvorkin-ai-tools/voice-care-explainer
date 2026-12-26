/* What the microphone heard: pitch, loudness against the room, and one plain sentence for each try.
   No page and no audio devices in here, so node can test it with made-up sounds.
   Rule for every sentence: when it is not sure, it says so and gives no verdict.
   To add an exercise: one judge in JUDGES and one line in ENDS. */
(() => {
  /** First guesses, 25 Dec 2026, set on made-up sounds. Tune them with the numbers the page keeps for each try. */
  const LIMITS = {
    clarity: 0.8,    // how alike one wave must be to the next (0..1) to count as a hum
    overRoom: 8,     // dB above the quiet stretch before anything counts as a hum
    faint: 14,       // under this many dB above the room, a gap may be the mic's fault
    minRun: 0.16,    // s; shorter bits of pitch are noise
    minHum: 0.6,     // s of hum before a try is judged at all
    breakGap: 0.1,   // s without hum that breaks a slide
    breakDip: 8,     // dB the sound must drop in that gap
    flip: 2.5,       // semitones jumped at once that break a slide
    slideMin: 4,     // semitones; under this it is one held note
    slideGood: 10,   // semitones; from here on it is a full slide
  };
  /** How a try ends by itself: longest try, silence after a hum, and wait for a first hum, in seconds. */
  const ENDS = { slide: { longest: 15, silence: 1.8, wait: 10 } };
  const HOP = 0.02, SETTLE = 0.4, QUIET = 2;

  const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const dB = (power) => 10 * Math.log10(power + 1e-12);
  const semis = (hz) => 69 + 12 * Math.log2(hz / 440); // 69 = the A at 440 Hz
  const note = (st) => { const n = Math.round(st); return ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1); };
  const round = (x, d = 1) => (Number.isFinite(x) ? +x.toFixed(d) : null);

  /** Turns raw samples into 50 frames a second: { t, st (semitones or null), clarity, db, hole }. */
  function tracker(rate) {
    const factor = Math.max(1, Math.round(rate / 12000)), r = rate / factor; // 48 and 44.1 kHz both land near 12 kHz
    const taps = 8 * factor + 1, fir = new Float32Array(taps), c = 6000 / rate; let sum = 0;
    for (let i = 0; i < taps; i++) { const x = i - (taps - 1) / 2; fir[i] = (x ? Math.sin(Math.PI * c * x) / (Math.PI * x) : c) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1))); sum += fir[i]; }
    for (let i = 0; i < taps; i++) fir[i] /= sum;
    // High-pass at 50 Hz: takes out handling rumble.
    const w = 2 * Math.PI * 50 / r, q = Math.sin(w) / Math.SQRT2, a0 = 1 + q, b = (1 + Math.cos(w)) / 2 / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - q) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const size = Math.round(r / 15), hop = Math.round(r * HOP), minLag = Math.floor(r / 1050), maxLag = Math.ceil(r / 58);
    let raw = new Float32Array(0), low = [], start = 0, zeros = 0, fed = 0; const holes = []; // holes: when samples went missing

    function frame(x) {
      let power = 0; for (const v of x) power += v * v; power /= size;
      const f = { t: (start + size / 2) / r, st: null, clarity: 0, db: dB(power), hole: false };
      f.hole = holes.some((h) => Math.abs(h - f.t) < 0.05);
      if (power < 1e-9) return f;
      // McLeod's method: compare the sound with itself, shifted. The first near-best match is one wave.
      const n = new Float32Array(maxLag + 2);
      for (let k = 0; k < maxLag + 2; k++) { let ac = 0, m = 0; for (let i = 0; i + k < size; i++) { ac += x[i] * x[i + k]; m += x[i] * x[i] + x[i + k] * x[i + k]; } n[k] = m ? (2 * ac) / m : 0; }
      const peaks = []; let k = 1; while (k < maxLag && n[k] > 0) k++;
      for (let top = 0; k <= maxLag; k++) {
        if (n[k] > 0 && (!top || n[k] > n[top]) && n[k] >= n[k - 1] && n[k] >= n[k + 1]) top = k;
        if (top && (n[k] <= 0 || k === maxLag)) { peaks.push(top); top = 0; }
      }
      const best = Math.max(0, ...peaks.map((p) => n[p])), p = peaks.find((j) => j >= minLag && n[j] >= best * 0.92);
      if (!p) return f;
      const l = n[p - 1], u = n[p + 1], hz = r / (p + (l - u) / (2 * (l - 2 * n[p] + u) || 1));
      f.clarity = n[p]; if (hz >= 60 && hz <= 1000) f.st = semis(hz);
      return f;
    }
    return { push(chunk) {
      // A real room is never exactly zero. 10 ms of zeros means the device or browser dropped sound.
      for (const v of chunk) { fed++; zeros = v === 0 ? zeros + 1 : 0; if (zeros >= rate / 100) { holes.push(fed / rate); zeros = 0; } }
      while (holes.length && holes[0] < start / r - 1) holes.shift();
      const all = new Float32Array(raw.length + chunk.length); all.set(raw); all.set(chunk, raw.length);
      let i = 0;
      for (; i + taps <= all.length; i += factor) {
        let v = 0; for (let j = 0; j < taps; j++) v += all[i + j] * fir[j];
        const y = b * (v - 2 * x1 + x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; low.push(y);
      }
      raw = all.slice(i);
      const out = []; let at = 0;
      for (; at + size <= low.length; at += hop) { out.push(frame(low.slice(at, at + size))); start += hop; }
      low = low.slice(at);
      return out;
    } };
  }

  const isHum = (f, floor) => f.st !== null && f.clarity >= LIMITS.clarity && f.db >= floor + LIMITS.overRoom && f.db > -70;
  /** Unbroken stretches of hum, as arrays of frames. */
  function runs(frames, floor) {
    const out = []; let cur = [];
    const end = () => { if (cur.length * HOP >= LIMITS.minRun) out.push(cur); cur = []; };
    for (const f of frames) {
      if (!isHum(f, floor)) { end(); continue; }
      if (cur.length && Math.abs(f.st - cur.at(-1).st) > 2) end();
      cur.push(f);
    }
    end(); return out;
  }
  /** Pitch with small wobbles taken out. */
  const steadied = (r) => r.map((_, i) => median(r.slice(Math.max(0, i - 2), i + 3).map((f) => f.st)));

  function judgeSlide(rs, frames, floor) {
    // A breath and a fresh start lower down is a new slide. A gap that carries on from where it stopped is a break.
    const phrases = [];
    for (const r of rs) {
      const p = phrases.at(-1), last = p?.at(-1).at(-1), gap = last ? r[0].t - last.t : 0;
      if (last && (gap <= 0.4 || (gap <= 1.5 && r[0].st > last.st - 4))) p.push(r); else phrases.push([r]);
    }
    const s = phrases.map((p) => {
      const st = p.flatMap(steadied); let low = Infinity, rise = 0, from = 0, to = 0;
      for (const v of st) { low = Math.min(low, v); if (v - low > rise) { rise = v - low; from = low; to = v; } }
      return { p, rise, from, to, span: Math.max(...st) - Math.min(...st), len: p.at(-1).at(-1).t - p[0][0].t };
    }).reduce((a, b) => (b.rise > a.rise ? b : a));
    const breaks = [], lost = [];
    for (let i = 1; i < s.p.length; i++) {
      const a = s.p[i - 1], b = s.p[i], t0 = a.at(-1).t, t1 = b[0].t, before = median(a.slice(-8).map((f) => f.db));
      const jump = b[0].st - a.at(-1).st, dip = before - Math.min(...frames.filter((f) => f.t >= t0 && f.t <= t1).map((f) => f.db));
      const mark = { t: round((t0 + t1) / 2, 2), st: round(a.at(-1).st), gap: round(t1 - t0, 2), jump: round(jump), dip: round(dip) };
      const flipped = Math.abs(jump) >= LIMITS.flip && Math.abs(Math.abs(jump) - 12) > 1; // a jump of just an octave is as likely to be our mistake
      const silent = t1 - t0 >= LIMITS.breakGap && dip >= LIMITS.breakDip;
      (before - floor >= LIMITS.faint && (silent || flipped) ? breaks : lost).push(mark);
    }
    const out = { marks: breaks, numbers: { rise: round(s.rise), from: round(s.from), to: round(s.to), seconds: round(s.len), overRoom: round(median(s.p.flat().map((f) => f.db)) - floor), breaks, lost } };
    if (frames.some((f) => f.hole && f.t > s.p[0][0].t && f.t < s.p.at(-1).at(-1).t)) return { ...out, marks: [], code: 'dropout', say: 'The sound from the microphone cut out for a moment, so I can\'t judge that one: please try again.' };
    const range = `from ${note(s.from)} up to ${note(s.to)}`, where = breaks.length && note(breaks[0].st);
    if (breaks.length && s.rise < LIMITS.slideMin) return { ...out, code: 'broken', say: `I heard your hum but it broke off near ${where}, so try one long hum without stopping.` };
    if (breaks.length) return { ...out, code: 'broken', say: `You rose ${range}, but the line broke ${breaks.length > 1 ? `${breaks.length} times, first ` : ''}near ${where}, so go more slowly through that spot.` };
    if (lost.length) return { ...out, code: 'unsure', say: `I heard your hum but lost track of it near ${note(lost[0].st)}, so bring the mic a little closer and try again.` };
    if (s.rise < LIMITS.slideMin) return s.span >= LIMITS.slideMin
      ? { ...out, code: 'down', say: 'That was one smooth line going down, so now start low and let it rise.' }
      : { ...out, code: 'steady', say: 'You held one steady note, so this time let it rise like a siren.' };
    if (s.rise < LIMITS.slideGood) return { ...out, code: 'short', say: `One unbroken line ${range}, so start lower or end higher next time, if that feels easy.` };
    return { ...out, code: 'good', say: `One unbroken line ${range}, so ${s.len < 2 ? 'try the next one more slowly' : 'do a few more just like it'}.` };
  }
  const JUDGES = { slide: judgeSlide };

  /** One try, fed with raw samples as they arrive. phase: settle, quiet, go, done. */
  function newTry(kind, rate) {
    const track = tracker(rate), ends = ENDS[kind], frames = [], quiet = [];
    const me = { kind, phase: 'settle', frames, floor: -100, hummed: 0, samples: 0, blank: true };
    let goAt = 0, streak = 0, lastHum = 0;
    me.push = (chunk) => {
      me.samples += chunk.length; if (me.blank) me.blank = chunk.every((v) => v === 0);
      for (const f of track.push(chunk)) {
        if (me.phase === 'done') return;
        if (me.phase === 'settle') { if (f.t >= SETTLE) me.phase = 'quiet'; continue; }
        if (me.phase === 'quiet') {
          quiet.push(f);
          if (f.t >= SETTLE + QUIET) { me.floor = Math.max(-85, median(quiet.map((q) => q.db))); me.phase = 'go'; goAt = f.t; }
          continue;
        }
        frames.push(f);
        streak = isHum(f, me.floor) ? streak + 1 : 0;
        const run = Math.round(LIMITS.minRun / HOP);
        if (streak >= run) { me.hummed += streak === run ? LIMITS.minRun : HOP; lastHum = f.t; }
        if (f.t - goAt >= ends.longest || (me.hummed >= LIMITS.minHum ? f.t - lastHum >= ends.silence : f.t - goAt >= ends.wait && f.t - lastHum >= ends.silence)) me.phase = 'done';
      }
    };
    /** The line to draw: the same stretches the verdict is made from. */
    me.line = () => runs(frames, me.floor);
    /** The verdict. Safe to call at any moment, for example when Stop is tapped. */
    me.finish = () => {
      const early = me.phase === 'settle' || me.phase === 'quiet'; me.phase = 'done';
      const rs = me.line(); let r;
      if (me.blank && me.samples) r = { code: 'blank', say: 'The microphone sent only silence, so check that it isn\'t muted or in use by another app.' };
      else if (early) r = { code: 'early', say: 'That stopped before your turn, so tap the button again and wait for "Hum now".' };
      else if (rs.flat().length * HOP < LIMITS.minHum) r = quiet.filter((f) => f.clarity > 0.9 && f.db > -45).length > quiet.length / 2
        ? { code: 'not-quiet', say: 'I heard sound during the quiet part, so stay silent until you see "Hum now".' }
        : { code: 'no-hum', say: 'I couldn\'t hear a hum, so bring the mic a little closer and try again.' };
      else r = JUDGES[kind](rs, frames, me.floor);
      return { marks: [], ...r, numbers: { room: round(me.floor), hummed: round(me.hummed), ...r.numbers } };
    };
    return me;
  }

  /** 16-bit WAV, which every phone and computer can play. */
  function wav(chunks, rate) {
    const n = chunks.reduce((s, c) => s + c.length, 0), v = new DataView(new ArrayBuffer(44 + n * 2));
    const text = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true);
    let at = 44; for (const c of chunks) for (const x of c) { v.setInt16(at, Math.max(-1, Math.min(1, x)) * 32767, true); at += 2; }
    return v.buffer;
  }

  const api = { LIMITS, tracker, newTry, wav, note, semis };
  if (typeof module !== 'undefined') module.exports = api; else window.StrawListen = api;
})();
