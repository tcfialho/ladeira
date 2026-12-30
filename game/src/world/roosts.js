// Locate the ends of real branches, away from windows and ground cover.
export function findRoosts(surface,perches){
  const trees=perches.filter(p=>p.isTree),roosts=[];
  for(const s of [19,50,229,354,572,745]){
    const {position:p,tangent:f}=surface.trackPoint(s);
    let best=null,cost=Infinity;
    for(const point of trees){
      const dx=point.x-p.x,dy=point.y-p.y,dz=point.z-p.z;
      const side=dx*(-f.z)+dz*f.x;
      const along=dx*f.x+dz*f.z;
      if(dy<1.3||dy>4.8||Math.abs(side)<1.1||Math.abs(side)>4.8||Math.abs(along)>7)continue;
      const score=Math.abs(along)+Math.abs(dy-2.2)+Math.abs(Math.abs(side)-2.5);
      if(score>=cost)continue;
      cost=score;
      const sign=Math.sign(side),length=Math.hypot(f.x,f.z);
      best={s:s+along,x:point.x,y:point.y,z:point.z,
        dx:sign*f.z/length,dz:-sign*f.x/length,fx:f.x/length,fz:f.z/length};
    }
    if(best)roosts.push(best);
  }
  return roosts;
}

// Wings fold on the upstroke. Stagger the launches and turn down the street.
export function flockFlight(roosts,triangle){
  let active=null,started=0,previous=-Infinity;
  return state=>{
    const s=state.distance, now=state.time;
    if(state.phase!=='racing'||s<previous-4||s>previous+6){
      active=null;
      previous=s;
      return;
    }
    if(state.speed>3)for(const tree of roosts){
      const trigger=tree.s-11;
      if(previous<trigger && s>=trigger){active=tree;started=now;break;}
    }
    previous=s;
    if(!active || now-started>3.8)return;
    const a=active;
    const count=3+Math.floor(a.s)%3;
    for(let b=0;b<count;b++){
      const t=now-started-b*.093;
      if(t<0)break;
      const arc=1-Math.exp(-t*1.18);
      const cross=(5.8+b*.58)*arc+.13*b;
      const ahead=(5.4+b*.44)*t-.8*arc;
      const x=a.x+a.dx*cross+a.fx*ahead-state.position.x;
      const y=a.y+.11*b+.33*Math.sin(t*4+b*.7)+t*(.9+b*.38)+.40*arc-state.position.y;
      const z=a.z+a.dz*cross+a.fz*ahead-state.position.z;
      const angle=Math.atan2(a.dx*(1-arc)+a.fx,a.dz*(1-arc)+a.fz);
      const u=Math.sin(angle),v=Math.cos(angle);
      const beat=Math.sin(t*(37+b)+b)*(.52+.48*Math.cos(t*6));
      const scale=.86+.09*b;
      function face(...points){
        for(let i=0;i<9;i+=3){
          const along=points[i]*scale,side=points[i+2]*scale;
          points[i]=x+along*u+side*v;
          points[i+1]=y+points[i+1]*scale;
          points[i+2]=z+along*v-side*u;
        }
        triangle(...points);
      }
      face(-.16,.045,-.037,.14,0,0,-.16,.045,.037);
      face(-.105,0,0,.1,.044,0,.13,-.024,0);
      for(const sign of [-1,1]){
        const bend=.045+.082*beat+sign*.028*(1-arc);
        const span=sign*(.238-.055*Math.abs(beat));
        face(-.072,0,0,.084,0,0,.035,bend,.115*sign);
        face(-.072,0,0,.035,bend,.115*sign,-.081,bend+.095*beat,span);
      }
    }
  };
}
