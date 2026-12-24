/*
 * The kill switch of the no-browser renderer. The graphics card dropped off the bus three times under test load ("GPU is lost", only a reboot helps).
 * A second process (tools/live-audit/gpu-guard.mjs watch --pid) reads the card every 250 ms and ends this one when it is over 60 % load, 230 W or 72 C for 2 s, or gives no reading for 3 s.
 * Here: refuses to start on a busy or silent card, adds a pause while the load is over 40 %, and stops when the guard itself is gone. Never raise these limits.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SLOT = '90', /* not a browser slot: its own beat and log */
 BEAT = join(tmpdir(), `forest-gpu-guard-${SLOT}.beat`),
 sleep = ms => new Promise(r => setTimeout(r, ms)),
 read = () => { try { return JSON.parse(readFileSync(BEAT, 'utf8')); } catch { return null; } };
let guard = null, log = '';

const quit = why => {
 process.stdout.write('stopped for the graphics card: ' + why + '\n');
 process.exit(2);
};
export async function guardStart() {
 const old = read();
 if (old && Date.now() - old.t < 2000) quit('another no-browser render is running, one at a time');
 rmSync(BEAT, { force: true });
 guard = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '..', 'live-audit', 'gpu-guard.mjs'), 'watch', '--pid', String(process.pid)], { env: { ...process.env, QUICKD_SLOT: SLOT }, windowsHide: true });
 guard.stdout.on('data', d => { log += d; if (/KILLED/.test(log)) process.stdout.write(log.match(/KILLED.*/)[0] + '\n'); });
 process.on('exit', () => guard.kill());
 for (let i = 0; i < 40 && !read(); i++) await sleep(250);
 if (!read()) quit('the guard gave no reading');
 await sleep(2000); /* one full window */
 if (read().util > 30) quit(`it is busy with something else (${read().util} %)`);
}
/* after every frame: the rest, longer while the card is over 40 % */
export async function rest(ms) {
 await sleep(ms);
 if (!guard) return;
 for (let i = 0; ; i++) {
  const b = read();
  if (guard.exitCode !== null || (b && Date.now() - b.t > 5000 && !existsSync(BEAT))) quit('the guard is gone');
  if (!b || b.util <= 40 || i > 20) return;
  await sleep(300);
 }
}
export const peak = () => read()?.peak ?? [];
