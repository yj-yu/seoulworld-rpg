// OSM via Overture (ODbL), public/rail and public/korea. Coordinates in game
// metres [x,z,base]. Measured route geometry, estimated heights. The outer
// renderer keeps whole spans visible even when only one bank tile is loaded.
// Hangang C, D, A, B ways 299211069/315423454, 37928390/311747058,
// 311747034 and 298992058. Magok ways 484898237/484898240.
export const crossings = {
  1: [
    [[-12538.5,-1065.3,10.6],[-12453,-1243.6,17],[-12352,-1408.2,17.6],[-12286.9,-1497.9,17.6],[-11442,-2652.9,17.6],[-11337.9,-2785.3,16.48]],
    [[-12533.7,-1063.5,10.6],[-12448.6,-1241.3,17],[-12347.7,-1405.5,17.6],[-12284.1,-1494.4,17.6],[-11436.5,-2653.1,17.6],[-11331,-2786.6,16.88]],
  ],
  6: [
    [[-6553.8,3363,29.4],[-6438.8,3199.7,25],[-5988.3,2547.4,19.8],[-5882.2,2380.6,20.4]],
    [[-6536,3345.8,29.5],[-6422.2,3182.3,25],[-5972.4,2530.8,19.8],[-5866.6,2363.7,19.7]],
  ],
  10: [
    [[-2659.4,5555.1,24.6],[-1919.5,4738.4,26.1]],
    [[-2655.8,5558.6,24.6],[-1917,4741.4,26.1]],
    [[-2634.8,5577.2,24.6],[-1906.4,4748.9,26.1]],
    [[-2631.1,5579.6,24.6],[-1903.1,4751.8,26.1]],
    [[-2614.5,5603,24.6],[-1895.5,4758.6,26.1]],
    [[-2585.3,5614.3,24.6],[-2356.5,5348.7,25.08],[-2184.7,5139.4,25.45],[-2105.3,5033.6,25.63],[-1989,4874.1,25.9],[-1892.2,4761.8,26.1]],
  ],
  20: [
    [[10934.1,4729.4,26.3],[10362.5,3607.9,36.9]],
    [[10938.1,4729.9,26],[10369.6,3613.2,36.9]],
  ],
};

// Unclassified tile lines on the submerged alignment east of the six
// active tracks. Their projected axis is x + 1.045*z = 3200 (estimated).
function submerged(x,z) {
  return z > 4800 && z < 5580 && Math.abs(x + 1.045*z - 3200) < 30;
}
export function keepMast(m) {
  return !submerged(m[0],m[1]) && tileApproach(0,[m]).length && tileApproach(1,[m]).length;
}

// The regional train renderer needs the full airport railway profile even
// though the river renderer owns the geometry south of the tile boundary.
export function airportRun(points) {
  for (const end of [0,points.length-1]) {
    const p = points[end];
    if (Math.abs(p[0]+11335)>5) continue;
    for (const line of crossings[1]) {
      const q = line.at(-1);
      if (Math.hypot(p[0]-q[0],p[1]-q[1]) > .01) continue;
      p[2] = q[2];
      const deck = line.slice(0,-1);
      return end ? points.concat(deck.reverse()) : deck.concat(points);
    }
  }
  return points;
}

// Estimated approach minimum on the common bridge axis. The north ramp
// returns to grade before the elevated road crossing at station 1288.
// Use a single grade across all junctions, independent of tile load order.
const station = (x,z) => (x+2638.2)*.66036 - (z-5584.4)*.75095;
export function approachY(x,z) {
  if (x < -2950 || x > -1690 || z < 4520 || z > 5850) return -Infinity;
  const s = station(x,z), l = (x+2638.2)*.75095 + (z-5584.4)*.66036;
  if (s >= -189 && s <= 14 && Math.abs(l) < 90) return 24.6 + Math.min(s,0)*(l > 54 ? .034 : .035);
  if (s >= 1107 && s <= 1280 && Math.abs(l) < 50) return 26.1 - Math.max(0,s-1111)*(l < -8 ? .063 : .0618);
  return -Infinity;
}
export const approachPier = (x,z) => station(x,z) > 1135 || station(x,z) < 0;

// Trim only the original continuous run between its surveyed tile anchors.
// Leave unrelated station tracks, platforms and roads intact.
export function tileApproach(cls, p) {
  const [x,z] = p[0];
  let i;
  if (x < -10900 && x > -12700 && z < -750 && z > -3200 && cls === 0) i = 1;
  else if (x > -6800 && x < -5700 && z > 2000 && z < 3550 && cls === 1) i = 6;
  else if (x > -3100 && x < -1500 && z > 4300 && z < 6050) {
    // Two unclassified centre lines continue below water. No exposed tracks.
    if (cls === 3) return p.filter(([x,z]) => !submerged(x,z));
    if (cls === 0) i = 10;
  }
  if (!i) return p;
  const lines = crossings[i];
  // End planes perpendicular to the tracks, separated by lateral midpoints.
  const kept = p.filter(([x,z]) => {
    let d = Infinity, keep = true;
    for (const l of lines) for (let k = 1; k < l.length; k++) {
      const [ax,az] = l[k-1], dx = l[k][0]-ax, dz = l[k][1]-az;
      const t = ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz);
      const u = Math.min(1,Math.max(0,t)), r = (x-ax-u*dx)**2+(z-az-u*dz)**2;
      if (r < d) {
        d = r;
        keep = k === 1 && t <= 1e-8 || k === l.length-1 && t >= 1 - 1e-8;
      }
    }
    return keep || d > 100;
  });
  // keepMast passes one mast record, whose fourth field is the yaw.
  if (i === 10 && p.length > 1) {
    for (const q of kept) {
      const y = approachY(q[0],q[1]);
      if (y > q[2]) { q[2] = y; q[3] = 1; kept.approach = true; }
    }
  }
  return kept;
}

// Road and rail share a structure. Keep the running rails parallel between
// the abutments, then fan out to the actual elevated approach endpoints.
// Cheongdam dives into a tunnel to the south. Its portal is estimated.
export function spans(packed, bends, offsetAt) {
  const lines = { ...crossings };
  for (const [id, south, north, lift] of [
    [12, [[203.1,6807.4,24],[208.6,6806.1,23.7]], [[453.4,5647.2,23.1],[458.4,5644.5,23.4]], .85],
    [15, [[4093.3,3886.6,27.1],[4097,3884.7,27.1]], [[3518.7,2847.5,26.1],[3521.9,2844.6,26.1]], .45],
    [18, null, [[7793.6,3974.6,20.5],[7797.4,3975.9,20.3]], 0],
  ]) {
    const [, , x,z,u,v] = packed[id];
    const [y, start, ground, a,b] = packed[id].slice(id===18 ? 15 : 8);
    lines[id] = north.map((end,i) => {
      const pt = (s,h) => {
        const l = offsetAt(bends[id],s)+(i?2:-2);
        return [x+s*u-v*l, z+s*v+u*l, h-.3];
      };
      const mid = (bends[id]||[]).filter(([s])=>s>a && s<b).map(([s])=>pt(s,y+lift));
      return [south?.[i] || pt(start,ground), pt(a,y+lift), ...mid, pt(b,y+lift), end];
    });
  }
  return lines;
}
