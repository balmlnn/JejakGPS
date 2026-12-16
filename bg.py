import json, pathlib, sys

# ---------- package.json: tambah plugin ----------
pk = pathlib.Path('package.json')
pj = json.loads(pk.read_text(encoding='utf-8'))
pj['dependencies']['@capacitor-community/background-geolocation'] = '1.2.26'
pj['dependencies']['@capacitor/local-notifications'] = '^7.0.0'
pk.write_text(json.dumps(pj, indent=1), encoding='utf-8')

# ---------- capacitor.config.json: cegah GPS berhenti setelah 5 menit di background ----------
cf = pathlib.Path('capacitor.config.json')
cj = json.loads(cf.read_text(encoding='utf-8'))
cj.setdefault('android', {})['useLegacyBridge'] = True
cf.write_text(json.dumps(cj, indent=1), encoding='utf-8')

# ---------- App.jsx ----------
app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

def swap(old, new):
    global code
    if code.count(old) != 1:
        sys.exit('Penanda tidak ditemukan/ganda: ' + old)
    code = code.replace(old, new, 1)

swap("import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';",
     "import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';\n"
     "import { Capacitor, registerPlugin } from '@capacitor/core';\n"
     "import { LocalNotifications } from '@capacitor/local-notifications';")

swap("const STORAGE_KEYS = {",
     "const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');\n"
     "const STORAGE_KEYS = {")

NATIVE = r'''// GPS NATIVE ANDROID (tetap jalan saat layar mati / app di background)
  const ingestRef = useRef(null);
  const statusRef = useRef('idle');
  ingestRef.current = ingestPositionFix;
  statusRef.current = recordStatus;
  const isRecording = recordStatus === 'recording';

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    let watcherId = null;
    let cancelled = false;

    const start = async () => {
      if (isRecording) {
        try {
          await LocalNotifications.requestPermissions();
        } catch {
          // Abaikan: notifikasi hanya penanda, layanan GPS tetap jalan
        }
      }
      if (cancelled) return;
      const options = { requestPermissions: true, stale: false, distanceFilter: 0 };
      if (isRecording) {
        options.backgroundTitle = 'JejakGPS aktif';
        options.backgroundMessage = 'Merekam jalur pendakian Anda.';
      }
      const id = await BackgroundGeolocation.addWatcher(options, (location, error) => {
        if (error) {
          if (error.code === 'NOT_AUTHORIZED') {
            setGpsError('Izin lokasi ditolak. Aktifkan GPS pada pengaturan perangkat Anda.');
          }
          return;
        }
        if (!location) return;
        setGpsError('');
        const fix = {
          lat: location.latitude,
          lon: location.longitude,
          ele: typeof location.altitude === 'number' ? location.altitude : 0,
          accuracy: Math.round(location.accuracy || 10),
          speed: typeof location.speed === 'number' && location.speed >= 0 ? location.speed : 0,
          time: new Date(location.time || Date.now()).toISOString(),
        };
        if (ingestRef.current) ingestRef.current(fix, statusRef.current === 'recording');
      });
      if (cancelled) BackgroundGeolocation.removeWatcher({ id });
      else watcherId = id;
    };

    start().catch(() => setGpsError('Gagal memulai GPS perangkat.'));
    return () => {
      cancelled = true;
      if (watcherId !== null) BackgroundGeolocation.removeWatcher({ id: watcherId });
    };
  }, [isRecording]);

  '''
swap("// LOOP GPS PERANGKAT ASLI (navigator.geolocation.watchPosition)",
     NATIVE + "// LOOP GPS PERANGKAT ASLI (navigator.geolocation.watchPosition)")

# GPS browser hanya dipakai di luar aplikasi Android
swap("if (!('geolocation' in navigator)) {",
     "if (Capacitor.isNativePlatform()) return undefined;\n    if (!('geolocation' in navigator)) {")

app.write_text(code, encoding='utf-8')
print('GPS background terpasang')
