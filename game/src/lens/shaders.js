// GLSL ES 3.00. All passes are full-screen triangles.
const HEAD = /* glsl */`
precision highp float;
precision highp sampler2D;
`;

const LUMA = /* glsl */`
float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
`;

export const quadVert = /* glsl */`
out vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`;

// Scene -> 1/4 size. Clamps fireflies so one hot pixel cannot flash the bloom.
export const prefilterFrag = HEAD + LUMA + /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel;
in vec2 vUv; out vec4 o;
vec3 tap(vec2 d){ vec3 c = min(max(texture(tSrc, vUv + d * uTexel).rgb, 0.), vec3(60.)); return c; }
void main(){
  vec3 a = tap(vec2(-1.,-1.)), b = tap(vec2(1.,-1.)), c = tap(vec2(-1.,1.)), d = tap(vec2(1.,1.));
  vec4 w = 1. / (1. + vec4(luma(a), luma(b), luma(c), luma(d)));
  o = vec4((a*w.x + b*w.y + c*w.z + d*w.w) / dot(w, vec4(1.)), 1.);
}`;

export const downFrag = HEAD + /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel;
in vec2 vUv; out vec4 o;
void main(){
  vec3 c = texture(tSrc, vUv).rgb * 4.;
  c += texture(tSrc, vUv + uTexel * vec2(-1.,-1.)).rgb;
  c += texture(tSrc, vUv + uTexel * vec2( 1.,-1.)).rgb;
  c += texture(tSrc, vUv + uTexel * vec2(-1., 1.)).rgb;
  c += texture(tSrc, vUv + uTexel * vec2( 1., 1.)).rgb;
  o = vec4(c / 8., 1.);
}`;

// Tent upsample of the wider level, mixed with the sharper one.
export const upFrag = HEAD + /* glsl */`
uniform sampler2D tSrc, tBase; uniform vec2 uTexel; uniform float uSpread;
in vec2 vUv; out vec4 o;
void main(){
  vec2 t = uTexel;
  vec3 c = texture(tSrc, vUv).rgb * 4.;
  c += (texture(tSrc, vUv + vec2(t.x,0.)).rgb + texture(tSrc, vUv - vec2(t.x,0.)).rgb
      + texture(tSrc, vUv + vec2(0.,t.y)).rgb + texture(tSrc, vUv - vec2(0.,t.y)).rgb) * 2.;
  c += texture(tSrc, vUv + t).rgb + texture(tSrc, vUv - t).rgb
     + texture(tSrc, vUv + vec2(t.x,-t.y)).rgb + texture(tSrc, vUv + vec2(-t.x,t.y)).rgb;
  o = vec4(mix(texture(tBase, vUv).rgb, c / 16., uSpread), 1.);
}`;

// 1x1 target. r = log2 exposure, gb = white balance gains for red and blue, a = the exposure it is heading for.
export const meterFrag = HEAD + LUMA + /* glsl */`
uniform sampler2D tSrc, tPrev;
uniform float uDt, uReset, uBias, uWbStrength; uniform vec2 uEvRange;
out vec4 o;
void main(){
  float sl = 0., sw = 0.; vec3 avg = vec3(1e-3);
  for (int y = 0; y < 6; y++) for (int x = 0; x < 10; x++) {
    vec2 u = (vec2(x, y) + .5) / vec2(10., 6.);
    vec3 c = max(textureLod(tSrc, u, 0.).rgb, 1e-4);
    vec2 d = (u - vec2(.5, .52)) * vec2(1.5, 1.9);
    float w = .18 + exp(-dot(d, d) * 2.);
    sl += w * log2(luma(c)); sw += w;
    // White comes from the greyish surfaces only: averaging a brick wall would push concrete to cyan.
    vec2 tint = log(c.rb / c.g);
    float grey = exp(-dot(tint, tint) * 5.) * (1.-smoothstep(.55,.75,u.y));
    avg += grey * c / luma(c);
  }
  float L = sl / sw;
  // Shade stays a little darker than sun: the meter corrects 85% of the change.
  float ev = clamp((log2(.18) - L) * .85 + uBias, uEvRange.x, uEvRange.y);
  avg /= luma(avg);
  vec2 wb = clamp(pow(vec2(avg.g) / max(avg.rb, .05), vec2(uWbStrength)), .74, 1.35);
  vec4 p = texelFetch(tPrev, ivec2(0), 0);
  if (uReset > .5) { o = vec4(ev, wb, ev); return; }
  // Closing down for a bright scene is quicker than opening up for a dark one.
  float tau = ev < p.r ? .22 : .48;
  o = vec4(mix(p.r, ev, 1. - exp(-uDt / tau)), mix(p.gb, wb, 1. - exp(-uDt / 2.2)), ev);
}`;

const DEPTH = /* glsl */`
uniform sampler2D tDepth; uniform vec2 uNearFar;
float linZ(vec2 u){
  float d = textureLod(tDepth, u, 0.).r;
#ifdef REVERSED_DEPTH
  d = 1. - d;
#endif
  return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
}`;

// Exposure, shutter and sun occlusion are the same for the whole frame: once per vertex.
export const lensVert = /* glsl */`
precision highp float; precision highp sampler2D;
` + DEPTH + /* glsl */`
uniform sampler2D tMeter; uniform vec3 uSun; uniform vec2 uShutter; uniform float uDt, uSkyZ, uManualEv;
uniform vec2 uSunRadius;
out vec2 vUv; flat out vec3 vGain; flat out float vShutter; flat out float vSun; flat out float vHold; uniform float uHold;
void main(){
  vUv = uv; gl_Position = vec4(position.xy, 0., 1.);
  vec4 m = texelFetch(tMeter, ivec2(0), 0);
#ifdef NO_HDR
  m = vec4(uManualEv, 1., 1., 1.);
#endif
  // Coming out of the dark, walls blow out until the exposure catches up; only then are highlights held.
  vHold = uHold * (1. - smoothstep(.25, 1.5, m.r - m.a));
  vGain = exp2(m.r) * vec3(m.g, 1., m.b);
  // Darker scene, longer shutter: uShutter = seconds in full sun / in shade.
  vShutter = clamp(mix(uShutter.x, uShutter.y, smoothstep(-1., 2.5, m.r)) / uDt, 0., 1.);
  float vis = 0.;
  if (uSun.z > 0.) {
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 2.399963, r = sqrt((float(i) + .5) / 16.);
      vis += step(uSkyZ, linZ(clamp(uSun.xy + vec2(cos(a), sin(a)) * r * uSunRadius, .002, .998)));
    }
    vec2 off = max(abs(uSun.xy - .5) - .5, 0.);
    vis *= uSun.z / 16. * exp(-dot(off, off) * 60.);
  }
  vSun = vis;
}`;

export const lensFrag = HEAD + LUMA + DEPTH + /* glsl */`
uniform vec2 uJitter,uLastJitter;
uniform sampler2D tVelocity;
uniform sampler2D tScene, tBloom, tWide, tDirt, tBlue;
uniform vec2 uAspectN, uOver, uTanHalf, uRoll, uPixel, uStretch; uniform float uTall; uniform mat4 uToBike; uniform vec3 uRigBox;
uniform vec3 uSunColor; uniform vec2 uSunP;
uniform vec4 uWobble; uniform vec3 uLens; // k, tan(thetaMax/k), tan(thetaMax)
uniform mat4 uReproj;
uniform float uMaxBlur, uBloom, uVeil, uFlare, uDirt, uSmudge, uVignette, uFrame, uSat, uContrast, uSkyZ;
in vec2 vUv; flat in vec3 vGain; flat in float vShutter; flat in float vSun; flat in float vHold;
out vec4 o;

vec3 scene(vec2 u){ return min(max(textureLod(tScene, u, 0.).rgb, 0.), vec3(200.)); }

// 5-tap Catmull-Rom reconstruction for magnified fisheye centre samples (len < .75) without HDR ringing.
vec3 sampleSceneCR(vec2 u){
  vec2 texSize = 1. / uPixel;
  vec2 samplePos = u * texSize;
  vec2 texPos1 = floor(samplePos - .5) + .5;
  vec2 f = samplePos - texPos1;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f));
  vec2 w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f));
  vec2 w3 = f * f * (-.5 + .5 * f);
  vec2 w12 = w1 + w2;
  vec2 offset12 = w2 / max(w12, vec2(1e-5));
  vec2 texPos0 = clamp((texPos1 - 1.) * uPixel, uPixel * .5, 1. - uPixel * .5);
  vec2 texPos3 = clamp((texPos1 + 2.) * uPixel, uPixel * .5, 1. - uPixel * .5);
  vec2 texPos12 = clamp((texPos1 + offset12) * uPixel, uPixel * .5, 1. - uPixel * .5);
  vec3 result = vec3(0.);
  result += scene(vec2(texPos12.x, texPos0.y)) * (w12.x * w0.y);
  result += scene(vec2(texPos0.x, texPos12.y)) * (w0.x * w12.y);
  result += scene(vec2(texPos12.x, texPos12.y)) * (w12.x * w12.y);
  result += scene(vec2(texPos3.x, texPos12.y)) * (w3.x * w12.y);
  result += scene(vec2(texPos12.x, texPos3.y)) * (w12.x * w3.y);
  float wSum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return min(max(result / max(wSum, 1e-5), vec3(0.)), vec3(200.));
}

#include <tonemapping_pars_fragment>
uniform highp sampler3D tGrade;

// Soft-edged disc, the out-of-focus image of the aperture.
float disc(vec2 p, vec2 c, float r){ return smoothstep(r, r * .72, length(p - c)); }

// 1 on the bike and arms, tested in bike space. Depth alone would also freeze a wall brushing past
// the shoulder and the ground under the pedals, which must streak the most.
float rig(vec3 P){
  vec3 b = (uToBike * vec4(P, 1.)).xyz;
  // Below the bar only wheel, fork and frame: bumps and squeezed suspension lift the ground into a wider box.
  float side = mix(.11, uRigBox.x, smoothstep(.32, .42, b.y));
  return (1. - smoothstep(side, side + .05, abs(b.x))) * step(-1.25, b.z)
       * smoothstep(uRigBox.y - .03, uRigBox.y + .03, b.y) * (1. - smoothstep(uRigBox.z, uRigBox.z + .08, b.y));
}

void main(){
  vec2 p = vUv * 2. - 1.;
  // screen -> film, widened along the longer side
  if (uTall > .5) p.y *= uStretch.x + uStretch.y * p.y * p.y; else p.x *= uStretch.x + uStretch.y * p.x * p.x;
  p *= uAspectN;
  vec2 lensP = p;
  float row = .5 - vUv.y;                       // the sensor reads top to bottom
  p += uRoll * row + uWobble.xy * sin(row * uWobble.z + uWobble.w);
  float r = max(length(p), 1e-4);
  float th = uLens.x * atan(r * uLens.y);
  vec2 q = p * (tan(th) / uLens.z / r);
  vec2 u = .5 + .5 * q / uOver;

  u += uJitter*.5;
  float z = linZ(u);
  vec3 P = vec3((u * 2. - 1. - uJitter) * uTanHalf, -1.) * z;
  vec3 Q = (uReproj * vec4(P, 1.)).xyz;
  vec2 vel = (u - .5*uJitter - (.5 + .5 * Q.xy / (max(-Q.z, .05) * uTanHalf))) * vShutter;
  float edgeDist = length(vUv - .5) * 2.;
  vel *= mix(.29, 1.19, smoothstep(.23, .94, edgeDist));
  float free = 1. - rig(P);   // the bike travels with the camera
  vel *= free;
  bool isObject=false;
#ifndef NO_HDR
  vec4 velocity=texture(tVelocity,u);
  isObject=velocity.w>.01 && abs(velocity.w-z)<max(.008,z*.025);
  if(isObject)vel=(velocity.xy-.5*(uJitter-uLastJitter))*vShutter;
#endif
  float len = length(vel / uPixel);
  vel *= min(1., uMaxBlur / max(len, 1e-3)); len = min(len, uMaxBlur);

  vec3 c;
  if (len < .75) c = sampleSceneCR(u);
  else {
    // Blue noise turns too few samples into fine grain. Patterned noise showed up as braids on thin pipes.
    float jit = fract(texelFetch(tBlue, ivec2(gl_FragCoord.xy) & 63, 0).r + uFrame * .618034);
    c = vec3(0.); float w = 0.;
    for (int i = 0; i < TAPS; i++) {
      vec2 s = u + vel * ((float(i) + jit) / float(TAPS) - .5);
      float sz = linZ(s), k = step(rig(vec3((s * 2. - 1.) * uTanHalf, -1.) * sz), .5) + 1e-4;
      if(isObject)k=1.-smoothstep(.02,.09,abs(sz-z)/z);
      c += scene(s) * k; w += k;
    }
    c = w>.001 ? c/w : sampleSceneCR(u);
  }

  vec3 bloom = textureLod(tBloom, u, 0.).rgb, wide = textureLod(tWide, u, 0.).rgb;
  c = mix(c, bloom, uBloom);
  c += wide * uVeil;

  // Dirt sits on the lens, so it uses film space, not the scene's. r = specks, g = when each lands, b = smears.
  vec4 d = texture(tDirt, lensP * .5 + .5);
  float speck = d.r * smoothstep(d.g - .04, d.g + .04, uDirt), smear = d.b * uSmudge;
  c = mix(c, wide * vec3(.62, .52, .42), speck * .5);

  if (vSun > 0.) {
    vec2 s = uSunP, e = lensP - s; float dist = length(e), a = atan(e.y, e.x);
    float star = pow(abs(cos(a * 3. + .4)), 90.) + .5 * pow(abs(cos(a * 3. + 1.1)), 160.);
    float glow = .010 / (dist * dist + .012) + star * .055 / (dist * 9. + .35) * exp(-dist * 3.2);
    vec3 f = vec3(1., .93, .82) * glow + vec3(1., .9, .78) * .055 * exp(-dist * 1.3);
    f += vec3(1., .86, .66) * (smear * .30 + speck * .22) * exp(-dist * 1.6);
#ifdef GHOSTS
    f += vec3(.25, .9, .55) * .020 * disc(lensP, -s * .38, .045);
    f += vec3(.55, .35, 1.) * .014 * disc(lensP, -s * .72, .11);
    f += vec3(1., .55, .25) * .016 * disc(lensP, s * .42, .028);
    f += vec3(.3, .6, 1.) * .010 * (disc(lensP, -s * 1.15, .2) - .8 * disc(lensP, -s * 1.15, .185));
#endif
    c += f * uSunColor * vSun * uFlare / max(vGain.g, 1e-3);
  }
  c += wide * smear * .10;

  c *= vGain;
  // Local tone mapping, as in-camera HDR does: hold back sunlit areas as a whole so their texture keeps its contrast.
  // The sky is left to clip.
  float area = mix(luma(wide * vGain), luma(bloom * vGain), .64);
  // Edge-aware metering keeps bright patches from dimming adjacent shaded surfaces.
  area = min(area,1.6*luma(c)+.03);
  // Hold back sunlit areas (including bright ground) so texture keeps its contrast; sky is left bright.
  float standing = mix(.56, 1., smoothstep(-.55, .25, (uToBike * vec4(P, 1.)).y));
  c /= 1. + standing * vHold * log2(1.+max(area - .46, 0.))*.47 * (1. - step(uSkyZ, z));
  float cs = cos(th * .8); c *= mix(1., cs * cs * cs, uVignette);

  // Camera colour: contrasty, saturated, highlights lose colour as they clip.
  float l = luma(c);
  c = max(mix(vec3(l), c, mix(uSat, .75, smoothstep(1.2, 5., l))), 0.);
  c = c * mat3(1.03, -.02, -.01,  -.01, 1.02, -.01,  0., -.03, 1.03);
  vec3 linearColor = max(c, 0.);
  vec3 x = linearColor * .82;
  vec3 sunCurve = clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14), 0., 1.);
  c = mix(AgXToneMapping(linearColor), sunCurve, .56);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c = mix(c, c * c * (3. - 2. * c), uContrast);
  c = texture(tGrade,(clamp(c,0.,1.)*32.+.5)/33.).rgb;
  o = vec4(c, clamp(len / 24., 0., 1.));
}`;

export const videoVert = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D tMeter; uniform float uManualEv;
out vec2 vUv; flat out float vIso;
void main(){
  vUv = uv; gl_Position = vec4(position.xy, 0., 1.);
  float ev = texelFetch(tMeter, ivec2(0), 0).r;
#ifdef NO_HDR
  ev = uManualEv;
#endif
  vIso = clamp(exp2(ev * .5), .6, 3.);
}`;

// Upscale to the screen, in-camera sharpening, fringing, 4:2:0 chroma, codec softening, sensor noise.
export const videoFrag = HEAD + /* glsl */`
uniform sampler2D tSrc, tNoise;
uniform vec2 uTexel, uSize, uNoiseShift; uniform float uSharpen, uFringe, uCodec, uGrain, uGop;
in vec2 vUv; flat in float vIso; out vec4 o;
const vec3 Y = vec3(.2126, .7152, .0722);
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec4 m = texture(tSrc, vUv);
  vec2 t = uTexel;
  vec3 a = texture(tSrc, vUv + vec2(t.x, 0.)).rgb, b = texture(tSrc, vUv - vec2(t.x, 0.)).rgb,
       c = texture(tSrc, vUv + vec2(0., t.y)).rgb, d = texture(tSrc, vUv - vec2(0., t.y)).rgb;
  vec3 mean = (a + b + c + d) * .25;
  vec4 n4 = vec4(dot(a, Y), dot(b, Y), dot(c, Y), dot(d, Y));
  float y = dot(m.rgb, Y), ym = dot(mean, Y);
  float lo = min(y, min(min(n4.x, n4.y), min(n4.z, n4.w))), hi = max(y, max(max(n4.x, n4.y), max(n4.z, n4.w)));

  // Only soften extreme blur streaks; keep walls and edges sharp at normal riding speeds.
  float moving = smoothstep(.35, .85, m.a);
  // Crisp detail without harsh halos or negative edge roll-off.
  float detail=uSharpen*mix(.75,1.2,smoothstep(.02,.20,y))*(1.-.45*smoothstep(.20,.50,hi-lo));
  float ys = mix(clamp(y + (y - ym) * detail, lo - .024, hi + .024), y * .82 + ym * .18, moving);
  // The encoder drops faint texture first, block by block, more so when everything moves.
  if (uCodec != 0.) {
    vec2 block = floor(vUv * uSize / 16.);
    float starve = uCodec * (.35 + .65 * m.a) * (.55 + .9 * hash(block + uGop));
    ys = mix(ys, ym, (1. - smoothstep(.0, .012 + .07 * starve, hi - lo)) * min(1., starve * 1.6));
  }

  vec3 chroma = m.rgb - y;
  vec3 col = ys + chroma;

  if (uFringe != 0.) {
    vec2 e = vUv - .5; vec2 f = e * dot(e, e) * uFringe;
    col.r += (texture(tSrc, vUv + f).r - m.r) * .8;
    col.b += (texture(tSrc, vUv - f).b - m.b) * .8;
  }

  vec3 n = texture(tNoise, vUv * uSize / 256. * .8 + uNoiseShift).rgb - .5;
  float g = uGrain * vIso * mix(1.15, .3, smoothstep(.05, .9, ys));
  col += (n.r + (n - n.r) * .35) * g;
  o = vec4(col, 1.);
}`;


export const temporalFrag = HEAD + LUMA + DEPTH + /* glsl */`
uniform sampler2D tCurrent,tHistory,tVelocity;
uniform vec2 uTanHalf,uPixel,uJitter;
uniform mat4 uLastProjection;
uniform float uFrame,uReset,uContact;
in vec2 vUv;
out vec4 o;

// Reconstruct the visible surface in view space. Discard the far side of
// discontinuities when deriving normals along either screen axis.
vec3 surfaceAt(vec2 uv){
  float depth=linZ(uv);
  return vec3((2.*uv-1.-uJitter)*uTanHalf,-1.)*depth;
}
vec3 derivativeAt(vec3 p,vec2 d){
  vec3 a=surfaceAt(vUv+d)-p,b=p-surfaceAt(vUv-d);
  return abs(a.z)<abs(b.z)?a:b;
}
float horizon(vec3 p,vec3 v,vec2 stepUV,float radius){
  float h=-1.;
  for(int i=1;i<=5;i++){
    float stepSize=float(i*i)/25.;
    vec2 uv=vUv+stepUV*stepSize;
    if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))break;
    vec3 delta=surfaceAt(uv)-p;
    float distanceToPoint=length(delta);
    float elevation=dot(delta,v)/max(distanceToPoint,.0001);
    float weight=1.-smoothstep(.45*radius,radius,distanceToPoint);
    h=max(h,mix(-1.,elevation-.035,weight));
  }
  return acos(clamp(h,-1.,1.));
}
float integral(float angle,float normalAngle){
  return .25*(cos(normalAngle)+2.*angle*sin(normalAngle)-cos(2.*angle-normalAngle));
}
float ambientVisibility(vec3 p){
  float depth=-p.z;
  if(depth>22. || depth<.08)return 1.;
  vec3 dx=derivativeAt(p,vec2(uPixel.x,0.));
  vec3 dy=derivativeAt(p,vec2(0.,uPixel.y));
  vec3 N=cross(dx,dy);
  if(dot(N,N)<1e-16)return 1.;
  N=normalize(N);
  vec3 V=normalize(-p);
  float radius=clamp(depth*.14,.075,.56);
  float angle=3.14159265*fract(.25*uFrame+dot(mod(floor(gl_FragCoord.xy),2.),vec2(.125,.375)));
  float sum=0.,weight=0.;
  for(int i=0;i<AO_SLICES;i++){
    float phase=angle+float(i)*1.04719755;
    vec2 axis=vec2(cos(phase),sin(phase));
    vec3 side=normalize(cross(V,vec3(axis,0.)));
    vec3 tangent=cross(side,V);
    vec3 projected=N-side*dot(side,N);
    float n=atan(dot(projected,tangent),max(.001,dot(projected,V)));
    vec2 stepUV=axis*radius/(2.*depth*uTanHalf);
    float left=max(-horizon(p,V,-stepUV,radius),n-1.5707963);
    float right=min(horizon(p,V,stepUV,radius),n+1.5707963);
    float span=length(projected);
    sum+=span*(integral(left,n)+integral(right,n));
    weight+=span*(integral(n-1.5707963,n)+integral(n+1.5707963,n));
  }
  float blocked=clamp(1.-sum/max(weight,.001)-.035,0.,.75);
  return 1.-uContact*blocked*(1.-smoothstep(12.,22.,depth));
}
vec3 sampleHistoryCR(sampler2D tex, vec2 uv){
  vec2 texSize = 1. / uPixel;
  vec2 samplePos = uv * texSize;
  vec2 texPos1 = floor(samplePos - .5) + .5;
  vec2 f = samplePos - texPos1;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f));
  vec2 w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f));
  vec2 w3 = f * f * (-.5 + .5 * f);
  vec2 w12 = w1 + w2;
  vec2 offset12 = w2 / max(w12, vec2(1e-5));
  vec2 texPos0 = clamp((texPos1 - 1.) * uPixel, uPixel * .5, 1. - uPixel * .5);
  vec2 texPos3 = clamp((texPos1 + 2.) * uPixel, uPixel * .5, 1. - uPixel * .5);
  vec2 texPos12 = clamp((texPos1 + offset12) * uPixel, uPixel * .5, 1. - uPixel * .5);
  vec3 result = vec3(0.);
  result += texture(tex, vec2(texPos12.x, texPos0.y)).rgb * (w12.x * w0.y);
  result += texture(tex, vec2(texPos0.x, texPos12.y)).rgb * (w0.x * w12.y);
  result += texture(tex, vec2(texPos12.x, texPos12.y)).rgb * (w12.x * w12.y);
  result += texture(tex, vec2(texPos3.x, texPos12.y)).rgb * (w3.x * w12.y);
  result += texture(tex, vec2(texPos12.x, texPos3.y)).rgb * (w12.x * w3.y);
  float wSum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(result / max(wSum, 1e-5), vec3(0.));
}
void main(){
  vec3 p=surfaceAt(vUv);
  vec3 color=texture(tCurrent,vUv).rgb;
  float ao=ambientVisibility(p);
  // Existing baked occlusion stays in the lighting pass. Attenuate only
  // the diffuse-looking part of the HDR range, leaving glints intact.
  color*=mix(ao,1.,smoothstep(.22,1.35,luma(color)));
  if(uReset>.5){o=vec4(color,-p.z);return;}
  vec4 previous=uLastProjection*vec4(p,1.);
  vec2 coord=.5+.5*previous.xy/max(.001,previous.w);
  vec4 motion=texture(tVelocity,vUv);
  bool moving=motion.w>.01 && abs(motion.w+p.z)<max(.008,-p.z*.025);
  if(moving){coord=vUv-motion.xy;previous.w=motion.z;}
  bool valid=previous.w>.01 && all(greaterThan(coord,vec2(0.))) && all(lessThan(coord,vec2(1.)));
  if(!valid){o=vec4(color,-p.z);return;}
  vec3 histColor=sampleHistoryCR(tHistory,coord);
  float histDepth=texture(tHistory,coord).a;
  float disocclusion=abs(histDepth-previous.w)/max(previous.w,.1);
  float trust=1.-smoothstep(.007,.034,disocclusion);
  vec3 lo=color,hi=color;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    if(x==0&&y==0)continue;
    vec3 tap=texture(tCurrent,vUv+vec2(float(x),float(y))*uPixel).rgb;
    tap*=mix(ao,1.,smoothstep(.22,1.35,luma(tap)));
    lo=min(lo,tap);hi=max(hi,tap);
  }
  vec3 old=clamp(histColor,lo,hi);
  float speed=length((coord-vUv)/uPixel);
  float blend=mix(.78,.32,smoothstep(1.,32.,speed))*trust;
  blend*=1.-smoothstep(.15,.75,abs(luma(old)-luma(color))/(.02+luma(color)));
  o=vec4(mix(color,old,blend),-p.z);
}
`;
