// Pencocokan posisi pengguna terhadap rute panduan (tanpa dependensi, bisa diuji terpisah)
const RAD = Math.PI / 180;
const EARTH = 6371000;

function haversine(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function buildRouteInfo(points) {
  if (!points || points.length < 2) return null;
  const lat0 = points[0].lat;
  const lon0 = points[0].lon;
  const cosLat = Math.cos(lat0 * RAD);
  const xy = points.map((p) => ({
    x: (p.lon - lon0) * 111320 * cosLat,
    y: (p.lat - lat0) * 111320,
  }));
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(
      cum[i - 1] + haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon)
    );
  }
  return { points, xy, cum, total: cum[cum.length - 1], lat0, lon0, cosLat };
}

// lastAlong = jarak di sepanjang rute pada pencocokan sebelumnya (agar jalur pergi-pulang yang
// berimpit tidak tertukar). null = belum ada.
export function matchRoute(info, pos, lastAlong = null) {
  const { xy, cum, lat0, lon0, cosLat } = info;
  const px = (pos.lon - lon0) * 111320 * cosLat;
  const py = (pos.lat - lat0) * 111320;

  const search = (from, to) => {
    let best = null;
    for (let i = 0; i < xy.length - 1; i++) {
      if (cum[i + 1] < from || cum[i] > to) continue;
      const ax = xy[i].x;
      const ay = xy[i].y;
      const vx = xy[i + 1].x - ax;
      const vy = xy[i + 1].y - ay;
      const len2 = vx * vx + vy * vy;
      let t = len2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / len2 : 0;
      t = Math.min(Math.max(t, 0), 1);
      const cx = ax + t * vx;
      const cy = ay + t * vy;
      const d = Math.hypot(px - cx, py - cy);
      // sedikit hukuman untuk titik yang berada di belakang posisi sebelumnya (jalur pergi-pulang berimpit)
      const along = cum[i] + t * (cum[i + 1] - cum[i]);
      const score = d + (lastAlong !== null && along < lastAlong - 30 ? 20 : 0);
      if (!best || score < best.score) best = { d, score, i, t, cx, cy };
    }
    return best;
  };

  const local = lastAlong !== null ? search(lastAlong - 150, lastAlong + 1000) : null;
  const global = !local || local.d > 30 ? search(-Infinity, Infinity) : null;
  let best = local;
  if (global && (!local || global.score + 25 < local.score)) best = global;

  const segLen = cum[best.i + 1] - cum[best.i];
  return {
    i: best.i,
    t: best.t,
    along: cum[best.i] + best.t * segLen,
    offRoute: best.d,
    lat: lat0 + best.cy / 111320,
    lon: lon0 + best.cx / (111320 * cosLat),
  };
}
