// 효과음 + 배경음악 (음악 파일 없이 브라우저에서 직접 소리를 만들어요 → 저작권 걱정 없음)
// 브라우저 정책상 화면을 한 번 누른 뒤부터 소리가 나요.
(function (root) {
  let ctx = null, master = null, sfxBus = null, bgmBus = null;
  let muted = false;
  try { muted = localStorage.getItem('pg_mute') === '1'; } catch (_) {}
  // 진행자(큰 스피커)용 기본값. 폰은 setProfile('phone')으로 더 크게.
  let MASTER = 0.9, SFX_VOL = 0.55, BGM_VOL = 0.16;
  let LITE = false;           // 폰: 배경음악을 가볍게 (느린 폰에서도 렉 없게)
  function setProfile(name) {
    if (name === 'phone') { MASTER = 1.0; SFX_VOL = 0.95; BGM_VOL = 0.42; LITE = true; }
    if (ctx) { master.gain.value = muted ? 0 : MASTER; sfxBus.gain.value = SFX_VOL; bgmBus.gain.value = BGM_VOL; }
  }

  // 아이폰 무음(진동) 모드에서도 소리가 나게: '재생' 모드로 전환 + 무음 오디오를 함께 틀어둠
  let silentEl = null;
  function silentWav() {
    const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const w = (o, str) => [...str].forEach((c, i) => b[o + i] = c.charCodeAt(0));
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    b.fill(128, 44);
    let bin = ''; b.forEach(x => bin += String.fromCharCode(x)); return 'data:audio/wav;base64,' + btoa(bin);
  }
  let playP = null;
  function playbackMode() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (_) {}
    try {
      if (!silentEl) { silentEl = document.createElement('audio'); silentEl.src = silentWav(); silentEl.loop = true; silentEl.setAttribute('playsinline', ''); silentEl.volume = 0.01; }
      if (silentEl.paused && !playP) {            // 재생 요청이 끝나기 전에는 다시 부르지 않아요
        const p = silentEl.play();
        if (p && p.then) { playP = p; p.catch(() => {}).then(() => { playP = null; }); }
      }
    } catch (_) {}
  }

  // 아이폰: 연타할 때마다 소리 켜기를 다시 시도하면 화면이 버벅이고 터치가 씹혀요 → 이미 켜져 있으면 바로 끝, 아니면 1.5초에 한 번만 시도
  let lastTry = 0;
  function unlock(force) {
    try {
      if (ctx && ctx.state === 'running' && (muted || !silentEl || !silentEl.paused)) return;
      const now = Date.now();
      if (ctx && force !== true && now - lastTry < 1500) return;
      lastTry = now;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        // 압축기: 소리를 크게 키워도 찢어지지 않게
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
        comp.connect(ctx.destination);
        master = ctx.createGain(); master.gain.value = muted ? 0 : MASTER; master.connect(comp);
        sfxBus = ctx.createGain(); sfxBus.gain.value = SFX_VOL; sfxBus.connect(master);
        bgmBus = ctx.createGain(); bgmBus.gain.value = BGM_VOL; bgmBus.connect(master);
      }
      if (!muted) playbackMode();
      if (ctx.state !== 'running') { const p = ctx.resume(); p && p.catch && p.catch(() => {}); }
    } catch (_) {}
  }
  // 첫 터치/클릭에서 자동으로 소리 켜기 (매 터치마다 다시 확인 → 화면이 꺼졌다 켜져도 복구)
  ['pointerdown', 'keydown', 'touchend', 'click'].forEach(t => window.addEventListener(t, () => unlock(), { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ctx) unlock(true); });

  const midi = n => 440 * Math.pow(2, (n - 69) / 12);
  const ready = () => ctx && ctx.state === 'running';

  // 기본 음 하나
  function tone(freq, dur, o = {}) {
    if (!ready()) return;
    const t = (o.at != null ? o.at : ctx.currentTime) + (o.delay || 0);
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const v = o.vol != null ? o.vol : 0.3, a = o.attack || 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(o.bus || sfxBus);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  // 잡음 (드럼/휘슬 느낌)
  let noiseBuf = null;
  function noise(dur, o = {}) {
    if (!ready()) return;
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = (o.at != null ? o.at : ctx.currentTime) + (o.delay || 0);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true; f.type = o.filter || 'highpass'; f.frequency.value = o.freq || 6000;
    g.gain.setValueAtTime(o.vol || 0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.bus || sfxBus);
    src.start(t); src.stop(t + dur + 0.02);
  }
  const chord = (notes, dur, o = {}) => notes.forEach((n, i) => tone(midi(n), dur, { ...o, delay: (o.delay || 0) + i * (o.spread || 0) }));

  // ---------------- 효과음 ----------------
  let lastPop = 0, lastTick = 0;
  const fx = {
    beep() { tone(880, 0.16, { type: 'square', vol: 0.18 }); },                             // 카운트다운 삐
    intro() { chord([67, 72, 76], 0.35, { type: 'triangle', vol: 0.14, spread: 0.09 }); },     // 게임 설명 등장
    go() { tone(1320, 0.45, { type: 'square', vol: 0.2 }); tone(660, 0.45, { type: 'sawtooth', vol: 0.08 }); },
    tick() { const n = performance.now(); if (n - lastTick < 40) return; lastTick = n; tone(1800, 0.03, { type: 'square', vol: 0.05 }); },   // 연타/흔들기 작은 소리
    clock() { tone(1500, 0.05, { type: 'square', vol: 0.12 }); },                             // 마지막 5초 째깍
    pop() { const n = performance.now(); if (n - lastPop < 120) return; lastPop = n; tone(600, 0.12, { vol: 0.2, to: 1200 }); },   // 입장
    correct() { tone(988, 0.12, { type: 'triangle', vol: 0.25 }); tone(1319, 0.2, { type: 'triangle', vol: 0.25, delay: 0.08 }); },
    wrong() { tone(160, 0.35, { type: 'sawtooth', vol: 0.18 }); tone(150, 0.35, { type: 'square', vol: 0.08 }); },
    zone() { tone(1046, 0.1, { type: 'triangle', vol: 0.12 }); },                             // 게이지 구역 진입
    warn() { tone(740, 0.12, { type: 'square', vol: 0.12 }); tone(740, 0.12, { type: 'square', vol: 0.12, delay: 0.18 }); },
    stop() { tone(523, 0.08, { type: 'square', vol: 0.2 }); tone(1046, 0.25, { type: 'triangle', vol: 0.2, delay: 0.06 }); },
    finish() { chord([72, 76, 79, 84], 0.5, { type: 'triangle', vol: 0.15, spread: 0.07 }); },  // 완주/개인 기록
    whistle() { tone(2200, 0.5, { type: 'sine', vol: 0.2, to: 2000 }); noise(0.5, { vol: 0.05, freq: 3000, filter: 'bandpass' }); },   // 게임 종료
    fanfare() {                                                                              // 결과 발표
      [[67, 0], [72, 0.15], [76, 0.3], [79, 0.45]].forEach(([n, d]) => tone(midi(n), 0.18, { type: 'square', vol: 0.12, delay: d }));
      chord([72, 76, 79, 84], 1.1, { type: 'sawtooth', vol: 0.06, delay: 0.62 });
      chord([72, 76, 79], 1.1, { type: 'square', vol: 0.06, delay: 0.62 });
    },
    drumroll(sec = 1.6) { for (let i = 0; i < sec / 0.05; i++) noise(0.05, { vol: 0.05 + i * 0.002, freq: 1800, filter: 'bandpass', delay: i * 0.05 }); },
    win() { fx.drumroll(1.4); setTimeout(() => fx.fanfare(), 1450); },
    // ---- 폰 게임용 효과음 ----
    step(p = 0) { const n = performance.now(); if (n - lastTick < 35) return; lastTick = n;          // 연타: 갈수록 음이 올라감
      tone(330 + p * 660, 0.07, { type: 'square', vol: 0.16 }); noise(0.03, { vol: 0.06, freq: 4000 }); },
    shake() { const n = performance.now(); if (n - lastTick < 50) return; lastTick = n;              // 흔들기: 마라카스
      noise(0.09, { vol: 0.35, freq: 5000 }); tone(500 + Math.random() * 300, 0.05, { type: 'triangle', vol: 0.12 }); },
    swish(dir = 1) { const n = performance.now(); if (n - lastTick < 40) return; lastTick = n;       // 문질문질: 슥슥
      noise(0.12, { vol: 0.3, freq: dir > 0 ? 2500 : 1800, filter: 'bandpass' }); tone(dir > 0 ? 700 : 520, 0.06, { type: 'triangle', vol: 0.1 }); },
    out() { tone(300, 0.12, { type: 'sawtooth', vol: 0.08, to: 220 }); },                       // 게이지 구역 이탈
    // ---- 최종 순위 발표 ----
    reveal(rank = 3) {                                                // 3위·2위 공개: 둥! 빠밤!
      timpani(rank === 2 ? 43 : 41, { vol: 0.6 });
      [[60, 64, 67], [62, 67, 71]][rank === 2 ? 1 : 0].forEach(n => brass(n, 0.5, { vol: 0.07, delay: 0.05 }));
      brass(rank === 2 ? 79 : 76, 0.6, { vol: 0.06, delay: 0.05 });
    },
    bigDrumroll(sec = 2.4) {                                          // 두구두구 (점점 크게)
      if (!ready()) return;
      const n = Math.floor(sec / 0.045);
      for (let i = 0; i < n; i++) { const x = i / n; noise(0.06, { vol: 0.05 + x * 0.22, freq: 1700, filter: 'bandpass', delay: i * 0.045 });
        if (i % 2 === 0) tone(95, 0.06, { type: 'sine', vol: 0.1 + x * 0.25, delay: i * 0.045 }); }
    },
    champion() {                                                      // 1위 공개: 쾅! + 트럼펫 팡파레 + 박수 + 폭죽
      crash({ vol: 0.4 }); timpani(36, { vol: 0.8 }); timpani(43, { vol: 0.6, delay: 0.25 });
      const mel = [[67, 0, 0.12], [67, 0.14, 0.12], [67, 0.28, 0.12], [72, 0.42, 0.55], [76, 1.0, 0.25], [79, 1.28, 1.6]];
      mel.forEach(([n, d, l]) => { brass(n, l, { vol: 0.11, delay: d }); brass(n - 12, l, { vol: 0.06, delay: d }); });
      [48, 55, 60, 64, 67].forEach(n => brass(n, 1.8, { vol: 0.06, delay: 1.28 }));
      [0.42, 1.0, 1.28].forEach(d => timpani(36, { vol: 0.7, delay: d }));
      crash({ vol: 0.35, delay: 1.28 });
      setTimeout(() => applause(7, 1.2), 300);
      [1.6, 2.3, 2.9, 3.6, 4.4, 5.1].forEach(d => firework({ delay: d }));
    },
    cheer(sec = 5) { applause(sec, 1); },                            // 박수만
    firework(d = 0) { firework({ delay: d }); },
    card(k = 0) { tone(midi(64 + (k % 16)), 0.09, { type: 'triangle', vol: 0.22 }); tone(midi(76 + (k % 16)), 0.05, { type: 'square', vol: 0.05 }); },   // 숫자 카드: 갈수록 높은 음
    jump() { tone(300, 0.25, { type: 'square', vol: 0.1, to: 900 }); },                                  // 점프: 뾰옹
    clear() { tone(988, 0.08, { type: 'square', vol: 0.12 }); tone(1480, 0.14, { type: 'square', vol: 0.1, delay: 0.07 }); },   // 허들 통과
    trip() { noise(0.25, { vol: 0.4, freq: 500, filter: 'lowpass' }); tone(400, 0.45, { type: 'sawtooth', vol: 0.12, to: 90 }); },  // 넘어짐: 쿵 + 뿌우웅
    pull() { const n = performance.now(); if (n - lastTick < 45) return; lastTick = n;                // 줄다리기: 영차
      tone(140 + Math.random() * 30, 0.08, { type: 'square', vol: 0.12 }); noise(0.05, { vol: 0.08, freq: 900, filter: 'bandpass' }); },
    pump(size = 0) { const n = performance.now(); if (n - lastTick < 30) return; lastTick = n;         // 풍선 바람: 커질수록 높은 '쉭'
      noise(0.08, { vol: 0.12, freq: 1200 + size * 40, filter: 'bandpass' }); tone(220 + size * 9, 0.06, { type: 'sine', vol: 0.08 }); },
    syl(i = 0) { const m = [67, 67, 69, 67, 64, 67, 67, 64, 62, 60][i % 10];   // 솔 솔 라 솔 미 / 솔 솔 미 레 도                   // 무궁화 꽃이 피었습니다 한 글자씩
      tone(midi(m), 0.13, { type: 'triangle', vol: 0.2 }); tone(midi(m + 12), 0.06, { type: 'square', vol: 0.03 }); },
    turn() { tone(1200, 0.08, { type: 'square', vol: 0.18 }); tone(1600, 0.25, { type: 'square', vol: 0.16, delay: 0.08 });   // 휙! 돌아봄
      noise(0.15, { vol: 0.25, freq: 2000, filter: 'bandpass' }); },
    creak() { tone(90 + Math.random() * 40, 0.18, { type: 'sawtooth', vol: 0.05, to: 70 }); },          // 풍선 끼익 (긴장감)
    pop() { noise(0.35, { vol: 0.7, freq: 2500 }); noise(0.2, { vol: 0.5, freq: 300, filter: 'lowpass' }); },   // 펑!
    bank(v = 0) { [0, 0.07, 0.14].forEach((d, i) => tone(midi(72 + i * 4), 0.12, { type: 'square', vol: 0.12, delay: d })); },  // 챙!
    call() { tone(520, 0.12, { type: 'square', vol: 0.14, to: 780 }); },                               // 외치기
    safe() { tone(midi(76), 0.1, { type: 'triangle', vol: 0.2 }); tone(midi(83), 0.2, { type: 'triangle', vol: 0.2, delay: 0.1 }); },
    clash() { noise(0.3, { vol: 0.5, freq: 1500, filter: 'bandpass' }); tone(200, 0.4, { type: 'sawtooth', vol: 0.15, to: 80 }); },  // 쾅! 동시
    wind() { noise(1.2, { vol: 0.18, freq: 500, filter: 'bandpass' }); },                              // 바람 휘잉
    combo(k = 1) { const base = 72 + Math.min(k, 8); tone(midi(base), 0.1, { type: 'triangle', vol: 0.22 }); tone(midi(base + 7), 0.16, { type: 'triangle', vol: 0.2, delay: 0.07 }); },
  };

  // ================= 최종 발표용 '진짜 악기' 효과음 =================
  // 금관(트럼펫) 소리: 톱니파 2개를 살짝 어긋나게 + 필터가 열리는 느낌
  function brass(n, dur, o = {}) {
    if (!ready()) return;
    const t = (o.at != null ? o.at : ctx.currentTime) + (o.delay || 0), f = midi(n), v = o.vol || 0.12;
    const lp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(500, t); lp.frequency.exponentialRampToValueAtTime(3200, t + 0.07); lp.frequency.exponentialRampToValueAtTime(1800, t + 0.3);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.035);
    g.gain.setValueAtTime(v * 0.8, t + Math.max(0.06, dur - 0.12)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
    [-7, 7].forEach(c => { const os = ctx.createOscillator(); os.type = 'sawtooth'; os.frequency.value = f; os.detune.value = c;
      os.connect(lp); os.start(t); os.stop(t + dur + 0.3); });
    lp.connect(g); g.connect(o.bus || sfxBus);
  }
  // 팀파니(큰북)
  function timpani(n, o = {}) {
    if (!ready()) return;
    const t = (o.at != null ? o.at : ctx.currentTime) + (o.delay || 0), f = midi(n);
    const os = ctx.createOscillator(), g = ctx.createGain();
    os.frequency.setValueAtTime(f * 1.4, t); os.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    g.gain.setValueAtTime(o.vol || 0.6, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    os.connect(g); g.connect(o.bus || sfxBus); os.start(t); os.stop(t + 1.2);
    noise(0.15, { at: t, vol: 0.15, freq: 300, filter: 'lowpass', bus: o.bus });
  }
  // 심벌즈
  function crash(o = {}) {
    noise(2.2, { ...o, vol: o.vol || 0.32, freq: 5000 });
    noise(1.2, { ...o, vol: (o.vol || 0.32) * 0.6, freq: 3200, filter: 'bandpass' });
  }
  // 박수 소리: 짧은 '짝' 소리를 무작위로 수백 번 겹쳐서 관중 박수처럼
  let clapBuf = null;
  function applause(sec = 6, power = 1) {
    if (!ready()) return;
    if (!clapBuf) {
      clapBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.08), ctx.sampleRate);
      const d = clapBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.012));
    }
    const t0 = ctx.currentTime + 0.02, rate = 34 * power;
    for (let i = 0; i < sec * rate; i++) {
      const at = t0 + Math.random() * sec, x = (at - t0) / sec;
      const env = Math.min(1, x / 0.08) * (x > 0.6 ? Math.max(0, (1 - x) / 0.4) : 1);   // 커졌다가 서서히 잦아듦
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = clapBuf; src.playbackRate.value = 0.8 + Math.random() * 0.5;
      f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1600; f.Q.value = 0.9;
      g.gain.value = (0.08 + Math.random() * 0.14) * env * power;
      src.connect(f); f.connect(g); g.connect(sfxBus); src.start(at);
    }
    // 관중 함성 (와아~)
    noise(Math.min(sec, 4), { at: t0, vol: 0.07 * power, freq: 700, filter: 'bandpass' });
  }
  // 폭죽: 쉬익~ 올라가서 펑! 하고 탁탁탁
  function firework(o = {}) {
    if (!ready()) return;
    const t = ctx.currentTime + (o.delay || 0);
    const os = ctx.createOscillator(), g = ctx.createGain();
    os.frequency.setValueAtTime(700, t); os.frequency.exponentialRampToValueAtTime(2200, t + 0.45);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.03, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
    os.connect(g); g.connect(sfxBus); os.start(t); os.stop(t + 0.5);
    noise(1.1, { at: t + 0.5, vol: 0.55, freq: 380, filter: 'lowpass' });            // 펑
    for (let i = 0; i < 14; i++) noise(0.03, { at: t + 0.65 + Math.random() * 0.8, vol: 0.12, freq: 6000 });   // 탁탁
  }

  // ---------------- 배경음악: 효과음(8비트)과 구분되게 부드러운 악기 ----------------
  // 전자피아노 (FM 방식) – 따뜻하고 둥근 소리
  function ep(n, t, dur, vol) {
    const f = midi(n), car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    car.frequency.value = f; mod.frequency.value = f;
    mg.gain.setValueAtTime(f * 1.2, t); mg.gain.exponentialRampToValueAtTime(f * 0.08, t + 0.5);
    mod.connect(mg); mg.connect(car.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    car.connect(g); g.connect(bgmIn); car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  }
  // 베이스 (둥근 저음)
  function bass(n, t, dur, vol) {
    const os = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    os.type = 'triangle'; os.frequency.value = midi(n); lp.type = 'lowpass'; lp.frequency.value = 700;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(lp); lp.connect(g); g.connect(bgmIn); os.start(t); os.stop(t + dur + 0.05);
  }
  // 배경 화음 (부드럽게 깔리는 소리)
  function pad(notes, t, dur, vol) {
    notes.forEach(n => { [-8, 8].forEach(c => {
      const os = ctx.createOscillator(), g = ctx.createGain(); os.type = 'sine'; os.frequency.value = midi(n); os.detune.value = c;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      os.connect(g); g.connect(bgmIn); os.start(t); os.stop(t + dur + 0.05); }); });
  }
  // 드럼
  function kick(t, vol) { const os = ctx.createOscillator(), g = ctx.createGain();
    os.frequency.setValueAtTime(140, t); os.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    os.connect(g); g.connect(bgmIn); os.start(t); os.stop(t + 0.35); }
  const snare = (t, vol) => { noise(0.16, { at: t, bus: bgmIn, vol, freq: 1900, filter: 'bandpass' }); tone(190, 0.07, { at: t, bus: bgmIn, type: 'triangle', vol: vol * 0.8 }); };
  const hat = (t, vol, open) => noise(open ? 0.18 : 0.035, { at: t, bus: bgmIn, vol, freq: 8500 });
  const clapD = (t, vol) => [0, 0.012, 0.024].forEach(d => noise(0.06, { at: t + d, bus: bgmIn, vol, freq: 1400, filter: 'bandpass' }));

  const STYLES = {
    // 대기실: 느긋한 로파이 (Fmaj7 - Em7 - Dm7 - Cmaj7)
    lobby: { bpm: 86, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
      play(t, pos, c, step, bar) {
        if (pos === 0) { bass(c[0] - 12, t, step * 6, 0.5); (LITE ? c.slice(1, 3) : c).forEach(n => ep(n + 12, t, 1.8, LITE ? 0.065 : 0.05)); kick(t, 0.45); }
        if (pos === 6 && !LITE) c.slice(1).forEach(n => ep(n + 12, t, 0.9, 0.035));
        if (pos === 8) bass(c[0] - 12 + 7, t, step * 4, 0.4);
        if (pos === 10) kick(t, 0.35);
        if (pos === 4 || pos === 12) snare(t, 0.07);
        if (pos % 2 === 0 && (!LITE || pos % 4 === 2)) hat(t, pos % 4 === 2 ? 0.035 : 0.02);
        if ((pos === 3 || pos === 11 || pos === 14) && Math.random() < 0.6) ep(c[Math.floor(Math.random() * c.length)] + 24, t, 0.7, 0.03);
      } },
    // 게임 중: 신나는 댄스팝 (Am7 - Fmaj7 - C - G)
    game: { bpm: 124, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 60], [55, 59, 62, 65]],
      play(t, pos, c, step, bar) {
        if (pos % 4 === 0) kick(t, 0.85);
        if (pos === 4 || pos === 12) { clapD(t, 0.22); snare(t, 0.12); }
        if (pos % 4 === 2) hat(t, 0.1, true); else if (!LITE) hat(t, 0.03);
        if (pos % 2 === 0) bass(c[0] - 24 + (pos % 4 === 2 ? 12 : 0), t, step * 1.6, 0.42);
        if (pos === 3 || pos === 6 || pos === 11 || pos === 14) (LITE ? c.slice(1, 3) : c).forEach(n => ep(n + 12, t, 0.22, LITE ? 0.055 : 0.04));
        if (pos === 0 && !LITE) pad(c, t, step * 16, 0.012);
        // 귀에 남는 짧은 멜로디 (두 마디마다)
        const hook = { 0: 4, 2: 3, 4: 2, 7: 0, 10: 1, 12: 2 };
        if (bar % 2 === 1 && hook[pos] != null) ep(c[hook[pos] % c.length] + 24, t, 0.35, 0.05);
      } },
    // 순발력 대기: 심장 소리 + 낮은 울림
    tense: { bpm: 60, chords: [[45, 52, 57], [44, 51, 56]],
      play(t, pos, c, step) {
        if (pos === 0) { kick(t, 0.75); pad([c[0] - 12, c[1] - 12], t, step * 16, 0.05); }
        if (pos === 1) kick(t, 0.5);
        if (pos === 8) kick(t, 0.6);
        if (pos === 9) kick(t, 0.4);
        if (pos === 12 && Math.random() < 0.5) ep(c[2] + 24, t, 1.2, 0.025);
      } },
  };
  let bgm = null, timer = null, bgmIn = null;
  function bgmChain() {      // 배경음악 전용 통로: 살짝 먹먹하게(필터) + 공간감(메아리)
    if (bgmIn) return;
    bgmIn = ctx.createBiquadFilter(); bgmIn.type = 'lowpass'; bgmIn.frequency.value = 4200;
    const dl = ctx.createDelay(1), fb = ctx.createGain(), wet = ctx.createGain();
    dl.delayTime.value = 0.33; fb.gain.value = 0.25; wet.gain.value = 0.18;
    bgmIn.connect(bgmBus); bgmIn.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(bgmBus);
  }
  function schedule() {
    if (!bgm || !ready()) return;
    bgmChain();
    const S = STYLES[bgm.style], step = 60 / S.bpm / 4;      // 16분음표 길이
    while (bgm.next < ctx.currentTime + 0.2) {
      const t = bgm.next, i = bgm.step, bar = Math.floor(i / 16), pos = i % 16;
      S.play(t, pos, S.chords[bar % S.chords.length], step, bar);
      bgm.next += step; bgm.step++;
    }
  }
  function playBgm(style) {
    if (bgm && bgm.style === style) return;
    stopBgm();
    if (!STYLES[style]) return;
    bgm = { style, step: 0, next: 0 };
    const begin = () => { if (!bgm) return; if (!ready()) return; if (!bgm.next) bgm.next = ctx.currentTime + 0.1; schedule(); };
    timer = setInterval(begin, 50);
  }
  function stopBgm() { bgm = null; clearInterval(timer); timer = null; }

  function setMuted(m) {
    muted = m;
    try { localStorage.setItem('pg_mute', m ? '1' : '0'); } catch (_) {}
    if (master) master.gain.setTargetAtTime(m ? 0 : MASTER, ctx.currentTime, 0.05);
    try { if (silentEl) m ? silentEl.pause() : playbackMode(); } catch (_) {}
  }

  // 같은 효과음을 아주 빠르게 연달아 틀지 않아요 (연타할 때 아이폰 소리가 꼬여서 멈추는 문제)
  const lastFx = {};
  for (const k of Object.keys(fx)) { const f = fx[k]; fx[k] = (...a) => { const n = Date.now(); if (n - (lastFx[k] || 0) < 90) return; lastFx[k] = n; try { f(...a); } catch (_) {} }; }
  root.SND = { unlock, fx, playBgm, stopBgm, setMuted, setProfile, isReady: () => ready(), isMuted: () => muted, bgmStyle: () => bgm && bgm.style, _ctx: () => ctx };
})(window);
