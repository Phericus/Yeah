// Abilities, effects and cutscene overlays
const FX = (() => {
  const TAU = Math.PI * 2;
  const A = { // cooldown s, duration s
    dash:   { cd: 1.5, dur: .18 },
    blink:  { cd: 8,  dur: .25 },
    absorb: { cd: 12, dur: 1 },
    homing: { cd: 14, dur: .3 }
  };
  let eaten = 0;
  let ready = {}, until = {}, tags = {}, parts = [], trail = [], dir = { x: 1, y: 0 };
  let title = '', sub = '', titleT = 0, hurt = 0, bars = 0;
  const on = n => performance.now() < (until[n] || 0);

  const sprites = {};
  function glow(color) { // cached once per colour: much cheaper than shadowBlur
    if (sprites[color]) return sprites[color];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = color; g.globalAlpha = .18;
    g.beginPath(); g.arc(32, 32, 30, 0, TAU); g.fill();
    g.globalAlpha = .35; g.beginPath(); g.arc(32, 32, 22, 0, TAU); g.fill();
    g.globalAlpha = 1; g.beginPath(); g.arc(32, 32, 15, 0, TAU); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 6, 0, TAU); g.fill();
    return sprites[color] = c;
  }
  function burst(x, y, color, n = 14, speed = 260) {
    for (let i = 0; i < n && parts.length < 300; i++) {
      const a = Math.random() * TAU, v = speed * (.3 + Math.random());
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: .4 + Math.random() * .4, color });
    }
  }
  const ring = (x, y, color, maxR) => shockwaves.push({ x, y, r: 10, maxR, alpha: .9, color });
  function card(t, s, secs) { title = t; sub = s; titleT = secs; }
  const clampPlayer = () => {
    myPlayer.x = Math.max(RADIUS, Math.min(WORLD.width - RADIUS, myPlayer.x));
    myPlayer.y = Math.max(RADIUS, Math.min(WORLD.height - RADIUS, myPlayer.y));
  };

  function fire(x, y, speed, radius, homing) {
    const a = AIM.angle(x, y, speed) + (homing ? (Math.random() - .5) * .9 : 0);
    const shot = { bid: 's' + Math.random().toString(36).slice(2), x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, radius, color: '#00f5d4', fromPlayer: true, homing, age: 0 };
    bullets.push(shot);
    NET.parry(shot);
  }

  addEventListener('keydown', e => {
    const name = BIND.act(e);
    if (!A[name] || !currentLobby || !myPlayer || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const now = performance.now(), a = A[name];
    if (e.repeat || isDowned || isDead || boss?.cutsceneTimer > 0 || now < (ready[name] || 0)) return;
    ready[name] = now + a.cd * 1000;
    until[name] = now + a.dur * 1000;
    const { x, y, color } = myPlayer;
    if (name === 'dash') burst(x, y, color, 10, 160);
    if (name === 'blink') { // PC: to the cursor. Mobile: the way you're moving.
      const dx = touch ? dir.x * 260 : mouseWorld.x - x, dy = touch ? dir.y * 260 : mouseWorld.y - y;
      const len = Math.hypot(dx, dy) || 1, d = Math.min(260, len);
      burst(x, y, '#9b5de5');
      myPlayer.x += dx / len * d; myPlayer.y += dy / len * d; clampPlayer();
      ring(myPlayer.x, myPlayer.y, '#9b5de5', 90);
    }
    if (name === 'homing' && boss?.active) fire(x, y, 520, 12, true);
    else if (name === 'homing') ready.homing = 0;
    if (name === 'absorb') eaten = 0;
  });

  return {
    on, glow, burst, ring, card,
    reset() { eaten = 0; ready = {}; until = {}; parts = []; trail = []; titleT = hurt = bars = 0; },
    invulnerable: () => on('dash') || on('blink'),
    left: n => Math.max(0, Math.ceil(((ready[n] || 0) - performance.now()) / 1000)),
    hitRadius: () => RADIUS - 3,
    timeScale: () => on('slow') ? .35 : 1,
    absorb(b) { // swallow enemy bullets within 3x the player radius
      if (!on('absorb') || b.fromPlayer || Math.hypot(b.x - myPlayer.x, b.y - myPlayer.y) > RADIUS * 3 + b.radius) return false;
      eaten++; burst(b.x, b.y, '#00f5d4', 3, 90);
      return true;
    },
    hit() { hurt = 1; screenShake = 12; burst(myPlayer.x, myPlayer.y, '#ff4d6d', 24); },
    graze(b) { // Touhou graze: near misses recharge abilities
      b.grazed = true;
      for (const n in ready) ready[n] -= 250;
      burst(b.x, b.y, '#ffffff', 3, 90);
    },
    move(dt, dx, dy) {
      if (dx || dy) { const l = Math.hypot(dx, dy); dir = { x: dx / l, y: dy / l }; }
      if (!on('dash')) return;
      myPlayer.x += dir.x * 1100 * dt; myPlayer.y += dir.y * 1100 * dt; clampPlayer();
    },
    update(dt, now) {
      if (eaten && !on('absorb')) { // release everything as one big orb
        if (boss?.active && !isDowned && !isDead) fire(myPlayer.x, myPlayer.y, 560, Math.min(40, 12 + eaten * 3), false);
        eaten = 0;
      }
      for (const b of bullets) { // homing shots turn slowly, so they can still miss
        if (!b.homing || !boss?.active || b.age > 2.5) continue;
        const cur = Math.atan2(b.vy, b.vx), d = normalizeAngleDiff(Math.atan2(boss.y - b.y, boss.x - b.x), cur);
        const a = cur + Math.max(-2.2 * dt, Math.min(2.2 * dt, d)), v = Math.hypot(b.vx, b.vy);
        b.vx = Math.cos(a) * v; b.vy = Math.sin(a) * v;
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .93; p.vy *= .93;
        if ((p.life -= dt) <= 0) parts.splice(i, 1);
      }
      if (on('dash') || isSprinting) trail.push({ x: myPlayer.x, y: myPlayer.y, life: .25 });
      trail = trail.filter(t => (t.life -= dt) > 0);
      hurt = Math.max(0, hurt - dt * 2); titleT = Math.max(0, titleT - dt);
      bars += ((boss?.cutsceneTimer > 0 ? 1 : 0) - bars) * Math.min(1, dt * 7);
      for (const n in A) {
        if (!tags[n]) document.getElementById('skillHud').append(tags[n] = Object.assign(document.createElement('span'), { className: 'skill-tag' }));
        const left = Math.ceil(((ready[n] || 0) - now) / 1000);
        const text = left > 0 ? `${BIND.label(n)} ${left}s` : BIND.label(n);
        if (tags[n].textContent !== text) tags[n].textContent = text;
        tags[n].classList.toggle('active', on(n));
        tags[n].classList.toggle('cooldown', left > 0 && !on(n));
      }
    },
    drawWorld(now) {
      for (const t of trail) {
        ctx.globalAlpha = t.life * 1.6; ctx.fillStyle = myPlayer.color;
        ctx.beginPath(); ctx.arc(t.x, t.y, RADIUS * (.4 + t.life * 2), 0, TAU); ctx.fill();
      }
      for (const p of parts) { ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.color; ctx.fillRect(p.x - 3, p.y - 3, 5, 5); }
      ctx.globalAlpha = 1;
      if (on('absorb')) {
        ctx.strokeStyle = '#00f5d4'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = now / 15;
        ctx.beginPath(); ctx.arc(myPlayer.x, myPlayer.y, RADIUS * 3, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      }
      const t = boss?.active ? boss.cutsceneTimer : 0;
      if (t > 0) { // light rays charging into the boss
        ctx.strokeStyle = boss.phase === 2 ? '#00f5d4' : '#ff4d6d'; ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 24; i++) {
          const a = i * TAU / 24 + now / 900, r = 100 + (i * 37 + 600 - now / 3 % 600) % 320;
          ctx.moveTo(boss.x + Math.cos(a) * r, boss.y + Math.sin(a) * r);
          ctx.lineTo(boss.x + Math.cos(a) * (r + 60), boss.y + Math.sin(a) * (r + 60));
        }
        ctx.stroke();
      }
    },
    drawScreen() {
      const w = canvas.width, h = canvas.height;
      if (hurt > 0) { ctx.strokeStyle = `rgba(255,42,75,${hurt * .6})`; ctx.lineWidth = 60 * hurt; ctx.strokeRect(0, 0, w, h); }
      if (bars > .01) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h * .11 * bars); ctx.fillRect(0, h * (1 - .11 * bars), w, h * .11 * bars); }
      if (titleT > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, titleT * 2); ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.min(64, w / 12)}px 'JetBrains Mono'`;
        ctx.fillText(title, w / 2 + Math.max(0, titleT - 1.8) * 500, h * .72);
        ctx.font = `600 16px 'JetBrains Mono'`; ctx.fillStyle = '#ff8fa3';
        ctx.fillText(sub, w / 2, h * .72 + 34);
        ctx.restore();
      }
    }
  };
})();
