import { CanvasTexture, LinearFilter } from '../three-ns.js';

// One strip per moving city bus. The original slot travels in aSig through both LODs.
// A route change only redraws its strip. No extra mesh, material or per-frame text layout.
export function busDisplay(count, canvas = globalThis.document?.createElement('canvas')) {
  const tex = new CanvasTexture(canvas || { width: 1, height: 1 });
  tex.generateMipmaps = false;
  tex.minFilter = LinearFilter;
  const ctx = canvas?.getContext('2d');
  if (ctx) {
    canvas.width = 192;
    canvas.height = 28 * Math.max(1, count);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
  }
  const numbers = [], names = [];
  function update(i, no, name) {
    if (!ctx || (numbers[i] === no && names[i] === name)) return;
    numbers[i] = no;
    names[i] = name;
    const y = i * 28;
    ctx.clearRect(0, y, 192, 28);
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(no, 36, y + 15, 68);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(name, 132, y + 15, 114);
    tex.needsUpdate = true;
  }
  return { tex, update };
}
