import { HAZE } from './probes.js';
// The slopes on both sides of the course, across a small valley, covered in houses down to the water. Everything is far away:
// plain boxes with drawn windows, roofs, tanks and trees, in a handful of draw calls.
export function addHills({ THREE, scene, quality }, T) {
  let r = 77; const R = (a = 0, b = 1) => { r = (r * 16807) % 2147483647; return a + (b - a) * r / 2147483647; }, G = T.ground, x0 = G.x0 + 8, x1 = G.x0 + (G.nx - 1) * G.st - 8, ss = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  const edge = (side, z) => { const j = Math.max(0, Math.min(G.nz - 1, Math.round((z - G.z0) / G.st))), i = side < 0 ? 2 : G.nx - 3; return G.h[j * G.nx + i]; };
  const bump = (x, z) => 9 * Math.sin(x * .021 + z * .013) + 7 * Math.sin(z * .034 - x * .017) + 3 * Math.sin(x * .07 + z * .05);
  // u: metres out from the edge of the modelled neighbourhood
  const height = (side, u, z) => { const e = edge(side, z), top = 62 + 30 * Math.sin(z * .0085 + side * 1.3) + bump(u, z), end = ss(-1190, -880, z) * (1 - .3 * ss(-120, 60, z)), v = e - 3 - 26 * ss(0, 80, u) + (26 + top) * ss(85, 300, u) - 120 * ss(360, 620, u) + bump(u, z) * .4 * ss(20, 90, u); return -6 + (v + 6) * end; };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }), house = new THREE.MeshLambertMaterial({ fog: false }), leaf = new THREE.MeshLambertMaterial({ flatShading: true, fog: false });
  const air = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight+=diffuseColor.rgb*vec3(.13,.17,.24)*(.75+.5*normalize(normal).y);${HAZE.replace('.0026+.002', '.0012+.0006').replace('.78,.62,.39', '.60,.53,.44')}\n#include <opaque_fragment>`); };
  mat.onBeforeCompile = leaf.onBeforeCompile = air; house.onBeforeCompile = (s) => { air(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt,vSize,vN0;varying float vId;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));vAt=position*vSize;vN0=normal;vId=fract(instanceMatrix[3].x*3.17+instanceMatrix[3].z*1.73);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt,vSize,vN0;varying float vId;').replace('#include <color_fragment>', `#include <color_fragment>
      if(abs(vN0.y)<.5){ // slab lines, windows with a sill of light, and stains running down
        vec2 q=vec2(abs(vN0.x)>.5?vAt.z:vAt.x,vAt.y+vSize.y*.5),w=max(fwidth(q),vec2(.02));vec2 c=vec2(q.x/2.3+vId*7.,q.y/2.7),f=fract(c);float id=fract(sin(dot(floor(c),vec2(12.99,78.2))+vId*40.)*4375.5);
        float fade=1.-smoothstep(.35,1.1,max(w.x/2.3,w.y/2.7)*2.),e=.03+w.x*.5,win=smoothstep(.27-e,.27+e,f.x)*smoothstep(.73+e,.73-e,f.x)*smoothstep(.34-e,.34+e,f.y)*smoothstep(.78+e,.78-e,f.y)*step(.32,id)*step(2.,vSize.y);
        diffuseColor.rgb=mix(diffuseColor.rgb*mix(1.,.86,win*(1.-fade)),mix(vec3(.018,.022,.028),vec3(.10,.12,.14),step(.86,id)),win*fade*.92);
        diffuseColor.rgb*=1.-.22*smoothstep(.93,.99,f.y)*fade;diffuseColor.rgb*=mix(.62,1.06,smoothstep(0.,2.4,q.y));
      }else diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.29,.27)*(.7+.6*vId),step(vId,.62));`); };
  const WALL = [[.34, .125, .065], [.36, .15, .08], [.29, .11, .06], [.33, .14, .085], [.42, .39, .34], [.5, .46, .38], [.46, .33, .2], [.2, .32, .38], [.5, .42, .2], [.24, .34, .26], [.44, .24, .2]];
  const box = new THREE.BoxGeometry(1, 1, 1); box.setIndex([...box.index.array].filter((_, i) => i < 18 || i > 23)); const ball = new THREE.IcosahedronGeometry(1, 1), M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), k = new THREE.Vector3(), col = new THREE.Color(), step = { low: 14, medium: 11 }[quality] || 9;
  const flush = (geo, material, list) => { if (!list.length) return; const m = new THREE.InstancedMesh(geo, material, list.length); list.forEach(([x, y, z, a, sx, sy, sz, c], i) => { m.setMatrixAt(i, M.compose(p.set(x, y, z), q.setFromAxisAngle(Y, a), k.set(sx, sy, sz))); m.setColorAt(i, col.setRGB(...c)); }); m.computeBoundingSphere(); m.matrixAutoUpdate = false; m.name = 'Morro'; scene.add(m); };
  for (const side of [-1, 1]) {
    const X = (u) => side < 0 ? x0 - u : x1 + u, us = Array.from({ length: 26 }, (_, i) => i * 25), zs = Array.from({ length: 58 }, (_, i) => 60 - i * 22), P = [], C = [], I = [];
    for (const z of zs) for (const u of us) { P.push(X(u), height(side, u, z), z); const g = .5 + .5 * Math.sin(u * .09 + z * .05) * Math.sin(z * .083 - u * .03); C.push(.045 + .07 * g, .062 + .045 * g, .022 + .025 * g); }
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < us.length - 1; i++) { const a = j * us.length + i, b = a + 1, c = b + us.length, d = a + us.length; if (Math.max(P[a * 3 + 1], P[b * 3 + 1], P[c * 3 + 1], P[d * 3 + 1]) < 0) continue; side > 0 ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); const land = new THREE.Mesh(g, mat); land.name = 'Morro'; land.matrixAutoUpdate = false; scene.add(land);
    for (let part = 0; part < 5; part++) { const H = [], L = []; const z1 = 40 - part * 230, z0 = z1 - 230;
      for (let z = z1; z > Math.max(z0, -1120); z -= step) for (let u = 14; u < 345; u += step) {
        const uu = u + R(-3, 3), zz = z + R(-3, 3), y = height(side, uu, zz), x = X(uu); if (y < 1) continue; const wild = Math.sin(uu * .031 + zz * .019) + .7 * Math.sin(zz * .047 - uu * .02) + R(-.5, .5);
        if (wild > 1.05 || R() < .1) { const s = R(2.2, 4.6), g = R(.6, 1.2); L.push([x, y + s * .55, zz, R(0, 6), s, s * R(.7, 1), s, [.035 * g, .062 * g, .018 * g]]); continue; }
        const fl = R() < .35 ? 1 : R() < .7 ? 2 : 3, h = fl * 2.7, w = R(4.8, 8), d = R(4.8, 7.6), a = Math.round(R(0, 3)) * 1.5708 + R(-.22, .22), c = WALL[Math.floor(R(0, 1) ** 1.35 * WALL.length)].map((v) => v * R(.8, 1.15)); H.push([x, y + h / 2 - 1.6, zz, a, w, h + 3.2, d, c]);
        if (R() < .34) { const e = R(.45, .75); H.push([x + R(-.8, .8), y + h + 1.2, zz + R(-.8, .8), a, w * e, 2.5, d * e, WALL[Math.floor(R(0, 4))]]); } else if (R() < .3) H.push([x + R(-1.5, 1.5), y + h + .6, zz + R(-1.5, 1.5), a, 1.35, 1.2, 1.35, [.03, .12, .34]]); }
      flush(box, house, H); flush(ball, leaf, L); }
  }
}
