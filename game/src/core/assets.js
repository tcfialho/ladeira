import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

// One loader for every module: paths relative to assets/. Binary formats travel as <name>.json (see tools/pack.mjs).
export function createAssets(base, renderer, onProgress = () => {}) {
  let started = 0, done = 0;
  const track = (promise) => { started++; onProgress(done, started); return promise.finally(() => { done++; onProgress(done, started); }); };
  const cache = new Map();
  const once = (key, make) => { if (!cache.has(key)) cache.set(key, track(make())); return cache.get(key); };
  const get = async (path) => { const r = await fetch(base + path); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r; };
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const binary = (path) => once('b:' + path, async () => {
    const { b64 } = await (await get(path + '.json')).json();
    const s = atob(b64), out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out.buffer;
  });
  const api = {
    base, binary,
    json: (path) => once('j:' + path, async () => (await get(path)).json()),
    async model(path) {
      const buf = await binary(path);
      return new GLTFLoader().parseAsync(buf, base + path.slice(0, path.lastIndexOf('/') + 1));
    },
    async hdr(path) {
      const d = new HDRLoader().parse(await binary(path));
      const t = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, d.type);
      t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace;
      t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = true; t.needsUpdate = true;
      return t;
    },
    async texture(path, { srgb = false, repeat = 0, aniso = 8, flipY = true } = {}) {
      const t = await track(new THREE.TextureLoader().loadAsync(base + path));
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(repeat); }
      t.anisotropy = Math.min(aniso, maxAniso); t.flipY = flipY;
      return t;
    },
    async audio(path, audioContext) {
      const buf = await once('a:' + path, async () => (await get(path)).arrayBuffer());
      return audioContext.decodeAudioData(buf.slice(0));
    },
  };
  return api;
}
