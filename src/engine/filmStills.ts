import { AssetStore } from './AssetStore';
import { RoomSimulation, RoomStage } from './RoomStage';
import { SCENES, SceneId, evaluateSongState } from './songMap';
import { ExportProgress, triggerBlobDownload } from './videoExporter';
import { ZipEntryInput, createZipBlob } from './zipWriter';
import { introTimeForSplineU } from '../scenes/scene24Intro';

export type StillShotRole = 'wide' | 'hero' | 'close';

export interface FilmStillShotSpec {
  role: StillShotRole;
  timeSec: number;
  pos: [number, number, number];
  look: [number, number, number];
  mm: number;
  aperture: number;
  exposure: number;
  rollDeg?: number;
  keyMult?: number;
  fillMult?: number;
  keyColor?: number;
  contrast?: number;
  sat?: number;
  vignette?: number;
  grain?: number;
  halation?: number;
  liftMult?: number;
}

export const FILM_STILL_PRESETS: Record<SceneId, readonly [FilmStillShotSpec, FilmStillShotSpec, FilmStillShotSpec]> = {
  1: [
    { role: 'wide', timeSec: 78.2, pos: [0, 1.72, 6.2], look: [0, 2.15, -1.2], mm: 30, aperture: 0.25, exposure: 1.25, keyMult: 1.25, fillMult: 0.35, contrast: 1.12, halation: 2.1, liftMult: 0.2 },
    { role: 'hero', timeSec: 78.2, pos: [0.68, 1.65, 2.95], look: [0, 1.76, -0.55], mm: 38, aperture: 0.42, exposure: 1.28, keyMult: 1.3, fillMult: 0.35, contrast: 1.12, halation: 2.1, liftMult: 0.2 },
    { role: 'close', timeSec: 78.2, pos: [0.22, 1.67, 2.05], look: [0, 1.63, 0.6], mm: 72, aperture: 0.62, exposure: 1.28, keyMult: 1.3, fillMult: 0.35, contrast: 1.14, halation: 2.2, liftMult: 0.2 },
  ],
  2: [
    { role: 'wide', timeSec: 1.35, pos: [1.65, 1.85, -0.35], look: [-3.35, 1.84, -0.35], mm: 22, aperture: 0.24, exposure: 1.38, keyMult: 1.38, fillMult: 0.84, contrast: 1.09, halation: 1.65, liftMult: 0.88 },
    { role: 'hero', timeSec: 46.0, pos: [0.05, 2.94, -0.32], look: [0.0, 0.68, -0.35], mm: 21, aperture: 0.3, exposure: 1.42, keyMult: 1.42, fillMult: 0.82, contrast: 1.09, halation: 1.7, liftMult: 0.88 },
    { role: 'close', timeSec: 67.5, pos: [0.34, 0.72, 0.52], look: [-0.22, 1.46, -0.78], mm: 19, aperture: 0.28, exposure: 1.42, keyMult: 1.38, fillMult: 0.84, contrast: 1.09, halation: 1.7, liftMult: 0.85 },
  ],
  3: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.35, 5.1], look: [0, 1.12, -3.2], mm: 25, aperture: 0.26, exposure: 1.22, keyMult: 1.25, fillMult: 0.52, contrast: 1.11, sat: 0.92, halation: 2.0, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.0, pos: [-1.15, 1.55, 2.85], look: [0, 1.46, -0.5], mm: 36, aperture: 0.42, exposure: 1.24, keyMult: 1.3, fillMult: 0.48, contrast: 1.12, sat: 0.92, halation: 2.05, liftMult: 0.45 },
    { role: 'close', timeSec: 78.0, pos: [0.34, 1.63, 1.52], look: [0, 1.61, 0], mm: 74, aperture: 0.62, exposure: 1.22, keyMult: 1.3, fillMult: 0.45, contrast: 1.14, sat: 0.92, halation: 2.05, liftMult: 0.45 },
  ],
  4: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.45, 3.85], look: [0, 1.05, -0.45], mm: 25, aperture: 0.26, exposure: 1.24, keyMult: 1.18, fillMult: 0.65, contrast: 1.12, sat: 0.94, halation: 2.1, liftMult: 0.5 },
    { role: 'hero', timeSec: 78.0, pos: [-1.55, 1.56, 2.45], look: [0, 1.08, 0], mm: 35, aperture: 0.4, exposure: 1.24, keyMult: 1.2, fillMult: 0.6, contrast: 1.12, sat: 0.94, halation: 2.15, liftMult: 0.48 },
    { role: 'close', timeSec: 78.0, pos: [-0.55, 1.48, 1.22], look: [-0.62, 1.04, 0], mm: 68, aperture: 0.6, exposure: 1.22, keyMult: 1.18, fillMult: 0.55, contrast: 1.14, sat: 0.94, halation: 2.15, liftMult: 0.45 },
  ],
  5: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.35, 4.4], look: [0, 1.35, -0.35], mm: 24, aperture: 0.26, exposure: 1.24, keyMult: 1.26, fillMult: 0.66, contrast: 1.09, sat: 0.92, halation: 1.9, liftMult: 0.55 },
    { role: 'hero', timeSec: 78.0, pos: [-1.52, 1.48, 2.75], look: [0, 1.15, 0], mm: 35, aperture: 0.42, exposure: 1.24, keyMult: 1.28, fillMult: 0.62, contrast: 1.1, sat: 0.92, halation: 1.95, liftMult: 0.52 },
    { role: 'close', timeSec: 78.0, pos: [0.44, 1.62, 1.56], look: [0.12, 1.35, 0], mm: 72, aperture: 0.6, exposure: 1.22, keyMult: 1.28, fillMult: 0.56, contrast: 1.12, sat: 0.92, halation: 2.0, liftMult: 0.5 },
  ],
  6: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.08, 6.2], look: [0, 1.45, -0.45], mm: 25, aperture: 0.26, exposure: 1.22, keyMult: 1.24, fillMult: 0.54, contrast: 1.12, sat: 0.96, halation: 2.15, liftMult: 0.48 },
    { role: 'hero', timeSec: 78.0, pos: [-1.45, 1.55, 3.1], look: [0, 1.45, 0], mm: 36, aperture: 0.42, exposure: 1.22, keyMult: 1.28, fillMult: 0.52, contrast: 1.12, sat: 0.96, halation: 2.2, liftMult: 0.45 },
    { role: 'close', timeSec: 78.0, pos: [0.32, 1.62, 1.65], look: [0, 1.6, 0], mm: 74, aperture: 0.62, exposure: 1.22, keyMult: 1.28, fillMult: 0.48, contrast: 1.14, sat: 0.96, halation: 2.2, liftMult: 0.44 },
  ],
  7: [
    { role: 'wide', timeSec: 78.0, pos: [0, 1.64, 4.9], look: [0, 1.36, -0.4], mm: 28, aperture: 0.28, exposure: 1.18, keyMult: 1.26, fillMult: 0.4, contrast: 1.14, halation: 1.9, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.0, pos: [-1.18, 1.52, 3.25], look: [0, 1.36, 0], mm: 38, aperture: 0.44, exposure: 1.2, keyMult: 1.28, fillMult: 0.38, contrast: 1.14, halation: 1.95, liftMult: 0.42 },
    { role: 'close', timeSec: 78.0, pos: [0.35, 1.56, 2.25], look: [0, 1.45, 0], mm: 66, aperture: 0.6, exposure: 1.2, keyMult: 1.28, fillMult: 0.38, contrast: 1.15, halation: 2.0, liftMult: 0.4 },
  ],
  8: [
    { role: 'wide', timeSec: 78.0, pos: [0, 1.68, 5.5], look: [0, 1.32, -0.45], mm: 28, aperture: 0.26, exposure: 1.18, keyMult: 1.3, fillMult: 0.4, contrast: 1.14, halation: 1.95, liftMult: 0.4 },
    { role: 'hero', timeSec: 78.0, pos: [-1.1, 1.56, 3.1], look: [0, 1.42, -0.35], mm: 38, aperture: 0.44, exposure: 1.22, keyMult: 1.32, fillMult: 0.38, contrast: 1.14, halation: 2.0, liftMult: 0.38 },
    { role: 'close', timeSec: 148.5, pos: [0.18, 1.58, 1.95], look: [0, 1.54, -0.35], mm: 68, aperture: 0.62, exposure: 1.22, keyMult: 1.3, fillMult: 0.36, contrast: 1.15, halation: 2.05, liftMult: 0.38 },
  ],
  9: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.05, 4.35], look: [0, 0.92, -0.8], mm: 25, aperture: 0.26, exposure: 1.2, keyMult: 1.24, fillMult: 0.68, contrast: 1.1, sat: 0.94, halation: 2.05, liftMult: 0.5 },
    { role: 'hero', timeSec: 78.0, pos: [-1.35, 1.72, 2.75], look: [0, 1.15, -0.2], mm: 36, aperture: 0.42, exposure: 1.2, keyMult: 1.26, fillMult: 0.62, contrast: 1.1, sat: 0.94, halation: 2.1, liftMult: 0.48 },
    { role: 'close', timeSec: 78.0, pos: [0.32, 1.64, 1.48], look: [0, 1.6, 0], mm: 74, aperture: 0.62, exposure: 1.22, keyMult: 1.28, fillMult: 0.56, contrast: 1.13, sat: 0.94, halation: 2.1, liftMult: 0.45 },
  ],
  10: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.15, 5.6], look: [0, 2.35, -3.8], mm: 24, aperture: 0.26, exposure: 1.24, keyMult: 1.28, fillMult: 0.55, contrast: 1.12, sat: 0.9, halation: 2.1, liftMult: 0.48 },
    { role: 'hero', timeSec: 78.0, pos: [0.45, 1.55, 2.45], look: [0, 1.48, 0.2], mm: 36, aperture: 0.44, exposure: 1.22, keyMult: 1.32, fillMult: 0.44, contrast: 1.13, sat: 0.9, halation: 2.1, liftMult: 0.44 },
    { role: 'close', timeSec: 78.0, pos: [-0.28, 1.62, 1.42], look: [0, 1.58, 0.2], mm: 72, aperture: 0.62, exposure: 1.22, keyMult: 1.3, fillMult: 0.4, contrast: 1.14, sat: 0.9, halation: 2.15, liftMult: 0.42 },
  ],
  11: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.25, 4.9], look: [0, 1.65, -2.5], mm: 27, aperture: 0.28, exposure: 1.18, keyMult: 1.28, fillMult: 0.4, contrast: 1.13, halation: 1.95, liftMult: 0.42 },
    { role: 'hero', timeSec: 78.0, pos: [-1.45, 1.55, 2.3], look: [0, 1.4, -0.5], mm: 36, aperture: 0.44, exposure: 1.2, keyMult: 1.3, fillMult: 0.4, contrast: 1.14, halation: 2.0, liftMult: 0.4 },
    { role: 'close', timeSec: 78.0, pos: [-0.36, 1.62, 0.85], look: [-0.7, 1.56, -0.75], mm: 70, aperture: 0.6, exposure: 1.22, keyMult: 1.3, fillMult: 0.38, contrast: 1.14, halation: 2.05, liftMult: 0.4 },
  ],
  12: [
    { role: 'wide', timeSec: 78.0, pos: [0, 1.65, 4.9], look: [0, 1.36, -0.5], mm: 26, aperture: 0.26, exposure: 1.22, keyMult: 1.26, fillMult: 0.5, contrast: 1.12, sat: 0.94, halation: 2.05, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.0, pos: [-1.55, 1.56, 2.95], look: [0, 1.38, 0], mm: 38, aperture: 0.44, exposure: 1.22, keyMult: 1.28, fillMult: 0.46, contrast: 1.14, sat: 0.94, halation: 2.1, liftMult: 0.42 },
    { role: 'close', timeSec: 78.0, pos: [0.3, 1.63, 2.0], look: [0, 1.6, 0], mm: 76, aperture: 0.62, exposure: 1.22, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, sat: 0.94, halation: 2.1, liftMult: 0.4 },
  ],
  13: [
    { role: 'wide', timeSec: 42.0, pos: [0.15, 4.45, 0.65], look: [0, 0.22, 0], mm: 27, aperture: 0.24, exposure: 1.24, keyMult: 1.3, fillMult: 0.44, contrast: 1.12, halation: 2.0, liftMult: 0.44 },
    { role: 'hero', timeSec: 60.5, pos: [0.05, 0.62, 0.22], look: [0, 0.48, 0], mm: 26, aperture: 0.28, exposure: 1.24, keyMult: 1.32, fillMult: 0.42, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
    { role: 'close', timeSec: 68.0, pos: [-0.15, 3.85, 0.45], look: [0, 0.24, 0], mm: 30, aperture: 0.44, exposure: 1.22, keyMult: 1.3, fillMult: 0.4, contrast: 1.14, halation: 2.1, liftMult: 0.4 },
  ],
  14: [
    { role: 'wide', timeSec: 78.0, pos: [-2.4, 1.78, 4.9], look: [0, 1.46, -0.35], mm: 30, aperture: 0.26, exposure: 1.26, keyMult: 1.28, fillMult: 0.68, contrast: 1.1, sat: 0.94, halation: 2.0, liftMult: 0.5 },
    { role: 'hero', timeSec: 78.0, pos: [1.15, 2.06, -1.25], look: [-0.02, 1.44, 0.4], mm: 56, aperture: 0.46, exposure: 1.24, keyMult: 1.28, fillMult: 0.6, contrast: 1.12, sat: 0.94, halation: 2.0, liftMult: 0.46 },
    { role: 'close', timeSec: 78.0, pos: [0.35, 1.72, 2.75], look: [-0.02, 1.66, 0.08], mm: 92, aperture: 0.62, exposure: 1.24, keyMult: 1.3, fillMult: 0.55, contrast: 1.14, sat: 0.94, halation: 2.05, liftMult: 0.44 },
  ],
  15: [
    { role: 'wide', timeSec: 78.0, pos: [0, 2.35, 9.6], look: [0, 2.4, -4.0], mm: 24, aperture: 0.24, exposure: 1.24, keyMult: 1.32, fillMult: 0.56, contrast: 1.13, sat: 0.96, halation: 2.15, liftMult: 0.46 },
    { role: 'hero', timeSec: 78.0, pos: [-1.75, 1.95, 4.4], look: [0, 1.72, -2.5], mm: 35, aperture: 0.42, exposure: 1.24, keyMult: 1.32, fillMult: 0.52, contrast: 1.14, sat: 0.96, halation: 2.15, liftMult: 0.44 },
    { role: 'close', timeSec: 78.0, pos: [0.36, 1.92, 1.95], look: [0, 1.62, 0], mm: 72, aperture: 0.6, exposure: 1.24, keyMult: 1.32, fillMult: 0.48, contrast: 1.15, sat: 0.96, halation: 2.2, liftMult: 0.42 },
  ],
  16: [
    { role: 'wide', timeSec: 78.2, pos: [0.0, 1.85, -5.2], look: [0, 1.55, 0.4], mm: 27, aperture: 0.24, exposure: 1.2, keyMult: 1.3, fillMult: 0.44, contrast: 1.12, halation: 2.0, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.2, pos: [-0.32, 1.68, -0.58], look: [0, 1.46, -9.5], mm: 42, aperture: 0.42, exposure: 1.22, keyMult: 1.32, fillMult: 0.42, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
    { role: 'close', timeSec: 218.0, pos: [0.06, 1.68, -1.65], look: [0, 1.54, -0.4], mm: 66, aperture: 0.58, exposure: 1.22, keyMult: 1.32, fillMult: 0.42, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
  ],
  17: [
    { role: 'wide', timeSec: 78.0, pos: [-2.3, 2.2, 3.3], look: [0, 1.05, 0.6], mm: 28, aperture: 0.26, exposure: 1.18, keyMult: 1.26, fillMult: 0.44, contrast: 1.12, halation: 2.05, liftMult: 0.0 },
    { role: 'hero', timeSec: 78.0, pos: [1.46, 1.46, 0.24], look: [0, 1.12, 0.85], mm: 38, aperture: 0.44, exposure: 1.2, keyMult: 1.28, fillMult: 0.42, contrast: 1.14, halation: 2.1, liftMult: 0.0 },
    { role: 'close', timeSec: 78.0, pos: [-0.34, 1.38, 0.36], look: [0, 1.16, 1.08], mm: 66, aperture: 0.6, exposure: 1.22, keyMult: 1.28, fillMult: 0.42, contrast: 1.14, halation: 2.1, liftMult: 0.0 },
  ],
  18: [
    { role: 'wide', timeSec: 78.0, pos: [45.0, 2.8, 4.1], look: [46.2, 0.96, 0], mm: 28, aperture: 0.28, exposure: 1.18, keyMult: 1.28, fillMult: 0.4, contrast: 1.13, halation: 1.95, liftMult: 0.4 },
    { role: 'hero', timeSec: 78.0, pos: [48.2, 1.55, 2.3], look: [46.6, 0.96, 0], mm: 38, aperture: 0.44, exposure: 1.2, keyMult: 1.3, fillMult: 0.38, contrast: 1.14, halation: 2.0, liftMult: 0.4 },
    { role: 'close', timeSec: 78.0, pos: [46.5, 1.42, 1.38], look: [46.3, 0.98, 0], mm: 68, aperture: 0.62, exposure: 1.2, keyMult: 1.3, fillMult: 0.38, contrast: 1.14, halation: 2.05, liftMult: 0.4 },
  ],
  19: [
    { role: 'wide', timeSec: 78.0, pos: [-2.6, 2.9, 6.8], look: [0, 2.5, -0.2], mm: 28, aperture: 0.28, exposure: 1.18, keyMult: 1.28, fillMult: 0.42, contrast: 1.12, halation: 2.0, liftMult: 0.42 },
    { role: 'hero', timeSec: 78.0, pos: [1.15, 2.5, 2.4], look: [0, 2.6, 0.1], mm: 38, aperture: 0.44, exposure: 1.2, keyMult: 1.3, fillMult: 0.4, contrast: 1.14, halation: 2.05, liftMult: 0.4 },
    { role: 'close', timeSec: 86.0, pos: [0.42, 1.48, 2.8], look: [0, 1.35, 1.1], mm: 62, aperture: 0.58, exposure: 1.22, keyMult: 1.3, fillMult: 0.4, contrast: 1.14, halation: 2.05, liftMult: 0.4 },
  ],
  20: [
    { role: 'wide', timeSec: 78.0, pos: [-0.95, 2.32, 1.06], look: [0, 1.35, -0.2], mm: 22, aperture: 0.24, exposure: 1.2, keyMult: 1.26, fillMult: 0.44, contrast: 1.12, halation: 1.95, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.0, pos: [0.85, 1.62, 1.05], look: [0, 1.46, -0.15], mm: 30, aperture: 0.42, exposure: 1.22, keyMult: 1.28, fillMult: 0.42, contrast: 1.13, halation: 2.0, liftMult: 0.42 },
    { role: 'close', timeSec: 118.0, pos: [-0.34, 1.62, 0.96], look: [0.05, 1.54, 0.12], mm: 54, aperture: 0.58, exposure: 1.22, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, halation: 2.0, liftMult: 0.42 },
  ],
  21: [
    { role: 'wide', timeSec: 78.0, pos: [-2.1, 2.55, 3.65], look: [0, 1.55, -0.2], mm: 28, aperture: 0.26, exposure: 1.18, keyMult: 1.28, fillMult: 0.44, contrast: 1.12, halation: 1.95, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.0, pos: [-1.15, 2.28, 2.05], look: [0.12, 2.28, -0.45], mm: 34, aperture: 0.44, exposure: 1.2, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, halation: 2.0, liftMult: 0.42 },
    { role: 'close', timeSec: 86.0, pos: [-0.52, 2.4, 0.72], look: [0.12, 2.34, -0.48], mm: 50, aperture: 0.58, exposure: 1.22, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
  ],
  22: [
    { role: 'wide', timeSec: 78.0, pos: [-1.1, 1.72, 4.9], look: [0, 1.25, -0.2], mm: 28, aperture: 0.24, exposure: 1.18, keyMult: 1.28, fillMult: 0.42, contrast: 1.12, halation: 2.0, liftMult: 0.45 },
    { role: 'hero', timeSec: 78.0, pos: [0.92, 1.55, 3.15], look: [0, 1.3, 0], mm: 38, aperture: 0.42, exposure: 1.2, keyMult: 1.3, fillMult: 0.4, contrast: 1.13, halation: 2.05, liftMult: 0.42 },
    { role: 'close', timeSec: 214.0, pos: [-0.28, 1.62, 1.72], look: [0, 1.56, 0], mm: 68, aperture: 0.6, exposure: 1.22, keyMult: 1.32, fillMult: 0.4, contrast: 1.14, halation: 2.1, liftMult: 0.42 },
  ],
  23: [
    { role: 'wide', timeSec: 78.5, pos: [1.35, 1.56, 1.75], look: [0.25, 1.12, -1.0], mm: 26, aperture: 0.25, exposure: 1.26, keyMult: 1.32, fillMult: 0.44, contrast: 1.13, halation: 2.15, liftMult: 0.4 },
    { role: 'hero', timeSec: 78.5, pos: [-2.1, 1.74, 1.98], look: [0.15, 1.12, -0.55], mm: 28, aperture: 0.36, exposure: 1.24, keyMult: 1.32, fillMult: 0.42, contrast: 1.14, halation: 2.1, liftMult: 0.4 },
    { role: 'close', timeSec: 78.5, pos: [-0.32, 1.16, -0.22], look: [0, 1.16, 0.32], mm: 56, aperture: 0.58, exposure: 1.26, keyMult: 1.34, fillMult: 0.38, contrast: 1.15, halation: 2.15, liftMult: 0.38 },
  ],
  24: [
    { role: 'wide', timeSec: introTimeForSplineU(0.18), pos: [4.2, 1.5, -104.0], look: [-2.4, 2.0, -132.0], mm: 20, aperture: 0.32, exposure: 1.15, keyMult: 1.22, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.65, liftMult: 0.5 },
    { role: 'hero', timeSec: introTimeForSplineU(0.36), pos: [0.0, 22.55, -250.5], look: [0.0, 22.8, -272.0], mm: 25, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.5, liftMult: 0.5 },
    { role: 'close', timeSec: introTimeForSplineU(0.92), pos: [0.0, 11.4, -761.5], look: [0.0, 12.2, -786.0], mm: 23, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  ],
  25: [
    { role: 'wide', timeSec: 1.6, pos: [-5.4, 1.75, 62.5], look: [0.0, 0.9, 55.5], mm: 24, aperture: 0.32, exposure: 1.2, keyMult: 1.28, fillMult: 0.65, contrast: 1.1, sat: 1.14, halation: 1.85, liftMult: 0.5 },
    { role: 'hero', timeSec: 7.4, pos: [-6.8, 1.9, -11.5], look: [0.0, 1.0, -21.0], mm: 25, aperture: 0.42, exposure: 1.22, keyMult: 1.3, fillMult: 0.62, contrast: 1.11, sat: 1.14, halation: 1.9, liftMult: 0.48 },
    { role: 'close', timeSec: 18.2, pos: [6.8, 59.8, -66.5], look: [0.0, 56.5, -77.5], mm: 26, aperture: 0.5, exposure: 1.22, keyMult: 1.3, fillMult: 0.58, contrast: 1.12, sat: 1.14, halation: 1.95, liftMult: 0.48 },
  ],
  26: [
    { role: 'wide', timeSec: 1.9, pos: [0.0, 0.0, 9.55], look: [0.0, 0.0, 0.0], mm: 31, aperture: 0.015, exposure: 1.1, keyMult: 1.18, fillMult: 0.45, contrast: 1.05, sat: 1.0, halation: 1.1, liftMult: 0.0 },
    { role: 'hero', timeSec: 4.1, pos: [0.0, 0.04, 8.95], look: [0.0, 0.0, 0.0], mm: 31, aperture: 0.015, exposure: 1.1, keyMult: 1.2, fillMult: 0.45, contrast: 1.05, sat: 1.0, halation: 1.15, liftMult: 0.0 },
    { role: 'close', timeSec: 7.4, pos: [0.0, 0.0, 8.25], look: [0.0, 0.0, 0.0], mm: 31, aperture: 0.015, exposure: 1.1, keyMult: 1.2, fillMult: 0.45, contrast: 1.06, sat: 1.0, halation: 1.15, liftMult: 0.0 },
  ],
  27: [
    { role: 'wide', timeSec: 5.5, pos: [0.1, 4.9, -8.5], look: [0.2, 5.4, -17.5], mm: 26, aperture: 0.14, exposure: 1.06, keyMult: 1.18, fillMult: 0.55, contrast: 1.08, sat: 0.98, halation: 1.45, liftMult: 0.35 },
    { role: 'hero', timeSec: 12.6, pos: [0.0, 9.0, -18.4], look: [0.0, 11.2, -31.8], mm: 28, aperture: 0.12, exposure: 1.06, keyMult: 1.2, fillMult: 0.55, contrast: 1.08, sat: 0.98, halation: 1.45, liftMult: 0.35 },
    { role: 'close', timeSec: 18.0, pos: [0.0, 9.65, -19.6], look: [0.0, 11.45, -31.8], mm: 29, aperture: 0.1, exposure: 1.06, keyMult: 1.2, fillMult: 0.55, contrast: 1.08, sat: 0.98, halation: 1.45, liftMult: 0.35 },
  ],
  28: [
    { role: 'wide', timeSec: 3.5, pos: [-4.2, 1.32, 2.2], look: [0.0, 0.85, -9.8], mm: 24, aperture: 0.14, exposure: 1.14, keyMult: 1.18, fillMult: 0.6, contrast: 1.07, sat: 1.02, halation: 1.4, liftMult: 0.35 },
    { role: 'hero', timeSec: 8.4, pos: [2.75, 0.88, -1.6], look: [0.0, 0.68, -6.5], mm: 30, aperture: 0.16, exposure: 1.14, keyMult: 1.2, fillMult: 0.6, contrast: 1.07, sat: 1.02, halation: 1.4, liftMult: 0.35 },
    { role: 'close', timeSec: 22.8, pos: [0.0, 1.88, -11.2], look: [0.0, 1.88, -14.85], mm: 34, aperture: 0.06, exposure: 1.12, keyMult: 1.15, fillMult: 0.55, contrast: 1.08, sat: 1.02, halation: 1.35, liftMult: 0.3 },
  ],
};

export interface IntroLabelStillSpec {
  id: string;
  label: string;
  spec: FilmStillShotSpec;
}

export const INTRO_LABEL_STILL_PRESETS: readonly IntroLabelStillSpec[] = [
  {
    id: '01-empire-billboard',
    label: 'EMPIRE',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.36), pos: [0.0, 22.55, -250.5], look: [0.0, 22.8, -272.0], mm: 25, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.5, liftMult: 0.5 },
  },
  {
    id: '02-arg-management',
    label: 'ARG Management',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.40), pos: [0.0, 14.55, -280.5], look: [0.0, 14.8, -296.5], mm: 25, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.5, liftMult: 0.5 },
  },
  {
    id: '03-subway-supertube',
    label: 'Subway Supertube Side-Mount',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.48), pos: [-1.05, -6.0, -342.0], look: [-3.3, -6.1, -372.0], mm: 22, rollDeg: 17, aperture: 0.06, exposure: 1.14, keyMult: 1.2, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.5, liftMult: 0.5 },
  },
  {
    id: '03b-subway-train-close',
    label: 'Express Train Tunnel Pass (Side Chase)',
    spec: { role: 'close', timeSec: introTimeForSplineU(0.515), pos: [3.2, -5.85, -368.0], look: [0.0, -6.15, -392.0], mm: 26, aperture: 0.08, exposure: 1.14, keyMult: 1.22, fillMult: 0.68, contrast: 1.09, sat: 1.1, halation: 1.55, liftMult: 0.45 },
  },
  {
    id: '04-hollywood-sunshine-blimp',
    label: 'Hollywood Sunshine 3D Blimp (Scoreboard LED)',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.778), pos: [-1.8, 40.2, -611.5], look: [-0.8, 40.2, -640.0], mm: 24, aperture: 0.04, exposure: 1.14, keyMult: 1.2, fillMult: 0.72, contrast: 1.08, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  },
  {
    id: '05-alexander-clark-exec-prod',
    label: 'Executive Produced by Alexander Clark',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.80), pos: [0.0, 13.55, -647.0], look: [0.0, 13.8, -666.5], mm: 25, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.7, contrast: 1.09, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  },
  {
    id: '06-arena-stage-lotty',
    label: 'Grounded Lotty Arena & Crowd Surf',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.825), pos: [4.8, 3.8, -671.0], look: [0.0, 2.6, -676.0], mm: 24, aperture: 0.16, exposure: 1.16, keyMult: 1.22, fillMult: 0.7, contrast: 1.09, sat: 1.12, halation: 1.65, liftMult: 0.5 },
  },
  {
    id: '07-lottydarko',
    label: 'lottydarko',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.85), pos: [-4.2, 4.95, -686.5], look: [-4.2, 5.2, -701.0], mm: 26, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.7, contrast: 1.09, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  },
  {
    id: '08-directed-by-jolaade-adeleye',
    label: 'Directed by Jolaade Adeleye',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.865), pos: [4.2, 4.95, -701.5], look: [4.2, 5.2, -716.5], mm: 25, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.7, contrast: 1.09, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  },
  {
    id: '09-written-and-composed-by-lottydarko',
    label: 'Written and Composed by lottydarko',
    spec: { role: 'hero', timeSec: introTimeForSplineU(0.88), pos: [-4.2, 4.95, -718.5], look: [-4.2, 5.2, -734.0], mm: 25, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.7, contrast: 1.09, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  },
  {
    id: '10-vip-baddie-booth',
    label: 'VIP Dinner Booth Baddie',
    spec: { role: 'close', timeSec: introTimeForSplineU(0.898), pos: [3.65, 1.95, -737.4], look: [5.95, 1.48, -740.8], mm: 28, aperture: 0.24, exposure: 1.18, keyMult: 1.24, fillMult: 0.72, contrast: 1.1, sat: 1.12, halation: 1.65, liftMult: 0.5 },
  },
  {
    id: '11-basketball-hoops',
    label: 'Streetball Arena Hoops',
    spec: { role: 'wide', timeSec: introTimeForSplineU(0.912), pos: [4.6, 2.7, -749.0], look: [0.0, 2.6, -760.0], mm: 24, aperture: 0.14, exposure: 1.14, keyMult: 1.2, fillMult: 0.72, contrast: 1.09, sat: 1.12, halation: 1.6, liftMult: 0.5 },
  },
  {
    id: '12-raindrops-in-the-night',
    label: 'Raindrops in the Night',
    spec: { role: 'wide', timeSec: introTimeForSplineU(0.935), pos: [0.0, 11.4, -761.5], look: [0.0, 12.2, -786.0], mm: 23, aperture: 0.04, exposure: 1.12, keyMult: 1.2, fillMult: 0.72, contrast: 1.09, sat: 1.12, halation: 1.55, liftMult: 0.5 },
  },
  {
    id: '13-computer-screen',
    label: 'Dark-World Computer Screen Workstation',
    spec: { role: 'wide', timeSec: introTimeForSplineU(0.985), pos: [0.0, 2.0, -804.8], look: [0.0, 1.92, -812.0], mm: 30, aperture: 0.08, exposure: 1.14, keyMult: 1.18, fillMult: 0.5, contrast: 1.09, sat: 1.04, halation: 1.45, liftMult: 0.3 },
  },
];

export const LOWRIDER_PROOF_STILL_PRESETS: readonly IntroLabelStillSpec[] = [
  {
    id: '01-hero-three-quarter',
    label: 'Hero 3/4 Obsidian Lowrider + Rain Asphalt',
    spec: { role: 'hero', timeSec: 4.5, pos: [2.75, 0.88, -1.6], look: [0.0, 0.68, -6.5], mm: 30, aperture: 0.14, exposure: 1.14, keyMult: 1.2, fillMult: 0.6, contrast: 1.07, sat: 1.02, halation: 1.4, liftMult: 0.35 },
  },
  {
    id: '02-wheel-whitewall-side',
    label: 'Wire Wheel & Whitewall Tire Grounding',
    spec: { role: 'close', timeSec: 7.2, pos: [2.35, 0.42, -5.8], look: [0.85, 0.36, -6.4], mm: 42, aperture: 0.18, exposure: 1.14, keyMult: 1.2, fillMult: 0.6, contrast: 1.07, sat: 1.02, halation: 1.35, liftMult: 0.35 },
  },
  {
    id: '03-chrome-curve-close',
    label: 'Sculpted Fender Curve & Wet Clearcoat',
    spec: { role: 'close', timeSec: 10.4, pos: [-2.1, 0.96, -3.2], look: [0.0, 0.72, -6.2], mm: 46, aperture: 0.16, exposure: 1.14, keyMult: 1.22, fillMult: 0.58, contrast: 1.08, sat: 1.02, halation: 1.35, liftMult: 0.35 },
  },
  {
    id: '04-rear-crowd-skyscrapers',
    label: 'Rear 3/4 Pack + Sidewalk Crowd + Towers',
    spec: { role: 'wide', timeSec: 14.0, pos: [-3.9, 1.38, -21.2], look: [0.0, 1.15, -10.5], mm: 24, aperture: 0.12, exposure: 1.14, keyMult: 1.18, fillMult: 0.6, contrast: 1.07, sat: 1.02, halation: 1.4, liftMult: 0.35 },
  },
  {
    id: '05-seam-t0-vs-t24',
    label: 'Seamless Belt Loop Check (t=0.0 vs t=24.0)',
    spec: { role: 'wide', timeSec: 24.0, pos: [-3.8, 1.18, 1.4], look: [0.0, 0.88, -9.5], mm: 28, aperture: 0.14, exposure: 1.14, keyMult: 1.18, fillMult: 0.6, contrast: 1.07, sat: 1.02, halation: 1.4, liftMult: 0.35 },
  },
  {
    id: '06-computer-screen-ending',
    label: 'Computer Screen Title Blend (Zero Eye Window)',
    spec: { role: 'close', timeSec: 22.8, pos: [0.0, 1.88, -11.2], look: [0.0, 1.88, -14.85], mm: 34, aperture: 0.06, exposure: 1.12, keyMult: 1.15, fillMult: 0.55, contrast: 1.08, sat: 1.02, halation: 1.35, liftMult: 0.3 },
  },
];

export interface ThumbnailSpec {
  id: string;
  sceneId: SceneId;
  slug: string;
  spec16x9: FilmStillShotSpec;
  spec1x1: FilmStillShotSpec;
  spec9x16: FilmStillShotSpec;
}

// Top 5 signature thumbnail candidates:
// 16 Army at Dusk, 17 Red Monarch Room, 2 Levitation, 1 Eye Room, 15 Speaker Room
export const THUMBNAIL_PRESETS: readonly ThumbnailSpec[] = [
  {
    id: 'army-dusk',
    sceneId: 16,
    slug: '16-army-at-dusk',
    spec16x9: { role: 'wide', timeSec: 78.2, pos: [0, 2.25, 1.05], look: [0, 1.62, -12.0], mm: 27, aperture: 0.25, exposure: 1.22, keyMult: 1.32, fillMult: 0.44, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
    spec1x1: { role: 'hero', timeSec: 78.2, pos: [-0.24, 1.68, -0.52], look: [0, 1.48, -9.5], mm: 38, aperture: 0.38, exposure: 1.24, keyMult: 1.32, fillMult: 0.44, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
    spec9x16: { role: 'hero', timeSec: 78.2, pos: [0.05, 1.72, -1.35], look: [0, 1.48, -10.5], mm: 34, aperture: 0.34, exposure: 1.24, keyMult: 1.32, fillMult: 0.44, contrast: 1.14, halation: 2.05, liftMult: 0.42 },
  },
  {
    id: 'red-monarch-room',
    sceneId: 17,
    slug: '17-red-monarch-room',
    spec16x9: { role: 'hero', timeSec: 78.0, pos: [1.55, 1.5, 0.2], look: [0, 1.12, 0.85], mm: 36, aperture: 0.4, exposure: 1.22, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, halation: 2.15, liftMult: 0.0 },
    spec1x1: { role: 'close', timeSec: 78.0, pos: [-0.46, 1.42, 0.26], look: [0, 1.15, 1.04], mm: 50, aperture: 0.5, exposure: 1.24, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, halation: 2.15, liftMult: 0.0 },
    spec9x16: { role: 'hero', timeSec: 78.0, pos: [1.15, 1.58, -0.18], look: [0, 1.14, 0.92], mm: 34, aperture: 0.42, exposure: 1.24, keyMult: 1.3, fillMult: 0.42, contrast: 1.14, halation: 2.15, liftMult: 0.0 },
  },
  {
    id: 'levitation',
    sceneId: 2,
    slug: '02-levitation',
    spec16x9: { role: 'hero', timeSec: 78.0, pos: [2.62, 1.42, -0.15], look: [0, 1.16, -0.35], mm: 27, aperture: 0.3, exposure: 1.42, keyMult: 1.42, fillMult: 0.82, contrast: 1.1, halation: 1.7, liftMult: 0.86 },
    spec1x1: { role: 'hero', timeSec: 78.0, pos: [2.42, 1.38, -0.35], look: [0, 1.18, -0.35], mm: 28, aperture: 0.34, exposure: 1.42, keyMult: 1.42, fillMult: 0.82, contrast: 1.1, halation: 1.75, liftMult: 0.86 },
    spec9x16: { role: 'wide', timeSec: 78.0, pos: [2.35, 1.44, -0.35], look: [0, 1.16, -0.35], mm: 26, aperture: 0.32, exposure: 1.42, keyMult: 1.42, fillMult: 0.82, contrast: 1.1, halation: 1.75, liftMult: 0.86 },
  },
  {
    id: 'eye-room',
    sceneId: 1,
    slug: '01-eye-room',
    spec16x9: { role: 'wide', timeSec: 78.2, pos: [0, 1.72, 5.6], look: [0, 2.08, -1.2], mm: 30, aperture: 0.28, exposure: 1.28, keyMult: 1.32, fillMult: 0.35, contrast: 1.14, halation: 2.15, liftMult: 0.18 },
    spec1x1: { role: 'hero', timeSec: 78.2, pos: [0.42, 1.66, 2.65], look: [0, 1.72, -0.5], mm: 40, aperture: 0.44, exposure: 1.28, keyMult: 1.32, fillMult: 0.35, contrast: 1.14, halation: 2.15, liftMult: 0.18 },
    spec9x16: { role: 'wide', timeSec: 78.2, pos: [0, 1.68, 4.4], look: [0, 1.98, -1.0], mm: 32, aperture: 0.35, exposure: 1.28, keyMult: 1.32, fillMult: 0.35, contrast: 1.14, halation: 2.15, liftMult: 0.18 },
  },
  {
    id: 'speaker-room',
    sceneId: 15,
    slug: '15-speaker-room',
    spec16x9: { role: 'wide', timeSec: 78.0, pos: [0, 2.25, 8.8], look: [0, 2.3, -4.0], mm: 24, aperture: 0.25, exposure: 1.24, keyMult: 1.32, fillMult: 0.55, contrast: 1.14, sat: 0.96, halation: 2.15, liftMult: 0.45 },
    spec1x1: { role: 'hero', timeSec: 78.0, pos: [-1.1, 1.54, 4.2], look: [0, 1.75, -2.5], mm: 36, aperture: 0.42, exposure: 1.24, keyMult: 1.32, fillMult: 0.52, contrast: 1.14, sat: 0.96, halation: 2.15, liftMult: 0.44 },
    spec9x16: { role: 'wide', timeSec: 78.0, pos: [0, 2.1, 7.6], look: [0, 2.35, -3.5], mm: 28, aperture: 0.34, exposure: 1.24, keyMult: 1.32, fillMult: 0.54, contrast: 1.14, sat: 0.96, halation: 2.15, liftMult: 0.44 },
  },
];

async function canvasToPngUint8(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))),
      'image/png',
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function sceneSlug(id: SceneId, title: string): string {
  const num = String(id).padStart(2, '0');
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${num}-${clean}`;
}

export async function exportSceneStills3Pack(
  stage: RoomStage,
  assets: AssetStore,
  sceneId: SceneId,
): Promise<string> {
  const specs = FILM_STILL_PRESETS[sceneId];
  const meta = SCENES.find((s) => s.id === sceneId);
  const slug = sceneSlug(sceneId, meta?.title ?? `scene-${sceneId}`);
  const entries: ZipEntryInput[] = [];

  for (const spec of specs) {
    const song = evaluateSongState(spec.timeSec);
    const cv = stage.renderSupersampledStill({
      width: 1440,
      height: 1080,
      song,
      assets,
      stillSpec: spec,
    });
    entries.push({
      name: `${slug}-${spec.role}.png`,
      data: await canvasToPngUint8(cv),
    });
  }

  const zipBlob = createZipBlob(entries);
  const filename = `raindrops-stills-${slug}.zip`;
  triggerBlobDownload(zipBlob, filename);
  return filename;
}

export async function exportAllStillsContactSheetAndZip(params: {
  stage: RoomStage;
  assets: AssetStore;
  createSimulation: (id: SceneId) => RoomSimulation;
  restoreSceneId: SceneId;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}): Promise<{ sheetFilename: string; zipFilename: string }> {
  const { stage, assets, createSimulation, restoreSceneId, signal, onProgress } = params;

  const totalFrames = SCENES.length * 3;
  const cols = 6;
  const cellW = 480;
  const cellH = 360;
  const gap = 14;
  const rows = Math.ceil(totalFrames / cols);

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = cols * cellW + (cols + 1) * gap;
  sheetCanvas.height = rows * cellH + (rows + 1) * gap;
  const sCtx = sheetCanvas.getContext('2d');
  if (!sCtx) throw new Error('Could not create contact sheet canvas.');
  sCtx.fillStyle = '#060608';
  sCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

  const entries: ZipEntryInput[] = [];
  let frameIdx = 0;

  try {
    for (const sc of SCENES) {
      if (signal.aborted) throw new DOMException('Render canceled', 'AbortError');
      if (stage.getActiveSceneId() !== sc.id) {
        stage.activateScene(sc.id, () => createSimulation(sc.id), assets);
      }

      const specs = FILM_STILL_PRESETS[sc.id];
      const slug = sceneSlug(sc.id, sc.title);

      for (const spec of specs) {
        if (signal.aborted) throw new DOMException('Render canceled', 'AbortError');

        onProgress({
          phase: 'rendering',
          frame: frameIdx + 1,
          totalFrames,
          timeSec: spec.timeSec,
          percent: Math.round(((frameIdx + 1) / totalFrames) * 94),
          sceneId: sc.id,
          statusText: `2x Still ${frameIdx + 1}/${totalFrames} · ${sc.id}. ${sc.title} (${spec.role})`,
        });

        const song = evaluateSongState(spec.timeSec);
        const stillCv = stage.renderSupersampledStill({
          width: 1440,
          height: 1080,
          song,
          assets,
          stillSpec: spec,
        });

        const col = frameIdx % cols;
        const row = Math.floor(frameIdx / cols);
        const dx = gap + col * (cellW + gap);
        const dy = gap + row * (cellH + gap);
        sCtx.drawImage(stillCv, dx, dy, cellW, cellH);

        entries.push({
          name: `${slug}/${slug}-${spec.role}.png`,
          data: await canvasToPngUint8(stillCv),
        });

        frameIdx++;
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress({
      phase: 'muxing',
      frame: totalFrames,
      totalFrames,
      timeSec: 0,
      percent: 98,
      sceneId: restoreSceneId,
      statusText: `Packing ${totalFrames}-frame Contact Sheet & ZIP...`,
    });

    const sheetBlob = await new Promise<Blob>((resolve, reject) => {
      sheetCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Contact sheet PNG failed'))),
        'image/png',
      );
    });
    const sheetFilename = 'raindrops-contact-sheet.png';
    triggerBlobDownload(sheetBlob, sheetFilename);

    const zipBlob = createZipBlob(entries);
    const zipFilename = `raindrops-film-stills-${totalFrames}.zip`;
    window.setTimeout(() => {
      triggerBlobDownload(zipBlob, zipFilename);
    }, 350);

    return { sheetFilename, zipFilename };
  } finally {
    if (stage.getActiveSceneId() !== restoreSceneId) {
      stage.activateScene(restoreSceneId, () => createSimulation(restoreSceneId), assets);
    }
  }
}

export async function exportLowriderProofPack(params: {
  stage: RoomStage;
  assets: AssetStore;
  createSimulation: (id: SceneId) => RoomSimulation;
  restoreSceneId: SceneId;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}): Promise<{ sheetFilename: string; zipFilename: string }> {
  const { stage, assets, createSimulation, restoreSceneId, signal, onProgress } = params;

  const totalFrames = LOWRIDER_PROOF_STILL_PRESETS.length;
  const cols = 3;
  const rows = Math.ceil(totalFrames / cols);
  const cellW = 640;
  const cellH = 480;
  const gap = 16;

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = cols * cellW + (cols + 1) * gap;
  sheetCanvas.height = rows * cellH + (rows + 1) * gap;
  const sCtx = sheetCanvas.getContext('2d');
  if (!sCtx) throw new Error('Could not create Lowrider proof sheet canvas.');
  sCtx.fillStyle = '#050506';
  sCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

  const entries: ZipEntryInput[] = [];

  try {
    if (stage.getActiveSceneId() !== 28) {
      stage.activateScene(28, () => createSimulation(28), assets);
    }

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new DOMException('Render canceled', 'AbortError');
      const item = LOWRIDER_PROOF_STILL_PRESETS[i];

      onProgress({
        phase: 'rendering',
        frame: i + 1,
        totalFrames,
        timeSec: item.spec.timeSec,
        percent: Math.round(((i + 1) / totalFrames) * 94),
        sceneId: 28,
        statusText: `Lowrider Proof ${i + 1}/${totalFrames} · ${item.label}`,
      });

      const song = evaluateSongState(item.spec.timeSec);
      const stillCv = stage.renderSupersampledStill({
        width: 1440,
        height: 1080,
        song,
        assets,
        stillSpec: item.spec,
      });

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = gap + col * (cellW + gap);
      const dy = gap + row * (cellH + gap);
      sCtx.drawImage(stillCv, dx, dy, cellW, cellH);

      entries.push({
        name: `${item.id}.png`,
        data: await canvasToPngUint8(stillCv),
      });
      await new Promise((r) => setTimeout(r, 0));
    }

    const sheetBlob = await new Promise<Blob>((resolve, reject) => {
      sheetCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Lowrider proof sheet PNG failed'))),
        'image/png',
      );
    });
    const sheetFilename = 'raindrops-lowrider-proof-sheet.png';
    triggerBlobDownload(sheetBlob, sheetFilename);

    const zipBlob = createZipBlob(entries);
    const zipFilename = 'raindrops-lowrider-proof-stills.zip';
    window.setTimeout(() => {
      triggerBlobDownload(zipBlob, zipFilename);
    }, 350);

    return { sheetFilename, zipFilename };
  } finally {
    if (stage.getActiveSceneId() !== restoreSceneId) {
      stage.activateScene(restoreSceneId, () => createSimulation(restoreSceneId), assets);
    }
  }
}

export async function exportIntroLabelStillsPack(params: {
  stage: RoomStage;
  assets: AssetStore;
  createSimulation: (id: SceneId) => RoomSimulation;
  restoreSceneId: SceneId;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}): Promise<{ sheetFilename: string; zipFilename: string }> {
  const { stage, assets, createSimulation, restoreSceneId, signal, onProgress } = params;

  const totalFrames = INTRO_LABEL_STILL_PRESETS.length;
  const cols = 3;
  const rows = Math.ceil(totalFrames / cols);
  const cellW = 640;
  const cellH = 480;
  const gap = 16;

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = cols * cellW + (cols + 1) * gap;
  sheetCanvas.height = rows * cellH + (rows + 1) * gap;
  const sCtx = sheetCanvas.getContext('2d');
  if (!sCtx) throw new Error('Could not create intro label proof sheet canvas.');
  sCtx.fillStyle = '#050506';
  sCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

  const entries: ZipEntryInput[] = [];

  try {
    if (stage.getActiveSceneId() !== 24) {
      stage.activateScene(24, () => createSimulation(24), assets);
    }

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new DOMException('Render canceled', 'AbortError');
      const item = INTRO_LABEL_STILL_PRESETS[i];

      onProgress({
        phase: 'rendering',
        frame: i + 1,
        totalFrames,
        timeSec: item.spec.timeSec,
        percent: Math.round(((i + 1) / totalFrames) * 94),
        sceneId: 24,
        statusText: `Intro Label Still ${i + 1}/${totalFrames} · ${item.label}`,
      });

      const song = evaluateSongState(item.spec.timeSec);
      const stillCv = stage.renderSupersampledStill({
        width: 1440,
        height: 1080,
        song,
        assets,
        stillSpec: item.spec,
      });

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = gap + col * (cellW + gap);
      const dy = gap + row * (cellH + gap);
      sCtx.drawImage(stillCv, dx, dy, cellW, cellH);

      entries.push({
        name: `${item.id}.png`,
        data: await canvasToPngUint8(stillCv),
      });
      await new Promise((r) => setTimeout(r, 0));
    }

    const sheetBlob = await new Promise<Blob>((resolve, reject) => {
      sheetCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Intro label proof sheet PNG failed'))),
        'image/png',
      );
    });
    const sheetFilename = 'raindrops-intro-labels-sheet.png';
    triggerBlobDownload(sheetBlob, sheetFilename);

    const zipBlob = createZipBlob(entries);
    const zipFilename = 'raindrops-intro-label-stills.zip';
    window.setTimeout(() => {
      triggerBlobDownload(zipBlob, zipFilename);
    }, 350);

    return { sheetFilename, zipFilename };
  } finally {
    if (stage.getActiveSceneId() !== restoreSceneId) {
      stage.activateScene(restoreSceneId, () => createSimulation(restoreSceneId), assets);
    }
  }
}

export async function exportThumbnailsPack(params: {
  stage: RoomStage;
  assets: AssetStore;
  createSimulation: (id: SceneId) => RoomSimulation;
  restoreSceneId: SceneId;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}): Promise<string> {
  const { stage, assets, createSimulation, restoreSceneId, signal, onProgress } = params;

  const formats: { folder: string; w: number; h: number; pick: (t: ThumbnailSpec) => FilmStillShotSpec }[] = [
    { folder: '1280x720-vevo', w: 1280, h: 720, pick: (t) => t.spec16x9 },
    { folder: '1080x1080-square', w: 1080, h: 1080, pick: (t) => t.spec1x1 },
    { folder: '1080x1920-vertical', w: 1080, h: 1920, pick: (t) => t.spec9x16 },
  ];

  const totalFrames = THUMBNAIL_PRESETS.length * formats.length;
  const entries: ZipEntryInput[] = [];
  let done = 0;

  try {
    for (const item of THUMBNAIL_PRESETS) {
      if (signal.aborted) throw new DOMException('Render canceled', 'AbortError');
      if (stage.getActiveSceneId() !== item.sceneId) {
        stage.activateScene(item.sceneId, () => createSimulation(item.sceneId), assets);
      }

      for (const fmt of formats) {
        if (signal.aborted) throw new DOMException('Render canceled', 'AbortError');
        const spec = fmt.pick(item);

        onProgress({
          phase: 'rendering',
          frame: done + 1,
          totalFrames,
          timeSec: spec.timeSec,
          percent: Math.round(((done + 1) / totalFrames) * 96),
          sceneId: item.sceneId,
          statusText: `Thumbnail ${done + 1}/${totalFrames} · ${item.slug} (${fmt.w}x${fmt.h})`,
        });

        const song = evaluateSongState(spec.timeSec);
        const cv = stage.renderSupersampledStill({
          width: fmt.w,
          height: fmt.h,
          song,
          assets,
          stillSpec: spec,
        });

        entries.push({
          name: `${fmt.folder}/${item.slug}-${fmt.w}x${fmt.h}.png`,
          data: await canvasToPngUint8(cv),
        });
        done++;
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const zipBlob = createZipBlob(entries);
    const filename = 'raindrops-thumbnails-pack.zip';
    triggerBlobDownload(zipBlob, filename);
    return filename;
  } finally {
    if (stage.getActiveSceneId() !== restoreSceneId) {
      stage.activateScene(restoreSceneId, () => createSimulation(restoreSceneId), assets);
    }
  }
}
