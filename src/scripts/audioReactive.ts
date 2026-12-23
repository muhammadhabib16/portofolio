export interface AudioReactiveState {
  active: boolean;
  energy: number;
  bass: number;
  bands: [number, number, number];
}

export const audioReactiveState: AudioReactiveState = {
  active: false,
  energy: 0,
  bass: 0,
  bands: [0.28, 0.28, 0.28],
};

export function resetAudioReactiveState(): void {
  audioReactiveState.active = false;
  audioReactiveState.energy = 0;
  audioReactiveState.bass = 0;
  audioReactiveState.bands[0] = 0.28;
  audioReactiveState.bands[1] = 0.28;
  audioReactiveState.bands[2] = 0.28;
}
