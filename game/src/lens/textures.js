// Small textures the lens needs, generated once at start-up.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function noiseTexture(THREE) {
  const n = 256, r = rng(7), data = new Uint8Array(n * n * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, 127.5 + 52 * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.28318 * r())));
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// r = speck opacity, g = dirt level at which that speck appears, b = finger smears.
export function dirtTexture(THREE, size = 512) {
  const r = rng(41), n = size, spot = new Float32Array(n * n), when = new Float32Array(n * n).fill(1), smear = new Float32Array(n * n);
  const splat = (cx, cy, rad, op, at) => {
    const wob = [r() * 6.28, r() * 6.28], ecc = .75 + r() * .5, R = Math.ceil(rad * 1.6);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const px = Math.round(cx + x), py = Math.round(cy + y);
      if (px < 0 || py < 0 || px >= n || py >= n) continue;
      const a = Math.atan2(y, x), e = rad * (1 + .14 * Math.sin(2 * a + wob[0]) + .09 * Math.sin(3 * a + wob[1]));
      const k = 1 - Math.hypot(x * ecc, y) / e;
      if (k <= 0) continue;
      const v = op * Math.min(1, k * 2.2) ** 1.5, i = py * n + px;
      if (v > spot[i]) { spot[i] = v; when[i] = at; }
    }
  };
  for (let i = 0; i < 230; i++) splat(r() * n, r() * n, n * (.0025 + .006 * r() ** 3), .15 + .5 * r(), .02 + .93 * r());
  for (let i = 0; i < 26; i++) splat(r() * n, r() * n, n * (.010 + .022 * r() ** 2), .25 + .45 * r(), .25 + .7 * r());
  // Smears: broad soft arcs with faint ridges.
  for (let i = 0; i < 9; i++) {
    const cx = r() * n, cy = r() * n, ang = r() * 3.14, len = n * (.15 + .25 * r()), wid = n * (.03 + .05 * r()), bend = (r() - .5) * .004, ph = r() * 9;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dx = x - cx, dy = y - cy, u = dx * ca + dy * sa, v = -dx * sa + dy * ca + bend * u * u;
      const g = Math.exp(-(u * u) / (len * len) - (v * v) / (wid * wid));
      if (g > .01) smear[y * n + x] += g * (.62 + .10 * Math.sin(v * .21 + ph) + .05 * Math.sin(v * .53 + ph * 2)) * .5;
    }
  }
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = 255 * Math.min(1, spot[i]);
    data[i * 4 + 1] = 255 * when[i];
    data[i * 4 + 2] = 255 * Math.min(1, smear[i]);
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// 64x64 blue noise by void filling: every rank goes to the emptiest spot left.
export function blueNoiseTexture(THREE) {
  const n = 64, N = n * n, r = rng(19), R = 7, energy = new Float32Array(N), data = new Uint8Array(N * 4), kernel = [];
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) kernel.push([x, y, Math.exp(-(x * x + y * y) / 4.5)]);
  for (let i = 0; i < N; i++) energy[i] = r() * 1e-3;
  for (let rank = 0; rank < N; rank++) {
    let best = 0;
    for (let i = 1; i < N; i++) if (energy[i] < energy[best]) best = i;
    data[best * 4] = data[best * 4 + 1] = data[best * 4 + 2] = Math.floor(rank * 256 / N);
    data[best * 4 + 3] = 255;
    const bx = best & 63, by = best >> 6;
    for (const [x, y, k] of kernel) energy[((by + y) & 63) * n + ((bx + x) & 63)] += k;
    energy[best] = 1e9;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}
