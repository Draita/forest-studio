/* treeSpawn.js - browser only (Vite): the tree worker (treeWorker.js) as an inline blob worker, like core/spawn.js. main.js hands it to groupGeo.js treeWorkers. */
import TreeW from './treeWorker.js?worker&inline';

export const spawnTreeWorker = () => new TreeW();
