/* A live picture of the voice (a spectrogram) by the "Hum" step: time runs sideways, height is frequency, brightness is energy.
   Two short takes can be kept side by side and played back. A picture only: nothing in here judges the sound. */
(() => {
  const $ = (id) => document.getElementById(id), L = window.StrawListen;
  const LOW = 80, HIGH = 4000, ROWS = 144, HOP = 1024; // Hz, Hz, rows in the picture, samples in one column (what mic-tap.js sends)
  const LIVE_SECONDS = 6, TAKE_SECONDS = 4;
  const TOP = -30, RANGE = 50, FAINT = -62; // dB: the brightest colour starts here, how far down it stays visible, and what counts as silence
  const BAND = [2000, 3500]; // Hz, where Smith (2005) measured more energy in resonant voice

  /* ---- Sound to numbers ---- */
  // Between even steps (overtones equally far apart) and octaves (low notes easy to see).
  const bend = (hz) => Math.log(1 + hz / 700), B0 = bend(LOW), B1 = bend(HIGH);
  const heightOf = (hz) => (bend(hz) - B0) / (B1 - B0); // 0 at the bottom, 1 at the top
  const hzAt = (h) => 700 * (Math.exp(B0 + h * (B1 - B0)) - 1);

  /** In-place FFT; the length must be a power of two. */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) [re[i], re[j]] = [re[j], re[i]]; } // im is all zero here
    for (let len = 2; len <= n; len <<= 1) for (let k = 0, half = len >> 1; k < half; k++) {
      const c = Math.cos(2 * Math.PI * k / len), s = -Math.sin(2 * Math.PI * k / len);
      for (let i = k; i < n; i += len) { const j = i + half, r = re[j] * c - im[j] * s, q = re[j] * s + im[j] * c; re[j] = re[i] - r; im[j] = im[i] - q; re[i] += r; im[i] += q; }
    }
  }
  /** Turns samples into columns of ROWS loudness values, bottom first. A full-scale tone is 0 dB. */
  function columns(rate) {
    const N = rate < 32000 ? 2048 : 4096, tail = new Float32Array(N), re = new Float32Array(N), im = new Float32Array(N), hann = Float32Array.from(tail, (_, i) => (1 - Math.cos(2 * Math.PI * i / N)) / 2);
    const rows = Array.from({ length: ROWS }, (_, r) => { // higher sounds are weaker in every voice, so they get 4 dB more per octave from 500 Hz up
      const hz = hzAt((r + 0.5) / ROWS); return { from: hzAt(r / ROWS) * N / rate, to: hzAt((r + 1) / ROWS) * N / rate, mid: hz * N / rate, lift: Math.max(0, 4 * Math.log2(hz / 500)) }; });
    return (chunk) => {
      tail.copyWithin(0, chunk.length); tail.set(chunk, N - chunk.length);
      for (let i = 0; i < N; i++) { re[i] = tail[i] * hann[i]; im[i] = 0; }
      fft(re, im);
      const size = (k) => Math.hypot(re[k], im[k]) * 4 / N;
      return Float32Array.from(rows, ({ from, to, mid, lift }) => {
        const k = Math.floor(mid); let v = size(k) + (size(k + 1) - size(k)) * (mid - k);
        for (let i = Math.ceil(from); i <= to; i++) v = Math.max(v, size(i));
        return 20 * Math.log10(v + 1e-9) + lift;
      });
    };
  }
  const peak = (cols) => cols.reduce((m, c) => { for (const v of c) if (v > m) m = v; return m; }, -120);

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
      cols.forEach((col, x) => { for (let r = 0; r < ROWS; r++) { const c = COLORS[Math.max(0, Math.min(255, Math.round(255 * (1 + (col[r] - top) / RANGE))))], i = 4 * ((ROWS - 1 - r) * cols.length + x); img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255; } });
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

  /* ---- What is on the page ---- */
  // The two parts are a screen apart on a phone, so each has its own words and lamp.
  const say = (now, next = '') => { $('sg-now').textContent = now; $('sg-next').textContent = next; };
  const sayTake = (now, next = '') => { $('sg-take-now').textContent = `${now}. ${next}`; };
  const READY = ['Hum, and watch it draw', 'Tap "Show my voice", then make an easy "mmm".'];
  const slots = ['pressed', 'resonant'].map((name) => ({ name, canvas: $(`sg-${name}`), rec: $(`sg-rec-${name}`), play: $(`sg-play-${name}`), take: null })); // take: { cols, sound }
  let live = { cols: [], span: 1 }, busy = null, own = false; // busy: { stop } of whatever is running. own: this file is sending the event
  const tell = (event) => { own = true; document.dispatchEvent(event); own = false; };
  function show(mic, on, lamp = null) { $('sg-lamp').hidden = lamp !== 'sg-lamp'; $('sg-take-lamp').hidden = lamp !== 'sg-take-lamp'; $('bar-mic').hidden = !mic; tell(new CustomEvent('coach-sound', { detail: { mic, on } })); }
  const paintLive = (canvas = $('sg-live'), pic = live) => paint(canvas, { ...pic, top: Math.max(TOP, peak(pic.cols)), right: true });
  /** Both takes share one colour scale and one time scale, so they can be compared. */
  function paintTakes(playing = null, at = null) {
    const kept = slots.filter((s) => s.take).map((s) => s.take.cols), top = Math.max(TOP, ...kept.map(peak)), span = Math.max(48, ...kept.map((c) => c.length));
    for (const s of slots) paint(s.canvas, { cols: s.take?.cols, span, top, at: s === playing ? at * s.take.cols.length / span : null });
  }
  const paintAll = () => { paintLive(); paintTakes(); };

  /* ---- The microphone ---- */
  // ponytail: session, newContext, REFUSED and the start-up in listen() are copied from coach.js, which was being replaced at the time. Merge them with the workout's microphone code.
  const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* only Safari has it */ } };
  const newContext = () => new (window.AudioContext || window.webkitAudioContext)();
  const REFUSED = {
    NotAllowedError: ['The microphone is blocked', 'Allow it for this page in your browser\'s settings, then try again. The rest of the page works without it.'],
    NotFoundError: ['No microphone found', 'Plug one in or connect a headset, then try again.'],
    NotReadableError: ['Another app is using the microphone', 'Close it, or end the call, then try again.'],
  };
  /** Without a slot it only draws, and keeps no sound. With one it records a short take. */
  async function listen(slot = null) {
    const tellHow = slot ? sayTake : say;
    if (!navigator.mediaDevices?.getUserMedia) { tellHow('This browser can\'t use a microphone here', 'Open the page over https in Safari, Edge or Chrome. The rest works without it.'); return; }
    tell(new Event('guide-start')); tell(new CustomEvent('coach-sound', { detail: { mic: false, on: true } })); // the mic coach and the guide tone go quiet first
    session('play-and-record'); // left on "playback", an iPhone refuses the microphone
    const button = slot ? slot.rec : $('sg-go'), label = button.textContent, ctx = newContext(), chunks = [], cols = []; ctx.resume().catch(() => {}); // must start inside the tap
    let stream = null, node = null, watch = 0, lock = null, heardAt = 0, pic = live;
    const me = busy = { stop(why = null) {
      if (busy !== me) return;
      busy = null; clearInterval(watch); if (node) { node.disconnect(); if (node.port) node.port.onmessage = null; node.onaudioprocess = null; }
      stream?.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); lock?.then((l) => l?.release()).catch(() => {});
      session('playback'); button.textContent = label; button.classList.remove('stop'); show(false, false);
      if (slot) paintTakes();
      if (why) tellHow(...why); else if (slot && cols.length) keep(slot, cols, chunks, ctx.sampleRate); else if (slot) sayTake('Nothing recorded', 'Tap Record when you are ready.'); else if (cols.length) say('Microphone off', 'The last few seconds stay on the picture.'); else say(...READY);
    } };
    button.textContent = slot ? 'Stop' : 'Stop the microphone'; button.classList.add('stop'); tellHow('Allow the microphone', 'Your browser may ask you first.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } } });
      if (busy !== me) { stream.getTracks().forEach((t) => t.stop()); return; } // stopped while the browser was asking
      show(true, true, slot ? 'sg-take-lamp' : 'sg-lamp');
      const column = columns(ctx.sampleRate), most = Math.round(TAKE_SECONDS * ctx.sampleRate / HOP), span = Math.round(LIVE_SECONDS * ctx.sampleRate / HOP);
      if (slot) pic = { cols, span: most }; else live = pic = { cols: [], span };
      const heard = (chunk) => {
        if (busy !== me) return;
        heardAt = performance.now(); const col = column(chunk);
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
    if (slot) sayTake(`Say "Mary", ${slot.name}`, slot.name === 'pressed' ? 'A light squeeze in the throat is enough. It stops by itself.' : 'Let it buzz at your lips, throat easy. It stops by itself.');
    else say('Hum "mmm", then open it into "ee"', 'New sound comes in at the right.');
    const draw = () => { if (busy !== me) return; paintLive(slot?.canvas, pic); requestAnimationFrame(draw); };
    draw();
  }

  /** Cuts the silence off both ends and puts the take in its place. */
  function keep(slot, cols, chunks, rate) {
    const loud = cols.map((c) => peak([c])), most = Math.max(...loud), heard = (v) => v > Math.max(FAINT, most - 25);
    if (most < FAINT) { sayTake('I only heard silence', 'Bring the phone a little closer and record it again.'); return; }
    const from = Math.max(1, loud.findIndex(heard) - 8), to = Math.min(cols.length, loud.findLastIndex(heard) + 9);
    if (slot.take) URL.revokeObjectURL(slot.take.sound.src);
    // A column looks back over four chunks, so its middle lies one chunk earlier than its number.
    const sound = new Audio(URL.createObjectURL(new Blob([L.wav(chunks.slice(from - 1, to - 1), rate)], { type: 'audio/wav' })));
    slot.take = { cols: cols.slice(from, to), sound, seconds: (to - from) * HOP / rate }; slot.play.disabled = false; slot.rec.textContent = 'Redo';
    paintTakes();
    if (slots.every((s) => s.take)) sayTake('Two takes, side by side', 'Play each one and follow the white line.'); else sayTake('Got it', `Now record the ${slots.find((s) => !s.take).name} one.`);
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
  document.fonts.ready.then(paintAll);
  /** For the tests. */
  window.spectrumState = () => ({ busy: !!busy, live: live.cols.length, loudest: peak(live.cols), takes: slots.map((s) => s.take && { columns: s.take.cols.length, seconds: s.take.seconds, at: s.take.sound.currentTime }) });
})();
