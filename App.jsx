import { drawMap, followUser, drawRefPoints } from './map.js';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Compass,
  Navigation,
  MapPin,
  Mountain,
  Droplets,
  GitFork,
  Car,
  Home,
  Play,
  Pause,
  Square,
  Plus,
  Download,
  Upload,
  Trash2,
  Copy,
  Check,
  Sun,
  Moon,
  Radio,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Flag,
  ChevronDown,
  Clock,
  ArrowUpRight,
  Route,
  History,
  AlertTriangle,
  X,
  CheckCircle2,
} from 'lucide-react';

// ============================================================================
// KONSTANTA & KATEGORI WAYPOINT INSTRUMEN LAPANGAN
// ============================================================================
const STORAGE_KEYS = {
  HISTORY: 'jejakgps_history_v1',
  ACTIVE: 'jejakgps_active_v1',
  THEME: 'jejakgps_theme_v1',
};

const WAYPOINT_CATEGORIES = [
  { id: 'parkir', label: 'Parkir Kendaraan', shortLabel: 'Parkir', icon: Car, sym: 'Parking Area' },
  { id: 'pos', label: 'Pos / Shelter', shortLabel: 'Pos', icon: Home, sym: 'Campground' },
  { id: 'air', label: 'Sumber Air', shortLabel: 'Air', icon: Droplets, sym: 'Drinking Water' },
  { id: 'simpang', label: 'Simpang Jalur', shortLabel: 'Simpang', icon: GitFork, sym: 'Crossing' },
  { id: 'puncak', label: 'Puncak / View', shortLabel: 'Puncak', icon: Mountain, sym: 'Summit' },
  { id: 'kustom', label: 'Catatan Kustom', shortLabel: 'Titik', icon: Flag, sym: 'Flag' },
];

// ============================================================================
// UTILITAS GEODETIK (HAVERSINE, BEARING, FORMATTER & GPX 1.1)
// ============================================================================
const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

/**
 * Menghitung jarak permukaan bumi (meter) antara dua koordinat menggunakan rumus Haversine
 */
function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000; // Radius bumi dalam meter
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Menghitung sudut arah (bearing 0-360 derajat) dari titik 1 ke titik 2
 */
function calculateBearing(lat1, lon1, lat2, lon2) {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const brng = toDeg(Math.atan2(y, x));
  return (brng + 360) % 360;
}

/**
 * Mengonversi sudut derajat menjadi singkatan arah mata angin Bahasa Indonesia
 */
function getCardinalDirection(deg) {
  const dirs = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return dirs[idx];
}

/**
 * Format durasi detik menjadi JJ:MM:DD
 */
function formatDuration(totalSeconds) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

/**
 * Format jarak meter secara otomatis ke m atau km
 */
function formatDistance(meters) {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Format tanggal ke format Indonesia ringkas
 */
function formatDateID(isoString) {
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

/**
 * Escape karakter khusus XML untuk ekspor GPX 1.1
 */
function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Menghasilkan dokumen XML standar GPX 1.1 lengkap dengan <wpt> dan <trk>
 */
function generateGPXString({ name, points, waypoints, createdAt }) {
  const trackName = name || 'Jejak Pendakian JejakGPS';
  const timeIso = createdAt || new Date().toISOString();

  const wptXml = (waypoints || [])
    .map((w) => {
      const cat = WAYPOINT_CATEGORIES.find((c) => c.id === w.category);
      const sym = cat ? cat.sym : 'Flag';
      return `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}">
    <ele>${(w.ele ?? 0).toFixed(1)}</ele>
    <time>${w.time || timeIso}</time>
    <name>${escapeXml(w.name)}</name>
    <desc>${escapeXml(w.note || cat?.label || '')}</desc>
    <sym>${escapeXml(sym)}</sym>
  </wpt>`;
    })
    .join('\n');

  const trkptXml = (points || [])
    .map(
      (p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">
        <ele>${(p.ele ?? 0).toFixed(1)}</ele>
        <time>${p.time || timeIso}</time>
      </trkpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="JejakGPS Offline Field Tracker" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${escapeXml(trackName)}</name>
    <time>${timeIso}</time>
  </metadata>
${wptXml}
  <trk>
    <name>${escapeXml(trackName)}</name>
    <trkseg>
${trkptXml}
    </trkseg>
  </trk>
</gpx>`;
}

/**
 * Mengurai file XML .GPX menjadi daftar titik rute referensi & waypoint
 */
function parseGPXString(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error('Format XML file GPX tidak valid.');
  }

  const nameNode = doc.querySelector('trk > name') || doc.querySelector('metadata > name');
  const routeName = nameNode ? nameNode.textContent.trim() : 'Rute Referensi GPX';

  // Ekstrak titik jalur (<trkpt> atau <rtept>)
  let ptNodes = Array.from(doc.querySelectorAll('trkpt'));
  if (ptNodes.length === 0) {
    ptNodes = Array.from(doc.querySelectorAll('rtept'));
  }

  const points = ptNodes
    .map((node, idx) => {
      const lat = parseFloat(node.getAttribute('lat'));
      const lon = parseFloat(node.getAttribute('lon'));
      const eleNode = node.querySelector('ele');
      const timeNode = node.querySelector('time');
      const ele = eleNode ? parseFloat(eleNode.textContent) : 0;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      return {
        lat,
        lon,
        ele: Number.isFinite(ele) ? ele : 0,
        time: timeNode ? timeNode.textContent : new Date().toISOString(),
        index: idx,
      };
    })
    .filter(Boolean);

  // Ekstrak waypoint (<wpt>)
  const wptNodes = Array.from(doc.querySelectorAll('wpt'));
  const waypoints = wptNodes
    .map((node, idx) => {
      const lat = parseFloat(node.getAttribute('lat'));
      const lon = parseFloat(node.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const wName = node.querySelector('name')?.textContent?.trim() || `Titik GPX ${idx + 1}`;
      const wDesc = node.querySelector('desc')?.textContent?.trim() || '';
      const ele = parseFloat(node.querySelector('ele')?.textContent || '0');
      return {
        id: `gpx-wpt-${idx}-${Date.now()}`,
        name: wName,
        note: wDesc,
        category: 'kustom',
        lat,
        lon,
        ele: Number.isFinite(ele) ? ele : 0,
      };
    })
    .filter(Boolean);

  if (points.length === 0 && waypoints.length === 0) {
    throw new Error('File GPX tidak memiliki titik jalur atau waypoint.');
  }

  let totalDistance = 0;
  for (let i = 1; i < points.length; i++) {
    totalDistance += haversineDistance(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon
    );
  }

  return {
    name: routeName,
    points,
    waypoints,
    totalDistance,
  };
}

// ============================================================================
// KOMPONEN 1: KANVAS PETA VEKTOR JEJAK (BREADCRUMB TRAIL PLOTTER)
// ============================================================================
function TrailCanvas({
  theme,
  points,
  waypoints,
  currentPos,
  heading,
  referenceRoute,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);

  // State zoom & pan interaktif (autoFit = true menyesuaikan semua titik secara otomatis)
  const [autoFit, setAutoFit] = useState(true);
  const [manualScale, setManualScale] = useState(1.2); // pixel per meter
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef({ dragging: false, startX: 0, startY: 0, initPanX: 0, initPanY: 0 });

  const handleZoomIn = () => {
    setAutoFit(false);
    setManualScale((s) => Math.min(s * 1.45, 25));
  };

  const handleZoomOut = () => {
    setAutoFit(false);
    setManualScale((s) => Math.max(s / 1.45, 0.05));
  };

  const handleResetFit = () => {
    setAutoFit(true);
    setPanOffset({ x: 0, y: 0 });
  };

  // Event handler sentuh & mouse untuk menggeser (pan) kanvas
  const handlePointerDown = (e) => {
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
  };

  // Menggambar vektor kanvas setiap kali data berubah atau ukuran layar berubah
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(280, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Palet instrumen sesuai tema
    const isDark = theme === 'dark';
    const bgColor = isDark ? '#0E1116' : '#F8F8F5';
    const gridMinorColor = isDark ? '#191E26' : '#EAECE8';
    const gridMajorColor = isDark ? '#262D38' : '#D6D9DF';
    const textPrimary = isDark ? '#F3F4F6' : '#111318';
    const trackColor = '#EA580C'; // Oranye Navigasi
    const startColor = '#059669'; // Hijau Zamrud
    const refColor = isDark ? '#6B7280' : '#9CA3AF';

    // 1. Latar Belakang Kanvas
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    // Tentukan titik jangkar proyeksi metrik (meter)
    const anchor =
      points[0] ||
      currentPos ||
      (referenceRoute?.points?.[0] ? referenceRoute.points[0] : { lat: -6.8945, lon: 108.4212 });

    const cosLat = Math.cos(toRad(anchor.lat));
    const toMeters = (lat, lon) => ({
      x: (lon - anchor.lon) * 111320 * cosLat,
      y: -(lat - anchor.lat) * 111320, // Y kanvas ke bawah, Utara ke atas
    });

    // Kumpulkan semua koordinat dalam meter untuk menghitung bounding box
    const allMetricPts = [];
    points.forEach((p) => allMetricPts.push(toMeters(p.lat, p.lon)));
    waypoints.forEach((w) => allMetricPts.push(toMeters(w.lat, w.lon)));
    if (currentPos) allMetricPts.push(toMeters(currentPos.lat, currentPos.lon));
    if (referenceRoute?.points) {
      referenceRoute.points.forEach((p) => allMetricPts.push(toMeters(p.lat, p.lon)));
    }

    let scale = manualScale; // pixels per meter
    let centerX = width / 2 + panOffset.x;
    let centerY = height / 2 + panOffset.y;
    let worldCenterX = 0;
    let worldCenterY = 0;

    if (allMetricPts.length > 0) {
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      allMetricPts.forEach((pt) => {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      });

      worldCenterX = (minX + maxX) / 2;
      worldCenterY = (minY + maxY) / 2;

      if (autoFit) {
        const spanX = Math.max(maxX - minX, 60); // minimal 60m agar tidak terlalu zoom-in
        const spanY = Math.max(maxY - minY, 60);
        const padding = 56;
        const scaleX = (width - padding * 2) / spanX;
        const scaleY = (height - padding * 2) / spanY;
        scale = Math.min(scaleX, scaleY, 4.5);
        centerX = width / 2;
        centerY = height / 2;
      }
    }

    ({ worldCenterX, worldCenterY, scale, centerX, centerY } = followUser(currentPos, toMeters, { worldCenterX, worldCenterY, scale, centerX, centerY, autoFit, manualScale, width, height, pan: panOffset }));

    // Fungsi konversi dunia (meter) -> layar (pixel)
    const worldToScreen = (wx, wy) => ({
      sx: centerX + (wx - worldCenterX) * scale,
      sy: centerY + (wy - worldCenterY) * scale,
    });

    // 2. Gambar Grid Metrik Otomatis
    const targetGridPx = 64;
    const rawStepMeters = targetGridPx / scale;
    const niceSteps = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
    const gridStepMeters =
      niceSteps.find((s) => s >= rawStepMeters) || niceSteps[niceSteps.length - 1];
    const gridStepPx = gridStepMeters * scale;

    const originScreen = worldToScreen(0, 0);
    const startGridX = ((originScreen.sx % gridStepPx) + gridStepPx) % gridStepPx;
    const startGridY = ((originScreen.sy % gridStepPx) + gridStepPx) % gridStepPx;

    ctx.lineWidth = 1;
    for (let x = startGridX; x < width; x += gridStepPx) {
      const idx = Math.round((x - originScreen.sx) / gridStepPx);
      ctx.strokeStyle = idx % 2 === 0 ? gridMajorColor : gridMinorColor;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = startGridY; y < height; y += gridStepPx) {
      const idx = Math.round((y - originScreen.sy) / gridStepPx);
      ctx.strokeStyle = idx % 2 === 0 ? gridMajorColor : gridMinorColor;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    drawMap(ctx, anchor, worldToScreen, scale, width, height);

    // 3. Gambar Rute Referensi GPX (Garis Putus-putus Abu-abu di bawah jejak aktif)
    if (referenceRoute?.points && referenceRoute.points.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#1A73E8';
      ctx.lineWidth = 5;
      ctx.shadowColor = '#fff';
      ctx.shadowBlur = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      referenceRoute.points.forEach((p, idx) => {
        const m = toMeters(p.lat, p.lon);
        const { sx, sy } = worldToScreen(m.x, m.y);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.restore();

      // Waypoint dari rute referensi GPX
      drawRefPoints(ctx, referenceRoute.waypoints, toMeters, worldToScreen);
      [].forEach((rw) => {
        const m = toMeters(rw.lat, rw.lon);
        const { sx, sy } = worldToScreen(m.x, m.y);
        ctx.save();
        ctx.fillStyle = isDark ? '#374151' : '#E5E7EB';
        ctx.strokeStyle = refColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }

    // 4. Gambar Garis Jejak Aktif (Breadcrumb Trail - Oranye Navigasi)
    if (points.length > 1) {
      ctx.save();
      ctx.strokeStyle = trackColor;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      points.forEach((p, idx) => {
        const m = toMeters(p.lat, p.lon);
        const { sx, sy } = worldToScreen(m.x, m.y);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 5. Gambar Titik Awal Perjalanan (Hijau Zamrud #059669)
    if (points.length > 0) {
      const startM = toMeters(points[0].lat, points[0].lon);
      const { sx, sy } = worldToScreen(startM.x, startM.y);
      ctx.save();
      ctx.fillStyle = startColor;
      ctx.strokeStyle = isDark ? '#0E1116' : '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.rect(sx - 6, sy - 6, 12, 12);
      ctx.fill();
      ctx.stroke();

      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = startColor;
      ctx.fillText('MULAI', sx + 9, sy + 3);
      ctx.restore();
    }

    // 6. Gambar Penanda Waypoint Tersimpan (Simbol Vektor Crisp + Label)
    waypoints.forEach((wpt) => {
      const m = toMeters(wpt.lat, wpt.lon);
      const { sx, sy } = worldToScreen(m.x, m.y);

      ctx.save();
      const markerColor = wpt.category === 'parkir' ? startColor : textPrimary;
      const badgeBg = isDark ? '#14171D' : '#FFFFFF';

      ctx.fillStyle = badgeBg;
      ctx.strokeStyle = markerColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = markerColor;
      ctx.strokeStyle = markerColor;
      ctx.lineWidth = 1.6;
      if (wpt.category === 'parkir') {
        ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', sx, sy + 0.5);
      } else if (wpt.category === 'puncak') {
        ctx.beginPath();
        ctx.moveTo(sx, sy - 4.5);
        ctx.lineTo(sx + 4.5, sy + 3.5);
        ctx.lineTo(sx - 4.5, sy + 3.5);
        ctx.closePath();
        ctx.fill();
      } else if (wpt.category === 'air') {
        ctx.beginPath();
        ctx.arc(sx, sy + 1, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      const labelText = wpt.name.length > 16 ? `${wpt.name.slice(0, 15)}…` : wpt.name;
      const textWidth = ctx.measureText(labelText).width;
      ctx.fillStyle = isDark ? 'rgba(20,23,29,0.9)' : 'rgba(255,255,255,0.92)';
      ctx.fillRect(sx + 11, sy - 7, textWidth + 6, 14);
      ctx.fillStyle = textPrimary;
      ctx.fillText(labelText, sx + 14, sy);
      ctx.restore();
    });

    // 7. Gambar Posisi Pengguna Saat Ini + Panah Arah Hadap
    if (currentPos) {
      const curM = toMeters(currentPos.lat, currentPos.lon);
      const { sx, sy } = worldToScreen(curM.x, curM.y);

      const accRadiusPx = Math.min(Math.max((currentPos.accuracy || 6) * scale, 10), 65);
      ctx.save();
      ctx.fillStyle = 'rgba(234, 88, 12, 0.14)';
      ctx.strokeStyle = 'rgba(234, 88, 12, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, accRadiusPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(toRad(heading || 0));
      ctx.fillStyle = trackColor;
      ctx.strokeStyle = isDark ? '#0C0E11' : '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(8, 9);
      ctx.lineTo(0, 4);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 8. Indikator Arah Utara (Pojok Kiri Atas)
    ctx.save();
    ctx.fillStyle = isDark ? '#14171D' : '#FFFFFF';
    ctx.strokeStyle = gridMajorColor;
    ctx.lineWidth = 1;
    ctx.fillRect(10, 10, 28, 28);
    ctx.strokeRect(10, 10, 28, 28);
    ctx.fillStyle = trackColor;
    ctx.beginPath();
    ctx.moveTo(24, 14);
    ctx.lineTo(28, 22);
    ctx.lineTo(20, 22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = textPrimary;
    ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('U', 24, 33);
    ctx.restore();

    // 9. Garis Skala Jarak Dinamis (Pojok Kiri Bawah)
    const scaleBarMeters = gridStepMeters;
    const scaleBarPx = Math.max(36, Math.min(120, scaleBarMeters * scale));
    const scaleLabel =
      scaleBarMeters >= 1000 ? `${scaleBarMeters / 1000} km` : `${scaleBarMeters} m`;

    const barX = 12;
    const barY = height - 16;
    ctx.save();
    ctx.fillStyle = isDark ? 'rgba(20,23,29,0.88)' : 'rgba(255,255,255,0.9)';
    ctx.fillRect(barX - 4, barY - 18, scaleBarPx + 12, 24);

    ctx.strokeStyle = textPrimary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barX, barY - 5);
    ctx.lineTo(barX, barY);
    ctx.lineTo(barX + scaleBarPx, barY);
    ctx.lineTo(barX + scaleBarPx, barY - 5);
    ctx.stroke();

    ctx.fillStyle = textPrimary;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(scaleLabel, barX + 4, barY - 6);
    ctx.restore();

    ctx.restore();
  }, [theme, points, waypoints, currentPos, heading, referenceRoute, autoFit, manualScale, panOffset]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  useEffect(() => {
    const handleResize = () => drawCanvas();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [drawCanvas]);

  const isDark = theme === 'dark';

  return (
    <div
      className={`relative w-full rounded-lg border overflow-hidden select-none ${
        isDark ? 'bg-[#14171D] border-[#252A34]' : 'bg-[#FFFFFF] border-[#D6D9DF]'
      }`}
    >
      {/* Area Kanvas Interaktif */}
      <div
        ref={containerRef}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchMove={handlePointerMove}
        onTouchEnd={handlePointerUp}
        className="w-full h-[max(270px,calc(100dvh-440px))] cursor-grab active:cursor-grabbing touch-none"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>

      {/* Kontrol Zoom & Auto-Fit di Pojok Kanan Atas Kanvas */}
      <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Perbesar Peta"
          className={`p-2 rounded border transition-colors ${
            isDark
              ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
              : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318] hover:bg-[#F5F5F2]'
          }`}
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Perkecil Peta"
          className={`p-2 rounded border transition-colors ${
            isDark
              ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
              : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318] hover:bg-[#F5F5F2]'
          }`}
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleResetFit}
          aria-label="Sesuaikan Layar"
          title="Pusatkan Semua Jalur"
          className={`p-2 rounded border transition-colors ${
            autoFit
              ? 'bg-[#EA580C] border-[#EA580C] text-white'
              : isDark
              ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
              : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318] hover:bg-[#F5F5F2]'
          }`}
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Legenda Rute Referensi jika GPX Dimuat */}
      {referenceRoute && (
        <div
          className={`px-3 py-1.5 border-t text-xs flex items-center justify-between ${
            isDark
              ? 'bg-[#14171D] border-[#252A34] text-[#9CA3AF]'
              : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#585F6B]'
          }`}
        >
          <div className="flex items-center gap-2 truncate">
            <span className="inline-block w-4 border-t-2 border-dashed border-[#6B7280]" />
            <span className="truncate font-medium">Panduan: {referenceRoute.name}</span>
          </div>
          <span className="tabular-nums shrink-0 ml-2">
            {formatDistance(referenceRoute.totalDistance)}
          </span>
        </div>
      )}

      {/* Pesan jika belum ada titik GPS */}
      {!currentPos && points.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-6 text-center">
          <div
            className={`px-3.5 py-2.5 rounded border text-xs ${
              isDark
                ? 'bg-[#14171D] border-[#252A34] text-[#9CA3AF]'
                : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#585F6B]'
            }`}
          >
            Menunggu kunci sinyal satelit GPS perangkat...
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// KOMPONEN 2: KOMPAS PENUNTUN BALIK & PROFIL ELEVASI (TAB 2)
// ============================================================================
function CompassAndElevationTab({
  theme,
  points,
  waypoints,
  referenceRoute,
  currentPos,
  heading,
  hasDeviceCompass,
  onAdjustManualHeading,
}) {
  const isDark = theme === 'dark';

  const allTargets = useMemo(() => {
    const list = [...waypoints];
    if (referenceRoute?.waypoints?.length) {
      referenceRoute.waypoints.forEach((rw) => {
        list.push({ ...rw, name: `[GPX] ${rw.name}` });
      });
    }
    return list;
  }, [waypoints, referenceRoute]);

  const [selectedTargetId, setSelectedTargetId] = useState('');

  // Otomatis pilih "Titik Awal / Parkir" sebagai default demi keselamatan navigasi balik
  useEffect(() => {
    if (allTargets.length > 0) {
      const stillExists = allTargets.some((w) => w.id === selectedTargetId);
      if (!stillExists) {
        const parkWpt = allTargets.find((w) => w.category === 'parkir');
        setSelectedTargetId(parkWpt ? parkWpt.id : allTargets[0].id);
      }
    } else {
      setSelectedTargetId('');
    }
  }, [allTargets, selectedTargetId]);

  const targetWpt = useMemo(
    () => allTargets.find((w) => w.id === selectedTargetId) || allTargets[0] || null,
    [allTargets, selectedTargetId]
  );

  // Hitung bearing sejati, sudut relatif terhadap arah hadap, jarak lurus, dan selisih elevasi
  const navMetrics = useMemo(() => {
    if (!currentPos || !targetWpt) {
      return {
        bearing: 0,
        relativeAngle: 0,
        distance: 0,
        eleDiff: 0,
        cardinal: 'U',
      };
    }
    const bearing = calculateBearing(
      currentPos.lat,
      currentPos.lon,
      targetWpt.lat,
      targetWpt.lon
    );
    const relativeAngle = (bearing - (heading || 0) + 360) % 360;
    const distance = haversineDistance(
      currentPos.lat,
      currentPos.lon,
      targetWpt.lat,
      targetWpt.lon
    );
    const eleDiff = (targetWpt.ele ?? 0) - (currentPos.ele ?? 0);
    return {
      bearing,
      relativeAngle,
      distance,
      eleDiff,
      cardinal: getCardinalDirection(bearing),
    };
  }, [currentPos, targetWpt, heading]);

  // Kalkulasi data Profil Elevasi SVG
  const elevationData = useMemo(() => {
    if (points.length === 0) {
      return null;
    }
    let cumDist = 0;
    let minEle = points[0].ele ?? 0;
    let maxEle = points[0].ele ?? 0;
    let totalAscent = 0;
    let totalDescent = 0;

    const series = points.map((pt, i) => {
      if (i > 0) {
        const d = haversineDistance(points[i - 1].lat, points[i - 1].lon, pt.lat, pt.lon);
        cumDist += d;
        const diff = (pt.ele ?? 0) - (points[i - 1].ele ?? 0);
        if (diff > 0.5) totalAscent += diff;
        if (diff < -0.5) totalDescent += Math.abs(diff);
      }
      const ele = pt.ele ?? 0;
      if (ele < minEle) minEle = ele;
      if (ele > maxEle) maxEle = ele;
      return {
        dist: cumDist,
        ele,
        lat: pt.lat,
        lon: pt.lon,
        index: i,
      };
    });

    const mappedWaypoints = waypoints.map((w) => {
      let bestDist = 0;
      let bestGap = Infinity;
      series.forEach((s) => {
        const gap = haversineDistance(s.lat, s.lon, w.lat, w.lon);
        if (gap < bestGap) {
          bestGap = gap;
          bestDist = s.dist;
        }
      });
      return {
        ...w,
        distAlongTrack: bestDist,
      };
    });

    return {
      series,
      totalDist: Math.max(cumDist, 10),
      minEle,
      maxEle,
      totalAscent: Math.round(totalAscent),
      totalDescent: Math.round(totalDescent),
      mappedWaypoints,
    };
  }, [points, waypoints]);

  const cardClass = isDark
    ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
    : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]';
  const subTextClass = isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]';

  return (
    <div className="space-y-3">
      {/* KARTU 1: KOMPAS PENUNTUN BALIK (BACKTRACK) */}
      <div className={`p-3.5 rounded-lg border ${cardClass}`}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#EA580C]" />
            <h2 className="text-sm font-bold tracking-tight">Kompas Penuntun Target</h2>
          </div>
          <span
            className={`text-[11px] px-2 py-0.5 rounded border tabular-nums ${
              isDark
                ? 'bg-[#1B2028] border-[#252A34] text-[#9CA3AF]'
                : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#585F6B]'
            }`}
          >
            {hasDeviceCompass ? 'Sensor Magnetik' : `Hadap ${Math.round(heading || 0)}°`}
          </span>
        </div>

        {/* Dropdown Pemilih Waypoint Tujuan */}
        <div className="mb-3">
          <label className={`block text-[11px] font-medium mb-1 ${subTextClass}`}>
            Titik Tujuan Navigasi (Default: Parkir / Awal)
          </label>
          {allTargets.length > 0 ? (
            <div className="relative">
              <select
                value={selectedTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
                className={`w-full appearance-none rounded border px-3 py-2.5 pr-9 text-sm font-semibold focus:outline-none focus:border-[#EA580C] ${
                  isDark
                    ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6]'
                    : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318]'
                }`}
              >
                {allTargets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({Math.round(w.ele ?? 0)} mdpl)
                  </option>
                ))}
              </select>
              <ChevronDown
                className={`w-4 h-4 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 ${subTextClass}`}
              />
            </div>
          ) : (
            <div
              className={`px-3 py-2.5 rounded border text-xs ${
                isDark
                  ? 'bg-[#0C0E11] border-[#252A34] text-[#9CA3AF]'
                  : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#585F6B]'
              }`}
            >
              Belum ada titik waypoint. Mulai rekam jalur untuk membuat Titik Awal otomatis.
            </div>
          )}
        </div>

        {/* Dial Kompas Instrumen SVG */}
        <div className="flex flex-col items-center py-1">
          <div className="relative w-[220px] h-[220px]">
            <svg viewBox="0 0 220 220" className="w-full h-full">
              <circle
                cx="110"
                cy="110"
                r="102"
                fill={isDark ? '#0C0E11' : '#F5F5F2'}
                stroke={isDark ? '#252A34' : '#D6D9DF'}
                strokeWidth="2"
              />
              <circle
                cx="110"
                cy="110"
                r="74"
                fill="none"
                stroke={isDark ? '#1F242D' : '#E2E4E9'}
                strokeWidth="1"
              />

              <polygon points="110,2 105,11 115,11" fill="#EA580C" />

              {/* Piringan skala derajat yang berputar sesuai arah hadap pengguna */}
              <g transform={`rotate(${-(heading || 0)} 110 110)`}>
                {Array.from({ length: 72 }).map((_, i) => {
                  const deg = i * 5;
                  const isMajor = deg % 30 === 0;
                  const r1 = isMajor ? 88 : 94;
                  const r2 = 100;
                  const rad = toRad(deg - 90);
                  const x1 = 110 + r1 * Math.cos(rad);
                  const y1 = 110 + r1 * Math.sin(rad);
                  const x2 = 110 + r2 * Math.cos(rad);
                  const y2 = 110 + r2 * Math.sin(rad);
                  return (
                    <line
                      key={deg}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={
                        deg === 0
                          ? '#EA580C'
                          : isMajor
                          ? isDark
                            ? '#9CA3AF'
                            : '#585F6B'
                          : isDark
                          ? '#2E3440'
                          : '#CBD0D8'
                      }
                      strokeWidth={isMajor ? 2 : 1}
                    />
                  );
                })}

                {[
                  { label: 'U', deg: 0, color: '#EA580C' },
                  { label: 'T', deg: 90, color: isDark ? '#F3F4F6' : '#111318' },
                  { label: 'S', deg: 180, color: isDark ? '#F3F4F6' : '#111318' },
                  { label: 'B', deg: 270, color: isDark ? '#F3F4F6' : '#111318' },
                ].map((c) => {
                  const rad = toRad(c.deg - 90);
                  const tx = 110 + 76 * Math.cos(rad);
                  const ty = 110 + 76 * Math.sin(rad);
                  return (
                    <text
                      key={c.label}
                      x={tx}
                      y={ty}
                      fill={c.color}
                      fontSize="13"
                      fontWeight="700"
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${heading || 0} ${tx} ${ty})`}
                    >
                      {c.label}
                    </text>
                  );
                })}
              </g>

              {/* Panah Penunjuk Arah Target (Oranye Navigasi) */}
              {targetWpt && currentPos && (
                <g transform={`rotate(${navMetrics.relativeAngle} 110 110)`}>
                  <line
                    x1="110"
                    y1="158"
                    x2="110"
                    y2="34"
                    stroke="#EA580C"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                  <polygon points="110,20 98,46 110,40 122,46" fill="#EA580C" />
                  <circle cx="110" cy="158" r="5" fill="#EA580C" />
                </g>
              )}

              <circle
                cx="110"
                cy="110"
                r="42"
                fill={isDark ? '#14171D' : '#FFFFFF'}
                stroke={isDark ? '#252A34' : '#D6D9DF'}
                strokeWidth="1.5"
              />
            </svg>

            {/* Angka Bearing & Jarak di Pusat Kompas */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#EA580C]">
                ARAH TARGET
              </span>
              <span className="text-xl font-bold tabular-nums leading-tight">
                {targetWpt && currentPos
                  ? `${Math.round(navMetrics.bearing)}° ${navMetrics.cardinal}`
                  : '---'}
              </span>
              <span className={`text-xs font-semibold tabular-nums ${subTextClass}`}>
                {targetWpt && currentPos ? formatDistance(navMetrics.distance) : '-- m'}
              </span>
            </div>
          </div>

          {/* Penyesuaian Arah Hadap Manual jika perangkat tidak memiliki sensor magnetik */}
          {!hasDeviceCompass && (
            <div className="w-full mt-2 pt-2 border-t border-dashed border-[#D6D9DF] dark:border-[#252A34]">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className={subTextClass}>Atur Arah Hadap Manual:</span>
                <span className="font-semibold tabular-nums">
                  {Math.round(heading || 0)}° ({getCardinalDirection(heading || 0)})
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="359"
                value={Math.round(heading || 0)}
                onChange={(e) => onAdjustManualHeading(Number(e.target.value))}
                className="w-full accent-[#EA580C] cursor-pointer h-1.5"
              />
            </div>
          )}
        </div>

        {/* Ringkasan Metrik Target 3 Kolom */}
        <div
          className={`grid grid-cols-3 gap-2 mt-2 pt-2.5 border-t ${
            isDark ? 'border-[#252A34]' : 'border-[#D6D9DF]'
          }`}
        >
          <div>
            <div className={`text-[11px] ${subTextClass}`}>Sisa Jarak</div>
            <div className="text-sm font-bold tabular-nums">
              {targetWpt && currentPos ? formatDistance(navMetrics.distance) : '-'}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${subTextClass}`}>Sudut Kompas</div>
            <div className="text-sm font-bold tabular-nums">
              {targetWpt && currentPos
                ? `${Math.round(navMetrics.bearing)}° ${navMetrics.cardinal}`
                : '-'}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${subTextClass}`}>Beda Tinggi</div>
            <div
              className={`text-sm font-bold tabular-nums ${
                navMetrics.eleDiff > 0
                  ? 'text-[#EA580C]'
                  : navMetrics.eleDiff < 0
                  ? 'text-[#059669]'
                  : ''
              }`}
            >
              {targetWpt && currentPos
                ? `${navMetrics.eleDiff > 0 ? '+' : ''}${Math.round(navMetrics.eleDiff)} m`
                : '-'}
            </div>
          </div>
        </div>
      </div>

      {/* KARTU 2: GRAFIK PROFIL KETINGGIAN (ELEVATION PROFILE SVG) */}
      <div className={`p-3.5 rounded-lg border ${cardClass}`}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Mountain className="w-4 h-4 text-[#059669]" />
            <h2 className="text-sm font-bold tracking-tight">Profil Elevasi Jalur</h2>
          </div>
          {elevationData && (
            <span className={`text-xs font-semibold tabular-nums ${subTextClass}`}>
              {Math.round(elevationData.minEle)} – {Math.round(elevationData.maxEle)} mdpl
            </span>
          )}
        </div>

        {elevationData && elevationData.series.length > 1 ? (
          <div>
            <ElevationChartSVG theme={theme} elevationData={elevationData} />

            {/* Statistik Ringkas Elevasi */}
            <div
              className={`grid grid-cols-4 gap-1.5 mt-2.5 pt-2.5 border-t text-center ${
                isDark ? 'border-[#252A34]' : 'border-[#D6D9DF]'
              }`}
            >
              <div>
                <div className={`text-[10px] ${subTextClass}`}>Terendah</div>
                <div className="text-xs font-bold tabular-nums">
                  {Math.round(elevationData.minEle)} m
                </div>
              </div>
              <div>
                <div className={`text-[10px] ${subTextClass}`}>Tertinggi</div>
                <div className="text-xs font-bold tabular-nums text-[#EA580C]">
                  {Math.round(elevationData.maxEle)} m
                </div>
              </div>
              <div>
                <div className={`text-[10px] ${subTextClass}`}>Tanjakan</div>
                <div className="text-xs font-bold tabular-nums text-[#059669]">
                  +{elevationData.totalAscent} m
                </div>
              </div>
              <div>
                <div className={`text-[10px] ${subTextClass}`}>Turunan</div>
                <div className="text-xs font-bold tabular-nums">
                  -{elevationData.totalDescent} m
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`py-8 text-center rounded border text-xs ${
              isDark
                ? 'bg-[#0C0E11] border-[#252A34] text-[#9CA3AF]'
                : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#585F6B]'
            }`}
          >
            Mulai perekaman jalur untuk menampilkan grafik kontur kenaikan & penurunan ketinggian.
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Sub-komponen SVG Kurva Profil Elevasi dengan penanda Puncak, Terendah & Waypoint
 */
function ElevationChartSVG({ theme, elevationData }) {
  const isDark = theme === 'dark';
  const { series, totalDist, minEle, maxEle, mappedWaypoints } = elevationData;

  const W = 360;
  const H = 155;
  const padLeft = 40;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 24;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;

  const eleSpan = Math.max(maxEle - minEle, 20);
  const yMin = Math.floor((minEle - eleSpan * 0.1) / 5) * 5;
  const yMax = Math.ceil((maxEle + eleSpan * 0.15) / 5) * 5;
  const yRange = Math.max(yMax - yMin, 10);

  const getX = (d) => padLeft + (d / totalDist) * plotW;
  const getY = (e) => padTop + plotH - ((e - yMin) / yRange) * plotH;

  const linePoints = series.map((s) => `${getX(s.dist).toFixed(1)},${getY(s.ele).toFixed(1)}`);
  const polylineStr = linePoints.join(' ');
  const areaPathStr = `M ${getX(0).toFixed(1)},${(padTop + plotH).toFixed(1)} L ${linePoints.join(
    ' L '
  )} L ${getX(series[series.length - 1].dist).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

  let peakPt = series[0];
  let lowPt = series[0];
  series.forEach((s) => {
    if (s.ele > peakPt.ele) peakPt = s;
    if (s.ele < lowPt.ele) lowPt = s;
  });

  const gridColor = isDark ? '#252A34' : '#E2E5EB';
  const labelColor = isDark ? '#9CA3AF' : '#585F6B';

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block select-none">
      {/* Garis Grid Horizontal & Label mdpl */}
      {[0, 0.5, 1].map((t, idx) => {
        const val = yMin + t * yRange;
        const y = getY(val);
        return (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={y}
              x2={W - padRight}
              y2={y}
              stroke={gridColor}
              strokeWidth="1"
            />
            <text
              x={padLeft - 5}
              y={y + 3}
              fill={labelColor}
              fontSize="9"
              textAnchor="end"
              className="tabular-nums"
            >
              {Math.round(val)}
            </text>
          </g>
        );
      })}

      {/* Area solid transparan di bawah kurva elevasi */}
      <path
        d={areaPathStr}
        fill={isDark ? 'rgba(234, 88, 12, 0.16)' : 'rgba(234, 88, 12, 0.12)'}
      />

      {/* Garis Kurva Elevasi Utama */}
      <polyline
        fill="none"
        stroke="#EA580C"
        strokeWidth="2.2"
        strokeLinejoin="round"
        points={polylineStr}
      />

      {/* Garis Vertikal Penanda Waypoint di sepanjang kurva */}
      {mappedWaypoints.map((w) => {
        const wx = getX(w.distAlongTrack);
        const wy = getY(w.ele ?? minEle);
        return (
          <g key={w.id}>
            <line
              x1={wx}
              y1={padTop}
              x2={wx}
              y2={padTop + plotH}
              stroke={w.category === 'parkir' ? '#059669' : labelColor}
              strokeWidth="1"
              strokeDasharray="2,2"
            />
            <circle
              cx={wx}
              cy={wy}
              r="3.2"
              fill={w.category === 'parkir' ? '#059669' : isDark ? '#F3F4F6' : '#111318'}
            />
          </g>
        );
      })}

      {/* Titik Tertinggi (Puncak) */}
      <circle
        cx={getX(peakPt.dist)}
        cy={getY(peakPt.ele)}
        r="4"
        fill="#EA580C"
        stroke={isDark ? '#14171D' : '#FFFFFF'}
        strokeWidth="1.5"
      />
      <text
        x={Math.min(Math.max(getX(peakPt.dist), padLeft + 24), W - padRight - 24)}
        y={Math.max(getY(peakPt.ele) - 6, 10)}
        fill="#EA580C"
        fontSize="9"
        fontWeight="700"
        textAnchor="middle"
      >
        ▲ {Math.round(peakPt.ele)}m
      </text>

      {/* Label Sumbu X (Jarak Tempuh) */}
      <text x={padLeft} y={H - 6} fill={labelColor} fontSize="9" textAnchor="start">
        0 m
      </text>
      <text
        x={padLeft + plotW / 2}
        y={H - 6}
        fill={labelColor}
        fontSize="9"
        textAnchor="middle"
      >
        {formatDistance(totalDist / 2)}
      </text>
      <text x={W - padRight} y={H - 6} fill={labelColor} fontSize="9" textAnchor="end">
        {formatDistance(totalDist)}
      </text>
    </svg>
  );
}

// ============================================================================
// KOMPONEN 3: RIWAYAT PERJALANAN & EKSPOR/IMPOR GPX 1.1 (TAB 3)
// ============================================================================
function HistoryAndGPXTab({
  theme,
  activePoints,
  activeWaypoints,
  history,
  referenceRoute,
  onExportActiveGPX,
  onExportHistoryGPX,
  onImportGPXFile,
  onClearReference,
  onLoadHistoryAsReference,
  onDeleteHistoryItem,
}) {
  const isDark = theme === 'dark';
  const fileInputRef = useRef(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const cardClass = isDark
    ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
    : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]';
  const subTextClass = isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]';

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onImportGPXFile(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      {/* KARTU PERTUKARAN DATA STANDAR GPX 1.1 */}
      <div className={`p-3.5 rounded-lg border ${cardClass}`}>
        <div className="flex items-center gap-2 mb-1">
          <Route className="w-4 h-4 text-[#EA580C]" />
          <h2 className="text-sm font-bold tracking-tight">Pertukaran File GPX 1.1</h2>
        </div>
        <p className={`text-xs mb-3 ${subTextClass}`}>
          Ekspor jejak & waypoint ke format XML standar atau muat rute `.gpx` sebagai panduan
          garis putus-putus di peta offline.
        </p>

        <div className="grid grid-cols-2 gap-2">
          {/* Tombol Unduh File .GPX Aktif */}
          <button
            type="button"
            onClick={onExportActiveGPX}
            disabled={activePoints.length === 0 && activeWaypoints.length === 0}
            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded border text-xs font-bold transition-colors ${
              activePoints.length === 0 && activeWaypoints.length === 0
                ? 'opacity-45 cursor-not-allowed border-[#D6D9DF] dark:border-[#252A34]'
                : 'bg-[#EA580C] border-[#EA580C] text-white hover:bg-[#C2410C]'
            }`}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Unduh File .GPX</span>
          </button>

          {/* Tombol Impor File .GPX dari Perangkat */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded border text-xs font-bold transition-colors ${
              isDark
                ? 'bg-[#1B2028] border-[#252A34] text-[#F3F4F6] hover:bg-[#232934]'
                : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318] hover:bg-[#EAECE6]'
            }`}
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Impor File .GPX</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".gpx,application/gpx+xml,text/xml"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {/* Status Rute Panduan GPX Aktif */}
        {referenceRoute && (
          <div
            className={`mt-3 pt-2.5 border-t ${
              isDark ? 'border-[#252A34]' : 'border-[#D6D9DF]'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded border text-xs ${
                isDark
                  ? 'bg-[#0C0E11] border-[#252A34]'
                  : 'bg-[#F5F5F2] border-[#D6D9DF]'
              }`}
            >
              <div className="min-w-0">
                <div className="font-semibold truncate">{referenceRoute.name}</div>
                <div className={`text-[11px] tabular-nums ${subTextClass}`}>
                  {referenceRoute.points.length} titik • {formatDistance(referenceRoute.totalDistance)}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearReference}
                className="px-2 py-1 rounded border border-[#D97706] text-[#D97706] text-[11px] font-semibold shrink-0 hover:bg-[#D97706] hover:text-white transition-colors"
              >
                Hapus Panduan
              </button>
            </div>
          </div>
        )}
      </div>

      {/* KARTU DAFTAR RIWAYAT PERJALANAN LOKAL */}
      <div className={`p-3.5 rounded-lg border ${cardClass}`}>
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#059669]" />
            <h2 className="text-sm font-bold tracking-tight">Riwayat Tersimpan Lokal</h2>
          </div>
          <span className={`text-xs font-semibold tabular-nums ${subTextClass}`}>
            {history.length} Rute
          </span>
        </div>

        {history.length === 0 ? (
          <div
            className={`py-7 px-4 text-center rounded border text-xs ${
              isDark
                ? 'bg-[#0C0E11] border-[#252A34] text-[#9CA3AF]'
                : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#585F6B]'
            }`}
          >
            Belum ada riwayat perjalanan tersimpan. Tekan &ldquo;Selesai&rdquo; setelah merekam jalur
            untuk menyimpannya ke memori lokal.
          </div>
        ) : (
          <div className="space-y-2.5">
            {history.map((item) => (
              <div
                key={item.id}
                className={`p-3 rounded border ${
                  isDark
                    ? 'bg-[#0C0E11] border-[#252A34]'
                    : 'bg-[#F5F5F2] border-[#D6D9DF]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold truncate">{item.name}</h3>
                    <div className={`text-[11px] tabular-nums ${subTextClass}`}>
                      {formatDateID(item.createdAt)}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded border tabular-nums shrink-0 ${
                      isDark
                        ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
                        : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]'
                    }`}
                  >
                    {item.waypoints?.length || 0} Titik
                  </span>
                </div>

                {/* Metrik Riwayat */}
                <div className="grid grid-cols-3 gap-2 my-2.5 py-2 border-y border-[#D6D9DF] dark:border-[#252A34] text-xs">
                  <div>
                    <div className={`text-[10px] ${subTextClass}`}>Jarak Total</div>
                    <div className="font-bold tabular-nums">
                      {formatDistance(item.totalDistance)}
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] ${subTextClass}`}>Puncak Maks</div>
                    <div className="font-bold tabular-nums">
                      {Math.round(item.maxElevation || 0)} mdpl
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] ${subTextClass}`}>Durasi</div>
                    <div className="font-bold tabular-nums">
                      {formatDuration(item.durationSeconds || 0)}
                    </div>
                  </div>
                </div>

                {/* Aksi Item Riwayat */}
                {confirmDeleteId === item.id ? (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-xs font-semibold text-[#D97706]">
                      Hapus catatan rute ini?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className={`px-2.5 py-1 rounded border text-xs font-semibold ${
                          isDark
                            ? 'border-[#252A34] text-[#9CA3AF]'
                            : 'border-[#D6D9DF] text-[#585F6B]'
                        }`}
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteHistoryItem(item.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1 rounded bg-[#D97706] text-white text-xs font-bold"
                      >
                        Ya, Hapus
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadHistoryAsReference(item)}
                      className={`flex-1 py-1.5 px-2 rounded border text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        isDark
                          ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
                          : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318] hover:bg-[#EAECE6]'
                      }`}
                    >
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#059669]" />
                      <span>Panduan Peta</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportHistoryGPX(item)}
                      className={`py-1.5 px-2.5 rounded border text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        isDark
                          ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
                          : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318] hover:bg-[#EAECE6]'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5 text-[#EA580C]" />
                      <span>.GPX</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      aria-label="Hapus Rute"
                      className={`p-1.5 rounded border text-xs transition-colors ${
                        isDark
                          ? 'bg-[#14171D] border-[#252A34] text-[#9CA3AF] hover:text-[#D97706]'
                          : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#585F6B] hover:text-[#D97706]'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// KOMPONEN UTAMA: JejakGPS (APLIKASI PELACAK JALUR & NAVIGASI OFFLINE)
// ============================================================================
export default function App() {
  // Tema antarmuka: 'light' (default kontras tinggi) | 'dark'
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.THEME) || 'light';
    } catch {
      return 'light';
    }
  });

  // Tab navigasi aktif: 'tracker' | 'compass' | 'history'
  const [activeTab, setActiveTab] = useState('tracker');

  // Status perekaman jalur: 'idle' | 'recording' | 'paused'
  const [recordStatus, setRecordStatus] = useState('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Data titik jalur aktif, waypoint aktif, dan posisi GPS terkini
  const [points, setPoints] = useState([]);
  const [waypoints, setWaypoints] = useState([]);
  const [currentPos, setCurrentPos] = useState(null);
  const [gpsError, setGpsError] = useState('');

  // Arah hadap kompas (derajat 0-360) & status sensor perangkat
  const [heading, setHeading] = useState(0);
  const [hasDeviceCompass, setHasDeviceCompass] = useState(false);

  // Rute referensi dari impor .GPX atau riwayat
  const [referenceRoute, setReferenceRoute] = useState(null);

  // Riwayat perjalanan tersimpan di localStorage
  const [history, setHistory] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.HISTORY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Modal / Bottom sheet tandai waypoint & simpan akhir perjalanan
  const [showWaypointSheet, setShowWaypointSheet] = useState(false);
  const [wptCategory, setWptCategory] = useState('pos');
  const [wptNote, setWptNote] = useState('');

  const [showFinishSheet, setShowFinishSheet] = useState(false);
  const [trackTitleInput, setTrackTitleInput] = useState('');

  // Umpan balik salin koordinat & notifikasi status non-intrusif
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(''), 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Pulihkan sesi aktif dari localStorage saat aplikasi dimuat ulang
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.points) && parsed.points.length > 0) {
          setPoints(parsed.points);
          setCurrentPos(parsed.points[parsed.points.length - 1]);
        }
        if (Array.isArray(parsed.waypoints)) {
          setWaypoints(parsed.waypoints);
        }
        if (typeof parsed.elapsedSeconds === 'number') {
          setElapsedSeconds(parsed.elapsedSeconds);
        }
        if (parsed.recordStatus === 'recording' || parsed.recordStatus === 'paused') {
          setRecordStatus('paused'); // Jeda aman setelah muat ulang halaman
        }
      }
    } catch {
      // Abaikan jika penyimpanan lokal kosong
    }
  }, []);

  // Simpan sesi aktif ke localStorage secara otomatis
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.ACTIVE,
        JSON.stringify({
          points,
          waypoints,
          elapsedSeconds,
          recordStatus,
        })
      );
    } catch {
      // Abaikan batas kuota penyimpanan
    }
  }, [points, waypoints, elapsedSeconds, recordStatus]);

  // Simpan pilihan tema
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
    } catch {
      // Abaikan
    }
  }, [theme]);

  // Timer durasi perjalanan (JJ:MM:DD)
  useEffect(() => {
    if (recordStatus !== 'recording') return;
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recordStatus]);

  // Sensor kompas perangkat (DeviceOrientation API) jika didukung browser ponsel
  useEffect(() => {
    const handleOrientation = (event) => {
      let compassHeading = null;
      if (typeof event.webkitCompassHeading === 'number') {
        compassHeading = event.webkitCompassHeading;
      } else if ((event.type === 'deviceorientationabsolute' || event.absolute) && typeof event.alpha === 'number') {
        compassHeading = (360 - event.alpha) % 360;
      }
      if (compassHeading !== null && Number.isFinite(compassHeading)) {
        setHasDeviceCompass(true);
        setHeading(compassHeading);
      }
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);
    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, []);

  // Pemrosesan pembaruan titik GPS dari chip perangkat
  const ingestPositionFix = useCallback(
    (fix, isRecordingNow) => {
      setCurrentPos((prevPos) => {
        if (prevPos && !hasDeviceCompass) {
          const moved = haversineDistance(prevPos.lat, prevPos.lon, fix.lat, fix.lon);
          if (moved > 1.5) {
            const brng = calculateBearing(prevPos.lat, prevPos.lon, fix.lat, fix.lon);
            setHeading(brng);
          }
        }
        return fix;
      });

      if (isRecordingNow) {
        setPoints((prevPts) => {
          if (prevPts.length === 0) {
            // Otomatis tandai titik awal sebagai Parkir / Awal jika belum ada waypoint
            setWaypoints((prevWpts) => {
              if (prevWpts.length > 0) return prevWpts;
              return [
                {
                  id: `wpt-start-${Date.now()}`,
                  name: 'Titik Awal / Parkir',
                  note: 'Titik mulai perekaman jalur',
                  category: 'parkir',
                  lat: fix.lat,
                  lon: fix.lon,
                  ele: fix.ele ?? 0,
                  time: fix.time,
                },
              ];
            });
            return [fix];
          }
          const last = prevPts[prevPts.length - 1];
          const dist = haversineDistance(last.lat, last.lon, fix.lat, fix.lon);
          // Filter noise diam (< 2 meter) agar jejak tidak kusut saat berhenti
          if (dist < 2) return prevPts;
          return [...prevPts, fix];
        });
      }
    },
    [hasDeviceCompass]
  );

  // LOOP GPS PERANGKAT ASLI (navigator.geolocation.watchPosition)
  useEffect(() => {
    if (!('geolocation' in navigator)) {
      setGpsError('Perangkat tidak mendukung sensor GPS (Geolocation API).');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError('');
        const fix = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          ele: typeof pos.coords.altitude === 'number' ? pos.coords.altitude : 0,
          accuracy: Math.round(pos.coords.accuracy || 10),
          speed: typeof pos.coords.speed === 'number' && pos.coords.speed >= 0 ? pos.coords.speed : 0,
          time: new Date(pos.timestamp || Date.now()).toISOString(),
        };
        if (!hasDeviceCompass && pos.coords.speed > 1 && typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)) {
          setHeading(pos.coords.heading);
        }
        ingestPositionFix(fix, recordStatus === 'recording');
      },
      (err) => {
        if (err.code === 1) {
          setGpsError('Izin lokasi ditolak. Aktifkan GPS pada pengaturan perangkat Anda.');
        } else {
          setGpsError('Mencari kunci sinyal satelit GPS...');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 12000,
      }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [recordStatus, ingestPositionFix]);

  // Kalkulasi telemetri langsung (Jarak Tempuh, Total Tanjakan, Elevasi Maks)
  const telemetry = useMemo(() => {
    let totalDistance = 0;
    let totalAscent = 0;
    let maxElevation = points[0]?.ele ?? currentPos?.ele ?? 0;

    for (let i = 1; i < points.length; i++) {
      totalDistance += haversineDistance(
        points[i - 1].lat,
        points[i - 1].lon,
        points[i].lat,
        points[i].lon
      );
      const dEle = (points[i].ele ?? 0) - (points[i - 1].ele ?? 0);
      if (dEle > 0.5) totalAscent += dEle;
      if ((points[i].ele ?? 0) > maxElevation) maxElevation = points[i].ele ?? 0;
    }

    const currentEle = currentPos?.ele ?? (points.length > 0 ? points[points.length - 1].ele : 0);
    const speedKmh = (currentPos?.speed ?? 0) * 3.6;

    return {
      totalDistance,
      totalAscent: Math.round(totalAscent),
      maxElevation,
      currentEle: Math.round(currentEle),
      speedKmh: speedKmh.toFixed(1),
    };
  }, [points, currentPos]);

  // Kontrol Mulai / Jeda / Lanjut / Selesai
  const handleStartOrResume = () => {
    setRecordStatus('recording');
    if (currentPos && points.length === 0) {
      ingestPositionFix(currentPos, true);
    }
    showToast('Perekaman jejak aktif.');
  };

  const handlePause = () => {
    setRecordStatus('paused');
    showToast('Perekaman dijeda.');
  };

  const handleOpenFinishSheet = () => {
    setRecordStatus('paused');
    const defaultName = `Pendakian ${new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
    })}`;
    setTrackTitleInput(defaultName);
    setShowFinishSheet(true);
  };

  const handleConfirmSaveAndReset = () => {
    const cleanName = trackTitleInput.trim() || 'Jejak Tanpa Nama';
    const newEntry = {
      id: `trk-${Date.now()}`,
      name: cleanName,
      createdAt: points[0]?.time || new Date().toISOString(),
      totalDistance: telemetry.totalDistance,
      maxElevation: telemetry.maxElevation,
      totalAscent: telemetry.totalAscent,
      durationSeconds: elapsedSeconds,
      points: [...points],
      waypoints: [...waypoints],
    };

    const updatedHistory = [newEntry, ...history];
    setHistory(updatedHistory);
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(updatedHistory));
      localStorage.removeItem(STORAGE_KEYS.ACTIVE);
    } catch {
      // Abaikan
    }

    // Reset sesi aktif
    setPoints([]);
    setWaypoints([]);
    setElapsedSeconds(0);
    setRecordStatus('idle');
    setShowFinishSheet(false);
    setActiveTab('history');
    showToast(`Rute "${cleanName}" disimpan ke Riwayat.`);
  };

  // Simpan Waypoint baru dari modal cepat
  const handleSaveWaypoint = () => {
    const pos = currentPos || points[points.length - 1];
    if (!pos) {
      showToast('Posisi GPS belum tersedia.');
      return;
    }
    const catObj = WAYPOINT_CATEGORIES.find((c) => c.id === wptCategory);
    const labelName = wptNote.trim() || catObj?.label || 'Titik Penting';

    const newWpt = {
      id: `wpt-${Date.now()}`,
      name: labelName,
      note: wptNote.trim(),
      category: wptCategory,
      lat: pos.lat,
      lon: pos.lon,
      ele: pos.ele ?? 0,
      time: new Date().toISOString(),
    };

    setWaypoints((prev) => [...prev, newWpt]);
    setWptNote('');
    setShowWaypointSheet(false);
    showToast(`Waypoint "${labelName}" ditandai.`);
  };

  // Salin koordinat 1-ketukan untuk kondisi darurat
  const handleCopyCoordinates = async () => {
    if (!currentPos) return;
    const coordStr = `${currentPos.lat.toFixed(6)}, ${currentPos.lon.toFixed(6)} (${Math.round(
      currentPos.ele ?? 0
    )} mdpl)`;
    try {
      await navigator.clipboard.writeText(coordStr);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = coordStr;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedCoords(true);
    showToast('Koordinat GPS disalin ke papan klip.');
    setTimeout(() => setCopiedCoords(false), 2000);
  };

  // Unduh File .GPX 1.1
  const triggerDownloadGPX = (trackData) => {
    const xml = generateGPXString(trackData);
    const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (trackData.name || 'JejakGPS')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_|_$/g, '');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `JejakGPS_${dateStamp}_${safeName}.gpx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('File .GPX berhasil diunduh.');
  };

  // Impor File .GPX dari perangkat
  const handleImportGPXFile = (file) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const text = String(ev.target?.result || '');
        const parsed = parseGPXString(text);
        setReferenceRoute(parsed);
        setActiveTab('tracker');
        showToast(`Rute panduan "${parsed.name}" dimuat ke peta.`);
      } catch (err) {
        showToast(err.message || 'Gagal membaca file GPX.');
      }
    };
    reader.readAsText(file);
  };

  // Jadikan riwayat sebagai panduan di peta
  const handleLoadHistoryAsReference = (item) => {
    setReferenceRoute({
      name: item.name,
      points: item.points || [],
      waypoints: item.waypoints || [],
      totalDistance: item.totalDistance || 0,
    });
    setActiveTab('tracker');
    showToast(`"${item.name}" dimuat sebagai rute panduan.`);
  };

  // Hapus item riwayat
  const handleDeleteHistoryItem = (id) => {
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(next));
    } catch {
      // Abaikan
    }
    showToast('Catatan riwayat dihapus.');
  };

  const isDark = theme === 'dark';

  // Status badge sinyal GPS di header
  const accuracyVal = currentPos?.accuracy ?? null;
  const isWeakSignal = accuracyVal === null || accuracyVal > 20 || Boolean(gpsError);

  return (
    <div
      className={`min-h-screen w-full transition-colors ${
        isDark ? 'bg-[#0C0E11] text-[#F3F4F6]' : 'bg-[#F5F5F2] text-[#111318]'
      }`}
    >
      {/* Kontainer Utama Mobile-First (Optimal 360px-430px, terpusat max-w-md) */}
      <div
        className={`max-w-md mx-auto min-h-screen flex flex-col border-x ${
          isDark ? 'border-[#252A34] bg-[#0C0E11]' : 'border-[#D6D9DF] bg-[#F5F5F2]'
        }`}
      >
        {/* ================================================================
            HEADER INSTRUMEN RINGKAS
        ================================================================ */}
        <header
          className={`sticky top-0 z-20 px-3 py-2.5 border-b ${
            isDark
              ? 'bg-[#14171D] border-[#252A34]'
              : 'bg-[#FFFFFF] border-[#D6D9DF]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            {/* Identitas Aplikasi & Badge Status Satelit */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded bg-[#EA580C] flex items-center justify-center text-white shrink-0">
                <Navigation className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-sm tracking-tight">JejakGPS</span>
                  {/* Badge Status Sinyal Satelit GPS */}
                  {isWeakSignal ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#D97706] text-white tabular-nums">
                      <AlertTriangle className="w-3 h-3" />
                      {accuracyVal ? `GPS ±${accuracyVal} m` : 'Cari GPS'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#059669] text-white tabular-nums">
                      <Radio className="w-3 h-3" />
                      GPS ±{accuracyVal} m
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Kontrol Header: Toggle Tema Terang/Gelap */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                aria-label="Ganti Tema Terang atau Gelap"
                className={`p-1.5 rounded border transition-colors ${
                  isDark
                    ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6] hover:bg-[#1B2028]'
                    : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318] hover:bg-[#E5E7EB]'
                }`}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Peringatan Sinyal GPS Perangkat jika ada */}
          {gpsError && (
            <div className="mt-2 px-2.5 py-1.5 rounded border border-[#D97706] bg-[#D97706]/10 text-[#D97706] text-[11px] font-medium">
              {gpsError}
            </div>
          )}
        </header>

        {/* ================================================================
            NOTIFIKASI STATUS RINGKAS (TOAST NON-INTRUSIF)
        ================================================================ */}
        {toastMsg && (
          <div className="px-3 pt-2">
            <div
              className={`px-3 py-2 rounded border text-xs font-semibold flex items-center justify-between ${
                isDark
                  ? 'bg-[#14171D] border-[#059669] text-[#F3F4F6]'
                  : 'bg-[#FFFFFF] border-[#059669] text-[#111318]'
              }`}
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                <span>{toastMsg}</span>
              </div>
              <button type="button" onClick={() => setToastMsg('')}>
                <X className="w-3.5 h-3.5 opacity-60" />
              </button>
            </div>
          </div>
        )}

        {/* ================================================================
            KONTEN UTAMA BERDASARKAN TAB AKTIF
        ================================================================ */}
        <main className="flex-1 p-3 pb-24">
          {activeTab === 'tracker' && (
            <div className="space-y-3">
              {/* 1. Kanvas Peta Vektor Jejak */}
              <TrailCanvas
                theme={theme}
                points={points}
                waypoints={waypoints}
                currentPos={currentPos}
                heading={heading}
                referenceRoute={referenceRoute}
              />

              {/* 2. Kartu Telemetri Ringkas (Grid 2x2) */}
              <div className="grid grid-cols-2 gap-2">
                {/* Sel 1: Jarak Tempuh */}
                <div
                  className={`p-3 rounded-lg border ${
                    isDark
                      ? 'bg-[#14171D] border-[#252A34]'
                      : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  <div
                    className={`text-[11px] font-semibold uppercase tracking-wide ${
                      isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                    }`}
                  >
                    Jarak Tempuh
                  </div>
                  <div className="text-xl font-extrabold tabular-nums mt-0.5 leading-tight">
                    {formatDistance(telemetry.totalDistance)}
                  </div>
                  <div
                    className={`text-[11px] tabular-nums mt-1 ${
                      isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                    }`}
                  >
                    Laju {telemetry.speedKmh} km/jam
                  </div>
                </div>

                {/* Sel 2: Ketinggian & Total Tanjakan */}
                <div
                  className={`p-3 rounded-lg border ${
                    isDark
                      ? 'bg-[#14171D] border-[#252A34]'
                      : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  <div
                    className={`text-[11px] font-semibold uppercase tracking-wide ${
                      isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                    }`}
                  >
                    Elevasi & Tanjakan
                  </div>
                  <div className="text-xl font-extrabold tabular-nums mt-0.5 leading-tight">
                    {currentPos || points.length > 0 ? `${telemetry.currentEle} mdpl` : '-- mdpl'}
                  </div>
                  <div className="text-[11px] font-bold tabular-nums mt-1 text-[#059669]">
                    +{telemetry.totalAscent} m tanjakan
                  </div>
                </div>

                {/* Sel 3: Durasi Perjalanan */}
                <div
                  className={`p-3 rounded-lg border ${
                    isDark
                      ? 'bg-[#14171D] border-[#252A34]'
                      : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                      }`}
                    >
                      Durasi
                    </span>
                    <Clock
                      className={`w-3.5 h-3.5 ${
                        recordStatus === 'recording'
                          ? 'text-[#EA580C]'
                          : isDark
                          ? 'text-[#9CA3AF]'
                          : 'text-[#585F6B]'
                      }`}
                    />
                  </div>
                  <div className="text-xl font-extrabold tabular-nums mt-0.5 leading-tight">
                    {formatDuration(elapsedSeconds)}
                  </div>
                  <div
                    className={`text-[11px] font-semibold mt-1 ${
                      recordStatus === 'recording'
                        ? 'text-[#EA580C]'
                        : recordStatus === 'paused'
                        ? 'text-[#D97706]'
                        : isDark
                        ? 'text-[#9CA3AF]'
                        : 'text-[#585F6B]'
                    }`}
                  >
                    {recordStatus === 'recording'
                      ? 'Merekam Jejak'
                      : recordStatus === 'paused'
                      ? 'Dijeda'
                      : 'Siap Rekam'}
                  </div>
                </div>

                {/* Sel 4: Koordinat GPS + Salin 1-Ketukan */}
                <div
                  className={`p-3 rounded-lg border flex flex-col justify-between ${
                    isDark
                      ? 'bg-[#14171D] border-[#252A34]'
                      : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                      }`}
                    >
                      Koordinat
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCoordinates}
                      disabled={!currentPos}
                      title="Salin Koordinat Darurat"
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold transition-colors ${
                        copiedCoords
                          ? 'bg-[#059669] border-[#059669] text-white'
                          : isDark
                          ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6] hover:border-[#EA580C]'
                          : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318] hover:border-[#EA580C]'
                      }`}
                    >
                      {copiedCoords ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>
                  </div>

                  {currentPos ? (
                    <div className="mt-1 space-y-0.5 text-xs font-bold tabular-nums leading-snug">
                      <div>{currentPos.lat.toFixed(6)}°</div>
                      <div>{currentPos.lon.toFixed(6)}°</div>
                    </div>
                  ) : (
                    <div
                      className={`text-xs font-semibold tabular-nums mt-1 ${
                        isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                      }`}
                    >
                      --.------°
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Kontrol Aksi Utama (Ramah Ibu Jari) */}
              <div
                className={`p-3 rounded-lg border space-y-2.5 ${
                  isDark
                    ? 'bg-[#14171D] border-[#252A34]'
                    : 'bg-[#FFFFFF] border-[#D6D9DF]'
                }`}
              >
                {/* Tombol Utama: Tandai Titik (Waypoint) */}
                <button
                  type="button"
                  onClick={() => setShowWaypointSheet(true)}
                  className="w-full py-3 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] active:bg-[#9A3412] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <MapPin className="w-4 h-4" />
                  <span>Tandai Titik (Waypoint)</span>
                  {waypoints.length > 0 && (
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-black/25 text-xs tabular-nums">
                      {waypoints.length}
                    </span>
                  )}
                </button>

                {/* Baris Kontrol Mulai / Jeda / Lanjut / Selesai Rekam Jalur */}
                {recordStatus === 'idle' && (
                  <button
                    type="button"
                    onClick={handleStartOrResume}
                    className="w-full py-3 px-4 rounded-lg bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Mulai Rekam Jalur</span>
                  </button>
                )}

                {recordStatus === 'recording' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handlePause}
                      className="py-2.5 px-3 rounded-lg border-2 border-[#D97706] text-[#D97706] hover:bg-[#D97706] hover:text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Pause className="w-4 h-4" />
                      <span>Jeda</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenFinishSheet}
                      className={`py-2.5 px-3 rounded-lg border font-bold text-sm flex items-center justify-center gap-1.5 transition-colors ${
                        isDark
                          ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
                          : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318] hover:bg-[#E5E7EB]'
                      }`}
                    >
                      <Square className="w-4 h-4 fill-current" />
                      <span>Selesai</span>
                    </button>
                  </div>
                )}

                {recordStatus === 'paused' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleStartOrResume}
                      className="py-2.5 px-3 rounded-lg bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Lanjutkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenFinishSheet}
                      className={`py-2.5 px-3 rounded-lg border font-bold text-sm flex items-center justify-center gap-1.5 transition-colors ${
                        isDark
                          ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6] hover:bg-[#1E232C]'
                          : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318] hover:bg-[#E5E7EB]'
                      }`}
                    >
                      <Square className="w-4 h-4 fill-current" />
                      <span>Selesai</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Daftar Ringkas Waypoint Sesi Aktif */}
              {waypoints.length > 0 && (
                <div
                  className={`p-3 rounded-lg border ${
                    isDark
                      ? 'bg-[#14171D] border-[#252A34]'
                      : 'bg-[#FFFFFF] border-[#D6D9DF]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold">
                      Waypoint Ditandai ({waypoints.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('compass')}
                      className="text-xs font-bold text-[#EA580C] hover:underline"
                    >
                      Buka Kompas Target →
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {waypoints.map((w) => {
                      const cat = WAYPOINT_CATEGORIES.find((c) => c.id === w.category);
                      const IconComp = cat ? cat.icon : MapPin;
                      return (
                        <div
                          key={w.id}
                          className={`px-2.5 py-2 rounded border flex items-center justify-between gap-2 text-xs ${
                            isDark
                              ? 'bg-[#0C0E11] border-[#252A34]'
                              : 'bg-[#F5F5F2] border-[#D6D9DF]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <IconComp
                              className={`w-3.5 h-3.5 shrink-0 ${
                                w.category === 'parkir' ? 'text-[#059669]' : 'text-[#EA580C]'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{w.name}</div>
                              {w.note && w.note !== w.name && (
                                <div
                                  className={`text-[11px] truncate ${
                                    isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                                  }`}
                                >
                                  {w.note}
                                </div>
                              )}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold tabular-nums shrink-0 ${
                              isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                            }`}
                          >
                            {Math.round(w.ele ?? 0)} mdpl
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'compass' && (
            <CompassAndElevationTab
              theme={theme}
              points={points}
              waypoints={waypoints}
              referenceRoute={referenceRoute}
              currentPos={currentPos}
              heading={heading}
              hasDeviceCompass={hasDeviceCompass}
              onAdjustManualHeading={(deg) => setHeading(deg)}
            />
          )}

          {activeTab === 'history' && (
            <HistoryAndGPXTab
              theme={theme}
              activePoints={points}
              activeWaypoints={waypoints}
              history={history}
              referenceRoute={referenceRoute}
              onExportActiveGPX={() =>
                triggerDownloadGPX({
                  name: `Jejak_Aktif_${new Date().toLocaleDateString('id-ID')}`,
                  points,
                  waypoints,
                  createdAt: points[0]?.time || new Date().toISOString(),
                })
              }
              onExportHistoryGPX={(item) => triggerDownloadGPX(item)}
              onImportGPXFile={handleImportGPXFile}
              onClearReference={() => {
                setReferenceRoute(null);
                showToast('Rute panduan dihapus.');
              }}
              onLoadHistoryAsReference={handleLoadHistoryAsReference}
              onDeleteHistoryItem={handleDeleteHistoryItem}
            />
          )}
        </main>

        {/* ================================================================
            NAVIGASI BAWAH 3 TAB BERSIH
        ================================================================ */}
        <nav
          className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-20 border-t grid grid-cols-3 ${
            isDark
              ? 'bg-[#14171D] border-[#252A34]'
              : 'bg-[#FFFFFF] border-[#D6D9DF]'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('tracker')}
            className={`py-2.5 px-2 flex flex-col items-center justify-center gap-1 text-xs font-bold transition-colors ${
              activeTab === 'tracker'
                ? 'text-[#EA580C]'
                : isDark
                ? 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                : 'text-[#585F6B] hover:text-[#111318]'
            }`}
          >
            <Navigation className="w-4 h-4" />
            <span>Peta Jejak</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('compass')}
            className={`py-2.5 px-2 flex flex-col items-center justify-center gap-1 text-xs font-bold border-x transition-colors ${
              isDark ? 'border-[#252A34]' : 'border-[#D6D9DF]'
            } ${
              activeTab === 'compass'
                ? 'text-[#EA580C]'
                : isDark
                ? 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                : 'text-[#585F6B] hover:text-[#111318]'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>Kompas & Elevasi</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-2.5 px-2 flex flex-col items-center justify-center gap-1 text-xs font-bold transition-colors ${
              activeTab === 'history'
                ? 'text-[#EA580C]'
                : isDark
                ? 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                : 'text-[#585F6B] hover:text-[#111318]'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Riwayat & GPX</span>
          </button>
        </nav>

        {/* ================================================================
            LEMBAR PILIH CEPAT WAYPOINT (MODAL / BOTTOM SHEET)
        ================================================================ */}
        {showWaypointSheet && (
          <div className="fixed inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center p-3">
            <div
              className={`w-full max-w-md rounded-lg border p-4 ${
                isDark
                  ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
                  : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#EA580C]" />
                  <h3 className="text-sm font-extrabold">Tandai Titik (Waypoint)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWaypointSheet(false)}
                  className="p-1 rounded hover:opacity-75"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Grid 6 Kategori Ikon Garis Crisp */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                {WAYPOINT_CATEGORIES.map((cat) => {
                  const IconComp = cat.icon;
                  const selected = wptCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setWptCategory(cat.id)}
                      className={`p-2.5 rounded border text-left flex items-center gap-2 text-xs font-bold transition-colors ${
                        selected
                          ? 'bg-[#EA580C] border-[#EA580C] text-white'
                          : isDark
                          ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6] hover:border-[#585F6B]'
                          : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318] hover:border-[#9CA3AF]'
                      }`}
                    >
                      <IconComp className="w-4 h-4 shrink-0" />
                      <span className="truncate">{cat.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Input Nama / Catatan Singkat */}
              <div className="mb-3">
                <label
                  className={`block text-[11px] font-semibold mb-1 ${
                    isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                  }`}
                >
                  Nama atau Catatan Singkat (Opsional)
                </label>
                <input
                  type="text"
                  value={wptNote}
                  onChange={(e) => setWptNote(e.target.value)}
                  placeholder="Contoh: Simpang Kanan ke Puncak / Mata Air"
                  className={`w-full px-3 py-2.5 rounded border text-sm focus:outline-none focus:border-[#EA580C] ${
                    isDark
                      ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6]'
                      : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318]'
                  }`}
                />
              </div>

              {/* Info Koordinat yang Akan Disimpan */}
              {currentPos && (
                <div
                  className={`mb-3 px-3 py-2 rounded border text-[11px] tabular-nums flex items-center justify-between ${
                    isDark
                      ? 'bg-[#0C0E11] border-[#252A34] text-[#9CA3AF]'
                      : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#585F6B]'
                  }`}
                >
                  <span>
                    {currentPos.lat.toFixed(6)}°, {currentPos.lon.toFixed(6)}°
                  </span>
                  <span className="font-bold">{Math.round(currentPos.ele ?? 0)} mdpl</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowWaypointSheet(false)}
                  className={`py-2.5 px-3 rounded border text-xs font-bold ${
                    isDark
                      ? 'border-[#252A34] text-[#9CA3AF]'
                      : 'border-[#D6D9DF] text-[#585F6B]'
                  }`}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveWaypoint}
                  className="py-2.5 px-3 rounded bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Simpan Waypoint</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================
            LEMBAR KONFIRMASI SELESAI & SIMPAN RUTE
        ================================================================ */}
        {showFinishSheet && (
          <div className="fixed inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center p-3">
            <div
              className={`w-full max-w-md rounded-lg border p-4 ${
                isDark
                  ? 'bg-[#14171D] border-[#252A34] text-[#F3F4F6]'
                  : 'bg-[#FFFFFF] border-[#D6D9DF] text-[#111318]'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-extrabold">Selesaikan & Simpan Jalur</h3>
                <button
                  type="button"
                  onClick={() => setShowFinishSheet(false)}
                  className="p-1 rounded hover:opacity-75"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p
                className={`text-xs mb-3 ${
                  isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                }`}
              >
                Simpan rekaman jalur ini ke Riwayat lokal agar dapat diekspor menjadi file `.GPX`
                kapan saja.
              </p>

              <div className="mb-3">
                <label
                  className={`block text-[11px] font-semibold mb-1 ${
                    isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'
                  }`}
                >
                  Nama Rute Perjalanan
                </label>
                <input
                  type="text"
                  value={trackTitleInput}
                  onChange={(e) => setTrackTitleInput(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded border text-sm font-semibold focus:outline-none focus:border-[#EA580C] ${
                    isDark
                      ? 'bg-[#0C0E11] border-[#252A34] text-[#F3F4F6]'
                      : 'bg-[#F5F5F2] border-[#D6D9DF] text-[#111318]'
                  }`}
                />
              </div>

              <div
                className={`grid grid-cols-3 gap-2 p-2.5 rounded border mb-3 text-center text-xs ${
                  isDark
                    ? 'bg-[#0C0E11] border-[#252A34]'
                    : 'bg-[#F5F5F2] border-[#D6D9DF]'
                }`}
              >
                <div>
                  <div className={`text-[10px] ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>
                    Jarak
                  </div>
                  <div className="font-bold tabular-nums">
                    {formatDistance(telemetry.totalDistance)}
                  </div>
                </div>
                <div>
                  <div className={`text-[10px] ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>
                    Tanjakan
                  </div>
                  <div className="font-bold tabular-nums text-[#059669]">
                    +{telemetry.totalAscent} m
                  </div>
                </div>
                <div>
                  <div className={`text-[10px] ${isDark ? 'text-[#9CA3AF]' : 'text-[#585F6B]'}`}>
                    Durasi
                  </div>
                  <div className="font-bold tabular-nums">
                    {formatDuration(elapsedSeconds)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowFinishSheet(false)}
                  className={`py-2.5 px-3 rounded border text-xs font-bold ${
                    isDark
                      ? 'border-[#252A34] text-[#9CA3AF]'
                      : 'border-[#D6D9DF] text-[#585F6B]'
                  }`}
                >
                  Kembali Rekam
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSaveAndReset}
                  className="py-2.5 px-3 rounded bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold"
                >
                  Simpan ke Riwayat
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
