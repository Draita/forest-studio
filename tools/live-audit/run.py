"""Live vs Render audit capture in headless Edge (own throwaway profile).
py tools/live-audit/run.py <round> [scenes ...] [--spp 64] [--no-pt] [--out dir] [--port 8771]
Writes <out>/<round>/<scene>_live.png, <scene>_pt.png and times.txt (Live GPU ms per frame).
--video N [--moves still,strafe,dolly,turn]: instead record N Live frames per camera move (video.js) into <round>/<scene>_<move>/; then run consistency.py on <round>.
--motion [--moves hold,micro,slow,stop,orbit] [--capw 0]: record the camera-motion sequences through the real moving pipeline (motion.js), then score them (motion.py)."""
import argparse, os, shutil, socket, subprocess, sys, tempfile, time, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
a = argparse.ArgumentParser()
a.add_argument('round')
a.add_argument('scenes', nargs='*')
a.add_argument('--spp', type=int, default=64)
a.add_argument('--no-pt', action='store_true')
a.add_argument('--settle', type=int, default=40)
a.add_argument('--out', default=os.path.join(ROOT, 'shots', 'live'))
a.add_argument('--port', type=int, default=8771)
a.add_argument('--video', type=int, default=0, help='record N Live frames per camera move instead of stills')
a.add_argument('--perf', type=int, default=0, help='time N Live frames per effect configuration (perf.js) instead of capturing')
a.add_argument('--motion', action='store_true', help='record motion.js sequences and score them with motion.py')
a.add_argument('--moves', default='', help='comma list of video.js moves (default: all)')
a.add_argument('--capw', default='', help='--motion frame width: 0 = the canvas size (default 960)')
a.add_argument('--cdp', type=int, default=0, help='open the DevTools protocol on this port (tools/live-audit/cdpprof.mjs profiles the CPU)')
a.add_argument('--var', action='append', default=[], help='name=js: run js in the app, then capture into <round>/<name>; repeatable')
o = a.parse_args()
EDGE = next(p for p in [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe'] if os.path.exists(p))
out = os.path.abspath(o.out)
done = os.path.join(out, '_done.txt')
for port in (8794, o.port):  # a sink or server left over from another run would take the uploads or serve the page
    for host in ('127.0.0.1', '::1'):
        try:
            socket.create_connection((host, port), 0.5).close()
            sys.exit(f'port {port} is in use: stop the other live-audit run (or pass --port)')
        except OSError:
            pass
if os.path.exists(done):
    os.remove(done)
sink = subprocess.Popen([sys.executable, os.path.join(ROOT, 'tools', 'live-audit', 'sink.py'), out, '8794'], stderr=subprocess.DEVNULL)
vite = subprocess.Popen(['node', os.path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', str(o.port), '--strictPort'], cwd=ROOT, stdout=subprocess.DEVNULL)
prof = tempfile.mkdtemp(prefix='fs-live-')
browser = None
try:
    time.sleep(3)
    scenes = o.scenes or ['Fog Grove', 'Hill Line', 'Still Water', 'Forest Path']
    url = f'http://localhost:{o.port}/tools/live-audit/page.html?' + urllib.parse.urlencode({'round': o.round, 'scenes': '|'.join(scenes), 'spp': o.spp, 'pt': 0 if o.no_pt else 1, 'settle': o.settle, 'vars': ';;'.join(v.strip().rstrip(';') for v in o.var), 'video': o.video or '', 'perf': o.perf or '', 'motion': 1 if o.motion else '', 'moves': o.moves, 'capw': o.capw})
    print(url, flush=True)
    browser = subprocess.Popen([EDGE, '--headless=new', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-gpu-vsync', '--no-first-run', '--window-size=2050,1400', '--force_high_performance_gpu', '--user-data-dir=' + prof] + ([f'--remote-debugging-port={o.cdp}'] if o.cdp else []) + [url], stderr=subprocess.DEVNULL)
    t = time.time()
    while not os.path.exists(done) and time.time() - t < 3 * 3600:
        time.sleep(1)
    print(open(done).read() if os.path.exists(done) else 'timed out', '\n->', os.path.join(out, o.round))
finally:
    if browser:
        # Edge hands off to a new process, so neither terminate() nor a taskkill of browser.pid stops the tree: kill every Edge process on this run's profile
        ps = "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -like '*%s*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" % os.path.basename(prof)
        subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True)
        time.sleep(1)
    shutil.rmtree(prof, ignore_errors=True)
    vite.terminate()
    sink.terminate()
if o.motion:
    sys.exit(subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'live-audit', 'motion.py'), os.path.join(out, o.round)]).returncode)
