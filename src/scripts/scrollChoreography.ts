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

const SECTION_HUD_MAP: readonly { id: string; label: string }[] = [
  { id: 'hero', label: 'LAYER_01 // HERO' },
  { id: 'work', label: 'LAYER_02 // WORK' },
  { id: 'log', label: 'LAYER_03 // LOG' },
  { id: 'connect', label: 'LAYER_04 // CONNECT' },
];

const HERO_TILE_PARALLAX_DESKTOP: readonly number[] = [-14, -24, -34];
const HERO_TILE_PARALLAX_MOBILE: readonly number[] = [-6, -10, -14];
const MAX_TILT_DEG = 3.5;
const MAX_VELOCITY_LAG_PX = 6;

let lifecycleBound = false;
let sessionStartMs = Date.now();
let toggleAbort: AbortController | null = null;
let currentCleanup: (() => void) | null = null;

function readRouteMode(): RouteMode {
  return document.body.getAttribute('data-route-mode') === 'detail' ? 'detail' : 'home';
}

function formatElapsedTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `▶ ${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function startSessionTimer(): () => void {
  const timerEl = document.getElementById('session-timer');
  if (!timerEl) {
    return () => {};
  }

  const update = (): void => {
    const elapsedSec = (Date.now() - sessionStartMs) / 1000;
    timerEl.textContent = formatElapsedTime(elapsedSec);
  };

  update();
  const intervalId = window.setInterval(update, 1000);
  return () => {
    window.clearInterval(intervalId);
  };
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

function setStaticHudAndProgress(routeMode: RouteMode): void {
  const hudEl = document.getElementById('nav-layer-hud');
  if (hudEl) {
    hudEl.textContent = routeMode === 'detail' ? 'CASE_LOG // DETAIL' : 'LAYER_01 // HERO';
  }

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

    const rotateXTo = gsap.quickTo(card, 'rotateX', { duration: 0.35, ease: 'power2.out' });
    const rotateYTo = gsap.quickTo(card, 'rotateY', { duration: 0.35, ease: 'power2.out' });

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

function setupExperienceFocusRail(): () => void {
  const listEl = document.querySelector<HTMLElement>('[data-exp-list]');
  const railEl = document.querySelector<HTMLElement>('[data-exp-rail]');
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-exp-row]'));

  if (!listEl || !railEl || rows.length === 0) {
    return () => {};
  }

  listEl.classList.add('has-focus-rail');
  const railYTo = gsap.quickTo(railEl, 'y', { duration: 0.34, ease: 'power3.out' });
  const railScaleYTo = gsap.quickTo(railEl, 'scaleY', { duration: 0.34, ease: 'power3.out' });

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
      start: 'top 58%',
      end: 'bottom 42%',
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
    setStaticHudAndProgress(routeMode);
    return () => {};
  }

  let cleaned = false;
  const mm = gsap.matchMedia();

  // --- Shared Branch: All viewports when reduced-motion is NOT requested ---
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    const stopTimer = startSessionTimer();

    // A1. 1px Optical Scroll Progress Bar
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

    // A2. Active Layer Readout HUD
    const hudEl = document.getElementById('nav-layer-hud');
    if (hudEl) {
      if (routeMode === 'detail') {
        hudEl.textContent = 'CASE_LOG // DETAIL';
      } else {
        hudEl.textContent = 'LAYER_01 // HERO';
        for (const entry of SECTION_HUD_MAP) {
          const section = document.getElementById(entry.id);
          if (!section) {
            continue;
          }
          ScrollTrigger.create({
            trigger: section,
            start: 'top 45%',
            end: 'bottom 45%',
            onEnter: () => {
              hudEl.textContent = entry.label;
            },
            onEnterBack: () => {
              hudEl.textContent = entry.label;
            },
          });
        }
      }
    }

    // B1. Heisei SVG Ink-Draw (curved arc + horizontal hairlines)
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

    // B2. Corner '+' Crosshair Rotation (0 -> 90deg tied to parent section)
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

    // D1. Optical Glass Arrival for Project Windows (batch staggered)
    const projectCards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-project-reveal]')
    );
    if (projectCards.length > 0) {
      gsap.set(projectCards, { y: 28, scale: 0.985, opacity: 0 });
      ScrollTrigger.batch(projectCards, {
        start: 'top 86%',
        once: true,
        onEnter: (batch) => {
          gsap.to(batch, {
            y: 0,
            scale: 1,
            opacity: 1,
            duration: 0.72,
            ease: 'power3.out',
            stagger: 0.08,
            overwrite: 'auto',
            clearProps: 'transform,opacity',
          });
        },
      });
    }

    // Subtle arrival for non-project editorial blocks
    const revealBlocks = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    for (const block of revealBlocks) {
      const rawDelay = block.style.getPropertyValue('--reveal-delay').trim();
      const delaySec = rawDelay.endsWith('ms') ? Number.parseFloat(rawDelay) / 1000 : 0;
      const inHero = block.closest('#hero') !== null;

      if (inHero) {
        gsap.fromTo(
          block,
          { y: 18, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.62,
            delay: Number.isFinite(delaySec) ? delaySec : 0,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      } else {
        gsap.fromTo(
          block,
          { y: 22, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.65,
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

    // D2. SiagaPadang Scroll-Scrubbed Evacuation Route SVG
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
            start: 'top 80%',
            end: 'center 45%',
            scrub: 1.0,
          },
        });
      }
    }

    return () => {
      stopTimer();
    };
  });

  // --- Desktop Branch (>= 768px) ---
  mm.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
    const spinBoostTo = gsap.quickTo(scrollState, 'spinBoost', {
      duration: 0.6,
      ease: 'power3.out',
    });

    // F. Velocity Micro-Physics (strictly capped at ±6px on desktop)
    const lagElements = Array.from(document.querySelectorAll<HTMLElement>('[data-velocity-lag]'));
    const lagSetters = lagElements.map((el) =>
      gsap.quickTo(el, 'y', { duration: 0.45, ease: 'power3.out' })
    );

    const applyVelocity = (rawVelocityPxPerSec: number): void => {
      const normalized = gsap.utils.clamp(-1, 1, rawVelocityPxPerSec / 2400);
      scrollState.velocity = normalized;
      spinBoostTo(normalized);
      const offsetPx = normalized * MAX_VELOCITY_LAG_PX;
      for (const setter of lagSetters) {
        setter(offsetPx);
      }
    };

    const handleScrollEnd = (): void => {
      scrollState.velocity = 0;
      spinBoostTo(0);
      for (const setter of lagSetters) {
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
          scrub: 1.1,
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

    // C. Hero Multi-Depth Optical Parallax (Desktop)
    const heroSection = document.getElementById('hero');
    if (heroSection) {
      const heroText = heroSection.querySelector<HTMLElement>('[data-hero-text]');
      const heroTiles = Array.from(heroSection.querySelectorAll<HTMLElement>('[data-hero-tile]'));

      const heroTl = gsap.timeline({
        scrollTrigger: {
          trigger: heroSection,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.9,
        },
      });

      if (heroText) {
        heroTl.to(heroText, { y: -36, opacity: 0.35, ease: 'none' }, 0);
      }

      heroTiles.forEach((tile, idx) => {
        const yTarget = HERO_TILE_PARALLAX_DESKTOP[idx] ?? -24;
        heroTl.to(tile, { y: yTarget, ease: 'none' }, 0);
      });
    }

    // E. Experience Log Scroll-Focus Rail (Desktop)
    const cleanupFocusRail = setupExperienceFocusRail();

    // D3. Tactile Optical 3D Micro-Tilt + Specular Sheen (Desktop fine pointer only)
    const cleanupCardTilt = bindCardTilt();

    return () => {
      ScrollTrigger.removeEventListener('scrollEnd', handleScrollEnd);
      cleanupFocusRail();
      cleanupCardTilt();
      for (const el of lagElements) {
        gsap.set(el, { clearProps: 'transform' });
      }
      scrollState.velocity = 0;
      scrollState.spinBoost = 0;
    };
  });

  // --- Mobile Branch (< 768px, active when user opts into MODE: AERO on mobile) ---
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

    // Hero parallax reduced ~60% on mobile
    const heroSection = document.getElementById('hero');
    if (heroSection) {
      const heroText = heroSection.querySelector<HTMLElement>('[data-hero-text]');
      const heroTiles = Array.from(heroSection.querySelectorAll<HTMLElement>('[data-hero-tile]'));

      const heroTl = gsap.timeline({
        scrollTrigger: {
          trigger: heroSection,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.9,
        },
      });

      if (heroText) {
        heroTl.to(heroText, { y: -14, opacity: 0.65, ease: 'none' }, 0);
      }

      heroTiles.forEach((tile, idx) => {
        const yTarget = HERO_TILE_PARALLAX_MOBILE[idx] ?? -10;
        heroTl.to(tile, { y: yTarget, ease: 'none' }, 0);
      });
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
    setStaticHudAndProgress(routeMode);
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

  document.addEventListener('astro:before-swap', () => {
    teardownCurrent();
  });

  document.addEventListener('astro:after-swap', () => {
    syncPerfAttribute();
  });

  document.addEventListener('astro:page-load', () => {
    syncPerfAttribute();
    bindPerfToggle();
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
      setStaticHudAndProgress(readRouteMode());
    }
  });

  syncPerfAttribute();
  bindPerfToggle();
}
