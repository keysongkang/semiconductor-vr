// 수업 모드: 선생님 화면이 학생 화면을 이끈다 (영상 선택 · 재생/멈춤 · 재생 위치 · 바라볼 곳 · 조작 잠금)
// 공개 MQTT 중계 서버(WebSocket, https와 같은 방식)를 거친다. 기기끼리 직접 잇지 않으므로
// 공유기의 기기 간 차단(AP 격리)이나 NAT와 상관없이 연결된다. 영상은 각자 기기에서 재생하고 "상태"만 주고받는다.
// 선생님: ?teacher 또는 '선생님께'의 [수업 모드 시작]   학생: ?room=1234 (QR) 또는 ?join
import { CardTest } from './cardtest.js';
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
const ROOT = 'sand-adventure-vr/k7q2/';
const $ = s => document.querySelector(s);
const player = () => $('#player')?.player || null;
const onStation = () => /^#\/\d/.test(location.hash);
const ss = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* 무시 */ } } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

let libs;
function loadLibs() {
  if (libs) return libs;
  const add = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  libs = Promise.all([add('lib/mqtt.min.js'), add('lib/qrcode-generator.js')]);
  return libs;
}

// 중계 서버 하나에 연결 (끊기면 스스로 다시 연결)
function client(url, opts = {}) {
  return mqtt.connect(url, { clientId: 'sa-' + uid(), keepalive: 30, connectTimeout: 8000, reconnectPeriod: 2500, clean: true, ...opts });
}
const pub = (c, topic, obj, retain = false) => { if (c.connected) c.publish(topic, obj == null ? '' : JSON.stringify(obj), { qos: 0, retain }); };

function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }

// ============================================================ 선생님
const T = { clients: [], studs: new Map(), code: '', lock: false, timer: 0, hooked: null, on: false };

async function startTeacher() {
  if (T.on) { $('#cls-t')?.classList.remove('min'); return; }
  T.on = true;
  await loadLibs();
  const panel = el(`
    <aside id="cls-t" class="cls-panel" aria-label="수업 모드 (선생님)">
      <header><b>수업 모드</b><span class="cls-dot"></span><button class="cls-min" aria-label="접기">–</button></header>
      <div class="cls-body">
        <div class="cls-room"><div><small>방 번호</small><strong class="cls-code">····</strong><small class="cls-n">학생 0명</small></div><div class="cls-qr"></div></div>
        <p class="cls-join"></p>
        <p class="cls-help">이 화면에서 영상을 고르고 재생하면 학생 화면이 똑같이 따라와요.</p>
        <div class="cls-btns">
          <button data-a="play">▶ 재생</button><button data-a="pause">❚❚ 멈춤</button><button data-a="restart">처음부터</button>
          <button data-a="back">−10초</button><button data-a="fwd">+10초</button><button data-a="look">모두 여기 보기</button>
        </div>
        <label class="cls-lock"><input type="checkbox"> 학생 조작 잠금</label>
        <ul class="cls-list"></ul>
        <button class="cls-end">수업 끝내기</button>
      </div>
    </aside>`);
  document.body.appendChild(panel);
  panel.querySelector('.cls-min').onclick = () => panel.classList.toggle('min');
  panel.querySelector('.cls-lock input').onchange = e => { T.lock = e.target.checked; broadcast(); };
  panel.querySelector('.cls-end').onclick = endTeacher;
  panel.querySelectorAll('[data-a]').forEach(b => b.onclick = () => teacherAction(b.dataset.a));
  openRoom(ss.get('cls-code') || randomCode());
  addEventListener('hashchange', () => setTimeout(broadcast, 300));
  T.timer = setInterval(() => { hookPlayer(); broadcast(); }, 2000);
}

const randomCode = () => String(Math.floor(1000 + Math.random() * 9000));

function openRoom(code) {
  T.code = code; ss.set('cls-code', code);
  const base = ROOT + code, p = $('#cls-t');
  const url = `${location.origin}${location.pathname}?room=${code}`;
  p.querySelector('.cls-code').textContent = code;
  p.querySelector('.cls-join').innerHTML = `학생: 이 QR을 찍으면 바로 연결돼요. 또는 <b>${esc(location.host + location.pathname)}?join</b> 에서 <b>${code}</b> 입력`;
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  p.querySelector('.cls-qr').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
  const help = p.querySelector('.cls-help');
  help.textContent = '중계 서버에 연결하는 중…';
  T.clients = BROKERS.map(u => {                        // 학생이 어느 서버에 붙어도 되도록 모든 서버에 보낸다
    const c = client(u);
    c.on('connect', () => {
      c.subscribe(base + '/p/+');
      pub(c, base + '/state', state(), true);
      p.classList.add('on');
      help.textContent = '이 화면에서 영상을 고르고 재생하면 학생 화면이 똑같이 따라와요.';
    });
    c.on('message', (topic, buf) => {
      const id = topic.split('/').pop(), txt = buf.toString();
      if (!txt) T.studs.delete(id); else { try { T.studs.set(id, JSON.parse(txt)); } catch { /* 무시 */ } }
      roster();
    });
    c.on('offline', () => { if (!T.clients.some(x => x.connected)) { p.classList.remove('on'); help.textContent = '중계 서버와 연결이 끊겼어요. 다시 연결하는 중…'; } });
    return c;
  });
}

function roster() {
  const p = $('#cls-t'); if (!p) return;
  const list = [...T.studs.values()];
  p.querySelector('.cls-n').textContent = `학생 ${list.length}명`;
  p.querySelector('.cls-list').innerHTML = list.map((s, i) => `<li>${esc(s.name || `학생 ${i + 1}`)}</li>`).join('');
}

function hookPlayer() {                                 // 선생님이 직접 재생·멈춤·이동하면 바로 전달
  const pl = player();
  if (!pl || T.hooked === pl.video) return;
  T.hooked = pl.video;
  for (const ev of ['play', 'pause', 'seeked']) pl.video.addEventListener(ev, () => broadcast());
}

function state() {
  const pl = player(), v = pl?.video;
  return { type: 'state', hash: location.hash || '#/', playing: !!(v && onStation() && !v.paused), t: v ? v.currentTime : 0, lock: T.lock, ts: Date.now() };
}

function broadcast(msg = state()) {
  if (T.ending && msg.type !== 'end') return;
  const base = ROOT + T.code;
  for (const c of T.clients) {
    if (msg.type === 'look') pub(c, base + '/cmd', msg);
    else pub(c, base + '/state', msg, true);              // 남겨 두기(retain): 늦게 들어온 학생도 바로 지금 상태를 받는다
  }
}

function teacherAction(a) {
  const pl = player(), v = pl?.video;
  if (a === 'look') { if (pl) broadcast({ type: 'look', lon: pl.tLon, lat: pl.tLat }); return; }
  if (!v || !onStation()) { alert('먼저 영상을 하나 골라 주세요.'); return; }
  if (a === 'play') pl.play(); else if (a === 'pause') v.pause();
  else if (a === 'restart') { v.currentTime = 0; pl.play(); }
  else if (a === 'back') v.currentTime = Math.max(0, v.currentTime - 10);
  else if (a === 'fwd') v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 10);
  setTimeout(broadcast, 120);
}

function endTeacher() {
  clearInterval(T.timer); T.ending = true;
  broadcast({ type: 'end', ts: Date.now() });
  setTimeout(() => { for (const c of T.clients) c.end(); T.clients = []; T.studs.clear(); T.on = false; T.ending = false; clearInterval(T.timer); $('#cls-t')?.remove(); }, 600);
}

// ============================================================ 학생
const MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const S = { card: false, test: null, perm: Promise.resolve(false), c: null, id: uid(), code: '', name: '', last: null, ended: false, ok: false };

function joinDialog(code = '') {
  if ($('#cls-join')) return;
  document.body.classList.add('cls-student');
  const d = el(`
    <div id="cls-join" class="cls-entry" role="dialog" aria-modal="true" aria-labelledby="clsJH">
      <form class="cls-card">
        <div class="cls-logo">모래알의 대모험</div>
        <h2 id="clsJH">수업 참여</h2>
        <label><span>방 번호</span><input name="code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required value="${esc(code)}" placeholder="0000" autocomplete="off"></label>
        <button class="btn cls-go">참여하기</button>
        <p class="cls-sub">선생님 화면에 보이는 숫자 4개를 넣어요</p>
      </form>
    </div>`);
  document.body.appendChild(d);
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    S.code = String(new FormData(e.target).get('code')).trim();
    // 이 한 번의 눌림 안에서 전체화면 · 가로 고정 · 기울기 센서 권한을 모두 받는다 (브라우저는 눌린 순간에만 허락)
    try { document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {}); } catch { /* iPhone 등 */ }
    const D = window.DeviceOrientationEvent;
    S.perm = !MOBILE ? Promise.resolve(false) : D?.requestPermission ? D.requestPermission().then(x => x === 'granted').catch(() => false) : Promise.resolve(!!D);
    S.perm.then(ok => { window.__gyroOK = ok; S.card = ok; document.body.classList.toggle('cls-card', ok); });
    d.remove();
    const v = player()?.video;                          // 이 눌림으로 재생 권한을 미리 얻어 둔다 (iPhone)
    if (v && v.paused) v.play().then(() => { if (!S.last?.playing) v.pause(); }).catch(() => {});
    waiting(true, '연결하는 중…', '잠시만 기다려 주세요');
    connectStudent();
  };
  if (!code) d.querySelector('[name=code]').focus();
}

function waiting(on, h = '연결됐어요!', sub = '선생님이 영상을 고를 때까지 기다려 주세요') {   // 선생님이 영상을 고르기 전 / 영상 밖에 있을 때: 시험용 VR
  let host = $('#cls-test');
  if (on && !host) {
    host = el('<div id="cls-test" class="ct"></div>');
    document.body.appendChild(host);
    S.test = new CardTest(host);
    host.addEventListener('pointerup', () => { if (S.card && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); });
    S.perm.then(ok => { if (ok) S.test.enterCardboard(true); });
  }
  if (!host) return;
  if (on) { S.test.setMessage(h, sub); if (host.hidden) { host.hidden = false; const pl = player(); pl?.video?.pause(); } }
  else host.hidden = true;
}

async function connectStudent() {
  await loadLibs();
  badge('선생님과 연결하는 중…', 'wait');
  S.ended = false;
  const base = ROOT + S.code, me = base + '/p/' + S.id;
  let i = 0;
  const go = () => {
    const c = S.c = client(BROKERS[i], { will: { topic: me, payload: '', retain: true, qos: 0 } });
    const fail = setTimeout(() => { if (!c.connected && S.c === c && BROKERS.length > 1) { c.end(true); i = (i + 1) % BROKERS.length; go(); } }, 9000);
    c.on('connect', () => {
      clearTimeout(fail);
      c.subscribe([base + '/state', base + '/cmd']);
      pub(c, me, { name: S.name || '' }, true);
      badge(`${S.code}번 수업에 연결됨`, 'ok');
      clearTimeout(S.nf); S.nf = setTimeout(() => { if (!S.fresh) { waiting(true, `${S.code}번 수업을 찾고 있어요`, '방 번호가 맞는지, 선생님이 수업 모드를 켰는지 확인해 주세요'); } }, 6000);
    });
    c.on('message', (topic, buf) => { const txt = buf.toString(); if (!txt) return; try { apply(JSON.parse(txt)); } catch { /* 무시 */ } });
    c.on('offline', () => { if (!S.ended) badge('연결이 끊겼어요 · 다시 연결 중', 'bad'); });
  };
  go();
  addEventListener('pagehide', () => { if (S.c?.connected) S.c.publish(me, '', { retain: true }); });
}

function badge(text, kind) {
  let b = $('#cls-badge');
  if (!b) { b = el('<button id="cls-badge" class="cls-badge" aria-live="polite"></button>'); document.body.appendChild(b); b.onclick = () => { if (b.dataset.k === 'bad') location.reload(); }; }
  b.textContent = text; b.dataset.k = kind || '';
}

let tapAsk = null;
function needTap() {                                    // 자동 재생이 막힌 기기: 한 번 눌러 주기
  if (tapAsk) return;
  tapAsk = el('<button class="cls-tap">화면을 톡 눌러 선생님과 함께 보기</button>');
  tapAsk.onclick = () => { tapAsk.remove(); tapAsk = null; const pl = player(); if (pl && S.last?.playing) pl.play(); };
  document.body.appendChild(tapAsk);
}

function apply(m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'end') {
    if (Date.now() - (m.ts || 0) > 120000) return;       // 예전 수업이 남긴 끝 표시는 무시
    S.ended = true; setLock(false); waiting(false); document.body.classList.remove('cls-student'); badge('수업이 끝났어요 · 자유롭게 둘러보세요', 'ok'); S.c?.end(); return;
  }
  if (m.type === 'look') { lookAt(m.lon, m.lat); return; }
  if (m.type !== 'state') return;
  if (S.ended) return;
  if (Date.now() - (m.ts || 0) > 120000) return;         // 오래된 상태(다른 날 같은 번호)는 무시
  S.fresh = true;
  S.last = m;
  setLock(!!m.lock);
  const isEp = /^#\/\d/.test(m.hash);
  waiting(!isEp);                                       // 선생님이 영상 밖(첫 화면 등)에 있으면 기다림 화면
  if (!isEp) { player()?.video?.pause(); return; }
  if ((location.hash || '#/') !== m.hash) { location.hash = m.hash; return; }   // 영상이 바뀌면 다음 상태에서 맞춘다
  const pl = player(), v = pl?.video;
  if (!v || !onStation() || v.readyState < 1) return;
  const target = m.t + (m.playing ? .25 : 0);
  if (Math.abs(v.currentTime - target) > (m.playing ? 1.2 : .4)) v.currentTime = target;
  if (S.card && !pl.cardboard) pl.cardboardNow();      // 선생님이 영상을 고르면 그대로 카드보드 화면으로
  pl.followPlay = m.playing;
  if (m.playing && v.paused) { if (S.card) pl.play(); else v.play().catch(needTap); }
  else if (!m.playing && !v.paused) v.pause();
}

function setLock(on) {
  document.body.classList.toggle('cls-locked', on);
  const pl = player(); if (pl) pl.locked = on;
}

function lookAt(lon, lat) {
  const pl = player(); if (!pl) return;
  if (!pl.gyro && !pl.cardboard) { pl.look(lon); pl.tLat = lat; return; }
  const DEG = Math.PI / 180, f = { x: 0, z: -1 };
  const q = pl.camera.quaternion, x = 2 * (q.x * q.z + q.w * q.y), z = 1 - 2 * (q.x * q.x + q.y * q.y);   // 카메라 정면 방향
  f.x = -x; f.z = -z;
  const now = -Math.atan2(-f.x, -f.z) / DEG;
  let d = ((lon - now) % 360 + 540) % 360 - 180;
  const s = Math.abs(d) < 20 ? '선생님이 가리키는 곳: 바로 앞이에요' : `선생님이 가리키는 곳: ${d > 0 ? '오른쪽 →' : '← 왼쪽'}으로 ${Math.round(Math.abs(d))}도`;
  if (pl.cardboard) pl._note(s, 3000); else pl._msg(s, 3000);
}

// ============================================================ 시작
function init() {
  const q = new URLSearchParams(location.search);
  if (q.has('teacher')) startTeacher();
  else if (q.get('room') || q.has('join')) joinDialog((q.get('room') || '').replace(/\D/g, '').slice(0, 4));
  $('#classStart')?.addEventListener('click', startTeacher);
  $('#classJoin')?.addEventListener('click', e => { e.preventDefault(); joinDialog(); });
  // 영상이 바뀐 뒤 마지막 상태를 다시 맞추기
  addEventListener('hashchange', () => setTimeout(() => { if (S.last && S.c?.connected) apply(S.last); }, 900));
  setInterval(() => { if (S.last && S.c?.connected) apply(S.last); }, 1500);
}
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();
