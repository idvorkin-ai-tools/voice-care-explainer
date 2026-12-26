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
  function draw() {
    const h = innerHeight;
    for (const { el, layers } of scenes) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h || still) continue;
      const p = -r.top / h; // 0 when the scene fills the screen
      for (const l of layers) l.style.transform = `translate3d(0,${(p * l.dataset.speed * h).toFixed(1)}px,0)`;
    }
    const on = scrollY > h * 0.5 || !!window.Straw?.running || !!window.Sound?.micOn;
    bar.classList.toggle('on', on); bar.inert = !on;
  }
  let queued = false;
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', ask);

  for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => $(b.dataset.open).showModal();
  for (const d of document.querySelectorAll('dialog')) d.onclick = (e) => { if (e.target === d) d.close(); };
  for (const d of document.querySelectorAll('.dots')) d.innerHTML = '<i></i>'.repeat(+d.dataset.n);
  for (const d of document.querySelectorAll('.dots')) d.setAttribute('aria-hidden', 'true');

  /* ---- The vocal folds, seen from above. gap = half the opening at its widest, in drawing units. ---- */
  const FOLDS = {
    quiet: { gap: 62, swing: 0, say: 'Quiet: the folds rest apart so you can breathe.' },
    easy: { gap: 7, swing: 7, say: 'Easy voice: the folds just meet, over and over. Slowed down so you can see it.' },
    pressed: { gap: -10, swing: 13, say: 'Pressed voice: the folds are held tight and pushed apart by force. Slowed down so you can see it.' },
  };
  /** One fold, seen from above. s: -1 left, 1 right. flat: 0 hinged at the top, 1 side by side. straw.js draws with it too. */
  window.foldShape = (s, g, flat = 0) => {
    const x = (d) => 200 + s * d;
    return `M${x(1 + (g - 1) * flat)} 34 Q${x(g * 0.9)} 120 ${x(g)} 300 L${x(g + 64)} 330 Q${x(98)} 170 ${x(46)} 14 Z`;
  };
  let fold = FOLDS.easy, gap = fold.gap;
  function drawFolds(ms) {
    gap += (fold.gap - gap) * (still ? 1 : 0.12);
    const g = Math.max(1, gap + (still ? 0 : Math.sin(ms / 170) * fold.swing));
    $('fold-l').setAttribute('d', foldShape(-1, g)); $('fold-r').setAttribute('d', foldShape(1, g));
  }
  const showFold = () => { fold = FOLDS[document.querySelector('[name=fold]:checked').value]; $('folds-say').textContent = `${fold.say} A simple drawing, not to scale.`; if (still) drawFolds(0); };
  for (const r of document.querySelectorAll('[name=fold]')) r.onchange = showFold;
  showFold(); drawFolds(0);
  let foldsSeen = false;
  const loopFolds = (ms) => { if (!foldsSeen) return; drawFolds(ms); requestAnimationFrame(loopFolds); };
  if (!still) new IntersectionObserver(([e]) => { const was = foldsSeen; foldsSeen = e.isIntersecting; if (foldsSeen && !was) requestAnimationFrame(loopFolds); }).observe($('folds'));

  // player.js and sound.js say when a tone or the microphone is running.
  for (const e of ['mic', 'playing']) document.addEventListener(e, draw);
  draw();

  /* Hooks for the picture checks: ?p=0..1 and ?screenshot=1 */
  if (params.has('p') || shot) {
    const seen = [...document.images].map((i) => (i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; })));
    Promise.all([document.fonts.ready, ...seen]).then(() => {
      scrollTo(0, (+params.get('p') || 0) * (document.documentElement.scrollHeight - innerHeight)); draw(); window.Straw.redraw();
      requestAnimationFrame(() => requestAnimationFrame(() => { document.body.id = 'screenshot-ready'; }));
    });
  }
})();
