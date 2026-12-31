// Canvas size. The 3D picture inside it is sized by the lens, which also follows the perf governor.
export function createResolution(renderer,quality){
  const limit={low:1,medium:1.35,high:1.75}[quality];
  return {
    resize(){
      const ratio=Math.min(devicePixelRatio||1,limit);
      renderer.setDrawingBufferSize(Math.ceil(innerWidth*ratio),Math.ceil(innerHeight*ratio),1);
    }
  };
}
