import { gpuName } from '../perf/device.js';
import {createVelocityPass} from './velocity.js';
import {makeGrade} from './grade.js';
// The GoPro: moves the camera, renders the scene and turns it into action-camera footage.
import { createRig } from './rig.js';
import { noiseTexture, dirtTexture, blueNoiseTexture } from './textures.js';
import * as S from './shaders.js';

// maxPixels caps the 3D render; the last pass upscales to the canvas.
const LEVELS = {
  low:    { maxPixels: 0.62e6, supersample: 1.0, samples: 2, taps: 4, ghosts: false, packed: true },
  medium: { maxPixels: 1.20e6, supersample: 1.1, samples: 4, taps: 6, ghosts: false, packed: true },
  high:   { maxPixels: 8.30e6, supersample: 2.1, samples: 4, taps: 10, ghosts: false, packed: false },
};

const DEFAULTS = {
  hfov: 115,            // degrees across the screen, landscape
  filmAspect: 1.5,      // SuperView: a tall picture widened at the sides, so hands and bar stay in frame
  speedFov: 3,          // extra degrees at full speed
  tallAspect: .64,       // the same for upright phones, width over height
  curvature: 2.22,       // 1 = straight lines stay straight, 2 = strong fisheye
  overscan: 1.035,      // spare border for rolling shutter
  shake: 1, stabilise: .06, stabiliseLimit: .07, lookIntoTurn: .06, wind: 1,
  shutterSun: 1 / 640, shutterShade: 1 / 380, maxBlur: .010, // maxBlur: crisp detail with subtle edge speed cues
  rigHalfWidth: .6, rigBottom: -.14, rigTop: 1.3, // metres, in bike space: the box that holds bike and arms
  rollingShutter: .0024, // seconds to read the sensor
  exposureBias: .06, evMin: -6, evMax: 4.5, whiteBalance: .52,
  bloom: .016, veil: .003, flare: .53, vignette: .155, smudge: .02, dirt: .02, dirtGrowth: .5,
  saturation: 1.05, contrast: .04, holdHighlights: 1.12,
  sharpen: .42, fringe: 0, codec: 0, grain: .004,
  skyDistance: 0,       // metres past which depth counts as sky; 0 = half the far plane
  enabled: true,
};

export async function create(ctx) {
  const { THREE, scene, camera, renderer, events } = ctx;
  const params = { ...DEFAULTS };
  const grade=makeGrade(THREE,.28,1.36,.067);
  const contact=.34;
  // Static opaque surfaces share their exact geometry with the colour pass.
  // Fill depth first so covered walls never run the expensive lighting shader.
  const DEPTH_LAYER=1;
  // Submit depth and colour together so MSAA resolves only once. Children
  // inherit zone visibility and the exact transform of their opaque parent.
  const depthOnly=ctx.quality==='high' ? new THREE.MeshBasicMaterial({colorWrite:false}) : null;
  const depthMeshes=[];
  if(depthOnly && !ctx.isFluid){
    const surfaces=[];
    scene.traverse(object=>{
      if(object.isMesh && object.material.userData.opaqueBuilding)surfaces.push(object);
    });
    for(const surface of surfaces){
      const depthMesh=new THREE.Mesh(surface.geometry,depthOnly);
      depthMesh.matrixAutoUpdate=false;
      depthMesh.renderOrder=-100;
      surface.add(depthMesh);
      depthMeshes.push(depthMesh);
    }
  }
  if(ctx.isFluid)scene.traverse(object=>{
    if(object.isMesh && object.material.userData.opaqueBuilding)object.layers.enable(DEPTH_LAYER);
  });
  function renderDepth(){
    const mask=camera.layers.mask, override=scene.overrideMaterial;
    const shadow=renderer.shadowMap, auto=shadow.autoUpdate, pending=shadow.needsUpdate;
    try{
      shadow.autoUpdate=shadow.needsUpdate=false;
      camera.layers.set(DEPTH_LAYER);
      scene.overrideMaterial=depthOnly;
      renderer.render(scene,camera);
    }finally{
      camera.layers.mask=mask;
      scene.overrideMaterial=override;
      shadow.autoUpdate=auto;
      shadow.needsUpdate=pending;
    }
  }
  const rig = createRig(THREE, events, params);
  const gl = renderer.getContext();
  // Raptor Lake-P shares bandwidth with the CPU. Keep native output, 4x MSAA
  // and temporal resolve. Avoid resampling the same output twice.
  const isRaptorLake = /Intel.*RPL-P/i.test(gpuName(gl));
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const canPack = !!gl.getExtension('EXT_color_buffer_float');

  let lastFixed=false;
  let level = LEVELS[ctx.quality] ?? LEVELS.medium, renderScale = 1;
  let outW = 1, outH = 1, w = 1, h = 1, targets = null, frame = 0, dirt = params.dirt, reset = true;

  const vec2 = (x = 0, y = 0) => new THREE.Vector2(x, y);
  const noise = noiseTexture(THREE), dirtTex = dirtTexture(THREE), blue = blueNoiseTexture(THREE);
  const quad = new THREE.Mesh(new THREE.BufferGeometry());
  quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  quad.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quadScene.add(quad);
  quadScene.matrixWorldAutoUpdate = false;

  const mat = (vertexShader, fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader, fragmentShader, defines, toneMapped: false,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const base = {};
  if (!hdr) base.NO_HDR = 1;
  if (renderer.capabilities.reversedDepthBuffer) base.REVERSED_DEPTH = 1;

  const velocity=hdr?createVelocityPass(ctx):null;
  const jitter=vec2(),lastJitter=vec2(),lastCamera=new THREE.Matrix4();
  const offsets=[
    [0, -1/6],
    [-.25, 1/6],
    [.25, -7/18],
    [-.375, -1/18],
    [.125, 5/18],
    [-.125, -5/18],
    [.375, 1/18],
    [-.4375, 7/18],
  ];
  let hasHistory=false;
  const resolve=mat(S.quadVert,S.temporalFrag,{
    tCurrent:null,tDepth:null,tVelocity:null,tHistory:null,uLastProjection:new THREE.Matrix4(),
    uNearFar:vec2(),uPixel:vec2(),uTanHalf:vec2(),uFrame:0,uReset:1,uContact:contact,uJitter:jitter,
  },{...base,AO_SLICES:ctx.isFluid?1:3});

  const pre = mat(S.quadVert, S.prefilterFrag, { tSrc: null, uTexel: vec2() });
  const down = mat(S.quadVert, S.downFrag, { tSrc: null, uTexel: vec2() });
  const up = mat(S.quadVert, S.upFrag, { tSrc: null, tBase: null, uTexel: vec2(), uSpread: .6 });
  const meter = mat(S.quadVert, S.meterFrag, { tSrc: null, tPrev: null, uDt: 0, uReset: 1, uBias: 0, uWbStrength: 0, uEvRange: vec2() });
  const lens = mat(S.lensVert, S.lensFrag, {
    uJitter:jitter,uLastJitter:lastJitter,tVelocity:null,tGrade:grade, toneMappingExposure:1, tScene: null, tDepth: null, tBloom: null, tWide: null, tDirt: dirtTex, tBlue: blue, tMeter: null,
    uNearFar: vec2(), uSun: new THREE.Vector3(), uSunP: vec2(), uSunRadius: vec2(), uSunColor: new THREE.Vector3(1, 1, 1),
    uShutter: vec2(), uDt: 1 / 30, uSkyZ: 100, uManualEv: 0,
    uAspectN: vec2(), uOver: vec2(), uTanHalf: vec2(), uRoll: vec2(), uPixel: vec2(), uRigBox: new THREE.Vector3(), uStretch: vec2(1, 0), uTall: 0, uToBike: new THREE.Matrix4(),
    uWobble: new THREE.Vector4(), uLens: new THREE.Vector3(), uReproj: new THREE.Matrix4(),
    uMaxBlur: 1, uBloom: 0, uVeil: 0, uFlare: 0, uDirt: 0, uSmudge: 0, uVignette: 0, uFrame: 0, uSat: 1, uContrast: 0, uHold: 0,
  }, { ...base, TAPS: level.taps });
  const video = mat(S.videoVert, S.videoFrag, {
    tSrc: null, tNoise: noise, tMeter: null, uManualEv: 0, uTexel: vec2(), uSize: vec2(), uNoiseShift: vec2(),
    uSharpen: 0, uFringe: 0, uCodec: 0, uGrain: 0, uGop: 0,
  }, { ...base });

  const target = (tw, th, type, extra = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(tw)), Math.max(1, Math.round(th)), {
    type, format: type === THREE.UnsignedInt101111Type ? THREE.RGBFormat : THREE.RGBAFormat,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...extra,
  });

  const meterType = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const meters = [0, 1].map(() => target(1, 1, meterType, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));

  function build() {
    if (targets) for (const t of [targets.scene, targets.ldr, ...targets.down, ...targets.up, ...targets.temporal]) { t.depthTexture?.dispose(); t.dispose(); }
    const pixels = outW * outH;
    const budget = (isRaptorLake || ctx.isFluid) && level === LEVELS.high
      ? Math.min(level.maxPixels, pixels)
      : level.maxPixels;
    const adaptiveScale = Math.min(level.supersample, Math.sqrt(budget / pixels)) * renderScale;
    const s = (ctx.resolution.fixed && (isRaptorLake || ctx.isFluid || level !== LEVELS.high)) ? 1 : Math.max(adaptiveScale, Math.sqrt(ctx.resolution.minimumPixels / pixels));
    w = Math.max(16, Math.round(outW * s)); h = Math.max(16, Math.round(outH * s));
    if (!ctx.resolution.fixed && w*h < ctx.resolution.minimumPixels) {
      h = Math.ceil(ctx.resolution.minimumPixels / w);
    }
    // 11-bit float needs half the bandwidth of half float, and the scene has no use for alpha.
    const type = !hdr ? THREE.UnsignedByteType : level.packed && canPack ? THREE.UnsignedInt101111Type : THREE.HalfFloatType;
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    const sceneRT = target(w, h, type, { depthBuffer: true, samples: ctx.isFluid && hdr && level===LEVELS.high ? 0 : Math.min(level.samples, renderer.capabilities.maxSamples), depthTexture });
    const downs = [4, 8, 16, 32].map((d) => target(w / d, h / d, type));
    hasHistory=false;
    const temporal=hdr?[target(w,h,THREE.HalfFloatType),target(w,h,THREE.HalfFloatType),
      target(w,h,THREE.HalfFloatType,{depthBuffer:true,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter})]:[];
    targets = { temporal,
      scene: sceneRT, down: downs, up: [8, 16].map((d) => target(w / d, h / d, type)),
      ldr: target(Math.min(w, outW), Math.min(h, outH), THREE.UnsignedByteType),
    };
    if (lens.defines.TAPS !== level.taps || !!lens.defines.GHOSTS !== level.ghosts) {
      lens.defines.TAPS = level.taps;
      if (level.ghosts) lens.defines.GHOSTS = 1; else delete lens.defines.GHOSTS;
      lens.needsUpdate = true;
    }
  }

  function measure() {
    const b = renderer.getDrawingBufferSize(vec2());
    if (targets && b.x === outW && b.y === outH && lastFixed===ctx.resolution.fixed) return;
    lastFixed=ctx.resolution.fixed;
    outW = Math.max(1, b.x); outH = Math.max(1, b.y);
    build();
  }

  const pass = (m, rt) => { quad.material = m; renderer.setRenderTarget(rt); renderer.render(quadScene, quadCam); };
  const texel = (u, rt, k = 1) => u.value.set(k / rt.width, k / rt.height);

  const savedP = new THREE.Vector3(), savedQ = new THREE.Quaternion(), tmp = new THREE.Vector3(), tmpM = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  let fovNow = params.hfov;

  // Sizes the rendered frustum so that its corners land exactly on the corners of the bent image.
  function optics(dt, speed) {
    const want = params.hfov + params.speedFov * THREE.MathUtils.smoothstep(speed, 4, 15);
    fovNow += (want - fovNow) * (dt > 0 ? 1 - Math.exp(-dt / .6) : 1);
    const screen = outW / outH, tall = screen < 1;
    // Upright, the camera is simply turned on its side: a touch wide so both hands fit, stretched along the height.
    const a = tall ? Math.max(screen, params.tallAspect) : Math.min(screen, Math.max(params.filmAspect, screen * .74)), n = Math.hypot(a, 1), ax = a / n, ay = 1 / n, k = Math.max(1.01, params.curvature);
    // Portrait keeps the same angle along the longer side.
    const half = THREE.MathUtils.degToRad(fovNow) / 2, tk = Math.tan(half / k) / Math.max(ax, ay);
    const tMax = Math.tan(Math.min(k * Math.atan(tk), 1.31)), o = params.overscan;
    const u = lens.uniforms;
    // Natural proportions in the middle; the sides absorb the widening.
    const mid = Math.max(1, .9 * (tall ? a / screen : screen / a));
    u.uStretch.value.set(mid, 1 - mid); u.uTall.value = tall ? 1 : 0;
    u.uLens.value.set(k, tk, tMax);
    u.uAspectN.value.set(ax, ay);
    u.uOver.value.set(ax * o, ay * o);
    u.uTanHalf.value.set(tMax * ax * o, tMax * ay * o);
    camera.aspect = a; camera.zoom = 1;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tMax * ay * o));
    camera.updateProjectionMatrix();
    return { k, tk, tMax, perRadian: 1 / (k * tk) };
  }

  function sun(o) {
    const s = ctx.world?.sun, u = lens.uniforms;
    u.uSun.value.z = 0;
    if (!s?.direction) return;
    // sun.direction points from the ground to the sun.
    tmp.copy(s.direction).normalize().applyQuaternion(savedQ.copy(camera.quaternion).invert());
    if (tmp.z > -.12) return;
    const x = tmp.x / -tmp.z, y = tmp.y / -tmp.z, t = u.uTanHalf.value;
    u.uSun.value.set(.5 + .5 * x / t.x, .5 + .5 * y / t.y, 1);
    u.uSunRadius.value.set(.022 / t.x, .022 / t.y);
    const tanT = Math.hypot(x, y), r = Math.tan(Math.atan(tanT) / o.k) / o.tk;
    u.uSunP.value.set(x, y).multiplyScalar(tanT > 1e-5 ? r / tanT : 0);
    if (s.color) { const m = Math.max(s.color.r, s.color.g, s.color.b, 1e-3); u.uSunColor.value.set(s.color.r / m, s.color.g / m, s.color.b / m); }
  }

  const onLand = (e) => { if (lastDusty) dirt = Math.min(1, dirt + .02 * ((e.detail ?? e).impact ?? 2)); };
  const onCrash = () => { dirt = Math.min(1, dirt + .3); };
  let lastDusty = false;
  events?.addEventListener('land', onLand);
  events?.addEventListener('crash', onCrash);

  measure();

  const api = {
    params,
    get stats() { return { renderWidth: w, renderHeight: h, outWidth: outW, outHeight: outH, hdr, samples: targets.scene.samples }; },

    render(dt, state = {}) {
      measure();
      dt = Math.min(Math.max(dt || 0, 0), .1);
      const speed = state.speed ?? 0;
      if (!params.enabled) { hasHistory=false; renderer.setRenderTarget(null); renderer.render(scene, camera); return; }

      const mountP = camera.position.clone(), mountQ = camera.quaternion.clone();
      const o = optics(dt, speed);
      rig.update(dt, state, camera);
      camera.updateMatrixWorld(true);
      sun(o);

      lastDusty = state.surface === 'dirt';
      if (state.phase === 'countdown' || state.phase === 'menu') dirt = params.dirt;
      else if (lastDusty && state.grounded !== false) dirt = Math.min(.85, dirt + dt * .006 * params.dirtGrowth * Math.min(speed / 10, 1.5));

      // Dust the fx module reports as hitting the glass right now, 0..1.
      dirt = Math.min(.9, dirt + dt * .2 * (ctx.fx?.lensDust ?? 0) * params.dirtGrowth);

      const T = targets, auto = renderer.info.autoReset, clear = renderer.autoClear, xr = renderer.xr.enabled;
      renderer.info.autoReset = false;
      const info = renderer.info.render, calls0 = info.calls, tris0 = info.triangles;
      renderer.autoClear = true; renderer.xr.enabled = false;
      const restart=!hasHistory || rig.jump;
      lastJitter.copy(jitter);
      if(hdr){
        const [jx,jy]=offsets[frame%offsets.length];
        jitter.set(2*jx/w,2*jy/h);
        if(restart)lastJitter.copy(jitter);
        camera.projectionMatrix.elements[8]=-jitter.x;
        camera.projectionMatrix.elements[9]=-jitter.y;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
      renderer.setRenderTarget(T.scene);
      if(ctx.isFluid){
        renderDepth();
        renderer.autoClear=false;
      }
      renderer.render(scene, camera);
      renderer.autoClear=true;
      api.sceneInfo.calls = info.calls - calls0; api.sceneInfo.triangles = info.triangles - tris0;
      const shadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;

      let resolved=T.scene.texture;
      if(hdr){
        const [previous,next,motion]=T.temporal;
        velocity.render(camera,motion,restart);
        const r=resolve.uniforms;
        r.tCurrent.value=T.scene.texture;r.tDepth.value=T.scene.depthTexture;
        r.tVelocity.value=motion.texture;r.tHistory.value=previous.texture;
        r.uTanHalf.value.copy(lens.uniforms.uTanHalf.value);
        r.uPixel.value.set(1/w,1/h);r.uNearFar.value.set(camera.near,camera.far);
        r.uFrame.value=frame%offsets.length;r.uReset.value=restart?1:0;
        r.uLastProjection.value.multiplyMatrices(lastCamera,camera.matrixWorld);
        pass(resolve,next);
        lastCamera.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
        hasHistory=true;resolved=next.texture;
        T.temporal[0]=next;T.temporal[1]=previous;
        lens.uniforms.tVelocity.value=motion.texture;
        camera.updateProjectionMatrix();
      }
      pre.uniforms.tSrc.value = resolved; texel(pre.uniforms.uTexel, T.scene); pass(pre, T.down[0]);
      for (let i = 1; i < 4; i++) { down.uniforms.tSrc.value = T.down[i - 1].texture; texel(down.uniforms.uTexel, T.down[i - 1]); pass(down, T.down[i]); }
      up.uniforms.tSrc.value = T.down[3].texture; up.uniforms.tBase.value = T.down[2].texture; texel(up.uniforms.uTexel, T.down[3]); pass(up, T.up[1]);
      up.uniforms.tSrc.value = T.up[1].texture; up.uniforms.tBase.value = T.down[1].texture; texel(up.uniforms.uTexel, T.up[1]); pass(up, T.up[0]);

      if (hdr) {
        const m = meter.uniforms;
        m.tSrc.value = T.down[3].texture; m.tPrev.value = meters[0].texture;
        m.uDt.value = dt; m.uReset.value = reset || rig.jump ? 1 : 0; m.uBias.value = params.exposureBias;
        m.uWbStrength.value = params.whiteBalance; m.uEvRange.value.set(params.evMin, params.evMax);
        pass(meter, meters[1]); meters.reverse(); reset = false;
      }

      const u = lens.uniforms, step = rig.jump ? 1 / 30 : dt / Math.max(state.timeScale ?? 1, .05); // slow motion keeps its blur short
      u.tScene.value = resolved; u.tDepth.value = T.scene.depthTexture;
      u.tBloom.value = T.up[0].texture; u.tWide.value = T.up[1].texture; u.tMeter.value = meters[0].texture;
      u.uNearFar.value.set(camera.near, camera.far);
      u.uSkyZ.value = params.skyDistance || camera.far * .5;
      u.uShutter.value.set(params.shutterSun, params.shutterShade); u.uDt.value = step;
      u.uManualEv.value = params.exposureBias;
      u.uRigBox.value.set(params.rigHalfWidth, params.rigBottom, params.rigTop);
      u.uPixel.value.set(1 / w, 1 / h); u.uMaxBlur.value = params.maxBlur * w;
      // Camera space now -> camera space one frame ago.
      u.uReproj.value.compose(rig.prevPosition, rig.prevQuaternion, one).invert().multiply(tmpM.compose(camera.position, camera.quaternion, one));
      if (state.position && state.quaternion) u.uToBike.value.compose(state.position, state.quaternion, one).invert().multiply(tmpM.compose(camera.position, camera.quaternion, one));
      const rs = params.rollingShutter * o.perRadian, wob = rig.vibration * .0022 * params.shake;
      u.uRoll.value.set(-rig.omega.y * rs, rig.omega.x * rs).clampLength(0, .03);
      u.uWobble.value.set(wob, wob * .5, 9 + 5 * Math.sin(frame * 1.7), frame * 2.3);
      u.uBloom.value = params.bloom; u.uVeil.value = params.veil; u.uFlare.value = params.flare;
      u.uDirt.value = dirt; u.uSmudge.value = params.smudge; u.uVignette.value = params.vignette;
      u.uSat.value = params.saturation; u.uHold.value = params.holdHighlights; u.uContrast.value = params.contrast; u.uFrame.value = frame % 64;
      pass(lens, T.ldr);

      const v = video.uniforms;
      v.tSrc.value = T.ldr.texture; v.tMeter.value = meters[0].texture; v.uManualEv.value = params.exposureBias;
      texel(v.uTexel, T.ldr); v.uSize.value.set(T.ldr.width, T.ldr.height);
      v.uNoiseShift.value.set((frame * .618034) % 1, (frame * .754878) % 1);
      v.uSharpen.value = params.sharpen; v.uFringe.value = params.fringe; v.uCodec.value = params.codec; v.uGrain.value = params.grain;
      v.uGop.value = Math.floor(frame / 15) % 97;
      pass(video, null);

      renderer.shadowMap.autoUpdate = shadowAuto; renderer.info.autoReset = auto; renderer.autoClear = clear; renderer.xr.enabled = xr;
      rig.commit(camera);
      camera.position.copy(mountP); camera.quaternion.copy(mountQ);
      frame++;
    },

    // Core can await this instead of renderer.compileAsync: materials compile differently for this target.
    async compile() {
      const rt = renderer.getRenderTarget();
      renderer.setRenderTarget(targets.scene);
      const job = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(rt);
      await job;
    },
    sceneInfo: { calls: 0, triangles: 0 },
    resize() { measure(); },
    setQuality(q) { level = LEVELS[q] ?? level; build(); },
    // For dynamic resolution. Steps under 5% are ignored: each change reallocates the targets.
    setRenderScale(s) { s = Math.max(.4, Math.min(1, s)); if (Math.abs(s - renderScale) >= .05) { renderScale = s; build(); } },
    cleanLens() { dirt = params.dirt; },
    dispose() {
      rig.dispose(); events?.removeEventListener('land', onLand); events?.removeEventListener('crash', onCrash);
      for (const t of [targets.scene, targets.ldr, ...targets.down, ...targets.up, ...targets.temporal, ...meters]) { t.depthTexture?.dispose(); t.dispose(); }
      for (const m of [pre, down, up, meter, resolve, lens, video]) m.dispose();
      for(const mesh of depthMeshes)mesh.removeFromParent();
      depthOnly?.dispose();velocity?.dispose(); grade.dispose(); noise.dispose(); blue.dispose(); dirtTex.dispose(); quad.geometry.dispose();
    },
  };
  return api;
}
