export interface HeroLiquidController {
  resize: (width: number, height: number) => void;
  setKeepOutRect: (
    cxNorm: number,
    cyNorm: number,
    halfWNorm: number,
    halfHNorm: number,
  ) => void;
  setPointer: (
    u: number,
    v: number,
    active: boolean,
    blocked: boolean,
  ) => void;
  setParallax: (nx: number, ny: number) => void;
  triggerSplash: (u: number, v: number) => void;
  setScrollFade: (fade: number) => void;
  setThemeDark: (isDark: boolean) => void;
  step: (dt: number, clock: number) => void;
  destroy: () => void;
}

interface ClumpLobe {
  clumpIdx: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  baseOffX: number;
  baseOffY: number;
  orbitR: number;
  orbitFreq: number;
  orbitPhase: number;
  pulseFreq: number;
  pulsePhase: number;
  stiffness: number;
  splashTimer: number;
}

interface ClumpDef {
  anchorU: number;
  anchorY: number;
  parallaxScale: number;
  lobes: {
    r: number;
    offX: number;
    offY: number;
    orbitR: number;
    orbitFreq: number;
    orbitPhase: number;
    pulseFreq: number;
    pulsePhase: number;
    stiffness: number;
  }[];
}

interface RippleSlot {
  x: number;
  y: number;
  radius: number;
  strength: number;
  active: boolean;
}

const CLUMP_LOBE_COUNT = 11;
const CURSOR_LOBE_COUNT = 2;
const TOTAL_LOBE_COUNT = CLUMP_LOBE_COUNT + CURSOR_LOBE_COUNT; // 13
const RIPPLE_COUNT = 3;

const VERT_SOURCE = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SOURCE = `
precision mediump float;

varying vec2 vUv;

uniform float uTime;
uniform float uAspect;
uniform float uDark;
uniform float uFade;

uniform vec4 uLobes[${TOTAL_LOBE_COUNT}];
uniform vec4 uRipples[${RIPPLE_COUNT}];

vec2 warpPos(vec2 p, float t) {
  vec2 w = vec2(
    sin(p.y * 3.1 + t * 0.95) * 0.018 + cos(p.x * 2.4 - t * 0.72) * 0.010,
    cos(p.x * 2.9 - t * 0.88) * 0.018 + sin(p.y * 2.6 + t * 0.68) * 0.010
  );
  for (int i = 0; i < ${RIPPLE_COUNT}; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.002) {
      vec2 diff = p - rp.xy;
      float dist = length(diff);
      float band = dist - rp.z;
      float env = exp(-band * band * 34.0) * rp.w;
      w += (diff / max(dist, 0.001)) * sin(band * 24.0) * env * 0.032;
    }
  }
  return p + w;
}

float evalPotential(vec2 rawP, out vec2 gradF) {
  vec2 p = warpPos(rawP, uTime);
  float f = 0.0;
  gradF = vec2(0.0);

  for (int i = 0; i < ${TOTAL_LOBE_COUNT}; i++) {
    vec4 lb = uLobes[i];
    if (lb.w > 0.001 && lb.z > 0.001) {
      vec2 d = p - lb.xy;
      float invR2 = 1.0 / (lb.z * lb.z);
      float g = lb.w * exp(-dot(d, d) * invR2);
      f += g;
      gradF += (-2.0 * invR2 * g) * d;
    }
  }
  return f;
}

float evalPotentialOnly(vec2 rawP) {
  vec2 p = warpPos(rawP, uTime);
  float f = 0.0;
  for (int i = 0; i < ${TOTAL_LOBE_COUNT}; i++) {
    vec4 lb = uLobes[i];
    if (lb.w > 0.001 && lb.z > 0.001) {
      vec2 d = p - lb.xy;
      float invR2 = 1.0 / (lb.z * lb.z);
      f += lb.w * exp(-dot(d, d) * invR2);
    }
  }
  return f;
}

float rippleRings(vec2 p) {
  float ring = 0.0;
  for (int i = 0; i < ${RIPPLE_COUNT}; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.002) {
      float dist = length(p - rp.xy);
      float band = dist - rp.z;
      float outer = exp(-band * band * 260.0) * rp.w;
      float inner = exp(-(band + 0.075) * (band + 0.075) * 340.0) * rp.w * 0.45;
      ring += outer + inner;
    }
  }
  return clamp(ring, 0.0, 1.15);
}

vec3 sampleChromeEnv(vec3 R, float isDark) {
  float y = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  float band1 = sin(R.x * 3.2 + R.y * 2.1 + uTime * 0.65) * 0.5 + 0.5;
  float band2 = cos(R.x * 2.3 - R.y * 3.4 - uTime * 0.52) * 0.5 + 0.5;
  float softbox = smoothstep(0.62, 0.92, band1) * smoothstep(0.28, 0.96, y);
  float ribbon = smoothstep(0.55, 0.88, band2);
  float horizon = exp(-pow(R.y - 0.05, 2.0) * 12.0);
  float caustic = smoothstep(0.48, 0.9, sin(R.x * 4.4 + R.y * 3.8 - uTime * 0.9) * 0.5 + 0.5);

  vec3 lZenith = vec3(0.96, 0.99, 1.0);
  vec3 lMid = vec3(0.27, 0.37, 0.88);
  vec3 lDeep = vec3(0.10, 0.14, 0.54);
  vec3 lAqua = vec3(0.18, 0.78, 1.0);
  vec3 lightCol = mix(lDeep, lMid, smoothstep(0.06, 0.50, y));
  lightCol = mix(lightCol, lZenith, smoothstep(0.44, 0.88, y));
  lightCol = mix(lightCol, lAqua, ribbon * 0.48 + horizon * 0.28 + caustic * 0.16);
  lightCol += vec3(0.96, 0.99, 1.0) * softbox * 0.56;
  lightCol = mix(lightCol, lDeep, smoothstep(0.30, 0.02, y) * 0.36);

  vec3 dZenith = vec3(0.78, 0.93, 1.0);
  vec3 dMid = vec3(0.22, 0.31, 0.86);
  vec3 dDeep = vec3(0.035, 0.06, 0.22);
  vec3 dAqua = vec3(0.30, 0.88, 1.0);
  vec3 dGold = vec3(0.98, 0.80, 0.12);
  vec3 darkCol = mix(dDeep, dMid, smoothstep(0.08, 0.56, y));
  darkCol = mix(darkCol, dZenith, smoothstep(0.60, 0.96, y));
  darkCol = mix(darkCol, dAqua, ribbon * 0.46 + caustic * 0.22 + horizon * 0.34);
  darkCol += vec3(0.92, 0.97, 1.0) * softbox * 0.62;
  darkCol += dGold * smoothstep(0.84, 0.99, band1 * band2) * 0.16;

  return mix(lightCol, darkCol, isDark);
}

void main() {
  if (uFade <= 0.004) {
    gl_FragColor = vec4(0.0);
    return;
  }

  const float THRESH = 0.52;
  vec2 p = vec2((vUv.x * 2.0 - 1.0) * uAspect, vUv.y * 2.0 - 1.0);
  vec2 gradF;
  float f = evalPotential(p, gradF);
  float rRing = rippleRings(p);

  // Fast early-out far from liquid clumps
  if (f < 0.16) {
    if (rRing > 0.002) {
      vec3 rCol = mix(vec3(0.18, 0.72, 1.0), vec3(0.42, 0.92, 1.0), uDark);
      float rAlpha = rRing * mix(0.24, 0.32, uDark) * uFade;
      gl_FragColor = vec4(rCol * rAlpha, rAlpha);
    } else {
      gl_FragColor = vec4(0.0);
    }
    return;
  }

  // Soft grounded contact shadow just beneath each clump
  float fShadow = evalPotentialOnly(p - vec2(0.016, -0.022));
  float shadowMask = smoothstep(0.24, 0.64, fShadow);
  vec3 shadowCol = mix(vec3(0.07, 0.11, 0.38), vec3(0.02, 0.04, 0.16), uDark);
  float shadowAlpha = shadowMask * mix(0.16, 0.30, uDark);

  vec3 outCol = shadowCol * shadowAlpha;
  float outAlpha = shadowAlpha;

  float approxDist = (f - THRESH) / max(length(gradF), 0.25);
  float cov = smoothstep(-0.008, 0.006, approxDist);

  if (cov > 0.001) {
    float excess = max(f - THRESH, 0.0);
    float domeDepth = clamp(excess / 0.85, 0.0, 1.0);

    // Strictly C-infinity smooth rational dome slope -> zero centerline crease
    float c = 0.36;
    float dhdf = c / ((excess + c) * (excess + c));
    vec2 gradH = gradF * dhdf * 0.26;

    // Gentle ripple slope across clump surface
    vec2 rSlope = vec2(0.0);
    for (int i = 0; i < ${RIPPLE_COUNT}; i++) {
      vec4 rp = uRipples[i];
      if (rp.w > 0.002) {
        vec2 diff = p - rp.xy;
        float dist = length(diff);
        float band = dist - rp.z;
        float env = exp(-band * band * 42.0) * rp.w;
        rSlope += (diff / max(dist, 0.001)) * cos(band * 26.0) * env * 0.38;
      }
    }

    vec3 N = normalize(vec3(-(gradH + rSlope), 1.0));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 R = reflect(-V, N);

    vec3 env = sampleChromeEnv(R, uDark);

    vec3 L1 = normalize(vec3(-0.46, 0.72, 0.66));
    vec3 H1 = normalize(L1 + V);
    float spec1 = pow(max(dot(N, H1), 0.0), 80.0);
    float specSoft = pow(max(dot(N, H1), 0.0), 18.0);

    vec3 L2 = normalize(vec3(0.68, -0.44, 0.58));
    vec3 H2 = normalize(L2 + V);
    float spec2 = pow(max(dot(N, H2), 0.0), 36.0);

    float fresnel = pow(1.0 - max(N.z, 0.0), 2.5);
    vec3 rimTint = mix(vec3(0.28, 0.85, 1.0), vec3(0.32, 0.89, 1.0), uDark);
    vec3 coreTint = mix(vec3(0.80, 0.88, 1.0), vec3(0.09, 0.16, 0.46), uDark);

    vec3 surfCol = mix(env, coreTint, domeDepth * mix(0.22, 0.24, uDark));
    surfCol = mix(surfCol, rimTint, fresnel * mix(0.58, 0.78, uDark));
    surfCol += vec3(1.0) * spec1 * 0.92;
    surfCol += mix(vec3(0.86, 0.95, 1.0), vec3(0.68, 0.93, 1.0), uDark) * specSoft * 0.34;
    surfCol += rimTint * spec2 * 0.38;

    float edgeHighlight = smoothstep(0.028, 0.004, approxDist) * smoothstep(-0.006, 0.004, approxDist);
    surfCol += vec3(0.96, 0.99, 1.0) * edgeHighlight * mix(0.42, 0.35, uDark);

    float surfAlpha = cov * mix(0.78, 0.96, domeDepth);
    outCol = surfCol * surfAlpha + outCol * (1.0 - surfAlpha);
    outAlpha = surfAlpha + outAlpha * (1.0 - surfAlpha);
  }

  if (rRing > 0.002) {
    vec3 rCol = mix(vec3(0.20, 0.78, 1.0), vec3(0.48, 0.94, 1.0), uDark);
    float rAlpha = rRing * mix(0.22, 0.28, uDark) * (1.0 - cov * 0.42);
    outCol = rCol * rAlpha + outCol * (1.0 - rAlpha);
    outAlpha = rAlpha + outAlpha * (1.0 - rAlpha);
  }

  outCol *= uFade;
  outAlpha *= uFade;
  gl_FragColor = vec4(outCol, outAlpha);
}
`;

const CLUMP_DEFS: readonly ClumpDef[] = [
  // Clump 0: Upper-Right plump organic puddle (4 clustered sub-lobes)
  {
    anchorU: 0.76,
    anchorY: 0.42,
    parallaxScale: 1.0,
    lobes: [
      { r: 0.115, offX: 0.0, offY: 0.0, orbitR: 0.045, orbitFreq: 0.55, orbitPhase: 0.2, pulseFreq: 0.95, pulsePhase: 0.0, stiffness: 0.055 },
      { r: 0.094, offX: 0.088, offY: 0.052, orbitR: 0.068, orbitFreq: 0.72, orbitPhase: 1.6, pulseFreq: 1.15, pulsePhase: 1.2, stiffness: 0.048 },
      { r: 0.08, offX: -0.072, offY: -0.068, orbitR: 0.075, orbitFreq: 0.64, orbitPhase: 3.1, pulseFreq: 1.05, pulsePhase: 2.5, stiffness: 0.044 },
      { r: 0.066, offX: 0.055, offY: -0.088, orbitR: 0.082, orbitFreq: 0.86, orbitPhase: 4.4, pulseFreq: 1.25, pulsePhase: 3.7, stiffness: 0.04 },
    ],
  },
  // Clump 1: Lower-Left plump organic puddle (4 clustered sub-lobes)
  {
    anchorU: -0.74,
    anchorY: -0.46,
    parallaxScale: 0.92,
    lobes: [
      { r: 0.118, offX: 0.0, offY: 0.0, orbitR: 0.048, orbitFreq: 0.5, orbitPhase: 0.8, pulseFreq: 0.9, pulsePhase: 0.6, stiffness: 0.055 },
      { r: 0.092, offX: -0.085, offY: 0.048, orbitR: 0.066, orbitFreq: 0.68, orbitPhase: 2.3, pulseFreq: 1.12, pulsePhase: 1.8, stiffness: 0.048 },
      { r: 0.078, offX: 0.078, offY: 0.062, orbitR: 0.074, orbitFreq: 0.78, orbitPhase: 3.9, pulseFreq: 1.02, pulsePhase: 3.0, stiffness: 0.044 },
      { r: 0.064, offX: 0.048, offY: -0.076, orbitR: 0.08, orbitFreq: 0.84, orbitPhase: 5.1, pulseFreq: 1.22, pulsePhase: 4.2, stiffness: 0.04 },
    ],
  },
  // Clump 2: Upper-Left accent puddle (3 clustered sub-lobes)
  {
    anchorU: -0.79,
    anchorY: 0.5,
    parallaxScale: 0.85,
    lobes: [
      { r: 0.094, offX: 0.0, offY: 0.0, orbitR: 0.042, orbitFreq: 0.58, orbitPhase: 1.1, pulseFreq: 1.0, pulsePhase: 1.0, stiffness: 0.054 },
      { r: 0.075, offX: 0.072, offY: -0.048, orbitR: 0.064, orbitFreq: 0.76, orbitPhase: 2.9, pulseFreq: 1.18, pulsePhase: 2.3, stiffness: 0.046 },
      { r: 0.062, offX: -0.058, offY: 0.06, orbitR: 0.068, orbitFreq: 0.88, orbitPhase: 4.6, pulseFreq: 1.28, pulsePhase: 3.9, stiffness: 0.042 },
    ],
  },
];

function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function mountHeroLiquidField(
  canvas: HTMLCanvasElement,
): HeroLiquidController | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) {
    return null;
  }

  const vertShader = compileShader(gl, gl.VERTEX_SHADER, VERT_SOURCE);
  const fragShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SOURCE);
  if (!vertShader || !fragShader) {
    if (vertShader) {
      gl.deleteShader(vertShader);
    }
    if (fragShader) {
      gl.deleteShader(fragShader);
    }
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    return null;
  }

  gl.attachShader(program, vertShader);
  gl.attachShader(program, fragShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    return null;
  }

  const quadBuffer = gl.createBuffer();
  if (!quadBuffer) {
    gl.deleteProgram(program);
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );

  const aPosLoc = gl.getAttribLocation(program, "aPos");
  const uTimeLoc = gl.getUniformLocation(program, "uTime");
  const uAspectLoc = gl.getUniformLocation(program, "uAspect");
  const uDarkLoc = gl.getUniformLocation(program, "uDark");
  const uFadeLoc = gl.getUniformLocation(program, "uFade");
  const uLobesLoc = gl.getUniformLocation(program, "uLobes");
  const uRipplesLoc = gl.getUniformLocation(program, "uRipples");

  const lobeData = new Float32Array(TOTAL_LOBE_COUNT * 4);
  const rippleData = new Float32Array(RIPPLE_COUNT * 4);

  let aspect = 1.6;
  let keepOutCx = 0;
  let keepOutCy = 0;
  let keepOutHalfW = 0.45 * aspect;
  let keepOutHalfH = 0.56;

  let pointerX = 0;
  let pointerY = 0;
  let pointerVx = 0;
  let pointerVy = 0;
  let pointerActive = false;
  let pointerBlocked = false;
  let hasPointerSample = false;

  let cursorHeadX = 0;
  let cursorHeadY = 0;
  let cursorTailX = 0;
  let cursorTailY = 0;
  let cursorAlpha = 0;

  let parallaxNx = 0;
  let parallaxNy = 0;
  let scrollFade = 1;
  let targetDark = 0;
  let currentDark = 0;
  let wasCleared = false;
  let destroyed = false;

  let lastSwipeRippleAt = -10;
  let rippleHead = 0;

  const clumpLobes: ClumpLobe[] = [];
  CLUMP_DEFS.forEach((def, clumpIdx) => {
    const cx = def.anchorU * aspect;
    const cy = def.anchorY;
    for (const spec of def.lobes) {
      clumpLobes.push({
        clumpIdx,
        x: cx + spec.offX,
        y: cy + spec.offY,
        vx: 0,
        vy: 0,
        r: spec.r,
        baseOffX: spec.offX,
        baseOffY: spec.offY,
        orbitR: spec.orbitR,
        orbitFreq: spec.orbitFreq,
        orbitPhase: spec.orbitPhase,
        pulseFreq: spec.pulseFreq,
        pulsePhase: spec.pulsePhase,
        stiffness: spec.stiffness,
        splashTimer: 0,
      });
    }
  });

  const ripples: RippleSlot[] = Array.from({ length: RIPPLE_COUNT }, () => ({
    x: 0,
    y: 0,
    radius: 0,
    strength: 0,
    active: false,
  }));

  const toWorld = (u: number, v: number): { x: number; y: number } => ({
    x: (u * 2 - 1) * aspect,
    y: 1 - v * 2,
  });

  const pushRipple = (x: number, y: number, strength: number): void => {
    const slot = ripples[rippleHead];
    slot.x = x;
    slot.y = y;
    slot.radius = 0.03;
    slot.strength = strength;
    slot.active = true;
    rippleHead = (rippleHead + 1) % RIPPLE_COUNT;
  };

  const resize = (width: number, height: number): void => {
    if (destroyed) {
      return;
    }
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    aspect = w / h;
    const dpr = Math.min(window.devicePixelRatio || 1, w > 1500 ? 0.9 : 1.0);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      gl.viewport(0, 0, targetW, targetH);
    }
  };

  const setKeepOutRect = (
    cxNorm: number,
    cyNorm: number,
    halfWNorm: number,
    halfHNorm: number,
  ): void => {
    const center = toWorld(cxNorm, cyNorm);
    keepOutCx = center.x;
    keepOutCy = center.y;
    keepOutHalfW = Math.max(0.08, halfWNorm * 2 * aspect);
    keepOutHalfH = Math.max(0.08, halfHNorm * 2);
  };

  const setPointer = (
    u: number,
    v: number,
    active: boolean,
    blocked: boolean,
  ): void => {
    const mapped = toWorld(clamp(u, 0, 1), clamp(v, 0, 1));
    if (active && hasPointerSample) {
      pointerVx = clamp(mapped.x - pointerX, -0.22, 0.22);
      pointerVy = clamp(mapped.y - pointerY, -0.22, 0.22);
    } else if (active) {
      pointerVx = 0;
      pointerVy = 0;
      cursorHeadX = mapped.x;
      cursorHeadY = mapped.y;
      cursorTailX = mapped.x;
      cursorTailY = mapped.y;
    }
    pointerX = mapped.x;
    pointerY = mapped.y;
    pointerActive = active;
    pointerBlocked = blocked;
    hasPointerSample = active;
  };

  const setParallax = (nx: number, ny: number): void => {
    parallaxNx = clamp(nx, -1, 1);
    parallaxNy = clamp(ny, -1, 1);
  };

  const triggerSplash = (u: number, v: number): void => {
    if (destroyed) {
      return;
    }
    const p = toWorld(clamp(u, 0, 1), clamp(v, 0, 1));
    pushRipple(p.x, p.y, 1.0);

    for (const lb of clumpLobes) {
      const dx = lb.x - p.x;
      const dy = lb.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < 1.45) {
        const power = (1 - dist / 1.45) * 0.075;
        const swirl = (lb.orbitPhase % 2 === 0 ? 1 : -1) * 0.28;
        const nx = dx / dist;
        const ny = dy / dist;
        lb.vx += (nx - ny * swirl) * power;
        lb.vy += (ny + nx * swirl) * power;
        lb.splashTimer = 0.7;
      }
    }
  };

  const setScrollFade = (fade: number): void => {
    scrollFade = clamp(fade, 0, 1);
  };

  const setThemeDark = (isDark: boolean): void => {
    targetDark = isDark ? 1 : 0;
  };

  const step = (dt: number, clock: number): void => {
    if (destroyed) {
      return;
    }

    if (scrollFade <= 0.005) {
      if (!wasCleared) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        wasCleared = true;
      }
      return;
    }
    wasCleared = false;

    const clampedDt = clamp(dt, 0.35, 2.0);
    currentDark +=
      (targetDark - currentDark) * (1 - Math.pow(1 - 0.14, clampedDt));

    const interactActive = pointerActive && !pointerBlocked && scrollFade > 0.12;
    const pointerSpeed = Math.hypot(pointerVx, pointerVy);
    if (
      interactActive &&
      pointerSpeed > 0.09 &&
      clock - lastSwipeRippleAt > 0.28
    ) {
      lastSwipeRippleAt = clock;
      pushRipple(pointerX, pointerY, clamp(pointerSpeed * 3.4, 0.28, 0.65));
    }

    const pxOff = -parallaxNx * 0.05;
    const pyOff = parallaxNy * 0.036;
    const damp = Math.pow(0.84, clampedDt);

    // Precompute clump centroids for elastic cohesion so puddles stay plump
    const centroidX = [0, 0, 0];
    const centroidY = [0, 0, 0];
    const counts = [0, 0, 0];
    for (const lb of clumpLobes) {
      centroidX[lb.clumpIdx] += lb.x;
      centroidY[lb.clumpIdx] += lb.y;
      counts[lb.clumpIdx] += 1;
    }
    for (let c = 0; c < CLUMP_DEFS.length; c += 1) {
      if (counts[c] > 0) {
        centroidX[c] /= counts[c];
        centroidY[c] /= counts[c];
      }
    }

    for (let i = 0; i < clumpLobes.length; i += 1) {
      const lb = clumpLobes[i];
      const def = CLUMP_DEFS[lb.clumpIdx];
      const centerX = def.anchorU * aspect + pxOff * def.parallaxScale;
      const centerY = def.anchorY + pyOff * def.parallaxScale;

      const angle = clock * lb.orbitFreq + lb.orbitPhase;
      const targetX =
        centerX + lb.baseOffX + Math.cos(angle) * lb.orbitR;
      const targetY =
        centerY +
        lb.baseOffY +
        Math.sin(angle * 1.18 + lb.clumpIdx * 0.7) * lb.orbitR * 0.88;

      if (lb.splashTimer > 0) {
        lb.splashTimer = Math.max(0, lb.splashTimer - clampedDt * 0.024);
      }
      const stiff = lb.splashTimer > 0 ? lb.stiffness * 0.55 : lb.stiffness;
      let fx = (targetX - lb.x) * stiff;
      let fy = (targetY - lb.y) * stiff;

      // Elastic cohesion toward clump center so lobes ooze back together cleanly
      fx += (centroidX[lb.clumpIdx] - lb.x) * 0.008;
      fy += (centroidY[lb.clumpIdx] - lb.y) * 0.008;

      // Interactive pointer surface-tension pull, fluid drag & elastic squish
      if (interactActive) {
        const dx = pointerX - lb.x;
        const dy = pointerY - lb.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.004 && dist < 0.64) {
          const nx = dx / dist;
          const ny = dy / dist;
          if (dist < 0.22) {
            const squish = (1 - dist / 0.22) * 0.017;
            fx += -nx * squish - ny * squish * 0.45 + pointerVx * 0.14;
            fy += -ny * squish + nx * squish * 0.45 + pointerVy * 0.14;
          } else {
            const pull = (1 - (dist - 0.22) / 0.42) * 0.013;
            fx += nx * pull + pointerVx * (1 - dist / 0.64) * 0.12;
            fy += ny * pull + pointerVy * (1 - dist / 0.64) * 0.12;
          }
        }
      }

      // Gentle keep-out push from the central 3D TV shell
      const rx = lb.x - keepOutCx;
      const ry = lb.y - keepOutCy;
      const ex = Math.abs(rx) / keepOutHalfW;
      const ey = Math.abs(ry) / keepOutHalfH;
      if (ex < 1.0 && ey < 1.0) {
        const pushX = 1.0 - ex;
        const pushY = 1.0 - ey;
        if (pushX < pushY) {
          fx += (rx >= 0 ? 1 : -1) * (0.01 + pushX * 0.03);
        } else {
          fy += (ry >= 0 ? 1 : -1) * (0.01 + pushY * 0.03);
        }
      }

      lb.vx = (lb.vx + fx * clampedDt) * damp;
      lb.vy = (lb.vy + fy * clampedDt) * damp;
      lb.x += lb.vx * clampedDt;
      lb.y += lb.vy * clampedDt;

      const pulse = 1 + Math.sin(clock * lb.pulseFreq + lb.pulsePhase) * 0.08;
      const o = i * 4;
      lobeData[o] = lb.x;
      lobeData[o + 1] = lb.y;
      lobeData[o + 2] = lb.r * pulse;
      lobeData[o + 3] = 1.0;
    }

    // Coupled interactive cursor droplet (2 smooth lobes -> naturally bridges into clumps)
    const targetAlpha = interactActive ? 1.0 : 0.0;
    cursorAlpha +=
      (targetAlpha - cursorAlpha) * (1 - Math.pow(1 - 0.14, clampedDt));

    const headLerp = 1 - Math.pow(1 - 0.28, clampedDt);
    const tailLerp = 1 - Math.pow(1 - 0.16, clampedDt);
    cursorHeadX += (pointerX - cursorHeadX) * headLerp;
    cursorHeadY += (pointerY - cursorHeadY) * headLerp;
    cursorTailX += (cursorHeadX - cursorTailX) * tailLerp;
    cursorTailY += (cursorHeadY - cursorTailY) * tailLerp;

    const headIdx = CLUMP_LOBE_COUNT * 4;
    const tailIdx = (CLUMP_LOBE_COUNT + 1) * 4;
    const cursorPulse = 1 + Math.sin(clock * 2.1) * 0.06;
    lobeData[headIdx] = cursorHeadX;
    lobeData[headIdx + 1] = cursorHeadY;
    lobeData[headIdx + 2] = 0.064 * cursorPulse;
    lobeData[headIdx + 3] = cursorAlpha * 0.92;

    lobeData[tailIdx] = cursorTailX;
    lobeData[tailIdx + 1] = cursorTailY;
    lobeData[tailIdx + 2] = 0.044;
    lobeData[tailIdx + 3] = cursorAlpha * 0.72;

    // Advance ripples
    for (let i = 0; i < RIPPLE_COUNT; i += 1) {
      const rp = ripples[i];
      if (!rp.active) {
        rippleData[i * 4 + 3] = 0;
        continue;
      }
      rp.radius += clampedDt * 0.025;
      rp.strength *= Math.pow(0.955, clampedDt);
      if (rp.strength < 0.008 || rp.radius > 2.2) {
        rp.active = false;
        rp.strength = 0;
      }
      rippleData[i * 4] = rp.x;
      rippleData[i * 4 + 1] = rp.y;
      rippleData[i * 4 + 2] = rp.radius;
      rippleData[i * 4 + 3] = rp.strength;
    }

    const pDecay = Math.pow(0.72, clampedDt);
    pointerVx *= pDecay;
    pointerVy *= pDecay;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.uniform1f(uTimeLoc, clock);
    gl.uniform1f(uAspectLoc, aspect);
    gl.uniform1f(uDarkLoc, currentDark);
    gl.uniform1f(uFadeLoc, scrollFade);
    gl.uniform4fv(uLobesLoc, lobeData);
    gl.uniform4fv(uRipplesLoc, rippleData);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const destroy = (): void => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    gl.deleteBuffer(quadBuffer);
    gl.deleteProgram(program);
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
  };

  return {
    resize,
    setKeepOutRect,
    setPointer,
    setParallax,
    triggerSplash,
    setScrollFade,
    setThemeDark,
    step,
    destroy,
  };
}
