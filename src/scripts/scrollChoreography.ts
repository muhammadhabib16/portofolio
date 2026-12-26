import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  PERF_CHANGE_EVENT,
  getPerfMode,
  syncPerfAttribute,
  syncPerfToggleButton,
  togglePerfMode,
  type PerfModeChangeDetail,
} from "./perfMode";
import {
  THEME_CHANGE_EVENT,
  getThemeMode,
  syncThemeAttribute,
  syncThemeToggleButtons,
  toggleThemeMode,
} from "./themeMode";
import {
  WALKMAN_CHANGE_EVENT,
  WALKMAN_TRACKS,
  getCurrentWalkmanTrack,
  getCurrentWalkmanTrackIndex,
  isWalkmanPlaying,
  switchWalkmanTrack,
  toggleWalkmanPlayback,
} from "./walkmanPlayer";
import { resetScrollState, scrollState, type RouteMode } from "./scrollProxy";
import {
  destroySmoothScroll,
  initSmoothScroll,
  isSmoothScrollActive,
  scrollPageTo,
} from "./smoothScroll";
import { playSfx, syncSfxToggleButtons, toggleSfx } from "./uiSfx";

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
  direction: "forward" | "back";
  loader: () => Promise<void>;
}

interface RouteBadgeInfo {
  kicker: string;
  title: string;
  jp: string;
}

const MAX_TILT_DEG = 4.0;
const MAX_MAGNETIC_PX = 4.5;
const MAX_VELOCITY_LAG_PX = 4;
const ROUTE_WIPE_ENTER_WAIT_MS = 340;
const ROUTE_WIPE_LEAVE_CLEAN_MS = 540;

let lifecycleBound = false;
let toggleAbort: AbortController | null = null;
let themeToggleAbort: AbortController | null = null;
let sfxToggleAbort: AbortController | null = null;
let widgetAbort: AbortController | null = null;
let clockCleanup: (() => void) | null = null;
let toastTimerId: number | null = null;
let copyResetTimerId: number | null = null;
let routeWipeTimerId: number | null = null;
let isRouteTransitionActive = false;
let currentCleanup: (() => void) | null = null;
let cachedSwatchSteps: HTMLElement[] = [];
let lastSwatchIdx = -1;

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
  if (
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== "function"
  ) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function scrollToHorizontalWork(behavior: ScrollBehavior = "smooth"): boolean {
  const runway = document.querySelector<HTMLElement>("[data-shot-work-runway]");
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
  scrollPageTo(runwayTop + scrollable * gsap.utils.clamp(0, 1, progress), {
    immediate: behavior === "auto",
  });
  return true;
}

function bindInteractiveWidgets(): void {
  teardownWidgets();
  widgetAbort = new AbortController();
  const { signal } = widgetAbort;

  const sheets = Array.from(
    document.querySelectorAll<HTMLElement>("[data-folder-sheet]"),
  );
  const triggers = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-folder-trigger]"),
  );
  const shoulders = Array.from(
    document.querySelectorAll<HTMLElement>("[data-folder-shoulder]"),
  );
  let activeDecodeRaf: number | null = null;
  const DECODE_GLYPHS = "0123456789ABCDEF/#<>▓▒";

  signal.addEventListener("abort", () => {
    if (activeDecodeRaf !== null) {
      window.cancelAnimationFrame(activeDecodeRaf);
      activeDecodeRaf = null;
    }
  });

  const scrambleDecode = (el: HTMLElement): void => {
    const finalText = el.dataset.codeText ?? el.textContent ?? "";
    if (!finalText) {
      return;
    }
    if (activeDecodeRaf !== null) {
      window.cancelAnimationFrame(activeDecodeRaf);
      activeDecodeRaf = null;
    }
    const startTime = performance.now();
    const durationMs = 240;

    const tick = (now: number): void => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const settled = Math.floor(progress * finalText.length);
      let out = "";
      for (let i = 0; i < finalText.length; i += 1) {
        const ch = finalText[i];
        if (ch === " " || ch === "/" || i < settled) {
          out += ch;
        } else {
          out +=
            DECODE_GLYPHS[Math.floor(Math.random() * DECODE_GLYPHS.length)];
        }
      }
      el.textContent = out;
      if (progress < 1) {
        activeDecodeRaf = window.requestAnimationFrame(tick);
      } else {
        el.textContent = finalText;
        activeDecodeRaf = null;
      }
    };

    activeDecodeRaf = window.requestAnimationFrame(tick);
  };

  const syncFolderDepth = (activeIndex: number): void => {
    sheets.forEach((sheet, idx) => {
      sheet.dataset.depth = String(Math.abs(idx - activeIndex));
    });
  };

  const updateTelemetry = (
    sheet: HTMLElement,
    tile: HTMLElement,
    animate = true,
  ): void => {
    const siblingTiles =
      sheet.querySelectorAll<HTMLElement>("[data-tech-tile]");
    for (const sibling of siblingTiles) {
      sibling.dataset.active = sibling === tile ? "true" : "false";
    }

    const techEl = sheet.querySelector<HTMLElement>("[data-telemetry-tech]");
    const projectEl = sheet.querySelector<HTMLElement>(
      "[data-telemetry-project]",
    );
    const ctaEl = sheet.querySelector<HTMLElement>("[data-telemetry-cta]");
    const linkEl = sheet.querySelector<HTMLAnchorElement>(
      "[data-telemetry-link]",
    );

    const techName = tile.dataset.techName;
    const projectName = tile.dataset.techProject;
    const ctaText = tile.dataset.techCta;
    const href = tile.dataset.techHref;

    if (techEl && techName) {
      techEl.textContent = techName.toUpperCase();
    }
    if (projectEl && projectName) {
      projectEl.textContent = projectName;
    }
    if (ctaEl && ctaText) {
      ctaEl.textContent = ctaText;
    }
    if (linkEl && href) {
      linkEl.setAttribute("href", href);
    }

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (animate && getPerfMode() === "aero" && !reduceMotion) {
      const animTargets = [techEl, projectEl].filter((el): el is HTMLElement =>
        Boolean(el),
      );
      if (animTargets.length > 0) {
        gsap.fromTo(
          animTargets,
          { x: 8, opacity: 0.45 },
          {
            x: 0,
            opacity: 1,
            duration: 0.22,
            ease: "power2.out",
            overwrite: "auto",
          },
        );
      }
    }
  };

  const openFolder = (targetId: string, shouldFocus: boolean): void => {
    const targetIndex = sheets.findIndex(
      (sheet) => sheet.dataset.folderSheet === targetId,
    );
    if (targetIndex < 0) {
      return;
    }
    const targetSheet = sheets[targetIndex];
    if (targetSheet?.dataset.open === "true" && !shouldFocus) {
      return;
    }

    playSfx("folder");
    syncFolderDepth(targetIndex);
    const canFx =
      getPerfMode() === "aero" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    sheets.forEach((sheet, idx) => {
      const sheetId = sheet.dataset.folderSheet;
      const isMatch = sheetId === targetId;
      sheet.dataset.open = isMatch ? "true" : "false";

      const content = sheet.querySelector<HTMLElement>("[data-folder-content]");
      if (content) {
        content.hidden = !isMatch;
      }

      if (!canFx) {
        return;
      }

      if (isMatch) {
        gsap.fromTo(
          sheet,
          { y: -14, rotation: -0.75, scale: 1.014 },
          {
            y: 0,
            rotation: 0,
            scale: 1,
            duration: 0.42,
            ease: "back.out(1.65)",
            clearProps: "transform",
            overwrite: "auto",
          },
        );

        const scanBar = sheet.querySelector<HTMLElement>("[data-folder-scan]");
        if (scanBar) {
          gsap.fromTo(
            scanBar,
            { yPercent: -110, opacity: 0 },
            {
              keyframes: [
                { opacity: 0.9, duration: 0.08 },
                {
                  yPercent: 720,
                  opacity: 0,
                  duration: 0.44,
                  ease: "power2.inOut",
                },
              ],
              overwrite: "auto",
            },
          );
        }

        const codeEl = sheet.querySelector<HTMLElement>("[data-folder-code]");
        if (codeEl) {
          scrambleDecode(codeEl);
        }

        const tiles = Array.from(
          sheet.querySelectorAll<HTMLElement>("[data-tech-tile]"),
        );
        if (tiles.length > 0) {
          gsap.fromTo(
            tiles,
            { y: 14, x: -6, opacity: 0 },
            {
              y: 0,
              x: 0,
              opacity: 1,
              duration: 0.28,
              stagger: 0.036,
              ease: "power3.out",
              clearProps: "transform,opacity",
              overwrite: "auto",
            },
          );
        }
      } else {
        gsap.fromTo(
          sheet,
          { y: idx < targetIndex ? -5 : 5 },
          {
            y: 0,
            duration: 0.3,
            ease: "power2.out",
            clearProps: "transform",
            overwrite: "auto",
          },
        );
      }
    });

    for (const trigger of triggers) {
      const isMatch = trigger.dataset.folderTrigger === targetId;
      trigger.setAttribute("aria-expanded", isMatch ? "true" : "false");
      if (isMatch && shouldFocus) {
        trigger.focus();
      }
    }
  };

  triggers.forEach((trigger, index) => {
    trigger.addEventListener(
      "pointerenter",
      (event) => {
        if (event.pointerType === "touch") {
          return;
        }
        const parentSheet = trigger.closest<HTMLElement>("[data-folder-sheet]");
        if (parentSheet?.dataset.open === "false") {
          playSfx("p3-hover");
        }
      },
      { signal },
    );

    trigger.addEventListener(
      "click",
      (event) => {
        event.stopPropagation();
        const id = trigger.dataset.folderTrigger;
        if (id) {
          openFolder(id, false);
        }
      },
      { signal },
    );

    trigger.addEventListener(
      "keydown",
      (event: KeyboardEvent) => {
        if (triggers.length === 0) {
          return;
        }
        let nextIndex = -1;
        if (event.key === "ArrowDown" || event.key === "ArrowRight") {
          nextIndex = (index + 1) % triggers.length;
        } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
          nextIndex = (index - 1 + triggers.length) % triggers.length;
        } else if (event.key === "Home") {
          nextIndex = 0;
        } else if (event.key === "End") {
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
      { signal },
    );
  });

  for (const shoulder of shoulders) {
    shoulder.addEventListener(
      "click",
      () => {
        const id = shoulder.dataset.folderShoulder;
        if (id) {
          openFolder(id, false);
        }
      },
      { signal },
    );
  }

  for (const sheet of sheets) {
    const tiles = Array.from(
      sheet.querySelectorAll<HTMLElement>("[data-tech-tile]"),
    );
    for (const tile of tiles) {
      tile.addEventListener(
        "pointerenter",
        (event) => {
          if (event.pointerType === "touch") {
            return;
          }
          updateTelemetry(sheet, tile, true);
        },
        { signal },
      );

      tile.addEventListener(
        "focus",
        () => {
          updateTelemetry(sheet, tile, true);
        },
        { signal },
      );

      tile.addEventListener(
        "click",
        () => {
          playSfx("ui-click");
          updateTelemetry(sheet, tile, true);
        },
        { signal },
      );

      tile.addEventListener(
        "pointermove",
        (event) => {
          if (
            event.pointerType === "touch" ||
            getPerfMode() !== "aero" ||
            !window.matchMedia("(hover: hover) and (pointer: fine)").matches
          ) {
            return;
          }
          const rect = tile.getBoundingClientRect();
          const mx =
            ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100;
          const my =
            ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100;
          tile.style.setProperty("--tile-mx", `${mx.toFixed(1)}%`);
          tile.style.setProperty("--tile-my", `${my.toFixed(1)}%`);
        },
        { signal, passive: true },
      );
    }
  }

  const chessArena = document.getElementById("chess-arena");
  if (chessArena) {
    const FILES = ["A", "B", "C", "D", "E", "F"] as const;
    const RANKS = [4, 3, 2, 1] as const;
    const START_COL = 1;
    const START_ROW = 3;
    const TARGET_COL = 5;
    const TARGET_ROW = 1;

    const squares = Array.from(
      chessArena.querySelectorAll<HTMLButtonElement>("[data-chess-square]"),
    );
    const trailEl =
      chessArena.querySelector<SVGPolylineElement>("[data-chess-trail]");
    const coordsEl = chessArena.querySelector<HTMLElement>(
      "[data-chess-coords]",
    );
    const movesEl = chessArena.querySelector<HTMLElement>("[data-chess-moves]");
    const resetBtn =
      chessArena.querySelector<HTMLButtonElement>("[data-chess-reset]");

    let currentCol = START_COL;
    let currentRow = START_ROW;
    let moveCount = 0;
    let trailCols: number[] = [START_COL];
    let trailRows: number[] = [START_ROW];
    let trailPoints: string[] = [
      `${START_COL * 100 + 50},${START_ROW * 100 + 50}`,
    ];
    let autoTimerIds: number[] = [];
    let hopTween: gsap.core.Timeline | null = null;

    const clearAutoTimers = (): void => {
      for (const id of autoTimerIds) {
        window.clearTimeout(id);
      }
      autoTimerIds = [];
    };

    signal.addEventListener("abort", () => {
      clearAutoTimers();
      if (hopTween) {
        hopTween.kill();
        hopTween = null;
      }
    });

    const OCCUPIED_COORDS = new Set<string>([
      "0,1", // A3 allied rook
      "1,2", // B2 allied pawn
      "2,0", // C4 opponent pawn
      "3,0", // D4 opponent king
      "4,0", // E4 opponent rook
    ]);

    const isOccupiedSquare = (col: number, row: number): boolean =>
      OCCUPIED_COORDS.has(`${col},${row}`);

    const getSquareId = (col: number, row: number): string =>
      `${FILES[col] ?? "A"}${RANKS[row] ?? 1}`;

    const isLegalKnightMove = (
      c1: number,
      r1: number,
      c2: number,
      r2: number,
    ): boolean => {
      if (isOccupiedSquare(c2, r2)) {
        return false;
      }
      const dc = Math.abs(c1 - c2);
      const dr = Math.abs(r1 - r2);
      return (dc === 2 && dr === 1) || (dc === 1 && dr === 2);
    };

    const syncBoardUI = (animateLanding: boolean): void => {
      const currentId = getSquareId(currentCol, currentRow);
      const isMate = currentCol === TARGET_COL && currentRow === TARGET_ROW;
      chessArena.dataset.currentSquare = currentId;

      for (const sq of squares) {
        const c = Number(sq.dataset.col);
        const r = Number(sq.dataset.row);
        const isCurrent = c === currentCol && r === currentRow;
        const isLegal =
          !isMate && isLegalKnightMove(currentCol, currentRow, c, r);
        sq.dataset.state = isCurrent ? "current" : isLegal ? "legal" : "idle";
        sq.setAttribute("aria-disabled", isLegal ? "false" : "true");
        if (animateLanding && isCurrent) {
          sq.classList.remove("is-landing");
          void sq.offsetWidth;
          sq.classList.add("is-landing");
          const timerId = window.setTimeout(() => {
            sq.classList.remove("is-landing");
          }, 520);
          autoTimerIds.push(timerId);
        }
      }

      scrollState.chessActiveCol = currentCol;
      scrollState.chessActiveRow = currentRow;
      scrollState.chessCheckmate = isMate;
      scrollState.chessTrailCols = [...trailCols];
      scrollState.chessTrailRows = [...trailRows];
      scrollState.chessVersion += 1;

      if (trailEl) {
        trailEl.setAttribute("points", trailPoints.join(" "));
      }
      if (coordsEl) {
        coordsEl.textContent = isMate
          ? `CHECKMATE // ★ ${currentId}`
          : `KNIGHT // ${currentId} -> ★ F3`;
      }
      if (movesEl) {
        movesEl.textContent = `MOVES: ${String(moveCount).padStart(2, "0")}`;
      }
    };

    const hopToSquare = (col: number, row: number): void => {
      const prevCol = currentCol;
      currentCol = col;
      currentRow = row;
      moveCount += 1;
      const isMate = col === TARGET_COL && row === TARGET_ROW;
      trailCols.push(col);
      trailRows.push(row);
      trailPoints.push(`${col * 100 + 50},${row * 100 + 50}`);

      playSfx(isMate ? "chess-checkmate" : "chess-move");
      syncBoardUI(true);

      const canFx =
        getPerfMode() === "aero" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const nextFacing = col >= prevCol ? 0.38 : -0.44;
      if (hopTween) {
        hopTween.kill();
        hopTween = null;
      }
      if (canFx) {
        hopTween = gsap
          .timeline({
            onComplete: () => {
              hopTween = null;
            },
          })
          .to(
            scrollState,
            {
              knightBoardCol: col,
              knightBoardRow: row,
              duration: 0.56,
              ease: "power2.inOut",
            },
            0,
          )
          .to(
            scrollState,
            {
              knightBoardFacing: nextFacing,
              duration: 0.42,
              ease: "power2.out",
            },
            0,
          )
          .to(
            scrollState,
            { knightBoardHop: 1, duration: 0.26, ease: "sine.out" },
            0,
          )
          .to(
            scrollState,
            { knightBoardHop: 0, duration: 0.3, ease: "sine.in" },
            0.26,
          );
      } else {
        gsap.set(scrollState, {
          knightBoardCol: col,
          knightBoardRow: row,
          knightBoardFacing: nextFacing,
          knightBoardHop: 0,
        });
      }
    };

    const resetBoard = (silent = false): void => {
      clearAutoTimers();
      if (hopTween) {
        hopTween.kill();
        hopTween = null;
      }
      currentCol = START_COL;
      currentRow = START_ROW;
      moveCount = 0;
      trailCols = [START_COL];
      trailRows = [START_ROW];
      trailPoints = [`${START_COL * 100 + 50},${START_ROW * 100 + 50}`];
      gsap.set(scrollState, {
        knightBoardCol: START_COL,
        knightBoardRow: START_ROW,
        knightBoardHop: 0,
        knightBoardFacing: 0.38,
      });
      if (!silent) {
        playSfx("ui-click");
      }
      syncBoardUI(false);
    };

    window.addEventListener(
      "habib:chess-tile-click",
      (event: Event) => {
        const detail = (event as CustomEvent<{ col?: number; row?: number }>)
          .detail;
        if (
          !detail ||
          typeof detail.col !== "number" ||
          typeof detail.row !== "number"
        ) {
          return;
        }
        const isMate = currentCol === TARGET_COL && currentRow === TARGET_ROW;
        if (
          !isMate &&
          isLegalKnightMove(currentCol, currentRow, detail.col, detail.row)
        ) {
          clearAutoTimers();
          hopToSquare(detail.col, detail.row);
        }
      },
      { signal },
    );

    for (const sq of squares) {
      sq.addEventListener(
        "click",
        () => {
          const c = Number(sq.dataset.col);
          const r = Number(sq.dataset.row);
          const isMate = currentCol === TARGET_COL && currentRow === TARGET_ROW;
          if (!isMate && isLegalKnightMove(currentCol, currentRow, c, r)) {
            clearAutoTimers();
            hopToSquare(c, r);
          }
        },
        { signal },
      );
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", () => resetBoard(false), { signal });
    }

    syncBoardUI(false);
  }

  const copyButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-copy-email]"),
  );
  const toastEl = document.getElementById("persona-toast");
  const toastTextEl = toastEl?.querySelector<HTMLElement>("[data-toast-text]");

  const showToast = (message: string): void => {
    if (!toastEl) {
      return;
    }
    if (toastTextEl) {
      toastTextEl.textContent = message;
    }
    toastEl.classList.add("is-visible");
    if (toastTimerId !== null) {
      window.clearTimeout(toastTimerId);
    }
    toastTimerId = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
      toastTimerId = null;
    }, 2400);
  };

  for (const btn of copyButtons) {
    btn.addEventListener(
      "click",
      async () => {
        const email = btn.dataset.copyEmail;
        if (!email) {
          return;
        }
        const ok = await copyTextSafe(email);
        playSfx("ui-click");
        const labelEl = btn.querySelector<HTMLElement>("[data-copy-label]");
        if (labelEl) {
          labelEl.textContent = ok ? "COPIED âœ“" : "COPY FAILED";
        }
        showToast(
          ok ? "EMAIL COPIED // ã‚³ãƒ”ãƒ¼å®Œäº†" : "PLEASE COPY MANUALLY",
        );

        if (copyResetTimerId !== null) {
          window.clearTimeout(copyResetTimerId);
        }
        copyResetTimerId = window.setTimeout(() => {
          if (labelEl) {
            labelEl.textContent = "COPY EMAIL";
          }
          copyResetTimerId = null;
        }, 2000);
      },
      { signal },
    );
  }

  const menuToggle = document.getElementById("mobile-menu-toggle");
  const mobileDrawer = document.getElementById("mobile-nav-drawer");
  if (menuToggle instanceof HTMLButtonElement && mobileDrawer) {
    const closeDrawer = (): void => {
      mobileDrawer.hidden = true;
      menuToggle.setAttribute("aria-expanded", "false");
    };

    menuToggle.addEventListener(
      "click",
      (event) => {
        event.stopPropagation();
        const willOpen = mobileDrawer.hidden;
        mobileDrawer.hidden = !willOpen;
        menuToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
      },
      { signal },
    );

    mobileDrawer.addEventListener(
      "click",
      (event) => {
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest("[data-mobile-nav-link]")
        ) {
          closeDrawer();
        }
      },
      { signal },
    );

    document.addEventListener(
      "click",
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
      { signal },
    );

    document.addEventListener(
      "keydown",
      (event: KeyboardEvent) => {
        if (event.key === "Escape" && !mobileDrawer.hidden) {
          closeDrawer();
          menuToggle.focus();
        }
      },
      { signal },
    );
  }

  const shotSection = document.getElementById("shot-transition");
  if (shotSection) {
    const gunBtn = shotSection.querySelector<HTMLElement>("[data-shot-gun]");
    const fireBtn = shotSection.querySelector<HTMLElement>(
      "[data-shot-fire-btn]",
    );
    const flashEl = shotSection.querySelector<SVGElement>("[data-shot-flash]");
    const sfxEl = shotSection.querySelector<HTMLElement>("[data-shot-sfx]");
    const waveYellow = shotSection.querySelector<SVGElement>(
      '[data-shot-wave="yellow"]',
    );
    const waveCyan = shotSection.querySelector<SVGElement>(
      '[data-shot-wave="cyan"]',
    );
    const waveIndigo = shotSection.querySelector<SVGElement>(
      '[data-shot-wave="indigo"]',
    );
    const runwayEl = shotSection.closest<HTMLElement>(
      "[data-shot-work-runway]",
    );
    const unifiedFlash =
      runwayEl?.querySelector<HTMLElement>("[data-shot-unified-flash]") ?? null;
    const revealIndigo =
      runwayEl?.querySelector<HTMLElement>('[data-shot-reveal="indigo"]') ??
      null;
    const revealCyan =
      runwayEl?.querySelector<HTMLElement>('[data-shot-reveal="cyan"]') ?? null;
    const revealYellow =
      runwayEl?.querySelector<HTMLElement>('[data-shot-reveal="yellow"]') ??
      null;

    const playFireBurst = (): void => {
      playSfx("shot");
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (getPerfMode() !== "aero" || reduced) {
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
                  {
                    x: -36,
                    rotation: -4.5,
                    duration: 0.22,
                    ease: "power3.out",
                  },
                  { x: 6, rotation: 1, duration: 0.32, ease: "power2.inOut" },
                  { x: 0, rotation: 0, duration: 0.6, ease: "power3.out" },
                ]
              : [
                  {
                    x: -26,
                    rotation: -4.5,
                    duration: 0.22,
                    ease: "power3.out",
                  },
                  { x: 5, rotation: 1, duration: 0.32, ease: "power2.inOut" },
                  { x: 0, rotation: 0, duration: 0.56, ease: "power3.out" },
                ],
            overwrite: "auto",
          },
        );
      }

      if (isDesktopHoriz && unifiedFlash) {
        gsap.fromTo(
          unifiedFlash,
          { scale: 0.08, opacity: 0, rotation: -14 },
          {
            delay: 0.08,
            keyframes: [
              {
                scale: 1.34,
                opacity: 1,
                rotation: 6,
                duration: 0.24,
                ease: "power3.out",
              },
              {
                scale: 0.9,
                opacity: 0.94,
                rotation: 0,
                duration: 0.68,
                ease: "power2.out",
              },
            ],
            overwrite: "auto",
          },
        );
        const revealLayers: readonly {
          el: HTMLElement | null;
          delay: number;
          dur: number;
        }[] = [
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
            { scaleX: 0, opacity: 0.15 },
            {
              scaleX: 1,
              opacity: 1,
              delay: layer.delay,
              duration: layer.dur,
              ease: "power3.out",
              overwrite: "auto",
            },
          );
        }
      } else {
        if (flashEl) {
          gsap.fromTo(
            flashEl,
            { scale: 0.12, opacity: 0, svgOrigin: "520 340" },
            {
              delay: 0.08,
              keyframes: [
                { scale: 1.28, opacity: 1, duration: 0.24, ease: "power3.out" },
                {
                  scale: 0.9,
                  opacity: 0.92,
                  duration: 0.64,
                  ease: "power2.out",
                },
              ],
              overwrite: "auto",
            },
          );
        }

        if (waveIndigo) {
          gsap.fromTo(
            waveIndigo,
            { scaleX: 0.14, scaleY: 0.08, opacity: 0.2, svgOrigin: "520 340" },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              delay: 0.08,
              duration: 1.15,
              ease: "power3.out",
              overwrite: "auto",
            },
          );
        }

        const burstWaves: readonly {
          el: SVGElement | null;
          delay: number;
          dur: number;
        }[] = [
          { el: waveCyan, delay: 0.22, dur: 1.25 },
          { el: waveYellow, delay: 0.36, dur: 1.35 },
        ];
        for (const w of burstWaves) {
          if (!w.el) {
            continue;
          }
          gsap.fromTo(
            w.el,
            { scaleX: 0.08, scaleY: 0.05, opacity: 0.2, svgOrigin: "520 340" },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              delay: w.delay,
              duration: w.dur,
              ease: "power3.out",
              overwrite: "auto",
            },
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
            ease: "back.out(1.65)",
            overwrite: "auto",
          },
        );
      }

      gsap.fromTo(
        scrollState,
        { spinBoost: 1.5 },
        {
          spinBoost: 0,
          delay: 0.08,
          duration: 1.8,
          ease: "power2.out",
          overwrite: "auto",
        },
      );
    };

    if (gunBtn) {
      gunBtn.addEventListener("click", playFireBurst, { signal });
    }
    if (fireBtn) {
      fireBtn.addEventListener("click", playFireBurst, { signal });
    }
  }

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const anchor = target.closest<HTMLAnchorElement>(
        'a[href="#work"], a[href="/#work"]',
      );
      if (!anchor) {
        return;
      }
      const isHomePath =
        window.location.pathname === "/" || window.location.pathname === "";
      if (anchor.getAttribute("href") === "/#work" && !isHomePath) {
        return;
      }
      if (scrollToHorizontalWork("smooth")) {
        event.preventDefault();
        window.history.replaceState(null, "", "#work");
      }
    },
    { signal },
  );

  const channelButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-channel-btn]"),
  );
  for (const btn of channelButtons) {
    btn.addEventListener(
      "click",
      () => {
        const id = btn.dataset.channelBtn;
        if (!id) {
          return;
        }
        playSfx("channel-jump");
        if (id === "hero") {
          scrollPageTo(0);
          window.history.replaceState(null, "", "#top");
          return;
        }
        if (id === "work" && scrollToHorizontalWork("smooth")) {
          window.history.replaceState(null, "", "#work");
          return;
        }
        scrollPageTo(`#${id}`, { offset: -76 });
        window.history.replaceState(null, "", `#${id}`);
      },
      { signal },
    );
  }

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || !isSmoothScrollActive()) {
        return;
      }
      const anchor = target.closest<HTMLAnchorElement>('a[href^="#"]');
      if (!anchor) {
        return;
      }
      const href = anchor.getAttribute("href");
      if (!href || href === "#" || href === "#work") {
        return;
      }
      const dest = document.querySelector<HTMLElement>(href);
      if (!dest) {
        return;
      }
      event.preventDefault();
      scrollPageTo(dest, { offset: -76 });
      window.history.replaceState(null, "", href);
    },
    { signal },
  );

  const diceSection = document.getElementById("dice-transition");
  if (diceSection) {
    const handBtn = diceSection.querySelector<HTMLElement>("[data-dice-hand]");
    const rollBtn = diceSection.querySelector<HTMLElement>(
      "[data-dice-roll-btn]",
    );
    const burstEl = diceSection.querySelector<SVGElement>("[data-dice-burst]");
    const bandIndigo = diceSection.querySelector<SVGElement>(
      '[data-dice-bg-band="indigo"]',
    );
    const bandCyan = diceSection.querySelector<SVGElement>(
      '[data-dice-bg-band="cyan"]',
    );
    const bandHalftone = diceSection.querySelector<SVGElement>(
      '[data-dice-bg-band="halftone"]',
    );
    const arcs = Array.from(
      diceSection.querySelectorAll<SVGGeometryElement>("[data-dice-arc]"),
    );
    const rippleLines = Array.from(
      diceSection.querySelectorAll<SVGGeometryElement>(
        "[data-dice-ripple-line]",
      ),
    );
    const sfxEl = diceSection.querySelector<HTMLElement>("[data-dice-sfx]");
    const scoreEl = diceSection.querySelector<HTMLElement>("[data-dice-score]");
    const diceItems = Array.from(
      diceSection.querySelectorAll<HTMLElement>("[data-dice-item]"),
    );
    const honorCards = Array.from(
      document.querySelectorAll<HTMLElement>("[data-honor-card]"),
    );

    for (const line of rippleLines) {
      prepareStrokeDraw(line);
    }

    let lastRolledCard = -1;
    let rollSeq = 0;
    let spotlightTimer: number | null = null;

    signal.addEventListener("abort", () => {
      if (spotlightTimer !== null) {
        window.clearTimeout(spotlightTimer);
        spotlightTimer = null;
      }
    });

    const applyHonorSpotlight = (
      cardIdx: number,
      isCritical: boolean,
      animateWave: boolean,
    ): void => {
      honorCards.forEach((card, idx) => {
        const isWinner = idx === cardIdx;
        card.dataset.rolled = isWinner ? "true" : "false";
        card.dataset.critical = isWinner && isCritical ? "true" : "false";
        const badge = card.querySelector<HTMLElement>(
          "[data-honor-roll-badge]",
        );
        if (badge) {
          badge.textContent =
            isWinner && isCritical ? "★ CRITICAL" : "★ ROLLED";
        }
      });

      if (!animateWave || honorCards.length === 0) {
        return;
      }

      gsap.fromTo(
        honorCards,
        { y: -6 },
        {
          y: 0,
          duration: 0.34,
          stagger: 0.05,
          ease: "power2.out",
          clearProps: "y",
          overwrite: "auto",
        },
      );

      const winnerCard = honorCards[cardIdx];
      if (winnerCard) {
        gsap.fromTo(
          winnerCard,
          { scale: 1.038 },
          {
            scale: 1,
            delay: 0.14,
            duration: 0.38,
            ease: "back.out(2)",
            clearProps: "scale",
            overwrite: "auto",
          },
        );
      }
    };

    const fireRippleLines = (): void => {
      for (const line of rippleLines) {
        const len = Number.parseFloat(line.dataset.strokeLength ?? "0");
        if (len <= 0) {
          continue;
        }
        gsap.killTweensOf(line);
        gsap
          .timeline()
          .fromTo(
            line,
            { strokeDashoffset: len, opacity: 0 },
            {
              strokeDashoffset: 0,
              opacity: 0.95,
              duration: 0.34,
              ease: "power3.out",
            },
          )
          .to(line, { opacity: 0, duration: 0.24, ease: "power2.in" });
      }
    };

    const playDiceRoll = (isManualClick = true): void => {
      const d1 = 1 + Math.floor(Math.random() * 6);
      const d2 = 1 + Math.floor(Math.random() * 6);
      const sum = d1 + d2;
      const isCritical = d1 === d2 || sum >= 11;
      if (isManualClick) {
        playSfx(isCritical ? "dice-crit" : "dice");
      }
      const d1Str = String(d1).padStart(2, "0");
      const d2Str = String(d2).padStart(2, "0");

      let targetIdx = 0;
      if (honorCards.length > 0) {
        targetIdx =
          lastRolledCard < 0
            ? sum % honorCards.length
            : (lastRolledCard +
                1 +
                Math.floor(
                  Math.random() * Math.max(1, honorCards.length - 1),
                )) %
              honorCards.length;
        lastRolledCard = targetIdx;
      }

      if (scoreEl) {
        const cardNum = String(targetIdx + 1).padStart(2, "0");
        scoreEl.textContent = isCritical
          ? `CRIT // ${d1Str} + ${d2Str} · ★`
          : `ROLL // ${d1Str} + ${d2Str} · #${cardNum}`;
      }

      rollSeq += 1;
      if (sfxEl) {
        sfxEl.textContent = isCritical
          ? "大当り!!"
          : rollSeq % 2 === 0
            ? "コロッ!!"
            : "カラッ!!";
        sfxEl.dataset.critical = isCritical ? "true" : "false";
      }

      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (getPerfMode() !== "aero" || reduced) {
        applyHonorSpotlight(targetIdx, isCritical, false);
        return;
      }

      const bgBands: readonly {
        el: SVGElement | null;
        origin: string;
        delay: number;
        dur: number;
      }[] = [
        {
          el: bandIndigo,
          origin: "1440 260",
          delay: 0,
          dur: isManualClick ? 0.85 : 0.72,
        },
        {
          el: bandCyan,
          origin: "1300 240",
          delay: 0.08,
          dur: isManualClick ? 0.9 : 0.76,
        },
        {
          el: bandHalftone,
          origin: "1200 230",
          delay: 0.16,
          dur: isManualClick ? 0.85 : 0.72,
        },
      ];
      for (const band of bgBands) {
        if (!band.el) {
          continue;
        }
        gsap.fromTo(
          band.el,
          { scaleX: 0.12, opacity: 0.15, svgOrigin: band.origin },
          {
            scaleX: 1,
            opacity: 1,
            delay: band.delay,
            duration: band.dur,
            ease: "power3.out",
            overwrite: "auto",
          },
        );
      }

      if (handBtn) {
        gsap.fromTo(
          handBtn,
          isManualClick
            ? { x: 0, y: 0, rotation: 0, opacity: 1 }
            : { x: 110, y: -12, rotation: 8, opacity: 0 },
          {
            keyframes: [
              {
                x: 18,
                y: -8,
                rotation: 8,
                opacity: 1,
                duration: 0.2,
                ease: "power2.in",
              },
              {
                x: -16,
                y: 6,
                rotation: -10,
                opacity: 1,
                duration: 0.22,
                ease: "power3.out",
              },
              {
                x: 0,
                y: 0,
                rotation: 0,
                opacity: 1,
                duration: 0.44,
                ease: "expo.out",
              },
            ],
            overwrite: "auto",
          },
        );
      }

      if (burstEl) {
        gsap.fromTo(
          burstEl,
          { scale: 0.35, opacity: 0.2, svgOrigin: "1260 210" },
          {
            scale: 1,
            opacity: 1,
            duration: 0.72,
            ease: "back.out(1.4)",
            overwrite: "auto",
          },
        );
      }

      if (arcs.length > 0) {
        for (const arc of arcs) {
          const len = Number.parseFloat(arc.dataset.strokeLength ?? "0");
          if (len > 0) {
            gsap.fromTo(
              arc,
              { strokeDashoffset: len },
              {
                strokeDashoffset: 0,
                duration: 0.72,
                delay: 0.18,
                ease: "power2.out",
                overwrite: "auto",
              },
            );
          }
        }
      }

      diceItems.forEach((die, idx) => {
        const startX = 120 + idx * 95;
        const startY = -36 + idx * 14;
        const spin =
          (idx % 2 === 0 ? -1 : 1) * (240 + Math.floor(Math.random() * 160));
        const endRot = (Math.random() - 0.5) * 24;
        gsap.fromTo(
          die,
          { x: startX, y: startY, rotation: spin, scale: 0.32, opacity: 0.1 },
          {
            x: 0,
            y: 0,
            rotation: endRot,
            scale: 1,
            opacity: 1,
            delay: 0.12 + idx * 0.09,
            duration: 0.92,
            ease: "back.out(1.25)",
            overwrite: "auto",
          },
        );
      });

      if (sfxEl) {
        gsap.fromTo(
          sfxEl,
          { scale: isCritical ? 0.5 : 0.62, rotation: -14, opacity: 0.1 },
          {
            scale: isCritical ? 1.12 : 1,
            rotation: -4,
            opacity: 1,
            delay: 0.34,
            duration: 0.52,
            ease: "back.out(1.8)",
            overwrite: "auto",
          },
        );
      }

      if (spotlightTimer !== null) {
        window.clearTimeout(spotlightTimer);
      }
      spotlightTimer = window.setTimeout(() => {
        fireRippleLines();
        applyHonorSpotlight(targetIdx, isCritical, true);
        spotlightTimer = null;
      }, 360);

      gsap.fromTo(
        scrollState,
        { spinBoost: isCritical ? -1.85 : -1.45 },
        { spinBoost: 0, duration: 1.35, ease: "power3.out", overwrite: "auto" },
      );
    };

    const handleManualRoll = (): void => {
      playDiceRoll(true);
    };

    const handleAutoRoll = (): void => {
      playDiceRoll(false);
    };

    if (handBtn) {
      handBtn.addEventListener("click", handleManualRoll, { signal });
    }
    if (rollBtn) {
      rollBtn.addEventListener("click", handleManualRoll, { signal });
    }
    window.addEventListener("dice-auto-trigger", handleAutoRoll, { signal });
  }

  const heroDeck = document.querySelector<HTMLElement>(
    "[data-hero-photo-deck]",
  );
  if (heroDeck) {
    const cards = Array.from(
      heroDeck.querySelectorAll<HTMLButtonElement>("[data-photo-card]"),
    );
    const counterEl = heroDeck.querySelector<HTMLElement>(
      "[data-hero-deck-counter]",
    );
    const flipBtn = heroDeck.querySelector<HTMLButtonElement>(
      "[data-hero-deck-flip]",
    );
    const flipAllBtn = heroDeck.querySelector<HTMLButtonElement>(
      "[data-hero-deck-flip-all]",
    );
    const nextBtn = heroDeck.querySelector<HTMLButtonElement>(
      "[data-hero-deck-next]",
    );
    const finePointer = window.matchMedia(
      "(hover: hover) and (pointer: fine)",
    ).matches;
    const canMotion = (): boolean =>
      getPerfMode() === "aero" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let activeIdx = 0;
    const flippedStates = cards.map(() => false);

    const resetBodyTilt = (card: HTMLButtonElement): void => {
      const tilt = card.querySelector<HTMLElement>("[data-poker-tilt]");
      if (!tilt) {
        return;
      }
      tilt.style.removeProperty("--card-rx");
      tilt.style.removeProperty("--card-ry");
      tilt.style.removeProperty("--card-mx");
      tilt.style.removeProperty("--card-my");
    };

    const syncCounterAndFlipUI = (stagger = false): void => {
      cards.forEach((card, cardIdx) => {
        if (stagger && canMotion()) {
          const slot = card.dataset.slot;
          const delayMs =
            slot === "left" ? "0ms" : slot === "front" ? "85ms" : "170ms";
          card.style.setProperty("--flip-delay", delayMs);
        } else {
          card.style.removeProperty("--flip-delay");
        }
        card.dataset.flipped = flippedStates[cardIdx] ? "true" : "false";
      });

      if (flipBtn) {
        flipBtn.setAttribute(
          "aria-pressed",
          flippedStates[activeIdx] ? "true" : "false",
        );
      }

      if (flipAllBtn) {
        flipAllBtn.setAttribute(
          "aria-pressed",
          flippedStates.length > 0 && flippedStates.every(Boolean)
            ? "true"
            : "false",
        );
      }

      const activeCard = cards[activeIdx];
      if (counterEl && activeCard) {
        const suit = activeCard.dataset.photoSuit ?? "";
        const swiss = activeCard.dataset.photoSwiss ?? "";
        const caption = activeCard.dataset.photoCaption ?? "";
        const artTitle = activeCard.dataset.photoArt ?? "";
        counterEl.textContent = flippedStates[activeIdx]
          ? `${suit} ${swiss} Â· ART // ${artTitle}`
          : `${suit} ${swiss} Â· ${caption}`;
      }
    };

    const toggleFrontFlip = (): void => {
      playSfx("card-flip");
      flippedStates[activeIdx] = !flippedStates[activeIdx];
      syncCounterAndFlipUI(false);
      if (canMotion()) {
        gsap.fromTo(
          scrollState,
          { spinBoost: flippedStates[activeIdx] ? 0.85 : -0.85 },
          {
            spinBoost: 0,
            duration: 0.68,
            ease: "power3.out",
            overwrite: "auto",
          },
        );
      }
    };

    const toggleAllFlip = (): void => {
      playSfx("card-flip");
      const nextAll = !flippedStates.every(Boolean);
      for (let i = 0; i < flippedStates.length; i += 1) {
        flippedStates[i] = nextAll;
      }
      syncCounterAndFlipUI(true);
      if (canMotion()) {
        gsap.fromTo(
          scrollState,
          { spinBoost: nextAll ? 1.05 : -1.05 },
          {
            spinBoost: 0,
            duration: 0.78,
            ease: "power3.out",
            overwrite: "auto",
          },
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
          cardIdx === activeIdx
            ? "front"
            : cardIdx === rightIdx
              ? "right"
              : "left";
        card.dataset.slot = slot;
        card.setAttribute("aria-pressed", slot === "front" ? "true" : "false");
        if (slot !== "front") {
          resetBodyTilt(card);
        }
      });

      syncCounterAndFlipUI(false);

      if (pulse && canMotion()) {
        playSfx("card-swap");
        gsap.fromTo(
          scrollState,
          { spinBoost: 0.72 },
          {
            spinBoost: 0,
            duration: 0.65,
            ease: "power3.out",
            overwrite: "auto",
          },
        );
      }
    };

    cards.forEach((card, idx) => {
      card.addEventListener(
        "click",
        () => {
          if (idx === activeIdx) {
            toggleFrontFlip();
          } else {
            renderDeck(idx, true);
          }
        },
        { signal },
      );

      if (finePointer) {
        const tilt = card.querySelector<HTMLElement>("[data-poker-tilt]");
        let tiltRect: DOMRect | null = null;
        const invalidateTiltRect = (): void => {
          tiltRect = null;
        };
        window.addEventListener("scroll", invalidateTiltRect, {
          signal,
          passive: true,
        });
        window.addEventListener("resize", invalidateTiltRect, {
          signal,
          passive: true,
        });

        card.addEventListener(
          "pointerenter",
          () => {
            if (!tilt || !canMotion() || card.dataset.slot !== "front") {
              return;
            }
            tiltRect = tilt.getBoundingClientRect();
          },
          { signal, passive: true },
        );

        card.addEventListener(
          "pointermove",
          (event: PointerEvent) => {
            if (!tilt || !canMotion() || card.dataset.slot !== "front") {
              return;
            }
            if (!tiltRect) {
              tiltRect = tilt.getBoundingClientRect();
            }
            if (tiltRect.width <= 0 || tiltRect.height <= 0) {
              return;
            }
            const relX = gsap.utils.clamp(
              0,
              1,
              (event.clientX - tiltRect.left) / tiltRect.width,
            );
            const relY = gsap.utils.clamp(
              0,
              1,
              (event.clientY - tiltRect.top) / tiltRect.height,
            );
            const ry = (relX - 0.5) * 9;
            const rx = (0.5 - relY) * 9;
            tilt.style.setProperty("--card-mx", `${(relX * 100).toFixed(1)}%`);
            tilt.style.setProperty("--card-my", `${(relY * 100).toFixed(1)}%`);
            tilt.style.setProperty("--card-rx", `${rx.toFixed(2)}deg`);
            tilt.style.setProperty("--card-ry", `${ry.toFixed(2)}deg`);
          },
          { signal, passive: true },
        );

        card.addEventListener(
          "pointerleave",
          () => {
            tiltRect = null;
            resetBodyTilt(card);
          },
          { signal, passive: true },
        );
      }
    });

    if (flipBtn) {
      flipBtn.addEventListener("click", toggleFrontFlip, { signal });
    }

    if (flipAllBtn) {
      flipAllBtn.addEventListener("click", toggleAllFlip, { signal });
    }

    if (nextBtn) {
      nextBtn.addEventListener(
        "click",
        () => {
          renderDeck(activeIdx + 1, true);
        },
        { signal },
      );
    }

    renderDeck(0, false);
  }

  const tvRunway = document.querySelector<HTMLElement>("[data-hero-tv-runway]");
  if (tvRunway) {
    const expandBtn = tvRunway.querySelector<HTMLElement>(
      "[data-tv-expand-btn]",
    );
    const osdEl = tvRunway.querySelector<HTMLElement>("[data-tv-osd]");
    const crtFxEl = tvRunway.querySelector<HTMLElement>("[data-tv-crt-fx]");

    const chDial = tvRunway.querySelector<HTMLButtonElement>(
      '[data-tv-dial="channel"]',
    );
    const chTrigger = tvRunway.querySelector<HTMLButtonElement>(
      '[data-tv-dial-trigger="channel"]',
    );
    const chTag = tvRunway.querySelector<HTMLElement>("[data-tv-ch-tag]");
    const chScreen = tvRunway.querySelector<HTMLElement>(
      "[data-tv-channel-screen]",
    );
    const chCard =
      chScreen?.querySelector<HTMLElement>(".hero-tv-ch-card") ?? null;
    const chKicker = tvRunway.querySelector<HTMLElement>("[data-tv-ch-kicker]");
    const chTitle = tvRunway.querySelector<HTMLElement>("[data-tv-ch-title]");
    const chDesc = tvRunway.querySelector<HTMLElement>("[data-tv-ch-desc]");
    const chTagsWrap = tvRunway.querySelector<HTMLElement>("[data-tv-ch-tags]");
    const chSignal = tvRunway.querySelector<HTMLElement>("[data-tv-ch-signal]");
    const staticEl = tvRunway.querySelector<HTMLElement>("[data-tv-static]");
    const chJumpBtn =
      tvRunway.querySelector<HTMLButtonElement>("[data-tv-ch-jump]");
    const chResetBtn =
      tvRunway.querySelector<HTMLButtonElement>("[data-tv-ch-reset]");

    const audioDial = tvRunway.querySelector<HTMLButtonElement>(
      '[data-tv-dial="audio"]',
    );
    const audioTrigger = tvRunway.querySelector<HTMLButtonElement>(
      '[data-tv-dial-trigger="audio"]',
    );
    const audioTag = tvRunway.querySelector<HTMLElement>("[data-tv-audio-tag]");
    const audioOsd = tvRunway.querySelector<HTMLElement>("[data-tv-audio-osd]");
    const audioLabel = tvRunway.querySelector<HTMLElement>(
      "[data-tv-audio-label]",
    );

    const themeDial = tvRunway.querySelector<HTMLButtonElement>(
      '[data-tv-dial="theme"]',
    );
    const themeTrigger = tvRunway.querySelector<HTMLButtonElement>(
      '[data-tv-dial-trigger="theme"]',
    );
    const themeTag = tvRunway.querySelector<HTMLElement>("[data-tv-theme-tag]");

    const jumpToHeroExpanded = (): void => {
      const runwayTop = tvRunway.getBoundingClientRect().top + window.scrollY;
      const targetY =
        runwayTop +
        Math.max(0, tvRunway.offsetHeight - window.innerHeight) * 0.85;
      scrollPageTo(targetY);
      gsap.fromTo(
        scrollState,
        { spinBoost: 1.1 },
        { spinBoost: 0, duration: 0.75, ease: "power3.out", overwrite: "auto" },
      );
    };

    const jumpToSection = (targetId: string): void => {
      if (targetId === "hero") {
        jumpToHeroExpanded();
        return;
      }
      if (targetId === "work" && scrollToHorizontalWork("smooth")) {
        return;
      }
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        scrollPageTo(targetEl, { offset: -76 });
      }
    };

    if (expandBtn) {
      expandBtn.addEventListener("click", jumpToHeroExpanded, { signal });
    }

    const channels = [
      {
        code: "CH 01",
        tag: "CH 01 // HERO",
        osd: "CH 01 // HABIBDEV",
        kicker: "CH 01 // åºç« ",
        title: "HERO BROADCAST",
        desc: "Live portfolio overview & interactive poker deck.",
        tags: ["HERO", "PROFILE", "RESUME"],
        targetId: "hero",
      },
      {
        code: "CH 02",
        tag: "CH 02 // WORK",
        osd: "CH 02 // WORK",
        kicker: "CH 02 // åˆ¶ä½œå®Ÿç¸¾",
        title: "SELECTED WORK",
        desc: "Shipped full-stack, mobile offline-first & AI systems.",
        tags: ["SIAGAPADANG", "EVA", "FACULTYWARE"],
        targetId: "work",
      },
      {
        code: "CH 03",
        tag: "CH 03 // STACK",
        osd: "CH 03 // STACK",
        kicker: "CH 03 // æŠ€è¡“æ§‹æˆ",
        title: "TECHNICAL STACK",
        desc: "Languages, frameworks, databases & systems tooling.",
        tags: ["TYPESCRIPT", "RUST Â· TAURI", "KOTLIN"],
        targetId: "stack",
      },
      {
        code: "CH 04",
        tag: "CH 04 // LAB",
        osd: "CH 04 // LAB",
        kicker: "CH 04 // ç ”ç©¶å®Ÿç¸¾",
        title: "HONORS & LAB",
        desc: "Laboratory of Systems Development UNAND & awards.",
        tags: ["LSD UNAND", "GEMASTIK", "RESEARCH"],
        targetId: "highlights",
      },
      {
        code: "CH 05",
        tag: "CH 05 // LOG",
        osd: "CH 05 // LOG",
        kicker: "CH 05 // çµŒæ­´è¨˜éŒ²",
        title: "EXPERIENCE LOG",
        desc: "Academic journey, lab leadership & engineering milestones.",
        tags: ["UNAND", "FULL-STACK", "2024â€“2026"],
        targetId: "log",
      },
      {
        code: "CH 06",
        tag: "CH 06 // CONNECT",
        osd: "CH 06 // CONNECT",
        kicker: "CH 06 // é€£çµ¡çª“å£",
        title: "NOTES & CONNECT",
        desc: "Engineering essays, GitHub, email & direct channels.",
        tags: ["NOTES", "GITHUB", "CONTACT"],
        targetId: "connect",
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

    signal.addEventListener("abort", () => {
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
      crtFxEl.classList.remove("is-flickering");
      void crtFxEl.offsetWidth;
      crtFxEl.classList.add("is-flickering");
      if (flickerTimer !== null) {
        window.clearTimeout(flickerTimer);
      }
      flickerTimer = window.setTimeout(() => {
        crtFxEl.classList.remove("is-flickering");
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

    const rotateDial = (
      dialEl: HTMLButtonElement | null,
      angle: number,
    ): void => {
      if (!dialEl) {
        return;
      }
      dialEl.style.setProperty("--dial-angle", `${angle}deg`);
      dialEl.classList.remove("is-turning");
      void dialEl.offsetWidth;
      dialEl.classList.add("is-turning");
      const prevTimer = dialTimers.get(dialEl);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const nextTimer = window.setTimeout(() => {
        dialEl.classList.remove("is-turning");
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
        chTag.dataset.active = idx === 0 ? "false" : "true";
      }
      if (chDial) {
        chDial.dataset.active = idx === 0 ? "false" : "true";
      }
      if (!chScreen) {
        return;
      }
      if (idx === 0) {
        chScreen.classList.remove("is-active");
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
        chTagsWrap.innerHTML = "";
        for (const label of ch.tags) {
          const chip = document.createElement("span");
          chip.className = "hero-tv-ch-tag-chip";
          chip.textContent = label;
          chTagsWrap.appendChild(chip);
        }
      }
      chScreen.classList.add("is-active");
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
        chTag.dataset.active = nextIdx === 0 ? "false" : "true";
      }
      if (chDial) {
        chDial.dataset.active = nextIdx === 0 ? "false" : "true";
      }
      if (chSignal) {
        chSignal.textContent = "TUNING...";
        chSignal.dataset.tuning = "true";
      }
      if (staticEl) {
        staticEl.classList.remove("is-tuning");
        void staticEl.offsetWidth;
        staticEl.classList.add("is-tuning");
      }
      triggerCrtFlicker();

      chSwapTimer = window.setTimeout(() => {
        renderChannel(nextIdx);
        if (chCard) {
          chCard.classList.remove("is-locking");
          void chCard.offsetWidth;
          chCard.classList.add("is-locking");
        }
        if (osdEl) {
          osdEl.classList.remove("is-locking");
          void osdEl.offsetWidth;
          osdEl.classList.add("is-locking");
        }
        chSwapTimer = null;
      }, 105);

      lockTimer = window.setTimeout(() => {
        chCard?.classList.remove("is-locking");
        osdEl?.classList.remove("is-locking");
        if (chSignal) {
          chSignal.textContent = "SIGNAL LOCK";
          chSignal.dataset.tuning = "false";
        }
        lockTimer = null;
      }, 340);

      staticTimer = window.setTimeout(() => {
        staticEl?.classList.remove("is-tuning");
        staticTimer = null;
      }, 390);
    };

    const handleChannelCycle = (): void => {
      playSfx("dial");
      playSfx("static");
      channelIdx = (channelIdx + 1) % channels.length;
      chAngle += 60;
      rotateDial(chDial, chAngle);
      switchChannelWithEffect(channelIdx);
    };

    const syncTvAudioUi = (flashWhenPaused: boolean): void => {
      const playing = isWalkmanPlaying();
      const trackIdx = getCurrentWalkmanTrackIndex();
      const track = getCurrentWalkmanTrack();
      const trackNum = String(trackIdx + 1).padStart(2, "0");

      if (audioDial) {
        audioDial.dataset.active = playing ? "true" : "false";
      }
      if (audioTag) {
        audioTag.textContent = playing
          ? `BGM // ${trackNum} â™ª`
          : "BGM // PLAY";
        audioTag.dataset.active = playing ? "true" : "false";
      }
      if (audioOsd) {
        audioOsd.dataset.playing = playing ? "true" : "false";
        if (playing) {
          if (audioOsdTimer !== null) {
            window.clearTimeout(audioOsdTimer);
            audioOsdTimer = null;
          }
          audioOsd.classList.add("is-visible");
        } else if (flashWhenPaused) {
          audioOsd.classList.add("is-visible");
          if (audioOsdTimer !== null) {
            window.clearTimeout(audioOsdTimer);
          }
          audioOsdTimer = window.setTimeout(() => {
            audioOsd.classList.remove("is-visible");
            audioOsdTimer = null;
          }, 2600);
        } else {
          audioOsd.classList.remove("is-visible");
        }
      }
      if (audioLabel) {
        audioLabel.textContent = playing
          ? `â™ª ${track.lcdTitle}`
          : "â™ª AUDIO OFF";
      }
    };

    const handleAudioDial = (): void => {
      playSfx("dial");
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
      const isDark = getThemeMode() === "dark";
      if (themeTag) {
        themeTag.textContent = isDark ? "MODE // NIGHT" : "MODE // DAY";
        themeTag.dataset.active = isDark ? "true" : "false";
      }
      if (themeDial) {
        themeDial.dataset.active = isDark ? "true" : "false";
      }
    };

    const handleThemeDial = (): void => {
      playSfx("dial");
      themeAngle += 180;
      rotateDial(themeDial, themeAngle);
      const nextTheme = toggleThemeMode();
      triggerCrtFlicker();
      flashOsd(
        nextTheme === "dark" ? "MODE // MIDNIGHT" : "MODE // ICE-SILVER",
      );
    };

    chDial?.addEventListener("click", handleChannelCycle, { signal });
    chTrigger?.addEventListener("click", handleChannelCycle, { signal });
    chJumpBtn?.addEventListener(
      "click",
      () => {
        const active = channels[channelIdx] ?? channels[0];
        jumpToSection(active.targetId);
      },
      { signal },
    );
    chResetBtn?.addEventListener(
      "click",
      () => {
        playSfx("dial");
        playSfx("static");
        channelIdx = 0;
        chAngle += 60;
        rotateDial(chDial, chAngle);
        switchChannelWithEffect(0);
      },
      { signal },
    );

    audioDial?.addEventListener("click", handleAudioDial, { signal });
    audioTrigger?.addEventListener("click", handleAudioDial, { signal });
    window.addEventListener(
      WALKMAN_CHANGE_EVENT,
      () => {
        syncTvAudioUi(true);
      },
      { signal },
    );

    themeDial?.addEventListener("click", handleThemeDial, { signal });
    themeTrigger?.addEventListener("click", handleThemeDial, { signal });
    window.addEventListener(THEME_CHANGE_EVENT, syncTvThemeUi, { signal });

    renderChannel(0);
    syncTvAudioUi(false);
    syncTvThemeUi();
  }
}

function readRouteMode(): RouteMode {
  return document.body.getAttribute("data-route-mode") === "detail"
    ? "detail"
    : "home";
}

function updateSkySwatch(progress: number): void {
  if (cachedSwatchSteps.length === 0) {
    return;
  }

  const clamped = gsap.utils.clamp(0, 1, progress);
  const activeIdx = Math.min(
    cachedSwatchSteps.length - 1,
    Math.floor(clamped * cachedSwatchSteps.length),
  );
  if (activeIdx === lastSwatchIdx) {
    return;
  }
  lastSwatchIdx = activeIdx;

  cachedSwatchSteps.forEach((stepEl, index) => {
    stepEl.classList.toggle("is-active", index === activeIdx);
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
  const progressBar = document.querySelector<HTMLElement>(
    "[data-nav-progress]",
  );
  if (progressBar) {
    progressBar.style.transform = "";
  }
}

function bindPerfToggle(): void {
  toggleAbort?.abort();
  toggleAbort = new AbortController();

  const toggleBtn = document.getElementById("perf-toggle");
  if (!(toggleBtn instanceof HTMLButtonElement)) {
    return;
  }

  syncPerfToggleButton(toggleBtn);
  toggleBtn.addEventListener(
    "click",
    () => {
      togglePerfMode();
    },
    { signal: toggleAbort.signal },
  );
}

function showThemeToast(message: string): void {
  const toastEl = document.getElementById("persona-toast");
  if (!toastEl) {
    return;
  }
  const textEl = toastEl.querySelector<HTMLElement>("[data-toast-text]");
  if (textEl) {
    textEl.textContent = message;
  }
  toastEl.classList.add("is-visible");
  if (toastTimerId !== null) {
    window.clearTimeout(toastTimerId);
  }
  toastTimerId = window.setTimeout(() => {
    toastEl.classList.remove("is-visible");
    toastTimerId = null;
  }, 2400);
}

function bindSfxToggles(): void {
  sfxToggleAbort?.abort();
  sfxToggleAbort = new AbortController();

  syncSfxToggleButtons();
  const buttons =
    document.querySelectorAll<HTMLButtonElement>("[data-sfx-toggle]");
  for (const btn of buttons) {
    btn.addEventListener(
      "click",
      () => {
        const next = toggleSfx();
        if (next) {
          playSfx("ui-click");
        }
        showThemeToast(next ? "SFX // TACTILE ON" : "SFX // MUTED");
      },
      { signal: sfxToggleAbort.signal },
    );
  }
}

function setupLiveWibClock(): () => void {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>("[data-live-wib-clock]"),
  );
  if (nodes.length === 0) {
    return () => {};
  }

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const renderClock = (): void => {
    const label = `${formatter.format(new Date())} WIB`;
    for (const node of nodes) {
      if (node.textContent !== label) {
        node.textContent = label;
      }
    }
  };

  let intervalId: number | null = null;
  const startTimer = (): void => {
    if (intervalId !== null || document.hidden) {
      return;
    }
    renderClock();
    intervalId = window.setInterval(renderClock, 1000);
  };
  const stopTimer = (): void => {
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  };
  const onVis = (): void => {
    if (document.hidden) {
      stopTimer();
    } else {
      startTimer();
    }
  };

  startTimer();
  document.addEventListener("visibilitychange", onVis);

  return () => {
    stopTimer();
    document.removeEventListener("visibilitychange", onVis);
  };
}

function bindThemeToggles(): void {
  themeToggleAbort?.abort();
  themeToggleAbort = new AbortController();

  syncThemeToggleButtons();
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    "[data-theme-toggle]",
  );
  for (const btn of buttons) {
    btn.addEventListener(
      "click",
      () => {
        const next = toggleThemeMode();
        gsap.fromTo(
          scrollState,
          { spinBoost: next === "dark" ? -0.9 : 0.9 },
          {
            spinBoost: 0,
            duration: 0.7,
            ease: "power3.out",
            overwrite: "auto",
          },
        );
        showThemeToast(
          next === "dark"
            ? "â˜¾ THEME // MIDNIGHT DARK"
            : "â˜€ THEME // ICE-SILVER LIGHT",
        );
      },
      { signal: themeToggleAbort.signal },
    );
  }
}

function bindCardTilt(): () => void {
  const finePointer = window.matchMedia(
    "(hover: hover) and (pointer: fine)",
  ).matches;
  if (!finePointer) {
    return () => {};
  }

  const cards = Array.from(
    document.querySelectorAll<HTMLElement>("[data-tilt-card]"),
  );
  if (cards.length === 0) {
    return () => {};
  }

  const abort = new AbortController();
  const { signal } = abort;
  const cachedRects = new Map<HTMLElement, DOMRect>();

  const invalidateRects = (): void => {
    cachedRects.clear();
  };
  window.addEventListener("scroll", invalidateRects, { signal, passive: true });
  window.addEventListener("resize", invalidateRects, { signal, passive: true });

  for (const card of cards) {
    gsap.set(card, {
      transformPerspective: 1000,
      transformStyle: "preserve-3d",
    });

    const rotateXTo = gsap.quickTo(card, "rotateX", {
      duration: 0.28,
      ease: "power2.out",
    });
    const rotateYTo = gsap.quickTo(card, "rotateY", {
      duration: 0.28,
      ease: "power2.out",
    });

    card.addEventListener(
      "pointerenter",
      () => {
        if (getPerfMode() !== "aero") {
          return;
        }
        card.style.willChange = "transform";
        cachedRects.set(card, card.getBoundingClientRect());
      },
      { signal, passive: true },
    );

    card.addEventListener(
      "pointermove",
      (event: PointerEvent) => {
        if (getPerfMode() !== "aero") {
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

        const relX = gsap.utils.clamp(
          0,
          1,
          (event.clientX - rect.left) / rect.width,
        );
        const relY = gsap.utils.clamp(
          0,
          1,
          (event.clientY - rect.top) / rect.height,
        );

        card.style.setProperty("--mouse-x", `${(relX * 100).toFixed(1)}%`);
        card.style.setProperty("--mouse-y", `${(relY * 100).toFixed(1)}%`);

        const tiltY = (relX - 0.5) * 2 * MAX_TILT_DEG;
        const tiltX = (0.5 - relY) * 2 * MAX_TILT_DEG;
        rotateXTo(tiltX);
        rotateYTo(tiltY);
      },
      { signal, passive: true },
    );

    card.addEventListener(
      "pointerleave",
      () => {
        cachedRects.delete(card);
        rotateXTo(0);
        rotateYTo(0);
        card.style.willChange = "";
      },
      { signal, passive: true },
    );
  }

  return () => {
    abort.abort();
    cachedRects.clear();
    for (const card of cards) {
      card.style.willChange = "";
      card.style.removeProperty("--mouse-x");
      card.style.removeProperty("--mouse-y");
      gsap.set(card, {
        clearProps: "transform,transformPerspective,transformStyle",
      });
    }
  };
}

function bindMagneticHover(): () => void {
  const finePointer = window.matchMedia(
    "(hover: hover) and (pointer: fine)",
  ).matches;
  if (!finePointer) {
    return () => {};
  }

  const targets = Array.from(
    document.querySelectorAll<HTMLElement>("[data-magnetic]"),
  );
  if (targets.length === 0) {
    return () => {};
  }

  const abort = new AbortController();
  const { signal } = abort;
  const cachedRects = new Map<HTMLElement, DOMRect>();

  const invalidateRects = (): void => {
    cachedRects.clear();
  };
  window.addEventListener("scroll", invalidateRects, { signal, passive: true });
  window.addEventListener("resize", invalidateRects, { signal, passive: true });

  for (const el of targets) {
    const xTo = gsap.quickTo(el, "x", { duration: 0.26, ease: "power3.out" });
    const yTo = gsap.quickTo(el, "y", { duration: 0.26, ease: "power3.out" });

    el.addEventListener(
      "pointerenter",
      () => {
        if (getPerfMode() !== "aero") {
          return;
        }
        cachedRects.set(el, el.getBoundingClientRect());
      },
      { signal, passive: true },
    );

    el.addEventListener(
      "pointermove",
      (event: PointerEvent) => {
        if (getPerfMode() !== "aero") {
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
        const relX =
          (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const relY =
          (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
        xTo(gsap.utils.clamp(-1, 1, relX) * MAX_MAGNETIC_PX);
        yTo(gsap.utils.clamp(-1, 1, relY) * MAX_MAGNETIC_PX);
      },
      { signal, passive: true },
    );

    el.addEventListener(
      "pointerleave",
      () => {
        cachedRects.delete(el);
        xTo(0);
        yTo(0);
      },
      { signal, passive: true },
    );
  }

  return () => {
    abort.abort();
    cachedRects.clear();
    for (const el of targets) {
      gsap.set(el, { clearProps: "transform" });
    }
  };
}

function setNavSectionActive(activeId: string | null): void {
  const navLinks =
    document.querySelectorAll<HTMLAnchorElement>("[data-nav-section]");
  for (const link of navLinks) {
    link.classList.toggle(
      "is-active",
      activeId !== null && link.dataset.navSection === activeId,
    );
  }
  const activeChannel = activeId ?? "hero";
  const channelButtons =
    document.querySelectorAll<HTMLButtonElement>("[data-channel-btn]");
  for (const btn of channelButtons) {
    btn.dataset.active =
      btn.dataset.channelBtn === activeChannel ? "true" : "false";
  }
}

function setupActiveNavScrollSpy(skipWork = false): () => void {
  const navLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>("[data-nav-section]"),
  );
  const channelButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-channel-btn]"),
  );
  if (navLinks.length === 0 && channelButtons.length === 0) {
    return () => {};
  }

  if (readRouteMode() !== "home") {
    setNavSectionActive(null);
    return () => {};
  }

  const triggers: ScrollTrigger[] = [];
  const sectionIds = new Set<string>();
  for (const link of navLinks) {
    const sectionId = link.dataset.navSection;
    if (sectionId && !(skipWork && sectionId === "work")) {
      sectionIds.add(sectionId);
    }
  }
  sectionIds.add("highlights");

  for (const sectionId of sectionIds) {
    const sectionEl = document.getElementById(sectionId);
    if (!sectionEl) {
      continue;
    }
    const st = ScrollTrigger.create({
      trigger: sectionEl,
      start: "top 52%",
      end: "bottom 38%",
      onEnter: () => setNavSectionActive(sectionId),
      onEnterBack: () => setNavSectionActive(sectionId),
    });
    triggers.push(st);
  }

  const heroEl = document.getElementById("hero");
  if (heroEl) {
    triggers.push(
      ScrollTrigger.create({
        trigger: heroEl,
        start: "top top",
        end: "bottom 45%",
        onEnter: () => setNavSectionActive("hero"),
        onEnterBack: () => setNavSectionActive("hero"),
      }),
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
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/") {
    return { kicker: "INDEX // 00", title: "OVERVIEW", jp: "åºç« " };
  }
  if (normalized === "/work/siagapadang") {
    return { kicker: "CASE // â‘ ", title: "SIAGAPADANG", jp: "çµŒè·¯æŽ¢ç´¢" };
  }
  if (normalized === "/work/eva") {
    return {
      kicker: "CASE // â‘¡",
      title: "EVA ASSISTANT",
      jp: "è¨˜æ†¶åŸºç›¤",
    };
  }
  if (normalized === "/work/portal-proteksi-tanaman") {
    return { kicker: "CASE // â‘¢", title: "PORTAL UNAND", jp: "å­¦è¡“åŸºç›¤" };
  }
  if (normalized === "/work/facultyware") {
    return { kicker: "CASE // â‘£", title: "FACULTYWARE", jp: "æ¥­å‹™è¨­è¨ˆ" };
  }
  if (normalized === "/notes") {
    return {
      kicker: "ARCHIVE // NOTES",
      title: "ENGINEERING NOTES",
      jp: "æŠ€è¡“è¨˜éŒ²",
    };
  }
  if (normalized.startsWith("/notes/")) {
    const slug = normalized.slice("/notes/".length);
    return {
      kicker: "NOTE // LOG",
      title: slug.toUpperCase().replace(/-/g, " ").slice(0, 26),
      jp: "æŠ€è¡“è¨˜éŒ²",
    };
  }
  return {
    kicker: "ROUTE // TRANSFER",
    title: "HABIBDEV.SITE",
    jp: "ç§»å‹•ä¸­",
  };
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
  wipe.classList.remove("is-entering", "is-leaving");
}

function handleRouteBeforePreparation(event: Event): void {
  if (
    getPerfMode() !== "aero" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  const prepEvent = event as Partial<AstroBeforePreparationEvent>;
  if (
    prepEvent.from &&
    prepEvent.to &&
    prepEvent.from.pathname === prepEvent.to.pathname
  ) {
    return;
  }

  const wipe = document.getElementById("persona-route-wipe");
  if (!wipe) {
    return;
  }

  const direction: "forward" | "back" =
    prepEvent.direction === "back" ? "back" : "forward";
  const targetPath = prepEvent.to?.pathname ?? "/";
  const badge = resolveRouteBadge(targetPath);

  const kickerEl = wipe.querySelector<HTMLElement>("[data-wipe-kicker]");
  const titleEl = wipe.querySelector<HTMLElement>("[data-wipe-title]");
  const jpEl = wipe.querySelector<HTMLElement>("[data-wipe-jp]");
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

  wipe.classList.remove("is-entering", "is-leaving");
  wipe.dataset.dir = direction;
  void wipe.offsetWidth;
  wipe.classList.add("is-entering");

  gsap.fromTo(
    scrollState,
    { spinBoost: direction === "back" ? -1.4 : 1.4 },
    { spinBoost: 0, duration: 0.9, ease: "power3.out", overwrite: "auto" },
  );

  const mainEl = document.querySelector<HTMLElement>("main");
  if (mainEl) {
    gsap.to(mainEl, {
      y: -12,
      scale: 0.988,
      opacity: 0.65,
      duration: 0.26,
      ease: "power2.in",
      overwrite: "auto",
    });
  }

  if (typeof prepEvent.loader === "function") {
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
  const wipe = document.getElementById("persona-route-wipe");
  if (
    !wipe ||
    (!isRouteTransitionActive && !wipe.classList.contains("is-entering"))
  ) {
    return;
  }

  if (routeWipeTimerId !== null) {
    window.clearTimeout(routeWipeTimerId);
    routeWipeTimerId = null;
  }

  const mainEl = document.querySelector<HTMLElement>("main");
  if (mainEl) {
    gsap.fromTo(
      mainEl,
      { y: 16, opacity: 0.15 },
      {
        y: 0,
        opacity: 1,
        duration: 0.44,
        ease: "expo.out",
        clearProps: "transform,opacity",
        overwrite: "auto",
      },
    );
  }

  window.requestAnimationFrame(() => {
    wipe.classList.remove("is-entering");
    wipe.classList.add("is-leaving");
    routeWipeTimerId = window.setTimeout(() => {
      resetRouteWipe(wipe);
    }, ROUTE_WIPE_LEAVE_CLEAN_MS);
  });
}

function setupHeroTvZoom(): () => void {
  const runway = document.querySelector<HTMLElement>("[data-hero-tv-runway]");
  const stage = runway?.querySelector<HTMLElement>("[data-hero-tv-stage]");
  const unit = runway?.querySelector<HTMLElement>("[data-tv-unit]") ?? null;
  const portal = runway?.querySelector<HTMLElement>("[data-tv-portal]");
  const heroContent = runway?.querySelector<HTMLElement>(
    "[data-tv-hero-content]",
  );
  const shell = runway?.querySelector<HTMLElement>("[data-tv-shell]");
  const shellInner =
    shell?.querySelector<HTMLElement>(".hero-tv-shell-inner") ?? null;
  const aperture = runway?.querySelector<HTMLElement>("[data-tv-aperture]");
  const crtFx = runway?.querySelector<HTMLElement>("[data-tv-crt-fx]");
  const screenBg = runway?.querySelector<HTMLElement>("[data-tv-screen-bg]");
  const backdrop = runway?.querySelector<HTMLElement>("[data-tv-backdrop]");
  const scrollCue = runway?.querySelector<HTMLElement>("[data-tv-scroll-cue]");

  if (!runway || !stage || !portal || !heroContent || !shell || !aperture) {
    return () => {};
  }

  const ease = gsap.parseEase("power2.inOut");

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
  let portalExpanded = false;
  let cachedStageRect = { left: 0, top: 0, width: 1, height: 1 };
  let cachedShellBounds = { left: 0, right: 0, top: 0, bottom: 0 };
  let lastTiltNx = Number.NaN;
  let lastTiltNy = Number.NaN;
  let lastTiltP = -1;
  let lastGradNx = Number.NaN;
  let lastGradNy = Number.NaN;

  const canTilt = window.matchMedia("(pointer: fine)").matches;
  const liquidSvg =
    backdrop?.querySelector<SVGSVGElement>("[data-tv-liquid-svg]") ?? null;
  const gradA =
    liquidSvg?.querySelector<SVGLinearGradientElement>(
      '[data-liquid-grad="a"]',
    ) ?? null;
  const gradB =
    liquidSvg?.querySelector<SVGLinearGradientElement>(
      '[data-liquid-grad="b"]',
    ) ?? null;
  const gradDrop =
    liquidSvg?.querySelector<SVGRadialGradientElement>(
      '[data-liquid-grad="drop"]',
    ) ?? null;
  const cursorOrb =
    liquidSvg?.querySelector<SVGGElement>("[data-liquid-cursor-orb]") ?? null;

  const ribbonStates = liquidSvg
    ? Array.from(
        liquidSvg.querySelectorAll<SVGGElement>("[data-liquid-ribbon]"),
      ).map((el, i) => ({
        el,
        baseX: Number.parseFloat(el.dataset.cx ?? "0") || 0,
        baseY: Number.parseFloat(el.dataset.cy ?? "0") || 0,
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
    ? Array.from(
        liquidSvg.querySelectorAll<SVGGElement>("[data-liquid-drop]"),
      ).map((el) => ({
        el,
        baseX: Number.parseFloat(el.dataset.cx ?? "0") || 0,
        baseY: Number.parseFloat(el.dataset.cy ?? "0") || 0,
        r: Number.parseFloat(el.dataset.r ?? "34") || 34,
        phase: Number.parseFloat(el.dataset.phase ?? "0") || 0,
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
    rect: { left: number; top: number; width: number; height: number },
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
    if (
      Math.abs(curNx - lastTiltNx) < 0.0005 &&
      Math.abs(curNy - lastTiltNy) < 0.0005 &&
      Math.abs(lastAppliedP - lastTiltP) < 0.0005
    ) {
      return;
    }
    lastTiltNx = curNx;
    lastTiltNy = curNy;
    lastTiltP = lastAppliedP;

    const tiltFactor = gsap.utils.clamp(
      0,
      1,
      1 - Math.max(0, lastAppliedP) / 0.14,
    );
    if (tiltFactor <= 0.005) {
      if (unit) {
        unit.style.transform = "";
      }
      if (backdrop) {
        backdrop.style.removeProperty("--tv-px");
        backdrop.style.removeProperty("--tv-py");
      }
      if (crtFx) {
        crtFx.style.removeProperty("--tv-gx");
        crtFx.style.removeProperty("--tv-gy");
      }
      return;
    }

    if (unit) {
      const rx = -curNy * 3.0 * tiltFactor;
      const ry = curNx * 3.4 * tiltFactor;
      unit.style.transform = `rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
    }
    if (backdrop) {
      backdrop.style.setProperty(
        "--tv-px",
        `${(-curNx * 14 * tiltFactor).toFixed(2)}px`,
      );
      backdrop.style.setProperty(
        "--tv-py",
        `${(-curNy * 10 * tiltFactor).toFixed(2)}px`,
      );
    }
    if (crtFx) {
      crtFx.style.setProperty(
        "--tv-gx",
        `${(32 + curNx * 24 * tiltFactor).toFixed(1)}%`,
      );
      crtFx.style.setProperty(
        "--tv-gy",
        `${(26 + curNy * 18 * tiltFactor).toFixed(1)}%`,
      );
    }
  };

  const shouldRunLiquidLoop = (): boolean =>
    !document.hidden && lastAppliedP < 0.02 && (liquidSvg !== null || canTilt);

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
      const ambX =
        Math.sin(liquidClock * 0.95 + d.phase) * 14 +
        Math.cos(liquidClock * 0.48 + d.phase * 1.4) * 6;
      const ambY =
        Math.cos(liquidClock * 0.8 + d.phase * 1.2) * 16 +
        Math.sin(liquidClock * 0.42 + d.phase) * 5;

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
      const angleDeg =
        speed > 0.08 ? (Math.atan2(d.vy, d.vx) * 180) / Math.PI : 0;

      d.el.setAttribute(
        "transform",
        `translate(${(d.baseX + d.x).toFixed(2)} ${(d.baseY + d.y).toFixed(2)}) rotate(${angleDeg.toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) rotate(${(-angleDeg).toFixed(1)})`,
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
          fRot += (dy / 220) * factor * 0.65 + pointerVx * factor * 0.012;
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
        "transform",
        `translate(${r.x.toFixed(2)} ${r.y.toFixed(2)}) rotate(${r.rot.toFixed(2)} ${r.baseX} ${r.baseY}) skewX(${r.skew.toFixed(2)})`,
      );
    }

    if (
      Math.abs(curNx - lastGradNx) > 0.002 ||
      Math.abs(curNy - lastGradNy) > 0.002
    ) {
      lastGradNx = curNx;
      lastGradNy = curNy;
      if (gradDrop) {
        gradDrop.setAttribute("cx", `${(34 + curNx * 20).toFixed(1)}%`);
        gradDrop.setAttribute("cy", `${(28 + curNy * 18).toFixed(1)}%`);
      }
      if (gradA) {
        gradA.setAttribute("x1", `${(curNx * 22).toFixed(1)}%`);
        gradA.setAttribute("y1", `${(curNy * 18).toFixed(1)}%`);
        gradA.setAttribute("x2", `${(100 - curNx * 16).toFixed(1)}%`);
        gradA.setAttribute("y2", `${(100 - curNy * 14).toFixed(1)}%`);
      }
      if (gradB) {
        gradB.setAttribute("x1", `${(100 - curNx * 20).toFixed(1)}%`);
        gradB.setAttribute("y1", `${(curNy * 16).toFixed(1)}%`);
        gradB.setAttribute("x2", `${(curNx * 18).toFixed(1)}%`);
        gradB.setAttribute("y2", `${(100 - curNy * 14).toFixed(1)}%`);
      }
    }

    if (cursorOrb) {
      const orbLerp = 1 - Math.pow(1 - 0.16, dt);
      orbX += (pointerSvgX - orbX) * orbLerp;
      orbY += (pointerSvgY - orbY) * orbLerp;
      orbOpacity += (orbTargetOpacity - orbOpacity) * orbLerp;
      const orbSpeed = Math.hypot(pointerSvgX - orbX, pointerSvgY - orbY);
      const orbScale = 0.34 + Math.min(0.14, orbSpeed * 0.0025);
      cursorOrb.setAttribute(
        "opacity",
        (orbOpacity * gsap.utils.clamp(0, 1, 1 - lastAppliedP / 0.14)).toFixed(
          3,
        ),
      );
      cursorOrb.setAttribute(
        "transform",
        `translate(${orbX.toFixed(1)} ${orbY.toFixed(1)}) scale(${orbScale.toFixed(3)})`,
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
    const rect =
      cachedStageRect.width > 1
        ? cachedStageRect
        : stage.getBoundingClientRect();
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

    const insideTv =
      e.clientX >= cachedShellBounds.left - 12 &&
      e.clientX <= cachedShellBounds.right + 12 &&
      e.clientY >= cachedShellBounds.top - 12 &&
      e.clientY <= cachedShellBounds.bottom + 12;
    const targetEl = e.target instanceof Element ? e.target : null;
    const overControl = Boolean(targetEl?.closest("button, a"));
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
    if (targetEl?.closest("button, a, [data-tv-channel-screen]")) {
      return;
    }
    const rect =
      cachedStageRect.width > 1
        ? cachedStageRect
        : stage.getBoundingClientRect();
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
    stage.addEventListener("pointermove", onStagePointerMove, {
      passive: true,
    });
    stage.addEventListener("pointerleave", onStagePointerLeave, {
      passive: true,
    });
    stage.addEventListener("pointerdown", onStagePointerDown, {
      passive: true,
    });
  }
  document.addEventListener("visibilitychange", onLiquidVisibility);
  ensureLiquidLoop();

  const measure = (): void => {
    const prevUnitTransform = unit ? unit.style.transform : "";
    const prevShellTransform = shell.style.transform;
    const prevShellOrigin = shell.style.transformOrigin;
    const prevContentTransform = heroContent.style.transform;

    if (unit) {
      unit.style.transform = "none";
    }
    shell.style.transform = "none";
    shell.style.transformOrigin = "0 0";
    portal.style.left = "0px";
    portal.style.top = "0px";
    portal.style.width = "100%";
    portal.style.height = "100%";
    portal.style.borderRadius = "0px";
    portal.style.overflow = "visible";
    portal.style.transform = "none";
    heroContent.style.width = "";
    heroContent.style.transform = "none";

    const stageRect = stage.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const apRect = aperture.getBoundingClientRect();
    const contentRect = heroContent.getBoundingClientRect();

    cachedStageRect = {
      left: stageRect.left,
      top: stageRect.top,
      width: Math.max(stageRect.width, 1),
      height: Math.max(stageRect.height, 1),
    };
    cachedShellBounds = {
      left: shellRect.left,
      right: shellRect.right,
      top: shellRect.top,
      bottom: shellRect.bottom,
    };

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
      Math.min((apW * 0.92) / heroNativeW, (apH * 0.88) / heroNativeH),
    );

    if (crtFx) {
      crtFx.style.left = "0px";
      crtFx.style.top = "0px";
      crtFx.style.right = "0px";
      crtFx.style.bottom = "0px";
      crtFx.style.width = "100%";
      crtFx.style.height = "100%";
      crtFx.style.transform = "none";
    }

    heroContent.style.width = `${vw}px`;
    portalExpanded = false;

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

    const shellOpacity =
      t < 0.66 ? 1 : gsap.utils.clamp(0, 1, 1 - (t - 0.66) / 0.26);
    shell.style.transformOrigin = `${apCx - tvLeft}px ${apCy - tvTop}px`;
    shell.style.transform = `translate3d(${curCx - apCx}px, ${curCy - apCy}px, 0) scale(${tvScale})`;
    shell.style.opacity = shellOpacity.toFixed(3);
    shell.style.visibility = shellOpacity <= 0.005 ? "hidden" : "visible";

    if (shellInner) {
      shellInner.style.filter = t > 0.28 ? "none" : "";
    }

    const scaleT = gsap.utils.clamp(0, 1, t / 0.84);
    if (t >= 0.992) {
      if (!portalExpanded || force) {
        portalExpanded = true;
        portal.style.left = "0px";
        portal.style.top = "0px";
        portal.style.right = "0px";
        portal.style.bottom = "0px";
        portal.style.width = "100%";
        portal.style.height = "100%";
        portal.style.borderRadius = "0px";
        portal.style.overflow = "visible";
        portal.style.transform = "none";
      }
      heroContent.style.transform = "none";
    } else {
      if (portalExpanded || force) {
        portalExpanded = false;
        portal.style.left = `${apLeft.toFixed(1)}px`;
        portal.style.top = `${apTop.toFixed(1)}px`;
        portal.style.right = "auto";
        portal.style.bottom = "auto";
        portal.style.width = `${apW.toFixed(1)}px`;
        portal.style.height = `${apH.toFixed(1)}px`;
        portal.style.borderRadius = "26px";
        portal.style.overflow = "hidden";
        portal.style.transformOrigin = "center center";
      }
      portal.style.transform = `translate3d(${(curCx - apCx).toFixed(2)}px, ${(curCy - apCy).toFixed(2)}px, 0) scale(${tvScale.toFixed(4)})`;
      const heroScale = heroMinScale + (1 - heroMinScale) * scaleT;
      const innerScale = heroScale / Math.max(tvScale, 0.001);
      heroContent.style.transform = `scale(${innerScale.toFixed(4)})`;
    }

    const fxOpacity = gsap.utils.clamp(0, 1, 1 - Math.max(0, t - 0.42) / 0.42);
    if (crtFx) {
      crtFx.style.opacity = fxOpacity.toFixed(3);
      crtFx.style.visibility = fxOpacity <= 0.005 ? "hidden" : "visible";
    }
    if (screenBg) {
      screenBg.style.opacity = fxOpacity.toFixed(3);
    }
    if (backdrop) {
      const bgOpacity =
        t < 0.5 ? 1 : gsap.utils.clamp(0, 1, 1 - (t - 0.5) / 0.38);
      backdrop.style.opacity = bgOpacity.toFixed(3);
      backdrop.style.visibility = bgOpacity <= 0.005 ? "hidden" : "visible";
      backdrop.dataset.paused = bgOpacity <= 0.005 ? "true" : "false";
      scrollState.occluded = bgOpacity >= 0.995;
    } else {
      scrollState.occluded = false;
    }
    if (scrollCue) {
      const cueOpacity = gsap.utils.clamp(0, 1, 1 - t / 0.22);
      scrollCue.style.opacity = cueOpacity.toFixed(3);
      scrollCue.style.pointerEvents = t > 0.18 ? "none" : "auto";
    }
    const shouldHideNav = t < 0.72 ? "true" : "false";
    if (document.documentElement.dataset.tvNavHidden !== shouldHideNav) {
      document.documentElement.dataset.tvNavHidden = shouldHideNav;
    }
    stage.dataset.tvZoomed = t > 0.08 ? "true" : "false";
    syncTilt();
    ensureLiquidLoop();
  };

  measure();
  applyProgress(0, true);
  stage.setAttribute("data-tv-ready", "true");

  const zoomProxy = { p: 0 };
  const zoomTween = gsap.to(zoomProxy, {
    p: 1,
    ease: "none",
    scrollTrigger: {
      trigger: runway,
      start: "top top",
      end: "bottom bottom",
      scrub: isSmoothScrollActive() ? true : 0.42,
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
      stage.removeEventListener("pointermove", onStagePointerMove);
      stage.removeEventListener("pointerleave", onStagePointerLeave);
      stage.removeEventListener("pointerdown", onStagePointerDown);
    }
    document.removeEventListener("visibilitychange", onLiquidVisibility);
    if (liquidRafId !== null) {
      window.cancelAnimationFrame(liquidRafId);
      liquidRafId = null;
    }
    if (unit) {
      unit.style.removeProperty("transform");
    }
    if (backdrop) {
      backdrop.style.removeProperty("--tv-px");
      backdrop.style.removeProperty("--tv-py");
    }
    if (crtFx) {
      crtFx.style.removeProperty("--tv-gx");
      crtFx.style.removeProperty("--tv-gy");
    }
    zoomTween.scrollTrigger?.kill();
    zoomTween.kill();
    scrollState.occluded = false;
    stage.removeAttribute("data-tv-ready");
    delete stage.dataset.tvZoomed;
    delete document.documentElement.dataset.tvNavHidden;
    if (backdrop) {
      delete backdrop.dataset.paused;
    }
    if (shellInner) {
      shellInner.style.removeProperty("filter");
    }
    for (const el of [
      shell,
      portal,
      heroContent,
      crtFx,
      screenBg,
      backdrop,
      scrollCue,
    ]) {
      if (!el) {
        continue;
      }
      el.style.removeProperty("transform");
      el.style.removeProperty("transform-origin");
      el.style.removeProperty("opacity");
      el.style.removeProperty("visibility");
      el.style.removeProperty("clip-path");
      el.style.removeProperty("border-radius");
      el.style.removeProperty("overflow");
      el.style.removeProperty("pointer-events");
      el.style.removeProperty("left");
      el.style.removeProperty("top");
      el.style.removeProperty("right");
      el.style.removeProperty("bottom");
      el.style.removeProperty("width");
      el.style.removeProperty("height");
    }
  };
}

function setupShotWorkHorizontal(): () => void {
  const runway = document.querySelector<HTMLElement>("[data-shot-work-runway]");
  const stage = runway?.querySelector<HTMLElement>("[data-shot-work-stage]");
  const track = runway?.querySelector<HTMLElement>("[data-shot-work-track]");
  const workEl = runway?.querySelector<HTMLElement>("#work");
  const workHeading = runway?.querySelector<HTMLElement>("#work-heading");
  const gunEnter = runway?.querySelector<HTMLElement>("[data-shot-gun-enter]");
  const gunBtn = runway?.querySelector<HTMLElement>("[data-shot-gun]");
  const gunImg = gunBtn?.querySelector<HTMLElement>("img") ?? gunBtn;
  const hudTop = runway?.querySelector<HTMLElement>("[data-shot-hud-top]");
  const hudBottom = runway?.querySelector<HTMLElement>(
    "[data-shot-hud-bottom]",
  );
  const sfxEl = runway?.querySelector<HTMLElement>("[data-shot-sfx]");
  const unifiedFlash = runway?.querySelector<HTMLElement>(
    "[data-shot-unified-flash]",
  );
  const unifiedBeam = runway?.querySelector<HTMLElement>(
    "[data-shot-unified-beam]",
  );
  const revealIndigo = runway?.querySelector<HTMLElement>(
    '[data-shot-reveal="indigo"]',
  );
  const revealCyan = runway?.querySelector<HTMLElement>(
    '[data-shot-reveal="cyan"]',
  );
  const revealYellow = runway?.querySelector<HTMLElement>(
    '[data-shot-reveal="yellow"]',
  );
  const corridorParallax = runway?.querySelector<HTMLElement>(
    "[data-corridor-parallax]",
  );
  const evacRoute =
    runway?.querySelector<SVGGeometryElement>("[data-evac-route]");
  const hudFill = runway?.querySelector<HTMLElement>("[data-work-hud-fill]");
  const activeLabel = runway?.querySelector<HTMLElement>(
    "[data-work-active-label]",
  );
  const cardSlots = runway
    ? Array.from(runway.querySelectorAll<HTMLElement>(".work-card-slot"))
    : [];

  if (!runway || !stage || !track || !workEl) {
    return () => {};
  }

  const PAN_START = 0;
  const PAN_END = 0.94;
  const totalCards = cardSlots.length;
  const cardTitles = cardSlots.map((slot, idx) => {
    const title = slot.dataset.projectTitle?.trim() || `PROJECT ${idx + 1}`;
    return `${String(idx + 1).padStart(2, "0")} / ${String(totalCards).padStart(2, "0")} · ${title}`;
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
  const workNavLink = document.querySelector<HTMLAnchorElement>(
    '[data-nav-section="work"]',
  );
  let autoShotTl: gsap.core.Timeline | null = null;

  const setPreShotState = (): void => {
    if (unifiedFlash) {
      gsap.set(unifiedFlash, { scale: 0.08, opacity: 0, rotation: -14 });
    }
    if (sfxEl) {
      gsap.set(sfxEl, { scale: 0.54, rotation: -14, opacity: 0 });
    }
    if (revealIndigo) {
      gsap.set(revealIndigo, { scaleX: 0, opacity: 0.15 });
    }
    if (revealCyan) {
      gsap.set(revealCyan, { scaleX: 0, opacity: 0.15 });
    }
    if (revealYellow) {
      gsap.set(revealYellow, { scaleX: 0, opacity: 0.15 });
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
      gsap.set(revealIndigo, { scaleX: 1, opacity: 1 });
    }
    if (revealCyan) {
      gsap.set(revealCyan, { scaleX: 1, opacity: 1 });
    }
    if (revealYellow) {
      gsap.set(revealYellow, { scaleX: 1, opacity: 1 });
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
    for (const el of [
      gunBtn,
      unifiedFlash,
      sfxEl,
      revealIndigo,
      revealCyan,
      revealYellow,
    ]) {
      if (el) {
        gsap.killTweensOf(el);
      }
    }

    const tl = gsap.timeline();
    if (revealYellow) {
      tl.to(
        revealYellow,
        { scaleX: 0, opacity: 0.15, duration: 0.62, ease: "power3.in" },
        0,
      );
    }
    if (revealCyan) {
      tl.to(
        revealCyan,
        { scaleX: 0, opacity: 0.15, duration: 0.68, ease: "power3.in" },
        0.08,
      );
    }
    if (revealIndigo) {
      tl.to(
        revealIndigo,
        { scaleX: 0, opacity: 0.15, duration: 0.72, ease: "power3.in" },
        0.16,
      );
    }
    if (sfxEl) {
      tl.to(
        sfxEl,
        {
          scale: 0.54,
          rotation: -14,
          opacity: 0,
          duration: 0.38,
          ease: "power2.in",
        },
        0.04,
      );
    }
    if (unifiedFlash) {
      tl.to(
        unifiedFlash,
        {
          scale: 0.08,
          opacity: 0,
          rotation: -14,
          duration: 0.36,
          ease: "power3.in",
        },
        0.24,
      );
    }
    if (gunBtn) {
      tl.to(
        gunBtn,
        { x: -10, rotation: -1.5, duration: 0.18, ease: "power2.out" },
        0.18,
      ).to(
        gunBtn,
        { x: 0, rotation: 0, duration: 0.28, ease: "power2.inOut" },
        0.36,
      );
    }

    autoShotTl = tl;

    gsap.fromTo(
      scrollState,
      { spinBoost: -0.9 },
      { spinBoost: 0, duration: 0.9, ease: "power2.out", overwrite: "auto" },
    );
  };

  const playAutoShot = (): void => {
    if (autoShotTl) {
      autoShotTl.kill();
      autoShotTl = null;
    }
    for (const el of [
      gunBtn,
      unifiedFlash,
      sfxEl,
      revealIndigo,
      revealCyan,
      revealYellow,
    ]) {
      if (el) {
        gsap.killTweensOf(el);
      }
    }
    setPreShotState();

    const tl = gsap.timeline({ delay: 0.38 });
    if (gunBtn) {
      tl.to(
        gunBtn,
        { x: -36, rotation: -4.5, duration: 0.24, ease: "power3.out" },
        0,
      )
        .to(
          gunBtn,
          { x: 6, rotation: 1, duration: 0.34, ease: "power2.inOut" },
          0.24,
        )
        .to(
          gunBtn,
          { x: 0, rotation: 0, duration: 0.65, ease: "power3.out" },
          0.58,
        );
    }
    if (unifiedFlash) {
      tl.to(
        unifiedFlash,
        {
          scale: 1.34,
          opacity: 1,
          rotation: 6,
          duration: 0.26,
          ease: "power3.out",
        },
        0,
      ).to(
        unifiedFlash,
        {
          scale: 0.9,
          opacity: 0.94,
          rotation: 0,
          duration: 0.72,
          ease: "power2.out",
        },
        0.26,
      );
    }
    if (sfxEl) {
      tl.to(
        sfxEl,
        {
          scale: 1,
          rotation: -4,
          opacity: 1,
          duration: 0.78,
          ease: "back.out(1.65)",
        },
        0.1,
      );
    }
    if (revealIndigo) {
      tl.to(
        revealIndigo,
        { scaleX: 1, opacity: 1, duration: 1.45, ease: "power3.out" },
        0.06,
      );
    }
    if (revealCyan) {
      tl.to(
        revealCyan,
        { scaleX: 1, opacity: 1, duration: 1.55, ease: "power3.out" },
        0.22,
      );
    }
    if (revealYellow) {
      tl.to(
        revealYellow,
        { scaleX: 1, opacity: 1, duration: 1.65, ease: "power3.out" },
        0.38,
      );
    }

    autoShotTl = tl;

    gsap.fromTo(
      scrollState,
      { spinBoost: 1.5 },
      {
        spinBoost: 0,
        delay: 0.38,
        duration: 1.8,
        ease: "power2.out",
        overwrite: "auto",
      },
    );
  };

  setPreShotState();

  const measure = (): void => {
    const prevTrackTransform = track.style.transform;
    const prevGunEnterTransform = gunEnter?.style.transform ?? "";
    const prevGunBtnTransform = gunBtn?.style.transform ?? "";

    track.style.transform = "none";
    if (gunEnter) {
      gunEnter.style.transform = "none";
    }
    if (gunBtn) {
      gunBtn.style.transform = "none";
    }

    vw = Math.max(stage.clientWidth, window.innerWidth, 1);
    vh = Math.max(window.innerHeight, 1);

    const trackRect = track.getBoundingClientRect();
    if (gunImg) {
      const gunRect = gunImg.getBoundingClientRect();
      const muzzleX = Math.max(
        120,
        Math.round(gunRect.right - trackRect.left - 10),
      );
      track.style.setProperty("--shot-muzzle-x", `${muzzleX}px`);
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
  ScrollTrigger.addEventListener("refreshInit", measure);

  // Auto-triggered explosive shot when entering the pistol stage (time-based, not scrubbed)
  const autoShotTrigger = ScrollTrigger.create({
    trigger: runway,
    start: "top 12%",
    onEnter: playAutoShot,
    onLeaveBack: retractAutoShot,
  });

  if (autoShotTrigger.progress > 0 || window.location.hash === "#work") {
    setPostShotState();
  }

  // Conflict-free entrance: animates ONLY outer wrapper & HUD blocks before pinning
  const entryTl = gsap.timeline({
    scrollTrigger: {
      trigger: runway,
      start: "top 86%",
      end: "top top",
      scrub: isSmoothScrollActive() ? true : 0.7,
    },
  });

  if (gunEnter) {
    entryTl.fromTo(
      gunEnter,
      { x: -90, opacity: 0 },
      { x: 0, opacity: 1, ease: "power3.out" },
      0,
    );
  }
  if (hudTop) {
    entryTl.fromTo(
      hudTop,
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, ease: "power2.out" },
      0.06,
    );
  }
  if (hudBottom) {
    entryTl.fromTo(
      hudBottom,
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, ease: "power2.out" },
      0.1,
    );
  }

  const horizTl = gsap.timeline({
    scrollTrigger: {
      trigger: runway,
      start: "top top",
      end: "bottom bottom",
      scrub: isSmoothScrollActive() ? true : 0.9,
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

        const shouldBeActive = self.isActive && p >= 0.22;
        if (shouldBeActive !== workNavActive) {
          workNavActive = shouldBeActive;
          if (shouldBeActive) {
            setNavSectionActive("work");
          } else if (workNavLink?.classList.contains("is-active")) {
            setNavSectionActive(null);
          }
        }

        if (hudFill) {
          const fillScale = gsap.utils.clamp(
            0,
            1,
            (p - 0.22) / (PAN_END - 0.22),
          );
          hudFill.style.transform = `scaleX(${fillScale.toFixed(4)})`;
        }

        if (activeLabel && cardCenters.length > 0) {
          const panFraction = gsap.utils.clamp(
            0,
            1,
            (p - PAN_START) / (PAN_END - PAN_START),
          );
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

  // 0.00 -> 0.94: Single silky horizontal pan across narrow blast -> flaring blast -> full-screen Selected Work
  horizTl.to(
    track,
    {
      x: () => -maxShift,
      ease: "none",
      duration: PAN_END - PAN_START,
    },
    PAN_START,
  );

  if (corridorParallax) {
    horizTl.fromTo(
      corridorParallax,
      { x: -36, opacity: 0.72 },
      { x: 44, opacity: 1, ease: "none", duration: 0.28 },
      0.04,
    );
  }

  if (workHeading) {
    horizTl.fromTo(
      workHeading,
      { y: 20, x: -12, opacity: 0 },
      {
        y: 0,
        x: 0,
        opacity: 1,
        duration: 0.12,
        ease: "expo.out",
      },
      0.22,
    );
  }

  cardSlots.forEach((slot, idx) => {
    const startAt = 0.25 + idx * 0.11;
    horizTl.fromTo(
      slot,
      { y: 18, scale: 0.96, rotation: -1, opacity: 0.2 },
      {
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        duration: 0.14,
        ease: "power3.out",
      },
      startAt,
    );
  });

  if (evacRoute) {
    horizTl.to(
      evacRoute,
      { strokeDashoffset: 0, duration: 0.22, ease: "none" },
      0.3,
    );
  }

  // Brief landing breath before releasing to vertical scroll
  horizTl.to({}, { duration: 0.06 }, PAN_END);

  if (window.location.hash === "#work") {
    window.requestAnimationFrame(() => {
      scrollToHorizontalWork("auto");
    });
  }

  return () => {
    ScrollTrigger.removeEventListener("refreshInit", measure);
    if (autoShotTl) {
      autoShotTl.kill();
      autoShotTl = null;
    }
    autoShotTrigger.kill();
    entryTl.scrollTrigger?.kill();
    entryTl.kill();
    horizTl.scrollTrigger?.kill();
    horizTl.kill();
    runway.style.removeProperty("height");
    track.style.removeProperty("--shot-muzzle-x");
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
        gsap.set(el, { clearProps: "transform,opacity,clipPath" });
      }
    }
    if (evacRoute) {
      gsap.set(evacRoute, { clearProps: "strokeDasharray,strokeDashoffset" });
    }
    if (activeLabel && cardTitles.length > 0) {
      activeLabel.textContent = cardTitles[0];
    }
  };
}

function setupExperienceFocusRail(): () => void {
  const listEl = document.querySelector<HTMLElement>("[data-exp-list]");
  const railEl = document.querySelector<HTMLElement>("[data-exp-rail]");
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>("[data-exp-row]"),
  );

  if (!listEl || !railEl || rows.length === 0) {
    return () => {};
  }

  listEl.classList.add("has-focus-rail");
  const railYTo = gsap.quickTo(railEl, "y", {
    duration: 0.3,
    ease: "expo.out",
  });
  const railScaleYTo = gsap.quickTo(railEl, "scaleY", {
    duration: 0.3,
    ease: "expo.out",
  });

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
      row.classList.toggle("is-focused", row === targetRow);
    }
    const metric = rowMetrics.get(targetRow);
    const offsetTop = metric ? metric.top : 0;
    const height = metric ? metric.height : 1;
    railEl.classList.add("is-active");
    railYTo(offsetTop);
    railScaleYTo(height);
  };

  const handleRefresh = (): void => {
    measureRows();
    focusRow(activeRow);
  };

  measureRows();
  ScrollTrigger.addEventListener("refresh", handleRefresh);

  const triggers: ScrollTrigger[] = [];
  for (const row of rows) {
    const st = ScrollTrigger.create({
      trigger: row,
      start: "top 60%",
      end: "bottom 40%",
      onEnter: () => focusRow(row),
      onEnterBack: () => focusRow(row),
    });
    triggers.push(st);
  }

  focusRow(rows[0]);

  return () => {
    ScrollTrigger.removeEventListener("refresh", handleRefresh);
    for (const st of triggers) {
      st.kill();
    }
    rowMetrics.clear();
    listEl.classList.remove("has-focus-rail");
    railEl.classList.remove("is-active");
    for (const row of rows) {
      row.classList.remove("is-focused");
    }
    gsap.set(railEl, { clearProps: "transform,opacity" });
  };
}

function setupOffscreenAnimationPauser(): () => void {
  if (typeof IntersectionObserver === "undefined") {
    return () => {};
  }
  const ribbons = Array.from(
    document.querySelectorAll<HTMLElement>(".persona-ribbon"),
  );
  if (ribbons.length === 0) {
    return () => {};
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.target instanceof HTMLElement) {
          entry.target.dataset.offscreen = entry.isIntersecting
            ? "false"
            : "true";
        }
      }
    },
    { rootMargin: "120px 0px" },
  );
  for (const ribbon of ribbons) {
    observer.observe(ribbon);
  }
  return () => {
    observer.disconnect();
    for (const ribbon of ribbons) {
      delete ribbon.dataset.offscreen;
    }
  };
}

export function initScrollChoreography(): () => void {
  syncPerfToggleButton();
  const routeMode = readRouteMode();
  cachedSwatchSteps = Array.from(
    document.querySelectorAll<HTMLElement>("[data-swatch-step]"),
  );
  lastSwatchIdx = -1;

  if (getPerfMode() === "lite") {
    delete document.documentElement.dataset.tvNavHidden;
    clearProgressBar();
    return () => {};
  }

  let cleaned = false;
  const cleanupOffscreenPauser = setupOffscreenAnimationPauser();
  const mm = gsap.matchMedia();

  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const progressBar = document.querySelector<HTMLElement>(
      "[data-nav-progress]",
    );
    if (progressBar) {
      gsap.fromTo(
        progressBar,
        { scaleX: 0 },
        {
          scaleX: 1,
          ease: "none",
          transformOrigin: "left center",
          scrollTrigger: {
            trigger: document.documentElement,
            start: "top top",
            end: "bottom bottom",
            scrub: true,
          },
        },
      );
    }

    const personaHeadings = Array.from(
      document.querySelectorAll<HTMLElement>("[data-persona-heading]"),
    ).filter((heading) => !heading.closest("[data-shot-work-runway]"));
    for (const heading of personaHeadings) {
      gsap.fromTo(
        heading,
        {
          y: 20,
          x: -12,
          opacity: 0,
        },
        {
          y: 0,
          x: 0,
          opacity: 1,
          duration: 0.62,
          ease: "expo.out",
          clearProps: "transform,opacity",
          scrollTrigger: {
            trigger: heading,
            start: "top 90%",
            once: true,
          },
        },
      );
    }

    const orbitalRing = document.querySelector<SVGElement>(
      "[data-orbital-ring]",
    );
    if (orbitalRing) {
      gsap.fromTo(
        orbitalRing,
        { rotation: 0 },
        {
          rotation: 240,
          ease: "none",
          transformOrigin: "50% 50%",
          scrollTrigger: {
            trigger: "#hero",
            start: "top top",
            end: "bottom top",
            scrub: 0.8,
          },
        },
      );
    }

    const inkPaths = Array.from(
      document.querySelectorAll<SVGGeometryElement>(
        "[data-heisei-arc], [data-heisei-hairline]",
      ),
    );
    for (const path of inkPaths) {
      const length = prepareStrokeDraw(path);
      if (length <= 0) {
        continue;
      }
      const triggerEl = path.closest("[data-scroll-section]") ?? path;
      gsap.to(path, {
        strokeDashoffset: 0,
        ease: "none",
        scrollTrigger: {
          trigger: triggerEl,
          start: "top 88%",
          end: "top 42%",
          scrub: 0.8,
        },
      });
    }

    const crosshairs = Array.from(
      document.querySelectorAll<SVGElement>("[data-crosshair]"),
    );
    for (const crosshair of crosshairs) {
      const parentSection = crosshair.closest("[data-scroll-section]");
      if (!parentSection) {
        continue;
      }
      gsap.fromTo(
        crosshair,
        { rotation: 0 },
        {
          rotation: 90,
          ease: "none",
          transformOrigin: "50% 50%",
          scrollTrigger: {
            trigger: parentSection,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.6,
          },
        },
      );
    }

    const projectCards = Array.from(
      document.querySelectorAll<HTMLElement>("[data-project-reveal]"),
    ).filter((card) => !card.closest("[data-shot-work-runway]"));
    if (projectCards.length > 0) {
      gsap.set(projectCards, {
        y: 36,
        scale: 0.96,
        rotation: -1.2,
        opacity: 0,
      });
      ScrollTrigger.batch(projectCards, {
        start: "top 88%",
        once: true,
        onEnter: (batch) => {
          gsap.to(batch, {
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
            duration: 0.7,
            ease: "back.out(1.25)",
            stagger: 0.09,
            overwrite: "auto",
            clearProps: "transform,opacity",
          });
        },
      });
    }

    const revealBlocks = Array.from(
      document.querySelectorAll<HTMLElement>("[data-reveal]"),
    );
    for (const block of revealBlocks) {
      const rawDelay = block.style.getPropertyValue("--reveal-delay").trim();
      const delaySec = rawDelay.endsWith("ms")
        ? Number.parseFloat(rawDelay) / 1000
        : 0;
      const inHero = block.closest("#hero") !== null;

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
            ease: "expo.out",
            clearProps: "transform,opacity",
          },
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
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: block,
              start: "top 88%",
              once: true,
            },
          },
        );
      }
    }

    const evacRoute =
      document.querySelector<SVGGeometryElement>("[data-evac-route]");
    if (evacRoute && !evacRoute.closest("[data-shot-work-runway]")) {
      const length = prepareStrokeDraw(evacRoute);
      if (length > 0) {
        const viewport =
          evacRoute.closest("[data-schematic-viewport]") ?? evacRoute;
        gsap.to(evacRoute, {
          strokeDashoffset: 0,
          ease: "none",
          scrollTrigger: {
            trigger: viewport,
            start: "top 82%",
            end: "center 46%",
            scrub: 0.9,
          },
        });
      }
    }

    const diceSection = document.getElementById("dice-transition");
    if (diceSection) {
      const handBtn =
        diceSection.querySelector<HTMLElement>("[data-dice-hand]");
      const burstEl =
        diceSection.querySelector<SVGElement>("[data-dice-burst]");
      const bandIndigo = diceSection.querySelector<SVGElement>(
        '[data-dice-bg-band="indigo"]',
      );
      const bandCyan = diceSection.querySelector<SVGElement>(
        '[data-dice-bg-band="cyan"]',
      );
      const bandHalftone = diceSection.querySelector<SVGElement>(
        '[data-dice-bg-band="halftone"]',
      );
      const arcs = Array.from(
        diceSection.querySelectorAll<SVGGeometryElement>("[data-dice-arc]"),
      );
      const diceItems = Array.from(
        diceSection.querySelectorAll<HTMLElement>("[data-dice-item]"),
      );
      const sfxEl = diceSection.querySelector<HTMLElement>("[data-dice-sfx]");

      for (const arc of arcs) {
        prepareStrokeDraw(arc);
      }

      const setDicePreRoll = (): void => {
        if (bandIndigo) {
          gsap.set(bandIndigo, {
            scaleX: 0.08,
            scaleY: 0.72,
            opacity: 0,
            svgOrigin: "1440 260",
          });
        }
        if (bandCyan) {
          gsap.set(bandCyan, {
            scaleX: 0.06,
            scaleY: 0.8,
            opacity: 0,
            svgOrigin: "1300 240",
          });
        }
        if (bandHalftone) {
          gsap.set(bandHalftone, {
            scaleX: 0.15,
            opacity: 0,
            svgOrigin: "1200 230",
          });
        }
        if (handBtn) {
          gsap.set(handBtn, { x: 110, y: -12, rotation: 8, opacity: 0 });
        }
        if (burstEl) {
          gsap.set(burstEl, { scale: 0.2, opacity: 0, svgOrigin: "1260 210" });
        }
        for (const arc of arcs) {
          const len = Number.parseFloat(arc.dataset.strokeLength ?? "0");
          if (len > 0) {
            gsap.set(arc, { strokeDashoffset: len });
          }
        }
        diceItems.forEach((die, idx) => {
          gsap.set(die, {
            x: 120 + idx * 95,
            y: -30 + idx * 12,
            rotation: idx % 2 === 0 ? 220 : -240,
            scale: 0.3,
            opacity: 0,
          });
        });
        if (sfxEl) {
          gsap.set(sfxEl, { scale: 0.55, rotation: -12, opacity: 0 });
        }
      };

      setDicePreRoll();

      ScrollTrigger.create({
        trigger: diceSection,
        start: "top 80%",
        end: "bottom top",
        onEnter: () => {
          window.dispatchEvent(new CustomEvent("dice-auto-trigger"));
        },
        onLeaveBack: () => {
          setDicePreRoll();
        },
      });
    }

    const abstractDrifts = Array.from(
      document.querySelectorAll<SVGElement>("[data-abstract-drift]"),
    );
    for (const driftEl of abstractDrifts) {
      const triggerSection =
        driftEl.closest("[data-scroll-section]") ?? driftEl;
      gsap.fromTo(
        driftEl,
        { xPercent: -4 },
        {
          xPercent: 4,
          ease: "none",
          scrollTrigger: {
            trigger: triggerSection,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.75,
          },
        },
      );
    }
  });

  const setupKnightSideRelay = (isDesktop: boolean): (() => void) => {
    const sideX = isDesktop ? 4.15 : 1.05;
    const scale = isDesktop ? 0.8 : 0.48;
    const z = isDesktop ? -0.5 : -1.15;

    type KnightZone =
      | "hidden"
      | "right-stack"
      | "left-highlights"
      | "right-log"
      | "board-arena";

    const zoneTargets: Record<
      Exclude<KnightZone, "hidden" | "board-arena">,
      { x: number; y: number; spinDir: 1 | -1 }
    > = {
      "right-stack": { x: sideX, y: isDesktop ? 0.15 : 0.72, spinDir: 1 },
      "left-highlights": {
        x: -sideX,
        y: isDesktop ? -0.05 : 0.62,
        spinDir: -1,
      },
      "right-log": { x: sideX, y: isDesktop ? 0.08 : 0.68, spinDir: 1 },
    };

    let currentZone: KnightZone = "hidden";
    let activeKnightTl: gsap.core.Timeline | null = null;

    const transitionToZone = (zone: KnightZone, immediate = false): void => {
      if (!immediate && zone === currentZone) {
        return;
      }
      currentZone = zone;

      if (activeKnightTl) {
        activeKnightTl.kill();
        activeKnightTl = null;
      }

      if (zone === "board-arena") {
        if (immediate) {
          gsap.set(scrollState, {
            discOpacity: 0,
            knightOpacity: 1,
            knightBoardBlend: 1,
            knightHop: 0,
            knightBoardHop: 0,
          });
          return;
        }

        activeKnightTl = gsap
          .timeline()
          .to(
            scrollState,
            { discOpacity: 0, duration: 0.4, ease: "power2.inOut" },
            0,
          )
          .to(
            scrollState,
            { knightOpacity: 1, duration: 0.55, ease: "power2.out" },
            0,
          )
          .to(
            scrollState,
            {
              knightBoardBlend: 1,
              duration: 0.95,
              ease: "power3.inOut",
            },
            0,
          )
          .to(
            scrollState,
            { knightBoardHop: 0.85, duration: 0.44, ease: "sine.out" },
            0,
          )
          .to(
            scrollState,
            { knightBoardHop: 0, duration: 0.51, ease: "sine.in" },
            0.44,
          );
        return;
      }

      if (zone === "hidden") {
        if (immediate) {
          gsap.set(scrollState, {
            knightBoardBlend: 0,
            knightOpacity: 0,
            knightHop: 0,
            knightBoardHop: 0,
            discOpacity: 1,
          });
          return;
        }
        activeKnightTl = gsap
          .timeline()
          .to(
            scrollState,
            { knightBoardBlend: 0, duration: 0.45, ease: "power2.inOut" },
            0,
          )
          .to(
            scrollState,
            {
              knightOpacity: 0,
              duration: 0.55,
              ease: "power2.inOut",
            },
            0,
          )
          .to(
            scrollState,
            {
              knightHop: 0,
              knightBoardHop: 0,
              duration: 0.25,
              ease: "power2.out",
            },
            0,
          )
          .to(
            scrollState,
            {
              discOpacity: 1,
              duration: 0.65,
              ease: "power2.out",
            },
            0,
          );
        return;
      }

      const target = zoneTargets[zone];
      if (immediate) {
        gsap.set(scrollState, {
          discOpacity: 0,
          knightOpacity: 1,
          knightBoardBlend: 0,
          knightX: target.x,
          knightY: target.y,
          knightZ: z,
          knightScale: scale,
          knightHop: 0,
          knightBoardHop: 0,
        });
        return;
      }

      activeKnightTl = gsap
        .timeline()
        .to(
          scrollState,
          {
            discOpacity: 0,
            duration: 0.5,
            ease: "power2.inOut",
          },
          0,
        )
        .to(
          scrollState,
          {
            knightOpacity: 1,
            duration: 0.7,
            ease: "power2.out",
          },
          0,
        )
        .to(
          scrollState,
          {
            knightBoardBlend: 0,
            duration: 0.85,
            ease: "power3.inOut",
          },
          0,
        )
        .to(
          scrollState,
          {
            knightX: target.x,
            knightY: target.y,
            knightZ: z,
            knightScale: scale,
            duration: 1.15,
            ease: "power3.inOut",
          },
          0,
        )
        .to(
          scrollState,
          {
            knightRotY: scrollState.knightRotY + target.spinDir * Math.PI * 2,
            duration: 1.15,
            ease: "power2.inOut",
          },
          0,
        )
        .to(
          scrollState,
          {
            knightHop: 1,
            duration: 0.55,
            ease: "sine.out",
          },
          0,
        )
        .to(
          scrollState,
          {
            knightHop: 0,
            duration: 0.6,
            ease: "sine.in",
          },
          0.55,
        );
    };

    const checkpoints: readonly {
      selector: string;
      start: string;
      thresholdRatio: number;
      enter: KnightZone;
      leaveBack: KnightZone;
    }[] = [
      {
        selector: "#stack",
        start: "top 64%",
        thresholdRatio: 0.64,
        enter: "right-stack",
        leaveBack: "hidden",
      },
      {
        selector: "#highlights",
        start: "top 58%",
        thresholdRatio: 0.58,
        enter: "left-highlights",
        leaveBack: "right-stack",
      },
      {
        selector: "#log",
        start: "top 58%",
        thresholdRatio: 0.58,
        enter: "right-log",
        leaveBack: "left-highlights",
      },
      {
        selector: "#chess-arena",
        start: "top 68%",
        thresholdRatio: 0.68,
        enter: "board-arena",
        leaveBack: "right-log",
      },
    ];

    const triggers: ScrollTrigger[] = [];
    for (const cp of checkpoints) {
      const el = document.querySelector<HTMLElement>(cp.selector);
      if (!el) {
        continue;
      }
      triggers.push(
        ScrollTrigger.create({
          trigger: el,
          start: cp.start,
          onEnter: () => transitionToZone(cp.enter),
          onLeaveBack: () => transitionToZone(cp.leaveBack),
        }),
      );
    }

    let initialZone: KnightZone = "hidden";
    const vh = Math.max(window.innerHeight, 1);
    for (let i = checkpoints.length - 1; i >= 0; i--) {
      const cp = checkpoints[i];
      if (!cp) {
        continue;
      }
      const el = document.querySelector<HTMLElement>(cp.selector);
      if (el && el.getBoundingClientRect().top <= vh * cp.thresholdRatio) {
        initialZone = cp.enter;
        break;
      }
    }
    transitionToZone(initialZone, true);

    return () => {
      scrollState.knightBoardBlend = 0;
      scrollState.knightBoardHop = 0;
      if (activeKnightTl) {
        activeKnightTl.kill();
        activeKnightTl = null;
      }
      for (const trigger of triggers) {
        trigger.kill();
      }
    };
  };

  mm.add(
    "(min-width: 768px) and (prefers-reduced-motion: no-preference)",
    () => {
      const lenisActive = initSmoothScroll();
      const cleanupShotWork = setupShotWorkHorizontal();
      const cleanupScrollSpy = setupActiveNavScrollSpy(
        Boolean(
          document.querySelector<HTMLElement>("[data-shot-work-runway]")
            ?.dataset.workAnchorProgress,
        ),
      );
      let cleanupKnightRelay: () => void = () => {};

      const spinBoostTo = gsap.quickTo(scrollState, "spinBoost", {
        duration: 0.55,
        ease: "power3.out",
      });

      const lagElements = Array.from(
        document.querySelectorAll<HTMLElement>("[data-velocity-lag]"),
      ).filter((el) => !el.closest("[data-shot-work-runway]"));
      const lagYSetters = lagElements.map((el) =>
        gsap.quickTo(el, "y", { duration: 0.4, ease: "power3.out" }),
      );

      let lastNormalizedVel = 0;
      const applyVelocity = (rawVelocityPxPerSec: number): void => {
        const normalized = gsap.utils.clamp(-1, 1, rawVelocityPxPerSec / 2200);
        if (Math.abs(normalized - lastNormalizedVel) < 0.003) {
          return;
        }
        lastNormalizedVel = normalized;
        scrollState.velocity = normalized;
        spinBoostTo(normalized);
        const offsetPx = normalized * MAX_VELOCITY_LAG_PX;
        for (const setter of lagYSetters) {
          setter(offsetPx);
        }
      };

      const handleScrollEnd = (): void => {
        lastNormalizedVel = 0;
        scrollState.velocity = 0;
        spinBoostTo(0);
        for (const setter of lagYSetters) {
          setter(0);
        }
      };

      ScrollTrigger.addEventListener("scrollEnd", handleScrollEnd);

      if (routeMode === "detail") {
        gsap.to(scrollState, {
          x: 3.1,
          y: 0.95,
          z: -0.6,
          scale: 0.78,
          rotXOffset: 0,
          rotYOffset: 0.3,
          duration: 0.9,
          ease: "power2.out",
          overwrite: "auto",
        });

        ScrollTrigger.create({
          trigger: "main",
          start: "top top",
          end: "bottom bottom",
          onUpdate: (self) => {
            scrollState.progress = self.progress;
            applyVelocity(self.getVelocity());
          },
        });
      } else {
        resetScrollState("home", true);
        updateSkySwatch(0);

        const master = gsap.timeline({
          scrollTrigger: {
            trigger: "main",
            start: "top top",
            end: "bottom bottom",
            scrub: lenisActive ? true : 0.75,
            onUpdate: (self) => {
              scrollState.progress = self.progress;
              updateSkySwatch(self.progress);
              applyVelocity(self.getVelocity());
            },
          },
        });

        master
          // 0.00 -> 0.28 (First ~1/4): Optical Disc glides in upper margins
          .to(
            scrollState,
            {
              x: -3.0,
              y: 1.05,
              z: -0.5,
              scale: 0.84,
              rotYOffset: 0.65,
              ease: "none",
              duration: 0.28,
            },
            0,
          )
          .set({}, {}, 1);

        cleanupKnightRelay = setupKnightSideRelay(true);
      }

      const cleanupHeroTv = setupHeroTvZoom();

      const cleanupFocusRail = setupExperienceFocusRail();
      const cleanupCardTilt = bindCardTilt();
      const cleanupMagnetic = bindMagneticHover();

      ScrollTrigger.refresh();

      return () => {
        ScrollTrigger.removeEventListener("scrollEnd", handleScrollEnd);
        cleanupKnightRelay();
        cleanupShotWork();
        cleanupScrollSpy();
        cleanupHeroTv();
        cleanupFocusRail();
        cleanupCardTilt();
        cleanupMagnetic();
        destroySmoothScroll();
        for (const el of lagElements) {
          gsap.set(el, { clearProps: "transform" });
        }
        scrollState.velocity = 0;
        scrollState.spinBoost = 0;
      };
    },
  );

  mm.add(
    "(max-width: 767px) and (prefers-reduced-motion: no-preference)",
    () => {
      const runwayHeading = document.querySelector<HTMLElement>(
        "[data-shot-work-runway] [data-persona-heading]",
      );
      if (runwayHeading) {
        gsap.fromTo(
          runwayHeading,
          {
            y: 20,
            x: -12,
            opacity: 0,
          },
          {
            y: 0,
            x: 0,
            opacity: 1,
            duration: 0.62,
            ease: "expo.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: runwayHeading,
              start: "top 90%",
              once: true,
            },
          },
        );
      }

      const mobileProjectCards = Array.from(
        document.querySelectorAll<HTMLElement>(
          "[data-shot-work-runway] [data-project-reveal]",
        ),
      );
      if (mobileProjectCards.length > 0) {
        gsap.set(mobileProjectCards, {
          y: 36,
          scale: 0.96,
          rotation: -1.2,
          opacity: 0,
        });
        ScrollTrigger.batch(mobileProjectCards, {
          start: "top 88%",
          once: true,
          onEnter: (batch) => {
            gsap.to(batch, {
              y: 0,
              scale: 1,
              rotation: 0,
              opacity: 1,
              duration: 0.7,
              ease: "back.out(1.25)",
              stagger: 0.09,
              overwrite: "auto",
              clearProps: "transform,opacity",
            });
          },
        });
      }

      const mobileEvacRoute = document.querySelector<SVGGeometryElement>(
        "[data-shot-work-runway] [data-evac-route]",
      );
      if (mobileEvacRoute) {
        const length = prepareStrokeDraw(mobileEvacRoute);
        if (length > 0) {
          const viewport =
            mobileEvacRoute.closest("[data-schematic-viewport]") ??
            mobileEvacRoute;
          gsap.to(mobileEvacRoute, {
            strokeDashoffset: 0,
            ease: "none",
            scrollTrigger: {
              trigger: viewport,
              start: "top 82%",
              end: "center 46%",
              scrub: 0.9,
            },
          });
        }
      }

      const shotSection = document.getElementById("shot-transition");
      if (shotSection) {
        const gunEnter = shotSection.querySelector<HTMLElement>(
          "[data-shot-gun-enter]",
        );
        const gunBtn =
          shotSection.querySelector<HTMLElement>("[data-shot-gun]");
        const hudTop = shotSection.querySelector<HTMLElement>(
          "[data-shot-hud-top]",
        );
        const hudBottom = shotSection.querySelector<HTMLElement>(
          "[data-shot-hud-bottom]",
        );
        const flashEl =
          shotSection.querySelector<SVGElement>("[data-shot-flash]");
        const sfxEl = shotSection.querySelector<HTMLElement>("[data-shot-sfx]");
        const waveYellow = shotSection.querySelector<SVGElement>(
          '[data-shot-wave="yellow"]',
        );
        const waveCyan = shotSection.querySelector<SVGElement>(
          '[data-shot-wave="cyan"]',
        );
        const waveIndigo = shotSection.querySelector<SVGElement>(
          '[data-shot-wave="indigo"]',
        );

        const shotTl = gsap.timeline({
          scrollTrigger: {
            trigger: shotSection,
            start: "top 64%",
            toggleActions: "play none none reverse",
            onEnter: () => {
              gsap.fromTo(
                scrollState,
                { spinBoost: 1.35 },
                {
                  spinBoost: 0,
                  delay: 0.62,
                  duration: 1.8,
                  ease: "power2.out",
                  overwrite: "auto",
                },
              );
            },
          },
        });

        if (gunEnter) {
          shotTl.fromTo(
            gunEnter,
            { x: -80, opacity: 0 },
            { x: 0, opacity: 1, duration: 0.42, ease: "power3.out" },
            0,
          );
        }

        if (gunBtn) {
          shotTl
            .to(
              gunBtn,
              { x: -26, rotation: -4.5, duration: 0.22, ease: "power3.out" },
              0.62,
            )
            .to(
              gunBtn,
              { x: 5, rotation: 1, duration: 0.3, ease: "power2.inOut" },
              0.84,
            )
            .to(
              gunBtn,
              { x: 0, rotation: 0, duration: 0.55, ease: "power3.out" },
              1.14,
            );
        }

        if (hudTop) {
          shotTl.fromTo(
            hudTop,
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.36, ease: "power2.out" },
            0.12,
          );
        }

        if (hudBottom) {
          shotTl.fromTo(
            hudBottom,
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.36, ease: "power2.out" },
            0.2,
          );
        }

        if (flashEl) {
          shotTl
            .fromTo(
              flashEl,
              { scale: 0.08, opacity: 0, svgOrigin: "520 340" },
              { scale: 1.28, opacity: 1, duration: 0.24, ease: "power3.out" },
              0.62,
            )
            .to(
              flashEl,
              { scale: 0.9, opacity: 0.92, duration: 0.62, ease: "power2.out" },
              0.86,
            );
        }

        if (waveIndigo) {
          shotTl.fromTo(
            waveIndigo,
            { scaleX: 0.12, scaleY: 0.08, opacity: 0, svgOrigin: "520 340" },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              duration: 1.2,
              ease: "power3.out",
            },
            0.64,
          );
        }

        if (waveCyan) {
          shotTl.fromTo(
            waveCyan,
            { scaleX: 0.08, scaleY: 0.05, opacity: 0, svgOrigin: "520 340" },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              duration: 1.3,
              ease: "power3.out",
            },
            0.78,
          );
        }

        if (waveYellow) {
          shotTl.fromTo(
            waveYellow,
            { scaleX: 0.08, scaleY: 0.05, opacity: 0, svgOrigin: "520 340" },
            {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              duration: 1.35,
              ease: "power3.out",
            },
            0.92,
          );
        }

        if (sfxEl) {
          shotTl.fromTo(
            sfxEl,
            { scale: 0.55, rotation: -12, opacity: 0 },
            {
              scale: 1,
              rotation: -4,
              opacity: 1,
              duration: 0.72,
              ease: "back.out(1.65)",
            },
            0.7,
          );
        }
      }

      const cleanupMobileScrollSpy = setupActiveNavScrollSpy(false);
      let cleanupMobileKnightRelay: () => void = () => {};

      const spinBoostTo = gsap.quickTo(scrollState, "spinBoost", {
        duration: 0.6,
        ease: "power3.out",
      });

      const handleScrollEnd = (): void => {
        scrollState.velocity = 0;
        spinBoostTo(0);
      };

      ScrollTrigger.addEventListener("scrollEnd", handleScrollEnd);

      if (routeMode === "detail") {
        gsap.to(scrollState, {
          x: 0,
          y: 0.55,
          z: -2.2,
          scale: 0.52,
          rotXOffset: 0,
          rotYOffset: 0.2,
          duration: 0.9,
          ease: "power2.out",
          overwrite: "auto",
        });
      } else {
        resetScrollState("home", false);
        updateSkySwatch(0);

        const mobileMaster = gsap.timeline({
          scrollTrigger: {
            trigger: "main",
            start: "top top",
            end: "bottom bottom",
            scrub: 1.0,
            onUpdate: (self) => {
              scrollState.progress = self.progress;
              const normalized = gsap.utils.clamp(
                -1,
                1,
                self.getVelocity() / 2400,
              );
              scrollState.velocity = normalized;
              spinBoostTo(normalized);
              updateSkySwatch(self.progress);
            },
          },
        });

        mobileMaster
          .to(
            scrollState,
            {
              x: -0.7,
              y: 1.15,
              z: -1.35,
              scale: 0.52,
              rotYOffset: 0.85,
              ease: "none",
              duration: 0.28,
            },
            0,
          )
          .set({}, {}, 1);

        cleanupMobileKnightRelay = setupKnightSideRelay(false);
      }

      const heroSection = document.getElementById("hero");
      if (heroSection) {
        const heroText =
          heroSection.querySelector<HTMLElement>("[data-hero-text]");
        if (heroText) {
          gsap.to(heroText, {
            y: -14,
            opacity: 0.72,
            ease: "none",
            scrollTrigger: {
              trigger: heroSection,
              start: "top top",
              end: "bottom top",
              scrub: 0.9,
            },
          });
        }
      }

      return () => {
        ScrollTrigger.removeEventListener("scrollEnd", handleScrollEnd);
        cleanupMobileKnightRelay();
        cleanupMobileScrollSpy();
        scrollState.velocity = 0;
        scrollState.spinBoost = 0;
      };
    },
  );

  mm.add("(prefers-reduced-motion: reduce)", () => {
    delete document.documentElement.dataset.tvNavHidden;
    resetScrollState(routeMode, window.innerWidth >= 768);
    clearProgressBar();
  });

  if (document.fonts && typeof document.fonts.ready?.then === "function") {
    void document.fonts.ready.then(() => {
      if (!cleaned && getPerfMode() === "aero") {
        ScrollTrigger.refresh();
      }
    });
  }

  return () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    cleanupOffscreenPauser();
    cachedSwatchSteps = [];
    lastSwatchIdx = -1;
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
    window.dispatchEvent(new CustomEvent("habib:boot-done"));
    return;
  }
  window.__habibIntroPlayed = true;

  const bootEl = document.getElementById("site-boot-intro");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!bootEl || getPerfMode() !== "aero" || reduced) {
    delete root.dataset.bootIntro;
    window.dispatchEvent(new CustomEvent("habib:boot-done"));
    return;
  }

  root.dataset.bootIntro = "active";
  const pctEl = bootEl.querySelector<HTMLElement>("[data-boot-pct]");
  const barEl = bootEl.querySelector<HTMLElement>("[data-boot-bar]");

  const proxy = { pct: 0 };
  const progressTween = gsap.to(proxy, {
    pct: 100,
    duration: 1.15,
    ease: "power2.inOut",
    onUpdate: () => {
      const clamped = Math.round(gsap.utils.clamp(0, 100, proxy.pct));
      if (pctEl) {
        pctEl.textContent = `${String(clamped).padStart(2, "0")}%`;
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
      pctEl.textContent = "100%";
    }
    if (barEl) {
      barEl.style.transform = "scaleX(1)";
    }

    bootEl.classList.add("is-exiting");
    root.dataset.tvPowerOn = "true";
    window.dispatchEvent(new CustomEvent("habib:boot-done"));

    gsap.fromTo(
      scrollState,
      { spinBoost: 1.2 },
      { spinBoost: 0, duration: 0.85, ease: "power3.out", overwrite: "auto" },
    );

    exitTimerId = window.setTimeout(() => {
      delete root.dataset.bootIntro;
      bootEl.classList.remove("is-exiting");
      bootEl.dataset.done = "true";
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
    bootEl.classList.remove("is-exiting");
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

  bootEl.addEventListener("click", finishIntro, { signal: abort.signal });
  window.addEventListener(
    "keydown",
    (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        finishIntro();
      }
    },
    { signal: abort.signal },
  );
}

export function setupScrollChoreographyLifecycle(): void {
  if (lifecycleBound) {
    return;
  }
  lifecycleBound = true;

  document.addEventListener("astro:before-preparation", (event) => {
    handleRouteBeforePreparation(event);
  });

  document.addEventListener("astro:before-swap", () => {
    clockCleanup?.();
    clockCleanup = null;
    teardownWidgets();
    teardownCurrent();
  });

  document.addEventListener("astro:after-swap", () => {
    syncPerfAttribute();
    syncThemeAttribute();
    syncSfxToggleButtons();
  });

  document.addEventListener("astro:page-load", () => {
    triggerRouteWipeLeave();
    syncPerfAttribute();
    syncThemeAttribute();
    bindPerfToggle();
    bindThemeToggles();
    bindSfxToggles();
    bindInteractiveWidgets();
    clockCleanup?.();
    clockCleanup = setupLiveWibClock();
    teardownCurrent();
    currentCleanup = initScrollChoreography();
  });

  window.addEventListener(PERF_CHANGE_EVENT, (event: Event) => {
    const customEvent = event as CustomEvent<PerfModeChangeDetail>;
    const mode = customEvent.detail?.mode ?? getPerfMode();
    syncPerfToggleButton();

    teardownCurrent();
    if (mode === "aero") {
      currentCleanup = initScrollChoreography();
    } else {
      clearProgressBar();
    }
  });

  syncPerfAttribute();
  syncThemeAttribute();
  syncSfxToggleButtons();
  runInitialBootIntro();
  bindPerfToggle();
  bindThemeToggles();
  bindSfxToggles();
}
