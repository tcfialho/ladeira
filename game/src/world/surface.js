import { makeRelief } from './relief.js';
// Analytic riding surface: nearest centre line sample through a hash grid, then height from the course profile.
export function makeSurface(THREE, T) {
  const { x, y, z, h, w, c, g, ds } = T, { relief, strip } = makeRelief(T), led = T.ledges, N = x.length, C = 4, grid = new Map(), key = (a, b) => a * 4096 + b;
  const seg = new Uint8Array(N); for (let i = 0, k = 0; i < N; i++) { while (k < T.st.length - 1 && i * ds >= T.st[k + 1]) k++; seg[i] = k; }
  for (let i = 0; i < N; i++) { const a = Math.floor(x[i] / C) + 1000, b = Math.floor(z[i] / C) + 1000; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const k = key(a + u, b + v); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); } }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ss = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
  // y is the smooth course; loose steps and drops are exact edges subtracted from it
  const cum = (s) => { let v = 0; for (const l of led) { if (l[0] > s) break; v += l[1]; } return v; };
  const eb = (s) => { const f = clamp(s / ds, 0, N - 1), i = Math.min(N - 2, Math.floor(f)); return y[i] + (y[i + 1] - y[i]) * (f - i); }, ey = (s) => eb(s) - cum(s);
  const ground = (px, pz) => { const g = T.ground, fx = clamp((px - g.x0) / g.st, 0, g.nx - 1.001), fz = clamp((pz - g.z0) / g.st, 0, g.nz - 1.001), i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * g.nx + i; return (g.h[o] * (1 - a) + g.h[o + 1] * a) * (1 - b) + (g.h[o + g.nx] * (1 - a) + g.h[o + g.nx + 1] * a) * b; };
  const lat = (i, d) => { const k = T.kinds[seg[i]], o = T.opts[seg[i]]; if (o.bank) return ss(o.slat ? .1 : .4, o.slat ? 1.9 : 1.8, -Math.sign(c[i]) * d) * Math.min(1, Math.abs(c[i]) * 14) * (o.slat ? .95 : .5); return k === 'wood' || k === 'stairs' ? 0 : -.03 * Math.cos(d * 1.1); };
  let S = 0, D = 0, I = -1, onRamp = false;
  const locate = (px, pz) => { const l = grid.get(key(Math.floor(px / C) + 1000, Math.floor(pz / C) + 1000)); I = -1; if (!l) return; let b = 1e9; for (let q = 0; q < l.length; q++) { const i = l[q], e = (x[i] - px) ** 2 + (z[i] - pz) ** 2; if (e < b) { b = e; I = i; } } const s = Math.sin(h[I]), k = Math.cos(h[I]), dx = px - x[I], dz = pz - z[I]; S = clamp(I * ds + dx * s - dz * k, 0, (N - 1) * ds); D = dx * k + dz * s; };
  const n = new THREE.Vector3(), out = { height: 0, normal: n, surface: 'concrete', stepRun: .305, stepRise: 0, stepS: 0 };
  // height is the real ground, normal belongs to the large shape only (no slabs, holes or single steps)
  const surfaceAt = (px, pz) => {
    locate(px, pz); out.stepRise = 0;
    if (I < 0 || Math.abs(D) > w[I] / 2 + .6) {
      const e = .3, v = ground(px, pz); out.height = I < 0 ? v : Math.min(v, ey(S) + 1); out.surface = 'dirt';
      n.set((ground(px - e, pz) - ground(px + e, pz)) / (2 * e), 1, (ground(px, pz - e) - ground(px, pz + e)) / (2 * e)).normalize(); return out;
    }
    const k = seg[I], o = T.opts[k], hd = h[I], sn = Math.sin(hd), cs = Math.cos(hd); let kind = T.kinds[k], v = ey(S) + lat(I, D), slope = (eb(Math.min(S + .25, T.len)) - eb(Math.max(S - .25, 0))) / (Math.min(S + .25, T.len) - Math.max(S - .25, 0)), side = (lat(I, D + .05) - lat(I, D - .05)) / .1, ramp = false;
    for (const r of T.ramps) if (S >= r.s && S <= r.s + r.len && Math.abs(D - r.d) < r.w / 2) { const t = (S - r.s) / r.len; v += r.h * t * t * (1.6 - .6 * t) + .03; slope += r.h * (3.2 * t - 1.8 * t * t) / r.len; ramp = true; }
    if (ramp) kind = 'wood';
    else if (kind === 'stairs') {
      const len = (k + 1 < T.st.length ? T.st[k + 1] : T.len) - T.st[k];
      if (strip(S, D)) { kind = 'concrete'; v += .012; } else { out.stepRun = len / o.n; out.stepRise = out.stepRun * T.grades[k]; out.stepS = S - T.st[k]; }
      slope = -T.grades[k];
    } else if (o.slat) v -= (S - T.st[k]) % .15 > .1 ? .015 : 0;
    else v += relief(S, D, kind);
    out.height = v; out.surface = kind; n.set(-(sn * slope + cs * side), 1, cs * slope - sn * side).normalize(); return out;
  };
  const trackPoint = (s) => { s = clamp(s, 0, T.len); const f = clamp(s / ds, 0, N - 1.001), i = Math.floor(f), t = f - i, a = Math.max(0, s - .5), b = Math.min(T.len, s + .5);
    const p = new THREE.Vector3(x[i] + (x[i + 1] - x[i]) * t, ey(s), z[i] + (z[i + 1] - z[i]) * t); return { position: p, tangent: new THREE.Vector3(Math.sin(h[i]), clamp((ey(b) - ey(a)) / (b - a), -.8, .3), -Math.cos(h[i])).normalize(), width: w[i] }; };
  const Y = new THREE.Vector3(0, 1, 0), colliders = T.colliders.map((q) => ({ type: 'box', center: new THREE.Vector3(q[0], q[1], q[2]), halfSize: new THREE.Vector3(q[3], q[4], q[5]), quaternion: new THREE.Quaternion().setFromAxisAngle(Y, q[6]) }));
  return { surfaceAt, trackPoint, colliders };
}
