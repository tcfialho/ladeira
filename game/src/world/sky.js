import {makeTanker} from './harbour.js';
function prefilter(THREE, renderer, texture) {
  const pm = new THREE.PMREMGenerator(renderer);
  try {
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return pm.fromEquirectangular(texture).texture;
  } finally {
    pm.dispose();
    texture.dispose();
  }
}

async function loadEnvironment({ THREE, scene, assets, renderer }, dir, sun) {
  try {
    const hdr = await assets.hdr(dir + 'ambiente.hdr');
    scene.environment = prefilter(THREE, renderer, hdr);
    // Rotate only around Y (azimuth) so the urban horizon stays level instead of tilting 16.8 deg.
    // Urban Street 04 solar peak, measured in the unflipped 1024 x 512 image.
    const longitude = (614.5 / 1024 - .5) * 2 * Math.PI;
    const latitude = (.5 - 172.5 / 512) * Math.PI;
    const sourceSun = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - latitude, Math.PI / 2 - longitude);
    const yaw = Math.atan2(sun.x, sun.z) - Math.atan2(sourceSun.x, sourceSun.z);
    scene.environmentRotation.set(0, yaw, 0);
    scene.environmentIntensity = 0.68;
  } catch (error) {
    console.warn('HDR environment failed, using env.png', error);
    const png = await assets.texture(dir + 'env.png', { srgb: true });
    scene.environment = prefilter(THREE, renderer, png);
    scene.environmentRotation.set(0, 0, 0);
    scene.environmentIntensity = 1;
  }
}

export async function makeSky(context, dir, T) {
  const { THREE, scene, assets } = context;
  const sun = new THREE.Vector3(...T.sun).normalize();
  const [tex, bay] = await Promise.all([
    assets.texture(dir + 'sky.jpg', { srgb: true, aniso: 4 }),
    assets.texture(dir+'baia.png',{srgb:true,aniso:4}),
    loadEnvironment(context, dir, sun),
  ]);
  tex.wrapS = THREE.RepeatWrapping; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  const m = new THREE.ShaderMaterial({ depthWrite: false, depthTest: true, side: THREE.BackSide, uniforms: { tanker:{value:makeTanker(THREE)}, bay:{value:bay}, clock:{value:0},height:{value:0}, t: { value: tex }, sun: { value: sun }, az: { value: Math.atan2(sun.x, -sun.z) } },
    vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}',
    fragmentShader: `uniform sampler2D t,bay,tanker;uniform float clock,height;uniform vec3 sun;uniform float az;varying vec3 d;
      vec3 vessel(vec3 sea, vec2 uv, vec2 centre, float width){
        vec2 pos=(uv-centre)/vec2(width,abs(width)*.78)+vec2(.67,.37);
        vec4 paint=texture2D(tanker,clamp(pos,0.,1.));
        float inside=step(0.,min(min(pos.x,1.-pos.x),min(pos.y,1.-pos.y)));
        return mix(sea,paint.rgb,inside*paint.a*.95);
      }
      void main(){vec3 n=normalize(d);float u=.5+(atan(n.x,-n.z)-az)/6.2831853;float v=asin(clamp(n.y,0.,1.))/1.5707963;
      vec3 c=textureLod(t,vec2(u,clamp(v,.004,.996)),0.).rgb;float a=dot(n,sun);c=pow(max(c,0.),vec3(1.16))*.92;float yaw=atan(n.x,-n.z);
      float altitude=asin(clamp(n.y,-1.,1.));
      float clouds=smoothstep(.045,.17,altitude);
      vec2 uv=vec2(.5+(yaw+.18)/3.9,.475+altitude/1.23+.095*(1.-height)*(1.-smoothstep(-.32,.0,altitude)));
      uv.x+=.065*sin(clock*.032)*clouds;
      vec3 coast=texture2D(bay,clamp(uv,.001,.999)).rgb;
      if(uv.y<.49 && uv.y>.21){
        coast=vessel(coast,uv,vec2(.546+.013*sin(clock*.012),.417),.046);
        coast=vessel(coast,uv,vec2(.691-.011*sin(clock*.015),.329),-.057);
      }
      float coverage=smoothstep(0.,.105,min(uv.x,1.-uv.x))*(1.-smoothstep(.81,1.,uv.y));
      // Water near the slope retains contrast. Distant headlands receive more skylight.
      float horizon=smoothstep(.30,.48,uv.y)*(1.-clouds);
      vec3 air=mix(vec3(.34,.54,.72),vec3(.94,.80,.62),pow(max(a,0.),6.));
      coast=mix(coast,air,.105+.24*horizon);
      c=mix(c,coast*mix(.94,1.36,clouds),coverage);
      c+=vec3(1.,.93,.8)*(55.*smoothstep(.99992,.99997,a)+1.1*pow(max(a,0.),900.)+.18*pow(max(a,0.),60.));gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
      }` });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m); dome.frustumCulled = false; dome.renderOrder = 10; scene.add(dome);
  scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(.42, .56, .74), .0016); scene.background = null;
  return { update(time,y) { m.uniforms.clock.value=time; m.uniforms.height.value=THREE.MathUtils.clamp(y/250,0,1); } };
}
