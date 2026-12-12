import { schedulePace, streetPace } from './pace.js';
import { idleCue, stepGait, writeFade, blendPoses } from './gait.js';
import { hypot as hy } from '../lib/hyp.js';
// 시민(NPC) 관리자. Vite 번들 밖 모듈(lazy-entry의 extMod('npc')로 처음 쓸 때 받는다). 번들 함수와 three.js는 globalThis.__koopLib로 받고, CSS는 번들에 남는다.
const { THREE, SEOUL_DONGS, assetUrl, segProj, mkEl, ldJ, svJ, n3, getSh, loadGlbGeometries, wanted, lifeText, FleetSpecs, T3 } = globalThis.__koopLib;
const { DataTexture, RGBAFormat, FloatType, NearestFilter, MeshDepthMaterial } = T3;
import {
  MemoryStream, NemotronBridge, selectHonorificRegister, hashString, HONORIFIC_REGISTERS,
  setNpcTemplates, fmtTpl, fmtClk, fmtA, computeSpawnWeight, evalHab, sidewalkFlowMultiplier,
  expandMultiGenRoster, SocialEngine, applyWorldEvents, cl, rd, isKid, addMem, npkTrait, mkO, pickCitizenArchetype, fitLook, spkTp,
  getArchetypeCadence, realHs, realSpd, stepWalkPhase, pickCrowdArchetype, stepNeighborGreeting, planAt, getDistrictCrowdWeights, stepTrack,
} from './core.js';
import { createCitizenDensity, crowdMix, isWeekend, tempCrowd } from './citizen-density.js';
import { weekday } from '../traffic-ext/nightlife.js';
import { breakNow, lunarPhase } from '../lib/kr-holidays.js';
import { pedestrianFlow, pedestrianRoute } from './walking.js';
import { dialectFor } from './dialect.js';
import { createRegionalCitizens } from './regional-citizen.js';
import { lookFor } from './citizen-avatar.js';
export { lookFor };

const { min, max, sin, cos, atan2, abs, round, floor, sqrt } = Math;
// 병합 NPC 메시: 다른 아키타입 정점은 셰이더 첫머리에서 클립 밖 한 점으로 보내고 반환(면적 0 → 래스터 없음, 본 텍스처 조회 생략)
const fold = (sh, dec) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${dec}attribute float aKd;`).replace(/void\s+main\s*\(\s*\)\s*\{/, 'void main(){\nif(abs(aKd-aAnim.z)>.5){gl_Position=vec4(0,0,2,1);return;}'); };
const MAX_VIS = 64, CORE_VIS = 14, CROWD_MAX = 40, CS = 500, D = document;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const show = (e, v) => { e.style.display = v ? 'block' : 'none'; }, cls = (e, c, v) => e?.classList.toggle(c, !!v);
const d2 = (ax, az, bx, bz) => hy(ax - bx, az - bz);
const turn = (a, dx, dz, k) => { const ty = atan2(dx, dz); a.yaw += atan2(sin(ty - a.yaw), cos(ty - a.yaw)) * k; };

export function createNpcManager(
  scene, camera, detectDistrict, manifest, heightAt, coverAt, streamer, coll, st, env, weather, isLowSpec, onToast,
) {
  const NC = getSh().ui.npc, NID = NC.id, NCOL = NC.c, NK = NC.k, NT = NC.t, KEY = NID[0];
  const getKey = () => { try { return sessionStorage[KEY] || ''; } catch { return ''; } };
  const { lat: oLat, lon: oLon, kx, kz } = manifest.origin, uN = { value: 0 }, uB = { value: null }, uT = { value: 0 }, uHP = { value: [] };
  // 마음 모형(psyche.js): 자세와 걸음 빠르기에 쓴다. 못 받으면 나이로만 정한다
  let PY = null;
  const toX = lo => (lo - oLon) * kx, toZ = la => -(la - oLat) * kz, toLL = (x, z, n = 4) => [rd(oLat - z / kz, n), rd(oLon + x / kx, n)];
  const ringGeo = new THREE.TorusGeometry(.11, .014, 6, 20).rotateX(1.85), ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: .85, depthWrite: false });
  const ringMesh = Object.assign(new THREE.Mesh(ringGeo, ringMat), { visible: false });

  let cMat, boneTex = null, citizens = [], active = [], crowd = [], nearest = null, sel = null, open = false, ready = false, disposed = false, curGu = '';
  let lastPX = 1e9, lastPZ = 1e9, lastKey = '', lastSig = -1, warmed = false, recheckT = 0, simT = 0, unread = 0, ride = null, trk = null, trkT = 0, hmT = 0;
  const homeIn = new Map(), atHome = (n, h) => homeIn.get(n.uuid) === planAt(n, h)?.[0];
  // 지방 도시 시민(npc/regional-citizen.js): 서울 시민 묶음을 그 지역 이름,동네,장소로 바꾼 묶음. refreshActive 가 지역마다 정함
  let regCur = null;
  const regCit = createRegionalCitizens({ hash: hashString, trait: npkTrait, T: () => T });
  let dens = null, sim = null, T, ui, rainShock = false, speedMult = 1, simClockH = null, socClk = 0, socAcc = 0, evAcc = 0, modeLbl = '', bubCd = 0, bubU = '', quietMode = true;

  let lastLow = false;
  const batches = [], slots = new Map(), guMap = new Map(), guC = [], subPts = [], hubPts = [], chunkNets = new Map(), liveAct = new Map(), liveCr = new Map();
  const social = new SocialEngine(), memMap = new Map(), chatMap = new Map(), pAff = new Map(), hvr = [0, 0];
  let guests = [], guestOnly = false; const hide = new Set(); let nearAv = null, nearP = null;
  const o3 = new THREE.Object3D(), tmpCol = new THREE.Color(), accCol = new THREE.Color(), tmpV = new THREE.Vector3();
  o3.rotation.order = 'YXZ';

  const [promptEl, tickerEl, drawerEl, bub, pillEl] = NC.p.map((s, i) => mkEl(i && i < 3 ? 'div' : 'button', s ? { id: 'npc-' + s } : { className: 'npc-bub' }, D.body));
  const setOpen = v => (open = v, cls(drawerEl, 'open', v), cls(pillEl, 'on', v));
  const syncPill = v => { if (cls(pillEl, 'show', v)) { const t = fmtTpl(NT[0], [esc(curGu || T.pr.d.dist), active.length + crowd.length]); if (t !== pillEl._t) pillEl.innerHTML = pillEl._t = t; } };
  const closeDrawer = () => setOpen(false);
  const toggleOpen = () => (open ? closeDrawer() : openDrawer());
  bub.onclick = () => bub._u && openDrawer(bub._u); promptEl.onclick = () => interactNearest(); pillEl.onclick = () => (toggleOpen(), pillEl.blur());
  // 시민 창은 Shift+N: N 은 날씨 바꾸기(도움말, 메뉴 타일). 예전엔 이 처리기가 N 을 먼저 가로채 날씨 대신 시민 창이 떴다
  const onKey = e => ready && !e.repeat && !(e.ctrlKey || e.metaKey || e.altKey) && !/INPUT|TEXTAREA|SELECT/.test(D.activeElement?.tagName) && e.shiftKey && e.code === 'KeyN' && (e.preventDefault(), e.stopImmediatePropagation(), toggleOpen());
  addEventListener('keydown', onKey, true);

  const el = id => drawerEl.querySelector('#ni-' + id), H = (id, s) => { const x = el(id); if (x) x.innerHTML = s; }, f = (i, v) => fmtTpl(ui.f[i], v);
  const todOf = () => env?.tod || NK[24], effW = w => (rainShock || (w ?? weather?.mode) === NK[26] ? NK[26] : NK[25]), effH = () => (+globalThis.__game?.hour >= 0 ? +globalThis.__game.hour % 24 : simClockH ?? (ui?.th[todOf()] ?? 12.5));
  const actIds = () => active.map(a => a.npc.uuid), noOcc = n => n.occupation === NID[12], occOf = n => (noOcc(n) ? ui.rd.res : n.occupation);
  const findAg = u => active.find(a => a.npc.uuid === u), findNpc = u => findAg(u)?.npc || citizens.find(c => c.uuid === u) || regCit.find(u);
  const bump = n => { unread = open ? 0 : min(99, unread + n); const b = D.getElementById(NID[1]); if (b && ui) b.textContent = fmtTpl(ui.rd.hud[+!!unread], [unread]); };

  const getMem = n => memMap.get(n.uuid) || (() => {
    const ms = new MemoryStream({ maxMemories: 48 }), now = Date.now(), an = n.anchors, h = npkTrait(n)[0];
    for (const [tpl, dt, imp, k] of ui.mi) if (an[k]) addMem(ms, fmtTpl(tpl, [an[k].label, n.housing_type, n.family_type, n.occupation, h]), now - dt, imp, an[k].lat, an[k].lon, [an[k].label]);
    for (const [u, k] of (n.rel || []).slice(0, 2)) { const o = findNpc(u); o && addMem(ms, fmtTpl(ui.rl[k], [o.displayName, (k === 'c' ? an.work : k === 'n' ? an.home : an.leisure)?.label || an.home.label]), now - 9e5, .7, null, null, ['rel']); }
    for (const e of saved[n.uuid]?.m || []) addMem(ms, ...e);
    return memMap.set(n.uuid, ms), ms;
  })();

  // 태우기 목적지: 계획 현재 행의 앵커(비 오면 shelter, 650m까지). 60m 안이면 예전처럼 직장/여가 쪽
  const destFor = (n, x = st?.pos.x || 0, z = st?.pos.z || 0, m = 0) => {
    const an = n.anchors, p = !m && an[effW() === NK[26] ? 'shelter' : planAt(n, effH())?.[3]], g = c => [toX(c.lon) - x, toZ(c.lat) - z];
    let c = p, [dx, dz] = p ? g(p) : [0, 0], d = hy(dx, dz);
    if (!p || d < 60) { c = (m ? an.leisure : an.work) || an.shelter; [dx, dz] = g(c); d = hy(dx, dz) || 1; }
    const r = (c === p ? min(d, 650) : cl(d, m ? 160 : 320, m ? 540 : 650)) / d;
    return { x: x + dx * r, z: z + dz * r, l: c.label };
  };
  // 추적 NPC 1명(마지막으로 말 건, 태운 지명 페르소나). 익명 군중은 해당 없음
  const flow = pedestrianFlow((x, z, a) => {
    const sy = swA(x, z, 2);
    return sy > -1e8 && (a.y == null || abs(sy - a.y) < .7) && rfA(x, z) <= -1e8;
  });
  const track = n => { if (!n?.plan || isKid(n) || trk?.n === n) return; const o = trk && findAg(trk.n.uuid); if (o) o._g = 0; trk = { n }; trkT = 9; };
  const aim = (a, g = trk?.a && [toX(trk.a.lon), toZ(trk.a.lat)]) => {
    if (!a?.pts || !g) return;
    const P = a.pts, k = P.length - 2; a._g = g;
    if (k > 0) { a.d = d2(P[k], P[k + 1], ...g) < d2(P[0], P[1], ...g) ? 1 : -1; a._tv = -1; }
  };

  const setNav = (x, m = 0) => {
    const n = x?.npc || x, ag = x?.npc ? x : n && findAg(n.uuid);
    if (ride?.ag) ride.ag.ab = 0;
    if (!n || (!m && isKid(n)) || (ride?.n === n && ride.m === m)) { ride = null; cls(tickerEl, 'show', 0); render(); return null; }
    const d = !m && ag?.rd || destFor(n, m ? st?.pos.x : ag?.x, m ? st?.pos.z : ag?.z, m); if (!m && ag) ag.hl = 0;
    ride = { m, ag, n, ...d, cd: 0 }; closeDrawer(); m || track(n);
    onToast?.(fmtTpl(m ? ui.rd.sGo : ui.rd.board[n.age >= 65 ? 2 : hashString(n.uuid) & 1], m ? [n.displayName, d.l] : [d.l]));
    return ride;
  };

  const swFor = (n, h, w, z = 0, g = 0) => computeSpawnWeight(n, mkO(27, [h, w, z, g, social.activeTopic]));
  function stepSocialNow(maxDistM = 4.6, cooldownSec = 26) {
    if (!ready || active.length < 2) return [];
    const { encounters } = social.stepSocialTick({ ...mkO(28, [active, socClk, effH(), effW(), maxDistM, cooldownSec, getMem, 1, 1]), wallNow: Date.now() });
    for (const e of encounters) {
      e.sp.talkT = e.li.talkT = 5.4; e.sp.w = e.li; e.li.w = e.sp;
      e.sp.say = e.reply.length > 36 ? e.reply.slice(0, 35) + '…' : e.reply; e.li.say = '';
    }
    if (encounters.length) { if (!quietMode) bump(encounters.length); render(); }
    return encounters;
  }

  // 플레이어와의 기억 저장 (localStorage): 시민별 최근 기억 10개, 호감도, 대화 8줄. 최근 40명까지.
  const memKey = KEY + '.mem', saved = ldJ(memKey, {});
  const saveMem = n => {
    const ms = memMap.get(n.uuid); if (!ms) return;
    saved[n.uuid] = { m: ms.entries.filter(e => e.tags.includes('p')).slice(-10).map(e => [e.text, e.timestamp, e.importance, e.lat, e.lon, e.tags]), a: pAff.get(n.uuid) || 0, c: (chatMap.get(n.uuid) || []).slice(-8).map(({ r, t, g }) => ({ r, t, g })), t: Date.now() };
    for (const u of Object.keys(saved).sort((a, b) => saved[b].t - saved[a].t).slice(40)) delete saved[u];
    svJ(memKey, saved);
  };
  for (const [u, v] of Object.entries(saved)) { pAff.set(u, v.a || 0); chatMap.set(u, (v.c || []).map(m => ({ ...m, o: 1 }))); }

  // 서랍 UI와 시민으로 살아보기는 public/npc/npc-ui.js (번들 밖). 불러오기 전에는 그리지 않고, 여는 요청은 불러온 뒤 처리한다.
  let ux = null, uxP = null;
  const S = {
    get sel() { return sel; }, set sel(v) { sel = v; },
    get ride() { return ride; },
    get simClockH() { return simClockH; }, set simClockH(v) { simClockH = v; },
    get rainShock() { return rainShock; }, set rainShock(v) { rainShock = v; },
    get speedMult() { return speedMult; }, set speedMult(v) { speedMult = v; },
    get open() { return open; }, get active() { return active; }, get crowd() { return crowd; }, get citizens() { return citizens; }, get nearest() { return nearest; }, get curGu() { return curGu; }, get modeLbl() { return modeLbl; }, get lastPX() { return lastPX; }, get lastPZ() { return lastPZ; }, get disposed() { return disposed; },
  };
  const render = (...a) => ux?.render(...a), injectTopic = (...a) => ux?.injectTopic(...a);
  const openDrawer = id => ux ? ux.openDrawer(id) : (uxP?.then(u => u?.openDrawer(id)), false), sendUtterance = async (...a) => (await uxP, ux?.sendUtterance(...a));
  const interactNearest = () => (!ride && nearest?.hl && st?.inCar) ? !!setNav(nearest) : openDrawer(nearest?.npc?.uuid);

  function poolFor(wx, wz, gu, n = 3) {
    if (regCur) return [regCur.gu, regCur.pool];
    if (!guC.length) return [gu || NID[11], citizens];
    const near = guC.map(g => [g[0], d2(g[1], g[2], wx, wz)]).sort((a, b) => a[1] - b[1]);
    const g0 = gu || near[0][0], pool = [...new Set([g0, ...near.slice(0, n).map(x => x[0])].flatMap(g => guMap.get(g) || []))];
    return [g0, pool.length >= 8 ? pool : citizens];
  }

  const minDist = (pts, x, z) => { let b = 1e9; for (const p of pts) b = min(b, d2(p[0], p[1], x, z)); return b; };
  const swA = (x, z, d = 1) => coll.sidewalkAt?.(x, z, d) ?? -1e9, rfA = (x, z) => coll.roofAt(x, z, 1 / 0), hRd = (x, z) => coll.hasRoad?.(x, z);
  const swOk = (x, z, d = 1) => swA(x, z, d) > -1e8 && rfA(x, z) <= -1e8, mid = t => t * CS + 250;
  const pickW = (chs, ws, r) => { for (let i = 0; i < chs.length; i++) if ((r -= ws[i]) <= 0) return chs[i]; return chs[0]; };
  const netFlow = (chs, h, wKey) => {
    const ws = chs.map(c => c.v * sidewalkFlowMultiplier(c.zn, h, wKey) * min(2.4, c.l / 40) * (c.c <= 2 && /sub|com/.test(c.zn) ? 1.7 : c.c >= 4 && c.zn === NT[4] ? .45 : 1));
    return [ws, ws.reduce((a, b) => a + b, 0)];
  };
  const kidXY = (g, ks = 1) => {
    const x = g.x - sin(g.yaw) * .8 + cos(g.yaw) * .52 * ks, z = g.z - cos(g.yaw) * .8 - sin(g.yaw) * .52 * ks;
    return swOk(x, z, 2) ? [x, z] : [g.x - sin(g.yaw) * .95, g.z - cos(g.yaw) * .95];
  };

  function getChunkNet(tx, tz) {
    const k = `${tx},${tz}`, pk = hRd(tx, tz);
    if (!pk || !coll.sidewalkAt) return chunkNets.delete(k), null;
    const hit = chunkNets.get(k); if (hit?.pk === pk) return hit;
    if (nJob?.k === k) nJob = null;
    const g = netSteps(tx, tz, k, pk); let r;
    while (!(r = g.next()).done);
    return r.value;
  }
  // 청크 보행 길망 만들기는 한 번에 30 ms쯤 걸려(번화가), 둘레 5 x 5 청크 중 아직 없는 것을 프레임당 2 ms씩 미리 만들어 둔다.
  // 같은 함수(netSteps)를 나눠 돌릴 뿐이라 결과는 그 자리에서 만든 것과 같다. 다 되었을 때 도로 자료가 바뀌었으면 버린다
  let nJob = null;
  function warmNets(px, pz, low) {
    if (!coll.sidewalkAt) return;
    if (!nJob) {
      const cx = floor(px / CS), cz = floor(pz / CS); let best = null, bd = 9;
      const radius = low ? 1 : 2;
      for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        const tx = cx + dx, tz = cz + dz, k = `${tx},${tz}`, pk = hRd(tx, tz), d = dx * dx + dz * dz;
        if (pk && chunkNets.get(k)?.pk !== pk && d < bd) { bd = d; best = [tx, tz, k, pk]; }
      }
      if (!best) return;
      nJob = { k: best[2], pk: best[3], tx: best[0], tz: best[1], g: netSteps(best[0], best[1], best[2], best[3], 1) };
    }
    const t0 = performance.now(); let r;
    while (!(r = nJob.g.next()).done) if (performance.now() - t0 > (low ? 1 : 2)) return;
    const j = nJob; nJob = null;
    if (hRd(j.tx, j.tz) === j.pk && chunkNets.get(j.k)?.pk !== j.pk) { chunkNets.set(j.k, r.value); if (low) lastSig = -1; }
  }
  function* netSteps(tx, tz, k, pk, slow) {
    const bldgs = [], xLo = tx * CS - 80, xHi = (tx + 1) * CS + 80, zLo = tz * CS - 80, zHi = (tz + 1) * CS + 80;
    n3((dx, dz) => { for (const b of coll.byChunk?.get(`${tx + dx},${tz + dz}`) || []) if (b.bx === undefined) bldgs.push(b); });
    for (const b of coll.extra || []) if (b.x1 >= xLo && b.x0 <= xHi && b.z1 >= zLo && b.z0 <= zHi) bldgs.push(b);
    // 75 m 격자: 구간마다 수천 동을 다 훑지 않고 주변 칸만 본다(원래 순서로 정렬해 결과는 같다)
    const BG = new Map(), bS = new Int32Array(bldgs.length), bc = v => floor(v / 75); let bSt = 0;
    bldgs.forEach((b, i) => { for (let gx = bc(b.x0); gx <= bc(b.x1); gx++) for (let gz = bc(b.z0); gz <= bc(b.z1); gz++) { const q = gx * 65536 + gz, a = BG.get(q); a ? a.push(i) : BG.set(q, [i]); } });
    const near = [];
    const chs = [];
    // [BLDG-B] regional pavement has gaps at every lane mouth and driveway (no pavement or carriageway there: kind 0), and a chain was
    // cut at the first point without pavement, so the regional streets broke into short pieces (pieces under 11 m dropped) that
    // citizens paced without reaching a junction (Seomyeon, gpu-a 1213-o). Outside the Seoul manifest a chain goes on over a gap of up
    // to GAP_MAX m when the pavement comes back and the line over the gap has no roof or water (sideOk any)
    const reg = !manifest.chunks?.[k], GAP_MAX = 12;
    let gap = 0;
    if (slow) yield;
    let nW = 0;
    for (const w of Array.from(streamer.roadWaysAround?.(mid(tx), mid(tz), 10) || [])) {
      if (slow) yield;
      // 골목(5), 보행로(6): 보도 없이 길 전체가 보행 공간 (명동 같은 보행가). 길 가운데 양쪽 두 줄, 번화가(상업, 역세권)에서만
      if (w.c < 1 || w.c > 6 || w.bridge || w.ys || !(w.pts?.length > 1)) continue;
      const pw = w.c > 4, P = w.pts, hw = w.w * .5, cands = pw ? [[hw * .4, .2]] : w.c <= 1 ? [[hw + 1.9, .46], [hw + .9, .18]] : w.c <= 3 ? [[hw + 1.45, .34], [hw + .9, .18]] : [[hw + .9, .18]];
      for (const s of [1, -1]) {
        let raw = [], rLen = 0;
        const flush = () => {
          if (raw.length >= 3 && rLen >= 11) {
            const [mx, mz, my] = raw[raw.length >> 1];
            if (floor(mx / CS) === tx && floor(mz / CS) === tz) {
              let fb = 0, nb = 0, cv = 0, rc = 0, cc = 0;
              near.length = 0; bSt++;
              for (let gx = bc(mx - 75); gx <= bc(mx + 75); gx++) for (let gz = bc(mz - 75); gz <= bc(mz + 75); gz++) for (const i of BG.get(gx * 65536 + gz) || []) if (bS[i] !== bSt) { bS[i] = bSt; near.push(i); }
              near.sort((p, q) => p - q);
              for (const i of near) {
                const b = bldgs[i], ex = max(0, b.x0 - mx, mx - b.x1), ez = max(0, b.z0 - mz, mz - b.z1), d = sqrt(ex * ex + ez * ez);
                if (d > 75) continue;
                const gY = b.top - my > 16 ? heightAt((b.x0 + b.x1) * .5, (b.z0 + b.z1) * .5) : my;
                if (b.top < my - 5 || gY > my + 12) continue;
                nb++; if (d <= 32) fb++;
                const bh = max(3, b.top - gY), ar = cl((b.x1 - b.x0) * (b.z1 - b.z0), 40, 2200);
                if (b.k === 3 || b.k === 7 || bh >= 20) cv += ar * cl(bh / 3.3, 1, 30); else if (b.k === 4) cc++; else rc++;
              }
              const ds = minDist(subPts, mx, mz), slp = hy(heightAt(mx + 14, mz) - heightAt(mx - 14, mz), heightAt(mx, mz + 14) - heightAt(mx, mz - 14)) / 28;
              const hab = evalHab(coverAt(mx, mz), my, slp, min(4, w.c), fb, nb, cv, rc, cc, ds, min(ds, minDist(hubPts, mx, mz)));
              if (hab && (!pw || /com|sub/.test(hab[1]))) {
                const p = [raw[0][0], raw[0][1]], u = [0]; let lw = raw[0][3], l = 0;
                for (let i = 1; i < raw.length; i++) {
                  const [cx, cz, , clw] = raw[i], px0 = p.at(-2), pz0 = p.at(-1); lw = min(lw, clw);
                  if (i + 1 < raw.length) {
                    const [nx2, nz2] = raw[i + 1], dx = nx2 - px0, dz = nz2 - pz0, L = hy(dx, dz);
                    if (L > .2 && L < 22 && abs((cx - px0) * dz - (cz - pz0) * dx) / L < .18 && swA((px0 + nx2) * .5, (pz0 + nz2) * .5) > -1e8) continue;
                  }
                  const sl = d2(cx, cz, px0, pz0);
                  if (sl >= .6) { p.push(cx, cz); u.push(l += sl); }
                }
                if (p.length >= 4 && l >= 10)
                  chs.push({ tx, tz, p, u, l, y0: raw[0][2], y1: raw.at(-1)[2], x: mx, z: mz, c: w.c, w: lw, v: hab[0], zn: hab[1], n0: [], n1: [] });
              }
            }
          }
          raw = []; rLen = 0;
        };
        for (let i = 0; i + 1 < P.length; i++) {
          if (slow && !(++nW & 1)) yield;
          const [x0, z0] = P[i], [x1, z1] = P[i + 1], segL = d2(x1, z1, x0, z0); if (segL < .4) continue;
          const ux = (x1 - x0) / segL, uz = (z1 - z0) / segL, nx = uz * s, nz = -ux * s, stp = max(1, round(segL / 4.2));
          for (let j = raw.length ? 1 : 0; j <= stp; j++) {
            const t = j / stp, bx = x0 + (x1 - x0) * t, bz = z0 + (z1 - z0) * t;
            let vx = 0, vz = 0, sy = -1e9, lw = 0;
            for (const [off, w2] of cands) {
              const tx2 = bx + nx * off, tz2 = bz + nz * off, y2 = pw ? heightAt(tx2, tz2) : swA(tx2, tz2);
              if (pw ? rfA(tx2, tz2) <= -1e8 && coverAt(tx2, tz2) !== 3 : y2 > -1e8 && swA(tx2 + nx * .22, tz2 + nz * .22) > -1e8 && swA(tx2 - nx * .22, tz2 - nz * .22) > -1e8 && rfA(tx2, tz2) <= -1e8 && coverAt(tx2, tz2) !== 3) { vx = tx2; vz = tz2; sy = y2; lw = w2; break; }
            }
            if (sy <= -1e8) { if (reg && raw.length) gap = 1; else flush(); continue; }
            const last = raw.at(-1), ds = last ? d2(vx, vz, last[0], last[1]) : 0;
            if (last && (ds > (gap ? GAP_MAX : 9.5) || (ds > .4 && abs(sy - last[2]) / ds > .145) || (gap && !sideOk(last[0], last[1], vx, vz, ds, 1)))) flush();
            gap = 0;
            if (!raw.length || ds >= 1.1) {
              if (raw.length) rLen += d2(vx, vz, raw.at(-1)[0], raw.at(-1)[1]);
              raw.push([vx, vz, sy, lw]);
              if (rLen >= 125) { const tail = raw.at(-1); flush(); raw.push(tail); }
            }
          }
        }
        flush();
      }
    }
    const net = { tx, tz, pk, chs, ls: '' };
    if (!slow) chunkNets.set(k, net);
    return net;
  }

  const pairC = new WeakMap();
  // [BLDG-B] crosswalks over wide regional roads. Chain ends are linked only within 18.5 m, so citizens never crossed the 18 to 26 m
  // arterials at regional signal junctions (Seomyeon: 2 of 19 signal junctions had a crossing link). Outside Seoul (chunks not in the
  // Seoul manifest), two chain ends by a crosswalk pad (road detail 2, korea-stream joins the junctions so the worker paints them)
  // 18.5 to XL_MAX m apart are linked as a crossing (cr, so the walker waits for the pedestrian light, traffic pedGo) when the line between
  // them runs only over pad and pavement, at least XL_PAD of it pad, with no roof or water on it. Checked once per chain pair (pairX)
  const XL_MAX = 36, XL_PAD = .6, pairX = new WeakMap();
  // [BLDG-B] two chain ends on the same level. Chain ends are linked only when their heights differ by .75 m or less (not a deck over the
  // ground). In the regional cities the chain heights follow the real terrain, which falls 1 to 1.5 m across a 12 m road on a slope
  // (Seomyeon 35.1581,129.0593: 15.42 and 16.93 m), so the browser linked far fewer chains than the tests (heightAt 0 there). Outside
  // the Seoul manifest (reg) the ends compare their height above their own terrain instead
  const lvlOk = (ax, az, ay, bx, bz, by, reg) => abs(reg ? ay - heightAt(ax, az) - by + heightAt(bx, bz) : ay - by) <= .75;
  const regCh = c => !manifest.chunks?.[`${c.tx},${c.tz}`];
  // [BLDG-B] a regional chain cut off on all sides (no link, no hop: deadHops below), and the spawn weights with such chains at a tenth
  const isoCh = c => !!c && regCh(c) && !c.n0.length && !c.n1.length && !c.hp0 && !c.hp1;
  const isoW = (chs, ws) => { const w = ws.map((v, i) => (isoCh(chs[i]) ? v * .1 : v)); return [w, w.reduce((a, b) => a + b, 0)]; };
  const padA = (x, z) => swA(x, z, 2) > -1e8 && !(swA(x, z) > -1e8);
  // a pad within 5 m of chain end e (8 directions at 2.5 and 5 m), kept on the chain
  const padEnd = (c, e) => {
    const k = e ? 'pe1' : 'pe0';
    if (c[k] === undefined) {
      const x = e ? c.p.at(-2) : c.p[0], z = e ? c.p.at(-1) : c.p[1]; let f = 0;
      for (const r of [2.5, 5]) for (let q = 0; q < 8 && !f; q++) if (padA(x + cos(q * Math.PI / 4) * r, z + sin(q * Math.PI / 4) * r)) f = 1;
      c[k] = f;
    }
    return c[k];
  };
  const xOk = (ax, az, bx, bz, d) => {
    const n = Math.ceil(d / 1.5); let p = 0;
    for (let k = 1; k < n; k++) {
      const qx = ax + (bx - ax) * k / n, qz = az + (bz - az) * k / n;
      if (rfA(qx, qz) > -1e8 || coverAt(qx, qz) === 3) return 0;
      if (padA(qx, qz)) p++; else if (!(swA(qx, qz) > -1e8)) return 0;
    }
    return p >= XL_PAD * (n - 1);
  };
  function longCross(all) {
    const Q = [], G = new Map(), gk = (x, z) => floor(x / XL_MAX) * 65536 + floor(z / XL_MAX);
    for (const c of all) if (!manifest.chunks?.[`${c.tx},${c.tz}`]) for (const e of [0, 1]) if (padEnd(c, e)) {
      const q = [c, e, e ? c.p.at(-2) : c.p[0], e ? c.p.at(-1) : c.p[1], e ? c.y1 : c.y0], k = gk(q[2], q[3]);
      Q.push(q); const a = G.get(k); a ? a.push(Q.length - 1) : G.set(k, [Q.length - 1]);
    }
    for (let i = 0; i < Q.length; i++) {
      const [A, ea, ax, az, ay] = Q[i], cj = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of G.get(gk(ax + a * XL_MAX, az + b * XL_MAX)) || []) if (j > i) cj.push(j);
      for (const j of cj.sort((p, q) => p - q)) {
        const [B, eb, bx, bz, by] = Q[j], d = d2(ax, az, bx, bz);
        if (A === B || d <= 18.5 || d > XL_MAX || !lvlOk(ax, az, ay, bx, bz, by, 1)) continue;
        let pm = pairX.get(A), ok = pm?.get(B)?.[ea * 2 + eb];
        if (ok === undefined) { if (!pm) pairX.set(A, pm = new Map()); const r = pm.get(B) || [], v = xOk(ax, az, bx, bz, d); r[ea * 2 + eb] = v; pm.set(B, r); ok = v; }
        if (!ok) continue;
        const la = ea ? A.n1 : A.n0, lb = eb ? B.n1 : B.n0;
        if (la.length < 5) la.push([B, eb, true]);
        if (lb.length < 5) lb.push([A, ea, true]);
      }
    }
  }
  // [BLDG-B] side street mouths. Regional roads carry no crosswalk pads at unsignalled side streets and lane mouths, so the pavement
  // along a street broke into pieces at every side street (Seomyeon: 19 of the 24 citizens' chains had no link at either end, ends 6
  // to 12 m apart across a lane mouth); citizens paced their piece and never reached a junction or its crosswalk (gpu-a 1213-o: 0 of
  // ~20 entered a crosswalk in 7 min). Outside the Seoul manifest, two chain ends 4.8 to SX_MAX m apart at the same height are linked as
  // a crossing (cr: pedGo makes the walker wait where a pedestrian light covers it) when the line between them runs only over pavement,
  // crosswalk pad or carriageway, with some carriageway on it and no roof or water. Checked once per chain pair (pairS)
  const SX_MAX = 14, pairS = new WeakMap();
  // 1 when walkable with some carriageway; with any (dead-end hops) open ground counts too and the result is 1 + the carriageway
  // samples (0: not walkable)
  const sideOk = (ax, az, bx, bz, d, any) => {
    const n = Math.ceil(d / 1.5); let car = 0;
    for (let k = 1; k < n; k++) {
      const qx = ax + (bx - ax) * k / n, qz = az + (bz - az) * k / n;
      if (rfA(qx, qz) > -1e8 || coverAt(qx, qz) === 3) return 0;
      if (swA(qx, qz, 2) > -1e8) continue;
      const kd = coll.kindAt?.(qx, qz);
      if (kd === 1) car++; else if (!(any && kd === 0)) return 0;
    }
    return any ? car + 1 : car > 0 ? 1 : 0;
  };
  // [BLDG-B] dead ends. Many regional pavement pieces end against the side of another piece (a T, a corner), not at its end, so even
  // with the links above an end can have none (Seomyeon: 11 of 24 citizens' chains had no end within 18.5 m of another end). Such a
  // regional end gets a hop (c.hp0, c.hp1): the nearest vertex of another chain within SX_MAX m that a walkable line reaches (pavement,
  // pad, carriageway or open ground such as a corner apron or a junction box the collider leaves as ground; no roof or water),
  // [chain, vertex, crossing: carriageway on the line]. advanceWay takes it instead of turning back
  function deadHops(all) {
    const V = new Map(), gk = (x, z) => floor(x / SX_MAX) * 65536 + floor(z / SX_MAX);
    for (const c of all) for (let i = 0; i < c.p.length; i += 2) { const k = gk(c.p[i], c.p[i + 1]), a = V.get(k); a ? a.push(c, i >> 1) : V.set(k, [c, i >> 1]); }
    for (const c of all) {
      if (manifest.chunks?.[`${c.tx},${c.tz}`]) continue;
      for (const e of [0, 1]) {
        if ((e ? c.n1 : c.n0).length) continue;
        const x = e ? c.p.at(-2) : c.p[0], z = e ? c.p.at(-1) : c.p[1], y = e ? c.y1 : c.y0, cand = [];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const L = V.get(gk(x + a * SX_MAX, z + b * SX_MAX)) || [];
          for (let q = 0; q < L.length; q += 2) {
            const B = L[q], vi = L[q + 1], bx = B.p[vi * 2], bz = B.p[vi * 2 + 1], d = d2(x, z, bx, bz);
            if (B !== c && d <= SX_MAX && lvlOk(x, z, y, B.p[0], B.p[1], B.y0, 1)) cand.push([d, B, vi, bx, bz]);
          }
        }
        cand.sort((p, q) => p[0] - q[0]);
        let hp = null;
        for (const [d, B, vi, bx, bz] of cand.slice(0, 6)) { const v = d < .5 ? 1 : sideOk(x, z, bx, bz, d, 1); if (v) { hp = [B, vi, v > 1]; break; } }
        c[e ? 'hp1' : 'hp0'] = hp;
      }
    }
  }
  function sideCross(all) {
    const Q = [], G = new Map(), gk = (x, z) => floor(x / SX_MAX) * 65536 + floor(z / SX_MAX);
    for (const c of all) if (!manifest.chunks?.[`${c.tx},${c.tz}`]) for (const e of [0, 1]) {
      const q = [c, e, e ? c.p.at(-2) : c.p[0], e ? c.p.at(-1) : c.p[1], e ? c.y1 : c.y0], k = gk(q[2], q[3]);
      Q.push(q); const a = G.get(k); a ? a.push(Q.length - 1) : G.set(k, [Q.length - 1]);
    }
    for (let i = 0; i < Q.length; i++) {
      const [A, ea, ax, az, ay] = Q[i], la = ea ? A.n1 : A.n0;
      if (la.length >= 4) continue;
      const cj = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of G.get(gk(ax + a * SX_MAX, az + b * SX_MAX)) || []) if (j > i) cj.push(j);
      for (const j of cj.sort((p, q) => p - q)) {
        const [B, eb, bx, bz, by] = Q[j], d = d2(ax, az, bx, bz), lb = eb ? B.n1 : B.n0;
        if (A === B || d <= 4.8 || d > SX_MAX || la.length >= 4 || lb.length >= 4 || la.some(l => l[0] === B && l[1] === eb)) continue;
        let pm = pairS.get(A), ok = pm?.get(B)?.[ea * 2 + eb];
        if (ok === undefined) { if (!pm) pairS.set(A, pm = new Map()); const r = pm.get(B) || [], v = lvlOk(ax, az, ay, bx, bz, by, 1) && sideOk(ax, az, bx, bz, d); r[ea * 2 + eb] = v; pm.set(B, r); ok = v; }
        if (!ok) continue;
        la.push([B, eb, true]); lb.push([A, ea, true]);
      }
    }
  }
  function activeNets(tx0, tz0, incremental = false) {
    for (const [k, n] of chunkNets) if (!hRd(n.tx, n.tz) || abs(n.tx - tx0) > 2 || abs(n.tz - tz0) > 2) chunkNets.delete(k);
    // 저사양에서는 warmNets가 프레임별로 완성한 길망만 쓴다.
    const nets = []; n3((dx, dz) => {
      const tx = tx0 + dx, tz = tz0 + dz;
      const n = incremental ? chunkNets.get(`${tx},${tz}`) : getChunkNet(tx, tz);
      if (n && (!incremental || n.pk === hRd(tx, tz))) nets.push(n);
    });
    const ls = nets.map(n => `${n.tx},${n.tz}`).join('|');
    if (nets.some(n => n.ls !== ls)) {
      const all = nets.flatMap(n => n.chs); for (const c of all) { c.n0.length = c.n1.length = 0; c.hp0 = c.hp1 = null; }
      // 끝점 19m 칸 격자로 이을 후보만 본다(모든 쌍 비교는 사슬이 수천 개인 번화가에서 끊김). 순서(j 오름차순)는 그대로.
      const EG = new Map(), ek = (x, z) => floor(x / 19) * 65536 + floor(z / 19);
      all.forEach((c, i) => { for (const e of [0, 1]) { const k = ek(e ? c.p.at(-2) : c.p[0], e ? c.p.at(-1) : c.p[1]), a = EG.get(k); a ? a.push(i) : EG.set(k, [i]); } });
      for (let i = 0; i < all.length; i++) {
        const cj = new Set(), pi = all[i].p;
        for (const e of [0, 1]) { const x = e ? pi.at(-2) : pi[0], z = e ? pi.at(-1) : pi[1]; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of EG.get(ek(x + a * 19, z + b * 19)) || []) if (j > i) cj.add(j); }
        for (const j of [...cj].sort((p, q) => p - q)) {
        const A = all[i], B = all[j], pa = A.p, pb = B.p;
        // 두 사슬 끝을 이을 수 있는지(지붕,물,보도 표본 검사)는 사슬 짝마다 한 번만 재고 기억한다. 청크를 넘을 때마다 9개 청크 사슬을
        // 모두 다시 이으면서 같은 검사를 되풀이해 한 번에 10 ~ 40 ms 걸렸다. 사슬은 청크 길망을 새로 만들면 새 객체라 기억도 새로 잰다
        let pm = pairC.get(A), lk = pm?.get(B);
        if (!lk) {
          lk = [];
          for (const ea of [0, 1]) for (const eb of [0, 1]) {
            const ax = ea ? pa.at(-2) : pa[0], az = ea ? pa.at(-1) : pa[1], bx = eb ? pb.at(-2) : pb[0], bz = eb ? pb.at(-1) : pb[1];
            if (abs(ax - bx) > 18.5 || abs(az - bz) > 18.5 || !lvlOk(ax, az, ea ? A.y1 : A.y0, bx, bz, eb ? B.y1 : B.y0, regCh(A) && regCh(B))) continue;
            const d = d2(ax, az, bx, bz); if (d > 18.5) continue;
            let ok = 1, sw = 0;
            for (const t of [.25, .5, .75]) {
              const qx = ax + (bx - ax) * t, qz = az + (bz - az) * t;
              if (rfA(qx, qz) > -1e8 || coverAt(qx, qz) === 3) { ok = 0; break; }
              if (swA(qx, qz, 2) > -1e8) sw++;
            }
            if (ok && (d <= 4.8 || sw >= 2)) lk.push(ea, eb, d > 5.2);
          }
          if (!pm) pairC.set(A, pm = new Map());
          pm.set(B, lk);
        }
        for (let q = 0; q < lk.length; q += 3) {
          const ea = lk[q], eb = lk[q + 1], cr = lk[q + 2], la = ea ? A.n1 : A.n0, lb = eb ? B.n1 : B.n0;
          if (la.length < 4) la.push([B, eb, cr]);
          if (lb.length < 4) lb.push([A, ea, cr]);
        }
      } }
      longCross(all);
      sideCross(all);
      deadHops(all);
      for (const n of nets) n.ls = ls;
    }
    return nets;
  }

  function nearestChainAt(chains, wx, wz, maxR) {
    let best = null, bs = 0;
    for (const ch of chains) {
      if (d2(ch.x, ch.z, wx, wz) > maxR + ch.l * .6) continue;
      const P = ch.p; let bd = maxR + 1, bArc = 0;
      for (let i = 0; i + 2 < P.length; i += 2) {
        const [t, , , dSq] = segProj(wx, wz, P[i], P[i + 1], P[i + 2], P[i + 3]), d = sqrt(dSq);
        if (d < bd) { bd = d; bArc = ch.u[i >> 1] + (ch.u[(i >> 1) + 1] - ch.u[i >> 1]) * t; }
      }
      // [BLDG-B] a regional chain cut off on all sides (no link, no hop) counts a tenth, as in the spawn pick (refreshActive)
      const sc = bd <= maxR ? ch.v / (1 + bd / 32) * (isoCh(ch) ? .1 : 1) : 0;
      if (sc > bs) { bs = sc; best = [ch, bArc / (ch.l || 1)]; }
    }
    return best;
  }

  function sampleChain(ch, frac, hs0, placed, gap, fl) {
    const P = ch.p, C = ch.u, targetS = cl(frac, .05, .95) * ch.l;
    let si = 0; while (si + 2 < C.length && C[si + 1] < targetS) si++;
    const t = cl((targetS - C[si]) / max(1e-4, C[si + 1] - C[si]), 0, 1);
    const ax = P[si * 2], az = P[si * 2 + 1], dx = P[si * 2 + 2] - ax, dz = P[si * 2 + 3] - az, L = hy(dx, dz) || 1;
    // fl = [ux, uz, bias]: 통근 시간대 보행 방향 편향(업무지구 쪽 +, 주거지 쪽 -). 없으면 기존 해시 50:50
    const bx = ax + dx * t, bz = az + dz * t, d = fl ? (((hs0 >>> 4) % 1e3) / 1e3 < .5 + .5 * cl(fl[2] * (dx * fl[0] + dz * fl[1]) / L, -.9, .9) ? 1 : -1) : hs0 & 2 ? 1 : -1, ux = dx / L * d, uz = dz / L * d;
    const ln = ch.w >= .3 ? min(ch.w, .38) * (.5 + (hs0 % 5) * .1) : 0;
    let x = bx - uz * ln, z = bz + ux * ln;
    const okP = (x, z) => ch.c > 4 ? rfA(x, z) <= -1e8 : swOk(x, z);
    if (!okP(x, z)) { x = bx; z = bz; if (!okP(x, z)) return null; }
    return placed.every(q => d2(q[0], q[1], x, z) >= gap)
      ? { ch, pts: P, vi: d > 0 ? si + 1 : si, d, ln, x, z, sw: ui.sw[ch.c] || .23, yaw: atan2(ux, uz), zone: ch.zn, _tv: -1 } : null;
  }

  const roadSigAt = (tx0, tz0) => { let s = 0, bit = 1; n3((dx, dz) => { if (hRd(tx0 + dx, tz0 + dz)) s |= bit; bit <<= 1; }); return s; };

  // crowd key: weather, half hour, sim generation and weekday (Friday and Saturday nights lift the regional downtown crowd,
  // traffic-ext/nightlife.js). One function for refreshActive and update: [BLDG-B] update kept the key without the weekday, so the two
  // never matched and the crowd was rebuilt every frame (about half the world step, perf check 1212)
  // 바깥 배율: 기온(tempCrowd)과 눈(눈 오는 날 0.75, 추정: 비처럼 대피하지는 않지만 나들이가 준다). 0.05 단위로 키에 넣어
  // 실황 기온이나 눈이 바뀌면 군중을 다시 짠다
  // 설날, 추석: 고향 가느라 도시 거리가 빈다 (kr-holidays lunarPhase 2 당일, 1 앞뒤 연휴; 추정 서울 0.9, 0.65 / 지방 1, 0.85).
  let lpT = -1e9, lpV = 0;
  const lunarF = kr => { const t = Date.now(); if (t - lpT > 5e3) { lpT = t; lpV = lunarPhase(t); } return (kr ? [1, 1, .85] : [1, .9, .65])[lpV]; };
  // 미세먼지 나쁨 이상(박무, 실황 PM2.5 36 또는 PM10 81 이상)엔 바깥 활동을 줄이라는 권고대로 나들이가 조금 준다 (0.9, 추정)
  const WXF = { snow: .75, haze: .9 };
  const outF = (h, kr) => tempCrowd(weather?.liveData?.tempC, h) * (WXF[weather?.mode] ?? 1) * lunarF(kr);
  const crowdKey = (wKey, h) => `${wKey}:${~~(h * 2)}:${sim?.gen | 0}:${weekday()}:${Math.round(outF(h) * 20)}`;
  // [BLDG-B] crowd rebuild count, read by tests/perf-guard-regional.mjs (an every-frame rebuild shows as one per frame)
  let refreshN = 0;
  // 지방 말씨(npc/dialect.js): 경상,전라,충청 도시에서 가까운 어른 시민의 짧은 인사 말풍선과 대화창 인사 한 줄. 군중을 다시 짤 때 지역으로 정함
  let curDia = null, pvX = 0, pvZ = 0;
  // 동네 소문: 플레이어가 한 일(태워다 줌 h, 말벗 j, 사람을 침 x)이 그 동네(구, 지역)에 사흘 동안 소문으로 돈다. 모르는 시민도 가끔 아는 척한다
  const repKey = KEY + '.rep', rep = ldJ(repKey, {});
  const repAdd = k => { if (!curGu) return; rep[curGu] = { k, t: Date.now() }; svJ(repKey, rep); };
  // 시민별로 내가 한 일 하나를 기억한다 (h 태워다 줌, j 말벗, b 부딪힘, x 차로 침, w 사고 목격). 큰 일은 7일 동안 작은 일로 덮이지 않는다. 30일 지나면 잊는다
  const deedKey = KEY + '.deed', deeds = ldJ(deedKey, {});
  const deed = (u, k, l = '') => {
    const o = deeds[u], now = Date.now(); if (!u || (k === 'b' && o && o[0] !== 'b' && now - o[2] < 6e8)) return;
    deeds[u] = [k, l, now]; const ks = Object.keys(deeds); if (ks.length > 200) for (const x of ks.sort((a, b) => deeds[a][2] - deeds[b][2]).slice(0, ks.length - 200)) delete deeds[x]; svJ(deedKey, deeds);
  };
  addEventListener('koop:act', e => { if (e.detail?.fx === 'jeong') { repAdd('j'); deed(e.detail.u, 'j'); } });
  const seenKey = KEY + '.seen', seen = ldJ(seenKey, {});
  // 시민들이 기억하는 '나'는 지금 깃든 몸이다 (public/god/body.js). 몸이 바뀌면 호감, 대화, 함께한 기억, 낯익음을 그 몸의 것으로 다시 읽는다.
  //   새로 깃든 시민 몸이면 그 사람의 친구, 동료, 이웃이 처음부터 알아보고 반긴다 (body.js seedOf)
  addEventListener('koop:body', () => {
    for (const k of Object.keys(saved)) delete saved[k]; Object.assign(saved, ldJ(memKey, {}));
    for (const k of Object.keys(seen)) delete seen[k]; Object.assign(seen, ldJ(seenKey, {}));
    for (const k of Object.keys(deeds)) delete deeds[k]; Object.assign(deeds, ldJ(deedKey, {})); for (const k of Object.keys(rep)) delete rep[k]; Object.assign(rep, ldJ(repKey, {})); /* 내가 한 일과 동네 소문도 몸마다 */
    pAff.clear(); chatMap.clear(); memMap.clear();
    for (const [u, v] of Object.entries(saved)) { pAff.set(u, v.a || 0); chatMap.set(u, (v.c || []).map(m => ({ ...m, o: 1 }))); }
    for (const [u, v] of Object.entries(seen)) if (v[0] >= 3 && !(pAff.get(u) > .1)) pAff.set(u, .12);
    wanted.clear(); // 수배는 일을 저지른 몸의 것이다. 다른 몸으로 옮기면 경찰이 쫓을 사람이 아니다 (떠난 몸의 수배 기록은 아직 남기지 않는다)
  });
  const svSeen = () => { const ks = Object.keys(seen); if (ks.length > 300) for (const u of ks.sort((a, b) => seen[a][1] - seen[b][1]).slice(0, ks.length - 300)) delete seen[u]; svJ(seenKey, seen); };
  for (const [u, v] of Object.entries(seen)) if (v[0] >= 3 && !(pAff.get(u) > .1)) pAff.set(u, .12);
  // 아는 시민의 길 인사: 지난 대화 한 마디를 꺼내거나, 시간대와 날씨 인사, 아니면 호감 단계별 인사 (아이와 어르신은 따로)
  const greetFor = (a, af, cm, h, rain) => {
    const G = ui.rc; if (!G) return '';
    const s = a.hs0 + (simT | 0), last = cm && [...cm].reverse().find(m => m.r)?.t, pk = L => L[s % L.length];
    if (last && s % 3 === 0) return fmtTpl(pk(G.cb), [last.length > 16 ? last.slice(0, 15) + '...' : last]);
    // 저녁 회고 (Generative Agents의 반성 단계를 가볍게): 18~23시에는 아는 시민이 오늘 하루를 돌아보는 한마디를 한다. 기분과 스트레스 원인은 마음 모형(psyche.js)에서
    if (h >= 18 && h < 23 && s % 2 === 0 && a.md != null && G.rf) return pk(a.sr && G.rf[a.sr] || G.rf[a.md >= 2 ? 'g' : 'n']);
    // 지방 도시(경상,전라,충청)의 어른은 두 번에 한 번 그 지방 말씨로 인사 (혼잣말 말풍선과 같은 줄)
    if (curDia && !rain && !isKid(a.npc) && s % 2 === 0) return curDia.lines[(a.hs0 >>> 3) % curDia.lines.length][0];
    const tm = rain ? G.r : h >= 21 || h < 5 ? G.n : h < 10.5 ? G.m : h < 14 ? G.l : h >= 17 ? G.e : null;
    if (tm && s % 2) return pk(tm);
    return pk(isKid(a.npc) ? G.k : +a.npc.age >= 65 ? G.o : G.t[af > .7 ? 2 : af > .4 ? 1 : 0]);
  };
  function refreshActive(px, pz, tod, wMode) {
    if (!ready || disposed) return;
    refreshN++;
    const low = lastLow = !!isLowSpec?.(), coreCap = low ? 5 : CORE_VIS;
    const h = effH(), wKey = effW(wMode), key = crowdKey(wKey, h), tx0 = floor(px / CS), tz0 = floor(pz / CS), dpOf = a => d2(a.x, a.z, px, pz);
    if (d2(px, pz, lastPX, lastPZ) > 220 || key !== lastKey) { warmed = false; if (key !== lastKey) { liveAct.clear(); liveCr.clear(); } }
    const [cLat, cLon] = toLL(px, pz, 6), dGu = detectDistrict?.(cLat, cLon)?.name, krR = !dGu && streamer.korea?.detectRegion?.(cLat, cLon);
    curDia = krR ? dialectFor(krR.sido) : null;
    regCur = krR ? regCit.poolAt(krR, citizens, streamer.korea?.regions, streamer.korea?.places) : null;
    // [BLDG-B] regional citizens by hour and five-day market crowds (npc/regional-crowd.js): rc.f scales the walking crowd, rc.cap the
    // people in view; the sidewalk zone weights and the chunk capacity are read at the curve's peak hour (12.5, as Seoul at lunch) and
    // rc.f (<= 1, 1 at the peak) scales them down at other hours, so the hour shape comes from rc alone
    const rc = krR ? regCrowd()?.at(px, pz, h, new Date(Date.now() + 9 * 36e5).getUTCDate(), weekday(), breakNow(true)) : null, fh = rc ? 12.5 : h;
    // regional crowd size from the building capacity of the chunk (public/korea/cp_*.bin), read at the same peak hour
    if (rc) n3((dx, dz) => regCap?.need(tx0 + dx, tz0 + dz));
    curGu = krR ? krR.sigungu : poolFor(px, pz, dGu)[0];
    modeLbl = T.sp.mk[wKey === 'rain' ? 'rain' : T.sp.win.find(([a, b]) => h >= a && h <= b)?.[2]] || T.sp.mk.default;
    const nets = activeNets(tx0, tz0, low), allChains = nets.flatMap(n => n.chs), cold = !warmed, minD = cold ? 7 : 38;
    // 청크 야외 추정 인원(건물 수용력 × 시간대 곡선) → 군중 배율. 데이터 없으면 1(기존과 동일)
    const tF = outF(h, !!krR), wkEnd = isWeekend(), mixAt = net => (dens ? crowdMix(dens.outdoorAt(net.tx, net.tz, rc ? fh : h, wkEnd)) : 1) * (pl?.mul(mid(net.tx), mid(net.tz), h, wkEnd) || 1) * (rc ? rc.f : 1) * tF;
    // 군중 아키타입: 기존 구,시각,구역 가중치 × (0.5 + 2.5 × 생활 모형 묶음 비율). 기존 가중 0(예: 밤 아동)은 그대로 0
    const crowdArch = (it, zone) => {
      const m = dens && it.n && dens.groupMixAt(it.n.tx, it.n.tz, h, wkEnd);
      if (!m) return pickCrowdArchetype(it.g, h, wKey, it.i, arKeys, zone);
      const bw = getDistrictCrowdWeights(it.g, h, wKey, zone), ws = arKeys.map(k => (bw[k] || 0) * (.5 + 2.5 * m[+'001123344'[T.ar.indexOf(k)]]));
      let t = 0; for (const w of ws) t += w;
      if (!(t > 0)) return pickCrowdArchetype(it.g, h, wKey, it.i, arKeys, zone);
      let r = (hashString(it.i) % 1e4) / 1e4 * t;
      for (let i = 0; i < ws.length; i++) if ((r -= ws[i]) < 0) return arKeys[i];
      return arKeys[arKeys.length - 1];
    };
    // 저사양에서는 도로가 준비된 뒤에도 보행 길망을 여러 프레임에 나눠 만든다.
    // 첫 길망을 기다리는 동안 최초 배치의 7 m 반경을 소진하지 않는다.
    if (hRd(tx0, tz0) && (!low || allChains.length)) warmed = true;
    lastSig = roadSigAt(tx0, tz0); lastPX = px; lastPZ = pz; lastKey = key;

    if (!allChains.length) {
      active = ride?.ag?.ab ? [ride.ag] : []; crowd = []; liveAct.clear(); liveCr.clear();
      if (ride?.ag?.ab) liveAct.set(ride.n.uuid, ride.ag);
      return;
    }

    const next = [], placed = [], byId = new Map(), candMap = new Map(), hasA = a => slots.has(a);
    // 운동은 도로 상태를 보고 가속하므로 다른 활동처럼 보행 배수를 미리 곱하지 않는다.
    const walkFactor = act => act === 'exercise_run' ? 1 : T.ib[act]?.[0] || 1;
    const mkA = (arch, hs0, sp, ex, sm = 1) => {
      const slot = slots.get(arch), hs = realHs(ex?.npc, ex?.npc?.uuid ? hashString(ex.npc.uuid) : hs0, slot?.h || 1.68), [lat, lon] = toLL(sp.x, sp.z, 5);
      placed.push([sp.x, sp.z]);
      return Object.assign({ arch, hs0, gu: ex?.gu || curGu, spd: (realSpd(ex?.npc) || getArchetypeCadence(arch).speed) * sm * (.93 + (hs0 % 15) * .01), hM: (slot?.h || 1.68) * hs, p: (hs0 % 1e3) / 1e3, hs, ...lookFor(ex?.npc, arch, hs0, (slot?.h || 1.68) * hs), lat, lon }, sp, ex);
    };
    if (ride?.ag) { next.push(ride.ag); byId.set(ride.n.uuid, ride.ag); liveAct.set(ride.n.uuid, ride.ag); placed.push([ride.ag.x, ride.ag.z]); }

    for (const npc of regCur ? regCur.pool : citizens) {
      const tk = trk?.n === npc; if (tk && trk.in || atHome(npc, h)) continue;
      const sw = swFor(npc, h, wKey, NK[27], npc.districtShort), tg = tk && trk.ex || sw.target, ax = toX(tg.lon), az = toZ(tg.lat);
      if (d2(ax, az, px, pz) > 235) continue;
      const hit = nearestChainAt(allChains, ax, az, 125); if (!hit) continue;
      candMap.set(npc.uuid, { npc, ...sw, zone: hit[0].zn, placeLabel: sw.target.label, _c: hit[0], _f: cl(hit[1] + ((hashString(npc.uuid) % 41) - 20) / max(35, hit[0].l), .06, .94), _p: tk || npc.fam ? 3 : 2 }); /* 깃든 몸의 가족(family.js)은 찾아가면 만날 수 있게 앞에 */
    }
    for (const net of [...nets].sort((a, b) => d2(mid(a.tx), mid(a.tz), px, pz) - d2(mid(b.tx), mid(b.tz), px, pz))) {
      if (!net.chs.length) continue;
      const [ws, uFlow] = netFlow(net.chs, fh, wKey), nLoc = min(14, floor(uFlow * .55 * mixAt(net)));
      if (nLoc <= 0) continue;
      // [BLDG-B] in the regional cities a chain with no link and no hop at either end (a pavement piece cut off on all sides) gets a tenth of
      // its weight in the spawn pick, so the citizens start on the connected pavement and reach the junctions (gpu-a 1213-o: at Seomyeon
      // 19 of 24 started on such pieces and paced them). The crowd size (uFlow) is unchanged
      const [wsP, uP] = regCh(net) ? isoW(net.chs, ws) : [ws, uFlow];
      const cx = mid(net.tx), cz = mid(net.tz), [cGu, gPool] = poolFor(cx, cz, detectDistrict?.(...toLL(cx, cz, 4))?.name, 9);
      const ranked = gPool.map(n => { const sw = swFor(n, h, wKey, NK[27], cGu); return [n, sw, sw.weight + (hashString(`cn:${net.tx},${net.tz}:${n.uuid}`) % 1e3) * .0016]; }).sort((a, b) => b[2] - a[2]);
      for (let i = 0; i < ranked.length && i < nLoc; i++) {
        const [npc, sw] = ranked[i]; if (candMap.has(npc.uuid) || (trk?.in && trk.n === npc) || atHome(npc, h)) continue;
        const hs = hashString(`cs:${net.tx},${net.tz}:${npc.uuid}`), pick = pickW(net.chs, wsP, ((hs % 1e3) / 1e3) * uP);
        candMap.set(npc.uuid, { npc, ...sw, zone: pick.zn, placeLabel: sw.target.label, _c: pick, _f: .08 + ((hs >>> 8) % 84) * .01, _p: 1 });
      }
    }

    for (const u of hide) candMap.delete(u); /* 집 안에 있거나 집 앞 길(famout.js)에 그려지는 가족 시민 */
    candMap.delete(ux?.life?.n?.uuid); // 깃든 시민은 내가 그 사람이므로 거리에 또 한 명 나오지 않는다
    let roster = [...candMap.values()].sort((a, b) => b._p - a._p || b.weight - a.weight);
    if (roster.length >= 4) {
      const byU = new Map(roster.map(r => [r.npc.uuid, r]));
      roster = expandMultiGenRoster(roster, { todHour: h, weather: wKey, limit: min(22, roster.length + 3) }).map(r => {
        const g = !r._c && r.npc.guardianUuid && byU.get(r.npc.guardianUuid);
        return g ? { ...r, _c: g._c, _f: g._f, zone: g.zone, _p: g._p } : r;
      }).filter(r => r.npc.uuid !== ux?.life?.n?.uuid && !hide.has(r.npc.uuid));
    }
    for (const r of roster) {
      if (next.length >= coreCap || byId.has(r.npc.uuid)) continue;
      const prev = liveAct.get(r.npc.uuid);
      if (prev && dpOf(prev) <= 215) {
        prev.spawnTag = r.spawnTag; prev.weight = r.weight; prev.target = r.target; [prev.lat, prev.lon] = toLL(prev.x, prev.z, 5);
        placed.push([prev.x, prev.z]); byId.set(r.npc.uuid, prev); next.push(prev);
      }
    }
    for (const r of roster.filter(x => !byId.has(x.npc.uuid) && x._c).sort((a, b) => (isKid(a.npc) - isKid(b.npc)) || (dpOf(a._c) - dpOf(b._c)))) {
      if (next.length >= coreCap) break;
      const { npc } = r, hs0 = hashString(npc.uuid), g = npc.guardianUuid && byId.get(npc.guardianUuid);
      let sp = null;
      if (isKid(npc) && (g || !npc.fam)) { /* 아이는 보호자 옆에서만. 깃든 몸의 아이(family.js)는 등하교, 학원 길을 혼자 다닌다 */
        if (!g) continue;
        const ks = hs0 & 1 ? 1 : -1, [fx, fz] = kidXY(g, ks); if (!swOk(fx, fz, 2)) continue;
        sp = { ch: g.ch, pts: g.pts, vi: g.vi, d: g.d, ln: g.ln, x: fx, z: fz, sw: g.sw, yaw: g.yaw, zone: g.zone, ks, _tv: -1 };
      } else {
        sp = sampleChain(r._c, r._f, hs0, placed, 1.9);
        const dp = sp && dpOf(sp); if (!sp || dp < (npc === trk?.n ? 0 : minD) || dp > 195) continue;
      }
      const act = r.activity || T.sp.ra[r.regime] || NID[2], ag = mkA(pickCitizenArchetype(npc), hs0, sp, { gu: npc.districtShort || curGu, activity: act, npc, spawnTag: r.spawnTag, weight: r.weight, target: r.target, regime: r.regime, clusterId: r.clusterId, placeLabel: r.placeLabel }, (T.sp.rs[r.regime] || 1.12) / 1.12 * walkFactor(act));
      liveAct.set(npc.uuid, ag); byId.set(npc.uuid, ag); next.push(ag); if (npc === trk?.n) { trk.ex = 0; aim(ag); }
    }
    // 관계(routines.json rel): 같은 활동 시간인 친구, 동료, 이웃 한 명이 옆에서 함께 걷는다. 표: templates.json cw
    for (const ld of [...next]) {
      const ok = !ld.cmp && !isKid(ld.npc) && T.cw[ld.activity], [u] = ok && ld.npc.rel?.find(([u, k]) => ok.includes(k) && !byId.has(u) && planAt(findNpc(u), h)?.[2] === ld.activity) || [];
      if (!u || next.length >= coreCap) continue;
      const R = findNpc(u), pv = liveAct.get(u), ks = hashString(u) & 1 ? 1.7 : -1.7, [x, z] = kidXY(ld, ks);
      const ag = pv?.cmp === ld.npc.uuid && dpOf(pv) <= 215 ? pv : swOk(x, z, 2) && mkA(pickCitizenArchetype(R), hashString(u), { ch: ld.ch, pts: ld.pts, vi: ld.vi, d: ld.d, ln: ld.ln, x, z, sw: ld.sw, yaw: ld.yaw, zone: ld.zone, ks, _tv: -1 }, { gu: R.districtShort || curGu, activity: ld.activity, npc: R, spawnTag: ld.spawnTag, weight: ld.weight, target: ld.target, regime: ld.regime, placeLabel: ld.placeLabel, cmp: ld.npc.uuid });
      if (ag) { liveAct.set(u, ag); byId.set(u, ag); next.push(ag); }
    }
    // 보호자와 동행의 선두도 같이 걷는다. 명단이 바뀔 때만 짝을 확인한다.
    for (const a of next) a._escort = false;
    for (const a of next) {
      const leader = byId.get(a.cmp || (isKid(a.npc) && a.npc.guardianUuid));
      if (leader) leader._escort = true;
    }
    for (const u of [...liveAct.keys()]) if (!byId.has(u)) liveAct.delete(u);

    if (!ride && !next.some(a => a.hl && dpOf(a) <= 54)) {
      for (const a of next) a.hl = 0;
      const cur = next.find(a => !isKid(a.npc) && a.ch?.c <= 3 && a.ch?.v >= .35 && dpOf(a) >= 10 && dpOf(a) <= 50);
      if (cur) { cur.hl = 1; cur.rd = destFor(cur.npc, cur.x, cur.z); cur.hs2 = fmtTpl(ui.rd.ask[cur.hs0 & 1], [cur.rd.l]); }
    }

    const cr = [], arKeys = [...slots.keys()], cands = [];
    // 군중은 생활 시뮬레이션 속 사람(public/npc/npc-sim.js): 집, 직장, 하루 일과를 가진 시민이 지금 밖에 나와 있는 만큼 선다
    sim?.prep(nets.map(n => [n.tx, n.tz]), h, wkEnd);
    lastDem = []; lastRej = [0, 0, 0];
    for (const net of nets) {
      if (!net.chs.length || !arKeys.length) continue;
      // regional: twice the per-chunk ceiling, standing in for the Seoul-only place extras (stalls, bench groups, station crowds from
      // npc-places data) that fill Seoul streets; the people-in-view cap rc.cap still bounds the total. [BLDG-B] x the crowd scale above 1
      // (up to 2): at 64 every busy hour hit the ceiling (Seomyeon wanted 551 at Wednesday 08, 576 = 9 x 64 at Saturday 14), so the
      // busiest hours and places (downtown weekend afternoons, markets, terminals) came out no busier than a weekday morning
      const [ws, tot] = netFlow(net.chs, fh, wKey), nCr = min((rc ? 64 : 32) * min(2, pl?.mul(mid(net.tx), mid(net.tz), h, wkEnd) || 1) * (rc ? min(2, max(1, rc.f)) : 1), floor(tot * .72 * mixAt(net)));
      lastDem.push(nCr);
      if (nCr <= 0) continue;
      const [cGu, gPool] = poolFor(mid(net.tx), mid(net.tz), curGu), [wsP, totP] = regCh(net) ? isoW(net.chs, ws) : [ws, tot];
      for (let s = 0; s < nCr; s++) {
        const id = `cr:${net.tx},${net.tz}:${s}`, prev = liveCr.get(id);
        // [BLDG-B] a regional crowd citizen kept on a chain cut off on all sides (placed while the chunks around were still loading) is
        // placed again once out of view (o: kept as it was when the new place is refused; no camera: never)
        let o = null;
        if (prev) { const dP = dpOf(prev); if (dP > 210) { liveCr.delete(id); continue; } if (!(isoCh(prev.ch) && camera && ridersUnseen(prev.x, prev.z))) { cands.push({ l: prev, d: dP }); continue; } o = prev; }
        // the pick as before; one on a chain cut off on all sides is moved by the weights above (c0: the old pick, used when the new
        // place is refused, so the crowd size stays)
        const hs0 = hashString(id), r0 = (hs0 % 1e3) / 1e3, p0 = pickW(net.chs, ws, r0 * tot);
        let pick = p0;
        // up to 6 weighted picks (golden ratio steps): the first connected chain within 185 m
        if (isoCh(p0)) for (let k = 0; k < 6; k++) { const q = pickW(net.chs, wsP, ((r0 + k * .618) % 1) * totP); if (!isoCh(q) && dpOf(q) <= 185) { pick = q; break; } }
        const dM = dpOf(pick);
        if (dM <= 245 || o) cands.push({ i: id, h: hs0, c: pick, c0: pick !== p0 && !o ? p0 : null, f: .06 + ((hs0 >>> 8) % 88) * .01, r: gPool[(hs0 + s) % gPool.length], g: cGu, d: o ? dpOf(o) : dM, n: net, s, p: gPool, o });
      }
    }
    cands.sort((a, b) => (!!b.l - !!a.l) || (a.d - b.d)); lastCands = cands.length;
    const keptCr = new Set();
    const crMax0 = CROWD_MAX + (pl?.mul(px, pz, h, wkEnd) > 1.5 ? 18 : 0);
    let crMax = rc ? rc.cap(crMax0) : crMax0;
    // low spec: at most 7 walkers (the people-in-view cap above still applies first)
    if (low) crMax = min(7, crMax);
    lastRc = rc && { h, f: rc.f, cap: crMax, market: rc.market, night: rc.night, nightW: rc.nightW, down: rc.down, uni: rc.uni, terminal: rc.terminal, mul: rc.mul, we: rc.we };
    for (let i = 0; i < cands.length && cr.length < crMax; i++) {
      const it = cands[i];
      if (it.l) { placed.push([it.l.x, it.l.z]); cr.push(it.l); keptCr.add(it.l._cid); continue; }
      let sp = sampleChain(it.c, it.f, it.h, placed, 2.2, dens && it.n && dens.flowAt(it.n.tx, it.n.tz, h, wkEnd)), dp = sp && dpOf(sp);
      if (it.c0 && (!sp || dp < minD || dp > 185)) { it.c = it.c0; sp = sampleChain(it.c, it.f, it.h, placed, 2.2, dens && it.n && dens.flowAt(it.n.tx, it.n.tz, h, wkEnd)); dp = sp && dpOf(sp); }
      if (!sp || dp < minD || dp > 185 || (it.o && isoCh(it.c))) { if (it.o) { placed.push([it.o.x, it.o.z]); cr.push(it.o); keptCr.add(it.i); } else lastRej[!sp ? 0 : dp < minD ? 1 : 2]++; continue; }
      const Q = sim?.who(it.n.tx, it.n.tz, it.s, h, wkEnd, it.p);
      // 외형과 프로필을 맞춘다: 장소 규칙(학교 앞 아이, 공원 어르신)이 외형을 정하면 그에 맞는 시민을, 아니면 시민 프로필대로 외형을
      const [fa, fn] = fitLook(pl?.ar(sp.x, sp.z, h, wkEnd, it.h, sp.zone) || (slots.has(Q?.ar) ? Q.ar : crowdArch(it, sp.zone)), Q?.npc || it.r, it.p, it.h, hasA);
      const act = wKey !== NK[26] && (pl?.act(sp.x, sp.z, h, it.h) || Q?.act || planAt(fn, h)?.[2]), ag = mkA(fa, it.h, sp, { _cid: it.i, gu: it.g, npc: fn, spawnTag: Q ? ui.ak[act] || it.g : it.g, isCrowd: true, activity: act }, walkFactor(act));
      liveCr.set(it.i, ag); keptCr.add(it.i); cr.push(ag);
    }
    // 장소별 서 있는 사람 (public/npc/npc-places.js): 노점 상인, 벤치 앞 어르신 모임
    for (const e of pl?.ex(px, pz, h, wKey === NK[26], wkEnd) || []) {
      // 도시 뉴스 사건(nw:) 사람은 자리를 더 준다: 축제 관객, 마라톤 주자, 사고 구경꾼
      if (low && cr.length >= 7) break;
      if (cr.length >= CROWD_MAX + (e.i[0] === 'n' && e.i[1] === 'w' ? 44 : 12)) break; if (!slots.has(e.a)) continue;
      const eh = hashString(e.i), [ea, en] = liveCr.has(e.i) ? [] : fitLook(e.a, (regCur?.pool || citizens)[eh % (regCur?.pool || citizens).length], regCur?.pool || citizens, eh >>> 3, hasA);
      const ag = liveCr.get(e.i) || mkA(ea, eh, { pts: e.pts || [e.x, e.z], vi: 0, d: 1, x: e.x, z: e.z, yaw: e.y, _tv: -1 }, { _cid: e.i, npc: en, isCrowd: true, activity: e.ac, wt: e.pts ? 0 : 1e9, ph: e.ph, wv: e.wv });
      liveCr.set(e.i, ag); keptCr.add(e.i); cr.push(ag);
    }
    for (const id of [...liveCr.keys()]) if (!keptCr.has(id)) liveCr.delete(id);
    active = next; crowd = cr;
  }

  function cacheWayTarget(a) {
    const P = a.pts, nV = P.length >> 1, vi = cl(a.vi, 0, nV - 1);
    if (a._tv === vi) return;
    const i = vi * 2, vx = P[i], vz = P[i + 1]; let tx = vx, tz = vz;
    if (a.ln && nV > 1) {
      let j = cl(vi - (a.d || 1), 0, nV - 1) * 2; if (j === i) j = cl(vi + (a.d || 1), 0, nV - 1) * 2;
      const dx = (j < i ? vx - P[j] : P[j] - vx) * (a.d || 1), dz = (j < i ? vz - P[j + 1] : P[j + 1] - vz) * (a.d || 1), L = hy(dx, dz);
      if (L > .1) { const sx = vx - dz / L * a.ln, sz = vz + dx / L * a.ln; if (swOk(sx, sz, 2)) { tx = sx; tz = sz; } }
    }
    a._tv = vi; a._tx = tx; a._tz = tz;
  }

  // 이름 있는 시민의 길찾기 (public/nav/nav.js, 플레이어 자동 걷기와 같은 1m 칸 지도와 A*): 일과 목적지가 60~700m면
  //   갈림길마다 가까워지는 쪽을 고르는 대신(막다른 길, 큰길 건너편에서 맴돌았다) 실제로 걸을 길을 찾아 그 길을 따라 걷는다.
  //   한 번에 한 명씩, 프레임당 1.5ms. 같은 일과 동안 한 번만. 찻길을 건너는 구간 앞에서는 보도 길망 사람들처럼 보행 신호를 기다린다(a.xg).
  //   길 끝(목적지)에 닿으면 가장 가까운 보도 길망 사슬로 돌아간다.
  const NAVCH = { n0: [], n1: [], c: 9, v: 0, p: null }, navQ = []; let NAVM = null, navBusy = false;
  const navAim = (a, x, z) => { if (a._np || a._nq || navQ.length > 6) return false; a._nq = [x, z, a._g]; navQ.push(a); void pumpNav(); return true; };
  async function pumpNav() {
    if (navBusy) return; navBusy = true;
    try {
      while (navQ.length) {
        const a = navQ.shift(), q = a._nq; a._nq = null;
        if (!q || q[2] !== a._g || !active.includes(a) || a.ab || a.kdT > 0) continue;
        NAVM ||= import(new URL('../nav/nav.js', import.meta.url).href);
        const m = await NAVM, G = globalThis.__game; if (!G) break;
        const r = await m.plan(G, a.x, a.z, q[0], q[1], { budget: 1.5, goalR: 25 }).catch(() => null);
        if (!r || r.pts.length < 2 || !active.includes(a) || a.ab || a.kdT > 0 || q[2] !== a._g) continue;
        const { path, gates } = pedestrianRoute(r.pts, r.grid, m.cellOf);
        if (path.length < 4) continue;
        a._np = { gates, ch: a.ch }; a.pCh = a.ch; a.ch = NAVCH; a.pts = path; a.vi = 1; a.d = 1; a._tv = -1; a.ln = 0; a.xg = gates[1] || 0;
      }
    } finally { navBusy = false; }
  }
  // 찾은 길 끝: 가장 가까운 보도 길망 사슬 꼭짓점으로 (없으면 왔던 사슬로)
  function navDone(a) {
    const np = a._np; a._np = null; a.xg = 0;
    let best = null, bd = 30, bi = 0;
    for (const net of [chunkNets.get(`${floor(a.x / CS)},${floor(a.z / CS)}`)]) for (const ch of net?.chs || []) { const P = ch.p; for (let i = 0; i < P.length; i += 2) { const d = d2(P[i], P[i + 1], a.x, a.z); if (d < bd) { bd = d; best = ch; bi = i >> 1; } } }
    const ch = best || np?.ch; if (!ch?.p) return;
    a.ch = ch; a.pts = ch.p; a.zone = ch.zn ?? a.zone; a.vi = best ? bi : 0; a.d = a.vi > 0 && (a.hs0 & 1) ? -1 : 1; a._tv = -1;
  }

  const availableWays = [], preferredWays = [];
  let pedGo = null;
  function advanceWay(a, cr) {
    a._crossWalk = false;
    const nV = a.pts.length >> 1, ni = a.vi + a.d;
    if (a._np) { if (ni >= 0 && ni < nV) { a.vi = ni; a._tv = -1; a.xg = a._np.gates[ni] || 0; return; } return navDone(a); }
    if (ni >= 0 && ni < nV) { a.vi = ni; a._tv = -1; return; }
    availableWays.length = preferredWays.length = 0;
    for (const l of (ni >= nV ? a.ch?.n1 : a.ch?.n0) || []) if (hRd(l[0].tx, l[0].tz)) {
      availableWays.push(l);
      if (l[0] !== a.pCh) preferredWays.push(l);
    }
    const use = preferredWays.length ? preferredWays : availableWays, hop = ni >= nV ? a.ch?.hp1 : a.ch?.hp0;
    let pick = use.length ? use[(a.hs0 + (a._st = (a._st || 0) + 1)) % use.length] : null, b = 1e18;
    // 추적 NPC만 갈림길에서 목적지 앵커에 가장 가까워지는 길을 고른다
    if (a._g) for (const l of use) { const p = l[0].p, j = l[1] ? 0 : p.length - 2, q = d2(p[j], p[j + 1], ...a._g); if (q < b) { b = q; pick = l; } }
    availableWays.length = preferredWays.length = 0;
    if (pick) {
      a.pCh = a.ch; a.ch = pick[0]; a.pts = pick[0].p; a.zone = pick[0].zn;
      a.d = pick[1] ? -1 : 1; a.vi = pick[1] ? (a.pts.length >> 1) - 1 : 0; a._tv = -1;
      if (pick[2]) { if (!cr) a.wt = .55 + (a.hs0 % 6) * .12; a.xg = 1; }
    } else if (hop && hRd(hop[0].tx, hop[0].tz)) {
      // [BLDG-B] a dead end with a hop (deadHops): on to the vertex of the other chain, then either way along it
      const [B, vi, x] = hop, nB = B.p.length >> 1;
      a.pCh = a.ch; a.ch = B; a.pts = B.p; a.zone = B.zn; a.vi = vi; a._tv = -1;
      a.d = vi <= 0 ? 1 : vi >= nB - 1 ? -1 : (a.hs0 + (a._st = (a._st || 0) + 1)) & 1 ? 1 : -1;
      if (x) { if (!cr) a.wt = .55 + (a.hs0 % 6) * .12; a.xg = 1; }
    } else { a.d = -a.d; a.vi = cl(a.vi + a.d, 0, nV - 1); a._tv = -1; if (!cr) a.wt = 1.4 + (a.hs0 % 12) * .12; }
  }

  // 일상 동작 (Utility AI): 꼭짓점마다 활동별 확률로 멈춰 가게를 들여다보거나 폰을 보고, 고개를 돌린다. 표: templates.json ib
  const idle = a => {
    const b = !a.xg && !a.wt && T.ib[a.activity], r = Math.random();
    if (b && r < b[1] * (a.zone === NT[4] ? .36 : .6)) {
      a.wt = b[2] + Math.random() * (b[3] - b[2]);
      a.ph = a.wt >= 5.3 && r < b[1] * .25;
      a.restYaw = a.yaw + (a.hs0 & 1 ? 1 : -1) * (.65 + r * 2);
      // 벤치에 앉기 (public/npc/npc-places.js seat): 쉬는 활동이면 근처 빈 벤치로 걸어가 앉는다
      if (a.st = pl?.seat(a) || pl?.door?.(a, effH())) { a.wt += 6 + r * 30; a.ph = 0; }
    }
  };
  // 플레이어 차와 보행자 (2026-12-10): 다가오는 차를 보면 옆으로 피하고, 피하지 못하면 치여 넘어졌다가 일어나 달아난다.
  const PC = { on: false, x: 0, y: 0, z: 0, fx: 0, fz: 0, hl: 2.3, hw: .95, v: 0 };
  let hitCd = 0, crash = null;
  function carFrame() {
    const c = st?.car, sp = st?.mode === 'drive' && c?.pos ? FleetSpecs[c.id] : null;
    PC.on = !!sp && (sp.kind === 'car' || sp.kind === 'bus' || sp.kind === 'moto') && abs(c.speed) > 1.2;
    if (!PC.on) return;
    PC.x = c.pos.x; PC.y = c.pos.y; PC.z = c.pos.z; PC.fx = -sin(c.yaw); PC.fz = -cos(c.yaw);
    PC.hl = sp.length * .5; PC.hw = sp.width * .5; PC.v = c.speed;
  }
  const groundAt = (a, gy) => { const sy = swA(a.x, a.z, 2); return sy > -1e8 ? sy : (coll.surfaceAt?.(a.x, a.z, gy ?? 1e9, .9) ?? (heightAt(a.x, a.z) + (a.sw || .23))); };
  // 0: 평소, 1: 쓰러짐/날아감(이동 생략), 2: 피하는 중
  function carReact(a, dt) {
    if (a.kdT > 0) {
      a.kdT -= dt;
      if (a.kdA) {
        a.kdVy -= 19 * dt; a.x += a.kdVx * dt; a.z += a.kdVz * dt; a.y += a.kdVy * dt; a.kdR += a.kdS * dt;
        const g = groundAt(a, a.y + 1);
        if (a.y <= g && a.kdVy < 0) { a.y = g; a.kdA = false; a.kdR = -1.5; }
      } else { a.kdVx *= .9; a.kdVz *= .9; a.x += a.kdVx * dt; a.z += a.kdVz * dt; a.y = groundAt(a, a.y); a.kdR += (a.kdT < 1 ? -a.kdR : 0) * min(1, dt * 4); }
      if (a.kdT <= 0) a.kdT = a.kdR = 0;
      return 1;
    }
    if (a.dgT > 0) { a.dgT -= dt; a.x += a.dgX * dt; a.z += a.dgZ * dt; a.y = groundAt(a, a.y); return 2; }
    if (!PC.on) return 0;
    const dx = a.x - PC.x, dz = a.z - PC.z;
    if (abs(dx) > 30 || abs(dz) > 30 || abs((a.y ?? PC.y) - PC.y) > 2.4) return 0;
    const sg = PC.v >= 0 ? 1 : -1, al = (dx * PC.fx + dz * PC.fz) * sg, sd = dx * PC.fz - dz * PC.fx, v = abs(PC.v);
    if (al > -PC.hl - .3 && al < PC.hl + .35 && abs(sd) < PC.hw + .3 && v > 2.2) {
      // 치임: 차 속도 방향으로 튕겨 나간 뒤 쓰러진다.
      const push = v * .55, side = sd >= 0 ? 1 : -1;
      a.kdT = 4.5 + min(3, v * .12); a.kdA = true; a.kdR = 0; a.kdS = -(4 + v * .3);
      a.kdVx = PC.fx * sg * push + PC.fz * side * 1.6; a.kdVz = PC.fz * sg * push - PC.fx * side * 1.6; a.kdVy = 2.5 + v * .18;
      a.y = (a.y ?? PC.y) + .2; a.wt = 0;
      if (st.car) st.car.speed *= .82;
      if (hitCd <= 0) { hitCd = 1.5; wanted.add(v > 9 ? 2 : 1, lifeText('rPed')); }
      crash = { x: a.x, z: a.z, t: simT, a }; repAdd('x'); deed(a.npc?.uuid, 'x');
      return 1;
    }
    // 피하기: 앞 3~(3+0.9v)m 안, 차 폭 안쪽이면 한 번만 판정한다. 빠를수록 피하기 어렵다.
    if (al > PC.hl && al < PC.hl + 3 + v * .9 && abs(sd) < PC.hw + 1.4 && v > 3.5 && !(a.dgN > simT)) {
      a.dgN = simT + 2.5;
      if (Math.random() < cl(1.2 - v / 20, .2, .95)) {
        const side = sd >= 0 ? 1 : -1, ds = 6.5;
        a.dgT = (PC.hw + 1.6 - abs(sd)) / ds + .2; a.dgX = PC.fz * side * ds; a.dgZ = -PC.fx * side * ds; a.wt = 0;
        turn(a, a.dgX, a.dgZ, 1);
        return 2;
      }
    }
    return 0;
  }

  function drawGuests(dt) {
  for (const q of guests) {
    if (!q.lk) { const fk = { uuid: String(q.uid || q.id), age: q.kid ? 9 : q.age || 40, sex: q.sex || '여자' }, ar = pickCitizenArchetype(fk), hs0 = hashString(fk.uuid), sl = slots.get(ar);
      const lf = lookFor(fk, ar, hs0); q.lk = sl && { sl, hs: realHs(fk, hs0, sl.h || 1.68) * (q.kid ? .78 : 1), c: q.col ?? lf.c, lk: lf.lk, wf: lf.wf }; }
    const L = q.lk; if (!L || L.sl.c.k >= L.sl.cap) continue;
    const slot = L.sl, k = slot.c.k++; slot.n++;
    o3.position.set(q.x, q.y, q.z); o3.rotation.set(q.lean || 0, q.yaw || 0, 0, 'YXZ'); o3.scale.set(L.hs * (L.wf || 1), L.hs, L.hs * (L.wf || 1)); /* q.lean: 앉아 먹을 때 몸을 앞으로 숙임 */ o3.updateMatrix();
    slot.m.setMatrixAt(k, o3.matrix); slot.m.setColorAt(k, tmpCol.setHex(L.c)); if (slot.l) slot.l.set(L.lk, k * 3);
    if (q.mode !== 'walk') q.p = ((q.p || 0) + dt * .45) % 1;
    slot.fade.setZ(k, 0);
    slot.r[k * 3] = (q.p || 0) - floor(q.p || 0); slot.r[k * 3 + 1] = q.an ?? (q.mode === 'walk' ? 1 : q.mode === 'sit' ? -2 : 0); /* q.an: 동작 번호를 직접 (-1 전화, 2 달리기) */ slot.r[k * 3 + 2] = slot.i + .19 + .19 * (q.smile ?? .3);
  }
  }
  // 여러 체형이 같은 인스턴스 메시를 공유한다. 버퍼 갱신과 해제는 메시마다 한 번만.
  function finishDraw(low) {
    for (const { m, c, a, la, fade } of batches) {
      m.castShadow = !low; m.count = c.k; m.visible = c.k > 0;
      if (!m.visible) continue;
      m.instanceMatrix.needsUpdate = a.needsUpdate = fade.needsUpdate = true; if (la) la.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  // 쉬는 날(토, 일, 공휴일, 대체공휴일)에는 굽힌 휴일 계획(routines.json plansRest)을 쓴다. 날이 바뀌면 다시 고른다 (__game.weekday로 고정 가능)
  let restOn = null, restT = 0;
  function restSync(force) {
    const wd = weekday(), on = wd === 0 || wd === 6;
    if (!force && on === restOn) return;
    restOn = on; for (const c of citizens) if (c.planW) c.plan = on && c.planR || c.planW;
  }
  function update(dt, playerPos, tod = NK[24], wMode = NK[25]) {
    if (disposed || !ready || !slots.size) return;
    if ((restT -= dt) < 0) { restT = 20; restSync(); }
    const low = !!isLowSpec?.(), car = st?.car, kmh = abs(car?.speed || 0) * 3.6;
    if (!ride && (guestOnly || st?.mode === 'fly' && (playerPos.y || 0) - heightAt(playerPos.x, playerPos.z) > 40 || abs(car?.speed || 0) > 24)) { // guestOnly: 가게 안처럼 바깥이 안 보일 때는 손님만
      for (const s of slots.values()) { s.n = s.c.k = 0; }
      nearAv?.hideAll();
      if (guests.length) drawGuests(dt); // 비행 중에도 집 안 가족은 그린다
      finishDraw(low);
      ringMesh.visible = false; pl?.props(); show(promptEl, 0); show(bub, 0); syncPill(false); if (!ride) cls(tickerEl, 'show', 0); return;
    }
    const sdt = dt * speedMult, walking = !st || st.mode === 'walk', RD = ui.rd;
    if (speedMult > 1) simClockH = (effH() + sdt / 120) % 24;
    const { x: px, z: pz } = playerPos, wKey = effW(wMode), h = effH(), key = crowdKey(wKey, h), py = heightAt(px, pz), tx0 = floor(px / CS), tz0 = floor(pz / CS);
    uN.value = tod === 'night' || h >= 19.5 ? 1 : tod === 'sunset' || h >= 17.5 ? .35 : 0;
    uT.value = performance.now() / 1e3 % 1e4;
    warmNets(px, pz, low);
    sim?.warm(tx0, tz0, isWeekend());
    if (((recheckT += dt) > .35 && roadSigAt(tx0, tz0) !== lastSig) || low !== lastLow || key !== lastKey || d2(px, pz, lastPX, lastPZ) > 55) { recheckT = 0; refreshActive(px, pz, tod, wMode); }
    simT += dt; socClk += sdt; if (bubCd > 0) bubCd = max(0, bubCd - dt);
    if ((socAcc += sdt) >= 3.2) { socAcc = 0; stepSocialNow(); }
    if ((evAcc += dt) >= .8 && active.length) {
      evAcc = 0;
      const wevs = applyWorldEvents(active, mkO(29, [car?.pos, kmh, !!car?.raceMode, h, wKey, socClk]), social, { getMemory: getMem, wallNow: Date.now() });
      if (wevs.length) {
        if (!quietMode) bump(1);
        const re = wevs.find(e => e.eventType === T.soc.we[2]), wa = re && findAg(re.uuid);
        if (wa) { wa.say = f(25, [re.name, re.place]); stepSocialNow(9, 8); }
        open && render();
      }
    }
    if (ride) {
      const d = d2(ride.x, ride.z, px, pz), { m, ag: ra, n, l } = ride;
      if (!m && ra && (ra.ab = !!st?.inCar)) { ra.x = px; ra.z = pz; if (kmh > 98 && (ride.cd -= dt) <= 0) { ride.cd = 18; onToast?.(RD.fast[+(n.age < 55)]); } }
      if (d <= (m ? 38 : 32)) {
        const [k0, k1, k2] = RD.sk;
        if (!m && ra) {
          const hit = nearestChainAt(activeNets(tx0, tz0).flatMap(nt => nt.chs), px, pz, 48), sp = hit && sampleChain(hit[0], hit[1], ra.hs0, [], 0);
          if (sp) Object.assign(ra, sp, { y: null }); else { ra.x = px + 2.4; ra.z = pz + 1.8; ra.pts = [ra.x, ra.z]; ra.vi = 0; ra._tv = -1; }
        }
        setNav(0); pAff.set(n.uuid, .7); repAdd('h'); deed(n.uuid, 'h', l);
        const s = ldJ(k0, {}), p = ldJ(k1, {});
        s.xp = ~~s.xp + (m ? 90 : 120); s.won = ~~s.won + (m ? 5e3 : 8500);
        (p.xp ||= {})[k2] = max(~~p.xp[k2], s.xp); svJ(k0, s); svJ(k1, p);
        addMem(getMem(n), fmtTpl(T.soc.mm[5 + m], [l]), Date.now(), .95, ...toLL(px, pz), [l]);
        injectTopic(m ? RD.sRumor : RD.rumor, 1); onToast?.(fmtTpl(m ? RD.sDone : RD.done[hashString(n.uuid) & 1], m ? [n.displayName, l] : [l]));
      } else { tickerEl.innerHTML = f(m ? 30 : 1, [esc(n.displayName), esc(l), round(d), RD.dirs[round(((atan2(ride.x - px, pz - ride.z) * 57.3 + 360) % 360) / 45) & 7]]); cls(tickerEl, 'show', 1); }
    } else if (ux?.life) ux.lifeStep(dt, px, pz); else cls(tickerEl, 'show', 0);
    // 추적 NPC 1명만 0.5초마다: 계획 행이 바뀌면 목적지 갱신, 실내 행 앵커에 닿으면 사라지고, 다음 실외 행에 그 앵커에서 다시 나온다
    if (trk && (trkT += dt) >= .5) {
      trkT = 0;
      const a = findAg(trk.n.uuid), e = stepTrack(trk, h, wKey, ...(a && !a.ab && !(open && sel === trk.n) ? toLL(a.x, a.z, 6) : []));
      if (e & 1) { if (ride?.n === trk.n && !ride.m) Object.assign(ride, destFor(trk.n, px, pz)); aim(a); }
      if (e === 2 && a) { active.splice(active.indexOf(a), 1); liveAct.delete(trk.n.uuid); }
      if (e === 3) refreshActive(px, pz, tod, wMode);
    }
    // 집으로: 계획 행이 집인 시민은 집이 220m 안이면 갈림길마다 집 쪽 길을 고르고, 45m 안에 닿으면 데리고 다니던 아이와 함께 집에 들어가 사라진다 (그 행 동안 다시 나오지 않음)
    if ((hmT += dt) > 1) {
      hmT = 0;
      for (const a of [...active]) {
        const n = a.npc, r = !a.ab && ride?.ag !== a && trk?.n !== n && n.plan && planAt(n, h), hm = r?.[3] === 'home' && n.anchors.home;
        // 목적: 지금 일과의 장소(일터, 여가, 장보기 등)가 1.5 km 안이면 갈림길마다 그쪽 길을 고른다 (한 번만 정함, 매 프레임 비용 없음)
        // 일과가 바뀌면 목적지도 바꾼다. 실내 일과(일, 점심, 카페, 장보기)와 정류장(출근길: 버스를 탄다)은 45m 안에 닿으면 들어가서 그 행 동안 나오지 않는다.
        //   바깥 일과(공원, 운동, 산책, 수다)는 닿으면 그 둘레를 걷는다 (목적지를 내려놓는다)
        if (!r) { a._rush = a._brisk = false; a._jog = null; continue; }
        const gk = r[0] + r[2];
        if (a._gk !== gk) { a._gk = gk; a._g = null; a._at = 0; a._nk = null; if (a._np) navDone(a); }
        if (!hm) {
          const an = r?.[3] && n.anchors[r[3]];
          if (!an || a.isCrowd) { schedulePace(a, r, h); continue; }
          const x = toX(an.lon), z = toZ(an.lat), d = d2(x, z, a.x, a.z);
          schedulePace(a, r, h, d);
          if (!a._g && !a._at && d < 1500) aim(a, [x, z]);
          if (!a._at && d > 60 && d < 700 && a._nk !== gk && navAim(a, x, z)) a._nk = gk; // 가까우면 실제 길을 찾아 걷는다
          if (d < 45 && !a._at) { if (/work|lunch|cafe|errand|commute/.test(r[2])) { homeIn.set(n.uuid, r[0]); for (const k of active.filter(k => k === a || k.npc.guardianUuid === n.uuid)) { active.splice(active.indexOf(k), 1); liveAct.delete(k.npc.uuid); } } else { a._at = 1; a._g = null; } }
          continue;
        }
        schedulePace(a, r, h);
        const x = toX(hm.lon), z = toZ(hm.lat), d = d2(x, z, a.x, a.z); if (d > 220) continue;
        if (!a._g) aim(a, [x, z]);
        if (d > 60 && a._nk !== gk && navAim(a, x, z)) a._nk = gk;
        if (d < 45) { homeIn.set(n.uuid, r[0]); for (const k of active.filter(k => k === a || k.npc.guardianUuid === n.uuid)) { active.splice(active.indexOf(k), 1); liveAct.delete(k.npc.uuid); } }
      }
    }

    // [BLDG-B] regional bus riders (npc/regional-crowd.js createBusRiders): citizens board and leave dwelling regional buses; outside
    // the regions every borrowed citizen is given back
    rcEnv.h = h; rcEnv.wkEnd = isWeekend();
    if (regRide && (lastRc || regRide.pool || regRide.walking || regRide.homing)) regRide.frame(dt, simT, lastRc ? globalThis.__game?.traffic?.agents || [] : [], lastRc ? crowd : [], { unseen: ridersUnseen, px, pz });
    // [BLDG-B] regional metro entrances: people come up the stairs and go down (npc/regional-crowd.js createMetroFlow)
    if (regMet && (lastRc || regMet.pool || regMet.walking || regMet.homing)) regMet.frame(dt, simT, lastRc ? scene.userData.mx : [], lastRc ? crowd : [], { unseen: ridersUnseen, px, pz, h, wkEnd: isWeekend() });
    // [BLDG-B] regional KTX stations: passengers out of the station doors after a train, travellers going in (createStationFlow)
    if (regKtx && (lastRc || regKtx.pool || regKtx.walking)) regKtx.frame(dt, simT, lastRc ? scene.userData.kx : [], lastRc ? crowd : [], { unseen: ridersUnseen, px, pz, h, now: performance.now() / 1e3 });
    // [BLDG-B] regional intercity terminals: boarding queues at the bays, people off arriving coaches (createTerminalFlow)
    if (regTerm && (lastRc || regTerm.pool || regTerm.walking)) regTerm.frame(dt, simT, lastRc ? scene.userData.tb : [], lastRc ? crowd : [], { unseen: ridersUnseen, px, pz, ok: swOk });
    // [BLDG-B] regional bus shelters: people wait under them and board the buses calling there (createShelterWait); the city shelters
    // (scene.userData.xsP) and the compact ones and sign poles (xsK) from src/props/bus-stops.js
    if (regShel && (lastRc || regShel.pool || regShel.walking)) {
      const ud = scene.userData, v = (ud.xsPV | 0) + ',' + (ud.xsKV | 0);
      if (v !== shelV) { shelV = v; shelL = [...(ud.xsP || []), ...(ud.xsK || [])]; }
      regShel.frame(dt, simT, h, lastRc ? shelL : [], lastRc ? globalThis.__game?.traffic?.agents || [] : [], lastRc ? crowd : [], { unseen: ridersUnseen, px, pz, ok: swOk, we: !!lastRc?.we });
    }
    const all = active.concat(crowd); stepNeighborGreeting(all, simT, dt);
    // 서울에서 모르는 사람끼리는 인사하지 않는다: 관계(동료, 친구, 이웃)가 있거나, 동네 어르신끼리, 아이들끼리, 우연히 아는 사이(8%, 추정)일 때만 멈춰 목례하고 한마디
    for (const a of all) {
      const b = a.grW; if (!b || a.grCd !== simT || a._greetAt === simT) continue; a._greetAt = b._greetAt = simT;
      const ph = ((a.hs0 ^ b.hs0) >>> 0) % 100, g1 = +a.npc?.age || 35, g2 = +b.npc?.age || 35, kn = a.npc?.rel?.some(r => r[0] === b.npc?.uuid) || b.npc?.rel?.some(r => r[0] === a.npc?.uuid);
      if (!(kn || ph < 8 || (g1 >= 55 && g2 >= 55 && ph < 35) || (g1 < 13 && g2 < 13 && ph < 40))) { a.grT = b.grT = 0; a.grW = b.grW = null; continue; }
      // 지방 도시의 어른끼리는 두 번에 한 번 그 지방 말씨로
      const L = ui.rc?.[g1 < 13 && g2 < 13 ? 'pk' : 'p'], sp = a.hs0 & 1 ? a : b, dl = curDia && g1 >= 13 && g2 >= 13 && ph % 2 ? curDia.lines[ph % curDia.lines.length][0] : '';
      if (L) { sp.gm = simT + 2.4; sp.gl = dl || L[ph % L.length]; }
    }
    flow.frame(all, dt);
    carFrame(); hitCd -= dt;
    for (const s of slots.values()) { s.n = s.c.k = 0; s.b.center.set(px, py + 2, pz); }
    let bestA = null, bestD = 1 / 0, talkA = null, talkD = 26, bubA = null, bubD = quietMode ? 11 : 18.5, bx = 0, by = 0;
    const at = social.activeTopic, sn6 = sin(simT * 6), isR = wKey === NK[26];
    const pvS = dt > 0 && hy(px - pvX, pz - pvZ) < 5 ? hy(px - pvX, pz - pvZ) / dt : 0, alt = (playerPos.y || py) - py, flyH = st?.mode === 'fly' && alt > 4; pvX = px; pvZ = pz;
    const wxm = weather?.mode, late = h >= 23 || h < 5, wxS = (isR ? .18 : wxm === 'snow' ? .25 : wxm === 'wind' ? .15 : 0) + (late ? .12 : 0), wxV = (isR ? 1.1 : wxm === 'snow' ? .9 : 1) * (late ? .94 : 1);
    const acc = a => (a.hl ? NCOL[0] : a.talkT > 0 ? NCOL[1] : a.specT > 0 ? NCOL[2] : at && !a.isCrowd && social.hasTopic(a.npc.uuid, at) ? NCOL[3] : 0);

    for (const a of all) {
      a._gy = null;
      const cr = !!a.isCrowd; if (a.ab) continue;
      const slot = slots.get(a.arch); if (!slot || slot.n >= MAX_VIS || slot.c.k >= slot.cap) continue;
      const dp = hy(a.x - px, ((a.y ?? py) - (playerPos.y || py)) * 2.2, a.z - pz);
      for (let i = 12; i < 15; i++) if (a[NK[i]] > 0) a[NK[i]] = max(0, a[NK[i]] - dt);
      const rw = !ride?.m && ride?.ag === a, g = !cr && (a.cmp || isKid(a.npc) && a.npc.guardianUuid) ? liveAct.get(a.cmp || a.npc.guardianUuid) : null, nV = a.pts.length >> 1;
      let tx, tz;
      if (rw) { tx = px - 1.3; tz = pz - 1.3; }
      else if (g && !g.ab) [tx, tz] = kidXY(g, a.ks);
      else { cacheWayTarget(a); tx = a._tx; tz = a._tz; }
      const rem = d2(tx, tz, a.x, a.z);
      // [BLDG-B] crowd citizens are made without wt (mkA, isCrowd): `undefined < .05` is false, so they crossed without looking at the
      // pedestrian light; a missing wt counts as 0
      // [BLDG-B] and only on a steady walk light, now and .5 s on (pedGo steady): in its last seconds the walk light blinks, green and
      // off every .25 s (signalPhaseState blinkOn), and a look on a green flash could pass with the light off the next frame; sampling
      // (now, .25 and .5 s on) still missed the flash that ends steady again at 10.5 s on no-arrow lights (src/traffic/index.js
      // signalFlash, tests/ped-walk-steady.mjs)
      if (a.xg) a._crossWalk = true;
      if (a.xg && !(a.wt >= .05)) { const [mx, mz, dx, dz] = a.xg === 1 ? [(a.x + tx) / 2, (a.z + tz) / 2, tx - a.x, tz - a.z] : a.xg; if (!pedGo || pedGo(mx, mz, dx, dz, 0, 1) && pedGo(mx, mz, dx, dz, .5, 1)) a.xg = 0; else a.wt = .3; }
      const nc = a.talkT > 0 && a.w, spc = a.specT > 0, tk = !cr && open && sel?.uuid === a.npc.uuid, hl = a.hl && !ride, gr = a.grT > 0 && a.grW;
      // 반응: 사고가 나면 22m 안 사람들이 둘러서서 보고 셋 중 하나는 휴대폰으로 신고한다. 걸어서 가까이 지나가면 손을 흔든다.
      if (crash && simT - crash.t < .4 && a !== crash.a && !a.kdT && !a.st && !(a.wt > 99) && d2(a.x, a.z, crash.x, crash.z) < 22) {
        const an = atan2(a.x - crash.x, a.z - crash.z), r = 2.4 + (a.hs0 % 5) * .35;
        a.st = { x: crash.x + sin(an) * r, z: crash.z + cos(an) * r, y: a.y, yaw: an + Math.PI, s: 1 }; a.wt = 9 + a.hs0 % 7; a.ph = !(a.hs0 % 3); deed(a.npc?.uuid, 'w');
      }
      // 아는 시민(호감 .1 이상이거나 대화한 적 있음)은 길에서 먼저 알아보고 잠깐 서서 손 흔들며 인사한다. 인사마다 호감이 조금 오른다.
      // 단골 얼굴: 대화하지 않아도 20분 넘게 간격을 두고 세 번 마주친 시민은 얼굴을 익혀 먼저 아는 척한다 (seen, localStorage)
      if (walking && dp < 4.5 && !(a.gw > simT) && a.npc && !a.kdT) {
        a.gw = simT + 90; const u = a.npc.uuid, cm = chatMap.get(u), sn = seen[u] || (seen[u] = [0, 0]), now = Date.now(); let af = pAff.get(u) || 0, fr = 0;
        if (now - sn[1] > 12e5) { sn[0]++; sn[1] = now; svSeen(); if (sn[0] === 3 && af <= .1) { pAff.set(u, af = .12); fr = 1; } }
        const dd = deeds[u], dl = dd && now - dd[2] < 2.6e9 && ui.rc?.d?.[dd[0] === 'h' && !dd[1] ? 'j' : dd[0]];
        if (dl && (!dd[3] || (a.hs0 + (simT | 0)) % 2 === 0)) {
          if (!dd[3]) { dd[3] = 1; svJ(deedKey, deeds); } a.gm = simT + 5; a.gl = fmtTpl(dl[a.hs0 % dl.length], [dd[1]]);
          if (dd[0] === 'x' || dd[0] === 'w') { a.ang = simT + 5; pAff.set(u, max(0, af - .02)); } else { a.wv = 2.2; pAff.set(u, min(1, max(af, .12) + .02)); }
        } else {
        const rm = rep[curGu], rk = rm && Date.now() - rm.t < 2.6e8 && !(af > .1 || cm?.length) && a.hs0 % 10 < 2 && ui.rc?.g?.[rm.k];
        if (rk) { a.gm = simT + 4; a.gl = rk[a.hs0 % rk.length]; if (rm.k !== 'x') a.wv = 2; }
        else if (af > .1 || cm?.length) { a.wv = 2.2; a.gm = simT + 5; a.gl = fr ? ui.rc?.f?.[a.hs0 % 2] : greetFor(a, af, cm, h, isR); pAff.set(u, min(1, af + .02)); saveMem(a.npc); }
        }
      }
      // 부딪힘: 걷는 플레이어가 빠르게 몸을 부딪치면 밀려 비틀하고 돌아보며 한마디 한다 (아는 사이면 웃어넘긴다)
      const dh = hy(a.x - px, a.z - pz);
      if (walking && pvS > 1.3 && dh < .62 && !(a.bkT > simT - 4) && !a.sit && !a.kdT && a.npc) {
        const k = a.wt > 99 ? 0 : .3 / max(dh, .1); a.x += (a.x - px) * k; a.z += (a.z - pz) * k; a.bkT = simT; a.wt = max(a.wt || 0, 1.1); a.ph = 0; deed(a.npc.uuid, 'b');
        const af = pAff.get(a.npc.uuid) || 0, B = ui.rc?.b; if (B) { a.gm = simT + 2.6; a.gl = B[af > .3 ? 2 : (a.mo || 0) < 0 || (a.b5?.[3] ?? (a.hs0 % 3 ? 1 : -1)) < -.5 ? 1 : 0][a.hs0 % 2]; }
        if (af <= .3) pAff.set(a.npc.uuid, max(0, af - .01));
      }
      // 하늘을 나는 플레이어 (게임적 허용, 40m 아래로 낮게 날 때만 시민을 그린다): 45m 안 사람 몇몇은 멈춰 올려다보고, 일부는 휴대폰으로 찍는다
      if (flyH && dh < 45 && !(a.fr > simT - 40) && !a.sit && !a.st && !(a.wt > 99) && a.hs0 % 10 < 4) { a.fr = simT; a.wt = max(a.wt || 0, 3 + a.hs0 % 3); a.ph = a.hs0 % 3 < 2; }
      if (a.wv > 0) a.wv -= dt;
      const ps = !rw && (nc || spc || tk || hl || gr || a.wt > 0 || a.wv > 0 || (g && (g.talkT > 0 || g.grT > 0 || g.wt > 0)));
      let mv = false, lx = 0, lz = 0, lk = 0;
      const startX = a.x, startZ = a.z;
      const kr = rw ? 0 : carReact(a, dt);
      if (kr || ps || rw || g) { a._clear = 0; a._pace = a.spd; }
      if (kr) mv = kr === 2;
      else if (a.st && a.wt > 0 && !nc && !hl && !tk) {
        const s = a.st, r2 = d2(s.x, s.z, a.x, a.z);
        if (r2 > .15) { const stp = min(r2, a.spd * dt); lx = (s.x - a.x) / r2; lz = (s.z - a.z) / r2; a.x += lx * stp; a.z += lz * stp; mv = true; lk = 6; a.wt += dt; }
        else { a.x = s.x; a.z = s.z; a.y = s.y; a.sit = !s.s; if (s.h) a.ab = 1; lx = sin(s.yaw); lz = cos(s.yaw); lk = 4; }
      }
      else if (!ps && (rw ? rem > 2.1 : g ? rem > .35 : nV > 1)) {
        if (rem > .34) {
          lx = (tx - a.x) / rem; lz = (tz - a.z) / rem;
          const speed = rw ? min(5.4, max(a.spd, rem * .85)) : g ? max(a.spd, min(g.spd * 1.15, rem * 1.1)) :
            streetPace(a, dt, wxm === 'snow' || isR, walking && dp < 2.6, lx, lz);
          const steer = !rw && !g && flow.steer(a, lx, lz, speed, dt);
          if (steer) {
            lx = steer.fx; lz = steer.fz;
            if (steer.yielding && !a._np && a.vi - a.d >= 0 && a.vi - a.d < nV) {
              a.vi -= a.d; a.d = -a.d; a._tv = -1; steer.blocked = 0;
            }
          }
          const stp = min(rem, speed * dt * (steer ? steer.scale : 1));
          a.x += lx * stp; a.z += lz * stp;
          mv = stp > 0; lk = mv ? 6 : 0;
        } else if (!rw && !g) { advanceWay(a, cr); idle(a); mv = !(a.wt > 0 || a.st); }
      } else if (nc) { lx = a.w.x - a.x; lz = a.w.z - a.z; lk = 7; }
      else if (spc) { lx = a.specX - a.x; lz = a.specZ - a.z; lk = 8; }
      else if (gr) { lx = a.grW.x - a.x; lz = a.grW.z - a.z; lk = 4.5; }
      else if (hl || tk) { lx = px - a.x; lz = pz - a.z; lk = 5; }
      else if (a.restYaw != null && a.wt > 0 && !a.xg) { lx = sin(a.restYaw); lz = cos(a.restYaw); lk = 3; }
      if (!(a.wt > 0)) { a.restYaw = null; a.ph = 0; }
      a.gesture = idleCue(a, dt, mv || kr || nc || tk || gr || hl || spc || a.wv > 0, isR || wxm === 'snow', h);
      const idleMode = a.wv > 0 ? -3 : a.wt > 0 && a.sit ? -2 : a.gesture === 'phone' ? -1 : 0;
      const phase = stepGait(a, mv ? hy(a.x - startX, a.z - startZ) : 0, dt, mv, idleMode);
      // 막혀서 제자리에서 허우적대면(5초에 1.2m도 못 감) 시야 밖에서만 다시 배치한다. 신호 대기와 A* 이동 중에는 길을 건너뛰지 않는다.
      if (mv && !a.st && !g && !rw) { if ((a._sk = (a._sk || 0) + dt) > 5) { a._su = d2(a.x, a.z, a._sx, a._sz) < 1.2 ? (a._su || 0) + a._sk : 0; a._sx = a.x; a._sz = a.z; a._sk = 0; } }
      if (!a.xg && !a._np && a._su > 8 && dp > 28 && ridersUnseen(a.x, a.z)) { const v = cl(a.vi + (a.d || 1) * 3, 0, nV - 1); a.vi = v; a.x = a.pts[v * 2]; a.z = a.pts[v * 2 + 1]; a._tv = -1; a.y = null; a._su = 0; a._sx = a.x; a._sz = a.z; }
      if (lk) turn(a, lx, lz, min(1, dt * lk));

      let gy = a.y;
      if (!kr && (mv || gy == null)) {
        const sy = swA(a.x, a.z, 2), ty = sy > -1e8 ? sy : (coll.surfaceAt?.(a.x, a.z, gy ?? 1e9, .9) ?? (heightAt(a.x, a.z) + (a.sw || .23)));
        gy = a.y = gy == null || abs(ty - gy) > 1.8 ? ty : gy + cl(ty - gy, -dt * 4.5, dt * 4.5);
      }
      const col = acc(a), k = slot.c.k++; slot.n++;
      a._gy = gy; a._idx = k;
      o3.position.set(a.x, gy, a.z); o3.rotation.set(a.kdT > 0 ? a.kdR : 0, a.yaw, 0); o3.scale.set(a.hs * (a.wf || 1), a.hs, a.hs * (a.wf || 1)); o3.updateMatrix(); /* wf: 체형 너비(look.js WIDTH, 아바타와 같은 표) */
      slot.m.setMatrixAt(k, o3.matrix);
      slot.m.setColorAt(k, col ? tmpCol.setHex(a.c).lerp(accCol.setHex(col), nc || hl ? .2 + .07 * sn6 : .16) : tmpCol.setHex(a.c)); if (slot.l && a.lk) slot.l.set(a.lk, k * 3);
      // 고개 돌리기: 걸어서 6.5m 안으로 지나가는 플레이어를 앞쪽에서 1.6초쯤 힐끗 보고 고개를 되돌린다(말 거는 상대면 계속 본다).
      // 사람마다 보는 성향이 다르고(아이는 더 자주), 걷다가 가끔 옆 가게 쪽도 본다
      let ht = 0; a.chat = 0;
      const partner = tk ? playerPos : nc || gr;
      if (partner && !a.sit) {
        const r = atan2(partner.x - a.x, partner.z - a.z) - a.yaw;
        ht = cl(atan2(sin(r), cos(r)), -1.05, 1.05);
      } else if (walking && dp < 6.5 && !a.sit) {
        const r = atan2(px - a.x, pz - a.z) - a.yaw, rr = atan2(sin(r), cos(r));
        a.gzT = (a.gzT || 0) + dt;
        if (abs(rr) < 1.9 && (hl || nc || a.gm > simT || (a.gzT < 1.6 + (a.hs0 & 3) * .3 && ((a.hs0 >>> 5) % 10) < (a.npc && isKid(a.npc) ? 8 : cl(6 + round((a.b5?.[2] || 0) * 1.5), 2, 9))))) ht = cl(rr, -1.05, 1.05);
      } else if (a.fr > simT - 5 || a.bkT > simT - 2) { const r = atan2(px - a.x, pz - a.z) - a.yaw; ht = cl(atan2(sin(r), cos(r)), -1.05, 1.05);
      } else {
        if (dp > 9) a.gzT = 0;
        // 같이 걷는 일행(동료, 친구, 보호자와 아이): 몇 초마다 서로 쳐다보며 이야기하고 웃는다. 상대도 이쪽을 돌아본다
        const bud = g || (a._bdT > simT && a._bd), ph = (simT * .22 + (a.hs0 % 13) / 13) % 1;
        if (bud && hy(bud.x - a.x, 0, bud.z - a.z) < 4 && (g ? ph < .42 : 1)) {
          const r = atan2(bud.x - a.x, bud.z - a.z) - a.yaw, rr = atan2(sin(r), cos(r));
          if (abs(rr) < 2) { ht = cl(rr, -1.05, 1.05); a.chat = 1; if (g) { g._bd = a; g._bdT = simT + .25; } }
        } else if (mv && ((simT * .11 + (a.hs0 % 97) / 97) % 1) < .08) ht = (a.hs0 >>> 2) & 1 ? .65 : -.65;
      }
      if (a.gesture === 'phone') ht = 0;
      a.hdY = (a.hdY || 0) + (ht - (a.hdY || 0)) * min(1, dt * 3.5);
      // 자세 q(aAnim.y 소수부): 게임용 추정. 60세부터 허리가 굽고, 오늘 부정 정서가 긍정보다 크거나 스트레스가 있으면 어깨와 고개가 처지고 걸음이 느려진다.
      // 기분 좋은 젊은 사람은 가슴을 펴고 조금 빨리 걷는다. 마음 모형이 늦게 오면 그때 한 번 다시 계산한다
      if (a.pq == null || (PY && !a.pqP)) {
        const n = a.npc, age = +n?.age || 35; let sq = cl((age - 60) / 30, 0, 1) * .8, up = 0;
        if (PY && n && age >= 13) { try { const { p, t } = PY.state(n), v = t.pa - t.na; sq += cl(-v / 10, 0, .4) + (p.stress ? .1 : 0); if (age < 60) up = cl((v - 2.5) / 4, 0, 1); a.mo = [-.5, 0, .2, .45][t.mood] ?? 0; a.b5 = p.b5; a.sr = p.stress && t.na >= t.pa ? p.src : ''; a.md = t.mood; } catch {} a.pqP = 1; }
        if (n && age < 13) a.mo = .35;
        if (!n || age < 13) sq = up = 0;
        a.sq = cl(sq, 0, 1); a.up = up; a.spd0 ??= a.spd;
        // 성격별 걸음 (추정): 성실성, 외향성, 개방성이 높을수록 빠르고 신경증이 높을수록 느리다 (보행 속도와 성격 연구의 방향만 따름, 크기는 게임 추정 +-10%)
        if (a.b5 && !a.gP) { const [O, C, E, , N] = a.b5; a.spd0 *= cl(1 + .03 * C + .03 * E + .02 * O - .03 * N, .9, 1.1); a.gP = 1; }
      }
      // 날씨와 시간: 비에는 움츠리고 서두르고, 눈길에는 움츠리고 조심조심, 바람에는 어깨를 웅크린다. 한밤중에는 지쳐서 처지고 느려진다
      { const sq = max(cl(a.sq + wxS, 0, 1), gr ? .9 * max(0, sin(min(a.grT, 1.5) * 2.1)) : 0), up = a.up * (wxS ? .3 : 1); a.pq = sq > up ? .5 + .49 * sq : .49 * up; a.spd = a.spd0 * (1 + .06 * up - .1 * a.sq) * wxV; }
      slot.r[k * 3] = (phase - floor(phase)) + (abs(a.hdY) > .01 ? 1 + round((cl(a.hdY, -1.2, 1.2) + 1.2) * 100) : 0); slot.r[k * 3 + 1] = a.gaitMode;
      writeFade(a, slot.fade, k, slot.i);
      // 표정(aAnim.z 소수부): 오늘 기분으로 입꼬리. 말 거는 상대나 인사할 때는 더 웃는다
      const ms = a.ang > simT ? -.9 : cl((a.mo || 0) * (isR || wxS > .2 ? .4 : 1) + (hl || nc || tk || gr || a.wv > 0 ? .5 : a.chat ? .3 : 0), -.99, .99);
      slot.r[k * 3 + 1] += a.sit ? 0 : .38 * a.pq; slot.r[k * 3 + 2] = slot.i + (ms >= 0 ? .19 * ms : .19 - .19 * ms);
      if (a.st && !(a.wt > 0)) { pl?.free(a.st.k); a.st = a.sit = 0; }
      if (dp < bestD) { bestD = dp; bestA = a; }
      if (!cr || a.gm > simT) {
        if (!cr && (hl || nc) && dp < talkD) { talkD = dp; talkA = a; }
        const amb = !quietMode && ((simT + (a.hs0 & 7)) % 9) < 3.6 ? (isR && dp < 11 ? RD.rainSay[a.hs0 & 1] : !isR && isKid(a.npc) && dp < 9 ? RD.kidSay[a.hs0 & 1] : curDia && !isR && dp < 8 ? curDia.lines[(a.hs0 >>> 3) % curDia.lines.length][0] : '') : '';
        // 군중 시민은 인사할 때(a.gm)만 말풍선, 혼잣말(amb)은 없음
        const bt = !open && camera && (hl && dp < 15 ? a.hs2 : a.gm > simT && dp < 12 ? a.gl : walking && (nc || spc) && (bubU === a.npc.uuid || bubCd <= 0) ? a.say : cr ? '' : amb);
        if (bt && dp < (hl ? 15 : bubD) && (tmpV.set(a.x, gy + a.hM + .32, a.z).project(camera), abs(tmpV.z) < 1 && abs(tmpV.x) < .92 && abs(tmpV.y) < .92)) {
          a._bt = bt; bubA = a; bubD = hl ? dp * .7 : dp; bx = (tmpV.x * .5 + .5) * innerWidth | 0; by = (-tmpV.y * .5 + .5) * innerHeight | 0;
        }
      }
    }
    // 가까운 시민은 플레이어와 같은 아바타 시스템으로 (npc-avatars.js, 번들 밖)
    if (nearAv) nearAv.step(dt, all, px, pz, open && sel?.uuid, low); else if (!nearP && !globalThis.__koopNoNearAv) nearP = import('./npc-avatars.js').then(m => { if (!disposed) nearAv = m.createNearAvatars({ scene, low, THREE, slots }); }).catch(() => {});
    // 손님 인형(guests): 다른 모듈이 거리 시민과 같은 모델로 그려 달라고 넘긴 사람들 (집 안 가족 public/home/home.js).
    //   { x, y, z, yaw, mode: 'sit'|'walk'|'stand', p(걸음 위상), age, sex, id, kid } 를 받아 같은 인스턴스 메시에 그린다. 생각, 경로, 사회 활동은 없다.
    drawGuests(dt);
    finishDraw(low);

    show(bub, bubA);
    if (bubA) {
      if (!bubA.hl && bubU !== bubA.npc.uuid) { bubU = bubA.npc.uuid; bubCd = 25; }
      bub.textContent = bubA._bt; bub._u = bubA.npc.uuid; cls(bub, 'hail', bubA.hl && !ride); bub.style.transform = f(31, [bx, by]);
    } else if (bubU && bubCd < 20) bubU = '';

    nearest = bestD <= 18 ? bestA : null;
    const rn = ride ? null : (walking ? talkA : (bestA?.hl && bestD <= 20 ? bestA : null)), rx = ride ? ride.x : rn?.x, rz = ride ? ride.z : rn?.z;
    if ((ringMesh.visible = rx != null)) {
      ringMat.color.setHex(ride ? (ride.m ? NCOL[4] : NCOL[0]) : acc(rn) || NCOL[4]);
      ringMesh.scale.setScalar(ride ? 22 + sin(simT * 3.5) * 2.2 : 1.15 + .14 * sn6);
      ringMesh.position.set(rx, ride ? heightAt(rx, rz) + .32 : rn.y + rn.hM + .16 + sin(simT * 3) * .035, rz);
      ringMesh.rotation.y = simT * 1.2;
    }
    const onP = bestA && !open && (bestA.hl && !ride ? bestD <= 10 : walking && bestD <= 4.5);
    show(promptEl, onP);
    if (onP) promptEl.innerHTML = bestA.hl && !ride
      ? fmtTpl(st?.inCar ? RD.prCar : RD.prWalk, [esc(bestA.npc.displayName), esc(bestA.rd?.l || bestA.npc.districtShort)])
      : f(0, [esc(bestA.npc.displayName), esc(bestA.npc.districtShort), esc(bestA.spawnTag || occOf(bestA.npc))]);
    syncPill(true); pl?.props(all, wKey === NK[26]); sim?.tick(all, dt);
  }

  function dispose() {
    disposed = true; ready = false; nearAv?.dispose(); pl?.dispose(); setNav(0); closeDrawer(); removeEventListener('keydown', onKey, true);
    for (const s of batches) { scene.remove(s.m); s.m.dispose(); s.g.dispose(); s.m.customDepthMaterial?.dispose(); }
    batches.length = 0; slots.clear(); guMap.clear(); guC.length = subPts.length = hubPts.length = 0; scene.remove(ringMesh);
    [cMat, boneTex, ringGeo, ringMat].forEach(x => x?.dispose?.()); cMat = boneTex = uB.value = null;
    [promptEl, tickerEl, drawerEl, bub, pillEl].forEach(x => x.remove());
    active.length = crowd.length = social.feed.length = 0;
    [memMap, chatMap, pAff, social.edges, social.topics, social._cd, chunkNets, liveAct, liveCr].forEach(m => m.clear());
  }

  // 배포본 walk-bones.bin(scripts/pack-chunks-v2.mjs): 프레임(240칸) 차이를 지그재그로, 낮은 바이트 뒤에 높은 바이트
  const unz = ab => { const u = new Uint8Array(ab), n = u.length >> 1, a = new Int16Array(n); for (let i = 0; i < n; i++) { const z = u[i] | u[n + i] << 8; a[i] = (z & 1 ? -(z + 1) / 2 : z / 2) + (i >= 240 ? a[i - 240] : 0); } return a; };
  const getJ = (p, m = 'json') => fetch(p).then(r => { if (!r.ok) throw Error(p); return r[m](); });
  // [BLDG-B] the evening walk home (regional-crowd.js homeward): hour, weekend, the regional road graph (traffic), the walkable test
  // ok(x, z) (-2 water, -1 roof, else the collider kind: 0 open ground, 1 carriageway, 2 pavement) and lit(x, z) (a pedestrian light
  // covers it), handed to the bus riders and the metro flow as their env
  const rcEnv = { h: NaN, wkEnd: false, graph: () => globalThis.__game?.traffic?.graph, ok: (x, z) => (coverAt(x, z) === 3 ? -2 : rfA(x, z) > -1e8 ? -1 : coll.kindAt(x, z)), lit: (x, z) => !!globalThis.__game?.traffic?.pedLight?.(x, z) };
  // [BLDG-B] loaded on the first regional refresh (about 4 KB); the refresh after it arrives uses it
  let regC = null, regP = null, lastRc = null, regCap = null, lastDem = [], lastRej = [0, 0, 0], lastCands = 0, regRide = null, regMet = null, regKtx = null, regTerm = null, regShel = null, shelL = [], shelV = '';
  // a rider may appear or vanish only where the player does not see it: outside the view or 70 m away
  const rF = new THREE.Frustum(), rM = new THREE.Matrix4(), rV = new THREE.Vector3();
  let rFt = -1;
  const ridersUnseen = (x, z) => {
    if (rFt !== simT) { rFt = simT; camera.updateMatrixWorld(); rF.setFromProjectionMatrix(rM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); }
    return hy(x - camera.position.x, z - camera.position.z) > 70 || !rF.containsPoint(rV.set(x, camera.position.y, z));
  };
  const inflate = ab => new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  const regCrowd = () => regC || (regP ||= Promise.all([import('./regional-crowd.js'), import('../journey/market-data.js')])
    .then(([m, d]) => {
      if (disposed) return;
      regC = m.createRegionalCrowd(d.MARKET_DATA, (la, lo) => [toX(lo), toZ(la)]); lastKey = '';
      regRide = m.createBusRiders(); regMet = m.createMetroFlow(); regRide.env = regMet.env = rcEnv; regKtx = m.createStationFlow(); regTerm = m.createTerminalFlow?.() || null; regShel = m.createShelterWait?.() || null;
      regCap = m.createRegionalCap(p => fetch(assetUrl(p)).then(r => (r.ok ? r.arrayBuffer().then(inflate) : null)), cells => { if (dens?.addCells?.(cells)) lastKey = ''; });
    })
    .catch(e => console.warn('[npc] regional crowd off', e.message)), null);
  // 시민 생활 밀도: NPC 준비와 독립 로드(실패해도 기존 군중 휴리스틱 유지). 도착하면 다음 갱신에 반영
  Promise.all([getJ('data/citizens/capacity.bin', 'arrayBuffer'), getJ('data/citizens/curves.json')])
    .then(([b, c]) => { if (!disposed) { dens = createCitizenDensity(b, c); lastKey = ''; } return import(/* @vite-ignore */ new URL('npc/npc-sim.js', D.baseURI).href).then(m => { if (!disposed) { sim = m.create(b, { dongs: SEOUL_DONGS, toLL, cam: camera, ok: swOk, hr: effH, ux: () => ux, ts: onToast }); lastKey = ''; } }); })
    .catch(e => console.warn('[CIT-1] citizen density off:', e.message));
  let pl = null;
  const readyPromise = Promise.all([
    getJ(NC.u[0]), getJ('data/npc/seoul-citizens.json'), getJ('data/npc/templates.json'),
    getJ(assetUrl(NC.u[3]), 'arrayBuffer'), getJ('data/npc/routines.json').catch(() => ({})),
  ]).then(async ([pack, data, tpl, bBuf, rt]) => {
    const ars = pack.archetypes || [], loaded = await Promise.all(ars.map(a => loadGlbGeometries(assetUrl(a.file))));
    if (disposed) return void loaded.forEach(gs => Object.values(gs).forEach(x => x.dispose()));
    setNpcTemplates(T = tpl);
    import(/* @vite-ignore */ new URL('npc/npc-places.js', D.baseURI).href).then(m => m.create({ getJ, toX, toZ, scene, ar: T.ar, THREE, ok: (x, z) => { const q = { x, z }; return swOk(x, z) && !coll.push(q, .45); }, pg: () => manifest.playgrounds, wx: () => weather?.mode, bl: (x, z) => coll.byChunk?.get(floor(x / CS) + ',' + floor(z / CS)) })).then(x => { pl = x; lastKey = ''; }, e => console.warn('[places] off', e.message)); ui = tpl.ui;
    uxP = import(/* @vite-ignore */ new URL('npc/npc-ui.js', D.baseURI).href).then(m => ux = m.create({
      S, T, coll, ui, social, hvr, esc, cls, d2, f, H, el, fmtTpl, fmtClk, fmtA, HONORIFIC_REGISTERS, NemotronBridge, selectHonorificRegister,
      hashString, addMem, mkO, isKid, npkTrait, spkTp, planAt, cl, rd, ldJ, svJ, mkEl, NID, NK, NT, KEY, getKey, getMem, saveMem, chatMap,
      pAff, actIds, findAg, findNpc, noOcc, occOf, todOf, effW, effH, destFor, swFor, setNav, track, closeDrawer, setOpen, bump,
      stepSocialNow, refreshActive, poolFor, toLL, toX, toZ, drawerEl, tickerEl, promptEl, bub, st, env, onToast, show, dia: () => curDia,
    }), e => console.warn('[npc-ui] off', e.message));
    const ba = pack.boneAnimation || {}, i16 = ba.enc === 'd240z' ? unz(bBuf) : new Int16Array(bBuf), f32 = new Float32Array(i16.length), qs = ba.quantScale || 2048;
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / qs;
    boneTex = new DataTexture(f32, ba.texWidth || 60, ba.texHeight || 180, RGBAFormat, FloatType);
    boneTex.minFilter = boneTex.magFilter = NearestFilter; boneTex.generateMipmaps = boneTex.flipY = false; boneTex.needsUpdate = true; uB.value = boneTex;
    cMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .76, metalness: .02 }); cMat.userData.uT = uT;
    let merged = null; // 병합 경로면 정점 접기 주입
    cMat.onBeforeCompile = sh => { sh.uniforms.uN = uN; sh.uniforms.uB = uB; sh.uniforms.uT = uT; ui.gl.forEach((p, i) => { const k = NT[i < 4 ? 2 : 3]; sh[k] = sh[k].replace(...p); }); blendPoses(sh); GX?.blink?.(sh); if (GX?.look && uHP.value.length) { sh.uniforms.uHP = uHP; GX.look(sh); } if (merged) fold(sh, ''); };
    citizens = data.citizens || []; for (const c of citizens) { c.planW = c.plan = rt.plans?.[c.uuid]; c.planR = rt.plansRest?.[c.uuid]; rt.homes?.[c.uuid] && Object.assign(c.anchors.home, rt.homes[c.uuid]); c.rel = rt.rel?.[c.uuid]; }
    restSync(true);
    for (const c of citizens) for (const [u, , v] of c.rel || []) { const o = citizens.find(x => x.uuid === u), e = o && social.getEdge(c, o); if (e) e.affinity = max(e.affinity, v); }
    const seen = new Set();
    for (const c of citizens) {
      const g = c.districtShort || NID[11]; (guMap.get(g) || guMap.set(g, []).get(g)).push(c);
      NC.ak.forEach((ak, i) => {
        const a = c.anchors?.[ak], k = a && `${ak[0]}:${a.lat},${a.lon}`;
        if (k && !seen.has(k)) { seen.add(k); (i ? hubPts : subPts).push([toX(a.lon), toZ(a.lat)]); }
      });
    }
    for (const [gu, list] of guMap) { let sx = 0, sz = 0; for (const c of list) { sx += toX(c.anchors.home.lon); sz += toZ(c.anchors.home.lat); } guC.push([gu, sx / list.length, sz / list.length]); }
    // 아키타입별 InstancedMesh(메인, 그림자 각 DC, 창동 중거리 6+6) → 병합 지오메트리 InstancedMesh 1개(메인 1 + 그림자 1).
    // 정점 aKd(아키타입) ≠ 인스턴스 aAnim.z면 정점 셰이더 첫머리에서 반환해 그리지 않는다(본 조회 생략). 그림자는 기존과 같은 기본 깊이 재질(본 애니메이션 없음)에 같은 접기만 더한 customDepthMaterial.
    // 보이는 시민 수십 명 × 병합 정점 수천 개라 정점 비용은 작다. 속성 형식이 예상과 다르면 기존 아키타입별 경로.
    const GX = await import(/* @vite-ignore */ new URL('npc/npc-geo.js', D.baseURI).href).then(m => m.create(THREE), () => null);
    import(/* @vite-ignore */ new URL('npc/psyche.js', D.baseURI).href).then(m => m.load(D.baseURI, { rain: () => effW() === NK[26] })).then(p => { PY = p; }, () => {});
    let gs = ars.map((a, idx) => { const [g, ...rest] = Object.values(loaded[idx]); rest.forEach(x => x.dispose()); return g && GX ? GX.eyes(g) : g; });
    if (GX?.pivot && ars.length <= 16) uHP.value = Array.from({ length: 16 }, (_, i) => new THREE.Vector3(...(gs[i] ? GX.pivot(gs[i]) : [0, 0, 1])));
    const AT = ['position', 'normal', 'color', 'uv'], cap = MAX_VIS * 2;
    if (GX && gs.some(g => g) && gs.every(g => !g || AT.every(k => g.attributes[k]?.array instanceof Float32Array && !g.attributes[k].normalized))) {
      if (!gs.every(g => !g || g.index)) gs = gs.map(g => g?.index ? g.toNonIndexed() : g);
      const G = GX.merge(gs);
      const b = new THREE.Sphere(new THREE.Vector3(), 230), dm = new MeshDepthMaterial();
      dm.onBeforeCompile = sh => fold(sh, 'attribute vec3 aAnim;');
      const m = Object.assign(new THREE.InstancedMesh(G, cMat, cap), { count: 0, castShadow: true, visible: false, boundingSphere: b, customDepthMaterial: dm });
      const r = new Float32Array(cap * 3), an = new m.instanceMatrix.constructor(r, 3), c = { k: 0 };
      an.setUsage(THREE.DynamicDrawUsage); G.setAttribute(NID[10], an); m.setColorAt(0, tmpCol.setHex(0xffffff));
      const l = G.attributes.aCls ? new Float32Array(cap * 3) : null, la = l && new m.instanceMatrix.constructor(l, 3);
      if (la) { la.setUsage(THREE.DynamicDrawUsage); G.setAttribute('aLk', la); }
      merged = m; scene.add(m); // merged를 먼저: scene.add 때 미리 컴파일(zero-hitch)하므로 접기(fold)가 셰이더에 들어가 있어야 한다
      gs.forEach((g, idx) => g && (g.dispose(), slots.set(ars[idx].id, { i: idx, h: ars[idx].heightM || 1.68, g: G, m, a: an, r, b, n: 0, c, cap, l, la })));
    } else ars.forEach((a, idx) => {
      const g = gs[idx]; if (!g) return;
      const b = new THREE.Sphere(new THREE.Vector3(), 230);
      const m = Object.assign(new THREE.InstancedMesh(g, cMat, MAX_VIS), { count: 0, castShadow: true, visible: false, boundingSphere: b });
      const r = new Float32Array(MAX_VIS * 3), an = new m.instanceMatrix.constructor(r, 3);
      an.setUsage(THREE.DynamicDrawUsage); g.setAttribute(NID[10], an); m.setColorAt(0, tmpCol.setHex(0xffffff)); scene.add(m);
      slots.set(a.id, { i: idx, h: a.heightM || 1.68, g, m, a: an, r, b, n: 0, c: { k: 0 }, cap: MAX_VIS });
    });
    for (const slot of slots.values()) {
      const g = slot.g;
      if (!g.attributes.aFade) g.setAttribute('aFade', new slot.a.constructor(new Float32Array(slot.cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
      slot.fade = g.attributes.aFade;
    }
    batches.push(...new Map([...slots.values()].map(s => [s.m, s])).values());
    scene.add(ringMesh); ready = true; bump(0);
    if (st?.pos) { const t = todOf(), w = effW(); refreshActive(st.pos.x, st.pos.z, t, w); update(.016, st.pos, t, w); }
  });

  return {
    readyPromise, social, get refreshCount() { return refreshN; }, get terminalFlow() { return regTerm; }, get shelterWait() { return regShel; },
    get open() { return open; }, get nearAv() { return nearAv; }, get citizens() { return citizens; }, get rest() { return restOn; }, hide, get active() { return active; }, get crowd() { return crowd; },
    get activeGu() { return curGu; }, get quietMode() { return quietMode; }, get nearest() { return nearest; }, get ride() { return ride; },
    openDrawer, closeDrawer, interactNearest,
    setQuietMode: v => { quietMode = !!v; if (quietMode) show(bub, 0); return quietMode; },
    set pedGo(f) { pedGo = f; },
    get guests() { return guests; }, set guests(v) { guests = Array.isArray(v) ? v : []; }, set guestOnly(v) { guestOnly = !!v; }, get guestOnly() { return guestOnly; }, pool: (x, z) => poolFor(x, z, curGu)[1], get meshes() { return batches.map(s => s.m); }, stepWalk: (p, d, ar, hs) => stepWalkPhase(p, d, ar, hs),
    who: findNpc, aff: u => pAff.get(u) || 0, chatLog: u => chatMap.get(u) || [],
    chat: async (u, t) => { const n = findNpc(u), m = chatMap.get(u); if (!n) return; sel = n; t ? await sendUtterance(t) : m?.some(x => !x.o) || await sendUtterance(ui.gr, !!m?.length); },
    lm: async o => (await uxP, ux?.lm(o)),
    liveAs: async (n, q, h) => (await readyPromise, await uxP, ux?.liveAs(n, q, h)), get life() { return ux?.life; }, get regionalCrowd() { return lastRc; }, get walkNets() { return [...chunkNets.values()]; }, get rcFlows() { return { ride: regRide, metro: regMet }; },
    // [BLDG-B] console: (await __game.ensureNpc()).countInView() -> people placed, in the camera view within 120 m, and why none would show
    countInView() {
      camera.updateMatrixWorld(); const F = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), V = new THREE.Vector3();
      const all = [...active, ...crowd], cp = camera.position, vis = a => F.containsPoint(V.set(a.x, (a.y ?? 0) + 1, a.z)) && hy(a.x - cp.x, a.z - cp.z) < 120;
      const hidden = !ready ? 'not ready (models loading)' : !slots.size ? 'no citizen models' : !ride && st?.mode === 'fly' && st.pos && st.pos.y - heightAt(st.pos.x, st.pos.z) > 40 ? 'fly mode: citizens hidden' : !ride && abs(st?.car?.speed || 0) > 24 ? 'driving fast: citizens hidden' : '';
      const nets = [...chunkNets.values()].map(n => n.chs.length);
      return { lowSpec: !!isLowSpec?.(), shelters: regShel && { ...regShel.stats, waiting: regShel.waiting, pool: regShel.pool, perCall: regShel.stats.perCall.slice(-20) }, terminals: regTerm && { ...regTerm.stats, queues: regTerm.queues, pool: regTerm.pool, bays: scene.userData.tb?.length | 0 }, ktx: regKtx && { ...regKtx.stats, pool: regKtx.pool, walking: regKtx.walking, doors: scene.userData.kx?.length | 0, arrivals: (scene.userData.kxS || []).map(S => [S.name, S.arr.length]) }, metro: regMet && { ...regMet.stats, pool: regMet.pool, walking: regMet.walking, entrancesPlaced: scene.userData.mx?.length | 0 }, busRiders: regRide && { ...regRide.stats, perCall: regRide.stats.perCall.slice(-12), pool: regRide.pool, walking: regRide.walking }, inView: all.filter(vis).length, active: active.length, crowd: crowd.length, hour: +effH().toFixed(2), place: curGu, regional: lastRc, walkNets: nets.length, walkChains: nets.reduce((a, b) => a + b, 0), crowdWanted: Math.round(lastDem.reduce((a, d) => a + d, 0)), cands: lastCands, rejected: { noSpot: lastRej[0], tooNear: lastRej[1], tooFar: lastRej[2] }, minD: warmed ? 38 : 7, hidden: hidden || (!nets.some(Boolean) ? 'no walking paths here (sidewalks not built yet?)' : null) };
    }, get simH() { return ux?.life ? simClockH : null; },
    // 탈것(택시 등)이 걸린 시간만큼 깃든 시민의 일과 시계를 앞당긴다 (분). 깃들지 않았으면 아무것도 안 한다
    advClock(m) { if (ux?.life && Number.isFinite(simClockH) && m > 0) simClockH = (simClockH + m / 60) % 24; },
    startRide: x => setNav(x, 0), startSpot: x => setNav(x, 1), sendUtterance, injectTopic, stepSocialNow, update, dispose,
  };
}
