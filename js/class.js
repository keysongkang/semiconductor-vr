// 수업 모드: 선생님 화면이 학생 화면을 이끈다 (영상 선택 · 재생/멈춤 · 재생 위치 · 바라볼 곳 · 조작 잠금)
// PeerJS(WebRTC 데이터 채널). 영상은 각자 기기에서 재생하고, 선생님의 "상태"만 주고받는다.
// 선생님: 주소 끝에 ?teacher 또는 '선생님께'의 [수업 모드 시작]   학생: ?room=1234 (QR) 또는 [수업 참여]
const PREFIX = 'sand-adventure-room-';
const $ = s => document.querySelector(s);
const player = () => $('#player')?.player || null;
const onStation = () => /^#\/\d/.test(location.hash);
const ss = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* 무시 */ } } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let libs;
function loadLibs() {
  if (libs) return libs;
  const add = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  libs = Promise.all([add('lib/peerjs.min.js'), add('lib/qrcode-generator.js')]);
  return libs;
}

function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }

// ============================================================ 선생님
const T = { peer: null, conns: new Map(), code: '', lock: false, timer: 0, hooked: null };

async function startTeacher() {
  if (T.peer) { $('#cls-t')?.classList.remove('min'); return; }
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

function openRoom(code, tries = 0) {
  T.code = code;
  const peer = T.peer = new Peer(PREFIX + code, { debug: 0 });
  const help = $('#cls-t .cls-help');
  if (help && tries) help.textContent = `방을 여는 중… (${tries + 1}번째 시도)`;
  clearTimeout(T.openTimer);
  T.openTimer = setTimeout(() => {                         // 연결 서버가 늦으면 새 번호로 다시
    if (peer.open || T.peer !== peer) return;
    peer.destroy(); openRoom(randomCode(), tries + 1);
  }, 8000);
  peer.on('open', () => {
    clearTimeout(T.openTimer);
    if (help) help.textContent = '이 화면에서 영상을 고르고 재생하면 학생 화면이 똑같이 따라와요.';
    ss.set('cls-code', code);
    const url = `${location.origin}${location.pathname}?room=${code}`;
    const p = $('#cls-t');
    p.querySelector('.cls-code').textContent = code;
    p.querySelector('.cls-join').innerHTML = `학생: QR을 찍거나 <b>${esc(location.host + location.pathname)}</b> 에서 [수업 참여] → <b>${code}</b>`;
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    p.querySelector('.cls-qr').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
    p.classList.add('on');
  });
  peer.on('connection', c => {
    c.on('open', () => { T.conns.set(c, { name: '' }); roster(); c.send(state()); });
    c.on('data', d => { if (d?.type === 'hello') { T.conns.set(c, { name: String(d.name || '').slice(0, 20) }); roster(); } });
    const gone = () => { T.conns.delete(c); roster(); };
    c.on('close', gone); c.on('error', gone);
  });
  peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* 무시 */ } });
  peer.on('error', e => {
    if (e.type === 'unavailable-id') { clearTimeout(T.openTimer); peer.destroy(); openRoom(randomCode(), tries + 1); }
    else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') $('#cls-t .cls-help').textContent = '연결 서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요.';
  });
}

function roster() {
  const p = $('#cls-t'); if (!p) return;
  const list = [...T.conns.values()];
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
  return { type: 'state', hash: location.hash || '#/', playing: !!(v && onStation() && !v.paused), t: v ? v.currentTime : 0, lock: T.lock };
}

function broadcast(msg = state()) { for (const c of T.conns.keys()) if (c.open) c.send(msg); }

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
  broadcast({ type: 'end' });
  setTimeout(() => { T.peer?.destroy(); T.peer = null; T.conns.clear(); clearInterval(T.timer); $('#cls-t')?.remove(); }, 300);
}

// ============================================================ 학생
const S = { peer: null, conn: null, code: '', name: '', last: null, retry: 0, ended: false };

function joinDialog(code = '') {
  if ($('#cls-join')) return;
  const d = el(`
    <div id="cls-join" class="cls-modal" role="dialog" aria-modal="true" aria-labelledby="clsJH">
      <form class="cls-card">
        <h2 id="clsJH">수업 참여</h2>
        <label>방 번호<input name="code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required value="${esc(code)}" placeholder="선생님 화면의 숫자 4개"></label>
        <label>이름 (쓰지 않아도 돼요)<input name="name" maxlength="20" placeholder="예: 3번 김모래"></label>
        <div class="cls-row"><button type="button" class="btn ghost cls-x">닫기</button><button class="btn">참여하기</button></div>
      </form>
    </div>`);
  document.body.appendChild(d);
  d.querySelector('.cls-x').onclick = () => d.remove();
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    S.code = String(f.get('code')).trim(); S.name = String(f.get('name') || '').trim();
    d.remove();
    const v = player()?.video;                          // 이 눌림으로 재생 권한을 미리 얻어 둔다 (iPhone)
    if (v && v.paused) v.play().then(() => { if (!S.last?.playing) v.pause(); }).catch(() => {});
    connectStudent();
  };
  d.querySelector(code ? '[name=name]' : '[name=code]').focus();
}

async function connectStudent() {
  await loadLibs();
  badge('선생님과 연결하는 중…', 'wait');
  S.ended = false;
  if (!S.peer || S.peer.destroyed) {
    S.peer = new Peer({ debug: 0 });
    S.peer.on('error', e => { if (e.type === 'peer-unavailable') { badge(`${S.code}번 방을 찾지 못했어요`, 'bad'); retry(); } else if (e.type !== 'unavailable-id') { badge('연결이 끊겼어요 · 다시 연결 중', 'bad'); retry(); } });
    S.peer.on('disconnected', () => { try { S.peer.reconnect(); } catch { /* 무시 */ } });
    await new Promise(ok => S.peer.on('open', ok));
  }
  const c = S.conn = S.peer.connect(PREFIX + S.code, { reliable: true });
  c.on('open', () => { S.retry = 0; c.send({ type: 'hello', name: S.name }); badge(`${S.code}번 수업 · 선생님 화면을 따라가요`, 'ok'); });
  c.on('data', apply);
  c.on('close', () => { if (!S.ended) { badge('연결이 끊겼어요 · 다시 연결 중', 'bad'); retry(); } });
}

function retry() {
  if (S.ended) return;
  clearTimeout(S.rt);
  S.rt = setTimeout(() => { if (!S.conn?.open) connectStudent(); }, Math.min(10000, 2000 + 1000 * S.retry++));
}

function badge(text, kind) {
  let b = $('#cls-badge');
  if (!b) { b = el('<button id="cls-badge" class="cls-badge" aria-live="polite"></button>'); document.body.appendChild(b); b.onclick = () => { if (kind === 'bad') connectStudent(); }; }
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
  if (m.type === 'end') { S.ended = true; setLock(false); badge('수업이 끝났어요 · 자유롭게 둘러보세요', 'ok'); S.conn?.close(); return; }
  if (m.type === 'look') { lookAt(m.lon, m.lat); return; }
  if (m.type !== 'state') return;
  S.last = m;
  setLock(!!m.lock);
  if ((location.hash || '#/') !== m.hash) { location.hash = m.hash; return; }   // 영상이 바뀌면 다음 상태에서 맞춘다
  const pl = player(), v = pl?.video;
  if (!v || !onStation() || v.readyState < 1) return;
  const target = m.t + (m.playing ? .25 : 0);
  if (Math.abs(v.currentTime - target) > (m.playing ? 1.2 : .4)) v.currentTime = target;
  if (m.playing && v.paused) v.play().catch(needTap);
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
  else if (q.get('room')) joinDialog(q.get('room').replace(/\D/g, '').slice(0, 4));
  $('#classStart')?.addEventListener('click', startTeacher);
  $('#classJoin')?.addEventListener('click', e => { e.preventDefault(); joinDialog(); });
  // 영상이 바뀐 뒤 마지막 상태를 다시 맞추기
  addEventListener('hashchange', () => setTimeout(() => { if (S.last && S.conn?.open) apply(S.last); }, 900));
  setInterval(() => { if (S.last && S.conn?.open) apply(S.last); }, 1500);
}
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();
