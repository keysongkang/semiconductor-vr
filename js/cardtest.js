// 기다리는 동안 보는 시험용 VR: 전남대 엠블럼 동전이 빙글빙글 돈다.
// 끌어서 둘러보기 · 기울여 보기 · 카드보드(두 눈 화면)를 미리 시험해 볼 수 있다.
import * as THREE from '../lib/three.module.min.js';

const DEG = Math.PI / 180;

export class CardTest {
  constructor(host) {
    this.host = host;
    this.lon = 0; this.lat = 0; this.gyro = false; this.cardboard = false; this.ori = null; this.off = undefined;
    host.innerHTML = `
      <div class="ct-vp"></div>
      <div class="ct-top"><b>연결됐어요!</b><span>선생님이 영상을 고를 때까지 VR을 미리 시험해 보세요</span></div>
      <div class="ct-bar"><button class="ct-gyro">기울여 보기</button><button class="ct-card">카드보드로 보기</button></div>
      <button class="ct-exit" hidden>나가기</button>`;
    const q = s => host.querySelector(s);
    this.vp = q('.ct-vp');
    q('.ct-gyro').onclick = () => this.toggleGyro();
    q('.ct-card').onclick = () => this.enterCardboard();
    q('.ct-exit').onclick = () => this.exitCardboard();
    this.exitBtn = q('.ct-exit');
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (!mobile) q('.ct-bar').hidden = true;
    this._scene();
    this._input();
    this._onOri = e => { this.ori = e; };
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.cardboard) this.exitCardboard(true); });
    this.renderer.setAnimationLoop(t => this._frame(t));
  }

  _scene() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.vp.appendChild(r.domElement);
    const s = this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(75, 1, .05, 100);
    this.camL = new THREE.PerspectiveCamera(86, 1, .05, 100);
    this.camR = new THREE.PerspectiveCamera(86, 1, .05, 100);
    // 하늘: 남색 그라데이션 + 별 + 위도·경도 선
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 1024); g.addColorStop(0, '#1b2a78'); g.addColorStop(.5, '#0b1440'); g.addColorStop(1, '#050a24');
    x.fillStyle = g; x.fillRect(0, 0, 2048, 1024);
    for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * .7 + .2})`; x.fillRect(Math.random() * 2048, Math.random() * 600, 2, 2); }
    x.strokeStyle = 'rgba(143,178,255,.22)'; x.lineWidth = 2;
    for (let i = 0; i <= 24; i++) { x.beginPath(); x.moveTo(i * 2048 / 24, 0); x.lineTo(i * 2048 / 24, 1024); x.stroke(); }
    for (let j = 1; j < 12; j++) { x.beginPath(); x.moveTo(0, j * 1024 / 12); x.lineTo(2048, j * 1024 / 12); x.stroke(); }
    const sky = new THREE.CanvasTexture(c); sky.colorSpace = THREE.SRGBColorSpace;
    const sg = new THREE.SphereGeometry(40, 64, 32); sg.scale(-1, 1, 1);
    s.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: sky })));
    // 바닥 고리
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.5, 96), new THREE.MeshBasicMaterial({ color: 0xffb238, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(0, -1.2, -3); s.add(ring);
    // 방향 표지판: 고개를 돌리면 보이는지 확인
    const sign = (txt, az) => {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 200;
      const cx = cv.getContext('2d');
      cx.fillStyle = 'rgba(255,255,255,.92)'; cx.beginPath(); cx.roundRect(8, 8, 496, 184, 60); cx.fill();
      cx.fillStyle = '#16203f'; cx.font = '110px Jua, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(txt, 256, 106);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, .51), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
      const a = az * DEG; m.position.set(Math.sin(a) * 5, az === 0 ? 1.25 : 0, -Math.cos(a) * 5); m.lookAt(0, m.position.y, 0);
      s.add(m); return { m, cv, t };
    };
    this.signs = [sign('오른쪽', 90), sign('뒤', 180), sign('왼쪽', -90)];
    this.msgCv = document.createElement('canvas'); this.msgCv.width = 1400; this.msgCv.height = 300;
    this.msgT = new THREE.CanvasTexture(this.msgCv); this.msgT.colorSpace = THREE.SRGBColorSpace;
    const mm = new THREE.Mesh(new THREE.PlaneGeometry(2.8, .6), new THREE.MeshBasicMaterial({ map: this.msgT, transparent: true }));
    mm.position.set(0, 1.45, -3); s.add(mm);
    this.setMessage('연결됐어요!', '선생님이 영상을 고를 때까지 기다려 주세요');
    document.fonts?.load('110px Jua', '앞오른쪽뒤왼').then(() => { this.setMessage(this._m?.[0], this._m?.[1]); }).catch(() => {});
    document.fonts?.load('110px Jua', '앞오른쪽뒤왼').then(() => this.signs.forEach((o, i) => {        // 글꼴이 늦게 오면 다시 그림
      const cx = o.cv.getContext('2d'); cx.clearRect(0, 0, 512, 200);
      cx.fillStyle = 'rgba(255,255,255,.92)'; cx.beginPath(); cx.roundRect(8, 8, 496, 184, 60); cx.fill();
      cx.fillStyle = '#16203f'; cx.font = '110px Jua, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(['오른쪽', '뒤', '왼쪽'][i], 256, 106);
      o.t.needsUpdate = true;
    })).catch(() => {});
    // 전남대 엠블럼 동전 (흰 앞뒷면 + 초록 테두리)
    const load = new THREE.TextureLoader();
    const face = (img) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 512;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(256, 256, 256, 0, Math.PI * 2); cx.fill();
      cx.drawImage(img, 16, 16, 480, 480);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return t;
    };
    this.coin = new THREE.Group(); this.coin.position.set(0, 0, -3); s.add(this.coin);
    load.load('img/cnu_emblem.png', tex => {
      const t = face(tex.image);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, .12, 96, 1), new THREE.MeshBasicMaterial({ color: 0x008734 }));
      body.rotation.x = Math.PI / 2; this.coin.add(body);
      for (const side of [1, -1]) {                       // 앞·뒤 모두 글자가 바르게 보이도록 바깥을 향한 원판
        const d = new THREE.Mesh(new THREE.CircleGeometry(.97, 96), new THREE.MeshBasicMaterial({ map: t }));
        d.position.z = side * .062; if (side < 0) d.rotation.y = Math.PI;
        this.coin.add(d);
      }
    });
    const wm = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .41), new THREE.MeshBasicMaterial({ transparent: true }));
    load.load('img/cnu_wordmark.png', tex => {
      const cv = document.createElement('canvas'); cv.width = 1000; cv.height = 216;
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.beginPath(); cx.roundRect(0, 0, 1000, 216, 60); cx.fill(); cx.drawImage(tex.image, 31, 6);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; wm.material.map = t; wm.material.needsUpdate = true;
    });
    wm.position.set(0, -1.55, -3); s.add(wm);
    new ResizeObserver(() => this._resize()).observe(this.vp); this._resize();
  }

  setMessage(h, sub) {
    this._m = [h, sub];
    const x = this.msgCv.getContext('2d'), W = 1400, H = 300;
    x.clearRect(0, 0, W, H);
    x.fillStyle = 'rgba(8,13,40,.85)'; x.beginPath(); x.roundRect(10, 10, W - 20, H - 20, 70); x.fill();
    x.lineWidth = 6; x.strokeStyle = '#8FB2FF'; x.stroke();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '96px Jua, sans-serif'; x.fillText(h || '', W / 2, 108);
    x.fillStyle = '#c9d6ff'; x.font = '64px Jua, sans-serif'; x.fillText(sub || '', W / 2, 212);
    this.msgT.needsUpdate = true;
    const top = this.host.querySelector('.ct-top'); if (top) top.innerHTML = `<b>${h || ''}</b><span>${sub || ''}</span>`;
  }

  _resize() {
    const w = this.vp.clientWidth || 2, h = this.vp.clientHeight || 2;
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.fov = w < h ? 95 : 75; this.cam.updateProjectionMatrix();
    for (const c of [this.camL, this.camR]) { c.aspect = (w / 2) / h; c.updateProjectionMatrix(); }
  }

  _input() {
    let p = null;
    this.vp.addEventListener('pointerdown', e => { p = [e.clientX, e.clientY]; this.vp.setPointerCapture(e.pointerId); });
    this.vp.addEventListener('pointermove', e => {
      if (!p || this.gyro) return;
      const k = this.cam.fov / this.vp.clientHeight;
      this.lon -= (e.clientX - p[0]) * k; this.lat = Math.max(-80, Math.min(80, this.lat + (e.clientY - p[1]) * k));
      p = [e.clientX, e.clientY];
    });
    this.vp.addEventListener('pointerup', () => { p = null; });
  }

  async _ask() {
    if (window.__gyroOK) return true;
    const D = window.DeviceOrientationEvent;
    if (D?.requestPermission) { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
    return !!D;
  }

  async toggleGyro(force) {
    const on = force ?? !this.gyro;
    if (on && !(await this._ask())) return false;
    window.__gyroOK = window.__gyroOK || on;           // 수업 영상의 카드보드에서 다시 묻지 않게
    this.gyro = on; this.off = undefined;
    window[on ? 'addEventListener' : 'removeEventListener']('deviceorientation', this._onOri);
    this.host.querySelector('.ct-gyro').setAttribute('aria-pressed', on);
    return on;
  }

  async enterCardboard(noFs) {
    if (!(await this.toggleGyro(true))) return false;
    this.cardboard = true;
    this.host.classList.add('card');
    this.exitBtn.hidden = !!noFs;
    if (!noFs) try { await document.documentElement.requestFullscreen?.(); await screen.orientation?.lock?.('landscape'); } catch { /* iOS 등 */ }
    this.off = undefined;
    this._resize();
    return true;
  }

  exitCardboard(fromFs) {
    this.cardboard = false;
    this.host.classList.remove('card');
    this.exitBtn.hidden = true;
    this.toggleGyro(false);
    if (!fromFs && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    try { screen.orientation?.unlock?.(); } catch { /* 무시 */ }
    this._resize();
  }

  _quat(out) {
    const e = this.ori;
    if (!e || e.alpha == null) return false;
    const so = (screen.orientation?.angle ?? window.orientation ?? 0) * DEG;
    out.setFromEuler(new THREE.Euler(e.beta * DEG, e.alpha * DEG, -e.gamma * DEG, 'YXZ'))
      .multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -so));
    if (this.off === undefined) { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(out); this.off = Math.atan2(d.x, -d.z); }
    out.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.off));
    return true;
  }

  _frame(t) {
    if (!this.host.isConnected || this.host.hidden) return;
    this.coin.rotation.y = t / 1000 * 1.2;               // 빙글빙글
    this.coin.position.y = Math.sin(t / 900) * .08;
    const q = new THREE.Quaternion();
    if (!(this.gyro && this._quat(q))) q.setFromEuler(new THREE.Euler(this.lat * DEG, this.lon * DEG, 0, 'YXZ'));
    const r = this.renderer;
    if (this.cardboard) {
      const s = r.getSize(new THREE.Vector2()), w = s.x / 2;
      r.setScissorTest(true);
      [this.camL, this.camR].forEach((c, i) => {           // 두 눈 사이 거리만큼 띄워 입체로
        c.quaternion.copy(q);
        c.position.set((i ? .032 : -.032), 0, 0).applyQuaternion(q);
        r.setViewport(i * w, 0, w, s.y); r.setScissor(i * w, 0, w, s.y);
        r.render(this.scene, c);
      });
      r.setScissorTest(false); r.setViewport(0, 0, s.x, s.y);
    } else { this.cam.quaternion.copy(q); r.render(this.scene, this.cam); }
  }

  dispose() { this.renderer.setAnimationLoop(null); if (this.gyro) this.toggleGyro(false); this.renderer.dispose(); this.host.remove(); }
}
