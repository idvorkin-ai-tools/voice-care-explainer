/* The straw workout. Each sound plays once to copy, then the tone goes quiet and the microphone hears your turn.
   Without a microphone the tone plays all the way. The list of sounds is in guide.js, the listening in listen.js. */
(() => {
  const $ = (id) => document.getElementById(id), G = window.StrawGuide, L = window.StrawListen, S = window.Sound;
  const HOW = [
    'One easy note, not too loud. Feel for the buzz at your lips.',
    'Like a slow siren: from low to high and back down, without stopping.',
    'Three swells, each one higher, pushed from your belly. Breathe between them if you need to.',
    'Any song you like, hummed through the straw.',
  ];
  const LIVE = { with: 'You are on the note.', high: 'A little above the tone, which is fine if it feels easy.', low: 'A little below the tone, which is fine if it feels easy.', silent: 'I can\'t hear a hum yet.' };
  const picked = (name) => +document.querySelector(`[name=${name}]:checked`).value;
  const clock = L.clock, loud = () => (+$('vol').value / 100) ** 2 * 0.6;
  const samples = [...document.querySelectorAll('[data-sound]')], log = [];
  let run = null; // the workout that is going on
  let tape = null; // the last one, to play back: { audio, parts, list }
  let playback = null;

  const say = (now, next = '', said = false) => { if ($('now').textContent !== now) $('now').textContent = now; if ($('next').textContent !== next) $('next').textContent = next; $('now').classList.toggle('said', said); };
  const note = (words) => { $('note').hidden = !words; $('note').textContent = words || ''; };

  /* ---- The picture: one hill at a time, as high as the note, and the whole workout small in the top corner. ---- */
  const canvas = $('hills'), g = canvas.getContext('2d');
  let view = null;
  /** list, t: the workout and the second in it. e: the hill to show. dot: where on it, or null. wait: 0 to 1, how much of the breath is over. line, marks: your own hum. */
  function paint(v) {
    view = v;
    const { list, t, e, dot = null, wait = null, line = [], marks = [], live = false } = v;
    // Drawn in real pixels, with no canvas scaling: Linux WebKit now and then loses frames drawn under setTransform.
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
    if (!w) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.clearRect(0, 0, w, h);
    const low = h * 0.8, span = h * 0.5, ground = h * 0.88, x = (s) => w * 0.09 + ((s - e.from) / (e.to - e.from)) * w * 0.8, level = (st) => low - (st / 12) * span;
    // Height is pitch, except in the first and last moments, when each hill rises from the ground.
    const y = (s) => { const top = level(e.at(Math.min(1, Math.max(0, (s - e.from) / (e.to - e.from))))), k = Math.min(1, Math.max(0, Math.min(s - e.from, e.to - s) / 0.6)); return ground - (ground - top) * (1 - Math.cos(k * Math.PI)) / 2; };
    g.fillStyle = '#1c3c86'; g.fillRect(0, ground, w, h);
    g.beginPath(); g.moveTo(x(e.from), ground + 1); for (let i = 0; i <= 120; i++) { const s = e.from + (i / 120) * (e.to - e.from); g.lineTo(x(s), y(s)); } g.lineTo(x(e.to), ground + 1); g.closePath(); g.fillStyle = e.sound % 2 ? '#4f9a45' : '#74b85f'; g.fill();

    // Your line: solid where it follows the tone, dashed where it is somewhere else.
    g.lineJoin = g.lineCap = 'round';
    const lift = (st) => Math.max(h * 0.24, Math.min(ground, level(st)));
    for (const r of line) for (let i = 0; i < r.length;) {
      let j = i + 1; while (j < r.length && r[j].near === r[i].near) j++;
      const path = () => { g.beginPath(); for (let k = i; k <= Math.min(j, r.length - 1); k++) g[k > i ? 'lineTo' : 'moveTo'](x(r[k].t), lift(r[k].st)); };
      path(); g.lineWidth = 9 * d; g.strokeStyle = '#fbf4ec'; g.stroke();
      if (!r[i].near) g.setLineDash([2 * d, 9 * d]);
      path(); g.lineWidth = 5 * d; g.strokeStyle = r[i].near ? '#14306f' : '#b8322a'; g.stroke(); g.setLineDash([]); i = j;
    }
    g.font = `700 ${15 * d}px Figtree, sans-serif`; g.textAlign = 'center';
    marks.forEach((m, i) => {
      g.setLineDash([6 * d, 6 * d]); const color = m.breath ? '#14306f' : '#8f221c'; g.lineWidth = 3 * d; g.strokeStyle = color; g.beginPath(); g.moveTo(x(m.t), h * 0.33); g.lineTo(x(m.t), ground); g.stroke(); g.setLineDash([]);
      const words = m.breath ? 'A breath' : 'It broke here';
      if (!i) { const half = g.measureText(words).width / 2 + 8 * d; g.fillStyle = color; g.fillText(words, Math.min(w - half, Math.max(half, x(m.t))), h * 0.3); }
    });
    if (dot !== null) {
      const s = Math.min(e.to, Math.max(e.from, dot)), cy = dot < e.from || dot > e.to ? ground : y(s);
      g.beginPath(); g.arc(x(s), cy - 11 * d, 11 * d, 0, 7); g.fillStyle = live ? '#e2574c' : '#fbf4ec'; g.fill(); g.lineWidth = 3 * d; g.strokeStyle = live ? '#fbf4ec' : '#e2574c'; g.stroke();
      // While you breathe, a ring fills up around the waiting dot.
      if (wait !== null) { g.lineWidth = 5 * d; g.strokeStyle = 'rgb(20 48 111/.22)'; g.beginPath(); g.arc(x(s), cy - 11 * d, 20 * d, 0, 7); g.stroke(); g.strokeStyle = '#14306f'; g.beginPath(); g.arc(x(s), cy - 11 * d, 20 * d, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * wait); g.stroke(); }
    }

    // The whole workout. Behind the marker is done.
    const mw = Math.round(Math.min(w * 0.72, 420 * d)), mh = Math.round(34 * d), mx = w - mw - 10 * d, my = 10 * d, all = list.at(-1).to, at = mx + 6 * d + (mw - 12 * d) * Math.min(1, t / all);
    g.fillStyle = 'rgb(251 244 236/.88)'; g.beginPath(); g.roundRect(mx, my, mw, mh, 8 * d); g.fill();
    for (const q of list) if (q.at) {
      const a = mx + 6 * d + (mw - 12 * d) * (q.from / all), b = mx + 6 * d + (mw - 12 * d) * (q.to / all), n = Math.max(6, Math.ceil((b - a) / d / 2));
      g.beginPath(); g.moveTo(a, my + mh - 5 * d); for (let i = 0; i <= n; i++) g.lineTo(a + (b - a) * (i / n), my + mh - 8 * d - (q.at(i / n) / 12) * (mh - 15 * d)); g.lineTo(b, my + mh - 5 * d); g.closePath();
      g.fillStyle = q.to <= t ? '#14306f' : q.kind === 'turn' ? '#6f9fc4' : '#b9cbd8'; g.fill();
    }
    g.fillStyle = '#d0392e'; g.fillRect(at - 1.5 * d, my, 3 * d, mh); g.beginPath(); g.arc(at, my, 4.5 * d, 0, 7); g.fill();
  }
  const redraw = () => (view ? paint(view) : preview());
  addEventListener('resize', redraw);

  function preview() { const list = G.turns({ minutes: picked('mins') }); paint({ list, t: 0, e: list.find((q) => q.sound === 1 && q.at), dot: -1 }); }
  function reset() { say('Hum along through your straw', `${picked('mins')} minutes: a steady note, slides, hills and a song. Go only as high and as low as feels easy.`); $('left').textContent = clock(picked('mins') * 60); preview(); }

  function buttons(on, only) {
    samples.forEach((b, i) => b.setAttribute('aria-pressed', String(on && i === only)));
    $('play').textContent = on ? 'Stop' : 'Start the workout'; $('play').classList.toggle('stop', on);
    $('plain').hidden = on; $('bar-stop').hidden = $('dialog-stop').hidden = !on; $('kept').hidden = on || !tape; $('compare').hidden = on || !tape || tape.only !== null; ask.show();
    for (const f of document.querySelectorAll('.sets fieldset')) f.disabled = on;
    document.dispatchEvent(new Event('playing'));
  }

  /** only: one sound by number, or null for the whole workout. mic: listen to the turns. */
  function start({ only = null, mic = true }) {
    S.take(stop); view = null; note(''); $('lamp').hidden = true;
    const ctx = S.context(), gain = ctx.createGain(), meter = ctx.createAnalyser(), base = picked('pitch'), minutes = picked('mins');
    gain.gain.value = loud(); gain.connect(meter).connect(ctx.destination);
    const me = run = { ctx, gain, meter, only, base, list: null, t0: 0, work: null, mic: null, lock: navigator.wakeLock?.request('screen').catch(() => null) };
    const begin = (list) => { me.list = list; me.t0 = ctx.currentTime + 0.1; G.schedule(ctx, gain, list, base, me.t0); me.asked = performance.now(); tick(me); };
    const toneOnly = () => begin(only === null ? G.plan(minutes) : G.sample(only));
    buttons(true, only);
    // On a phone the button can be in view while the instructions are not.
    if ($('cue').getBoundingClientRect().top < 60) $('player').scrollIntoView({ block: 'start' });
    if (!mic) { S.session('playback'); toneOnly(); return; } // "playback": else an iPhone's silent switch mutes the tone
    say('Allow the microphone', 'Your browser may ask you first.');
    me.mic = S.openMic(ctx, {
      heard: (samples, at) => { if (run === me) me.work?.push(samples, at - me.t0); },
      ready: () => {
        const list = G.turns({ minutes, only }); me.work = L.newWorkout({ rate: ctx.sampleRate, list, base });
        if (me.mic.settings.noiseSuppression) note('This device filters out steady sounds by itself, so breaks in your line may be its doing.');
        begin(list);
      },
      failed: (why) => {
        if (run !== me) return; me.mic = null;
        if (me.list) { stop(true); note(`${why[0]}. The workout stopped there.`); } else { note(`${why[0]}, so the tone plays all the way and you hum along.`); toneOnly(); }
      },
    });
  }

  function tick(me) {
    if (run !== me) return;
    const { ctx, list, only, work } = me, t = Math.max(0, ctx.currentTime - me.t0), e = list.find((q) => t < q.to), i = list.indexOf(e);
    requestAnimationFrame(() => tick(me));
    if (ctx.state !== 'running' && performance.now() - me.asked > 1500) { say('The sound is not playing', 'Press Stop, check that nothing else is using your sound, then start again.'); return; }
    if (!e) { stop(true, true); return; }
    $('left').textContent = $('bar-left').textContent = clock(list.at(-1).to - t);
    $('lamp').hidden = !S.micOn; const lamp = e.kind === 'turn' ? 'Listening to you' : 'The microphone is on'; if ($('lamp').textContent !== lamp) $('lamp').textContent = lamp;
    const next = e.at ? e : list.slice(i).find((q) => q.at), name = e.phase.toLowerCase().replace('happy birthday', 'Happy Birthday');
    const done = work?.last(), before = list[i - 1], resting = done && before === done.e, words = resting ? done.result.say : '';
    if (words && me.told !== done) { me.told = done; $('said').textContent = words; }
    if (e.kind === 'quiet') say('Stay quiet for a moment', 'Checking how loud your room is.');
    else if (e.kind === 'turn') { if (performance.now() - (me.live || 0) > 600) { me.live = performance.now(); me.word = LIVE[work.now()] || (t - e.from < 1.5 ? HOW[e.sound] : me.word); } say(`Your turn: ${name}`, me.word || HOW[e.sound]); }
    else if (e.kind === 'hum') say(work ? `Listen: ${name}` : e.phase, work || only !== null ? HOW[e.sound] : 'Easy "oo" through the straw');
    else if (e.kind === 'rest') say(words || 'And rest', '', !!words);
    else say('Breathe in through your nose', words || (next.kind === 'turn' ? 'Then it\'s your turn.' : `Next: ${name}`));
    // After a turn its picture stays a moment, then the next hill comes up with the dot waiting.
    const back = (e.kind === 'breath' && e.to - t > 1.8) || e.kind === 'rest' ? before : null, shown = back?.kind === 'turn' ? back : next, turn = work?.turns.find((q) => q.e === shown);
    paint({ list, t, e: shown, dot: t, live: e === shown, wait: e.kind === 'breath' ? (t - e.from) / (e.to - e.from) : null, line: turn ? work.line(turn) : [], marks: turn?.result?.marks });
  }

  /** asked: the person tapped Stop, or it ran to its end. */
  function stop(asked = false, ended = false) {
    if (!run) return;
    const me = run, { ctx, gain, work, only } = me; run = null; S.free(stop);
    gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setTargetAtTime(0, ctx.currentTime, 0.015); setTimeout(() => ctx.close().catch(() => {}), 120);
    me.mic?.close(); me.lock?.then((l) => l?.release()).catch(() => {}); $('lamp').hidden = true;
    const last = work?.last();
    if (last) { keep(me); ask.update(); }
    buttons(false);
    if (last && asked) {
      const { turns, heard, judged, unbroken, hummed } = work.sum(), min = Math.floor(hummed / 60), sec = Math.round(hummed % 60);
      const long = `${min ? `${min} minute${min > 1 ? 's' : ''} ` : ''}${sec} second${sec === 1 ? '' : 's'} of humming`;
      if (only !== null) say(last.result.say, `Tap ${samples[only].textContent} to go again.`, true);
      else say(heard ? `You hummed ${heard} of ${turns} turns` : 'I couldn\'t hear you hum', heard ? `${long}.${judged ? ` ${unbroken} of the ${judged} I could judge were one unbroken line.` : ''} Now say "My mama made muffins." Can you feel the buzz at your lips?` : last.result.say);
      paint({ list: me.list, t: ended ? me.list.at(-1).to : last.e.to, e: last.e, line: work.line(last), marks: last.result.marks });
      $('left').textContent = clock(picked('mins') * 60);
    } else {
      reset();
      if (ended) { if (only !== null) say('Now you', HOW[only]); else say('Done. Now say a sentence', 'Try "My mama made muffins." Can you feel the buzz at your lips?'); }
    }
  }

  /** Holds on to the turns' sound and numbers, in memory only. */
  function keep({ work, list, ctx, mic, base, only }) {
    if (tape) { URL.revokeObjectURL(tape.audio.src); tape = null; }
    const { chunks, parts } = work.tape();
    if (parts.length) { const audio = new Audio(URL.createObjectURL(new Blob([L.wav(chunks, ctx.sampleRate)], { type: 'audio/wav' }))); tape = { audio, parts, list, work, only, rate: ctx.sampleRate }; $('save').href = audio.src; }
    const { echoCancellation, noiseSuppression, autoGainControl } = mic?.settings || {};
    log.push({ workout: log.length + 1, rate: ctx.sampleRate, base, mic: { echoCancellation, noiseSuppression, autoGainControl }, ...work.sum(), turns: work.turns.filter((q) => q.result).map((q) => ({ sound: q.e.phase, verdict: q.result.code, ...q.result.numbers, line: work.line(q).flat().filter((_, i) => i % 10 === 0).map((f) => [+(f.t - q.e.from).toFixed(1), +f.st.toFixed(1)]) })) });
    $('numbers').textContent = log.map((w) => JSON.stringify(w)).join('\n'); $('details').hidden = false;
  }

  /** For Larry: the best turn of each sound, as numbers. They are counted only when he is asked. */
  const ask = window.AskLarry($('ask'), () => {
    if (run || !tape) return null;
    const { parts, work, only, rate } = tape, heard = parts.map((q) => q.turn);
    return {
      title: only === null ? 'my straw workout, one turn of each sound' : `my straw exercise: ${heard[0].e.phase.toLowerCase()}`, exercise: 'straw-workout',
      get more() { const { turns, heard: n, judged, unbroken, hummed } = work.sum(); return { workout: { turns, heard: n, judged, unbroken, hummed: Math.round(hummed) }, verdicts: work.turns.filter((q) => q.result).map((q) => `${['steady', 'slide', 'hills', 'song'][q.e.sound]} ${q.result.code}`).join(', ') }; },
      get takes() {
        const T = window.StrawTake;
        return [0, 1, 2, 3].map((i) => heard.filter((q) => q.e.sound === i)).filter((q) => q.length).map((q) => q.find((x) => x.result.code === 'good') || q.at(-1)).map((q) => {
          const column = T.columns(rate), cols = q.sound.map((c) => column(Float32Array.from(c, (v) => v / 32767))); return { name: ['steady', 'slide', 'hills', 'song'][q.e.sound], rate, cols, room: T.roomOf(cols) };
        });
      },
    };
  });

  function playMine() {
    const { audio, parts, list, work } = tape;
    const end = () => { if (playback !== end) return; playback = null; S.free(end); audio.pause(); $('mine').textContent = 'Play mine back'; const q = parts.at(-1).turn; paint({ list, t: q.e.to, e: q.e, line: work.line(q), marks: q.result.marks }); };
    S.take(end); playback = end; S.session('playback'); audio.currentTime = 0; audio.onended = end; $('mine').textContent = 'Stop'; audio.play().catch(end);
    // The dot rides the hill in time with your own sound.
    const ride = () => {
      if (playback !== end) return;
      const p = parts.findLast((q) => q.from <= audio.currentTime) || parts[0], t = p.turn.from + audio.currentTime - p.from;
      say(p.turn.e.phase, p.turn.result.say); paint({ list, t, e: p.turn.e, dot: t, live: true, line: work.line(p.turn), marks: p.turn.result.marks }); requestAnimationFrame(ride);
    };
    ride();
  }

  $('play').onclick = () => (run ? stop(true) : start({}));
  $('plain').onclick = () => start({ mic: false });
  $('compare').onclick = () => { const r = document.querySelector('[name=sg-mode][value=straw]'); r.checked = true; r.dispatchEvent(new Event('change')); $('spectrum').scrollIntoView({ block: 'start' }); };
  $('mine').onclick = () => (playback ? playback() : playMine());
  samples.forEach((b, i) => { b.onclick = () => { const same = run?.only === i; stop(same); if (!same) start({ only: i }); }; });
  $('bar-stop').onclick = $('dialog-stop').onclick = () => stop(true);
  $('vol').oninput = () => run?.gain.gain.setTargetAtTime(loud(), run.ctx.currentTime, 0.03);
  for (const r of document.querySelectorAll('[name=mins]')) r.onchange = reset;
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('numbers').textContent); $('copy').textContent = 'Copied'; }
    catch { getSelection().selectAllChildren($('numbers')); $('copy').textContent = 'Selected: now copy'; }
    setTimeout(() => { $('copy').textContent = 'Copy the numbers'; }, 2000);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && run) { run.ctx.resume().catch(() => {}); run.lock = navigator.wakeLock?.request('screen').catch(() => null); } });
  window.Straw = { get running() { return !!run; }, redraw };
  /** For the tests: what the speaker is being sent right now, and where the workout is. */
  window.guideSignal = () => { if (!run?.list) return null; const buf = new Float32Array(run.meter.fftSize); run.meter.getFloatTimeDomainData(buf); return { t: run.ctx.currentTime - run.t0, state: run.ctx.state, rate: run.ctx.sampleRate, buf: Array.from(buf) }; };
  window.workoutState = () => ({ running: !!run, kind: run?.list?.find((q) => run.ctx.currentTime - run.t0 < q.to)?.kind, line: view?.line?.flat().length || 0, dot: view?.dot ?? null, log });
  reset(); document.fonts?.ready.then(redraw);
})();
