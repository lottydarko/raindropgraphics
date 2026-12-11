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

export interface ManPoseParams {
  spineArchDeg?: number;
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
    const gMode = p.gestureMode ?? 'none';
    const gPhase = p.gesturePhase ?? 0;
    const gAmp = p.gestureIntensity ?? 1;

    if (dt > 0) {
      this.idleClock += dt;
    }

    const phase = p.clipPhaseOffset ?? 0;
    const isStanding = supine < 0.1 && gMode !== 'crawl' && gMode !== 'swim';
    const sway = isStanding ? Math.sin((this.idleClock + phase) * 1.15) : 0;
    const shoulderRelax = isStanding ? Math.cos((this.idleClock + phase) * 0.85) * 0.014 : 0;

    let bodyY = supine * 0.14;
    let bodyZ = 0;
    let pelvisPitch = -supine * (Math.PI * 0.5);
    let extraLegL = 0;
    let extraLegR = 0;
    let extraKneeL = 0;
    let extraKneeR = 0;

    let armLX = armHang * 1.15;
    let armLZ = -0.032 - shoulderRelax - armHang * 0.18;
    let foreLX = -0.14 - armHang * 0.16;
    let armRX = armHang * 1.15 - handReach * 0.78;
    let armRZ = 0.032 + shoulderRelax + armHang * 0.18 - handReach * 0.12;
    let foreRX = -0.14 - armHang * 0.16 - handReach * 0.65;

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

    this.bodyPivot.position.set(isStanding ? sway * 0.008 : 0, bodyY, bodyZ);
    this.pelvis.position.y = THREE.MathUtils.lerp(0.94, 0.14, supine);
    this.pelvis.rotation.set(
      pelvisPitch,
      deg(torsoYaw) * 0.4,
      isStanding ? sway * 0.014 : 0,
    );

    const safeArch = Math.min(54, arch);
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
    this.thighL.rotation.x = -kb * 0.25 + archRad * 0.18 + extraLegL + (isStanding ? sway * 0.012 : 0);
    this.thighR.rotation.x = -kb * 0.25 + archRad * 0.18 + extraLegR - (isStanding ? sway * 0.012 : 0);
    this.calfL.rotation.x = kb + extraKneeL + (isStanding ? 0.02 : 0);
    this.calfR.rotation.x = kb + extraKneeR + (isStanding ? 0.02 : 0);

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

  private applyPoseToSplat(pose: SplatPose): void {
    const p = this.currentPose;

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

    const netArch = arch - torsoLean;
    if (Math.abs(netArch) > 0.01 || Math.abs(torsoYaw) > 0.01) {
      this.rotateBoneEuler(pose, this.boneMap.spine01, -netArch * 0.22, torsoYaw * 0.35, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine02, -netArch * 0.24, torsoYaw * 0.3, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine03, -netArch * 0.26, torsoYaw * 0.2, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine04, -netArch * 0.16, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.spine05, -netArch * 0.12, 0, 0);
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

    if (armHang > 0.01 || handReach > 0.01) {
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, armHang * 65 - handReach * 22, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, armHang * 65 - handReach * 58, 0, 0);
    }

    if (gMode === 'point') {
      const punch = 0.5 + 0.5 * Math.sin(gPhase * 2.0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -68 - punch * 14 * gAmp, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, -10, 0, 0);
    } else if (gMode === 'beckon') {
      const curl = 0.5 + 0.5 * Math.sin(gPhase * 2.4);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -52, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, -20 - curl * 48 * gAmp, 0, 0);
    } else if (gMode === 'beatChest') {
      const thump = Math.pow(0.5 + 0.5 * Math.sin(gPhase * 2.6), 2);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -45 - thump * 10 * gAmp, -14, 0);
      this.rotateBoneEuler(pose, this.boneMap.lowerArmR, -75 - thump * 16 * gAmp, 0, 0);
    } else if (gMode === 'chop') {
      const chop = Math.sin(gPhase * 2.5);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -42 + chop * 25 * gAmp, 0, 0);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, -38 - chop * 20 * gAmp, 0, 0);
    } else if (gMode === 'waveOff') {
      const wave = Math.sin(gPhase * 2.4);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -55, 0, 20 + wave * 15 * gAmp);
    } else if (gMode === 'preacher') {
      const spread = 0.5 + 0.5 * Math.sin(gPhase * 1.9);
      this.rotateBoneEuler(pose, this.boneMap.upperArmL, -48 - spread * 14 * gAmp, 0, -16);
      this.rotateBoneEuler(pose, this.boneMap.upperArmR, -48 - spread * 14 * gAmp, 0, 16);
    }
  }

  public setPose(pose: ManPoseParams, dt: number): void {
    this.currentPose = pose;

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
          if (pose.clipPhaseOffset) {
            this.splat.time = pose.clipPhaseOffset % Math.max(0.1, targetClip.duration);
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

      this.splat.update(dt);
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
