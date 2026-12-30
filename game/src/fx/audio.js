// Everything you hear. Loops whose speed and level follow the bike, one-shots for events, and the crowd,
// drums and street placed along the track. Starts on the first tap ('unlock'); silent if audio is missing.
const LOOPS = ['wind_buffet', 'wind_hiss', 'tyre_hard', 'tyre_dirt', 'wood_slow', 'wood_mid', 'wood_fast', 'tyre_metal', 'stairs', 'wall', 'drive', 'chain', 'hub_slow', 'hub_fast',
  'brake_squeal', 'brake_rub', 'skid_loose', 'skid_hard', 'crowd', 'applause', 'samba', 'ambience'];
const SHOTS = ['land_0', 'land_1', 'land_2', 'land_big_0', 'land_big_1', 'crash_0', 'crash_1', 'step_0', 'step_1', 'step_2', 'step_3', 'step_4', 'stone_0', 'stone_1', 'stone_2', 'scrape', 'whoosh', 'horn', 'bell', 'gasp', 'breath', 'hop'];
const PAD = 0.15;                      // extra loop on both ends of each loop file, see tools/bake_audio.py
const TYRE = { dirt: 'tyre_dirt', concrete: 'tyre_hard', asphalt: 'tyre_hard', stairs: 'tyre_hard', wood: 'wood', metal: 'tyre_metal' };
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const pick = (stem, n) => stem + ((Math.random() * n) | 0);

export function createAudio(ctx, base) {
  const { events } = ctx, buffers = {}, loops = {}, listen = [];
  let ac = null, master, ride, wind, place, ui, wet, slap = null, volume = 0.9, muted = false, dead = false, lengths = null;
  const user = { ride: 1, wind: 1, place: 1, ui: 1 };

  // Decode ahead of the first tap: an offline context needs no gesture.
  const Off = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  async function load() {
    if (!Off || !AC) return;
    const dec = new Off(1, 1, 44100);
    const one = async (n) => {
      try {
        if (ctx.assets && ctx.assets.audio) buffers[n] = await ctx.assets.audio(`fx/audio/${n}.mp3`, dec);
        else buffers[n] = await new Promise(async (ok, no) => { try { dec.decodeAudioData(await (await fetch(base + n + '.mp3')).arrayBuffer(), ok, no); } catch (e) { no(e); } });
      } catch (e) { console.warn('fx audio:', n, e && e.message); }
    };
    try { lengths = await (ctx.assets && ctx.assets.json ? ctx.assets.json('fx/audio/loops.json') : (await fetch(base + 'loops.json')).json()); } catch { lengths = {}; }
    await Promise.all([...LOOPS, ...SHOTS].map(one));
    if (ac) startLoops();
  }
  load();

  const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  function unlock() {
    if (dead || !AC) return;
    if (ac) { if (ac.state !== 'running') ac.resume().catch(() => {}); return; }
    try { ac = new AC({ latencyHint: 'interactive' }); } catch { return; }
    ac.resume().catch(() => {});
    // a gentle limiter: a landing pushes the wind down for a moment, as the camera's own automatic gain does
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -11; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.22;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 45;   // nothing a phone can play lives below this
    master = G(0); comp.connect(hp); hp.connect(master); master.connect(ac.destination);
    ride = G(1, comp); wind = G(1, comp); place = G(1, comp); ui = G(1, master);
    if (ctx.quality !== 'low') {        // slap of a narrow alley
      const n = (ac.sampleRate * 0.42) | 0, ir = ac.createBuffer(2, n, ac.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c); let lp = 0;
        for (let i = 0; i < n; i++) { const t = i / ac.sampleRate; lp += ((Math.random() * 2 - 1) - lp) * 0.45; d[i] = lp * Math.exp(-t * 13) * 0.5; }
        for (const [t, a] of [[0.007, 0.8], [0.013, -0.6], [0.021, 0.5], [0.034, 0.35], [0.052, -0.25]]) d[((t + c * 0.0017) * ac.sampleRate) | 0] += a;
      }
      const cv = ac.createConvolver(); cv.buffer = ir; wet = G(0, cv); cv.connect(comp); ride.connect(wet);
    }
    // The rider's own noise thrown back by the nearest wall on each side, and between the two: this is what a tight
    // alley sounds like. Delay follows the distance to the wall (1 m = 6 ms), so it closes in with the walls.
    if (ac.createStereoPanner) {
      const send = G(1), one = (p) => { const d = ac.createDelay(0.05), lp = ac.createBiquadFilter(), g = G(0), pn = ac.createStereoPanner(); d.delayTime.value = 0.008; lp.type = 'lowpass'; lp.frequency.value = 5200; pn.pan.value = p; send.connect(d); d.connect(lp); lp.connect(g); g.connect(pn); pn.connect(comp); return { d, lp, g, cross: G(0) }; };
      ride.connect(send); const air = G(0.55, send); wind.connect(air); slap = { l: one(-0.85), r: one(0.85), near: { l: 9, r: 9 }, c: 0 };
      slap.l.lp.connect(slap.l.cross); slap.l.cross.connect(slap.r.d); slap.r.lp.connect(slap.r.cross); slap.r.cross.connect(slap.l.d);
    }
    startLoops();
  }

  function startLoops() {
    for (const n of LOOPS) {
      const b = buffers[n]; if (!b || loops[n]) continue;
      const s = ac.createBufferSource(), g = G(0), L = (lengths && lengths[n]) || b.duration - 2 * PAD;
      s.buffer = b; s.loop = true; s.loopStart = PAD; s.loopEnd = PAD + L;
      let out = g, pan = null, lp = null;
      const bus = n.startsWith('wind') ? wind : ['crowd', 'applause', 'samba', 'ambience'].includes(n) ? place : ride;
      if (bus === place && n !== 'ambience') {
        lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; g.connect(lp); out = lp;
        if (ac.createStereoPanner) { pan = ac.createStereoPanner(); lp.connect(pan); out = pan; }
      }
      if (n === 'wall' && ac.createStereoPanner) { pan = ac.createStereoPanner(); g.connect(pan); out = pan; }
      if (n === 'wind_hiss') { lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; g.connect(lp); out = lp; }
      out.connect(bus); s.connect(g); s.start(0, PAD + Math.random() * L);
      loops[n] = { s, g, pan, lp, v: 0, r: 1 };
    }
  }
  // Only touch a parameter when it moved: automation calls are the main cost on a phone.
  function set(n, v, r, tau = 0.05) {
    const l = loops[n]; if (!l) return; const t = ac.currentTime;
    if (Math.abs(v - l.v) > 0.004 || (v === 0 && l.v !== 0)) { l.v = v; l.g.gain.setTargetAtTime(v, t, tau); }
    if (r !== undefined && Math.abs(r - l.r) > 0.006) { l.r = r; l.s.playbackRate.setTargetAtTime(r, t, 0.04); }
  }
  function shot(n, v = 1, r = 1, pan = 0, bus = ride, delay = 0) {
    const b = ac && ac.state === 'running' && buffers[n]; if (!b) return;
    const s = ac.createBufferSource(), g = G(v); s.buffer = b; s.playbackRate.value = r * slow;
    s.connect(g); if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(bus); } else g.connect(bus);
    s.start(ac.currentTime + delay);
  }
  function tone(f, dur, v, delay = 0, type = 'sine') {
    if (!ac || ac.state !== 'running') return;
    const o = ac.createOscillator(), g = G(0, ui), t = ac.currentTime + delay; o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.006); g.gain.setValueAtTime(v, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.02);
  }

  // Groups of people along the track. world.crowd may give real ones: [{ position, size }] with size 0..1.
  // With no crowd in the world yet there are people only at the start and the finish.
  let spots = null, spotsFor = null;
  function crowdSpots() {
    const w = ctx.world; if (!w || spotsFor === w) return; spotsFor = w; spots = [];
    if (Array.isArray(w.crowd) && w.crowd.length) { for (const c of w.crowd) spots.push({ p: c.position || c, k: clamp(c.size ?? 0.6, 0.1, 1), seen: false }); return; }
    if (!w.trackPoint) return; const L = w.trackLength || 500, at = [[4, 0.8], [L - 14, 1]];
    at.forEach(([s, k], i) => { const t = w.trackPoint(clamp(s, 0, L)), l = Math.hypot(t.tangent.x, t.tangent.z) || 1, sd = (i % 2 ? 1 : -1) * ((t.width || 3) * 0.5 + 1); spots.push({ p: { x: t.position.x - (t.tangent.z / l) * sd, y: t.position.y + 1.5, z: t.position.z + (t.tangent.x / l) * sd }, k, seen: false }); });
  }

  let cheer = 0, tension = 0, pedal = 0, squeal = 0, hopT = 0, slow = 1, breathe = 3, hubV = 0, stoneT = 0, drums = null, fin = 0, lastPhase = '', rubT = 0, rubK = 0, rubSide = 1, rubShot = 0;
  const hit = [0.3, 0.3], stepNext = [0, 0]; let slapIn = 0, stepRate = 0, stepHz = 0, stepSeen = -9;
  const cam = { x: 0, y: 0, z: 0 };
  function side(p) { const m = ctx.camera.matrixWorld.elements, dx = p.x - m[12], dy = p.y - m[13], dz = p.z - m[14], d = Math.hypot(dx, dy, dz) || 1; return [(dx * m[0] + dy * m[1] + dz * m[2]) / d, d]; }

  const on = (n, f) => { if (events) { const h = (e) => { try { if (ac) f(e.detail || {}); } catch (x) { console.warn('fx audio', x); } }; events.addEventListener(n, h); listen.push([events, n, h]); } };
  if (events) { events.addEventListener('unlock', unlock); listen.push([events, 'unlock', unlock]); }
  if (globalThis.addEventListener) {
    for (const n of ['pointerup', 'touchend', 'keydown']) { addEventListener(n, unlock, { passive: true }); listen.push([globalThis, n, unlock]); }
    const vis = () => { if (!ac) return; if (document.hidden) ac.suspend().catch(() => {}); else ac.resume().catch(() => {}); };
    document.addEventListener('visibilitychange', vis); listen.push([document, 'visibilitychange', vis]);
  }
  on('pedal', () => { pedal = 0.45; });
  on('nearmiss', (d) => { shot('whoosh', 0.5, rnd(0.9, 1.25), (typeof d.side === 'number' ? Math.sign(d.side) : 0) * 0.8, wind); });
  on('trick', () => { cheer = Math.min(1.4, cheer + 0.7); });
  on('countdown', () => tone(880, 0.16, 0.16, 0, 'triangle'));
  on('start', () => { tone(1320, 0.55, 0.18, 0, 'triangle'); cheer = 1; shot('horn', 0.25, 1, -0.5, place, 0.25); });
  on('checkpoint', () => { tone(1175, 0.09, 0.09); tone(1568, 0.16, 0.09, 0.09); cheer = Math.min(1.4, cheer + 0.5); shot('bell', 0.12, 0.8, rnd(-0.7, 0.7), place, 0.2); });
  const UI = { tap: [[640, .04, .06, 0]], back: [[430, .05, .06, 0]], buy: [[784, .07, .08, 0], [1175, .14, .08, .07]], deny: [[210, .12, .08, 0]],
    achievement: [[659, .10, .09, 0], [880, .10, .09, .09], [1319, .30, .10, .18]], level: [[523, .10, .09, 0], [784, .10, .09, .1], [1047, .34, .11, .2]], medal: [[784, .12, .09, 0], [988, .12, .09, .1], [1568, .4, .1, .2]] };
  on('ui', (d) => { for (const [f, t, v, w] of UI[d.kind] || UI.tap) tone(f, t, v, w, 'triangle'); });

  return {
    unlock, get ready() { return !!ac; }, get context() { return ac; },
    setVolume(v) { volume = clamp(v, 0, 1); }, setMuted(b) { muted = !!b; }, setBus(n, v) { if (n in user) user[n] = clamp(v, 0, 2); },
    // One wheel over one step edge, on the frame it happens. While these arrive the distance-based knocks stay quiet.
    step(d) {
      if (!ac) return; const t = ac.currentTime; stepRate += 1; stepSeen = t;
      const v = d.speed || 5, i = d.wheel ? 1 : 0; if (t < stepNext[i]) return; stepNext[i] = t + 0.03;
      shot(pick('step_', 5), 0.8 * clamp(0.25 + v / 18 + clamp((d.rise || 0.12) - 0.12, -0.08, 0.12) * 1.5, 0.12, 1) * (i ? 1 : 0.75) * rnd(0.75, 1.12) * (1 - 0.6 * ss(24, 44, stepHz)), rnd(0.88, 1.14));
    },
    rub(k, side) { rubT = 0.3; rubK = Math.max(rubK * 0.7, k); rubSide = side; if (ac && ac.currentTime > rubShot) { rubShot = ac.currentTime + 0.9; if (k > 0.3) shot('scrape', clamp(k * 0.8, 0, 0.8), rnd(0.85, 1.15), side * 0.6); } },
    land(p, st) {
      if (!ac) return; const big = p > 0.62;
      shot(big ? pick('land_big_', 2) : pick('land_', 3), clamp(0.3 + p * 1.1, 0, 1.5), rnd(0.92, 1.1));
      if (p > 0.35) cheer = Math.min(1.4, cheer + p * 0.7);
      if (p > 0.8) shot('gasp', 0.35, rnd(0.8, 0.9), 0, ride, 0.05); else if (p > 0.45) shot('breath', 0.3, rnd(0.85, 1), 0, ride, 0.06);
    },
    crash(p) { if (!ac) return; shot(pick('crash_', 2), clamp(0.9 + p * 0.5, 0, 1.5), rnd(0.93, 1.06)); shot('gasp', 0.45, 0.82, 0, ride, 0.08); cheer = 0; tension = 1; },
    jump() { if (!ac) return; const t = ac.currentTime; if (t - hopT > 0.25) { hopT = t; shot('hop', 0.5, rnd(0.9, 1.1)); } },
    finish() { cheer = 1.6; fin = 6; if (ac) { shot('horn', 0.5, 1, 0.5, place, 0.15); shot('horn', 0.4, 0.84, -0.6, place, 0.8); } },

    update(dt, st, air, room) {
      if (!ac || ac.state !== 'running') return;
      const now = ac.currentTime, v = st.speed || 0, wh = st.wheels || [], f = wh[0] || {}, r = wh[1] || {};
      slow = clamp(st.timeScale ?? 1, 0.45, 1);
      // if frames stop coming (pause, menu over the game) the sound fades by itself
      master.gain.cancelScheduledValues(now); master.gain.setTargetAtTime(muted ? 0 : volume, now, 0.06); master.gain.setTargetAtTime(0, now + 0.4, 0.12);
      const menu = st.phase === 'menu', count = st.phase === 'countdown', crashed = st.phase === 'crashed', duck = menu ? 0.35 : 1;
      if (st.phase !== lastPhase) { lastPhase = st.phase; fin = st.phase === 'finished' ? fin : 0; }
      ride.gain.setTargetAtTime(user.ride * duck, now, 0.1); wind.gain.setTargetAtTime(user.wind * duck, now, 0.1); place.gain.setTargetAtTime(user.place * (menu ? 0.8 : 1), now, 0.1); ui.gain.setTargetAtTime(user.ui, now, 0.1);

      // air
      const w = v / 17, gust = 0.75 + 0.25 * (air ? air.gust : 1) + 0.5 * ((air && air.squall) || 0);
      set('wind_hiss', clamp(0.02 + 0.10 * ((air && air.squall) || 0) + 0.52 * w ** 1.9, 0, 0.7) * gust, (0.8 + 0.35 * w) * slow, 0.09);
      if (loops.wind_hiss) loops.wind_hiss.lp.frequency.setTargetAtTime(500 + 5200 * clamp(w, 0, 1.1) ** 1.4, now, 0.1);
      set('wind_buffet', clamp(0.55 * w ** 2.1, 0, 0.6) * gust, (0.75 + 0.45 * w) * slow, 0.09);

      // tyres
      const load = (f.contact ? 0.5 : 0) + (r.contact ? 0.5 : 0), surf = (r.contact ? r.surface : f.surface) || st.surface || 'concrete';
      const slip = Math.max(Math.abs(f.slip || 0), Math.abs(r.slip || 0)), roll = crashed ? 0 : load * ss(0.4, 9, v);
      const stairs = surf === 'stairs' ? 1 : 0, rate = clamp((v / 7) ** 0.45, 0.6, 1.45) * slow;   // real recordings: they brighten with speed, they do not turn into another bike
      for (const n of ['tyre_hard', 'tyre_dirt', 'tyre_metal']) set(n, TYRE[surf] === n ? roll * (stairs ? 0.3 : n === 'tyre_hard' ? 0.46 : 0.7) : 0, rate, 0.035);
      const chat = clamp(st.chatter ?? stairs, 0, 1) * (stairs ? 1 : 0) * load;
      const on = surf === 'wood' && !crashed ? roll * 0.75 : 0, wf = ss(8.5, 11, v), ws = 1 - ss(4.6, 6.5, v);   // boards: the knock rate follows the speed
      set('wood_slow', on * ws, clamp(v / 4, 0.55, 1.4) * slow, 0.035); set('wood_mid', on * (1 - ws) * (1 - wf), clamp(v / 7.5, 0.7, 1.4) * slow, 0.035); set('wood_fast', on * wf, clamp(v / 13, 0.7, 1.4) * slow, 0.035);
      // steps: far apart, each edge is its own double knock (front wheel, rear wheel); close together they run into the loop
      const here = ctx.world && ctx.world.trackPoint ? ctx.world.trackPoint(st.distance || 0) : null, tread = clamp((here && here.tread) || 0.32, 0.2, 3), told = now - stepSeen < 1.5;
      stepHz += (stepRate / Math.max(dt, 0.005) - stepHz) * Math.min(1, dt * 5); stepRate = 0;
      const many = told ? ss(22, 40, stepHz) * 0.8 : ss(7, 12, v / tread);
      set('stairs', crashed ? 0 : chat * many * (0.45 + 0.4 * ss(2, 10, v)), clamp(v / 7 * 0.32 / tread, 0.55, 1.5) * slow, 0.03);
      for (let i = 0; i < 2; i++) {
        const w = wh[i]; if (!w || !w.contact || w.surface !== 'stairs' || crashed || told || v < 0.6 || many > 0.98) { hit[i] = i ? 1.2 : 0.02; continue; }
        const go = v * dt; for (let n = 0; hit[i] < go && n < 4; n++) { shot(pick('step_', 5), (1 - many) * clamp(0.28 + v / 16, 0, 1) * (i ? 1 : 0.75) * rnd(0.7, 1.15), rnd(0.88, 1.14), 0, ride, hit[i] / v); hit[i] += tread * rnd(0.97, 1.03); }
        hit[i] -= go;
      }
      // glove, bar end and tyre dragged along a wall
      rubT -= dt; if (rubT <= 0) rubK = 0; set('wall', crashed ? 0 : rubK * ss(0.5, 7, v) * 0.85, clamp(0.75 + v / 34, 0.75, 1.3) * slow, rubT > 0 ? 0.02 : 0.07);
      if (loops.wall && loops.wall.pan) loops.wall.pan.pan.setTargetAtTime(rubSide * 0.6, now, 0.05);
      const rough = { dirt: 0.32, stairs: 1, wood: 0.22, metal: 0.12, asphalt: 0.05, concrete: 0.08 }[surf] || 0.1;
      set('chain', crashed ? 0 : load * rough * ss(2, 11, v) * 0.75, clamp(0.75 + v / 30, 0.7, 1.3) * slow, 0.05);
      const skid = crashed ? 0 : ss(0.12, 0.7, slip) * ss(0.8, 5, v) * load, loose = surf === 'dirt' ? 1 : 0.55;
      set('skid_loose', skid * loose, clamp(0.75 + v / 26, 0.7, 1.35) * slow, 0.03);
      set('skid_hard', surf === 'dirt' || stairs ? 0 : skid * 0.42 * ss(0.4, 0.9, slip), clamp(0.82 + v / 60, 0.8, 1.1) * slow, 0.04);

      // drivetrain: the hub buzzes only while coasting, and keeps going in the air
      pedal = Math.max(0, pedal - dt); hubV += ((crashed ? 0 : pedal > 0 ? 0 : 1) - hubV) * Math.min(1, dt * 14);
      const fast = ss(4, 7, v), hub = hubV * ss(0.6, 2.5, v) * (load ? 0.36 : 0.62);
      set('drive', crashed ? 0 : clamp(pedal * 4, 0, 1) * 0.6 * ss(0.3, 3, v), clamp(0.7 + v / 22, 0.7, 1.35) * slow, 0.05);
      set('hub_slow', hub * (1 - fast), clamp(v / 3, 0.3, 2.4) * slow); set('hub_fast', hub * fast, clamp(v / 9, 0.4, 2) * slow);

      // brakes: rub always, squeal only when hard and only some of the time
      const b = crashed ? 0 : clamp(typeof st.brake === 'object' && st.brake ? Math.max(st.brake.front || 0, st.brake.rear || 0) : st.brake || 0, 0, 1) * ss(0.5, 3, v);
      if (b > 0.55) squeal = Math.min(1, squeal + dt * (v > 6 ? 1.6 : 0.6)); else squeal = Math.max(0, squeal - dt * 5);
      set('brake_rub', b * 0.5, clamp(0.8 + v / 40, 0.8, 1.2) * slow); set('brake_squeal', squeal * squeal * b * 0.34 * (skid > 0.6 ? 0.4 : 1), clamp(0.93 + v * 0.006, 0.9, 1.06) * slow, 0.06);

      // stones hitting the frame
      stoneT -= dt * load * v * ({ dirt: 0.22, asphalt: 0.04, concrete: 0.035 }[surf] || 0) * (1 + slip * 3);
      if (stoneT < 0) { stoneT = rnd(0.4, 1.8); if (v > 4 && !crashed) shot(pick('stone_', 3), rnd(0.12, 0.45), rnd(0.75, 1.3), rnd(-0.4, 0.4)); }
      // the rider gets out of breath
      breathe -= dt * (v > 5 && st.phase === 'racing' ? 1 : 0); if (breathe < 0) { breathe = rnd(1.5, 2.6); shot('breath', rnd(0.05, 0.11), rnd(0.8, 0.95)); }

      // street and people
      const narrow = (here && here.width) || 4;
      const shut = room ? clamp((4.2 - room.l - room.r) / 2.6, 0, 1) : clamp((5.2 - narrow) / 3, 0, 0.8);   // both sides walled in
      if (wet) wet.gain.setTargetAtTime((0.05 + 0.95 * shut) * 0.34, now, 0.18);
      if (slap && room && (slapIn -= dt) <= 0) {
        slapIn = 0.05; const f = 0.42 * shut;
        for (const s of ['l', 'r']) { const d = Math.min(room[s], 4), e = slap[s]; e.d.delayTime.setTargetAtTime(clamp(2 * d / 343, 0.0015, 0.03), now, 0.06); e.g.gain.setTargetAtTime(room[s] > 4 ? 0 : 0.62 / (1 + d * 0.9), now, 0.06); e.cross.gain.setTargetAtTime(f, now, 0.1); }
      }
      set('ambience', 0.9 - 0.45 * clamp(w, 0, 1), 1, 0.3);
      crowdSpots(); cheer *= Math.exp(-dt * (fin > 0 ? 0.15 : 0.42)); tension *= Math.exp(-dt * 0.8); fin = Math.max(0, fin - dt);
      let near = null, nd = 1e9, level = 0, pan = 0;
      if (spots) for (const s of spots) {
        const [p, d] = side(s.p); const g = s.k / (1 + (d / 7) ** 2); level += g; pan += g * p; if (d < nd) { nd = d; near = s; }
        if (d < 11 && !s.seen) { s.seen = true; const x = Math.random(); if (v > 3) { if (x < 0.4) shot('bell', 0.22 * s.k, rnd(0.7, 0.95), p, place, rnd(0, 0.2)); else if (x < 0.62) shot('horn', 0.28 * s.k, rnd(0.85, 1.1), p, place); cheer = Math.min(1.4, cheer + 0.25); } }
        else if (d > 60) s.seen = false;
      }
      level = clamp(level, 0, 1.3); pan = level > 0.01 ? clamp(pan / level, -0.85, 0.85) : 0;
      const open = 700 + 9000 * clamp(level, 0, 1), base = menu || count ? 0.25 : 0;
      for (const [n, g] of [['crowd', clamp(level * (0.5 + 0.5 * cheer) + base * 0.35 + 0.05 * cheer + tension * 0.15, 0, 1.3)], ['applause', clamp((level * 0.8 + 0.06) * cheer * (1 - tension), 0, 1.2)]]) {
        set(n, g, 1 + 0.05 * clamp(cheer, 0, 1), 0.12); const l = loops[n]; if (l) { l.lp.frequency.setTargetAtTime(open, now, 0.1); if (l.pan) l.pan.pan.setTargetAtTime(pan, now, 0.05); }
      }
      // one drum group, heard from streets away before you reach it
      if (!drums && spots && spots.length) drums = spots[Math.min(spots.length - 1, Math.max(1, Math.floor(spots.length * 0.45)))];
      if (drums) { const [p, d] = side(drums.p), l = loops.samba; set('samba', clamp(0.75 / (1 + (d / 16) ** 1.5) + (menu ? 0.12 : 0), 0, 0.8), 1, 0.12); if (l) { l.lp.frequency.setTargetAtTime(350 + 8000 / (1 + (d / 14) ** 2), now, 0.1); if (l.pan) l.pan.pan.setTargetAtTime(p * 0.7, now, 0.05); } }
    },
    dispose() { dead = true; for (const [t, n, f] of listen) t.removeEventListener(n, f); if (ac) ac.close().catch(() => {}); },
  };
}
