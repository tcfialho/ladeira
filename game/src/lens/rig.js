// What the camera adds to the rider's own movement: stabiliser, tyre buzz, jolts.
// Works on top of the mount pose core sets, and never writes back into it.

const ROUGH = { asphalt: .36, concrete: .5, wood: .65, metal: .5, dirt: .8, stairs: 1.25 };

// Smooth 1D noise, one hump per unit of t, range about -1..1.
function noise(t, seed) {
  const i = Math.floor(t), f = t - i, h = (n) => { const s = Math.sin((n + seed * 57.31) * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  return h(i) + (h(i + 1) - h(i)) * f * f * (3 - 2 * f);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createRig(THREE, events, params) {
  const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
  const smooth = Q(), rate = V(), err = V(), qa = Q(), qb = Q(), qi = Q(), off = V(), rot = V();
  const prevP = V(), prevQ = Q(), omega = V();
  let first = true, clock = 0, rough = 0, look = 0;
  let bobY = 0, bobV = 0, nod = 0, nodV = 0, roll = 0, rollV = 0, shock = 0;

  // Rotation vector <-> quaternion.
  const log = (q, out) => {
    const s = q.w < 0 ? -1 : 1, n = Math.hypot(q.x, q.y, q.z);
    return out.set(q.x, q.y, q.z).multiplyScalar(n < 1e-8 ? 2 * s : s * 2 * Math.atan2(n, Math.abs(q.w)) / n);
  };
  const exp = (v, out) => {
    const a = v.length(), k = a < 1e-8 ? .5 : Math.sin(a / 2) / a;
    return out.set(v.x * k, v.y * k, v.z * k, Math.cos(a / 2));
  };

  // `impact` is the vertical speed lost, in m/s. Absorb via damped pitch/bob — NOT high-frequency buzzer shake.
  const hit = (impact, side) => {
    const k = clamp(impact, 0, 12) * params.shake;
    bobV -= k * .085; nodV -= k * .15; rollV += side * k * .08; shock = Math.min(0.65, shock + k * .045);
  };
  const onLand = (e) => hit((e.detail ?? e).impact ?? 3, Math.random() - .5);
  const onCrash = (e) => hit(6 + ((e.detail ?? e).impact ?? 6), Math.random() < .5 ? -3 : 3);
  const onRespawn = () => { first = true; };
  events?.addEventListener('land', onLand);
  events?.addEventListener('crash', onCrash);
  events?.addEventListener('respawn', onRespawn);

  const api = {
    omega,                 // rad/s in camera space, for the rolling shutter
    vibration: 0,          // 0..1
    jump: true,            // true when there is no usable previous frame
    prevPosition: prevP, prevQuaternion: prevQ,

    update(dt, state, camera) {
      const frozen = !(dt > 0) || state.shot === true;
      const still = state.phase === 'menu' || state.phase === 'countdown';
      const speed = state.speed ?? 0;
      const teleport = first || frozen || camera.position.distanceTo(api.lastMount ?? camera.position) > 4 + speed * dt * 3;
      (api.lastMount ??= V()).copy(camera.position);

      if (teleport) {
        smooth.copy(camera.quaternion); rate.set(0, 0, 0); bobY = bobV = nod = nodV = roll = rollV = shock = 0;
      } else {
        // Alpha-beta filter: removes jitter but does not trail behind a steady turn.
        const g = Math.exp(-dt / Math.max(1e-3, params.stabilise)), a = 1 - g * g, b = (1 - g) * (1 - g);
        smooth.multiply(exp(err.copy(rate).multiplyScalar(dt), qa));
        log(qa.copy(smooth).invert().multiply(camera.quaternion), err);
        smooth.multiply(exp(rot.copy(err).multiplyScalar(a), qb));
        rate.addScaledVector(err, b / dt);
        // The stabiliser only has the cropped border to work with; past that the jolt shows.
        log(qa.copy(smooth).invert().multiply(camera.quaternion), err);
        const over = err.length() - params.stabiliseLimit;
        if (over > 0) smooth.multiply(exp(err.setLength(over), qb));
        smooth.normalize();
      }

      if (!frozen) {
        clock += dt;
        const airborne = state.grounded === false;
        const target = airborne ? 0 : (ROUGH[state.surface] ?? .3) * clamp(speed / 13, 0, 1.3) * (1 + .5 * (state.brake ?? 0));
        rough += (target - rough) * (1 - Math.exp(-dt / (airborne ? .025 : .07)));
        shock *= Math.exp(-dt / (airborne ? .04 : .12));
        // Short substeps keep the springs stable at 30 fps.
        const n = Math.ceil(dt / .008), h = dt / n;
        for (let i = 0; i < n; i++) {
          bobV += (-150 * bobY - 22 * bobV) * h; bobY += bobV * h;
          nodV += (-170 * nod - 20 * nodV) * h; nod += nodV * h;
          rollV += (-140 * roll - 18 * rollV) * h; roll += rollV * h;
        }
        look += (clamp(state.steer ?? 0, -1, 1) * params.lookIntoTurn - look) * (1 - Math.exp(-dt / .25));
      }

      const t = clock;
      // Real ground comes in patches: without the slow swell a long staircase feels like a motor.
      // Keep airborne frames clean (no tire buzz noise in the air).
      const airMute = state.grounded === false ? 0 : 1;
      const amp = params.shake * (still ? 0 : rough * (1 + .35 * noise(t * 1.6, 13)) + shock * .45) * airMute;
      const drift = params.shake * (still ? 1 : .6 + 1.1 * params.wind * clamp(speed / 15, 0, 1.3) ** 2); // air pushing the head
      // Body sway, then tyre buzz held to 4-12 Hz: 30 fps cannot show the real stair rate without aliasing.
      rot.set(
        nod + drift * .004 * noise(t * (still ? .7 : 1.6), 1) + amp * (.0050 * noise(t * 15, 2) + .0028 * noise(t * 23, 3)),
        -look + drift * .005 * noise(t * (still ? .5 : 1.3), 4) + amp * (.0032 * noise(t * 13, 5) + .0018 * noise(t * 22, 6)),
        roll + drift * .004 * noise(t * (still ? .6 : 1.4), 7) + amp * (.0050 * noise(t * 11, 8) + .0022 * noise(t * 20, 9)));
      off.set(amp * .0055 * noise(t * 14, 10), clamp(bobY, -.16, .1) + amp * .0095 * noise(t * 16, 11), amp * .005 * noise(t * 13, 12));

      camera.quaternion.copy(smooth).multiply(exp(rot, qb)).normalize();
      camera.position.add(off.applyQuaternion(camera.quaternion));

      api.vibration = clamp(amp, 0, 1.6) / 1.6;
      api.jump = teleport;
      if (teleport) {
        // No previous frame (first frame, respawn, ?shot=): blur from the bike's own velocity instead.
        const v = state.velocity;
        prevQ.copy(camera.quaternion);
        prevP.copy(camera.position);
        if (v) prevP.addScaledVector(v, -1 / 30);
        omega.set(0, 0, 0);
      } else {
        log(qi.copy(prevQ).invert().multiply(camera.quaternion), omega).divideScalar(dt);
      }
      first = false;
    },

    commit(camera) { prevP.copy(camera.position); prevQ.copy(camera.quaternion); },
    dispose() { events?.removeEventListener('land', onLand); events?.removeEventListener('crash', onCrash); events?.removeEventListener('respawn', onRespawn); },
  };
  return api;
}
