// 360°/VR 플레이어 : 마우스·터치·키보드·자이로·카드보드·WebXR 헤드셋
import * as THREE from '../lib/three.module.min.js';

const DEG = Math.PI / 180;
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장이 막힌 환경 */ } },
};

export class Player {
  constructor(root, cb = {}) {
    this.root = root;
    root.player = this;
    this.cb = cb;
    this.lon = 0; this.lat = 0; this.tLon = 0; this.tLat = 0;
    this.fov = 78;
    this.capOn = store.get('cap', '1') === '1';
    this.quality = store.get('quality', '4k');
    this.gyro = false;
    this.cardboard = false;
    this.ep = null;
    this._dom();
    this._three();
    this._input();
    this.renderer.setAnimationLoop(() => this._frame());
  }

  // ------------------------------------------------------------ 화면 구성
  _dom() {
    this.root.innerHTML = `
      <div class="vp" tabindex="0" role="application" aria-label="360도 영상 화면. 끌어서 둘러보세요."></div>
      <div class="p-hint" aria-hidden="true"><span class="hand"></span>화면을 끌어서 둘러보세요</div>
      <div class="p-msg" hidden></div>
      <div class="p-cap" aria-live="off"></div>
      <button class="p-big" aria-label="재생"><svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg></button>
      <div class="p-look" role="group" aria-label="바라볼 곳">
        <button data-look="-62" class="l-left">비유 보기</button><button data-look="0">정면</button><button data-look="58">설명판</button><button data-look="180">공정 지도</button>
      </div>
      <button class="p-exit" hidden aria-label="카드보드 화면 끝내기">나가기</button>
      <div class="p-bar">
        <button class="b-play" aria-label="재생/일시정지"><svg viewBox="0 0 24 24"><path class="i-play" d="M7 4.5v15l13-7.5z"/><path class="i-pause" d="M6 4.5h4.2v15H6zM13.8 4.5H18v15h-4.2z"/></svg></button>
        <input class="b-seek" type="range" min="0" max="1000" value="0" aria-label="재생 위치">
        <span class="b-time">0:00</span>
        <button class="b-mute" aria-label="소리 켜기/끄기"><svg viewBox="0 0 24 24"><path d="M3 9.5v5h4l5 4.5v-14L7 9.5z"/><path class="i-wave" d="M15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
        <button class="b-cap" aria-label="자막" aria-pressed="true">자막</button>
        <select class="b-q" aria-label="화질"><option value="4k">고화질</option><option value="sd">보통 화질</option></select>
        <button class="b-gyro" hidden>기울여 보기</button>
        <button class="b-card" hidden>카드보드</button>
        <button class="b-full" aria-label="전체 화면"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="b-vr" hidden>VR로 보기</button>
      </div>`;
    const q = s => this.root.querySelector(s);
    this.el = { vp: q('.vp'), hint: q('.p-hint'), msg: q('.p-msg'), cap: q('.p-cap'), big: q('.p-big'), play: q('.b-play'), seek: q('.b-seek'), time: q('.b-time'), mute: q('.b-mute'), capb: q('.b-cap'), q: q('.b-q'), gyro: q('.b-gyro'), card: q('.b-card'), full: q('.b-full'), vr: q('.b-vr'), exit: q('.p-exit') };
    const v = this.video = document.createElement('video');
    v.playsInline = true; v.setAttribute('webkit-playsinline', ''); v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.addEventListener('play', () => this._state());
    v.addEventListener('pause', () => this._state());
    v.addEventListener('timeupdate', () => this._time());
    v.addEventListener('ended', () => { this._state(); this.cb.onEnd?.(this.ep); });
    v.addEventListener('waiting', () => this.root.classList.add('loading'));
    for (const e of ['playing', 'canplay', 'seeked']) v.addEventListener(e, () => this.root.classList.remove('loading'));
    v.addEventListener('error', () => this._error());
    const E = this.el;
    E.big.onclick = E.play.onclick = () => this.toggle();
    E.seek.oninput = () => { if (v.duration) { v.currentTime = E.seek.value / 1000 * v.duration; this._time(); } };
    E.mute.onclick = () => { v.muted = !v.muted; this.root.classList.toggle('muted', v.muted); };
    E.capb.onclick = () => { this.capOn = !this.capOn; store.set('cap', this.capOn ? '1' : '0'); this._time(); };
    E.q.value = this.quality;
    E.q.onchange = () => { this.quality = E.q.value; store.set('quality', this.quality); this._source(); };
    E.full.onclick = () => this.fullscreen();
    E.vr.onclick = () => this.enterVR();
    E.gyro.onclick = () => this.toggleGyro();
    E.card.onclick = () => this.enterCardboard();
    E.exit.onclick = () => this.exitCardboard();
    this.root.querySelectorAll('[data-look]').forEach(b => b.onclick = () => this.look(+b.dataset.look));
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.cardboard) this.exitCardboard(); });
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (mobile && 'DeviceOrientationEvent' in window) { E.gyro.hidden = false; E.card.hidden = false; }
    navigator.xr?.isSessionSupported?.('immersive-vr').then(ok => { E.vr.hidden = !ok; if (ok) this.cb.onVR?.(); }).catch(() => {});
  }

  // ------------------------------------------------------------ 3D 장면
  _three() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local');
    this.el.vp.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.fov, 16 / 9, .1, 200);
    this.camera.layers.enable(1);
    this.tex = new THREE.VideoTexture(this.video);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false });
    const geo = (v0, v1) => {
      const g = new THREE.SphereGeometry(60, 96, 64);
      g.scale(-1, 1, 1);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
      return g;
    };
    const mk = (v0, v1, layer) => { const m = new THREE.Mesh(geo(v0, v1), mat); m.rotation.y = -Math.PI / 2; m.layers.set(layer); this.scene.add(m); return m; };
    this.mono = mk(0, 1, 0);
    this.eyeL = mk(.5, 1, 1);
    this.eyeR = mk(0, .5, 2);
    this._stereo(false);
    // 카드보드 두 눈 카메라
    this.camL = new THREE.PerspectiveCamera(86, 1, .1, 200); this.camL.layers.set(1);
    this.camR = new THREE.PerspectiveCamera(86, 1, .1, 200); this.camR.layers.set(2);
    this._vrUI();
    new ResizeObserver(() => this._resize()).observe(this.el.vp);
    this._resize();
  }

  _stereo(on) { this.isStereo = on; this.mono.visible = !on; this.eyeL.visible = this.eyeR.visible = on; }

  _resize() {
    if (this.renderer.xr.isPresenting) return;
    const w = this.el.vp.clientWidth || 2, h = this.el.vp.clientHeight || 2;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this._fov();
    for (const c of [this.camL, this.camR]) { c.aspect = (w / 2) / h; c.updateProjectionMatrix(); }
  }

  // 세로 화면에서는 가로 시야가 너무 좁아지지 않게 보정
  _fov() {
    const a = this.camera.aspect;
    let f = this.fov;
    if (a < 1.35) f = 2 * Math.atan(Math.tan(this.fov * DEG / 2) * Math.min(1.35 / a, 1.55)) / DEG;
    this.camera.fov = Math.min(108, f);
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ VR 안의 자막과 단추
  _vrUI() {
    const g = this.vrGroup = new THREE.Group();
    g.visible = false;
    this.scene.add(g);
    const plane = (w, h, px, py) => {
      const c = document.createElement('canvas'); c.width = px; c.height = py;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, depthTest: false }));
      m.renderOrder = 5; g.add(m);
      return { m, c, t, x: c.getContext('2d') };
    };
    this.vrCap = plane(1.75, .34, 1400, 272);
    this.vrCap.m.position.set(0, -.76, -1.5); this.vrCap.m.lookAt(0, 0, 0);
    this.vrBtn = plane(1.2, .22, 1200, 220);
    this.vrBtn.m.position.set(0, -1.12, -1.3); this.vrBtn.m.lookAt(0, 0, 0);
    this.vrButtons = ['이전', '재생', '다음', '나가기'];
    this.hover = -1;
    this._drawButtons();
    this.ray = new THREE.Raycaster();
    const line = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -2)]);
    this.ctrls = [0, 1].map(i => {
      const c = this.renderer.xr.getController(i);
      const l = new THREE.Line(line, new THREE.LineBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: .8 }));
      c.add(l);
      c.addEventListener('connected', e => { l.visible = e.data.targetRayMode === 'tracked-pointer'; c.userData.on = true; });
      c.addEventListener('disconnected', () => { c.userData.on = false; });
      c.addEventListener('selectstart', () => this._vrSelect(c));
      this.scene.add(c);
      return c;
    });
  }

  _hit(c) {
    c.updateMatrixWorld();
    const m = new THREE.Matrix4().extractRotation(c.matrixWorld);
    this.ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
    this.ray.ray.direction.set(0, 0, -1).applyMatrix4(m);
    const h = this.ray.intersectObject(this.vrBtn.m)[0];
    return h ? Math.min(3, Math.floor(h.uv.x * 4)) : -1;
  }

  _vrSelect(c) {
    const i = this._hit(c);
    if (i === 0) this.cb.onStep?.(-1);
    else if (i === 2) this.cb.onStep?.(1);
    else if (i === 3) this.renderer.xr.getSession()?.end();
    else this.toggle();
  }

  _drawButtons() {
    const { x, c, t } = this.vrBtn;
    this.vrButtons[1] = this.video.paused ? '재생' : '멈춤';
    x.clearRect(0, 0, c.width, c.height);
    this.vrButtons.forEach((s, i) => {
      x.fillStyle = i === this.hover ? '#FFD93D' : 'rgba(10,18,54,.86)';
      x.beginPath(); x.roundRect(i * 300 + 14, 24, 272, 172, 60); x.fill();
      x.lineWidth = 6; x.strokeStyle = '#8FB2FF'; x.stroke();
      x.fillStyle = i === this.hover ? '#16203F' : '#fff';
      x.font = '84px Jua, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(s, i * 300 + 150, 116);
    });
    t.needsUpdate = true;
  }

  _drawCap(s) {
    const { x, c, t } = this.vrCap;
    x.clearRect(0, 0, c.width, c.height);
    if (s) {
      x.font = '62px Jua, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const lines = []; let line = '';
      for (const w of s.split(' ')) { const n = line ? line + ' ' + w : w; if (x.measureText(n).width > 1240 && line) { lines.push(line); line = w; } else line = n; }
      lines.push(line);
      const W = Math.max(...lines.map(l => x.measureText(l).width)) + 110, H = lines.length * 84 + 50;
      x.fillStyle = 'rgba(8,13,40,.82)';
      x.beginPath(); x.roundRect((1400 - W) / 2, (272 - H) / 2, W, H, 44); x.fill();
      x.fillStyle = '#fff';
      lines.forEach((l, i) => x.fillText(l, 700, 136 + (i - (lines.length - 1) / 2) * 84));
    }
    t.needsUpdate = true;
  }

  // ------------------------------------------------------------ 입력
  _input() {
    const vp = this.el.vp;
    const pts = new Map();
    let pinch = 0, moved = 0;
    vp.addEventListener('pointerdown', e => { vp.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; this.el.hint.classList.add('off'); vp.classList.add('drag'); });
    vp.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.zoom((pinch - d) * .12);
        pinch = d;
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      const k = this.camera.fov / vp.clientHeight;
      this.tLon -= dx * k; this.tLat += dy * k;
      this.tLat = Math.max(-80, Math.min(80, this.tLat));
    });
    const up = e => { pts.delete(e.pointerId); pinch = 0; if (!pts.size) vp.classList.remove('drag'); };
    vp.addEventListener('pointerup', e => { up(e); if (moved < 6 && !this.cardboard) this.toggle(); });
    vp.addEventListener('pointercancel', up);
    vp.addEventListener('wheel', e => { if (e.ctrlKey || document.fullscreenElement) { e.preventDefault(); this.zoom(e.deltaY * .04); } }, { passive: false });
    vp.addEventListener('keydown', e => {
      const k = e.key;
      if (k === 'ArrowLeft') this.tLon -= 12; else if (k === 'ArrowRight') this.tLon += 12;
      else if (k === 'ArrowUp') this.tLat = Math.min(80, this.tLat + 8); else if (k === 'ArrowDown') this.tLat = Math.max(-80, this.tLat - 8);
      else if (k === ' ' || k === 'k') this.toggle(); else if (k === '+' || k === '=') this.zoom(-5); else if (k === '-') this.zoom(5);
      else if (k === 'f') this.fullscreen(); else return;
      e.preventDefault(); this.el.hint.classList.add('off');
    });
    this._onOri = e => { this.ori = e; };
  }

  zoom(d) { this.fov = Math.max(38, Math.min(95, this.fov + d)); this._fov(); }

  look(az) {
    if (this.gyro) this.gyroOff = undefined;
    let d = (az - this.tLon) % 360;
    if (d > 180) d -= 360; if (d < -180) d += 360;
    this.tLon += d; this.tLat = 0;
    this.el.hint.classList.add('off');
  }

  async _askGyro() {
    const D = window.DeviceOrientationEvent;
    if (D?.requestPermission) { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
    return !!D;
  }

  async toggleGyro(force) {
    const on = force ?? !this.gyro;
    if (on && !(await this._askGyro())) { this._msg('기울기 센서를 쓸 수 없어요. 화면을 끌어서 둘러보세요.', 3500); return false; }
    this.gyro = on;
    this.gyroOff = undefined;
    window[on ? 'addEventListener' : 'removeEventListener']('deviceorientation', this._onOri);
    this.el.gyro.setAttribute('aria-pressed', on);
    return on;
  }

  _gyroQuat(out) {
    const e = this.ori;
    if (!e || e.alpha == null) return false;
    const zee = new THREE.Vector3(0, 0, 1), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    const so = (screen.orientation?.angle ?? window.orientation ?? 0) * DEG;
    out.setFromEuler(new THREE.Euler(e.beta * DEG, e.alpha * DEG, -e.gamma * DEG, 'YXZ')).multiply(q1).multiply(q0.setFromAxisAngle(zee, -so));
    if (this.gyroOff === undefined) {                       // 시작할 때 정면을 0도로
      const d = new THREE.Vector3(0, 0, -1).applyQuaternion(out);
      this.gyroOff = Math.atan2(d.x, -d.z) / DEG;
      this.tLon = this.lon = 0;
    }
    out.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (this.gyroOff - this.lon) * DEG));
    return true;
  }

  // ------------------------------------------------------------ 재생
  load(ep, { autoplay = false } = {}) {
    this.ep = ep;
    this.root.querySelector('.l-left').textContent = ep.prefix === 'eq' ? '핵심 부품' : '비유 보기';
    this.segIdx = -2;
    this.el.msg.hidden = true;
    this.tLon = this.lon = 0; this.tLat = this.lat = 0; this.gyroOff = undefined;
    this.root.style.setProperty('--c', ep.color);
    this._source(0, autoplay);
    this._time(); this._state();
  }

  _src() { return `video/${this.ep.prefix || 'ep'}${this.ep.id}_${this.isStereo ? '3d' : this.quality}.mp4`; }

  _source(at = this.video.currentTime, play = !this.video.paused) {
    if (!this.ep) return;
    const v = this.video;
    this.root.classList.add('loading');
    v.src = this._src();
    v.load();
    if (at) v.addEventListener('loadedmetadata', () => { v.currentTime = at; }, { once: true });
    if (play) this.play();
  }

  play() { return this.video.play().catch(() => this._state()); }
  toggle() { if (this.video.ended) this.video.currentTime = 0; this.video.paused ? this.play() : this.video.pause(); }
  stop() { this.video.pause(); if (this.gyro) this.toggleGyro(false); }

  _state() {
    this.root.classList.toggle('playing', !this.video.paused);
    this.root.classList.toggle('ended', this.video.ended);
    if (this.vrBtn) this._drawButtons();
  }

  _time() {
    const v = this.video, d = v.duration || this.ep?.duration || 0, t = v.currentTime;
    if (d) this.el.seek.value = t / d * 1000;
    this.el.seek.style.setProperty('--p', d ? t / d : 0);
    const f = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    this.el.time.textContent = `${f(t)} / ${f(d)}`;
    const segs = this.ep?.segments || [];
    let i = segs.findIndex(s => t >= s.start - .1 && t < s.end + .45);
    if (!this.capOn) i = -1;
    this.el.capb.setAttribute('aria-pressed', this.capOn);
    if (i !== this.segIdx) {
      this.segIdx = i;
      const s = i < 0 ? '' : segs[i].text;
      this.el.cap.textContent = s;
      this.el.cap.classList.toggle('on', !!s);
      this._drawCap(s);
    }
    if (d && t / d > .85) this.cb.onWatched?.(this.ep);
  }

  _error() {
    this.root.classList.remove('loading');
    if (!this.isStereo && this.quality === '4k') {          // 4K를 못 푸는 기기 → 보통 화질
      this.quality = 'sd'; this.el.q.value = 'sd'; this._source(this.video.currentTime || 0, true);
      this._msg('이 기기에 맞춰 보통 화질로 바꿨어요.', 3000);
    } else if (this.isStereo) {
      this._stereo(false); this._source(this.video.currentTime || 0, true);
    } else this._msg(location.protocol === 'file:' ? '영상을 열 수 없어요. 폴더의 start.bat으로 실행해 주세요.' : '영상을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
  }

  _msg(s, ms) { const m = this.el.msg; m.textContent = s; m.hidden = false; clearTimeout(this._mt); if (ms) this._mt = setTimeout(() => { m.hidden = true; }, ms); }

  fullscreen() { document.fullscreenElement ? document.exitFullscreen() : this.root.requestFullscreen?.().catch(() => {}); }

  // ------------------------------------------------------------ VR
  async enterVR() {
    try {
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
      this._stereo(true);
      this._source(this.video.currentTime, true);
      await document.fonts?.load('60px Jua', '자막').catch(() => {});
      this._drawCap(this.el.cap.textContent); this._drawButtons();
      await this.renderer.xr.setSession(s);
      this.vrGroup.visible = true;
      s.addEventListener('end', () => {
        this.vrGroup.visible = false;
        const t = this.video.currentTime;
        this._stereo(false);
        this._source(t, false);
        this._resize();
      });
    } catch { this._stereo(false); this._msg('VR 기기를 찾지 못했어요. 헤드셋 연결을 확인해 주세요.', 4000); }
  }

  async enterCardboard() {
    if (!(await this.toggleGyro(true))) return;
    this.cardboard = true;
    this._stereo(true);
    this._source(this.video.currentTime, true);
    this.root.classList.add('card');
    this.el.exit.hidden = false;
    try { await this.root.requestFullscreen?.(); await screen.orientation?.lock?.('landscape'); } catch { /* iOS 등 */ }
    this._resize();
  }

  exitCardboard() {
    if (!this.cardboard) return;
    this.cardboard = false;
    this.root.classList.remove('card');
    this.el.exit.hidden = true;
    const t = this.video.currentTime, p = !this.video.paused;
    this._stereo(false);
    this._source(t, p);
    this.toggleGyro(false);
    if (document.fullscreenElement) document.exitFullscreen();
    try { screen.orientation?.unlock?.(); } catch { /* 무시 */ }
    this._resize();
  }

  // ------------------------------------------------------------ 매 프레임
  _frame() {
    const r = this.renderer;
    if (r.xr.isPresenting) {
      let h = -1;
      for (const c of this.ctrls) if (c.userData.on) h = Math.max(h, this._hit(c));
      if (h !== this.hover) { this.hover = h; this._drawButtons(); }
      r.render(this.scene, this.camera);
      return;
    }
    if (!this.el.vp.offsetParent && !document.fullscreenElement) return;
    this.lon += (this.tLon - this.lon) * .18;
    this.lat += (this.tLat - this.lat) * .18;
    const q = new THREE.Quaternion();
    if (!(this.gyro && this._gyroQuat(q))) q.setFromEuler(new THREE.Euler(this.lat * DEG, -this.lon * DEG, 0, 'YXZ'));
    this.camera.quaternion.copy(q);
    if (this.cardboard) {
      const s = r.getSize(new THREE.Vector2()), w = s.x / 2;
      r.setScissorTest(true);
      [this.camL, this.camR].forEach((c, i) => {
        c.quaternion.copy(q);
        r.setViewport(i * w, 0, w, s.y); r.setScissor(i * w, 0, w, s.y);
        r.render(this.scene, c);
      });
      r.setScissorTest(false);
      r.setViewport(0, 0, s.x, s.y);
    } else r.render(this.scene, this.camera);
  }
}
