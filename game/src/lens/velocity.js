// A separate depth-tested pass for the moving bicycle and rider. Each draw
// carries its own last model-view-projection, including steering and wheel spin.
export function createVelocityPass({ THREE, renderer, riderRoot }) {
  const scene = new THREE.Scene();
  const current = new THREE.Matrix4();
  const draws = [];
  riderRoot.traverse(source => {
    if (!source.isMesh || source.material.colorWrite === false) return;
    const previous = new THREE.Matrix4();
    const material = new THREE.ShaderMaterial({
      uniforms: { previous: { value: previous } },
      side: source.material.side, toneMapped: false, blending: THREE.NoBlending,
      vertexShader: `
        uniform mat4 previous;
        varying vec4 oldClip, nowClip;
        void main(){
          oldClip = previous * vec4(position,1.);
          nowClip = projectionMatrix * modelViewMatrix * vec4(position,1.);
          gl_Position = nowClip;
        }`,
      fragmentShader: `
        varying vec4 oldClip, nowClip;
        void main(){
          vec2 delta = .5*(nowClip.xy/nowClip.w - oldClip.xy/max(.01,oldClip.w));
          gl_FragColor = vec4(delta,oldClip.w,nowClip.w);
        }`,
    });
    const proxy = new THREE.Mesh(source.geometry, material);
    proxy.matrixAutoUpdate = false;
    scene.add(proxy);
    draws.push({source, proxy, previous});
  });
  return {
    render(camera, target, reset) {
      current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      for(const {source,proxy,previous} of draws){
        proxy.visible = true;
        for(let obj=source;obj;obj=obj.parent) if(!obj.visible){proxy.visible=false;break;}
        proxy.matrix.copy(source.matrixWorld);
        proxy.matrixWorldNeedsUpdate=true;
        if(reset) previous.multiplyMatrices(current,source.matrixWorld);
      }
      renderer.setRenderTarget(target);
      const alpha=renderer.getClearAlpha();
      renderer.setClearAlpha(0);
      renderer.render(scene,camera);
      renderer.setClearAlpha(alpha);
      for(const {source,previous} of draws)previous.multiplyMatrices(current,source.matrixWorld);
    },
    dispose(){ for(const {proxy} of draws)proxy.material.dispose(); },
  };
}
