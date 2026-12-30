export async function loadRooms({THREE,assets},dir) {
  const names=['blinds','kiara_interior','lythwood_lounge','lythwood_room'];
  const width=2048,height=1024,stride=width*height*4;
  const data=new Uint8Array(stride*names.length);
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  await Promise.all(names.map(async(name,index)=>{
    const response=await fetch(assets.base+dir+name+'.jpg');
    if(!response.ok) throw new Error('Room '+name+' '+response.status);
    const bitmap=await createImageBitmap(await response.blob(),{resizeWidth:width,resizeHeight:height,resizeQuality:'high'});
    context.drawImage(bitmap,0,0);
    bitmap.close();
    data.set(context.getImageData(0,0,width,height).data,index*stride);
  }));
  const rooms=new THREE.DataArrayTexture(data,width,height,names.length);
  rooms.wrapS=THREE.RepeatWrapping;
  rooms.colorSpace=THREE.SRGBColorSpace;
  rooms.generateMipmaps=true;
  rooms.minFilter=THREE.LinearMipmapLinearFilter;
  rooms.magFilter=THREE.LinearFilter;
  rooms.onUpdate=()=>{rooms.image.data=null;rooms.onUpdate=null;};
  rooms.needsUpdate=true;
  return rooms;
}
