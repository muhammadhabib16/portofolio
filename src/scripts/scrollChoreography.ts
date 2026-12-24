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
import { syncThemeAttribute, syncThemeToggleButtons, toggleThemeMode } from './themeMode';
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

function bindInteractiveWidgets(): void {
  teardownWidgets();
  widgetAbort = new AbortController();
  const { signal } = widgetAbort;

  // 1. Staggered Physical Folder Deck (works in BOTH MODE: AERO & MODE: LITE)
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

  // 2. 1-Click Copy Email + Persona Toast (works in BOTH MODE: AERO & MODE: LITE)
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

  // 3. Mobile Navigation Drawer (works in BOTH MODE: AERO & MODE: LITE)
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

  // 4. Interactive Gun-Shot Replay Trigger (click pistol or FIRE TRIGGER button)
  const shotSection = document.getElementById('shot-transition');
  if (shotSection) {
    const gunBtn = shotSection.querySelector<HTMLElement>('[data-shot-gun]');
    const fireBtn = shotSection.querySelector<HTMLElement>('[data-shot-fire-btn]');
    const flashEl = shotSection.querySelector<SVGElement>('[data-shot-flash]');
    const sfxEl = shotSection.querySelector<HTMLElement>('[data-shot-sfx]');
    const waveYellow = shotSection.querySelector<SVGElement>('[data-shot-wave="yellow"]');
    const waveCyan = shotSection.querySelector<SVGElement>('[data-shot-wave="cyan"]');
    const waveIndigo = shotSection.querySelector<SVGElement>('[data-shot-wave="indigo"]');

    const playFireBurst = (): void => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (getPerfMode() !== 'aero' || reduced) {
        return;
      }

      if (gunBtn) {
        gsap.fromTo(
          gunBtn,
          { x: 0, y: 0, rotation: 0 },
          {
            keyframes: [
              { x: -26, y: -18, rotation: -9, duration: 0.08, ease: 'power4.out' },
              { x: 4, y: 2, rotation: 1.5, duration: 0.14, ease: 'power2.out' },
              { x: 0, y: 0, rotation: 0, duration: 0.24, ease: 'expo.out' },
            ],
            overwrite: 'auto',
          }
        );
      }

      if (flashEl) {
        gsap.fromTo(
          flashEl,
          { scale: 0.12, opacity: 0, svgOrigin: '450 287' },
          {
            keyframes: [
              { scale: 1.25, opacity: 1, duration: 0.09, ease: 'power4.out' },
              { scale: 0.92, opacity: 0.9, duration: 0.22, ease: 'power2.out' },
            ],
            overwrite: 'auto',
          }
        );
      }

      const burstWaves: readonly { el: SVGElement | null; delay: number; dur: number }[] = [
        { el: waveYellow, delay: 0.0, dur: 0.34 },
        { el: waveCyan, delay: 0.04, dur: 0.44 },
        { el: waveIndigo, delay: 0.08, dur: 0.54 },
      ];
      for (const w of burstWaves) {
        if (!w.el) {
          continue;
        }
        gsap.fromTo(
          w.el,
          { scale: 0.08, opacity: 0.25, svgOrigin: '450 287' },
          {
            scale: 1,
            opacity: 1,
            delay: w.delay,
            duration: w.dur,
            ease: 'expo.out',
            overwrite: 'auto',
          }
        );
      }

      if (sfxEl) {
        gsap.fromTo(
          sfxEl,
          { scale: 0.62, rotation: -14, opacity: 0.2 },
          {
            scale: 1,
            rotation: -4,
            opacity: 1,
            duration: 0.32,
            ease: 'back.out(2.2)',
            overwrite: 'auto',
          }
        );
      }

      // Spin impulse on the persistent 3D optical CD
      gsap.fromTo(
        scrollState,
        { spinBoost: 1.9 },
        { spinBoost: 0, duration: 0.85, ease: 'power3.out', overwrite: 'auto' }
      );
    };

    if (gunBtn) {
      gunBtn.addEventListener('click', playFireBurst, { signal });
    }
    if (fireBtn) {
      fireBtn.addEventListener('click', playFireBurst, { signal });
    }
  }

  // 5. Interactive Dice Toss Replay (click hand or ROLL DICE button)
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
        { el: bandIndigo, origin: '0 260', delay: 0, dur: 0.56 },
        { el: bandCyan, origin: '140 240', delay: 0.05, dur: 0.52 },
        { el: bandHalftone, origin: '240 230', delay: 0.09, dur: 0.48 },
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
            ease: 'expo.out',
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
              { x: -18, y: 8, rotation: -7, duration: 0.1, ease: 'power2.in' },
              { x: 14, y: -4, rotation: 9, duration: 0.14, ease: 'power4.out' },
              { x: 0, y: 0, rotation: 0, duration: 0.28, ease: 'expo.out' },
            ],
            overwrite: 'auto',
          }
        );
      }

      if (burstEl) {
        gsap.fromTo(
          burstEl,
          { scale: 0.45, opacity: 0.35, svgOrigin: '180 210' },
          { scale: 1, opacity: 1, duration: 0.46, ease: 'back.out(1.6)', overwrite: 'auto' }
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
            delay: idx * 0.055,
            duration: 0.68,
            ease: 'back.out(1.35)',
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
            duration: 0.34,
            ease: 'back.out(2.2)',
            overwrite: 'auto',
          }
        );
      }

      gsap.fromTo(
        scrollState,
        { spinBoost: 1.65 },
        { spinBoost: 0, duration: 0.85, ease: 'power3.out', overwrite: 'auto' }
      );
    };

    if (handBtn) {
      handBtn.addEventListener('click', playDiceRoll, { signal });
    }
    if (rollBtn) {
      rollBtn.addEventListener('click', playDiceRoll, { signal });
    }
  }

  // 6. Interactive Retro CRT TV Controls (scroll-to-expand cue & rotary channel dial)
  const tvRunway = document.querySelector<HTMLElement>('[data-hero-tv-runway]');
  if (tvRunway) {
    const expandBtn = tvRunway.querySelector<HTMLElement>('[data-tv-expand-btn]');
    const knobBtn = tvRunway.querySelector<HTMLElement>('[data-tv-knob]');
    const osdEl = tvRunway.querySelector<HTMLElement>('[data-tv-osd]');
    const crtFxEl = tvRunway.querySelector<HTMLElement>('[data-tv-crt-fx]');

    if (expandBtn) {
      expandBtn.addEventListener(
        'click',
        () => {
          const runwayTop = tvRunway.getBoundingClientRect().top + window.scrollY;
          const targetY =
            runwayTop + Math.max(0, tvRunway.offsetHeight - window.innerHeight) * 0.85;
          window.scrollTo({ top: targetY, behavior: 'smooth' });
          gsap.fromTo(
            scrollState,
            { spinBoost: 1.1 },
            { spinBoost: 0, duration: 0.75, ease: 'power3.out', overwrite: 'auto' }
          );
        },
        { signal }
      );
    }

    if (knobBtn) {
      const channels = [
        'CH 04 // HABIBDEV',
        'CH 01 // PADANG-ID',
        'CH 07 // MIDNIGHT',
        'VIDEO-1 // ASTRO',
      ] as const;
      let channelIdx = 0;
      let flickerTimer: number | null = null;

      knobBtn.addEventListener(
        'click',
        () => {
          channelIdx = (channelIdx + 1) % channels.length;
          if (osdEl) {
            osdEl.textContent = channels[channelIdx];
          }
          if (crtFxEl) {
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
          }
        },
        { signal }
      );
    }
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

function setupActiveNavScrollSpy(): () => void {
  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-nav-section]'));
  if (navLinks.length === 0) {
    return () => {};
  }

  const setActive = (activeId: string | null): void => {
    for (const link of navLinks) {
      link.classList.toggle('is-active', activeId !== null && link.dataset.navSection === activeId);
    }
  };

  if (readRouteMode() !== 'home') {
    setActive(null);
    return () => {};
  }

  const triggers: ScrollTrigger[] = [];
  for (const link of navLinks) {
    const sectionId = link.dataset.navSection;
    if (!sectionId) {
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
      onEnter: () => setActive(sectionId),
      onEnterBack: () => setActive(sectionId),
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
        onEnter: () => setActive(null),
        onEnterBack: () => setActive(null),
      })
    );
  }

  return () => {
    for (const st of triggers) {
      st.kill();
    }
    setActive(null);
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

  // Snap layers cleanly to their entry parking side before starting the transition
  wipe.classList.remove('is-entering', 'is-leaving');
  wipe.dataset.dir = direction;
  void wipe.offsetWidth;
  wipe.classList.add('is-entering');

  // Subtle kinetic spin impulse on the persistent 3D optical CD
  gsap.fromTo(
    scrollState,
    { spinBoost: direction === 'back' ? -1.4 : 1.4 },
    { spinBoost: 0, duration: 0.9, ease: 'power3.out', overwrite: 'auto' }
  );

  // Outgoing content subtle lift & settle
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

  // Wait until the 3-layer curtain fully covers the viewport before DOM swap
  if (typeof prepEvent.loader === 'function') {
    const originalLoader = prepEvent.loader;
    prepEvent.loader = async () => {
      await Promise.all([originalLoader(), waitMs(ROUTE_WIPE_ENTER_WAIT_MS)]);
    };
  }

  // Safety auto-clear in case navigation is aborted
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

  const measure = (): void => {
    const prevShellTransform = shell.style.transform;
    const prevShellOrigin = shell.style.transformOrigin;
    const prevContentTransform = heroContent.style.transform;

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
      0.3,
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

    if (t >= 0.995) {
      heroContent.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    } else {
      const heroScale = heroMinScale + (1 - heroMinScale) * t;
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

  // Sync immediately if page loads already scrolled
  const initialProgress = zoomTween.scrollTrigger?.progress ?? 0;
  if (initialProgress > 0) {
    zoomProxy.p = initialProgress;
    applyProgress(initialProgress, true);
  }

  return () => {
    zoomTween.scrollTrigger?.kill();
    zoomTween.kill();
    scrollState.occluded = false;
    stage.removeAttribute('data-tv-ready');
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

  // --- Shared Branch: Persona Kinetic Reveals & SVG Choreography ---
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    // 1. Vibrant Optical Scroll Progress Bar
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

    // 2. Persona Diagonal Clip-Path Cut-In for Section Headings
    const personaHeadings = Array.from(
      document.querySelectorAll<HTMLElement>('[data-persona-heading]')
    );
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

    // 3. Kinetic Ribbon Scroll Scrub (supports multiple ribbons & reverse direction)
    const kineticTracks = Array.from(document.querySelectorAll<HTMLElement>('[data-kinetic-track]'));
    for (const track of kineticTracks) {
      const isReverse = track.dataset.kineticDir === 'reverse';
      gsap.fromTo(
        track,
        { xPercent: isReverse ? -14 : 0 },
        {
          xPercent: isReverse ? 0 : -18,
          ease: 'none',
          scrollTrigger: {
            trigger: track,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.55,
          },
        }
      );
    }

    // 4. Orbital Disc Ring Scrub Rotation (Hero)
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

    // 5. Heisei SVG Ink-Draw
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

    // 6. Corner '+' Crosshair Rotation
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

    // 7. Persona-Energy Folder Card Arrival (springy pop + subtle tilt settle)
    const projectCards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-project-reveal]')
    );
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

    // 8. Sharp Editorial Arrival for non-project blocks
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

    // 9. SiagaPadang Scroll-Scrubbed Evacuation Route SVG
    const evacRoute = document.querySelector<SVGGeometryElement>('[data-evac-route]');
    if (evacRoute) {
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

    // 9b. Persona Gun-Shot Color Transition Timeline (before Selected Work)
    const shotSection = document.getElementById('shot-transition');
    if (shotSection) {
      const gunBtn = shotSection.querySelector<HTMLElement>('[data-shot-gun]');
      const flashEl = shotSection.querySelector<SVGElement>('[data-shot-flash]');
      const sfxEl = shotSection.querySelector<HTMLElement>('[data-shot-sfx]');
      const waveYellow = shotSection.querySelector<SVGElement>('[data-shot-wave="yellow"]');
      const waveCyan = shotSection.querySelector<SVGElement>('[data-shot-wave="cyan"]');
      const waveIndigo = shotSection.querySelector<SVGElement>('[data-shot-wave="indigo"]');

      const shotTl = gsap.timeline({
        scrollTrigger: {
          trigger: shotSection,
          start: 'top 90%',
          end: 'top 30%',
          scrub: 0.45,
          onEnter: () => {
            gsap.fromTo(
              scrollState,
              { spinBoost: 1.35 },
              { spinBoost: 0, duration: 0.9, ease: 'power3.out', overwrite: 'auto' }
            );
          },
        },
      });

      if (gunBtn) {
        shotTl
          .fromTo(
            gunBtn,
            { x: -110, y: -12, rotation: -8, opacity: 0 },
            { x: 0, y: 0, rotation: 0, opacity: 1, duration: 0.34, ease: 'power3.out' },
            0
          )
          .to(gunBtn, { x: -26, y: -18, rotation: -9, duration: 0.12, ease: 'power4.out' }, 0.36)
          .to(gunBtn, { x: 0, y: 0, rotation: 0, duration: 0.28, ease: 'power2.out' }, 0.5);
      }

      if (flashEl) {
        shotTl.fromTo(
          flashEl,
          { scale: 0.08, opacity: 0, svgOrigin: '450 287' },
          { scale: 1.15, opacity: 1, duration: 0.14, ease: 'power4.out' },
          0.36
        );
        shotTl.to(flashEl, { scale: 0.85, opacity: 0.9, duration: 0.22 }, 0.5);
      }

      if (waveYellow) {
        shotTl.fromTo(
          waveYellow,
          { scale: 0.06, opacity: 0, svgOrigin: '450 287' },
          { scale: 1, opacity: 1, duration: 0.38, ease: 'power3.out' },
          0.38
        );
      }

      if (waveCyan) {
        shotTl.fromTo(
          waveCyan,
          { scale: 0.06, opacity: 0, svgOrigin: '450 287' },
          { scale: 1, opacity: 1, duration: 0.44, ease: 'power3.out' },
          0.42
        );
      }

      if (waveIndigo) {
        shotTl.fromTo(
          waveIndigo,
          { scale: 0.06, opacity: 0, svgOrigin: '450 287' },
          { scale: 1, opacity: 1, duration: 0.48, ease: 'power3.out' },
          0.46
        );
      }

      if (sfxEl) {
        shotTl.fromTo(
          sfxEl,
          { scale: 0.55, rotation: -12, opacity: 0 },
          { scale: 1, rotation: -4, opacity: 1, duration: 0.3, ease: 'back.out(1.8)' },
          0.42
        );
      }
    }

    // 9c. Full-Bleed Mixed-Media Dice Toss Transition (between Selected Work & Tech Stack)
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
          start: 'top 90%',
          end: 'top 22%',
          scrub: 0.48,
          onEnter: () => {
            gsap.fromTo(
              scrollState,
              { spinBoost: 1.25 },
              { spinBoost: 0, duration: 0.9, ease: 'power3.out', overwrite: 'auto' }
            );
          },
        },
      });

      if (bandIndigo) {
        diceTl.fromTo(
          bandIndigo,
          { scaleX: 0.08, scaleY: 0.72, opacity: 0, svgOrigin: '0 260' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 0.62, ease: 'power3.out' },
          0.14
        );
      }

      if (bandCyan) {
        diceTl.fromTo(
          bandCyan,
          { scaleX: 0.06, scaleY: 0.8, opacity: 0, svgOrigin: '140 240' },
          { scaleX: 1, scaleY: 1, opacity: 1, duration: 0.56, ease: 'power3.out' },
          0.2
        );
      }

      if (bandHalftone) {
        diceTl.fromTo(
          bandHalftone,
          { scaleX: 0.15, opacity: 0, svgOrigin: '240 230' },
          { scaleX: 1, opacity: 1, duration: 0.54, ease: 'power2.out' },
          0.24
        );
      }

      if (handBtn) {
        diceTl
          .fromTo(
            handBtn,
            { x: -120, y: 12, rotation: -8, opacity: 0 },
            { x: 0, y: 0, rotation: 0, opacity: 1, duration: 0.32, ease: 'power3.out' },
            0
          )
          .to(handBtn, { x: 14, y: -4, rotation: 9, duration: 0.14, ease: 'power4.out' }, 0.32)
          .to(handBtn, { x: 0, y: 0, rotation: 0, duration: 0.24, ease: 'power2.out' }, 0.46);
      }

      if (burstEl) {
        diceTl.fromTo(
          burstEl,
          { scale: 0.2, opacity: 0, svgOrigin: '180 210' },
          { scale: 1, opacity: 1, duration: 0.4, ease: 'power3.out' },
          0.18
        );
      }

      if (arcs.length > 0) {
        diceTl.to(arcs, { strokeDashoffset: 0, duration: 0.56, ease: 'none', stagger: 0.06 }, 0.24);
      }

      diceItems.forEach((die, idx) => {
        const startX = -(120 + idx * 105);
        const startY = 80 - idx * 12;
        const startRot = idx % 2 === 0 ? -220 : 240;
        diceTl.fromTo(
          die,
          { x: startX, y: startY, rotation: startRot, scale: 0.3, opacity: 0 },
          { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 0.46, ease: 'power3.out' },
          0.26 + idx * 0.07
        );
      });

      if (sfxEl) {
        diceTl.fromTo(
          sfxEl,
          { scale: 0.55, rotation: 12, opacity: 0 },
          { scale: 1, rotation: 4, opacity: 1, duration: 0.3, ease: 'back.out(1.8)' },
          0.44
        );
      }
    }

    // 10. Metalheart Abstract Interlude Horizontal Scrub Drift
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

    // 11. Active Navigation Scroll-Spy (640px+ including tablets)
    const cleanupScrollSpy = setupActiveNavScrollSpy();
    return () => {
      cleanupScrollSpy();
    };
  });

  // --- Desktop Branch (>= 768px) ---
  mm.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
    const spinBoostTo = gsap.quickTo(scrollState, 'spinBoost', {
      duration: 0.55,
      ease: 'power3.out',
    });

    // Persona Velocity Skew + Lag Micro-Physics (desktop only)
    const lagElements = Array.from(document.querySelectorAll<HTMLElement>('[data-velocity-lag]'));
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

    // Master 3D Optical CD Scroll Proxy Timeline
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

    // Hero Inside Retro CRT TV -> Smooth Lockstep Scroll Expansion
    const cleanupHeroTv = setupHeroTvZoom();

    const cleanupFocusRail = setupExperienceFocusRail();
    const cleanupCardTilt = bindCardTilt();
    const cleanupMagnetic = bindMagneticHover();

    return () => {
      ScrollTrigger.removeEventListener('scrollEnd', handleScrollEnd);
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

  // --- Mobile Branch (< 768px) ---
  mm.add('(max-width: 767px) and (prefers-reduced-motion: no-preference)', () => {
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
      scrollState.velocity = 0;
      scrollState.spinBoost = 0;
    };
  });

  // --- Reduced Motion Branch ---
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
    duration: 0.54,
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

  autoFinishTimerId = window.setTimeout(finishIntro, 560);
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
  }, 1900);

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
