import { LEVELS } from './levels.js';

const WORLD_HEIGHT = 520;
const MIN_WORLD_WIDTH = 460;

const DRONE_UP_ACCEL = -760;
const DRONE_GRAVITY = 420;
const DRONE_MAX_UP = -265;
const DRONE_MAX_DOWN = 225;
const DRONE_RADIUS = 18;
const INVULN_DURATION = 1.85;

// DOM Elements
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const stageWrap = document.getElementById('stage-wrap');

const hudRound = document.getElementById('hud-round');
const hudCategory = document.getElementById('hud-category');
const hudProgress = document.getElementById('hud-progress');
const hudScore = document.getElementById('hud-score');
const hudHeart = document.getElementById('hud-heart');
const hudHeartText = document.getElementById('hud-heart-text');
const soundBtn = document.getElementById('sound-btn');
const soundIconOn = document.getElementById('sound-icon-on');
const soundIconOff = document.getElementById('sound-icon-off');

const feedbackBanner = document.getElementById('feedback-banner');
const overlay = document.getElementById('overlay');
const overlayKicker = document.getElementById('overlay-kicker');
const overlayTitle = document.getElementById('overlay-title');
const overlayDesc = document.getElementById('overlay-desc');
const overlayBriefing = document.getElementById('overlay-briefing');
const briefingCategory = document.getElementById('briefing-category');
const briefingGoal = document.getElementById('briefing-goal');
const briefingHeart = document.getElementById('briefing-heart');
const overlayReason = document.getElementById('overlay-reason');
const overlayBtn = document.getElementById('overlay-btn');
const overlayHint = document.getElementById('overlay-hint');
const thrustBtn = document.getElementById('thrust-btn');

// Lightweight Web Audio FX (no external files)
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    soundBtn.setAttribute('aria-pressed', String(!this.muted));
    soundBtn.setAttribute('aria-label', this.muted ? 'Unmute sound effects' : 'Mute sound effects');
    soundIconOn.classList.toggle('hidden', this.muted);
    soundIconOff.classList.toggle('hidden', !this.muted);
    if (!this.muted) {
      this.unlock();
    }
  }

  playTone(freq, duration, type = 'sine', volume = 0.12, delay = 0, endFreq = null) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playCollect() {
    this.unlock();
    this.playTone(523.25, 0.11, 'triangle', 0.12, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.12, 0.06);
  }

  playHit(fatal = false) {
    this.unlock();
    if (fatal) {
      this.playTone(210, 0.24, 'sawtooth', 0.1, 0, 95);
      this.playTone(135, 0.34, 'sine', 0.14, 0.08, 65);
    } else {
      this.playTone(240, 0.18, 'triangle', 0.12, 0, 140);
    }
  }

  playRoundClear() {
    this.unlock();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.22, 'triangle', 0.12, idx * 0.08);
    });
  }
}

const sfx = new SoundFX();

// Game State
const state = {
  mode: 'START', // 'START' | 'PLAYING' | 'ROUND_CLEAR' | 'GAME_OVER' | 'VICTORY'
  roundIndex: 0,
  totalScore: 0,
  scoreAtRoundStart: 0,
  roundCollected: 0,
  spareHeart: true,
  invulnTimer: 0,
  shakeTimer: 0,
  worldWidth: 920,
  worldHeight: WORLD_HEIGHT,
  dpr: 1,
  time: 0,
  scrollOffset: 0,
  spawnTimer: 0,
  hazardTimer: 0,
  bubblesSinceTarget: 0,
  lastBubbleWasTarget: false,
  remainingTargets: [],
  distractorBag: [],
  bubbles: [],
  hazards: [],
  particles: [],
  floatingTexts: [],
  bgCritters: [],
  ambientBubbles: [],
  drone: {
    x: 210,
    y: WORLD_HEIGHT * 0.48,
    vy: 0,
    tilt: 0,
    propAngle: 0,
    exhaustTimer: 0,
  },
  input: {
    spaceDown: false,
    upDown: false,
    btnPointerId: null,
    canvasPointerId: null,
  },
  feedbackTimer: 0,
  lastFrameTime: 0,
};

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function currentLevel() {
  return LEVELS[state.roundIndex];
}

function effectiveScrollSpeed() {
  const base = currentLevel().scrollSpeed;
  const widthFactor = Math.max(0.64, Math.min(1, state.worldWidth / 800));
  return base * widthFactor;
}

function isThrusting() {
  return (
    state.mode === 'PLAYING' &&
    (state.input.spaceDown ||
      state.input.upDown ||
      state.input.btnPointerId !== null ||
      state.input.canvasPointerId !== null)
  );
}

function updateThrustButtonVisual() {
  const active =
    state.input.spaceDown ||
    state.input.upDown ||
    state.input.btnPointerId !== null ||
    state.input.canvasPointerId !== null;
  thrustBtn.classList.toggle('active', active);
  thrustBtn.setAttribute('aria-pressed', String(active));
}

function showFeedback(text, positive = false, duration = 2.4) {
  feedbackBanner.textContent = text;
  feedbackBanner.classList.toggle('positive', positive);
  feedbackBanner.hidden = false;
  // Restart subtle fade animation cleanly
  feedbackBanner.style.animation = 'none';
  void feedbackBanner.offsetWidth;
  feedbackBanner.style.animation = '';
  state.feedbackTimer = duration;
}

function hideFeedback() {
  feedbackBanner.hidden = true;
  state.feedbackTimer = 0;
}

function updateHud() {
  const level = currentLevel();
  hudRound.textContent = `Round ${level.roundNumber} of ${LEVELS.length}`;
  hudCategory.textContent = level.category;
  hudProgress.textContent = `${state.roundCollected} / ${level.targetGoal}`;
  hudScore.textContent = String(state.totalScore);

  hudHeart.classList.toggle('used', !state.spareHeart);
  hudHeartText.textContent = state.spareHeart ? 'Spare heart' : 'No spare heart';
}

function showOverlay(mode, extraReason = '') {
  state.mode = mode;
  const level = currentLevel();

  overlay.hidden = false;
  overlayReason.hidden = true;
  overlayBriefing.classList.remove('hidden');
  overlayHint.classList.remove('hidden');

  if (mode === 'START') {
    overlayKicker.textContent = `Round ${level.roundNumber} of ${LEVELS.length} · ${level.themeTitle}`;
    overlayTitle.textContent = 'Deep Sea Drone';
    overlayDesc.textContent =
      'Steer your research drone and collect floating word bubbles that match the category.';
    briefingCategory.textContent = level.category;
    briefingGoal.textContent = `${level.targetGoal} words`;
    briefingHeart.textContent = '1 spare heart';
    overlayBtn.textContent = 'Start round';
  } else if (mode === 'ROUND_CLEAR') {
    const nextLevel = LEVELS[state.roundIndex + 1];
    overlayKicker.textContent = `Round ${level.roundNumber} Complete · ${level.category}`;
    overlayTitle.textContent = 'Round Clear!';
    overlayDesc.textContent = `Great flying! Your spare heart is restored for Round ${nextLevel.roundNumber}: ${nextLevel.category} in a ${nextLevel.themeTitle.toLowerCase()}.`;
    briefingCategory.textContent = nextLevel.category;
    briefingGoal.textContent = `${nextLevel.targetGoal} words`;
    briefingHeart.textContent = 'Restored';
    overlayBtn.textContent = 'Next round';
  } else if (mode === 'GAME_OVER') {
    overlayKicker.textContent = `Round ${level.roundNumber} · ${level.themeTitle}`;
    overlayTitle.textContent = 'Drone Damaged';
    overlayDesc.textContent = `You collected ${state.roundCollected} / ${level.targetGoal} ${level.category.toLowerCase()} words.`;
    overlayReason.textContent = extraReason || 'Your drone took a second hit.';
    overlayReason.hidden = false;
    overlayBriefing.classList.add('hidden');
    overlayBtn.textContent = 'Retry round';
  } else if (mode === 'VICTORY') {
    overlayKicker.textContent = 'Expedition Complete';
    overlayTitle.textContent = 'All three rounds cleared';
    overlayDesc.textContent = `You mastered Fruits, Furniture, and Animals with a final score of ${state.totalScore} points.`;
    overlayBriefing.classList.add('hidden');
    overlayHint.classList.add('hidden');
    overlayBtn.textContent = 'Play again';
  }

  clearInputs();
}

function clearInputs() {
  state.input.spaceDown = false;
  state.input.upDown = false;
  state.input.btnPointerId = null;
  state.input.canvasPointerId = null;
  updateThrustButtonVisual();
}

function initAmbientScenery() {
  state.ambientBubbles = Array.from({ length: 24 }, () => ({
    x: Math.random() * state.worldWidth,
    y: Math.random() * state.worldHeight,
    r: 1.5 + Math.random() * 3.5,
    speed: 18 + Math.random() * 28,
    drift: Math.random() * Math.PI * 2,
  }));

  state.bgCritters = Array.from({ length: 7 }, (_, idx) => ({
    x: (state.worldWidth / 7) * idx + Math.random() * 80,
    y: 90 + Math.random() * (state.worldHeight - 180),
    size: 7 + Math.random() * 8,
    speed: 14 + Math.random() * 18,
    phase: Math.random() * Math.PI * 2,
  }));
}

function startRound(roundIdx, resetTotalScore = false) {
  if (resetTotalScore) {
    state.totalScore = 0;
  }
  state.roundIndex = roundIdx;
  state.scoreAtRoundStart = state.totalScore;
  state.roundCollected = 0;
  state.spareHeart = true;
  state.invulnTimer = 0;
  state.shakeTimer = 0;

  const level = currentLevel();
  state.remainingTargets = shuffleArray(level.correctWords);
  state.distractorBag = shuffleArray(level.distractors);
  state.bubbles = [];
  state.hazards = [];
  state.particles = [];
  state.floatingTexts = [];
  state.spawnTimer = 0.65;
  state.hazardTimer = 1.9;
  state.bubblesSinceTarget = 0;
  state.lastBubbleWasTarget = false;

  state.drone.x = Math.min(270, Math.round(state.worldWidth * 0.23));
  state.drone.y = state.worldHeight * 0.48;
  state.drone.vy = 0;
  state.drone.tilt = 0;

  hideFeedback();
  initAmbientScenery();
  updateHud();
  overlay.hidden = true;
  state.mode = 'PLAYING';
  canvas.focus({ preventScroll: true });

  // Spawn an inviting first target bubble right away so play starts smoothly
  spawnWordBubble(true, state.worldWidth * 0.78);
}

function resizeCanvas() {
  const rect = stageWrap.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const aspect = rect.width / rect.height;
  if (aspect >= MIN_WORLD_WIDTH / WORLD_HEIGHT) {
    state.worldHeight = WORLD_HEIGHT;
    state.worldWidth = WORLD_HEIGHT * aspect;
  } else {
    state.worldWidth = MIN_WORLD_WIDTH;
    state.worldHeight = MIN_WORLD_WIDTH / aspect;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.dpr = dpr;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);

  state.drone.x = Math.min(270, Math.round(state.worldWidth * 0.23));
}

// Measure bubble radius so every word fits comfortably and identically styled
function measureBubbleShape(word) {
  ctx.save();
  ctx.font = '700 18px "Plus Jakarta Sans", "Avenir Next", "Segoe UI", system-ui, sans-serif';
  const textWidth = ctx.measureText(word).width;
  ctx.restore();
  const rx = Math.max(46, Math.round(textWidth / 2 + 22));
  const ry = 32;
  return { rx, ry };
}

function getHazardBoundsAtX(hazard, xRangeStart, xRangeEnd) {
  if (hazard.x + hazard.width / 2 < xRangeStart || hazard.x - hazard.width / 2 > xRangeEnd) {
    return null;
  }
  if (hazard.type === 'rock') {
    if (hazard.fromTop) {
      return { top: 0, bottom: hazard.height + 10 };
    }
    return { top: state.worldHeight - 30 - hazard.height - 10, bottom: state.worldHeight };
  }
  if (hazard.type === 'jellyfish') {
    const minY = hazard.baseY - hazard.bobAmp - 30;
    const maxY = hazard.baseY + hazard.bobAmp + 48;
    return { top: minY, bottom: maxY };
  }
  if (hazard.type === 'vent') {
    const top = state.worldHeight - 32 - hazard.columnHeight - 12;
    return { top, bottom: state.worldHeight };
  }
  return null;
}

function isBubbleSlotSafe(spawnX, centerY, rx, ry) {
  const minCenterY = 82;
  const maxCenterY = state.worldHeight - 90;
  if (centerY < minCenterY || centerY > maxCenterY) return false;

  // Keep generous distance from every hazard
  for (const h of state.hazards) {
    const bounds = getHazardBoundsAtX(h, spawnX - rx - 78, spawnX + rx + 78);
    if (!bounds) continue;
    const bubbleTop = centerY - ry - 52;
    const bubbleBottom = centerY + ry + 52;
    if (bubbleBottom > bounds.top && bubbleTop < bounds.bottom) {
      return false;
    }
  }

  // Keep generous distance from other nearby bubbles so player is never forced through a wrong word
  for (const b of state.bubbles) {
    const dx = Math.abs(b.x - spawnX);
    const dy = Math.abs(b.y - centerY);
    if (dx < b.rx + rx + 62 && dy < b.ry + ry + 56) {
      return false;
    }
  }

  return true;
}

function findSafeBubblePosition(initialX, rx, ry) {
  const minY = 92;
  const maxY = state.worldHeight - 98;
  const candidateOffsets = [0, 72, 136, 196];

  for (const xOff of candidateOffsets) {
    const tryX = initialX + xOff;
    const candidates = [];
    for (let i = 0; i < 14; i += 1) {
      candidates.push(minY + Math.random() * (maxY - minY));
    }
    // Also add deterministic band anchors to guarantee coverage
    candidates.push(115, 195, 270, 345, 405);

    for (const tryY of candidates) {
      if (isBubbleSlotSafe(tryX, tryY, rx, ry)) {
        return { x: tryX, y: tryY };
      }
    }
  }

  return null;
}

function nextDistractor() {
  if (state.distractorBag.length === 0) {
    state.distractorBag = shuffleArray(currentLevel().distractors);
  }
  return state.distractorBag.pop();
}

function spawnWordBubble(forceTarget = false, customX = null) {
  const hasTargetsLeft = state.remainingTargets.length > 0;
  if (!hasTargetsLeft && forceTarget) return;

  let pickTarget = false;
  if (forceTarget && hasTargetsLeft) {
    pickTarget = true;
  } else if (hasTargetsLeft) {
    if (state.bubblesSinceTarget >= 1) {
      pickTarget = true;
    } else {
      pickTarget = Math.random() < 0.64;
    }
  }

  let word = '';
  let isTarget = false;
  let feedback = '';

  if (pickTarget) {
    word = state.remainingTargets.pop();
    isTarget = true;
    state.bubblesSinceTarget = 0;
    state.lastBubbleWasTarget = true;
  } else {
    const distractor = nextDistractor();
    word = distractor.word;
    feedback = distractor.feedback;
    isTarget = false;
    state.bubblesSinceTarget += 1;
    state.lastBubbleWasTarget = false;
  }

  const { rx, ry } = measureBubbleShape(word);
  const startX = customX !== null ? customX : state.worldWidth + rx + 26;
  const pos = findSafeBubblePosition(startX, rx, ry);

  if (!pos) {
    // Couldn't find a clear lane right now — return target word to pool immediately
    if (isTarget) {
      state.remainingTargets.unshift(word);
    }
    return;
  }

  state.bubbles.push({
    word,
    isTarget,
    feedback,
    x: pos.x,
    baseY: pos.y,
    y: pos.y,
    rx,
    ry,
    bobPhase: Math.random() * Math.PI * 2,
    bobSpeed: 1.5 + Math.random() * 0.7,
    collected: false,
  });
}

function spawnHazard() {
  // Ensure minimum horizontal gap from latest hazard
  const spawnX = state.worldWidth + 95;
  for (const h of state.hazards) {
    if (Math.abs(h.x - spawnX) < 250) {
      return;
    }
  }

  const roll = Math.random();
  let hazard = null;

  if (roll < 0.36) {
    const fromTop = Math.random() < 0.5;
    const height = 105 + Math.random() * 58;
    const width = 66 + Math.random() * 20;
    hazard = {
      type: 'rock',
      x: spawnX,
      fromTop,
      width,
      height,
      seed: Math.random() * 100,
      hitReason: 'Hit by a rock formation.',
    };
  } else if (roll < 0.7) {
    const baseY = 135 + Math.random() * (state.worldHeight - 280);
    hazard = {
      type: 'jellyfish',
      x: spawnX,
      baseY,
      y: baseY,
      width: 56,
      radius: 24,
      bobAmp: 28 + Math.random() * 12,
      bobSpeed: 1.35 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
      hitReason: 'Stung by a drifting jellyfish.',
    };
  } else {
    const columnHeight = 138 + Math.random() * 44;
    hazard = {
      type: 'vent',
      x: spawnX,
      width: 44,
      columnHeight,
      phase: Math.random() * Math.PI * 2,
      hitReason: 'Caught in an underwater vent.',
    };
  }

  // Verify the new hazard won't overlap any already-queued offscreen bubble
  for (const b of state.bubbles) {
    const bounds = getHazardBoundsAtX(hazard, b.x - b.rx - 52, b.x + b.rx + 52);
    if (bounds) {
      if (b.y + b.ry + 46 > bounds.top && b.y - b.ry - 46 < bounds.bottom) {
        return; // Skip this hazard slot rather than trapping a bubble
      }
    }
  }

  state.hazards.push(hazard);
}

function spawnBurst(x, y, color, count = 14) {
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const speed = 45 + Math.random() * 130;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: 2.5 + Math.random() * 4,
      life: 0.45 + Math.random() * 0.3,
      maxLife: 0.75,
      color,
    });
  }
}

function addFloatingText(x, y, text, color) {
  state.floatingTexts.push({
    x,
    y,
    text,
    color,
    life: 1.0,
    maxLife: 1.0,
  });
}

function handlePlayerHit(reason, isWrongWord = false) {
  if (state.invulnTimer > 0 || state.mode !== 'PLAYING') return;

  if (state.spareHeart) {
    state.spareHeart = false;
    state.invulnTimer = INVULN_DURATION;
    state.shakeTimer = 0.24;
    sfx.playHit(false);
    spawnBurst(state.drone.x, state.drone.y, '#fb7185', 16);
    updateHud();
    if (isWrongWord) {
      showFeedback(`${reason} Spare heart used!`, false, 2.7);
    } else {
      showFeedback(`${reason} Spare heart used!`, false, 2.2);
    }
  } else {
    state.shakeTimer = 0.35;
    sfx.playHit(true);
    spawnBurst(state.drone.x, state.drone.y, '#f87171', 22);
    hideFeedback();
    showOverlay('GAME_OVER', reason);
  }
}

function checkDroneBubbleCollision(drone, b) {
  // Capsule/ellipse check around bubble
  const dx = (drone.x - b.x) / (b.rx + DRONE_RADIUS - 6);
  const dy = (drone.y - b.y) / (b.ry + DRONE_RADIUS - 4);
  return dx * dx + dy * dy <= 1;
}

function checkDroneHazardCollision(drone, h) {
  if (h.type === 'rock') {
    const halfW = h.width * 0.42;
    const left = h.x - halfW;
    const right = h.x + halfW;
    const top = h.fromTop ? 0 : state.worldHeight - 30 - h.height + 10;
    const bottom = h.fromTop ? h.height - 10 : state.worldHeight;

    const closestX = Math.max(left, Math.min(drone.x, right));
    const closestY = Math.max(top, Math.min(drone.y, bottom));
    const dx = drone.x - closestX;
    const dy = drone.y - closestY;
    return dx * dx + dy * dy < (DRONE_RADIUS - 2) * (DRONE_RADIUS - 2);
  }

  if (h.type === 'jellyfish') {
    const dx = drone.x - h.x;
    const dy = drone.y - (h.y + 4);
    const hitR = h.radius + DRONE_RADIUS - 3;
    return dx * dx + dy * dy < hitR * hitR;
  }

  if (h.type === 'vent') {
    const halfW = 14;
    const left = h.x - halfW;
    const right = h.x + halfW;
    const bottom = state.worldHeight - 28;
    const top = bottom - h.columnHeight + 10;

    const closestX = Math.max(left, Math.min(drone.x, right));
    const closestY = Math.max(top, Math.min(drone.y, bottom));
    const dx = drone.x - closestX;
    const dy = drone.y - closestY;
    return dx * dx + dy * dy < (DRONE_RADIUS - 2) * (DRONE_RADIUS - 2);
  }

  return false;
}

function updateGame(dt) {
  state.time += dt;

  if (state.feedbackTimer > 0) {
    state.feedbackTimer -= dt;
    if (state.feedbackTimer <= 0) {
      hideFeedback();
    }
  }

  if (state.shakeTimer > 0) {
    state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  }

  // Always animate background particles lightly on menus too
  const bgScroll = state.mode === 'PLAYING' ? effectiveScrollSpeed() : 28;
  state.scrollOffset += bgScroll * dt;

  for (const ab of state.ambientBubbles) {
    ab.y -= ab.speed * dt;
    ab.x -= bgScroll * 0.25 * dt + Math.sin(state.time * 1.5 + ab.drift) * 6 * dt;
    if (ab.y < -10) {
      ab.y = state.worldHeight + 10;
      ab.x = Math.random() * state.worldWidth;
    }
    if (ab.x < -10) {
      ab.x = state.worldWidth + 10;
    }
  }

  for (const fish of state.bgCritters) {
    fish.x -= (fish.speed + bgScroll * 0.18) * dt;
    if (fish.x < -40) {
      fish.x = state.worldWidth + 40;
      fish.y = 85 + Math.random() * (state.worldHeight - 170);
    }
  }

  // Update particles & floating texts
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.96;
    p.vy *= 0.96;
    p.life -= dt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
    }
  }

  for (let i = state.floatingTexts.length - 1; i >= 0; i -= 1) {
    const ft = state.floatingTexts[i];
    ft.y -= 36 * dt;
    ft.life -= dt;
    if (ft.life <= 0) {
      state.floatingTexts.splice(i, 1);
    }
  }

  if (state.mode !== 'PLAYING') {
    // Gentle idle hover on start/end screens
    state.drone.propAngle += dt * 10;
    if (state.mode === 'START') {
      state.drone.y = state.worldHeight * 0.48 + Math.sin(state.time * 2.1) * 10;
      state.drone.tilt = Math.sin(state.time * 2.1) * 0.04;
    }
    return;
  }

  const level = currentLevel();
  const scrollSpeed = effectiveScrollSpeed();

  // Drone physics
  const thrusting = isThrusting();
  const accel = thrusting ? DRONE_UP_ACCEL : DRONE_GRAVITY;
  state.drone.vy += accel * dt;
  state.drone.vy = Math.max(DRONE_MAX_UP, Math.min(DRONE_MAX_DOWN, state.drone.vy));
  state.drone.y += state.drone.vy * dt;

  const minY = 44;
  const maxY = state.worldHeight - 54;
  if (state.drone.y < minY) {
    state.drone.y = minY;
    state.drone.vy = Math.max(0, state.drone.vy * 0.2);
  } else if (state.drone.y > maxY) {
    state.drone.y = maxY;
    state.drone.vy = Math.min(0, state.drone.vy * 0.2);
  }

  const targetTilt = (state.drone.vy / DRONE_MAX_DOWN) * 0.25;
  state.drone.tilt += (targetTilt - state.drone.tilt) * Math.min(1, dt * 10);
  state.drone.propAngle += dt * (thrusting ? 28 : 13);

  if (thrusting) {
    state.drone.exhaustTimer -= dt;
    if (state.drone.exhaustTimer <= 0) {
      state.drone.exhaustTimer = 0.065;
      state.particles.push({
        x: state.drone.x - 24,
        y: state.drone.y + 4 + (Math.random() - 0.5) * 6,
        vx: -55 - Math.random() * 35,
        vy: 15 + Math.random() * 25,
        r: 2.2 + Math.random() * 2.4,
        life: 0.42,
        maxLife: 0.42,
        color: 'rgba(186, 242, 255, 0.85)',
      });
    }
  }

  if (state.invulnTimer > 0) {
    state.invulnTimer = Math.max(0, state.invulnTimer - dt);
  }

  // Spawning bubbles & hazards
  const speedRatio = level.scrollSpeed / scrollSpeed;
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    spawnWordBubble();
    state.spawnTimer = level.spawnInterval * speedRatio * (0.86 + Math.random() * 0.28);
  }

  state.hazardTimer -= dt;
  if (state.hazardTimer <= 0) {
    spawnHazard();
    state.hazardTimer = (2.6 + Math.random() * 1.1) * speedRatio;
  }

  // Move hazards & check collisions
  for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
    const h = state.hazards[i];
    h.x -= scrollSpeed * dt;
    if (h.type === 'jellyfish') {
      h.y = h.baseY + Math.sin(state.time * h.bobSpeed + h.phase) * h.bobAmp;
    }

    if (state.invulnTimer <= 0 && checkDroneHazardCollision(state.drone, h)) {
      handlePlayerHit(h.hitReason, false);
      if (state.mode !== 'PLAYING') return;
    }

    if (h.x < -120) {
      state.hazards.splice(i, 1);
    }
  }

  // Move word bubbles & check collisions
  for (let i = state.bubbles.length - 1; i >= 0; i -= 1) {
    const b = state.bubbles[i];
    b.x -= scrollSpeed * dt;
    b.y = b.baseY + Math.sin(state.time * b.bobSpeed + b.bobPhase) * 7;

    if (checkDroneBubbleCollision(state.drone, b)) {
      state.bubbles.splice(i, 1);

      if (b.isTarget) {
        state.roundCollected += 1;
        state.totalScore += 1;
        sfx.playCollect();
        spawnBurst(b.x, b.y, '#6ee7b7', 16);
        addFloatingText(b.x, b.y - 12, '+1', '#fde68a');
        updateHud();

        if (state.roundCollected >= level.targetGoal) {
          sfx.playRoundClear();
          hideFeedback();
          if (state.roundIndex >= LEVELS.length - 1) {
            showOverlay('VICTORY');
          } else {
            showOverlay('ROUND_CLEAR');
          }
          return;
        }
      } else {
        // Wrong word bubble
        spawnBurst(b.x, b.y, '#fca5a5', 14);
        handlePlayerHit(b.feedback, true);
        if (state.mode !== 'PLAYING') return;
      }
      continue;
    }

    // Offscreen recycling for missed target words so round can always be completed
    if (b.x + b.rx < -24) {
      if (b.isTarget) {
        const insertAt = Math.floor(Math.random() * (state.remainingTargets.length + 1));
        state.remainingTargets.splice(insertAt, 0, b.word);
      }
      state.bubbles.splice(i, 1);
    }
  }
}

// =========================================================================
// CANVAS RENDERING
// =========================================================================

function drawBackground(level) {
  const { palette, themeKey } = level;
  const w = state.worldWidth;
  const h = state.worldHeight;

  // Main water gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette.skyTop);
  grad.addColorStop(0.55, palette.skyMid);
  grad.addColorStop(1, palette.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Diagonal underwater light shafts
  ctx.save();
  ctx.fillStyle = palette.rayColor;
  const raySpan = 220;
  const rayShift = (state.scrollOffset * 0.12) % raySpan;
  for (let rx = -raySpan; rx < w + raySpan; rx += raySpan) {
    const x0 = rx - rayShift;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + 75, 0);
    ctx.lineTo(x0 - 45, h);
    ctx.lineTo(x0 - 150, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Parallax far silhouette hills
  drawParallaxRidge(palette.farHill, 0.22, h - 115, 34, 0.0085);

  // Theme-specific mid-ground details
  if (themeKey === 'ship') {
    drawSunkenShipBackground(w, h);
  } else if (themeKey === 'cavern') {
    drawCavernCeiling(w);
  }

  // Parallax mid ridge
  drawParallaxRidge(palette.midHill, 0.42, h - 75, 24, 0.013);

  // Distant fish silhouettes in reef & ship
  if (themeKey !== 'cavern') {
    ctx.save();
    ctx.fillStyle = themeKey === 'reef' ? 'rgba(186, 230, 253, 0.2)' : 'rgba(148, 163, 184, 0.16)';
    for (const f of state.bgCritters) {
      const bob = Math.sin(state.time * 2.4 + f.phase) * 4;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y + bob, f.size, f.size * 0.5, 0, 0, Math.PI * 2);
      ctx.moveTo(f.x + f.size * 0.8, f.y + bob);
      ctx.lineTo(f.x + f.size * 1.45, f.y + bob - f.size * 0.42);
      ctx.lineTo(f.x + f.size * 1.45, f.y + bob + f.size * 0.42);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else {
    // Bioluminescent drifting plankton motes in cavern
    ctx.save();
    for (const f of state.bgCritters) {
      const glow = 0.25 + 0.2 * Math.sin(state.time * 2.8 + f.phase);
      ctx.fillStyle = `rgba(45, 212, 191, ${glow})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Seabed floor & foreground flora
  drawSeabed(level, w, h);

  // Subtle ambient rising bubbles
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 247, 255, 0.26)';
  ctx.lineWidth = 1;
  for (const ab of state.ambientBubbles) {
    ctx.beginPath();
    ctx.arc(ab.x, ab.y, ab.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawParallaxRidge(color, factor, baseY, amp, freq) {
  const w = state.worldWidth;
  const h = state.worldHeight;
  const shift = state.scrollOffset * factor;

  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w + 24; x += 24) {
    const worldX = x + shift;
    const y = baseY + Math.sin(worldX * freq) * amp + Math.cos(worldX * freq * 0.45) * (amp * 0.5);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSunkenShipBackground(w, h) {
  const span = 520;
  const shift = (state.scrollOffset * 0.35) % span;
  ctx.save();

  for (let sx = -span; sx < w + span; sx += span) {
    const x = sx - shift;
    // Tilted broken mast
    ctx.strokeStyle = 'rgba(51, 38, 28, 0.55)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(x + 170, h - 25);
    ctx.lineTo(x + 225, 110);
    ctx.stroke();

    // Crossbar spar
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x + 150, 195);
    ctx.lineTo(x + 275, 175);
    ctx.stroke();

    // Sunken hull ribs & stern silhouette
    ctx.fillStyle = 'rgba(30, 41, 49, 0.65)';
    ctx.beginPath();
    ctx.moveTo(x + 40, h - 20);
    ctx.lineTo(x + 68, h - 138);
    ctx.lineTo(x + 280, h - 108);
    ctx.lineTo(x + 310, h - 20);
    ctx.closePath();
    ctx.fill();

    // Faint warm portholes
    ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    for (let p = 0; p < 3; p += 1) {
      ctx.beginPath();
      ctx.arc(x + 115 + p * 54, h - 82 + p * 4, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawCavernCeiling(w) {
  const shift = state.scrollOffset * 0.45;
  ctx.save();
  ctx.fillStyle = '#060c1d';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let x = 0; x <= w + 28; x += 28) {
    const wx = x + shift;
    const drop = 16 + Math.abs(Math.sin(wx * 0.015)) * 18 + Math.sin(wx * 0.04) * 5;
    ctx.lineTo(x, drop);
  }
  ctx.lineTo(w, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSeabed(level, w, h) {
  const { palette, themeKey } = level;
  const grad = ctx.createLinearGradient(0, h - 42, 0, h);
  grad.addColorStop(0, palette.floorTop);
  grad.addColorStop(1, palette.floorBottom);

  ctx.save();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  const shift = state.scrollOffset * 0.72;
  for (let x = 0; x <= w + 24; x += 24) {
    const wx = x + shift;
    const y = h - 28 + Math.sin(wx * 0.025) * 4;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Foreground seabed accents (low enough that words never overlap)
  const tile = 170;
  const tileShift = (state.scrollOffset * 0.72) % tile;
  for (let gx = -tile; gx < w + tile; gx += tile) {
    const x = gx - tileShift;
    if (themeKey === 'reef') {
      // Coral fans & seagrass
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(x + 42, h - 26, 13, Math.PI, 0);
      ctx.fill();

      ctx.fillStyle = '#34d399';
      for (let b = 0; b < 3; b += 1) {
        const sway = Math.sin(state.time * 2 + b + x * 0.02) * 4;
        ctx.beginPath();
        ctx.moveTo(x + 100 + b * 8, h - 24);
        ctx.quadraticCurveTo(x + 98 + b * 8 + sway, h - 42, x + 102 + b * 8 + sway, h - 54);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#10b981';
        ctx.stroke();
      }
    } else if (themeKey === 'ship') {
      // Broken planks & barrel
      ctx.fillStyle = '#4a3b2c';
      ctx.fillRect(x + 52, h - 34, 34, 8);
      ctx.fillStyle = '#3b2f24';
      ctx.fillRect(x + 110, h - 38, 18, 14);
    } else {
      // Glowing crystal clusters
      ctx.fillStyle = 'rgba(45, 212, 191, 0.7)';
      ctx.beginPath();
      ctx.moveTo(x + 56, h - 24);
      ctx.lineTo(x + 62, h - 46);
      ctx.lineTo(x + 70, h - 24);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.beginPath();
      ctx.moveTo(x + 72, h - 24);
      ctx.lineTo(x + 77, h - 39);
      ctx.lineTo(x + 83, h - 24);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawHazard(h, level) {
  const { themeKey } = level;
  ctx.save();

  if (h.type === 'rock') {
    const baseColor =
      themeKey === 'reef' ? '#365563' : themeKey === 'ship' ? '#2c363f' : '#1b2642';
    const highlightColor =
      themeKey === 'reef' ? '#4d7384' : themeKey === 'ship' ? '#44515c' : '#2d3d68';

    ctx.fillStyle = baseColor;
    ctx.beginPath();
    if (h.fromTop) {
      ctx.moveTo(h.x - h.width / 2, 0);
      ctx.lineTo(h.x - h.width * 0.34, h.height * 0.68);
      ctx.lineTo(h.x - 4, h.height);
      ctx.lineTo(h.x + h.width * 0.32, h.height * 0.74);
      ctx.lineTo(h.x + h.width / 2, 0);
    } else {
      const bottomY = state.worldHeight - 24;
      ctx.moveTo(h.x - h.width / 2, bottomY);
      ctx.lineTo(h.x - h.width * 0.35, bottomY - h.height * 0.72);
      ctx.lineTo(h.x + 3, bottomY - h.height);
      ctx.lineTo(h.x + h.width * 0.36, bottomY - h.height * 0.65);
      ctx.lineTo(h.x + h.width / 2, bottomY);
    }
    ctx.closePath();
    ctx.fill();

    // Inner ridge highlight
    ctx.fillStyle = highlightColor;
    ctx.beginPath();
    if (h.fromTop) {
      ctx.moveTo(h.x - h.width * 0.16, 0);
      ctx.lineTo(h.x - 4, h.height * 0.85);
      ctx.lineTo(h.x + h.width * 0.18, h.height * 0.55);
      ctx.lineTo(h.x + h.width * 0.24, 0);
    } else {
      const bottomY = state.worldHeight - 24;
      ctx.moveTo(h.x - h.width * 0.16, bottomY);
      ctx.lineTo(h.x + 2, bottomY - h.height * 0.86);
      ctx.lineTo(h.x + h.width * 0.2, bottomY - h.height * 0.5);
      ctx.lineTo(h.x + h.width * 0.24, bottomY);
    }
    ctx.closePath();
    ctx.fill();

    // Theme trim on rock
    if (themeKey === 'cavern') {
      ctx.fillStyle = 'rgba(45, 212, 191, 0.75)';
      const tipY = h.fromTop ? h.height - 14 : state.worldHeight - 24 - h.height + 14;
      ctx.beginPath();
      ctx.arc(h.x, tipY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (h.type === 'jellyfish') {
    const pulse = 1 + Math.sin(state.time * 4 + h.phase) * 0.06;
    const bellR = h.radius * pulse;

    // Soft glow halo
    const glow = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, bellR * 1.9);
    glow.addColorStop(0, 'rgba(244, 114, 182, 0.32)');
    glow.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(h.x, h.y, bellR * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Trailing tentacles
    ctx.strokeStyle = 'rgba(251, 207, 232, 0.75)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let t = -2; t <= 2; t += 1) {
      const tx = h.x + t * 7;
      const sway = Math.sin(state.time * 4.5 + t + h.phase) * 6;
      ctx.beginPath();
      ctx.moveTo(tx, h.y + 4);
      ctx.quadraticCurveTo(tx + sway, h.y + 20, tx - sway * 0.6, h.y + 34);
      ctx.stroke();
    }

    // Translucent bell dome
    const bellGrad = ctx.createRadialGradient(h.x - 5, h.y - 8, 3, h.x, h.y, bellR);
    bellGrad.addColorStop(0, '#fbcfe8');
    bellGrad.addColorStop(0.65, '#f472b6');
    bellGrad.addColorStop(1, 'rgba(190, 24, 93, 0.85)');
    ctx.fillStyle = bellGrad;
    ctx.beginPath();
    ctx.arc(h.x, h.y + 4, bellR, Math.PI, 0);
    ctx.quadraticCurveTo(h.x, h.y + 10, h.x - bellR, h.y + 4);
    ctx.fill();
  } else if (h.type === 'vent') {
    const bottom = state.worldHeight - 24;
    const top = bottom - h.columnHeight;

    // Thermal steam / current column
    const colGrad = ctx.createLinearGradient(h.x, bottom, h.x, top);
    colGrad.addColorStop(0, 'rgba(251, 146, 60, 0.55)');
    colGrad.addColorStop(0.55, 'rgba(253, 186, 116, 0.34)');
    colGrad.addColorStop(1, 'rgba(254, 215, 170, 0)');
    ctx.fillStyle = colGrad;
    ctx.beginPath();
    ctx.moveTo(h.x - 13, bottom - 22);
    ctx.lineTo(h.x - 20, top);
    ctx.lineTo(h.x + 20, top);
    ctx.lineTo(h.x + 13, bottom - 22);
    ctx.closePath();
    ctx.fill();

    // Animated rising vent bubbles inside column
    ctx.fillStyle = 'rgba(255, 237, 213, 0.72)';
    for (let b = 0; b < 5; b += 1) {
      const progress = ((state.time * 1.4 + b * 0.2 + h.phase) % 1);
      const by = bottom - 22 - progress * (h.columnHeight - 24);
      const bx = h.x + Math.sin(progress * 10 + b) * 7;
      ctx.beginPath();
      ctx.arc(bx, by, 3.2 * (1 - progress * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    // Volcanic vent chimney
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(h.x - 24, bottom);
    ctx.lineTo(h.x - 14, bottom - 26);
    ctx.lineTo(h.x + 14, bottom - 26);
    ctx.lineTo(h.x + 24, bottom);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fb923c';
    ctx.fillRect(h.x - 10, bottom - 28, 20, 4);
  }

  ctx.restore();
}

function drawWordBubble(b) {
  ctx.save();
  ctx.translate(b.x, b.y);

  // Outer soft halo for crisp separation from scenery
  ctx.beginPath();
  ctx.ellipse(0, 0, b.rx + 2, b.ry + 2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(3, 15, 26, 0.25)';
  ctx.fill();

  // Translucent dark-tinted pearl glass interior (identical for ALL words)
  const bgGrad = ctx.createRadialGradient(-b.rx * 0.28, -b.ry * 0.3, 4, 0, 0, b.rx);
  bgGrad.addColorStop(0, 'rgba(18, 64, 92, 0.82)');
  bgGrad.addColorStop(0.72, 'rgba(9, 34, 54, 0.88)');
  bgGrad.addColorStop(1, 'rgba(118, 212, 245, 0.42)');

  ctx.beginPath();
  ctx.ellipse(0, 0, b.rx, b.ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Crisp bubble rim
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(186, 235, 255, 0.85)';
  ctx.stroke();

  // Specular highlight arc
  ctx.beginPath();
  ctx.ellipse(-b.rx * 0.35, -b.ry * 0.42, b.rx * 0.24, b.ry * 0.14, -0.35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.fill();

  // High-contrast readable word
  ctx.font = '700 18px "Plus Jakarta Sans", "Avenir Next", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillText(b.word, 0, 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(b.word, 0, 0);

  ctx.restore();
}

function drawDrone() {
  const { drone, invulnTimer } = state;

  // Flash visibly during invulnerability
  if (invulnTimer > 0 && Math.floor(invulnTimer * 14) % 2 === 0) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    drawDroneBody(drone);
    ctx.restore();
  } else {
    drawDroneBody(drone);
  }

  // Brief protective shimmer ring while invulnerable
  if (invulnTimer > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(drone.x, drone.y, 30, state.time * 4, state.time * 4 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawDroneBody(drone) {
  ctx.save();
  ctx.translate(drone.x, drone.y);
  ctx.rotate(drone.tilt);

  // Subtle forward searchlight beam
  const beam = ctx.createLinearGradient(16, 0, 145, 0);
  beam.addColorStop(0, 'rgba(254, 240, 138, 0.24)');
  beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(18, -5);
  ctx.lineTo(145, -36);
  ctx.lineTo(145, 38);
  ctx.lineTo(18, 7);
  ctx.closePath();
  ctx.fill();

  // Rear thruster shroud & spinning blades
  ctx.fillStyle = '#334155';
  ctx.fillRect(-28, -9, 10, 18);
  const bladeHalf = Math.sin(drone.propAngle) * 10;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, -bladeHalf);
  ctx.lineTo(-30, bladeHalf);
  ctx.stroke();

  // Top beacon fin
  ctx.fillStyle = '#475569';
  ctx.fillRect(-6, -18, 12, 6);
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(0, -20, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Main submersible hull (bright amber-yellow for instant visibility)
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.ellipse(0, 0, 23, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bottom dark keel
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(-16, 9, 28, 6, 3);
  ctx.fill();

  // Front glass viewport
  const domeGrad = ctx.createRadialGradient(10, -4, 2, 10, -1, 11);
  domeGrad.addColorStop(0, '#e0f2fe');
  domeGrad.addColorStop(0.6, '#38bdf8');
  domeGrad.addColorStop(1, '#0369a1');
  ctx.fillStyle = domeGrad;
  ctx.beginPath();
  ctx.arc(10, -1, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Hull stripe
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-16, -2);
  ctx.lineTo(0, -2);
  ctx.stroke();

  ctx.restore();
}

function drawEffects() {
  ctx.save();
  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.font = '800 18px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const ft of state.floatingTexts) {
    const alpha = Math.max(0, ft.life / ft.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#04131d';
    ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.restore();
}

function render() {
  const rect = stageWrap.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const scaleX = canvas.width / state.worldWidth;
  const scaleY = canvas.height / state.worldHeight;
  ctx.scale(scaleX, scaleY);

  if (state.shakeTimer > 0) {
    const mag = 5 * (state.shakeTimer / 0.35);
    ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
  }

  const level = currentLevel();
  drawBackground(level);

  for (const h of state.hazards) {
    drawHazard(h, level);
  }

  drawDrone();

  // Draw bubbles AFTER scenery and hazards so words are NEVER obscured
  for (const b of state.bubbles) {
    drawWordBubble(b);
  }

  drawEffects();
  ctx.restore();
}

function loop(timestamp) {
  if (!state.lastFrameTime) {
    state.lastFrameTime = timestamp;
  }
  const dt = Math.min(0.05, Math.max(0.001, (timestamp - state.lastFrameTime) / 1000));
  state.lastFrameTime = timestamp;

  updateGame(dt);
  render();
  requestAnimationFrame(loop);
}

// =========================================================================
// INPUT & UI EVENTS
// =========================================================================

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.key === ' ') {
    // Always prevent Space from scrolling the page or iframe
    e.preventDefault();
    if (state.mode === 'PLAYING') {
      sfx.unlock();
      state.input.spaceDown = true;
      updateThrustButtonVisual();
    } else if (state.mode === 'START' || state.mode === 'ROUND_CLEAR' || state.mode === 'GAME_OVER' || state.mode === 'VICTORY') {
      if (!e.repeat) {
        handleOverlayAction();
      }
    }
  } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    if (state.mode === 'PLAYING') {
      e.preventDefault();
      sfx.unlock();
      state.input.upDown = true;
      updateThrustButtonVisual();
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.key === ' ') {
    e.preventDefault();
    state.input.spaceDown = false;
    updateThrustButtonVisual();
  } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    state.input.upDown = false;
    updateThrustButtonVisual();
  }
});

// Thrust button (Mouse + Touch via Pointer Events)
thrustBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sfx.unlock();
  state.input.btnPointerId = e.pointerId;
  if (thrustBtn.setPointerCapture) {
    try {
      thrustBtn.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event
    }
  }
  updateThrustButtonVisual();
});

function releaseBtnPointer(e) {
  if (state.input.btnPointerId === e.pointerId) {
    state.input.btnPointerId = null;
    updateThrustButtonVisual();
  }
}

thrustBtn.addEventListener('pointerup', releaseBtnPointer);
thrustBtn.addEventListener('pointercancel', releaseBtnPointer);
thrustBtn.addEventListener('lostpointercapture', () => {
  state.input.btnPointerId = null;
  updateThrustButtonVisual();
});

// Optional direct canvas tap/hold to thrust as well (keeps focus in iframe!)
canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  if (state.mode !== 'PLAYING') return;
  sfx.unlock();
  state.input.canvasPointerId = e.pointerId;
  if (canvas.setPointerCapture) {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event
    }
  }
  updateThrustButtonVisual();
});

function releaseCanvasPointer(e) {
  if (state.input.canvasPointerId === e.pointerId) {
    state.input.canvasPointerId = null;
    updateThrustButtonVisual();
  }
}

canvas.addEventListener('pointerup', releaseCanvasPointer);
canvas.addEventListener('pointercancel', releaseCanvasPointer);
canvas.addEventListener('lostpointercapture', () => {
  state.input.canvasPointerId = null;
  updateThrustButtonVisual();
});

window.addEventListener('blur', clearInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInputs();
});

function handleOverlayAction() {
  sfx.unlock();
  overlayBtn.blur();

  if (state.mode === 'START') {
    startRound(0, true);
  } else if (state.mode === 'ROUND_CLEAR') {
    startRound(state.roundIndex + 1, false);
  } else if (state.mode === 'GAME_OVER') {
    state.totalScore = state.scoreAtRoundStart;
    startRound(state.roundIndex, false);
  } else if (state.mode === 'VICTORY') {
    startRound(0, true);
  }
}

overlayBtn.addEventListener('click', handleOverlayAction);

soundBtn.addEventListener('click', () => {
  sfx.toggleMute();
  soundBtn.blur();
  if (state.mode === 'PLAYING') {
    canvas.focus({ preventScroll: true });
  }
});

// Initialize
window.addEventListener('resize', resizeCanvas);
resizeCanvas();
initAmbientScenery();
updateHud();
showOverlay('START');
requestAnimationFrame(loop);
