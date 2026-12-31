// Level of detail for the finely cut walls and slabs. A chunk is split into cells a few metres long that
// share one set of vertices, so whatever is behind the camera is culled and each cell picks its own density.
// ranges: [{start, count}] in the shared index, finest first. limits: distance in metres at which each
// coarser one takes over. shadow: which one casts.
export function cellMesh(THREE, shared, material, box, ranges, limits, shadow) {
  const g = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(shared.attributes)) g.setAttribute(name, attribute);
  g.setIndex(shared.index);
  g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  const use = (r) => g.setDrawRange(r.start, r.count);
  use(ranges[0]);
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;
  // Also called for the depth pre-pass, which must draw exactly the same triangles.
  mesh.userData.selectDetail = (camera) => {
    const d = box.distanceToPoint(camera.position);
    let k = 0; while (k < limits.length && d >= limits[k]) k++;
    use(ranges[k]);
  };
  mesh.onBeforeRender = (_renderer, _scene, camera) => mesh.userData.selectDetail(camera);
  mesh.onBeforeShadow = () => use(ranges[shadow]);
  return mesh;
}
