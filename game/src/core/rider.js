import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TRICKS, WHEEL_R, HALF_BASE, ease } from './bike.js';
import { mergeStatic } from '../perf/merge.js';
import { PROBE_PARS } from '../world/probes.js';

// What the camera sees of the bike and rider: bar, controls, gloves, sleeves, fork, front wheel. Plus the mount pose.
const V = (x, y, z) => new THREE.Vector3(x, y, z), D = Math.PI / 180;

let maxAniso = 16;
function canvasTexture(size, draw, { srgb = false, rx = 1, ry = 1, w = size, h = size, aniso = 16 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = Math.min(aniso, maxAniso); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// height field -> tangent space normal map (supports rectangular textures)
function normalMap(w, hOrFn, heightOrStrength, strengthOrRep, repMaybe) {
  const isRect = typeof hOrFn === 'number';
  const hgt = isRect ? hOrFn : w, fn = isRect ? heightOrStrength : hOrFn, strength = isRect ? strengthOrRep : heightOrStrength, rep = (isRect ? repMaybe : strengthOrRep) || [1, 1];
  const h = new Float32Array(w * hgt); for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) h[y * w + x] = fn(x / w, y / hgt, x, y);
  return canvasTexture(w, (g) => {
    const im = g.createImageData(w, hgt), at = (x, y) => h[((y + hgt) % hgt) * w + ((x + w) % w)];
    for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength, l = 1 / Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      im.data[i] = (dx * l * 0.5 + 0.5) * 255; im.data[i + 1] = (-dy * l * 0.5 + 0.5) * 255; im.data[i + 2] = (l * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { w, h: hgt, rx: rep[0], ry: rep[1], aniso: 16 });
}
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function noise2(n, r = rnd) { // tileable value noise
  const g = new Float32Array(n * n).map(r);
  return (u, v) => { const x = u * n, y = v * n, x0 = Math.floor(x), y0 = Math.floor(y), s = (t) => t * t * (3 - 2 * t), fx = s(x - x0), fy = s(y - y0), at = (a, b) => g[((b % n + n) % n) * n + ((a % n + n) % n)]; return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy; };
}
const n8 = noise2(8), n24 = noise2(24), n64 = noise2(64);
let clothSeed = 1337; const clothRnd = () => ((clothSeed = (clothSeed * 16807) % 2147483647) / 2147483647);
const n128c = noise2(128, clothRnd);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
function fillVertexColor(geo, val = 1) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3).fill(val);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}

export const KITS = {
  base: { name: 'Raiz', jersey: '#3b3835', accent: '#353332', glove: '#a9a8a6', bar: '#dad5ca', plate: '#dcdcd8', frame: '#969c9e', ink: '#17181a', whiteGlove: true },
  saibro: { name: 'Porto', jersey: '#17181b', accent: '#f07a1c', glove: '#f0d23c', bar: '#101113', plate: '#f2ead8', frame: '#131416', ink: '#f1f1ee', stickers: true },
  noite: { name: 'Madrugada', jersey: '#141a2a', accent: '#5fd0e6', glove: '#2a3350', bar: '#0b0c0f', plate: '#cfd9e6', frame: '#16233f', ink: '#cfe9f2' },
  mata: { name: 'Mata', jersey: '#2c4431', accent: '#d8d04c', glove: '#3a4a34', bar: '#101210', plate: '#e6ead2', frame: '#29492f', ink: '#e6e2a8' },
  carnaval: { name: 'Carnaval', jersey: '#6a1f56', accent: '#f0b32c', glove: '#2a1226', bar: '#d7c9a0', plate: '#fff0c8', frame: '#a02a6c', ink: '#ffe9b0' },
  ouro: { name: 'Lenda', jersey: '#121212', accent: '#d8a63a', glove: '#1a1712', bar: '#b98a2e', plate: '#1b1b1b', frame: '#c5962f', ink: '#1a1408' },
};

export async function createRider(ctx, bike) {
  maxAniso = ctx.renderer ? Math.min(16, ctx.renderer.capabilities.getMaxAnisotropy()) : 16;
  const { scene, assets, quality } = ctx, root = new THREE.Group(); scene.add(root);
  const mats = {}; const M = (k, o) => (mats[k] = new THREE.MeshStandardMaterial(o));

  // --- rider cloth textures (sleeves, ribbed knit cuffs, white gloves) — separate PRNG so bike textures match BASE bit-for-bit
  const gloveNorm = normalMap(256, (u, v) => {
    const mesh = Math.sin(u * Math.PI * 2 * 52) * Math.sin(v * Math.PI * 2 * 52) * 0.42;
    const rib = Math.sin((u * 104 + v * 104) * Math.PI) * 0.22;
    const pore = (n64(u, v) - 0.5) * 0.35 + (n128c(u, v) - 0.5) * 0.2;
    return mesh + rib + pore;
  }, 1.05, [3, 3]);
  const gloveMap = canvasTexture(256, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const weave = Math.sin(u * Math.PI * 2 * 52) * Math.sin(v * Math.PI * 2 * 52);
      const val = 240 + weave * 9 + (n64(u, v) - 0.5) * 14 + (n24(u, v) - 0.5) * 10;
      const i = (y * w + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = Math.min(255, Math.max(200, val)); im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { srgb: true, rx: 3, ry: 3, aniso: 16 });
  const gloveRough = canvasTexture(256, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, weave = Math.sin(u * Math.PI * 2 * 52) * Math.sin(v * Math.PI * 2 * 52);
      const k = Math.min(255, Math.max(175, 224 - weave * 18 + (n64(u, v) - 0.5) * 24));
      const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = k; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { rx: 3, ry: 3, aniso: 16 });

  const creaseH = (u, v) => {
    const c = (k, tw, w) => Math.pow(1 - Math.abs(Math.sin((v * k + u * tw + n8(u, v) * w) * Math.PI)), 4.6);
    const twill = Math.sin((u * 80 + v * 80) * Math.PI * 2) * 0.08;
    return twill - c(5, 1.4, 0.95) * 1.15 + (n24(u, v) - 0.5) * 0.22 + (n128c(u, v) - 0.5) * 0.06;
  };
  const folds = normalMap(512, creaseH, 0.72, [1, 2]);
  const sleeveMap = canvasTexture(512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const c = Math.pow(1 - Math.abs(Math.sin((v * 5 + u * 1.4 + n8(u, v) * 0.95) * Math.PI)), 4.6);
      const twill = Math.sin((u * 80 + v * 80) * Math.PI * 2) * 3;
      const wear = (n24(u, v) - 0.5) * 11 + (n64(u, v) - 0.5) * 6;
      const luma = clamp01((232 - c * 42 + twill + wear) / 255) * 255;
      const i = (y * w + x) * 4;
      im.data[i] = luma; im.data[i + 1] = luma * 0.985; im.data[i + 2] = luma * 0.96; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { srgb: true, rx: 1, ry: 2, aniso: 16 });
  const sleeveRough = canvasTexture(512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const c = Math.pow(1 - Math.abs(Math.sin((v * 5 + u * 1.4 + n8(u, v) * 0.95) * Math.PI)), 4.6);
      const k = Math.min(255, Math.max(185, 214 + c * 36 + (n64(u, v) - 0.5) * 18));
      const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = k; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { rx: 1, ry: 2, aniso: 16 });

  const cuffNorm = normalMap(512, 256, (u, v) => {
    const ribPhase = u * Math.PI * 2 * 36;
    const rib = Math.cos(ribPhase);
    const purl = Math.sin((v * 24 + Math.abs(Math.sin(ribPhase * 0.5)) * 0.35) * Math.PI * 2) * 0.08;
    const yarn = (n128c(u, v) - 0.5) * 0.1;
    return rib * 1.1 + purl + yarn;
  }, 0.95, [1, 1]);
  const cuffMap = canvasTexture(512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, ribPhase = u * Math.PI * 2 * 36, rib = Math.cos(ribPhase) * 0.5 + 0.5;
      const heather = (n128c(u, v) - 0.5) * 10 + (n64(u, v) - 0.5) * 8;
      const val = Math.min(255, Math.max(145, 180 + rib * 54 + heather));
      const i = (y * w + x) * 4;
      im.data[i] = val; im.data[i + 1] = val * 0.985; im.data[i + 2] = val * 0.96; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { srgb: true, w: 512, h: 256, rx: 1, ry: 1, aniso: 16 });
  const cuffRough = canvasTexture(512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, rib = Math.cos(u * Math.PI * 2 * 36) * 0.5 + 0.5;
      const k = Math.min(255, Math.max(205, 246 - rib * 24 + (n64(u, v) - 0.5) * 12));
      const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = k; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { w: 512, h: 256, rx: 1, ry: 1, aniso: 16 });

  // --- exact BASE bike textures & materials (bar, stem, crown, bolts, fork caps, blue dial, grips, tyre/knobs, cables, plate, tube)
  const scuff = canvasTexture(256, (g, s) => { const im = g.createImageData(s, s); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const u = x / s, v = y / s, k = 150 + 60 * (n8(u, v) - 0.5) + 70 * (n64(u, v) - 0.5), i = (y * s + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = k; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); g.strokeStyle = 'rgba(235,235,235,.5)'; for (let i = 0; i < 40; i++) { g.lineWidth = 0.4 + rnd(); g.beginPath(); const x = rnd() * s, y = rnd() * s; g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 50, y + (rnd() - 0.5) * 24); g.stroke(); } }, { rx: 2, ry: 2 });
  const worn = canvasTexture(256, (g, s) => {
    const im = g.createImageData(s, s); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const u = x / s, v = y / s, d = Math.max(0, n8(u, v) * 0.75 + n24(u, v) * 0.35 + n64(u, v) * 0.3 - 0.62) * 1.5, k = 225 - 40 * n64(u, v), i = (y * s + x) * 4; im.data[i] = k + (196 - k) * d; im.data[i + 1] = k + (178 - k) * d; im.data[i + 2] = k + (150 - k) * d; im.data[i + 3] = 255; } g.putImageData(im, 0, 0);
    for (let i = 0; i < 46; i++) { g.strokeStyle = i % 3 ? 'rgba(255,255,255,.55)' : 'rgba(20,18,16,.6)'; g.lineWidth = 0.5 + rnd() * 0.8; g.beginPath(); const x = rnd() * s, y = rnd() * s; g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 16); g.stroke(); } }, { srgb: true });
  M('bar', { roughness: 0.27, metalness: 0.97, roughnessMap: scuff }); M('stem', { color: 0x17181a, roughness: 0.42, metalness: 0.5, roughnessMap: scuff }); M('crown', { color: 0x93989b, map: worn, roughness: 0.4, metalness: 0.55, roughnessMap: scuff }); M('red', { color: 0x7c1512, map: worn, roughness: 0.45, metalness: 0.35 }); M('blue', { color: 0x1c4f8f, roughness: 0.3, metalness: 0.85 }); M('strap', { color: 0xb9bcbd, roughness: 0.7 }); M('alloy', { color: 0x46484b, map: worn, roughness: 0.6, metalness: 0.8, roughnessMap: scuff }); M('rubber', { color: 0x141414, roughness: 0.88 });
  M('grip', { color: 0x191a1b, roughness: 0.92, normalMap: normalMap(64, (u, v) => (Math.sin(v * Math.PI * 16) > 0 ? 1 : 0) * (Math.sin(u * Math.PI * 24) > -0.6 ? 1 : 0), 1.2, [2, 3]) });
  M('fork', { color: 0x1d1f22, map: worn, roughness: 0.62, metalness: 0.45, roughnessMap: scuff }); M('bolt', { color: 0x3a3b3d, roughness: 0.45, metalness: 0.9 }); M('hole', { color: 0x050505, roughness: 1 }); M('knob', { color: 0x7a1d16, map: worn, roughness: 0.5, metalness: 0.6 }); M('thread', { color: 0x8a867c, roughness: 0.95 }); M('stanchion', { color: 0x2a2b2d, roughness: 0.14, metalness: 1 }); M('frame', { roughness: 0.42, metalness: 0.25, roughnessMap: scuff }); M('tube', { roughness: 0.42, metalness: 0.25, roughnessMap: scuff });
  M('glove', { map: gloveMap, roughness: 0.88, roughnessMap: gloveRough, normalMap: gloveNorm, normalScale: new THREE.Vector2(0.95, 0.95), vertexColors: true });
  M('sleeve', { map: sleeveMap, roughness: 0.9, roughnessMap: sleeveRough, normalMap: folds, normalScale: new THREE.Vector2(0.66, 0.66), side: THREE.DoubleSide, vertexColors: true });
  M('cuff', { map: cuffMap, roughness: 0.92, roughnessMap: cuffRough, normalMap: cuffNorm, normalScale: new THREE.Vector2(0.68, 0.68), vertexColors: true });
  M('cable', { color: 0x08080a, roughness: 0.5 }); M('plate', { roughness: 0.55 });
  const add = (parent, geo, mat, p, r) => { const m = new THREE.Mesh(geo, mats[mat] || mat); if (p) m.position.copy(p); if (r) m.rotation.set(...r); m.castShadow = false; m.receiveShadow = true; parent.add(m); return m; };
  const tube = (pts, r, seg = 20, rs = 10) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, rs);
  const cyl = (r1, r2, h, s = 18) => new THREE.CylinderGeometry(r1, r2, h, s);

  // --- steering assembly, turns about the head tube (64 degrees)
  const chassis = new THREE.Group(); root.add(chassis);
  const steerer = new THREE.Group(); steerer.position.set(0, 0.52, -0.405); steerer.rotation.x = 26 * D; chassis.add(steerer);
  const turn = new THREE.Group(); steerer.add(turn);
  const bars = new THREE.Group(); bars.position.set(0, 0.125, -0.045); bars.rotation.x = -26 * D; turn.add(bars); // back to bike axes
  const half = (s) => [V(0, 0, 0), V(0.05 * s, 0, 0), V(0.11 * s, 0.008, 0), V(0.19 * s, 0.026, 0.006), V(0.26 * s, 0.03, 0.018), V(0.385 * s, 0.034, 0.047)];
  add(bars, tube([...half(-1).slice(1).reverse(), ...half(1)], 0.0121, 72, 16), 'bar');
  add(bars, new THREE.LatheGeometry([[0.0119, -0.085], [0.0162, -0.05], [0.0162, 0.05], [0.0119, 0.085]].map(([x, y]) => new THREE.Vector2(x, y)), 20), 'bar', null, [0, 0, 90 * D]);
  // stem: machined body, split clamp, countersunk bolts, top cap
  const hex = (parent, x, y, z, r, rot) => { const g = new THREE.Group(); g.position.set(x, y, z); if (rot) g.rotation.set(...rot); parent.add(g); add(g, new THREE.LatheGeometry([[0, 0.002], [r * 0.5, 0.002], [r * 0.55, 0.0035], [r * 0.9, 0.0035], [r, 0.002], [r, -0.003]].map(([x, y]) => new THREE.Vector2(x, y)), 16), 'bolt'); add(g, cyl(r * 0.5, r * 0.5, 0.001, 6), 'hole', V(0, 0.0024, 0)); return g; };
  // two black straps round the bar, the block behind them runs back to the steerer
  for (const x of [-0.021, 0.021]) { add(bars, new RoundedBoxGeometry(0.017, 0.043, 0.05, 3, 0.007), 'stem', V(x, 0, 0.004)); add(bars, new RoundedBoxGeometry(0.017, 0.03, 0.055, 3, 0.006), 'stem', V(x, -0.007, 0.04), [14 * D, 0, 0]); for (const z of [-0.013, 0.021]) hex(bars, x, 0.0205, z, 0.0042); }
  add(bars, new RoundedBoxGeometry(0.046, 0.026, 0.04, 3, 0.006), 'stem', V(0, -0.016, 0.046), [14 * D, 0, 0]);

  const controls = {};
  for (const s of [-1, 1]) {
    const side = new THREE.Group(), dir = V(0.125 * s, 0.004, 0.029).normalize(); side.position.set(0.2 * s, 0.027, 0.0075); side.quaternion.setFromUnitVectors(V(s, 0, 0), dir); bars.add(side);
    add(side, cyl(0.0158, 0.0158, 0.132, 20), 'grip', V(0.118 * s, 0, 0), [0, 0, 90 * D]); add(side, cyl(0.0185, 0.0185, 0.01, 20), 'alloy', V(0.05 * s, 0, 0), [0, 0, 90 * D]); add(side, cyl(0.0172, 0.0172, 0.008, 20), 'alloy', V(0.187 * s, 0, 0), [0, 0, 90 * D]);
    // brake: clamp, reservoir, lever blade
    add(side, cyl(0.0165, 0.0165, 0.014), 'fork', V(0.008 * s, 0, 0), [0, 0, 90 * D]); const res = add(side, new THREE.CapsuleGeometry(0.0095, 0.055, 4, 10), 'fork', V(-0.004 * s, -0.004, -0.028), [0, 0, 78 * D * s]); res.scale.z = 1.2;
    const lever = new THREE.Group(); lever.position.set(0.012 * s, -0.008, -0.036); side.add(lever);
    add(lever, tube([V(0, 0, 0), V(0.025 * s, -0.004, -0.018), V(0.055 * s, -0.007, -0.022), V(0.08 * s, -0.008, -0.013)], 0.0043, 14, 8), 'alloy').scale.y = 1.4;
    controls[s] = { side, lever };
    // hydraulic hose, loops ahead of the bar and down to the fork
    add(bars, tube([V(0.2 * s, 0.02, -0.036), V(0.15 * s, 0.045, -0.085), V(0.07 * s, 0.056, -0.128), V(-0.012 * s, 0.03, -0.136), V(-0.03 * s, -0.07, -0.095), V(-0.02 * s, -0.2, -0.05)], 0.0027, 40, 6), 'cable');
    add(bars, tube([V(0.23 * s, 0.02, -0.02), V(0.17 * s, 0.05, -0.05), V(0.1 * s, 0.05 + 0.012 * s, -0.09), V(0.03 * s, 0.026, -0.112), V(0.004 * s, -0.05, -0.08), V(0.02 * s, -0.16, 0.0)], 0.0021, 40, 6), 'cable');
    // shifter or dropper pod inboard of the brake
    add(side, new RoundedBoxGeometry(0.03, 0.02, 0.034, 2, 0.006), 'fork', V(-0.03 * s, -0.012, -0.012)); add(side, cyl(0.0165, 0.0165, 0.01), 'fork', V(-0.028 * s, 0, 0), [0, 0, 90 * D]); add(side, new RoundedBoxGeometry(0.02, 0.006, 0.014, 2, 0.003), 'alloy', V(-0.016 * s, -0.02, 0.012), [0.3, 0.3 * s, 0]);
  }
  // number pad: a small white board strapped over the crown, ahead of the bar
  const plateCanvas = document.createElement('canvas'); plateCanvas.width = 384; plateCanvas.height = 176; const plateTex = new THREE.CanvasTexture(plateCanvas); plateTex.colorSpace = THREE.SRGBColorSpace; plateTex.anisotropy = Math.min(16, maxAniso); mats.plate.map = plateTex;
  const pad = new THREE.Group(); pad.position.set(0, 0.014, -0.047); pad.rotation.x = 9 * D; bars.add(pad);
  add(pad, padGeometry(0.142, 0.064, 0.012), 'plate'); for (const s of [-1, 1]) add(pad, new RoundedBoxGeometry(0.012, 0.013, 0.058, 2, 0.005), s < 0 ? new THREE.MeshStandardMaterial({ color: 0xa81c18, roughness: 0.5 }) : 'blue', V(0.0685 * s, 0.0006, 0.001));
  for (const s of [-1, 1]) add(bars, tube([V(0.062 * s, 0.012, -0.022), V(0.052 * s, 0.021, 0.004), V(0.03 * s, 0.027, 0.026), V(0.003 * s, 0.014, 0.05)], 0.0024, 14, 6), 'strap');

  // --- fork and front wheel in steerer space (y runs along the steering axis)
  const fork = new THREE.Group(); turn.add(fork);
  const LX = 0.08, LZ = -0.008; add(fork, new RoundedBoxGeometry(0.206, 0.036, 0.058, 3, 0.014), 'red', V(0, -0.055, LZ - 0.006)); add(fork, new RoundedBoxGeometry(0.206, 0.022, 0.048, 3, 0.01), 'crown', V(0, 0.084, LZ)); add(fork, new RoundedBoxGeometry(0.062, 0.026, 0.06, 3, 0.012), 'crown', V(0, 0.084, -0.002));
  { const c = new THREE.Group(); c.position.set(0, 0.099, 0); fork.add(c); add(c, new THREE.LatheGeometry([[0, 0.006], [0.0125, 0.006], [0.0145, 0.0085], [0.019, 0.0085], [0.0205, 0.006], [0.0205, -0.01]].map(([x, y]) => new THREE.Vector2(x, y)), 32), 'stem'); hex(c, 0, 0.0065, 0, 0.0085); }
  for (const s of [-1, 1]) add(fork, cyl(0.0185, 0.0185, 0.34), 'stanchion', V(LX * s, -0.09, LZ));
  for (const s of [-1, 1]) {
    const cap = new THREE.Group(); cap.position.set(LX * s, 0.095, LZ); cap.scale.set(1.3, 1.8, 1.3); fork.add(cap);
    add(cap, new THREE.LatheGeometry([[0, 0.003], [0.0105, 0.003], [0.0115, 0.0045], [0.0125, 0.0105], [0.0165, 0.0105], [0.0185, 0.008], [0.0195, 0.003], [0.0195, -0.006]].map(([x, y]) => new THREE.Vector2(x, y)), 32), 'fork');
    if (s > 0) { for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; add(cap, new THREE.BoxGeometry(0.0022, 0.008, 0.003), 'blue', V(Math.cos(a) * 0.0135, 0.007, Math.sin(a) * 0.0135), [0, -a, 0]); } add(cap, cyl(0.0125, 0.0135, 0.0095, 24), 'blue', V(0, 0.0065, 0)); add(cap, cyl(0.003, 0.003, 0.001, 6), 'hole', V(0, 0.0117, 0)); }
    else { add(cap, cyl(0.0065, 0.0072, 0.006, 18), 'bolt', V(0, 0.005, 0)); add(cap, cyl(0.003, 0.003, 0.001, 6), 'hole', V(0, 0.0083, 0)); }
    hex(fork, 0.1 * s, 0.084, 0.0165, 0.0036, [90 * D, 0, 0]); hex(fork, 0.056 * s, 0.084, 0.0165, 0.0036, [90 * D, 0, 0]);
  }
  const lowers = new THREE.Group(); fork.add(lowers);
  for (const s of [-1, 1]) add(lowers, cyl(0.026, 0.023, 0.36), 'fork', V(LX * s, -0.4, LZ - 0.004));
  { const arch = tube([V(-LX, -0.23, -0.02), V(-0.056, -0.165, -0.05), V(0, -0.145, -0.056), V(0.056, -0.165, -0.05), V(LX, -0.23, -0.02)], 0.013, 20, 8); add(lowers, arch, 'red'); }
  const wheel = new THREE.Group(); wheel.position.set(0, -0.56, -0.05); lowers.add(wheel);
  const spin = new THREE.Group(); wheel.add(spin); spin.add(makeTyre(mats)); add(spin, new THREE.TorusGeometry(0.283, 0.014, 8, 48), 'alloy', null, [0, 90 * D, 0]);
  add(spin, cyl(0.024, 0.024, 0.1), 'fork', null, [0, 0, 90 * D]); { const g = new THREE.BufferGeometry(), a = []; for (let i = 0; i < 32; i++) { const t = (i / 32) * Math.PI * 2, u = t + (i % 2 ? 0.45 : -0.45), x = i % 4 < 2 ? 0.02 : -0.02; a.push(x, Math.cos(u) * 0.024, Math.sin(u) * 0.024, 0, Math.cos(t) * 0.277, Math.sin(t) * 0.277); } g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); spin.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x33363a }))); }
  add(wheel, new THREE.RingGeometry(0.07, 0.1, 40), new THREE.MeshStandardMaterial({ color: 0x8d9196, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }), V(-0.036, 0, 0), [0, 90 * D, 0]);
  { const f = new THREE.CylinderGeometry(0.372, 0.372, 0.085, 18, 1, true, -0.5, 1.15); add(lowers, f, new THREE.MeshStandardMaterial({ color: 0x3a0f0d, roughness: 0.55, side: THREE.DoubleSide }), V(0, -0.56, -0.05), [0, 0, 90 * D]).rotation.set(0, 0, 90 * D); }
  // frame tubes, seen in crashes and when looking down
  { const t = add(chassis, tube([V(0, 0.515, -0.385), V(0, 0.475, -0.2), V(0, 0.4, 0.02), V(0, 0.345, 0.2)], 0.031, 30, 20), 'tube'); t.scale.y = 1; }
  add(chassis, new RoundedBoxGeometry(0.13, 0.04, 0.27, 4, 0.02), 'stem', V(0, 0.5, 0.31), [0.1, 0, 0]); add(chassis, cyl(0.016, 0.016, 0.2), 'fork', V(0, 0.4, 0.27), [0.3, 0, 0]);
  add(chassis, tube([V(0, 0.36, -0.36), V(0, 0.14, -0.2), V(0, -0.02, 0.02)], 0.035, 12, 12), 'frame'); add(chassis, cyl(0.03, 0.034, 0.13), 'frame', V(0, 0.5, -0.394), [26 * D, 0, 0]);
  const skin = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(16, maxAniso); return t; };
  mats.bar.map = skin(1024, 96); mats.tube.map = skin(1024, 256);

  // --- gloves: rigged hand (WebXR input profiles, MIT) posed around the grip and baked to a static mesh
  const hands = {}; for (const s of [-1, 1]) { const h = await makeHand(assets, s, mats.glove); controls[s].side.add(h); hands[s] = h; }
  // --- sleeves: forearm (wrist to elbow) and upper arm with soft puffy billows & subtle cavity AO
  const fore = sleeveGeometry(0.043, 0.058, 0.0052, true), upper = sleeveGeometry(0.058, 0.073, 0.0064);
  const elbowGeo = fillVertexColor(new THREE.SphereGeometry(0.0595, 22, 16), 0.96);
  const jointGeo = fillVertexColor(new THREE.SphereGeometry(0.074, 22, 16), 0.94);
  const arms = {}; for (const s of [-1, 1]) arms[s] = { fore: add(root, fore, 'sleeve'), upper: add(root, upper, 'sleeve'), cuff: add(root, cuffGeometry(), 'cuff'), elbow: add(root, elbowGeo, 'sleeve'), joint: add(root, jointGeo, 'sleeve'), back: add(root, upper, 'sleeve') };
  for (const s of [-1, 1]) for (const m of Object.values(arms[s])) m.frustumCulled = false;

  // --- shadow only shapes: the rider's silhouette on the ground
  const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), sil = new THREE.Group(); chassis.add(sil);
  const cast = (g, p, r) => { const m = new THREE.Mesh(g, ghost); m.position.copy(p); if (r) m.rotation.set(...r); m.castShadow = true; sil.add(m); };
  cast(new THREE.TorusGeometry(0.32, 0.03, 6, 24), V(0, 0, -HALF_BASE), [0, 90 * D, 0]); cast(new THREE.TorusGeometry(0.32, 0.03, 6, 24), V(0, 0, HALF_BASE), [0, 90 * D, 0]);
  cast(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), V(0, 0.86, 0.22), [-52 * D, 0, 0]); cast(new THREE.SphereGeometry(0.15, 12, 10), V(0, 1.17, -0.03)); cast(new THREE.BoxGeometry(0.78, 0.045, 0.045), V(0, 0.65, -0.42));
  for (const s of [-1, 1]) { cast(new THREE.CapsuleGeometry(0.075, 0.4, 3, 8), V(0.12 * s, 0.5, 0.16), [0.5, 0, 0.12 * s]); cast(new THREE.CapsuleGeometry(0.055, 0.4, 3, 8), V(0.1 * s, 0.16, 0.14), [-0.4, 0, 0]); }
  cast(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6), V(0, 0.3, -0.1), [1.0, 0, 0]);

  const limb = new THREE.CylinderGeometry(0.052, 0.045, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5); for (const s of [-1, 1]) for (const n of ['shadeA', 'shadeB']) { const m = (arms[s][n] = new THREE.Mesh(limb, ghost)); m.castShadow = true; m.frustumCulled = false; root.add(m); } // the arms' shadow follows their pose

  // --- shadow bias cleanup; subtle microfiber sheen on sleeves/cuffs; bike metals & gloves keep exact BASE shader
  const pars = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/shadowCoord\.z \+= shadowBias;/g, 'shadowCoord.z += shadowBias - 0.0024;').replace(/shadowCoord\.z -= shadowBias;/g, 'shadowCoord.z -= shadowBias - 0.0024;').replace(/(float interleavedGradientNoise\( vec2 position \) \{)/, '$1 return 0.37;');
  const specSym = THREE.ShaderChunk.lights_physical_fragment.includes('specularColorBlended') ? 'material.specularColorBlended' : 'material.specularColor';
  const patch = (m, role) => {
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <shadowmap_pars_fragment>', pars);
      if (ctx.probes) { // light and reflections of the alley around the rider, not of one sky for the whole hill
        Object.assign(s.uniforms, ctx.probes.uniforms);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PROBE_PARS).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        {vec3 wn=inverseTransformDirection(normal,viewMatrix);${role === 'std' ? `
          #if defined( RE_IndirectSpecular ) && defined( USE_ENVMAP )
          vec4 seen=around(inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix),uHere.w);
          radiance=mix(radiance,mix(seen.rgb,radiance*1.35,seen.a),.8*smoothstep(.85,.5,material.roughness));
          #endif` : `
          #if defined( RE_IndirectDiffuse )
          vec3 alley=gathered(wn,uHere.w);alley=mix(vec3(dot(alley,vec3(.3,.59,.11))),alley,.45);
          iblIrradiance=max(iblIrradiance*.35,${role === 'cloth' ? '1.25' : '.62'}*alley);
          #endif`}
        }`);
      }
      if (role === 'cloth') {
        s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${specSym} *= 0.44;`);
        s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n{ float _ndv = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ); float _sh = pow( 1.0 - _ndv, 2.6 ) * 0.075; float _l = 0.25 + 0.75 * clamp( length( reflectedLight.indirectDiffuse + reflectedLight.directDiffuse ) * 3.0, 0.0, 1.0 ); reflectedLight.indirectDiffuse += diffuseColor.rgb * ( _sh * _l ); }`);
      } else if (role === 'glove') {
        s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${specSym} *= 0.29;`);
      }
    };
    m.customProgramCacheKey = () => 'rig33-' + role;
  };
  root.traverse((o) => {
    if (!o.isMesh || !o.material.isMeshStandardMaterial) return;
    const role = (o.material === mats.sleeve || o.material === mats.cuff) ? 'cloth' : o.material === mats.glove ? 'glove' : 'std';
    patch(o.material, role);
  });

  // --- ambient light: bike parts keep exact BASE curve; only sleeves/cuffs lift shadow floor in narrow alleys
  const lit = []; root.traverse((o) => { if (o.isMesh && o.material.isMeshStandardMaterial && !lit.includes(o.material)) lit.push(o.material); });
  const env = scene.environment; if (env) for (const m of lit) { m.envMap = env; m.envMapRotation.copy(scene.environmentRotation); }
  const rays = []; for (let i = 0; i < 24; i++) { const r = Math.sqrt((i + 0.5) / 24), a = i * 2.399963; rays.push(V(Math.cos(a) * r, Math.sqrt(1 - r * r), Math.sin(a) * r)); }
  let sky = -1, skyAt = 0; const skyBuf = [1, 1, 1, 1];
  const ambient = (dt) => {
    if (!env) return; const p = V(bike.pos.x, bike.pos.y + 0.8, bike.pos.z); if (sky < 0) for (let i = 0; i < 4; i++) skyBuf[i] = bike.grid.sky(p, rays.filter((_, k) => k % 4 === i));
    else { const i = skyAt++ % 4; skyBuf[i] = bike.grid.sky(p, rays.filter((_, k) => k % 4 === i)); }
    const open = (skyBuf[0] + skyBuf[1] + skyBuf[2] + skyBuf[3]) / 4; sky = sky < 0 ? open : sky + (open - sky) * (1 - Math.exp(-dt * 7));
    const ei = scene.environmentIntensity ?? 1;
    const bikeEnv = ei * (0.05 + 0.75 * Math.pow(sky, 1.6));
    const clothEnv = ei * (0.18 + 0.62 * Math.pow(sky, 1.2)) * 0.96;
    for (const m of lit) m.envMapIntensity = (m === mats.sleeve || m === mats.cuff) ? clothEnv : bikeEnv;
  };

  // --- look
  function setKit(id) {
    const k = KITS[id] || KITS.base; mats.sleeve.color.set(k.jersey); mats.cuff.color.set(k.jersey).multiplyScalar(k.whiteGlove ? 0.78 : 0.55).lerp(new THREE.Color(k.accent), k.whiteGlove ? 0.14 : 0.13); mats.frame.color.set(k.frame);
    drawBar(mats.bar.map.image, k); mats.bar.map.needsUpdate = true; mats.bar.metalness = k.stickers ? 0.35 : 0.82; drawTube(mats.tube.map.image, k); mats.tube.map.needsUpdate = true;
    const base = new THREE.Color(k.glove), acc = new THREE.Color(k.accent).multiplyScalar(0.7); for (const s of [-1, 1]) paintGlove(hands[s].geometry, base, acc, !!k.whiteGlove);
    drawPlate(plateCanvas, k); plateTex.needsUpdate = true; api.kit = id;
  }

  // --- pose
  const mount = { position: V(0, 0, 0), quaternion: new THREE.Quaternion(), kind: 'helmet' }, e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), t1 = V(0, 0, 0);
  let buzz = 0, bodyY = null, bodyV = 0, headYaw = 0, headPitch = 0, headRoll = 0, brakeL = 0, crouch = 0, sway = 0, fwdBack = 0, look = 0;
  const api = {
    mount, root, mats, setKit, kits: KITS, visible: true,
    update(dt, state, ctl) {
      const k = (r) => 1 - Math.exp(-dt * r), tr = bike.trick, tk = tr?.kind, tt = tr ? ease(tr.t) : 0, bump = Math.sin(Math.min(1, tr?.t || 0) * Math.PI);
      const surf = bike.wheels[0].contact ? bike.wheels[0].surface : bike.wheels[1].surface, aim = bike.grounded && !bike.crashed ? (BUZZ[surf] ?? 0.004) * Math.min(1.25, state.speed / 10) : 0; buzz += (aim - buzz) * k(bike.grounded ? 14 : 22); const T = state.time;
      root.position.copy(bike.pos); root.quaternion.copy(bike.quat);
      if (buzz > 1e-5) { t1.set(wob(T, 0) * buzz * 0.55, wob(T, 1) * buzz, wob(T, 2) * buzz * 0.4).applyQuaternion(bike.quat); root.position.add(t1); root.quaternion.multiply(q.setFromEuler(e.set(wob(T, 3) * buzz * 0.9, wob(T, 4) * buzz * 0.8, wob(T, 5) * buzz * 1.6))); }
      { const airFade = bike.grounded ? 1 : 0; const f = bike.wheels[0].bump * airFade, r = bike.wheels[1].bump * airFade, g = 1 - 0.35 * bike.weight; t1.set(0, (f * 0.2 + r * 0.08) * g, 0).applyQuaternion(bike.quat); root.position.add(t1); root.quaternion.multiply(q.setFromEuler(e.set((f - r) * 0.16 * g, 0, 0))); } // each edge comes up through the fork; zeroed smoothly when airborne
      chassis.rotation.set(0, 0, 0); chassis.position.set(0, 0, 0);
      if (tk === 'whip') { chassis.rotation.y = tt * Math.PI * 2; chassis.position.set(0, -0.12 * bump, -0.05 * bump); } // the frame goes round, the bar stays in the hands
      const barsOut = tk === 'whip'; turn.rotation.y = -bike.steer * 0.9 + bike.knock * 0.16 - (barsOut ? tt * Math.PI * 2 : 0) + (tk === 'bar' ? tt * Math.PI * 2 : 0);
      const f = bike.wheels[0]; lowers.position.y = Math.min(0.17, f.comp * 1.05); spin.rotation.x = -f.spin;
      brakeL += ((ctl?.brake || 0) - brakeL) * k(18); for (const s of [-1, 1]) controls[s].lever.rotation.y = s * brakeL * 0.2;
      // body: a soft mass over the bike, arms and legs soak up the hits
      if (bodyY === null || Math.abs(bodyY - bike.pos.y) > 1.2) { bodyY = bike.pos.y; bodyV = bike.vel.y; }
      const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; for (let i = 0; i < n; i++) { bodyV += ((bike.pos.y - bodyY) * 230 + (bike.vel.y - bodyV) * 24) * h; bodyY += bodyV * h; }
      let soak = THREE.MathUtils.clamp(bodyY - bike.pos.y, -0.26, 0.16);
      crouch += ((bike.preload * 0.2 + bike.weight * 0.07 + (bike.grounded ? 0.03 * Math.min(1, state.speed / 12) : -0.03)) - crouch) * k(9); fwdBack += (THREE.MathUtils.clamp(-ctl.brake * 0.09 - bike.pitch * -0.12 + (bike.manual * 0.16), -0.05, 0.2) + ctl.brake * 0.1 + bike.weight * 0.1 - fwdBack) * k(6); sway += (bike.lean * 0.17 - sway) * k(6);
      const chest = mount.kind === 'chest', out = bike.crashed ? Math.min(1, bike.crashTime * 3) : 0;
      a.set(sway, (chest ? 0.86 : 1.29) + soak - crouch - out * 0.55, (chest ? 0.02 : 0.03) + fwdBack);
      e.set(bike.pitch * 0.9 + bike.manual * 0.3 + bike.flipAngle, bike.yaw, -bike.lean * 0.8); q.setFromEuler(e); a.applyQuaternion(q).add(bike.pos); mount.position.copy(a);
      // the head looks at the exit of the bend before the bar gets there
      if (ctx.world && !bike.crashed) { const t = ctx.world.trackPoint(state.distance + 3.5 + state.speed * 0.55).tangent, d = bike.yaw - Math.atan2(-t.x, -t.z); look = Math.atan2(Math.sin(d), Math.cos(d)); }
      headYaw += (THREE.MathUtils.clamp(look * 0.5 + bike.yawRate * 0.14, -0.48, 0.48) - headYaw) * k(4); headPitch += (bike.pitch * 0.82 + bike.manual * 0.12 - headPitch) * k(7); headRoll += (bike.lean * (chest ? 0.8 : 0.78) - headRoll) * k(9);
      e.set(headPitch + bike.flipAngle - (chest ? 0.1 : 0.53) + (tk === 'flip' ? 0.25 * bump : 0) - out * 0.12, bike.yaw - headYaw, -headRoll - out * bike.tumbleDir * 0.55); mount.quaternion.setFromEuler(e);
      // arms: wrist on the grip, elbow out, shoulder behind the camera
      root.updateMatrixWorld(true); const off = tk === 'nohands' ? bump : tk === 'bar' ? bump * 0.8 : out;
      for (const s of [-1, 1]) {
        const hand = hands[s], arm = arms[s]; hand.visible = off < 0.02; hand.wrist.getWorldPosition(b); root.worldToLocal(b);
        if (off > 0.02) { b.x += s * 0.38 * off; b.y += 0.24 * off; b.z += 0.16 * off; if (!hand.free) { hand.free = new THREE.Mesh(hand.geometry, hand.material); root.add(hand.free); } }
        if (hand.free) { hand.free.visible = off >= 0.02; if (off >= 0.02) { hand.getWorldPosition(c); root.worldToLocal(c); hand.free.position.set(c.x + s * 0.38 * off, c.y + 0.24 * off, c.z + 0.16 * off); hand.getWorldQuaternion(hand.free.quaternion).premultiply(q.copy(root.quaternion).invert()); } }
        c.set(0.24 * s + sway * 0.7, 0.97 + soak - crouch * 0.9, 0.22 + fwdBack); // shoulder
        const reach = b.distanceTo(c), L1 = 0.36, L2 = 0.39, d = Math.min(reach, L1 + L2 - 0.005), x = (L1 * L1 - L2 * L2 + d * d) / (2 * d), hgt = Math.sqrt(Math.max(0, L1 * L1 - x * x));
        t1.copy(c).sub(b).normalize(); const pole = V(s * 0.62, -0.7, 0.3); pole.addScaledVector(t1, -pole.dot(t1)).normalize(); const elbow = b.clone().addScaledVector(t1, x).addScaledVector(pole, hgt);
        place(arm.fore, b, elbow); place(arm.upper, elbow, c); place(arm.cuff, b, elbow, true); place(arm.shadeA, b, elbow); place(arm.shadeB, elbow, c);
        arm.elbow.position.copy(elbow); arm.joint.position.copy(c); place(arm.back, c, elbow.set(0.27 * s + sway * 0.7, c.y + 0.02, c.z + 0.5));
      }
      root.visible = api.visible; ambient(dt);
    },
  };
  const zAxis = V(0, 0, 1); function place(m, from, to, fixed) { m.position.copy(from); t1.copy(to).sub(from); const l = t1.length(); m.quaternion.setFromUnitVectors(zAxis, t1.divideScalar(l)); if (!fixed) m.scale.set(1, 1, l); }
  // One draw call per material. Anything that turns, slides or hides on its own must be listed here, or it sticks to its neighbours.
  mergeStatic(THREE, root, [chassis, turn, lowers, spin, controls[-1].lever, controls[1].lever, hands[-1], hands[1], ...Object.values(arms[-1]), ...Object.values(arms[1])]);
  setKit('base'); return api;
}

const sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const BUZZ = { asphalt: 0.003, concrete: 0.0048, wood: 0.0048, metal: 0.004, dirt: 0.008, stairs: 0.007 };
const wob = (t, n) => (Math.sin(t * (31.3 + n * 1.7) + n * 2.1) + 0.9 * Math.sin(t * (46.9 + n * 2.3) + n * 4.7) + 0.8 * Math.sin(t * (62.1 - n * 1.3) + n * 1.3)) / 2; // 5 to 10 Hz
function sleeveGeometry(r0, r1, amp, cuffed) { // unit length along +Z: soft puffy billows with subtle cavity AO between creases
  const rs = 40, zs = cuffed ? 96 : 44, p = [], uv = [], col = [], idx = [];
  for (let j = 0; j <= zs; j++) {
    const v = j / zs, open = cuffed ? sm(0.055, 0.13, v) : 1, r = (cuffed ? 0.034 : r0) * (1 - open) + (r0 + (r1 - r0) * Math.pow(v, 0.8)) * open;
    const bunch = cuffed ? open * (0.35 + 1.05 * (1 - sm(0.16, 0.34, v)) + 1.1 * sm(0.72, 0.94, v)) : 0.45 + 1.05 * (1 - sm(0.08, 0.3, v));
    for (let i = 0; i <= rs; i++) {
      const u = i / rs, a = u * Math.PI * 2, uu = i === rs ? 0 : u;
      const ph = v * 12 + u * 2 + n8(uu, v) * 1.45;
      const ridge = Math.pow(1 - Math.abs(Math.sin(ph * Math.PI)), 2.5);
      const puff = Math.abs(Math.sin(ph * Math.PI));
      const w = (0.38 - ridge * 1.15 + (n24(uu, v * 0.7) - 0.5) * 0.32) * amp * bunch;
      const sag = 0.004 * open * Math.max(0, -Math.sin(a));
      const rr = r + w + sag;
      p.push(Math.cos(a) * rr, Math.sin(a) * rr * 1.06, v);
      uv.push(u, v);
      const ao = clamp01(0.62 + 0.38 * puff - 0.08 * ridge * Math.min(1.1, bunch) + 0.05 * Math.sin(a) - (cuffed ? (1 - open) * 0.08 : 0));
      const tint = 0.72 + ao * 0.33;
      col.push(tint * 1.01, tint, tint * 0.98);
    }
  }
  for (let j = 0; j < zs; j++) for (let i = 0; i < rs; i++) { const a = j * (rs + 1) + i, b = a + rs + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const n = g.attributes.normal; for (let j = 0; j <= zs; j++) { const a = j * (rs + 1), b = a + rs, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z); n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
  return g;
}
function cuffGeometry() { // realistic 36-rib knit band with rolled hems and gentle valley AO
  const prof = [[0.0338, -0.03], [0.0372, -0.0315], [0.0384, -0.028], [0.0376, -0.0245], [0.0388, -0.019], [0.0394, 0], [0.0392, 0.016], [0.0378, 0.0195], [0.039, 0.0225], [0.0374, 0.0255], [0.0342, 0.024]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 144), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i), ang = Math.atan2(z, x);
    const rib = Math.cos(ang * 36);
    const inBand = y > -0.0245 && y < 0.0185;
    const k = 1 + (inBand ? 0.022 * rib : 0.005 * rib);
    p.setX(i, x * k); p.setZ(i, z * k);
    const hemAO = (y < -0.025 || y > 0.0185) ? 0.86 : 1.0;
    const val = (0.72 + (rib * 0.5 + 0.5) * 0.34) * hemAO;
    col[i * 3] = val * 1.02; col[i * 3 + 1] = val; col[i * 3 + 2] = val * 0.96;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals(); return g.rotateX(Math.PI / 2);
}

function makeTyre(mats) { // carcass plus two rows of real knobs
  const g = new THREE.Group(), tyre = new THREE.Mesh(new THREE.TorusGeometry(0.312, 0.034, 12, 72).rotateY(Math.PI / 2), mats.rubber); tyre.receiveShadow = true; g.add(tyre);
  const n = 58, im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0125, 0.0075, 0.015), mats.rubber, n * 4), m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), s = V(1, 1, 1), p = V(0, 0, 0); let k = 0;
  for (let i = 0; i < n; i++) for (const [x, r, tilt, o] of [[-0.0085, 0.3455, 0.12, 0], [0.0085, 0.3455, -0.12, 0.5], [-0.0275, 0.3345, 0.75, 0.3], [0.0275, 0.3345, -0.75, 0.8]]) { const a = ((i + o) / n) * Math.PI * 2; p.set(x, Math.cos(a) * r, Math.sin(a) * r); q.setFromEuler(e.set(a, 0, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), tilt)); im.setMatrixAt(k++, m.compose(p, q, s)); }
  g.add(im); return g;
}

async function makeHand(assets, s, material) {
  const gltf = await assets.model(`core/hand-${s < 0 ? 'left' : 'right'}.glb`), R = gltf.scene; R.updateMatrixWorld(true);
  let skin; R.traverse((o) => { if (o.isSkinnedMesh) skin = o; }); const B = (n) => R.getObjectByName(n);
  const F = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
  for (const f of F) { const c = ['wrist', `${f}-metacarpal`, `${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`, `${f}-tip`]; for (let i = c.length - 1; i > 0; i--) B(c[i - 1]).attach(B(c[i])); }
  const th = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']; for (let i = th.length - 1; i > 0; i--) B(th[i - 1]).attach(B(th[i]));
  const bend = (n, x, y = 0, z = 0) => B(n).quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
  const curl = { 'index-finger': [0.55, 0.75, 0.45], 'middle-finger': [1.1, 1.45, 0.75], 'ring-finger': [1.15, 1.5, 0.8], 'pinky-finger': [1.2, 1.45, 0.8] };
  for (const f of F) ['proximal', 'intermediate', 'distal'].forEach((p, i) => bend(`${f}-phalanx-${p}`, -curl[f][i]));
  const T = window.__hand?.t || [-0.55, 0.0, 0.0, -0.5, -0.7]; bend('thumb-metacarpal', T[0], s * T[1], s * T[2]); bend('thumb-phalanx-proximal', T[3], 0, 0); bend('thumb-phalanx-distal', T[4], 0, 0);
  R.updateMatrixWorld(true); skin.skeleton.update();
  // bake into wrist space, then seat the palm on the grip
  const wrist = B('wrist'), inv = wrist.matrixWorld.clone().invert(), src = skin.geometry, g = new THREE.BufferGeometry(), pos = new Float32Array(src.attributes.position.count * 3), v = V(0, 0, 0);
  for (let i = 0; i < src.attributes.position.count; i++) { skin.getVertexPosition(i, v); v.applyMatrix4(skin.matrixWorld).applyMatrix4(inv); v.toArray(pos, i * 3); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', src.attributes.uv.clone()); g.setIndex(src.index.clone());
  // glove thickness
  g.computeVertexNormals(); const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] += nn.array[i * 3 + k] * 0.0022; g.computeVertexNormals();
  const col = new Float32Array(pos.length).fill(1); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.userData.rest = pos.slice(); g.userData.side = s;
  const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.frustumCulled = false;
  // wrist frame: -Z to the fingers, +Y back of the hand
  const pose = window.__hand || { p: [0.112, 0.058, 0.06], r: [-0.42, 0.06, 0.0] };
  mesh.position.set(pose.p[0] * s, pose.p[1], pose.p[2]); mesh.scale.setScalar(1.08); mesh.rotation.set(pose.r[0], pose.r[1] * s, pose.r[2] * s);
  mesh.wrist = new THREE.Object3D(); mesh.wrist.position.set(0, 0.002, 0.012); mesh.add(mesh.wrist); return mesh;
}
function paintGlove(g, base, acc, isWhiteStyle = false) { // crisp off-white back-of-hand w/ stitched seam & dark suede palm
  const p = g.userData.rest, n = g.attributes.normal, c = g.attributes.color, t = new THREE.Color(), darkPalm = new THREE.Color(0x282a2d);
  for (let i = 0; i < c.count; i++) {
    const x = p[i * 3], y = n.getY(i), z = p[i * 3 + 2];
    t.copy(base);
    if (isWhiteStyle) {
      const palmMix = 1 - sm(-0.22, 0.14, y);
      t.lerp(darkPalm, palmMix * 0.88);
      const knuckleSeam = Math.max(0, 1 - Math.abs(z + 0.072) / 0.0055);
      const wristTrim = sm(0.004, 0.022, z);
      const sx = x * (g.userData.side || 1), bone = Math.max(0, 1 - Math.abs(((sx + 0.05) % 0.021) - 0.0105) / 0.0028) * sm(-0.025, -0.045, z) * sm(-0.085, -0.07, z); // stitching between the bones of the hand
      const strap = sm(-0.034, -0.030, z) * (1 - sm(-0.012, -0.008, z)), pad = sm(-0.062, -0.066, z) * (1 - sm(-0.088, -0.084, z)); // closing strap and knuckle guard
      t.lerp(darkPalm, Math.max(strap * 0.8, pad * 0.62)); t.multiplyScalar(1 - knuckleSeam * 0.3 - wristTrim * 0.42 - bone * 0.34);
      t.multiplyScalar(0.95 + 0.08 * n24(x * 12, z * 12));
    } else {
      if (y < 0) t.multiplyScalar(0.55);
      else { const k = Math.max(0, 1 - Math.abs(z + 0.07) / 0.02); t.lerp(acc, 0.75 * Math.min(1, k * 1.8)); }
      t.multiplyScalar(0.85 + 0.3 * n24(x * 9, z * 9));
    }
    c.setXYZ(i, t.r, t.g, t.b);
  }
  c.needsUpdate = true;
}
const FONT = '"Barlow Condensed", Impact, sans-serif';
function padGeometry(w, d, t) { // rounded board, bent a little at the ends, label side up
  const g = new RoundedBoxGeometry(w, t, d, 4, 0.005), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); if (n.getY(i) > 0.3) uv.setXY(i, x / w + 0.5, 0.5 - z / d); else uv.setXY(i, 0.5, 0.97); p.setY(i, p.getY(i) - Math.pow(x / (w / 2), 2) * 0.005); }
  return g;
}
function grime(g, w, h, n, a = 0.16) { g.globalAlpha = a; for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#6b5640' : '#2b2620'; g.beginPath(); g.arc(rnd() * w, rnd() * h, Math.pow(rnd(), 3) * 5 + 0.4, 0, 7); g.fill(); } g.globalAlpha = 1; }
function drawPlate(c, k) { // read from the saddle
  const g = c.getContext('2d'), w = c.width, h = c.height, ink = k.plate === '#1b1b1b' ? '#eee' : '#17181a'; g.fillStyle = k.plate; g.fillRect(0, 0, w, h);
  g.fillStyle = ink; g.beginPath(); g.moveTo(172, 26); g.lineTo(220, 26); g.lineTo(203, 66); g.lineTo(228, 66); g.lineTo(168, 146); g.lineTo(184, 86); g.lineTo(158, 86); g.closePath(); g.fill();
  g.textAlign = 'center'; g.font = `800 74px ${FONT}`; g.fillText('27', 88, 112); g.font = `700 27px ${FONT}`; g.fillText('TROVÃO', 298, 80); g.fillText('ENERGY', 298, 108); grime(g, w, h, 420, 0.3);
}
function drawBar(c, k) { // u runs from the left grip to the right one
  const g = c.getContext('2d'), w = c.width, h = c.height; g.fillStyle = k.bar; g.fillRect(0, 0, w, h); g.fillStyle = k.ink; g.textAlign = 'center';
  if (k.stickers) for (const y of [0, h / 2]) { g.font = `800 40px ${FONT}`; g.fillText('TROVÃO', 330, y + 38); g.fillText('LADEIRA', 700, y + 38); g.font = `700 20px ${FONT}`; g.fillText('ENERGY', 425, y + 36); }
  g.globalAlpha = 0.35; for (let i = 0; i < 160; i++) { g.strokeStyle = i % 2 ? '#fff' : '#3c3a36'; g.lineWidth = 0.4 + rnd(); g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 26, y + (rnd() - 0.5) * 12); g.stroke(); } g.globalAlpha = 1; grime(g, w, h, 160, 0.12);
}
function drawTube(c, k) { // u runs from the head tube back to the saddle
  const g = c.getContext('2d'), w = c.width, h = c.height; g.fillStyle = k.frame; g.fillRect(0, 0, w, h); g.fillStyle = k.ink;
  for (const y of [h * 0.25, h * 0.75]) { g.font = `italic 800 ${k.stickers ? 74 : 34}px ${FONT}`; g.textAlign = 'left'; g.fillText('LADEIRA', 130, y + (k.stickers ? 18 : -6)); if (k.stickers) { g.font = `800 46px ${FONT}`; g.fillText('TROVÃO', 470, y + 14); } }
  g.globalAlpha = 0.4; for (let i = 0; i < 420; i++) { g.strokeStyle = i % 3 ? '#d5d6d2' : '#2f2b27'; g.lineWidth = 0.4 + Math.pow(rnd(), 3) * 3; g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 40, y + (rnd() - 0.5) * 20); g.stroke(); } g.globalAlpha = 1; for (let i = 0; i < 16; i++) { const x = rnd() * w, y = rnd() * h, q = 30 + rnd() * 110, d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, i % 3 ? '#6b553d66' : '#2a262255'); d.addColorStop(1, '#6b553d00'); g.fillStyle = d; g.fillRect(x - q, y - q, q * 2, q * 2); } grime(g, w, h, 1600, 0.42); { const d = g.createLinearGradient(0, 0, w, 0); d.addColorStop(0, '#4a3f3300'); d.addColorStop(1, '#4a3f3377'); g.fillStyle = d; g.fillRect(0, 0, w, h); }
}
