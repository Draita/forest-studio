/* node tools/graph/macro-tracer-ground-check.mjs : the Render-mode ground helpers (src/macro/tracerGround.js): the clip of a tile to a square keeps exactly the square's share of the area, interpolates attributes and lifts along the normal;
   tangents are unit, perpendicular to the normal, +x leaning, off on steep faces, except for a baked normal */
import { tangents, clipSquare, STEEP } from '../../src/macro/tracerGround.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
// a 40 x 40 vertex grid over [-100, 100]^2 with hilly heights and normals from them
const n = 40, P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), U = new Float32Array(n * n * 2), I = [];
const h = (x, z) => 8 * Math.sin(x / 31) * Math.cos(z / 23);
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
 const x = -100 + (200 * i) / (n - 1), z = -100 + (200 * j) / (n - 1), k = j * n + i, e = 0.5, gx = (h(x + e, z) - h(x - e, z)) / (2 * e), gz = (h(x, z + e) - h(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
 P.set([x, h(x, z), z], k * 3); N.set([-gx / l, 1 / l, -gz / l], k * 3); U.set([0.5 + x / 900, 0.5 - z / 900], k * 2);
 if (i < n - 1 && j < n - 1) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
}
const area = (Pa, nv) => { let a = 0; for (let t = 0; t < nv; t += 3) { const x = k => Pa[(t + k) * 3], z = k => Pa[(t + k) * 3 + 2]; a += Math.abs((x(1) - x(0)) * (z(2) - z(0)) - (x(2) - x(0)) * (z(1) - z(0))) / 2; } return a; };
const A = { position: [P, 3], normal: [N, 3], uv: [U, 2] };
const r = clipSquare(A, Uint32Array.from(I), -40, -25, 55, 60);
const sq = (55 + 40) * (60 + 25), got = area(r.A.position[0], r.n);
ok(Math.abs(got - sq) < 1e-2 * sq / 1e2, `clip keeps the square's area: ${got.toFixed(2)} of ${sq}`);
let inside = true;
for (let i = 0; i < r.n; i++) { const x = r.A.position[0][i * 3], z = r.A.position[0][i * 3 + 2]; if (x < -40 - 1e-4 || x > 55 + 1e-4 || z < -25 - 1e-4 || z > 60 + 1e-4) inside = false; }
ok(inside, 'every clipped vertex lies inside the square');
let uvOk = true, nOk = true;
for (let i = 0; i < r.n; i++) { const x = r.A.position[0][i * 3], z = r.A.position[0][i * 3 + 2]; if (Math.abs(r.A.uv[0][i * 2] - (0.5 + x / 900)) > 1e-5 || Math.abs(r.A.uv[0][i * 2 + 1] - (0.5 - z / 900)) > 1e-5) uvOk = false; if (Math.abs(Math.hypot(r.A.normal[0][i * 3], r.A.normal[0][i * 3 + 1], r.A.normal[0][i * 3 + 2]) - 1) > 0.02) nOk = false; }
ok(uvOk, 'interpolated uv stays the planar uv of its position');
ok(nOk, 'interpolated normals stay (nearly) unit');
const L = clipSquare(A, Uint32Array.from(I), -40, -25, 55, 60, 0.03);
let lifted = true;
for (let i = 0; i < L.n; i++) { const d = Math.hypot(...[0, 1, 2].map(k => L.A.position[0][i * 3 + k] - r.A.position[0][i * 3 + k])); if (Math.abs(d - 0.03) > 0.002) lifted = false; }
ok(lifted, 'the lift is 3 cm along the normal');
ok(clipSquare(A, Uint32Array.from(I), 500, 500, 600, 600).n === 0, 'a square off the tile gives nothing');
const T = tangents(P, N, n * n, -1);
let tOk = true, off = 0, on = 0;
for (let i = 0; i < n * n; i++) { const l = Math.hypot(T[i * 4], T[i * 4 + 1], T[i * 4 + 2]); if (N[i * 3 + 1] < STEEP) { off++; if (l !== 0) tOk = false; continue; } on++; const d = T[i * 4] * N[i * 3] + T[i * 4 + 1] * N[i * 3 + 1] + T[i * 4 + 2] * N[i * 3 + 2]; if (Math.abs(l - 1) > 1e-4 || Math.abs(d) > 1e-4 || T[i * 4] <= 0 || T[i * 4 + 3] !== -1) tOk = false; }
ok(tOk && on > 0, `tangents: ${on} unit and perpendicular, ${off} switched off on faces steeper than ${STEEP}`);
const Ta = tangents(P, N, n * n, -1, true); let aOk = true;
for (let i = 0; i < n * n; i++) { const t = [0, 1, 2].map(k => Ta[i * 4 + k]), d = t.reduce((q, v, k) => q + v * N[i * 3 + k], 0); if (Math.abs(Math.hypot(...t) - 1) > 1e-4 || Math.abs(d) > 1e-4 || Ta[i * 4 + 3] !== -1) aOk = false; }
ok(aOk, 'for a baked normal every face has a tangent, the steep ones too');
console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL OK');
process.exit(fails.length ? 1 : 0);
