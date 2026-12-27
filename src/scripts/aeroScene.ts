import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gsap } from 'gsap';
import { scrollState } from './scrollProxy';
import { audioReactiveState } from './audioReactive';

export interface AeroMemoryInfo {
  geometries: number;
  textures: number;
  drawCalls: number;
}

export interface AeroSceneController {
  resize: () => void;
  getMemoryInfo: () => AeroMemoryInfo;
  destroy: () => void;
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
const POINTER_SMOOTH_RATE = 3.6;
const REACTIVE_ENERGY_RATE = 9.0;
const REACTIVE_BASS_RATE = 12.0;
const MAX_DELTA_SECONDS = 0.05;
const BASE_CAMERA_Z = 6.4;

const DISC_OUTER_RADIUS = 1.42;
const DISC_INNER_RADIUS = 0.44;
const HUB_OUTER_RADIUS = 0.445;
const HUB_INNER_RADIUS = 0.24;

const REST_TILT_X = 0.36;
const REST_TILT_Y = -0.42;
const BASE_SPIN_SPEED = 0.42;

const BUBBLE_BOUNDS = {
  x: 5.5,
  y: 4.0,
  zMin: -6.5,
  zMax: -2.0,
} as const;

const SPLINE_SPECS: readonly SplineSpec[] = [
  {
    points: [
      [-2.35, -0.92, -0.68],
      [-1.3, 1.32, 0.34],
      [0.48, 1.8, -0.24],
      [2.18, 0.88, -0.58],
      [2.42, -0.76, 0.16],
    ],
    radius: 0.014,
  },
  {
    points: [
      [-2.08, 1.08, -0.84],
      [-0.82, -1.42, 0.22],
      [0.84, -1.68, -0.18],
      [2.26, -0.34, -0.72],
    ],
    radius: 0.011,
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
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
    uvAttr.setXY(i, (x + outerRadius) * invDiameter, (y + outerRadius) * invDiameter);
  }
  uvAttr.needsUpdate = true;
}

function createOpticalDiscTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {

    const baseGrad = ctx.createRadialGradient(half, half, half * 0.3, half, half, half);
    baseGrad.addColorStop(0.0, '#d8e4f2');
    baseGrad.addColorStop(0.14, '#f8fbff');
    baseGrad.addColorStop(0.32, '#e8f1fb');
    baseGrad.addColorStop(0.68, '#f4f8ff');
    baseGrad.addColorStop(0.92, '#e2edf9');
    baseGrad.addColorStop(1.0, '#ffffff');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half * 0.965, 0, Math.PI * 2);
    ctx.arc(half, half, half * 0.38, 0, Math.PI * 2, true);
    ctx.clip();

    if (typeof ctx.createConicGradient === 'function') {
      const conic = ctx.createConicGradient(-Math.PI * 0.28, half, half);
      conic.addColorStop(0.0, 'rgba(255, 255, 255, 0.98)');
      conic.addColorStop(0.06, 'rgba(40, 196, 255, 0.88)');
      conic.addColorStop(0.13, 'rgba(43, 45, 168, 0.78)');
      conic.addColorStop(0.2, 'rgba(24, 26, 107, 0.52)');
      conic.addColorStop(0.28, 'rgba(224, 231, 255, 0.44)');
      conic.addColorStop(0.36, 'rgba(40, 196, 255, 0.65)');
      conic.addColorStop(0.43, 'rgba(250, 204, 21, 0.24)');
      conic.addColorStop(0.47, 'rgba(40, 196, 255, 0.84)');
      conic.addColorStop(0.5, 'rgba(255, 255, 255, 0.98)');
      conic.addColorStop(0.56, 'rgba(40, 196, 255, 0.84)');
      conic.addColorStop(0.63, 'rgba(43, 45, 168, 0.76)');
      conic.addColorStop(0.7, 'rgba(24, 26, 107, 0.48)');
      conic.addColorStop(0.78, 'rgba(224, 231, 255, 0.4)');
      conic.addColorStop(0.87, 'rgba(34, 197, 94, 0.24)');
      conic.addColorStop(0.94, 'rgba(67, 70, 217, 0.76)');
      conic.addColorStop(1.0, 'rgba(255, 255, 255, 0.98)');
      ctx.fillStyle = conic;
      ctx.fillRect(0, 0, size, size);
    }

    const drawSpecularBlade = (angleRad: number, widthRatio: number, alpha: number): void => {
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(angleRad);
      const bladeW = half * widthRatio;
      const bladeGrad = ctx.createLinearGradient(-bladeW, 0, bladeW, 0);
      bladeGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
      bladeGrad.addColorStop(0.35, `rgba(240,249,255,${alpha * 0.45})`);
      bladeGrad.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
      bladeGrad.addColorStop(0.65, `rgba(240,249,255,${alpha * 0.45})`);
      bladeGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
      ctx.fillStyle = bladeGrad;
      ctx.fillRect(-bladeW, -half, bladeW * 2, size);
      ctx.restore();
    };

    drawSpecularBlade(-0.62, 0.24, 0.9);
    drawSpecularBlade(0.95, 0.14, 0.52);

    const zoneBands: readonly { r: number; w: number; color: string }[] = [
      { r: 0.43, w: 3, color: 'rgba(148, 163, 184, 0.14)' },
      { r: 0.58, w: 6, color: 'rgba(255, 255, 255, 0.14)' },
      { r: 0.74, w: 4, color: 'rgba(148, 163, 184, 0.1)' },
      { r: 0.89, w: 2.5, color: 'rgba(255, 255, 255, 0.18)' },
    ];
    for (const band of zoneBands) {
      ctx.beginPath();
      ctx.arc(half, half, half * band.r, 0, Math.PI * 2);
      ctx.strokeStyle = band.color;
      ctx.lineWidth = band.w;
      ctx.stroke();
    }

    for (let r = half * 0.39; r < half * 0.96; r += 2.0) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.strokeStyle =
        Math.floor(r) % 5 === 0 ? 'rgba(255, 255, 255, 0.2)' : 'rgba(71, 85, 105, 0.08)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    ctx.restore();

    const clampGrad = ctx.createRadialGradient(half, half, half * 0.31, half, half, half * 0.38);
    clampGrad.addColorStop(0.0, '#c8d7e8');
    clampGrad.addColorStop(0.35, '#f1f6fc');
    clampGrad.addColorStop(0.75, '#dbe7f5');
    clampGrad.addColorStop(1.0, '#b8cbe0');
    ctx.beginPath();
    ctx.arc(half, half, half * 0.38, 0, Math.PI * 2);
    ctx.arc(half, half, half * 0.31, 0, Math.PI * 2, true);
    ctx.fillStyle = clampGrad;
    ctx.fill();

    ctx.save();
    ctx.translate(half, half);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.26)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      const r0 = half * 0.326;
      const r1 = i % 4 === 0 ? half * 0.352 : half * 0.34;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
      ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
      ctx.stroke();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(half, half, half * 0.382, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(half, half, half * 0.39, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
    ctx.lineWidth = 0.75;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(half, half, half * 0.968, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(half, half, half * 0.985, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(148, 174, 204, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}

function createOpticalDiscSurfaceMap(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {

    ctx.fillStyle = 'rgb(36, 36, 36)';
    ctx.fillRect(0, 0, size, size);

    if (typeof ctx.createConicGradient === 'function') {
      const conic = ctx.createConicGradient(-Math.PI * 0.28, half, half);
      conic.addColorStop(0.0, 'rgb(12, 12, 12)');
      conic.addColorStop(0.12, 'rgb(38, 38, 38)');
      conic.addColorStop(0.25, 'rgb(52, 52, 52)');
      conic.addColorStop(0.38, 'rgb(28, 28, 28)');
      conic.addColorStop(0.5, 'rgb(12, 12, 12)');
      conic.addColorStop(0.62, 'rgb(36, 36, 36)');
      conic.addColorStop(0.75, 'rgb(52, 52, 52)');
      conic.addColorStop(0.88, 'rgb(26, 26, 26)');
      conic.addColorStop(1.0, 'rgb(12, 12, 12)');
      ctx.fillStyle = conic;
      ctx.fillRect(0, 0, size, size);
    }

    for (let r = half * 0.39; r < half * 0.965; r += 2.0) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.strokeStyle = Math.floor(r) % 4 === 0 ? 'rgba(92, 92, 92, 0.45)' : 'rgba(10, 10, 10, 0.4)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(half, half, half * 0.38, 0, Math.PI * 2);
    ctx.arc(half, half, half * 0.31, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgb(72, 72, 72)';
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}

function createChessContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(half, half, half * 0.08, half, half, half * 0.92);
    grad.addColorStop(0.0, 'rgba(6, 10, 42, 0.78)');
    grad.addColorStop(0.45, 'rgba(6, 10, 42, 0.42)');
    grad.addColorStop(0.8, 'rgba(6, 10, 42, 0.12)');
    grad.addColorStop(1.0, 'rgba(6, 10, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createChessBoardLabelsTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 768;
  const h = 512;
  const tileW = w / 6;
  const tileH = h / 4;
  const files = ['A', 'B', 'C', 'D', 'E', 'F'];
  const ranks = [4, 3, 2, 1];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 6; c++) {
        const isDark = (r + c) % 2 === 1;
        const x = c * tileW;
        const y = r * tileH;
        const label = `${files[c]}${ranks[r]}`;
        ctx.font = '700 18px "IBM Plex Mono", monospace';
        ctx.fillStyle = isDark ? 'rgba(186, 230, 253, 0.68)' : 'rgba(43, 45, 168, 0.62)';
        ctx.fillText(label, x + 10, y + 9);

        if (c === 5 && r === 1) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#facc15';
          ctx.font = '800 44px sans-serif';
          ctx.shadowColor = 'rgba(12, 16, 51, 0.65)';
          ctx.shadowBlur = 4;
          ctx.fillText('★', x + tileW * 0.5, y + tileH * 0.44);
          ctx.font = '800 15px "IBM Plex Mono", monospace';
          ctx.fillText('MATE', x + tileW * 0.5, y + tileH * 0.72);
          ctx.restore();
        }
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}

function isDisposableObject(
  obj: THREE.Object3D
): obj is THREE.Mesh | THREE.Line | THREE.Points {
  return obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points;
}

function getPixelRatioCap(): number {
  const cap = window.innerWidth < MOBILE_BREAKPOINT ? 1.2 : 1.35;
  return Math.min(window.devicePixelRatio || 1, cap);
}

export function mountAeroScene(container: HTMLElement): AeroSceneController | null {
  let renderer: THREE.WebGLRenderer;
  let scene: THREE.Scene;
  let envRT: THREE.WebGLRenderTarget;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(getPixelRatioCap());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xc3d0ee, 0.018);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envRT = pmrem.fromScene(roomEnv, 0.03);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();
  } catch (err: unknown) {
    if (import.meta.env.DEV) {
      console.warn('[AeroScene] WebGL initialization failed; falling back to MODE: LITE.', err);
    }
    return null;
  }

  let viewportWidth = Math.max(container.clientWidth || window.innerWidth, 1);
  let viewportHeight = Math.max(container.clientHeight || window.innerHeight, 1);
  const isMobile = window.innerWidth < MOBILE_BREAKPOINT;
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

  renderer.setSize(viewportWidth, viewportHeight, false);

  const camera = new THREE.PerspectiveCamera(42, viewportWidth / viewportHeight, 0.1, 60);
  camera.position.set(0, 0, BASE_CAMERA_Z);

  const heroEnsemble = new THREE.Group();
  scene.add(heroEnsemble);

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

  const discTexture = createOpticalDiscTexture(maxAnisotropy);
  const discSurfaceMap = createOpticalDiscSurfaceMap(maxAnisotropy);

  const discMaterial = new THREE.MeshPhysicalMaterial({
    map: discTexture,
    roughnessMap: discSurfaceMap,
    bumpMap: discSurfaceMap,
    bumpScale: 0.0022,
    color: 0xffffff,
    metalness: 0.94,
    roughness: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    iridescence: 1.0,
    iridescenceIOR: 1.45,
    iridescenceThicknessRange: [180, 580],
    envMapIntensity: 2.25,
    fog: false,
  });

  const discMesh = new THREE.Mesh(discGeometry, discMaterial);
  discSpinGroup.add(discMesh);

  const hubShape = createCircularRingShape(HUB_OUTER_RADIUS, HUB_INNER_RADIUS);
  const hubGeometry = new THREE.ExtrudeGeometry(hubShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 64,
  });
  hubGeometry.translate(0, 0, -0.012);

  const hubMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf4faff,
    transparent: true,
    opacity: 0.28,
    metalness: 0.06,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    iridescence: 0.55,
    envMapIntensity: 2.0,
    depthWrite: false,
    fog: false,
  });

  const hubMesh = new THREE.Mesh(hubGeometry, hubMaterial);
  discSpinGroup.add(hubMesh);

  const chromeMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.99,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    envMapIntensity: 2.1,
    fog: false,
  });

  const spindleLipGeometry = new THREE.TorusGeometry(0.242, 0.006, 12, 64);
  const spindleLipMesh = new THREE.Mesh(spindleLipGeometry, chromeMaterial);
  discSpinGroup.add(spindleLipMesh);

  const innerCollarGeometry = new THREE.TorusGeometry(0.445, 0.007, 16, 96);
  const innerCollarMesh = new THREE.Mesh(innerCollarGeometry, chromeMaterial);
  discSpinGroup.add(innerCollarMesh);

  const edgeGlassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    roughness: 0.02,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    envMapIntensity: 2.2,
    fog: false,
  });

  const outerRimGeometry = new THREE.TorusGeometry(1.424, 0.009, 16, discCurveSegments);
  const outerRimMesh = new THREE.Mesh(outerRimGeometry, edgeGlassMaterial);
  discSpinGroup.add(outerRimMesh);

  const splineGroup = new THREE.Group();
  for (const spec of SPLINE_SPECS) {
    const curvePoints = spec.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(curvePoints);
    const tubeGeometry = new THREE.TubeGeometry(curve, 52, spec.radius, 10, false);
    const tubeMesh = new THREE.Mesh(tubeGeometry, chromeMaterial);
    splineGroup.add(tubeMesh);
  }
  heroEnsemble.add(splineGroup);

  const bubbleGroup = new THREE.Group();
  const bubbleCount = isMobile ? 6 : 12;
  const bubbleGeometry = new THREE.SphereGeometry(1, 14, 12);
  const bubbleMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xe8f6ff,
    transparent: true,
    opacity: 0.24,
    roughness: 0.03,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    iridescence: 0.9,
    iridescenceIOR: 1.32,
    iridescenceThicknessRange: [120, 480],
    envMapIntensity: 1.9,
    depthWrite: false,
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

  const knightGroup = new THREE.Group();
  knightGroup.visible = false;
  const knightModelPivot = new THREE.Group();
  knightGroup.add(knightModelPivot);
  scene.add(knightGroup);

  const knightChromeMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf4f8ff,
    metalness: 0.96,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.85,
    iridescenceIOR: 1.4,
    iridescenceThicknessRange: [160, 520],
    envMapIntensity: 2.3,
    fog: false,
  });

  const knightAccentMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x2b2da8,
    metalness: 0.9,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.65,
    envMapIntensity: 2.2,
    fog: false,
  });

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    '/models/chess-knight.glb',
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((obj: THREE.Object3D) => {
          if (isDisposableObject(obj)) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) {
              for (const mat of obj.material) {
                mat.dispose();
              }
            } else {
              obj.material.dispose();
            }
          }
        });
        return;
      }

      const loadedRoot = gltf.scene;
      loadedRoot.traverse((obj: THREE.Object3D) => {
        if (!(obj instanceof THREE.Mesh)) {
          return;
        }
        const origMatName = Array.isArray(obj.material)
          ? obj.material.map((m) => m.name).join(' ')
          : obj.material?.name ?? '';
        const nameHint = `${obj.name} ${origMatName}`.toLowerCase();
        const isAccent =
          nameHint.includes('accent') ||
          nameHint.includes('cobalt') ||
          nameHint.includes('mane');
        if (Array.isArray(obj.material)) {
          for (const mat of obj.material) {
            mat.dispose();
          }
        } else {
          obj.material?.dispose();
        }
        obj.material = isAccent ? knightAccentMaterial : knightChromeMaterial;
      });

      loadedRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(loadedRoot);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const safeH = Math.max(size.y, 0.001);
      const fitScale = 2.55 / safeH;
      loadedRoot.scale.setScalar(fitScale);
      loadedRoot.position.set(
        -center.x * fitScale,
        -center.y * fitScale,
        -center.z * fitScale
      );

      knightModelPivot.add(loadedRoot);
      if (reducedMotionQuery.matches) {
        syncFromProxy(0);
        renderFrame();
      }
    },
    undefined,
    (err: unknown) => {
      if (import.meta.env.DEV) {
        console.warn('[AeroScene] Failed to load /models/chess-knight.glb:', err);
      }
    }
  );

  // =========================================================================
  // 3D TACTICAL CHESSBOARD (SAME SCENE, CAMERA & LIGHTING AS 3D KNIGHT)
  // =========================================================================
  const chessBoardGroup = new THREE.Group();
  chessBoardGroup.visible = false;
  chessBoardGroup.rotation.set(0.56, -0.14, 0.03);
  scene.add(chessBoardGroup);

  const BOARD_TILE_HEIGHT = 0.14;
  const PIECE_RATIO = 0.38;
  const BOARD_Z = 0.15;

  const chessFrameMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1033,
    metalness: 0.72,
    roughness: 0.28,
    clearcoat: 0.8,
    clearcoatRoughness: 0.14,
    fog: false,
  });
  const chessRimMat = new THREE.MeshPhysicalMaterial({
    color: 0x28c4ff,
    metalness: 0.82,
    roughness: 0.18,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.32,
    fog: false,
  });
  const chessLightTileMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f8ff,
    metalness: 0.08,
    roughness: 0.22,
    clearcoat: 0.65,
    clearcoatRoughness: 0.12,
    fog: false,
  });
  const chessDarkTileMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d2280,
    metalness: 0.28,
    roughness: 0.2,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    fog: false,
  });

  const slabGeo = new THREE.BoxGeometry(6.46, 0.24, 4.46);
  const slabMesh = new THREE.Mesh(slabGeo, chessFrameMat);
  slabMesh.position.y = -0.15;
  chessBoardGroup.add(slabMesh);

  const rimGeo = new THREE.BoxGeometry(6.14, 0.17, 4.14);
  const rimMesh = new THREE.Mesh(rimGeo, chessRimMat);
  rimMesh.position.y = -0.095;
  chessBoardGroup.add(rimMesh);

  const tileGeo = new THREE.BoxGeometry(0.965, BOARD_TILE_HEIGHT, 0.965);
  const chessTileMeshes: THREE.Mesh[] = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      const isDark = (row + col) % 2 === 1;
      const tile = new THREE.Mesh(tileGeo, isDark ? chessDarkTileMat : chessLightTileMat);
      tile.position.set(col - 2.5, -BOARD_TILE_HEIGHT * 0.5, row - 1.5);
      tile.userData = { col, row };
      chessBoardGroup.add(tile);
      chessTileMeshes.push(tile);
    }
  }

  const chessLabelsTex = createChessBoardLabelsTexture(maxAnisotropy);
  const labelsGeo = new THREE.PlaneGeometry(6, 4);
  labelsGeo.rotateX(-Math.PI / 2);
  const labelsMat = new THREE.MeshBasicMaterial({
    map: chessLabelsTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    fog: false,
  });
  const labelsMesh = new THREE.Mesh(labelsGeo, labelsMat);
  labelsMesh.position.y = 0.002;
  chessBoardGroup.add(labelsMesh);

  function createSquareFrameMesh(colorHex: number, inner = 0.41, outer = 0.475): THREE.Mesh {
    const shape = new THREE.Shape();
    shape.moveTo(-outer, -outer);
    shape.lineTo(outer, -outer);
    shape.lineTo(outer, outer);
    shape.lineTo(-outer, outer);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-inner, -inner);
    hole.lineTo(inner, -inner);
    hole.lineTo(inner, inner);
    hole.lineTo(-inner, inner);
    hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
    });
    return new THREE.Mesh(geo, mat);
  }

  const currentSquareFrame = createSquareFrameMesh(0x28c4ff, 0.405, 0.475);
  currentSquareFrame.position.set(1 - 2.5, 0.006, 3 - 1.5);
  chessBoardGroup.add(currentSquareFrame);

  const hoverSquareFrame = createSquareFrameMesh(0xfacc15, 0.39, 0.48);
  hoverSquareFrame.position.y = 0.008;
  hoverSquareFrame.visible = false;
  chessBoardGroup.add(hoverSquareFrame);

  const chessContactShadowTex = createChessContactShadowTexture();
  const contactShadowGeo = new THREE.PlaneGeometry(0.96, 0.96);
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: chessContactShadowTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const contactShadowMesh = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadowMesh.position.set(1 - 2.5, 0.009, 3 - 1.5);
  contactShadowMesh.visible = false;
  chessBoardGroup.add(contactShadowMesh);

  // Sculpted 3D Staunton-Aero pieces forming an authentic Nf3# back-rank checkmate setup
  type StaticPieceKind = 'pawn' | 'rook' | 'king';
  type StaticPieceSide = 'ally' | 'enemy';
  interface StaticPieceDef {
    col: number;
    row: number;
    kind: StaticPieceKind;
    side: StaticPieceSide;
  }

  const CHESS_STATIC_PIECES: readonly StaticPieceDef[] = [
    { col: 0, row: 1, kind: 'rook', side: 'ally' }, // A3: controls 3rd rank (C3-E3)
    { col: 1, row: 2, kind: 'pawn', side: 'ally' }, // B2: protects left flank & A3 Rook
    { col: 2, row: 0, kind: 'pawn', side: 'enemy' }, // C4: blocks left escape
    { col: 3, row: 0, kind: 'king', side: 'enemy' }, // D4: trapped enemy King
    { col: 4, row: 0, kind: 'rook', side: 'enemy' }, // E4: blocks right escape
  ];

  function isStaticPieceSquare(col: number, row: number): boolean {
    return CHESS_STATIC_PIECES.some((p) => p.col === col && p.row === row);
  }

  const enemyObsidianMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f1433,
    metalness: 0.92,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.55,
    envMapIntensity: 2.2,
    fog: false,
  });

  const enemyCrimsonMat = new THREE.MeshPhysicalMaterial({
    color: 0xef1a2d,
    emissive: 0x9f1239,
    emissiveIntensity: 0.42,
    metalness: 0.78,
    roughness: 0.18,
    clearcoat: 1.0,
    fog: false,
  });

  const pawnLatheGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.3, 0.0),
      new THREE.Vector2(0.3, 0.045),
      new THREE.Vector2(0.28, 0.075),
      new THREE.Vector2(0.22, 0.11),
      new THREE.Vector2(0.18, 0.14),
      new THREE.Vector2(0.13, 0.21),
      new THREE.Vector2(0.105, 0.34),
      new THREE.Vector2(0.095, 0.44),
      new THREE.Vector2(0.155, 0.47),
      new THREE.Vector2(0.155, 0.5),
      new THREE.Vector2(0.1, 0.52),
      new THREE.Vector2(0.0, 0.52),
    ],
    32
  );
  const pawnHeadGeo = new THREE.SphereGeometry(0.145, 24, 18);
  const pawnRingGeo = new THREE.TorusGeometry(0.155, 0.018, 12, 32);
  pawnRingGeo.rotateX(Math.PI / 2);

  const rookLatheGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.33, 0.0),
      new THREE.Vector2(0.33, 0.05),
      new THREE.Vector2(0.3, 0.09),
      new THREE.Vector2(0.24, 0.13),
      new THREE.Vector2(0.18, 0.2),
      new THREE.Vector2(0.16, 0.36),
      new THREE.Vector2(0.155, 0.56),
      new THREE.Vector2(0.225, 0.62),
      new THREE.Vector2(0.23, 0.78),
      new THREE.Vector2(0.14, 0.78),
      new THREE.Vector2(0.14, 0.68),
      new THREE.Vector2(0.0, 0.68),
    ],
    32
  );
  const rookRingGeo = new THREE.TorusGeometry(0.19, 0.018, 12, 32);
  rookRingGeo.rotateX(Math.PI / 2);
  const rookMerlonGeo = new THREE.BoxGeometry(0.085, 0.075, 0.065);

  const kingLatheGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.36, 0.0),
      new THREE.Vector2(0.36, 0.055),
      new THREE.Vector2(0.33, 0.1),
      new THREE.Vector2(0.27, 0.15),
      new THREE.Vector2(0.2, 0.22),
      new THREE.Vector2(0.165, 0.38),
      new THREE.Vector2(0.135, 0.54),
      new THREE.Vector2(0.21, 0.59),
      new THREE.Vector2(0.2, 0.63),
      new THREE.Vector2(0.145, 0.66),
      new THREE.Vector2(0.235, 0.82),
      new THREE.Vector2(0.17, 0.88),
      new THREE.Vector2(0.12, 0.9),
      new THREE.Vector2(0.0, 0.9),
    ],
    32
  );
  const kingRingGeo = new THREE.TorusGeometry(0.205, 0.02, 12, 32);
  kingRingGeo.rotateX(Math.PI / 2);
  const kingCrownRingGeo = new THREE.TorusGeometry(0.175, 0.016, 12, 32);
  kingCrownRingGeo.rotateX(Math.PI / 2);
  const kingCrossVertGeo = new THREE.BoxGeometry(0.055, 0.19, 0.055);
  const kingCrossHorizGeo = new THREE.BoxGeometry(0.15, 0.052, 0.055);

  const staticPieceShadowGeo = new THREE.PlaneGeometry(0.88, 0.88);
  staticPieceShadowGeo.rotateX(-Math.PI / 2);
  const staticPieceShadowMat = new THREE.MeshBasicMaterial({
    map: chessContactShadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    fog: false,
  });

  function buildStaticPieceMesh(kind: StaticPieceKind, side: StaticPieceSide): THREE.Group {
    const pieceGroup = new THREE.Group();
    const bodyMat = side === 'ally' ? knightChromeMaterial : enemyObsidianMat;
    const accentMat = side === 'ally' ? knightAccentMaterial : enemyCrimsonMat;

    if (kind === 'pawn') {
      const body = new THREE.Mesh(pawnLatheGeo, bodyMat);
      pieceGroup.add(body);
      const head = new THREE.Mesh(pawnHeadGeo, bodyMat);
      head.position.y = 0.605;
      pieceGroup.add(head);
      const collar = new THREE.Mesh(pawnRingGeo, accentMat);
      collar.position.y = 0.485;
      pieceGroup.add(collar);
    } else if (kind === 'rook') {
      const body = new THREE.Mesh(rookLatheGeo, bodyMat);
      pieceGroup.add(body);
      const collar = new THREE.Mesh(rookRingGeo, accentMat);
      collar.position.y = 0.585;
      pieceGroup.add(collar);
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        const merlon = new THREE.Mesh(rookMerlonGeo, bodyMat);
        merlon.position.set(Math.cos(angle) * 0.185, 0.815, Math.sin(angle) * 0.185);
        merlon.rotation.y = -angle + Math.PI / 2;
        pieceGroup.add(merlon);
      }
    } else {
      const body = new THREE.Mesh(kingLatheGeo, bodyMat);
      pieceGroup.add(body);
      const collar = new THREE.Mesh(kingRingGeo, accentMat);
      collar.position.y = 0.61;
      pieceGroup.add(collar);
      const crownRing = new THREE.Mesh(kingCrownRingGeo, accentMat);
      crownRing.position.y = 0.865;
      pieceGroup.add(crownRing);
      const crossV = new THREE.Mesh(kingCrossVertGeo, enemyCrimsonMat);
      crossV.position.y = 0.985;
      pieceGroup.add(crossV);
      const crossH = new THREE.Mesh(kingCrossHorizGeo, enemyCrimsonMat);
      crossH.position.y = 1.005;
      pieceGroup.add(crossH);
    }

    return pieceGroup;
  }

  let enemyKingPivot: THREE.Group | null = null;
  for (const piece of CHESS_STATIC_PIECES) {
    const px = piece.col - 2.5;
    const pz = piece.row - 1.5;

    const shadow = new THREE.Mesh(staticPieceShadowGeo, staticPieceShadowMat);
    shadow.position.set(px, 0.008, pz);
    chessBoardGroup.add(shadow);

    const meshGroup = buildStaticPieceMesh(piece.kind, piece.side);
    meshGroup.position.set(px, 0, pz);
    chessBoardGroup.add(meshGroup);

    if (piece.kind === 'king' && piece.side === 'enemy') {
      enemyKingPivot = meshGroup;
    }
  }

  // Checkmate visuals (D4 crimson check frame + F3 -> D4 threat line)
  const kingCheckFrame = createSquareFrameMesh(0xef1a2d, 0.395, 0.48);
  kingCheckFrame.position.set(3 - 2.5, 0.008, 0 - 1.5);
  kingCheckFrame.visible = false;
  chessBoardGroup.add(kingCheckFrame);

  const checkThreatGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(5 - 2.5, 0.022, 1 - 1.5),
    new THREE.Vector3(3 - 2.5, 0.022, 0 - 1.5),
  ]);
  const checkThreatMat = new THREE.LineBasicMaterial({
    color: 0xff2e63,
    transparent: true,
    opacity: 0.95,
    fog: false,
  });
  const checkThreatLine = new THREE.Line(checkThreatGeo, checkThreatMat);
  checkThreatLine.visible = false;
  chessBoardGroup.add(checkThreatLine);

  const legalMarkerGeo = new THREE.OctahedronGeometry(0.135, 0);
  legalMarkerGeo.scale(1, 0.72, 1);
  const legalMarkerMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.52,
    metalness: 0.35,
    roughness: 0.2,
    clearcoat: 1.0,
    fog: false,
  });
  const legalMarkers: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const marker = new THREE.Mesh(legalMarkerGeo, legalMarkerMat);
    marker.visible = false;
    marker.position.y = 0.095;
    chessBoardGroup.add(marker);
    legalMarkers.push(marker);
  }

  const MAX_TRAIL_POINTS = 16;
  const trailPositions = new Float32Array(MAX_TRAIL_POINTS * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setDrawRange(0, 0);
  const trailMat = new THREE.LineBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.92,
    fog: false,
  });
  const trailLine = new THREE.Line(trailGeo, trailMat);
  trailLine.frustumCulled = false;
  chessBoardGroup.add(trailLine);

  const KNIGHT_MOVES: readonly [number, number][] = [
    [2, 1],
    [2, -1],
    [-2, 1],
    [-2, -1],
    [1, 2],
    [1, -2],
    [-1, 2],
    [-1, -2],
  ];

  let lastSyncedChessVersion = -1;
  let lastChessThemeDark: boolean | null = null;
  let hoveredLegalTile: { col: number; row: number } | null = null;
  let cachedChessSlot: HTMLElement | null = null;
  let currentBoardScale = 0.52;

  function syncChessTheme(): void {
    const isDark = document.documentElement.dataset.theme === 'dark';
    if (lastChessThemeDark === isDark) {
      return;
    }
    lastChessThemeDark = isDark;
    chessLightTileMat.color.setHex(isDark ? 0x17225a : 0xf4f8ff);
    chessDarkTileMat.color.setHex(isDark ? 0x0a0f30 : 0x1d2280);
    chessFrameMat.color.setHex(isDark ? 0x060a22 : 0x0c1033);
    chessRimMat.emissiveIntensity = isDark ? 0.55 : 0.32;
  }

  function syncChessBoardState(): void {
    if (scrollState.chessVersion === lastSyncedChessVersion) {
      return;
    }
    lastSyncedChessVersion = scrollState.chessVersion;
    const ac = scrollState.chessActiveCol;
    const ar = scrollState.chessActiveRow;
    currentSquareFrame.position.set(ac - 2.5, 0.006, ar - 1.5);

    let markerIdx = 0;
    for (const marker of legalMarkers) {
      marker.visible = false;
    }
    if (!scrollState.chessCheckmate) {
      for (const [dc, dr] of KNIGHT_MOVES) {
        const nc = ac + dc;
        const nr = ar + dr;
        if (
          nc >= 0 &&
          nc < 6 &&
          nr >= 0 &&
          nr < 4 &&
          !isStaticPieceSquare(nc, nr) &&
          markerIdx < legalMarkers.length
        ) {
          const marker = legalMarkers[markerIdx++];
          if (marker) {
            marker.position.set(nc - 2.5, 0.095, nr - 1.5);
            marker.visible = true;
          }
        }
      }
    }

    kingCheckFrame.visible = scrollState.chessCheckmate;
    checkThreatLine.visible = scrollState.chessCheckmate;

    const count = Math.min(
      scrollState.chessTrailCols.length,
      scrollState.chessTrailRows.length,
      MAX_TRAIL_POINTS
    );
    const posAttr = trailGeo.getAttribute('position');
    if (posAttr instanceof THREE.BufferAttribute) {
      for (let i = 0; i < count; i++) {
        posAttr.setXYZ(
          i,
          (scrollState.chessTrailCols[i] ?? ac) - 2.5,
          0.015,
          (scrollState.chessTrailRows[i] ?? ar) - 1.5
        );
      }
      posAttr.needsUpdate = true;
    }
    trailGeo.setDrawRange(0, count > 1 ? count : 0);
  }

  function getChessSlot(): HTMLElement | null {
    if (cachedChessSlot && cachedChessSlot.isConnected) {
      return cachedChessSlot;
    }
    cachedChessSlot = document.querySelector<HTMLElement>('[data-chess-3d-slot]');
    return cachedChessSlot;
  }

  function isLegalMoveFromActive(col: number, row: number): boolean {
    if (scrollState.chessCheckmate || isStaticPieceSquare(col, row)) {
      return false;
    }
    const dc = Math.abs(col - scrollState.chessActiveCol);
    const dr = Math.abs(row - scrollState.chessActiveRow);
    return (dc === 2 && dr === 1) || (dc === 1 && dr === 2);
  }

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0xc7d2fe, 1.3);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
  keyLight.position.set(4.5, 5.0, 4.5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xe0f2fe, 1.2);
  rimLight.position.set(-4.0, -2.5, -3.5);
  scene.add(rimLight);

  const cobaltLight = new THREE.PointLight(0x2b2da8, 16, 18);
  cobaltLight.position.set(-3.2, 2.0, 3.2);
  scene.add(cobaltLight);

  const aquaLight = new THREE.PointLight(0x28c4ff, 11, 16);
  aquaLight.position.set(3.2, -2.2, 2.8);
  scene.add(aquaLight);

  let disposed = false;
  let tickerActive = false;
  let elapsed = 0;
  let discSpinAngle = 0;
  let reactiveEnergy = 0;
  let reactiveBass = 0;

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

  const pointerTarget = { x: 0, y: 0 };
  const pointerCurrent = { x: 0, y: 0 };

  const boardRayPos = new THREE.Vector3();
  const boardRayDir = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const rayPointerNdc = new THREE.Vector2();
  const posMargin = new THREE.Vector3();
  const posBoard = new THREE.Vector3();
  const quatMargin = new THREE.Quaternion();
  const quatBoard = new THREE.Quaternion();
  const boardLocalQuat = new THREE.Quaternion();
  const marginEuler = new THREE.Euler();
  const boardLocalEuler = new THREE.Euler();
  let boardLayerActive = false;

  function syncBoardCanvasLayer(active: boolean): void {
    if (boardLayerActive === active) {
      return;
    }
    boardLayerActive = active;
    container.style.zIndex = active ? '15' : '';
  }

  let knightCurX = scrollState.knightX;
  let knightCurY = scrollState.knightY;
  let knightCurZ = scrollState.knightZ;
  let knightCurScale = scrollState.knightScale;
  let knightCurRotY = scrollState.knightRotY;
  let knightCurHop = scrollState.knightHop;
  let knightCurOpacity = scrollState.knightOpacity;
  let knightIdleSpin = 0;
  let knightStateSeeded = false;

  function syncFromProxy(time: number): void {
    const floatBobY = Math.sin(time * 0.8) * 0.09;
    const dVis = clamp(scrollState.discOpacity, 0, 1);
    heroEnsemble.visible = dVis > 0.005;

    if (heroEnsemble.visible) {
      const dist = Math.max(2.5, BASE_CAMERA_Z - scrollState.z);
      const halfH = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const halfW = halfH * camera.aspect;
      const maxSafeX = Math.max(1.2, halfW - 1.05 * scrollState.scale);
      const safeX = clamp(scrollState.x, -maxSafeX, maxSafeX);
      const discScale = scrollState.scale * (0.42 + 0.58 * dVis);
      const discLiftY = (1 - dVis) * 0.9;
      heroEnsemble.position.set(safeX, scrollState.y + floatBobY + discLiftY, scrollState.z);
      heroEnsemble.scale.setScalar(discScale);

      discGroup.rotation.x = REST_TILT_X + scrollState.rotXOffset + pointerCurrent.y * 0.22;
      discGroup.rotation.y = REST_TILT_Y + scrollState.rotYOffset + pointerCurrent.x * 0.28;
      discSpinGroup.rotation.z = discSpinAngle;
      discSpinGroup.scale.setScalar(1 + reactiveBass * 0.035);

      splineGroup.rotation.z = -time * 0.08;
      splineGroup.rotation.y = Math.sin(time * 0.22) * 0.14;
      splineGroup.rotation.x = Math.cos(time * 0.18) * 0.08;
    }

    const b = clamp(scrollState.knightBoardBlend, 0, 1);

    camera.position.x = pointerCurrent.x * 0.34 * (1 - b * 0.85);
    camera.position.y = -pointerCurrent.y * 0.22 * (1 - b * 0.85);
    camera.lookAt(0, 0, -0.35);
    camera.updateMatrixWorld();

    // Update 3D chessboard placement synced directly to [data-chess-3d-slot]
    syncChessTheme();
    syncChessBoardState();
    const slotEl = getChessSlot();
    let boardInView = false;
    if (slotEl) {
      const rect = slotEl.getBoundingClientRect();
      const hasValidSize = rect.width > 20 && rect.height > 20;
      boardInView =
        hasValidSize && rect.bottom > -160 && rect.top < viewportHeight + 160;
      if (hasValidSize && (boardInView || b > 0.001)) {
        const sx = rect.left + rect.width * 0.5;
        const sy = rect.top + rect.height * 0.5;
        const ndcX = (sx / Math.max(viewportWidth, 1)) * 2 - 1;
        const ndcY = -((sy / Math.max(viewportHeight, 1)) * 2 - 1);
        boardRayPos.set(ndcX, ndcY, 0.5).unproject(camera);
        boardRayDir.copy(boardRayPos).sub(camera.position).normalize();
        const t = (BOARD_Z - camera.position.z) / (boardRayDir.z || -1);
        const slotWorldX = camera.position.x + boardRayDir.x * t;
        const slotWorldY = camera.position.y + boardRayDir.y * t;

        const distAtBoard = Math.max(2.0, camera.position.z - BOARD_Z);
        const frustumH = 2 * distAtBoard * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
        const frustumW = frustumH * camera.aspect;
        const slotWorldW = (rect.width / Math.max(viewportWidth, 1)) * frustumW;
        currentBoardScale = clamp((slotWorldW * 0.92) / 6.55, 0.22, 1.05);

        chessBoardGroup.scale.setScalar(currentBoardScale);
        chessBoardGroup.position.set(slotWorldX, slotWorldY - 0.04 * currentBoardScale, BOARD_Z);
        chessBoardGroup.updateMatrixWorld(true);
      }
    }
    chessBoardGroup.visible = boardInView;

    if (enemyKingPivot && reducedMotionQuery.matches) {
      enemyKingPivot.rotation.z = scrollState.chessCheckmate ? -0.22 : 0;
      enemyKingPivot.rotation.x = scrollState.chessCheckmate ? -0.1 : 0;
    }

    if (chessBoardGroup.visible) {
      for (let i = 0; i < legalMarkers.length; i++) {
        const marker = legalMarkers[i];
        if (marker && marker.visible) {
          marker.rotation.y = time * 1.8 + i * 0.6;
          marker.position.y = 0.095 + Math.sin(time * 3.1 + i * 0.8) * 0.025;
        }
      }
      if (hoveredLegalTile && isLegalMoveFromActive(hoveredLegalTile.col, hoveredLegalTile.row)) {
        hoverSquareFrame.position.set(
          hoveredLegalTile.col - 2.5,
          0.008,
          hoveredLegalTile.row - 1.5
        );
        hoverSquareFrame.visible = true;
      } else {
        hoverSquareFrame.visible = false;
      }
    }

    const kVis = clamp(knightCurOpacity, 0, 1);
    syncBoardCanvasLayer((boardInView || (b > 0.02 && b < 0.98)) && !scrollState.occluded);
    const knightCulledOffBoard = b > 0.98 && !boardInView;
    knightGroup.visible =
      kVis > 0.005 && !knightCulledOffBoard && knightModelPivot.children.length > 0;
    if (knightGroup.visible) {
      // Margin pose (side margins, gentle float & turntable spin)
      const kDist = Math.max(2.5, BASE_CAMERA_Z - knightCurZ);
      const kHalfH = kDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const kHalfW = kHalfH * camera.aspect;
      const kMaxSafeX = Math.max(1.1, kHalfW - 0.68 * knightCurScale);
      const kSafeX = clamp(knightCurX, -kMaxSafeX, kMaxSafeX);
      const knightBobY = Math.sin(time * 1.05) * 0.08;
      const hopZBoost = knightCurHop * 0.45;
      const hopScaleBoost = 1 + knightCurHop * 0.1;
      const knightEntryY = (1 - kVis) * -0.95;

      posMargin.set(
        kSafeX,
        knightCurY + knightBobY + knightCurHop * 0.55 + knightEntryY,
        knightCurZ + hopZBoost
      );
      const scaleMargin =
        knightCurScale * hopScaleBoost * (0.35 + 0.65 * kVis) * (1 + reactiveBass * 0.03);
      marginEuler.set(
        0.06 + pointerCurrent.y * 0.16 + knightCurHop * 0.18,
        knightCurRotY + knightIdleSpin + pointerCurrent.x * 0.42,
        -scrollState.velocity * 0.14 + Math.sin(knightIdleSpin * 0.5) * 0.04
      );
      quatMargin.setFromEuler(marginEuler);

      // 3D Board pose (flush pedestal at localY = 0, ZERO idle spin, ZERO bobbing)
      knightModelPivot.rotation.set(0, 0, 0);
      const lx = scrollState.knightBoardCol - 2.5;
      const lz = scrollState.knightBoardRow - 1.5;
      const ly = 1.275 * PIECE_RATIO + scrollState.knightBoardHop * 0.95;
      posBoard.set(lx, ly, lz).applyMatrix4(chessBoardGroup.matrixWorld);
      boardLocalEuler.set(
        scrollState.knightBoardHop * -0.15,
        scrollState.knightBoardFacing,
        0
      );
      boardLocalQuat.setFromEuler(boardLocalEuler);
      quatBoard.copy(chessBoardGroup.quaternion).multiply(boardLocalQuat);
      const scaleBoard = PIECE_RATIO * currentBoardScale * (0.35 + 0.65 * kVis);

      // Contact shadow flush on tile surface beneath the Knight
      contactShadowMesh.position.set(lx, 0.009, lz);
      contactShadowMesh.scale.setScalar(1 - scrollState.knightBoardHop * 0.34);
      contactShadowMat.opacity = b * 0.62 * (1 - scrollState.knightBoardHop * 0.55);
      contactShadowMesh.visible = chessBoardGroup.visible && b > 0.05;

      // Seamless single-Knight transition between margin and 3D board
      knightGroup.position.lerpVectors(posMargin, posBoard, b);
      knightGroup.quaternion.slerpQuaternions(quatMargin, quatBoard, b);
      knightGroup.scale.setScalar(lerp(scaleMargin, scaleBoard, b));
    } else {
      contactShadowMesh.visible = false;
    }

    cobaltLight.intensity = 16 + reactiveBass * 12;
    aquaLight.intensity = 11 + reactiveEnergy * 9;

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

  function renderFrame(): void {
    renderer.render(scene, camera);
  }

  function stopLoop(): void {
    if (tickerActive) {
      gsap.ticker.remove(onTicker);
      tickerActive = false;
    }
  }

  function onTicker(_time: number, deltaMs: number): void {
    if (disposed || document.hidden || reducedMotionQuery.matches) {
      stopLoop();
      return;
    }

    if (scrollState.occluded || document.documentElement.dataset.bootIntro === 'active') {
      return;
    }

    const delta = clamp(deltaMs / 1000, 0, MAX_DELTA_SECONDS);
    elapsed += delta;

    const pointerAlpha = 1 - Math.exp(-POINTER_SMOOTH_RATE * delta);
    const energyAlpha = 1 - Math.exp(-REACTIVE_ENERGY_RATE * delta);
    const bassAlpha = 1 - Math.exp(-REACTIVE_BASS_RATE * delta);

    pointerCurrent.x = lerp(pointerCurrent.x, pointerTarget.x, pointerAlpha);
    pointerCurrent.y = lerp(pointerCurrent.y, pointerTarget.y, pointerAlpha);

    const targetEnergy = audioReactiveState.active ? audioReactiveState.energy : 0;
    const targetBass = audioReactiveState.active ? audioReactiveState.bass : 0;
    reactiveEnergy = lerp(reactiveEnergy, targetEnergy, energyAlpha);
    reactiveBass = lerp(reactiveBass, targetBass, bassAlpha);

    discSpinAngle +=
      (BASE_SPIN_SPEED + Math.abs(scrollState.spinBoost) * 2.4 + reactiveEnergy * 1.35) * delta;

    const bBlend = clamp(scrollState.knightBoardBlend, 0, 1);
    knightIdleSpin += (1 - bBlend) * (0.52 + Math.abs(scrollState.spinBoost) * 1.1) * delta;
    if (enemyKingPivot) {
      const kingTipZ = scrollState.chessCheckmate ? -0.22 : 0;
      const kingTipX = scrollState.chessCheckmate ? -0.1 : 0;
      const kingAlpha = 1 - Math.exp(-8.0 * delta);
      enemyKingPivot.rotation.z = lerp(enemyKingPivot.rotation.z, kingTipZ, kingAlpha);
      enemyKingPivot.rotation.x = lerp(enemyKingPivot.rotation.x, kingTipX, kingAlpha);
    }
    if (!knightStateSeeded && scrollState.knightOpacity > 0.01) {
      knightStateSeeded = true;
      knightCurX = scrollState.knightX;
      knightCurY = scrollState.knightY;
      knightCurZ = scrollState.knightZ;
      knightCurScale = scrollState.knightScale;
      knightCurRotY = scrollState.knightRotY;
      knightCurHop = scrollState.knightHop;
      knightCurOpacity = scrollState.knightOpacity;
    } else {
      const kAlpha = 1 - Math.exp(-9.0 * delta);
      knightCurX = lerp(knightCurX, scrollState.knightX, kAlpha);
      knightCurY = lerp(knightCurY, scrollState.knightY, kAlpha);
      knightCurZ = lerp(knightCurZ, scrollState.knightZ, kAlpha);
      knightCurScale = lerp(knightCurScale, scrollState.knightScale, kAlpha);
      knightCurRotY = lerp(knightCurRotY, scrollState.knightRotY, kAlpha);
      knightCurHop = lerp(knightCurHop, scrollState.knightHop, kAlpha);
      knightCurOpacity = lerp(knightCurOpacity, scrollState.knightOpacity, kAlpha);
    }

    updateBubbles(delta, elapsed);
    syncFromProxy(elapsed);
    renderFrame();
  }

  function startLoop(): void {
    if (disposed || document.hidden || tickerActive) {
      return;
    }

    if (reducedMotionQuery.matches) {
      syncFromProxy(0);
      renderFrame();
      return;
    }

    tickerActive = true;
    gsap.ticker.add(onTicker);
  }

  function handleResize(): void {
    if (disposed) {
      return;
    }
    viewportWidth = Math.max(container.clientWidth || window.innerWidth, 1);
    viewportHeight = Math.max(container.clientHeight || window.innerHeight, 1);

    camera.aspect = viewportWidth / viewportHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(getPixelRatioCap());
    renderer.setSize(viewportWidth, viewportHeight, false);

    if (reducedMotionQuery.matches) {
      syncFromProxy(0);
      renderFrame();
    }
  }

  function pickChessTile(clientX: number, clientY: number): { col: number; row: number } | null {
    if (!chessBoardGroup.visible || scrollState.knightBoardBlend < 0.45) {
      return null;
    }
    const nx = (clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -((clientY / Math.max(window.innerHeight, 1)) * 2 - 1);
    rayPointerNdc.set(nx, ny);
    raycaster.setFromCamera(rayPointerNdc, camera);
    const hits = raycaster.intersectObjects(chessTileMeshes, false);
    const firstHit = hits[0];
    if (!firstHit) {
      return null;
    }
    const data = firstHit.object.userData as { col?: number; row?: number };
    if (typeof data.col === 'number' && typeof data.row === 'number') {
      return { col: data.col, row: data.row };
    }
    return null;
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!finePointerQuery.matches) {
      pointerTarget.x = 0;
      pointerTarget.y = 0;
    } else {
      const nx = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      pointerTarget.x = clamp(nx, -1, 1);
      pointerTarget.y = clamp(ny, -1, 1);
    }

    const slotEl = getChessSlot();
    const isOverSlot =
      event.target instanceof Element && Boolean(event.target.closest('[data-chess-3d-slot]'));
    if (isOverSlot && slotEl) {
      const hit = pickChessTile(event.clientX, event.clientY);
      if (hit && isLegalMoveFromActive(hit.col, hit.row)) {
        hoveredLegalTile = hit;
        slotEl.style.cursor = 'pointer';
        return;
      }
    }
    hoveredLegalTile = null;
    if (slotEl) {
      slotEl.style.cursor = 'default';
    }
  }

  function handleBoardClick(event: MouseEvent): void {
    if (!(event.target instanceof Element) || !event.target.closest('[data-chess-3d-slot]')) {
      return;
    }
    const hit = pickChessTile(event.clientX, event.clientY);
    if (hit && isLegalMoveFromActive(hit.col, hit.row)) {
      window.dispatchEvent(
        new CustomEvent('habib:chess-tile-click', { detail: { col: hit.col, row: hit.row } })
      );
    }
  }

  function handleVisibilityChange(): void {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  }

  function handleReducedMotionChange(): void {
    if (reducedMotionQuery.matches) {
      stopLoop();
      syncFromProxy(0);
      renderFrame();
    } else if (!document.hidden) {
      startLoop();
    }
  }

  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('click', handleBoardClick);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  reducedMotionQuery.addEventListener('change', handleReducedMotionChange);

  syncFromProxy(0);
  renderFrame();

  if (!reducedMotionQuery.matches && !document.hidden) {
    startLoop();
  }

  return {
    resize(): void {
      handleResize();
    },

    getMemoryInfo(): AeroMemoryInfo {
      return {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        drawCalls: renderer.info.render.calls,
      };
    },

    destroy(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      stopLoop();

      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('click', handleBoardClick);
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
      knightChromeMaterial.dispose();
      knightAccentMaterial.dispose();
      enemyObsidianMat.dispose();
      enemyCrimsonMat.dispose();
      chessLabelsTex.dispose();
      chessContactShadowTex.dispose();

      discTexture.dispose();
      discSurfaceMap.dispose();
      envRT.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      container.style.zIndex = '';
    },
  };
}
