/* What a stretch of voice looks like in numbers: the columns of the picture, and a short text of them for Larry.
   No page and no audio devices in here, so node can test it with made-up sounds. */
(() => {
  const L = typeof module !== 'undefined' ? require('./listen.js') : window.StrawListen;
  const LOW = 80, HIGH = 4000, ROWS = 144, HOP = 1024; // Hz, Hz, rows in the picture, samples in one column (what mic-tap.js sends)
  const EDGES = [80, 250, 500, 1000, 1500, 2000, 2750, 3500, 5000]; // Hz, the bands in the numbers. The sixth and seventh are Smith's 2,000 to 3,500
  const TEXT_MAX = 3900; // the Cockpit takes 4,000 characters in one page chat message
  const hzOf = (st) => 440 * 2 ** ((st - 69) / 12), dB = (p) => 10 * Math.log10(p + 1e-12);
  const sorted = (a) => [...a].sort((x, y) => x - y), median = (a) => sorted(a)[a.length >> 1];
  const heard = (c) => c.st !== null; // a column with a clear pitch in it

  // Between even steps (overtones equally far apart) and octaves (low notes easy to see).
  const bend = (hz) => Math.log(1 + hz / 700), B0 = bend(LOW), B1 = bend(HIGH);
  const heightOf = (hz) => (bend(hz) - B0) / (B1 - B0); // 0 at the bottom, 1 at the top
  const hzAt = (h) => 700 * (Math.exp(B0 + h * (B1 - B0)) - 1);

  /** In-place FFT; the length must be a power of two and im all zero. */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
    for (let len = 2; len <= n; len <<= 1) for (let k = 0, half = len >> 1; k < half; k++) {
      const c = Math.cos(2 * Math.PI * k / len), s = -Math.sin(2 * Math.PI * k / len);
      for (let i = k; i < n; i += len) { const j = i + half, r = re[j] * c - im[j] * s, q = re[j] * s + im[j] * c; re[j] = re[i] - r; im[j] = im[i] - q; re[i] += r; im[i] += q; }
    }
  }
  /** Turns chunks of HOP samples into columns: { rows: ROWS loudness values for the picture, bottom first; bands: the power in each band;
      db: loudness; st: pitch in semitones, or null }. A full-scale tone is 0 dB in rows. */
  function columns(rate) {
    const N = rate < 32000 ? 2048 : 4096, tail = new Float32Array(N), re = new Float32Array(N), im = new Float32Array(N), hann = Float32Array.from(tail, (_, i) => (1 - Math.cos(2 * Math.PI * i / N)) / 2);
    const rows = Array.from({ length: ROWS }, (_, r) => { // higher sounds are weaker in every voice, so they get 4 dB more per octave from 500 Hz up
      const hz = hzAt((r + 0.5) / ROWS); return { from: hzAt(r / ROWS) * N / rate, to: hzAt((r + 1) / ROWS) * N / rate, mid: hz * N / rate, lift: Math.max(0, 4 * Math.log2(hz / 500)) }; });
    const track = L.tracker(rate); let last = { st: null, db: -120 }; // its newest frame lies as far back as the middle of the column, to 10 ms
    return (chunk) => {
      tail.copyWithin(0, chunk.length); tail.set(chunk, N - chunk.length);
      for (let i = 0; i < N; i++) { re[i] = tail[i] * hann[i]; im[i] = 0; }
      fft(re, im);
      const size = (k) => Math.hypot(re[k], im[k]) * 4 / N, bands = new Array(EDGES.length - 1).fill(0);
      for (let k = Math.ceil(EDGES[0] * N / rate), b = 0; k <= N / 2; k++) { while (k * rate / N >= EDGES[b + 1]) b++; if (b >= bands.length) break; bands[b] += size(k) ** 2 / 3; } // 3: a Hann window spreads one tone over 1.5 bins, and a tone's power is half its height squared
      for (const f of track.push(chunk)) last = { st: f.st !== null && f.clarity >= L.LIMITS.clarity ? f.st : null, db: f.db };
      return { ...last, bands, rows: Float32Array.from(rows, ({ from, to, mid, lift }) => {
        const k = Math.floor(mid); let v = size(k) + (size(k + 1) - size(k)) * (mid - k);
        for (let i = Math.ceil(from); i <= to; i++) v = Math.max(v, size(i));
        return 20 * Math.log10(v + 1e-9) + lift;
      }) };
    };
  }

  /** The room, from the quietest tenth of what was heard: { db, bands }, or null when the voice never paused. */
  function roomOf(cols) {
    const all = cols.filter((c) => c.db > -119); if (all.length < 10) return null;
    const db = sorted(all.map((c) => c.db))[Math.floor(all.length / 10)], loud = Math.max(...all.map((c) => c.db));
    if (loud - db < 12) return null;
    const quiet = all.filter((c) => c.db <= db + 2);
    return { db, bands: quiet[0].bands.map((_, b) => quiet.reduce((s, c) => s + c.bands[b], 0) / quiet.length) };
  }

  /* ---- What can be said about it. First guesses, 25 Dec 2026, set on made-up sounds. ---- */
  const LIMITS = {
    overRoom: 8,   // dB above the room before a column counts as voice
    same: 3,       // dB; a smaller difference in the yellow part is called the same
    level: 4,      // dB, semitones and a share of the length: takes further apart than this are not compared
    pitch: 2,
    length: 0.35,
  };
  const RING = EDGES.slice(0, -1).map((e, b) => e >= 2000 && EDGES[b + 1] <= 3500); // the yellow part
  const voiced = (cols, room) => cols.filter((c) => heard(c) && (!room || c.db > room.db + LIMITS.overRoom));
  /** The yellow part against the rest of one column, in dB, with the room's own noise taken off both; null when it doesn't stand out from the room.
      A ratio, so being louder, or closer, doesn't raise it by itself. */
  function share(col, room) {
    let ring = 0, noise = 0, rest = 0;
    col.bands.forEach((p, b) => { const v = Math.max(0, p - room.bands[b]); if (RING[b]) { ring += v; noise += room.bands[b]; } else rest += v; });
    return ring > noise && rest > 0 ? dB(ring) - dB(rest) : null;
  }
  const parts = (s) => 1000 / (1 + 10 ** (-s / 10)); // the same as parts of 1,000 of the whole sound
  /** over: dB above the room; level: dB; st: pitch; seconds: how much voice; share, parts: the yellow part. Null for what can't be told. */
  function measure({ cols, room, rate }) {
    const v = voiced(cols, room); if (!v.length) return null;
    const shares = room ? v.map((c) => share(c, room)).filter((s) => s !== null) : [], level = median(v.map((c) => c.db)), s = shares.length * 2 > v.length ? median(shares) : null;
    return { level, over: room && level - room.db, st: median(v.map((c) => c.st)), seconds: v.length * HOP / rate, share: s, parts: s === null ? null : parts(s) };
  }
  const tidy = (n) => (n >= 10 ? String(Math.round(n)) : n >= 0.1 ? n.toFixed(1) : 'under 0.1');
  /** One plain sentence or two for two takes, a then b: { when, take }. No verdict: it says what differs. */
  function compare(a, b) { // when: 'before', or 'pressed'
    const x = measure(a.take), y = measure(b.take), can = (why) => ({ same: false, say: `These two can't be compared: ${why}.` });
    if (!x || !y) return can('one of them has no clear voice in it');
    if (!a.take.room || !b.take.room) return can('one has no quiet moment to hear the room in. Wait a second after you tap, then start');
    const why = [Math.abs(x.level - y.level) > LIMITS.level && 'one was louder', Math.abs(x.st - y.st) > LIMITS.pitch && 'one was higher', Math.abs(Math.log(x.seconds / y.seconds)) > LIMITS.length && 'one was longer'].filter(Boolean);
    if (why.length) return can(`${why.join(' and ')}. Try again at the same distance, loudness and pitch`);
    const d = x.share === null || y.share === null ? null : y.share - x.share, e = a.take.effort, f = b.take.effort;
    return { same: true, d, say: `About as loud, as long and as high. ${d === null ? 'There was too little sound in the yellow part to measure.' : Math.abs(d) < LIMITS.same ? `The yellow part was about the same: ${tidy(x.parts)} and ${tidy(y.parts)} of 1,000.` : `The yellow part was ${tidy(x.parts)} of 1,000 ${a.when}, ${tidy(y.parts)} ${b.when}.`}${e && f ? ` Effort ${e} ${a.when}, ${f} ${b.when}.` : ''}` };
  }

  /* ---- Up or down: a slow walk around the starting pitch, one word at a time. It waits while he breathes. ---- */
  // Never the same words twice in a row, or nobody would notice the next step.
  const WALK = ['Now hum, and stay there', 'A little higher', 'Higher still', 'Stay there', 'A little lower', 'Lower still', 'A little lower again', 'Lower still, if it is easy', 'Stay there'];
  function newWalk(rate) {
    const n = (s) => Math.round(s * rate / HOP), me = { phase: 'quiet', word: 'Stay quiet for a moment', cols: [], room: null, base: null, st: null, rate };
    let quiet = [], step = -1, count = 0, still = 0, all = 0;
    me.push = (col) => {
      if (me.phase === 'done') return;
      all++; me.st = null;
      if (me.phase === 'quiet') {
        if (all > n(0.4)) quiet.push(col); // the first moment can hold the tap itself
        if (all < n(1.9)) return;
        me.room = { db: median(quiet.map((c) => c.db)), bands: quiet[0].bands.map((_, b) => median(quiet.map((c) => c.bands[b]))) };
        me.noisy = quiet.filter((c) => heard(c) && c.db > -50).length * 2 > quiet.length;
        me.phase = me.noisy ? 'done' : 'walk'; step = 0; me.word = me.noisy ? 'Done' : WALK[0]; return;
      }
      me.cols.push(col);
      if (voiced([col], me.room).length) { count++; still = 0; me.st = col.st; } else still++;
      if (count >= n(2.2)) { // a step is over after so much hum, however long it took
        if (!step) me.base = median(voiced(me.cols, me.room).map((c) => c.st));
        count = 0; step++; me.word = WALK[step];
      }
      if (step >= WALK.length || still > n(9) || all > n(90)) { me.phase = 'done'; me.word = 'Done'; }
    };
    return me;
  }
  /** The curve: for each semitone that was held, the median share there: [{ st, share }], low to high. */
  function curve({ cols, room, rate }) {
    const bins = new Map(); if (!room) return [];
    for (const c of voiced(cols, room)) { const st = Math.round(c.st); if (!bins.has(st)) bins.set(st, []); bins.get(st).push(share(c, room)); }
    return [...bins].map(([st, all]) => ({ st, all, ok: all.filter((s) => s !== null) })).filter(({ all, ok }) => all.length >= 0.25 * rate / HOP && ok.length >= all.length * 0.6).map(({ st, ok }) => ({ st, share: median(ok) })).sort((a, b) => a.st - b.st);
  }
  /** Where the yellow part was largest: { code, say, best }. */
  function verdict(walk) {
    if (walk.noisy) return { code: 'not-quiet', say: 'I heard a voice during the quiet part. Try again, and wait for "Now hum".' };
    const v = voiced(walk.cols, walk.room); if (v.length < 2 * walk.rate / HOP || walk.base === null) return { code: 'no-hum', say: 'I couldn\'t hear enough of a hum. Bring the phone a little closer and try again.' };
    const line = curve(walk), pitches = sorted(v.map((c) => c.st)), span = pitches[Math.floor(v.length * 0.95)] - pitches[Math.floor(v.length * 0.05)];
    if (span < 2) return { code: 'still', say: 'The pitch hardly moved, so there is nothing to compare. Try again and follow the words up and down.' };
    if (line.length < 3) return { code: 'weak', say: 'There was too little sound in the yellow part to measure. Try it on an "ee", or with the phone closer.' };
    const best = line.reduce((m, q) => (q.share > m.share ? q : m)), low = Math.min(...line.map((q) => q.share));
    if (best.share - low < LIMITS.same) return { code: 'flat', say: 'The yellow part was about the same at every pitch you tried.' };
    const off = Math.round(best.st - walk.base), steps = `${Math.abs(off)} half step${Math.abs(off) === 1 ? '' : 's'}`, edge = best === line[0] ? ' That was the lowest you held, so it may go on below.' : best === line.at(-1) ? ' That was the highest you held, so it may go on above.' : '';
    return { code: 'found', best, say: `The yellow part was largest at ${L.note(best.st)}, ${off ? `${steps} ${off > 0 ? 'above' : 'below'} where you started` : 'where you started'}.${edge}` };
  }

  /* ---- The text for Larry. tools/read-take.py reads it back. ---- */
  const LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'; // 0 is -110 dB, each next one 1.5 dB more
  const letter = (power) => LETTERS[Math.max(0, Math.min(61, Math.round((dB(power) + 110) / 1.5)))];
  function numbers({ name, rate, cols, room, effort }, steps) {
    const m = measure({ cols, room, rate });
    const n = Math.max(1, Math.ceil(0.1 * rate / HOP), Math.ceil(cols.length / steps)), parts = [];
    for (let i = 0; i < cols.length; i += n) parts.push(cols.slice(i, i + n));
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    return { name, seconds: +(cols.length * HOP / rate).toFixed(2), step: +(n * HOP / rate).toFixed(3), room: room && Math.round(room.db),
      over: m?.over == null ? null : Math.round(m.over), parts: m?.parts == null ? null : +m.parts.toPrecision(2), effort: effort || null,
      pitch: parts.map((p) => { const st = p.filter(heard).map((c) => c.st); return st.length * 2 >= p.length ? Math.round(hzOf(median(st))) : '-'; }).join(' '),
      loud: parts.map((p) => Math.round(dB(mean(p.map((c) => 10 ** (c.db / 10)))) - (room ? room.db : 0))).join(' '),
      bands: EDGES.slice(1).map((_, b) => parts.map((p) => letter(mean(p.map((c) => c.bands[b])))).join('')), roomBands: room && room.bands.map(letter).join('') };
  }
  /** title: what it is, in words. takes: [{ name, rate, cols, room }]. more: anything small to go along. Never longer than TEXT_MAX. */
  function pack({ title, exercise, takes, more }) {
    for (let steps = 150; steps > 2; steps = Math.floor(steps * 0.85)) {
      const text = `Larry, have a look at ${title}. These are numbers the page measured, not the sound.\n\ntake v1 ${JSON.stringify({ exercise, edges: EDGES, ...more, takes: takes.map((t) => numbers(t, Math.ceil(steps / takes.length))) })}`;
      if (text.length <= TEXT_MAX) return text;
    }
    throw new Error('too much for one message');
  }

  const api = { LOW, HIGH, ROWS, HOP, EDGES, TEXT_MAX, heightOf, columns, roomOf, LIMITS, voiced, share, measure, tidy, compare, newWalk, curve, verdict, pack, heard, median, hzOf, dB };
  if (typeof module !== 'undefined') module.exports = api; else window.StrawTake = api;
})();
