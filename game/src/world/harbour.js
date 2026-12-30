// Side elevation for the distant shipping lane, baked once, including the wake.
export function makeTanker(THREE){
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=192;
  const ctx=canvas.getContext('2d');
  function rect(color,x,y,w,h){
    ctx.fillStyle=color;ctx.fillRect(x,y,w,h);
  }
  function polygon(color,...xy){
    ctx.fillStyle=color;ctx.beginPath();
    for(let i=0;i<xy.length;i+=2)ctx.lineTo(xy[i],xy[i+1]);
    ctx.closePath();ctx.fill();
  }
  polygon('#b5e3e68c',0,126,370,116,752,119,352,133,0,153,152,132);
  polygon('#103b5380',298,119,721,118,686,136,349,141);
  polygon('#222d37',281,81,674,81,751,70,733,107,703,122,307,122,282,106);
  polygon('#a73f27',285,105,734,103,703,122,307,122);
  polygon('#d77743',286,81,677,79,748,70,742,78,680,86,286,87);
  rect('#ebe7d5',316,40,50,41);rect('#849197',316,40,12,41);
  rect('#faf3da',311,33,61,11);rect('#203847',314,36,56,5);
  rect('#273743',294,40,14,41);rect('#b13822',294,44,14,12);
  rect('#c6cbc5',337,7,3,29);rect('#323638',330,13,19,2);
  for(let x=337;x<364;x+=10)for(let y=49;y<74;y+=9)rect('#445061',x,y,5,4);
  for(let x=389;x<670;x+=42){
    rect('#7f4a33',x,72,26,9);rect('#d39266',x,70,26,3);
    rect('#30333b',x+12,65,4,9);
  }
  for(const x of [405,534,658,719]){
    rect('#3d3730',x,48,3,33);rect('#f0c892',x,48,1,33);
    polygon('#57514b',x,50,x+33,69,x+29,69,x,54);
  }
  for(let j=0;j<170;j++){
    const x=(j*177.13)%737;
    rect('#b3d5d75a',x,119+Math.sin(j*14)*((748-x)*.026+3),5+j%14,1.7);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  return map;
}
