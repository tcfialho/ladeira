import {TYRE_BEND} from './tyres.js';
// Small folded leaves break up the silhouettes of the larger crown cards.
// Grow only from opaque tree clusters in the left half of the foliage atlas.
export function addSprigs(THREE,points,travel,tyres) {
  const vertices=[],colors=[];
  function face(a,b,c,tone) {
    for(const p of [a,b,c]){
      vertices.push(p.x,p.y,p.z);
      colors.push(tone*.46,tone*.64,tone*.26);
    }
  }
  for(const p of points){
    if(!p.isTree)continue;
    const angle=p.z*13+p.y*19;
    const forward=new THREE.Vector3(Math.sin(angle),.33+.28*Math.cos(angle*3),Math.cos(angle));
    const across=new THREE.Vector3(-forward.z,0,forward.x);
    const base=new THREE.Vector3(p.x,p.y,p.z);
    const tip=base.clone().addScaledVector(forward,.39);
    face(base.clone().addScaledVector(across,-.006),tip,base.clone().addScaledVector(across,.006),.034);
    for(let j=0;j<7;j++){
      const root=base.clone().lerp(tip,.19+j*.13);
      const side=j%2?-1:1;
      const end=root.clone().addScaledVector(across,side*(.16-.014*j)).addScaledVector(forward,.09);
      end.y+=.057*Math.sin(angle+j);
      const mid=root.clone().lerp(end,.49);
      mid.y+=.022;
      const light=.054+.012*j+.024*Math.sin(angle*23+j);
      for(const sign of [-1,1]){
        const edge=mid.clone().addScaledVector(forward,.037*sign);
        edge.y-=.018;
        face(root,mid,edge,light);
        face(mid,end,edge,light*1.24);
      }
    }
  }
  if(!vertices.length)return null;
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  const mat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  mat.onBeforeCompile=s=>{
    s.uniforms.uTravel=travel;
    s.uniforms.uTyres=tyres;
    s.vertexShader=TYRE_BEND+'uniform vec2 uTravel;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      vec2 wave=position.xz-uTravel*.74;
      float sway=sin(dot(wave,vec2(.94,.61))+position.y*.6);
      float flutter=sin(dot(wave,vec2(-2.1,3.7))+position.y*2.4);
      vec3 transformed=position+tyreBend(position)+vec3(.068*sway,.025*flutter+.022*sway,.041*sway);`);
  };
  const mesh=new THREE.Mesh(g,mat);
  mesh.name='Brotos';mesh.receiveShadow=true;
  return mesh;
}
