const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");
const livesEl = document.getElementById("lives");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayText = document.getElementById("overlayText");
const startBtn = document.getElementById("startBtn");
const restartBtn = document.getElementById("restartBtn");

const state = {
  running: false,
  gameOver: false,
  score: 0,
  best: Number(localStorage.getItem("dozr-best") || 0),
  lives: 3,
  lastTime: 0,
  spawnTimer: 0,
  difficultyTimer: 0,
  obstacleDelay: 920,
  dropSpeed: 240,
  particles: [],
  stars: [],
};

const input = {
  left: false,
  right: false,
};

const player = {
  x: 0,
  y: 0,
  w: 72,
  h: 24,
  speed: 420,
  target: 0,
};

let obstacles = [];
let collectibles = [];
let audioContext = null;

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  canvas.style.width = rect.width + "px";
  canvas.style.height = rect.height + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (!player.x) {
    player.x = rect.width / 2 - player.w / 2;
  }
  player.y = rect.height - 72;
  player.target = Math.max(0, Math.min(rect.width - player.w, player.x));
}

function ensureAudio() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioContext) audioContext = new AudioCtor();
  if (audioContext.state === "suspended") audioContext.resume();
  return audioContext;
}

function playTone({ frequency = 440, duration = 0.12, type = "sine", gain = 0.05, slideTo = null }) {
  const ac = ensureAudio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, ac.currentTime);
  if (slideTo != null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), ac.currentTime + duration);
  }
  amp.gain.setValueAtTime(0.0001, ac.currentTime);
  amp.gain.exponentialRampToValueAtTime(gain, ac.currentTime + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
  osc.connect(amp).connect(ac.destination);
  osc.start();
  osc.stop(ac.currentTime + duration + 0.02);
}

function playStartSound() {
  playTone({ frequency: 220, slideTo: 660, duration: 0.18, type: "triangle", gain: 0.06 });
  setTimeout(() => playTone({ frequency: 330, slideTo: 880, duration: 0.14, type: "triangle", gain: 0.05 }), 80);
}

function playHitSound() {
  playTone({ frequency: 180, slideTo: 70, duration: 0.16, type: "sawtooth", gain: 0.08 });
}

function playCollectSound() {
  playTone({ frequency: 740, slideTo: 1180, duration: 0.11, type: "square", gain: 0.04 });
  setTimeout(() => playTone({ frequency: 980, slideTo: 1320, duration: 0.09, type: "square", gain: 0.03 }), 45);
}

function playGameOverSound() {
  playTone({ frequency: 392, slideTo: 220, duration: 0.2, type: "sine", gain: 0.05 });
  setTimeout(() => playTone({ frequency: 262, slideTo: 130, duration: 0.24, type: "sine", gain: 0.05 }), 120);
}

function resetGame() {
  state.running = false;
  state.gameOver = false;
  state.score = 0;
  state.lives = 3;
  state.lastTime = 0;
  state.spawnTimer = 0;
  state.difficultyTimer = 0;
  state.obstacleDelay = 920;
  state.dropSpeed = 240;
  state.particles = [];
  state.stars = [];
  obstacles = [];
  collectibles = [];
  player.x = canvas.clientWidth / 2 - player.w / 2;
  player.target = player.x;
  syncHud();
  showOverlay("Ready to run?", "Use Arrow Keys or A / D to move. On touch screens, use the buttons below the arena.", true);
  draw();
}

function startGame() {
  if (state.gameOver) resetGame();
  state.running = true;
  state.gameOver = false;
  hideOverlay();
  playStartSound();
  requestAnimationFrame(loop);
}

function endGame() {
  state.running = false;
  state.gameOver = true;
  if (state.score > state.best) {
    state.best = state.score;
    localStorage.setItem("dozr-best", String(state.best));
  }
  syncHud();
  playGameOverSound();
  showOverlay(
    "Game Over",
    `You scored ${state.score} points. Best run: ${state.best}. Hit restart to try again.`,
    false
  );
}

function showOverlay(title, text, showStart) {
  overlayTitle.textContent = title;
  overlayText.innerHTML = text;
  startBtn.style.display = showStart ? "inline-block" : "none";
  overlay.classList.remove("hidden");
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function syncHud() {
  scoreEl.textContent = state.score;
  bestEl.textContent = state.best;
  livesEl.textContent = state.lives;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function spawnObstacle() {
  const w = 24 + Math.random() * 52;
  const h = 22 + Math.random() * 58;
  const x = Math.random() * (canvas.clientWidth - w);
  const isWide = Math.random() > 0.7;
  obstacles.push({
    x,
    y: -h - 10,
    w: isWide ? w * 1.8 : w,
    h,
    speed: state.dropSpeed * (0.85 + Math.random() * 0.5),
    wobble: Math.random() * Math.PI * 2,
  });
}

function spawnCollectible() {
  const size = 16;
  const x = Math.random() * (canvas.clientWidth - size);
  collectibles.push({
    x,
    y: -30,
    r: size,
    speed: 180 + Math.random() * 80,
    spin: Math.random() * Math.PI * 2,
  });
}

function burst(x, y, color, amount = 14) {
  for (let i = 0; i < amount; i++) {
    const angle = (Math.PI * 2 * i) / amount;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * (70 + Math.random() * 160),
      vy: Math.sin(angle) * (70 + Math.random() * 160),
      life: 0.7 + Math.random() * 0.5,
      color,
    });
  }
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function hitPlayer(obstacle) {
  const shrink = 8;
  return rectsOverlap(
    { x: player.x + shrink, y: player.y + shrink, w: player.w - shrink * 2, h: player.h - shrink * 2 },
    obstacle
  );
}

function update(dt) {
  const rectWidth = canvas.clientWidth;
  const rectHeight = canvas.clientHeight;

  if (input.left) {
    player.target -= player.speed * dt;
  }
  if (input.right) {
    player.target += player.speed * dt;
  }

  player.target = clamp(player.target, 0, rectWidth - player.w);
  const moveSpeed = 12;
  player.x += (player.target - player.x) * Math.min(1, moveSpeed * dt);

  state.spawnTimer += dt;
  state.difficultyTimer += dt;
  if (state.spawnTimer > state.obstacleDelay / 1000) {
    state.spawnTimer = 0;
    spawnObstacle();
    if (Math.random() < 0.34) spawnCollectible();
  }

  if (state.difficultyTimer > 1.4) {
    state.difficultyTimer = 0;
    state.dropSpeed = Math.min(state.dropSpeed + 10, 620);
    state.obstacleDelay = Math.max(state.obstacleDelay - 12, 420);
  }

  obstacles.forEach((obstacle) => {
    obstacle.y += obstacle.speed * dt;
    obstacle.x += Math.sin(obstacle.wobble + performance.now() * 0.002) * 14 * dt;
    obstacle.x = clamp(obstacle.x, 0, rectWidth - obstacle.w);
  });

  collectibles.forEach((star) => {
    star.y += star.speed * dt;
    star.spin += dt * 7;
  });

  obstacles = obstacles.filter((obstacle) => {
    if (hitPlayer(obstacle)) {
      state.lives -= 1;
      playHitSound();
      burst(player.x + player.w / 2, player.y + player.h / 2, "#ff6b6b", 18);
      syncHud();
      if (state.lives <= 0) {
        endGame();
      }
      return false;
    }
    if (obstacle.y > rectHeight + 60) {
      state.score += 1;
      syncHud();
      return false;
    }
    return true;
  });

  collectibles = collectibles.filter((star) => {
    const starBox = { x: star.x, y: star.y, w: star.r, h: star.r };
    if (rectsOverlap({ x: player.x, y: player.y, w: player.w, h: player.h }, starBox)) {
      state.score += 5;
      playCollectSound();
      burst(star.x + star.r / 2, star.y + star.r / 2, "#ffd166", 10);
      syncHud();
      return false;
    }
    return star.y < rectHeight + 40;
  });

  state.particles = state.particles.filter((particle) => {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= 0.985;
    particle.vy *= 0.985;
    return particle.life > 0;
  });

  if (state.score > state.best) {
    state.best = state.score;
    bestEl.textContent = state.best;
  }

  syncHud();
}

function drawBackground(width, height) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "rgba(7, 16, 18, 0.08)");
  gradient.addColorStop(1, "rgba(1, 3, 4, 0.35)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "rgba(126, 247, 198, 0.07)";
  for (let i = 0; i < state.stars.length; i++) {
    const star = state.stars[i];
    star.y += star.speed;
    if (star.y > height) {
      star.y = -2;
      star.x = Math.random() * width;
    }
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawPlayer() {
  const x = player.x;
  const y = player.y;

  ctx.save();
  ctx.shadowColor = "rgba(126, 247, 198, 0.9)";
  ctx.shadowBlur = 18;
  const body = ctx.createLinearGradient(x, y, x + player.w, y + player.h);
  body.addColorStop(0, "#7ef7c6");
  body.addColorStop(1, "#53c7ff");
  roundRect(x, y, player.w, player.h, 12, body);

  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
  ctx.fillRect(x + 14, y + 6, 10, 3);
  ctx.fillRect(x + 44, y + 6, 10, 3);
  ctx.restore();
}

function drawObstacle(obstacle) {
  ctx.save();
  ctx.shadowColor = "rgba(255, 107, 107, 0.75)";
  ctx.shadowBlur = 14;
  const grad = ctx.createLinearGradient(obstacle.x, obstacle.y, obstacle.x, obstacle.y + obstacle.h);
  grad.addColorStop(0, "#ff9f43");
  grad.addColorStop(1, "#ff5f6d");
  roundRect(obstacle.x, obstacle.y, obstacle.w, obstacle.h, 10, grad);
  ctx.restore();
}

function drawCollectible(star) {
  ctx.save();
  ctx.translate(star.x + star.r / 2, star.y + star.r / 2);
  ctx.rotate(star.spin);
  ctx.shadowColor = "rgba(255, 209, 102, 0.9)";
  ctx.shadowBlur = 20;
  ctx.fillStyle = "#ffd166";
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
    const outerX = Math.cos(a) * star.r * 0.7;
    const outerY = Math.sin(a) * star.r * 0.7;
    if (i === 0) ctx.moveTo(outerX, outerY);
    else ctx.lineTo(outerX, outerY);
    const innerA = a + Math.PI / 5;
    ctx.lineTo(Math.cos(innerA) * star.r * 0.3, Math.sin(innerA) * star.r * 0.3);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawParticles() {
  ctx.save();
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function roundRect(x, y, w, h, radius, fillStyle) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  drawBackground(width, height);

  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, height - 44);
  ctx.lineTo(width, height - 44);
  ctx.stroke();
  ctx.restore();

  for (const collectible of collectibles) drawCollectible(collectible);
  for (const obstacle of obstacles) drawObstacle(obstacle);
  drawParticles();
  drawPlayer();

  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.font = "600 14px Trebuchet MS, sans-serif";
  ctx.fillText(state.running ? "Dodge." : "Press Start to play.", 16, 24);
  ctx.restore();
}

function loop(timestamp) {
  if (!state.running) {
    draw();
    return;
  }

  const dt = state.lastTime ? Math.min((timestamp - state.lastTime) / 1000, 0.033) : 0.016;
  state.lastTime = timestamp;

  update(dt);
  draw();

  if (state.running) {
    requestAnimationFrame(loop);
  }
}

function setInput(direction, active) {
  input[direction] = active;
}

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") setInput("left", true);
  if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") setInput("right", true);
  if (event.key === "Enter" && !state.running) startGame();
  if (event.key === "Escape") {
    state.running = false;
    showOverlay("Paused", "Hit Start Game to continue. Your current run will resume from the beginning.", true);
  }
});

window.addEventListener("keyup", (event) => {
  if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") setInput("left", false);
  if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") setInput("right", false);
});

function bindHold(button, direction) {
  const press = (e) => {
    e.preventDefault();
    ensureAudio();
    setInput(direction, true);
  };
  const release = (e) => {
    e.preventDefault();
    setInput(direction, false);
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointerleave", release);
  button.addEventListener("pointercancel", release);
}

const touchBar = document.createElement("div");
touchBar.className = "controls";
touchBar.style.position = "absolute";
touchBar.style.left = "50%";
touchBar.style.bottom = "16px";
touchBar.style.transform = "translateX(-50%)";
touchBar.style.zIndex = "2";
touchBar.innerHTML = `
  <button class="touch" id="leftBtn" aria-label="Move left">◀</button>
  <button class="touch" id="rightBtn" aria-label="Move right">▶</button>
`;
document.querySelector(".stage").appendChild(touchBar);
bindHold(document.getElementById("leftBtn"), "left");
bindHold(document.getElementById("rightBtn"), "right");

startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", () => {
  resetGame();
  startGame();
});

window.addEventListener("resize", () => {
  resize();
  if (!state.running) draw();
});

for (let i = 0; i < 60; i++) {
  state.stars.push({
    x: Math.random() * 800,
    y: Math.random() * 600,
    r: 0.8 + Math.random() * 1.4,
    speed: 0.3 + Math.random() * 1.2,
  });
}

resize();
resetGame();
