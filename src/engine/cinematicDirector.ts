import * as THREE from 'three';
import { BAR_INTERVAL, SceneId, SongState, easeInOutCubic } from './songMap';

export type CameraMode = 'sequence' | 'one-take';

export interface CameraShot {
  startBar: number;
  endBar: number;
  focalMm: number;
  focalMmB?: number;
  posA: [number, number, number];
  posB: [number, number, number];
  lookA: [number, number, number];
  lookB: [number, number, number];
  orbitDeg?: [number, number];
  orbitCenter?: [number, number, number];
  focusDistA?: number;
  focusDistB?: number;
  aperture: number;
  handheld?: 'subtle' | 'mk-ultra';
}

export interface EvaluatedLens {
  fovDeg: number;
  focusDistance: number;
  aperture: number;
  exposureBoost: number;
}

export function focalMmToFovDeg(mm: number): number {
  const sensorH = 24.0;
  return THREE.MathUtils.radToDeg(2 * Math.atan(sensorH / (2 * mm)));
}

const SCENE_SEQUENCES: Record<SceneId, CameraShot[]> = {
  // 1. THE EYE ROOM — wide dominates, energetic 4-8s tracking, orbital 1:18 reveal
  1: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 30, posA: [0, 1.38, 7.6], posB: [0.4, 1.44, 6.4], lookA: [0, 2.25, -1.5], lookB: [0, 2.35, -1.5], aperture: 0 },
    { startBar: 4, endBar: 8, focalMm: 32, posA: [-2.4, 1.42, 6.4], posB: [2.2, 1.48, 6.2], lookA: [0, 2.1, -1.0], lookB: [0, 2.2, -1.0], aperture: 0 },
    { startBar: 8, endBar: 13, focalMm: 35, focalMmB: 44, posA: [-1.8, 0.72, 4.9], posB: [0.4, 1.15, 4.1], lookA: [0, 2.2, -1.4], lookB: [0, 2.4, -1.4], aperture: 0.15 },
    { startBar: 13, endBar: 18, focalMm: 28, focalMmB: 35, posA: [2.8, 1.5, 5.8], posB: [-1.8, 1.5, 5.2], lookA: [0, 1.85, 0.2], lookB: [0, 1.85, 0.2], aperture: 0 },
    { startBar: 18, endBar: 23, focalMm: 45, focalMmB: 58, posA: [1.1, 1.52, 4.2], posB: [-0.6, 1.56, 3.3], lookA: [0, 1.55, 0.4], lookB: [0, 1.58, 0.4], aperture: 0.22 },
    { startBar: 23, endBar: 27, focalMm: 26, posA: [-3.2, 2.5, 5.2], posB: [2.8, 2.2, 4.9], lookA: [0, 2.0, -0.5], lookB: [0, 2.1, -0.5], aperture: 0 },
    { startBar: 27, endBar: 30, focalMm: 65, focalMmB: 85, posA: [0.85, 2.55, 2.6], posB: [0.35, 2.75, 2.0], lookA: [0, 2.85, -1.65], lookB: [0, 2.85, -1.65], aperture: 0.48 },
    { startBar: 30, endBar: 32, focalMm: 28, focalMmB: 35, posA: [-2.6, 0.68, 4.4], posB: [2.4, 0.85, 3.8], lookA: [0, 2.1, -0.8], lookB: [0, 2.3, -0.8], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 38, posA: [0, 1.65, 4.2], posB: [0, 1.68, 3.6], lookA: [0, 1.8, -0.5], lookB: [0, 1.8, -0.5], orbitDeg: [-95, 95], orbitCenter: [0, 0, 0.6], aperture: 0.12 },
    { startBar: 35, endBar: 43, focalMm: 32, posA: [-2.4, 2.35, 5.8], posB: [2.1, 1.9, 5.4], lookA: [0, 2.1, -1.2], lookB: [0, 2.0, -1.2], aperture: 0.1 },
    { startBar: 43, endBar: 52, focalMm: 26, focalMmB: 34, posA: [2.6, 1.35, 6.2], posB: [-2.2, 1.5, 5.8], lookA: [0, 2.0, -1.2], lookB: [0, 2.1, -1.2], aperture: 0 },
    { startBar: 52, endBar: 61, focalMm: 78, focalMmB: 92, posA: [-0.28, 1.66, 2.45], posB: [0.18, 1.64, 2.05], lookA: [0, 1.62, 1.2], lookB: [0, 1.62, 1.2], aperture: 0.58 },
    { startBar: 61, endBar: 72, focalMm: 34, posA: [1.6, 1.48, 5.2], posB: [-1.4, 1.52, 4.8], lookA: [0, 2.2, -1.4], lookB: [0, 2.3, -1.4], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 45, focalMmB: 32, posA: [1.1, 1.45, 4.1], posB: [-0.8, 1.5, 4.8], lookA: [0, 2.1, -1.4], lookB: [0, 2.2, -1.4], aperture: 0.1 },
    { startBar: 79, endBar: 84, focalMm: 24, focalMmB: 28, posA: [-1.4, 1.42, 7.0], posB: [1.2, 1.42, 6.4], lookA: [0, 2.4, -1.65], lookB: [0, 2.4, -1.65], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 72, focalMmB: 92, posA: [0, 2.55, 3.1], posB: [0, 2.82, 1.75], lookA: [0, 2.85, -1.65], lookB: [0, 2.85, -1.65], aperture: 0.35 },
  ],

  // 2. POSSESSED LEVITATION — wide bedroom framing (clamped near capture point only when SPZ loaded)
  2: [
    { startBar: 0, endBar: 8, focalMm: 26, focalMmB: 30, posA: [-1.15, 1.55, 3.65], posB: [0.95, 1.55, 3.35], lookA: [0, 0.95, -0.35], lookB: [0, 0.95, -0.35], aperture: 0 },
    { startBar: 8, endBar: 18, focalMm: 28, posA: [1.35, 1.48, 3.45], posB: [-1.15, 1.5, 3.25], lookA: [0, 0.95, -0.35], lookB: [0, 0.98, -0.35], aperture: 0 },
    { startBar: 18, endBar: 24, focalMm: 34, focalMmB: 42, posA: [1.45, 1.42, 3.05], posB: [0.85, 1.48, 2.75], lookA: [0, 1.05, -0.35], lookB: [0, 1.15, -0.35], aperture: 0.1 },
    { startBar: 24, endBar: 30, focalMm: 30, posA: [-1.4, 1.55, 3.25], posB: [1.1, 1.58, 3.1], lookA: [0, 1.12, -0.35], lookB: [0, 1.24, -0.35], aperture: 0 },
    { startBar: 30, endBar: 32, focalMm: 26, posA: [1.45, 1.45, 3.55], posB: [0.45, 1.55, 3.35], lookA: [0, 1.32, -0.35], lookB: [0, 1.48, -0.35], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 26, posA: [-1.1, 1.56, 3.65], posB: [1.1, 1.58, 3.55], lookA: [0, 1.38, -0.35], lookB: [0, 1.42, -0.35], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 28, posA: [-1.35, 1.58, 3.45], posB: [1.2, 1.54, 3.25], lookA: [0, 1.12, -0.35], lookB: [0, 1.08, -0.35], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 62, focalMmB: 76, posA: [-0.45, 1.44, 1.85], posB: [0.24, 1.46, 1.65], lookA: [0, 1.18, -0.52], lookB: [0, 1.2, -0.52], aperture: 0.45 },
    { startBar: 63, endBar: 72, focalMm: 30, posA: [1.25, 1.52, 3.45], posB: [-1.05, 1.54, 3.25], lookA: [0, 1.05, -0.35], lookB: [0, 1.05, -0.35], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 28, posA: [1.35, 1.52, 3.55], posB: [-0.85, 1.56, 3.35], lookA: [0, 1.15, -0.35], lookB: [0, 1.22, -0.35], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 26, posA: [-1.25, 1.54, 3.75], posB: [1.05, 1.54, 3.55], lookA: [0, 1.12, -0.35], lookB: [0, 1.12, -0.35], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 30, posA: [0.65, 1.45, 3.35], posB: [0.35, 1.45, 3.25], lookA: [0, 0.92, -0.35], lookB: [0, 0.92, -0.35], aperture: 0 },
  ],

  // 3. THE CLONE ROOM — sharp corridor sweeps + 180 orbit at 1:18
  3: [
    { startBar: 0, endBar: 6, focalMm: 24, focalMmB: 30, posA: [-1.4, 1.52, 5.2], posB: [1.2, 1.52, 4.4], lookA: [0, 1.38, -2.5], lookB: [0, 1.4, -2.5], aperture: 0 },
    { startBar: 6, endBar: 12, focalMm: 28, focalMmB: 36, posA: [1.5, 1.48, 4.8], posB: [-0.8, 1.54, 3.9], lookA: [0, 1.42, -2.2], lookB: [0, 1.44, -2.2], aperture: 0 },
    { startBar: 12, endBar: 18, focalMm: 35, posA: [-1.3, 1.62, 4.2], posB: [1.1, 1.55, 3.6], lookA: [0, 1.44, -2.0], lookB: [0, 1.46, -2.0], aperture: 0.1 },
    { startBar: 18, endBar: 24, focalMm: 42, focalMmB: 54, posA: [1.2, 1.56, 3.4], posB: [-0.5, 1.58, 2.6], lookA: [0, 1.48, -1.2], lookB: [0, 1.5, -1.2], aperture: 0.15 },
    { startBar: 24, endBar: 30, focalMm: 28, posA: [-2.1, 2.1, 4.4], posB: [1.8, 1.65, 3.8], lookA: [0, 1.4, -1.8], lookB: [0, 1.42, -1.8], aperture: 0 },
    { startBar: 30, endBar: 32, focalMm: 32, posA: [0, 1.54, 3.8], posB: [0, 1.58, 2.8], lookA: [0, 1.5, -1.5], lookB: [0, 1.54, -1.5], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 35, posA: [0, 1.56, 3.4], posB: [0, 1.58, 3.1], lookA: [0, 1.45, -1.5], lookB: [0, 1.45, -1.5], orbitDeg: [-85, 85], orbitCenter: [0, 0, -1.5], aperture: 0 },
    { startBar: 35, endBar: 44, focalMm: 34, posA: [1.6, 1.78, 4.0], posB: [-1.4, 1.65, 4.2], lookA: [0, 1.42, -2.5], lookB: [0, 1.42, -2.5], aperture: 0 },
    { startBar: 44, endBar: 52, focalMm: 28, focalMmB: 36, posA: [-1.4, 1.45, 4.6], posB: [1.1, 1.48, 4.2], lookA: [0, 1.4, -2.2], lookB: [0, 1.4, -2.2], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 78, focalMmB: 92, posA: [-0.28, 1.61, 1.58], posB: [0.14, 1.62, 1.32], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.62 },
    { startBar: 63, endBar: 72, focalMm: 34, posA: [1.4, 1.54, 4.4], posB: [-1.1, 1.54, 4.0], lookA: [0, 1.44, -2.0], lookB: [0, 1.44, -2.0], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 38, focalMmB: 28, posA: [0.65, 1.52, 3.1], posB: [-0.45, 1.52, 4.4], lookA: [0, 1.46, -2.2], lookB: [0, 1.46, -2.2], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, focalMmB: 28, posA: [-1.2, 1.52, 4.6], posB: [1.0, 1.52, 4.1], lookA: [0, 1.42, -2.5], lookB: [0, 1.42, -2.5], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 68, focalMmB: 85, posA: [-0.12, 1.61, 1.72], posB: [-0.04, 1.61, 1.52], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.35 },
  ],

  // 4. THE AUTOPSY — wide clinical coverage + crisp 360 orbit at 1:18
  4: [
    { startBar: 0, endBar: 6, focalMm: 24, focalMmB: 30, posA: [-1.8, 1.85, 4.6], posB: [1.4, 1.8, 4.2], lookA: [0, 1.05, 0], lookB: [0, 1.05, 0], aperture: 0 },
    { startBar: 6, endBar: 12, focalMm: 32, posA: [1.9, 1.72, 3.8], posB: [-1.4, 1.68, 3.6], lookA: [0, 1.05, -0.3], lookB: [0, 1.05, -0.3], aperture: 0 },
    { startBar: 12, endBar: 18, focalMm: 38, focalMmB: 48, posA: [-1.7, 1.58, 3.1], posB: [0.4, 1.58, 2.7], lookA: [0, 1.05, 0], lookB: [0, 1.08, 0], aperture: 0.1 },
    { startBar: 18, endBar: 24, focalMm: 35, posA: [2.1, 1.52, 2.8], posB: [1.5, 1.48, 2.3], lookA: [0, 1.15, 0], lookB: [-0.1, 1.2, 0], aperture: 0.12 },
    { startBar: 24, endBar: 30, focalMm: 28, focalMmB: 36, posA: [-1.5, 2.35, 3.2], posB: [1.4, 2.15, 2.9], lookA: [0, 1.0, 0], lookB: [0, 1.05, 0], aperture: 0 },
    { startBar: 30, endBar: 32, focalMm: 30, posA: [-0.2, 3.25, 0.95], posB: [0.2, 3.05, 0.65], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 34, posA: [0, 1.85, 3.4], posB: [0, 1.75, 3.2], lookA: [0, 1.05, 0], lookB: [0, 1.05, 0], orbitDeg: [0, 360], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 32, posA: [1.8, 1.65, 3.9], posB: [-1.6, 1.6, 3.7], lookA: [0, 1.15, -0.4], lookB: [0, 1.15, -0.4], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 80, focalMmB: 96, posA: [-0.72, 1.48, 1.35], posB: [-0.55, 1.42, 1.15], lookA: [-0.62, 1.02, 0], lookB: [-0.62, 1.02, 0], aperture: 0.6 },
    { startBar: 63, endBar: 72, focalMm: 34, posA: [1.5, 1.62, 3.6], posB: [-1.3, 1.62, 3.5], lookA: [0, 1.08, -0.2], lookB: [0, 1.08, -0.2], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 36, posA: [0.65, 1.78, 3.4], posB: [-0.45, 1.78, 3.8], lookA: [0, 1.05, 0], lookB: [0, 1.05, 0], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, posA: [-1.1, 1.82, 4.4], posB: [0.9, 1.8, 4.0], lookA: [0, 1.05, 0], lookB: [0, 1.05, 0], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 38, posA: [0.25, 1.55, 3.1], posB: [0.15, 1.55, 2.95], lookA: [0, 0.95, 0], lookB: [0, 0.95, 0], aperture: 0.1 },
  ],

  // 5. THE FUNERAL — grand wide chapel dolly + 360 orbit at 1:18 around floating body
  5: [
    { startBar: 0, endBar: 6, focalMm: 24, focalMmB: 30, posA: [-1.8, 1.38, 6.2], posB: [1.4, 1.38, 5.4], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0 },
    { startBar: 6, endBar: 12, focalMm: 30, posA: [2.2, 1.42, 4.8], posB: [-1.8, 1.42, 4.4], lookA: [0, 0.95, 0], lookB: [0, 0.95, 0], aperture: 0 },
    { startBar: 12, endBar: 18, focalMm: 38, focalMmB: 48, posA: [-2.1, 1.38, 3.5], posB: [-0.8, 1.4, 2.9], lookA: [0, 0.85, 0], lookB: [0, 0.85, 0], aperture: 0.1 },
    { startBar: 18, endBar: 24, focalMm: 34, posA: [2.2, 1.25, 3.4], posB: [-1.4, 1.25, 3.1], lookA: [0, 0.72, 0], lookB: [0, 0.82, 0], aperture: 0.12 },
    { startBar: 24, endBar: 30, focalMm: 32, focalMmB: 42, posA: [2.1, 1.32, 3.2], posB: [1.2, 1.48, 2.7], lookA: [0, 1.15, 0], lookB: [0, 1.3, 0], aperture: 0.1 },
    { startBar: 30, endBar: 32, focalMm: 28, posA: [-1.6, 0.78, 4.1], posB: [1.4, 0.85, 3.6], lookA: [0, 1.35, 0], lookB: [0, 1.48, 0], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 26, posA: [0, 1.62, 4.8], posB: [0, 1.66, 4.4], lookA: [0, 1.38, 0], lookB: [0, 1.4, 0], orbitDeg: [0, 360], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 32, posA: [-1.8, 1.55, 4.6], posB: [1.6, 1.48, 4.3], lookA: [0, 1.1, 0], lookB: [0, 1.02, 0], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 82, focalMmB: 96, posA: [0.58, 1.18, 1.65], posB: [0.38, 1.15, 1.42], lookA: [0.1, 1.0, 0], lookB: [0.1, 1.0, 0], aperture: 0.58 },
    { startBar: 63, endBar: 72, focalMm: 34, posA: [-1.5, 1.55, 4.2], posB: [1.2, 1.55, 3.9], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 36, posA: [1.2, 1.35, 4.2], posB: [-1.0, 1.32, 4.4], lookA: [0, 1.12, 0], lookB: [0, 1.15, 0], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, focalMmB: 28, posA: [-1.2, 1.38, 5.4], posB: [1.0, 1.38, 4.8], lookA: [0, 1.12, 0], lookB: [0, 1.1, 0], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 30, posA: [0, 1.35, 4.9], posB: [0, 1.35, 4.7], lookA: [0, 1.05, 0], lookB: [0, 1.05, 0], aperture: 0 },
  ],

  // 6. THE TUBE ROW — lateral tracks across all 7 cylinders + sharp arc at 1:18
  6: [
    { startBar: 0, endBar: 6, focalMm: 24, focalMmB: 28, posA: [-4.6, 1.38, 6.4], posB: [2.4, 1.38, 6.0], lookA: [-1.8, 1.28, 0], lookB: [0.6, 1.28, 0], aperture: 0 },
    { startBar: 6, endBar: 12, focalMm: 28, posA: [3.2, 1.35, 5.8], posB: [-2.8, 1.35, 5.2], lookA: [1.0, 1.28, 0], lookB: [-1.0, 1.28, 0], aperture: 0 },
    { startBar: 12, endBar: 18, focalMm: 35, posA: [-2.6, 1.32, 4.4], posB: [1.2, 1.32, 4.1], lookA: [-1.2, 1.28, 0], lookB: [0, 1.28, 0], aperture: 0 },
    { startBar: 18, endBar: 24, focalMm: 42, focalMmB: 52, posA: [-1.4, 1.48, 3.2], posB: [1.2, 1.5, 2.8], lookA: [-0.2, 1.45, 0], lookB: [0, 1.48, 0], aperture: 0.14 },
    { startBar: 24, endBar: 30, focalMm: 32, posA: [2.4, 1.42, 4.4], posB: [-1.8, 1.48, 3.8], lookA: [0.6, 1.36, 0], lookB: [0, 1.42, 0], aperture: 0 },
    { startBar: 30, endBar: 32, focalMm: 32, posA: [-2.2, 1.35, 3.9], posB: [0.8, 1.38, 3.5], lookA: [0, 1.35, 0], lookB: [0, 1.38, 0], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 36, posA: [0, 1.48, 4.2], posB: [0, 1.5, 3.8], lookA: [0, 1.38, 0], lookB: [0, 1.38, 0], orbitDeg: [-70, 70], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 30, posA: [2.8, 1.32, 5.2], posB: [-2.4, 1.32, 5.0], lookA: [0.8, 1.28, 0], lookB: [-0.6, 1.28, 0], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 80, focalMmB: 96, posA: [-0.25, 1.6, 1.72], posB: [0.18, 1.61, 1.45], lookA: [0, 1.6, 0], lookB: [0, 1.6, 0], aperture: 0.58 },
    { startBar: 63, endBar: 72, focalMm: 32, posA: [-2.4, 1.45, 5.2], posB: [2.0, 1.45, 4.8], lookA: [0, 1.3, 0], lookB: [0, 1.3, 0], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 34, posA: [1.4, 1.38, 4.4], posB: [-1.2, 1.38, 4.6], lookA: [0, 1.3, 0], lookB: [0, 1.3, 0], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, focalMmB: 28, posA: [-1.4, 1.35, 6.2], posB: [1.2, 1.35, 5.8], lookA: [0, 1.25, 0], lookB: [0, 1.25, 0], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 38, posA: [0, 1.45, 3.8], posB: [0, 1.48, 3.5], lookA: [0, 1.42, 0], lookB: [0, 1.42, 0], aperture: 0 },
  ],

  // 7. SCIENTIST TESTING — MK ULTRA FOUND FOOTAGE (handheld operator steps, late reframe, zoom hunt, glass peek, 1:18 panic spin)
  7: [
    { startBar: 0, endBar: 5, focalMm: 26, focalMmB: 32, posA: [-2.4, 1.48, 5.4], posB: [-1.2, 1.52, 4.6], lookA: [0, 1.28, -0.5], lookB: [0, 1.3, -0.5], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 5, endBar: 10, focalMm: 34, focalMmB: 46, posA: [2.4, 1.45, 4.4], posB: [1.1, 1.48, 3.7], lookA: [0, 1.35, -0.2], lookB: [0, 1.35, -0.2], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 10, endBar: 16, focalMm: 28, focalMmB: 38, posA: [-2.9, 1.46, 3.9], posB: [-1.5, 1.5, 3.5], lookA: [0, 1.32, 0], lookB: [-1.2, 1.45, -1.2], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 16, endBar: 22, focalMm: 42, focalMmB: 54, posA: [1.8, 1.52, 3.6], posB: [0.4, 1.48, 2.8], lookA: [0, 1.3, 0], lookB: [0, 1.38, 0], aperture: 0.1, handheld: 'mk-ultra' },
    { startBar: 22, endBar: 27, focalMm: 28, posA: [2.8, 1.56, 3.8], posB: [-2.2, 1.44, 3.6], lookA: [0, 1.28, -0.4], lookB: [0, 1.28, -0.4], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 27, endBar: 32, focalMm: 35, focalMmB: 50, posA: [-0.8, 1.48, 4.4], posB: [0.6, 1.52, 3.6], lookA: [0, 1.35, -0.8], lookB: [0, 1.42, -0.8], aperture: 0, handheld: 'mk-ultra' },
    // 1:18 Operator panics: fast orbit + zoom snap around overloaded lab & backing scientists!
    { startBar: 32, endBar: 35, focalMm: 32, focalMmB: 48, posA: [0, 1.52, 4.1], posB: [0, 1.58, 3.5], lookA: [0, 1.38, -0.4], lookB: [0, 1.42, -0.4], orbitDeg: [-110, 110], orbitCenter: [0, 0, -0.2], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 35, endBar: 44, focalMm: 34, posA: [2.1, 1.58, 4.2], posB: [-1.9, 1.55, 4.0], lookA: [0, 1.32, -0.4], lookB: [0, 1.32, -0.4], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 44, endBar: 52, focalMm: 28, focalMmB: 36, posA: [-1.8, 1.44, 4.6], posB: [1.4, 1.48, 4.1], lookA: [0, 1.25, -0.2], lookB: [0, 1.25, -0.2], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 52, endBar: 63, focalMm: 42, focalMmB: 58, posA: [-0.9, 1.56, 3.2], posB: [0.8, 1.56, 2.9], lookA: [0, 1.2, 0], lookB: [0, 1.2, 0], aperture: 0.14, handheld: 'mk-ultra' },
    { startBar: 63, endBar: 72, focalMm: 30, posA: [1.6, 1.35, 4.3], posB: [-1.4, 1.35, 3.8], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 72, endBar: 79, focalMm: 36, focalMmB: 28, posA: [-0.9, 1.48, 3.8], posB: [0.8, 1.48, 4.4], lookA: [0, 1.35, -0.4], lookB: [0, 1.35, -0.4], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 79, endBar: 84, focalMm: 26, posA: [-1.4, 1.48, 5.1], posB: [1.2, 1.48, 4.7], lookA: [0, 1.35, -0.5], lookB: [0, 1.35, -0.5], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 84, endBar: 96, focalMm: 45, posA: [0.2, 1.54, 3.2], posB: [0.1, 1.54, 3.1], lookA: [0, 1.45, 0], lookB: [0, 1.45, 0], aperture: 0 },
  ],

  // 8. THE LINEUP — note scene8 drives cameraOverride in Sequence mode (whip-pan chase); fallback shots kept clean
  8: [
    { startBar: 0, endBar: 8, focalMm: 26, posA: [-1.6, 1.48, 5.8], posB: [1.2, 1.48, 5.4], lookA: [0, 1.35, -0.5], lookB: [0, 1.35, -0.5], aperture: 0 },
    { startBar: 8, endBar: 96, focalMm: 34, posA: [0, 1.48, 5.2], posB: [0, 1.48, 4.8], lookA: [0, 1.35, -0.5], lookB: [0, 1.35, -0.5], aperture: 0 },
  ],

  // 9. THE FLOOD — rising water wide sweeps + 180 orbit at 1:18
  9: [
    { startBar: 0, endBar: 6, focalMm: 24, focalMmB: 28, posA: [-1.6, 1.35, 5.4], posB: [1.3, 1.25, 4.9], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0 },
    { startBar: 6, endBar: 12, focalMm: 30, posA: [1.8, 1.15, 4.8], posB: [-1.4, 1.15, 4.4], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0 },
    { startBar: 12, endBar: 18, focalMm: 35, posA: [-1.9, 0.95, 3.8], posB: [1.1, 1.05, 3.4], lookA: [0, 0.95, 0], lookB: [0, 1.0, 0], aperture: 0 },
    { startBar: 18, endBar: 24, focalMm: 40, focalMmB: 50, posA: [1.5, 1.12, 3.2], posB: [-0.8, 1.18, 2.7], lookA: [0, 1.1, 0], lookB: [0, 1.15, 0], aperture: 0.1 },
    { startBar: 24, endBar: 32, focalMm: 30, posA: [-1.8, 1.38, 3.8], posB: [1.4, 1.44, 3.4], lookA: [0, 1.25, 0], lookB: [0, 1.35, 0], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 34, posA: [0, 1.56, 3.6], posB: [0, 1.58, 3.3], lookA: [0, 1.38, 0], lookB: [0, 1.4, 0], orbitDeg: [-95, 95], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 34, posA: [2.1, 1.65, 3.8], posB: [-1.8, 1.55, 3.6], lookA: [0, 1.2, 0], lookB: [0, 1.2, 0], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 78, focalMmB: 92, posA: [-0.24, 1.62, 1.55], posB: [0.16, 1.62, 1.32], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.58 },
    { startBar: 63, endBar: 72, focalMm: 32, posA: [1.6, 1.48, 3.9], posB: [-1.4, 1.48, 3.7], lookA: [0, 1.2, 0], lookB: [0, 1.2, 0], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 36, posA: [-1.1, 1.45, 3.8], posB: [0.8, 1.45, 4.1], lookA: [0, 1.25, 0], lookB: [0, 1.25, 0], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, posA: [-1.2, 1.42, 4.9], posB: [1.0, 1.42, 4.4], lookA: [0, 1.15, 0], lookB: [0, 1.15, 0], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 36, posA: [0, 1.48, 3.4], posB: [0, 1.48, 3.2], lookA: [0, 1.35, 0], lookB: [0, 1.35, 0], aperture: 0 },
  ],

  // 10. THE CHURCH — sweeping nave crane + wide aisle + stained-glass climax
  10: [
    { startBar: 0, endBar: 8, focalMm: 24, focalMmB: 30, posA: [-1.2, 1.68, 6.4], posB: [1.0, 1.62, 5.4], lookA: [0, 1.35, -3.5], lookB: [0, 1.35, -3.5], aperture: 0 },
    { startBar: 8, endBar: 16, focalMm: 32, posA: [0.9, 1.55, 4.8], posB: [-0.8, 1.5, 4.0], lookA: [0, 1.25, -2.5], lookB: [0, 1.25, -2.5], aperture: 0 },
    { startBar: 16, endBar: 24, focalMm: 36, focalMmB: 46, posA: [-0.45, 1.48, 3.8], posB: [0.35, 1.52, 2.9], lookA: [-0.8, 1.15, 0], lookB: [0.6, 1.15, -0.5], aperture: 0.1 },
    { startBar: 24, endBar: 32, focalMm: 28, posA: [0, 2.8, 5.0], posB: [0, 1.55, 3.8], lookA: [0, 1.25, -3.5], lookB: [0, 1.25, -3.5], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 26, posA: [0, 3.4, 5.8], posB: [0, 1.65, 3.6], lookA: [0, 1.35, -3.0], lookB: [0, 1.35, -3.0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 34, posA: [0.95, 1.75, 4.6], posB: [-0.95, 1.65, 4.2], lookA: [0, 1.25, -2.5], lookB: [0, 1.25, -2.5], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 80, focalMmB: 92, posA: [-0.35, 1.34, 1.85], posB: [-0.15, 1.32, 1.55], lookA: [-1.08, 1.12, 0.2], lookB: [-1.08, 1.12, 0.2], aperture: 0.58 },
    { startBar: 63, endBar: 72, focalMm: 34, posA: [-0.8, 1.55, 4.4], posB: [0.8, 1.55, 4.0], lookA: [0, 1.35, -3.5], lookB: [0, 1.35, -3.5], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 36, posA: [0.6, 1.55, 4.2], posB: [-0.6, 1.55, 4.5], lookA: [0, 1.25, -2.5], lookB: [0, 1.25, -2.5], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, posA: [-0.9, 1.62, 5.8], posB: [0.8, 1.62, 5.3], lookA: [0, 1.35, -3.5], lookB: [0, 1.35, -3.5], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 34, posA: [0, 1.48, 3.6], posB: [0, 1.48, 3.4], lookA: [0, 1.3, -2.0], lookB: [0, 1.3, -2.0], aperture: 0 },
  ],

  // 11. THE LECTURE — stepped cinema auditorium, aisle dolly, side 3/4 reflections, 1:18 turn
  11: [
    { startBar: 0, endBar: 8, focalMm: 24, focalMmB: 30, posA: [3.2, 1.72, 3.6], posB: [-2.8, 1.72, 3.2], lookA: [0, 1.65, -3.2], lookB: [0, 1.65, -3.2], aperture: 0 },
    { startBar: 8, endBar: 18, focalMm: 35, posA: [-2.6, 1.58, 2.2], posB: [1.8, 1.58, 1.8], lookA: [-0.4, 1.45, -1.5], lookB: [0, 1.45, -1.5], aperture: 0.1 },
    { startBar: 18, endBar: 26, focalMm: 48, focalMmB: 62, posA: [1.1, 1.58, -2.1], posB: [-0.9, 1.62, -2.4], lookA: [-0.7, 1.56, -0.75], lookB: [-0.7, 1.56, -0.75], aperture: 0.18 },
    { startBar: 26, endBar: 32, focalMm: 32, posA: [0, 1.62, 4.2], posB: [0, 1.58, 2.6], lookA: [0, 2.1, -4.5], lookB: [0, 1.9, -4.5], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 34, posA: [-2.2, 1.64, -2.4], posB: [2.2, 1.64, -2.2], lookA: [0, 1.42, 0.2], lookB: [0, 1.42, 0.2], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 30, posA: [2.8, 1.75, 2.8], posB: [-2.2, 1.68, 2.5], lookA: [0, 1.65, -3.0], lookB: [0, 1.65, -3.0], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 78, focalMmB: 90, posA: [0.45, 1.6, -2.0], posB: [-0.15, 1.62, -2.2], lookA: [-0.7, 1.61, -0.75], lookB: [-0.7, 1.61, -0.75], aperture: 0.55 },
    { startBar: 63, endBar: 79, focalMm: 34, posA: [-2.1, 1.58, 2.6], posB: [2.0, 1.58, 2.4], lookA: [0, 1.6, -3.0], lookB: [0, 1.6, -3.0], aperture: 0 },
    { startBar: 79, endBar: 96, focalMm: 26, posA: [2.4, 1.68, 3.0], posB: [1.8, 1.68, 2.8], lookA: [0, 1.65, -3.5], lookB: [0, 1.65, -3.5], aperture: 0 },
  ],

  // 12. GLASS BOX — smooth orbiting reflections around beveled containment box + 360 at 1:18
  12: [
    { startBar: 0, endBar: 10, focalMm: 26, focalMmB: 32, posA: [-2.2, 1.48, 4.9], posB: [2.2, 1.48, 4.7], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 },
    { startBar: 10, endBar: 20, focalMm: 35, posA: [2.8, 1.42, 3.8], posB: [-2.4, 1.52, 3.6], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 },
    { startBar: 20, endBar: 32, focalMm: 44, focalMmB: 54, posA: [-1.6, 1.55, 3.1], posB: [1.4, 1.55, 2.8], lookA: [0, 1.42, 0], lookB: [0, 1.42, 0], aperture: 0.14 },
    { startBar: 32, endBar: 35, focalMm: 32, posA: [0, 1.55, 4.4], posB: [0, 1.55, 4.2], lookA: [0, 1.35, 0], lookB: [0, 1.35, 0], orbitDeg: [0, 360], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 32, posA: [-2.6, 1.62, 4.2], posB: [2.2, 1.48, 4.2], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 78, focalMmB: 92, posA: [-0.25, 1.62, 2.05], posB: [0.22, 1.62, 1.85], lookA: [0, 1.6, 0], lookB: [0, 1.6, 0], aperture: 0.55 },
    { startBar: 63, endBar: 79, focalMm: 34, posA: [2.4, 1.48, 4.4], posB: [-2.0, 1.48, 4.4], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 },
    { startBar: 79, endBar: 96, focalMm: 26, posA: [-1.4, 1.5, 4.9], posB: [1.1, 1.5, 4.7], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 },
  ],

  // 13. BAPTISM — crane overhead above dark stone pool + 360 orbit at 1:18
  13: [
    { startBar: 0, endBar: 10, focalMm: 26, focalMmB: 32, posA: [-1.8, 2.55, 3.8], posB: [1.6, 2.35, 3.5], lookA: [0, 0.08, 0], lookB: [0, 0.08, 0], aperture: 0 },
    { startBar: 10, endBar: 20, focalMm: 35, posA: [2.2, 1.75, 3.2], posB: [-1.8, 1.75, 3.0], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], aperture: 0 },
    { startBar: 20, endBar: 32, focalMm: 44, posA: [0, 3.2, 1.6], posB: [0, 2.4, 2.2], lookA: [0, 0.12, 0], lookB: [0, 0.14, 0], aperture: 0.12 },
    { startBar: 32, endBar: 35, focalMm: 32, posA: [0, 1.95, 3.6], posB: [0, 1.95, 3.4], lookA: [0, 0.18, 0], lookB: [0, 0.18, 0], orbitDeg: [0, 360], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 52, focalMm: 34, posA: [-2.2, 1.9, 3.5], posB: [2.0, 1.85, 3.5], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], aperture: 0 },
    { startBar: 52, endBar: 63, focalMm: 76, focalMmB: 88, posA: [-0.52, 1.42, 1.45], posB: [-0.35, 1.38, 1.25], lookA: [-0.58, 0.14, 0], lookB: [-0.58, 0.14, 0], aperture: 0.56 },
    { startBar: 63, endBar: 79, focalMm: 32, posA: [1.9, 2.15, 3.4], posB: [-1.7, 2.15, 3.4], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], aperture: 0 },
    { startBar: 79, endBar: 96, focalMm: 28, posA: [0, 2.5, 3.7], posB: [0, 2.4, 3.6], lookA: [0, 0.08, 0], lookB: [0, 0.08, 0], aperture: 0 },
  ],

  // 14. THE PHONE — Lotty portrait, smooth slow move from bored over-shoulder -> 1:18 shocked face -> final direct look
  14: [
    { startBar: 0, endBar: 10, focalMm: 34, focalMmB: 40, posA: [-0.85, 1.54, 2.45], posB: [-0.45, 1.52, 2.15], lookA: [0, 1.44, 0.08], lookB: [0, 1.46, 0.08], aperture: 0.12 },
    { startBar: 10, endBar: 20, focalMm: 46, focalMmB: 54, posA: [0.65, 1.48, 1.95], posB: [0.35, 1.5, 1.72], lookA: [0, 1.46, 0.12], lookB: [0, 1.48, 0.12], aperture: 0.22 },
    { startBar: 20, endBar: 30, focalMm: 52, focalMmB: 68, posA: [-0.35, 1.5, 1.72], posB: [-0.15, 1.52, 1.42], lookA: [0, 1.48, 0.12], lookB: [0, 1.5, 0.12], aperture: 0.3 },
    { startBar: 30, endBar: 35, focalMm: 74, focalMmB: 90, posA: [-0.22, 1.56, 1.38], posB: [0.06, 1.57, 1.12], lookA: [0, 1.56, 0.06], lookB: [0, 1.57, 0.06], aperture: 0.52 },
    { startBar: 35, endBar: 52, focalMm: 44, posA: [0.55, 1.52, 1.95], posB: [-0.45, 1.52, 1.85], lookA: [0, 1.46, 0.1], lookB: [0, 1.46, 0.1], aperture: 0.2 },
    { startBar: 52, endBar: 72, focalMm: 62, focalMmB: 72, posA: [-0.25, 1.54, 1.65], posB: [0.18, 1.54, 1.48], lookA: [0, 1.5, 0.1], lookB: [0, 1.5, 0.1], aperture: 0.35 },
    { startBar: 72, endBar: 84, focalMm: 48, focalMmB: 58, posA: [0.22, 1.54, 1.75], posB: [0, 1.55, 1.45], lookA: [0, 1.52, 0.04], lookB: [0, 1.54, 0.04], aperture: 0.25 },
    { startBar: 84, endBar: 96, focalMm: 78, focalMmB: 86, posA: [0.04, 1.56, 1.25], posB: [0, 1.56, 1.12], lookA: [0, 1.56, 0.04], lookB: [0, 1.56, 0.04], aperture: 0.42 },
  ],
};

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _lA = new THREE.Vector3();
const _lB = new THREE.Vector3();

export function evaluateSequenceShot(
  sceneId: SceneId,
  song: SongState,
  camera: THREE.PerspectiveCamera,
  spzCaptureHeight?: number,
): EvaluatedLens | null {
  const shots = SCENE_SEQUENCES[sceneId];
  const barFloat = song.time / BAR_INTERVAL;
  let shot = shots[shots.length - 1];
  for (let i = 0; i < shots.length; i++) {
    if (barFloat >= shots[i].startBar && barFloat < shots[i].endBar) {
      shot = shots[i];
      break;
    }
  }

  const spanBars = Math.max(1, shot.endBar - shot.startBar);
  const rawU = (barFloat - shot.startBar) / spanBars;
  const u = song.isSilence ? 1 : easeInOutCubic(rawU);

  _pA.set(shot.posA[0], shot.posA[1], shot.posA[2]);
  _pB.set(shot.posB[0], shot.posB[1], shot.posB[2]);
  _lA.set(shot.lookA[0], shot.lookA[1], shot.lookA[2]);
  _lB.set(shot.lookB[0], shot.lookB[1], shot.lookB[2]);

  camera.position.lerpVectors(_pA, _pB, u);

  if (shot.orbitDeg && !song.isSilence) {
    const [degA, degB] = shot.orbitDeg;
    const oc = shot.orbitCenter ?? [0, 0, 0];
    const rad = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(degA, degB, u));
    const dx = camera.position.x - oc[0];
    const dz = camera.position.z - oc[2];
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    camera.position.x = oc[0] + dx * cos - dz * sin;
    camera.position.z = oc[2] + dx * sin + dz * cos;
  }

  let dutchRoll = 0;
  let zoomHunt = 0;
  if (!song.isSilence) {
    if (shot.handheld === 'mk-ultra') {
      const t = song.time;
      const panic = song.climaxFactor;
      const stepFreq = 3.2 + panic * 4.5;
      const breathX = Math.sin(t * 1.9) * (0.045 + panic * 0.08);
      const stepY = Math.abs(Math.sin(t * stepFreq)) * (0.025 + panic * 0.045);
      const lateReframe = Math.sin(t * 0.85) * 0.14;
      camera.position.x += breathX + lateReframe * 0.25;
      camera.position.y += stepY;
      dutchRoll = (Math.sin(t * 1.35) * 0.032 + panic * Math.sin(t * 7.8) * 0.055);
      zoomHunt = Math.sin(t * 2.1) * (1.8 + panic * 5.0);
    } else {
      const breath = Math.sin(song.time * 0.85) * 0.016 + song.beatPulse * 0.01;
      camera.position.y += breath;
    }
  }

  if (sceneId === 2 && spzCaptureHeight !== undefined) {
    const capY = spzCaptureHeight;
    const dx = THREE.MathUtils.clamp(camera.position.x * 0.28, -0.35, 0.35);
    const dy = THREE.MathUtils.clamp((camera.position.y - capY) * 0.35, -0.18, 0.22);
    const dz = THREE.MathUtils.clamp((camera.position.z - 0.15) * 0.28, -0.38, 0.42);
    camera.position.set(dx, capY + dy, dz);
  }

  _lA.lerp(_lB, u);
  if (shot.handheld === 'mk-ultra' && !song.isSilence) {
    _lA.x += Math.sin(song.time * 1.4 - 0.6) * 0.08;
    _lA.y += Math.cos(song.time * 1.9 - 0.5) * 0.04;
  }
  camera.lookAt(_lA);
  camera.rotation.z += dutchRoll;

  const targetMm = (shot.focalMmB ? THREE.MathUtils.lerp(shot.focalMm, shot.focalMmB, u) : shot.focalMm) + zoomHunt;
  const fovDeg = focalMmToFovDeg(Math.max(18, targetMm));
  if (Math.abs(camera.fov - fovDeg) > 0.01) {
    camera.fov = fovDeg;
    camera.updateProjectionMatrix();
  }

  const distAuto = camera.position.distanceTo(_lA);
  const focusDist =
    shot.focusDistA !== undefined && shot.focusDistB !== undefined
      ? THREE.MathUtils.lerp(shot.focusDistA, shot.focusDistB, u)
      : distAuto;

  const rackWave = song.isSilence
    ? 0
    : Math.sin(rawU * Math.PI) * (song.valleyFactor * 0.25);

  return {
    fovDeg,
    focusDistance: Math.max(0.4, focusDist + rackWave),
    aperture: shot.aperture,
    exposureBoost: 1.0 - song.valleyFactor * 0.1 + song.beatPulse * 0.04,
  };
}
