import {cellMesh} from './detail.js';
// Use physical dimensions for the scans on both the coarse and the detailed wall.
const fract = x=>x-Math.floor(x);
const clamp = x=>Math.min(1,Math.max(0,x));
const BRICK_SIZE=3, RENDER_SIZE=1.8;
// Quads of 2.7 cm near the camera, then every 2nd, 5th and 12th vertex.
const CELL=6, STEPS=[1,2,5,12], LIMITS={low:[0,5,12],medium:[2,8,18],high:[5,12,24]};
const settings=[.021,.024,.095];

function sillRunoff(frames,x,y,z,facing){
  let wet=0;
  for(const frame of frames){
    const drop=frame.A.y-y;
    if(drop<0 || drop>1.75 || facing.dot(frame.facing)<.98)continue;
    const dx=x-frame.A.x,dz=z-frame.A.z;
    if(Math.abs(dx*facing.x+dz*facing.z)>.25)continue;
    const u=(dx*frame.across.x+dz*frame.across.z)/frame.width;
    const edge=Math.min(Math.abs(u),Math.abs(frame.width-u));
    const run=Math.exp(-edge*edge/(.003+.012*drop));
    const under=u>=0 && u<=frame.width?Math.exp(-drop*5.):0;
    wet=Math.max(wet,(.60*run+.4*under)*Math.exp(-drop*1.5));
  }
  return wet;
}

export function buildMasonry(THREE, source, chunk, scans, material, track, quality) {
  const {position,normal,aMat}=source.attributes,ix=source.index.array;
  const length=Math.min(ix.length,source.drawRange.count);
  const offset=new THREE.Vector3(...chunk.o);
  const point=i=>new THREE.Vector3().fromBufferAttribute(position,i).multiplyScalar(chunk.sc).add(offset);
  const patches=[],frames=[],doors=[];
  let kept=0,vertices=0,indices=0;
  const samples=[];
  for(let s=Math.max(0,30*chunk.z-6);s<=Math.min(track.len,chunk.z*30+36);s+=1){
    const k=Math.round(s/track.ds);
    samples.push(new THREE.Vector3(track.x[k],track.y[k]-track.ledges.reduce((sum,[at,h])=>sum+(s>=at?h:0),0)+1.45,track.z[k]));
  }
  for(let i=0;i<length;){
    const a=ix[i],b=ix[i+1],c=ix[i+2],d=ix[i+5],id=aMat.getX(a);
    // Door leaves are authored as two stacked quads sharing the same UV run.
    if(id===8 && aMat.getY(a)===20 && source.attributes.aUv.getX(a)===0 &&
       i+11<length && ix[i+3]===a && ix[i+4]===c && aMat.getX(ix[i+6])===8 &&
       point(ix[i+6]).distanceToSquared(point(d))<.0001){
      const A=point(a),across=point(b).sub(A),up=point(ix[i+11]).sub(A);
      const width=across.length(),height=up.length();
      if(width>.7 && width<1.1 && up.y>1.9 && height<2.3 && Math.abs(across.y)<.01){
        const facing=new THREE.Vector3().fromBufferAttribute(normal,a).normalize();
        doors.push({A,across,up,facing,width,height});
      }
    }
    const isWindow=id===14 && aMat.getY(a)>216;
    const isWall=source.attributes.aStreet.getW(a)!==-8 && (id===0 || id===12 || id===2) && aMat.getY(a)===0;
    if((isWall||isWindow) && Math.abs(normal.getY(a))<.01 && i+5<length && ix[i+3]===a && ix[i+4]===c){
      const A=point(a),B=point(b),C=point(c),D=point(d);
      const across=B.clone().sub(A),up=D.clone().sub(A),centre=A.clone().lerp(C,.5);
      const width=across.length(),height=up.length();
      if(width>.22 && height>.2 && width<4 && height<4 && up.y>.98*height &&
         Math.abs(across.y)<.005 && C.distanceTo(B.clone().add(up))<.015 &&
         samples.some(p=>p.distanceToSquared(centre)<13)){
        const facing=new THREE.Vector3().fromBufferAttribute(normal,a).normalize();
        if(isWindow)frames.push({A,across,up,facing,width,height});
        else {
          const spacing=id===2?.042:.027;
          const cols=Math.ceil(width/spacing), rows=Math.ceil(height/spacing);
          patches.push({A,across,up,facing,cols,rows,corners:[a,b,c,d],id});
          vertices+=(cols+1)*(rows+1);indices+=cols*rows*6;
          i+=6;continue;
        }
      }
    }
    for(let k=0;k<3;k++)ix[kept++]=ix[i++];
  }
  source.setDrawRange(0,kept);
  if(!patches.length&&!frames.length&&!doors.length)return null;
  const group=new THREE.Group();
  group.userData=chunk;
  if(doors.length)group.add(windowReveals(THREE,doors,true));
  if(frames.length)group.add(windowReveals(THREE,frames));
  if(!patches.length)return group;
  const g=new THREE.BufferGeometry(),coords=new Float32Array(vertices*3),street=new Float32Array(vertices*4);
  const triangles=new Uint32Array(indices);
  const attributes=['aMat','aTint','aBake','aUv'].map(name=>{
    const src=source.attributes[name],size=src.itemSize;
    const data=new src.array.constructor(vertices*size);
    g.setAttribute(name,new THREE.BufferAttribute(data,size,src.normalized));
    return {input:src.array,data,size};
  });
  const map=scans.scanDetail.image;
  function height(layer,x,y){
    const i=Math.floor(fract(x)*map.width),j=Math.floor(fract(y)*map.height);
    return map.data[4*((layer*map.height+j)*map.width+i)+3]/255;
  }
  let n=0,t=0;
  const sections=[];
  for(const {A,across,up,facing,cols,rows,corners,id} of patches){
    sections.push({start:n,cols,rows,A,across,up});
    const [a,b,c,d]=corners;
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols,v=j/rows;
      const x=A.x+across.x*u+up.x*v,y=A.y+across.y*u+up.y*v,z=A.z+across.z*u+up.z*v;
      const horizontal=x*facing.z-z*facing.x;
      const brick=height(5,horizontal/BRICK_SIZE,-y/BRICK_SIZE);
      const render=height(6,horizontal/RENDER_SIZE,-y/RENDER_SIZE);
      const depth=id===2?Math.max(-1,Math.min(.25,(render-.525)*11))*settings[1]:Math.max(-1,Math.min(.3,(brick-.82)*4))*settings[0];
      const bevel=clamp(Math.min(i,j,cols-i,rows-j));
      coords[3*n]=x+facing.x*depth*bevel;coords[3*n+1]=y;coords[3*n+2]=z+facing.z*depth*bevel;
      street[4*n]=horizontal;street[4*n+1]=-y;street[4*n+2]=sillRunoff(frames,x,y,z,facing);street[4*n+3]=-64;
      for(const {input,data,size} of attributes)for(let k=0;k<size;k++){
        const bottom=input[a*size+k]*(1-u)+input[b*size+k]*u;
        const top=input[d*size+k]*(1-u)+input[c*size+k]*u;
        data[n*size+k]=Math.round(bottom*(1-v)+top*v);
      }
      if(i<cols && j<rows){
        const next=n+cols+1;
        triangles[t++]=n;triangles[t++]=n+1;triangles[t++]=next+1;
        triangles[t++]=n;triangles[t++]=next+1;triangles[t++]=next;
      }
      n++;
    }
  }
  g.setAttribute('position',new THREE.BufferAttribute(coords,3));
  g.setAttribute('aStreet',new THREE.BufferAttribute(street,4));
  g.setIndex(new THREE.BufferAttribute(triangles,1));
  g.computeVertexNormals();
  // All levels share normals, UVs and vertex data. Patch borders are never displaced, so levels meet exactly.
  const cells=new Map();
  for(const section of sections){
    const {A,across,up}=section;
    const key=[A.x+across.x*.5,A.y+up.y*.5,A.z+across.z*.5].map(v=>Math.floor(v/CELL)).join();
    let cell=cells.get(key);
    if(!cell)cells.set(key,cell={sections:[],box:new THREE.Box3()});
    cell.sections.push(section);
    for(const p of [A,A.clone().add(across),A.clone().add(up),A.clone().add(across).add(up)])cell.box.expandByPoint(p);
  }
  const index=[];
  for(const cell of cells.values()){
    cell.box.expandByScalar(.03);
    cell.ranges=STEPS.map(step=>{
      const start=index.length;
      for(const {start:base,cols,rows} of cell.sections){
        for(let y=0;y<rows;y+=step){
          const row=base+y*(cols+1),next=base+Math.min(y+step,rows)*(cols+1);
          for(let x=0;x<cols;x+=step){
            const right=Math.min(x+step,cols);
            index.push(row+x,row+right,next+right,row+x,next+right,next+x);
          }
        }
      }
      return {start,count:index.length-start};
    });
  }
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(index),1));
  for(const attr of [...Object.values(g.attributes),g.index])attr.onUpload(function(){this.array=null;});
  for(const {box,ranges} of cells.values()){
    const mesh=cellMesh(THREE,g,material,box,ranges,LIMITS[quality],2);
    mesh.name='Alvenaria '+chunk.z;
    group.add(mesh);
  }
  return group;
}

function windowReveals(THREE,frames,isDoor=false){
  const frame=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
    color:isDoor?0x46362a:0x5b534c,roughness:.85,metalness:.18,emissive:0x050403
  }),frames.length*4);
  const matrix=new THREE.Matrix4();
  let n=0;
  for(const {A,across,up,facing,width,height} of frames){
    const basis=new THREE.Matrix4().makeBasis(across.clone().normalize(),up.clone().normalize(),facing);
    const add=(u,v,w,h,depth)=>{
      const centre=A.clone().addScaledVector(across,u).addScaledVector(up,v).addScaledVector(facing,depth*.36);
      matrix.copy(basis).scale(new THREE.Vector3(w,h,depth)).setPosition(centre);
      frame.setMatrixAt(n++,matrix);
    };
    add(0,.5,.042,height,settings[2]);add(1,.5,.042,height,settings[2]);
    add(.5,1,width+.058,.045,settings[2]);
    if(isDoor)add(.5,0,width+.064,.04,.13);
    else add(.5,0,width+.115,.054,settings[2]+.075);
  }
  frame.castShadow=frame.receiveShadow=true;
  return frame;
}
