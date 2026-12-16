import pathlib, sys

MAP_JS = r'''
const mem = new Map();
const MAX_Z = 17;
const ARC = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const LAYERS = {
  default: { label: 'Default', credit: 'Peta © Esri & kontributor',
    url: (z, x, y) => `${ARC}/World_Street_Map/MapServer/tile/${z}/${y}/${x}` },
  satelit: { label: 'Satelit', credit: 'Citra © Esri, Maxar, Earthstar',
    url: (z, x, y) => `${ARC}/World_Imagery/MapServer/tile/${z}/${y}/${x}` },
  medan: { label: 'Medan', credit: '© OpenStreetMap, SRTM | OpenTopoMap (CC-BY-SA)',
    url: (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png` },
};
let current = 'default';
try { const s = localStorage.getItem('peta_jenis'); if (LAYERS[s]) current = s; } catch {}

function addSwitcher(box) {
  if (!box || box.querySelector('[data-peta]')) return;
  const bar = document.createElement('div');
  bar.dataset.peta = '1';
  bar.style.cssText = 'position:absolute;top:10px;left:46px;display:flex;border:1px solid #D6D9DF;border-radius:6px;overflow:hidden;background:#fff';
  const paint = () => [...bar.children].forEach((b) => {
    const on = b.dataset.id === current;
    b.style.background = on ? '#EA580C' : '#fff';
    b.style.color = on ? '#fff' : '#111318';
  });
  for (const [id, layer] of Object.entries(LAYERS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = id;
    b.textContent = layer.label;
    b.style.cssText = 'padding:6px 9px;font-size:11px;font-weight:700';
    b.onclick = () => {
      current = id;
      try { localStorage.setItem('peta_jenis', id); } catch {}
      paint();
      window.dispatchEvent(new Event('resize'));
    };
    bar.appendChild(b);
  }
  paint();
  box.appendChild(bar);
}

async function load(url) {
  const img = { el: null };
  mem.set(url, img);
  try {
    const cache = await caches.open('peta-v1');
    let res = await cache.match(url);
    if (!res) {
      res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      await cache.put(url, res.clone());
    }
    img.el = await createImageBitmap(await res.blob());
    window.dispatchEvent(new Event('resize')); // gambar ulang kanvas
  } catch {
    setTimeout(() => mem.delete(url), 15000); // coba lagi nanti
  }
}

// ---------- Mode navigasi saat merekam ----------
let dismissed = false;
let shown = '';
const read = () => {
  try { return JSON.parse(localStorage.getItem('jejakgps_active_v1')) || {}; } catch { return {}; }
};
const isNav = () => read().recordStatus === 'recording' && !dismissed;

export function followUser(pos, toMeters, view) {
  if (!pos || !isNav()) return view;
  const c = toMeters(pos.lat, pos.lon);
  return {
    worldCenterX: c.x, worldCenterY: c.y,
    scale: view.autoFit ? 2.5 : view.manualScale,
    centerX: view.width / 2 + view.pan.x, centerY: view.height * 0.6 + view.pan.y,
  };
}

const meters = (pts) => pts.slice(1).reduce((sum, b, i) => {
  const a = pts[i];
  const k = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * k / 2) ** 2
    + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin((b.lon - a.lon) * k / 2) ** 2;
  return sum + 12742000 * Math.asin(Math.sqrt(h));
}, 0);

const make = (tag, css, parent) => {
  const el = document.createElement(tag);
  el.style.cssText = css;
  parent.appendChild(el);
  return el;
};

setInterval(() => {
  const canvas = document.querySelector('canvas');
  const box = canvas?.parentElement;
  const wrap = box?.parentElement;
  if (!wrap) { shown = ''; return; }
  const s = read();
  const recording = s.recordStatus === 'recording';
  if (!recording) dismissed = false;
  const mode = recording ? (dismissed ? 'kecil' : 'penuh') : 'mati';

  let bar = wrap.querySelector('[data-nav]');
  if (!bar) {
    shown = '';
    bar = make('div', '', wrap);
    bar.dataset.nav = '1';
    const info = make('div', 'flex:1;font-weight:800;font-size:20px;color:#111318', bar);
    info.dataset.info = '1';
    const btn = make('button', 'padding:12px 16px;border-radius:8px;background:#EA580C;color:#fff;font-weight:700;font-size:13px', bar);
    btn.type = 'button';
    btn.onclick = () => { dismissed = !dismissed; };
  }
  const [info, btn] = bar.children;
  const sec = s.elapsedSeconds || 0;
  const time = [sec / 3600, (sec / 60) % 60, sec % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
  const m = meters(s.points || []);
  info.textContent = `${m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km'}  •  ${time}`;

  if (mode === shown) return;
  shown = mode;
  const full = mode === 'penuh';
  wrap.style.cssText = full ? 'position:fixed;inset:0;z-index:9999;border-radius:0' : '';
  box.style.height = full ? 'calc(100% - 88px)' : '';
  info.style.display = full ? 'block' : 'none';
  btn.textContent = full ? 'Jeda / Selesai' : 'Layar penuh';
  bar.style.cssText = mode === 'mati' ? 'display:none'
    : full ? 'position:absolute;left:0;right:0;bottom:0;height:88px;display:flex;align-items:center;gap:12px;padding:0 16px;background:#fff'
    : 'position:absolute;left:10px;bottom:40px;display:flex';
  window.dispatchEvent(new Event('resize'));
}, 500);

export function drawRefPoints(ctx, points, toMeters, worldToScreen) {
  for (const w of points || []) {
    const m = toMeters(w.lat, w.lon);
    const { sx, sy } = worldToScreen(m.x, m.y);
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#1A73E8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const name = w.name.length > 18 ? w.name.slice(0, 17) + '…' : w.name;
    ctx.font = '700 11px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1A73E8';
    ctx.fillRect(sx + 11, sy - 9, ctx.measureText(name).width + 8, 18);
    ctx.fillStyle = '#fff';
    ctx.fillText(name, sx + 15, sy);
    ctx.restore();
  }
}

export function drawMap(ctx, anchor, worldToScreen, scale, width, height) {
  addSwitcher(ctx.canvas.parentElement?.parentElement);
  const cos = Math.cos((anchor.lat * Math.PI) / 180);
  const z = Math.max(3, Math.min(MAX_Z, Math.round(Math.log2(156543.03 * cos * scale))));
  const n = 2 ** z;
  const o = worldToScreen(0, 0);
  const lon = (sx) => anchor.lon + (sx - o.sx) / scale / (111320 * cos);
  const lat = (sy) => anchor.lat - (sy - o.sy) / scale / 111320;
  const tx = (l) => Math.floor(((l + 180) / 360) * n);
  const ty = (l) => {
    const r = (l * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  };
  const screen = (x, y) => {
    const lo = (x / n) * 360 - 180;
    const la = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    return worldToScreen((lo - anchor.lon) * 111320 * cos, -(la - anchor.lat) * 111320);
  };
  for (let x = tx(lon(0)); x <= tx(lon(width)); x++) {
    for (let y = ty(lat(0)); y <= ty(lat(height)); y++) {
      const url = LAYERS[current].url(z, x, y);
      const img = mem.get(url);
      if (!img) { load(url); continue; }
      if (!img.el) continue;
      const a = screen(x, y);
      const b = screen(x + 1, y + 1);
      ctx.drawImage(img.el, a.sx, a.sy, b.sx - a.sx + 0.5, b.sy - a.sy + 0.5);
    }
  }
  const text = LAYERS[current].credit;
  ctx.font = '9px sans-serif';
  const w = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(width - w - 6, height - 13, w + 6, 13);
  ctx.fillStyle = '#111';
  ctx.fillText(text, width - w - 3, height - 3);
}
'''

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')
mark = '// 3. Gambar Rute Referensi GPX'
if mark not in code:
    sys.exit('Penanda peta tidak ditemukan di App.jsx')
call = 'drawMap(ctx, anchor, worldToScreen, scale, width, height);\n\n    '
def swap(old, new):
    global code
    if old not in code:
        sys.exit('Penanda tidak ditemukan: ' + old)
    code = code.replace(old, new, 1)

swap('w-full h-[270px] sm:h-[300px]', 'w-full h-[max(270px,calc(100dvh-440px))]')
here = '// Fungsi konversi dunia (meter) -> layar (pixel)'
swap(here, '({ worldCenterX, worldCenterY, scale, centerX, centerY } = followUser(currentPos, toMeters, { worldCenterX, worldCenterY, scale, centerX, centerY, autoFit, manualScale, width, height, pan: panOffset }));\n\n    ' + here)
code = "import { drawMap, followUser, drawRefPoints } from './map.js';\n" + code.replace(mark, call + mark, 1)
import re
def sub(pattern, new):
    global code
    code, n = re.subn(pattern, lambda _: new, code, count=1)
    if not n:
        sys.exit('Penanda rute panduan tidak ditemukan')

sub(r'ctx\.strokeStyle = refColor;\s*ctx\.lineWidth = 2\.5;\s*ctx\.setLineDash\(\[6, 5\]\);',
    "ctx.strokeStyle = '#1A73E8';\n      ctx.lineWidth = 5;\n      ctx.shadowColor = '#fff';\n      ctx.shadowBlur = 4;")
sub(r'\(referenceRoute\.waypoints \|\| \[\]\)\.forEach\(\(rw\) => \{',
    "drawRefPoints(ctx, referenceRoute.waypoints, toMeters, worldToScreen);\n      [].forEach((rw) => {")
app.write_text(code, encoding='utf-8')
pathlib.Path('src/map.js').write_text(MAP_JS, encoding='utf-8')
print('Peta terpasang')
