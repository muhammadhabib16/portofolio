import { getPerfMode, togglePerfMode } from './perfMode';
import { isWalkmanPlaying, toggleWalkmanPlayback } from './walkmanPlayer';

let initialized = false;
let isOpen = false;
let selectedIndex = 0;
let lastFocusedEl: HTMLElement | null = null;
let toastTimer: number | null = null;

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

function getVisibleItems(): HTMLElement[] {
  const dialog = getDialog();
  if (!dialog) {
    return [];
  }
  return Array.from(dialog.querySelectorAll<HTMLElement>('[data-cmd-item]')).filter(
    (item) => !item.hidden
  );
}

function syncDynamicLabels(): void {
  const walkmanLabel = document.querySelector<HTMLElement>('[data-cmd-walkman-label]');
  if (walkmanLabel) {
    walkmanLabel.textContent = isWalkmanPlaying()
      ? 'Pause Color Your Night (Walkman)'
      : 'Play Color Your Night (Walkman)';
  }

  const perfLabel = document.querySelector<HTMLElement>('[data-cmd-perf-label]');
  if (perfLabel) {
    perfLabel.textContent =
      getPerfMode() === 'aero'
        ? 'Switch to MODE: LITE (0 KB 3D)'
        : 'Switch to MODE: AERO (3D CD)';
  }
}

function updateSelection(nextIdx: number): void {
  const items = getVisibleItems();
  const dialog = getDialog();
  if (!dialog) {
    return;
  }
  const allItems = dialog.querySelectorAll<HTMLElement>('[data-cmd-item]');
  for (const el of allItems) {
    el.classList.remove('is-selected');
    el.setAttribute('aria-selected', 'false');
  }

  if (items.length === 0) {
    selectedIndex = 0;
    return;
  }

  selectedIndex = ((nextIdx % items.length) + items.length) % items.length;
  const target = items[selectedIndex];
  if (target) {
    target.classList.add('is-selected');
    target.setAttribute('aria-selected', 'true');
    target.scrollIntoView({ block: 'nearest' });
  }
}

function filterItems(queryRaw: string): void {
  const dialog = getDialog();
  if (!dialog) {
    return;
  }
  const query = queryRaw.trim().toLowerCase();
  const items = Array.from(dialog.querySelectorAll<HTMLElement>('[data-cmd-item]'));

  let visibleCount = 0;
  for (const item of items) {
    const haystack = (item.dataset.cmdKeywords ?? item.textContent ?? '').toLowerCase();
    const matches = query === '' || haystack.includes(query);
    item.hidden = !matches;
    if (matches) {
      visibleCount += 1;
    }
  }

  const groups = Array.from(dialog.querySelectorAll<HTMLElement>('[data-cmd-group]'));
  for (const group of groups) {
    const hasVisible = Array.from(group.querySelectorAll<HTMLElement>('[data-cmd-item]')).some(
      (item) => !item.hidden
    );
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

  if (!isOpen) {
    lastFocusedEl =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  isOpen = true;
  dialog.hidden = false;
  dialog.dataset.open = 'true';
  document.documentElement.classList.add('cmd-palette-lock');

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

export function closeCommandPalette(): void {
  const dialog = getDialog();
  if (!dialog || !isOpen) {
    return;
  }

  isOpen = false;
  dialog.dataset.open = 'false';
  dialog.hidden = true;
  document.documentElement.classList.remove('cmd-palette-lock');

  if (lastFocusedEl && lastFocusedEl.isConnected) {
    lastFocusedEl.focus();
  }
  lastFocusedEl = null;
}

function bindDialogInteractions(): void {
  const dialog = getDialog();
  if (!dialog || dialog.dataset.bound === 'true') {
    return;
  }
  dialog.dataset.bound = 'true';

  dialog.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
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

    const action = item.dataset.cmdAction;
    if (action) {
      event.preventDefault();
      closeCommandPalette();
      void runAction(action, item.dataset.cmdValue);
      return;
    }

    // Real <a> links proceed naturally so Astro <ClientRouter /> handles navigation
    if (item instanceof HTMLAnchorElement) {
      closeCommandPalette();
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

  if (event.key === 'Enter') {
    const visible = getVisibleItems();
    const activeItem = visible[selectedIndex];
    if (activeItem) {
      event.preventDefault();
      const action = activeItem.dataset.cmdAction;
      if (action) {
        closeCommandPalette();
        void runAction(action, activeItem.dataset.cmdValue);
      } else {
        closeCommandPalette();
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
    closeCommandPalette();
  });

  document.addEventListener('astro:page-load', () => {
    bindDialogInteractions();
    syncDynamicLabels();
  });
}
