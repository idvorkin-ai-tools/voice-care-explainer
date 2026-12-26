/* Plays a listed moment of a video on the page, in YouTube's own player. Nothing is asked of YouTube before a tap.
   Every link in a ul.watch with a start time (t=44s) gets this. data-end="61" on the link stops it at second 61; without it
   the video plays on. Without this script each one stays a plain link to the same moment. */
(() => {
  const HOST = 'https://www.youtube-nocookie.com';
  let shut = null, mine = false; // shut closes the open one
  /** Tells everything else on the page to be silent, and the microphone to stop. */
  function hush() { mine = true; document.dispatchEvent(new Event('guide-start')); document.dispatchEvent(new CustomEvent('coach-sound', { detail: { mic: false, on: true } })); mine = false; }
  document.addEventListener('guide-start', () => { if (!mine) shut?.(); });
  document.addEventListener('coach-sound', (e) => { if (!mine && e.detail?.on) shut?.(); });

  function open(link) {
    const at = new URL(link.href), id = at.searchParams.get('v'), from = parseInt(at.searchParams.get('t'), 10), to = +link.dataset.end || Infinity;
    const me = document.createElement('div'); me.className = 'clip'; me.setAttribute('role', 'group'); me.setAttribute('aria-label', 'Video');
    me.innerHTML = '<div class="screen"></div><p class="small" role="status" hidden></p><div class="clip-row"><button type="button" class="ghost" hidden>Play it again</button><a class="ghost" target="_blank" rel="noopener">Open on YouTube</a><button type="button" class="ghost">Close</button></div>';
    const [again, close] = me.querySelectorAll('button'), screen = me.firstChild, words = me.children[1]; me.querySelector('a').href = link.href;
    (link.closest('.steps > li') || link.closest('li')).append(me); link.setAttribute('aria-expanded', 'true');
    let frame = null, knock = 0;
    const post = (m) => frame?.contentWindow?.postMessage(JSON.stringify({ id: 1, channel: 'widget', ...m }), HOST);
    const end = (why = '') => { clearInterval(knock); frame?.remove(); frame = null; screen.hidden = true; again.hidden = !!why; words.hidden = !why; words.textContent = why; };
    function play() {
      hush(); screen.hidden = false; again.hidden = true;
      frame = document.createElement('iframe'); frame.title = 'YouTube video'; frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'; frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.src = `${HOST}/embed/${id}?${new URLSearchParams({ start: from, ...(to < Infinity && { end: to }), autoplay: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin })}`;
      screen.replaceChildren(frame);
      knock = setInterval(() => { post({ event: 'listening' }); for (const e of ['onStateChange', 'onError']) post({ event: 'command', func: 'addEventListener', args: [e] }); }, 400);
    }
    const hear = (e) => {
      if (e.origin !== HOST || !frame || e.source !== frame.contentWindow) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      clearInterval(knock);
      if (m.event === 'onError') end('YouTube won\'t play this one here, so use the link.');
      else if ((m.event === 'onStateChange' && m.info === 0) || m.info?.playerState === 0 || m.info?.currentTime >= to) end();
    };
    const gone = () => { if (shut !== gone) return; shut = null; end(); removeEventListener('message', hear); me.remove(); link.setAttribute('aria-expanded', 'false'); };
    addEventListener('message', hear); again.onclick = play; close.onclick = () => { gone(); link.focus(); };
    shut = gone; play(); me.scrollIntoView({ block: 'nearest' });
  }
  for (const a of document.querySelectorAll('.watch a[href*="youtube.com/watch"][href*="t="]')) {
    a.classList.add('plays'); a.setAttribute('role', 'button'); a.setAttribute('aria-expanded', 'false');
    a.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); const same = a.getAttribute('aria-expanded') === 'true'; shut?.(); if (!same) open(a); });
    a.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); a.click(); } });
  }
})();
