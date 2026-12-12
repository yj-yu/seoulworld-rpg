// 랜덤 시민 빙의 시작 (번들 밖, 첫 시작 기본값일 때만 src/main.js가 시작 버튼을 누른 뒤 불러온다).
// index.html이 public/data/npc/spawn-pool.json에서 고른 시민(u)과 그 사람의 낮 일과 한 순간(h)으로
// 시민으로 살아보기(npc-ui liveAs)를 조용히 시작하고, 누구인지, 지금 무엇을 하러 어디로 가는지 소개 카드를 띄운다.
// 스폰 자리는 역 출구 앞 보도라서 건물 안, 차도, 물 위에 떨어지지 않는다. 카드의 한 번 누르기로 내 모습으로 돌아간다.
// 시민 이름, 페르소나, 장소 이름은 시뮬레이션 내용이라 영어 화면에서도 한국어로 둔다.
const D = document, esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
// 페르소나 첫 문장 (데이터가 중간에 잘려 있으면 마지막 쉼표까지만, 끝에 …)
const pers = t => { t = String(t).split(/(?<=[.!?])\s/)[0]; if (!/…$/.test(t)) return t; let k = -1; for (const m of t.matchAll(/(?:며|고|서|으로|지만|는데),?\s/g)) if (m.index > 12) k = m.index + m[0].trimEnd().length; return (k > 0 ? t.slice(0, k).replace(/,$/, '') : t.slice(0, t.lastIndexOf(' '))) + '…'; };
const AK = {
  commute_transit: '출퇴근길', work_focus: '일하는 중', lunch_local: '점심 먹으러 가는 길', breakfast_local: '아침 먹으러 가는 길', dinner_local: '저녁 먹으러 가는 길', park_leisure: '동네 산책', social_chat: '이웃 만나러 가는 길',
  rain_shelter: '비 피하는 중', errand_shop: '장보기, 볼일', cafe_break: '카페에서 쉬기', dog_walk: '반려견 산책', exercise_run: '운동하러 가는 길', hike: '등산 가는 길', night_fountain: '밤 산책',
};
const meal = (k, h) => k === 'lunch_local' && h < 10 ? 'breakfast_local' : k === 'lunch_local' && h >= 16 ? 'dinner_local' : k; // 식사 칸 이름은 시각으로 (아침 10시 전, 저녁 16시 뒤)
const CSS = `#koop-me{position:fixed;left:50%;top:max(84px,calc(env(safe-area-inset-top,0px) + 76px));transform:translate(-50%,-8px);z-index:45;width:min(400px,92vw);padding:16px 18px 14px;border-radius:18px;
background:linear-gradient(160deg,#1b2333f2,#0e131cf5);color:#e5e7eb;box-shadow:0 18px 50px #0008;border:1px solid #ffffff1f;font:500 13px/1.5 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;opacity:0;transition:opacity .25s,transform .25s}
#koop-me.on{opacity:1;transform:translate(-50%,0)}#koop-me .g{margin:0 0 10px;padding:0 0 10px;border-bottom:1px solid #ffffff14;color:#e9d5ff;font-size:12.5px;line-height:1.55}#koop-me .k{font-size:11px;font-weight:800;letter-spacing:.08em;color:#fbbf24}
#koop-me h3{margin:2px 0 2px;font-size:19px;color:#fff}#koop-me .s{color:#9ca3af;font-size:12.5px}#koop-me .p{margin:8px 0 0;color:#cbd5e1;font-size:12.5px}
#koop-me .n{margin:10px 0 0;padding:9px 11px;border-radius:11px;background:#ffffff0f;display:grid;grid-template-columns:auto 1fr;gap:2px 9px;align-items:center}
#koop-me .n b{color:#fff}#koop-me .n i{font-style:normal;font-size:20px;grid-row:1/3}#koop-me .n small{color:#9ca3af}
#koop-me .b{display:flex;gap:8px;margin-top:12px}#koop-me button{all:unset;cursor:pointer;flex:1;text-align:center;padding:9px 10px;border-radius:10px;font-weight:800;font-size:13px;background:#ffffff14;color:#e5e7eb}
#koop-me button.y{background:#f8fafc;color:#0b0f16}#koop-me button:hover{filter:brightness(1.12)}body.photo-mode #koop-me{display:none}
body.mb-touch #koop-me{top:auto;bottom:calc(env(safe-area-inset-bottom,0px) + 16px);transform:translate(-50%,8px)}body.mb-touch #koop-me.on{transform:translate(-50%,0)}
#koop-bd{position:fixed;inset:0;z-index:44;background:#0000;transition:background .3s}#koop-bd.on{background:#00000047}body.photo-mode #koop-bd{display:none}
#koop-me{max-height:calc(100vh - 16px);max-height:calc(100dvh - 16px);overflow:auto;box-sizing:border-box}body.mb-touch.mb-land #koop-me{bottom:8px;padding:12px 16px 10px}`;

export async function run(G, bs, toast) {
  const npc = await G.ensureNpc();
  await npc.readyPromise;
  // 시작 화면에서 다른 시민을 고르면(public/npc/who-pick.js) 부팅 때 받아 둔 자리와 다르므로 그 사람의 역 출구 앞으로 옮긴다
  { const O = G.manifest.origin, y = bs.hd * Math.PI / 180, x = (bs.lon - O.lon) * O.kx - Math.sin(y) * 3.2, z = (O.lat - bs.lat) * O.kz - Math.cos(y) * 3.2;
    if (Math.hypot(x - G.st.pos.x, z - G.st.pos.z) > 60) await G.teleport?.(x, z); }
  let n = npc.who(bs.u);
  if (!n?.plan) n = npc.citizens.find(c => c.plan && c.age >= 20);
  if (!n) return;
  // 지난번 살아보기 이어하기(npc-ui가 저장된 시민을 1.5초 뒤 되살림)가 이 시민을 덮어쓰지 않게 저장을 지우고, 잠시 뒤 한 번 더 확인한다
  try { localStorage.removeItem('seoulsim.nim.key.life'); } catch {}
  await npc.liveAs(n, 1, bs.h);
  setTimeout(() => { if (npc.life?.n !== n) void npc.liveAs(n, 1, bs.h); }, 1800);
  const b = n.plan.find(r => bs.h >= r[0] && bs.h < r[1]) || n.plan[0], an = n.anchors[b[3]] || n.anchors.home;
  const O = G.manifest.origin, st = G.st, ax = (an.lon - O.lon) * O.kx, az = (O.lat - an.lat) * O.kz, d = Math.round(Math.hypot(ax - st.pos.x, az - st.pos.z));
  st.camYaw = Math.atan2(ax - st.pos.x, az - st.pos.z) - Math.PI; // 갈 곳 쪽을 보게
  const hh = `${Math.floor(bs.h)}:${String(Math.floor((bs.h % 1) * 60)).padStart(2, '0')}`;

  // 강림 연출 (public/god/descend.js): 하늘에서 빛이 내려와 이 사람에게 깃든 뒤에 소개 카드를 띄운다
  await import(new URL('god/descend.js', D.baseURI).href).then(m => m.play(G, n.displayName)).catch(() => {});
  const s = D.createElement('style'); s.textContent = CSS; D.head.appendChild(s);
  const el = D.createElement('div'); el.id = 'koop-me'; el.setAttribute('role', 'dialog');
  // 처음 한 번만 프롤로그 (docs/STORY.md): 당신은 바깥에서 온 신이고, 시민에게 깃들어야 세상을 만질 수 있다
  const god = window.__god, pro = god && !god.s.i;
  if (pro) { god.s.i = 1; god.sv(); }
  el.innerHTML = (pro ? `<p class="g">이 한국은 공공데이터로 지은 시뮬레이션입니다. 당신은 그 바깥에서 왔습니다. 몸이 없어 시민 한 사람에게 깃들어야 세상을 만질 수 있고, 깃들어 지내는 동안 권능이 하나씩 깨어납니다.</p>` : '')
    + `<div class="k">오늘 당신이 깃든 사람</div><h3>${esc(n.displayName)}</h3>`
    + `<div class="s"><span>${n.age}세</span>, ${/^무직$|^$/.test(n.occupation || '') ? '<span>동네 주민</span>' : `<span translate="no">${esc(n.occupation)}</span>`}, <span translate="no">${esc(n.districtShort)}</span></div>`
    + (n.persona ? `<p class="p" translate="no">${esc(pers(n.persona))}</p>` : '')
    + `<div class="n"><i>🕒</i><b><span>${hh}</span> <span>${esc(AK[meal(b[2], bs.h)] || '외출 중')}</span></b><small><span translate="no">${esc(an.label)}</span> <span>${d < 120 ? '바로 이 근처' : d.toLocaleString() + 'm 앞'}</span></small></div>`
    + `<div class="b"><button type="button" class="y">이 사람으로 살기</button><button type="button">내 모습으로 시작</button></div>`;
  // 8차: 카드는 고를 때까지 기다리는 창이라 뒤를 살짝 어둡게 덮는다 (폰에서 카드가 조이스틱, 버튼과 겹쳐 보이던 것). 바깥을 누르면 이 사람으로 산다
  const bd = D.createElement('div'); bd.id = 'koop-bd'; bd.append(el); D.body.appendChild(bd);
  let open = true;
  G.ensureUi?.().then(u => u?.addBusy?.(() => open)).catch(() => {});
  D.exitPointerLock?.();
  requestAnimationFrame(() => { el.classList.add('on'); bd.classList.add('on'); });
  const close = keep => {
    if (!open) return; open = false; el.classList.remove('on'); setTimeout(() => { bd.remove(); s.remove(); }, 300); // 카드가 사라지는 0.3초 동안도 뒤를 덮어 둔다 (반쯤 보이는 카드가 버튼과 겹쳐 보이지 않게)
    removeEventListener('keydown', kd, true);
    if (!keep) void npc.liveAs(void 0); else { toast?.('💡 지금 할 일과 다음 할 일은 왼쪽 위 장소 카드에 있어요 (폰은 눌러서 펼치기). 자동 생활 버튼은 이 사람의 하루를 따라 움직입니다'); setTimeout(() => import(new URL('god/vignette.js', D.baseURI).href).then(m => m.start(n, bs.h)).catch(() => {}), 4000); } // 깃든 하루 첫 장면: 오른쪽 작은 카드, 게임을 멈추지 않고 14초 뒤 저절로 닫힘, 끌 수 있음
    if (!matchMedia('(pointer: coarse)').matches) G.renderer?.domElement?.requestPointerLock?.()?.catch?.(() => {});
  };
  // 고르지 않고 움직이거나(30 m) 순간이동, 집,가게에 들어가면 이미 깃든 상태 그대로 받아들인 것으로 보고 닫는다. 예전엔 카드가 수영, 비행, 집 안까지 화면 아래를 계속 가렸다
  const p0 = { x: G.st.pos.x, z: G.st.pos.z }, mv = setInterval(() => { if (!open) return clearInterval(mv); const q = G.st.pos; if (Math.hypot(q.x - p0.x, q.z - p0.z) > 30 || D.body.classList.contains('hm-in') || D.body.classList.contains('ci-inside')) { clearInterval(mv); close(true); } }, 500);
  const kd = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(e.key === 'Enter'); } };
  addEventListener('keydown', kd, true);
  const [yes, no] = el.querySelectorAll('button');
  yes.onclick = () => close(true); no.onclick = () => close(false);
  bd.onclick = e => { if (e.target === bd) close(true); };
}
