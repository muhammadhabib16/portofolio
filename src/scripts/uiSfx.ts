export type SfxKind =
  | 'dial'
  | 'static'
  | 'card-flip'
  | 'card-swap'
  | 'folder'
  | 'shot'
  | 'dice'
  | 'dice-crit'
  | 'channel-jump'
  | 'ui-click'
  | 'p3-open'
  | 'p3-hover'
  | 'p3-confirm'
  | 'chess-move'
  | 'chess-checkmate';

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

const SFX_STORAGE_KEY = 'habibdev_sfx_enabled';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let cachedEnabled: boolean | null = null;

function readSavedEnabled(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    const saved = window.localStorage.getItem(SFX_STORAGE_KEY);
    if (saved === 'off') {
      return false;
    }
    if (saved === 'on') {
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return true;
}

export function isSfxEnabled(): boolean {
  if (cachedEnabled === null) {
    cachedEnabled = readSavedEnabled();
  }
  return cachedEnabled;
}

export function syncSfxToggleButtons(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const enabled = isSfxEnabled();
  document.documentElement.dataset.sfx = enabled ? 'on' : 'off';
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-sfx-toggle]');
  for (const btn of buttons) {
    btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    btn.setAttribute('aria-label', enabled ? 'Mute tactile sound effects' : 'Enable tactile sound effects');
    btn.setAttribute('title', enabled ? 'SFX On — Click to mute' : 'SFX Muted — Click to enable');
  }
}

export function setSfxEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  try {
    window.localStorage.setItem(SFX_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // ignore storage errors
  }
  syncSfxToggleButtons();
}

export function toggleSfx(): boolean {
  const next = !isSfxEnabled();
  setSfxEnabled(next);
  return next;
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const Ctor =
    typeof window.AudioContext === 'function'
      ? window.AudioContext
      : (window as WindowWithWebkitAudio).webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new Ctor();
      noiseBuffer = null;
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function playTone(
  ctx: AudioContext,
  type: OscillatorType,
  startFreq: number,
  endFreq: number,
  startOffset: number,
  duration: number,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, now);
  if (endFreq !== startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + Math.min(0.008, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.01);
}

function playNoise(
  ctx: AudioContext,
  filterType: BiquadFilterType,
  freq: number,
  q: number,
  startOffset: number,
  duration: number,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffset;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, now);
  filter.Q.setValueAtTime(q, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + Math.min(0.006, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.01);
}

export function playSfx(kind: SfxKind): void {
  if (!isSfxEnabled()) {
    return;
  }
  const ctx = getContext();
  if (!ctx) {
    return;
  }

  try {
    switch (kind) {
      case 'dial':
        playTone(ctx, 'triangle', 1200, 320, 0, 0.036, 0.065);
        playNoise(ctx, 'highpass', 2400, 1.4, 0, 0.018, 0.04);
        break;
      case 'static':
        playNoise(ctx, 'bandpass', 1500, 0.9, 0, 0.09, 0.055);
        playTone(ctx, 'sine', 880, 1175, 0.055, 0.05, 0.035);
        break;
      case 'card-flip':
        playNoise(ctx, 'highpass', 1900, 0.8, 0, 0.048, 0.055);
        playTone(ctx, 'triangle', 320, 190, 0.01, 0.042, 0.05);
        break;
      case 'card-swap':
        playNoise(ctx, 'bandpass', 2200, 1.2, 0, 0.028, 0.042);
        playTone(ctx, 'sine', 640, 480, 0, 0.026, 0.032);
        break;
      case 'folder':
        playTone(ctx, 'triangle', 520, 740, 0, 0.042, 0.05);
        playNoise(ctx, 'highpass', 2800, 1.2, 0, 0.016, 0.028);
        break;
      case 'shot':
        playTone(ctx, 'sawtooth', 260, 58, 0, 0.11, 0.075);
        playNoise(ctx, 'bandpass', 1100, 0.7, 0, 0.11, 0.085);
        break;
      case 'dice':
        playTone(ctx, 'triangle', 1480, 920, 0, 0.032, 0.055);
        playNoise(ctx, 'bandpass', 3200, 4.0, 0, 0.024, 0.048);
        playTone(ctx, 'triangle', 1640, 1020, 0.055, 0.028, 0.048);
        playNoise(ctx, 'bandpass', 3500, 4.2, 0.055, 0.02, 0.042);
        playTone(ctx, 'triangle', 1320, 860, 0.115, 0.03, 0.042);
        playNoise(ctx, 'bandpass', 2900, 3.8, 0.115, 0.022, 0.038);
        break;
      case 'dice-crit':
        playTone(ctx, 'triangle', 1480, 920, 0, 0.032, 0.052);
        playTone(ctx, 'triangle', 1640, 1020, 0.055, 0.028, 0.046);
        playTone(ctx, 'triangle', 1320, 860, 0.115, 0.03, 0.04);
        playTone(ctx, 'sine', 587, 587, 0.09, 0.14, 0.05);
        playTone(ctx, 'sine', 740, 740, 0.13, 0.15, 0.05);
        playTone(ctx, 'sine', 880, 880, 0.17, 0.16, 0.05);
        playTone(ctx, 'sine', 1175, 1175, 0.21, 0.2, 0.055);
        break;
      case 'channel-jump':
        playTone(ctx, 'triangle', 660, 990, 0, 0.05, 0.048);
        break;
      case 'ui-click':
        playTone(ctx, 'triangle', 980, 620, 0, 0.022, 0.042);
        break;
      case 'p3-open':
        playTone(ctx, 'sine', 523.25, 523.25, 0, 0.11, 0.042);
        playTone(ctx, 'triangle', 659.25, 659.25, 0.032, 0.12, 0.038);
        playTone(ctx, 'sine', 1046.5, 1174.66, 0.064, 0.14, 0.046);
        playNoise(ctx, 'highpass', 3400, 1.3, 0, 0.09, 0.024);
        break;
      case 'p3-hover':
        playTone(ctx, 'triangle', 1320, 1680, 0, 0.022, 0.032);
        break;
      case 'p3-confirm':
        playTone(ctx, 'sine', 880, 880, 0, 0.055, 0.045);
        playTone(ctx, 'sine', 1318.5, 1318.5, 0.042, 0.11, 0.05);
        playNoise(ctx, 'highpass', 2800, 1.2, 0, 0.018, 0.026);
        break;
      case 'chess-move':
        playTone(ctx, 'triangle', 240, 95, 0, 0.055, 0.075);
        playNoise(ctx, 'bandpass', 2400, 1.8, 0, 0.024, 0.055);
        break;
      case 'chess-checkmate':
        playTone(ctx, 'sine', 523.25, 523.25, 0, 0.14, 0.05);
        playTone(ctx, 'triangle', 659.25, 659.25, 0.06, 0.16, 0.052);
        playTone(ctx, 'sine', 783.99, 783.99, 0.12, 0.18, 0.055);
        playTone(ctx, 'sine', 1046.5, 1046.5, 0.18, 0.24, 0.06);
        playNoise(ctx, 'highpass', 3200, 1.2, 0.18, 0.04, 0.028);
        break;
    }
  } catch {
    // ignore Web Audio playback errors
  }
}
