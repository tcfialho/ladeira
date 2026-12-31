// Reads the packed course (game/assets/world/geo*.bin.json) into plain arrays, and writes the baked light back in place.
import fs from 'node:fs'; import zlib from 'node:zlib';
export function load(dir) {
  const T = JSON.parse(fs.readFileSync(dir + 'track.json')), raw = [];
  for (let i = 0; i < T.files; i++) raw.push(zlib.gunzipSync(Buffer.from(JSON.parse(fs.readFileSync(`${dir}geo${i}.bin.json`)).b64, 'base64')));
  let nv = 0, ni = 0; for (const c of T.chunks) { c.v0 = nv; c.i0 = ni; nv += c.n; ni += c.ni; }
  const M = { nv, ni, p: new Float32Array(nv * 3), n: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), layer: new Uint8Array(nv).fill(255), gloss: new Uint8Array(nv), hb: new Float32Array(nv), tint: new Float32Array(nv * 3), bake: new Float32Array(nv * 4), ix: new Uint32Array(ni) };
  for (const c of T.chunks) {
    const d = raw[c.f], n = c.n, v0 = c.v0; let at = c.at;
    const d16 = (f) => { let v = 0; for (let i = 0; i < n; i++) { v = (v + d[at + i] + (d[at + n + i] << 8)) & 65535; f(v0 + i, v > 32767 ? v - 65536 : v); } at += 2 * n; };
    const d8 = (f) => { let v = 0; for (let i = 0; i < n; i++) { v = (v + d[at + i]) & 255; f(v0 + i, v); } at += n; };
    for (let k = 0; k < 3; k++) d16((i, v) => { M.p[i * 3 + k] = v / 32767 * c.sc + c.o[k]; });
    if (!c.cast) {
      for (let k = 0; k < 3; k++) d8((i, v) => { M.n[i * 3 + k] = (v > 127 ? v - 256 : v) / 127; });
      for (let k = 0; k < 2; k++) d16((i, v) => { M.uv[i * 2 + k] = v / (c.fol ? 16384 : 512); });
      d8((i, v) => { M.layer[i] = v; }); d8((i, v) => { M.gloss[i] = v; }); d8((i, v) => { M.hb[i] = v / 255; }); d8(() => {});
      for (let k = 0; k < 3; k++) d8((i, v) => { M.tint[i * 3 + k] = v / 255 * 2; }); d8(() => {});
      c.bakeAt = at;
      for (let k = 0; k < 4; k++) d8((i, v) => { M.bake[i * 4 + k] = v / 255; });
      if (c.fol) M.layer.fill(20, v0, v0 + n);
    }
    let v = 0; for (let i = 0; i < c.ni; i++) { v = (v + d[at + i] + (d[at + c.ni + i] << 8)) & 65535; M.ix[c.i0 + i] = v0 + v; }
  }
  return { T, M, raw };
}
// bake: nv*4 values 0..1, already encoded
export function saveBake(dir, { T, raw }, bake) {
  for (const c of T.chunks) if (!c.cast) for (let k = 0, at = c.bakeAt; k < 4; k++, at += c.n) { let pr = 0; for (let i = 0; i < c.n; i++) { const v = Math.max(0, Math.min(255, Math.round(bake[(c.v0 + i) * 4 + k] * 255))); raw[c.f][at + i] = v - pr; pr = v; } }
  raw.forEach((b, i) => { const gz = zlib.gzipSync(b, { level: 9 }); fs.writeFileSync(`${dir}geo${i}.bin.json`, JSON.stringify({ name: `geo${i}.bin`, bytes: gz.length, b64: gz.toString('base64') })); });
}
