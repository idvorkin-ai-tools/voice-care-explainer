/* Who may make or take sound: one owner at a time (the workout or a playback here, a video, the voice picture).
   Whoever takes over stops the one before. The workout owns both its tone and the microphone, and never uses both at once. */
(() => {
  const $ = (id) => document.getElementById(id);
  let now = null, live = false, mine = false;
  /** stop(asked): asked is true when the person tapped Stop, false when something else takes over. It may be called twice. */
  function take(stop) { const was = now; now = null; was?.(false); mine = true; document.dispatchEvent(new Event('guide-start')); mine = false; now = stop; }
  function free(stop) { if (now === stop) now = null; }
  function stop(asked = false) { const was = now; now = null; was?.(asked); }
  const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* only Safari has it */ } };
  const context = () => { const c = new (window.AudioContext || window.webkitAudioContext)(); c.resume().catch(() => {}); return c; };
  function light(on) { live = on; document.documentElement.classList.toggle('mic-on', on); $('bar-mic').hidden = !on; document.dispatchEvent(new Event('mic')); }

  const CUT = ['The microphone was cut off', 'A call or another app may have taken it. Start again when it is free.'];
  const REFUSED = {
    NotAllowedError: ['The microphone is blocked', 'Allow it for this page in your browser\'s settings, then try again. The rest of the page works without it.'],
    NotFoundError: ['No microphone found', 'Plug one in or connect a headset, then try again.'],
    NotReadableError: ['Another app is using the microphone', 'Close it, or end the call, then try again.'],
    None: ['This browser can\'t use a microphone here', 'Open the page over https in Safari, Edge or Chrome. The rest works without it.'],
  };
  /**
   * Opens the microphone on a context made inside the tap. heard(samples, second): plain sound, on the context's clock.
   * failed([what, advice]) comes at most once, after closing. Returns { settings, close }. The context stays open.
   */
  function openMic(ctx, { ready = () => {}, heard, failed }) {
    session('play-and-record'); // left on "playback", an iPhone refuses the microphone
    const me = { settings: {}, close };
    let stream = null, node = null, watch = 0, open = true, last = 0;
    function close() {
      if (!open) return;
      open = false; clearInterval(watch); node?.disconnect(); if (node?.port) node.port.onmessage = null; else if (node) node.onaudioprocess = null;
      stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); session('playback'); light(false);
    }
    const fail = (why) => { if (open) { close(); failed(why); } };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw { name: 'None' };
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } } });
        if (!open) { stream.getTracks().forEach((t) => t.stop()); return; } // stopped while the browser was asking
        light(true); me.settings = stream.getAudioTracks()[0].getSettings?.() || {};
        for (const t of stream.getTracks()) t.onended = () => fail(CUT);
        const got = (samples, at) => { if (open) { last = performance.now(); heard(new Float32Array(samples), at); } };
        if (ctx.audioWorklet) {
          await ctx.audioWorklet.addModule('mic-tap.js?v=2'); if (!open) return;
          node = new AudioWorkletNode(ctx, 'mic-tap', { channelCount: 1, channelCountMode: 'explicit' }); node.port.onmessage = (e) => got(e.data.samples, e.data.at);
        } else { node = ctx.createScriptProcessor(1024, 1, 1); node.onaudioprocess = (e) => got(e.inputBuffer.getChannelData(0), ctx.currentTime - 1024 / ctx.sampleRate); }
        // Browsers only run what leads to the speaker. This path carries silence.
        const mute = ctx.createGain(); mute.gain.value = 0; ctx.createMediaStreamSource(stream).connect(node).connect(mute).connect(ctx.destination);
        await ctx.resume(); if (!open) return;
        last = performance.now(); watch = setInterval(() => { if (performance.now() - last > 3000) fail(CUT); }, 500);
        ready();
      } catch (e) { fail(REFUSED[e.name] || ['The microphone didn\'t start', `Close other apps that use it, reload the page and try again. (${e.name})`]); }
    })();
    return me;
  }

  // clips.js and spectrum.js say with these events that they start, and stop when they hear one.
  document.addEventListener('guide-start', () => { if (!mine) stop(); });
  document.addEventListener('coach-sound', (e) => { if (e.detail?.on) stop(); });
  $('bar-mic').addEventListener('click', () => stop(true));
  addEventListener('pagehide', () => stop());
  document.addEventListener('visibilitychange', () => { if (document.hidden && live) stop(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) stop(true); });
  // The sources box would cover the sign that the microphone is on.
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => { if (live) stop(); });
  window.Sound = { take, free, stop, session, context, openMic, get micOn() { return live; } };
})();
