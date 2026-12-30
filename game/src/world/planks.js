// Split the five jump skins along the joints of the nine-board wood scan.
// The narrow bevel stays within the thickness of the original ramp.
const PITCH=1.72/9;
const PHASE=.46;
const BEVEL=.009;
export function buildPlanks(THREE,source,chunk,material){
  const {aStreet:road,aMat,position}=source.attributes;
  const index=source.index.array,limit=Math.min(index.length,source.drawRange.count);
  const channels=['aStreet','aMat','aUv','aTint','aBake'].map(name=>({
    name,attr:source.getAttribute(name),values:[]
  }));
  const points=[],indices=[];
  let kept=0;
  function append(l,r,f,y){
    for(let k=0;k<3;k++){
      const value=position.getComponent(l,k)*(1-f)+position.getComponent(r,k)*f;
      points.push(value*chunk.sc+(k===1?y:0));
    }
    for(const {attr,values} of channels)for(let k=0;k<attr.itemSize;k++){
      values.push(attr.getComponent(l,k)*(1-f)+attr.getComponent(r,k)*f);
    }
  }
  for(let i=0;i<limit;){
    const a=index[i],b=index[i+1],c=index[i+2],d=index[i+5];
    const start=road.getX(a),end=road.getX(c);
    if(aMat.getX(a)!==7 || i+5>=limit || index[i+3]!==a || index[i+4]!==c ||
       end-start<.05 || end-start>.65 || ![a,b,c,d].every(j=>road.getW(j)>1.5)){
      for(let k=0;k<3;k++)index[kept++]=index[i++];
      continue;
    }
    const cuts=[start,end];
    for(let j=Math.floor(start/PITCH+PHASE);j<=Math.ceil(end/PITCH+PHASE);j++){
      const seam=(j-PHASE)*PITCH;
      for(const s of [seam-BEVEL,seam,seam+BEVEL,seam+PITCH*.5]){
        if(s>start+.0001 && s<end-.0001)cuts.push(s);
      }
    }
    cuts.sort((x,y)=>x-y);
    for(const s of cuts){
      const f=(s-start)/(end-start),phase=s/PITCH+PHASE;
      const dist=Math.abs(phase-Math.round(phase))*PITCH;
      const y=.0035*Math.sin(Math.PI*(phase-Math.floor(phase)))-.009*Math.max(0,1-dist/BEVEL);
      const n=points.length/3;
      append(a,d,f,y);
      append(b,c,f,y);
      if(s<end)indices.push(n,n+1,n+3,n,n+3,n+2);
    }
    i+=6;
  }
  if(!points.length)return null;
  source.setDrawRange(0,kept);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  for(const {name,attr,values} of channels)g.setAttribute(name,new THREE.Float32BufferAttribute(values,attr.itemSize));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh=new THREE.Mesh(g,material);
  mesh.name='Tábuas da rampa';
  mesh.position.set(...chunk.o);
  mesh.userData=chunk;
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
