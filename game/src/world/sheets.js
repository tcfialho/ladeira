// Corrugations follow the painted profile: 9 waves on zinc, 7 on dark sheet.
// Use absolute UV phase so adjoining sections of a wall meet at the same height.
const SEGMENTS = 10;
const AMPLITUDE = .023;
const TAU = 2 * Math.PI;

export function buildSheets(THREE, source, chunk, material) {
  const {position,normal,aMat,aUv}=source.attributes;
  const index=source.index.array, count=Math.min(index.length,source.drawRange.count);
  const panels=[];
  let kept=0,vertices=0,indices=0;
  for(let i=0;i<count;){
    const a=index[i], id=aMat.getX(a);
    if((id===9 || id===10) && aMat.getY(a)!==70 && i+5<count && index[i+3]===a && index[i+4]===index[i+2]){
      const b=index[i+1], c=index[i+2], d=index[i+5];
      const u=aUv.getX(a), span=aUv.getX(b)-u;
      // Leave trim, rolled shutters and other rotated mappings intact.
      if(Math.abs(span)>=45 && aUv.getX(d)===u && aUv.getX(c)===u+span &&
         Math.abs(normal.getY(a))<.15 && [b,c,d].every(j=>aMat.getX(j)===id)){
        const cycles=(id===9?9:7)/512;
        const steps=Math.ceil(Math.abs(span)*cycles*SEGMENTS);
        panels.push({a,b,c,d,u,span,cycles,steps});
        vertices+=2*(steps+1);
        indices+=steps*6;
        i+=6;
        continue;
      }
    }
    for(let j=0;j<3;j++)index[kept++]=index[i++];
  }
  if(!panels.length)return null;
  source.setDrawRange(0,kept);
  const g=new THREE.BufferGeometry();
  const positions=new Float32Array(vertices*3), normals=new Float32Array(vertices*3);
  const triangles=new Uint32Array(indices);
  const channels=['aMat','aUv','aBake','aTint'].map(name=>{
    const attr=source.getAttribute(name),size=attr.itemSize;
    const data=new attr.array.constructor(vertices*size);
    g.setAttribute(name,new THREE.BufferAttribute(data,size,attr.normalized));
    return {input:attr.array,data,size,isLight:name==="aBake"};
  });
  const point=i=>new THREE.Vector3().fromBufferAttribute(position,i).multiplyScalar(chunk.sc);
  const p=new THREE.Vector3(),n=new THREE.Vector3();
  let v=0,t=0;
  for(const {a,b,c,d,u,span,cycles,steps} of panels){
    const A=point(a),B=point(b),C=point(c),D=point(d);
    const axis=B.clone().sub(A);
    const frequency=TAU*span*cycles/Math.max(.01,axis.length());
    axis.normalize();
    const face=new THREE.Vector3().fromBufferAttribute(normal,a).normalize();
    for(let j=0;j<=steps;j++){
      const f=j/steps,phase=(u+f*span)*cycles*TAU;
      const wave=Math.sin(phase);
      const rise=AMPLITUDE*wave;
      // The source normal map already includes part of the wave slope.
      n.copy(face).addScaledVector(axis,-.78*AMPLITUDE*frequency*Math.cos(phase)).normalize();
      if(j<steps){
        triangles[t++]=v;triangles[t++]=v+2;triangles[t++]=v+3;
        triangles[t++]=v;triangles[t++]=v+3;triangles[t++]=v+1;
      }
      for(let row=0;row<2;row++){
        p.lerpVectors(row?D:A,row?C:B,f).addScaledVector(face,rise).toArray(positions,v*3);
        n.toArray(normals,v*3);
        const l=row?d:a,r=row?c:b;
        for(const {input,data,size,isLight} of channels)for(let k=0;k<size;k++){
          const value=input[l*size+k]*(1-f)+input[r*size+k]*f;
          const cavity=isLight && k<3 ? 1-.38*Math.max(0,-wave) : 1;
          data[v*size+k]=Math.round(value*cavity);
        }
        v++;
      }
    }
  }
  g.setIndex(new THREE.BufferAttribute(triangles,1));
  g.setAttribute('position',new THREE.BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  g.setAttribute('aStreet',new THREE.BufferAttribute(new Float32Array(vertices*4),4));
  g.computeBoundingSphere();
  const mesh=new THREE.Mesh(g,material);
  mesh.name='Chapas onduladas';
  mesh.position.set(...chunk.o);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData=chunk;
  return mesh;
}
