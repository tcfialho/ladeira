import {asphaltCrown} from './relief.js';
import {scatterChips} from './chips.js';
// Split only rideable concrete and asphalt. Keep the original authored position
// at the ends of the slabs, so stairs and ramps retain their collision profile.
const clamp = x => Math.max(0, Math.min(1, x));
const fract = x => x - Math.floor(x);
const [fractureDepth, jointDepth, aggregate]=[.022,.017,.007];
const density=.105,patchDepth=.003;

export function buildPavement(THREE, source, chunk, scans, material, track, tyres, isFluid) {
  const patches=track.rel.patches.filter(p=>Math.abs(p[0]-chunk.z*30-15)<20);
  const attrs = source.attributes, street = attrs.aStreet, layer = attrs.aMat;
  const triangles = source.index.array, selected = [];
  let kept = 0;
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i], b=triangles[i+1], c=triangles[i+2], id=layer.getX(a);
    if((id===3 || id===15) && street.getW(a)>0 && street.getW(b)>0 && street.getW(c)>0){
      selected.push(a,b,c);
    }else{
      triangles[kept++]=a; triangles[kept++]=b; triangles[kept++]=c;
    }
  }
  if(!selected.length)return null;
  source.setDrawRange(0,kept);
  const splits=6, row=splits+1, count=selected.length/3;
  const capacity=count*row*(row+1)/2;
  const g=new THREE.BufferGeometry();
  const vertices=new Float32Array(capacity*3);
  const indices=new Uint32Array(count*3*splits*splits);
  const channels=['aUv','aMat','aTint','aBake','aStreet'].map(name=>{
    const input=attrs[name], size=input.itemSize;
    const data=new input.array.constructor(capacity*size);
    g.setAttribute(name,new THREE.BufferAttribute(data,size,input.normalized));
    return {values:input.array,data,size,buffer:g.getAttribute(name)};
  });
  const heights=scans.scanDetail.image, colors=scans.scanColor.image.data;
  const px=heights.width;
  const point=i=>new THREE.Vector3().fromBufferAttribute(attrs.position,i).multiplyScalar(chunk.sc).add(offset);
  const offset=new THREE.Vector3(...chunk.o);
  let vertex=0,index=0;
  const shared=new Map();
  function sample(a,b,c,u,v,w,A,B,C){
    // Adjacent faces reuse the identical edge samples and averaged normals.
    let key=-1;
    if(!u || !v || !w){
      let l=a,r=b,q=v;
      if(!u){l=b;r=c;q=w;}else if(!v){l=a;r=c;q=w;}
      if(q===0 || q===splits)key=q===0?l:r;
      else key=65536+(Math.min(l,r)*65536+Math.max(l,r))*row+(l<r?q:splits-q);
      const existing=shared.get(key);
      if(existing!==undefined)return existing;
      shared.set(key,vertex);
    }
    const x=(u*A.x+v*B.x+w*C.x)/splits, y=(u*A.y+v*B.y+w*C.y)/splits, z=(u*A.z+v*B.z+w*C.z)/splits;
    for(const {values,data,size} of channels){
      for(let k=0;k<size;k++)data[vertex*size+k]=(u*values[a*size+k]+v*values[b*size+k]+w*values[c*size+k])/splits;
    }
    const road=g.attributes.aStreet, asphalt=layer.getX(a)===15;
    const scale=asphalt?2.65:3.4;
    const tx=Math.floor(fract((.96*x-.28*z)/scale)*px), ty=Math.floor(fract((.28*x+.96*z)/scale)*px);
    const addr=((asphalt?px*px:0)+ty*px+tx)*4;
    const height=heights.data[addr+3]/255, tone=colors[addr+1]/255;
    const chip=clamp((.355-tone)*5.5);
    const phase=road.getZ(vertex), lateral=road.getY(vertex);
    const d=Math.abs(fract(phase+.5+.002*Math.sin(lateral*13)+.006*(height-.5))-.5)*2.6;
    const groove=clamp(1-d/(.035+.03*chip));
    const margin=road.getW(vertex)-Math.abs(lateral)-(asphalt?.24:0);
    const lip=clamp(1-Math.abs(margin-.075)/.095);
    let repair=0;
    for(const [center,side,width,length] of patches){
      const ds=road.getX(vertex)-center;
      if(Math.abs(ds)>length+.1)continue;
      const edge=Math.max(Math.abs(ds)-length,Math.abs(lateral-side)-width)+.023*Math.sin(road.getX(vertex)*7+lateral*9)+.042*(height-.45);
      repair=Math.max(repair,clamp(.5-edge*18));
    }
    g.attributes.aMat.setW(vertex,Math.round(254*repair));
    const relief=patchDepth*repair+(height-.46)*aggregate*2.4 - (asphalt?0:chip*fractureDepth+groove*jointDepth);
    vertices[vertex*3]=x;
    vertices[vertex*3+1]=y+(asphalt?asphaltCrown(road.getX(vertex),lateral,track):0)+relief*(asphalt?.86:1)-lip*lip*(.005+.012*chip);
    vertices[vertex*3+2]=z;
    return vertex++;
  }
  const coarse=isFluid?new Uint32Array(count*12):null;
  let cursor=0;
  const grid=new Uint32Array(row*row);
  for(let n=0;n<selected.length;n+=3){
    const a=selected[n],b=selected[n+1],c=selected[n+2];
    const A=point(a), B=point(b), C=point(c);
    for(let i=0;i<=splits;i++)for(let j=0;j<=splits-i;j++){
      grid[i*row+j]=sample(a,b,c,splits-i-j,i,j,A,B,C);
    }
    if(isFluid){
      // Reuse every third vertex for distant slabs and their shadow proxy.
      const step=splits/2;
      for(let i=0;i<splits;i+=step)for(let j=0;j<splits-i;j+=step){
        const p=i*row+j;
        coarse[cursor++]=grid[p];coarse[cursor++]=grid[p+step*row];coarse[cursor++]=grid[p+step];
        if(i+j+step<splits){
          coarse[cursor++]=grid[p+step];coarse[cursor++]=grid[p+step*row];coarse[cursor++]=grid[p+step*row+step];
        }
      }
    }
    for(let i=0;i<splits;i++)for(let j=0;j<splits-i;j++){
      const p=i*row+j;
      indices[index++]=grid[p];indices[index++]=grid[p+row];indices[index++]=grid[p+1];
      if(i+j+1<splits){
        indices[index++]=grid[p+1];indices[index++]=grid[p+row];indices[index++]=grid[p+row+1];
      }
    }
  }
  g.setAttribute('position',new THREE.BufferAttribute(vertices.subarray(0,vertex*3),3));
  for(const {data,size,buffer} of channels){
    buffer.array=data.subarray(0,vertex*size);buffer.count=vertex;
  }
  g.setIndex(new THREE.BufferAttribute(indices,1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  if(isFluid){
    const combined=new Uint32Array(indices.length+coarse.length);
    combined.set(indices);combined.set(coarse,indices.length);
    g.setIndex(new THREE.BufferAttribute(combined,1));
    g.computeBoundingBox();
  }
  for(const attribute of [...Object.values(g.attributes),g.index])attribute.onUpload(function(){this.array=null;});
  const mesh=new THREE.Mesh(g,material);
  if(isFluid){
    const full=indices.length,proxy=coarse.length;
    mesh.onBeforeShadow=()=>g.setDrawRange(full,proxy);
    mesh.onBeforeRender=(_renderer,_scene,camera)=>{
      if(g.boundingBox.distanceToPoint(camera.position)>10)g.setDrawRange(full,proxy);
      else g.setDrawRange(0,full);
    };
  }
  mesh.name='Pavimento '+chunk.z;
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData=chunk;
  const chips=scatterChips(THREE,g,chunk,density,tyres);
  if(chips)mesh.add(chips);
  return mesh;
}
