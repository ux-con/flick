// The desk: a window thrown across a little screen, with Flick's own numbers (Desk feel: friction 4.4 per second,
// an edge gives back 30 %; a throw that would stop just short of an edge rests flush against it). It throws right,
// bumps off the edge and settles; then is flicked back and comes to rest flush against the left edge; and again.
// Reduce Motion: it stays still. A Pause key stops it (and it stops while scrolled away).
(() => {
  const screen = document.querySelector('.desk-screen');
  if (!screen) return;
  const win = screen.querySelector('.desk-win'), hand = screen.querySelector('.desk-hand');
  const toggle = document.querySelector('.desk-toggle');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const K = 4.4, BOUNCE = 0.3, H = 1 / 480;

  let W = 0, w = 0, x = 0, playing = !still.matches, seen = true, last = 0, t = 0, plan = [], step = 0;
  const measure = () => { W = screen.clientWidth; w = win.offsetWidth; };

  // One glide, integrated exactly as Flick does (exponential friction per small step, soft bumps).
  function glide(x0, v) {
    const pts = [];
    let px = x0, pv = v, age = 0;
    const max = W - w;
    while (Math.abs(pv) > 14 / 1440 * W && age < 4) {
      const d = Math.exp(-K * H);
      px += pv * (1 - d) / K; pv *= d;
      if (px > max) { px = max - (px - max) * BOUNCE; pv = -pv * BOUNCE; }
      if (px < 0) { px = -px * BOUNCE; pv = -pv * BOUNCE; }
      age += H;
      pts.push(px);
    }
    return pts;
  }

  // The script, in seconds: [kind, duration, …].
  function build() {
    measure();
    const max = W - w;
    const a = 0.06 * W;
    const drag1 = 0.12 * W, v1 = 3.1 * W;                   // a hard throw right: it bumps and settles
    const g1 = glide(a + drag1, v1);
    const rest1 = g1.length ? g1[g1.length - 1] : max;
    const drag2 = -0.1 * W;
    const from2 = rest1 + drag2;
    const v2 = -from2 * K * 1.0;                            // aimed to rest flush at 0 (Magnetic Edges)
    const g2 = glide(from2, v2).map(p => Math.max(0, p));
    plan = [
      { kind: 'rest', d: 0.9, x: a, hand: 0 },
      { kind: 'drag', d: 0.3, x0: a, x1: a + drag1 },
      { kind: 'glide', pts: g1 },
      { kind: 'rest', d: 1.0, x: rest1, hand: 0 },
      { kind: 'drag', d: 0.25, x0: rest1, x1: from2 },
      { kind: 'glide', pts: g2 },
      { kind: 'rest', d: 1.2, x: 0, hand: 0 },
      { kind: 'drag', d: 0.25, x0: 0, x1: a, ease: true },
    ];
    plan.forEach(p => { if (p.kind === 'glide') p.d = p.pts.length * H; });
    step = 0; t = 0;
  }

  function place(px, handOn, hx) {
    x = px;
    win.style.transform = `translateX(${px}px)`;
    if (hand) {
      hand.style.opacity = handOn ? 1 : 0;
      hand.style.transform = `translate(${hx + w * 0.5}px, ${screen.clientHeight * 0.18 + 6}px)`;
    }
  }

  function frame(now) {
    if (!playing || !seen) { last = 0; return; }
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    t += dt;
    let p = plan[step];
    while (t >= p.d) { t -= p.d; step = (step + 1) % plan.length; p = plan[step]; }
    if (p.kind === 'rest') place(p.x, false, p.x);
    else if (p.kind === 'drag') {
      // The hand speeds up through the drag (a flick ends mid-swing).
      const u = t / p.d, e = p.ease ? u * u * (3 - 2 * u) : u * u;
      const px = p.x0 + (p.x1 - p.x0) * e;
      place(px, !p.ease, px);
    } else {
      const i = Math.min(p.pts.length - 1, Math.floor(t / H));
      place(p.pts[i], false, p.pts[0]);
    }
    requestAnimationFrame(frame);
  }

  function play(on) {
    playing = on && !still.matches;
    if (toggle) { toggle.textContent = playing ? 'Pause' : 'Play'; toggle.setAttribute('aria-pressed', String(!playing)); }
    if (playing) requestAnimationFrame(frame);
  }

  build();
  place(0.06 * W, false, 0);
  toggle && toggle.addEventListener('click', () => play(!playing));
  still.addEventListener('change', () => { build(); place(0.06 * W, false, 0); play(!still.matches); });
  addEventListener('resize', () => { build(); });
  new IntersectionObserver(es => { seen = es[0].isIntersecting; if (seen && playing) requestAnimationFrame(frame); }).observe(screen);
  play(playing);
})();
