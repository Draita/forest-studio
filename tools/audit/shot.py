"""One-command render export: starts the dev server and the upload sink, opens the shot page,
waits for the path-traced renders and stops everything.
py tools/audit/shot.py "Fog Grove" ["Hill Line" river ...] [--spp 20] [--out shots_dir] [--port 8806] [--show | --no-open]
py tools/audit/shot.py --graph r1 [scene ...]   L6 render diff capture (see tools/audit/graph-render.js), then node tools/audit/graph-render-diff.mjs r1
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
a.add_argument('--graph', metavar='ROUND', help='L6 render diff capture (graph-render.js): close/mid/wide of every graph domain + tree species, editor renders; scene names after it limit the run. Images: <out>/shots/graph/<ROUND>/')
a.add_argument('--perf', action='store_true', help='speed check (perf.html): triangles + editor frame ms per preset, no images')
a.add_argument('--no-open', action='store_true')
a.add_argument('--stall', type=int, default=900, help='seconds with no new image before the run counts as stuck (0 = off)')
EDGE = next((p for p in [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe', shutil.which('msedge') or ''] if p and os.path.exists(p)), None)
o = a.parse_args()


def job():
    """A Windows job that kills every process started through spawn() (vite, sink, Edge and its GPU tree) when this script ends, even on a crash or kill."""
    if os.name != 'nt':
        return None
    import ctypes
    from ctypes import wintypes as w
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.CreateJobObjectW.restype = w.HANDLE
    k.GetCurrentProcess.restype = w.HANDLE
    k.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
    k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    class Basic(ctypes.Structure):
        _fields_ = [('a', ctypes.c_int64), ('b', ctypes.c_int64), ('LimitFlags', w.DWORD), ('c', ctypes.c_size_t), ('d', ctypes.c_size_t), ('e', w.DWORD), ('f', ctypes.c_size_t), ('g', w.DWORD), ('h', w.DWORD)]
    class Ext(ctypes.Structure):
        _fields_ = [('Basic', Basic), ('io', ctypes.c_uint64 * 6), ('m', ctypes.c_size_t * 4)]
    h = k.CreateJobObjectW(None, None)
    info = Ext()
    info.Basic.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    k.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info))  # 9 = JobObjectExtendedLimitInformation
    return k, h  # the handle stays open for the life of this process


JOB = job()


def spawn(cmd, **kw):
    """Start suspended, put it in the job, then resume, so its children are born inside the job.
    Children of this script itself are not enough: the Store Python runs in a job with silent breakaway."""
    if not JOB:
        return subprocess.Popen(cmd, **kw)
    import ctypes
    p = subprocess.Popen(cmd, creationflags=0x4, **kw)  # CREATE_SUSPENDED
    JOB[0].AssignProcessToJobObject(JOB[1], int(p._handle))
    ctypes.WinDLL('ntdll').NtResumeProcess(ctypes.c_void_p(int(p._handle)))
    return p


def sweep(tag='fs-shot-'):
    """Kill every Edge process on a throwaway profile: Edge hands the page off to a new process, so the launcher PID's tree is not enough."""
    if os.name != 'nt':
        return
    q = "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | ? { $_.CommandLine -match '" + tag + "' } | Stop-Process -Id { $_.ProcessId } -Force -ErrorAction SilentlyContinue"
    subprocess.run(['powershell', '-NoProfile', '-Command', q], capture_output=True)


def newest(d):
    """(mtime, path) of the newest image under d, to spot a stuck run."""
    m = (0, '')
    for r, _, fs in os.walk(d):
        for f in fs:
            if f.endswith(('.png', '.jpg')):
                p = os.path.join(r, f)
                m = max(m, (os.path.getmtime(p), p))
    return m


sweep()
stuck = False
out = os.path.abspath(o.out)
done = os.path.join(out, 'shots', '_done.txt')
if os.path.exists(done):
    os.remove(done)
sink = spawn([sys.executable, os.path.join(ROOT, 'tools', 'audit', 'server.py'), out, '8793'], stderr=subprocess.DEVNULL)
vlog = tempfile.NamedTemporaryFile('w+', prefix='fs-vite-', suffix='.log', delete=False, encoding='utf8')
vite = spawn(['node', os.path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', str(o.port), '--strictPort'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=vlog)
prof = tempfile.mkdtemp(prefix='fs-shot-')
browser = None
try:
    time.sleep(3)
    if o.graph:
        url = f'http://localhost:{o.port}/tools/audit/graph-render.html?' + urllib.parse.urlencode({'round': o.graph, 'scene': '|'.join(o.scenes)})
    else:
        url = f'http://localhost:{o.port}/tools/audit/{"perf" if o.perf else "shot"}.html?' + urllib.parse.urlencode({'round': o.round, 'parts': '|'.join(o.scenes), 'spp': o.spp} if o.round else {'scene': '|'.join(o.scenes or ['Fog Grove']), 'spp': o.spp})
    print(url, flush=True)
    if o.show or (not o.no_open and not EDGE):
        webbrowser.open(url)
    elif not o.no_open:
        browser = spawn([EDGE, '--headless=new', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-first-run', '--window-size=1300,1000', '--user-data-dir=' + prof, url], stderr=subprocess.DEVNULL)
    t = last = time.time()
    seen = newest(out)
    while not os.path.exists(done) and time.time() - t < 3 * 3600:
        time.sleep(5)
        n = newest(out)
        if n != seen:
            seen, last = n, time.time()
        elif o.stall and not o.perf and time.time() - last > o.stall:
            stuck = True
            break
    if stuck:
        # stuck: no new image for --stall s (page exception, GPU hang, endless convergence); say where and why, exit 2
        vlog.flush()
        errs = [l.strip() for l in open(vlog.name, encoding='utf8', errors='replace') if 'Unhandled error' in l or 'Error:' in l and 'Pre-transform' not in l]
        print(f'STUCK: no new image for {o.stall}s. Last image: {seen[1] if seen[1] else "none"}')
        print('\n'.join(errs[-5:]) or 'no page error logged (GPU hang or slow convergence?)')
    else:
        print(open(done).read() if os.path.exists(done) else 'timed out', '\n->', os.path.join(out, 'shots'))
finally:
    if browser:
        sweep(os.path.basename(prof))  # this run's profile only; the job also kills it if we die first
    vite.terminate()
    sink.terminate()
    shutil.rmtree(prof, ignore_errors=True)
    vlog.close()
    os.remove(vlog.name)
sys.exit(2 if stuck else 0)
