// 승부차기: 키커 뒤에서 골대를 보는 1인칭 화면 그리기 — 폰·진행자 화면이 같이 써요
(function (root) {
  // 골대(화면 비율): 왼쪽·오른쪽·위·아래(골라인)
  const GOAL = { x0: 0.12, x1: 0.88, y0: 0.17, y1: 0.5 };
  const SPOT = { x: 0.56, y: 0.84 };
  // 1~6 구역 (위 1·2·3, 아래 4·5·6)
  const zoneRect = (z, W, H) => {
    const c = (z - 1) % 3, r = z > 3 ? 1 : 0, gw = (GOAL.x1 - GOAL.x0) * W, gh = (GOAL.y1 - GOAL.y0) * H;
    return { x: GOAL.x0 * W + c * gw / 3, y: GOAL.y0 * H + r * gh / 2, w: gw / 3, h: gh / 2 };
  };
  const zoneCenter = (z, W, H) => { const r = zoneRect(z, W, H); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
  const crowdCache = {};
  function crowd(W, H) {                                  // 관중석 (한 번만 그려 둠)
    const key = W + 'x' + H; if (crowdCache[key]) return crowdCache[key];
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, Math.round(H * 0.3)) : Object.assign(document.createElement('canvas'), { width: W, height: Math.round(H * 0.3) });
    const g = c.getContext('2d'), h = c.height;
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#1b1a2e'); grd.addColorStop(1, '#2e2b45'); g.fillStyle = grd; g.fillRect(0, 0, W, h);
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const cols = ['#e63946', '#f1faee', '#457b9d', '#ffd23f', '#2a9d8f', '#f4a261', '#ffffff', '#c1121f', '#8ecae6'];
    const sz = Math.max(3, W / 90);
    for (let y = sz; y < h; y += sz * 1.25) for (let x = (Math.floor(y / sz) % 2) * sz * 0.6; x < W; x += sz * 1.2) {
      g.fillStyle = cols[Math.floor(rnd() * cols.length)]; g.globalAlpha = 0.55 + rnd() * 0.45;
      g.beginPath(); g.arc(x + rnd() * 2, y, sz * 0.42, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    return crowdCache[key] = c;
  }
  function person(g, x, y, h, shirt, o = {}) {           // 사람 (서 있거나 몸을 날려요) · (x, y) = 발
    g.save(); g.translate(x, y); g.rotate(o.rot || 0);
    const u = h / 10;
    g.fillStyle = o.shorts || '#1d1d2b'; g.fillRect(-u * 1.5, -u * 4.3, u * 3, u * 1.6);                 // 바지
    g.fillStyle = o.socks || '#f1f1f1'; g.fillRect(-u * 1.4, -u * 2.8, u * 1.1, u * 2.8); g.fillRect(u * 0.3, -u * 2.8, u * 1.1, u * 2.8);   // 다리
    g.fillStyle = shirt; g.beginPath(); g.roundRect(-u * 1.8, -u * 7.6, u * 3.6, u * 3.5, u * 0.8); g.fill();   // 몸통
    const arm = o.arms || 0;                             // 팔 (골키퍼는 벌려요)
    g.save(); g.translate(-u * 1.7, -u * 7.2); g.rotate(-0.4 - arm); g.fillRect(-u * 0.5, 0, u * 1, u * 3.4); g.restore();
    g.save(); g.translate(u * 1.7, -u * 7.2); g.rotate(0.4 + arm); g.fillRect(-u * 0.5, 0, u * 1, u * 3.4); g.restore();
    if (o.gloves) { g.fillStyle = '#ffd23f';
      for (const sx of [-1, 1]) { const a = (0.4 + arm) * sx, ex = sx * u * 1.7 + Math.sin(a) * u * 3.4 * 1, ey = -u * 7.2 + Math.cos(a) * u * 3.4; g.beginPath(); g.arc(ex, ey, u * 0.7, 0, 7); g.fill(); } }
    g.fillStyle = o.skin || '#f1c7a1'; g.beginPath(); g.arc(0, -u * 8.6, u * 1.1, 0, 7); g.fill();       // 머리
    g.fillStyle = o.hair || '#3b2a1a'; g.beginPath(); g.arc(0, -u * 8.9, u * 1.1, Math.PI, 0); g.fill();
    if (o.num) { g.fillStyle = '#fff'; g.font = `900 ${u * 1.8}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.num, 0, -u * 5.9); }
    g.restore();
  }
  function ball(g, x, y, r, spin) {
    g.save(); g.translate(x, y); g.rotate(spin || 0);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    g.fillStyle = '#222'; for (let k = 0; k < 5; k++) { const a = k * 1.2566; g.beginPath(); g.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.22, 0, 7); g.fill(); }
    g.beginPath(); g.arc(0, 0, r * 0.25, 0, 7); g.fill();
    g.strokeStyle = '#0003'; g.lineWidth = r * 0.08; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
    g.restore();
  }
  // s = { keeper: 색, kicker: 색, num, zones: 구역 숫자 보이기, pick: 고른 구역, t: 0~1 (차는 장면), kz, gz, goal, banner }
  function draw(g, W, H, s) {
    g.save();
    g.drawImage(crowd(W, H), 0, 0);
    const adY = H * 0.27, adH = H * 0.075;                // 광고판
    g.fillStyle = '#3b2d8f'; g.fillRect(0, adY, W, adH);
    g.fillStyle = '#ffffff'; g.font = `900 ${adH * 0.5}px sans-serif`; g.textBaseline = 'middle';
    g.textAlign = 'center'; for (let x = W * 0.06; x < W; x += W * 0.27) g.fillText('PARTY CUP ⚽', x, adY + adH / 2);
    const fieldY = adY + adH;                             // 잔디 (멀수록 좁은 줄무늬)
    g.fillStyle = '#3f8a3a'; g.fillRect(0, fieldY, W, H - fieldY);
    let y = fieldY, k = 0, band = H * 0.03;
    while (y < H) { g.fillStyle = k % 2 ? '#4a9844' : '#3f8a3a'; g.fillRect(0, y, W, band); y += band; band *= 1.28; k++; }
    // 골라인 · 골 에어리어 (원근)
    const gl = GOAL.y1 * H;
    g.strokeStyle = '#ffffffcc'; g.lineWidth = Math.max(2, W * 0.004);
    g.beginPath(); g.moveTo(0, gl); g.lineTo(W, gl); g.stroke();
    g.beginPath(); g.moveTo(W * 0.02, gl); g.lineTo(-W * 0.1, H * 0.66); g.lineTo(W * 1.1, H * 0.66); g.lineTo(W * 0.98, gl); g.stroke();
    // 골대: 뒷그물 → 그물 줄 → 골대 기둥
    const x0 = GOAL.x0 * W, x1 = GOAL.x1 * W, y0 = GOAL.y0 * H, y1 = gl, dx = W * 0.045, dy = H * 0.035;
    g.fillStyle = '#ffffff1c'; g.fillRect(x0 + dx, y0 + dy, x1 - x0 - 2 * dx, y1 - y0 - dy);
    g.strokeStyle = '#ffffff40'; g.lineWidth = 1;
    const bulge = s.goal && s.t > 0.45 ? Math.sin(Math.min(1, (s.t - 0.45) / 0.2) * Math.PI) * W * 0.012 : 0;
    for (let i = 0; i <= 24; i++) { const xx = x0 + dx + (x1 - x0 - 2 * dx) * i / 24; g.beginPath(); g.moveTo(xx, y0 + dy - bulge); g.lineTo(xx, y1); g.stroke(); }
    for (let i = 0; i <= 10; i++) { const yy = y0 + dy + (y1 - y0 - dy) * i / 10; g.beginPath(); g.moveTo(x0 + dx, yy); g.lineTo(x1 - dx, yy); g.stroke(); }
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + dx, y0 + dy); g.moveTo(x1, y0); g.lineTo(x1 - dx, y0 + dy); g.moveTo(x0, y1); g.lineTo(x0 + dx, y1 - 1); g.moveTo(x1, y1); g.lineTo(x1 - dx, y1 - 1); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(4, W * 0.012); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.lineTo(x1, y0); g.lineTo(x1, y1); g.stroke();
    // 골키퍼: 가운데 → 고른 곳으로 몸을 날려요
    const kh = H * 0.25, gx = W * 0.5, gy = gl - H * 0.005;
    let kx = gx, ky = gy, rot = 0, arms = 0.9;
    const t = s.t == null ? -1 : s.t;
    if (t >= 0 && s.gz) {
      const e = Math.min(1, Math.max(0, (t - 0.08) / 0.4)), ease = 1 - (1 - e) * (1 - e), z = zoneCenter(s.gz, W, H), col = (s.gz - 1) % 3, top = s.gz <= 3;
      if (col === 1) { ky = gy - (top ? H * 0.06 : -H * 0.0) * Math.sin(Math.PI * Math.min(1, e)); arms = top ? 0.9 + 1.6 * ease : 0.9; kh && (ky += top ? 0 : 0); }
      else { const dir = col === 0 ? -1 : 1; kx = gx + (z.x - gx) * ease; ky = gy - (top ? H * 0.09 : H * 0.03) * ease; rot = dir * (top ? 1.0 : 1.35) * ease; arms = 0.9 + 0.9 * ease; }
    }
    person(g, kx, ky, kh, s.keeper || '#ff7a1a', { rot, arms, gloves: true, shorts: '#222', socks: s.keeper || '#ff7a1a' });
    // 구역 1~6
    if (s.zones || s.pick) {
      for (let z = 1; z <= 6; z++) {
        const r = zoneRect(z, W, H), on = s.pick === z;
        g.fillStyle = on ? '#ffd23f66' : '#ffffff10'; g.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
        g.strokeStyle = on ? '#ffd23f' : '#ffffff55'; g.lineWidth = on ? 4 : 1.5; g.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
        if (s.zones) { g.fillStyle = on ? '#1a1300' : '#ffffffdd'; g.strokeStyle = '#0008'; g.lineWidth = Math.max(2, W * 0.008); g.lineJoin = 'round'; g.font = `900 ${Math.min(r.w, r.h) * 0.42}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText(z, r.x + r.w / 2, r.y + r.h / 2); g.fillText(z, r.x + r.w / 2, r.y + r.h / 2); }
      }
    }
    // 공: 점 → 고른 곳 (멀어질수록 작게) · 막히면 튕겨 나와요
    const bx0 = SPOT.x * W, by0 = SPOT.y * H, br0 = W * 0.04;
    let bx = bx0, by = by0, br = br0, spin = 0;
    if (t >= 0 && s.kz) {
      const z = zoneCenter(s.kz, W, H), f = Math.min(1, t / 0.45), fe = f;
      if (s.goal || t < 0.45) { bx = bx0 + (z.x - bx0) * fe; by = by0 + (z.y - by0) * fe - Math.sin(Math.PI * fe) * H * 0.05; br = br0 * (1 - 0.55 * fe); spin = f * 12; }
      if (!s.goal && t >= 0.45) { const b = Math.min(1, (t - 0.45) / 0.4); bx = z.x + (z.x < W / 2 ? -1 : 1) * W * 0.12 * b; by = z.y + H * 0.25 * b * b - H * 0.05 * Math.sin(Math.PI * b); br = br0 * 0.45 * (1 + 0.6 * b); spin = 12 - b * 6; }
      if (s.goal && t >= 0.45) { const b = Math.min(1, (t - 0.45) / 0.3); by = z.y + H * 0.03 * b; br = br0 * 0.45; }
    }
    if (by > gl - 2 || !(t >= 0)) { g.fillStyle = '#0004'; g.beginPath(); g.ellipse(bx, Math.max(by, gl) + br * 0.9, br * 1.1, br * 0.3, 0, 0, 7); g.fill(); }
    ball(g, bx, by, br, spin);
    // 키커 (뒷모습 · 화면 아래 왼쪽)
    const run = t >= 0 ? Math.min(1, t / 0.12) : 0;
    person(g, W * (0.3 + 0.12 * run), H * 1.1, H * 0.4, s.kicker || '#e63946', { num: s.num || '', arms: 0.2, hair: '#2a1a0f' });
    if (s.banner) {
      g.fillStyle = '#000a'; g.fillRect(0, H * 0.58, W, H * 0.14);
      g.fillStyle = s.goal ? '#ffd23f' : '#8ecae6'; g.font = `900 ${H * 0.085}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s.banner, W / 2, H * 0.652);
    }
    g.restore();
  }
  const api = { GOAL, SPOT, zoneRect, zoneCenter, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PK = api;
})(typeof window !== 'undefined' ? window : globalThis);
