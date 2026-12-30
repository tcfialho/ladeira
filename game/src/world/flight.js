import {flockFlight} from './roosts.js';
// A small flock gliding across the hillside and a distant flight over the bay.
export function createFlight({THREE,scene},roosts){
  const birds=6, vertices=new Float32Array((birds*5+9+30)*9);
  const geometry=new THREE.BufferGeometry();
  const positions=new THREE.BufferAttribute(vertices,3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0x343d43,side:THREE.DoubleSide}));
  mesh.name='Aves e avião'; mesh.frustumCulled=false; scene.add(mesh);
  let i,x,y,z;
  function triangle(...points){
    for(let j=0;j<9;j+=3){
      vertices[i++]=x+points[j]; vertices[i++]=y+points[j+1]; vertices[i++]=z+points[j+2];
    }
  }
  const launch=flockFlight(roosts,triangle);
  return state=>{
    i=0;
    const t=state.time;
    mesh.position.copy(state.position);
    for(let b=0;b<birds;b++){
      const a=t+b*1.8;
      x=(t*8+58)%210-105+b*3.1;
      y=5+Math.sin(a*.75)*1.2+b*.78;
      z=-48-b*2.6+Math.sin(a*.52)*4;
      const flap=.16+.38*Math.sin(a*19)*Math.max(0,Math.cos(a*1.7));
      triangle(-.39,.03,-.08,.31,0,0,-.39,.08,.08);
      for(const side of [-1,1]){
        const h=flap+side*.16*Math.sin(a);
        triangle(-.2,0,0,.15,0,0,.04,h*.55,side*.42);
        triangle(-.2,0,0,.04,h*.55,side*.42,-.28,h,side*.87);
      }
    }
    x=720-((t+5)*40)%3400;y=95+.018*x;z=-620;
    triangle(-17,0,0,-12,2,0,16,1,0);
    triangle(-17,0,0,16,1,0,10,-1.6,0);
    triangle(10,1,0,16,1,0,16,6,0);
    for(const s of [-1,1]){
      triangle(-5,0,0,2,0,0,7,2,17*s);
      triangle(-5,0,0,7,2,17*s,5,2,17*s);
      triangle(10,1,0,15,1,0,16,2,6*s);
    }
    x=y=z=0;
    launch(state);
    geometry.setDrawRange(0,i/3);
    positions.needsUpdate=true;
  };
}
