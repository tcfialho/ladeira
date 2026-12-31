// node bake.mjs <game/assets/world/> [rays]   Recomputes the light stored in every vertex for the sun the game really uses,
// with two coloured bounces, and writes what surrounds each 4 m of course (reflexos.png). Needs gcc, and sharp in NODE_DEPS/node_modules.
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os'; import { execFileSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { load, saveBake } from './geo.mjs';
const sharp = createRequire((process.env.NODE_DEPS || process.cwd()) + '/x.js')('sharp'), here = new URL('.', import.meta.url).pathname;
const YAW = .75, PITCH = .42, SUN = [Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), -Math.cos(YAW) * Math.cos(PITCH)], SUN_RGB = [1, .675, .38].map((v) => v * 4.9 * 1.12); // as in src/world/index.js
const lin = (v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
export async function dump(dir, tmp) {
  const L = load(dir), { M } = L, w = (n, a) => fs.writeFileSync(tmp + '/' + n, bytes(a));
  for (const [n, a] of [['p.f32', M.p], ['n.f32', M.n], ['uv.f32', M.uv], ['tint.f32', M.tint], ['layer.u8', M.layer], ['ix.u32', M.ix]]) w(n, a);
  const col = await sharp(dir + 'color_512.jpg').removeAlpha().raw().toBuffer(), avg = new Float32Array(48), S = 512 * 512 * 3; for (let l = 0; l < 16; l++) for (let i = l * S, n = Math.ceil(S / 51); i < (l + 1) * S; i += 51) for (let k = 0; k < 3; k++) avg[l * 3 + k] += lin(col[i + k]) / n; w('avg.f32', avg);
  const env = await sharp(dir + 'env.png').removeAlpha().raw().toBuffer({ resolveWithObject: true }); w('env.f32', Float32Array.from(env.data, lin)); const leaf = await sharp(dir + 'leaf_a.png').extractChannel(0).raw().toBuffer({ resolveWithObject: true }); w('leaf.u8', new Uint8Array(leaf.data));
  w('info.f32', new Float32Array([env.info.width, env.info.height, leaf.info.width, leaf.info.height, ...SUN, ...SUN_RGB]));
  if (!fs.existsSync(tmp + '/luz')) execFileSync('gcc', ['-O3', '-march=native', '-ffast-math', '-fopenmp', here + 'luz.c', '-lm', '-o', tmp + '/luz']); return L;
}
export const floats = (f) => { const b = fs.readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const dir = path.resolve(process.argv[2]) + '/', tmp = fs.mkdtempSync(os.tmpdir() + '/luz-'), L = await dump(dir, tmp), { M, T } = L, STEP = 4, N = Math.ceil(T.len / STEP), W = 32, H = 16, pos = new Float32Array(N * 3);
  for (let l = 0; l < N; l++) { const i = Math.min(T.x.length - 1, Math.round((l + .5) * STEP / T.ds)); let y = T.y[i]; for (const [at, h] of T.ledges) if (at <= i * T.ds) y -= h; pos.set([T.x[i], y + .9, T.z[i]], l * 3); } fs.writeFileSync(tmp + '/probes.f32', bytes(pos));
  execFileSync(tmp + '/luz', [tmp, process.argv[3] || '128'], { stdio: 'inherit' }); const E = floats(tmp + '/light.f32'), R = floats(tmp + '/probe.f32');
  // Keep the overall level the picture was graded for: only colour and distribution change.
  const mean = (f) => { let s = 0, n = 0; for (let v = 0; v < M.nv; v++) if (M.layer[v] < 20) { s += f(v); n++; } return s / n; }, lum = (r, g, b) => .3 * r + .59 * g + .11 * b;
  const was = mean((v) => lum(...[0, 1, 2].map((k) => M.bake[v * 4 + k] ** 2 * T.em))), now = mean((v) => lum(E[v * 4], E[v * 4 + 1], E[v * 4 + 2])), gain = +process.env.GAIN || was / now; console.log('mean light before', was.toFixed(3), 'after', now.toFixed(3), 'gain', gain.toFixed(3));
  const enc = new Float32Array(M.nv * 4); for (let v = 0; v < M.nv; v++) { for (let k = 0; k < 3; k++) enc[v * 4 + k] = Math.sqrt(Math.max(0, E[v * 4 + k]) * gain / T.em); enc[v * 4 + 3] = E[v * 4 + 3]; } saveBake(dir, L, enc);
  // One row per probe. Left half: sqrt(radiance / 2). Right half: share of open sky, apart because a browser loses the colour under a transparent pixel.
  const px = Buffer.alloc(N * W * H * 6); for (let l = 0; l < N; l++) for (let q = 0; q < W * H; q++) { const i = (l * W * H + q) * 4, a = (l * W * H * 2 + q) * 3, b = a + W * H * 3; for (let k = 0; k < 3; k++) { px[a + k] = Math.min(255, Math.round(Math.sqrt(R[i + k] / 2) * 255)); px[b + k] = Math.round(R[i + 3] * 255); } }
  await sharp(px, { raw: { width: W * H * 2, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile(dir + 'reflexos.png');
}
