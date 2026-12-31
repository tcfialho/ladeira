// What surrounds the rider at each 4 m of course, worked out offline (tools/luz): a small panorama of the walls, floor and
// plants with the light they send back, and how much open sky each direction sees. One texture read gives a local reflection.
export async function loadProbes({ THREE, assets }, dir, len) {
  const img = await createImageBitmap(await (await fetch(assets.base + dir + 'reflexos.png')).blob(), { colorSpaceConversion: 'none' }), W = 32, H = 16, D = img.height;
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = D; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); img.close();
  const px = g.getImageData(0, 0, W * H * 2, D).data, data = new Uint8Array(W * H * D * 4);
  for (let l = 0; l < D; l++) for (let q = 0; q < W * H; q++) { const o = (l * W * H + q) * 4, a = (l * W * H * 2 + q) * 4; data[o] = px[a]; data[o + 1] = px[a + 1]; data[o + 2] = px[a + 2]; data[o + 3] = px[a + W * H * 4]; }
  const t = new THREE.Data3DTexture(data, W, H, D); t.format = THREE.RGBAFormat; t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  const uniforms = { uProbe: { value: t }, uHere: { value: new THREE.Vector4() }, uAhead: { value: new THREE.Vector3(0, 0, -1) }, uCourse: { value: 1 / len } };
  return { uniforms, update(state) { uniforms.uHere.value.set(state.position.x, state.position.y, state.position.z, state.distance); if (state.forward) uniforms.uAhead.value.copy(state.forward); } };
}
export const PROBE_PARS = /* glsl */`
uniform highp sampler3D uProbe;uniform vec4 uHere;uniform vec3 uAhead;uniform float uCourse;
// Close to the rider the course is nearly straight, so distance along it follows from the position.
float courseAt(vec3 p){return uHere.w+dot(p-uHere.xyz,uAhead);}
// rgb: light sent back by what stands in direction d. a: share of open sky.
vec4 around(vec3 d,float s){vec4 c=texture(uProbe,vec3(atan(d.z,d.x)*.15915494+.5,asin(clamp(d.y,-1.,1.))*.31830989+.5,s*uCourse));return vec4(2.*c.rgb*c.rgb,c.a);}
vec3 lit(vec3 d,float s){vec4 c=around(d,s);return mix(c.rgb,mix(vec3(.50,.52,.52),vec3(.20,.33,.52),clamp(d.y*1.4,0.,1.)),c.a);}
// Light gathered by a surface facing n, from five looks around it.
vec3 gathered(vec3 n,float s){vec3 a=normalize(abs(n.y)>.9?vec3(1.,0.,0.):vec3(-n.z,0.,n.x)),b=cross(n,a);
  return 3.14159*(.32*lit(n,s)+.17*(lit(normalize(n+a),s)+lit(normalize(n-a),s)+lit(normalize(n+b),s)+lit(normalize(n-b),s)));}
`;
// The same haze the buildings get, for the materials that are not made by material.js.
export const HAZE = /* glsl */`
{float rayLength=length(vViewPosition),phase=0.;
#if NUM_DIR_LIGHTS > 0
phase=pow(max(dot(-vViewPosition/max(rayLength,.001),directionalLights[0].direction),0.),4.);
#endif
outgoingLight=mix(outgoingLight,mix(vec3(.26,.40,.59),vec3(.78,.62,.39),phase),1.-exp(-max(0.,rayLength-8.)*(.0026+.002*phase)));}
`;
