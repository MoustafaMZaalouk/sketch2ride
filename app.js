import { renderSketch, PALETTE } from './core.js';

const MAX_SIDE = 1400;

const el = (id) => document.getElementById(id);
const view = el('view');
const vctx = view.getContext('2d');
const stage = el('stage');
const busy = el('busy');
const statusEl = el('status');
const modeBadge = el('modeBadge');
const splitEl = el('split');
const handlesEl = el('handles');

let source = null;        // {data, width, height} of the loaded photo
let original = null;      // ImageData of the photo for the compare view
let result = null;        // {data,width,height,info}
let color = 'yellow';
let manualWheels = null;  // [{x,y,r},{x,y,r}] in source pixels
let autoWheels = null;
let editing = false;
let compare = 0;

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
    if (source) paint();
  };
  el('colors').appendChild(b);
}

// ---------- loading ----------
el('pick').onclick = () => el('file').click();
el('file').onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) loadFile(f);
};
el('demo').onclick = async () => {
  setBusy(true, 'بيحمّل المثال…');
  try {
    const res = await fetch('demo-sketch.png');
    const blob = await res.blob();
    await loadBlob(blob);
  } catch (err) {
    statusEl.textContent = 'المثال مش موجود. جرّب تصوّر رسمتك.';
  } finally {
    setBusy(false);
  }
};
el('reset').onclick = () => {
  source = null; original = null; result = null; manualWheels = null; autoWheels = null;
  editing = false; compare = 0;
  splitEl.style.display = 'none';
  el('compare').value = 0;
  vctx.clearRect(0, 0, view.width, view.height);
  statusEl.textContent = 'مستني صورة.';
  modeBadge.textContent = '—';
  modeBadge.className = 'badge';
  handlesEl.innerHTML = '';
};

async function loadFile(file) {
  setBusy(true, 'بيقرا الصورة…');
  try {
    await loadBlob(file);
  } catch (err) {
    statusEl.textContent = 'مش قادر أقرا الصورة دي. جرّب صورة تانية.';
  } finally {
    setBusy(false);
  }
}

async function loadBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  original = ctx.getImageData(0, 0, w, h);
  source = { data: new Uint8ClampedArray(original.data), width: w, height: h };
  view.width = w; view.height = h;
  manualWheels = null;
  autoWheels = null;
  editing = false;
  handlesEl.innerHTML = '';
  compare = 0;
  el('compare').value = 0;
  splitEl.style.display = 'none';
  paint();
}

// ---------- painting ----------
function setBusy(on, text) {
  busy.classList.toggle('on', on);
  if (text) busy.textContent = text;
}

function paint() {
  if (!source) return;
  setBusy(true, 'بيرسم…');
  requestAnimationFrame(() => {
    const opts = { color };
    if (manualWheels) opts.wheels = manualWheels;
    const t0 = performance.now();
    const out = renderSketch(source, opts);
    const ms = Math.round(performance.now() - t0);
    result = out;
    if (out.ok) {
      autoWheels = out.info.wheels.map((wh) => ({ ...wh }));
      if (!manualWheels) manualWheels = null;
    }
    draw(out, ms);
    setBusy(false);
  });
}

function draw(out, ms) {
  vctx.clearRect(0, 0, view.width, view.height);
  if (!out.ok) {
    vctx.putImageData(original, 0, 0);
    statusEl.textContent = 'مالقيتش رسمة في الصورة. جرّب صورة أوضح أو ورقة فاتحة وقلم غامق.';
    modeBadge.textContent = 'مفيش رسمة';
    modeBadge.className = 'badge warn';
    return;
  }
  if (compare > 0) {
    vctx.putImageData(original, 0, 0);
    const w = view.width;
    const cut = Math.round(w * (1 - compare / 100));
    const tmp = document.createElement('canvas');
    tmp.width = out.width; tmp.height = out.height;
    tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
    vctx.save();
    vctx.beginPath();
    vctx.rect(cut, 0, w - cut, view.height);
    vctx.clip();
    vctx.drawImage(tmp, 0, 0);
    vctx.restore();
    splitEl.style.display = 'block';
    splitEl.style.right = `${compare}%`;
  } else {
    vctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
    splitEl.style.display = 'none';
  }

  const detected = out.info.wheelsDetected;
  const mode = out.info.mode;
  statusEl.textContent = detected
    ? `العجل اتلقى تلقائيًا (نصف قطر ${Math.round(out.info.wheels[0].r)} بكسل) — الرسمة اتحوّلت في ${ms} مللي ثانية.`
    : `مالقيتش العجل بثقة، فاستخدمت تقدير من حدود الرسمة — لو مش مظبوط دوس «عدّل العجل». (${ms} مللي ثانية)`;
  modeBadge.textContent = mode === 'fill' ? 'الوضع: تلوين رسمتك' : 'الوضع: إعادة رسم على مقاس رسمتك';
  modeBadge.className = mode === 'fill' ? 'badge' : 'badge warn';
  if (editing) placeHandles();
}

// ---------- compare slider ----------
el('compare').oninput = (e) => {
  compare = Number(e.target.value);
  if (result && result.ok) draw(result, 0);
};

// ---------- wheel editing ----------
el('editWheels').onclick = () => {
  if (!result || !result.ok) return;
  editing = !editing;
  if (editing) {
    if (!manualWheels) manualWheels = autoWheels.map((wh) => ({ ...wh }));
    placeHandles();
  } else {
    handlesEl.innerHTML = '';
  }
};
el('autoWheels').onclick = () => {
  manualWheels = null;
  editing = false;
  handlesEl.innerHTML = '';
  paint();
};

function placeHandles() {
  handlesEl.innerHTML = '';
  if (!manualWheels) return;
  for (let i = 0; i < 2; i++) {
    const wh = manualWheels[i];
    const d = document.createElement('div');
    d.className = 'handle';
    d.style.right = `${(wh.x / view.width) * 100}%`;
    d.style.top = `${(wh.y / view.height) * 100}%`;
    d.dataset.i = String(i);
    handlesEl.appendChild(d);
    d.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      d.setPointerCapture(ev.pointerId);
      const move = (e2) => {
        const rect = stage.getBoundingClientRect();
        const x = ((rect.right - e2.clientX) / rect.width) * view.width;
        const y = ((e2.clientY - rect.top) / rect.height) * view.height;
        manualWheels[i] = { ...manualWheels[i], x: Math.max(0, Math.min(view.width, x)), y: Math.max(0, Math.min(view.height, y)) };
        d.style.right = `${(manualWheels[i].x / view.width) * 100}%`;
        d.style.top = `${(manualWheels[i].y / view.height) * 100}%`;
      };
      const up = () => {
        d.removeEventListener('pointermove', move);
        d.removeEventListener('pointerup', up);
        paint();
      };
      d.addEventListener('pointermove', move);
      d.addEventListener('pointerup', up);
    });
  }
}

// radius slider for manual wheels
const radiusRow = document.createElement('div');
radiusRow.className = 'row';
radiusRow.style.marginTop = '10px';
radiusRow.innerHTML = '<input id="radius" type="range" min="4" max="60" value="18" style="width:100%" />';
el('wheelHint').after(radiusRow);
radiusRow.querySelector('#radius').oninput = (e) => {
  if (!manualWheels) return;
  const base = autoWheels && autoWheels[0] ? autoWheels[0].r : view.height * 0.1;
  const r = Math.round((base * Number(e.target.value)) / 18);
  manualWheels = manualWheels.map((wh) => ({ ...wh, r }));
  if (editing) placeHandles();
};
radiusRow.querySelector('#radius').onchange = () => { if (manualWheels) paint(); };

// ---------- download ----------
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
