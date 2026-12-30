import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// Joins the meshes under `root` that share a material and never move relative to each other, one draw call each.
// `movers`: every object below root whose own transform or visibility changes later. Lone meshes are left untouched.
export function mergeStatic(THREE, root, movers) {
  const moving = new Set(movers), groups = new Map(); root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || moving.has(o) || o.children.length || Array.isArray(o.material)) return;
    let owner = o.parent; while (owner !== root && !moving.has(owner)) owner = owner.parent;
    const k = [owner.id, o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder, o.visible, o.layers.mask, o.frustumCulled].join();
    if (!groups.has(k)) groups.set(k, { owner, list: [] }); groups.get(k).list.push(o);
  });
  const inv = new THREE.Matrix4(), m = new THREE.Matrix4(); let saved = 0;
  for (const { owner, list } of groups.values()) {
    if (list.length < 2) continue;
    inv.copy(owner.matrixWorld).invert();
    const names = Object.keys(list[0].geometry.attributes).filter((n) => list.every((o) => o.geometry.attributes[n])), parts = [];
    for (const o of list) {
      const g = new THREE.BufferGeometry(), src = o.geometry; for (const n of names) g.setAttribute(n, src.attributes[n].clone());
      const count = src.attributes.position.count; g.setIndex(src.index ? Array.from(src.index.array) : Array.from({ length: count }, (_, i) => i));
      m.multiplyMatrices(inv, o.matrixWorld); g.applyMatrix4(m);
      if (m.determinant() < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
      parts.push(g);
    }
    const merged = mergeGeometries(parts); if (!merged) continue;
    const a = list[0], mesh = new THREE.Mesh(merged, a.material); for (const p of ['castShadow', 'receiveShadow', 'renderOrder', 'visible', 'frustumCulled']) mesh[p] = a[p]; mesh.layers.mask = a.layers.mask;
    for (const o of list) o.removeFromParent(); owner.add(mesh); saved += list.length - 1;
  }
  return saved;
}
