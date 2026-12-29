import { audioReactiveState, resetAudioReactiveState } from './audioReactive';

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface AstroBeforeSwapEvent extends Event {
  newDocument?: Document;
}

interface YTPlayerVars {
  autoplay?: 0 | 1;
  controls?: 0 | 1;
  modestbranding?: 0 | 1;
  rel?: 0 | 1;
  playsinline?: 0 | 1;
  enablejsapi?: 0 | 1;
  origin?: string;
}

interface YTPlayerStateEvent {
  data: number;
}

interface YTPlayerEvents {
  onReady?: () => void;
  onStateChange?: (event: YTPlayerStateEvent) => void;
  onError?: (event: YTPlayerStateEvent) => void;
}

interface YTPlayerOptions {
  height?: string | number;
  width?: string | number;
  videoId: string;
  playerVars?: YTPlayerVars;
  events?: YTPlayerEvents;
}

interface YTPlayer {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  setVolume: (volume: number) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (elementId: string, options: YTPlayerOptions) => YTPlayer;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface WalkmanTrack {
  id: string;
  title: string;
  lcdTitle: string;
  badge: string;
  youtubeId: string;
  youtubeUrl: string;
}

export const WALKMAN_CHANGE_EVENT = 'walkman-state-change';

export interface WalkmanStateDetail {
  playing: boolean;
  trackIndex: number;
  track: WalkmanTrack;
}

export const WALKMAN_TRACKS: readonly WalkmanTrack[] = [
  {
    id: 'color-your-night',
    title: 'Color Your Night',
    lcdTitle: 'COLOR YOUR NIGHT',
    badge: 'P3R · YT',
    youtubeId: 'j9Sn1nFGQQ8',
    youtubeUrl: 'https://www.youtube.com/watch?v=j9Sn1nFGQQ8',
  },
  {
    id: 'sky-full-of-stars',
    title: 'A Sky Full of Stars (P4R Revival)',
    lcdTitle: 'SKY FULL OF STARS',
    badge: 'P4R · YT',
    youtubeId: '2_1fA63-Wkc',
    youtubeUrl: 'https://www.youtube.com/watch?v=2_1fA63-Wkc',
  },
  {
    id: 'heartbeat-heartbreak',
    title: 'Heartbeat, Heartbreak',
    lcdTitle: 'HEARTBEAT HEARTBREAK',
    badge: 'P4 · YT',
    youtubeId: 'lKcy4hLvzgI',
    youtubeUrl: 'https://www.youtube.com/watch?v=lKcy4hLvzgI',
  },
] as const;

const TRACK_STORAGE_KEY = 'habibdev_walkman_track';
const YT_SCRIPT_ID = 'youtube-iframe-api-script';
const YT_API_URL = 'https://www.youtube.com/iframe_api';
const YT_LOAD_TIMEOUT_MS = 7000;
const YT_VOLUME = 48;

const YT_STATE_ENDED = 0;
const YT_STATE_PLAYING = 1;
const YT_STATE_PAUSED = 2;
const YT_STATE_BUFFERING = 3;

const CHORD_PROGRESSION_HZ: readonly (readonly number[])[] = [
  [261.63, 329.63, 392.0, 493.88],
  [220.0, 261.63, 329.63, 392.0],
  [293.66, 349.23, 440.0, 523.25],
  [196.0, 246.94, 329.63, 392.0],
];

const CHORD_DURATION_MS = 2600;
const SYNTH_MASTER_GAIN = 0.085;

let initialized = false;
let isPlaying = false;
let isBuffering = false;
let isUsingFallback = false;
let currentTrackIndex = 0;
let toastTimer: number | null = null;
let drawerOpen = false;
let drawerMinimized = true;

let ytApiPromise: Promise<YTNamespace | null> | null = null;
let ytPlayer: YTPlayer | null = null;
let ytPlayerInitPromise: Promise<YTPlayer | null> | null = null;
let ytReady = false;
let ytLoadedVideoId = '';
let playRequestGen = 0;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let analyserNode: AnalyserNode | null = null;
let frequencyData: Uint8Array<ArrayBuffer> | null = null;
let meterRafId: number | null = null;
let meterStartMs = 0;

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

function setDrawerOpen(open: boolean): void {
  drawerOpen = open;
  const drawer = document.getElementById('walkman-yt-drawer');
  if (drawer) {
    drawer.dataset.open = open ? 'true' : 'false';
  }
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
    }

    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    return audioCtx;
  } catch {
    return null;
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
  if (meterRafId !== null || !isPlaying || document.hidden) {
    return;
  }
  meterStartMs = performance.now();

  const tickMeter = (now: number): void => {
    if (!isPlaying || document.hidden) {
      stopAudioMeter();
      return;
    }

    let rawBass = 0;
    let rawMid = 0;
    let rawHigh = 0;

    if (isUsingFallback && analyserNode && frequencyData) {
      analyserNode.getByteFrequencyData(frequencyData);
      const gainBoost = 1.85;
      rawBass = clamp01(averageRange(frequencyData, 0, 5) * gainBoost);
      rawMid = clamp01(averageRange(frequencyData, 5, 14) * gainBoost);
      rawHigh = clamp01(averageRange(frequencyData, 14, 28) * (gainBoost * 1.15));
    } else {
      // Smooth ~106 BPM multi-harmonic rhythm pulse (YouTube iframe audio is cross-origin)
      const t = (now - meterStartMs) / 1000;
      const beat = t * ((106 / 60) * Math.PI * 2);
      const kick = Math.pow(Math.max(0, Math.sin(beat * 0.5)), 4);
      rawBass = clamp01(0.28 + kick * 0.58 + Math.sin(t * 2.1) * 0.08);
      rawMid = clamp01(0.32 + Math.abs(Math.sin(beat * 0.75 + 0.6)) * 0.44 + Math.cos(t * 3.7) * 0.1);
      rawHigh = clamp01(0.22 + Math.abs(Math.sin(beat * 1.5 + 1.4)) * 0.5 + Math.sin(t * 5.9) * 0.1);
    }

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

function readSavedTrackIndex(): number {
  try {
    const raw = window.localStorage.getItem(TRACK_STORAGE_KEY);
    if (raw === null) {
      return 0;
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed < WALKMAN_TRACKS.length) {
      return parsed;
    }
  } catch {
    // Ignore storage access errors
  }
  return 0;
}

function saveTrackIndex(index: number): void {
  try {
    window.localStorage.setItem(TRACK_STORAGE_KEY, String(index));
  } catch {
    // Ignore storage access errors
  }
}

export function getCurrentWalkmanTrack(): WalkmanTrack {
  return WALKMAN_TRACKS[currentTrackIndex] ?? WALKMAN_TRACKS[0];
}

export function getCurrentWalkmanTrackIndex(): number {
  return currentTrackIndex;
}

function syncWalkmanUI(): void {
  const root = document.getElementById('walkman-player');
  const button = document.getElementById('walkman-toggle');
  const titleEl = document.getElementById('walkman-title');
  const statusEl = document.getElementById('walkman-status');
  const ytLink = document.getElementById('walkman-yt-link');
  const drawer = document.getElementById('walkman-yt-drawer');
  const minBtn = document.getElementById('walkman-yt-minimize');
  const toggleBar = document.getElementById('walkman-yt-toggle-bar');
  const track = getCurrentWalkmanTrack();
  const trackNum = String(currentTrackIndex + 1).padStart(2, '0');
  const totalTracks = String(WALKMAN_TRACKS.length).padStart(2, '0');

  if (root) {
    root.dataset.playing = isPlaying ? 'true' : 'false';
    root.dataset.track = track.id;
  }
  if (titleEl) {
    titleEl.textContent = track.lcdTitle;
  }
  if (ytLink instanceof HTMLAnchorElement) {
    ytLink.href = track.youtubeUrl;
  }
  if (drawer) {
    drawer.dataset.open = drawerOpen ? 'true' : 'false';
    drawer.dataset.minimized = drawerMinimized ? 'true' : 'false';
  }
  if (minBtn instanceof HTMLButtonElement) {
    minBtn.textContent = drawerMinimized ? '+' : '−';
    minBtn.setAttribute('aria-expanded', drawerMinimized ? 'false' : 'true');
  }
  if (toggleBar instanceof HTMLButtonElement) {
    toggleBar.setAttribute('aria-expanded', drawerMinimized ? 'false' : 'true');
  }
  if (button instanceof HTMLButtonElement) {
    button.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
    button.setAttribute(
      'aria-label',
      isPlaying ? `Pause ${track.title} music player` : `Play ${track.title} music player`
    );
    button.setAttribute('title', `Play / Pause — ${track.title}`);
  }
  if (statusEl) {
    if (isBuffering) {
      statusEl.textContent = 'BUFFERING...';
    } else if (isPlaying) {
      statusEl.textContent = isUsingFallback ? 'SYNTH · 再生中' : `${track.badge} · 再生`;
    } else {
      statusEl.textContent = `TRK ${trackNum}/${totalTracks} · PLAY`;
    }
  }

  window.dispatchEvent(
    new CustomEvent<WalkmanStateDetail>(WALKMAN_CHANGE_EVENT, {
      detail: {
        playing: isPlaying,
        trackIndex: currentTrackIndex,
        track,
      },
    })
  );
}

function activateFallbackSynth(toastMessage: string): void {
  setDrawerOpen(false);
  isBuffering = false;
  isPlaying = true;
  isUsingFallback = true;
  const started = startFallbackSynth();
  if (!started) {
    isPlaying = false;
    isUsingFallback = false;
    stopAudioMeter();
    syncWalkmanUI();
    showWalkmanToast('Audio tidak tersedia');
    return;
  }
  syncWalkmanUI();
  startAudioMeter();
  showWalkmanToast(toastMessage);
}

function loadYouTubeApi(): Promise<YTNamespace | null> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace | null>((resolve) => {
    let settled = false;
    const finish = (ns: YTNamespace | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timerId);
      if (!ns) {
        ytApiPromise = null;
      }
      resolve(ns);
    };

    const timerId = window.setTimeout(() => finish(null), YT_LOAD_TIMEOUT_MS);
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === 'function') {
        previousReady();
      }
      finish(window.YT?.Player ? window.YT : null);
    };

    if (!document.getElementById(YT_SCRIPT_ID)) {
      const script = document.createElement('script');
      script.id = YT_SCRIPT_ID;
      script.src = YT_API_URL;
      script.async = true;
      script.setAttribute('data-astro-transition-persist', 'youtube-iframe-api');
      script.onerror = () => finish(null);
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function ensureYouTubePlayer(track: WalkmanTrack): Promise<YTPlayer | null> {
  if (ytPlayer && ytReady) {
    return Promise.resolve(ytPlayer);
  }
  if (ytPlayerInitPromise) {
    return ytPlayerInitPromise;
  }

  ytPlayerInitPromise = (async (): Promise<YTPlayer | null> => {
    const YT = await loadYouTubeApi();
    if (!YT?.Player) {
      ytPlayerInitPromise = null;
      return null;
    }

    const host = document.getElementById('walkman-yt-host');
    if (!host) {
      ytPlayerInitPromise = null;
      return null;
    }

    return new Promise<YTPlayer | null>((resolve) => {
      let settled = false;
      const finish = (player: YTPlayer | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(readyTimer);
        if (!player) {
          ytPlayerInitPromise = null;
        }
        resolve(player);
      };

      const readyTimer = window.setTimeout(() => finish(null), YT_LOAD_TIMEOUT_MS);

      try {
        ytLoadedVideoId = track.youtubeId;
        const player = new YT.Player('walkman-yt-host', {
          width: '100%',
          height: '100%',
          videoId: track.youtubeId,
          playerVars: {
            autoplay: 1,
            controls: 1,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              ytPlayer = player;
              ytReady = true;
              player.setVolume(YT_VOLUME);
              finish(player);
            },
            onStateChange: (event: YTPlayerStateEvent) => {
              const state = event.data;
              if (state === YT_STATE_PLAYING) {
                isPlaying = true;
                isBuffering = false;
                isUsingFallback = false;
                syncWalkmanUI();
                startAudioMeter();
              } else if (state === YT_STATE_PAUSED) {
                isPlaying = false;
                isBuffering = false;
                stopAudioMeter();
                syncWalkmanUI();
              } else if (state === YT_STATE_BUFFERING) {
                isBuffering = true;
                syncWalkmanUI();
              } else if (state === YT_STATE_ENDED) {
                void switchWalkmanTrack(1);
              }
            },
            onError: () => {
              isBuffering = false;
              const active = getCurrentWalkmanTrack();
              activateFallbackSynth(`YOUTUBE BLOCKED // DEMO SYNTH · ${active.title}`);
              finish(null);
            },
          },
        });
      } catch {
        finish(null);
      }
    });
  })();

  return ytPlayerInitPromise;
}

function stopAllPlayback(): void {
  playRequestGen += 1;
  if (ytPlayer && ytReady) {
    try {
      ytPlayer.pauseVideo();
    } catch {
      // Ignore transient iframe errors
    }
  }
  stopFallbackSynth();
  setDrawerOpen(false);
  isPlaying = false;
  isBuffering = false;
  isUsingFallback = false;
  stopAudioMeter();
  syncWalkmanUI();
}

export function isWalkmanPlaying(): boolean {
  return isPlaying;
}

async function playCurrentTrack(showToast: boolean): Promise<void> {
  const reqId = ++playRequestGen;
  const track = getCurrentWalkmanTrack();
  const indexLabel = `${String(currentTrackIndex + 1).padStart(2, '0')}/${String(
    WALKMAN_TRACKS.length
  ).padStart(2, '0')}`;

  stopFallbackSynth();
  isUsingFallback = false;
  isBuffering = true;
  // Open visible mini-deck before player init per YouTube IFrame API ToS
  setDrawerOpen(true);
  syncWalkmanUI();

  const alreadyReady = Boolean(ytPlayer && ytReady);
  const player = await ensureYouTubePlayer(track);

  if (reqId !== playRequestGen) {
    return;
  }

  if (!player) {
    activateFallbackSynth(`YOUTUBE BLOCKED // DEMO SYNTH · ${track.title}`);
    return;
  }

  try {
    player.setVolume(YT_VOLUME);
    if (alreadyReady || ytLoadedVideoId !== track.youtubeId) {
      if (ytLoadedVideoId !== track.youtubeId) {
        ytLoadedVideoId = track.youtubeId;
        player.loadVideoById(track.youtubeId);
      } else {
        player.playVideo();
      }
    } else {
      player.playVideo();
    }
    if (showToast) {
      showWalkmanToast(`♪ ${indexLabel} // ${track.title.toUpperCase()}`);
    }
  } catch {
    activateFallbackSynth(`YOUTUBE BLOCKED // DEMO SYNTH · ${track.title}`);
  }
}

export async function switchWalkmanTrack(delta: 1 | -1): Promise<void> {
  const len = WALKMAN_TRACKS.length;
  currentTrackIndex = (currentTrackIndex + delta + len) % len;
  saveTrackIndex(currentTrackIndex);
  stopFallbackSynth();
  await playCurrentTrack(true);
}

export async function toggleWalkmanPlayback(): Promise<void> {
  if (isPlaying || isBuffering) {
    stopAllPlayback();
    return;
  }
  await playCurrentTrack(true);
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
  if (ytPlayer) {
    try {
      ytPlayer.destroy();
    } catch {
      // Ignore iframe destroy errors
    }
    ytPlayer = null;
    ytReady = false;
    ytPlayerInitPromise = null;
    ytLoadedVideoId = '';
  }
  if (audioCtx && audioCtx.state !== 'closed') {
    void audioCtx.close();
    audioCtx = null;
    masterGain = null;
    analyserNode = null;
    frequencyData = null;
  }
}

function mountPersistentYouTubeDrawer(): HTMLElement | null {
  const existingPortal = document.documentElement.querySelector<HTMLElement>(
    ':scope > #walkman-yt-drawer[data-yt-portal="true"]'
  );
  if (existingPortal) {
    document.body
      ?.querySelectorAll('#walkman-yt-drawer')
      .forEach((node) => {
        if (node !== existingPortal) {
          node.remove();
        }
      });
    return existingPortal;
  }

  const drawer = document.getElementById('walkman-yt-drawer');
  if (!drawer) {
    return null;
  }
  drawer.dataset.ytPortal = 'true';
  if (drawer.parentElement !== document.documentElement) {
    document.documentElement.appendChild(drawer);
  }
  return drawer;
}

export function initWalkmanPlayer(): void {
  if (initialized) {
    mountPersistentYouTubeDrawer();
    syncWalkmanUI();
    return;
  }
  initialized = true;
  currentTrackIndex = readSavedTrackIndex();
  drawerMinimized = true;
  mountPersistentYouTubeDrawer();

  const toggleDrawerMinimized = (): void => {
    drawerMinimized = !drawerMinimized;
    syncWalkmanUI();
  };

  const minBtn = document.getElementById('walkman-yt-minimize');
  if (minBtn instanceof HTMLButtonElement) {
    minBtn.addEventListener('click', toggleDrawerMinimized);
  }
  const toggleBar = document.getElementById('walkman-yt-toggle-bar');
  if (toggleBar instanceof HTMLButtonElement) {
    toggleBar.addEventListener('click', toggleDrawerMinimized);
  }

  const button = document.getElementById('walkman-toggle');
  if (button instanceof HTMLButtonElement) {
    button.addEventListener('click', () => {
      void toggleWalkmanPlayback();
    });
  }

  const prevBtn = document.getElementById('walkman-prev');
  if (prevBtn instanceof HTMLButtonElement) {
    prevBtn.addEventListener('click', () => {
      void switchWalkmanTrack(-1);
    });
  }

  const nextBtn = document.getElementById('walkman-next');
  if (nextBtn instanceof HTMLButtonElement) {
    nextBtn.addEventListener('click', () => {
      void switchWalkmanTrack(1);
    });
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);
  document.addEventListener('astro:before-swap', (event: Event) => {
    const swapEvent = event as AstroBeforeSwapEvent;
    swapEvent.newDocument?.getElementById('walkman-yt-drawer')?.remove();
  });
  document.addEventListener('astro:after-swap', () => {
    mountPersistentYouTubeDrawer();
    syncWalkmanUI();
    if (isPlaying && !document.hidden) {
      startAudioMeter();
    }
  });
  document.addEventListener('astro:page-load', () => {
    mountPersistentYouTubeDrawer();
    syncWalkmanUI();
    if (isPlaying && !document.hidden) {
      startAudioMeter();
    }
  });

  window.addEventListener('beforeunload', destroyAudioResources);
  syncWalkmanUI();
}
