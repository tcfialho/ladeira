import {buildPlanks} from './planks.js';
import {buildSheets} from './sheets.js';
import {findRoosts} from './roosts.js';
import {createTracks} from './tyres.js';
import { loadProbes } from './probes.js';
import { createFarShadow } from './farshadow.js';
import { createGrass } from './grass.js';
import { createCrowd } from './crowd.js';
import { addHills } from './hills.js';
import {addSprigs} from './sprigs.js';
import {createFlight} from './flight.js';
import {collectPerches, createInsects} from './insects.js';
import {buildMasonry} from "./masonry.js";
import { buildPavement } from "./pavement.js";
import { streetCoordinates } from "./street.js";
import { addCurbs } from "./curbs.js";
// The hill: loads the prebuilt course (see src/world/tools) and draws it with one material fed by two texture arrays.
import { makeSurface } from './surface.js';
import { makeMaterial, loadArrays, loadLeaves } from './material.js';
import { makeSky } from './sky.js';

async function gunzip(buf) { return new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

function decode(THREE, d, c, track) {
  const n = c.n; let at = c.at;
  const d16 = (out, o, s) => { let v = 0; for (let i = 0, a = at, b = at + n; i < n; i++) { v = (v + d[a + i] + (d[b + i] << 8)) & 65535; out[i * s + o] = v; } at += 2 * n; };
  const d8 = (out, o, s) => { let v = 0; for (let i = 0; i < n; i++) { v = (v + d[at + i]) & 255; out[i * s + o] = v; } at += n; };
  const g = new THREE.BufferGeometry(), free = function () { this.array = null; }, A = (name, arr, s, norm) => { const b = new THREE.BufferAttribute(arr, s, norm); b.onUpload(free); g.setAttribute(name, b); };
  const p = new Int16Array(n * 4); for (let k = 0; k < 3; k++) d16(p, k, 4); A('position', p, 4, true);
  if (!c.cast) {
    const nr = new Int8Array(n * 4), uv = new Int16Array(n * 2), mt = new Uint8Array(n * 4), tn = new Uint8Array(n * 4), bk = new Uint8Array(n * 4);
    for (let k = 0; k < 3; k++) d8(nr, k, 4); for (let k = 0; k < 2; k++) d16(uv, k, 2);
    for (const a of [mt, tn, bk]) for (let k = 0; k < 4; k++) d8(a, k, 4);
    A('normal', nr, 4, true); A('aUv', uv, 2, false); A('aMat', mt, 4, false); A('aTint', tn, 4, true); A('aBake', bk, 4, true);
    if (!c.fol) A("aStreet",streetCoordinates(g,c,track),4,false);
  }
  const ix = new Uint16Array(c.ni); let v = 0; for (let i = 0; i < c.ni; i++) { v = (v + d[at + i] + (d[at + c.ni + i] << 8)) & 65535; ix[i] = v; }
  const xb = new THREE.BufferAttribute(ix, 1); xb.onUpload(free); g.setIndex(xb);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.75); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  return g;
}

export async function create(ctx) {
  const { THREE, scene, quality, assets, renderer } = ctx, dir = 'world/';
  const T = await assets.json(dir + 'track.json');
  const [yaw, pitch, power] = [.75,.42,4.9];
  T.sun = [Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw)*Math.cos(pitch)];
  T.sunE = power;
  const px = quality === 'high' ? 1024 : 512;
  const [probes, arrays, leaves, sky, ...raw] = await Promise.all([loadProbes(ctx, dir, T.len), loadArrays(ctx, dir, px), loadLeaves(ctx, dir), makeSky(ctx, dir, T), ...Array.from({ length: T.files }, (_, i) => assets.binary(`${dir}geo${i}.bin`).then(gunzip))]);
  const tyres=createTracks(THREE);
  ctx.probes = probes;
  const dirv = new THREE.Vector3(...T.sun), casters = [], leafy = [], half = { low: 18, medium: 24, high: 28 }[quality] || 24;
  const uniforms = { probes: probes.uniforms, far: { uFar: { value: null }, uFarM: { value: new THREE.Matrix4() }, uFarOn: { value: 0 } }, sunSpan: { value: new THREE.Vector2(2 * half, 1 / 139) }, tyres:tyres.uniform, airTravel: { value: new THREE.Vector2() }, shadowC: { value: new THREE.Vector3() }, shadowR: { value: 24 } };
  const material = makeMaterial(ctx, arrays, T, uniforms), leafMat = makeMaterial(ctx, arrays, T, uniforms, leaves), casterMat = new THREE.MeshBasicMaterial({ color: 0 }), meshes = [];
  material.userData.opaqueBuilding=true;
  const perches=[];
  for (const c of T.chunks) {
    // The old outer panorama occupies the same sight lines as the new bay.
    if(c.z===99 && c.sc>1000)continue;
    const g = decode(THREE, raw[c.f], c, T), m = new THREE.Mesh(g, c.cast ? casterMat : c.fol ? leafMat : material);
    if(c.fol && !c.cast && !c.lod){
      const start=perches.length;
      collectPerches(g,c,leaves,perches);
      const shoots=addSprigs(THREE,perches.slice(start),uniforms.airTravel,tyres.uniform);
      if(shoots){shoots.userData=c;scene.add(shoots);meshes.push(shoots);}
    }
    if(!c.cast && !c.fol && !c.lod){
      const paving=buildPavement(THREE,g,c,arrays,material,T,tyres.uniform,quality);
      if(paving){scene.add(paving);meshes.push(paving);}
      const walls=buildMasonry(THREE,g,c,arrays,material,T,quality);
      if(walls){scene.add(walls);meshes.push(walls);}
      const sheets=buildSheets(THREE,g,c,material);
      if(sheets){scene.add(sheets);meshes.push(sheets);}
      const planks=buildPlanks(THREE,g,c,material);
      if(planks){scene.add(planks);meshes.push(planks);}
    }
    m.position.set(...c.o); m.scale.setScalar(c.sc); m.receiveShadow = !c.cast; m.userData = c; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m);
    if (c.cast) { // simple solids that only exist for the shadow map: nothing is drawn in the colour pass
      m.castShadow = true; g.setDrawRange(0, 0); m.onBeforeShadow = () => g.setDrawRange(0, Infinity); m.onAfterShadow = () => g.setDrawRange(0, 0); casters.push(m);
    } else { if (c.fol) { m.castShadow = true; m.customDepthMaterial = leafMat.userData.depth; if (!c.lod) leafy.push(m); } meshes.push(m); }
  }
  raw.length = 0;

  const updateInsects=createInsects(ctx,perches,uniforms.airTravel.value);
  const S = makeSurface(THREE, T);
  const flight=createFlight(ctx,findRoosts(S,perches));
  addCurbs(THREE, scene, S, T, material);
  // Sun light with a shadow box that follows the rider and snaps to whole shadow texels.
  const size = { low: 1024, medium: 1536, high: 3584 }[quality] || 1536;
  const light = new THREE.DirectionalLight(new THREE.Color(1, .675, .38), T.sunE * 1.12), cam = light.shadow.camera;
  light.castShadow = true; light.shadow.mapSize.set(size, size); Object.assign(cam, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 140 });
  light.shadow.bias = -.0004; light.shadow.normalBias = .035; light.shadow.radius = 1.6; scene.add(light, light.target);
  const R = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dirv).normalize(), U = new THREE.Vector3().crossVectors(dirv, R), c = new THREE.Vector3(), step = 2 * half / size;
  const far = createFarShadow(ctx, dirv, casters, leafy, leafMat.userData.depth); Object.assign(uniforms.far.uFar, far.uniforms.uFar); uniforms.far.uFarM = far.uniforms.uFarM; uniforms.far.uFarOn = far.uniforms.uFarOn;
  addHills(ctx, T);
  const [grass, crowd] = await Promise.all([createGrass(ctx, dir, T, uniforms.airTravel, tyres.uniform), createCrowd(ctx, dir, probes)]);
  uniforms.shadowR.value = half; let zoneMask = -1;
  const update = (dt, state) => {
    tyres.update(dt,state);
    probes.update(state); far.update(state); grass(state); crowd(state);
    const f = state.forward; c.copy(state.position); if (f) c.addScaledVector(f, half * .62);
    const a = Math.round(c.dot(R) / step) * step, b = Math.round(c.dot(U) / step) * step, d = c.dot(dirv);
    c.set(0, 0, 0).addScaledVector(R, a).addScaledVector(U, b).addScaledVector(dirv, d); light.target.position.copy(c); light.position.copy(c).addScaledVector(dirv, 80); uniforms.shadowC.value.copy(c);
    sky.update(state.time,state.position.y);
    flight(state);
    updateInsects(state);
    // what can be seen from each 30 m of course was worked out offline
    const at = (v) => 1 << Math.max(0, Math.min(T.zones - 1, Math.floor(v / 30))), k = at(state.distance) | at(state.distance + 4) | at(state.distance - 3);
    if (k !== zoneMask) { zoneMask = k; const z = state.distance / 30; for (const m of meshes) m.visible = (m.userData.mask & k) !== 0; for (const m of casters) m.visible = Math.abs(m.userData.z + .5 - z) < 2.1; }
  };
  const p0 = S.trackPoint(5);
  return { update, tracks:tyres.tracks, airTravel: uniforms.airTravel.value, surfaceAt: S.surfaceAt, colliders: S.colliders, trackPoint: S.trackPoint, trackLength: T.len, spawn: { position: p0.position.clone(), tangent: p0.tangent.clone() }, finish: { distance: T.len - 26 },
    checkpoints: [T.len * .27, T.len * .52, T.len * .77], sun: { direction: dirv, color: light.color, intensity: T.sunE }, sections: T.st.map((s, i) => ({ s, kind: T.kinds[i], name: T.names[i] })) };
}
