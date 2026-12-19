import pathlib, re, sys

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

for need in ("const gestureRef = useRef(null);", "const handleStartGuide = () => {",
             "const [guideActive, setGuideActive] = useState(false);"):
    if need not in code:
        sys.exit('Jalankan navigasi.py lebih dulu (penanda hilang: ' + need + ')')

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

# =====================================================================
# A. Fungsi penanda berbentuk balon (gaya Google Maps)
# =====================================================================
CALLOUT = r'''function drawCallouts(ctx, pts, toMeters, worldToScreen, width, height) {
  ctx.save();
  ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const w of pts || []) {
    const m = toMeters(w.lat, w.lon);
    const { sx, sy } = worldToScreen(m.x, m.y);
    if (sx < -80 || sx > width + 80 || sy < -50 || sy > height + 50) continue;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#2B2BF0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const name = w.name.length > 22 ? `${w.name.slice(0, 21)}…` : w.name;
    const bw = ctx.measureText(name).width + 20;
    const bh = 26;
    const bx = Math.min(Math.max(sx - bw / 2, 4), width - bw - 4);
    const by = sy - 16 - bh;
    const r = 8;
    ctx.beginPath();
    ctx.moveTo(bx + r, by);
    ctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
    ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
    ctx.arcTo(bx, by + bh, bx, by, r);
    ctx.arcTo(bx, by, bx + bw, by, r);
    ctx.closePath();
    ctx.moveTo(sx - 7, by + bh - 1);
    ctx.lineTo(sx, sy - 8);
    ctx.lineTo(sx + 7, by + bh - 1);
    ctx.fillStyle = '#2B2BF0';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(name, bx + 10, by + bh / 2 + 0.5);
  }
  ctx.restore();
}

'''
swap("function TrailCanvas({", CALLOUT + "function TrailCanvas({")

# =====================================================================
# B. TrailCanvas: state gaya Gmaps, ikuti posisi, tombol lokasi saya
# =====================================================================
rswap(r"onStopGuide,\s*\}\) \{", "onStopGuide,\n  viewStyle,\n}) {", 'props viewStyle')

swap("setManualScale(1);",
     "setManualScale(viewStyle === 'gmaps' ? 1.6 : 1);\n    setGmapsView(viewStyle === 'gmaps');")

swap("const gestureRef = useRef(null);",
r'''const gestureRef = useRef(null);
  const [gmapsView, setGmapsView] = useState(false);
  const [follow, setFollow] = useState(false);
  const freeCenterRef = useRef(null);
  const viewRef = useRef(null);
  const tiltOn = gmapsView && navMode;
  const pivotY = tiltOn ? 0.72 : 0.6;

  // Peta mengikuti posisi saat layar penuh navigasi; berhenti mengikuti bila digeser
  useEffect(() => {
    freeCenterRef.current = null;
    setFollow(navMode);
  }, [navMode]);

  // Tombol "lokasi saya": kembali ke posisi sekarang dan ikuti lagi
  const handleLocate = () => {
    if (!currentPos) return;
    freeCenterRef.current = null;
    setFollow(true);
    setAutoFit(false);
    setPanOffset({ x: 0, y: 0 });
    setManualScale((s) => Math.min(Math.max(s, 0.8), 25));
  };''')

rswap(r"const handleResetFit = \(\) => \{\s*setAutoFit\(true\);\s*setPanOffset\(\{ x: 0, y: 0 \}\);\s*\};",
"const handleResetFit = () => {\n    freeCenterRef.current = null;\n    setFollow(false);\n    setAutoFit(true);\n    setPanOffset({ x: 0, y: 0 });\n  };", 'reset fit')

# geser 1 jari: lepas dari mode ikuti tanpa lompatan tampilan
rswap(r"setPanOffset\(\{\s*x: dragRef\.current\.initPanX \+ dx,\s*y: dragRef\.current\.initPanY \+ dy,\s*\}\);",
r"""if (!freeCenterRef.current) {
        const v = viewRef.current;
        if (v) {
          freeCenterRef.current = v.screenToWorld(v.width / 2, v.height * v.pivotY);
          dragRef.current.initPanX = 0;
          dragRef.current.initPanY = 0;
        }
        setFollow(false);
      }
      setPanOffset({
        x: dragRef.current.initPanX + dx,
        y: dragRef.current.initPanY + dy,
      });""", 'geser peta')

# pusat tampilan: ikuti posisi / pusat bebas
swap("pan: panOffset, nav: navMode }));",
r"""pan: panOffset, nav: follow, pivotY }));
    if (!follow && freeCenterRef.current) {
      worldCenterX = freeCenterRef.current.x;
      worldCenterY = freeCenterRef.current.y;
      centerX = width / 2 + panOffset.x;
      centerY = height * pivotY + panOffset.y;
      scale = manualScale;
    }""")

# proyeksi dengan kemiringan (perspektif)
rswap(r"const rot = toRad\(-mapBearing\);[\s\S]*?y: worldCenterY \+ \(-dx \* sinR \+ dy \* cosR\) / scale,\s*\};\s*\};",
r"""const rot = toRad(-mapBearing);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const TILT = tiltOn ? toRad(48) : 0;
    const PERSP = 1000;
    const cosT = Math.cos(TILT);
    const sinT = Math.sin(TILT);
    const worldToScreen = (wx, wy) => {
      const dx = (wx - worldCenterX) * scale;
      const dy = (wy - worldCenterY) * scale;
      const u = dx * cosR - dy * sinR;
      let v = dx * sinR + dy * cosR;
      if (!tiltOn) return { sx: centerX + u, sy: centerY + v, s: 1 };
      if (v > 700) v = 700;
      const k = PERSP / (PERSP - v * sinT);
      return { sx: centerX + u * k, sy: centerY + v * cosT * k, s: k };
    };
    const screenToWorld = (sx, sy) => {
      let u = sx - centerX;
      let v = sy - centerY;
      if (tiltOn) {
        const vv = Math.max(v, -PERSP / Math.tan(TILT) + 40);
        const vFlat = (vv * PERSP) / (PERSP * cosT + vv * sinT);
        const k = PERSP / (PERSP - vFlat * sinT);
        u /= k;
        v = vFlat;
      }
      return {
        x: worldCenterX + (u * cosR + v * sinR) / scale,
        y: worldCenterY + (-u * sinR + v * cosR) / scale,
      };
    };
    viewRef.current = { screenToWorld, width, height, pivotY };""", 'proyeksi miring')

swap("drawMap(ctx, anchor, worldToScreen, scale, width, height, screenToWorld);",
     "drawMap(ctx, anchor, worldToScreen, scale, width, height, screenToWorld, tiltOn ? 4 : 1);")
swap("navMode, mapBearing, guide]);", "navMode, mapBearing, guide, gmapsView, follow]);")

# jalur tebal bergaya Google Maps (bingkai gelap + isi biru), lebar mengikuti perspektif
THICK = r'''// Gaya Gmaps: jalur tebal dengan bingkai gelap, bagian terlewati abu-abu
      if (gmapsView) {
        const pr = referenceRoute.points.map((p) => {
          const m = toMeters(p.lat, p.lon);
          return worldToScreen(m.x, m.y);
        });
        const passedIdx = guide && !guide.waiting ? guide.segIndex : -1;
        const visible = (a, b) =>
          !(
            (a.sx < -40 && b.sx < -40) ||
            (a.sx > width + 40 && b.sx > width + 40) ||
            (a.sy < -40 && b.sy < -40) ||
            (a.sy > height + 40 && b.sy > height + 40)
          );
        const widthOf = (a, b) => 12 * Math.min(Math.max((a.s + b.s) / 2, 0.4), 2.4);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 1; i < pr.length; i++) {
            if (!visible(pr[i - 1], pr[i])) continue;
            const passed = i - 1 <= passedIdx;
            ctx.strokeStyle =
              pass === 0 ? (passed ? '#6B7280' : '#0E0E5C') : passed ? '#B8BCC6' : '#2B2BF0';
            ctx.lineWidth = widthOf(pr[i - 1], pr[i]) + (pass === 0 ? 5 : 0);
            ctx.beginPath();
            ctx.moveTo(pr[i - 1].sx, pr[i - 1].sy);
            ctx.lineTo(pr[i].sx, pr[i].sy);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      '''
swap("// Bagian terlewati, panah arah rute, dan titik tujuan",
     THICK + "// Bagian terlewati, panah arah rute, dan titik tujuan")

swap("drawRefPoints(ctx, referenceRoute.waypoints, toMeters, worldToScreen);",
     "if (gmapsView) {\n        drawCallouts(ctx, referenceRoute.waypoints, toMeters, worldToScreen, width, height);\n      } else {\n        drawRefPoints(ctx, referenceRoute.waypoints, toMeters, worldToScreen);\n      }")

# penanda posisi lebih besar + bayangan pada gaya Gmaps
swap("ctx.rotate(toRad((heading || 0) - mapBearing));",
     "ctx.rotate(toRad((heading || 0) - mapBearing));\n"
     "      if (gmapsView) {\n"
     "        ctx.scale(1.5, 1.5);\n"
     "        ctx.shadowColor = 'rgba(0,0,0,0.4)';\n"
     "        ctx.shadowBlur = 8;\n"
     "        ctx.shadowOffsetY = 4;\n"
     "      }")

# tombol gaya peta + tombol lokasi saya
STYLE_BTN = r'''{/* Gaya Peta */}
      <button
        type="button"
        onClick={() => setGmapsView((v) => !v)}
        className={`absolute top-[80px] left-2.5 px-2 py-1.5 rounded border text-[10px] font-bold ${
          gmapsView
            ? 'bg-[#2B2BF0] border-[#2B2BF0] text-white'
            : 'bg-white border-[#D6D9DF] text-[#111318]'
        }`}
      >
        {gmapsView ? 'Gaya Gmaps' : 'Gaya Biasa'}
      </button>

      '''
swap("{/* Mode Arah Peta */}", STYLE_BTN + "{/* Mode Arah Peta */}")

LOCATE_BTN = r'''{/* Lokasi Saya */}
      <button
        type="button"
        aria-label="Ke lokasi saya"
        onClick={handleLocate}
        disabled={!currentPos}
        className={`absolute right-2.5 ${
          navMode ? 'bottom-[104px]' : 'bottom-9'
        } w-11 h-11 rounded-xl bg-white shadow-md border border-[#E5E7EB] flex items-center justify-center ${
          currentPos ? '' : 'opacity-50'
        }`}
      >
        <span
          className={`w-7 h-7 rounded-full flex items-center justify-center ${
            follow ? 'bg-[#BFD3FA]' : 'bg-[#DCE6FB]'
          }`}
        >
          <span className="w-3.5 h-3.5 rounded-full bg-[#1A73E8] border-2 border-white shadow" />
        </span>
      </button>

      '''
swap("{/* Kontrol Zoom & Auto-Fit di Pojok Kanan Atas Kanvas */}",
     LOCATE_BTN + "{/* Kontrol Zoom & Auto-Fit di Pojok Kanan Atas Kanvas */}")

# =====================================================================
# C. App: pilihan arah (pergi/pulang) dan tampilan sebelum mulai
# =====================================================================
swap("const [guideActive, setGuideActive] = useState(false);",
r'''const [guideActive, setGuideActive] = useState(false);
  const [showGuideSheet, setShowGuideSheet] = useState(false);
  const [guideReverse, setGuideReverse] = useState(false);
  const [guideStyle, setGuideStyle] = useState(() => {
    try {
      return localStorage.getItem('jejakgps_guidestyle_v1') === 'gmaps' ? 'gmaps' : 'standard';
    } catch {
      return 'standard';
    }
  });''')

swap("const routeInfo = useMemo(() => buildRouteInfo(referenceRoute?.points), [referenceRoute]);",
r'''const displayRoute = useMemo(() => {
    if (!referenceRoute) return null;
    if (guideActive && guideReverse) {
      return { ...referenceRoute, points: [...(referenceRoute.points || [])].reverse() };
    }
    return referenceRoute;
  }, [referenceRoute, guideActive, guideReverse]);
  const routeInfo = useMemo(() => buildRouteInfo(displayRoute?.points), [displayRoute]);''')

swap("const handleStartGuide = () => {",
r'''const handleOpenGuideSheet = () => {
    const pts = referenceRoute?.points || [];
    if (pts.length < 2) {
      showToast('Rute panduan ini tidak memiliki jalur untuk diikuti.');
      return;
    }
    if (currentPos) {
      const dStart = haversineDistance(currentPos.lat, currentPos.lon, pts[0].lat, pts[0].lon);
      const last = pts[pts.length - 1];
      const dEnd = haversineDistance(currentPos.lat, currentPos.lon, last.lat, last.lon);
      setGuideReverse(dEnd < dStart);
    }
    setShowGuideSheet(true);
  };

  const handleStartGuide = () => {''')

rswap(r"setGuideActive\(true\);\s*setActiveTab\('tracker'\);",
r"""setGuideActive(true);
    setShowGuideSheet(false);
    try {
      localStorage.setItem('jejakgps_guidestyle_v1', guideStyle);
    } catch {
      // Abaikan
    }
    setActiveTab('tracker');""", 'mulai navigasi')

swap("onClick={handleStartGuide}", "onClick={handleOpenGuideSheet}")

SHEET = r'''{showGuideSheet && (
          <div className="fixed inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center p-3">
            <div
              className={`w-full max-w-md rounded-lg border p-4 ${
                isDark
                  ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
                  : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-sm font-extrabold">Mulai Navigasi Rute</h3>
                <button type="button" onClick={() => setShowGuideSheet(false)} className="p-1 rounded hover:opacity-75">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className={`text-xs mb-3 ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>
                {referenceRoute?.name} • {formatDistance(referenceRoute?.totalDistance || 0)}
              </p>

              <div className={`text-[11px] font-semibold mb-1.5 ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>
                Arah perjalanan
              </div>
              <div className="grid grid-cols-2 gap-2 mb-3">
                {[
                  { rev: false, title: 'Pergi', desc: 'Sesuai arah rekaman' },
                  { rev: true, title: 'Pulang', desc: 'Kebalikan arah rekaman' },
                ].map((o) => (
                  <button
                    key={o.title}
                    type="button"
                    onClick={() => setGuideReverse(o.rev)}
                    className={`p-2.5 rounded border text-left ${
                      guideReverse === o.rev
                        ? 'bg-[#1A73E8] border-[#1A73E8] text-white'
                        : isDark
                        ? 'bg-[#0C0E11] border-[#252A34]'
                        : 'bg-[#F5F5F2] border-[#D6D9DF]'
                    }`}
                  >
                    <div className="text-xs font-bold">{o.title}</div>
                    <div className="text-[10px] opacity-80">{o.desc}</div>
                  </button>
                ))}
              </div>

              <div className={`text-[11px] font-semibold mb-1.5 ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>
                Tampilan peta
              </div>
              <div className="grid grid-cols-2 gap-2 mb-4">
                {[
                  { id: 'standard', title: 'Biasa', desc: 'Datar, seperti sekarang' },
                  { id: 'gmaps', title: 'Gaya Gmaps', desc: 'Miring 3D, jalur tebal' },
                ].map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setGuideStyle(o.id)}
                    className={`p-2.5 rounded border text-left ${
                      guideStyle === o.id
                        ? 'bg-[#1A73E8] border-[#1A73E8] text-white'
                        : isDark
                        ? 'bg-[#0C0E11] border-[#252A34]'
                        : 'bg-[#F5F5F2] border-[#D6D9DF]'
                    }`}
                  >
                    <div className="text-xs font-bold">{o.title}</div>
                    <div className="text-[10px] opacity-80">{o.desc}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowGuideSheet(false)}
                  className={`py-2.5 px-3 rounded border text-xs font-bold ${
                    isDark ? 'border-[#252A34] text-[#9CA3AF]' : 'border-[#D6D9DF] text-[#585F6B]'
                  }`}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleStartGuide}
                  className="py-2.5 px-3 rounded bg-[#1A73E8] hover:bg-[#1558B0] text-white text-xs font-bold"
                >
                  Mulai
                </button>
              </div>
            </div>
          </div>
        )}

        '''
swap("{showFinishSheet && (", SHEET + "{showFinishSheet && (")

# tampilkan rute yang sudah dibalik + gaya pilihan pada peta
code, n = re.subn(r"(<TrailCanvas[\s\S]*?)referenceRoute=\{referenceRoute\}",
                  lambda m: m.group(1) + "referenceRoute={displayRoute}", code, count=1)
if n != 1:
    sys.exit('Penanda referenceRoute di TrailCanvas tidak ditemukan')
swap("onStopGuide={handleStopGuide}", "onStopGuide={handleStopGuide}\n                viewStyle={guideStyle}")

# Pemilih file .gpx: Android tidak mengenali ekstensi .gpx pada filter 'accept' sehingga berkas tampak abu-abu.
# Filter dibuka; isi berkas tetap divalidasi saat dibaca.
swap('accept=".gpx,application/gpx+xml,text/xml"', 'accept="*/*"')

app.write_text(code, encoding='utf-8')
print('Gaya Gmaps, arah pulang, dan tombol lokasi terpasang')
