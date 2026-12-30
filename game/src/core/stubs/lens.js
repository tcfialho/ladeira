// Plain render with a light handheld feel. The real lens module replaces it.
export async function create({ THREE, scene, camera, renderer }) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  return {
    render(dt, state) {
      camera.fov = 78 + Math.min(state.speed, 22) * 0.6; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    },
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); },
  };
}
