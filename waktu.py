import pathlib, re, sys

app = pathlib.Path('src/App.jsx')
code = app.read_text(encoding='utf-8')

pattern = re.compile(
    r"useEffect\(\(\) => \{\s*if \(recordStatus !== 'recording'\) return;\s*"
    r"const timer = setInterval\(\(\) => \{\s*setElapsedSeconds\(\(prev\) => prev \+ 1\);\s*"
    r"\}, 1000\);\s*return \(\) => clearInterval\(timer\);\s*\}, \[recordStatus\]\);"
)

NEW = r'''const elapsedRef = useRef(0);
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
  }, [recordStatus]);'''

code, n = pattern.subn(lambda _: NEW, code, count=1)
if n != 1:
    sys.exit('Penanda timer durasi tidak ditemukan')
app.write_text(code, encoding='utf-8')
print('Timer durasi berbasis waktu terpasang')
