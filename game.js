(() => {
  "use strict";

  const STORAGE_KEYS = {
    highScore: "coin_collector_high_score",
    muted: "coin_collector_muted",
  };

  const LOGICAL_WIDTH = 480;
  const GROUND_HEIGHT = 64;

  // DOM References
  const canvasStage = document.getElementById("canvasStage");
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const scoreValueEl = document.getElementById("scoreValue");
  const highScoreValueEl = document.getElementById("highScoreValue");
  const speedValueEl = document.getElementById("speedValue");

  const startOverlay = document.getElementById("startOverlay");
  const pauseOverlay = document.getElementById("pauseOverlay");
  const gameOverOverlay = document.getElementById("gameOverOverlay");

  const playBtn = document.getElementById("playBtn");
  const pauseBtn = document.getElementById("pauseBtn");
  const pauseIcon = document.getElementById("pauseIcon");
  const playIcon = document.getElementById("playIcon");
  const soundBtn = document.getElementById("soundBtn");
  const soundOnIcon = document.getElementById("soundOnIcon");
  const soundOffIcon = document.getElementById("soundOffIcon");

  const resumeBtn = document.getElementById("resumeBtn");
  const pauseRestartBtn = document.getElementById("pauseRestartBtn");
  const restartBtn = document.getElementById("restartBtn");

  const newRecordBanner = document.getElementById("newRecordBanner");
  const finalScoreValueEl = document.getElementById("finalScoreValue");
  const finalHighScoreValueEl = document.getElementById("finalHighScoreValue");
  const coinsCaughtValueEl = document.getElementById("coinsCaughtValue");
  const topSpeedValueEl = document.getElementById("topSpeedValue");

  const leftTouchBtn = document.getElementById("leftTouchBtn");
  const rightTouchBtn = document.getElementById("rightTouchBtn");

  /**
   * Lightweight Web Audio API sound synthesizer (no external assets required).
   */
  class SoundManager {
    constructor() {
      this.ctx = null;
      this.muted = this.loadMutePreference();
    }

    loadMutePreference() {
      try {
        return localStorage.getItem(STORAGE_KEYS.muted) === "true";
      } catch {
        return false;
      }
    }

    saveMutePreference() {
      try {
        localStorage.setItem(STORAGE_KEYS.muted, String(this.muted));
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      this.saveMutePreference();
      if (!this.muted) {
        this.ensureContext();
        this.playClick();
      }
      return this.muted;
    }

    playTone(freq, duration, type = "sine", volume = 0.16, delay = 0, slideTo = null) {
      const audio = this.ensureContext();
      if (!audio) return;

      const start = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (slideTo !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(audio.destination);

      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    playClick() {
      this.playTone(540, 0.06, "triangle", 0.1, 0, 680);
    }

    playCoin(streak = 0) {
      const boost = Math.min(streak, 8) * 26;
      this.playTone(760 + boost, 0.09, "triangle", 0.16, 0, 920 + boost);
      this.playTone(1140 + boost, 0.14, "sine", 0.14, 0.055);
    }

    playStarCoin() {
      this.playTone(880, 0.09, "triangle", 0.16, 0);
      this.playTone(1174, 0.09, "triangle", 0.16, 0.06);
      this.playTone(1568, 0.18, "sine", 0.18, 0.12);
    }

    playSpeedUp() {
      this.playTone(523.25, 0.08, "triangle", 0.13, 0);
      this.playTone(659.25, 0.08, "triangle", 0.13, 0.07);
      this.playTone(783.99, 0.16, "triangle", 0.15, 0.14);
    }

    playGameOver() {
      const audio = this.ensureContext();
      if (!audio) return;

      // Short explosion noise burst
      const bufferSize = Math.floor(audio.sampleRate * 0.25);
      const buffer = audio.createBuffer(1, bufferSize, audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = audio.createBufferSource();
      noise.buffer = buffer;

      const filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(700, audio.currentTime);
      filter.frequency.exponentialRampToValueAtTime(90, audio.currentTime + 0.24);

      const noiseGain = audio.createGain();
      noiseGain.gain.setValueAtTime(0.28, audio.currentTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.24);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(audio.destination);
      noise.start();

      // Descending game-over synth notes
      this.playTone(320, 0.16, "sawtooth", 0.12, 0.06, 220);
      this.playTone(220, 0.26, "sawtooth", 0.11, 0.2, 110);
    }
  }

  const sound = new SoundManager();

  // Game State
  const state = {
    mode: "start", // "start" | "playing" | "paused" | "dying" | "gameover"
    logicalWidth: LOGICAL_WIDTH,
    logicalHeight: 640,
    score: 0,
    highScore: loadHighScore(),
    coinsCaught: 0,
    streak: 0,
    speedMultiplier: 1.0,
    topSpeed: 1.0,
    nextSpeedMilestone: 100,
    elapsed: 0,
    spawnTimer: 0,
    shakeTime: 0,
    shakeIntensity: 0,
    deathTimer: 0,
    isNewRecord: false,
    lastFrameTime: 0,
    animationId: null,
  };

  const input = {
    leftKey: false,
    rightKey: false,
    aKey: false,
    dKey: false,
    touchLeft: false,
    touchRight: false,
    canvasPointerActive: false,
    canvasPointerDir: 0,
  };

  const player = {
    x: LOGICAL_WIDTH / 2,
    y: 548,
    width: 52,
    height: 54,
    vx: 0,
    maxSpeed: 375,
    accel: 2600,
    friction: 2200,
    facing: 1,
    walkCycle: 0,
    squash: 0,
    hit: false,
  };

  let items = [];
  let particles = [];
  let floatingTexts = [];
  let clouds = [];

  function loadHighScore() {
    try {
      const saved = Number.parseInt(localStorage.getItem(STORAGE_KEYS.highScore) || "0", 10);
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function saveHighScore(value) {
    try {
      localStorage.setItem(STORAGE_KEYS.highScore, String(value));
    } catch {
      // Ignore storage errors
    }
  }

  function initClouds() {
    clouds = [
      { x: 65, y: 78, scale: 0.9, speed: 12 },
      { x: 245, y: 124, scale: 0.72, speed: 9 },
      { x: 390, y: 64, scale: 1.05, speed: 14 },
    ];
  }

  function resizeCanvas() {
    const rect = canvasStage.getBoundingClientRect();
    const width = Math.max(240, rect.width);
    const height = Math.max(300, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const scale = width / LOGICAL_WIDTH;
    state.logicalWidth = LOGICAL_WIDTH;
    state.logicalHeight = height / scale;

    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

    // Keep player grounded cleanly when viewport resizes
    player.y = state.logicalHeight - GROUND_HEIGHT - player.height / 2 + 4;
    player.x = clamp(player.x, player.width / 2 + 10, state.logicalWidth - player.width / 2 - 10);
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function drawRoundedRectPath(x, y, width, height, radius) {
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, width, height, radius);
      return;
    }
    const r = Math.min(radius, width / 2, height / 2);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  }

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function updateHud() {
    scoreValueEl.textContent = String(state.score);
    highScoreValueEl.textContent = String(state.highScore);
    speedValueEl.textContent = `${state.speedMultiplier.toFixed(1)}x`;
  }

  function updateSoundButtonUI() {
    soundOnIcon.classList.toggle("hidden", sound.muted);
    soundOffIcon.classList.toggle("hidden", !sound.muted);
    soundBtn.setAttribute("aria-label", sound.muted ? "Unmute sound" : "Mute sound");
  }

  function updatePauseButtonUI() {
    const isPaused = state.mode === "paused";
    pauseIcon.classList.toggle("hidden", isPaused);
    playIcon.classList.toggle("hidden", !isPaused);
    pauseBtn.disabled = state.mode !== "playing" && state.mode !== "paused";
    pauseBtn.setAttribute("aria-label", isPaused ? "Resume game" : "Pause game");
  }

  function setOverlayVisibility(targetOverlay) {
    [startOverlay, pauseOverlay, gameOverOverlay].forEach((overlay) => {
      overlay.classList.toggle("overlay-visible", overlay === targetOverlay);
    });
  }

  function resetGameState() {
    state.score = 0;
    state.coinsCaught = 0;
    state.streak = 0;
    state.speedMultiplier = 1.0;
    state.topSpeed = 1.0;
    state.nextSpeedMilestone = 100;
    state.elapsed = 0;
    state.spawnTimer = 0.25;
    state.shakeTime = 0;
    state.shakeIntensity = 0;
    state.deathTimer = 0;
    state.isNewRecord = false;

    player.x = state.logicalWidth / 2;
    player.y = state.logicalHeight - GROUND_HEIGHT - player.height / 2 + 4;
    player.vx = 0;
    player.facing = 1;
    player.walkCycle = 0;
    player.squash = 0;
    player.hit = false;

    items = [];
    particles = [];
    floatingTexts = [];

    clearInputs();
    updateHud();
  }

  function clearInputs() {
    input.leftKey = false;
    input.rightKey = false;
    input.aKey = false;
    input.dKey = false;
    input.touchLeft = false;
    input.touchRight = false;
    input.canvasPointerActive = false;
    input.canvasPointerDir = 0;
    leftTouchBtn.classList.remove("is-pressed");
    rightTouchBtn.classList.remove("is-pressed");
  }

  function startGame() {
    sound.ensureContext();
    sound.playClick();
    resetGameState();
    state.mode = "playing";
    setOverlayVisibility(null);
    updatePauseButtonUI();
  }

  function pauseGame() {
    if (state.mode !== "playing") return;
    sound.playClick();
    state.mode = "paused";
    clearInputs();
    setOverlayVisibility(pauseOverlay);
    updatePauseButtonUI();
  }

  function resumeGame() {
    if (state.mode !== "paused") return;
    sound.playClick();
    state.mode = "playing";
    state.lastFrameTime = performance.now();
    setOverlayVisibility(null);
    updatePauseButtonUI();
  }

  function togglePause() {
    if (state.mode === "playing") {
      pauseGame();
    } else if (state.mode === "paused") {
      resumeGame();
    }
  }

  function triggerBombHit(item) {
    state.mode = "dying";
    state.deathTimer = 0.48;
    state.shakeTime = 0.42;
    state.shakeIntensity = 10;
    player.hit = true;
    clearInputs();
    updatePauseButtonUI();

    sound.playGameOver();
    spawnBurst(item.x, item.y, ["#ef4444", "#f97316", "#fde047", "#334155"], 26, 260);
    spawnFloatingText(item.x, item.y - 12, "BOOM!", "#dc2626", 1.25);
  }

  function finishGameOver() {
    state.mode = "gameover";
    finalScoreValueEl.textContent = String(state.score);
    finalHighScoreValueEl.textContent = String(state.highScore);
    coinsCaughtValueEl.textContent = String(state.coinsCaught);
    topSpeedValueEl.textContent = `${state.topSpeed.toFixed(1)}x`;
    newRecordBanner.classList.toggle("hidden", !state.isNewRecord);
    setOverlayVisibility(gameOverOverlay);
    updatePauseButtonUI();
  }

  function spawnItem() {
    const margin = 32;
    const x = randomRange(margin, state.logicalWidth - margin);

    // Gentle grace period during the first 1.5 seconds
    const hazardChance = state.elapsed < 1.5
      ? 0
      : Math.min(0.42, 0.2 + (state.speedMultiplier - 1.0) * 0.11);

    let kind = "coin";
    if (Math.random() < hazardChance) {
      kind = Math.random() < 0.68 ? "bomb" : "spike";
    } else if (Math.random() < 0.14) {
      kind = "star";
    }

    // Avoid spawning hazards tightly clustered across the top so there is always room to dodge
    if (kind === "bomb" || kind === "spike") {
      const nearbyHazard = items.some(
        (other) =>
          (other.kind === "bomb" || other.kind === "spike") &&
          other.y < 110 &&
          Math.abs(other.x - x) < 76
      );
      if (nearbyHazard) {
        kind = "coin";
      }
    }

    const baseSpeed = kind === "star"
      ? randomRange(195, 235)
      : kind === "bomb" || kind === "spike"
      ? randomRange(175, 225)
      : randomRange(155, 205);

    const radius = kind === "bomb" ? 19 : kind === "spike" ? 18 : kind === "star" ? 18 : 16;

    items.push({
      kind,
      x,
      y: -radius - 10,
      radius,
      speed: baseSpeed * state.speedMultiplier,
      phase: randomRange(0, Math.PI * 2),
      rot: randomRange(0, Math.PI * 2),
      rotSpeed: randomRange(-3.2, 3.2),
      swayAmp: kind === "star" ? randomRange(18, 32) : 0,
      baseX: x,
    });
  }

  function spawnBurst(x, y, colors, count, maxSpeed = 160) {
    for (let i = 0; i < count; i++) {
      const angle = randomRange(0, Math.PI * 2);
      const speed = randomRange(40, maxSpeed);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        size: randomRange(3, 6.5),
        color: colors[i % colors.length],
        life: 0,
        maxLife: randomRange(0.32, 0.65),
      });
    }
  }

  function spawnFloatingText(x, y, text, color, scale = 1) {
    floatingTexts.push({
      x,
      y,
      text,
      color,
      scale,
      life: 0,
      maxLife: 0.78,
    });
  }

  function updateDifficulty() {
    // Smooth speed growth as score rises, capped at 3.2x for playability
    const computed = 1.0 + Math.min(2.2, state.score / 320);
    state.speedMultiplier = Math.round(computed * 10) / 10;
    if (state.speedMultiplier > state.topSpeed) {
      state.topSpeed = state.speedMultiplier;
    }

    if (state.score >= state.nextSpeedMilestone) {
      state.nextSpeedMilestone += 100;
      sound.playSpeedUp();
      spawnFloatingText(state.logicalWidth / 2, 110, "SPEED UP!", "#0284c7", 1.25);
    }
  }

  function collectCoin(item) {
    const points = item.kind === "star" ? 30 : 10;
    state.score += points;
    state.coinsCaught += 1;
    state.streak += 1;
    player.squash = 0.28;

    if (state.score > state.highScore) {
      state.highScore = state.score;
      state.isNewRecord = true;
      saveHighScore(state.highScore);
    }

    if (item.kind === "star") {
      sound.playStarCoin();
      spawnBurst(item.x, item.y, ["#ec4899", "#fde047", "#ffffff", "#a855f7"], 16, 190);
      spawnFloatingText(item.x, item.y - 10, `+${points}`, "#db2777", 1.15);
    } else {
      sound.playCoin(state.streak);
      spawnBurst(item.x, item.y, ["#facc15", "#f59e0b", "#fef9c3"], 11, 145);
      spawnFloatingText(item.x, item.y - 10, `+${points}`, "#b45309", 1.0);
    }

    updateDifficulty();
    updateHud();
  }

  function getMoveDirection() {
    const left = input.leftKey || input.aKey || input.touchLeft || (input.canvasPointerActive && input.canvasPointerDir < 0);
    const right = input.rightKey || input.dKey || input.touchRight || (input.canvasPointerActive && input.canvasPointerDir > 0);
    if (left && !right) return -1;
    if (right && !left) return 1;
    return 0;
  }

  function updatePlaying(dt) {
    state.elapsed += dt;

    // Update clouds gently
    for (const cloud of clouds) {
      cloud.x += cloud.speed * dt;
      if (cloud.x - 60 > state.logicalWidth) {
        cloud.x = -70;
      }
    }

    // Player movement
    const dir = getMoveDirection();
    if (dir !== 0) {
      player.vx += dir * player.accel * dt;
      player.vx = clamp(player.vx, -player.maxSpeed, player.maxSpeed);
      player.facing = dir;
      player.walkCycle += dt * 14;
    } else {
      const decel = player.friction * dt;
      if (Math.abs(player.vx) <= decel) {
        player.vx = 0;
      } else {
        player.vx -= Math.sign(player.vx) * decel;
      }
      player.walkCycle += dt * 2.2;
    }

    player.x += player.vx * dt;
    const minX = player.width / 2 + 10;
    const maxX = state.logicalWidth - player.width / 2 - 10;
    if (player.x < minX) {
      player.x = minX;
      player.vx = 0;
    } else if (player.x > maxX) {
      player.x = maxX;
      player.vx = 0;
    }

    player.squash = Math.max(0, player.squash - dt * 1.8);

    // Item spawning (faster as speedMultiplier climbs)
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnItem();
      const baseInterval = Math.max(0.28, 0.78 - (state.speedMultiplier - 1.0) * 0.22);
      state.spawnTimer = randomRange(baseInterval * 0.75, baseInterval * 1.18);
    }

    // Update falling items & check collisions
    const playerHitRadiusX = player.width * 0.42;
    const playerHitRadiusY = player.height * 0.42;

    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      item.y += item.speed * dt;
      item.phase += dt * 5.2;
      item.rot += item.rotSpeed * dt;

      if (item.swayAmp > 0) {
        item.x = clamp(
          item.baseX + Math.sin(item.phase * 0.65) * item.swayAmp,
          item.radius + 10,
          state.logicalWidth - item.radius - 10
        );
      }

      // Forgiving hitbox for hazards, slightly generous for coins
      const isHazard = item.kind === "bomb" || item.kind === "spike";
      const padding = isHazard ? -3 : 5;
      const dx = Math.abs(item.x - player.x);
      const dy = Math.abs(item.y - player.y);

      if (dx < playerHitRadiusX + item.radius + padding && dy < playerHitRadiusY + item.radius + padding) {
        items.splice(i, 1);
        if (isHazard) {
          triggerBombHit(item);
          return;
        } else {
          collectCoin(item);
          continue;
        }
      }

      // Remove items that fall past the ground
      if (item.y - item.radius > state.logicalHeight - GROUND_HEIGHT + 16) {
        if (!isHazard) {
          state.streak = 0;
        }
        items.splice(i, 1);
      }
    }
  }

  function updateParticlesAndEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += 380 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        floatingTexts.splice(i, 1);
        continue;
      }
      ft.y -= 48 * dt;
    }

    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
    }
  }

  // Rendering Helpers
  function drawBackground(timeSec) {
    const w = state.logicalWidth;
    const h = state.logicalHeight;
    const groundY = h - GROUND_HEIGHT;

    // Bright sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
    skyGrad.addColorStop(0, "#38bdf8");
    skyGrad.addColorStop(0.58, "#bae6fd");
    skyGrad.addColorStop(1, "#fef9c3");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Cheerful sun with soft glow
    const sunX = w - 74;
    const sunY = 74;
    const pulse = 1 + Math.sin(timeSec * 2.2) * 0.06;

    const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 68 * pulse);
    glow.addColorStop(0, "rgba(254, 240, 138, 0.95)");
    glow.addColorStop(0.45, "rgba(253, 224, 71, 0.38)");
    glow.addColorStop(1, "rgba(253, 224, 71, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 68 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(sunX, sunY, 24, 0, Math.PI * 2);
    ctx.fill();

    // Fluffy clouds
    for (const c of clouds) {
      drawCloud(c.x, c.y, c.scale);
    }

    // Distant rolling hills
    ctx.fillStyle = "#6ee7b7";
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.quadraticCurveTo(w * 0.25, groundY - 56, w * 0.55, groundY - 18);
    ctx.quadraticCurveTo(w * 0.82, groundY + 10, w, groundY - 38);
    ctx.lineTo(w, groundY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#34d399";
    ctx.beginPath();
    ctx.moveTo(0, groundY - 12);
    ctx.quadraticCurveTo(w * 0.34, groundY - 40, w * 0.68, groundY - 12);
    ctx.quadraticCurveTo(w * 0.88, groundY + 4, w, groundY - 18);
    ctx.lineTo(w, groundY);
    ctx.lineTo(0, groundY);
    ctx.closePath();
    ctx.fill();

    // Foreground grass & warm earth
    ctx.fillStyle = "#10b981";
    ctx.fillRect(0, groundY, w, 16);

    ctx.fillStyle = "#92400e";
    ctx.fillRect(0, groundY + 14, w, GROUND_HEIGHT - 14);

    // Grass highlights
    ctx.fillStyle = "#a7f3d0";
    for (let gx = 16; gx < w; gx += 46) {
      ctx.beginPath();
      ctx.arc(gx, groundY + 3, 5, Math.PI, 0);
      ctx.fill();
    }
  }

  function drawCloud(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.arc(18, -6, 22, 0, Math.PI * 2);
    ctx.arc(38, 0, 17, 0, Math.PI * 2);
    ctx.arc(18, 8, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawGoldCoin(item) {
    const spinWidth = Math.max(0.28, Math.abs(Math.cos(item.phase)));
    ctx.save();
    ctx.translate(item.x, item.y);

    // Subtle glow
    ctx.fillStyle = "rgba(250, 204, 21, 0.25)";
    ctx.beginPath();
    ctx.arc(0, 0, item.radius + 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(spinWidth, 1);

    // Coin rim
    ctx.fillStyle = "#d97706";
    ctx.beginPath();
    ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
    ctx.fill();

    // Coin face
    const grad = ctx.createLinearGradient(-item.radius, -item.radius, item.radius, item.radius);
    grad.addColorStop(0, "#fef08a");
    grad.addColorStop(0.5, "#facc15");
    grad.addColorStop(1, "#f59e0b");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, item.radius - 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Inner emblem
    ctx.fillStyle = "#b45309";
    ctx.font = "900 16px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("$", 0, 1);

    ctx.restore();
  }

  function drawStarCoin(item) {
    ctx.save();
    ctx.translate(item.x, item.y);

    // Radiant pink-gold halo
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, item.radius + 10);
    glow.addColorStop(0, "rgba(244, 114, 182, 0.55)");
    glow.addColorStop(1, "rgba(244, 114, 182, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, item.radius + 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(Math.sin(item.phase) * 0.28);

    // 5-point star shape
    const spikes = 5;
    const outerR = item.radius + 1;
    const innerR = item.radius * 0.48;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (i * Math.PI) / spikes - Math.PI / 2;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
    grad.addColorStop(0, "#fdf2f8");
    grad.addColorStop(0.45, "#f472b6");
    grad.addColorStop(1, "#db2777");
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#fde047";
    ctx.stroke();

    ctx.restore();
  }

  function drawBomb(item, timeSec) {
    ctx.save();
    ctx.translate(item.x, item.y);

    // Danger pulse halo
    const dangerAlpha = 0.2 + Math.sin(timeSec * 12 + item.phase) * 0.1;
    ctx.fillStyle = `rgba(239, 68, 68, ${dangerAlpha})`;
    ctx.beginPath();
    ctx.arc(0, 0, item.radius + 7, 0, Math.PI * 2);
    ctx.fill();

    // Fuse
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(4, -item.radius + 3);
    ctx.quadraticCurveTo(12, -item.radius - 7, 16, -item.radius - 3);
    ctx.stroke();

    // Flickering fuse spark
    const sparkSize = 4 + Math.sin(timeSec * 30 + item.phase) * 1.8;
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(17, -item.radius - 3, sparkSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(17, -item.radius - 3, sparkSize * 0.5, 0, Math.PI * 2);
    ctx.fill();

    // Bomb cap
    ctx.fillStyle = "#475569";
    ctx.fillRect(-5, -item.radius - 2, 10, 5);

    // Bomb body
    const bodyGrad = ctx.createRadialGradient(-6, -6, 2, 0, 0, item.radius);
    bodyGrad.addColorStop(0, "#64748b");
    bodyGrad.addColorStop(0.45, "#1e293b");
    bodyGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
    ctx.fill();

    // Warning cross icon
    ctx.strokeStyle = "#fca5a5";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-5, -4);
    ctx.lineTo(5, 6);
    ctx.moveTo(5, -4);
    ctx.lineTo(-5, 6);
    ctx.stroke();

    ctx.restore();
  }

  function drawSpikeObstacle(item) {
    ctx.save();
    ctx.translate(item.x, item.y);
    ctx.rotate(item.rot);

    // Red danger glow
    ctx.fillStyle = "rgba(220, 38, 38, 0.22)";
    ctx.beginPath();
    ctx.arc(0, 0, item.radius + 6, 0, Math.PI * 2);
    ctx.fill();

    // Outer spikes
    const spikeCount = 8;
    ctx.fillStyle = "#991b1b";
    for (let i = 0; i < spikeCount; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / spikeCount);
      ctx.beginPath();
      ctx.moveTo(-4.5, -item.radius + 4);
      ctx.lineTo(0, -item.radius - 6);
      ctx.lineTo(4.5, -item.radius + 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Core sphere
    const coreGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, item.radius - 2);
    coreGrad.addColorStop(0, "#7c3aed");
    coreGrad.addColorStop(1, "#3b0764");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, item.radius - 2, 0, Math.PI * 2);
    ctx.fill();

    // Angry eyes
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(-5, -1, 2.5, 0, Math.PI * 2);
    ctx.arc(5, -1, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPlayer() {
    const isMoving = Math.abs(player.vx) > 25;
    const bounce = isMoving ? Math.abs(Math.sin(player.walkCycle)) * 4 : Math.sin(player.walkCycle) * 1.5;
    const tilt = clamp(player.vx / player.maxSpeed, -1, 1) * 0.1;
    const scaleX = 1 + player.squash * 0.3;
    const scaleY = 1 - player.squash * 0.22;

    ctx.save();
    ctx.translate(player.x, player.y - bounce);

    // Ground shadow
    ctx.save();
    ctx.translate(0, player.height / 2 + bounce - 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 22 - bounce * 0.6, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.rotate(tilt);
    ctx.scale(scaleX, scaleY);

    // Animated feet
    const footOffset = isMoving ? Math.sin(player.walkCycle) * 7 : 0;
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.ellipse(-10 + footOffset, 22, 8, 5, 0, 0, Math.PI * 2);
    ctx.ellipse(10 - footOffset, 22, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cozy rounded body / tunic
    const bodyGrad = ctx.createLinearGradient(0, -18, 0, 20);
    bodyGrad.addColorStop(0, "#3b82f6");
    bodyGrad.addColorStop(1, "#1d4ed8");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    drawRoundedRectPath(-20, -10, 40, 30, 15);
    ctx.fill();

    // Golden belt & coin pouch buckle
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(-19, 8, 38, 5);
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    drawRoundedRectPath(-5, 6, 10, 9, 3);
    ctx.fill();

    // Head
    ctx.fillStyle = "#fed7aa";
    ctx.beginPath();
    ctx.arc(0, -14, 17, 0, Math.PI * 2);
    ctx.fill();

    // Explorer cap
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(0, -17, 17.5, Math.PI, 0);
    ctx.fill();
    // Cap brim facing movement direction
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.ellipse(player.facing * 9, -17, 13, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive eyes
    const eyeShift = player.facing * 3.5;
    if (player.hit) {
      // Dizzy X eyes on hit
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.2;
      [-5 + eyeShift, 5 + eyeShift].forEach((ex) => {
        ctx.beginPath();
        ctx.moveTo(ex - 2.5, -14);
        ctx.lineTo(ex + 2.5, -9);
        ctx.moveTo(ex + 2.5, -14);
        ctx.lineTo(ex - 2.5, -9);
        ctx.stroke();
      });
    } else {
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(-5 + eyeShift, -12, 2.7, 0, Math.PI * 2);
      ctx.arc(5 + eyeShift, -12, 2.7, 0, Math.PI * 2);
      ctx.fill();

      // Eye shine
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(-4.2 + eyeShift, -13, 1, 0, Math.PI * 2);
      ctx.arc(5.8 + eyeShift, -13, 1, 0, Math.PI * 2);
      ctx.fill();

      // Happy smile
      ctx.strokeStyle = "#9a3412";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(eyeShift, -8, 4.5, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawParticlesAndPopups() {
    for (const p of particles) {
      const alpha = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + alpha * 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const ft of floatingTexts) {
      const progress = ft.life / ft.maxLife;
      const alpha = 1 - progress * progress;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `900 ${Math.round(18 * ft.scale)}px Segoe UI, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function render(timeMs) {
    const timeSec = timeMs * 0.001;
    ctx.save();

    if (state.shakeTime > 0) {
      const mag = state.shakeIntensity * (state.shakeTime / 0.42);
      const sx = randomRange(-mag, mag);
      const sy = randomRange(-mag, mag);
      ctx.translate(sx, sy);
    }

    drawBackground(timeSec);

    for (const item of items) {
      if (item.kind === "coin") drawGoldCoin(item);
      else if (item.kind === "star") drawStarCoin(item);
      else if (item.kind === "bomb") drawBomb(item, timeSec);
      else drawSpikeObstacle(item);
    }

    drawPlayer();
    drawParticlesAndPopups();

    ctx.restore();
  }

  function gameLoop(now) {
    if (!state.lastFrameTime) state.lastFrameTime = now;
    const rawDt = (now - state.lastFrameTime) / 1000;
    state.lastFrameTime = now;
    const dt = Math.min(rawDt, 0.05);

    if (state.mode === "playing") {
      updatePlaying(dt);
      updateParticlesAndEffects(dt);
    } else if (state.mode === "dying") {
      updateParticlesAndEffects(dt);
      state.deathTimer -= dt;
      if (state.deathTimer <= 0) {
        finishGameOver();
      }
    } else if (state.mode === "start") {
      // Gentle idle animation on start screen
      player.walkCycle += dt * 2.2;
      for (const cloud of clouds) {
        cloud.x += cloud.speed * dt * 0.6;
        if (cloud.x - 60 > state.logicalWidth) cloud.x = -70;
      }
    }

    render(now);
    state.animationId = requestAnimationFrame(gameLoop);
  }

  // Keyboard Controls
  function handleKeyDown(e) {
    const key = e.key.toLowerCase();

    if (e.key === "ArrowLeft") {
      input.leftKey = true;
      if (state.mode === "playing") e.preventDefault();
    } else if (e.key === "ArrowRight") {
      input.rightKey = true;
      if (state.mode === "playing") e.preventDefault();
    } else if (key === "a") {
      input.aKey = true;
    } else if (key === "d") {
      input.dKey = true;
    } else if (key === "p" || e.key === "Escape") {
      if (state.mode === "playing" || state.mode === "paused") {
        togglePause();
      }
    } else if (key === "m") {
      sound.toggleMute();
      updateSoundButtonUI();
    } else if (e.key === "Enter" || e.key === " ") {
      if (state.mode === "start" || state.mode === "gameover") {
        e.preventDefault();
        startGame();
      }
    }
  }

  function handleKeyUp(e) {
    const key = e.key.toLowerCase();
    if (e.key === "ArrowLeft") {
      input.leftKey = false;
    } else if (e.key === "ArrowRight") {
      input.rightKey = false;
    } else if (key === "a") {
      input.aKey = false;
    } else if (key === "d") {
      input.dKey = false;
    }
  }

  // Touch Button Binding (supports touch, pen, and mouse)
  function bindHoldButton(button, side) {
    const setPressed = (pressed) => {
      if (side === "left") input.touchLeft = pressed;
      else input.touchRight = pressed;
      button.classList.toggle("is-pressed", pressed);
    };

    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      sound.ensureContext();
      if (button.setPointerCapture) {
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture errors
        }
      }
      setPressed(true);
    });

    ["pointerup", "pointercancel", "lostpointercapture"].forEach((evt) => {
      button.addEventListener(evt, () => setPressed(false));
    });

    button.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  // Direct Canvas Touch / Drag Support for Mobile Convenience
  function updateCanvasPointerDirection(clientX) {
    const rect = canvas.getBoundingClientRect();
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * state.logicalWidth;
    const deadzone = 14;
    if (relX < player.x - deadzone) {
      input.canvasPointerDir = -1;
    } else if (relX > player.x + deadzone) {
      input.canvasPointerDir = 1;
    } else {
      input.canvasPointerDir = 0;
    }
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (state.mode !== "playing") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    sound.ensureContext();
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
    }
    input.canvasPointerActive = true;
    updateCanvasPointerDirection(e.clientX);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!input.canvasPointerActive || state.mode !== "playing") return;
    updateCanvasPointerDirection(e.clientX);
  });

  ["pointerup", "pointercancel", "lostpointercapture"].forEach((evt) => {
    canvas.addEventListener(evt, () => {
      input.canvasPointerActive = false;
      input.canvasPointerDir = 0;
    });
  });

  // UI Event Listeners (blur buttons after click so Space/Enter keys never re-trigger them)
  playBtn.addEventListener("click", () => {
    playBtn.blur();
    startGame();
  });
  restartBtn.addEventListener("click", () => {
    restartBtn.blur();
    startGame();
  });
  pauseRestartBtn.addEventListener("click", () => {
    pauseRestartBtn.blur();
    startGame();
  });
  resumeBtn.addEventListener("click", () => {
    resumeBtn.blur();
    resumeGame();
  });
  pauseBtn.addEventListener("click", () => {
    pauseBtn.blur();
    togglePause();
  });

  soundBtn.addEventListener("click", () => {
    soundBtn.blur();
    sound.toggleMute();
    updateSoundButtonUI();
  });

  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", clearInputs);
  window.addEventListener("resize", resizeCanvas);

  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(canvasStage);
  }

  bindHoldButton(leftTouchBtn, "left");
  bindHoldButton(rightTouchBtn, "right");

  // Initialize & Start Render Loop
  initClouds();
  resizeCanvas();
  updateHud();
  updateSoundButtonUI();
  updatePauseButtonUI();
  state.animationId = requestAnimationFrame(gameLoop);
})();
