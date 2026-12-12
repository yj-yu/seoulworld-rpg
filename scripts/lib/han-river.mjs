// Node(스크립트,테스트)용 동기 주입: 브라우저는 부팅 시 fetch로 받는 public/data/han-river.json을
// 디스크에서 바로 읽어 src/han-geo.js의 교량 프로파일 live binding(HAN_BRIDGE_PACKED/PROFILES)을 채운다.
// 사용: han-geo(트래픽 도로 그래프 등)를 쓰는 스크립트/테스트에서 `import './lib/han-river.mjs'`(경로는 위치에 맞게).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setHanBridgePacked, HAN_RIVER_URL } from '../../src/han-geo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const HAN_RIVER = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', HAN_RIVER_URL), 'utf8'));
setHanBridgePacked(HAN_RIVER.packed, HAN_RIVER.rail);
