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
const GAMES = {
  shake:    { name: '흔들기 대결',   duration: 20000, maxPerSec: 12 },
  tap:      { name: '연타 달리기',   duration: 30000, maxPerSec: 30, goal: 150 },
  reaction: { name: '순발력 테스트', duration: 0 },
};
const { ANIMALS, COLORS } = require('./public/animals.js');   // 동물 100종, 색상 20가지
const MAX_PLAYERS = ANIMALS.length;                             // 동물이 겹치지 않으니 최대 100명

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

const look = p => ({ animal: p.animal, color: p.color, hex: COLORS[p.color].c });   // 동물·색 정보
const playerList = room => [...room.players.values()]
  .map(p => ({ id: p.id, name: p.name, ...look(p), online: !!p.conn, inGame: p.inGame }));
const scoreList = room => [...room.players.values()].filter(p => p.inGame)
  .map(p => ({ id: p.id, score: p.score, finishedAt: p.finishedAt, reaction: p.reaction, falseStart: p.falseStart }));

// 참가자가 많을수록 폰이 기록을 덜 자주 보내게 해서 서버 부담을 줄인다 (100명 기준 약 1/2.5)
function flushMsFor(room) {
  const n = [...room.players.values()].filter(p => p.inGame || p.conn).length;
  return n <= 30 ? 200 : n <= 60 ? 300 : n <= 80 ? 450 : 600;
}
function stateMsg(room) {
  const g = GAMES[room.game] || {};
  return {
    state: room.state, game: room.game, gameName: g.name, goal: g.goal,
    startAt: room.startAt, endAt: room.endAt, go: !!room.goAt, serverNow: Date.now(), results: room.results,
    flushMs: flushMsFor(room), tour: tourInfo(room),
  };
}
const youMsg = p => ({ id: p.id, name: p.name, ...look(p), inGame: p.inGame, score: p.score, finishedAt: p.finishedAt, reacted: p.reaction != null || p.falseStart });
function clearTimers(room) { room.timers.forEach(clearTimeout); room.timers = []; }
function later(room, ms, fn) { room.timers.push(setTimeout(fn, Math.max(0, ms))); }

// ---------------- 게임 진행 ----------------
function startGame(room, gameId) {
  const g = GAMES[gameId];
  if (!g) return false;
  clearTimers(room);
  const now = Date.now();
  Object.assign(room, {
    game: gameId, state: 'countdown', results: null, goAt: null, endingSoon: false,
    startAt: now + COUNTDOWN_MS, endAt: g.duration ? now + COUNTDOWN_MS + g.duration : null,
  });
  for (const p of room.players.values()) {
    Object.assign(p, { score: 0, finishedAt: null, claimAt: null, reaction: null, falseStart: false, inGame: isActive(p) });
    if (p.conn) sse(p.conn, 'you', youMsg(p));
  }
  toAll(room, 'state', stateMsg(room));
  toHost(room, 'players', playerList(room));

  later(room, COUNTDOWN_MS, () => {
    room.state = 'playing';
    toAll(room, 'state', stateMsg(room));
    if (gameId === 'reaction') {
      later(room, 2000 + Math.random() * 4000, () => {          // 2~6초 랜덤 대기 후 신호
        room.goAt = Date.now();
        toAll(room, 'go', {});
        later(room, 4000, () => endGame(room));
      });
    } else {
      later(room, g.duration + GRACE_MS, () => endGame(room));
    }
  });
  return true;
}

function rankKey(game, p) { // 작을수록 상위
  if (game === 'shake') return -p.score;
  if (game === 'tap') return p.finishedAt != null ? p.finishedAt : 1e9 - p.score;
  if (game === 'reaction') return p.falseStart ? 2e9 : (p.reaction ?? 1e9);
  return 0;
}
function label(game, p) {
  if (game === 'shake') return `${p.score}회`;
  if (game === 'tap') return p.finishedAt != null ? `${(p.finishedAt / 1000).toFixed(2)}초 완주` : `${p.score} / ${GAMES.tap.goal}`;
  if (game === 'reaction') return p.falseStart ? '부정출발' : p.reaction == null ? '무응답' : `${p.reaction}ms`;
  return '';
}

function endGame(room) {
  if (room.state !== 'playing') return;
  clearTimers(room);
  room.state = 'result';
  const sorted = [...room.players.values()].filter(p => p.inGame)
    .sort((a, b) => rankKey(room.game, a) - rankKey(room.game, b));
  let prevKey = null, prevRank = 0;
  room.results = sorted.map((p, i) => {
    const k = rankKey(room.game, p);
    const rank = k === prevKey ? prevRank : i + 1;
    prevKey = k; prevRank = rank;
    return { id: p.id, name: p.name, ...look(p), rank, score: p.score, label: label(room.game, p) };
  });
  if (room.tour) addTourPoints(room, sorted);
  toHost(room, 'scores', scoreList(room));
  toAll(room, 'state', stateMsg(room));
}

function backToLobby(room) {
  clearTimers(room);
  Object.assign(room, { state: 'lobby', game: null, results: null, startAt: null, endAt: null, goAt: null, tour: null });
  for (const p of room.players.values()) p.inGame = false;
  toAll(room, 'state', stateMsg(room));
  toHost(room, 'players', playerList(room));
}

// ---------------- 종합 대회 (3종목 연속, 순위별 점수 합산) ----------------
const TOUR_ORDER = ['shake', 'tap', 'reaction'];

function startTour(room) {
  room.tour = { order: TOUR_ORDER.slice(), idx: 0, totals: new Map(), done: false };
  return startGame(room, room.tour.order[0]);
}
// 이번 판 점수: 참가 인원이 N명이면 1위 N점, 2위 N-1점 ... 꼴찌 1점. 부정출발/무응답/0회는 0점
function gamePoints(game, p, rank, n) {
  if (game === 'reaction' && (p.falseStart || p.reaction == null)) return 0;
  if (game === 'shake' && p.score === 0) return 0;
  if (game === 'tap' && p.score === 0) return 0;
  return n - rank + 1;
}
function addTourPoints(room, sorted) {
  const t = room.tour, n = sorted.length;
  room.results.forEach((r, i) => {
    const p = sorted[i];
    const pts = gamePoints(room.game, p, r.rank, n);
    r.points = pts;
    let e = t.totals.get(p.id);
    if (!e) { e = { id: p.id, total: 0, per: [] }; t.totals.set(p.id, e); }
    Object.assign(e, { name: p.name, ...look(p) }); e.total += pts; e.per[t.idx] = pts;
  });
  t.standings = rankStandings(t);
}
function rankStandings(t) {
  const list = [...t.totals.values()].sort((a, b) => b.total - a.total);
  let prev = null, prevRank = 0;
  return list.map((e, i) => {
    const rank = e.total === prev ? prevRank : i + 1;
    prev = e.total; prevRank = rank;
    return { id: e.id, name: e.name, animal: e.animal, color: e.color, hex: e.hex, total: e.total, per: e.per, rank };
  });
}
function tourInfo(room) {
  const t = room.tour;
  if (!t) return null;
  return {
    idx: t.idx, count: t.order.length, order: t.order.map(g => GAMES[g].name),
    last: t.idx >= t.order.length - 1, done: t.done, standings: t.standings || [],
  };
}
function nextTourGame(room) {
  const t = room.tour;
  if (!t || room.state !== 'result') return false;
  if (t.idx < t.order.length - 1) { t.idx++; return startGame(room, t.order[t.idx]); }
  t.done = true;                          // 마지막 게임까지 끝 → 최종 결과
  room.state = 'final';
  room.results = null;
  toAll(room, 'state', stateMsg(room));
  return true;
}

function handleInput(room, p, body) {
  if (room.state !== 'playing' || !p.inGame) return;
  const now = Date.now();
  const g = GAMES[room.game];

  if (room.game === 'reaction') {
    if (p.reaction != null || p.falseStart) return;
    const ms = Math.round(Number(body.ms));
    if (body.kind === 'react' && room.goAt && ms >= 100 && ms <= 3000) p.reaction = ms;
    else p.falseStart = true;
    room.dirty = true;
    const waiting = [...room.players.values()].some(q => q.inGame && isActive(q) && q.reaction == null && !q.falseStart);
    if (!waiting && room.goAt && !room.endingSoon) { room.endingSoon = true; later(room, 800, () => { room.endingSoon = false; endGame(room); }); }
    return;
  }

  // 흔들기/연타 : 0.2초마다 묶어 보낸 횟수(n)를 누적. 초당 최대치로 상한을 둬서 조작 방지
  const n = Math.max(0, Math.min(60, Math.floor(Number(body.n) || 0)));
  if (!n || now < room.startAt - 500 || now > room.endAt + GRACE_MS || p.finishedAt != null) return;
  const elapsed = Math.min(now, room.endAt) - room.startAt;
  const cap = Math.floor((Math.max(0, elapsed) / 1000) * g.maxPerSec) + g.maxPerSec;
  p.score = Math.max(p.score, Math.min(p.score + n, cap));
  if (Number.isFinite(Number(body.at)) && body.at !== null) p.claimAt = Number(body.at); // 순서가 뒤바뀌어 도착해도 기억
  if (room.game === 'tap' && p.score >= g.goal) {
    p.score = g.goal;
    // 폰에서 잰 완주 시간을 우선 사용 (통신 지연 차이로 억울하지 않게). 단, 물리적으로 불가능한 기록은 막는다
    const minAt = ((g.goal - g.maxPerSec) / g.maxPerSec) * 1000;
    const at = p.claimAt;
    p.finishedAt = Math.round(Number.isFinite(at) ? Math.min(Math.max(at, minAt), elapsed) : elapsed);
    const allDone = [...room.players.values()].every(q => !q.inGame || !isActive(q) || q.finishedAt != null);
    if (allDone && !room.endingSoon) { room.endingSoon = true; later(room, 1500, () => { room.endingSoon = false; endGame(room); }); }
  }
  room.dirty = true;
}

// 진행 중 점수를 0.15초마다 진행자 화면으로 전송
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
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, pathname) {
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
    colors[p.color] = (colors[p.color] || 0) + 1;
  }
  return { animals, colors, allColorsUsed: Object.keys(colors).length >= COLORS.length, count: room.players.size, max: MAX_PLAYERS };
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

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  const p = url.pathname;
  try {
    if (p === '/healthz') return json(res, 200, { ok: true, rooms: rooms.size });
    if (p === '/api/config') return json(res, 200, { publicUrl: runtime.publicUrl, lanUrl: lanUrl(), games: GAMES });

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
      pl.conn = res;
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

    if (p === '/api/ping') return json(res, 200, { ok: true, serverNow: Date.now() });

    if (p === '/api/room') {
      const code = newCode();
      const room = { code, hostKey: crypto.randomBytes(12).toString('hex'), hosts: new Set(), players: new Map(),
        state: 'lobby', game: null, results: null, timers: [], lastActive: Date.now() };
      rooms.set(code, room);
      return json(res, 200, { code, hostKey: room.hostKey });
    }

    if (p === '/api/join') {
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      if (!room) return json(res, 404, { error: '방을 찾을 수 없어요. 진행자 화면의 QR을 다시 찍어주세요.' });
      room.lastActive = Date.now();
      const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 12) || '익명';
      let pl = b.pid && room.players.get(b.pid);
      const animal = b.animal == null ? undefined : Number(b.animal), color = b.color == null ? undefined : Number(b.color);
      if (pl) {                       // 다시 입장 (새로고침 등): 동물/색을 새로 골랐을 때만 바꿈
        if (animal !== undefined && (animal !== pl.animal || color !== pl.color)) {
          const err = checkPick(room, pl.id, animal, color);
          if (err) return json(res, 409, { error: err, taken: takenInfo(room, pl.id) });
          pl.animal = animal; pl.color = color;
        }
        pl.name = name; pl.lastSeen = Date.now();
      } else {
        if (room.players.size >= MAX_PLAYERS) return json(res, 403, { error: `인원이 가득 찼어요. (최대 ${MAX_PLAYERS}명)` });
        const err = checkPick(room, null, animal, color);
        if (err) return json(res, 409, { error: err, taken: takenInfo(room, null) });
        pl = { id: crypto.randomBytes(8).toString('hex'), name, animal, color,
          conn: null, lastSeen: Date.now(), score: 0, finishedAt: null, reaction: null, falseStart: false, inGame: false };
        room.players.set(pl.id, pl);
      }
      toHost(room, 'players', playerList(room));
      return json(res, 200, youMsg(pl));
    }

    if (p === '/api/input') {
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      const pl = room && room.players.get(b.pid);
      if (!pl) return json(res, 404, { error: 'player' });
      pl.lastSeen = Date.now();
      handleInput(room, pl, b);
      return json(res, 200, { ok: true, score: pl.score, finished: pl.finishedAt != null });
    }

    if (p === '/api/host') {
      const b = await readBody(req);
      const room = rooms.get(String(b.r));
      if (!room || b.key !== room.hostKey) return json(res, 403, { error: 'host' });
      room.lastActive = Date.now();
      if (b.action === 'start') { room.tour = null; return json(res, startGame(room, b.game) ? 200 : 400, { ok: true }); }
      if (b.action === 'tour') return json(res, startTour(room) ? 200 : 400, { ok: true });
      if (b.action === 'next') return json(res, nextTourGame(room) ? 200 : 400, { ok: true });
      if (b.action === 'lobby') { backToLobby(room); return json(res, 200, { ok: true }); }
      if (b.action === 'kick') {
        const pl = room.players.get(b.pid);
        if (pl) { room.players.delete(b.pid); if (pl.conn) { sse(pl.conn, 'kicked', {}); pl.conn.end(); } }
        toHost(room, 'players', playerList(room));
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
