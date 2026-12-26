/* Why a straw helps: one drawing, side view, with the folds seen from above in the ring. m runs from 0 (open mouth) to 1 (straw). */
(() => {
  const $ = (id) => document.getElementById(id), svg = 'http://www.w3.org/2000/svg';
  const still = document.documentElement.classList.contains('still');
  const SAY = {
    open: 'Open mouth: the air leaves freely, and the folds hit each other harder.',
    straw: 'Straw: the narrow way out holds air back, and the folds meet more softly. High notes stretch them.',
  };
  const mix = (a, b, m) => a + (b - a) * m;
  // The way out, as stretches of [from, to, half width at each end, time an air dot spends there: open, straw]. More time means more dots.
  const WAY = [
    [[150, 396], [150, 296], 16, 16, 1.1, 1.1],
    [[150, 296], [150, 276], 2, 2, 0.12, 0.12], // between the folds
    [[150, 276], [150, 168], 21, 21, 0.8, 2.6],
    [[150, 168], [196, 118], 21, 19, 0.4, 1.5],
    [[196, 118], [282, 116], 19, 14, 0.5, 1.9],
    [[282, 116], [392, 116], 14, 40, 0.8, 0.5],
  ];
  const DOTS = 150, dots = [], GAP = WAY.reduce((s, w) => s + w[5], 0) / DOTS; // seconds between dots: the same in both states
  for (let i = 0; i < DOTS; i++) { const c = document.createElementNS(svg, 'circle'); c.setAttribute('r', 2.6); $('air-dots').append(c); dots.push({ c, side: ((i * 0.618034) % 1) * 2 - 1 }); }
  const picked = () => document.querySelector('[name=way]:checked').value;
  let m = picked() === 'straw' ? 1 : 0, flow = 0, last = 0;

  function draw(ms) {
    const dt = Math.min(50, ms - last); last = ms;
    m += ((picked() === 'straw' ? 1 : 0) - m) * (still ? 1 : 0.08);
    // The folds: with an open mouth they shut and bang, with the straw they swing a little apart. A still picture shows that moment.
    const swing = still ? -1 : Math.sin(ms / 170), g = Math.max(0.6, mix(2 + 7 * swing, 6 + 4 * swing, m));
    const hit = Math.max(0, 1 - g / 2) * (1 - m);
    for (const [id, s] of [['side-l', -1], ['side-r', 1]]) { const x = (d) => 150 + s * d; $(id).setAttribute('d', `M${x(29)} 268Q${x(14)} 272 ${x(g * 0.6)} 279V287Q${x(14)} 300 ${x(29)} 306Z`); }
    $('side-hit').style.opacity = $('ring-hit').style.opacity = hit;
    // The same folds from above, and the slide that stretches them.
    const note = still ? 0.5 : 0.5 - Math.cos(ms / 1100) / 2;
    $('ring-l').setAttribute('d', foldShape(-1, g * 1.7, m)); $('ring-r').setAttribute('d', foldShape(1, g * 1.7, m));
    $('ring-air').style.opacity = $('ring-note').style.opacity = m;
    const wide = 1 - m * 0.16 * note, tall = 1 - m * (0.24 - 0.16 * note);
    $('ring-in').setAttribute('transform', `translate(${200 * (1 - wide)} ${170 * (1 - tall)}) scale(${wide} ${tall})`);
    $('ring-dot').setAttribute('cx', 298 + 40 * note);
    // The mouth closes round the straw, and the held air tints the throat.
    const lip = mix(17, 5, m);
    $('airway').setAttribute('d', `M122 292V150Q122 92 180 92H250Q272 92 296 ${116 - lip}V${116 + lip}Q268 142 226 140Q178 142 178 176V292Z`);
    $('held').setAttribute('d', $('airway').getAttribute('d')); $('held').style.opacity = 0.42 * m;
    $('the-straw').style.opacity = m;
    const times = WAY.map((w) => mix(w[4], w[5], m)), all = times.reduce((a, b) => a + b);
    if (!still) flow += dt / 1000;
    for (const [k, { c, side }] of dots.entries()) {
      c.style.display = k * GAP < all ? '' : 'none';
      let t = (k * GAP + flow) % all, i = 0;
      while (i < WAY.length - 1 && t > times[i]) t -= times[i++];
      const [a, b, wa, wb] = WAY[i], q = Math.min(1, t / times[i]), out = i === WAY.length - 1;
      const w = out ? mix(mix(wa, wb, q), 3, m) : mix(wa, wb, q), dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy);
      c.setAttribute('cx', (a[0] + dx * q - (dy / n) * w * side).toFixed(1)); c.setAttribute('cy', (a[1] + dy * q + (dx / n) * w * side).toFixed(1));
      c.style.opacity = out ? 1 - q * 0.8 * (1 - m) : 1; c.style.fill = out && m < 0.5 ? '#2f6fb0' : '';
    }
  }
  const show = () => { $('way-say').textContent = `${SAY[picked()]} A drawing of the idea, not to scale.`; if (still) draw(0); };
  for (const r of document.querySelectorAll('[name=way]')) r.onchange = show;
  show(); draw(0);
  let seen = false;
  const loop = (ms) => { if (!seen) return; draw(ms); requestAnimationFrame(loop); };
  if (!still) new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) requestAnimationFrame(loop); }).observe($('way'));
})();
