// Keyboard only. The tyre forces, lean and suspension still run at 120 Hz.
export function keySteer(current, target, dt) {
  const rate = target === 0 ? 20 : current * target < 0 ? 22 : 9;
  return current + (target - current) * -Math.expm1(-rate * dt);
}

const UP_SPEED = [0, 7.5, 8.7, 9.9, 11.3, 12.7, 14.3];
export function shiftForSpeed(bike, dt) {
  bike.shiftDelay = Math.max(0, bike.shiftDelay - dt);
  if (bike.shiftDelay || !bike.grounded || bike.manual > .1) return;
  const speed = Math.hypot(bike.vel.x, bike.vel.z);
  if (bike.gear < 7 && speed > UP_SPEED[bike.gear]) bike.shiftGear(1, true);
  else if (bike.gear > 1 && speed < UP_SPEED[bike.gear - 1] - 1.4) bike.shiftGear(-1, true);
}

// How far the bike will be past the middle of the lane in a moment: 0 centre, 1 at the edge.
function drift(bike, race, ahead) {
  const { position, tangent, width } = race.world.trackPoint(race.s), n = Math.hypot(tangent.x, tangent.z) || 1;
  const rx = -tangent.z / n, rz = tangent.x / n;
  const x = (bike.pos.x + bike.vel.x * ahead - position.x) * rx + (bike.pos.z + bike.vel.z * ahead - position.z) * rz;
  return x / Math.max(.4, width / 2 - .35);
}

// Seconds until the wheels touch the ground again.
export function airLeft(bike) {
  const { pos, vel, world } = bike;
  for (let t = .05; t < 1.6; t += .05) {
    const y = pos.y + vel.y * t - 4.9 * t * t;
    if (y - .35 <= world.surfaceAt(pos.x + vel.x * t, pos.z + vel.z * t, y + .6).height) return t;
  }
  return 1.6;
}
// One button does tricks on a phone: the biggest one that still lands, without repeating while another fits.
export function pickTrick(bike, tricks, last) {
  const left = (airLeft(bike) - .06) * bike.tune.air;
  const fit = Object.keys(tricks).filter((k) => tricks[k].time < left).sort((a, b) => tricks[b].points - tricks[a].points);
  return fit.find((k) => k !== last) || fit[0] || null;
}

// level 1 helps; level 2 also keeps the bike off the edges and walls, brakes for every bend and lines up landings.
export function assistRider(input, bike, race, dt, level = 1) {
  if (bike.crashed) return;
  shiftForSpeed(bike, dt);
  input.assisted = true;
  if (!bike.grounded) {
    if (level > 1) input.steer += (race.bot({}, Infinity).steer - input.steer) * .6 * (1 - Math.abs(input.steer));
    return;
  }

  const demand = Math.abs(input.steer);
  const {steer: line, brake: cornerBrake} = race.bot({}, level > 1 ? 14.5 : Infinity);
  if (!bike.boosting || level > 1) {
    input.brake = Math.max(input.brake, cornerBrake * (level > 1 ? 1 : .62));
  }
  // Predict a fraction of the rotation still to come as the bike straightens.
  const correction = Math.max(-1, Math.min(1, line - (level > 1 ? .15 : .35) * bike.yawRate));
  let blend = (.67 + .08 * bike.onStairs) * (1 - demand) ** 2;
  if (level > 1) {
    const side = drift(bike, race, .4), outward = side * input.steer > 0 ? Math.min(1, Math.max(0, (Math.abs(side) - .45) / .5)) : 0;
    blend = (1 - demand) ** 1.5 * (1 - .7 * outward);
    // At the edge the push outward fades to a gentle turn back; it never throws the bar the other way.
    input.steer += (Math.max(-.5, Math.min(.5, correction)) - input.steer) * .92 * outward;
  }
  input.steer += (correction - input.steer) * blend;
  if (Math.abs(input.pitch) < .15 && bike.onStairs > .15) input.pitch = -.48;
}
