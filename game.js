// ==========================================
// 1. FIREBASE CONFIG (COMPAT SDK FOR STATIC HOSTING)
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyC5o_A8-e_aCfoJCQralLJ8nYQQz1X0VYY",
  authDomain: "uhm-yeah-86fc4.firebaseapp.com",
  databaseURL: "https://uhm-yeah-86fc4-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "uhm-yeah-86fc4",
  storageBucket: "uhm-yeah-86fc4.firebasestorage.app",
  messagingSenderId: "658729649089",
  appId: "1:658729649089:web:392cf92a6f237e940ee540"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
const db = firebase.database();

// ==========================================
// 2. DOM ELEMENTS
// ==========================================
const landing = document.getElementById('landing');
const gameScreen = document.getElementById('gameScreen');
const createBtn = document.getElementById('createBtn');
const joinBtn = document.getElementById('joinBtn');
const joinModal = document.getElementById('joinModal');
const codeInput = document.getElementById('codeInput');
const joinError = document.getElementById('joinError');
const cancelJoinBtn = document.getElementById('cancelJoinBtn');
const confirmJoinBtn = document.getElementById('confirmJoinBtn');
const settingsBtn = document.getElementById('settingsBtn');
const settingsModal = document.getElementById('settingsModal');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const zoomOpts = Array.from(document.querySelectorAll('.zoom-opt'));
const codeBadge = document.getElementById('codeBadge');
const leaveBtn = document.getElementById('leaveBtn');
const heartEls = Array.from(document.querySelectorAll('#healthBar .heart'));
const bossHudEl = document.getElementById('bossHud');
const bossHeartsEl = document.getElementById('bossHearts');
const rosterHudEl = document.getElementById('rosterHud');
const statusOverlayEl = document.getElementById('statusOverlay');
const statusTitleEl = document.getElementById('statusTitle');
const statusTimerEl = document.getElementById('statusTimer');
const sprintIndicator = document.getElementById('sprintIndicator');
const parryIndicator = document.getElementById('parryIndicator');
const bossPrompt = document.getElementById('bossPrompt');
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// ==========================================
// 3. GAME STATE & CONSTANTS
// ==========================================
const COLORS = ['#00f5d4', '#00bbf9', '#9b5de5', '#f15bb5', '#fee440', '#ff6b6b'];
const WORLD = { width: 3600, height: 2400 };
const BASE_SPEED = 320;
const SPRINT_SPEED = 540;
const PROJECTILE_SPEED = BASE_SPEED;
const RADIUS = 18;
const MAX_HEALTH = 3;

const DOWN_DURATION_S = 10;
const REVIVE_RADIUS = RADIUS * 2;
const REVIVE_TIME_S = 2;
const RESPAWN_DURATION_S = 5;

const PARRY_COOLDOWN_MS = 6000;
const PARRY_WINDOW_MS = 240;
const PARRY_ARC = (Math.PI * 2) / 5;

const CUTSCENE_DURATION_S = 3.0;

// Procedural Touhou-inspired boss cores (no smiley sprites)
const bossPalette = {
  1: {
    core: '#ff4d6d',
    inner: '#ffe5ec',
    halo: '#ff8fa3',
    accent: '#fee440',
    radius: 58,
    spokes: 6
  },
  2: {
    core: '#9b5de5',
    inner: '#00f5d4',
    halo: '#f15bb5',
    accent: '#00bbf9',
    radius: 72,
    spokes: 12
  }
};

let currentLobby = null;
let myId = null;
let myPlayer = null;
let playersRef = null;
let myRef = null;
let remotePlayers = {};
let animId = null;
let lastTime = 0;
let lastSync = 0;
let lastRosterRender = 0;

let myHealth = MAX_HEALTH;
let isDowned = false;
let isDead = false;
let downTimer = 0;
let respawnTimer = 0;
let reviveProgress = {}; // remoteId -> seconds spent inside revive zone

let isSprinting = false;
let mapZoom = 1;
let mouseScreen = { x: 0, y: 0 };
let mouseWorld = { x: WORLD.width / 2, y: WORLD.height / 2 };
let camera = { x: WORLD.width / 2, y: WORLD.height / 2 };
let cutsceneCam = { x: WORLD.width / 2, y: WORLD.height / 2 };
let screenShake = 0;
let flashAlpha = 0;
let shockwaves = [];

let parryCooldownUntil = 0;
let parryActiveUntil = 0;
let parryAngle = 0;
let parryUsedThisSwing = false;

const spawnButton = {
  x: WORLD.width / 2,
  y: WORLD.height / 2,
  radius: 34,
  pressed: false
};

let boss = null;
let bullets = [];
let particles = [];
let lastRenderedBossPhase = 0;
let lastRenderedBossHp = -1;

const keys = { w: false, a: false, s: false, d: false };

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// Block browser zoom
window.addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey) e.preventDefault();
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key)) {
    e.preventDefault();
  }
}, { passive: false });

document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

// ==========================================
// 4. SETTINGS & HUD HELPERS
// ==========================================
if (settingsBtn && settingsModal) {
  settingsBtn.addEventListener('click', () => settingsModal.classList.remove('hidden'));
}
if (closeSettingsBtn && settingsModal) {
  closeSettingsBtn.addEventListener('click', () => settingsModal.classList.add('hidden'));
}

zoomOpts.forEach((opt) => {
  opt.addEventListener('click', () => {
    mapZoom = Number(opt.dataset.zoom) || 1;
    zoomOpts.forEach((el) => el.classList.toggle('active', el === opt));
  });
});

function syncMyStateToFirebase(force = false) {
  if (!myRef || !myPlayer) return;
  const now = performance.now();
  if (!force && now - lastSync < 40) return;
  lastSync = now;
  myRef.update({
    x: Math.round(myPlayer.x),
    y: Math.round(myPlayer.y),
    hp: myHealth,
    downed: isDowned,
    dead: isDead,
    parryReady: now >= parryCooldownUntil
  });
}

function renderPlayerHearts() {
  heartEls.forEach((el, i) => el.classList.toggle('empty', i >= myHealth));
}

function renderRosterHud(nowMs) {
  if (!rosterHudEl || !myPlayer) return;
  if (nowMs - lastRosterRender < 120) return;
  lastRosterRender = nowMs;

  const list = [
    {
      id: myId,
      name: 'You',
      color: myPlayer.color,
      hp: myHealth,
      downed: isDowned,
      dead: isDead,
      parryReady: nowMs >= parryCooldownUntil
    },
    ...Object.entries(remotePlayers).map(([id, p]) => ({
      id,
      name: p.name || id.slice(0, 6),
      color: p.color || '#00f5d4',
      hp: typeof p.hp === 'number' ? p.hp : MAX_HEALTH,
      downed: Boolean(p.downed),
      dead: Boolean(p.dead),
      parryReady: p.parryReady !== false
    }))
  ];

  rosterHudEl.innerHTML = list.map((p) => {
    const hearts = '♥'.repeat(Math.max(0, p.hp)) + '♡'.repeat(Math.max(0, MAX_HEALTH - p.hp));
    const downIcon = p.dead ? '<span class="roster-down">☠</span>' : (p.downed ? '<span class="roster-down">✕</span>' : '');
    return `
      <div class="roster-row">
        <span class="roster-dot" style="background:${p.color};box-shadow:0 0 8px ${p.color}"></span>
        <span class="roster-name">${p.name}</span>
        <span class="roster-hp">${hearts}</span>
        <span class="roster-parry ${p.parryReady ? 'ready' : ''}">◈</span>
        ${downIcon}
      </div>
    `;
  }).join('');
}

function renderBossHearts(force = false) {
  if (!bossHudEl || !bossHeartsEl) return;
  if (!boss || !boss.active) {
    bossHudEl.classList.add('hidden');
    bossHeartsEl.innerHTML = '';
    lastRenderedBossPhase = 0;
    lastRenderedBossHp = -1;
    return;
  }
  bossHudEl.classList.remove('hidden');

  if (force || boss.phase !== lastRenderedBossPhase) {
    lastRenderedBossPhase = boss.phase;
    lastRenderedBossHp = -1;
    if (boss.phase === 1) {
      bossHeartsEl.innerHTML =
        '<span class="boss-heart">♥</span><span class="boss-heart">♥</span><span class="boss-heart">♥</span>';
    } else {
      bossHeartsEl.innerHTML = '<span class="boss-heart rainbow">♥</span>';
    }
  }

  if (boss.hp !== lastRenderedBossHp) {
    lastRenderedBossHp = boss.hp;
    const nodes = Array.from(bossHeartsEl.children);
    if (boss.phase === 1) {
      nodes.forEach((el, i) => el.classList.toggle('lost', i >= boss.hp));
    } else if (nodes[0]) {
      nodes[0].classList.toggle('lost', boss.hp <= 0);
    }
  }
}

function updateSkillHud(nowMs) {
  if (sprintIndicator) {
    sprintIndicator.classList.toggle('active', isSprinting && !isDowned && !isDead);
  }

  if (parryIndicator) {
    const rem = Math.max(0, parryCooldownUntil - nowMs);
    if (rem > 0) {
      parryIndicator.textContent = `F · ${(rem / 1000).toFixed(1)}s`;
      parryIndicator.classList.remove('active');
      parryIndicator.classList.add('cooldown');
    } else {
      parryIndicator.textContent = 'F · PARRY';
      parryIndicator.classList.remove('cooldown');
      parryIndicator.classList.toggle('active', nowMs < parryActiveUntil);
    }
  }

  if (bossPrompt) {
    const nearBtn = myPlayer && !isDead && (!boss || !boss.active) &&
      Math.hypot(myPlayer.x - spawnButton.x, myPlayer.y - spawnButton.y) <= spawnButton.radius + 90;
    bossPrompt.classList.toggle('hidden', !nearBtn);
  }

  if (statusOverlayEl) {
    if (isDead) {
      statusOverlayEl.classList.remove('hidden');
      statusTitleEl.textContent = 'ELIMINATED';
      statusTimerEl.textContent = `Respawn in ${Math.max(0, respawnTimer).toFixed(1)}s`;
    } else if (isDowned) {
      statusOverlayEl.classList.remove('hidden');
      statusTitleEl.textContent = 'KNOCKED DOWN';
      statusTimerEl.textContent = `Bleedout ${Math.max(0, downTimer).toFixed(1)}s`;
    } else {
      statusOverlayEl.classList.add('hidden');
    }
  }
}

function enterDownedState() {
  if (isDowned || isDead) return;
  isDowned = true;
  isSprinting = false;
  downTimer = DOWN_DURATION_S;
  syncMyStateToFirebase(true);
}

function reviveSelf() {
  isDowned = false;
  isDead = false;
  downTimer = 0;
  myHealth = MAX_HEALTH;
  renderPlayerHearts();
  syncMyStateToFirebase(true);
}

function enterDeadState() {
  isDowned = false;
  isDead = true;
  isSprinting = false;
  respawnTimer = RESPAWN_DURATION_S;
  syncMyStateToFirebase(true);
}

function respawnSelf() {
  isDead = false;
  isDowned = false;
  respawnTimer = 0;
  myHealth = MAX_HEALTH;
  if (myPlayer) {
    myPlayer.x = WORLD.width / 2;
    myPlayer.y = WORLD.height / 2 + 120;
  }
  renderPlayerHearts();
  syncMyStateToFirebase(true);
}

// ==========================================
// 5. BOSS, CUTSCENE & TOUHOU MOVEMENT
// ==========================================
function spawnBoss() {
  spawnButton.pressed = true;
  boss = {
    active: true,
    phase: 1,
    hp: 3,
    maxHp: 3,
    x: WORLD.width / 2,
    y: WORLD.height / 2 - 340,
    anchorX: WORLD.width / 2,
    anchorY: WORLD.height / 2 - 340,
    moveTime: 0,
    dashTimer: 2.2,
    dashTargetX: WORLD.width / 2,
    dashTargetY: WORLD.height / 2 - 340,
    angle: 0,
    fireTimer: 0.45,
    patternTick: 0,
    cutsceneTimer: 0,
    transitioning: false
  };
  bullets = [];
  renderBossHearts(true);
}

function startPhase2Cutscene() {
  if (!boss || boss.transitioning) return;
  boss.transitioning = true;
  boss.phase = 2;
  boss.hp = 1;
  boss.maxHp = 1;
  boss.cutsceneTimer = CUTSCENE_DURATION_S;
  boss.fireTimer = 0.85;
  boss.dashTimer = 1.2;
  bullets = [];
  screenShake = 18;
  flashAlpha = 0.85;
  renderBossHearts(true);

  shockwaves.push(
    { x: boss.x, y: boss.y, r: 20, maxR: 460, alpha: 0.95, color: '#00f5d4' },
    { x: boss.x, y: boss.y, r: 10, maxR: 320, alpha: 0.8, color: '#ff4d6d' }
  );

  for (let i = 0; i < 64; i++) {
    const a = (Math.PI * 2 * i) / 64;
    const inward = i % 2 === 0;
    const spd = inward ? -240 : 280;
    particles.push({
      x: inward ? boss.x + Math.cos(a) * 260 : boss.x,
      y: inward ? boss.y + Math.sin(a) * 260 : boss.y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      life: 1.4,
      color: i % 3 === 0 ? '#fee440' : (i % 2 === 0 ? '#ff4d6d' : '#00f5d4')
    });
  }
}

function updateBossMovement(dt) {
  if (!boss || !boss.active) return;

  if (boss.cutsceneTimer > 0) {
    boss.cutsceneTimer = Math.max(0, boss.cutsceneTimer - dt);
    if (Math.random() < 0.45) {
      const a = Math.random() * Math.PI * 2;
      particles.push({
        x: boss.x + Math.cos(a) * 180,
        y: boss.y + Math.sin(a) * 180,
        vx: -Math.cos(a) * 150,
        vy: -Math.sin(a) * 150,
        life: 0.65,
        color: '#00f5d4'
      });
    }
    return;
  }

  boss.moveTime += dt;

  if (boss.phase === 1) {
    const targetX = WORLD.width / 2 + Math.sin(boss.moveTime * 0.65) * 840;
    const targetY = WORLD.height / 2 - 340 + Math.sin(boss.moveTime * 1.3) * 190;
    boss.x += (targetX - boss.x) * Math.min(1, dt * 2.4);
    boss.y += (targetY - boss.y) * Math.min(1, dt * 2.4);
  } else {
    boss.dashTimer -= dt;
    if (boss.dashTimer <= 0) {
      boss.dashTimer = 1.65;
      const margin = 360;
      boss.dashTargetX = margin + Math.random() * (WORLD.width - margin * 2);
      boss.dashTargetY = 280 + Math.random() * (WORLD.height * 0.46);
      shockwaves.push({
        x: boss.x,
        y: boss.y,
        r: 24,
        maxR: 340,
        alpha: 0.65,
        color: '#00f5d4'
      });
    }
    const hoverX = boss.dashTargetX + Math.cos(boss.moveTime * 3.1) * 90;
    const hoverY = boss.dashTargetY + Math.sin(boss.moveTime * 4.2) * 65;
    boss.x += (hoverX - boss.x) * Math.min(1, dt * 4.8);
    boss.y += (hoverY - boss.y) * Math.min(1, dt * 4.8);
  }

  boss.x = Math.max(180, Math.min(WORLD.width - 180, boss.x));
  boss.y = Math.max(180, Math.min(WORLD.height - 180, boss.y));
}

function fireTouhouPattern(nowSec) {
  if (!boss || !boss.active || boss.cutsceneTimer > 0) return;
  boss.patternTick++;

  if (boss.phase === 1) {
    const arms = 12;
    const baseAngle = nowSec * 1.35 + boss.patternTick * 0.22;
    for (let i = 0; i < arms; i++) {
      const a = baseAngle + (Math.PI * 2 * i) / arms;
      bullets.push({
        x: boss.x,
        y: boss.y,
        vx: Math.cos(a) * PROJECTILE_SPEED,
        vy: Math.sin(a) * PROJECTILE_SPEED,
        radius: 8,
        color: i % 2 === 0 ? '#ff4d6d' : '#fee440',
        fromPlayer: false,
        age: 0
      });
    }
  } else {
    const petals = 20;
    const rotA = nowSec * 2.6;
    const rotB = -nowSec * 2.1;
    for (let i = 0; i < petals; i++) {
      const a = (i % 2 === 0 ? rotA : rotB) + (Math.PI * 2 * i) / petals;
      const spd = PROJECTILE_SPEED * (i % 3 === 0 ? 1.3 : 0.96);
      bullets.push({
        x: boss.x,
        y: boss.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        radius: 9,
        color: `hsl(${(nowSec * 170 + i * 22) % 360}, 100%, 62%)`,
        fromPlayer: false,
        age: 0
      });
    }
  }
}

function normalizeAngleDiff(a, b) {
  let d = (a - b + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

// ==========================================
// 6. LOBBY FLOW
// ==========================================
function generateCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

if (createBtn) {
  createBtn.addEventListener('click', async () => {
    await enterLobby(generateCode());
  });
}

if (joinBtn) {
  joinBtn.addEventListener('click', () => {
    joinError.textContent = '';
    codeInput.value = '';
    joinModal.classList.remove('hidden');
    setTimeout(() => codeInput.focus(), 100);
  });
}

if (cancelJoinBtn) {
  cancelJoinBtn.addEventListener('click', () => joinModal.classList.add('hidden'));
}

if (codeInput) {
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 4);
    joinError.textContent = '';
  });

  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmJoinBtn.click();
    if (e.key === 'Escape') cancelJoinBtn.click();
  });
}

if (confirmJoinBtn) {
  confirmJoinBtn.addEventListener('click', async () => {
    const code = codeInput.value.trim();
    if (code.length !== 4) {
      joinError.textContent = 'Enter 4 digits';
      return;
    }
    const snap = await db.ref(`lobbies/${code}`).once('value');
    if (!snap.exists()) {
      joinError.textContent = 'Lobby not found';
      return;
    }
    joinModal.classList.add('hidden');
    await enterLobby(code);
  });
}

if (codeBadge) {
  codeBadge.addEventListener('click', async () => {
    if (!currentLobby) return;
    try {
      await navigator.clipboard.writeText(currentLobby);
      codeBadge.textContent = 'COPIED';
      codeBadge.classList.add('copied');
      setTimeout(() => {
        codeBadge.textContent = currentLobby;
        codeBadge.classList.remove('copied');
      }, 900);
    } catch {}
  });
}

if (leaveBtn) {
  leaveBtn.addEventListener('click', leaveLobby);
}

async function enterLobby(code) {
  currentLobby = code;
  myId = 'p_' + Math.random().toString(36).slice(2, 10);
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];

  myPlayer = {
    name: `Player_${myId.slice(2, 5)}`,
    x: Math.round(WORLD.width / 2 + (Math.random() - 0.5) * 120),
    y: Math.round(WORLD.height / 2 + 120 + (Math.random() - 0.5) * 60),
    color,
    hp: MAX_HEALTH,
    downed: false,
    dead: false,
    parryReady: true
  };

  camera.x = myPlayer.x;
  camera.y = myPlayer.y;
  cutsceneCam.x = camera.x;
  cutsceneCam.y = camera.y;
  myHealth = MAX_HEALTH;
  isDowned = false;
  isDead = false;
  downTimer = 0;
  respawnTimer = 0;
  reviveProgress = {};
  boss = null;
  bullets = [];
  particles = [];
  shockwaves = [];
  screenShake = 0;
  flashAlpha = 0;
  spawnButton.pressed = false;
  renderPlayerHearts();
  renderBossHearts(true);

  playersRef = db.ref(`lobbies/${code}/players`);
  myRef = playersRef.child(myId);

  myRef.onDisconnect().remove();
  await myRef.set(myPlayer);

  playersRef.on('value', (snapshot) => {
    const data = snapshot.val() || {};
    remotePlayers = {};
    for (const [id, p] of Object.entries(data)) {
      if (id !== myId) remotePlayers[id] = p;
    }
  });

  codeBadge.textContent = code;
  landing.classList.remove('active');
  gameScreen.classList.add('active');

  lastTime = performance.now();
  animId = requestAnimationFrame(loop);
}

function leaveLobby() {
  if (animId) cancelAnimationFrame(animId);
  if (playersRef) playersRef.off();
  if (myRef) myRef.remove();

  currentLobby = null;
  myId = null;
  myPlayer = null;
  remotePlayers = {};
  boss = null;
  bullets = [];
  particles = [];
  shockwaves = [];
  isDowned = false;
  isDead = false;
  if (settingsModal) settingsModal.classList.add('hidden');
  renderBossHearts(true);

  gameScreen.classList.remove('active');
  landing.classList.add('active');
}

// ==========================================
// 7. INPUT HANDLING
// ==========================================
function setKey(key, state) {
  const k = key.toLowerCase();
  if (k === 'w' || k === 'arrowup') keys.w = state;
  if (k === 'a' || k === 'arrowleft') keys.a = state;
  if (k === 's' || k === 'arrowdown') keys.s = state;
  if (k === 'd' || k === 'arrowright') keys.d = state;
}

window.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouseScreen.x = e.clientX - rect.left;
  mouseScreen.y = e.clientY - rect.top;
});

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  setKey(e.key, true);
  if (k === 'shift' && !isDowned && !isDead) isSprinting = true;

  const inCutscene = boss && boss.active && boss.cutsceneTimer > 0;
  if (inCutscene) return;

  if (k === 'e' && myPlayer && !isDead && (!boss || !boss.active)) {
    const dist = Math.hypot(myPlayer.x - spawnButton.x, myPlayer.y - spawnButton.y);
    if (dist <= spawnButton.radius + 90) spawnBoss();
  }

  if (k === 'f' && myPlayer && !isDead) {
    const now = performance.now();
    if (now >= parryCooldownUntil) {
      parryAngle = Math.atan2(mouseWorld.y - myPlayer.y, mouseWorld.x - myPlayer.x);
      parryActiveUntil = now + PARRY_WINDOW_MS;
      parryCooldownUntil = now + PARRY_COOLDOWN_MS;
      parryUsedThisSwing = false;
      syncMyStateToFirebase(true);
    }
  }
});

window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  setKey(e.key, false);
  if (k === 'shift') isSprinting = false;
});

document.querySelectorAll('.dpad-btn').forEach((btn) => {
  const k = btn.dataset.key;
  btn.addEventListener('touchstart', (e) => { e.preventDefault(); keys[k] = true; });
  btn.addEventListener('touchend', (e) => { e.preventDefault(); keys[k] = false; });
  btn.addEventListener('touchcancel', (e) => { e.preventDefault(); keys[k] = false; });
});

// ==========================================
// 8. GAME LOOP & RENDERING
// ==========================================
function updateGameplay(dt, nowMs) {
  if (!myPlayer) return;

  const inCutscene = boss && boss.active && boss.cutsceneTimer > 0;

  // Downed / Respawn timers
  if (isDowned) {
    isSprinting = false;
    downTimer -= dt;
    if (downTimer <= 0) {
      enterDeadState();
    }
  } else if (isDead) {
    isSprinting = false;
    respawnTimer -= dt;
    if (respawnTimer <= 0) {
      respawnSelf();
    }
  }

  // Movement (locked during 3s boss cutscene)
  if (!inCutscene && !isDead) {
    const speed = isDowned ? BASE_SPEED * 0.5 : (isSprinting ? SPRINT_SPEED : BASE_SPEED);
    let dx = 0;
    let dy = 0;
    if (keys.w) dy -= 1;
    if (keys.s) dy += 1;
    if (keys.a) dx -= 1;
    if (keys.d) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
      myPlayer.x = Math.max(RADIUS, Math.min(WORLD.width - RADIUS, myPlayer.x + dx * speed * dt));
      myPlayer.y = Math.max(RADIUS, Math.min(WORLD.height - RADIUS, myPlayer.y + dy * speed * dt));
    }
  }

  // Revive logic: teammates inside invisible REVIVE_RADIUS (2x player radius) for 2s
  if (isDowned) {
    let anyHelper = false;
    for (const [id, p] of Object.entries(remotePlayers)) {
      if (p.downed || p.dead) continue;
      const dist = Math.hypot((p.x || 0) - myPlayer.x, (p.y || 0) - myPlayer.y);
      if (dist <= REVIVE_RADIUS) {
        anyHelper = true;
        reviveProgress[id] = (reviveProgress[id] || 0) + dt;
        if (reviveProgress[id] >= REVIVE_TIME_S) {
          reviveProgress = {};
          reviveSelf();
          break;
        }
      } else {
        reviveProgress[id] = 0;
      }
    }
    if (!anyHelper) reviveProgress = {};
  }

  // Camera tracks player 24/7, or smoothly pans to boss during cutscene
  if (inCutscene) {
    cutsceneCam.x += (boss.x - cutsceneCam.x) * Math.min(1, dt * 5.5);
    cutsceneCam.y += (boss.y - cutsceneCam.y) * Math.min(1, dt * 5.5);
    camera.x = cutsceneCam.x;
    camera.y = cutsceneCam.y;
  } else {
    camera.x = myPlayer.x;
    camera.y = myPlayer.y;
    cutsceneCam.x = camera.x;
    cutsceneCam.y = camera.y;
  }

  mouseWorld.x = camera.x + (mouseScreen.x - canvas.width / 2) / mapZoom;
  mouseWorld.y = camera.y + (mouseScreen.y - canvas.height / 2) / mapZoom;

  // Boss AI & Touhou movement
  if (boss && boss.active) {
    updateBossMovement(dt);
    if (!inCutscene) {
      boss.angle += dt * (boss.phase === 1 ? 0.8 : 1.7);
      boss.fireTimer -= dt;
      if (boss.fireTimer <= 0) {
        fireTouhouPattern(nowMs / 1000);
        boss.fireTimer = boss.phase === 1 ? 0.55 : 0.34;
      }
    }
  }

  // Projectiles & Parry
  const parryActive = nowMs < parryActiveUntil;
  const barrierRadius = RADIUS + 28;
  const nextBullets = [];

  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i];
    b.age += dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.x < -80 || b.x > WORLD.width + 80 || b.y < -80 || b.y > WORLD.height + 80) continue;

    if (!isDead && !b.fromPlayer && parryActive && !parryUsedThisSwing) {
      const dist = Math.hypot(b.x - myPlayer.x, b.y - myPlayer.y);
      const angleToBullet = Math.atan2(b.y - myPlayer.y, b.x - myPlayer.x);
      if (dist <= barrierRadius + b.radius + 14 && Math.abs(normalizeAngleDiff(angleToBullet, parryAngle)) <= PARRY_ARC / 2) {
        parryUsedThisSwing = true;
        const returnAngle = Math.atan2(mouseWorld.y - b.y, mouseWorld.x - b.x);
        const spd = Math.hypot(b.vx, b.vy) * 1.35;
        b.fromPlayer = true;
        b.vx = Math.cos(returnAngle) * spd;
        b.vy = Math.sin(returnAngle) * spd;
        b.color = '#00f5d4';
        nextBullets.push(b);
        continue;
      }
    }

    if (b.fromPlayer && boss && boss.active && !inCutscene) {
      if (Math.hypot(b.x - boss.x, b.y - boss.y) <= 52 + b.radius) {
        boss.hp -= 1;
        renderBossHearts(false);
        if (boss.phase === 1 && boss.hp <= 0) {
          startPhase2Cutscene();
          return;
        }
        if (boss.phase === 2 && boss.hp <= 0) {
          boss.active = false;
          renderBossHearts(true);
        }
        continue;
      }
    }

    if (!isDead && !isDowned && !b.fromPlayer && Math.hypot(b.x - myPlayer.x, b.y - myPlayer.y) <= RADIUS + b.radius - 3) {
      myHealth = Math.max(0, myHealth - 1);
      renderPlayerHearts();
      if (myHealth <= 0) {
        enterDownedState();
      } else {
        syncMyStateToFirebase(true);
      }
      continue;
    }

    nextBullets.push(b);
  }
  bullets = nextBullets;

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const s = shockwaves[i];
    s.r += (s.maxR - s.r) * Math.min(1, dt * 4.2);
    s.alpha -= dt * 0.65;
    if (s.alpha <= 0) shockwaves.splice(i, 1);
  }

  screenShake = Math.max(0, screenShake - dt * 24);
  flashAlpha = Math.max(0, flashAlpha - dt * 1.1);

  syncMyStateToFirebase(false);
  renderRosterHud(nowMs);
  updateSkillHud(nowMs);
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 1;
  const step = 48;
  ctx.beginPath();
  for (let x = 0; x <= WORLD.width; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WORLD.height);
  }
  for (let y = 0; y <= WORLD.height; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD.width, y);
  }
  ctx.stroke();
}

function drawPlayerCircle(x, y, color, isMe, downed, dead) {
  ctx.save();
  ctx.globalAlpha = dead ? 0.25 : 1;
  ctx.shadowColor = color;
  ctx.shadowBlur = isMe ? 24 : 16;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, RADIUS, 0, Math.PI * 2);
  ctx.fill();

  if (isMe) {
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Downed icon directly on player's face
  if (downed && !dead) {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 6);
    ctx.lineTo(x + 6, y + 6);
    ctx.moveTo(x + 6, y - 6);
    ctx.lineTo(x - 6, y + 6);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBossEntity(now) {
  if (!boss || !boss.active) return;

  const isP2 = boss.phase === 2;
  const cfg = bossPalette[isP2 ? 2 : 1];
  const inCutscene = boss.cutsceneTimer > 0;
  const t = now * 0.001;
  const baseR = cfg.radius + (inCutscene ? Math.sin(t * 18) * 14 : Math.sin(t * 4) * 3);

  ctx.save();
  ctx.translate(boss.x, boss.y);

  // Outer Touhou-style magic circle & counter-rotating sigils
  ctx.save();
  ctx.rotate(t * (isP2 ? 1.9 : 0.7));
  ctx.strokeStyle = cfg.halo;
  ctx.shadowColor = cfg.core;
  ctx.shadowBlur = isP2 ? 32 : 20;
  ctx.lineWidth = isP2 ? 3 : 2;
  ctx.setLineDash(isP2 ? [14, 10] : [22, 14]);
  ctx.beginPath();
  ctx.arc(0, 0, baseR * 1.48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  for (let i = 0; i < cfg.spokes; i++) {
    const a = (Math.PI * 2 * i) / cfg.spokes;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (baseR * 1.15), Math.sin(a) * (baseR * 1.15));
    ctx.lineTo(Math.cos(a) * (baseR * 1.62), Math.sin(a) * (baseR * 1.62));
    ctx.stroke();
  }
  ctx.restore();

  // Phase 2 extra prismatic orbital shards
  if (isP2) {
    for (let i = 0; i < 4; i++) {
      const a = -t * 2.8 + (Math.PI / 2) * i;
      const ox = Math.cos(a) * (baseR * 1.85);
      const oy = Math.sin(a) * (baseR * 1.85);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(a + Math.PI / 4);
      ctx.fillStyle = `hsl(${(now * 0.25 + i * 90) % 360}, 100%, 65%)`;
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 16;
      ctx.fillRect(-8, -8, 16, 16);
      ctx.restore();
    }
  }

  // Faceless geometric core (replaces smiley sprites completely)
  ctx.save();
  ctx.rotate(isP2 ? -t * 1.2 : t * 0.45);
  ctx.shadowColor = cfg.core;
  ctx.shadowBlur = inCutscene ? 44 : 26;

  const grad = ctx.createRadialGradient(0, 0, baseR * 0.12, 0, 0, baseR);
  grad.addColorStop(0, cfg.inner);
  grad.addColorStop(0.55, cfg.core);
  grad.addColorStop(1, isP2 ? '#240046' : '#590d22');
  ctx.fillStyle = grad;

  ctx.beginPath();
  const points = isP2 ? 8 : 6;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? baseR : baseR * (isP2 ? 0.68 : 0.82);
    const a = (Math.PI * i) / points;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = cfg.accent;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // Glowing aperture eye (no mouth/smile)
  ctx.fillStyle = isP2 ? '#00f5d4' : '#fff0f3';
  ctx.shadowColor = isP2 ? '#00f5d4' : '#ff4d6d';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.ellipse(0, 0, isP2 ? 18 : 12, isP2 ? 7 : 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function loop(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  updateGameplay(dt, now);

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const shakeX = screenShake > 0 ? (Math.random() - 0.5) * screenShake : 0;
  const shakeY = screenShake > 0 ? (Math.random() - 0.5) * screenShake : 0;

  ctx.save();
  ctx.translate(canvas.width / 2 + shakeX, canvas.height / 2 + shakeY);
  ctx.scale(mapZoom, mapZoom);
  ctx.translate(-camera.x, -camera.y);

  drawGrid();

  // World border box
  ctx.strokeStyle = '#ff4d6d';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, WORLD.width, WORLD.height);

  // Center red spawn button
  ctx.save();
  ctx.shadowColor = '#ff2a4b';
  ctx.shadowBlur = 24;
  ctx.fillStyle = boss && boss.active ? '#5c111d' : '#ff2a4b';
  ctx.beginPath();
  ctx.arc(spawnButton.x, spawnButton.y, spawnButton.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Shockwaves
  for (const s of shockwaves) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.globalAlpha = Math.max(0, s.alpha);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Remote and local players
  for (const p of Object.values(remotePlayers)) {
    drawPlayerCircle(p.x, p.y, p.color || '#00f5d4', false, Boolean(p.downed), Boolean(p.dead));
  }
  if (myPlayer) {
    drawPlayerCircle(myPlayer.x, myPlayer.y, myPlayer.color, true, isDowned, isDead);
  }

  drawBossEntity(now);

  // Glowing Touhou-style projectiles
  for (const b of bullets) {
    ctx.save();
    const pulse = 1 + Math.sin(b.age * 16) * 0.25;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 18;
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * 1.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Parry 1/5 arc barrier
  if (myPlayer && !isDead && now < parryActiveUntil) {
    ctx.save();
    ctx.strokeStyle = '#00f5d4';
    ctx.shadowColor = '#00f5d4';
    ctx.shadowBlur = 22;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(myPlayer.x, myPlayer.y, RADIUS + 28, parryAngle - PARRY_ARC / 2, parryAngle + PARRY_ARC / 2);
    ctx.stroke();
    ctx.restore();
  }

  // Cutscene particles
  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // Transformation flash overlay
  if (flashAlpha > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha * 0.55})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  animId = requestAnimationFrame(loop);
}
