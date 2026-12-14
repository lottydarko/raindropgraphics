import * as THREE from 'three';
import { clamp01 } from './songMap';

/**
 * ROBOTIC TELESCOPE CRANE — camera movement simulated as a real expensive
 * telescoping arm (Technocrane-style), not a free-floating camera.
 *
 * You author keys as the camera positions you want; the rig solves each one
 * into arm coordinates against a fixed base (swing azimuth, boom lift,
 * telescope reach), clamps them to the arm's physical limits, and then
 * interpolates IN ARM SPACE. That is the whole trick: the camera can only
 * travel where a boom pivoting on that base could carry it, so rises arc,
 * swings sweep at boom radius, and push-ins telescope instead of sliding
 * through space on a straight line.
 *
 * Motion feel, all deterministic (seek-safe, no state):
 *  - smootherstep per segment: real inertia, the arm accelerates out of a
 *    key and decelerates into the next, never snaps, never cruises at a
 *    constant CG speed;
 *  - a tiny damped mechanical settle in lift + head roll after each key,
 *    scaled by how big the move that just landed was (a 6m boom that just
 *    swung 70 degrees rings a little; a small trim does not);
 *  - remote head: the camera hangs `headDrop` below the boom tip and its
 *    pan/tilt simply hold the authored look target, roll is authored per
 *    key and interpolated, so the horizon stays where the operator put it
 *    while the boom does the travelling.
 *
 * Usage:
 *   const crane = new RoboticCrane([0, 0, 9], [
 *     { t: 52, pos: [0.9, 1.6, 3.2], look: [0, 1.35, 0], mm: 34 },
 *     { t: 58, pos: [-2.2, 5.4, 4.6], look: [0, 0.7, -0.8], mm: 24 },
 *     ...
 *   ]);
 *   const { mm, rollDeg } = crane.evaluate(t, camera.position, lookVec);
 *   camera.lookAt(lookVec); camera.rotation.z += rollDeg * Math.PI / 180;
 *
 * Swing 0 = boom pointing -Z from the base (base in front of the set,
 * reaching in). Keys must be in time order; evaluate() clamps outside the
 * key range, so a shot can hold the first/last framing.
 */

export type CraneVec3 = [number, number, number];

export interface CraneKey {
  t: number;
  /** Desired camera position; solved into swing/lift/reach, then clamped. */
  pos: CraneVec3;
  /** Remote-head look target (pan/tilt hold this). */
  look: CraneVec3;
  mm: number;
  /** Authored head roll, degrees. Default 0 (level horizon). */
  rollDeg?: number;
}

export interface CraneLimits {
  minReach: number;
  maxReach: number;
  minLiftDeg: number;
  maxLiftDeg: number;
  /** Boom swing limit either side of straight-in, degrees. */
  maxSwingDeg: number;
}

export interface CraneOptions {
  /** Boom pivot height above the base, metres. Default 1.3. */
  pivotHeight?: number;
  /** Camera hangs this far below the boom tip on the remote head. Default 0.25. */
  headDrop?: number;
  limits?: Partial<CraneLimits>;
  /** Mechanical settle strength, 0 = none. Default 1. */
  settle?: number;
}

export interface CraneState {
  mm: number;
  rollDeg: number;
  swingDeg: number;
  liftDeg: number;
  reach: number;
}

const DEFAULT_LIMITS: CraneLimits = {
  minReach: 2.6,
  maxReach: 9.2,
  minLiftDeg: -10,
  maxLiftDeg: 86,
  maxSwingDeg: 115,
};

/**
 * Safely aims `camera` at `look` and applies `rollDeg` (including continuous
 * 0 -> 180 deg upside-down inversions and straight top-down overhead angles)
 * without Euler gimbal flips.
 */
export function applyCraneCameraOrientation(
  camera: THREE.PerspectiveCamera,
  look: THREE.Vector3,
  rollDeg = 0,
): void {
  const dir = new THREE.Vector3().subVectors(look, camera.position);
  const len = dir.length();
  if (len > 0.0001) {
    dir.multiplyScalar(1 / len);
    // When looking almost straight down/up (|dir.y| > 0.94), blend camera.up cleanly toward -Z
    const verticality = THREE.MathUtils.smoothstep(Math.abs(dir.y), 0.84, 0.99);
    camera.up.set(0, 1 - verticality * 0.95, -verticality).normalize();
  } else {
    camera.up.set(0, 1, 0);
  }
  camera.lookAt(look);
  if (Math.abs(rollDeg) > 0.001) {
    camera.rotateZ(THREE.MathUtils.degToRad(rollDeg));
  }
}

interface SolvedKey {
  t: number;
  swingDeg: number;
  liftDeg: number;
  reach: number;
  look: CraneVec3;
  mm: number;
  rollDeg: number;
  /** Size of the move that lands on this key (drives the settle ring). */
  arrival: number;
}

/** Quintic ease: zero velocity AND zero acceleration at both ends — a heavy arm. */
function smootherstep(u: number): number {
  const x = clamp01(u);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export class RoboticCrane {
  readonly base: THREE.Vector3;
  readonly limits: CraneLimits;
  private pivotHeight: number;
  private headDrop: number;
  private settleAmount: number;
  private keys: SolvedKey[] = [];

  constructor(base: CraneVec3, keys: CraneKey[], opts: CraneOptions = {}) {
    this.base = new THREE.Vector3(base[0], base[1], base[2]);
    this.pivotHeight = opts.pivotHeight ?? 1.3;
    this.headDrop = opts.headDrop ?? 0.25;
    this.settleAmount = opts.settle ?? 1;
    this.limits = { ...DEFAULT_LIMITS, ...opts.limits };

    let prev: SolvedKey | null = null;
    for (const k of keys) {
      const arm = this.solve(k.pos);
      // Unwrap swing against the previous key so the boom takes the short
      // way round and never spins through the set to reach a neighbour.
      if (prev) {
        while (arm.swingDeg - prev.swingDeg > 180) arm.swingDeg -= 360;
        while (arm.swingDeg - prev.swingDeg < -180) arm.swingDeg += 360;
      }
      const solved: SolvedKey = {
        t: k.t,
        ...arm,
        look: k.look,
        mm: k.mm,
        rollDeg: k.rollDeg ?? 0,
        arrival: prev
          ? Math.min(
              1,
              (Math.abs(arm.swingDeg - prev.swingDeg) / 70 +
                Math.abs(arm.liftDeg - prev.liftDeg) / 50 +
                Math.abs(arm.reach - prev.reach) / 4) /
                2,
            )
          : 0,
      };
      this.keys.push(solved);
      prev = solved;
    }
  }

  /** Camera position -> clamped arm coordinates (swing/lift/reach). */
  solve(pos: CraneVec3): { swingDeg: number; liftDeg: number; reach: number } {
    const dx = pos[0] - this.base.x;
    const dy = pos[1] - (this.base.y + this.pivotHeight - this.headDrop);
    const dz = pos[2] - this.base.z;
    const horizontal = Math.max(0.001, Math.hypot(dx, dz));
    const L = this.limits;
    return {
      swingDeg: THREE.MathUtils.clamp(
        THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)),
        -L.maxSwingDeg,
        L.maxSwingDeg,
      ),
      liftDeg: THREE.MathUtils.clamp(
        THREE.MathUtils.radToDeg(Math.atan2(dy, horizontal)),
        L.minLiftDeg,
        L.maxLiftDeg,
      ),
      reach: THREE.MathUtils.clamp(Math.hypot(horizontal, dy), L.minReach, L.maxReach),
    };
  }

  /** Arm coordinates -> camera world position (boom tip minus head drop). */
  forward(swingDeg: number, liftDeg: number, reach: number, out: THREE.Vector3): THREE.Vector3 {
    const swing = THREE.MathUtils.degToRad(swingDeg);
    const lift = THREE.MathUtils.degToRad(liftDeg);
    const horizontal = Math.cos(lift) * reach;
    return out.set(
      this.base.x + Math.sin(swing) * horizontal,
      this.base.y + this.pivotHeight + Math.sin(lift) * reach - this.headDrop,
      this.base.z - Math.cos(swing) * horizontal,
    );
  }

  /**
   * Evaluate the arm at time t. Writes camera position + head look target,
   * returns focal length, head roll and the live arm coordinates.
   */
  evaluate(t: number, outPos: THREE.Vector3, outLook: THREE.Vector3): CraneState {
    const keys = this.keys;
    let a = keys[0];
    let b = keys[keys.length - 1];
    if (t <= keys[0].t) {
      b = keys[0];
    } else if (t >= keys[keys.length - 1].t) {
      a = keys[keys.length - 1];
    } else {
      for (let i = 0; i < keys.length - 1; i++) {
        if (t >= keys[i].t && t <= keys[i + 1].t) {
          a = keys[i];
          b = keys[i + 1];
          break;
        }
      }
    }
    const span = Math.max(0.001, b.t - a.t);
    const e = a === b ? 0 : smootherstep((t - a.t) / span);
    const lerp = THREE.MathUtils.lerp;

    let swingDeg = lerp(a.swingDeg, b.swingDeg, e);
    let liftDeg = lerp(a.liftDeg, b.liftDeg, e);
    const reach = lerp(a.reach, b.reach, e);
    let rollDeg = lerp(a.rollDeg, b.rollDeg, e);

    // Mechanical settle: for ~1.4s after a key the boom rings very slightly
    // in lift (and the head in roll), damped, sized by the move that landed.
    // It rides on top of the next segment's gentle acceleration, exactly
    // like a real arm that is still settling as the operator starts again.
    if (this.settleAmount > 0) {
      for (const k of keys) {
        const dt = t - k.t;
        if (k.arrival <= 0 || dt <= 0 || dt > 1.4) continue;
        const ring = Math.sin(dt * 9.5) * Math.exp(-dt * 3.2) * k.arrival * this.settleAmount;
        liftDeg += ring * 0.38;
        swingDeg += ring * 0.14;
        rollDeg += ring * 0.55;
      }
    }

    this.forward(swingDeg, liftDeg, reach, outPos);
    outLook.set(
      lerp(a.look[0], b.look[0], e),
      lerp(a.look[1], b.look[1], e),
      lerp(a.look[2], b.look[2], e),
    );
    return { mm: lerp(a.mm, b.mm, e), rollDeg, swingDeg, liftDeg, reach };
  }
}
