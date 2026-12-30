// Fit each stone to the actual camber at both ends, outside the riding line.
export function addCurbs(THREE, scene, surface, track, material) {
  const [width, height, length] = [.24,.075,.5];
  const positions = [], uv = [], layers = [], tint = [], bake = [];
  function section(s, side, rise) {
    const { position, tangent, width: road } = surface.trackPoint(s);
    const right = new THREE.Vector3(-tangent.z,0,tangent.x).normalize();
    return [[0,-.065],[0,rise-.018],[.017,rise],[width+.07,rise]].map(([offset,y])=>{
      const p = position.clone().addScaledVector(right,side*(road*.5-width+offset));
      p.y = surface.surfaceAt(p.x,p.z).height+y;
      return p;
    });
  }
  function face(a,b,c,d,shade,side) {
    for (const p of side<0?[a,b,c,a,c,d]:[a,d,c,a,c,b]) {
      positions.push(...p.toArray());
      uv.push((p.x+p.y)*310,p.z*310);
      layers.push(3,0,82,0);
      tint.push(shade*.96,shade*.96,shade*.94,1);
      bake.push(.26,.26,.26,.09);
    }
  }
  track.kinds.forEach((kind,k)=>{
    if(kind!=='asphalt')return;
    const end=(track.st[k+1]??track.len)-.02;
    for(const side of [-1,1]) {
      for(let s=track.st[k];s<end-.08;s+=length) {
        const rise=height+.006*Math.sin(s*72);
        const shade=.38+.06*Math.sin(s*41+side);
        const a=section(s,side,rise), b=section(Math.min(s+length-.009,end),side,rise);
        for(let j=0;j<3;j++)face(a[j],b[j],b[j+1],a[j+1],j===0?shade*.6:shade,side);
        face(a[0],a[1],a[2],a[3],shade*.52,side);
        face(b[3],b[2],b[1],b[0],shade*.52,side);
      }
    }
  });
  const geo=new THREE.BufferGeometry();
  for(const [name,data,size] of [['position',positions,3],['aUv',uv,2],['aMat',layers,4],['aTint',tint,4],['aBake',bake,4]])
    geo.setAttribute(name,new THREE.Float32BufferAttribute(data,size));
  geo.setAttribute("aStreet",new THREE.Float32BufferAttribute(new Float32Array(positions.length/3*4),4));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);
  mesh.castShadow=mesh.receiveShadow=true;
  scene.add(mesh);
}
