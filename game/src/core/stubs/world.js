// Test hill: a winding ribbon with rollers, kickers, stairs, a dirt stretch and walls. Physics playground, not art.
export async function create({ THREE, scene }) {
  const LEN = 1100, W = 6;
  const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const cx = (s) => 16 * Math.sin(s / 55) * smooth(40, 120, s) + 7 * Math.sin(s / 23) * smooth(150, 260, s);
  const kickers = [120, 250, 390, 520, 660, 800, 930];
  const kick = (s) => { for (const k of kickers) { const d = s - k; if (d > -7 && d < 0) return Math.pow((d + 7) / 7, 2) * 1.35; } return 0; };
  const stairs = (s) => (s > 300 && s < 345) || (s > 720 && s < 770);
  const base = (s) => -0.13 * s - 9 * smooth(300, 345, s) - 11 * smooth(720, 770, s) - 6 * smooth(900, 960, s) + 0.18 * Math.sin(s / 4) * smooth(560, 580, s) * smooth(630, 610, s);
  const height = (x, z) => { const s = -z; const off = x - cx(s); const side = Math.max(0, Math.abs(off) - W / 2); return base(s) + kick(s) * (Math.abs(off) < 1.8 ? 1 : 0) + 0.012 * off * off + side * 0.25; };
  const n = new THREE.Vector3();
  const out = { height: 0, normal: n, surface: 'concrete', stepRun: 0.32 };
  const surfaceAt = (x, z) => {
    const e = 0.12; out.height = height(x, z);
    n.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
    const s = -z; out.surface = stairs(s) ? 'stairs' : (s > 440 && s < 510) || Math.abs(x - cx(s)) > W / 2 ? 'dirt' : 'concrete';
    return out;
  };
  const trackPoint = (s) => {
    s = Math.min(LEN, Math.max(0, s)); const x = cx(s), p = new THREE.Vector3(x, base(s), -s), x2 = cx(s + 0.5);
    return { position: p, tangent: new THREE.Vector3(x2 - x, base(s + 0.5) - base(s), -0.5).normalize(), width: W };
  };
  const nx = 40, nz = 2300, pos = [], col = [], idx = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const s = -20 + (j / nz) * (LEN + 60), off = (i / nx - 0.5) * 30, x = cx(s) + off, z = -s;
    pos.push(x, height(x, z), z);
    const g = 0.28 + 0.05 * (((Math.floor(s) + Math.floor(off + 50)) % 2)), t = surfaceAt(x, z).surface;
    if (t === 'dirt') col.push(g * 1.1, g * 0.8, g * 0.5); else if (t === 'stairs') col.push(g * 1.5, g * 1.4, g * 1.2); else col.push(g, g, g);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); ground.receiveShadow = true; ground.frustumCulled = false; scene.add(ground);
  const colliders = [], boxes = [];
  for (let s = 30; s < LEN; s += 13) for (const side of [-1, 1]) {
    const h = 2 + ((s * 7.3 * (side + 2)) % 3), t = trackPoint(s), yaw = Math.atan2(-t.tangent.x, -t.tangent.z);
    const c = t.position.clone().add(new THREE.Vector3(side * (5.2 + (s % 3)), h - 0.6, 0));
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    boxes.push([c, new THREE.Vector3(1.4, h, 4), q]); colliders.push({ type: 'box', center: c, halfSize: new THREE.Vector3(1.4, h, 4), quaternion: q });
  }
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), boxes.length);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  boxes.forEach(([p, h, q], i) => { im.setMatrixAt(i, m.compose(p, q, h)); im.setColorAt(i, c.setHSL((i * 0.137) % 1, 0.3, 0.5)); });
  im.castShadow = im.receiveShadow = true; im.frustumCulled = false; scene.add(im);
  scene.background = new THREE.Color(0x9fc4e6); scene.fog = new THREE.Fog(0xb5cfe4, 60, 420);
  const sun = { direction: new THREE.Vector3(0.45, 0.75, 0.35).normalize(), color: new THREE.Color(1, 0.94, 0.84), intensity: 3.2 };
  const light = new THREE.DirectionalLight(sun.color, sun.intensity); light.castShadow = true; light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 80 }); light.shadow.bias = -0.0006; light.shadow.normalBias = 0.03;
  scene.add(light, light.target, new THREE.HemisphereLight(0xbdd8f5, 0x6b5c4b, 1.4));
  return {
    update(dt, state) { light.target.position.copy(state.position); light.position.copy(state.position).addScaledVector(sun.direction, 40); },
    surfaceAt, colliders, trackPoint, trackLength: LEN, spawn: { position: trackPoint(4).position, tangent: trackPoint(4).tangent }, finish: { distance: LEN - 25 }, sun,
  };
}
