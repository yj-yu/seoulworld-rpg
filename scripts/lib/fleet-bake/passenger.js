// Passenger shells only. Use the original moving panels and the existing vertex palette.
const alloy = 0xa8b7bd, gasket = 0x151c25, satin = 0x566572, sunGlass = 0x2d4756;

export function passenger(id, { quad, tri, s, W, L, col, back, front, cap, top, boxy }) {
  const mini = id === 'kcar_box', touring = id === 'sedan_l', taxi = id === 'sedan_mid';
  const trim = mini ? satin : alloy;
  // Glass roof set into the existing roof triangles. Keep a painted frame on both sides.
  const roof = (k, a, b) => !mini && !taxi && a >= back && b <= front && k > 0 && k < 5;
  function window(panel, side, a, b, edge) {
    const at = (z, f, out) => {
      const p = edge(z, f);
      p[0] += side * out;
      return p;
    };
    const strip = (color, f, g, out) =>
      quad(panel, color, at(a, f, out), at(a, g, out), at(b, g, out), at(b, f, out));
    strip(gasket, .893, 1, .008);
    strip(trim, .954, .994, .012);
    strip(trim, 0, .054, .009);
    // A dark sail at the base of each quarter window.
    if (a === back && !mini) {
      tri(panel, gasket, at(a, .06, .013), at(a, .95, .013), at(b, .06, .013));
    }
  }
  function deck() {
    // A swept antenna and a pressed boot lip. Roof tip is behind any taxi lamp.
    const z = back + .075, y = cap(z)[0];
    const tip = [0, y + .081, z * L - .04];
    const foot = [[-.036, y - .014, z * L - .072], [.036, y - .014, z * L - .072], [0, y - .014, z * L + .114]];
    foot.forEach((v, i) => tri(s, gasket, v, foot[(i + 1) % 3], tip));
    if (boxy) return;
    const lip = (x, t) => [x * W, top(-.943) + .066 - .059 * x * x - .043 * t, -L + .04 + .14 * x * x + .17 * t];
    for (let i = -3; i < 3; i++) {
      const a = i * .253, b = a + .253;
      const lower = x => { const p = lip(x, 0); p[1] -= .056; return p; };
      quad(s, touring ? alloy : col, lip(a, 0), lip(b, 0), lip(b, 1), lip(a, 1));
      quad(s, gasket, lower(a), lower(b), lip(b, 0), lip(a, 0));
    }
  }
  return { roof, window, deck, sunGlass };
}

// Each intake vane catches light at its leading edge and has a darker turned face.
export function intake(id, { flank, trace, lamps }) {
  const square = id.startsWith('suv'), compact = id === 'sedan_c';
  for (const k of [-1, 1]) {
    if (compact || id === 'sedan_mid') {
      for (let j = 0; j < 7; j++) {
        const x = .06 + .078 * j, lo = .335 + .026 * (j % 2), hi = .723 - .075 * x;
        const lean = .061 + x * .083;
        flank(k, satin, [[x, hi], [x + .049, hi], [x + lean + .034, lo], [x + lean, lo]], .031);
        flank(k, alloy, [[x, hi], [x + .012, hi], [x + lean + .009, lo], [x + lean, lo]], .035);
      }
      trace(alloy, [[k * .06, .744], [k * .555, .744], [k * .693, .47]], .016, .044);
    }
    if (square || compact) {
      const y = square ? .405 : .306;
      trace(alloy, [[0, y], [k * .48, y], [k * .782, y + .043]], .025, .06);
    }
    if (compact) {
      lamps(k, [[.796, .9], [.805, .775], [.77, .663]], .023);
      for (const x of [.63, .685, .74])
        flank(k, 0xd5efff, [[x, .648], [x + .034, .652], [x + .039, .608], [x + .004, .603]], .071);
    }
  }
}

export function valance(id, { trace, flank }) {
  for (const k of [-1, 1]) {
    if (id === 'sedan_c' || id === 'suv_c') {
      trace(gasket, [[0, .845], [k * .476, .845], [k * .648, .91]], .059, .026);
      trace(0xdf2535, [[0, .845], [k * .476, .845], [k * .648, .91]], .021, .045);
    }
    flank(k, gasket, [[0, .31], [.57, .31], [.83, .396], [.797, .26], [0, .25]], .021);
    trace(satin, [[0, .286], [k * .568, .286], [k * .787, .335]], .025, .033);
  }
}
