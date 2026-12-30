// Dust puffs. One instanced draw call; all motion is a closed-form function of age in the vertex shader,
// so the CPU only writes a particle once, when it is born.
import { LIGHT_PARS } from './light.js';

const STRIDE = 32;

const VERT = /* glsl */`
precision highp float;
${LIGHT_PARS}
attribute vec4 aPos;    // xyz, birth
attribute vec4 aVel;    // xyz, life
attribute vec4 aShape;  // start size, end size, seed, drag
attribute vec4 aTint;   // albedo, opacity
attribute vec4 aFloor;  // ground plane n, d
attribute vec4 aWallA; attribute vec4 aWallB; // nearest wall faces n, d (d = 1e3 when there is none)
attribute vec4 aAir;    // wind travel at birth xz, lift, 1 = wind-blown (thin from the start), 0.5 = low veil, 0.2 = jet at the rider's hand
uniform float uTime;
uniform vec2 uWindTravel;
uniform vec3 uBike; uniform vec4 uBikeDir; // dir, wake radius
varying vec4 vUv; varying float vMix;
varying vec3 vTint; varying vec3 vSunPos; varying vec3 vSunNeg; varying vec3 vSky;
varying float vAlpha; varying float vHeight; varying vec2 vWall; varying float vSoft; varying float vViewZ;
varying vec4 vFogc; varying vec3 vVeil;
void main(){
  float age=uTime-aPos.w, n=age/aVel.w;
  if(n<0.0||n>=1.0||aTint.a<=0.0){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  float seed=aShape.z, k=aShape.w;
  float ex=exp(-k*age);
  vec3 p=aPos.xyz+aVel.xyz*(1.0-ex)/k;
  vec2 travel=uWindTravel-aAir.xy;
  p.xz+=travel*(1.0-ex);
  // Curl of a travelling stream function. Nearby grains turn together.
  vec2 qAir=(aPos.xz-travel*.45)*1.8;
  vec2 curl=vec2(sin(qAir.x)*cos(qAir.y),-cos(qAir.x)*sin(qAir.y));
  p.xz+=curl*(.19*age*(1.-.45*n));
  p.y+=aAir.z*age;
  // slow rolling turbulence, growing with age
  float s6=seed*6.2831;
  p+=vec3(sin(age*1.7+s6*3.0),0.45*sin(age*2.3+s6*5.0),cos(age*1.4+s6*7.0))*0.10*age*(1.0-0.4*n);
  float grow=1.0-exp(-4.2*age/(0.5+0.35*aVel.w));
  float size=mix(aShape.x,aShape.y,grow);
  // air pushed aside by the rider
  float jet=step(0.1,aAir.w)*step(aAir.w,0.29);
  vec3 rel=p-uBike; float along=dot(rel,uBikeDir.xyz); vec3 side=rel-uBikeDir.xyz*along;
  float wk=uBikeDir.w*smoothstep(1.1,-0.2,along)*smoothstep(-5.0,-0.5,along)*(1.0-jet);
  float r2=dot(side,side)+0.02; p+=side*(sqrt(1.0+wk*wk/r2)-1.0);
  float veil=step(0.3,aAir.w)*step(aAir.w,0.7);
  // rest on the ground instead of sinking into it
  float h=dot(aFloor.xyz,p)+aFloor.w; p+=aFloor.xyz*max(0.0,size*mix(0.22,0.17,veil)-h);
  // pile up along a wall instead of passing through it
  p+=aWallA.xyz*max(0.0,size*0.30-dot(aWallA.xyz,p)-aWallA.w);
  p+=aWallB.xyz*max(0.0,size*0.30-dot(aWallB.xyz,p)-aWallB.w);

  vec4 mv=viewMatrix*vec4(p,1.0); float z=-mv.z;
  float ang=mix(s6,(fract(seed*5.0)-0.5)*0.7+step(0.5,fract(seed*11.0))*3.1416,veil)+(fract(seed*17.0)-0.5)*0.9*age; float ca=cos(ang), sa=sin(ang);
  vec2 q=position.xy; vec2 off=vec2(ca*q.x-sa*q.y, sa*q.x+ca*q.y)*size; off*=mix(vec2(1.0),vec2(1.35,0.6),veil);
  mv.xy+=off; gl_Position=projectionMatrix*mv;
  vec3 camR=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
  vec3 camU=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vec3 wp=p+camR*off.x+camU*off.y;
  vHeight=dot(aFloor.xyz,wp)+aFloor.w; vWall=vec2(dot(aWallA.xyz,wp)+aWallA.w,dot(aWallB.xyz,wp)+aWallB.w); vSoft=size*mix(mix(0.30,0.20,veil),0.05,jet)+mix(0.03,0.005,jet); vViewZ=z;

  vVeil=vec3(q*2.0,max(veil,jet*0.8));
  // flipbook: 4 puffs x 16 ages in an 8x8 sheet
  float fr=mix(mix(mix(2.5,7.0,aAir.w),8.0,max(veil,jet)),15.0,1.0-pow(1.0-n,1.7)), f0=floor(fr), f1=min(f0+1.0,15.0); vMix=fr-f0;
  float base=floor(fract(seed*7.31)*4.0)*16.0;
  vec2 cuv=vec2(q.x*0.985+0.5,0.5-q.y*0.985);
  float i0=base+f0,i1=base+f1;
  vUv.xy=(vec2(mod(i0,8.0),floor(i0/8.0))+cuv)/8.0;
  vUv.zw=(vec2(mod(i1,8.0),floor(i1/8.0))+cuv)/8.0;

  // sun direction in the rotated sprite frame: x, y, and behind
  vec3 L=(viewMatrix*vec4(uSunDir,0.0)).xyz;
  vec3 l=vec3(ca*L.x+sa*L.y,-sa*L.x+ca*L.y,-L.z);
  float sh=(sunTap(p,z)+sunTap(p+camU*size*0.3,z)+sunTap(p-camR*size*0.35,z)+sunTap(p+camR*size*0.35,z))*0.25;
  vec3 V=normalize(p-cameraPosition);
  float fwd=max(dot(V,uSunDir),0.0); fwd*=fwd; fwd*=fwd;
  vec3 sun=uSunRad*sh*(0.80+2.2*fwd*fwd);
  vec3 a=max(l,0.0), b=max(-l,0.0);
  vSunPos=a*a; vSunNeg=b*b; vTint=aTint.rgb*sun; vSky=aTint.rgb*uSkyRad;

  float fade=smoothstep(0.0,0.05+0.6*smoothstep(0.6,1.0,aAir.w),age+0.03*jet)*(1.0-mix(n,n*n,jet));
  fade*=mix(smoothstep(0.45,1.45,z),smoothstep(0.18,0.50,z),jet);                       // never a wall of dust on the lens
  fade*=1.0-0.75*smoothstep(0.8,2.4,size/max(z,0.01)); // and bounded overdraw
  vAlpha=aTint.a*fade;
  if(vAlpha<0.003) gl_Position=vec4(2.0,2.0,2.0,1.0);
  float fg=1.0-exp(-uFog.w*uFog.w*z*z); vFogc=vec4(uFog.rgb,fg);
}`;

const FRAG = /* glsl */`
precision highp float;
uniform sampler2D uA; uniform sampler2D uB;
#ifdef SCENE_DEPTH
  uniform highp sampler2D uDepth; uniform vec4 uDepthInfo; // 1/w, 1/h, near, far
#endif
varying vec4 vUv; varying float vMix;
varying vec3 vTint; varying vec3 vSunPos; varying vec3 vSunNeg; varying vec3 vSky;
varying float vAlpha; varying float vHeight; varying vec2 vWall; varying float vSoft; varying float vViewZ;
varying vec4 vFogc; varying vec3 vVeil;
void main(){
  float soft=smoothstep(0.0,1.0,vHeight/vSoft)*smoothstep(0.0,1.3,min(vWall.x,vWall.y)/vSoft);
  #ifdef SCENE_DEPTH
    float d=texture2D(uDepth,gl_FragCoord.xy*uDepthInfo.xy).r;
    float sz=uDepthInfo.z*uDepthInfo.w/(uDepthInfo.w-d*(uDepthInfo.w-uDepthInfo.z));
    soft*=clamp((sz-vViewZ)/vSoft,0.0,1.0);
  #endif
  // a veil has no outline: fade it from its middle outwards
  float rim=max(0.0,1.0-dot(vVeil.xy,vVeil.xy)*1.15); soft*=mix(1.0,rim*rim*(3.0-2.0*rim)*1.35,vVeil.z);
  if(soft<=0.0) discard;
  vec4 A=texture2D(uA,vUv.xy); vec3 B=texture2D(uB,vUv.xy).rgb;
  #ifdef BLEND_FRAMES
    A=mix(A,texture2D(uA,vUv.zw),vMix); B=mix(B,texture2D(uB,vUv.zw).rgb,vMix);
  #endif
  float al=(1.0-exp(-A.a*vAlpha*2.0))*soft;   // softer optical density so track stays readable through dust
  if(al<0.002) discard;
  float lit=dot(A.rgb,vSunPos)+dot(B,vSunNeg);
  float amb=dot(A.rgb+B,vec3(0.1667));
  lit*=0.35+0.85*lit;                       // deeper self-shadow, so a puff keeps its form over pale ground
  vec3 c=vTint*1.25*lit+vSky*(0.35+0.65*amb)+vTint*0.06;
  c=mix(c,vFogc.rgb,vFogc.a);
  gl_FragColor=vec4(c,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor=vec4(gl_FragColor.rgb*al,al);
}`;

export function createDust({ THREE, scene }, light, limits, tex, air, walls) {
  const N = limits.puffs;
  const data = new Float32Array(N * STRIDE);
  for (let i = 0; i < N; i++) { data[i * STRIDE + 3] = -1e4; data[i * STRIDE + 7] = 1; }
  const buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  ['aPos', 'aVel', 'aShape', 'aTint', 'aFloor', 'aAir', 'aWallA', 'aWallB'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  geo.instanceCount = N;

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines: {},
    uniforms: { ...light.uniforms, ...air.uniforms, uA: { value: tex.a }, uB: { value: tex.b }, uDepth: { value: null }, uDepthInfo: { value: new THREE.Vector4() } },
    transparent: true, premultipliedAlpha: true, depthWrite: false,
  });
  if (limits.blend) mat.defines.BLEND_FRAMES = 1;
  light.register(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.name = 'fx-dust';
  mesh.onBeforeRender = (r, s, cam) => {
    light.bind(mat);
    if (mat.uniforms.uDepth.value) { mat.uniforms.uDepthInfo.value.z = cam.near; mat.uniforms.uDepthInfo.value.w = cam.far; }
  };

  let head = 0, written = 0, lastDeath = -1;
  return {
    mesh,
    // o: x y z vx vy vz s0 s1 life drag alpha albedo[3] nx ny nz d lift
    emit(o, age = 0) {
      const i = head * STRIDE, t = air.uniforms.uTime.value - age;
      data[i] = o.x; data[i + 1] = o.y; data[i + 2] = o.z; data[i + 3] = t;
      data[i + 4] = o.vx; data[i + 5] = o.vy; data[i + 6] = o.vz; data[i + 7] = o.life;
      data[i + 8] = o.s0; data[i + 9] = o.s1; data[i + 10] = Math.random(); data[i + 11] = o.drag;
      const j = 0.9 + Math.random() * 0.2, c = o.albedo;
      data[i + 12] = c[0] * j; data[i + 13] = c[1] * j; data[i + 14] = c[2] * j; data[i + 15] = o.alpha;
      data[i + 16] = o.nx; data[i + 17] = o.ny; data[i + 18] = o.nz; data[i + 19] = o.d;
      data[i + 20] = air.uniforms.uWindTravel.value.x - air.wind.x * age; data[i + 21] = air.uniforms.uWindTravel.value.y - air.wind.z * age;
      data[i + 22] = o.lift; data[i + 23] = o.blown;
      walls.nearest(o.x, o.y, o.z, data, i + 24);
      head = (head + 1) % N; written++;
      lastDeath = Math.max(lastDeath, t + o.life);
    },
    flush() {
      if (written) {
        if (buf.updateRanges.length > 24) { buf.clearUpdateRanges(); buf.addUpdateRange(0, N * STRIDE); }   // three.js empties the list after each upload
        const n = Math.min(written, N), start = (head - n + N) % N;
        if (start + n <= N) buf.addUpdateRange(start * STRIDE, n * STRIDE);
        else { buf.addUpdateRange(start * STRIDE, (N - start) * STRIDE); buf.addUpdateRange(0, (start + n - N) * STRIDE); }
        buf.needsUpdate = true; written = 0;
      }
      mesh.visible = lastDeath > air.uniforms.uTime.value;   // no draw call when the air is clean
    },
    setSceneDepth(d) {
      mat.uniforms.uDepth.value = d ? d.texture : null;
      if (d) { mat.uniforms.uDepthInfo.value.x = 1 / d.width; mat.uniforms.uDepthInfo.value.y = 1 / d.height; }
      const on = !!d;
      if (on !== ('SCENE_DEPTH' in mat.defines)) { if (on) mat.defines.SCENE_DEPTH = 1; else delete mat.defines.SCENE_DEPTH; mat.needsUpdate = true; }
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}
