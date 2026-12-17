// what is under image pixels: (0,eval)(fetch(...pick.js)) then __pick([[x,y],...], w, h) warns the hit objects (name, parents, material, geometry attributes, hit point)
(() => {
 window.__pick = (pts, w, h) => {
  const R = new fs.THREE.Raycaster();
  for (const [x, y] of pts) {
   R.setFromCamera({ x: (x / w) * 2 - 1, y: -(y / h) * 2 + 1 }, fs.pcam);
   const hit = R.intersectObjects(fs.scene.children, true).filter(h => h.object.visible).slice(0, 2);
   console.warn('PICK', x, y, JSON.stringify(hit.map(h => ({ d: +h.distance.toFixed(2), p: h.point.toArray().map(v => +v.toFixed(2)), o: h.object.name || h.object.type, up: (() => { let s = [], q = h.object.parent; while (q && s.length < 4) s.push(q.name || q.type), (q = q.parent); return s.join('<'); })(), m: h.object.material?.name || h.object.material?.type, attr: Object.keys(h.object.geometry?.attributes ?? {}).join(','), n: h.object.geometry?.attributes?.position?.count, ud: Object.keys(h.object.userData).join(","), ty: h.object.type, ins: h.instanceId, idx: h.object.parent.children.indexOf(h.object), sib: h.object.parent.children.length, mat: (m => m && { c: m.color?.getHexString(), r: m.roughness, mt: m.metalness, cc: m.clearcoat, sh: m.sheen, tr: m.transmission, e: m.emissive?.getHexString(), map: !!m.map, vc: m.vertexColors, side: m.side, at: m.alphaTest, tn: m.transparent })(h.object.material), vcol: h.face && h.object.geometry.attributes.color ? [0,1,2].map(i => +h.object.geometry.attributes.color.getX(h.face.a) .toFixed(2)) && ['getX','getY','getZ'].map(f => +h.object.geometry.attributes.color[f](h.face.a).toFixed(2)) : null, uv: h.uv && [+h.uv.x.toFixed(3), +h.uv.y.toFixed(3)] }))));
  }
 };
})();
