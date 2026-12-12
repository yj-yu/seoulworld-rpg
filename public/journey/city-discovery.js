// 지방 도시 도착 배너, 도시별 발견 목록, 도장 모으기 (Vite 번들 밖, 서울 밖에 처음 나갔을 때 한 번 받음)
// 판정은 city-core.js, 데이터는 city-data.js(scripts/bake-city-discovery.mjs). 도장은 localStorage 'koreaCityStamps' 에 저장.
// main.js updateHud 가 서울 밖일 때 tick(x, z)를 부르고, 퀘스트 창(J) '전국 도시' 탭이 cards()로 목록을 그린다.
import { CITY_DATA } from './city-data.js';
import { createCityCore } from './city-core.js';
import { FOOD_DATA } from './food-data.js';
import { createRailLog, unlock as reviewUnlock, buildReview, stampTotal, REVIEW_GOAL } from './review-core.js';
import { createHeroes, resolveHeroes, HEROES, STEPS, HERO_REWARD, THANKS } from './hero-core.js';
import { RAIL_DATA } from './rail-data.js';
import { createRailCore } from './rail-core.js';
import { createHopper, HOP_GOAL, HOP_REWARD, METRO_ORDER } from './hopper-core.js';
import { PHOTO_DATA } from './photo-data.js';
import { createPhotoCore } from './photo-core.js';
import { createSeasonFx, kstMonth } from './season-core.js';
import { createTripLog } from './trip-core.js';
import { MARKET_DATA } from './market-data.js';
import { createNightMarkets, TOAST_R as NM_TOAST_R, PROP_R as NM_PROP_R, DROP_R as NM_DROP_R, PICK_R as NM_PICK_R } from './night-market.js';
import { createSouvenirs } from './souvenir.js';
import { createShelf, SHELF_GOAL, SHELF_REWARD } from './shelf-core.js';
import { createTransitPass, GOAL as PASS_GOAL } from './transit-pass.js';
import { createBusRide, nextStops, rideCard } from './bus-ride-core.js';
import { createFinds, FIND_REWARD, FIND_AFTER_H, SNACKS } from './finds-core.js';
import { createPuddles, puddlesNear, segHit as pdSegHit, wetK as pdWetK, GOAL as PD_GOAL, PUDDLE_XP, RIPPLE_S as PD_RIPPLE_S, DRY_MIN as PD_DRY_MIN } from './puddle-core.js';
import { createStones, swayAt as stSwayAt, radiusOf as stRadiusOf, STONE_COVER, STONE_COL, FLAT as ST_FLAT, MAX_STONES as ST_MAX, MIN_STONES as ST_MIN, NEAR_M as ST_NEAR, FALL_S as ST_FALL_S, STONE_XP } from './stone-core.js';
import { createFire, fireSites, showAt as fwShowAt, nextIn as fwNextIn, showFor as fwShowFor, pointsAt as fwPointsAt, SHOW_S as FW_SHOW_S, SEE_R as FW_SEE_R, WATCH_R as FW_WATCH_R, SOUND_V as FW_SOUND_V, FIRE_XP } from './fire-core.js';
import { createSnow, manParts, heightCm, PARTS_PER_MAN, SNOW_COL, SNOW_XP, R_MIN as SN_R_MIN, HEAD_R as SN_HEAD_R, MELT_H } from './snow-core.js';
import { createPicnic, siteOf as pcSiteOf, slipsFor, heat as pcHeat, daytime as pcDaytime, N as PC_N, SHOW_R as PC_SHOW_R, PICNIC_XP, SLIP_PARTS, SLIP_COL } from './picnic-core.js';
import { createBusking, buskerOn, evening as bkEvening, songFor, notesBetween, midiHz, hash as bkHash, SHOW_R as BK_SHOW_R, LISTEN_R as BK_LISTEN_R, LEAVE_R as BK_LEAVE_R, BUSK_XP, BUSK_PARTS, BUSK_COL } from './busk-core.js';
import { createFishing, waterKind, FISH, FISH_KEY, FISH_XP, BITE_S as FISH_BITE_S, WATER_NAME, FLOAT_PARTS, FLOAT_COL } from './fish-core.js';
import { createKite, kiteSites, KITE_R, KITE_PARTS, KITE_COL, HOLD_S as KITE_HOLD_S, DAY_H as KITE_DAY_H, KITE_XP } from './kite-core.js';
import { createPigeons, BIRD_PARTS, BIRD_COL, PIGEON_XP, FLY_S as PG_FLY_S } from './pigeon-core.js';
import { createJegi, jegiSites, JEGI_R, WIN as JEGI_WIN, REC_XP as JEGI_XP, GOAL as JEGI_GOAL, GOAL_XP as JEGI_GOAL_XP } from './jegi-core.js';
import { createErrands, PARCELS as ERRAND_PARCELS } from './errand-core.js';
import { createCats, COATS as CAT_COATS, CAT_PARTS, CAT_REWARD } from './cat-core.js';
import { createSkips, nearWater, SKIP_KEY, REC_XP as SKIP_XP, PERIOD as SKIP_PERIOD } from './skip-core.js';
import { kstNow as nmKst } from './night-market.js';
import { QUIZ_DATA } from './quiz-data.js';
import { VIEW_DATA } from './view-data.js';
import { createViewCore } from './view-core.js';
import { VIEW_TOP } from './view-top.js';
import { drawPostcard, layout as postLayout, kstStamp, safeName } from './postcard-core.js';
import { summarize, suggest, barHtml, tier, TIERS } from './achieve-core.js';
import { METRO_DATA } from './metro-data.js';
import { createSunSpots, sunTimes, hhmm as sunHHMM } from './sun-core.js';
import { todayLines, kstYMD, NEXT_MARKET_DAYS, NEXT_FEST_DAYS } from './today-core.js';
import { createLegends, miniPoints, LEGEND_REWARD } from './legend-core.js';
import { SPOT_R } from './city-core.js';
import { POOL as WEEK_POOL, pickWeek } from './challenge-core.js';
import { NIGHT_MARKETS } from './night-market.js';
import { createWeatherMoments, WX_CITIES, WX_KINDS, WX_NEED_S, WX_REWARD } from './weather-moments.js';
import { createBites, resolveTrail, weekendNight, BITES, BITE_N, BITE_SNAP, BITE_DOWS, BITES_REWARD } from './bites-core.js';
import { SOUVENIRS } from './souvenir.js';
import { HOLD as SUN_HOLD } from './sun-core.js';
import { METROS as RADIO_METROS, COOLDOWN as RADIO_COOL } from './radio-core.js';
import { PASS_CITIES } from './transit-pass.js';
import { MIN_STOPS as TOUR_MIN, MAX_STOPS as TOUR_MAX } from './tour-core.js';
import { STAMP_R as RAIL_STAMP_R } from './rail-core.js';
import { createWeekly, isoWeek, WEEK_REWARD } from './challenge-core.js';
import { createFriendMail, MAIL_FRIENDS } from './friend-mail.js';
import { allow as toastAllow, readLevel as readToastLevel, writeLevel as writeToastLevel, LEVELS as TOAST_LEVELS } from './toast-level.js';
import { encode as saveEncode, decode as saveDecode, merge as saveMerge, applyInPlace, summary as saveSummary } from './save-code.js';
import { compose as radioCompose, createRadioGate, TRAFFIC_R as RADIO_R, DELAY as RADIO_DELAY } from './radio-core.js';
import { createTrivia, card as triviaCard, TRIVIA_CITIES, SHOW_MS as TRIVIA_MS } from './trivia-core.js';
import { createMetroCollector, REACH_M as METRO_R } from './metro-core.js';
import { buildTours, createTourCore, REACH_M as TOUR_REACH_M } from './tour-core.js';
import { createTasting, TASTE_R, TASTE_REWARD } from './taste-core.js';
import { createHaggle, nearStall, HAGGLE_XP } from './haggle-core.js';
import { scenicSpots, frame as sceneFrame, clearShot, createAlbum, SCENE_R, SCENE_REWARD } from './scenic-core.js';
import { createQuizCore, createQuizLog, N_OPT as QUIZ_N } from './quiz-core.js';
import { MAP_DATA } from './map-data.js';
import { createCinema, isMetro as cineMetro } from './cine-core.js';
import { createNightSky } from './night-sky.js';
import { createStargaze } from './stargaze-core.js';
import { CATS as MAP_CATS, LEVEL_FILL, collect as mapCollect, mapPaths, mapSvg, level as mapLevel } from './progress-map-core.js';
import { KEYS as GUIDE_KEYS, keyIs, quizPick, buildGuide, sectionHtml } from './guide-core.js';
import { FEST_DATA } from './festival-data.js';
import { createFestivalCore, kstNow, DECO_R as F_DECO_R, DROP_R as F_DROP_R, PIN_R as F_PIN_R, NEAR_FEST_M as F_NEAR_M, SITE_R as F_SITE_R, STALL_MIN as F_STALL_MIN } from './festival-core.js';
import { createMarketCore, kstDay, PROP_R, DROP_R, PICK_R as MK_PICK_R, MIN_SEGS as MK_MIN_SEGS } from './market-core.js';

export const STORE_KEY = 'koreaCityStamps';
const KIND_ICON = { r: '🚉', s: '🚉', l: '📍', p: '🌳', a: '🏘️', m: '🧺', f: '🍜' };
// 이름 목록은 이름마다 따로 된 글 조각(구분 쉼표를 따로 감쌈): 영어 화면 번역(public/i18n)이 이름 하나씩 맞추거나 로마자로 바꿈. 한 덩어리면 못 바꿈
const SEP = '<span>, </span>';
const fmtD = d => (d < 1e3 ? `${Math.round(d)}m` : `${(d / 1e3).toFixed(1)}km`);

// 보상(퀘스트 XP, 원): 새 도장마다 한 번. 25구 첫 방문(150 XP, 1,000원)과 비슷한 크기
export const REWARD = { arrive: [120, 1000], spot: [50, 500], complete: [250, 3000], food: [40, 400], foodComplete: [200, 2000], rail: [30, 300], railLine: [100, 1000], railAll: [500, 5000], photo: [40, 400], photoAll: [300, 3000], pass: [40, 400], passAll: [300, 3000], quiz: [60, 1000], view: [50, 500], viewAll: [300, 3000], metro: [10, 100], sun: [40, 400], sunAll: [300, 3000], metroLine: [200, 2000], metroCity: [300, 3000], tourStop: [20, 200], tour: [150, 1500] };
const fmtMin = m => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);

export function createCityDiscovery({ toast, toXZ, teleport, G, reward }) {
  // window.__game.traffic is a getter that returns the traffic manager (main.js G); the lazy-module context passes traffic: () => R.traffic
  const trafficNow = () => { const t = G?.traffic; return typeof t === "function" ? t() : t; };
  if (G?.cities) return G.cities; // main.js(서울 밖 첫 진입)와 퀘스트 탭이 같은 하나를 씀
  const D = document;
  // 여정 알림 정도(toast-level.js): 저절로 뜨는 알림만 거름. ambient 는 0.5 s 폴,tick 안이거나 그 안에서 걸어 둔 타이머 안일 때 1 이상.
  // 아래 setTimeout 은 걸 때의 ambient 를 기억해 실행할 때 되살림(이 함수 안 모든 타이머가 이것을 씀)
  let toastLevel = readToastLevel(), ambient = 0;
  const amb = f => (...a) => { ambient++; try { return f(...a); } finally { ambient--; } };
  const setTimeout = (fn, ms) => { const a = ambient; return globalThis.setTimeout(() => { const p = ambient; ambient = a; try { fn(); } finally { ambient = p; } }, ms); };
  const userToast = toast;
  toast = m => { if (toastAllow(toastLevel, m, ambient > 0)) userToast?.(m); };
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch {}
  const core = createCityCore(CITY_DATA, toXZ, saved, FOOD_DATA);
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(core.saved)); } catch {} };
  // 기념품 상자: 이미 도장 찍은 도시(이 기능 전에 찍은 것 포함)는 조용히 채움
  const souv = createSouvenirs(core.saved);
  // 광역시 기념품 선반(shelf-core.js): 도장 모음(사진,전망,동네 이야기 등)이 다 만들어진 뒤(동네 이야기 아래) 만듦
  let shelf = null, heroes = null;
  // 친구 엽서(아래 checkMail): 세션 시작 시각(엽서는 게임을 90초 한 뒤)
  const mail = createFriendMail(core.saved), mailT0 = Date.now();
  if (Object.keys(core.saved.cities).map(id => souv.grant(id)).some(Boolean)) save();

  const css = D.createElement('style');
  css.textContent = `#city-banner{position:fixed;left:50%;top:14%;transform:translate(-50%,-8px);z-index:40;pointer-events:none;text-align:center;color:#fff;opacity:0;transition:opacity .6s,transform .6s;text-shadow:0 2px 8px #000a;font-family:inherit;padding:10px 20px 12px;border-radius:16px;background:rgba(10,16,28,.7)}
#city-banner.on{opacity:1;transform:translate(-50%,0)}
#city-banner .cb-sub{font-size:13px;letter-spacing:.3em;opacity:.85}
#city-banner .cb-name{font-size:44px;font-weight:800;margin:2px 0 4px;letter-spacing:.08em}
#city-banner .cb-line{width:220px;height:2px;margin:0 auto 8px;background:linear-gradient(90deg,#fff0,#ffd36b,#fff0)}
#city-banner .cb-meta{font-size:13px;opacity:.95}
#city-banner .cb-list{margin-top:8px;font-size:12px;line-height:1.6;opacity:.9}
#city-banner .cb-list s{opacity:.82}
body.cb-on #ui-coach.open{opacity:0;pointer-events:none;transition:opacity .25s}
body.cb-on #toast{top:var(--cb-toast,calc(14% + 240px))!important}
#city-banner .cb-blurb{max-width:420px;margin:6px auto 0;font-size:12px;line-height:1.5;opacity:.9}
#rail-card{position:fixed;left:16px;top:36%;z-index:40;pointer-events:none;padding:10px 14px;border-radius:12px;background:rgba(10,16,28,.78);border:1px solid rgba(255,255,255,.18);color:#fff;font-size:13px;line-height:1.55;opacity:0;transform:translateX(-10px);transition:opacity .5s,transform .5s;max-width:280px}
#rail-card.on{opacity:1;transform:none}
#rail-card b{font-size:15px}
#rail-card .rc-est{font-size:12px;opacity:.8}
#photo-frame{position:fixed;inset:7% 6%;z-index:31;pointer-events:none;display:none;color:#fff;text-shadow:0 1px 6px #000c;font-family:inherit}
body.photo-mode #photo-frame.on{display:block}
body.photo-mode > #photo-frame:not(#c):not(#ui-photo):not(#mb-root):not(#ui-menu):not(#toast):not(#koop-share){visibility:visible!important}
#photo-frame i{position:absolute;width:38px;height:38px;border:0 solid #fffd}
#photo-frame i:nth-child(1){left:0;top:0;border-width:3px 0 0 3px}#photo-frame i:nth-child(2){right:0;top:0;border-width:3px 3px 0 0}
#photo-frame i:nth-child(3){left:0;bottom:0;border-width:0 0 3px 3px}#photo-frame i:nth-child(4){right:0;bottom:0;border-width:0 3px 3px 0}
#photo-frame .pf-t{position:absolute;left:50%;top:10px;transform:translateX(-50%);font-size:15px;font-weight:800;letter-spacing:.04em;white-space:nowrap;padding:2px 10px;border-radius:8px;background:rgba(10,16,28,.66)}
#photo-frame .pf-h{position:absolute;left:50%;top:38px;transform:translateX(-50%);font-size:12px;white-space:nowrap;padding:1px 9px;border-radius:8px;background:rgba(10,16,28,.66)}
@media (max-width:600px),(max-height:500px){#city-banner{top:9%;width:86vw}#city-banner .cb-name{font-size:30px}#city-banner .cb-list{font-size:12px;line-height:1.45}}
body.ui-z #city-banner{scale:var(--uiz);transform-origin:50% 0}body.ui-z #rail-card{scale:var(--uiz);transform-origin:0 50%}
body.ui-z #photo-frame .pf-t,body.ui-z #photo-frame .pf-h{scale:var(--uiz);transform-origin:50% 0}
#city-cine{position:fixed;inset:0;z-index:30;pointer-events:none;opacity:0;transition:opacity .5s;color:#fff;font-family:inherit}
#city-cine.on{opacity:1}
#city-cine::before,#city-cine::after{content:'';position:absolute;left:0;right:0;height:9vh;background:#000;transition:transform .6s}
#city-cine::before{top:0;transform:translateY(-100%)}#city-cine::after{bottom:0;transform:translateY(100%)}
#city-cine.on.move::before,#city-cine.on.move::after{transform:none}
#city-cine .cc-box{position:absolute;left:50%;bottom:14vh;transform:translateX(-50%);text-align:center;text-shadow:0 2px 10px #000d;white-space:nowrap}
#city-cine .cc-sub{font-size:14px;letter-spacing:.3em;opacity:.9}
#city-cine .cc-name{font-size:52px;font-weight:900;letter-spacing:.12em;line-height:1.15}
#city-cine .cc-line{width:120px;height:2px;margin:6px auto;background:#ffd36b}
#city-cine .cc-skip{font-size:12px;opacity:.75;margin-top:4px}
@media (max-width:600px),(max-height:500px){#city-cine .cc-name{font-size:34px}#city-cine .cc-box{bottom:12vh}}
body.ui-z #city-cine .cc-box{scale:var(--uiz);transform-origin:50% 100%}
@media (prefers-reduced-motion:reduce){#city-banner,#rail-card{transition:opacity .2s}#city-cine,#city-cine::before,#city-cine::after{transition:none}}`;
  D.head.appendChild(css);
  const el = Object.assign(D.createElement('div'), { id: 'city-banner' });
  el.setAttribute('aria-live', 'polite'); el.setAttribute?.('role', 'status'); el.setAttribute?.('aria-atomic', 'true');
  D.body.appendChild(el);
  // 여정 알림이 거의 다 지나가는 번들 알림 칸(#toast)에 화면 읽기 알림 표시가 없으면 붙임(정중히 읽기만, 모양 그대로)
  try { const tEl = D.getElementById?.('toast'); if (tEl && !tEl.getAttribute?.('aria-live')) { tEl.setAttribute('role', 'status'); tEl.setAttribute('aria-live', 'polite'); } } catch {}
  // 철도 여행 카드(순간이동이 KTX,SRT 역에 내릴 때)와 철도 여행자 도장. 도장은 같은 저장 객체의 .rail
  const rail = createRailCore(RAIL_DATA, toXZ, core.saved);
  // 광역시 기차 순례(hopper-core.js): 하루(한국 시간 날짜) 안에 기차 여행으로 광역시 HOP_GOAL 곳, J 창 카드(hopperCard)
  const hopper = createHopper(core.saved, rail);
  const card = Object.assign(D.createElement('div'), { id: 'rail-card' });
  card.setAttribute('aria-live', 'polite'); card.setAttribute?.('role', 'status');
  D.body.appendChild(card);
  let cardT = 0, seenTp = null;
  function railCard(t, ev) {
    // 이름,시간은 따로 감싸 영어 화면 번역이 조각마다 맞게
    card.innerHTML = `<b>🚄 ${t.line}</b><br><span>${t.from}</span> → <span>${t.to}</span><br><span>${t.min ? `약 ${fmtMin(t.min)}` : '시간 정보 없음'}</span> <span class="rc-est">(추정, 기다림 포함)</span>`
      + (ev.stamped.length ? `<br>🎫 철도 여행자 도장 ${rail.progress().got}/${rail.progress().n}` : '');
    card.classList.add('on'); clearTimeout(cardT); cardT = setTimeout(() => card.classList.remove('on'), 6500);
  }
  // 순간이동 직후(5초 안) 출발점이 st.tpFrom 에 있음(main.js teleport). 도장은 걸어서 와도 찍힘
  function checkRail(x, z) {
    const tp = G?.st?.tpFrom, R = REWARD;
    let t = null;
    if (tp && tp !== seenTp) { seenTp = tp; if (!(tp[2] < performance.now() - 5e3)) t = rail.trip(tp[0], tp[1], x, z); }
    const ev = rail.stamp(x, z);
    if (t) {
      railCard(t, ev); hopTrip(t, tp);
      const a = rail.stations.find(s => s.name === t.from), b = rail.stations.find(s => s.name === t.to);
      if (a && b) { railLog.add(Math.hypot(a.x - b.x, a.z - b.z) / 1e3); save(); }
    }
    else for (const s of ev.stamped) toast?.(`🚄 철도 여행자 도장: ${s.name} (${rail.progress().got}/${rail.progress().n}) +${R.rail[0]} XP`);
    for (const l of ev.lines) setTimeout(() => toast?.(`🚆 ${l.name} 모든 역 도장! +${R.railLine[0]} XP`), 2200);
    if (ev.complete) setTimeout(() => show(`<div class="cb-name">🏆 철도 여행자</div><div class="cb-line"></div><div class="cb-meta">KTX,SRT 주요 역 ${rail.stations.length}곳 도장 완성 +${R.railAll[0]} XP, ${R.railAll[1].toLocaleString()}원</div>`), 4400);
    const n = ev.stamped.length, nl = ev.lines.length, na = +ev.complete;
    const xp = n * R.rail[0] + nl * R.railLine[0] + na * R.railAll[0], won = n * R.rail[1] + nl * R.railLine[1] + na * R.railAll[1];
    if (xp) { try { reward?.(xp, won); } catch {} save(); }
    return t;
  }
  // 서울 안(updateHud 가 tick 을 안 부름)에서도 역 도장과 순간이동을 보려고 0.5초마다 위치를 봄(모듈을 받은 뒤부터). tick 과 겹쳐도 도장,카드는 한 번만
  // 사진 명소(광역시 전망대, 언덕 위 공원): 가까이 오면 한 번 알려 주고, 사진 모드(F2, public/ui/menu.js 의 body.photo-mode)로 그 자리에서 보면 사진 도장 + 구도 틀.
  // 틀은 화면 위에만 그려져 저장되는 PNG(캔버스만 찍음)에는 안 들어감. 도장은 같은 저장 객체의 .photo
  const photo = createPhotoCore(PHOTO_DATA, toXZ, core.saved);
  const frame = Object.assign(D.createElement('div'), { id: 'photo-frame' });
  D.body.appendChild(frame);
  let nearId = null, frameKey = '';
  function checkPhoto(x, z) {
    const pm = !!D.body?.classList?.contains?.('photo-mode'), s = photo.near(x, z), R = REWARD;
    if (s && s.id !== nearId && !photo.saved[s.id] && !pm) toast?.(`📸 사진 명소 ${s.name}: F2 사진 모드로 둘러보면 사진 도장`);
    nearId = s ? s.id : null;
    const ev = photo.shoot(x, z, pm);
    if (ev.stamped) {
      const { got, n } = photo.progress();
      toast?.(`📸 사진 도장: ${ev.stamped.name} (${got}/${n}) +${R.photo[0]} XP`);
      if (ev.complete) setTimeout(() => toast?.(`🏆 사진 명소 ${n}곳 모두 찍음! +${R.photoAll[0]} XP, ${R.photoAll[1].toLocaleString()}원`), 2400);
      try { reward?.(R.photo[0] + (ev.complete ? R.photoAll[0] : 0), R.photo[1] + (ev.complete ? R.photoAll[1] : 0)); } catch {}
      save();
    }
    // 이름은 따로 감싸 영어 화면 번역이 맞게
    const key = s ? s.id + (photo.saved[s.id] ? '1' : '0') : '';
    if (key !== frameKey) {
      frameKey = key;
      if (s) frame.innerHTML = `<i></i><i></i><i></i><i></i><div class="pf-t">📸 <span>${CITY_NAME[s.city] || s.city}</span> <span>${s.name}</span></div><div class="pf-h">${photo.saved[s.id] ? `✅ 사진 도장 ${photo.progress().got}/${photo.progress().n}` : '사진 명소'}</div>`;
    }
    frame.classList[s && pm ? 'add' : 'remove']('on');
    return ev;
  }
  const CITY_NAME = Object.fromEntries(core.cities.map(c => [c.id, c.name]));
  // 퀘스트 창 '전국 도시' 탭의 사진 명소 카드 하나: 명소 목록, '다음 명소로'는 가장 가까운 미도장 명소로 순간이동
  function photoCards(x, z) {
    const { got, n } = photo.progress(), nx = photo.next(x, z);
    return [{
      got: got === n, title: `${got === n ? '🏆' : '📸'} 사진 명소 (${got}/${n})`,
      desc: photo.spots.map(s => `${photo.saved[s.id] ? '✅' : '⬜'} <span>${CITY_NAME[s.city] || s.city}</span> <span>${s.name}</span>`).join(SEP) + '<br>명소에서 F2 사진 모드로 둘러보면 도장',
      go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
    }];
  }
  // 계절 날씨 연출(season-core.js): 지금 있는 도시, KST 달, 하루 때(env.tod)로 날씨 모드를 잠깐 빌림. 날씨 모듈이 실제로 받아진 뒤에만(대역은 root 가 없음):
  // 대역에 setWeather 를 부르면 모드를 못 읽어 되돌릴 수 없음
  const season = createSeasonFx();
  function checkSeason(x, z, now = Date.now()) {
    // 실황(그 자리의 실제 날씨, src/weather.js liveData.live)을 받았으면 계절 느낌으로 덮지 않는다: 강원에 눈이 안 오는데 눈을 내리거나,
    // 빌린 모드 때문에 실황이 바뀐 날씨를 못 넣는 일이 없게. 이미 빌렸으면 돌려준다
    if (G?.weather?.liveData?.live) { if (season.active) season.release(G.weather); return { applied: null, restored: false }; }
    const W = G?.weather?.root ? G.weather : null, c = core.cityAt(x, z);
    const ev = season.step(c?.id || null, kstMonth(now), G?.env?.tod, W);
    // 도착 순간의 순간이동 알림이 덮지 않게 조금 뒤에
    if (ev.applied) { const r = ev.applied; setTimeout(() => toast?.(`${r.icon} ${c.name}: ${r.label} (계절 연출)`), 2600); }
    return ev;
  }
  // 도시 사이 이동 거리(trip-core.js, 직선 추정): 자리 = 도시 id, 서울(시청에서 16 km 안, 근사) 'seoul', 그 밖 null.
  // 모듈은 서울 밖에 처음 나갔을 때 받으므로, 막 순간이동했으면 그 출발점(main.js st.tpFrom)을 첫 자리로 삼음
  const SEOUL_R = 16e3;
  const ctxAt = (x, z) => core.cityAt(x, z)?.id || (Math.hypot(x, z) < SEOUL_R ? 'seoul' : null);
  const trips = createTripLog(core.saved);
  // 여행 돌아보기(review-core.js)용 기차 거리: 기차 여행 한 번마다 출발역과 도착역 사이 직선 거리
  const railLog = createRailLog(core.saved);
  { const tp = G?.st?.tpFrom; if (tp && !(tp[2] < performance.now() - 5e3)) trips.seed(tp[0], tp[1], ctxAt(tp[0], tp[1])); }
  function checkTrip(x, z) { const leg = trips.step(x, z, ctxAt(x, z)); if (leg) save(); return leg; }
  // 지역 교통 패스(transit-pass.js): 광역시에서 버스를 타고(B 키 승차, traffic.riding) 300 m 넘게 가면 그 도시 칸 도장, 6곳 중 5곳이면 완성
  const pass = createTransitPass(core.saved);
  function checkPass(x, z, now = Date.now()) {
    let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const ev = pass.step(x, z, rd, core.cityAt(x, z)?.id || null, now), R = REWARD;
    if (!ev) return null;
    toast?.(`🚌 교통 패스 도장: ${CITY_NAME[ev.city] || ev.city} (${ev.got}/${PASS_GOAL}) +${R.pass[0]} XP`);
    if (ev.complete) setTimeout(() => toast?.(`🏆 교통 패스 완성! +${R.passAll[0]} XP, ${R.passAll[1].toLocaleString()}원`), 2400);
    try { reward?.(R.pass[0] + (ev.complete ? R.passAll[0] : 0), R.pass[1] + (ev.complete ? R.passAll[1] : 0)); } catch {}
    save();
    return ev;
  }
  // 지방 버스 타기 칸(bus-ride-core.js): 광역시 시내버스를 타는 동안 다음 정류장 3곳(일반 지명, 남은 거리)과 교통카드 '요금 냄' 도장.
  // 저절로 뜨는 알림이 아니라 탄 동안의 안내라 알림 '끔'일 때만 숨김. 글이 바뀔 때만 다시 그림
  const busRide = createBusRide(core.saved), busBox = D.createElement('div');
  busBox.id = 'journey-bus';
  busBox.setAttribute?.('role', 'status'); busBox.setAttribute?.('aria-live', 'polite');
  const bcss = D.createElement('style');
  bcss.textContent = '#journey-bus{position:fixed;left:16px;bottom:220px;z-index:39;max-width:min(300px,78vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.84);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-bus.on{opacity:1;transform:none}#journey-bus small{opacity:.75}#journey-bus .st{display:inline-block;margin-top:4px;padding:1px 7px;border:2px solid #f6c344;border-radius:6px;color:#f6c344;font-weight:700;font-size:12px;transform:rotate(-3deg)}';
  D.head?.appendChild?.(bcss); D.body?.appendChild?.(busBox);
  let busSig = '';
  function checkBus(x, z, now = Date.now()) {
    let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const ev = busRide.step(rd, core.cityAt(x, z)?.id || null, now);
    if (ev.boarded) save();
    if (!ev.ride || toastLevel === 'off') { if (busSig) { busSig = ''; busBox.classList.remove('on'); } return null; }
    const c = rideCard(ev.ride, nextStops(rd), ev.ride.city);
    const html = `<b>${esc(c.title)}</b>` + (c.sub ? ` <small>${esc(c.sub)}</small>` : '')
      + (c.stops.length ? '<div><small>다음 정류장</small></div>' + c.stops.map(t => `<div>${t.icon} <span>${esc(t.name)}</span> <small>${fmtD(t.d)}</small></div>`).join('') : '<div><small>노선 정류장 정보 없음</small></div>')
      + `<div class="st">${esc(c.stamp)}</div>`;
    if (html !== busSig) { busSig = html; busBox.innerHTML = html; }
    busBox.classList.add('on');
    return c;
  }
  // 물수제비(skip-core.js): 물가를 걸을 때(발밑은 땅, 둘레 10 m 안에 물) 작은 칸에 안내와 단추. Shift+K(또는 단추) 한 번에 힘 막대(CSS 로 오르내림),
  // 한 번 더에 돌을 놓음. 결과는 칸에(3초), 자리 최고 기록을 새로 세우면 '+XP' 알림. 키는 물가에서만 잡음. 알림 '끔'이면 칸도 없음. 그리기 0
  const skip = createSkips(core.saved), skBox = D.createElement('div');
  skBox.id = 'journey-skip';
  const skcss = D.createElement('style');
  skcss.textContent = `#journey-skip{position:fixed;right:16px;bottom:220px;z-index:39;max-width:min(240px,70vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.84);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-skip.on{opacity:1;transform:none;pointer-events:auto}#journey-skip button{margin-top:4px;padding:3px 10px;border:0;border-radius:8px;background:#2f6fd1;color:#fff;font:inherit;cursor:pointer}#journey-skip .bar{height:8px;margin-top:4px;border-radius:4px;background:rgba(255,255,255,.18);overflow:hidden}#journey-skip .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#7dd3fc,#facc15);animation:jsk ${SKIP_PERIOD}s linear infinite}@keyframes jsk{0%{width:0}50%{width:100%}100%{width:0}}`;
  D.head?.appendChild?.(skcss); D.body?.appendChild?.(skBox);
  let skOn = false, skSig = '', skMsg = null, skMsgT = 0;
  const skPlace = (x, z) => core.cityAt(x, z)?.id || (Math.hypot(x, z) < SEOUL_R ? 'seoul' : 'elsewhere');
  const skName = id => (id === 'seoul' ? '서울' : id === 'elsewhere' ? '그 밖의 물가' : CITY_NAME[id] || id);
  const skNear = (x, z) => {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    if (!st || (st.mode !== 'walk' && st.mode !== 'run') || rd || !G?.coverAt || toastLevel === 'off') return false;
    try { return nearWater((a, b) => G.coverAt(a, b) === 3, x, z); } catch { return false; }
  };
  const skClaim = e => e?.type !== 'keyup' && keyIs(SKIP_KEY, e) && !/^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '');
  const skKd = e => {
    if (!keyIs(SKIP_KEY, e)) return;
    const ae = D.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    e.preventDefault?.(); e.stopImmediatePropagation?.();
    if (!e.repeat) skipNow();
  };
  function skDraw(now) {
    const p = skPlace(G?.st?.pos?.x ?? 0, G?.st?.pos?.z ?? 0), b = skip.best(p), w = skip.winding(now);
    const head = `<b>🪨 물수제비</b>` + (b ? ` <small>이곳 최고 ${b}번</small>` : '');
    const body = skMsg && now < skMsgT ? `<div>${skMsg}</div>`
      : w != null ? `<div><small>한 번 더 누르면 놓기</small></div><div class="bar"><i></i></div>`
      : `<div><small>${SKIP_KEY.label} 로 돌 던지기</small></div>`;
    const html = head + body + `<button type="button" data-skip="1">🪨 ${w != null ? '놓기' : '던지기'}</button>`;
    if (html !== skSig) { skSig = html; skBox.innerHTML = html; }
  }
  skBox.addEventListener?.('click', e => { if (e?.target?.closest?.('[data-skip]') || e?.target?.dataset?.skip) skipNow(); });
  function checkSkip(x, z, now = Date.now()) {
    const near = skNear(x, z);
    if (near !== skOn) {
      skOn = near; globalThis[near ? 'addEventListener' : 'removeEventListener']?.('keydown', skKd, true);
      // 본 게임 키 처리기에도 '맡은 키'로 알림(src/key-claims.js): Shift+K 는 본래 아바타 꾸미기라, window 에 바로 온 키도 물가에선 물수제비만
      const KC = (globalThis.__keyClaims ||= new Set()); if (near) KC.add(skClaim); else KC.delete(skClaim);
      if (!near) { skip.cancel(); skSig = ''; skMsg = null; skBox.classList.remove('on'); }
    }
    if (near) { skDraw(now); skBox.classList.add('on'); }
    return near;
  }
  function skipNow(x = G?.st?.pos?.x, z = G?.st?.pos?.z, now = Date.now()) {
    if (!Number.isFinite(x) || !skNear(x, z)) return null;
    let wx = null; try { wx = G?.weather?.mode ?? null; } catch {}
    const place = skPlace(x, z), ev = skip.press(place, now, wx === 'rain' || wx === 'snow' ? 1 : 0);
    if (!ev.wind) {
      skMsg = ev.n ? `<span>🪨 ${ev.n}번 튀었어요!</span>` + (ev.rec && ev.prev ? ' <small>(새 기록)</small>' : '') : '💦 퐁당! <small>막대가 꼭대기일 때 놓아 보세요</small>';
      skMsgT = now + 3000;
      if (ev.rec) { toast?.(`🪨 ${skName(place)} 물수제비 새 기록: ${ev.n}번 +${SKIP_XP} XP`); try { reward?.(SKIP_XP, 0); } catch {} }
      save();
    } else skMsg = null;
    skDraw(now); skBox.classList.add('on');
    return ev;
  }
  function skipCard() {
    const P = skip.places(), top = P[0]?.[1] || 0;
    return {
      got: top >= 10, title: `${top >= 10 ? '🏆' : '🪨'} 물수제비 (최고 ${top}번)`,
      desc: (P.length ? P.map(([k, n]) => `🌊 <span>${skName(k)}</span> <small>최고 ${n}번</small>`).join(SEP) + '<br>' : '')
        + `<small><span>강가나 바닷가를 걸을 때 ${SKIP_KEY.label} 두 번: 막대가 꼭대기일 때 놓으면 많이 튀어요</span> <span>(10번 넘기면 완성)</span></small>`,
    };
  }
  // 길고양이(cat-core.js): 지방 도시 길을 걸으면 가끔 둘레 7~11 m 빈 땅(차도,물,건물,비탈 아님)에 고양이 한 마리(상자 8개 InstancedMesh 1개, 그리기 1번,
  // 있는 동안만). 천천히 다가가면 친해져 털 무늬 도감(처음이면 +XP 알림), 뛰어서 다가가면 달아남. 안내는 왼쪽 아래 작은 칸(버스 칸 자리: 버스를 탄 동안엔 고양이 없음).
  // 알림 '끔'이면 고양이도 칸도 없음
  const cats = createCats(core.saved), ctBox = D.createElement('div');
  ctBox.id = 'journey-cat';
  ctBox.setAttribute?.('role', 'status');
  const ctcss = D.createElement('style');
  ctcss.textContent = '#journey-cat{position:fixed;left:16px;bottom:220px;z-index:39;max-width:min(280px,76vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.84);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-cat.on{opacity:1;transform:none}';
  D.head?.appendChild?.(ctcss); D.body?.appendChild?.(ctBox);
  let ctMesh = null, ctPrev = null, ctSig = '', ctMsg = null, ctMsgT = 0;
  const ctGround = (x, z) => G.heightAt?.(x, z) ?? 0;
  function ctOk(px, pz) {
    const C = G?.streamer?.collider, y0 = ctGround(px, pz);
    return (x, z) => {
      try {
        if (C?.kindAt && C.kindAt(x, z) === 1) return false;
        if (G.coverAt && G.coverAt(x, z) === 3) return false;
        const y = ctGround(x, z);
        if (C?.roofAt && C.roofAt(x, z, Infinity) > y + .3) return false;
        return Math.abs(y - y0) < 1.5;
      } catch { return false; }
    };
  }
  function ctDrop() {
    if (!ctMesh) return;
    G?.scene?.remove?.(ctMesh); ctMesh.geometry?.dispose?.(); ctMesh.material?.dispose?.(); ctMesh.dispose?.(); ctMesh = null;
  }
  function ctBuild(c) {
    ctDrop();
    const T = G?.THREE; if (!T || !G?.scene) return;
    const im = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9 }), CAT_PARTS.length);
    im.name = 'journey-cat'; im.frustumCulled = false;
    const dm = new T.Object3D(), col = new T.Color(), y = ctGround(c.x, c.z), cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    CAT_PARTS.forEach(([w, h, l, ox, oy, oz, k], i) => {
      dm.position.set(c.x + ox * cs + oz * sn, y + oy, c.z - ox * sn + oz * cs); dm.rotation.set(0, c.yaw, 0); dm.scale.set(w, h, l); dm.updateMatrix();
      im.setMatrixAt(i, dm.matrix); im.setColorAt(i, col.setHex(c.coat[k]));
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    G.scene.add(im); ctMesh = im;
  }
  function ctDraw(x, z, now) {
    const c = cats.cat;
    let html = '';
    if (ctMsg && now < ctMsgT) html = ctMsg;
    else if (c && c.petAt == null) html = `<b>🐈 길고양이: ${c.coat.name}</b><div><small>천천히 걸어서 다가가 보세요</small> <small>${fmtD(Math.hypot(c.x - x, c.z - z))}</small></div>`;
    if (html !== ctSig) { ctSig = html; ctBox.innerHTML = html; }
    ctBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkCats(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const dt = ctPrev ? (now - ctPrev.t) / 1000 : 0, speed = dt > 0 && dt < 3 ? Math.hypot(x - ctPrev.x, z - ctPrev.z) / dt : 0;
    ctPrev = { x, z, t: now };
    const city = onFoot ? core.cityAt(x, z) : null;
    const ev = cats.step({ city: city?.id || null, x, z, speed, onFoot, now, ok: ctOk(x, z) });
    if (ev?.type === 'spawn') ctBuild(ev.cat);
    else if (ev?.type === 'gone') ctDrop();
    else if (ev?.type === 'spook') { ctDrop(); ctMsg = `<b>🐈 ${ev.cat.coat.name}</b><div><small>놀라서 달아났어요. 다음엔 천천히 걸어서 다가가 보세요</small></div>`; ctMsgT = now + 4000; }
    else if (ev?.type === 'pet') {
      const c = ev.cat, cn = core.cityAt(c.x, c.z)?.name || c.city;
      ctMsg = `<b>🐈 ${c.coat.name}</b><div><small>골골골 소리를 내며 머리를 비볐어요</small></div>`; ctMsgT = now + 4000;
      if (ev.first) {
        toast?.(`🐈 ${cn} 골목에서 ${c.coat.name}와 친해졌어요 (고양이 도감 ${ev.got}/${ev.n}) +${CAT_REWARD.coat[0]} XP`);
        if (ev.all) setTimeout(() => toast?.(`🏆 고양이 도감 ${ev.n}가지 모두! +${CAT_REWARD.all[0]} XP, ${CAT_REWARD.all[1].toLocaleString()}원`), 2400);
        try { reward?.(CAT_REWARD.coat[0] + (ev.all ? CAT_REWARD.all[0] : 0), CAT_REWARD.coat[1] + (ev.all ? CAT_REWARD.all[1] : 0)); } catch {}
      }
      save();
    }
    if (!onFoot && cats.cat) { cats.clear(); ctDrop(); }
    ctDraw(x, z, now);
    return ev;
  }
  function catsCard() {
    const p = cats.progress(), C = cats.saved.cities, met = Object.keys(C).filter(k => Number.isInteger(C[k]) && C[k] > 0);
    return {
      got: p.done, title: `${p.done ? '🏆' : '🐈'} 고양이 도감 (${p.got}/${p.n})`,
      desc: CAT_COATS.map(c => `${cats.met(c.id) ? '✅' : '⬜'} <span>${c.name}</span>`).join(SEP)
        + (met.length ? `<br><small>만난 도시</small> ` + met.map(k => `<span>${CITY_NAME[k] || k}</span> <small>${C[k]}</small>`).join(SEP) : '')
        + `<br><small><span>지방 도시 골목을 걷다 보면 가끔 길고양이가 앉아 있어요</span> <span>(뛰면 달아나요)</span></small>`,
    };
  }
  // 시장 심부름 배달(errand-core.js): 광역시 전통시장 안을 걸으면 오른쪽 아래 칸에 가게 주인의 부탁(같은 도시 다른 곳까지 꾸러미, 제한 시간).
  // Shift+O(또는 단추)로 맡으면 지도 목적지를 빌려 씀(다른 모듈처럼 앞 목적지를 기억했다 돌려줌). 닿으면 '+XP' 알림, 늦거나 순간이동하면 칸에만 알림.
  // 키는 칸이 떠 있을 때만 잡음. 알림 '끔'이면 부탁도 칸도 없음(맡은 일은 계속). 그리기 0
  const ER_KEY = { label: 'Shift+O', code: 'KeyO', shift: true };
  const erPlaces = {};
  for (const fc of FOOD_DATA.cities || []) {
    const cc = (CITY_DATA.cities || []).find(c => c.id === fc.id), pt = ([n, , la, lo]) => { const [x, z] = toXZ(la, lo); return [x, z, n]; };
    erPlaces[fc.id] = { markets: fc.spots.filter(t => t[1] === 'm').map(pt), dests: [...(cc?.spots || []), ...fc.spots].map(pt) };
  }
  const errands = createErrands(core.saved, erPlaces), erBox = D.createElement('div');
  erBox.id = 'journey-errand';
  const ercss = D.createElement('style');
  ercss.textContent = '#journey-errand{position:fixed;right:16px;bottom:300px;z-index:39;max-width:min(260px,72vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.84);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-errand.on{opacity:1;transform:none;pointer-events:auto}#journey-errand button{margin-top:4px;padding:3px 10px;border:0;border-radius:8px;background:#2f6fd1;color:#fff;font:inherit;cursor:pointer}';
  D.head?.appendChild?.(ercss); D.body?.appendChild?.(erBox);
  let erOffer = null, erKeyOn = false, erSig = '', erMsg = null, erMsgT = 0, erD = null, erPrev = null;
  const mmss = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.floor(s)) % 60).padStart(2, '0')}`;
  const erUnmark = () => { const m = G?.map; if (m && erD && m.dest === erD) m.dest = erPrev || null; erD = erPrev = null; };
  const erMark = j => { const m = G?.map; if (!m) return; if (!erD || m.dest !== erD) erPrev = m.dest || null; m.dest = erD = { x: j.x, z: j.z, label: j.to }; };
  const erClaim = e => e?.type !== 'keyup' && keyIs(ER_KEY, e) && !/^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '');
  const erKd = e => {
    if (!keyIs(ER_KEY, e)) return;
    const ae = D.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    e.preventDefault?.();
    if (!e.repeat) errandNow();
  };
  erBox.addEventListener?.('click', e => { if (e?.target?.closest?.('[data-errand]') || e?.target?.dataset?.errand) errandNow(); });
  function erDraw(x, z, now) {
    const j = errands.job, o = erOffer;
    let html = '';
    if (erMsg && now < erMsgT) html = erMsg;
    else if (j) html = `<b>📦 배달 중: ${j.parcel.icon} <span>${j.parcel.name}</span></b><div>📍 <span>${j.to}</span> <small>${fmtD(Math.hypot(j.x - x, j.z - z))}</small></div><div><small>남은 시간 ${mmss((j.until - now) / 1000)}</small></div><button type="button" data-errand="1">✋ 그만두기</button>`;
    else if (o) html = `<b>📦 <span>${o.from}</span> 심부름</b><div>${o.parcel.icon} <span>${o.parcel.name}</span> ➡️ <span>${o.to}</span> <small>${fmtD(o.d)}</small></div><div><small>${Math.ceil(o.limit / 60)}분 안에 가져다주면 +${o.xp} XP</small></div><div><small>${ER_KEY.label} 로 맡기</small></div><button type="button" data-errand="1">📦 맡기</button>`;
    if (html !== erSig) { erSig = html; erBox.innerHTML = html; }
    erBox.classList[html ? 'add' : 'remove']('on');
    const want = !!(j || o);
    // O 는 본 게임 키(커뮤니티 창, streamer-shaders.json ui.kMap): 칸이 떠 있는 동안 Shift+O 를 '맡은 키'로 올려 본 게임 처리기가 건너뛰게 함
    // (src/key-claims.js). 처리기는 버블 단계: 맛보기,흥정의 capture 키와 겹치지 않음
    if (want !== erKeyOn) {
      erKeyOn = want; globalThis[want ? 'addEventListener' : 'removeEventListener']?.('keydown', erKd);
      const KC = (globalThis.__keyClaims ||= new Set()); if (want) KC.add(erClaim); else KC.delete(erClaim);
    }
  }
  function checkErrand(x, z, now = Date.now()) {
    const st = G?.st, fly = st?.mode === 'fly', ev = errands.step({ x, z, fly, now });
    if (ev?.type === 'done') {
      const j = ev.job; erUnmark();
      toast?.(`📦 심부름 완료: ${j.to}에 ${j.parcel.name} 배달 (${ev.left}초 남김) +${j.xp} XP, ${j.won.toLocaleString()}원`);
      try { reward?.(j.xp, j.won); } catch {}
      erMsg = `<b>📦 고마워요!</b><div><small>가게 주인이 기뻐해요</small></div>`; erMsgT = now + 4000;
      save();
    } else if (ev?.type === 'late') { erUnmark(); erMsg = `<b>⌛ 시간이 지났어요</b><div><small>꾸러미는 시장으로 돌아갔어요</small></div>`; erMsgT = now + 5000; }
    else if (ev?.type === 'lost') { erUnmark(); erMsg = `<b>🌀 순간이동했어요</b><div><small>꾸러미는 시장으로 돌아갔어요</small></div>`; erMsgT = now + 5000; }
    let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    erOffer = onFoot ? errands.offer(core.cityAt(x, z)?.id || null, x, z, kstDay(now).key) : null;
    erDraw(x, z, now);
    return ev;
  }
  // 맡기, 또는 맡은 일 그만두기
  function errandNow(x = G?.st?.pos?.x, z = G?.st?.pos?.z, now = Date.now()) {
    if (errands.job) { errands.cancel(); erUnmark(); erMsg = '<b>✋ 심부름을 그만뒀어요</b>'; erMsgT = now + 3000; erDraw(x, z, now); return null; }
    if (!erOffer) return null;
    const j = errands.accept(erOffer, now, kstDay(now).key);
    erOffer = null; erMark(j); save(); erDraw(x, z, now);
    return j;
  }
  function errandCard() {
    const S = errands.saved, met = errands.cities(), all = Object.keys(erPlaces);
    return {
      got: met.length >= all.length, title: `${met.length >= all.length ? '🏆' : '📦'} 시장 심부름 (도시 ${met.length}/${all.length})`,
      desc: all.map(k => `${S.cities[k] ? '✅' : '⬜'} <span>${CITY_NAME[k] || k}</span>${S.cities[k] ? ` <small>${S.cities[k]}번 배달</small>` : ''}`).join(SEP)
        + `<br><small><span>광역시 전통시장 안을 걸으면 가게 주인이 작은 배달을 부탁해요</span> <span>(시장마다 하루 한 번)</span></small>`,
    };
  }
  // 제기차기(jegi-core.js): 지방 도시 명소,공원,번화가(city-data l, p, a) 120 m 안을 걸으면 오른쪽 칸(아래에서 380 px)에 한 판 안내.
  // Shift+Space(또는 단추)로 시작, 판 동안 Space 로 차기(제기가 아래 칸에 닿을 때). 두 키 모두 그때만 '맡은 키'(src/key-claims.js)라
  // 본 게임(Space 뛰기)은 건너뜀. 처리기는 버블 단계(맛보기,흥정 capture 키와 겹치지 않음). 새 기록이면 '+XP' 알림, 알림 '끔'이면 칸도 없음. 그리기 0
  const jegi = createJegi(core.saved), jgSites = jegiSites(CITY_DATA, toXZ), jgBox = D.createElement('div');
  jgBox.id = 'journey-jegi';
  const jgcss = D.createElement('style');
  jgcss.textContent = `#journey-jegi{position:fixed;right:16px;bottom:380px;z-index:39;max-width:min(240px,70vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.84);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-jegi.on{opacity:1;transform:none;pointer-events:auto}#journey-jegi button{margin-top:4px;padding:3px 10px;border:0;border-radius:8px;background:#2f6fd1;color:#fff;font:inherit;cursor:pointer}#journey-jegi .lane{position:relative;height:90px;width:36px;margin:6px auto;border-radius:8px;background:rgba(255,255,255,.12);overflow:hidden}#journey-jegi .lane b{position:absolute;left:0;right:0;bottom:0;height:${Math.round(JEGI_WIN * 100)}%;background:rgba(250,204,21,.35)}#journey-jegi .lane i{position:absolute;left:50%;top:0;font-style:normal;transform:translate(-50%,-50%);animation:jgf linear forwards}@keyframes jgf{from{top:0}to{top:100%}}`;
  D.head?.appendChild?.(jgcss); D.body?.appendChild?.(jgBox);
  // jgStill: 거의 서 있음(지난 폴부터 1.2 m/s 미만). Shift 는 달리기라 Shift+Space(달리며 뛰기)는 서 있을 때만 시작 키로 맡음
  let jgSite = null, jgSig = '', jgMsg = null, jgMsgT = 0, jgOn = false, jgPrev = null, jgStill = false;
  const jgInput = () => /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '');
  const jgPlain = e => !(e.ctrlKey || e.metaKey || e.altKey) && !jgInput();
  // 판 동안: Space(Shift 와 상관없이), 판이 없고 칸이 떠 있으면: Shift+Space
  const jgClaim = e => e?.type !== 'keyup' && e.code === 'Space' && jgPlain(e) && (jegi.round ? true : !!(jgSite && jgStill && e.shiftKey));
  const jgKd = e => {
    if (!jgClaim(e)) return;
    e.preventDefault?.();
    if (!e.repeat) jegiNow();
  };
  jgBox.addEventListener?.('click', e => { if (e?.target?.closest?.('[data-jegi]') || e?.target?.dataset?.jegi) jegiNow(); });
  function jgEnd(ev, now) {
    const cn = core.cityAt(G?.st?.pos?.x ?? 0, G?.st?.pos?.z ?? 0)?.name || CITY_NAME[ev.city] || ev.city;
    jgMsg = ev.n ? `<b>🪶 ${ev.n}번 찼어요!</b>` + (ev.rec && ev.prev ? ' <small>(새 기록)</small>' : '') : `<b>🪶 헛발질!</b><div><small>제기가 아래 칸에 닿을 때 차 보세요</small></div>`;
    if (ev.n && ev.why !== 'early') jgMsg += `<div><small>제기를 떨어뜨렸어요</small></div>`;
    jgMsgT = now + 3500;
    if (ev.rec && ev.n) { toast?.(`🪶 ${cn} 제기차기 새 기록: ${ev.n}번 +${JEGI_XP} XP`); try { reward?.(JEGI_XP, 0); } catch {} }
    if (ev.goal) { setTimeout(() => toast?.(`🏅 제기차기 ${JEGI_GOAL}번 넘김! +${JEGI_GOAL_XP} XP`), 2400); try { reward?.(JEGI_GOAL_XP, 0); } catch {} }
    save();
  }
  function jgDraw(now) {
    const r = jegi.round, site = jgSite;
    let html = '';
    if (r) html = `<b>🪶 제기차기 ${r.n}번</b><div class="lane"><b></b><i data-k="${r.n}" style="animation-duration:${r.P}s">🪶</i></div><div><small>제기가 아래 칸에 닿을 때 Space</small></div>`;
    else if (jgMsg && now < jgMsgT) html = jgMsg;
    else if (site) {
      const b = jegi.best(site.city);
      html = `<b>🪶 제기차기</b>` + (b ? ` <small>이곳 최고 ${b}번</small>` : '') + `<div><small>서서 Shift+Space 로 시작</small></div><button type="button" data-jegi="1">🪶 시작</button>`;
    }
    if (html !== jgSig) { jgSig = html; jgBox.innerHTML = html; }
    jgBox.classList[html ? 'add' : 'remove']('on');
    const want = !!(r || site);
    if (want !== jgOn) {
      jgOn = want; globalThis[want ? 'addEventListener' : 'removeEventListener']?.('keydown', jgKd);
      const KC = (globalThis.__keyClaims ||= new Set()); if (want) KC.add(jgClaim); else KC.delete(jgClaim);
    }
  }
  function checkJegi(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const dt = jgPrev ? (now - jgPrev.t) / 1000 : 0; jgStill = !!jgPrev && dt > 0 && dt < 3 && Math.hypot(x - jgPrev.x, z - jgPrev.z) / dt < 1.2; jgPrev = { x, z, t: now };
    const ev = jegi.tick(now);
    if (ev) jgEnd(ev, now);
    if (!onFoot && jegi.round) jegi.cancel();
    const c = onFoot ? core.cityAt(x, z) : null;
    jgSite = null;
    if (c) { let bd = JEGI_R; for (const t of jgSites) { if (t.city !== c.id) continue; const d = Math.hypot(t.x - x, t.z - z); if (d < bd) { bd = d; jgSite = t; } } }
    if (!jgSite && jegi.round) jegi.cancel();
    jgDraw(now);
    return ev;
  }
  // 시작하거나 차기
  function jegiNow(now = Date.now()) {
    if (jegi.round) { const ev = jegi.kick(now); if (ev?.end) jgEnd(ev, now); jgDraw(now); return ev; }
    if (!jgSite) return null;
    jgMsg = null; jgStill = true;
    const r = jegi.start(jgSite.city, now); jgDraw(now);
    return r;
  }
  function jegiCard() {
    const P = jegi.places(), top = P[0]?.[1] || 0;
    return {
      got: top >= JEGI_GOAL, title: `${top >= JEGI_GOAL ? '🏅' : '🪶'} 제기차기 (최고 ${top}번)`,
      desc: (P.length ? P.map(([k, n]) => `<span>${CITY_NAME[k] || k}</span> <small>최고 ${n}번</small>`).join(SEP) + '<br>' : '')
        + `<small><span>지방 도시 명소나 공원에서 Shift+Space 로 한 판: 제기가 아래 칸에 닿을 때 Space</span> <span>(${JEGI_GOAL}번 넘기면 완성)</span></small>`,
    };
  }
  // 광장 비둘기(pigeon-core.js): 낮에 지방 도시 명소,공원,번화가(제기차기 자리) 가까이 비둘기 10마리(상자 40개 InstancedMesh 1개, 그리기 1번,
  // 있는 동안만). 가만히 서 있으면 곁으로 다가와 '곁에 모였어요'(도시마다 처음 +XP), 뛰어 들면 날아올라 조금 떨어진 곳에 내림(날 때 2.5초만 프레임마다 그림).
  // 칸은 없음(J 카드에 설명). 알림 '끔'이어도 비둘기는 있음(도장 알림만 숨음)
  const pigeons = createPigeons(core.saved);
  let pgMesh = null, pgPrev = null, pgRaf = 0;
  const pgRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  function pgDrop() {
    if (pgRaf && globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame(pgRaf); pgRaf = 0;
    if (!pgMesh) return;
    G?.scene?.remove?.(pgMesh); pgMesh.geometry?.dispose?.(); pgMesh.material?.dispose?.(); pgMesh.dispose?.(); pgMesh = null;
  }
  function pgDraw(f, now = Date.now()) {
    const T = G?.THREE; if (!T || !G?.scene || !f) return;
    if (!pgMesh) {
      pgMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .85 }), f.birds.length * BIRD_PARTS.length);
      pgMesh.name = 'journey-pigeons'; pgMesh.frustumCulled = false;
      const col = new T.Color(); for (let i = 0; i < pgMesh.count; i++) pgMesh.setColorAt(i, col.setHex(BIRD_COL[BIRD_PARTS[i % BIRD_PARTS.length][6]]));
      if (pgMesh.instanceColor) pgMesh.instanceColor.needsUpdate = true;
      G.scene.add(pgMesh);
    }
    const dm = pgDraw.dm || (pgDraw.dm = new T.Object3D()), fl = f.fly, u = fl ? Math.min(1, Math.max(0, (now - fl.t) / (PG_FLY_S * 1000))) : 1;
    f.birds.forEach((b, i) => {
      const a = fl ? fl.from[i] || b : b, x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u, y = (G.heightAt?.(x, z) ?? 0) + (fl ? Math.sin(Math.PI * u) * 4 : 0);
      const yaw = fl ? b.yaw : b.yaw, cs = Math.cos(yaw), sn = Math.sin(yaw), flap = fl && u < 1 ? Math.sin(now / 45 + i) * .9 : 0;
      BIRD_PARTS.forEach(([w, h, l, ox, oy, oz, , side], k) => {
        dm.position.set(x + ox * cs + oz * sn, y + oy, z - ox * sn + oz * cs); dm.rotation.set(0, yaw, side * flap); dm.scale.set(w, h, l); dm.updateMatrix();
        pgMesh.setMatrixAt(i * BIRD_PARTS.length + k, dm.matrix);
      });
    });
    pgMesh.instanceMatrix.needsUpdate = true;
  }
  function pgFly() {
    const loop = t => { const f = pigeons.flock; if (!f || !f.fly || !pgMesh) { pgRaf = 0; return; } const now = Date.now(); pgDraw(f, now); pgRaf = now < f.fly.until ? pgRafF(loop) : 0; };
    pgRaf = pgRafF(loop);
  }
  function checkPigeons(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd;
    const dt = pgPrev ? (now - pgPrev.t) / 1000 : 0, speed = dt > 0 && dt < 3 ? Math.hypot(x - pgPrev.x, z - pgPrev.z) / dt : 0;
    pgPrev = { x, z, t: now };
    const c = core.cityAt(x, z);
    let site = null;
    if (c && !pigeons.flock) { let bd = Infinity; for (const t of jgSites) { if (t.city !== c.id) continue; const d = Math.hypot(t.x - x, t.z - z); if (d < bd) { bd = d; site = t; } } }
    const ev = pigeons.step({ city: c?.id || null, site, x, z, speed, h: nmKst(now).h, onFoot, now, ok: ctOk(x, z) });
    if (ev?.type === 'gone') pgDrop();
    else if (ev?.type === 'spawn' || ev?.type === 'hop') pgDraw(ev.flock, now);
    else if (ev?.type === 'fly') { pgDraw(ev.flock, now); pgFly(); }
    else if (ev?.type === 'gather') {
      pgDraw(ev.flock, now);
      if (ev.first) { toast?.(`🕊️ ${c?.name || ev.flock.city} 비둘기들이 곁에 모였어요 (비둘기 도시 ${ev.n}곳) +${PIGEON_XP} XP`); try { reward?.(PIGEON_XP, 0); } catch {} save(); }
    }
    return ev;
  }
  // 연날리기(kite-core.js): 낮에 지방 바닷가,호숫가,강변 공원과 언덕 위 공원 150 m 안을 걸으면(비,눈 아님) 왼쪽 칸(아래에서 300 px)에 안내.
  // Shift+N(또는 단추)로 띄우고, 바람이 약해지면(💨) 2.5초 안에 Shift+N 로 줄 당기기. 60초 버티면 도시마다 처음 +XP. 연과 줄은 InstancedMesh 1개
  // (상자 7개, 그리기 1번), 떠 있는 동안만 프레임마다 그림. Shift+N 은 칸이 떠 있을 때만 '맡은 키'(Shift+Y 는 whatif 창, 본 게임 N 은 날씨 바꾸기라 Shift 없는 N 은 그대로). 알림 '끔'이면 칸도 연도 없음
  const KT_KEY = { label: 'Shift+N', code: 'KeyN', shift: true };
  const kite = createKite(core.saved), ktSites = kiteSites(CITY_DATA, VIEW_DATA, toXZ), ktBox = D.createElement('div');
  ktBox.id = 'journey-kite';
  const ktcss = D.createElement('style');
  ktcss.textContent = '#journey-kite{position:fixed;left:16px;bottom:300px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.84);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-kite.on{opacity:1;transform:none;pointer-events:auto}#journey-kite button{margin:4px 4px 0 0;padding:3px 10px;border:0;border-radius:8px;background:#2f6fd1;color:#fff;font:inherit;cursor:pointer}#journey-kite .dip{color:#fde68a;font-weight:600}';
  D.head?.appendChild?.(ktcss); D.body?.appendChild?.(ktBox);
  let ktSite = null, ktSig = '', ktMsg = null, ktMsgT = 0, ktOn = false, ktMesh = null, ktRaf = 0;
  const ktRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  const ktWet = () => { let m = null; try { m = G?.weather?.mode ?? null; } catch {} return m === 'rain' || m === 'snow'; };
  const ktClaim = e => e?.type !== 'keyup' && keyIs(KT_KEY, e) && !/^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '');
  const ktKd = e => { if (!ktClaim(e)) return; e.preventDefault?.(); if (!e.repeat) kiteNow(); };
  ktBox.addEventListener?.('click', e => { const b = e?.target?.closest?.('[data-kite]') || (e?.target?.dataset?.kite ? e.target : null); if (b) (b.dataset?.kite === 'land' ? kiteLand('') : kiteNow()); });
  function ktDrop() {
    if (ktRaf && globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame(ktRaf); ktRaf = 0;
    if (!ktMesh) return;
    G?.scene?.remove?.(ktMesh); ktMesh.geometry?.dispose?.(); ktMesh.material?.dispose?.(); ktMesh.dispose?.(); ktMesh = null;
  }
  // 연 자리: 플레이어 손에서 바람 아래쪽(k.yaw)으로 높이에 따라 멀리, 살랑 흔들림. 줄은 손과 연 가운데를 잇는 가는 상자
  function ktDraw(now = Date.now()) {
    const k = kite.kite, T = G?.THREE, p = G?.st?.pos; if (!k || !T || !G?.scene || !p) return;
    if (!ktMesh) {
      ktMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .8 }), KITE_PARTS.length + 1);
      ktMesh.name = 'journey-kite'; ktMesh.frustumCulled = false;
      const col = new T.Color(); KITE_PARTS.forEach((q, i) => ktMesh.setColorAt(i, col.setHex(KITE_COL[q[6]]))); ktMesh.setColorAt(KITE_PARTS.length, col.setHex(KITE_COL.line));
      if (ktMesh.instanceColor) ktMesh.instanceColor.needsUpdate = true;
      G.scene.add(ktMesh);
    }
    const h = kite.height(now), gy = G.heightAt?.(p.x, p.z) ?? 0, hz = 6 + h * .6, tt = now / 1000;
    const kx = p.x + Math.sin(k.yaw) * hz + Math.cos(k.yaw) * Math.sin(tt * .9) * 1.2, kz = p.z + Math.cos(k.yaw) * hz - Math.sin(k.yaw) * Math.sin(tt * .9) * 1.2, ky = gy + 1.3 + h;
    const o = ktDraw.o || (ktDraw.o = { k: new T.Object3D(), q: new T.Object3D(), m: new T.Matrix4() });
    o.k.position.set(kx, ky, kz); o.k.rotation.set(-.35, k.yaw + Math.PI, Math.sin(tt * 1.3) * .25); o.k.scale.set(1, 1, 1); o.k.updateMatrix();
    KITE_PARTS.forEach(([w, hh, d, ox, oy, oz], i) => { o.q.position.set(ox, oy, oz); o.q.rotation.set(0, 0, 0); o.q.scale.set(w, hh, d); o.q.updateMatrix(); o.m.multiplyMatrices(o.k.matrix, o.q.matrix); ktMesh.setMatrixAt(i, o.m); });
    const hx = p.x, hy = gy + 1.3, hzp = p.z, len = Math.hypot(kx - hx, ky - hy, kz - hzp);
    o.q.position.set((hx + kx) / 2, (hy + ky) / 2, (hzp + kz) / 2); o.q.rotation.set(0, 0, 0); o.q.scale.set(.02, .02, len); o.q.lookAt(kx, ky, kz); o.q.updateMatrix(); ktMesh.setMatrixAt(KITE_PARTS.length, o.q.matrix);
    ktMesh.instanceMatrix.needsUpdate = true;
  }
  function ktLoop() {
    if (ktRaf) return;
    const loop = () => { ktRaf = 0; if (!kite.kite) return; const now = Date.now(); ktEvent(kite.step(now), now); if (kite.kite) { ktDraw(now); ktRaf = ktRafF(loop); } };
    ktRaf = ktRafF(loop);
  }
  function ktEvent(ev, now) {
    if (!ev) return;
    if (ev.type === 'fall') { ktDrop(); ktMsg = `<b>🪁 연이 떨어졌어요</b><div><small>바람이 약할 때 ${KT_KEY.label} 로 줄을 당겨 보세요</small></div>`; ktMsgT = now + 4000; }
    else if (ev.type === 'held') {
      const cn = core.cityAt(G?.st?.pos?.x ?? 0, G?.st?.pos?.z ?? 0)?.name || CITY_NAME[ev.kite.city] || ev.kite.city;
      ktMsg = `<b>🪁 ${KITE_HOLD_S}초 버텼어요!</b>`; ktMsgT = now + 3000;
      if (ev.first) { toast?.(`🪁 ${cn} 하늘에 연을 ${KITE_HOLD_S}초 띄웠어요 (연날리기 도시 ${ev.n}곳) +${KITE_XP} XP`); try { reward?.(KITE_XP, 0); } catch {} }
      save();
    }
    ktBoxDraw(now);
  }
  function ktBoxDraw(now) {
    const k = kite.kite;
    let html = '';
    if (k) {
      const dip = k.dip && now >= k.dip.t;
      html = `<b>🪁 높이 ${Math.round(kite.height(now))}m</b><div><small>버틴 시간 ${Math.min(KITE_HOLD_S, Math.floor((now - k.start) / 1000))}/${KITE_HOLD_S}초</small></div>`
        + (dip ? `<div class="dip">💨 바람이 약해요! ${KT_KEY.label} 로 줄 당기기</div>` : '')
        + (ktMsg && now < ktMsgT ? `<div>${ktMsg}</div>` : '')
        + `<button type="button" data-kite="pull">🪢 줄 당기기</button><button type="button" data-kite="land">🪁 내리기</button>`;
    } else if (ktMsg && now < ktMsgT) html = ktMsg;
    else if (ktSite) html = `<b>🪁 연날리기</b><div><small>${KT_KEY.label} 로 연을 띄워 보세요</small></div><button type="button" data-kite="go">🪁 띄우기</button>`;
    if (html !== ktSig) { ktSig = html; ktBox.innerHTML = html; }
    ktBox.classList[html ? 'add' : 'remove']('on');
    const want = !!(k || ktSite);
    if (want !== ktOn) {
      ktOn = want; globalThis[want ? 'addEventListener' : 'removeEventListener']?.('keydown', ktKd);
      const KC = (globalThis.__keyClaims ||= new Set()); if (want) KC.add(ktClaim); else KC.delete(ktClaim);
    }
  }
  function kiteLand(msg, now = Date.now()) {
    if (!kite.land()) return;
    ktDrop(); if (msg) { ktMsg = msg; ktMsgT = now + 4000; }
    ktBoxDraw(now);
  }
  function checkKite(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const h = nmKst(now).h, day = h >= KITE_DAY_H[0] && h < KITE_DAY_H[1], c = onFoot ? core.cityAt(x, z) : null;
    ktSite = null;
    if (c && day && !ktWet()) { let bd = KITE_R; for (const t of ktSites) { if (t.city !== c.id) continue; const d = Math.hypot(t.x - x, t.z - z); if (d < bd) { bd = d; ktSite = t; } } }
    if (kite.kite) {
      if (!onFoot) kiteLand('', now);
      else if (ktWet()) kiteLand('<b>🌧️ 비가 와서 연을 내렸어요</b>', now);
      else if (!ktSite) kiteLand('<b>🪁 연을 감아 내렸어요</b><div><small>연날리기 하는 곳을 벗어났어요</small></div>', now);
      else { ktEvent(kite.step(now), now); if (kite.kite) { ktDraw(now); ktLoop(); } }
    }
    ktBoxDraw(now);
    return ktSite;
  }
  // 띄우거나 줄 당기기
  function kiteNow(now = Date.now()) {
    if (kite.kite) { const r = kite.pull(now); ktBoxDraw(now); return r; }
    if (!ktSite) return null;
    ktMsg = null;
    const k = kite.launch(ktSite.city, now);
    ktDraw(now); ktLoop(); ktBoxDraw(now);
    return k;
  }
  function kiteCard() {
    const C = kite.cities();
    return {
      got: C.length >= 6, title: `${C.length >= 6 ? '🏆' : '🪁'} 연날리기 (도시 ${C.length}곳)`,
      desc: (C.length ? C.map(k => `<span>${CITY_NAME[k] || k}</span>`).join(SEP) + '<br>' : '')
        + `<small><span>낮에 바닷가나 강변,언덕 위 공원에서 ${KT_KEY.label} 로 연을 띄우고 바람이 약할 때 줄을 당겨 ${KITE_HOLD_S}초 버티기</span></small>`,
    };
  }
  function pigeonCard() {
    const C = pigeons.cities();
    return {
      got: C.length >= 6, title: `${C.length >= 6 ? '🏆' : '🕊️'} 광장 비둘기 (도시 ${C.length}곳)`,
      desc: (C.length ? C.map(k => `<span>${CITY_NAME[k] || k}</span>`).join(SEP) + '<br>' : '')
        + `<small><span>낮에 지방 도시 명소나 공원에서 가만히 서 있으면 비둘기들이 곁으로 와요</span> <span>(뛰면 날아가요)</span></small>`,
    };
  }
  // 물가 낚시(fish-core.js): 지방 도시(서울 빼고) 물가를 걸으면(물수제비와 같은 판정) 왼쪽 칸(아래에서 430 px, 바닷가 공원에선 연날리기 칸(300 px, 단추 포함 높이 약 110 px) 위). Shift+F(또는 단추)로 찌 던지기,
  // 찌가 움직이면(🐟 입질) 1.3초 안에 Shift+F 로 챔질. 잡은 고기는 놓아 줌, 처음 잡은 고기마다 +XP(J 카드 도감). 찌와 줄은 InstancedMesh 1개
  // (상자 3개, 그리기 1번), 던져 둔 동안만 프레임마다 그림. 물 높이는 찌 자리 땅 + 1.1 m(강,호수 물낯 근사)와 서 있는 둑 높이 가운데 낮은 쪽(추정).
  // Shift+F 는 칸이 떠 있을 때만 '맡은 키'(본 게임 F 는 차 타기라 Shift 없는 F 는 그대로). 알림 '끔'이면 칸도 낚시도 없음
  const fishing = createFishing(core.saved), fsBox = D.createElement('div');
  fsBox.id = 'journey-fish';
  const fscss = D.createElement('style');
  fscss.textContent = '#journey-fish{position:fixed;left:16px;bottom:430px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(14,32,44,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-fish.on{opacity:1;transform:none;pointer-events:auto}#journey-fish button{margin:4px 4px 0 0;padding:3px 10px;border:0;border-radius:8px;background:#1d8a7a;color:#fff;font:inherit;cursor:pointer}#journey-fish .bite{color:#fde68a;font-weight:600}';
  D.head?.appendChild?.(fscss); D.body?.appendChild?.(fsBox);
  let fsHere = null, fsSig = '', fsMsg = null, fsMsgT = 0, fsOn = false, fsMesh = null, fsRaf = 0, fsAt = null;
  const fsRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  const fsWater = (a, b) => G.coverAt(a, b) === 3;
  const fsClaim = e => e?.type !== 'keyup' && keyIs(FISH_KEY, e) && !/^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '');
  const fsKd = e => { if (!fsClaim(e)) return; e.preventDefault?.(); if (!e.repeat) fishNow(); };
  fsBox.addEventListener?.('click', e => { const b = e?.target?.closest?.('[data-fish]') || (e?.target?.dataset?.fish ? e.target : null); if (b) (b.dataset?.fish === 'reel' ? fishReel() : fishNow()); });
  // 지금 자리: 지방 도시 물가면 { city, kind }
  function fsPlace(x, z) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    if (!st || (st.mode !== 'walk' && st.mode !== 'run') || rd || !G?.coverAt || toastLevel === 'off') return null;
    const c = core.cityAt(x, z); if (!c) return null;
    try { if (!nearWater(fsWater, x, z)) return null; } catch { return null; }
    let kind = 'fresh'; try { kind = waterKind(fsWater, x, z); } catch {}
    return { city: c.id, name: c.name, kind };
  }
  // 찌 자리: 가장 가까운 물 방향으로 물가에서 3 m 더
  function fsSpot(x, z) {
    for (const r of [3, 6, 10]) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      if (!fsWater(x + c * r, z + s * r)) continue;
      const far = fsWater(x + c * (r + 3), z + s * (r + 3)) ? r + 3 : r, fx = x + c * far, fz = z + s * far;
      // 둑 높이는 서 있는 자리(물가 땅): 물낯은 둑보다 높을 수 없음
      const hb = G.heightAt?.(x, z) ?? 0, hw = G.heightAt?.(fx, fz) ?? 0;
      return { x: fx, z: fz, y: Math.min(hw + 1.1, hb) };
    }
    return null;
  }
  function fsDrop() {
    if (fsRaf && globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame(fsRaf); fsRaf = 0;
    if (!fsMesh) return;
    G?.scene?.remove?.(fsMesh); fsMesh.geometry?.dispose?.(); fsMesh.material?.dispose?.(); fsMesh.dispose?.(); fsMesh = null;
  }
  function fsDraw(now = Date.now()) {
    const T = G?.THREE, p = G?.st?.pos, l = fishing.line; if (!T || !G?.scene || !p || !l || !fsAt) return;
    if (!fsMesh) {
      fsMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .6 }), FLOAT_PARTS.length + 1);
      fsMesh.name = 'journey-fish'; fsMesh.frustumCulled = false;
      const col = new T.Color(); FLOAT_PARTS.forEach((q, i) => fsMesh.setColorAt(i, col.setHex(FLOAT_COL[q[5]]))); fsMesh.setColorAt(FLOAT_PARTS.length, col.setHex(FLOAT_COL.line));
      if (fsMesh.instanceColor) fsMesh.instanceColor.needsUpdate = true;
      G.scene.add(fsMesh);
    }
    const o = fsDraw.o || (fsDraw.o = new T.Object3D()), bite = fishing.biting(now);
    const bob = bite ? -.1 - Math.abs(Math.sin(now / 70)) * .12 : Math.sin(now / 600) * .02, fy = fsAt.y + bob;
    FLOAT_PARTS.forEach(([w, h, d, ox, oy], i) => { o.position.set(fsAt.x + ox, fy + oy, fsAt.z); o.rotation.set(0, 0, 0); o.scale.set(w * 1.8, h * 1.8, d * 1.8); o.updateMatrix(); fsMesh.setMatrixAt(i, o.matrix); });
    const gy = G.heightAt?.(p.x, p.z) ?? 0, hx = p.x, hy = gy + 1.5, hz = p.z, tx = fsAt.x, ty = fy + .12, tz = fsAt.z, len = Math.hypot(tx - hx, ty - hy, tz - hz);
    o.position.set((hx + tx) / 2, (hy + ty) / 2, (hz + tz) / 2); o.rotation.set(0, 0, 0); o.scale.set(.012, .012, len); o.lookAt(tx, ty, tz); o.updateMatrix(); fsMesh.setMatrixAt(FLOAT_PARTS.length, o.matrix);
    fsMesh.instanceMatrix.needsUpdate = true;
  }
  function fsLoop() {
    if (fsRaf) return;
    const loop = () => { fsRaf = 0; if (!fishing.line) return; const now = Date.now(); fsEvent(fishing.step(now), now); if (fishing.line) { fsDraw(now); fsRaf = fsRafF(loop); } };
    fsRaf = fsRafF(loop);
  }
  function fsEvent(ev, now) {
    if (!ev) return;
    if (ev.type === 'late') { fsDrop(); fsMsg = `<b>🐟 놓쳤어요</b><div><small>찌가 움직이면 ${FISH_BITE_S}초 안에 ${FISH_KEY.label}</small></div>`; fsMsgT = now + 4000; save(); }
    else if (ev.type === 'early') { fsDrop(); fsMsg = '<b>🪝 빈 바늘</b><div><small>찌가 움직일 때까지 기다려 보세요</small></div>'; fsMsgT = now + 4000; save(); }
    else if (ev.type === 'catch') {
      fsDrop();
      const cn = core.cityAt(G?.st?.pos?.x ?? 0, G?.st?.pos?.z ?? 0)?.name || CITY_NAME[ev.line.city] || ev.line.city;
      fsMsg = `<b>🎣 ${ev.name} ${ev.cm}cm</b>` + (ev.rec ? ' <small>(가장 큰 것)</small>' : '') + '<div><small>사진 찍고 놓아 주었어요</small></div>'; fsMsgT = now + 5000;
      if (ev.first) { toast?.(`🎣 ${cn} 첫 ${ev.name} ${ev.cm}cm (도감 ${ev.n}/${FISH.length}) +${FISH_XP} XP`); try { reward?.(FISH_XP, 0); } catch {} }
      save();
    }
    fsBoxDraw(now);
  }
  function fsBoxDraw(now) {
    const l = fishing.line;
    let html = '';
    if (l) {
      const bite = fishing.biting(now);
      html = `<b>🎣 낚시</b> <small>${WATER_NAME[l.kind]}</small>`
        + (bite ? `<div class="bite">🐟 입질! ${FISH_KEY.label} 로 챔질</div>` : '<div><small>찌를 지켜보는 중</small></div>')
        + `<button type="button" data-fish="hook">🪝 챔질</button><button type="button" data-fish="reel">🎣 걷기</button>`;
    } else if (fsMsg && now < fsMsgT) html = fsMsg + (fsHere ? `<button type="button" data-fish="cast">🎣 다시 던지기</button>` : '');
    else if (fsHere) html = `<b>🎣 낚시</b> <small>${WATER_NAME[fsHere.kind]}</small><div><small>${FISH_KEY.label} 로 찌 던지기</small></div><button type="button" data-fish="cast">🎣 던지기</button>`;
    if (html !== fsSig) { fsSig = html; fsBox.innerHTML = html; }
    fsBox.classList[html ? 'add' : 'remove']('on');
    const want = !!(l || fsHere);
    if (want !== fsOn) {
      fsOn = want; globalThis[want ? 'addEventListener' : 'removeEventListener']?.('keydown', fsKd);
      const KC = (globalThis.__keyClaims ||= new Set()); if (want) KC.add(fsClaim); else KC.delete(fsClaim);
    }
  }
  function fishReel(now = Date.now()) {
    if (!fishing.cancel()) return;
    fsDrop(); fsMsg = null; fsBoxDraw(now);
  }
  function checkFish(x, z, now = Date.now()) {
    fsHere = fsPlace(x, z);
    if (fishing.line) {
      // 물가를 벗어나거나 탈것에 타면 줄을 거둠(물가를 따라 몇 걸음은 괜찮음)
      if (!fsHere || !fsAt || Math.hypot(fsAt.x - x, fsAt.z - z) > 16) { fishing.cancel(); fsDrop(); fsMsg = fsHere ? null : '<b>🎣 줄을 거뒀어요</b>'; fsMsgT = now + 3000; }
      else { fsEvent(fishing.step(now), now); if (fishing.line) { fsDraw(now); fsLoop(); } }
    }
    fsBoxDraw(now);
    return fsHere;
  }
  // 던지거나 챔질
  function fishNow(now = Date.now()) {
    if (fishing.line) { const ev = fishing.hook(now); fsEvent(ev, now); return ev; }
    const p = G?.st?.pos; if (!p) return null;
    const here = fsPlace(p.x, p.z); if (!here) return null;
    fsHere = here; fsAt = fsSpot(p.x, p.z); if (!fsAt) return null;
    fsMsg = null;
    const l = fishing.cast({ city: here.city, kind: here.kind, month: kstMonth(now) }, now);
    fsDraw(now); fsLoop(); fsBoxDraw(now);
    return l;
  }
  function fishCard() {
    const L = fishing.saved.log, sea = fishing.caught('sea'), fresh = fishing.caught('fresh'), all = sea.length + fresh.length;
    const row = (kind, got) => `${kind === 'sea' ? '🌊' : '🏞️'} <span>${WATER_NAME[kind]}</span> ${got.length}/${FISH.filter(f => f[1] === kind).length}`
      + (got.length ? ': ' + got.map(n => `<span>${n}</span> <small>${L[n].best}cm</small>`).join(SEP) : '');
    return {
      got: all >= FISH.length, title: `${all >= FISH.length ? '🏆' : '🎣'} 물고기 도감 (${all}/${FISH.length})`,
      desc: row('sea', sea) + '<br>' + row('fresh', fresh) + '<br>'
        + `<small><span>지방 도시 물가에서 ${FISH_KEY.label} 로 찌를 던지고 찌가 움직이면 챔질</span> <span>(철마다 잡히는 고기가 달라요)</span></small>`,
    };
  }
  // 거리 버스킹(busk-core.js): 저녁(18~22시 KST, 비,눈 아님) 지방 도시 명소,공원,번화가(제기차기 자리) 가운데 날마다 다른 60% 자리에 버스커
  // (상자 10개 InstancedMesh 1개, 그리기 1번, 200 m 안에서만, 프레임마다 그리지 않음). 15 m 안에 가면 새 곡을 시작하고, 25 m 밖으로 나가지 않고
  // 끝까지 들으면 도시마다 처음 +XP. 소리는 메뉴 설정 '도시 거리 소리'(seoulworld.ui.v1 snd, 기본 꺼짐)가 켜졌을 때만: 공용 문맥(__koopAC)에
  // 폴(0.5초)마다 0.8초 앞까지 음을 예약(새 타이머 없음). 소리가 꺼져 있으면 칸에 켜는 곳 안내. 키 없음(박수는 단추). 칸은 왼쪽 아래에서 300 px
  // (연날리기 칸과 같은 자리지만 연날리기는 낮에만, 버스킹은 저녁에만)
  const busk = createBusking(core.saved), bkBox = D.createElement('div');
  bkBox.id = 'journey-busk';
  const bkcss = D.createElement('style');
  bkcss.textContent = '#journey-busk{position:fixed;left:16px;bottom:300px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(36,20,44,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-busk.on{opacity:1;transform:none;pointer-events:auto}#journey-busk button{margin:4px 4px 0 0;padding:3px 10px;border:0;border-radius:8px;background:#9d4edd;color:#fff;font:inherit;cursor:pointer}';
  D.head?.appendChild?.(bkcss); D.body?.appendChild?.(bkBox);
  let bkHere = null, bkSig = '', bkMsg = null, bkMsgT = 0, bkMesh = null, bkAudio = null;
  bkBox.addEventListener?.('click', e => { const b = e?.target?.closest?.('[data-busk]') || (e?.target?.dataset?.busk ? e.target : null); if (b) buskClap(); });
  const bkSndOn = () => { try { return !!JSON.parse(globalThis.localStorage?.getItem('seoulworld.ui.v1') || 'null')?.snd; } catch { return false; } };
  const bkWet = () => { let m = null; try { m = G?.weather?.mode ?? null; } catch {} return m === 'rain' || m === 'snow'; };
  function bkDrop() {
    if (!bkMesh) return;
    G?.scene?.remove?.(bkMesh); bkMesh.geometry?.dispose?.(); bkMesh.material?.dispose?.(); bkMesh.dispose?.(); bkMesh = null;
  }
  // 버스커 자리: 자리 둘레 첫 빈 땅(차도,물,지붕 밑 아님), 바라보는 쪽은 자리 이름 해시
  function bkPlace(site) {
    const ok = ctOk(site.x, site.z), a0 = (bkHash(site.name) % 360) * Math.PI / 180;
    for (const r of [0, 8, 16, 24]) for (let k = 0; k < (r ? 8 : 1); k++) { const a = a0 + k * Math.PI / 4, x = site.x + Math.cos(a) * r, z = site.z + Math.sin(a) * r; if (ok(x, z)) return { x, z, yaw: a0 }; }
    return null;
  }
  function bkDraw(b) {
    const T = G?.THREE; if (!T || !G?.scene || !b?.at) return;
    if (bkMesh) return;
    bkMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .8 }), BUSK_PARTS.length);
    bkMesh.name = 'journey-busk'; bkMesh.frustumCulled = false;
    const col = new T.Color(), o = new T.Object3D(), { x, z, yaw } = b.at, y = G.heightAt?.(x, z) ?? 0, cs = Math.cos(yaw), sn = Math.sin(yaw);
    BUSK_PARTS.forEach(([w, h, d, ox, oy, oz, c], i) => {
      o.position.set(x + ox * cs + oz * sn, y + oy, z - ox * sn + oz * cs); o.rotation.set(0, yaw, 0); o.scale.set(w, h, d); o.updateMatrix();
      bkMesh.setMatrixAt(i, o.matrix); bkMesh.setColorAt(i, col.setHex(BUSK_COL[c]));
    });
    bkMesh.instanceMatrix.needsUpdate = true; if (bkMesh.instanceColor) bkMesh.instanceColor.needsUpdate = true;
    G.scene.add(bkMesh);
  }
  // 소리: 듣는 동안(busk.cur) 곡을 되풀이, 폴마다 0.8초 앞까지 예약. 거리에 따라 작게
  function bkSound(now, d) {
    const cur = busk.cur, song = bkHere?.song;
    if (!cur || !song || !bkSndOn() || D?.hidden) { if (bkAudio) { try { bkAudio.g.gain.setTargetAtTime(0, bkAudio.ctx.currentTime, .2); } catch {} bkAudio.next = null; } return 0; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    let ctx = null; try { ctx = globalThis.__koopAC ||= AC ? new AC() : null; } catch {} if (!ctx) return 0;
    if (ctx.state === 'suspended') { try { ctx.resume?.()?.catch?.(() => {}); } catch {} }
    if (!bkAudio || bkAudio.ctx !== ctx) { const g = ctx.createGain(); g.gain.value = 0; g.connect(ctx.destination); bkAudio = { ctx, g, next: null }; }
    const A = bkAudio, spb = 60 / song.bpm, el = (now - cur.t0) / 1000, beatNow = el / spb, ahead = beatNow + .8 / spb;
    A.g.gain.setTargetAtTime(.16 * Math.max(.25, 1 - d / BK_LEAVE_R), ctx.currentTime, .3);
    if (A.next == null || A.next < beatNow - 1) A.next = beatNow;
    let n = 0;
    for (let b = A.next; b < ahead;) {
      const loop = Math.floor(b / song.beats), b0 = b - loop * song.beats, b1 = Math.min(song.beats, b0 + (ahead - b));
      for (const [t, m, dur, v, kind] of notesBetween(song, b0, b1)) {
        const when = ctx.currentTime + ((loop * song.beats + t) - beatNow) * spb; if (when < ctx.currentTime - .01) continue;
        const o = ctx.createOscillator(), e = ctx.createGain(), len = dur * spb * (kind === 'b' ? 1.4 : 1.8);
        o.type = kind === 'b' ? 'sine' : 'triangle'; o.frequency.value = midiHz(m);
        e.gain.setValueAtTime(0, when); e.gain.linearRampToValueAtTime(v * (kind === 'b' ? .9 : .55), when + .008); e.gain.exponentialRampToValueAtTime(.001, when + len);
        o.connect(e); e.connect(A.g); o.start(when); o.stop(when + len + .05); o.onended = () => { try { o.disconnect(); e.disconnect(); } catch {} };
        n++;
      }
      b += b1 - b0;
    }
    A.next = ahead;
    return n;
  }
  function bkBoxDraw(now) {
    const cur = busk.cur, h = bkHere;
    let html = '';
    if (h && h.d <= BK_SHOW_R) {
      if (!cur) html = `<b>🎸 거리 공연</b><div><small>가까이 가서 들어 보세요</small></div>`;
      else {
        const sec = Math.min(Math.round(h.song.secs), Math.floor((now - cur.t0) / 1000));
        html = `<b>🎸 〈${h.song.title}〉</b><div><small>${cur.done ? '끝까지 들었어요' : `끝까지 듣기 ${sec}/${Math.round(h.song.secs)}초`}</small></div>`
          + (bkSndOn() ? '' : `<div><small>🔇 메뉴 설정에서 도시 거리 소리를 켜면 들려요</small></div>`)
          + (bkMsg && now < bkMsgT ? `<div>${bkMsg}</div>` : '') + `<button type="button" data-busk="clap">👏 박수</button>`;
      }
    }
    if (html !== bkSig) { bkSig = html; bkBox.innerHTML = html; }
    bkBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkBusk(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const c = core.cityAt(x, z), day = kstDay(now).key;
    let best = null;
    if (c && bkEvening(nmKst(now).h) && !bkWet()) for (const t of jgSites) { if (t.city !== c.id || !buskerOn(t, day)) continue; const d = Math.hypot(t.x - x, t.z - z); if (d < 200 && (!best || d < best.d)) best = { site: t, d }; }
    if (!best || best.site.name !== bkHere?.site.name || bkHere.day !== day) {
      bkDrop();
      bkHere = best ? { site: best.site, day, city: c.id, cn: c.name, song: songFor(`${best.site.name}|${day}`), at: bkPlace(best.site) } : null;
      if (bkHere && !bkHere.at) bkHere = null;
    }
    if (bkHere) { bkHere.d = Math.hypot(bkHere.at.x - x, bkHere.at.z - z); bkDraw(bkHere); }
    const ev = busk.step(bkHere && onFoot ? { site: bkHere.site, city: bkHere.city, song: bkHere.song, d: bkHere.d, now } : null);
    if (ev?.type === 'heard') {
      if (ev.first) { toast?.(`🎸 ${bkHere.cn} 거리 공연 〈${ev.cur.title}〉 끝까지 들었어요 (버스킹 도시 ${ev.n}곳) +${BUSK_XP} XP`); try { reward?.(BUSK_XP, 0); } catch {} }
      save();
    }
    bkSound(now, bkHere?.d ?? 99);
    bkBoxDraw(now);
    return ev;
  }
  function buskClap(now = Date.now()) {
    if (!busk.cur) return 0;
    const n = busk.clap(); bkMsg = '🎸 버스커가 고개 숙여 인사해요'; bkMsgT = now + 2500; save(); bkBoxDraw(now);
    return n;
  }
  function buskCard() {
    const C = busk.saved.cities, K = Object.keys(C);
    return {
      got: K.length >= 6, title: `${K.length >= 6 ? '🏆' : '🎸'} 거리 공연 (도시 ${K.length}곳)`,
      desc: (K.length ? K.map(k => `<span>${CITY_NAME[k] || k}</span> <small>〈<span>${C[k].title}</span>〉</small>`).join(SEP) + '<br>' : '')
        + `<small><span>저녁에 지방 도시 명소나 번화가에서 버스커를 찾아 한 곡을 끝까지 들어 보세요</span> <span>(날마다 자리가 바뀌어요)</span></small>`,
    };
  }
  // 소풍 보물찾기(picnic-core.js): 낮(9~17시 KST)에 지방 도시마다 그날의 소풍 자리(제기차기 자리 가운데 하나) 둘레 40 m 안 빈 땅에
  // 돌 밑 쪽지 5장(돌+쪽지 상자 10개 InstancedMesh 1개, 그리기 1번, 120 m 안에서만, 프레임마다 그리지 않음). 오른쪽 칸(아래에서 500 px, 제기차기 칸 380 px 위)에
  // 가장 가까운 쪽지까지 '차가워요 ~ 뜨거워요', 1.6 m 안에 들어가면 줍기(키 없음), 쪽지마다 상품. 다 찾으면 그 도시 그날 한 번 +XP. 비,눈이어도 함(돌 밑)
  const picnic = createPicnic(core.saved), pcBox = D.createElement('div');
  pcBox.id = 'journey-picnic';
  const pccss = D.createElement('style');
  pccss.textContent = '#journey-picnic{position:fixed;right:16px;bottom:500px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(30,40,20,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-picnic.on{opacity:1;transform:none}#journey-picnic .hot{color:#fca5a5;font-weight:600}#journey-picnic .warm{color:#fdba74}#journey-picnic .mild{color:#fde68a}#journey-picnic .cold{color:#93c5fd}';
  D.head?.appendChild?.(pccss); D.body?.appendChild?.(pcBox);
  const PC_HEAT = { hot: '🔥 뜨거워요!', warm: '따뜻해요', mild: '미지근해요', cold: '❄️ 차가워요' };
  let pcHere = null, pcSig = '', pcMsg = null, pcMsgT = 0, pcMesh = null, pcPruned = '';
  function pcDrop() {
    if (!pcMesh) return;
    G?.scene?.remove?.(pcMesh); pcMesh.geometry?.dispose?.(); pcMesh.material?.dispose?.(); pcMesh.dispose?.(); pcMesh = null;
  }
  // 돌과 쪽지 그리기: 찾은 쪽지는 크기 0(돌을 들춘 뒤 쪽지를 가져감: 돌은 남김)
  function pcDraw() {
    const T = G?.THREE, h = pcHere; if (!T || !G?.scene || !h) return;
    if (!pcMesh) {
      pcMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9 }), PC_N * SLIP_PARTS.length);
      pcMesh.name = 'journey-picnic'; pcMesh.frustumCulled = false;
      const col = new T.Color(); for (let i = 0; i < pcMesh.count; i++) pcMesh.setColorAt(i, col.setHex(SLIP_COL[SLIP_PARTS[i % SLIP_PARTS.length][6]]));
      if (pcMesh.instanceColor) pcMesh.instanceColor.needsUpdate = true;
      G.scene.add(pcMesh);
    }
    const o = pcDraw.o || (pcDraw.o = new T.Object3D()), got = picnic.found(h.city, h.day);
    h.slips.forEach(s => {
      const y = G.heightAt?.(s.x, s.z) ?? 0, cs = Math.cos(s.yaw), sn = Math.sin(s.yaw);
      SLIP_PARTS.forEach(([w, hh, l, ox, oy, oz, c], k) => {
        const gone = c === 'paper' && got.includes(s.i);
        o.position.set(s.x + ox * cs + oz * sn, y + oy, s.z - ox * sn + oz * cs); o.rotation.set(0, s.yaw, 0); o.scale.set(gone ? 0 : w, gone ? 0 : hh, gone ? 0 : l); o.updateMatrix();
        pcMesh.setMatrixAt(s.i * SLIP_PARTS.length + k, o.matrix);
      });
    });
    pcMesh.instanceMatrix.needsUpdate = true;
  }
  function pcBoxDraw(now, x, z) {
    const h = pcHere;
    let html = '';
    if (h) {
      const got = picnic.found(h.city, h.day).length, d = picnic.nearest(h.city, h.day, h.slips, x, z), w = d == null ? null : pcHeat(d);
      html = `<b>🎒 소풍 보물찾기</b> <small>쪽지 ${got}/${PC_N}</small>`
        + (pcMsg && now < pcMsgT ? `<div>${pcMsg}</div>` : '')
        + (w ? `<div class="${w}">${PC_HEAT[w]}</div><div><small>돌 밑에 숨은 쪽지를 찾아보세요</small></div>` : `<div><small>오늘 쪽지를 모두 찾았어요</small></div>`);
    }
    if (html !== pcSig) { pcSig = html; pcBox.innerHTML = html; }
    pcBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkPicnic(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const c = onFoot ? core.cityAt(x, z) : null, day = kstDay(now).key;
    if (pcPruned !== day) { pcPruned = day; picnic.prune(day); }
    let want = null;
    if (c && pcDaytime(nmKst(now).h)) { const site = pcSiteOf(jgSites, c.id, day); if (site && Math.hypot(site.x - x, site.z - z) < PC_SHOW_R) want = site; }
    if (!want || want.name !== pcHere?.site.name || pcHere.day !== day) {
      pcDrop(); pcHere = null;
      if (want) { const slips = slipsFor(want, day, ctOk(want.x, want.z)); if (slips) pcHere = { site: want, day, city: c.id, cn: c.name, slips }; }
      if (pcHere) pcDraw();
    }
    const ev = pcHere ? picnic.step({ city: pcHere.city, day, slips: pcHere.slips, x, z, now }) : null;
    if (ev?.type === 'pick') {
      pcMsg = `📜 쪽지 발견: 〈${ev.slip.prize}〉 당첨!`; pcMsgT = now + 4000; pcDraw();
      if (ev.all) { toast?.(`🎒 ${pcHere.cn} 소풍 보물찾기 쪽지 ${PC_N}장 모두 찾았어요 +${PICNIC_XP} XP`); try { reward?.(PICNIC_XP, 0); } catch {} }
      save();
    }
    pcBoxDraw(now, x, z);
    return ev;
  }
  function picnicCard() {
    const P = picnic.saved.prizes, K = Object.keys(P), C = picnic.doneCities();
    return {
      got: C.length >= 6, title: `${C.length >= 6 ? '🏆' : '🎒'} 소풍 보물찾기 (도시 ${C.length}곳)`,
      desc: (C.length ? C.map(k => `<span>${CITY_NAME[k] || k}</span>`).join(SEP) + '<br>' : '')
        + (K.length ? `📜 ${K.map(k => `<span>${k}</span>` + (P[k] > 1 ? ` <small>x${P[k]}</small>` : '')).join(SEP)}<br>` : '')
        + `<small><span>낮에 지방 도시 명소나 공원 가운데 그날의 소풍 자리에서 돌 밑 쪽지 ${PC_N}장 찾기</span> <span>(날마다 숨는 곳이 바뀌어요)</span></small>`,
    };
  }
  // 눈사람 만들기(snow-core.js): 지방 도시에 눈이 올 때(날씨 snow) 빈 땅(차도,물,지붕 밑 아님)을 걸으면 왼쪽 칸(아래에서 300 px: 연날리기,버스킹은
  // 눈 올 때 안 뜸). 단추로 굴리기 시작, 걸으면 공이 커지고, 몸통 놓기, 머리 굴려 얹기(키 없음). 만든 눈사람은 48시간 뒤 녹음(그 사이 조금씩 작아짐).
  // 300 m 안 눈사람 6개까지 + 굴리는 공을 구 InstancedMesh 1개(그리기 1번)로. 굴리는 동안만 프레임마다 그림(공이 발 앞을 따라옴)
  const snow = createSnow(core.saved), snBox = D.createElement('div');
  snBox.id = 'journey-snow';
  const sncss = D.createElement('style');
  sncss.textContent = '#journey-snow{position:fixed;left:16px;bottom:300px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(24,40,64,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-snow.on{opacity:1;transform:none;pointer-events:auto}#journey-snow button{margin:4px 4px 0 0;padding:3px 10px;border:0;border-radius:8px;background:#3b82c4;color:#fff;font:inherit;cursor:pointer}#journey-snow button[disabled]{opacity:.5;cursor:default}';
  D.head?.appendChild?.(sncss); D.body?.appendChild?.(snBox);
  const SN_CAP = 6 * PARTS_PER_MAN + 2;
  let snOk = false, snCity = null, snSig = '', snMsg = null, snMsgT = 0, snMesh = null, snRaf = 0, snDir = [0, 1], snPrev = null, snDrawSig = '';
  const snRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  snBox.addEventListener?.('click', e => { const b = e?.target?.closest?.('[data-snow]') || (e?.target?.dataset?.snow ? e.target : null); if (b) snowAct(b.dataset?.snow); });
  function snDrop() {
    if (snRaf && globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame(snRaf); snRaf = 0;
    if (!snMesh) return;
    G?.scene?.remove?.(snMesh); snMesh.geometry?.dispose?.(); snMesh.material?.dispose?.(); snMesh.dispose?.(); snMesh = null; snDrawSig = '';
  }
  // 그릴 것: 가까운 눈사람(녹는 만큼 작게) + 놓은 몸통 + 굴리는 공(발 앞)
  function snDraw(now = Date.now(), force = false) {
    const T = G?.THREE, p = G?.st?.pos; if (!T || !G?.scene || !p) return;
    const men = snow.near(p.x, p.z, 300).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, 6), r = snow.roll;
    const sig = men.map(m => m.t).join(',') + '|' + (r ? 1 : 0) + '|' + Math.floor(now / 6e5);
    if (!men.length && !r) { snDrop(); return; }
    if (!force && sig === snDrawSig && !r) return;
    snDrawSig = sig;
    if (!snMesh) {
      snMesh = new T.InstancedMesh(new T.SphereGeometry(1, 10, 8), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .95 }), SN_CAP);
      snMesh.name = 'journey-snow'; snMesh.frustumCulled = false; G.scene.add(snMesh);
    }
    const o = snDraw.o || (snDraw.o = { o: new T.Object3D(), c: new T.Color() }), put = (i, x, y, z, sx, sy, sz, yaw, col) => {
      o.o.position.set(x, y, z); o.o.rotation.set(0, yaw, 0); o.o.scale.set(sx, sy, sz); o.o.updateMatrix(); snMesh.setMatrixAt(i, o.o.matrix); snMesh.setColorAt(i, o.c.setHex(SNOW_COL[col]));
    };
    let i = 0;
    for (const m of men) {
      const k = 1 - snow.melted(m, now) * .4, gy = G.heightAt?.(m.x, m.z) ?? 0, cs = Math.cos(m.yaw), sn = Math.sin(m.yaw);
      for (const [sx, sy, sz, ox, oy, oz, col] of manParts(m.r1 * k, m.r2 * k)) put(i++, m.x + ox * cs + oz * sn, gy + oy, m.z - ox * sn + oz * cs, sx, sy, sz, m.yaw, col);
    }
    if (r?.body) { const b = r.body, gy = G.heightAt?.(b.x, b.z) ?? 0; put(i++, b.x, gy + b.r * .96, b.z, b.r, b.r * .96, b.r, 0, 'snow'); }
    if (r) { const d = r.r + .6, x = p.x + snDir[0] * d, z = p.z + snDir[1] * d; put(i++, x, (G.heightAt?.(x, z) ?? 0) + r.r * .96, z, r.r, r.r * .96, r.r, 0, 'snow'); }
    snMesh.count = i; snMesh.instanceMatrix.needsUpdate = true; if (snMesh.instanceColor) snMesh.instanceColor.needsUpdate = true;
  }
  function snLoop() {
    if (snRaf) return;
    const loop = () => { snRaf = 0; if (!snow.roll) return; snDraw(Date.now(), true); snRaf = snRafF(loop); };
    snRaf = snRafF(loop);
  }
  function snBoxDraw(now, x, z) {
    const r = snow.roll;
    let html = '';
    if (r) {
      const cm = Math.round(r.r * 200), ok = snow.canPlace(), far = r.phase === 'head' && Math.hypot(x - r.body.x, z - r.body.z) > SN_HEAD_R;
      html = (r.phase === 'body' ? `<b>⛄ 몸통 굴리는 중 ${cm}cm</b>` : `<b>⛄ 머리 굴리는 중 ${cm}cm</b>`)
        + `<div><small>${!snOk ? '눈 쌓인 빈 땅에서 굴려요' : !ok ? '걸으면 커져요' : far ? '몸통 가까이 가서 얹어요' : '걸으면 더 커져요'}</small></div>`
        + (snMsg && now < snMsgT ? `<div>${snMsg}</div>` : '')
        + `<button type="button" data-snow="place"${ok && !far ? '' : ' disabled'}>⛄ ${r.phase === 'body' ? '몸통 놓기' : '머리 얹기'}</button><button type="button" data-snow="stop">그만두기</button>`;
    } else if (snMsg && now < snMsgT) html = snMsg;
    else if (snOk) html = `<b>⛄ 눈사람 만들기</b><div><small>눈이 와요! 눈을 굴려 눈사람을 만들어 보세요</small></div><button type="button" data-snow="start">⛄ 굴리기 시작</button>`;
    if (html !== snSig) { snSig = html; snBox.innerHTML = html; }
    snBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkSnow(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    let wx = null; try { wx = G?.weather?.mode ?? null; } catch {}
    const c = onFoot ? core.cityAt(x, z) : null;
    snCity = c; snOk = !!c && wx === 'snow' && ctOk(x, z)(x, z);
    if (snPrev) { const dx = x - snPrev[0], dz = z - snPrev[1], d = Math.hypot(dx, dz); if (d > .3 && d < 15) snDir = [dx / d, dz / d]; }
    snPrev = [x, z];
    if (snow.melt(now)) save();
    if (snow.roll) {
      if (!onFoot || !c || c.id !== snow.roll.city) { snow.cancel(); snMsg = '<b>⛄ 눈덩이를 두고 왔어요</b>'; snMsgT = now + 3000; if (snRaf) { globalThis.cancelAnimationFrame?.(snRaf); snRaf = 0; } }
      else { snow.move(x, z, snOk); snLoop(); }
    }
    snDraw(now);
    snBoxDraw(now, x, z);
    return snOk;
  }
  function snowAct(act, now = Date.now()) {
    const p = G?.st?.pos; if (!p) return null;
    let ev = null;
    if (act === 'start') { if (!snOk || snow.roll) return null; ev = snow.start(snCity.id, p.x, p.z, now); snMsg = null; snLoop(); }
    else if (act === 'stop') { ev = snow.cancel(); snMsg = null; }
    else if (act === 'place') {
      const r = snow.roll; if (!r) return null;
      // 놓는 자리: 굴리던 공 자리(발 앞)
      const d = r.r + .6, x = p.x + snDir[0] * d, z = p.z + snDir[1] * d, yaw = Math.atan2(-snDir[0], -snDir[1]);
      ev = snow.place(r.phase === 'body' ? x : p.x, r.phase === 'body' ? z : p.z, yaw, now);
      if (ev?.type === 'done') {
        snMsg = `<b>⛄ 눈사람 완성! 키 ${ev.h}cm</b>` + (ev.rec ? ' <small>(이 도시 가장 큰 눈사람)</small>' : '') + `<div><small>${MELT_H}시간 뒤 녹아요</small></div>`; snMsgT = now + 5000;
        if (ev.first) { toast?.(`⛄ ${snCity?.name || CITY_NAME[ev.man.city] || ev.man.city} 첫 눈사람 완성: 키 ${ev.h}cm +${SNOW_XP} XP`); try { reward?.(SNOW_XP, 0); } catch {} }
        save();
      }
    }
    // 다 만들었거나 그만두면 굴리던 프레임도 멈춤
    if (!snow.roll && snRaf) { globalThis.cancelAnimationFrame?.(snRaf); snRaf = 0; }
    snDraw(now, true); snBoxDraw(now, p.x, p.z);
    return ev;
  }
  function snowCard() {
    const C = snow.saved.cities, K = Object.keys(C);
    return {
      got: K.length >= 6, title: `${K.length >= 6 ? '🏆' : '⛄'} 눈사람 (도시 ${K.length}곳)`,
      desc: (K.length ? K.map(k => `<span>${CITY_NAME[k] || k}</span> <small>${C[k].h}cm</small>`).join(SEP) + '<br>' : '')
        + `<small><span>지방 도시에 눈이 올 때 빈 땅에서 눈을 굴려 몸통과 머리를 쌓아요</span> <span>(${MELT_H}시간 뒤 녹아요)</span></small>`,
    };
  }
  // 밤바다 작은 불꽃 쇼(fire-core.js, 게임 속 행사): 밤 19~23시 KST 15분마다 90초, 지방 바닷가,호숫가,강변 정원 위(비,눈이면 쉼).
  // 2 km 안이면 불꽃이 보임(THREE.Points 1개, 그리기 1번, 쇼 중에만 프레임마다 시각으로 계산). 오른쪽 칸(아래에서 500 px: 소풍 보물찾기는 낮에만).
  // 600 m 안에서 시작 10초 안부터 끝까지 보면 자리마다 처음 +XP. 소리는 '도시 거리 소리'가 켜졌을 때만: 펑 소리가 거리/343 m/s 만큼 늦게(폴마다 0.8초 앞까지 예약)
  const fire = createFire(core.saved), fwSites = fireSites(CITY_DATA, toXZ), fwBox = D.createElement('div');
  fwBox.id = 'journey-fire';
  const fwcss = D.createElement('style');
  fwcss.textContent = '#journey-fire{position:fixed;right:16px;bottom:500px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(16,16,40,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-fire.on{opacity:1;transform:none}';
  D.head?.appendChild?.(fwcss); D.body?.appendChild?.(fwBox);
  const FW_MAX = 600;
  let fwSig = '', fwMsg = null, fwMsgT = 0, fwMesh = null, fwRaf = 0, fwCur = null, fwAudio = null, fwBuf = [];
  const fwRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  const fwKst = now => { const d = new Date(now + 9 * 36e5); return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds() + d.getUTCMilliseconds() / 1000 }; };
  function fwDrop() {
    if (fwRaf && globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame(fwRaf); fwRaf = 0;
    if (!fwMesh) return;
    G?.scene?.remove?.(fwMesh); fwMesh.geometry?.dispose?.(); fwMesh.material?.dispose?.(); fwMesh = null;
  }
  function fwDraw(now = Date.now()) {
    const T = G?.THREE, c = fwCur; if (!T || !G?.scene || !c) return;
    if (!fwMesh) {
      // 불티 크기는 화면 3 px 고정(거리에 따라 줄면 1.5 km 밖에선 1 px 아래로 사라짐)
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(FW_MAX * 3), 3)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(FW_MAX * 3), 3));
      fwMesh = new T.Points(g, new T.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      fwMesh.name = 'journey-fire'; fwMesh.frustumCulled = false; G.scene.add(fwMesh);
    }
    const t = (now - c.t0) / 1000, n = fwPointsAt(c.show, t, fwBuf, FW_MAX), P = fwMesh.geometry.attributes.position.array, C = fwMesh.geometry.attributes.color.array, gy = c.gy;
    for (let i = 0; i < n; i++) {
      const [x, y, z, col, a] = fwBuf[i];
      P[i * 3] = c.site.x + x; P[i * 3 + 1] = gy + y; P[i * 3 + 2] = c.site.z + z;
      C[i * 3] = ((col >> 16) & 255) / 255 * a; C[i * 3 + 1] = ((col >> 8) & 255) / 255 * a; C[i * 3 + 2] = (col & 255) / 255 * a;
    }
    fwMesh.geometry.setDrawRange(0, n); fwMesh.geometry.attributes.position.needsUpdate = true; fwMesh.geometry.attributes.color.needsUpdate = true;
  }
  function fwLoop() {
    if (fwRaf) return;
    const loop = () => { fwRaf = 0; if (!fwCur) return; const now = Date.now(); if ((now - fwCur.t0) / 1000 > FW_SHOW_S + 3) return; fwDraw(now); fwRaf = fwRafF(loop); };
    fwRaf = fwRafF(loop);
  }
  // 펑 소리: 소리 켬일 때만. 잡음 한 번 만들어 두고 불꽃마다 거리만큼 늦게
  const fwSndOn = () => { try { return !!JSON.parse(globalThis.localStorage?.getItem('seoulworld.ui.v1') || 'null')?.snd; } catch { return false; } };
  function fwSound(now, d) {
    const c = fwCur;
    if (!c || !fwSndOn() || D?.hidden) return 0;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    let ctx = null; try { ctx = globalThis.__koopAC ||= AC ? new AC() : null; } catch {} if (!ctx) return 0;
    if (ctx.state === 'suspended') { try { ctx.resume?.()?.catch?.(() => {}); } catch {} }
    if (!fwAudio || fwAudio.ctx !== ctx) {
      const len = Math.floor((ctx.sampleRate || 44100) * .9), buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100), ch = buf.getChannelData(0);
      let lp = 0; for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * .08; ch[i] = lp * 4 * Math.exp(-i / len * 6); }
      fwAudio = { ctx, buf };
    }
    const t = (now - c.t0) / 1000, delay = d / FW_SOUND_V, vol = .5 * Math.max(0, 1 - d / FW_SEE_R) ** 2;
    let n = 0;
    c.show.forEach((b, i) => {
      const hear = b.t + delay - t; if (c.heard.has(i) || hear < 0 || hear > .8) return;
      c.heard.add(i);
      const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = fwAudio.buf; g.gain.value = vol * (.7 + (b.n - 50) / 130);
      src.connect(g); g.connect(ctx.destination); src.start(ctx.currentTime + hear); src.onended = () => { try { src.disconnect(); g.disconnect(); } catch {} };
      n++;
    });
    return n;
  }
  function fwBoxDraw(now, near, d) {
    let html = '';
    const k = fwKst(now), c = fwCur, w = fire.watch;
    if (c) {
      const t = Math.min(FW_SHOW_S, Math.floor((now - c.t0) / 1000));
      html = `<b>🎆 밤바다 작은 불꽃 쇼</b><div><small>${t}/${FW_SHOW_S}초</small></div>`
        + `<div><small>${d > FW_WATCH_R ? `가까이(${FW_WATCH_R} m 안) 가서 끝까지 보면 도장` : w?.lost ? '너무 멀어졌어요' : w ? '끝까지 보는 중' : '다음 쇼는 처음부터 보세요'}</small></div>`;
    } else if (fwMsg && now < fwMsgT) html = fwMsg;
    else if (near) {
      const s = fwNextIn(k.h, k.m, k.s);
      if (s != null && s <= 300) html = `<b>🎆 밤바다 작은 불꽃 쇼</b><div><small>${Math.floor(s / 60)}분 ${Math.floor(s % 60)}초 뒤 시작</small></div>`;
    }
    if (html !== fwSig) { fwSig = html; fwBox.innerHTML = html; }
    fwBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkFire(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    let wx = null; try { wx = G?.weather?.mode ?? null; } catch {}
    const k = fwKst(now), sh = wx === 'rain' || wx === 'snow' ? null : fwShowAt(k.h, k.m, k.s), day = kstDay(now).key;
    let best = null; for (const t of fwSites) { const d = Math.hypot(t.x - x, t.z - z); if (d < FW_SEE_R && (!best || d < best.d)) best = { site: t, d }; }
    const key = sh && best ? `${best.site.name}|${day}|${sh.slot}` : null;
    if (key !== fwCur?.key) {
      fwDrop(); fwCur = null;
      if (key) fwCur = { key, site: best.site, show: fwShowFor(best.site.name, day, sh.slot), t0: now - sh.t * 1000, gy: G?.heightAt?.(best.site.x, best.site.z) ?? 0, heard: new Set() };
    }
    if (fwCur) { fwDraw(now); fwLoop(); }
    const ev = fire.step(fwCur && onFoot ? { site: fwCur.site, key: fwCur.key, t: sh.t, d: best.d, now } : { now });
    if (ev?.type === 'seen') {
      fwMsg = '<b>🎆 불꽃 쇼를 끝까지 봤어요</b>'; fwMsgT = now + 4000;
      if (ev.first) { toast?.(`🎆 ${ev.w.site} 작은 불꽃 쇼 끝까지 봤어요 (불꽃 쇼 ${ev.n}곳) +${FIRE_XP} XP`); try { reward?.(FIRE_XP, 0); } catch {} }
      save();
    }
    fwSound(now, best?.d ?? FW_SEE_R);
    fwBoxDraw(now, !!best && onFoot && !(wx === 'rain' || wx === 'snow'), best?.d ?? Infinity);
    return ev;
  }
  function fireCard() {
    const S = fire.saved.sites, K = Object.keys(S);
    return {
      got: K.length >= fwSites.length, title: `${K.length >= fwSites.length ? '🏆' : '🎆'} 밤바다 작은 불꽃 쇼 (${K.length}/${fwSites.length}곳)`,
      desc: (K.length ? K.map(k => `<span>${k}</span>`).join(SEP) + '<br>' : '')
        + `<small><span>밤 7시부터 11시까지 15분마다 지방 바닷가나 호숫가에서 90초 동안</span> <span>(게임 속 행사)</span></small>`,
    };
  }
  // 돌탑 쌓기(stone-core.js): 지방 도시 숲,공원,바위 땅(coverAt 1,2,6, 차도,물,지붕 밑 아님)을 걸으면 왼쪽 칸(아래에서 580 px: 다른 칸과 안 겹침).
  // 단추로 시작하면 발 앞에 바닥 돌, 다음 돌은 탑 위에서 흔들리고 '올리기'를 누른 순간 가운데 가까우면 얹힘(키 없음). 빗나가면 그 돌만 굴러떨어지고 끝.
  // 돌 3개 넘는 탑은 세상에 남음. 300 m 안 탑 6개까지 + 쌓는 탑 + 흔들리는 돌 + 떨어지는 돌을 InstancedMesh 1개(그리기 1번)로. 쌓는 동안,떨어지는 동안만 프레임
  const stones = createStones(core.saved), stBox = D.createElement('div');
  stBox.id = 'journey-stone';
  const stcss = D.createElement('style');
  stcss.textContent = '#journey-stone{position:fixed;left:16px;bottom:580px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(40,36,30,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-stone.on{opacity:1;transform:none;pointer-events:auto}#journey-stone button{margin:4px 4px 0 0;padding:3px 10px;border:0;border-radius:8px;background:#7a6a55;color:#fff;font:inherit;cursor:pointer}#journey-stone button[disabled]{opacity:.5;cursor:default}';
  D.head?.appendChild?.(stcss); D.body?.appendChild?.(stBox);
  const ST_CAP = 7 * ST_MAX + 2;
  let stOk = false, stCity = null, stSig = '', stMsg = null, stMsgT = 0, stMesh = null, stRaf = 0, stDir = [0, 1], stPrev = null, stDrawSig = '', stFall = null;
  const stRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  stBox.addEventListener?.('click', e => { const b = e?.target?.closest?.('[data-stone]') || (e?.target?.dataset?.stone ? e.target : null); if (b) stoneAct(b.dataset?.stone); });
  function stStop() { if (stRaf) globalThis.cancelAnimationFrame?.(stRaf); stRaf = 0; }
  function stDrop() {
    stStop();
    if (!stMesh) return;
    G?.scene?.remove?.(stMesh); stMesh.geometry?.dispose?.(); stMesh.material?.dispose?.(); stMesh.dispose?.(); stMesh = null; stDrawSig = '';
  }
  // 그릴 것: 가까운 탑 + 쌓는 탑 + 흔들리는 돌 + 떨어지는 돌(FALL_S 초)
  function stDraw(now = Date.now(), force = false) {
    const T = G?.THREE, p = G?.st?.pos; if (!T || !G?.scene || !p) return;
    const towers = stones.near(p.x, p.z, 300).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, 6), b = stones.build;
    if (stFall && (now - stFall.t) / 1000 > ST_FALL_S) stFall = null;
    const moving = !!b || !!stFall, sig = towers.map(t => t.t).join(',') + '|' + (moving ? 1 : 0);
    if (!towers.length && !moving) { stDrop(); return; }
    if (!force && sig === stDrawSig && !moving) return;
    stDrawSig = sig;
    if (!stMesh) {
      stMesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9, flatShading: true }), ST_CAP);
      stMesh.name = 'journey-stone'; stMesh.frustumCulled = false; G.scene.add(stMesh);
    }
    const o = stDraw.o || (stDraw.o = { o: new T.Object3D(), c: new T.Color() });
    let i = 0;
    const put = (x, y, z, r, yaw, k) => {
      o.o.position.set(x, y, z); o.o.rotation.set(0, yaw, 0); o.o.scale.set(r * 1.1, r * ST_FLAT, r); o.o.updateMatrix(); stMesh.setMatrixAt(i, o.o.matrix); stMesh.setColorAt(i, o.c.setHex(STONE_COL[k % STONE_COL.length])); i++;
    };
    // 탑 하나: 돌마다 아래 돌 높이를 쌓아 올림. 돌려줌 맨 위 돌 윗면 높이
    const tower = (t, s) => {
      const gy = G.heightAt?.(t.x, t.z) ?? 0; let y = gy;
      s.forEach(([dx, dz, r, yaw], k) => { put(t.x + dx, y + r * ST_FLAT, t.z + dz, r, yaw, k); y += r * 2 * ST_FLAT; });
      return y;
    };
    for (const t of towers) tower(t, t.s);
    if (b) {
      const top = tower(b, b.s), k = b.s.length, [dx, dz] = stSwayAt(b, now), below = b.s[k - 1], r = stRadiusOf(k);
      put(b.x + below[0] + dx, top + r * ST_FLAT, b.z + below[1] + dz, r, now / 4000, k);
    }
    if (stFall) {
      // 탑 위에서 흔들리던 쪽으로 미끄러져 땅으로 떨어짐
      const f = stFall, u = (now - f.t) / 1000, len = Math.hypot(f.ax, f.az) || 1, out = f.dir * (.6 + 1.5 * u), gy = G.heightAt?.(f.x, f.z) ?? 0;
      const y = Math.max(gy + f.r * ST_FLAT, f.y - 4.9 * u * u);
      put(f.x + f.dx + f.ax / len * out, y, f.z + f.dz + f.az / len * out, f.r, u * 6, f.k);
    }
    stMesh.count = i; stMesh.instanceMatrix.needsUpdate = true; if (stMesh.instanceColor) stMesh.instanceColor.needsUpdate = true;
  }
  function stLoop() {
    if (stRaf) return;
    const loop = () => { stRaf = 0; if (!stones.build && !stFall) return; stDraw(Date.now(), true); if (stones.build || stFall) stRaf = stRafF(loop); };
    stRaf = stRafF(loop);
  }
  // 탑이 끝났을 때(다 쌓음,떨어짐,두고 옴): 메시지, 처음이면 +XP
  function stEnded(ev, now, head) {
    if (ev?.kept) {
      stMsg = `<b>${head}</b><div><small>돌탑 키 ${ev.h}cm, 돌 ${ev.n}개</small></div>` + (ev.rec ? '<div><small>이 도시 가장 높은 돌탑</small></div>' : '');
      if (ev.first) { toast?.(`🪨 ${stCity?.name || CITY_NAME[ev.tower.city] || ev.tower.city} 첫 돌탑: 돌 ${ev.n}개 +${STONE_XP} XP`); try { reward?.(STONE_XP, 0); } catch {} }
      save();
    } else stMsg = `<b>${head}</b><div><small>돌 ${ST_MIN}개는 쌓아야 탑이 남아요</small></div>`;
    stMsgT = now + 5000;
  }
  function stBoxDraw(now) {
    const b = stones.build;
    let html = '';
    if (b) {
      const n = b.s.length;
      html = `<b>🪨 돌탑 쌓는 중: 돌 ${n}개</b><div><small>흔들리는 돌이 가운데 올 때 올리세요</small></div>`
        + (stMsg && now < stMsgT ? `<div>${stMsg}</div>` : '')
        + `<button type="button" data-stone="drop">🪨 올리기</button><button type="button" data-stone="finish"${n >= ST_MIN ? '' : ' disabled'}>다 쌓았어요</button><button type="button" data-stone="stop">그만두기</button>`;
    } else if (stMsg && now < stMsgT) html = stMsg;
    else if (stOk) html = `<b>🪨 돌탑 쌓기</b><div><small>납작한 돌을 하나씩 올려 탑을 쌓아 보세요</small></div><button type="button" data-stone="start">🪨 쌓기 시작</button>`;
    if (html !== stSig) { stSig = html; stBox.innerHTML = html; }
    stBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkStone(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const c = onFoot ? core.cityAt(x, z) : null;
    let cv = 0; try { cv = G?.coverAt?.(x, z) ?? 0; } catch {}
    stCity = c; stOk = !!c && STONE_COVER.has(cv) && ctOk(x, z)(x, z);
    if (stPrev) { const dx = x - stPrev[0], dz = z - stPrev[1], d = Math.hypot(dx, dz); if (d > .3 && d < 15) stDir = [dx / d, dz / d]; }
    stPrev = [x, z];
    const b = stones.build;
    if (b && (!onFoot || !c || c.id !== b.city || Math.hypot(x - b.x, z - b.z) > ST_NEAR * 2)) {
      const ev = stones.finish(now); stStop();
      stEnded(ev, now, ev?.kept ? '🪨 쌓던 돌탑을 두고 왔어요' : '🪨 쌓던 돌을 두고 왔어요');
    }
    stDraw(now);
    stBoxDraw(now);
    return stOk;
  }
  function stoneAct(act, now = Date.now()) {
    const p = G?.st?.pos; if (!p) return null;
    let ev = null;
    if (act === 'start') {
      if (!stOk || stones.build) return null;
      // 바닥 돌 자리: 발 앞 1.2 m
      ev = stones.start(stCity.id, p.x + stDir[0] * 1.2, p.z + stDir[1] * 1.2, now); stMsg = null; stFall = null; stLoop();
    } else if (act === 'stop') { ev = stones.cancel(); stMsg = null; stStop(); }
    else if (act === 'finish') {
      const b = stones.build; if (!b || b.s.length < ST_MIN) return null;
      ev = stones.finish(now); stStop(); stEnded(ev, now, '🪨 돌탑 완성!');
    } else if (act === 'drop') {
      const b = stones.build; if (!b) return null;
      const k = b.s.length, top = (G.heightAt?.(b.x, b.z) ?? 0) + b.s.reduce((a, s) => a + s[2] * 2 * ST_FLAT, 0), [ax, az] = stSwayAt(b, now);
      ev = stones.drop(now);
      if (ev?.type === 'on') { stMsg = null; stLoop(); }
      else if (ev?.type === 'fell') {
        stFall = { x: b.x, z: b.z, dx: b.s[k - 1][0] + ax, dz: b.s[k - 1][1] + az, ax, az, dir: 1, r: ev.fell.r, y: top + ev.fell.r * ST_FLAT, t: now, k };
        stEnded(ev, now, '🪨 돌이 굴러떨어졌어요'); stLoop();
      } else if (ev?.type === 'done') { stStop(); stEnded(ev, now, '🪨 돌탑 완성!'); }
    }
    stDraw(now, true); stBoxDraw(now);
    return ev;
  }
  function stoneCard() {
    const C = stones.saved.cities, K = Object.keys(C);
    return {
      got: K.length >= 6, title: `${K.length >= 6 ? '🏆' : '🪨'} 돌탑 (도시 ${K.length}곳)`,
      desc: (K.length ? K.map(k => `<span>${CITY_NAME[k] || k}</span> <small>돌 ${C[k].n}개</small>`).join(SEP) + '<br>' : '')
        + `<small><span>지방 도시 숲이나 공원, 바위 땅에서 흔들리는 돌을 하나씩 올려요</span> <span>(돌 ${ST_MIN}개부터 탑이 남아요)</span></small>`,
    };
  }
  // 물웅덩이 첨벙(puddle-core.js): 지방 도시에 비가 오면 빈 땅(차도,물,지붕 밑 아님)에 그날 정해진 물웅덩이, 비 그치면 15분 동안 줄어들다 마름.
  // 걸어서 밟으면 첨벙(폴 사이 지나간 선분으로 판정, 물결은 밟은 순간부터). 왼쪽 칸(아래에서 300 px: 연날리기,버스킹은 비 오면 안 뜨고 눈사람은 눈 올 때만).
  // 40 m 안 웅덩이 60개까지 + 물결 6개를 원판 InstancedMesh 1개(그리기 1번)로. 물결이 있을 때만 프레임. 소리는 '도시 거리 소리' 켬일 때만
  const puddles = createPuddles(core.saved), pdBox = D.createElement('div');
  pdBox.id = 'journey-puddle';
  const pdcss = D.createElement('style');
  pdcss.textContent = '#journey-puddle{position:fixed;left:16px;bottom:300px;z-index:39;max-width:min(250px,72vw);padding:8px 12px;border-radius:10px;background:rgba(28,44,60,.86);color:#fff;font-size:13px;line-height:1.5;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}#journey-puddle.on{opacity:1;transform:none}';
  D.head?.appendChild?.(pdcss); D.body?.appendChild?.(pdBox);
  const PD_R = 40, PD_MAX = 60, PD_RIP = 6, PD_COL = 0x26313c, PD_RCOL = 0xd2dde8;
  let pdLastRain = null, pdPrev = null, pdSet = null, pdSetKey = '', pdMesh = null, pdRaf = 0, pdRips = [], pdSig = '', pdDrawSig = '', pdCity = null, pdAudio = null, pdHad = false;
  const pdRafF = f => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(f) : setTimeout(() => f(Date.now()), 16));
  function pdDrop() {
    if (pdRaf) globalThis.cancelAnimationFrame?.(pdRaf); pdRaf = 0;
    if (!pdMesh) return;
    G?.scene?.remove?.(pdMesh); pdMesh.geometry?.dispose?.(); pdMesh.material?.dispose?.(); pdMesh.dispose?.(); pdMesh = null; pdDrawSig = '';
  }
  function pdDraw(now, k, force = false) {
    const T = G?.THREE, p = G?.st?.pos; if (!T || !G?.scene || !p) return;
    pdRips = pdRips.filter(r => (now - r.t) / 1000 < PD_RIPPLE_S);
    const list = (pdSet || []).map(q => [q, Math.hypot(q.x - p.x, q.z - p.z)]).filter(a => a[1] <= PD_R).sort((a, b) => a[1] - b[1]).slice(0, PD_MAX).map(a => a[0]);
    if ((!list.length || k <= 0) && !pdRips.length) { pdDrop(); return; }
    // 물결 수도 넣어야 물결이 끝났을 때(프레임이 멈춰도) 다시 그림
    const sig = list.map(q => q.id).join(',') + '|' + Math.round(k * 20) + '|' + pdRips.length;
    if (!force && !pdRips.length && sig === pdDrawSig) return;
    pdDrawSig = sig;
    if (!pdMesh) {
      // 원판(눕힌 원): 매끈하고 어두운 물(환경광 반사), 바닥 위로 살짝 + 깊이 쓰지 않음
      const g = new T.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2);
      pdMesh = new T.InstancedMesh(g, new T.MeshStandardMaterial({ color: 0xffffff, roughness: .08, metalness: .45, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), PD_MAX + PD_RIP);
      pdMesh.name = 'journey-puddle'; pdMesh.frustumCulled = false; pdMesh.renderOrder = 1; G.scene.add(pdMesh);
    }
    const o = pdDraw.o || (pdDraw.o = { o: new T.Object3D(), c: new T.Color(), a: new T.Color(PD_COL), b: new T.Color(PD_RCOL) });
    let i = 0;
    const put = (x, z, sx, sz, yaw, dy, col) => {
      o.o.position.set(x, (G.heightAt?.(x, z) ?? 0) + .03 + dy, z); o.o.rotation.set(0, yaw, 0); o.o.scale.set(sx, 1, sz); o.o.updateMatrix();
      pdMesh.setMatrixAt(i, o.o.matrix); pdMesh.setColorAt(i, col); i++;
    };
    if (k > 0) for (const q of list) put(q.x, q.z, q.r * k, q.r * k * q.sq, q.yaw, 0, o.a);
    // 물결: 밟은 웅덩이에서 퍼지며 밝은 빛이 웅덩이 색으로 바램
    for (const r of pdRips.slice(-PD_RIP)) {
      const u = Math.max(0, (now - r.t) / 1000) / PD_RIPPLE_S, s = r.r * (1 + (r.big ? 1.6 : 1) * u);
      put(r.x, r.z, s, s, 0, .005, o.c.copy(o.b).lerp(o.a, u));
    }
    pdMesh.count = i; pdMesh.instanceMatrix.needsUpdate = true; if (pdMesh.instanceColor) pdMesh.instanceColor.needsUpdate = true;
  }
  function pdLoop() {
    if (pdRaf) return;
    const loop = () => { pdRaf = 0; const now = Date.now(); pdDraw(now, pdWetK(pdRain(), pdLastRain, now), true); if (pdRips.length) pdRaf = pdRafF(loop); };
    pdRaf = pdRafF(loop);
  }
  const pdRain = () => { try { return G?.weather?.mode === 'rain'; } catch { return false; } };
  // 첨벙 소리: 소리 켬일 때만(버스킹,불꽃과 같은 확인). 짧은 잡음 하나를 만들어 두고 크기만 바꿈
  const pdSndOn = () => { try { return !!JSON.parse(globalThis.localStorage?.getItem('seoulworld.ui.v1') || 'null')?.snd; } catch { return false; } };
  function pdSound(big) {
    if (!pdSndOn() || D?.hidden) return;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    let ctx = null; try { ctx = globalThis.__koopAC ||= AC ? new AC() : null; } catch {} if (!ctx) return;
    if (ctx.state === 'suspended') { try { ctx.resume?.()?.catch?.(() => {}); } catch {} }
    if (!pdAudio || pdAudio.ctx !== ctx) {
      const len = Math.floor((ctx.sampleRate || 44100) * .35), buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100), ch = buf.getChannelData(0);
      let hp = 0, prev = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; hp = .7 * (hp + w - prev); prev = w; ch[i] = hp * Math.exp(-i / len * 7) * (1 + .6 * Math.sin(i / 9)); }
      pdAudio = { ctx, buf };
    }
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = pdAudio.buf; g.gain.value = big ? .32 : .18; src.playbackRate.value = big ? .85 : 1.1;
    src.connect(g); g.connect(ctx.destination); src.start(); src.onended = () => { try { src.disconnect(); g.disconnect(); } catch {} };
  }
  function pdBoxDraw(now, k, raining) {
    let html = '';
    if (pdCity && k > 0) {
      const c = puddles.saved.cities[pdCity.id], run = puddles.run, cb = puddles.comboLive(now);
      html = `<b>☔ 물웅덩이 첨벙</b>`
        + `<div><small>${!raining ? '비가 그쳤어요: 웅덩이가 마르는 중' : run ? (cb >= 2 ? `첨벙 ${run}번, 연속 ${cb}번` : `첨벙 ${run}번`) : '웅덩이를 밟아 보세요'}</small></div>`
        + (c && !c.t ? `<div><small>이 도시 첨벙 ${c.n}/${PD_GOAL}</small></div>` : '');
    }
    if (html !== pdSig) { pdSig = html; pdBox.innerHTML = html; }
    pdBox.classList[html ? 'add' : 'remove']('on');
  }
  function checkPuddle(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd && toastLevel !== 'off';
    const raining = pdRain(); if (raining) pdLastRain = now;
    const c = core.cityAt(x, z), k = c ? pdWetK(raining, pdLastRain, now) : 0;
    if (!c || k <= 0 || c.id !== pdCity?.id) { if (pdHad) puddles.reset(); pdHad = false; }
    pdCity = c && k > 0 ? c : null;
    if (!pdCity) { pdSet = null; pdSetKey = ''; pdPrev = null; pdDraw(now, 0); pdBoxDraw(now, 0, raining); return null; }
    // 웅덩이 목록: 10 m 칸을 옮길 때만 다시(빈 땅 확인이 비쌈)
    const day = kstDay(now).key, key = `${c.id}|${day}|${Math.floor(x / 10)}|${Math.floor(z / 10)}`;
    if (key !== pdSetKey) { pdSetKey = key; const ok = ctOk(x, z); pdSet = puddlesNear(x, z, PD_R + 12, day, ok); }
    let evs = [];
    if (pdPrev && onFoot) {
      const [ax, az, at] = pdPrev, d = Math.hypot(x - ax, z - az), dt = Math.max(1, now - at);
      if (d > .2 && d < 15) {
        const hits = [];
        for (const q of pdSet) { const f = pdSegHit(ax, az, x, z, q, k); if (f >= 0) hits.push({ p: q, t: at + f * dt }); }
        hits.sort((a, b) => a.t - b.t);
        const big = d / (dt / 1000) > 3;
        evs = puddles.step(c.id, hits, now);
        for (const e of evs) {
          pdHad = true; pdRips.push({ x: e.p.x, z: e.p.z, r: e.p.r * k, t: e.t, big }); pdSound(big);
          if (e.goal) { toast?.(`☔ ${c.name || CITY_NAME[c.id] || c.id} 물웅덩이 첨벙 ${PD_GOAL}번 +${PUDDLE_XP} XP`); try { reward?.(PUDDLE_XP, 0); } catch {} }
        }
        if (evs.length) save();
      }
    }
    pdPrev = onFoot ? [x, z, now] : null;
    pdDraw(now, k, evs.length > 0);
    if (pdRips.length) pdLoop();
    pdBoxDraw(now, k, raining);
    return evs;
  }
  function puddleCard() {
    const C = puddles.saved.cities, K = Object.keys(C).filter(k => C[k].t);
    return {
      got: K.length >= 6, title: `${K.length >= 6 ? '🏆' : '☔'} 물웅덩이 첨벙 (도시 ${K.length}곳)`,
      desc: (K.length ? K.map(k => `<span>${CITY_NAME[k] || k}</span> <small>연속 ${C[k].best}번</small>`).join(SEP) + '<br>' : '')
        + `<small><span>지방 도시에 비가 오면 빈 땅의 물웅덩이를 밟아요</span> <span>(도시마다 첨벙 ${PD_GOAL}번, 그친 뒤 ${PD_DRY_MIN}분이면 말라요)</span></small>`,
    };
  }
  // 퀘스트 창 '전국 도시' 탭: 교통 패스 카드(6칸, 받은 칸에 노선 번호)
  function passCard() {
    const p = pass.progress();
    return {
      got: p.done, title: `${p.done ? '🏆' : '🚌'} 지역 교통 패스 (${Math.min(p.got, PASS_GOAL)}/${PASS_GOAL})`,
      desc: pass.items().map(i => `${i.got ? '✅' : '⬜'} <span>${CITY_NAME[i.city] || i.city}</span>${i.no ? ` <span>🚌 ${i.no}</span>` : ''}`).join(SEP)
        + `<br>광역시에서 정류장에 선 버스 옆에서 B 키로 타고 300 m쯤 가면 도장, ${PASS_GOAL}곳이면 완성`,
    };
  }
  // 오일장(market-core.js, 데이터는 뉴스 앱과 같은 korea.json o5): 장날이면 가까이 왔을 때 알림 한 번(하루에 장마다),
  // 장 서는 시각(mkt.h)에 장 자리 700 m 안이면 가장 가까운 도로 양쪽 가장자리에 노점 10칸(천막, 좌판, 기둥: InstancedMesh 3개, 그리기 3번). 멀어지거나 장이 끝나면 dispose
  // 업적(장 구경, 축제 구경) 기록 칸: 저장된 값이 물건이 아니면 새로
  const VISIT_M = 400, savedObj = k => (core.saved[k] && typeof core.saved[k] === 'object' && !Array.isArray(core.saved[k]) ? core.saved[k] : (core.saved[k] = {}));
  const market = createMarketCore(MARKET_DATA, toXZ), mkSeen = new Set();
  let stalls = null;
  const dsTxt = m => m.ds.map(d => d || 10).join(',');
  function dropStalls() {
    if (!stalls) return;
    G?.scene?.remove?.(stalls.group);
    for (const o of stalls.group.children) { o.geometry?.dispose?.(); o.material?.dispose?.(); o.dispose?.(); }
    stalls = null;
  }
  function buildStalls(m, road) {
    const T = G.THREE, spots = market.layoutFit(road), n = spots.length, grp = new T.Group(), dm = new T.Object3D(), col = new T.Color();
    grp.name = 'journey-market-stalls';
    const mk = (geo, color, count) => { const im = new T.InstancedMesh(geo, new T.MeshStandardMaterial({ color, roughness: .85 }), count); im.frustumCulled = false; grp.add(im); return im; };
    const roof = mk(new T.BoxGeometry(2.8, .12, 2.2), 0xffffff, n), table = mk(new T.BoxGeometry(2.4, .8, 1.2), 0x8a6a48, n), pole = mk(new T.BoxGeometry(.08, 2.3, .08), 0x6b7280, n * 2);
    const ROOF = [0xd94b3d, 0x2f6fb5, 0x3c9a5f, 0xe39b2d, 0xf2f2ee];
    spots.forEach(([x, z, yaw], i) => {
      const y = G.heightAt?.(x, z) ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
      const put = (im, j, ox, oy, oz) => { dm.position.set(x + ox * c + oz * sn, y + oy, z - ox * sn + oz * c); dm.rotation.set(0, yaw, 0); dm.updateMatrix(); im.setMatrixAt(j, dm.matrix); };
      put(roof, i, 0, 2.35, 0); put(table, i, 0, .4, -.2);
      put(pole, i * 2, 1.3, 1.15, -1.0); put(pole, i * 2 + 1, -1.3, 1.15, -1.0);
      roof.setColorAt(i, col.setHex(ROOF[i % ROOF.length]));
    });
    for (const im of [roof, table, pole]) im.instanceMatrix.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
    G.scene.add(grp);
    // 콘솔 확인용 노점 위치(위도, 경도): (await __game.loadCities()).stalls.at
    stalls = { m, group: grp, n, road: { x: road.x, z: road.z, w: road.w }, at: spots.map(([x, z]) => [x, z]) };
  }
  function checkMarket(x, z, now = Date.now()) {
    const m = market.nearToday(x, z, now), K = kstDay(now), H = market.hours;
    if (m && !mkSeen.has(m.name + K.key)) {
      mkSeen.add(m.name + K.key);
      toast?.(`🧺 오늘은 ${m.name} 장날 (${dsTxt(m)}일장, ${H[0]}~${H[1]}시, 추정)`);
    }
    // 업적용 장 구경 기록(알림 없이): 장 서는 시간에 장터 VISIT_M 안
    if (m && market.open(now) && Math.hypot(m.x - x, m.z - z) < VISIT_M) { const v = savedObj('mktv'); if (!v[m.name]) { v[m.name] = K.key; save(); } }
    if (stalls && (!market.isDay(stalls.m, now) || !market.open(now) || Math.hypot(stalls.m.x - x, stalls.m.z - z) > DROP_R)) dropStalls();
    if (!stalls && m && market.open(now) && Math.hypot(m.x - x, m.z - z) < PROP_R && G?.THREE && G?.scene) {
      // 넓은 장 길 먼저(market-core pickRoad), 없으면 근처 길이 충분히 불러와진 뒤(MIN_SEGS)에만 가장 가까운 길: 순간이동 직후
      // 청크가 덜 들어온 때 골목을 잡아 굳히지 않게. roadSegsAround 가 없는 streamer 는 예전처럼 가장 가까운 길
      let segs = null; try { segs = G.streamer?.roadSegsAround?.(m.x, m.z, MK_PICK_R, 5) || null; } catch {}
      let road = segs ? market.pickRoad(segs, m.x, m.z) : null;
      if (!road && (!segs || segs.length >= MK_MIN_SEGS)) road = G.streamer?.nearestRoad?.(m.x, m.z, 250);
      if (road) buildStalls(m, road);
    }
    return m;
  }
  // 장날 흥정(haggle-core.js): 장 서는 시간에 노점(stalls.at) HAGGLE_R 안을 걸을 때(운전 중 아님) Shift+H 로 흥정 한 장면.
  // 알림은 장마다 하루 한 번. 키는 노점 가까이 있을 때만 잡음(평소 H 는 키 막대 숨기기). 돈은 오가지 않음, 장마다 처음 한 번 XP
  const haggle = createHaggle(core.saved), hgSeen = new Set();
  let hgOn = false;
  const hgAt = (x, z, now) => (stalls && G?.st?.mode !== 'drive' && market.open(now) && market.isDay(stalls.m, now) && nearStall(stalls.at, x, z) != null ? stalls.m : null);
  const hgKd = e => {
    if (!keyIs(GUIDE_KEYS.haggle, e)) return;
    if (G?.st?.mode === 'drive') return;
    const ae = D.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    e.preventDefault?.(); e.stopImmediatePropagation?.();
    if (!e.repeat) haggleNow();
  };
  function checkHaggle(x, z, now = Date.now()) {
    const m = hgAt(x, z, now), K = kstDay(now);
    if (m && !hgSeen.has(m.name + K.key)) { hgSeen.add(m.name + K.key); toast?.(`🧺 ${m.name} 노점: Shift+H 로 흥정해 보기`); }
    if (!!m !== hgOn) { hgOn = !!m; globalThis[hgOn ? 'addEventListener' : 'removeEventListener']?.('keydown', hgKd, true); }
    return m;
  }
  // 내가 묻는 말, 상인의 대답(1.2 s 뒤), 깎은 값(2.4 s 뒤). 돈은 그대로(보여 주기만)
  function haggleNow(x = G?.st?.pos?.x, z = G?.st?.pos?.z, now = Date.now()) {
    const m = Number.isFinite(x) ? hgAt(x, z, now) : null;
    if (!m) { toast?.('🤝 흥정은 장날 노점 가까이에서 걸을 때 Shift+H'); return null; }
    const ev = haggle.haggle(m.name, kstDay(now).key);
    if (ev.again) { toast?.(`🧑‍🌾 ${ev.line}`); return ev; }
    toast?.(`🙋 ${ev.ask}`);
    setTimeout(() => toast?.(`🧑‍🌾 ${ev.yes}`), 1200);
    const p = ev.price.toLocaleString(), f = ev.final.toLocaleString(), c = ev.cut.toLocaleString();
    setTimeout(() => (ev.first ? toast?.(`🤝 흥정: ${ev.icon} ${ev.name} ${p}원 > ${f}원 (${c}원 깎음) +${HAGGLE_XP} XP`) : toast?.(`🤝 흥정: ${ev.icon} ${ev.name} ${p}원 > ${f}원 (${c}원 깎음)`)), 2400);
    if (ev.first) try { reward?.(HAGGLE_XP, 0); } catch {}
    save();
    return ev;
  }
  // 마지막 흥정 한 줄(장 카드 아래)
  function hgLine() {
    const h = haggle.log[0];
    if (!h) return '';
    return `<br><small><span>🤝 최근 흥정:</span> <span>${h.m}</span> <span>${h.icon} ${h.name}</span> <span>${h.price.toLocaleString()}원 > ${h.final.toLocaleString()}원</span></small>`;
  }
  // 퀘스트 창 '전국 도시' 탭: 오늘 장 서는 곳 카드 하나, '가장 가까운 장으로'
  function marketCard(x, z, now = Date.now()) {
    const L = market.today(now), K = kstDay(now);
    let nx = null, bd = Infinity;
    for (const m of L) { const d = Math.hypot(m.x - x, m.z - z); if (d < bd) { bd = d; nx = m; } }
    return {
      got: false, title: `🧺 오늘 장 서는 곳 (${K.d}일)`, haggle: hgLine(),
      desc: L.map(m => `<span>${m.name}</span>`).join(SEP) + `<br>닷새마다 서는 장, ${market.hours[0]}~${market.hours[1]}시 (추정)`,
      go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
    };
  }
  // 지역 축제 달력(festival-core.js, 데이터는 뉴스 앱과 같은 korea.json fest, 기간 추정, 이름은 장소 + 주제):
  // 기간 안이면 그 도시 도착 배너에 한 줄, 도시 목록 밖 축제(화천, 태백, 함평)는 4 km 안에서 알림 한 번(하루에 축제마다).
  // 축제 자리 900 m 안이면 가장 가까운 도로를 가로질러 등불 줄(기둥, 등, 줄: InstancedMesh 3개, 그리기 3번), 1.3 km 밖이나 기간이 끝나면 dispose
  const fest = createFestivalCore(FEST_DATA, toXZ), fSeen = new Set();
  const festCity = new Map(fest.fests.map(f => [f.id, core.cityAt(f.x, f.z)?.id || null]));
  let deco = null;
  const festLine = f => `${f.icon} 지금 축제 기간: <span>${f.name}</span> <span>(${f.season}, 추정)</span>`;
  function dropDeco() {
    if (!deco) return;
    G?.scene?.remove?.(deco.group);
    for (const o of deco.group.children) { o.geometry?.dispose?.(); o.material?.dispose?.(); o.dispose?.(); }
    deco = null;
  }
  function buildDeco(f, road) {
    const T = G.THREE, L = fest.layout(road), grp = new T.Group(), dm = new T.Object3D(), col = new T.Color();
    grp.name = 'journey-festival-lanterns';
    const mk = (geo, mat, count) => { const im = new T.InstancedMesh(geo, mat, count); im.frustumCulled = false; grp.add(im); return im; };
    const pole = mk(new T.BoxGeometry(.12, 6.3, .12), new T.MeshStandardMaterial({ color: 0x5b6470, roughness: .8 }), L.poles.length);
    const lamp = mk(new T.BoxGeometry(.42, .55, .42), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .6, emissive: 0x3a2208, emissiveIntensity: 1 }), L.lanterns.length);
    const rope = mk(new T.BoxGeometry(1, .03, .03), new T.MeshStandardMaterial({ color: 0x2b2b2b, roughness: .9 }), L.ropes.length);
    const put = (im, j, x, y, z, yaw = 0, sx = 1) => { dm.position.set(x, y, z); dm.rotation.set(0, yaw, 0); dm.scale.set(sx, 1, 1); dm.updateMatrix(); im.setMatrixAt(j, dm.matrix); };
    const h = (x, z) => G.heightAt?.(x, z) ?? 0;
    L.poles.forEach(([x, z], i) => put(pole, i, x, h(x, z) + 3.15, z));
    const LC = [0xe0443a, 0xf2b630, 0x3f7fd1, 0x46a85b, 0xf5efe6];
    L.lanterns.forEach(([x, z, y], i) => { put(lamp, i, x, h(x, z) + y, z); lamp.setColorAt(i, col.setHex(LC[i % LC.length])); });
    L.ropes.forEach(([x, z, y, len, yaw], i) => put(rope, i, x, h(x, z) + y, z, yaw, len));
    for (const im of [pole, lamp, rope]) im.instanceMatrix.needsUpdate = true;
    if (lamp.instanceColor) lamp.instanceColor.needsUpdate = true;
    G.scene.add(grp);
    deco = { f, group: grp };
  }
  function checkFest(x, z, now = Date.now()) {
    const f = fest.nearActive(x, z, now), K = kstNow(now);
    if (f && !festCity.get(f.id) && !fSeen.has(f.id + K.key)) { fSeen.add(f.id + K.key); toast?.(`${f.icon} 지금 축제 기간: ${f.name} (${f.season}, 추정)`); }
    // 업적용 축제 구경 기록(알림 없이): 기간 중 축제 자리 VISIT_M 안
    if (f && Math.hypot(f.x - x, f.z - z) < VISIT_M) { const v = savedObj('festv'); if (!v[f.id]) { v[f.id] = K.key; save(); } }
    if (deco && (!fest.active(deco.f, now) || Math.hypot(deco.f.x - x, deco.f.z - z) > F_DROP_R)) dropDeco();
    if (!deco && f && Math.hypot(f.x - x, f.z - z) < F_DECO_R && G?.THREE && G?.scene) {
      const road = G.streamer?.nearestRoad?.(f.x, f.z, 250);
      if (road) buildDeco(f, road);
    }
    return f;
  }
  // 축제 노점(festival-core stallSites): 기간 중 축제 자리 DECO_R 안이면 등불 줄과 같은 길(nearestRoad 같은 질의) 양옆 차도 밖(보도, 광장, 물가 땅)에 노점 12칸까지
  // 따로 그룹 'journey-festival-stalls'(InstancedMesh 4개: 차양, 좌판, 기둥, 등). 낮에도 보이게 차양은 빛 받는 재질, 등만 스스로 빛남. DROP_R 밖이나 기간 끝나면 dispose
  let fStalls = null, fStallNone = null;
  function dropFestStalls() {
    if (!fStalls) return;
    G?.scene?.remove?.(fStalls.group);
    for (const o of fStalls.group.children) { o.geometry?.dispose?.(); o.material?.dispose?.(); o.dispose?.(); }
    fStalls = null;
  }
  // 노점 자리 판정 재료(festival-core stallSites env): 불러온 가까운 청크 도로(roadWaysAround), 충돌체 차도 판(kindAt, 격자가 다 된 뒤),
  // 물(coverAt 3), 건물(지붕 roofAt, 벽 push), 땅 높이. 청크나 격자가 아직이면 null(다음 확인에 다시)
  function festStallEnv(f) {
    const S = G?.streamer, C = S?.collider;
    if (C?.roadReady && !C.roadReady(f.x, f.z, F_SITE_R + 30)) return null;
    const ways = S?.roadWaysAround ? [...S.roadWaysAround(f.x, f.z, F_SITE_R + 60)] : [];
    if (!ways.length) return null;
    const gh = (x, z) => G.heightAt?.(x, z) ?? 0, tmp = { x: 0, y: 0, z: 0 };
    return {
      ways, center: [f.x, f.z],
      kindAt: C?.kindAt ? (x, z) => C.kindAt(x, z) : null,
      water: G.coverAt ? (x, z) => G.coverAt(x, z) === 3 : null,
      blocked: C?.roofAt ? (x, z) => { const y = gh(x, z); if (C.roofAt(x, z, Infinity) > y + 0.3) return true; if (!C.push) return false; tmp.x = x; tmp.y = y + 1; tmp.z = z; return !!C.push(tmp, 0.3, y + 1); } : null,
      ground: G.heightAt ? gh : null,
    };
  }
  function buildFestStalls(f, spots) {
    const T = G.THREE, n = spots.length, grp = new T.Group(), dm = new T.Object3D(), col = new T.Color();
    grp.name = 'journey-festival-stalls';
    const mk = (geo, mat, count, name) => { const im = new T.InstancedMesh(geo, mat, count); im.name = name; im.frustumCulled = false; grp.add(im); return im; };
    const roof = mk(new T.BoxGeometry(2.8, .12, 2.2), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .75 }), n, 'canopy');
    const table = mk(new T.BoxGeometry(2.4, .8, 1.2), new T.MeshStandardMaterial({ color: 0x7a5a3c, roughness: .85 }), n, 'counter');
    const pole = mk(new T.BoxGeometry(.08, 2.3, .08), new T.MeshStandardMaterial({ color: 0x4b5563, roughness: .8 }), n * 2, 'pole');
    const lamp = mk(new T.BoxGeometry(.32, .32, .32), new T.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffc46b, emissiveIntensity: 2, roughness: .4 }), n, 'lamp');
    const ROOF = [0xd94c3d, 0xf2b630, 0x3f7fd1, 0x46a85b, 0xf5efe6, 0xe67e22];
    spots.forEach(([x, z, yaw], i) => {
      const y = G.heightAt?.(x, z) ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
      const put = (im, j, ox, oy, oz) => { dm.position.set(x + ox * c + oz * sn, y + oy, z - ox * sn + oz * c); dm.rotation.set(0, yaw, 0); dm.updateMatrix(); im.setMatrixAt(j, dm.matrix); };
      put(roof, i, 0, 2.35, 0); put(table, i, 0, .4, -.2); put(lamp, i, 0, 2.05, .3);
      put(pole, i * 2, 1.3, 1.15, -1.0); put(pole, i * 2 + 1, -1.3, 1.15, -1.0);
      roof.setColorAt(i, col.setHex(ROOF[i % ROOF.length]));
    });
    for (const im of [roof, table, pole, lamp]) im.instanceMatrix.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
    G.scene.add(grp);
    fStalls = { f, group: grp, n, spots };
  }
  function checkFestStalls(x, z, now = Date.now()) {
    if (fStalls && (!fest.active(fStalls.f, now) || Math.hypot(fStalls.f.x - x, fStalls.f.z - z) > F_DROP_R)) dropFestStalls();
    const f = fest.nearActive(x, z, now, F_DECO_R);
    if (fStallNone && (!fest.active(fStallNone, now) || Math.hypot(fStallNone.x - x, fStallNone.z - z) > F_DROP_R)) fStallNone = null;
    if (!fStalls && f && f !== fStallNone && G?.THREE && G?.scene) {
      const road = G.streamer?.nearestRoad?.(f.x, f.z, 250), env = road && festStallEnv(f);
      if (env) {
        // 차도 밖 빈자리가 STALL_MIN 보다 적으면 노점 없이(멀어졌다 오면 다시 봄)
        const spots = fest.stallSites(road, env);
        if (spots.length >= F_STALL_MIN) buildFestStalls(f, spots); else fStallNone = f;
      }
    }
    return fStalls;
  }
  // 축제 미니맵 핀: 기간 중 PIN_R(20 km) 안 축제를 미니맵에 아이콘 핀(밖이면 가장자리 작은 점이 방향). 숨은 명소 핀처럼 #mini 위 내 캔버스(#fest-mini), drawMini 감쌈
  let festPins = [], festCv = null, festDrawn = false;
  const festCanvas = () => {
    if (festCv) return festCv;
    const box = D.getElementById?.('mini'), base = D.getElementById?.('minic'); if (!box || !base || typeof box.appendChild !== 'function') return null;
    const c = D.createElement('canvas'); c.id = 'fest-mini'; c.width = base.width; c.height = base.height;
    c.setAttribute?.('aria-hidden', 'true');
    Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    box.appendChild(c);
    return (festCv = c);
  };
  function drawFestPins(st) {
    const cv = festCanvas(), g = cv?.getContext?.('2d'); if (!g) return;
    const show = !!(festPins.length && st?.pos && !D.body?.classList?.contains?.('photo-mode'));
    if (!show && !festDrawn) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); festDrawn = show;
    if (!show) return;
    const pts = miniPoints(festPins, st, cv.width), hR = cv.width * 0.5;
    g.save(); g.beginPath(); g.arc(hR, hR, hR - 2, 0, Math.PI * 2); g.clip();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const { pin, x, y, edge } of pts) {
      g.beginPath(); g.arc(x, y, edge ? 5 : 13, 0, Math.PI * 2);
      g.fillStyle = 'rgba(225,29,72,.92)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ffd36b'; g.stroke();
      if (!edge) { g.font = '14px sans-serif'; g.fillText(pin.icon, x, y + 1); }
    }
    g.restore();
  }
  function hookFestMini() {
    const m = map(); if (!m || m.__festPins || typeof m.drawMini !== 'function') return;
    const orig = m.drawMini;
    m.__festPins = true;
    m.drawMini = function (st, cam, force) { const r = orig.call(this, st, cam, force); try { drawFestPins(st); } catch {} return r; };
  }
  function checkFestPins(x, z, now = Date.now()) {
    festPins = fest.activeList(now).filter(f => Math.hypot(f.x - x, f.z - z) < F_PIN_R).map(f => ({ id: f.id, x: f.x, z: f.z, icon: f.icon, name: f.name }));
    if (festPins.length) hookFestMini();
    return festPins;
  }
  // 도시 도착 배너용: 이 도시에서 지금 기간인 축제
  const festFor = (cityId, now = Date.now()) => fest.fests.find(f => festCity.get(f.id) === cityId && fest.active(f, now)) || null;
  // 퀘스트 창 '전국 도시' 탭: 축제 달력 카드(지금 기간이면 🎉), '지금 축제로'
  function festCard(x, z, now = Date.now()) {
    const on = fest.activeList(now);
    let nx = null, bd = Infinity;
    for (const f of on) { const d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; nx = f; } }
    return {
      got: on.length > 0, title: `🎉 지역 축제 달력 (지금 ${on.length}곳)`,
      desc: fest.fests.map(f => `${fest.active(f, now) ? '🎉' : f.icon} <span>${f.name}</span> <span>(${f.season})</span>`).join('<br>') + '<br>기간은 해마다 열리는 대략의 시기 (추정)',
      go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
    };
  }
  // 야시장(night-market.js: 부산 부평깡통 매일, 전주 남부시장 금,토, 시각과 위치 추정): 여는 시각에 1.2 km 안이면 알림 한 번(하루에 시장마다),
  // 700 m 안이면 큰길이 아닌 가장 가까운 골목에 불 켠 노점(천막, 좌판, 기둥, 등: InstancedMesh 4개, 그리기 4번), 1 km 밖이나 닫으면 dispose
  const night = createNightMarkets(toXZ), nSeen = new Set();
  let nStalls = null;
  function dropNight() {
    if (!nStalls) return;
    for (const g of [nStalls.group, nStalls.glow]) {
      if (!g) continue;
      G?.scene?.remove?.(g);
      for (const o of g.children) { o.geometry?.dispose?.(); o.material?.map?.dispose?.(); o.material?.dispose?.(); o.dispose?.(); }
    }
    nStalls = null;
  }
  // 불빛 묶음(따로 그룹 'journey-night-market-glow', 그리기 4번): 차양 아랫면(따뜻한 빛 판), 바닥 빛 웅덩이(가산 혼합 둥근 판),
  // 차양 앞 처진 전구 줄(점: 화면 픽셀 크기라 멀리서도 보임)과 전선(선). 실제 광원은 안 늘림. 텍스처는 캔버스 없이 DataTexture 로 만듦
  const NIGHT_BULB = 7;
  function buildNightGlow(T, spots) {
    const n = spots.length, glow = new T.Group(), dm = new T.Object3D();
    glow.name = 'journey-night-market-glow';
    const R = 32, px = new Uint8Array(R * R * 4);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const d = Math.min(1, Math.hypot(i + .5 - R / 2, j + .5 - R / 2) / (R / 2)), a = Math.round(255 * (1 - d) ** 2), q = (j * R + i) * 4;
      px[q] = px[q + 1] = px[q + 2] = 255; px[q + 3] = a;
    }
    const tex = new T.DataTexture(px, R, R, T.RGBAFormat); tex.needsUpdate = true;
    const under = new T.InstancedMesh(new T.PlaneGeometry(2.7, 2.1), new T.MeshBasicMaterial({ color: 0xffc77a, side: T.DoubleSide, toneMapped: false }), n);
    const pool = new T.InstancedMesh(new T.PlaneGeometry(5, 4), new T.MeshBasicMaterial({ map: tex, color: 0xffa648, transparent: true, opacity: .7, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), n);
    under.name = 'canopy-underside'; pool.name = 'light-pool';
    const bulbPos = [], bulbCol = [], wire = [], cw = new T.Color(0xfff1c8), ca = new T.Color(0xffb04a);
    spots.forEach(([x, z, yaw], i) => {
      const y = G.heightAt?.(x, z) ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw), w = (ox, oy, oz) => [x + ox * c + oz * sn, y + oy, z - ox * sn + oz * c];
      // 판을 눕히고(X -90°) 노점 방향으로 돌림(Y yaw)
      dm.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
      dm.position.set(...w(0, 2.28, 0)); dm.updateMatrix(); under.setMatrixAt(i, dm.matrix);
      dm.position.set(...w(0, .06, .3)); dm.updateMatrix(); pool.setMatrixAt(i, dm.matrix);
      // 차양 앞 끝(z +1.15) 아래로 처진 전구 줄
      let prev = null;
      for (let k = 0; k < NIGHT_BULB; k++) {
        const t = k / (NIGHT_BULB - 1), p = w(-1.4 + 2.8 * t, 2.22 - .28 * 4 * t * (1 - t), 1.15);
        bulbPos.push(...p); const cc = k % 2 ? ca : cw; bulbCol.push(cc.r, cc.g, cc.b);
        if (prev) wire.push(...prev, ...p);
        prev = p;
      }
    });
    for (const im of [under, pool]) { im.frustumCulled = false; im.instanceMatrix.needsUpdate = true; glow.add(im); }
    const bg = new T.BufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute(bulbPos, 3)); bg.setAttribute('color', new T.Float32BufferAttribute(bulbCol, 3));
    const bulbs = new T.Points(bg, new T.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, toneMapped: false }));
    const wg = new T.BufferGeometry(); wg.setAttribute('position', new T.Float32BufferAttribute(wire, 3));
    const line = new T.LineSegments(wg, new T.LineBasicMaterial({ color: 0x2b2118 }));
    bulbs.name = 'string-bulbs'; line.name = 'string-wire'; bulbs.frustumCulled = line.frustumCulled = false;
    glow.add(bulbs, line);
    return glow;
  }
  function buildNight(m, road) {
    const T = G.THREE, spots = market.layoutFit(road), n = spots.length, grp = new T.Group(), dm = new T.Object3D(), col = new T.Color();
    grp.name = 'journey-night-market';
    const mk = (geo, mat, count) => { const im = new T.InstancedMesh(geo, mat, count); im.frustumCulled = false; grp.add(im); return im; };
    // 밤에 읽히게(화면 노출 .56, ACES): 차양은 빛을 받지 않는 재질(속에서 등이 비춘 천처럼 제 색), 빛 나는 것은 toneMapped false
    const roof = mk(new T.BoxGeometry(2.8, .12, 2.2), new T.MeshBasicMaterial({ color: 0xd9d9d9, toneMapped: false }), n);
    const table = mk(new T.BoxGeometry(2.4, .8, 1.2), new T.MeshStandardMaterial({ color: 0x6b4f36, roughness: .85 }), n);
    const pole = mk(new T.BoxGeometry(.08, 2.3, .08), new T.MeshStandardMaterial({ color: 0x4b5563, roughness: .8 }), n * 2);
    // 천막 아래 노란 등 하나씩(스스로 빛나는 재질, 실제 광원은 안 늘림)
    const lamp = mk(new T.BoxGeometry(.32, .32, .32), new T.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffc46b, emissiveIntensity: 3, roughness: .4, toneMapped: false }), n);
    const ROOF = [0xc0392b, 0xe67e22, 0xf1c40f, 0x8e44ad, 0x16a085];
    spots.forEach(([x, z, yaw], i) => {
      const y = G.heightAt?.(x, z) ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
      const put = (im, j, ox, oy, oz) => { dm.position.set(x + ox * c + oz * sn, y + oy, z - ox * sn + oz * c); dm.rotation.set(0, yaw, 0); dm.updateMatrix(); im.setMatrixAt(j, dm.matrix); };
      put(roof, i, 0, 2.35, 0); put(table, i, 0, .4, -.2); put(lamp, i, 0, 2.05, .3);
      put(pole, i * 2, 1.3, 1.15, -1.0); put(pole, i * 2 + 1, -1.3, 1.15, -1.0);
      roof.setColorAt(i, col.setHex(ROOF[i % ROOF.length]));
    });
    for (const im of [roof, table, pole, lamp]) im.instanceMatrix.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
    G.scene.add(grp);
    const glow = buildNightGlow(T, spots);
    G.scene.add(glow);
    nStalls = { m, group: grp, glow, n, road: { x: road.x, z: road.z, w: road.w }, at: spots.map(([x, z]) => [x, z]) };
  }
  function checkNight(x, z, now = Date.now()) {
    const m = night.nearOpen(x, z, now, NM_TOAST_R), K = kstDay(now);
    if (m && !nSeen.has(m.id + K.key)) { nSeen.add(m.id + K.key); toast?.(`🏮 ${m.name} 열렸어요 (${night.when(m)}, 추정)`); }
    if (nStalls && (!night.open(nStalls.m, now) || Math.hypot(nStalls.m.x - x, nStalls.m.z - z) > NM_DROP_R)) dropNight();
    if (!nStalls && m && Math.hypot(m.x - x, m.z - z) < NM_PROP_R && G?.THREE && G?.scene) {
      let segs = null; try { segs = G.streamer?.roadSegsAround?.(m.x, m.z, NM_PICK_R, 5) || null; } catch {}
      // 큰길뿐이면 노점 없이 알림만. roadSegsAround 가 없는 streamer 는 가장 가까운 길
      const road = segs ? night.pickRoad(segs, m.x, m.z) : G.streamer?.nearestRoad?.(m.x, m.z, 250);
      if (road) buildNight(m, road);
    }
    return m;
  }
  // 야시장 밤참 길(bites-core.js): 주말 밤(금,토,일) 광역시 야시장이 열려 있으면 700 m 안에서 노점 4곳 자리를 골목에 붙이고(하루 한 번),
  // 노점마다 작은 등(InstancedMesh 2개, 그리기 2번), 미니맵 점선 길(#bites-mini, 다른 미니맵 덧그림처럼 map.drawMini 를 감쌈).
  // 걸어서(나는 중,운전 중 아님) 차례대로 들르면 +XP, 넷째에서 밤참 도장. 닫거나 1 km 밖이면 등을 치움(미니맵 길은 닫힐 때까지)
  const bites = createBites(core.saved), bSeen = new Set();
  let bTrail = null, bDay = null, bLamps = null, bitesCv = null, bitesDrawn = false;
  const bitesMarkets = () => night.markets.filter(m => BITES[m.id]);
  const bitesDow = now => new Date(now + 9 * 36e5).getUTCDay();
  function biteSnap(x, z) {
    let segs = null; try { segs = G.streamer?.roadSegsAround?.(x, z, BITE_SNAP, 5) || null; } catch {}
    const r = segs ? night.pickRoad(segs, x, z, BITE_SNAP) : G?.streamer?.nearestRoad?.(x, z, BITE_SNAP);
    return r && Number.isFinite(r.x) && Number.isFinite(r.z) ? { x: r.x, z: r.z } : null;
  }
  function dropBiteLamps() {
    if (!bLamps) return;
    G?.scene?.remove?.(bLamps);
    for (const o of bLamps.children) { o.geometry?.dispose?.(); o.material?.dispose?.(); o.dispose?.(); }
    bLamps = null;
  }
  function biteLamps(t, k) {
    if (bLamps) { const lamp = bLamps.children[1], c = new G.THREE.Color(); t.stalls.forEach((s, i) => lamp.setColorAt(i, c.setHex(i < k ? 0x6b7280 : 0xff5a3c))); if (lamp.instanceColor) lamp.instanceColor.needsUpdate = true; return; }
    if (!G?.THREE || !G?.scene) return;
    const T = G.THREE, g = new T.Group(), dm = new T.Object3D(), n = t.stalls.length, c = new T.Color();
    g.name = 'journey-night-bites';
    const pole = new T.InstancedMesh(new T.BoxGeometry(.08, 2.6, .08), new T.MeshStandardMaterial({ color: 0x3f3a36, roughness: .8 }), n);
    const lamp = new T.InstancedMesh(new T.SphereGeometry(.32, 12, 8), new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n);
    t.stalls.forEach((s, i) => {
      const y = G.heightAt?.(s.x, s.z) ?? 0;
      dm.position.set(s.x, y + 1.3, s.z); dm.updateMatrix(); pole.setMatrixAt(i, dm.matrix);
      dm.position.set(s.x, y + 2.75, s.z); dm.updateMatrix(); lamp.setMatrixAt(i, dm.matrix);
      lamp.setColorAt(i, c.setHex(i < k ? 0x6b7280 : 0xff5a3c));
    });
    for (const im of [pole, lamp]) { im.frustumCulled = false; im.instanceMatrix.needsUpdate = true; g.add(im); }
    G.scene.add(g); bLamps = g;
  }
  const bitesCanvas = () => {
    if (bitesCv) return bitesCv;
    const box = D.getElementById?.('mini'), base = D.getElementById?.('minic'); if (!box || !base || typeof box.appendChild !== 'function') return null;
    const c = D.createElement('canvas'); c.id = 'bites-mini'; c.width = base.width; c.height = base.height;
    c.setAttribute?.('aria-hidden', 'true');
    Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    box.appendChild(c);
    return (bitesCv = c);
  };
  // 미니맵: 노점을 차례로 잇는 점선(흰 테두리 위 주황), 들른 노점은 회색 점, 다음 노점은 큰 주황 점에 아이콘
  function drawBitesTrail(st) {
    const cv = bitesCanvas(), g = cv?.getContext?.('2d'); if (!g) return;
    const show = !!(bTrail && st?.pos && !bites.stamped(bTrail.id) && !D.body?.classList?.contains?.('photo-mode'));
    if (!show && !bitesDrawn) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); bitesDrawn = show;
    if (!show) return;
    const k = bites.at(bTrail.id, bDay) ?? BITE_N, pts = miniPoints(bTrail.stalls, st, cv.width), hR = cv.width * 0.5;
    g.save();
    g.beginPath(); g.arc(hR, hR, hR - 2, 0, Math.PI * 2); g.clip();
    g.lineCap = 'round';
    for (const [w, col] of [[5, 'rgba(255,255,255,.9)'], [3, '#f97316']]) {
      g.setLineDash?.([5, 5]); g.lineWidth = w; g.strokeStyle = col; g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
    }
    g.setLineDash?.([]); g.textAlign = 'center'; g.textBaseline = 'middle';
    pts.forEach((p, i) => {
      const nx = i === k, r = p.edge ? 4 : nx ? 10 : 6;
      g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fillStyle = i < k ? 'rgba(107,114,128,.9)' : '#f97316'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke();
      if (nx && !p.edge) { g.font = '12px sans-serif'; g.fillText(p.pin.icon, p.x, p.y + 1); }
    });
    g.restore();
  }
  function hookBitesMini() {
    const m = map(); if (!m || m.__bitesTrail || typeof m.drawMini !== 'function') return;
    const orig = m.drawMini;
    m.__bitesTrail = true;
    m.drawMini = function (st, cam, force) { const r = orig.call(this, st, cam, force); try { drawBitesTrail(st); } catch {} return r; };
  }
  function checkBites(x, z, now = Date.now()) {
    const day = kstDay(now).key, dow = bitesDow(now);
    // 닫힘,주말 아님,날 바뀜: 등 치우고 길 내림. 멀어지면 등만
    if (bTrail) {
      const m = night.markets.find(q => q.id === bTrail.id);
      if (!weekendNight(night.open, m, now, dow) || bDay !== day) { bTrail = null; dropBiteLamps(); }
      else if (Math.hypot(m.x - x, m.z - z) > NM_DROP_R) dropBiteLamps();
    }
    if (!bTrail) {
      const m = bitesMarkets().find(q => weekendNight(night.open, q, now, dow) && Math.hypot(q.x - x, q.z - z) < NM_PROP_R);
      if (!m || bites.stamped(m.id) || bSeen.has('miss' + m.id + day)) return null;
      const t = resolveTrail(m, biteSnap);
      if (!t) { bSeen.add('miss' + m.id + day); return null; }
      bTrail = t; bDay = day; hookBitesMini();
      if (!bSeen.has(m.id + day)) {
        bSeen.add(m.id + day);
        const s = t.stalls[bites.at(m.id, day) ?? 0];
        toast?.(`🌙 ${m.name} 밤참 길: 노점 ${BITE_N}곳을 차례로 들르면 밤참 도장 (미니맵 점선)`);
        setTimeout(() => toast?.(`➡️ 다음 노점: ${s.icon} ${s.food}`), 1500);
      }
    }
    const m = night.markets.find(q => q.id === bTrail.id);
    if (Math.hypot(m.x - x, m.z - z) <= NM_DROP_R) biteLamps(bTrail, bites.at(bTrail.id, day) ?? BITE_N);
    if (G?.st?.mode === 'fly' || G?.st?.mode === 'drive') return bTrail;
    const ev = bites.step(bTrail, day, x, z, now), R = BITES_REWARD;
    if (!ev) return bTrail;
    if (ev.done) {
      toast?.(`🌙 ${m.city} 밤참 도장: ${m.name} 노점 ${BITE_N}곳 모두! +${R.stall[0] + R.done[0]} XP, ${(R.stall[1] + R.done[1]).toLocaleString()}원`);
      try { reward?.(R.stall[0] + R.done[0], R.stall[1] + R.done[1]); } catch {}
      dropBiteLamps();
    } else {
      toast?.(`${ev.stall.icon} 밤참 ${ev.k}/${BITE_N}: ${ev.stall.food} +${R.stall[0]} XP`);
      // 1.5 s 사이에 다음 노점까지 들렀으면(또는 도장) 안 띄움
      const tid = bTrail.id;
      setTimeout(() => { if (bites.at(tid, day) === ev.k) toast?.(`➡️ 다음 노점: ${ev.next.icon} ${ev.next.food}`); }, 1500);
      try { reward?.(R.stall[0], R.stall[1]); } catch {}
      biteLamps(bTrail, ev.k);
    }
    save();
    return bTrail;
  }
  // J 창 '전국 도시' 탭: 밤참 길이 있는 야시장마다 한 줄(도장, 오늘 길 진행, 열리는 때), 시장으로 가기
  // 야시장 간식 찾기(finds-core.js): 열린 야시장 안을 19시 뒤 걸으면 가끔 흔한 간식 노점을 찾아 간식 도장(시장마다 하룻밤 한 번)
  const finds = createFinds(core.saved);
  function checkFinds(x, z, now = Date.now()) {
    const st = G?.st; let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const K = nmKst(now), onFoot = !!st && (st.mode === 'walk' || st.mode === 'run') && !rd;
    const ev = finds.step({ m: night.nearOpen(x, z, now, NM_TOAST_R), x, z, h: K.h, day: K.key, onFoot, now });
    if (!ev) return null;
    const R = FIND_REWARD, s = ev.snack;
    if (ev.first) toast?.(`${s.icon} 야시장 간식 도장: ${s.name} 노점을 찾았어요 (${ev.got}/${ev.n}) +${R.snack[0]} XP`);
    else toast?.(`${s.icon} 오늘 밤 ${s.name} 노점을 또 찾았어요 +${R.again[0]} XP`);
    if (ev.all) setTimeout(() => toast?.(`🏆 야시장 간식 도장 ${ev.n}개 모두! +${R.all[0]} XP, ${R.all[1].toLocaleString()}원`), 2400);
    const k = ev.first ? R.snack : R.again;
    try { reward?.(k[0] + (ev.all ? R.all[0] : 0), k[1] + (ev.all ? R.all[1] : 0)); } catch {}
    save();
    return ev;
  }
  function findsCard(now = Date.now()) {
    const p = finds.progress(), day = nmKst(now).key, open = night.markets.filter(m => night.open(m, now));
    const rows = night.markets.map(m => `🏮 <span>${m.name}</span> <span>${finds.tonight(m.id, day) ? '✅ 오늘 밤 찾음' : night.open(m, now) ? '🔎 지금 열림' : night.when(m)}</span>`);
    const nx = open.find(m => !finds.tonight(m.id, day)) || night.markets[0];
    return {
      got: p.done, title: `${p.done ? '🏆' : '🍢'} 야시장 간식 도장 (${p.got}/${p.n})`,
      desc: `${(() => { const S = finds.saved.snacks; return SNACKS.map(s => `${S[s.id] ? '✅' : '⬜'} ${s.icon} <span>${s.name}</span>`).join(SEP); })()}<br>${rows.join('<br>')}`
        + `<br><small><span>야시장이 열린 ${FIND_AFTER_H}시 뒤 시장 안을 걸으면 가끔 간식 노점을 찾아요</span> <span>(시장마다 하룻밤 한 번)</span></small>`,
      go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
    };
  }
  function bitesCard(now = Date.now()) {
    const ms = bitesMarkets(), got = ms.filter(m => bites.stamped(m.id)).length, day = kstDay(now).key;
    const rows = ms.map(m => {
      const st = bites.stamped(m.id) ? '✅ 밤참 도장' : bTrail?.id === m.id ? `노점 ${bites.at(m.id, day)}/${BITE_N}` : night.when({ ...m, dows: BITE_DOWS });
      return `🏮 <span>${m.name}</span> <span>${st}</span>`;
    });
    const nx = ms.find(m => !bites.stamped(m.id));
    return {
      got: got === ms.length, title: `🌙 야시장 밤참 길 (${got}/${ms.length})`,
      desc: rows.join('<br>') + `<br><small><span>주말 밤 야시장에서 노점 ${BITE_N}곳을 차례로 걸어서 들르면 밤참 도장</span> <span>(미니맵 점선 / 노점 자리는 추정)</span></small>`,
      go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
    };
  }
  // 광역시 날씨 순간(weather-moments.js): 게임 날씨가 눈,비일 때 광역시에 있으면 그 도시 첫눈,첫 비 알림 한 번(저장, 저절로 뜨는 알림이라 알림 설정을 따름),
  // 밖에서 걸어 1분 버티면 그 도시 날씨 도장(+XP 알림이라 '조용히'에도 보임). 날씨 모드는 읽기만 함
  const wxm = createWeatherMoments(core.saved);
  function checkWx(x, z, now = Date.now()) {
    let mode = null; try { mode = G?.weather?.mode ?? null; } catch {}
    const c = core.cityAt(x, z), md = G?.st?.mode, onFoot = md !== 'fly' && md !== 'drive';
    const ev = wxm.step({ city: c?.id || null, mode, onFoot, now });
    if (!ev.first && !ev.stamp) return ev;
    const K = WX_KINDS[ev.first || ev.stamp], name = c.name;
    // 눈,비마다 따로 쓴 문장(영어 번역이 조각 없이 통째로 맞게)
    const snow = (ev.first || ev.stamp) === 'snow', done = wxm.stamped(c.id);
    if (ev.first) toast?.(snow ? (done ? `${K.icon} ${name}의 첫눈이에요` : `${K.icon} ${name}의 첫눈이에요. 밖에서 1분 걸으면 날씨 도장`)
      : (done ? `${K.icon} ${name}에 비가 와요` : `${K.icon} ${name}에 비가 와요. 밖에서 1분 걸으면 날씨 도장`));
    if (ev.stamp) {
      const R = WX_REWARD;
      // 아이콘은 날씨 종류대로(눈 ❄️, 비 🌧️). ☔ 는 J 카드 제목(날씨 도장 묶음)에만
      toast?.(snow ? `❄️ ${name} 날씨 도장: 눈 속을 1분 걸었어요! +${R[0]} XP, ${R[1].toLocaleString()}원` : `🌧️ ${name} 날씨 도장: 빗속을 1분 걸었어요! +${R[0]} XP, ${R[1].toLocaleString()}원`);
      try { reward?.(WX_REWARD[0], WX_REWARD[1]); } catch {}
    }
    save();
    return ev;
  }
  // J 창 '전국 도시' 탭: 광역시마다 날씨 도장(눈,비)
  function wxCard() {
    const p = wxm.progress(), S = wxm.saved;
    const rows = WX_CITIES.map(id => { const r = S[id]; return `${r?.done ? (WX_KINDS[r.kind]?.icon || '✅') : '⬜'} <span>${id}</span>`; });
    return {
      got: p.got === p.n, title: `☔ 날씨 도장 (${p.got}/${p.n})`,
      desc: rows.join(SEP) + `<br><small><span>광역시에 눈이나 비가 오면 밖에서 ${WX_NEED_S / 60}분 걸어 보세요</span> <span>(게임 날씨 기준)</span></small>`,
    };
  }
  // 0.5 s 폴: 검사마다 따로 감쌈. 하나가 던지면(예: window.__game 게터를 함수로 부르던 일) 그 뒤 검사가 다 멈추고 아무 말이 없었음.
  // 이제 그 검사만 건너뛰고 콘솔에 한 번 경고(gpu-a uishot 이 콘솔 경고를 기록)
  const pollWarned = new Set(), guard = (k, f) => (x, z) => { try { return f(x, z); } catch (e) { if (!pollWarned.has(k)) { pollWarned.add(k); console.warn('[journey] ' + k + ' failed', e); } } };
  const pollChecks = { checkPuddle, checkStone, checkFire, checkSnow, checkPicnic, checkBusk, checkFish, checkKite, checkPigeons, checkJegi, checkErrand, checkCats, checkSkip, checkFinds, checkBus, checkMail, checkWx, checkBites, checkReview, checkHero, checkScene, checkTaste, checkHaggle, checkWeek, checkLegend, checkRadio, checkRail, checkSun, checkPhoto, checkPost, checkSeason, checkMetro, checkTrip, checkMarket, checkNight, checkTour, checkView, checkFest, checkFestStalls, checkFestPins, checkStars, checkShelf, checkPass };
  const safe = Object.fromEntries(Object.entries(pollChecks).map(([k, f]) => [k, guard(k, amb(f))]));
  // 아래 이름들은 감싼 것(safe)으로 가림
  if (G?.st?.pos) { const iv = setInterval(() => { safe.checkShelf(); safe.checkScene(G.st.pos.x, G.st.pos.z); safe.checkHero(G.st.pos.x, G.st.pos.z); safe.checkReview(); safe.checkBites(G.st.pos.x, G.st.pos.z); safe.checkWx(G.st.pos.x, G.st.pos.z); safe.checkMail(G.st.pos.x, G.st.pos.z); safe.checkTaste(G.st.pos.x, G.st.pos.z); safe.checkHaggle(G.st.pos.x, G.st.pos.z); safe.checkBus(G.st.pos.x, G.st.pos.z); safe.checkLegend(G.st.pos.x, G.st.pos.z); safe.checkFinds(G.st.pos.x, G.st.pos.z); safe.checkWeek(G.st.pos.x, G.st.pos.z); safe.checkFestStalls(G.st.pos.x, G.st.pos.z); safe.checkStars(); safe.checkFestPins(G.st.pos.x, G.st.pos.z); safe.checkSkip(G.st.pos.x, G.st.pos.z); safe.checkCats(G.st.pos.x, G.st.pos.z); safe.checkErrand(G.st.pos.x, G.st.pos.z); safe.checkJegi(G.st.pos.x, G.st.pos.z); safe.checkPigeons(G.st.pos.x, G.st.pos.z); safe.checkKite(G.st.pos.x, G.st.pos.z); safe.checkFish(G.st.pos.x, G.st.pos.z); safe.checkBusk(G.st.pos.x, G.st.pos.z); safe.checkPicnic(G.st.pos.x, G.st.pos.z); safe.checkSnow(G.st.pos.x, G.st.pos.z); safe.checkFire(G.st.pos.x, G.st.pos.z); safe.checkStone(G.st.pos.x, G.st.pos.z); safe.checkPuddle(G.st.pos.x, G.st.pos.z); const p = G.st.pos, { checkRadio, checkRail, checkSun, checkPhoto, checkPost, checkSeason, checkMetro, checkTrip, checkMarket, checkNight, checkBites, checkTour, checkView, checkFest, checkPass } = safe; checkRadio(p.x, p.z); checkRail(p.x, p.z); checkSun(p.x, p.z); checkPhoto(p.x, p.z); checkPost(p.x, p.z); checkSeason(p.x, p.z); checkMetro(p.x, p.z); checkTrip(p.x, p.z); checkTour(p.x, p.z); checkMarket(p.x, p.z); checkNight(p.x, p.z); checkView(p.x, p.z); checkFest(p.x, p.z); checkPass(p.x, p.z); }, 500); iv.unref?.(); }
  let hideT = 0, lastX = 0, lastZ = 0, markD = null, prevD = null, hintV = null;
  // 지도 목적지(G.map.dest, 미니맵 가장자리 방향 점, 차에서 Z 자동 주행)를 다음 미발견 지점에 빌려 씀. 다른 모듈처럼 앞 목적지를 기억했다 돌려줌
  const map = () => G?.map;
  const unmark = () => { const m = map(); if (m && markD && m.dest === markD) m.dest = prevD || null; markD = prevD = null; };
  function mark(x = lastX, z = lastZ, quiet = false) {
    const m = map(), nx = core.nextSpot(x, z);
    if (!m || !nx) { unmark(); return null; }
    if (!markD || m.dest !== markD) prevD = m.dest || null;
    m.dest = markD = { x: nx.spot.x, z: nx.spot.z, label: nx.spot.name };
    if (!quiet) toast?.(`🧭 다음 발견 ${nx.spot.name} ${fmtD(nx.d)}, 지도에 표시 (차에서 Z: 자동 주행)`);
    return nx;
  }

  const strike = (list, got) => list.map(s => (got[s.id] ? `<s>${KIND_ICON[s.kind] || '📍'} ${s.name}</s>` : `${KIND_ICON[s.kind] || '📍'} ${s.name}`));
  // 배너가 떠 있는 동안 위쪽을 한 줄로 쌓음: 처음 가이드 카드(#ui-coach)는 잠시 숨기고(메뉴의 dim 과 같은 방식), 알림(#toast)은 배너 바로 아래로.
  // body.cb-on 과 --cb-toast(배너 아래 끝 + 10px)는 이 모듈 CSS 만 씀, 번들 CSS 는 그대로
  const stack = on => {
    const b = D.body, r = D.documentElement;
    b?.classList?.toggle('cb-on', on);
    if (on && el.offsetHeight) r?.style?.setProperty('--cb-toast', `${Math.round(el.offsetTop + el.offsetHeight + 10)}px`);
  };
  function show(html) {
    // 알림 끔이면 저절로 뜨는 도시 배너도 숨김(도장은 그대로 찍힘)
    if (toastLevel === 'off' && ambient) return;
    el.innerHTML = html; el.classList.add('on'); stack(true); clearTimeout(hideT);
    hideT = setTimeout(() => { el.classList.remove('on'); stack(false); }, 5200);
  }
  // 광역시 시장,먹거리 줄: 맛 지도 진행과 소개 글(한국어, 영어 화면이면 i18n 이 en.json 으로 바꿈)
  const foodHtml = c => (c.food.length ? `<div class="cb-meta">🍜 맛 지도 ${core.foodProgress(c).got}/${c.food.length}<br>${strike(c.food, core.saved.food).join(SEP)}</div><div class="cb-blurb">${c.blurb[0]}</div>` : '');
  function banner(c, first, fresh = [], xp = 0, gift = null, fe = null) {
    const { got, n } = core.progress(c), stamped = core.stampCount();
    show(`<div class="cb-sub">${c.full}</div><div class="cb-name">${c.name}</div><div class="cb-line"></div>`
      + `<div class="cb-meta">${first ? `🎫 첫 도착 도장 (도시 ${stamped}곳째) +${xp} XP` : '다시 왔어요'}, 발견 ${got}/${n}</div>`
      + (fe ? `<div class="cb-meta">${festLine(fe)}</div>` : '')
      + (gift ? `<div class="cb-meta">🎁 기념품: ${gift.icon} <span>${gift.name}</span> (기념품 상자 ${souv.progress().got}/${souv.progress().n})</div>` : '')
      + (fresh.length ? `<div class="cb-meta">✨ 방금 발견: ${fresh.map(s => s.name).join(SEP)}</div>` : '') + `<div class="cb-list">${strike(c.spots, core.saved.spots).join('<br>')}</div>` + foodHtml(c));
  }


  // 광역시 첫 방문 장면(cine-core.js): 4초 카메라 훑기와 이름 카드, 아무 키,마우스로 건너뜀. 알림 '모두'일 때만, 움직임 줄이기면 카드만
  const cineEl = Object.assign(D.createElement('div'), { id: 'city-cine' });
  cineEl.setAttribute?.('role', 'status'); cineEl.setAttribute?.('aria-live', 'polite');
  D.body.appendChild(cineEl);
  const raf = globalThis.requestAnimationFrame ? f => globalThis.requestAnimationFrame(f) : f => globalThis.setTimeout(f, 16);
  const caf = id => (globalThis.cancelAnimationFrame ? globalThis.cancelAnimationFrame(id) : globalThis.clearTimeout(id));
  const reducedMotion = () => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; } catch { return false; } };
  const cineSkip = () => { if (cine.active) cine.skip(); };
  const cineEvents = on => { const f = on ? 'addEventListener' : 'removeEventListener'; for (const t of ['keydown', 'mousedown', 'wheel', 'touchstart']) globalThis[f]?.(t, cineSkip, true); };
  const cine = createCinema({
    G, saved: core.saved, raf, caf, now: () => Date.now(), level: () => toastLevel, reduced: reducedMotion,
    canStart: () => !D.body?.classList?.contains?.('photo-mode') && !G?.quests?.open,
    card: (c, on) => {
      if (on) cineEl.innerHTML = `<div class="cc-box"><div class="cc-sub">${c.full}</div><div class="cc-name">${c.name}</div><div class="cc-line"></div><div class="cc-sub">첫 방문</div><div class="cc-skip">아무 키나 누르면 건너뛰어요</div></div>`;
      cineEl.classList.toggle('on', on); cineEl.classList.toggle('move', on && !reducedMotion()); cineEvents(on);
    },
    onEnd: () => save(),
  });
  // 지방 밤하늘(night-sky.js): 맑은 밤 시골에서 별과 은하수. 게임 장면이 있을 때만(시험,옛 판은 없음), 프레임마다 밝기와 카메라 따라가기
  let nightSky = null;
  if (G?.scene?.add && G?.THREE?.ShaderMaterial && G?.camera) {
    try {
      nightSky = createNightSky({ THREE: G.THREE, scene: G.scene, G, cities: CITY_DATA.cities, toXZ });
      const loop = () => { try { nightSky.update(G.camera); } catch {} raf(loop); };
      raf(loop);
      G.nightSky = nightSky;
    } catch { nightSky = null; }
  }
  // 별 보기(stargaze-core.js): 맑은 시골 밤 Shift+L 로 은하수 쪽을 올려다보고 놀이용 별자리 4개 이름, 처음 한 번 도장. 알림 줄은 '끔'이면 숨김
  let stargaze = null;
  if (G?.st && typeof G?.shot === 'function') {
    try { stargaze = createStargaze({ G, toXZ, saved: core.saved, save, toast, reward: (xp, won) => reward?.(xp, won), level: () => toastLevel, D }); } catch { stargaze = null; }
  }
  function checkStars() { return stargaze ? stargaze.tick() : false; }
  // 도심: CITY_DATA 도시 중심(위도, 경도)
  const cineArrive = c => {
    if (!cineMetro(c)) return null;
    const cd0 = CITY_DATA.cities.find(q => q.id === c.id), [dx, dz] = cd0 ? toXZ(cd0.lat, cd0.lon) : [lastX, lastZ];
    const r = cine.arrive(c, dx, dz); if (r === 'play' || r === 'card') save();
    return r;
  };

  function tick(x, z) {
    lastX = x; lastZ = z;
    checkRail(x, z); checkPhoto(x, z);
    const ev = core.step(x, z), c = core.current, R = REWARD;
    const nA = +ev.first, nS = ev.found.length, nC = +!!ev.complete, nF = ev.foodFound.length, nFC = +!!ev.foodComplete;
    const xp = nA * R.arrive[0] + nS * R.spot[0] + nC * R.complete[0] + nF * R.food[0] + nFC * R.foodComplete[0];
    const won = nA * R.arrive[1] + nS * R.spot[1] + nC * R.complete[1] + nF * R.food[1] + nFC * R.foodComplete[1];
    // 표시해 둔 지점을 찾았거나 도시를 떠났으면: 같은 도시에 남은 곳이 있으면 다음으로 옮기고, 없으면 앞 목적지로 돌려놓음
    const hitMark = s => s.x === markD.x && s.z === markD.z;
    if (markD && (ev.found.some(hitMark) || ev.foodFound.some(hitMark) || !c || ev.arrive)) { if (c && !ev.arrive && map()?.dest === markD) mark(x, z, true); else unmark(); }
    // 도착과 같은 순간 찾은 것은 배너에만: 검색 순간이동은 끝에 자기 알림을 띄워 같은 순간의 알림을 덮음
    // 첫 도착 도장이면 그 도시 기념품(souvenir.js)을 상자에 넣고 배너에 한 줄로
    const gift = ev.first && ev.arrive ? souv.grant(ev.arrive.id) : null;
    const fe = ev.arrive ? festFor(ev.arrive.id) : null;
    if (ev.arrive) banner(ev.arrive, ev.first, [...ev.found, ...ev.foodFound], xp - nC * R.complete[0] - nFC * R.foodComplete[0], gift, fe);
    if (ev.arrive) { cineArrive(ev.arrive); queueQuiz(ev.arrive); }
    else {
      for (const s of ev.found) { const { got, n } = core.progress(c); toast?.(`${KIND_ICON[s.kind] || '📍'} ${c.name} 발견: ${s.name} (${got}/${n}) +${R.spot[0]} XP`); }
      for (const s of ev.foodFound) { const { got, n } = core.foodProgress(c); toast?.(`${KIND_ICON[s.kind]} ${c.name} 맛 지도: ${s.name} (${got}/${n}) +${R.food[0]} XP`); }
    }
    if (ev.complete) setTimeout(() => toast?.(`🏅 ${ev.complete.name} 도장 완성! (완성 도시 ${core.completeCount()}곳) +${R.complete[0]} XP`), 1900);
    // 맛 지도 완성: 소개 글을 읽을 수 있게 배너로 (도장 완성 알림 뒤)
    if (ev.foodComplete) { const fc = ev.foodComplete; setTimeout(() => show(`<div class="cb-sub">${fc.full}</div><div class="cb-name">🍲 ${fc.name} 맛 지도 완성</div><div class="cb-line"></div><div class="cb-meta">+${R.foodComplete[0]} XP, ${R.foodComplete[1].toLocaleString()}원 (완성 ${core.foodCompleteCount()}곳)</div><div class="cb-blurb">${fc.blurb[0]}</div>`), ev.complete ? 3800 : 1900); }
    if (xp) try { reward?.(xp, won); } catch {}
    if (ev.first || nS || nF) save();
    const nx = core.nextSpot(x, z); hintV = nx && { name: nx.spot.name + ' ✨', d: nx.d };
    return ev;
  }


  // 퀘스트 창 '전국 도시' 탭 카드: 도착한 도시 먼저, 그다음 이름순
  function cards(x, z) {
    const S = core.saved, cur = core.current;
    return core.cities.slice().sort((a, b) => (!!S.cities[b.id] - !!S.cities[a.id]) || (a.name < b.name ? -1 : 1)).map(c => {
      const { got, n } = core.progress(c), been = !!S.cities[c.id], done = got === n;
      const items = c.spots.map(s => `${S.spots[s.id] ? '✅' : '⬜'} ${s.name}`).join(SEP);
      const near = c === cur && core.nextSpot(x, z);
      return {
        here: c === cur && !!near, got: been, title: `${done ? '🏅' : been ? '🎫' : '⬜'} ${c.name} (${got}/${n})`,
        desc: items + (near ? `<br>가장 가까운 미발견: ${near.spot.name} ${fmtD(near.d)}` : ''),
        // 도시 중심(첫 지역 중심)으로: 발견은 걸어가서 찾게 발견 지점 위로는 보내지 않음
        go: () => teleport?.(c.regions[0].x, c.regions[0].z, `${c.name} 도착`),
      };
    });
  }

  // 퀘스트 창 '전국 도시' 탭의 맛 지도 카드(광역시만): 소개 글 + 시장,골목 목록
  function foodCards(x, z) {
    const S = core.saved, cur = core.current;
    return core.cities.filter(c => c.food.length).map(c => {
      const { got, n } = core.foodProgress(c), near = c === cur && core.nextSpot(x, z);
      return {
        here: !!near, got: got === n, title: `${got === n ? '🍲' : '🍜'} ${c.name} 맛 지도 (${got}/${n})`,
        desc: c.food.map(s => `${S.food[s.id] ? '✅' : '⬜'} ${s.name}`).join(SEP), blurb: c.blurb[0],
        go: () => teleport?.(c.regions[0].x, c.regions[0].z, `${c.name} 도착`),
      };
    });
  }
  const foodSummary = () => ({ found: Object.keys(core.saved.food).length, complete: core.foodCompleteCount(), total: core.cities.filter(c => c.food.length).length });

  // 퀘스트 창 '전국 도시' 탭의 철도 여행자 카드: 노선마다 역 도장, '다음 역으로'는 이 노선의 가장 가까운 미도장 역으로 순간이동(여행 카드가 뜸)
  function railCards(x, z) {
    return rail.lines.map(l => {
      const { got, n } = rail.lineProgress(l), nx = rail.nextOnLine(l, x, z);
      return {
        got: got === n, title: `${got === n ? '🚆' : '🚄'} <span>${l.name}</span> (${got}/${n})`, desc: l.st.map(s => `${rail.saved[s.name] ? '✅' : '⬜'} ${s.name}`).join(SEP),
        go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
      };
    });
  }
  const railSummary = () => rail.progress();
  // 기차 여행이 광역시 역에 닿으면 오늘 목록에 더하고 알림(철도 카드 6.5 초 뒤), 오늘 처음 목표면 배지 띠(처음 한 번 보상)
  function hopTrip(t, tp, now = Date.now()) {
    const ev = hopper.onTrip(t, tp?.[0], tp?.[1], now), R = HOP_REWARD;
    if (!ev.counted) return ev;
    const n = Math.min(ev.cities.length, HOP_GOAL);
    if (ev.done) {
      if (ev.first) { try { reward?.(R[0], R[1]); } catch {} }
      setTimeout(() => show(`<div class="cb-name">🏅 광역시 기차 순례</div><div class="cb-line"></div><div class="cb-meta"><span>하루에 광역시 ${HOP_GOAL}곳을 기차로 다녔어요</span>${ev.first ? ` <span>+${R[0]} XP</span> <span>${R[1].toLocaleString()}원</span>` : ''}</div>`), 7000);
    } else if (ev.added.length && n < HOP_GOAL) setTimeout(() => toast?.(`🚄 광역시 기차 순례: 오늘 ${n}/${HOP_GOAL} (${ev.added.join('/')})`), 7000);
    save();
    return ev;
  }
  // J 창 '전국 도시' 탭 카드: 오늘 간 광역시(✅/⬜), 오늘 탄 기차, 가장 많이 간 날, 배지, 다음 기차(바로 기차 여행이 되는 안 간 광역시 역)로 단추
  function hopperCard(x, z, now = Date.now()) {
    const s = hopper.state(now), nx = hopper.next(x, z, now);
    const cities = METRO_ORDER.map(c => `${s.cities.includes(c) ? '✅' : '⬜'} <span>${c}</span>`).join(SEP);
    const legs = s.legs.length ? s.legs.map(([a, b]) => `<span>${a}</span> → <span>${b}</span>`).join('<br>') : '<span>오늘 탄 기차가 아직 없어요</span>';
    const meta = [`<span>가장 많이 간 날 ${s.best}곳</span>`, s.badge ? `<span>🏅 배지 (해낸 날 ${s.days}일)</span>` : ''].filter(Boolean).join(SEP);
    return {
      got: !!s.badge, title: `${s.badge ? '🏅' : '🚄'} 광역시 기차 순례 (오늘 ${s.got}/${s.goal})`,
      desc: `${cities}<br>${legs}<br>${meta}<br><small>하루(한국 시간 날짜) 안에 KTX,SRT 로 광역시 ${HOP_GOAL}곳을 오가면 배지예요. 기차역 800 m 안으로 순간이동하면 기차 여행이에요</small>`,
      btns: nx ? [[`🚄 다음 기차: ${nx.st.name}`, () => teleport?.(nx.st.x, nx.st.z, nx.st.name)]] : [],
      next: nx,
    };
  }

  // 퀘스트 창 '전국 도시' 탭 맨 위 여행 요약 카드와 공유 문구(클립보드만, 네트워크 없음)
  function journeySummary() {
    const sm = api.summary(), fs = core.cities.reduce((n, c) => n + c.food.length, 0);
    return { cities: sm.cities, total: sm.total, complete: sm.complete, food: Object.keys(core.saved.food).length, foodTotal: fs,
      photo: photo.progress().got, photoTotal: photo.progress().n, rail: rail.progress().got, railTotal: rail.progress().n, km: Math.round(trips.km), legs: trips.n };
  }
  const fmtKm = km => km.toLocaleString('en-US');
  function summaryCard() {
    const j = journeySummary();
    return {
      got: j.cities > 0, title: `🗺️ 전국 여행 요약`,
      desc: `<span>🎫 도시 ${j.cities}/${j.total} (완성 ${j.complete})</span><br><span>🍜 맛 지도 ${j.food}/${j.foodTotal}</span><span>, </span><span>📸 사진 명소 ${j.photo}/${j.photoTotal}</span><span>, </span><span>🚄 철도 역 ${j.rail}/${j.railTotal}</span><br><span>🧭 도시 사이 약 ${fmtKm(j.km)} km (${j.legs}번 이동, 직선 추정)</span>`,
    };
  }
  // 공유 문구: 영어 화면이면 번역기(public/i18n)로 바꿔서 복사
  function shareText() {
    const j = journeySummary();
    const t = `🧭 내 전국 여행: 도시 ${j.cities}/${j.total}, 맛 지도 ${j.food}/${j.foodTotal}, 사진 명소 ${j.photo}/${j.photoTotal}, 철도 역 ${j.rail}/${j.railTotal}, 도시 사이 약 ${fmtKm(j.km)} km (추정)`;
    return globalThis.__i18n?.on ? globalThis.__i18n.tr(t) : t;
  }
  async function copyShare() {
    const t = shareText();
    let ok = false;
    try { await globalThis.navigator?.clipboard?.writeText(t); ok = !!globalThis.navigator?.clipboard; } catch {}
    if (!ok) try { const a = D.createElement('textarea'); a.value = t; D.body.appendChild(a); a.select?.(); ok = !!D.execCommand?.('copy'); a.remove?.(); } catch {}
    toast?.(ok ? '📋 여행 요약을 복사했어요' : '📋 복사하지 못했어요: ' + t);
    return t;
  }

  // HUD 장소 줄(main.js updateHud)용: 지금 도시의 가장 가까운 미발견, 서울 밖 tick 뒤 값
  // 퀘스트 창 '전국 도시' 탭: 기념품 상자 카드 하나(받은 것 아이콘, 못 받은 곳 ⬜)
  function souvenirCard() {
    const { got, n } = souv.progress(), name = new Map(core.cities.map(c => [c.id, c.name]));
    return {
      got: got > 0, title: `🎁 기념품 상자 (${got}/${n})`,
      desc: souv.items().map(s => `${s.got ? s.icon : '⬜'} <span>${name.get(s.id) || s.id}</span> <span>${s.name}</span>`).join(SEP) + '<br>도시에 처음 도착하면 그 고장 기념품 하나 (상표 없는 놀이용)',
    };
  }
  // 도시 퀴즈(quiz-core.js, 저장소 데이터의 사실만): 도시에 처음 닿고 배너가 걷힌 뒤(5.6 s) 오른쪽 옆에 작은 카드로 보기 3개 문제 하나, 맞히면 보너스. 고르지 않아도 되는 놀이:
  // 1, 2, 3 키나 누르기로 답, Esc 나 ✕ 로 넘김, 15 s 지나면 조용히 닫힘(넘김). 포인터 잠금은 건드리지 않음(마우스로 누르려면 잠금이 풀려 있을 때).
  // 도시마다 한 번(맞힘, 틀림, 넘김 모두 기록), '퀴즈 그만 보기'면 다시 묻지 않음(J 창 카드에서 다시 켜기)
  const qz = createQuizCore({ cities: CITY_DATA.cities, rail: RAIL_DATA, food: FOOD_DATA, quiz: QUIZ_DATA, toXZ }), qlog = createQuizLog(core.saved);
  const qcss = D.createElement('style');
  qcss.textContent = `#city-quiz{position:fixed;right:14px;top:70%;transform:translate(10px,-50%);z-index:44;width:min(272px,40vw);padding:10px 12px 9px;border-radius:14px;background:rgba(10,16,28,.9);border:1px solid rgba(255,211,107,.35);color:#f1f5f9;font-size:13px;line-height:1.5;opacity:0;pointer-events:none;transition:opacity .25s,transform .25s}
#city-quiz.on{opacity:1;transform:translate(0,-50%);pointer-events:auto}
#city-quiz .qz-k{font-size:12px;font-weight:800;letter-spacing:.06em;color:#ffd36b}
#city-quiz .qz-q{margin:3px 0 7px;font-size:13px;font-weight:700}
#city-quiz .qz-o{display:grid;gap:5px}
#city-quiz button{all:unset;cursor:pointer;padding:6px 10px;border-radius:9px;background:#ffffff14;display:flex;gap:8px;align-items:center}
#city-quiz button:hover{background:#ffffff26}
#city-quiz button kbd{font:800 12px system-ui;color:#0b0f16;background:#ffd36b;border-radius:5px;padding:1px 6px}
#city-quiz .qz-x{position:absolute;right:8px;top:6px;background:none;padding:2px 6px;color:#a8b5c7}
#city-quiz .qz-f{display:flex;justify-content:space-between;margin-top:7px;font-size:12px;color:#a8b5c7}
#city-quiz .qz-f button{background:none;padding:0;color:#a8b5c7;text-decoration:underline}
#city-quiz .qz-r{margin-top:2px;font-weight:700}
#city-quiz .qz-s{font-size:12px;color:#a8b5c7;margin-top:3px}
#city-quiz button:focus-visible{outline:2px solid #ffd36b;outline-offset:2px}
body.ui-z #city-quiz{scale:var(--uiz);transform-origin:100% 50%}
@media (prefers-reduced-motion:reduce){#city-quiz{transition:none}}
body.photo-mode #city-quiz{display:none}
body.mb-touch #city-quiz{right:calc(64px + var(--mb-r,0px));width:min(240px,60vw);top:calc(92px + var(--mb-t,0px));transform:translateX(8px);font-size:12px}body.mb-touch #city-quiz.on{transform:none}
body.mb-touch #city-quiz .qz-h{display:none}`;
  D.head.appendChild(qcss);
  const qel = Object.assign(D.createElement('div'), { id: 'city-quiz' });
  // 화면 읽기: 저절로 뜨는 문제라 초점을 뺏지 않는 이름 있는 영역 + 정중한 알림(문제와 결과를 읽어 줌). 보기 단추는 Tab 으로 닿고 1~3 키도 그대로
  qel.setAttribute('role', 'region'); qel.setAttribute?.('aria-label', '도시 퀴즈'); qel.setAttribute?.('aria-live', 'polite');
  D.body.appendChild(qel);
  let quiz = null, qT = 0;
  const qkd = e => {
    if (!quiz || quiz.done) return;
    const i = e.code === GUIDE_KEYS.quizSkip.code ? -1 : quizPick(e.code, QUIZ_N);
    if (i == null || i >= quiz.opts.length) return;
    e.preventDefault?.(); e.stopImmediatePropagation?.(); answer(i);
  };
  function closeQuiz() {
    clearTimeout(qT); qel.classList.remove('on'); quiz = null;
    globalThis.removeEventListener?.('keydown', qkd, true);
  }
  function answer(i) {
    if (!quiz || quiz.done) return;
    const q = quiz, ok = i === q.ans, R = REWARD;
    q.done = true; clearTimeout(qT);
    qlog.mark(q.city, i < 0 ? -1 : ok ? 1 : 0); save();
    if (i < 0) return closeQuiz();
    if (ok) { try { reward?.(R.quiz[0], R.quiz[1]); } catch {} }
    qel.innerHTML = `<div class="qz-k">🧠 <span>${q.name}</span> 퀴즈</div><div class="qz-q">${q.q}</div>`
      + `<div class="qz-r">${ok ? `✅ 정답! 보너스 +${R.quiz[0]} XP, +${R.quiz[1].toLocaleString()}원` : '❌ 아쉬워요. 정답:'} <span>${q.opts[q.ans]}</span></div><div class="qz-s">근거: ${q.src}</div>`;
    qT = setTimeout(closeQuiz, 3200);
    return ok;
  }
  function openQuiz(c, rnd) {
    const q = qz.make(c, rnd);
    if (!q) return null;
    quiz = q;
    qel.innerHTML = `<button type="button" class="qz-x" data-i="-1" aria-label="퀴즈 넘기기 (Esc)">✕</button><div class="qz-k">🧠 <span>${c.name}</span> 퀴즈</div><div class="qz-q">${q.q}</div>`
      + `<div class="qz-o">${q.opts.map((o, i) => `<button type="button" data-i="${i}"><kbd>${i + 1}</kbd><span>${o}</span></button>`).join('')}</div>`
      + `<div class="qz-f"><span class="qz-h">1, 2, 3 키로 답, Esc 넘기기</span><button type="button" data-off="1">퀴즈 그만 보기</button></div>`;
    qel.onclick = e => {
      const b = e.target?.closest?.('button'); if (!b) return;
      if (b.dataset.off) { qlog.off(); save(); if (!quiz.done) { quiz.done = true; qlog.mark(quiz.city, -1); save(); } closeQuiz(); toast?.('🧠 도시 퀴즈를 껐어요. J 창 전국 도시 탭에서 다시 켤 수 있어요'); return; }
      answer(+b.dataset.i);
    };
    qel.classList.add('on');
    globalThis.addEventListener?.('keydown', qkd, true);
    qT = setTimeout(() => answer(-1), 15000);
    return q;
  }
  function queueQuiz(c) {
    if (quiz || !qlog.due(c.id) || !qz.kinds(c).length) return;
    // 알림을 줄였으면 묻지 않음(물은 것으로 치지 않아 나중에 다시 물을 수 있음)
    if (toastLevel !== 'all') return;
    const tryOpen = n => { if (toastLevel !== 'all' || quiz || !qlog.due(c.id) || core.current?.id !== c.id) return; if (D.getElementById?.('god-vg') && n < 6) return setTimeout(() => tryOpen(n + 1), 5000); openQuiz(c); };
    setTimeout(() => tryOpen(0), 5600);
  }
  // 퀘스트 창 '전국 도시' 탭: 퀴즈 기록 카드, 꺼 두었으면 '다시 켜기'
  function quizCard() {
    const { asked, right } = qlog.stats(), off = !!core.saved.quizOff;
    return {
      got: right > 0, title: `🧠 도시 퀴즈 (맞힘 ${right}/${asked})`,
      desc: (off ? '꺼 둠. ' : '') + '도시에 처음 닿으면 그 도시 문제 하나 (도, 인구 순위, 시장, 열차 노선: 게임 속 데이터의 사실만)',
      btns: off ? [['🧠 퀴즈 다시 켜기', () => { delete core.saved.quizOff; save(); toast?.('🧠 도시 퀴즈를 다시 켰어요'); }]] : [],
    };
  }
  // 정상 전망(view-core.js): 산 정상(아틀라스)과 언덕 위 사진 명소 가까이 걸어 올라 지형으로 확인한 높은 곳에 서면 화면 가운데 아래에 작은 안내
  // (돌아가는 화살표, 둘러본 정도, 도심 방향 ◀ ▶). 플레이어가 직접 3/4 바퀴 둘러보면 도장. 카메라는 움직이지 않음(st.camYaw 를 읽기만)
  const view = createViewCore(VIEW_DATA, toXZ, core.saved, VIEW_TOP);
  const vcss = D.createElement('style');
  vcss.textContent = `#view-hint{position:fixed;left:50%;top:62%;transform:translate(-50%,6px);z-index:39;pointer-events:none;padding:8px 14px;border-radius:12px;background:rgba(10,16,28,.72);border:1px solid rgba(255,255,255,.18);color:#fff;font-size:13px;line-height:1.5;text-align:center;opacity:0;transition:opacity .4s,transform .4s}
#view-hint.on{opacity:1;transform:translate(-50%,0)}
#view-hint .vh-a{display:inline-block;font-size:20px;animation:vh-spin 4s linear infinite}
@keyframes vh-spin{to{transform:rotate(-360deg)}}
#view-hint .vh-d{font-size:12px;opacity:.85}
body.ui-z #view-hint{scale:var(--uiz);transform-origin:50% 50%}
@media (prefers-reduced-motion:reduce){#view-hint .vh-a{animation:none}#view-hint{transition:opacity .2s}}
body.photo-mode #view-hint{display:none}`;
  D.head.appendChild(vcss);
  // 전망 안내(#view-hint)는 둘러보기 %가 0.5 s 마다 바뀌어 읽기 알림을 일부러 안 붙임(처음 알림이 같은 말을 알려 줌)
  const vel = Object.assign(D.createElement('div'), { id: 'view-hint' });
  D.body.appendChild(vel);
  const CITY_XZ = CITY_DATA.cities.map(c => { const [x, z] = toXZ(c.lat, c.lon); return { name: c.name, x, z }; });
  const nearCity = (x, z) => CITY_XZ.reduce((b, c) => (Math.hypot(c.x - x, c.z - z) < Math.hypot(b.x - x, b.z - z) ? c : b));
  let vAt = null;
  function checkView(x, z, now = Date.now()) {
    const st = G?.st, walk = !!st && st.mode === 'walk' && st.onGround !== false && !trafficNow()?.riding;
    let ev;
    try { ev = view.step({ x, z, walk, camYaw: st?.camYaw }, G?.heightAt, now); } catch { ev = { at: null }; }
    const R = REWARD;
    if (ev.at) {
      if (vAt !== ev.at) { vAt = ev.at; toast?.(`🏔️ ${ev.at.name}: 높은 곳이에요. 마우스로 천천히 한 바퀴 둘러보면 전망 도장`); }
      const c = nearCity(x, z), r = view.rel(x, z, c.x, c.z, st?.camYaw ?? 0), dir = Math.abs(r) < 0.35 ? '▲' : r > 0 ? '◀' : '▶';
      vel.innerHTML = `<span class="vh-a">⟲</span> 둘러보기 ${Math.round(ev.turned * 100)}%<div class="vh-d">${dir} <span>${c.name}</span> 도심 방향</div>`;
      vel.classList.add('on');
    } else { vAt = null; vel.classList.remove('on'); }
    if (ev.stamped) {
      const { got, n } = view.progress();
      toast?.(`🏔️ 전망 도장: ${ev.stamped.name} (${got}/${n}) +${R.view[0]} XP`);
      if (ev.complete) setTimeout(() => toast?.(`🏆 정상 전망 ${n}곳 모두! +${R.viewAll[0]} XP, ${R.viewAll[1].toLocaleString()}원`), 2400);
      try { reward?.(R.view[0] + (ev.complete ? R.viewAll[0] : 0), R.view[1] + (ev.complete ? R.viewAll[1] : 0)); } catch {}
      save();
    }
    return ev;
  }
  // 퀘스트 창 '전국 도시' 탭: 정상 전망 카드, '다음 전망 지점으로'(위치는 추정이라 도착 뒤 걸어서 꼭대기로)
  // 시티 투어 버스(tour-core.js): 광역시마다 이미 있는 명소,먹거리,전망 3~5곳 고리. J 창 카드에서 고르면 다음 정류장을 지도 목적지로(차에서 Z 자동 주행),
  // 미니맵에 고리 선과 번호 점(번들 지도는 그대로: map.drawMini 를 감싸 그린 뒤 같은 캔버스에 덧그림, 불투명 선이라 겹쳐 그려도 같음), 정류장마다 알림
  const tour = createTourCore(buildTours({ cities: CITY_DATA.cities, photo: PHOTO_DATA.cities, food: FOOD_DATA.cities, views: VIEW_DATA.views, tops: VIEW_TOP }, toXZ), core.saved);
  let tourD = null, tourPrevD = null;
  const tourDest = () => {
    const m = map(); if (!m) return;
    const nx = tour.next();
    if (!nx) { if (tourD && m.dest === tourD) m.dest = tourPrevD || null; tourD = tourPrevD = null; return; }
    if (!tourD || m.dest !== tourD) tourPrevD = m.dest || null;
    m.dest = tourD = { x: nx.stop.x, z: nx.stop.z, label: nx.stop.name };
  };
  function drawTourRoute(st) {
    const t = tour.active, cv = D.getElementById?.('minic'); if (!t || !cv || !st?.pos) return;
    const g = cv.getContext('2d'); if (!g) return;
    // src/map.js drawMini 와 같은 투영(반경, 진행 방향 위, 차에서 내 위치 아래로)
    const Rw = cv.width, hR = Rw * .5, radM = st.mode === 'fly' ? 680 : st.mode === 'drive' ? 320 : 185, ppm = hR / radM;
    const ang = st.miniUp ? 0 : st.camYaw, oy = !st.miniUp && st.mode === 'drive' ? hR * .32 : 0, ca = Math.cos(ang), sa = Math.sin(ang);
    const pt = (x, z) => { const dx = (x - st.pos.x) * ppm, dz = (z - st.pos.z) * ppm; return [hR + dx * ca - dz * sa, hR + oy + dx * sa + dz * ca]; };
    const got = tour.got, nx = tour.next();
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath(); g.arc(hR, hR, hR - 2, 0, Math.PI * 2); g.clip();
    g.lineCap = g.lineJoin = 'round';
    const path = () => { g.beginPath(); t.stops.forEach((s, i) => { const [px, py] = pt(s.x, s.z); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.closePath(); };
    path(); g.strokeStyle = '#ffffff'; g.lineWidth = 9; g.stroke();
    path(); g.strokeStyle = '#7c3aed'; g.lineWidth = 5; g.stroke();
    g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    t.stops.forEach((s, i) => {
      const [px, py] = pt(s.x, s.z);
      g.beginPath(); g.arc(px, py, 11, 0, Math.PI * 2);
      g.fillStyle = got.includes(i) ? '#9ca3af' : nx?.i === i ? '#f59e0b' : '#7c3aed'; g.fill();
      g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.stroke();
      g.fillStyle = '#ffffff'; g.fillText(String(i + 1), px, py + 1);
    });
    g.restore();
  }
  function hookMini() {
    const m = map(); if (!m || m.__tourRoute || typeof m.drawMini !== 'function') return;
    const orig = m.drawMini;
    m.__tourRoute = true;
    m.drawMini = function (st, cam, force) { const r = orig.call(this, st, cam, force); try { drawTourRoute(st); } catch {} return r; };
  }
  function startTour(id) {
    const t = tour.start(id); if (!t) return null;
    hookMini(); tourDest(); save();
    const nx = tour.next();
    toast?.(`🚌 ${t.city} 시티 투어 출발: ${t.stops.length}곳 한 바퀴 ${fmtD(t.len)}, 첫 정류장 ${nx.stop.name} (지도에 표시, 차에서 Z: 자동 주행)`);
    return t;
  }
  function stopTour() { const t = tour.active; tour.stop(); tourDest(); save(); if (t) toast?.(`🚌 ${t.city} 시티 투어 그만둠`); }
  function checkTour(x, z, now = Date.now()) {
    if (!tour.active) return null;
    // 다시 불러온 판(저장된 진행 중 투어)도 미니맵 고리와 목적지를 이어 감
    hookMini(); if (!tourD) tourDest();
    const ev = tour.step(x, z, now), R = REWARD;
    if (!ev) return null;
    if (ev.done) toast?.(`🏆 ${ev.tour.city} 시티 투어 한 바퀴 완주! ${ev.stop.name}까지 ${ev.total}곳 +${R.tour[0]} XP, ${R.tour[1].toLocaleString()}원`);
    else toast?.(`🚌 ${ev.tour.city} 시티 투어 ${ev.n}/${ev.total}: ${ev.stop.name} 도착! 다음 ${ev.next.stop.name} ${fmtD(Math.hypot(ev.next.stop.x - x, ev.next.stop.z - z))}`);
    try { reward?.(ev.done ? R.tour[0] : R.tourStop[0], ev.done ? R.tour[1] : R.tourStop[1]); } catch {}
    tourDest(); save();
    return ev;
  }
  function tourCard(x, z) {
    const t = tour.active, done = tour.saved.done;
    if (t) {
      const got = tour.got, nx = tour.next();
      return {
        got: false, title: `🚌 ${t.city} 시티 투어 (${got.length}/${t.stops.length})`,
        desc: t.stops.map((s, i) => `${got.includes(i) ? '✅' : nx?.i === i ? '➡️' : '⬜'} ${i + 1}. ${s.icon} <span>${s.name}</span>`).join(SEP) + `<br>한 바퀴 ${fmtD(t.len)}, 미니맵 보라색 고리를 따라 정류장 ${TOUR_REACH_M} m 안에 들면 도착`,
        btns: [['🧭 다음 정류장 표시', () => tourDest()], ['🛑 투어 그만두기', () => stopTour()]],
      };
    }
    const n = Object.keys(done).length;
    return {
      got: n === tour.tours.length && n > 0, title: `🚌 시티 투어 버스 (완주 ${n}/${tour.tours.length})`,
      desc: tour.tours.map(t => `${done[t.id] ? '✅' : '⬜'} <span>${t.city}</span> ${t.stops.length}곳 ${fmtD(t.len)}`).join(SEP) + '<br>도시를 골라 출발: 명소,먹거리,전망 3~5곳을 한 바퀴, 정류장마다 알림',
      btns: tour.tours.map(t => [`🚌 ${t.city}`, () => startTour(t.id)]),
    };
  }
  // 엽서(postcard-core.js): 사진 명소(photo.near) 안이나 정상 전망 꼭대기(view.near 이고 isTop)에서 Shift+P 로 지금 화면을 종이 틀에 넣어
  // 장소 이름, 도시, 날짜(KST)를 찍고 JPEG 로 내려받기(toDataURL, 네트워크 없음). 화면 캔버스는 사진 모드,폰 카메라처럼 그리기 직후 바로 읽음.
  // Shift+P 는 캡처 단계에서 먼저 받아 다른 P 동작으로 안 감(public/life/life.js Shift+J 와 같은 방식), 운전 중은 빼고. 키 듣기는 그런 자리에
  // 서 있는 동안만 붙임(다른 곳의 키 동작과 퀴즈 카드 키 듣기에 손대지 않음). 처음 그 자리에 오면 알림 한 번
  let postKey = null, postOn = false;
  const postSeen = new Set();
  // 지방 사진 명소(scenic-core.js): 광역시 밖 도시 명소(l, p) SCENE_R 안에서 사진 모드(F2)를 켜면 명소 쪽으로 구도를 잡고 엽서 앨범에 담음.
  // F2 는 메뉴(public/ui/menu.js)가 먼저 잡아 멈추므로 키 대신 body.photo-mode 가 켜지는 순간을 0.5 s 확인에서 봄. 엽서(Shift+P)도 여기서 되고 앨범에 담김
  const scenic = scenicSpots(CITY_DATA.cities, toXZ, { skipCities: PHOTO_DATA.cities.map(c => c.id), avoid: [...photo.spots, ...view.views] });
  const album = createAlbum(core.saved), sceneSeen = new Set();
  let scenePm = false, sceneDist = null;
  // 가림막 확인(clearShot): 청크 충돌체(streamer.collider) 건물 지붕 아래(roofAt)와 담,벽(push, 랜드마크 제외). src/lazy-entry.js shotBlocked 와 같은 판정
  const sceneTmp = { x: 0, y: 0, z: 0 };
  const sceneBlocked = () => { const c = G?.streamer?.collider; if (!c?.roofAt) return null; return (x, y, z) => { if (c.roofAt(x, z, Infinity) > y) return true; if (!c.push) return false; sceneTmp.x = x; sceneTmp.y = y; sceneTmp.z = z; const w = c.push(sceneTmp, 0.3, y); return !!(w && !w.b?._landmark); }; };
  const sceneNear = (x, z) => { let b = null, bd = SCENE_R; for (const s of scenic) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { b = s; bd = d; } } return b; };
  const sceneId = s => 's:' + s.id;
  const sceneGot = () => scenic.filter(s => album.has(sceneId(s))).length;
  function checkScene(x, z) {
    const s = G?.st?.mode === 'drive' ? null : sceneNear(x, z), pm = !!D.body?.classList?.contains?.('photo-mode');
    if (s && !pm && !album.has(sceneId(s)) && !sceneSeen.has(s.id)) { sceneSeen.add(s.id); toast?.(`🖼️ ${s.name}: F2 사진 모드로 구도 잡기`); }
    const turnedOn = pm && !scenePm, turnedOff = !pm && scenePm; scenePm = pm;
    // 사진 모드를 끄면 구도 잡을 때 바꾼 카메라 거리를 되돌림(그사이 휠로 바꿨으면 그대로)
    if (turnedOff && sceneDist && G?.st && G.st.camDist === sceneDist.set) G.st.camDist = sceneDist.prev;
    if (turnedOff) sceneDist = null;
    return turnedOn && s ? frameScene(s) : null;
  }
  function frameScene(s, now = Date.now()) {
    const st = G?.st; if (!st?.pos) return null;
    const f = sceneFrame(st.pos, s, G?.heightAt);
    st.camYaw = f.yaw; st.camPitch = f.pitch;
    // 카메라 앞 CLEAR_M(6 m) 안 가림막이면 올리고 거리를 바꿔 맑은 자리로(머리 높이는 src/main.js 와 같은 +1.6)
    const T = { x: st.pos.x, y: (st.pos.y ?? 0) + 1.6, z: st.pos.z }, cam = G?.camera;
    const cs = clearShot(T, f.yaw, f.pitch, st.camDist ?? 7, sceneBlocked(), { fov: cam?.fov || 65, aspect: cam?.aspect || 16 / 9, ground: G?.heightAt });
    st.camPitch = cs.pitch;
    if (Number.isFinite(st.camDist) && cs.dist !== st.camDist) { sceneDist = { prev: sceneDist?.prev ?? st.camDist, set: cs.dist }; st.camDist = cs.dist; }
    f.pitch = cs.pitch; f.dist = cs.dist; f.clear = cs.clear;
    const ev = album.add(sceneId(s), s.name, '🖼️', now), R = SCENE_REWARD;
    if (ev.first) {
      toast?.(`🖼️ 엽서 앨범에 담았어요: ${s.name} (${sceneGot()}/${scenic.length}) +${R[0]} XP`);
      try { reward?.(R[0], R[1]); } catch {}
    } else toast?.(`🖼️ ${s.name} 구도를 잡았어요 (앨범에 있어요)`);
    save();
    return { spot: s, ...f, first: ev.first };
  }
  function albumCard(x, z) {
    const ls = album.list(), got = sceneGot(), n = scenic.length;
    const nx = scenic.filter(s => !album.has(sceneId(s))).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    const day = t => { const d = new Date(t + 9 * 36e5); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
    return {
      got: got === n, title: `🖼️ 엽서 앨범 (${ls.length})`,
      desc: (ls.length ? ls.slice(0, 12).map(e => `${e.k} <span>${e.p}</span> ${day(e.l)}${e.n > 1 ? ` x${e.n}` : ''}`).join('<br>') : '<span>지방 도시 명소에서 사진 모드(F2)를 켜거나 엽서(Shift+P)를 저장하면 여기에 모여요</span>')
        + (ls.length > 12 ? `<br><span>그 밖에 ${ls.length - 12}장</span>` : '') + `<br><span>지방 사진 명소 ${got}/${n}</span>`,
      btns: nx ? [['🖼️ 다음 사진 명소로', () => { teleport?.(nx.x, nx.z, nx.name); }]] : [],
    };
  }
  function postPlace(x, z) {
    const s = photo.near(x, z); if (s) return { id: 'p:' + s.id, place: s.name, kind: '📸' };
    const v = view.near(x, z);
    try { if (v && view.isTop(x, z, G?.heightAt)) return { id: 'v:' + v.id, place: v.name, kind: '🏔️' }; } catch {}
    const sc = sceneNear(x, z); if (sc) return { id: sceneId(sc), place: sc.name, kind: '🖼️' };
    return null;
  }
  function checkPost(x, z) {
    const pl = postPlace(x, z), k = pl?.id || null;
    if (k && k !== postKey && !postSeen.has(k)) { postSeen.add(k); setTimeout(() => toast?.(`📮 ${pl.place}: Shift+P 엽서 저장`), 2600); }
    postKey = k;
    if (!!pl !== postOn) { postOn = !!pl; globalThis[postOn ? 'addEventListener' : 'removeEventListener']?.('keydown', postKd, true); }
    return pl;
  }
  function makePostcard(x = G?.st?.pos?.x, z = G?.st?.pos?.z, now = Date.now()) {
    const pl = Number.isFinite(x) ? postPlace(x, z) : null;
    if (!pl) { toast?.('📮 엽서는 사진 명소나 정상 전망 꼭대기에서 Shift+P'); return null; }
    const r = G?.renderer, c = r?.domElement; if (!c?.width) return null;
    try { r.render?.(G.scene, G.camera); } catch {}
    const L = postLayout(c.width, c.height), cv = D.createElement('canvas'); cv.width = L.W; cv.height = L.H;
    const g = cv.getContext?.('2d'); if (!g) return null;
    const tr = s => { try { return globalThis.__i18n?.tr?.(s) ?? s; } catch { return s; } };
    drawPostcard(g, c, c.width, c.height, { place: pl.place, city: core.cityAt(x, z)?.name || '', kind: pl.kind, now, tr });
    let url = ''; try { url = cv.toDataURL('image/jpeg', .92); } catch {}
    if (!url) { toast?.('📮 엽서를 만들지 못했어요'); return null; }
    const name = `postcard-${safeName(pl.place)}-${kstStamp(now).file}.jpg`, a = D.createElement('a');
    a.href = url; a.download = name; D.body?.appendChild?.(a); a.click?.(); a.remove?.();
    if (!core.saved.post || typeof core.saved.post !== 'object') core.saved.post = {};
    core.saved.post[pl.id] = (core.saved.post[pl.id] || 0) + 1; album.add(pl.id, pl.place, '📮', now); save();
    toast?.(`📮 엽서 저장: ${pl.place}`);
    return { name, url, place: pl.place, w: L.W, h: L.H };
  }
  const postKd = e => {
    // 여정 안내의 GUIDE_KEYS.postcard(Shift+P)와 같은 키(tests/journey-guide.mjs 가 맞춤 확인)
    if (e.code !== 'KeyP' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    // 운전 중 Shift+P 는 차 네온 색 바꾸기(public/carjack/carjack.js)라 그대로 둠
    if (G?.st?.mode === 'drive') return;
    const ae = D.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    e.preventDefault?.(); e.stopImmediatePropagation?.();
    if (!e.repeat) makePostcard();
  };
  // 맛보기(taste-core.js): 맛 지도 장소 TASTE_R 안에서 걸을 때(운전 중 아님) Shift+T 로 그 고장 요리 한 그릇. 처음 한 번 XP, 도시 요리 모두면 보너스.
  // 키는 여정 안내 GUIDE_KEYS.taste. 가까이 있을 때만 잡는 키라 평소 T(시간대 바꾸기)는 그대로
  const tasting = createTasting(core.saved, FOOD_DATA, toXZ), tasteSeen = new Set();
  let tasteAt = null, tasteOn = false;
  function checkTaste(x, z) {
    const s = G?.st?.mode === 'drive' ? null : tasting.near(x, z);
    if (s && s.id !== tasteAt?.id && !tasteSeen.has(s.id)) { tasteSeen.add(s.id); toast?.(tasting.saved[s.id] ? `${s.icon} ${s.name}: Shift+T 로 ${s.dish} 한 그릇 더` : `${s.icon} ${s.name}: Shift+T 로 ${s.dish} 맛보기`); }
    tasteAt = s;
    if (!!s !== tasteOn) { tasteOn = !!s; globalThis[tasteOn ? 'addEventListener' : 'removeEventListener']?.('keydown', tasteKd, true); }
    return s;
  }
  function tasteNow(x = G?.st?.pos?.x, z = G?.st?.pos?.z, now = Date.now()) {
    const s = Number.isFinite(x) && G?.st?.mode !== 'drive' ? tasting.near(x, z) : null, R = TASTE_REWARD;
    if (!s) { toast?.('😋 맛보기는 맛 지도 시장,먹거리 골목 가까이에서 걸을 때 Shift+T'); return null; }
    const ev = tasting.taste(s, now);
    if (!ev.first) { toast?.(`${s.icon} ${s.dish} 한 그릇 더 (맛보기 기록은 그대로예요)`); return ev; }
    toast?.(`${s.icon} ${s.dish} 맛봤어요: ${s.name} (${ev.got}/${ev.n}) +${R.dish[0]} XP`);
    if (ev.cityDone) setTimeout(() => toast?.(`🏆 ${CITY_NAME[s.city] || s.city} 대표 요리 모두 맛봄! +${R.city[0]} XP, ${R.city[1].toLocaleString()}원`), 2400);
    try { reward?.(R.dish[0] + (ev.cityDone ? R.city[0] : 0), R.dish[1] + (ev.cityDone ? R.city[1] : 0)); } catch {}
    save();
    return ev;
  }
  const tasteKd = e => {
    if (!keyIs(GUIDE_KEYS.taste, e)) return;
    if (G?.st?.mode === 'drive') return;
    const ae = D.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    e.preventDefault?.(); e.stopImmediatePropagation?.();
    if (!e.repeat) tasteNow();
  };
  function tasteCard(x, z) {
    const { got, n } = tasting.progress(), lg = tasting.log(), nx = tasting.next(x, z);
    return {
      got: got === n, title: `${got === n ? '🏆' : '😋'} 맛보기 기록 (${got}/${n})`,
      desc: (lg.length ? lg.map(s => `${s.icon} <span>${s.dish}</span>, <span>${s.name}</span>`).join('<br>') : '<span>맛 지도 시장,먹거리 골목 가까이에서 Shift+T 로 그 고장 요리를 맛보세요</span>')
        + (nx ? `<br>➡️ <span>${nx.dish}</span>, <span>${nx.name}</span>` : ''),
      btns: nx ? [['😋 다음 맛보기로', () => { teleport?.(nx.x, nx.z, nx.name); }]] : [],
    };
  }
  // 수집 지도(J 창 🗺️ 수집 지도 탭): 시도마다 도시 도장, 명소, 사진 명소, 맛보기를 세어 도식 지도에 칠함. sel 은 고른 시도 차례(MAP_DATA.provs), -1 이면 없음
  let mapPathsC = null;
  function mapView(sel = -1) {
    const provs = MAP_DATA.provs;
    const st = mapCollect(provs, { cities: core.cities, saved: core.saved, scenic, albumHas: id => album.has(id), taste: tasting.spots, tasteSaved: tasting.saved });
    mapPathsC ||= mapPaths(MAP_DATA);
    let got = 0, n = 0; for (const p of provs) { got += st[p].got; n += st[p].n; }
    const started = provs.filter(p => st[p].got).length, k = sel >= 0 && sel < provs.length ? sel : -1;
    const sw = L => `<i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 3px 0 6px;vertical-align:-1px;background:${LEVEL_FILL[L]}" aria-hidden="true"></i>`;
    const legend = `${sw(0)}<span>아직 없음</span>${sw(2)}<span>조금 모음</span>${sw(4)}<span>모두 모음</span>`;
    const list = provs.map((p, i) => ({ k: i, name: p, got: st[p].got, n: st[p].n, level: mapLevel(st[p].got, st[p].n), label: `🗺️ ${p} ${st[p].got}/${st[p].n}` }));
    let detail = null;
    if (k >= 0) {
      const p = provs[k], s = st[p];
      const body = s.n ? MAP_CATS.filter(c => s[c.key].length).map(c => `${c.icon} <span>${c.name}</span> ${s[c.key].filter(e => e.got).length}/${s[c.key].length}<br>`
        + s[c.key].map(e => `${e.got ? '✅' : '⬜'} <span>${e.name}</span>`).join(SEP)).join('<br>')
        : '<span>이 지도에 모을 것이 없는 곳이에요 (서울 25구는 퀘스트 도감에서 모아요)</span>';
      detail = { got: s.n > 0 && s.got === s.n, title: `${s.n && s.got === s.n ? '🏆' : '🗺️'} ${p} 수집 (${s.got}/${s.n})`, desc: body };
    }
    return {
      got: n > 0 && got === n, title: `🗺️ 수집 지도 (${got}/${n})`,
      desc: mapSvg(MAP_DATA, st, k, mapPathsC, `수집 지도: ${started}개 시도에서 모음 (${got}/${n})`) + legend + '<br><span>지도나 아래 단추에서 시도를 고르면 그곳 목록이 보여요</span>',
      provs: list, detail, stats: st,
    };
  }
  function viewCard(x, z) {
    const { got, n } = view.progress(), nx = view.next(x, z);
    return {
      got: got === n, title: `${got === n ? '🏆' : '🏔️'} 정상 전망 (${got}/${n})`,
      desc: view.views.map(v => `${view.saved[v.id] ? '✅' : '⬜'} <span>${v.name}</span>`).join(SEP) + '<br>높은 곳에 걸어 올라 마우스로 한 바퀴 둘러보면 도장',
      go: nx && (() => teleport?.(nx.x, nx.z, nx.name)),
    };
  }
  // 여행 업적(achieve-core.js): J 창 '전국 도시' 탭 맨 위 배지 카드 하나, 놀이마다 배지와 막대, 가장 가까운 못 한 것 하나를 '다음 추천'으로
  function achieveCats() {
    const sm = api.summary(), fT = core.cities.reduce((n, c) => n + c.food.length, 0), pp = pass.progress();
    return [
      { key: 'city', icon: '🎫', name: '도시 도장', got: sm.cities, n: sm.total },
      { key: 'food', icon: '🍜', name: '맛 지도', got: Object.keys(core.saved.food || {}).length, n: fT },
      { key: 'photo', icon: '📸', name: '사진 명소', ...photo.progress() },
      { key: 'view', icon: '🏔️', name: '정상 전망', ...view.progress() },
      { key: 'rail', icon: '🚄', name: '철도 역', ...rail.progress() },
      { key: 'pass', icon: '🚌', name: '교통 패스', got: pp.got, n: pp.n, goal: pp.goal },
      { key: 'souv', icon: '🎁', name: '기념품', ...souv.progress() },
      { key: 'market', icon: '🧺', name: '오일장 구경', got: market.markets.filter(m => savedObj('mktv')[m.name]).length, n: market.markets.length },
      { key: 'fest', icon: '🎉', name: '축제 구경', got: fest.fests.filter(f => savedObj('festv')[f.id]).length, n: fest.fests.length },
      { key: 'tour', icon: '🗺️', name: '시티 투어', got: tour.tours.filter(t => tour.saved.done[t.id]).length, n: tour.tours.length },
    ].map(c => ({ key: c.key, icon: c.icon, name: c.name, got: c.got, n: c.n, goal: c.goal }));
  }
  const centre = c => c?.regions?.[0] || null;
  function achieveCands(x, z, now = Date.now()) {
    const out = [], near = (list, f) => { let b = null, bd = Infinity; for (const it of list) { const p = f(it); if (!p) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; b = { it, p }; } } return b; };
    const S = core.saved;
    let b = near(core.cities.filter(c => !S.cities?.[c.id]), centre); if (b) out.push({ key: 'city', icon: '🎫', label: `${b.it.name} 도착 도장`, ...b.p });
    b = near(core.cities.flatMap(c => c.food).filter(s => !S.food?.[s.id]), s => s); if (b) out.push({ key: 'food', icon: '🍜', label: b.it.name, ...b.p });
    const ph = photo.next(x, z); if (ph) out.push({ key: 'photo', icon: '📸', label: ph.name, x: ph.x, z: ph.z });
    const vw = view.next(x, z); if (vw) out.push({ key: 'view', icon: '🏔️', label: `${vw.name} 꼭대기`, x: vw.tx ?? vw.x, z: vw.tz ?? vw.z });
    b = near(rail.stations.filter(st => !rail.saved[st.name]), st => st); if (b) out.push({ key: 'rail', icon: '🚄', label: b.it.name, ...b.p });
    if (!pass.progress().done) { b = near(pass.items().filter(i => !i.got), i => centre(core.cities.find(c => c.id === i.city))); if (b) out.push({ key: 'pass', icon: '🚌', label: `${CITY_NAME[b.it.city] || b.it.city} 버스 타기`, ...b.p }); }
    // 장: 오늘이나 앞으로 9일 안 장날이 오는 못 가 본 장, 이름 옆에 언제인지
    b = near(market.markets.filter(m => !savedObj('mktv')[m.name]), m => m);
    if (b) { let k = 0; while (k < 10 && !market.isDay(b.it, now + k * 864e5)) k++; if (k < 10) out.push({ key: 'market', icon: '🧺', label: k ? `${b.it.name} (${k}일 뒤 장날)` : `${b.it.name} (오늘 장날)`, ...b.p }); }
    // 축제: 지금 기간인 것만
    b = near(fest.activeList(now).filter(f => !savedObj('festv')[f.id]), f => f); if (b) out.push({ key: 'fest', icon: b.it.icon, label: b.it.name, ...b.p });
    // 시티 투어: 하고 있으면 다음 정류장을 먼저, 아니면 가장 가까운 안 돈 투어의 출발점
    const nx = tour.next();
    if (nx) out.push({ key: 'tour', icon: '🗺️', label: `시티 투어 다음 정류장 ${nx.stop.name}`, x: nx.stop.x, z: nx.stop.z, prefer: true });
    else { b = near(tour.tours.filter(t => !tour.saved.done[t.id]), t => t.stops[0]); if (b) out.push({ key: 'tour', icon: '🗺️', label: `${b.it.city} 시티 투어`, ...b.p }); }
    return out;
  }
  function achieveCard(x, z, now = Date.now()) {
    const sm = summarize(achieveCats()), nx = suggest(achieveCands(x, z, now), x, z);
    return {
      got: sm.gold === sm.total, title: `🏅 여행 업적 (금 배지 ${sm.gold}/${sm.total}, ${sm.pct}%)`,
      desc: sm.rows.map(barHtml).join('') + (nx ? `<div class="ach-next">💡 다음 추천: ${nx.icon} <span>${nx.label}</span> ${fmtD(nx.d)}</div>` : '<div class="ach-next">🎉 지금 할 수 있는 것은 모두 했어요</div>'),
      next: nx,
      btns: nx ? [['🧭 추천 지도에 표시', () => { const m = map(); if (m) m.dest = { x: nx.x, z: nx.z, label: nx.label }; toast?.(`🧭 ${nx.label} ${fmtD(nx.d)}, 지도에 표시`); }], ['🚀 추천으로 가기', () => teleport?.(nx.x, nx.z, nx.label)]] : [],
      rows: sm.rows,
    };
  }
  const acss = D.createElement('style');
  acss.textContent = '.ach-row{margin:3px 0;font-size:13px}.ach-h{display:flex;align-items:baseline;gap:4px;white-space:nowrap}.ach-h span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}.ach-h em{flex:none;margin-left:auto;font-style:normal;opacity:.8;font-variant-numeric:tabular-nums}.ach-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden;margin-top:2px}.ach-bar i{display:block;height:100%;background:linear-gradient(90deg,#f59e0b,#fde68a)}.ach-next{margin-top:6px;font-size:13px;opacity:.95}';
  D.head?.appendChild?.(acss);
  // 역 수집가(metro-core.js, 데이터 metro-data.js): 지방 도시철도는 탈 수 없으니 걸어서 역 출입구 30 m 안에 들면 그 역 수집.
  // 노선마다 배지(achieve-core 단계: 하나 🥉, 절반 🥈, 모두 🥇), 노선을 다 모으면 보상, 도시 노선을 모두 모으면 도시 완성
  const metro = createMetroCollector(METRO_DATA, core.saved);
  function checkMetro(x, z, now = Date.now()) {
    const st = G?.st;
    if (st && (st.mode !== 'walk' || trafficNow()?.riding)) return null;
    const ev = metro.step(x, z, now), R = REWARD;
    if (!ev) return null;
    toast?.(`🚇 역 수집: ${ev.station.name} (${ev.lines.map(l => `${l.line.name} ${l.got}/${l.n}`).join(', ')})`);
    let xp = R.metro[0], won = R.metro[1];
    for (const l of ev.lines) if (l.done) { xp += R.metroLine[0]; won += R.metroLine[1]; setTimeout(() => toast?.(`🥇 ${l.line.name} 역을 모두 모았어요! +${R.metroLine[0]} XP, ${R.metroLine[1].toLocaleString()}원`), 2400); }
    if (ev.cityDone) { xp += R.metroCity[0]; won += R.metroCity[1]; setTimeout(() => toast?.(`🏆 ${ev.station.city} 도시철도 역 수집 완성! +${R.metroCity[0]} XP, ${R.metroCity[1].toLocaleString()}원`), 4800); }
    try { reward?.(xp, won); } catch {}
    save();
    return ev;
  }
  function metroCard(x, z) {
    const p = metro.progress(), nx = metro.next(x, z);
    const rows = [...new Set(metro.lines.map(l => l.city))].map(city => `<div class="ach-next"><b><span>${city}</span></b></div>` + metro.cityLines(city).map(l => {
      const lp = metro.lineProgress(l), t = tier(lp.got, lp.n);
      return barHtml({ badge: TIERS[t], icon: '🚇', name: l.name, got: lp.got, goal: lp.n, frac: lp.got / lp.n });
    }).join('')).join('');
    return {
      got: p.lines === p.nLines, title: `🚇 역 수집가 (${p.got}/${p.n}역, 노선 ${p.lines}/${p.nLines})`,
      desc: rows + `<div class="ach-next">지방 도시철도는 탈 수 없어요. 걸어서 역 출입구 ${METRO_R} m 안에 들면 그 역 수집${nx ? `<br>💡 가장 가까운 안 간 역: <span>${nx.station.name}</span> ${fmtD(nx.d)}` : ''}</div>`,
      btns: nx ? [['🧭 가까운 역 지도에 표시', () => { const m = map(); if (m) m.dest = { x: nx.x, z: nx.z, label: nx.station.name }; toast?.(`🧭 ${nx.station.name} ${fmtD(nx.d)}, 지도에 표시`); }]] : [],
      next: nx,
    };
  }
  // 해돋이, 해넘이 도장(sun-core.js): 바닷가 해돋이 5곳, 해넘이 2곳. 시간대(T)가 맞고 해 쪽을 바라보면 도장. 처음 오면 알림 한 번,
  // 카드에 실제 오늘 시각(계산). 카메라와 시간대는 읽기만 함(바꾸지 않음)
  const sun = createSunSpots({ cities: CITY_DATA.cities, photo: PHOTO_DATA.cities, views: VIEW_DATA.views, tops: VIEW_TOP }, toXZ, core.saved);
  let sunHint = null;
  function checkSun(x, z, now = Date.now()) {
    const st = G?.st, ev = sun.step({ x, z, ok: !st || st.mode !== 'fly', camYaw: st?.camYaw, tod: G?.env?.tod }, now), R = REWARD;
    const at = ev.at;
    if (at && at.id !== sunHint && !ev.done && !ev.stamped) {
      const rise = at.kind === 'rise', t = sun.todayTime(at, now);
      toast?.(rise ? `🌅 ${at.name}: 해돋이 명소예요. T 키로 아침 시간대로 바꾸고 동쪽 바다를 바라보면 도장 (실제 오늘 해돋이 ${t}, 계산)`
        : `🌇 ${at.name}: 해넘이 명소예요. T 키로 노을 시간대로 바꾸고 서쪽 바다를 바라보면 도장 (실제 오늘 해넘이 ${t}, 계산)`);
    }
    sunHint = at ? at.id : null;
    if (ev.stamped) {
      const { got, n } = sun.progress(), s = ev.stamped;
      toast?.(s.kind === 'rise' ? `🌅 해돋이 도장: ${s.name} (${got}/${n}) +${R.sun[0]} XP` : `🌇 해넘이 도장: ${s.name} (${got}/${n}) +${R.sun[0]} XP`);
      if (ev.complete) setTimeout(() => toast?.(`🏆 해돋이, 해넘이 ${n}곳 모두! +${R.sunAll[0]} XP, ${R.sunAll[1].toLocaleString()}원`), 2400);
      try { reward?.(R.sun[0] + (ev.complete ? R.sunAll[0] : 0), R.sun[1] + (ev.complete ? R.sunAll[1] : 0)); } catch {}
      save();
    }
    return ev;
  }
  function sunCard(x, z, now = Date.now()) {
    const { got, n } = sun.progress(), nx = sun.next(x, z);
    return {
      got: got === n, title: `${got === n ? '🏆' : '🌅'} 해돋이, 해넘이 (${got}/${n})`,
      desc: sun.spots.map(s => `${sun.saved[s.id] ? '✅' : '⬜'} ${s.kind === 'rise' ? '🌅' : '🌇'} <span>${s.name}</span> <span>${s.kind === 'rise' ? '해돋이' : '해넘이'} ${sun.todayTime(s, now)}</span>`).join(SEP)
        + '<br>바닷가에서 T 키로 시간대를 아침(해돋이)이나 노을(해넘이)로 바꾸고 해 쪽 바다를 바라보면 도장. 시각은 오늘 실제 시각(계산, 추정)',
      btns: nx ? [['🧭 가까운 곳 지도에 표시', () => { const m = map(); if (m) m.dest = { x: nx.spot.x, z: nx.spot.z, label: nx.spot.name }; toast?.(`🧭 ${nx.spot.name} ${fmtD(nx.d)}, 지도에 표시`); }]] : [],
      next: nx,
    };
  }
  // 지역 라디오(radio-core.js): 광역시에 들어서고 RADIO_DELAY(배너,계절 연출 뒤) 지나서 작은 라디오 칸 하나(8 s, 알림 1.8 s 로는 못 읽음).
  // 게임 상태만 읽음: 둘레 움직이는 차 수, 시간대, 날씨, 달, 그 도시 안 오늘 장날,축제,야시장. 같은 도시는 30분 안에 다시 안 함
  const radioGate = createRadioGate(), radio = D.createElement('div');
  radio.id = 'journey-radio';
  radio.setAttribute?.('role', 'status'); radio.setAttribute?.('aria-live', 'polite'); radio.setAttribute?.('aria-atomic', 'true');
  const rcss = D.createElement('style');
  rcss.textContent = '#journey-radio{position:fixed;left:16px;bottom:120px;z-index:39;max-width:min(360px,80vw);padding:8px 12px;border-radius:10px;background:rgba(20,24,32,.82);color:#fff;font-size:13px;line-height:1.45;pointer-events:none;opacity:0;transition:opacity .4s}#journey-radio.on{opacity:1}#journey-radio b{display:block;margin-bottom:2px;color:#fde68a}body.mb-touch #journey-radio{bottom:auto;top:70px}body.ui-z #journey-radio{scale:var(--uiz);transform-origin:0 100%}';
  D.head?.appendChild?.(rcss); D.body?.appendChild?.(radio);
  let radioT = 0, radioLast = null;
  const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  function radioState(city, x, z, now = Date.now()) {
    let cars = null;
    try {
      const ag = trafficNow()?.agents;
      if (Array.isArray(ag)) cars = ag.filter(a => a?.active && !a.parked && a.motion && Math.hypot(a.motion[4] - x, a.motion[6] - z) < RADIO_R).length;
    } catch {}
    const inCity = (px, pz) => core.cityAt(px, pz)?.id === city.id;
    const mk = market.markets.find(m => market.isDay(m, now) && inCity(m.x, m.z));
    const fs = festFor(city.id, now);
    const dow = new Date(now + 9 * 36e5).getUTCDay(), nm = night.markets.find(m => m.city === city.id && (!m.dows || m.dows.includes(dow)));
    let weather = null; try { weather = G?.weather?.mode ?? null; } catch {}
    return { city: city.name, cars, tod: G?.env?.tod, weather, month: kstMonth(now), market: mk?.name || null, fest: fs?.name || null, night: nm?.name || null };
  }
  function showRadio(r, ms = 8000) {
    if (toastLevel !== 'all') return;
    radioLast = r;
    radio.innerHTML = `<b>${esc(r.title)}</b>` + r.lines.map(l => `<div>${l.icon} <span>${esc(l.text)}</span></div>`).join('');
    radio.classList.add('on'); clearTimeout(radioT); radioT = setTimeout(() => radio.classList.remove('on'), ms);
  }
  // 오늘의 도시(today-core.js): 지금 있는 지방 도시, 서울이면 가장 가까운 도시. 날씨,장날,축제,야시장,맛은 다른 놀이의 데이터,계산 그대로
  function todayState(city, now = Date.now()) {
    const inCity = (px, pz) => core.cityAt(px, pz)?.id === city.id, K = kstYMD(now), day = 864e5;
    const mine = market.markets.filter(m => inCity(m.x, m.z)), today = mine.filter(m => market.isDay(m, now));
    let nextMarket = null;
    if (!today.length) for (let k = 1; k <= NEXT_MARKET_DAYS && !nextMarket; k++) { const t = now + k * day, m = mine.find(q => market.isDay(q, t)); if (m) { const D = kstYMD(t); nextMarket = { m: D.m, d: D.d, name: m.name }; } }
    const fs = festFor(city.id, now), ll = CITY_DATA.cities.find(c => c.id === city.id);
    let nearFest = null;
    if (!fs && ll) {
      const [cx, cz] = toXZ(ll.lat, ll.lon);
      for (const f of fest.activeList(now)) { if (festCity.get(f.id)) continue; const d = Math.hypot(f.x - cx, f.z - cz); if (d < F_NEAR_M && (!nearFest || d < nearFest.d)) nearFest = { name: f.name, km: Math.round(d / 1000), d, f }; }
    }
    let nextFest = null;
    if (!fs) for (let k = 1; k <= NEXT_FEST_DAYS && !nextFest; k++) { const t = now + k * day, f = festFor(city.id, t); if (f) { const D = kstYMD(t); nextFest = { m: D.m, d: D.d, name: f.name }; } }
    const hm = h => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
    const nm = night.markets.find(m => m.city === city.id && (!m.dows || m.dows.includes(K.dow)));
    let sun = null; try { const t = ll && sunTimes(ll.lat, ll.lon, K.y, K.m, K.d); if (t) sun = { rise: sunHHMM(t.rise), set: sunHHMM(t.set) }; } catch {}
    const fd = FOOD_DATA.cities.find(c => c.id === city.id), dish = fd?.dishes?.length ? fd.dishes[Math.floor((now + 9 * 36e5) / day) % fd.dishes.length][0] : null;
    let weather = null; try { weather = G?.weather?.mode ?? null; } catch {}
    return { m: K.m, d: K.d, dow: K.dow, weather, month: K.m, sun, markets: today.map(m => m.name), nextMarket, fest: fs?.name || null, nextFest, nearFest: nearFest && { name: nearFest.name, km: nearFest.km }, night: nm ? { name: nm.name, from: hm(nm.hours[0]), to: hm(nm.hours[1]) } : null, dish, go: today[0] || fs || nearFest?.f || null };
  }
  function todayCard(x, z, now = Date.now()) {
    const here = core.cityAt(x, z), city = here || CITY_DATA.cities.map(c => { const [cx, cz] = toXZ(c.lat, c.lon); return { c: core.cities.find(q => q.id === c.id), d: Math.hypot(cx - x, cz - z) }; }).sort((a, b) => a.d - b.d)[0]?.c;
    if (!city) return null;
    const st = todayState(city, now), go = st.go;
    return {
      got: false, title: here ? `📰 오늘의 ${city.name}` : `📰 오늘의 ${city.name} (가장 가까운 도시)`,
      desc: todayLines(st).map(l => `${l.icon} <span>${esc(l.text)}</span>`).join('<br>'), state: st,
      btns: go ? [[st.markets.length ? '🧺 오늘 장으로' : '🎉 지금 축제로', () => { teleport?.(go.x, go.z, go.name); }]] : [],
    };
  }
  function checkRadio(x, z, now = Date.now()) {
    const c = core.cityAt(x, z);
    if (!radioGate(c?.name || null, now)) return false;
    // 늦게: 배너와 계절 연출(2.6 s)이 날씨를 바꾼 뒤의 상태로. 그사이 도시를 떠났으면 안 함
    setTimeout(() => {
      const p = G?.st?.pos, px = p?.x ?? x, pz = p?.z ?? z;
      if (core.cityAt(px, pz)?.id !== c.id) return;
      showRadio(radioCompose(radioState(c, px, pz)));
    }, RADIO_DELAY);
    return true;
  }
  // 라디오 지역 상식(trivia-core.js): 폰 음악이 곡 사이에 보내는 koop:song-break 에, 광역시 안이면 그 도시 사실 한 가지와 출처(12 s).
  // 라디오와 같은 알림 설정(모두일 때만). 도시마다 차례로 돌며 저장(saved.trivia)
  const trivia = createTrivia(core.saved);
  function songBreak(x, z) {
    const c = core.cityAt(x, z);
    if (!c || !TRIVIA_CITIES.includes(c.id) || toastLevel !== 'all') return null;
    const f = trivia.next(c.id); if (!f) return null;
    save(); showRadio(triviaCard(c.name, f), TRIVIA_MS);
    return f;
  }
  globalThis.addEventListener?.('koop:song-break', () => { const p = G?.st?.pos; if (p) songBreak(p.x, p.z); });
  // 숨은 명소 핀(legend-core.js, 자리는 legend-data.js): 광역시마다 3~5곳(항만 크레인, 포구 어선, 강변길, 환승역,종점역, 시장 아케이드, 야시장).
  // 그 도시 안이면 미니맵에 핀: 번들 미니맵 캔버스(#minic)는 건드리지 않고 #mini 안에 겹친 내 캔버스(#legend-mini, 클릭 통과)에 그림.
  // map.drawMini 를 감싸 미니맵이 그려질 때마다 같은 투영으로 다시 그림(시티 투어 고리와 따로). 날지 않고 닿으면 발견 +XP. J 창 카드
  const legends = createLegends(core.saved);
  // 광역시 도장 목록(위치는 그대로라 한 번만): 도착, 숨은 명소, 맛 지도, 사진 명소, 정상 전망, 동네 이야기, 해돋이,해넘이, KTX,SRT 역. [저장 묶음, id]
  const shelfIdx = new Map();
  const shelfKeys = id => {
    if (shelfIdx.has(id)) return shelfIdx.get(id);
    const c = core.cities.find(q => q.id === id), at = p => !!c && core.cityAt(p.x, p.z) === c;
    const k = c ? [['cities', id], ...c.spots.map(s => ['spots', s.id]), ...c.food.map(s => ['food', s.id]), ...photo.spots.filter(at).map(s => ['photo', s.id]),
      ...view.views.filter(at).map(v => ['view', v.id]), ...legends.ofCity(id).map(p => ['legend', p.id]), ...sun.spots.filter(at).map(s => ['sun', s.id]), ...rail.stations.filter(at).map(s => ['rail', s.name])] : [];
    shelfIdx.set(id, k); return k;
  };
  shelf = createShelf(core.saved, id => shelfKeys(id).map(([g, k]) => !!core.saved[g]?.[k]));
  shelf.sync(true);
  // 동네 영웅(hero-core.js): 자리는 명소(spot), 동네 이야기(legend), 맛 지도 시장(food) 이름으로 찾음(새 좌표 없음)
  const heroPlace = (kind, name) => {
    if (kind === 'spot') { for (const c of core.cities) { const s = c.spots.find(q => q.name === name); if (s) return { x: s.x, z: s.z }; } return null; }
    if (kind === 'legend') { for (const c of core.cities) { const p = legends.ofCity(c.id).find(q => q.name === name); if (p) return { x: p.x, z: p.z }; } return null; }
    if (kind === 'food') { for (const c of FOOD_DATA.cities) { const s = c.spots.find(q => q[0] === name); if (s) { const [x, z] = toXZ(s[2], s[3]); return { x, z }; } } return null; }
    return null;
  };
  heroes = createHeroes(core.saved, resolveHeroes(heroPlace));
  // 5번째 도장을 모은 다음 확인(0.5 s 폴 맨 앞이라 그 도장 알림,보상 다음): 알림(+XP 라 '조용히'에도 보임)과 보상, 저장
  function checkShelf(now = Date.now()) {
    if (!shelf) return [];
    const nw = shelf.sync(false, now), R = SHELF_REWARD, name = new Map(core.cities.map(c => [c.id, c.name]));
    for (const it of nw) { toast?.(`🎁 ${name.get(it.id) || it.id} 기념품 선반: ${it.icon} ${it.name} +${R[0]} XP`); try { reward?.(R[0], R[1]); } catch {} }
    if (nw.length) save();
    return nw;
  }
  // J 창 '전국 도시' 탭: 선반 한 칸에 도시 하나(받으면 아이콘과 이름, 아직이면 🔒 와 도장 수)
  const shelfCss = D.createElement?.('style');
  if (shelfCss) { shelfCss.textContent = '.sh-row{display:flex;flex-wrap:wrap;gap:4px;padding:4px 4px 6px;border-bottom:5px solid #8a5a33;border-radius:2px;background:linear-gradient(#0000 70%,#8a5a3322)}.sh-slot{flex:1 1 30%;min-width:58px;text-align:center;font-size:11px;line-height:1.25;opacity:.55}.sh-slot.on{opacity:1}.sh-slot b{display:block;font-size:22px}'; D.head?.appendChild?.(shelfCss); }
  // 동네 영웅: 곁(HERO_R)을 걸을 때 알림 한 번(세션), Shift+R 로 말 걸기(키는 곁에서만 잡음, 평소 R 은 그대로).
  // 부탁 장소(STEP_R)에 닿으면(걷거나 운전, 나는 중 아님) 다음 부탁, 셋째를 끝내면 그 도시 동네 영웅 도장. 영웅 350 m 안이면 간단한 사람 모양(그리기 2번)
  const heroSeen = new Set(), FIG_R = 350, FIG_DROP = 500;
  let heroOn = false, heroFig = null;
  const heroAt = (x, z) => (heroes && G?.st?.mode !== 'fly' && G?.st?.mode !== 'drive' ? heroes.near(x, z) : null);
  const heroKd = e => {
    if (!keyIs(GUIDE_KEYS.hero, e)) return;
    if (G?.st?.mode === 'drive') return;
    const ae = D.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    e.preventDefault?.(); e.stopImmediatePropagation?.();
    if (!e.repeat) heroTalk();
  };
  function heroFigure(x, z) {
    if (heroFig && Math.hypot(heroFig.h.x - x, heroFig.h.z - z) > FIG_DROP) {
      G.scene?.remove?.(heroFig.g);
      for (const o of heroFig.g.children) { o.geometry?.dispose?.(); o.material?.dispose?.(); }
      heroFig = null;
    }
    if (heroFig || !G?.THREE || !G?.scene) return;
    const h = heroes.near(x, z, FIG_R); if (!h) return;
    const T = G.THREE, g = new T.Group(), y = G.heightAt?.(h.x, h.z) ?? 0;
    const body = new T.Mesh(new T.CylinderGeometry(0.26, 0.32, 1.15, 10), new T.MeshStandardMaterial({ color: h.color, roughness: 0.8 }));
    const head = new T.Mesh(new T.SphereGeometry(0.19, 12, 10), new T.MeshStandardMaterial({ color: 0xe0b89a, roughness: 0.7 }));
    body.position.set(0, 0.58, 0); head.position.set(0, 1.36, 0);
    g.add(body, head); g.position.set(h.x, y, h.z); g.name = 'journey-local-hero';
    G.scene.add(g); heroFig = { h, g };
  }
  function checkHero(x, z) {
    if (!heroes) return null;
    const h = heroAt(x, z);
    if (h && !heroSeen.has(h.city)) { heroSeen.add(h.city); toast?.(`🦸 ${h.who}: Shift+R 로 말 걸기`); }
    if (!!h !== heroOn) { heroOn = !!h; globalThis[heroOn ? 'addEventListener' : 'removeEventListener']?.('keydown', heroKd, true); }
    heroFigure(x, z);
    if (G?.st?.mode === 'fly') return h;
    const R = HERO_REWARD;
    for (const ev of heroes.tick(x, z)) {
      if (ev.done) {
        toast?.(`🦸 ${ev.h.city} 동네 영웅 도장: ${ev.h.who}의 부탁 모두 끝냄! +${R.done[0]} XP, ${R.done[1].toLocaleString()}원`);
        setTimeout(() => toast?.(`🗨️ ${ev.h.who}의 말: ${THANKS}`), 1500);
        try { reward?.(R.done[0], R.done[1]); } catch {}
      } else {
        toast?.(`✅ ${ev.h.who} 부탁 ${ev.k}/${STEPS} 끝: ${ev.did.task} +${R.step[0]} XP`);
        setTimeout(() => toast?.(`📝 ${ev.h.who} 부탁 (${ev.k + 1}/${STEPS}): ${ev.next.task}`), 1500);
        try { reward?.(R.step[0], R.step[1]); } catch {}
      }
      save();
    }
    return h;
  }
  function heroTalk(x = G?.st?.pos?.x, z = G?.st?.pos?.z) {
    const h = Number.isFinite(x) ? heroAt(x, z) : null;
    if (!h) { toast?.('🦸 동네 영웅은 광역시 시장과 포구와 역 앞에 있어요. 걸어서 곁에 가면 Shift+R'); return null; }
    const t = heroes.talk(h);
    if (t.start) { toast?.(`🗨️ ${h.who}의 말: ${h.hello}`); setTimeout(() => toast?.(`📝 ${h.who} 부탁 (1/${STEPS}): ${t.step.task}`), 1500); save(); }
    else if (t.remind) toast?.(`📝 ${h.who} 부탁 (${t.k + 1}/${STEPS}): ${t.step.task}`);
    else toast?.(`🗨️ ${h.who}의 말: ${THANKS}`);
    return t;
  }
  // J 창 '전국 도시' 탭: 영웅마다 한 줄(만남 전, 부탁 n/3, 도장), 아직 안 끝낸 가장 가까운 영웅(또는 지금 부탁 자리)으로 가기
  function heroCard(x = G?.st?.pos?.x ?? 0, z = G?.st?.pos?.z ?? 0) {
    const p = heroes.progress(), rows = heroes.heroes.map(h => {
      const k = heroes.state(h.city), st = k == null ? '아직 못 만남' : k >= STEPS ? '✅ 도장' : `부탁 ${k + 1}/${STEPS}`;
      return `<span>${h.icon} ${h.city}</span> <span>${h.who}</span> <span>${st}</span>`;
    });
    let nx = null, bd = Infinity;
    for (const h of heroes.heroes) { const k = heroes.state(h.city); if (k === STEPS) continue; const t = k == null ? h : h.steps[k], d = Math.hypot(t.x - x, t.z - z); if (d < bd) { bd = d; nx = { x: t.x, z: t.z, l: h.who }; } }
    const help = `<br><small><span>광역시 동네 영웅 곁에서 Shift+R 로 말을 걸면 명소를 도는 부탁 ${STEPS}가지</span> <span>(지어낸 인물)</span></small>`;
    return { got: p.got === p.n, title: `🦸 동네 영웅 (${p.got}/${p.n})`, desc: rows.join('<br>') + help, go: nx && (() => teleport?.(nx.x, nx.z, nx.l)) };
  }
  // 여행 돌아보기: 도장을 모두 합쳐 REVIEW_GOAL 개가 된 다음 폴에서 한 번 알림(🏅, '조용히'에도 보임), J 창 '전국 도시' 탭 맨 위 카드
  function checkReview(now = Date.now()) {
    if (core.saved.review || !reviewUnlock(core.saved, now)) return false;
    toast?.(`🏅 도장 ${stampTotal(core.saved)}개! J 창 전국 도시 탭에 여행 돌아보기 카드가 열렸어요`);
    save(); return true;
  }
  function journeyReview(now = Date.now()) {
    return buildReview(core.saved, {
      cityTotal: core.cities.length, tasteTotal: tasting.progress().n, photoTotal: photo.progress().n, fests: fest.fests,
      perCity: core.cities.map(c => ({ name: c.name, n: shelfKeys(c.id).filter(([g, k]) => !!core.saved[g]?.[k]).length })),
    }, now);
  }
  function reviewCard(now = Date.now()) {
    const r = journeyReview(now);
    if (!r.open) return { got: false, title: `📖 여행 돌아보기 (도장 ${r.stamps}/${r.goal})`, desc: `<span>도장을 모두 합쳐 ${r.goal}개 모으면 다녀온 길을 돌아보는 카드가 열려요</span>` };
    const rows = [
      `<span>🎫 다녀온 도시 ${r.cities.got}/${r.cities.n}</span>`,
      `<span>🚄 기차로 약 ${fmtKm(Math.round(r.rail.km))} km</span> <span>(${r.rail.n}번 탐)</span>`,
      `<span>😋 맛본 음식 ${r.taste.got}/${r.taste.n}</span>`,
      `<span>📸 사진 명소 ${r.photo.got}/${r.photo.n}</span>`,
      `<span>🎉 본 축제 ${r.fest.got}/${r.fest.n}</span>`,
    ];
    if (r.best) rows.push(`<span>⭐ 가장 많이 돈 도시</span> <span>${r.best.name}</span> <span>(도장 ${r.best.n})</span>`);
    const foot = `<br><small>${r.since ? `<span>첫 도장 ${r.since}</span> <span>/</span> ` : ''}<span>${r.year}년 도장 ${r.thisYear}</span> <span>/</span> <span>기차 거리는 역 사이 직선 추정</span></small>`;
    return { got: true, title: `📖 여행 돌아보기 (도장 ${r.stamps})`, desc: rows.join('<br>') + foot };
  }
  function shelfCard() {
    const l = shelf.items(), got = l.filter(i => i.on).length, name = new Map(core.cities.map(c => [c.id, c.name]));
    return {
      got: got === l.length, title: `🎁 광역시 기념품 선반 (${got}/${l.length})`,
      desc: `<div class="sh-row">${l.map(i => `<div class="sh-slot${i.on ? ' on' : ''}"><b>${i.on ? i.icon : '🔒'}</b><span>${name.get(i.id) || i.id}</span><br><small>${i.on ? `<span>${i.name}</span>` : `<span>도장 ${Math.min(i.got, SHELF_GOAL)}/${SHELF_GOAL}</span>`}</small></div>`).join('')}</div>`
        + `<small><span>광역시에서 그 도시 도장 ${SHELF_GOAL}개를 모으면 선반에 기념품 하나 (상표 없는 놀이용)</span><br><span>도장 종류: 도착/숨은 명소/맛 지도/사진 명소/전망/동네 이야기/해돋이 해넘이/기차역</span></small>`,
      items: l,
    };
  }
  let legendCity = null, legendCv = null, legendDrawn = false;
  const legendCanvas = () => {
    if (legendCv) return legendCv;
    const box = D.getElementById?.('mini'), base = D.getElementById?.('minic'); if (!box || !base || typeof box.appendChild !== 'function') return null;
    const c = D.createElement('canvas'); c.id = 'legend-mini'; c.width = base.width; c.height = base.height;
    c.setAttribute?.('aria-hidden', 'true');
    Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    box.appendChild(c);
    return (legendCv = c);
  };
  function drawLegendPins(st) {
    const cv = legendCanvas(), g = cv?.getContext?.('2d'); if (!g) return;
    const show = !!(legendCity && st?.pos && !D.body?.classList?.contains?.('photo-mode'));
    if (!show && !legendDrawn) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); legendDrawn = show;
    if (!show) return;
    const pts = miniPoints(legends.ofCity(legendCity), st, cv.width), hR = cv.width * 0.5, S = legends.saved;
    g.save();
    g.beginPath(); g.arc(hR, hR, hR - 2, 0, Math.PI * 2); g.clip();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const { pin, x, y, edge } of pts) {
      const got = !!S[pin.id];
      g.beginPath(); g.arc(x, y, edge ? 5 : 12, 0, Math.PI * 2);
      g.fillStyle = got ? 'rgba(107,114,128,.85)' : 'rgba(13,148,136,.92)'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke();
      if (!edge) { g.font = '13px sans-serif'; g.globalAlpha = got ? 0.55 : 1; g.fillText(pin.icon, x, y + 1); g.globalAlpha = 1; }
    }
    g.restore();
  }
  function hookLegendMini() {
    const m = map(); if (!m || m.__legendPins || typeof m.drawMini !== 'function') return;
    const orig = m.drawMini;
    m.__legendPins = true;
    m.drawMini = function (st, cam, force) { const r = orig.call(this, st, cam, force); try { drawLegendPins(st); } catch {} return r; };
  }
  function checkLegend(x, z, now = Date.now()) {
    const c = core.cityAt(x, z), city = c && legends.cities.includes(c.id) ? c.id : null;
    if (city !== legendCity) { legendCity = city; if (city) hookLegendMini(); }
    if (!city) return null;
    const ev = legends.step({ x, z, ok: G?.st?.mode !== 'fly' }, now), R = LEGEND_REWARD;
    if (!ev) return null;
    const f = ev.found;
    toast?.(`📍 숨은 명소 발견: ${f.name} (${ev.got}/${ev.n}) +${R.pin[0]} XP`);
    if (ev.cityDone) setTimeout(() => toast?.(`🏆 ${f.city} 숨은 명소 ${ev.n}곳 모두 찾음! +${R.city[0]} XP, ${R.city[1].toLocaleString()}원`), 2400);
    try { reward?.(R.pin[0] + (ev.cityDone ? R.city[0] : 0), R.pin[1] + (ev.cityDone ? R.city[1] : 0)); } catch {}
    save();
    return ev;
  }
  function legendCard(x, z) {
    const { got, n } = legends.progress(), here = core.cityAt(x, z)?.id, nx = legends.next(x, z, legends.cities.includes(here) ? here : null) || legends.next(x, z);
    const rows = legends.cities.map(c => { const p = legends.progress(c); return `${p.got === p.n ? '✅' : '⬜'} <span>${c}</span> ${p.got}/${p.n}: ` + legends.ofCity(c).map(q => (legends.saved[q.id] ? q.icon : '❔')).join(' '); });
    return {
      got: got === n, title: `${got === n ? '🏆' : '📍'} 숨은 명소 (${got}/${n})`,
      desc: rows.join(SEP) + '<br>광역시 안에서는 미니맵에 청록 핀으로 보여요. 가까이 가면 발견. 자리는 저장소 자료(추정)',
      btns: nx ? [['🧭 가까운 숨은 명소 지도에 표시', () => { const m = map(); if (m) m.dest = { x: nx.pin.x, z: nx.pin.z, label: nx.pin.name }; toast?.(`🧭 ${nx.pin.name} ${fmtD(nx.d)}: ${nx.pin.hint}`); }]] : [],
      next: nx,
    };
  }
  // 주간 지역 도전(challenge-core.js): ISO 주마다 과제 3개(주 이름으로 정해짐). 그 주에 새로 한 것만 셈: 기존 기능과 같은 판정을
  // 주마다 비우는 따로 둔 상태로 돌림(해돋이 도장, 역 수집, 교통 패스 칸은 원래 기록과 따로), 누적값(이동 거리, 퀴즈 정답, 엽서)은 그 주 처음 값과의 차이
  const weekly = createWeekly(core.saved), WEEK_NIGHT_R = 200;
  if (weekly.sync()) save();
  let wkInst = null, wkSig = '';
  const wkTools = () => {
    const W = weekly.state;
    if (wkInst?.key === W.key && wkInst.sub === W.sub) return wkInst;
    weekly.sub('bus');
    return (wkInst = {
      key: W.key, sub: W.sub,
      bus: createTransitPass(weekly.sub('bus'), [W.city]),
      sun: createSunSpots({ cities: CITY_DATA.cities, photo: PHOTO_DATA.cities, views: VIEW_DATA.views, tops: VIEW_TOP }, toXZ, weekly.sub('sun')),
      metro: createMetroCollector(METRO_DATA, weekly.sub('metro')),
    });
  };
  const weekText = t => ({
    bus: `🚌 ${weekly.state.city}에서 버스 300 m 넘게 타기`, market: '🧺 장날에 오일장 2곳 구경', sun: '🌅 바닷가에서 해돋이나 해넘이 보기', night: '🏮 열린 시간에 야시장 들르기',
    trips: '🧳 도시 사이 50 km 이동', post: '📮 엽서 2장 저장', tour: '🗺️ 시티 투어 한 바퀴', metro: '🚇 지하철역 5곳 출입구 지나기',
  })[t.id];
  function checkWeek(x, z, now = Date.now()) {
    if (weekly.sync(now)) save();
    const T = wkTools(), st = G?.st, on = id => weekly.active(id), out = [];
    let rd = null; try { rd = trafficNow()?.riding || null; } catch {}
    const cityId = core.cityAt(x, z)?.id || null, K = kstDay(now);
    if (on('bus')) { const e = T.bus.step(x, z, rd, cityId, now); if (e) out.push(weekly.mark('bus', e.city, now)); }
    if (on('market')) { const m = market.nearToday(x, z, now); if (m && market.open(now) && Math.hypot(m.x - x, m.z - z) < VISIT_M) out.push(weekly.mark('market', m.name, now)); }
    if (on('sun')) { const e = T.sun.step({ x, z, ok: !st || st.mode !== 'fly', camYaw: st?.camYaw, tod: G?.env?.tod }, now); if (e.stamped) out.push(weekly.mark('sun', e.stamped.id, now)); }
    if (on('night')) { const m = night.nearOpen(x, z, now, WEEK_NIGHT_R); if (m) out.push(weekly.mark('night', `${m.id}@${K.key}`, now)); }
    if (on('metro') && !(st && (st.mode !== 'walk' || rd))) { const e = T.metro.step(x, z, now); if (e) out.push(weekly.mark('metro', e.station.id, now)); }
    if (on('trips')) out.push(weekly.report('trips', core.saved.trips?.km ?? 0, now));
    if (on('post')) out.push(weekly.report('post', Object.values(core.saved.post || {}).reduce((a, b) => a + (Number(b) || 0), 0), now));
    if (on('tour')) { const wk = isoWeek(now); out.push(weekly.report('tour', Object.values(core.saved.tour?.done || {}).filter(t => t >= wk.start && t < wk.end).length, now)); }
    const fin = out.filter(Boolean), R = WEEK_REWARD;
    for (const f of fin) {
      // 버스 문장은 도시 이름이 든 틀이라 따로(겹친 틀은 영어 화면에서 로마자로 바뀜)
      toast?.(f.task.id === 'bus' ? `🏅 주간 도전 완료: ${weekly.state.city}에서 버스 300 m 넘게 탔어요 +${R.task[0]} XP` : `🏅 주간 도전 완료: ${weekText(f.task)} +${R.task[0]} XP`);
      if (f.all) setTimeout(() => toast?.(`🏆 이번 주 도전 3개 모두! +${R.all[0]} XP, ${R.all[1].toLocaleString()}원`), 2400);
      try { reward?.(R.task[0] + (f.all ? R.all[0] : 0), R.task[1] + (f.all ? R.all[1] : 0)); } catch {}
    }
    // 이번 주 진행이 바뀌었을 때만 저장
    const W = weekly.state, sig = JSON.stringify([W.keys, W.val, W.base]);
    if (fin.length || sig !== wkSig) { wkSig = sig; save(); }
    return fin;
  }
  function weekCard(now = Date.now()) {
    weekly.sync(now);
    const ts = weekly.tasks(), got = ts.filter(t => t.done).length, [, m, d] = isoWeek(now).endDate;
    const num = t => (t.id === 'trips' ? `${Math.floor(t.got)}/${t.goal} km` : `${t.got}/${t.goal}`);
    return {
      got: got === ts.length, title: `${got === ts.length ? '🏆' : '📅'} 이번 주 지역 도전 (${got}/${ts.length})`,
      desc: ts.map(t => `${t.done ? '✅' : '⬜'} <span>${weekText(t)}</span> ${num(t)}`).join('<br>') + `<br>🔄 새 과제: ${m}월 ${d}일 월요일 0시 (한국 시간)`,
      btns: [], tasks: ts,
    };
  }
  // 여정 저장 코드(save-code.js): 지금 도장 기록을 짧은 코드로 클립보드에 복사, 다른 브라우저에서 붙여 넣어 합치거나 덮어씀. 네트워크 없음.
  // 붙여 넣기 창(#journey-code)은 열 때만 만들고 닫으면 지움. 글 칸에 있는 동안 게임 키는 main.js 가 무시함(입력 칸 검사)
  const CODE_ERR = { format: '❌ 저장 코드 모양이 아니에요', version: '❌ 더 새 게임판에서 만든 코드예요. 게임을 새로 고친 뒤 다시', damaged: '❌ 코드가 잘렸거나 바뀌었어요 (검사값이 안 맞음)',
    json: '❌ 코드 안 기록이 올바르지 않아요', schema: '❌ 코드 안 기록이 올바르지 않아요', size: '❌ 코드가 너무 커요', nozip: '❌ 이 브라우저는 압축된 코드를 못 풀어요' };
  const codeErr = e => CODE_ERR[e?.code] || CODE_ERR.format;
  async function copyText(t) {
    let ok = false;
    try { await globalThis.navigator?.clipboard?.writeText(t); ok = !!globalThis.navigator?.clipboard; } catch {}
    if (!ok) try { const a = D.createElement('textarea'); a.value = t; D.body.appendChild(a); a.select?.(); ok = !!D.execCommand?.('copy'); a.remove?.(); } catch {}
    return ok;
  }
  async function exportCode() {
    const code = await saveEncode(core.saved), ok = await copyText(code);
    toast?.(ok ? `📤 여정 코드를 복사했어요 (${code.length}자). 다른 브라우저의 J 창에서 붙여 넣으세요` : '📤 복사하지 못했어요. 붙여 넣기 창에 코드를 띄웠어요');
    if (!ok) openImport(code, true);
    return code;
  }
  // mode: 'merge' 합치기(잃는 것 없음) | 'replace' 덮어쓰기. 돌려줌 { ok, msg, sum, dropped }
  async function importCode(code, mode = 'merge') {
    let d;
    try { d = await saveDecode(code); } catch (e) { return { ok: false, msg: codeErr(e) }; }
    const next = mode === 'replace' ? d.data : saveMerge(core.saved, d.data);
    for (const k of ['cities', 'spots', 'food']) if (!next[k]) next[k] = {};
    applyInPlace(core.saved, next);
    Object.keys(core.saved.cities).forEach(id => souv.grant(id));
    shelf?.sync(true);
    weekly.sync();
    save();
    const sum = saveSummary(core.saved);
    // 두 틀을 따로(겹친 틀은 영어 화면에서 로마자로 바뀜)
    const msg = mode === 'replace' ? `📥 여정을 덮어썼어요: 도시 ${sum.cities}곳, 발견 ${sum.spots}곳, 맛 지도 ${sum.food}곳, 철도 역 ${sum.rail}곳` : `📥 여정을 합쳤어요: 도시 ${sum.cities}곳, 발견 ${sum.spots}곳, 맛 지도 ${sum.food}곳, 철도 역 ${sum.rail}곳`;
    toast?.(msg);
    return { ok: true, msg, sum, dropped: d.dropped };
  }
  let codeBox = null;
  let codeReturn = null;
  function closeImport() { if (!codeBox) return; codeBox.remove?.(); codeBox = null; try { codeReturn?.focus?.(); } catch {} codeReturn = null; }
  function openImport(prefill = '', exported = false) {
    closeImport();
    const b = codeBox = D.createElement('div');
    b.id = 'journey-code';
    // 화면 읽기: 이름 있는 대화 상자(aria-modal), 알림 줄은 바로 읽음(role alert). 열면 글 칸에 초점, Tab 은 상자 안에서 돌고, 닫으면 앞 초점으로
    b.setAttribute?.('role', 'dialog'); b.setAttribute?.('aria-modal', 'true'); b.setAttribute?.('aria-labelledby', 'jc-title');
    codeReturn = D.activeElement || null;
    b.innerHTML = `<b id="jc-title">${exported ? '📤 여정 코드 (직접 골라 복사하세요)' : '📥 여정 코드 붙여 넣기'}</b><textarea rows="5" spellcheck="false" aria-label="여정 코드"></textarea>`
      + '<div class="jc-msg" role="alert"></div><div class="jc-btns"><button type="button" data-m="merge">합치기</button><button type="button" data-m="replace">덮어쓰기</button><button type="button" data-m="close">닫기</button></div>';
    if (!D.getElementById?.('journey-code-css')) { const cs = D.createElement('style'); cs.id = 'journey-code-css'; cs.textContent = '#journey-code button{font:inherit;margin:4px 6px 0 0;padding:5px 12px;border-radius:8px;border:1px solid #60a5fa66;background:#1d4ed8cc;color:#fff;cursor:pointer}#journey-code button:focus-visible,#journey-code textarea:focus-visible{outline:2px solid #ffd36b;outline-offset:2px}#journey-code .jc-msg{min-height:1.4em;color:#fde68a}body.ui-z #journey-code{scale:var(--uiz);transform-origin:50% 0}'; D.head?.appendChild?.(cs); }
    Object.assign(b.style, { position: 'fixed', left: '50%', top: '30%', transform: 'translateX(-50%)', zIndex: 60, width: 'min(440px,90vw)', padding: '12px', borderRadius: '12px', background: 'rgba(20,24,32,.95)', color: '#fff', font: '13px/1.45 sans-serif' });
    D.body.appendChild(b);
    const ta = b.querySelector?.('textarea'), msg = b.querySelector?.('.jc-msg');
    if (ta) { Object.assign(ta.style, { width: '100%', boxSizing: 'border-box', margin: '6px 0', font: '12px monospace', wordBreak: 'break-all' }); ta.value = prefill; }
    // 붙여 넣기 창이면 클립보드에서 읽어 보기(권한이 없으면 그냥 빈 칸)
    if (!exported && !prefill) globalThis.navigator?.clipboard?.readText?.().then(t => { if (ta && !ta.value && /^\s*SWJ\d/.test(t || '')) ta.value = t.trim(); }).catch(() => {});
    ta?.focus?.(); if (exported) ta?.select?.();
    let armed = false;
    b.addEventListener?.('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation?.(); closeImport(); return; }
      if (e.key !== 'Tab') return;
      const f = [...(b.querySelectorAll?.('textarea,button') || [])]; if (!f.length) return;
      const i = f.indexOf(D.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
      e.preventDefault?.(); f[n].focus?.();
    });
    b.addEventListener?.('click', async e => {
      const m = e.target?.dataset?.m; if (!m) return;
      if (m === 'close') return closeImport();
      // 덮어쓰기는 한 번 더 눌러야 함
      if (m === 'replace' && !armed) { armed = true; if (msg) msg.textContent = '⚠️ 덮어쓰면 이 브라우저의 여정이 코드 내용으로 바뀌어요. 한 번 더 누르면 덮어써요'; return; }
      const r = await importCode(ta?.value || '', m);
      if (!r.ok) { if (msg) msg.textContent = r.msg; return; }
      closeImport();
    });
    return b;
  }
  function saveCard() {
    const sum = saveSummary(core.saved);
    return {
      got: false, title: '💾 여정 저장 코드',
      desc: `<span>도시 ${sum.cities}곳, 발견 ${sum.spots}곳, 맛 지도 ${sum.food}곳, 철도 역 ${sum.rail}곳</span><br>다른 브라우저로 옮기기: 코드를 복사해 그쪽 J 창에서 붙여 넣으면 합치거나 덮어써요. 서버로 보내지 않아요`,
      btns: [['📤 코드 복사', () => { exportCode(); }], ['📥 코드 붙여 넣기', () => { openImport(); }]],
    };
  }
  // 여정 알림 설정 카드: 모두 / 조용히(도장만) / 끔. 누르면 바로 저장하고 알려 줌(누른 대답이라 늘 보임)
  const TOAST_NAME = { all: '🔔 모두', quiet: '🔕 조용히 (도장만)', off: '🚫 끔' };
  // 제목은 정도마다 따로 쓴 글(겹친 틀은 영어 화면에서 로마자로 바뀜)
  const TOAST_TITLE = { all: '🔔 여정 알림: 모두', quiet: '🔕 여정 알림: 조용히 (도장만)', off: '🚫 여정 알림: 끔' };
  function setToastLevel(v) {
    if (!writeToastLevel(v)) return false;
    toastLevel = v;
    if (v !== 'all') radio.classList.remove('on');
    toast(v === 'all' ? '🔔 여정 알림: 모두 보여요' : v === 'quiet' ? '🔕 여정 알림: 도장과 보상만 보여요 (라디오, 퀴즈, 안내 숨김)' : '🚫 여정 알림: 끔 (도장과 보상은 그대로 받아요)');
    return true;
  }
  function toastCard() {
    return {
      got: false, title: TOAST_TITLE[toastLevel],
      desc: '모두: 다 보여요<br>조용히: 도장과 보상 알림만 (지역 라디오, 도시 퀴즈, 장날,야시장,명소 안내 숨김)<br>끔: 저절로 뜨는 여정 알림과 도시 배너 숨김. 도장과 보상은 그대로 받아요',
      btns: TOAST_LEVELS.filter(v => v !== toastLevel).map(v => [TOAST_NAME[v], () => setToastLevel(v)]),
    };
  }
  // 여정 안내(guide-core.js): 숫자는 모두 지금 쓰는 데이터,상수에서. J 창 '📖 여정 안내' 탭이 카드로 보여 줌
  function guideFacts() {
    const sr = Object.values(SPOT_R);
    return {
      reward: REWARD, cities: core.cities.length, spots: core.cities.reduce((t, c) => t + c.spots.length, 0), spotR: [Math.min(...sr), Math.max(...sr)], souvenirs: SOUVENIRS.length,
      foodCities: core.cities.filter(c => c.food.length).length, food: core.cities.reduce((t, c) => t + c.food.length, 0),
      railLines: rail.lines.length, railStations: rail.stations.length, railR: RAIL_STAMP_R,
      markets: market.markets.length, marketHours: market.hours, night: NIGHT_MARKETS.length, fests: fest.fests.length, wx: WX_CITIES.length, wxNeed: WX_NEED_S, wxReward: WX_REWARD, bites: BITE_N, bitesReward: [BITES_REWARD.stall[0] + BITES_REWARD.done[0]], review: REVIEW_GOAL, heroes: HEROES.length, heroSteps: STEPS, heroReward: HERO_REWARD.done,
      radioCities: RADIO_METROS.length, radioDelay: RADIO_DELAY / 1000, radioCool: RADIO_COOL / 6e4, quizOpts: QUIZ_N,
      tours: tour.tours.length, tourStops: [TOUR_MIN, TOUR_MAX], tourR: TOUR_REACH_M, passCities: PASS_CITIES.length, passGoal: PASS_GOAL,
      metroLines: metro.lines.length, metroStations: metro.stations.length, metroR: METRO_R, photo: photo.spots.length, views: view.views.length,
      sun: sun.spots.length, sunHold: SUN_HOLD, legends: legends.pins.length, legendReward: LEGEND_REWARD,
      scenic: scenic.length, sceneR: SCENE_R, sceneReward: SCENE_REWARD, tasteR: TASTE_R, dishes: tasting.spots.length, tasteReward: TASTE_REWARD,
      weekPool: WEEK_POOL.length, weekPick: pickWeek(isoWeek().key).ids.length, weekReward: WEEK_REWARD,
    };
  }
  const guide = () => buildGuide(guideFacts()).map(g => ({ ...g, desc: sectionHtml(g) }));
  const api = { checkPuddle, puddleCard, get puddles() { return puddles; }, checkStone, stoneAct, stoneCard, get stones() { return stones; }, checkFire, fireCard, get fire() { return fire; }, checkSnow, snowAct, snowCard, get snow() { return snow; }, checkPicnic, picnicCard, get picnic() { return picnic; }, checkBusk, buskClap, buskCard, get busk() { return busk; }, checkFish, fishNow, fishReel, fishCard, get fishing() { return fishing; }, checkKite, kiteNow, kiteLand, kiteCard, get kite() { return kite; }, checkPigeons, pigeonCard, get pigeons() { return pigeons; }, checkJegi, jegiNow, jegiCard, get jegi() { return jegi; }, checkErrand, errandNow, errandCard, get errands() { return errands; }, checkCats, catsCard, get cats() { return cats; }, checkSkip, skipNow, skipCard, get skip() { return skip; }, checkFinds, findsCard, get finds() { return finds; }, checkBus, get busRide() { return busRide; }, songBreak, get trivia() { return trivia; }, get wx() { return wxm; }, checkWx, wxCard, get bites() { return bites; }, get bitesTrail() { return bTrail; }, checkBites, bitesCard, drawBitesTrail, journeyReview, reviewCard, checkReview, get railLog() { return railLog; }, get heroes() { return heroes; }, checkHero, heroTalk, heroCard, get haggle() { return haggle; }, haggleNow, checkHaggle, get shelf() { return shelf; }, shelfCard, checkShelf, hopper, hopperCard, hopTrip, get stargaze() { return stargaze; }, checkStars, get nightSky() { return nightSky; }, cine, cineArrive, mapView, todayCard, todayState, scenic, album, checkScene, frameScene, albumCard, tasting, checkTaste, tasteNow, tasteCard, guide, guideFacts, tick: amb(tick), get toastLevel() { return toastLevel; }, setToastLevel, toastCard, exportCode, importCode, openImport, closeImport, saveCard, weekly, checkWeek, weekCard, legends, checkLegend, legendCard, checkRadio, radioState, get radioLast() { return radioLast; }, sun, checkSun, sunCard, metro, checkMetro, metroCard, achieveCard, achieveCats, achieveCands, cards, foodCards, foodSummary, railCards, railSummary, checkRail, rail, photoCards, checkPhoto, photo, checkSeason, season, checkTrip, trips, checkMarket, marketCard, market, night, checkNight, checkPost, makePostcard, tour, tourCard, startTour, stopTour, checkTour, get nightStalls() { return nStalls; }, dropNight, souv, souvenirCard, fest, checkFest, festCard, checkFestStalls, checkFestPins, get festStalls() { return fStalls; }, get festPins() { return festPins; }, dropFestStalls, pass, checkPass, passCard, qz, qlog, view, checkView, viewCard, openQuiz, answer, closeQuiz, queueQuiz, quizCard, get quiz() { return quiz; }, festFor, get deco() { return deco; }, dropDeco, get stalls() { return stalls; }, dropStalls, journeySummary, summaryCard, shareText, copyShare, mark, unmark, core, hint: () => hintV, get current() { return core.current; }, summary: () => ({ cities: core.stampCount(), complete: core.completeCount(), total: core.cities.length }) };
  // 친구 엽서(friend-mail.js): 게임 주마다 한 번, 게임을 90초 한 뒤 다른 광역시의 지어낸 친구가 명소 하나를 권하는 짧은 알림.
  // 0.5 s 폴에서 확인(저절로 뜨는 알림이라 알림 설정을 따름: '조용히','끔'이면 숨고 J 카드에만). 명소로 가기는 J 카드 버튼(순간이동)
  function checkMail(x, z, now = Date.now()) {
    const here = core.cityAt(x, z)?.id || null;
    const p = mail.due(isoWeek(now), (now - mailT0) / 1e3, here, core.cities, id => !!core.saved.spots?.[id], now);
    if (!p) return null;
    toast?.(`💌 ${p.city} 친구의 엽서: ${p.msg} ➡️ ${p.name} (J 창에서 바로 가기)`);
    save();
    return p;
  }
  function mailCard(now = Date.now()) {
    const m = mail.last, s = m && core.cities.find(c => c.id === m.city)?.spots.find(q => q.id === m.spot);
    if (!m || !s) return { got: false, title: '💌 친구 엽서', desc: '<span>게임 한 주에 한 번 다른 광역시 친구가 엽서로 명소 하나를 알려 줘요</span>' };
    const seen = !!core.saved.spots?.[m.spot], icon = MAIL_FRIENDS[m.city]?.[0] || '💌';
    return {
      got: seen, title: m.week === isoWeek(now).key ? `💌 ${m.city} 친구의 엽서` : `💌 ${m.city} 친구의 지난 엽서`,
      desc: `${icon} <span>${m.msg}</span><br>➡️ <span>${s.name}</span>${seen ? ' ✅' : ''}`,
      go: () => teleport?.(s.x, s.z, s.name),
    };
  }
  Object.assign(api, { mail, checkMail, mailCard });
  if (G) G.cities = api;
  return api;
}
