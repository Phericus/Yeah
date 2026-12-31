// Keybinds (PC), touch controls (mobile) and auto-aim
const touch = window.matchMedia('(pointer: coarse)').matches;

const BIND = (() => {
  const names = { up: 'Up', left: 'Left', down: 'Down', right: 'Right', sprint: 'Sprint', parry: 'Parry', summon: 'Summon', dash: 'Dash', blink: 'Blink', absorb: 'Absorb', homing: 'Homing' };
  const defaults = { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', sprint: 'ShiftLeft', parry: 'KeyF', summon: 'KeyE', dash: 'Space', blink: 'KeyV', absorb: 'KeyQ', homing: 'KeyR' };
  const arrows = { ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right' };
  let map = { ...defaults }, waiting = null;
  try { Object.assign(map, JSON.parse(localStorage.getItem('uhmBinds'))); } catch {}
  const short = code => code.replace(/^Key|^Digit|Left$|Right$/g, '').toUpperCase();

  if (!touch) {
    const box = document.createElement('div');
    box.className = 'binds';
    document.querySelector('#settingsModal .modal-actions').before(box);
    const render = () => {
      box.replaceChildren(...Object.keys(names).map(a => {
        const b = document.createElement('button');
        b.className = 'zoom-opt';
        b.textContent = `${names[a]}: ${waiting === a ? 'press a key' : short(map[a])}`;
        b.onclick = () => { waiting = a; render(); };
        return b;
      }));
    };
    addEventListener('keydown', e => {
      if (!waiting) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.code !== 'Escape') {
        const other = Object.keys(map).find(a => map[a] === e.code);
        if (other) map[other] = map[waiting];      // swap, so no key does two things
        map[waiting] = e.code;
        try { localStorage.setItem('uhmBinds', JSON.stringify(map)); } catch {}
      }
      waiting = null; render();
    }, true);
    render();
  }

  return {
    act: e => Object.keys(map).find(a => map[a] === e.code) || arrows[e.code] || '',
    code: a => map[a],
    label: a => `${short(map[a])} · ${names[a].toUpperCase()}`
  };
})();

const AIM = (() => {
  return {
    // PC: toward the cursor. Mobile: predicted auto-aim that misses on purpose sometimes.
    angle(x, y, speed) {
      if (!touch || !boss?.active) return Math.atan2(mouseWorld.y - y, mouseWorld.x - x);
      const miss = Math.random() < (boss.phase === 2 ? 0.15 : 0.25) ? (Math.random() < .5 ? -1 : 1) * (Math.atan(130 / Math.hypot(boss.x - x, boss.y - y)) + .08) : 0;
      return NET.lead(x, y, speed) + miss;
    }
  };
})();

if (touch) {
  document.body.classList.add('touch');
  const make = (parent, cls, text = '') => parent.appendChild(Object.assign(document.createElement('div'), { className: cls, textContent: text }));
  const screen = document.getElementById('gameScreen');
  const stick = make(screen, 'stick'), knob = make(stick, 'knob'), pad = make(screen, 'pad');
  const press = (a, type) => dispatchEvent(new KeyboardEvent(type, { code: BIND.code(a) }));
  let finger = null;
  const move = e => {
    if (e.pointerId !== finger) return;
    const r = stick.getBoundingClientRect();
    let x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const len = Math.hypot(x, y), max = r.width / 2;
    if (len > max) { x *= max / len; y *= max / len; }
    knob.style.transform = `translate(${x}px, ${y}px)`;
    keys.w = y < -14; keys.s = y > 14; keys.a = x < -14; keys.d = x > 14;
    isSprinting = len > max * 1.25;                 // drag past the ring to sprint
  };
  const stop = e => {
    if (e.pointerId !== finger) return;
    finger = null; knob.style.transform = '';
    keys.w = keys.a = keys.s = keys.d = isSprinting = false;
  };
  stick.onpointerdown = e => { finger = e.pointerId; stick.setPointerCapture(finger); move(e); };
  stick.onpointermove = move;
  stick.onpointerup = stick.onpointercancel = stop;

  const buttons = ['parry', 'dash', 'blink', 'absorb', 'homing', 'summon'].map(a => {
    const b = make(pad, 'act ' + a, a);
    b.onpointerdown = e => {
      e.preventDefault();
      if (a === 'parry' && myPlayer) {               // face the closest incoming bullet
        let best = null, d = Infinity;
        for (const s of bullets) {
          const n = Math.hypot(s.x - myPlayer.x, s.y - myPlayer.y);
          if (!s.fromPlayer && n < d) { best = s; d = n; }
        }
        if (best) { mouseWorld.x = best.x; mouseWorld.y = best.y; }
      }
      press(a, 'keydown');
    };
    b.onpointerup = () => press(a, 'keyup');
    return [a, b];
  });
  setInterval(() => {
    for (const [a, b] of buttons) {
      const left = a === 'parry' ? Math.ceil(Math.max(0, parryCooldownUntil - performance.now()) / 1000) : FX.left(a);
      b.textContent = left > 0 ? left : a;
      b.classList.toggle('wait', left > 0);
    }
    buttons[5][1].hidden = bossPrompt.classList.contains('hidden');
  }, 100);
  addEventListener('load', () => document.querySelector('.zoom-opt[data-zoom="0.7"]').click());
}
