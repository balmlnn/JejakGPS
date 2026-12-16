import pathlib, sys

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

def swap(old, new):
    global code
    if code.count(old) != 1:
        sys.exit('Penanda tidak ditemukan/ganda: ' + old)
    code = code.replace(old, new, 1)

# 1. Kompas Android: sensor absolut dikirim lewat event 'deviceorientationabsolute'
swap("} else if (event.absolute && typeof event.alpha === 'number') {",
     "} else if ((event.type === 'deviceorientationabsolute' || event.absolute) && typeof event.alpha === 'number') {")
swap("window.addEventListener('deviceorientation', handleOrientation, true);",
     "window.addEventListener('deviceorientationabsolute', handleOrientation, true);\n"
     "    window.addEventListener('deviceorientation', handleOrientation, true);")
swap("return () => window.removeEventListener('deviceorientation', handleOrientation, true);",
     "return () => {\n"
     "      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);\n"
     "      window.removeEventListener('deviceorientation', handleOrientation, true);\n"
     "    };")

# 2. Heading GPS hanya dipakai bila tidak ada sensor kompas dan sedang bergerak
swap("if (typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)) {",
     "if (!hasDeviceCompass && pos.coords.speed > 1 && typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)) {")

app.write_text(code, encoding='utf-8')
print('Perbaikan kompas terpasang')
