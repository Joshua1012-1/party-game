// 팀 게임 그림 (진행자 화면과 폰이 똑같이 씀): 이어달리기 트랙, 박 터트리기
(function (root) {
  const AN = () => (root.PG && root.PG.ANIMALS) || [];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const emo = (a, name) => a === -1 ? String(name || '').trim().charAt(0) : (AN()[a] || { e: '🏃' }).e;   // 팀전은 동물 대신 이름 첫 글자

  // 한 번만 넣는 스타일
  const CSS = `
  .rl-wrap svg { width:100%; height:auto; display:block; }
  .rl-tok { transition:none; }
  .bk-scene { position:relative; container-type:size; overflow:visible; border-radius:18px; background:radial-gradient(ellipse at 50% 30%, #2a2650, #16142c); }
  .bk-scene .bk-title { position:absolute; left:0; right:0; top:2cqh; z-index:2; text-align:center; font-weight:900; font-size:max(12px, 5.5cqh); text-shadow:0 2px 6px #000, 0 0 2px #000; }
  .bk-scene .bk-rope { position:absolute; left:50%; top:0; width:.8cqw; min-width:2px; height:13cqh; background:#d9b380; transform:translateX(-50%); }
  .bk-scene .bk-ball { position:absolute; left:50%; top:12cqh; width:32cqh; height:32cqh; transform:translateX(-50%); }
  .bk-scene .bk-half { position:absolute; top:0; width:50%; height:100%; overflow:hidden; transition:transform .7s cubic-bezier(.3,1.6,.5,1); }
  .bk-scene .bk-half.l { left:0; transform-origin:100% 0; }
  .bk-scene .bk-half.r { right:0; transform-origin:0 0; }
  .bk-scene .bk-half::before { content:''; position:absolute; top:0; width:200%; height:100%; border-radius:50%;
    background:radial-gradient(circle at 35% 30%, #fff8, transparent 30%), repeating-linear-gradient(90deg, var(--tc) 0 14%, #fff 14% 18%, #ffd23f 18% 22%, #fff 22% 26%);
    box-shadow:inset 0 -2cqh 3cqh #0006; }
  .bk-scene .bk-half.l::before { left:0; } .bk-scene .bk-half.r::before { right:0; }
  .bk-scene.open .bk-half.l { transform:rotate(70deg); } .bk-scene.open .bk-half.r { transform:rotate(-70deg); }   /* 가운데 위를 축으로 양쪽으로 쩍 */
  .bk-scene .bk-ball.shake { animation:bkShake .35s; }
  @keyframes bkShake { 0%,100% { transform:translateX(-50%) rotate(0) } 25% { transform:translateX(-50%) rotate(-9deg) } 75% { transform:translateX(-50%) rotate(7deg) } }
  .bk-scene .bk-banner { position:absolute; left:50%; top:22cqh; transform:translateX(-50%) scaleY(0); transform-origin:50% 0; width:20cqh; min-width:44px; padding:1cqh 0;
    background:#fff6dc; color:#b3203d; border:.6cqh solid #b3203d; border-radius:.8cqh; font-weight:900; text-align:center; writing-mode:vertical-rl;
    font-size:max(11px, 5.4cqh); letter-spacing:.25em; transition:transform .6s .25s ease-out; height:46cqh; display:flex; align-items:center; justify-content:center; }
  .bk-scene.open .bk-banner { transform:translateX(-50%) scaleY(1); }
  .bk-scene .bk-banner.rank { text-orientation:upright; letter-spacing:.02em; font-size:max(15px, 8.5cqh); line-height:1.05; }
  .bk-scene .bk-count { position:absolute; left:0; right:0; top:44cqh; text-align:center; font-weight:900; font-size:max(14px, 8cqh); font-variant-numeric:tabular-nums; }
  .bk-scene .bk-count small { font-size:.55em; opacity:.7; }
  .bk-scene .bk-meter { position:absolute; left:20%; right:20%; top:56cqh; height:2.2cqh; min-height:5px; border-radius:99px; background:#ffffff1c; overflow:hidden; }
  .bk-scene .bk-meter i { display:block; height:100%; width:0; background:var(--tc); transition:width .25s; }
  .bk-scene.open .bk-count { color:#ffd23f; top:72cqh; } .bk-scene.open .bk-meter { top:84cqh; }   /* 펼쳐진 현수막 아래로 */
  .bk-scene .bk-count, .bk-scene .bk-meter { transition:top .5s; }
  .bk-scene .bk-fly { position:absolute; inset:0; pointer-events:none; overflow:visible; }
  .bk-bag { position:absolute; width:7cqh; height:7cqh; min-width:14px; min-height:14px; margin:-3.5cqh 0 0 -3.5cqh; border-radius:30%; background:var(--bc, #e8443a);
    box-shadow:inset -.6cqh -.8cqh 0 #0004, 0 .4cqh .8cqh #0006; display:flex; align-items:center; justify-content:center; font-size:max(9px, 4.4cqh); }
  .bk-pop { position:absolute; left:50%; top:20cqh; transform:translateX(-50%); font-weight:900; font-size:max(14px, 7cqh); color:#ffd23f; pointer-events:none; animation:bkPop .8s ease-out forwards; }
  .bk-pop.miss { color:#ff8a8a; font-size:max(11px, 5cqh); }
  @keyframes bkPop { from { opacity:1; transform:translate(-50%, 0) } to { opacity:0; transform:translate(-50%, -8cqh) } }
  `;
  function injectCss() { if (document.getElementById('tg-css')) return; const st = document.createElement('style'); st.id = 'tg-css'; st.textContent = CSS; document.head.appendChild(st); }

  // ================= 이어달리기 트랙 =================
  // 타원형(경기장) 트랙. 팀마다 레인 하나, 결승선은 아래쪽 가운데. 진행률(0~1)만큼 시계 반대 방향으로 한 바퀴
  const W = 1000, H = 600, CX = 500, CY = 300, A = 235;
  function geo(n) {
    const laneW = Math.min(34, 160 / Math.max(1, n)), R0 = 260 - laneW * n;
    return { laneW, R0, R: i => R0 + (i + 0.5) * laneW };
  }
  function pointAt(frac, R) {
    const P = 4 * A + 2 * Math.PI * R;
    let d = ((frac % 1) + 1) % 1 * P;
    if (frac >= 1) d = 0;
    if (d < A) return [CX + d, CY + R];
    d -= A; if (d < Math.PI * R) { const t = Math.PI / 2 - d / R; return [CX + A + R * Math.cos(t), CY + R * Math.sin(t)]; }
    d -= Math.PI * R; if (d < 2 * A) return [CX + A - d, CY - R];
    d -= 2 * A; if (d < Math.PI * R) { const t = -Math.PI / 2 - d / R; return [CX - A + R * Math.cos(t), CY + R * Math.sin(t)]; }
    d -= Math.PI * R; return [CX - A + d, CY + R];
  }
  const stadium = R => `M${CX - A},${CY + R} L${CX + A},${CY + R} A${R},${R} 0 0 0 ${CX + A},${CY - R} L${CX - A},${CY - R} A${R},${R} 0 0 0 ${CX - A},${CY + R} Z`;

  // roster: [{i, n, c, e, order:[{id,name,animal,hex}], legs:[150,...]}], meId: 내 id (폰)
  function relayMount(box, roster, meId) {
    injectCss();
    const n = roster.length, G = geo(n);
    const legsOf = T => T.legs || T.order.map((_, k) => k === T.order.length - 1 ? 200 : 150);
    let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
    // 바깥 → 안쪽: 트랙(붉은 흙), 레인 선, 잔디
    svg += `<path d="${stadium(G.R0 + G.laneW * n + 14)}" fill="#7a2f22"/>`;
    svg += `<path d="${stadium(G.R0 + G.laneW * n)}" fill="#c4553b"/>`;
    for (let k = 0; k <= n; k++) svg += `<path d="${stadium(G.R0 + G.laneW * k)}" fill="none" stroke="#ffffffb0" stroke-width="2"/>`;
    svg += `<path d="${stadium(G.R0 - 1)}" fill="#2f8a3c"/>`;
    svg += `<path d="${stadium(G.R0 - 30)}" fill="none" stroke="#ffffff22" stroke-width="3"/>`;
    // 결승선 (체크무늬)
    const fy0 = CY + G.R0, fy1 = CY + G.R0 + G.laneW * n, sq = Math.max(6, G.laneW / 3);
    for (let y = fy0, r = 0; y < fy1 - 0.1; y += sq, r++) for (let c = 0; c < 2; c++)
      svg += `<rect x="${CX - sq + c * sq}" y="${y}" width="${sq}" height="${Math.min(sq, fy1 - y)}" fill="${(r + c) % 2 ? '#111' : '#fff'}"/>`;
    svg += `<text x="${CX}" y="${fy1 + 30}" text-anchor="middle" font-size="22" font-weight="900" fill="#fff">🏁 결승선</text>`;
    // 바톤터치 지점 + 내 차례 표시
    roster.forEach((T, k) => {
      const legs = legsOf(T), tot = legs.reduce((a, b) => a + b, 0), R = G.R(k);
      let acc = 0;
      legs.forEach((l, j) => {
        if (j > 0) {
          const [x, y] = pointAt(acc / tot, R);
          svg += `<circle cx="${x}" cy="${y}" r="${Math.max(2.5, G.laneW * 0.13)}" fill="#fff" opacity=".85"/>`;
        }
        if (meId && T.order[j] && T.order[j].id === meId) {
          const [x, y] = pointAt(acc / tot, R), [x2, y2] = pointAt((acc + l) / tot, R);
          svg += `<g class="rl-me"><circle cx="${x}" cy="${y}" r="${G.laneW * 0.55}" fill="#ffd23f" stroke="#111" stroke-width="2"/>` +
                 `<text x="${x}" y="${y + G.laneW * 0.2}" text-anchor="middle" font-size="${G.laneW * 0.55}" font-weight="900" fill="#111">나</text>` +
                 `<circle cx="${x2}" cy="${y2}" r="${Math.max(3, G.laneW * 0.18)}" fill="#ffd23f"/></g>`;
        }
        acc += l;
      });
    });
    // 가운데 잔디: 순위표
    svg += `<g id="rlBoard"></g>`;
    // 주자 (팀마다 하나)
    roster.forEach((T, k) => {
      const tr = Math.max(G.laneW * 0.62, 27);           // 폰에서도 잘 보이게 레인보다 크게
      svg += `<g class="rl-tok" id="rlTok${T.i}"><circle r="${tr}" fill="${T.c}" stroke="#fff" stroke-width="4"/>` +
             `<text class="rl-e" text-anchor="middle" dy="${tr * 0.36}" font-size="${tr * 1.1}">${T.e}</text>` +
             `<text class="rl-rank" text-anchor="middle" dy="${-tr * 1.25}" font-size="${Math.max(24, tr * 0.9)}" font-weight="900" fill="#ffd23f" stroke="#000" stroke-width="1"></text></g>`;
    });
    svg += `</svg>`;
    box.classList.add('rl-wrap');
    box.innerHTML = svg;
    const toks = new Map(roster.map((T, k) => [T.i, { el: box.querySelector('#rlTok' + T.i), k, shown: 0, target: 0, T, tot: legsOf(T).reduce((a, b) => a + b, 0) }]));
    const board = box.querySelector('#rlBoard');
    let raf = 0, alive = true, last = null;
    function frame() {
      if (!alive || !box.isConnected) { alive = false; return; }
      for (const t of toks.values()) {
        t.shown += (t.target - t.shown) * 0.18;
        if (Math.abs(t.target - t.shown) < 0.0005) t.shown = t.target;
        const [x, y] = pointAt(Math.min(t.shown, 0.9999), G.R(t.k));
        t.el.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
      }
      raf = requestAnimationFrame(frame);
    }
    function update(info) {                      // info.t: [[팀, 몇번째주자, 이번구간, 합계, 도착ms], ...]
      if (!info || !info.t) return;
      last = info;
      const rows = [];
      for (const [i, idx, taps, sum, fin] of info.t) {
        const t = toks.get(i); if (!t) continue;
        t.target = fin != null ? 1 : sum / t.tot;
        const runner = t.T.order[Math.min(idx, t.T.order.length - 1)];
        t.el.querySelector('.rl-e').textContent = fin != null ? '🏁' : runner ? emo(runner.animal, runner.name) : t.T.e;
        rows.push({ i, T: t.T, fin, frac: t.target, idx });
      }
      rows.sort((a, b) => (a.fin ?? 9e12) - (b.fin ?? 9e12) || b.frac - a.frac);
      rows.forEach((r, k) => { toks.get(r.i).el.querySelector('.rl-rank').textContent = r.fin != null ? `${k + 1}등` : (k === 0 && r.frac > 0 ? '👑' : ''); });
      // 잔디 위 순위표
      const lh = Math.min(30, 300 / Math.max(rows.length, 1)), y0 = CY - (rows.length * lh) / 2 + lh * 0.7;
      board.innerHTML = rows.map((r, k) => `<text x="${CX - 170}" y="${y0 + k * lh}" font-size="${lh * 0.72}" font-weight="900" fill="#fff">${k + 1}. ${r.T.e} ${esc(r.T.n)}</text>` +
        `<text x="${CX + 170}" y="${y0 + k * lh}" text-anchor="end" font-size="${lh * 0.62}" fill="#ffffffcc">${r.fin != null ? (r.fin / 1000).toFixed(1) + '초 🏁' : Math.round(r.frac * 100) + '%'}</text>`).join('');
    }
    raf = requestAnimationFrame(frame);
    return { update, stop() { alive = false; cancelAnimationFrame(raf); }, get last() { return last; } };
  }

  // ================= 박 터트리기 =================
  function bakScene(box, T) {
    injectCss();
    box.classList.add('bk-scene');
    box.classList.remove('open');                       // 지난 판에 열린 박이 남아 있지 않게 (새 판은 항상 닫힌 박으로)
    box.style.setProperty('--tc', T.c);
    box.innerHTML = `<div class="bk-rope"></div><div class="bk-ball"><div class="bk-half l"></div><div class="bk-half r"></div></div>
      <div class="bk-banner">축하합니다</div><div class="bk-title">${T.e} ${esc(T.n)}</div>
      <div class="bk-fly"></div>`;                       // 몇 번 맞혔는지는 비밀 (숫자·막대 없음)
    box._bk = { open: false };
    return box;
  }
  // 박이 열리면 늘어지는 현수막에 "축하합니다" 대신 몇 등인지 (🥇 1등)
  function bakRank(box, rank) {
    const b = box.querySelector('.bk-banner'); if (!b || b.dataset.r === String(rank)) return;
    b.dataset.r = rank; b.textContent = `${['🥇', '🥈', '🥉'][rank - 1] || ''}${rank}등`; b.classList.add('rank');
  }
  function bakSet(box, hits, open) {
    const s = box._bk; if (!s) return;
    if (open && !s.open) { s.open = true; box.classList.add('open'); return true; }   // 방금 열림
    return false;
  }
  // 콩주머니 날리기: hit=맞음(박으로), 아니면 d(-1 왼쪽 / 1 오른쪽)로 빗나감. from: 출발 가로 위치(0~1)
  function bakThrow(box, o) {
    const fly = box.querySelector('.bk-fly'); if (!fly) return;
    const r = box.getBoundingClientRect(), Wd = r.width, Hd = r.height;
    const bag = document.createElement('div');
    bag.className = 'bk-bag';
    bag.style.setProperty('--bc', o.c || '#e8443a');
    bag.textContent = o.a != null && o.a !== -1 ? emo(o.a) : '';
    fly.appendChild(bag);
    const fx = (o.from ?? (0.2 + Math.random() * 0.6)) * Wd, fy = o.fromY != null ? o.fromY : Hd * 1.02;
    const bx = Wd / 2;
    // 맞든 안 맞든 똑같은 빠르기로 날아가요 (FLY ms 동안 박 높이까지)
    const FLY = 380, by0 = Hd * 0.28;               // 박 가운데 (박: 위 12% ~ 44%)
    let kf, dur, at;
    if (o.h) {                                       // 맞으면: 박 가운데에 '퍽' 명중 → 잠깐 멈췄다가 아래로 툭 떨어져요
      const HOLD = 90, FALL = 560; dur = FLY + HOLD + FALL; at = FLY;
      const drift = (fx < bx ? 1 : -1) * Wd * 0.05;
      kf = [
        { left: fx + 'px', top: fy + 'px', transform: 'scale(1) rotate(0)', opacity: 1 },
        { left: bx + 'px', top: by0 + 'px', transform: 'scale(1.15, .8) rotate(300deg)', opacity: 1, offset: FLY / dur },
        { left: bx + drift * 0.2 + 'px', top: by0 + Hd * 0.02 + 'px', transform: 'scale(.95) rotate(310deg)', opacity: 1, offset: (FLY + HOLD) / dur, easing: 'cubic-bezier(.55,0,1,.7)' },
        { left: bx + drift + 'px', top: Hd * 1.0 + 'px', transform: 'scale(.95) rotate(' + (310 + drift / Wd * 3000) + 'deg)', opacity: .3 }];
    } else {                                         // 빗나가면: 박 옆을 같은 빠르기로 지나서 그대로 날아가요
      const side = o.d < 0 ? -1 : 1, mx = bx + side * Wd * (0.3 + Math.random() * 0.08), AFTER = 300;
      dur = FLY + AFTER; at = FLY;
      const vx = (mx - fx) / FLY, vy = (by0 - fy) / FLY;
      kf = [
        { left: fx + 'px', top: fy + 'px', transform: 'scale(1) rotate(0)', opacity: 1 },
        { left: mx + 'px', top: by0 + 'px', transform: 'scale(.9) rotate(' + side * 300 + 'deg)', opacity: 1, offset: FLY / dur },
        { left: mx + vx * AFTER + 'px', top: by0 + vy * AFTER + 'px', transform: 'scale(.8) rotate(' + side * 420 + 'deg)', opacity: 0 }];
    }
    const an = bag.animate(kf, { duration: dur, easing: 'linear', fill: 'forwards' });
    if (o.h) setTimeout(() => {
      const ball = box.querySelector('.bk-ball'); ball.classList.remove('shake'); void ball.offsetWidth; ball.classList.add('shake');
      if (o.mine) { const p = document.createElement('div'); p.className = 'bk-pop'; p.textContent = '+1'; fly.appendChild(p); setTimeout(() => p.remove(), 850); }
    }, at);
    else if (o.mine) setTimeout(() => { const p = document.createElement('div'); p.className = 'bk-pop miss'; p.textContent = '빗나감!'; p.style.left = (o.d < 0 ? 25 : 75) + '%'; fly.appendChild(p); setTimeout(() => p.remove(), 850); }, at);
    an.onfinish = () => bag.remove();
    setTimeout(() => bag.remove(), dur + 200);
  }

  // ================= 단체줄넘기 =================
  // 서버와 같은 규칙: 한 바퀴 시간은 게임 시간이 갈수록 짧아짐 (1.5초 → 0.62초)
  const jrPeriod = el => Math.max(620, 1500 - el * 0.016);
  const jrLead = P => Math.min(430, P * 0.6), JR_LATE = 60;   // 서버와 같은 판정 규칙
  // 내 점프 판정: 'ok' 넘음 · 'early' 너무 일찍 뛰어서 이미 내려옴 · 'none' 안 뜀
  function jrJudge(ts, G, P) {
    const w = ts.filter(t => t > P + JR_LATE && t <= G + JR_LATE), lead = jrLead(G - P);
    if (w.some(t => t < G - lead)) return 'early';
    return w.some(t => t >= G - lead) ? 'ok' : 'none';
  }
  function jrGround(ropeStart, startAt, now) {     // 지금 바퀴의 시작(줄이 바닥) 과 다음 바닥 시각
    let a = ropeStart, b = a + jrPeriod(a - startAt), guard = 0;
    while (now >= b && guard++ < 400) { a = b; b = a + jrPeriod(a - startAt); }
    return [a, b];
  }
  // box: 그릴 곳, T: {c,e,n}, opts: { me, clock(): 서버 시각, startAt, onPass() }
  function jrMount(box, T, opts) {
    injectCss();
    const W2 = 420, H2 = 300, HY = 150, FEET = 222;
    box.innerHTML = `<svg viewBox="0 0 ${W2} ${H2}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block">
      <rect x="0" y="${FEET + 8}" width="${W2}" height="${H2 - FEET}" fill="#3c6e3a"/><rect x="0" y="0" width="${W2}" height="${FEET + 8}" fill="#1b1838"/>
      <text x="${W2 / 2}" y="44" text-anchor="middle" font-size="40" font-weight="900" fill="#ffd23f" class="jr-cnt">0</text>
      <text x="${W2 / 2}" y="68" text-anchor="middle" font-size="15" fill="#ffffffaa" class="jr-sub"></text>
      <ellipse class="jr-shadow" cx="${W2 / 2}" cy="${FEET + 9}" rx="150" ry="7" fill="#000" opacity="0"/>
      <rect class="jr-slap" x="20" y="${FEET + 6}" width="${W2 - 40}" height="5" rx="2.5" fill="#fff" opacity="0"/>
      <ellipse cx="40" cy="${HY}" rx="7" ry="16" fill="none" stroke="#ffffff33" stroke-width="2" stroke-dasharray="3 4"/>
      <ellipse cx="${W2 - 40}" cy="${HY}" rx="7" ry="16" fill="none" stroke="#ffffff33" stroke-width="2" stroke-dasharray="3 4"/>
      <g class="jr-bk"></g>
      <g class="jr-mem"></g>
      <g class="jr-fr"></g>
      <circle class="jr-h1" r="8" fill="#fff" stroke="${T.c}" stroke-width="3"/><circle class="jr-h2" r="8" fill="#fff" stroke="${T.c}" stroke-width="3"/>
      <text class="jr-wait" x="${W2 / 2}" y="${HY + 8}" text-anchor="middle" font-size="26" font-weight="900" fill="#fff" opacity="0">곧 줄이 돌아가요!</text>
      <text class="jr-fx" text-anchor="middle" font-size="24" font-weight="900" opacity="0"></text>
      <g class="jr-fail" opacity="0"><rect x="40" y="96" width="${W2 - 80}" height="44" rx="12" fill="#b3203d"/><text x="${W2 / 2}" y="126" text-anchor="middle" font-size="20" font-weight="900" fill="#fff" class="jr-failt"></text></g>
      <text x="${W2 / 2}" y="${H2 - 14}" text-anchor="middle" font-size="18" font-weight="900" fill="#fff">${T.e} ${esc(T.n)}</text></svg>`;
    const q = c => box.querySelector(c);
    // 줄 + 잔상 3개 (지나온 자리를 흐리게 남겨서 '돌아가는 방향'이 보이게)
    const NS = 'http://www.w3.org/2000/svg', TRAIL = [0, 1, 2, 3];
    const ropes = TRAIL.map(k => { const p = document.createElementNS(NS, 'path'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', k ? '#ffffff' : T.c); p.setAttribute('stroke-linecap', 'round'); return p; });
    const gBk = q('.jr-bk'), gFr = q('.jr-fr'), h1 = q('.jr-h1'), h2 = q('.jr-h2'), shadow = q('.jr-shadow'), slap = q('.jr-slap'), waitT = q('.jr-wait');
    const gMem = q('.jr-mem'), cnt = q('.jr-cnt'), sub = q('.jr-sub'), fail = q('.jr-fail'), failt = q('.jr-failt');
    let row = null, mem = [], els = new Map(), alive = true, lastA = null, myJump = 0;
    const others = new Map();                       // 팀원이 점프한 시각 (서버가 바로바로 알려줘요 → 내 화면에서도 거의 동시에 뜀)
    let catchG = null, catchUntil = 0;              // 내가 걸린 줄 (서버 소식을 기다리지 않고 내 화면에서 바로 멈춤)
    function layout() {
      const ids = mem.map(m => m[0]).join(',');
      if (layout.k === ids) return; layout.k = ids;
      gMem.innerHTML = ''; els.clear();
      mem.forEach(m => {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        const isMe = opts.me === m[0], nm = esc(String(m[1]).slice(0, 6));
        g.innerHTML = `<circle r="18" fill="${m[3]}" stroke="${isMe ? '#ffd23f' : '#fff'}" stroke-width="${isMe ? 4 : 2}"/>` +
          `<text text-anchor="middle" dy="7" font-size="${m[2] === -1 ? 17 : 20}" font-weight="900" fill="#fff">${esc(emo(m[2], m[1]))}</text>` +
          `<text text-anchor="middle" dy="36" font-size="13" font-weight="800" fill="${isMe ? '#ffd23f' : '#fff'}">${isMe ? '나' : nm}</text>`;
        gMem.appendChild(g); els.set(m[0], g);
      });
    }
    function update(r) {                            // r = [팀, 상태, 줄 시작, 넘은 수, 최고, 실패, 팀원들]
      row = r; if (r[6]) { mem = r[6]; layout(); }
      cnt.textContent = r[3] + '번';
      sub.textContent = `최고 연속 ${r[4]}번`;
    }
    function frame() {
      if (!alive || !box.isConnected) { alive = false; return; }
      requestAnimationFrame(frame);
      if (!row) return;
      const now = opts.clock(), st = row[1];
      let ph = 0;
      const held = st === 'run' && catchG != null && row[2] && row[2] <= catchG && now < catchUntil;   // 걸려서 발밑에 멈춘 줄
      if (catchG != null && row[2] > catchG) catchG = null;                                            // 다시 돌기 시작하면 풀림
      if (st === 'run' && row[2] && now >= row[2] && !held) {
        const [a, b] = jrGround(row[2], opts.startAt(), now);
        ph = (now - a) / (b - a);
        if (lastA !== null && a !== lastA) {          // 줄이 바닥(발밑)을 지나감
          slap.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 260 });
          if (opts.onPass) opts.onPass(a, lastA);
        }
        lastA = a;
      } else lastA = null;
      const turning = st === 'run' && row[2] && now >= row[2] && !held;
      waitT.setAttribute('opacity', st === 'run' && row[2] && now < row[2] ? 1 : 0);
      // 줄 한 바퀴: 0 = 발밑(바닥) → 뒤로 넘어가 머리 위 → 앞으로 내려와 다시 발밑
      const A = turning ? 2 * Math.PI * ph : 0;
      const hand = a => [Math.sin(a) * 7, 16 * Math.cos(a)];          // 양끝 손잡이가 작은 원을 그리며 돌아요
      const path = a => { const [hx, hy] = hand(a), apex = HY + 75 * Math.cos(a), c = 2 * apex - (HY + hy);
        return `M${40 + hx},${HY + hy} Q${W2 / 2},${c} ${W2 - 40 - hx},${HY + hy}`; };
      const [hx, hy] = hand(A);
      h1.setAttribute('cx', 40 + hx); h1.setAttribute('cy', HY + hy); h2.setAttribute('cx', W2 - 40 - hx); h2.setAttribute('cy', HY + hy);
      TRAIL.forEach(k => {
        const p = ropes[k], a = A - k * 0.32;
        if (k && !turning) { p.remove(); return; }
        const behind = Math.sin(a) > 0;                                 // 뒤로 넘어갈 땐 사람 뒤에, 가늘고 흐리게
        const w = (6.5 - 2.6 * Math.sin(a)) * (k ? 0.8 : 1);           // 앞으로 올 땐 굵게
        p.setAttribute('d', path(a)); p.setAttribute('stroke-width', w.toFixed(1));
        p.setAttribute('opacity', k ? (0.34 - k * 0.09) * (behind ? 0.6 : 1) : (behind ? 0.55 : 1));
        const g = behind ? gBk : gFr; if (p.parentNode !== g) g.insertBefore(p, k ? g.firstChild : null);
      });
      // 바닥 그림자: 줄이 발밑에 가까울수록 진하게 (언제 뛸지 보이게)
      const near = turning ? Math.max(0, Math.cos(A)) : 1;
      shadow.setAttribute('opacity', (0.5 * near ** 6).toFixed(2)); shadow.setAttribute('rx', (90 + 70 * near ** 3).toFixed(0));
      // 사람들: 들어온 사람은 가운데, 아직 안 들어온 사람은 오른쪽 아래 밖
      const ins = mem.filter(m => m[4] || st !== 'enter'), out = mem.filter(m => !(m[4] || st !== 'enter'));
      const span = Math.min(230, ins.length * 44), x0 = W2 / 2 - span / 2 + 22;
      ins.forEach((m, k) => {
        const el = els.get(m[0]); if (!el) return;
        const jt = opts.me === m[0] ? Math.max(myJump, m[5] || 0) : Math.max(m[5] || 0, others.get(m[0]) || 0), dt = now - jt;
        const up = dt >= 0 && dt < 470 ? 46 * Math.sin(Math.PI * dt / 470) : 0;
        el.setAttribute('transform', `translate(${ins.length === 1 ? W2 / 2 : x0 + k * (span - 44) / Math.max(1, ins.length - 1)},${FEET - 17 - up})`);
        el.style.opacity = 1;
      });
      out.forEach((m, k) => { const el = els.get(m[0]); if (el) { el.setAttribute('transform', `translate(${W2 - 30 - (k % 6) * 30},${FEET + 40 + Math.floor(k / 6) * 26}) scale(.7)`); el.style.opacity = .6; } });
      const f = row[5], showF = (st === 'pause' && f) || held;
      fail.setAttribute('opacity', showF ? 1 : 0);
      if (st === 'pause' && f) failt.textContent = `💥 ${f.names.join(', ')} 걸렸어요! 다시 돌려요`;
      else if (held) failt.textContent = '💥 내가 걸렸어요! 다시 돌려요';
    }
    const fx = q('.jr-fx');
    function flash(txt, col) {                      // 내 머리 위에 바로 결과 표시 (서버 판정을 기다리지 않음)
      const el = els.get(opts.me); if (!el) return;
      const m = /translate\(([\d.]+),/.exec(el.getAttribute('transform') || ''); const x = m ? +m[1] : W2 / 2;
      fx.setAttribute('x', x); fx.setAttribute('y', FEET - 62); fx.setAttribute('fill', col); fx.textContent = txt;
      fx.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 1, offset: .6 }, { opacity: 0, transform: 'translateY(-14px)' }], { duration: 700, fill: 'forwards' });
    }
    requestAnimationFrame(frame);
    return { update, flash, jump(t) { myJump = t; }, other(id, t) { if (t > (others.get(id) || 0)) others.set(id, t); }, stop() { alive = false; },
      caught(G) { catchG = G; catchUntil = opts.clock() + 2600; },            // 내가 걸림 → 줄을 발밑에 바로 멈춤
      isHeld() { return !!(row && row[1] === 'run' && catchG != null && row[2] <= catchG && opts.clock() < catchUntil); } };
  }

  root.TG = { relayMount, bakScene, bakSet, bakRank, bakThrow, pointAt, jrMount, jrGround, jrPeriod, jrLead, jrJudge, JR_LATE };
})(typeof window !== 'undefined' ? window : globalThis);
