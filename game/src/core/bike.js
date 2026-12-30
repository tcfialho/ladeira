import * as THREE from 'three';

// Bike + rider as one sprung chassis on two wheels. Fixed 120 Hz steps.
// `pos` is the point midway between the axles at full suspension extension. Bike forward is -Z.
const G = 9.81, STEP = 1 / 120, TAU = Math.PI * 2;
export const WHEEL_R = 0.35, HALF_BASE = 0.62;
const MASS = 94, INERTIA = 15, TRAVEL = 0.18, SAG = 0.045;
const K = (MASS * G) / 2 / SAG, C_BUMP = 620, C_REBOUND = 980, K_STOP = K * 5;
const GRIP = { concrete: 0.98, asphalt: 0.92, dirt: 0.72, wood: 0.86, metal: 0.62, stairs: 0.84 };
const ROLL = { concrete: 0.012, asphalt: 0.014, dirt: 0.035, wood: 0.014, metal: 0.01, stairs: 0.05 };
const GEARS = [
  null,
  { torque: 460, topSpeed: 9.0 },
  { torque: 400, topSpeed: 10.2 },
  { torque: 345, topSpeed: 11.4 },
  { torque: 300, topSpeed: 12.8 },
  { torque: 260, topSpeed: 14.2 },
  { torque: 225, topSpeed: 15.8 },
  { torque: 195, topSpeed: 17.5 },
];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// How far the wheel rides above the line through the stair noses, `x` metres (horizontal) past a nose of a flight with treads `run` and risers `rise`.
export function stairLift(x, run, rise) {
  x -= Math.floor(x / run) * run;
  return Math.max(Math.sqrt(WHEEL_R * WHEEL_R - Math.min(x * x, 0.12)), WHEEL_R - rise) + (rise * x) / run - WHEEL_R;
}

export const TRICKS = {
  flip: { name: 'Mortal pra trás', time: 1.02, points: 900 },
  whip: { name: 'Tailwhip', time: 0.72, points: 600 },
  bar: { name: 'Barspin', time: 0.52, points: 400 },
  nohands: { name: 'Sem as mãos', time: 0.62, points: 300 },
};

class Grid {
  constructor(colliders, size = 5) {
    this.size = size; this.map = new Map(); this.stamp = 0;
    this.items = colliders.map((c) => {
      const inv = c.quaternion.clone().invert(), a = new THREE.Vector3(), e = [0, 0];
      for (let i = 0; i < 3; i++) { a.set(0, 0, 0).setComponent(i, c.halfSize.getComponent(i)).applyQuaternion(c.quaternion); e[0] += Math.abs(a.x); e[1] += Math.abs(a.z); }
      return { c: c.center, h: c.halfSize, q: c.quaternion, inv, ex: e[0], ez: e[1], seen: 0, near: -1 };
    });
    for (const it of this.items)
      for (let x = Math.floor((it.c.x - it.ex - 1) / size); x <= Math.floor((it.c.x + it.ex + 1) / size); x++)
        for (let z = Math.floor((it.c.z - it.ez - 1) / size); z <= Math.floor((it.c.z + it.ez + 1) / size); z++) {
          const k = x * 73856093 ^ z * 19349663; if (!this.map.has(k)) this.map.set(k, []); this.map.get(k).push(it);
        }
  }
  // how much sky a point sees past the obstacles, 0..1; a few rays per call, averaged by the caller
  sky(p, dirs) {
    const near = new Set(); for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (const it of this.map.get((Math.floor(p.x / this.size) + x) * 73856093 ^ (Math.floor(p.z / this.size) + z) * 19349663) || []) near.add(it);
    const o = new THREE.Vector3(), d = new THREE.Vector3(); let open = 0;
    for (const dir of dirs) { let hit = false; for (const it of near) {
      o.copy(p).sub(it.c).applyQuaternion(it.inv); d.copy(dir).applyQuaternion(it.inv); let t0 = 0, t1 = 40;
      for (const k of ['x', 'y', 'z']) { const v = Math.abs(d[k]) < 1e-6 ? 1e-6 : d[k], a = (-it.h[k] - o[k]) / v, b = (it.h[k] - o[k]) / v; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
      if (t0 <= t1) { hit = true; break; } } if (!hit) open++; }
    return open / dirs.length;
  }
  at(p) { return this.map.get(Math.floor(p.x / this.size) * 73856093 ^ Math.floor(p.z / this.size) * 19349663) || []; }
}

export class Bike {
  constructor(world, events) {
    this.world = world; this.events = events; this.grid = new Grid(world.colliders || []);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.accel = new THREE.Vector3();
    this.quat = new THREE.Quaternion(); this.fwd = new THREE.Vector3(0, 0, -1); this.up = new THREE.Vector3(0, 1, 0);
    this.wheels = ['front', 'rear'].map((id) => ({ id, position: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), contact: false, slip: 0, surface: 'concrete', load: 0, comp: 0, compVel: 0, spin: 0, bump: 0, ground: null, gx: 0, gz: 0, step: null }));
    this.tune = { grip: 1, accel: 1, jump: 1, air: 1, tough: 1 }; this.help = 1; // 2 forgives more: see tough() and land()
    this.tyrePoint = new THREE.Vector3(); this.tyreLocal = new THREE.Vector3(); this.tyreNormal = new THREE.Vector3();
    this.acc = 0; this.reset(world.spawn.position, world.spawn.tangent);
  }
  emit(type, detail) { this.events.dispatchEvent(new CustomEvent(type, { detail })); }
  reset(p, t, speed = 0) {
    this.yaw = Math.atan2(-t.x, -t.z); this.pitch = Math.asin(clamp(t.y, -1, 1)); this.pitchVel = 0; this.lean = 0; this.leanVel = 0; this.steer = 0;
    this.pos.copy(p); this.pos.y += WHEEL_R + SAG * -1; this.vel.copy(t).multiplyScalar(speed);
    this.grounded = true; this.airTime = 0; this.lastAir = 0; this.preload = 0; this.jumpBuffer = 0; this.brakePressure = 0; this.manual = 0; this.manualTime = 0; this.crashed = false; this.crashTime = 0;
    this.trick = null; this.flipAngle = 0; this.boosting = false; this.skid = 0; this.gForce = 1; this.chatter = 0; this.prevVy = 0; this.airStartY = p.y; this.tumble = 0; this.tumbleDir = 1; this.coyote = 0; this.yawRate = 0; this.weight = 0; this.knock = 0; this.scrapeWait = 0; this.onStairs = 0; this.gear = 4; this.shiftDelay = 0; for (const w of this.wheels) { w.rubWait = 0; w.bump = 0; w.ground = null; w.step = null; }
    this.orient();
  }
  shiftGear(delta, automatic = false) {
    this.shiftDelay = automatic ? .4 : 5;
    const next = clamp(this.gear + Math.trunc(delta), 1, 7);
    if (next === this.gear) return this.gear;
    this.gear = next;
    this.emit('gear', { gear: this.gear });
    return this.gear;
  }
  orient() {
    const e = Bike.e || (Bike.e = new THREE.Euler(0, 0, 0, 'YXZ'));
    e.set(this.pitch + this.manual * 0.42 + this.flipAngle, this.yaw, -this.lean); this.quat.setFromEuler(e);
    this.fwd.set(0, 0, -1).applyQuaternion(this.quat); this.up.set(0, 1, 0).applyQuaternion(this.quat);
  }
  get speed() { return this.vel.length(); }
  update(dt, input) {
    if (input.tapJump && !this.crashed) this.preload = Math.max(.12, this.preload);
    this.acc = Math.min(this.acc + dt, 0.12);
    this.ov = (this.ov || new THREE.Vector3()).copy(this.vel); let t = 0;
    while (this.acc >= STEP) { this.step(STEP, input); this.acc -= STEP; t += STEP; }
    if (t > 0) this.accel.copy(this.vel).sub(this.ov).divideScalar(t);
    this.orient();
  }
  get tough() { return this.tune.tough * (this.help > 1 ? 1.6 : 1); }
  startTrick(kind) {
    if (this.grounded || this.trick || this.crashed || this.airTime < 0.06) return false;
    this.trick = { kind, t: 0, done: false }; return true;
  }
  step(dt, input) {
    if (this.crashed) { this.crashStep(dt); return; }
    this.shield = Math.max(0, (this.shield || 0) - dt);
    const { vel, pos, wheels } = this, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), hx = -sy, hz = -cy; // horizontal heading
    let fx = 0, fy = -MASS * G, fz = 0, torque = 0, load = 0, nx = 0, ny = 0, nz = 0, mu = 0, roll = 0, impact = 0, contacts = 0;
    for (let i = 0; i < 2; i++) {
      const w = wheels[i], s = i ? -1 : 1, off = s * HALF_BASE;
      const ax = pos.x + hx * cp * off, ay = pos.y + sp * off, az = pos.z + hz * cp * off;
      w.rubWait -= dt;
      const g = this.world.surfaceAt(ax, az, ay + 0.6), n = g.normal;
      let ground = g.height;
      const stairs = g.surface === 'stairs';
      if (stairs) {
        const run = g.stepRun || 0.32, rise = g.stepRise || (run * Math.hypot(n.x, n.z)) / Math.max(n.y, 0.5), at = g.stepS ?? ax * hx + az * hz, id = Math.floor(at / run);
        ground += stairLift(at, run, rise); if (w.step !== null && id !== w.step && w.contact) this.emit('step', { wheel: i, speed: Math.hypot(vel.x, vel.z), rise }); w.step = id;
      } else w.step = null;
      // what the tyre feels: the ground's own ups and downs once the broad slope is taken out
      if (w.ground !== null) { const d = ground - w.ground + (n.x * (ax - w.gx) + n.z * (az - w.gz)) / Math.max(n.y, 0.35); w.bump = clamp(w.bump + clamp(d, -0.06, 0.06), -0.1, 0.1) * (1 - dt * 9); }
      w.ground = ground; w.gx = ax; w.gz = az;
      const c = (ground - (ay - WHEEL_R)) * Math.max(n.y, 0.35);
      const va = vel.x * n.x + (vel.y + this.pitchVel * off * cp) * n.y + vel.z * n.z;
      w.contact = c > 0 && !(i === 0 && this.manual > 0.3); w.surface = g.surface; w.normal.copy(n); w.compVel = -va; w.load = 0;
      if (w.contact) {
        const f = Math.max(0, K * Math.min(c, TRAVEL) + (c > TRAVEL ? K_STOP * (c - TRAVEL) : 0) - va * (va < 0 ? C_BUMP : C_REBOUND));
        impact = Math.max(impact, -va); w.load = f; load += f; contacts++;
        fx += f * n.x; fy += f * n.y; fz += f * n.z; torque += f * off * n.y;
        nx += n.x; ny += n.y; nz += n.z; mu += GRIP[g.surface] ?? 0.85; roll += ROLL[g.surface] ?? 0.015;
      }
      w.comp += (clamp(w.contact ? c : 0, 0, TRAVEL * 1.05) - w.comp) * Math.min(1, dt * 60);
      w.position.set(ax, ay - WHEEL_R + w.comp, az);
    }
    const wasAir = !this.grounded; this.grounded = contacts > 0;
    if (this.grounded) this.coyote = 0.1; else this.coyote -= dt;
    if (this.grounded && wasAir) { this.land(impact, nx / contacts, ny / contacts, nz / contacts); if (this.crashed) return; }
    if (!this.grounded) { if (!wasAir) this.airStartY = pos.y; this.airTime += dt; } else this.airTime = 0;

    // Build lever pressure over a short squeeze, release faster than application.
    const rate = input.brake > this.brakePressure ? 15 : 32;
    this.brakePressure += (input.brake - this.brakePressure) * -Math.expm1(-rate * dt);
    // --- rider intent
    const sIn = clamp(input.steer, -1, 1), speed = Math.hypot(vel.x, vel.z);
    const onStairs = this.grounded && (wheels[0].surface === 'stairs' || wheels[1].surface === 'stairs'); this.onStairs += ((onStairs ? 1 : 0) - this.onStairs) * Math.min(1, dt * 8);
    this.weight += ((onStairs && input.pitch < -0.25 ? 1 : 0) - this.weight) * Math.min(1, dt * 7); this.knock *= 1 - dt * 7; this.scrapeWait -= dt;
    const leanMax = 0.86 * Math.min(1, 0.3 + speed / 9) * (1 - 0.2 * this.onStairs);
    const leanTarget = sIn * leanMax * (this.grounded ? 1 : 0.35);
    this.leanVel += ((leanTarget - this.lean) * 90 - this.leanVel * 17) * dt; this.lean += this.leanVel * dt;
    const maxTurn = (speed * Math.tan(0.62)) / (HALF_BASE * 2);
    const wanted = clamp(G * Math.tan(this.lean) * 1.12 / Math.max(speed, 2.2), -maxTurn, maxTurn);
    this.steer += (Math.atan2(wanted * HALF_BASE * 2, Math.max(speed, 1)) * 1.6 - this.steer) * Math.min(1, dt * 12);

    if (this.grounded) {
      nx /= contacts; ny /= contacts; nz /= contacts; mu = (mu / contacts) * this.tune.grip; roll /= contacts;
      if (onStairs) { roll *= 1 - 0.45 * this.weight; roll += 0.0035 * speed; mu *= 1 - 0.2 * input.brake * (1 - this.weight); } // weight back: rolls easier, brakes better
      // heading projected on the ground
      const d = hx * nx + hz * nz; let tx = hx - nx * d, ty = -ny * d, tz = hz - nz * d; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      const vLong = vel.x * tx + vel.y * ty + vel.z * tz, vLat = vel.x * bx + vel.y * by + vel.z * bz;
      const brake = input.assisted ? this.brakePressure : input.brake;
      const drift = speed > 4 && (input.assisted
        ? brake > .85 && Math.abs(sIn) > .8
        : brake > .2 && Math.abs(sIn) > .35);
      const max = mu * Math.max(load, 0);
      // yaw follows the lean; a locked rear wheel swings the tail out
      this.yawRate += ((wanted + (drift ? sIn * 0.85 : 0)) - this.yawRate) * Math.min(1, dt * 11); this.yaw -= this.yawRate * dt;
      const want = -vLat * MASS * 14, latMax = max * (drift ? 0.72 : 1.12), lat = clamp(want, -latMax, latMax);
      const slide = clamp((Math.abs(want) - latMax) / (latMax + 1), 0, 1);
      this.skid += ((drift ? clamp(Math.abs(vLat) / 2.5, 0.25, 1) : slide * 0.6 + (brake > 0.85 && speed > 5 ? 0.3 : 0)) - this.skid) * Math.min(1, dt * 10);
      wheels[1].slip = this.skid; wheels[0].slip = this.skid * 0.35;
      let lon = -Math.sign(vLong) * roll * load - (drift ? 0.3 : 0.62 + 0.26 * this.onStairs) * brake * max * clamp(vLong, -1, 1);
      const gr = GEARS[this.gear] || GEARS[4];
      this.pedaling = brake < 0.1 && speed < gr.topSpeed && this.manual < 0.1 && input.go;
      if (this.pedaling) lon += Math.min(gr.torque, (640 * (gr.torque / 300)) / Math.max(vLong, 1)) * this.tune.accel * clamp((gr.topSpeed - speed) / 3, 0, 1);
      if (this.boosting) lon += 330 * clamp((21 - speed) / 4, 0, 1);
      fx += tx * lon + bx * lat; fy += ty * lon + by * lat; fz += tz * lon + bz * lat;
      if (this.skid > 0.45 && !this.skidding) this.emit('skid', {}); this.skidding = this.skid > 0.3;
      // manual: pull the stick back; balance runs out
      const wantManual = !onStairs && !(this.help > 1 && this.manualTime > 4.5) && input.pitch < -0.6 && speed > 3 && brake < 0.3 && !input.jump;
      this.manual += ((wantManual ? 1 + this.manualTime * 0.11 : 0) - this.manual) * Math.min(1, dt * (wantManual ? 4.5 : 9));
      if (this.manual > 0.3) { this.manualTime += dt; torque += K * 0.012 * HALF_BASE; if (this.manualTime > 5.5 && this.help < 2) this.crash(3, 'manual'); } else this.manualTime = 0;
      // pitch follows the slope under the wheels through the springs; extra damping keeps it calm
      torque -= this.pitchVel * 70;
      if (contacts === 1 && this.manual > 0.3) { const slope = Math.asin(clamp(ty, -1, 1)); torque = (slope - this.pitch) * 1400 - this.pitchVel * 190; }
      this.chatter = onStairs ? Math.min(1, speed / 9) * (1 - 0.3 * this.weight) : 0;
    } else {
      this.skid *= 1 - dt * 6; this.chatter = 0; wheels[0].slip = wheels[1].slip = 0; this.pedaling = false; this.skidding = false;
      this.yawRate += (sIn * 0.55 * this.tune.air - this.yawRate) * Math.min(1, dt * 5); this.yaw -= this.yawRate * dt;
      vel.x += -hz * sIn * 1.6 * dt; vel.z += hx * sIn * 1.6 * dt; // small air correction
      const path = Math.atan2(vel.y, Math.max(speed, 2)) * 0.62 + input.pitch * -0.3; // nose follows the arc
      torque = ((clamp(path, -0.9, 0.7) - this.pitch) * 26 - this.pitchVel * 8) * INERTIA;
      this.manual *= 1 - dt * 6;
      if (this.trick && !this.trick.done) {
        const T = TRICKS[this.trick.kind]; this.trick.t += (dt / T.time) * this.tune.air;
        if (this.trick.t >= 1) { this.trick.done = true; this.trick.t = 0; const k = this.trick.kind; this.landTricks = [...(this.landTricks || []), k]; this.emit('trick', { kind: k, name: T.name, points: T.points }); this.trick = null; }
      }
      this.flipAngle = this.trick?.kind === 'flip' ? TAU * ease(this.trick.t) : 0;
    }

    // --- jump: hold to load the suspension, release to pop
    if (input.jump) {
      this.jumpBuffer = 0;
      this.preload = Math.min(1, this.preload + dt * 3.2);
    } else if (this.preload > 0) {
      // A release just before tyre contact survives a short gap in the stairs.
      if (this.coyote > 0) {
        const power = input.assisted ? Math.max(.28, this.preload) : this.preload;
        const p = (2.0 + 2.3 * power) * this.tune.jump;
        vel.x += nx * p * .3; vel.z += nz * p * .3; vel.y += p; this.pitchVel += .7;
        this.coyote = 0; this.emit('jump', { power });
        this.preload = this.jumpBuffer = 0;
      } else {
        this.jumpBuffer += dt;
        if (!input.assisted || this.jumpBuffer >= .11) this.preload = this.jumpBuffer = 0;
      }
    }
    // --- integrate
    const drag = 0.29 * vel.length(); fx -= vel.x * drag; fy -= vel.y * drag; fz -= vel.z * drag;
    vel.x += (fx / MASS) * dt; vel.y += (fy / MASS) * dt; vel.z += (fz / MASS) * dt;
    this.pitchVel = clamp(this.pitchVel + (torque / INERTIA) * dt, -9, 9); this.pitch = clamp(this.pitch + this.pitchVel * dt, -1.35, 1.35);
    pos.addScaledVector(vel, dt);
    this.gForce += (load / (MASS * G) - this.gForce) * Math.min(1, dt * 18);
    for (const w of wheels) w.spin += ((w.contact ? speed : Math.max(speed * 0.9, 0)) / WHEEL_R) * dt;
    this.collide(input);
  }
  land(impact, nx, ny, nz) {
    const air = this.airTime, up = ny * Math.cos(this.pitch) , tricks = this.landTricks || []; this.landTricks = [];
    this.lastAir = air;
    if (this.trick && this.trick.t > 0.12 && this.trick.t < 0.86) {
      if (this.help < 2 || this.trick.kind === 'flip') { this.crash(impact, 'trick'); return; }
      this.trick = null; this.vel.multiplyScalar(.85); // feet back on in time: no points, some speed lost
    }
    if (this.trick) { const k = this.trick.kind; if (this.trick.t >= 0.86) { tricks.push(k); this.emit('trick', { kind: k, name: TRICKS[k].name, points: TRICKS[k].points }); } this.trick = null; this.flipAngle = 0; }
    // sideways landing
    const side = Math.abs(-Math.cos(this.yaw) * this.vel.x + Math.sin(this.yaw) * this.vel.z);
    if (impact > 14 * this.tough || up < 0.25 || side > 7 * (this.help > 1 ? 1.35 : 1)) { this.crash(impact, 'landing'); return; }
    if (air > 0.12) this.emit('land', { impact, air, tricks, clean: impact < 5 && side < 1.6, drop: this.airStartY - this.pos.y });
  }
  // Test tyre contact before the chassis impulse removes normal velocity.
  // Sample the leading, trailing and lower tread, never the centre of the rider.
  tyreScrapes(speed) {
    if (speed < 2) return;
    const p = this.tyrePoint, local = this.tyreLocal, normal = this.tyreNormal;
    for (const wheel of this.wheels) {
      if (wheel.rubWait > 0) continue;
      const heading = this.yaw - (wheel.id === 'front' ? this.steer : 0);
      const dx = -Math.sin(heading), dz = -Math.cos(heading);
      const hub = wheel.position;
      // Compare in each wall's local frame. The tyre is 70 mm wide.
      for (const box of this.grid.at(hub)) {
        local.copy(hub).sub(box.c).applyQuaternion(box.inv);
        if (Math.abs(local.x) > box.h.x + WHEEL_R || Math.abs(local.z) > box.h.z + WHEEL_R) continue;
        for (const offset of [.315, -.315, .21, -.21, 0]) {
          p.set(hub.x + dx*offset, hub.y + WHEEL_R - Math.sqrt(Math.max(0,.315**2-offset**2)), hub.z + dz*offset);
          local.copy(p).sub(box.c).applyQuaternion(box.inv);
          if (Math.abs(local.y) > box.h.y) continue;
          normal.set(local.x-clamp(local.x,-box.h.x,box.h.x),0,local.z-clamp(local.z,-box.h.z,box.h.z));
          const distance = normal.length();
          if (distance > .035 || distance < .00001) continue;
          normal.divideScalar(distance).applyQuaternion(box.q);
          const impact = -this.vel.dot(normal);
          if (impact < .65) continue;
          this.emit('tyreScrape', {
            wheel: wheel.id, speed, impact, point: p.clone().addScaledVector(normal,-distance),
            normal: normal.clone(), side: normal.x*Math.cos(this.yaw)-normal.z*Math.sin(this.yaw)>0 ? -1 : 1,
          });
          wheel.rubWait = .14;
          break;
        }
        if (wheel.rubWait > 0) break;
      }
    }
  }
  collide() {
    this.nearWait = (this.nearWait || 0) - STEP;
    const p = Bike.p || (Bike.p = new THREE.Vector3()), l = Bike.l || (Bike.l = new THREE.Vector3()), n = Bike.n || (Bike.n = new THREE.Vector3()), { vel, pos } = this;
    const speed = this.speed;
    this.tyreScrapes(speed);
    for (let k = 0; k < 2; k++) {
      const r = k ? 0.27 : 0.36;
      if (k) p.copy(this.wheels[0].position).addScaledVector(this.up, 0.42); else p.copy(pos).addScaledVector(this.up, 0.75);
      for (const it of this.grid.at(p)) {
        l.copy(p).sub(it.c).applyQuaternion(it.inv);
        const qx = clamp(l.x, -it.h.x, it.h.x), qy = clamp(l.y, -it.h.y, it.h.y), qz = clamp(l.z, -it.h.z, it.h.z);
        n.set(l.x - qx, l.y - qy, l.z - qz); let d = n.length();
        if (!k && d < 0.62 && speed > 7 && Math.abs(n.y) < 0.3 && this.near !== it && this.nearWait <= 0) { this.near = it; this.nearWait = 2.5; const side = n.applyQuaternion(it.q).dot(p.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))) > 0 ? -1 : 1; this.emit('nearmiss', { distance: d - r, side }); p.copy(pos).addScaledVector(this.up, 0.75); n.set(l.x - qx, l.y - qy, l.z - qz); }
        if (d >= r) continue;
        if (d < 1e-5) { // centre is inside: leave by the shallowest face
          const a = it.h.x - Math.abs(l.x), b = it.h.y - Math.abs(l.y), c = it.h.z - Math.abs(l.z);
          if (a <= b && a <= c) n.set(Math.sign(l.x) || 1, 0, 0); else if (c <= b) n.set(0, 0, Math.sign(l.z) || 1); else n.set(0, Math.sign(l.y) || 1, 0); d = -Math.min(a, b, c);
        } else n.divideScalar(d);
        n.applyQuaternion(it.q); const vn = vel.dot(n);
        pos.addScaledVector(n, r - d); p.addScaledVector(n, r - d);
        if (vn >= 0) continue;
        const graze = -vn < speed * 0.5; // shallower than 30 degrees: the bar or shoulder rubs along the wall, never a fall
        if (n.y < 0.7 && !graze && -vn > 6.6 * this.tough) { this.crash(-vn, 'wall', n); return; }
        vel.addScaledVector(n, -vn * 1.12);
        if (n.y < 0.7) { // glance off: turn along the wall and lose some speed
          vel.multiplyScalar(1 - Math.min(0.35, -vn * (graze ? 0.022 : 0.05))); const dir = Math.atan2(-vel.x, -vel.z); let dy = dir - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.yaw += clamp(dy, -0.5, 0.5) * 0.25;
          const side = n.x * Math.cos(this.yaw) - n.z * Math.sin(this.yaw) > 0 ? -1 : 1; this.knock = clamp(this.knock + side * Math.min(0.5, -vn * 0.14), -1, 1);
          if (speed > 2 && (-vn > 1.2 || this.scrapeWait <= 0)) { if (this.scrapeWait <= 0.12) { this.scrapeWait = 0.24; this.emit('scrape', { impact: Math.max(-vn, 0.6), side, speed, normal: n.clone(), point: p.clone().addScaledVector(n, -r) }); } }
        }
      }
    }
  }
  crash(impact, reason, n) {
    if (this.crashed || (this.shield > 0 && reason !== 'trick')) return;
    this.crashed = true; this.crashTime = 0; this.trick = null; this.landTricks = []; this.manual = 0; this.boosting = false; this.preload = 0; this.tumbleDir = this.lean < 0 ? -1 : 1;
    if (n) this.vel.addScaledVector(n, -this.vel.dot(n) * 1.3); this.vel.multiplyScalar(0.55); this.vel.y = Math.max(this.vel.y, 1.2);
    this.emit('crash', { impact, reason });
  }
  crashStep(dt) {
    this.crashTime += dt; const { pos, vel } = this; vel.y -= G * dt;
    const g = this.world.surfaceAt(pos.x, pos.z, pos.y + 0.8), low = g.height + 0.22;
    pos.addScaledVector(vel, dt);
    if (pos.y < low) { pos.y = low; if (vel.y < 0) vel.y *= -0.22; const f = Math.exp(-dt * 3.4); vel.x *= f; vel.z *= f; }
    this.lean += (this.tumbleDir * 1.45 - this.lean) * Math.min(1, dt * 5); this.flipAngle *= 1 - dt * 5; this.pitch += (0.05 - this.pitch) * Math.min(1, dt * 3); this.yaw += this.tumbleDir * dt * Math.min(2.5, vel.length() * 0.5);
    this.gForce = 1; this.chatter = 0; for (const w of this.wheels) { w.contact = false; w.slip = 0; }
  }
}
export const ease = (t) => t * t * (3 - 2 * t);
