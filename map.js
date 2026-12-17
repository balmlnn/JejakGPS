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

// ---------- Jenis peta ----------
export const LAYER_LIST = Object.entries(LAYERS).map(([id, l]) => ({ id, label: l.label }));
export const getLayerId = () => current;
export const getLayer = () => ({ id: current, label: LAYERS[current].label });

// Minta kanvas digambar ulang (digabung per frame agar ringan)
let redrawPending = false;
const requestRedraw = () => {
  if (redrawPending) return;
  redrawPending = true;
  requestAnimationFrame(() => {
    redrawPending = false;
    window.dispatchEvent(new Event('resize'));
  });
};

export function setLayer(id) {
  if (!LAYERS[id]) return;
  current = id;
  try { localStorage.setItem('peta_jenis', id); } catch {}
  requestRedraw();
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
    requestRedraw(); // gambar ulang kanvas
  } catch {
    setTimeout(() => mem.delete(url), 15000); // coba lagi nanti
  }
}

// ---------- Mode navigasi saat merekam ----------
// view.nav = true saat sedang merekam dan layar penuh aktif (diatur dari React)
export function followUser(pos, toMeters, view) {
  if (!pos || !view.nav) return view;
  const c = toMeters(pos.lat, pos.lon);
  return {
    worldCenterX: c.x, worldCenterY: c.y,
    scale: view.autoFit ? 2.5 : view.manualScale,
    centerX: view.width / 2 + view.pan.x, centerY: view.height * 0.6 + view.pan.y,
  };
}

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

export function drawMap(ctx, anchor, worldToScreen, scale, width, height, screenToWorld) {
  const cos = Math.cos((anchor.lat * Math.PI) / 180);
  const z = Math.max(3, Math.min(MAX_Z, Math.round(Math.log2(156543.03 * cos * scale))));
  const n = 2 ** z;
  const lonOf = (wx) => anchor.lon + wx / (111320 * cos);
  const latOf = (wy) => anchor.lat - wy / 111320;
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

  // Sudut layar -> koordinat dunia (mendukung peta yang diputar)
  const o = worldToScreen(0, 0);
  const toWorld = screenToWorld
    || ((sx, sy) => ({ x: (sx - o.sx) / scale, y: (sy - o.sy) / scale }));
  const corners = [toWorld(0, 0), toWorld(width, 0), toWorld(0, height), toWorld(width, height)];
  const lons = corners.map((c) => lonOf(c.x));
  const lats = corners.map((c) => latOf(c.y));
  const x0 = tx(Math.min(...lons));
  const x1 = tx(Math.max(...lons));
  const y0 = ty(Math.max(...lats));
  const y1 = ty(Math.min(...lats));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 600) return;

  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const url = LAYERS[current].url(z, x, y);
      const img = mem.get(url);
      if (!img) { load(url); continue; }
      if (!img.el) continue;
      const a = screen(x, y);
      const b = screen(x + 1, y);
      const c = screen(x, y + 1);
      const w = img.el.width;
      const h = img.el.height;
      ctx.save();
      ctx.transform((b.sx - a.sx) / w, (b.sy - a.sy) / w, (c.sx - a.sx) / h, (c.sy - a.sy) / h, a.sx, a.sy);
      ctx.drawImage(img.el, -0.3, -0.3, w + 0.6, h + 0.6);
      ctx.restore();
    }
  }
  const text = LAYERS[current].credit;
  ctx.font = '9px sans-serif';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(width - tw - 6, height - 13, tw + 6, 13);
  ctx.fillStyle = '#111';
  ctx.fillText(text, width - tw - 3, height - 3);
}

// ---------- Unduh peta offline ----------
const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};
const countAt = (b, z) =>
  (tileX(b.maxLon, z) - tileX(b.minLon, z) + 1) * (tileY(b.minLat, z) - tileY(b.maxLat, z) + 1);

export function planDownload(b, layerId, limit = 3000) {
  for (let maxZ = 17; maxZ >= 13; maxZ--) {
    let total = 0;
    for (let z = 10; z <= maxZ; z++) total += countAt(b, z);
    if (total <= limit) {
      const kb = layerId === 'satelit' ? 35 : 20;
      return { bbox: b, maxZ, total, mb: Math.max(1, Math.round((total * kb) / 1024)) };
    }
  }
  return { tooLarge: true };
}

export async function downloadTiles(plan, layerId, onProgress, signal) {
  const b = plan.bbox;
  const urls = [];
  for (let z = 10; z <= plan.maxZ; z++) {
    for (let x = tileX(b.minLon, z); x <= tileX(b.maxLon, z); x++) {
      for (let y = tileY(b.maxLat, z); y <= tileY(b.minLat, z); y++) {
        urls.push(LAYERS[layerId].url(z, x, y));
      }
    }
  }
  const cache = await caches.open('peta-v1');
  let done = 0, failed = 0, i = 0;
  const worker = async () => {
    while (i < urls.length && !signal.aborted) {
      const url = urls[i++];
      try {
        if (!(await cache.match(url))) {
          const res = await fetch(url);
          if (!res.ok) throw new Error(res.status);
          await cache.put(url, res);
        }
      } catch { failed++; }
      done++;
      onProgress({ done, total: urls.length, failed });
    }
  };
  await Promise.all(Array.from({ length: 4 }, () => worker()));
  return { done, failed, total: urls.length };
}

export async function clearTiles() {
  mem.clear();
  await caches.delete('peta-v1');
}
