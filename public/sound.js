// 효과음 + 배경음악 (음악 파일 없이 브라우저에서 직접 소리를 만들어요 → 저작권 걱정 없음)
// 브라우저 정책상 화면을 한 번 누른 뒤부터 소리가 나요.
(function (root) {
  let ctx = null, master = null, sfxBus = null, bgmBus = null;
  let muted = false;
  try { muted = localStorage.getItem('pg_mute') === '1'; } catch (_) {}
  // 진행자(큰 스피커)용 기본값. 폰은 setProfile('phone')으로 더 크게.
  let MASTER = 0.9, SFX_VOL = 0.55, BGM_VOL = 0.16;
  function setProfile(name) {
    if (name === 'phone') { MASTER = 1.0; SFX_VOL = 0.95; BGM_VOL = 0.42; }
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
  function playbackMode() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    try {
      if (!silentEl) { silentEl = document.createElement('audio'); silentEl.src = silentWav(); silentEl.loop = true; silentEl.setAttribute('playsinline', ''); silentEl.volume = 0.01; }
      if (silentEl.paused) { const p = silentEl.play(); p && p.catch && p.catch(() => {}); }
    } catch (_) {}
  }

  function unlock() {
    try {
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
      if (ctx.state !== 'running') ctx.resume();
    } catch (_) {}
  }
  // 첫 터치/클릭에서 자동으로 소리 켜기 (매 터치마다 다시 확인 → 화면이 꺼졌다 켜져도 복구)
  ['pointerdown', 'keydown', 'touchend', 'click'].forEach(t => window.addEventListener(t, unlock, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ctx) unlock(); });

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
    src.buffer = noiseBuf; f.type = o.filter || 'highpass'; f.frequency.value = o.freq || 6000;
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
    combo(k = 1) { const base = 72 + Math.min(k, 8); tone(midi(base), 0.1, { type: 'triangle', vol: 0.22 }); tone(midi(base + 7), 0.16, { type: 'triangle', vol: 0.2, delay: 0.07 }); },
  };

  // ---------------- 배경음악 (간단한 반복 곡을 즉석에서 연주) ----------------
  const STYLES = {
    // 대기실: 느긋한 C-Am-F-G
    lobby: { bpm: 96, chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], arp: 'tri8', bass: 'half', drums: false },
    // 게임 중: 신나는 Am-F-C-G
    game: { bpm: 138, chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]], arp: 'sq16', bass: 'eighth', drums: true },
    // 순발력 대기: 긴장감 있는 낮은 소리
    tense: { bpm: 60, chords: [[45, 52], [44, 51]], arp: 'none', bass: 'drone', drums: false },
  };
  let bgm = null, timer = null;
  function schedule() {
    if (!bgm || !ready()) return;
    const S = STYLES[bgm.style], step = 60 / S.bpm / 4;      // 16분음표 길이
    while (bgm.next < ctx.currentTime + 0.15) {
      const t = bgm.next, i = bgm.step, bar = Math.floor(i / 16) % S.chords.length, pos = i % 16;
      const c = S.chords[bar], o = { at: t, bus: bgmBus };
      // 베이스
      if (S.bass === 'half' && pos % 8 === 0) tone(midi(c[0] - 12), step * 7, { ...o, type: 'sine', vol: 0.5 });
      if (S.bass === 'eighth' && pos % 2 === 0) tone(midi(c[0] - 12), step * 1.6, { ...o, type: 'triangle', vol: 0.45 });
      if (S.bass === 'drone' && pos === 0) { tone(midi(c[0] - 12), step * 16, { ...o, type: 'sine', vol: 0.5, attack: 0.4 }); tone(midi(c[1]), step * 16, { ...o, type: 'triangle', vol: 0.12, attack: 0.6 }); }
      // 멜로디(아르페지오)
      if (S.arp === 'tri8' && pos % 2 === 0) tone(midi(c[(pos / 2) % c.length] + 12), step * 1.8, { ...o, type: 'triangle', vol: 0.22 });
      if (S.arp === 'sq16') { const pat = [0, 1, 2, 1, 0, 2, 1, 2]; tone(midi(c[pat[pos % 8]] + 12 + (pos >= 12 ? 12 : 0)), step * 0.9, { ...o, type: 'square', vol: 0.07 }); }
      if (S.bass === 'drone' && pos === 8 && Math.random() < 0.5) tone(midi(c[1] + 24), 0.3, { ...o, type: 'sine', vol: 0.05 });
      // 드럼
      if (S.drums) {
        if (pos % 4 === 0) tone(110, 0.12, { ...o, type: 'sine', vol: 0.8, to: 45 });                    // 쿵
        if (pos % 4 === 2) noise(0.05, { at: t, bus: bgmBus, vol: 0.12, freq: 7000 });                   // 칫
        if (pos === 4 || pos === 12) noise(0.12, { at: t, bus: bgmBus, vol: 0.18, freq: 1500, filter: 'bandpass' });  // 짝
      }
      bgm.next += step; bgm.step++;
    }
  }
  function playBgm(style) {
    if (bgm && bgm.style === style) return;
    stopBgm();
    if (!STYLES[style]) return;
    bgm = { style, step: 0, next: 0 };
    const begin = () => { if (!bgm) return; if (!ready()) return; if (!bgm.next) bgm.next = ctx.currentTime + 0.1; schedule(); };
    timer = setInterval(begin, 40);
  }
  function stopBgm() { bgm = null; clearInterval(timer); timer = null; }

  function setMuted(m) {
    muted = m;
    try { localStorage.setItem('pg_mute', m ? '1' : '0'); } catch (_) {}
    if (master) master.gain.setTargetAtTime(m ? 0 : MASTER, ctx.currentTime, 0.05);
    try { if (silentEl) m ? silentEl.pause() : playbackMode(); } catch (_) {}
  }

  root.SND = { unlock, fx, playBgm, stopBgm, setMuted, setProfile, isReady: () => ready(), isMuted: () => muted, bgmStyle: () => bgm && bgm.style, _ctx: () => ctx };
})(window);
