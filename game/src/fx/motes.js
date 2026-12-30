// Pollen and airborne dust. A box of points that follows the camera and wraps around, entirely on the GPU.
// They stay faint in open sun and gather where a sunbeam crosses shade, as real dust reads on camera; they flare when seen against it, slide around the rider like the
// air does, and streak with the shutter.
import { LIGHT_PARS } from './light.js';

const VERT = /* glsl */`
precision highp float;
${LIGHT_PARS}
attribute vec4 aSeed;                 // position in the box, kind
uniform float uTime; uniform vec3 uDrift; uniform vec3 uBox;
uniform vec3 uBike; uniform vec4 uBikeDir;
uniform vec3 uCamVel; uniform vec3 uCamSpin; uniform float uShutter; uniform vec2 uRes; uniform float uGain;
varying vec2 vQ; varying vec3 vCol; varying float vA; varying float vLen;
void main(){
  float kind=aSeed.w;
  float pollen=step(0.62,kind), fluff=step(0.985,kind);
  vec3 lo=cameraPosition-uBox*0.5;
  float slow=mix(1.0,0.75,pollen);
  vec3 w=aSeed.xyz*uBox+uDrift*slow;
  float s=kind*91.7;
  w+=vec3(sin(uTime*0.7+s),sin(uTime*0.53+s*1.7)*0.6,cos(uTime*0.61+s*2.3))*0.16;
  vec3 p=lo+mod(w-lo,uBox);
  vec3 e=abs(p-cameraPosition)/(uBox*0.5);
  float fade=1.0-smoothstep(0.72,1.0,max(e.x,max(e.y,e.z)));
  // streamlines around the rider
  vec3 rel=p-uBike; float along=dot(rel,uBikeDir.xyz); vec3 side=rel-uBikeDir.xyz*along;
  float wk=uBikeDir.w*smoothstep(1.4,-0.1,along);
  float r2=dot(side,side)+0.004; p+=side*(sqrt(1.0+wk*wk/r2)-1.0);

  vec4 mv=viewMatrix*vec4(p,1.0); float z=-mv.z;
  if(z<0.10||fade<=0.0){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  vec3 rc=p-cameraPosition;
  vec3 prev=p+(uCamVel+cross(uCamSpin,rc))*uShutter;
  vec4 mv0=viewMatrix*vec4(prev,1.0); mv0.z=min(mv0.z,-0.08);
  vec4 c1=projectionMatrix*mv, c0=projectionMatrix*mv0;
  vec2 s1=c1.xy/c1.w*uRes*0.5, s0=c0.xy/c0.w*uRes*0.5;
  vec2 d=s0-s1; float len=length(d); vec2 dir=len>0.01?d/len:vec2(1.0,0.0); len=min(len,uRes.y*0.04);
  // a small action-camera lens blurs a near point into a disc the size of its aperture (about 1.3 mm)
  float real=mix(0.0004+0.0005*fract(s),0.0007+0.0007*fract(s),pollen)+fluff*0.0015;
  float px=(real+0.0009)*projectionMatrix[1][1]*uRes.y*0.5/z;
  float size=max(px,1.4);
  float energy=min(1.0,px/size*1.5);
  energy*=pow(size/(size+len),0.45);
  vec2 q=position.xy*2.0;
  vec2 o=dir*(q.x*(size*0.75)+(q.x*0.5+0.5)*len)+vec2(-dir.y,dir.x)*q.y*size*0.75;
  gl_Position=c1; gl_Position.xy+=o/(uRes*0.5)*c1.w;
  vQ=q; vLen=len/(size*1.5);
  float sh=sunTap(p,z);
  // a beam: lit here, shaded a step to either side
  vec3 across=normalize(cross(uSunDir,vec3(0.31,0.17,0.93)))*0.9;
  float beam=sh*(1.0-min(sunTap(p+across,z),sunTap(p-across,z)));
  float mu=dot(rc/length(rc),uSunDir);
  float g=0.72; float hg=(1.0-g*g)/pow(1.0+g*g-2.0*g*mu,1.5);
  // tumbling: flat faces catch the light now and then
  float glint=0.55+0.9*pow(0.5+0.5*sin(uTime*(3.0+5.0*fract(s*3.1))+s*9.0),6.0);
  vec3 alb=mix(vec3(0.82,0.78,0.71),vec3(0.93,0.88,0.74),pollen); alb=mix(alb,vec3(0.95),fluff);
  vCol=alb*(uSunRad*sh*(0.75+0.6*hg)*glint+uSkyRad*0.45);
  vA=energy*fade*smoothstep(0.10,0.45,z)*uGain*mix(0.03,mix(0.07,1.0,beam),sh)*mix(0.7,1.0,pollen);
  if(vA<0.004) gl_Position=vec4(2.0,2.0,2.0,1.0);
}`;
const FRAG = /* glsl */`
precision mediump float;
varying vec2 vQ; varying vec3 vCol; varying float vA; varying float vLen;
void main(){
  // capsule: round ends however long the streak is
  float x=vQ.x*(1.0+vLen); x=sign(x)*max(abs(x)-vLen,0.0);
  float r=length(vec2(x,vQ.y));
  float a=smoothstep(1.0,0.45,r)*vA;
  if(a<0.004) discard;
  gl_FragColor=vec4(vCol,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor=vec4(gl_FragColor.rgb*a,a);
}`;

export function createMotes({ THREE, renderer }, light, limits, air) {
  const N = limits.motes, seeds = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) seeds[i] = Math.random();
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines: {}, transparent: true, premultipliedAlpha: true, depthWrite: false,
    uniforms: { ...light.uniforms, ...air.uniforms, uBox: { value: new THREE.Vector3(11, 6, 11) }, uRes: { value: new THREE.Vector2(1, 1) }, uGain: { value: 0.85 } },
  });
  light.register(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.name = 'fx-motes';
  mesh.onBeforeRender = () => {
    const rt = renderer.getRenderTarget();
    if (rt) mat.uniforms.uRes.value.set(rt.width, rt.height); else renderer.getDrawingBufferSize(mat.uniforms.uRes.value);
    light.bind(mat);
  };
  return { mesh, setGain(g) { mat.uniforms.uGain.value = g; }, dispose() { geo.dispose(); mat.dispose(); } };
}
