(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || params.get('reducedMotion') === '1';
  const shot = params.get('screenshot') === '1';
  if (still) document.documentElement.classList.add('still');
  if (shot) document.documentElement.style.scrollBehavior = 'auto';

  /* ---- Pictures and the bar: a function of scroll only ---- */
  const scenes = [...document.querySelectorAll('.scene')].map((el) => ({ el, layers: [...el.querySelectorAll('[data-speed]')] }));
  const bar = $('top-bar');
  let playing = null, micOn = false;
  function draw() {
    const h = innerHeight;
    for (const { el, layers } of scenes) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h || still) continue;
      const p = -r.top / h; // 0 when the scene fills the screen
      for (const l of layers) l.style.transform = `translate3d(0,${(p * l.dataset.speed * h).toFixed(1)}px,0)`;
    }
    const on = scrollY > h * 0.5 || !!playing || micOn;
    bar.classList.toggle('on', on); bar.inert = !on;
  }
  let queued = false;
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', () => { ask(); if (!playing) preview(); });

  for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => $(b.dataset.open).showModal();
  for (const d of document.querySelectorAll('dialog')) d.onclick = (e) => { if (e.target === d) d.close(); };
  for (const d of document.querySelectorAll('.dots')) d.innerHTML = '<i></i>'.repeat(+d.dataset.n);
  for (const d of document.querySelectorAll('.dots')) d.setAttribute('aria-hidden', 'true');

  /* ---- The vocal folds, seen from above. gap = half the opening at its widest, in drawing units. ---- */
  const FOLDS = {
    quiet: { gap: 62, swing: 0, say: 'Quiet: the folds rest apart so you can breathe.' },
    easy: { gap: 7, swing: 7, say: 'Easy voice: the folds just meet, over and over. Slowed down so you can see it.' },
    pressed: { gap: -10, swing: 13, say: 'Pressed voice: the folds are held tight and pushed apart by force. Slowed down so you can see it.' },
    straw: { gap: 10, swing: 7, straw: 1, say: 'With a straw: the folds touch lightly, with air (blue) between them, as in a computer model. High notes stretch them longer and tighter; low notes let them go loose.' },
  };
  let fold = FOLDS.easy, gap = fold.gap, straw = 0;
  function drawFolds(ms) {
    gap += (fold.gap - gap) * (still ? 1 : 0.12);
    straw += ((fold.straw || 0) - straw) * (still ? 1 : 0.12); // 0 to 1: folds side by side, air between, room for the note below
    const note = still ? 0.5 : 0.5 - Math.cos(ms / 1100) / 2; // the slide: 0 low, 1 high
    const g = Math.max(1, gap + (still ? 0 : Math.sin(ms / 170) * fold.swing));
    for (const [id, s] of [['fold-l', -1], ['fold-r', 1]]) {
      const x = (d) => 200 + s * d;
      $(id).setAttribute('d', `M${x(1 + (g - 1) * straw)} 34 Q${x(g * 0.9)} 120 ${x(g)} 300 L${x(g + 64)} 330 Q${x(98)} 170 ${x(46)} 14 Z`);
    }
    $('fold-air').setAttribute('d', `M${200 - g - 2} 30H${200 + g + 2}V340H${200 - g - 2}Z`);
    $('fold-air').style.opacity = $('fold-note').style.opacity = straw;
    const wide = 1 - straw * 0.16 * note, tall = 1 - straw * (0.24 - 0.16 * note);
    $('throat').setAttribute('transform', `translate(${200 * (1 - wide)} 0) scale(${wide} ${tall})`);
    $('fold-dot').setAttribute('cx', 120 + 160 * note);
  }
  const showFold = () => { fold = FOLDS[document.querySelector('[name=fold]:checked').value]; $('folds-say').textContent = `${fold.say} A simple drawing, not to scale.`; if (still) drawFolds(0); };
  for (const r of document.querySelectorAll('[name=fold]')) r.onchange = showFold;
  showFold(); drawFolds(0);
  let foldsSeen = false;
  const loopFolds = (ms) => { if (!foldsSeen) return; drawFolds(ms); requestAnimationFrame(loopFolds); };
  if (!still) new IntersectionObserver(([e]) => { const was = foldsSeen; foldsSeen = e.isIntersecting; if (foldsSeen && !was) requestAnimationFrame(loopFolds); }).observe($('folds'));

  /* ---- The straw exercise ---- */
  const picked = (name) => +document.querySelector(`[name=${name}]:checked`).value;
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const loud = () => (+$('vol').value / 100) ** 2 * 0.6;
  let list = StrawGuide.plan(picked('mins'));
  const total = () => list.at(-1).to;

  const canvas = $('hills'), g2 = canvas.getContext('2d');
  /** Paper hills that slide past a dot. The dot sits where your voice should be. */
  function paint(t) {
    // Drawn in real pixels, with no canvas scaling: Linux WebKit now and then loses frames drawn under setTransform.
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
    if (!w) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g2.clearRect(0, 0, w, h);
    const pxs = Math.max(34 * d, w / 22), nowX = w * 0.24, low = h * 0.82, span = h * 0.62, ground = h * 0.86;
    // Height is pitch, except in the first and last moments, when each hill rises from the ground.
    const yAt = (e, s) => {
      const top = low - (e.at(Math.min(1, Math.max(0, (s - e.from) / (e.to - e.from)))) / 12) * span;
      const k = Math.min(1, Math.max(0, Math.min(s - e.from, e.to - s) / 0.6));
      return ground - (ground - top) * (1 - Math.cos(k * Math.PI)) / 2;
    };
    const first = t - nowX / pxs, last = t + (w - nowX) / pxs;
    g2.fillStyle = '#1c3c86'; g2.fillRect(0, ground, w, h);
    list.forEach((e, i) => {
      if (e.kind !== 'hum' || e.to < first || e.from > last) return;
      const x0 = nowX + (e.from - t) * pxs, x1 = nowX + (e.to - t) * pxs;
      g2.beginPath(); g2.moveTo(x0, ground + 1);
      for (let x = x0; x < x1; x += 2 * d) g2.lineTo(x, yAt(e, t + (x - nowX) / pxs));
      g2.lineTo(x1, ground + 1); g2.closePath();
      g2.fillStyle = i % 4 === 1 ? '#4f9a45' : '#74b85f'; g2.fill();
    });
    const e = list.find((q) => t >= q.from && t < q.to) || list[0];
    const y = e.kind === 'hum' ? yAt(e, t) : ground;
    const on = playing && e.kind === 'hum';
    g2.beginPath(); g2.arc(nowX, y - 13 * d, 13 * d, 0, 7); g2.fillStyle = on ? '#e2574c' : '#fbf4ec'; g2.fill();
    g2.lineWidth = 3 * d; g2.strokeStyle = on ? '#fbf4ec' : '#e2574c'; g2.stroke();
  }

  /** Before the start, show the slides that are coming. */
  const preview = () => paint(list.find((e) => e.kind === 'hum' && e.phase.startsWith('Slide')).from + 2.2);
  const say = (a, b) => { if ($('now').textContent !== a) $('now').textContent = a; if ($('next').textContent !== b) $('next').textContent = b; };
  function reset(a = 'Ready when you are', b = 'Copy the tone with your own "oo". Go only as high and as low as feels easy.') {
    say(a, b); $('left').textContent = clock(picked('mins') * 60); preview();
  }
  /** What to do with each sound, in the order of the buttons. */
  const HOW = [
    'One note, not too loud. Feel for the buzz at your lips.',
    'Like a slow siren: from low to high and back down, without stopping.',
    'Three swells, each higher and a little louder. The push comes from your belly, not your throat.',
    'Any song you like, hummed through the straw.',
  ];
  const samples = [...document.querySelectorAll('[data-sound]')];
  function setButtons(on, only = null) {
    samples.forEach((b, i) => b.setAttribute('aria-pressed', String(on && i === only)));
    $('play').textContent = on ? 'Stop' : 'Start the guide tone';
    $('play').classList.toggle('stop', on); $('bar-stop').hidden = $('dialog-stop').hidden = !on;
    for (const f of document.querySelectorAll('.sets fieldset')) f.disabled = on;
  }

  function stop(done = false) {
    if (!playing) return;
    const { ctx, gain, lock, only } = playing; playing = null;
    gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
    setTimeout(() => ctx.close(), 120);
    lock?.then((l) => l?.release()).catch(() => {});
    setButtons(false); draw(); list = StrawGuide.plan(picked('mins'));
    if (only !== null) { if (done) reset('Now you', HOW[only]); else reset(); }
    else if (done) reset('Done. Now say a sentence', 'Try "My mama made muffins." Can you feel the buzz at your lips?');
    else reset();
  }

  /** only: the number of one sound to hear, or null for the whole exercise. */
  function start(only = null) {
    document.dispatchEvent(new Event('guide-start')); // the mic coach stops listening
    // Without this an iPhone's silent switch mutes the tone.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const gain = ctx.createGain(), meter = ctx.createAnalyser();
    gain.gain.value = loud(); gain.connect(meter).connect(ctx.destination);
    list = only === null ? StrawGuide.plan(picked('mins')) : StrawGuide.sample(only);
    const t0 = ctx.currentTime + 0.1;
    StrawGuide.schedule(ctx, gain, list, picked('pitch'), t0);
    playing = { ctx, gain, meter, t0, only, lock: navigator.wakeLock?.request('screen').catch(() => null) };
    ctx.resume().catch(() => {}); setButtons(true, only); draw();
    // On a phone the button can be in view while the instructions are not.
    if ($('cue').getBoundingClientRect().top < 60) $('player').scrollIntoView({ block: 'start' });
    const mine = playing, asked = performance.now();
    const tick = () => {
      if (playing !== mine) return;
      const t = Math.max(0, ctx.currentTime - t0);
      if (ctx.state !== 'running' && performance.now() - asked > 1500) say('The sound is not playing', 'Press Stop, check that nothing else is using your sound, then start again.');
      else {
        if (t >= total()) { stop(true); return; }
        const e = list.find((q) => t < q.to), i = list.indexOf(e);
        const after = list[i + 1];
        if (only !== null) say(e.phase, HOW[only]);
        else if (e.kind === 'breath') say('Breathe in through your nose', `Next: ${e.phase.toLowerCase().replace('happy birthday', 'Happy Birthday')}`);
        else say(e.phase, after && after.phase !== e.phase ? 'Then something new' : 'Easy "oo" through the straw');
      }
      paint(t); $('left').textContent = $('bar-left').textContent = clock(total() - t);
      requestAnimationFrame(tick);
    };
    tick();
  }

  $('play').onclick = () => (playing ? stop() : start());
  samples.forEach((b, i) => { b.onclick = () => { const same = playing?.only === i; stop(); if (!same) start(i); }; });
  $('bar-stop').onclick = $('dialog-stop').onclick = () => stop();
  $('vol').oninput = () => playing?.gain.gain.setTargetAtTime(loud(), playing.ctx.currentTime, 0.03);
  for (const r of document.querySelectorAll('[name=mins]')) r.onchange = () => { list = StrawGuide.plan(picked('mins')); reset(); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) stop(); });
  addEventListener('pagehide', () => stop());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !playing) return;
    playing.ctx.resume().catch(() => {}); playing.lock = navigator.wakeLock?.request('screen').catch(() => null);
  });
  // The mic must never hear the guide tone.
  document.addEventListener('coach-sound', (e) => { micOn = e.detail.mic; if (e.detail.on) stop(); draw(); });
  /** For the tests: what the speaker is being sent right now. */
  window.guideSignal = () => {
    if (!playing) return null;
    const buf = new Float32Array(playing.meter.fftSize); playing.meter.getFloatTimeDomainData(buf);
    return { t: playing.ctx.currentTime - playing.t0, state: playing.ctx.state, rate: playing.ctx.sampleRate, buf: Array.from(buf) };
  };
  reset(); draw();

  /* Hooks for the picture checks: ?p=0..1 and ?screenshot=1 */
  if (params.has('p') || shot) {
    const seen = [...document.images].map((i) => (i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; })));
    Promise.all([document.fonts.ready, ...seen]).then(() => {
      scrollTo(0, (+params.get('p') || 0) * (document.documentElement.scrollHeight - innerHeight)); draw(); preview();
      requestAnimationFrame(() => requestAnimationFrame(() => { document.body.id = 'screenshot-ready'; }));
    });
  }
})();
