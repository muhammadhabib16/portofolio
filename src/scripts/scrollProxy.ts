export type RouteMode = 'home' | 'detail';

export interface ScrollProxyState {
  progress: number;
  velocity: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotXOffset: number;
  rotYOffset: number;
  spinBoost: number;
  occluded: boolean;
}

export function getDefaultScrollState(
  routeMode: RouteMode,
  isDesktop: boolean
): ScrollProxyState {
  if (routeMode === 'detail') {
    if (isDesktop) {
      return {
        progress: 0,
        velocity: 0,
        x: 2.05,
        y: 0.15,
        z: -2.4,
        scale: 0.72,
        rotXOffset: 0,
        rotYOffset: 0.3,
        spinBoost: 0,
        occluded: false,
      };
    }

    return {
      progress: 0,
      velocity: 0,
      x: 0,
      y: 0.55,
      z: -2.2,
      scale: 0.52,
      rotXOffset: 0,
      rotYOffset: 0.2,
      spinBoost: 0,
      occluded: false,
    };
  }

  if (isDesktop) {
    return {
      progress: 0,
      velocity: 0,
      x: 1.72,
      y: 0.08,
      z: 0.0,
      scale: 1.0,
      rotXOffset: 0,
      rotYOffset: 0,
      spinBoost: 0,
      occluded: false,
    };
  }

  return {
    progress: 0,
    velocity: 0,
    x: 0,
    y: 0.72,
    z: -1.45,
    scale: 0.6,
    rotXOffset: 0,
    rotYOffset: 0,
    spinBoost: 0,
    occluded: false,
  };
}

export const scrollState: ScrollProxyState = getDefaultScrollState('home', true);

export function resetScrollState(routeMode: RouteMode, isDesktop: boolean): void {
  const next = getDefaultScrollState(routeMode, isDesktop);
  scrollState.progress = next.progress;
  scrollState.velocity = next.velocity;
  scrollState.x = next.x;
  scrollState.y = next.y;
  scrollState.z = next.z;
  scrollState.scale = next.scale;
  scrollState.rotXOffset = next.rotXOffset;
  scrollState.rotYOffset = next.rotYOffset;
  scrollState.spinBoost = next.spinBoost;
  scrollState.occluded = next.occluded;
}
