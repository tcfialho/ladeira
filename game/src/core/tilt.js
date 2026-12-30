// Steering by leaning the phone, like a handlebar. Reads the direction of gravity, so it works held up or flat,
// portrait or landscape. Zero is wherever the player holds the phone while the countdown runs.
const RAD = Math.PI / 180, DEAD = 1.2 * RAD, LOCK = 24 * RAD, STALE = 1200;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Angle by which the right edge of the screen is below the left one, in radians.
export function rollFrom(beta, gamma, screenAngle) {
  const b = beta * RAD, g = gamma * RAD, a = screenAngle * RAD;
  return Math.asin(clamp(Math.cos(b) * Math.sin(g) * Math.cos(a) + Math.sin(b) * Math.sin(a), -1, 1));
}
export function steerFrom(angle) {
  const v = Math.max(0, Math.abs(angle) - DEAD) / (LOCK - DEAD);
  return Math.sign(angle) * Math.pow(v, 1.2);
}

export function createTilt() {
  let raw = 0, angle = 0, zero = 0, seen = -Infinity, listening = false, fresh = true;
  const turned = () => screen.orientation?.angle ?? (window.orientation || 0);
  function read(e) {
    if (e.beta === null || e.gamma === null || e.beta === undefined) return; // a computer without a sensor sends one empty event
    raw = rollFrom(e.beta, e.gamma, turned());
    if (fresh) { angle = zero = raw; fresh = false; }
    seen = performance.now();
  }
  function listen() { if (!listening) { listening = true; addEventListener('deviceorientation', read); } }
  const api = {
    centring: false, // true during the countdown: zero follows the hands
    get live() { return performance.now() - seen < STALE; },
    get steer() { return api.live ? steerFrom(angle - zero) : 0; },
    centre() { zero = angle = raw; },
    update(dt) {
      angle += (raw - angle) * -Math.expm1(-dt / .045);
      if (api.centring) zero += (angle - zero) * -Math.expm1(-dt / .18);
    },
    // Call from a tap: iPhone and the published page both ask the player first. Resolves to whether the sensor answers.
    async enable() {
      if (api.live) return true;
      try {
        const native = globalThis.DeviceOrientationEvent?.requestPermission; // has to run inside the tap, before any wait
        const asked = native ? native.call(DeviceOrientationEvent).catch(() => 'denied') : null;
        if (globalThis.claude?.use) {
          const permissions = await Promise.race([claude.use('permissions'), wait(3000)]);
          await permissions?.request?.(['motion']);
        }
        await asked;
      } catch { /* the silence below tells */ }
      listen();
      for (let i = 0; i < 15 && !api.live; i++) await wait(100);
      if (api.live) api.centre();
      return api.live;
    },
    // Without a prompt, for a player who already chose tilt on an earlier visit.
    resume: listen,
  };
  return api;
}
