// Coordinates shared by the slab edges, wheel wear and glass apertures.
export function streetCoordinates(geometry, chunk, track) {
  const {position,normal,aMat,aUv} = geometry.attributes;
  const data = new Float32Array(chunk.n*4);
  const first = Math.max(0,Math.floor((chunk.z*30-8)/track.ds));
  const last = Math.min(track.x.length,Math.ceil((chunk.z*30+38)/track.ds));
  const slabs = track.rel.slabs;
  const treadPhase=new Float32Array(track.x.length);
  const isStair = new Uint8Array(track.x.length);
  track.kinds.forEach((kind,k)=>{
    if(kind!=='stairs')return;
    const start=track.st[k],end=track.st[k+1]??track.len;
    for(let j=Math.round(start/track.ds);j<Math.round(end/track.ds);j++){
      isStair[j]=1;
      treadPhase[j]=(j*track.ds-start)*track.opts[k].n/(end-start);
    }
  });
  const worn=new Map();
  const key=i=>position.array.slice(i*4,i*4+3).join(',');
  for(let i=0;i<chunk.n;i++){
    const layer=aMat.getX(i);
    if(layer===14 && aMat.getY(i)>216 && i+3<chunk.n && !aUv.getX(i) && !aUv.getY(i)){
      const width=aUv.getX(i+2),height=aUv.getY(i+2);
      if(width<=0 || height<=0)continue;
      const id=((chunk.z*379+i*13)%997)/997;
      for(let j=i;j<i+4;j++)data.set([aUv.getX(j)/width,aUv.getY(j)/height,id,0],j*4);
      i+=3;
      continue;
    }
    // Retain the approved waterfront plaster and the original alley.
    if(layer===2 && aMat.getY(i)===18 && (chunk.z<25 || chunk.z>26) &&
       (chunk.z<2 || chunk.z>3))data[i*4+3]=-22;
    // Preserve the original weathered finish of the concrete alley, 89–109 m.
    if((layer===2 || layer===0 || layer===12) && chunk.z>=2 && chunk.z<=3){
      const x=position.getX(i)*chunk.sc+chunk.o[0],z=position.getZ(i)*chunk.sc+chunk.o[2];
      for(let k=89/track.ds;k<=109/track.ds;k+=4){
        if((x-track.x[k])**2+(z-track.z[k])**2<12.25){
          data[i*4+3]=-8;
          break;
        }
      }
    }
    if((layer!==3 && layer!==15 && layer!==7 && layer!==8)||normal.getY(i)<.5)continue;
    const x=position.getX(i)*chunk.sc+chunk.o[0],z=position.getZ(i)*chunk.sc+chunk.o[2];
    let nearest=first,best=16;
    for(let k=first;k<last;k++){
      const distance=(track.x[k]-x)**2+(track.z[k]-z)**2;
      if(distance<best){nearest=k;best=distance;}
    }
    if(best>=16)continue;
    const dx=x-track.x[nearest],dz=z-track.z[nearest];
    const sn=Math.sin(track.h[nearest]),cs=Math.cos(track.h[nearest]);
    const s=nearest*track.ds+dx*sn-dz*cs;
    if(layer===7 || layer===8){
      const d=dx*cs+dz*sn;
      const ramp=track.ramps.find(r=>s>=r.s-.1 && s<=r.s+r.len+.1 && Math.abs(d-r.d)<r.w*.5+.12);
      data.set([s,d-(ramp?.d??0),(ramp?.w??track.w[nearest])*.5,ramp ? 2+ramp.s+ramp.len-s : 1],i*4);
      continue;
    }
    if(isStair[nearest] && layer===3){
      const d=dx*cs+dz*sn;
      const run=treadPhase[nearest+1]-treadPhase[nearest];
      const step=treadPhase[nearest]+(s-nearest*track.ds)*(run>0?run:0)/track.ds;
      const lip=Math.round(step),distance=Math.abs(step-lip)*track.ds/Math.max(.01,run);
      if(distance<.056 && run>0 && Math.abs(d)<track.w[nearest]*.5-.05){
        const edge=1-distance/.056;
        const chip=Math.max(0,Math.sin(d*15+lip*31)+.72*Math.sin(6.3*d-lip*8.1)-.58);
        const drop=edge*(.004+.027*chip);
        const retreat=edge*(.006*Math.sin(19*d+lip)-.023*chip);
        worn.set(key(i),[retreat*sn,-drop,-retreat*cs]);
      }
      data.set([s,d,step,-track.w[nearest]*.5],i*4);
      continue;
    }
    let lo=0,hi=slabs.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(slabs[mid][0]<=s)lo=mid+1;
      else hi=mid;
    }
    const start=slabs[lo-1]?.[0],end=slabs[lo]?.[0];
    const phase=end-start<3.6?lo+(s-start)/(end-start):lo+.5;
    data.set([s,dx*cs+dz*sn,phase,track.w[nearest]*(isStair[nearest]?-.5:.5)],i*4);
  }
  // Coincident riser and tread vertices must stay welded at the chipped lip.
  if(worn.size)for(let i=0;i<chunk.n;i++){
    if(aMat.getX(i)!==3)continue;
    const delta=worn.get(key(i));
    if(delta)position.setXYZ(i,position.getX(i)+delta[0]/chunk.sc,position.getY(i)+delta[1]/chunk.sc,position.getZ(i)+delta[2]/chunk.sc);
  }
  return data;
}
