import pathlib, re, sys

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

def swap(old, new):
    global code
    if code.count(old) != 1:
        sys.exit('Penanda tidak ditemukan/ganda: ' + old)
    code = code.replace(old, new, 1)

def rswap(pattern, new, label):
    global code
    code, n = re.subn(pattern, lambda _: new, code, count=1)
    if n != 1:
        sys.exit('Penanda tidak ditemukan: ' + label)

# ---------- 1. Impor fungsi jenis peta ----------
code = "import { setLayer, LAYER_LIST, getLayerId } from './map.js';\n" + code

# ---------- 2. Props + state mode navigasi di TrailCanvas ----------
rswap(r"referenceRoute,\s*\}\) \{\s*const containerRef = useRef\(null\);",
"""referenceRoute,
  recordStatus,
  elapsedSeconds,
  totalDistance,
  onPause,
}) {
  const containerRef = useRef(null);
  const [dismissed, setDismissed] = useState(false);
  const [layerId, setLayerId] = useState(() => getLayerId());
  const navMode = recordStatus === 'recording' && !dismissed;

  useEffect(() => {
    if (recordStatus !== 'recording') setDismissed(false);
  }, [recordStatus]);""", 'TrailCanvas props')

# ---------- 3. Mode ikuti posisi ----------
swap("autoFit, manualScale, width, height, pan: panOffset }",
     "autoFit, manualScale, width, height, pan: panOffset, nav: navMode }")
swap("}, [theme, points, waypoints, currentPos, heading, referenceRoute, autoFit, manualScale, panOffset]);",
     "}, [theme, points, waypoints, currentPos, heading, referenceRoute, autoFit, manualScale, panOffset, navMode]);")

# ---------- 4. Layar penuh lewat class (bukan DOM manual) ----------
swap("className={`relative w-full rounded-lg border overflow-hidden select-none ${",
     "className={`${navMode ? 'fixed inset-0 z-[9999] rounded-none' : 'relative w-full rounded-lg'} border overflow-hidden select-none ${")
swap('className="w-full h-[max(270px,calc(100dvh-440px))] cursor-grab active:cursor-grabbing touch-none"',
     "className={`w-full ${navMode ? 'h-[calc(100%-88px)]' : 'h-[max(270px,calc(100dvh-440px))]'} cursor-grab active:cursor-grabbing touch-none`}")

# ---------- 5. Bilah navigasi, tombol layar penuh, pemilih jenis peta ----------
UI = r'''{/* Pemilih Jenis Peta */}
      <div className="absolute top-2.5 left-[46px] flex border border-[#D6D9DF] rounded-md overflow-hidden bg-white">
        {LAYER_LIST.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => {
              setLayer(l.id);
              setLayerId(l.id);
            }}
            className={`px-[9px] py-1.5 text-[11px] font-bold ${
              layerId === l.id ? 'bg-[#EA580C] text-white' : 'bg-white text-[#111318]'
            }`}
          >
            {l.label}
          </button>
        ))}
      </div>

      {/* Bilah Navigasi Layar Penuh saat Merekam */}
      {navMode && (
        <div
          className={`absolute left-0 right-0 bottom-0 h-[88px] flex items-center gap-3 px-4 ${
            isDark ? 'bg-[#14171D] text-[#F3F4F6]' : 'bg-white text-[#111318]'
          }`}
        >
          <div className="flex-1 font-extrabold text-xl tabular-nums">
            {formatDistance(totalDistance)} • {formatDuration(elapsedSeconds)}
          </div>
          <button
            type="button"
            onClick={onPause}
            className="px-4 py-3 rounded-lg border-2 border-[#D97706] text-[#D97706] font-bold text-[13px]"
          >
            Jeda
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="px-4 py-3 rounded-lg bg-[#EA580C] text-white font-bold text-[13px]"
          >
            Perkecil
          </button>
        </div>
      )}
      {recordStatus === 'recording' && !navMode && (
        <button
          type="button"
          onClick={() => setDismissed(false)}
          className="absolute left-2.5 bottom-10 px-3 py-2 rounded bg-[#EA580C] text-white text-[11px] font-bold shadow"
        >
          Layar penuh
        </button>
      )}

      '''
swap("{/* Kontrol Zoom & Auto-Fit di Pojok Kanan Atas Kanvas */}",
     UI + "{/* Kontrol Zoom & Auto-Fit di Pojok Kanan Atas Kanvas */}")

# ---------- 6. Kirim data ke TrailCanvas ----------
code, n = re.subn(
    r"(<TrailCanvas[\s\S]*?referenceRoute=\{referenceRoute\})(\s*/>)",
    lambda m: m.group(1)
    + "\n                recordStatus={recordStatus}"
    + "\n                elapsedSeconds={elapsedSeconds}"
    + "\n                totalDistance={telemetry.totalDistance}"
    + "\n                onPause={handlePause}"
    + m.group(2),
    code, count=1)
if n != 1:
    sys.exit('Penanda pemanggil TrailCanvas tidak ditemukan')

# ---------- 7. Timer durasi berbasis jam perangkat ----------
rswap(
    r"useEffect\(\(\) => \{\s*if \(recordStatus !== 'recording'\) return;\s*"
    r"const timer = setInterval\(\(\) => \{\s*setElapsedSeconds\(\(prev\) => prev \+ 1\);\s*"
    r"\}, 1000\);\s*return \(\) => clearInterval\(timer\);\s*\}, \[recordStatus\]\);",
    """const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSeconds;

  useEffect(() => {
    if (recordStatus !== 'recording') return undefined;
    const startedAt = Date.now();
    const base = elapsedRef.current;
    const tick = () => setElapsedSeconds(base + Math.floor((Date.now() - startedAt) / 1000));
    const timer = setInterval(tick, 1000);
    return () => {
      clearInterval(timer);
      tick();
    };
  }, [recordStatus]);""", 'timer durasi')

# ---------- 8. Tanjakan/turunan: abaikan noise GPS (ambang 3 m) ----------
swap("const toDeg = (rad) => (rad * 180) / Math.PI;",
"""const toDeg = (rad) => (rad * 180) / Math.PI;

/**
 * Menghitung total tanjakan & turunan dengan ambang (hysteresis) agar noise altitude GPS tidak ikut dihitung
 */
function elevationGain(pts, threshold = 3) {
  if (!pts || pts.length < 2) return { ascent: 0, descent: 0 };
  let ref = pts[0].ele ?? 0;
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < pts.length; i++) {
    const e = pts[i].ele ?? 0;
    const d = e - ref;
    if (d >= threshold) {
      ascent += d;
      ref = e;
    } else if (d <= -threshold) {
      descent += -d;
      ref = e;
    }
  }
  return { ascent, descent };
}""")
rswap(r"\s*const dEle = \(points\[i\]\.ele \?\? 0\) - \(points\[i - 1\]\.ele \?\? 0\);\s*if \(dEle > 0\.5\) totalAscent \+= dEle;",
      "", 'tanjakan telemetri')
swap("const currentEle = currentPos?.ele ?? (points.length > 0 ? points[points.length - 1].ele : 0);",
     "totalAscent = elevationGain(points).ascent;\n    const currentEle = currentPos?.ele ?? (points.length > 0 ? points[points.length - 1].ele : 0);")
rswap(r"\s*const diff = \(pt\.ele \?\? 0\) - \(points\[i - 1\]\.ele \?\? 0\);\s*if \(diff > 0\.5\) totalAscent \+= diff;\s*if \(diff < -0\.5\) totalDescent \+= Math\.abs\(diff\);",
      "", 'tanjakan profil elevasi')
swap("const mappedWaypoints = waypoints.map((w) => {",
     "const gain = elevationGain(points);\n    totalAscent = gain.ascent;\n    totalDescent = gain.descent;\n\n    const mappedWaypoints = waypoints.map((w) => {")

# ---------- 9. Jangan simpan rute kosong ----------
swap("const cleanName = trackTitleInput.trim() || 'Jejak Tanpa Nama';",
"""if (points.length === 0 && waypoints.length === 0) {
      setShowFinishSheet(false);
      setElapsedSeconds(0);
      setRecordStatus('idle');
      try {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE);
      } catch {
        // Abaikan
      }
      showToast('Belum ada jejak terekam, tidak ada yang disimpan.');
      return;
    }
    const cleanName = trackTitleInput.trim() || 'Jejak Tanpa Nama';""")

app.write_text(code, encoding='utf-8')
print('Perapian peta dan timer terpasang')
