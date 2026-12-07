import { LEVELS } from './levels.js';

const ARENA_WIDTH = 800;
const ARENA_HEIGHT = 460;
const MAX_HEARTS = 3;
const PLAYER_RADIUS = 18;
const PLAYER_SPEED = 225;
const ENEMY_RADIUS = 20;
const SLASH_RANGE = 94;
const SLASH_COOLDOWN = 0.28;
const SLASH_DURATION = 0.18;
const INVULN_DURATION = 1.4;
const SLASH_CONE_COS = Math.cos((68 * Math.PI) / 180);

const ENEMY_PALETTE = [
  { fill: '#f43f5e', dark: '#be123c', eye: '#fff1f2' },
  { fill: '#f97316', dark: '#c2410c', eye: '#fff7ed' },
  { fill: '#10b981', dark: '#047857', eye: '#ecfdf5' },
  { fill: '#a855f7', dark: '#7e22ce', eye: '#faf5ff' },
  { fill: '#3b82f6', dark: '#1d4ed8', eye: '#eff6ff' },
  { fill: '#eab308', dark: '#a16207', eye: '#fefce8' },
];

// DOM References
const gameShell = document.getElementById('game-shell');
const canvas = document.getElementById('arena-canvas');
const ctx = canvas.getContext('2d');

const hudModeLabel = document.getElementById('hud-mode-label');
const heartsDisplay = document.getElementById('hearts-display');
const soundToggleBtn = document.getElementById('sound-toggle-btn');
const menuBtn = document.getElementById('menu-btn');

const modelSentenceRow = document.getElementById('model-sentence-row');
const modelWordsEl = document.getElementById('model-words');
const builtWordsEl = document.getElementById('built-words');
const feedbackBanner = document.getElementById('feedback-banner');

const startOverlay = document.getElementById('start-overlay');
const winOverlay = document.getElementById('win-overlay');
const loseOverlay = document.getElementById('lose-overlay');
const winSentenceEl = document.getElementById('win-sentence');

const modeEasyBtn = document.getElementById('mode-easy-btn');
const modeHardBtn = document.getElementById('mode-hard-btn');
const startBtn = document.getElementById('start-btn');
const playAgainBtn = document.getElementById('play-again-btn');
const winDifficultyBtn = document.getElementById('win-difficulty-btn');
const retryBtn = document.getElementById('retry-btn');
const loseDifficultyBtn = document.getElementById('lose-difficulty-btn');

const dpadButtons = Array.from(document.querySelectorAll('.dpad .touch-btn'));
const attackBtn = document.getElementById('attack-btn');

// Audio Manager (Web Audio API, no external assets)
let audioCtx = null;
let soundEnabled = true;

function ensureAudioContext() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = 'sine', volume = 0.08, endFreq = null) {
  const ac = ensureAudioContext();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + duration);
}

function playSlashSound() {
  playTone(340, 0.09, 'triangle', 0.05, 160);
}

function playCorrectSound(stepIndex) {
  const base = 440 + stepIndex * 45;
  playTone(base, 0.14, 'sine', 0.08, base * 1.25);
}

function playWrongOrderSound() {
  playTone(210, 0.16, 'sawtooth', 0.05, 150);
}

function playHurtSound() {
  playTone(170, 0.22, 'square', 0.06, 85);
}

function playWinSound() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, idx) => {
    setTimeout(() => playTone(n, 0.22, 'sine', 0.08), idx * 90);
  });
}

// Game State
const state = {
  phase: 'MENU', // 'MENU' | 'PLAYING' | 'WIN' | 'LOSE'
  difficulty: 'easy', // 'easy' | 'hard'
  levelIndex: 0,
  hearts: MAX_HEARTS,
  nextWordIndex: 0,
  builtWords: [],
  enemies: [],
  enemySeq: 0,
  slashes: [],
  impacts: [],
  particles: [],
  feedbackText: '',
  feedbackType: '',
  feedbackTimer: 0,
  player: {
    x: ARENA_WIDTH / 2,
    y: ARENA_HEIGHT / 2 + 16,
    radius: PLAYER_RADIUS,
    speed: PLAYER_SPEED,
    facingAngle: 0,
    slashCooldown: 0,
    invulnTimer: 0,
    walkPhase: 0,
  },
};

// Input tracking
const keysDown = new Set();
const touchDirs = new Set();
const activeTouchPointers = new Map();
let attackPointerHeld = false;
let spaceHeld = false;

// Setup HiDPI Canvas
function configureCanvasResolution() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = ARENA_WIDTH * dpr;
  canvas.height = ARENA_HEIGHT * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function getCurrentLevel() {
  return LEVELS[state.levelIndex];
}

function shuffleArray(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function measureWordBubble(word) {
  ctx.save();
  ctx.font = "700 16px 'Trebuchet MS', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
  const textWidth = ctx.measureText(word).width;
  ctx.restore();
  const bubbleWidth = Math.max(54, Math.ceil(textWidth + 24));
  const bubbleHeight = 30;
  return { bubbleWidth, bubbleHeight };
}

function getEnemyBounds(enemy) {
  const halfBubble = enemy.bubbleWidth / 2;
  const sideMargin = Math.max(enemy.radius + 10, halfBubble + 12);
  const topMargin = enemy.radius + enemy.bubbleHeight + 22;
  const bottomMargin = enemy.radius + 14;
  return {
    minX: sideMargin,
    maxX: ARENA_WIDTH - sideMargin,
    minY: topMargin,
    maxY: ARENA_HEIGHT - bottomMargin,
  };
}

function clampEnemyToArena(enemy) {
  const b = getEnemyBounds(enemy);
  enemy.x = Math.max(b.minX, Math.min(b.maxX, enemy.x));
  enemy.y = Math.max(b.minY, Math.min(b.maxY, enemy.y));
}

function spawnEnemiesForLevel(level) {
  const wordItems = level.words.map((word, index) => ({
    word,
    wordIndex: index,
    palette: ENEMY_PALETTE[index % ENEMY_PALETTE.length],
  }));

  // Six spacious anchor zones around the arena away from the player's center spawn
  const zones = [
    { x: 130, y: 105 },
    { x: 400, y: 95 },
    { x: 670, y: 105 },
    { x: 135, y: 375 },
    { x: 400, y: 390 },
    { x: 665, y: 375 },
  ];

  // Shuffle words so spatial order never reveals sentence order
  let shuffledWords = shuffleArray(wordItems);
  const isSortedByIndex = shuffledWords.every((item, idx) => item.wordIndex === idx);
  if (isSortedByIndex && shuffledWords.length > 1) {
    [shuffledWords[0], shuffledWords[shuffledWords.length - 1]] = [
      shuffledWords[shuffledWords.length - 1],
      shuffledWords[0],
    ];
  }

  const shuffledZones = shuffleArray(zones);

  const spawned = shuffledWords.map((item, idx) => {
    const zone = shuffledZones[idx % shuffledZones.length];
    const { bubbleWidth, bubbleHeight } = measureWordBubble(item.word);
    const jitterX = (Math.random() - 0.5) * 56;
    const jitterY = (Math.random() - 0.5) * 34;

    state.enemySeq += 1;
    const enemy = {
      id: `enemy-${level.id}-${item.wordIndex}-${state.enemySeq}`,
      wordIndex: item.wordIndex,
      word: item.word,
      x: zone.x + jitterX,
      y: zone.y + jitterY,
      radius: ENEMY_RADIUS,
      bubbleWidth,
      bubbleHeight,
      palette: item.palette,
      defeated: false,
      flashTimer: 0,
      wobbleOffset: Math.random() * Math.PI * 2,
    };

    clampEnemyToArena(enemy);
    return enemy;
  });

  // Gentle relaxation pass so spawned enemies have clear space to read & target
  for (let pass = 0; pass < 12; pass += 1) {
    for (let i = 0; i < spawned.length; i += 1) {
      const a = spawned[i];
      // Push away from player center
      const pdx = a.x - state.player.x;
      const pdy = a.y - state.player.y;
      const pDist = Math.hypot(pdx, pdy) || 1;
      if (pDist < 148) {
        const push = (148 - pDist) * 0.6;
        a.x += (pdx / pDist) * push;
        a.y += (pdy / pDist) * push;
      }

      // Push away from sibling enemies
      for (let j = i + 1; j < spawned.length; j += 1) {
        const b = spawned[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const minSep = 124;
        if (dist < minSep) {
          const overlap = (minSep - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
          clampEnemyToArena(b);
        }
      }
      clampEnemyToArena(a);
    }
  }

  return spawned;
}

// Identify the specific enemy highlighted in Easy mode
function getHighlightedEnemyId() {
  if (state.difficulty !== 'easy' || state.phase !== 'PLAYING') return null;
  const level = getCurrentLevel();
  const expectedWord = level.words[state.nextWordIndex];
  if (!expectedWord) return null;

  const exactMatch = state.enemies.find(
    (e) => !e.defeated && e.wordIndex === state.nextWordIndex && e.word === expectedWord
  );
  if (exactMatch) return exactMatch.id;

  const fallbackMatch = state.enemies.find((e) => !e.defeated && e.word === expectedWord);
  return fallbackMatch ? fallbackMatch.id : null;
}

// HUD Rendering
function renderHearts() {
  heartsDisplay.innerHTML = '';
  heartsDisplay.setAttribute('aria-label', `${state.hearts} of ${MAX_HEARTS} hearts remaining`);

  for (let i = 0; i < MAX_HEARTS; i += 1) {
    const span = document.createElement('span');
    span.className = `heart-icon${i >= state.hearts ? ' is-lost' : ''}`;
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="' +
      (i < state.hearts ? '#fb7185' : '#475569') +
      '"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
    heartsDisplay.appendChild(span);
  }

  const count = document.createElement('span');
  count.className = 'hearts-count';
  count.textContent = `${state.hearts}/${MAX_HEARTS}`;
  heartsDisplay.appendChild(count);
}

function renderSentenceHud() {
  const level = getCurrentLevel();
  const isEasy = state.difficulty === 'easy';

  hudModeLabel.textContent = `${level.title} · ${isEasy ? 'Easy' : 'Hard'}`;
  modelSentenceRow.classList.toggle('is-hidden', !isEasy);

  // Render model sentence words for Easy mode
  modelWordsEl.innerHTML = '';
  if (isEasy) {
    level.words.forEach((word, index) => {
      const span = document.createElement('span');
      span.className = 'model-word';
      if (index < state.nextWordIndex) {
        span.classList.add('is-collected');
      } else if (index === state.nextWordIndex) {
        span.classList.add('is-next');
      }
      const isLast = index === level.words.length - 1;
      span.textContent = isLast ? `${word}${level.punctuation}` : word;
      modelWordsEl.appendChild(span);
    });
  }

  // Render built sentence words
  builtWordsEl.innerHTML = '';
  if (state.builtWords.length === 0) {
    const placeholder = document.createElement('span');
    placeholder.className = 'built-placeholder';
    placeholder.textContent = 'Defeat the first word to begin…';
    builtWordsEl.appendChild(placeholder);
  } else {
    state.builtWords.forEach((word, idx) => {
      const span = document.createElement('span');
      span.className = 'built-word';
      const isComplete = state.builtWords.length === level.words.length && idx === state.builtWords.length - 1;
      span.textContent = isComplete ? `${word}${level.punctuation}` : word;
      builtWordsEl.appendChild(span);
    });
  }
}

function showFeedback(text, type = 'warn', duration = 1.65) {
  state.feedbackText = text;
  state.feedbackType = type;
  state.feedbackTimer = duration;
  feedbackBanner.textContent = text;
  feedbackBanner.className = `feedback-banner is-visible is-${type}`;
}

function clearFeedback() {
  state.feedbackText = '';
  state.feedbackTimer = 0;
  feedbackBanner.textContent = '';
  feedbackBanner.className = 'feedback-banner';
}

function setDifficulty(mode) {
  state.difficulty = mode === 'hard' ? 'hard' : 'easy';
  const isEasy = state.difficulty === 'easy';
  modeEasyBtn.classList.toggle('is-selected', isEasy);
  modeEasyBtn.setAttribute('aria-pressed', String(isEasy));
  modeHardBtn.classList.toggle('is-selected', !isEasy);
  modeHardBtn.setAttribute('aria-pressed', String(!isEasy));
  renderSentenceHud();
}

function updateOverlays() {
  startOverlay.classList.toggle('is-hidden', state.phase !== 'MENU');
  winOverlay.classList.toggle('is-hidden', state.phase !== 'WIN');
  loseOverlay.classList.toggle('is-hidden', state.phase !== 'LOSE');
}

function resetRoundAndStart() {
  const level = getCurrentLevel();
  state.phase = 'PLAYING';
  state.hearts = MAX_HEARTS;
  state.nextWordIndex = 0;
  state.builtWords = [];
  state.slashes = [];
  state.impacts = [];
  state.particles = [];
  state.player.x = ARENA_WIDTH / 2;
  state.player.y = ARENA_HEIGHT / 2 + 16;
  state.player.facingAngle = 0;
  state.player.slashCooldown = 0;
  state.player.invulnTimer = 0;
  state.player.walkPhase = 0;
  state.enemies = spawnEnemiesForLevel(level);
  keysDown.clear();
  touchDirs.clear();
  spaceHeld = false;
  attackPointerHeld = false;
  clearFeedback();

  renderHearts();
  renderSentenceHud();
  updateOverlays();

  // Keep keyboard focus inside the game so Space/Arrows immediately drive play
  if (document.activeElement && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  gameShell.focus({ preventScroll: true });
}

function openDifficultyMenu() {
  state.phase = 'MENU';
  keysDown.clear();
  touchDirs.clear();
  spaceHeld = false;
  attackPointerHeld = false;
  clearFeedback();
  updateOverlays();
}

// Combat: Short-Range Energy Slash
function triggerSlash() {
  if (state.phase !== 'PLAYING') return;
  if (state.player.slashCooldown > 0) return;

  state.player.slashCooldown = SLASH_COOLDOWN;
  playSlashSound();

  const p = state.player;
  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);

  state.slashes.push({
    x: p.x,
    y: p.y,
    angle: p.facingAngle,
    timer: SLASH_DURATION,
    duration: SLASH_DURATION,
  });

  // Find only the nearest undefeated enemy within range in the facing direction
  let nearestEnemy = null;
  let nearestDist = Infinity;

  for (const enemy of state.enemies) {
    if (enemy.defeated) continue;
    const dx = enemy.x - p.x;
    const dy = enemy.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist - enemy.radius > SLASH_RANGE) continue;

    if (dist > 0.001) {
      const dot = (dx / dist) * fx + (dy / dist) * fy;
      if (dot < SLASH_CONE_COS) continue;
    }

    if (dist < nearestDist) {
      nearestDist = dist;
      nearestEnemy = enemy;
    }
  }

  if (!nearestEnemy) return;

  // Impact visual right where the slash landed
  const impactX = (p.x + nearestEnemy.x * 2) / 3;
  const impactY = (p.y + nearestEnemy.y * 2) / 3;

  const level = getCurrentLevel();
  const expectedWord = level.words[state.nextWordIndex];

  if (nearestEnemy.word === expectedWord) {
    // Correct word hit!
    nearestEnemy.defeated = true;
    state.builtWords.push(nearestEnemy.word);
    state.nextWordIndex += 1;

    state.impacts.push({
      x: nearestEnemy.x,
      y: nearestEnemy.y,
      color: '#34d399',
      timer: 0.28,
      duration: 0.28,
    });

    for (let i = 0; i < 14; i += 1) {
      const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      const spd = 70 + Math.random() * 110;
      state.particles.push({
        x: nearestEnemy.x,
        y: nearestEnemy.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 3 + Math.random() * 3,
        color: i % 2 === 0 ? nearestEnemy.palette.fill : '#fef08a',
        timer: 0.36,
        duration: 0.36,
      });
    }

    playCorrectSound(state.nextWordIndex);
    renderSentenceHud();

    if (state.nextWordIndex >= level.words.length) {
      state.phase = 'WIN';
      winSentenceEl.textContent = level.sentence;
      clearFeedback();
      updateOverlays();
      playWinSound();
    } else {
      showFeedback(`Got "${nearestEnemy.word}"!`, 'good', 1.1);
    }
  } else {
    // Out-of-order hit: leave enemy in play, flash briefly, show message
    nearestEnemy.flashTimer = 0.36;

    // Small directional knockback so player feels the hit without stalling gameplay
    const kdx = nearestEnemy.x - p.x;
    const kdy = nearestEnemy.y - p.y;
    const kdist = Math.hypot(kdx, kdy) || 1;
    nearestEnemy.x += (kdx / kdist) * 16;
    nearestEnemy.y += (kdy / kdist) * 16;
    clampEnemyToArena(nearestEnemy);

    state.impacts.push({
      x: impactX,
      y: impactY,
      color: '#fbbf24',
      timer: 0.24,
      duration: 0.24,
    });

    playWrongOrderSound();
    showFeedback('That word comes later.', 'warn', 1.75);
  }
}

// Frame Update
function getMovementVector() {
  let mx = 0;
  let my = 0;

  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft') || touchDirs.has('left')) mx -= 1;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight') || touchDirs.has('right')) mx += 1;
  if (keysDown.has('KeyW') || keysDown.has('ArrowUp') || touchDirs.has('up')) my -= 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown') || touchDirs.has('down')) my += 1;

  if (mx !== 0 && my !== 0) {
    const inv = 1 / Math.SQRT2;
    mx *= inv;
    my *= inv;
  }
  return { mx, my };
}

function updateGame(dt, elapsed) {
  // Update feedback timer
  if (state.feedbackTimer > 0) {
    state.feedbackTimer -= dt;
    if (state.feedbackTimer <= 0) {
      clearFeedback();
    }
  }

  // Update visual effects even when round just ended
  state.slashes = state.slashes.filter((s) => {
    s.timer -= dt;
    return s.timer > 0;
  });

  state.impacts = state.impacts.filter((imp) => {
    imp.timer -= dt;
    return imp.timer > 0;
  });

  state.particles = state.particles.filter((pt) => {
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.92;
    pt.vy *= 0.92;
    pt.timer -= dt;
    return pt.timer > 0;
  });

  if (state.phase !== 'PLAYING') return;

  const p = state.player;
  if (p.slashCooldown > 0) p.slashCooldown = Math.max(0, p.slashCooldown - dt);
  if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);

  // Move player
  const { mx, my } = getMovementVector();
  if (mx !== 0 || my !== 0) {
    p.x += mx * p.speed * dt;
    p.y += my * p.speed * dt;
    p.facingAngle = Math.atan2(my, mx);
    p.walkPhase += dt * 14;
  }

  p.x = Math.max(p.radius + 10, Math.min(ARENA_WIDTH - p.radius - 10, p.x));
  p.y = Math.max(p.radius + 14, Math.min(ARENA_HEIGHT - p.radius - 10, p.y));

  // Allow holding Space or Attack button to slash continuously on cooldown
  if (spaceHeld || attackPointerHeld) {
    triggerSlash();
  }

  const level = getCurrentLevel();
  const enemySpeed = level.enemySpeed;

  // Move active enemies slowly toward player
  const activeEnemies = state.enemies.filter((e) => !e.defeated);
  for (const enemy of activeEnemies) {
    if (enemy.flashTimer > 0) {
      enemy.flashTimer = Math.max(0, enemy.flashTimer - dt);
    }

    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      enemy.x += (dx / dist) * enemySpeed * dt;
      enemy.y += (dy / dist) * enemySpeed * dt;
    }
  }

  // Soft separation between enemies so word bubbles remain readable
  for (let i = 0; i < activeEnemies.length; i += 1) {
    const a = activeEnemies[i];
    for (let j = i + 1; j < activeEnemies.length; j += 1) {
      const b = activeEnemies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const minSep = 54;
      if (dist < minSep) {
        const push = (minSep - dist) * 0.45;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }

  // Clamp every enemy so bodies and word bubbles stay inside the arena
  for (const enemy of activeEnemies) {
    clampEnemyToArena(enemy);
  }

  // Enemy contact damage with grace period
  if (p.invulnTimer <= 0) {
    for (const enemy of activeEnemies) {
      const dist = Math.hypot(enemy.x - p.x, enemy.y - p.y);
      if (dist < p.radius + enemy.radius - 3) {
        state.hearts = Math.max(0, state.hearts - 1);
        p.invulnTimer = INVULN_DURATION;
        renderHearts();
        playHurtSound();

        if (state.hearts <= 0) {
          state.phase = 'LOSE';
          clearFeedback();
          updateOverlays();
        } else {
          showFeedback('Ouch! Watch out!', 'hurt', 1.2);
        }
        break;
      }
    }
  }
}

// Drawing Helpers
function drawRoundedRect(x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawArenaFloor() {
  // Arena background
  ctx.fillStyle = '#132a36';
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

  // Subtle floor tile grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  const step = 40;
  for (let x = step; x < ARENA_WIDTH; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ARENA_HEIGHT);
    ctx.stroke();
  }
  for (let y = step; y < ARENA_HEIGHT; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(ARENA_WIDTH, y);
    ctx.stroke();
  }

  // Center ring & court lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 + 16, 68, 0, Math.PI * 2);
  ctx.stroke();

  // Outer playable boundary
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
  ctx.lineWidth = 3;
  drawRoundedRect(6, 6, ARENA_WIDTH - 12, ARENA_HEIGHT - 12, 10);
  ctx.stroke();
}

function drawPlayer(elapsed) {
  const p = state.player;
  const blinkingOut = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 14) % 2 === 0;

  ctx.save();
  ctx.translate(p.x, p.y);

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, p.radius - 2, p.radius * 0.9, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Grace period shield ring
  if (p.invulnTimer > 0) {
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius + 7, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (blinkingOut) {
    ctx.globalAlpha = 0.45;
  }

  // Directional aiming chevron outside body
  const dirX = Math.cos(p.facingAngle);
  const dirY = Math.sin(p.facingAngle);
  ctx.save();
  ctx.rotate(p.facingAngle);
  ctx.fillStyle = '#bae6fd';
  ctx.beginPath();
  ctx.moveTo(p.radius + 11, 0);
  ctx.lineTo(p.radius + 2, -6);
  ctx.lineTo(p.radius + 2, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Hero body
  const bob = Math.sin(p.walkPhase) * 1.5;
  ctx.fillStyle = '#0284c7';
  ctx.beginPath();
  ctx.arc(0, bob, p.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(-2, bob - 2, p.radius - 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, bob, p.radius, 0, Math.PI * 2);
  ctx.stroke();

  // Eyes shifted subtly toward facing angle
  const eyeOffsetX = dirX * 4;
  const eyeOffsetY = dirY * 4 + bob;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(eyeOffsetX - 4, eyeOffsetY - 2, 2.7, 0, Math.PI * 2);
  ctx.arc(eyeOffsetX + 4, eyeOffsetY - 2, 2.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawEnemyBody(enemy, isHighlighted, elapsed) {
  const wobble = Math.sin(elapsed * 4 + enemy.wobbleOffset) * 1.4;
  const isFlashing = enemy.flashTimer > 0 && Math.floor(enemy.flashTimer * 24) % 2 === 0;

  ctx.save();
  ctx.translate(enemy.x, enemy.y);

  // Easy-mode next word halo
  if (isHighlighted) {
    const pulse = 1 + Math.sin(elapsed * 6) * 0.08;
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, (enemy.radius + 8) * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
    ctx.beginPath();
    ctx.arc(0, 0, (enemy.radius + 8) * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
  ctx.beginPath();
  ctx.ellipse(0, enemy.radius - 1, enemy.radius * 0.92, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Monster body
  ctx.fillStyle = isFlashing ? '#ffffff' : enemy.palette.dark;
  ctx.beginPath();
  ctx.arc(0, wobble, enemy.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isFlashing ? '#fef08a' : enemy.palette.fill;
  ctx.beginPath();
  ctx.arc(-1.5, wobble - 2, enemy.radius - 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = isHighlighted ? '#facc15' : '#0f172a';
  ctx.lineWidth = isHighlighted ? 2.5 : 2;
  ctx.beginPath();
  ctx.arc(0, wobble, enemy.radius, 0, Math.PI * 2);
  ctx.stroke();

  // Expressive eyes looking toward player
  const dx = state.player.x - enemy.x;
  const dy = state.player.y - enemy.y;
  const dist = Math.hypot(dx, dy) || 1;
  const lx = (dx / dist) * 2.5;
  const ly = (dy / dist) * 2.5;

  ctx.fillStyle = enemy.palette.eye;
  ctx.beginPath();
  ctx.arc(-6, wobble - 3, 4.5, 0, Math.PI * 2);
  ctx.arc(6, wobble - 3, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(-6 + lx, wobble - 3 + ly, 2.2, 0, Math.PI * 2);
  ctx.arc(6 + lx, wobble - 3 + ly, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawEnemyBubble(enemy, isHighlighted) {
  const bw = enemy.bubbleWidth;
  const bh = enemy.bubbleHeight;
  const bx = enemy.x - bw / 2;
  const by = enemy.y - enemy.radius - bh - 10;

  ctx.save();

  // Bubble drop shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  drawRoundedRect(bx, by + 3, bw, bh, 9);
  ctx.fill();

  // Bubble background
  ctx.fillStyle = isHighlighted ? '#fef9c3' : '#ffffff';
  drawRoundedRect(bx, by, bw, bh, 9);
  ctx.fill();

  // Bubble border
  ctx.strokeStyle = isHighlighted ? '#eab308' : '#0f172a';
  ctx.lineWidth = isHighlighted ? 2.5 : 2;
  ctx.stroke();

  // Speech pointer triangle
  ctx.fillStyle = isHighlighted ? '#fef9c3' : '#ffffff';
  ctx.beginPath();
  ctx.moveTo(enemy.x - 5, by + bh - 1);
  ctx.lineTo(enemy.x + 5, by + bh - 1);
  ctx.lineTo(enemy.x, by + bh + 6);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = isHighlighted ? '#eab308' : '#0f172a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(enemy.x - 5, by + bh);
  ctx.lineTo(enemy.x, by + bh + 6);
  ctx.lineTo(enemy.x + 5, by + bh);
  ctx.stroke();

  // Word text
  ctx.font = "700 16px 'Trebuchet MS', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(enemy.word, enemy.x, by + bh / 2 + 1);

  // Non-hue-only next marker in Easy mode
  if (isHighlighted) {
    ctx.fillStyle = '#ca8a04';
    ctx.font = "800 11px 'Trebuchet MS', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
    ctx.fillText('NEXT', enemy.x, by - 7);
  }

  ctx.restore();
}

function drawSlashes() {
  for (const s of state.slashes) {
    const progress = 1 - s.timer / s.duration;
    const alpha = Math.max(0, 1 - progress);
    const radius = 34 + progress * (SLASH_RANGE - 34);

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);

    // Outer bright crescent energy arc
    ctx.strokeStyle = `rgba(125, 211, 252, ${alpha})`;
    ctx.lineWidth = 10 * (1 - progress * 0.5);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, radius, -0.95, 0.95);
    ctx.stroke();

    // Inner white core arc
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 4 * (1 - progress * 0.4);
    ctx.beginPath();
    ctx.arc(0, 0, radius - 2, -0.82, 0.82);
    ctx.stroke();

    ctx.restore();
  }
}

function drawImpactsAndParticles() {
  for (const imp of state.impacts) {
    const progress = 1 - imp.timer / imp.duration;
    const alpha = Math.max(0, 1 - progress);
    const r = 12 + progress * 28;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = imp.color;
    ctx.lineWidth = 4 * (1 - progress * 0.5);
    ctx.beginPath();
    ctx.arc(imp.x, imp.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const pt of state.particles) {
    const alpha = Math.max(0, pt.timer / pt.duration);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function renderScene(elapsed) {
  drawArenaFloor();

  const highlightedId = getHighlightedEnemyId();
  const activeEnemies = state.enemies.filter((e) => !e.defeated);

  // Draw enemy bodies first, then player, then slashes, then word bubbles on top so words are always readable
  for (const enemy of activeEnemies) {
    drawEnemyBody(enemy, enemy.id === highlightedId, elapsed);
  }

  drawPlayer(elapsed);
  drawSlashes();
  drawImpactsAndParticles();

  for (const enemy of activeEnemies) {
    drawEnemyBubble(enemy, enemy.id === highlightedId);
  }
}

// Keyboard Event Listeners
const BLOCKED_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar']);

window.addEventListener(
  'keydown',
  (e) => {
    if (BLOCKED_KEYS.has(e.key)) {
      if (state.phase === 'PLAYING' || document.activeElement === gameShell || document.activeElement === canvas) {
        e.preventDefault();
      }
    }

    if (state.phase !== 'PLAYING') return;

    keysDown.add(e.code);

    if (e.code === 'Space') {
      if (!spaceHeld) {
        triggerSlash();
      }
      spaceHeld = true;
    }
  },
  { passive: false }
);

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  if (e.code === 'Space') {
    spaceHeld = false;
  }
});

window.addEventListener('blur', () => {
  keysDown.clear();
  touchDirs.clear();
  activeTouchPointers.clear();
  spaceHeld = false;
  attackPointerHeld = false;
  dpadButtons.forEach((btn) => btn.classList.remove('is-active'));
  attackBtn.classList.remove('is-active');
});

// Touch / Pointer Controls (supports multi-touch move + attack simultaneously)
dpadButtons.forEach((btn) => {
  const dir = btn.dataset.dir;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ensureAudioContext();
    if (btn.setPointerCapture) {
      try {
        btn.setPointerCapture(e.pointerId);
      } catch (_) {}
    }
    activeTouchPointers.set(e.pointerId, { btn, dir });
    touchDirs.add(dir);
    btn.classList.add('is-active');
  });

  const releasePointer = (e) => {
    const info = activeTouchPointers.get(e.pointerId);
    if (info) {
      activeTouchPointers.delete(e.pointerId);
      // Keep direction active if another pointer is holding the same button
      const stillHeld = Array.from(activeTouchPointers.values()).some((item) => item.dir === info.dir);
      if (!stillHeld) {
        touchDirs.delete(info.dir);
        info.btn.classList.remove('is-active');
      }
    }
  };

  btn.addEventListener('pointerup', releasePointer);
  btn.addEventListener('pointercancel', releasePointer);
  btn.addEventListener('lostpointercapture', releasePointer);
});

attackBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  ensureAudioContext();
  if (attackBtn.setPointerCapture) {
    try {
      attackBtn.setPointerCapture(e.pointerId);
    } catch (_) {}
  }
  attackPointerHeld = true;
  attackBtn.classList.add('is-active');
  triggerSlash();
});

const releaseAttack = () => {
  attackPointerHeld = false;
  attackBtn.classList.remove('is-active');
};

attackBtn.addEventListener('pointerup', releaseAttack);
attackBtn.addEventListener('pointercancel', releaseAttack);
attackBtn.addEventListener('lostpointercapture', releaseAttack);

// Focus arena on click
canvas.addEventListener('pointerdown', () => {
  ensureAudioContext();
  gameShell.focus({ preventScroll: true });
});

// UI Button Handlers
modeEasyBtn.addEventListener('click', () => {
  ensureAudioContext();
  setDifficulty('easy');
});

modeHardBtn.addEventListener('click', () => {
  ensureAudioContext();
  setDifficulty('hard');
});

startBtn.addEventListener('click', () => {
  ensureAudioContext();
  resetRoundAndStart();
});

playAgainBtn.addEventListener('click', () => {
  ensureAudioContext();
  resetRoundAndStart();
});

retryBtn.addEventListener('click', () => {
  ensureAudioContext();
  resetRoundAndStart();
});

menuBtn.addEventListener('click', openDifficultyMenu);
winDifficultyBtn.addEventListener('click', openDifficultyMenu);
loseDifficultyBtn.addEventListener('click', openDifficultyMenu);

soundToggleBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundToggleBtn.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
  soundToggleBtn.setAttribute('aria-pressed', String(soundEnabled));
  if (soundEnabled) {
    ensureAudioContext();
  }
  if (state.phase === 'PLAYING') {
    gameShell.focus({ preventScroll: true });
  }
});

// Main Animation Loop
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  updateGame(dt, now / 1000);
  renderScene(now / 1000);

  requestAnimationFrame(loop);
}

// Initialize
configureCanvasResolution();
window.addEventListener('resize', configureCanvasResolution);

setDifficulty('easy');
renderHearts();
state.enemies = spawnEnemiesForLevel(getCurrentLevel());
renderSentenceHud();
updateOverlays();
requestAnimationFrame(loop);
