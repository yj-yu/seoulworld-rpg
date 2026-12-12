#!/usr/bin/env node
// 고가 램프와 난간 회귀: 램프 끝 높이 상한 자료가 최신인지, 가양동 일대 상판 경사(10% 넘는 9 m 구간 km당)와
// 반포대교 남단의 낮은 상판 난간이 지상 차로를 막는 곳 수를 본다 (2026-12-12 제보 자리)
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (s, ...a) => execFileSync(process.execPath, [path.join(ROOT, 'scripts', s), ...a], { stdio: 'inherit', cwd: ROOT });
run('build-deck-ends.mjs', '--check');
run('fix-tunnel-cover.mjs', '--check');
run('fix-deck-joints.mjs', '--check');
run('audit-expressways.mjs', '--near=37.5530,126.8780,700', '--top=3', '--check=99,99,99,1');
run('join-seoul-edge-roads.mjs', '--check');
run('audit-ramp-grades.mjs', '--near=37.5640,126.8560,1500', '--top=3', '--check=25');
run('audit-road-barriers.mjs', '--near=37.5085,126.9960,500', '--top=3', '--check=3');
console.log('[PASS] road-ramps: deck end caps current, deck joints level (Yeomchang), Gayang ramp grades and Banpo parapets within limits');
