import pathlib, re, sys

# ================= src/map.js: fungsi unduh tile =================
MAP_ADD = r'''

// ---------- Unduh peta offline ----------
export const getLayer = () => ({ id: current, label: LAYERS[current].label });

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
'''

mp = pathlib.Path('src/map.js')
mjs = mp.read_text(encoding='utf-8')
if 'planDownload' in mjs:
    sys.exit('map.js sudah memiliki fitur unduh')
mp.write_text(mjs + MAP_ADD, encoding='utf-8')

# ================= src/App.jsx: kartu Peta Offline =================
CARD = r'''function OfflineMapCard({ theme, currentPos, referenceRoute, onToast }) {
  const isDark = theme === 'dark';
  const [radiusKm, setRadiusKm] = useState(3);
  const [progress, setProgress] = useState(null);
  const abortRef = useRef(null);
  const layer = getLayer();

  const bbox = useMemo(() => {
    const pts = [...(referenceRoute?.points || []), ...(referenceRoute?.waypoints || [])];
    if (pts.length > 0) {
      let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
      pts.forEach((p) => {
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
        if (p.lon < minLon) minLon = p.lon;
        if (p.lon > maxLon) maxLon = p.lon;
      });
      const mLat = 1.5 / 111.32;
      const mLon = 1.5 / (111.32 * Math.cos(toRad((minLat + maxLat) / 2)));
      return {
        minLat: minLat - mLat, maxLat: maxLat + mLat,
        minLon: minLon - mLon, maxLon: maxLon + mLon,
        label: `Rute panduan: ${referenceRoute.name}`,
      };
    }
    if (currentPos) {
      const dLat = radiusKm / 111.32;
      const dLon = radiusKm / (111.32 * Math.cos(toRad(currentPos.lat)));
      return {
        minLat: currentPos.lat - dLat, maxLat: currentPos.lat + dLat,
        minLon: currentPos.lon - dLon, maxLon: currentPos.lon + dLon,
        label: `Sekitar posisi Anda (radius ${radiusKm} km)`,
      };
    }
    return null;
  }, [referenceRoute, currentPos, radiusKm]);

  const plan = useMemo(() => (bbox ? planDownload(bbox, layer.id) : null), [bbox, layer.id]);

  const handleStart = async () => {
    if (!plan || plan.tooLarge || progress) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setProgress({ done: 0, total: plan.total, failed: 0 });
    try {
      const r = await downloadTiles(plan, layer.id, setProgress, ctrl.signal);
      if (ctrl.signal.aborted) onToast('Unduhan peta dibatalkan.');
      else if (r.failed > 0) onToast(`Selesai, ${r.failed} tile gagal diunduh.`);
      else onToast('Peta offline tersimpan.');
    } catch {
      onToast('Unduhan gagal. Periksa koneksi internet.');
    }
    setProgress(null);
  };

  const handleClear = async () => {
    try {
      await clearTiles();
      onToast('Cache peta dihapus.');
    } catch {
      onToast('Gagal menghapus cache peta.');
    }
  };

  const cardClass = isDark
    ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
    : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]';
  const subTextClass = isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]';
  const pct = progress ? Math.round((progress.done / Math.max(progress.total, 1)) * 100) : 0;

  return (
    <div className={`p-3.5 rounded-lg border ${cardClass}`}>
      <div className="flex items-center gap-2 mb-1">
        <Download className="w-4 h-4 text-[#059669]" />
        <h2 className="text-sm font-bold tracking-tight">Peta Offline</h2>
      </div>
      <p className={`text-xs mb-3 ${subTextClass}`}>
        Unduh gambar peta jenis <b>{layer.label}</b> saat masih ada internet agar tetap tampil di
        gunung. Ganti jenis peta di tab Peta Jejak untuk mengunduh jenis lain.
      </p>

      {!bbox ? (
        <div className={`px-3 py-2.5 rounded border text-xs ${subTextClass}`}>
          Menunggu posisi GPS, atau muat rute .gpx sebagai area unduhan.
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className={`text-xs font-semibold ${subTextClass}`}>Area: {bbox.label}</div>

          {!referenceRoute && (
            <div className="grid grid-cols-3 gap-1.5">
              {[2, 3, 5].map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => setRadiusKm(km)}
                  className={`py-1.5 rounded border text-xs font-bold ${
                    radiusKm === km
                      ? 'bg-[#EA580C] border-[#EA580C] text-white'
                      : isDark
                      ? 'border-[#252A34] text-[#F3F4F6]'
                      : 'border-[#D6D9DF] text-[#111318]'
                  }`}
                >
                  {km} km
                </button>
              ))}
            </div>
          )}

          {plan?.tooLarge ? (
            <div className="text-xs font-semibold text-[#D97706]">
              Area terlalu luas. Perkecil radius atau muat rute yang lebih pendek.
            </div>
          ) : plan ? (
            <div className={`text-xs tabular-nums ${subTextClass}`}>
              ~{plan.total} tile • sekitar {plan.mb} MB • detail sampai zoom {plan.maxZ}
            </div>
          ) : null}

          {progress ? (
            <div>
              <div className="h-2 rounded bg-[#D6D9DF] overflow-hidden">
                <div className="h-full bg-[#059669]" style={{ width: `${pct}%` }} />
              </div>
              <div className="flex items-center justify-between mt-1.5">
                <span className={`text-xs tabular-nums ${subTextClass}`}>
                  {progress.done}/{progress.total} ({pct}%)
                </span>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="px-2 py-1 rounded border border-[#D97706] text-[#D97706] text-[11px] font-semibold"
                >
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStart}
              disabled={!plan || plan.tooLarge}
              className={`w-full py-2.5 rounded text-xs font-bold text-white ${
                !plan || plan.tooLarge ? 'bg-[#9CA3AF] cursor-not-allowed' : 'bg-[#059669] hover:bg-[#047857]'
              }`}
            >
              Unduh Peta Area Ini
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={handleClear}
        className={`mt-3 text-[11px] font-semibold underline ${subTextClass}`}
      >
        Hapus semua peta tersimpan
      </button>
    </div>
  );
}

'''

ap = pathlib.Path('src/App.jsx')
code = ap.read_text(encoding='utf-8')

def swap(old, new):
    global code
    if code.count(old) != 1:
        sys.exit('Penanda tidak ditemukan/ganda: ' + old)
    code = code.replace(old, new, 1)

swap("import { drawMap, followUser, drawRefPoints } from './map.js';",
     "import { drawMap, followUser, drawRefPoints, getLayer, planDownload, downloadTiles, clearTiles } from './map.js';")
swap("export default function App() {", CARD + "export default function App() {")

code, n1 = re.subn(r"\{activeTab === 'history' && \(\s*<HistoryAndGPXTab",
    lambda _: "{activeTab === 'history' && (\n            <div className=\"space-y-3\">\n            <OfflineMapCard\n              theme={theme}\n              currentPos={currentPos}\n              referenceRoute={referenceRoute}\n              onToast={showToast}\n            />\n            <HistoryAndGPXTab", code, count=1)
code, n2 = re.subn(r"(onDeleteHistoryItem=\{handleDeleteHistoryItem\}\s*/>)(\s*\)\})",
    lambda m: m.group(1) + "\n            </div>" + m.group(2), code, count=1)
if not (n1 and n2):
    sys.exit('Penanda tab Riwayat tidak ditemukan')

ap.write_text(code, encoding='utf-8')
print('Peta offline terpasang')
