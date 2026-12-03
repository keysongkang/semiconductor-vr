import { DATA } from './data.js';
import { Player } from './player.js';
import './class.js';
import './wake.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const eps = DATA.episodes;
const KEY = 'sand-adventure-v1';
let P = { watched: {}, quiz: {} };
try { P = { ...P, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* 저장 불가 환경 */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch { /* 무시 */ } };
const stamped = id => !!(P.watched[id] && P.quiz[id]);
const mmss = s => `${Math.round(s)}초 영상`;

// ------------------------------------------------------------ 첫 화면
function renderMap() {
  $('#stations').innerHTML = eps.map(e => `
    <li style="--c:${e.color}" class="${stamped(e.id) ? 'done' : ''}">
      <a href="#/${e.id}" class="st">
        <span class="st-pic"><img src="img/ep${e.id}.jpg" alt="" loading="lazy" width="960" height="540"><span class="st-play" aria-hidden="true"></span></span>
        <span class="st-no" aria-hidden="true">${e.id}</span>
        <span class="st-body"><b>${e.id}. ${e.name}</b><span>${e.tagline}</span><small>${mmss(e.duration)}${stamped(e.id) ? '' : P.watched[e.id] ? ', 퀴즈가 남았어요' : ''}</small></span>
        ${stamped(e.id) ? '<span class="stamp">탐험<br>완료</span>' : ''}
      </a>${e.eq ? `<a class="st-eq" href="#/${e.id}/eq">실제 장비: ${e.eq.name}</a>` : ''}
    </li>`).join('');
  const n = eps.filter(e => stamped(e.id)).length;
  $('#progress').innerHTML = eps.map(e => `<i style="--c:${e.color}" class="${stamped(e.id) ? 'on' : ''}"></i>`).join('');
  $('#progText').textContent = n === 8 ? '여덟 역을 모두 탐험했어요!' : `도장 ${n}개 / 8개`;
  $('#certBtn').hidden = n < 8;
  const next = eps.find(e => !stamped(e.id)) || eps[0];
  $('#start').href = `#/${next.id}`;
  $('#start').textContent = n === 0 ? '1번 역에서 출발' : n === 8 ? '처음부터 다시 보기' : `${next.id}번 역 이어서 탐험`;
}

// ------------------------------------------------------------ 공정 화면
let player, cur, mode = 'ep';
const view = () => (mode === 'eq' && cur.eq ? { ...cur, ...cur.eq, id: cur.id, color: cur.color, prefix: 'eq' } : { ...cur, prefix: 'ep' });
const link = id => `#/${id}${mode === 'eq' && eps[id - 1]?.eq ? '/eq' : ''}`;
function openStation(id, m) {
  cur = eps[id - 1];
  mode = m === 'eq' && cur.eq ? 'eq' : 'ep';
  document.body.classList.add('in-station');
  $('#home').hidden = true; $('#station').hidden = false;
  document.title = `${cur.id}. ${cur.name} | ${DATA.title}`;
  const S = $('#station');
  S.style.setProperty('--c', cur.color);
  $('#pills').innerHTML = eps.map(e => `<a href="${link(e.id)}" data-id="${e.id}" style="--c:${e.color}" ${e.id === cur.id ? 'aria-current="page"' : ''} class="${stamped(e.id) ? 'done' : ''}" title="${e.name}"><b>${e.id}</b><span>${e.name.replace(' 공정', '')}</span></a>`).join('');
  $('#sTitle').innerHTML = `<b>${cur.id}</b>${cur.name}`;
  $('#sTag').textContent = cur.tagline;
  const V = view();
  $('#modes').hidden = !cur.eq;
  $('#mEp').href = `#/${id}`; $('#mEq').href = `#/${id}/eq`;
  $('#mEp').toggleAttribute('aria-current', mode === 'ep'); $('#mEq').toggleAttribute('aria-current', mode === 'eq');
  $('#eqCard').hidden = !cur.eq;
  if (cur.eq) {
    $('#eqName').textContent = cur.eq.name; $('#eqWhat').textContent = cur.eq.what;
    $('#eqParts').innerHTML = cur.eq.parts.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    $('#eqGo').href = mode === 'eq' ? `#/${id}` : `#/${id}/eq`; $('#eqGo').textContent = mode === 'eq' ? '원리 영상 보기' : '실제 장비 영상 보기';
  }
  $('#anaT').textContent = cur.analogy_title;
  $('#ana').textContent = cur.analogy;
  $('#what').textContent = cur.what;
  $('#why').textContent = cur.why;
  $('#words').innerHTML = cur.words.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  $('#script').innerHTML = V.segments.map((s, i) => `<li><button data-t="${s.start}">${s.text}</button></li>`).join('');
  $$('#script button').forEach(b => b.onclick = () => { player.video.currentTime = Math.max(0, +b.dataset.t - .2); player.play(); $('#player').scrollIntoView({ block: 'center', behavior: 'smooth' }); });
  const pv = eps[cur.id - 2], nx = eps[cur.id];
  $('#prev').hidden = !pv; if (pv) { $('#prev').href = link(pv.id); $('#prev').textContent = `이전: ${pv.name}`; }
  $('#next').href = nx ? link(nx.id) : '#/'; $('#next').textContent = nx ? `다음: ${nx.name}` : '공정 지도로 돌아가기';
  renderQuiz();
  if (!player) player = new Player($('#player'), {
    onWatched: e => { if (e.prefix !== 'eq' && !P.watched[e.id]) { P.watched[e.id] = 1; save(); checkStamp(e.id); } },
    onEnd: () => { if (!document.fullscreenElement) $('#endcard').hidden = false; },
    onStep: d => { const n = cur.id + d; if (n >= 1 && n <= 8) { vrKeep = true; location.hash = link(n); } },
    onVR: () => document.body.classList.add('has-vr'),
  });
  $('#endcard').hidden = true;
  const toEq = mode === 'ep' && cur.eq;                    // 원리 영상이 끝나면 실제 장비로 안내
  $('#endNext').href = toEq ? `#/${id}/eq` : $('#next').href; $('#endNext').textContent = toEq ? '실제 장비 보러 가기' : nx ? `다음 역: ${nx.name}` : '공정 지도로';
  const inVR = player.renderer.xr.isPresenting;
  player.load(V, { autoplay: inVR || vrKeep || modeSwitch });
  modeSwitch = false;
  vrKeep = false;
  if (!inVR) scrollTo(0, 0);
}
let vrKeep = false, modeSwitch = false;
$('#endNext').addEventListener('click', () => { modeSwitch = true; });
for (const s of ['#mEp', '#mEq', '#eqGo']) $(s).addEventListener('click', () => { modeSwitch = true; });

function renderQuiz() {
  const done = P.quiz[cur.id];
  $('#quiz').innerHTML = cur.quiz.map((q, i) => `
    <fieldset data-i="${i}"><legend>${i + 1}. ${q.q}</legend>
      <div class="opts">${q.a.map((a, j) => `<button type="button" data-j="${j}">${a}</button>`).join('')}</div>
      <p class="exp" role="status"></p></fieldset>`).join('');
  const ok = new Set();
  $$('#quiz fieldset').forEach((f, i) => {
    const q = cur.quiz[i];
    const solve = () => {
      f.classList.add('ok'); ok.add(i);
      $$('button', f).forEach((b, j) => { b.disabled = true; b.classList.toggle('right', j === q.c); });
      $('.exp', f).textContent = '정답! ' + q.e;
    };
    if (done) solve();
    $$('button', f).forEach((b, j) => b.onclick = () => {
      if (j === q.c) {
        solve();
        if (ok.size === cur.quiz.length && !P.quiz[cur.id]) { P.quiz[cur.id] = 1; save(); checkStamp(cur.id); }
      } else { b.classList.add('wrong'); b.disabled = true; $('.exp', f).textContent = '아쉬워요. 한 번 더 생각해 볼까요?'; }
    });
  });
  stampState();
}
function stampState() {
  const a = P.watched[cur.id], b = P.quiz[cur.id];
  const s = $('#stampState');
  s.className = stamped(cur.id) ? 'full' : '';
  s.textContent = a && b ? '도장을 받았어요!' : a ? '영상 완료! 퀴즈를 풀면 도장을 받아요.' : b ? '퀴즈 완료! 영상을 끝까지 보면 도장을 받아요.' : '영상을 보고 퀴즈를 풀면 도장을 받아요.';
}
function checkStamp(id) {
  if (cur?.id === id) stampState();
  if (!stamped(id)) return;
  const pill = $(`#pills a[data-id="${id}"]`); pill?.classList.add('done');
  toast(`${id}번 역 도장 꾹!`);
  if (eps.every(e => stamped(e.id))) setTimeout(() => toast('여덟 역 완주! 공정 지도에서 인증서를 받아요.'), 2600);
}
let tt;
function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2400); }

// ------------------------------------------------------------ 인증서
function drawCert() {
  const c = $('#certCv'), x = c.getContext('2d'), W = c.width, H = c.height;
  const name = $('#certName').value.trim() || '이름';
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0B1440'); g.addColorStop(1, '#27409E');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,.75)';
  for (let i = 0; i < 90; i++) { const a = Math.sin(i * 91.7) * .5 + .5, b = Math.sin(i * 37.3 + 2) * .5 + .5; x.fillRect(a * W, b * H * .6, 2 + (i % 3), 2 + (i % 3)); }
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(90, 80, W - 180, H - 160, 48); x.fill();
  x.lineWidth = 12; x.strokeStyle = '#FFB238'; x.beginPath(); x.roundRect(90, 80, W - 180, H - 160, 48); x.stroke();
  x.textAlign = 'center'; x.fillStyle = '#16203F';
  x.font = '96px Jua'; x.fillText('반도체 탐험가 인증서', W / 2, 250);
  x.font = '120px Jua'; x.fillStyle = '#2A4BD0'; x.fillText(name, W / 2, 430);
  x.font = '46px Jua'; x.fillStyle = '#3A4670';
  x.fillText('위 학생은 모래알에서 시작해 반도체가 되기까지', W / 2, 535);
  x.fillText('여덟 가지 공정을 모두 탐험하였기에 이 인증서를 드립니다.', W / 2, 600);
  eps.forEach((e, i) => {
    const cx = W / 2 + (i - 3.5) * 150, cy = 720;
    x.fillStyle = e.color; x.beginPath(); x.arc(cx, cy, 52, 0, 7); x.fill();
    x.fillStyle = '#16203F'; x.font = '52px Jua'; x.fillText(e.id, cx, cy + 18);
    x.font = '24px Jua'; x.fillText(e.name.replace(' 공정', '').replace(' · ', ', '), cx, cy + 92);
  });
  const d = new Date();
  x.font = '38px Jua'; x.fillStyle = '#3A4670'; x.fillText(`${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`, W / 2, 920);
}
$('#certBtn').onclick = async () => { await document.fonts.load('60px Jua', '인증서').catch(() => {}); drawCert(); $('#cert').showModal(); };
$('#certName').oninput = drawCert;
$('#certSave').onclick = () => { const a = document.createElement('a'); a.download = '반도체탐험가_인증서.png'; a.href = $('#certCv').toDataURL('image/png'); a.click(); };
$('#certClose').onclick = () => $('#cert').close();
$('#reset').onclick = () => { if (confirm('이 기기에 저장된 도장을 모두 지울까요?')) { P = { watched: {}, quiz: {} }; save(); renderMap(); } };
$('#endReplay').onclick = () => { $('#endcard').hidden = true; player.video.currentTime = 0; player.play(); };
$('#endQuiz').onclick = () => { $('#endcard').hidden = true; $('#quizBox').scrollIntoView({ behavior: 'smooth' }); };

// ------------------------------------------------------------ 주소 이동
function route() {
  const m = location.hash.match(/^#\/([1-8])(\/eq)?$/);
  if (m) return openStation(+m[1], m[2] ? 'eq' : 'ep');
  document.body.classList.remove('in-station');
  player?.stop();
  $('#home').hidden = false; $('#station').hidden = true;
  document.title = `${DATA.title} | ${DATA.subtitle}`;
  renderMap();
  if (location.hash === '#how' || location.hash === '#teacher') $(location.hash)?.scrollIntoView();
  else if (location.hash === '#/') scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();
