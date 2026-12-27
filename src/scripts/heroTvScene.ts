import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gsap } from 'gsap';
import { audioReactiveState } from './audioReactive';
import {
  HERO_TV_CANVAS_BLEED,
  HERO_TV_FOV_DEG,
  heroTvState,
} from './heroTvState';

export interface HeroTvSceneController {
  resize: () => void;
  setVisible: (visible: boolean) => void;
  destroy: () => void;
}

interface DialHandle {
  obj: THREE.Object3D;
  baseZ: number;
  baseRotZ: number;
  pipMat: THREE.MeshStandardMaterial | null;
}

const SHELL_W = 11.36;
const SHELL_H = 12.53;
const CANVAS_BLEED = HERO_TV_CANVAS_BLEED;
const FOV_DEG = HERO_TV_FOV_DEG;
const HALF_FOV_TAN = Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2));
const VIEW_H = SHELL_H * CANVAS_BLEED;
const CAMERA_Z = VIEW_H / 2 / HALF_FOV_TAN;

const AP_CX = -1.04;
const AP_CY = -1.0005;
const AP_W = 7.16;
const AP_H = 5.87;
const SQUIRCLE_N = 2.7;
const FALLBACK_FIT_SCALE = 10.5648;
const MODEL_URL = '/models/retro-tv.glb';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function superellipsePoints(
  cx: number,
  cy: number,
  a: number,
  b: number,
  n: number,
  segments = 96
): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
    const y = b * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
    pts.push(new THREE.Vector2(cx + x, cy + y));
  }
  return pts;
}

function squircleShape(grow: number): THREE.Shape {
  return new THREE.Shape(
    superellipsePoints(AP_CX, AP_CY, AP_W / 2 + grow, AP_H / 2 + grow, SQUIRCLE_N)
  );
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj: THREE.Object3D) => {
    if (obj instanceof THREE.Mesh) {
      geos.add(obj.geometry);
      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of matList) {
        mats.add(mat);
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map) textures.add(mat.map);
          if (mat.normalMap) textures.add(mat.normalMap);
          if (mat.roughnessMap) textures.add(mat.roughnessMap);
          if (mat.metalnessMap) textures.add(mat.metalnessMap);
          if (mat.emissiveMap) textures.add(mat.emissiveMap);
        } else if (mat instanceof THREE.MeshBasicMaterial && mat.map) {
          textures.add(mat.map);
        }
      }
    }
  });

  textures.forEach((tex) => tex.dispose());
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

function createEnvDomeTexture(mode: 'day' | 'night'): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    if (mode === 'day') {
      grad.addColorStop(0.0, '#d8e2f8');
      grad.addColorStop(0.24, '#b4c5ec');
      grad.addColorStop(0.41, '#8aa2df');
      grad.addColorStop(0.47, '#151a58');
      grad.addColorStop(0.51, '#212594');
      grad.addColorStop(0.57, '#8aa2df');
      grad.addColorStop(0.76, '#b8c8ee');
      grad.addColorStop(1.0, '#c8d6f4');
    } else {
      grad.addColorStop(0.0, '#0c1124');
      grad.addColorStop(0.28, '#1a2342');
      grad.addColorStop(0.46, '#090d1c');
      grad.addColorStop(0.54, '#141c36');
      grad.addColorStop(0.76, '#1c2648');
      grad.addColorStop(1.0, '#0c1124');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle crisp horizon glint band so chrome curves read cleanly
    const glint = ctx.createLinearGradient(0, height * 0.44, width, height * 0.56);
    if (mode === 'day') {
      glint.addColorStop(0.0, 'rgba(40, 196, 255, 0.25)');
      glint.addColorStop(0.32, 'rgba(255, 255, 255, 0.32)');
      glint.addColorStop(0.68, 'rgba(40, 196, 255, 0.34)');
      glint.addColorStop(1.0, 'rgba(250, 204, 21, 0.2)');
    } else {
      glint.addColorStop(0.0, 'rgba(40, 196, 255, 0.35)');
      glint.addColorStop(0.45, 'rgba(96, 213, 255, 0.28)');
      glint.addColorStop(0.75, 'rgba(250, 204, 21, 0.2)');
      glint.addColorStop(1.0, 'rgba(67, 70, 217, 0.35)');
    }
    ctx.fillStyle = glint;
    ctx.fillRect(0, height * 0.43, width, height * 0.14);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildThemedEnvMap(
  pmrem: THREE.PMREMGenerator,
  mode: 'day' | 'night'
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();

  const domeTex = createEnvDomeTexture(mode);
  const domeGeo = new THREE.SphereGeometry(24, 32, 20);
  const domeMat = new THREE.MeshBasicMaterial({
    map: domeTex,
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const softboxes: readonly {
    pos: readonly [number, number, number];
    size: readonly [number, number];
    color: readonly [number, number, number];
  }[] =
    mode === 'day'
      ? [
          { pos: [0, 15, 7], size: [18, 8], color: [3.2, 3.4, 3.8] },
          { pos: [-16, 2, 7], size: [6, 16], color: [0.55, 0.72, 2.85] },
          { pos: [16, 1, 8], size: [6, 16], color: [0.45, 2.25, 3.2] },
          { pos: [8, 9, 15], size: [7, 4], color: [2.2, 1.85, 0.55] },
          { pos: [0, 10, -16], size: [20, 6], color: [1.8, 2.6, 3.5] },
        ]
      : [
          { pos: [0, 15, 7], size: [18, 8], color: [3.0, 3.15, 3.35] },
          { pos: [-16, 4, 9], size: [7, 14], color: [2.0, 2.15, 2.4] },
          { pos: [-16, -5, -4], size: [3, 14], color: [0.55, 0.72, 2.4] },
          { pos: [16, 1, 6], size: [3.5, 16], color: [0.45, 2.15, 2.75] },
          { pos: [0, 10, -16], size: [20, 6], color: [1.7, 1.9, 2.3] },
        ];

  for (const box of softboxes) {
    const geo = new THREE.PlaneGeometry(box.size[0], box.size[1]);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    mat.color.setRGB(box.color[0], box.color[1], box.color[2]);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(box.pos[0], box.pos[1], box.pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }

  const rt = pmrem.fromScene(envScene, 0.025);
  disposeObjectTree(envScene);
  return rt;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, width, height);

    // Broad soft chassis & tapered CRT rear under-shadow
    ctx.save();
    ctx.translate(width * 0.5, height * 0.5);
    ctx.scale(1.0, 0.46);
    const broad = ctx.createRadialGradient(0, 0, 12, 0, 0, width * 0.46);
    broad.addColorStop(0.0, 'rgba(12, 16, 51, 0.42)');
    broad.addColorStop(0.5, 'rgba(26, 32, 108, 0.22)');
    broad.addColorStop(0.82, 'rgba(43, 45, 168, 0.07)');
    broad.addColorStop(1.0, 'rgba(43, 45, 168, 0)');
    ctx.fillStyle = broad;
    ctx.beginPath();
    ctx.arc(0, 0, width * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Two crisp dark-indigo foot contact shadows mapped to world X = ±3.51 on a 11.6-wide plane
    const drawFoot = (nx: number, ny: number): void => {
      ctx.save();
      ctx.translate(width * nx, height * ny);
      ctx.scale(1.35, 0.68);
      const foot = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
      foot.addColorStop(0.0, 'rgba(8, 11, 38, 0.82)');
      foot.addColorStop(0.45, 'rgba(12, 16, 51, 0.36)');
      foot.addColorStop(1.0, 'rgba(12, 16, 51, 0)');
      ctx.fillStyle = foot;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const footOffset = 3.51 / 11.6;
    drawFoot(0.5 - footOffset, 0.46);
    drawFoot(0.5 + footOffset, 0.46);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function upgradeMaterial(
  source: THREE.Material,
  cache: Map<THREE.Material, THREE.Material>,
  replaced: Set<THREE.Material>
): THREE.Material {
  const cached = cache.get(source);
  if (cached) {
    return cached;
  }

  if (source instanceof THREE.MeshStandardMaterial) {
    const name = source.name;
    if (name === 'Chrome') {
      const upgraded = new THREE.MeshPhysicalMaterial({
        name: 'Chrome',
        color: 0xf4f8ff,
        metalness: 1.0,
        roughness: 0.075,
        clearcoat: 1.0,
        clearcoatRoughness: 0.025,
        iridescence: 0.2,
        iridescenceIOR: 1.36,
        iridescenceThicknessRange: [180, 460],
        envMapIntensity: 1.85,
        side: source.side,
      });
      cache.set(source, upgraded);
      replaced.add(source);
      return upgraded;
    }

    if (name === 'BrushedAluminum') {
      const upgraded = new THREE.MeshPhysicalMaterial({
        name: 'BrushedAluminum',
        color: 0xd4dff2,
        metalness: 0.9,
        roughness: 0.28,
        clearcoat: 0.55,
        clearcoatRoughness: 0.14,
        iridescence: 0.16,
        iridescenceIOR: 1.34,
        iridescenceThicknessRange: [160, 420],
        envMapIntensity: 1.45,
        side: source.side,
      });
      cache.set(source, upgraded);
      replaced.add(source);
      return upgraded;
    }

    if (name === 'DarkPanel') {
      source.color.setHex(0x0e1330);
      source.metalness = 0.38;
      source.roughness = 0.44;
      source.envMapIntensity = 1.15;
    } else if (name === 'Rubber') {
      source.color.setHex(0x11152c);
      source.roughness = 0.78;
      source.envMapIntensity = 0.95;
    } else if (name === 'AccentCream' || name === 'AccentOrange' || name === 'LedGreen') {
      source.envMapIntensity = 1.2;
    }
  }

  cache.set(source, source);
  return source;
}

export function mountHeroTvScene(
  container: HTMLElement,
  onReady?: () => void
): HeroTvSceneController | null {
  let renderer: THREE.WebGLRenderer;
  let envDayRT: THREE.WebGLRenderTarget;
  let envNightRT: THREE.WebGLRenderTarget;
  const scene = new THREE.Scene();

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const pmrem = new THREE.PMREMGenerator(renderer);
    envDayRT = buildThemedEnvMap(pmrem, 'day');
    envNightRT = buildThemedEnvMap(pmrem, 'night');
    scene.environment = heroTvState.themeDark ? envNightRT.texture : envDayRT.texture;
    pmrem.dispose();
  } catch {
    return null;
  }

  let width = Math.max(container.clientWidth, 1);
  let height = Math.max(container.clientHeight, 1);
  renderer.setSize(width, height, false);

  const camera = new THREE.PerspectiveCamera(FOV_DEG, SHELL_W / SHELL_H, 0.5, 120);
  camera.position.set(0, 0, CAMERA_Z);
  camera.lookAt(0, 0, 0);

  const tvGroup = new THREE.Group();
  tvGroup.rotation.order = 'YXZ';
  scene.add(tvGroup);

  // Grounded 3D contact shadow under chassis and feet
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: heroTvState.themeDark ? 0.74 : 0.52,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 5.4), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, -6.02, -1.15);
  shadowPlane.renderOrder = 1;
  tvGroup.add(shadowPlane);

  // Punch a crisp transparent hole behind Bezel_Gasket (-0.211) and ahead of Body_Rear (-0.972)
  const cutoutMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 1,
    depthTest: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.ZeroFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.ZeroFactor,
  });
  const cutout = new THREE.Mesh(new THREE.ShapeGeometry(squircleShape(0.2)), cutoutMat);
  cutout.position.z = -0.22;
  cutout.renderOrder = 10;
  tvGroup.add(cutout);

  // Subtle convex CRT glass specular highlight dome over the opening
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.05,
    roughness: 0.03,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    depthWrite: false,
    envMapIntensity: 1.65,
  });
  const domeGeo = new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  const dome = new THREE.Mesh(domeGeo, glassMat);
  dome.rotation.x = Math.PI / 2;
  dome.scale.set(AP_W / 2, 0.14, AP_H / 2);
  dome.position.set(AP_CX, AP_CY, 0);
  dome.renderOrder = 20;
  tvGroup.add(dome);

  // Sculptural 3D lighting rig: key, fill, dual rear rims, front-side accents, and CRT bounce
  const hemi = new THREE.HemisphereLight(0xf6f9ff, 0x7b93d6, 1.05);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(7, 10, 13);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdbe8ff, 0.95);
  fill.position.set(-9, 3, 10);
  scene.add(fill);
  const rimLeft = new THREE.DirectionalLight(0x56d7ff, 1.9);
  rimLeft.position.set(-12, 7, -11);
  scene.add(rimLeft);
  const rimRight = new THREE.DirectionalLight(0x4346d9, 1.6);
  rimRight.position.set(12, -4, -9);
  scene.add(rimRight);
  const crtBounce = new THREE.PointLight(0x7dd8ff, 22, 16, 1.8);
  crtBounce.position.set(AP_CX, AP_CY, 1.6);
  scene.add(crtBounce);
  const cobalt = new THREE.PointLight(0x3b42e8, 140, 0, 2);
  cobalt.position.set(-10, 4, 10);
  scene.add(cobalt);
  const aqua = new THREE.PointLight(0x28c4ff, 120, 0, 2);
  aqua.position.set(10, -3, 10);
  scene.add(aqua);

  // Runtime state & loaded GLB handles
  let visible = heroTvState.visible;
  let disposed = false;
  let tickerActive = false;
  let currentEnvDark = heroTvState.themeDark;
  let themeMix = heroTvState.themeDark ? 1 : 0;
  let chRot = 0;
  let auRot = 0;
  let thRot = 0;
  let antA = 0;
  let antV = 0;
  let lastTiltY = heroTvState.tiltYDeg;
  let reactiveEnergy = 0;
  let reactiveBass = 0;

  let chDial: DialHandle | null = null;
  let audioDial: DialHandle | null = null;
  let themeDial: DialHandle | null = null;
  let antennaL: THREE.Object3D | null = null;
  let antennaR: THREE.Object3D | null = null;
  let antLBaseZ = 0;
  let antRBaseZ = 0;
  const extraReplacedMaterials = new Set<THREE.Material>();

  const bindDial = (
    root: THREE.Object3D,
    dialName: string,
    pipName: string,
    originalPipMats: Set<THREE.Material>
  ): DialHandle | null => {
    const obj = root.getObjectByName(dialName);
    if (!obj) {
      return null;
    }

    let pipMat: THREE.MeshStandardMaterial | null = null;
    const pipObj = root.getObjectByName(pipName);
    if (pipObj instanceof THREE.Mesh) {
      const mat = pipObj.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        originalPipMats.add(mat);
        const cloned = mat.clone();
        cloned.color.set(0x28c4ff);
        cloned.emissive.set(0x28c4ff);
        cloned.emissiveIntensity = 0.9;
        pipObj.material = cloned;
        pipMat = cloned;
      }
    }

    return {
      obj,
      baseZ: obj.position.z,
      baseRotZ: obj.rotation.z,
      pipMat,
    };
  };

  const render = (): void => {
    renderer.render(scene, camera);
  };

  const loader = new GLTFLoader();
  loader.load(
    MODEL_URL,
    (gltf) => {
      if (disposed) {
        disposeObjectTree(gltf.scene);
        return;
      }

      const modelRoot = gltf.scene;
      const anchor = modelRoot.getObjectByName('ScreenAnchor');
      const fitScale = anchor && anchor.scale.x > 0.01 ? AP_W / anchor.scale.x : FALLBACK_FIT_SCALE;
      modelRoot.scale.setScalar(fitScale);
      modelRoot.position.set(AP_CX, AP_CY, 0);

      const matCache = new Map<THREE.Material, THREE.Material>();
      const replacedMats = new Set<THREE.Material>();

      modelRoot.traverse((obj: THREE.Object3D) => {
        if (!(obj instanceof THREE.Mesh)) {
          return;
        }
        obj.renderOrder = 0;
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => upgradeMaterial(m, matCache, replacedMats));
        } else {
          obj.material = upgradeMaterial(obj.material, matCache, replacedMats);
        }
      });

      const originalPipMats = new Set<THREE.Material>();
      chDial = bindDial(modelRoot, 'Dial_Channel', 'Pip_Channel', originalPipMats);
      audioDial = bindDial(modelRoot, 'Dial_Audio', 'Pip_Audio', originalPipMats);
      themeDial = bindDial(modelRoot, 'Dial_Theme', 'Pip_Theme', originalPipMats);

      // Dispose any original shared materials that are no longer referenced in modelRoot
      const usedMats = new Set<THREE.Material>();
      modelRoot.traverse((obj: THREE.Object3D) => {
        if (obj instanceof THREE.Mesh) {
          const list = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of list) {
            usedMats.add(m);
          }
        }
      });
      replacedMats.forEach((m) => {
        if (!usedMats.has(m)) {
          m.dispose();
        } else {
          extraReplacedMaterials.add(m);
        }
      });
      originalPipMats.forEach((m) => {
        if (!usedMats.has(m)) {
          m.dispose();
        }
      });

      antennaL = modelRoot.getObjectByName('Antenna_L') ?? null;
      antennaR = modelRoot.getObjectByName('Antenna_R') ?? null;
      if (antennaL) {
        antLBaseZ = antennaL.rotation.z;
      }
      if (antennaR) {
        antRBaseZ = antennaR.rotation.z;
      }

      tvGroup.add(modelRoot);
      render();
      onReady?.();
    },
    undefined,
    (err: unknown) => {
      if (import.meta.env.DEV) {
        console.warn(`[HeroTvScene] Failed to load ${MODEL_URL}:`, err);
      }
    }
  );

  const updateDial = (
    handle: DialHandle | null,
    targetDeg: number,
    cur: number,
    press: number,
    active: boolean,
    hovered: boolean,
    alpha: number
  ): number => {
    const next = lerp(cur, -THREE.MathUtils.degToRad(targetDeg), alpha);
    if (!handle) {
      return next;
    }
    handle.obj.rotation.z = handle.baseRotZ + next;
    handle.obj.position.z = handle.baseZ - press * 0.008;
    if (handle.pipMat) {
      const targetColor = active ? 0xfacc15 : 0x28c4ff;
      handle.pipMat.color.setHex(targetColor);
      handle.pipMat.emissive.setHex(targetColor);
      handle.pipMat.emissiveIntensity = lerp(
        handle.pipMat.emissiveIntensity,
        hovered ? 2.6 : active ? 1.8 : 0.9,
        alpha
      );
    }
    return next;
  };

  const hemiDayColor = new THREE.Color(0xf6f9ff);
  const hemiNightColor = new THREE.Color(0x6085d8);
  const groundDayColor = new THREE.Color(0x7b93d6);
  const groundNightColor = new THREE.Color(0x0b1030);

  const onTicker = (_t: number, deltaMs: number): void => {
    if (disposed || !visible || document.hidden) {
      return;
    }

    const dt = Math.min(deltaMs / 1000, 0.05);
    const alpha = 1 - Math.exp(-12 * dt);

    if (currentEnvDark !== heroTvState.themeDark) {
      currentEnvDark = heroTvState.themeDark;
      scene.environment = currentEnvDark ? envNightRT.texture : envDayRT.texture;
    }

    tvGroup.rotation.y = THREE.MathUtils.degToRad(heroTvState.tiltYDeg);
    tvGroup.rotation.x = THREE.MathUtils.degToRad(-heroTvState.tiltXDeg);

    // Subtle specular tracking with tilt so chrome highlights glide across bevels
    const normX = THREE.MathUtils.clamp(heroTvState.tiltYDeg / 15.5, -1, 1);
    const normY = THREE.MathUtils.clamp(heroTvState.tiltXDeg / 9.0, -1, 1);
    cobalt.position.set(-10 + normX * 2.4, 4 + normY * 1.6, 10);
    aqua.position.set(10 - normX * 2.2, -3 - normY * 1.5, 10);

    const hover = heroTvState.hoveredDial;
    chRot = updateDial(chDial, heroTvState.chAngleDeg, chRot, heroTvState.pressChannel, heroTvState.chActive, hover === 'channel', alpha);
    auRot = updateDial(audioDial, heroTvState.audioAngleDeg, auRot, heroTvState.pressAudio, heroTvState.audioActive, hover === 'audio', alpha);
    thRot = updateDial(themeDial, heroTvState.themeAngleDeg, thRot, heroTvState.pressTheme, heroTvState.themeDark, hover === 'theme', alpha);
    heroTvState.pressChannel = Math.max(0, heroTvState.pressChannel - dt * 5);
    heroTvState.pressAudio = Math.max(0, heroTvState.pressAudio - dt * 5);
    heroTvState.pressTheme = Math.max(0, heroTvState.pressTheme - dt * 5);

    if (heroTvState.antennaImpulse !== 0) {
      antV += heroTvState.antennaImpulse * 1.6;
      heroTvState.antennaImpulse = 0;
    }
    const tiltDelta = heroTvState.tiltYDeg - lastTiltY;
    lastTiltY = heroTvState.tiltYDeg;
    antV += tiltDelta * 0.12;
    antV += (-42 * antA - 4.5 * antV) * dt;
    antA += antV * dt;
    antA = THREE.MathUtils.clamp(antA, -0.35, 0.35);
    if (antennaL) {
      antennaL.rotation.z = antLBaseZ + antA;
    }
    if (antennaR) {
      antennaR.rotation.z = antRBaseZ + antA;
    }

    const energyTarget = audioReactiveState.active ? audioReactiveState.energy : 0;
    const bassTarget = audioReactiveState.active ? audioReactiveState.bass : 0;
    reactiveEnergy = lerp(reactiveEnergy, energyTarget, 1 - Math.exp(-9 * dt));
    reactiveBass = lerp(reactiveBass, bassTarget, 1 - Math.exp(-12 * dt));

    themeMix = lerp(themeMix, heroTvState.themeDark ? 1 : 0, 1 - Math.exp(-5 * dt));
    hemi.color.copy(hemiDayColor).lerp(hemiNightColor, themeMix);
    hemi.groundColor.copy(groundDayColor).lerp(groundNightColor, themeMix);
    hemi.intensity = lerp(1.05, 0.52, themeMix);
    key.intensity = lerp(2.05, 1.85, themeMix);
    fill.intensity = lerp(1.05, 0.85, themeMix);
    rimLeft.intensity = lerp(1.5, 1.9, themeMix);
    rimRight.intensity = lerp(1.2, 1.5, themeMix);
    cobalt.intensity = lerp(110, 155, themeMix) + reactiveBass * 22;
    aqua.intensity = lerp(95, 135, themeMix) + reactiveEnergy * 18;

    const bounceBase = lerp(22, 34, themeMix) + (heroTvState.chActive ? 10 : 0);
    crtBounce.intensity = bounceBase + reactiveEnergy * 18 + reactiveBass * 14;
    shadowMat.opacity = lerp(0.52, 0.74, themeMix);

    render();
  };

  const start = (): void => {
    if (!tickerActive && !disposed) {
      tickerActive = true;
      gsap.ticker.add(onTicker);
    }
  };
  const stop = (): void => {
    if (tickerActive) {
      gsap.ticker.remove(onTicker);
      tickerActive = false;
    }
  };

  const handleVisibility = (): void => {
    if (!document.hidden && visible) {
      render();
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  const resize = (): void => {
    if (disposed) {
      return;
    }
    width = Math.max(container.clientWidth, 1);
    height = Math.max(container.clientHeight, 1);
    camera.aspect = SHELL_W / SHELL_H;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height, false);
    render();
  };

  render();
  start();

  return {
    resize,
    setVisible(next: boolean): void {
      visible = next;
      if (next) {
        render();
      }
    },
    destroy(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      stop();
      document.removeEventListener('visibilitychange', handleVisibility);
      disposeObjectTree(scene);
      extraReplacedMaterials.forEach((m) => m.dispose());
      extraReplacedMaterials.clear();
      envDayRT.dispose();
      envNightRT.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
