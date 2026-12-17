import pathlib, re, sys

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

for need in ("const [dismissed, setDismissed] = useState(false);", "const isRecording = recordStatus === 'recording';",
             "const [keepAwakeOn, setKeepAwakeOn]"):
    if need not in code:
        sys.exit('Jalankan unduh.py, bg.py, rapi.py, lapangan.py lebih dulu (penanda hilang: ' + need + ')')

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

code = "import { buildRouteInfo, matchRoute } from './navrute.js';\n" + code

# =====================================================================
# A. TrailCanvas: props, mode navigasi, putar peta
# =====================================================================
rswap(r"onPause,\s*\}\) \{", "onPause,\n  guideActive,\n  guide,\n  onStopGuide,\n}) {", 'props TrailCanvas')
swap("const navMode = recordStatus === 'recording' && !dismissed;",
     "const navMode = (recordStatus === 'recording' || guideActive) && !dismissed;")
rswap(r"if \(recordStatus !== 'recording'\) setDismissed\(false\);\s*\}, \[recordStatus\]\);",
r"""if (recordStatus !== 'recording' && !guideActive) setDismissed(false);
  }, [recordStatus, guideActive]);

  // Arah peta: 'north' (utara di atas) | 'heading' (arah hadap di atas) | 'manual' (diputar 2 jari)
  const [bearingMode, setBearingMode] = useState('north');
  const [manualBearing, setManualBearing] = useState(0);
  const mapBearing =
    bearingMode === 'north' ? 0 : bearingMode === 'heading' ? heading || 0 : manualBearing;
  const lastScaleRef = useRef(1.2);
  const gestureRef = useRef(null);

  // Saat navigasi rute dimulai: peta mengikuti arah hadap dan zoom ke jalur sekitar
  useEffect(() => {
    if (!guideActive) return;
    setBearingMode('heading');
    setAutoFit(false);
    setManualScale(1);
    setPanOffset({ x: 0, y: 0 });
    setDismissed(false);
  }, [guideActive]);""", 'efek dismissed')

# gestur: geser 1 jari, putar & cubit 2 jari
rswap(r"// Event handler sentuh & mouse untuk menggeser \(pan\) kanvas[\s\S]*?const handlePointerUp = \(\) => \{\s*dragRef\.current\.dragging = false;\s*\};",
r"""// Event handler sentuh & mouse: geser 1 jari, putar dan cubit-zoom 2 jari
  const touchInfo = (e) => {
    const a = e.touches[0];
    const b = e.touches[1];
    return {
      dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
      angle: (Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180) / Math.PI,
    };
  };

  const handlePointerDown = (e) => {
    if (e.touches && e.touches.length >= 2) {
      gestureRef.current = { ...touchInfo(e), bearing: mapBearing, scale: lastScaleRef.current };
      dragRef.current.dragging = false;
      return;
    }
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    dragRef.current = {
      dragging: true,
      startX: clientX,
      startY: clientY,
      initPanX: panOffset.x,
      initPanY: panOffset.y,
    };
  };

  const handlePointerMove = (e) => {
    if (e.touches && e.touches.length >= 2 && gestureRef.current) {
      const g = gestureRef.current;
      const t = touchInfo(e);
      const delta = ((t.angle - g.angle + 540) % 360) - 180;
      setBearingMode('manual');
      setManualBearing((((g.bearing - delta) % 360) + 360) % 360);
      setAutoFit(false);
      setManualScale(Math.min(Math.max(g.scale * (t.dist / Math.max(g.dist, 1)), 0.05), 25));
      return;
    }
    if (!dragRef.current.dragging) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const dx = clientX - dragRef.current.startX;
    const dy = clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      setAutoFit(false);
      setPanOffset({
        x: dragRef.current.initPanX + dx,
        y: dragRef.current.initPanY + dy,
      });
    }
  };

  const handlePointerUp = () => {
    dragRef.current.dragging = false;
    gestureRef.current = null;
  };""", 'gestur sentuh')

# fit otomatis lebih longgar saat peta diputar
swap("scale = Math.min(scaleX, scaleY, 4.5);",
     "scale = Math.min(scaleX, scaleY, 4.5) * (mapBearing === 0 ? 1 : 0.72);")

# proyeksi dunia -> layar dengan rotasi
rswap(r"const worldToScreen = \(wx, wy\) => \(\{\s*sx: centerX \+ \(wx - worldCenterX\) \* scale,\s*sy: centerY \+ \(wy - worldCenterY\) \* scale,\s*\}\);",
r"""lastScaleRef.current = scale;
    const rot = toRad(-mapBearing);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const worldToScreen = (wx, wy) => {
      const dx = (wx - worldCenterX) * scale;
      const dy = (wy - worldCenterY) * scale;
      return { sx: centerX + dx * cosR - dy * sinR, sy: centerY + dx * sinR + dy * cosR };
    };
    const screenToWorld = (sx, sy) => {
      const dx = sx - centerX;
      const dy = sy - centerY;
      return {
        x: worldCenterX + (dx * cosR + dy * sinR) / scale,
        y: worldCenterY + (-dx * sinR + dy * cosR) / scale,
      };
    };""", 'worldToScreen')

# grid ikut berputar
rswap(r"const originScreen = worldToScreen\(0, 0\);[\s\S]*?ctx\.moveTo\(0, y\);\s*ctx\.lineTo\(width, y\);\s*ctx\.stroke\(\);\s*\}",
r"""{
      const corners = [
        screenToWorld(0, 0),
        screenToWorld(width, 0),
        screenToWorld(0, height),
        screenToWorld(width, height),
      ];
      const minWX = Math.min(...corners.map((c) => c.x));
      const maxWX = Math.max(...corners.map((c) => c.x));
      const minWY = Math.min(...corners.map((c) => c.y));
      const maxWY = Math.max(...corners.map((c) => c.y));
      ctx.lineWidth = 1;
      for (let gx = Math.floor(minWX / gridStepMeters) * gridStepMeters; gx <= maxWX; gx += gridStepMeters) {
        const idx = Math.round(gx / gridStepMeters);
        ctx.strokeStyle = idx % 2 === 0 ? gridMajorColor : gridMinorColor;
        const p1 = worldToScreen(gx, minWY);
        const p2 = worldToScreen(gx, maxWY);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
      for (let gy = Math.floor(minWY / gridStepMeters) * gridStepMeters; gy <= maxWY; gy += gridStepMeters) {
        const idx = Math.round(gy / gridStepMeters);
        ctx.strokeStyle = idx % 2 === 0 ? gridMajorColor : gridMinorColor;
        const p1 = worldToScreen(minWX, gy);
        const p2 = worldToScreen(maxWX, gy);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
    }""", 'grid')

swap("drawMap(ctx, anchor, worldToScreen, scale, width, height);",
     "drawMap(ctx, anchor, worldToScreen, scale, width, height, screenToWorld);")
swap("ctx.rotate(toRad(heading || 0));", "ctx.rotate(toRad((heading || 0) - mapBearing));")

# penunjuk utara ikut berputar
rswap(r"ctx\.fillStyle = trackColor;\s*ctx\.beginPath\(\);\s*ctx\.moveTo\(24, 14\);\s*ctx\.lineTo\(28, 22\);\s*ctx\.lineTo\(20, 22\);\s*ctx\.closePath\(\);\s*ctx\.fill\(\);",
r"""ctx.save();
    ctx.translate(24, 24);
    ctx.rotate(toRad(-mapBearing));
    ctx.translate(-24, -24);
    ctx.fillStyle = trackColor;
    ctx.beginPath();
    ctx.moveTo(24, 14);
    ctx.lineTo(28, 22);
    ctx.lineTo(20, 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();""", 'penunjuk utara')

swap("}, [theme, points, waypoints, currentPos, heading, referenceRoute, autoFit, manualScale, panOffset, navMode]);",
     "}, [theme, points, waypoints, currentPos, heading, referenceRoute, autoFit, manualScale, panOffset, navMode, mapBearing, guide]);")

# =====================================================================
# B. Rute panduan: bagian terlewati, panah arah, tujuan, garis kembali ke jalur
# =====================================================================
ROUTE_DRAW = r'''// Bagian terlewati, panah arah rute, dan titik tujuan
      {
        const rp = referenceRoute.points;
        const proj = rp.map((p) => {
          const m = toMeters(p.lat, p.lon);
          return worldToScreen(m.x, m.y);
        });
        if (guide && !guide.waiting) {
          const nm = toMeters(guide.nearest.lat, guide.nearest.lon);
          const ns = worldToScreen(nm.x, nm.y);
          ctx.save();
          ctx.strokeStyle = '#9CA3AF';
          ctx.lineWidth = 5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          for (let i = 0; i <= guide.segIndex && i < proj.length; i++) {
            if (i === 0) ctx.moveTo(proj[i].sx, proj[i].sy);
            else ctx.lineTo(proj[i].sx, proj[i].sy);
          }
          ctx.lineTo(ns.sx, ns.sy);
          ctx.stroke();
          ctx.restore();

          if (currentPos && guide.offRoute > guide.threshold) {
            const cm = toMeters(currentPos.lat, currentPos.lon);
            const cs = worldToScreen(cm.x, cm.y);
            ctx.save();
            ctx.strokeStyle = '#D97706';
            ctx.lineWidth = 3;
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.moveTo(cs.sx, cs.sy);
            ctx.lineTo(ns.sx, ns.sy);
            ctx.stroke();
            ctx.restore();
          }
        }

        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        let travelled = 0;
        let nextMark = 55;
        let drawn = 0;
        let guard = 0;
        for (let i = 1; i < proj.length && drawn < 800 && guard < 20000; i++) {
          const a = proj[i - 1];
          const b = proj[i];
          const seg = Math.hypot(b.sx - a.sx, b.sy - a.sy);
          if (seg < 0.01) continue;
          const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
          while (nextMark <= travelled + seg && drawn < 800 && guard < 20000) {
            guard++;
            const f = (nextMark - travelled) / seg;
            const x = a.sx + (b.sx - a.sx) * f;
            const y = a.sy + (b.sy - a.sy) * f;
            if (x > -20 && x < width + 20 && y > -20 && y < height + 20) {
              ctx.save();
              ctx.translate(x, y);
              ctx.rotate(ang);
              ctx.beginPath();
              ctx.moveTo(4.5, 0);
              ctx.lineTo(-3, -3.6);
              ctx.lineTo(-3, 3.6);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
              drawn++;
            }
            nextMark += 110;
          }
          travelled += seg;
        }
        ctx.restore();

        const endS = proj[proj.length - 1];
        ctx.save();
        ctx.fillStyle = '#DC2626';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(endS.sx, endS.sy, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '700 11px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const endLabel = 'TUJUAN';
        const endW = ctx.measureText(endLabel).width;
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(endS.sx + 12, endS.sy - 9, endW + 8, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(endLabel, endS.sx + 16, endS.sy);
        ctx.restore();
      }

      '''
swap("drawRefPoints(ctx, referenceRoute.waypoints, toMeters, worldToScreen);",
     ROUTE_DRAW + "drawRefPoints(ctx, referenceRoute.waypoints, toMeters, worldToScreen);")

# =====================================================================
# C. TrailCanvas: tombol arah peta + bilah navigasi rute
# =====================================================================
BEARING_BTN = r'''{/* Mode Arah Peta */}
      <button
        type="button"
        onClick={() => {
          if (bearingMode === 'north') setBearingMode('heading');
          else {
            setBearingMode('north');
            setManualBearing(0);
          }
        }}
        className={`absolute top-[46px] left-2.5 px-2 py-1.5 rounded border text-[10px] font-bold ${
          bearingMode === 'north'
            ? 'bg-white border-[#D6D9DF] text-[#111318]'
            : 'bg-[#EA580C] border-[#EA580C] text-white'
        }`}
      >
        {bearingMode === 'north' ? 'Utara ↑' : bearingMode === 'heading' ? 'Ikuti arah' : 'Putar manual'}
      </button>

      '''
swap("{/* Pemilih Jenis Peta */}", BEARING_BTN + "{/* Pemilih Jenis Peta */}")

GUIDE_BAR = r'''{/* Bilah Navigasi Rute Panduan */}
      {navMode && guideActive && (
        <div
          className={`absolute left-0 right-0 bottom-0 h-[88px] flex items-center gap-3 px-4 ${
            isDark ? 'bg-[#14171D] text-[#F3F4F6]' : 'bg-white text-[#111318]'
          }`}
        >
          <div className="flex-1 min-w-0">
            {guide && !guide.waiting ? (
              <>
                <div className="font-extrabold text-xl tabular-nums truncate">
                  {guide.arrived
                    ? 'Tiba di tujuan'
                    : `${formatDistance(guide.remaining)} • ${formatDuration(guide.etaSeconds)}`}
                </div>
                <div
                  className={`text-xs font-bold truncate ${
                    guide.offRoute > guide.threshold ? 'text-[#D97706]' : 'text-[#059669]'
                  }`}
                >
                  {guide.offRoute > guide.threshold
                    ? `Keluar jalur ${Math.round(guide.offRoute)} m, jalur ada di arah ${getCardinalDirection(guide.bearingToRoute)}`
                    : 'Di jalur'}
                </div>
              </>
            ) : (
              <div className="font-bold text-sm">Menunggu sinyal GPS...</div>
            )}
          </div>
          <button
            type="button"
            onClick={onStopGuide}
            className="px-3 py-3 rounded-lg border-2 border-[#D97706] text-[#D97706] font-bold text-[13px]"
          >
            Selesai
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="px-3 py-3 rounded-lg bg-[#EA580C] text-white font-bold text-[13px]"
          >
            Perkecil
          </button>
        </div>
      )}

      '''
swap("{/* Bilah Navigasi Layar Penuh saat Merekam */}",
     GUIDE_BAR + "{/* Bilah Navigasi Layar Penuh saat Merekam */}")
rswap(r"\{navMode && \(\s*<div\s*className=\{`absolute left-0 right-0 bottom-0 h-\[88px\]",
      "{navMode && !guideActive && (\n        <div\n          className={`absolute left-0 right-0 bottom-0 h-[88px]", 'bilah rekam')
swap("{recordStatus === 'recording' && !navMode && (",
     "{(recordStatus === 'recording' || guideActive) && !navMode && (")

# =====================================================================
# D. App: status navigasi, pencocokan rute, notifikasi, tombol
# =====================================================================
swap("const [referenceRoute, setReferenceRoute] = useState(null);",
     "const [referenceRoute, setReferenceRoute] = useState(null);\n"
     "  const [guideActive, setGuideActive] = useState(false);")

# GPS background & layar menyala juga aktif selama navigasi rute
swap("const isRecording = recordStatus === 'recording';",
     "const isRecording = recordStatus === 'recording' || guideActive;")
swap("if (!Capacitor.isNativePlatform() || recordStatus !== 'recording' || !keepAwakeOn) return undefined;",
     "if (!Capacitor.isNativePlatform() || (recordStatus !== 'recording' && !guideActive) || !keepAwakeOn) return undefined;")
swap("}, [recordStatus, keepAwakeOn]);", "}, [recordStatus, guideActive, keepAwakeOn]);")

GUIDE_LOGIC = r'''// ---- Navigasi rute panduan (tanpa merekam jalur baru) ----
  const routeInfo = useMemo(() => buildRouteInfo(referenceRoute?.points), [referenceRoute]);
  const lastAlongRef = useRef(null);
  const guideStartRef = useRef(null);
  const arrivedNotifiedRef = useRef(false);
  const offNotifiedRef = useRef(false);

  const guide = useMemo(() => {
    if (!guideActive || !routeInfo) return null;
    if (!currentPos) return { waiting: true };
    const m = matchRoute(routeInfo, currentPos, lastAlongRef.current);
    lastAlongRef.current = m.along;
    if (!guideStartRef.current) guideStartRef.current = { t: Date.now(), along: m.along };
    const remaining = Math.max(routeInfo.total - m.along, 0);
    const threshold = Math.max(30, (currentPos.accuracy || 10) * 1.5);
    const elapsed = (Date.now() - guideStartRef.current.t) / 1000;
    const moved = m.along - guideStartRef.current.along;
    let speed = 0.83; // asumsi awal 3 km/jam
    if (elapsed > 45 && moved > 30) speed = Math.min(Math.max(moved / elapsed, 0.3), 2.5);
    return {
      waiting: false,
      segIndex: m.i,
      nearest: { lat: m.lat, lon: m.lon },
      along: m.along,
      remaining,
      total: routeInfo.total,
      progress: routeInfo.total > 0 ? m.along / routeInfo.total : 0,
      offRoute: m.offRoute,
      threshold,
      etaSeconds: remaining / speed,
      arrived: remaining < 25,
      bearingToRoute: calculateBearing(currentPos.lat, currentPos.lon, m.lat, m.lon),
    };
  }, [guideActive, routeInfo, currentPos]);

  useEffect(() => {
    if (!referenceRoute) setGuideActive(false);
  }, [referenceRoute]);

  useEffect(() => {
    if (!guide || guide.waiting) return;
    if (guide.arrived && !arrivedNotifiedRef.current) {
      arrivedNotifiedRef.current = true;
      showToast('Anda telah tiba di tujuan.');
      try {
        navigator.vibrate?.([300, 150, 300]);
      } catch {
        // Abaikan
      }
    }
    const isOff = guide.offRoute > guide.threshold;
    if (isOff && !offNotifiedRef.current) {
      offNotifiedRef.current = true;
      showToast('Anda keluar dari jalur. Kembali ke garis biru.');
      try {
        navigator.vibrate?.(400);
      } catch {
        // Abaikan
      }
    }
    if (!isOff && offNotifiedRef.current && guide.offRoute < guide.threshold * 0.6) {
      offNotifiedRef.current = false;
    }
  }, [guide, showToast]);

  const handleStartGuide = () => {
    if (!referenceRoute || (referenceRoute.points || []).length < 2) {
      showToast('Rute panduan ini tidak memiliki jalur untuk diikuti.');
      return;
    }
    lastAlongRef.current = null;
    guideStartRef.current = null;
    arrivedNotifiedRef.current = false;
    offNotifiedRef.current = false;
    setGuideActive(true);
    setActiveTab('tracker');
    showToast('Navigasi dimulai. Ikuti garis biru.');
  };

  const handleStopGuide = () => {
    setGuideActive(false);
    showToast('Navigasi dihentikan.');
  };

  '''
swap("// Pemrosesan pembaruan titik GPS dari chip perangkat",
     GUIDE_LOGIC + "// Pemrosesan pembaruan titik GPS dari chip perangkat")

swap("onPause={handlePause}",
     "onPause={handlePause}\n                guideActive={guideActive}\n                guide={guide}\n                onStopGuide={handleStopGuide}")

swap("showToast(`Rute panduan \"${parsed.name}\" dimuat ke peta.`);",
     "showToast(`Rute \"${parsed.name}\" dimuat. Tekan Mulai Navigasi Rute.`);")
swap("showToast(`\"${item.name}\" dimuat sebagai rute panduan.`);",
     "showToast(`\"${item.name}\" dimuat. Tekan Mulai Navigasi Rute.`);")

# tombol mulai/hentikan navigasi
START_BTN = r'''{referenceRoute && (referenceRoute.points || []).length > 1 && !guideActive && (
                  <button
                    type="button"
                    onClick={handleStartGuide}
                    className="w-full py-3 px-4 rounded-lg bg-[#1A73E8] hover:bg-[#1558B0] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Navigation className="w-4 h-4" />
                    <span>Mulai Navigasi Rute</span>
                  </button>
                )}
                {guideActive && (
                  <button
                    type="button"
                    onClick={handleStopGuide}
                    className="w-full py-3 px-4 rounded-lg border-2 border-[#D97706] text-[#D97706] font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Square className="w-4 h-4" />
                    <span>Hentikan Navigasi</span>
                  </button>
                )}

                '''
swap("{/* Baris Kontrol Mulai / Jeda / Lanjut / Selesai Rekam Jalur */}",
     START_BTN + "{/* Baris Kontrol Mulai / Jeda / Lanjut / Selesai Rekam Jalur */}")

# kartu ringkasan navigasi
CARD = r'''{guideActive && guide && guide.waiting && (
                <div
                  className={`p-3 rounded-lg border text-xs font-semibold ${
                    isDark ? 'bg-[#14171D] border-[#252A34]' : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  Menunggu sinyal GPS untuk navigasi...
                </div>
              )}
              {guideActive && guide && !guide.waiting && (
                <div
                  className={`p-3 rounded-lg border ${
                    isDark ? 'bg-[#14171D] border-[#252A34]' : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2 gap-2">
                    <span className="text-xs font-bold truncate">Navigasi: {referenceRoute?.name}</span>
                    <span
                      className={`text-[11px] font-bold shrink-0 ${
                        guide.offRoute > guide.threshold ? 'text-[#D97706]' : 'text-[#059669]'
                      }`}
                    >
                      {guide.arrived ? 'Tiba' : guide.offRoute > guide.threshold ? 'Keluar jalur' : 'Di jalur'}
                    </span>
                  </div>
                  <div className="h-2 rounded bg-[#D6D9DF] overflow-hidden">
                    <div
                      className="h-full bg-[#1A73E8]"
                      style={{ width: `${Math.round(guide.progress * 100)}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
                    <div>
                      <div className={`text-[10px] ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>Sisa Jarak</div>
                      <div className="font-bold tabular-nums">{formatDistance(guide.remaining)}</div>
                    </div>
                    <div>
                      <div className={`text-[10px] ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>Perkiraan Sisa Waktu</div>
                      <div className="font-bold tabular-nums">{formatDuration(guide.etaSeconds)}</div>
                    </div>
                    <div>
                      <div className={`text-[10px] ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>Selesai</div>
                      <div className="font-bold tabular-nums">{Math.round(guide.progress * 100)}%</div>
                    </div>
                  </div>
                  {guide.offRoute > guide.threshold && (
                    <div className="mt-2 text-[11px] font-semibold text-[#D97706]">
                      Jarak ke jalur {Math.round(guide.offRoute)} m, ke arah {Math.round(guide.bearingToRoute)}°{' '}
                      {getCardinalDirection(guide.bearingToRoute)}.
                    </div>
                  )}
                </div>
              )}

              '''
swap("{/* Daftar Ringkas Waypoint Sesi Aktif */}",
     CARD + "{/* Daftar Ringkas Waypoint Sesi Aktif */}")

app.write_text(code, encoding='utf-8')
print('Navigasi rute dan putar peta terpasang')
