/* Runs the parts of a long check side by side, each in its own node process: runParts(file, args, parts) starts `node file ...args part` for every part, at most JOBS (default 4) at once, prints each part's lines when it ends and
   sets the exit code. A check calls it when no part is named, so `node tools/graph/x-check.mjs` still checks everything and `... part` checks one part alone. */
import { spawn } from 'node:child_process';
export async function runParts(file, args, parts, jobs = +(process.env.JOBS ?? 4)) {
 const q = [...parts], t0 = performance.now(), bad = [], sec = t => ((performance.now() - t) / 1000).toFixed(0);
 const one = async () => { for (let p; (p = q.shift()) != null; ) await new Promise(done => { const t = performance.now(), c = spawn(process.execPath, [file, ...args, p], { stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; c.stdout.on('data', d => (o += d)); c.stderr.on('data', d => (o += d)); c.on('close', code => { console.log(`== ${p}: ${code ? 'FAILED' : 'ok'}, ${sec(t)} s\n${o.trimEnd()}`); if (code) bad.push(p); done(); }); }); };
 await Promise.all(Array.from({ length: Math.min(jobs, parts.length) }, one));
 console.log(bad.length ? `${bad.length} of ${parts.length} parts FAILED: ${bad.join(', ')}` : `all ${parts.length} parts ok, ${sec(t0)} s`);
 process.exitCode = bad.length ? 1 : 0;
}
