import * as THREE from 'three';
import { BAR_INTERVAL, SceneId, SongState, easeInOutCubic } from './songMap';
import { applyCraneCameraOrientation } from './craneRig';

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
  /** Telescoping robotic-arm crane: posA/posB are head positions reached
   *  from this fixed floor base by boom swing + lift + telescope. */
  crane?: { base: [number, number, number] };
  /** Smooth camera roll range in degrees (supports 0 -> 180 upside-down crane inversions). */
  rollDeg?: [number, number];
  /** Floating 2nd-person spinning counter-orbit that locks onto partnerA and steals lock onto partnerB as they cross. */
  partnerCross?: {
    partnerA: [number, number, number];
    partnerB: [number, number, number];
    radius?: number;
    height?: number;
    sweepDeg?: number;
  };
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

export interface CrashZoomEvent {
  atSec: number;
  mult: number;
  inSec?: number;
  holdSec?: number;
  outSec?: number;
}

export function evaluateCrashZoomMultiplier(
  t: number,
  events: readonly CrashZoomEvent[],
): number {
  let peak = 1;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const inS = ev.inSec ?? 0.34;
    const holdS = ev.holdSec ?? 1.55;
    const outS = ev.outSec ?? 0.48;
    const tInEnd = ev.atSec + inS;
    const tHoldEnd = tInEnd + holdS;
    const tOutEnd = tHoldEnd + outS;
    if (t < ev.atSec || t > tOutEnd) continue;

    let m = 1;
    if (t < tInEnd) {
      const u = (t - ev.atSec) / Math.max(0.05, inS);
      const ease = 1 - Math.pow(1 - u, 3.2);
      const settle = u > 0.55 ? Math.sin(u * Math.PI) * 0.06 : 0;
      m = 1 + (ev.mult - 1) * (ease + settle);
    } else if (t < tHoldEnd) {
      m = ev.mult;
    } else if (outS > 0.01) {
      const u = (t - tHoldEnd) / outS;
      const ease = u * u * (3 - 2 * u);
      m = ev.mult + (1 - ev.mult) * ease;
    }
    if (m > peak) peak = m;
  }
  return peak;
}

const SCENE_11_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 21.8, mult: 2.1, holdSec: 1.6 },
  { atSec: 53.5, mult: 2.2, holdSec: 1.5 },
  { atSec: 77.6, mult: 2.35, holdSec: 1.75 },
  { atSec: 132.0, mult: 2.15, holdSec: 1.6 },
  { atSec: 184.5, mult: 2.2, holdSec: 1.55 },
];

const _clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
// Smootherstep: zero velocity AND zero acceleration at both ends — a heavy
// boom spooling up and braking, never a linear slide.
const _smoother = (v: number) => { const u = _clamp01(v); return u * u * u * (u * (u * 6 - 15) + 10); };

/**
 * Expensive telescoping robotic-arm crane, simulated per axis from a fixed
 * base: azimuth swing leads, boom lift follows ~4% later, telescope
 * (reach) ~8% later — the stagger real multi-axis heads show — each with
 * inertia easing, hard axis limits (swing delta, elevation, reach), and a
 * few-centimetre damped settle as the boom brakes. The head itself holds
 * the subject (look point, slightly delayed) in the caller. No handheld
 * breath or dolly-leg overlay rides on a crane shot.
 */
export function roboticCranePosition(shot: CameraShot, rawU: number, out: THREE.Vector3): boolean {
  if (!shot.crane) return false;
  const [bx, by, bz] = shot.crane.base;
  const axis = (p: [number, number, number]) => {
    const x = p[0] - bx, y = p[1] - by, z = p[2] - bz;
    const reach = THREE.MathUtils.clamp(Math.hypot(x, y, z), 1.2, 15);
    return {
      az: Math.atan2(x, z),
      el: THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(y / Math.max(0.001, Math.hypot(x, y, z)), -1, 1)), -0.08, 1.15),
      reach,
    };
  };
  const a = axis(shot.posA), b = axis(shot.posB);
  let dAz = b.az - a.az;
  while (dAz > Math.PI) dAz -= Math.PI * 2;
  while (dAz < -Math.PI) dAz += Math.PI * 2;
  dAz = THREE.MathUtils.clamp(dAz, -1.8, 1.8); // boom swing limit per move
  const u = _clamp01(rawU);
  const az = a.az + dAz * _smoother(u / 0.97);
  let el = THREE.MathUtils.lerp(a.el, b.el, _smoother((u - 0.04) / 0.92));
  const reach = THREE.MathUtils.lerp(a.reach, b.reach, _smoother((u - 0.08) / 0.88));
  if (u > 0.86 && u < 1) { // damped boom settle, centimetres only
    const w = (u - 0.86) / 0.14;
    el += Math.sin(w * Math.PI * 2) * (1 - w) * 0.004;
  }
  out.set(
    bx + Math.sin(az) * Math.cos(el) * reach,
    by + Math.sin(el) * reach,
    bz + Math.cos(az) * Math.cos(el) * reach,
  );
  return true;
}

const SCENE_SEQUENCES: Record<SceneId, CameraShot[]> = {
  // 1. THE EYE ROOM — wide dominates, energetic 4-8s tracking, orbital 1:18 reveal
  1: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 30, posA: [0, 1.38, 7.6], posB: [0.4, 1.44, 6.4], lookA: [0, 2.25, -1.5], lookB: [0, 2.35, -1.5], aperture: 0 },
    { startBar: 4, endBar: 8, focalMm: 32, posA: [-2.4, 1.42, 6.4], posB: [2.2, 1.48, 6.2], lookA: [0, 2.1, -1.0], lookB: [0, 2.2, -1.0], aperture: 0 },
    { startBar: 8, endBar: 13, focalMm: 35, focalMmB: 44, posA: [-1.8, 0.72, 4.9], posB: [0.4, 1.15, 4.1], lookA: [0, 2.2, -1.4], lookB: [0, 2.4, -1.4], aperture: 0 },
    { startBar: 13, endBar: 18, focalMm: 28, focalMmB: 35, posA: [2.8, 1.5, 5.8], posB: [-1.8, 1.5, 5.2], lookA: [0, 1.85, 0.2], lookB: [0, 1.85, 0.2], aperture: 0 },
    { startBar: 18, endBar: 23, focalMm: 45, focalMmB: 58, posA: [1.1, 1.52, 4.2], posB: [-0.6, 1.56, 3.3], lookA: [0, 1.55, 0.4], lookB: [0, 1.58, 0.4], aperture: 0 },
    { startBar: 23, endBar: 27, focalMm: 26, posA: [-3.2, 2.5, 5.2], posB: [2.8, 2.2, 4.9], lookA: [0, 2.0, -0.5], lookB: [0, 2.1, -0.5], aperture: 0 },
    { startBar: 27, endBar: 30, focalMm: 65, focalMmB: 85, posA: [0.85, 2.55, 2.6], posB: [0.35, 2.75, 2.0], lookA: [0, 2.85, -1.65], lookB: [0, 2.85, -1.65], aperture: 0 },
    { startBar: 30, endBar: 32, focalMm: 28, focalMmB: 35, posA: [-2.6, 0.68, 4.4], posB: [2.4, 0.85, 3.8], lookA: [0, 2.1, -0.8], lookB: [0, 2.3, -0.8], aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 38, posA: [0, 1.65, 4.2], posB: [0, 1.68, 3.6], lookA: [0, 1.8, -0.5], lookB: [0, 1.8, -0.5], orbitDeg: [0, 190], orbitCenter: [0, 0, 0.6], aperture: 0 },
    { startBar: 35, endBar: 43, focalMm: 32, posA: [-2.4, 2.35, 5.8], posB: [2.1, 1.9, 5.4], lookA: [0, 2.1, -1.2], lookB: [0, 2.0, -1.2], aperture: 0 },
    { startBar: 43, endBar: 52, focalMm: 26, focalMmB: 34, posA: [2.6, 1.35, 6.2], posB: [-2.2, 1.5, 5.8], lookA: [0, 2.0, -1.2], lookB: [0, 2.1, -1.2], aperture: 0 },
    { startBar: 52, endBar: 61, focalMm: 78, focalMmB: 92, posA: [-0.28, 1.66, 2.45], posB: [0.18, 1.64, 2.05], lookA: [0, 1.62, 1.2], lookB: [0, 1.62, 1.2], aperture: 0 },
    { startBar: 61, endBar: 72, focalMm: 34, posA: [1.6, 1.48, 5.2], posB: [-1.4, 1.52, 4.8], lookA: [0, 2.2, -1.4], lookB: [0, 2.3, -1.4], aperture: 0 },
    { startBar: 72, endBar: 79, focalMm: 45, focalMmB: 32, posA: [1.1, 1.45, 4.1], posB: [-0.8, 1.5, 4.8], lookA: [0, 2.1, -1.4], lookB: [0, 2.2, -1.4], aperture: 0 },
    { startBar: 79, endBar: 84, focalMm: 24, focalMmB: 28, posA: [-1.4, 1.42, 7.0], posB: [1.2, 1.42, 6.4], lookA: [0, 2.4, -1.65], lookB: [0, 2.4, -1.65], aperture: 0 },
    { startBar: 84, endBar: 96, focalMm: 72, focalMmB: 92, posA: [0, 2.55, 3.1], posB: [0, 2.82, 1.75], lookA: [0, 2.85, -1.65], lookB: [0, 2.85, -1.65], aperture: 0 },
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

  // 3. THE CLONE ROOM — robotic crane (base front-centre, ceiling 3.55 so boom tops ~3.05) reveals the 5x9 grid, cut with 2nd-person partner-crossover spins & crane inversions
  3: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2, 3, 5.4], posB: [0, 1.55, 5], lookA: [0, 0.75, -3.2], lookB: [0, 1.35, -2.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-2.3, 1.52, 4.3], posB: [2.2, 1.5, 4], lookA: [0, 1.35, -2.2], lookB: [0, 1.35, -2.2], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [1.7, 0.75, 4.2], posB: [-1.1, 1.56, 2.7], lookA: [0, 1.45, -0.6], lookB: [0, 1.45, -0.6], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.1, 1.58, 2.6], posB: [2, 2.95, 5.2], lookA: [0, 1.45, -0.6], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, rollDeg: [0, 180], aperture: 0 }, // crane up/out + upside down
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [0.7, 3.05, 3.6], posB: [-2, 3, 5.4], lookA: [0, 0.75, -3.2], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, rollDeg: [180, 0], aperture: 0 }, // inverted -> upright boom swing
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 42, posA: [2.1, 1.52, 3.4], posB: [-1.4, 1.56, 2.6], lookA: [-0.98, 1.48, -1.35], lookB: [0.98, 1.48, -1.35], partnerCross: { partnerA: [-0.98, 1.48, -1.35], partnerB: [0.98, 1.48, -1.35], radius: 2.35, height: 1.56, sweepDeg: 210 }, aperture: 0.1 }, // 2nd-person spinning partner steal
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-1.7, 0.68, 4.5], posB: [0.7, 3.05, 3.6], lookA: [0, 1.45, -0.6], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.1, 1.56, 2.7], posB: [1.7, 0.75, 4.2], lookA: [0, 1.45, -0.6], lookB: [0, 1.45, -0.6], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 25, focalMmB: 27, posA: [-2, 0.8, 4.4], posB: [1.6, 3.05, 5], lookA: [0, 1.45, -0.6], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // 1:18 low-to-high boom swing, whole grid
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2, 2.95, 5.2], posB: [0, 1.55, 5], lookA: [0, 0.75, -3.2], lookB: [0, 1.35, -2.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [2.2, 1.5, 4], posB: [-2.3, 1.52, 4.3], lookA: [0, 1.35, -2.2], lookB: [0, 1.35, -2.2], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2, 3, 5.4], posB: [0.7, 3.05, 3.6], lookA: [0, 0.75, -3.2], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.1, 1.58, 2.6], posB: [-1.1, 1.56, 2.7], lookA: [0, 1.45, -0.6], lookB: [0, 1.45, -0.6], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.38, 1.62, 1.55], posB: [0.34, 1.62, 1.45], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [0.7, 3.05, 3.6], posB: [2, 2.95, 5.2], lookA: [0, 0.75, -3.2], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [0.34, 1.62, 1.45], posB: [-0.38, 1.62, 1.55], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 36, posA: [-1.7, 1.48, 3.4], posB: [1.7, 1.52, 3.1], lookA: [0.98, 1.48, -2.7], lookB: [-0.98, 1.48, -1.35], partnerCross: { partnerA: [0.98, 1.48, -2.7], partnerB: [-0.98, 1.48, -1.35], radius: 2.4, height: 1.52, sweepDeg: -200 }, aperture: 0.06 }, // 2nd-person spinning crossover steal
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-2.3, 1.52, 4.3], posB: [-2, 3, 5.4], lookA: [0, 1.35, -2.2], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, rollDeg: [0, -180], aperture: 0 }, // crane up inverted
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2, 2.95, 5.2], posB: [1.1, 1.58, 2.6], lookA: [0, 0.75, -3.2], lookB: [0, 1.45, -0.6], crane: { base: [0, 0.55, 7.8] }, rollDeg: [-180, 0], aperture: 0.06 }, // descend push upright
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.1, 1.56, 2.7], posB: [2.2, 1.5, 4], lookA: [0, 1.45, -0.6], lookB: [0, 1.35, -2.2], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [1.7, 0.75, 4.2], posB: [0.7, 3.05, 3.6], lookA: [0, 1.45, -0.6], lookB: [0, 0.75, -3.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2, 3, 5.4], posB: [0, 1.55, 5], lookA: [0, 0.75, -3.2], lookB: [0, 1.35, -2.2], crane: { base: [0, 0.55, 7.8] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [2.2, 1.5, 4], posB: [-1.1, 1.56, 2.7], lookA: [0, 1.35, -2.2], lookB: [0, 1.45, -0.6], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 74, focalMmB: 88, posA: [-0.38, 1.62, 1.6], posB: [-0.08, 1.61, 1.35], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.35 },
  ],

  // 4. THE AUTOPSY — high-oblique robotic crane offset from the surgical lamp, upside-down crane swings & watcher-to-patient 2nd-person crossover passes
  4: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2.6, 3.7, 3.4], posB: [0, 1.8, 4.5], lookA: [0, 0.95, -0.4], lookB: [0, 1.1, -0.3], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-2.4, 1.65, 3.6], posB: [2.4, 1.6, 3.4], lookA: [0, 1.1, -0.3], lookB: [0, 1.1, -0.3], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [2, 1, 3.1], posB: [-1.5, 1.55, 2.4], lookA: [0, 1.08, 0], lookB: [0, 1.08, 0], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.6, 1.5, 2.2], posB: [2.6, 3.6, 3.2], lookA: [0, 1.08, 0], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, rollDeg: [0, 180], aperture: 0 }, // crane up + inverted
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [0.9, 3.85, 1.9], posB: [-2.6, 3.7, 3.4], lookA: [0, 0.95, -0.4], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, rollDeg: [180, 0], aperture: 0 }, // high boom swing back upright
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [2.4, 1.6, 3.4], posB: [-1.5, 1.55, 2.4], lookA: [0, 1.1, -0.3], lookB: [0, 1.08, 0], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-1.9, 0.95, 3.4], posB: [0.9, 3.85, 1.9], lookA: [0, 1.08, 0], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.5, 1.55, 2.4], posB: [2, 1, 3.1], lookA: [0, 1.08, 0], lookB: [0, 1.08, 0], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 27, focalMmB: 30, posA: [0, 1.6, 3.9], posB: [0, 3.6, 3.7], lookA: [0, 1.08, 0], lookB: [0, 0.95, -0.4], orbitDeg: [-72, 72], orbitCenter: [0, 0, 0], aperture: 0 }, // 1:18 rising arc, clears lamp/side walls
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2.6, 3.6, 3.2], posB: [0, 1.8, 4.5], lookA: [0, 0.95, -0.4], lookB: [0, 1.1, -0.3], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [2.4, 1.6, 3.4], posB: [-2.4, 1.65, 3.6], lookA: [0, 1.1, -0.3], lookB: [0, 1.1, -0.3], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2.6, 3.7, 3.4], posB: [0.9, 3.85, 1.9], lookA: [0, 0.95, -0.4], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 38, focalMmB: 46, posA: [1.6, 1.5, 2.2], posB: [-1.5, 1.55, 2.4], lookA: [-0.95, 1.38, -0.75], lookB: [0.95, 1.38, -0.75], partnerCross: { partnerA: [-0.95, 1.38, -0.75], partnerB: [0.95, 1.38, -0.75], radius: 2.35, height: 1.52, sweepDeg: 185 }, aperture: 0.12 }, // 2nd-person spinning crossover steal
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.85, 1.5, 1.3], posB: [-0.35, 1.42, 1.15], lookA: [-0.62, 1.02, 0], lookB: [-0.62, 1.02, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [0.9, 3.85, 1.9], posB: [2.6, 3.6, 3.2], lookA: [0, 0.95, -0.4], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [-0.35, 1.42, 1.15], posB: [-0.85, 1.5, 1.3], lookA: [-0.62, 1.02, 0], lookB: [-0.62, 1.02, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-1.9, 0.95, 3.4], posB: [2, 1, 3.1], lookA: [0, 1.08, 0], lookB: [0, 1.08, 0], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-2.4, 1.65, 3.6], posB: [-2.6, 3.7, 3.4], lookA: [0, 1.1, -0.3], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, rollDeg: [0, -180], aperture: 0 }, // crane up inverted
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2.6, 3.6, 3.2], posB: [1.6, 1.5, 2.2], lookA: [0, 0.95, -0.4], lookB: [0, 1.08, 0], crane: { base: [0, 0.55, 6.2] }, rollDeg: [-180, 0], aperture: 0.06 }, // descend push upright
    { startBar: 76, endBar: 80, focalMm: 38, focalMmB: 30, posA: [-1.5, 1.55, 2.4], posB: [2.4, 1.6, 3.4], lookA: [0.95, 1.38, -0.75], lookB: [0, 1.08, 0], partnerCross: { partnerA: [0.95, 1.38, -0.75], partnerB: [0, 1.08, 0], radius: 2.35, height: 1.55, sweepDeg: -175 }, aperture: 0 }, // partner steal to surgical table
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [2, 1, 3.1], posB: [0.9, 3.85, 1.9], lookA: [0, 1.08, 0], lookB: [0, 0.95, -0.4], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2.6, 3.7, 3.4], posB: [0, 1.8, 4.5], lookA: [0, 0.95, -0.4], lookB: [0, 1.1, -0.3], crane: { base: [0, 0.55, 6.2] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [2.4, 1.6, 3.4], posB: [-1.5, 1.55, 2.4], lookA: [0, 1.1, -0.3], lookB: [0, 1.08, 0], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 34, focalMmB: 38, posA: [0.7, 1.9, 3.6], posB: [0.15, 1.6, 3], lookA: [0, 1, 0], lookB: [0, 0.98, 0], aperture: 0.1 },
  ],

  // 5. THE FUNERAL — crane over casket/mourner ring with upside-down inversions & mourner-to-mourner 2nd-person spinning crossover passes
  5: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2.7, 3.8, 3.8], posB: [0, 1.45, 5.2], lookA: [0, 0.9, -0.3], lookB: [0, 1.05, 0], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 30, focalMmB: 36, posA: [-2.3, 1.5, 4.4], posB: [2.3, 1.48, 4.1], lookA: [-1.35, 1.38, 0.35], lookB: [1.35, 1.38, 0.35], partnerCross: { partnerA: [-1.35, 1.38, 0.35], partnerB: [1.35, 1.38, 0.35], radius: 2.45, height: 1.52, sweepDeg: 195 }, aperture: 0 }, // spinning partner crossover
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [1.7, 0.78, 3.9], posB: [-1.5, 1.45, 2.8], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.5, 1.5, 2.6], posB: [2.7, 3.7, 3.6], lookA: [0, 1.1, 0], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, rollDeg: [0, 180], aperture: 0 }, // crane up inverted
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [0.8, 4.1, 2.2], posB: [-2.7, 3.8, 3.8], lookA: [0, 0.9, -0.3], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, rollDeg: [180, 0], aperture: 0 }, // high boom swing back upright
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [2.3, 1.48, 4.1], posB: [-1.5, 1.45, 2.8], lookA: [0, 1.05, 0], lookB: [0, 1.1, 0], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-1.7, 0.72, 4.2], posB: [0.8, 4.1, 2.2], lookA: [0, 1.1, 0], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.5, 1.45, 2.8], posB: [1.7, 0.78, 3.9], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 24, focalMmB: 27, posA: [-2.6, 1.05, 3.8], posB: [2.3, 3.7, 4], lookA: [0, 1.3, 0], lookB: [0, 1.1, -0.3], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // 1:18 body highest, ring revealed
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2.7, 3.7, 3.6], posB: [0, 1.45, 5.2], lookA: [0, 0.9, -0.3], lookB: [0, 1.05, 0], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [2.3, 1.48, 4.1], posB: [-2.3, 1.5, 4.4], lookA: [0, 1.05, 0], lookB: [0, 1.05, 0], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2.7, 3.8, 3.8], posB: [0.8, 4.1, 2.2], lookA: [0, 0.9, -0.3], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.5, 1.5, 2.6], posB: [-1.5, 1.45, 2.8], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [0.62, 1.68, 1.7], posB: [0.3, 1.6, 1.45], lookA: [0.15, 1.35, 0], lookB: [0.15, 1.35, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [0.8, 4.1, 2.2], posB: [2.7, 3.7, 3.6], lookA: [0, 0.9, -0.3], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [0.3, 1.6, 1.45], posB: [0.62, 1.68, 1.7], lookA: [0.15, 1.35, 0], lookB: [0.15, 1.35, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 36, posA: [-1.7, 1.48, 3.6], posB: [1.7, 1.5, 3.4], lookA: [1.35, 1.38, 0.35], lookB: [0, 1.25, 0], partnerCross: { partnerA: [1.35, 1.38, 0.35], partnerB: [0, 1.25, 0], radius: 2.35, height: 1.52, sweepDeg: -185 }, aperture: 0 }, // 2nd-person crossover onto floating Lotty
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-2.3, 1.5, 4.4], posB: [-2.7, 3.8, 3.8], lookA: [0, 1.05, 0], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, rollDeg: [0, -180], aperture: 0 }, // crane up inverted
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2.7, 3.7, 3.6], posB: [1.5, 1.5, 2.6], lookA: [0, 0.9, -0.3], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 6.8] }, rollDeg: [-180, 0], aperture: 0.06 }, // descend push upright
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.5, 1.45, 2.8], posB: [2.3, 1.48, 4.1], lookA: [0, 1.1, 0], lookB: [0, 1.05, 0], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [1.7, 0.78, 3.9], posB: [0.8, 4.1, 2.2], lookA: [0, 1.1, 0], lookB: [0, 0.9, -0.3], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2.7, 3.8, 3.8], posB: [0, 1.45, 5.2], lookA: [0, 0.9, -0.3], lookB: [0, 1.05, 0], crane: { base: [0, 0.55, 6.8] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [2.3, 1.48, 4.1], posB: [-1.5, 1.45, 2.8], lookA: [0, 1.05, 0], lookB: [0, 1.1, 0], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 27, focalMmB: 30, posA: [-0.8, 1.7, 5.2], posB: [0, 1.45, 4.7], lookA: [0, 1.05, 0], lookB: [0, 1.02, 0], aperture: 0 },
  ],

  // 6. THE TUBE ROW — crane above tube caps (2.45) keeping row+video screen (z=-2.575) in frame, lateral tracks; reflection close-ups (bars 16-18/44-46/70-72) still override inside high shots; no arc behind the row
  6: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-3.8, 3.8, 7.2], posB: [0, 1.5, 6.6], lookA: [0, 1.45, -0.5], lookB: [0, 1.35, 0], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-3.6, 1.45, 5.6], posB: [3.4, 1.42, 5.3], lookA: [0, 1.35, 0], lookB: [0, 1.35, 0], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [2.6, 0.85, 4.9], posB: [-1.5, 1.55, 3.2], lookA: [0, 1.45, 0], lookB: [0, 1.45, 0], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.5, 1.58, 3], posB: [3.8, 4.4, 5.2], lookA: [0, 1.45, 0], lookB: [0, 1.15, -0.5], crane: { base: [0, 0.55, 9.5] }, rollDeg: [0, 180], aperture: 0 }, // smooth gradual upside-down crane up/out
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [1.2, 4.6, 4.2], posB: [-3.8, 3.8, 7.2], lookA: [0, 1.15, -0.5], lookB: [0, 1.45, -0.5], crane: { base: [0, 0.55, 9.5] }, rollDeg: [180, 0], aperture: 0 }, // smooth inverted -> upright swing
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [3.4, 1.42, 5.3], posB: [-1.5, 1.55, 3.2], lookA: [0, 1.35, 0], lookB: [0, 1.45, 0], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-2.6, 0.8, 5.2], posB: [0.4, 5.1, 2.2], lookA: [0, 1.45, 0], lookB: [0, 1.15, -0.2], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // eye-level -> top-down crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.5, 1.55, 3.2], posB: [2.6, 0.85, 4.9], lookA: [0, 1.45, 0], lookB: [0, 1.45, 0], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 23, focalMmB: 26, posA: [-3.2, 0.9, 5.4], posB: [2, 4.6, 5.6], lookA: [0, 1.4, 0], lookB: [0, 1.35, -0.5], crane: { base: [0, 0.55, 9.5] }, rollDeg: [0, -180], aperture: 0 }, // 1:18 smooth upside-down crane reveal
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [3.8, 3.7, 7], posB: [0, 1.5, 6.6], lookA: [0, 1.45, -0.5], lookB: [0, 1.35, 0], crane: { base: [0, 0.55, 9.5] }, rollDeg: [-180, 0], aperture: 0 }, // crane descend back upright
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [3.4, 1.42, 5.3], posB: [-3.6, 1.45, 5.6], lookA: [0, 1.35, 0], lookB: [0, 1.35, 0], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-3.8, 3.8, 7.2], posB: [1.2, 3.9, 6.8], lookA: [0, 1.45, -0.5], lookB: [0, 1.45, -0.5], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.5, 1.58, 3], posB: [-1.5, 1.55, 3.2], lookA: [0, 1.45, 0], lookB: [0, 1.45, 0], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.35, 1.62, 1.75], posB: [0.3, 1.62, 1.6], lookA: [0, 1.6, 0], lookB: [0, 1.6, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [1.2, 3.9, 6.8], posB: [3.8, 3.7, 7], lookA: [0, 1.45, -0.5], lookB: [0, 1.45, -0.5], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [0.3, 1.62, 1.6], posB: [-0.35, 1.62, 1.75], lookA: [0, 1.6, 0], lookB: [0, 1.6, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-2.6, 0.8, 5.2], posB: [2.6, 0.85, 4.9], lookA: [0, 1.45, 0], lookB: [0, 1.45, 0], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-3.6, 1.45, 5.6], posB: [-3.8, 3.8, 7.2], lookA: [0, 1.35, 0], lookB: [0, 1.45, -0.5], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // crane up
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [3.8, 3.7, 7], posB: [1.5, 1.58, 3], lookA: [0, 1.45, -0.5], lookB: [0, 1.45, 0], crane: { base: [0, 0.55, 9.5] }, aperture: 0.06 }, // descend push
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.5, 1.55, 3.2], posB: [3.4, 1.42, 5.3], lookA: [0, 1.45, 0], lookB: [0, 1.35, 0], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [2.6, 0.85, 4.9], posB: [1.2, 3.9, 6.8], lookA: [0, 1.45, 0], lookB: [0, 1.45, -0.5], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-3.8, 3.8, 7.2], posB: [0, 1.5, 6.6], lookA: [0, 1.45, -0.5], lookB: [0, 1.35, 0], crane: { base: [0, 0.55, 9.5] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [3.4, 1.42, 5.3], posB: [-1.5, 1.55, 3.2], lookA: [0, 1.35, 0], lookB: [0, 1.45, 0], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 32, focalMmB: 38, posA: [0.8, 1.8, 4.4], posB: [0, 1.52, 3.6], lookA: [0, 1.42, 0], lookB: [0, 1.42, 0], aperture: 0 },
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
    { startBar: 32, endBar: 35, focalMm: 22, focalMmB: 28, posA: [0, 1.7, 5.6], posB: [0, 1.58, 3.5], lookA: [0, 1.38, -0.4], lookB: [0, 1.42, -0.4], orbitDeg: [0, 220], orbitCenter: [0, 0, -0.2], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 35, endBar: 44, focalMm: 34, posA: [2.1, 1.58, 4.2], posB: [-1.9, 1.55, 4.0], lookA: [0, 1.32, -0.4], lookB: [0, 1.32, -0.4], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 44, endBar: 52, focalMm: 28, focalMmB: 36, posA: [-1.8, 1.44, 4.6], posB: [1.4, 1.48, 4.1], lookA: [0, 1.25, -0.2], lookB: [0, 1.25, -0.2], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 52, endBar: 63, focalMm: 42, focalMmB: 58, posA: [-0.9, 1.56, 3.2], posB: [0.8, 1.56, 2.9], lookA: [0, 1.2, 0], lookB: [0, 1.2, 0], aperture: 0.14, handheld: 'mk-ultra' },
    { startBar: 63, endBar: 72, focalMm: 30, posA: [1.6, 1.35, 4.3], posB: [-1.4, 1.35, 3.8], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 72, endBar: 79, focalMm: 36, focalMmB: 28, posA: [-0.9, 1.48, 3.8], posB: [0.8, 1.48, 4.4], lookA: [0, 1.35, -0.4], lookB: [0, 1.35, -0.4], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 79, endBar: 84, focalMm: 26, posA: [-1.4, 1.48, 5.1], posB: [1.2, 1.48, 4.7], lookA: [0, 1.35, -0.5], lookB: [0, 1.35, -0.5], aperture: 0, handheld: 'mk-ultra' },
    { startBar: 84, endBar: 96, focalMm: 45, posA: [0.2, 1.54, 3.2], posB: [0.1, 1.54, 3.1], lookA: [0, 1.45, 0], lookB: [0, 1.45, 0], aperture: 0 },
  ],

  // 8. THE LINEUP — scene8 drives cameraOverride (handheld whip chase + robotic-crane
  // windows 18-27/56-65/96-106/144-154/200-210s, high 1:18); fallback mirrors it
  8: [
    { startBar: 0, endBar: 4, focalMm: 26, posA: [-1.6, 3.3, 6.5], posB: [0, 1.62, 5.7], lookA: [0, 1.2, -0.5], lookB: [0, 1.35, -0.5], crane: { base: [0, 0.55, 8.6] }, aperture: 0 },
    { startBar: 4, endBar: 32, focalMm: 32, posA: [-2, 1.55, 4.4], posB: [2, 3.4, 5], lookA: [0, 1.35, -0.5], lookB: [0, 1.12, -0.5], crane: { base: [0, 0.55, 8.6] }, aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 24, posA: [-2.2, 3.05, 5.7], posB: [2.2, 3.05, 5.7], lookA: [0, 1.15, -0.5], lookB: [0, 1.15, -0.5], crane: { base: [0, 0.55, 8.6] }, aperture: 0 },
    { startBar: 35, endBar: 96, focalMm: 30, posA: [2, 1.55, 4.6], posB: [-1.5, 3.3, 5.4], lookA: [0, 1.35, -0.5], lookB: [0, 1.15, -0.5], crane: { base: [0, 0.55, 8.6] }, aperture: 0 },
  ],

  // 9. THE FLOOD — crane looks down on rising water/man (low lens stays above the 1.26m waterline), waterline dollies and face close; walls x=±3.8
  9: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2.4, 3.6, 3.8], posB: [0, 1.7, 4.9], lookA: [0, 1, -0.3], lookB: [0, 1.2, 0], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-2.1, 1.75, 4.2], posB: [2.1, 1.72, 3.9], lookA: [0, 1.2, 0], lookB: [0, 1.2, 0], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [1.8, 1.48, 3.6], posB: [-1.2, 1.7, 2.7], lookA: [0, 1.3, 0], lookB: [0, 1.3, 0], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.2, 1.72, 2.5], posB: [2.2, 4.3, 2.6], lookA: [0, 1.3, 0], lookB: [0, 0.9, -0.2], crane: { base: [0, 0.55, 6.6] }, rollDeg: [0, 180], aperture: 0 }, // crane top-down + inversion
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [0.2, 4.6, 0.9], posB: [-2.4, 3.6, 3.8], lookA: [0, 0.9, -0.2], lookB: [0, 1, -0.3], crane: { base: [0, 0.55, 6.6] }, rollDeg: [180, 0], aperture: 0 }, // overhead swing back to eye level
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [2.1, 1.72, 3.9], posB: [-1.2, 1.7, 2.7], lookA: [0, 1.2, 0], lookB: [0, 1.3, 0], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-1.8, 1.46, 3.9], posB: [0.4, 4.5, 1.1], lookA: [0, 1.3, 0], lookB: [0, 0.8, -0.1], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // rhythmic low -> overhead crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.2, 1.7, 2.7], posB: [1.8, 1.48, 3.6], lookA: [0, 1.3, 0], lookB: [0, 1.3, 0], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 25, focalMmB: 28, posA: [-2.2, 1.5, 3.7], posB: [1.8, 3.7, 4.2], lookA: [0, 1.35, 0], lookB: [0, 1.05, -0.3], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // 1:18 chest-high water from above
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2.4, 3.5, 3.6], posB: [0, 1.7, 4.9], lookA: [0, 1, -0.3], lookB: [0, 1.2, 0], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [2.1, 1.72, 3.9], posB: [-2.1, 1.75, 4.2], lookA: [0, 1.2, 0], lookB: [0, 1.2, 0], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2.4, 3.6, 3.8], posB: [0.7, 3.9, 2.3], lookA: [0, 1, -0.3], lookB: [0, 1, -0.3], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.2, 1.72, 2.5], posB: [-1.2, 1.7, 2.7], lookA: [0, 1.3, 0], lookB: [0, 1.3, 0], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.36, 1.64, 1.55], posB: [0.3, 1.64, 1.42], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [0.7, 3.9, 2.3], posB: [2.4, 3.5, 3.6], lookA: [0, 1, -0.3], lookB: [0, 1, -0.3], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [0.3, 1.64, 1.42], posB: [-0.36, 1.64, 1.55], lookA: [0, 1.61, 0], lookB: [0, 1.61, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-1.8, 1.46, 3.9], posB: [1.8, 1.48, 3.6], lookA: [0, 1.3, 0], lookB: [0, 1.3, 0], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-2.1, 1.75, 4.2], posB: [-2.4, 3.6, 3.8], lookA: [0, 1.2, 0], lookB: [0, 1, -0.3], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // crane up
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2.4, 3.5, 3.6], posB: [1.2, 1.72, 2.5], lookA: [0, 1, -0.3], lookB: [0, 1.3, 0], crane: { base: [0, 0.55, 6.6] }, aperture: 0.06 }, // descend push
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.2, 1.7, 2.7], posB: [2.1, 1.72, 3.9], lookA: [0, 1.3, 0], lookB: [0, 1.2, 0], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [1.8, 1.48, 3.6], posB: [0.7, 3.9, 2.3], lookA: [0, 1.3, 0], lookB: [0, 1, -0.3], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2.4, 3.6, 3.8], posB: [0, 1.7, 4.9], lookA: [0, 1, -0.3], lookB: [0, 1.2, 0], crane: { base: [0, 0.55, 6.6] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [2.1, 1.72, 3.9], posB: [-1.2, 1.7, 2.7], lookA: [0, 1.2, 0], lookB: [0, 1.3, 0], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 32, focalMmB: 37, posA: [0.7, 1.85, 3.9], posB: [0, 1.6, 3.3], lookA: [0, 1.3, 0], lookB: [0, 1.32, 0], aperture: 0 },
  ],

  // 10. THE CHURCH — nave crane over pews/aisle toward altar+stained glass, aisle-only eye/low dollies (pew inner edge x=±0.625); 1:18 telescoping crane down the aisle
  10: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2.6, 4.4, 5.6], posB: [0, 1.65, 6], lookA: [0, 1, -2.4], lookB: [0, 1.35, -2.8], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-0.45, 1.62, 6.2], posB: [0.45, 1.55, 3.8], lookA: [0, 1.35, -2.8], lookB: [0, 1.35, -2.8], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [0.35, 0.82, 4], posB: [-0.4, 1.5, 2.9], lookA: [0, 1.2, -1.2], lookB: [0, 1.2, -1.2], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [0.4, 1.52, 3.2], posB: [2.6, 4.2, 5.2], lookA: [0, 1.2, -1.2], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // crane up/out
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [0, 5, 3.2], posB: [-2.6, 4.4, 5.6], lookA: [0, 1, -2.4], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // high boom swing
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [0.45, 1.55, 3.8], posB: [-0.4, 1.5, 2.9], lookA: [0, 1.35, -2.8], lookB: [0, 1.2, -1.2], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-0.35, 0.75, 5.2], posB: [0, 5, 3.2], lookA: [0, 1.2, -1.2], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-0.4, 1.5, 2.9], posB: [0.35, 0.82, 4], lookA: [0, 1.2, -1.2], lookB: [0, 1.2, -1.2], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 22, focalMmB: 26, posA: [0, 2.25, 5.8], posB: [0.22, 1.85, 3.8], lookA: [0, 2.5, -3.8], lookB: [0, 2.1, -3.8], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // 1:18 every pew filled, frames full Gothic cathedral nave
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2.6, 4.2, 5.2], posB: [0, 1.65, 6], lookA: [0, 1, -2.4], lookB: [0, 1.35, -2.8], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [0.45, 1.55, 3.8], posB: [-0.45, 1.62, 6.2], lookA: [0, 1.35, -2.8], lookB: [0, 1.35, -2.8], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2.6, 4.4, 5.6], posB: [0, 5, 3.2], lookA: [0, 1, -2.4], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [0.4, 1.52, 3.2], posB: [-0.4, 1.5, 2.9], lookA: [0, 1.2, -1.2], lookB: [0, 1.2, -1.2], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.45, 1.48, 3.1], posB: [-0.12, 1.44, 2.75], lookA: [-1.13, 1.35, 1.42], lookB: [-1.13, 1.35, 1.42], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [0, 5, 3.2], posB: [2.6, 4.2, 5.2], lookA: [0, 1, -2.4], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [-0.12, 1.44, 2.75], posB: [-0.45, 1.48, 3.1], lookA: [-1.13, 1.35, 1.42], lookB: [-1.13, 1.35, 1.42], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-0.35, 0.75, 5.2], posB: [0.35, 0.82, 4], lookA: [0, 1.2, -1.2], lookB: [0, 1.2, -1.2], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-0.45, 1.62, 6.2], posB: [-2.6, 4.4, 5.6], lookA: [0, 1.35, -2.8], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // crane up
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2.6, 4.2, 5.2], posB: [0.4, 1.52, 3.2], lookA: [0, 1, -2.4], lookB: [0, 1.2, -1.2], crane: { base: [0, 0.55, 8.5] }, aperture: 0.06 }, // descend push
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-0.4, 1.5, 2.9], posB: [0.45, 1.55, 3.8], lookA: [0, 1.2, -1.2], lookB: [0, 1.35, -2.8], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [0.35, 0.82, 4], posB: [0, 5, 3.2], lookA: [0, 1.2, -1.2], lookB: [0, 1, -2.4], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2.6, 4.4, 5.6], posB: [0, 1.65, 6], lookA: [0, 1, -2.4], lookB: [0, 1.35, -2.8], crane: { base: [0, 0.55, 8.5] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [0.45, 1.55, 3.8], posB: [-0.4, 1.5, 2.9], lookA: [0, 1.35, -2.8], lookB: [0, 1.2, -1.2], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 30, focalMmB: 35, posA: [0.4, 1.7, 4.6], posB: [0, 1.52, 3.6], lookA: [0, 1.3, -2.2], lookB: [0, 1.3, -2.2], aperture: 0 },
  ],

  // 11. THE LECTURE — crane behind/over the tiers (screen kept in frame) and high front on faces (audience faces -Z), front medium/close, behind-row tracks only (back heads y~2.28)
  11: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-3.4, 4, 5.4], posB: [0, 2, 5.6], lookA: [0, 1.2, -0.4], lookB: [0, 1.7, -3], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-3.2, 1.75, -2.6], posB: [3.2, 1.75, -2.6], lookA: [0, 1.7, -3], lookB: [0, 1.7, -3], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [3.2, 0.9, -2.4], posB: [-1.8, 1.6, -2.8], lookA: [0, 1.4, 0.2], lookB: [0, 1.4, 0.2], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.4, 1.6, -2.8], posB: [3.4, 3.9, 5], lookA: [0, 1.4, 0.2], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // crane up/out
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [2.8, 3.6, -3], posB: [-3.4, 4, 5.4], lookA: [0, 1.2, -0.4], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // high boom swing
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [3.2, 1.75, -2.6], posB: [-1.8, 1.6, -2.8], lookA: [0, 1.7, -3], lookB: [0, 1.4, 0.2], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-3.2, 0.85, -2.6], posB: [2.8, 3.6, -3], lookA: [0, 1.4, 0.2], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.8, 1.6, -2.8], posB: [3.2, 0.9, -2.4], lookA: [0, 1.4, 0.2], lookB: [0, 1.4, 0.2], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 27, focalMmB: 31, posA: [-2.8, 1.6, -2.7], posB: [2.6, 3.7, -3.1], lookA: [0, 1.42, 0.2], lookB: [0, 1.2, 0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // 1:18 boom lifts across the turned faces
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [3.4, 3.9, 5], posB: [0, 2, 5.6], lookA: [0, 1.2, -0.4], lookB: [0, 1.7, -3], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [3.2, 1.75, -2.6], posB: [-3.2, 1.75, -2.6], lookA: [0, 1.7, -3], lookB: [0, 1.7, -3], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-3.4, 4, 5.4], posB: [2.8, 3.6, -3], lookA: [0, 1.2, -0.4], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.4, 1.6, -2.8], posB: [-1.8, 1.6, -2.8], lookA: [0, 1.4, 0.2], lookB: [0, 1.4, 0.2], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-1.05, 1.62, -2.25], posB: [-0.35, 1.62, -2.15], lookA: [-0.7, 1.58, -0.75], lookB: [-0.7, 1.58, -0.75], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [2.8, 3.6, -3], posB: [3.4, 3.9, 5], lookA: [0, 1.2, -0.4], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [-0.35, 1.62, -2.15], posB: [-1.05, 1.62, -2.25], lookA: [-0.7, 1.58, -0.75], lookB: [-0.7, 1.58, -0.75], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-3.2, 0.85, -2.6], posB: [3.2, 0.9, -2.4], lookA: [0, 1.4, 0.2], lookB: [0, 1.4, 0.2], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-3.2, 1.75, -2.6], posB: [-3.4, 4, 5.4], lookA: [0, 1.7, -3], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // crane up
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [3.4, 3.9, 5], posB: [1.4, 1.6, -2.8], lookA: [0, 1.2, -0.4], lookB: [0, 1.4, 0.2], crane: { base: [0, 0.55, 7.5] }, aperture: 0.06 }, // descend push
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.8, 1.6, -2.8], posB: [3.2, 1.75, -2.6], lookA: [0, 1.4, 0.2], lookB: [0, 1.7, -3], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [3.2, 0.9, -2.4], posB: [2.8, 3.6, -3], lookA: [0, 1.4, 0.2], lookB: [0, 1.2, -0.4], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-3.4, 4, 5.4], posB: [0, 2, 5.6], lookA: [0, 1.2, -0.4], lookB: [0, 1.7, -3], crane: { base: [0, 0.55, 7.5] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [3.2, 1.75, -2.6], posB: [-1.8, 1.6, -2.8], lookA: [0, 1.7, -3], lookB: [0, 1.4, 0.2], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 25, focalMmB: 28, posA: [2.2, 2.4, 5.4], posB: [1.2, 2, 4.8], lookA: [0, 1.7, -3], lookB: [0, 1.7, -3], aperture: 0 },
  ],

  // 12. GLASS BOX — high-oblique crane only (solid top frame y2.66 blocks top-down; rays stay under it through the glass), front arcs/low/close; 1:18 rising arc, no 360 spin
  12: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2.8, 3.5, 4.4], posB: [0, 1.5, 5.2], lookA: [0, 1.1, 0], lookB: [0, 1.32, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-2.6, 1.5, 4.4], posB: [2.6, 1.48, 4.2], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [2, 0.75, 4], posB: [-1.6, 1.55, 3], lookA: [0, 1.38, 0], lookB: [0, 1.38, 0], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.6, 1.56, 2.9], posB: [2.8, 3.4, 4.2], lookA: [0, 1.38, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // crane up/out
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [1.2, 3.7, 3.9], posB: [-2.8, 3.5, 4.4], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // high boom swing
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [2.6, 1.48, 4.2], posB: [-1.6, 1.55, 3], lookA: [0, 1.32, 0], lookB: [0, 1.38, 0], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-2, 0.7, 4.2], posB: [1.2, 3.7, 3.9], lookA: [0, 1.38, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.6, 1.55, 3], posB: [2, 0.75, 4], lookA: [0, 1.38, 0], lookB: [0, 1.38, 0], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 27, focalMmB: 30, posA: [0, 1.15, 4.7], posB: [0, 3.4, 4.5], lookA: [0, 1.35, 0], lookB: [0, 1.12, 0], orbitDeg: [-65, 65], orbitCenter: [0, 0, 0], aperture: 0 }, // 1:18 rising arc around the box
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2.8, 3.4, 4.2], posB: [0, 1.5, 5.2], lookA: [0, 1.1, 0], lookB: [0, 1.32, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [2.6, 1.48, 4.2], posB: [-2.6, 1.5, 4.4], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2.8, 3.5, 4.4], posB: [1.2, 3.7, 3.9], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.6, 1.56, 2.9], posB: [-1.6, 1.55, 3], lookA: [0, 1.38, 0], lookB: [0, 1.38, 0], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.35, 1.63, 2.1], posB: [0.3, 1.63, 2], lookA: [0, 1.6, 0], lookB: [0, 1.6, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [1.2, 3.7, 3.9], posB: [2.8, 3.4, 4.2], lookA: [0, 1.1, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [0.3, 1.63, 2], posB: [-0.35, 1.63, 2.1], lookA: [0, 1.6, 0], lookB: [0, 1.6, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-2, 0.7, 4.2], posB: [2, 0.75, 4], lookA: [0, 1.38, 0], lookB: [0, 1.38, 0], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-2.6, 1.5, 4.4], posB: [-2.8, 3.5, 4.4], lookA: [0, 1.32, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // crane up
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2.8, 3.4, 4.2], posB: [1.6, 1.56, 2.9], lookA: [0, 1.1, 0], lookB: [0, 1.38, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0.06 }, // descend push
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.6, 1.55, 3], posB: [2.6, 1.48, 4.2], lookA: [0, 1.38, 0], lookB: [0, 1.32, 0], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [2, 0.75, 4], posB: [1.2, 3.7, 3.9], lookA: [0, 1.38, 0], lookB: [0, 1.1, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2.8, 3.5, 4.4], posB: [0, 1.5, 5.2], lookA: [0, 1.1, 0], lookB: [0, 1.32, 0], crane: { base: [0, 0.55, 7.2] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [2.6, 1.48, 4.2], posB: [-1.6, 1.55, 3], lookA: [0, 1.32, 0], lookB: [0, 1.38, 0], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 27, focalMmB: 31, posA: [-1.2, 1.9, 5], posB: [0, 1.55, 4.6], lookA: [0, 1.32, 0], lookB: [0, 1.32, 0], aperture: 0 },
  ],

  // 13. BAPTISM — true overhead robotic crane over the pool (2.9x1.75, body y0.12) interwoven with candle-low and face close; 1:18 rising arc
  13: [
    { startBar: 0, endBar: 4, focalMm: 24, focalMmB: 28, posA: [-2.4, 3.3, 3.6], posB: [0, 1.9, 4.4], lookA: [0, 0.1, 0], lookB: [0, 0.12, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // crane down
    { startBar: 4, endBar: 8, focalMm: 28, focalMmB: 32, posA: [-2.2, 1.6, 3.6], posB: [2.2, 1.58, 3.4], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0 }, // eye track
    { startBar: 8, endBar: 12, focalMm: 32, focalMmB: 40, posA: [1.8, 0.7, 3.2], posB: [-1.4, 1.35, 2.5], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0.08 }, // low dolly in
    { startBar: 12, endBar: 16, focalMm: 34, focalMmB: 26, posA: [1.4, 1.4, 2.3], posB: [2.4, 3.2, 3.4], lookA: [0, 0.12, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // crane up/out
    { startBar: 16, endBar: 20, focalMm: 27, focalMmB: 24, posA: [0.6, 4.4, 1.5], posB: [-2.4, 3.3, 3.6], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // high boom swing
    { startBar: 20, endBar: 24, focalMm: 34, focalMmB: 46, posA: [2.2, 1.58, 3.4], posB: [-1.4, 1.35, 2.5], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0.1 }, // dolly in
    { startBar: 24, endBar: 28, focalMm: 28, focalMmB: 27, posA: [-1.8, 0.65, 3.5], posB: [0.6, 4.4, 1.5], lookA: [0, 0.12, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // low-to-high crane
    { startBar: 28, endBar: 32, focalMm: 38, focalMmB: 30, posA: [-1.4, 1.35, 2.5], posB: [1.8, 0.7, 3.2], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0.06 }, // build push
    { startBar: 32, endBar: 35, focalMm: 28, focalMmB: 31, posA: [0, 1.35, 3.8], posB: [0, 3.4, 3.5], lookA: [0, 0.15, 0], lookB: [0, 0.1, 0], orbitDeg: [-78, 78], orbitCenter: [0, 0, 0], aperture: 0 }, // 1:18 eyes open, arc rises over the pool
    { startBar: 35, endBar: 39, focalMm: 25, focalMmB: 29, posA: [2.4, 3.2, 3.4], posB: [0, 1.9, 4.4], lookA: [0, 0.1, 0], lookB: [0, 0.12, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // crane descend
    { startBar: 39, endBar: 44, focalMm: 30, focalMmB: 30, posA: [2.2, 1.58, 3.4], posB: [-2.2, 1.6, 3.6], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0 }, // reverse track
    { startBar: 44, endBar: 48, focalMm: 24, focalMmB: 28, posA: [-2.4, 3.3, 3.6], posB: [0.6, 4.4, 1.5], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // high reveal
    { startBar: 48, endBar: 52, focalMm: 42, focalMmB: 50, posA: [1.4, 1.4, 2.3], posB: [-1.4, 1.35, 2.5], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0.12 }, // medium arc
    { startBar: 52, endBar: 57, focalMm: 72, focalMmB: 86, posA: [-0.62, 1.42, 1.4], posB: [-0.32, 1.36, 1.22], lookA: [-0.58, 0.14, 0], lookB: [-0.58, 0.14, 0], aperture: 0.5 }, // close slide
    { startBar: 57, endBar: 60, focalMm: 28, focalMmB: 25, posA: [0.6, 4.4, 1.5], posB: [2.4, 3.2, 3.4], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // high pull-back
    { startBar: 60, endBar: 63, focalMm: 82, focalMmB: 74, posA: [-0.32, 1.36, 1.22], posB: [-0.62, 1.42, 1.4], lookA: [-0.58, 0.14, 0], lookB: [-0.58, 0.14, 0], aperture: 0.5 }, // close return
    { startBar: 63, endBar: 67, focalMm: 30, focalMmB: 34, posA: [-1.8, 0.65, 3.5], posB: [1.8, 0.7, 3.2], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0 }, // low track
    { startBar: 67, endBar: 72, focalMm: 30, focalMmB: 25, posA: [-2.2, 1.6, 3.6], posB: [-2.4, 3.3, 3.6], lookA: [0, 0.12, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // crane up
    { startBar: 72, endBar: 76, focalMm: 26, focalMmB: 40, posA: [2.4, 3.2, 3.4], posB: [1.4, 1.4, 2.3], lookA: [0, 0.1, 0], lookB: [0, 0.12, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0.06 }, // descend push
    { startBar: 76, endBar: 80, focalMm: 40, focalMmB: 30, posA: [-1.4, 1.35, 2.5], posB: [2.2, 1.58, 3.4], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0 }, // dolly out
    { startBar: 80, endBar: 84, focalMm: 27, focalMmB: 28, posA: [1.8, 0.7, 3.2], posB: [0.6, 4.4, 1.5], lookA: [0, 0.12, 0], lookB: [0, 0.1, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // surge crane
    { startBar: 84, endBar: 88, focalMm: 24, focalMmB: 28, posA: [-2.4, 3.3, 3.6], posB: [0, 1.9, 4.4], lookA: [0, 0.1, 0], lookB: [0, 0.12, 0], crane: { base: [0, 0.55, 6.4] }, aperture: 0 }, // final crane down
    { startBar: 88, endBar: 92, focalMm: 32, focalMmB: 44, posA: [2.2, 1.58, 3.4], posB: [-1.4, 1.35, 2.5], lookA: [0, 0.12, 0], lookB: [0, 0.12, 0], aperture: 0.08 }, // last dolly
    { startBar: 92, endBar: 96, focalMm: 29, focalMmB: 33, posA: [0.8, 2.6, 4], posB: [0, 2.2, 3.6], lookA: [0, 0.1, 0], lookB: [0, 0.1, 0], aperture: 0 },
  ],

  // 14. THE PHONE — scene14 drives its own mockumentary camera (cameraOverride:
  // cubicle long lens, crash zooms, over-shoulder actual screen, 1:18 shock,
  // deadpan direct look). Fallback shots mirror that coverage, incl. behind.
  14: [
    { startBar: 0, endBar: 6, focalMm: 45, focalMmB: 85, posA: [-2.9, 1.78, 5.6], posB: [-2.4, 1.72, 5.0], lookA: [0, 1.4, 0.1], lookB: [0, 1.44, 0.1], aperture: 0.08 },
    { startBar: 6, endBar: 12, focalMm: 65, focalMmB: 102, posA: [1.25, 2.12, -1.45], posB: [1.1, 2.08, -1.2], lookA: [-0.02, 1.44, 0.4], lookB: [-0.02, 1.44, 0.4], aperture: 0.08 },
    { startBar: 12, endBar: 22, focalMm: 72, focalMmB: 88, posA: [1.9, 1.66, 3.4], posB: [2.2, 1.66, -0.25], lookA: [0, 1.52, 0.12], lookB: [0, 1.54, 0.15], aperture: 0.08 },
    { startBar: 22, endBar: 28, focalMm: 60, focalMmB: 110, posA: [-1.3, 2.12, -1.4], posB: [-1.12, 2.08, -1.18], lookA: [-0.02, 1.44, 0.4], lookB: [-0.02, 1.44, 0.4], aperture: 0.08 },
    { startBar: 28, endBar: 35, focalMm: 65, focalMmB: 135, posA: [0.7, 1.72, 3.1], posB: [0.55, 1.74, 2.9], lookA: [0, 1.58, 0.1], lookB: [-0.03, 1.72, 0.05], aperture: 0.08 },
    { startBar: 35, endBar: 52, focalMm: 80, focalMmB: 112, posA: [1.18, 2.1, -1.3], posB: [-1.6, 1.7, 3.4], lookA: [-0.02, 1.44, 0.4], lookB: [0, 1.54, 0.1], aperture: 0.08 },
    { startBar: 52, endBar: 72, focalMm: 70, focalMmB: 110, posA: [-1.2, 2.1, -1.3], posB: [0.8, 1.72, 2.9], lookA: [-0.02, 1.44, 0.4], lookB: [0, 1.6, 0.08], aperture: 0.08 },
    { startBar: 72, endBar: 96, focalMm: 72, focalMmB: 128, posA: [0.25, 1.74, 3.2], posB: [0.05, 1.76, 2.9], lookA: [0, 1.6, 0.08], lookB: [-0.03, 1.72, 0.05], aperture: 0.08 },
  ],
  // 15. SPEAKER ROOM — smooth cinematic crane + above-eye-level glides (no corny handheld bounce)
  15: [
    { startBar: 0, endBar: 10, focalMm: 23, focalMmB: 28, posA: [-3.2, 5.4, 12.6], posB: [1.2, 2.15, 9.6], lookA: [0, 2.1, -2.5], lookB: [0, 1.9, -2.2], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
    { startBar: 10, endBar: 32, focalMm: 27, focalMmB: 32, posA: [-5.8, 2.05, 8.8], posB: [4.2, 2.25, 6.2], lookA: [0, 1.85, -2.4], lookB: [0, 1.9, -2.4], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
    { startBar: 32, endBar: 35, focalMm: 25, posA: [0, 2.15, 6.9], posB: [0, 2.35, 6.9], lookA: [0, 1.75, 0], lookB: [0, 1.75, 0], orbitDeg: [0, 360], orbitCenter: [0, 0, 0], aperture: 0 },
    { startBar: 35, endBar: 63, focalMm: 26, focalMmB: 34, posA: [6.2, 4.8, 9.2], posB: [-4.8, 2.2, 9.8], lookA: [0, 2.0, -2.5], lookB: [0, 2.1, -2.5], crane: { base: [0, 0.6, 16.8] }, rollDeg: [0, 180], aperture: 0 },
    { startBar: 63, endBar: 96, focalMm: 24, focalMmB: 28, posA: [-5.4, 2.1, 7.6], posB: [1.6, 2.3, 10.6], lookA: [0, 2.0, -2.2], lookB: [0, 2.0, -2.5], crane: { base: [0, 0.6, 16.8] }, rollDeg: [180, 0], aperture: 0 },
  ],
  // 16. THE DOOR — the scene drives its own camera in both modes (hand ECU,
  // couch, peephole, doorway reveal, push through at 1:18, deadpan step-out).
  // These fallback shots mirror that coverage if the override ever lifts.
  16: [
    { startBar: 0, endBar: 3, focalMm: 46, focalMmB: 54, posA: [0.68, 1.6, -0.44], posB: [0.54, 1.56, -0.52], lookA: [-0.1, 1.43, -0.07], lookB: [-0.11, 1.42, -0.07], aperture: 0.08 },
    { startBar: 3, endBar: 7, focalMm: 22, focalMmB: 30, posA: [1.1, 1.96, 6.5], posB: [-1.75, 1.62, 2.65], lookA: [-0.05, 1.12, 2.0], lookB: [0.05, 1.12, 5.0], aperture: 0.08 },
    { startBar: 7, endBar: 10, focalMm: 30, focalMmB: 38, posA: [-2.3, 1.68, 1.45], posB: [-1.42, 1.62, 1.62], lookA: [0, 1.2, 3.4], lookB: [0.18, 1.34, 0.25], aperture: 0.08 },
    { startBar: 10, endBar: 16, focalMm: 24, focalMmB: 23, posA: [1.08, 1.78, 2.55], posB: [0.1, 1.76, 1.4], lookA: [-0.1, 1.32, -3], lookB: [0, 1.55, -9], aperture: 0.08 },
    { startBar: 16, endBar: 29, focalMm: 35, focalMmB: 23, posA: [-0.28, 1.68, 1.15], posB: [0, 1.86, 1.35], lookA: [-0.1, 1.3, -3], lookB: [0, 1.75, -11], aperture: 0.08 },
    { startBar: 29, endBar: 35, focalMm: 23, focalMmB: 26, posA: [0, 1.86, 1.35], posB: [0.14, 2.24, -0.42], lookA: [0, 1.75, -11], lookB: [0, 2.05, -14], aperture: 0.08 },
    { startBar: 35, endBar: 52, focalMm: 37, focalMmB: 27, posA: [0.32, 1.72, 1.25], posB: [0.1, 2.28, 0.12], lookA: [-0.3, 1.32, -2.6], lookB: [0, 2.0, -13], aperture: 0.08 },
    { startBar: 52, endBar: 72, focalMm: 33, focalMmB: 25, posA: [-1.4, 1.64, 1.85], posB: [-0.1, 1.88, 1.15], lookA: [0.3, 1.3, 0.2], lookB: [0, 1.85, -12], aperture: 0.08 },
    { startBar: 72, endBar: 84, focalMm: 31, focalMmB: 26, posA: [-0.22, 1.72, 1.05], posB: [0.16, 2.22, -0.34], lookA: [-0.05, 1.35, -3.4], lookB: [0, 2.05, -14], aperture: 0.08 },
    { startBar: 84, endBar: 96, focalMm: 27, focalMmB: 34, posA: [0.58, 1.74, 2.25], posB: [0.02, 1.68, 1.28], lookA: [0.1, 1.3, 0], lookB: [-0.05, 1.4, -1.4], aperture: 0.08 },
  ],
  // 17. WHITE COMPUTER ROOM — the scene drives its own camera in both modes
  // (one robotic arm spinning around the one screen and the strapped chair,
  // high orbits interwoven with zoom instances). Fallback mirror only.
  17: [
    { startBar: 0, endBar: 8, focalMm: 22, focalMmB: 28, posA: [-3.7, 2.8, 3.7], posB: [0.4, 1.9, 4.5], lookA: [0, 0.95, 0.35], lookB: [0, 1.0, 0.6], aperture: 0.06 },
    { startBar: 8, endBar: 16, focalMm: 36, focalMmB: 52, posA: [2.5, 1.5, 0.5], posB: [1.8, 1.65, -0.9], lookA: [0, 1.0, 0.55], lookB: [0, 0.92, 0.95], aperture: 0.06 },
    { startBar: 16, endBar: 24, focalMm: 42, focalMmB: 72, posA: [0.4, 1.9, -2.3], posB: [-1.2, 1.4, 1.9], lookA: [0, 1.14, 1.05], lookB: [0, 1.1, 0.16], aperture: 0.06 },
    { startBar: 24, endBar: 35, focalMm: 23, focalMmB: 24, posA: [1.2, 3.4, 4.1], posB: [2.2, 1.15, 1.9], lookA: [0, 0.95, 0.35], lookB: [0.1, 1.02, 0.45], aperture: 0.06 },
    { startBar: 35, endBar: 52, focalMm: 24, focalMmB: 66, posA: [-2.8, 3.9, -2.6], posB: [1.9, 1.48, 1.5], lookA: [0, 0.9, 0.35], lookB: [0.05, 1.12, 1.05], aperture: 0.06 },
    { startBar: 52, endBar: 72, focalMm: 32, focalMmB: 64, posA: [0.2, 1.85, -2.2], posB: [-1.3, 1.45, 1.9], lookA: [0, 1.12, 1.02], lookB: [0, 1.1, 0.16], aperture: 0.06 },
    { startBar: 72, endBar: 96, focalMm: 28, focalMmB: 23, posA: [2.4, 1.7, 0.8], posB: [1.7, 3.0, 4.9], lookA: [0, 1.0, 0.55], lookB: [0, 0.98, 0.45], aperture: 0.06 },
  ],
  // 18-21 drive their own cameras in both modes (cameraOverride); fallback mirrors only.
  18: [
    { startBar: 0, endBar: 32, focalMm: 26, focalMmB: 36, posA: [-2.8, 3.2, 4.6], posB: [1.5, 1.5, 2.5], lookA: [0.3, 0.92, 0], lookB: [0.5, 0.96, 0], aperture: 0.08 },
    { startBar: 32, endBar: 96, focalMm: 28, focalMmB: 25, posA: [-2.2, 3.1, 3.9], posB: [-3.2, 2.35, 4.4], lookA: [0.2, 0.94, 0], lookB: [0, 0.92, 0], aperture: 0.08 },
  ],
  19: [
    { startBar: 0, endBar: 32, focalMm: 24, focalMmB: 38, posA: [-3.2, 5.2, 7.6], posB: [1.35, 2.9, 2.1], lookA: [0, 2.9, -0.3], lookB: [-0.35, 3.1, -0.2], aperture: 0.07 },
    { startBar: 32, endBar: 96, focalMm: 32, focalMmB: 25, posA: [1.25, 1.35, 3.05], posB: [-3.1, 3.6, 7.2], lookA: [-0.35, 1.15, 0.3], lookB: [-0.1, 2.6, -0.1], aperture: 0.07 },
  ],
  20: [
    { startBar: 0, endBar: 32, focalMm: 21, focalMmB: 26, posA: [-1.06, 2.38, 1.08], posB: [1.06, 2.38, 1.08], lookA: [0, 1.35, -0.2], lookB: [0, 1.4, -0.15], aperture: 0.06 },
    { startBar: 32, endBar: 96, focalMm: 22, focalMmB: 25, posA: [1.08, 2.42, 1.08], posB: [-0.55, 1.65, 4.35], lookA: [0, 1.35, -0.15], lookB: [0, 1.38, 0], aperture: 0.06 },
  ],
  21: [
    { startBar: 0, endBar: 32, focalMm: 26, focalMmB: 34, posA: [-2.4, 2.75, 4.1], posB: [0.85, 1.72, 1.45], lookA: [0, 1.55, -0.2], lookB: [0, 1.6, -0.1], aperture: 0.07 },
    { startBar: 32, endBar: 96, focalMm: 30, focalMmB: 26, posA: [-1.35, 2.15, 2.15], posB: [-2.2, 2.45, 4.15], lookA: [0.1, 2.25, -0.45], lookB: [0, 1.52, -0.25], aperture: 0.07 },
  ],
  22: [
    { startBar: 0, endBar: 32, focalMm: 30, focalMmB: 42, posA: [0, 1.45, 4.6], posB: [0.9, 1.52, 3.4], lookA: [0, 1.18, 0], lookB: [0, 1.24, 0], aperture: 0.04 },
    { startBar: 32, endBar: 96, focalMm: 28, focalMmB: 36, posA: [-1.4, 1.85, 5.2], posB: [0, 1.42, 4.4], lookA: [0, 1.15, 0], lookB: [0, 1.2, 0], aperture: 0.04 },
  ],
  23: [
    { startBar: 0, endBar: 32, focalMm: 28, focalMmB: 44, posA: [-2.2, 1.72, 1.95], posB: [0.42, 1.24, 0.3], lookA: [0, 1.08, -0.55], lookB: [0, 1.07, -0.55], aperture: 0.05 },
    { startBar: 32, endBar: 96, focalMm: 36, focalMmB: 26, posA: [-0.36, 1.16, -0.22], posB: [-2.35, 1.8, 2.1], lookA: [0, 1.16, 0.32], lookB: [0.35, 1.12, -1.1], aperture: 0.05 },
  ],
  24: [
    { startBar: 0, endBar: 96, focalMm: 24, focalMmB: 32, posA: [0, 15.2, -31.0], posB: [0, 2.8, -246.5], lookA: [0, 16.4, -47.0], lookB: [0, 12.2, -280.0], aperture: 0.08 },
  ],
  25: [
    { startBar: 0, endBar: 96, focalMm: 28, focalMmB: 34, posA: [-4.5, 1.85, 7.6], posB: [5.4, 1.95, -7.2], lookA: [0, 1.0, 0], lookB: [0, 1.0, 0], aperture: 0.42 },
  ],
  26: [
    { startBar: 0, endBar: 96, focalMm: 31, posA: [0.0, 0.0, 9.0], posB: [0.0, 0.0, 8.6], lookA: [0.0, 0.0, 0.0], lookB: [0.0, 0.0, 0.0], aperture: 0.02 },
  ],
  27: [
    { startBar: 0, endBar: 48, focalMm: 26, posA: [0.0, 4.9, -8.5], posB: [0.0, 8.95, -18.2], lookA: [0.0, 5.4, -17.5], lookB: [0.0, 9.3, -24.0], aperture: 0.14 },
    { startBar: 48, endBar: 96, focalMm: 29, posA: [0.0, 9.65, -19.6], posB: [0.0, 9.65, -19.6], lookA: [0.0, 11.45, -31.8], lookB: [0.0, 11.45, -31.8], aperture: 0.12 },
  ],
  28: [
    { startBar: 0, endBar: 96, focalMm: 28, focalMmB: 34, posA: [-3.8, 1.18, 1.4], posB: [0.0, 1.88, -11.2], lookA: [0.0, 0.88, -9.5], lookB: [0.0, 1.88, -14.85], aperture: 0.14 },
  ],
};

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _lA = new THREE.Vector3();
const _lB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _offset = new THREE.Vector3();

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

  let craneRollDeg = shot.rollDeg ? THREE.MathUtils.lerp(shot.rollDeg[0], shot.rollDeg[1], u) : 0;

  if (shot.partnerCross && !song.isSilence) {
    // Dirt-bikes spinning, floating 2nd-person camera: circles Partner A cleanly at
    // 2nd-person shoulder distance, then steals lock onto Partner B as their paths cross!
    const { partnerA, partnerB, radius = 2.35, height = 1.54, sweepDeg = 195 } = shot.partnerCross;
    _lA.set(partnerA[0], partnerA[1], partnerA[2]);
    _lB.set(partnerB[0], partnerB[1], partnerB[2]);
    const crossHandoff = _smoother((u - 0.34) / 0.32);
    _lA.lerp(_lB, crossHandoff);

    const sweepRad = THREE.MathUtils.degToRad(sweepDeg);
    const orbitAz = THREE.MathUtils.lerp(-sweepRad * 0.5, sweepRad * 0.5, u);
    const bankedRad = radius * (1 - 0.14 * Math.sin(u * Math.PI));
    camera.position.set(
      _lA.x + Math.sin(orbitAz) * bankedRad,
      height + Math.sin(u * Math.PI) * 0.12,
      _lA.z + Math.cos(orbitAz) * bankedRad,
    );
    craneRollDeg += Math.sin(u * Math.PI) * (sweepDeg >= 0 ? 7.5 : -7.5);
  } else if (!roboticCranePosition(shot, song.isSilence ? 1 : rawU, camera.position)) {
    camera.position.lerpVectors(_pA, _pB, u);
    _lA.lerp(_lB, u);
  } else {
    // Remote head holds the subject, reframing smoothly right behind the crane boom.
    _lA.lerp(_lB, song.isSilence ? 1 : _smoother((rawU - 0.03) / 0.97));
  }

  if (shot.orbitDeg && !shot.partnerCross && !song.isSilence) {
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
      dutchRoll = Math.sin(t * 1.35) * 0.032 + panic * Math.sin(t * 7.8) * 0.055;
      zoomHunt = Math.sin(t * 2.1) * (1.8 + panic * 5.0);
    } else if (!shot.crane && !shot.partnerCross) {
      const breath = Math.sin(song.time * 0.72) * 0.012;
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

  if (!song.isSilence && sceneId !== 2 && !shot.crane && !shot.partnerCross) {
    // Smooth, continuous dolly breath inside non-crane shots without boundary jumps
    _dir.subVectors(_lA, camera.position);
    const dist = _dir.length();
    if (dist > 0.001) _dir.divideScalar(dist);
    _side.set(-_dir.z, 0, _dir.x).normalize();
    camera.position
      .addScaledVector(_dir, Math.sin(barFloat * Math.PI * 0.45) * Math.min(0.24, dist * 0.065))
      .addScaledVector(_side, Math.sin(barFloat * Math.PI * 0.32 + 1.1) * Math.min(0.16, dist * 0.042));
    camera.position.y += Math.sin(barFloat * Math.PI * 0.4 + 0.6) * 0.032;
  }

  if (shot.handheld === 'mk-ultra' && !song.isSilence) {
    _lA.x += Math.sin(song.time * 1.4 - 0.6) * 0.08;
    _lA.y += Math.cos(song.time * 1.9 - 0.5) * 0.04;
  }

  // Occasional speed-ramped 3-axis Robot Arm whip (not too often):
  // subject stays locked dead-center while camera whips across all 3 axes and background flies.
  const whipExcluded =
    sceneId === 1 ||
    sceneId === 2 ||
    sceneId === 10 ||
    sceneId === 13 ||
    sceneId === 14 ||
    sceneId === 15 ||
    sceneId === 17 ||
    sceneId === 23 ||
    sceneId === 24 ||
    sceneId === 25 ||
    sceneId === 26 ||
    sceneId === 27 ||
    sceneId === 28;
  if (!whipExcluded && !song.isSilence && !shot.orbitDeg && !shot.partnerCross) {
    const whipWindows: readonly [number, number][] = [
      [37.5, 40.7],
      [98.5, 101.8],
      [178.0, 181.2],
    ];
    for (let wi = 0; wi < whipWindows.length; wi++) {
      const [w0, w1] = whipWindows[wi];
      if (song.time < w0 || song.time > w1) continue;
      const wu = _clamp01((song.time - w0) / (w1 - w0));
      const ramp =
        wu < 0.36
          ? Math.pow(wu / 0.36, 0.44)
          : wu < 0.64
            ? 1.0 - (wu - 0.36) * 0.06
            : 1.0 - Math.pow((wu - 0.64) / 0.36, 2.0);
      const env = Math.sin(wu * Math.PI);
      _offset.subVectors(camera.position, _lA);
      const radius = THREE.MathUtils.clamp(_offset.length(), 2.2, 6.4);
      const sign = wi % 2 === 0 ? 1 : -1;
      const yaw = sign * ramp * Math.PI * 1.1;
      const pitch = Math.sin(ramp * Math.PI) * 0.38 * sign;
      const baseAz = Math.atan2(_offset.x, _offset.z);
      const az = baseAz + yaw;
      camera.position.set(
        _lA.x + Math.sin(az) * Math.cos(pitch) * radius,
        Math.max(0.55, _lA.y + Math.sin(pitch) * radius + 0.32 * env),
        _lA.z + Math.cos(az) * Math.cos(pitch) * radius,
      );
      craneRollDeg += sign * ramp * 44 * env;
      break;
    }
  }

  applyCraneCameraOrientation(camera, _lA, craneRollDeg + THREE.MathUtils.radToDeg(dutchRoll));

  const rawMm = (shot.focalMmB ? THREE.MathUtils.lerp(shot.focalMm, shot.focalMmB, u) : shot.focalMm) + zoomHunt;
  const zMult =
    sceneId === 11 && !song.isSilence
      ? evaluateCrashZoomMultiplier(song.time, SCENE_11_CRASH_ZOOMS)
      : 1;
  const targetMm = Math.min(180, rawMm * zMult);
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
