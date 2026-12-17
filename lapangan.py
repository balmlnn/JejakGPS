import pathlib, re, sys

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

if "from '@capacitor/core'" not in code:
    sys.exit('bg.py harus dijalankan sebelum lapangan.py')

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

# ---------- 1. Impor plugin ----------
code = (
    "import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';\n"
    "import { Share } from '@capacitor/share';\n"
    "import { KeepAwake } from '@capacitor-community/keep-awake';\n"
) + code

# ---------- 2. Ekspor GPX lewat Share (WebView Android tidak mendukung link download) ----------
SHARE_FN = r'''async function shareGPXNative(xml, trackData, notify) {
  const safe =
    (trackData.name || 'JejakGPS').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_|_$/g, '') || 'JejakGPS';
  const fileName = `JejakGPS_${new Date().toISOString().slice(0, 10)}_${safe}.gpx`;
  try {
    const written = await Filesystem.writeFile({
      path: fileName,
      data: xml,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: fileName,
      text: 'Jejak dari JejakGPS',
      url: written.uri,
      dialogTitle: 'Simpan atau bagikan file GPX',
    });
    notify('File .GPX siap disimpan atau dibagikan.');
  } catch (err) {
    if (String(err?.message || err).toLowerCase().includes('cancel')) return;
    notify('Gagal membuat file GPX.');
  }
}

'''
swap("export default function App() {", SHARE_FN + "export default function App() {")
swap("const xml = generateGPXString(trackData);",
     "const xml = generateGPXString(trackData);\n"
     "    if (Capacitor.isNativePlatform()) {\n"
     "      shareGPXNative(xml, trackData, showToast);\n"
     "      return;\n"
     "    }")

# ---------- 3. Simpan sesi: tidak lagi menulis seluruh jejak tiap detik ----------
rswap(r"// Simpan sesi aktif ke localStorage secara otomatis\s*useEffect\(\(\) => \{\s*try \{\s*localStorage\.setItem\(\s*"
      r"STORAGE_KEYS\.ACTIVE,\s*JSON\.stringify\(\{\s*points,\s*waypoints,\s*elapsedSeconds,\s*recordStatus,\s*\}\)\s*\);\s*"
      r"\} catch \{\s*// Abaikan batas kuota penyimpanan\s*\}\s*\}, \[points, waypoints, elapsedSeconds, recordStatus\]\);",
      "", 'efek simpan sesi lama')

# ---------- 4. Blok baru: simpan sesi, layar menyala, waypoint, buang sesi, kalibrasi tinggi ----------
BLOCK = r'''// ---- Simpan sesi aktif (hemat: hanya bila ada perubahan, tiap 10 dtk & saat app ke background) ----
  const sessionRef = useRef({});
  sessionRef.current = { points, waypoints, elapsedSeconds, recordStatus };
  const lastSigRef = useRef('');
  const saveSession = useCallback(() => {
    const s = sessionRef.current;
    const sig = `${s.points?.length}|${s.waypoints?.length}|${s.elapsedSeconds}|${s.recordStatus}`;
    if (sig === lastSigRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE, JSON.stringify(s));
      lastSigRef.current = sig;
    } catch {
      // Abaikan batas kuota penyimpanan
    }
  }, []);
  const sessionMountedRef = useRef(false);
  useEffect(() => {
    if (!sessionMountedRef.current) {
      sessionMountedRef.current = true;
      return;
    }
    saveSession();
  }, [recordStatus, waypoints, saveSession]);
  useEffect(() => {
    const interval = setInterval(saveSession, 10000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') saveSession();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', saveSession);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', saveSession);
    };
  }, [saveSession]);

  // ---- Layar tetap menyala saat merekam ----
  const [keepAwakeOn, setKeepAwakeOn] = useState(() => {
    try {
      return localStorage.getItem('jejakgps_keepawake_v1') !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('jejakgps_keepawake_v1', keepAwakeOn ? '1' : '0');
    } catch {
      // Abaikan
    }
  }, [keepAwakeOn]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || recordStatus !== 'recording' || !keepAwakeOn) return undefined;
    KeepAwake.keepAwake().catch(() => {});
    return () => {
      KeepAwake.allowSleep().catch(() => {});
    };
  }, [recordStatus, keepAwakeOn]);

  // ---- Waypoint: ubah nama & hapus (2 ketukan) ----
  const [pendingWptDelete, setPendingWptDelete] = useState(null);
  useEffect(() => {
    if (!pendingWptDelete) return undefined;
    const t = setTimeout(() => setPendingWptDelete(null), 3000);
    return () => clearTimeout(t);
  }, [pendingWptDelete]);

  const handleDeleteWaypoint = (id) => {
    if (pendingWptDelete === id) {
      setWaypoints((prev) => prev.filter((w) => w.id !== id));
      setPendingWptDelete(null);
      showToast('Waypoint dihapus.');
    } else {
      setPendingWptDelete(id);
      showToast('Ketuk ikon sampah sekali lagi untuk menghapus.');
    }
  };

  const handleRenameWaypoint = (id) => {
    const target = waypoints.find((w) => w.id === id);
    if (!target) return;
    const input = window.prompt('Ubah nama titik:', target.name);
    if (input === null) return;
    const name = input.trim();
    if (!name) return;
    setWaypoints((prev) => prev.map((w) => (w.id === id ? { ...w, name } : w)));
  };

  // ---- Buang rekaman tanpa menyimpan ----
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useEffect(() => {
    if (!showFinishSheet) setConfirmDiscard(false);
  }, [showFinishSheet]);

  const handleDiscardSession = () => {
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setPoints([]);
    setWaypoints([]);
    setElapsedSeconds(0);
    setRecordStatus('idle');
    setShowFinishSheet(false);
    setConfirmDiscard(false);
    try {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE);
    } catch {
      // Abaikan
    }
    showToast('Rekaman dibuang.');
  };

  // ---- Kalibrasi tinggi (berlaku selama aplikasi terbuka) ----
  const elevOffsetRef = useRef(0);
  const handleCalibrateElevation = () => {
    if (!currentPos) {
      showToast('Posisi GPS belum tersedia.');
      return;
    }
    const input = window.prompt(
      'Masukkan tinggi sebenarnya saat ini (mdpl):',
      String(Math.round(currentPos.ele ?? 0))
    );
    if (input === null) return;
    const target = parseFloat(String(input).replace(',', '.'));
    if (!Number.isFinite(target)) {
      showToast('Angka tinggi tidak valid.');
      return;
    }
    elevOffsetRef.current += target - (currentPos.ele ?? 0);
    setCurrentPos((p) => (p ? { ...p, ele: target } : p));
    showToast(`Tinggi dikalibrasi ke ${Math.round(target)} mdpl.`);
  };

  '''
swap("// Pemrosesan pembaruan titik GPS dari chip perangkat", BLOCK + "// Pemrosesan pembaruan titik GPS dari chip perangkat")

# terapkan offset tinggi pada tiap titik GPS baru
swap("(fix, isRecordingNow) => {",
     "(rawFix, isRecordingNow) => {\n"
     "      const fix = elevOffsetRef.current\n"
     "        ? { ...rawFix, ele: (rawFix.ele ?? 0) + elevOffsetRef.current }\n"
     "        : rawFix;")

# ---------- 5. Kompas: haluskan getaran arah ----------
swap("const handleOrientation = (event) => {",
     "let smoothHeading = null;\n    const handleOrientation = (event) => {")
swap("setHeading(compassHeading);",
     "if (smoothHeading === null) {\n"
     "          smoothHeading = compassHeading;\n"
     "        } else {\n"
     "          const diff = ((compassHeading - smoothHeading + 540) % 360) - 180;\n"
     "          smoothHeading = (smoothHeading + diff * 0.2 + 360) % 360;\n"
     "        }\n"
     "        setHeading(smoothHeading);")

# ---------- 6. Antarmuka ----------
# 6a. Tombol layar menyala di header
swap('<div className="flex items-center gap-1.5 shrink-0">',
'''<div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setKeepAwakeOn((v) => !v)}
                aria-label="Layar tetap menyala saat merekam"
                className={`px-2 py-1.5 rounded border text-[10px] font-bold transition-colors ${
                  keepAwakeOn
                    ? 'bg-[#EA580C] border-[#EA580C] text-white'
                    : isDark
                    ? 'border-[#252A34] text-[#9CA3AF]'
                    : 'border-[#D6D9DF] text-[#585F6B]'
                }`}
              >
                Layar {keepAwakeOn ? 'Nyala' : 'Hemat'}
              </button>''')

# 6b. Kalibrasi tinggi
rswap(r"\+\{telemetry\.totalAscent\} m tanjakan\s*</div>",
'''+{telemetry.totalAscent} m tanjakan
                  </div>
                  <button
                    type="button"
                    onClick={handleCalibrateElevation}
                    className={`mt-1.5 text-[10px] font-bold underline ${
                      isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                    }`}
                  >
                    Kalibrasi tinggi
                  </button>''', 'kalibrasi tinggi')

# 6c. Nama waypoint bisa diketuk untuk diubah
swap('<div className="font-semibold truncate">{w.name}</div>',
     '<button\n'
     '                                type="button"\n'
     '                                onClick={() => handleRenameWaypoint(w.id)}\n'
     '                                className="font-semibold truncate text-left block max-w-full"\n'
     '                              >\n'
     '                                {w.name}\n'
     '                              </button>')

# 6d. Tombol hapus waypoint
rswap(r"\{Math\.round\(w\.ele \?\? 0\)\} mdpl\s*</span>",
'''{Math.round(w.ele ?? 0)} mdpl
                          </span>
                          <button
                            type="button"
                            aria-label="Hapus waypoint"
                            onClick={() => handleDeleteWaypoint(w.id)}
                            className={`p-1 rounded border shrink-0 ${
                              pendingWptDelete === w.id
                                ? 'bg-[#D97706] border-[#D97706] text-white'
                                : isDark
                                ? 'border-[#252A34] text-[#9CA3AF]'
                                : 'border-[#D6D9DF] text-[#585F6B]'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>''', 'hapus waypoint')

# 6e. Buang rekaman di lembar Selesai
rswap(r"Simpan ke Riwayat\s*</button>\s*</div>",
'''Simpan ke Riwayat
                </button>
              </div>
              <button
                type="button"
                onClick={handleDiscardSession}
                className="w-full mt-2.5 py-2 text-xs font-semibold text-[#D97706] underline"
              >
                {confirmDiscard ? 'Ketuk lagi untuk membuang rekaman' : 'Buang rekaman tanpa menyimpan'}
              </button>''', 'buang rekaman')

app.write_text(code, encoding='utf-8')
print('Perbaikan lapangan terpasang')
