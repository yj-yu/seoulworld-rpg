// 자동 생활 의지(public/npc/will.js) 시험: 돈(월급날까지 하루 몫), 하루 다양성, 다음 의무까지 남은 시간
import assert from 'node:assert/strict';
const { createWill } = await import('../public/npc/will.js');
const ci = { re: [['food', /식당/, '🍚'], ['cafe', /카페/, '☕'], ['conv', /편의점/, '🏪']], menu: { cafe: [['커피', 4500, 'boost']], conv: [['삼각김밥', 1500, 'eat']] }, meal: { food: ['백반', 9000] }, open: {} };
const signs = [[100, 0, 0, '먼 식당', 1], [20, 0, 0, '가까운 식당', 1], [30, 0, 0, '편의점', 1], [25, 5, 0, '카페', 1], [60, 10, 0, '다른 식당', 1]];
const g = { streamer: { root: { children: [{ children: [{ userData: { signInfo: signs } }] }] } }, heightAt: () => 0 };
const n = { plan: [[12, 13, 'lunch_local', 'home'], [13, 18, 'work_focus', 'work']] };
const ctx = h => ({ b: [12, 13, 'lunch_local', 'home'], h, n, tx: 0, tz: 0, done: false });
const st = won => ({ need: { hun: 30, ene: 80, fun: 70, soc: 80, hyg: 80 }, won, home: null, p: { x: 0, z: 0, y: 0 } });
async function day(won) {
  let conv = 0, varied = 0;
  for (let i = 0; i < 200; i++) {
    const W = await createWill({ g, n: { uuid: 'p' + i }, ci, b5: [0, 0, 0, 0, 0] }), pk = [];
    for (const h of [12.1, 12.2, 12.3]) { const sh = W.choose(ctx(h), st(won))?.do?.shop; pk.push(sh?.name); if (sh) W.seen((sh.x | 0) + ',' + (sh.z | 0), h, sh.k); }
    if (pk[0] === '편의점') conv++; if (new Set(pk).size === 3) varied++;
  }
  return { conv: conv / 200, varied: varied / 200 };
}
const poor = await day(40000), rich = await day(400000);
assert.ok(poor.conv > .7, `thin wallet eats at the convenience store (${poor.conv})`);
assert.ok(rich.conv < .3, `with money, lunch is at a restaurant (${rich.conv})`);
assert.ok(rich.varied > .8, `three picks in a row differ (${rich.varied})`);
const W = await createWill({ g, n: { uuid: 'x' }, ci });
assert.equal(W.choose(ctx(12.97), st(400000))?.do?.shop, undefined, 'no shop trip 2 minutes before work');
console.log('will ok', JSON.stringify({ poor, rich }));
