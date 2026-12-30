import {isPhone} from '../perf/device.js';
const FULL_HD_PIXELS=1920*1080;
const STORAGE_KEY='ladeira.resolution';
const PRESETS=new Map([['1080p',[1920,1080]],['2K',[2560,1440]],['4K',[3840,2160]]]);

export function createResolution(renderer,quality){
  const minimumPixels=isPhone()?0:FULL_HD_PIXELS;
  let mode='auto';
  try{
    const saved=localStorage.getItem(STORAGE_KEY);
    if(PRESETS.has(saved))mode=saved;
  }catch{/* The selection still works in memory when storage is blocked. */}
  function resize(){
    const canvas=renderer.domElement;
    if(mode==='auto'){
      canvas.style.objectFit='';
      const ratio=Math.min(devicePixelRatio||1,{low:1,medium:1.35,high:1.75}[quality]);
      const floor=Math.sqrt(minimumPixels/Math.max(1,innerWidth*innerHeight));
      const scale=Math.max(ratio,floor);
      renderer.setDrawingBufferSize(Math.ceil(innerWidth*scale),Math.ceil(innerHeight*scale),1);
      return;
    }
    const [w,h]=PRESETS.get(mode);
    const portrait=innerHeight>innerWidth;
    canvas.style.objectFit='contain';
    renderer.setDrawingBufferSize(portrait?h:w,portrait?w:h,1);
  }
  return {
    minimumPixels,
    get mode(){return mode;},
    get fixed(){return mode!=='auto';},
    resize,
    select(value){
      mode=PRESETS.has(value)?value:'auto';
      try{localStorage.setItem(STORAGE_KEY,mode);}catch{/* Session only. */}
    }
  };
}
