import {createBottle} from './bottle.js';
// fx: dust, pollen, debris, moving air and audio.
//   const fx = await create(ctx);  fx.update(dt, state) once per frame, before the frame is drawn.
// Optional extras, all safe to ignore:
//   fx.group                    everything drawable, already added to ctx.scene
//   fx.setSceneDepth({texture, width, height} | null)   perspective depth of the opaque scene: softens dust
//                               against walls and props too. Draw fx.group after the opaque pass, in a target
//                               whose depth is NOT that same texture. Without it dust is softened on the ground.
//   fx.lensDust                 0..1, how much dust is hitting the lens now (for the lens module)
//   fx.setDensity(0..1)         scales emission, for an automatic quality governor
//   fx.setAmbient(THREE.Color)  sky radiance on a white surface; or set world.ambient
//   fx.audio                    { setVolume(v), setMuted(b), setBus(name, v), unlock() }
//   fx.prewarm(state, seconds)  fills the air for a frozen frame (done once by itself)
import { surfaceOf, LIMITS } from './surfaces.js';
import { createLight } from './light.js';
import { createDust } from './dust.js';
import { createWalls } from './walls.js';
import { createMotes } from './motes.js';
import { createStones, createLeaves } from './debris.js';
import { createAudio } from './audio.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export async function create(ctx) {
  const { THREE, scene, events } = ctx;
  const limits = LIMITS[ctx.quality] || LIMITS.medium;
  const base = (ctx.assetBase || './assets/').replace(/\/?$/, '/') + 'fx/';
  const loader = new THREE.TextureLoader();
  const load = async (f, srgb, flip) => {
    const t = await loader.loadAsync(base + f);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = flip; t.needsUpdate = true; return t;
  };
  const [a, b, leavesT, stoneT] = await Promise.all([load('dust_a.webp', false, false), load('dust_b.webp', false, false), load('leaves.webp', true, true), load('stone.webp', true, true)]);
  leavesT.anisotropy = 4;

  const air = {
    wind: new THREE.Vector3(0.8, 0, 0.4), gust: 1,
    uniforms: {
      uTime: { value: 0 }, uWindTravel: { value: ctx.world?.airTravel ?? new THREE.Vector2() }, uDrift: { value: new THREE.Vector3() },
      uBike: { value: new THREE.Vector3() }, uBikeDir: { value: new THREE.Vector4(0, 0, 1, 0) },
      uCamVel: { value: new THREE.Vector3() }, uCamSpin: { value: new THREE.Vector3() }, uShutter: { value: 1 / 160 },
    },
  };
  const U = air.uniforms;
  const light = createLight(ctx);
  const walls = createWalls(ctx), dust = createDust(ctx, light, limits, { a, b }, air, walls);
  const motes = createMotes(ctx, light, limits, air);
  const stones = createStones(ctx, limits, { stone: stoneT });
  const leaves = createLeaves(ctx, limits, { leaves: leavesT }, air);
  const group = new THREE.Group(); group.name = 'fx';
  const bottle=createBottle(ctx);
  group.add(bottle.mesh,dust.mesh, motes.mesh, stones.mesh, leaves.mesh);
  scene.add(group);
  const audio = createAudio(ctx, base + 'audio/');

  let density = 1, gustIn = 0.4, lensDust = 0, windDir = 0.5;
  const owed = [0, 0], owedStone = [0, 0];
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), floor = { nx: 0, ny: 1, nz: 0, d: 0, y: 0 };
  const camQ = new THREE.Quaternion(), lastQ = new THREE.Quaternion(), dq = new THREE.Quaternion(), camP = new THREE.Vector3();
  let haveQ = false;

  function floorAt(x, z, y) {
    const h = ctx.world && ctx.world.surfaceAt ? ctx.world.surfaceAt(x, z, y) : null;
    if (h && h.normal) { floor.nx = h.normal.x; floor.ny = h.normal.y; floor.nz = h.normal.z; floor.y = h.height; floor.surface = h.surface; }
    else { floor.nx = 0; floor.ny = 1; floor.nz = 0; floor.y = y; floor.surface = undefined; }
    floor.d = -(floor.nx * x + floor.ny * floor.y + floor.nz * z);
    return floor;
  }
  const P = {}, PLASTER = [0.27, 0.24, 0.195], LIME = [0.32, 0.285, 0.23];
  function puff(x, y, z, vx, vy, vz, s0, s1, life, alpha, albedo, f, drag = 2.6, lift = 0.07, age = 0, blown = 0) {
    P.x = x; P.y = y; P.z = z; P.vx = vx; P.vy = vy; P.vz = vz; P.s0 = s0; P.s1 = s1; P.life = life; P.alpha = alpha; P.albedo = albedo;
    P.nx = f.nx; P.ny = f.ny; P.nz = f.nz; P.d = f.d; P.drag = drag; P.lift = lift; P.blown = blown; dust.emit(P, age);
  }

  function basis(state) {
    const v = state.velocity, s = Math.hypot(v.x, v.y, v.z);
    if (s > 0.3) fwd.set(v.x / s, v.y / s, v.z / s);
    else if (state.quaternion) fwd.set(0, 0, -1).applyQuaternion(state.quaternion);
    right.set(-fwd.z, 0, fwd.x).normalize();
    return s;
  }

  // Tyres. The front wheel is what the rider sees; rear dust matters in slides, crashes and any outside camera.
  function emitWheels(dt, state, age = 0) {
    const v = state.velocity, sp = basis(state), wheels = state.wheels || [];
    for (let i = 0; i < Math.min(2, wheels.length); i++) {
      const w = wheels[i]; if (!w || !w.position) continue;
      if (!w.contact) continue;
      const surf = surfaceOf(w.surface || state.surface), slip = clamp(Math.abs(w.slip || 0), 0, 1);
      const brake = clamp(typeof state.brake === 'object' && state.brake ? (i ? state.brake.rear : state.brake.front) || 0 : state.brake || 0, 0, 1);
      const turn = Math.abs(state.lean || 0) * sp;
      const roll = clamp((sp - 2) / 12, 0, 1.3);
      const force = surf.dust * (roll * 5.5 + slip * clamp(sp / 5, 0, 1.6) * 24 + brake * roll * 6 + clamp(turn, 0, 6) * 1.1) * density;
      const travel=age===0 ? (ctx.world.tracks?.[i].length ?? 0) : 0;
      const grit=travel*surf.grit*(i===0?1.2:.78)*(1+brake+slip)*density;
      owed[i] += force * dt + grit*2.25;
      const px = w.position.x - v.x * age, py = w.position.y - v.y * age, pz = w.position.z - v.z * age;
      let f = null;
      while (owed[i] >= 1) {
        owed[i] -= 1; f = f || floorAt(px, pz, py);
        const back = Math.random() * sp * dt;                 // fill the gap between frames, no beads on a string
        const sgn = Math.random() < 0.5 ? -1 : 1, out = rnd(0.75, 2.35) * (0.8 + slip * 1.8) * sgn;
        const drag = clamp(0.45 + slip * 0.55 + brake * 0.35, 0, 1.15) * rnd(0.4, 1.45);
        const s1 = rnd(0.52, 0.93) * (0.75 + slip * 0.65 + roll * 0.2);
        puff(px - fwd.x * back + right.x * sgn * 0.04, f.y + 0.03, pz - fwd.z * back + right.z * sgn * 0.04,
          v.x * drag + right.x * out, v.y * drag + rnd(0.55, 1.3) * (0.85 + slip), v.z * drag + right.z * out,
          0.07, s1, rnd(0.46, 1.14) * (0.8 + slip * 0.4), clamp(0.24 + slip * 0.28 + brake * 0.08, 0, 0.5) * (0.25 + 0.75 * surf.dust), surf.albedo, f, rnd(1.9, 3.2), rnd(0.02, 0.08), age * rnd(0.7, 1),.2);
      }
      owedStone[i] += grit*2.8 + surf.grit * (roll * 2.2 + slip * sp * 2.0 + brake * roll * 3) * dt * density;
      while (owedStone[i] >= 1) {
        owedStone[i] -= 1; f = f || floorAt(px, pz, py);
        const sgn = Math.random() < 0.5 ? -1 : 1, k = rnd(0.50, 1.16);
        if (age === 0) stones.emit({ scale:rnd(1.25,2.15), x: px + right.x * sgn * 0.03, y: f.y + 0.02, z: pz + right.z * sgn * 0.03, vx: v.x * k + right.x * sgn * rnd(0.3, 2.4), vy: v.y * k + rnd(0.8, 3.1), vz: v.z * k + right.z * sgn * rnd(0.3, 2.4), nx: f.nx, ny: f.ny, nz: f.nz, d: f.d, albedo: surf.albedo });
      }
    }
  }

  function burst(state, power, crash) {
    const v = state.velocity; basis(state);
    const pts = crash ? [state.position] : (state.wheels || []).filter((w) => w && w.position).map((w) => w.position);
    for (const c of pts) {
      const f = floorAt(c.x, c.z, c.y), surf = surfaceOf(f.surface || state.surface);
      const n = crash ? Math.round(30 * (0.6 + 0.4 * surf.dust) * density) : 0;
      for (let i = 0; i < n; i++) {
        const an = Math.random() * 6.283, o = rnd(0.9, 4), k = rnd(0.55, 1.5), lead = rnd(0, 0.8);
        puff(c.x + fwd.x * lead, f.y + 0.05 + fwd.y * lead, c.z + fwd.z * lead, v.x * k + Math.cos(an) * o, v.y * k + rnd(0.5, 1.9), v.z * k + Math.sin(an) * o,
          rnd(0.28, 0.6), rnd(1.0, 2.0), rnd(1.0, 2.4), 0.5 * rnd(0.5, 1.2) * (0.62 + 0.38 * surf.dust), surf.albedo, f, rnd(1.1, 2.2), rnd(0.05, 0.14));
      }
      const m = Math.round((crash ? 22 : 7) * power * surf.grit * density);
      for (let i = 0; i < m; i++) {
        const an = Math.random() * 6.283, o = rnd(0.4, 3), k = rnd(0.5, 1.15);
        stones.emit({ x: c.x, y: f.y + 0.03, z: c.z, vx: v.x * k + Math.cos(an) * o, vy: rnd(0.8, 3.6), vz: v.z * k + Math.sin(an) * o, nx: f.nx, ny: f.ny, nz: f.nz, d: f.d, albedo: surf.albedo });
      }
    }
    lensDust = Math.min(1, lensDust + power * (crash ? 0.6 : 0.18));
  }

  // Landing: the loaded tyre keeps pressing dust out for a third of a second. Each puff is slow and is left behind;
  // it is the stream of new ones that stays in view.
  const thrift = limits === LIMITS.low ? 0.45 : limits === LIMITS.medium ? 0.75 : 1;   // fewer, wider layers where fill rate is short
  let veilT = 0, veilP = 0, veilOwed = 0, veilSide = 1;
  function emitVeil(dt, state) {
    if (veilT <= 0) return; veilT -= dt;
    const w = (state.wheels || [])[0], v = state.velocity; if (!w || !w.position) return;
    const sp = basis(state), f = floorAt(w.position.x, w.position.z, w.position.y), surf = surfaceOf(f.surface || state.surface);
    if (w.position.y - f.y > 0.9) return;                       // bounced back into the air
    const left = clamp(veilT / 0.3, 0, 1); veilOwed += dt * (24 + 110 * veilP) * (0.35 + 0.65 * left) * (0.6 + 0.4 * surf.dust) * density * thrift;
    const wide = (0.4 + 0.45 * veilP) / thrift ** 0.3;
    while (veilOwed >= 1) {
      veilOwed -= 1; veilSide = -veilSide; const sd = veilSide, lead = rnd(0.05, 0.65) * Math.min(1.2, 0.35 + sp * 0.08), off = sd * rnd(0.08, 0.35 + lead * 0.45), k = rnd(0.3, 0.7);
      const x = w.position.x + fwd.x * lead + right.x * off, z = w.position.z + fwd.z * lead + right.z * off, y = f.y - (f.nx * (x - w.position.x) + f.nz * (z - w.position.z)) / Math.max(f.ny, 0.3);
      puff(x, y + 0.04, z, v.x * k + right.x * sd * rnd(0.8, 2.8), v.y * k + rnd(0.05, 0.35), v.z * k + right.z * sd * rnd(0.8, 2.8),
        rnd(0.55, 0.85) * wide, rnd(1.4, 2.2) * wide, rnd(0.35, 0.72), rnd(0.06, 0.12) / thrift ** 0.35 * (0.45 + 0.8 * veilP) * (0.6 + 0.4 * surf.dust), surf.albedo, f, rnd(2.0, 3.2), rnd(0.015, 0.05), 0, 0.5);
    }
  }

  // Shoulder, glove or bar end along a wall: plaster powder and chips burst out at the bar end, on the wall,
  // and are behind the rider within half a second. Never born ahead of the bar.
  let scrapeT = 0, scrapeK = 0, scrapeSide = 0, scrapeOwed = 0, room = null, roomIn = 0;
  const contact = new THREE.Vector3(), wallNormal = new THREE.Vector3();
  let hasContact = false;
  function rub(d) {
    hasContact = !!(d.point && d.normal);
    if (hasContact) {
      contact.copy(d.point);
      wallNormal.copy(d.normal).normalize();
    }
    scrapeT = .22; scrapeK = Math.max(scrapeK * 0.6, clamp((d.impact ?? 2) / 4, 0.3, 1)); scrapeSide = Math.sign(d.side || 0); audio.rub(clamp((d.impact ?? 2) / 5, 0.1, 1), scrapeSide || (room && room.l < room.r ? -1 : 1)); }
  function emitScrape(dt, state) {
    const c = state.scrape; if (c) rub(typeof c === 'object' ? c : { impact: 1 + 4 * c });   // held contact, if the bike reports it
    if (scrapeT <= 0) { scrapeK = 0; return; } scrapeT -= dt;
    const v = state.velocity, sp = basis(state), sd = scrapeSide || (room && room.l < room.r ? -1 : 1), reach = room ? Math.min(sd < 0 ? room.l : room.r, 0.55) : 0.42;
    scrapeOwed += dt * clamp(sp / 8, 0.4, 1.4) * (70 + 80 * scrapeK) * density * thrift; if (scrapeOwed < 1) return;
    const p = state.position, f = floorAt(p.x, p.z, p.y), lat = sd * (reach - 0.05);   // reach is measured, so it already holds the lean
    // Project the moving bar onto the wall plane. Stop when pulling away.
    const gap = hasContact ? wallNormal.dot(p) - wallNormal.dot(contact) : 0;
    if (hasContact && Math.abs(gap) > .8) {
      scrapeOwed = scrapeT = 0;
      return;
    }
    while (scrapeOwed >= 1) {
      scrapeOwed -= 1; const lead = 0.64 + rnd(-0.08, 0.08) - Math.random() * sp * dt, k = rnd(0.62, 0.95), out = sd * rnd(0.3, 2.0);
      let x = p.x + fwd.x * lead + right.x * lat, y = p.y + fwd.y * lead + rnd(.78, .96), z = p.z + fwd.z * lead + right.z * lat;
      if (hasContact) {
        const offset = .034 - wallNormal.x*(x-contact.x) - wallNormal.y*(y-contact.y) - wallNormal.z*(z-contact.z);
        x += wallNormal.x * offset;
        y += wallNormal.y * offset;
        z += wallNormal.z * offset;
      }
      if (Math.random() < .42) {
        // Fine plaster hangs in the moving air after the heavier chips fall.
        puff(x,y,z,v.x*.21-right.x*out*.36,rnd(.08,.48),v.z*.21-right.z*out*.36,
          .08,rnd(.55,.96),rnd(.62,1.18),.44*scrapeK,PLASTER,f,4.4,.04,0,.2);
      }
      puff(x, y, z, v.x * k - right.x * out, v.y * k + rnd(-0.6, 0.5), v.z * k - right.z * out, rnd(.09, .15), rnd(.38, .65), rnd(0.28, 0.48), rnd(.43, .68) * (0.55 + 0.45 * scrapeK), LIME, f, rnd(0.9, 1.7), -0.05, 0, 0.2);
      if (Math.random() < 0.55) stones.emit({ x, y, z, vx: v.x * rnd(0.5, 0.95) - right.x * out * 1.3, vy: v.y * 0.8 + rnd(-0.4, 1.6), vz: v.z * rnd(0.5, 0.95) - right.z * out * 1.3, nx: f.nx, ny: f.ny, nz: f.nz, d: f.d, albedo: PLASTER, scale: .84 });
    }
  }

  // Wind lifting powder off the track ahead: low streaks that cross the riding line.
  function gustWisp(state, age = 0) {
    const w = ctx.world; if (!w || !w.trackPoint) return;
    const s = (state.distance || 0) + rnd(6, 34); if (s > (w.trackLength ?? Infinity)) return;
    const t = w.trackPoint(s), wx = air.wind.x, wz = air.wind.z, wl = Math.hypot(wx, wz) || 1;
    const half = (t.width || 3) * 0.5, tl = Math.hypot(t.tangent.x, t.tangent.z) || 1;
    const lat = rnd(-half, half) * 0.9, x = t.position.x - t.tangent.z / tl * lat, z = t.position.z + t.tangent.x / tl * lat;
    const f0 = floorAt(x, z, t.position.y), surf = surfaceOf(f0.surface);
    if (surf.dust < 0.2) return;
    const n = Math.round(rnd(3, 6) * density), str = clamp(air.gust, 0.5, 2);
    for (let i = 0; i < n; i++) {
      const b = i / n * 1.4, xx = x - wx / wl * b, zz = z - wz / wl * b, f = floorAt(xx, zz, f0.y);
      if (Math.abs(f.y - f0.y) > 0.6) continue;
      puff(xx + rnd(-.15, .15), f.y + 0.04, zz + rnd(-.15, .15), wx * 0.75 + rnd(-.2, .2), rnd(0.05, 0.32), wz * 0.75 + rnd(-.2, .2),
        rnd(0.22, 0.40), rnd(0.85, 1.6), rnd(1.4, 3.0), rnd(0.10, 0.19) * str * (0.3 + 0.7 * surf.dust), surf.albedo, f, 1.8, rnd(0.015, 0.05), age, 1);
    }
  }

  // A squall: rare, short, from one side, only where that side is open. Lifts powder and dry leaves across the line ahead.
  let squallIn = rnd(1.5, 3.5), squallT = 0, squallSide = 1, squallOwed = 0, squallLeaf = 0;
  function squall(dt, state) {
    air.squall = (air.squall || 0) + ((squallT > 0 ? 1 : 0) - (air.squall || 0)) * Math.min(1, dt * (squallT > 0 ? 6 : 1.6));
    if (squallT <= 0) {
      squallIn -= dt; if (squallIn > 0) return;
      if (!room || Math.max(room.l, room.r) < 2.1 || state.speed < 3) { squallIn = 0.4; return; }
      squallSide = room.r > room.l ? 1 : room.l > room.r ? -1 : Math.random() < 0.5 ? 1 : -1; squallT = rnd(0.8, 1.3); squallIn = rnd(6, 11); squallLeaf = 0;
    }
    squallT -= dt; const w = ctx.world; if (!w || !w.trackPoint) return;
    const v = state.velocity, dist = state.distance || 0, blow = rnd(3.5, 6);
    squallOwed += dt * 42 * density * thrift; squallLeaf += dt * (3 + limits.leaves * 0.19);
    while (squallOwed >= 1 || squallLeaf >= 1) {
      const s = dist + (state.speed || 0) * 0.35 + rnd(2, 10); if (s > (w.trackLength ?? Infinity)) { squallOwed = squallLeaf = 0; return; }
      const t = w.trackPoint(s), tl = Math.hypot(t.tangent.x, t.tangent.z) || 1, rx = -t.tangent.z / tl, rz = t.tangent.x / tl, lat = squallSide * ((t.width || 3) * 0.5 - rnd(0, 0.8)), x = t.position.x + rx * lat, z = t.position.z + rz * lat, f = floorAt(x, z, t.position.y + 0.3), surf = surfaceOf(f.surface);
      const vx = -rx * squallSide * blow, vz = -rz * squallSide * blow;
      if (squallOwed >= 1) { squallOwed -= 1; puff(x, f.y + 0.06, z, vx, rnd(0.12, 0.55), vz, rnd(0.32, 0.5), rnd(1.1, 1.9), rnd(0.7, 1.3), rnd(0.10, 0.20) * (0.55 + 0.45 * surf.dust), surf.albedo, f, rnd(0.9, 1.6), rnd(0.015, 0.05), 0, 0.5); }
      if (squallLeaf >= 1) { squallLeaf -= 1; leaves.blow(x, f.y + rnd(0.1, 0.9), z, vx * rnd(0.6, 1), rnd(0.4, 1.8), vz * rnd(0.6, 1), f, dist); }
    }
  }

  function tyreScrape({ point, normal, speed, impact, side }) {
    if (!last || !point || !normal) return;
    const strength = clamp(impact/5,.18,1);
    const slide = last.velocity.dot(normal);
    const tx = last.velocity.x - normal.x*slide, tz = last.velocity.z - normal.z*slide;
    const f = floorAt(point.x, point.z, point.y);
    const count = Math.round((6+strength*13)*density*thrift);
    audio.rub(strength,side);
    for (let i=0;i<count;i++) {
      const drift = rnd(.08,.46), kick = rnd(.28,1.42)*(.7+strength);
      const x = point.x+normal.x*.043, z = point.z+normal.z*.043;
      const y = Math.max(f.y+.026,point.y+rnd(-.06,.04));
      const vx = tx*drift+normal.x*kick, vz = tz*drift+normal.z*kick;
      const lift = rnd(.28,1.44)*(.68+strength);
      puff(x,y,z,vx,lift,vz,.065,rnd(.22,.50),rnd(.36,.82),
        (.12+.18*strength)*clamp(speed/7,.45,1),PLASTER,f,3.8,-.12,0,.2);
      if(i%2===0) stones.emit({x,y,z,vx,vy:lift*1.65,vz,nx:f.nx,ny:f.ny,nz:f.nz,d:f.d,albedo:PLASTER,scale:.8});
    }
  }

  const listen = [];
  const on = (n, fn) => { if (events) { events.addEventListener(n, fn); listen.push([n, fn]); } };
  let last = null;
  const detail = (e) => (e.detail || e);
  const norm = (i) => clamp(Math.abs(i ?? 3) / 7, 0.06, 1.4);   // impact arrives in m/s; 7 is a hard landing
  // a soft touch-down only breathes, a drop fills the frame
  on('land', (e) => { const p = norm(detail(e).impact); if (last) burst(last, p, false); const i = clamp((Math.abs(detail(e).impact ?? 3) - 1.5) / 6, 0, 1); veilP = 0.10 + 0.9 * i * i * (3 - 2 * i); veilT = 0.12 + 0.26 * veilP; audio.land(p, last); });
  on('crash', (e) => { const p = Math.max(0.6, norm(detail(e).impact)); if (last) burst(last, p, true); audio.crash(p, last); });
  on('tyreScrape', (e) => tyreScrape(detail(e)));
  on('scrape', (e) => rub(detail(e)));
  on('step', (e) => audio.step(detail(e)));
  on('jump', () => audio.jump(last));
  on('finish', () => audio.finish());

  function moveAir(dt, state) {
    U.uTime.value += dt; const t = U.uTime.value;
    windDir += (Math.sin(t * 0.07) * 0.5 + 0.5 - windDir) * dt * 0.2;
    const gust = 0.85 + 0.45 * Math.sin(t * 0.61) * Math.sin(t * 0.23 + 1.3) + 0.55 * Math.max(0, Math.sin(t * 0.37 + 0.6)) ** 6;
    air.gust = gust;
    const g = 1.35 * gust; air.wind.set(Math.cos(windDir * 2.2) * g, 0, Math.sin(windDir * 2.2) * g);
    U.uWindTravel.value.x += air.wind.x * dt; U.uWindTravel.value.y += air.wind.z * dt;
    U.uDrift.value.x += air.wind.x * 0.55 * dt; U.uDrift.value.z += air.wind.z * 0.55 * dt; U.uDrift.value.y -= 0.035 * dt;
    if (!state) return;
    const sp = basis(state);
    ctx.camera.updateMatrixWorld(); ctx.camera.matrixWorld.decompose(camP, camQ, right.clone());
    U.uBike.value.copy(camP); U.uBikeDir.value.set(fwd.x, fwd.y, fwd.z, clamp(sp / 9, 0, 1) * 0.42);
    U.uCamVel.value.copy(state.velocity);
    if (haveQ && dt > 1e-4) {
      dq.copy(camQ).multiply(lastQ.invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const k = Math.min(2 / dt, 200); U.uCamSpin.value.set(dq.x * k, dq.y * k, dq.z * k).clampLength(0, 6);
    }
    lastQ.copy(camQ); haveQ = true;
  }

  function prewarm(state, seconds = 2.5) {
    const n = Math.ceil(seconds / 0.05), moving = Object.assign({}, state);
    for (let i = 0; i < n; i++) {
      const age = (n - i) * 0.05;
      if (age < 1.2) state.phase !== 'menu' && emitWheels(0.05, moving, age);
      if (i % 7 === 0) gustWisp(state, age);
    }
    leaves.reset(); leaves.update(0, state); dust.flush();
  }

  let warm = false;
  function update(dt, state) {
    dt = clamp(dt || 0, 0, 0.1); last = state;
    bottle.update(dt,state);
    light.update(dt);
    if (!warm) { warm = true; U.uTime.value = 5; moveAir(0, state); prewarm(state); }
    if (dt === 0) { moveAir(0, state); dust.flush(); return; }
    moveAir(dt, state);
    const active = state.phase === 'racing' || state.phase === 'crashed' || state.phase === 'finished';
    if (active) emitWheels(dt, state);
    emitVeil(dt, state);
    roomIn -= dt; if ((roomIn <= 0 || scrapeT > 0) && state.position) { roomIn = 0.066; basis(state); const p = state.position; room = walls.sides(p.x, p.y + 1, p.z, right.x, right.z); }
    emitScrape(dt, state); if (state.phase === 'racing') squall(dt, state); else air.squall = 0;
    gustIn -= dt * clamp(air.gust, 0.4, 2);
    if (gustIn <= 0) { gustIn = rnd(0.7, 1.6); gustWisp(state); }
    stones.update(dt); leaves.update(dt, state); dust.flush();
    lensDust *= Math.exp(-dt * 0.7);
    audio.update(dt, state, air, room);
  }

  return {
    update, group, prewarm, audio, gust() { squallIn = 0; },
    get lensDust() { return lensDust; },
    setSceneDepth: dust.setSceneDepth, setAmbient: light.setAmbient, setMoteGain: motes.setGain,
    setDensity(d) { density = clamp(d, 0, 1); motes.mesh.geometry.instanceCount = Math.round(limits.motes * (0.3 + 0.7 * density)); },
    dispose() {
      for (const [n, f] of listen) events.removeEventListener(n, f);
      scene.remove(group); [dust, motes, stones, leaves, bottle, audio].forEach((m) => m.dispose()); [a, b, leavesT, stoneT].forEach((t) => t.dispose());
    },
  };
}
