import { audioReactiveState, resetAudioReactiveState } from './audioReactive';

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

const CHORD_PROGRESSION_HZ: readonly (readonly number[])[] = [
  // Nocturnal electric-piano progression (original lounge synth fallback)
  [261.63, 329.63, 392.0, 493.88], // Cmaj7
  [220.0, 261.63, 329.63, 392.0], // Am7
  [293.66, 349.23, 440.0, 523.25], // Dm7
  [196.0, 246.94, 329.63, 392.0], // G6
];

const CHORD_DURATION_MS = 2600;
const REAL_AUDIO_VOLUME = 0.45;
const SYNTH_MASTER_GAIN = 0.085;

let initialized = false;
let isPlaying = false;
let isUsingFallback = false;
let toastTimer: number | null = null;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let analyserNode: AnalyserNode | null = null;
let mediaSourceNode: MediaElementAudioSourceNode | null = null;
let connectedMediaEl: HTMLAudioElement | null = null;
let frequencyData: Uint8Array<ArrayBuffer> | null = null;
let meterRafId: number | null = null;

let chordTimerId: number | null = null;
let chordIndex = 0;

function showWalkmanToast(message: string): void {
  const toastEl = document.getElementById('persona-toast');
  if (!toastEl) {
    return;
  }
  const textEl = toastEl.querySelector<HTMLElement>('[data-toast-text]');
  if (textEl) {
    textEl.textContent = message;
  }
  toastEl.classList.add('is-visible');
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
    toastTimer = null;
  }, 3200);
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window.AudioContext === 'function') {
    return window.AudioContext;
  }
  const webkitCtor = (window as WindowWithWebkitAudio).webkitAudioContext;
  return typeof webkitCtor === 'function' ? webkitCtor : null;
}

function ensureAudioGraph(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) {
    return null;
  }

  try {
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new Ctor();
      analyserNode = audioCtx.createAnalyser();
      analyserNode.fftSize = 64;
      analyserNode.smoothingTimeConstant = 0.78;
      analyserNode.connect(audioCtx.destination);

      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(SYNTH_MASTER_GAIN, audioCtx.currentTime);
      masterGain.connect(analyserNode);

      frequencyData = new Uint8Array(new ArrayBuffer(analyserNode.frequencyBinCount));
      mediaSourceNode = null;
      connectedMediaEl = null;
    }

    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    return audioCtx;
  } catch {
    return null;
  }
}

function connectMediaElementOnce(audioEl: HTMLAudioElement): void {
  if (connectedMediaEl === audioEl && mediaSourceNode) {
    return;
  }
  const ctx = ensureAudioGraph();
  if (!ctx || !analyserNode) {
    return;
  }
  try {
    mediaSourceNode = ctx.createMediaElementSource(audioEl);
    mediaSourceNode.connect(analyserNode);
    connectedMediaEl = audioEl;
  } catch {
    // Graceful fallback: element continues playing directly without analyser wiring
  }
}

function clearEqStyles(): void {
  const root = document.getElementById('walkman-player');
  if (!root) {
    return;
  }
  delete root.dataset.reactive;
  root.style.removeProperty('--eq-1');
  root.style.removeProperty('--eq-2');
  root.style.removeProperty('--eq-3');
}

function stopAudioMeter(): void {
  if (meterRafId !== null) {
    window.cancelAnimationFrame(meterRafId);
    meterRafId = null;
  }
  resetAudioReactiveState();
  clearEqStyles();
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function averageRange(data: Uint8Array, start: number, end: number): number {
  const safeStart = Math.max(0, Math.min(start, data.length));
  const safeEnd = Math.max(safeStart, Math.min(end, data.length));
  if (safeEnd <= safeStart) {
    return 0;
  }
  let sum = 0;
  for (let i = safeStart; i < safeEnd; i += 1) {
    sum += data[i] ?? 0;
  }
  return sum / ((safeEnd - safeStart) * 255);
}

function startAudioMeter(): void {
  if (meterRafId !== null || !isPlaying || document.hidden || !analyserNode || !frequencyData) {
    return;
  }

  const tickMeter = (): void => {
    if (!isPlaying || document.hidden || !analyserNode || !frequencyData) {
      stopAudioMeter();
      return;
    }

    analyserNode.getByteFrequencyData(frequencyData);

    // 32 frequency bins (fftSize = 64): low / mid / air
    const gainBoost = isUsingFallback ? 1.85 : 1.15;
    const rawBass = clamp01(averageRange(frequencyData, 0, 5) * gainBoost);
    const rawMid = clamp01(averageRange(frequencyData, 5, 14) * gainBoost);
    const rawHigh = clamp01(averageRange(frequencyData, 14, 28) * (gainBoost * 1.15));
    const energy = clamp01(rawBass * 0.5 + rawMid * 0.35 + rawHigh * 0.15);

    const b1 = clamp01(0.22 + rawBass * 0.78);
    const b2 = clamp01(0.22 + rawMid * 0.78);
    const b3 = clamp01(0.22 + rawHigh * 0.78);

    audioReactiveState.active = true;
    audioReactiveState.bass = rawBass;
    audioReactiveState.energy = energy;
    audioReactiveState.bands[0] = b1;
    audioReactiveState.bands[1] = b2;
    audioReactiveState.bands[2] = b3;

    const root = document.getElementById('walkman-player');
    if (root) {
      root.dataset.reactive = 'true';
      root.style.setProperty('--eq-1', b1.toFixed(3));
      root.style.setProperty('--eq-2', b2.toFixed(3));
      root.style.setProperty('--eq-3', b3.toFixed(3));
    }

    meterRafId = window.requestAnimationFrame(tickMeter);
  };

  meterRafId = window.requestAnimationFrame(tickMeter);
}

function playSynthChord(ctx: AudioContext, dest: AudioNode, notes: readonly number[]): void {
  const now = ctx.currentTime;
  const durSec = CHORD_DURATION_MS / 1000;

  for (const freq of notes) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1180, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + durSec);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.26, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durSec - 0.08);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc.start(now);
    osc.stop(now + durSec);
  }
}

function startFallbackSynth(): boolean {
  const ctx = ensureAudioGraph();
  if (!ctx || !masterGain) {
    return false;
  }

  try {
    const dest = masterGain;
    const triggerNext = (): void => {
      if (!isPlaying || !isUsingFallback || !audioCtx || audioCtx.state === 'closed') {
        return;
      }
      const chord = CHORD_PROGRESSION_HZ[chordIndex % CHORD_PROGRESSION_HZ.length];
      chordIndex += 1;
      playSynthChord(ctx, dest, chord);
    };

    if (chordTimerId !== null) {
      window.clearInterval(chordTimerId);
    }
    triggerNext();
    chordTimerId = window.setInterval(triggerNext, CHORD_DURATION_MS);
    return true;
  } catch {
    return false;
  }
}

function stopFallbackSynth(): void {
  if (chordTimerId !== null) {
    window.clearInterval(chordTimerId);
    chordTimerId = null;
  }
  if (audioCtx && audioCtx.state === 'running') {
    void audioCtx.suspend();
  }
}

function syncWalkmanUI(): void {
  const root = document.getElementById('walkman-player');
  const button = document.getElementById('walkman-toggle');
  const statusEl = document.getElementById('walkman-status');

  if (root) {
    root.dataset.playing = isPlaying ? 'true' : 'false';
  }
  if (button instanceof HTMLButtonElement) {
    button.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
    button.setAttribute(
      'aria-label',
      isPlaying ? 'Pause Color Your Night music player' : 'Play Color Your Night music player'
    );
  }
  if (statusEl) {
    if (isPlaying) {
      statusEl.textContent = isUsingFallback ? 'SYNTH · 再生中' : 'P3R · 再生中';
    } else {
      statusEl.textContent = 'CLICK TO PLAY';
    }
  }
}

function stopAllPlayback(): void {
  const audioEl = document.getElementById('walkman-audio');
  if (audioEl instanceof HTMLAudioElement) {
    audioEl.pause();
  }
  stopFallbackSynth();
  isPlaying = false;
  isUsingFallback = false;
  stopAudioMeter();
  syncWalkmanUI();
}

export function isWalkmanPlaying(): boolean {
  return isPlaying;
}

export async function toggleWalkmanPlayback(): Promise<void> {
  if (isPlaying) {
    stopAllPlayback();
    return;
  }

  const audioEl = document.getElementById('walkman-audio');
  if (audioEl instanceof HTMLAudioElement) {
    audioEl.volume = REAL_AUDIO_VOLUME;
    try {
      connectMediaElementOnce(audioEl);
      await audioEl.play();
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume();
      }
      isPlaying = true;
      isUsingFallback = false;
      syncWalkmanUI();
      startAudioMeter();
      showWalkmanToast('♪ NOW PLAYING // COLOR YOUR NIGHT');
      return;
    } catch {
      // Missing MP3 or codec block: fall through to original nocturnal synth
    }
  }

  isPlaying = true;
  isUsingFallback = true;
  const started = startFallbackSynth();
  if (!started) {
    isPlaying = false;
    isUsingFallback = false;
    stopAudioMeter();
    syncWalkmanUI();
    showWalkmanToast('Simpan MP3 di public/audio/color-your-night.mp3');
    return;
  }

  syncWalkmanUI();
  startAudioMeter();
  showWalkmanToast('DEMO SYNTH // Simpan MP3 di public/audio/color-your-night.mp3');
}

function handleVisibilityChange(): void {
  if (document.hidden) {
    stopAudioMeter();
  } else if (isPlaying) {
    startAudioMeter();
  }
}

function destroyAudioResources(): void {
  stopAllPlayback();
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (audioCtx && audioCtx.state !== 'closed') {
    void audioCtx.close();
    audioCtx = null;
    masterGain = null;
    analyserNode = null;
    mediaSourceNode = null;
    connectedMediaEl = null;
    frequencyData = null;
  }
}

export function initWalkmanPlayer(): void {
  if (initialized) {
    syncWalkmanUI();
    return;
  }
  initialized = true;

  const button = document.getElementById('walkman-toggle');
  if (button instanceof HTMLButtonElement) {
    button.addEventListener('click', () => {
      void toggleWalkmanPlayback();
    });
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);
  document.addEventListener('astro:page-load', () => {
    syncWalkmanUI();
  });

  window.addEventListener('beforeunload', destroyAudioResources);
  syncWalkmanUI();
}
