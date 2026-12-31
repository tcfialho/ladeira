// The second shadow map: the whole neighbourhood, drawn again only when the rider has moved on. It takes over where the sharp map
// around the bike ends. It costs one read for far pixels, and nothing for near ones.
export function createFarShadow({ THREE, renderer, quality }, dirv, casters, leaves, leafDepth) {
  const half = 80, size = { low: 1024, medium: 1536 }[quality] || 2048, scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 420);
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, depthBuffer: true, generateMipmaps: false }); renderer.initRenderTarget(rt); // the loading screen draws before the first update
  const solid = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.BackSide });
  const add = (m, material) => { const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(m.geometry.attributes)) g.setAttribute(k, a); g.setIndex(m.geometry.index); g.boundingSphere = m.geometry.boundingSphere; const o = new THREE.Mesh(g, material); o.matrixAutoUpdate = false; o.matrix.copy(m.matrix); scene.add(o); };
  for (const m of casters) add(m, solid); for (const m of leaves) add(m, leafDepth);
  const uniforms = { uFar: { value: depth }, uFarM: { value: new THREE.Matrix4() }, uFarOn: { value: 0 } }, at = new THREE.Vector3(1e9, 0, 0), c = new THREE.Vector3(), size2 = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  return { uniforms, update(state) {
    if (at.distanceToSquared(state.position) < 20 * 20) return; at.copy(state.position); c.copy(state.position); if (state.forward) c.addScaledVector(state.forward, half * .55);
    cam.position.copy(c).addScaledVector(dirv, 210); cam.lookAt(c); cam.updateMatrixWorld(); uniforms.uFarM.value.copy(size2).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse); uniforms.uFarOn.value = 1;
    const rt0 = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.autoClear = true; renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(rt0); renderer.autoClear = auto;
  } };
}
