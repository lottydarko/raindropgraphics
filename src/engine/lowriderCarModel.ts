import * as THREE from 'three';
import { LowriderSharedTextures } from './lowriderTextures';

export type LowriderVariant = 'obsidian' | 'satin-crimson' | 'gunmetal' | 'midnight-chrome';

export interface HeroCarState {
  speedMps: number;
  distanceTraveled: number;
  steerAngleRad: number;
  brakeAmount: number;
  heave: number;
  pitchRad: number;
  rollRad: number;
  yawRad?: number;
  windCross?: number;
  headlightsOn?: boolean;
  underglowBoost?: number;
}

export interface HeroCarRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  steerFL: THREE.Group;
  steerFR: THREE.Group;
  wheelFL: THREE.Group;
  wheelFR: THREE.Group;
  wheelRL: THREE.Group;
  wheelRR: THREE.Group;
  headlightSpots: THREE.SpotLight[];
  brakeLights: THREE.MeshStandardMaterial[];
  underglowLight: THREE.PointLight | null;
  tireRadius: number;
  variant: LowriderVariant;
  updateVisuals: (state: HeroCarState) => void;
  dispose: () => void;
}

export interface CreateHeroCarOptions {
  variant?: LowriderVariant;
  textures: LowriderSharedTextures;
  enableSpotLights?: boolean;
  enableUnderglowLight?: boolean;
  wheelStyle?: 'wire-whitewall' | 'deep-dish' | 'turbine';
}

const TIRE_RADIUS = 0.355;
const FRONT_AXLE_Z = -1.52;
const REAR_AXLE_Z = 1.46;
const HALF_TRACK = 0.91;

function catmull1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleStationArray(pts: readonly [number, number][], z: number): number {
  if (z <= pts[0][0]) return pts[0][1];
  if (z >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  let idx = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    if (z >= pts[i][0] && z <= pts[i + 1][0]) {
      idx = i;
      break;
    }
  }
  const i0 = Math.max(0, idx - 1);
  const i1 = idx;
  const i2 = Math.min(pts.length - 1, idx + 1);
  const i3 = Math.min(pts.length - 1, idx + 2);
  const span = Math.max(0.0001, pts[i2][0] - pts[i1][0]);
  const t = THREE.MathUtils.clamp((z - pts[i1][0]) / span, 0, 1);
  return catmull1D(pts[i0][1], pts[i1][1], pts[i2][1], pts[i3][1], t);
}

function wheelArchCutout(z: number, axleZ: number, archRadius: number): number {
  const dz = z - axleZ;
  if (Math.abs(dz) >= archRadius) return 0;
  const normalized = dz / archRadius;
  return Math.sqrt(Math.max(0, 1 - normalized * normalized)) * archRadius;
}

/**
 * Smooth multi-station parametric lofted lowrider body shell.
 * Zero BoxGeometry — every curve, haunch, wheel well arch, hood dome, and fastback sweep
 * is continuously lofted with smooth tangent stations.
 */
function buildSculptedBodyShellGeo(): THREE.BufferGeometry {
  // Control points from nose (z = -2.58) to tail (z = +2.56)
  const halfWidthPts: [number, number][] = [
    [-2.58, 0.84],
    [-2.42, 0.92],
    [-2.05, 0.99],
    [-1.52, 1.035], // front haunch flare
    [-0.95, 0.985],
    [0.0, 0.975],   // crisp Coke-bottle waist
    [0.92, 1.015],
    [1.46, 1.045],  // muscular rear quarter flare
    [2.12, 0.995],
    [2.44, 0.93],
    [2.56, 0.86],
  ];

  const beltYpts: [number, number][] = [
    [-2.58, 0.62],
    [-2.42, 0.72],
    [-1.85, 0.81],
    [-1.52, 0.835], // front fender crest
    [-0.86, 0.81],
    [0.0, 0.805],
    [0.86, 0.855],  // lowrider rear hip kick-up
    [1.46, 0.875],
    [2.18, 0.84],
    [2.48, 0.80],
    [2.56, 0.72],
  ];

  const centerTopYPts: [number, number][] = [
    [-2.58, 0.61],
    [-2.42, 0.71],
    [-1.65, 0.835], // hood power-dome crown
    [-0.86, 0.855], // cowl
    [-0.42, 1.08],  // windshield rake
    [0.05, 1.245],  // roof front header
    [0.52, 1.24],   // roof crown
    [1.06, 1.05],   // swept fastback C-pillar
    [1.48, 0.875],  // trunk deck
    [2.28, 0.835],
    [2.56, 0.72],
  ];

  const roofHalfWidthPts: [number, number][] = [
    [-2.58, 0.45],
    [-0.86, 0.72],
    [-0.38, 0.68],
    [0.05, 0.64],
    [0.55, 0.635],
    [1.06, 0.685],
    [1.48, 0.75],
    [2.56, 0.62],
  ];

  // Dense Z stations clustered tighter around nose, wheel arches, pillars, and tail
  const zCoords: number[] = [];
  const N_Z = 56;
  for (let i = 0; i <= N_Z; i++) {
    const u = i / N_Z;
    zCoords.push(THREE.MathUtils.lerp(-2.58, 2.56, u));
  }

  // Cross-section ring: 28 points wrapping around full hull (right side bottom->top -> left side top->bottom)
  // Using smooth superellipse + crease interpolation at each Z station
  const N_RING = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz < zCoords.length; iz++) {
    const z = zCoords[iz];
    const uZ = (z + 2.58) / 5.14;
    const hw = sampleStationArray(halfWidthPts, z);
    const yBelt = sampleStationArray(beltYpts, z);
    const yTop = sampleStationArray(centerTopYPts, z);
    const rhw = sampleStationArray(roofHalfWidthPts, z);

    // Wheel-well carve-outs along outer rocker flank
    const cutF = wheelArchCutout(z, FRONT_AXLE_Z, 0.435);
    const cutR = wheelArchCutout(z, REAR_AXLE_Z, 0.425);
    const archHeight = Math.max(cutF, cutR);
    const archBlend = THREE.MathUtils.clamp(archHeight / 0.42, 0, 1);

    const rockerBase = 0.145 + (z < -2.28 ? (-2.28 - z) * 0.45 : 0) + (z > 2.3 ? (z - 2.3) * 0.35 : 0);
    const sideBottomY = Math.max(rockerBase, 0.345 + archHeight * 0.92 - (1 - archBlend) * 0.2);

    // Gentle corner bevel at nose & tail so front/rear fascias stay broad and sculpted
    const endPinch =
      z < -2.46
        ? THREE.MathUtils.lerp(1.0, 0.9, Math.pow(THREE.MathUtils.clamp((-2.46 - z) / 0.12, 0, 1), 1.6))
        : z > 2.44
          ? THREE.MathUtils.lerp(1.0, 0.92, Math.pow(THREE.MathUtils.clamp((z - 2.44) / 0.12, 0, 1), 1.6))
          : 1.0;

    // Right half 0..13, Left half 14..27 (mirrored symmetrically)
    const halfProfile: [number, number][] = [
      [0.0, rockerBase],
      [hw * 0.62 * endPinch, rockerBase + 0.01],
      [hw * 0.88 * endPinch, sideBottomY],
      [hw * 0.96 * endPinch, THREE.MathUtils.lerp(sideBottomY, yBelt, 0.34)],
      [hw * 1.00 * endPinch, THREE.MathUtils.lerp(sideBottomY, yBelt, 0.72)], // flared fender cheek
      [hw * 0.975 * endPinch, yBelt],                                         // crisp shoulder crease
      [THREE.MathUtils.lerp(hw * 0.92, rhw, 0.35) * endPinch, THREE.MathUtils.lerp(yBelt, yTop, 0.32)],
      [rhw * endPinch, THREE.MathUtils.lerp(yBelt, yTop, 0.84)],
      [rhw * 0.64 * endPinch, THREE.MathUtils.lerp(yBelt, yTop, 0.96)],
      [0.0, yTop],
    ];

    // Push full loop from bottom center -> right side -> top center -> left side -> bottom center
    const loop: [number, number][] = [];
    for (let k = 0; k < halfProfile.length; k++) loop.push(halfProfile[k]);
    for (let k = halfProfile.length - 2; k >= 1; k--) {
      loop.push([-halfProfile[k][0], halfProfile[k][1]]);
    }
    // Resample/keep exact count (9*2 = 18 vertices per ring)
    for (let ir = 0; ir <= loop.length; ir++) {
      const pt = loop[ir % loop.length];
      positions.push(pt[0], pt[1], z);
      uvs.push(uZ * 3.0, ir / loop.length);
    }
  }

  const ringStride = 19; // 18 + 1 seam wrap
  void N_RING;
  for (let iz = 0; iz < zCoords.length - 1; iz++) {
    for (let ir = 0; ir < ringStride - 1; ir++) {
      const a = iz * ringStride + ir;
      const b = a + 1;
      const c = (iz + 1) * ringStride + ir;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  // Seal nose (iz = 0, normal -Z) and tail (iz = last, normal +Z) with duplicated perimeter
  // rings + crowned center vertices so smooth side normals don't bleed onto the fascia caps.
  const addEndCap = (ringStartVert: number, zCapOffset: number, outwardPlusZ: boolean) => {
    const capRingStart = positions.length / 3;
    let minY = Infinity;
    let maxY = -Infinity;
    let zRing = 0;
    for (let ir = 0; ir < ringStride; ir++) {
      const src = (ringStartVert + ir) * 3;
      const vx = positions[src];
      const vy = positions[src + 1];
      const vz = positions[src + 2];
      zRing = vz;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      positions.push(vx, vy, vz);
      uvs.push(0.5 + vx * 0.45, 0.5 + (vy - 0.45) * 0.6);
    }
    const centerIdx = positions.length / 3;
    const cy = 0.5 * (minY + maxY);
    positions.push(0, cy, zRing + zCapOffset);
    uvs.push(0.5, 0.5);

    for (let ir = 0; ir < ringStride - 1; ir++) {
      const vA = capRingStart + ir;
      const vB = capRingStart + ir + 1;
      if (outwardPlusZ) {
        indices.push(centerIdx, vA, vB);
      } else {
        indices.push(centerIdx, vB, vA);
      }
    }
  };

  addEndCap(0, -0.018, false);
  addEndCap((zCoords.length - 1) * ringStride, 0.018, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved flush greenhouse canopy (windshield + side glass + fastback rear window)
 * offset smoothly inside the upper cabin profile so A/B/C pillars border the glass cleanly.
 */
function buildSculptedGlassCanopyGeo(): THREE.BufferGeometry {
  const stations: { z: number; yBot: number; yTop: number; hwBot: number; hwTop: number }[] = [
    { z: -0.82, yBot: 0.855, yTop: 0.865, hwBot: 0.72, hwTop: 0.66 },
    { z: -0.45, yBot: 0.85, yTop: 1.075, hwBot: 0.74, hwTop: 0.61 },
    { z: -0.02, yBot: 0.84, yTop: 1.225, hwBot: 0.74, hwTop: 0.585 },
    { z: 0.54, yBot: 0.855, yTop: 1.22, hwBot: 0.745, hwTop: 0.585 },
    { z: 1.04, yBot: 0.875, yTop: 1.04, hwBot: 0.75, hwTop: 0.625 },
    { z: 1.42, yBot: 0.875, yTop: 0.89, hwBot: 0.72, hwTop: 0.64 },
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const ringPts = 9; // left lower -> left upper -> center crown -> right upper -> right lower

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const u = i / (stations.length - 1);
    const prof: [number, number][] = [
      [-s.hwBot, s.yBot],
      [-THREE.MathUtils.lerp(s.hwBot, s.hwTop, 0.55), THREE.MathUtils.lerp(s.yBot, s.yTop, 0.54)],
      [-s.hwTop, s.yTop - 0.015],
      [-s.hwTop * 0.5, s.yTop],
      [0, s.yTop + 0.008],
      [s.hwTop * 0.5, s.yTop],
      [s.hwTop, s.yTop - 0.015],
      [THREE.MathUtils.lerp(s.hwBot, s.hwTop, 0.55), THREE.MathUtils.lerp(s.yBot, s.yTop, 0.54)],
      [s.hwBot, s.yBot],
    ];
    for (let k = 0; k < ringPts; k++) {
      positions.push(prof[k][0], prof[k][1], s.z);
      uvs.push(u, k / (ringPts - 1));
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    for (let k = 0; k < ringPts - 1; k++) {
      const a = i * ringPts + k;
      const b = a + 1;
      const c = (i + 1) * ringPts + k;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved wrap-around chrome bumper built via TubeGeometry along a sweeping front/rear arc.
 */
function buildWrapBumperGeo(isRear: boolean): THREE.BufferGeometry {
  const zTip = isRear ? 2.615 : -2.635;
  const zCorner = isRear ? 2.48 : -2.51;
  const zWrap = isRear ? 2.24 : -2.26;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.96, 0.34, zWrap),
    new THREE.Vector3(-0.92, 0.34, zCorner),
    new THREE.Vector3(-0.48, 0.33, zTip),
    new THREE.Vector3(0.0, 0.33, isRear ? 2.63 : -2.65),
    new THREE.Vector3(0.48, 0.33, zTip),
    new THREE.Vector3(0.92, 0.34, zCorner),
    new THREE.Vector3(0.96, 0.34, zWrap),
  ]);
  const geo = new THREE.TubeGeometry(curve, 36, 0.058, 14, false);
  geo.scale(1.0, 1.38, 1.0);
  return geo;
}

/**
 * Lathe tire rubber section with realistic rounded shoulder & deep rim recess.
 */
function buildTireGeo(): THREE.LatheGeometry {
  const rOut = TIRE_RADIUS;
  const rRim = 0.224;
  const hw = 0.130;
  const pts = [
    new THREE.Vector2(rRim, -hw * 0.86),
    new THREE.Vector2(rRim + 0.042, -hw * 0.96),
    new THREE.Vector2(rOut - 0.045, -hw * 1.03),
    new THREE.Vector2(rOut - 0.012, -hw * 0.84),
    new THREE.Vector2(rOut, -hw * 0.56),
    new THREE.Vector2(rOut - 0.002, -hw * 0.20),
    new THREE.Vector2(rOut, 0.0),
    new THREE.Vector2(rOut - 0.002, hw * 0.20),
    new THREE.Vector2(rOut, hw * 0.56),
    new THREE.Vector2(rOut - 0.012, hw * 0.84),
    new THREE.Vector2(rOut - 0.045, hw * 1.03),
    new THREE.Vector2(rRim + 0.042, hw * 0.96),
    new THREE.Vector2(rRim, hw * 0.86),
  ];
  const geo = new THREE.LatheGeometry(pts, 48);
  geo.rotateZ(Math.PI * 0.5);
  return geo;
}

function buildDeepDishRimGeo(): THREE.LatheGeometry {
  const rRim = 0.228;
  const hw = 0.118;
  const pts = [
    new THREE.Vector2(0.052, -0.028),
    new THREE.Vector2(0.115, -0.048),
    new THREE.Vector2(0.168, -0.012),
    new THREE.Vector2(0.194, 0.048),
    new THREE.Vector2(rRim - 0.018, hw * 0.82),
    new THREE.Vector2(rRim - 0.006, hw * 0.96),
    new THREE.Vector2(rRim + 0.008, hw * 0.98),
    new THREE.Vector2(rRim + 0.008, hw * 0.72),
    new THREE.Vector2(rRim - 0.016, -hw * 0.84),
    new THREE.Vector2(0.056, -hw * 0.84),
  ];
  const geo = new THREE.LatheGeometry(pts, 44);
  geo.rotateZ(Math.PI * 0.5);
  return geo;
}

function buildSeatShellGeo(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.22, 0.0);
  shape.quadraticCurveTo(-0.24, 0.12, -0.18, 0.18);
  shape.lineTo(-0.15, 0.62);
  shape.quadraticCurveTo(-0.12, 0.74, 0.0, 0.74);
  shape.quadraticCurveTo(0.12, 0.74, 0.15, 0.62);
  shape.lineTo(0.18, 0.18);
  shape.quadraticCurveTo(0.24, 0.12, 0.22, 0.0);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 4,
    curveSegments: 16,
  });
}

function getVariantPaintConfig(variant: LowriderVariant): {
  color: number;
  clearcoat: number;
  clearcoatRoughness: number;
  roughness: number;
  metalness: number;
  rimAccent: number;
} {
  switch (variant) {
    case 'satin-crimson':
      return {
        color: 0x3b040a,
        clearcoat: 0.72,
        clearcoatRoughness: 0.14,
        roughness: 0.28,
        metalness: 0.58,
        rimAccent: 0xb00b18,
      };
    case 'gunmetal':
      return {
        color: 0x1a1e26,
        clearcoat: 1.0,
        clearcoatRoughness: 0.045,
        roughness: 0.18,
        metalness: 0.82,
        rimAccent: 0x8f0d16,
      };
    case 'midnight-chrome':
      return {
        color: 0x101318,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        roughness: 0.14,
        metalness: 0.9,
        rimAccent: 0x9b0d17,
      };
    case 'obsidian':
    default:
      return {
        color: 0x06070a,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        roughness: 0.14,
        metalness: 0.74,
        rimAccent: 0xa40b16,
      };
  }
}

export function createHeroCar(opts: CreateHeroCarOptions): HeroCarRig {
  const variant = opts.variant ?? 'obsidian';
  const wheelStyle = opts.wheelStyle ?? (variant === 'obsidian' ? 'wire-whitewall' : variant === 'satin-crimson' ? 'wire-whitewall' : 'deep-dish');
  const tex = opts.textures;
  const paintCfg = getVariantPaintConfig(variant);

  const geosToDispose: THREE.BufferGeometry[] = [];
  const matsToDispose: THREE.Material[] = [];
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    geosToDispose.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    matsToDispose.push(m);
    return m;
  };

  // Materials — zero purple/pink anywhere, enhanced condensation bead micro-refraction
  const bodyPaintMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: paintCfg.color,
      metalness: paintCfg.metalness,
      roughness: paintCfg.roughness,
      clearcoat: paintCfg.clearcoat,
      clearcoatRoughness: Math.max(0.02, paintCfg.clearcoatRoughness * 0.85),
      clearcoatNormalMap: tex.rainBeadNormal,
      clearcoatNormalScale: new THREE.Vector2(0.36, 0.36),
      envMapIntensity: 2.15,
      // Body panels are SOLID closed manifold — FrontSide only, always depth-writing.
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
      side: THREE.FrontSide,
    }),
  );

  const chromeMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xeaf0f6,
      metalness: 1.0,
      roughness: 0.045,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      envMapIntensity: 2.55,
    }),
  );

  const goldTrimMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xe8b93a,
      metalness: 1.0,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 2.15,
    }),
  );

  const darkTrimMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x08090c,
      metalness: 0.42,
      roughness: 0.52,
      envMapIntensity: 0.95,
    }),
  );

  const glassMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0x05070a,
      metalness: 0.18,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      clearcoatNormalMap: tex.rainBeadNormal,
      clearcoatNormalScale: new THREE.Vector2(0.42, 0.42),
      ior: 1.52,
      transparent: true,
      opacity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      envMapIntensity: 2.4,
    }),
  );

  const tireMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0x16181c,
      bumpMap: tex.tireTreadBump,
      bumpScale: 0.028,
      roughness: 0.68,
      metalness: 0.06,
      clearcoat: 0.36,
      clearcoatRoughness: 0.24,
    }),
  );

  const sidewallMat = trackM(
    new THREE.MeshPhysicalMaterial({
      map: wheelStyle === 'wire-whitewall' ? tex.tireWhitewallAlbedo : tex.tireBlackwallAlbedo,
      roughness: 0.58,
      metalness: 0.06,
      clearcoat: 0.32,
      clearcoatRoughness: 0.22,
    }),
  );

  const rotorMat = trackM(
    new THREE.MeshStandardMaterial({
      map: tex.brakeDiscMap,
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.4,
    }),
  );

  const caliperMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: paintCfg.rimAccent,
      roughness: 0.28,
      metalness: 0.4,
      clearcoat: 0.9,
    }),
  );

  const headlightMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xfff8ec,
      emissive: new THREE.Color(0xfff1d4),
      emissiveIntensity: 3.4,
      roughness: 0.1,
    }),
  );

  const taillightMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x62050c,
      emissive: new THREE.Color(0xd00d1c),
      emissiveIntensity: 2.4,
      roughness: 0.16,
    }),
  );

  const underglowMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0x8f0814,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
  );

  const root = new THREE.Group();
  root.name = `HeroLowrider_${variant}`;

  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'LowriderBodyTilt';
  root.add(bodyTilt);

  // 1) Main sculpted curved body shell (zero BoxGeometry)
  const bodyGeo = trackG(buildSculptedBodyShellGeo());
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyPaintMat);
  bodyMesh.name = 'SculptedLowriderShell';
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyTilt.add(bodyMesh);

  // Full-length underbody chassis pan + rear axle differential & twin mufflers so low rear angles look solid
  const chassisPanGeo = trackG(new THREE.CylinderGeometry(0.84, 0.88, 4.92, 18));
  chassisPanGeo.rotateX(Math.PI * 0.5);
  chassisPanGeo.scale(1.0, 0.09, 1.0);
  const chassisPan = new THREE.Mesh(chassisPanGeo, darkTrimMat);
  chassisPan.position.set(0, 0.22, -0.01);
  bodyTilt.add(chassisPan);

  const rearAxleGeo = trackG(new THREE.CylinderGeometry(0.042, 0.042, 1.56, 12));
  rearAxleGeo.rotateZ(Math.PI * 0.5);
  const rearAxle = new THREE.Mesh(rearAxleGeo, darkTrimMat);
  rearAxle.position.set(0, 0.28, REAR_AXLE_Z);
  const diffPumpkin = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.115, 14, 10)), darkTrimMat);
  diffPumpkin.position.set(0, 0.27, REAR_AXLE_Z + 0.02);
  bodyTilt.add(rearAxle, diffPumpkin);

  const mufflerGeo = trackG(new THREE.CapsuleGeometry(0.068, 0.42, 6, 12));
  mufflerGeo.rotateX(Math.PI * 0.5);
  for (const side of [-1, 1]) {
    const muf = new THREE.Mesh(mufflerGeo, darkTrimMat);
    muf.position.set(side * 0.56, 0.21, 2.08);
    bodyTilt.add(muf);
  }

  // 2) Sculpted smoked glass canopy (separate curved optical surface)
  const glassGeo = trackG(buildSculptedGlassCanopyGeo());
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.name = 'LowriderGreenhouseGlass';
  bodyTilt.add(glassMesh);

  // 3) Roof A/B/C pillars & chrome windshield surround drip molding
  for (const side of [-1, 1]) {
    const pillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.72, 0.85, -0.84),
      new THREE.Vector3(side * 0.61, 1.12, -0.34),
      new THREE.Vector3(side * 0.59, 1.245, 0.08),
      new THREE.Vector3(side * 0.59, 1.235, 0.56),
      new THREE.Vector3(side * 0.66, 1.02, 1.12),
      new THREE.Vector3(side * 0.74, 0.87, 1.44),
    ]);
    const pillarMesh = new THREE.Mesh(trackG(new THREE.TubeGeometry(pillarCurve, 28, 0.032, 10, false)), bodyPaintMat);
    bodyTilt.add(pillarMesh);

    const trimMesh = new THREE.Mesh(trackG(new THREE.TubeGeometry(pillarCurve, 28, 0.015, 8, false)), chromeMat);
    trimMesh.position.x = side * 0.018;
    bodyTilt.add(trimMesh);

    // Sculpted side chrome spear molding + gold/crimson body-line pinstripe running along shoulder
    const spearCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.94, 0.76, -2.38),
      new THREE.Vector3(side * 1.015, 0.795, -1.48),
      new THREE.Vector3(side * 0.975, 0.79, 0.0),
      new THREE.Vector3(side * 1.025, 0.83, 1.46),
      new THREE.Vector3(side * 0.95, 0.80, 2.38),
    ]);
    const spearMesh = new THREE.Mesh(trackG(new THREE.TubeGeometry(spearCurve, 32, 0.017, 10, false)), chromeMat);
    const pinMesh = new THREE.Mesh(trackG(new THREE.TubeGeometry(spearCurve, 32, 0.006, 8, false)), variant === 'obsidian' ? goldTrimMat : chromeMat);
    pinMesh.position.y = -0.024;
    bodyTilt.add(spearMesh, pinMesh);

    // Lower chrome rocker-panel sill skirt molding connecting front and rear wheel wells
    const rockerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.985, 0.255, -0.96),
      new THREE.Vector3(side * 0.995, 0.252, 0.0),
      new THREE.Vector3(side * 0.995, 0.255, 0.96),
    ]);
    bodyTilt.add(new THREE.Mesh(trackG(new THREE.TubeGeometry(rockerCurve, 18, 0.016, 10, false)), chromeMat));

    // Curved chrome wheel-well arch moldings framing FL, FR, RL, RR fender openings
    for (const archZ of [FRONT_AXLE_Z, REAR_AXLE_Z]) {
      const archPts: THREE.Vector3[] = [];
      for (let a = 0; a <= 12; a++) {
        const ang = Math.PI * (0.08 + (a / 12) * 0.84);
        const rArch = 0.425;
        const ay = 0.34 + Math.sin(ang) * rArch;
        const az = archZ - Math.cos(ang) * rArch;
        const ax = side * (1.005 + Math.sin(ang) * 0.018);
        archPts.push(new THREE.Vector3(ax, ay, az));
      }
      const archCurve = new THREE.CatmullRomCurve3(archPts);
      bodyTilt.add(new THREE.Mesh(trackG(new THREE.TubeGeometry(archCurve, 18, 0.012, 8, false)), chromeMat));
    }

    // Curved door shut-line seam + keyhole lock cylinder + chrome handle + sculpted aero mirror
    const doorSeamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.97, 0.25, -0.52),
      new THREE.Vector3(side * 0.99, 0.54, -0.56),
      new THREE.Vector3(side * 0.98, 0.81, -0.54),
    ]);
    bodyTilt.add(new THREE.Mesh(trackG(new THREE.TubeGeometry(doorSeamCurve, 10, 0.008, 6, false)), darkTrimMat));

    const doorRearCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.98, 0.25, 0.56),
      new THREE.Vector3(side * 1.00, 0.55, 0.58),
      new THREE.Vector3(side * 0.99, 0.82, 0.56),
    ]);
    bodyTilt.add(new THREE.Mesh(trackG(new THREE.TubeGeometry(doorRearCurve, 10, 0.008, 6, false)), darkTrimMat));

    const handleGeo = trackG(new THREE.CapsuleGeometry(0.014, 0.13, 6, 10));
    handleGeo.rotateX(Math.PI * 0.5);
    const handle = new THREE.Mesh(handleGeo, chromeMat);
    handle.position.set(side * 0.985, 0.77, 0.36);
    const keyLock = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 10)), chromeMat);
    keyLock.rotation.z = Math.PI * 0.5;
    keyLock.position.set(side * 0.988, 0.72, 0.44);
    bodyTilt.add(handle, keyLock);

    // Side mirror stalk & rounded aero cap
    const mirrorGroup = new THREE.Group();
    mirrorGroup.position.set(side * 0.85, 0.875, -0.62);
    const stalk = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.014, 0.018, 0.12, 10)), bodyPaintMat);
    stalk.rotation.z = side * -1.15;
    stalk.position.set(side * 0.05, 0.02, 0);
    const capGeo = trackG(new THREE.SphereGeometry(0.056, 16, 12));
    capGeo.scale(1.25, 0.72, 0.85);
    const cap = new THREE.Mesh(capGeo, chromeMat);
    cap.position.set(side * 0.11, 0.05, 0.01);
    mirrorGroup.add(stalk, cap);
    bodyTilt.add(mirrorGroup);
  }

  // Sculpted centerline chrome hood spear + gold hood crest emblem + twin windshield cowl vents
  const hoodSpearCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.775, -2.52),
    new THREE.Vector3(0, 0.842, -1.92),
    new THREE.Vector3(0, 0.872, -1.25),
    new THREE.Vector3(0, 0.880, -0.96),
  ]);
  bodyTilt.add(new THREE.Mesh(trackG(new THREE.TubeGeometry(hoodSpearCurve, 18, 0.011, 8, false)), chromeMat));
  const hoodCrest = new THREE.Mesh(trackG(new THREE.OctahedronGeometry(0.028, 1)), goldTrimMat);
  hoodCrest.scale.set(0.9, 0.55, 1.8);
  hoodCrest.position.set(0, 0.79, -2.47);
  bodyTilt.add(hoodCrest);
  for (const vx of [-0.26, 0.26]) {
    const louver = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.016, 0.22, 6, 10)), darkTrimMat);
    louver.rotation.z = Math.PI * 0.5;
    louver.scale.set(1.0, 1.0, 0.45);
    louver.position.set(vx, 0.882, -0.96);
    bodyTilt.add(louver);
  }

  // 4) Visible interior cockpit + driver silhouette (seats, console, steering wheel, dash glow, driver)
  const interior = new THREE.Group();
  bodyTilt.add(interior);

  const seatGeo = trackG(buildSeatShellGeo());
  for (const sx of [-0.34, 0.34]) {
    const seat = new THREE.Mesh(seatGeo, darkTrimMat);
    seat.rotation.y = Math.PI;
    seat.position.set(sx, 0.28, 0.32);
    interior.add(seat);
  }

  // Steering column + deep-dish steering wheel (on left driver side)
  const col = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.026, 0.032, 0.36, 12)), chromeMat);
  col.rotation.x = Math.PI * 0.34;
  col.position.set(-0.34, 0.70, -0.44);
  const wheelRim = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.15, 0.018, 10, 28)), chromeMat);
  wheelRim.rotation.x = Math.PI * 0.34;
  wheelRim.position.set(-0.34, 0.77, -0.28);
  interior.add(col, wheelRim);

  // Subtle dark crimson dash gauge cluster glow visible through windshield
  const dashGeo = trackG(new THREE.CapsuleGeometry(0.04, 0.32, 6, 12));
  dashGeo.rotateZ(Math.PI * 0.5);
  const dashGlow = new THREE.Mesh(
    dashGeo,
    trackM(new THREE.MeshBasicMaterial({ color: 0xb0101e })),
  );
  dashGlow.position.set(-0.34, 0.76, -0.58);
  interior.add(dashGlow);

  // 5) Wrap-around chrome front & rear bumpers + front billet grille + twin exhausts
  const frontBumper = new THREE.Mesh(trackG(buildWrapBumperGeo(false)), chromeMat);
  frontBumper.name = 'FrontChromeBumper';
  const rearBumper = new THREE.Mesh(trackG(buildWrapBumperGeo(true)), chromeMat);
  rearBumper.name = 'RearChromeBumper';
  bodyTilt.add(frontBumper, rearBumper);

  // Bumper over-rider guards
  for (const gx of [-0.46, 0.46]) {
    const fg = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.032, 0.14, 6, 10)), chromeMat);
    fg.position.set(gx, 0.35, -2.63);
    const rg = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.032, 0.14, 6, 10)), chromeMat);
    rg.position.set(gx, 0.35, 2.61);
    bodyTilt.add(fg, rg);
  }

  // Front billet grille aperture, perimeter chrome frame & vertical/horizontal ribs (trimmed cleanly inboard of headlights)
  const grilleBack = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.47, 0.47, 0.08, 20)), darkTrimMat);
  grilleBack.rotation.x = Math.PI * 0.5;
  grilleBack.scale.set(1.0, 1.0, 0.22);
  grilleBack.position.set(0, 0.49, -2.596);
  bodyTilt.add(grilleBack);
  const grilleRing = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.455, 0.012, 8, 28)), chromeMat);
  grilleRing.scale.set(1.0, 0.36, 1.0);
  grilleRing.position.set(0, 0.49, -2.608);
  bodyTilt.add(grilleRing);
  for (let s = 0; s < 5; s++) {
    const slat = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.010, 0.010, 0.86, 10)), chromeMat);
    slat.rotation.z = Math.PI * 0.5;
    slat.position.set(0, 0.425 + s * 0.032, -2.612);
    bodyTilt.add(slat);
  }
  for (const gx of [-0.30, -0.15, 0, 0.15, 0.30]) {
    const vBar = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.008, 0.008, 0.145, 8)), chromeMat);
    vBar.position.set(gx, 0.49, -2.605);
    bodyTilt.add(vBar);
  }
  // Center chrome grille badge
  const grilleCrest = new THREE.Mesh(trackG(new THREE.OctahedronGeometry(0.034, 1)), goldTrimMat);
  grilleCrest.scale.set(1.1, 0.85, 0.45);
  grilleCrest.position.set(0, 0.495, -2.624);
  bodyTilt.add(grilleCrest);

  // Quad optical projector headlights (deep reflector cups, chrome eyebrow visors, outboard of grille)
  const headlightSpots: THREE.SpotLight[] = [];
  for (const side of [-1, 1]) {
    const headSpecs = [
      { dx: 0.59, zBez: -2.612, zLens: -2.620 },
      { dx: 0.725, zBez: -2.594, zLens: -2.602 },
    ];
    for (const hs of headSpecs) {
      const bezel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.054, 0.013, 12, 26)), chromeMat);
      bezel.position.set(side * hs.dx, 0.555, hs.zBez);
      const innerCup = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.044, 0.032, 0.025, 16, 1, true)), chromeMat);
      innerCup.rotation.x = Math.PI * 0.5;
      innerCup.position.set(side * hs.dx, 0.555, hs.zBez);
      const lens = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.042, 16, 12)), headlightMat);
      lens.scale.set(1, 1, 0.42);
      lens.position.set(side * hs.dx, 0.555, hs.zLens);
      const visor = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.056, 0.008, 8, 14, Math.PI)), chromeMat);
      visor.position.set(side * hs.dx, 0.562, hs.zLens - 0.006);
      bodyTilt.add(bezel, innerCup, lens, visor);
    }
    // Lower bumper amber/warm fog-park lamps
    const fogBezel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.036, 0.008, 8, 18)), chromeMat);
    fogBezel.scale.set(1.4, 0.72, 1.0);
    fogBezel.position.set(side * 0.68, 0.34, -2.585);
    const fogLens = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.028, 12, 10)), headlightMat);
    fogLens.scale.set(1.35, 0.65, 0.45);
    fogLens.position.set(side * 0.68, 0.34, -2.592);
    bodyTilt.add(fogBezel, fogLens);

    if (opts.enableSpotLights) {
      // Origin sits cleanly ahead of bumper (-2.65) and headlight lens (-2.62) so beam never clips car nose/bumper
      const spot = new THREE.SpotLight(0xfff2dc, 11.5, 62, 0.36, 0.72, 1.2);
      spot.position.set(side * 0.66, 0.56, -2.74);
      spot.target.position.set(side * 0.95, 0.10, -29.0);
      bodyTilt.add(spot, spot.target);
      headlightSpots.push(spot);
    }
  }

  // Dark recessed rear taillight valence trim + license plate housing (sits proud on sealed tail cap)
  const rearValence = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.068, 1.48, 6, 14)), darkTrimMat);
  rearValence.rotation.z = Math.PI * 0.5;
  rearValence.scale.set(1.0, 1.0, 0.32);
  rearValence.position.set(0, 0.56, 2.565);
  bodyTilt.add(rearValence);

  const plateFrame = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.052, 0.24, 6, 12)), chromeMat);
  plateFrame.rotation.z = Math.PI * 0.5;
  plateFrame.scale.set(1.0, 1.0, 0.28);
  plateFrame.position.set(0, 0.43, 2.578);
  const plateInner = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.042, 0.22, 6, 12)), darkTrimMat);
  plateInner.rotation.z = Math.PI * 0.5;
  plateInner.scale.set(1.0, 1.0, 0.28);
  plateInner.position.set(0, 0.43, 2.583);
  bodyTilt.add(plateFrame, plateInner);

  // Rear sculpted triple-cluster crimson taillights + horizontal chrome accent blade
  const brakeLights: THREE.MeshStandardMaterial[] = [taillightMat];
  for (const side of [-1, 1]) {
    for (const dx of [0.54, 0.65, 0.76]) {
      const tBezel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.046, 0.011, 10, 22)), chromeMat);
      tBezel.position.set(side * dx, 0.56, 2.576);
      const tLens = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.040, 14, 12)), taillightMat);
      tLens.scale.set(1.1, 0.82, 0.45);
      tLens.position.set(side * dx, 0.56, 2.582);
      bodyTilt.add(tBezel, tLens);
    }
    // Dual twin chrome exhaust tips below rear bumper
    for (const exOff of [-0.055, 0.055]) {
      const pipe = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.026, 0.028, 0.28, 14)), chromeMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(side * 0.56 + exOff, 0.20, 2.50);
      const bore = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.020, 0.020, 0.05, 12)), darkTrimMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(side * 0.56 + exOff, 0.20, 2.63);
      bodyTilt.add(pipe, bore);
    }
  }

  // Restrained crimson taillight center lightbar bridge + trunk continental crest emblem + backup lights
  const tailBar = new THREE.Mesh(
    trackG(new THREE.CapsuleGeometry(0.015, 0.74, 6, 14)),
    taillightMat,
  );
  tailBar.rotation.z = Math.PI * 0.5;
  tailBar.position.set(0, 0.56, 2.586);
  const trunkCrest = new THREE.Mesh(trackG(new THREE.OctahedronGeometry(0.036, 1)), goldTrimMat);
  trunkCrest.scale.set(1.25, 0.85, 0.38);
  trunkCrest.position.set(0, 0.68, 2.555);
  bodyTilt.add(tailBar, trunkCrest);
  for (const bx of [-0.26, 0.26]) {
    const revBezel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.026, 0.006, 8, 16)), chromeMat);
    revBezel.position.set(bx, 0.43, 2.580);
    const revLens = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.020, 10, 10)), headlightMat);
    revLens.scale.set(1.1, 0.75, 0.4);
    revLens.position.set(bx, 0.43, 2.584);
    bodyTilt.add(revBezel, revLens);
  }

  // Rear quarter chrome whip antenna (reacts dynamically to speed drag + crosswind gusts)
  const antennaPivot = new THREE.Group();
  antennaPivot.position.set(-0.84, 0.85, 2.04);
  const antBase = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.014, 0.018, 0.03, 10)), chromeMat);
  const antWhipGeo = trackG(new THREE.CylinderGeometry(0.0022, 0.0045, 0.68, 6));
  antWhipGeo.translate(0, 0.34, 0);
  const antWhip = new THREE.Mesh(antWhipGeo, chromeMat);
  const antTip = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.0065, 8, 8)), chromeMat);
  antTip.position.y = 0.68;
  antennaPivot.add(antBase, antWhip, antTip);
  bodyTilt.add(antennaPivot);

  // Subtle dark crimson underbody glow card + optional PointLight (barely kisses wet asphalt!)
  const underGlowPlane = new THREE.Mesh(trackG(new THREE.PlaneGeometry(1.75, 4.15)), underglowMat);
  underGlowPlane.rotation.x = -Math.PI * 0.5;
  underGlowPlane.position.set(0, 0.02, 0.0);
  root.add(underGlowPlane);

  let underglowLight: THREE.PointLight | null = null;
  if (opts.enableUnderglowLight) {
    underglowLight = new THREE.PointLight(0x8c0712, 0.55, 4.6, 2.0);
    underglowLight.position.set(0, 0.14, 0.0);
    root.add(underglowLight);
  }

  // 6) Four detailed rolling custom wheels (open annular sidewall, stepped deep-dish barrel, 72-spoke Dayton wires / CNC split-10, rivets, 6-piston brakes)
  const tireGeo = trackG(buildTireGeo());
  const rimGeo = trackG(buildDeepDishRimGeo());
  // Open annular sidewall ring (inner r=0.224 leaves entire deep-dish rim barrel, spokes, rotor & caliper visible!)
  const sidewallGeo = trackG(new THREE.RingGeometry(0.224, TIRE_RADIUS - 0.014, 48, 2));
  const tireBeadRingGeo = trackG(new THREE.TorusGeometry(0.227, 0.0055, 8, 44));
  tireBeadRingGeo.rotateY(Math.PI * 0.5);
  const rimLipStepGeo = trackG(new THREE.TorusGeometry(0.221, 0.007, 10, 44));
  rimLipStepGeo.rotateY(Math.PI * 0.5);
  const goldAccentRingGeo = trackG(new THREE.TorusGeometry(0.184, 0.0045, 8, 36));
  goldAccentRingGeo.rotateY(Math.PI * 0.5);
  const innerDrumGeo = trackG(new THREE.CylinderGeometry(0.214, 0.214, 0.145, 32, 1, true));
  innerDrumGeo.rotateZ(Math.PI * 0.5);

  const rotorGeo = trackG(new THREE.CylinderGeometry(0.184, 0.184, 0.024, 32));
  rotorGeo.rotateZ(Math.PI * 0.5);
  const rotorHatGeo = trackG(new THREE.CylinderGeometry(0.088, 0.098, 0.038, 22));
  rotorHatGeo.rotateZ(Math.PI * 0.5);
  const spokeGeo = trackG(new THREE.CylinderGeometry(0.0036, 0.0036, 0.172, 6));
  const rivetGeo = trackG(new THREE.SphereGeometry(0.0055, 8, 6));
  const knockOffGeo = trackG(new THREE.CapsuleGeometry(0.013, 0.125, 6, 10));
  const hubCapGeo = trackG(new THREE.CylinderGeometry(0.056, 0.072, 0.068, 22));
  hubCapGeo.rotateZ(Math.PI * 0.5);
  const hexNutGeo = trackG(new THREE.CylinderGeometry(0.044, 0.048, 0.022, 6));
  hexNutGeo.rotateZ(Math.PI * 0.5);

  const caliperShape = new THREE.Shape();
  caliperShape.moveTo(0, -0.068);
  caliperShape.quadraticCurveTo(0.078, -0.066, 0.082, 0);
  caliperShape.quadraticCurveTo(0.078, 0.066, 0, 0.068);
  caliperShape.closePath();
  const caliperGeo = trackG(
    new THREE.ExtrudeGeometry(caliperShape, { depth: 0.052, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.007, bevelSegments: 2 }),
  );

  const buildWheelRig = (side: -1 | 1, axleZ: number) => {
    const steerGroup = new THREE.Group();
    steerGroup.position.set(side * HALF_TRACK, TIRE_RADIUS, axleZ);
    root.add(steerGroup);

    // Stationary multi-piston painted brake caliper fixed to steering knuckle
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    caliper.position.set(-side * 0.036, 0.018, -0.145);
    steerGroup.add(caliper);

    const spinGroup = new THREE.Group();
    spinGroup.name = `WheelSpin_${side < 0 ? 'L' : 'R'}_${axleZ < 0 ? 'F' : 'R'}`;
    steerGroup.add(spinGroup);

    const tireMesh = new THREE.Mesh(tireGeo, tireMat);
    tireMesh.castShadow = true;
    spinGroup.add(tireMesh);

    // Outer & inner annular rubber/whitewall sidewalls (open center exposes full rim dish!)
    const outerSide = new THREE.Mesh(sidewallGeo, sidewallMat);
    outerSide.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    outerSide.position.x = side * 0.118;
    const innerSide = new THREE.Mesh(sidewallGeo, sidewallMat);
    innerSide.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    innerSide.position.x = -side * 0.118;
    const beadRing = new THREE.Mesh(tireBeadRingGeo, chromeMat);
    beadRing.position.x = side * 0.118;
    spinGroup.add(outerSide, innerSide, beadRing);

    // Deep-dish stepped chrome barrel + dark inner barrel drum
    const rimMesh = new THREE.Mesh(rimGeo, chromeMat);
    if (side < 0) rimMesh.rotation.y = Math.PI;
    const innerDrum = new THREE.Mesh(innerDrumGeo, darkTrimMat);
    innerDrum.position.x = -side * 0.018;
    const lipStep = new THREE.Mesh(rimLipStepGeo, chromeMat);
    lipStep.position.x = side * 0.095;
    const goldRing = new THREE.Mesh(goldAccentRingGeo, goldTrimMat);
    goldRing.position.x = side * 0.042;
    spinGroup.add(rimMesh, innerDrum, lipStep, goldRing);

    // Cross-drilled brake rotor + anodized center hat spinning with wheel
    const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);
    rotorMesh.position.x = -side * 0.032;
    const rotorHat = new THREE.Mesh(rotorHatGeo, goldTrimMat);
    rotorHat.position.x = -side * 0.022;
    spinGroup.add(rotorMesh, rotorHat);

    // Center hub cone + hex lock collar + 2-bar chrome/gold knock-off spinner
    const hub = new THREE.Mesh(hubCapGeo, chromeMat);
    hub.position.x = side * 0.068;
    const hexNut = new THREE.Mesh(hexNutGeo, goldTrimMat);
    hexNut.position.x = side * 0.102;
    const spinner = new THREE.Mesh(knockOffGeo, chromeMat);
    spinner.position.x = side * 0.114;
    const spinnerBar2 = new THREE.Mesh(knockOffGeo, goldTrimMat);
    spinnerBar2.rotation.x = Math.PI * 0.33;
    spinnerBar2.position.x = side * 0.112;
    spinGroup.add(hub, hexNut, spinner, spinnerBar2);

    // 20 perimeter modular chrome/gold assembly rivets around the stepped dish flange
    for (let rIdx = 0; rIdx < 20; rIdx++) {
      const ra = (rIdx / 20) * Math.PI * 2;
      const rivet = new THREE.Mesh(rivetGeo, rIdx % 2 === 0 ? chromeMat : goldTrimMat);
      rivet.position.set(side * 0.064, Math.cos(ra) * 0.194, Math.sin(ra) * 0.194);
      spinGroup.add(rivet);
    }

    if (wheelStyle === 'wire-whitewall') {
      // 72 cross-laced Dayton-style wire spokes (36 outer tangent + 36 inner opposing-tangent spokes)
      const numPairs = 36;
      for (let i = 0; i < numPairs; i++) {
        const ang = (i / numPairs) * Math.PI * 2;
        const rMid = 0.132;
        // Outer layer crossing clockwise
        const spokeOut = new THREE.Mesh(spokeGeo, chromeMat);
        spokeOut.position.set(side * 0.044, Math.cos(ang + 0.14) * rMid, Math.sin(ang + 0.14) * rMid);
        spokeOut.rotation.x = ang + 0.30;
        spokeOut.rotation.z = side * -0.24;
        // Inner deep-dish layer crossing counter-clockwise
        const spokeIn = new THREE.Mesh(spokeGeo, chromeMat);
        spokeIn.position.set(side * 0.020, Math.cos(ang - 0.14) * rMid, Math.sin(ang - 0.14) * rMid);
        spokeIn.rotation.x = ang - 0.30;
        spokeIn.rotation.z = side * 0.28;
        spinGroup.add(spokeOut, spokeIn);
      }
    } else {
      // CNC-machined 10-spoke split star with dark recessed pockets + gold inner barrel trim
      const numSpokes = 10;
      const splitBladeGeo = trackG(new THREE.CapsuleGeometry(0.011, 0.148, 6, 8));
      const pocketRibGeo = trackG(new THREE.CapsuleGeometry(0.014, 0.136, 4, 6));
      for (let i = 0; i < numSpokes; i++) {
        const ang = (i / numSpokes) * Math.PI * 2;
        const blade = new THREE.Mesh(splitBladeGeo, chromeMat);
        blade.position.set(side * 0.052, Math.cos(ang) * 0.128, Math.sin(ang) * 0.128);
        blade.rotation.x = ang + (i % 2 === 0 ? 0.13 : -0.13);
        const pocket = new THREE.Mesh(pocketRibGeo, darkTrimMat);
        pocket.position.set(side * 0.036, Math.cos(ang) * 0.126, Math.sin(ang) * 0.126);
        pocket.rotation.x = ang + (i % 2 === 0 ? 0.13 : -0.13);
        spinGroup.add(blade, pocket);
      }
    }

    return { steerGroup, spinGroup };
  };

  const wFL = buildWheelRig(-1, FRONT_AXLE_Z);
  const wFR = buildWheelRig(1, FRONT_AXLE_Z);
  const wRL = buildWheelRig(-1, REAR_AXLE_Z);
  const wRR = buildWheelRig(1, REAR_AXLE_Z);

  const updateVisuals = (state: HeroCarState) => {
    // True suspension heave/pitch/roll + vehicle yaw with automatic asphalt clearance floor (zero ground clipping!)
    root.rotation.y = state.yawRad ?? 0;
    const pitchDrop = Math.abs(Math.sin(state.pitchRad)) * 2.52;
    const rollDrop = Math.abs(Math.sin(state.rollRad)) * 1.01;
    const minSafeHeave = pitchDrop + rollDrop - 0.122;
    bodyTilt.position.y = Math.max(state.heave, minSafeHeave);
    bodyTilt.rotation.x = state.pitchRad;
    bodyTilt.rotation.z = state.rollRad;

    // Aerodynamic drag bends whip antenna rearward (+Z) with speed & sideways with crosswind
    const speedBend = THREE.MathUtils.clamp((state.speedMps / 54.0) * 0.52, 0.06, 0.68);
    antennaPivot.rotation.x = speedBend + state.pitchRad * 1.4;
    antennaPivot.rotation.z = -(state.windCross ?? 0) * 0.42 - state.rollRad * 2.2;

    wFL.steerGroup.rotation.y = state.steerAngleRad;
    wFR.steerGroup.rotation.y = state.steerAngleRad;

    // Forward travel along -Z means wheel rolls forward around negative X axis
    const spinRad = -(state.distanceTraveled / TIRE_RADIUS);
    wFL.spinGroup.rotation.x = spinRad;
    wFR.spinGroup.rotation.x = spinRad;
    wRL.spinGroup.rotation.x = spinRad;
    wRR.spinGroup.rotation.x = spinRad;

    taillightMat.emissiveIntensity = 1.9 + THREE.MathUtils.clamp(state.brakeAmount, 0, 1) * 4.4;
    const headOn = state.headlightsOn !== false;
    headlightMat.emissiveIntensity = headOn ? 4.2 : 0.2;
    for (let i = 0; i < headlightSpots.length; i++) {
      headlightSpots[i].intensity = headOn ? 10.5 : 0.0;
    }
    const glowBoost = state.underglowBoost ?? 1.0;
    underglowMat.opacity = THREE.MathUtils.clamp(0.11 * glowBoost, 0.02, 0.22);
    if (underglowLight) {
      underglowLight.intensity = 0.55 * glowBoost;
    }
  };

  return {
    root,
    bodyTilt,
    steerFL: wFL.steerGroup,
    steerFR: wFR.steerGroup,
    wheelFL: wFL.spinGroup,
    wheelFR: wFR.spinGroup,
    wheelRL: wRL.spinGroup,
    wheelRR: wRR.spinGroup,
    headlightSpots,
    brakeLights,
    underglowLight,
    tireRadius: TIRE_RADIUS,
    variant,
    updateVisuals,
    dispose: () => {
      for (const g of geosToDispose) g.dispose();
      for (const m of matsToDispose) m.dispose();
    },
  };
}
