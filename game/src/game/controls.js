// The controls screen: how to steer, how much help, and the first-ride choice on a phone.
const MODES = [
  ['stick', 'Direcional', 'Arraste o polegar para virar'],
  ['arrows', 'Setas', 'Dois botões grandes, esquerda e direita'],
  ['tilt', 'Inclinar o celular', 'Gire o aparelho como um guidão'],
];
const HELP = [
  [2, 'Máxima', 'Segura você na pista, freia nas curvas, alinha os pousos e perdoa pancadas e manobras incompletas. O mortal interrompido ainda derruba.'],
  [1, 'Média', 'Corrige de leve a direção e alivia a velocidade nas curvas.'],
  [0, 'Desligada', 'Direção e freio por sua conta. No celular as marchas continuam automáticas.'],
];

export function createControls({ h, btn, show, back, store, input, sound, assist, apply }) {
  const set = () => store.data.set;
  let gauge = 0, note = '', busy = false;
  const save = (key, value) => { set()[key] = value; store.write(); apply(); sound('tap'); };

  // Tilt is only kept when the sensor answers.
  async function choose(control, redraw) {
    if (busy) return; note = '';
    if (control !== 'tilt') { save('control', control); redraw(); return; }
    busy = true; note = 'Procurando o sensor…'; redraw();
    const ok = await input.tilt.enable(); busy = false;
    if (ok) save('control', 'tilt');
    note = ok ? '' : isSecureContext ? 'O sensor de inclinação não respondeu aqui. Abra o jogo no Chrome do celular e permita o acesso a movimento.' : 'O navegador só libera o sensor de inclinação em endereço https.';
    if (shown) redraw();
  }
  let shown = false;
  function cards(redraw) {
    const row = h('div', 'gear modes');
    for (const [id, name, text] of MODES) {
      const b = btn('', (set().control || 'stick') === id ? 'sel' : '', () => choose(id, redraw)); b.dataset.control = id;
      b.setAttribute('aria-pressed', (set().control || 'stick') === id); b.append(h('b', '', name), h('span', '', text)); row.append(b);
    }
    return row;
  }
  const seg = (label, key, list, redraw, value = set()[key]) => {
    const f = h('div', 'opt'), r = h('div', 'seg'); f.append(h('b', '', label), r);
    for (const [v, t] of list) { const b = btn(t, value === v ? 'sel' : '', () => { save(key, v); redraw(); }); b.setAttribute('aria-pressed', value === v); r.append(b); }
    return f;
  };
  function tester() {
    const box = h('div', 'opt tilt-test'), bar = h('i'), dot = h('u'); bar.append(dot);
    box.append(h('b', '', 'Teste a inclinação'), bar, btn('Centralizar', '', () => { input.tilt.centre(); sound('tap'); }));
    cancelAnimationFrame(gauge); let last = performance.now();
    const draw = (now) => {
      if (!dot.isConnected) return; gauge = requestAnimationFrame(draw);
      input.tilt.update(Math.min(.1, (now - last) / 1000)); last = now;
      dot.style.left = `${50 + 50 * Math.max(-1, Math.min(1, input.tilt.steer * set().sense))}%`;
    };
    gauge = requestAnimationFrame(draw); return box;
  }

  function open(from) {
    const redraw = () => { const y = document.querySelector('.panel .body')?.scrollTop || 0; open(from); document.querySelector('.panel .body').scrollTop = y; };
    const out = [], level = assist(); shown = true;
    if (input.touch) {
      out.push(h('h3', '', 'Como virar'), cards(redraw)); if (note) out.push(h('p', 'keys note', note));
      if (set().control === 'tilt' && input.tilt.live) out.push(tester(), h('p', 'keys', 'O centro é a posição das suas mãos durante a contagem, na largada e ao voltar da pausa.'));
    }
    out.push(h('h3', '', 'Assistência'), seg('Direção, freio e equilíbrio', 'assist', HELP.map(([v, t]) => [v, t]), redraw, level), h('p', 'keys', HELP.find(([v]) => v === level)[2]));
    out.push(h('h3', '', 'Ajuste fino'), seg('Sensibilidade da direção', 'sense', [[0.8, 'Suave'], [1, 'Normal'], [1.25, 'Rápida']], redraw));
    if (input.touch) out.push(
      seg('Tamanho dos botões', 'pad', [[0.85, 'Menor'], [1, 'Normal'], [1.2, 'Maior']], redraw),
      seg('Botões de ação', 'lefty', [[0, 'À direita'], [1, 'À esquerda']], redraw),
      seg('Vibração', 'haptic', [[1, 'Ligada'], [0, 'Desligada']], redraw));
    show('list', ...back('Controles', () => { shown = false; note = ''; from(); }, ...out));
  }

  // Shown once, before the first ride on a phone.
  function welcome(go) {
    const redraw = () => welcome(go); shown = true;
    const start = btn('Descer', 'go', () => { if (busy) return; shown = false; note = ''; if (!set().control) save('control', 'stick'); go(); });
    const out = [cards(redraw)]; if (note) out.push(h('p', 'keys note', note));
    if (set().control === 'tilt' && input.tilt.live) out.push(tester());
    out.push(h('p', 'keys', 'A assistência começa no máximo. Você muda tudo isso em Controles.'), start);
    show('list', ...back('Como você quer virar?', () => { shown = false; note = ''; api.menu?.(); }, ...out));
  }
  const api = { open, welcome, menu: null };
  return api;
}
