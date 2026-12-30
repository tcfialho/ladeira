// Sunlight, shadow and air shared by every particle material.
// Shadow is read once per vertex from the scene's own shadow map, so a puff darkens as it drifts into shade
// at no per-pixel cost.

export const LIGHT_PARS = /* glsl */`
uniform vec3 uSunDir;      // towards the sun
uniform vec3 uSunRad;      // radiance of a white diffuse surface facing the sun
uniform vec3 uSkyRad;      // same, from the sky
uniform vec4 uFog;         // rgb, density (exp2)
#if SHADOW_MODE > 0
  uniform mat4 uShMat[2];
  uniform vec4 uShRange[2];
  uniform float uShBias;
  #if SHADOW_MODE == 1
    uniform highp sampler2DShadow uShMap;
  #else
    uniform highp sampler2D uShMap;
  #endif
  float sunTap(vec3 wp, float viewDepth){
    for(int i=0;i<2;i++){
      if(viewDepth >= uShRange[i].x && viewDepth < uShRange[i].y){
        vec4 c = uShMat[i]*vec4(wp,1.0); c.xyz/=c.w;
        if(any(lessThan(c.xyz,vec3(0.0)))||any(greaterThan(c.xyz,vec3(1.0)))) return 0.45;   // outside the map: could be either
        #if SHADOW_MODE == 1
          return textureLod(uShMap, vec3(c.xy, c.z+uShBias), 0.0);
        #else
          return step(c.z+uShBias, textureLod(uShMap, c.xy, 0.0).r);
        #endif
      }
    }
    return 1.0;
  }
#else
  float sunTap(vec3 wp, float viewDepth){ return 1.0; }
#endif
`;

const luminance = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

export function createLight(ctx) {
  const { THREE, scene } = ctx;
  const u = {
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.3).normalize() },
    uSunRad: { value: new THREE.Color(1, 0.95, 0.86) },
    uSkyRad: { value: new THREE.Color(0.2, 0.23, 0.28) },
    uFog: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShMap: { value: null },
    uShMat: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
    uShRange: { value: [new THREE.Vector4(0, 1e9), new THREE.Vector4(1, 0)] },
    uShBias: { value: -0.0015 },
  };
  const materials = new Set();
  let mode = 0, light = null, scan = 0, ambientSet = false;
  const v = new THREE.Vector3(), v2 = new THREE.Vector3();

  function findLight() {
    light = null;
    scene.traverse((o) => { if ((o.isSunLight || o.isDirectionalLight) && o.visible && (!light || o.intensity > light.intensity)) light = o; });
  }

  // What a white card lying in open shade would measure: hemisphere, ambient and image lighting together.
  // One pixel, rendered once per change of lighting, so dust in the shade matches the ground it came from.
  let card = null, cardKey = '';
  function measureSky() {
    const { renderer } = ctx, parts = [];
    scene.traverse((o) => { if ((o.isHemisphereLight || o.isAmbientLight || o.isLightProbe) && o.visible) parts.push(o); });
    const key = [scene.environment ? scene.environment.uuid : 0, scene.environmentIntensity, ...parts.map((o) => o.uuid + o.intensity + o.color.getHex())].join();
    if (key === cardKey) return; cardKey = key;
    if (!parts.length && !scene.environment) return;
    const s = new THREE.Scene(); s.environment = scene.environment; s.environmentIntensity = scene.environmentIntensity; s.environmentRotation.copy(scene.environmentRotation);
    for (const o of parts) s.add(o.clone());
    const geo = new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    s.add(new THREE.Mesh(geo, mat));
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5); cam.position.y = 2; cam.lookAt(0, 0, 0);
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    const keep = [renderer.getRenderTarget(), renderer.toneMapping, renderer.shadowMap.autoUpdate];
    renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(s, cam);
    const px = new Uint16Array(4); renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
    renderer.setRenderTarget(keep[0]); renderer.toneMapping = keep[1]; renderer.shadowMap.autoUpdate = keep[2];
    rt.dispose(); geo.dispose(); mat.dispose();
    const c = [0, 1, 2].map((i) => THREE.DataUtils.fromHalfFloat(px[i]));
    card = c.every(Number.isFinite) && c[1] > 1e-4 ? new THREE.Color(...c) : null;
  }

  function setMode(m) {
    if (m === mode) return;
    mode = m;
    for (const mat of materials) { mat.defines.SHADOW_MODE = m; mat.needsUpdate = true; }
  }

  return {
    uniforms: u,
    register(mat) { mat.defines.SHADOW_MODE = mode; materials.add(mat); },
    setAmbient(color) { u.uSkyRad.value.copy(color); ambientSet = true; },

    update(dt) {
      if (scan-- <= 0) {                       // lights rarely change: look again about every 2 s
        scan = 60;
        findLight();
        const sun = ctx.world && ctx.world.sun;
        if (sun && sun.direction) {
          v.copy(sun.direction).normalize();
          u.uSunDir.value.copy(v.y < 0 ? v.negate() : v);
          u.uSunRad.value.set(sun.color ?? 0xffffff).multiplyScalar((sun.intensity ?? 3) / Math.PI);
        } else if (light) {
          light.getWorldPosition(v);
          if (light.target) v.sub(light.target.getWorldPosition(v2));
          u.uSunDir.value.copy(v).normalize();
          u.uSunRad.value.copy(light.color).multiplyScalar(light.intensity / Math.PI);
        }
        if (!ambientSet) {
          const amb = ctx.world && ctx.world.ambient;       // optional: radiance colour from the world
          try { if (!amb) measureSky(); } catch (e) { console.warn('fx: sky light not measured', e); }
          if (amb) u.uSkyRad.value.copy(amb);
          else if (card) u.uSkyRad.value.copy(card).multiplyScalar(0.56);   // walls hide part of the sky but give back sunlight
          if (!amb && card) { const b = 0.022; u.uSkyRad.value.r += u.uSunRad.value.r * b; u.uSkyRad.value.g += u.uSunRad.value.g * b * 0.8; u.uSkyRad.value.b += u.uSunRad.value.b * b * 0.55; }
          else {
            const l = luminance(u.uSunRad.value);
            u.uSkyRad.value.setRGB(0.17 * l, 0.195 * l, 0.235 * l);
          }
        }
      }
      const f = scene.fog;
      if (f) u.uFog.value.set(f.color.r, f.color.g, f.color.b, f.isFogExp2 ? f.density : 1.2 / f.far);
      else u.uFog.value.w = 0;
    },

    // Called right before a particle draw, after the shadow pass of this frame.
    bind(material) {
      const sh = light && light.castShadow && light.shadow;
      const map = sh && sh.map, depth = map && map.depthTexture;
      if (!depth) setMode(0);
      else {
        u.uShMap.value = depth;
        setMode(depth.compareFunction ? 1 : 2);
        if (typeof sh.getMatrix === 'function' && sh._cascadeData) {
          for (let i = 0; i < 2; i++) { u.uShMat.value[i].copy(sh.getMatrix(i)); u.uShRange.value[i].copy(sh._cascadeData[i]); }
        } else {
          u.uShMat.value[0].copy(sh.matrix); u.uShRange.value[0].set(0, 1e9, 0, 0); u.uShRange.value[1].set(1, 0, 0, 0);
        }
      }
      material.uniformsNeedUpdate = true;
    },
  };
}
