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

firebase.initializeApp(firebaseConfig);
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
const codeBadge = document.getElementById('codeBadge');
const leaveBtn = document.getElementById('leaveBtn');
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// ==========================================
// 3. GAME STATE
// ==========================================
const COLORS = ['#00f5d4', '#00bbf9', '#9b5de5', '#f15bb5', '#fee440', '#ff6b6b'];
const SPEED = 260;
const RADIUS = 18;

let currentLobby = null;
let myId = null;
let myPlayer = null;
let playersRef = null;
let myRef = null;
let remotePlayers = {};
let animId = null;
let lastTime = 0;
let lastSync = 0;

const keys = { w: false, a: false, s: false, d: false };

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ==========================================
// 4. LOBBY FLOW
// ==========================================
function generateCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

createBtn.addEventListener('click', async () => {
  const code = generateCode();
  await enterLobby(code);
});

joinBtn.addEventListener('click', () => {
  joinError.textContent = '';
  codeInput.value = '';
  joinModal.classList.remove('hidden');
  setTimeout(() => codeInput.focus(), 100);
});

cancelJoinBtn.addEventListener('click', () => {
  joinModal.classList.add('hidden');
});

codeInput.addEventListener('input', () => {
  codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 4);
  joinError.textContent = '';
});

codeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') confirmJoinBtn.click();
  if (e.key === 'Escape') cancelJoinBtn.click();
});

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

leaveBtn.addEventListener('click', leaveLobby);

async function enterLobby(code) {
  currentLobby = code;
  myId = 'p_' + Math.random().toString(36).slice(2, 10);
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];

  myPlayer = {
    x: Math.round(window.innerWidth / 2 + (Math.random() - 0.5) * 120),
    y: Math.round(window.innerHeight / 2 + (Math.random() - 0.5) * 120),
    color
  };

  playersRef = db.ref(`lobbies/${code}/players`);
  myRef = playersRef.child(myId);

  // Automatically remove player if tab closes or disconnects
  myRef.onDisconnect().remove();
  await myRef.set(myPlayer);

  // Listen to all players in the lobby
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

  gameScreen.classList.remove('active');
  landing.classList.add('active');
}

// ==========================================
// 5. INPUT HANDLING (WASD + ARROWS + TOUCH)
// ==========================================
function setKey(key, state) {
  const k = key.toLowerCase();
  if (k === 'w' || k === 'arrowup') keys.w = state;
  if (k === 'a' || k === 'arrowleft') keys.a = state;
  if (k === 's' || k === 'arrowdown') keys.s = state;
  if (k === 'd' || k === 'arrowright') keys.d = state;
}

window.addEventListener('keydown', (e) => setKey(e.key, true));
window.addEventListener('keyup', (e) => setKey(e.key, false));

document.querySelectorAll('.dpad-btn').forEach((btn) => {
  const k = btn.dataset.key;
  btn.addEventListener('touchstart', (e) => { e.preventDefault(); keys[k] = true; });
  btn.addEventListener('touchend', (e) => { e.preventDefault(); keys[k] = false; });
});

// ==========================================
// 6. GAME LOOP & RENDERING
// ==========================================
function drawGrid() {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 1;
  const step = 48;
  ctx.beginPath();
  for (let x = 0; x < canvas.width; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
  }
  for (let y = 0; y < canvas.height; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
  }
  ctx.stroke();
}

function drawCircle(x, y, color, isMe) {
  ctx.save();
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
  ctx.restore();
}

function loop(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // Move local player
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
    myPlayer.x = Math.max(RADIUS, Math.min(canvas.width - RADIUS, myPlayer.x + dx * SPEED * dt));
    myPlayer.y = Math.max(RADIUS, Math.min(canvas.height - RADIUS, myPlayer.y + dy * SPEED * dt));

    // Sync position ~25 times per second to keep Firebase fast & within free tier
    if (now - lastSync > 40) {
      myRef.update({ x: Math.round(myPlayer.x), y: Math.round(myPlayer.y) });
      lastSync = now;
    }
  }

  // Render
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  for (const p of Object.values(remotePlayers)) {
    drawCircle(p.x, p.y, p.color, false);
  }
  if (myPlayer) {
    drawCircle(myPlayer.x, myPlayer.y, myPlayer.color, true);
  }

  animId = requestAnimationFrame(loop);
}
