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
import { resetScrollState, scrollState, type RouteMode } from './scrollProxy';

gsap.registerPlugin(ScrollTrigger);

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

  for (const card of cards) {
    gsap.set(card, { transformPerspective: 1000, transformStyle: 'preserve-3d' });

    const rotateXTo = gsap.quickTo(card, 'rotateX', { duration: 0.3, ease: 'power2.out' });
    const rotateYTo = gsap.quickTo(card, 'rotateY', { duration: 0.3, ease: 'power2.out' });

    card.addEventListener(
      'pointerenter',
      () => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        card.style.willChange = 'transform';
      },
      { signal, passive: true }
    );

    card.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        const rect = card.getBoundingClientRect();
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
        rotateXTo(0);
        rotateYTo(0);
        card.style.willChange = '';
      },
      { signal, passive: true }
    );
  }

  return () => {
    abort.abort();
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

  for (const el of targets) {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.28, ease: 'power3.out' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.28, ease: 'power3.out' });

    el.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
        if (getPerfMode() !== 'aero') {
          return;
        }
        const rect = el.getBoundingClientRect();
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
        xTo(0);
        yTo(0);
      },
      { signal, passive: true }
    );
  }

  return () => {
    abort.abort();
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

  const focusRow = (targetRow: HTMLElement): void => {
    for (const row of rows) {
      row.classList.toggle('is-focused', row === targetRow);
    }
    const listRect = listEl.getBoundingClientRect();
    const rowRect = targetRow.getBoundingClientRect();
    const offsetTop = rowRect.top - listRect.top;
    railEl.classList.add('is-active');
    railYTo(offsetTop);
    railScaleYTo(Math.max(rowRect.height, 1));
  };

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
    for (const st of triggers) {
      st.kill();
    }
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

    // 3. Kinetic Ribbon Scroll Scrub
    const kineticTrack = document.querySelector<HTMLElement>('[data-kinetic-track]');
    if (kineticTrack) {
      gsap.fromTo(
        kineticTrack,
        { xPercent: 0 },
        {
          xPercent: -18,
          ease: 'none',
          scrollTrigger: {
            trigger: kineticTrack,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.7,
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

    // 10. Active Navigation Scroll-Spy (640px+ including tablets)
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
          scrub: 1.0,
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

    // Hero Multi-Depth Parallax (text + floating CRT editorial card)
    const heroSection = document.getElementById('hero');
    if (heroSection) {
      const heroText = heroSection.querySelector<HTMLElement>('[data-hero-text]');
      const heroArt = heroSection.querySelector<HTMLElement>('[data-hero-art]');

      const heroTl = gsap.timeline({
        scrollTrigger: {
          trigger: heroSection,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.85,
        },
      });

      if (heroText) {
        heroTl.to(heroText, { y: -34, opacity: 0.45, ease: 'none' }, 0);
      }
      if (heroArt) {
        heroTl.to(heroArt, { y: -56, rotation: 4, ease: 'none' }, 0);
      }
    }

    const cleanupFocusRail = setupExperienceFocusRail();
    const cleanupCardTilt = bindCardTilt();
    const cleanupMagnetic = bindMagneticHover();

    return () => {
      ScrollTrigger.removeEventListener('scrollEnd', handleScrollEnd);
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
  });

  document.addEventListener('astro:page-load', () => {
    triggerRouteWipeLeave();
    syncPerfAttribute();
    bindPerfToggle();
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
  bindPerfToggle();
}
