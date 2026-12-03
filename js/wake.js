// 사용 중에 화면이 꺼지지 않게: Screen Wake Lock API (안드로이드 크롬, iOS 16.4+)
// 지원하지 않는 기기는 아주 작은 소리 없는 영상을 반복 재생해 화면을 켜 둔다 (예전 iPhone).
let lock = null, want = false, fallback = null;

async function acquire() {
  if (!want || document.visibilityState !== 'visible') return;
  if ('wakeLock' in navigator) {
    try {
      if (!lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      return;
    } catch { /* 배터리 절약 모드 등에서 거절되면 아래 방법으로 */ }
  }
  if (!fallback) {
    fallback = document.createElement('video');
    Object.assign(fallback, { src: 'lib/keepawake.mp4', muted: true, loop: true, playsInline: true });
    fallback.setAttribute('playsinline', ''); fallback.setAttribute('muted', '');
    fallback.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
    document.body.appendChild(fallback);
  }
  fallback.play().catch(() => {});
}

// 첫 터치·클릭에서 켠다 (브라우저가 사용자 동작을 요구하는 경우가 있어서)
function start() { want = true; acquire(); }
for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, start, { passive: true });
// 다른 앱에 다녀오면 풀리므로 다시 잡는다
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') acquire(); });
