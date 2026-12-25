import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  PERF_CHANGE_EVENT,
  getPerfMode,
  syncPerfAttribute,
  syncPerfToggleButton,
  togglePerfMode,
  type PerfModeChangeDetail,
} from './perfMode';
import {
  THEME_CHANGE_EVENT,
  getThemeMode,
  syncThemeAttribute,
  syncThemeToggleButtons,
  toggleThemeMode,
} from './themeMode';
import {
  WALKMAN_CHANGE_EVENT,
  WALKMAN_TRACKS,
  getCurrentWalkmanTrack,
  getCurrentWalkmanTrackIndex,
  isWalkmanPlaying,
  switchWalkmanTrack,
  toggleWalkmanPlayback,
} from './walkmanPlayer';
import { resetScrollState, scrollState, type RouteMode } from './scrollProxy';

gsap.registerPlugin(ScrollTrigger);
gsap.config({ force3D: true });
ScrollTrigger.config({ ignoreMobileResize: true });

declare global {
  interface Window {
    __habibIntroPlayed?: boolean;
  }
}

interface AstroBeforePreparationEvent extends Event {
  from: URL;
  to: URL;
  direction: 'forward' | 'back';
  loader: () => Promise<void>;
}

interface RouteBadgeInfo {
  kicker: string;
  title: string;
  jp: string;
}

const MAX_TILT_DEG = 4.0;
const MAX_MAGNETIC_PX = 4.5;
const MAX_VELOCITY_LAG_PX = 8;
const MAX_VELOCITY_SKEW_DEG = 1.6;
const ROUTE_WIPE_ENTER_WAIT_MS = 340;
const ROUTE_WIPE_LEAVE_CLEAN_MS = 540;

let lifecycleBound = false;
let toggleAbort: AbortController | null = null;
let themeToggleAbort: AbortController | null = null;
let widgetAbort: AbortController | null = null;
let toastTimerId: number | null = null;
let copyResetTimerId: number | null = null;
let routeWipeTimerId: number | null = null;
let isRouteTransitionActive = false;
let currentCleanup: (() => void) | null = null;

function teardownWidgets(): void {
  widgetAbort?.abort();
  widgetAbort = null;
  if (toastTimerId !== null) {
    window.clearTimeout(toastTimerId);
    toastTimerId = null;
  }
  if (copyResetTimerId !== null) {
    window.clearTimeout(copyResetTimerId);
    copyResetTimerId = null;
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function scrollToHorizontalWork(behavior: ScrollBehavior = 'smooth'): boolean {
  const runway = document.querySelector<HTMLElement>('[data-shot-work-runway]');
  if (!runway) {
    return false;
  }
  const rawProgress = runway.dataset.workAnchorProgress;
  if (!rawProgress) {
    return false;
  }
  const progress = Number.parseFloat(rawProgress);
  if (!Number.isFinite(progress)) {
    return false;
  }
  const runwayTop = runway.getBoundingClientRect().top + window.scrollY;
  const scrollable = Math.max(0, runway.offsetHeight - window.innerHeight);
  window.scrollTo({
    top: runwayTop + scrollable * gsap.utils.clamp(0, 1, progress),
    behavior,
  });
  return true;
}

function bindInteractiveWidgets(): void {
  teardownWidgets();
  widgetAbort = new AbortController();
  const { signal } = widgetAbort;

  const sheets = Array.from(document.querySelectorAll<HTMLElement>('[data-folder-sheet]'));
  const triggers = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-folder-trigger]'));
  const shoulders = Array.from(document.querySelectorAll<HTMLElement>('[data-folder-shoulder]'));

  const openFolder = (targetId: string, shouldFocus: boolean): void => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    for (const sheet of sheets) {
      const sheetId = sheet.dataset.folderSheet;
      const isMatch = sheetId === targetId;
      sheet.dataset.open = isMatch ? 'true' : 'false';

      const content = sheet.querySelector<HTMLElement>('[data-folder-content]');
      if (content) {
        const wasHidden = content.hidden;
        content.hidden = !isMatch;
        if (isMatch && wasHidden && getPerfMode() === 'aero' && !reduceMotion) {
          gsap.fromTo(
            content,
            { y: 14, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.34,
              ease: 'expo.out',
              clearProps: 'transform,opacity',
            }
          );
        }
      }
    }

    for (const trigger of triggers) {
      const isMatch = trigger.dataset.folderTrigger === targetId;
      trigger.setAttribute('aria-expanded', isMatch ? 'true' : 'false');
      if (isMatch && shouldFocus) {
        trigger.focus();
      }
    }
  };

  triggers.forEach((trigger, index) => {
    trigger.addEventListener(
      'click',
      (event) => {
        event.stopPropagation();
        const id = trigger.dataset.folderTrigger;
        if (id) {
          openFolder(id, false);
        }
      },
      { signal }
    );

    trigger.addEventListener(
      'keydown',
      (event: KeyboardEvent) => {
        if (triggers.length === 0) {
          return;
        }
        let nextIndex = -1;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
          nextIndex = (index + 1) % triggers.length;
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
          nextIndex = (index - 1 + triggers.length) % triggers.length;
        } else if (event.key === 'Home') {
          nextIndex = 0;
        } else if (event.key === 'End') {
          nextIndex = triggers.length - 1;
        }
        if (nextIndex >= 0) {
          event.preventDefault();
          const nextId = triggers[nextIndex]?.dataset.folderTrigger;
          if (nextId) {
            openFolder(nextId, true);
          }
        }
      },
      { signal }
    );
  });

  for (const shoulder of shoulders) {
    shoulder.addEventListener(
      'click',
      () => {
        const id = shoulder.dataset.folderShoulder;
        if (id) {
          openFolder(id, false);
        }
      },
      { signal }
    );
  }

  const copyButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-copy-email]'));
  const toastEl = document.getElementById('persona-toast');
  const toastTextEl = toastEl?.querySelector<HTMLElement>('[data-toast-text]');

  const showToast = (message: string): void => {
    if (!toastEl) {
      return;
    }
    if (toastTextEl) {
      toastTextEl.textContent = message;
    }
    toastEl.classList.add('is-visible');
    if (toastTimerId !== null) {
      window.clearTimeout(toastTimerId);
    }
    toastTimerId = window.setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimerId = null;
    }, 2400);
  };

  for (const btn of copyButtons) {
    btn.addEventListener(
      'click',
      async () => {
        const email = btn.dataset.copyEmail;
        if (!email) {
          return;
        }
        const ok = await copyTextSafe(email);
        const labelEl = btn.querySelector<HTMLElement>('[data-copy-label]');
        if (labelEl) {
          labelEl.textContent = ok ? 'COPIED ✓' : 'COPY FAILED';
        }
        showToast(ok ? 'EMAIL COPIED // コピー完了' : 'PLEASE COPY MANUALLY');

        if (copyResetTimerId !== null) {
          window.clearTimeout(copyResetTimerId);
        }
        copyResetTimerId = window.setTimeout(() => {
          if (labelEl) {
            labelEl.textContent = 'COPY EMAIL';
          }
          copyResetTimerId = null;
        }, 2000);
      },
      { signal }
    );
  }

  const menuToggle = document.getElementById('mobile-menu-toggle');
  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  if (menuToggle instanceof HTMLButtonElement && mobileDrawer) {
    const closeDrawer = (): void => {
      mobileDrawer.hidden = true;
      menuToggle.setAttribute('aria-expanded', 'false');
    };

    menuToggle.addEventListener(
      'click',
      (event) => {
        event.stopPropagation();
        const willOpen = mobileDrawer.hidden;
        mobileDrawer.hidden = !willOpen;
        menuToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      },
      { signal }
    );

    mobileDrawer.addEventListener(
      'click',
      (event) => {
        const target = event.target;
        if (target instanceof Element && target.closest('[data-mobile-nav-link]')) {
          closeDrawer();
        }
      },
      { signal }
    );

    document.addEventListener(
      'click',
      (event) => {
        if (mobileDrawer.hidden) {
          return;
        }
        const target = event.target;
        if (
          target instanceof Node &&
          !mobileDrawer.contains(target) &&
          !menuToggle.contains(target)
        ) {
          closeDrawer();
        }
      },
      { signal }
    );

    document.addEventListener(
      'keydown',
      (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !mobileDrawer.hidden) {
          closeDrawer();
          menuToggle.focus();
        }
      },
      { signal }
    );
  }

  const shotSection = document.getElementById('shot-transition');
  if (shotSection) {
    const gunBtn = shotSection.querySelector<HTMLElement>('[data-shot-gun]');
    const fireBtn = shotSection.querySelector<HTMLElement>('[data-shot-fire-btn]');
    const flashEl = shotSection.querySelector<SVGElement>('[data-shot-flash]');
    const sfxEl = shotSection.querySelector<HTMLElement>('[data-shot-sfx]');
    const waveYellow = shotSection.querySelector<SVGElement>('[data-shot-wave="yellow"]');
    const waveCyan = shotSection.querySelector<SVGElement>('[data-shot-wave="cyan"]');
    const waveIndigo = shotSection.querySelector<SVGElement>('[data-shot-wave="indigo"]');
    const runwayEl = shotSection.closest<HTMLElement>('[data-shot-work-runway]');
    const unifiedFlash = runwayEl?.querySelector<HTMLElement>('[data-shot-unified-flash]') ?? null;
    const revealIndigo = runwayEl?.querySelector<SVGElement>('[data-shot-reveal="indigo"]') ?? null;
    const revealCyan = runwayEl?.querySelector<SVGElement>('[data-shot-reveal="cyan"]') ?? null;
    const revealYellow = runwayEl?.querySelector<SVGElement>('[data-shot-reveal="yellow"]') ?? null;

    const playFireBurst = (): void => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (getPerfMode() !== 'aero' || reduced) {
        return;
      }

      const isDesktopHoriz = Boolean(runwayEl?.dataset.workAnchorProgress);

      if (gunBtn) {
        gsap.fromTo(
          gunBtn,
          { x: 0, y: 0, rotation: 0 },
          {
            delay: 0.08,
            keyframes: isDesktopHoriz
              ? [
                  { x: -36, rotation: -4.5, duration: 0.22, ease: 'power3.out' },
                  { x: 6, rotation: 1, duration: 0.32, ease: 'power2.inOut' },
                  { x: 0, rotation: 0, duration: 0.6, ease: 'power3.out' },
                ]
              : [
                  { x: -26, rotation: -4.5, duration: 0.22, ease: 'power3.out' },
                  { x: 5, rotation: 1, duration: 0.32, ease: 'power2.inOut' },
                  { x: 0, rotation: 0, duration: 0.56, ease: 'power3.out' },
                ],
            overwrite: 'auto',
          }
        );
      }

      if (isDesktopHoriz && unifiedFlash) {
        gsap.fromTo(
          unifiedFlash,
          { scale: 0.08, opacity: 0, rotation: -14 },
          {
            delay: 0.08,
            keyframes: [
              { scale: 1.34, opacity: 1, rotation: 6, duration: 0.24, ease: 'power3.out' },
              { scale: 0.9, opacity: 0.94, rotation: 0, duration: 0.68, ease: 'power2.out' },
            ],
            overwrite: 'auto',
          }
        );
        const revealLayers: readonly { el: SVGElement | null; delay: number; dur: number }[] = [
          { el: revealIndigo, delay: 0.08, dur: 1.35 },
          { el: revealCyan, delay: 0.22, dur: 1.45 },
          { el: revealYellow, delay: 0.36, dur: 1.55 },
        ];
        for (const layer of revealLayers) {
          if (!layer.el) {
            continue;
          }
          gsap.fromTo(
            layer.el,
            { x: -4400 },
            {
              x: 0,
              delay: layer.delay,
              duration: layer.dur,
              ease: 'power3.out',
              overwrite: 'auto',
            }
          );
        }
      } else {
        if (flashEl) {
          gsap.fromTo(
            flashEl,
            { scale: 0.12, opacity: 0, svgOrigin: '520 340' },
            {
              delay: 0.08,
              keyframes: [
                { scale: 1.28, opacity: 1, duration: 0.24, ease: 'power3.out' },
                { scale: 0.9, opacity: 0.92, duration: 0.64, ease: 'power2.out' },
              ],
              overwrite: 'auto',
            }
          );
        }

        if (waveIndigo) {
          gsap.fromTo(
            waveIndigo,
            { scaleX: 0.14, scaleY: 0.08, opacity: 0.2, svgOrigin: '520 340' },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              delay: 0.08,
              duration: 1.15,
              ease: 'power3.out',
              overwrite: 'auto',
            }
          );
        }

        const burstWaves: readonly { el: SVGElement | null; delay: number; dur: number }[] = [
          { el: waveCyan, delay: 0.22, dur: 1.25 },
          { el: waveYellow, delay: 0.36, dur: 1.35 },
        ];
        for (const w of burstWaves) {
          if (!w.el) {
            continue;
          }
          gsap.fromTo(
            w.el,
            { scaleX: 0.08, scaleY: 0.05, opacity: 0.2, svgOrigin: '520 340' },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              delay: w.delay,
              duration: w.dur,
              ease: 'power3.out',
              overwrite: 'auto',
            }
          );
        }
      }

      if (sfxEl) {
        gsap.fromTo(
          sfxEl,
          { scale: 0.56, rotation: -14, opacity: 0.15 },
          {
            scale: 1,
            rotation: -4,
            opacity: 1,
            delay: 0.1,
            duration: 0.74,
            ease: 'back.out(1.65)',
            overwrite: 'auto',
          }
        );
      }

      gsap.fromTo(
        scrollState,
        { spinBoost: 1.5 },
        { spinBoost: 0, delay: 0.08, duration: 1.8, ease: 'power2.out', overwrite: 'auto' }
      );
    };

    if (gunBtn) {
      gunBtn.addEventListener('click', playFireBurst, { signal });
    }
    if (fireBtn) {
      fireBtn.addEventListener('click', playFireBurst, { signal });
    }
  }

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const anchor = target.closest<HTMLAnchorElement>('a[href="#work"], a[href="/#work"]');
      if (!anchor) {
        return;
      }
      const isHomePath = window.location.pathname === '/' || window.location.pathname === '';
      if (anchor.getAttribute('href') === '/#work' && !isHomePath) {
        return;
      }
      if (scrollToHorizontalWork('smooth')) {
        event.preventDefault();
        window.history.replaceState(null, '', '#work');
      }
    },
    { signal }
  );

  const diceSection = document.getElementById('dice-transition');
  if (diceSection) {
    const handBtn = diceSection.querySelector<HTMLElement>('[data-dice-hand]');
    const rollBtn = diceSection.querySelector<HTMLElement>('[data-dice-roll-btn]');
    const burstEl = diceSection.querySelector<SVGElement>('[data-dice-burst]');
    const bandIndigo = diceSection.querySelector<SVGElement>('[data-dice-bg-band="indigo"]');
    const bandCyan = diceSection.querySelector<SVGElement>('[data-dice-bg-band="cyan"]');
    const bandHalftone = diceSection.querySelector<SVGElement>('[data-dice-bg-band="halftone"]');
    const sfxEl = diceSection.querySelector<HTMLElement>('[data-dice-sfx]');
    const scoreEl = diceSection.querySelector<HTMLElement>('[data-dice-score]');
    const diceItems = Array.from(diceSection.querySelectorAll<HTMLElement>('[data-dice-item]'));

    const playDiceRoll = (): void => {
      if (scoreEl) {
        const d1 = String(1 + Math.floor(Math.random() * 6)).padStart(2, '0');
        const d2 = String(1 + Math.floor(Math.random() * 6)).padStart(2, '0');
        scoreEl.textContent = `ROLL // ${d1} + ${d2}`;
      }

      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (getPerfMode() !== 'aero' || reduced) {
        return;
      }

      const bgBands: readonly { el: SVGElement | null; origin: string; delay: number; dur: number }[] = [
        { el: bandIndigo, origin: '0 260', delay: 0, dur: 0.95 },
        { el: bandCyan, origin: '140 240', delay: 0.1, dur: 1.02 },
        { el: bandHalftone, origin: '240 230', delay: 0.2, dur: 0.96 },
      ];
      for (const band of bgBands) {
        if (!band.el) {
          continue;
        }
        gsap.fromTo(
          band.el,
          { scaleX: 0.16, opacity: 0.2, svgOrigin: band.origin },
          {
            scaleX: 1,
            opacity: 1,
            delay: band.delay,
            duration: band.dur,
            ease: 'power3.out',
            overwrite: 'auto',
          }
        );
      }

      if (handBtn) {
        gsap.fromTo(
          handBtn,
          { x: 0, y: 0, rotation: 0 },
          {
            keyframes: [
              { x: -18, y: 8, rotation: -7, duration: 0.18, ease: 'power2.in' },
              { x: 14, y: -4, rotation: 9, duration: 0.24, ease: 'power3.out' },
              { x: 0, y: 0, rotation: 0, duration: 0.48, ease: 'expo.out' },
            ],
            overwrite: 'auto',
          }
        );
      }

      if (burstEl) {
        gsap.fromTo(
          burstEl,
          { scale: 0.45, opacity: 0.35, svgOrigin: '180 210' },
          { scale: 1, opacity: 1, duration: 0.82, ease: 'back.out(1.35)', overwrite: 'auto' }
        );
      }

      diceItems.forEach((die, idx) => {
        const startX = -(120 + idx * 95);
        const startY = 85 - idx * 14;
        const spin = (idx % 2 === 0 ? 1 : -1) * (240 + Math.floor(Math.random() * 160));
        const endRot = (Math.random() - 0.5) * 26;
        gsap.fromTo(
          die,
          { x: startX, y: startY, rotation: spin, scale: 0.34, opacity: 0.25 },
          {
            x: 0,
            y: 0,
            rotation: endRot,
            scale: 1,
            opacity: 1,
            delay: idx * 0.11,
            duration: 1.15,
            ease: 'back.out(1.2)',
            overwrite: 'auto',
          }
        );
      });

      if (sfxEl) {
        gsap.fromTo(
          sfxEl,
          { scale: 0.62, rotation: 14, opacity: 0.2 },
          {
            scale: 1,
            rotation: 4,
            opacity: 1,
            duration: 0.62,
            ease: 'back.out(1.6)',
            overwrite: 'auto',
          }
        );
      }

      gsap.fromTo(
        scrollState,
        { spinBoost: 1.45 },
        { spinBoost: 0, duration: 1.35, ease: 'power3.out', overwrite: 'auto' }
      );
    };

    if (handBtn) {
      handBtn.addEventListener('click', playDiceRoll, { signal });
    }
    if (rollBtn) {
      rollBtn.addEventListener('click', playDiceRoll, { signal });
    }
  }

  const heroDeck = document.querySelector<HTMLElement>('[data-hero-photo-deck]');
  if (heroDeck) {
    const cards = Array.from(heroDeck.querySelectorAll<HTMLButtonElement>('[data-photo-card]'));
    const counterEl = heroDeck.querySelector<HTMLElement>('[data-hero-deck-counter]');
    const flipBtn = heroDeck.querySelector<HTMLButtonElement>('[data-hero-deck-flip]');
    const flipAllBtn = heroDeck.querySelector<HTMLButtonElement>('[data-hero-deck-flip-all]');
    const nextBtn = heroDeck.querySelector<HTMLButtonElement>('[data-hero-deck-next]');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const canMotion = (): boolean =>
      getPerfMode() === 'aero' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let activeIdx = 0;
    const flippedStates = cards.map(() => false);

    const resetBodyTilt = (card: HTMLButtonElement): void => {
      const tilt = card.querySelector<HTMLElement>('[data-poker-tilt]');
      if (!tilt) {
        return;
      }
      tilt.style.removeProperty('--card-rx');
      tilt.style.removeProperty('--card-ry');
      tilt.style.removeProperty('--card-mx');
      tilt.style.removeProperty('--card-my');
    };

    const syncCounterAndFlipUI = (stagger = false): void => {
      cards.forEach((card, cardIdx) => {
        if (stagger && canMotion()) {
          const slot = card.dataset.slot;
          const delayMs = slot === 'left' ? '0ms' : slot === 'front' ? '85ms' : '170ms';
          card.style.setProperty('--flip-delay', delayMs);
        } else {
          card.style.removeProperty('--flip-delay');
        }
        card.dataset.flipped = flippedStates[cardIdx] ? 'true' : 'false';
      });

      if (flipBtn) {
        flipBtn.setAttribute('aria-pressed', flippedStates[activeIdx] ? 'true' : 'false');
      }

      if (flipAllBtn) {
        flipAllBtn.setAttribute(
          'aria-pressed',
          flippedStates.length > 0 && flippedStates.every(Boolean) ? 'true' : 'false'
        );
      }

      const activeCard = cards[activeIdx];
      if (counterEl && activeCard) {
        const suit = activeCard.dataset.photoSuit ?? '';
        const swiss = activeCard.dataset.photoSwiss ?? '';
        const caption = activeCard.dataset.photoCaption ?? '';
        const artTitle = activeCard.dataset.photoArt ?? '';
        counterEl.textContent = flippedStates[activeIdx]
          ? `${suit} ${swiss} · ART // ${artTitle}`
          : `${suit} ${swiss} · ${caption}`;
      }
    };

    const toggleFrontFlip = (): void => {
      flippedStates[activeIdx] = !flippedStates[activeIdx];
      syncCounterAndFlipUI(false);
      if (canMotion()) {
        gsap.fromTo(
          scrollState,
          { spinBoost: flippedStates[activeIdx] ? 0.85 : -0.85 },
          { spinBoost: 0, duration: 0.68, ease: 'power3.out', overwrite: 'auto' }
        );
      }
    };

    const toggleAllFlip = (): void => {
      const nextAll = !flippedStates.every(Boolean);
      for (let i = 0; i < flippedStates.length; i += 1) {
        flippedStates[i] = nextAll;
      }
      syncCounterAndFlipUI(true);
      if (canMotion()) {
        gsap.fromTo(
          scrollState,
          { spinBoost: nextAll ? 1.05 : -1.05 },
          { spinBoost: 0, duration: 0.78, ease: 'power3.out', overwrite: 'auto' }
        );
      }
    };

    const renderDeck = (idx: number, pulse = false): void => {
      const total = cards.length;
      if (total === 0) {
        return;
      }
      activeIdx = ((idx % total) + total) % total;
      const rightIdx = (activeIdx + 1) % total;

      cards.forEach((card, cardIdx) => {
        const slot =
          cardIdx === activeIdx ? 'front' : cardIdx === rightIdx ? 'right' : 'left';
        card.dataset.slot = slot;
        card.setAttribute('aria-pressed', slot === 'front' ? 'true' : 'false');
        if (slot !== 'front') {
          resetBodyTilt(card);
        }
      });

      syncCounterAndFlipUI(false);

      if (pulse && canMotion()) {
        gsap.fromTo(
          scrollState,
          { spinBoost: 0.72 },
          { spinBoost: 0, duration: 0.65, ease: 'power3.out', overwrite: 'auto' }
        );
      }
    };

    cards.forEach((card, idx) => {
      card.addEventListener(
        'click',
        () => {
          if (idx === activeIdx) {
            toggleFrontFlip();
          } else {
            renderDeck(idx, true);
          }
        },
        { signal }
      );

      if (finePointer) {
        const tilt = card.querySelector<HTMLElement>('[data-poker-tilt]');
        card.addEventListener(
          'pointermove',
          (event: PointerEvent) => {
            if (!tilt || !canMotion() || card.dataset.slot !== 'front') {
              return;
            }
            const rect = tilt.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) {
              return;
            }
            const relX = gsap.utils.clamp(0, 1, (event.clientX - rect.left) / rect.width);
            const relY = gsap.utils.clamp(0, 1, (event.clientY - rect.top) / rect.height);
            const ry = (relX - 0.5) * 9;
            const rx = (0.5 - relY) * 9;
            tilt.style.setProperty('--card-mx', `${(relX * 100).toFixed(1)}%`);
            tilt.style.setProperty('--card-my', `${(relY * 100).toFixed(1)}%`);
            tilt.style.setProperty('--card-rx', `${rx.toFixed(2)}deg`);
            tilt.style.setProperty('--card-ry', `${ry.toFixed(2)}deg`);
          },
          { signal, passive: true }
        );

        card.addEventListener(
          'pointerleave',
          () => {
            resetBodyTilt(card);
          },
          { signal, passive: true }
        );
      }
    });

    if (flipBtn) {
      flipBtn.addEventListener('click', toggleFrontFlip, { signal });
    }

    if (flipAllBtn) {
      flipAllBtn.addEventListener('click', toggleAllFlip, { signal });
    }

    if (nextBtn) {
      nextBtn.addEventListener(
        'click',
        () => {
          renderDeck(activeIdx + 1, true);
        },
        { signal }
      );
    }

    renderDeck(0, false);
  }

  const tvRunway = document.querySelector<HTMLElement>('[data-hero-tv-runway]');
  if (tvRunway) {
    const expandBtn = tvRunway.querySelector<HTMLElement>('[data-tv-expand-btn]');
    const osdEl = tvRunway.querySelector<HTMLElement>('[data-tv-osd]');
    const crtFxEl = tvRunway.querySelector<HTMLElement>('[data-tv-crt-fx]');

    const chDial = tvRunway.querySelector<HTMLButtonElement>('[data-tv-dial="channel"]');
    const chTrigger = tvRunway.querySelector<HTMLButtonElement>('[data-tv-dial-trigger="channel"]');
    const chTag = tvRunway.querySelector<HTMLElement>('[data-tv-ch-tag]');
    const chScreen = tvRunway.querySelector<HTMLElement>('[data-tv-channel-screen]');
    const chCard = chScreen?.querySelector<HTMLElement>('.hero-tv-ch-card') ?? null;
    const chKicker = tvRunway.querySelector<HTMLElement>('[data-tv-ch-kicker]');
    const chTitle = tvRunway.querySelector<HTMLElement>('[data-tv-ch-title]');
    const chDesc = tvRunway.querySelector<HTMLElement>('[data-tv-ch-desc]');
    const chTagsWrap = tvRunway.querySelector<HTMLElement>('[data-tv-ch-tags]');
    const chSignal = tvRunway.querySelector<HTMLElement>('[data-tv-ch-signal]');
    const staticEl = tvRunway.querySelector<HTMLElement>('[data-tv-static]');
    const chJumpBtn = tvRunway.querySelector<HTMLButtonElement>('[data-tv-ch-jump]');
    const chResetBtn = tvRunway.querySelector<HTMLButtonElement>('[data-tv-ch-reset]');

    const audioDial = tvRunway.querySelector<HTMLButtonElement>('[data-tv-dial="audio"]');
    const audioTrigger = tvRunway.querySelector<HTMLButtonElement>('[data-tv-dial-trigger="audio"]');
    const audioTag = tvRunway.querySelector<HTMLElement>('[data-tv-audio-tag]');
    const audioOsd = tvRunway.querySelector<HTMLElement>('[data-tv-audio-osd]');
    const audioLabel = tvRunway.querySelector<HTMLElement>('[data-tv-audio-label]');

    const themeDial = tvRunway.querySelector<HTMLButtonElement>('[data-tv-dial="theme"]');
    const themeTrigger = tvRunway.querySelector<HTMLButtonElement>('[data-tv-dial-trigger="theme"]');
    const themeTag = tvRunway.querySelector<HTMLElement>('[data-tv-theme-tag]');

    const jumpToHeroExpanded = (): void => {
      const runwayTop = tvRunway.getBoundingClientRect().top + window.scrollY;
      const targetY =
        runwayTop + Math.max(0, tvRunway.offsetHeight - window.innerHeight) * 0.85;
      window.scrollTo({ top: targetY, behavior: 'smooth' });
      gsap.fromTo(
        scrollState,
        { spinBoost: 1.1 },
        { spinBoost: 0, duration: 0.75, ease: 'power3.out', overwrite: 'auto' }
      );
    };

    const jumpToSection = (targetId: string): void => {
      if (targetId === 'hero') {
        jumpToHeroExpanded();
        return;
      }
      if (targetId === 'work' && scrollToHorizontalWork('smooth')) {
        return;
      }
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        const y = Math.max(0, targetEl.getBoundingClientRect().top + window.scrollY - 76);
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
    };

    if (expandBtn) {
      expandBtn.addEventListener('click', jumpToHeroExpanded, { signal });
    }

    const channels = [
      {
        code: 'CH 01',
        tag: 'CH 01 // HERO',
        osd: 'CH 01 // HABIBDEV',
        kicker: 'CH 01 // 序章',
        title: 'HERO BROADCAST',
        desc: 'Live portfolio overview & interactive poker deck.',
        tags: ['HERO', 'PROFILE', 'RESUME'],
        targetId: 'hero',
      },
      {
        code: 'CH 02',
        tag: 'CH 02 // WORK',
        osd: 'CH 02 // WORK',
        kicker: 'CH 02 // 制作実績',
        title: 'SELECTED WORK',
        desc: 'Shipped full-stack, mobile offline-first & AI systems.',
        tags: ['SIAGAPADANG', 'EVA', 'FACULTYWARE'],
        targetId: 'work',
      },
      {
        code: 'CH 03',
        tag: 'CH 03 // STACK',
        osd: 'CH 03 // STACK',
        kicker: 'CH 03 // 技術構成',
        title: 'TECHNICAL STACK',
        desc: 'Languages, frameworks, databases & systems tooling.',
        tags: ['TYPESCRIPT', 'RUST · TAURI', 'KOTLIN'],
        targetId: 'stack',
      },
      {
        code: 'CH 04',
        tag: 'CH 04 // LAB',
        osd: 'CH 04 // LAB',
        kicker: 'CH 04 // 研究実績',
        title: 'HONORS & LAB',
        desc: 'Laboratory of Systems Development UNAND & awards.',
        tags: ['LSD UNAND', 'GEMASTIK', 'RESEARCH'],
        targetId: 'highlights',
      },
      {
        code: 'CH 05',
        tag: 'CH 05 // LOG',
        osd: 'CH 05 // LOG',
        kicker: 'CH 05 // 経歴記録',
        title: 'EXPERIENCE LOG',
        desc: 'Academic journey, lab leadership & engineering milestones.',
        tags: ['UNAND', 'FULL-STACK', '2024–2026'],
        targetId: 'log',
      },
      {
        code: 'CH 06',
        tag: 'CH 06 // CONNECT',
        osd: 'CH 06 // CONNECT',
        kicker: 'CH 06 // 連絡窓口',
        title: 'NOTES & CONNECT',
        desc: 'Engineering essays, GitHub, email & direct channels.',
        tags: ['NOTES', 'GITHUB', 'CONTACT'],
        targetId: 'connect',
      },
    ] as const;

    let channelIdx = 0;
    let chAngle = 0;
    let audioAngle = 0;
    let themeAngle = 0;
    let flickerTimer: number | null = null;
    let audioOsdTimer: number | null = null;
    let osdRestoreTimer: number | null = null;
    let chSwapTimer: number | null = null;
    let staticTimer: number | null = null;
    let lockTimer: number | null = null;
    const dialTimers = new Map<HTMLButtonElement, number>();

    signal.addEventListener('abort', () => {
      if (flickerTimer !== null) {
        window.clearTimeout(flickerTimer);
        flickerTimer = null;
      }
      if (audioOsdTimer !== null) {
        window.clearTimeout(audioOsdTimer);
        audioOsdTimer = null;
      }
      if (osdRestoreTimer !== null) {
        window.clearTimeout(osdRestoreTimer);
        osdRestoreTimer = null;
      }
      if (chSwapTimer !== null) {
        window.clearTimeout(chSwapTimer);
        chSwapTimer = null;
      }
      if (staticTimer !== null) {
        window.clearTimeout(staticTimer);
        staticTimer = null;
      }
      if (lockTimer !== null) {
        window.clearTimeout(lockTimer);
        lockTimer = null;
      }
      dialTimers.forEach((timerId) => window.clearTimeout(timerId));
      dialTimers.clear();
    });

    const triggerCrtFlicker = (): void => {
      if (!crtFxEl) {
        return;
      }
      crtFxEl.classList.remove('is-flickering');
      void crtFxEl.offsetWidth;
      crtFxEl.classList.add('is-flickering');
      if (flickerTimer !== null) {
        window.clearTimeout(flickerTimer);
      }
      flickerTimer = window.setTimeout(() => {
        crtFxEl.classList.remove('is-flickering');
        flickerTimer = null;
      }, 240);
    };

    const flashOsd = (message: string): void => {
      if (!osdEl) {
        return;
      }
      osdEl.textContent = message;
      if (osdRestoreTimer !== null) {
        window.clearTimeout(osdRestoreTimer);
      }
      osdRestoreTimer = window.setTimeout(() => {
        const active = channels[channelIdx];
        if (osdEl && active) {
          osdEl.textContent = active.osd;
        }
        osdRestoreTimer = null;
      }, 1400);
    };

    const rotateDial = (dialEl: HTMLButtonElement | null, angle: number): void => {
      if (!dialEl) {
        return;
      }
      dialEl.style.setProperty('--dial-angle', `${angle}deg`);
      dialEl.classList.remove('is-turning');
      void dialEl.offsetWidth;
      dialEl.classList.add('is-turning');
      const prevTimer = dialTimers.get(dialEl);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const nextTimer = window.setTimeout(() => {
        dialEl.classList.remove('is-turning');
        dialTimers.delete(dialEl);
      }, 220);
      dialTimers.set(dialEl, nextTimer);
    };

    const renderChannel = (idx: number): void => {
      const ch = channels[idx] ?? channels[0];
      if (osdEl) {
        if (osdRestoreTimer !== null) {
          window.clearTimeout(osdRestoreTimer);
          osdRestoreTimer = null;
        }
        osdEl.textContent = ch.osd;
      }
      if (chTag) {
        chTag.textContent = ch.tag;
        chTag.dataset.active = idx === 0 ? 'false' : 'true';
      }
      if (chDial) {
        chDial.dataset.active = idx === 0 ? 'false' : 'true';
      }
      if (!chScreen) {
        return;
      }
      if (idx === 0) {
        chScreen.classList.remove('is-active');
        return;
      }
      if (chKicker) {
        chKicker.textContent = ch.kicker;
      }
      if (chTitle) {
        chTitle.textContent = ch.title;
      }
      if (chDesc) {
        chDesc.textContent = ch.desc;
      }
      if (chTagsWrap) {
        chTagsWrap.innerHTML = '';
        for (const label of ch.tags) {
          const chip = document.createElement('span');
          chip.className = 'hero-tv-ch-tag-chip';
          chip.textContent = label;
          chTagsWrap.appendChild(chip);
        }
      }
      chScreen.classList.add('is-active');
    };

    const switchChannelWithEffect = (nextIdx: number): void => {
      if (chSwapTimer !== null) {
        window.clearTimeout(chSwapTimer);
        chSwapTimer = null;
      }
      if (staticTimer !== null) {
        window.clearTimeout(staticTimer);
        staticTimer = null;
      }
      if (lockTimer !== null) {
        window.clearTimeout(lockTimer);
        lockTimer = null;
      }

      const nextCh = channels[nextIdx] ?? channels[0];
      if (chTag) {
        chTag.textContent = nextCh.tag;
        chTag.dataset.active = nextIdx === 0 ? 'false' : 'true';
      }
      if (chDial) {
        chDial.dataset.active = nextIdx === 0 ? 'false' : 'true';
      }
      if (chSignal) {
        chSignal.textContent = 'TUNING...';
        chSignal.dataset.tuning = 'true';
      }
      if (staticEl) {
        staticEl.classList.remove('is-tuning');
        void staticEl.offsetWidth;
        staticEl.classList.add('is-tuning');
      }
      triggerCrtFlicker();

      chSwapTimer = window.setTimeout(() => {
        renderChannel(nextIdx);
        if (chCard) {
          chCard.classList.remove('is-locking');
          void chCard.offsetWidth;
          chCard.classList.add('is-locking');
        }
        if (osdEl) {
          osdEl.classList.remove('is-locking');
          void osdEl.offsetWidth;
          osdEl.classList.add('is-locking');
        }
        chSwapTimer = null;
      }, 105);

      lockTimer = window.setTimeout(() => {
        chCard?.classList.remove('is-locking');
        osdEl?.classList.remove('is-locking');
        if (chSignal) {
          chSignal.textContent = 'SIGNAL LOCK';
          chSignal.dataset.tuning = 'false';
        }
        lockTimer = null;
      }, 340);

      staticTimer = window.setTimeout(() => {
        staticEl?.classList.remove('is-tuning');
        staticTimer = null;
      }, 390);
    };

    const handleChannelCycle = (): void => {
      channelIdx = (channelIdx + 1) % channels.length;
      chAngle += 60;
      rotateDial(chDial, chAngle);
      switchChannelWithEffect(channelIdx);
    };

    const syncTvAudioUi = (flashWhenPaused: boolean): void => {
      const playing = isWalkmanPlaying();
      const trackIdx = getCurrentWalkmanTrackIndex();
      const track = getCurrentWalkmanTrack();
      const trackNum = String(trackIdx + 1).padStart(2, '0');

      if (audioDial) {
        audioDial.dataset.active = playing ? 'true' : 'false';
      }
      if (audioTag) {
        audioTag.textContent = playing ? `BGM // ${trackNum} ♪` : 'BGM // PLAY';
        audioTag.dataset.active = playing ? 'true' : 'false';
      }
      if (audioOsd) {
        audioOsd.dataset.playing = playing ? 'true' : 'false';
        if (playing) {
          if (audioOsdTimer !== null) {
            window.clearTimeout(audioOsdTimer);
            audioOsdTimer = null;
          }
          audioOsd.classList.add('is-visible');
        } else if (flashWhenPaused) {
          audioOsd.classList.add('is-visible');
          if (audioOsdTimer !== null) {
            window.clearTimeout(audioOsdTimer);
          }
          audioOsdTimer = window.setTimeout(() => {
            audioOsd.classList.remove('is-visible');
            audioOsdTimer = null;
          }, 2600);
        } else {
          audioOsd.classList.remove('is-visible');
        }
      }
      if (audioLabel) {
        audioLabel.textContent = playing ? `♪ ${track.lcdTitle}` : '♪ AUDIO OFF';
      }
    };

    const handleAudioDial = (): void => {
      audioAngle += 90;
      rotateDial(audioDial, audioAngle);
      triggerCrtFlicker();
      if (!isWalkmanPlaying()) {
        void toggleWalkmanPlayback();
      } else if (getCurrentWalkmanTrackIndex() < WALKMAN_TRACKS.length - 1) {
        void switchWalkmanTrack(1);
      } else {
        void toggleWalkmanPlayback();
      }
    };

    const syncTvThemeUi = (): void => {
      const isDark = getThemeMode() === 'dark';
      if (themeTag) {
        themeTag.textContent = isDark ? 'MODE // NIGHT' : 'MODE // DAY';
        themeTag.dataset.active = isDark ? 'true' : 'false';
      }
      if (themeDial) {
        themeDial.dataset.active = isDark ? 'true' : 'false';
      }
    };

    const handleThemeDial = (): void => {
      themeAngle += 180;
      rotateDial(themeDial, themeAngle);
      const nextTheme = toggleThemeMode();
      triggerCrtFlicker();
      flashOsd(nextTheme === 'dark' ? 'MODE // MIDNIGHT' : 'MODE // ICE-SILVER');
    };

    chDial?.addEventListener('click', handleChannelCycle, { signal });
    chTrigger?.addEventListener('click', handleChannelCycle, { signal });
    chJumpBtn?.addEventListener(
      'click',
      () => {
        const active = channels[channelIdx] ?? channels[0];
        jumpToSection(active.targetId);
      },
      { signal }
    );
    chResetBtn?.addEventListener(
      'click',
      () => {
        channelIdx = 0;
        chAngle += 60;
        rotateDial(chDial, chAngle);
        switchChannelWithEffect(0);
      },
      { signal }
    );

    audioDial?.addEventListener('click', handleAudioDial, { signal });
    audioTrigger?.addEventListener('click', handleAudioDial, { signal });
    window.addEventListener(
      WALKMAN_CHANGE_EVENT,
      () => {
        syncTvAudioUi(true);
      },
      { signal }
    );

    themeDial?.addEventListener('click', handleThemeDial, { signal });
    themeTrigger?.addEventListener('click', handleThemeDial, { signal });
    window.addEventListener(THEME_CHANGE_EVENT, syncTvThemeUi, { signal });

    renderChannel(0);
    syncTvAudioUi(false);
    syncTvThemeUi();
  }
}

function readRouteMode(): RouteMode {
  return document.body.getAttribute('data-route-mode') === 'detail' ? 'detail' : 'home';
}

function updateSkySwatch(progress: number): void {
  const swatchSteps = document.querySelectorAll<HTMLElement>('[data-swatch-step]');
  if (swatchSteps.length === 0) {
    return;
  }

  const clamped = gsap.utils.clamp(0, 1, progress);
  const activeIdx = Math.min(swatchSteps.length - 1, Math.floor(clamped * swatchSteps.length));

  swatchSteps.forEach((stepEl, index) => {
    stepEl.classList.toggle('is-active', index === activeIdx);
  });
}

function prepareStrokeDraw(el: SVGGeometryElement): number {
  const total = el.getTotalLength();
  if (!Number.isFinite(total) || total <= 0) {
    return 0;
  }
  gsap.set(el, {
    strokeDasharray: total,
    strokeDashoffset: total,
  });
  return total;
}

function clearProgressBar(): void {
  const progressBar = document.querySelector<HTMLElement>('[data-nav-progress]');
  if (progressBar) {
    progressBar.style.transform = '';
  }
}

function bindPerfToggle(): void {
  toggleAbort?.abort();
  toggleAbort = new AbortController();

  const toggleBtn = document.getElementById('perf-toggle');
  if (!(toggleBtn instanceof HTMLButtonElement)) {
    return;
  }

  syncPerfToggleButton(toggleBtn);
  toggleBtn.addEventListener(
    'click',
    () => {
      togglePerfMode();
    },
    { signal: toggleAbort.signal }
  );
}

function showThemeToast(message: string): void {
  const toastEl = document.getElementById('persona-toast');
  if (!toastEl) {
    return;
  }
  const textEl = toastEl.querySelector<HTMLElement>('[data-toast-text]');
  if (textEl) {
    textEl.textContent = message;
  }
  toastEl.classList.add('is-visible');
  if (toastTimerId !== null) {
    window.clearTimeout(toastTimerId);
  }
  toastTimerId = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
    toastTimerId = null;
  }, 2400);
}

function bindThemeToggles(): void {
  themeToggleAbort?.abort();
  themeToggleAbort = new AbortController();

  syncThemeToggleButtons();
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]');
  for (const btn of buttons) {
    btn.addEventListener(
      'click',
      () => {
        const next = toggleThemeMode();
        gsap.fromTo(
          scrollState,
          { spinBoost: next === 'dark' ? -0.9 : 0.9 },
          { spinBoost: 0, duration: 0.7, ease: 'power3.out', overwrite: 'auto' }
        );
        showThemeToast(
          next === 'dark' ? '☾ THEME // MIDNIGHT DARK' : '☀ THEME // ICE-SILVER LIGHT'
        );
      },
      { signal: themeToggleAbort.signal }
    );
  }
}

function bindCardTilt(): () => void {
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!finePointer) {
    return () => {};
  }

  const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-tilt-card]'));
  if (cards.length === 0) {
    return () => {};
  }

  const abort = new AbortController();
  const { signal } = abort;
  const cachedRects = new Map<HTMLElement, DOMRect>();

  const invalidateRects = (): void => {
    cachedRects.clear();
  };
  window.addEventListener('scroll', invalidateRects, { signal, passive: true });
  window.addEventListener('resize', invalidateRects, { signal, passive: true });

  for (const card of cards) {
    gsap.set(card, { transformPerspective: 1000, transformStyle: 'preserve-3d' });

    const rotateXTo = gsap.quickTo(card, 'rotateX', { duration: 0.28, ease: 'power2.out' });
    const rotateYTo = gsap.quickTo(card, 'rotateY', { duration: 0.28, ease: 'power2.out' });

    card.addEventListener(
      'pointerenter',
      () => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        card.style.willChange = 'transform';
        cachedRects.set(card, card.getBoundingClientRect());
      },
      { signal, passive: true }
    );

    card.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        let rect = cachedRects.get(card);
        if (!rect) {
          rect = card.getBoundingClientRect();
          cachedRects.set(card, rect);
        }
        if (rect.width <= 0 || rect.height <= 0) {
          return;
        }

        const relX = gsap.utils.clamp(0, 1, (event.clientX - rect.left) / rect.width);
        const relY = gsap.utils.clamp(0, 1, (event.clientY - rect.top) / rect.height);

        card.style.setProperty('--mouse-x', `${(relX * 100).toFixed(1)}%`);
        card.style.setProperty('--mouse-y', `${(relY * 100).toFixed(1)}%`);

        const tiltY = (relX - 0.5) * 2 * MAX_TILT_DEG;
        const tiltX = (0.5 - relY) * 2 * MAX_TILT_DEG;
        rotateXTo(tiltX);
        rotateYTo(tiltY);
      },
      { signal, passive: true }
    );

    card.addEventListener(
      'pointerleave',
      () => {
        cachedRects.delete(card);
        rotateXTo(0);
        rotateYTo(0);
        card.style.willChange = '';
      },
      { signal, passive: true }
    );
  }

  return () => {
    abort.abort();
    cachedRects.clear();
    for (const card of cards) {
      card.style.willChange = '';
      card.style.removeProperty('--mouse-x');
      card.style.removeProperty('--mouse-y');
      gsap.set(card, { clearProps: 'transform,transformPerspective,transformStyle' });
    }
  };
}

function bindMagneticHover(): () => void {
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!finePointer) {
    return () => {};
  }

  const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-magnetic]'));
  if (targets.length === 0) {
    return () => {};
  }

  const abort = new AbortController();
  const { signal } = abort;
  const cachedRects = new Map<HTMLElement, DOMRect>();

  const invalidateRects = (): void => {
    cachedRects.clear();
  };
  window.addEventListener('scroll', invalidateRects, { signal, passive: true });
  window.addEventListener('resize', invalidateRects, { signal, passive: true });

  for (const el of targets) {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.26, ease: 'power3.out' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.26, ease: 'power3.out' });

    el.addEventListener(
      'pointerenter',
      () => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        cachedRects.set(el, el.getBoundingClientRect());
      },
      { signal, passive: true }
    );

    el.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        let rect = cachedRects.get(el);
        if (!rect) {
          rect = el.getBoundingClientRect();
          cachedRects.set(el, rect);
        }
        if (rect.width <= 0 || rect.height <= 0) {
          return;
        }
        const relX = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const relY = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
        xTo(gsap.utils.clamp(-1, 1, relX) * MAX_MAGNETIC_PX);
        yTo(gsap.utils.clamp(-1, 1, relY) * MAX_MAGNETIC_PX);
      },
      { signal, passive: true }
    );

    el.addEventListener(
      'pointerleave',
      () => {
        cachedRects.delete(el);
        xTo(0);
        yTo(0);
      },
      { signal, passive: true }
    );
  }

  return () => {
    abort.abort();
    cachedRects.clear();
    for (const el of targets) {
      gsap.set(el, { clearProps: 'transform' });
    }
  };
}

function setNavSectionActive(activeId: string | null): void {
  const navLinks = document.querySelectorAll<HTMLAnchorElement>('[data-nav-section]');
  for (const link of navLinks) {
    link.classList.toggle('is-active', activeId !== null && link.dataset.navSection === activeId);
  }
}

function setupActiveNavScrollSpy(skipWork = false): () => void {
  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-nav-section]'));
  if (navLinks.length === 0) {
    return () => {};
  }

  if (readRouteMode() !== 'home') {
    setNavSectionActive(null);
    return () => {};
  }

  const triggers: ScrollTrigger[] = [];
  for (const link of navLinks) {
    const sectionId = link.dataset.navSection;
    if (!sectionId || (skipWork && sectionId === 'work')) {
      continue;
    }
    const sectionEl = document.getElementById(sectionId);
    if (!sectionEl) {
      continue;
    }
    const st = ScrollTrigger.create({
      trigger: sectionEl,
      start: 'top 52%',
      end: 'bottom 38%',
      onEnter: () => setNavSectionActive(sectionId),
      onEnterBack: () => setNavSectionActive(sectionId),
    });
    triggers.push(st);
  }

  const heroEl = document.getElementById('hero');
  if (heroEl) {
    triggers.push(
      ScrollTrigger.create({
        trigger: heroEl,
        start: 'top top',
        end: 'bottom 45%',
        onEnter: () => setNavSectionActive(null),
        onEnterBack: () => setNavSectionActive(null),
      })
    );
  }

  return () => {
    for (const st of triggers) {
      st.kill();
    }
    setNavSectionActive(null);
  };
}

function resolveRouteBadge(pathname: string): RouteBadgeInfo {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/') {
    return { kicker: 'INDEX // 00', title: 'OVERVIEW', jp: '序章' };
  }
  if (normalized === '/work/siagapadang') {
    return { kicker: 'CASE // ①', title: 'SIAGAPADANG', jp: '経路探索' };
  }
  if (normalized === '/work/eva') {
    return { kicker: 'CASE // ②', title: 'EVA ASSISTANT', jp: '記憶基盤' };
  }
  if (normalized === '/work/portal-proteksi-tanaman') {
    return { kicker: 'CASE // ③', title: 'PORTAL UNAND', jp: '学術基盤' };
  }
  if (normalized === '/work/facultyware') {
    return { kicker: 'CASE // ④', title: 'FACULTYWARE', jp: '業務設計' };
  }
  if (normalized === '/notes') {
    return { kicker: 'ARCHIVE // NOTES', title: 'ENGINEERING NOTES', jp: '技術記録' };
  }
  if (normalized.startsWith('/notes/')) {
    const slug = normalized.slice('/notes/'.length);
    return {
      kicker: 'NOTE // LOG',
      title: slug.toUpperCase().replace(/-/g, ' ').slice(0, 26),
      jp: '技術記録',
    };
  }
  return { kicker: 'ROUTE // TRANSFER', title: 'HABIBDEV.SITE', jp: '移動中' };
}

function waitMs(durationMs: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, durationMs);
  });
}

function resetRouteWipe(wipe: HTMLElement): void {
  if (routeWipeTimerId !== null) {
    window.clearTimeout(routeWipeTimerId);
    routeWipeTimerId = null;
  }
  isRouteTransitionActive = false;
  wipe.classList.remove('is-entering', 'is-leaving');
}

function handleRouteBeforePreparation(event: Event): void {
  if (
    getPerfMode() !== 'aero' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }

  const prepEvent = event as Partial<AstroBeforePreparationEvent>;
  if (prepEvent.from && prepEvent.to && prepEvent.from.pathname === prepEvent.to.pathname) {
    return;
  }

  const wipe = document.getElementById('persona-route-wipe');
  if (!wipe) {
    return;
  }

  const direction: 'forward' | 'back' = prepEvent.direction === 'back' ? 'back' : 'forward';
  const targetPath = prepEvent.to?.pathname ?? '/';
  const badge = resolveRouteBadge(targetPath);

  const kickerEl = wipe.querySelector<HTMLElement>('[data-wipe-kicker]');
  const titleEl = wipe.querySelector<HTMLElement>('[data-wipe-title]');
  const jpEl = wipe.querySelector<HTMLElement>('[data-wipe-jp]');
  if (kickerEl) {
    kickerEl.textContent = badge.kicker;
  }
  if (titleEl) {
    titleEl.textContent = badge.title;
  }
  if (jpEl) {
    jpEl.textContent = badge.jp;
  }

  if (routeWipeTimerId !== null) {
    window.clearTimeout(routeWipeTimerId);
    routeWipeTimerId = null;
  }
  isRouteTransitionActive = true;

  wipe.classList.remove('is-entering', 'is-leaving');
  wipe.dataset.dir = direction;
  void wipe.offsetWidth;
  wipe.classList.add('is-entering');

  gsap.fromTo(
    scrollState,
    { spinBoost: direction === 'back' ? -1.4 : 1.4 },
    { spinBoost: 0, duration: 0.9, ease: 'power3.out', overwrite: 'auto' }
  );

  const mainEl = document.querySelector<HTMLElement>('main');
  if (mainEl) {
    gsap.to(mainEl, {
      y: -12,
      scale: 0.988,
      opacity: 0.65,
      duration: 0.26,
      ease: 'power2.in',
      overwrite: 'auto',
    });
  }

  if (typeof prepEvent.loader === 'function') {
    const originalLoader = prepEvent.loader;
    prepEvent.loader = async () => {
      await Promise.all([originalLoader(), waitMs(ROUTE_WIPE_ENTER_WAIT_MS)]);
    };
  }

  routeWipeTimerId = window.setTimeout(() => {
    resetRouteWipe(wipe);
  }, 1800);
}

function triggerRouteWipeLeave(): void {
  const wipe = document.getElementById('persona-route-wipe');
  if (!wipe || (!isRouteTransitionActive && !wipe.classList.contains('is-entering'))) {
    return;
  }

  if (routeWipeTimerId !== null) {
    window.clearTimeout(routeWipeTimerId);
    routeWipeTimerId = null;
  }

  const mainEl = document.querySelector<HTMLElement>('main');
  if (mainEl) {
    gsap.fromTo(
      mainEl,
      { y: 16, opacity: 0.15 },
      {
        y: 0,
        opacity: 1,
        duration: 0.44,
        ease: 'expo.out',
        clearProps: 'transform,opacity',
        overwrite: 'auto',
      }
    );
  }

  window.requestAnimationFrame(() => {
    wipe.classList.remove('is-entering');
    wipe.classList.add('is-leaving');
    routeWipeTimerId = window.setTimeout(() => {
      resetRouteWipe(wipe);
    }, ROUTE_WIPE_LEAVE_CLEAN_MS);
  });
}

function setupHeroTvZoom(): () => void {
  const runway = document.querySelector<HTMLElement>('[data-hero-tv-runway]');
  const stage = runway?.querySelector<HTMLElement>('[data-hero-tv-stage]');
  const unit = runway?.querySelector<HTMLElement>('[data-tv-unit]') ?? null;
  const portal = runway?.querySelector<HTMLElement>('[data-tv-portal]');
  const heroContent = runway?.querySelector<HTMLElement>('[data-tv-hero-content]');
  const shell = runway?.querySelector<HTMLElement>('[data-tv-shell]');
  const shellInner = shell?.querySelector<HTMLElement>('.hero-tv-shell-inner') ?? null;
  const aperture = runway?.querySelector<HTMLElement>('[data-tv-aperture]');
  const crtFx = runway?.querySelector<HTMLElement>('[data-tv-crt-fx]');
  const screenBg = runway?.querySelector<HTMLElement>('[data-tv-screen-bg]');
  const backdrop = runway?.querySelector<HTMLElement>('[data-tv-backdrop]');
  const scrollCue = runway?.querySelector<HTMLElement>('[data-tv-scroll-cue]');

  if (!runway || !stage || !portal || !heroContent || !shell || !aperture) {
    return () => {};
  }

  const ease = gsap.parseEase('power2.inOut');

  let vw = 0;
  let vh = 0;
  let tvLeft = 0;
  let tvTop = 0;
  let apLeft = 0;
  let apTop = 0;
  let apW = 1;
  let apH = 1;
  let apCx = 0;
  let apCy = 0;
  let targetScale = 1;
  let heroMinScale = 0.58;
  let lastAppliedP = -1;

  const canTilt = window.matchMedia('(pointer: fine)').matches;
  const liquidSvg = backdrop?.querySelector<SVGSVGElement>('[data-tv-liquid-svg]') ?? null;
  const gradA = liquidSvg?.querySelector<SVGLinearGradientElement>('[data-liquid-grad="a"]') ?? null;
  const gradB = liquidSvg?.querySelector<SVGLinearGradientElement>('[data-liquid-grad="b"]') ?? null;
  const gradDrop =
    liquidSvg?.querySelector<SVGRadialGradientElement>('[data-liquid-grad="drop"]') ?? null;
  const cursorOrb = liquidSvg?.querySelector<SVGGElement>('[data-liquid-cursor-orb]') ?? null;

  const ribbonStates = liquidSvg
    ? Array.from(liquidSvg.querySelectorAll<SVGGElement>('[data-liquid-ribbon]')).map((el, i) => ({
        el,
        baseX: Number.parseFloat(el.dataset.cx ?? '0') || 0,
        baseY: Number.parseFloat(el.dataset.cy ?? '0') || 0,
        phase: i * 1.9,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rot: 0,
        vRot: 0,
        skew: 0,
        vSkew: 0,
      }))
    : [];

  const dropStates = liquidSvg
    ? Array.from(liquidSvg.querySelectorAll<SVGGElement>('[data-liquid-drop]')).map((el) => ({
        el,
        baseX: Number.parseFloat(el.dataset.cx ?? '0') || 0,
        baseY: Number.parseFloat(el.dataset.cy ?? '0') || 0,
        r: Number.parseFloat(el.dataset.r ?? '34') || 34,
        phase: Number.parseFloat(el.dataset.phase ?? '0') || 0,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
      }))
    : [];

  let targetNx = 0;
  let targetNy = 0;
  let curNx = 0;
  let curNy = 0;
  let pointerActive = false;
  let pointerSvgX = 720;
  let pointerSvgY = 450;
  let pointerVx = 0;
  let pointerVy = 0;
  let orbX = 720;
  let orbY = 450;
  let orbOpacity = 0;
  let orbTargetOpacity = 0;
  let liquidRafId: number | null = null;
  let lastTickMs = 0;
  let liquidClock = 0;

  const mapClientToSvg = (
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): { x: number; y: number } => {
    const scale = Math.max(rect.width / 1440, rect.height / 900);
    const drawnW = 1440 * scale;
    const drawnH = 900 * scale;
    const offsetX = (rect.width - drawnW) / 2;
    const offsetY = (rect.height - drawnH) / 2;
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale,
    };
  };

  const syncTilt = (): void => {
    const tiltFactor = gsap.utils.clamp(0, 1, 1 - Math.max(0, lastAppliedP) / 0.14);
    if (tiltFactor <= 0.005) {
      if (unit) {
        unit.style.transform = '';
      }
      if (backdrop) {
        backdrop.style.removeProperty('--tv-px');
        backdrop.style.removeProperty('--tv-py');
      }
      if (crtFx) {
        crtFx.style.removeProperty('--tv-gx');
        crtFx.style.removeProperty('--tv-gy');
      }
      return;
    }

    if (unit) {
      const rx = -curNy * 3.0 * tiltFactor;
      const ry = curNx * 3.4 * tiltFactor;
      unit.style.transform = `rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
    }
    if (backdrop) {
      backdrop.style.setProperty('--tv-px', `${(-curNx * 14 * tiltFactor).toFixed(2)}px`);
      backdrop.style.setProperty('--tv-py', `${(-curNy * 10 * tiltFactor).toFixed(2)}px`);
    }
    if (crtFx) {
      crtFx.style.setProperty('--tv-gx', `${(32 + curNx * 24 * tiltFactor).toFixed(1)}%`);
      crtFx.style.setProperty('--tv-gy', `${(26 + curNy * 18 * tiltFactor).toFixed(1)}%`);
    }
  };

  const shouldRunLiquidLoop = (): boolean =>
    !document.hidden && lastAppliedP < 0.45 && (liquidSvg !== null || canTilt);

  const tickLiquid = (now: number): void => {
    liquidRafId = null;
    if (!shouldRunLiquidLoop()) {
      return;
    }

    const rawDt = lastTickMs > 0 ? (now - lastTickMs) / 16.667 : 1;
    const dt = gsap.utils.clamp(0.5, 2.0, rawDt);
    lastTickMs = now;
    liquidClock += dt * 0.0165;

    const tiltLerp = 1 - Math.pow(1 - 0.12, dt);
    curNx += (targetNx - curNx) * tiltLerp;
    curNy += (targetNy - curNy) * tiltLerp;
    syncTilt();

    const interactActive = canTilt && pointerActive && lastAppliedP < 0.18;
    const dampDrop = Math.pow(0.85, dt);
    const dampRibbon = Math.pow(0.86, dt);

    for (const d of dropStates) {
      const ambX = Math.sin(liquidClock * 0.95 + d.phase) * 14 + Math.cos(liquidClock * 0.48 + d.phase * 1.4) * 6;
      const ambY = Math.cos(liquidClock * 0.8 + d.phase * 1.2) * 16 + Math.sin(liquidClock * 0.42 + d.phase) * 5;

      let fx = (ambX - d.x) * 0.048;
      let fy = (ambY - d.y) * 0.048;

      if (interactActive) {
        const dx = d.baseX + d.x - pointerSvgX;
        const dy = d.baseY + d.y - pointerSvgY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01 && dist < 245) {
          const nx = dx / dist;
          const ny = dy / dist;
          if (dist < 155) {
            const push = (1 - dist / 155) * 4.2;
            fx += nx * push + pointerVx * 0.12;
            fy += ny * push + pointerVy * 0.12;
          } else {
            const pull = (1 - (dist - 155) / 90) * 0.95;
            fx -= nx * pull - pointerVx * 0.05;
            fy -= ny * pull - pointerVy * 0.05;
          }
        }
      }

      d.vx = (d.vx + fx * dt) * dampDrop;
      d.vy = (d.vy + fy * dt) * dampDrop;
      d.x += d.vx * dt;
      d.y += d.vy * dt;

      const speed = Math.hypot(d.vx, d.vy);
      const stretch = Math.min(0.36, speed * 0.036);
      const baseScale = d.r / 40;
      const sx = baseScale * (1 + stretch);
      const sy = baseScale * (1 / (1 + stretch * 0.72));
      const angleDeg = speed > 0.08 ? (Math.atan2(d.vy, d.vx) * 180) / Math.PI : 0;

      d.el.setAttribute(
        'transform',
        `translate(${(d.baseX + d.x).toFixed(2)} ${(d.baseY + d.y).toFixed(2)}) rotate(${angleDeg.toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) rotate(${(-angleDeg).toFixed(1)})`
      );
    }

    for (const r of ribbonStates) {
      const ambX = Math.sin(liquidClock * 0.55 + r.phase) * 11;
      const ambY = Math.cos(liquidClock * 0.48 + r.phase) * 14;
      const ambRot = Math.sin(liquidClock * 0.4 + r.phase) * 2.1;
      const ambSkew = Math.cos(liquidClock * 0.5 + r.phase) * 1.4;

      let fx = (ambX - r.x) * 0.04;
      let fy = (ambY - r.y) * 0.04;
      let fRot = (ambRot - r.rot) * 0.04;
      let fSkew = (ambSkew - r.skew) * 0.045;

      if (interactActive) {
        const dx = r.baseX + r.x - pointerSvgX;
        const dy = r.baseY + r.y - pointerSvgY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01 && dist < 390) {
          const factor = 1 - dist / 390;
          fx += (dx / dist) * factor * 2.6 + pointerVx * factor * 0.08;
          fy += (dy / dist) * factor * 2.4 + pointerVy * factor * 0.08;
          fRot += ((dy / 220) * factor * 0.65) + pointerVx * factor * 0.012;
          fSkew += pointerVx * factor * 0.025;
        }
      }

      r.vx = (r.vx + fx * dt) * dampRibbon;
      r.vy = (r.vy + fy * dt) * dampRibbon;
      r.vRot = (r.vRot + fRot * dt) * dampRibbon;
      r.vSkew = (r.vSkew + fSkew * dt) * dampRibbon;

      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.rot += r.vRot * dt;
      r.skew += r.vSkew * dt;

      r.el.setAttribute(
        'transform',
        `translate(${r.x.toFixed(2)} ${r.y.toFixed(2)}) rotate(${r.rot.toFixed(2)} ${r.baseX} ${r.baseY}) skewX(${r.skew.toFixed(2)})`
      );
    }

    if (gradDrop) {
      gradDrop.setAttribute('cx', `${(34 + curNx * 20).toFixed(1)}%`);
      gradDrop.setAttribute('cy', `${(28 + curNy * 18).toFixed(1)}%`);
    }
    if (gradA) {
      gradA.setAttribute('x1', `${(curNx * 22).toFixed(1)}%`);
      gradA.setAttribute('y1', `${(curNy * 18).toFixed(1)}%`);
      gradA.setAttribute('x2', `${(100 - curNx * 16).toFixed(1)}%`);
      gradA.setAttribute('y2', `${(100 - curNy * 14).toFixed(1)}%`);
    }
    if (gradB) {
      gradB.setAttribute('x1', `${(100 - curNx * 20).toFixed(1)}%`);
      gradB.setAttribute('y1', `${(curNy * 16).toFixed(1)}%`);
      gradB.setAttribute('x2', `${(curNx * 18).toFixed(1)}%`);
      gradB.setAttribute('y2', `${(100 - curNy * 14).toFixed(1)}%`);
    }

    if (cursorOrb) {
      const orbLerp = 1 - Math.pow(1 - 0.16, dt);
      orbX += (pointerSvgX - orbX) * orbLerp;
      orbY += (pointerSvgY - orbY) * orbLerp;
      orbOpacity += (orbTargetOpacity - orbOpacity) * orbLerp;
      const orbSpeed = Math.hypot(pointerSvgX - orbX, pointerSvgY - orbY);
      const orbScale = 0.34 + Math.min(0.14, orbSpeed * 0.0025);
      cursorOrb.setAttribute('opacity', (orbOpacity * gsap.utils.clamp(0, 1, 1 - lastAppliedP / 0.14)).toFixed(3));
      cursorOrb.setAttribute(
        'transform',
        `translate(${orbX.toFixed(1)} ${orbY.toFixed(1)}) scale(${orbScale.toFixed(3)})`
      );
    }

    pointerVx *= Math.pow(0.76, dt);
    pointerVy *= Math.pow(0.76, dt);

    liquidRafId = window.requestAnimationFrame(tickLiquid);
  };

  const ensureLiquidLoop = (): void => {
    if (liquidRafId === null && shouldRunLiquidLoop()) {
      lastTickMs = 0;
      liquidRafId = window.requestAnimationFrame(tickLiquid);
    }
  };

  const onStagePointerMove = (e: PointerEvent): void => {
    if (lastAppliedP >= 0.18) {
      orbTargetOpacity = 0;
      return;
    }
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    targetNx = gsap.utils.clamp(-1, 1, nx);
    targetNy = gsap.utils.clamp(-1, 1, ny);

    const mapped = mapClientToSvg(e.clientX, e.clientY, rect);
    if (pointerActive) {
      pointerVx = gsap.utils.clamp(-24, 24, mapped.x - pointerSvgX);
      pointerVy = gsap.utils.clamp(-24, 24, mapped.y - pointerSvgY);
    } else {
      orbX = mapped.x;
      orbY = mapped.y;
    }
    pointerSvgX = mapped.x;
    pointerSvgY = mapped.y;
    pointerActive = true;

    const shellRect = shell.getBoundingClientRect();
    const insideTv =
      e.clientX >= shellRect.left - 12 &&
      e.clientX <= shellRect.right + 12 &&
      e.clientY >= shellRect.top - 12 &&
      e.clientY <= shellRect.bottom + 12;
    const targetEl = e.target instanceof Element ? e.target : null;
    const overControl = Boolean(targetEl?.closest('button, a'));
    orbTargetOpacity = !insideTv && !overControl ? 0.88 : 0;

    ensureLiquidLoop();
  };

  const onStagePointerLeave = (): void => {
    targetNx = 0;
    targetNy = 0;
    pointerActive = false;
    pointerVx = 0;
    pointerVy = 0;
    orbTargetOpacity = 0;
    ensureLiquidLoop();
  };

  const onStagePointerDown = (e: PointerEvent): void => {
    if (lastAppliedP >= 0.14) {
      return;
    }
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest('button, a, [data-tv-channel-screen]')) {
      return;
    }
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const mapped = mapClientToSvg(e.clientX, e.clientY, rect);

    for (const d of dropStates) {
      const dx = d.baseX + d.x - mapped.x;
      const dy = d.baseY + d.y - mapped.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.01 && dist < 520) {
        const power = (1 - dist / 520) * 14;
        d.vx += (dx / dist) * power;
        d.vy += (dy / dist) * power;
      }
    }
    for (const r of ribbonStates) {
      const dx = r.baseX + r.x - mapped.x;
      const dy = r.baseY + r.y - mapped.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.01 && dist < 580) {
        const power = (1 - dist / 580) * 9.5;
        r.vx += (dx / dist) * power;
        r.vy += (dy / dist) * power;
        r.vRot += (dy >= 0 ? 1 : -1) * power * 0.16;
        r.vSkew += (dx >= 0 ? 1 : -1) * power * 0.28;
      }
    }
    ensureLiquidLoop();
  };

  const onLiquidVisibility = (): void => {
    if (document.hidden) {
      if (liquidRafId !== null) {
        window.cancelAnimationFrame(liquidRafId);
        liquidRafId = null;
      }
    } else {
      ensureLiquidLoop();
    }
  };

  if (canTilt) {
    stage.addEventListener('pointermove', onStagePointerMove, { passive: true });
    stage.addEventListener('pointerleave', onStagePointerLeave, { passive: true });
    stage.addEventListener('pointerdown', onStagePointerDown, { passive: true });
  }
  document.addEventListener('visibilitychange', onLiquidVisibility);
  ensureLiquidLoop();

  const measure = (): void => {
    const prevUnitTransform = unit ? unit.style.transform : '';
    const prevShellTransform = shell.style.transform;
    const prevShellOrigin = shell.style.transformOrigin;
    const prevContentTransform = heroContent.style.transform;

    if (unit) {
      unit.style.transform = 'none';
    }
    shell.style.transform = 'none';
    shell.style.transformOrigin = '0 0';
    heroContent.style.transform = 'none';

    const stageRect = stage.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const apRect = aperture.getBoundingClientRect();
    const contentRect = heroContent.getBoundingClientRect();

    vw = Math.max(stageRect.width, 1);
    vh = Math.max(stageRect.height, 1);

    tvLeft = shellRect.left - stageRect.left;
    tvTop = shellRect.top - stageRect.top;

    apLeft = apRect.left - stageRect.left;
    apTop = apRect.top - stageRect.top;
    apW = Math.max(apRect.width, 1);
    apH = Math.max(apRect.height, 1);
    apCx = apLeft + apW / 2;
    apCy = apTop + apH / 2;

    const heroNativeW = Math.max(contentRect.width, 1);
    const heroNativeH = Math.max(contentRect.height, 1);

    targetScale = Math.max(vw / apW, vh / apH) * 1.14;
    heroMinScale = gsap.utils.clamp(
      0.15,
      0.86,
      Math.min((apW * 0.92) / heroNativeW, (apH * 0.88) / heroNativeH)
    );

    if (crtFx) {
      crtFx.style.left = `${apLeft}px`;
      crtFx.style.top = `${apTop}px`;
      crtFx.style.right = 'auto';
      crtFx.style.bottom = 'auto';
      crtFx.style.width = `${apW}px`;
      crtFx.style.height = `${apH}px`;
      crtFx.style.transformOrigin = 'center center';
    }

    if (unit) {
      unit.style.transform = prevUnitTransform;
    }
    shell.style.transform = prevShellTransform;
    shell.style.transformOrigin = prevShellOrigin;
    heroContent.style.transform = prevContentTransform;
  };

  const applyProgress = (rawProgress: number, force = false): void => {
    if (!force && Math.abs(rawProgress - lastAppliedP) < 0.0002) {
      return;
    }
    lastAppliedP = rawProgress;

    const u = gsap.utils.clamp(0, 1, rawProgress / 0.8);
    const t = ease(u);
    const tvScale = Math.pow(targetScale, t);

    const curCx = apCx + (vw / 2 - apCx) * t;
    const curCy = apCy + (vh / 2 - apCy) * t;

    const shellOpacity = t < 0.66 ? 1 : gsap.utils.clamp(0, 1, 1 - (t - 0.66) / 0.26);
    shell.style.transformOrigin = `${apCx - tvLeft}px ${apCy - tvTop}px`;
    shell.style.transform = `translate3d(${curCx - apCx}px, ${curCy - apCy}px, 0) scale(${tvScale})`;
    shell.style.opacity = shellOpacity.toFixed(3);
    shell.style.visibility = shellOpacity <= 0.005 ? 'hidden' : 'visible';

    if (shellInner) {
      shellInner.style.filter = t > 0.28 ? 'none' : '';
    }

    if (t >= 0.992) {
      portal.style.clipPath = 'none';
    } else {
      const curW = apW * tvScale;
      const curH = apH * tvScale;
      const top = Math.max(0, curCy - curH / 2);
      const right = Math.max(0, vw - (curCx + curW / 2));
      const bottom = Math.max(0, vh - (curCy + curH / 2));
      const left = Math.max(0, curCx - curW / 2);
      const radius = 26 * (1 - t);
      portal.style.clipPath = `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round ${radius.toFixed(1)}px)`;
    }

    const scaleT = gsap.utils.clamp(0, 1, t / 0.84);
    if (scaleT >= 0.995) {
      heroContent.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    } else {
      const heroScale = heroMinScale + (1 - heroMinScale) * scaleT;
      heroContent.style.transform = `translate3d(${(curCx - vw / 2).toFixed(1)}px, ${(curCy - vh / 2).toFixed(1)}px, 0) scale(${heroScale.toFixed(4)})`;
    }

    const fxOpacity = gsap.utils.clamp(0, 1, 1 - Math.max(0, t - 0.42) / 0.42);
    if (crtFx) {
      crtFx.style.transform = `translate3d(${(curCx - apCx).toFixed(1)}px, ${(curCy - apCy).toFixed(1)}px, 0) scale(${tvScale.toFixed(4)})`;
      crtFx.style.opacity = fxOpacity.toFixed(3);
    }
    if (screenBg) {
      screenBg.style.opacity = fxOpacity.toFixed(3);
    }
    if (backdrop) {
      const bgOpacity = t < 0.5 ? 1 : gsap.utils.clamp(0, 1, 1 - (t - 0.5) / 0.38);
      backdrop.style.opacity = bgOpacity.toFixed(3);
      backdrop.style.visibility = bgOpacity <= 0.005 ? 'hidden' : 'visible';
      backdrop.dataset.paused = bgOpacity <= 0.005 ? 'true' : 'false';
      scrollState.occluded = bgOpacity >= 0.995;
    } else {
      scrollState.occluded = false;
    }
    if (scrollCue) {
      const cueOpacity = gsap.utils.clamp(0, 1, 1 - t / 0.22);
      scrollCue.style.opacity = cueOpacity.toFixed(3);
      scrollCue.style.pointerEvents = t > 0.18 ? 'none' : 'auto';
    }
    const shouldHideNav = t < 0.72 ? 'true' : 'false';
    if (document.documentElement.dataset.tvNavHidden !== shouldHideNav) {
      document.documentElement.dataset.tvNavHidden = shouldHideNav;
    }
    stage.dataset.tvZoomed = t > 0.08 ? 'true' : 'false';
    syncTilt();
    ensureLiquidLoop();
  };

  measure();
  applyProgress(0, true);
  stage.setAttribute('data-tv-ready', 'true');

  const zoomProxy = { p: 0 };
  const zoomTween = gsap.to(zoomProxy, {
    p: 1,
    ease: 'none',
    scrollTrigger: {
      trigger: runway,
      start: 'top top',
      end: 'bottom bottom',
      scrub: 0.42,
      onRefresh: (self) => {
        measure();
        zoomProxy.p = self.progress;
        applyProgress(self.progress, true);
      },
    },
    onUpdate: () => {
      applyProgress(zoomProxy.p);
    },
  });

  const initialProgress = zoomTween.scrollTrigger?.progress ?? 0;
  if (initialProgress > 0) {
    zoomProxy.p = initialProgress;
    applyProgress(initialProgress, true);
  }

  return () => {
    if (canTilt) {
      stage.removeEventListener('pointermove', onStagePointerMove);
      stage.removeEventListener('pointerleave', onStagePointerLeave);
      stage.removeEventListener('pointerdown', onStagePointerDown);
    }
    document.removeEventListener('visibilitychange', onLiquidVisibility);
    if (liquidRafId !== null) {
      window.cancelAnimationFrame(liquidRafId);
      liquidRafId = null;
    }
    if (unit) {
      unit.style.removeProperty('transform');
    }
    if (backdrop) {
      backdrop.style.removeProperty('--tv-px');
      backdrop.style.removeProperty('--tv-py');
    }
    if (crtFx) {
      crtFx.style.removeProperty('--tv-gx');
      crtFx.style.removeProperty('--tv-gy');
    }
    zoomTween.scrollTrigger?.kill();
    zoomTween.kill();
    scrollState.occluded = false;
    stage.removeAttribute('data-tv-ready');
    delete stage.dataset.tvZoomed;
    delete document.documentElement.dataset.tvNavHidden;
    if (backdrop) {
      delete backdrop.dataset.paused;
    }
    if (shellInner) {
      shellInner.style.removeProperty('filter');
    }
    for (const el of [shell, portal, heroContent, crtFx, screenBg, backdrop, scrollCue]) {
      if (!el) {
        continue;
      }
      el.style.removeProperty('transform');
      el.style.removeProperty('transform-origin');
      el.style.removeProperty('opacity');
      el.style.removeProperty('visibility');
      el.style.removeProperty('clip-path');
      el.style.removeProperty('pointer-events');
      el.style.removeProperty('left');
      el.style.removeProperty('top');
      el.style.removeProperty('right');
      el.style.removeProperty('bottom');
      el.style.removeProperty('width');
      el.style.removeProperty('height');
    }
  };
}

function setupShotWorkHorizontal(): () => void {
  const runway = document.querySelector<HTMLElement>('[data-shot-work-runway]');
  const stage = runway?.querySelector<HTMLElement>('[data-shot-work-stage]');
  const track = runway?.querySelector<HTMLElement>('[data-shot-work-track]');
  const workEl = runway?.querySelector<HTMLElement>('#work');
  const workHeading = runway?.querySelector<HTMLElement>('#work-heading');
  const gunEnter = runway?.querySelector<HTMLElement>('[data-shot-gun-enter]');
  const gunBtn = runway?.querySelector<HTMLElement>('[data-shot-gun]');
  const gunImg = gunBtn?.querySelector<HTMLElement>('img') ?? gunBtn;
  const hudTop = runway?.querySelector<HTMLElement>('[data-shot-hud-top]');
  const hudBottom = runway?.querySelector<HTMLElement>('[data-shot-hud-bottom]');
  const sfxEl = runway?.querySelector<HTMLElement>('[data-shot-sfx]');
  const unifiedFlash = runway?.querySelector<HTMLElement>('[data-shot-unified-flash]');
  const unifiedBeam = runway?.querySelector<HTMLElement>('[data-shot-unified-beam]');
  const revealIndigo = runway?.querySelector<SVGElement>('[data-shot-reveal="indigo"]');
  const revealCyan = runway?.querySelector<SVGElement>('[data-shot-reveal="cyan"]');
  const revealYellow = runway?.querySelector<SVGElement>('[data-shot-reveal="yellow"]');
  const corridorParallax = runway?.querySelector<HTMLElement>('[data-corridor-parallax]');
  const evacRoute = runway?.querySelector<SVGGeometryElement>('[data-evac-route]');
  const hudFill = runway?.querySelector<HTMLElement>('[data-work-hud-fill]');
  const activeLabel = runway?.querySelector<HTMLElement>('[data-work-active-label]');
  const cardSlots = runway ? Array.from(runway.querySelectorAll<HTMLElement>('.work-card-slot')) : [];

  if (!runway || !stage || !track || !workEl) {
    return () => {};
  }

  const PAN_START = 0;
  const PAN_END = 0.94;
  const totalCards = cardSlots.length;
  const cardTitles = cardSlots.map((slot, idx) => {
    const title = slot.dataset.projectTitle?.trim() || `PROJECT ${idx + 1}`;
    return `${String(idx + 1).padStart(2, '0')} / ${String(totalCards).padStart(2, '0')} · ${title}`;
  });

  if (evacRoute) {
    prepareStrokeDraw(evacRoute);
  }

  let vw = 1;
  let vh = 1;
  let maxShift = 0;
  let cardCenters: number[] = [];
  let lastActiveIdx = -1;
  let workNavActive = false;
  let autoShotTl: gsap.core.Timeline | null = null;

  const setPreShotState = (): void => {
    if (unifiedFlash) {
      gsap.set(unifiedFlash, { scale: 0.08, opacity: 0, rotation: -14 });
    }
    if (sfxEl) {
      gsap.set(sfxEl, { scale: 0.54, rotation: -14, opacity: 0 });
    }
    if (revealIndigo) {
      gsap.set(revealIndigo, { x: -4400 });
    }
    if (revealCyan) {
      gsap.set(revealCyan, { x: -4400 });
    }
    if (revealYellow) {
      gsap.set(revealYellow, { x: -4400 });
    }
    if (gunBtn) {
      gsap.set(gunBtn, { x: 0, rotation: 0 });
    }
  };

  const setPostShotState = (): void => {
    if (unifiedFlash) {
      gsap.set(unifiedFlash, { scale: 0.88, opacity: 0.94, rotation: 0 });
    }
    if (sfxEl) {
      gsap.set(sfxEl, { scale: 1, rotation: -4, opacity: 1 });
    }
    if (revealIndigo) {
      gsap.set(revealIndigo, { x: 0 });
    }
    if (revealCyan) {
      gsap.set(revealCyan, { x: 0 });
    }
    if (revealYellow) {
      gsap.set(revealYellow, { x: 0 });
    }
    if (gunBtn) {
      gsap.set(gunBtn, { x: 0, rotation: 0 });
    }
  };

  const retractAutoShot = (): void => {
    if (autoShotTl) {
      autoShotTl.kill();
      autoShotTl = null;
    }
    for (const el of [gunBtn, unifiedFlash, sfxEl, revealIndigo, revealCyan, revealYellow]) {
      if (el) {
        gsap.killTweensOf(el);
      }
    }

    const tl = gsap.timeline();
    if (revealYellow) {
      tl.to(revealYellow, { x: -4400, duration: 0.62, ease: 'power3.in' }, 0);
    }
    if (revealCyan) {
      tl.to(revealCyan, { x: -4400, duration: 0.68, ease: 'power3.in' }, 0.08);
    }
    if (revealIndigo) {
      tl.to(revealIndigo, { x: -4400, duration: 0.72, ease: 'power3.in' }, 0.16);
    }
    if (sfxEl) {
      tl.to(
        sfxEl,
        { scale: 0.54, rotation: -14, opacity: 0, duration: 0.38, ease: 'power2.in' },
        0.04
      );
    }
    if (unifiedFlash) {
      tl.to(
        unifiedFlash,
        { scale: 0.08, opacity: 0, rotation: -14, duration: 0.36, ease: 'power3.in' },
        0.24
      );
    }
    if (gunBtn) {
      tl.to(gunBtn, { x: -10, rotation: -1.5, duration: 0.18, ease: 'power2.out' }, 0.18).to(
        gunBtn,
        { x: 0, rotation: 0, duration: 0.28, ease: 'power2.inOut' },
        0.36
      );
    }

    autoShotTl = tl;

    gsap.fromTo(
      scrollState,
      { spinBoost: -0.9 },
      { spinBoost: 0, duration: 0.9, ease: 'power2.out', overwrite: 'auto' }
    );
  };

  const playAutoShot = (): void => {
    if (autoShotTl) {
      autoShotTl.kill();
      autoShotTl = null;
    }
    for (const el of [gunBtn, unifiedFlash, sfxEl, revealIndigo, revealCyan, revealYellow]) {
      if (el) {
        gsap.killTweensOf(el);
      }
    }
    setPreShotState();

    const tl = gsap.timeline({ delay: 0.38 });
    if (gunBtn) {
      tl.to(gunBtn, { x: -36, rotation: -4.5, duration: 0.24, ease: 'power3.out' }, 0)
        .to(gunBtn, { x: 6, rotation: 1, duration: 0.34, ease: 'power2.inOut' }, 0.24)
        .to(gunBtn, { x: 0, rotation: 0, duration: 0.65, ease: 'power3.out' }, 0.58);
    }
    if (unifiedFlash) {
      tl.to(
        unifiedFlash,
        { scale: 1.34, opacity: 1, rotation: 6, duration: 0.26, ease: 'power3.out' },
        0
      ).to(
        unifiedFlash,
        { scale: 0.9, opacity: 0.94, rotation: 0, duration: 0.72, ease: 'power2.out' },
        0.26
      );
    }
    if (sfxEl) {
      tl.to(
        sfxEl,
        { scale: 1, rotation: -4, opacity: 1, duration: 0.78, ease: 'back.out(1.65)' },
        0.1
      );
    }
    if (revealIndigo) {
      tl.to(revealIndigo, { x: 0, duration: 1.45, ease: 'power3.out' }, 0.06);
    }
    if (revealCyan) {
      tl.to(revealCyan, { x: 0, duration: 1.55, ease: 'power3.out' }, 0.22);
    }
    if (revealYellow) {
      tl.to(revealYellow, { x: 0, duration: 1.65, ease: 'power3.out' }, 0.38);
    }

    autoShotTl = tl;

    gsap.fromTo(
      scrollState,
      { spinBoost: 1.5 },
      { spinBoost: 0, delay: 0.38, duration: 1.8, ease: 'power2.out', overwrite: 'auto' }
    );
  };

  setPreShotState();

  const measure = (): void => {
    const prevTrackTransform = track.style.transform;
    const prevGunEnterTransform = gunEnter?.style.transform ?? '';
    const prevGunBtnTransform = gunBtn?.style.transform ?? '';

    track.style.transform = 'none';
    if (gunEnter) {
      gunEnter.style.transform = 'none';
    }
    if (gunBtn) {
      gunBtn.style.transform = 'none';
    }

    vw = Math.max(stage.clientWidth, window.innerWidth, 1);
    vh = Math.max(window.innerHeight, 1);

    const trackRect = track.getBoundingClientRect();
    if (gunImg) {
      const gunRect = gunImg.getBoundingClientRect();
      const muzzleX = Math.max(120, Math.round(gunRect.right - trackRect.left - 10));
      track.style.setProperty('--shot-muzzle-x', `${muzzleX}px`);
    }

    maxShift = Math.max(0, track.scrollWidth - vw);
    runway.style.height = `${Math.round(vh + maxShift * 1.08 + vh * 0.18)}px`;

    const workRect = workEl.getBoundingClientRect();
    const workOffset = workRect.left - trackRect.left - 24;
    const workShift = gsap.utils.clamp(0, maxShift, workOffset);
    const workAnchorProgress =
      maxShift > 0
        ? PAN_START + (workShift / maxShift) * (PAN_END - PAN_START)
        : PAN_START;
    runway.dataset.workAnchorProgress = workAnchorProgress.toFixed(4);

    cardCenters = cardSlots.map((slot) => {
      const r = slot.getBoundingClientRect();
      return r.left - trackRect.left + r.width / 2;
    });

    track.style.transform = prevTrackTransform;
    if (gunEnter) {
      gunEnter.style.transform = prevGunEnterTransform;
    }
    if (gunBtn) {
      gunBtn.style.transform = prevGunBtnTransform;
    }
  };

  measure();
  ScrollTrigger.addEventListener('refreshInit', measure);

  // Auto-triggered explosive shot when entering the pistol stage (time-based, not scrubbed)
  const autoShotTrigger = ScrollTrigger.create({
    trigger: runway,
    start: 'top 12%',
    onEnter: playAutoShot,
    onLeaveBack: retractAutoShot,
  });

  if (autoShotTrigger.progress > 0 || window.location.hash === '#work') {
    setPostShotState();
  }

  // Conflict-free entrance: animates ONLY outer wrapper & HUD blocks before pinning
  const entryTl = gsap.timeline({
    scrollTrigger: {
      trigger: runway,
      start: 'top 86%',
      end: 'top top',
      scrub: 0.7,
    },
  });

  if (gunEnter) {
    entryTl.fromTo(
      gunEnter,
      { x: -90, opacity: 0 },
      { x: 0, opacity: 1, ease: 'power3.out' },
      0
    );
  }
  if (hudTop) {
    entryTl.fromTo(
      hudTop,
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, ease: 'power2.out' },
      0.06
    );
  }
  if (hudBottom) {
    entryTl.fromTo(
      hudBottom,
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, ease: 'power2.out' },
      0.1
    );
  }

  const horizTl = gsap.timeline({
    scrollTrigger: {
      trigger: runway,
      start: 'top top',
      end: 'bottom bottom',
      scrub: 0.9,
      invalidateOnRefresh: true,
      onLeave: () => {
        if (workNavActive) {
          workNavActive = false;
          setNavSectionActive(null);
        }
      },
      onLeaveBack: () => {
        if (workNavActive) {
          workNavActive = false;
          setNavSectionActive(null);
        }
      },
      onUpdate: (self) => {
        const p = self.progress;

        const shouldBeActive = self.isActive && p >= 0.15;
        if (shouldBeActive !== workNavActive) {
          workNavActive = shouldBeActive;
          if (shouldBeActive) {
            setNavSectionActive('work');
          } else if (
            document
              .querySelector<HTMLAnchorElement>('[data-nav-section="work"]')
              ?.classList.contains('is-active')
          ) {
            setNavSectionActive(null);
          }
        }

        if (hudFill) {
          const fillScale = gsap.utils.clamp(0, 1, (p - 0.16) / (PAN_END - 0.16));
          hudFill.style.transform = `scaleX(${fillScale.toFixed(4)})`;
        }

        if (activeLabel && cardCenters.length > 0) {
          const panFraction = gsap.utils.clamp(0, 1, (p - PAN_START) / (PAN_END - PAN_START));
          const viewportCenterX = panFraction * maxShift + vw * 0.5;
          let closestIdx = 0;
          let closestDist = Number.POSITIVE_INFINITY;
          for (let i = 0; i < cardCenters.length; i += 1) {
            const d = Math.abs(cardCenters[i] - viewportCenterX);
            if (d < closestDist) {
              closestDist = d;
              closestIdx = i;
            }
          }
          if (closestIdx !== lastActiveIdx) {
            lastActiveIdx = closestIdx;
            activeLabel.textContent = cardTitles[closestIdx];
          }
        }
      },
    },
  });

  // 0.00 -> 0.94: Immediate silky horizontal track pan (shot fires automatically via autoShotTrigger)
  horizTl.to(
    track,
    {
      x: () => -maxShift,
      ease: 'none',
      duration: PAN_END - PAN_START,
    },
    PAN_START
  );

  if (corridorParallax) {
    horizTl.fromTo(
      corridorParallax,
      { x: -30, opacity: 0.7 },
      { x: 42, opacity: 1, ease: 'none', duration: 0.28 },
      0.02
    );
  }

  if (workHeading) {
    horizTl.fromTo(
      workHeading,
      { clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)', x: -24, skewX: -6 },
      {
        clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)',
        x: 0,
        skewX: 0,
        duration: 0.12,
        ease: 'expo.out',
      },
      0.14
    );
  }

  cardSlots.forEach((slot, idx) => {
    const startAt = 0.18 + idx * 0.1;
    horizTl.fromTo(
      slot,
      { y: 18, scale: 0.96, rotation: -1, opacity: 0.2 },
      { y: 0, scale: 1, rotation: 0, opacity: 1, duration: 0.14, ease: 'power3.out' },
      startAt
    );
  });

  if (evacRoute) {
    horizTl.to(
      evacRoute,
      { strokeDashoffset: 0, duration: 0.24, ease: 'none' },
      0.24
    );
  }

  // Brief landing breath before releasing to vertical scroll
  horizTl.to({}, { duration: 0.06 }, PAN_END);

  if (window.location.hash === '#work') {
    window.requestAnimationFrame(() => {
      scrollToHorizontalWork('auto');
    });
  }

  return () => {
    ScrollTrigger.removeEventListener('refreshInit', measure);
    if (autoShotTl) {
      autoShotTl.kill();
      autoShotTl = null;
    }
    autoShotTrigger.kill();
    entryTl.scrollTrigger?.kill();
    entryTl.kill();
    horizTl.scrollTrigger?.kill();
    horizTl.kill();
    runway.style.removeProperty('height');
    track.style.removeProperty('--shot-muzzle-x');
    delete runway.dataset.workAnchorProgress;
    if (workNavActive) {
      workNavActive = false;
      setNavSectionActive(null);
    }
    const clearEls: (Element | null | undefined)[] = [
      track,
      gunEnter,
      gunBtn,
      hudTop,
      hudBottom,
      sfxEl,
      unifiedFlash,
      unifiedBeam,
      revealIndigo,
      revealCyan,
      revealYellow,
      corridorParallax,
      workHeading,
      hudFill,
      ...cardSlots,
    ];
    for (const el of clearEls) {
      if (el) {
        gsap.set(el, { clearProps: 'transform,opacity,clipPath' });
      }
    }
    if (evacRoute) {
      gsap.set(evacRoute, { clearProps: 'strokeDasharray,strokeDashoffset' });
    }
    if (activeLabel && cardTitles.length > 0) {
      activeLabel.textContent = cardTitles[0];
    }
  };
}

function setupExperienceFocusRail(): () => void {
  const listEl = document.querySelector<HTMLElement>('[data-exp-list]');
  const railEl = document.querySelector<HTMLElement>('[data-exp-rail]');
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-exp-row]'));

  if (!listEl || !railEl || rows.length === 0) {
    return () => {};
  }

  listEl.classList.add('has-focus-rail');
  const railYTo = gsap.quickTo(railEl, 'y', { duration: 0.3, ease: 'expo.out' });
  const railScaleYTo = gsap.quickTo(railEl, 'scaleY', { duration: 0.3, ease: 'expo.out' });

  const rowMetrics = new Map<HTMLElement, { top: number; height: number }>();
  let activeRow: HTMLElement = rows[0];

  const measureRows = (): void => {
    const listRect = listEl.getBoundingClientRect();
    rowMetrics.clear();
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      rowMetrics.set(row, {
        top: rect.top - listRect.top,
        height: Math.max(rect.height, 1),
      });
    }
  };

  const focusRow = (targetRow: HTMLElement): void => {
    activeRow = targetRow;
    for (const row of rows) {
      row.classList.toggle('is-focused', row === targetRow);
    }
    const metric = rowMetrics.get(targetRow);
    const offsetTop = metric ? metric.top : 0;
    const height = metric ? metric.height : 1;
    railEl.classList.add('is-active');
    railYTo(offsetTop);
    railScaleYTo(height);
  };

  const handleRefresh = (): void => {
    measureRows();
    focusRow(activeRow);
  };

  measureRows();
  ScrollTrigger.addEventListener('refresh', handleRefresh);

  const triggers: ScrollTrigger[] = [];
  for (const row of rows) {
    const st = ScrollTrigger.create({
      trigger: row,
      start: 'top 60%',
      end: 'bottom 40%',
      onEnter: () => focusRow(row),
      onEnterBack: () => focusRow(row),
    });
    triggers.push(st);
  }

  focusRow(rows[0]);

  return () => {
    ScrollTrigger.removeEventListener('refresh', handleRefresh);
    for (const st of triggers) {
      st.kill();
    }
    rowMetrics.clear();
    listEl.classList.remove('has-focus-rail');
    railEl.classList.remove('is-active');
    for (const row of rows) {
      row.classList.remove('is-focused');
    }
    gsap.set(railEl, { clearProps: 'transform,opacity' });
  };
}

export function initScrollChoreography(): () => void {
  syncPerfToggleButton();
  const routeMode = readRouteMode();

  if (getPerfMode() === 'lite') {
    delete document.documentElement.dataset.tvNavHidden;
    clearProgressBar();
    return () => {};
  }

  let cleaned = false;
  const mm = gsap.matchMedia();

  mm.add('(prefers-reduced-motion: no-preference)', () => {

    const progressBar = document.querySelector<HTMLElement>('[data-nav-progress]');
    if (progressBar) {
      gsap.fromTo(
        progressBar,
        { scaleX: 0 },
        {
          scaleX: 1,
          ease: 'none',
          transformOrigin: 'left center',
          scrollTrigger: {
            trigger: document.documentElement,
            start: 'top top',
            end: 'bottom bottom',
            scrub: 0.25,
          },
        }
      );
    }

    const personaHeadings = Array.from(
      document.querySelectorAll<HTMLElement>('[data-persona-heading]')
    ).filter((heading) => !heading.closest('[data-shot-work-runway]'));
    for (const heading of personaHeadings) {
      gsap.fromTo(
        heading,
        {
          clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)',
          x: -24,
          skewX: -6,
        },
        {
          clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)',
          x: 0,
          skewX: 0,
          duration: 0.68,
          ease: 'expo.out',
          clearProps: 'clipPath,transform',
          scrollTrigger: {
            trigger: heading,
            start: 'top 90%',
            once: true,
          },
        }
      );
    }

    const orbitalRing = document.querySelector<SVGElement>('[data-orbital-ring]');
    if (orbitalRing) {
      gsap.fromTo(
        orbitalRing,
        { rotation: 0 },
        {
          rotation: 240,
          ease: 'none',
          transformOrigin: '50% 50%',
          scrollTrigger: {
            trigger: '#hero',
            start: 'top top',
            end: 'bottom top',
            scrub: 0.8,
          },
        }
      );
    }

    const inkPaths = Array.from(
      document.querySelectorAll<SVGGeometryElement>('[data-heisei-arc], [data-heisei-hairline]')
    );
    for (const path of inkPaths) {
      const length = prepareStrokeDraw(path);
      if (length <= 0) {
        continue;
      }
      const triggerEl = path.closest('[data-scroll-section]') ?? path;
      gsap.to(path, {
        strokeDashoffset: 0,
        ease: 'none',
        scrollTrigger: {
          trigger: triggerEl,
          start: 'top 88%',
          end: 'top 42%',
          scrub: 0.8,
        },
      });
    }

    const crosshairs = Array.from(document.querySelectorAll<SVGElement>('[data-crosshair]'));
    for (const crosshair of crosshairs) {
      const parentSection = crosshair.closest('[data-scroll-section]');
      if (!parentSection) {
        continue;
      }
      gsap.fromTo(
        crosshair,
        { rotation: 0 },
        {
          rotation: 90,
          ease: 'none',
          transformOrigin: '50% 50%',
          scrollTrigger: {
            trigger: parentSection,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.6,
          },
        }
      );
    }

    const projectCards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-project-reveal]')
    ).filter((card) => !card.closest('[data-shot-work-runway]'));
    if (projectCards.length > 0) {
      gsap.set(projectCards, { y: 36, scale: 0.96, rotation: -1.2, opacity: 0 });
      ScrollTrigger.batch(projectCards, {
        start: 'top 88%',
        once: true,
        onEnter: (batch) => {
          gsap.to(batch, {
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
            duration: 0.7,
            ease: 'back.out(1.25)',
            stagger: 0.09,
            overwrite: 'auto',
            clearProps: 'transform,opacity',
          });
        },
      });
    }

    const revealBlocks = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    for (const block of revealBlocks) {
      const rawDelay = block.style.getPropertyValue('--reveal-delay').trim();
      const delaySec = rawDelay.endsWith('ms') ? Number.parseFloat(rawDelay) / 1000 : 0;
      const inHero = block.closest('#hero') !== null;

      if (inHero) {
        gsap.fromTo(
          block,
          { y: 20, x: -8, opacity: 0 },
          {
            y: 0,
            x: 0,
            opacity: 1,
            duration: 0.62,
            delay: Number.isFinite(delaySec) ? delaySec : 0,
            ease: 'expo.out',
            clearProps: 'transform,opacity',
          }
        );
      } else {
        gsap.fromTo(
          block,
          { y: 24, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.62,
            delay: Number.isFinite(delaySec) ? delaySec : 0,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: block,
              start: 'top 88%',
              once: true,
            },
          }
        );
      }
    }

    const evacRoute = document.querySelector<SVGGeometryElement>('[data-evac-route]');
    if (evacRoute && !evacRoute.closest('[data-shot-work-runway]')) {
      const length = prepareStrokeDraw(evacRoute);
      if (length > 0) {
        const viewport = evacRoute.closest('[data-schematic-viewport]') ?? evacRoute;
        gsap.to(evacRoute, {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: viewport,
            start: 'top 82%',
            end: 'center 46%',
            scrub: 0.9,
          },
        });
      }
    }

    const diceSection = document.getElementById('dice-transition');
    if (diceSection) {
      const handBtn = diceSection.querySelector<HTMLElement>('[data-dice-hand]');
      const burstEl = diceSection.querySelector<SVGElement>('[data-dice-burst]');
      const bandIndigo = diceSection.querySelector<SVGElement>('[data-dice-bg-band="indigo"]');
      const bandCyan = diceSection.querySelector<SVGElement>('[data-dice-bg-band="cyan"]');
      const bandHalftone = diceSection.querySelector<SVGElement>('[data-dice-bg-band="halftone"]');
      const arcs = Array.from(diceSection.querySelectorAll<SVGGeometryElement>('[data-dice-arc]'));
      const diceItems = Array.from(diceSection.querySelectorAll<HTMLElement>('[data-dice-item]'));
      const sfxEl = diceSection.querySelector<HTMLElement>('[data-dice-sfx]');

      for (const arc of arcs) {
        prepareStrokeDraw(arc);
      }

      const diceTl = gsap.timeline({
        scrollTrigger: {
          trigger: diceSection,
          start: 'top 95%',
          end: 'bottom 42%',
          scrub: 1.35,
          onEnter: () => {
            gsap.fromTo(
              scrollState,
              { spinBoost: 1.2 },
              { spinBoost: 0, duration: 1.35, ease: 'power3.out', overwrite: 'auto' }
            );
          },
        },
      });

      if (bandIndigo) {
        diceTl.fromTo(
          bandIndigo,
          { scaleX: 0.08, scaleY: 0.72, opacity: 0, svgOrigin: '0 260' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 0.95, ease: 'power3.out' },
          0.2
        );
      }

      if (bandCyan) {
        diceTl.fromTo(
          bandCyan,
          { scaleX: 0.06, scaleY: 0.8, opacity: 0, svgOrigin: '140 240' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 0.9, ease: 'power3.out' },
          0.32
        );
      }

      if (bandHalftone) {
        diceTl.fromTo(
          bandHalftone,
          { scaleX: 0.15, opacity: 0, svgOrigin: '240 230' },
          { scaleX: 1, opacity: 1, duration: 0.85, ease: 'power2.out' },
          0.42
        );
      }

      if (handBtn) {
        diceTl
          .fromTo(
            handBtn,
            { x: -120, y: 12, rotation: -8, opacity: 0 },
            { x: 0, y: 0, rotation: 0, opacity: 1, duration: 0.52, ease: 'power3.out' },
            0
          )
          .to(handBtn, { x: 14, y: -4, rotation: 9, duration: 0.22, ease: 'power3.out' }, 0.52)
          .to(handBtn, { x: 0, y: 0, rotation: 0, duration: 0.42, ease: 'power2.out' }, 0.76);
      }

      if (burstEl) {
        diceTl.fromTo(
          burstEl,
          { scale: 0.2, opacity: 0, svgOrigin: '180 210' },
          { scale: 1, opacity: 1, duration: 0.68, ease: 'power3.out' },
          0.28
        );
      }

      if (arcs.length > 0) {
        diceTl.to(arcs, { strokeDashoffset: 0, duration: 0.95, ease: 'none', stagger: 0.1 }, 0.36);
      }

      diceItems.forEach((die, idx) => {
        const startX = -(120 + idx * 105);
        const startY = 80 - idx * 12;
        const startRot = idx % 2 === 0 ? -220 : 240;
        diceTl.fromTo(
          die,
          { x: startX, y: startY, rotation: startRot, scale: 0.3, opacity: 0 },
          { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 0.82, ease: 'power3.out' },
          0.4 + idx * 0.14
        );
      });

      if (sfxEl) {
        diceTl.fromTo(
          sfxEl,
          { scale: 0.55, rotation: 12, opacity: 0 },
          { scale: 1, rotation: 4, opacity: 1, duration: 0.52, ease: 'back.out(1.6)' },
          0.74
        );
      }
    }

    const abstractDrifts = Array.from(document.querySelectorAll<SVGElement>('[data-abstract-drift]'));
    for (const driftEl of abstractDrifts) {
      const triggerSection = driftEl.closest('[data-scroll-section]') ?? driftEl;
      gsap.fromTo(
        driftEl,
        { xPercent: -4 },
        {
          xPercent: 4,
          ease: 'none',
          scrollTrigger: {
            trigger: triggerSection,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.75,
          },
        }
      );
    }
  });

  mm.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
    const cleanupShotWork = setupShotWorkHorizontal();
    const cleanupScrollSpy = setupActiveNavScrollSpy(
      Boolean(document.querySelector<HTMLElement>('[data-shot-work-runway]')?.dataset.workAnchorProgress)
    );

    const spinBoostTo = gsap.quickTo(scrollState, 'spinBoost', {
      duration: 0.55,
      ease: 'power3.out',
    });

    const lagElements = Array.from(
      document.querySelectorAll<HTMLElement>('[data-velocity-lag]')
    ).filter((el) => !el.closest('[data-shot-work-runway]'));
    const lagYSetters = lagElements.map((el) =>
      gsap.quickTo(el, 'y', { duration: 0.4, ease: 'power3.out' })
    );
    const lagSkewSetters = lagElements.map((el) =>
      gsap.quickTo(el, 'skewY', { duration: 0.42, ease: 'power3.out' })
    );

    const applyVelocity = (rawVelocityPxPerSec: number): void => {
      const normalized = gsap.utils.clamp(-1, 1, rawVelocityPxPerSec / 2200);
      scrollState.velocity = normalized;
      spinBoostTo(normalized);
      const offsetPx = normalized * MAX_VELOCITY_LAG_PX;
      const skewDeg = normalized * MAX_VELOCITY_SKEW_DEG;
      for (const setter of lagYSetters) {
        setter(offsetPx);
      }
      for (const setter of lagSkewSetters) {
        setter(skewDeg);
      }
    };

    const handleScrollEnd = (): void => {
      scrollState.velocity = 0;
      spinBoostTo(0);
      for (const setter of lagYSetters) {
        setter(0);
      }
      for (const setter of lagSkewSetters) {
        setter(0);
      }
    };

    ScrollTrigger.addEventListener('scrollEnd', handleScrollEnd);

    if (routeMode === 'detail') {
      gsap.to(scrollState, {
        x: 2.05,
        y: 0.15,
        z: -2.4,
        scale: 0.72,
        rotXOffset: 0,
        rotYOffset: 0.3,
        duration: 0.9,
        ease: 'power2.out',
        overwrite: 'auto',
      });

      ScrollTrigger.create({
        trigger: 'main',
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          scrollState.progress = self.progress;
          applyVelocity(self.getVelocity());
        },
      });
    } else {
      resetScrollState('home', true);
      updateSkySwatch(0);

      const master = gsap.timeline({
        scrollTrigger: {
          trigger: 'main',
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.75,
          onUpdate: (self) => {
            scrollState.progress = self.progress;
            updateSkySwatch(self.progress);
            applyVelocity(self.getVelocity());
          },
        },
      });

      master
        .to(
          scrollState,
          {
            x: -1.68,
            y: -0.12,
            z: -1.15,
            scale: 0.86,
            rotYOffset: 0.85,
            ease: 'none',
            duration: 0.45,
          },
          0
        )
        .to(
          scrollState,
          {
            x: 0.55,
            y: -0.22,
            z: -1.45,
            scale: 0.8,
            rotYOffset: 1.55,
            ease: 'none',
            duration: 0.55,
          },
          0.45
        );
    }

    const cleanupHeroTv = setupHeroTvZoom();

    const cleanupFocusRail = setupExperienceFocusRail();
    const cleanupCardTilt = bindCardTilt();
    const cleanupMagnetic = bindMagneticHover();

    ScrollTrigger.refresh();

    return () => {
      ScrollTrigger.removeEventListener('scrollEnd', handleScrollEnd);
      cleanupShotWork();
      cleanupScrollSpy();
      cleanupHeroTv();
      cleanupFocusRail();
      cleanupCardTilt();
      cleanupMagnetic();
      for (const el of lagElements) {
        gsap.set(el, { clearProps: 'transform' });
      }
      scrollState.velocity = 0;
      scrollState.spinBoost = 0;
    };
  });

  mm.add('(max-width: 767px) and (prefers-reduced-motion: no-preference)', () => {
    const runwayHeading = document.querySelector<HTMLElement>('[data-shot-work-runway] [data-persona-heading]');
    if (runwayHeading) {
      gsap.fromTo(
        runwayHeading,
        {
          clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)',
          x: -24,
          skewX: -6,
        },
        {
          clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)',
          x: 0,
          skewX: 0,
          duration: 0.68,
          ease: 'expo.out',
          clearProps: 'clipPath,transform',
          scrollTrigger: {
            trigger: runwayHeading,
            start: 'top 90%',
            once: true,
          },
        }
      );
    }

    const mobileProjectCards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-shot-work-runway] [data-project-reveal]')
    );
    if (mobileProjectCards.length > 0) {
      gsap.set(mobileProjectCards, { y: 36, scale: 0.96, rotation: -1.2, opacity: 0 });
      ScrollTrigger.batch(mobileProjectCards, {
        start: 'top 88%',
        once: true,
        onEnter: (batch) => {
          gsap.to(batch, {
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
            duration: 0.7,
            ease: 'back.out(1.25)',
            stagger: 0.09,
            overwrite: 'auto',
            clearProps: 'transform,opacity',
          });
        },
      });
    }

    const mobileEvacRoute = document.querySelector<SVGGeometryElement>(
      '[data-shot-work-runway] [data-evac-route]'
    );
    if (mobileEvacRoute) {
      const length = prepareStrokeDraw(mobileEvacRoute);
      if (length > 0) {
        const viewport = mobileEvacRoute.closest('[data-schematic-viewport]') ?? mobileEvacRoute;
        gsap.to(mobileEvacRoute, {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: viewport,
            start: 'top 82%',
            end: 'center 46%',
            scrub: 0.9,
          },
        });
      }
    }

    const shotSection = document.getElementById('shot-transition');
    if (shotSection) {
      const gunEnter = shotSection.querySelector<HTMLElement>('[data-shot-gun-enter]');
      const gunBtn = shotSection.querySelector<HTMLElement>('[data-shot-gun]');
      const hudTop = shotSection.querySelector<HTMLElement>('[data-shot-hud-top]');
      const hudBottom = shotSection.querySelector<HTMLElement>('[data-shot-hud-bottom]');
      const flashEl = shotSection.querySelector<SVGElement>('[data-shot-flash]');
      const sfxEl = shotSection.querySelector<HTMLElement>('[data-shot-sfx]');
      const waveYellow = shotSection.querySelector<SVGElement>('[data-shot-wave="yellow"]');
      const waveCyan = shotSection.querySelector<SVGElement>('[data-shot-wave="cyan"]');
      const waveIndigo = shotSection.querySelector<SVGElement>('[data-shot-wave="indigo"]');

      const shotTl = gsap.timeline({
        scrollTrigger: {
          trigger: shotSection,
          start: 'top 64%',
          toggleActions: 'play none none reverse',
          onEnter: () => {
            gsap.fromTo(
              scrollState,
              { spinBoost: 1.35 },
              { spinBoost: 0, delay: 0.62, duration: 1.8, ease: 'power2.out', overwrite: 'auto' }
            );
          },
        },
      });

      if (gunEnter) {
        shotTl.fromTo(
          gunEnter,
          { x: -80, opacity: 0 },
          { x: 0, opacity: 1, duration: 0.42, ease: 'power3.out' },
          0
        );
      }

      if (gunBtn) {
        shotTl
          .to(gunBtn, { x: -26, rotation: -4.5, duration: 0.22, ease: 'power3.out' }, 0.62)
          .to(gunBtn, { x: 5, rotation: 1, duration: 0.3, ease: 'power2.inOut' }, 0.84)
          .to(gunBtn, { x: 0, rotation: 0, duration: 0.55, ease: 'power3.out' }, 1.14);
      }

      if (hudTop) {
        shotTl.fromTo(
          hudTop,
          { y: 12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' },
          0.12
        );
      }

      if (hudBottom) {
        shotTl.fromTo(
          hudBottom,
          { y: 12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' },
          0.2
        );
      }

      if (flashEl) {
        shotTl
          .fromTo(
            flashEl,
            { scale: 0.08, opacity: 0, svgOrigin: '520 340' },
            { scale: 1.28, opacity: 1, duration: 0.24, ease: 'power3.out' },
            0.62
          )
          .to(flashEl, { scale: 0.9, opacity: 0.92, duration: 0.62, ease: 'power2.out' }, 0.86);
      }

      if (waveIndigo) {
        shotTl.fromTo(
          waveIndigo,
          { scaleX: 0.12, scaleY: 0.08, opacity: 0, svgOrigin: '520 340' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 1.2, ease: 'power3.out' },
          0.64
        );
      }

      if (waveCyan) {
        shotTl.fromTo(
          waveCyan,
          { scaleX: 0.08, scaleY: 0.05, opacity: 0, svgOrigin: '520 340' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 1.3, ease: 'power3.out' },
          0.78
        );
      }

      if (waveYellow) {
        shotTl.fromTo(
          waveYellow,
          { scaleX: 0.08, scaleY: 0.05, opacity: 0, svgOrigin: '520 340' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 1.35, ease: 'power3.out' },
          0.92
        );
      }

      if (sfxEl) {
        shotTl.fromTo(
          sfxEl,
          { scale: 0.55, rotation: -12, opacity: 0 },
          { scale: 1, rotation: -4, opacity: 1, duration: 0.72, ease: 'back.out(1.65)' },
          0.7
        );
      }
    }

    const cleanupMobileScrollSpy = setupActiveNavScrollSpy(false);

    const spinBoostTo = gsap.quickTo(scrollState, 'spinBoost', {
      duration: 0.6,
      ease: 'power3.out',
    });

    const handleScrollEnd = (): void => {
      scrollState.velocity = 0;
      spinBoostTo(0);
    };

    ScrollTrigger.addEventListener('scrollEnd', handleScrollEnd);

    if (routeMode === 'detail') {
      gsap.to(scrollState, {
        x: 0,
        y: 0.55,
        z: -2.2,
        scale: 0.52,
        rotXOffset: 0,
        rotYOffset: 0.2,
        duration: 0.9,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    } else {
      resetScrollState('home', false);
      updateSkySwatch(0);

      gsap.to(scrollState, {
        x: 0,
        y: -0.35,
        z: -1.45,
        scale: 0.6,
        rotYOffset: 1.1,
        ease: 'none',
        scrollTrigger: {
          trigger: 'main',
          start: 'top top',
          end: 'bottom bottom',
          scrub: 1.1,
          onUpdate: (self) => {
            scrollState.progress = self.progress;
            const normalized = gsap.utils.clamp(-1, 1, self.getVelocity() / 2400);
            scrollState.velocity = normalized;
            spinBoostTo(normalized);
            updateSkySwatch(self.progress);
          },
        },
      });
    }

    const heroSection = document.getElementById('hero');
    if (heroSection) {
      const heroText = heroSection.querySelector<HTMLElement>('[data-hero-text]');
      if (heroText) {
        gsap.to(heroText, {
          y: -14,
          opacity: 0.72,
          ease: 'none',
          scrollTrigger: {
            trigger: heroSection,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.9,
          },
        });
      }
    }

    return () => {
      ScrollTrigger.removeEventListener('scrollEnd', handleScrollEnd);
      cleanupMobileScrollSpy();
      scrollState.velocity = 0;
      scrollState.spinBoost = 0;
    };
  });

  mm.add('(prefers-reduced-motion: reduce)', () => {
    delete document.documentElement.dataset.tvNavHidden;
    resetScrollState(routeMode, window.innerWidth >= 768);
    clearProgressBar();
  });

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    void document.fonts.ready.then(() => {
      if (!cleaned && getPerfMode() === 'aero') {
        ScrollTrigger.refresh();
      }
    });
  }

  return () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    mm.revert();
    for (const st of ScrollTrigger.getAll()) {
      st.kill();
    }
  };
}

function teardownCurrent(): void {
  if (currentCleanup) {
    currentCleanup();
    currentCleanup = null;
  }
}

function runInitialBootIntro(): void {
  const root = document.documentElement;
  if (window.__habibIntroPlayed) {
    delete root.dataset.bootIntro;
    return;
  }
  window.__habibIntroPlayed = true;

  const bootEl = document.getElementById('site-boot-intro');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!bootEl || getPerfMode() !== 'aero' || reduced) {
    delete root.dataset.bootIntro;
    return;
  }

  root.dataset.bootIntro = 'active';
  const pctEl = bootEl.querySelector<HTMLElement>('[data-boot-pct]');
  const barEl = bootEl.querySelector<HTMLElement>('[data-boot-bar]');

  const proxy = { pct: 0 };
  const progressTween = gsap.to(proxy, {
    pct: 100,
    duration: 1.15,
    ease: 'power2.inOut',
    onUpdate: () => {
      const clamped = Math.round(gsap.utils.clamp(0, 100, proxy.pct));
      if (pctEl) {
        pctEl.textContent = `${String(clamped).padStart(2, '0')}%`;
      }
      if (barEl) {
        barEl.style.transform = `scaleX(${(clamped / 100).toFixed(3)})`;
      }
    },
  });

  let finished = false;
  let exitTimerId: number | null = null;
  let powerOffTimerId: number | null = null;
  let failsafeTimerId: number | null = null;
  let autoFinishTimerId: number | null = null;
  const abort = new AbortController();

  const finishIntro = (): void => {
    if (finished) {
      return;
    }
    finished = true;
    abort.abort();
    progressTween.kill();
    if (autoFinishTimerId !== null) {
      window.clearTimeout(autoFinishTimerId);
      autoFinishTimerId = null;
    }
    if (failsafeTimerId !== null) {
      window.clearTimeout(failsafeTimerId);
      failsafeTimerId = null;
    }

    if (pctEl) {
      pctEl.textContent = '100%';
    }
    if (barEl) {
      barEl.style.transform = 'scaleX(1)';
    }

    bootEl.classList.add('is-exiting');
    root.dataset.tvPowerOn = 'true';

    gsap.fromTo(
      scrollState,
      { spinBoost: 1.2 },
      { spinBoost: 0, duration: 0.85, ease: 'power3.out', overwrite: 'auto' }
    );

    exitTimerId = window.setTimeout(() => {
      delete root.dataset.bootIntro;
      bootEl.classList.remove('is-exiting');
      bootEl.dataset.done = 'true';
      exitTimerId = null;
    }, 520);

    powerOffTimerId = window.setTimeout(() => {
      delete root.dataset.tvPowerOn;
      powerOffTimerId = null;
    }, 1050);
  };

  autoFinishTimerId = window.setTimeout(finishIntro, 1220);
  failsafeTimerId = window.setTimeout(() => {
    finishIntro();
    delete root.dataset.bootIntro;
    bootEl.classList.remove('is-exiting');
    if (exitTimerId !== null) {
      window.clearTimeout(exitTimerId);
      exitTimerId = null;
    }
    if (powerOffTimerId !== null) {
      window.clearTimeout(powerOffTimerId);
      powerOffTimerId = null;
    }
    delete root.dataset.tvPowerOn;
  }, 2600);

  bootEl.addEventListener('click', finishIntro, { signal: abort.signal });
  window.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        finishIntro();
      }
    },
    { signal: abort.signal }
  );
}

export function setupScrollChoreographyLifecycle(): void {
  if (lifecycleBound) {
    return;
  }
  lifecycleBound = true;

  document.addEventListener('astro:before-preparation', (event) => {
    handleRouteBeforePreparation(event);
  });

  document.addEventListener('astro:before-swap', () => {
    teardownWidgets();
    teardownCurrent();
  });

  document.addEventListener('astro:after-swap', () => {
    syncPerfAttribute();
    syncThemeAttribute();
  });

  document.addEventListener('astro:page-load', () => {
    triggerRouteWipeLeave();
    syncPerfAttribute();
    syncThemeAttribute();
    bindPerfToggle();
    bindThemeToggles();
    bindInteractiveWidgets();
    teardownCurrent();
    currentCleanup = initScrollChoreography();
  });

  window.addEventListener(PERF_CHANGE_EVENT, (event: Event) => {
    const customEvent = event as CustomEvent<PerfModeChangeDetail>;
    const mode = customEvent.detail?.mode ?? getPerfMode();
    syncPerfToggleButton();

    teardownCurrent();
    if (mode === 'aero') {
      currentCleanup = initScrollChoreography();
    } else {
      clearProgressBar();
    }
  });

  syncPerfAttribute();
  syncThemeAttribute();
  runInitialBootIntro();
  bindPerfToggle();
  bindThemeToggles();
}
