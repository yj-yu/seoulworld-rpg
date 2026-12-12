// public/data/landmarks-meta.json: "fitProps":1 on the regional street-prop heroes (jeonju-hanok-street, dongseongno-street, seomyeon-street)
//   so public/props/landmark-ground.js prepareProps sets each prop on the runtime terrain (gpu-a shots-1213-z 1, a planter 10 m in the air in Jeonju).
//   scripts/gwanghwamun/apply_streets_meta.py writes the same key when it regenerates the file.
// Use: node scripts/patches/street-props-fit.mjs
// String replace in the one-line file: each id must occur once as '{"id":"<id>","r":<n>,"far"'. Fails without writing if any is missing or already flagged.
import { readFileSync, writeFileSync } from 'node:fs';
const P = new URL('../../public/data/landmarks-meta.json', import.meta.url);
let s = readFileSync(P, 'utf8');
for (const id of ['jeonju-hanok-street', 'dongseongno-street', 'seomyeon-street']) {
  const re = new RegExp(`\\{"id":"${id}","r":(\\d+),"far"`, 'g'), m = s.match(re);
  if (!m || m.length !== 1) { console.error(`street-props-fit: ${id} not found once (already flagged?)`); process.exit(1); }
  s = s.replace(re, `{"id":"${id}","r":$1,"fitProps":1,"far"`);
}
JSON.parse(s);
writeFileSync(P, s);
console.log('street-props-fit: landmarks-meta.json fitProps on 3 street heroes');
