'use strict';
// 내 PC에서 실행할 때: 브라우저 열기 + 인터넷 공개 주소(https) 만들기
// 여러 무료 서비스를 차례로 시도하고, 실패하면 다음 서비스로 넘어간다.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const LOG_FILE = path.join(ROOT, 'tunnel-log.txt');
const IS_WIN = process.platform === 'win32';
let tunnelProc = null;

function openBrowser(url) {
  try {
    const cmd = IS_WIN ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    spawn(cmd, [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } catch (_) {}
}

const hasCommand = cmd => spawnSync(IS_WIN ? 'where' : 'which', [cmd]).status === 0;
const log = text => { try { fs.appendFileSync(LOG_FILE, text); } catch (_) {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function findCloudflared() {
  const local = path.join(ROOT, IS_WIN ? 'cloudflared.exe' : 'cloudflared');
  if (fs.existsSync(local) && fs.statSync(local).size > 1e6) return local;
  if (hasCommand('cloudflared')) return 'cloudflared';
  if (!IS_WIN) { console.log('  (cloudflared 없음 → 건너뜀. 맥은 brew install cloudflared)'); return null; }
  const arch = process.arch === 'ia32' ? '386' : 'amd64';
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-${arch}.exe`;
  console.log('  인터넷 연결용 프로그램(cloudflared)을 내려받는 중... (처음 한 번만, 약 50MB)');
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    fs.writeFileSync(local + '.part', Buffer.from(await r.arrayBuffer()));
    fs.renameSync(local + '.part', local);
    console.log('  다운로드 완료!');
    return local;
  } catch (e) {
    log(`cloudflared 다운로드 실패: ${e.message}\n`);
    console.log('  (cloudflared 다운로드 실패 → 다른 방법으로 시도)');
    return null;
  }
}

function runOnce(pv, port) {
  return new Promise(resolve => {
    log(`\n===== ${pv.name}: ${pv.cmd} ${pv.args.join(' ')}\n`);
    let proc;
    try { proc = spawn(pv.cmd, pv.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { log('실행 오류: ' + e.message + '\n'); return resolve(null); }
    tunnelProc = proc;
    let done = false, out = '';
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const onData = buf => {
      const text = String(buf).replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
      out += text; log(text);
      const m = out.match(pv.re);          // 출력이 여러 조각으로 나뉘어 와도 찾을 수 있게 전체에서 검색
      if (m) finish(m[0]);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', e => { log('실행 오류: ' + e.message + '\n'); finish(null); });
    proc.on('exit', code => {
      log(`\n(종료 코드 ${code})\n`);
      if (!done) {
        const err = out.split('\n').filter(l => /ERR|error|failed|denied|refused|timed out/i.test(l)).slice(-1)[0];
        if (err) console.log('    ' + err.trim().slice(0, 150));
      }
      finish(null);
    });
    const timer = setTimeout(() => { log('\n(40초 시간 초과)\n'); finish(null); }, 40000);
  });
}

// 만든 주소가 바깥에서 실제로 열리는지 확인
async function reachable(url) {
  for (let i = 0; i < 12; i++) {
    try {
      const r = await fetch(url + '/api/config', { signal: AbortSignal.timeout(5000) });
      if (r.ok && (await r.json()).lanUrl) return true;
    } catch (_) {}
    await sleep(2500);
  }
  return false;
}

async function startTunnel({ port, runtime, lanUrl, open }) {
  fs.writeFileSync(LOG_FILE, `[${new Date().toLocaleString()}] 공개 주소 만들기 기록\n`);
  const killTunnel = () => { try { tunnelProc && tunnelProc.kill(); } catch (_) {} };
  process.on('exit', killTunnel);
  process.on('SIGINT', () => { killTunnel(); process.exit(0); });
  process.on('SIGTERM', () => { killTunnel(); process.exit(0); });

  const NUL = IS_WIN ? 'NUL' : '/dev/null';
  const SSH = ['-o', 'StrictHostKeyChecking=no', '-o', `UserKnownHostsFile=${NUL}`, '-o', 'BatchMode=yes',
    '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3', '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=15'];
  const providers = [];
  const cf = await findCloudflared();
  if (cf) providers.push({ name: 'Cloudflare', tries: 2, cmd: cf,
    args: ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', `http://localhost:${port}`],
    re: /https:\/\/(?!api\.)[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/ });
  if (hasCommand('ssh')) {
    providers.push({ name: 'localhost.run', tries: 1, cmd: 'ssh',
      args: [...SSH, '-R', `80:localhost:${port}`, 'nokey@localhost.run'],
      re: /https:\/\/[a-z0-9-]+\.(?:lhr\.life|lhrtunnel\.link)/ });
    providers.push({ name: 'Pinggy (무료 60분)', tries: 1, cmd: 'ssh',
      args: [...SSH, '-p', '443', `-R0:localhost:${port}`, 'free.pinggy.io'],
      re: /https:\/\/[a-z0-9-]+\.[a-z]\.free\.pinggy\.(?:link|online|net)/ });
  }

  for (const pv of providers) {
    for (let t = 1; t <= pv.tries; t++) {
      console.log(`  공개 주소 만드는 중... [${pv.name}]`);
      const url = await runOnce(pv, port);
      if (url) {
        console.log('  주소가 바깥에서 열리는지 확인하는 중...');
        if (await reachable(url)) {
          runtime.publicUrl = url;
          console.log(`\n  ✅ 준비 완료! [${pv.name}] 와이파이가 달라도, 데이터(LTE/5G)로도 참가할 수 있어요.`);
          console.log(`  참가 주소: ${url}/p`);
          console.log('  (이 창을 닫으면 게임이 종료됩니다)\n');
          watchTunnel(pv, port, runtime);
          if (open) openBrowser(`http://localhost:${port}`);
          return;
        }
        console.log('    주소는 만들어졌지만 바깥에서 열리지 않아요.');
      }
      try { tunnelProc && tunnelProc.kill(); } catch (_) {}
      await sleep(2000);
    }
  }
  console.log('\n  [!] 이 컴퓨터의 인터넷 환경에서는 공개 주소를 만들 수 없었어요.');
  console.log('      (회사/학교 네트워크라면 보안 장비가 막고 있을 가능성이 커요)');
  console.log('      → 가장 확실한 방법: README의 "인터넷 서버에 올리기"를 이용하세요.');
  console.log('      → 지금은 같은 와이파이 전용으로 실행합니다: ' + lanUrl() + '\n');
  if (open) openBrowser(`http://localhost:${port}`);
}

// 게임 도중 연결 프로그램이 꺼지면 알려준다
function watchTunnel(pv, port, runtime) {
  const proc = tunnelProc;
  proc.on('exit', () => {
    if (proc !== tunnelProc) return;
    console.log('\n  [!] 인터넷 공개 주소 연결이 끊겼어요. 이 창을 닫고 시작하기.bat을 다시 실행해 주세요.\n');
    runtime.publicUrl = null;
  });
}

module.exports = { startTunnel, openBrowser };
