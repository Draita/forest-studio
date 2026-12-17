/*
 * roofs/skeleton - hipped roof over any simple outline from the straight skeleton (npm `straight-skeleton` 1.1.0, StrandedKitty, MIT, pure TS).
 * Roof height of a plan point = (distance to the nearest wall line - overhang) * tan(pitch); the outline is first grown by the overhang.
 * Falls back to null when the skeleton throws (self-touching or degenerate rings); the caller then uses a flat roof.
 */
import * as sk from 'straight-skeleton';
import { insetEdges, area } from '../../../lib/poly.js';
import { RAD, face, pushFace } from './common.js';

const SB = (sk.default || sk).SkeletonBuilder;

export function skeletonRoof(ring, p = {}) {
 const t = Math.tan(Math.max(5, Math.min(75, p.pitch ?? 40)) * RAD);
 const ov = Math.max(0, p.overhang ?? 0.4);
 const outer = ov > 1e-3 ? insetEdges(ring, ring.map(() => -ov)) || ring : ring;
 const ov2 = outer === ring ? 0 : ov;
 let res;
 try {
  res = SB.BuildFromGeoJSON([[outer.map(q => [q[0], q[1]])]]);
 } catch {
  return null;
 }
 if (!res || !res.Edges || !res.Edges.length) return null;
 const dist = new Map();
 for (const [k, v] of res.Distances.entries()) dist.set(`${Math.round(k.X * 1e4)},${Math.round(k.Y * 1e4)}`, v);
 const H = (x, z) => ((dist.get(`${Math.round(x * 1e4)},${Math.round(z * 1e4)}`) ?? 0) - ov2) * t;
 const faces = [];
 const eaves = [];
 let top = 0;
 for (const e of res.Edges) {
  const pts = [...e.Polygon].map(v => [v.X, H(v.X, v.Y), v.Y]);
  for (const q of pts) top = Math.max(top, q[1]);
  pushFace(faces, face('slope', pts));
  const a = e.Edge.Begin;
  const b = e.Edge.End;
  eaves.push([[a.X, H(a.X, a.Y), a.Y], [b.X, H(b.X, b.Y), b.Y]]);
 }
 if (!faces.length || !(area(outer) > 0)) return null;
 return { type: 'hipped', pitch: p.pitch ?? 40, overhang: ov, ridgeDir: 0, faces, eaves, ridges: [], top };
}
