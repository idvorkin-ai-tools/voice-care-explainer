/* What the microphone heard: pitch, loudness against the room, and one plain sentence for each try.
   No page and no audio devices in here, so node can test it with made-up sounds.
   Rule for every sentence: when it is not sure, it says so and gives no verdict.
   Each sound of the workout has one judge in JUDGES. */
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
    breath: 0.35,    // s; a silence this long is a breath, not a break
    flip: 2.5,       // semitones jumped at once that break a slide
    slideMin: 4,     // semitones; under this it is one held note
    slideGood: 10,   // semitones; from here on it is a full slide
    drift: 1.5,      // semitones a steady note may move
    hill: 2,         // semitones up and down again that make a hill
    hillGrow: 0.7,   // semitones each hill must add
    near: 1.5,       // semitones from the guide, in any octave, that count as on its note
    tune: 0.7,       // share of the hum that must follow the tune
  };
  const HOP = 0.02, EARLY = 0.3, LATE = 1; // s around a turn that still belong to it

  const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const quantile = (a, q) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))];
  const dB = (power) => 10 * Math.log10(power + 1e-12);
  const semis = (hz) => 69 + 12 * Math.log2(hz / 440); // 69 = the A at 440 Hz
  const note = (st) => { const n = Math.round(st); return ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1); };
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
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

  /** The places between stretches of hum: breaths, breaks (it stopped for a moment or flipped), and those we can't be sure of (lost). */
  function gaps(p, frames, floor) {
    const breaks = [], breaths = [], lost = [];
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], t0 = a.at(-1).t, t1 = b[0].t, before = median(a.slice(-8).map((f) => f.db));
      const jump = b[0].st - a.at(-1).st, dip = before - Math.min(...frames.filter((f) => f.t >= t0 && f.t <= t1).map((f) => f.db));
      const mark = { t: round((t0 + t1) / 2, 2), st: round(a.at(-1).st), gap: round(t1 - t0, 2), jump: round(jump), dip: round(dip) };
      const flipped = Math.abs(jump) >= LIMITS.flip && Math.abs(Math.abs(jump) - 12) > 1; // a jump of just an octave is as likely to be our mistake
      const silent = t1 - t0 >= LIMITS.breakGap && dip >= LIMITS.breakDip;
      // The same note at the same strength on both sides, a moment apart: the measuring slipped, not the hum.
      if (before - floor >= LIMITS.faint && !silent && Math.abs(jump) < LIMITS.flip && dip < LIMITS.breakDip && t1 - t0 < 0.15) continue;
      (before - floor < LIMITS.faint || !(silent || flipped) ? lost : silent && t1 - t0 >= LIMITS.breath ? breaths : breaks).push(mark);
    }
    for (const m of breaths) m.breath = true;
    return { breaks, breaths, lost, marks: [...breaths, ...breaks], unbroken: lost.length ? null : !breaks.length && !breaths.length };
  }
  const UNSURE = 'I lost track of your hum for a moment, so bring the mic a little closer.';

  function judgeSteady(rs, frames, floor, e) {
    const { breaks, breaths, lost, marks, unbroken } = gaps(rs, frames, floor), st = rs.flatMap(steadied).slice(8, -8), drift = quantile(st, 0.95) - quantile(st, 0.05), held = rs.flat().length * HOP;
    const out = { marks, unbroken, numbers: { held: round(held), drift: round(drift), breaks, breaths, lost } };
    if (breaks.length) return { ...out, code: 'broken', say: `Your hum broke ${breaks.length > 1 ? `${breaks.length} times` : 'once'}, so use a little less air and keep it going.` };
    if (lost.length) return { ...out, code: 'unsure', say: UNSURE };
    if (breaths.length) return { ...out, code: 'breath', say: 'You took a breath partway, which is always fine, so just carry on.' };
    if (drift > LIMITS.drift) return { ...out, code: 'drift', say: 'One unbroken hum, but the note wandered, so pick an easy note and stay on it.' };
    if (held < (e.to - e.from) * 0.55) return { ...out, code: 'short', say: `A steady hum for ${Math.round(held)} seconds, so take a fuller breath to hold it longer.` };
    return { ...out, code: 'good', say: 'One steady, unbroken hum, so do the next one just the same.' };
  }

  function judgeSlide(rs, frames, floor) {
    // A breath and a fresh start lower down is a new slide. A gap that carries on from where it stopped is a break.
    const phrases = [];
    for (const r of rs) {
      const p = phrases.at(-1), last = p?.at(-1).at(-1), gap = last ? r[0].t - last.t : 0;
      if (last && (gap <= 0.4 || (gap <= 3 && (r[0].st > last.st - 4 || Math.max(...r.map((f) => f.st)) < r[0].st + 4)))) p.push(r); else phrases.push([r]);
    }
    const s = phrases.map((p) => {
      const st = p.flatMap(steadied); let low = Infinity, rise = 0, from = 0, to = 0;
      for (const v of st) { low = Math.min(low, v); if (v - low > rise) { rise = v - low; from = low; to = v; } }
      return { p, rise, from, to, span: Math.max(...st) - Math.min(...st) };
    }).reduce((a, b) => (b.rise > a.rise ? b : a));
    const { breaks, breaths, lost, marks, unbroken } = gaps(s.p, frames, floor);
    const out = { marks, unbroken, numbers: { rise: round(s.rise), from: round(s.from), to: round(s.to), breaks, breaths, lost } };
    const range = `from ${note(s.from)} up to ${note(s.to)}`, where = breaks.length && note(breaks[0].st);
    if (breaks.length && s.rise < LIMITS.slideMin) return { ...out, code: 'broken', say: `Your hum broke off near ${where}, so try one long hum without stopping.` };
    if (breaks.length) return { ...out, code: 'broken', say: `You rose ${range}, but it broke ${breaks.length > 1 ? `${breaks.length} times, first ` : ''}near ${where}, so go gently through that spot.` };
    if (lost.length) return { ...out, code: 'unsure', say: UNSURE };
    if (breaths.length) return { ...out, code: 'breath', say: `You took a breath near ${note(breaths[0].st)}, which is always fine, so try a fuller breath before the next slide.` };
    if (s.rise < LIMITS.slideMin) return s.span >= LIMITS.slideMin
      ? { ...out, code: 'down', say: 'One smooth line going down, so next time start low and let it rise first.' }
      : { ...out, code: 'steady', say: 'You held one steady note, so this time let it rise like a slow siren.' };
    if (s.rise < LIMITS.slideGood) return { ...out, code: 'short', say: `One unbroken line ${range}, so go a little lower or higher next time, if that feels easy.` };
    return { ...out, code: 'good', say: `One unbroken line ${range}, so do the next one just the same.` };
  }

  /** Tops that rise and fall by at least LIMITS.hill semitones. */
  function findHills(r) {
    const st = steadied(r), out = []; let left = 0, top = -1, low = -1;
    const add = () => out.push({ t: r[top].t, st: st[top], height: st[top] - Math.min(st[left], st[low]) });
    for (let i = 1; i < st.length; i++) {
      if (top < 0) { if (st[i] < st[left]) left = i; else if (st[i] - st[left] >= LIMITS.hill) top = i; }
      else if (low < 0) { if (st[i] > st[top]) top = i; else if (st[top] - st[i] >= LIMITS.hill) low = i; }
      else if (st[i] < st[low]) low = i;
      else if (st[i] - st[low] >= LIMITS.hill) { add(); left = low; top = i; low = -1; }
    }
    if (low >= 0) add();
    return out;
  }
  function judgeHills(rs, frames, floor) {
    const g = gaps(rs, frames, floor), { breaks, lost } = g;
    // Between two hills is a good place to breathe, so a silence down there is part of the plan.
    const lowest = Math.min(...rs.flatMap(steadied)), breaths = g.breaths.filter((m) => Math.min(m.st, m.st + m.jump) - lowest > 3), planned = g.breaths.length - breaths.length;
    // Tiny drop-outs inside a hum are joined, so they don't cut a hill in two.
    const joined = []; for (const r of rs) { const l = joined.at(-1); if (l && r[0].t - l.at(-1).t < 0.15 && Math.abs(r[0].st - l.at(-1).st) < 2.5) l.push(...r); else joined.push([...r]); }
    const h = joined.flatMap(findHills), n = h.length, sizes = h.map((x) => round(x.height)), count = ['', 'one', 'two', 'three', 'four'][n] || String(n);
    const out = { marks: [...breaths, ...breaks], unbroken: lost.length ? null : !breaks.length && !breaths.length, numbers: { hills: sizes, planned, breaths, breaks, lost } };
    if (lost.length) return { ...out, code: 'unsure', say: UNSURE };
    if (breaths.length) return { ...out, code: 'breath', say: 'You took a breath partway up a hill, which is always fine, but between two hills is easier.' };
    if (breaks.length && n < 2) return { ...out, code: 'broken', say: 'Your hum broke before the hills were done, so try smaller hills.' };
    if (!n) return { ...out, code: 'none', say: 'I heard your hum but no hills in it, so let the note climb and fall.' };
    if (n === 1) return { ...out, code: 'one', say: 'One clear hill, so follow it with two more, each a bit bigger.' };
    const steps = h.slice(1).map((x, i) => x.height - h[i].height), total = h[n - 1].height - h[0].height;
    if (steps.every((d) => d >= LIMITS.hillGrow)) return { ...out, code: 'good', say: `I heard ${count} hills, each higher than the last, so do the next ones just the same.` };
    if (total >= 2 * LIMITS.hillGrow) return { ...out, code: 'uneven', say: `I heard ${count} hills and the last beat the first, so now make every hill bigger than the one before.` };
    if (total <= -2 * LIMITS.hillGrow) return { ...out, code: 'shrinking', say: `I heard ${count} clear hills but they got smaller, so save the biggest for last.` };
    return { ...out, code: 'same', say: `I heard ${count} clear hills of about the same size, so start smaller and build up.` };
  }

  /** A song may have gaps between its notes, and any key will do. It either follows the tune or gets no verdict. */
  function judgeSong(rs, _frames, _floor, e) {
    const hum = rs.flat(), held = hum.length * HOP; let best = 0;
    for (let late = -0.3; late <= 0.7; late += 0.05) {
      const d = hum.map((f) => { const x = (f.t - late - e.from) / (e.to - e.from); return x < 0 || x > 1 ? null : f.st - e.at(x); }).filter((v) => v !== null);
      if (d.length < hum.length * 0.7) continue;
      const key = median(d); best = Math.max(best, d.filter((v) => Math.abs(v - key) <= 1).length / hum.length);
    }
    const follows = best >= LIMITS.tune && held >= (e.to - e.from) * 0.5;
    return { marks: [], unbroken: null, code: follows ? 'good' : 'heard', numbers: { held: round(held), tune: round(best, 2) }, say: follows ? 'I could hear the tune in that line, so carry on with the next.' : `I heard you hum for ${Math.max(1, Math.round(held))} second${held < 1.5 ? '' : 's'}, so carry on with the next line.` };
  }
  const JUDGES = [judgeSteady, judgeSlide, judgeHills, judgeSong]; // in the order of the workout

  /**
   * Listens through a workout. list: from StrawGuide.turns. base: the guide's lowest note in Hz.
   * push(samples, second) takes the sound with its time in the workout. Only the quiet part, the breaths and the turns
   * are used: what the microphone hears while the tone plays is thrown away.
   */
  function newWorkout({ rate, list, base }) {
    const track = tracker(rate), quiet = [], turns = list.filter((e) => e.kind === 'turn').map((e) => ({ e, frames: [], sound: [], from: 0, octave: null, result: null }));
    const me = { turns, floor: null, hummed: 0, blank: true, noisy: false, turn: null };
    let zero = null, breath = null, calm = [];
    /** Semitones to the guide in the nearest octave, forgiving a start 0.3 s early or 0.6 s late. */
    const off = (f, e, octave) => {
      let best = Infinity;
      for (let late = -0.3; late <= 0.61; late += 0.1) { const x = (f.t - late - e.from) / (e.to - e.from); if (x < 0 || x > 1) continue; const d = f.st - semis(base) - e.at(x) - 12 * (octave ?? 0); if (Math.abs(d) < Math.abs(best)) best = d; }
      return best;
    };
    function close(turn) {
      const rs = runs(turn.frames, me.floor), held = rs.flat().length * HOP, t0 = rs[0]?.[0].t, t1 = rs.at(-1)?.at(-1).t; let r;
      if (me.blank) r = { code: 'blank', say: 'The microphone sends only silence, so check that it isn\'t muted.' };
      else if (turn.frames.some((f) => f.hole && (!rs.length || (f.t > t0 && f.t < t1)))) r = { code: 'dropout', say: 'The sound from the microphone cut out for a moment, so I can\'t judge that one.' };
      else if (held < LIMITS.minHum) r = me.noisy ? { code: 'not-quiet', say: 'I heard sound while the room should be quiet, so stop and start again in silence.' } : { code: 'no-hum', say: 'I couldn\'t hear a hum that time, so bring the mic closer if you did.' };
      else { r = JUDGES[turn.e.sound](rs, turn.frames, me.floor, turn.e); me.hummed += held; }
      const heard = !['blank', 'dropout', 'no-hum', 'not-quiet'].includes(r.code);
      turn.result = { marks: [], unbroken: null, ...r, heard, numbers: { room: round(me.floor), overRoom: heard ? round(median(rs.flat().map((f) => f.db)) - me.floor) : null, hummed: round(held), ...r.numbers } };
    }
    me.push = (samples, at) => {
      zero ??= at; if (me.blank) me.blank = samples.every((v) => v === 0);
      const inside = turns.find((q) => at + samples.length / rate > q.e.from - EARLY && at < q.e.to + LATE);
      if (inside) { if (!inside.sound.length) inside.from = at; inside.sound.push(Int16Array.from(samples, (v) => Math.max(-1, Math.min(1, v)) * 32767)); }
      for (const f of track.push(samples)) {
        f.t += zero;
        const e = list.find((q) => f.t >= q.from && f.t < q.to);
        if (me.floor === null) {
          if (e?.kind === 'quiet') { if (f.t > e.from + 0.4) quiet.push(f); continue; }
          if (!quiet.length) continue;
          me.floor = Math.max(-85, median(quiet.map((q) => q.db))); me.noisy = quiet.filter((q) => q.clarity > 0.9 && q.db > -45).length > quiet.length / 2;
        }
        // A breath quieter than the first quiet part gives a better idea of the room.
        if (e?.kind === 'breath') { if (breath !== e) { breath = e; calm = []; } if (f.t > e.from + 1) calm.push(f.db); }
        else if (breath && calm.length > 25) { const m = median(calm); if (m < me.floor - 3) { me.floor = Math.max(-85, m); me.noisy = false; } breath = null; }
        const turn = turns.find((q) => f.t >= q.e.from - EARLY && f.t < q.e.to + LATE) || null;
        if (me.turn && me.turn !== turn && !me.turn.result) close(me.turn);
        me.turn = turn; turn?.frames.push(f);
      }
    };
    /** Your line for the picture: stretches of { t, st, near }, st in semitones above the guide's lowest note, in its octave. */
    me.line = (turn) => {
      const rs = runs(turn.frames, me.floor), hum = rs.flat(); if (!hum.length) return [];
      turn.octave ??= Math.round(median(hum.slice(0, 10).map((f) => off(f, turn.e, 0)).filter(Number.isFinite)) / 12) || 0;
      return rs.map((r) => r.map((f) => ({ t: f.t, st: f.st - semis(base) - 12 * turn.octave, near: Math.abs(off(f, turn.e, turn.octave)) <= LIMITS.near })));
    };
    /** How the last 0.8 s went: with, high, low, silent, or nothing when it is too early or unsure. */
    me.now = () => {
      const turn = me.turn; if (!turn || turn.frames.length < 55) return '';
      const last = turn.frames.slice(-40), hum = last.filter((f) => isHum(f, me.floor)); if (last.some((f) => f.hole)) return '';
      if (hum.length < 8) return 'silent'; if (hum.length < 25) return '';
      me.line(turn); const d = hum.map((f) => off(f, turn.e, turn.octave)).filter(Number.isFinite); if (d.length < 20) return '';
      if (d.filter((v) => Math.abs(v) <= LIMITS.near).length >= d.length * 0.6) return 'with';
      return median(d) > 0 ? 'high' : 'low';
    };
    me.last = () => turns.filter((q) => q.result).at(-1) || null;
    me.sum = () => { const done = turns.filter((q) => q.result), heard = done.filter((q) => q.result.heard), known = heard.filter((q) => q.result.unbroken !== null); return { turns: done.length, heard: heard.length, judged: known.length, unbroken: known.filter((q) => q.result.unbroken).length, hummed: me.hummed }; };
    /** The turns that were heard, one after the other: their sound, and where each starts in it. */
    me.tape = () => { let t = 0; const chunks = [], parts = []; for (const q of turns) if (q.result?.heard) { const len = q.sound.reduce((s, c) => s + c.length, 0) / rate; parts.push({ turn: q, from: t, to: t += len }); chunks.push(...q.sound); } return { chunks, parts, seconds: t }; };
    return me;
  }

  /** 16-bit WAV, which every phone and computer can play. chunks: Float32Array or Int16Array. */
  function wav(chunks, rate) {
    const n = chunks.reduce((s, c) => s + c.length, 0), v = new DataView(new ArrayBuffer(44 + n * 2));
    const text = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true);
    let at = 44; for (const c of chunks) { const k = c instanceof Float32Array ? 32767 : 1; for (const x of c) { v.setInt16(at, k === 1 ? x : Math.max(-1, Math.min(1, x)) * k, true); at += 2; } }
    return v.buffer;
  }

  const api = { LIMITS, tracker, newWorkout, wav, note, semis, clock };
  if (typeof module !== 'undefined') module.exports = api; else window.StrawListen = api;
})();
