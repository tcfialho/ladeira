import {treadHeight} from './bottle.js';
// Stones thrown by the tyres, and dry leaves and scraps lying on the track that lift as the bike goes by.
const rnd = (a, b) => a + Math.random() * (b - a);

function stoneGeometry(THREE) {
  // a broken pebble: an icosahedron cut by random planes, flat shaded
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, v = new THREE.Vector3();
  const cuts = [];
  for (let i = 0; i < 9; i++) cuts.push([new THREE.Vector3(Math.sin(i * 7.1), Math.sin(i * 3.7 + 1), Math.cos(i * 5.3)).normalize(), 0.52 + 0.3 * Math.abs(Math.sin(i * 2.9))]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cuts) { const k = v.dot(n) - d; if (k > 0) v.addScaledVector(n, -k); }
    p.setXYZ(i, v.x, v.y * 0.72, v.z * 0.88);
  }
  g.computeVertexNormals();
  return g;
}

export function createStones({ THREE }, limits, tex) {
  const N = limits.stones;
  const mat = new THREE.MeshStandardMaterial({ map: tex.stone, roughness: 0.95, metalness: 0, flatShading: true });
  const mesh = new THREE.InstancedMesh(stoneGeometry(THREE), mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(1, 1, 1)); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.count = 0; mesh.name = 'fx-stones';
  const list = [], q = new THREE.Quaternion(), dq = new THREE.Quaternion(), m = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  return {
    mesh,
    emit(o) {
      if (list.length >= N) list.shift();
      const a = o.albedo, k = rnd(0.7, 1.5);
      list.push({
        x: o.x, y: o.y, z: o.z, vx: o.vx, vy: o.vy, vz: o.vz, nx: o.nx, ny: o.ny, nz: o.nz, d: o.d,
        s: (0.0035 + 0.0085 * Math.random() ** 2.2) * (o.scale || 1), t: 0, life: rnd(0.9, 1.8), q: new THREE.Quaternion().random(),
        ax: new THREE.Vector3().randomDirection(), w: rnd(8, 38), r: a[0] * k * 1.6, g: a[1] * k * 1.7, b: a[2] * k * 1.8,
      });
    },
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i]; s.t += dt;
        if (s.t > s.life) { list.splice(i, 1); continue; }
        s.vy -= 9.81 * dt; const k = Math.exp(-0.35 * dt); s.vx *= k; s.vy *= k; s.vz *= k;
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        const h = s.nx * s.x + s.ny * s.y + s.nz * s.z + s.d - s.s * 0.7;
        if (h < 0) {
          s.x -= s.nx * h; s.y -= s.ny * h; s.z -= s.nz * h;
          const vn = s.nx * s.vx + s.ny * s.vy + s.nz * s.vz;
          if (vn < 0) {
            const e = vn < -0.6 ? 1.38 : 1, f = 0.74;
            s.vx = (s.vx - s.nx * vn * e) * f; s.vy = s.vy - s.ny * vn * e; s.vz = (s.vz - s.nz * vn * e) * f; s.w *= 0.6;
          }
        }
        dq.setFromAxisAngle(s.ax, s.w * dt); s.q.premultiply(dq);
      }
      mesh.count = list.length;
      for (let i = 0; i < list.length; i++) {
        const s = list[i], g = s.s * Math.min(1, (s.life - s.t) * 6);
        mesh.setMatrixAt(i, m.compose(pos.set(s.x, s.y, s.z), q.copy(s.q), scl.setScalar(g)));
        mesh.setColorAt(i, col.setRGB(s.r, s.g, s.b));
      }
      if (list.length) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    },
    dispose() { mesh.geometry.dispose(); mat.dispose(); mesh.dispose(); },
  };
}

export function createLeaves(ctx, limits, tex, air) {
  const { THREE } = ctx, N = limits.leaves;
  // slightly cupped leaf, 4 pictures in one sheet
  const g = new THREE.PlaneGeometry(1, 1, 2, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.55 * (p.getX(i) ** 2 + 0.4 * p.getY(i) ** 2) - 0.05);
  g.rotateX(-Math.PI / 2); g.computeVertexNormals();
  const cell = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { const c = Math.random() < 0.92 ? i % 3 : 3; cell[i * 2] = (c % 2) * 0.5; cell[i * 2 + 1] = c < 2 ? 0.5 : 0; }
  g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
  const mat = new THREE.MeshStandardMaterial({ map: tex.leaves, color: 0xb79f76, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = uv*0.5+aCell;');
  };
  const mesh = new THREE.InstancedMesh(g, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.count = 0; mesh.name = 'fx-leaves';
  const items = Array.from({ length: N }, (_,i) => ({ mobility:.45+.55*Math.abs(Math.sin(i*7.317)), s: -1e9, p: new THREE.Vector3(), v: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), d: 0, yaw: rnd(0, 6.28), tilt: 0, roll: 0, spin: 0, size: rnd(0.073, 0.158), rest: true, on: false, gx: 0, gz: 0, hold: 0 }));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), scl = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(), rel = new THREE.Vector3();
  let ready = false, lastDistance=-Infinity;

  function place(l, dist, first) {
    const w = ctx.world; if (!w || !w.trackPoint) return;
    l.s = dist + (first ? rnd(1, 38) : rnd(24, 38));
    l.on = l.s < (w.trackLength ?? Infinity) - 1; if (!l.on) return;
    const t = w.trackPoint(l.s), tx = t.tangent.x, tz = t.tangent.z, il = 1 / (Math.hypot(tx, tz) || 1);
    // litter gathers along the edges, rarely on the riding line
    const half = (t.width || 3) * .5;
    const inset = .31 + Math.random() ** 2 * Math.min(half * .66, .77);
    const sideSign=Math.random()<.5?-1:1;
    const lat=sideSign*(Math.abs(Math.sin(l.yaw))<.37 ? .09+Math.abs(Math.sin(l.yaw*8))*.37 : Math.max(.15,half-inset));
    const x = t.position.x - tz * il * lat, z = t.position.z + tx * il * lat, h = w.surfaceAt(x, z, t.position.y);
    // Keep the timber grain and planted dirt verges exposed.
    const keep = {wood:.13,dirt:.64,stairs:.94,concrete:.88,asphalt:1};
    if (!h || Math.random() > (keep[h.surface] ?? .6)) { l.on = false; return; }
    if(h.surface==='stairs') l.n.set(0,1,0); else l.n.copy(h.normal);
    l.p.set(x,treadHeight(h)+.008,z); l.d=-l.n.dot(l.p)+.008;
    l.hold = 0; l.v.set(0, 0, 0); l.rest = true; l.tilt = rnd(-0.12, 0.12); l.roll = rnd(-0.12, 0.12); l.spin = 0; l.kick = 0;
  }

  return {
    mesh,
    reset() { ready = false; },
    // a gust carries one dry leaf in: the one farthest from the rider is reused
    blow(x, y, z, vx, vy, vz, f, dist) {
      let far = null; for (const l of items) if (l.hold <= 0 && (!far || Math.abs(l.s - dist - 8) > Math.abs(far.s - dist - 8))) far = l; if (!far) return;
      far.on = true; far.s = dist + 8; far.p.set(x, y, z); far.v.set(vx, vy, vz); far.gx = vx; far.gz = vz; far.hold = rnd(0.9, 1.5); far.size = rnd(0.11, 0.18); far.rest = false; far.spin = rnd(-9, 9);
      far.n.set(f.nx, f.ny, f.nz); far.d = f.d;
    },
    update(dt, state) {
      if (!ctx.world) return;
      const dist = state.distance || 0;
      const sp = state.speed || 0;
      const pressure=THREE.MathUtils.smoothstep(sp,5.5,13);
      const reach=.56+pressure*1.61;
      if(Math.abs(dist-lastDistance)>6)ready=false;
      lastDistance=dist;
      let n = 0;
      for (const l of items) {
        if (!ready) place(l, dist, true);
        else if (l.s < dist - 6 || l.s > dist + 60) place(l, dist, false);
        if (!l.on) continue;
        // Sweep tyre contact between frames. A direct strike throws the leaf,
        // while a near pass only rolls it away from the wheel.
        l.kick=Math.max(0,(l.kick||0)-dt);
        if(!l.kick && l.hold<=0 && sp>1) for(const track of ctx.world.tracks ?? []){
          if(track.length<.001)continue;
          const a=track.previous,b=track.head;
          side.set(b.x-a.x,b.y-a.y,b.z-a.z).multiplyScalar(1/track.length);
          rel.copy(l.p).sub(a);
          const along=rel.dot(side);
          const ahead=Math.max(0,along-track.length);
          if(along<-.16 || ahead>.28+pressure*.86)continue;
          rel.addScaledVector(side,-Math.min(track.length,Math.max(0,along)));
          if(Math.abs(rel.y)>.42)continue;
          const lateral=side.x*rel.z-side.z*rel.x;
          const offset=Math.abs(lateral),sign=lateral<0?-1:1;
          if(offset<.39){
            if(ahead>.18)continue;
            const kick=Math.min(1.25,sp/9)*(1-offset);
            const out=sign*kick*(2.8+1.8*l.mobility);
            l.v.set(-side.z*out,0,side.x*out).addScaledVector(side,sp*kick*.81);
            l.v.y+=kick*(2.2+1.9*l.mobility);
            l.spin=out*3.6;
          }else{
            // The low-pressure wake entrains loose leaves, never the stones.
            const pull=pressure*l.mobility*(1-THREE.MathUtils.smoothstep(offset,.46,reach));
            if(!l.rest || pull<.14 || ahead>.14+pull*1.35)continue;
            const inward=-sign*pull*2.85;
            l.v.set(-side.z*inward,0,side.x*inward).addScaledVector(side,Math.min(sp,16)*pull*.64);
            l.v.y+=2.65*pull;
            l.spin=-sign*pull*13;
          }
          l.kick=.32;l.rest=false;
          break;
        }
        const gust = air.gust;
        if (l.rest && gust > 1.13 && Math.random() < dt * 0.42) { l.v.set(air.wind.x * 0.6, rnd(0.3, 1.1), air.wind.z * 0.6); l.spin = rnd(-6, 6); l.rest = false; }
        if (!l.rest) {
          const k = 1 - Math.exp(-2.6 * dt);
          l.hold -= dt; const held = l.hold > 0;
          l.v.x += ((held ? l.gx : air.wind.x * 0.7) - l.v.x) * k; l.v.z += ((held ? l.gz : air.wind.z * 0.7) - l.v.z) * k;
          l.v.y += ((held ? 0.1 : -0.95) - l.v.y) * k;      // terminal fall of a leaf
          const f = air.uniforms.uTime.value * 5 + l.yaw;
          l.v.x += Math.sin(f) * 2.2 * dt; l.v.z += Math.cos(f * 0.9) * 2.2 * dt;
          l.p.addScaledVector(l.v, dt); l.yaw += l.spin * dt; l.tilt = Math.sin(f * 1.3) * 0.9; l.roll = Math.cos(f) * 0.8; l.spin *= Math.exp(-0.8 * dt);
          // Follow the actual grade when a gust carries the leaf off its original plane.
          const hit = ctx.world.surfaceAt(l.p.x, l.p.z, l.p.y);
          if (hit) {
            if(hit.surface==='stairs') l.n.set(0,1,0); else l.n.copy(hit.normal);
            l.d = -(l.n.x * l.p.x + l.n.y * treadHeight(hit) + l.n.z * l.p.z);
          }
          const h = l.n.dot(l.p) + l.d;
          if (h < 0.006) {
            l.p.addScaledVector(l.n, 0.006 - h); l.v.y = 0; l.v.multiplyScalar(Math.exp(-7 * dt)); l.tilt *= 0.15; l.roll *= 0.15;
            if (l.v.lengthSq() < 0.05) { l.rest = true; l.tilt = rnd(-0.15, 0.15); l.roll = rnd(-0.15, 0.15); }
          }
        }
        q.setFromUnitVectors(up, l.n).multiply(q2.setFromEuler(e.set(l.tilt, l.yaw, l.roll, 'YXZ')));
        mesh.setMatrixAt(n, m.compose(l.p, q, scl.setScalar(l.size))); n++;
      }
      ready = true; mesh.count = n; if (n) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { g.dispose(); mat.dispose(); mesh.dispose(); },
  };
}
