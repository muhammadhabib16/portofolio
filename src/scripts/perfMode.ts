export type PerfMode = 'aero' | 'lite';

export const PERF_STORAGE_KEY = 'habibdev_perf_mode';
export const PERF_CHANGE_EVENT = 'perf-mode-change';

export interface PerfModeChangeDetail {
  mode: PerfMode;
}

interface NetworkInformationLike {
  saveData?: boolean;
}

interface NavigatorWithConnection extends Navigator {
  connection?: NetworkInformationLike;
}

let activeMode: PerfMode | null = null;

function isValidPerfMode(value: string | null | undefined): value is PerfMode {
  return value === 'aero' || value === 'lite';
}

function readStoredPerfMode(): PerfMode | null {
  try {
    const stored = window.localStorage.getItem(PERF_STORAGE_KEY);
    return isValidPerfMode(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeStoredPerfMode(mode: PerfMode): void {
  try {
    window.localStorage.setItem(PERF_STORAGE_KEY, mode);
  } catch {
    // Ignore storage restrictions (e.g., private browsing)
  }
}

export function resolveInitialPerfMode(): PerfMode {
  const stored = readStoredPerfMode();
  if (stored) {
    return stored;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = (navigator as NavigatorWithConnection).connection?.saveData === true;
  const lowCores = (navigator.hardwareConcurrency ?? 8) <= 4;
  const isMobile = window.innerWidth < 768;

  if (reducedMotion || saveData || lowCores || isMobile) {
    return 'lite';
  }

  return 'aero';
}

export function getPerfMode(): PerfMode {
  if (activeMode !== null) {
    return activeMode;
  }

  const domMode = document.documentElement.dataset.perf;
  if (isValidPerfMode(domMode)) {
    activeMode = domMode;
    return activeMode;
  }

  activeMode = resolveInitialPerfMode();
  return activeMode;
}

export function syncPerfAttribute(): PerfMode {
  const mode = getPerfMode();
  if (document.documentElement.dataset.perf !== mode) {
    document.documentElement.dataset.perf = mode;
  }
  return mode;
}

export function syncPerfToggleButton(button?: HTMLButtonElement | null): void {
  const target =
    button !== undefined
      ? button
      : (document.getElementById('perf-toggle') as HTMLButtonElement | null);
  if (!(target instanceof HTMLButtonElement)) {
    return;
  }

  const mode = getPerfMode();
  const isLite = mode === 'lite';
  target.dataset.mode = mode;
  target.setAttribute('aria-pressed', isLite ? 'true' : 'false');
  target.setAttribute(
    'aria-label',
    isLite
      ? 'Switch from Lightweight Heisei Mode to Full 3D Aero Mode'
      : 'Switch from Full 3D Aero Mode to Lightweight Heisei Mode'
  );
  target.setAttribute('title', 'Toggle between Full 3D Aero and Lightweight Heisei Mode');
}

export function setPerfMode(mode: PerfMode, persist = true): PerfMode {
  const previous = activeMode ?? (isValidPerfMode(document.documentElement.dataset.perf) ? document.documentElement.dataset.perf : null);
  activeMode = mode;
  document.documentElement.dataset.perf = mode;

  if (persist) {
    writeStoredPerfMode(mode);
  }

  syncPerfToggleButton();

  if (previous !== mode) {
    window.dispatchEvent(
      new CustomEvent<PerfModeChangeDetail>(PERF_CHANGE_EVENT, {
        detail: { mode },
      })
    );
  }

  return mode;
}

export function togglePerfMode(): PerfMode {
  const next: PerfMode = getPerfMode() === 'aero' ? 'lite' : 'aero';
  return setPerfMode(next, true);
}
