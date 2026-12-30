// Trilinear, display-referred 3D grade after AgX. Keep the endpoints neutral.
export function makeGrade(THREE, contrast, saturation, warmth) {
  const size=33, data=new Uint8Array(size**3*4);
  const clamp=x=>Math.max(0,Math.min(1,x));
  let i=0;
  for(let b=0;b<size;b++)for(let g=0;g<size;g++)for(let r=0;r<size;r++){
    const rgb=[r,g,b].map(x=>x/(size-1));
    const y=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
    const mid=4*y*(1-y);
    const split=warmth*mid*(y-.45);
    const chroma=saturation*(1-.23*Math.max(0,Math.max(...rgb)-Math.min(...rgb)-.35));
    for(let j=0;j<3;j++){
      const x=y+(rgb[j]-y)*chroma;
      data[i++]=Math.round(255*clamp(x+contrast*mid*(y-.51)-.028*mid+split*[1,.07,-1][j]));
    }
    data[i++]=255;
  }
  const lut=new THREE.Data3DTexture(data,size,size,size);
  lut.format=THREE.RGBAFormat;
  lut.minFilter=lut.magFilter=THREE.LinearFilter;
  lut.needsUpdate=true;
  return lut;
}
