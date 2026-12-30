// The benchmark: the robot rides for a while as in a normal game, then the same stretch is ridden again with one
// thing switched off at a time, which shows where the time goes on this device. Ends in a page to copy or photograph.
import { createMeter } from './meter.js';

const SETTLE = 700, SPOT = 95;
const h = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; };
const f1 = (x) => x.toFixed(1).replace('.', ',');

export function createBench(ctx, { lens, fx, race, state }, perf) {
  const { renderer, scene } = ctx, m = createMeter(renderer.getContext()); // its own meter: the governor clears the other one as it works
  let running = false, step = -1, since = 0, settled = false, note = null, was = '', result = null, old = null, scales = [], calls = 0, tris = 0, rideMs = 0, partMs = 0;

  const flat = () => { const M = ctx.THREE.MeshBasicMaterial; return (flat.m ||= new M({ color: 0x777777 })); };
  const world = () => { const out = []; scene.traverse((o) => { if (o.isMesh && (o.geometry.attributes.aBake || o.userData.cast)) out.push(o); }); return out; };
  const PARTS = [
    ['Tudo ligado', () => {}, () => {}],
    ['Resolução 60%', () => perf.setScale(0.6), () => perf.setScale(1)],
    ['Sem passada de sombra', () => { renderer.shadowMap.autoUpdate = false; }, () => { renderer.shadowMap.autoUpdate = true; }],
    ['Sem efeitos de lente', () => { if (lens.params) lens.params.enabled = false; }, () => { if (lens.params) lens.params.enabled = true; }],
    ['Sem poeira', () => { if (fx.group) fx.group.visible = false; }, () => { if (fx.group) fx.group.visible = true; }],
    ['Material simples', () => { scene.overrideMaterial = flat(); }, () => { scene.overrideMaterial = null; }],
    ['Sem o morro', () => { for (const o of world()) o.layers.disable(0); }, () => { for (const o of world()) o.layers.enable(0); }],
  ];
  const say = (t) => { note.textContent = t; };

  function next(now) {
    if (step > 0) PARTS[step - 1][2]();
    step++; since = now; settled = false;
    if (step > PARTS.length) { finish(); return; }
    if (step === 1) { result.ride = ride(); old.scale = perf.scale; perf.setAuto(false); perf.setScale(1); perf.setFree(true); m.setFine(true); }
    if (step > 0) { PARTS[step - 1][1](); race.place(SPOT, 9); say(`Teste ${step} de ${PARTS.length}`); }
  }
  function ride() {
    const s = lens.stats || {};
    return { fps: 1000 / m.mean(), p95: m.interval(0.95), p99: m.interval(0.99), worst: m.interval(1), slow: m.share(perf.late), busy: m.busy(0.5), busy95: m.busy(0.95), js: m.js(0.5), js95: m.js(0.95), scale: [Math.min(...scales), Math.max(...scales)], level: perf.level, render: `${s.renderWidth}x${s.renderHeight}`, out: `${s.outWidth}x${s.outHeight}`, calls, tris, refresh: Math.round(1000 / perf.refresh) };
  }

  const api = {
    get running() { return running; }, get pending() { return m.pending; },
    start({ ride: a = 40000, part: b = 2600 } = {}) {
      if (running) return; running = true; rideMs = a; partMs = b; step = -1; result = { v: 1, at: new Date().toISOString(), parts: [] }; scales = [perf.scale]; calls = tris = 0;
      old = { ui: document.getElementById('ui'), scale: perf.scale }; if (old.ui) old.ui.style.display = 'none';
      note = h('div', 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:50;padding:8px 14px;border-radius:6px;background:#141210cc;color:#fff;font:600 15px Barlow,sans-serif;white-space:nowrap'); document.body.append(note);
      race.menu(); m.reset(); say('Medindo a descida. Não toque na tela por 1 minuto.');
      result.device = perf.describe(); next(performance.now());
    },
    begin(now) {
      if (!running) return;
      was = state.phase; state.phase = 'racing';     // dust and lens dirt as in a real run; the race itself stays in the menu state, so nothing is scored
      m.begin(now); const t = now - since;
      if (!settled && t > (step ? SETTLE : 1500)) { settled = true; m.reset(); }
      if (settled && t > (step ? partMs : rideMs) && (m.samples >= 8 || t > 4 * (step ? partMs : rideMs))) {
        if (step) result.parts.push({ name: PARTS[step - 1][0], ms: m.busy(0.5), js: m.js(0.5), n: m.samples });
        next(now);
      }
    },
    end(t0) {
      if (!running) return; m.end(t0); state.phase = was;
      if (step === 0) { const i = renderer.info.render; calls = Math.max(calls, i.calls); tris = Math.max(tris, i.triangles); if (scales[scales.length - 1] !== perf.scale) scales.push(perf.scale); }
    },
  };

  async function finish() {
    running = false; perf.setFree(false); m.setFine(false); perf.setScale(old.scale); perf.setAuto(true); state.phase = was; race.menu();
    result.device = await result.device; note.remove();
    const text = report(result); page(text); window.__bench = result; store({ ...result, text });
  }
  // Kept next to the player's own save, so it does not have to be retyped.
  async function store(r) {
    try { const c = window.claude; if (!c?.use) return; const [db, user] = await Promise.all([c.use('db'), c.use('user')]), id = await user.id(); if (id) await db.doc(`data/users/${id}/bench`).set(JSON.parse(JSON.stringify(r))); } catch {}
  }
  function report({ device: d, ride: r, parts, at }) {
    const base = parts[0]?.ms || 0;
    return [`LADEIRA, teste de desempenho, ${new Date(at).toLocaleString('pt-BR')}`,
      `${d.model}, ${d.os}`, `GPU ${d.gpu}`, `${d.memory ? d.memory + ' GB ou mais, ' : ''}${d.cores} núcleos, tela ${d.screen}, ${r.refresh} Hz`, '',
      `FPS médio ${f1(r.fps)} (meta ${Math.round(1000 / perf.target)})`,
      `Quadros lentos ${f1(r.slow * 100)}%, 5% piores ${f1(r.p95)} ms, 1% piores ${f1(r.p99)} ms, pior ${f1(r.worst)} ms`,
      `Trabalho por quadro ${f1(r.busy)} ms (5% piores ${f1(r.busy95)}), JavaScript ${f1(r.js)} ms (${f1(r.js95)})`,
      `Qualidade ${r.level}, imagem 3D ${r.render}, tela ${r.out}, escala ${f1(r.scale[0] * 100)} a ${f1(r.scale[1] * 100)}%`,
      `Até ${r.calls} chamadas e ${Math.round(r.tris / 1000)} mil triângulos`, '',
      ...parts.map((p, i) => `${p.name}: ${p.n ? f1(p.ms) + ' ms' : 'sem medida'}${i && base && p.n ? ` (${p.ms <= base ? '-' : '+'}${f1(Math.abs(base - p.ms))})` : ''}`)].join('\n');
  }
  function page(text) {
    const box = h('div', 'position:fixed;inset:0;z-index:60;overflow:auto;background:#141210;color:#fff;padding:14px max(16px,env(safe-area-inset-left));font:13px/1.35 Barlow,sans-serif');
    const pre = h('pre', 'margin:0 0 12px;white-space:pre-wrap;font:inherit;columns:2 300px;column-gap:28px;user-select:text;-webkit-user-select:text', text), b = 'min-height:44px;padding:0 18px;margin-right:10px;border:0;border-radius:6px;font:700 16px Barlow,sans-serif;';
    const copy = h('button', b + 'background:#ff4b1f;color:#fff', 'Copiar resultado'), close = h('button', b + 'background:#ffffff24;color:#fff', 'Fechar');
    copy.onclick = async () => {
      let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch {}
      if (!ok) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { ok = document.execCommand('copy'); } catch {} }
      copy.textContent = ok ? 'Copiado' : 'Texto selecionado: segure e copie';
    };
    close.onclick = () => { box.remove(); if (old.ui) old.ui.style.display = ''; };
    box.append(pre, copy, close); document.body.append(box);
  }
  return api;
}
