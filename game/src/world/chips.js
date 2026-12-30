import {TYRE_BEND} from './tyres.js';
// Contact points come from the subdivided surface, including its camber.
export function scatterChips(THREE, pavement, chunk, density, tyres) {
  const {position,normal,aStreet,aMat}=pavement.attributes;
  let seed=89213+chunk.z;
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  const points=[],colors=[],flex=[];
  const origin=new THREE.Vector3(),up=new THREE.Vector3(),right=new THREE.Vector3(),along=new THREE.Vector3();
  function face(a,b,c,tone) {
    for(const p of [a,b,c]){
      points.push(p.x,p.y,p.z);
      flex.push(0);
      colors.push(tone,tone*.88,tone*.73);
    }
  }
  // Blades, curled dry leaves and grit share the same batch and surface normal.
  function tuft(){
    const height=.055+random()*.13;
    const base=origin.clone().addScaledVector(up,-.005);
    const blades=10+Math.floor(random()*4);
    for(let blade=0;blade<blades;blade++){
      const angle=blade*2.39996+random()*.7;
      const outward=right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(along,Math.sin(angle));
      const cross=new THREE.Vector3().crossVectors(up,outward);
      const h=height*(.42+random()*.68);
      const spread=.26+random()*.42;
      const foot=base.clone().addScaledVector(outward,random()*.022);
      const mid=foot.clone().addScaledVector(up,h*.52).addScaledVector(outward,h*spread*.35);
      const tip=foot.clone().addScaledVector(up,h*.74).addScaledVector(outward,h*spread);
      const half=.0018+random()*.0028;
      const a=foot.clone().addScaledVector(cross,-half),b=foot.clone().addScaledVector(cross,half);
      const c=mid.clone().addScaledVector(cross,half*.62),d=mid.clone().addScaledVector(cross,-half*.62);
      const dry=random()<.2;
      const hue=.65+random()*.42;
      for(const p of [a,b,c,a,c,d,d,c,tip,d,c,a,c,b,a,tip,c,d]){
        points.push(p.x,p.y,p.z);
        flex.push(p===tip?h*2.0:p===a||p===b?0:h*.68);
        const value=(p===tip ? .135 : p===a || p===b ? .018 : .072)*hue;
        if(dry)colors.push(value*1.02,value*.76,value*.32);
        else colors.push(value*.50,value*.60,value*.26);
      }
    }
  }
  function dryLeaf(){
    const len=.024+random()*.032;
    const wid=len*(.48+random()*.28);
    const angle=random()*6.28318;
    const fwd=right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(along,Math.sin(angle));
    const side=new THREE.Vector3().crossVectors(up,fwd);
    const curl=.003+random()*.007;
    const base=origin.clone().addScaledVector(up,.0035+random()*.002);
    const stem=base.clone().addScaledVector(fwd,-len*.5).addScaledVector(up,curl*.6);
    const tip=base.clone().addScaledVector(fwd,len*.5).addScaledVector(up,curl);
    const l=base.clone().addScaledVector(side,-wid*.5).addScaledVector(up,curl*.25);
    const r=base.clone().addScaledVector(side,wid*.5).addScaledVector(up,curl*.25);
    const m=base.clone().addScaledVector(up,-curl*.15);
    const t=.11+random()*.11;
    const brown=random()<.4;
    const cr=brown?t*1.05:t*1.32, cg=brown?t*.64:t*.72, cb=brown?t*.28:t*.23;
    for(const [p0,p1,p2,s] of [[stem,l,m,.82],[stem,m,r,1.0],[m,l,tip,.78],[m,tip,r,1.08],[m,l,stem,.65],[r,m,stem,.7],[tip,l,m,.62],[r,tip,m,.72]]){
      for(const p of [p0,p1,p2]){
        points.push(p.x,p.y,p.z);
        flex.push(0);
        colors.push(cr*s,cg*s,cb*s);
      }
    }
  }
  for(let i=0;i<position.count;i++){
    const distance=aStreet.getW(i)-Math.abs(aStreet.getY(i))-(aMat.getX(i)===15?.24:0);
    if(distance<.03 || distance>.58 || normal.getY(i)<.8)continue;
    const pocket=Math.sin(aStreet.getX(i)*3.8+Math.sign(aStreet.getY(i))*4.3);
    const road=aStreet.getX(i);
    const sparse=(road>78 && road<109)||(road>577 && road<622)||road>834;
    const isStairBand=road>442 && road<515;
    if(distance<.52 && random()<(isStairBand?.042:sparse?.028:.014)*(.65+.55*pocket)){
      origin.fromBufferAttribute(position,i);
      up.fromBufferAttribute(normal,i);
      right.set(up.y,-up.x,0).normalize();
      along.crossVectors(up,right);
      dryLeaf();
    }
    if(distance>.38)continue;
    const amount=sparse?1.85:(isStairBand?1.35:.85);
    if(random()>amount*density*(.38-distance)*(.56+.44*pocket))continue;
    origin.fromBufferAttribute(position,i);
    up.fromBufferAttribute(normal,i);
    right.set(up.y,-up.x,0).normalize();
    along.crossVectors(up,right);
    if(distance<.18 && pocket>.20 && random()<(isStairBand?.28:.19))tuft();
    const radius=Math.min(distance*.85,.006+.032*random()**3);
    const angle=random()*6.28, tone=.035+random()*.125, ring=[];
    const apex=origin.clone().addScaledVector(up,radius*(.34+.46*random()));
    const foot=origin.clone().addScaledVector(up,-radius*.6);
    for(let k=0;k<5;k++){
      const phi=angle+1.25664*k;
      ring.push(origin.clone().addScaledVector(right,radius*Math.cos(phi))
        .addScaledVector(along,radius*(.58+.35*random())*Math.sin(phi))
        .addScaledVector(up,radius*(random()*.26-.06)));
    }
    for(let k=0;k<5;k++){
      const a=ring[k],b=ring[(k+1)%5];
      face(apex,a,b,tone*(.8+.24*random()));face(foot,b,a,tone*.45);
    }
  }
  if(!points.length)return null;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  const stone=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.93,emissive:0x100e0a});
  geometry.setAttribute('blade',new THREE.Float32BufferAttribute(flex,1));
  function bend(shader){
    shader.uniforms.uTyres=tyres;
    shader.vertexShader=TYRE_BEND+'attribute float blade;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', 'vec3 transformed=position+(blade>0.?blade*tyreBend(position):vec3(0.));');
  }
  stone.onBeforeCompile=bend;
  const chips=new THREE.Mesh(geometry,stone);
  chips.customDepthMaterial=new THREE.MeshDepthMaterial();
  chips.customDepthMaterial.onBeforeCompile=bend;
  chips.castShadow=chips.receiveShadow=true;
  chips.userData=chunk;
  chips.name='Fragmentos '+chunk.z;
  return chips;
}
