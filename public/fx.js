// 화면 효과: 꽃가루, 폭죽, 번쩍 (진행자 화면과 폰에서 함께 사용)
(function (root) {
  let cv = null, cx = null, parts = [], running = false, W = 0, H = 0, last = 0;
  const COLORS = ['#ffd23f', '#ff4d6d', '#4cc9f0', '#7cff6b', '#b388ff', '#ff9f1c', '#ffffff', '#ff7ae0'];
  const MAX = 900;
  const pick = a => a[Math.floor(Math.random() * a.length)];

  function ensure() {
    if (cv) return;
    cv = document.createElement('canvas');
    Object.assign(cv.style, { position: 'fixed', left: 0, top: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 60 });
    document.body.appendChild(cv); cx = cv.getContext('2d');
    resize(); window.addEventListener('resize', resize);
  }
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function add(p) { if (parts.length < MAX) parts.push(p); }
  function start() { if (running) return; running = true; last = performance.now(); requestAnimationFrame(loop); }

  // 꽃가루: 위에서 비처럼 / burst면 특정 위치에서 위로 터짐
  function confetti(n = 150, o = {}) {
    ensure();
    for (let i = 0; i < n; i++) {
      const burst = o.x != null;
      add({ k: 'c', x: burst ? o.x * W : Math.random() * W, y: burst ? o.y * H : -20 - Math.random() * H * 0.6,
        vx: burst ? (Math.random() - 0.5) * 16 : (Math.random() - 0.5) * 2, vy: burst ? -6 - Math.random() * 14 : 2 + Math.random() * 3,
        w: 7 + Math.random() * 9, h: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35,
        c: pick(o.colors || COLORS), life: 1, decay: 0.0018 + Math.random() * 0.0015 });
    }
    start();
  }
  // 폭죽: 아래에서 쏘아 올라가 펑 터짐
  function firework(x = 0.2 + Math.random() * 0.6, y = 0.15 + Math.random() * 0.3, color) {
    ensure();
    add({ k: 'r', x: x * W, y: H + 10, ty: y * H, vy: -(H * 0.022 + 6), c: color || pick(COLORS), life: 1 });
    start();
  }
  function explode(x, y, c) {
    const n = 80, c2 = pick(COLORS);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, sp = 3 + Math.random() * 6;
      add({ k: 's', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c: i % 3 ? c : c2, life: 1, decay: 0.012 + Math.random() * 0.01 });
    }
  }
  // 화면 번쩍
  function flash(color = '#fff') {
    const d = document.createElement('div');
    Object.assign(d.style, { position: 'fixed', inset: 0, background: color, opacity: 0.85, zIndex: 59, pointerEvents: 'none', transition: 'opacity .9s ease-out' });
    document.body.appendChild(d);
    requestAnimationFrame(() => requestAnimationFrame(() => { d.style.opacity = 0; }));
    setTimeout(() => d.remove(), 1100);
  }
  // 한바탕 축하: sec초 동안 폭죽 + 꽃가루
  let celebTimers = [];
  function later(fn, ms) { const id = setTimeout(() => { celebTimers = celebTimers.filter(x => x !== id); fn(); }, ms); celebTimers.push(id); }
  function celebrate(sec = 7, power = 1) {
    stop();
    confetti(Math.round(220 * power));
    const n = Math.round(sec * 1.6 * power);
    for (let i = 0; i < n; i++) later(() => firework(), (i / n) * sec * 1000 + Math.random() * 300);
    later(() => confetti(Math.round(120 * power)), sec * 500);
  }
  function stop() { celebTimers.forEach(clearTimeout); celebTimers = []; }
  function clear() { stop(); parts = []; }

  function loop(now) {
    const dt = Math.min(3, (now - last) / 16.7); last = now;
    cx.clearRect(0, 0, W, H);
    const next = [];
    for (const p of parts) {
      if (p.k === 'c') {
        p.vy += 0.12 * dt; p.vy = Math.min(p.vy, 5); p.vx *= 0.99; p.x += p.vx * dt + Math.sin(now / 300 + p.r) * 0.6; p.y += p.vy * dt; p.r += p.vr * dt;
        p.life -= p.decay * dt;
        if (p.y < H + 30 && p.life > 0) {
          cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.scale(1, Math.cos(p.r * 2));
          cx.globalAlpha = Math.min(1, p.life * 2); cx.fillStyle = p.c; cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); cx.restore();
          next.push(p);
        }
      } else if (p.k === 'r') {
        p.y += p.vy * dt; p.vy *= 0.985;
        cx.globalAlpha = 1; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, 3, 0, 7); cx.fill();
        cx.globalAlpha = 0.4; cx.fillRect(p.x - 1, p.y, 2, 26);
        if (p.y <= p.ty || p.vy > -2) explode(p.x, p.y, p.c); else next.push(p);
      } else {
        p.vy += 0.07 * dt; p.vx *= 0.97; p.vy *= 0.97; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.decay * dt;
        if (p.life > 0) {
          cx.globalAlpha = p.life; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, 2.6, 0, 7); cx.fill();
          next.push(p);
        }
      }
    }
    parts = next; cx.globalAlpha = 1;
    if (parts.length || celebTimers.length) requestAnimationFrame(loop); else { running = false; cx.clearRect(0, 0, W, H); }
  }

  root.FX = { confetti, firework, flash, celebrate, clear };
})(window);
