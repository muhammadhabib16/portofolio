import { PERF_CHANGE_EVENT, getPerfMode, type PerfModeChangeDetail } from './perfMode';

interface TrailPoint {
  x: number;
  y: number;
  born: number;
  speed: number;
}

interface PixelParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  born: number;
  life: number;
  color: string;
}

interface ClickBurst {
  x: number;
  y: number;
  born: number;
  life: number;
}

type ReticleState = 'idle' | 'default' | 'interactive' | 'card' | 'action' | 'hidden';

const TRAIL_LIFETIME_MS = 280;
const TRAIL_MAX_POINTS = 18;
const PARTICLE_MAX = 48;
const BURST_LIFE_MS = 420;
const RETICLE_LERP = 0.2;
const PARTICLE_COLORS: readonly string[] = ['#2b2da8', '#28c4ff', '#facc15'];

let initialized = false;
let rafId: number | null = null;
let dpr = 1;
let viewW = 1;
let viewH = 1;

let pointerX = -200;
let pointerY = -200;
let lastPointerX = -200;
let lastPointerY = -200;
let reticleX = -200;
let reticleY = -200;
let hasPointer = false;
let isCursorInside = false;

let finePointerQuery: MediaQueryList | null = null;
let reducedMotionQuery: MediaQueryList | null = null;

const trail: TrailPoint[] = [];
const particles: PixelParticle[] = [];
const bursts: ClickBurst[] = [];

function getCanvas(): HTMLCanvasElement | null {
  const el = document.getElementById('cursor-fx-canvas');
  return el instanceof HTMLCanvasElement ? el : null;
}

function getReticle(): HTMLElement | null {
  return document.getElementById('cursor-fx-reticle');
}

function isFxEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const fine = finePointerQuery?.matches ?? window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduced =
    reducedMotionQuery?.matches ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return fine && !reduced && getPerfMode() === 'aero' && !document.hidden;
}

function resizeCanvas(): void {
  const canvas = getCanvas();
  if (!canvas) {
    return;
  }
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  viewW = Math.max(window.innerWidth, 1);
  viewH = Math.max(window.innerHeight, 1);
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  canvas.style.width = `${viewW}px`;
  canvas.style.height = `${viewH}px`;
}

function clearCanvasAndState(): void {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  trail.length = 0;
  particles.length = 0;
  bursts.length = 0;

  const canvas = getCanvas();
  const ctx = canvas?.getContext('2d');
  if (canvas && ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  const reticle = getReticle();
  if (reticle) {
    reticle.dataset.state = 'idle';
    const labelEl = reticle.querySelector<HTMLElement>('[data-cursor-label]');
    if (labelEl) {
      labelEl.textContent = '';
    }
  }
}

function resolveReticleTarget(target: EventTarget | null): { state: ReticleState; label: string } {
  if (!(target instanceof Element)) {
    return { state: isCursorInside ? 'default' : 'idle', label: '' };
  }

  if (target.closest('input, textarea, select, [contenteditable="true"]')) {
    return { state: 'hidden', label: '' };
  }

  if (target.closest('[data-copy-email]')) {
    return { state: 'action', label: 'COPY' };
  }
  if (target.closest('#walkman-toggle')) {
    return { state: 'action', label: 'PLAY' };
  }
  if (target.closest('[data-open-cmd]')) {
    return { state: 'action', label: 'CMD' };
  }
  if (target.closest('[data-tilt-card]')) {
    return { state: 'card', label: 'OPEN' };
  }
  if (target.closest('a, button, [data-folder-trigger], [data-folder-shoulder]')) {
    return { state: 'interactive', label: 'VIEW' };
  }

  return { state: isCursorInside ? 'default' : 'idle', label: '' };
}

function applyReticleState(state: ReticleState, label: string): void {
  const reticle = getReticle();
  if (!reticle) {
    return;
  }
  reticle.dataset.state = state;
  const labelEl = reticle.querySelector<HTMLElement>('[data-cursor-label]');
  if (labelEl && labelEl.textContent !== label) {
    labelEl.textContent = label;
  }
}

function spawnPixelParticles(
  x: number,
  y: number,
  count: number,
  minSpeed: number,
  maxSpeed: number
): void {
  const now = performance.now();
  for (let i = 0; i < count; i += 1) {
    if (particles.length >= PARTICLE_MAX) {
      particles.shift();
    }
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.65;
    const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
    const size = Math.random() > 0.5 ? 4 : 3;
    const color = PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)] ?? '#2b2da8';
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size,
      born: now,
      life: 280 + Math.random() * 240,
      color,
    });
  }
}

function drawFrame(now: number): void {
  const canvas = getCanvas();
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx || !isFxEnabled()) {
    clearCanvasAndState();
    return;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);

  // 1. Prune expired trail points
  while (trail.length > 0 && now - trail[0].born > TRAIL_LIFETIME_MS) {
    trail.shift();
  }

  // 2. Render tapered Vectorheart kinetic ribbon trail (#2b2da8 -> #28c4ff)
  if (trail.length >= 2) {
    for (let i = 1; i < trail.length; i += 1) {
      const prev = trail[i - 1];
      const curr = trail[i];
      const ageRatio = 1 - Math.min(1, (now - curr.born) / TRAIL_LIFETIME_MS);
      const ribbonPos = i / (trail.length - 1);
      const alpha = ageRatio * ribbonPos * 0.68;
      if (alpha <= 0.01) {
        continue;
      }

      const speedFactor = Math.min(1, curr.speed / 36);
      const width = (1.1 + speedFactor * 3.4) * ribbonPos * ageRatio;

      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.strokeStyle =
        ribbonPos > 0.62
          ? `rgba(40, 196, 255, ${alpha.toFixed(3)})`
          : `rgba(43, 45, 168, ${alpha.toFixed(3)})`;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  // 3. Render click bursts (geometric expanding square/ring + diagonal crosshairs)
  for (let i = bursts.length - 1; i >= 0; i -= 1) {
    const burst = bursts[i];
    const t = (now - burst.born) / burst.life;
    if (t >= 1) {
      bursts.splice(i, 1);
      continue;
    }

    const eased = 1 - Math.pow(1 - t, 3);
    const alpha = 1 - t;
    const radius = 8 + eased * 32;

    // Expanding crisp square frame (Y2K pixel-editorial feel)
    ctx.save();
    ctx.translate(burst.x, burst.y);
    ctx.rotate(eased * 0.38);
    ctx.strokeStyle = `rgba(43, 45, 168, ${(alpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = 1.6 * (1 - t * 0.5);
    ctx.strokeRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();

    // Expanding inner cyan ring
    ctx.beginPath();
    ctx.arc(burst.x, burst.y, 4 + eased * 24, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(40, 196, 255, ${(alpha * 0.72).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Thin diagonal crosshair burst ticks
    const tickIn = 6 + eased * 14;
    const tickOut = 12 + eased * 26;
    ctx.strokeStyle = `rgba(40, 196, 255, ${(alpha * 0.9).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 4; k += 1) {
      const ang = Math.PI / 4 + (k * Math.PI) / 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(burst.x + ca * tickIn, burst.y + sa * tickIn);
      ctx.lineTo(burst.x + ca * tickOut, burst.y + sa * tickOut);
      ctx.stroke();
    }
  }

  // 4. Render crisp Y2K pixel square particles
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    const t = (now - p.born) / p.life;
    if (t >= 1) {
      particles.splice(i, 1);
      continue;
    }

    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.92;
    p.vy *= 0.92;

    ctx.globalAlpha = (1 - t) * 0.92;
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), p.size, p.size);
  }
  ctx.globalAlpha = 1;

  // 5. Update contextual DOM reticle via GPU translate3d
  const reticle = getReticle();
  let reticleMoving = false;
  if (reticle && hasPointer) {
    const dx = pointerX - reticleX;
    const dy = pointerY - reticleY;
    reticleX += dx * RETICLE_LERP;
    reticleY += dy * RETICLE_LERP;
    if (Math.abs(dx) >= 0.2 || Math.abs(dy) >= 0.2) {
      reticleMoving = true;
    } else {
      reticleX = pointerX;
      reticleY = pointerY;
    }
    reticle.style.transform = `translate3d(${reticleX.toFixed(1)}px, ${reticleY.toFixed(1)}px, 0)`;
  }

  // Auto-sleep RAF when nothing needs animating (0% idle CPU)
  if (trail.length === 0 && particles.length === 0 && bursts.length === 0 && !reticleMoving) {
    rafId = null;
    return;
  }

  rafId = window.requestAnimationFrame(drawFrame);
}

function ensureLoopRunning(): void {
  if (rafId !== null || !isFxEnabled()) {
    return;
  }
  rafId = window.requestAnimationFrame(drawFrame);
}

function handlePointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch' || !isFxEnabled()) {
    return;
  }

  const x = event.clientX;
  const y = event.clientY;
  const dx = hasPointer ? x - lastPointerX : 0;
  const dy = hasPointer ? y - lastPointerY : 0;
  const speed = Math.hypot(dx, dy);

  if (!hasPointer) {
    reticleX = x;
    reticleY = y;
    hasPointer = true;
  }

  pointerX = x;
  pointerY = y;
  lastPointerX = x;
  lastPointerY = y;
  isCursorInside = true;

  trail.push({ x, y, born: performance.now(), speed });
  if (trail.length > TRAIL_MAX_POINTS) {
    trail.shift();
  }

  // Spawn Y2K pixel sparks during brisk swipes
  if (speed > 14) {
    spawnPixelParticles(x, y, speed > 30 ? 2 : 1, 0.5, 1.9);
  }

  ensureLoopRunning();
}

function handlePointerOver(event: PointerEvent): void {
  if (event.pointerType === 'touch' || !isFxEnabled()) {
    return;
  }
  isCursorInside = true;
  const { state, label } = resolveReticleTarget(event.target);
  applyReticleState(state, label);
}

function handlePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'touch' || !isFxEnabled()) {
    return;
  }
  const x = event.clientX;
  const y = event.clientY;
  pointerX = x;
  pointerY = y;
  if (!hasPointer) {
    reticleX = x;
    reticleY = y;
    hasPointer = true;
  }
  isCursorInside = true;

  bursts.push({ x, y, born: performance.now(), life: BURST_LIFE_MS });
  spawnPixelParticles(x, y, 7, 1.4, 4.2);
  ensureLoopRunning();
}

function handleDocumentLeave(): void {
  isCursorInside = false;
  applyReticleState('idle', '');
}

function handleVisibilityChange(): void {
  if (document.hidden) {
    clearCanvasAndState();
  }
}

function handleModeOrMotionChange(): void {
  if (!isFxEnabled()) {
    clearCanvasAndState();
  } else {
    resizeCanvas();
  }
}

export function initCursorFx(): void {
  if (initialized) {
    if (isFxEnabled()) {
      resizeCanvas();
    } else {
      clearCanvasAndState();
    }
    return;
  }
  initialized = true;

  finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  resizeCanvas();

  window.addEventListener('resize', resizeCanvas, { passive: true });
  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('pointerover', handlePointerOver, { passive: true });
  window.addEventListener('pointerdown', handlePointerDown, { passive: true });
  document.addEventListener('mouseleave', handleDocumentLeave);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  finePointerQuery.addEventListener('change', handleModeOrMotionChange);
  reducedMotionQuery.addEventListener('change', handleModeOrMotionChange);

  window.addEventListener(PERF_CHANGE_EVENT, (event: Event) => {
    const customEvent = event as CustomEvent<PerfModeChangeDetail>;
    const mode = customEvent.detail?.mode ?? getPerfMode();
    if (mode === 'lite') {
      clearCanvasAndState();
    } else {
      resizeCanvas();
    }
  });

  document.addEventListener('astro:page-load', () => {
    if (!isFxEnabled()) {
      clearCanvasAndState();
      return;
    }
    resizeCanvas();
    applyReticleState(isCursorInside ? 'default' : 'idle', '');
  });

  window.addEventListener('beforeunload', () => {
    clearCanvasAndState();
  });
}
