// Keyboard only. The tyre forces, lean and suspension still run at 120 Hz.
export function keySteer(current, target, dt) {
  const rate = target === 0 ? 20 : current * target < 0 ? 22 : 9;
  return current + (target - current) * -Math.expm1(-rate * dt);
}

const UP_SPEED = [0, 7.5, 8.7, 9.9, 11.3, 12.7, 14.3];
function shiftForSpeed(bike, dt) {
  bike.shiftDelay = Math.max(0, bike.shiftDelay - dt);
  if (bike.shiftDelay || !bike.grounded || bike.manual > .1) return;
  const speed = Math.hypot(bike.vel.x, bike.vel.z);
  if (bike.gear < 7 && speed > UP_SPEED[bike.gear]) bike.shiftGear(1, true);
  else if (bike.gear > 1 && speed < UP_SPEED[bike.gear - 1] - 1.4) bike.shiftGear(-1, true);
}

export function assistRider(input, bike, race, dt) {
  if (bike.crashed) return;
  shiftForSpeed(bike, dt);
  input.assisted = true;
  if (!bike.grounded) return;

  const demand = Math.abs(input.steer);
  const {steer: line, brake: cornerBrake} = race.bot({}, Infinity);
  if (!bike.boosting) {
    input.brake = Math.max(input.brake, cornerBrake * .62);
  }
  // Predict a fraction of the rotation still to come as the bike straightens.
  const correction = Math.max(-1, Math.min(1, line - .35 * bike.yawRate));
  const blend = (.67 + .08 * bike.onStairs) * (1 - demand) ** 2;
  input.steer += (correction - input.steer) * blend;
  if (Math.abs(input.pitch) < .15 && bike.onStairs > .15) input.pitch = -.48;
}
