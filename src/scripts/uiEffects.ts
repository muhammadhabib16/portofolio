let activeCleanup: (() => void) | null = null;
let lifecycleRegistered = false;
const sessionStartMs = Date.now();

function formatElapsed(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `▶ ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function initUiEffects(): () => void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const abortController = new AbortController();

  // 1. Progressive-enhancement scroll reveal
  const revealTargets = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
  let observer: IntersectionObserver | null = null;

  if (reducedMotion || typeof IntersectionObserver === 'undefined') {
    document.documentElement.classList.remove('js-reveal-ready');
    for (const el of revealTargets) {
      el.classList.add('is-revealed');
    }
  } else {
    document.documentElement.classList.add('js-reveal-ready');

    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.target instanceof HTMLElement) {
            entry.target.classList.add('is-revealed');
            observer?.unobserve(entry.target);
          }
        }
      },
      {
        threshold: 0.08,
        rootMargin: '0px 0px -24px 0px',
      }
    );

    for (const el of revealTargets) {
      const rect = el.getBoundingClientRect();
      if (rect.top < viewportHeight * 0.96) {
        el.classList.add('is-revealed');
      } else {
        observer.observe(el);
      }
    }
  }

  // 2. Desktop fine-pointer glossy glass sheen (--mouse-x, --mouse-y)
  if (finePointer) {
    const panels = document.querySelectorAll<HTMLElement>('.aero-panel');
    for (const panel of panels) {
      panel.addEventListener(
        'pointermove',
        (event: PointerEvent) => {
          const rect = panel.getBoundingClientRect();
          const x = event.clientX - rect.left;
          const y = event.clientY - rect.top;
          panel.style.setProperty('--mouse-x', `${x.toFixed(1)}px`);
          panel.style.setProperty('--mouse-y', `${y.toFixed(1)}px`);
        },
        { passive: true, signal: abortController.signal }
      );
    }
  }

  // 3. Lightweight 1-second session counter (stays static on prefers-reduced-motion)
  let timerInterval: number | null = null;
  const timerEl = document.getElementById('session-timer');
  if (timerEl instanceof HTMLElement) {
    if (reducedMotion) {
      timerEl.textContent = '▶ 00:00:00';
    } else {
      const updateTimer = (): void => {
        const elapsedSeconds = (Date.now() - sessionStartMs) / 1000;
        timerEl.textContent = formatElapsed(elapsedSeconds);
      };
      updateTimer();
      timerInterval = window.setInterval(updateTimer, 1000);
    }
  }

  return () => {
    observer?.disconnect();
    observer = null;
    if (timerInterval !== null) {
      window.clearInterval(timerInterval);
      timerInterval = null;
    }
    abortController.abort();
  };
}

export function setupUiEffectsLifecycle(): void {
  if (lifecycleRegistered) {
    return;
  }
  lifecycleRegistered = true;

  const run = (): void => {
    activeCleanup?.();
    activeCleanup = initUiEffects();
  };

  document.addEventListener('astro:page-load', run);
  document.addEventListener('astro:before-swap', () => {
    activeCleanup?.();
    activeCleanup = null;
  });

  if (document.readyState !== 'loading') {
    run();
  }
}
