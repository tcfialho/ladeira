import {createResolution} from './resolution.js';
import * as THREE from 'three';
import { MODULES } from './modules.js';
import { param, flag } from './params.js';
import { createAssets } from './assets.js';
import { Bike, TRICKS } from './bike.js';
import { Race } from './race.js';
import { assistRider, pickTrick, shiftForSpeed } from './handling.js';
import { createInput } from './input.js';
import { createRider } from './rider.js';
import { createPerf, pickQuality } from '../perf/index.js';
import { createGame } from '../game/index.js';

const $ = (id) => document.getElementById(id);
const events = new EventTarget(), clean = flag('clean'), debug = flag('debug'), shot = param('shot');
const errors = [];

async function loadModule(name, ctx) {
  const list = (k) => (param(k) || '').split(','), useReal = list('real').includes(name) || (MODULES[name] === 'real' && !list('stub').includes(name));
  if (useReal) {
    try { return { api: await (await import(`../${name}/index.js`)).create(ctx), real: true }; }
    catch (e) { errors.push(`${name}: ${e.message}`); console.error(`module ${name} failed, using the stub`, e); if (name === 'world') while (ctx.scene.children.length) ctx.scene.remove(ctx.scene.children[0]); }
  }
  return { api: await (await import(`./stubs/${name}.js`)).create(ctx), real: false };
}

async function boot() {
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  const quality = pickQuality(renderer.getContext(), param('q'));
  const resolution=createResolution(renderer,quality);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.info.autoReset = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.05, 1500);
  camera.rotation.order = 'YXZ'; scene.add(camera);
  const bar = $('bar'), base = new URL('../../assets/', import.meta.url).href;
  let shownP = 0; const assets = createAssets(base, renderer, (d, n) => { shownP = Math.max(shownP, 0.9 * d / Math.max(n, 6)); bar.style.transform = `scaleX(${shownP})`; });
  const isFluid = quality === 'high' && flag('fluido');
  const ctx = { resolution, isFluid, THREE, scene, camera, renderer, quality, events, assetBase: base, assets, world: null };

  const w = await loadModule('world', ctx); const world = (ctx.world = w.api);
  const bike = new Bike(world, events), race = new Race(world, bike, events);
  const rider = await createRider(ctx, bike);
  ctx.riderRoot = rider.root;
  const [fxM, lensM] = await Promise.all([loadModule('fx', ctx), loadModule('lens', ctx)]);
  const fx = (ctx.fx = fxM.api), lens = lensM.api; if (lensM.real) renderer.toneMapping = THREE.NoToneMapping;

  const input = createInput($('ui')), state = {
    time: 0, dt: 0, phase: 'menu', position: new THREE.Vector3(), velocity: new THREE.Vector3(), speed: 0, quaternion: new THREE.Quaternion(), forward: new THREE.Vector3(), up: new THREE.Vector3(), accel: new THREE.Vector3(),
    grounded: true, surface: 'concrete', lean: 0, steer: 0, brake: 0, gForce: 1, yaw: 0, pitch: 0, airTime: 0, suspension: { front: 0, rear: 0 }, wheels: bike.wheels, distance: 0, mount: rider.mount, timeScale: 1, crashed: false, combo: 1, boost: 0, shot: shot !== null, raceTime: 0, chatter: 0, skid: 0, gear: bike.gear,
  };
  const game = createGame(ctx, { bike, race, input, state, rider, clean });
  const auto = flag('bot'), botOut = {}, idle = { steer: 0, pitch: 0, brake: 1, jump: false, tricks: [], go: false };
  const perf = createPerf(ctx, { lens, fx, race, state }, { fps: +param('fps') || 0 }); game.benchmark = () => perf.benchmark();
  let paused = false; game.onPause = (v) => { paused = v; };

  let lastTrick = null;
  function sim(dt) {
    const user = input.poll(dt); let ctl = user; user.steer = Math.max(-1, Math.min(1, user.steer * (state.settings?.sense || 1)));
    if (race.phase === 'menu' || auto || shot !== null) ctl = race.bot(botOut);
    else if (race.phase === 'countdown') ctl = { ...idle, steer: user.steer };
    else if (race.phase === 'finished') { ctl = race.bot(botOut); ctl.brake = 1; ctl.go = false; if (race.s > world.trackLength - 3) ctl.steer = 0; }
    if (!auto && (race.phase === 'racing' || race.phase === 'countdown')) {
      for (const d of user.shifts) bike.shiftGear(d);
    }
    user.shifts.length = 0;
    if (user.cancelJump) {
      bike.preload = 0;
      bike.jumpBuffer = 0;
      user.cancelJump = false;
    }
    if (race.phase === 'racing' && !auto && shot === null) {
      for (const t of user.tricks) game.tryTrick(t);
      if (user.touch && user.pressJump) {
        if (bike.crashed) { if (race.crashedFor > .6) race.respawn(); }
        else if (!bike.grounded && bike.airTime > .12 && !bike.trick) {
          const t = pickTrick(bike, TRICKS, lastTrick); if (t) { lastTrick = t; game.tryTrick(t); user.jump = user.tapJump = false; }
        }
      }
      game.boost(dt, user.boost);
      const level = game.assistLevel; bike.help = level;
      if (level) assistRider(user, bike, race, dt, level);
      else if (user.touch && !bike.crashed) shiftForSpeed(bike, dt); // no gear buttons on a phone
    } else bike.boosting = false;
    user.tricks.length = 0; const held = race.phase === 'countdown';
    if (!held) bike.update(dt, ctl); else { const v = bike.vel; v.set(0, 0, 0); bike.update(dt, ctl); v.x = v.z = 0; const p = world.trackPoint(race.startAt).position; bike.pos.x = p.x; bike.pos.z = p.z; }
    race.update(dt);
    const f = bike.wheels[0], r = bike.wheels[1];
    state.time += dt; state.dt = dt; state.phase = bike.crashed && race.phase === 'racing' ? 'crashed' : race.phase; state.position.copy(bike.pos); state.velocity.copy(bike.vel); state.speed = bike.speed; state.quaternion.copy(bike.quat); state.forward.copy(bike.fwd); state.up.copy(bike.up); state.accel.copy(bike.accel);
    state.grounded = bike.grounded; state.surface = r.contact ? r.surface : f.surface; state.lean = bike.lean; state.steer = bike.steer; state.brake = ctl.brake; state.gForce = bike.gForce; state.yaw = bike.yaw; state.pitch = bike.pitch; state.airTime = bike.airTime; state.suspension.front = f.comp; state.suspension.rear = r.comp; state.distance = race.s; state.crashed = bike.crashed; state.raceTime = race.time; state.chatter = bike.chatter; state.skid = bike.skid; state.gear = bike.gear;
    rider.update(dt, state, ctl);
  }
  let volume = -1;
  function present(dt) {
    const v = state.settings?.volume ?? 0.8; if (v !== volume) { volume = v; fx.audio?.setVolume(v); }
    camera.position.copy(rider.mount.position); camera.quaternion.copy(rider.mount.quaternion); camera.updateMatrixWorld();
    world.update?.(dt, state); fx.update?.(dt, state); renderer.info.reset(); lens.render(dt, state);
  }
  const resize = () => {
    resolution.resize();
    lens.resize(canvas.width,canvas.height);
    const status=document.getElementById('render-size');
    if(status)status.textContent=ctx.renderSize();
    if(paused)present(0);
  };
  ctx.renderSize=()=>{
    const size=lens.stats;
    return (size?.renderWidth??canvas.width)+' × '+(size?.renderHeight??canvas.height)+' px';
  };
  ctx.selectResolution=value=>{
    resolution.select(value);
    perf.setAuto(!resolution.fixed);
    resize();
  };
  addEventListener('resize', resize); resize();

  let fps = 30, ms = 0; const dbg = $('debug'); dbg.hidden = !debug;
  window.__game = { perf, ctx, bike, race, state, input, game, sim, present, rider, THREE, stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, quality, s: +race.s.toFixed(1), speed: +bike.speed.toFixed(1), errors }) };
  bar.style.transform = 'scaleX(1)'; race.menu();

  if (shot !== null) {
    document.body.classList.add('shot'); $('load').remove(); const target = Math.max(race.startAt, +shot || 0); race.phase = 'racing'; race.place(Math.max(race.startAt, target - 9), 9);
    for (let i = 0; i < 60 && race.s < target; i++) { sim(1 / 30); world.update?.(1 / 30, state); fx.update?.(1 / 30, state); }
    for (let i = 0; i < 3; i++) present(1 / 30); window.__game.shotReady = true; return;
  }
  // compile shaders before the first frame is shown
  try { await (lens.compile ? lens.compile() : renderer.compileAsync(scene, camera)); } catch {}
  try { await perf.warmup(); } catch (e) { errors.push('warmup: ' + e.message); }
  let last = performance.now(), acc = 0;
  const frame = (now) => {
    requestAnimationFrame(frame); const real = Math.min(0.1, (now - last) / 1000); if (!perf.due(now)) return; last = now;
    fps += (1 / Math.max(real, 1e-3) - fps) * 0.05; if (paused || document.hidden) return;
    state.timeScale += ((game.slowmo ? 0.35 : 1) - state.timeScale) * Math.min(1, real * 6); const dt = Math.min(real, 0.066) * state.timeScale, t0 = performance.now();
    perf.begin(now); sim(dt); present(dt); game.update(dt, real); perf.end(t0); ms += (performance.now() - t0 - ms) * 0.05; acc += real;
    if (debug && acc > 0.4) { acc = 0; const i = renderer.info; dbg.textContent = `${fps.toFixed(0)} fps  js ${ms.toFixed(1)} ms  ${quality}\n${i.render.calls} chamadas  ${(i.render.triangles / 1000).toFixed(0)}k triângulos\n${i.memory.textures} texturas  ${renderer.domElement.width}x${renderer.domElement.height}\n${perf.info}\ns ${race.s.toFixed(0)} m  ${(bike.speed * 3.6).toFixed(0)} km/h  ${state.surface}  ${state.grounded ? 'chão' : 'ar'}${errors.length ? '\n' + errors.join('\n') : ''}`; }
  };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); $('fail').hidden = false; $('fail').querySelector('p').textContent = 'O celular liberou a memória do jogo. Recarregue a página para continuar.'; });
  $('load').classList.add('done'); setTimeout(() => $('load')?.remove(), 900); game.ready(); requestAnimationFrame(frame); window.__game.ready = true; if (flag('bench')) perf.benchmark();
}
boot().catch((e) => { console.error(e); $('fail').hidden = false; $('fail').querySelector('pre').textContent = String(e?.stack || e).slice(0, 600); });
