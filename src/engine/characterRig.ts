import * as THREE from 'three';
import {
  SplatCharacter,
  SplatClip,
  SplatColorModifier,
  SplatEngine,
  Quat as SplatQuat,
  Pose as SplatPose,
  Armature as SplatArmature,
} from '@viggle/splat-engine-three';
import { AssetStore, ClipKey } from './AssetStore';

export const CENTERED_SUPINE_HALF_LEN = 0.88;

export type GestureMode =
  | 'none'
  | 'point'
  | 'beckon'
  | 'beatChest'
  | 'chop'
  | 'count'
  | 'waveOff'
  | 'preacher'
  | 'nod'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'crouch'
  | 'crawl'
  | 'vault'
  | 'dodge'
  | 'pickup'
  | 'throw'
  | 'swim'
  | 'climb';

/**
 * Idle personality flavour (see the idle system below ManActor's helpers).
 * 'standing' = full individual posture, 'settled' = quiet/attentive version
 * of the same person, 'alert' = upright and ready, 'sleep' = lolled head,
 * slow breathing and an occasional twitch, nothing else.
 */
export type IdleStyle = 'standing' | 'settled' | 'alert' | 'sleep';

export interface ManPoseParams {
  spineArchDeg?: number;
  /** 0..1 full-body opisthotonus arch (pelvis apex, spine bow, head back, trailing legs, arms swept back). */
  opisthotonus?: number;
  torsoLeanDeg?: number;
  torsoYawDeg?: number;
  headPitchDeg?: number;
  headYawDeg?: number;
  headRollDeg?: number;
  browExpr?: number;
  eyeClosed?: number;
  jawDeg?: number;
  armHangFactor?: number;
  handReach?: number;
  phoneHold?: number;
  /** 0..1 forearms laid forward on chair armrests, elbows bent, wrists apart (scene 17 restraint chair). */
  armrestFactor?: number;
  /** 0..1 real chair sit: thighs forward horizontal, shins back down to the floor (scene 17). Root is sunk by the scene. */
  seatedFactor?: number;
  handOpen?: number;
  kneeBendDeg?: number;
  breath?: number;
  shoulderBounce?: number;
  supineAmount?: number;
  brightness?: number;
  screenReflect?: number;
  clipKind?: 'none' | ClipKey;
  clipPhaseOffset?: number;
  stripHorizontalRootMotion?: boolean;
  gestureMode?: GestureMode;
  gesturePhase?: number;
  gestureIntensity?: number;
  /**
   * Deterministic idle personality for real vsplat actors. Same seed = same
   * person every frame and every load; consecutive seeds land on different
   * posture archetypes, so `base + index` is the intended group usage.
   * Omit it and the actor behaves exactly as before (Phone, Speaker Room,
   * scripted subjects). Procedural/GLB fallbacks ignore it.
   */
  idleSeed?: number;
  /** 0..1 strength of the idle posture (default 1). Changes blend smoothly. */
  idleAmount?: number;
  idleStyle?: IdleStyle;
}


function clamp01Range(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const _splatQ = new SplatQuat();
const _splatQ2 = new SplatQuat();

function findBoneIdx(names: readonly string[], candidates: string[]): number {
  for (const c of candidates) {
    const idx = names.indexOf(c);
    if (idx !== -1) return idx;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Idle personality system (real vsplat actors only)
//
// Lotty: "the players are all standing idk interesting and look all the
// same a bit too much like they need to idle maybe a bit differently."
//
// One standingIdle clip, many people. A seed picks one of 8 posture
// archetypes (seed % 8, so consecutive seeds in a group are always
// neighbours with different postures), a possible mirror, and hashed jitter
// on every joint, plus a personal clip playback rate, clip phase, breathing
// rate, look-around timing and weight-shift period. The static archetype is
// the point: the group must read as different people in a single still, the
// slow dynamics only keep them alive. The profile is built once per
// seed+style and cached on the actor; the per-frame path is plain scalars
// and trig, no allocations (group scenes run 5-8 FPS on the Chromebook).
//
// Axes, all additive degrees on top of the clip pose, following the
// conventions already proven in applyPoseToSplat: spine/head/pelvis
// X = pitch (positive bows forward), Y = yaw, Z = roll; thigh/calf X as in
// kneeBendDeg; arms on the MEASURED Dec 10 axes (local Y pitch, negative
// raises forward, same sign both arms; local X abduction, positive out to a
// T, negative adducts across the chest). Arm offsets are clamped to the
// probed safe ranges -- upper Y +8..-30, lower Y -5..-85, X -10..+14 -- so
// no snapped arms, stubs or forearms parked on the chest. Elbows always
// keep a bend. Rotations only, never pelvis translation, and pelvis roll
// stays <= 3.5 deg so feet do not visibly leave the floor.
// ---------------------------------------------------------------------------

interface IdleArchetype {
  pelvisYaw: number;
  pelvisRoll: number;
  lean: number; // torso forward lean, + forward
  torsoYaw: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  knee: number; // the free (right, pre-mirror) knee; the planted knee gets a third of it
  uYL: number; uXL: number; lYL: number; // upper pitch / upper abduction / elbow
  uYR: number; uXR: number; lYR: number;
}

const IDLE_ARCHETYPES: readonly IdleArchetype[] = [
  // 0 slouch, bowed head, arms hanging loose and a little behind him
  { pelvisYaw: 2, pelvisRoll: 2, lean: 11, torsoYaw: 3, torsoRoll: 2, headPitch: 13, headYaw: 3, headRoll: 3, knee: 7,
    uYL: 4, uXL: 6, lYL: -12, uYR: 6, uXR: 8, lYR: -9 },
  // 1 upright, alert, head cocked, one elbow bent ready
  { pelvisYaw: -4, pelvisRoll: 1, lean: -3, torsoYaw: -4, torsoRoll: -2, headPitch: -4, headYaw: 7, headRoll: 8, knee: 3,
    uYL: -2, uXL: 5, lYL: -15, uYR: -7, uXR: 3, lYR: -36 },
  // 2 hands low in front of the waist, elbows tucked in
  { pelvisYaw: 0, pelvisRoll: 1.5, lean: 5, torsoYaw: 0, torsoRoll: 1, headPitch: 6, headYaw: -3, headRoll: -2, knee: 4,
    uYL: -10, uXL: -6, lYL: -58, uYR: -9, uXR: -6, lYR: -52 },
  // 3 one forearm up (thinking / holding something small), body turned a little
  { pelvisYaw: 5, pelvisRoll: 2, lean: 2, torsoYaw: 7, torsoRoll: -3, headPitch: 4, headYaw: -9, headRoll: 5, knee: 8,
    uYL: 2, uXL: 7, lYL: -11, uYR: -14, uXR: -4, lYR: -78 },
  // 4 weight dumped on one hip, torso counter-rolled, free knee soft
  { pelvisYaw: 6, pelvisRoll: 3.5, lean: 3, torsoYaw: -5, torsoRoll: -6, headPitch: 1, headYaw: 10, headRoll: -5, knee: 13,
    uYL: -4, uXL: 10, lYL: -22, uYR: -6, uXR: 4, lYR: -42 },
  // 5 arms loose and wide, chest open, chin up
  { pelvisYaw: -5, pelvisRoll: 1, lean: -1, torsoYaw: 4, torsoRoll: 2, headPitch: -2, headYaw: -6, headRoll: -3, knee: 5,
    uYL: 2, uXL: 13, lYL: -17, uYR: 0, uXR: 11, lYR: -21 },
  // 6 head turned, watching something off to the side
  { pelvisYaw: 3, pelvisRoll: 1.5, lean: 2, torsoYaw: 6, torsoRoll: 2, headPitch: 2, headYaw: 17, headRoll: 4, knee: 6,
    uYL: -5, uXL: 6, lYL: -29, uYR: 3, uXR: 8, lYR: -13 },
  // 7 tired side slump, head heavy, one hand resting low
  { pelvisYaw: -3, pelvisRoll: 3, lean: 7, torsoYaw: -4, torsoRoll: 7, headPitch: 9, headYaw: -6, headRoll: 9, knee: 10,
    uYL: 5, uXL: 9, lYL: -9, uYR: -8, uXR: 2, lYR: -47 },
];

interface IdleProfile {
  clipRate: number;
  clipPhase01: number;
  pelvisYaw: number;
  pelvisRoll: number;
  lean: number;
  torsoYaw: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  kneeL: number;
  kneeR: number;
  uYL: number; uXL: number; lYL: number;
  uYR: number; uXR: number; lYR: number;
  breathRate: number; breathPhase: number; breathAmp: number;
  lookRate: number; lookPhase: number; lookAmp: number;
  shiftRate: number; shiftPhase: number; swayAmp: number;
  twitchPhase: number; twitchAmp: number;
}

/** Deterministic 0..1 hash of (seed, salt). No Math.random anywhere here. */
function idleHash01(seed: number, salt: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * Small deterministic root-yaw offset for a seeded actor, so a row of people
 * is not all squared to the same degree. Scenes add this to their own facing
 * yaw; skip it wherever facing is tracked or props are pinned to the body.
 */
export function idleRootYawRad(seed: number, maxDeg = 6): number {
  return ((idleHash01(seed, 77) - 0.5) * 2 * maxDeg * Math.PI) / 180;
}

function clampRange(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildIdleProfile(seed: number, style: IdleStyle): IdleProfile {
  const h = (salt: number) => idleHash01(seed, salt);
  const j = (salt: number, amt: number) => (h(salt) - 0.5) * 2 * amt;

  if (style === 'sleep') {
    // Not an archetype: a sleeping body only lolls a little differently
    // from the next one, breathes slowly and stirs now and then.
    return {
      clipRate: 0.8 + h(1) * 0.15,
      clipPhase01: h(2),
      pelvisYaw: j(3, 2), pelvisRoll: j(4, 1),
      lean: 2 + h(5) * 3, torsoYaw: j(6, 3), torsoRoll: j(7, 2.5),
      headPitch: 2 + h(8) * 6, headYaw: j(9, 5), headRoll: j(10, 6),
      kneeL: h(11) * 3, kneeR: h(12) * 3,
      uYL: 2 + j(13, 3), uXL: 4 + h(14) * 5, lYL: -8 - h(15) * 11,
      uYR: 2 + j(16, 3), uXR: 4 + h(17) * 5, lYR: -8 - h(18) * 11,
      breathRate: (0.13 + h(19) * 0.05) * Math.PI * 2, breathPhase: h(20) * Math.PI * 2, breathAmp: 2.2,
      lookRate: 0, lookPhase: 0, lookAmp: 0,
      shiftRate: (Math.PI * 2) / (16 + h(21) * 10), shiftPhase: h(22) * Math.PI * 2, swayAmp: 0.25,
      twitchPhase: h(23) * Math.PI * 2, twitchAmp: 2.5 + h(24) * 1.5,
    };
  }

  const a = IDLE_ARCHETYPES[((seed % 8) + 8) % 8];
  const m = h(30) < 0.5 ? -1 : 1; // mirror: repeats of an archetype face the other way

  // Style shaping of the same person. Settled keeps the readable posture
  // (arms, slouch, cocked head) but quiets gaze and hips; alert stands him
  // up, brings the forearms in ready and quickens the look-around.
  const settled = style === 'settled';
  const alert = style === 'alert';
  const leanScale = settled ? 0.72 : alert ? 0.45 : 1;
  const leanBias = settled ? 3 : alert ? -1 : 0;
  const headPitchScale = settled ? 0.72 : alert ? 0.5 : 1;
  const headPitchBias = settled ? 3 : alert ? -1 : 0;
  const yawScale = settled ? 0.55 : alert ? 0.6 : 1;
  const hipScale = settled ? 0.6 : alert ? 0.7 : 1;
  const armXScale = settled ? 0.8 : alert ? 0.65 : 1;
  const elbowFloor = alert ? -20 : -5; // alert forearms never just hang

  const knee = Math.max(0, a.knee + j(31, 2)) * (settled ? 0.55 : alert ? 0.65 : 1);
  // Mirroring swaps the arms and the free knee, flips every yaw/roll.
  const armL = m > 0 ? [a.uYL, a.uXL, a.lYL] : [a.uYR, a.uXR, a.lYR];
  const armR = m > 0 ? [a.uYR, a.uXR, a.lYR] : [a.uYL, a.uXL, a.lYL];

  return {
    clipRate: 0.8 + h(1) * 0.4,
    clipPhase01: h(2),
    pelvisYaw: clampRange((a.pelvisYaw + j(3, 2.5)) * m * hipScale, -5, 5),
    pelvisRoll: clampRange((a.pelvisRoll + j(4, 0.8)) * m * hipScale, -3.5, 3.5),
    lean: (a.lean + j(5, 2.5)) * leanScale + leanBias,
    torsoYaw: clampRange((a.torsoYaw + j(6, 3)) * m * yawScale, -9, 9),
    torsoRoll: (a.torsoRoll + j(7, 2)) * m * (settled ? 0.75 : 1),
    headPitch: (a.headPitch + j(8, 3)) * headPitchScale + headPitchBias,
    headYaw: (a.headYaw + j(9, 4)) * m * yawScale,
    headRoll: (a.headRoll + j(10, 2.5)) * m,
    kneeL: m > 0 ? knee * 0.33 : knee,
    kneeR: m > 0 ? knee : knee * 0.33,
    uYL: clampRange(armL[0] + j(13, 4), -30, 8),
    uXL: clampRange(armL[1] * armXScale + j(14, 2.5), -10, 14),
    lYL: clampRange(Math.min(armL[2] + j(15, 7), elbowFloor), -85, -5),
    uYR: clampRange(armR[0] + j(16, 4), -30, 8),
    uXR: clampRange(armR[1] * armXScale + j(17, 2.5), -10, 14),
    lYR: clampRange(Math.min(armR[2] + j(18, 7), elbowFloor), -85, -5),
    breathRate: (0.24 + h(19) * 0.1) * (settled ? 0.88 : alert ? 1.1 : 1) * Math.PI * 2,
    breathPhase: h(20) * Math.PI * 2,
    breathAmp: 1.3,
    // NOT a look-around (Lotty, Dec 10: no weird turning): at most ~4 deg
    // of slow head drift over 11-19s, so facing stays where the scene
    // staged it and only scripted turns ever turn anybody.
    lookRate: ((Math.PI * 2) / (11 + h(25) * 8)) * (alert ? 1.3 : 1),
    lookPhase: h(26) * Math.PI * 2,
    lookAmp: (2 + h(27) * 2) * (settled ? 0.5 : alert ? 0.8 : 1),
    shiftRate: (Math.PI * 2) / (11 + h(21) * 9),
    shiftPhase: h(22) * Math.PI * 2,
    swayAmp: settled ? 0.55 : 1,
    twitchPhase: 0,
    twitchAmp: 0,
  };
}

/**
 * Hard guard: idle is only ever additive on a plain standing idle. Any
 * scripted clip, gesture, phone hold, reach, arm hang, spine arch or supine
 * amount turns it fully off that frame (no fade-through), so the Lineup
 * rapper, the Phone grip, the Speaker Room nod, tube reaches and every
 * supine body are untouched even if a scene seeds them.
 */
function idleAllowed(p: ManPoseParams): boolean {
  const clip = p.clipKind ?? 'none';
  return (
    (clip === 'none' || clip === 'standingIdle') &&
    (p.gestureMode ?? 'none') === 'none' &&
    (p.phoneHold ?? 0) <= 0.01 &&
    (p.armrestFactor ?? 0) <= 0.01 &&
    (p.seatedFactor ?? 0) <= 0.01 &&
    (p.supineAmount ?? 0) <= 0.2 &&
    (p.handReach ?? 0) <= 0.02 &&
    (p.armHangFactor ?? 0) <= 0.02 &&
    (p.opisthotonus ?? 0) <= 0.02 &&
    Math.abs(p.spineArchDeg ?? 0) <= 4
  );
}

export interface ManActorOptions {
  usePerfTier?: boolean;
  cloneMaterials?: boolean;
  labCoat?: boolean;
  female?: boolean;
  lotty?: boolean;
  modelSlot?: 'man' | 'scientist1' | 'scientist2' | 'scientist3' | 'lotty';
}

export class ManActor {
  public readonly root = new THREE.Group();
  private splat: SplatCharacter | null = null;
  private splatScale = 1;
  private boneMap: Record<string, number> = {};
  private basePelvisXZ: [number, number] | null = null;
  private currentPose: ManPoseParams = {};
  private activeClipKind: ManPoseParams['clipKind'] = 'none';
  private assets: AssetStore;
  private usePerfTier: boolean;
  private lotty: boolean;
  private modelSlot: NonNullable<ManActorOptions['modelSlot']>;
  private idleProfile: IdleProfile | null = null;
  private idleProfileSeed = NaN;
  private idleProfileStyle: IdleStyle = 'standing';
  private idleClock = 0;
  private idleBlend = 0;
  private idleStarted = false;
  private idlePelvisRef: SplatQuat | null = null;

  constructor(assets: AssetStore, maxAniso: number, options: ManActorOptions = {}) {
    this.assets = assets;
    this.usePerfTier = Boolean(options.usePerfTier);
    this.lotty = Boolean(options.lotty);
    this.modelSlot = options.modelSlot ?? (this.lotty ? 'lotty' : 'man');
    this.rebuildVisual(maxAniso);
  }

  public rebuildVisual(_maxAniso: number): void {
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.splat = null;
    this.activeClipKind = 'none';
    this.basePelvisXZ = null;
    this.idlePelvisRef = null;

    // NO FAKES: strictly use loaded real .vsplat models, never procedural geometry or mannequins.
    let splatProto: SplatCharacter | null = null;
    if (this.modelSlot === 'scientist1') {
      splatProto = this.assets.scientistSplats[0] ?? this.assets.heroSplat;
    } else if (this.modelSlot === 'scientist2') {
      splatProto = this.assets.scientistSplats[1] ?? this.assets.heroSplat;
    } else if (this.modelSlot === 'scientist3') {
      splatProto = this.assets.scientistSplats[2] ?? this.assets.heroSplat;
    } else if (this.modelSlot === 'lotty') {
      splatProto = this.assets.lottySplat ?? this.assets.heroSplat;
    } else {
      splatProto =
        this.usePerfTier && this.assets.perfSplat
          ? this.assets.perfSplat
          : this.assets.heroSplat ?? this.assets.perfSplat;
    }

    if (!splatProto) return;

    const inst = splatProto.clone();
    this.splat = inst;
    SplatEngine.shared.legacyRootRotation = true;

    inst.update(0);
    const names = inst.armature.rigBoneNames;
    this.boneMap = {
      pelvis: findBoneIdx(names, ['pelvis', 'Hips', 'mixamorigHips']),
      spine01: findBoneIdx(names, ['spine_01', 'Spine']),
      spine02: findBoneIdx(names, ['spine_02', 'Spine1']),
      spine03: findBoneIdx(names, ['spine_03', 'Spine2']),
      spine04: findBoneIdx(names, ['spine_04']),
      spine05: findBoneIdx(names, ['spine_05']),
      neck01: findBoneIdx(names, ['neck_01', 'Neck']),
      head: findBoneIdx(names, ['head', 'Head']),
      jaw: findBoneIdx(names, ['jaw', 'Jaw', 'FACIAL_C_Jaw']),
      thighL: findBoneIdx(names, ['thigh_l', 'LeftUpLeg']),
      thighR: findBoneIdx(names, ['thigh_r', 'RightUpLeg']),
      calfL: findBoneIdx(names, ['calf_l', 'LeftLeg']),
      calfR: findBoneIdx(names, ['calf_r', 'RightLeg']),
      upperArmL: findBoneIdx(names, ['upperarm_l', 'LeftArm']),
      upperArmR: findBoneIdx(names, ['upperarm_r', 'RightArm']),
      lowerArmL: findBoneIdx(names, ['lowerarm_l', 'LeftForeArm']),
      lowerArmR: findBoneIdx(names, ['lowerarm_r', 'RightForeArm']),
      handL: findBoneIdx(names, ['hand_l', 'LeftHand']),
      handR: findBoneIdx(names, ['hand_r', 'RightHand']),
      eyelidL: findBoneIdx(names, ['FACIAL_L_EyelidUpperA', 'eyelid_l']),
      eyelidR: findBoneIdx(names, ['FACIAL_R_EyelidUpperA', 'eyelid_r']),
    };

    const headM = inst.getBoneWorldMatrix(names[this.boneMap.head] || 'head');
    const footM = inst.getBoneWorldMatrix(names[this.boneMap.calfL] || 'foot_l');
    if (headM && footM) {
      const span = Math.abs(headM.elements[13] - footM.elements[13]);
      if (span > 0.3) {
        this.splatScale = THREE.MathUtils.clamp(1.22 / span, 0.55, 2.2);
      }
    }
    inst.scale.setScalar(this.splatScale);
    inst.rotation.y = Math.PI / 2;

    inst.armature.poseModifier = (pose: SplatPose, _armature: SplatArmature) => {
      this.applyPoseToSplat(pose);
    };

    this.root.add(inst);
  }

  private rotateBoneEuler(pose: SplatPose, idx: number, ex: number, ey: number, ez: number): void {
    if (idx < 0 || idx >= pose.rotations.length) return;
    _splatQ.setFromEulerAngles(ex, ey, ez);
    _splatQ2.mul2(pose.rotations[idx], _splatQ);
    pose.rotations[idx].copy(_splatQ2);
  }

  /**
   * Advance this actor's idle clock and blend. First seeded frame starts at
   * full strength and at a seeded point in the cycle, so a still (or a
   * frozen silence frame, dt = 0) already shows the person; after that
   * amount changes blend in about a third of a second, and a hard guard
   * (idleAllowed) cuts idle to zero immediately.
   */
  private updateIdleState(p: ManPoseParams, dt: number): void {
    if (p.idleSeed === undefined) {
      this.idleBlend = 0;
      return;
    }
    const style = p.idleStyle ?? 'standing';
    if (!this.idleProfile || this.idleProfileSeed !== p.idleSeed || this.idleProfileStyle !== style) {
      this.idleProfile = buildIdleProfile(p.idleSeed, style);
      this.idleProfileSeed = p.idleSeed;
      this.idleProfileStyle = style;
    }
    const allowed = idleAllowed(p);
    const target = allowed ? clampRange(p.idleAmount ?? 1, 0, 1) : 0;
    if (!this.idleStarted) {
      this.idleStarted = true;
      this.idleClock = idleHash01(p.idleSeed, 99) * 60;
      this.idleBlend = target;
    } else if (!allowed) {
      this.idleBlend = 0;
    } else {
      this.idleBlend += (target - this.idleBlend) * Math.min(1, Math.max(0, dt) * 3.2);
      if (Math.abs(target - this.idleBlend) < 0.002) this.idleBlend = target;
    }
    this.idleClock += Math.max(0, dt);
  }

  /** Additive idle posture + slow life. Scalars and trig only, no allocations. */
  private applyIdleToSplat(pose: SplatPose): void {
    const pr = this.idleProfile;
    const amt = this.idleBlend;
    if (!pr || amt <= 0.003) return;
    const t = this.idleClock;

    const breath = Math.sin(t * pr.breathRate + pr.breathPhase) * pr.breathAmp;
    const shift = Math.sin(t * pr.shiftRate + pr.shiftPhase) * pr.swayAmp;
    // Look-around: two incommensurate sines through an S-curve, so the head
    // dwells where it lands and moves between glances instead of swinging
    // like a metronome. Period, phase and reach are all personal.
    let look = 0;
    let lookPitch = 0;
    if (pr.lookAmp > 0) {
      const x = t * pr.lookRate + pr.lookPhase;
      const v = (Math.sin(x) + 0.4 * Math.sin(x * 0.37 + 2.1)) / 1.4;
      const a = Math.abs(v);
      look = (v < 0 ? -1 : 1) * a * a * (3 - 2 * a) * pr.lookAmp;
      lookPitch = Math.sin(x * 0.53 + 1.7) * pr.lookAmp * 0.2;
    }
    // Sleepers only: a rare small stir, roughly once in twenty seconds.
    const twitch = pr.twitchAmp > 0
      ? Math.pow(Math.max(0, Math.sin(t * 0.31 + pr.twitchPhase)), 32) * pr.twitchAmp
      : 0;

    const pelvisRoll = clampRange(pr.pelvisRoll + shift * 0.9, -3.5, 3.5);
    this.rotateBoneEuler(pose, this.boneMap.pelvis, 0, pr.pelvisYaw * amt, pelvisRoll * amt);

    const lean = pr.lean;
    const torsoYaw = pr.torsoYaw + look * 0.14;
    const torsoRoll = pr.torsoRoll - shift * 1.6;
    this.rotateBoneEuler(pose, this.boneMap.spine01,
      lean * 0.24 * amt, torsoYaw * 0.3 * amt, torsoRoll * 0.25 * amt);
    this.rotateBoneEuler(pose, this.boneMap.spine02,
      (lean * 0.26 - breath * 0.2) * amt, torsoYaw * 0.3 * amt, torsoRoll * 0.3 * amt);
    this.rotateBoneEuler(pose, this.boneMap.spine03,
      (lean * 0.26 - breath * 0.45) * amt, torsoYaw * 0.25 * amt, torsoRoll * 0.25 * amt);
    this.rotateBoneEuler(pose, this.boneMap.spine04,
      (lean * 0.14 - breath * 0.35) * amt, torsoYaw * 0.15 * amt, torsoRoll * 0.2 * amt);
    this.rotateBoneEuler(pose, this.boneMap.spine05, lean * 0.1 * amt, 0, 0);

    const headPitch = pr.headPitch + lookPitch - breath * 0.4;
    const headYaw = pr.headYaw + look;
    const headRoll = pr.headRoll + shift * 1.2 + twitch;
    this.rotateBoneEuler(pose, this.boneMap.neck01,
      headPitch * 0.3 * amt, headYaw * 0.3 * amt, headRoll * 0.3 * amt);
    this.rotateBoneEuler(pose, this.boneMap.head,
      headPitch * 0.7 * amt, headYaw * 0.7 * amt, headRoll * 0.7 * amt);

    // One soft knee (thigh a little forward so the foot stays planted).
    this.rotateBoneEuler(pose, this.boneMap.thighL, -pr.kneeL * 0.35 * amt, 0, 0);
    this.rotateBoneEuler(pose, this.boneMap.calfL, pr.kneeL * amt, 0, 0);
    this.rotateBoneEuler(pose, this.boneMap.thighR, -pr.kneeR * 0.35 * amt, 0, 0);
    this.rotateBoneEuler(pose, this.boneMap.calfR, pr.kneeR * amt, 0, 0);

    // Arms on the measured axes, re-clamped after the breathing/sway life
    // is added so the total never leaves the probed safe ranges.
    const shoulder = breath * 0.8;
    this.rotateBoneEuler(pose, this.boneMap.upperArmL,
      clampRange(pr.uXL + shoulder, -10, 14) * amt,
      clampRange(pr.uYL + shift * 2.2, -30, 8) * amt, 0);
    this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0,
      clampRange(pr.lYL - breath * 0.7, -85, -5) * amt, 0);
    this.rotateBoneEuler(pose, this.boneMap.upperArmR,
      clampRange(pr.uXR + shoulder, -10, 14) * amt,
      clampRange(pr.uYR - shift * 2.2, -30, 8) * amt, 0);
    this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0,
      clampRange(pr.lYR - breath * 0.7 - twitch * 2, -85, -5) * amt, 0);
  }

  private applyPoseToSplat(pose: SplatPose): void {
    const p = this.currentPose;

    // Planted-facing guard for the standing idle, defence in depth behind
    // the strict clip classifier in AssetStore (which was the real bug: an
    // unmatched turn-right-90.glb used to overwrite standingIdle). The real
    // idle's pelvis stays within ~3.3 deg of any point in its loop, so a
    // 7 deg cone around the first idle frame never touches it -- but no
    // clip that ever lands in this slot again can spin, drift or turn a
    // standing person away from their staged facing. The engine already
    // pins pelvis X/Z and the root bone. Scripted clips are untouched.
    if (this.activeClipKind === 'standingIdle' && (p.supineAmount ?? 0) <= 0.2 && this.boneMap.pelvis >= 0) {
      const q = pose.rotations[this.boneMap.pelvis];
      if (q) {
        if (!this.idlePelvisRef) {
          this.idlePelvisRef = q.clone();
        } else {
          const dot = Math.min(1, Math.abs(q.dot(this.idlePelvisRef)));
          const deltaDeg = (2 * Math.acos(dot) * 180) / Math.PI;
          if (deltaDeg > 7) {
            _splatQ.copy(q);
            q.slerp(this.idlePelvisRef, _splatQ, 7 / deltaDeg);
          }
        }
      }
    }

    if (p.stripHorizontalRootMotion && this.boneMap.pelvis >= 0 && pose.positions?.length > this.boneMap.pelvis) {
      const pelvisPos = pose.positions[this.boneMap.pelvis];
      if (pelvisPos) {
        if (!this.basePelvisXZ) {
          this.basePelvisXZ = [pelvisPos.x, pelvisPos.z];
        }
        pelvisPos.x = this.basePelvisXZ[0];
        pelvisPos.z = this.basePelvisXZ[1];
      }
    }

    const arch = p.spineArchDeg ?? 0;
    const opis = clamp01Range(p.opisthotonus ?? 0);
    const torsoLean = p.torsoLeanDeg ?? 0;
    const torsoYaw = p.torsoYawDeg ?? 0;
    const headPitch = p.headPitchDeg ?? 0;
    const headYaw = p.headYawDeg ?? 0;
    const headRoll = p.headRollDeg ?? 0;
    const jawDeg = THREE.MathUtils.clamp(p.jawDeg ?? 0, 0, 12);
    const kneeBend = p.kneeBendDeg ?? 0;
    const armHang = p.armHangFactor ?? 0;
    const handReach = p.handReach ?? 0;
    const supine = p.supineAmount ?? 0;
    const gMode = p.gestureMode ?? 'none';
    const gPhase = p.gesturePhase ?? 0;
    const gAmp = p.gestureIntensity ?? 1;

    if (supine > 0.001 && this.boneMap.pelvis >= 0) {
      this.rotateBoneEuler(pose, this.boneMap.pelvis, -supine * 90, 0, 0);
    }

    if (opis > 0.005 && this.boneMap.pelvis >= 0) {
      // Tilt pelvis so stomach/pelvis forms the high apex while legs angle down toward the bed
      this.rotateBoneEuler(pose, this.boneMap.pelvis, opis * 16, 0, 0);
    }

    const netArch = arch - torsoLean;
    if (Math.abs(netArch) > 0.01 || Math.abs(torsoYaw) > 0.01) {
      this.rotateBoneEuler(pose, this.boneMap.spine01, -netArch * 0.2, torsoYaw * 0.35, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine02, -netArch * 0.22, torsoYaw * 0.3, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine03, -netArch * 0.24, torsoYaw * 0.2, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine04, -netArch * 0.2, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine05, -netArch * 0.14, 0, 0);
    }

    if (Math.abs(headPitch) > 0.01 || Math.abs(headYaw) > 0.01 || Math.abs(headRoll) > 0.01) {
      this.rotateBoneEuler(pose, this.boneMap.neck01, headPitch * 0.3, headYaw * 0.3, headRoll * 0.3);
      this.rotateBoneEuler(pose, this.boneMap.head, headPitch * 0.7, headYaw * 0.7, headRoll * 0.7);
    }

    if (jawDeg > 0.1 && this.boneMap.jaw >= 0) {
      this.rotateBoneEuler(pose, this.boneMap.jaw, jawDeg, 0, 0);
    }

    if (kneeBend > 0.1) {
      this.rotateBoneEuler(pose, this.boneMap.thighL, -kneeBend * 0.25, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.thighR, -kneeBend * 0.25, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.calfL, kneeBend, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.calfR, kneeBend, 0, 0);
    }

    if (opis > 0.005) {
      // Measured vsplat leg pitch axis is local Y (+Y = forward/up, -Y = backward/down toward bed)
      this.rotateBoneEuler(pose, this.boneMap.thighL, 0, -24 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.thighR, 0, -24 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.calfL, 0, -34 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.calfR, 0, -34 * opis, 0);

      // Symmetrically sweep arms behind/below the arched torso toward the bed (local Y + sweeps back, X + abducts slightly)
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 24 * opis, 54 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, 24 * opis, 54 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, 26 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, 26 * opis, 0);
    }

    const seated = p.seatedFactor ?? 0;
    if (seated > 0.01) {
      // Real chair sit. Scene 17 probe on the real vsplat: local X
      // spreads the knees sideways; pitch is local Y, same as the
      // measured arm axes -- positive raises the thigh forward to
      // horizontal, calves pitch back so the shins drop to the floor.
      // No pelvis pitch (that slouches the splat diagonally, per the
      // scene 16 couch probes).
      this.rotateBoneEuler(pose, this.boneMap.thighL, 0, 86 * seated, 0);
      this.rotateBoneEuler(pose, this.boneMap.thighR, 0, 86 * seated, 0);
      this.rotateBoneEuler(pose, this.boneMap.calfL, 0, -82 * seated, 0);
      this.rotateBoneEuler(pose, this.boneMap.calfR, 0, -82 * seated, 0);
    }

    if (armHang > 0.01 || handReach > 0.01) {
      // MEASURED splat arm axes (Dec 10 probe on the real vsplat): local Y =
      // pitch (negative raises the arm FORWARD, same sign both arms), local X =
      // abduction (positive out to a T, negative adducts across the chest).
      // The old code pitched on X, so a "-68 point" adducted the upper arm
      // through the torso -- shoulder stub + detached forearm on the chest.
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, armHang * 65, -handReach * 22, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, armHang * 65, -handReach * 58, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -handReach * 18, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -handReach * 14, 0);
    }

    const phoneHold = p.phoneHold ?? 0;
    if (phoneHold > 0.01) {
      // Two-handed landscape phone hold, probed on the real vsplat:
      // Y pitch forward, slight X adduction so the wrists meet in front.
      const ux=-7, uy=-23, uz=0, lx=0, ly=-72, lz=0, hx=0;
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, ux*phoneHold, uy*phoneHold, uz*phoneHold);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, ux*phoneHold, uy*phoneHold, -uz*phoneHold);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, lx*phoneHold, ly*phoneHold, lz*phoneHold);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, lx*phoneHold, ly*phoneHold, -lz*phoneHold);
      this.rotateBoneEuler(pose, this.boneMap.handL, hx*phoneHold, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.handR, hx*phoneHold, 0, 0);
    }

    const armrest = p.armrestFactor ?? 0;
    if (armrest > 0.01) {
      // Forearms laid forward on chair armrests (scene 17): slight X
      // abduction so the elbows sit out on the pads, elbows bent hard on
      // the measured Y pitch axis, wrists apart -- never meeting.
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 20 * armrest, -6 * armrest, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, 20 * armrest, -6 * armrest, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -74 * armrest, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -74 * armrest, 0);
    }

    // Taunting gestures on the measured axes: pitch on Y (forward), only a
    // few degrees of X for in/out. Elbows always keep a bend so the forearm
    // stays visibly connected to the upper arm.
    if (gMode === 'point') {
      const punch = 0.5 + 0.5 * Math.sin(gPhase * 2.0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -4, -52 - punch * 16 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -18 + punch * 8, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 4, -14 - punch * 8 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -42, 0);
    } else if (gMode === 'beckon') {
      const curl = 0.5 + 0.5 * Math.sin(gPhase * 2.4);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -2, -38, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -35 - curl * 45 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 4, -10, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -30, 0);
    } else if (gMode === 'beatChest') {
      const thump = Math.pow(0.5 + 0.5 * Math.sin(gPhase * 2.6), 2);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -12, -26 - thump * 8 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -78 - thump * 22 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 6, -16, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -38, 0);
    } else if (gMode === 'chop') {
      const chop = Math.sin(gPhase * 2.5);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -2, -36 + chop * 18 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -55 - chop * 14 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 2, -32 - chop * 15 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -50 + chop * 12 * gAmp, 0);
    } else if (gMode === 'count') {
      const step = Math.sin(gPhase * 2.2);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, -6, -24, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -72, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -4, -30 - Math.abs(step) * 10 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -58 - step * 16 * gAmp, 0);
    } else if (gMode === 'waveOff') {
      const wave = Math.sin(gPhase * 2.4);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, 14 + wave * 8 * gAmp, -42, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -48 - wave * 18 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 4, -12, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -32, 0);
    } else if (gMode === 'preacher') {
      const spread = 0.5 + 0.5 * Math.sin(gPhase * 1.9);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 16 + spread * 10, -34 - spread * 12 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, -38, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, 16 + spread * 10, -34 - spread * 12 * gAmp, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, -38, 0);
    }

    // Idle personality last; its blend is already zero whenever anything
    // above (gesture, phone, reach, arch, supine, scripted clip) is active.
    this.applyIdleToSplat(pose);
  }

  /** World position of a named splat bone as of last update (prop attachment). */
  public getBoneWorldPosition(name: string, target = new THREE.Vector3()): THREE.Vector3 | null {
    if (!this.splat) return null;
    const m = this.splat.getBoneWorldMatrix(name);
    if (!m) return null;
    return target.setFromMatrixPosition(m);
  }
  public get isSplat(): boolean { return !!this.splat; }
  public getSplat(): SplatCharacter | null { return this.splat; }
  public setColorModifier(modifier: SplatColorModifier | null): void {
    this.splat?.setColorModifier(modifier);
  }

  public setPose(pose: ManPoseParams, dt: number): void {
    this.currentPose = pose;
    this.updateIdleState(pose, dt);

    if (this.splat) {
      const desired = pose.clipKind ?? 'none';
      const fallbackClip =
        desired === 'none' && (pose.supineAmount ?? 0) < 0.2 && this.assets.clips.standingIdle
          ? 'standingIdle'
          : desired;

      let targetClip: SplatClip | undefined =
        fallbackClip !== 'none' ? this.assets.clips[fallbackClip] : undefined;

      if (!targetClip && fallbackClip !== 'none' && (pose.supineAmount ?? 0) < 0.2) {
        targetClip = this.assets.clips.standingIdle;
      }

      if (fallbackClip !== this.activeClipKind || (targetClip && !this.splat.isPlaying)) {
        this.activeClipKind = fallbackClip;
        this.basePelvisXZ = null;
        if (targetClip) {
          this.splat.play(targetClip, { loop: true });
          // Scene phase offset plus, for seeded standing idles, a personal
          // point in the loop -- so groups desync even where a scene passes
          // no offset. Scripted clips keep their exact scene phase.
          const seedPhase =
            fallbackClip === 'standingIdle' && pose.idleSeed !== undefined && this.idleProfile
              ? this.idleProfile.clipPhase01 * Math.max(0.1, targetClip.duration)
              : 0;
          const startPhase = (pose.clipPhaseOffset ?? 0) + seedPhase;
          if (startPhase) {
            this.splat.time = startPhase % Math.max(0.1, targetClip.duration);
          }
          this.splat.rotation.y = Math.PI;
        } else {
          this.splat.stop(0.2);
          this.splat.rotation.y = Math.PI / 2;
        }
      }

      if (pose.brightness !== undefined || pose.screenReflect) {
        const b = THREE.MathUtils.clamp(pose.brightness ?? 1, 0.08, 1);
        if (pose.screenReflect && pose.screenReflect > 0.15) {
          this.splat.setTint(0x6e9eff, clamp01Range(pose.screenReflect * 0.28));
        } else if (b < 0.99) {
          this.splat.setTintMultiply(0x0a0a0c, 1 - b);
        } else {
          this.splat.setTint(0xffffff, 0);
        }
      }

      // Personal playback rate (0.8-1.2x) for seeded standing idles only:
      // the same clip drifts apart instead of marching in step. Every other
      // clip, and every unseeded actor, runs at exact scene dt. The idle
      // clock above always runs on real dt.
      const clipDt =
        fallbackClip === 'standingIdle' && pose.idleSeed !== undefined && this.idleProfile
          ? dt * this.idleProfile.clipRate
          : dt;
      this.splat.update(clipDt);
    }
  }
}
