// 나의 성격 리포트, 성격 문항 카드, 나의 분신 NPC (docs/research/PLAYER-B5.md).
// 추정은 public/god/b5.js: Mini-IPIP 문항 + 깃든 하루 장면 선택(SJT) + 플레이 기록(public/god/playlog.js)을 베이즈 갱신.
// 예측은 시민 마음 모형(public/data/npc/psyche.json)과 같은 식. 모두 모형 추정이며 진단이나 심리 검사가 아니다.
// 기록은 이 브라우저(window.__god.s.b, playlog)에만 남는다. 번들 밖 모듈: 리포트, 문항, 분신이 필요할 때만 불러온다.
import { T5, ITEMS, SD_STOP, estimate, predict, itemPredict, nextItem, scaleScores, profiles, MINI } from './b5.js';
const D = document, U = p => new URL(p, D.baseURI).href;
const god = () => window.__god || { s: {}, sv() {} }, G = () => window.__game;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const tr = s => window.__i18n?.tr?.(s) ?? s;
const day = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const B = () => (god().s.b ||= {});

// [이름, 아이콘, 색, 높을 때, 낮을 때]
const TR = {
  O: ['개방성', '🔭', '#a78bfa', '새 골목, 새 가게, 처음 보는 기능을 먼저 찾아갑니다. 상상과 생각거리를 즐기는 쪽입니다.', '익숙한 길과 늘 하던 방식이 편합니다. 검증된 것을 고르는 쪽입니다.'],
  C: ['성실성', '📋', '#38bdf8', '할 일을 미루지 않고 끝까지 해냅니다. 계획과 정돈을 좋아하는 쪽입니다.', '그때그때 흐름을 따릅니다. 계획보다 즉흥이 편한 쪽입니다.'],
  E: ['외향성', '🎤', '#fb923c', '사람 사이에서 힘을 얻습니다. 먼저 말을 걸고 함께하는 쪽입니다.', '혼자만의 시간에서 힘을 얻습니다. 조용히 지켜보는 쪽입니다.'],
  A: ['친화성', '🤝', '#f472b6', '다른 사람의 사정을 먼저 헤아리고 돕습니다. 양보와 배려가 자연스러운 쪽입니다.', '내 판단과 내 몫을 분명히 챙깁니다. 경쟁과 직언을 꺼리지 않는 쪽입니다.'],
  N: ['정서 민감성', '🌧️', '#94a3b8', '감정의 오르내림을 잘 느끼고 걱정이 많은 편입니다. 위험을 먼저 알아차리는 쪽입니다.', '웬만한 일에 크게 흔들리지 않습니다. 느긋하고 차분한 쪽입니다.'],
};
// 분신의 한마디: [특성][높음 0, 낮음 1]
const LINES = {
  O: [['저 골목 끝엔 뭐가 있을까?', '오늘은 안 가 본 길로 가 볼래요'], ['늘 가던 데가 제일 좋아요', '익숙한 길이 마음 편해요']],
  C: [['오늘 할 일 목록부터 정리해야지', '시간 맞춰 움직여요'], ['계획은 나중에, 일단 걸어요', '오늘은 흐르는 대로']],
  E: [['안녕하세요! 오늘 날씨 좋죠?', '같이 걸을래요?'], ['조용한 게 좋아요', '혼자 생각할 시간이 필요해요']],
  A: [['도와드릴 일 없어요?', '좋은 하루 보내세요'], ['내 갈 길 가요', '할 말은 해야죠']],
  N: [['괜찮겠죠? 좀 걱정돼요', '오늘 별일 없어야 할 텐데'], ['뭐 어떻게든 되겠죠', '천천히 해도 괜찮아요']],
};
const ME_LINE = '나는 당신의 성격을 닮은 분신이에요';
const AGE = [24, 35, 45, 55, 66];

let J = null, P = null;
const data = async () => {
  J ||= await fetch(U('data/god/vignettes.json')).then(r => r.json());
  P ||= await fetch(U('data/npc/psyche.json')).then(r => r.json()).catch(() => null);
};
const sceneKeys = id => { const [g, k, i] = String(id).split('.'); return J?.[g]?.[k]?.[+i]?.c.map(c => c.b5 || {}); };

/** 지금까지의 증거로 추정 */
export async function stats() {
  await data();
  const b = B(), log = await import(U('god/playlog.js')).then(m => m.summary()).catch(() => null);
  const sjt = (b.sjt || []).map(([id, i]) => [sceneKeys(id), i]).filter(x => x[0]);
  // 예측으로 확정한 문항(b.pc)은 이미 장면과 기록에서 온 정보라 다시 증거로 세지 않는다 (척도 점수에만 쓴다)
  const items = Object.fromEntries(Object.entries(b.it || {}).filter(([i]) => !b.pc?.[i]));
  const est = estimate({ items, sjt, log, demo: b.demo }, P?.b5);
  return { est, log, nItems: Object.keys(b.it || {}).length, nSjt: sjt.length };
}

const CSS = `#god-me{position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:#05070bb3;font:500 13px/1.55 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#e5e7eb}
#god-me .pn{width:min(560px,94vw);max-height:90vh;overflow:auto;padding:18px 18px 14px;border-radius:18px;background:linear-gradient(165deg,#221a35,#0e131c);border:1px solid #c4b5fd33;box-shadow:0 20px 60px #000a}
#god-me h3{margin:0;font-size:17px;color:#fff}#god-me .sb{font-size:11.5px;color:#94a3b8;margin-top:2px}#god-me h4{margin:14px 0 6px;font-size:12.5px;color:#c4b5fd}
#god-me .ev{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}#god-me .ev>span{padding:3px 8px;border-radius:999px;background:#ffffff10;font-size:11.5px;color:#cbd5e1}#god-me .ev b{color:#fff}
#god-me .tr{display:grid;grid-template-columns:112px 1fr 34px;gap:4px 10px;align-items:center;margin:8px 0}#god-me .tr .nm{font-weight:700;font-size:12.5px}
#god-me .tr .ax{position:relative;height:12px;border-radius:6px;background:#ffffff12}#god-me .tr .ax::after{content:'';position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#ffffff40}
#god-me .tr .ci{position:absolute;top:2px;bottom:2px;border-radius:4px;opacity:.45}#god-me .tr .pt{position:absolute;top:-3px;width:6px;height:18px;margin-left:-3px;border-radius:3px;background:#fff;box-shadow:0 0 6px #0008}
#god-me .tr .pc{text-align:right;font-weight:800;font-size:12px}#god-me .tr .ds{grid-column:2/4;font-size:11.5px;color:#94a3b8;margin-top:-1px}
#god-me .pr{display:grid;grid-template-columns:1fr auto;gap:4px 10px;font-size:12px}#god-me .pr b{color:#fff;text-align:right}#god-me .pr small{color:#94a3b8;font-weight:500}
#god-me .cd{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:11.5px;color:#94a3b8;margin-bottom:8px}#god-me select{background:#0b0f16;color:#e5e7eb;border:1px solid #ffffff26;border-radius:7px;padding:2px 4px;font:inherit}
#god-me ul{margin:0;padding-left:18px;color:#cbd5e1;font-size:12px}#god-me .nt{font-size:11px;color:#64748b;margin-top:10px}
#god-me .bt{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}#god-me button{all:unset;cursor:pointer;padding:8px 12px;border-radius:10px;background:#ffffff14;color:#f8fafc;font-weight:700;font-size:12.5px}
#god-me button:hover{background:#ffffff26}#god-me button.y{background:#7c3aed}#god-me button.y:hover{background:#8b5cf6}#god-me label{display:flex;gap:6px;align-items:center;font-size:12px;color:#94a3b8;cursor:pointer}
#god-me .qz{display:grid;gap:6px}#god-me .qz[hidden]{display:none}#god-me .qi{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;font-size:12px}#god-me .qi div{display:flex;gap:3px}#god-me .qi button{padding:3px 8px;font-size:11.5px}#god-me .qi button.on{background:#7c3aed}
#god-me-peek,#god-q{position:fixed;right:14px;top:calc(46% + 120px);z-index:45;width:min(272px,42vw);padding:9px 11px 8px;border-radius:12px;background:linear-gradient(165deg,#221a35e8,#0e131ceb);border:1px solid #fbbf2444;color:#e5e7eb;font:500 12px/1.45 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;opacity:0;transition:opacity .25s;overflow:hidden}
#god-q{top:46%;transform:translateY(-50%);border-color:#c4b5fd2b}#god-me-peek.on,#god-q.on{opacity:1}#god-me-peek small,#god-q small{color:#fbbf24;font-weight:800;font-size:10.5px}#god-me-peek b{color:#fff}#god-me-peek p{margin:2px 0 0;color:#94a3b8;font-size:11px}
#god-q p{margin:4px 0 6px;color:#f1f5f9;font-size:12.5px}#god-q .c{display:flex;gap:4px}#god-q button,#god-me-peek button{all:unset;cursor:pointer;padding:3px 0;flex:1;text-align:center;border-radius:7px;background:#ffffff14;color:#fff;font-weight:800;font-size:11.5px}
#god-me-peek button{flex:none;margin-top:5px;padding:3px 9px;background:#7c3aed}#god-q button:hover{background:#ffffff2a}#god-q button.pd{box-shadow:inset 0 0 0 1.5px #4ade80}#god-q .lk{display:flex;justify-content:space-between;font-size:10px;color:#64748b;margin-top:3px}
#god-q .f{display:flex;justify-content:space-between;margin-top:4px;font-size:10.5px;color:#64748b}#god-q .f u{cursor:pointer;text-decoration:none;color:#94a3b8}
#god-q .tb{position:absolute;left:0;bottom:0;height:2px;width:100%;background:#a78bfa;transform-origin:left;animation:god-q-t 15s linear forwards}@keyframes god-q-t{to{transform:scaleX(0)}}
body.mb-touch #god-me-peek,body.mb-touch #god-q{right:calc(64px + var(--mb-r,0px));top:calc(92px + var(--mb-t,0px));transform:none}body.photo-mode #god-me-peek,body.photo-mode #god-q{display:none}`;
const style = () => { if (D.getElementById('god-me-css')) return; const s = D.createElement('style'); s.id = 'god-me-css'; s.textContent = CSS; D.head.appendChild(s); };
const lv = p => (p >= 70 ? '높은 편' : p <= 30 ? '낮은 편' : '중간');

/** 선택이나 문항이 몇 번 쌓일 때 오른쪽에 작게 뜨는 리포트 알림 (8초 뒤 저절로 닫힘) */
export async function peek() {
  const { est } = await stats(); style();
  const k = T5.map((t, i) => [t, Math.abs(est.mu[i]) * est.rel[i]]).sort((a, b) => b[1] - a[1])[0][0], i = T5.indexOf(k);
  D.getElementById('god-me-peek')?.remove();
  const el = D.createElement('div'); el.id = 'god-me-peek'; el.setAttribute('role', 'status');
  el.innerHTML = `<small>성격 리포트 갱신</small><div>${TR[k][1]} <b><span>${esc(TR[k][0])}</span> <span>${esc(lv(est.pct[i]))}</span></b> (${Math.round(est.pct[i])})</div>`
    + `<p>Esc 메뉴의 나의 권능에서 다시 볼 수 있어요</p><button type="button">리포트 보기</button>`;
  D.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
  const t = setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 300); }, 8000);
  el.querySelector('button').onclick = () => { clearTimeout(t); el.remove(); report(); };
}

/** 성격 문항 하나를 오른쪽에 작게. 15초 안에 안 고르면 그냥 사라진다. 1~5 키, 0 키는 그만 묻기.
 *  적응형: 플레이와 장면 선택으로 이미 확실한 특성은 묻지 않고, 정보가 가장 많은 문항 하나만. 플레이로 예측한 답에 표시가 있다 */
let calm = 0;
// 6차 비평: 창(폰, 퀘스트, 노선도, 메뉴)을 닫은 지 20초 안도 바쁜 때 (닫자마자 질문 카드가 뜨던 것). 
const modalNow = () => D.body.classList.contains('ui-modal') || !!D.querySelector('#ph.on, #ui-menu.open');
window.__meModal ??= -1e9; // 창이 열린 마지막 시각 (ui/menu.js가 0.3초마다 적는다)
export async function askItem() {
  const g = god(), b = B(); if (g.s.q === 0 || D.querySelector('#ph.on') || D.getElementById('god-q') || D.getElementById('god-vg') || D.getElementById('god-me')) return;
  // 조용한 때만 (4차 비평: 놀다가 불쑥 뜸): 걷기 모드로 3초 동안 서 있고, 열린 창과 알림이 없을 때. 아니면 10초 뒤 playlog가 다시 부른다
  // 5차 비평: 변신 장면, 권능 카드, 모드를 바꾼 뒤 20초도 바쁜 때 (변신하자마자 비행 중에 뜨던 것)
  const st = G()?.st, now = () => performance.now();
  const busy = () => modalNow() || now() - window.__meModal < 2e4 || !!D.querySelector('#toast[style*="opacity: 1"], #god-wake') || now() - (st?.modeAt ?? -1e9) < 2e4 || now() - (window.__godWakeAt ?? -1e9) < 2e4;
  if (!st || st.mode !== 'walk' || calm || busy()) return;
  const x = st.pos.x, z = st.pos.z; calm = 1; let seen = 0; // 가만히 서 있는 3초는 창 밖에서만 잰다
  for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 250)); if (modalNow()) { seen = 1; window.__meModal = now(); } } calm = 0; if (seen) return;
  if (Math.hypot(st.pos.x - x, st.pos.z - z) > .5 || st.mode !== 'walk' || busy() || D.getElementById('god-q')) return;
  const it = b.it ||= {}, { est } = await stats(), i = nextItem(est, it); if (i < 0) { b.qt = Date.now(); g.sv(); return; } // 더 물을 것이 없으면 4분 뒤에 다시 본다
  if (D.getElementById('god-q') || D.getElementById('god-vg')) return;
  const pr = itemPredict(est, i);
  b.qt = Date.now(); g.sv(); style();
  const el = D.createElement('div'); el.id = 'god-q'; el.setAttribute('role', 'dialog');
  el.innerHTML = `<small><span>나를 알아가는 질문</span> ${Object.keys(it).length + 1}</small><p>${esc(ITEMS[i][2])}</p>`
    + `<div class="c">${[1, 2, 3, 4, 5].map(x => `<button type="button" data-x="${x}"${x === pr.best && pr.conf > .38 ? ' class="pd"' : ''}>${x}</button>`).join('')}</div><div class="lk"><span>전혀 아니다</span><span>매우 그렇다</span></div>`
    + `<div class="f"><span>1~5 키, 0 키는 그만 묻기</span><u data-x="0">그만 묻기</u></div><i class="tb"></i>`;
  D.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
  let open = true, left = 15e3;
  const m0 = st.modeAt, close = () => { if (!open) return; open = false; clearInterval(t); removeEventListener('keydown', kd, true); el.classList.remove('on'); setTimeout(() => el.remove(), 300); };
  const ans = x => { close(); if (x === 0) { g.s.q = 0; g.sv(); return; } it[i] = x; g.sv(); const n = Object.keys(it).length; if (n === 5 || n === 12) setTimeout(peek, 1500); };
  const kd = e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '')) return;
    const m = /^Digit([0-5])$/.exec(e.code); if (!m) return; e.preventDefault(); e.stopImmediatePropagation(); ans(+m[1]);
  };
  addEventListener('keydown', kd, true);
  el.onclick = e => { const x = e.target.closest('[data-x]'); x && ans(+x.dataset.x); };
  // 15초는 보이는 동안만 센다 (폰에서 알림이 뜨면 카드가 숨는다). 모드가 바뀌면 닫는다
  const tb = el.querySelector('.tb'), t = setInterval(() => {
    if (st.mode !== 'walk' || st.modeAt !== m0) return close();
    const v = el.checkVisibility?.({ visibilityProperty: true }) ?? true; if (tb) tb.style.animationPlayState = v ? 'running' : 'paused';
    if (v && (left -= 250) <= 0) close();
  }, 250);
}


// ---- 여러 평가 한 번에 (b5.js profiles): 4글자 유형과 직업 흥미 유형. 리포트와 폰 앱이 같이 쓴다 ----
const L4 = { E: '사람 속에서 힘을 얻는', I: '혼자만의 시간에 힘을 얻는', N: '가능성과 아이디어를 보는', S: '눈앞의 사실을 보는', F: '사람 마음을 먼저 보는', T: '논리를 먼저 따지는', J: '계획대로 하는', P: '그때그때 맞추는' };
const RI = { R: ['현실형', '손으로 만들고 고치는 일 (정비, 건설, 농업)'], I: ['탐구형', '원리를 파고드는 일 (연구, 개발, 분석)'], A: ['예술형', '표현하고 만드는 일 (디자인, 글, 음악)'], S: ['사회형', '사람을 돕고 가르치는 일 (교육, 돌봄, 상담)'], E: ['진취형', '이끌고 설득하는 일 (영업, 창업, 기획)'], C: ['관습형', '정리하고 관리하는 일 (회계, 사무, 행정)'] };
export function multiHtml(est) {
  const f = profiles(est), pc = x => Math.round(x * 100);
  const letters = f.type.split('').map((c, i) => { const q = Math.max(f.p[i], 1 - f.p[i]); return `<b style="display:inline-block;min-width:1.15em;text-align:center;opacity:${q < .6 ? .45 : 1}">${c}</b>`; }).join('');
  const desc = f.type.split('').map((c, i) => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;opacity:.85"><span><b>${c}</b> <span>${esc(L4[c])}</span></span><span>${pc(Math.max(f.p[i], 1 - f.p[i]))}%</span></div>`).join('');
  const ri = f.riasec.map(([k, v], j) => `<div style="display:flex;align-items:center;gap:6px;font-size:12px;margin:3px 0${j > 2 ? ';opacity:.6' : ''}"><b style="width:3.6em"><span>${esc(RI[k][0])}</span></b><i style="flex:1;height:6px;border-radius:3px;background:#ffffff1a;position:relative;overflow:hidden"><i style="position:absolute;left:0;top:0;bottom:0;width:${v.toFixed(0)}%;background:#a78bfa"></i></i><span style="width:2em;text-align:right">${Math.round(v)}</span></div>${j < 3 ? `<div style="font-size:11px;opacity:.65;margin:-1px 0 4px 4.3em"><span>${esc(RI[k][1])}</span></div>` : ''}`).join('');
  return `<div style="font-size:12px;opacity:.7;margin-bottom:4px"><span>MBTI식 4글자 유형 (Big Five에서 환산한 추정, 공식 MBTI 검사 아님)</span></div>`
    + `<div style="font-size:30px;letter-spacing:2px;margin:2px 0 4px" translate="no">${letters}</div>${desc}`
    + `<div style="font-size:11px;opacity:.6;margin:4px 0 10px"><span>네 글자가 모두 맞을 확률</span> ${pc(f.sure)}%. <span>흐린 글자는 아직 반반이라 바뀔 수 있어요.</span></div>`
    + `<div style="font-size:12px;opacity:.7;margin-bottom:4px"><span>직업 흥미 유형 (홀랜드 RIASEC, 성격에서 환산한 추정)</span> <b translate="no">${f.code}</b></div>${ri}`
    + `<div style="font-size:11px;opacity:.55;margin-top:6px"><span>성격과 흥미의 상관은 0.2~0.5 정도라 흥미 유형은 약한 추정입니다. 진로 결정에는 실제 흥미 검사를 쓰세요.</span></div>`;
}

// ---- 폰 심리검사 앱 (phone.js에서 앱을 열 때 불러온다) ----
let cache = null;
const refreshCache = ui => stats().then(r => { cache = r; cache.t = Date.now(); ui?.refresh?.(); });
const TN = ['개방성', '성실성', '외향성', '친화성', '정서 민감성'], TE = ['🔭', '📋', '🎤', '🤝', '🌧️'];
let pv = { tr: -1, edit: false }; // 폰 앱 화면 상태: 정밀 검사에서 고른 특성, 답 고치기 펼침
export function phoneRender(ui) {
  if (!cache) { refreshCache(ui); return ui.note('불러오는 중'); }
  if (Date.now() - cache.t > 5000) { cache.t = Date.now(); refreshCache(ui); } // 플레이가 쌓인 만큼 예측을 다시 (5초에 한 번까지)
  const { est } = cache, b = B(), it = b.it ||= {}, g = god(), sc = scaleScores(it), full = !!b.full, max = full ? ITEMS.length : MINI;
  const nAns = Object.keys(it).filter(i => +i < max).length;
  const ansI = (i, x) => () => { it[i] = x; if (b.pc) delete b.pc[i]; g.sv(); refreshCache(ui); };
  const clrI = i => () => { delete it[i]; if (b.pc) delete b.pc[i]; g.sv(); refreshCache(ui); };
  const order = ITEMS.map((_, i) => i).filter(i => i < max && it[i] == null);
  const q = (i, cur) => { const p = itemPredict(est, i), pd = cur == null && p.conf > .38; return `<div class=card><h4>${esc(ITEMS[i][2])}</h4><div style="display:flex;gap:4px">${[1, 2, 3, 4, 5].map(x => `<button class="btn${x === cur ? ' y' : pd && x === p.best ? ' g' : cur != null ? ' k' : ''}" style="flex:1;padding:6px 0;min-width:0" data-k=${ui.A(ansI(i, x))}>${x}</button>`).join('')}${cur != null ? `<button class="btn k" style="flex:0 0 36px;width:36px;padding:6px 0;min-width:0" data-k=${ui.A(clrI(i))}>✕</button>` : ''}</div>${pd ? ui.m(`<span>초록은 플레이로 예측한 답</span> (${Math.round(p.conf * 100)}%)`) : ''}</div>`; };
  const scale = `<div style="margin-top:6px">${ui.m('<span>1 전혀 아니다, 3 보통, 5 매우 그렇다</span>')}</div>`;
  D.getElementById('god-q')?.remove(); // 폰에서 몰아서 답하는 중에는 깜짝 질문을 치운다
  let body;
  if (!full) {
    // 기본: 정보가 많은 문항부터. 이미 확실한 특성의 문항은 뒤로 접는다
    const need = [], known = []; for (const i of order) { const k = T5.indexOf(ITEMS[i][0]); (Math.sqrt(est.S[k][k]) < SD_STOP ? known : need).push(i); }
    const nxt = nextItem(est, it); if (nxt >= 0) need.sort((a, c) => (a === nxt ? -1 : c === nxt ? 1 : 0));
    const confirmAll = () => { for (const i of order) { const p = itemPredict(est, i); if (p.conf > .38) { it[i] = p.best; (b.pc ||= {})[i] = 1; } } g.sv(); refreshCache(ui); };
    const nPred = order.filter(i => itemPredict(est, i).conf > .38).length;
    body = ui.card('🧠 심리검사 (Mini-IPIP 20문항)', ui.m(`<span>답한 문항</span> ${nAns}/20. <span>게임 플레이와 장면 선택으로 이미 답이 짐작되는 문항은 뒤로 접고, 꼭 필요한 문항만 앞에 둡니다.</span>`) + scale)
      + (need.length ? ui.h4(`꼭 필요한 문항 ${need.length}`) + need.slice(0, 6).map(i => q(i)).join('') : ui.note('플레이로 이미 충분히 짐작되어 더 묻지 않아도 됩니다. 원하면 아래 문항을 답해 더 정확하게 할 수 있어요.'))
      + (nPred ? ui.btn(`✅ 예측 답이 맞으면 한 번에 확정 (${nPred})`, confirmAll, 'k') : '')
      + (known.length ? ui.h4(`플레이로 짐작되는 문항 ${known.length}`) + known.slice(0, 4).map(i => q(i)).join('') : '')
      + ui.btn('🔬 더 자세히: 정밀 검사 50문항 열기', () => { b.full = 1; pv.tr = -1; g.sv(); ui.refresh(); }, 'k');
  } else {
    // 정밀: IPIP 5요인 표지 50문항. 더 정확히 알고 싶은 특성을 골라 그 특성 문항만 답한다
    const sdv = T5.map((_, k) => Math.sqrt(est.S[k][k]));
    const left = T5.map(k => order.filter(i => ITEMS[i][0] === k).length);
    if (pv.tr < 0 || !left[pv.tr]) pv.tr = left.some(Boolean) ? sdv.map((v, k) => (left[k] ? v : -1)).reduce((bi, v, k, a) => (v > a[bi] ? k : bi), 0) : 0;
    const chips = T5.map((k, j) => `<button class="btn${j === pv.tr ? ' y' : ' k'}" style="flex:1 1 30%;padding:6px 4px;min-width:0;font-size:12px" data-k=${ui.A(() => { pv.tr = j; ui.refresh(); })}>${TE[j]} <span>${TN[j]}</span><br><small>±${Math.round((est.hi[j] - est.lo[j]) / 2)}, ${left[j]}</small></button>`).join('');
    const list = order.filter(i => ITEMS[i][0] === T5[pv.tr]);
    body = ui.card('🔬 정밀 검사 (IPIP 5요인 표지 50문항)', ui.m(`<span>답한 문항</span> ${nAns}/50. <span>더 정확히 알고 싶은 특성을 골라 그 문항만 답해도 됩니다. ±는 그 특성 백분위의 80% 구간 반폭, 옆 숫자는 남은 문항 수입니다.</span>`) + scale)
      + `<div style="display:flex;flex-wrap:wrap;gap:4px;margin:6px 0">${chips}</div>`
      + (list.length ? list.map(i => q(i)).join('') : ui.note('이 특성은 50문항을 모두 답했어요.'))
      + ui.btn('기본 검사로 돌아가기', () => { b.full = 0; g.sv(); ui.refresh(); }, 'k');
  }
  // 답 고치기: 답한 문항을 다시 고르거나 지운다
  const done = Object.keys(it).map(Number).filter(i => ITEMS[i]).sort((x, y) => x - y);
  const edit = done.length ? ui.btn(`✏️ 내 답 고치기 (${done.length}) ${pv.edit ? '▲' : '▼'}`, () => { pv.edit = !pv.edit; ui.refresh(); }, 'k')
    + (pv.edit ? ui.note('노란 칸이 지금 답입니다. 다른 숫자를 누르면 바뀌고, ✕는 그 답을 지웁니다.') + done.map(i => q(i, it[i])).join('') : '') : '';
  const res = T5.map((k, i) => { const s = sc[k]; return ui.row(TE[i], TN[i], `${s ? `<span>척도 점수</span> ${s.m.toFixed(1)}/5 (${s.n}<span>문항</span>), ` : ''}<span>모형 백분위</span> ${Math.round(est.pct[i])} (${Math.round(est.lo[i])}~${Math.round(est.hi[i])})`, '', () => { ui.close?.(); report(); }); }).join('');
  return body + edit
    + ui.h4('검사 결과') + ui.card('🧩 한 번에 보는 여러 평가', multiHtml(est)) + ui.h4('성격 5요인 (Big Five)') + res + ui.btn('🪞 자세한 리포트와 예측 보기', () => { ui.close?.(); report(); }, 'g')
    + ui.note('Mini-IPIP(Donnellan 외 2006)와 IPIP 5요인 표지 50문항(Goldberg 1992)의 공개 문항을 비공식으로 번역했습니다. 한국 규준이 없어 백분위는 모형 추정이며 진단이 아닙니다. 기록은 이 브라우저에만 남습니다.');
}

/** 나의 성격 리포트 창 */
export async function report() {
  style(); D.getElementById('god-me')?.remove();
  const { est, log, nItems, nSjt } = await stats(), g = god(), b = B(), demo = b.demo ||= {};
  const band = demo.band ?? 1, pr = P ? predict(P, est, { band, alone: demo.alone, sx: demo.sx }) : null;
  const tw = g.s.m, traces = Object.values(g.s.t || {}).sort((x, y) => (x[0] < y[0] ? 1 : -1)).slice(0, 5);
  const relAll = est.rel.reduce((a, v) => a + v, 0) / 5, hrs = log?.hours || 0;
  const el = D.createElement('div'); el.id = 'god-me'; el.setAttribute('role', 'dialog');
  const trait = (k, i) => {
    const p = est.pct[i], lo = est.lo[i], hi = est.hi[i], t = TR[k];
    return `<div class="tr"><span class="nm">${t[1]} <span>${esc(t[0])}</span></span><div class="ax"><i class="ci" style="left:${lo}%;width:${Math.max(2, hi - lo)}%;background:${t[2]}"></i><i class="pt" style="left:${p}%"></i></div><span class="pc">${Math.round(p)}</span>`
      + `<div class="ds"><span>${esc(lv(p))}</span>, <span>80% 구간</span> ${Math.round(lo)}~${Math.round(hi)}.${lv(p) === '중간' ? '' : ` <span>${esc(p >= 70 ? t[3] : t[4])}</span>`}</div></div>`;
  };
  const row = (name, v, f, unit = '') => `<span>${esc(name)}</span><b>${f(v.m)}${unit} <small>(${f(v.lo)}~${f(v.hi)}${unit}, <span>같은 조건 평균</span> ${f(v.base)}${unit})</small></b>`;
  const pc = x => Math.round(x * 100), f1 = x => x.toFixed(1);
  el.innerHTML = `<div class="pn"><h3>🪞 나의 성격 리포트</h3><div class="sb">성격 5요인 모형 추정 (진단이나 심리 검사가 아닙니다)</div>`
    + `<div class="ev"><span><span>문항</span> <b>${nItems}</b>/${b.full ? 50 : 20}</span><span><span>장면 선택</span> <b>${nSjt}</b></span><span><span>플레이 기록</span> <b>${hrs.toFixed(1)}</b><span>시간</span>${hrs < 1 / 3 ? ' <span>(20분 뒤부터 반영)</span>' : ''}</span><span><span>추정 확신도</span> <b>${Math.round(relAll * 100)}%</b></span></div>`
    + `<h4>성격 5요인 (백분위, 흰 막대가 추정값, 색 띠가 80% 구간)</h4>${T5.map(trait).join('')}`
    + `<h4>한 번에 보는 여러 평가</h4><div style="padding:2px 2px 6px">${multiHtml(est)}</div>`
    + (Object.keys(b.it || {}).filter(i => +i < MINI).length < 20 ? `<div class="bt"><button type="button" data-b="quiz">📝 <span>남은 문항 지금 답하기 (가장 정확해져요)</span> ${20 - Object.keys(b.it || {}).filter(i => +i < MINI).length}</button></div>` : '')
    + `<div class="qz" hidden></div>`
    + (pr ? `<h4>예측 모델: 이 성격이라면 (시민 마음 모형, 통계청 질병관리청 보정)</h4>`
      + `<div class="cd"><span>조건</span><select data-d="band">${['19~29세', '30대', '40대', '50대', '60세 이상'].map((t, i) => `<option value="${i}" ${i === band ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
      + `<select data-d="sx"><option value="">성별 선택 안 함</option><option value="0" ${demo.sx === 0 ? 'selected' : ''}>남</option><option value="1" ${demo.sx === 1 ? 'selected' : ''}>여</option></select>`
      + `<label><input type="checkbox" data-d="alone" ${demo.alone ? 'checked' : ''}> <span>혼자 산다</span></label></div>`
      + `<div class="pr">${row('삶의 만족 (0~10)', pr.ls, f1)}${row('외로움을 자주 느낄 확률', pr.lonely, pc, '%')}${row('사회적 고립 확률', pr.iso, pc, '%')}${row('스트레스를 많이 느낄 확률', pr.stress, pc, '%')}${row('대부분의 사람을 믿을 확률', pr.trust, pc, '%')}</div>` : '')
    + (traces.length ? `<h4>당신이 남긴 흔적</h4><ul translate="no">${traces.map(t => `<li>${esc(t[1])}</li>`).join('')}</ul>` : '')
    + `<div class="bt"><button type="button" class="y" data-b="copy">${tw ? '🧍 분신을 지금 자리로 옮기기' : '🧍 나를 NPC로 복사하기'}</button>${tw ? '<button type="button" data-b="del">분신 지우기</button>' : ''}<button type="button" data-b="reset">기록 지우기</button><button type="button" data-b="x">닫기</button></div>`
    + `<div class="bt"><label><input type="checkbox" data-q ${g.s.q !== 0 ? 'checked' : ''}> <span>장면 질문과 성격 문항 계속 받기</span></label></div>`
    + `<div class="nt">방법: Mini-IPIP 20문항(Donnellan 외 2006, 공개 문항, 비공식 한국어 번역), 깃든 하루 장면 선택을 상황판단 문항으로 채점(Mussel 외 2018), 플레이 행동 지표(Yee 외 2011, Azucar 외 2018)를 베이즈 갱신으로 합칩니다. 행동 지표와 문항 규준은 가정치이며, 합성 플레이어 검증에서 장면 30번이면 실제 값과 상관 약 0.6, 문항 20개를 더하면 약 0.85입니다. 예측은 성격과 조건만 넣은 모형 추정이며 실제 삶을 예측하지 않습니다. 기록은 이 브라우저에만 남습니다.</div></div>`;
  D.body.appendChild(el);
  let open = true;
  D.exitPointerLock?.();
  G()?.ensureUi?.().then(u => u?.addBusy?.(() => open)).catch(() => {});
  const close = () => { if (!open) return; open = false; el.remove(); removeEventListener('keydown', kd, true); };
  const kd = e => { if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  addEventListener('keydown', kd, true);
  const redo = () => { close(); report(); };
  el.onclick = e => {
    if (e.target === el) return close();
    const bt = e.target.closest('[data-b]'), a = bt?.dataset.b; if (!a) return;
    if (a === 'copy') { close(); place(); } else if (a === 'del') { close(); removeTwin(); } else if (a === 'quiz') quiz(el.querySelector('.qz'), redo);
    else if (a === 'reset') { if (bt.dataset.sure) { delete b.it; delete b.sjt; g.sv(); import(U('god/playlog.js')).then(m => m.reset()).finally(redo); } else { bt.dataset.sure = 1; bt.textContent = tr('한 번 더 누르면 지웁니다'); } }
    else close();
  };
  el.onchange = e => {
    const t = e.target;
    if (t.matches('[data-q]')) { g.s.q = t.checked ? 1 : 0; g.sv(); return; }
    const d = t.dataset.d; if (!d) return;
    if (d === 'band') demo.band = +t.value; else if (d === 'sx') { if (t.value === '') delete demo.sx; else demo.sx = +t.value; } else if (d === 'alone') demo.alone = t.checked;
    // 나이와 성별을 알면 사전분포에 문헌의 나이, 성별 평균 이동을 쓴다 (psyche.json b5)
    if (demo.sx != null) demo.age = AGE[demo.band ?? 1]; else delete demo.age;
    g.sv(); redo();
  };
}
// 남은 문항을 리포트 안에서 한 번에
function quiz(box, done) {
  const it = (B().it ||= {}), g = god();
  box.hidden = false;
  box.innerHTML = `<h4>나를 알아가는 질문 (1 전혀 아니다, 5 매우 그렇다)</h4>` + ITEMS.slice(0, MINI).map((q, i) => it[i] != null ? '' : `<div class="qi" data-i="${i}"><span>${esc(q[2])}</span><div>${[1, 2, 3, 4, 5].map(x => `<button type="button" data-x="${x}">${x}</button>`).join('')}</div></div>`).join('')
    + `<div class="bt"><button type="button" class="y" data-s>답한 만큼 반영하기</button></div>`;
  box.onclick = e => {
    e.stopPropagation();
    const x = e.target.closest('[data-x]'); if (x) { const r = x.closest('[data-i]'); it[+r.dataset.i] = +x.dataset.x; r.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === x)); g.sv(); return; }
    if (e.target.closest('[data-s]')) done();
  };
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// ---- 나의 분신: 플레이어를 닮은 NPC 하나. 추정된 성격대로 걷고, 쉬고, 말을 건다 ----
let tw = null, chk = 0;

/** 지금 서 있는 자리에 분신을 둔다 (이미 있으면 옮긴다). 그때의 성격 추정값을 함께 저장한다 */
export async function place() {
  const g = G(), s = god().s; if (!g?.st?.pos) return;
  const { est } = await stats();
  s.m = { x: +g.st.pos.x.toFixed(1), z: +g.st.pos.z.toFixed(1), b5: est.mu.map(v => +v.toFixed(2)), d: day() }; god().sv();
  dropTwin(); boot();
  flash('🧍 나의 분신이 이 자리에 생겼어요. 당신의 성격대로 이 근처에서 지냅니다');
}
export function removeTwin() { delete god().s.m; god().sv(); dropTwin(); clearInterval(chk); chk = 0; }
function flash(m) { style(); D.getElementById('god-me-peek')?.remove(); const el = D.createElement('div'); el.id = 'god-me-peek'; el.className = 'on'; el.setAttribute('role', 'status'); el.textContent = m; D.body.appendChild(el); setTimeout(() => el.remove(), 5000); }

function sprite(THREE, text, bg, s) {
  const c = D.createElement('canvas'), x = c.getContext('2d'), f = 'bold 28px Pretendard Variable,sans-serif';
  x.font = f; c.width = Math.ceil(x.measureText(text).width) + 24; c.height = 42; x.font = f;
  x.fillStyle = bg; x.beginPath(); x.roundRect ? x.roundRect(0, 0, c.width, 42, 10) : x.rect(0, 0, c.width, 42); x.fill();
  x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(text, 12, 22);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, fog: false, alphaTest: .5 }));
  sp.scale.set(c.width * s, 42 * s, 1); sp.renderOrder = 5; return sp;
}
const dropSprite = sp => { if (!sp) return; sp.removeFromParent(); sp.material.map.dispose(); sp.material.dispose(); };
function dropTwin() {
  if (!tw) return;
  cancelAnimationFrame(tw.raf); tw.av?.dispose(); tw.dead = 1;
  tw.root.removeFromParent(); dropSprite(tw.label); dropSprite(tw.bub);
  tw.person?.traverse(m => { m.geometry?.dispose?.(); for (const mt of [].concat(m.material || [])) mt.dispose?.(); });
  tw = null;
}
// 분신의 겉모습 = 내 아바타 꾸미기 그대로(같은 부품, 같은 셰이더). 빙의 중이어도 내 원래 모습을 쓴다
const AKEY = 'seoulworld.avatar.v1', myLook = () => { try { return localStorage.getItem(AKEY) || ''; } catch { return ''; } };
async function dress() {
  const t = tw, g = G(); if (!t || t.busy) return; t.busy = 1;
  const want = myLook();
  try {
    const mgr = g.avatar?.makeDouble ? g.avatar : await g.ensureAvatar?.();
    if (!mgr?.makeDouble) throw 0;
    const av = await mgr.makeDouble(want ? JSON.parse(want) : undefined);
    if (t.dead || tw !== t) { av.dispose(); return; }
    t.av?.dispose(); t.av = av; t.look = want; t.root.add(av.obj);
    if (t.person) { t.person.removeFromParent(); t.person.traverse(m => { m.geometry?.dispose?.(); for (const mt of [].concat(m.material || [])) mt.dispose?.(); }); t.person = null; }
  } catch (e) { if (t.person) t.person.visible = true; t.look = want; } finally { t.busy = 0; }
}

/** 저장된 분신이 있으면 띄운다. 게임 시작 때 한 번, 그리고 place() 뒤에 부른다 */
export function boot() {
  const s = god().s.m, g = G(); if (!s || !g?.scene || !g.THREE) return;
  if (!tw) {
    const THREE = g.THREE, b5 = s.b5 || [0, 0, 0, 0, 0], [O, C, E, , N] = b5;
    const top = T5.map((k, i) => [k, b5[i]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    const root = new THREE.Group(); root.name = 'me-twin';
    // 아바타를 받는 동안(또는 못 받으면) 잠깐 쓰는 간단한 몸. 아바타가 오면 바로 치운다
    const person = g.makePerson ? g.makePerson() : null;
    if (person) { person.visible = false; person.traverse(m => { if (m.isMesh) { m.castShadow = false; m.material = m.material.clone(); } }); root.add(person); }
    const label = sprite(THREE, `🧍 ${tr('나의 분신')}, ${tr(TR[top[0]][0])} ${tr(top[1] >= 0 ? '높음' : '낮음')}`, 'rgba(91,33,182,.85)', .0011); label.position.y = 2.25; root.add(label);
    // 성격이 움직임에: 외향과 성실은 빠르게, 정서 민감은 오래 쉬고 가까이 머문다, 개방은 더 멀리, 외향은 말이 잦다.
    // 걷는 속도 기준 1.3 m/s(Bohannon and Andrews 2011 성인 평균 1.34), 성격 차이는 모형 추정
    const speed = Math.min(1.6, Math.max(.95, 1.3 + .12 * E + .08 * C - .06 * N)), rest = [Math.max(.8, 3 - E + .8 * N), Math.max(2.5, 8 - 1.5 * E + 1.5 * N)];
    const range = Math.max(3, 6 + 2.5 * O - 1.2 * N), talk = Math.max(9e3, 22e3 - 7e3 * E), greet = Math.max(3, 6 + 2 * E);
    tw = { root, person, av: null, look: null, label, bub: null, bubT: 0, b5, speed, rest, range, talk, greet, x: s.x, z: s.z, tx: s.x, tz: s.z, yaw: 0, phase: 0, wait: 1, last: 0, said: 0, near: false, s, raf: 0, sp: 0 };
    setTimeout(() => { if (tw?.person && !tw.av) tw.person.visible = true; }, 6e3);
  }
  if (!chk) chk = setInterval(watch, 1000);
  watch();
}
// 성격 점수 크기에 비례해 그 특성의 한마디를 고른다
function line() {
  const w = tw.b5.map(Math.abs), sum = w.reduce((a, v) => a + v, 0) + 1e-6; let r = Math.random() * sum, i = 0;
  while (i < 4 && (r -= w[i]) > 0) i++;
  const set = LINES[T5[i]][tw.b5[i] >= 0 ? 0 : 1]; return set[Math.random() * set.length | 0];
}
// 1초마다: 600m 안이면 장면에 넣고, 아니면 뺀다. 가까이 오면 한마디.
function watch() {
  const g = G(); if (!tw || !g?.st?.pos) return;
  const d = Math.hypot(g.st.pos.x - tw.s.x, g.st.pos.z - tw.s.z), on = d < 600;
  if (on && !tw.root.parent) { place3(); g.scene.add(tw.root); tw.last = 0; tw.raf = requestAnimationFrame(loop); } else if (!on && tw.root.parent) { tw.root.removeFromParent(); cancelAnimationFrame(tw.raf); }
  // 내 꾸미기가 바뀌면(옷장에서 저장) 분신도 다시 입는다
  if (on && !tw.busy && tw.look !== myLook()) dress();
  const pd = Math.hypot(g.st.pos.x - tw.x, g.st.pos.z - tw.z), now = Date.now();
  if (pd < tw.greet && !tw.near) { tw.near = true; say(tw.said ? line() : ME_LINE); } else if (pd > tw.greet + 8) tw.near = false;
  if (on && pd < 30 && now - tw.said > tw.talk && !tw.near) say(line());
}
function say(t) {
  const g = G(); if (!tw || !g?.THREE) return;
  tw.said = Date.now(); dropSprite(tw.bub);
  tw.bub = sprite(g.THREE, tr(t), 'rgba(37,99,235,.92)', .001); tw.bub.position.y = 2.9; tw.root.add(tw.bub); tw.bubT = 6;
}
function place3() { const g = G(); tw.root.position.set(tw.x, g.heightAt?.(tw.x, tw.z) ?? 0, tw.z); }
function loop() { if (!tw?.root.parent) return; tw.raf = requestAnimationFrame(loop); step(); }
function step() {
  if (!tw) return;
  const now = performance.now(), dt = Math.min(.1, tw.last ? (now - tw.last) / 1000 : 0); tw.last = now;
  if (!dt) return;
  if (tw.bub && (tw.bubT -= dt) <= 0) { dropSprite(tw.bub); tw.bub = null; }
  const g = G(), px = g.st.pos.x - tw.x, pz = g.st.pos.z - tw.z, pd = Math.hypot(px, pz), near = pd < tw.greet;
  let sp = 0, face = null;
  if (near) face = Math.atan2(px, pz); // 플레이어가 가까우면 멈춰서 바라본다
  else if (tw.wait > 0) tw.wait -= dt;
  else {
    const dx = tw.tx - tw.x, dz = tw.tz - tw.z, dd = Math.hypot(dx, dz);
    if (dd < .3) { tw.wait = tw.rest[0] + Math.random() * (tw.rest[1] - tw.rest[0]); const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * tw.range; tw.tx = tw.s.x + Math.sin(a) * r; tw.tz = tw.s.z + Math.cos(a) * r; }
    else { sp = Math.min(tw.speed, tw.sp + dt * 2.5, dd * 1.5 + .3); const m = Math.min(dd, sp * dt); tw.x += dx / dd * m; tw.z += dz / dd * m; face = Math.atan2(dx, dz); }
  }
  tw.sp = sp;
  // 몸을 확 돌리지 않고 초당 약 4 라디안까지만 돈다(실제 사람의 방향 전환)
  if (face != null) { let d = face - tw.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); tw.yaw += Math.sign(d) * Math.min(Math.abs(d), dt * 4); }
  place3(); tw.root.rotation.y = tw.yaw;
  if (tw.av) {
    // 아바타 메시는 프러스텀 컬링을 끈 스킨 메시라(뼈가 움직이면 경계가 틀려서) 직접 거른다: 화면 밖이거나 150 m 밖이면 안 그리고 뼈 계산도 쉰다.
    // 60 m보다 멀면 뼈 계산은 4프레임에 한 번(작게 보여 차이가 안 난다). 이름표는 계속 보여서 찾을 수 있다
    const T = g.THREE, c = g.camera, V = tw.cv ||= { f: new T.Frustum(), m: new T.Matrix4(), s: new T.Sphere(new T.Vector3(), 1.3) };
    V.s.center.set(tw.x, tw.root.position.y + .9, tw.z); V.f.setFromProjectionMatrix(V.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    const vis = pd < 150 && V.f.intersectsSphere(V.s); tw.av.obj.visible = vis;
    tw.acc = Math.min(.5, (tw.acc || 0) + dt); tw.fr = (tw.fr || 0) + 1;
    if (vis && (pd < 60 || tw.fr % 4 === 0)) { tw.av.step(tw.acc, sp); tw.acc = 0; }
    return;
  }
  const P = tw.person; if (!P) return; const L = P.userData;
  tw.phase += dt * sp * 4.2;
  const amp = Math.min(1, sp / 2) * .6, s = Math.sin(tw.phase) * amp;
  if (L.ll) L.ll.rotation.x = s; if (L.rl) L.rl.rotation.x = -s; if (L.la) L.la.rotation.x = -s * .8; if (L.ra) L.ra.rotation.x = s * .8;
  P.position.y = Math.abs(Math.sin(tw.phase)) * .05 * amp;
}
