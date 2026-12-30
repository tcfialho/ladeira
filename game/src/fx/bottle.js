// Treads are flat even though surfaceAt gives the average grade for tyre forces.
export function treadHeight(hit) {
  if (hit.surface !== 'stairs') return hit.height;
  return hit.height - .008 + ((hit.stepS % hit.stepRun) / hit.stepRun - 1) * hit.stepRise;
}

export function createBottle({THREE,world}) {
  const mesh=new THREE.Group();
  mesh.name='Garrafa PET';
  const profile=[[0,-.121],[.031,-.12],[.038,-.109],[.036,-.086],[.033,-.081],
    [.036,-.075],[.034,-.067],[.036,-.061],[.036,.046],[.033,.05],[.036,.058],
    [.034,.073],[.016,.094],[.014,.11],[0,.11]];
  function part(geometry,options,y=0) {
    const piece=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial(options));
    piece.position.y=y;piece.castShadow=piece.receiveShadow=true;mesh.add(piece);
  }
  part(new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),16),
    {color:0xafdddf,transparent:true,opacity:.56,roughness:.17,depthWrite:false});
  part(new THREE.CylinderGeometry(.037,.037,.066,16),{color:0x1487b6,roughness:.38});
  part(new THREE.CylinderGeometry(.0375,.0375,.015,16),{color:0xe6f4eb},.016);
  part(new THREE.CylinderGeometry(.016,.016,.022,16),{color:0x1255be},.114);
  const spots=[43.86,186.4,454.3,749.5,829.6];
  let spot,along,lateral,height,vy,velocity,angle,spin,active;
  function update(dt,state) {
    const ahead=spots.find(s=>s>state.distance-8 && s<state.distance+34);
    mesh.visible=ahead!==undefined;
    if(!mesh.visible){spot=undefined;return;}
    if(spot!==ahead){
      spot=along=ahead;
      lateral=world.trackPoint(spot).width*.28*(spot>500?-1:1);
      active=false;height=NaN;angle=vy=velocity=spin=0;
    }
    if(!active && state.phase==='racing' && state.speed>2 && spot-state.distance<3.7 && spot>=state.distance){
      active=true;spin=6.6;velocity=Math.min(2.4,state.speed*.23);vy=.34;
    }
    const count=Math.max(1,Math.ceil(dt*120)),step=dt/count;
    for(let i=0;i<count;i++){
      if(active){
        along+=velocity*step;angle+=spin*step;
        vy-=9.81*step;height+=vy*step;
      }
      const {position:p,tangent:f}=world.trackPoint(along);
      const offset=lateral/Math.hypot(f.x,f.z);
      const x=p.x-f.z*offset,z=p.z+f.x*offset;
      const ground=treadHeight(world.surfaceAt(x,z,p.y));
      const bottom=ground+.039+.084*Math.abs(Math.cos(angle));
      if(!active || !Number.isFinite(height))height=bottom;
      if(height<=bottom && active){
        height=bottom;
        if(vy<0)vy=-vy*.36;
        velocity*=Math.exp(-3*step);
        spin+=(-14*Math.sin(2*(angle-Math.PI/2))-4*spin)*step;
      }
      mesh.position.set(x,height,z);
      mesh.rotation.set(-angle,Math.atan2(-f.x,-f.z),0,'YXZ');
    }
  }
  return {mesh,update,dispose(){for(const p of mesh.children){p.geometry.dispose();p.material.dispose();}}};
}
