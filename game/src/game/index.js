import { TRICKS } from '../core/bike.js';
import { KITS } from '../core/rider.js';
import { ACHIEVEMENTS, MISSIONS, missionTier, missionXp, freshRun, xpFor, GEAR, KIT_LEVEL, MEDALS } from './data.js';
import { openSave } from './save.js';
import { createControls } from './controls.js';

const fmt = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2).replace('.', ',')}`; };
const num = (n) => Math.round(n).toLocaleString('pt-BR'), day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const btn = (text, cls, fn) => { const b = h('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };

export function createGame(ctx, { bike, race, input, state, rider, clean }) {
  const { events, world } = ctx, ui = document.getElementById('ui'), store = openSave(() => { checkTrack(); applyGear(); if (screen === 'menu') menu(); });
  const S = () => store.data, emit = (t, d = {}) => events.dispatchEvent(new CustomEvent(t, { detail: d })), sound = (kind) => emit('ui', { kind });
  const L = race.finishAt - race.startAt, M = world.medals || { bronze: L / 8.5, silver: L / 10.75, gold: L / 11.7, legend: L / 12.6 }, STYLE = world.styleMedals || { bronze: L * 6, silver: L * 14, gold: L * 28, legend: L * 55 };
  const medalTime = (t) => (t <= M.legend ? 4 : t <= M.gold ? 3 : t <= M.silver ? 2 : t <= M.bronze ? 1 : 0), medalStyle = (p) => (p >= STYLE.legend ? 4 : p >= STYLE.gold ? 3 : p >= STYLE.silver ? 2 : p >= STYLE.bronze ? 1 : 0);
  // Until the player picks a level: everything on for a phone, the usual help elsewhere.
  const assist = () => S().set.assist ?? (input.touch ? 2 : 1);
  let screen = 'menu', run = freshRun(), pot = 0, mult = 1, timer = 0, boost = 0, recent = [], ghost = [], toasts = [], unlocked = false, runKinds = new Set(), stairs = 0, skidT = 0, skidDone = false, manualT = 0, slowT = 0, lastTip = '';

  // --- HUD, built once and only touched when a value changes
  const hud = h('div', 'hud'), put = (el, v) => { if (el._v !== v) { el._v = v; el.textContent = v; } };
  hud.innerHTML = `<div class="line"><i></i><b></b></div><div class="clock"><span class="t">0:00,00</span><span class="d"></span></div><div class="speed"><b>0</b><span>km/h</span></div>
    <div class="combo"><div class="pot"><b></b><em></em></div><i><u></u></i></div><div class="feed"></div><div class="big"></div><div class="tip"></div><button class="pause" aria-label="Menu de pausa">Menu</button>
    <div class="pc-hints" aria-label="Atalhos do teclado">
      <span><kbd>← →</kbd> ou <kbd>A D</kbd> Virar</span>
      <span><kbd>↓</kbd> ou <kbd>S</kbd> Frear</span>
      <span><kbd>Espaço</kbd> Pular</span>
      <span><kbd>Esc</kbd> Menu</span>
    </div>
    <div class="pc-actions">
      <div class="pc-gear" aria-label="Marchas">
        <button type="button" class="pc-shift" data-shift="-1" aria-label="Reduzir marcha">−</button>
        <span class="pc-gear-val">M4/7</span>
        <button type="button" class="pc-shift" data-shift="1" aria-label="Subir marcha">+</button>
      </div>
      <button type="button" class="pc-brake" aria-label="Freio">FREIO</button>
    </div>`;
  const q = (s) => hud.querySelector(s), H = { line: q('.line i'), clock: q('.t'), delta: q('.d'), speed: q('.speed b'), combo: q('.combo'), pot: q('.pot b'), mult: q('.pot em'), bar: q('.combo u'), feed: q('.feed'), big: q('.big'), tip: q('.tip'), gear: q('.pc-gear-val') };
  const pcBrake = q('.pc-brake');
  const setPcBrake = (down) => { input.setBrake?.(down); pcBrake.classList.toggle('down', down); };
  pcBrake.addEventListener('pointerdown', (e) => { e.preventDefault(); setPcBrake(true); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) pcBrake.addEventListener(ev, () => setPcBrake(false));
  hud.querySelectorAll('.pc-shift').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); bike.shiftGear(+b.dataset.shift); }));
  const line = q('.line'); for (const c of race.checkpoints) { const m = h('s'); m.style.left = `${((c - race.startAt) / L) * 100}%`; line.append(m); }
  q('.pause').addEventListener('click', () => pause()); const panel = h('div', 'panel'), toastBox = h('div', 'toasts'); ui.append(hud, panel, toastBox); if (clean) ui.style.display = 'none';
  const ring = input.boostRing.querySelector('circle'), C = 2 * Math.PI * 46; ring.style.strokeDasharray = C;

  const big = (text, sub, cls = '') => { H.big.className = 'big'; void H.big.offsetWidth; H.big.replaceChildren(h('b', '', text)); if (sub) H.big.append(h('span', '', sub)); H.big.className = 'big show ' + cls; };
  const feed = (text, pts) => { const e = h('div', '', text); if (pts) e.append(h('b', '', '+' + num(pts))); H.feed.prepend(e); while (H.feed.children.length > 4) H.feed.lastChild.remove(); setTimeout(() => e.remove(), 2300); };
  const toast = (title, text, cls = '') => { if (race.phase === 'finished' && cls) return; toasts.push([title, text, cls]); if (toasts.length === 1) nextToast(); };
  function nextToast() { if (!toasts.length) return; if (screen === 'results') { toasts = []; return; } const [a, b, c] = toasts[0], e = h('div', 'toast ' + c); e.append(h('b', '', a), h('span', '', b)); toastBox.append(e); setTimeout(() => { e.remove(); toasts.shift(); nextToast(); }, 2600); }

  // --- score: points go to a pot that a crash wipes out; they count once the combo closes
  function award(name, pts, kind, step = 0.5) {
    if (race.phase !== 'racing' || bike.crashed) return; const same = recent.filter((k) => k === kind).length; recent.push(kind); if (recent.length > 6) recent.shift();
    const p = Math.round((pts * Math.max(0.35, 1 - same * 0.2)) / 10) * 10; pot += p; mult = Math.min(8, mult + step * (same > 2 ? 0.4 : 1)); timer = 3.2; run.bestCombo = Math.max(run.bestCombo, Math.floor(mult)); boost = Math.min(1, boost + p / 2600); feed(name, p);
  }
  function bank() { if (pot > 0) { const v = Math.round(pot * mult); run.score += v; run.bestLine = Math.max(run.bestLine, v); if (v >= 1500) big('+' + num(v), v > 12000 ? 'Que linha!' : v > 5000 ? 'Linha pesada' : 'Combo garantido', 'gain'); sound('bank'); live(); } pot = 0; mult = 1; timer = 0; recent = []; }

  // --- progress
  function live() { // achievements that can fire mid run
    const t = S().totals; for (const a of ACHIEVEMENTS) if (!S().done[a.id]) { const v = Math.max(t[a.stat] || 0, !committed && a.stat in run ? combine(a.stat, t[a.stat] || 0, run[a.stat]) : 0, a.stat === 'variety' ? runKinds.size : 0); if (v >= a.goal) unlock(a); }
  }
  const MAXED = new Set(['bestAir', 'topSpeed', 'bestManual', 'bestCombo', 'bestLine', 'drop', 'medalTime', 'medalStyle']), combine = (k, a, b) => (MAXED.has(k) ? Math.max(a, b) : a + b);
  function unlock(a) { S().done[a.id] = Date.now(); gain += a.xp; got.push(a); toast(a.name, `${a.text}  +${a.xp} XP`, 'won'); sound('achievement'); store.write(); }
  let gain = 0, got = [], committed = true;
  function addXp(n) { const s = S(), ups = []; s.xp += Math.round(n); while (s.xp >= xpFor(s.level)) { s.xp -= xpFor(s.level); s.level++; ups.push(s.level); } s.totals.level = s.level; return ups; }
  const unlocksAt = (l) => [...Object.entries(KIT_LEVEL).filter(([, v]) => v === l).map(([k]) => `Visual ${KITS[k].name}`), ...Object.values(GEAR).flatMap((g) => g.items.filter((i) => i.level === l && l > 1).map((i) => `${g.name}: ${i.name}`))];
  function missions() { // three at a time; a new day renews the ones not done
    const s = S(), today = day(); if (s.daily !== today) { s.daily = today; s.missions = []; const y = new Date(); y.setDate(y.getDate() - 1); s.totals.streak = s.lastDay === day(y) ? s.totals.streak + 1 : s.lastDay === today ? s.totals.streak : 1; s.lastDay = today; s.totals.days++; store.write(); }
    while (s.missions.length < 3) { const free = MISSIONS.filter(([k]) => !s.missions.some((m) => m.k === k)), [k, tiers] = free[Math.floor(Math.random() * free.length)], tier = missionTier(s.level); s.missions.push({ k, n: tiers[tier], tier }); } return s.missions;
  }
  const missionText = (m) => MISSIONS.find(([k]) => k === m.k)[2](m.n);

  function checkTrack() { // a time only counts on the course it was ridden on; older ones are kept aside
    const s = S(), id = Math.round(world.trackLength); if (s.best.track === id) return;
    if (s.best.time) { s.records = [...(s.records || []), { track: s.best.track || 0, time: s.best.time, score: s.best.score }].slice(-10); s.totals.medalTime = 0; s.totals.medalStyle = 0; }
    s.best = { time: 0, score: 0, ghost: [], splits: [], track: id }; if (s.records) store.write();
  }

  function applyGear() {
    const s = S(), t = { grip: 1, accel: 1, jump: 1, air: 1, tough: 1 }; for (const [k, g] of Object.entries(GEAR)) { const it = g.items.find((i) => i.id === s.gear[k]) || g.items[0]; for (const [a, v] of Object.entries(it.tune)) t[a] *= v; } bike.tune = t; if (rider.kit !== s.gear.kit) rider.setKit(s.gear.kit); rider.mount.kind = s.set.mount; state.settings = s.set; input.configure(s.set);
  }

  // --- screens
  const show = (name, ...els) => { screen = name; panel.className = 'panel ' + name; panel.replaceChildren(...els); hud.classList.toggle('on', name === 'race'); hud.classList.toggle('pc', !input.touch); if (name !== 'race') setPcBrake(false); input.show(name === 'race'); };
  function medal(n) { const e = h('i', 'medal m' + n); e.title = MEDALS[n] || 'sem medalha'; return e; }
  function levelBar() { const s = S(), e = h('div', 'lvl'), b = h('i'), u = h('u'); u.style.width = `${(s.xp / xpFor(s.level)) * 100}%`; b.append(u); e.append(h('b', '', `Nível ${s.level}`), b, h('span', '', `${num(s.xp)} / ${num(xpFor(s.level))} XP`)); return e; }
  function missionList(done = []) { const e = h('ul', 'missions'); for (const m of missions()) { const li = h('li', done.includes(m) ? 'ok' : ''); li.append(h('span', '', missionText(m)), h('b', '', `${missionXp(m.tier)} XP`)); e.append(li); } return e; }
  function commandGuide(paused = false) {
    const guide = h('section', 'commands');
    const assisted = assist(), control = S().set.control || 'stick';
    guide.append(h('h2', '', ['Pilotagem manual', 'Pilotagem assistida', 'Assistência máxima'][assisted]));
    const rows = input.touch ? [
      { stick: ['Direcional', 'Deslize para os lados para virar'], arrows: ['Setas', 'Segure o lado para onde quer virar'], tilt: ['Celular', 'Incline para os lados, como um guidão'] }[control],
      ['Freio', 'Segure para reduzir a velocidade'],
      ['Pulo', 'Toque para saltar ou segure e solte para ir mais alto. No ar, faz a manobra que couber'],
    ] : [
      ['← → ou A D', 'Virar'],
      ['↓ ou S', 'Frear'],
      ['Espaço', 'Toque para saltar ou segure e solte para ir mais alto'],
    ];
    rows.push(['Bicicleta', assisted ? 'Pedala e troca marchas sozinha. ' + (assisted > 1 ? 'Freia nas curvas e segura você na pista.' : 'Ajuda a frear nas curvas.') : 'Pedala sozinha. Você controla a direção e o freio.']);
    if (paused) {
      if (input.touch) rows.push(
        ['Peso', control === 'stick' ? '↑ Inclinar para a frente · ↓ Empinar' : `Arraste no lado ${S().set.lefty ? 'direito' : 'esquerdo'} da tela. ↑ Peso à frente · ↓ Empinar`],
        ['Turbo', 'Segure para usar a carga'],
        ['No ar', `Ou escolha deslizando à ${S().set.lefty ? 'esquerda' : 'direita'}. ↑ Sem as mãos · ↓ Mortal · ← Tailwhip · → Barspin`],
      );
      else rows.push(
        ['Shift / X', 'Turbo / freio'],
        ['W / C', 'Peso à frente / atrás'],
        ['Q / E', assisted ? 'Trocar marcha manualmente por 5 s' : 'Reduzir / subir marcha'],
        ['I J K L', 'Sem as mãos · Tailwhip · Mortal · Barspin'],
        ['Esc / R', 'Continuar / recomeçar'],
      );
    } else rows.push([input.touch ? 'Menu' : 'Esc', 'Pausar e ver manobras']);
    for (const [key, action] of rows) guide.append(h('b', '', key), h('span', '', action));
    return guide;
  }
  function menu() {
    const s = S(), left = h('div', 'left'), right = h('div', 'right'); const title = h('h1', '', 'Ladeira'); const go = btn(input.touch ? 'Start · Descer' : 'Descer', 'go', () => start());
    const rec = h('div', 'rec'); const r = (label, val, m) => { const d = h('div'); d.append(medal(m), h('b', '', val), h('span', '', label)); rec.append(d); }; r('Melhor tempo', s.best.time ? fmt(s.best.time) : '–', s.totals.medalTime); r('Melhor estilo', s.best.score ? num(s.best.score) : '–', s.totals.medalStyle);
    const nav = h('div', 'nav'); nav.append(btn('Garagem', '', () => { sound('tap'); garage(); }), btn(`Conquistas ${Object.keys(s.done).length}/${ACHIEVEMENTS.length}`, '', trophies), btn('Controles', '', () => { sound('tap'); controls.open(menu); }), btn('Ajustes', '', () => settings(menu)));
    left.append(title, rec, go, nav); right.append(commandGuide(), levelBar(), h('h2', '', s.totals.streak > 1 ? `Missões de hoje, ${s.totals.streak} dias seguidos` : 'Missões de hoje'), missionList()); show('menu', left, right);
  }
  const back = (title, fn, ...els) => { const top = h('header'); top.append(btn('Voltar', 'back', () => { sound('back'); fn(); }), h('h2', '', title)); const body = h('div', 'body'); body.append(...els); return [top, body]; };
  function trophies() {
    const s = S(), groups = [...new Set(ACHIEVEMENTS.map((a) => a.group))], out = []; for (const g of groups) { out.push(h('h3', '', g)); const ul = h('ul', 'ach'); for (const a of ACHIEVEMENTS.filter((x) => x.group === g)) { const v = Math.min(1, (s.totals[a.stat] || 0) / a.goal), ok = !!s.done[a.id], li = h('li', ok ? 'ok' : ''), i = h('i'), u = h('u'); u.style.width = `${(ok ? 1 : v) * 100}%`; i.append(u); li.append(h('b', '', a.name), h('span', '', a.text), h('em', '', `${a.xp} XP`), i); ul.append(li); } out.push(ul); }
    show('list', ...back(`Conquistas ${Object.keys(s.done).length} de ${ACHIEVEMENTS.length}`, menu, ...out));
  }
  function garage() {
    const s = S(), out = [h('h3', '', 'Visual')], row = h('div', 'kits'); for (const [k, v] of Object.entries(KITS)) { const lock = s.level < KIT_LEVEL[k], b = btn('', 'kit' + (s.gear.kit === k ? ' sel' : ''), () => { s.gear.kit = k; save(); }); b.disabled = lock; const sw = h('i'); sw.style.background = `linear-gradient(105deg, ${v.jersey} 0 58%, ${v.accent} 58% 80%, ${v.frame} 80%)`; b.append(sw, h('b', '', v.name), h('span', '', lock ? `Nível ${KIT_LEVEL[k]}` : s.gear.kit === k ? 'Em uso' : 'Usar')); row.append(b); } out.push(row);
    for (const [k, g] of Object.entries(GEAR)) { out.push(h('h3', '', g.name)); const r = h('div', 'gear'); for (const i of g.items) { const lock = s.level < i.level, b = btn('', s.gear[k] === i.id ? 'sel' : '', () => { s.gear[k] = i.id; save(); }); b.disabled = lock; b.append(h('b', '', i.name), h('span', '', lock ? `Libera no nível ${i.level}` : i.text)); r.append(b); } out.push(r); }
    const save = () => { store.write(); applyGear(); sound('buy'); garage(); }; const y = panel.querySelector('.body')?.scrollTop || 0, was = screen; show('list', ...back('Garagem', menu, ...out)); screen = 'garage'; if (was === 'garage') panel.querySelector('.body').scrollTop = y;
  }
  function settings(from) {
    const s = S().set, out = [], opt = (label, key, list, after) => { const f = h('div', 'opt'), r = h('div', 'seg'); f.append(h('b', '', label), r); for (const [v, t] of list) r.append(btn(t, s[key] === v ? 'sel' : '', () => { s[key] = v; store.write(); applyGear(); sound('tap'); after?.(v); settings(from); })); out.push(f); };
    opt('Som', 'volume', [[0, 'Mudo'], [0.4, 'Baixo'], [0.8, 'Alto']]); opt('Câmera', 'mount', [['helmet', 'Capacete'], ['chest', 'Peito']]); opt('Tremor da câmera', 'shake', [[0.35, 'Leve'], [1, 'Real']]); { const f = h('div', 'opt'), r = h('div', 'seg'); f.append(h('b', '', 'Direção e assistência'), r); r.append(btn('Abrir controles', '', () => { sound('tap'); controls.open(() => settings(from)); })); out.push(f); }
    opt('Gráficos', 'quality', [['auto', 'Auto'], ['low', 'Leve'], ['medium', 'Médio'], ['high', 'Alto']], (v) => { try { v === 'auto' ? localStorage.removeItem('ladeira.q') : localStorage.setItem('ladeira.q', v); } catch {} out.changed = true; toast('Gráficos', 'Vale quando o jogo abrir de novo'); });
    const display=h('div','opt'),sizes=h('div','seg'),size=h('span','',ctx.renderSize());
    size.id='render-size';
    sizes.id='resolution-options';
    display.append(h('b','','Resolução'),sizes);
    for(const [mode,title] of [['auto','Auto'],['1080p','1080p'],['2K','2K'],['4K','4K']]){
      const button=btn(title,mode===ctx.resolution.mode?'sel':'',()=>{
        ctx.selectResolution(mode);
        for(const entry of sizes.children){
          entry.classList.toggle('sel',entry===button);
          entry.setAttribute('aria-pressed',entry===button);
        }
        sound('tap');
      });
      button.setAttribute('aria-pressed',mode===ctx.resolution.mode);
      sizes.append(button);
    }
    const activeQuality={low:'Leve',medium:'Médio',high:'Alto'}[ctx.quality];
    const note=h('p','keys',activeQuality+(ctx.isFluid?' · Fluido':'')+' · ');
    note.append(size,ctx.resolution.minimumPixels?' · Auto usa no mínimo os pixels de 1080p.':' · Auto acompanha a janela.',' Resoluções fixas podem exibir faixas.');
    out.push(display,note);
    const f = h('div', 'opt'), r = h('div', 'seg'); f.append(h('b', '', 'Desempenho'), r); r.append(btn('Testar por 1 minuto', '', () => { home(); api.onPause(false); api.benchmark?.(); })); out.push(f);
    show('list', ...back('Ajustes', from, ...out, h('p', 'keys', 'Materiais e panoramas • Poly Haven (CC0)')));
  }
  function pause() { if (screen !== 'race' || race.phase === 'finished') return; clearTimeout(waiting); api.onPause(true); bike.preload = bike.jumpBuffer = bike.brakePressure = 0; sound('pause'); const box = h('div', 'box'); box.append(h('h2', '', 'Pausado'), btn(input.touch ? 'Start · Continuar' : 'Continuar', 'go', resume), btn('Recomeçar', '', () => { api.onPause(false); start(); }), btn('Controles', '', () => controls.open(pauseScreen)), btn('Ajustes', '', () => settings(pauseScreen)), btn('Sair', '', () => { api.onPause(false); home(); })); show('pause', box, commandGuide(true)); }
  let waiting = 0, awake = null;
  // Full screen, no turning of the picture while the phone is leaned, and no dimming while nobody touches it.
  function full() {
    const el = document.documentElement, turn = screenLock; if (!input.touch) return;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(turn).catch(() => {}); else turn();
    if (!awake || awake.released) navigator.wakeLock?.request('screen').then((w) => { awake = w; }).catch(() => {});
  }
  function screenLock() {
    const o = globalThis.screen.orientation; if (!o?.lock) return;
    try { if (S().set.control === 'tilt') o.lock(o.type).catch(() => {}); else o.unlock(); } catch {}
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && input.touch && race.phase === 'racing') pause(); });
  const pauseScreen = () => { screen = 'race'; pause(); }, resume = () => {
    show('race'); if (!input.touch || race.phase !== 'racing') return api.onPause(false);
    full(); let n = 3; const tick = () => { if (n) { big(String(n--), '', 'count'); waiting = setTimeout(tick, 550); } else { input.tilt.centre(); api.onPause(false); } }; tick(); // time to get the hands back in place
  }, home = () => { bank(); commit(); store.write(); emit('ui', { kind: 'menu' }); race.menu(); menu(); };

  function start() {
    clearTimeout(waiting);
    if (input.touch && !S().set.control) { sound('tap'); controls.welcome(start); return; } // first ride on a phone
    if (S().set.control === 'tilt' && !input.tilt.live) input.tilt.enable().then((ok) => { if (!ok) toast('Inclinação sem sinal', 'Use o direcional nesta descida'); });
    if (!unlocked) { unlocked = true; emit('unlock'); } sound('start'); applyGear();
    full();
    commit(); missions(); run = freshRun(); committed = false; runKinds = new Set(); pot = 0; mult = 1; timer = 0; boost = 0; ghost = []; recent = []; stairs = 0; skidT = 0; manualT = 0; gain = 0; got = []; S().totals.runs++; H.feed.replaceChildren(); H.big.className = 'big'; put(H.delta, ''); panel.replaceChildren(); show('race'); race.start();
  }

  function finish() {
    bank(); const s = S(), t = s.totals, time = race.time, pbT = !s.best.time || time < s.best.time, pbS = run.score > s.best.score, old = s.best.time, mt = medalTime(time), ms = medalStyle(run.score);
    Object.assign(run, { time, finished: 1, medalTime: mt, medalStyle: ms, noCrash: run.crashes ? 0 : 1 }); t.finishes++; if (run.brakeTime < 2) t.noBrake++; if (pbT && old) t.pb++; t.bestScore = Math.max(t.bestScore, run.score); t.variety = Math.max(t.variety, runKinds.size);
    commit(); const doneM = s.missions.filter((m) => run[m.k] >= m.n); if (pbT) Object.assign(s.best, { time, ghost: ghost.map((x) => +x.toFixed(2)), splits: race.splits.map((x) => +x.toFixed(2)) }); if (pbS) s.best.score = run.score; t.missions += doneM.length; live();
    const rows = [['Descida completa', 80], ['Estilo', Math.round(Math.min(700, run.score / 50))], ['Medalha de tempo', [0, 80, 160, 300, 500][mt]], ['Medalha de estilo', [0, 80, 160, 300, 500][ms]], ['Sem cair', run.noCrash ? 100 : 0], ['Missões', doneM.reduce((a, m) => a + missionXp(m.tier), 0)], ['Conquistas', gain]].filter((r) => r[1]), total = rows.reduce((a, r) => a + r[1], 0);
    const from = { level: s.level, xp: s.xp }, ups = addXp(total); live(); store.write(); setTimeout(() => { if (race.phase === 'finished' && screen === 'race') results({ time, mt, ms, pbT, pbS, old, rows, total, ups, doneM, from }); }, 1700); setTimeout(() => sound(mt ? 'medal' : 'back'), 1700);
  }
  function commit() { if (committed) return; committed = true; const t = S().totals; for (const [k, v] of Object.entries(run)) if (k in t && k !== 'score') t[k] = combine(k, t[k], v); }
  function results(r) {
    const s = S(), left = h('div', 'left'), right = h('div', 'right'), top = h('div', 'time'); top.append(medal(r.mt), h('b', '', fmt(r.time))); const d = r.old ? r.time - r.old : 0;
    const next = r.mt < 4 ? [M.bronze, M.silver, M.gold, M.legend][r.mt] : 0; left.append(top, h('p', 'note', r.pbT ? (r.old ? `Recorde seu, ${Math.abs(d).toFixed(2).replace('.', ',')} s mais rápido` : 'Primeiro tempo marcado') : `${d.toFixed(2).replace('.', ',')} s atrás do seu melhor`));
    if (next) left.append(h('p', 'next', `Faltam ${(r.time - next).toFixed(2).replace('.', ',')} s para ${['o bronze', 'a prata', 'o ouro', 'virar lenda'][r.mt]}`)); const st = h('div', 'style'); st.append(medal(r.ms), h('b', '', num(run.score)), h('span', '', r.pbS ? 'pontos de estilo, recorde' : 'pontos de estilo')); left.append(st);
    const nav = h('div', 'nav'); nav.append(btn('Menu', '', home), btn('Garagem', '', () => { home(); garage(); })); left.append(btn('De novo', 'go', start), nav);
    const ul = h('ul', 'xp'); r.rows.forEach(([a, b], i) => { const li = h('li'); li.style.animationDelay = `${i * 90}ms`; li.append(h('span', '', a), h('b', '', '+' + num(b))); ul.append(li); }); right.append(levelBar(), ul);
    const u = right.querySelector('u'), to = u.style.width; u.style.width = r.ups.length ? '0%' : `${(r.from.xp / xpFor(r.from.level)) * 100}%`; requestAnimationFrame(() => requestAnimationFrame(() => (u.style.width = to)));
    if (r.ups.length) { const un = r.ups.flatMap(unlocksAt); right.append(h('p', 'up', `Você chegou ao nível ${s.level}${un.length ? `. Liberou: ${un.join(', ')}` : ''}`)); sound('level'); }
    if (got.length) right.append(h('p', 'won', `${got.length > 1 ? 'Conquistas novas' : 'Conquista nova'}: ${got.map((a) => a.name).join(', ')}`));
    right.append(h('h2', '', 'Missões')); const list = missionList(r.doneM); right.append(list); s.missions = s.missions.filter((m) => !r.doneM.includes(m)); missions(); store.write(); show('results', left, right);
  }

  // --- what happened on the bike
  const on = (t, f) => events.addEventListener(t, (e) => f(e.detail || {}));
  on('trick', (d) => { if (race.phase !== 'racing') return; run.tricks++; run[d.kind]++; runKinds.add(d.kind); award(d.name, d.points * Math.min(1.2, 0.35 + bike.airTime * 0.75), d.kind, 0.75); live(); });
  on('land', (d) => { if (race.phase !== 'racing') return; run.air += d.air; run.bestAir = Math.max(run.bestAir, d.air); run.drop = Math.max(run.drop, d.drop); if (d.air > 0.55) { run.jumps++; award(`${d.air.toFixed(1).replace('.', ',')} s no ar`, 130 * Math.pow(d.air, 1.6), 'air'); } if (d.clean && d.air > 0.4) { run.clean++; award('Pouso limpo', 90, 'clean', 0.25); } live(); });
  on('nearmiss', () => { if (race.phase !== 'racing') return; run.near++; award('Raspando', 90, 'near', 0.35); });
  on('crash', () => { if (race.phase !== 'racing') return; run.crashes++; if (pot) big('Combo perdido', `${num(pot * mult)} pontos`, 'loss'); pot = 0; mult = 1; timer = 0; recent = []; boost *= 0.5; live(); });
  const buzz = (ms) => { if (input.touch && S().set.haptic) try { navigator.vibrate?.(ms); } catch {} };
  on('crash', () => race.phase === 'racing' && buzz([90, 40, 60])); on('land', (d) => race.phase === 'racing' && d.impact > 2 && buzz(Math.min(45, Math.round(d.impact * 5))));
  on('scrape', (d) => race.phase === 'racing' && buzz(Math.min(30, 8 + Math.round(d.impact * 4)))); on('jump', () => race.phase === 'racing' && buzz(10)); on('checkpoint', () => buzz(20));
  on('prepare', () => { input.tilt.centring = true; }); on('start', () => { input.tilt.centring = false; });
  on('countdown', ({ n }) => big(String(n), '', 'count')); on('start', () => big('Vai', '', 'count')); on('finish', () => { slowT = 0.9; finish(); });
  on('checkpoint', ({ index, time }) => { const b = S().best.splits?.[index]; if (b) { const d = time - b; big(`${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2).replace('.', ',')}`, `Setor ${index + 1}`, d < 0 ? 'gain' : 'loss'); } else big(fmt(time), `Setor ${index + 1}`); boost = Math.min(1, boost + 0.15); });
  on('gear', ({ gear }) => put(H.gear, `M${gear}/7`));
  addEventListener('keydown', (e) => { if (e.repeat) return; if (e.code === 'Escape') { if (screen === 'race') pause(); else if (screen === 'pause') resume(); } if (e.code === 'KeyR' && (screen === 'race' || screen === 'results')) start(); if (e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON' && (screen === 'menu' || screen === 'results')) start(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && race.phase === 'racing') pause(); });
  panel.addEventListener('pointerdown', () => { if (!unlocked) { unlocked = true; emit('unlock'); } });

  function tips() { // one short hint at a time, only until it has been done once
    const s = S().tips, thumb = S().set.lefty ? 'direito' : 'esquerdo', T = input.touch, ahead = race.phase === 'racing'; let t = '';
    if (race.phase === 'countdown' && T && input.tilt.live && S().set.control === 'tilt') t = 'Segure firme: esta posição é o centro'; else if (race.phase === 'countdown' && !s.steer) t = T ? (S().set.control === 'arrows' ? 'Segure as setas para virar' : `Arraste o polegar ${thumb} para virar`) : '← → para virar • ↓ para frear';
    else if (ahead && !s.trick && bike.airTime > 0.12) t = T ? 'Toque em Manobra' : 'K, J, L ou I: manobra'; else if (ahead && !s.jump && race.time > 5 && bike.grounded) t = T ? 'Toque em Pulo para saltar' : 'Toque na barra de espaço para saltar'; else if (ahead && !assist() && !s.weight && bike.onStairs > 0.5) t = T ? `Escada: puxe o polegar ${thumb} para baixo` : 'Escada: segure C para jogar o peso atrás'; else if (ahead && !s.boost && boost > 0.5) t = T ? 'Segure Turbo para gastar a adrenalina' : 'Shift gasta a adrenalina'; else if (ahead && !s.manual && s.jump && s.trick && race.time > 25) t = T ? `Puxe o polegar ${thumb} para baixo: empinar` : 'Segure C para empinar';
    if (t !== lastTip) { lastTip = t; put(H.tip, t); H.tip.classList.toggle('on', !!t); }
  }
  on('jump', () => (S().tips.jump = 1));

  const controls = createControls({ h, btn, show, back, store, input, sound, assist, apply: applyGear });
  controls.menu = menu;

  const api = {
    get assistLevel() { return assist(); },
    slowmo: false, onPause() {}, menu, start, results, store, get run() { return run; }, get screen() { return screen; },
    ready() { checkTrack(); applyGear(); menu(); },
    tryTrick(k) { if (bike.startTrick(k)) { S().tips.trick = 1; } },
    boost(dt, want) { const go = want && boost > 0.02 && !bike.crashed; bike.boosting = go; if (go) { boost = Math.max(0, boost - dt / 3.4); run.boost += dt; S().tips.boost = 1; } },
    update(dt, real) {
      slowT = Math.max(0, slowT - real); api.slowmo = slowT > 0; state.combo = mult; state.boost = boost; if (screen !== 'race') return;
      const kmh = bike.speed * 3.6; if (race.phase === 'racing') {
        if (Math.abs(bike.steer) > 0.05) S().tips.steer = 1; run.topSpeed = Math.max(run.topSpeed, kmh); run.metres += bike.speed * dt; if (state.brake > 0.2) run.brakeTime += dt;
        const g = Math.floor((race.s - race.startAt) / 10); while (ghost.length <= g) ghost.push(race.time);
        if (bike.manual > 0.45 && !bike.crashed) { manualT += dt; pot += 170 * dt; timer = Math.max(timer, 1.5); S().tips.manual = 1; } else if (manualT > 0) { run.manual += manualT; run.bestManual = Math.max(run.bestManual, manualT); if (manualT > 0.9) award('Manual', 120 * manualT, 'manual'); manualT = 0; }
        if (bike.skid > 0.45 && bike.grounded && bike.speed > 4) { skidT += dt; if (skidT > 0.5 && !skidDone) { skidDone = true; run.skids++; award('Derrapada', 120, 'skid', 0.35); } } else if (bike.skid < 0.2) { skidT = 0; skidDone = false; }
        if (state.surface === 'stairs' && bike.grounded) stairs += dt; else if (stairs > 0 && bike.grounded) { if (stairs > 0.7) { run.stairs++; award('Escadaria', 110 * stairs, 'stairs'); } stairs = 0; }
        if (bike.weight > 0.8) S().tips.weight = 1; if (kmh > 56) { boost = Math.min(1, boost + dt * 0.035); if (pot) timer = Math.max(timer, 0.6); } if (pot) { if (bike.grounded && manualT === 0) timer -= dt; if (timer <= 0) bank(); }
      }
      hud.classList.toggle('pc', !input.touch); input.setAir(race.phase === 'racing' && bike.airTime > .12 && !bike.crashed);
      put(H.clock, fmt(race.time)); put(H.speed, String(Math.round(kmh))); put(H.gear, `${assist() && bike.shiftDelay <= .4 ? 'A' : 'M'}${bike.gear}/7`); H.line.style.transform = `scaleX(${Math.min(1, Math.max(0, (race.s - race.startAt) / L)).toFixed(3)})`;
      const gh = S().best.ghost, gi = ghost.length - 1; if (gh?.length > gi && gi > 1) { const d = ghost[gi] - gh[gi]; put(H.delta, `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(1).replace('.', ',')}`); H.delta.classList.toggle('good', d < 0); }
      H.combo.classList.toggle('on', pot > 0); if (pot > 0) { put(H.pot, num(pot)); put(H.mult, `x${(Math.floor(mult * 2) / 2).toLocaleString('pt-BR')}`); H.bar.style.transform = `scaleX(${Math.min(1, timer / 3.2).toFixed(2)})`; }
      ring.style.strokeDashoffset = (C * (1 - boost)).toFixed(0); input.boostRing.classList.toggle('ready', boost > 0.25); tips();
    },
  };
  return api;
}
