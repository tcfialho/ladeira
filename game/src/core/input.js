import { keySteer } from './handling.js';
import { createTilt } from './tilt.js';
// Touch first: steering by stick, arrows or leaning the phone; buttons and trick swipes on the other half. Keyboard and gamepad too.
export function createInput(root) {
  const isTouchPrimary = () => matchMedia('(pointer: coarse)').matches || (matchMedia('(any-pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
  const st = { steer: 0, pitch: 0, brake: 0, jump: false, boost: false, go: true, tricks: [], shifts: [], touch: isTouchPrimary() };
  const keys = new Set(), stick = { id: null, x0: 0, y0: 0, x: 0, y: 0 }, held = new Map(), tilt = createTilt();
  let control = 'stick', mode = '', lefty = false, arrow = 0, as = 0;
  const el = document.createElement('div'); el.id = 'touch'; el.innerHTML = `
    <div class="stick" aria-hidden="true"><i></i>
      <svg viewBox="0 0 100 100"><path d="M43 14l7-7 7 7M43 86l7 7 7-7M14 43l-7 7 7 7M86 43l7 7-7 7"/></svg>
    </div>
    <div class="arrows" aria-hidden="true"><i><svg viewBox="0 0 100 100"><path d="M60 26L36 50l24 24"/></svg></i><i><svg viewBox="0 0 100 100"><path d="M40 26l24 24-24 24"/></svg></i></div>
    <button class="tb brake" data-b="brake" aria-label="Freio">Freio</button>
    <button class="tb boost" data-b="boost" aria-label="Turbo"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46"/></svg><span>Turbo</span></button>
    <button class="tb jump" data-b="jump" aria-label="Pulo">Pulo</button>`;
  root.append(el);
  const knob = el.querySelector('.stick'), dot = knob.firstElementChild, arrows = el.querySelector('.arrows');
  let jumpPressed = false;
  // Tilt falls back to the stick while the sensor is silent, so the bike can always be steered.
  function setMode() {
    const next = control === 'tilt' && !tilt.live ? 'stick' : control; if (next === mode) return;
    mode = el.dataset.mode = next; centerStick();
  }
  function moveArrows(e) {
    const r = arrows.getBoundingClientRect(); arrow = e.clientX < r.left + r.width / 2 ? -1 : 1;
    arrows.children[0].classList.toggle('down', arrow < 0); arrows.children[1].classList.toggle('down', arrow > 0);
  }
  const inArrows = (e) => { const r = arrows.getBoundingClientRect(), m = 24; return mode === 'arrows' && e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m; };
  function moveStick(e) {
    if (stick.arrows) return moveArrows(e);
    let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0;
    // The base follows a thumb that slides past the rim, so turning back answers at once.
    const past = Math.abs(dx) - stick.radius * 1.15;
    if (past > 0) { stick.x0 += Math.sign(dx) * past; dx -= Math.sign(dx) * past; if (stick.floating) knob.style.left = `${stick.x0}px`; }
    const scale = Math.max(1, Math.hypot(dx, dy) / stick.radius);
    dx /= scale; dy /= scale;
    const axis = (v) => Math.sign(v) * Math.max(0, Math.abs(v) / stick.radius - 0.08) / 0.92;
    stick.x = axis(dx); stick.y = Math.abs(dy) > Math.abs(dx) * .72 ? axis(dy) : 0;
    dot.style.transform = `translate(${dx}px,${dy}px)`;
  }
  function centerStick() {
    Object.assign(stick, { id: null, x: 0, y: 0, arrows: false }); arrow = 0;
    for (const a of arrows.children) a.classList.remove('down');
    knob.style.cssText = ''; dot.style.transform = ''; knob.classList.remove('down');
  }
  const trickFrom = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'whip' : 'bar') : dy > 0 ? 'flip' : 'nohands');
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); st.touch = true; el.classList.add('on');
    const b = e.target.closest('[data-b]');
    if (!b && e.clientX < innerWidth * 0.5 !== lefty) {
      if (stick.id !== null) return;
      if (inArrows(e)) { stick.id = e.pointerId; stick.arrows = true; moveArrows(e); try { el.setPointerCapture(e.pointerId); } catch {} return; }
      const rect = knob.getBoundingClientRect(), radius = rect.width / 2;
      const cx = rect.left + radius, cy = rect.top + radius;
      const fixed = mode === 'stick' && Math.hypot(e.clientX - cx, e.clientY - cy) <= radius;
      Object.assign(stick, { id: e.pointerId, x0: fixed ? cx : e.clientX, y0: fixed ? cy : e.clientY, radius: radius * 0.72, floating: !fixed });
      if (!fixed) knob.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;right:auto;bottom:auto;transform:translate(-50%,-50%)`;
      knob.classList.add('down'); moveStick(e);
    } else held.set(e.pointerId, { b: b?.dataset.b, x: e.clientX, y: e.clientY, used: false, el: b });
    if (b?.dataset.b === 'jump') jumpPressed = true;
    b?.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.id) return moveStick(e);
    const h = held.get(e.pointerId); if (!h || h.used || h.b) return;
    const dx = e.clientX - h.x, dy = e.clientY - h.y; if (Math.hypot(dx, dy) > 38) { h.used = true; st.tricks.push(trickFrom(dx, dy)); }
  });
  const up = (e) => {
    if (e.pointerId === stick.id) centerStick();
    const button = held.get(e.pointerId)?.el;
    if (button?.dataset.b === 'jump' && e.type !== 'pointerup') {
      jumpPressed = false;
      st.cancelJump = true;
    }
    held.delete(e.pointerId);
    if (button && ![...held.values()].some((h) => h.el === button)) button.classList.remove('down');
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(event, up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,textarea')) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return; keys.add(e.code);
    if (e.code === 'Space') jumpPressed = true;
    const t = { KeyI: 'nohands', KeyJ: 'whip', KeyL: 'bar', KeyK: 'flip' }[e.code]; if (t) st.tricks.push(t);
    const sh = { KeyQ: -1, BracketLeft: -1, KeyE: 1, BracketRight: 1 }[e.code]; if (sh) st.shifts.push(sh);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  let ks = 0, padPrev = [], holdBrake = false;
  function resetInput() {
    jumpPressed = false; st.cancelJump = true; keys.clear(); ks = as = 0; holdBrake = false; held.clear(); centerStick(); st.tricks.length = 0; st.shifts.length = 0;
    el.querySelectorAll('.down').forEach((b) => b.classList.remove('down'));
  }
  addEventListener('blur', resetInput);
  addEventListener('resize', centerStick);
  setMode();
  st.poll = (dt) => {
    tilt.update(dt); setMode();
    const k = (...c) => c.some((x) => keys.has(x)), b = (n) => [...held.values()].some((h) => h.b === n);
    const kx = (k('ArrowRight', 'KeyD') ? 1 : 0) - (k('ArrowLeft', 'KeyA') ? 1 : 0); ks = keySteer(ks, kx, dt);
    as = keySteer(as, arrow, dt);
    let steer = mode === 'arrows' ? as || ks : mode === 'tilt' ? (Math.abs(ks) > .02 ? ks : tilt.steer) : stick.id !== null ? Math.sign(stick.x) * Math.pow(Math.abs(stick.x), 1.35) : ks, pitch = stick.id !== null ? -stick.y : (k('ArrowUp', 'KeyW') ? 1 : 0) - (k('KeyC') ? 1 : 0);
    let brake = holdBrake || b('brake') || k('ArrowDown', 'KeyS', 'KeyX') ? 1 : 0, jump = b('jump') || k('Space'), boost = b('boost') || k('ShiftLeft', 'ShiftRight');
    const pad = navigator.getGamepads?.()[0];
    if (pad) {
      const x = pad.axes[0] || 0, y = pad.axes[1] || 0; if (Math.abs(x) > 0.12) steer = Math.sign(x) * (Math.abs(x) - .12) / .88; if (Math.abs(y) > 0.4) pitch = -y;
      brake = Math.max(brake, pad.buttons[6]?.value || 0); jump = jump || pad.buttons[0]?.pressed; boost = boost || pad.buttons[7]?.pressed;
      [[1, 'bar'], [2, 'whip'], [3, 'nohands'], [4, 'flip']].forEach(([i, t]) => { const p = !!pad.buttons[i]?.pressed; if (p && !padPrev[i]) st.tricks.push(t); padPrev[i] = p; });
    }
    // A fast tap can start and finish between two browser frames.
    Object.assign(st, { steer, pitch, brake, jump, boost, tapJump: jumpPressed && !jump, pressJump: jumpPressed, assisted: false });
    jumpPressed = false; return st;
  };
  st.tilt = tilt;
  st.configure = (set) => {
    control = ['stick', 'arrows', 'tilt'].includes(set.control) ? set.control : 'stick'; lefty = !!set.lefty;
    if (control === 'tilt') tilt.resume();
    el.classList.toggle('lefty', lefty); el.style.setProperty('--k', set.pad || 1); setMode();
  };
  const jumpButton = el.querySelector('.jump');
  st.setAir = (v) => { const t = v ? 'Manobra' : 'Pulo'; if (jumpButton.textContent !== t) { jumpButton.textContent = t; jumpButton.setAttribute('aria-label', t); jumpButton.classList.toggle('air', v); } };
  st.setBrake = (v) => { holdBrake = !!v; };
  st.show = (v) => { if (!v) resetInput(); el.style.display = v ? '' : 'none'; if (st.touch) el.classList.add('on'); };
  st.boostRing = el.querySelector('.boost'); st.anyKey = (...c) => c.some((x) => keys.has(x));
  return st;
}
