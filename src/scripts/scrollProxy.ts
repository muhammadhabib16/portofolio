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
  discOpacity: number;
  knightOpacity: number;
  knightX: number;
  knightY: number;
  knightZ: number;
  knightScale: number;
  knightRotY: number;
  knightHop: number;
  knightBoardBlend: number;
  knightBoardCol: number;
  knightBoardRow: number;
  knightBoardHop: number;
  knightBoardFacing: number;
  chessActiveCol: number;
  chessActiveRow: number;
  chessCheckmate: boolean;
  chessTrailCols: number[];
  chessTrailRows: number[];
  chessVersion: number;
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
        x: 3.1,
        y: 0.95,
        z: -0.6,
        scale: 0.78,
        rotXOffset: 0,
        rotYOffset: 0.3,
        spinBoost: 0,
        discOpacity: 1,
        knightOpacity: 0,
        knightX: 3.05,
        knightY: -0.8,
        knightZ: -0.45,
        knightScale: 0.92,
        knightRotY: -0.65,
        knightHop: 0,
        knightBoardBlend: 0,
        knightBoardCol: 1,
        knightBoardRow: 3,
        knightBoardHop: 0,
        knightBoardFacing: 0.38,
        chessActiveCol: 1,
        chessActiveRow: 3,
        chessCheckmate: false,
        chessTrailCols: [1],
        chessTrailRows: [3],
        chessVersion: 0,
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
      discOpacity: 1,
      knightOpacity: 0,
      knightX: 0.7,
      knightY: -0.4,
      knightZ: -1.1,
      knightScale: 0.56,
      knightRotY: -0.65,
      knightHop: 0,
      knightBoardBlend: 0,
      knightBoardCol: 1,
      knightBoardRow: 3,
      knightBoardHop: 0,
      knightBoardFacing: 0.38,
      chessActiveCol: 1,
      chessActiveRow: 3,
      chessCheckmate: false,
      chessTrailCols: [1],
      chessTrailRows: [3],
      chessVersion: 0,
      occluded: false,
    };
  }

  if (isDesktop) {
    return {
      progress: 0,
      velocity: 0,
      x: 2.95,
      y: 1.15,
      z: -0.35,
      scale: 0.88,
      rotXOffset: 0.04,
      rotYOffset: -0.25,
      spinBoost: 0,
      discOpacity: 1,
      knightOpacity: 0,
      knightX: 4.15,
      knightY: 0.12,
      knightZ: -0.5,
      knightScale: 0.8,
      knightRotY: -0.65,
      knightHop: 0,
      knightBoardBlend: 0,
      knightBoardCol: 1,
      knightBoardRow: 3,
      knightBoardHop: 0,
      knightBoardFacing: 0.38,
      chessActiveCol: 1,
      chessActiveRow: 3,
      chessCheckmate: false,
      chessTrailCols: [1],
      chessTrailRows: [3],
      chessVersion: 0,
      occluded: false,
    };
  }

  return {
    progress: 0,
    velocity: 0,
    x: 0.75,
    y: 1.25,
    z: -1.1,
    scale: 0.56,
    rotXOffset: 0,
    rotYOffset: 0,
    spinBoost: 0,
    discOpacity: 1,
    knightOpacity: 0,
    knightX: 1.05,
    knightY: 0.72,
    knightZ: -1.15,
    knightScale: 0.48,
    knightRotY: -0.65,
    knightHop: 0,
    knightBoardBlend: 0,
    knightBoardCol: 1,
    knightBoardRow: 3,
    knightBoardHop: 0,
    knightBoardFacing: 0.38,
    chessActiveCol: 1,
    chessActiveRow: 3,
    chessCheckmate: false,
    chessTrailCols: [1],
    chessTrailRows: [3],
    chessVersion: 0,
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
  scrollState.discOpacity = next.discOpacity;
  scrollState.knightOpacity = next.knightOpacity;
  scrollState.knightX = next.knightX;
  scrollState.knightY = next.knightY;
  scrollState.knightZ = next.knightZ;
  scrollState.knightScale = next.knightScale;
  scrollState.knightRotY = next.knightRotY;
  scrollState.knightHop = next.knightHop;
  scrollState.knightBoardBlend = next.knightBoardBlend;
  scrollState.knightBoardCol = next.knightBoardCol;
  scrollState.knightBoardRow = next.knightBoardRow;
  scrollState.knightBoardHop = next.knightBoardHop;
  scrollState.knightBoardFacing = next.knightBoardFacing;
  scrollState.chessActiveCol = next.chessActiveCol;
  scrollState.chessActiveRow = next.chessActiveRow;
  scrollState.chessCheckmate = next.chessCheckmate;
  scrollState.chessTrailCols = [...next.chessTrailCols];
  scrollState.chessTrailRows = [...next.chessTrailRows];
  scrollState.chessVersion = next.chessVersion;
  scrollState.occluded = next.occluded;
}
