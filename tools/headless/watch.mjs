/* debug aid: a worker that, after `ms`, pauses the main thread through the inspector and prints where it is (for a frame that never returns) */
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import inspector from 'node:inspector';
import { writeSync } from 'node:fs';
export const watch = (ms = 40000) => new Worker(new URL(import.meta.url), { workerData: { ms } });
if (!isMainThread && workerData?.ms) {
 setTimeout(() => {
  const s = new inspector.Session();
  s.connectToMainThread();
  s.on('Debugger.paused', m => {
   const f = m.params.callFrames.slice(0, 22).map(c => `${c.functionName || '(anon)'} ${c.url.split('/').slice(-2).join('/').split('?')[0]}:${c.location.lineNumber + 1}`);
   writeSync(1, 'STUCK AT:\n' + f.join('\n') + '\n');
   s.post('Debugger.resume');
  });
  s.post('Debugger.enable', () => s.post('Debugger.pause'));
  setTimeout(() => writeSync(1, 'watchdog: main thread did not pause (stuck in native code)\n'), 8000);
 }, workerData.ms);
}
