// One shared boss: the longest-standing player (the host) runs it, everyone else follows.
const NET = (() => {
  let room = null, host = false, offset = 0, volleyId = '', sent = '', lastTick = 0, goal = null;
  const now = () => Date.now() + offset;
  db.ref('.info/serverTimeOffset').on('value', s => offset = s.val() || 0);

  const localMove = updateBossMovement, makeBullets = fireTouhouPattern, join = enterLobby;

  const template = v => ({
    ...v, maxHp: v.hp, anchorX: v.x, anchorY: v.y, moveTime: 0, dashTimer: 2.2, dashTargetX: v.x, dashTargetY: v.y,
    angle: 0, fireTimer: .45, patternTick: 0, transitioning: v.phase === 2,
    cutsceneTimer: Math.max(0, (v.cutEnd - now()) / 1000)
  });

  function onBoss(v) {
    if (!v) { boss = null; bullets = []; renderBossHearts(true); return; }
    goal = v;
    if (!boss || boss.fight !== v.fight) {            // a new fight (or we joined mid-fight)
      if (!v.active) return;
      boss = template(v); bullets = []; renderBossHearts(true);
      if (boss.cutsceneTimer > 0 && v.phase === 1) { FX.card('THE BOSS', 'PHASE 1', 2.2); FX.ring(v.x, v.y, '#ff4d6d', 500); }
      return;
    }
    if (host) return;
    if (v.phase === 2 && boss.phase === 1) { startPhase2Cutscene(); return; }
    if (boss.active && !v.active) {
      FX.card('UHM, YEAH.', 'BOSS DEFEATED', 3); FX.burst(boss.x, boss.y, '#fee440', 150, 600);
      FX.ring(boss.x, boss.y, '#00f5d4', 600); bullets = []; screenShake = 24;
    } else if (v.hp < boss.hp) screenShake = 9;
    boss.hp = v.hp; boss.active = v.active;
    for (const k of ['moveTime', 'dashTimer', 'dashTargetX', 'dashTargetY', 'nextX', 'nextY']) if (k in v) boss[k] = v[k];
    renderBossHearts(!v.active);
  }

  // Everyone builds the same bullets from a tiny "volley" message
  function onVolley(v) {
    if (!v || v.id === volleyId) return;
    volleyId = v.id;
    const age = Math.max(0, (now() - v.t) / 1000);
    if (age > 1.5 || !boss || boss.cutsceneTimer > 0.2) return;
    const real = boss, start = bullets.length;
    boss = { active: true, cutsceneTimer: 0, phase: v.phase, x: v.x, y: v.y, patternTick: v.tick };
    makeBullets(v.s);
    boss = real;
    for (let i = start; i < bullets.length; i++) {
      const b = bullets[i];
      b.bid = `${v.id}_${i - start}`; b.age = age; b.x += b.vx * age; b.y += b.vy * age;
    }
  }

  function onShot(s) { // someone else's parried bullet
    const age = (now() - s.t) / 1000;
    if (age > 4 || bullets.some(b => b.bid === s.bid && b.fromPlayer)) return;
    bullets = bullets.filter(b => b.bid !== s.bid);
    bullets.push({ bid: s.bid, x: s.x + s.vx * age, y: s.y + s.vy * age, vx: s.vx, vy: s.vy, radius: s.r, homing: s.h, color: '#00f5d4', fromPlayer: true, age });
  }

  spawnBoss = () => {
    const y = WORLD.height / 2 - 340;
    room.child('boss').transaction(cur => (cur && cur.active) ? undefined :
      { fight: db.ref().push().key, active: true, phase: 1, hp: 3, x: WORLD.width / 2, y, cutEnd: now() + 2200 });
  };
  updateBossMovement = dt => {
    if (host) return localMove(dt);
    boss.cutsceneTimer = Math.max(0, boss.cutsceneTimer - dt);
    const k = Math.min(1, dt * 25);
    if (goal) { boss.x += (goal.x - boss.x) * k; boss.y += (goal.y - boss.y) * k; }
  };
  fireTouhouPattern = s => {
    if (!host) return;
    room.child('volley').set({ id: db.ref().push().key, t: now(), s, phase: boss.phase, tick: boss.patternTick++, x: boss.x, y: boss.y });
  };

  function leave() { if (room) room.off(); ['players', 'boss', 'volley', 'shots'].forEach(k => room?.child(k).off()); room = null; host = false; }
  enterLobby = async code => {
    await join(code);
    room = db.ref(`lobbies/${code}`);
    const others = Object.keys((await room.child('players').once('value')).val() || {}).filter(k => k !== myId);
    if (!others.length) await Promise.all(['boss', 'volley', 'shots'].map(k => room.child(k).remove()));
    await myRef.child('joined').set(firebase.database.ServerValue.TIMESTAMP);
    room.child('players').on('value', s => {
      const list = Object.entries(s.val() || {}).filter(([, p]) => p.joined);
      list.sort((a, b) => a[1].joined - b[1].joined || a[0].localeCompare(b[0]));
      host = list[0]?.[0] === myId;
    });
    room.child('boss').on('value', s => onBoss(s.val()));
    room.child('volley').on('value', s => onVolley(s.val()));
    room.child('shots').on('child_added', s => onShot(s.val()));
  };
  leaveBtn.addEventListener('click', leave);

  return {
    isHost: () => host,
    // Run the boss's own movement ahead in time to find where a shot will meet it
    lead(x, y, speed) {
      const real = boss, waves = shockwaves.length;
      boss = { ...real, cutsceneTimer: 0 };
      for (let t = 1 / 60; t < 1.5; t += 1 / 60) {
        localMove(1 / 60);
        if (Math.hypot(boss.x - x, boss.y - y) <= speed * t) break;
      }
      const angle = Math.atan2(boss.y - y, boss.x - x);
      boss = real; shockwaves.length = waves;
      return angle;
    },
    parry(b) { room.child('shots').push({ bid: b.bid || '', x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.radius, h: !!b.homing, t: now() }); },
    tick() {
      if (!host || !boss || !room || performance.now() - lastTick < 50) return;
      lastTick = performance.now();
      const state = { x: Math.round(boss.x), y: Math.round(boss.y), hp: boss.hp, phase: boss.phase, active: boss.active,
        moveTime: boss.moveTime, dashTimer: boss.dashTimer, dashTargetX: boss.dashTargetX, dashTargetY: boss.dashTargetY, nextX: boss.nextX ?? null, nextY: boss.nextY ?? null };
      const json = boss.fight + JSON.stringify(state);
      if (json === sent) return;
      sent = json;
      room.child('boss').update(state);
    }
  };
})();
