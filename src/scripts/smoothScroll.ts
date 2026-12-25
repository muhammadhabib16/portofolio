import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

let lenis: Lenis | null = null;
let tickerCallback: ((time: number) => void) | null = null;

export function initSmoothScroll(): boolean {
  destroySmoothScroll();

  if (typeof window === 'undefined') {
    return false;
  }

  const isDesktop = window.innerWidth >= 768;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!isDesktop || reducedMotion) {
    return false;
  }

  lenis = new Lenis({
    duration: 1.05,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 1.0,
    touchMultiplier: 1.35,
    autoRaf: false,
  });

  lenis.on('scroll', ScrollTrigger.update);

  tickerCallback = (time: number) => {
    lenis?.raf(time * 1000);
  };
  gsap.ticker.add(tickerCallback);
  gsap.ticker.lagSmoothing(0);

  return true;
}

export function destroySmoothScroll(): void {
  if (tickerCallback) {
    gsap.ticker.remove(tickerCallback);
    tickerCallback = null;
  }
  if (lenis) {
    lenis.destroy();
    lenis = null;
  }
}

export function isSmoothScrollActive(): boolean {
  return lenis !== null;
}

export function scrollPageTo(
  target: number | string | HTMLElement,
  options?: { immediate?: boolean; offset?: number }
): void {
  const immediate = options?.immediate ?? false;
  const offset = options?.offset ?? 0;

  if (lenis) {
    lenis.scrollTo(target, {
      immediate,
      offset,
    });
    return;
  }

  let top = 0;
  if (typeof target === 'number') {
    top = target + offset;
  } else {
    const el =
      typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!el) {
      return;
    }
    top = Math.max(0, el.getBoundingClientRect().top + window.scrollY + offset);
  }

  window.scrollTo({
    top,
    behavior: immediate ? 'auto' : 'smooth',
  });
}
