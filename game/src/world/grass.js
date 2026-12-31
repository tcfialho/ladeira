import { HAZE } from './probes.js'; import { TYRE_BEND } from './tyres.js';
// Grass and weeds on the earth beside the course and in the joint between floor and walls. Places come from tools/publico/place.mjs.
// Solid blades, no cut-out pictures: nothing to sort and little overdraw. With distance tufts thin out one by one, and the rest widen.
export async function createGrass({ THREE, scene, assets, quality }, dir, T, travel, tyres) {
  const raw = new Uint8Array(await new Response(new Blob([await assets.binary(dir + 'mato.bin')]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), N = raw.length / 16, P = new Float32Array(raw.buffer, 0, N * 3), L = new Uint8Array(raw.buffer, N * 12, N * 4);
  const share = { low: .22, medium: .45 }[quality] || 1, reach = { low: 16, medium: 24 }[quality] || 38, pos = [], ix = []; let r = 5; const R = (a, b) => { r = (r * 16807) % 2147483647; return a + (b - a) * r / 2147483647; };
  for (let k = 0; k < 7; k++) { const a = k * 2.4 + R(-.5, .5), lean = R(.25, .8), h = R(.55, 1), w = R(.018, .032), x = Math.cos(a), z = Math.sin(a), b = R(0, .07), o = pos.length / 3; for (const [t, q] of [[0, 1], [0, -1], [.5, .8], [.5, -.8], [1, 0]]) pos.push(x * (b + lean * h * t * t * .6) - z * w * q, h * t * (1 - .22 * lean * t), z * (b + lean * h * t * t * .6) + x * w * q); ix.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4); }
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTravel: travel, uTyres: tyres, uReach: { value: reach } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${TYRE_BEND}\nuniform vec2 uTravel;uniform float uReach;attribute vec3 aAt;attribute vec4 aLit;varying vec3 vTone;varying vec3 vE;`)
      .replace('#include <beginnormal_vertex>', 'float seed=fract(aAt.x*7.13+aAt.z*3.71);vec3 objectNormal=normalize(vec3(position.x*1.6,.9,position.z*1.6));')
      .replace('#include <begin_vertex>', `float far=distance(aAt,cameraPosition),keep=smoothstep(uReach*(.35+.65*fract(seed*13.7)),uReach*(.22+.5*fract(seed*13.7)),far);
        float turn=seed*6.283,size=aLit.a*.62*keep;mat2 M=mat2(cos(turn),sin(turn),-sin(turn),cos(turn));vec3 transformed=position;transformed.xz=M*transformed.xz*(1.+.05*far);transformed*=size;
        vec2 wave=aAt.xz-uTravel*.74;float sway=sin(dot(wave,vec2(.94,.61))+aAt.y*.6),flutter=sin(dot(wave,vec2(-2.1,3.7))+seed*9.);transformed.xz+=position.y*position.y*size*vec2(.16*sway+.07*flutter,.10*sway);
        transformed+=aAt;transformed+=tyreBend(transformed)*position.y;
        float dry=smoothstep(.45,.95,fract(seed*5.3)+.25*sin(aAt.x*.31+aAt.z*.23));vTone=mix(vec3(.050,.082,.020),vec3(.20,.155,.066),dry)*(.35+.9*position.y)*(.75+.5*fract(seed*31.));vE=aLit.rgb*aLit.rgb*${T.em.toFixed(2)}*(.35+.65*position.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTone;varying vec3 vE;').replace('#include <color_fragment>', 'diffuseColor.rgb=vTone;').replace('#include <opaque_fragment>', `outgoingLight+=vTone*(vE*.318+vec3(.9,1.,.42)*reflectedLight.directDiffuse*1.2);${HAZE}\n#include <opaque_fragment>`);
  };
  // cells of 12 m of course; the order inside a cell is random, so drawing fewer thins it evenly
  const cells = new Map(), near = (x, z) => { let b = 1e9, k = 0; for (let i = 0; i < T.x.length; i += 20) { const d = (T.x[i] - x) ** 2 + (T.z[i] - z) ** 2; if (d < b) { b = d; k = i; } } return k * T.ds; };
  let hint = 0; for (let i = 0; i < N; i++) { if ((i * .61803) % 1 > share) continue; if (i % 40 === 0 || !hint) hint = near(P[i * 3], P[i * 3 + 2]); const k = Math.floor(hint / 12); let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(i); }
  const list = []; for (const [k, ids] of cells) { const g = new THREE.InstancedBufferGeometry(), n = ids.length, a = new Float32Array(n * 3), l = new Uint8Array(n * 4), box = new THREE.Box3(); ids.forEach((i, j) => { a.set(P.subarray(i * 3, i * 3 + 3), j * 3); l.set(L.subarray(i * 4, i * 4 + 4), j * 4); box.expandByPoint(new THREE.Vector3(...P.subarray(i * 3, i * 3 + 3))); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.setAttribute('aAt', new THREE.InstancedBufferAttribute(a, 3)); g.setAttribute('aLit', new THREE.InstancedBufferAttribute(l, 4, true)); g.instanceCount = n; g.boundingBox = box.expandByScalar(.7); g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mat); m.name = 'Mato'; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); list.push([m, k * 12 + 6]); }
  return (state) => { for (const [m, s] of list) m.visible = s > state.distance - 14 && s < state.distance + reach + 8; };
}
