import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type RouteMode = 'home' | 'detail';

export interface AeroSceneOptions {
  initialEnabled?: boolean;
  initialRouteMode?: RouteMode;
}

export interface AeroMemoryInfo {
  geometries: number;
  textures: number;
}

export interface AeroSceneController {
  setEnabled: (enabled: boolean) => void;
  setRouteMode: (mode: RouteMode) => void;
  resize: () => void;
  getMemoryInfo: () => AeroMemoryInfo;
  destroy: () => void;
}

interface TransformTarget {
  x: number;
  y: number;
  z: number;
  scale: number;
}

interface SplineSpec {
  points: readonly [number, number, number][];
  radius: number;
}

interface BubbleState {
  mesh: THREE.Mesh;
  baseX: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
}

const MOBILE_BREAKPOINT = 768;
const LERP_FACTOR = 0.045;
const MAX_DELTA_SECONDS = 0.05;
const BASE_CAMERA_Z = 6.4;

const DISC_OUTER_RADIUS = 1.42;
const DISC_INNER_RADIUS = 0.44;
const HUB_OUTER_RADIUS = 0.45;
const HUB_INNER_RADIUS = 0.24;

const REST_TILT_X = 0.36;
const REST_TILT_Y = -0.42;

const BUBBLE_BOUNDS = {
  x: 5.5,
  y: 4.0,
  zMin: -6.5,
  zMax: -2.0,
} as const;

const SPLINE_SPECS: readonly SplineSpec[] = [
  {
    points: [
      [-2.35, -0.95, -0.65],
      [-1.35, 1.35, 0.35],
      [0.45, 1.82, -0.25],
      [2.15, 0.92, -0.58],
      [2.45, -0.78, 0.18],
    ],
    radius: 0.018,
  },
  {
    points: [
      [-2.1, 1.12, -0.82],
      [-0.85, -1.45, 0.22],
      [0.82, -1.72, -0.18],
      [2.28, -0.35, -0.72],
    ],
    radius: 0.015,
  },
  {
    points: [
      [-1.92, -1.65, -0.32],
      [-1.65, 0.35, 0.48],
      [-0.25, 1.42, -0.95],
      [1.75, 1.38, -0.12],
    ],
    radius: 0.014,
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

function computeScrollProgress(): number {
  const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
  if (scrollableHeight <= 0) {
    return 0;
  }
  return clamp(window.scrollY / scrollableHeight, 0, 1);
}

function computeCenterpieceTarget(
  routeMode: RouteMode,
  isMobile: boolean,
  scrollProgress: number
): TransformTarget {
  if (routeMode === 'detail') {
    if (isMobile) {
      return { x: 0, y: 0.52, z: -2.2, scale: 0.54 };
    }
    return { x: 2.05, y: 0.15, z: -2.4, scale: 0.72 };
  }

  if (isMobile) {
    return {
      x: 0,
      y: lerp(0.72, -0.35, scrollProgress),
      z: -1.45,
      scale: 0.6,
    };
  }

  // Desktop home choreography:
  // 0.0 (Hero) -> (1.72, 0.08, 0.0, scale 1.0)
  // 0.45 (Selected Work) -> (-1.68, -0.12, -1.15, scale 0.86)
  // 1.0 (Experience & Footer) -> (0.55, -0.22, -1.45, scale 0.80)
  if (scrollProgress <= 0.45) {
    const t = scrollProgress / 0.45;
    return {
      x: lerp(1.72, -1.68, t),
      y: lerp(0.08, -0.12, t),
      z: lerp(0.0, -1.15, t),
      scale: lerp(1.0, 0.86, t),
    };
  }

  const t = (scrollProgress - 0.45) / 0.55;
  return {
    x: lerp(-1.68, 0.55, t),
    y: lerp(-0.12, -0.22, t),
    z: lerp(-1.15, -1.45, t),
    scale: lerp(0.86, 0.8, t),
  };
}

function createCircularRingShape(outerRadius: number, innerRadius: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  return shape;
}

function normalizePlanarUVs(geometry: THREE.BufferGeometry, outerRadius: number): void {
  const positionAttr = geometry.getAttribute('position');
  const uvAttr = geometry.getAttribute('uv');
  if (!(positionAttr instanceof THREE.BufferAttribute) || !(uvAttr instanceof THREE.BufferAttribute)) {
    return;
  }

  const invDiameter = 1 / (outerRadius * 2);
  for (let i = 0; i < positionAttr.count; i++) {
    const x = positionAttr.getX(i);
    const y = positionAttr.getY(i);
    const u = (x + outerRadius) * invDiameter;
    const v = (y + outerRadius) * invDiameter;
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
}

function createOpticalDiscTexture(): THREE.CanvasTexture {
  const size = 512;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Base brushed ice-silver metallic disc fill
    const baseGrad = ctx.createRadialGradient(half, half, half * 0.24, half, half, half);
    baseGrad.addColorStop(0.0, '#dce8f6');
    baseGrad.addColorStop(0.32, '#f8fbff');
    baseGrad.addColorStop(0.65, '#e2eefb');
    baseGrad.addColorStop(0.88, '#f0f7ff');
    baseGrad.addColorStop(1.0, '#cbd5e1');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, size, size);

    // Conic anisotropic CD flare bands (silver, pale cobalt #93C5FD, crisp white)
    if (typeof ctx.createConicGradient === 'function') {
      const conic = ctx.createConicGradient(-Math.PI * 0.25, half, half);
      conic.addColorStop(0.0, 'rgba(255, 255, 255, 0.72)');
      conic.addColorStop(0.11, 'rgba(147, 197, 253, 0.62)');
      conic.addColorStop(0.22, 'rgba(29, 91, 255, 0.28)');
      conic.addColorStop(0.33, 'rgba(226, 232, 240, 0.36)');
      conic.addColorStop(0.45, 'rgba(56, 189, 248, 0.42)');
      conic.addColorStop(0.5, 'rgba(255, 255, 255, 0.85)');
      conic.addColorStop(0.62, 'rgba(147, 197, 253, 0.6)');
      conic.addColorStop(0.73, 'rgba(29, 91, 255, 0.24)');
      conic.addColorStop(0.84, 'rgba(196, 181, 253, 0.22)');
      conic.addColorStop(0.93, 'rgba(56, 189, 248, 0.35)');
      conic.addColorStop(1.0, 'rgba(255, 255, 255, 0.72)');
      ctx.fillStyle = conic;
      ctx.fillRect(0, 0, size, size);
    }

    // Soft bright white specular butterfly blades across opposite quadrants
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-0.55);
    const flareGrad = ctx.createLinearGradient(-half, 0, half, 0);
    flareGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    flareGrad.addColorStop(0.44, 'rgba(255,255,255,0.48)');
    flareGrad.addColorStop(0.5, 'rgba(255,255,255,0.82)');
    flareGrad.addColorStop(0.56, 'rgba(255,255,255,0.48)');
    flareGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = flareGrad;
    ctx.fillRect(-half, -half, size, size);
    ctx.restore();

    // Fine concentric optical track grooves
    for (let r = 84; r < half - 6; r += 3.5) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.strokeStyle =
        r % 7 === 0 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(100, 116, 139, 0.08)';
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }

    // Subtle brushed inner clamping margin highlight
    ctx.beginPath();
    ctx.arc(half, half, 82, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function isDisposableObject(
  obj: THREE.Object3D
): obj is THREE.Mesh | THREE.Line | THREE.Points {
  return obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points;
}

export function mountAeroScene(
  container: HTMLElement,
  options: AeroSceneOptions = {}
): AeroSceneController | null {
  let renderer: THREE.WebGLRenderer;
  let scene: THREE.Scene;
  let envRT: THREE.WebGLRenderTarget;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.transition = 'opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)';
    canvas.style.opacity = options.initialEnabled === false ? '0' : '1';
    container.appendChild(canvas);

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xe8f2fc, 0.038);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();
  } catch (err: unknown) {
    if (import.meta.env.DEV) {
      console.warn('[AeroScene] WebGL initialization failed; using CSS ice-silver fallback.', err);
    }
    return null;
  }

  let viewportWidth = Math.max(container.clientWidth || window.innerWidth, 1);
  let viewportHeight = Math.max(container.clientHeight || window.innerHeight, 1);
  let isMobile = window.innerWidth < MOBILE_BREAKPOINT;

  renderer.setSize(viewportWidth, viewportHeight, false);

  const camera = new THREE.PerspectiveCamera(42, viewportWidth / viewportHeight, 0.1, 60);
  camera.position.set(0, 0, BASE_CAMERA_Z);

  // Ensemble root group for scroll choreography
  const heroEnsemble = new THREE.Group();
  scene.add(heroEnsemble);

  // --- A. Centerpiece: Hollow Iridescent Optical CD / MiniDisc ---
  const discGroup = new THREE.Group();
  discGroup.rotation.set(REST_TILT_X, REST_TILT_Y, 0);
  const discSpinGroup = new THREE.Group();
  discGroup.add(discSpinGroup);
  heroEnsemble.add(discGroup);

  const discCurveSegments = isMobile ? 64 : 96;
  const discShape = createCircularRingShape(DISC_OUTER_RADIUS, DISC_INNER_RADIUS);
  const discGeometry = new THREE.ExtrudeGeometry(discShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: discCurveSegments,
  });
  discGeometry.translate(0, 0, -0.011);
  normalizePlanarUVs(discGeometry, DISC_OUTER_RADIUS);

  const discTexture = createOpticalDiscTexture();
  const discMaterial = new THREE.MeshPhysicalMaterial({
    map: discTexture,
    color: 0xf4f8ff,
    metalness: 0.88,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 1.0,
    iridescenceIOR: 1.38,
    iridescenceThicknessRange: [140, 520],
    envMapIntensity: 1.65,
  });

  const discMesh = new THREE.Mesh(discGeometry, discMaterial);
  discSpinGroup.add(discMesh);

  // Clear polycarbonate inner clamping hub ring
  const hubShape = createCircularRingShape(HUB_OUTER_RADIUS, HUB_INNER_RADIUS);
  const hubGeometry = new THREE.ExtrudeGeometry(hubShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 48,
  });
  hubGeometry.translate(0, 0, -0.012);

  const hubMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 0.92,
    roughness: 0.06,
    ior: 1.48,
    thickness: 0.25,
    transparent: true,
    clearcoat: 1.0,
    envMapIntensity: 1.35,
  });

  const hubMesh = new THREE.Mesh(hubGeometry, hubMaterial);
  discSpinGroup.add(hubMesh);

  // Subtle chrome collar & outer rim accent
  const chromeMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    metalness: 0.98,
    roughness: 0.07,
    clearcoat: 1.0,
    envMapIntensity: 1.75,
  });

  const innerCollarGeometry = new THREE.TorusGeometry(0.445, 0.009, 12, 72);
  const innerCollarMesh = new THREE.Mesh(innerCollarGeometry, chromeMaterial);
  discSpinGroup.add(innerCollarMesh);

  const outerRimGeometry = new THREE.TorusGeometry(1.422, 0.007, 12, discCurveSegments);
  const outerRimMesh = new THREE.Mesh(outerRimGeometry, chromeMaterial);
  discSpinGroup.add(outerRimMesh);

  // --- B. Dynamic Liquid-Chrome Splines (3 curves sharing chrome material) ---
  const splineGroup = new THREE.Group();
  for (const spec of SPLINE_SPECS) {
    const curvePoints = spec.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(curvePoints);
    const tubeGeometry = new THREE.TubeGeometry(curve, 72, spec.radius, 12, false);
    const tubeMesh = new THREE.Mesh(tubeGeometry, chromeMaterial);
    splineGroup.add(tubeMesh);
  }
  heroEnsemble.add(splineGroup);

  // --- C. Floating Frutiger Aqua Micro-Bubbles (shared geometry & material) ---
  const bubbleGroup = new THREE.Group();
  const bubbleCount = isMobile ? 6 : 12;
  const bubbleGeometry = new THREE.SphereGeometry(1, 20, 16);
  const bubbleMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xe8f6ff,
    transmission: 0.9,
    transparent: true,
    roughness: 0.04,
    ior: 1.33,
    thickness: 0.4,
    iridescence: 0.68,
    iridescenceIOR: 1.32,
    envMapIntensity: 1.3,
  });

  const bubbles: BubbleState[] = [];
  for (let i = 0; i < bubbleCount; i++) {
    const mesh = new THREE.Mesh(bubbleGeometry, bubbleMaterial);
    const scale = 0.08 + Math.random() * 0.16;
    const baseX = (Math.random() * 2 - 1) * BUBBLE_BOUNDS.x;
    const y = (Math.random() * 2 - 1) * BUBBLE_BOUNDS.y;
    const z = BUBBLE_BOUNDS.zMin + Math.random() * (BUBBLE_BOUNDS.zMax - BUBBLE_BOUNDS.zMin);

    mesh.position.set(baseX, y, z);
    mesh.scale.setScalar(scale);
    bubbleGroup.add(mesh);

    bubbles.push({
      mesh,
      baseX,
      speedY: 0.14 + Math.random() * 0.22,
      swayAmp: 0.12 + Math.random() * 0.22,
      swayFreq: 0.45 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
    });
  }
  scene.add(bubbleGroup);

  // --- D. Bright Daylight Optical Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd8ec, 1.2);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
  keyLight.position.set(4.5, 5.0, 4.5);
  scene.add(keyLight);

  const cobaltLight = new THREE.PointLight(0x1d5bff, 10, 16);
  cobaltLight.position.set(-3.2, 2.0, 3.2);
  scene.add(cobaltLight);

  const aquaLight = new THREE.PointLight(0x38bdf8, 8, 16);
  aquaLight.position.set(3.2, -2.2, 2.8);
  scene.add(aquaLight);

  // --- State Machine ---
  let routeMode: RouteMode = options.initialRouteMode ?? 'home';
  let enabled = options.initialEnabled ?? true;
  let disposed = false;
  let rafId: number | null = null;
  let lastTimestamp = 0;
  let elapsed = 0;
  let scrollProgress = computeScrollProgress();

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

  const pointerTarget = { x: 0, y: 0 };
  const pointerCurrent = { x: 0, y: 0 };

  const ensembleTarget = computeCenterpieceTarget(routeMode, isMobile, scrollProgress);
  const ensembleCurrent: TransformTarget = { ...ensembleTarget };

  heroEnsemble.position.set(ensembleCurrent.x, ensembleCurrent.y, ensembleCurrent.z);
  heroEnsemble.scale.setScalar(ensembleCurrent.scale);

  function updateBubbles(delta: number, time: number): void {
    const upperLimit = BUBBLE_BOUNDS.y + 0.35;
    for (const bubble of bubbles) {
      let nextY = bubble.mesh.position.y + bubble.speedY * delta;
      if (nextY > upperLimit) {
        nextY = -upperLimit;
      }
      bubble.mesh.position.y = nextY;
      bubble.mesh.position.x =
        bubble.baseX + Math.sin(time * bubble.swayFreq + bubble.phase) * bubble.swayAmp;
    }
  }

  function updateTransforms(time: number): void {
    const nextTarget = computeCenterpieceTarget(routeMode, isMobile, scrollProgress);
    ensembleTarget.x = nextTarget.x;
    ensembleTarget.y = nextTarget.y;
    ensembleTarget.z = nextTarget.z;
    ensembleTarget.scale = nextTarget.scale;

    ensembleCurrent.x = lerp(ensembleCurrent.x, ensembleTarget.x, LERP_FACTOR);
    ensembleCurrent.y = lerp(ensembleCurrent.y, ensembleTarget.y, LERP_FACTOR);
    ensembleCurrent.z = lerp(ensembleCurrent.z, ensembleTarget.z, LERP_FACTOR);
    ensembleCurrent.scale = lerp(ensembleCurrent.scale, ensembleTarget.scale, LERP_FACTOR);

    pointerCurrent.x = lerp(pointerCurrent.x, pointerTarget.x, LERP_FACTOR);
    pointerCurrent.y = lerp(pointerCurrent.y, pointerTarget.y, LERP_FACTOR);

    const bobOffset = Math.sin(time * 0.8) * 0.09;
    heroEnsemble.position.set(
      ensembleCurrent.x,
      ensembleCurrent.y + bobOffset,
      ensembleCurrent.z
    );
    heroEnsemble.scale.setScalar(ensembleCurrent.scale);

    // Subtle scroll-coupled yaw + responsive pointer tilt so disc sheen shifts dynamically
    const scrollYaw = scrollProgress * 0.55;
    discGroup.rotation.x = REST_TILT_X + pointerCurrent.y * 0.22 + Math.sin(time * 0.45) * 0.06;
    discGroup.rotation.y = REST_TILT_Y + pointerCurrent.x * 0.3 + scrollYaw;
    discSpinGroup.rotation.z = time * 0.42;

    // Serene counter-drift on liquid-chrome splines
    splineGroup.rotation.z = -time * 0.09;
    splineGroup.rotation.y = Math.sin(time * 0.22) * 0.14;
    splineGroup.rotation.x = Math.cos(time * 0.18) * 0.08;

    // Camera parallax (desktop fine pointer only)
    camera.position.x = pointerCurrent.x * 0.34;
    camera.position.y = -pointerCurrent.y * 0.22;
    camera.lookAt(0, 0, -0.35);

    // Softly orbit cobalt & aqua accent lights
    cobaltLight.position.set(
      -3.2 + Math.cos(time * 0.34) * 1.1,
      2.0 + Math.sin(time * 0.28) * 0.75,
      3.2 + Math.sin(time * 0.24) * 0.55
    );
    aquaLight.position.set(
      3.2 + Math.sin(time * 0.3) * 1.0,
      -2.2 + Math.cos(time * 0.26) * 0.7,
      2.8 + Math.cos(time * 0.22) * 0.5
    );
  }

  function renderFrame(): void {
    renderer.render(scene, camera);
  }

  function stopLoop(): void {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTimestamp = 0;
  }

  function tick(timestamp: number): void {
    if (disposed || !enabled || document.hidden || reducedMotionQuery.matches) {
      stopLoop();
      return;
    }

    if (lastTimestamp === 0) {
      lastTimestamp = timestamp;
    }

    const rawDelta = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    const delta = clamp(rawDelta, 0, MAX_DELTA_SECONDS);
    elapsed += delta;

    updateBubbles(delta, elapsed);
    updateTransforms(elapsed);
    renderFrame();

    rafId = window.requestAnimationFrame(tick);
  }

  function startLoop(): void {
    if (disposed || !enabled || document.hidden || rafId !== null) {
      return;
    }

    if (reducedMotionQuery.matches) {
      renderFrame();
      return;
    }

    lastTimestamp = 0;
    rafId = window.requestAnimationFrame(tick);
  }

  function handleResize(): void {
    if (disposed) {
      return;
    }
    viewportWidth = Math.max(container.clientWidth || window.innerWidth, 1);
    viewportHeight = Math.max(container.clientHeight || window.innerHeight, 1);
    isMobile = window.innerWidth < MOBILE_BREAKPOINT;

    camera.aspect = viewportWidth / viewportHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(viewportWidth, viewportHeight, false);

    scrollProgress = computeScrollProgress();

    if (reducedMotionQuery.matches && enabled) {
      const staticTarget = computeCenterpieceTarget(routeMode, isMobile, scrollProgress);
      heroEnsemble.position.set(staticTarget.x, staticTarget.y, staticTarget.z);
      heroEnsemble.scale.setScalar(staticTarget.scale);
      renderFrame();
    }
  }

  function handleScroll(): void {
    scrollProgress = computeScrollProgress();
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!finePointerQuery.matches) {
      pointerTarget.x = 0;
      pointerTarget.y = 0;
      return;
    }
    const nx = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = (event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
    pointerTarget.x = clamp(nx, -1, 1);
    pointerTarget.y = clamp(ny, -1, 1);
  }

  function handleVisibilityChange(): void {
    if (document.hidden) {
      stopLoop();
    } else if (enabled) {
      startLoop();
    }
  }

  function handleReducedMotionChange(): void {
    if (reducedMotionQuery.matches) {
      stopLoop();
      if (enabled) {
        renderFrame();
      }
    } else if (enabled && !document.hidden) {
      startLoop();
    }
  }

  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('visibilitychange', handleVisibilityChange);
  reducedMotionQuery.addEventListener('change', handleReducedMotionChange);

  // Initial crisp static frame
  renderFrame();

  if (enabled && !reducedMotionQuery.matches && !document.hidden) {
    startLoop();
  }

  return {
    setEnabled(nextEnabled: boolean): void {
      if (disposed) {
        return;
      }
      enabled = nextEnabled;
      renderer.domElement.style.opacity = enabled ? '1' : '0';

      if (enabled) {
        startLoop();
      } else {
        stopLoop();
      }
    },

    setRouteMode(nextMode: RouteMode): void {
      if (disposed) {
        return;
      }
      routeMode = nextMode;
      scrollProgress = computeScrollProgress();

      if (reducedMotionQuery.matches && enabled) {
        const staticTarget = computeCenterpieceTarget(routeMode, isMobile, scrollProgress);
        heroEnsemble.position.set(staticTarget.x, staticTarget.y, staticTarget.z);
        heroEnsemble.scale.setScalar(staticTarget.scale);
        renderFrame();
      }
    },

    resize(): void {
      handleResize();
    },

    getMemoryInfo(): AeroMemoryInfo {
      return {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      };
    },

    destroy(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      stopLoop();

      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      reducedMotionQuery.removeEventListener('change', handleReducedMotionChange);

      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();

      scene.traverse((obj: THREE.Object3D) => {
        if (!isDisposableObject(obj)) {
          return;
        }
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          for (const mat of obj.material) {
            materials.add(mat);
          }
        } else {
          materials.add(obj.material);
        }
      });

      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }

      discTexture.dispose();
      envRT.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
