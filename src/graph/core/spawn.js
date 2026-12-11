/* spawn.js - browser only (Vite): the node worker as an inline blob worker, so the single-file build needs no second file. main.js hands it to createWorld({ spawnWorker }). */
import Pure from './worker.js?worker&inline';

export const spawnWorker = () => new Pure();
