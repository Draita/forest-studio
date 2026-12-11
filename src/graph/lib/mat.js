/* mat.js - the few three.js Vector3 / Quaternion / Matrix4 operations the pure placement code needs, on plain arrays (no three.js, runs in Node).
   Same formulas and operation order as three.js r187, so a placement computed here is bit-identical to the one the three.js objects gave.
   Vectors [x, y, z]; quaternions [x, y, z, w]; matrices 16 numbers, column-major (Matrix4.elements). */
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normalize = v => {
 const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
 return [v[0] / l, v[1] / l, v[2] / l];
};
export const addScaled = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const quatEulerXYZ = (x, y, z) => {
 const c1 = Math.cos(x / 2);
 const c2 = Math.cos(y / 2);
 const c3 = Math.cos(z / 2);
 const s1 = Math.sin(x / 2);
 const s2 = Math.sin(y / 2);
 const s3 = Math.sin(z / 2);
 return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
};
export const quatAxisAngle = (a, angle) => {
 const h = angle / 2;
 const s = Math.sin(h);
 return [a[0] * s, a[1] * s, a[2] * s, Math.cos(h)];
};
export const applyQuat = (v, q) => {
 const [x, y, z] = v;
 const [qx, qy, qz, qw] = q;
 const ix = qw * x + qy * z - qz * y;
 const iy = qw * y + qz * x - qx * z;
 const iz = qw * z + qx * y - qy * x;
 const iw = -qx * x - qy * y - qz * z;
 return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
};
export const basis = (x, y, z) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1];
export const rotY = t => {
 const c = Math.cos(t);
 const s = Math.sin(t);
 return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
};
export const mulM = (a, b) => {
 const o = new Array(16);
 for (let c = 0; c < 4; c++)
  for (let r = 0; r < 4; r++) {
   o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
 return o;
};
/* Matrix4.scale: scales the three basis columns, not the translation (in place) */
export const scaleM = (m, x, y, z) => {
 m[0] *= x;
 m[4] *= y;
 m[8] *= z;
 m[1] *= x;
 m[5] *= y;
 m[9] *= z;
 m[2] *= x;
 m[6] *= y;
 m[10] *= z;
 m[3] *= x;
 m[7] *= y;
 m[11] *= z;
 return m;
};
export const setPos = (m, x, y, z) => {
 m[12] = x;
 m[13] = y;
 m[14] = z;
 return m;
};
export const compose = (p, q, s) => {
 const [x, y, z, w] = q;
 const x2 = x + x;
 const y2 = y + y;
 const z2 = z + z;
 const xx = x * x2;
 const xy = x * y2;
 const xz = x * z2;
 const yy = y * y2;
 const yz = y * z2;
 const zz = z * z2;
 const wx = w * x2;
 const wy = w * y2;
 const wz = w * z2;
 const [sx, sy, sz] = s;
 return [(1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0, (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0, (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0, p[0], p[1], p[2], 1];
};
