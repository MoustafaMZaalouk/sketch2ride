import { renderSketch, PALETTE } from './core.js';

const el = (id) => document.getElementById(id);
const view = el('view');
const vctx = view.getContext('2d');
const stage = el('stage');
const splitEl = el('split');
const handlesEl = el('handles');
const busy = el('busy');
const statusEl = el('status');
const modeBadge = el('modeBadge');

const MAX_W = 1100;
const raw = document.createElement('canvas');   // the drawing, exactly as drawn
const rawCtx = raw.getContext('2d', { willReadFrequently: true });

let strokes = [];        // [[{x,y}, ...], ...] in canvas pixels
let current = null;
let result = null;       // {data,width,height,info}
let color = 'yellow';
let compare = 0;
let manualWheels = null;
let autoWheels = null;
let editing = false;
let renderTimer = 0;

// ---------- canvas size ----------
function resize() {
  const cssW = stage.clientWidth || 320;
  const cssH = Math.round(cssW * 0.75);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.min(MAX_W, Math.round(cssW * dpr));
  const h = Math.round(w * 0.75);
  const oldW = view.width || 0, oldH = view.height || 0;
  // keep the drawing in the same place when the canvas changes size
  // (a webfont finishing, a phone rotating, the window resizing)
  if (strokes.length && oldW && oldH && (Math.abs(w - oldW) > 2 || Math.abs(h - oldH) > 2)) {
    const sx = w / oldW, sy = h / oldH;
    strokes = strokes.map((s) => s.map((p) => ({ x: p.x * sx, y: p.y * sy })));
    if (manualWheels) manualWheels = manualWheels.map((wh) => ({ x: wh.x * sx, y: wh.y * sy, r: wh.r * (sx + sy) / 2 }));
    if (autoWheels) autoWheels = autoWheels.map((wh) => ({ x: wh.x * sx, y: wh.y * sy, r: wh.r * (sx + sy) / 2 }));
  }
  view.width = w; view.height = h;
  view.style.height = cssH + 'px';
  raw.width = w; raw.height = h;
  result = null;
  drawRaw();
  vctx.drawImage(raw, 0, 0);
  if (strokes.length) scheduleRender(120);
  if (editing) placeHandles();
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) {
  let rt = 0;
  new ResizeObserver(() => {
    clearTimeout(rt);
    rt = setTimeout(resize, 150);
  }).observe(stage);
}

// ---------- colors ----------
const colorNames = {
  yellow: 'أصفر', red: 'أحمر', blue: 'أزرق', green: 'أخضر',
  orange: 'برتقالي', white: 'أبيض', purple: 'بنفسجي', black: 'أسود',
};
for (const key of Object.keys(PALETTE)) {
  const b = document.createElement('button');
  b.className = 'sw';
  b.style.background = `rgb(${PALETTE[key].join(',')})`;
  b.title = colorNames[key] || key;
  b.setAttribute('aria-label', colorNames[key] || key);
  b.setAttribute('aria-pressed', String(key === color));
  b.onclick = () => {
    color = key;
    for (const s of document.querySelectorAll('.sw')) s.setAttribute('aria-pressed', String(s === b));
    if (strokes.length) scheduleRender(0);
  };
  el('colors').appendChild(b);
}

// ---------- drawing ----------
function strokeWidth() { return Math.max(3, Math.round(view.width * 0.006)); }

function drawRaw() {
  rawCtx.fillStyle = '#faf8f3';
  rawCtx.fillRect(0, 0, raw.width, raw.height);
  rawCtx.strokeStyle = '#15171c';
  rawCtx.lineWidth = strokeWidth();
  rawCtx.lineCap = 'round';
  rawCtx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.length === 1) {
      rawCtx.beginPath();
      rawCtx.arc(s[0].x, s[0].y, strokeWidth() / 2, 0, Math.PI * 2);
      rawCtx.fillStyle = '#15171c';
      rawCtx.fill();
      continue;
    }
    rawCtx.beginPath();
    rawCtx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) rawCtx.lineTo(s[i].x, s[i].y);
    rawCtx.stroke();
  }
}

function pos(ev) {
  const r = view.getBoundingClientRect();
  return {
    x: ((ev.clientX - r.left) / r.width) * view.width,
    y: ((ev.clientY - r.top) / r.height) * view.height,
  };
}

view.addEventListener('pointerdown', (ev) => {
  if (editing) return;
  ev.preventDefault();
  view.setPointerCapture(ev.pointerId);
  current = [pos(ev)];
  strokes.push(current);
  drawRaw();
  vctx.drawImage(raw, 0, 0);
  splitEl.style.display = 'none';
});
view.addEventListener('pointermove', (ev) => {
  if (!current) return;
  ev.preventDefault();
  const p = pos(ev);
  const last = current[current.length - 1];
  if (Math.hypot(p.x - last.x, p.y - last.y) < 1.5) return;
  current.push(p);
  drawRaw();
  vctx.drawImage(raw, 0, 0);
});
const endStroke = (ev) => {
  if (!current) return;
  current = null;
  scheduleRender(450);
};
view.addEventListener('pointerup', endStroke);
view.addEventListener('pointercancel', endStroke);
view.addEventListener('pointerleave', endStroke);

// ---------- render ----------
function scheduleRender(delay = 350) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, delay);
}

function render() {
  if (!strokes.length) return;
  busy.classList.add('on');
  requestAnimationFrame(() => {
    const img = rawCtx.getImageData(0, 0, raw.width, raw.height);
    const opts = { color };
    if (manualWheels) opts.wheels = manualWheels;
    const t0 = performance.now();
    const out = renderSketch({ data: img.data, width: raw.width, height: raw.height }, opts);
    const ms = Math.round(performance.now() - t0);
    result = out;
    if (out.ok) autoWheels = out.info.wheels.map((w) => ({ ...w }));
    display(out);
    setStatus(out, ms);
    busy.classList.remove('on');
    if (editing) placeHandles();
  });
}

function display(out) {
  vctx.clearRect(0, 0, view.width, view.height);
  if (compare > 0) {
    vctx.drawImage(raw, 0, 0);
    const cut = Math.round(view.width * (1 - compare / 100));
    if (out && out.ok) {
      const tmp = document.createElement('canvas');
      tmp.width = out.width; tmp.height = out.height;
      tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
      vctx.save();
      vctx.beginPath();
      vctx.rect(cut, 0, view.width - cut, view.height);
      vctx.clip();
      vctx.drawImage(tmp, 0, 0);
      vctx.restore();
    }
    splitEl.style.display = 'block';
    splitEl.style.right = `${compare}%`;
    return;
  }
  splitEl.style.display = 'none';
  if (out && out.ok) {
    vctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
  } else {
    vctx.drawImage(raw, 0, 0);
  }
}

function setStatus(out, ms) {
  if (!out || !out.ok) {
    statusEl.textContent = 'مفيش رسمة كفاية. ارسم عجلتين وجسم العربية.';
    modeBadge.textContent = 'مفيش رسمة';
    modeBadge.className = 'badge warn';
    return;
  }
  const found = out.info.wheelsDetected;
  statusEl.textContent = found
    ? `العجل اتلقى تلقائيًا — الرسمة اتحوّلت في ${ms} مللي ثانية. كمّل تفاصيل أو غيّر اللون.`
    : `مالقيتش العجلتين بثقة، فاستخدمت تقدير من حدود رسمتك — دوس «عدّل العجل» لو مش مظبوط. (${ms} مللي ثانية)`;
  modeBadge.textContent = out.info.mode === 'fill' ? 'الوضع: تلوين رسمتك' : 'الوضع: إعادة رسم على مقاس رسمتك';
  modeBadge.className = out.info.mode === 'fill' ? 'badge' : 'badge warn';
}

// ---------- controls ----------
el('undo').onclick = () => {
  strokes.pop();
  drawRaw();
  if (!strokes.length) { result = null; vctx.drawImage(raw, 0, 0); statusEl.textContent = 'ارسم على الشاشة بإيدك.'; return; }
  scheduleRender(50);
};
el('clear').onclick = () => {
  strokes = [];
  result = null;
  manualWheels = null;
  autoWheels = null;
  editing = false;
  handlesEl.innerHTML = '';
  drawRaw();
  vctx.drawImage(raw, 0, 0);
  statusEl.textContent = 'ارسم على الشاشة بإيدك. أول حاجة: دايرتين للعجل.';
  modeBadge.textContent = '—';
  modeBadge.className = 'badge';
};
el('download').onclick = () => {
  if (!result || !result.ok) return;
  const c = document.createElement('canvas');
  c.width = result.width; c.height = result.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(result.data), result.width, result.height), 0, 0);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-car.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
};
el('compare').oninput = (e) => {
  compare = Number(e.target.value);
  display(result);
};

// ---------- wheel handles ----------
el('editWheels').onclick = () => {
  if (!result || !result.ok) return;
  editing = !editing;
  if (!editing) { handlesEl.innerHTML = ''; return; }
  if (!manualWheels) manualWheels = (autoWheels || []).map((w) => ({ ...w }));
  placeHandles();
};
el('autoWheels').onclick = () => {
  manualWheels = null;
  editing = false;
  handlesEl.innerHTML = '';
  scheduleRender(0);
};
el('radius').oninput = (e) => {
  if (!manualWheels) return;
  const base = (autoWheels && autoWheels[0] ? autoWheels[0].r : view.height * 0.1);
  const r = Math.max(4, Math.round((base * Number(e.target.value)) / 18));
  manualWheels = manualWheels.map((w) => ({ ...w, r }));
  if (editing) placeHandles();
};
el('radius').onchange = () => { if (manualWheels) scheduleRender(0); };

function placeHandles() {
  handlesEl.innerHTML = '';
  if (!manualWheels) return;
  for (let i = 0; i < 2; i++) {
    const wh = manualWheels[i];
    if (!wh) continue;
    const d = document.createElement('div');
    d.className = 'handle';
    d.style.right = `${(wh.x / view.width) * 100}%`;
    d.style.top = `${(wh.y / view.height) * 100}%`;
    handlesEl.appendChild(d);
    d.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      d.setPointerCapture(ev.pointerId);
      const move = (e2) => {
        const r = stage.getBoundingClientRect();
        const x = ((r.right - e2.clientX) / r.width) * view.width;
        const y = ((e2.clientY - r.top) / r.height) * view.height;
        manualWheels[i] = { ...manualWheels[i], x: Math.max(0, Math.min(view.width, x)), y: Math.max(0, Math.min(view.height, y)) };
        d.style.right = `${(manualWheels[i].x / view.width) * 100}%`;
        d.style.top = `${(manualWheels[i].y / view.height) * 100}%`;
      };
      const up = () => {
        d.removeEventListener('pointermove', move);
        d.removeEventListener('pointerup', up);
        scheduleRender(0);
      };
      d.addEventListener('pointermove', move);
      d.addEventListener('pointerup', up);
    });
  }
}

// ---------- example drawing ----------
el('example').onclick = () => {
  strokes = [];
  manualWheels = null;
  const W = view.width, H = view.height;
  const cx = W / 2, base = H * 0.62, r = H * 0.115;
  const lx = cx - r * 2.5, rx = cx + r * 2.5;
  const P = (x, y) => ({ x: x + (Math.random() - 0.5) * 2.2, y: y + (Math.random() - 0.5) * 2.2 });
  // two wheels, drawn the way a finger draws them: closed, slightly wobbly
  for (const wx of [lx, rx]) {
    const circle = [];
    for (let i = 0; i <= 72; i++) {
      const a = (Math.PI * 2 * i) / 72;
      circle.push(P(wx + Math.cos(a) * r, base + Math.sin(a) * r));
    }
    strokes.push(circle);
    for (let k = 0; k < 5; k++) {
      const a = (Math.PI * 2 * k) / 5 + 0.3;
      strokes.push([{ x: wx, y: base }, P(wx + Math.cos(a) * r * 0.75, base + Math.sin(a) * r * 0.75)]);
    }
  }
  // body outline, closed, bottom edge running through the axles
  const body = [
    [lx - r * 0.95, base], [lx - r * 0.95, base - r * 1.15], [lx + r * 0.15, base - r * 1.15],
    [lx + r * 0.5, base - r * 2.0], [rx - r * 0.25, base - r * 2.0], [rx + r * 0.4, base - r * 1.15],
    [rx + r * 1.0, base - r * 0.95], [rx + r * 1.0, base],
  ];
  const line = [];
  for (let i = 0; i < body.length; i++) {
    const a = body[i], b = body[(i + 1) % body.length];
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      line.push(P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
  }
  line.push(P(body[0][0], body[0][1]));
  strokes.push(line);
  drawRaw();
  vctx.drawImage(raw, 0, 0);
  scheduleRender(60);
};

// ---------- start ----------
resize();
