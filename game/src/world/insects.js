// Find opaque, upward-facing areas of real leaves before CPU vertex data is released.
export function collectPerches(g, chunk, texture, list) {
  const {position,normal,aUv}=g.attributes, {width,height,data}=texture.image;
  const indices=g.index.array;
  for(let i=0;i<indices.length;i+=51){
    const a=indices[i], b=indices[i+1], c=indices[i+2];
    if(normal.getY(a)<.52)continue;
    const mean=(attr,axis)=>(attr[axis](a)+attr[axis](b)+attr[axis](c))/3;
    const x=Math.floor(mean(aUv,'getX')*width/16384);
    const y=Math.floor(mean(aUv,'getY')*height/16384);
    if(data[(y*width+x)*4+3]<245)continue;
    list.push({isTree:x<width*.5,
      x:chunk.o[0]+mean(position,'getX')*chunk.sc,
      y:chunk.o[1]+mean(position,'getY')*chunk.sc,
      z:chunk.o[2]+mean(position,'getZ')*chunk.sc,
      nx:normal.getX(a),ny:normal.getY(a),nz:normal.getZ(a),
    });
  }
}

export function createInsects({THREE,scene,camera},perches,travel) {
  // One batch for shield bugs resting on leaves and one for gnats in the lee.
  function batch(name,count) {
    const mesh=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
      new THREE.MeshStandardMaterial({roughness:.76,flatShading:true}),count);
    mesh.name=name;
    mesh.count=0;
    mesh.frustumCulled=false;
    mesh.receiveShadow=true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  }
  const bugs=batch('Percevejos',18), gnats=batch('Mosquitos',36);
  const matrix=new THREE.Matrix4(), pos=new THREE.Vector3(), rot=new THREE.Quaternion();
  const scale=new THREE.Vector3(), up=new THREE.Vector3(0,1,0), normal=new THREE.Vector3(), color=new THREE.Color();
  const nearby=[];
  let cell=-1;
  function part(mesh,x,y,z,hex){
    const i=mesh.count++;
    mesh.setMatrixAt(i,matrix.compose(pos,rot,scale.set(x,y,z)));
    mesh.setColorAt(i,color.setHex(hex));
  }
  return function update(state){
    const eye=camera.position;
    const section=Math.floor(state.distance/5);
    if(section!==cell){
      cell=section;
      nearby.length=0;
      for(const p of perches)if(state.position.distanceToSquared(p)<18*18)nearby.push(p);
    }
    bugs.count=gnats.count=0;
    for(const p of nearby){
      const d=eye.distanceToSquared(p);
      if(d>30)continue;
      const seed=Math.abs(Math.sin(p.x*91.7+p.z*33.9)*372.71)%1;
      const x=p.x-travel.x*.74,z=p.z-travel.y*.74;
      const sway=Math.sin(x*.94+z*.61+p.y*.6), flutter=Math.sin(-x*2.1+z*3.7+p.y*2.4);
      if(d<10 && seed<.18 && bugs.count<18){
        normal.set(p.nx,p.ny,p.nz).normalize();
        rot.setFromUnitVectors(up,normal);
        pos.set(p.x+.068*sway,p.y+.025*flutter+.022*sway,p.z+.041*sway).addScaledVector(normal,.003);
        const size=Math.min(1,(10-d)*.35);
        part(bugs,.006*size,.003*size,.008*size,0x62732e);
        pos.addScaledVector(normal,.0012);
        part(bugs,.001*size,.0023*size,.007*size,0x374121);
        pos.addScaledVector(up.set(0,0,1).applyQuaternion(rot),.006*size);
        up.set(0,1,0);
        part(bugs,.0038*size,.0023*size,.003*size,0x342c18);
      }
      if(seed>.88 && gnats.count<36){
        rot.identity();
        const t=state.time,phase=seed*638;
        for(let j=0;j<3;j++){
          const a=phase+j*2.4;
          pos.set(p.x+.36*Math.sin(t*3.4+a)+.035*sway,
            p.y+.32+.19*Math.sin(t*4.9+a*2)+.017*Math.sin(t*15+a),
            p.z+.32*Math.cos(t*2.7+a)+.05*flutter);
          const size=Math.min(1,(30-d)*.1,Math.max(0,(d-.28)*3));
          part(gnats,.0031*size,.0034*size,.007*size,0x271c10);
          part(gnats,(.007+.004*Math.sin(t*34+a))*size,.001*size,.003*size,0xd7c99e);
        }
      }
    }
    for(const mesh of [bugs,gnats]){
      mesh.visible=mesh.count>0;
      if(mesh.visible)mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
  };
}
