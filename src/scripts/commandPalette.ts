import { gsap } from 'gsap';
import { getPerfMode, togglePerfMode } from './perfMode';
import { getThemeMode, toggleThemeMode } from './themeMode';
import {
  getCurrentWalkmanTrack,
  isWalkmanPlaying,
  switchWalkmanTrack,
  toggleWalkmanPlayback,
} from './walkmanPlayer';
import { isSfxEnabled, playSfx, toggleSfx } from './uiSfx';

const TURBO_ANIM_MS = 650;

let initialized = false;
let isOpen = false;
let selectedIndex = 0;
let lastFocusedEl: HTMLElement | null = null;
let toastTimer: number | null = null;
let turboTimer: number | null = null;
let clockInterval: number | null = null;
let parallaxRafId: number | null = null;
let pendingMx = 0;
let pendingMy = 0;
let activeMenuTl: gsap.core.Timeline | null = null;
let activeReadoutTween: gsap.core.Tween | null = null;
let resizeBound = false;

const wibFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function canAnimate(): boolean {
  return (
    getPerfMode() === 'aero' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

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

function getWedge(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-p3-wedge]');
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

function updateClock(): void {
  const clockEl = document.querySelector<HTMLElement>('[data-p3-clock]');
  if (!clockEl) {
    return;
  }
  clockEl.textContent = `${wibFormatter.format(new Date())} WIB`;
}

function startClock(): void {
  stopClock();
  updateClock();
  clockInterval = window.setInterval(updateClock, 1000);
}

function stopClock(): void {
  if (clockInterval !== null) {
    window.clearInterval(clockInterval);
    clockInterval = null;
  }
}

function triggerDiscTurbo(): void {
  const discBtn = document.querySelector<HTMLButtonElement>('[data-p3-disc-toggle]');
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

function syncDynamicLabels(): void {
  const playing = isWalkmanPlaying();
  const track = getCurrentWalkmanTrack();
  const isAero = getPerfMode() === 'aero';
  const isDark = getThemeMode() === 'dark';
  const sfxOn = isSfxEnabled();

  const walkmanLabel = document.querySelector<HTMLElement>('[data-cmd-walkman-label]');
  if (walkmanLabel) {
    walkmanLabel.textContent = playing
      ? `Pause ${track.title} (Walkman)`
      : `Play ${track.title} (Walkman)`;
  }

  const perfLabel = document.querySelector<HTMLElement>('[data-cmd-perf-label]');
  if (perfLabel) {
    perfLabel.textContent = isAero
      ? 'Switch to MODE: LITE (0 KB 3D)'
      : 'Switch to MODE: AERO (3D CD)';
  }

  const themeLabel = document.querySelector<HTMLElement>('[data-cmd-theme-label]');
  if (themeLabel) {
    themeLabel.textContent = isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme';
  }

  const themeJp = document.querySelector<HTMLElement>('[data-cmd-theme-jp]');
  if (themeJp) {
    themeJp.textContent = isDark ? '明色' : '暗黒';
  }

  const sfxSearchLabel = document.querySelector<HTMLElement>('[data-cmd-sfx-label]');
  if (sfxSearchLabel) {
    sfxSearchLabel.textContent = sfxOn ? 'Mute Tactile SFX' : 'Enable Tactile SFX';
  }

  // Persona 3 top-right status HUD
  const bgmTitle = document.querySelector<HTMLElement>('[data-p3-bgm-title]');
  if (bgmTitle) {
    bgmTitle.textContent = track.lcdTitle;
  }

  const bgmState = document.querySelector<HTMLElement>('[data-p3-bgm-state]');
  if (bgmState) {
    bgmState.textContent = playing ? 'PLAY' : 'STOP';
  }

  const bgmCard = document.querySelector<HTMLElement>('.p3-hud-walkman');
  if (bgmCard) {
    bgmCard.dataset.playing = playing ? 'true' : 'false';
  }

  const discBtn = document.querySelector<HTMLElement>('[data-p3-disc-toggle]');
  if (discBtn) {
    discBtn.dataset.playing = playing ? 'true' : 'false';
  }

  const discBadge = document.querySelector<HTMLElement>('[data-p3-disc-badge]');
  if (discBadge) {
    discBadge.textContent = playing ? 'DISC // SPIN' : 'DISC // IDLE';
  }

  const perfValue = document.querySelector<HTMLElement>('[data-p3-perf-value]');
  if (perfValue) {
    perfValue.textContent = isAero ? 'AERO · 3D' : 'LITE · 2D';
  }

  const perfBar = document.querySelector<HTMLElement>('[data-p3-perf-bar]');
  if (perfBar) {
    perfBar.style.transform = isAero ? 'scaleX(1)' : 'scaleX(0.45)';
    perfBar.classList.toggle('p3-bar-cyan', isAero);
    perfBar.classList.toggle('p3-bar-gold', !isAero);
  }

  const themeValue = document.querySelector<HTMLElement>('[data-p3-theme-value]');
  if (themeValue) {
    themeValue.textContent = isDark ? 'NIGHT · P3' : 'DAY · ICE';
  }

  const themeBar = document.querySelector<HTMLElement>('[data-p3-theme-bar]');
  if (themeBar) {
    themeBar.style.transform = isDark ? 'scaleX(0.92)' : 'scaleX(0.68)';
    themeBar.classList.toggle('p3-bar-cyan', isDark);
    themeBar.classList.toggle('p3-bar-gold', !isDark);
  }

  const sfxPill = document.querySelector<HTMLElement>('[data-p3-hud="sfx"]');
  if (sfxPill) {
    sfxPill.dataset.enabled = sfxOn ? 'true' : 'false';
  }

  const sfxLabel = document.querySelector<HTMLElement>('[data-p3-sfx-label]');
  if (sfxLabel) {
    sfxLabel.textContent = sfxOn ? 'SFX // ON' : 'SFX // OFF';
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
    dialog.style.setProperty('--p3-mx', '0');
    dialog.style.setProperty('--p3-my', '0');
  }
}

function flushParallax(): void {
  parallaxRafId = null;
  const dialog = getDialog();
  if (!dialog || !isOpen) {
    return;
  }
  dialog.style.setProperty('--p3-mx', pendingMx.toFixed(3));
  dialog.style.setProperty('--p3-my', pendingMy.toFixed(3));
}

function handleParallaxMove(event: PointerEvent): void {
  if (!isOpen || event.pointerType === 'touch') {
    return;
  }
  if (
    !canAnimate() ||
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

function moveWedgeTo(target: HTMLElement, immediate = false): void {
  const wedge = getWedge();
  if (!wedge) {
    return;
  }

  const rawRot = Number.parseFloat(target.dataset.p3Rot ?? '0') || 0;
  const rotDeg = window.innerWidth < 768 ? rawRot * 0.45 : rawRot;

  const padXLeft = 24;
  const padXRight = 34;
  const padY = 5;
  const cx = target.offsetLeft + target.offsetWidth * 0.5;
  const cy = target.offsetTop + target.offsetHeight * 0.5;
  const width = target.offsetWidth + padXLeft + padXRight;
  const height = target.offsetHeight + padY * 2;
  const left = cx - width * 0.5 + (padXRight - padXLeft) * 0.5;
  const top = cy - height * 0.5;

  if (immediate || !canAnimate()) {
    gsap.killTweensOf(wedge);
    gsap.set(wedge, {
      x: left,
      y: top,
      width,
      height,
      rotation: rotDeg,
      opacity: 1,
      scaleX: 1,
    });
    return;
  }

  gsap.to(wedge, {
    x: left,
    y: top,
    width,
    height,
    rotation: rotDeg,
    opacity: 1,
    scaleX: 1,
    duration: 0.28,
    ease: 'expo.out',
    overwrite: 'auto',
  });
}

function rotateOrbitalPointer(target: HTMLElement, immediate = false): void {
  const pointer = document.querySelector<HTMLElement>('[data-p3-orbital-pointer]');
  if (!pointer) {
    return;
  }
  const angle = Number.parseFloat(target.dataset.p3Angle ?? '0') || 0;
  if (immediate || !canAnimate()) {
    gsap.killTweensOf(pointer);
    gsap.set(pointer, { rotation: angle });
    return;
  }
  gsap.to(pointer, {
    rotation: angle,
    duration: 0.38,
    ease: 'expo.out',
    overwrite: 'auto',
  });
}

function updateCommandReadout(target: HTMLElement, animate: boolean): void {
  const descEl = document.getElementById('p3-command-desc');
  const jpEl = document.getElementById('p3-command-jp');
  const desc = target.dataset.p3Desc;
  const jp = target.dataset.p3Jp;

  if (descEl && desc) {
    descEl.textContent = desc;
  }
  if (jpEl && jp) {
    jpEl.textContent = jp;
  }

  if (animate && canAnimate() && descEl) {
    if (activeReadoutTween) {
      activeReadoutTween.kill();
      activeReadoutTween = null;
    }
    activeReadoutTween = gsap.fromTo(
      [descEl, jpEl].filter(Boolean),
      { x: 14, opacity: 0 },
      { x: 0, opacity: 1, duration: 0.22, ease: 'power2.out', overwrite: 'auto' }
    );
  }
}

function updateSelection(
  nextIdx: number,
  options?: { immediate?: boolean; sound?: boolean }
): void {
  const dialog = getDialog();
  if (!dialog) {
    return;
  }

  const allItems = dialog.querySelectorAll<HTMLElement>('[data-cmd-item]');
  for (const el of allItems) {
    el.classList.remove('is-selected');
    el.setAttribute('aria-selected', 'false');
    delete el.dataset.neighbor;
  }

  const items = getVisibleItems();
  if (items.length === 0) {
    selectedIndex = 0;
    return;
  }

  const prevIdx = selectedIndex;
  selectedIndex = ((nextIdx % items.length) + items.length) % items.length;
  const target = items[selectedIndex];
  if (!target) {
    return;
  }

  if (options?.sound && selectedIndex !== prevIdx) {
    playSfx('p3-hover');
  }

  target.classList.add('is-selected');
  target.setAttribute('aria-selected', 'true');

  if (isSearchModeActive()) {
    target.scrollIntoView({ block: 'nearest' });
    return;
  }

  const above = items[selectedIndex - 1];
  const below = items[selectedIndex + 1];
  if (above) {
    above.dataset.neighbor = 'above';
  }
  if (below) {
    below.dataset.neighbor = 'below';
  }

  moveWedgeTo(target, Boolean(options?.immediate));
  rotateOrbitalPointer(target, Boolean(options?.immediate));
  updateCommandReadout(target, !options?.immediate);
}

function handleResize(): void {
  if (!isOpen || isSearchModeActive()) {
    return;
  }
  const items = getVisibleItems();
  const active = items[selectedIndex];
  if (active) {
    moveWedgeTo(active, true);
  }
}

function syncSearchClearButton(query: string): void {
  const clearBtn = document.querySelector<HTMLButtonElement>('[data-p3-search-clear]');
  if (clearBtn) {
    clearBtn.hidden = query.trim().length === 0;
  }
}

function filterItems(queryRaw: string, immediate = false): void {
  const personaStage = getPersonaStage();
  const searchStage = getSearchStage();
  const footer = document.querySelector<HTMLElement>('.p3-command-footer');
  const query = queryRaw.trim().toLowerCase();

  syncSearchClearButton(queryRaw);

  if (query === '') {
    if (personaStage) {
      personaStage.hidden = false;
    }
    if (searchStage) {
      searchStage.hidden = true;
    }
    if (footer) {
      footer.dataset.mode = 'menu';
    }
    const emptyEl = document.getElementById('cmd-palette-empty');
    if (emptyEl) {
      emptyEl.hidden = true;
    }

    const items = getVisibleItems();
    const defaultIdx = items.findIndex((el) => el.dataset.p3Default === 'true');
    updateSelection(defaultIdx >= 0 ? defaultIdx : 0, { immediate, sound: false });
    if (!immediate) {
      window.requestAnimationFrame(() => {
        const current = getVisibleItems()[selectedIndex];
        if (current && !isSearchModeActive()) {
          moveWedgeTo(current, true);
        }
      });
    }
    return;
  }

  if (personaStage) {
    personaStage.hidden = true;
  }
  if (footer) {
    footer.dataset.mode = 'search';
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

  updateSelection(0, { immediate: true, sound: false });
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

  if (action === 'toggle-sfx') {
    const enabled = toggleSfx();
    showPaletteToast(enabled ? 'SFX // ENABLED' : 'SFX // MUTED');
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

function playOpenAnimation(dialog: HTMLElement): void {
  if (activeMenuTl) {
    activeMenuTl.kill();
    activeMenuTl = null;
  }

  if (!canAnimate()) {
    gsap.set(dialog, { opacity: 1 });
    return;
  }

  const bg = dialog.querySelector<HTMLElement>('.p3-bg-layer');
  const discStage = dialog.querySelector<HTMLElement>('.p3-disc-stage');
  const giantType = dialog.querySelector<HTMLElement>('.p3-giant-type');
  const topLeft = dialog.querySelector<HTMLElement>('.p3-top-left-stack');
  const menuLabels = Array.from(
    dialog.querySelectorAll<HTMLElement>('.p3-menu-item .p3-menu-label, .p3-menu-item .p3-item-idx')
  );
  const wedge = getWedge();
  const hudCards = Array.from(
    dialog.querySelectorAll<HTMLElement>('.p3-status-rail > *')
  );
  const footer = dialog.querySelector<HTMLElement>('.p3-command-footer');

  activeMenuTl = gsap.timeline({
    defaults: { overwrite: 'auto' },
    onComplete: () => {
      activeMenuTl = null;
    },
  });

  if (bg) {
    activeMenuTl.fromTo(
      bg,
      { opacity: 0 },
      { opacity: 1, duration: 0.24, ease: 'power2.out' },
      0
    );
  }
  if (giantType) {
    activeMenuTl.fromTo(
      giantType,
      { xPercent: -35, opacity: 0 },
      { xPercent: 0, opacity: 1, duration: 0.36, ease: 'power3.out' },
      0.02
    );
  }
  if (discStage) {
    activeMenuTl.fromTo(
      discStage,
      { xPercent: -24, scale: 0.82, rotation: -35, opacity: 0 },
      { xPercent: 0, scale: 1, rotation: 0, opacity: 1, duration: 0.44, ease: 'expo.out' },
      0.03
    );
  }
  if (topLeft) {
    activeMenuTl.fromTo(
      topLeft,
      { y: -16, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.3, ease: 'power3.out' },
      0.08
    );
  }
  if (menuLabels.length > 0) {
    activeMenuTl.fromTo(
      menuLabels,
      { x: -34, opacity: 0 },
      {
        x: 0,
        opacity: 1,
        duration: 0.32,
        stagger: 0.015,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
      0.06
    );
  }
  if (wedge) {
    activeMenuTl.fromTo(
      wedge,
      { scaleX: 0.2, opacity: 0 },
      { scaleX: 1, opacity: 1, duration: 0.28, ease: 'expo.out' },
      0.16
    );
  }
  if (hudCards.length > 0) {
    activeMenuTl.fromTo(
      hudCards,
      { x: 36, opacity: 0 },
      {
        x: 0,
        opacity: 1,
        duration: 0.32,
        stagger: 0.045,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
      0.08
    );
  }
  if (footer) {
    activeMenuTl.fromTo(
      footer,
      { y: 18, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.3, ease: 'power2.out' },
      0.14
    );
  }
}

export function openCommandPalette(): void {
  const dialog = getDialog();
  if (!dialog) {
    return;
  }

  if (activeMenuTl) {
    activeMenuTl.kill();
    activeMenuTl = null;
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
  gsap.set(dialog, { opacity: 1 });
  resetParallax();

  const drawer = document.getElementById('mobile-nav-drawer');
  const menuToggle = document.getElementById('mobile-menu-toggle');
  if (drawer) {
    drawer.hidden = true;
  }
  if (menuToggle instanceof HTMLButtonElement) {
    menuToggle.setAttribute('aria-expanded', 'false');
  }

  syncDynamicLabels();
  startClock();
  playSfx('p3-open');

  if (!resizeBound) {
    resizeBound = true;
    window.addEventListener('resize', handleResize, { passive: true });
  }

  const input = getInput();
  if (input) {
    input.value = '';
    filterItems('', true);
  } else {
    filterItems('', true);
  }

  window.requestAnimationFrame(() => {
    const active = getVisibleItems()[selectedIndex];
    if (active && !isSearchModeActive()) {
      moveWedgeTo(active, true);
    }
    playOpenAnimation(dialog);
  });
}

function finalizeClose(dialog: HTMLElement): void {
  if (activeMenuTl) {
    activeMenuTl.kill();
    activeMenuTl = null;
  }
  if (activeReadoutTween) {
    activeReadoutTween.kill();
    activeReadoutTween = null;
  }
  if (turboTimer !== null) {
    window.clearTimeout(turboTimer);
    turboTimer = null;
  }
  stopClock();
  if (resizeBound) {
    resizeBound = false;
    window.removeEventListener('resize', handleResize);
  }

  isOpen = false;
  dialog.classList.remove('is-closing');
  dialog.dataset.open = 'false';
  dialog.hidden = true;
  gsap.set(dialog, { clearProps: 'opacity' });
  document.documentElement.classList.remove('cmd-palette-lock');
  resetParallax();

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

  if (immediate || !canAnimate()) {
    finalizeClose(dialog);
    return;
  }

  if (dialog.classList.contains('is-closing')) {
    return;
  }

  if (activeMenuTl) {
    activeMenuTl.kill();
    activeMenuTl = null;
  }

  dialog.classList.add('is-closing');
  activeMenuTl = gsap.timeline({
    onComplete: () => finalizeClose(dialog),
  });
  activeMenuTl.to(dialog, {
    opacity: 0,
    duration: 0.18,
    ease: 'power2.in',
  });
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

    if (target.closest('[data-p3-disc-toggle]')) {
      event.preventDefault();
      triggerDiscTurbo();
      playSfx('dial');
      void toggleWalkmanPlayback().then(() => {
        syncDynamicLabels();
      });
      return;
    }

    if (target.closest('[data-p3-search-clear]')) {
      event.preventDefault();
      const input = getInput();
      if (input) {
        input.value = '';
        filterItems('');
        input.blur();
      }
      playSfx('ui-click');
      return;
    }

    if (target.closest('[data-p3-hud-next]')) {
      event.preventDefault();
      event.stopPropagation();
      playSfx('dial');
      void switchWalkmanTrack(1).then(() => {
        syncDynamicLabels();
      });
      return;
    }

    const hudBtn = target.closest<HTMLElement>('[data-p3-hud]');
    if (hudBtn) {
      event.preventDefault();
      const hud = hudBtn.dataset.p3Hud;
      if (hud === 'walkman') {
        playSfx('ui-click');
        void toggleWalkmanPlayback().then(() => {
          syncDynamicLabels();
        });
      } else if (hud === 'perf') {
        const next = togglePerfMode();
        playSfx('ui-click');
        showPaletteToast(`MODE SWITCHED // ${next.toUpperCase()}`);
        syncDynamicLabels();
      } else if (hud === 'theme') {
        const next = toggleThemeMode();
        playSfx('ui-click');
        showPaletteToast(
          next === 'dark' ? '☾ THEME // MIDNIGHT DARK' : '☀ THEME // ICE-SILVER LIGHT'
        );
        syncDynamicLabels();
      } else if (hud === 'sfx') {
        const enabled = toggleSfx();
        if (enabled) {
          playSfx('ui-click');
        }
        showPaletteToast(enabled ? 'SFX // ENABLED' : 'SFX // MUTED');
        syncDynamicLabels();
      }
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

    playSfx('p3-confirm');
    item.classList.add('is-triggered');

    const action = item.dataset.cmdAction;
    if (action) {
      event.preventDefault();
      closeCommandPalette();
      void runAction(action, item.dataset.cmdValue);
      return;
    }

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
        updateSelection(idx, { sound: true });
      }
    });
  });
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

  const input = getInput();
  const isTypingInInput = document.activeElement === input;

  if (event.key === '/' && !isTypingInInput) {
    event.preventDefault();
    input?.focus();
    return;
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    if (input && input.value.trim().length > 0) {
      input.value = '';
      filterItems('');
      input.blur();
      playSfx('ui-click');
      return;
    }
    closeCommandPalette();
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    updateSelection(selectedIndex + 1, { sound: true });
    return;
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    updateSelection(selectedIndex - 1, { sound: true });
    return;
  }

  if (event.key === 'Enter' && !(isTypingInInput && !isSearchModeActive())) {
    const visible = getVisibleItems();
    const activeItem = visible[selectedIndex];
    if (activeItem) {
      event.preventDefault();
      playSfx('p3-confirm');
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
