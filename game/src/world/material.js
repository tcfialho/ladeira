import {TYRE_BEND} from './tyres.js';
import {PROBE_PARS} from './probes.js';
import {loadRooms} from './rooms.js';
import { loadScans } from './scans.js';
// One physically based material for everything built: 16 scanned surfaces in two texture arrays, weathering and baked light.
export async function loadArrays({ THREE, assets, renderer, quality }, dir, px) {
  const load = async (name, srgb) => {
    const img = await (await fetch(assets.base + dir + name + '_' + px + '.jpg')).blob().then((b) => createImageBitmap(b, { colorSpaceConversion: 'none' }));
    const data = new Uint8Array(px * px * 4 * 16), cv = document.createElement('canvas'); cv.width = cv.height = px; const g = cv.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < 16; i++) { g.drawImage(img, 0, -i * px); data.set(g.getImageData(0, 0, px, px).data, i * px * px * 4); } img.close();
    const t = new THREE.DataArrayTexture(data, px, px, 16); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min({ low: 2, medium: 4, high: 16 }[quality], renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; return t;
  };
  const [color, nr, height, scans, rooms] = await Promise.all([load('color', true), load('nr', false), load('height', false),loadScans({THREE,assets,renderer,quality},dir),loadRooms({THREE,assets},dir)]); return { color, nr, height, rooms, ...scans };
}
export async function loadLeaves({ THREE, assets, renderer, quality }, dir) {
  const get = async (n) => createImageBitmap(await (await fetch(assets.base + dir + n)).blob(), { colorSpaceConversion: 'none' }), [c, a] = await Promise.all([get('leaf.jpg'), get('leaf_a.png')]);
  const k = quality === 'high' ? 1 : .5, w = c.width * k, h = c.height * k, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(a, 0, 0, w, h); const al = g.getImageData(0, 0, w, h).data; g.drawImage(c, 0, 0, w, h); const px = g.getImageData(0, 0, w, h).data; for (let i = 0; i < px.length; i += 4) px[i + 3] = al[i];
  const t = new THREE.DataTexture(new Uint8Array(px.buffer), w, h, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t;
}
// World units keep the canopy and its shadow in phase across chunk scales.
const LEAF_BEND = `
  vec3 anchor=(modelMatrix*vec4(position,1.)).xyz;
  vec2 wave=anchor.xz-uAirTravel*.74;
  float sway=sin(dot(wave,vec2(.94,.61))+anchor.y*.6);
  float flutter=sin(dot(wave,vec2(-2.1,3.7))+anchor.y*2.4);
  vec3 displacement=vec3(.068*sway,.025*flutter+.022*sway,.041*sway);
  displacement+=tyreBend(anchor);
  transformed+=displacement/max(.001,length(modelMatrix[0].xyz));
`;

export function makeMaterial({ THREE, quality }, arrays, T, shared, leaves = null) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: leaves ? THREE.DoubleSide : THREE.FrontSide });
  const style=[3.4,.28,.75];
  const glass=[.25,.45,1.];
  const skyFill=.67;
  const soil=[.58,.55,.68];
  const decay=.83;
  const sunAir = [.019,.235];
  const U = { uTyres:shared.tyres, uAirTravel:shared.airTravel, uAir:{value:new THREE.Vector2(...sunAir)}, uDecay:{value:decay}, uFill:{value:skyFill},uSoil:{value:new THREE.Vector3(...soil)},uRooms:{value:arrays.rooms},uGlass:{value:new THREE.Vector3(...glass)},uStyle:{value:new THREE.Vector3(...style)},uScan:{value:arrays.scanColor},uMicro:{value:arrays.scanDetail}, uCol: { value: arrays.color }, uNr: { value: arrays.nr }, uHgt: { value: arrays.height }, uShC: shared.shadowC, uShR: shared.shadowR, uSunSpan: shared.sunSpan, uLeaf: { value: leaves }, uEM: { value: T.em } };
  m.defines = { ...m.defines, SOFT_SUN: quality === 'high' ? 1 : 0, AIR_TAPS: 12, POM_STEPS: { low: 8, medium: 14 }[quality] || 20, W_LOW: quality === 'low' ? 1 : 0 }; if (leaves) {
    m.defines.W_FOL = 1;
  }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, shared.probes, shared.far);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      invariant gl_Position;
      ${leaves ? TYRE_BEND : ""}
      uniform vec2 uAirTravel;
      #ifndef W_FOL
      attribute vec4 aStreet;
      varying vec4 street;
      #endif
      varying vec4 cameraShadow; attribute vec2 aUv;attribute vec4 aMat;attribute vec4 aTint;attribute vec4 aBake;
      varying vec2 wUv;centroid varying vec4 wTint;centroid varying vec2 wH;centroid varying vec4 wBake;varying vec3 wPos;varying vec3 wNor;flat varying vec2 wLay;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      
      #ifdef W_FOL
        wUv=aUv/16384.;
        ${LEAF_BEND}
      #else
        wUv=aUv/512.;
      #endif
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      cameraShadow = directionalShadowMatrix[0] * vec4(cameraPosition,1.);
      #endif
      #ifndef W_FOL
      street=aStreet;
      #endif
      wLay=vec2(aMat.x,aMat.y/255.);wH=aMat.zw/255.;wTint=vec4(aTint.rgb*2.,aTint.a);wBake=aBake;wPos=(modelMatrix*vec4(transformed,1.)).xyz;wNor=normal;`);
    const chunk = THREE.ShaderChunk.lights_fragment_begin.replaceAll('getShadow( directionalShadowMap[ i ]', 'wShadow( directionalShadowMap[ i ]');
    const shadowArgs = `uniform highp sampler2DShadow uFar;uniform mat4 uFarM;uniform float uFarOn;
      // Beyond the sharp map: the wide one, and past that what was worked out offline.
      float farSun(float baked){
        if(uFarOn<.5)return baked;
        vec3 c=(uFarM*vec4(wPos+wNor*.09,1.)).xyz;vec2 e=abs(c.xy-.5);
        if(max(e.x,e.y)>.5||c.z>1.)return baked;
        vec2 px=.75/vec2(textureSize(uFar,0));c.z-=.0007;
        float lit=.25*(texture(uFar,c+vec3(px.x,px.y*.4,0.))+texture(uFar,c+vec3(-px.x*.4,px.y,0.))+texture(uFar,c+vec3(-px.x,-px.y*.4,0.))+texture(uFar,c+vec3(px.x*.4,-px.y,0.)));
        return mix(lit,baked,smoothstep(.42,.5,max(e.x,e.y)));}
      #if SOFT_SUN == 1 && defined( SHADOWMAP_TYPE_PCF )
      // The edge of a shadow widens with the distance to what casts it. Moving the point towards the sun and asking again tells how
      // far that is: whatever still covers it from 0.5, 2 and 7 m up is at least that high.
      float softSun(sampler2DShadow m,vec2 size,float bias,vec4 at){
        vec3 c=at.xyz/at.w;c.z+=bias;if(any(lessThan(c.xy,vec2(0.)))||any(greaterThan(c.xy,vec2(1.)))||c.z>1.)return 1.;
        float phi=6.2831853*interleavedGradientNoise(gl_FragCoord.xy),mt=1./uSunSpan.x;vec2 wide=vec2(cos(phi),sin(phi))*.055*mt;
        float up=uSunSpan.y,high=0.;
        high+=1.5*(1.-.5*(texture(m,vec3(c.xy+wide,c.z-.5*up))+texture(m,vec3(c.xy-wide,c.z-.5*up))));
        high+=5.*(1.-.5*(texture(m,vec3(c.xy+wide.yx*2.,c.z-2.*up))+texture(m,vec3(c.xy-wide.yx*2.,c.z-2.*up))));
        high+=9.*(1.-texture(m,vec3(c.xy,c.z-7.*up)));
        vec2 radius=vec2((.011+.0085*high)*mt);float sum=0.;
        for(int i=0;i<8;i++)sum+=texture(m,vec3(c.xy+vogelDiskSample(i,8,phi)*radius,c.z-up*radius.x*uSunSpan.x*.8));
        return sum*.125;}
      #define nearSun(m,a,b,c,d,f) softSun(m,a,c,f)
      #else
      #define nearSun(m,a,b,c,d,f) getShadow(m,a,b,c,d,f)
      #endif
      float wShadow(${'SAMPLER'} m,vec2 a,float b,float c,float d,vec4 f){float k=smoothstep(uShR*.8,uShR*.98,length(wPos-uShC));float baked=smoothstep(.15,.85,wBake.a);
      wSh=k>=1.?farSun(baked):k>0.?mix(nearSun(m,a,b,c,d,f),farSun(baked),k):nearSun(m,a,b,c,d,f);vec2 drift=wPos.xz-uAirTravel*4.;
      float shade=sin(dot(drift,vec2(.044,.072)))+.38*sin(dot(drift,vec2(.1,-.06)));
      return wSh*(1.-.34*smoothstep(.51,1.28,shade));}`;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      #ifndef W_FOL
      varying vec4 street;
      #endif
      precision highp sampler2DArray;uniform sampler2DArray uScan,uMicro,uRooms;uniform vec3 uGlass,uSoil;uniform vec2 uAir,uAirTravel;uniform float uFill,uDecay;uniform vec3 uStyle;uniform sampler2DArray uCol;uniform sampler2DArray uNr;uniform sampler2DArray uHgt;uniform vec3 uShC;uniform float uShR;uniform float uEM;uniform vec2 uSunSpan;float wFilm=0.;
${PROBE_PARS}
      varying vec2 wUv;centroid varying vec4 wTint;centroid varying vec2 wH;centroid varying vec4 wBake;varying vec3 wPos;varying vec3 wNor;flat varying vec2 wLay;vec3 wNr;float wRough;varying vec4 cameraShadow;float wSh=1.;uniform sampler2D uLeaf;
      // Layer 14 is shared with crash pads. Restrict this to the two enamel finishes.
      // Mip level between the long and the short side of the pixel footprint. Heights are read with it: one
      // trilinear tap where textureGrad may take sixteen. Colour and normals keep the anisotropic filter.
      float reliefLod(vec2 dx,vec2 dy,float size){return max(0.,.25*log2(max(1e-12,dot(dx,dx)*dot(dy,dy))*size*size*size*size));}
      bool enamelRail(){
        if(abs(wLay.x-14.)>.1 || abs(wLay.y*255.-70.)>.25 || abs(wTint.a*255.-230.)>1.)return false;
        vec3 paint=wTint.rgb*127.5;
        return distance(paint,vec3(113.,40.,14.))<1.5 || distance(paint,vec3(6.,6.,7.))<1.5;
      }`)
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#ifdef USE_SHADOWMAP\n#if NUM_DIR_LIGHT_SHADOWS > 0\n' + shadowArgs.replace('SAMPLER', '\n#if defined( SHADOWMAP_TYPE_PCF )\nsampler2DShadow\n#else\nsampler2D\n#endif\n') + '\n#endif\n#endif')
      .replace('#include <map_fragment>', `

      float occlusion=1.;vec3 roomLight=vec3(0.);vec2 detailUV=wUv;
      #ifdef W_FOL
      vec4 lf=texture2D(uLeaf,wUv);
      vec2 texel=1./vec2(textureSize(uLeaf,0));
      float east=texture(uLeaf,wUv+vec2(texel.x,0.)).g;
      float south=texture(uLeaf,wUv+vec2(0.,texel.y)).g;
      if(lf.a<.43)discard;
      float vein=clamp((lf.g-.11)*5.,-.4,.7);
      float age=.5+.29*sin(dot(wPos,vec3(1.61,2.34,.94)))+.21*sin(dot(wPos,vec3(6.7,3.1,5.2)));
      vec3 wc=lf.rgb*wTint.rgb*mix(vec3(.74,.84,.72),vec3(1.08,.97,.67),age);
      wc*=(1.+vein*.68)*mix(.74,1.09,smoothstep(.02,.76,wBake.a));
      // Tone down neon lime on urban weeds/foliage toward realistic olive without flattening greens.
      float lfLum=dot(wc,vec3(.34,.52,.14));
      wc=mix(wc,vec3(lfLum)*vec3(.93,.98,.80),.38);
      wNr=vec3(.5+clamp(vec2(east,south)-lf.g,vec2(-.10),vec2(.10))*1.25,.5);
      wRough=clamp(.74-.14*vein+.09*age,.56,.9);
      #else
      vec2 pUv=wUv;
      vec3 wc=texture(uCol,vec3(pUv,wLay.x)).rgb;wNr=texture(uNr,vec3(pUv,wLay.x)).rgb;wRough=wNr.b;
      bool isBanner=wLay.x>12.5&&wLay.x<13.5;
      float _pmx=max(wTint.r,max(wTint.g,wTint.b)),_pmn=min(wTint.r,min(wTint.g,wTint.b));
      float _psat=(_pmx-_pmn)/max(_pmx,.001);
      bool isCrashPad=(wLay.x>13.5&&wLay.x<14.5&&!enamelRail()&&_psat>.55&&(wTint.b>wTint.r*1.25||wTint.r>wTint.b*1.25));
      bool isPad=isBanner||isCrashPad;
      bool isConcrete=wLay.x>2.5&&wLay.x<3.5;
      bool isAsphalt=wLay.x>14.5;
      bool isFloorMat=isConcrete||isAsphalt;
      bool isDirt=wLay.x>3.5&&wLay.x<5.5;
      bool isMetal=wLay.x>8.5&&wLay.x<10.5;
      bool alleyWall=street.w< -4. && street.w> -16.;
      bool isBrick=wLay.x<.5||(wLay.x>11.5&&wLay.x<12.5);
      bool isWallPlaster=(wLay.x>1.5&&wLay.x<2.5)||(wLay.x>13.5&&wLay.x<14.5&&!enamelRail()&&!isCrashPad);
      float up=max(wNor.y,0.);float wall=1.-abs(wNor.y);float gr=isPad?0.:wTint.a;

      // Fachada-Velocidade #08-#11: Physical height-map POM (6 steps + 2 binary refinements) using real Displacement array + textureGrad
      #if W_LOW == 0
      // Riding slabs trace their own scan further down, which covers this layer almost entirely.
      bool isSlab=isFloorMat&&up>.58&&street.x>0.&&street.w>0.;
      if(!isPad&&wLay.y<.85&&((isFloorMat&&!isSlab)||(alleyWall&&isBrick))&&vViewPosition.z<16.){
        float pomFade=1.-smoothstep(7.,16.,vViewPosition.z);
        vec3 vdP=normalize(wPos-cameraPosition);
        vec3 tX=abs(wNor.y)>.6?vec3(1.,0.,0.):normalize(vec3(-wNor.z,0.,wNor.x));
        vec3 tY=normalize(cross(wNor,tX));
        float nzP=max(abs(dot(vdP,wNor)),.30);
        vec2 pDir=vec2(dot(vdP,tX),dot(vdP,tY))/nzP;
        float pScale=(isBrick?.018:(isAsphalt?.010:.011))*pomFade;
        vec2 dxUv=dFdx(wUv),dyUv=dFdy(wUv);
        vec2 stepUv=pDir*pScale/6.;
        float curLayer=1.,reliefMip=reliefLod(dxUv,dyUv,float(textureSize(uHgt,0).x)),hVal=textureLod(uHgt,vec3(wUv,wLay.x),reliefMip).r;
        vec2 uCur=wUv;
        for(int pi=0;pi<6;pi++){
          if(hVal>=curLayer)break;
          uCur-=stepUv;curLayer-=1./6.;hVal=textureLod(uHgt,vec3(uCur,wLay.x),reliefMip).r;
        }
        // 2-step binary refinement (#11)
        vec2 bStep=stepUv*.5;float bLayer=.5/6.;
        for(int bi=0;bi<2;bi++){
          vec2 uMid=uCur+bStep;
          float hMid=textureLod(uHgt,vec3(uMid,wLay.x),reliefMip).r;
          if(hMid>curLayer+bLayer){uCur=uMid;curLayer+=bLayer;}
          bStep*=.5;bLayer*=.5;
        }
        pUv=uCur;
        wc=textureGrad(uCol,vec3(pUv,wLay.x),dxUv,dyUv).rgb;
        wNr=textureGrad(uNr,vec3(pUv,wLay.x),dxUv,dyUv).rgb;
        wRough=wNr.b;
      }
      #endif

      // Banners & crash pads: crisp matte vinyl/fabric with subtle tensioned folds, weave & edge grime
      if(isPad){
        float seamLine=1.-smoothstep(.0,.035,abs(fract(wPos.x*1.15+wPos.z*1.15)-.5));
        float fold=sin(wPos.y*24.+wPos.x*5.+wPos.z*5.)*.05;
        float weave=sin(wPos.x*95.+wPos.z*95.)*sin(wPos.y*110.)*.035;
        float pGrime=smoothstep(.88,1.18,texture(uCol,vec3(wPos.xz*.25+vec2(wPos.y*.31),2.)).g*5.7);
        wNr=vec3(.5+fold+weave,.5-seamLine*.08+weave*.7,.84);wRough=.82+.08*pGrime;
        wc*=(1.-.10*seamLine)*(1.-.14*pGrime);
      }

      // World-space multi-scale grain (eliminates blurry low-res stretches on close floor/walls/dirt)
      vec2 wq=wPos.xz;
      vec2 mq=vec2(wPos.x+wPos.z*.35,wPos.z*.94+wPos.y*.9);
      float mac=clamp(texture(uCol,vec3(mq*.047,2.)).g*5.7,.86,1.16);
      #if W_LOW == 1
      float mid=mac;
      #else
      float mid=clamp(texture(uCol,vec3(mq.yx*.21,2.)).g*5.7,.88,1.12);
      #endif

      // Vertex tint cleanup: kill unnatural saturated brown/green/yellow camouflage blotches on concrete, asphalt & dirt
      vec3 vt=wTint.rgb;
      float vtLum=dot(vt,vec3(.299,.587,.114));
      if(isConcrete){
        float mxC=max(vt.r,max(vt.g,vt.b)),mnC=min(vt.r,min(vt.g,vt.b));
        float sat=(mxC-mnC)/max(mxC,.001);
        float paintKeep=smoothstep(.36,.52,sat);
        float cLum=clamp(mix(.78,vtLum,.28),.54,1.02);
        vec3 cleanVt=mix(vec3(cLum),vt*(cLum/max(vtLum,.001)),.24);
        vt=mix(cleanVt,clamp(vt,0.,1.45),paintKeep);
      }else if(isAsphalt){
        float aLum=clamp(mix(1.06,vtLum,.30),.74,1.18);
        vt=mix(vec3(aLum),vt*(aLum/max(vtLum,.001)),.10);
      }else if(isDirt){
        float dLum=clamp(mix(.92,vtLum,.36),.62,1.12);
        vt=vec3(dLum)*vec3(1.04,.96,.85);
      }
      if(isDirt){
        // Eliminate hard triangle-strip sawtooth between L4 (dirt) and L5 (moss) using organic world-space blend
        vec3 dBase=texture(uCol,vec3(wUv,4.)).rgb;
        vec3 mBase=texture(uCol,vec3(wUv,5.)).rgb;
        float mL=dot(mBase,vec3(.299,.587,.114));
        vec3 mSoft=mix(mBase,vec3(mL)*vec3(1.18,1.02,.76),.52);
        float mossPatch=smoothstep(.90,1.22,mac*.55+mid*.45)*smoothstep(.15,.75,wH.x);
        wc=mix(dBase,mSoft,mossPatch*.62);
      }
      // Eliminate unnatural magenta/purple vertex tint on walls & recessed doorway jambs (e.g. 595m right doorway)
      if(alleyWall&&isWallPlaster&&wall>.55){
        // Fachada-Velocidade #06: Subtle localized mask-based blending — mostly stucco with weathered patches of underlying brick near base
        float flakeNoise=mac*.62+mid*.38;
        float baseWear=exp(-wH.x*3.2);
        float patchMask=smoothstep(1.15,1.29,flakeNoise+baseWear*.22)*smoothstep(.10,.38,gr);
        if(patchMask>.01){
          vec2 bpW=vec2(abs(wNor.x)>abs(wNor.z)?wPos.z:wPos.x,wPos.y)*1.10;
          vec3 brkUnder=texture(uCol,vec3(bpW,0.)).rgb;
          vec3 brkNr=texture(uNr,vec3(bpW,0.)).rgb;
          float bEdge=smoothstep(.02,.18,patchMask)*(1.-smoothstep(.24,.45,patchMask));
          wc=mix(wc,brkUnder*.90,patchMask*.52);
          wc*=1.-.14*bEdge;
          wNr.xy=mix(wNr.xy,brkNr.xy,patchMask*.50);
          wRough=mix(wRough,max(.86,brkNr.b),patchMask*.50);
        }
      }
      if(!isPad&&wall>.5){
        float magExcess=min(vt.r,vt.b)-vt.g;
        float magMask=smoothstep(.02,.12,magExcess);
        vt=mix(vt,vec3(vtLum)*vec3(.95,.93,.91),magMask*.88);
        // Pull overly saturated peach/pink cast on exterior plaster slightly toward raw mineral cement.
        if(wLay.x>1.5&&wLay.x<2.5&&!alleyWall){
          float peachExcess=clamp((vt.r-vt.g*1.04)*2.4,0.,1.)*step(vt.b*1.08,vt.r);
          vt=mix(vt,vec3(vtLum)*vec3(1.01,.99,.94),peachExcess*.52);
        }
      }
      wc*=vt;
      if(isPad){
        // Grounded contact AO at the bottom edge of crash barriers resting on the steps/floor
        wc*=mix(.60,1.03,smoothstep(isBanner?.26:.03,isBanner?.48:.36,wH.x));
      }

      // Bring back natural weathered concrete tonal variation without blotchy camouflage
      float macStr=isConcrete?.09:(isAsphalt?.05:(wall>.5?.10:.09));
      wc*=mix(1.,mac*.55+mid*.45,macStr*min(1.,gr*1.2));

      // Crisp high-frequency aggregate grain & micro-bump for concrete, asphalt, dirt and close walls
      float seamFast=mid;
      if(!isPad){
        float dfFloor=1.-smoothstep(10.,44.,vViewPosition.z);
        if(isFloorMat&&dfFloor>0.){
          vec3 gn1=texture(uNr,vec3(wq*1.85+.37,15.)).rgb;
          float gg1=clamp(texture(uCol,vec3(wq*2.35+.13,15.)).g/.0455,.45,1.65);
          seamFast=gg1;
          float gg=gg1;vec2 gOff=gn1.xy-.5;
          #if W_LOW == 0
          vec3 gn2=texture(uNr,vec3(wq*6.20+.71,15.)).rgb;
          gg=gg1*.60+clamp(gn2.b*1.65,.45,1.55)*.40;
          gOff=(gn1.xy-.5)*.70+(gn2.xy-.5)*.55;
          #endif
          float gAmt=isAsphalt?.24:.18;
          wc*=mix(1.,clamp(.74+.26*gg,.70,1.28),dfFloor*gAmt);
          wNr.xy+=gOff*dfFloor*(isAsphalt?.58:.45);
          if(isConcrete){
            float spec=smoothstep(1.14,1.50,gg);
            wc=mix(wc,wc*1.14+vec3(.022,.022,.021),spec*dfFloor*.26);
            float microCrack=smoothstep(.76,.48,gg);
            wc*=1.-.13*microCrack*dfFloor;
          }
          if(isAsphalt){
            float pore=smoothstep(.88,.45,gg);
            float fleck=smoothstep(1.14,1.48,gg);
            vec2 warpQ=wq+vec2(mac-1.,mid-1.)*.18;
            float crackTex=texture(uCol,vec3(warpQ*.28+.41,3.)).g*5.7;
            float crackTex2=texture(uCol,vec3(warpQ.yx*.53+.19,3.)).g*5.7;
            float fineCrack=smoothstep(.76,.40,crackTex)*smoothstep(.74,1.16,mac);
            float hairCrack=smoothstep(.64,.36,crackTex2)*smoothstep(.82,1.14,mid);
            wc*=1.-.34*pore*dfFloor;
            wc*=1.-.34*max(fineCrack,hairCrack*.72)*dfFloor;
            wc=mix(wc,wc*1.24+vec3(.034,.033,.032),fleck*dfFloor*.30);
            float track=smoothstep(.24,.52,wH.x)*(1.-smoothstep(.66,.94,wH.x));
            wc*=1.-.07*track;
            wRough=mix(wRough,max(.68,wRough-.08),track*.52);
          }
        }else if(isDirt&&dfFloor>0.){
          vec3 dn1=texture(uNr,vec3(wq*2.6+.21,15.)).rgb;
          float dg1=clamp(texture(uCol,vec3(wq*3.1+.07,15.)).g/.0455,.45,1.65);
          seamFast=dg1;
          wc*=mix(1.,clamp(.58+.42*dg1,.56,1.44),dfFloor*.46);
          wc=mix(wc,wc*vec3(1.12,.95,.74),smoothstep(.90,1.24,mid)*.30);
          wNr.xy+=(dn1.xy-.5)*dfFloor*1.48;
          wRough=clamp(wRough+.12*(1.-smoothstep(.8,1.2,dg1)),.72,1.);
          float dWallAO=exp(-wH.x*1.2/max(.06,.18+.06*mid-.06));
          wc*=1.-.34*clamp(dWallAO,0.,1.);
        }else if(isWallPlaster||isBrick||isMetal||wLay.x>10.5&&wLay.x<12.5){
          float dfW=1.-smoothstep(6.,28.,vViewPosition.z);
          if(dfW>0.){
            vec2 wp=vec2(abs(wNor.x)>abs(wNor.z)?wPos.z:wPos.x,wPos.y);
            vec3 wn1=texture(uNr,vec3(wp*2.6+.19,15.)).rgb;
            seamFast=clamp(wn1.b*1.65,.5,1.5);
            wc*=mix(1.,clamp(.80+.20*seamFast,.76,1.24),dfW*(isMetal?.26:.30));
            wNr.xy+=(wn1.xy-.5)*dfW*(isMetal?.52:.66);
          }
        }
      }

      // Organic world-space noise (reuses seamFast/mid/mac for zero extra cost) to kill hard "CS" 90-deg seams
      float seamJit=clamp((mid-1.)*1.25+(seamFast-1.)*.45,-.45,.55);
      float seamN1=clamp(mid*.65+seamFast*.35,.55,1.55);

      // Rain streaks below slab edges, deeper organic damp/grit/AO at foot of walls
      float sx=(abs(wNor.x)>abs(wNor.z)?wPos.z:wPos.x);
      float st=texture(uCol,vec3(sx*.31,wPos.y*.018+sx*.003,2.)).g*5.7;
      float sd=smoothstep(1.12,.52,st)*exp(-wH.y*2.4)*wall*gr;
      wc*=1.-.46*sd;
      float hb=wH.x*4.;
      float wallCrev=(isPad?0.:wall)*clamp(exp(-hb/(.20+.07*seamJit)),0.,1.);
      float dmp=wall*gr*clamp(exp(-hb*(1.35-.35*seamJit))*smoothstep(.70,1.20,mid+.25*exp(-hb*5.5))+exp(-hb*(4.0+2.4*mac))*.90,0.,1.);
      wc=mix(wc,wc*vec3(.42,.44,.37),.68*dmp);
      wc*=1.-.48*wallCrev*(.76+.24*clamp(seamN1,.6,1.4));
      if(!isPad && wall>.5){
        // Mould and algae: feet of walls and undersides of slabs that never see the sun, broken up by the render itself.
        float dank=(1.-smoothstep(.1,.6,wBake.a))*(1.-smoothstep(.10,.55,dot(wBake.rgb,vec3(.333))));
        float grow=smoothstep(.62,1.05,exp(-wH.x*2.6)*1.05+exp(-wH.y*5.)*.55+(mac-1.)*1.5+(mid-1.)*1.1+dank*.25);
        wc=mix(wc,wc*vec3(.40,.42,.34)+vec3(.002,.003,.001),grow*dank*.62*min(1.,gr*1.4));
        wRough=mix(wRough,.95,grow*dank);
      }
      if(isMetal){
        // Weathered rust/grime depth near corrugated sheet base, eaves and vertical drip seams.
        float dripR=smoothstep(1.06,.48,st)*smoothstep(.82,1.15,mid);
        float rustMask=clamp(smoothstep(.84,1.20,mac*.56+mid*.44)*(exp(-wH.x*2.6)+exp(-wH.y*3.0)*.78)+dripR*.42,0.,1.);
        float chipEdge=smoothstep(.28,.45,rustMask)*(1.-smoothstep(.45,.62,rustMask));
        wc=mix(wc*.93,wc*vec3(1.10,.56,.30)+vec3(.036,.013,.004),rustMask*.68);
        wc*=1.-.22*chipEdge;
        wNr.xy=.5+(wNr.xy-.5)*(1.+.35*rustMask+.6*chipEdge);
        wRough=mix(.38,.93,rustMask);
      }

      // Floor: richer patched cement slabs + organic deep contact AO & accumulated grit/moss along wall seams
      if(up>.6&&wH.y<.5&&isConcrete){
        vec2 pc=vec2(wPos.x+wPos.z*.21,wPos.z-wPos.x*.21)/3.6;float fn=texture(uCol,vec3(wPos.xz*.83,2.)).g*5.7-1.;vec2 pi=floor(pc),pf=pc-pi;vec3 h=fract(sin(vec3(dot(pi,vec2(127.1,311.7)),dot(pi,vec2(269.5,183.3)),dot(pi,vec2(419.2,371.9))))*43758.5);
        if(h.x>.76){float an=h.y*6.28;vec2 q=mat2(cos(an),sin(an),-sin(an),cos(an))*(pf-.5);q=abs(q)/(vec2(.10)+.17*h.yz);float ed=pow(pow(q.x,3.2)+pow(q.y,3.2),1./3.2)-1.+fn*.32+(mid-1.)*.18;float in_=1.-smoothstep(-.05,.04,ed);float tone=mix(.90,1.09,fract(h.x*37.));wc*=mix(1.,tone*(1.+fn*.14),in_*.34);wc*=1.-.11*(1.-smoothstep(.0,.05,abs(ed)))*smoothstep(-.15,.35,fn);}
      }
      if(up>.35&&isFloorMat){
        float dw=wH.x*1.2;
        float aoTight=exp(-dw/max(.04,.12+.045*seamJit));
        float aoWide=exp(-dw/max(.15,.52+.20*seamJit));
        float gritPocket=clamp(seamN1-.82,0.,.65)*aoWide;
        wc=mix(wc,wc*vec3(.54,.52,.44)+vec3(.010,.009,.005),clamp(aoWide*.58,0.,.62));
        wc=mix(wc,vec3(.12,.11,.085),clamp(gritPocket*.44,0.,.32));
        wc*=1.-.56*aoTight;
      }
      float dust=up*gr*smoothstep(.88,1.25,mid)*(1.-wH.x);
      if(!isPad&&(wLay.x<3.5||wLay.x>14.5))wc=mix(wc,vec3(.28,.24,.185)*(.78+.22*mac),.14*dust);
      if(wLay.y>.85){
        // Trace the view through each pane into a box. The panorama is sampled
        // from the centre of that box, so the sill masks furniture as we pass.
        vec2 pane=street.xy*2.-1.;
        float id=street.z;
        vec3 tangent=normalize(vec3(wNor.z,0.,-wNor.x));
        vec3 ray=normalize(wPos-cameraPosition);
        vec3 dir=vec3(dot(ray,tangent),ray.y,max(.01,-dot(ray,wNor)));
        vec3 origin=vec3(pane*vec2(.63,.56),0.);
        vec3 extent=vec3(1.95,1.48,3.3);
        vec3 bounds=mix(-extent,extent,step(vec3(0.),dir));
        vec3 distanceToSide=(bounds-origin)/(dir+vec3(.000001));
        float hit=min(distanceToSide.z,min(distanceToSide.x,distanceToSide.y));
        vec3 local=normalize(origin+dir*hit-vec3(0.,.07,1.52));
        vec2 pano=vec2(.5+atan(local.x,local.z)/6.2831853+fract(id*17.),.5-asin(local.y)/3.14159265);
        vec3 furniture=textureLod(uRooms,vec3(pano,floor(id*4.)),max(0.,log2(max(1.,length(vViewPosition)*.42)))).rgb;
        float edge=1.-smoothstep(.75,1.,max(abs(pane.x),abs(pane.y)));
        float incidence=clamp(dir.z,0.,1.);
        float transmission=mix(uGlass.y,1.,smoothstep(.04,.77,incidence));
        furniture=mix(vec3(dot(furniture,vec3(.26,.62,.12))),furniture,.63);
        // Daylight entering the opening falls off toward the back of the room.
        float penetration=clamp(hit*dir.z/extent.z,0.,1.);
        float reveal=smoothstep(0.,.14,1.-max(abs(pane.x),abs(pane.y)));
        vec3 daylight=mix(vec3(1.65,1.49,1.29),vec3(.81,.86,.93),penetration);
        roomLight=furniture*daylight*mix(.68,1.55,fract(id*27.))*uGlass.x*transmission*(.30+.52*edge+.18*reveal);
        wc=vec3(.009,.012,.014);
        wNr.xy=vec2(.5);
      }
      wRough=mix(mix(wRough,.97-.93*wLay.y,step(.01,wLay.y)),.95,.6*sd);
      if(!isPad&&up>.4&&isFloorMat){
        float seamR=clamp(exp(-wH.x*1.2/max(.05,.22+.08*seamJit)),0.,1.);
        wRough=mix(wRough,max(.72,wRough-.08),seamR*.45);
      }
      if(!isPad&&wall>.45){
        wRough=mix(wRough,max(.42,wRough-.18),wallCrev*.55);
      }
      // Add fine relief only to the flat painted panels selected by streetCoordinates.
      if(isWallPlaster && street.w== -22. && wall>.68){
        vec2 face=vec2(dot(wPos.xz,normalize(vec2(wNor.z,-wNor.x))),-wPos.y);
        detailUV=face/1.8;
        vec4 skim=texture(uMicro,vec3(detailUV,6.));
        float amount=1.-smoothstep(4.,16.,length(vViewPosition));
        // Broken skim coat exposes sandy mortar. The rim follows the same height contour.
        vec4 mortar=texture(uMicro,vec3(face*.84,2.));
        float patchHeight=skim.a-.525+.035*(mortar.a-.5);
        float loss=1.-smoothstep(-.055,-.014,patchHeight);
        float rim=1.-smoothstep(.0,.019,abs(patchHeight+.024));
        float chip=amount*loss;
        wc*=1.+amount*clamp(patchHeight*6.,-.38,.16);
        wc=mix(wc,vec3(.18,.138,.097)*clamp(mortar.a*1.9,.38,1.36),chip*.68);
        wc*=1.-.52*amount*rim;
        skim.xy=mix(skim.xy,mortar.xy,loss*.72);
        skim.xy=.5+(skim.xy-.5)*(1.+.82*amount);
        wNr.xy=mix(wNr.xy,skim.xy,amount*.84);
        wRough=mix(wRough,skim.z,amount*.65);
      }
      if(alleyWall && isWallPlaster && wall>.68 && wLay.y<.85){
        vec2 facade=vec2(dot(wPos.xz,normalize(vec2(wNor.z,-wNor.x))),-wPos.y)/3.1;
        vec3 stucco=texture(uScan,vec3(facade,3.)).rgb;
        vec3 grain=texture(uMicro,vec3(facade,3.)).rgb;
        // Reduce the contrast of distant aggregate, preserving worn patches nearby.
        float nearWall=1.-smoothstep(2.,12.,length(vViewPosition));
        wc*=mix(vec3(1.),clamp(.46+stucco*1.58,.52,1.56),.56+.44*nearWall);
        wNr.xy=mix(wNr.xy,grain.xy,.32+.36*nearWall);
        wRough=mix(wRough,grain.z,.52);
      }
      if(!alleyWall && (isBrick || (isWallPlaster && wLay.x<3. && wLay.y<.01)) && wall>.68){
        // Front-facing tangent in world space; retain the undisplaced UV on bevels.
        vec3 horizontal=normalize(vec3(wNor.z,0.,-wNor.x));
        vec2 face=street.w< -32.?street.xy:vec2(dot(wPos,horizontal),-wPos.y);
        float layer=isBrick?5.:6.;
        float span=isBrick?3.:1.8;
        detailUV=face/span;
        vec2 dx=dFdx(detailUV),dy=dFdy(detailUV);
        vec3 eye=normalize(cameraPosition-wPos);
        float fade=1.-smoothstep(5.5,17.5,length(vViewPosition));
        vec2 dir=vec2(dot(eye,horizontal),-eye.y)/max(.22,dot(eye,wNor));
        vec2 travel=dir*fade*(isBrick?.056:.094)/span;
        float refHeight=isBrick?.82:.525;
        float lo=0.,hi=1.;
        // Past the fade there is no relief to trace. Nearer, a step shorter than a
        // pixel adds nothing: spend only as many as the offset covers on screen.
        float probes=clamp(ceil(length(travel)/max(1e-6,max(length(dx),length(dy)))),4.,float(POM_STEPS));
        if(fade>0.){
        float mip=reliefLod(dx,dy,float(textureSize(uMicro,0).x));
        for(float probe=1.;probe<=probes;probe++){
          float t=probe/probes;
          vec2 probeUV=detailUV+travel*(1.-refHeight-t);
          float height=textureLod(uMicro,vec3(probeUV,layer),mip).a;
          if(height>=1.-t){hi=t;break;}
          lo=t;
        }
        for(int refine=0;refine<4;refine++){
          float t=(lo+hi)*.5;
          float height=textureLod(uMicro,vec3(detailUV+travel*(1.-refHeight-t),layer),mip).a;
          if(height>=1.-t)hi=t;else lo=t;
        }
        }
        vec2 uv=detailUV+travel*(1.-refHeight-hi);
        vec3 scan=textureGrad(uScan,vec3(uv,layer),dx,dy).rgb;
        vec4 micro=textureGrad(uMicro,vec3(uv,layer),dx,dy);
        float shade=clamp(1.-.68*wallCrev-.32*dmp-.32*sd,.26,1.);
        float weather=texture(uMicro,vec3(face*.33+vec2(.48,.23),0.)).a;
        float stream=texture(uScan,vec3(face*vec2(1.37,.094),3.)).g;
        float runoff=street.w< -32.?street.z:0.;
        shade*=1.-clamp(runoff*(.42+stream*1.5)*uDecay,0.,.74);
        if(isBrick){
          vec3 brickTint=(wLay.x<.5?vec3(.92,.86,.78):vec3(1.10,1.03,.89))*mix(vec3(1.),clamp(vt/max(vtLum,.05),.6,1.5),.55);
          float batch=texture(uMicro,vec3(face*.071+vec2(.31,.77),0.)).a-.5;brickTint*=1.+batch*vec3(.55,.42,.30);
          float mortar=smoothstep(.36,.80,scan.b/max(scan.r,.01));
          wc=scan*mix(brickTint,vec3(.60,.58,.55),mortar)*clamp(.64+.40*vtLum,.54,1.26)*shade;
          float firing=clamp((micro.a-.8)*3.3,-.30,.22);
          float warmth=clamp((weather-.5)*.96+firing,-.26,.26);
          float luminance=dot(wc,vec3(.3,.56,.14));
          wc=mix(wc,vec3(luminance)*vec3(1.06,1.,.93),.34*uDecay);
          wc*=1.+warmth*vec3(.72,.95,1.26);
          float joint=1.-smoothstep(.75,.85,micro.a);
          float cavityAO=mix(.36,1.16,smoothstep(.62,.90,micro.a));
          wc*=(1.-joint*.60*uDecay)*cavityAO;
          micro.xy=.5+(micro.xy-.5)*1.38;
        }else{
          float breakage=1.-smoothstep(.30,.58,(scan.r-scan.g)/max(.01,scan.r));
          float erosion=smoothstep(.005,.040,.525-micro.a);
          float flake=clamp(max(breakage,erosion)*.90,0.,1.);
          vec3 substrate=textureGrad(uScan,vec3(face/3.,5.),dx*.6,dy*.6).rgb;
          vec4 masonry=textureGrad(uMicro,vec3(face/3.,5.),dx*.6,dy*.6);
          float erosionNoise=texture(uMicro,vec3(face*.67,2.)).a;
          float edgeLoss=texture(uMicro,vec3(face*.19+vec2(.68,.01),0.)).a;
          float damage=(.52-edgeLoss)*1.42+(.5-weather)*.86+(.44-erosionNoise)*.38;
          damage+=min(.17,.28*dmp+.12*runoff)+.10*flake;
          float border=.320-.12*uDecay;
          float missing=smoothstep(border,border+.020,damage);
          float rim=smoothstep(border-.052,border,damage)*(1.-missing);
          float innerDrop=smoothstep(border,border+.022,damage)*(1.-smoothstep(border+.022,border+.055,damage));
          float mortarRing=smoothstep(border-.008,border+.024,damage)*(1.-smoothstep(border+.085,border+.14,damage));
          float deepMasonry=smoothstep(border+.06,border+.125,damage);
          float exposed=max(deepMasonry,flake*smoothstep(.58,.84,weather));
          // Screen-space derivative of peeling contour builds a directional 3D ledge bevel.
          vec2 peelSlope=vec2(dFdx(damage),dFdy(damage));
          float peelLen=length(peelSlope);
          vec2 peelDir=peelLen>1e-5?peelSlope/peelLen:vec2(0.);
          float cliffMask=clamp(rim+innerDrop,0.,1.);
          float litEdge=clamp(dot(peelDir,vec2(-.72,.69)),-1.,1.)*cliffMask;
          float grain=texture(uScan,vec3(face*.37,3.)).g;
          float paint=clamp(.64+grain*.94+(scan.g-.13)*3.0,.30,1.76);
          vec3 base=texture(uCol,vec3(wUv,2.)).rgb*vt;
          // Layer 1: weathered lime plaster with crisp micro-pitting.
          wc=mix(base*paint,vec3(.21,.195,.165)*(.38+grain*2.0),flake);
          wc*=clamp(1.+(micro.a-.525)*9.2,.34,1.22);
          // Layer 2: recessed rough sandy mortar shelf.
          vec3 roughMortar=vec3(.23,.205,.17)*clamp(.48+erosionNoise*1.25,.38,1.34);
          roughMortar*=clamp(1.+(erosionNoise-.5)*1.4,.55,1.25);
          wc=mix(wc,roughMortar,mortarRing*.90);
          // Layer 3: deepest raw brick/stone cavity backing with deep AO.
          vec3 backing=mix(substrate,vec3(dot(substrate,vec3(.3,.55,.15))),.44);
          backing*=clamp(.66+(masonry.a-.81)*3.6,.20,1.02);
          wc=mix(wc,backing,exposed);
          // Cast undercut shadow & bright fractured plaster lip along the 3D peel cliff.
          wc*=shade*(1.-.56*innerDrop-.34*rim)*(1.+.24*litEdge);
          // Vertical rust drips descending from spalled pockets and hairline seams (uScan is linear-decoded!).
          float rustCol=smoothstep(.12,.27,stream)*smoothstep(.30,.64,edgeLoss+.20*dmp+.18*rim);
          float rustStain=rustCol*clamp((.66-face.y*.06)+runoff*.68,.0,1.)*smoothstep(.36,.66,erosionNoise+.18*rim);
          wc=mix(wc,vec3(.24,.082,.020)*(.65+.70*grain),clamp(rustStain*.92,0.,.72));
          vec4 subMicro=mix(vec4(mix(micro.xy,vec2(.5)+peelDir*.38,cliffMask*.85),micro.zw),masonry,exposed);
          subMicro.xy=clamp(subMicro.xy+peelDir*cliffMask*.24,0.,1.);
          micro=subMicro;
          // Recessed mortar and backing stay rougher than intact semi-chalk plaster.
          micro.z=mix(micro.z,.95,clamp(mortarRing*.7+exposed*.8,0.,1.));
        }
        wNr.xy=.5+(micro.xy-.5)*1.38;
        wRough=clamp(micro.z,.50,.98);
      }
      if(isFloorMat && up>.58 && !isPad){
        bool isStep=street.w<0.;
        if(isConcrete){
          // Cement is grey: the late sun already warms it. Only real paint keeps its colour.
          float hue=(max(wc.r,max(wc.g,wc.b))-min(wc.r,min(wc.g,wc.b)))/max(.02,max(wc.r,max(wc.g,wc.b)));
          wc=mix(vec3(dot(wc,vec3(.3,.56,.14)))*vec3(1.05,1.,.93)*1.10,wc,smoothstep(.45,.68,hue));
        }
        vec3 paint=wc;
        // Stable metric projection. Blend two different scales to break visible repeats.
        vec2 planar = mat2(.96,.28,-.28,.96)*wPos.xz;
        detailUV=planar/(isAsphalt?2.65:uStyle.x);
        vec3 coord=vec3(detailUV,isAsphalt?1.:0.);
        // Displacement is in metres; fade before the height field becomes subpixel.
        vec2 dx=dFdx(detailUV),dy=dFdy(detailUV);
        vec3 eye=normalize(cameraPosition-wPos);
        vec2 ray=mat2(.96,.28,-.28,.96)*eye.xz/max(.32,dot(eye,wNor));
        float fade=1.-smoothstep(4.,13.,length(vViewPosition));
        vec2 travel=ray*fade*(isAsphalt?.0022:.004);
        // Refine the first crossing instead of snapping to an 18th of the relief.
        float lo=0.,hi=1.;
        float layers=clamp(ceil(length(travel)/max(1e-6,max(length(dx),length(dy)))),3.,float(POM_STEPS));
        if(fade>0.){
        float mip=reliefLod(dx,dy,float(textureSize(uMicro,0).x));
        for(float layer=1.;layer<=layers;layer++){
          float t=layer/layers;
          float height=textureLod(uMicro,vec3(detailUV+travel*(.45-t),coord.z),mip).a;
          if(height>=1.-t){hi=t;break;}
          lo=t;
        }
        for(int stepIndex=0;stepIndex<4;stepIndex++){
          float t=(lo+hi)*.5;
          float height=textureLod(uMicro,vec3(detailUV+travel*(.45-t),coord.z),mip).a;
          if(height>=1.-t)hi=t;else lo=t;
        }
        }
        coord.xy+=travel*(.45-hi);
        vec3 scan=textureGrad(uScan,coord,dx,dy).rgb;
        vec4 micro=textureGrad(uMicro,coord,dx,dy);
        vec3 grains=texture(uScan,vec3(planar*.78,2.)).rgb;
        vec4 pores=texture(uMicro,vec3(planar*.78,2.));
        float grit=clamp(dot(grains,vec3(.3,.5,.2))/.135,.22,2.35);
        float luminance=dot(scan,vec3(.3,.5,.2));
        float seams=exp(-wH.x*8.);
        float variation=clamp(luminance/(isAsphalt?.19:.135),.16,2.8);
        vec3 mineral=mix(vec3(1.),scan/max(.01,luminance),.14);
        float damage=smoothstep(.28,.76,texture(uMicro,vec3(wPos.xz*.115,2.)).a);
        float patina=mix(.06,uStyle.y,damage);
        float cavity=clamp(1.+(micro.a-.5)*.48,.66,1.12);
        // Dust accumulates in the porous margins, while tyres scour the middle.
        float baseNoise=texture(uMicro,vec3(planar*.31,0.)).a;
        float stain=texture(uScan,vec3(planar*.43+vec2(.21,.57),0.)).g;
        float mottling=clamp((stain-.12)*4.2+(baseNoise-.5)*1.9,-.55,.42);
        float edgeDistance=street.w!=0.?max(0.,abs(street.w)-abs(street.y)-(isAsphalt?.24:0.)):wH.x*1.2;
        if(street.w!=0.)seams=exp(-edgeDistance*12.);
        float runoff=texture(uMicro,vec3(street.y*.45,street.x*.32,2.)).a;
        float island=smoothstep(.32,.53,runoff+.25*mottling);
        edgeDistance*=mix(1.95,.72,island);
        float pocket=1.-smoothstep(.0, .47,edgeDistance+.26*mottling+.062*(grit-1.));
        float moisture=clamp(pocket*(.7-.5*mottling)+.6*max(0.,-mottling),0.,1.);
        if(street.x>0.){
          vec3 dry=isAsphalt?vec3(.046,.045,.044):vec3(1.,.965,.90)*.082;
          wc=isStep?mix(paint,vec3(.17,.15,.12),.12):mix(dry,wc,isAsphalt?.18:.09);
          wc*=1.+mottling*(isAsphalt?.27:.69);
          wc*=mix(vec3(1.),vec3(.46,.39,.29),moisture*.85);
        }
        wc*=mineral*mix(1.,variation,isAsphalt?.91:patina)*mix(1.,grit,isAsphalt?.16:.58)*(1.-.42*seams);
        wc*=mix(1.,cavity,isAsphalt?.9:patina);
        if(!isAsphalt){
          micro.xy=mix(pores.xy,micro.xy,patina);
          micro.z=mix(pores.z,micro.z,.32);
        }
        if(isAsphalt){
          float wheel=abs(abs(street.y+.055*sin(street.x*.58))-.74);
          float wear=exp(-wheel*wheel*9.);
          wc*=vec3(.89,.91,.96)*(.88+.17*wear+.14*grit);
          micro.z-=wear*.12;
          float stone=clamp((micro.a-.5)*1.8+.36*(grit-1.),-.37,.4);
          wc*=1.+stone*(1.-smoothstep(5.,18.,length(vViewPosition)));
          micro.xy=.5+(micro.xy-.5)*1.38;
          // Localized broken asphalt revealing underlying cobblestones (zero extra texture fetch).
          float nearCob=1.-smoothstep(8.,26.,length(vViewPosition));
          if(nearCob>0.){
            float edgeZone=1.-smoothstep(.08,1.25,edgeDistance);
            float patchRaw=baseNoise*.56+clamp((mac-.86)/.30,0.,1.)*.44+edgeZone*.18+.10*(mid-1.);
            float cobble=smoothstep(.60,.67,patchRaw)*nearCob;
            float cobLip=smoothstep(.55,.61,patchRaw)*(1.-smoothstep(.61,.665,patchRaw))*nearCob;
            if(cobble>.005||cobLip>.005){
              float rowId=floor(planar.y*6.8);
              vec2 cp=vec2(planar.x*8.6+.5*mod(rowId,2.),planar.y*6.8);
              vec2 ci=floor(cp);
              vec2 cf=fract(cp)-.5;
              float ch=fract(sin(dot(ci,vec2(127.1,311.7)))*43758.5);
              float jx=max(abs(cf.x)-.39,0.),jy=max(abs(cf.y)-.38,0.);
              float stoneEdge=length(vec2(jx,jy))-.06;
              float stoneMask=1.-smoothstep(-.028,.02,stoneEdge);
              float stoneDome=clamp(1.-length(cf*vec2(1.15,1.25)),0.,1.);
              vec3 stCol=mix(vec3(.068,.066,.064),vec3(.148,.134,.114),ch)*(.82+.42*stoneDome)*(1.+.24*(grit-1.));
              stCol=mix(vec3(.014,.013,.011),stCol,stoneMask);
              vec2 lipGrad=vec2(dFdx(patchRaw),dFdy(patchRaw));
              float lipLen=length(lipGrad);
              vec2 lipDir=lipLen>1e-5?lipGrad/lipLen:vec2(0.);
              wc=wc*(1.-.58*cobLip);
              wc=mix(wc,stCol,cobble*.96);
              vec2 sGrad=cf*smoothstep(-.06,.025,stoneEdge)*3.4+vec2(ch-.5,fract(ch*17.3)-.5)*.35;
              vec2 cobNr=clamp(.5+mix(sGrad*.38,-lipDir*.42,cobLip*.75),0.,1.);
              micro.xy=mix(micro.xy,cobNr,clamp(cobble*.92+cobLip*.75,0.,1.));
              micro.z=mix(micro.z,mix(.96,.52,stoneMask*stoneDome),cobble*.88);
            }
          }
        }else{
          float broken=clamp(.9-luminance*3.,0.,1.);
          float joint=abs(fract(street.z+.5+.003*(grit-1.)+.002*sin(street.y*13.))-.5)*2.6;
          float across=max(.001,fwidth(street.z)*2.6);
          float crack=1.-smoothstep(.002,.009+broken*.014+across,joint);
          float lip=1.-smoothstep(.004,.038+across,joint);
          float onSlab=step(.1,street.z)*(1.-smoothstep(9.,22.,length(vViewPosition)));
          if(street.x>0.){
            float silt=clamp(onSlab*(crack*.6+lip*.29)+pocket*.52,0.,1.);
            wc=mix(wc,wc*vec3(.31,.23,.15),silt);
            wc*=mix(1.,clamp(variation,.27,1.31),.35*moisture);
          }else wc*=vec3(.61,.57,.49);
          micro.xy+=onSlab*lip*vec2(.045,-.075)*sign(fract(street.z+.5)-.5);
        }
        wNr.xy=.5+(micro.xy-.5)*uStyle.z+(wNr.xy-.5)*.32;
        wRough=clamp(.71+micro.z*.21-moisture*.19,.56,.95);
        if(!isStep && street.w>0. && vViewPosition.z<45.){
          float carries=smoothstep(.15,.75,sin(street.x*.043+1.)+.45*sin(street.x*.117));
          float shore=abs(street.w)-street.y+.16*(baseNoise-.5)+.10*(runoff-.5)+.05*sin(street.x*2.7);
          float runs=carries*(1.-smoothstep(.10,.17,shore));
          float level=1.-smoothstep(.035,.07,length(wNor.xz)/max(wNor.y,.1));
          float basin=texture(uMicro,vec3(wPos.xz*.115,2.)).a*.62+texture(uMicro,vec3(wPos.xz*.29+.4,2.)).a*.38;
          float pool=.72*level*(1.-smoothstep(.36,.43,basin));
          float damp=max(carries*(1.-smoothstep(.12,.52,shore)),level*(1.-smoothstep(.41,.50,basin)));
          wFilm=max(runs*smoothstep(.95,.35,micro.a+.12*(grit-1.)),pool);
          wc*=1.-.46*damp;wRough=mix(wRough,.60,damp*.8);
          wc=mix(wc,wc*vec3(.66,.64,.60),wFilm);
          vec2 ripple=.012*vec2(sin(street.x*31.+7.*baseNoise),sin(street.y*43.+street.x*9.))*runs;
          wNr.xy=mix(wNr.xy,.5+ripple,wFilm*.94);wRough=mix(wRough,mix(.30,.14,pool),wFilm);
        }
        if(isStep){
          // Worn treads catch light along aggregate edges, leaving pores in shade.
          float wear=1.-smoothstep(5.,16.,length(vViewPosition));
          wc=mix(paint,wc,.40+.32*wear);
          wc*=1.+wear*clamp((pores.a-.48)*1.18,-.40,.22);
          // Each tread fractures independently. Keep the distance in metres.
          float phase=fract(street.z);
          float id=floor(street.z);
          float seed=fract(id*.75487766);
          float along=street.y+.78*(seed-.5)*(phase-.5);
          float trace=along+.138*(baseNoise-.5)+.042*(pores.a-.5)
                      +.045*abs(fract(phase*2.2+seed)-.5);
          float line=(fract(trace*.57+seed)-.5)/.57;
          float px=max(.001,fwidth(line));
          float width=.0040+.0055*island;
          float coverage=min(1.,width/px);
          float split=(1.-smoothstep(.0,width+px,abs(line)))*coverage;
          // Secondary jagged hairline branch across treads.
          float trace2=street.y*1.35-.42*(seed-.5)+.16*(runoff-.5)+.05*(pores.a-.5);
          float line2=(fract(trace2*.43+seed*2.3)-.5)/.43;
          float px2=max(.001,fwidth(line2));
          float split2=(1.-smoothstep(.0,.0032+px2,abs(line2)))*min(1.,.0032/px2)*smoothstep(.35,.75,runoff);
          float brokenEdge=1.-smoothstep(.01,.11+.09*island,min(phase,1.-phase));
          float reach=smoothstep(.08,.56,seed+.32*brokenEdge+.26*mottling);
          split=clamp(max(split*reach,split2*.72),0.,1.)*wear;
          float spall=brokenEdge*smoothstep(.44,.71,pores.a+.26*mottling);
          float aggregate=clamp(variation,.32,1.68);
          wc*=mix(1.,aggregate,wear*.38)*vec3(1.06,1.01,.93);
          float crackRim=smoothstep(width+px,width+px+max(.008,px*1.5),abs(line))*(1.-smoothstep(width+px+max(.016,px*3.),width+px+max(.028,px*4.5),abs(line)))*wear*reach;
          wc*=1.+wear*(.30*brokenEdge-.60*spall)+.14*crackRim-.90*split;
          wNr.x+=.46*split*sign(line);
          wNr.xy=mix(wNr.xy,pores.xy,.44+.40*spall);
          float paintSat=max(paint.r,max(paint.g,paint.b))-min(paint.r,min(paint.g,paint.b));
          float isPainted=smoothstep(.04,.14,paintSat);
          float edgeTight=exp(-edgeDistance*11.5);
          float mossBreak=smoothstep(.54,.82,baseNoise*.62+pores.a*.38);
          float dirt=wear*clamp(edgeTight*(.42+.58*mossBreak)*.70+.45*seams,0.,1.)*(1.-.78*isPainted);
          vec3 sediment=mix(vec3(.048,.042,.034),vec3(.039,.044,.028),mossBreak);
          wc=mix(wc,sediment*clamp(grit,.34,1.38),dirt*.62);
          wc*=1.-.64*seams;
          wRough=mix(wRough,mix(.58,.90,mossBreak),clamp(edgeTight*mossBreak*.45*(1.-isPainted),0.,.36));
        }
        if(street.w>0.){
          // Replacement mix follows the actual patches in the course profile.
          float repair=smoothstep(.08,.92,wH.y);
          float cut=4.*repair*(1.-repair);
          vec3 binder=isAsphalt?vec3(.60,.62,.66):vec3(.88,.91,.96);
          wc*=mix(vec3(1.),binder*(.82+.22*grit),repair)*(1.-.56*cut);
          wRough=mix(wRough,.83,repair);
          vec3 debrisUV=vec3(planar*.52,4.);
          vec3 debris=texture(uScan,debrisUV).rgb;
          vec4 soilDetail=texture(uMicro,debrisUV);
          float soilL=dot(debris,vec3(.21,.72,.07));
          float leaf=smoothstep(.035,.22,debris.r-debris.b);
          float reach=pocket+(.5-soilDetail.a)*.54+.17*leaf;
          float deposit=smoothstep(.16,.82,reach)*.85;
          float contact=exp(-edgeDistance*13.);
          float sediment=clamp(.32*deposit+.62*contact+leaf*deposit,0.,1.);
          vec3 loam=mix(vec3(soilL)*vec3(.83,.66,.46),debris,.36);
          wc=mix(wc,loam*.46,sediment);
          // In the gutter, damp organic matter collects in short, broken patches.
          float mossBand=1.-smoothstep(.025,.24,edgeDistance);
          float moss=mossBand*smoothstep(.49,.76,baseNoise+.21*leaf-.16*mottling);
          vec3 mossTint=vec3(.056,.076,.023)*clamp(soilL*7.,.48,1.52);
          wc=mix(wc,mossTint,moss*.78);
          float sand=exp(-edgeDistance*6.)*smoothstep(.09,.20,stain)*(1.-moss);
          wc=mix(wc,vec3(.195,.139,.081)*clamp(grit,.36,1.44),.48*sand);
          wc*=1.-.52*contact;
          wNr.xy=mix(wNr.xy,soilDetail.xy,sediment);
          wRough=mix(wRough,soilDetail.z,sediment);
          if(!isAsphalt){
            float fissure=1.-smoothstep(.028,.108,luminance);
            wc*=1.-fissure*(.29+.44*moisture);
            wc*=vec3(.95,.88,.82);
            float chips=1.-smoothstep(.18,.47,pores.a+.1*(grit-1.));
            float dark=clamp(fissure*.96+chips*.32+moisture*.43,0.,1.);
            float mud=clamp((.6-island)*.52+pocket*.8+dark*.35,0.,1.);
            wc=mix(wc,wc*vec3(.65,.51,.34),mud*uSoil.z);
            occlusion=clamp(1.-uSoil.y*dark,.35,1.);
            wRough=mix(wRough,.92,dark);
          }else{
            occlusion=1.-.19*moisture;
          
          }
        }
      }

      if(isDirt && up>.55){
        vec2 soilUV=wPos.xz/1.64;
        vec4 bed=texture(uMicro,vec3(soilUV,4.));
        float nearSoil=1.-smoothstep(5.,18.,length(vViewPosition));
        vec3 stones=texture(uScan,vec3(soilUV,4.)).rgb;
        float aggregate=clamp((bed.a-.53)*.89+(stones.g-.14)*.78,-.31,.17);
        wc*=1.+aggregate*nearSoil;
        wNr.xy=mix(wNr.xy,bed.xy,.44*nearSoil);
        wRough=mix(wRough,bed.z,.52*nearSoil);
        detailUV=soilUV;
      }
      // Transverse boards follow the track, including curved jump faces.
      if(wLay.x>6.5 && wLay.x<8.5 && up>.5 && street.w>0.){
        vec2 deck=street.xy;
        vec2 timber=deck/vec2(1.72,2.1);
        float section=floor(timber.x);
        float offset=fract(sin(section*37.7)*4231.7);
        vec2 uv=timber+vec2(0.,offset);
        vec2 dx=dFdx(timber),dy=dFdy(timber);
        vec2 slope=vec2(dot(dFdx(wPos),cameraPosition-wPos),dot(dFdy(wPos),cameraPosition-wPos));
        vec2 ray=(dx*slope.x/max(dot(dFdx(wPos),dFdx(wPos)),1e-8)+dy*slope.y/max(dot(dFdy(wPos),dFdy(wPos)),1e-8));
        float relief=textureGrad(uMicro,vec3(uv,7.),dx,dy).a;
        uv+=clamp(ray/max(1.,length(vViewPosition)),vec2(-1.),vec2(1.))*(relief-.55)*.004;
        vec3 timberColor=textureGrad(uScan,vec3(uv,7.),dx,dy).rgb;
        vec4 grain=textureGrad(uMicro,vec3(uv,7.),dx,dy);
        float grime=texture(uMicro,vec3(deck*.34,2.)).a;
        float margin=max(0.,street.z-abs(deck.y));
        float wear=exp(-deck.y*deck.y*3.)*smoothstep(.30,.74,grime);
        float recessed=1.-smoothstep(.62,.87,grain.a);
        float board=timber.x*9.+.46;
        float plank=fract(board);
        float filterWidth=max(fwidth(board),.005);
        float visibility=1.-smoothstep(.12,.48,filterWidth);
        float slit=1.-smoothstep(.009,.024+filterWidth*.55,min(plank,1.-plank));
        float split=visibility*max(slit,recessed*.68);
        float stain=fract(sin(floor(board)*33.7)*683.2)-.5;
        timberColor*=1.+visibility*stain*.23-.70*split;
        float shade=1.-.38*exp(-margin*8.)-.18*recessed;
        // Compress the pale flakes in the scan without erasing darker knots.
        timberColor*=1.-.42*smoothstep(.13,.31,timberColor.r);
        wc=timberColor*3.65*vec3(1.08,1.,.92)*shade*(.92+.15*grime+.22*wear)*clamp(vt,.62,1.35);
        wRough=clamp(grain.z+.16-.055*wear,.79,.98);
        wNr.xy=.5+(grain.xy-.5)*1.28;
        wNr.x+=.13*split*sign(plank-.5);
        if(street.w>1.5){
          // Recess the fixing heads along the two supports of the jump.
          vec2 fromHead=vec2((plank-.5)*.191,margin-.105);
          float radius=length(fromHead);
          float bolt=1.-smoothstep(.007,.011+fwidth(radius),radius);
          float edge=1.-smoothstep(.011,.019+fwidth(radius),radius);
          wc=mix(wc*(1.-.55*edge),vec3(.135,.11,.085),bolt);
          wNr.xy+=fromHead*edge*12.;
          wRough=mix(wRough,.44,bolt);
        }
        // Worn safety paint on the last plank. Keep cracks and grain visible.
        if(street.w>1.5){
          float edge=1.-smoothstep(.085,.11,street.w-2.+.036*(grime-.5));
          float paint=edge*smoothstep(.24,.53,grain.a)*smoothstep(.17,.38,grime);
          wc=mix(wc,vec3(.65,.106,.026)*(.46+grain.a),paint*.86);
        }
        detailUV=timber;
      }
      if(enamelRail()){
        vec2 ironUV=vec2(wPos.x+.73*wPos.z,wPos.y-.31*wPos.z);
        vec4 oxide=texture(uMicro,vec3(ironUV*1.9,2.));
        float chipNoise=oxide.a+.14*(mac-1.);
        float pit=smoothstep(.54,.68,chipNoise);
        float primerRim=smoothstep(.47,.54,chipNoise)*(1.-pit);
        vec3 enamel=wTint.r>.4?vec3(.53,.36,.046):vec3(.018,.019,.021);
        vec3 primer=vec3(.18,.15,.11);
        vec3 rust=vec3(.095,.036,.014)*(.72+.55*oxide.a);
        wc=enamel*(.74+.44*oxide.a);
        wc=mix(wc,primer,primerRim*.85);
        wc=mix(wc,rust,pit);
        wRough=mix(mix(.32,.66,primerRim),.91,pit);
        wNr.xy=.5+(oxide.xy-.5)*(.24+.82*pit+.55*primerRim);
        detailUV=ironUV;
      }
      #endif
      diffuseColor.rgb=wc;`)
      .replace('#include <opaque_fragment>', `
      #if defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
        // Integrate inscattering only along the sunlit portion of the view ray.
        float rayLength = max(length(vViewPosition),.001);
        float reach = min(rayLength,23.);
        float phase = pow(max(dot(-vViewPosition/rayLength,directionalLights[0].direction),0.),4.);
        vec3 start = cameraShadow.xyz;
        vec3 delta = (vDirectionalShadowCoord[0].xyz-start)*(reach/rayLength);
        float scatter = 0.;
        // Four depth intervals share the same wind integral as airborne debris.
        // Only lit parts of a ray scatter sunlight. Density moves in world space.
        vec3 ray = (wPos-cameraPosition)*(reach/rayLength);
        vec3 origin = cameraPosition-vec3(uAirTravel.x,0.,uAirTravel.y)*.46;
        float jitter = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        // A surface two metres away does not need the taps of a view down the whole
        // alley. Wider spacing than 20 cm shows the jitter as a dot pattern.
        int taps=int(clamp(ceil(reach*1.25),1.,float(AIR_TAPS)));
        for(int segment=0;segment<4;segment++){
          vec3 airPoint=origin+ray*((float(segment)+.5)/4.);
          float eddy=sin(dot(airPoint,vec3(.53,.32,.29)));
          float wisp=sin(dot(airPoint,vec3(-.31,.49,.66))+eddy);
          // Fine smoke and dust hang in uneven folds, so a shaft of sun is never flat.
          float density=max(.25,1.+.30*eddy+.22*wisp+.26*sin(dot(airPoint,vec3(1.7,1.1,-1.3))+2.1*wisp));
          float sunlight=0.;
          for(int tap=0;tap<taps;tap++){
            vec3 coord=start+delta*((float(segment*taps+tap)+jitter)/float(4*taps));
            sunlight+=texture(directionalShadowMap[0],coord);
          }
          scatter+=sunlight*density;
        }
        float depth = scatter * reach / float(4*taps);
        // Keep separation on long sunlit approaches while retaining shafts near openings.
        depth *= 1. - .22*smoothstep(10.,23.,rayLength);
        outgoingLight = outgoingLight * exp(-.013*depth) +
          vec3(1.,.76,.48)*(uAir.x+uAir.y*phase)*(1.-exp(-.165*depth));
        // Aerial perspective starts beyond the rider, even in open shade.
        float haze=1.-exp(-max(0.,rayLength-8.)*(.0026+.002*phase));
        outgoingLight=mix(outgoingLight,mix(vec3(.26,.40,.59),vec3(.78,.62,.39),phase),haze);
      #endif
      #ifndef W_FOL
      if(wLay.x>6.5 && wLay.x<8.5 && up>.5 && street.w>0.){
        outgoingLight-=.54*(reflectedLight.directSpecular+reflectedLight.indirectSpecular);
        outgoingLight=max(outgoingLight,vec3(0.));
      }
      if(isFloorMat && up>.58 && street.w>0.){
        float margin=max(0.,street.w-abs(street.y)-(isAsphalt?.24:0.));
        outgoingLight*=occlusion*(1.-.48*exp(-margin*8.));
        if(isConcrete){
          // Hold direct highlights on chalky, porous concrete while retaining the sun edge.
          outgoingLight*=1.-uSoil.x*wSh*.82*(1.-wFilm);
        }
      }
      #endif
      #ifndef W_FOL
      if(isConcrete && street.w<0. && up>.58){
        float skyAccess=smoothstep(.19,.49,dot(wBake.rgb,vec3(.3333)));
        float fill=mix(.058,uFill,skyAccess);
        outgoingLight+=diffuseColor.rgb*vec3(.93,1.03,1.13)*fill*(1.-wSh);
      }
      #endif
      #ifdef W_FOL
      outgoingLight*=vec3(.75,.91,.82);
      #endif
      #ifndef W_FOL
      // Warm paving bounce near wall feet, cooler diffuse skylight above.
      if(wLay.y<.85 && abs(wNor.y)<.45 && !isPad){
        float access=smoothstep(.025,.38,dot(wBake.rgb,vec3(.3333)));
        float foot=exp(-wH.x*3.4);
        vec3 bounce=mix(vec3(.052,.077,.113),vec3(.195,.112,.051),foot);
        outgoingLight+=diffuseColor.rgb*bounce*(.24+.76*access)*(1.-.87*wSh);
      }
      #endif
      outgoingLight+=roomLight;
      #include <opaque_fragment>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(wRough,.05,1.);')
      .replace('#include <normal_fragment_maps>', `{vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition);float _nmx=max(wTint.r,max(wTint.g,wTint.b)),_nmn=min(wTint.r,min(wTint.g,wTint.b));bool _nPad=(wLay.x>12.5&&wLay.x<13.5)||(wLay.x>13.5&&wLay.x<14.5&&!enamelRail()&&((_nmx-_nmn)/max(_nmx,.001))>.55&&(wTint.b>wTint.r*1.25||wTint.r>wTint.b*1.25));if(_nPad){vec3 wnB=inverseTransformDirection(normal,viewMatrix);if(abs(wnB.y)<.72){vec2 hz=wnB.xz;float hl=length(hz);if(hl>1e-5){wnB=vec3(hz/hl,0.);normal=normalize((viewMatrix*vec4(wnB,0.)).xyz);}}}else{vec2 t=wNr.xy*2.-1.;float ns=((wLay.x>2.5&&wLay.x<5.5)||wLay.x>14.5)?1.34:((wLay.x<.5||(wLay.x>11.5&&wLay.x<12.5))?1.42:((wLay.x>8.5&&wLay.x<10.5)?1.30:1.36));vec2 s0=dFdx(detailUV),s1=dFdy(detailUV);vec3 a=cross(q1,normal),b=cross(normal,q0);vec3 X=a*s0.x+b*s1.x,Y=a*s0.y+b*s1.y;float dt=max(dot(X,X),dot(Y,Y));float k=dt==0.?0.:inversesqrt(dt);normal=normalize(normal+(X*t.x-Y*t.y)*k*ns);}}`)
      .replace('#include <lights_fragment_begin>', chunk)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      {vec3 bkRaw=wBake.rgb*wBake.rgb;
      #ifndef W_FOL
      float _bmx=max(wTint.r,max(wTint.g,wTint.b)),_bmn=min(wTint.r,min(wTint.g,wTint.b));
      bool bkBanner=(wLay.x>12.5&&wLay.x<13.5)||(wLay.x>13.5&&wLay.x<14.5&&!enamelRail()&&((_bmx-_bmn)/max(_bmx,.001))>.55&&(wTint.b>wTint.r*1.25||wTint.r>wTint.b*1.25));
      bool bkFloor=(wLay.x>2.5&&wLay.x<3.5)||wLay.x>14.5;
      if(bkBanner){
        // Flatten sculpted-pad GI & specular mottling on TROVAO banners AND L14 blue/red crash pad bodies
        bkRaw=vec3(.078);
      }else if(bkFloor){
        if(wNor.y>.5){
          // Keep floors clean (no black vertex GI blotches in 120m/95m), with slightly warmer grounded base value
          float bkMean=dot(wBake.rgb,vec3(.299,.587,.114));
          float flatL=mix(.068,clamp(pow(max(bkMean,.001),1.05)*.24,.038,.115),.22);
          bkRaw=mix(vec3(flatL),max(bkRaw,vec3(.012)),.72);
        }else{
          vec3 bkSoft=pow(max(wBake.rgb,vec3(.0001)),vec3(1.15))*.27;
          vec3 bkMix=mix(bkRaw,bkSoft,.72);
          float bkL=dot(bkMix,vec3(.299,.587,.114));
          bkRaw=mix(vec3(bkL),bkMix,.8);
        }
      }
      // Eliminate purple/magenta baked GI bounce (root cause of 595m doorway jamb strip & plum shaded walls)
      if(!bkBanner){
        float _bkMag=min(bkRaw.r,bkRaw.b)-bkRaw.g;
        if(_bkMag>.0015){
          float _bkL=dot(bkRaw,vec3(.299,.587,.114));
          float _bkMask=smoothstep(.0015,.016,_bkMag);
          bkRaw=mix(bkRaw,vec3(_bkL)*vec3(.98,.96,.95),_bkMask*.95);
        }
      }
      #endif
      float _wallB=1.-abs(wNor.y);
      #ifndef W_FOL
      vec3 _ambCol=bkBanner?vec3(.90,.95,1.06):mix(vec3(.88,.95,1.12),vec3(1.12,.99,.82),clamp(_wallB*.58*(1.-smoothstep(.05,.55,wH.x)*.38),0.,.58));
      #else
      vec3 _ambCol=vec3(.86,.94,1.12);
      #endif
      vec3 E=bkRaw*uEM*_ambCol + vec3(.052,.031,.016)*_wallB;
      #ifndef W_FOL
      if(!bkBanner){vec3 wn=inverseTransformDirection(normal,viewMatrix);E*=clamp(1.+.45*(wn.y-wNor.y),.6,1.4);}
      #else
      vec3 wn=inverseTransformDirection(normal,viewMatrix);E*=clamp(1.+.45*(wn.y-wNor.y),.6,1.4);
      #endif
      #if defined( RE_IndirectDiffuse )
        iblIrradiance=E;
      #endif
      #if defined( W_FOL ) && NUM_DIR_LIGHTS > 0
        reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(.89,1.,.36)*directionalLights[0].color*wSh*.15*(.13+.87*max(0.,-dot(normal,directionalLights[0].direction)));
      #endif
      #if defined( RE_IndirectSpecular )
        #ifndef W_FOL
        // Glass, wet floor and metal mirror what stands in the alley here. Rough surfaces keep the cheap dimming.
        float mirror=bkBanner?0.:smoothstep(.62,.38,material.roughness);
        float dim=bkBanner?.08:max(clamp(dot(E,vec3(.5)),.0,1.),wLay.y>.85?.42:0.);
        if(mirror>0.){
          vec3 back=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          vec4 seen=around(back,courseAt(wPos));
          radiance=mix(radiance*dim,mix(seen.rgb*1.25,radiance,seen.a),mirror);
        }else radiance*=dim;
        if(wLay.y>.88)radiance*=mix(uGlass.z,1.,.6);
        #else
        radiance*=max(clamp(dot(E,vec3(.5)),.0,1.),wLay.y>.85?.42:0.);if(wLay.y>.88)radiance*=uGlass.z;
        #endif
      #endif
      }`);
  };
  if (leaves) { // cut-out leaf shadows
    const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); d.onBeforeCompile = (s) => {
      s.uniforms.uTyres=shared.tyres;
      s.uniforms.uAirTravel=shared.airTravel;
      s.uniforms.uLeaf = U.uLeaf; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uAirTravel;attribute vec2 aUv;varying vec2 wUv;'+TYRE_BEND).replace('#include <begin_vertex>', '#include <begin_vertex>\nwUv=aUv/16384.;'+LEAF_BEND);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uLeaf;varying vec2 wUv;').replace('#include <map_fragment>', 'if(texture2D(uLeaf,wUv).a<.45)discard;'); };
    m.userData.depth = d;
  }
  return m;
}
