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
    scene.fog = new THREE.FogExp2(0xedf0ff, 0.018);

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

    const kVis = clamp(scrollState.knightOpacity, 0, 1);
    knightGroup.visible = kVis > 0.005 && knightModelPivot.children.length > 0;
    if (knightGroup.visible) {
      const kDist = Math.max(2.5, BASE_CAMERA_Z - scrollState.knightZ);
      const kHalfH = kDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const kHalfW = kHalfH * camera.aspect;
      const kMaxSafeX = Math.max(1.1, kHalfW - 0.92 * scrollState.knightScale);
      const kSafeX = clamp(scrollState.knightX, -kMaxSafeX, kMaxSafeX);
      const knightBobY = Math.sin(time * 1.05) * 0.08;
      const knightHopY = scrollState.knightHop * 0.68;
      const knightEntryY = (1 - kVis) * -0.95;

      knightGroup.position.set(
        kSafeX,
        scrollState.knightY + knightBobY + knightHopY + knightEntryY,
        scrollState.knightZ
      );
      knightGroup.scale.setScalar(
        scrollState.knightScale * (0.35 + 0.65 * kVis) * (1 + reactiveBass * 0.03)
      );

      knightModelPivot.rotation.y =
        scrollState.knightRotY + pointerCurrent.x * 0.36 + Math.sin(time * 0.55) * 0.09;
      knightModelPivot.rotation.x = pointerCurrent.y * 0.16 + scrollState.knightHop * 0.14;
      knightModelPivot.rotation.z = -scrollState.velocity * 0.12;
    }

    camera.position.x = pointerCurrent.x * 0.34;
    camera.position.y = -pointerCurrent.y * 0.22;
    camera.lookAt(0, 0, -0.35);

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

      discTexture.dispose();
      discSurfaceMap.dispose();
      envRT.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
