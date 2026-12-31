// Clean-up for real-light photos: remove single-pixel 'fireflies' and soften grain while keeping edges sharp.
// Pure pixel maths on RGBA bytes, plus one small helper that reads and writes a canvas.

/**
 * Fireflies are single bright speckles a young path-traced image has around small bright lights. Any pixel much
 * brighter than all of its neighbours is replaced by their average (two passes). Real highlights are bigger than one
 * pixel, so they stay. Returns a PNG data URL.
 */
export function cleanFireflies(src, passes = 2, smooth = 0) {
  const w = src.width, h = src.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, w, h);
  despeckle(img.data, w, h, passes);
  if (smooth > 0) soften(img.data, w, h, smooth);
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}
/**
 * Edge-keeping smoothing for a photo stopped early: each pixel blends with neighbours that look alike (similar
 * colour), so grain fades but the edges of cabinets, handles and tiles stay sharp. strength 0..1.
 */
export function soften(d, w, h, strength = .5) {
  if (!okSize(d, w, h) || !(strength > 0)) return d;
  const src = new Uint8ClampedArray(d), R = 2, tol = 10 + 22 * Math.min(1, Math.max(0, strength));
  for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
    const i = (y * w + x) * 4;
    let r = 0, g = 0, b = 0, wsum = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const j = ((y + dy) * w + x + dx) * 4;
      const diff = Math.abs(src[j] - src[i]) + Math.abs(src[j + 1] - src[i + 1]) + Math.abs(src[j + 2] - src[i + 2]);
      if (diff > tol * 3) continue;
      const wt = 1 - diff / (tol * 3) * .8;
      r += src[j] * wt; g += src[j + 1] * wt; b += src[j + 2] * wt; wsum += wt;
    }
    if (wsum > 0) { d[i] = r / wsum; d[i + 1] = g / wsum; d[i + 2] = b / wsum; }
  }
  return d;
}
/** The pixel maths behind cleanFireflies, on raw RGBA bytes (kept separate so it can be tested without a browser). */
export function despeckle(d, w, h, passes = 2) {
  if (!okSize(d, w, h)) return d;
  passes = Math.min(4, Math.max(0, Math.floor(Number(passes) || 0)));
  for (let pass = 0; pass < passes; pass++) {
    const src = new Uint8ClampedArray(d);
    const L = i => src[i] * .2126 + src[i + 1] * .7152 + src[i + 2] * .0722;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      let r = 0, gg = 0, b = 0, max = 0;
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
        const j = ((y + dy) * w + x + dx) * 4;
        r += src[j]; gg += src[j + 1]; b += src[j + 2];
        max = Math.max(max, L(j));
      }
      const avg = (r * .2126 + gg * .7152 + b * .0722) / 8;
      if (L(i) > avg * 1.4 + 16 && L(i) > max * 1.04) { d[i] = r / 8; d[i + 1] = gg / 8; d[i + 2] = b / 8; }
    }
  }
  return d;
}


/** Only real images: whole-number sizes that match the pixel data, and not absurdly big. */
function okSize(d, w, h) {
  return (d instanceof Uint8ClampedArray || d instanceof Uint8Array) && Number.isInteger(w) && Number.isInteger(h) && w > 2 && h > 2 && w * h <= 16_000_000 && d.length === w * h * 4;
}

/**
 * Edge-aware denoising guided by what the 3D view already knows: each pixel's surface colour (albedo) and which
 * way the surface faces (normal). Light is smoothed only between pixels on the same kind of surface, so wood
 * grain, tile lines and the edges of cabinets stay sharp while the grain in the light melts away.
 * Method: divide out the surface colour, run an "à-trous" wavelet filter (3×3 taps at growing steps) on the light,
 * then multiply the surface colour back in. color/albedo/normal are RGBA byte arrays of the same size.
 */
export function guidedDenoise(color, albedo, normal, w, h, { iterations = 5, sigmaN = .18, sigmaA = .12 } = {}) {
  if (!okSize(color, w, h) || !okSize(albedo, w, h) || !okSize(normal, w, h)) return color;
  iterations = Math.min(6, Math.max(1, Math.floor(Number(iterations) || 5)));
  const n = w * h, irr = new Float32Array(n * 3), alb = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    for (let c = 0; c < 3; c++) {
      const a = Math.max(.04, albedo[j + c] / 255);
      alb[i * 3 + c] = a;
      irr[i * 3 + c] = (color[j + c] / 255) / a;
      nrm[i * 3 + c] = normal[j + c] / 127.5 - 1;
    }
  }
  const k = [1 / 16, 1 / 8, 1 / 16, 1 / 8, 1 / 4, 1 / 8, 1 / 16, 1 / 8, 1 / 16];
  let src = irr, dst = new Float32Array(n * 3);
  for (let it = 0; it < iterations; it++) {
    const step = 1 << it;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, p3 = p * 3;
      let r = 0, g = 0, b = 0, ws = 0;
      for (let dy = -1, t = 0; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++, t++) {
        const xx = x + dx * step, yy = y + dy * step;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q3 = (yy * w + xx) * 3;
        const dn = (nrm[p3] - nrm[q3]) ** 2 + (nrm[p3 + 1] - nrm[q3 + 1]) ** 2 + (nrm[p3 + 2] - nrm[q3 + 2]) ** 2;
        const da = (alb[p3] - alb[q3]) ** 2 + (alb[p3 + 1] - alb[q3 + 1]) ** 2 + (alb[p3 + 2] - alb[q3 + 2]) ** 2;
        const wt = k[t] * Math.exp(-dn / sigmaN - da / sigmaA);
        r += src[q3] * wt; g += src[q3 + 1] * wt; b += src[q3 + 2] * wt; ws += wt;
      }
      dst[p3] = r / ws; dst[p3 + 1] = g / ws; dst[p3 + 2] = b / ws;
    }
    [src, dst] = [dst, src];
  }
  const out = new Uint8ClampedArray(color.length);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    for (let c = 0; c < 3; c++) out[j + c] = Math.round(src[i * 3 + c] * alb[i * 3 + c] * 255);
    out[j + 3] = 255;
  }
  return out;
}
