export type TvDialKey = 'channel' | 'audio' | 'theme';

export const HERO_TV_FOV_DEG = 38;
export const HERO_TV_CANVAS_BLEED = 1.4;
export const HERO_TV_PERSPECTIVE_RATIO =
  HERO_TV_CANVAS_BLEED / (2 * Math.tan((HERO_TV_FOV_DEG * Math.PI) / 360));

export interface HeroTvState {
  tiltXDeg: number; // CSS rotateX degrees (Three.js applies -tiltXDeg)
  tiltYDeg: number; // CSS rotateY degrees (Three.js applies +tiltYDeg)
  chAngleDeg: number;
  audioAngleDeg: number;
  themeAngleDeg: number;
  chActive: boolean;
  audioActive: boolean;
  themeDark: boolean;
  hoveredDial: TvDialKey | null;
  antennaImpulse: number;
  pressChannel: number;
  pressAudio: number;
  pressTheme: number;
  zoomProgress: number;
  visible: boolean;
}

export const heroTvState: HeroTvState = {
  tiltXDeg: 0,
  tiltYDeg: 0,
  chAngleDeg: 0,
  audioAngleDeg: 0,
  themeAngleDeg: 0,
  chActive: false,
  audioActive: false,
  themeDark: false,
  hoveredDial: null,
  antennaImpulse: 0,
  pressChannel: 0,
  pressAudio: 0,
  pressTheme: 0,
  zoomProgress: 0,
  visible: true,
};

export function resetHeroTvState(): void {
  heroTvState.tiltXDeg = 0;
  heroTvState.tiltYDeg = 0;
  heroTvState.chAngleDeg = 0;
  heroTvState.audioAngleDeg = 0;
  heroTvState.themeAngleDeg = 0;
  heroTvState.chActive = false;
  heroTvState.audioActive = false;
  heroTvState.themeDark = false;
  heroTvState.hoveredDial = null;
  heroTvState.antennaImpulse = 0;
  heroTvState.pressChannel = 0;
  heroTvState.pressAudio = 0;
  heroTvState.pressTheme = 0;
  heroTvState.zoomProgress = 0;
  heroTvState.visible = false;
}
