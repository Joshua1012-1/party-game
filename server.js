'use strict';
// QR 파티게임 서버 (Node 18 이상, 외부 라이브러리 설치 불필요)
//   서버 -> 브라우저 : Server-Sent Events(SSE)
//   브라우저 -> 서버 : fetch POST
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { qrSvg } = require('./lib/qr');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const ONLINE = process.argv.includes('--online');           // 내 PC에서 실행 + 인터넷 공개 주소 자동 생성
const OPEN = ONLINE || process.argv.includes('--open');      // 실행 후 브라우저 자동 열기
const runtime = { publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, '') || null };

const COUNTDOWN_MS = 3000;
const GRACE_MS = 1500;       // 시간 종료 후, 데이터 지연으로 늦게 도착하는 입력을 받아주는 시간

// 게임 목록. type 별로 진행/채점 방식이 정해진다
//  count   : 횟수 겨루기 (많을수록 1등)          race   : 목표 횟수에 먼저 도착
//  reaction: 신호 후 반응속도                      timing : 목표 시간에 가장 가깝게 멈추기
//  hold    : 구역 안에 머문 시간 (길수록 1등)
//  balloon : 풍선 하나를 불기 — 터지면 탈락, 시간 끝까지 살아남은 사람 중 크게 분 사람이 1등
//  nunchi  : 눈치 게임 — 번호를 혼자 외치면 성공, 동시에 외치면 탈락
const GAMES = {
  shake:    { name: '흔들기 대결',     type: 'count', duration: 20000, maxPerSec: 12, unit: '회' },
  tap:      { name: '클릭클릭',     type: 'race', duration: 30000, maxPerSec: 30, goal: 150, unit: '번' },
  reaction: { name: '순발력 테스트',   type: 'reaction' },
  rub:      { name: '문질문질',        type: 'count', duration: 15000, maxPerSec: 20, unit: '회' },
  color:    { name: '색깔 맞추기',     type: 'count', duration: 30000, maxPerSec: 4, unit: '개 정답' },
  tensec:   { name: '10초 맞추기',     type: 'timing', duration: 20000, target: 10000, showUntil: 3000 },
  gauge:    { name: '게이지 유지하기', type: 'hold', duration: 30000, phases: 3 },
  numbers:  { name: '숫자 순서',       type: 'race', duration: 35000, maxPerSec: 10, goal: 32, unit: '장' },   // 1→16 다음 16→1 (총 32장)
  hurdle:   { name: '허들 달리기',     type: 'race', duration: 40000, maxPerSec: 12, goal: 50, unit: '칸' },     // 천국의 계단처럼 50칸: 평지=달려, 허들=점프
  relay:    { name: '이어달리기',      type: 'relay', duration: 0, maxPerSec: 14, leg: 150, lastLeg: 200, teamOnly: true },   // 팀전 전용: 한 명당 150번(마지막 주자 200번) 누르면 바톤터치
  bak:      { name: '박 터트리기',     type: 'bak', duration: 90000, teamOnly: true, per: 10, cool: 260 },                  // 팀전 전용: 팀원 1명당 10번 맞히면 박이 열림 (인원이 달라도 공평)
  three:    { name: '2인3각',          type: 'three', duration: 0, teamOnly: true, per: 24, win: 350, minGap: 160, stun: 700 },   // 팀전 전용: 2명씩 짝 → 왼쪽=오른발, 오른쪽=왼발 같이 눌러야 한 걸음 · 짝끼리 이어달리기
  pk:       { name: '승부차기',        type: 'pk', duration: 3600000, teamOnly: true, kicks: 5, aimMs: 7000, showMs: 3900 },   // 팀전 전용: 팀 수가 짝수면 토너먼트, 홀수면 모든 팀이 컴퓨터와
  kart:     { name: '카트 레이스',     type: 'kart', duration: 150000, teamOnly: true, per: 20, maxPerSec: 14, boostMs: 2500, maxCharge: 2 },   // 팀원 1명당 20번 (예: 팀원 5명이면 모두 합쳐 100번) 누르면 부스터 1개 → 인원이 달라도 공평   // 팀전 전용: 팀장은 운전, 팀원은 연타로 부스터 충전
  jump:     { name: '단체줄넘기',      type: 'jump', duration: 60000, teamOnly: true, enterMax: 0 },      // 팀전 전용: 모두 줄 안에서 시작 → 점프! 점점 빨라짐, 많이 넘은 팀 승리
  dash:     { name: '달려달려',        type: 'survive', duration: 60000 },                                  // 다가오는 길을 벗어나지 않고 오래 버티기
  rps:      { name: '가위바위보',      type: 'count', duration: 30000, maxPerSec: 4, unit: '번 성공', tieMiss: true },   // 지시대로 이기기/지기 · 많이 성공한 사람 (같으면 덜 틀린 사람)
  bomb:     { name: '폭탄 해체',       type: 'bomb', duration: 60000, maxPerSec: 5 },                       // 지시한 선을 끊어 시간 벌기 · 터지면 끝 · 많이 끊은 사람
  typing:   { name: '타자왕',          type: 'typing', duration: 40000, lines: 3 },   // 40초 안에 3문장 · 못 끝내면 0점                         // 주어진 문장 3개를 가장 빨리 따라 치기
  catch:    { name: '잡아잡아',        type: 'catch', duration: 0, rounds: 10 },                            // 떨어지는 자 잡기 · 모두 같은 단계를 동시에 · 갈수록 자가 짧아짐
  tug:      { name: '줄다리기',        type: 'count', duration: 20000, maxPerSec: 20, unit: '번', teamOnly: true },  // 팀전 전용: 팀원 연타 평균으로 당김 (3팀 이상은 사방 줄다리기)
  balloon:  { name: '풍선 불기',       type: 'balloon', duration: 15000, maxPerSec: 14, unit: '번' },
  updown:   { name: '업다운',          type: 'race', duration: 45000, goal: 100, lock: 2000 },
  nunchi:   { name: '눈치 게임',       type: 'nunchi', duration: 45000 },
  balance:  { name: '균형 잡기',       type: 'hold', duration: 30000 },
};
const TEST_SCALE = Math.min(1, Math.max(0.05, Number(process.env.TEST_SCALE) || 1));   // 테스트할 때만 게임 시간을 줄임 (평소엔 1)
const GAME_ORDER = ['shake', 'tap', 'reaction', 'rub', 'color', 'tensec', 'gauge', 'numbers', 'hurdle', 'tug', 'balloon', 'nunchi', 'balance', 'updown', 'dash', 'rps', 'bomb', 'typing', 'catch', 'relay', 'three', 'bak', 'jump', 'kart', 'pk'];
const { TYPE_CATS, TYPE_ORDER } = require('./public/typing.js');
const KART = require('./public/kart.js');   // 카트 레이스 서킷 (폰·진행자와 같은 트랙)
// 잡아잡아: 자가 떨어지는 모습 (폰과 서버가 같은 계산) — 거리는 '놀이 상자 높이' 단위, 시간은 초
const CK = { G: 2.6, GUP: 0.12, GUP2: 0.26, Y0: -0.03, YF: 0.66, FT: 0.015, EG: 0.05, EG2: 0.025, SLACK: 0.02, LEN: [0.26, 0.21, 0.17, 0.135, 0.11, 0.075, 0.058, 0.045, 0.035, 0.028] };   // 6단계부터는 훨씬 어려워요   // 자는 화면 위 안 보이는 곳에서 떨어져요 · FT = 손가락 굵기의 반
// 잡는 때: [자 끝이 손가락에 닿는 때 − 여유 EG, 자 위쪽이 손가락을 지나가는 때 + 여유 SLACK]
// EG: 움직이는 물체는 눈에 실제보다 조금 앞서 보여서(0.05초쯤), 자 끝이 손가락에 닿기 직전에 눌러도 잡은 걸로 쳐요
const ckWin = (L, G = CK.G, EG = CK.EG) => { const D = CK.YF - CK.Y0; return [Math.sqrt(2 * (D - CK.FT) / G) - EG, Math.sqrt(2 * (D + L + CK.FT) / G) + CK.SLACK]; };
const ckG = k => Math.round(CK.G * (1 + CK.GUP * Math.min(k, 4) + CK.GUP2 * Math.max(0, k - 4)) * 1000) / 1000;   // 1~5단계는 조금씩, 6단계부터는 확 빨라져요
const ckEG = k => k >= 5 ? CK.EG2 : CK.EG;   // 단계가 오를수록 자가 조금씩 더 빨리 떨어져요 (10단계는 1단계의 2배쯤)
function makeCatchRounds(n) {           // 모두 같은 순서: 단계 시작 → (매달려 있다가) 떨어짐 → 결과 → 다음 단계
  const out = []; let t = 0;
  for (let k = 0; k < n; k++) {
    const L = CK.LEN[Math.min(k, CK.LEN.length - 1)], hang = 1000 + Math.floor(Math.random() * 2200);   // 언제 떨어질지 몰라요
    const G = ckG(k), EG = ckEG(k), drop = t + hang, end = drop + Math.round(ckWin(L, G, EG)[1] * 1000) + 450;
    out.push({ at: t, drop, end, L, G, EG });
    t = end + 1100;
  }
  return out;
}   // 타자왕 문장 (성경 구절·속담·격언·영어 속담)
// 타자왕: 고른 종류에서 겹치지 않게 3문장 (섞어서 = 여러 종류에서)
function pickTypeLines(cat, n) {
  const pool = cat === 'mix' ? Object.values(TYPE_CATS).flatMap(c => c.list) : (TYPE_CATS[cat] || TYPE_CATS.proverb).list;
  const idx = [...pool.keys()].sort(() => Math.random() - 0.5).slice(0, n);
  return idx.map(i => ({ t: pool[i][0], ref: pool[i][1] || null }));
}
const TUG_WIN = 25;          // 줄다리기(2팀): 팀 평균 당긴 횟수가 이만큼 벌어지면 끝선 도달 → 바로 승리
const NUNCHI_WINDOW = 500;   // 눈치 게임: 같은 번호를 0.5초 안에 외치면 '동시'
const { ANIMALS, COLORS, TEAMS } = require('./public/animals.js');   // 동물 100종, 색상 20가지, 팀 10개
const MAX_TEAMS = TEAMS.length;
const MAX_PLAYERS = ANIMALS.length;                                    // 동물이 겹치지 않으니 최대 100명

const rooms = new Map();

// ---------------- 공통 ----------------
function newCode() {
  let code;
  do { code = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(code));
  return code;
}
function sse(res, event, data) {
  try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (_) { /* 이미 끊긴 연결 */ }
}
const toHost = (room, ev, data) => { for (const res of room.hosts) sse(res, ev, data); };
const toPlayers = (room, ev, data) => { for (const p of room.players.values()) if (p.conn) sse(p.conn, ev, data); };
const toAll = (room, ev, data) => { toHost(room, ev, data); toPlayers(room, ev, data); };

// 최근 15초 안에 연결돼 있었으면 '접속 중'으로 본다 (데이터가 잠깐 끊겨도 게임에서 빠지지 않게)
const isActive = p => !!p.conn || Date.now() - p.lastSeen < 15000;
// 게임 도중 나간 사람 (연결이 끊긴 지 3초 넘음) → 팀 평균에서 뺌
const leftGame = p => !p.conn && Date.now() - (p.lastSeen || 0) > 3000;

const look = p => ({ animal: p.animal, color: p.color, team: p.team, hex: p.hex });   // 동물·색·팀 정보
const playerList = room => [...room.players.values()]
  .map(p => ({ id: p.id, name: p.name, ...look(p), online: !!p.conn || !!p.bot, inGame: p.inGame, bot: p.bot ? 1 : 0 }));
const scoreList = room => [...room.players.values()].filter(p => p.inGame)
  .map(p => ({ id: p.id, score: p.score, finishedAt: p.finishedAt, reaction: p.reaction, falseStart: p.falseStart, stopped: p.stopMs != null,
    trip: p.tripAt && Date.now() - p.tripAt < 1500 ? 1 : 0, trips: p.trips || 0,
    cur: p.cur || 0, pops: p.pops || 0, bdone: p.bdone || 0, ncall: p.ncall || null, nout: p.nout || null, popped: !!p.popped, dead: !!p.dead,
    lo: p.ud ? p.ud.lo : null, hi: p.ud ? p.ud.hi : null, tries: p.ud ? p.ud.hist.length : 0, miss: p.miss || 0, tdone: p.tdone || 0, surv: p.surv || 0,
    ck: p.ck && p.ck.length ? p.ck.map(x => x ? (x.ok ? 1 : 0) : null) : null }));

// 참가자가 많을수록 폰이 기록을 덜 자주 보내게 해서 서버 부담을 줄인다 (100명 기준 약 1/2.5)
function flushMsFor(room) {
  const n = [...room.players.values()].filter(p => p.inGame || p.conn).length;
  return n <= 30 ? 200 : n <= 60 ? 300 : n <= 80 ? 450 : 600;
}
// 팀장: 그 팀에 가장 먼저 들어온 사람
// 팀장 바꾸기 (대기실에서 서로 동의): 팀장이 넘겨주거나(offer) 팀원이 부탁하면(ask) → 받는 사람이 '수락'해야 바뀌어요
function leaderOffer(room, i) {
  const o = room.leaderOffers && room.leaderOffers[i]; if (!o) return null;
  const a = room.players.get(o.from), b = room.players.get(o.to), lead = teamLeader(room, i);
  const ok = a && b && a.team === i && b.team === i && lead && (o.ask ? lead.id === o.to : lead.id === o.from) && Date.now() - o.at < 120000;
  if (!ok) { delete room.leaderOffers[i]; return null; }
  return o;
}
function teamLeader(room, i) {
  let best = null;
  for (const p of room.players.values()) if (p.team === i && (!best || (p.teamAt || 0) < (best.teamAt || 0))) best = p;
  return best;
}
const teamName = (room, i) => (room.teamNames && room.teamNames[i]) || TEAMS[i].n;
function teamsInfo(room) {
  if (room.mode !== 'team') return null;
  return TEAMS.slice(0, room.teamCount).map((t, i) => {
    const lead = teamLeader(room, i);
    const mem = [...room.players.values()].filter(p => p.team === i);
    const o = leaderOffer(room, i);
    return { ...t, n: teamName(room, i), i, count: mem.length,
      leader: lead ? lead.id : null, leaderName: lead ? lead.name : null,
      mem: room.state === 'lobby' ? mem.map(p => [p.id, p.name]) : undefined,
      offer: o ? { from: o.from, to: o.to, ask: o.ask } : null };
  });
}
// ---------------- 2인3각: 2명씩 짝 (들어온 순서) · 홀수면 마지막 사람은 첫 사람과 한 번 더 · 혼자면 두 버튼 다 ----------------
function threePairsOf(room, i) {
  const mem = relayMembers(room, i).map(p => p.id), out = [];
  for (let k = 0; k < mem.length; k += 2) out.push([mem[k], mem[k + 1] || (mem.length > 1 ? mem[0] : mem[k])]);
  return out;
}
const pairKey = pr => pr[0] + '|' + pr[1];
function threeRoster(room) {             // 화면에 그릴 팀별 짝 명단 (트랙의 '주자' = 짝)
  if (room.mode !== 'team') return null;
  const src = room.three ? room.three.teams : TEAMS.slice(0, room.teamCount).map((_, i) => ({ i, pairs: threePairsOf(room, i) }));
  const who = id => { const p = room.players.get(id); return p ? { id, name: p.name, ...look(p) } : { id, name: '?', animal: -1, hex: '#888' }; };
  return src.map(T => ({ i: T.i, n: teamName(room, T.i), c: TEAMS[T.i].c, e: TEAMS[T.i].e, legs: T.legs || null,
    order: T.pairs.map(pr => { const a = who(pr[0]), b = who(pr[1]);
      return { id: pairKey(pr), name: pr[0] === pr[1] ? a.name : `${a.name}·${b.name}`, animal: a.animal, hex: a.hex, a, b }; }) }));
}
function threeInfo(room) {               // 자주 보내는 것: [팀, 몇번째 짝, 이번 구간 걸음, 합계, 도착, 왼쪽 누른 시각, 오른쪽 누른 시각, 넘어짐 끝나는 시각, 넘어진 사람]
  return { t: room.three.teams.map(T => [T.i, T.idx, T.taps, T.sum, T.fin, T.pend.L, T.pend.R, T.stun, T.trip || null, T.next || 'in', T.lastFoot || null]) };   // …, 다음 발(묶은 발 in / 바깥 발 out), 혼자일 때 마지막 발
}
function threeTick(room) {
  if (room.state !== 'playing' || room.game !== 'three' || !room.three) return;
  const now = Date.now(), H = room.three;
  let rosterChanged = false;
  for (const T of H.teams) {             // 짝 중 한 명이 나가면 남은 사람이 혼자(두 버튼) · 둘 다 나가면 다음 짝이 이어서
    if (T.fin != null) continue;
    const pr = T.pairs[T.idx], gone = id => { const q = room.players.get(id); return !q || leftGame(q); };
    const ga = gone(pr[0]), gb = gone(pr[1]);
    if (!ga && !gb) continue;
    if (ga !== gb) { const keep = ga ? pr[1] : pr[0]; T.pairs[T.idx] = [keep, keep]; }
    else {
      const left = T.legs[T.idx] - T.taps;
      if (T.idx + 1 < T.pairs.length) { T.legs[T.idx] = T.taps; T.legs[T.idx + 1] += left; T.idx++; }
      else {
        const any = [...room.players.values()].find(q => q.team === T.i && q.inGame && !leftGame(q));
        if (!any) continue;                // 팀 전원이 나감 → 그대로 멈춤
        T.legs[T.idx] = T.taps; T.pairs.push([any.id, any.id]); T.legs.push(left); T.idx++;
      }
      T.taps = 0; T.legStart = now;
    }
    T.pend = { L: null, R: null }; T.next = 'in'; T.lastFoot = null; rosterChanged = true; H.dirty = true;
  }
  if (rosterChanged) toAll(room, 'state', stateMsg(room));
  if ((H.dirty && now - (H.sentAt || 0) >= 100) || now - (H.sentAt || 0) > 1500) { H.dirty = false; H.sentAt = now; toAll(room, 'three', threeInfo(room)); }
  later(room, 100, () => threeTick(room));
}

// ---------------- 이어달리기: 팀별 달리는 순서 ----------------
function relayMembersAny(room, i) { return [...room.players.values()].some(p => p.team === i && p.inGame); }
function relayMembers(room, i) {         // 순서를 정할 수 있는 팀원 (접속 중인 사람)
  return [...room.players.values()].filter(p => p.team === i && isActive(p)).sort((a, b) => (a.teamAt || 0) - (b.teamAt || 0));
}
function relayOrder(room, i) {           // 팀장이 정한 순서 + 새로 온 사람은 뒤에, 나간 사람은 빼기
  const mem = relayMembers(room, i), ids = new Set(mem.map(p => p.id));
  const saved = ((room.relayOrders || {})[i] || []).filter(id => ids.has(id));
  return [...saved, ...mem.map(p => p.id).filter(id => !saved.includes(id))];
}
function relayRoster(room) {             // 화면에 그릴 팀별 주자 명단 (이름·동물)
  if (room.mode !== 'team') return null;
  const src = room.relay ? room.relay.teams : TEAMS.slice(0, room.teamCount).map((_, i) => ({ i, order: relayOrder(room, i) }));
  return src.map(T => ({ i: T.i, n: teamName(room, T.i), c: TEAMS[T.i].c, e: TEAMS[T.i].e, legs: T.legs || null,
    order: T.order.map(id => { const p = room.players.get(id); return p ? { id, name: p.name, ...look(p) } : { id, name: '?', animal: 0, hex: '#888' }; }) }));
}
function relayInfo(room) {               // 자주 보내는 것: 팀별 몇 번째 주자, 이번 구간 몇 번, 지금까지 합계, 도착 시간, 바톤 기다리는 중
  return { t: room.relay.teams.map(T => [T.i, T.idx, T.taps, T.sum, T.fin, T.baton ? 1 : 0]) };
}
// 바톤 넘기기 (주자가 '바톤 터치'를 누르면 · 너무 오래 안 누르면 5초 뒤 자동으로)
function relayPass(room, T, now) {
  const p = room.players.get(T.order[T.idx]);
  if (p) T.legTimes[p.id] = (T.legTimes[p.id] || 0) + (now - T.legStart);   // 여러 구간을 달리면 더해요
  T.idx++; T.taps = 0; T.legStart = now; T.baton = null;
  if (T.idx >= T.order.length) {
    T.fin = now - room.startAt;
    if (room.relay.teams.every(x => x.fin != null)) endSoon(room, 2000);
  }
  room.relay.dirty = true;
}
function relayTick(room) {
  if (room.state !== 'playing' || room.game !== 'relay' || !room.relay) return;
  const now = Date.now();
  let rosterChanged = false;
  for (const T of room.relay.teams) {    // 달리던 사람이 나가면 남은 거리를 다음 주자가 이어서
    if (T.fin != null) continue;
    if (T.baton && now - T.baton > 8000) { relayPass(room, T, now); continue; }   // 바톤 게이지를 안 채우면 8초 뒤 자동으로
    const cur = room.players.get(T.order[T.idx]);
    if (cur && !leftGame(cur)) continue;
    const left = T.legs[T.idx] - T.taps;
    const sub = T.order.slice(T.idx + 1).find(id => { const q = room.players.get(id); return q && !leftGame(q); });
    T.baton = null;
    if (sub) { T.legs[T.idx] = T.taps; T.legs[T.idx + 1] += left; T.idx++; T.taps = 0; T.legStart = now; }
    else {
      const any = T.order.find(id => { const q = room.players.get(id); return q && !leftGame(q); });
      if (!any) continue;                // 팀 전원이 나감 → 그대로 멈춤
      T.legs[T.idx] = T.taps; T.order.push(any); T.legs.push(left); T.idx++; T.taps = 0; T.legStart = now;
    }
    rosterChanged = true; room.relay.dirty = true;
  }
  if (rosterChanged) toAll(room, 'state', stateMsg(room));
  if (room.relay.dirty || now - (room.relay.sentAt || 0) > 1500) {
    room.relay.dirty = false; room.relay.sentAt = now;
    toAll(room, 'relay', relayInfo(room));
  }
  later(room, 220, () => relayTick(room));
}
// ---------------- 승부차기: 짝수 팀 → 토너먼트, 홀수 팀 → 모두 컴퓨터와 · 번갈아 5번씩 (같으면 한 번씩 더) ----------------
const CPU = -1;
// 승부차기 확률 (키퍼가 같은 곳을 골랐을 때 / 다른 곳을 골랐을 때) — 폰 화면에도 같은 표를 보여줘요
//  1·3번(위 구석): 맞힘 → 골 52.5% · 선방 22.5% · 빗나감 25%  /  틀림 → 골 75% · 빗나감 25%
//  2·4·6번:        맞힘 → 골 5% · 선방 80% · 빗나감 15%      /  틀림 → 골 85% · 빗나감 15%
//  5번(아래 가운데): 맞힘 → 선방 100%                        /  틀림 → 골 100%
// 심리전용 확률 (제안 1): 구석도 읽히면 손해가 커서 구석만 고집하면 불리해요 · 서로 가장 잘 고르면 골 약 76%
const PK_ODDS = { corner: { hit: [0.40, 0.42, 0.18], miss: [0.82, 0, 0.18] }, side: { hit: [0.10, 0.8, 0.10], miss: [0.90, 0, 0.10] }, low: { hit: [0, 1, 0], miss: [1, 0, 0] } };
const pkKind = z => z === 1 || z === 3 ? 'corner' : z === 5 ? 'low' : 'side';
function pkRoll(kz, gz) {
  const [pg, ps] = PK_ODDS[pkKind(kz)][kz === gz ? 'hit' : 'miss'], r = Math.random();
  return r < pg ? 'goal' : r < pg + ps ? 'save' : 'miss';
}
if (process.env.PK_FAST) Object.assign(GAMES.pk, { aimMs: 6000, showMs: 3200 });   // 테스트용으로만 빠르게
function pkMembers(room, i) { return [...room.players.values()].filter(p => p.team === i && isActive(p)).sort((a, b) => (a.teamAt || 0) - (b.teamAt || 0)); }
function pkOrder(room, i) {               // 팀장이 정한 차는 순서 + 새로 온 사람은 뒤에
  const mem = pkMembers(room, i), ids = new Set(mem.map(p => p.id));
  const saved = ((room.pkOrders || {})[i] || []).filter(id => ids.has(id));
  return [...saved, ...mem.map(p => p.id).filter(id => !saved.includes(id))];
}
function pkKeeperOf(room, i) {            // 팀장이 정한 골키퍼 (안 정했으면 팀장)
  const pick = room.players.get((room.pkKeepers || {})[i]);
  if (pick && pick.team === i && isActive(pick)) return pick.id;
  const lead = teamLeader(room, i); if (lead && isActive(lead)) return lead.id;
  const m = pkMembers(room, i)[0]; return m ? m.id : null;
}
function pkRoster(room) {
  if (room.mode !== 'team') return null;
  return TEAMS.slice(0, room.teamCount).map((t, i) => {
    const order = pkOrder(room, i); if (!order.length) return null;
    const lead = teamLeader(room, i), keeper = pkKeeperOf(room, i);
    return { i, n: teamName(room, i), c: t.c, e: t.e, leader: lead ? lead.id : null, keeper,
      order: order.map(id => { const p = room.players.get(id); return { id, name: p.name, ...look(p) }; }) };
  }).filter(Boolean);
}
const pkName = (room, i) => i === CPU ? '컴퓨터' : teamName(room, i);
function pkNewMatch(room, a, b, round) {
  const P = room.pk, m = { id: P.nextId++, round, a, b, sa: 0, sb: 0, ha: [], hb: [], kick: null, done: false, win: null, coin: false, wait: Date.now() + 1500 };
  P.matches.push(m); return m;
}
function pkActive(room, i, id) { if (i === CPU) return false; const p = room.players.get(id); return !!p && !leftGame(p); }
function pkStartKick(room, m, now) {
  const side = m.ha.length <= m.hb.length ? 'a' : 'b', att = m[side], def = side === 'a' ? m.b : m.a;
  let kicker = null, keeper = null;
  if (att !== CPU) {                       // 순서대로 돌아가며 (나간 사람은 건너뛰기)
    const order = room.pk.orders[att] || [], N = room.pk.next;   // 다음 경기에서도 이어서 (모두 골고루 차요)
    N[att] = N[att] || 0;
    for (let t = 0; t < order.length; t++) { const id = order[(N[att] + t) % order.length]; if (pkActive(room, att, id)) { kicker = id; N[att] += t + 1; break; } }
    if (!kicker && order.length) { kicker = order[N[att] % order.length]; N[att]++; }
  }
  if (def !== CPU) {
    keeper = room.pk.keepers[def];
    if (!pkActive(room, def, keeper)) { const alt = (room.pk.orders[def] || []).find(id => pkActive(room, def, id)); if (alt) keeper = room.pk.keepers[def] = alt; }
  }
  const g = GAMES.pk;
  // 관리자 테스트 '키커·골키퍼 둘 다 내가': 사람이 있는 경기는 사람이 찰 곳 → 막을 곳을 차례로 골라요 (컴퓨터는 안 골라요)
  const both = !!(room.test && room.test.pkBoth) && [att, def].some(t => t !== CPU && [...room.players.values()].some(q => q.team === t && !q.bot && isActive(q)));
  m.kick = { side, kicker, keeper, kz: null, gz: null, phase: 'aim', until: now + g.aimMs * (both ? 2 : 1), at: now, goal: null, both,
    cpuK: att === CPU && !both ? now + 900 + Math.random() * 2200 : null, cpuG: def === CPU && !both ? now + 700 + Math.random() * 2400 : null };
}
function pkDecided(m) {                   // 승부가 났는지 (남은 차기로 따라잡을 수 없으면 바로 끝)
  const K = GAMES.pk.kicks, na = m.ha.length, nb = m.hb.length;
  if (na <= K && nb <= K) {
    if (m.sa > m.sb + (K - nb)) return 'a';
    if (m.sb > m.sa + (K - na)) return 'b';
  }
  if (na >= K && na === nb && m.sa !== m.sb) return m.sa > m.sb ? 'a' : 'b';
  // 5번씩 차도 같으면 한 번씩 더 (서든데스) · 한쪽이 이길 때까지 계속 (동전 던지기 없음)
  return null;
}
function pkInfo(room) {
  const P = room.pk;
  return { round: P.round, over: P.over, mode: P.mode, bye: P.bye, byes: P.byes, champ: P.champ, size: P.sizes[P.round], m: P.matches.filter(m => m.round === P.round || P.over).map(m => {
    const k = m.kick, show = k && k.phase === 'show';
    return { id: m.id, r: m.round, a: m.a, b: m.b, sa: m.sa, sb: m.sb, ha: m.ha, hb: m.hb, done: m.done, win: m.win, coin: m.coin,
      k: k ? { side: k.side, kicker: k.kicker, keeper: k.keeper, phase: k.phase, until: k.until, at: k.at, kc: k.kz != null, gc: k.gz != null, both: k.both ? 1 : 0,
        kz: show ? k.kz : null, gz: show ? k.gz : null, goal: show ? k.goal : null, res: show ? k.res : null } : null };
  }) };
}
function pkSend(room) { room.pk.dirty = false; room.pk.sentAt = Date.now(); toAll(room, 'pk', pkInfo(room)); }
function pkTick(room) {
  if (room.state !== 'playing' || room.game !== 'pk' || !room.pk) return;
  const P = room.pk, g = GAMES.pk, now = Date.now();
  for (const m of P.matches) {
    if (m.done || m.round !== P.round) continue;
    if (!m.kick) { if (now >= m.wait) { pkStartKick(room, m, now); P.dirty = true; } continue; }
    const k = m.kick;
    if (k.phase === 'aim') {
      if (k.cpuK && now >= k.cpuK && k.kz == null) { k.kz = 1 + Math.floor(Math.random() * 6); P.dirty = true; }
      if (k.cpuG && now >= k.cpuG && k.gz == null) { k.gz = 1 + Math.floor(Math.random() * 6); P.dirty = true; }
      const att = m[k.side], def = k.side === 'a' ? m.b : m.a;
      // 차는 사람·막는 사람이 나갔으면 기다리지 않고 바로 아무 데나
      if (k.kz == null && !k.both && att !== CPU && !pkActive(room, att, k.kicker) && now - k.at > 1500) k.kz = 1 + Math.floor(Math.random() * 6);
      if (k.gz == null && !k.both && def !== CPU && !pkActive(room, def, k.keeper) && now - k.at > 1500) k.gz = 1 + Math.floor(Math.random() * 6);
      if ((k.kz != null && k.gz != null) || now >= k.until) {
        if (k.kz == null) k.kz = 1 + Math.floor(Math.random() * 6);
        if (k.gz == null) k.gz = 1 + Math.floor(Math.random() * 6);
        k.phase = 'show'; k.at = now; k.until = now + g.showMs; k.res = pkRoll(k.kz, k.gz); k.goal = k.res === 'goal';
        if (k.goal) m['s' + k.side]++;
        m['h' + k.side].push(k.goal ? 1 : 0);
        const kp = room.players.get(k.kicker), gp = room.players.get(k.keeper);   // 개인 기록
        if (kp) { kp.pkK = (kp.pkK || 0) + 1; if (k.goal) { kp.pkG = (kp.pkG || 0) + 1; kp.score = (kp.score || 0) + 1; } }
        if (gp) { gp.pkF = (gp.pkF || 0) + 1; if (k.res === 'save') { gp.pkS = (gp.pkS || 0) + 1; gp.score = (gp.score || 0) + 1; } }
        P.dirty = true;
      }
    } else if (now >= k.until) {
      const w = pkDecided(m);
      if (w) { m.done = true; m.win = m[w]; m.kick = null; m.lose = w === 'a' ? m.b : m.a; if (m.lose !== CPU) P.out[m.lose] = m.round; }
      else pkStartKick(room, m, now);
      P.dirty = true;
    }
  }
  const cur = P.matches.filter(m => m.round === P.round);
  if (!P.over && cur.length && cur.every(m => m.done) && !P.nextAt) P.nextAt = now + 3500;   // 이번 라운드 끝 → 잠깐 결과를 보여주고 다음 라운드
  if (P.nextAt && now >= P.nextAt) {
    P.nextAt = 0;
    const winners = P.mode === 'cup' ? cur.map(m => m.win).concat(P.bye != null ? [P.bye] : []) : [];
    P.bye = null;
    if (P.mode === 'cpu' || winners.length <= 1) { P.over = true; P.champ = winners[0] ?? null; P.dirty = true; pkSend(room); endSoon(room, 4000); return; }
    P.round++;
    const list = [...winners].sort((x, y) => x - y);
    if (list.length % 2) { P.bye = list.pop(); P.byes[P.round] = P.bye; }          // 남는 팀은 다음 라운드로 바로 (부전승)
    P.sizes[P.round] = list.length + (P.bye != null ? 1 : 0);
    for (let k = 0; k < list.length; k += 2) pkNewMatch(room, list[k], list[k + 1], P.round);
    P.dirty = true; toAll(room, 'state', stateMsg(room));
  }
  if (P.dirty || now - (P.sentAt || 0) > 1500) pkSend(room);
  later(room, 100, () => pkTick(room));
}
function pkResults(room, g) {
  const P = room.pk, teams = TEAMS.slice(0, room.teamCount).map((_, i) => i).filter(i => (P.orders[i] || []).length);
  const ms = i => P.matches.filter(m => m.a === i || m.b === i);
  const last = i => ms(i).slice(-1)[0];
  let val, tlabel;
  if (P.mode === 'cup') {
    const maxR = P.round;
    val = i => i === P.champ ? 0 : P.out[i] != null ? (maxR - P.out[i] + 1) * 10 : 5;   // 늦게 떨어질수록 높은 순위 (같은 라운드는 공동)
    tlabel = i => { const m = last(i), sc = m ? (m.a === i ? `${m.sa}:${m.sb}` : `${m.sb}:${m.sa}`) : '';
      if (i === P.champ) return `🏆 우승 (결승 ${sc}${m && m.coin ? ' · 🪙' : ''})`;
      const r = P.out[i], n = P.sizes[r]; return r === maxR ? `🥈 준우승 (결승 ${sc}${m && m.coin ? ' · 🪙' : ''})` : `${[4, 8, 16, 32].includes(n) ? n + '강' : r + '라운드'}에서 탈락 (${sc}${m && m.coin ? ' · 🪙' : ''})`; };
  } else {
    const m = i => ms(i)[0];
    val = i => { const x = m(i); if (!x) return 1e9; return (x.win === i ? 0 : 1e6) - (x.sa - x.sb) * 1000 - x.sa; };
    tlabel = i => { const x = m(i); return x ? `컴퓨터에 ${x.sa}:${x.sb} ${x.win === i ? '승리 🎉' : '패배'}` : ''; };
  }
  const ranked = withRanks([...teams].sort((a, b) => val(a) - val(b)), val);
  const trank = new Map(ranked.map(({ x, rank }) => [x, rank]));
  const pval = p => -((p.pkG || 0) * 2 + (p.pkS || 0) * 2) + (p.pkK || 0) * 0.01;
  const plabel = p => `⚽ ${p.pkG || 0}/${p.pkK || 0}골${p.pkF ? ` · 🧤 ${p.pkS || 0}/${p.pkF}선방` : ''}`;   // 빗나간 공은 선방에 안 들어가요
  const sorted = [...room.players.values()].filter(p => p.inGame).sort((a, b) => (trank.get(a.team) ?? 99) - (trank.get(b.team) ?? 99) || pval(a) - pval(b));
  // 개인 결과 = 우리 팀 성적 (같은 팀은 같은 순위 · 같은 점수)
  room.results = withRanks(sorted, p => trank.get(p.team) ?? 99).map(({ x: p, rank }) => ({ id: p.id, name: p.name, ...look(p), rank, score: p.score || 0, label: tlabel(p.team), mine: plabel(p) }));
  room.teamResults = ranked.map(({ x: i, rank }) => {
    const mem = sorted.filter(p => p.team === i), best = [...mem].sort((a, b) => pval(a) - pval(b))[0];
    return { i, n: teamName(room, i), c: TEAMS[i].c, e: TEAMS[i].e, avg: val(i), label: tlabel(i), members: mem.length, rank,
      mvp: best ? { name: best.name, animal: best.animal, hex: best.hex, label: plabel(best) } : null };
  });
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}
// ---------------- 카트 레이스: 팀장(운전수)은 카트를 몰고, 팀원은 연타로 부스터를 채워요 ----------------
function kartDriverOf(room, i) {          // 팀장이 정한 사람이 운전 (안 정했으면 팀장 · 나갔으면 먼저 들어온 사람)
  const pick = room.players.get((room.kartDrivers || {})[i]);
  if (pick && pick.team === i && isActive(pick)) return pick.id;
  const lead = teamLeader(room, i);
  if (lead && isActive(lead)) return lead.id;
  const m = relayMembers(room, i)[0]; return m ? m.id : null;
}
function kartHelpers(room, T) { return [...room.players.values()].filter(p => p.team === T.i && p.inGame && p.id !== T.driver && !leftGame(p)); }
function kartNeed(room, T) { return Math.max(1, kartHelpers(room, T).length) * GAMES.kart.per; }   // 부스터 1개에 필요한 연타 수 (지금 남은 팀원 수 × 20)
function kartAdd(T, amt) {                // 게이지가 꽉 차면 부스터 1개 (최대 2개까지 모아둘 수 있어요)
  const g = GAMES.kart; T.gauge += amt;
  while (T.gauge >= 1 && T.charges < g.maxCharge) { T.gauge -= 1; T.charges++; }
  if (T.charges >= g.maxCharge) T.gauge = Math.min(T.gauge, 1);
}
const r3 = v => Math.round(v * 1000) / 1000;
function kartInfo(room) {                 // [팀, 달린 거리(m), x, y, 방향, 게이지, 부스터 수, 부스터 끝 시각, 도착 시간, 길 밖?, 운전수, 쓴 부스터 수]
  return { t: room.kart.teams.map(T => [T.i, Math.round(T.d * 10) / 10, Math.round(T.x * 100) / 100, Math.round(T.y * 100) / 100, Math.round(T.a * 1000) / 1000,
    r3(T.gauge), T.charges, T.boostUntil, T.fin, T.off ? 1 : 0, T.driver, T.boosts, T.pt || 0]),
    need: Object.fromEntries(room.kart.teams.map(T => [T.i, kartNeed(room, T)])) };   // 팀마다 부스터 1개에 필요한 연타 수
}
const kartLayout = room => (room.seed >>> 0) % KART.LAYOUTS.length;   // 판마다 서킷이 바뀌어요
function kartGrid(track, n) {             // 출발 자리: 출발선 뒤에 2줄로
  const out = [], d0 = track.dir[0], n0 = track.nor[0], p0 = track.pts[0];
  for (let k = 0; k < n; k++) {
    const back = 7 + Math.floor(k / 2) * 8, side = (k % 2 ? 1 : -1) * 3.6;
    out.push({ x: p0[0] - d0[0] * back + n0[0] * side, y: p0[1] - d0[1] * back + n0[1] * side, a: Math.atan2(d0[1], d0[0]) });
  }
  return out;
}
function kartRoster(room) {               // 팀별 운전수 + 팀원 수 (설명 화면·게임 화면)
  if (room.mode !== 'team') return null;
  return TEAMS.slice(0, room.teamCount).map((t, i) => {
    const T = room.kart && room.kart.teams.find(x => x.i === i), drv = room.players.get(T ? T.driver : kartDriverOf(room, i));
    const mem = [...room.players.values()].filter(p => p.team === i && (room.kart ? p.inGame : isActive(p)));
    const lead = teamLeader(room, i);
    return { i, n: teamName(room, i), c: t.c, e: t.e, driver: drv ? { id: drv.id, name: drv.name, ...look(drv) } : null, members: mem.length,
      leader: lead ? lead.id : null, mem: mem.sort((a, b) => (a.teamAt || 0) - (b.teamAt || 0)).map(p => ({ id: p.id, name: p.name, ...look(p) })) };
  }).filter(x => x.driver);
}
function kartTick(room) {
  if (room.state !== 'playing' || room.game !== 'kart' || !room.kart) return;
  const now = Date.now(); let roster = false;
  for (const T of room.kart.teams) {
    if (T.fin != null) continue;
    const drv = room.players.get(T.driver);
    if (!drv || leftGame(drv)) {           // 운전수가 나가면 다른 팀원이 이어서 운전
      const nd = [...room.players.values()].filter(p => p.team === T.i && p.inGame && !leftGame(p)).sort((a, b) => (a.teamAt || 0) - (b.teamAt || 0))[0];
      if (nd && nd.id !== T.driver) { T.driver = nd.id; T.posAt = now; roster = true; room.kart.dirty = true; }
    }
    T.autoAt = now;
  }
  if (roster) toAll(room, 'state', stateMsg(room));
  if (room.kart.dirty || now - (room.kart.sentAt || 0) > 1000) { room.kart.dirty = false; room.kart.sentAt = now; toAll(room, 'kart', kartInfo(room)); }
  later(room, 110, () => kartTick(room));
}
function kartResults(room, g) {
  const K = room.kart, teams = K.teams;
  const val = T => T.fin != null ? T.fin : 1e9 - T.d * 1000;
  const ranked = withRanks([...teams].sort((a, b) => val(a) - val(b)), val);
  const trank = new Map(ranked.map(({ x, rank }) => [x.i, rank]));
  const drivers = new Set(teams.map(T => T.driver)), Tof = p => teams.find(T => T.i === p.team);
  const pval = p => drivers.has(p.id) ? -1e9 : -p.score;
  const plabel = p => { const T = Tof(p); return drivers.has(p.id) ? `🏎️ 운전 · 부스터 ${T ? T.boosts : 0}번` : `🔋 ${p.score}번 충전`; };
  const sorted = [...room.players.values()].filter(p => p.inGame)
    .sort((a, b) => (trank.get(a.team) ?? 99) - (trank.get(b.team) ?? 99) || pval(a) - pval(b));
  room.results = withRanks(sorted, p => (trank.get(p.team) ?? 99) * 1e10 + pval(p)).map(({ x: p, rank }) =>
    ({ id: p.id, name: p.name, ...look(p), rank, score: p.score, label: plabel(p) }));
  room.teamResults = ranked.map(({ x: T, rank }) => {
    const mem = sorted.filter(p => p.team === T.i), best = mem.filter(p => !drivers.has(p.id)).sort((a, b) => b.score - a.score)[0] || mem[0];
    return { i: T.i, n: teamName(room, T.i), c: TEAMS[T.i].c, e: TEAMS[T.i].e, avg: val(T), members: mem.length, rank,
      label: T.fin != null ? `${(T.fin / 1000).toFixed(1)}초 완주 🏁` : `${Math.min(K.laps, Math.floor(T.d / K.L) + 1)}바퀴째 · ${Math.round(T.d / K.total * 100)}%`,
      mvp: best ? { name: best.name, animal: best.animal, hex: best.hex, label: plabel(best) } : null };
  });
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}
// ---------------- 단체줄넘기 ----------------
// 줄은 자동으로 돌고 점점 빨라져요. 줄이 바닥을 지나는 순간(g) 바로 전에 모두가 점프해야 1번 성공.
const jrPeriod = el => Math.max(620, 1500 - el * 0.016);                 // 한 바퀴 (ms): 1.5초 → 0.62초
const jrLead = P => Math.min(430, P * 0.6);                               // 점프는 줄이 오기 전 이 시간 안에 눌러야 해요
const JR_LATE = 60;      // 줄이 발밑을 지난 직후 0.06초까지 누른 것도 넘은 걸로 (손이 살짝 늦어도 괜찮게)
const JR_WAIT = 800;     // 판정을 아직 안 보낸 폰(인터넷이 느리거나 화면이 꺼짐)만 이만큼 기다렸다가 '안 뜀'으로 판정
function jrNext(room, T, from) { return from + jrPeriod(from - room.startAt); }
// 줄넘기 판정에 들어가는 팀원: 지금 연결돼 있는 사람만 (나가거나 연결이 끊긴 사람 때문에 팀이 걸리지 않게, 다시 들어오면 바로 같이 뜀)
function jrMembers(room, i) { const now = Date.now(); return [...room.players.values()].filter(p => p.team === i && p.inGame && (p.conn || now - (p.lastSeen || 0) < 700)); }
function jrInfo(room, T, full) {
  const base = [T.i, T.st, T.ropeStart, T.count, T.best, T.fail ? T.fail : null];
  if (!full) return base;
  const mem = room.players;
  return [...base, T.ids.map(id => { const p = mem.get(id); return [id, p ? p.name : '?', p ? p.animal : 0, p ? p.hex : '#888', T.inside.has(id) ? 1 : 0, p && p.jt.length ? p.jt[p.jt.length - 1] : 0]; })];
}
function jrSend(room) {
  const J = room.jr;
  toHost(room, 'jr', { t: J.teams.map(T => jrInfo(room, T, true)) });
  for (const p of room.players.values()) {          // 폰: 우리 팀은 자세히, 다른 팀은 넘은 횟수만
    if (!p.conn) continue;
    sse(p.conn, 'jr', { t: J.teams.map(T => jrInfo(room, T, T.i === p.team)) });
  }
}
function jrTick(room) {
  if (room.state !== 'playing' || room.game !== 'jump' || !room.jr) return;
  const now = Date.now(), J = room.jr, g = GAMES.jump;
  for (const T of J.teams) {
    const mem = jrMembers(room, T.i);
    if (room.test) for (const p of mem) if (p.bot) {               // 컴퓨터: 줄 안으로 들어가고 · 줄이 오면 (거의 늘) 뛰어요
      if (T.st === 'enter') T.inside.add(p.id);
      else if (T.st === 'run' && (!p.jv || p.jv.g !== T.nextG) && now >= T.nextG - 150) p.jv = { g: T.nextG, s: Math.random() < 0.97 ? 'ok' : 'early' };
    }
    if (T.st === 'enter') {                         // 모두 줄 안으로 들어오면 출발 (8초 지나면 자동으로)
      if ((mem.length && mem.every(p => T.inside.has(p.id))) || now - room.startAt > g.enterMax) {
        mem.forEach(p => T.inside.add(p.id));
        T.st = 'run'; T.ropeStart = now + 1200; T.prevG = T.ropeStart; T.nextG = jrNext(room, T, T.ropeStart); J.dirty = true;
      }
    } else if (T.st === 'pause') {
      if (now >= T.resumeAt) { T.st = 'run'; T.ropeStart = now + 300; T.prevG = T.ropeStart; T.nextG = jrNext(room, T, T.ropeStart); J.dirty = true; }
    } else if (T.st === 'run' && now >= T.nextG + JR_LATE && T.nextG <= room.endAt) {   // 줄이 발밑을 지나간 뒤 판정 (폰과 똑같은 규칙)
      const G = T.nextG, P = T.prevG, lead = jrLead(G - P);
      if (!mem.length) { T.prevG = G; T.nextG = jrNext(room, T, G); continue; }   // 팀원이 모두 잠깐 끊김 → 걸린 걸로 안 치고 줄만 계속 돌아요
      const stat = p => {                                  // 'ok' 넘음 · 'early'/'nojump' 걸림 (확실) · 'none' 아직 소식 없음 (기다림)
        if (p.jv && Math.abs(p.jv.g - G) < 40) return p.jv.s === 'ok' ? 'ok' : p.jv.s === 'early' ? 'early' : 'nojump';   // 폰이 보낸 판정 (화면에 보인 그대로)
        const ts = p.jt.filter(t => t > P + JR_LATE && t <= G + JR_LATE);
        if (ts.some(t => t < G - lead)) return 'early';
        return ts.some(t => t >= G - lead) ? 'ok' : 'none';
      };
      const ss = mem.map(p => [p, stat(p)]);
      const sure = ss.some(x => x[1] === 'early' || x[1] === 'nojump');   // 한 명이라도 확실히 걸렸으면 바로 멈춰요
      const waitMore = !sure && ss.some(x => x[1] === 'none') && now < G + JR_LATE + JR_WAIT;
      if (waitMore) continue;                              // 소식이 늦게 오는 폰을 조금 더 기다려요
      const failed = ss.filter(x => x[1] !== 'ok').map(x => x[0]);
      if (!failed.length && mem.length) {
        T.count++; T.streak++; T.best = Math.max(T.best, T.streak);
        T.prevG = G; T.nextG = jrNext(room, T, G);
      } else {                                     // 걸렸다! 2초 쉬고 다시 돌려요 (빨라진 속도 그대로)
        failed.forEach(p => { p.miss = (p.miss || 0) + 1; });
        T.streak = 0; T.st = 'pause'; T.resumeAt = now + 2000;
        T.fail = { names: failed.slice(0, 6).map(p => p.name), ids: failed.map(p => p.id), at: now };
        J.sentAt = 0;                              // 걸린 소식은 기다리지 않고 바로 보내요 (줄이 바로 멈추게)
      }
      J.dirty = true;
    }
  }
  if ((J.dirty && now - (J.sentAt || 0) >= 150) || now - (J.sentAt || 0) > 1500) { J.dirty = false; J.sentAt = now; jrSend(room); }   // 많아도 1초에 6~7번만 (데이터 절약)
  later(room, 60, () => jrTick(room));
}

// ---------------- 박 터트리기 ----------------
// 목표 = 지금 남아 있는 팀원 수 × 10 (중간에 나가면 그만큼 줄어요)
function bakTarget(room, i) {
  const n = [...room.players.values()].filter(p => p.team === i && (room.state === 'playing' || room.state === 'result' ? p.inGame && !leftGame(p) : isActive(p))).length;
  return Math.max(1, n) * GAMES.bak.per;
}
function bakTargets(room) { return Object.fromEntries(TEAMS.slice(0, room.teamCount).map((_, i) => [i, bakTarget(room, i)])); }
function bakCheckOpen(room) {
  const B = room.bak, now = Date.now();
  for (const T of B.teams) if (T.open == null && T.hits > 0 && T.hits >= bakTarget(room, T.i)) T.open = now - room.startAt;   // 박이 열림!
  if (B.teams.filter(x => relayMembersAny(room, x.i)).every(x => x.open != null)) endSoon(room, 2500);
}
// 폰에는 몇 번 맞혔는지 안 보냄 (진행 상황은 비밀), 진행자에게만 맞힌 수
function bakInfo(room, throws, forHost) {
  return { per: GAMES.bak.per, t: room.bak.teams.map(T => forHost ? [T.i, T.hits, T.miss, T.open] : [T.i, null, null, T.open]), th: throws || [] };
}
function bakTick(room) {
  if (room.state !== 'playing' || room.game !== 'bak' || !room.bak) return;
  const B = room.bak, now = Date.now();
  if (B.throws.length || now - (B.sentAt || 0) > 1500) {
    const th = B.throws.splice(0, B.throws.length);
    B.sentAt = now;
    bakCheckOpen(room);                                                // 팀원이 나가서 목표가 줄었을 수도
    toHost(room, 'bak', bakInfo(room, th.slice(-30), true));           // 진행자: 모든 팀 (너무 많으면 최근 것만, 화면 연출용)
    for (const p of room.players.values()) {                           // 폰: 우리 팀이 던진 것만 (데이터 절약)
      if (!p.conn) continue;
      sse(p.conn, 'bak', bakInfo(room, th.filter(x => x.t === p.team).slice(-12)));
    }
  }
  later(room, 160, () => bakTick(room));
}

function stateMsg(room) {
  const g = GAMES[room.game] || {};
  return {
    state: room.state, game: room.game, gameName: g.name, type: g.type, goal: g.goal, unit: g.unit, test: room.test || null,
    target: g.target, showUntil: g.showUntil, zones: room.zones, hurdles: room.game === 'hurdle' ? room.hurdles : null, seed: room.seed, phaseMs: g.phases ? g.duration / g.phases : null,
    gusts: room.game === 'balance' ? room.gusts : null, balloons: g.balloons, teamOnly: !!g.teamOnly,
    nunchi: room.game === 'nunchi' && room.nunchi ? nunchiInfo(room) : null,
    startAt: room.startAt, endAt: room.endAt, go: !!room.goAt, serverNow: Date.now(), finalAt: room.state === 'final' ? room.finalAt : null,
    results: room.results, teamResults: room.teamResults,
    flushMs: flushMsFor(room), tour: tourInfo(room), mode: room.mode, teams: teamsInfo(room),
    pk: room.game === 'pk' && room.mode === 'team' ? { odds: PK_ODDS, kicks: GAMES.pk.kicks, aimMs: GAMES.pk.aimMs, showMs: GAMES.pk.showMs, roster: pkRoster(room), info: room.pk ? pkInfo(room) : null } : null,
    kart: room.game === 'kart' && room.mode === 'team' ? { layout: kartLayout(room), laps: KART.LAPS, boostMs: GAMES.kart.boostMs, maxCharge: GAMES.kart.maxCharge,
      roster: kartRoster(room), grid: room.kart ? room.kart.grid : null, info: room.kart ? kartInfo(room) : null } : null,
    jr: room.game === 'jump' && room.jr ? { t: room.jr.teams.map(T => jrInfo(room, T, true)) } : null,
    relay: room.game === 'relay' && room.mode === 'team' ? { roster: relayRoster(room), info: room.relay ? relayInfo(room) : null } : null,
    three: room.game === 'three' && room.mode === 'team' ? { roster: threeRoster(room), info: room.three ? threeInfo(room) : null, win: GAMES.three.win } : null,
    bak: room.game === 'bak' && room.mode === 'team' ? { per: GAMES.bak.per, targets: bakTargets(room), info: room.bak ? bakInfo(room) : null } : null,
    typing: room.game === 'typing' ? { cat: room.typeCat || 'proverb', lines: room.state === 'intro' ? null : room.typeLines || null } : null,
    catch: room.game === 'catch' && room.ckRounds ? { ...CK, rounds: room.ckRounds } : null,
  };
}
const youMsg = p => ({ id: p.id, name: p.name, ...look(p), inGame: p.inGame, score: p.score, finishedAt: p.finishedAt,
  reacted: p.reaction != null || p.falseStart, stopMs: p.stopMs, ncall: p.ncall || null, nout: p.nout || null,
  pumps: p.pumps || 0, pops: p.pops || 0, bdone: p.bdone || 0, popped: !!p.popped,
  ud: p.ud ? { lo: p.ud.lo, hi: p.ud.hi, hist: p.ud.hist, lockUntil: p.ud.lockUntil } : null });
function clearTimers(room) { room.timers.forEach(clearTimeout); room.timers = []; }
// 게임 타이머: 한 게임에서 오류가 나도 서버와 다른 방은 멈추지 않게 (오류는 기록만) · 끝난 타이머는 바로 치워요
function later(room, ms, fn) {
  const h = setTimeout(() => {
    const k = room.timers.indexOf(h); if (k >= 0) room.timers.splice(k, 1);
    try { fn(); } catch (e) { console.error('[게임 오류]', room.game, e); }
  }, Math.max(0, ms));
  room.timers.push(h);
}
function endSoon(room, ms) {
  if (room.endingSoon) return;
  room.endingSoon = true;
  later(room, ms, () => { room.endingSoon = false; endGame(room); });
}

// ---------------- 게임 진행 ----------------
// 허들 코스: 불규칙하게 — 허들이 연달아 2~3개 나오기도, 평지가 길게 이어지기도
// (첫 2칸·마지막 칸은 평지, 허들은 최대 3연속, 평지는 최대 5연속)
function makeCourse(n) {
  for (let tries = 0; tries < 50; tries++) {
    const out = []; let runH = 0, runF = 0;
    for (let c = 1; c <= n; c++) {
      let h = c > 2 && c < n && Math.random() < 0.42;
      if (runH >= 3) h = false;
      if (runF >= 5 && c > 2 && c < n) h = true;
      if (h) { out.push(c); runH++; runF = 0; } else { runF++; runH = 0; }
    }
    const pairs = out.filter((c, i) => out[i + 1] === c + 1).length;
    if (out.length >= n * 0.34 && out.length <= n * 0.48 && pairs >= 3) return out;   // 적당한 개수 + 연속 허들 포함
  }
  return Array.from({ length: n }, (_, i) => i + 1).filter(c => c > 2 && c < n && c % 3 === 0);
}

// 균형 잡기 바람: 4초쯤마다 방향이 다른 바람이 불고, 갈수록 세짐 (모두 같은 바람)
function makeGusts(duration) {
  const out = [];
  for (let t = 2500; t < duration - 1000; t += 3000 + Math.random() * 2000) {
    const a = Math.random() * Math.PI * 2, power = 0.5 + 0.9 * (t / duration);
    out.push({ at: Math.round(t), dur: 1300, x: Math.round(Math.cos(a) * power * 100) / 100, y: Math.round(Math.sin(a) * power * 100) / 100 });
  }
  return out;
}

function startGame(room, gameId) {
  const g = GAMES[gameId];
  if (!g) return false;
  if (g.teamOnly && room.mode !== 'team') return false;          // 줄다리기는 팀전에서만
  clearTimers(room);
  const now = Date.now();
  let zones = null;
  if (gameId === 'gauge') {            // 게이지 구역: 아래/가운데/위를 섞어서 3구역(2번 바뀜), 갈수록 좁아짐
    const centers = [22, 50, 76].sort(() => Math.random() - 0.5);
    const widths = [20, 13, 8];        // 1구역 20칸 → 2구역 13칸 → 3구역 8칸
    zones = centers.map((c, i) => {
      const mid = c + Math.round(Math.random() * 8 - 4), half = widths[i] / 2;
      return [Math.round((mid - half) * 10) / 10, Math.round((mid + half) * 10) / 10];
    });
  }
  let hurdles = null;
  if (gameId === 'hurdle') hurdles = makeCourse(g.goal);   // 허들 칸 번호 (모두 같은 코스)
  Object.assign(room, {
    gusts: gameId === 'balance' ? makeGusts(g.duration) : null,
    nunchi: gameId === 'nunchi' ? { k: 1, win: null, log: [] } : null,
    udSecret: 1 + Math.floor(Math.random() * 100),   // 업다운: 모두 같은 숫자 (서버만 앎)
    game: gameId, state: 'countdown', results: null, teamResults: null, goAt: null, endingSoon: false, zones, hurdles,
    seed: Math.floor(Math.random() * 2 ** 31),       // 색깔 맞추기: 모두 같은 문제를 풀도록 같은 번호를 나눠줌
    startAt: now + COUNTDOWN_MS, endAt: null, relay: null, bak: null, three: null, kart: null, pk: null,
    typeLines: gameId === 'typing' ? pickTypeLines(room.typeCat || 'proverb', g.lines) : null,
    ckRounds: gameId === 'catch' ? makeCatchRounds(g.rounds) : null,
  });
  let dur = g.duration * TEST_SCALE;
  if (gameId === 'catch') dur = room.ckRounds[room.ckRounds.length - 1].end + 1500;   // 마지막 단계까지
  if (gameId === 'relay') {               // 팀별 순서대로, 한 구간 150번 (마지막 구간 200번)
    // 모든 팀이 구간 수가 같아요 (가장 많은 팀 인원 기준): 사람이 적은 팀은 순서대로 한 번 더 달려요
    // → 모든 팀이 같은 거리 · 같은 곳에서 · 같은 횟수만큼 '꾹 눌러 바톤 터치'를 해요 (혼자 이어 달려도 꾹 누르기)
    const orders = TEAMS.slice(0, room.teamCount).map((_, i) => relayOrder(room, i));
    const nLeg = Math.max(1, ...orders.map(o => o.length));
    const teams = orders.map((o, i) => {
      if (!o.length) return null;
      const order = Array.from({ length: nLeg }, (_, k) => o[k % o.length]);
      const legs = order.map((_, k) => k === order.length - 1 ? g.lastLeg : g.leg);
      return { i, order, legs, idx: 0, taps: 0, sum: 0, fin: null, legStart: room.startAt, legTimes: {} };
    }).filter(Boolean);
    room.relay = { teams, dirty: true };
    const most = Math.max(...teams.map(T => T.legs.reduce((a, b) => a + b, 0)), 1);
    dur = Math.min(300000, Math.max(60000, Math.ceil(most / 6) * 1000 + 20000));   // 제일 긴 팀 기준 (1초에 6번쯤) + 여유
  }
  if (gameId === 'jump') {
    room.jr = { teams: TEAMS.slice(0, room.teamCount).map((_, i) => ({ i, st: 'run', inside: new Set(), ids: [], ropeStart: null, prevG: 0, nextG: 0,
      count: 0, streak: 0, best: 0, fail: null })), dirty: true };
  }
  if (gameId === 'three') {               // 2인3각: 모든 팀이 같은 거리 (짝이 적은 팀은 짝마다 조금 더 멀리)
    const pairsBy = TEAMS.slice(0, room.teamCount).map((_, i) => ({ i, pairs: threePairsOf(room, i) })).filter(x => x.pairs.length);
    const total = g.per * Math.max(1, ...pairsBy.map(x => x.pairs.length));
    room.three = { dirty: true, teams: pairsBy.map(({ i, pairs }) => {
      const n = pairs.length, legs = pairs.map((_, k) => Math.floor(total / n) + (k < total % n ? 1 : 0));
      return { i, pairs, legs, idx: 0, taps: 0, sum: 0, fin: null, legStart: room.startAt, legTimes: {}, pend: { L: null, R: null }, stun: 0, lastStep: 0, trip: null, next: 'in', lastFoot: null };
    }) };
    dur = Math.min(300000, Math.max(60000, Math.ceil(total / 1.5) * 1000 + 20000));   // 1초에 1.5걸음쯤 + 여유
  }
  if (gameId === 'pk') {
    const teams = TEAMS.slice(0, room.teamCount).map((_, i) => i).filter(i => pkOrder(room, i).length);
    const orders = {}, keepers = {};
    for (const i of teams) { orders[i] = pkOrder(room, i); keepers[i] = pkKeeperOf(room, i); }
    room.pk = { mode: teams.length % 2 === 0 && teams.length >= 2 ? 'cup' : 'cpu', round: 1, matches: [], nextId: 1, orders, keepers, out: {}, sizes: { 1: teams.length }, byes: {}, next: {}, bye: null, over: false, champ: null, dirty: true };
    if (room.pk.mode === 'cup') { for (let k = 0; k < teams.length; k += 2) pkNewMatch(room, teams[k], teams[k + 1], 1); }
    else for (const i of teams) pkNewMatch(room, i, CPU, 1);
    for (const m of room.pk.matches) m.wait = room.startAt + 1200;
  }
  if (gameId === 'kart') {
    const track = KART.build(kartLayout(room));
    const teams = TEAMS.slice(0, room.teamCount).map((_, i) => ({ i, driver: kartDriverOf(room, i), d: 0, x: 0, y: 0, a: 0, gauge: 0, charges: 0,
      boostUntil: 0, fin: null, off: false, boosts: 0, posAt: room.startAt, autoAt: 0 })).filter(T => T.driver);
    const grid = kartGrid(track, teams.length);
    teams.forEach((T, k) => Object.assign(T, grid[k]));
    room.kart = { dirty: true, teams, grid: teams.map((T, k) => ({ i: T.i, ...grid[k] })), L: track.L, laps: KART.LAPS, total: track.L * KART.LAPS };
  }
  if (gameId === 'bak') {
    room.bak = { throws: [],
      teams: TEAMS.slice(0, room.teamCount).map((_, i) => ({ i, hits: 0, miss: 0, open: null })) };
  }
  room.endAt = dur ? room.startAt + dur : null;
  for (const p of room.players.values()) {
    Object.assign(p, { score: 0, finishedAt: null, claimAt: null, reaction: null, falseStart: false, stopMs: null, tripAt: 0, trips: 0,
      cur: 0, pops: 0, bdone: 0, pumps: 0, ncall: null, nout: null, popped: false, dead: false, taps: 0, miss: 0, lastThrow: 0, jt: [], jv: null, tdone: 0, surv: 0, ck: [], ckReact: 0, pkG: 0, pkK: 0, pkS: 0, pkF: 0, inGame: isActive(p),
      ud: gameId === 'updown' ? { secret: room.udSecret, lo: 1, hi: 100, hist: [], lockUntil: 0 } : null });
    if (p.conn) sse(p.conn, 'you', youMsg(p));
  }
  toAll(room, 'state', stateMsg(room));
  toHost(room, 'players', playerList(room));

  later(room, COUNTDOWN_MS, () => {
    room.state = 'playing';
    toAll(room, 'state', stateMsg(room));
    if (g.type === 'reaction') {
      later(room, 2000 + Math.random() * 4000, () => {          // 2~6초 랜덤 대기 후 신호
        room.goAt = Date.now();
        toAll(room, 'go', {});
        later(room, 4000, () => endGame(room));
      });
    } else {
      later(room, (room.endAt - room.startAt) + GRACE_MS, () => endGame(room));
      if (gameId === 'tug') tugTick(room);
      if (gameId === 'relay') { for (const T of room.relay.teams) T.legStart = Date.now(); relayTick(room); }
      if (gameId === 'three') { for (const T of room.three.teams) T.legStart = Date.now(); threeTick(room); }
      if (gameId === 'bak') bakTick(room);
      if (gameId === 'pk') pkTick(room);
      if (gameId === 'kart') { for (const T of room.kart.teams) { T.posAt = Date.now(); T.autoAt = Date.now(); } kartTick(room); }
      if (gameId === 'jump') {
        for (const T of room.jr.teams) {          // 모두 줄 안에 들어간 채로 시작 → 바로 줄을 돌려요
          T.ids = [...room.players.values()].filter(p => p.team === T.i && p.inGame).map(p => p.id);
          T.ids.forEach(id => T.inside.add(id));
          T.ropeStart = Date.now() + 1200; T.prevG = T.ropeStart; T.nextG = jrNext(room, T, T.ropeStart);
        }
        room.jr.teams = room.jr.teams.filter(T => T.ids.length);
        room.jr.dirty = true; room.jr.sentAt = 0;   // 줄 시작 시각을 바로 모든 화면에 보내요
        jrTick(room);
      }
    }
  });
  return true;
}

// ---------------- 줄다리기: 팀원 연타 평균 (나간 사람 제외) ----------------
function tugInfo(room) {
  const teams = TEAMS.slice(0, room.teamCount).map((t, i) => {
    const mem = [...room.players.values()].filter(p => p.inGame && p.team === i && !leftGame(p));
    return { i, n: mem.length, avg: mem.length ? Math.round(mem.reduce((s, p) => s + p.score, 0) / mem.length * 10) / 10 : 0 };
  });
  // 매듭은 1등 팀 쪽으로 끌려감: 2등과의 차이만큼 (차이가 TUG_WIN 이면 끝선 도달)
  const order = [...teams].filter(t => t.n > 0).sort((a, b) => b.avg - a.avg);
  const lead = order.length >= 2 ? order[0].avg - order[1].avg : 0;
  const leader = lead > 0 ? order[0].i : null;
  const reach = Math.min(1, lead / TUG_WIN);
  const N = teams.length, ang = i => -Math.PI / 2 + i * 2 * Math.PI / N;         // 첫 팀이 위쪽, 시계 방향
  const knot = leader == null ? { x: 0, y: 0 } : { x: Math.round(Math.cos(ang(leader)) * reach * 1000) / 1000, y: Math.round(Math.sin(ang(leader)) * reach * 1000) / 1000 };
  const pos = N === 2 ? Math.max(-1, Math.min(1, (teams[0].avg - teams[1].avg) / TUG_WIN)) : null;   // 2팀: -1 ~ 1
  return { teams, pos, knot, leader, reach };
}
function tugTick(room) {
  if (room.state !== 'playing' || room.game !== 'tug') return;
  const info = tugInfo(room);
  toAll(room, 'tug', info);
  if (info.reach >= 1) { endSoon(room, 600); return; }   // 매듭이 어느 팀 끝선에 도달 → 그 팀 승리
  later(room, 400, () => tugTick(room));
}

// ---------------- 눈치 게임 ----------------
function nunchiInfo(room) {
  const nn = room.nunchi, list = [...room.players.values()].filter(p => p.inGame);
  const wait = list.filter(p => !p.ncall && !p.nout);
  return { k: nn.k, log: nn.log.slice(-120), safe: list.filter(p => p.ncall).length, out: list.filter(p => p.nout).length,
    left: wait.length,
    // 모든 참가자 카드: [id, 이름, 동물, 색, 상태(0 아직 / 1 세이프 / 2 탈락), 외친 번호] — 들어온 순서 그대로
    ps: list.slice(0, 120).map(p => [p.id, p.name, p.animal, p.hex, p.ncall ? 1 : p.nout ? 2 : 0, p.ncall || p.nout || null]) };
}
function nunchiResolve(room) {
  const nn = room.nunchi, w = nn.win;
  if (!w || room.state !== 'playing') return;
  nn.win = null;
  const ps = w.ids.map(id => room.players.get(id)).filter(Boolean);
  const ok = ps.length === 1;
  ps.forEach(p => { if (ok) { p.ncall = w.k; p.score = 1; } else p.nout = w.k; });
  nn.log.push({ k: w.k, ok, names: ps.map(p => p.name), ids: ps.map(p => p.id) });
  nn.k = w.k + 1;
  room.dirty = true;
  toAll(room, 'nunchi', nunchiInfo(room));
  // 아직 못 외친 사람이 1명 이하면 끝 (마지막 남은 사람이 꼴찌)
  const left = [...room.players.values()].filter(p => p.inGame && isActive(p) && !p.ncall && !p.nout).length;
  if (left <= 1) endSoon(room, 1500);
}

// 순위 기준 (작을수록 상위)
function rankKey(g, p) {
  switch (g.type) {
    case 'count': return -p.score + (g.tieMiss ? Math.min(999, p.miss || 0) / 1000 : 0);   // 가위바위보: 같은 점수면 덜 틀린 사람
    case 'hold': case 'survive': return -p.score;
    case 'bomb': return -(p.score * 1e7 + (p.dead ? Math.min(p.surv || 0, 8e6) : 9e6));     // 많이 끊은 순 → 같으면 끝까지 버틴 사람 → 오래 버틴 사람
    case 'typing': return p.finishedAt != null ? p.finishedAt : 1e9 - p.score;
    case 'catch': return -p.score * 1e6 + (p.ckReact || 0);                              // 많이 잡은 순 → 같으면 빨리 잡은 사람
    case 'balloon': return p.popped ? 1e9 : -p.score;                 // 터지면 탈락 (살아남은 사람 다음)
    case 'nunchi': return p.ncall ? p.ncall : 9000;     // 세이프(작은 번호부터) / 같은 번호를 외친 사람·끝까지 못 외친 사람은 모두 꼴찌
    case 'race': return p.finishedAt != null ? p.finishedAt : 1e9 - p.score;
    case 'reaction': return p.falseStart ? 2e9 : (p.reaction ?? 1e9);
    case 'timing': return p.stopMs == null ? 1e9 : p.score;
  }
  return 0;
}
// 같은 순위로 칠 기록 (잡아잡아: 잡은 횟수가 같으면 공동 순위 · 같은 점수)
// 화면에 보이는 기록이 같으면 같은 순위 · 같은 점수 (예: 둘 다 '12.3초'면 0.01초 차이가 나도 공동)
function tieKey(g, p) {
  if (g.type === 'catch') return -p.score;
  if (g.type === 'nunchi' || g.type === 'balloon') return rankKey(g, p);
  return label(g, p);
}
// 결과 표시 문구
function label(g, p) {
  switch (g.type) {
    case 'count': return `${p.score}${g.unit}` + (g.tieMiss ? ` · 틀림 ${p.miss || 0}번` : '');
    case 'bomb': return p.dead ? `💥 ${p.score}개 해체 · ${((p.surv || 0) / 1000).toFixed(1)}초에 펑!` : `✅ ${p.score}개 해체 · 끝까지 버팀`;
    case 'typing': return p.finishedAt != null ? `⌨️ ${(p.finishedAt / 1000).toFixed(1)}초에 완성` : `${p.tdone || 0} / ${g.lines}문장까지`;
    case 'catch': { const best = (p.ck || []).reduce((m, x, k) => x && x.ok ? k + 1 : m, 0); return `🖐️ ${p.score} / ${g.rounds}번 잡음` + (best ? ` · 최고 ${best}단계` : ''); }
    case 'hold': return `${(p.score / 1000).toFixed(1)}초 유지`;
    case 'survive': return p.dead ? `💥 ${(p.score / 1000).toFixed(1)}초에 길을 벗어남` : `🏁 ${(p.score / 1000).toFixed(1)}초 끝까지 달림`;
    case 'balloon': return p.popped ? `💥 탈락 (${p.cur}번째에 펑)` : `🎈 ${p.score}번 불고 생존`;
    case 'nunchi': return p.ncall ? `✅ ${p.ncall}번 세이프` : p.nout ? `💥 탈락 (${p.nout}번을 같이 외침)` : '💥 탈락 (끝까지 못 외침)';
    case 'race':
      if (p.ud) return p.finishedAt != null ? `${(p.finishedAt / 1000).toFixed(1)}초 · ${p.ud.hist.length}번 만에 정답` : `못 맞힘 (정답 ${p.ud.secret})`;
      return (p.finishedAt != null ? `${(p.finishedAt / 1000).toFixed(2)}초 ${g === GAMES.tap ? '성공' : '완주'}` : `${p.score} / ${g.goal}${g.unit === '칸' || g.unit === '번' ? g.unit : ''}`)
      + (p.trips ? ` · 넘어짐 ${p.trips}번` : '');
    case 'reaction': return p.falseStart ? '부정출발' : p.reaction == null ? '무응답' : `${p.reaction}ms`;
    case 'timing': {
      if (p.stopMs == null) return '무응답';
      const d = p.stopMs - g.target;
      return `${(p.stopMs / 1000).toFixed(2)}초 (${d >= 0 ? '+' : '-'}${(Math.abs(d) / 1000).toFixed(2)})`;
    }
  }
  return '';
}
// 기록이 없는 경우 (종합 대회에서 0점)
function noRecord(g, p) {
  switch (g.type) {
    case 'reaction': return p.falseStart || p.reaction == null;
    case 'timing': return p.stopMs == null;
    case 'nunchi': return !p.ncall;                  // 같이 외친 사람 · 끝까지 못 외친 사람 = 0점
    case 'typing': return p.finishedAt == null;     // 40초 안에 다 못 친 사람 = 0점
    case 'balloon': return p.popped || p.score === 0;
    case 'race': return p.finishedAt == null && p.score === 0;
    case 'relay': case 'bak': case 'jump': case 'three': case 'kart': case 'pk': return false;          // 팀 게임: 팀 순위대로 점수
    default: return p.score === 0;
  }
}
// 팀전 평균에 쓰는 개인 값 + 낮을수록 좋은지 여부
function teamValue(g, p) {
  switch (g.type) {
    case 'count': return p.score;
    case 'balloon': return p.popped ? 0 : p.score;
    case 'hold': case 'survive': return p.score / 1000;
    case 'bomb': case 'catch': return p.score;
    case 'typing': return p.finishedAt != null ? p.finishedAt / 1000 : g.duration / 1000 + (g.lines - (p.tdone || 0)) * 20;   // 못 끝낸 사람: 남은 문장만큼 벌점
    case 'nunchi': return p.ncall ? 1 : 0;
    case 'race': return p.finishedAt != null ? p.finishedAt / 1000 : Math.min(60, (g.duration / 1000) * g.goal / Math.max(p.score, 1));
    case 'reaction': return (!p.falseStart && p.reaction != null) ? p.reaction : 1000;     // 부정출발·무응답은 1초로 계산
    case 'timing': return p.stopMs != null ? p.score / 1000 : 10;                           // 무응답은 오차 10초로 계산
  }
  return 0;
}
const lowerBetter = g => ['race', 'reaction', 'timing', 'typing'].includes(g.type);
function teamLabel(g, v) {
  switch (g.type) {
    case 'count': return `평균 ${v.toFixed(1)}${g.unit}`;
    case 'hold': return `평균 ${v.toFixed(1)}초 유지`;
    case 'survive': return `평균 ${v.toFixed(1)}초 달림`;
    case 'bomb': return `평균 ${v.toFixed(1)}개 해체`;
    case 'catch': return `평균 ${v.toFixed(1)}번 잡음`;
    case 'typing': return `평균 ${v.toFixed(1)}초`;
    case 'balloon': return `평균 ${v.toFixed(1)}번 (터지면 0)`;
    case 'nunchi': return `성공 ${Math.round(v * 100)}%`;
    case 'race': return `평균 ${v.toFixed(2)}초`;
    case 'reaction': return `평균 ${Math.round(v)}ms`;
    case 'timing': return `평균 오차 ${v.toFixed(2)}초`;
  }
  return '';
}
function withRanks(list, keyOf) {       // 같은 기록은 같은 순위
  let prevKey = null, prevRank = 0;
  return list.map((x, i) => {
    const k = keyOf(x), rank = k === prevKey ? prevRank : i + 1;
    prevKey = k; prevRank = rank;
    return { x, rank };
  });
}

function endGame(room) {
  if (room.state !== 'playing') return;
  if (room.nunchi && room.nunchi.win) nunchiResolve(room);   // 판정 중이던 번호는 마저 판정
  clearTimers(room);
  room.state = 'result';
  const g = GAMES[room.game];
  if (g.type === 'relay' || g.type === 'bak' || g.type === 'jump') { teamGameResults(room, g); return; }
  if (g.type === 'three') { threeResults(room, g); return; }
  if (g.type === 'kart') { kartResults(room, g); return; }
  if (g.type === 'pk') { pkResults(room, g); return; }
  const sorted = [...room.players.values()].filter(p => p.inGame).sort((a, b) => rankKey(g, a) - rankKey(g, b));
  room.results = withRanks(sorted, p => tieKey(g, p)).map(({ x: p, rank }) =>
    ({ id: p.id, name: p.name, ...look(p), rank, score: p.score, label: label(g, p) }));

  // 팀전: 팀원 기록의 평균으로 팀 순위
  room.teamResults = null;
  if (room.mode === 'team') {
    const teams = TEAMS.slice(0, room.teamCount).map((t, i) => {
      const members = sorted.filter(p => p.team === i && !leftGame(p));     // 중간에 나간 사람은 평균에서 제외
      if (!members.length) return null;
      const avg = members.reduce((s, p) => s + teamValue(g, p), 0) / members.length;
      const best = members[0];
      return { i, n: teamName(room, i), c: t.c, e: t.e, avg: Math.round(avg * 1000) / 1000, label: teamLabel(g, avg), members: members.length, zero: members.every(p => noRecord(g, p)),
        mvp: { name: best.name, animal: best.animal, hex: best.hex, label: label(g, best) } };
    }).filter(Boolean).sort((a, b) => lowerBetter(g) ? a.avg - b.avg : b.avg - a.avg);
    room.teamResults = withRanks(teams, t => t.label).map(({ x, rank }) => ({ ...x, rank }));   // 보이는 기록이 같으면 공동
  }
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}

// 2인3각: 팀 순위 = 도착 시간 (못 들어오면 간 거리) · 개인 = 팀 순위 → 우리 짝 구간 기록
function threeResults(room, g) {
  const H = room.three, tot = T => T.legs.reduce((a, b) => a + b, 0) || 1;
  const val = T => T.fin != null ? T.fin : 1e9 - T.sum / tot(T) * 1e6;
  const ranked = withRanks([...H.teams].sort((a, b) => val(a) - val(b)), val);
  const trank = new Map(ranked.map(({ x, rank }) => [x.i, rank]));
  const legOf = p => { const T = H.teams.find(x => x.i === p.team); if (!T) return null;
    const k = T.pairs.findIndex(pr => pr.includes(p.id)); return k < 0 ? null : { T, k, lt: T.legTimes[k] }; };
  const pval = p => { const L = legOf(p); return L && L.lt != null ? L.lt / Math.max(1, L.T.legs[L.k]) : 1e6 - p.score; };
  const plabel = p => {
    const L = legOf(p); if (!L) return '차례가 안 왔어요';
    const pr = L.T.pairs[L.k], mate = room.players.get(pr[0] === p.id ? pr[1] : pr[0]);
    const with_ = mate && mate.id !== p.id ? ` · 짝 ${mate.name}` : ' · 혼자 달림';
    if (L.lt != null) return `${L.k + 1}조 구간 ${(L.lt / 1000).toFixed(1)}초${with_}`;
    if (leftGame(p)) return '중간에 나갔어요';
    return (p.score ? `${p.score}걸음 (달리는 중)` : '차례가 안 왔어요') + with_;
  };
  const sorted = [...room.players.values()].filter(p => p.inGame)
    .sort((a, b) => (trank.get(a.team) ?? 99) - (trank.get(b.team) ?? 99) || pval(a) - pval(b));
  room.results = withRanks(sorted, p => (trank.get(p.team) ?? 99) * 1e9 + pval(p)).map(({ x: p, rank }) =>
    ({ id: p.id, name: p.name, ...look(p), rank, score: p.score, label: plabel(p) }));
  room.teamResults = ranked.map(({ x: T, rank }) => {
    const mem = sorted.filter(p => p.team === T.i), best = [...mem].sort((a, b) => pval(a) - pval(b))[0];
    return { i: T.i, n: teamName(room, T.i), c: TEAMS[T.i].c, e: TEAMS[T.i].e, avg: val(T), rank, members: mem.length,
      label: T.fin != null ? `${(T.fin / 1000).toFixed(2)}초 완주` : `${Math.round(T.sum / tot(T) * 100)}% 지점 (${T.idx + 1}조)`,
      mvp: best ? { name: best.name, animal: best.animal, hex: best.hex, label: plabel(best) } : null };
  });
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}

// 이어달리기·박 터트리기: 팀 기록으로 팀 순위, 개인은 팀 순위 → 팀 안에서 기여도 순
function teamGameResults(room, g) {
  const relay = g.type === 'relay', jump = g.type === 'jump';
  if (jump) return jumpResults(room, g);
  const teamsSrc = relay ? room.relay.teams : room.bak.teams.filter(T => relayMembersAny(room, T.i));
  const B = room.bak;
  const val = T => relay ? (T.fin != null ? T.fin : 1e9 - T.sum / T.legs.reduce((a, b) => a + b, 0) * 1e6)
                         : (T.open != null ? T.open : 1e9 - T.hits * 1000 + T.miss * 0.001);
  const tlabel = T => relay
    ? (T.fin != null ? `${(T.fin / 1000).toFixed(2)}초 완주` : `${Math.round(T.sum / T.legs.reduce((a, b) => a + b, 0) * 100)}% 지점 (${T.idx + 1}번 주자)`)
    : (T.open != null ? `${(T.open / 1000).toFixed(1)}초에 박 열림! 🎊` : `${T.hits} / ${bakTarget(room, T.i)}번 맞힘`);
  const ranked = withRanks([...teamsSrc].sort((a, b) => val(a) - val(b)), val);
  const trank = new Map(ranked.map(({ x, rank }) => [x.i, rank]));
  const pval = p => {                       // 팀 안 순위: 이어달리기 = 구간 기록(빠를수록), 박 = 맞힌 수
    if (relay) { const T = room.relay.teams.find(x => x.i === p.team); const lt = T && T.legTimes[p.id];
      return lt != null ? lt / Math.max(1, T.order.reduce((s, id, k) => s + (id === p.id && k < T.idx ? T.legs[k] : 0), 0) || g.leg) : 1e6 - p.score; }
    return -(p.score * 100) + (p.miss || 0);
  };
  const plabel = p => {
    if (relay) { const T = room.relay.teams.find(x => x.i === p.team); const lt = T && T.legTimes[p.id];
      if (lt != null) return `구간 ${(lt / 1000).toFixed(1)}초`;
      if (leftGame(p)) return `중간에 나갔어요${p.score ? ` (${p.score}번)` : ''}`;
      return p.score ? `${p.score}번 누름 (달리는 중)` : '차례가 안 왔어요'; }
    return `${p.score}번 맞힘${p.miss ? ` · 빗나감 ${p.miss}` : ''}`;
  };
  const sorted = [...room.players.values()].filter(p => p.inGame)
    .sort((a, b) => (trank.get(a.team) ?? 99) - (trank.get(b.team) ?? 99) || pval(a) - pval(b));
  room.results = withRanks(sorted, p => (trank.get(p.team) ?? 99) * 1e9 + pval(p)).map(({ x: p, rank }) =>
    ({ id: p.id, name: p.name, ...look(p), rank, score: p.score, label: plabel(p) }));
  room.teamResults = ranked.map(({ x: T, rank }) => {
    const mem = sorted.filter(p => p.team === T.i);
    const best = [...mem].sort((a, b) => pval(a) - pval(b))[0];
    return { i: T.i, n: teamName(room, T.i), c: TEAMS[T.i].c, e: TEAMS[T.i].e, avg: val(T), label: tlabel(T), members: mem.length, rank,
      mvp: best ? { name: best.name, animal: best.animal, hex: best.hex, label: plabel(best) } : null };
  });
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}

function jumpResults(room, g) {
  const teams = room.jr.teams;
  const val = T => -(T.count * 1000 + T.best);
  const ranked = withRanks([...teams].sort((a, b) => val(a) - val(b)), val);
  const trank = new Map(ranked.map(({ x, rank }) => [x.i, rank]));
  const sorted = [...room.players.values()].filter(p => p.inGame)
    .sort((a, b) => (trank.get(a.team) ?? 99) - (trank.get(b.team) ?? 99) || (a.miss || 0) - (b.miss || 0));
  room.results = withRanks(sorted, p => (trank.get(p.team) ?? 99) * 1000 + (p.miss || 0)).map(({ x: p, rank }) =>
    ({ id: p.id, name: p.name, ...look(p), rank, score: p.score, label: p.miss ? `걸린 횟수 ${p.miss}번` : '한 번도 안 걸림 👍' }));
  room.teamResults = ranked.map(({ x: T, rank }) => {
    const mem = sorted.filter(p => p.team === T.i), best = mem[0];
    return { i: T.i, n: teamName(room, T.i), c: TEAMS[T.i].c, e: TEAMS[T.i].e, avg: T.count, label: `${T.count}번 넘음 (최고 연속 ${T.best}번)`, members: mem.length, rank,
      mvp: best ? { name: best.name, animal: best.animal, hex: best.hex, label: best.miss ? `걸린 횟수 ${best.miss}번` : '한 번도 안 걸림' } : null };
  });
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}

function backToLobby(room) {
  clearTimers(room);
  Object.assign(room, { state: 'lobby', game: null, results: null, teamResults: null, zones: null,
    startAt: null, endAt: null, goAt: null, tour: null });
  for (const p of room.players.values()) p.inGame = false;
  toAll(room, 'state', stateMsg(room));
  toHost(room, 'players', playerList(room));
}

// ---------------- 종합 대회 (여러 종목 연속, 순위별 점수 합산) ----------------
// 게임 설명 화면: 진행자가 '시작'을 누르기 전까지 모두에게 게임 방법을 보여줌
function showIntro(room, gameId) {
  if (!GAMES[gameId]) return false;
  if (GAMES[gameId].teamOnly && room.mode !== 'team') return false;
  clearTimers(room);
  Object.assign(room, { state: 'intro', game: gameId, results: null, teamResults: null, zones: null,
    startAt: null, endAt: null, goAt: null, endingSoon: false });
  toAll(room, 'state', stateMsg(room));
  return true;
}
function startTour(room, games, random, skipIntro) {
  let order = (Array.isArray(games) ? games : GAME_ORDER).filter((g, i, a) => GAMES[g] && a.indexOf(g) === i && (!GAMES[g].teamOnly || room.mode === 'team'));
  if (!order.length) return false;
  if (random) {                           // 순서 랜덤 (섞기)
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  }
  room.tour = { order, idx: 0, totals: new Map(), teamTotals: new Map(), done: false, random: !!random };
  return skipIntro ? startGame(room, order[0]) : showIntro(room, order[0]);
}
// 이번 판 점수: 참가 인원(팀전은 팀 수)이 N이면 1위 N점, 2위 N-1점 ... 꼴찌 1점. 기록 없음은 0점
function addTourPoints(room, sorted) {
  const t = room.tour, g = GAMES[room.game], n = sorted.length;
  room.results.forEach((r, i) => {
    const p = sorted[i];
    const pts = noRecord(g, p) ? 0 : n - r.rank + 1;
    r.points = pts;
    let e = t.totals.get(p.id);
    if (!e) { e = { id: p.id, total: 0, per: [] }; t.totals.set(p.id, e); }
    Object.assign(e, { name: p.name, ...look(p) }); e.total += pts; e.per[t.idx] = pts;
  });
  t.standings = rankStandings(t.totals);
  if (room.teamResults) {
    const tn = room.teamResults.length;
    for (const tr of room.teamResults) {
      tr.points = tr.zero ? 0 : tn - tr.rank + 1;          // 팀원 모두 기록이 없으면 (예: 눈치 게임에서 아무도 못 외침) 0점
      let e = t.teamTotals.get(tr.i);
      if (!e) { e = { i: tr.i, n: tr.n, c: tr.c, e: tr.e, total: 0, per: [] }; t.teamTotals.set(tr.i, e); }
      e.n = tr.n;
      e.total += tr.points; e.per[t.idx] = tr.points;
    }
    t.teamStandings = rankStandings(t.teamTotals);
  }
}
function rankStandings(map) {
  const list = [...map.values()].sort((a, b) => b.total - a.total);
  // 최종 순위: 같은 점수는 공동 순위, 다음 점수는 바로 다음 순위 (예: 1위, 공동 2위 2명, 3위) → 시상대 3위가 비지 않아요
  let prev = null, rank = 0;
  return list.map(x => { if (x.total !== prev) { rank++; prev = x.total; } return { ...x, rank }; });
}
function tourInfo(room) {
  const t = room.tour;
  if (!t) return null;
  return {
    idx: t.idx, count: t.order.length, order: t.order.map(g => GAMES[g].name),
    last: t.idx >= t.order.length - 1, done: t.done, random: t.random, keys: t.order, standings: t.standings || [], teamStandings: t.teamStandings || null,
  };
}
function nextTourGame(room, skipIntro) {
  const t = room.tour;
  if (!t || room.state !== 'result') return false;
  if (t.idx < t.order.length - 1) { t.idx++; return skipIntro ? startGame(room, t.order[t.idx]) : showIntro(room, t.order[t.idx]); }
  t.done = true;                          // 마지막 게임까지 끝 → 최종 결과
  room.state = 'final'; room.finalAt = Date.now();     // 최종 발표 시작 시각 (진행자·폰 연출을 같은 시간에 맞춤)
  room.results = null; room.teamResults = null;
  toAll(room, 'state', stateMsg(room));
  return true;
}

// ---------------- 입력 처리 ----------------
function handleInput(room, p, body) {
  if (room.state !== 'playing' || !p.inGame) return;
  const now = Date.now();
  const g = GAMES[room.game];

  if (g.type === 'three') {               // 2인3각: 둘 다 왼발·오른발 버튼 · 묶은 발 → 바깥 발 순서로 둘이 같이 (0.35초 안에) 눌러야 한 걸음
    const H = room.three, T = H && H.teams.find(x => x.i === p.team);
    if (!T || T.fin != null || body.kind !== 'leg' || now < room.startAt) return;
    const pr = T.pairs[T.idx]; if (!pr.includes(p.id)) return;
    const foot = body.foot === 'R' ? 'R' : 'L', solo = pr[0] === pr[1];
    const t = Math.max(now - 800, Math.min(now + 150, Number(body.t) || now));   // 폰에서 누른 시각 (인터넷 지연 차이를 줄여요)
    if (now < T.stun) return;
    const trip = () => { T.stun = now + g.stun; T.pend = { L: null, R: null }; T.trip = { id: p.id, at: now }; p.trips = (p.trips || 0) + 1; H.dirty = true; };
    const step = () => {
      T.taps++; T.sum++; T.lastStep = now; T.pend = { L: null, R: null }; T.next = T.next === 'in' ? 'out' : 'in';
      for (const id of new Set(pr)) { const q = room.players.get(id); if (q) q.score++; }
      if (T.taps >= T.legs[T.idx]) {        // 다음 짝에게 바통
        T.legTimes[T.idx] = now - T.legStart; T.idx++; T.taps = 0; T.legStart = now; T.next = 'in';
        if (T.idx >= T.pairs.length) { T.fin = now - room.startAt; if (H.teams.every(x => x.fin != null)) endSoon(room, 2000); }
      }
      H.dirty = true;
    };
    if (solo) {                             // 혼자: 왼발·오른발을 번갈아 (같은 발 두 번 = 넘어짐)
      if (T.lastFoot === foot && now - T.lastStep < 1500) return trip();
      if (now - T.lastStep < 240) return;
      T.lastFoot = foot; return step();
    }
    const side = pr[0] === p.id ? 'L' : 'R', other = side === 'L' ? 'R' : 'L';
    const grp = (side === 'L') === (foot === 'R') ? 'in' : 'out';          // 왼쪽 사람 오른발·오른쪽 사람 왼발 = 묶은 발
    if (grp !== (T.next || 'in')) return trip();                          // 순서가 틀린 발 → 엇박자! 넘어짐
    if (T.pend[side] != null && t - T.pend[side] < g.win && T.pend[other] == null) return trip();   // 짝을 안 기다리고 또 누름
    if (T.pend[other] != null && Math.abs(t - T.pend[other]) <= g.win && now - T.lastStep >= g.minGap) return step();   // 같이 눌렀다 → 한 걸음!
    T.pend[side] = t; H.dirty = true;
    const mate = room.players.get(pr[side === 'L' ? 1 : 0]);
    if (mate && mate.bot && !p.bot) later(room, 60 + Math.random() * 170, () => botLeg(room, mate));   // 짝이 컴퓨터면 따라 눌러요
    return;
  }
  if (g.type === 'relay') {               // 지금 달리는 주자만 셀 수 있음
    const T = room.relay && room.relay.teams.find(x => x.i === p.team);
    if (!T || T.fin != null || T.order[T.idx] !== p.id || (body.kind !== 'relay' && body.kind !== 'baton')) return;
    const n = Math.max(0, Math.min(40, Math.floor(Number(body.n) || 0)));
    const cap = Math.floor((now - T.legStart) / 1000 * g.maxPerSec) + g.maxPerSec - T.taps;
    const need = T.legs[T.idx] - T.taps;
    const add = Math.max(0, Math.min(n, cap, need));
    T.taps += add; T.sum += add; p.score += add;
    if (T.taps >= T.legs[T.idx]) {
      if (T.idx + 1 >= T.order.length) relayPass(room, T, now);      // 마지막 주자는 도착하면 바로 끝
      else if (!T.baton) T.baton = now;                               // 도착! → 주자가 '바톤 터치'를 눌러야 다음 주자가 달려요
      if (body.kind === 'baton' && T.baton) relayPass(room, T, now);
    }
    room.relay.dirty = true;
    return;
  }
  if (g.type === 'pk') {
    if (body.kind !== 'pk' || !room.pk) return;
    const z = Math.floor(Number(body.z)); if (!(z >= 1 && z <= 6)) return;
    const m = room.pk.matches.find(x => x.id === Number(body.m) && !x.done && x.kick && x.kick.phase === 'aim'); if (!m) return;
    const k = m.kick;
    if (k.both) { if (p.bot) return; if (k.kz == null) k.kz = z; else if (k.gz == null) k.gz = z; else return; room.pk.dirty = true; return; }   // 테스트: 한 사람이 찰 곳 → 막을 곳
    if (k.kicker === p.id && k.kz == null) k.kz = z;          // 키커: 찰 곳
    else if (k.keeper === p.id && k.gz == null) k.gz = z;     // 골키퍼: 막을 곳
    else return;
    room.pk.dirty = true; return;
  }
  if (g.type === 'kart') {
    const K = room.kart, T = K && K.teams.find(x => x.i === p.team), now = Date.now();
    if (!T || T.fin != null || now < room.startAt) return;
    if (body.kind === 'kpos' && p.id === T.driver) {                      // 운전수 폰이 보내는 카트 위치
      const d = Number(body.d), x = Number(body.x), y = Number(body.y), a = Number(body.a);
      if (![d, x, y, a].every(Number.isFinite)) return;
      let pt = Number(body.t); pt = Number.isFinite(pt) ? Math.min(now, Math.max(now - 3000, pt)) : now;   // 운전수 폰에서 보낸 시각 (다른 화면이 부드럽게 이어 그리게)
      if (Number.isFinite(Number(body.t)) && pt <= (T.pt || 0)) return;   // 늦게 도착한 옛날 위치는 버려요 (뒤로 튀지 않게)
      T.pt = pt > (T.pt || 0) ? pt : (T.pt || 0) + 1;
      const el = Math.max(0.05, (now - (T.posAt || room.startAt)) / 1000);
      T.d = Math.max(T.d, Math.min(d, T.d + KART.CAR.vboost * 1.3 * el + 4)); T.posAt = now;   // 부스터 속도보다 빠르게는 못 가요
      T.x = x; T.y = y; T.a = a; T.off = !!body.off;
      if (T.d >= K.total - 1.5) { T.d = K.total;   // 반올림 오차까지 (도착했는데 안 끝나는 일 없게)
        T.fin = now - room.startAt; if (K.teams.every(x => x.fin != null)) endSoon(room, 2500); }
      K.dirty = true; return;
    }
    if (body.kind === 'kboost' && p.id === T.driver) {                    // 부스터 쓰기
      if (T.charges > 0 && now >= T.boostUntil) { T.charges--; T.boostUntil = now + g.boostMs; T.boosts++; K.dirty = true; K.sentAt = 0; toAll(room, 'kart', kartInfo(room)); }
      return;
    }
    if (body.kind === 'ktap' && p.id !== T.driver) {                      // 팀원 연타 (누적 횟수)
      const c = Math.floor(Number(body.c)); if (!Number.isFinite(c) || c <= p.score) return;
      const el = (now - (p.lastTapAt || room.startAt)) / 1000, add = Math.min(c - p.score, Math.ceil(g.maxPerSec * el) + 2);
      p.score += add; p.lastTapAt = now;
      kartAdd(T, add / kartNeed(room, T));                             // 팀원 수 × 20번 = 부스터 1개
      K.dirty = true; room.dirty = true;
    }
    return;
  }
  if (g.type === 'jump') {
    const T = room.jr && room.jr.teams.find(x => x.i === p.team);
    if (!T) return;
    if (body.kind === 'jin') { if (T.st === 'enter' && !T.inside.has(p.id)) { T.inside.add(p.id); room.jr.dirty = true; } return; }
    if (body.kind === 'jres') {                // 폰이 줄이 지나간 순간 스스로 판정한 결과 (화면에 보인 그대로 → 바로 멈출 수 있게)
      const gg = Number(body.g), s = String(body.s);
      if (T.st === 'run' && Number.isFinite(gg) && ['ok', 'none', 'early'].includes(s) && Math.abs(gg - T.nextG) < 40) p.jv = { g: gg, s };
      return;
    }
    if (body.kind !== 'jump' || T.st !== 'run') return;
    const t = Math.round(Number(body.t));
    const last = p.jt.length ? p.jt[p.jt.length - 1] : 0;
    if (!Number.isFinite(t) || t < now - 3000 || t > now + 1000 || t - last < 440) return;   // 이상한 시각은 무시 · 공중에 떠 있는 동안(점프 0.47초) 또 누른 건 무시
    p.jt.push(t); if (p.jt.length > 40) p.jt.splice(0, p.jt.length - 40);
    room.jr.dirty = true;
    // 팀원 폰과 진행자 화면에 바로 알려요 (기다리지 않고) → 다른 사람 점프도 내 화면에서 거의 동시에 보여요
    const jj = { i: p.id, t, k: T.i };
    for (const q of room.players.values()) if (q.conn && q.team === p.team && q.id !== p.id) sse(q.conn, 'jj', jj);
    toHost(room, 'jj', jj);
    return;
  }
  if (g.type === 'survive') {             // 달려달려: 폰이 버틴 시간을 알려줌 (길을 벗어나면 끝)
    if (body.kind !== 'run' || p.dead) return;
    const el2 = Math.max(0, Math.min(now, room.endAt) - room.startAt);
    p.score = Math.max(p.score, Math.min(Math.round(Number(body.ms) || 0), el2 + 500, g.duration));
    if (body.dead) {
      p.dead = true;
      const alive = [...room.players.values()].some(q => q.inGame && isActive(q) && !q.dead);
      if (!alive) endSoon(room, 1500);
    }
    room.dirty = true;
    return;
  }
  if (g.type === 'bak') {                 // 콩주머니 던지기 (맞음/빗나감은 폰에서 타이밍으로 판정)
    const B = room.bak, T = B && B.teams.find(x => x.i === p.team);
    if (!T || T.open != null || body.kind !== 'bak' || now - (p.lastThrow || 0) < g.cool) return;
    p.lastThrow = now;
    const hit = !!body.hit;
    if (hit) { T.hits++; p.score++; } else { T.miss++; p.miss = (p.miss || 0) + 1; }
    B.throws.push({ t: T.i, h: hit ? 1 : 0, d: Number(body.d) < 0 ? -1 : 1, a: p.animal, c: p.hex, id: p.id });
    bakCheckOpen(room);
    return;
  }

  if (g.type === 'reaction') {
    if (p.reaction != null || p.falseStart) return;
    const ms = Math.round(Number(body.ms));
    if (body.kind === 'react' && room.goAt && ms >= 100 && ms <= 3000) p.reaction = ms;
    else p.falseStart = true;
    room.dirty = true;
    const waiting = [...room.players.values()].some(q => q.inGame && isActive(q) && q.reaction == null && !q.falseStart);
    if (!waiting && room.goAt) endSoon(room, 800);
    return;
  }

  if (g.type === 'timing') {            // 10초 맞추기: 폰에서 잰 시간 (한 번만)
    const ms = Math.round(Number(body.ms));
    if (body.kind !== 'stop' || p.stopMs != null || !(ms >= 300 && ms <= g.duration + 500)) return;
    p.stopMs = ms; p.score = Math.abs(ms - g.target);
    room.dirty = true;
    const waiting = [...room.players.values()].some(q => q.inGame && isActive(q) && q.stopMs == null);
    if (!waiting) endSoon(room, 800);
    return;
  }

  if (now < room.startAt - 500 || now > room.endAt + GRACE_MS) return;
  const el = Math.max(0, Math.min(now, room.endAt) - room.startAt);

  if (g.type === 'nunchi') {            // 눈치: 서버가 받은 순서로 판정 (0.5초 안에 같은 번호 = 동시)
    if (body.kind !== 'call' || p.ncall || p.nout || now < room.startAt) return;
    const nn = room.nunchi;
    if (nn.win) { if (!nn.win.ids.includes(p.id)) nn.win.ids.push(p.id); return; }
    if (Number(body.k) && Number(body.k) < nn.k) { p.late = nn.k; return; }   // 이미 지나간 번호 (늦게 도착) → 무시
    nn.win = { k: nn.k, ids: [p.id] };
    later(room, NUNCHI_WINDOW, () => nunchiResolve(room));
    return;
  }

  if (g.type === 'typing') {            // 타자왕: 끝낸 문장 수 + 지금 문장에서 맞게 친 글자 수
    if (body.kind !== 'type' || p.finishedAt != null || now < room.startAt) return;
    const L = room.typeLines || [], done = Math.max(0, Math.min(L.length, Math.floor(Number(body.done) || 0)));
    const total = L.reduce((a, x) => a + x.t.length, 0);
    if (done >= L.length && el < total * 40) return;                     // 사람이 칠 수 없을 만큼 빠른 완성 (1초에 25글자 넘게) → 무시
    const chars = done < L.length ? Math.max(0, Math.min(L[done].t.length, Math.floor(Number(body.chars) || 0))) : 0;
    p.tdone = Math.max(p.tdone || 0, done); p.score = Math.max(p.score, done * 1000 + chars);
    if (done >= L.length && L.length) {
      const at = Number(body.at);
      p.finishedAt = Math.round(Number.isFinite(at) ? Math.min(Math.max(at, total * 40), el) : el);   // 폰에서 잰 시간 (말도 안 되게 빠른 기록은 막음)
      const allDone = [...room.players.values()].every(q => !q.inGame || !isActive(q) || q.finishedAt != null);
      if (allDone) endSoon(room, 1500);
    }
    room.dirty = true;
    return;
  }
  if (g.type === 'catch') {             // 잡아잡아: 잡은 시각을 받아서 서버가 같은 계산으로 판정 (단계마다 한 번만)
    const k = Math.floor(Number(body.k)), R = room.ckRounds && room.ckRounds[k], t = Number(body.t);
    if (body.kind !== 'catch' || !R || !Number.isFinite(t) || (p.ck[k] !== undefined && p.ck[k] !== null)) return;
    // 누른 시각(t)은 폰이 보낸 서버 기준 시각 · 인터넷이 느리면 늦게 도착하니 4초까지는 기다려 줘요 (미래 시각은 안 됨)
    if (t > now + 500 || t < now - 4000 || t < room.startAt + R.at - 300) return;
    const sec = (Math.min(t, now + 500) - room.startAt - R.drop) / 1000;   // 떨어지기 시작한 뒤 몇 초에 눌렀나
    const [t1, t2] = ckWin(R.L, R.G, R.EG), ok = sec >= t1 && sec <= t2;
    p.ck[k] = { ok, sec };
    if (ok) { p.score++; p.ckReact = (p.ckReact || 0) + Math.max(0, Math.round((sec - t1) * 1000)); }
    room.dirty = true;
    return;
  }
  if (g.type === 'bomb') {              // 폭탄 해체: 끊은 선 수 (초당 상한), 터지면 끝
    if (body.kind !== 'bomb' || p.dead || now < room.startAt) return;
    const cap = Math.floor((el / 1000) * g.maxPerSec) + g.maxPerSec;
    p.score = Math.max(p.score, Math.min(Math.floor(Number(body.n) || 0), cap));
    if (body.dead) {
      p.dead = true; p.surv = Math.max(0, Math.min(Math.round(Number(body.ms) || el), el + 500));
      const alive = [...room.players.values()].some(q => q.inGame && isActive(q) && !q.dead);
      if (!alive) endSoon(room, 1500);
    }
    room.dirty = true;
    return;
  }
  if (body.kind === 'miss' && g.tieMiss) { p.miss = (p.miss || 0) + 1; room.dirty = true; return; }   // 가위바위보: 틀린 횟수

  if (g.type === 'balloon') {           // 풍선: 불어 넣은 횟수 (초당 상한 검사), 터지면 탈락
    if (body.kind !== 'balloon' || p.popped) return;
    const pumps = Math.floor(Number(body.pumps) || 0);
    const cap = Math.floor((el / 1000) * g.maxPerSec) + g.maxPerSec;
    if (pumps < (p.pumps || 0) || pumps > cap) return;
    p.pumps = p.cur = pumps;
    if (body.popped) { p.popped = true; p.pops = 1; p.score = 0; }
    else p.score = pumps;
    room.dirty = true;
    const alive = [...room.players.values()].some(q => q.inGame && isActive(q) && !q.popped);
    if (!alive) endSoon(room, 1200);       // 모두 터졌으면 바로 끝
    return;
  }

  if (room.game === 'updown') {         // 업다운: 정답은 서버만 앎 · 틀리면 2초 잠금
    const u = p.ud, n = Math.floor(Number(body.n));
    if (body.kind !== 'guess' || !u || p.finishedAt != null || now < room.startAt) return;
    if (!(n >= 1 && n <= 100)) { p.reply = { bad: true }; return; }
    if (now < u.lockUntil) { p.reply = { locked: u.lockUntil - now }; return; }
    const h = n === u.secret ? 'ok' : n < u.secret ? 'up' : 'down';
    u.hist.push({ n, h });
    if (h === 'up') u.lo = Math.max(u.lo, n + 1);
    if (h === 'down') u.hi = Math.min(u.hi, n - 1);
    if (h === 'ok') { u.lo = u.hi = n; p.finishedAt = el; p.score = g.goal; }
    else { u.lockUntil = now + g.lock; p.score = Math.max(0, g.goal - (u.hi - u.lo + 1)); }   // 범위가 좁을수록 진행도 ↑
    p.reply = { h, n, lo: u.lo, hi: u.hi, lockMs: h === 'ok' ? 0 : g.lock, tries: u.hist.length };
    room.dirty = true;
    if (h === 'ok') {
      const allDone = [...room.players.values()].every(q => !q.inGame || !isActive(q) || q.finishedAt != null);
      if (allDone) endSoon(room, 1200);
    }
    return;
  }
  if (body.kind === 'trip') {           // 허들에 걸려 넘어짐 (진행자 화면에 표시)
    if (now - (p.tripAt || 0) > 800) { p.tripAt = now; p.trips = (p.trips || 0) + 1; room.dirty = true; }
    return;
  }
  const elapsed = Math.max(0, Math.min(now, room.endAt) - room.startAt);

  if (g.type === 'hold') {              // 게이지: 구역 안에 있었던 누적 시간(ms). 지난 시간보다 길 수는 없음
    const ms = Math.round(Number(body.ms));
    if (body.kind !== 'hold' || !Number.isFinite(ms)) return;
    p.score = Math.max(p.score, Math.min(ms, elapsed + 300));
    room.dirty = true;
    return;
  }

  // 횟수형 (흔들기/연타/문질문질/색깔): 묶어 보낸 횟수(n)를 누적. 초당 최대치로 상한을 둬서 조작 방지
  const n = Math.max(0, Math.min(60, Math.floor(Number(body.n) || 0)));
  if (!n || p.finishedAt != null) return;
  const cap = Math.floor((elapsed / 1000) * g.maxPerSec) + g.maxPerSec;
  p.score = Math.max(p.score, Math.min(p.score + n, cap));
  if (Number.isFinite(Number(body.at)) && body.at !== null) p.claimAt = Number(body.at); // 순서가 뒤바뀌어 도착해도 기억
  if (g.type === 'race' && p.score >= g.goal) {
    p.score = g.goal;
    // 폰에서 잰 완주 시간을 우선 사용 (통신 지연 차이로 억울하지 않게). 단, 물리적으로 불가능한 기록은 막는다
    const minAt = ((g.goal - g.maxPerSec) / g.maxPerSec) * 1000;
    const at = p.claimAt;
    p.finishedAt = Math.round(Number.isFinite(at) ? Math.min(Math.max(at, minAt), elapsed) : elapsed);
    const allDone = [...room.players.values()].every(q => !q.inGame || !isActive(q) || q.finishedAt != null);
    if (allDone) endSoon(room, 1500);
  }
  room.dirty = true;
}

// 진행 중 점수를 진행자 화면으로 전송 (인원이 많으면 0.3초마다)
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (!room.dirty || room.state !== 'playing') continue;
    const gap = room.players.size > 50 ? 300 : 150;
    if (now - (room.lastScores || 0) < gap) continue;
    room.dirty = false; room.lastScores = now;
    toHost(room, 'scores', scoreList(room));
  }
}, 150);

// 튕긴 폰 정리: 살아 있다는 신호가 20초 넘게 없으면 연결이 끊긴 걸로 봐요 (게임에서 기다리지 않게)
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let changed = false;
    for (const p of room.players.values()) {
      if (p.conn && p.hb && now - p.hb > 20000) { const c = p.conn; p.conn = null; p.lastSeen = p.hb; try { c.end(); } catch (_) {} changed = true; }
    }
    if (changed) { toHost(room, 'players', playerList(room)); if (room.state === 'playing') room.dirty = true; }
  }
}, 4000);

// 오래된 방 / 오래 나가 있는 참가자 정리
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.hosts.size === 0 && now - room.lastActive > 6 * 3600e3) { clearTimers(room); rooms.delete(code); continue; }
    if (room.state === 'lobby') {
      let changed = false;
      for (const [id, p] of room.players) if (!p.conn && now - p.lastSeen > 10 * 60e3) { room.players.delete(id); changed = true; }
      if (changed) toHost(room, 'players', playerList(room));
    }
  }
}, 30e3);

// ---------------- 관리자로 혼자 테스트: 설정 · 컴퓨터 참가자 ----------------
function testCfg(t) {
  return { bots: Math.max(0, Math.min(19, Math.floor(Number(t && t.bots) || 0))), kartFull: !!(t && t.kartFull), pkBoth: !!(t && t.pkBoth) };
}
function botsSync(room) {                    // 컴퓨터 수 맞추기 (대기실에서만)
  const bots = [...room.players.values()].filter(p => p.bot), want = room.test ? room.test.bots : 0;
  for (const b of bots.slice(want)) room.players.delete(b.id);
  for (let k = bots.length; k < want; k++) {
    const used = new Set([...room.players.values()].filter(p => p.bot).map(p => p.name));
    let n = 1; while (used.has('컴퓨터' + n)) n++;
    const pl = { id: 'bot' + crypto.randomBytes(6).toString('hex'), name: '컴퓨터' + n, bot: true, animal: -1, color: null, team: null, hex: '#888',
      conn: null, lastSeen: Date.now(), score: 0, finishedAt: null, reaction: null, falseStart: false, stopMs: null, inGame: false, skill: 0.75 + Math.random() * 0.4 };
    if (room.mode === 'team') {               // 사람이 적은 팀부터 (팀장은 늘 사람이 되게: 컴퓨터는 아주 늦게 들어온 걸로)
      const cnt = i => [...room.players.values()].filter(p => p.team === i).length;
      const team = TEAMS.slice(0, room.teamCount).map((_, i) => i).sort((a, b) => cnt(a) - cnt(b) || a - b)[0];
      setTeam(room, pl, team, Date.now() + 1e12 + k);
    } else {
      let ok = false;
      for (let c = 0; c < COLORS.length && !ok; c++) for (let a = 0; a < ANIMALS.length && !ok; a++)
        if (!checkPick(room, null, a, c)) { pl.animal = a; pl.color = c; pl.hex = COLORS[c].c; ok = true; }
    }
    room.players.set(pl.id, pl);
  }
}
const rnd = (a, b) => a + Math.random() * (b - a);
function botLeg(room, b) {                   // 2인3각: 컴퓨터가 맞는 발을 눌러요
  const H = room.three, T = H && H.teams.find(x => x.i === b.team); if (!T || T.fin != null) return;
  const pr = T.pairs[T.idx]; if (!pr || !pr.includes(b.id)) return;
  let foot;
  if (pr[0] === pr[1]) foot = T.lastFoot === 'L' ? 'R' : 'L';
  else { const side = pr[0] === b.id ? 'L' : 'R', grp = T.next || 'in'; foot = side === 'L' ? (grp === 'in' ? 'R' : 'L') : (grp === 'in' ? 'L' : 'R'); }
  handleInput(room, b, { kind: 'leg', foot, t: Date.now() });
}
function botTick(room) {
  const now = Date.now(), bots = [...room.players.values()].filter(p => p.bot);
  for (const b of bots) b.lastSeen = now;                     // 컴퓨터는 늘 연결돼 있어요
  if (room.test && room.test.kartFull && room.kart && room.state === 'playing')   // 카트 부스터 늘 가득
    for (const T of room.kart.teams) if (T.charges < GAMES.kart.maxCharge) { T.charges = GAMES.kart.maxCharge; T.gauge = 0; room.kart.dirty = true; }
  if (room.state !== 'playing' || !bots.length || now < room.startAt) return;
  const g = GAMES[room.game] || {}, el = now - room.startAt, dt = 0.2;
  for (const b of bots) {
    if (!b.inGame) continue;
    const sk = b.skill || 1, B = b.bt || (b.bt = {});
    if (B.game !== room.game + room.startAt) { for (const k in B) delete B[k]; B.game = room.game + room.startAt; B.die = rnd(0.35, 0.95); B.goal = rnd(0.45, 0.9); }
    const send = body => handleInput(room, b, body);
    const n = r => { B.acc = (B.acc || 0) + r * sk * dt * rnd(0.7, 1.3); const k = Math.floor(B.acc); B.acc -= k; return k; };   // 1초에 r번쯤
    switch (g.type) {
      case 'count': { const k = n({ shake: 7, rub: 11, color: 1.1, tug: 8, rps: 1 }[room.game] || 5); if (k) send({ kind: 'n', n: k }); if (room.game === 'rps' && Math.random() < 0.02) send({ kind: 'miss' }); break; }
      case 'race':
        if (room.game === 'updown') { const u = b.ud; if (u && b.finishedAt == null && now >= u.lockUntil && Math.random() < 0.3) send({ kind: 'guess', n: Math.max(u.lo, Math.min(u.hi, Math.round((u.lo + u.hi) / 2 + rnd(-6, 6)))) }); }
        else { const k = n({ tap: 8, numbers: 1.3, hurdle: 2.4 }[room.game] || 4); if (k) send({ kind: 'n', n: k, at: el }); }
        break;
      case 'reaction': if (room.goAt && !B.sent && now >= room.goAt + (B.wait || (B.wait = rnd(240, 520)))) { B.sent = 1; send({ kind: 'react', ms: Math.round(now - room.goAt) }); } break;
      case 'timing': if (!B.sent && el >= (B.at || (B.at = g.target + rnd(-900, 900)))) { B.sent = 1; send({ kind: 'stop', ms: Math.round(B.at) }); } break;
      case 'hold': send({ kind: 'hold', ms: Math.round(el * B.goal) }); break;
      case 'survive': { const dead = room.endAt && el > (room.endAt - room.startAt) * B.die; send({ kind: 'run', ms: el, dead: dead ? 1 : 0 }); break; }
      case 'bomb': { const dead = room.endAt && el > (room.endAt - room.startAt) * B.die; B.cut = (B.cut || 0) + n(0.8); send({ kind: 'bomb', n: B.cut, dead: dead ? 1 : 0, ms: el }); break; }
      case 'balloon': if (!b.popped && !B.stop) { B.pumps = (B.pumps || 0) + n(6); const pop = B.pumps >= 20 + B.goal * 60 && Math.random() < 0.3;
        if (B.pumps >= 20 + B.goal * 60) B.stop = 1; send({ kind: 'balloon', pumps: B.pumps, popped: pop ? 1 : 0 }); } break;
      case 'nunchi': { const nn = room.nunchi; if (nn && !b.ncall && !b.nout && !nn.win && Math.random() < 0.035) send({ kind: 'call', k: nn.k }); break; }
      case 'typing': { const L = room.typeLines || []; if (!L.length || b.finishedAt != null) break;
        let c = Math.floor(el / 1000 * 4.5 * sk), done = 0; while (done < L.length && c >= L[done].t.length) { c -= L[done].t.length; done++; }
        send({ kind: 'type', done, chars: c, at: el }); break; }
      case 'catch': { const Rs = room.ckRounds || [];
        Rs.forEach((R, k) => { if (b.ck[k] != null) return; if (!B['c' + k]) { const [t1, t2] = ckWin(R.L, R.G, R.EG); B['c' + k] = R.drop + (t1 + (t2 - t1) * rnd(0.1, Math.random() < 0.8 ? 0.9 : 1.6)) * 1000; }
          if (el >= B['c' + k] && el < R.end) send({ kind: 'catch', k, t: now }); }); break; }
      case 'relay': { const T = room.relay && room.relay.teams.find(x => x.i === b.team); if (!T || T.fin != null || T.order[T.idx] !== b.id) break;
        if (T.baton) { if (now - T.baton > 1300) send({ kind: 'baton', n: 0 }); } else { const k = n(9); if (k) send({ kind: 'relay', n: k }); } break; }
      case 'three': { const H = room.three, T = H && H.teams.find(x => x.i === b.team); if (!T || T.fin != null) break;
        const pr = T.pairs[T.idx]; if (!pr || !pr.includes(b.id) || now < T.stun) break;
        const pa = room.players.get(pr[0]), pb = room.players.get(pr[1]);
        if (pa && pb && pa.bot && pb.bot && pr[0] === b.id && now - T.lastStep > rnd(260, 420)) {   // 둘 다 컴퓨터 (또는 혼자): 같이 눌러요
          botLeg(room, pa); if (pr[0] !== pr[1]) botLeg(room, pb);
        } break; }
      case 'bak': if (now - (b.lastThrow || 0) > rnd(700, 1400)) send({ kind: 'bak', hit: Math.random() < 0.55 * sk ? 1 : 0, d: Math.random() < 0.5 ? -1 : 1 }); break;
      case 'kart': { const K = room.kart, T = K && K.teams.find(x => x.i === b.team); if (!T || T.fin != null) break;
        if (T.driver !== b.id) { B.c = (B.c || 0) + n(10); send({ kind: 'ktap', c: B.c }); break; }
        const tr = KART.build(kartLayout(room)), boost = now < T.boostUntil;
        if (B.d == null || B.drv !== T.driver) { B.drv = T.driver; B.d = T.d > 0 ? T.d : -7; }   // 운전을 이어받으면 지금 자리에서 (출발선으로 순간이동 안 하게)
        if (T.charges > 0 && !boost && Math.random() < 0.04) send({ kind: 'kboost' });
        B.d += (boost ? KART.CAR.vboost : KART.CAR.vmax) * 0.8 * sk * dt;
        const L = tr.L, dd = ((B.d % L) + L) % L, i = Math.floor(dd / tr.step) % tr.N, f = dd / tr.step - Math.floor(dd / tr.step), j = (i + 1) % tr.N;
        let x = tr.pts[i][0] + (tr.pts[j][0] - tr.pts[i][0]) * f, y = tr.pts[i][1] + (tr.pts[j][1] - tr.pts[i][1]) * f, a = Math.atan2(tr.dir[i][1], tr.dir[i][0]);
        if (B.d < 0) { x = tr.pts[0][0] + tr.dir[0][0] * B.d; y = tr.pts[0][1] + tr.dir[0][1] * B.d; a = Math.atan2(tr.dir[0][1], tr.dir[0][0]); }
        send({ kind: 'kpos', d: Math.max(0, B.d), x, y, a, off: 0, t: now }); break; }
      case 'pk': { const P = room.pk; if (!P) break;
        for (const m of P.matches) { const k = m.kick; if (m.done || !k || k.phase !== 'aim' || k.both) continue;
          const role = k.kicker === b.id ? 'kz' : k.keeper === b.id ? 'gz' : null; if (!role || k[role] != null) continue;
          if (!B['p' + m.id + ':' + k.at]) B['p' + m.id + ':' + k.at] = k.at + rnd(1200, 3800);
          if (now >= B['p' + m.id + ':' + k.at]) send({ kind: 'pk', z: 1 + Math.floor(Math.random() * 6), m: m.id }); }
        break; }
    }
  }
}
setInterval(() => { for (const room of rooms.values()) if (room.test) { try { botTick(room); } catch (e) { console.error('bot', e); } } }, 200);

// ---------------- HTTP ----------------
function lanUrl() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return `http://${a.address}:${PORT}`;
  }
  return `http://localhost:${PORT}`;
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e4) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
// ---------------- 진행자 비밀번호: 진행자 화면(로비)은 비밀번호를 넣어야 열려요 · 참가자(QR)는 그대로 ----------------
// Render 설정(Environment)에 HOST_PASSWORD를 넣으면 그 비밀번호를 써요. 없으면 아래 값(알아볼 수 없게 바꾼 형태)을 써요
const PW_SALT = 'party-game-host-v1:';
const PW_HASH = process.env.HOST_PASSWORD
  ? crypto.createHash('sha256').update(PW_SALT + process.env.HOST_PASSWORD).digest('hex')
  : 'f0c7dc8fa6775da6418d281de4f1fc6243ac97feecd8fd80d04bdb851208c44f';
const HOST_TOKEN = crypto.createHash('sha256').update('session:' + PW_HASH).digest('hex');   // 비밀번호가 바뀌면 예전 로그인은 풀려요
function cookieOf(req, name) {
  const m = String(req.headers.cookie || '').split(/;\s*/).find(x => x.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function isHostAuthed(req) {
  // 내 컴퓨터에서 직접 켠 서버(localhost)는 비밀번호 없이 (테스트·연습용). 인터넷(Render)으로 들어오면 항상 비밀번호
  const a = req.socket.remoteAddress || '', local = /^(::1|127\.|::ffff:127\.)/.test(a) && !req.headers['x-forwarded-for'];
  if (local && !process.env.FORCE_HOST_PW) return true;
  const t = String(req.headers['x-host-auth'] || cookieOf(req, 'pg_host'));
  return t.length === HOST_TOKEN.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(HOST_TOKEN));
}
const loginTries = new Map();             // 비밀번호를 마구 넣어보는 것 막기 (1분에 10번)
const LOGIN_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>파티게임 - 진행자 로그인</title><style>
*{box-sizing:border-box;margin:0;padding:0}body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 0%,#2a2350,#100e1f 70%);
color:#fff;font-family:'Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',system-ui,sans-serif}
.box{width:min(92vw,400px);background:#1e1a33;border:1px solid #ffffff22;border-radius:24px;padding:36px 28px;text-align:center;box-shadow:0 20px 60px #0008}
.ic{font-size:56px}h1{font-size:24px;margin:10px 0 6px}p{color:#b9b4d6;font-size:15px;margin-bottom:22px;line-height:1.5}
input{width:100%;font:inherit;font-size:24px;text-align:center;letter-spacing:6px;padding:14px;border-radius:14px;border:2px solid #ffffff33;background:#14122a;color:#fff;outline:none}
input:focus{border-color:#ffd23f}button{width:100%;margin-top:14px;font:inherit;font-size:20px;font-weight:900;padding:14px;border:0;border-radius:14px;background:#ffd23f;color:#1a1300;cursor:pointer}
.err{color:#ff6b6b;font-weight:800;min-height:1.4em;margin-top:12px}</style></head><body>
<form class="box" id="f"><div class="ic">🔒</div><h1>진행자 화면</h1><p>비밀번호를 넣어야 방을 만들 수 있어요<br><small>참가자는 QR로 그냥 들어와요</small></p>
<input id="pw" type="password" inputmode="numeric" autocomplete="current-password" placeholder="비밀번호" autofocus>
<button>들어가기</button><div class="err" id="err"></div></form>
<script>document.getElementById('f').onsubmit=async e=>{e.preventDefault();const err=document.getElementById('err');err.textContent='';
try{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pw:document.getElementById('pw').value})});
const j=await r.json().catch(()=>({}));if(r.ok)location.replace('/');else{err.textContent=j.error||'비밀번호가 달라요';document.getElementById('pw').select();}}
catch(_){err.textContent='인터넷 연결을 확인해 주세요';}};</script></body></html>`;

function serveStatic(req, res, pathname) {
  if (pathname === '/' || pathname === '/host.html') {
    if (!isHostAuthed(req)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(LOGIN_HTML);
    }
    // 들어갈 때마다 비밀번호: 로그인 표시는 이번 한 번만 쓰고 바로 지워요 (새로고침·다시 접속하면 또 비밀번호)
    return fs.readFile(path.join(PUBLIC_DIR, 'host.html'), 'utf8', (err, html) => {
      if (err) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': 'pg_host=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' });
      res.end(html.replace('<head>', `<head><script>window.HOST_AUTH = ${JSON.stringify(HOST_TOKEN)};</script>`));
    });
  }
  if (pathname === '/') pathname = '/host.html';
  if (pathname === '/p' || pathname === '/p/') pathname = '/play.html';
  let file;
  try { file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname))); } catch { file = ''; }
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

function openStream(req, res) {
  req.socket.setKeepAlive(true);
  req.socket.setTimeout(0);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.write(`retry: 2000\n:${' '.repeat(2048)}\n\n`); // 일부 통신사/프록시의 버퍼링을 뚫기 위한 여유 데이터
  const ping = setInterval(() => sse(res, 'ping', Date.now()), 8000);  // 폰이 '연결이 살아있다'는 걸 알 수 있게
  req.on('close', () => clearInterval(ping));
}

function takenInfo(room, exceptPid) {
  const animals = [], colors = {};
  for (const p of room.players.values()) {
    if (p.id === exceptPid) continue;
    animals.push(p.animal);
    if (p.color != null) colors[p.color] = (colors[p.color] || 0) + 1;
  }
  return { mode: room.mode, teams: teamsInfo(room), animals, colors, allColorsUsed: Object.keys(colors).length >= COLORS.length,
    count: room.players.size, max: MAX_PLAYERS };
}
// 고른 동물/색이 가능한지 확인 (서버는 한 번에 한 요청씩 처리하므로 동시에 눌러도 한 명만 성공)
const josa = w => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c <= 11171 && c % 28 ? '을' : '를'; };
function checkPick(room, pid, animal, color) {
  if (!Number.isInteger(animal) || !ANIMALS[animal]) return '동물을 골라주세요.';
  if (!Number.isInteger(color) || !COLORS[color]) return '색상을 골라주세요.';
  const t = takenInfo(room, pid);
  if (t.animals.includes(animal)) return `앗, 방금 다른 사람이 '${ANIMALS[animal].n}'${josa(ANIMALS[animal].n)} 골랐어요. 다른 동물을 골라주세요.`;
  if (t.colors[color] && !t.allColorsUsed) return `앗, '${COLORS[color].n}'은 이미 다른 사람이 골랐어요. 다른 색을 골라주세요.`;
  return null;
}
// 팀전: 아무도 안 쓰는 동물을 자동으로 하나 배정 (화면에서 사람을 구분하기 위해)
function freeAnimal(room) {
  const used = new Set([...room.players.values()].map(p => p.animal));
  const free = ANIMALS.map((_, i) => i).filter(i => !used.has(i));
  return free[Math.floor(Math.random() * free.length)];
}
function setTeam(room, p, team, at) {
  if (p.team !== team) p.teamAt = at || Date.now() + Math.random();   // 팀장 = 그 팀에 가장 먼저 들어온 사람
  p.team = team; p.hex = TEAMS[team].c;
}
// 팀 랜덤 배정 (인원이 고르게)
function shuffleTeams(room) {
  const list = [...room.players.values()].sort(() => Math.random() - 0.5);
  const t0 = Date.now();
  list.forEach((p, i) => { p.team = null; setTeam(room, p, i % room.teamCount, t0 + i); if (p.conn) sse(p.conn, 'you', youMsg(p)); });
  room.teamNames = []; room.leaderOffers = {};   // 팀이 섞였으니 팀 이름도 처음으로 (새 팀장이 다시 정해요)
  room.relayOrders = {}; room.pkOrders = {}; room.pkKeepers = {}; room.kartDrivers = {};
  toAll(room, 'state', stateMsg(room));
  toHost(room, 'players', playerList(room));
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  const p = url.pathname;
  try {
    if (p === '/healthz') return json(res, 200, { ok: true, rooms: rooms.size });
    if (p === '/api/config') return json(res, 200, { publicUrl: runtime.publicUrl, lanUrl: lanUrl(), games: GAMES, order: GAME_ORDER });

    if (p === '/api/qr.svg') {
      const text = String(url.searchParams.get('t') || '').slice(0, 500);
      if (!text) { res.writeHead(400); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' });
      return res.end(qrSvg(text));
    }

    // 방/참가자가 아직 살아있는지 확인 (연결이 끊겼을 때 다시 붙을지 판단용)
    if (p === '/api/check') {
      const room = rooms.get(url.searchParams.get('r'));
      if (!room) return json(res, 404, { room: false });
      const pid = url.searchParams.get('pid');
      if (pid && !room.players.has(pid)) return json(res, 404, { room: true, player: false });
      const key = url.searchParams.get('host');
      if (key && key !== room.hostKey) return json(res, 403, { room: true, host: false });
      room.lastActive = Date.now();
      return json(res, 200, { ok: true });
    }

    // 입장 화면에서 이미 다른 사람이 고른 동물/색을 보여주기 위한 조회
    if (p === '/api/taken') {
      const room = rooms.get(url.searchParams.get('r'));
      if (!room) return json(res, 404, { error: 'room' });
      return json(res, 200, takenInfo(room, url.searchParams.get('pid')));
    }

    if (p === '/api/events') {
      const room = rooms.get(url.searchParams.get('r'));
      if (!room) return json(res, 404, { error: 'room' });
      room.lastActive = Date.now();
      const hostKey = url.searchParams.get('host');
      if (hostKey) {
        if (hostKey !== room.hostKey) return json(res, 403, { error: 'key' });
        openStream(req, res);
        room.hosts.add(res);
        sse(res, 'players', playerList(room));
        sse(res, 'state', stateMsg(room));
        if (room.state !== 'lobby') sse(res, 'scores', scoreList(room));
        req.on('close', () => { room.hosts.delete(res); room.lastActive = Date.now(); });
        return;
      }
      const pl = room.players.get(url.searchParams.get('pid'));
      if (!pl) return json(res, 404, { error: 'player' });
      openStream(req, res);
      const old = pl.conn;
      pl.conn = res; if (pl.hb) pl.hb = Date.now();   // 다시 연결되면 살아 있다는 신호도 새로
      if (old && old !== res) try { old.end(); } catch (_) {}
      sse(res, 'you', youMsg(pl));
      sse(res, 'state', stateMsg(room));
      toHost(room, 'players', playerList(room));
      req.on('close', () => {
        if (pl.conn === res) { pl.conn = null; pl.lastSeen = Date.now(); toHost(room, 'players', playerList(room)); }
      });
      return;
    }

    if (p.startsWith('/api/') && req.method !== 'POST') return json(res, 405, { error: 'method' });

    if (p === '/api/ping') {                // 시계 맞추기 + 폰이 살아 있다는 신호 (5초마다)
      const b = await readBody(req), room = b && rooms.get(String(b.r)), pl = room && room.players.get(b.pid);
      if (pl) { pl.lastSeen = pl.hb = Date.now(); }
      return json(res, 200, { ok: true, serverNow: Date.now() });
    }

    if (p === '/api/login') {             // 진행자 비밀번호 확인 → 진행자 화면을 한 번 열 수 있어요 (기억하지 않아요)
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), now = Date.now();
      const tr = (loginTries.get(ip) || []).filter(t => now - t < 60000);
      if (tr.length >= 10) return json(res, 429, { error: '너무 많이 틀렸어요. 1분 뒤에 다시 해 주세요.' });
      const b = await readBody(req);
      const h = crypto.createHash('sha256').update(PW_SALT + String(b.pw || '')).digest('hex');
      if (h !== PW_HASH) { tr.push(now); loginTries.set(ip, tr); return json(res, 403, { error: '비밀번호가 달라요' }); }
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': `pg_host=${HOST_TOKEN}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${secure}` });
      return res.end(JSON.stringify({ ok: true, token: HOST_TOKEN }));   // 관리자 테스트(폰)는 이걸 기억해서 새 테스트방도 비밀번호 없이
    }
    if (p === '/api/room') {
      if (!isHostAuthed(req)) return json(res, 401, { error: '진행자 비밀번호가 필요해요.' });
      const b = await readBody(req);
      const old = b.old && rooms.get(String(b.old.r));
      if (old && old.hostKey === b.old.key) {      // 진행자가 방식을 바꿈 → 예전 방의 참가자는 모두 자동으로 나가기
        for (const pl of old.players.values()) if (pl.conn) { sse(pl.conn, 'kicked', { reason: 'mode' }); pl.conn.end(); }
        for (const h of old.hosts) { try { h.end(); } catch (_) {} }
        clearTimers(old); rooms.delete(old.code);
      }
      const code = newCode();
      const mode = b.mode === 'team' ? 'team' : 'solo';
      const teamCount = Math.min(MAX_TEAMS, Math.max(2, Number(b.teams) || 2));
      const room = { code, hostKey: crypto.randomBytes(12).toString('hex'), hosts: new Set(), players: new Map(),
        mode, teamCount, teamNames: [], state: 'lobby', game: null, results: null, teamResults: null, timers: [], lastActive: Date.now() };
      rooms.set(code, room);
      if (b.test) { room.test = testCfg(b.test); botsSync(room); }   // 관리자로 혼자 테스트: 설정 + 컴퓨터 참가자
      return json(res, 200, { code, hostKey: room.hostKey, mode, teamCount });
    }

    if (p === '/api/join') {
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      if (!room) return json(res, 404, { error: '방을 찾을 수 없어요. 진행자 화면의 QR을 다시 찍어주세요.' });
      room.lastActive = Date.now();
      const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 12) || '익명';
      let pl = b.pid && room.players.get(b.pid);
      if (!pl && room.players.size >= MAX_PLAYERS) return json(res, 403, { error: `인원이 가득 찼어요. (최대 ${MAX_PLAYERS}명)` });

      if (room.mode === 'team') {     // 팀전: 닉네임 + 팀만 고름 (동물은 자동 배정)
        const team = b.team == null ? undefined : Number(b.team);
        const okTeam = Number.isInteger(team) && team >= 0 && team < room.teamCount;
        if (!pl && !okTeam) return json(res, 409, { error: '팀을 골라주세요.', taken: takenInfo(room, null) });
        if (!pl) {
          pl = { id: crypto.randomBytes(8).toString('hex'), name, animal: -1, color: null,     // 팀전은 동물 없이 팀 색으로만 구분
            conn: null, lastSeen: Date.now(), score: 0, finishedAt: null, reaction: null, falseStart: false, stopMs: null, inGame: false };
          room.players.set(pl.id, pl);
        }
        if (okTeam && pl.team == null) setTeam(room, pl, team);   // 한 번 들어간 팀은 참가자가 못 바꿔요 (사회자만 옮길 수 있음)
        pl.name = name; pl.lastSeen = Date.now();
        if (pl.conn) sse(pl.conn, 'you', youMsg(pl));
        toHost(room, 'players', playerList(room));
        if (room.state === 'lobby') toAll(room, 'state', stateMsg(room));   // 팀별 인원 갱신
        return json(res, 200, youMsg(pl));
      }

      const animal = b.animal == null ? undefined : Number(b.animal), color = b.color == null ? undefined : Number(b.color);
      if (pl) {                       // 다시 입장 (새로고침 등): 동물/색을 새로 골랐을 때만 바꿈
        if (animal !== undefined && (animal !== pl.animal || color !== pl.color)) {
          const err = checkPick(room, pl.id, animal, color);
          if (err) return json(res, 409, { error: err, taken: takenInfo(room, pl.id) });
          pl.animal = animal; pl.color = color; pl.hex = COLORS[color].c;
        }
        pl.name = name; pl.lastSeen = Date.now();
      } else {
        const err = checkPick(room, null, animal, color);
        if (err) return json(res, 409, { error: err, taken: takenInfo(room, null) });
        pl = { id: crypto.randomBytes(8).toString('hex'), name, animal, color, team: null, hex: COLORS[color].c,
          conn: null, lastSeen: Date.now(), score: 0, finishedAt: null, reaction: null, falseStart: false, stopMs: null, inGame: false };
        room.players.set(pl.id, pl);
      }
      toHost(room, 'players', playerList(room));
      return json(res, 200, youMsg(pl));
    }

    if (p === '/api/pkset') {             // 승부차기: 차는 순서 · 골키퍼 정하기 (팀장만, 게임 설명 화면에서)
      const b = await readBody(req), room = rooms.get(String(b.r)), pl = room && room.players.get(b.pid);
      if (!room || !pl) return json(res, 404, { error: '방이나 참가자를 찾을 수 없어요.' });
      if (room.game !== 'pk' || room.state !== 'intro') return json(res, 409, { error: '지금은 바꿀 수 없어요.' });
      const lead = teamLeader(room, pl.team);
      if (!lead || lead.id !== pl.id) return json(res, 403, { error: '팀장만 정할 수 있어요.' });
      const cur = pkOrder(room, pl.team);
      if (Array.isArray(b.order)) {
        const want = b.order.map(String).filter(id => cur.includes(id));
        room.pkOrders = room.pkOrders || {}; room.pkOrders[pl.team] = [...want, ...cur.filter(id => !want.includes(id))];
      }
      if (b.keeper != null) {
        const k = room.players.get(String(b.keeper)); if (!k || k.team !== pl.team) return json(res, 400, { error: '우리 팀원만 고를 수 있어요.' });
        room.pkKeepers = room.pkKeepers || {}; room.pkKeepers[pl.team] = k.id;
      }
      toAll(room, 'state', stateMsg(room));
      return json(res, 200, { ok: true });
    }
    if (p === '/api/kartdriver') {        // 카트 레이스 운전수 정하기 (팀장만, 게임 설명 화면에서)
      const b = await readBody(req), room = rooms.get(String(b.r)), pl = room && room.players.get(b.pid);
      if (!room || !pl) return json(res, 404, { error: '방이나 참가자를 찾을 수 없어요.' });
      if (room.game !== 'kart' || room.state !== 'intro') return json(res, 409, { error: '지금은 운전수를 바꿀 수 없어요.' });
      const lead = teamLeader(room, pl.team), want = room.players.get(String(b.driver));
      if (!lead || lead.id !== pl.id) return json(res, 403, { error: '팀장만 정할 수 있어요.' });
      if (!want || want.team !== pl.team) return json(res, 400, { error: '우리 팀원만 고를 수 있어요.' });
      room.kartDrivers = room.kartDrivers || {}; room.kartDrivers[pl.team] = want.id;
      toAll(room, 'state', stateMsg(room));
      return json(res, 200, { ok: true });
    }
    if (p === '/api/relayorder') {        // 이어달리기 순서 정하기 (팀장만, 게임 설명 화면에서)
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      const pl = room && room.players.get(b.pid);
      if (!pl || room.mode !== 'team' || pl.team == null) return json(res, 404, { error: '팀을 찾을 수 없어요.' });
      const lead = teamLeader(room, pl.team);
      if (!lead || lead.id !== pl.id) return json(res, 403, { error: '순서는 팀장만 정할 수 있어요.' });
      if (room.game !== 'relay' || room.state !== 'intro') return json(res, 409, { error: '지금은 순서를 바꿀 수 없어요.' });
      const cur = relayOrder(room, pl.team), want = Array.isArray(b.order) ? b.order.map(String) : [];
      if (want.length !== cur.length || !want.every(id => cur.includes(id))) return json(res, 400, { error: '팀원이 바뀌었어요. 다시 시도해 주세요.' });
      room.relayOrders = room.relayOrders || {}; room.relayOrders[pl.team] = want;
      toAll(room, 'state', stateMsg(room));
      return json(res, 200, { ok: true });
    }
    if (p === '/api/leader') {            // 팀장 바꾸기: offer(팀장 → 팀원) · ask(팀원 → 팀장) · accept · decline · cancel
      const b = await readBody(req), room = rooms.get(String(b.r)), pl = room && room.players.get(b.pid);
      if (!pl || room.mode !== 'team' || pl.team == null) return json(res, 404, { error: '팀을 찾을 수 없어요.' });
      if (room.state !== 'lobby') return json(res, 409, { error: '대기실에서만 팀장을 바꿀 수 있어요.' });
      const i = pl.team, lead = teamLeader(room, i), cur = leaderOffer(room, i);
      room.leaderOffers = room.leaderOffers || {};
      const act = String(b.act || '');
      if (act === 'offer' || act === 'ask') {
        if (act === 'offer') {
          if (!lead || lead.id !== pl.id) return json(res, 403, { error: '팀장만 넘겨줄 수 있어요.' });
          const to = room.players.get(String(b.to));
          if (!to || to.team !== i || to.id === pl.id) return json(res, 400, { error: '우리 팀원을 골라 주세요.' });
          room.leaderOffers[i] = { from: pl.id, to: to.id, ask: false, at: Date.now() };
        } else {
          if (!lead || lead.id === pl.id) return json(res, 400, { error: '이미 팀장이에요.' });
          room.leaderOffers[i] = { from: pl.id, to: lead.id, ask: true, at: Date.now() };
        }
      } else if (act === 'accept') {
        if (!cur || cur.to !== pl.id) return json(res, 409, { error: '부탁이 없어졌어요.' });
        const nl = room.players.get(cur.ask ? cur.from : cur.to);
        const minAt = Math.min(...[...room.players.values()].filter(p => p.team === i).map(p => p.teamAt || 0));
        nl.teamAt = minAt - 1;                // 들어온 순서가 가장 빠른 사람이 팀장 → 맨 앞으로
        delete room.leaderOffers[i];
      } else if (act === 'decline' || act === 'cancel') {
        if (cur && (cur.to === pl.id || cur.from === pl.id)) delete room.leaderOffers[i];
      } else return json(res, 400, { error: '알 수 없는 요청이에요.' });
      toAll(room, 'state', stateMsg(room));
      toHost(room, 'players', playerList(room));
      return json(res, 200, { ok: true });
    }
    if (p === '/api/teamname') {          // 팀 이름 바꾸기 (팀장만, 대기실에서)
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      const pl = room && room.players.get(b.pid);
      if (!pl || room.mode !== 'team' || pl.team == null) return json(res, 404, { error: '팀을 찾을 수 없어요.' });
      const lead = teamLeader(room, pl.team);
      if (!lead || lead.id !== pl.id) return json(res, 403, { error: '팀 이름은 팀장만 바꿀 수 있어요.' });
      if (room.state !== 'lobby') return json(res, 409, { error: '게임 중에는 팀 이름을 바꿀 수 없어요.' });
      const name = String(b.name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 10);
      if (!name) return json(res, 400, { error: '팀 이름을 입력해 주세요.' });
      const dup = TEAMS.slice(0, room.teamCount).some((_, i) => i !== pl.team && teamName(room, i).toLowerCase() === name.toLowerCase());
      if (dup) return json(res, 409, { error: '다른 팀이 이미 쓰는 이름이에요.' });
      room.teamNames[pl.team] = name;
      toAll(room, 'state', stateMsg(room));
      toHost(room, 'players', playerList(room));
      return json(res, 200, { ok: true, name });
    }

    if (p === '/api/input') {
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      const pl = room && room.players.get(b.pid);
      if (!pl) return json(res, 404, { error: 'player' });
      pl.lastSeen = Date.now();
      handleInput(room, pl, b);
      const extra = room.game === 'nunchi' ? { late: pl.late || null, ncall: pl.ncall || null, nout: pl.nout || null }
        : room.game === 'updown' ? { reply: pl.reply || null }
        : room.game === 'kart' && room.kart ? { kart: (k => k ? { charges: k.charges, boostUntil: k.boostUntil, gauge: r3(k.gauge) } : null)(room.kart.teams.find(x => x.i === pl.team)) }
        : room.game === 'catch' && b.kind === 'catch' && pl.ck ? { ck: pl.ck[Math.floor(Number(b.k))] || null } : {};
      pl.late = null; pl.reply = null;
      return json(res, 200, { ok: true, score: pl.score, finished: pl.finishedAt != null, ...extra });
    }

    if (p === '/api/host') {
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      if (!room || b.key !== room.hostKey) return json(res, 403, { error: 'host' });
      room.lastActive = Date.now();
      if (b.action === 'start') { room.tour = null; return json(res, startGame(room, b.game) ? 200 : 400, { ok: true }); }
      if (b.action === 'intro') { room.tour = null; return json(res, showIntro(room, b.game) ? 200 : 400, { ok: true }); }
      if (b.action === 'typecat') {                               // 타자왕: 진행자가 문장 종류 고르기 (설명 화면에서)
        if (!TYPE_ORDER.includes(b.cat)) return json(res, 400, { error: 'cat' });
        room.typeCat = b.cat; toAll(room, 'state', stateMsg(room));
        return json(res, 200, { ok: true });
      }
      if (b.action === 'testcfg' && room.test) {                 // 테스트 설정 바꾸기 (컴퓨터 수는 대기실에서만)
        room.test = testCfg({ ...room.test, ...b.cfg }); if (room.state === 'lobby') botsSync(room);
        toAll(room, 'state', stateMsg(room)); toHost(room, 'players', playerList(room));
        return json(res, 200, { ok: true, test: room.test });
      }
      if (b.action === 'begin') return json(res, room.state === 'intro' && startGame(room, room.game) ? 200 : 400, { ok: true });
      if (b.action === 'tour') return json(res, startTour(room, b.games, b.random, b.skipIntro) ? 200 : 400, { ok: true });
      if (b.action === 'shuffle' && room.mode === 'team') { shuffleTeams(room); return json(res, 200, { ok: true }); }
      if (b.action === 'move' && room.mode === 'team') {          // 사회자가 참가자를 다른 팀으로 옮기기
        const pl = room.players.get(b.pid), t = Number(b.team);
        if (!pl || !Number.isInteger(t) || t < 0 || t >= room.teamCount || room.state !== 'lobby') return json(res, 400, { error: 'move' });
        setTeam(room, pl, t);
        if (pl.conn) sse(pl.conn, 'you', youMsg(pl));
        toAll(room, 'state', stateMsg(room)); toHost(room, 'players', playerList(room));
        return json(res, 200, { ok: true });
      }
      if (b.action === 'next') return json(res, nextTourGame(room, b.skipIntro) ? 200 : 400, { ok: true });
      if (b.action === 'lobby') { backToLobby(room); return json(res, 200, { ok: true }); }
      if (b.action === 'kick') {
        const pl = room.players.get(b.pid);
        if (pl) {
          room.players.delete(b.pid); if (pl.conn) { sse(pl.conn, 'kicked', {}); pl.conn.end(); }
          if (room.tour) { room.tour.totals.delete(b.pid); room.tour.standings = rankStandings(room.tour.totals); }   // 종합 대회 순위에서도 빼요
          if (room.state === 'playing') room.dirty = true;
          if (room.state === 'result' || room.state === 'intro') toAll(room, 'state', stateMsg(room));
        }
        toHost(room, 'players', playerList(room));
        if (room.mode === 'team' && room.state === 'lobby') toAll(room, 'state', stateMsg(room));
        return json(res, 200, { ok: true });
      }
      return json(res, 400, { error: 'action' });
    }

    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, p);
    res.writeHead(404); res.end();
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'server' });
  }
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 0;  // SSE 연결이 시간 제한으로 끊기지 않게

// 예상 못 한 오류가 나도 서버가 꺼지지 않게
process.on('uncaughtException', e => console.error('[오류]', e));
process.on('unhandledRejection', e => console.error('[오류]', e));

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.log(`\n  [!] 이미 게임 서버가 켜져 있어요. 열려 있는 검은 창을 먼저 닫아주세요. (포트 ${PORT})\n`);
  else console.log(e);
  process.exit(1);
});

server.listen(PORT, () => {
  console.log('\n  🎮 파티게임 서버 실행 중');
  console.log(`  진행자 화면:  http://localhost:${PORT}`);
  const launcher = require('./lib/launcher');
  if (ONLINE) return launcher.startTunnel({ port: PORT, runtime, lanUrl, open: OPEN });
  console.log(`  같은 와이파이: ${lanUrl()}`);
  if (runtime.publicUrl) console.log(`  공개 주소:    ${runtime.publicUrl}`);
  console.log('');
  if (OPEN) launcher.openBrowser(`http://localhost:${PORT}`);
});
