// perf: frame pacing, dynamic resolution, warm-up and the built-in benchmark. See README.md.
import { createMeter } from './meter.js';
import { describe, isPhone, loadTuning, saveTuning } from './device.js';
import { createBench } from './bench.js';
export { pickQuality } from './device.js';

const FIRST = 0.8, FLOOR = 0.65, LAST = 0.5, WINDOW = 45, ROOM = 22, ROOM_LEVEL = 15;

// parts: { lens, fx, race, state }; fps: 0 = decide here
export function createPerf(ctx, parts, { fps = 0 } = {}) {
  const { renderer, scene, camera, quality, events } = ctx, { lens, fx, state } = parts, gl = renderer.getContext(), phone = isPhone();
  // Leave headroom for uneven refresh intervals on high-refresh desktops.
  // High quality already locks resolution and detail independently of this cap.
  const defaultFps = phone ? 30 : quality === 'high' ? 144 : 60;
  const target = 1000 / (fps || defaultFps), meter = createMeter(gl), run = createMeter(gl), seen = loadTuning(gl), known = seen?.level === quality ? seen : null;
  let scale = 1, last = 0, lastRaf = 0, refresh = 16.7, free = false, auto = true, raise = false, cuts = 0, next = known?.next || quality;
  let ceiling = known?.ceiling || 1, topped = seen?.topped || false;   // topped: medium was tried here and was too slow
  const setScale = (s) => { scale = ctx.resolution.fixed ? 1 : Math.max(LAST, Math.min(1, Math.round(s * 20) / 20)); lens.setRenderScale?.(scale); };
  const save = () => saveTuning(gl, { level: next, scale: next === quality ? scale : FIRST, cuts: next === quality ? cuts : 0, ceiling: next === quality ? ceiling : 1, topped });

  // What goes when resolution alone is not enough, in the order set in DECISOES.md. Never: 30 fps pacing, lens shape,
  // hands and bike, hard shadows close by, landing dust, sound.
  const CUTS = [
    () => ctx.world?.setDetail?.(1),   // shadows of plants and of far walls
    () => ctx.world?.setDetail?.(2),   // people and plants past 40 m become pictures
    () => fx.setDensity?.(0.5),
    () => ctx.world?.setDetail?.(3),   // material layers far from the track
  ];
  const cut = () => CUTS[cuts++]();
  const canAdapt=()=>quality!=='high' && !ctx.resolution.fixed;
  auto=canAdapt();
  setScale(auto ? known?.scale || (phone ? FIRST : 1) : 1); while (auto && cuts < Math.min(known?.cuts || 0, CUTS.length)) cut();

  const late = () => target + Math.min(target * 0.3, refresh * 0.6);   // a frame that missed its place on the display
  const riding = () => state.phase === 'racing' || state.phase === 'crashed';
  function govern() {
    if (!auto) return;
    if (raise && !riding()) { raise = false; up(); }
    if (meter.frames < WINDOW && !(meter.frames >= 8 && meter.mean() * meter.frames > 2000)) return;
    const slow = meter.share(late()), busy = meter.busy(0.75), js = meter.js(0.5), mean = meter.mean(); meter.reset();
    if ((slow <= 0.2 && mean <= target * 1.1) || js > target * 0.75) return;             // when the processor is the limit, fewer pixels would not help
    raise = false; ceiling = Math.max(FLOOR, Math.min(ceiling, scale - 0.05));
    const want = Math.min(scale - 0.1, scale * Math.sqrt((target * 0.85) / Math.max(busy, target)));
    if (scale > FLOOR) setScale(Math.max(FLOOR, want));
    else if (cuts < CUTS.length) cut();
    else if (scale > LAST) setScale(want);
    else if (quality === 'medium' && phone) { next = 'low'; topped = true; } // takes effect the next time the game opens
    save();
  }
  // One step per whole run that left room. A bigger picture costs a hitch, so it waits for the menu or the next start.
  function up() {
    if (scale + 0.1 <= ceiling + 1e-3) setScale(scale + 0.1);
    else if (phone && quality === 'low' && scale >= 1 && !topped && run.busy(0.9) <= ROOM_LEVEL) next = 'medium';
    save();
  }
  events?.addEventListener('start', () => { run.reset(); raise = false; });
  events?.addEventListener('finish', () => { raise = auto && !cuts && run.samples > 60 && run.share(late()) < 0.04 && run.busy(0.9) <= ROOM * target / 33.4; });

  const api = {
    meter, target, get late() { return late(); },
    get scale() { return scale; }, get level() { return quality; }, get cuts() { return cuts; }, get refresh() { return refresh; },
    get info() { return `${lens.stats ? `${lens.stats.renderWidth}x${lens.stats.renderHeight}` : '?'}  escala ${scale.toFixed(2)}  ${quality}  cortes ${cuts}  ocupado ${meter.busy(0.5).toFixed(0)} ms`; },
    // False when this display refresh should be skipped. Even spacing looks smoother than a higher, uneven rate.
    due(now) {
      const d = now - lastRaf; lastRaf = now; if (d > 3 && d < 40) refresh += (Math.min(d, refresh * 1.5) - refresh) * 0.05;
      if (free) return !bench.pending;
      if (now - last < target - refresh * 0.5) return false;
      last = now; return true;
    },
    begin(now) { const d = meter.begin(now); if (d > 1000) meter.reset(); if (state.phase === 'racing' && !bench.running) run.begin(now); bench.begin(now); },
    end(t0) { if (bench.running) bench.end(t0); if (!free) { meter.end(t0); if (state.phase === 'racing' && !bench.running) run.end(t0); govern(); } },
    // Benchmark only: serial, uncapped frames, so `busy` is the whole cost of one frame.
    setFree(v) { free = v; }, setAuto(v) { auto = v && canAdapt(); if(ctx.resolution.fixed)setScale(1); meter.reset(); }, setScale,
    // Draws everything once behind the loading screen: uploads all geometry and textures and compiles every pass,
    // which would otherwise stop the picture in the middle of a run.
    async warmup() {
      const touched = [];
      scene.traverse((o) => { if (o.isMesh || o.isPoints) { touched.push(o, o.frustumCulled, o.visible); o.frustumCulled = false; o.visible = true; } });
      try { camera.updateMatrixWorld(); lens.render(1 / 60, state); } finally { for (let i = 0; i < touched.length; i += 3) { touched[i].frustumCulled = touched[i + 1]; touched[i].visible = touched[i + 2]; } }
      const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t = performance.now(); gl.flush();
      while (f && performance.now() - t < 15000 && gl.getSyncParameter(f, gl.SYNC_STATUS) !== gl.SIGNALED) await new Promise((r) => setTimeout(r, 8));
      if (f) gl.deleteSync(f);
    },
    describe: () => describe(gl),
    benchmark: (o) => bench.start(o), get benchRunning() { return bench.running; },
  };
  const bench = createBench(ctx, parts, api);
  return api;
}
