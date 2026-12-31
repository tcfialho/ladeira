// CC0 material scans from Poly Haven. Store roughness alongside tangent-space XY.
export async function loadScans({THREE, assets, renderer, quality}, dir) {
  const names = ['cracked_concrete','asphalt_floor','concrete_floor_01','plastered_wall','forest_floor','brick_terracota','reboco_descascado','weathered_planks'];
  // Half the side is a quarter of the memory, which is what a phone runs out of first.
  const size = quality==='high' ? 2048 : 1024, stride = size*size*4;
  const color = new Uint8Array(stride*names.length), detail = new Uint8Array(color.length);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d',{willReadFrequently:true});
  async function pixels(name) {
    const response = await fetch(assets.base+dir+name+'_2k.jpg');
    if(!response.ok) throw new Error('Material '+name+' '+response.status);
    const bitmap = await createImageBitmap(await response.blob(),{colorSpaceConversion:'none'});
    context.drawImage(bitmap,0,0,size,size);
    bitmap.close();
    return context.getImageData(0,0,size,size).data;
  }
  await Promise.all(names.map(async (name,i)=>{
    const offset = i*stride;
    color.set(await pixels(name+'_diff'),offset);
    detail.set(await pixels(name+'_nor_gl'),offset);
    const roughness = await pixels(name+'_rough');
    if(name!=='plastered_wall'){
      const height=await pixels(name+'_disp');
      for(let j=0;j<stride;j+=4)detail[offset+j+3]=height[j];
    }
    for(let j=0;j<stride;j+=4) detail[offset+j+2]=roughness[j];
  }));
  function array(data,srgb) {
    const t = new THREE.DataArrayTexture(data,size,size,names.length);
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.minFilter=THREE.LinearMipmapLinearFilter;
    t.magFilter=THREE.LinearFilter;
    t.generateMipmaps=true;
    t.anisotropy=Math.min(quality==='low'?8:16,renderer.capabilities.getMaxAnisotropy());
    t.onUpdate=()=>{t.image.data=null;t.onUpdate=null;};
    t.needsUpdate=true;
    return t;
  }
  return {scanColor:array(color,true),scanDetail:array(detail,false)};
}
