/* The mic coach on the page: an example to copy, then your turn, then one sentence. The listening itself is in listen.js.
   Only one thing makes or takes sound at a time: the guide tone, the example, a playback, or the microphone. */
(() => {
  const $ = (id) => document.getElementById(id), L = window.StrawListen;
  const EXAMPLE = { len: 5, rise: 12 }; // seconds, semitones
  const say = (now, next = '', said = false) => { $('c-now').textContent = now; $('c-next').textContent = next; $('c-now').classList.toggle('said', said); };
  const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* only Safari has it */ } };
  const newContext = () => new (window.AudioContext || window.webkitAudioContext)();
  let busy = null; // { stop } of whatever is running
  let sound = null; // the last try, as an <audio> with a blob address
  let mineLine = null; // its picture: { line, marks, from }, from = the second of the try where the sound starts
  const tries = [];

  /** Tells the guide player, the top bar and the lamp what is going on. */
  function show(mic, on) {
    $('lamp').hidden = $('bar-mic').hidden = !mic;
    document.dispatchEvent(new CustomEvent('coach-sound', { detail: { mic, on } }));
  }

  /* ---- The picture: height is pitch, as in the guide player. ---- */
  const canvas = $('line'), g = canvas.getContext('2d');
  let last = { line: [], marks: [], head: false, at: null };
  /** line: stretches of { t, st }. head: draw the moving dot at the end. at: draw it at this second instead. */
  function paint({ line, marks = [], head = false, at = null }) {
    last = { line, marks, head, at };
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
    if (!w) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ground = h * 0.88; g.clearRect(0, 0, w, h);
    g.fillStyle = '#1c3c86'; g.fillRect(0, ground, w, h);
    const all = line.flat(); if (!all.length) return;
    const t0 = all[0].t, wide = Math.max(6, all.at(-1).t - t0 + 0.3), st = all.map((f) => f.st), lo = Math.min(...st), high = Math.max(14, Math.max(...st) - lo);
    const x = (t) => w * 0.05 + ((t - t0) / wide) * w * 0.9, y = (s) => ground - h * 0.1 - ((s - lo) / high) * h * 0.56;
    for (const r of line) {
      const path = () => { g.beginPath(); r.forEach((f, i) => g[i ? 'lineTo' : 'moveTo'](x(f.t), y(f.st))); };
      path(); g.lineTo(x(r.at(-1).t), ground + 1); g.lineTo(x(r[0].t), ground + 1); g.closePath(); g.fillStyle = '#74b85f'; g.fill();
      path(); g.lineWidth = 5 * d; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#14306f'; g.stroke();
    }
    g.font = `700 ${15 * d}px Figtree, sans-serif`; g.textAlign = 'center';
    marks.forEach((m, i) => {
      g.setLineDash([6 * d, 6 * d]); g.lineWidth = 3 * d; g.strokeStyle = '#b8322a';
      g.beginPath(); g.moveTo(x(m.t), h * 0.16); g.lineTo(x(m.t), ground); g.stroke(); g.setLineDash([]);
      if (!i) { const half = g.measureText('It broke here').width / 2 + 8 * d; g.fillStyle = '#8f221c'; g.fillText('It broke here', Math.min(w - half, Math.max(half, x(m.t))), h * 0.11); }
    });
    if (head || at !== null) { const f = at === null ? all.at(-1) : all.findLast((q) => q.t <= at) || all[0]; // where the hum stopped, it waits
       g.beginPath(); g.arc(x(f.t), y(f.st), 12 * d, 0, 7); g.fillStyle = '#e2574c'; g.fill(); g.lineWidth = 3 * d; g.strokeStyle = '#fbf4ec'; g.stroke(); }
  }
  addEventListener('resize', () => paint(last));

  /* ---- The example ---- */
  const exampleLine = (until) => { const r = []; for (let t = 0; t <= until; t += 0.04) r.push({ t, st: EXAMPLE.rise * (1 - Math.cos(Math.PI * t / EXAMPLE.len)) / 2 }); return [r]; };
  function playExample() {
    session('playback'); show(false, true); // stops the guide tone
    const ctx = newContext(), osc = ctx.createOscillator(), gain = ctx.createGain(), base = +document.querySelector('[name=pitch]:checked').value, t0 = ctx.currentTime + 0.1;
    osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(7), new Float32Array([0, 1, .55, .3, .14, .07, .03])));
    osc.frequency.setValueCurveAtTime(Float32Array.from(exampleLine(EXAMPLE.len)[0], (f) => base * 2 ** (f.st / 12)), t0, EXAMPLE.len);
    gain.gain.setValueAtTime(0, t0); gain.gain.linearRampToValueAtTime(0.3, t0 + 0.3); gain.gain.setValueAtTime(0.3, t0 + EXAMPLE.len - 0.4); gain.gain.linearRampToValueAtTime(0, t0 + EXAMPLE.len);
    osc.connect(gain).connect(ctx.destination); osc.start(t0); ctx.resume().catch(() => {});
    $('c-example').textContent = 'Stop the example'; say('Listen: it starts low and keeps rising', 'Your own voice can start and end anywhere. Only the shape matters.');
    const me = busy = { stop() {
      if (busy !== me) return;
      busy = null; ctx.close(); $('c-example').textContent = 'Play an example'; paint({ line: exampleLine(EXAMPLE.len) });
      say('Now you: hum like a slow siren', 'Tap "Start my turn", wait for "Hum now", then copy that shape in one breath.');
    } };
    const draw = () => { if (busy !== me) return; const t = ctx.currentTime - t0; if (t >= EXAMPLE.len) return me.stop(); paint({ line: exampleLine(Math.max(0, t)), head: true }); requestAnimationFrame(draw); };
    draw();
  }

  /* ---- Your turn ---- */
  const REFUSED = {
    NotAllowedError: ['The microphone is blocked', 'Allow it for this page in your browser\'s settings, then tap "Start my turn" again. The rest of the page works without it.'],
    NotFoundError: ['No microphone found', 'Plug one in or connect a headset, then tap "Start my turn" again.'],
    NotReadableError: ['Another app is using the microphone', 'Close it, or end the call, then tap "Start my turn" again.'],
  };
  function forget() { if (sound) { sound.pause(); URL.revokeObjectURL(sound.src); sound = null; } $('c-kept').hidden = true; }

  async function listen() {
    if (!navigator.mediaDevices?.getUserMedia) { say('This browser can\'t use a microphone here', 'Open the page over https in Safari, Edge or Chrome. The rest works without it.'); return; }
    forget(); $('c-note').hidden = true; paint({ line: [] });
    document.dispatchEvent(new CustomEvent('coach-sound', { detail: { mic: false, on: true } })); // silence the guide first
    session('play-and-record'); // left on "playback", an iPhone refuses the microphone
    const ctx = newContext(), chunks = []; ctx.resume().catch(() => {}); // must start inside the tap
    let stream = null, attempt = null, node = null, watch = 0, lock = null;
    const me = busy = { stop(judge = true, why = null) {
      if (busy !== me) return;
      busy = null; clearInterval(watch); if (node) { node.disconnect(); if (node.port) node.port.onmessage = null; node.onaudioprocess = null; }
      stream?.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); lock?.then((l) => l?.release()).catch(() => {});
      session('playback'); show(false, false); setGo(false);
      if (why) { say(...why); paint({ line: [] }); } else if (attempt && judge) finish(attempt, chunks, ctx.sampleRate, stream); else say('Hum like a slow siren', 'Tap "Start my turn" when you are ready.');
    } };
    if ($('coach').querySelector('.cue').getBoundingClientRect().top < 60) $('coach').scrollIntoView({ block: 'start' });
    setGo(true); say('Allow the microphone', 'Your browser may ask you first.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } } });
      if (busy !== me) { stream.getTracks().forEach((t) => t.stop()); return; } // stopped while the browser was asking
      show(true, true);
      const heard = (chunk) => { if (busy !== me || !attempt) return; const c = new Float32Array(chunk); chunks.push(c); attempt.push(c); };
      const source = ctx.createMediaStreamSource(stream);
      if (ctx.audioWorklet) {
        await ctx.audioWorklet.addModule('mic-tap.js'); if (busy !== me) return;
        node = new AudioWorkletNode(ctx, 'mic-tap', { channelCount: 1, channelCountMode: 'explicit' }); node.port.onmessage = (e) => heard(e.data);
      } else { node = ctx.createScriptProcessor(1024, 1, 1); node.onaudioprocess = (e) => heard(e.inputBuffer.getChannelData(0)); }
      // Browsers only run what leads to the speaker. This path carries silence.
      const mute = ctx.createGain(); mute.gain.value = 0; source.connect(node).connect(mute).connect(ctx.destination);
      await ctx.resume(); if (busy !== me) return;
    } catch (e) { me.stop(false, REFUSED[e.name] || ['The microphone didn\'t start', `Close other apps that use it, reload the page and try again. (${e.name})`]); return; }
    lock = navigator.wakeLock?.request('screen').catch(() => null);
    const cut = ['The microphone was cut off', 'A call or another app may have taken it. Tap "Start my turn" to try again.'];
    for (const t of stream.getTracks()) t.onended = () => me.stop(false, cut);
    attempt = L.newTry('slide', ctx.sampleRate);
    let phase = '', had = 0, since = performance.now();
    watch = setInterval(() => { // no sound data for 3 s: something took the microphone
      if (attempt.samples !== had) { had = attempt.samples; since = performance.now(); } else if (performance.now() - since > 3000) me.stop(false, cut);
    }, 500);
    const draw = () => {
      if (busy !== me) return;
      if (attempt.phase === 'done') return me.stop();
      if (attempt.phase !== phase) {
        phase = attempt.phase;
        if (phase === 'go') say('Hum now, and let it rise', 'Like a slow siren. Stop when it is as high as feels easy.'); else if (phase === 'settle') say('Stay quiet for a moment', 'Checking how loud your room is. Breathe in.');
      }
      if (phase === 'go') paint({ line: attempt.line(), head: true });
      requestAnimationFrame(draw);
    };
    draw();
  }

  function finish(attempt, chunks, rate, stream) {
    const line = attempt.line(), r = attempt.finish(), s = stream.getAudioTracks()[0].getSettings?.() || {};
    paint({ line, marks: r.marks }); say(r.say, '', true);
    $('c-note').hidden = !s.noiseSuppression; $('c-note').textContent = 'This device filters out steady sounds by itself, so gaps in the line may be its doing.';
    const quiet = Math.round(2.2 * rate / 1024), from = quiet * 1024 / rate;
    chunks = chunks.slice(quiet); // without the quiet part
    if (chunks.length) { sound = new Audio(URL.createObjectURL(new Blob([L.wav(chunks, rate)], { type: 'audio/wav' }))); $('c-save').href = sound.src; $('c-kept').hidden = false; mineLine = { line, marks: r.marks, from }; }
    const pick = ({ echoCancellation, noiseSuppression, autoGainControl }) => ({ echoCancellation, noiseSuppression, autoGainControl });
    tries.push({ try: tries.length + 1, exercise: 'slide', verdict: r.code, said: r.say, ...r.numbers, rate, mic: pick(s), // five points a second: [seconds, semitones, dB over the room]
      line: line.flat().filter((_, i) => i % 10 === 0).map((f) => [+f.t.toFixed(1), +f.st.toFixed(1), Math.round(f.db - attempt.floor)]) });
    $('c-numbers').textContent = tries.map((t) => JSON.stringify(t)).join('\n'); $('c-details').hidden = false;
  }
  function setGo(on) { $('c-go').textContent = on ? 'Stop' : 'Start my turn'; $('c-go').classList.toggle('stop', on); $('c-example').disabled = on; }

  function playMine() {
    session('playback'); show(false, true);
    const mine = sound, { from, ...pic } = mineLine, me = busy = { stop() { if (busy !== me) return; busy = null; mine.pause(); $('c-play').textContent = 'Play mine back'; paint(pic); } };
    mine.currentTime = 0;
    mine.onended = me.stop; $('c-play').textContent = 'Stop'; mine.play().catch(me.stop);
    // The dot rides up and down your own line, in time with the sound.
    const ride = () => { if (busy !== me) return; paint({ ...pic, at: from + mine.currentTime }); requestAnimationFrame(ride); };
    ride();
  }

  /** A second tap on the same button stops; any other button takes over. */
  const button = (id, run) => { let mine = null; $(id).onclick = () => { const was = busy; was?.stop(); if (was && was === mine) return; run(); mine = busy; }; };
  button('c-example', playExample); button('c-go', listen); button('c-play', playMine);
  $('bar-mic').onclick = () => busy?.stop();
  $('c-copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('c-numbers').textContent); $('c-copy').textContent = 'Copied'; }
    catch { getSelection().selectAllChildren($('c-numbers')); $('c-copy').textContent = 'Selected: now copy'; }
    setTimeout(() => { $('c-copy').textContent = 'Copy the numbers'; }, 2000);
  };
  const quit = () => busy?.stop(false);
  document.addEventListener('guide-start', quit);
  addEventListener('pagehide', quit);
  document.addEventListener('visibilitychange', () => { if (document.hidden) quit(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') quit(); });
  // The sources box would cover the sign that the microphone is on.
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', quit);
  window.addEventListener('load', () => paint({ line: exampleLine(EXAMPLE.len) }));
  /** For the tests. */
  window.coachState = () => ({ busy: !!busy, tries, line: last.line.length, at: last.at });
})();
