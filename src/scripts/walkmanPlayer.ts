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
const SYNTH_MASTER_GAIN = 0.075;

let initialized = false;
let isPlaying = false;
let isUsingFallback = false;
let toastTimer: number | null = null;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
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
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(480, now + durSec);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.24, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durSec - 0.08);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc.start(now);
    osc.stop(now + durSec);
  }
}

function startFallbackSynth(): boolean {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) {
    return false;
  }

  try {
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new Ctor();
      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(SYNTH_MASTER_GAIN, audioCtx.currentTime);
      masterGain.connect(audioCtx.destination);
    }

    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const ctx = audioCtx;
    const dest = masterGain;
    if (!dest) {
      return false;
    }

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
  syncWalkmanUI();
}

async function togglePlayback(): Promise<void> {
  if (isPlaying) {
    stopAllPlayback();
    return;
  }

  const audioEl = document.getElementById('walkman-audio');
  if (audioEl instanceof HTMLAudioElement) {
    audioEl.volume = REAL_AUDIO_VOLUME;
    try {
      await audioEl.play();
      isPlaying = true;
      isUsingFallback = false;
      syncWalkmanUI();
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
    syncWalkmanUI();
    showWalkmanToast('Simpan MP3 di public/audio/color-your-night.mp3');
    return;
  }

  syncWalkmanUI();
  showWalkmanToast('DEMO SYNTH // Simpan MP3 di public/audio/color-your-night.mp3');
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
      void togglePlayback();
    });
  }

  document.addEventListener('astro:page-load', () => {
    syncWalkmanUI();
  });

  window.addEventListener('beforeunload', destroyAudioResources);
  syncWalkmanUI();
}
