// 카트 레이스: 트랙(위에서 본 서킷) · 자동차 움직임 · 그리기 — 폰·진행자 화면·서버가 같이 써요
(function (root) {
  const W = 15;                 // 트랙 폭 (m)
  const LAPS = 2;               // 몇 바퀴
  const SCALE = 0.72;           // 서킷 크기 (한 바퀴 40초쯤)
  // 서킷 모양 (m 단위 꼭짓점 · 부드러운 곡선으로 이어요). 시작선은 첫 점과 둘째 점 사이
  const LAYOUTS = [
    { name: '그랑프리 서킷', pts: [[70, 250], [190, 252], [300, 248], [360, 232], [392, 192], [394, 140], [374, 92], [338, 62], [296, 58], [270, 84],
      [262, 124], [236, 150], [200, 150], [176, 124], [168, 88], [142, 56], [100, 46], [62, 62], [44, 100], [58, 136], [88, 158], [92, 186], [62, 206], [46, 232]] },
    { name: '헤어핀 밸리', pts: [[80, 240], [220, 244], [330, 236], [380, 206], [384, 166], [350, 146], [300, 150], [262, 168], [228, 160], [218, 128],
      [244, 100], [300, 92], [350, 76], [366, 46], [330, 24], [240, 26], [150, 34], [96, 58], [86, 96], [124, 122], [132, 156], [96, 176], [58, 196], [52, 226]] },
    { name: '씨사이드 링', pts: [[90, 246], [210, 250], [320, 244], [376, 220], [396, 176], [370, 140], [320, 132], [290, 108], [306, 72], [350, 52],
      [344, 22], [290, 16], [230, 30], [196, 66], [190, 110], [160, 140], [118, 132], [100, 96], [70, 70], [40, 92], [36, 146], [58, 186], [50, 222]] },
  ];
  const cache = {};
  // 닫힌 Catmull-Rom 곡선 → 2m 간격 점들
  function build(k) {
    k = ((k % LAYOUTS.length) + LAYOUTS.length) % LAYOUTS.length;
    if (cache[k]) return cache[k];
    const P = LAYOUTS[k].pts.map(([x, y]) => [x * SCALE, y * SCALE]), n = P.length, raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
      const seg = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), m = Math.max(4, Math.ceil(seg / 1));
      for (let j = 0; j < m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t;
        raw.push([0, 1].map(c => 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    // 같은 간격(2m)으로 다시 뽑기
    let tot = 0; const rc = [0];
    for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1], b = raw[i % raw.length]; tot += Math.hypot(b[0] - a[0], b[1] - a[1]); rc.push(tot); }
    const N = Math.round(tot / 2), pts = []; let j = 0;
    for (let i = 0; i < N; i++) {
      const s = i * tot / N; while (rc[j + 1] < s) j++;
      const a = raw[j], b = raw[(j + 1) % raw.length], f = (s - rc[j]) / Math.max(1e-6, rc[j + 1] - rc[j]);
      pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    }
    const step = tot / N, dir = [], nor = [], curv = [];
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      dir.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]); nor.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l]);
    }
    for (let i = 0; i < N; i++) {                // 굽은 정도 (방향이 얼마나 빨리 바뀌나, 부호 = 왼쪽/오른쪽)
      const a = dir[(i - 3 + N) % N], b = dir[(i + 3) % N];
      curv.push((a[0] * b[1] - a[1] * b[0]) / (6 * step));
    }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pad = 40, T = { k, name: LAYOUTS[k].name, pts, dir, nor, curv, N, step, L: tot, W, laps: LAPS, box: [x0 - pad, y0 - pad, x1 + pad, y1 + pad] };
    T.stands = standsFor(T);
    return cache[k] = T;
  }
  // 가까운 트랙 점 찾기 (이전 위치 근처에서만 → 잔디로 질러가도 앞으로 간 걸로 안 쳐요)
  function nearest(T, x, y, hint, span) {
    let best = -1, bd = 1e18;
    const from = hint == null ? 0 : hint - span, to = hint == null ? T.N - 1 : hint + span;
    for (let i = from; i <= to; i++) {
      const k = ((i % T.N) + T.N) % T.N, p = T.pts[k], d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    return { i: best, dist: Math.sqrt(bd) };
  }
  function offTrack(T, x, y, hint) {           // 트랙 밖인지 (어디서든 가장 가까운 아스팔트까지 거리)
    const r = nearest(T, x, y, hint, 30);
    let d = r.dist;
    if (d > W / 2) { const g = nearest(T, x, y, null); d = Math.min(d, g.dist); }
    return d > W / 2 + 0.3;
  }
  // 관중석: 직선 바깥쪽, 트랙에서 떨어진 곳
  function standsFor(T) {
    const out = [];
    for (let i = 0; i < T.N; i += 14) {
      if (Math.abs(T.curv[i]) > 0.006) continue;
      for (const side of [1, -1]) {
        const off = W / 2 + 20, c = [T.pts[i][0] + T.nor[i][0] * off * side, T.pts[i][1] + T.nor[i][1] * off * side];
        const ax = T.dir[i][0], ay = T.dir[i][1], bx = T.nor[i][0], by = T.nor[i][1];
        const corners = [[0, 0], [17, 6], [-17, 6], [17, -6], [-17, -6], [9, 0], [-9, 0]].map(([u, v]) => [c[0] + ax * u + bx * v, c[1] + ay * u + by * v]);
        if (corners.some(q => nearest(T, q[0], q[1], null).dist < W / 2 + 9)) continue;   // 관중석이 트랙·모래밭에 겹치지 않게
        if (out.some(o => Math.hypot(o.x - c[0], o.y - c[1]) < 30)) continue;
        out.push({ x: c[0], y: c[1], a: Math.atan2(T.dir[i][1], T.dir[i][0]) }); break;
      }
    }
    return out.slice(0, 9);
  }
  // ---------- 자동차 움직임 (운전수 폰에서) ----------
  const CAR = { acc: 17, vmax: 24, vboost: 36, vacc: 32, voff: 9, turn: 2.7, gripOn: 7, gripOff: 2.6, len: 4.6, wid: 2.2 };
  // s = { x, y, a(방향), vx, vy }, steer -1 ~ 1, boost, off → 새 상태
  function step(s, dt, steer, boost, off) {
    const hx = Math.cos(s.a), hy = Math.sin(s.a), nx = -hy, ny = hx;
    let f = s.vx * hx + s.vy * hy, l = s.vx * nx + s.vy * ny;
    const vmax = off ? CAR.voff : boost ? CAR.vboost : CAR.vmax, acc = boost ? CAR.vacc : CAR.acc;
    if (f < vmax) f = Math.min(vmax, f + acc * dt); else f = Math.max(vmax, f - (off ? 22 : 8) * dt);   // 잔디에선 확 느려져요
    l *= Math.exp(-(off ? CAR.gripOff : CAR.gripOn) * dt);                  // 옆으로 미끄러지는 것 (코너에서 살짝 밀려요)
    const turnK = Math.min(1, f / 6) * (1 - 0.32 * Math.min(1.6, f / CAR.vmax));   // 빠를수록 덜 꺾여요 (부스터 땐 크게 돌아요)
    const a = s.a + steer * CAR.turn * turnK * dt;
    const hx2 = Math.cos(a), hy2 = Math.sin(a);
    const vx = f * hx2 - l * hy2, vy = f * hy2 + l * hx2;
    return { x: s.x + vx * dt, y: s.y + vy * dt, a, vx, vy, f };
  }
  // ---------- 그리기 ----------
  function trackPath(T, off) {
    const p = new Path2D();
    T.pts.forEach((q, i) => { const x = q[0] + T.nor[i][0] * off, y = q[1] + T.nor[i][1] * off; i ? p.lineTo(x, y) : p.moveTo(x, y); });
    p.closePath(); return p;
  }
  const bboxOf = (T, a, b, pad) => {           // 점 a~b를 감싸는 사각형
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = a; i <= b; i++) { const q = T.pts[(i + T.N) % T.N]; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  };
  const hit = (b, v) => !v || (b[0] < v[2] && b[2] > v[0] && b[1] < v[3] && b[3] > v[1]);
  function paths(T) {
    if (T._p) return T._p;
    const P = { mid: trackPath(T, 0), curbs: [], sand: [], chunks: [] };
    for (let a = 0; a < T.N; a += 24) {          // 화면에 보이는 조각만 그리려고 24점씩 나눠 둬요 (폰이 가볍게)
      const b = Math.min(T.N, a + 25), p = new Path2D();
      for (let i = a; i <= b; i++) { const q = T.pts[i % T.N]; i === a ? p.moveTo(q[0], q[1]) : p.lineTo(q[0], q[1]); }
      P.chunks.push({ p, box: bboxOf(T, a, b, W + 12) });
    }
    // 코너(많이 굽은 곳)에만 빨강·하양 연석과 모래밭
    const runs = []; let cur = null;
    for (let i = 0; i < T.N; i++) {
      const c = T.curv[i];
      if (Math.abs(c) > 0.012) { if (!cur || cur.sign !== Math.sign(c)) { cur = { s: i, e: i, sign: Math.sign(c) }; runs.push(cur); } else cur.e = i; }
      else cur = null;
    }
    for (const r of runs) {
      if (r.e - r.s < 3) continue;
      for (const side of [1, -1]) {
        const p = new Path2D();
        for (let i = r.s - 2; i <= r.e + 2; i++) { const k = (i + T.N) % T.N, off = side * (W / 2 - 0.6), x = T.pts[k][0] + T.nor[k][0] * off, y = T.pts[k][1] + T.nor[k][1] * off; i === r.s - 2 ? p.moveTo(x, y) : p.lineTo(x, y); }
        P.curbs.push({ p, box: bboxOf(T, r.s - 2, r.e + 2, W) });
      }
      const outer = -r.sign, sp = new Path2D();                 // 코너 바깥쪽 모래밭
      for (let i = r.s - 4; i <= r.e + 6; i++) { const k = (i + T.N) % T.N, off = outer * (W / 2 + 7), x = T.pts[k][0] + T.nor[k][0] * off, y = T.pts[k][1] + T.nor[k][1] * off; i === r.s - 4 ? sp.moveTo(x, y) : sp.lineTo(x, y); }
      P.sand.push({ p: sp, box: bboxOf(T, r.s - 4, r.e + 6, W + 20) });
    }
    // 출발선 (체크무늬 칸)
    P.start = { x: T.pts[0][0], y: T.pts[0][1], a: Math.atan2(T.dir[0][1], T.dir[0][0]) };
    return T._p = P;
  }
  // ctx는 이미 월드 좌표(m)로 바뀐 상태 · px = 화면 1m가 몇 px인지 (선 굵기 맞추려고)
  function drawTrack(g, T, px, view) {
    const P = paths(T);
    // 잔디 줄무늬
    const [x0, y0, x1, y1] = view || T.box;
    g.fillStyle = '#3f8f3a'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = '#47a042';
    for (let y = Math.floor(y0 / 24) * 24; y < y1; y += 24) g.fillRect(x0, y, x1 - x0, 12);   // 띠는 땅에 고정 (24m마다) → 움직여도 띠가 왔다갔다 하지 않아요
    // 관중석
    for (const s of T.stands) {
      if (view && (s.x < view[0] - 20 || s.x > view[2] + 20 || s.y < view[1] - 20 || s.y > view[3] + 20)) continue;
      g.save(); g.translate(s.x, s.y); g.rotate(s.a);                // 카트장 천막 + 타이어 더미
      g.fillStyle = '#0003'; g.fillRect(-9, -5, 20, 12);
      for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? '#ffffff' : '#e63946'; g.beginPath(); g.moveTo(-9 + k * 4.5, -5); g.lineTo(-4.5 + k * 4.5, -5); g.lineTo(-6.75 + k * 4.5, 1); g.closePath(); g.fill(); }
      g.fillStyle = '#ffd23f'; g.fillRect(-9, 1, 18, 4);
      for (const [tx, ty] of [[-13, -2], [-13, 2], [13, -2], [13, 2], [-16, 0], [16, 0]]) { g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(tx, ty, 1.9, 0, 7); g.fill(); g.fillStyle = '#555'; g.beginPath(); g.arc(tx, ty, 0.8, 0, 7); g.fill(); }
      g.restore();
    }
    g.lineJoin = 'round'; g.lineCap = 'round';
    const ch = P.chunks.filter(c => hit(c.box, view)), sand = P.sand.filter(c => hit(c.box, view)), curbs = P.curbs.filter(c => hit(c.box, view));
    for (const c of sand) {                                                                // 코너 바깥 타이어 벽 (빨강·하양·검정)
      g.lineCap = 'butt'; g.strokeStyle = '#151515'; g.lineWidth = 3.2; g.stroke(c.p);
      g.strokeStyle = '#e63946'; g.lineWidth = 2.2; g.setLineDash([2.4, 4.8]); g.stroke(c.p);
      g.strokeStyle = '#f5f5f5'; g.lineDashOffset = -3.6; g.stroke(c.p); g.setLineDash([]); g.lineDashOffset = 0; g.lineCap = 'round';
    }
    g.strokeStyle = '#b9bcc4'; g.lineWidth = W + 3; for (const c of ch) g.stroke(c.p);    // 갓길 (좁게)
    g.strokeStyle = '#ffffff'; g.lineWidth = W + 1.2; for (const c of ch) g.stroke(c.p);  // 흰 테두리 선
    g.strokeStyle = '#5b5d66'; g.lineWidth = W; for (const c of ch) g.stroke(c.p);        // 아스팔트
    g.strokeStyle = '#ffffff22'; g.lineWidth = Math.max(0.25, 1.2 / px); g.setLineDash([3, 5]); for (const c of ch) g.stroke(c.p); g.setLineDash([]);
    g.lineCap = 'butt';
    for (const c of curbs) {                                                               // 연석 (빨강·하양)
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.4; g.stroke(c.p);
      g.strokeStyle = '#e63946'; g.setLineDash([2.2, 2.2]); g.stroke(c.p); g.setLineDash([]);
    }
    const s = P.start;                                                                    // 출발·결승선
    g.save(); g.translate(s.x, s.y); g.rotate(s.a);
    const n = 8, sq = W / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(j * sq - sq, -W / 2 + i * sq, sq, sq); }
    g.restore();
  }
  // 위에서 본 고카트 (팀 색) · 길이 len m — 뚱뚱한 바퀴 4개 · 앞 범퍼 · 옆 사이드포드 · 큰 헬멧 운전수 · 뒤 엔진
  function tire(g, cx, cy, l, w) {
    g.fillStyle = '#111'; g.beginPath(); g.roundRect(cx - l / 2, cy - w / 2, l, w, w * 0.3); g.fill();
    g.fillStyle = '#2b2b2b'; for (let k = -2; k <= 2; k++) g.fillRect(cx + k * l * 0.18 - l * 0.04, cy - w / 2, l * 0.08, w);   // 홈
    g.fillStyle = '#9aa0a8'; g.beginPath(); g.arc(cx, cy + (cy > 0 ? -w * 0.32 : w * 0.32), w * 0.14, 0, 7); g.fill();          // 휠
  }
  function drawCar(g, x, y, a, col, o = {}) {
    const L = (o.len || CAR.len * 1.35) * 0.95, Wd = L * 0.78;   // 게임 화면에서 잘 보이는 크기
    g.save(); g.translate(x, y); g.rotate(a); g.globalAlpha = o.ghost ? 0.6 : 1;
    if (o.boost) {                                      // 부스터 불꽃 (엔진 뒤로)
      const f = 0.7 + Math.random() * 0.6;
      g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(-L * 0.42, -Wd * 0.16); g.lineTo(-L * (0.42 + 0.6 * f), 0); g.lineTo(-L * 0.42, Wd * 0.16); g.fill();
      g.fillStyle = '#ff6b2b'; g.beginPath(); g.moveTo(-L * 0.42, -Wd * 0.09); g.lineTo(-L * (0.42 + 0.36 * f), 0); g.lineTo(-L * 0.42, Wd * 0.09); g.fill();
    }
    if (o.off) { g.fillStyle = '#c8b48a88'; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(-L * (0.5 + Math.random() * 0.4), (Math.random() - 0.5) * Wd, Wd * (0.15 + Math.random() * 0.15), 0, 7); g.fill(); } }
    g.fillStyle = '#0005'; g.beginPath(); g.roundRect(-L * 0.46, -Wd * 0.5, L * 0.98, Wd * 1.04, Wd * 0.2); g.fill();   // 그림자
    // 바퀴: 뒤가 더 넓고 커요
    tire(g, L * 0.27, -Wd * 0.41, L * 0.22, Wd * 0.2); tire(g, L * 0.27, Wd * 0.41, L * 0.22, Wd * 0.2);
    tire(g, -L * 0.3, -Wd * 0.43, L * 0.26, Wd * 0.25); tire(g, -L * 0.3, Wd * 0.43, L * 0.26, Wd * 0.25);
    // 쇠파이프 뼈대
    g.strokeStyle = '#c9ced6'; g.lineWidth = Wd * 0.05; g.lineCap = 'round';
    g.beginPath(); g.moveTo(L * 0.27, -Wd * 0.3); g.lineTo(L * 0.27, Wd * 0.3); g.moveTo(-L * 0.3, -Wd * 0.3); g.lineTo(-L * 0.3, Wd * 0.3);
    g.moveTo(L * 0.3, -Wd * 0.18); g.lineTo(-L * 0.36, -Wd * 0.2); g.moveTo(L * 0.3, Wd * 0.18); g.lineTo(-L * 0.36, Wd * 0.2); g.stroke();
    // 앞 범퍼 (둥근 노즈) · 옆 사이드포드 · 뒤 범퍼
    g.fillStyle = col;
    g.beginPath(); g.moveTo(L * 0.5, -Wd * 0.2); g.quadraticCurveTo(L * 0.56, 0, L * 0.5, Wd * 0.2); g.lineTo(L * 0.34, Wd * 0.26); g.lineTo(L * 0.34, -Wd * 0.26); g.closePath(); g.fill();
    g.beginPath(); g.roundRect(-L * 0.14, -Wd * 0.44, L * 0.3, Wd * 0.13, Wd * 0.06); g.fill();
    g.beginPath(); g.roundRect(-L * 0.14, Wd * 0.31, L * 0.3, Wd * 0.13, Wd * 0.06); g.fill();
    g.fillStyle = '#222'; g.beginPath(); g.roundRect(-L * 0.5, -Wd * 0.36, L * 0.07, Wd * 0.72, Wd * 0.04); g.fill();
    g.fillStyle = '#ffffff55'; g.beginPath(); g.ellipse(L * 0.44, -Wd * 0.06, L * 0.04, Wd * 0.08, 0, 0, 7); g.fill();       // 노즈 반짝
    // 바닥판 · 엔진 · 배기통
    g.fillStyle = '#3a3d44'; g.beginPath(); g.roundRect(-L * 0.26, -Wd * 0.22, L * 0.54, Wd * 0.44, Wd * 0.1); g.fill();
    g.fillStyle = '#6b6f78'; g.beginPath(); g.roundRect(-L * 0.42, Wd * 0.04, L * 0.14, Wd * 0.18, Wd * 0.04); g.fill();
    g.fillStyle = '#b0b4bb'; g.beginPath(); g.arc(-L * 0.44, Wd * 0.17, Wd * 0.05, 0, 7); g.fill();
    // 핸들 · 운전수 (몸 + 큰 헬멧)
    g.strokeStyle = '#111'; g.lineWidth = Wd * 0.05; g.beginPath(); g.arc(L * 0.14, 0, Wd * 0.11, -1.1, 1.1); g.stroke();
    g.fillStyle = col; g.beginPath(); g.ellipse(-L * 0.06, 0, L * 0.12, Wd * 0.17, 0, 0, 7); g.fill();                         // 어깨
    g.fillStyle = '#f1c7a1'; g.beginPath(); g.arc(L * 0.08, -Wd * 0.12, Wd * 0.045, 0, 7); g.arc(L * 0.08, Wd * 0.12, Wd * 0.045, 0, 7); g.fill();   // 손
    g.fillStyle = '#fff'; g.beginPath(); g.arc(-L * 0.04, 0, Wd * 0.15, 0, 7); g.fill();                                     // 헬멧
    g.fillStyle = col; g.beginPath(); g.arc(-L * 0.04, 0, Wd * 0.15, -0.5, 0.5); g.lineTo(-L * 0.04, 0); g.fill();
    g.fillStyle = col; g.fillRect(-L * 0.04 - Wd * 0.15, -Wd * 0.03, Wd * 0.3, Wd * 0.06);                                     // 헬멧 줄무늬
    g.fillStyle = '#1b2a44'; g.beginPath(); g.arc(-L * 0.04, 0, Wd * 0.155, -0.6, 0.6); g.arc(-L * 0.04, 0, Wd * 0.1, 0.6, -0.6, true); g.closePath(); g.fill();   // 고글
    g.restore();
  }
  function steps(s, dt, steer, boost, offFn) {   // 화면이 느려도(프레임이 길어도) 차 빠르기는 똑같게: 1/60초씩 나눠서
    let n = Math.max(1, Math.ceil(dt / (1 / 60))), h = dt / n, off = false;
    for (let k = 0; k < n; k++) { off = offFn(s); s = step(s, h, steer, boost, off); }
    return { s, off };
  }
  // 다른 팀 카트를 부드럽게: 운전수 폰이 보낸 위치(보낸 시각 포함)를 모아 두고, 조금(0.4초) 늦은 시각의 위치를 앞뒤 기록 사이에서 이어 그려요
  // (인터넷이 들쭉날쭉해도 끊기지 않아요 · 운전수가 바뀌는 등 진짜로 멀리 옮겨지면 바로 그 자리로)
  function interp() {
    const S = {};
    const la = (a, b, f) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * f; };
    return {
      push(id, t, x, y, a) {
        const b = S[id] || (S[id] = []), q = b[b.length - 1];
        if (q && t <= q.t) return;
        if (q && Math.hypot(x - q.x, y - q.y) > 45) b.length = 0;
        b.push({ t, x, y, a }); if (b.length > 24) b.shift();
      },
      at(id, rt) {
        const b = S[id]; if (!b || !b.length) return null;
        if (rt <= b[0].t) return b[0];
        const q = b[b.length - 1];
        if (rt >= q.t) {                                // 최신 기록보다 뒤: 조금만 앞으로 짐작 (최대 0.35초)
          const p = b[b.length - 2]; if (!p || q.t - p.t <= 0) return q;
          const k = Math.min(0.35, (rt - q.t) / 1000) / ((q.t - p.t) / 1000);
          return { x: q.x + (q.x - p.x) * k, y: q.y + (q.y - p.y) * k, a: la(p.a, q.a, 1 + k) };
        }
        for (let i = b.length - 1; i > 0; i--) { const p = b[i - 1], n = b[i];
          if (p.t <= rt) { const f = (rt - p.t) / Math.max(1, n.t - p.t); return { x: p.x + (n.x - p.x) * f, y: p.y + (n.y - p.y) * f, a: la(p.a, n.a, f) }; } }
        return b[0];
      },
    };
  }
  const api = { steps, W, LAPS, CAR, LAYOUTS, build, nearest, offTrack, step, drawTrack, drawCar, paths, interp, DELAY: 400 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KART = api;
})(typeof window !== 'undefined' ? window : globalThis);
