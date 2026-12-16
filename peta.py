import pathlib, sys

MAP_JS = r'''
const mem = new Map();
const MAX_Z = 17;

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

export function drawMap(ctx, anchor, worldToScreen, scale, width, height) {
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
      const url = `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`;
      const img = mem.get(url);
      if (!img) { load(url); continue; }
      if (!img.el) continue;
      const a = screen(x, y);
      const b = screen(x + 1, y + 1);
      ctx.drawImage(img.el, a.sx, a.sy, b.sx - a.sx + 0.5, b.sy - a.sy + 0.5);
    }
  }
  const text = '© OpenStreetMap, SRTM | OpenTopoMap (CC-BY-SA)';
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
code = "import { drawMap } from './map.js';\n" + code.replace(mark, call + mark, 1)
app.write_text(code, encoding='utf-8')
pathlib.Path('src/map.js').write_text(MAP_JS, encoding='utf-8')
print('Peta terpasang')
