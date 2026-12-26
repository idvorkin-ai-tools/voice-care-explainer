/* A live picture of the voice (a spectrogram) by the "Hum" step: time runs sideways, height is frequency, brightness is energy.
   Four ways to use it: live, a guided walk up and down, and two pairs of takes side by side. What the numbers mean is in take.js.
   Pictures and plain numbers only: nothing in here says whether a voice is good. */
(() => {
  const $ = (id) => document.getElementById(id), L = window.StrawListen, T = window.StrawTake, { ROWS, HOP, heightOf } = T;
  const LIVE_SECONDS = 6;
  const TOP = -30, RANGE = 50, FAINT = -62; // dB: the brightest colour starts here, how far down it stays visible, and what counts as silence
  const BAND = [2000, 3500]; // Hz, where Smith (2005) measured more energy in resonant voice

  const peak = (cols) => cols.reduce((m, c) => { for (const v of c.rows) if (v > m) m = v; return m; }, -120);

  /* ---- Numbers to a picture ---- */
  const STOPS = [[0, 10, 26, 64], [.3, 44, 78, 158], [.6, 206, 82, 76], [.82, 247, 176, 106], [1, 255, 247, 230]];
  const COLORS = Array.from({ length: 256 }, (_, i) => { const v = i / 255, k = Math.max(1, STOPS.findIndex((s) => s[0] >= v)), a = STOPS[k - 1], b = STOPS[k], f = (v - a[0]) / (b[0] - a[0]); return [1, 2, 3].map((c) => a[c] + (b[c] - a[c]) * f); });
  const small = document.createElement('canvas'), sg = small.getContext('2d');
  /** span: columns that fit across. top: dB of the brightest colour. at: 0..1 of the span, where the playback line stands. right: newest at the right edge. */
  function paint(canvas, { cols = [], span, top = TOP, at = null, right = false }) {
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d), g = canvas.getContext('2d');
    if (!w) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const left = 38 * d, wide = w - left;
    g.fillStyle = `rgb(${STOPS[0].slice(1)})`; g.fillRect(0, 0, w, h);
    if (cols.length) {
      small.width = cols.length; small.height = ROWS;
      const img = sg.createImageData(cols.length, ROWS);
      cols.forEach((col, x) => { for (let r = 0; r < ROWS; r++) { const c = COLORS[Math.max(0, Math.min(255, Math.round(255 * (1 + (col.rows[r] - top) / RANGE))))], i = 4 * ((ROWS - 1 - r) * cols.length + x); img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255; } });
      sg.putImageData(img, 0, 0);
      const cw = cols.length / span * wide; g.drawImage(small, right ? w - cw : left, 0, cw, h);
    }
    const y = (hz) => h * (1 - heightOf(hz));
    g.fillStyle = '#0e2456'; g.fillRect(0, 0, left, h);
    g.font = `600 ${12 * d}px Figtree, sans-serif`; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const hz of [200, 500, 1000, 2000, 3000]) { g.fillStyle = '#d5e0f7'; g.fillText(hz, left - 7 * d, y(hz)); g.fillStyle = 'rgb(255 255 255/.16)'; g.fillRect(left, y(hz), wide, d); }
    g.fillStyle = '#ffd166'; g.fillRect(left - 3 * d, y(BAND[1]), 3 * d, y(BAND[0]) - y(BAND[1]));
    if (at !== null) { g.fillStyle = '#fff'; g.fillRect(left + Math.min(1, at) * wide - d, 0, 2.5 * d, h); }
  }

  /** The curve of the walk: pitch across, the yellow part's share up. st: where the voice is now. */
  function paintCurve(canvas, { line = [], base = null, st = null, best = null }) {
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d), g = canvas.getContext('2d');
    if (!w) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.fillStyle = `rgb(${STOPS[0].slice(1)})`; g.fillRect(0, 0, w, h); g.font = `600 ${13 * d}px Figtree, sans-serif`; g.fillStyle = '#d5e0f7'; g.textBaseline = 'alphabetic';
    g.textAlign = 'left'; g.fillText('More in the yellow part', 12 * d, 22 * d); g.fillText('Lower', 12 * d, h - 12 * d); g.textAlign = 'right'; g.fillText('Higher', w - 12 * d, h - 12 * d);
    if (base === null) return;
    const all = [...line.map((q) => q.st), base - 6, base + 6, st ?? base], lo = Math.min(...all), hi = Math.max(...all), x = (v) => w * (0.06 + 0.88 * (v - lo) / (hi - lo)), ground = h - 40 * d;
    g.fillStyle = 'rgb(255 255 255/.28)'; g.fillRect(x(base) - d / 2, 34 * d, d, ground - 34 * d); g.textAlign = 'center'; g.fillStyle = '#d5e0f7'; g.fillText('start', x(base), h - 12 * d);
    if (line.length) {
      const s = line.map((q) => q.share), mid = (Math.max(...s) + Math.min(...s)) / 2, half = Math.max(5, (Math.max(...s) - Math.min(...s)) / 2), y = (v) => ground - 18 * d - (ground - 76 * d) * (0.5 + (v - mid) / half / 2);
      g.beginPath(); line.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](x(q.st), y(q.share))); g.lineWidth = 3 * d; g.lineJoin = 'round'; g.strokeStyle = '#8fb4ee'; g.stroke();
      for (const q of line) { const top = q.st === best?.st; g.beginPath(); g.arc(x(q.st), y(q.share), (top ? 10 : 5) * d, 0, 7); g.fillStyle = top ? '#ffd166' : '#f3f7ff'; g.fill(); }
      if (best) { g.fillStyle = '#ffd166'; g.fillText(L.note(best.st), x(best.st), y(best.share) - 16 * d); }
    }
    if (st !== null) { g.beginPath(); g.arc(x(st), ground, 8 * d, 0, 7); g.fillStyle = '#e2574c'; g.fill(); }
  }

  /* ---- What is on the page ---- */
  const say = (now, next = '') => { $('sg-now').textContent = now; $('sg-next').textContent = next; };
  const slot = (name, how) => ({ name, how, canvas: $(`sg-${name}`), rec: $(`sg-rec-${name}`), play: $(`sg-play-${name}`), take: null }); // take: { cols, room, rate, sound, seconds, effort }
  const MODES = {
    live: { go: 'Show my voice', ready: ['Hum, and watch it draw', 'Tap "Show my voice", stay quiet for a second, then make an easy "mmm".'] },
    walk: { go: 'Start', ready: ['Where is there most?', 'Tap Start and follow the words. Hum, or hold an "ee". Breathe whenever you like: it waits. Never go where it feels hard.'] },
    mary: { ready: ['Say it both ways', 'Record one of each, from the same distance.'], seconds: 4, title: 'my "Mary"', slots: [slot('pressed', ['Wait, then say "Mary", pressed', 'A light squeeze in the throat is enough. It stops by itself.']), slot('resonant', ['Wait, then say "Mary", resonant', 'Let it buzz at your lips, throat easy. It stops by itself.'])] },
    straw: { ready: ['Before the straw, then after', 'Record one now and one when you come back.'], seconds: 6, title: 'the same sound before and after the straw', slots: ['before', 'after'].map((n) => slot(n, ['Wait, then "mmm-ee"', 'Hold the "ee" for about three seconds. It stops by itself.'])) },
  };
  const slots = [...MODES.mary.slots, ...MODES.straw.slots], modeOf = (s) => Object.values(MODES).find((m) => m.slots?.includes(s));
  let mode = 'live', live = { cols: [], span: 1, room: null }, walk = null, rated = null; // rated: the slot the effort question is about
  let busy = null, own = false; // busy: { stop } of whatever is running. own: this file is sending the event
  const tell = (event) => { own = true; document.dispatchEvent(event); own = false; };
  function show(mic, on) { $('sg-lamp').hidden = $('bar-mic').hidden = !mic; tell(new CustomEvent('coach-sound', { detail: { mic, on } })); ask.show(); }
  const paintLive = (canvas = $('sg-live'), pic = live) => paint(canvas, { ...pic, top: Math.max(TOP, peak(pic.cols)), right: true });
  /** Both takes of a pair share one colour scale and one time scale, so they can be compared. */
  function paintTakes(playing = null, at = null) {
    for (const { slots: pair } of Object.values(MODES)) if (pair) {
      const kept = pair.filter((s) => s.take).map((s) => s.take.cols), top = Math.max(TOP, ...kept.map(peak)), span = Math.max(48, ...kept.map((c) => c.length));
      for (const s of pair) paint(s.canvas, { cols: s.take?.cols, span, top, at: s === playing ? at * s.take.cols.length / span : null });
    }
  }
  const paintWalk = () => paintCurve($('sg-curve'), walk ? { line: T.curve(walk), base: walk.base, st: walk.st, best: walk.found?.best } : {});
  const paintAll = () => { paintLive(); paintTakes(); paintWalk(); };

  /** The live numbers: the last half second of voice, so they don't jump. All: the middle of the whole picture. */
  function count(all = false) {
    const room = live.room = [T.roomOf(live.cols), live.room].filter(Boolean).sort((a, b) => a.db - b.db)[0] || null; // the quietest it has heard
    const m = room && live.cols.length && T.measure({ ...live, cols: all ? live.cols : live.cols.slice(-Math.round(0.5 * live.rate / HOP)) });
    $('sg-over').closest('dl').classList.toggle('old', !m); if (!m) return; // the last numbers stay, dimmed, while he breathes
    $('sg-over').textContent = Math.round(m.over); $('sg-parts').textContent = m.parts === null ? '–' : T.tidy(m.parts); $('sg-parts-of').textContent = m.parts === null ? 'too little to measure' : 'of 1,000 parts of the sound';
  }
  /** Numbers under each take, one sentence for two, and the effort question. */
  function facts() {
    for (const s of slots) {
      const m = s.take && T.measure(s.take), put = (what, words) => { $(`sg-${what}-${s.name}`).textContent = words; };
      put('over', m && m.over !== null ? `${Math.round(m.over)} dB` : '–'); put('parts', !m ? '–' : m.parts === null ? 'too little' : `${T.tidy(m.parts)} of 1,000`); put('effort', s.take?.effort ? `${s.take.effort} of 10` : '–');
    }
    for (const [name, { slots: pair }] of Object.entries(MODES)) if (pair) {
      const p = $(`sg-said-${name}`), both = pair.every((s) => s.take); p.hidden = !both;
      if (both) p.textContent = T.compare(...pair.map((s) => ({ when: s.name, take: s.take }))).say;
    }
    const here = rated && modeOf(rated) === MODES[mode]; $('sg-effort').hidden = !here; if (!here) return;
    $('sg-effort-h').textContent = `How much effort did that take? (${rated.name})`;
    for (const b of $('sg-effort-row').children) b.setAttribute('aria-pressed', String(+b.textContent === rated.take.effort));
  }
  for (let i = 1; i <= 10; i++) { const b = document.createElement('button'); b.type = 'button'; b.textContent = i; b.onclick = () => { rated.take.effort = i; facts(); ask.update(); }; $('sg-effort-row').append(b); }

  const ask = AskLarry($('sg-ask'), () => {
    if (busy?.mic) return null;
    if (mode === 'live') return live.cols.some(T.heard) ? { title: 'my hum', exercise: 'hum', takes: [{ name: 'hum', ...live }] } : null;
    if (mode === 'walk') return walk?.found && walk.cols.some(T.heard) ? { title: 'where the yellow part was largest as I went up and down', exercise: 'up-down', more: { found: walk.found.say, curve: T.curve(walk).map((q) => [L.note(q.st), +q.share.toFixed(1)]) }, takes: [{ name: 'walk', ...walk }] } : null;
    const { slots: pair, title } = MODES[mode], kept = pair.filter((s) => s.take); if (!kept.length) return null;
    return { title: `${title} (${kept.map((s) => s.name).join(' and ')})`, exercise: mode, more: kept.length > 1 ? { page: $(`sg-said-${mode}`).textContent } : {}, takes: kept.map((s) => ({ name: s.name, ...s.take })) };
  });
  function setMode(to) {
    busy?.stop(); mode = to;
    for (const e of document.querySelectorAll('#spectrum [data-mode]')) e.hidden = e.dataset.mode !== mode;
    $('sg-go').hidden = !MODES[mode].go; $('sg-go').textContent = MODES[mode].go || ''; say(...MODES[mode].ready); facts(); ask.update(); paintAll();
  }
  for (const r of document.querySelectorAll('[name=sg-mode]')) r.onchange = () => setMode(r.value);

  /* ---- The microphone ---- */
  // ponytail: session, newContext, REFUSED and the start-up in listen() are copied from coach.js, which was being replaced at the time. Merge them with the workout's microphone code.
  const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* only Safari has it */ } };
  const newContext = () => new (window.AudioContext || window.webkitAudioContext)();
  const REFUSED = {
    NotAllowedError: ['The microphone is blocked', 'Allow it for this page in your browser\'s settings, then try again. The rest of the page works without it.'],
    NotFoundError: ['No microphone found', 'Plug one in or connect a headset, then try again.'],
    NotReadableError: ['Another app is using the microphone', 'Close it, or end the call, then try again.'],
  };
  /** Without a slot it only draws or walks up and down, and keeps no sound. With one it records a short take. */
  async function listen(slot = null) {
    const walking = !slot && mode === 'walk';
    if (!navigator.mediaDevices?.getUserMedia) { say('This browser can\'t use a microphone here', 'Open the page over https in Safari, Edge or Chrome. The rest works without it.'); return; }
    tell(new Event('guide-start')); tell(new CustomEvent('coach-sound', { detail: { mic: false, on: true } })); // the mic coach and the guide tone go quiet first
    session('play-and-record'); // left on "playback", an iPhone refuses the microphone
    const button = slot ? slot.rec : $('sg-go'), label = button.textContent, ctx = newContext(), chunks = [], cols = []; ctx.resume().catch(() => {}); // must start inside the tap
    let stream = null, node = null, watch = 0, lock = null, heardAt = 0, pic = live;
    const me = busy = { mic: true, stop(why = null) {
      if (busy !== me) return;
      busy = null; clearInterval(watch); if (node) { node.disconnect(); if (node.port) node.port.onmessage = null; node.onaudioprocess = null; }
      stream?.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); lock?.then((l) => l?.release()).catch(() => {});
      session('playback'); button.textContent = label; button.classList.remove('stop'); show(false, false);
      if (slot) paintTakes();
      if (why) say(...why);
      else if (slot && cols.length) keep(slot, cols, chunks, ctx.sampleRate);
      else if (walking && cols.length) { walk.st = null; walk.found = T.verdict(walk); say(walk.found.best ? `Most at ${L.note(walk.found.best.st)}, this time` : 'Done', walk.found.say); paintWalk(); }
      else if (!slot && cols.length) { say('Microphone off', 'The last few seconds stay on the picture.'); count(true); }
      else say(...MODES[mode].ready);
      ask.update();
    } };
    button.textContent = slot ? 'Stop' : 'Stop the microphone'; button.classList.add('stop'); $('sg-now').parentElement.scrollIntoView({ block: 'start' }); // the words, the picture and Stop then fit one phone screen
    say('Allow the microphone', 'Your browser may ask you first.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } } });
      if (busy !== me) { stream.getTracks().forEach((t) => t.stop()); return; } // stopped while the browser was asking
      show(true, true);
      const column = T.columns(ctx.sampleRate), most = Math.round((modeOf(slot)?.seconds || 0) * ctx.sampleRate / HOP), span = Math.round(LIVE_SECONDS * ctx.sampleRate / HOP);
      if (slot) pic = { cols, span: most }; else if (walking) walk = T.newWalk(ctx.sampleRate); else live = pic = { cols: [], span, rate: ctx.sampleRate, room: null };
      const heard = (chunk) => {
        if (busy !== me) return;
        heardAt = performance.now(); const col = column(chunk);
        if (walking) { walk.push(col); if (!cols.length) cols.push(col); if (walk.phase === 'done') me.stop(); return; }
        if (!slot) { live.cols.push(col); if (live.cols.length > span) live.cols.shift(); if (!cols.length) cols.push(col); return; } // only a sign that something was heard
        cols.push(col); chunks.push(new Float32Array(chunk)); if (cols.length >= most) me.stop();
      };
      const source = ctx.createMediaStreamSource(stream);
      if (ctx.audioWorklet) {
        await ctx.audioWorklet.addModule('mic-tap.js'); if (busy !== me) return;
        node = new AudioWorkletNode(ctx, 'mic-tap', { channelCount: 1, channelCountMode: 'explicit' }); node.port.onmessage = (e) => heard(e.data);
      } else { node = ctx.createScriptProcessor(HOP, 1, 1); node.onaudioprocess = (e) => heard(e.inputBuffer.getChannelData(0)); }
      // Browsers only run what leads to the speaker. This path carries silence.
      const mute = ctx.createGain(); mute.gain.value = 0; source.connect(node).connect(mute).connect(ctx.destination);
      await ctx.resume(); if (busy !== me) return;
    } catch (e) { me.stop(REFUSED[e.name] || ['The microphone didn\'t start', `Close other apps that use it, reload the page and try again. (${e.name})`]); return; }
    lock = navigator.wakeLock?.request('screen').catch(() => null);
    const cut = ['The microphone was cut off', 'A call or another app may have taken it. Tap to try again.'];
    for (const t of stream.getTracks()) t.onended = () => me.stop(cut);
    heardAt = performance.now(); watch = setInterval(() => { if (performance.now() - heardAt > 3000) me.stop(cut); }, 500); // something took the microphone
    if (slot) say(...slot.how); else if (!walking) say('Quiet for a second, then hum', 'Then open the "mmm" into "ee". New sound comes in at the right.');
    let word = '', next = 0;
    const draw = () => {
      if (busy !== me) return;
      if (!walking) paintLive(slot?.canvas, pic);
      else if (walk.word !== word) { word = walk.word; say(word, walk.phase === 'quiet' ? 'Hearing how loud your room is. Breathe in.' : 'Breathe whenever you like. It waits for you.'); }
      if (performance.now() > next) { next = performance.now() + 150; if (walking) paintWalk(); else if (!slot) count(); }
      requestAnimationFrame(draw);
    };
    draw();
  }

  /** Cuts the silence off both ends and puts the take in its place. */
  function keep(slot, cols, chunks, rate) {
    const loud = cols.map((c) => peak([c])), most = Math.max(...loud), heard = (v) => v > Math.max(FAINT, most - 25);
    if (most < FAINT) { say('I only heard silence', 'Bring the phone a little closer and record it again.'); return; }
    const from = Math.max(1, loud.findIndex(heard) - 8), to = Math.min(cols.length, loud.findLastIndex(heard) + 9);
    if (slot.take) URL.revokeObjectURL(slot.take.sound.src);
    // A column looks back over four chunks, so its middle lies one chunk earlier than its number.
    const sound = new Audio(URL.createObjectURL(new Blob([L.wav(chunks.slice(from - 1, to - 1), rate)], { type: 'audio/wav' })));
    slot.take = { cols: cols.slice(from, to), room: T.roomOf(cols), rate, sound, seconds: (to - from) * HOP / rate }; slot.play.disabled = false; slot.rec.textContent = 'Redo'; rated = slot;
    paintTakes(); facts();
    const other = modeOf(slot).slots.find((s) => !s.take);
    if (!other) say('Two takes, side by side', 'Say how much effort it took, then play each one.'); else say('Got it', slot.name === 'before' ? 'Say how much effort it took. Then hum through the straw, and record "after".' : `Say how much effort it took, then record the ${other.name} one.`);
  }
  function playTake(slot) {
    session('playback'); tell(new Event('guide-start')); show(false, true);
    const { sound, seconds } = slot.take, me = busy = { stop() { if (busy !== me) return; busy = null; sound.pause(); sound.onended = null; slot.play.textContent = 'Play'; paintTakes(); show(false, false); } };
    sound.currentTime = 0; sound.onended = me.stop; slot.play.textContent = 'Stop'; sound.play().catch(me.stop);
    const ride = () => { if (busy !== me) return; paintTakes(slot, sound.currentTime / seconds); requestAnimationFrame(ride); };
    ride();
  }

  /** A second tap on the same button stops; any other button takes over. */
  const button = (el, run) => { let mine = null; el.onclick = () => { const was = busy; was?.stop(); if (was && was === mine) return; run(); mine = busy; }; };
  button($('sg-go'), () => listen());
  for (const s of slots) { button(s.rec, () => listen(s)); button(s.play, () => playTake(s)); }
  const quit = () => { if (!own) busy?.stop(); };
  $('bar-mic').addEventListener('click', quit);
  document.addEventListener('guide-start', quit);
  document.addEventListener('coach-sound', (e) => { if (e.detail.on) quit(); });
  addEventListener('pagehide', quit);
  document.addEventListener('visibilitychange', () => { if (document.hidden) quit(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') quit(); });
  // The sources box would cover the sign that the microphone is on.
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', quit);
  addEventListener('resize', paintAll);
  document.fonts.ready.then(() => setMode(document.querySelector('[name=sg-mode]:checked').value)); // a browser may bring back an earlier choice
  /** For the tests. */
  window.spectrumState = () => ({ busy: !!busy, mode, walk: walk && { phase: walk.phase, word: walk.word, base: walk.base, found: walk.found }, live: live.cols.length, loudest: peak(live.cols), takes: slots.map((s) => s.take && { columns: s.take.cols.length, seconds: s.take.seconds, effort: s.take.effort, at: s.take.sound.currentTime }) });
})();
