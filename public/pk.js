// 승부차기: 키커 뒤에서 골대를 보는 1인칭 화면 그리기 — 폰·진행자 화면이 같이 써요
(function (root) {
  // 골대(화면 비율): 왼쪽·오른쪽·위·아래(골라인)
  const GOAL = { x0: 0.12, x1: 0.88, y0: 0.17, y1: 0.5 };
  const SPOT = { x: 0.5, y: 0.84 };
  // 차는 장면 시간표 (t = 0~1, 전체 ANIM ms): 달려가기 → 디딤발 · 뒤로 젖히기 → 임팩트 → 공 날아감 → 결과
  const ANIM = 2300, RUN = 0.42, BACK = 0.47, HIT = 0.55, FLY = 0.75, REVEAL = 0.76;
  // 1~6 구역 (위 1·2·3, 아래 4·5·6)
  // 진짜 골대 비율: 너비 7.32m × 높이 2.44m = 3 : 1, 골키퍼 키 약 1.89m = 골대 높이의 77%
  // → 화면이 넓든 좁든 이 비율을 지켜요 (좁은 화면에서는 골대·사람이 같이 작아져요)
  const GOAL_RATIO = 3, KEEPER_U = 0.77 / 11.3;          // 키퍼 그림 키 = 11.3u
  function geo(W, H) {
    const y1 = GOAL.y1 * H, gh = Math.min((GOAL.y1 - GOAL.y0) * H, W * 0.92 / GOAL_RATIO), gw = gh * GOAL_RATIO, x0 = (W - gw) / 2;
    return { x0, x1: x0 + gw, y0: y1 - gh, y1, gw, gh, u: gh * KEEPER_U };
  }
  const zoneRect = (z, W, H) => {
    const c = (z - 1) % 3, r = z > 3 ? 1 : 0, G = geo(W, H);
    return { x: G.x0 + c * G.gw / 3, y: G.y0 + r * G.gh / 2, w: G.gw / 3, h: G.gh / 2 };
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
  // 골키퍼 (정면 · 몸통 가운데가 원점) — 팔은 어깨에서, 장갑은 팔 끝에 붙어 있어요
  // p = { x, y, rot, arms: 팔 각도 (0 = 아래로, π = 머리 위로), legs: 다리 길이 (1 = 쭉, 0.3 = 웅크림) }
  function keeper(g, p, u, col) {
    g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.lineCap = 'round';
    const legL = 3.8 * u * p.legs;
    for (const sx of [-1, 1]) {                           // 다리: 양말 + 축구화
      g.strokeStyle = '#f4f4f4'; g.lineWidth = 1.25 * u; g.beginPath(); g.moveTo(sx * 0.85 * u, 1.4 * u); g.lineTo(sx * 0.95 * u, 1.4 * u + legL); g.stroke();
      g.strokeStyle = col; g.lineWidth = 1.3 * u; g.beginPath(); g.moveTo(sx * 0.95 * u, 1.4 * u + legL * 0.45); g.lineTo(sx * 0.95 * u, 1.4 * u + legL * 0.85); g.stroke();
      g.fillStyle = '#111'; g.beginPath(); g.ellipse(sx * 0.95 * u, 1.6 * u + legL, 0.8 * u, 0.5 * u, 0, 0, 7); g.fill();
    }
    g.fillStyle = '#1d1d2b'; g.beginPath(); g.roundRect(-1.7 * u, 0.2 * u, 3.4 * u, 1.9 * u, 0.5 * u); g.fill();     // 바지
    g.fillStyle = col; g.beginPath(); g.roundRect(-1.8 * u, -2.9 * u, 3.6 * u, 3.6 * u, 0.9 * u); g.fill();         // 상의
    g.fillStyle = '#ffffff55'; g.fillRect(-1.8 * u, -1.4 * u, 3.6 * u, 0.45 * u);
    for (const sx of [-1, 1]) {                           // 팔 + 장갑
      const a = p.arms, sxp = sx * 1.45 * u, syp = -2.3 * u, L = 3.3 * u;
      const hx = sxp + sx * Math.sin(a) * L, hy = syp + Math.cos(a) * L;
      g.strokeStyle = col; g.lineWidth = 1.1 * u; g.beginPath(); g.moveTo(sxp, syp); g.lineTo(hx, hy); g.stroke();
      // 골키퍼 장갑: 손목 밴드 + 큰 손바닥 + 손가락 4개 + 엄지 (팔 방향으로)
      g.save(); g.translate(hx, hy); g.rotate(Math.atan2(Math.cos(a), sx * Math.sin(a)) - Math.PI / 2); g.scale(0.95, 0.95);   // 장갑 크기 (손 크기에 맞게)
      g.fillStyle = '#111'; g.beginPath(); g.roundRect(-0.62 * u, -0.25 * u, 1.24 * u, 0.5 * u, 0.15 * u); g.fill();             // 손목 밴드
      g.fillStyle = '#f5f5f5'; g.strokeStyle = '#1b1b1b'; g.lineWidth = 0.14 * u;
      g.beginPath(); g.roundRect(-0.72 * u, 0.15 * u, 1.44 * u, 1.15 * u, 0.32 * u); g.fill(); g.stroke();                      // 손바닥
      for (let f = 0; f < 4; f++) { g.beginPath(); g.roundRect((-0.68 + f * 0.36) * u, 1.05 * u, 0.32 * u, 0.62 * u, 0.15 * u); g.fill(); g.stroke(); }   // 손가락
      g.beginPath(); g.roundRect(sx * 0.62 * u - 0.17 * u, 0.35 * u, 0.34 * u, 0.62 * u, 0.15 * u); g.fill(); g.stroke();       // 엄지
      g.fillStyle = '#22c55e'; g.fillRect(-0.72 * u, 0.42 * u, 1.44 * u, 0.24 * u);                                             // 초록 줄무늬
      g.restore();
    }
    g.fillStyle = '#f1c7a1'; g.beginPath(); g.arc(0, -4.0 * u, 1.15 * u, 0, 7); g.fill();          // 머리 (얼굴이 보여요)
    g.fillStyle = '#3b2a1a'; g.beginPath(); g.arc(0, -4.25 * u, 1.15 * u, Math.PI * 1.05, Math.PI * 1.95); g.fill();
    g.fillStyle = '#222'; g.beginPath(); g.arc(-0.42 * u, -3.95 * u, 0.15 * u, 0, 7); g.arc(0.42 * u, -3.95 * u, 0.15 * u, 0, 7); g.fill();
    g.restore();
  }
  // 다리 하나 그리기: 엉덩이(hx, hy) → 발(fx, fy), 무릎은 bend 쪽으로 굽어요 · sole = 축구화 밑창이 보이는지 (0~1)
  function leg(g, u, hx, hy, fx, fy, bend, sole, sock) {
    const L1 = 2.3 * u, L2 = 2.3 * u; let dx = fx - hx, dy = fy - hy, d = Math.hypot(dx, dy) || 1;
    if (d > L1 + L2 - 0.01) { const k = (L1 + L2 - 0.01) / d; fx = hx + dx * k; fy = hy + dy * k; dx *= k; dy *= k; d = L1 + L2 - 0.01; }
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    const kx = hx + dx * a / d - dy / d * hh * bend, ky = hy + dy * a / d + dx / d * hh * bend;
    g.lineCap = 'round';
    g.strokeStyle = '#f1c7a1'; g.lineWidth = 1.25 * u; g.beginPath(); g.moveTo(hx, hy); g.lineTo(kx, ky); g.stroke();   // 허벅지
    g.strokeStyle = sock; g.lineWidth = 1.15 * u; g.beginPath(); g.moveTo(kx, ky); g.lineTo(fx, fy); g.stroke();         // 정강이 (양말)
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.35 * u; const mx = kx + (fx - kx) * 0.3, my = ky + (fy - ky) * 0.3;
    g.beginPath(); g.moveTo(mx - 0.55 * u, my); g.lineTo(mx + 0.55 * u, my); g.stroke();                                // 양말 줄
    const ang = Math.atan2(fy - ky, fx - kx);
    g.save(); g.translate(fx, fy); g.rotate(ang - Math.PI / 2);
    g.fillStyle = '#151515'; g.beginPath(); g.ellipse(0, 0.25 * u, 0.75 * u, (0.55 + 0.45 * sole) * u, 0, 0, 7); g.fill();     // 축구화
    if (sole > 0.3) { g.fillStyle = '#9a9a9a'; for (const [sx, sy] of [[-0.3, 0], [0.3, 0], [-0.3, 0.6], [0.3, 0.6]]) { g.beginPath(); g.arc(sx * u, sy * u, 0.13 * u, 0, 7); g.fill(); } }   // 밑창 징
    g.restore();
    return { kx, ky };
  }
  // 달리는 다리 (뒤에서 본 모습): 한 발은 땅을 밀고, 다른 발은 뒤꿈치가 엉덩이 쪽으로 올라갔다가 앞으로 뻗어요
  function runLeg(g, u, hx, hy, phi, side, amp, sock, front) {
    const L1 = 2.3 * u, L2 = 2.3 * u, sn = Math.sin(phi), cs = Math.cos(phi);
    let kx, ky, fx, fy, sole;
    if (sn > 0) {                                           // 공중 (스윙): 뒤꿈치 들기 → 앞으로 뻗기
      const a = sn * amp, f = (1 - cs) / 2 * amp;
      kx = hx + side * 0.15 * u; ky = hy + L1 * (1 - 0.42 * f);
      fx = kx + side * 0.08 * u; fy = ky + L2 * (1 - 1.65 * a) - 0.55 * u * f; sole = a;
    } else {                                                // 땅 (지지): 앞에 디딘 발이 몸 아래를 지나 뒤로 밀어요
      const w = (1 - cs) / 2, fyg = -1.6 * u * amp * w * w;
      fx = hx - side * 0.12 * u * amp; fy = fyg;
      kx = (hx + fx) / 2 + side * 0.18 * u; ky = (hy + fy) / 2; sole = 0;
    }
    if (front !== (sole > 0.55)) return;                    // 뒤꿈치가 높이 올라간 발은 바지 위(카메라 쪽)에 그려요
    g.lineCap = 'round';
    g.strokeStyle = '#f1c7a1'; g.lineWidth = 1.25 * u; g.beginPath(); g.moveTo(hx, hy); g.lineTo(kx, ky); g.stroke();
    g.strokeStyle = sock; g.lineWidth = 1.15 * u; g.beginPath(); g.moveTo(kx, ky); g.lineTo(fx, fy); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.35 * u; const mx = kx + (fx - kx) * 0.3, my = ky + (fy - ky) * 0.3;
    g.beginPath(); g.moveTo(mx - 0.55 * u, my); g.lineTo(mx + 0.55 * u, my); g.stroke();
    const ang = Math.atan2(fy - ky, fx - kx);
    g.save(); g.translate(fx, fy); g.rotate(ang - Math.PI / 2);
    g.fillStyle = '#151515'; g.beginPath(); g.ellipse(0, 0.25 * u, 0.72 * u, (0.5 + 0.4 * sole) * u, 0, 0, 7); g.fill();
    if (sole > 0.35) { g.fillStyle = '#9a9a9a'; for (const [sx, sy] of [[-0.28, -0.05], [0.28, -0.05], [-0.28, 0.55], [0.28, 0.55]]) { g.beginPath(); g.arc(sx * u, sy * u, 0.12 * u, 0, 7); g.fill(); } }
    g.restore();
  }
  // 키커 (뒷모습 · (x, y) = 몸 아래 기준점) — p = { stride: 달리기 위상, run: 0~1 (달리는 세기), back, hit, follow: 차는 동작 0~1, bx, by: 공 위치(내 기준) , lean }
  function kickerBack(g, x, y, h, shirt, num, p) {
    const u = h / 10; g.save(); g.translate(x, y);
    const bob = -Math.abs(Math.cos(p.stride)) * 0.4 * u * p.run;
    g.translate(0, bob); g.rotate(p.lean || 0);
    const hipY = -4.6 * u, sock = shirt;
    // 발 위치 계산
    let L, R, Rsole = 0, Lsole = 0, Rbehind = false;
    const sw = Math.sin(p.stride) * p.run;                  // 달리기: 한 발이 뒤로 들리면 다른 발은 앞으로
    L = { x: -0.95 * u, y: Math.min(0, sw) * 2.4 * u - Math.max(0, sw) * 0.5 * u }; Lsole = Math.max(0, -sw);
    R = { x: 0.95 * u, y: -Math.max(0, sw) * 2.4 * u + Math.min(0, sw) * 0.5 * u }; Rsole = Math.max(0, sw);
    const K = p.kick, kickPose = !!K;
    // 차는 다리: 엉덩이 → 무릎 → 발을 키프레임대로 (무릎 위치까지 정해서 진짜처럼 굽혀요)
    const kLeg = () => {
      const hx = 0.85 * u, hy = hipY, kx = K.rk[0] * u, ky = K.rk[1] * u, fx = K.rf[0] * u, fy = K.rf[1] * u;
      g.lineCap = 'round';
      g.strokeStyle = '#f1c7a1'; g.lineWidth = 1.3 * u; g.beginPath(); g.moveTo(hx, hy); g.lineTo(kx, ky); g.stroke();
      g.strokeStyle = sock; g.lineWidth = 1.15 * u; g.beginPath(); g.moveTo(kx, ky); g.lineTo(fx, fy); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 0.35 * u; const mx = kx + (fx - kx) * 0.3, my = ky + (fy - ky) * 0.3;
      g.beginPath(); g.moveTo(mx - 0.55 * u, my); g.lineTo(mx + 0.55 * u, my); g.stroke();
      const ang = Math.atan2(fy - ky, fx - kx);
      g.save(); g.translate(fx, fy); g.rotate(ang - Math.PI / 2);
      g.fillStyle = '#151515'; g.beginPath(); g.ellipse(0, 0.25 * u, 0.75 * u, (0.5 + 0.45 * K.sole) * u, 0, 0, 7); g.fill();
      if (K.sole > 0.35) { g.fillStyle = '#9a9a9a'; for (const [sx, sy] of [[-0.28, -0.05], [0.28, -0.05], [-0.28, 0.55], [0.28, 0.55]]) { g.beginPath(); g.arc(sx * u, sy * u, 0.12 * u, 0, 7); g.fill(); } }
      g.restore();
    };
    if (kickPose) {
      if (K.behind) kLeg();                                 // 앞으로 차올린 다리는 몸 너머(멀리)에 있어요
      leg(g, u, -0.85 * u, hipY, K.lf[0] * u, K.lf[1] * u, -1, 0, sock);   // 디딤발
      if (!K.behind && K.sole <= 0.5) kLeg();
    } else { runLeg(g, u, -0.7 * u, hipY, p.stride + Math.PI, -1, p.run, sock, false); runLeg(g, u, 0.7 * u, hipY, p.stride, 1, p.run, sock, false); }
    g.fillStyle = '#1d1d2b'; g.beginPath(); g.roundRect(-1.75 * u, -5.2 * u, 3.5 * u, 1.75 * u, 0.45 * u); g.fill();   // 바지
    if (!kickPose) { runLeg(g, u, -0.7 * u, hipY, p.stride + Math.PI, -1, p.run, sock, true); runLeg(g, u, 0.7 * u, hipY, p.stride, 1, p.run, sock, true); }
    else if (!K.behind && K.sole > 0.5) kLeg();             // 뒤로 젖힌 발(밑창이 보임)은 바지 위에
    // 달릴 때 팔: 팔꿈치를 굽혀서 다리와 반대로 흔들어요. 앞으로 간 손은 몸 앞(안 보여요), 뒤로 온 팔은 팔꿈치가 들려 보여요
    const runArm = (sx, front) => {
      const v = (sx > 0 ? 1 : -1) * Math.sin(p.stride) * p.run, sxp = sx * 1.6 * u, syp = -7.7 * u;
      if ((v < 0) !== front) return;
      const ex = sxp + sx * (0.45 + 0.35 * Math.max(0, v)) * u, ey = syp + (1.7 - 0.7 * Math.max(0, v) + 0.2 * Math.max(0, -v)) * u;
      const hx = v >= 0 ? ex + sx * 0.15 * u : ex - sx * (0.4 + 0.6 * -v) * u, hy = v >= 0 ? ey + 1.35 * u : ey + (0.6 - 0.9 * -v) * u;
      g.lineCap = 'round'; g.strokeStyle = shirt; g.lineWidth = 1.1 * u; g.beginPath(); g.moveTo(sxp, syp); g.lineTo(sxp + (ex - sxp) * 0.6, syp + (ey - syp) * 0.6); g.stroke();
      g.strokeStyle = '#f1c7a1'; g.lineWidth = 0.85 * u; g.beginPath(); g.moveTo(sxp + (ex - sxp) * 0.6, syp + (ey - syp) * 0.6); g.lineTo(ex, ey); g.lineTo(hx, hy); g.stroke();
      g.fillStyle = '#f1c7a1'; g.beginPath(); g.arc(hx, hy, 0.5 * u, 0, 7); g.fill();
    };
    if (!kickPose) { runArm(-1, true); runArm(1, true); }
    g.fillStyle = shirt; g.beginPath(); g.roundRect(-1.9 * u, -8.3 * u, 3.8 * u, 3.4 * u, 0.9 * u); g.fill();           // 유니폼
    g.fillStyle = '#00000022'; g.fillRect(-1.9 * u, -5.4 * u, 3.8 * u, 0.5 * u);
    // 팔: 달릴 땐 다리와 반대로 흔들고, 찰 땐 왼팔을 옆으로 쫙 펴서 균형
    const kicking = kickPose, kb = kickPose ? K.arm : 0;
    if (!kicking) { runArm(-1, false); runArm(1, false); }
    else for (const sx of [-1, 1]) {
      let a = 0.25, bendA = 0.5;
      if (kicking) { a = sx < 0 ? 0.25 + kb * 1.2 : 0.25 - kb * 0.15; bendA = sx < 0 ? 0.35 + kb * 0.15 : 0.7; }
      const sxp = sx * 1.65 * u, syp = -7.7 * u, L1 = 1.7 * u, L2 = 1.6 * u;
      const ex = sxp + sx * Math.sin(a) * L1, ey = syp + Math.cos(a) * L1;
      const a2 = a + (sx < 0 ? -bendA : bendA) * -sx * 1, hx2 = ex + sx * Math.sin(a + bendA) * L2, hy2 = ey + Math.cos(a + bendA) * L2;
      g.lineCap = 'round';
      g.strokeStyle = shirt; g.lineWidth = 1.1 * u; g.beginPath(); g.moveTo(sxp, syp); g.lineTo(sxp + (ex - sxp) * 0.55, syp + (ey - syp) * 0.55); g.stroke();   // 소매
      g.strokeStyle = '#f1c7a1'; g.lineWidth = 0.85 * u; g.beginPath(); g.moveTo(sxp + (ex - sxp) * 0.55, syp + (ey - syp) * 0.55); g.lineTo(ex, ey); g.lineTo(hx2, hy2); g.stroke();
      g.fillStyle = '#f1c7a1'; g.beginPath(); g.arc(hx2, hy2, 0.55 * u, 0, 7); g.fill();     // 손
    }
    g.fillStyle = '#e9b98f'; g.fillRect(-0.45 * u, -8.9 * u, 0.9 * u, 0.8 * u);                 // 목
    g.fillStyle = '#2a1a0f'; g.beginPath(); g.arc(0, -9.5 * u, 1.15 * u, 0, 7); g.fill();          // 뒤통수
    g.fillStyle = '#f1c7a1'; g.beginPath(); g.ellipse(-1.12 * u, -9.4 * u, 0.22 * u, 0.38 * u, 0, 0, 7); g.ellipse(1.12 * u, -9.4 * u, 0.22 * u, 0.38 * u, 0, 0, 7); g.fill();   // 귀
    if (num) { g.fillStyle = '#fff'; g.font = `900 ${u * 1.9}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, 0, -6.6 * u); }
    g.restore();
  }
  // 축구공: 흰 공 + 가운데 검은 오각형 + 둘레 오각형 조각 + 이음선
  function ball(g, x, y, r, spin) {
    g.save(); g.translate(x, y);
    const sh = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    sh.addColorStop(0, '#ffffff'); sh.addColorStop(0.7, '#f1f1f1'); sh.addColorStop(1, '#bdbdbd');
    g.fillStyle = sh; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip(); g.rotate(spin || 0);
    const pent = (cx, cy, R, a0) => { g.beginPath(); for (let k = 0; k < 5; k++) { const a = a0 + k * 1.2566 - Math.PI / 2; g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * R, cy + Math.sin(a) * R); } g.closePath(); g.fill(); };
    const R0 = r * 0.34;
    g.fillStyle = '#1b1b1b'; pent(0, 0, R0, 0);
    g.strokeStyle = '#555'; g.lineWidth = Math.max(1, r * 0.06);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.2566 - Math.PI / 2, vx = Math.cos(a) * R0, vy = Math.sin(a) * R0;
      const ex = Math.cos(a) * r * 0.72, ey = Math.sin(a) * r * 0.72;
      g.beginPath(); g.moveTo(vx, vy); g.lineTo(ex, ey); g.stroke();              // 이음선
      const b = a + 0.6283, bx = Math.cos(b) * r * 1.02, by = Math.sin(b) * r * 1.02;
      g.fillStyle = '#1b1b1b'; pent(bx, by, R0 * 0.95, b + Math.PI / 2);          // 둘레 오각형 (반쯤 보여요)
      g.beginPath(); g.moveTo(ex, ey); g.lineTo(Math.cos(b) * r * 0.78, Math.sin(b) * r * 0.78); g.moveTo(ex, ey); g.lineTo(Math.cos(a - 0.6283) * r * 0.78, Math.sin(a - 0.6283) * r * 0.78); g.stroke();
    }
    g.restore();
    g.strokeStyle = '#00000055'; g.lineWidth = Math.max(1, r * 0.07); g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
    g.restore();
  }
  // 골키퍼가 막을 곳으로 몸을 날린 마지막 자세 — 몸이 고른 구역 안에만 있어서, 다른 구역은 비어 있어요
  function keeperPose(gz, W, H, u) {
    const G = geo(W, H), z = zoneCenter(gz, W, H), col = (gz - 1) % 3, top = gz <= 3, gl = G.y1, mid = G.y0 + G.gh / 2, sc = G.gh * 0.03;
    if (col === 1 && top) return { x: z.x, y: mid - 2.9 * u - sc, rot: 0, arms: Math.PI - 0.28, legs: 0.32 };   // 2번: 위로 점프 (발은 윗줄 안에 → 5번은 비어요)
    if (col === 1) return { x: z.x + 0.55 * u, y: gl - 2.0 * u, rot: -Math.PI / 2, arms: Math.PI - 0.12, legs: 1 };    // 5번: 바닥에 누워서 막기 (2번은 비어요)
    const dir = col === 0 ? -1 : 1, rot = dir * (top ? Math.PI / 2 - 0.22 : Math.PI / 2 + 0.1);
    return { x: z.x + dir * 0.55 * u, y: top ? z.y : gl - 2.1 * u, rot, arms: Math.PI - 0.15, legs: 1 };                 // 옆으로 다이빙 (위 = 높이, 아래 = 낮게)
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
    const G = geo(W, H), gl = G.y1;
    g.strokeStyle = '#ffffffcc'; g.lineWidth = Math.max(2, W * 0.004);
    g.beginPath(); g.moveTo(0, gl); g.lineTo(W, gl); g.stroke();
    const ga = G.gw * 0.62; g.beginPath(); g.moveTo(W / 2 - ga, gl); g.lineTo(W / 2 - ga * 1.25, H * 0.66); g.lineTo(W / 2 + ga * 1.25, H * 0.66); g.lineTo(W / 2 + ga, gl); g.stroke();   // 골 에어리어
    // 골대: 뒷그물 → 그물 줄 → 골대 기둥
    const x0 = G.x0, x1 = G.x1, y0 = G.y0, y1 = gl, dx = G.gw * 0.055, dy = G.gh * 0.1;
    g.fillStyle = '#ffffff1c'; g.fillRect(x0 + dx, y0 + dy, x1 - x0 - 2 * dx, y1 - y0 - dy);
    g.strokeStyle = '#ffffff40'; g.lineWidth = 1;
    const bulge = s.goal && s.t > FLY ? Math.sin(Math.min(1, (s.t - FLY) / 0.15) * Math.PI) * G.gw * 0.016 : 0;
    for (let i = 0; i <= 24; i++) { const xx = x0 + dx + (x1 - x0 - 2 * dx) * i / 24; g.beginPath(); g.moveTo(xx, y0 + dy - bulge); g.lineTo(xx, y1); g.stroke(); }
    for (let i = 0; i <= 10; i++) { const yy = y0 + dy + (y1 - y0 - dy) * i / 10; g.beginPath(); g.moveTo(x0 + dx, yy); g.lineTo(x1 - dx, yy); g.stroke(); }
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + dx, y0 + dy); g.moveTo(x1, y0); g.lineTo(x1 - dx, y0 + dy); g.moveTo(x0, y1); g.lineTo(x0 + dx, y1 - 1); g.moveTo(x1, y1); g.lineTo(x1 - dx, y1 - 1); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(4, G.gw * 0.014); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.lineTo(x1, y0); g.lineTo(x1, y1); g.stroke();
    // 골키퍼: 가운데에 서 있다가 → 고른 곳으로 몸을 날려요
    const u = G.u, t = s.t == null ? -1 : s.t;
    const stand = { x: W * 0.5, y: gl - 5.45 * u, rot: 0, arms: 0.75, legs: 1 };
    let kp = stand;
    if (t >= 0 && s.gz) {
      // 방향은 맞혔지만 골: 공이 워낙 빨라서 키퍼가 늦게 몸을 날려요 (공이 먼저 그물에 꽂힌 뒤에 도착)
      const late = s.res === 'goal' && s.kz === s.gz, st0 = late ? HIT + 0.09 : HIT - 0.04;
      const f = keeperPose(s.gz, W, H, u), e = Math.min(1, Math.max(0, (t - st0) / (FLY - HIT + 0.06)));
      const ee = (1 - Math.pow(1 - e, 3)) * (late && (s.gz - 1) % 3 !== 1 ? (s.gz <= 3 ? 0.88 : 0.8) : 1);   // 늦게 뛰어서 공 있는 곳까지는 못 가요
      const lift = (s.gz - 1) % 3 !== 1 ? Math.sin(Math.PI * e) * G.gh * (s.gz <= 3 ? 0.09 : 0.045) : 0;    // 옆 다이빙은 살짝 포물선
      kp = { x: stand.x + (f.x - stand.x) * ee, y: stand.y + (f.y - stand.y) * ee - lift, rot: f.rot * ee, arms: stand.arms + (f.arms - stand.arms) * ee, legs: 1 + (f.legs - 1) * ee };
    }
    keeper(g, kp, u, s.keeper || '#ff7a1a');
    // 구역 1~6
    if (s.zones || s.pick) {
      for (let z = 1; z <= 6; z++) {
        const r = zoneRect(z, W, H), on = s.pick === z;
        g.fillStyle = on ? '#ffd23f88' : s.odds ? '#0a0a1a66' : '#ffffff10'; g.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);   // 확률이 있으면 글씨가 잘 보이게 어둡게
        g.strokeStyle = on ? '#ffd23f' : '#ffffff55'; g.lineWidth = on ? 4 : 1.5; g.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
        if (s.zones && s.odds) {                         // 내 확률: 키커 = 골 확률 (키퍼가 다른 곳 / 같은 곳), 키퍼 = 선방 확률 (+빗나감)
          const O = s.odds.tbl[kindOf(z)], cx = r.x + r.w / 2, fs = Math.min(r.w * 0.26, r.h * 0.4);
          const big = s.odds.role === 'kick' ? `${pc(O.miss[0])}` : `${pc(O.hit[1])}`;
          const small = s.odds.role === 'kick' ? `막히면 ${pc(O.hit[0])}` : (O.hit[2] ? `빗나감 +${pc(O.hit[2])}` : '무조건 막아요');
          g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = '#000a'; g.lineWidth = Math.max(2, fs * 0.16);
          g.font = `900 ${fs * 0.62}px sans-serif`; g.fillStyle = on ? '#1a1300' : '#ffffffaa'; g.fillText(z, r.x + fs * 0.5, r.y + fs * 0.5);
          g.font = `900 ${fs}px sans-serif`; g.fillStyle = on ? '#1a1300' : s.odds.role === 'kick' ? '#ffd23f' : '#8fe3ff';
          g.strokeText(big, cx, r.y + r.h * 0.45); g.fillText(big, cx, r.y + r.h * 0.45);
          g.font = `800 ${fs * 0.48}px sans-serif`; g.fillStyle = on ? '#1a1300' : '#ffffffdd';
          g.strokeText(small, cx, r.y + r.h * 0.8); g.fillText(small, cx, r.y + r.h * 0.8);
        } else if (s.zones) { g.fillStyle = on ? '#1a1300' : '#ffffffdd'; g.strokeStyle = '#0008'; g.lineWidth = Math.max(2, W * 0.008); g.lineJoin = 'round'; g.font = `900 ${Math.min(r.w, r.h) * 0.42}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText(z, r.x + r.w / 2, r.y + r.h / 2); g.fillText(z, r.x + r.w / 2, r.y + r.h / 2); }
      }
    }
    // 공: 점 → 고른 구역 한가운데 (멀어질수록 작게) · 막히면 골키퍼 몸에 맞고 튕겨 나와요
    const bx0 = W / 2, by0 = SPOT.y * H,   /* 공은 골대 한가운데 앞 */ br0 = G.gh * 0.15, T1 = FLY;
    let bx = bx0, by = by0, br = br0, spin = 0;
    const res = s.res || (s.goal ? 'goal' : 'save');
    if (t >= HIT && s.kz && res === 'miss') {             // 빗나감: 위 줄은 크로스바 위로, 옆은 골대 밖으로
      const zr = zoneRect(s.kz, W, H), col = (s.kz - 1) % 3, top = s.kz <= 3, gx0 = G.x0, gx1 = G.x1, gy0 = G.y0;
      const tx = col === 0 ? (top ? zr.x + zr.w * 0.2 : gx0 - G.gw * 0.065) : col === 2 ? (top ? zr.x + zr.w * 0.8 : gx1 + G.gw * 0.065) : zr.x + zr.w * 0.5;
      const ty = top ? gy0 - G.gh * 0.14 : zr.y + zr.h * 0.5;
      const f = Math.min(1, (t - HIT) / (FLY - HIT));
      bx = bx0 + (tx - bx0) * f; by = by0 + (ty - by0) * f - Math.sin(Math.PI * f) * G.gh * 0.12; br = br0 * (1 - 0.6 * f); spin = f * 9;
      if (t >= T1) { const b = Math.min(1, (t - T1) / 0.2); bx = tx + (col === 0 ? -1 : col === 2 ? 1 : 0) * G.gw * 0.08 * b; by = ty - (top ? G.gh * 0.3 : G.gh * 0.06) * b; br = br0 * 0.4 * (1 - 0.4 * b); spin = 9 + b * 3; }
    } else if (t >= HIT && s.kz) {
      let z = zoneCenter(s.kz, W, H);
      if (res === 'goal' && s.kz === s.gz) {                // 키퍼가 맞혔는데 골: 손끝을 스치고 구석으로 쏙
        const zr = zoneRect(s.kz, W, H), col = (s.kz - 1) % 3;
        z = { x: col === 0 ? zr.x + zr.w * 0.16 : col === 2 ? zr.x + zr.w * 0.84 : zr.x + zr.w * 0.92, y: s.kz <= 3 ? zr.y + zr.h * 0.14 : zr.y + zr.h * 0.84 };
      }
      const fast = res === 'goal' && s.kz === s.gz, fl = fast ? (FLY - HIT) * 0.55 : FLY - HIT, Tin = HIT + fl;   // 맞혔는데 골 = 아주 빠른 슛
      const f = Math.min(1, (t - HIT) / fl), fe = f;
      bx = bx0 + (z.x - bx0) * fe; by = by0 + (z.y - by0) * fe - Math.sin(Math.PI * fe) * G.gh * 0.12; br = br0 * (1 - 0.6 * fe); spin = f * 9;
      if (!s.goal && t >= T1) { const b = Math.min(1, (t - T1) / 0.2), side = (s.kz - 1) % 3 - 1 || (z.x < W / 2 ? -1 : 1);
        bx = z.x + side * G.gw * 0.13 * b; by = z.y + (gl + G.gh * 0.36 - z.y) * b * b - G.gh * 0.18 * Math.sin(Math.PI * b); br = br0 * 0.4 * (1 + 0.7 * b); spin = 9 - b * 5; }
      if (s.goal && fast && t >= Tin) {                     // 그물 구석에 꽂혔다가 바닥으로 툭 떨어져서 옆 그물 쪽으로 굴러가요
        const b = Math.min(1, (t - Tin) / 0.22), side = (s.kz - 1) % 3 === 0 ? -1 : 1;
        by = z.y + (gl - br0 * 0.45 - z.y) * b * b; bx = z.x + side * G.gw * 0.016 * b; br = br0 * 0.4; spin = 9 + b * 4;
      } else if (s.goal && t >= T1) { const b = Math.min(1, (t - T1) / 0.15); by = z.y + Math.min(gl - br0 * 0.4 - z.y, G.gh * 0.15 * b * b); br = br0 * 0.4; spin = 9 + b; }   // 그물에 걸려 떨어져요
    }
    if (by > gl - 2 || !(t >= HIT)) { g.fillStyle = '#0004'; g.beginPath(); g.ellipse(bx, Math.max(by, gl) + br * 0.9, br * 1.1, br * 0.3, 0, 0, 7); g.fill(); }
    ball(g, bx, by, br, spin);
    // 키커: 왼쪽 뒤에서 공을 향해 달려와서 → 디딤발 → 뒤로 젖혔다가 → 휘둘러 차고 → 다리가 앞으로 쭉
    const hEnd = G.gh * 1.09, uE = hEnd / 10, end = { x: bx0 - 2.35 * uE, y: by0 + 1.3 * uE };   // 마지막엔 공 왼쪽에 서요 (디딤발이 공 옆)
    const start = { x: W / 2 - G.gw * 0.5, y: H * 1.2, h: G.gh * 1.42 };
    const tt = t < 0 ? 0 : t, rp = Math.min(1, tt / BACK), re = rp < 1 ? 1 - Math.pow(1 - rp, 1.25) : 1;   // 끝에서 살짝 느려져요
    const kx = start.x + (end.x - start.x) * re, ky = start.y + (end.y - start.y) * re, kh = start.h + (hEnd - start.h) * re;
    const pose = { stride: t < 0 ? 0 : re * Math.PI * 5.5, run: t < 0 ? 0 : Math.max(0, 1 - Math.max(0, tt - RUN) / (BACK - RUN)), lean: 0, kick: null };
    // 차는 동작 키프레임 (단위 u, 키커 기준): 무릎 rk · 차는 발 rf · 디딤발 lf · 밑창 보임 · 몸 기울기 · 왼팔 벌림
    const KF = [
      [RUN,        { rk: [0.85, -2.3], rf: [0.8, 0],     lf: [-0.8, 0],     sole: 0,   lean: 0,     arm: 0 }],      // 마지막 걸음
      [HIT - 0.05, { rk: [1.0, -1.85], rf: [1.5, -3.9],  lf: [-0.05, -0.35], sole: 1,   lean: -0.1,  arm: 0.85 }],   // 디딤발 콱 + 무릎 굽혀 뒤로 크게 젖히기
      [HIT,        { rk: [1.25, -2.5], rf: [1.35, -0.85], lf: [-0.05, -0.35], sole: 0, lean: -0.15, arm: 1 }],      // 채찍처럼 휘둘러 공 뒤를 팡!
      [HIT + 0.08, { rk: [1.85, -3.3], rf: [2.6, -5.3], lf: [-0.05, -0.4], sole: 0,   lean: -0.09, arm: 0.9, behind: 1, hop: 0.35 }],   // 다리가 앞으로 쭉 올라가요
      [HIT + 0.26, { rk: [1.1, -2.9], rf: [1.05, -1.1], lf: [-0.75, 0.15], sole: 0,   lean: -0.02, arm: 0.25 }],   // 앞에 내려놓기
    ];
    if (t >= 0 && tt >= RUN) {
      let i = 0; while (i < KF.length - 2 && tt >= KF[i + 1][0]) i++;
      const [t0, a] = KF[i], [t1, b] = KF[i + 1];
      let q = Math.max(0, Math.min(1, (tt - t0) / (t1 - t0)));
      q = i === 0 ? 1 - (1 - q) * (1 - q) : i === 1 ? q * q * q : q * q * (3 - 2 * q);   // 젖히기는 바로 시작, 내려찍을 땐 점점 빨라지게
      const L = (x, y) => x + (y - x) * q, P = (x, y) => [L(x[0], y[0]), L(x[1], y[1])];
      pose.kick = { rk: P(a.rk, b.rk), rf: P(a.rf, b.rf), lf: P(a.lf, b.lf), sole: L(a.sole, b.sole), arm: L(a.arm, b.arm),
        behind: L(a.behind || 0, b.behind || 0) > 0.45 };
      pose.lean = L(a.lean, b.lean); pose.hop = L(a.hop || 0, b.hop || 0);
    } else pose.lean = 0.05 * pose.run;
    if (tt >= HIT && tt < HIT + 0.05) {                     // 임팩트 순간 "팡!"
      const q = (tt - HIT) / 0.05; g.strokeStyle = `rgba(255,255,255,${1 - q})`; g.lineWidth = Math.max(2, W * 0.006);
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, r1 = br0 * (1.1 + q), r2 = br0 * (1.6 + q * 1.4); g.beginPath(); g.moveTo(bx0 + Math.cos(a) * r1, by0 + Math.sin(a) * r1); g.lineTo(bx0 + Math.cos(a) * r2, by0 + Math.sin(a) * r2); g.stroke(); }
    }
    kickerBack(g, kx, ky - (pose.hop || 0) * kh / 10, kh, s.kicker || '#e63946', s.num || '', pose);
    if (s.banner) {
      g.fillStyle = '#000a'; g.fillRect(0, H * 0.58, W, H * 0.14);
      g.fillStyle = s.goal ? '#ffd23f' : '#8ecae6'; g.font = `900 ${H * 0.085}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s.banner, W / 2, H * 0.652);
    }
    g.restore();
  }
  const kindOf = z => z === 1 || z === 3 ? 'corner' : z === 5 ? 'low' : 'side';
  const pc = v => (Math.round(v * 1000) / 10).toString().replace(/\.0$/, '') + '%';
  const api = { GOAL, SPOT, geo, ANIM, REVEAL, zoneRect, zoneCenter, draw, kindOf, pc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PK = api;
})(typeof window !== 'undefined' ? window : globalThis);
