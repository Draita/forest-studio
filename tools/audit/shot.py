"""One-command render export: starts the dev server and the upload sink, opens the shot page,
waits for the path-traced renders and stops everything.
py tools/audit/shot.py "Fog Grove" ["Hill Line" river ...] [--spp 20] [--out shots_dir] [--port 8806] [--show | --no-open]
Scenes are preset names or audit part names (tools/audit/scenes.js). Images land in <out>/shots/<scene>.png.
Renders in headless Edge (own throwaway profile, works with no window in view); --show opens your default browser instead,
--no-open only prints the URL."""
import argparse, os, shutil, subprocess, sys, tempfile, time, urllib.parse, webbrowser

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
a = argparse.ArgumentParser()
a.add_argument('scenes', nargs='*')
a.add_argument('--spp', type=int, default=20)
a.add_argument('--out', default=os.path.join(ROOT, 'shots'))
a.add_argument('--port', type=int, default=8806)
a.add_argument('--round', type=int, help='run an audit capture round (all parts, or the scenes given as part names)')
a.add_argument('--show', action='store_true')
a.add_argument('--no-open', action='store_true')
EDGE = next((p for p in [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe', shutil.which('msedge') or ''] if p and os.path.exists(p)), None)
o = a.parse_args()
out = os.path.abspath(o.out)
done = os.path.join(out, 'shots', '_done.txt')
if os.path.exists(done):
    os.remove(done)
sink = subprocess.Popen([sys.executable, os.path.join(ROOT, 'tools', 'audit', 'server.py'), out, '8793'], stderr=subprocess.DEVNULL)
vite = subprocess.Popen(['node', os.path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', str(o.port), '--strictPort'], cwd=ROOT, stdout=subprocess.DEVNULL)
try:
    time.sleep(3)
    url = f'http://localhost:{o.port}/tools/audit/shot.html?' + urllib.parse.urlencode({'round': o.round, 'parts': '|'.join(o.scenes), 'spp': o.spp} if o.round else {'scene': '|'.join(o.scenes or ['Fog Grove']), 'spp': o.spp})
    print(url, flush=True)
    prof = tempfile.mkdtemp(prefix='fs-shot-')
    browser = None
    if o.show or (not o.no_open and not EDGE):
        webbrowser.open(url)
    elif not o.no_open:
        browser = subprocess.Popen([EDGE, '--headless=new', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-first-run', '--window-size=1300,1000', '--user-data-dir=' + prof, url], stderr=subprocess.DEVNULL)
    t = time.time()
    while not os.path.exists(done) and time.time() - t < 3 * 3600:
        time.sleep(1)
    print(open(done).read() if os.path.exists(done) else 'timed out', '\n->', os.path.join(out, 'shots'))
finally:
    if browser:
        subprocess.run(['taskkill', '/PID', str(browser.pid), '/T', '/F'], capture_output=True)  # terminate() leaves Edge's child tree holding VRAM
        time.sleep(1)
    shutil.rmtree(prof, ignore_errors=True)
    vite.terminate()
    sink.terminate()
