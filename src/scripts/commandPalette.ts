import { getPerfMode, togglePerfMode } from './perfMode';
import { getThemeMode, toggleThemeMode } from './themeMode';
import { getCurrentWalkmanTrack, isWalkmanPlaying, toggleWalkmanPlayback } from './walkmanPlayer';

const CLOSE_ANIM_MS = 170;
const TURBO_ANIM_MS = 650;

let initialized = false;
let isOpen = false;
let selectedIndex = 0;
let lastFocusedEl: HTMLElement | null = null;
let toastTimer: number | null = null;
let closeTimer: number | null = null;
let turboTimer: number | null = null;
let parallaxRafId: number | null = null;
let pendingMx = 0;
let pendingMy = 0;

function showPaletteToast(message: string): void {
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
  }, 2400);
}

function getDialog(): HTMLElement | null {
  return document.getElementById('cmd-palette');
}

function getInput(): HTMLInputElement | null {
  const el = document.getElementById('cmd-palette-input');
  return el instanceof HTMLInputElement ? el : null;
}

function getPersonaStage(): HTMLElement | null {
  return document.getElementById('cmd-persona-stage');
}

function getSearchStage(): HTMLElement | null {
  return document.getElementById('cmd-search-stage');
}

function getDiscBtn(): HTMLButtonElement | null {
  const el = document.getElementById('p5-disc-btn');
  return el instanceof HTMLButtonElement ? el : null;
}

function isSearchModeActive(): boolean {
  const input = getInput();
  return (input?.value.trim() ?? '').length > 0;
}

function getVisibleItems(): HTMLElement[] {
  const container = isSearchModeActive() ? getSearchStage() : getPersonaStage();
  if (!container || container.hidden) {
    return [];
  }
  return Array.from(container.querySelectorAll<HTMLElement>('[data-cmd-item]')).filter(
    (item) => !item.hidden
  );
}

function syncDynamicLabels(): void {
  const playing = isWalkmanPlaying();
  const track = getCurrentWalkmanTrack();
  const isAero = getPerfMode() === 'aero';

  const walkmanLabel = document.querySelector<HTMLElement>('[data-cmd-walkman-label]');
  if (walkmanLabel) {
    walkmanLabel.textContent = playing
      ? `Pause ${track.title} (Walkman)`
      : `Play ${track.title} (Walkman)`;
  }

  const walkmanJp = document.querySelector<HTMLElement>('[data-cmd-walkman-jp]');
  if (walkmanJp) {
    walkmanJp.textContent = playing ? '音楽を停止する' : '音楽を再生する';
  }

  const perfLabel = document.querySelector<HTMLElement>('[data-cmd-perf-label]');
  if (perfLabel) {
    perfLabel.textContent = isAero
      ? 'Switch to MODE: LITE (0 KB 3D)'
      : 'Switch to MODE: AERO (3D CD)';
  }

  const perfJp = document.querySelector<HTMLElement>('[data-cmd-perf-jp]');
  if (perfJp) {
    perfJp.textContent = isAero ? '軽量モードへ' : '立体モードへ';
  }

  const isDark = getThemeMode() === 'dark';
  const themeLabel = document.querySelector<HTMLElement>('[data-cmd-theme-label]');
  if (themeLabel) {
    themeLabel.textContent = isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme';
  }

  const themeJp = document.querySelector<HTMLElement>('[data-cmd-theme-jp]');
  if (themeJp) {
    themeJp.textContent = isDark ? '明色' : '暗黒';
  }

  const discBtn = getDiscBtn();
  if (discBtn) {
    discBtn.dataset.playing = playing ? 'true' : 'false';
    discBtn.setAttribute(
      'aria-label',
      playing ? 'Spin disc and pause Walkman music' : 'Spin disc and play Walkman music'
    );
  }
}

function resetParallax(): void {
  if (parallaxRafId !== null) {
    window.cancelAnimationFrame(parallaxRafId);
    parallaxRafId = null;
  }
  pendingMx = 0;
  pendingMy = 0;
  const dialog = getDialog();
  if (dialog) {
    dialog.style.setProperty('--p5-mx', '0');
    dialog.style.setProperty('--p5-my', '0');
  }
}

function flushParallax(): void {
  parallaxRafId = null;
  const dialog = getDialog();
  if (!dialog || !isOpen) {
    return;
  }
  dialog.style.setProperty('--p5-mx', pendingMx.toFixed(3));
  dialog.style.setProperty('--p5-my', pendingMy.toFixed(3));
}

function handleParallaxMove(event: PointerEvent): void {
  if (!isOpen || event.pointerType === 'touch') {
    return;
  }
  if (
    getPerfMode() !== 'aero' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    !window.matchMedia('(hover: hover) and (pointer: fine)').matches
  ) {
    return;
  }
  const vw = Math.max(window.innerWidth, 1);
  const vh = Math.max(window.innerHeight, 1);
  pendingMx = Math.max(-1, Math.min(1, (event.clientX / vw) * 2 - 1));
  pendingMy = Math.max(-1, Math.min(1, (event.clientY / vh) * 2 - 1));
  if (parallaxRafId === null) {
    parallaxRafId = window.requestAnimationFrame(flushParallax);
  }
}

function triggerDiscTurbo(): void {
  const discBtn = getDiscBtn();
  if (!discBtn) {
    return;
  }
  if (turboTimer !== null) {
    window.clearTimeout(turboTimer);
    turboTimer = null;
  }
  discBtn.classList.remove('is-turbo');
  void discBtn.offsetWidth;
  discBtn.classList.add('is-turbo');
  turboTimer = window.setTimeout(() => {
    discBtn.classList.remove('is-turbo');
    turboTimer = null;
  }, TURBO_ANIM_MS);
}

function updateSelection(nextIdx: number): void {
  const dialog = getDialog();
  if (!dialog) {
    return;
  }

  const allItems = dialog.querySelectorAll<HTMLElement>('[data-cmd-item]');
  for (const el of allItems) {
    el.classList.remove('is-selected');
    el.setAttribute('aria-selected', 'false');
  }

  const items = getVisibleItems();
  if (items.length === 0) {
    selectedIndex = 0;
    return;
  }

  selectedIndex = ((nextIdx % items.length) + items.length) % items.length;
  const target = items[selectedIndex];
  if (!target) {
    return;
  }

  target.classList.add('is-selected');
  target.setAttribute('aria-selected', 'true');

  if (isSearchModeActive()) {
    target.scrollIntoView({ block: 'nearest' });
    return;
  }

  // Update dynamic target readout & subtle disc lean toward the active wing
  const readoutEl = document.getElementById('p5-target-readout');
  if (readoutEl) {
    const readout = target.dataset.cmdReadout;
    if (readout && readoutEl.textContent !== readout) {
      readoutEl.textContent = readout;
      readoutEl.classList.remove('is-popping');
      void readoutEl.offsetWidth;
      readoutEl.classList.add('is-popping');
    }
  }

  const personaStage = getPersonaStage();
  if (personaStage) {
    const wing = target.dataset.cmdWing;
    personaStage.dataset.activeWing = wing === 'left' || wing === 'right' ? wing : 'center';
  }
}

function filterItems(queryRaw: string): void {
  const personaStage = getPersonaStage();
  const searchStage = getSearchStage();
  const query = queryRaw.trim().toLowerCase();

  if (query === '') {
    if (personaStage) {
      personaStage.hidden = false;
    }
    if (searchStage) {
      searchStage.hidden = true;
    }
    const emptyEl = document.getElementById('cmd-palette-empty');
    if (emptyEl) {
      emptyEl.hidden = true;
    }
    // Pre-select the primary WORK blade on the right wing
    const items = getVisibleItems();
    const workIdx = items.findIndex((el) => el.classList.contains('p5-blade-persona'));
    updateSelection(workIdx >= 0 ? workIdx : 0);
    return;
  }

  if (personaStage) {
    personaStage.hidden = true;
  }
  if (!searchStage) {
    return;
  }
  searchStage.hidden = false;

  const items = Array.from(searchStage.querySelectorAll<HTMLElement>('[data-cmd-search-item]'));
  let visibleCount = 0;
  for (const item of items) {
    const haystack = (item.dataset.cmdKeywords ?? item.textContent ?? '').toLowerCase();
    const matches = haystack.includes(query);
    item.hidden = !matches;
    if (matches) {
      visibleCount += 1;
    }
  }

  const groups = Array.from(searchStage.querySelectorAll<HTMLElement>('[data-cmd-group]'));
  for (const group of groups) {
    const hasVisible = Array.from(
      group.querySelectorAll<HTMLElement>('[data-cmd-search-item]')
    ).some((item) => !item.hidden);
    group.hidden = !hasVisible;
  }

  const emptyEl = document.getElementById('cmd-palette-empty');
  if (emptyEl) {
    emptyEl.hidden = visibleCount > 0;
  }

  updateSelection(0);
}

async function runAction(action: string, emailValue?: string): Promise<void> {
  if (action === 'toggle-walkman') {
    await toggleWalkmanPlayback();
    syncDynamicLabels();
    return;
  }

  if (action === 'toggle-perf') {
    const next = togglePerfMode();
    showPaletteToast(`MODE SWITCHED // ${next.toUpperCase()}`);
    syncDynamicLabels();
    return;
  }

  if (action === 'toggle-theme') {
    const next = toggleThemeMode();
    showPaletteToast(
      next === 'dark' ? '☾ THEME // MIDNIGHT DARK' : '☀ THEME // ICE-SILVER LIGHT'
    );
    syncDynamicLabels();
    return;
  }

  if (action === 'copy-email') {
    if (emailValue && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(emailValue);
        showPaletteToast('EMAIL COPIED // コピー完了');
      } catch {
        showPaletteToast('PLEASE COPY MANUALLY');
      }
    } else {
      showPaletteToast('PLEASE COPY MANUALLY');
    }
    return;
  }

  if (action === 'open-resume') {
    window.open('/Muhammad%20Habib-resume.pdf', '_blank', 'noopener,noreferrer');
  }
}

export function openCommandPalette(): void {
  const dialog = getDialog();
  if (!dialog) {
    return;
  }

  if (closeTimer !== null) {
    window.clearTimeout(closeTimer);
    closeTimer = null;
  }

  if (!isOpen) {
    lastFocusedEl =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  isOpen = true;
  dialog.classList.remove('is-closing');
  dialog.hidden = false;
  dialog.dataset.open = 'true';
  document.documentElement.classList.add('cmd-palette-lock');
  resetParallax();

  // Close mobile drawer if open
  const drawer = document.getElementById('mobile-nav-drawer');
  const menuToggle = document.getElementById('mobile-menu-toggle');
  if (drawer) {
    drawer.hidden = true;
  }
  if (menuToggle instanceof HTMLButtonElement) {
    menuToggle.setAttribute('aria-expanded', 'false');
  }

  syncDynamicLabels();
  const input = getInput();
  if (input) {
    input.value = '';
    filterItems('');
    window.requestAnimationFrame(() => {
      input.focus();
    });
  }
}

function finalizeClose(dialog: HTMLElement): void {
  if (closeTimer !== null) {
    window.clearTimeout(closeTimer);
    closeTimer = null;
  }
  isOpen = false;
  dialog.classList.remove('is-closing');
  dialog.dataset.open = 'false';
  dialog.hidden = true;
  document.documentElement.classList.remove('cmd-palette-lock');
  resetParallax();

  // Clear transient trigger flashes
  const flashed = dialog.querySelectorAll<HTMLElement>('.is-triggered');
  for (const el of flashed) {
    el.classList.remove('is-triggered');
  }

  if (lastFocusedEl && lastFocusedEl.isConnected) {
    lastFocusedEl.focus();
  }
  lastFocusedEl = null;
}

export function closeCommandPalette(immediate = false): void {
  const dialog = getDialog();
  if (!dialog || !isOpen) {
    return;
  }

  const canAnimate =
    !immediate &&
    getPerfMode() === 'aero' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!canAnimate) {
    finalizeClose(dialog);
    return;
  }

  if (closeTimer !== null) {
    return;
  }
  dialog.classList.add('is-closing');
  closeTimer = window.setTimeout(() => {
    finalizeClose(dialog);
  }, CLOSE_ANIM_MS);
}

function bindDialogInteractions(): void {
  const dialog = getDialog();
  if (!dialog || dialog.dataset.bound === 'true') {
    return;
  }
  dialog.dataset.bound = 'true';

  dialog.addEventListener('pointermove', handleParallaxMove, { passive: true });

  dialog.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    if (target.closest('#p5-disc-btn')) {
      event.preventDefault();
      triggerDiscTurbo();
      void toggleWalkmanPlayback().then(() => {
        syncDynamicLabels();
      });
      return;
    }

    if (target.closest('[data-cmd-close]')) {
      closeCommandPalette();
      return;
    }

    const item = target.closest<HTMLElement>('[data-cmd-item]');
    if (!item) {
      return;
    }

    item.classList.add('is-triggered');

    const action = item.dataset.cmdAction;
    if (action) {
      event.preventDefault();
      closeCommandPalette();
      void runAction(action, item.dataset.cmdValue);
      return;
    }

    // Close immediately on route links so Astro <ClientRouter /> wipe takes over cleanly
    if (item instanceof HTMLAnchorElement) {
      closeCommandPalette(true);
    }
  });

  const input = getInput();
  if (input) {
    input.addEventListener('input', () => {
      filterItems(input.value);
    });
  }

  const items = Array.from(dialog.querySelectorAll<HTMLElement>('[data-cmd-item]'));
  items.forEach((item) => {
    item.addEventListener('pointerenter', () => {
      const visible = getVisibleItems();
      const idx = visible.indexOf(item);
      if (idx >= 0) {
        updateSelection(idx);
      }
    });
  });
}

function moveAcrossWing(direction: 'left' | 'right'): void {
  const items = getVisibleItems();
  if (items.length === 0) {
    return;
  }

  const current = items[selectedIndex];
  const currentWing = current?.dataset.cmdWing;
  const targetWing = direction === 'left' ? 'left' : 'right';

  if (currentWing !== targetWing) {
    const nextIdx = items.findIndex((el) => el.dataset.cmdWing === targetWing);
    if (nextIdx >= 0) {
      updateSelection(nextIdx);
      return;
    }
  }

  updateSelection(direction === 'left' ? selectedIndex - 1 : selectedIndex + 1);
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  const key = event.key.toLowerCase();

  if ((event.ctrlKey || event.metaKey) && key === 'k') {
    event.preventDefault();
    if (isOpen) {
      closeCommandPalette();
    } else {
      openCommandPalette();
    }
    return;
  }

  if (!isOpen) {
    return;
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    closeCommandPalette();
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    updateSelection(selectedIndex + 1);
    return;
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    updateSelection(selectedIndex - 1);
    return;
  }

  if (!isSearchModeActive() && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault();
    moveAcrossWing(event.key === 'ArrowLeft' ? 'left' : 'right');
    return;
  }

  if (event.key === 'Enter') {
    const visible = getVisibleItems();
    const activeItem = visible[selectedIndex];
    if (activeItem) {
      event.preventDefault();
      activeItem.classList.add('is-triggered');
      const action = activeItem.dataset.cmdAction;
      if (action) {
        closeCommandPalette();
        void runAction(action, activeItem.dataset.cmdValue);
      } else {
        closeCommandPalette(true);
        activeItem.click();
      }
    }
  }
}

function handleGlobalClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  if (target.closest('[data-open-cmd]')) {
    event.preventDefault();
    openCommandPalette();
  }
}

export function initCommandPalette(): void {
  bindDialogInteractions();

  if (initialized) {
    syncDynamicLabels();
    return;
  }
  initialized = true;

  document.addEventListener('keydown', handleGlobalKeydown);
  document.addEventListener('click', handleGlobalClick);

  document.addEventListener('astro:before-swap', () => {
    closeCommandPalette(true);
  });

  document.addEventListener('astro:page-load', () => {
    bindDialogInteractions();
    syncDynamicLabels();
  });
}
