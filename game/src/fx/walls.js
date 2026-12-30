// Finds the two nearest wall faces around a point, from the world's collision boxes, so dust can lean on them.
const CELL = 4, REACH = 2.6;
export function createWalls(ctx) {
  const { THREE } = ctx, q = new THREE.Quaternion(), v = new THREE.Vector3(), grid = new Map(), seen = [];
  let built = null; const key = (a, b) => a * 73856093 ^ b * 19349663;
  function build() {
    built = ctx.world; grid.clear();
    for (const c of ctx.world.colliders || []) {
      if (c.type !== 'box' || c.halfSize.y < 0.25) continue;
      const r = Math.hypot(c.halfSize.x, c.halfSize.z), b = { c, inv: c.quaternion.clone().invert(), mark: 0 };
      // walk the box's own footprint: a long wall touches few cells even when its bounding circle is large
      const add = new Set(), nx = Math.ceil(c.halfSize.x * 2 / 2) + 1, nz = Math.ceil(c.halfSize.z * 2 / 2) + 1; if (r > 200) continue;
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
        v.set((i / nx * 2 - 1) * c.halfSize.x, 0, (j / nz * 2 - 1) * c.halfSize.z).applyQuaternion(c.quaternion).add(c.center);
        for (const ox of [-REACH, 0, REACH]) for (const oz of [-REACH, 0, REACH]) add.add(key(Math.floor((v.x + ox) / CELL), Math.floor((v.z + oz) / CELL)));
      }
      for (const k of add) { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); }
    }
  }
  function face(b, x, y, z, out, at) {
    v.set(x - b.c.center.x, y - b.c.center.y, z - b.c.center.z).applyQuaternion(b.inv); const h = b.c.halfSize;
    const dx = Math.abs(v.x) - h.x, dz = Math.abs(v.z) - h.z;
    if (dx >= dz) v.set(Math.sign(v.x) || 1, 0, 0); else v.set(0, 0, Math.sign(v.z) || 1);
    v.applyQuaternion(b.c.quaternion); const e = dx >= dz ? h.x : h.z;
    out[at] = v.x; out[at + 1] = v.y; out[at + 2] = v.z; out[at + 3] = -(v.x * b.c.center.x + v.y * b.c.center.y + v.z * b.c.center.z) - e;
  }
  const near = { l: 9, r: 9 };
  return {
    // Free space to the nearest tall face on each side of a rider at (x, y, z); (rx, rz) points right. 9 = open.
    sides(x, y, z, rx, rz, tall = 0.9) {
      near.l = near.r = 9; if (!ctx.world) return near; if (built !== ctx.world) build();
      const list = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!list) return near;
      for (const w of list) {
        const h = w.c.halfSize; if (h.y < tall) continue;
        v.set(x - w.c.center.x, y - w.c.center.y, z - w.c.center.z).applyQuaternion(w.inv); if (Math.abs(v.y) > h.y) continue;
        v.set(v.x - Math.min(h.x, Math.max(-h.x, v.x)), 0, v.z - Math.min(h.z, Math.max(-h.z, v.z))); const d = v.length(); if (d < 1e-3 || d > REACH + 1.4) continue;
        v.applyQuaternion(w.c.quaternion); const s = -(v.x * rx + v.z * rz) / d;
        if (s > 0.6) near.r = Math.min(near.r, d); else if (s < -0.6) near.l = Math.min(near.l, d);
      }
      return near;
    },
    nearest(x, y, z, out, at) {
      for (let i = 0; i < 8; i++) out[at + i] = i % 4 === 3 ? 1e3 : 0;
      if (!ctx.world) return; if (built !== ctx.world) build();
      const list = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!list) return;
      let a = null, b = null, da = REACH, db = REACH;
      for (const w of list) {
        v.set(x - w.c.center.x, y - w.c.center.y, z - w.c.center.z).applyQuaternion(w.inv); const h = w.c.halfSize;
        if (Math.abs(v.y) > h.y + 0.5) continue;
        const dx = Math.abs(v.x) - h.x, dz = Math.abs(v.z) - h.z, d = Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
        if (Math.max(dx, dz) < -0.6) continue;        // born inside: leave it alone
        if (d < da) { b = a; db = da; a = w; da = d; } else if (d < db) { b = w; db = d; }
      }
      if (a) face(a, x, y, z, out, at); if (b) face(b, x, y, z, out, at + 4);
    },
  };
}
