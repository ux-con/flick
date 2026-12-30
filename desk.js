// The desk: three windows to throw, with Flick's own numbers (Engine/Physics.swift): the release speed is a least-squares
// fit over the hand's last 75 ms, friction and bounce are the app's Ice, Desk and Felt, big windows are heavier, a throw
// that would stop just short of an edge rests flush against it, and a window caught mid-glide and flicked on keeps half
// its speed. Every window takes its own finger, so two hands can throw two. A touch that starts on the
// desk belongs to the desk; it never scrolls the page. Arrow keys throw the focused window. One throw shows the way, then it waits for
// you. Reduce Motion: a thrown window goes straight to where it would have come to rest.
(() => {
  const desk = document.querySelector('.desk-screen');
  if (!desk || !window.PointerEvent) return;
  const say = document.querySelector('.desk-say'), hand = desk.querySelector('.desk-hand');
  const giveKey = document.querySelector('[data-give]'), feelKeys = [...document.querySelectorAll('[data-feel]')];
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const FEELS = { ice: [0.05, 0.8], desk: [0.4, 0.5], felt: [0.85, 0.12] };
  const SETTLE = 14, FLICK = 775, MAX = 7000, MAGNET = 28, SINK = 10, TOP = 0.35;
  let friction, bounce, W = 0, H = 0, s = 1, raf = 0, last = 0, giving = false, touched = false, seen = false, top = 10;

  const wins = [...desk.querySelectorAll('.desk-win')].map((el) => ({ el, x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, mode: 'rest', track: [], caught: null }));
  const place = (o) => { o.el.style.transform = `translate3d(${o.x}px, ${o.y}px, 0)`; };
  const mid = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));
  const raise = (o) => { o.el.style.zIndex = ++top; };
  const now = () => performance.now() / 1000;

  function feel(name) {
    const [weight, b] = FEELS[name];
    friction = 2.6 + 4.9 * weight; bounce = 0.6 * b;
    for (const k of feelKeys) k.setAttribute('aria-pressed', String(k.dataset.feel === name));
  }
  // Points on a desktop to pixels here: the desk stands for a 1440-point display (a phone's, for a smaller one).
  function measure() {
    const fx = W ? 1 / W : 0, fy = H ? 1 / H : 0, first = !W;
    W = desk.clientWidth; H = desk.clientHeight; s = mid(W / 1440, 0.4, 1.2);
    for (const o of wins) {
      o.w = o.el.offsetWidth; o.h = o.el.offsetHeight;
      const x = first ? parseFloat(o.el.dataset.x) : o.x * fx, y = first ? parseFloat(o.el.dataset.y) : o.y * fy;
      o.x = mid(x * W, 0, W - o.w); o.y = mid(y * H, 0, H - o.h);
      if (o.mode !== 'held') o.mode = 'rest';
      place(o);
    }
  }
  const drag = (o) => friction * mid(Math.pow((o.w * o.h) / (s * s) / 700000, 0.15), 0.85, 1.2);

  // One small step of a glide: exact friction, soft bumps; the foot of the desk gives a little and eases the window back.
  function step(o, k, dt) {
    const d = Math.exp(-k * dt), maxX = W - o.w, maxY = H - o.h;
    let hit = 0;
    o.x += (o.vx * (1 - d)) / k; o.vx *= d;
    if (o.x > maxX && o.vx > 0) { hit = o.vx; o.x = maxX - (o.x - maxX) * bounce; o.vx *= -bounce; }
    if (o.x < 0 && o.vx < 0) { hit = -o.vx; o.x = -o.x * bounce; o.vx *= -bounce; }
    if (o.y > maxY) {
      const past = o.y - maxY; o.vy += (-2 * SINK * o.vy - SINK * SINK * past) * dt; o.y += o.vy * dt;
      if (o.vy < 0 && o.y - maxY < 0.4) { o.y = maxY; o.vy = 0; }
    } else { o.y += (o.vy * (1 - d)) / k; o.vy *= d; }
    if (o.y < 0 && o.vy < 0) { hit = Math.max(hit, -o.vy); o.y = 0; o.vy *= -bounce * TOP; }
    return hit;
  }
  const slow = (o) => Math.hypot(o.vx, o.vy) < SETTLE * s && o.y <= H - o.h + 0.5;
  function landing(o, vx, vy) {
    const g = { x: o.x, y: o.y, w: o.w, h: o.h, vx, vy }, k = drag(o);
    for (let i = 0; i < 960 && !slow(g); i++) step(g, k, 1 / 240);
    return g;
  }
  // Magnetic edges: aim the throw so it ends flush, rather than snapping afterwards.
  function aim(o) {
    const vx = o.vx, vy = o.vy, end = landing(o, vx, vy), reach = MAGNET * s;
    const near = (v, spots) => spots.find((p) => Math.abs(p - v) < reach && Math.abs(p - v) > 0.5);
    const gx = near(end.x, [0, W - o.w]), gy = near(end.y, [0, H - o.h]);
    for (let i = 0; i < 5; i++) {
      const e = landing(o, o.vx, o.vy);
      if (gx != null && (e.x - o.x) * (gx - o.x) > 0 && Math.abs(e.x - o.x) > 40 * s) o.vx *= (gx - o.x) / (e.x - o.x);
      if (gy != null && (e.y - o.y) * (gy - o.y) > 0 && Math.abs(e.y - o.y) > 40 * s) o.vy *= (gy - o.y) / (e.y - o.y);
    }
    const was = Math.hypot(vx, vy), is = Math.hypot(o.vx, o.vy);
    if (is > was * 1.33 || is < was * 0.67) { o.vx = vx; o.vy = vy; }
  }

  // Give Way: the smallest move that clears a window, the way the mover is going first, and never off the desk.
  function shove(o, tx, ty) {
    if (!giving) return false;
    let any = false;
    for (const b of wins) {
      if (b === o || b.mode === 'held') continue;
      const bx = b.mode === 'push' ? b.tx : b.x, by = b.mode === 'push' ? b.ty : b.y;
      if (o.x + o.w <= bx + 1 || o.x >= bx + b.w - 1 || o.y + o.h <= by + 1 || o.y >= by + b.h - 1) continue;
      const ways = [[o.x + o.w - bx, 0], [o.x - bx - b.w, 0], [0, o.y + o.h - by], [0, o.y - by - b.h]]
        .filter(([x, y]) => bx + x >= -1 && bx + x <= W - b.w + 1 && by + y >= -1 && by + y <= H - b.h + 1)
        .sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
      const go = ways.find(([x, y]) => x * tx + y * ty > 0) || ways[0];
      if (!go) continue;
      if (b.mode !== 'push') { b.vx = b.vy = 0; any = true; }
      b.mode = 'push'; b.tx = bx + go[0]; b.ty = by + go[1];
    }
    return any;
  }

  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    let busy = false;
    for (const o of wins) {
      if (o.mode === 'glide') {
        const k = drag(o), n = Math.max(1, Math.ceil(dt * 480));
        let hit = 0;
        for (let i = 0; i < n; i++) hit = Math.max(hit, step(o, k, dt / n));
        if (hit > 900 * s && o.finger && navigator.vibrate) try { navigator.vibrate(8); } catch {}
        if (shove(o, o.vx, o.vy)) { o.vx *= 0.6; o.vy *= 0.6; }
        if (slow(o)) { o.mode = 'rest'; o.x = mid(o.x, 0, W - o.w); o.y = mid(o.y, 0, H - o.h); } else busy = true;
        place(o);
      } else if (o.mode === 'push') {
        const w = 22, n = 4;
        for (let i = 0; i < n; i++) {
          const h = dt / n;
          o.vx += (-2 * w * o.vx - w * w * (o.x - o.tx)) * h; o.x += o.vx * h;
          o.vy += (-2 * w * o.vy - w * w * (o.y - o.ty)) * h; o.y += o.vy * h;
        }
        if (Math.hypot(o.x - o.tx, o.y - o.ty) < 0.3 && Math.hypot(o.vx, o.vy) < 4) { o.x = o.tx; o.y = o.ty; o.mode = 'rest'; } else busy = true;
        place(o);
      }
    }
    if (busy && seen) raf = requestAnimationFrame(frame); else last = 0;
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(frame); };

  function velocity(track, t) {
    const end = track[track.length - 1];
    if (!end || t - end.t > 0.1) return [0, 0];
    const a = track.filter((p) => p.t >= end.t - 0.075), n = a.length;
    if (n < 3 || end.t - a[0].t < 0.012) return [0, 0];
    const tail = a.filter((p) => p.t >= end.t - 0.05), f = tail[0];
    if (end.t - f.t >= 0.04 && Math.hypot(end.x - f.x, end.y - f.y) < 1.5) return [0, 0];
    const m = (k) => a.reduce((q, p) => q + p[k], 0) / n, mt = m('t'), mx = m('x'), my = m('y');
    let tt = 0, tx = 0, ty = 0;
    for (const p of a) { const d = p.t - mt; tt += d * d; tx += d * (p.x - mx); ty += d * (p.y - my); }
    return [tx / tt, ty / tt];
  }
  function fling(o, vx, vy) {
    const c = o.caught, v = Math.hypot(vx, vy);
    if (c && now() - c.t < 0.6 && v > 1) {
      const cl = Math.hypot(c.vx, c.vy), cos = (vx * c.vx + vy * c.vy) / (v * cl);
      if (cos > 0.7) { const more = (0.5 * cl * cos) / v; vx += vx * more; vy += vy * more; }
    }
    o.caught = null;
    const speed = Math.hypot(vx, vy);
    if (speed < FLICK * s) { o.mode = 'rest'; o.x = mid(o.x, 0, W - o.w); o.y = mid(o.y, 0, H - o.h); place(o); return 0; }
    const cap = Math.min(1, (MAX * s) / speed);
    o.vx = vx * cap; o.vy = vy * cap; o.x = mid(o.x, 0, W - o.w); o.y = Math.max(o.y, 0);
    aim(o);
    if (still.matches) {
      const e = landing(o, o.vx, o.vy); o.x = mid(e.x, 0, W - o.w); o.y = mid(e.y, 0, H - o.h); o.mode = 'rest'; place(o);
      if (shove(o, vx, vy)) for (const b of wins) if (b.mode === 'push') { b.x = b.tx; b.y = b.ty; b.mode = 'rest'; place(b); }
    } else { o.mode = 'glide'; run(); }
    return Math.round((speed * cap) / s / 10) * 10;
  }
  function tell(speed, name) {
    if (!say || !speed) return;
    say.textContent = `${name}: ${speed.toLocaleString('en-US')} points a second.` + (speed > 5500 ? ' Easy.' : speed < 1400 ? ' Gently done.' : '');
  }

  for (const o of wins) {
    const el = o.el, name = el.dataset.name;
    let id = null, ox = 0, oy = 0;
    const at = (e) => { const r = desk.getBoundingClientRect(); return { t: e.timeStamp / 1000, x: e.clientX - r.left - desk.clientLeft, y: e.clientY - r.top - desk.clientTop }; };
    el.addEventListener('pointerdown', (e) => {
      if (id !== null || e.button !== 0) return;
      takeOver(); id = e.pointerId; el.setPointerCapture(id);
      o.caught = o.mode === 'glide' ? { vx: o.vx, vy: o.vy, t: now() } : null;
      if (o.caught && say) say.textContent = `${name}: caught.`;
      const p = at(e); o.mode = 'held'; o.finger = e.pointerType === 'touch'; o.track = [p]; ox = p.x - o.x; oy = p.y - o.y;
      el.style.setProperty('--px', ox + 'px'); el.style.setProperty('--py', oy + 'px');
      el.classList.add('held'); raise(o);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const many = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const q of many.length ? many : [e]) { const p = at(q), z = o.track[o.track.length - 1]; if (p.t > z.t) o.track.push(p); }
      if (o.track.length > 60) o.track.splice(0, 30);
      const p = at(e), dx = p.x - ox - o.x, dy = p.y - oy - o.y, keep = 72 * s;
      o.x = mid(p.x - ox, keep - o.w, W - keep); o.y = mid(p.y - oy, 0, H - 40 * s);
      place(o);
      if (shove(o, dx, dy)) run();
    });
    const drop = (e, thrown) => {
      if (e.pointerId !== id) return;
      id = null; el.classList.remove('held');
      const v = thrown ? velocity(o.track, e.timeStamp / 1000) : [0, 0];
      tell(fling(o, v[0], v[1]), name);
    };
    el.addEventListener('pointerup', (e) => drop(e, true));
    el.addEventListener('pointercancel', (e) => drop(e, false));
    el.addEventListener('keydown', (e) => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (way) {
        e.preventDefault(); if (e.repeat) return;
        takeOver(); raise(o); o.caught = o.mode === 'glide' ? { vx: o.vx, vy: o.vy, t: now() } : null;
        tell(fling(o, way[0] * 3200 * s, way[1] * 3200 * s), name);
      } else if (e.key === ' ') { e.preventDefault(); if (o.mode === 'glide') { o.mode = 'rest'; if (say) say.textContent = `${name}: caught.`; } }
    });
  }

  // One throw, by a fingertip that isn't there, until someone does better.
  function takeOver() { touched = true; hand.style.opacity = 0; }
  function show() {
    if (touched || still.matches) return;
    touched = true; shown = true;
    const o = wins[wins.length - 1], x0 = o.x, y0 = o.y, t0 = performance.now();
    touched = false; raise(o);
    const pull = (t) => {
      if (touched || o.mode !== 'rest') { hand.style.opacity = 0; return; }
      const u = Math.min(1, (t - t0) / 420), e = u * u;
      o.x = x0 - e * W * 0.12; o.y = y0 - e * H * 0.05; place(o);
      hand.style.opacity = 1; hand.style.zIndex = top + 1; hand.style.transform = `translate(${o.x + o.w / 2}px, ${o.y + 14}px)`;
      if (u < 1) requestAnimationFrame(pull); else { hand.style.opacity = 0; fling(o, -2700 * s, -500 * s); }
    };
    requestAnimationFrame(pull);
  }
  let shown = false;

  for (const k of feelKeys) k.addEventListener('click', () => feel(k.dataset.feel));
  giveKey.addEventListener('click', () => { giving = !giving; giveKey.setAttribute('aria-pressed', String(giving)); });
  if (say && matchMedia('(pointer: coarse)').matches) say.textContent = 'Put a finger on a window, and let go mid-swing. Two hands, two windows.';
  feel('desk'); measure(); desk.classList.add('ready');
  new ResizeObserver(measure).observe(desk);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) { run(); if (!shown) setTimeout(() => { if (seen && !shown) show(); }, 900); } }, { threshold: 0.4 }).observe(desk);
})();
