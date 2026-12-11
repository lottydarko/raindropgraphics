import * as THREE from 'three';
import {
  SplatCharacter,
  SplatClip,
  SplatEngine,
  Quat as SplatQuat,
  Pose as SplatPose,
  Armature as SplatArmature,
} from '@viggle/splat-engine-three';
import { AssetStore, ClipKey } from './AssetStore';
import { createCharacterTextures } from './proceduralTextures';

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

interface SharedProceduralAssets {
  geometries: THREE.BufferGeometry[];
  materials: {
    skin: THREE.MeshStandardMaterial;
    lottySkin: THREE.MeshStandardMaterial;
    hair: THREE.MeshStandardMaterial;
    shirt: THREE.MeshStandardMaterial;
    lottyTop: THREE.MeshStandardMaterial;
    labCoat: THREE.MeshStandardMaterial;
    cargo: THREE.MeshStandardMaterial;
    shoe: THREE.MeshStandardMaterial;
    headphoneWhite: THREE.MeshStandardMaterial;
    headphonePad: THREE.MeshStandardMaterial;
    headphoneMetal: THREE.MeshStandardMaterial;
    sclera: THREE.MeshStandardMaterial;
    pupil: THREE.MeshBasicMaterial;
    lip: THREE.MeshStandardMaterial;
    mouthFloor: THREE.MeshStandardMaterial;
  };
  geo: {
    pelvis: THREE.BufferGeometry;
    abdomen: THREE.BufferGeometry;
    chest: THREE.BufferGeometry;
    collar: THREE.BufferGeometry;
    shirtHem: THREE.BufferGeometry;
    coatChest: THREE.BufferGeometry;
    coatSkirt: THREE.BufferGeometry;
    neck: THREE.BufferGeometry;
    cranium: THREE.BufferGeometry;
    jaw: THREE.BufferGeometry;
    hairCap: THREE.BufferGeometry;
    hairBun: THREE.BufferGeometry;
    hairBraid: THREE.BufferGeometry;
    beard: THREE.BufferGeometry;
    brow: THREE.BufferGeometry;
    nose: THREE.BufferGeometry;
    ear: THREE.BufferGeometry;
    eyeBall: THREE.BufferGeometry;
    iris: THREE.BufferGeometry;
    eyelid: THREE.BufferGeometry;
    lip: THREE.BufferGeometry;
    mouthFloor: THREE.BufferGeometry;
    hpBand: THREE.BufferGeometry;
    hpYoke: THREE.BufferGeometry;
    hpCup: THREE.BufferGeometry;
    hpPad: THREE.BufferGeometry;
    upperArm: THREE.BufferGeometry;
    foreArm: THREE.BufferGeometry;
    hand: THREE.BufferGeometry;
    thigh: THREE.BufferGeometry;
    cargoPocket: THREE.BufferGeometry;
    cargoStrap: THREE.BufferGeometry;
    calf: THREE.BufferGeometry;
    shoe: THREE.BufferGeometry;
  };
}

let cachedShared: SharedProceduralAssets | null = null;

function getSharedProceduralAssets(maxAniso: number): SharedProceduralAssets {
  if (cachedShared) return cachedShared;
  const tex = createCharacterTextures(maxAniso);

  const skin = new THREE.MeshStandardMaterial({
    map: tex.skinMap,
    bumpMap: tex.skinBump,
    bumpScale: 0.004,
    roughness: 0.56,
    metalness: 0.02,
  });
  const lottySkin = new THREE.MeshStandardMaterial({
    color: 0x9b6e54,
    bumpMap: tex.skinBump,
    bumpScale: 0.003,
    roughness: 0.52,
    metalness: 0.02,
  });
  const hair = new THREE.MeshStandardMaterial({
    color: 0x120f0d,
    roughness: 0.88,
    metalness: 0.02,
  });
  const shirt = new THREE.MeshStandardMaterial({
    map: tex.shirtMap,
    bumpMap: tex.shirtBump,
    bumpScale: 0.006,
    color: 0xf4f5f7,
    roughness: 0.82,
    metalness: 0.0,
  });
  const lottyTop = new THREE.MeshStandardMaterial({
    map: tex.shirtMap,
    color: 0x262932,
    roughness: 0.78,
    metalness: 0.02,
  });
  const labCoat = new THREE.MeshStandardMaterial({
    color: 0xe6e9ee,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const cargo = new THREE.MeshStandardMaterial({
    map: tex.cargoMap,
    bumpMap: tex.cargoBump,
    bumpScale: 0.009,
    color: 0x191a1d,
    roughness: 0.85,
    metalness: 0.03,
  });
  const shoe = new THREE.MeshStandardMaterial({
    color: 0x101113,
    roughness: 0.72,
    metalness: 0.08,
  });
  const headphoneWhite = new THREE.MeshStandardMaterial({
    color: 0xf1f2f5,
    roughness: 0.28,
    metalness: 0.06,
  });
  const headphonePad = new THREE.MeshStandardMaterial({
    color: 0xe6e7eb,
    roughness: 0.65,
    metalness: 0.02,
  });
  const headphoneMetal = new THREE.MeshStandardMaterial({
    color: 0xd0d3d8,
    roughness: 0.25,
    metalness: 0.8,
  });
  const sclera = new THREE.MeshStandardMaterial({
    color: 0xe2dfd8,
    roughness: 0.14,
    metalness: 0.0,
  });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x090808 });
  const lip = new THREE.MeshStandardMaterial({
    color: 0x5c3631,
    roughness: 0.52,
    metalness: 0.02,
  });
  const mouthFloor = new THREE.MeshStandardMaterial({
    color: 0x241010,
    roughness: 0.85,
  });

  const geo = {
    pelvis: new THREE.CylinderGeometry(0.158, 0.145, 0.18, 16),
    abdomen: new THREE.CylinderGeometry(0.145, 0.15, 0.22, 16),
    chest: new THREE.CylinderGeometry(0.188, 0.148, 0.28, 18),
    collar: new THREE.TorusGeometry(0.085, 0.015, 10, 20),
    shirtHem: new THREE.CylinderGeometry(0.162, 0.165, 0.06, 18),
    coatChest: new THREE.CylinderGeometry(0.205, 0.166, 0.34, 18, 1, false, Math.PI * 0.16, Math.PI * 1.68),
    coatSkirt: new THREE.CylinderGeometry(0.175, 0.21, 0.44, 18, 1, true, Math.PI * 0.14, Math.PI * 1.72),
    neck: new THREE.CylinderGeometry(0.056, 0.064, 0.12, 14),
    cranium: new THREE.SphereGeometry(0.102, 22, 18),
    jaw: new THREE.CylinderGeometry(0.082, 0.062, 0.085, 16),
    hairCap: new THREE.SphereGeometry(0.1045, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairBun: new THREE.SphereGeometry(0.044, 12, 10),
    hairBraid: new THREE.CapsuleGeometry(0.022, 0.18, 6, 10),
    beard: new THREE.SphereGeometry(0.089, 16, 12, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52),
    brow: new THREE.BoxGeometry(0.026, 0.0055, 0.01),
    nose: new THREE.ConeGeometry(0.017, 0.045, 8),
    ear: new THREE.SphereGeometry(0.024, 10, 10),
    eyeBall: new THREE.SphereGeometry(0.0135, 12, 12),
    iris: new THREE.SphereGeometry(0.008, 10, 10),
    eyelid: new THREE.SphereGeometry(0.0155, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    lip: new THREE.BoxGeometry(0.038, 0.007, 0.012),
    mouthFloor: new THREE.BoxGeometry(0.026, 0.009, 0.014),
    hpBand: new THREE.TorusGeometry(0.114, 0.013, 12, 28, Math.PI * 1.18),
    hpYoke: new THREE.BoxGeometry(0.012, 0.04, 0.016),
    hpCup: new THREE.CylinderGeometry(0.044, 0.044, 0.032, 20),
    hpPad: new THREE.TorusGeometry(0.036, 0.013, 10, 20),
    upperArm: new THREE.CapsuleGeometry(0.048, 0.23, 8, 14),
    foreArm: new THREE.CapsuleGeometry(0.038, 0.21, 8, 14),
    hand: new THREE.BoxGeometry(0.042, 0.115, 0.068),
    thigh: new THREE.CapsuleGeometry(0.082, 0.34, 8, 14),
    cargoPocket: new THREE.BoxGeometry(0.032, 0.14, 0.11),
    cargoStrap: new THREE.BoxGeometry(0.012, 0.17, 0.018),
    calf: new THREE.CapsuleGeometry(0.058, 0.34, 8, 14),
    shoe: new THREE.BoxGeometry(0.095, 0.075, 0.24),
  };

  geo.pelvis.scale(1.08, 1, 0.72);
  geo.abdomen.scale(1.06, 1, 0.72);
  geo.chest.scale(1.16, 1, 0.72);
  geo.shirtHem.scale(1.09, 1, 0.75);
  geo.coatChest.scale(1.16, 1, 0.78);
  geo.coatSkirt.scale(1.1, 1, 0.8);
  geo.cranium.scale(0.92, 1.06, 1.02);
  geo.jaw.scale(0.9, 1, 0.96);
  geo.hairCap.scale(0.93, 1.05, 1.03);
  geo.beard.scale(0.92, 1.02, 1.04);
  geo.ear.scale(0.45, 1.15, 0.8);
  geo.hpCup.rotateZ(Math.PI / 2);

  cachedShared = {
    geometries: Object.values(geo),
    materials: {
      skin,
      lottySkin,
      hair,
      shirt,
      lottyTop,
      labCoat,
      cargo,
      shoe,
      headphoneWhite,
      headphonePad,
      headphoneMetal,
      sclera,
      pupil,
      lip,
      mouthFloor,
    },
    geo,
  };
  return cachedShared;
}

class ProceduralManRig {
  public readonly root = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  private readonly spineLower = new THREE.Group();
  private readonly spineUpper = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly jawPivot = new THREE.Group();
  private readonly browL = new THREE.Mesh();
  private readonly browR = new THREE.Mesh();
  private readonly eyeGroupL = new THREE.Group();
  private readonly eyeGroupR = new THREE.Group();
  private readonly eyelidL = new THREE.Mesh();
  private readonly eyelidR = new THREE.Mesh();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly foreArmL = new THREE.Group();
  private readonly foreArmR = new THREE.Group();
  private readonly handL = new THREE.Mesh();
  private readonly handR = new THREE.Mesh();
  private readonly thighL = new THREE.Group();
  private readonly thighR = new THREE.Group();
  private readonly calfL = new THREE.Group();
  private readonly calfR = new THREE.Group();
  private readonly chestGroup = new THREE.Group();

  private readonly localMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly baseColors: THREE.Color[] = [];
  private idleClock = 0;

  constructor(
    maxAniso: number,
    cloneMaterials = false,
    labCoat = false,
    female = false,
    lotty = false,
  ) {
    const shared = getSharedProceduralAssets(maxAniso);
    const baseSkin = lotty ? shared.materials.lottySkin : shared.materials.skin;
    const baseShirt = lotty ? shared.materials.lottyTop : shared.materials.shirt;

    const mats = cloneMaterials
      ? {
          skin: baseSkin.clone(),
          hair: shared.materials.hair.clone(),
          shirt: baseShirt.clone(),
          labCoat: shared.materials.labCoat.clone(),
          cargo: shared.materials.cargo.clone(),
          shoe: shared.materials.shoe.clone(),
          headphoneWhite: shared.materials.headphoneWhite.clone(),
          headphonePad: shared.materials.headphonePad.clone(),
          headphoneMetal: shared.materials.headphoneMetal.clone(),
          sclera: shared.materials.sclera.clone(),
          lip: shared.materials.lip.clone(),
        }
      : {
          skin: baseSkin,
          hair: shared.materials.hair,
          shirt: baseShirt,
          labCoat: shared.materials.labCoat,
          cargo: shared.materials.cargo,
          shoe: shared.materials.shoe,
          headphoneWhite: shared.materials.headphoneWhite,
          headphonePad: shared.materials.headphonePad,
          headphoneMetal: shared.materials.headphoneMetal,
          sclera: shared.materials.sclera,
          lip: shared.materials.lip,
        };

    if (cloneMaterials) {
      Object.values(mats).forEach((m) => {
        this.localMaterials.push(m);
        this.baseColors.push(m.color.clone());
      });
    }

    const { geo } = shared;
    const isFemale = female || lotty;
    const shoulderRatio = isFemale ? 0.84 : 1.0;

    this.root.add(this.bodyPivot);
    this.pelvis.position.set(0, 0.94, 0);
    this.bodyPivot.add(this.pelvis);

    const pelvisMesh = new THREE.Mesh(geo.pelvis, mats.cargo);
    pelvisMesh.scale.set(isFemale ? 1.02 : 1, 1, 1);
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    this.pelvis.add(pelvisMesh);

    const hemMesh = new THREE.Mesh(geo.shirtHem, mats.shirt);
    hemMesh.position.y = 0.07;
    hemMesh.scale.set(1, 1.45, 1);
    hemMesh.castShadow = true;
    this.pelvis.add(hemMesh);

    this.spineLower.position.set(0, 0.07, 0);
    this.pelvis.add(this.spineLower);
    const abdomenMesh = new THREE.Mesh(geo.abdomen, mats.shirt);
    abdomenMesh.position.y = 0.115;
    abdomenMesh.scale.set(isFemale ? 0.86 : 1, 1.18, isFemale ? 0.9 : 1);
    abdomenMesh.castShadow = true;
    abdomenMesh.receiveShadow = true;
    this.spineLower.add(abdomenMesh);

    this.spineUpper.position.set(0, 0.2, 0);
    this.spineLower.add(this.spineUpper);
    this.spineUpper.add(this.chestGroup);
    const chestMesh = new THREE.Mesh(geo.chest, mats.shirt);
    chestMesh.position.y = 0.135;
    chestMesh.scale.set(shoulderRatio, 1.06, isFemale ? 0.94 : 1);
    chestMesh.castShadow = true;
    chestMesh.receiveShadow = true;
    this.chestGroup.add(chestMesh);

    if (labCoat) {
      const coatTop = new THREE.Mesh(geo.coatChest, mats.labCoat);
      coatTop.position.set(0, 0.12, 0.005);
      coatTop.scale.set(shoulderRatio, 1, 1);
      coatTop.castShadow = true;
      this.chestGroup.add(coatTop);

      const coatSkirt = new THREE.Mesh(geo.coatSkirt, mats.labCoat);
      coatSkirt.position.set(0, -0.14, 0.005);
      coatSkirt.castShadow = true;
      this.pelvis.add(coatSkirt);
    }

    const collar = new THREE.Mesh(geo.collar, mats.shirt);
    collar.rotation.x = Math.PI / 2 + 0.15;
    collar.position.set(0, 0.275, 0.01);
    this.chestGroup.add(collar);

    this.neck.position.set(0, 0.28, 0);
    this.spineUpper.add(this.neck);
    const neckMesh = new THREE.Mesh(geo.neck, mats.skin);
    neckMesh.position.y = 0.055;
    neckMesh.scale.set(isFemale ? 0.86 : 1, 1, isFemale ? 0.86 : 1);
    neckMesh.castShadow = true;
    this.neck.add(neckMesh);

    this.head.position.set(0, 0.115, 0.008);
    this.neck.add(this.head);

    const cranium = new THREE.Mesh(geo.cranium, mats.skin);
    cranium.position.set(0, 0.075, 0);
    cranium.castShadow = true;
    this.head.add(cranium);

    this.jawPivot.position.set(0, 0.038, 0.012);
    this.head.add(this.jawPivot);

    const jawMesh = new THREE.Mesh(geo.jaw, mats.skin);
    jawMesh.position.set(0, -0.012, 0.004);
    jawMesh.castShadow = true;
    this.jawPivot.add(jawMesh);

    const mouthInner = new THREE.Mesh(geo.mouthFloor, shared.materials.mouthFloor);
    mouthInner.position.set(0, 0.001, 0.068);
    this.jawPivot.add(mouthInner);

    const upperLip = new THREE.Mesh(geo.lip, mats.lip);
    upperLip.position.set(0, 0.043, 0.091);
    this.head.add(upperLip);

    const lowerLip = new THREE.Mesh(geo.lip, mats.lip);
    lowerLip.position.set(0, -0.001, 0.08);
    this.jawPivot.add(lowerLip);

    const hairCap = new THREE.Mesh(geo.hairCap, mats.hair);
    hairCap.position.set(0, 0.082, -0.004);
    hairCap.rotation.x = -0.18;
    this.head.add(hairCap);

    if (isFemale) {
      if (lotty) {
        [-1, 1].forEach((side) => {
          const braid = new THREE.Mesh(geo.hairBraid, mats.hair);
          braid.position.set(side * 0.096, 0.01, -0.015);
          braid.rotation.z = side * 0.12;
          this.head.add(braid);
        });
      } else {
        const bun = new THREE.Mesh(geo.hairBun, mats.hair);
        bun.position.set(0, 0.088, -0.115);
        this.head.add(bun);
      }
    } else {
      const beard = new THREE.Mesh(geo.beard, mats.hair);
      beard.position.set(0, 0.004, 0.006);
      this.jawPivot.add(beard);
    }

    const nose = new THREE.Mesh(geo.nose, mats.skin);
    nose.rotation.x = Math.PI * 0.44;
    nose.position.set(0, 0.056, 0.102);
    this.head.add(nose);

    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(geo.ear, mats.skin);
      ear.position.set(side * 0.094, 0.058, -0.005);
      this.head.add(ear);

      const eyeGroup = side < 0 ? this.eyeGroupL : this.eyeGroupR;
      eyeGroup.position.set(side * 0.032, 0.072, 0.086);
      eyeGroup.scale.set(1.05, 0.78, 1.0);
      this.head.add(eyeGroup);

      const eyeBall = new THREE.Mesh(geo.eyeBall, mats.sclera);
      eyeGroup.add(eyeBall);
      const iris = new THREE.Mesh(geo.iris, shared.materials.pupil);
      iris.position.z = 0.008;
      eyeGroup.add(iris);

      const lid = side < 0 ? this.eyelidL : this.eyelidR;
      lid.geometry = geo.eyelid;
      lid.material = mats.skin;
      lid.rotation.x = -0.45;
      eyeGroup.add(lid);

      const brow = side < 0 ? this.browL : this.browR;
      brow.geometry = geo.brow;
      brow.material = mats.hair;
      brow.position.set(side * 0.033, 0.092, 0.094);
      this.head.add(brow);
    });

    if (!isFemale) {
      const hpBand = new THREE.Mesh(geo.hpBand, mats.headphoneWhite);
      hpBand.position.set(0, 0.082, -0.004);
      hpBand.rotation.z = -Math.PI * 0.09;
      hpBand.castShadow = true;
      this.head.add(hpBand);

      [-1, 1].forEach((side) => {
        const yoke = new THREE.Mesh(geo.hpYoke, mats.headphoneMetal);
        yoke.position.set(side * 0.112, 0.086, -0.004);
        this.head.add(yoke);

        const cup = new THREE.Mesh(geo.hpCup, mats.headphoneWhite);
        cup.position.set(side * 0.115, 0.058, -0.004);
        cup.castShadow = true;
        this.head.add(cup);

        const pad = new THREE.Mesh(geo.hpPad, mats.headphonePad);
        pad.rotation.y = Math.PI / 2;
        pad.position.set(side * 0.099, 0.058, -0.004);
        this.head.add(pad);
      });
    }

    [-1, 1].forEach((side) => {
      const upper = side < 0 ? this.armL : this.armR;
      const fore = side < 0 ? this.foreArmL : this.foreArmR;
      const hand = side < 0 ? this.handL : this.handR;
      upper.position.set(side * 0.215 * shoulderRatio, 0.242, 0.005);
      this.spineUpper.add(upper);

      const armMat = labCoat ? mats.labCoat : lotty ? mats.shirt : mats.skin;
      const uMesh = new THREE.Mesh(geo.upperArm, armMat);
      uMesh.position.y = -0.145;
      uMesh.scale.set(isFemale ? 0.82 : 1, 1, isFemale ? 0.82 : 1);
      uMesh.castShadow = true;
      upper.add(uMesh);

      fore.position.set(0, -0.285, 0);
      upper.add(fore);
      const fMesh = new THREE.Mesh(geo.foreArm, labCoat ? mats.labCoat : mats.skin);
      fMesh.position.y = -0.135;
      fMesh.scale.set(isFemale ? 0.82 : 1, 1, isFemale ? 0.82 : 1);
      fMesh.castShadow = true;
      fore.add(fMesh);

      hand.geometry = geo.hand;
      hand.material = mats.skin;
      hand.position.y = -0.295;
      hand.castShadow = true;
      fore.add(hand);
    });

    [-1, 1].forEach((side) => {
      const thigh = side < 0 ? this.thighL : this.thighR;
      const calf = side < 0 ? this.calfL : this.calfR;
      thigh.position.set(side * 0.102 * (isFemale ? 0.94 : 1), -0.04, 0);
      this.pelvis.add(thigh);

      const tMesh = new THREE.Mesh(geo.thigh, mats.cargo);
      tMesh.position.y = -0.22;
      tMesh.scale.set(isFemale ? 0.9 : 1, 1, isFemale ? 0.9 : 1);
      tMesh.castShadow = true;
      tMesh.receiveShadow = true;
      thigh.add(tMesh);

      if (!labCoat && !isFemale) {
        const pocket = new THREE.Mesh(geo.cargoPocket, mats.cargo);
        pocket.position.set(side * 0.076, -0.26, 0.01);
        pocket.castShadow = true;
        thigh.add(pocket);

        const strap = new THREE.Mesh(geo.cargoStrap, mats.cargo);
        strap.position.set(side * 0.088, -0.35, -0.02);
        strap.rotation.z = side * 0.06;
        thigh.add(strap);
      }

      calf.position.set(0, -0.44, 0);
      thigh.add(calf);
      const cMesh = new THREE.Mesh(geo.calf, mats.cargo);
      cMesh.position.y = -0.21;
      cMesh.scale.set(isFemale ? 0.88 : 1, 1, isFemale ? 0.88 : 1);
      cMesh.castShadow = true;
      cMesh.receiveShadow = true;
      calf.add(cMesh);

      const shoeMesh = new THREE.Mesh(geo.shoe, mats.shoe);
      shoeMesh.position.set(0, -0.422, 0.048);
      shoeMesh.castShadow = true;
      shoeMesh.receiveShadow = true;
      calf.add(shoeMesh);
    });
  }

  public applyPose(p: ManPoseParams, dt: number): void {
    const deg = THREE.MathUtils.degToRad;
    const arch = p.spineArchDeg ?? 0;
    const torsoLean = p.torsoLeanDeg ?? 0;
    const torsoYaw = p.torsoYawDeg ?? 0;
    const headPitch = p.headPitchDeg ?? 0;
    const headYaw = p.headYawDeg ?? 0;
    const headRoll = p.headRollDeg ?? 0;
    const eyeClosed = p.eyeClosed ?? 0;
    const jawDeg = THREE.MathUtils.clamp(p.jawDeg ?? 0, 0, 12);
    const kneeBend = p.kneeBendDeg ?? 0;
    const breath = p.breath ?? 0;
    const sb = p.shoulderBounce ?? 0;
    const supine = p.supineAmount ?? 0;
    const armHang = p.armHangFactor ?? 0;
    const handReach = p.handReach ?? 0;
    const handOpen = p.handOpen ?? 0;
    const phoneHold = p.phoneHold ?? 0;
    const armrest = p.armrestFactor ?? 0;
    const gMode = p.gestureMode ?? 'none';
    const gPhase = p.gesturePhase ?? 0;
    const gAmp = p.gestureIntensity ?? 1;
    const opis = clamp01Range(p.opisthotonus ?? 0);

    if (dt > 0) {
      this.idleClock += dt;
    }

    const phase = p.clipPhaseOffset ?? 0;
    const isStanding = supine < 0.1 && opis < 0.05 && gMode !== 'crawl' && gMode !== 'swim';
    const sway = isStanding ? Math.sin((this.idleClock + phase) * 1.15) : 0;
    const shoulderRelax = isStanding ? Math.cos((this.idleClock + phase) * 0.85) * 0.014 : 0;

    let bodyY = supine * 0.14 + opis * 0.08;
    let bodyZ = 0;
    let pelvisPitch = -supine * (Math.PI * 0.5) + opis * 0.24;
    let extraLegL = opis * 0.42;
    let extraLegR = opis * 0.42;
    let extraKneeL = opis * 0.56;
    let extraKneeR = opis * 0.56;

    let armLX = armHang * 1.15 + opis * 0.78;
    let armLZ = -0.032 - shoulderRelax - armHang * 0.18 - opis * 0.24;
    let foreLX = -0.14 - armHang * 0.16 - opis * 0.12;
    let armRX = armHang * 1.15 - handReach * 0.78 + opis * 0.78;
    let armRZ = 0.032 + shoulderRelax + armHang * 0.18 - handReach * 0.12 + opis * 0.24;
    let foreRX = -0.14 - armHang * 0.16 - handReach * 0.65 - opis * 0.12;

    if (gMode === 'point') {
      const punch = 0.5 + 0.5 * Math.sin(gPhase * 2.0);
      armRX = -1.25 - punch * 0.28 * gAmp;
      armRZ = 0.05;
      foreRX = -0.12 + punch * 0.08 * gAmp;
      armLX = -0.25 - punch * 0.15 * gAmp;
      foreLX = -0.55;
    } else if (gMode === 'beckon') {
      const curl = 0.5 + 0.5 * Math.sin(gPhase * 2.4);
      armRX = -0.95;
      armRZ = 0.08;
      foreRX = -0.35 - curl * 0.95 * gAmp;
      armLX = -0.15;
      foreLX = -0.45;
    } else if (gMode === 'beatChest') {
      const thump = Math.pow(0.5 + 0.5 * Math.sin(gPhase * 2.6), 2);
      armRX = -0.78 - thump * 0.16 * gAmp;
      armRZ = -0.24;
      foreRX = -1.45 - thump * 0.25 * gAmp;
      armLX = -0.28;
      foreLX = -0.52;
    } else if (gMode === 'chop') {
      const chop = Math.sin(gPhase * 2.5);
      armRX = -0.75 + chop * 0.45 * gAmp;
      armRZ = 0.12;
      foreRX = -0.82 + chop * 0.25 * gAmp;
      armLX = -0.68 - chop * 0.35 * gAmp;
      foreLX = -0.75;
    } else if (gMode === 'count') {
      const step = Math.sin(gPhase * 2.2);
      armLX = -0.72;
      armLZ = -0.14;
      foreLX = -1.05;
      armRX = -0.85 - Math.abs(step) * 0.22 * gAmp;
      armRZ = 0.12;
      foreRX = -0.75 - step * 0.35 * gAmp;
    } else if (gMode === 'waveOff') {
      const wave = Math.sin(gPhase * 2.4);
      armRX = -1.05;
      armRZ = 0.35 + wave * 0.28 * gAmp;
      foreRX = -0.85;
      armLX = -0.32;
      foreLX = -0.4;
    } else if (gMode === 'preacher') {
      const spread = 0.5 + 0.5 * Math.sin(gPhase * 1.9);
      armLX = -0.88 - spread * 0.25 * gAmp;
      armLZ = -0.28 - spread * 0.15 * gAmp;
      foreLX = -0.62;
      armRX = -0.88 - spread * 0.25 * gAmp;
      armRZ = 0.28 + spread * 0.15 * gAmp;
      foreRX = -0.62;
    } else if (gMode === 'walk' || gMode === 'run' || gMode === 'sprint') {
      const spd = gMode === 'sprint' ? 10.5 : gMode === 'run' ? 7.8 : 4.2;
      const amp = gMode === 'sprint' ? 0.82 : gMode === 'run' ? 0.62 : 0.34;
      const stride = Math.sin(gPhase * spd);
      bodyY += Math.abs(Math.cos(gPhase * spd)) * (gMode === 'walk' ? 0.025 : 0.065);
      extraLegL = stride * amp;
      extraLegR = -stride * amp;
      extraKneeL = Math.max(0, -stride) * (amp * 1.15) + 0.12;
      extraKneeR = Math.max(0, stride) * (amp * 1.15) + 0.12;
      armLX = -stride * amp * 0.85;
      armRX = stride * amp * 0.85;
      foreLX = gMode === 'walk' ? -0.22 : -1.15;
      foreRX = gMode === 'walk' ? -0.22 : -1.15;
    } else if (gMode === 'jump' || gMode === 'vault') {
      const j = Math.max(0, Math.sin(gPhase * 3.1));
      bodyY += j * 0.52;
      extraLegL = -j * 0.45;
      extraLegR = -j * 0.32;
      extraKneeL = j * 0.72;
      extraKneeR = j * 0.58;
      armLX = -0.85 * j;
      armRX = -0.85 * j;
    } else if (gMode === 'crouch' || gMode === 'pickup') {
      const dp = gMode === 'pickup' ? Math.max(0, Math.sin(gPhase * 2.2)) * 0.85 + 0.15 : 1;
      bodyY -= 0.36 * dp;
      extraLegL = -0.68 * dp;
      extraLegR = -0.68 * dp;
      extraKneeL = 1.28 * dp;
      extraKneeR = 1.28 * dp;
      armLX = -0.45 * dp;
      armRX = -0.78 * dp;
      foreRX = -0.6 * dp;
    } else if (gMode === 'crawl') {
      const cr = gPhase * 4.5;
      bodyY = -0.45;
      pelvisPitch = 1.32;
      armLX = -1.2 + Math.sin(cr) * 0.4;
      armRX = -1.2 - Math.sin(cr) * 0.4;
      extraLegL = -0.6 + Math.cos(cr) * 0.35;
      extraLegR = -0.6 - Math.cos(cr) * 0.35;
      extraKneeL = 1.2;
      extraKneeR = 1.2;
    } else if (gMode === 'dodge') {
      const dd = Math.sin(gPhase * 3.6);
      bodyY -= 0.18 + Math.abs(dd) * 0.12;
      armLX = -0.65;
      armRX = -0.65;
      foreLX = -1.0;
      foreRX = -1.0;
      extraLegL = -0.35;
      extraLegR = -0.35;
      extraKneeL = 0.72;
      extraKneeR = 0.72;
    } else if (gMode === 'throw') {
      const wind = Math.sin(gPhase * 2.8);
      armRX = wind > 0 ? -2.2 : -0.45;
      armRZ = 0.25;
      foreRX = wind > 0 ? -0.9 : -0.15;
    } else if (gMode === 'swim') {
      const sw = gPhase * 4.4;
      bodyY = 0.92 + Math.sin(sw * 0.5) * 0.04;
      pelvisPitch = 1.48;
      armLX = -1.4 + Math.sin(sw) * 1.25;
      armRX = -1.4 - Math.sin(sw) * 1.25;
      extraLegL = Math.sin(sw * 1.5) * 0.25;
      extraLegR = -Math.sin(sw * 1.5) * 0.25;
    } else if (gMode === 'climb') {
      const cl = gPhase * 4.2;
      bodyY += 0.22 + Math.sin(cl * 0.5) * 0.14;
      armLX = -1.45 - Math.sin(cl) * 0.45;
      armRX = -1.45 + Math.sin(cl) * 0.45;
      foreLX = -0.65;
      foreRX = -0.65;
      extraLegL = -0.45 + Math.sin(cl) * 0.35;
      extraLegR = -0.45 - Math.sin(cl) * 0.35;
      extraKneeL = 0.85;
      extraKneeR = 0.85;
    }

    if (phoneHold > 0.01) {
      armRX = THREE.MathUtils.lerp(armRX, -0.58, phoneHold);
      armRZ = THREE.MathUtils.lerp(armRZ, -0.26, phoneHold);
      foreRX = THREE.MathUtils.lerp(foreRX, -1.24, phoneHold);
      armLX = THREE.MathUtils.lerp(armLX, -0.52, phoneHold);
      armLZ = THREE.MathUtils.lerp(armLZ, 0.26, phoneHold);
      foreLX = THREE.MathUtils.lerp(foreLX, -1.18, phoneHold);
    }

    if (armrest > 0.01) {
      // Seated, forearms forward on the armrests, wrists kept apart
      armRX = THREE.MathUtils.lerp(armRX, -0.1, armrest);
      armRZ = THREE.MathUtils.lerp(armRZ, 0.2, armrest);
      foreRX = THREE.MathUtils.lerp(foreRX, -1.32, armrest);
      armLX = THREE.MathUtils.lerp(armLX, -0.1, armrest);
      armLZ = THREE.MathUtils.lerp(armLZ, -0.2, armrest);
      foreLX = THREE.MathUtils.lerp(foreLX, -1.32, armrest);
    }

    this.bodyPivot.position.set(isStanding ? sway * 0.008 : 0, bodyY, bodyZ);
    this.pelvis.position.y = THREE.MathUtils.lerp(0.94, 0.14, supine);
    this.pelvis.rotation.set(
      pelvisPitch,
      deg(torsoYaw) * 0.4,
      isStanding ? sway * 0.014 : 0,
    );

    const safeArch = Math.min(opis > 0.01 ? 82 : 54, arch);
    const archRad = deg(safeArch);
    const leanRad = deg(torsoLean);
    this.spineLower.rotation.set(-archRad * 0.36 + leanRad * 0.45, deg(torsoYaw) * 0.35, 0);
    this.spineUpper.rotation.set(
      -archRad * 0.42 + leanRad * 0.55 + (isStanding ? 0.018 : 0),
      deg(torsoYaw) * 0.25,
      0,
    );
    this.spineUpper.position.y = 0.2 + sb * 0.018;

    this.neck.rotation.x = -archRad * 0.24 + deg(headPitch) * 0.35;
    this.head.rotation.set(
      deg(headPitch) * 0.65,
      deg(headYaw) + (isStanding ? sway * 0.018 : 0),
      deg(headRoll),
    );

    this.jawPivot.rotation.x = deg(jawDeg);

    const browY = (p.browExpr ?? 0) * 0.009;
    const browTilt = (p.browExpr ?? 0) * 0.18;
    this.browL.position.y = 0.092 + browY;
    this.browR.position.y = 0.092 + browY;
    this.browL.rotation.z = -browTilt;
    this.browR.rotation.z = browTilt;

    const wideScale = eyeClosed < 0 ? 1 + Math.min(0.28, -eyeClosed * 0.26) : 1;
    this.eyeGroupL.scale.set(1.05, 0.78 * wideScale, 1.0);
    this.eyeGroupR.scale.set(1.05, 0.78 * wideScale, 1.0);
    const lidRot = THREE.MathUtils.lerp(-0.48, 0.85, THREE.MathUtils.clamp(eyeClosed, -0.35, 1));
    this.eyelidL.rotation.x = lidRot;
    this.eyelidR.rotation.x = lidRot;

    const s = 1 + breath * 0.025;
    this.chestGroup.scale.set(s, 1, 1 + breath * 0.04);

    this.armL.rotation.set(armLX, 0, armLZ);
    this.armR.rotation.set(armRX, 0, armRZ);
    this.foreArmL.rotation.x = foreLX;
    this.foreArmR.rotation.x = foreRX;

    this.handL.rotation.z = handOpen * 0.25;
    this.handR.rotation.z = -handOpen * 0.25;
    this.handL.scale.set(1 + handOpen * 0.18, 1, 1 + handOpen * 0.15);
    this.handR.scale.set(1 + handOpen * 0.18, 1, 1 + handOpen * 0.15);

    const kb = deg(kneeBend);
    const seated = p.seatedFactor ?? 0;
    this.thighL.rotation.x = -kb * 0.25 - seated * 1.5 + archRad * 0.18 + extraLegL + (isStanding ? sway * 0.012 : 0);
    this.thighR.rotation.x = -kb * 0.25 - seated * 1.5 + archRad * 0.18 + extraLegR - (isStanding ? sway * 0.012 : 0);
    this.calfL.rotation.x = kb + seated * 1.43 + extraKneeL + (isStanding ? 0.02 : 0);
    this.calfR.rotation.x = kb + seated * 1.43 + extraKneeR + (isStanding ? 0.02 : 0);

    if (this.localMaterials.length > 0) {
      const b = THREE.MathUtils.clamp(p.brightness ?? 1, 0.04, 1);
      const refl = clamp01Range(p.screenReflect ?? 0);
      for (let i = 0; i < this.localMaterials.length; i++) {
        this.localMaterials[i].color.copy(this.baseColors[i]).multiplyScalar(b);
        if (refl > 0.01) {
          this.localMaterials[i].emissive.setRGB(0.14 * refl, 0.2 * refl, 0.34 * refl);
        } else {
          this.localMaterials[i].emissive.setRGB(0, 0, 0);
        }
      }
    }
  }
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
  private procedural: ProceduralManRig | null = null;
  private splat: SplatCharacter | null = null;
  private glbGroup: THREE.Group | null = null;
  private splatScale = 1;
  private boneMap: Record<string, number> = {};
  private basePelvisXZ: [number, number] | null = null;
  private currentPose: ManPoseParams = {};
  private activeClipKind: ManPoseParams['clipKind'] = 'none';
  private assets: AssetStore;
  private usePerfTier: boolean;
  private cloneMaterials: boolean;
  private labCoat: boolean;
  private female: boolean;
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
    this.cloneMaterials = Boolean(options.cloneMaterials);
    this.labCoat = Boolean(options.labCoat);
    this.female = Boolean(options.female);
    this.lotty = Boolean(options.lotty);
    this.modelSlot = options.modelSlot ?? (this.lotty ? 'lotty' : 'man');
    this.rebuildVisual(maxAniso);
  }

  public rebuildVisual(maxAniso: number): void {
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.splat = null;
    this.procedural = null;
    this.glbGroup = null;
    this.activeClipKind = 'none';
    this.basePelvisXZ = null;
    this.idlePelvisRef = null;

    let splatProto: SplatCharacter | null = null;
    if (this.modelSlot === 'scientist1') splatProto = this.assets.scientistSplats[0];
    else if (this.modelSlot === 'scientist2') splatProto = this.assets.scientistSplats[1];
    else if (this.modelSlot === 'scientist3') splatProto = this.assets.scientistSplats[2];
    else if (this.modelSlot === 'lotty') splatProto = this.assets.lottySplat;
    else {
      splatProto =
        this.usePerfTier && this.assets.perfSplat
          ? this.assets.perfSplat
          : this.assets.heroSplat;
    }

    if (splatProto) {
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
      return;
    }

    if (this.modelSlot === 'man' && this.assets.fallbackGlbScene) {
      const clone = this.assets.fallbackGlbScene.clone(true);
      clone.scale.setScalar(1.78);
      this.glbGroup = clone;
      this.root.add(clone);
      return;
    }

    this.procedural = new ProceduralManRig(
      maxAniso,
      this.cloneMaterials,
      this.labCoat,
      this.female,
      this.lotty,
    );
    this.root.add(this.procedural.root);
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
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, 20 * opis, 40 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, 20 * opis, 40 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmL, 0, 16 * opis, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, 0, 16 * opis, 0);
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
      return;
    }

    if (this.glbGroup) {
      const supine = pose.supineAmount ?? 0;
      this.glbGroup.rotation.x = -supine * (Math.PI / 2);
      this.glbGroup.position.y = supine * 0.14;
      return;
    }

    if (this.procedural) {
      this.procedural.applyPose(pose, dt);
    }
  }
}
