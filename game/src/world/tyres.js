// Keep the last contact while the blades spring back. A jump never extends a trail.
export function createTracks(THREE) {
  const tracks=[0,1].map(()=>({
    head:new THREE.Vector4(0,0,0,0), tail:new THREE.Vector4(0,0,0,0),
    previous:new THREE.Vector3(), touching:false, length:0
  }));
  const rider=new THREE.Vector4(), motion=new THREE.Vector4();
  const uniform={value:[...tracks.flatMap(t=>[t.head,t.tail]),rider,motion]};
  function update(dt,state){
    const {position:p,velocity:v}=state;
    const speed=Math.hypot(v.x,v.z);
    const pressure=state.crashed?0:THREE.MathUtils.smoothstep(speed,4.5,13);
    rider.set(p.x,p.y,p.z,pressure);
    motion.set(v.x,v.y,v.z,Math.max(1,speed));
    for(let i=0;i<2;i++){
      const track=tracks[i], wheel=state.wheels?.[i];
      const {head,tail,previous}=track;
      track.length=0;
      if(!wheel?.contact || state.crashed || state.speed<.6 || dt<=0){
        head.w*=Math.exp(-9*dt);
        track.touching=false;
        continue;
      }
      const p=wheel.position;
      previous.set(head.x,head.y,head.z);
      const step=p.distanceTo(previous);
      if(!track.touching || step>Math.max(.5,state.speed*dt*2)){
        previous.copy(p);
        tail.set(p.x,p.y,p.z,0);
      }else{
        track.length=step;
        const follow=1-Math.exp(-dt*7);
        tail.x+=(previous.x-tail.x)*follow;
        tail.y+=(previous.y-tail.y)*follow;
        tail.z+=(previous.z-tail.z)*follow;
      }
      head.set(p.x,p.y,p.z,Math.min(1,state.speed/8));
      track.touching=true;
    }
  }
  return {uniform,tracks,update};
}

export const TYRE_BEND = `
uniform vec4 uTyres[6];
vec3 press(vec3 point, vec4 wheel, vec3 trail){
  vec3 d=point-wheel.xyz;
  if(wheel.w<.005 || dot(d,d)>25.)return vec3(0.);
  vec3 axis=wheel.xyz-trail;
  float lengthSq=max(dot(axis,axis),.0001);
  float behind=clamp(-dot(d,axis)/lengthSq,0.,1.);
  vec3 delta=d+axis*behind;
  float height=1.-smoothstep(.48,1.04,abs(delta.y));
  float strength=(1.-smoothstep(.10,1.02,length(delta.xz)))*height*wheel.w;
  vec2 forward=axis.xz*inversesqrt(lengthSq);
  vec2 away=delta.xz/max(.15,length(delta.xz));
  return vec3(away.x*.25+forward.x*.19,-.18,away.y*.25+forward.y*.19)*strength*(1.-.74*behind);
}
vec3 tyreBend(vec3 p){
  // A short bow wave followed by suction and a damped rebound.
  vec3 offset=p-uTyres[4].xyz;
  if(dot(offset,offset)>100.)return vec3(0.);
  vec3 direction=uTyres[5].xyz/uTyres[5].w;
  float behind=-dot(offset.xz,direction.xz);
  vec3 across=offset+behind*direction;
  float radius=length(across.xz);
  float age=behind/uTyres[5].w;
  float strength=uTyres[4].w*(1.-smoothstep(.55,2.7,radius))
    *(1.-smoothstep(.86,1.82,abs(across.y)))*smoothstep(-.17,.04,age)
    *(1.-smoothstep(.24,.63,age));
  vec3 wake=direction*.24*cos(age*9.)+vec3(across.x,0.,across.z)*(.12*cos(age*15.+.8));
  wake.y-=.065*cos(age*12.);
  vec3 a=press(p,uTyres[0],uTyres[1].xyz);
  vec3 b=press(p,uTyres[2],uTyres[3].xyz);
  return (dot(a,a)>dot(b,b)?a:b)+strength*wake;
}`;
