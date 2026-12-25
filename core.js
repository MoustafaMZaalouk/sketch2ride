// sketch2ride core: pure pixel math, no DOM, no libraries.
// In:  {data: Uint8ClampedArray RGBA, width, height}
// Out: {ok, data, width, height, info}

export const PALETTE = {
  yellow: [250, 196, 40],
  red: [222, 60, 54],
  blue: [50, 118, 210],
  green: [56, 166, 104],
  orange: [238, 130, 38],
  white: [230, 232, 236],
  purple: [136, 88, 198],
  black: [56, 58, 64],
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function grayOf(img) {
  const { data, width: w, height: h } = img;
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    g[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return g;
}

// adaptive threshold -> 1 where a drawn line is
export function inkMask(gray, w, h) {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const win = Math.max(9, Math.round(Math.min(w, h) / 12) | 1);
  const r = win >> 1;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const area = (y1 - y0 + 1) * (x1 - x0 + 1);
      const s = integral[(y1 + 1) * (w + 1) + x1 + 1] - integral[y0 * (w + 1) + x1 + 1]
        - integral[(y1 + 1) * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = s / area;
      const v = gray[y * w + x];
      if (v < mean - Math.max(13, mean * 0.10) && v < 216) ink[y * w + x] = 1;
    }
  }
  return ink;
}

function dilate(src, w, h, iters = 1) {
  let a = src;
  for (let it = 0; it < iters; it++) {
    const b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (a[i]) { b[i] = 1; continue; }
      if ((x > 0 && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y > 0 && a[i - w]) || (y < h - 1 && a[i + w])) b[i] = 1;
    }
    a = b;
  }
  return a;
}

// wheels: coarse circular-Hough vote, then verify each candidate by how much
// of its circumference actually lies on drawn ink
export function findWheels(gray, ink, w, h) {
  const s = Math.min(1, 620 / Math.max(w, h));
  const sw = Math.max(32, Math.round(w * s)), sh = Math.max(32, Math.round(h * s));
  const si = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(h - 1, Math.round(y / s));
    for (let x = 0; x < sw; x++) si[y * sw + x] = ink[sy * w + Math.min(w - 1, Math.round(x / s))];
  }
  const rMin = Math.max(6, Math.round(0.05 * sh)), rMax = Math.max(rMin + 4, Math.round(0.19 * sh));
  const radii = [];
  const nR = 10;
  for (let i = 0; i < nR; i++) radii.push(Math.round(rMin + (rMax - rMin) * i / (nR - 1)));

  const ANGLES = 48;
  const ca = new Float32Array(ANGLES), sa = new Float32Array(ANGLES);
  for (let i = 0; i < ANGLES; i++) { const a = (2 * Math.PI * i) / ANGLES; ca[i] = Math.cos(a); sa[i] = Math.sin(a); }
  const votes = [];
  for (const rad of radii) {
    const acc = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      if (!si[y * sw + x]) continue;
      for (let k = 0; k < ANGLES; k++) {
        const cx = Math.round(x + rad * ca[k]), cy = Math.round(y + rad * sa[k]);
        if (cx >= 0 && cx < sw && cy >= 0 && cy < sh) acc[cy * sw + cx] += 1;
      }
    }
    for (let y = 1; y < sh - 1; y++) for (let x = 1; x < sw - 1; x++) {
      const v = acc[y * sw + x];
      if (v < 3) continue;
      votes.push({ x, y, r: rad, v });
    }
  }
  votes.sort((p, q) => q.v - p.v);
  const cands = [];
  for (const p of votes) {
    if (cands.some((c) => Math.abs(c.x - p.x) < 5 && Math.abs(c.y - p.y) < 5)) continue;
    cands.push(p);
    if (cands.length >= 140) break;
  }

  const inkAt = (x, y) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 2 || yi < 2 || xi >= w - 2 || yi >= h - 2) return 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (ink[(yi + dy) * w + xi + dx]) return 1;
    }
    return 0;
  };
  const support = (cx, cy, rad) => {
    let hit = 0;
    const total = 72;
    for (let i = 0; i < total; i++) {
      const a = (2 * Math.PI * i) / total;
      if (inkAt(cx + rad * Math.cos(a), cy + rad * Math.sin(a))) hit++;
    }
    return hit / total;
  };
  const scored = [];
  for (const c of cands) {
    const cx = c.x / s, cy = c.y / s;
    for (let ri = -1; ri <= 1; ri++) {
      const rad = (c.r + ri * Math.max(2, Math.round(0.035 * sh))) / s;
      if (rad < 6) continue;
      if (scored.some((k) => Math.abs(k.x - cx) < rad * 0.5 && Math.abs(k.y - cy) < rad * 0.5 && Math.abs(k.r - rad) < rad * 0.22)) continue;
      const sup = support(cx, cy, rad);
      if (sup < 0.45) continue;
      scored.push({ x: cx, y: cy, r: rad, sup, v: c.v });
    }
  }
  scored.sort((p, q) => (q.sup * 3 + Math.min(1, q.v / 40)) - (p.sup * 3 + Math.min(1, p.v / 40)));

  let pair = null, bestScore = -1;
  for (let i = 0; i < scored.length; i++) for (let j = i + 1; j < scored.length; j++) {
    const a = scored[i], b = scored[j];
    const rr = Math.min(a.r, b.r) / Math.max(a.r, b.r);
    if (rr < 0.7) continue;
    const rAvg = (a.r + b.r) / 2;
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    if (dx < rAvg * 1.3 || dx > rAvg * 8) continue;
    if (dy > rAvg * 0.6) continue;
    const sc = (a.sup + b.sup) * 2 + rr + Math.min(1, dx / (rAvg * 4));
    if (sc > bestScore) { bestScore = sc; pair = [a, b]; }
  }
  if (pair) {
    pair.sort((p, q) => p.x - q.x);
    return { wheels: pair.map((p) => ({ x: p.x, y: p.y, r: p.r })), found: true, candidates: scored.slice(0, 10) };
  }
  return { wheels: null, found: false, candidates: scored.slice(0, 10) };
}

// ---------- region work ----------
function flood(blocked, w, h, seeds, limit) {
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (const s of seeds) {
    const i = s[1] * w + s[0];
    if (i >= 0 && i < seen.length && !blocked[i]) { seen[i] = 1; stack.push(i); }
  }
  let area = 0;
  while (stack.length) {
    const i = stack.pop();
    area++;
    if (limit && area > limit) return { mask: seen, area, overflow: true };
    const x = i % w, y = (i / w) | 0;
    if (x > 0 && !blocked[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
    if (x < w - 1 && !blocked[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
    if (y > 0 && !blocked[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
    if (y < h - 1 && !blocked[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
  }
  return { mask: seen, area, overflow: false };
}

// chamfer distance from the region border, inside the region
function innerDistance(mask, w, h) {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a);
    if (y > 0) v = Math.min(v, d[i - w] + a);
    if (x > 0 && y > 0) v = Math.min(v, d[i - w - 1] + b);
    if (x < w - 1 && y > 0) v = Math.min(v, d[i - w + 1] + b);
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!mask[i]) continue;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + a);
    if (y < h - 1) v = Math.min(v, d[i + w] + a);
    if (x < w - 1 && y < h - 1) v = Math.min(v, d[i + w + 1] + b);
    if (x > 0 && y < h - 1) v = Math.min(v, d[i + w - 1] + b);
    d[i] = v;
  }
  return d;
}

function bboxOf(mask, w, h) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    area++;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!area) return null;
  return { x0, y0, x1, y1, area };
}

// ---------- painting ----------
function blendPx(o, i, r, g, b, a) {
  if (a <= 0) return;
  if (a > 1) a = 1;
  const oa = o[i + 3] / 255;
  const na = a + oa * (1 - a);
  if (na <= 0) { o[i + 3] = 0; return; }
  o[i] = (r * a + o[i] * oa * (1 - a)) / na;
  o[i + 1] = (g * a + o[i + 1] * oa * (1 - a)) / na;
  o[i + 2] = (b * a + o[i + 2] * oa * (1 - a)) / na;
  o[i + 3] = na * 255;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function strokePoly(o, w, h, pts, width, color, alpha = 1) {
  const hw = width / 2;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - hw - 1));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + hw + 1));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - hw - 1));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + hw + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = segDist(x + 0.5, y + 0.5, a[0], a[1], b[0], b[1]);
      const a2 = clamp(hw + 0.5 - d, 0, 1);
      if (a2 > 0) blendPx(o, (y * w + x) * 4, color[0], color[1], color[2], a2 * alpha);
    }
  }
}

function fillCircle(o, w, h, cx, cy, R, colorFn) {
  const x0 = Math.max(0, Math.floor(cx - R - 2)), x1 = Math.min(w - 1, Math.ceil(cx + R + 2));
  const y0 = Math.max(0, Math.floor(cy - R - 2)), y1 = Math.min(h - 1, Math.ceil(cy + R + 2));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    const a = clamp(R - d + 0.5, 0, 1);
    if (a <= 0) continue;
    const c = colorFn(x, y, d / R);
    if (c) blendPx(o, (y * w + x) * 4, c[0], c[1], c[2], a * (c[3] === undefined ? 1 : c[3]));
  }
}

function softEllipse(o, w, h, cx, cy, rx, ry, color, maxAlpha) {
  const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(w - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(h - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
    const d = Math.hypot(dx, dy);
    if (d >= 1) continue;
    blendPx(o, (y * w + x) * 4, color[0], color[1], color[2], maxAlpha * Math.pow(1 - d, 1.8));
  }
}

const OUTLINE = [24, 24, 28];

function paintWheels(o, w, h, wheels, lw) {
  for (const wheel of wheels) {
    const R = wheel.r * 1.02;
    fillCircle(o, w, h, wheel.x, wheel.y, R, (x, y, t) => {
      const ang = Math.atan2(y - wheel.y, x - wheel.x);
      const tread = 0.84 + 0.16 * Math.sin(ang * 22);
      const v = (26 + 20 * (1 - t)) * tread;
      return [v, v, v + 5, 1];
    });
    fillCircle(o, w, h, wheel.x, wheel.y, R * 0.60, (x, y, t) => {
      const v = lerp(216, 116, t);
      return [v, v, v * 1.02, 1];
    });
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6 + 0.3;
      strokePoly(o, w, h, [
        [wheel.x + Math.cos(a) * R * 0.10, wheel.y + Math.sin(a) * R * 0.10],
        [wheel.x + Math.cos(a) * R * 0.54, wheel.y + Math.sin(a) * R * 0.54],
      ], Math.max(1.5, R * 0.10), [74, 74, 80]);
    }
    fillCircle(o, w, h, wheel.x, wheel.y, R * 0.13, () => [192, 192, 198, 1]);
    const ring = [];
    for (let i = 0; i <= 72; i++) {
      const a = (Math.PI * 2 * i) / 72;
      ring.push([wheel.x + Math.cos(a) * R, wheel.y + Math.sin(a) * R]);
    }
    strokePoly(o, w, h, ring, lw * 1.3, OUTLINE);
  }
}

// fill mode: colour the shape the person actually drew
function paintFill(o, w, h, ctx, opts) {
  const { bodyMask, dist, bodyBox, holes, wheels } = ctx;
  const cy = (wheels[0].y + wheels[1].y) / 2;
  const r = (wheels[0].r + wheels[1].r) / 2;
  const col = opts.color;
  const lw = Math.max(2, (bodyBox.y1 - bodyBox.y0) * 0.014);
  const H = Math.max(1, bodyBox.y1 - bodyBox.y0);
  const W = Math.max(1, bodyBox.x1 - bodyBox.x0);
  const midY = (bodyBox.y0 + bodyBox.y1) / 2;

  // contact shadow
  const cx = (wheels[0].x + wheels[1].x) / 2;
  softEllipse(o, w, h, cx, Math.max(wheels[0].y, wheels[1].y) + wheels[0].r * 0.55,
    (wheels[1].x - wheels[0].x) / 2 + wheels[0].r * 1.5, wheels[0].r * 0.42, [18, 16, 14], 0.40);

  // per-row spans of the drawn shape, used to place windows and details inside it
  const spans = new Map();
  for (let y = bodyBox.y0; y <= bodyBox.y1; y++) {
    let mn = 1e9, mx = -1e9;
    for (let x = bodyBox.x0; x <= bodyBox.x1; x++) if (bodyMask[y * w + x]) { if (x < mn) mn = x; if (x > mx) mx = x; }
    if (mn <= mx) spans.set(y, { mn, mx });
  }
  const rowAt = (y) => spans.get(clamp(y, bodyBox.y0, bodyBox.y1));

  for (let y = bodyBox.y0; y <= bodyBox.y1; y++) {
    for (let x = bodyBox.x0; x <= bodyBox.x1; x++) {
      const i = y * w + x;
      if (!bodyMask[i]) continue;
      const d = dist[i];
      const t = clamp((y - bodyBox.y0) / H, 0, 1);
      // base vertical shade
      let shade = 1.06 - 0.32 * Math.pow(t, 1.25);
      // a soft band of light across the upper body, like a painted highlight
      const rim = clamp(d / (lw * 5), 0, 1);
      if (y < midY) shade *= 0.90 + 0.14 * rim;
      else shade *= 1.0 - 0.10 * (1 - rim);
      // specular streak
      const sx = (x - bodyBox.x0) / W;
      const band = Math.exp(-Math.pow((t - 0.26 - 0.06 * Math.sin(sx * 3)) / 0.10, 2)) * Math.exp(-Math.pow((sx - 0.50) / 0.38, 2));
      let r = col[0] * shade + 46 * band;
      let g = col[1] * shade + 46 * band;
      let b = col[2] * shade + 46 * band;
      // outline
      if (d < lw) {
        const a = clamp(lw - d, 0, 1);
        r = lerp(r, OUTLINE[0], a);
        g = lerp(g, OUTLINE[1], a);
        b = lerp(b, OUTLINE[2], a);
      }
      const p = i * 4;
      o[p] = r; o[p + 1] = g; o[p + 2] = b; o[p + 3] = 255;
    }
  }

  // generated cab windows: follow the roof silhouette of the drawing
  const yA = Math.round(bodyBox.y0 + H * 0.11);
  const yB = Math.round(Math.min(bodyBox.y0 + H * 0.45, cy - r * 0.55));
  if (yB > yA + lw) {
    const winPolys = [];
    const sA = rowAt(yA), sB = rowAt(yB);
    if (sA && sB) {
      const insA = lw * 1.6, insB = lw * 2.2;
      for (const [u0, u1] of [[0.06, 0.46], [0.54, 0.94]]) {
        const wA = sA.mx - sA.mn, wB = sB.mx - sB.mn;
        winPolys.push([
          [sA.mn + wA * u0 + insA, yA],
          [sA.mn + wA * u1 - insA, yA],
          [sB.mn + wB * u1 - insB, yB],
          [sB.mn + wB * u0 + insB, yB],
        ]);
      }
    }
    const wMask = new Uint8Array(w * h);
    for (const poly of winPolys) fillPolyMask(wMask, w, h, poly);
    const wDist = innerDistance(wMask, w, h);
    for (let i = 0; i < wMask.length; i++) {
      if (!wMask[i] || !bodyMask[i] || dist[i] < lw * 1.4) continue;
      const y = (i / w) | 0, x = i % w;
      const t = clamp((y - yA) / Math.max(1, yB - yA), 0, 1);
      let r = lerp(172, 78, t), g = lerp(206, 120, t), b = lerp(228, 160, t);
      const s = ((x - bodyBox.x0) / W);
      const streak = Math.exp(-Math.pow((s - 0.26 - 0.3 * t) / 0.05, 2));
      r += 80 * streak; g += 80 * streak; b += 80 * streak;
      if (wDist[i] < lw) {
        const a = clamp(lw - wDist[i], 0, 1);
        r = lerp(r, OUTLINE[0], a); g = lerp(g, OUTLINE[1], a); b = lerp(b, OUTLINE[2], a);
      }
      const p = i * 4;
      blendPx(o, p, r, g, b, 1);
    }
  }

  // door line
  {
    const doorX = bodyBox.x0 + W * 0.66;
    const y0 = Math.round(bodyBox.y0 + H * 0.50), y1 = Math.round(bodyBox.y1 - lw * 2.2);
    for (let y = y0; y <= y1; y++) {
      const xi = Math.round(doorX);
      const i = y * w + xi;
      if (i < 0 || i >= bodyMask.length || !bodyMask[i] || dist[i] < lw * 1.2) continue;
      blendPx(o, i * 4, OUTLINE[0], OUTLINE[1], OUTLINE[2], 0.75);
    }
  }

  // headlight on the front (right) edge
  {
    const y = Math.round(bodyBox.y0 + H * 0.56);
    const s = rowAt(y);
    if (s) {
      const R = Math.max(3, lw * 2.4);
      const cxh = s.mx - R * 1.8;
      for (let yy = Math.round(y - R); yy <= Math.round(y + R); yy++) {
        for (let xx = Math.round(cxh - R); xx <= Math.round(cxh + R); xx++) {
          if (xx < 0 || xx >= w || yy < 0 || yy >= h) continue;
          const i = yy * w + xx;
          if (!bodyMask[i] || dist[i] < lw * 1.2) continue;
          const dd = Math.hypot(xx - cxh, yy - y) / R;
          if (dd > 1) continue;
          blendPx(o, i * 4, 255, 248, 214, clamp(1 - dd * dd, 0, 1));
        }
      }
    }
  }

  // enclosed shapes inside the drawing (windows, lights) get glass + outline
  for (const hole of holes) {
    for (let y = hole.box.y0; y <= hole.box.y1; y++) {
      for (let x = hole.box.x0; x <= hole.box.x1; x++) {
        const i = y * w + x;
        if (!hole.mask[i]) continue;
        const d = hole.dist[i];
        const t = clamp((y - hole.box.y0) / Math.max(1, hole.box.y1 - hole.box.y0), 0, 1);
        let r = lerp(168, 74, t), g = lerp(202, 116, t), b = lerp(224, 156, t);
        // glass streak
        const s = (x - hole.box.x0) / Math.max(1, hole.box.x1 - hole.box.x0);
        const band = Math.exp(-Math.pow((s - 0.30 - 0.25 * t) / 0.10, 2));
        r += 90 * band; g += 90 * band; b += 90 * band;
        if (d < lw * 0.9) {
          const a = clamp(lw * 0.9 - d, 0, 1);
          r = lerp(r, OUTLINE[0], a); g = lerp(g, OUTLINE[1], a); b = lerp(b, OUTLINE[2], a);
        }
        const p = i * 4;
        o[p] = r; o[p + 1] = g; o[p + 2] = b; o[p + 3] = 255;
      }
    }
  }
  paintWheels(o, w, h, wheels, lw);
}

export function renderSketch(img, options = {}) {
  const { width: w, height: h } = img;
  const gray = grayOf(img);
  const rawInk = inkMask(gray, w, h);
  // stroke-closing strength scales with the canvas: a phone-sized drawing has
  // thinner strokes, so hairline gaps between them need a wider wall
  const baseIters = Math.max(1, Math.min(3, Math.round(Math.min(w, h) / 400)));
  const ink = dilate(rawInk, w, h, baseIters);
  const found = findWheels(gray, rawInk, w, h);
  let wheels = found.wheels;
  const bboxInk = bboxOf(ink, w, h);
  if (!wheels) {
    if (!bboxInk || bboxInk.area < 40) {
      return { ok: false, reason: 'no-ink', data: img.data, width: w, height: h, info: {} };
    }
    const r = Math.max(8, Math.min((bboxInk.y1 - bboxInk.y0) * 0.28, (bboxInk.x1 - bboxInk.x0) * 0.15));
    wheels = [
      { x: bboxInk.x0 + r * 1.25, y: bboxInk.y1 - r * 0.9, r },
      { x: bboxInk.x1 - r * 1.25, y: bboxInk.y1 - r * 0.9, r },
    ];
  }
  if (Array.isArray(options.wheels) && options.wheels.length === 2) wheels = options.wheels;
  const r = (wheels[0].r + wheels[1].r) / 2;
  const cy = (wheels[0].y + wheels[1].y) / 2;

  // exterior of the drawing, and the interior of the shape, trying a wider
  // stroke wall each time: if the outline still leaks, fall back to the
  // redrawn body rather than filling the whole picture
  const border = [];
  for (let x = 0; x < w; x++) { border.push([x, 0], [x, h - 1]); }
  for (let y = 0; y < h; y++) { border.push([0, y], [w - 1, y]); }
  const seeds = [];
  const midX = (wheels[0].x + wheels[1].x) / 2;
  for (let k = 1; k <= 14; k++) {
    for (const fy of [0.55, 0.75, 0.35, 0.9, 0.15]) {
      seeds.push([Math.round(lerp(wheels[0].x, wheels[1].x, k / 15)), Math.round(cy - r * (1.35 - fy * 1.2))]);
      seeds.push([Math.round(midX + (k % 2 ? 1 : -1) * r * 0.2 * k), Math.round(cy - r * 0.4 - r * 0.15 * k)]);
    }
  }
  let bodyMask = null, outside = null, bestArea = 0, inkUsed = ink;
  for (const iters of [baseIters, baseIters + 1, baseIters + 2]) {
    const inkTry = iters === baseIters ? ink : dilate(rawInk, w, h, iters);
    const outsideTry = flood(inkTry, w, h, border).mask;
    let areaTry = 0, maskTry = null;
    for (const s of seeds) {
      if (s[0] < 0 || s[0] >= w || s[1] < 0 || s[1] >= h) continue;
      if (inkTry[s[1] * w + s[0]] || outsideTry[s[1] * w + s[0]]) continue;
      const res = flood(inkTry, w, h, [s], Math.round(w * h * 0.55));
      if (res.overflow) continue;
      if (res.area <= areaTry) continue;
      const bb = bboxOf(res.mask, w, h);
      if (!bb) continue;
      if (bb.y0 > cy - r * 0.55) continue;
      if (bb.x1 - bb.x0 < r * 1.6) continue;
      if (bb.y1 - bb.y0 < r * 0.7) continue;
      const bcx = (bb.x0 + bb.x1) / 2, bcy = (bb.y0 + bb.y1) / 2;
      if (wheels.some((wh) => Math.hypot(wh.x - bcx, wh.y - bcy) < wh.r * 0.75)) continue;
      areaTry = res.area;
      maskTry = res.mask;
    }
    if (!outside) outside = outsideTry;
    if (maskTry && areaTry > w * h * 0.004) {
      bodyMask = maskTry; bestArea = areaTry; outside = outsideTry; inkUsed = inkTry;
      break;
    }
  }
  if (!outside) outside = flood(ink, w, h, border).mask;

  const useFill = options.forceMode === 'template' ? false
    : (!!bodyMask && bestArea > w * h * 0.004);

  const overlay = new Uint8ClampedArray(w * h * 4);
  let mode = 'fill';
  if (useFill) {
    const bodyBox = bboxOf(bodyMask, w, h);
    const dist = innerDistance(bodyMask, w, h);
    // enclosed shapes inside the drawing
    const holes = [];
    const visited = new Uint8Array(w * h);
    for (let y = bodyBox.y0; y <= bodyBox.y1; y++) {
      for (let x = bodyBox.x0; x <= bodyBox.x1; x++) {
        const i = y * w + x;
        if (visited[i] || inkUsed[i] || outside[i] || bodyMask[i]) continue;
        const res = flood(inkUsed, w, h, [[x, y]], Math.round(bestArea * 0.4));
        for (let j = 0; j < res.mask.length; j++) if (res.mask[j]) visited[j] = 1;
        if (res.overflow) continue;
        const box = bboxOf(res.mask, w, h);
        if (!box) continue;
        const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
        const inUpper = (box.y0 + box.y1) / 2 < bodyBox.y0 + (bodyBox.y1 - bodyBox.y0) * 0.72;
        const inside = box.x0 > bodyBox.x0 - 2 && box.x1 < bodyBox.x1 + 2;
        if (res.area > bestArea * 0.006 && inUpper && inside && bw < (bodyBox.x1 - bodyBox.x0) * 0.75) {
          holes.push({ mask: res.mask, box, dist: innerDistance(res.mask, w, h), area: res.area });
        }
      }
    }
    paintFill(overlay, w, h, { bodyMask, dist, bodyBox, holes, wheels }, { color: PALETTE[options.color] || PALETTE.yellow });
  } else {
    mode = 'template';
    const bbox = bboxInk;
    const left = Math.min(bbox.x0, wheels[0].x - r * 1.15);
    const right = Math.max(bbox.x1, wheels[1].x + r * 1.15);
    const roofY = clamp(bbox.y0, cy - r * 3.2, cy - r * 0.8);
    const bottomY = cy + r * 0.1;
    const geom = { left, right, roofY, bottomY, r, cxL: wheels[0].x, cxR: wheels[1].x, cy };
    paintTemplate(overlay, w, h, geom, { color: PALETTE[options.color] || PALETTE.yellow });
  }

  // composite the paint over the photo, keeping the photo's own light
  const out = new Uint8ClampedArray(img.data);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const a = overlay[p + 3] / 255;
    if (a <= 0.004) continue;
    const lum = (0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2]) / 170;
    const tex = clamp(0.88 + 0.26 * lum, 0.66, 1.2);
    out[p] = lerp(img.data[p], overlay[p] * tex, a);
    out[p + 1] = lerp(img.data[p + 1], overlay[p + 1] * tex, a);
    out[p + 2] = lerp(img.data[p + 2], overlay[p + 2] * tex, a);
    out[p + 3] = 255;
  }

  return {
    ok: true,
    data: out,
    width: w,
    height: h,
    info: {
      mode,
      wheels: wheels.map((x) => ({ x: Math.round(x.x), y: Math.round(x.y), r: Math.round(x.r) })),
      wheelsDetected: found.found,
      color: options.color || 'yellow',
    },
  };
}

// fallback: redraw a cartoon vehicle fitted to the detected wheels
function paintTemplate(o, w, h, g, opts) {
  const col = opts.color;
  const r = g.r;
  const lw = Math.max(2, r * 0.085);
  const top = g.roofY, bot = g.bottomY;
  const W = g.right - g.left, H = bot - top;
  const P = (u, v) => [g.left + u * W, top + v * H];
  const body = [P(0, 0.66), P(0.03, 0.55), P(0.17, 0.52), P(0.27, 0.07), P(0.35, 0.02),
    P(0.56, 0.02), P(0.63, 0.11), P(0.72, 0.51), P(0.87, 0.53), P(0.96, 0.59), P(1, 0.70), P(1, 0.95), P(0, 0.95)];
  const wins = [
    [P(0.30, 0.42), P(0.36, 0.10), P(0.47, 0.09), P(0.48, 0.42)],
    [P(0.52, 0.42), P(0.51, 0.10), P(0.61, 0.11), P(0.62, 0.42)],
  ];
  softEllipse(o, w, h, (g.cxL + g.cxR) / 2, bot + r * 0.26, (g.cxR - g.cxL) / 2 + r * 1.2, r * 0.4, [20, 18, 16], 0.42);
  // body via scanline fill
  const mask = new Uint8Array(w * h);
  const tmp = new Uint8ClampedArray(w * h * 4);
  fillPolyMask(mask, w, h, body);
  const dist = innerDistance(mask, w, h);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const y = (i / w) | 0, x = i % w;
    const t = clamp((y - top) / Math.max(1, H), 0, 1);
    let shade = 1.08 - 0.44 * Math.pow(t, 1.15);
    if (y < (top + bot) / 2) shade *= 0.86 + 0.2 * clamp(dist[i] / (lw * 4), 0, 1);
    let cr = col[0] * shade, cg = col[1] * shade, cb = col[2] * shade;
    if (dist[i] < lw) {
      const a = clamp(lw - dist[i], 0, 1);
      cr = lerp(cr, OUTLINE[0], a); cg = lerp(cg, OUTLINE[1], a); cb = lerp(cb, OUTLINE[2], a);
    }
    const p = i * 4;
    tmp[p] = cr; tmp[p + 1] = cg; tmp[p + 2] = cb; tmp[p + 3] = 255;
  }
  for (let i = 0; i < tmp.length; i += 4) {
    if (tmp[i + 3]) blendPx(o, i, tmp[i], tmp[i + 1], tmp[i + 2], 1);
  }
  for (const win of wins) {
    const wm = new Uint8Array(w * h);
    fillPolyMask(wm, w, h, win);
    const wd = innerDistance(wm, w, h);
    for (let i = 0; i < wm.length; i++) {
      if (!wm[i]) continue;
      const y = (i / w) | 0;
      const t = clamp((y - top) / Math.max(1, H), 0, 1);
      let cr = lerp(160, 76, t), cg = lerp(198, 118, t), cb = lerp(222, 158, t);
      if (wd[i] < lw) {
        const a = clamp(lw - wd[i], 0, 1);
        cr = lerp(cr, OUTLINE[0], a); cg = lerp(cg, OUTLINE[1], a); cb = lerp(cb, OUTLINE[2], a);
      }
      const p = i * 4;
      blendPx(o, p, cr, cg, cb, 1);
    }
  }
  paintWheels(o, w, h, [{ x: g.cxL, y: g.cy, r }, { x: g.cxR, y: g.cy, r }], lw);
}

function fillPolyMask(mask, w, h, pts) {
  let minY = 1e9, maxY = -1e9;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  minY = Math.max(0, Math.floor(minY)); maxY = Math.min(h - 1, Math.ceil(maxY));
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k])), xb = Math.min(w - 1, Math.floor(xs[k + 1]));
      for (let x = xa; x <= xb; x++) mask[y * w + x] = 1;
    }
  }
}
