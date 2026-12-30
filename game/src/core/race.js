import * as THREE from 'three';
// Track position, start, sectors, finish, respawn, and the robot rider used for tests and behind the menu.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export class Race {
  constructor(world, bike, events) {
    this.world = world; this.bike = bike; this.events = events; this.finishAt = finishDistance(world);
    this.startAt = 0; this.checkpoints = world.checkpoints || [0.25, 0.5, 0.75].map((f) => f * this.finishAt);
    this.phase = 'menu'; this.s = 0; this.time = 0; this.splits = []; this.countdown = 0; this.safe = 0; this.off = 0; this.startAt = this.locate(world.spawn.position, 0, 60);
  }
  emit(t, d = {}) { this.events.dispatchEvent(new CustomEvent(t, { detail: d })); }
  locate(p, from, range = 14) { // nearest point of the centre line around the last known distance
    let best = from, bd = Infinity; const at = (s) => { if (s < 0 || s > this.world.trackLength) return; const q = this.world.trackPoint(s).position, d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2 + 0.3 * (q.y - p.y) ** 2; if (d < bd) { bd = d; best = s; } };
    const step = range / 7; for (let i = -4; i <= 7; i++) at(from + i * step); const c = best; for (let i = -3; i <= 3; i++) at(c + (i * step) / 4);
    return best;
  }
  place(s, speed = 0) { const t = this.world.trackPoint(s); this.bike.reset(t.position, t.tangent, speed); this.s = s; this.safe = s; this.crashedFor = 0; }
  menu() { this.phase = 'menu'; this.time = 0; this.place(this.startAt, 3); }
  start() { this.phase = 'countdown'; this.countdown = 3.6; this.lastN = 4; this.time = 0; this.splits = []; this.next = 0; this.lastFall = -99; this.repeat = 0; this.markS = -99; this.markT = 0; this.place(this.startAt); this.emit('prepare'); }
  update(dt) {
    const { bike, world } = this;
    if (this.phase === 'countdown') {
      this.countdown -= dt; const n = Math.ceil(this.countdown - 0.1); if (n < this.lastN && n > 0 && n <= 3) { this.lastN = n; this.emit('countdown', { n }); }
      if (this.countdown <= 0.1) { this.phase = 'racing'; this.emit('start'); }
      return;
    }
    this.s += Math.max(-2, Math.min(4, (this.locate(bike.pos, this.s) - this.s) * Math.min(1, dt * 20)));
    const c = world.trackPoint(this.s); this.off = Math.hypot(c.position.x - bike.pos.x, c.position.z - bike.pos.z);
    if (this.phase === 'racing') this.time += dt;
    if ((this.phase === 'racing' || this.phase === 'menu') && !bike.crashed) {
      if (bike.grounded && this.off < c.width * 0.5) this.safe = Math.max(this.safe, this.s - 5);
      const lost = this.off > c.width * 0.5 + 9 || bike.pos.y < c.position.y - 9;
      this.stuck = bike.speed < 0.7 && this.phase === 'racing' ? (this.stuck || 0) + dt : 0;
      if (this.phase === 'racing' && this.off > c.width * 0.5 + 0.7 && bike.pos.y < c.position.y - 2) { bike.shield = 0; bike.crash(4, 'edge'); this.crashedFor = 0.9; } // over the edge: a fall, back on the course within a second
      else if (lost || this.stuck > 3.5) this.respawn();
      else if (this.phase === 'racing') { // bouncing around in one corner counts as stuck too
        if (Math.abs(this.s - (this.markS ?? -99)) > 3) { this.markS = this.s; this.markT = this.time; }
        else if (this.time - this.markT > 6) { this.markT = this.time; this.respawn(); }
      }
    }
    if (bike.crashed) { this.crashedFor += dt; if (this.crashedFor > 1.9 && this.phase !== 'finished') this.respawn(); }
    if (this.phase === 'racing') {
      while (this.next < this.checkpoints.length && this.s >= this.checkpoints[this.next]) { this.splits.push(this.time); this.emit('checkpoint', { index: this.next, time: this.time }); this.next++; }
      if (this.s >= this.finishAt) { this.phase = 'finished'; this.splits.push(this.time); this.finishFor = 0; this.emit('finish', { time: this.time, splits: [...this.splits] }); }
    } else if (this.phase === 'menu' && this.s >= this.finishAt - 5) this.place(this.startAt, 3);
  }
  respawn() { // falling again and again at the same spot moves the restart past it
    this.repeat = Math.abs(this.s - (this.lastFall ?? -99)) < 25 ? (this.repeat || 0) + 1 : 0; this.lastFall = this.s;
    const s = Math.min(this.finishAt - 5, Math.max(this.startAt, this.safe) + (this.repeat > 1 ? 14 * (this.repeat - 1) : 0)); this.place(s, 5.5); this.safe = s; this.bike.shield = 1; this.stuck = 0; this.emit('respawn'); }
  bot(out = {}, speedLimit = 14.5) { // looks ahead, aims at the centre line, brakes for corners
    const b = this.bike, v = b.speed, look = 3 + v * 0.55, p = this.world.trackPoint(this.s + look).position;
    const want = Math.atan2(-(p.x - b.pos.x), -(p.z - b.pos.z)), err = wrap(want - b.yaw);
    const a = this.world.trackPoint(this.s + 4).tangent, c = this.world.trackPoint(this.s + 7 + v * 1.35).tangent;
    const bend = Math.abs(wrap(Math.atan2(c.x, c.z) - Math.atan2(a.x, a.z))) / (3 + v * 1.35), vmax = Math.min(speedLimit, Math.sqrt(4.6 / Math.max(bend, 0.012)));
    return Object.assign(out, { steer: Math.max(-1, Math.min(1, -err * 2.6)), pitch: 0, brake: v > vmax + 0.4 ? Math.min(1, (v - vmax) * 0.45) : 0, jump: false, boost: false, go: true, tricks: [] });
  }
}
function finishDistance(w) { const f = w.finish; if (typeof f === 'number') return f; if (f?.distance) return f.distance; return w.trackLength - 15; }
