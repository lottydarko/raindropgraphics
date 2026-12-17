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
    [-2.58, 0.72],
    [-2.42, 0.90],
    [-2.05, 0.99],
    [-1.52, 1.035], // front haunch flare
    [-0.95, 0.985],
    [0.0, 0.975],   // crisp Coke-bottle waist
    [0.92, 1.015],
    [1.46, 1.045],  // muscular rear quarter flare
    [2.12, 0.995],
    [2.44, 0.92],
    [2.56, 0.76],
  ];

  const beltYpts: [number, number][] = [
    [-2.58, 0.56],
    [-2.42, 0.72],
    [-1.85, 0.81],
    [-1.52, 0.835], // front fender crest
    [-0.86, 0.81],
    [0.0, 0.805],
    [0.86, 0.855],  // lowrider rear hip kick-up
    [1.46, 0.875],
    [2.18, 0.84],
    [2.48, 0.80],
    [2.56, 0.68],
  ];

  const centerTopYPts: [number, number][] = [
    [-2.58, 0.55],
    [-2.42, 0.71],
    [-1.65, 0.835], // hood power-dome crown
    [-0.86, 0.855], // cowl
    [-0.42, 1.08],  // windshield rake
    [0.05, 1.245],  // roof front header
    [0.52, 1.24],   // roof crown
    [1.06, 1.05],   // swept fastback C-pillar
    [1.48, 0.875],  // trunk deck
    [2.28, 0.835],
    [2.56, 0.68],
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

    // Nose & tail soft horizontal pinch so front/rear close smoothly without boxy flat wall
    const endPinch =
      z < -2.46
        ? Math.sqrt(Math.max(0.08, 1 - Math.pow((-2.46 - z) / 0.14, 2)))
        : z > 2.44
          ? Math.sqrt(Math.max(0.08, 1 - Math.pow((z - 2.44) / 0.14, 2)))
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
  const rRim = 0.228;
  const hw = 0.128;
  const pts = [
    new THREE.Vector2(rRim, -hw * 0.88),
    new THREE.Vector2(rRim + 0.04, -hw * 0.96),
    new THREE.Vector2(rOut - 0.045, -hw * 1.02),
    new THREE.Vector2(rOut - 0.012, -hw * 0.84),
    new THREE.Vector2(rOut, -hw * 0.56),
    new THREE.Vector2(rOut, hw * 0.56),
    new THREE.Vector2(rOut - 0.012, hw * 0.84),
    new THREE.Vector2(rOut - 0.045, hw * 1.02),
    new THREE.Vector2(rRim + 0.04, hw * 0.96),
    new THREE.Vector2(rRim, hw * 0.88),
  ];
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.rotateZ(Math.PI * 0.5);
  return geo;
}

function buildDeepDishRimGeo(): THREE.LatheGeometry {
  const rRim = 0.232;
  const hw = 0.115;
  const pts = [
    new THREE.Vector2(0.055, -0.02),
    new THREE.Vector2(0.14, -0.045),
    new THREE.Vector2(0.185, 0.015),
    new THREE.Vector2(rRim - 0.012, hw * 0.88),
    new THREE.Vector2(rRim + 0.004, hw * 0.94),
    new THREE.Vector2(rRim + 0.004, hw * 0.65),
    new THREE.Vector2(rRim - 0.022, -hw * 0.82),
    new THREE.Vector2(0.06, -hw * 0.82),
  ];
  const geo = new THREE.LatheGeometry(pts, 36);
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

  // Materials — zero purple/pink anywhere
  const bodyPaintMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: paintCfg.color,
      metalness: paintCfg.metalness,
      roughness: paintCfg.roughness,
      clearcoat: paintCfg.clearcoat,
      clearcoatRoughness: paintCfg.clearcoatRoughness,
      clearcoatNormalMap: tex.rainBeadNormal,
      clearcoatNormalScale: new THREE.Vector2(0.18, 0.18),
      envMapIntensity: 1.85,
    }),
  );

  const chromeMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6ebf2,
      metalness: 1.0,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.25,
    }),
  );

  const darkTrimMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x0b0c10,
      metalness: 0.35,
      roughness: 0.58,
      envMapIntensity: 0.85,
    }),
  );

  const glassMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0x0a0d12,
      metalness: 0.15,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      clearcoatNormalMap: tex.rainBeadNormal,
      clearcoatNormalScale: new THREE.Vector2(0.24, 0.24),
      ior: 1.52,
      transparent: true,
      opacity: 0.68,
      envMapIntensity: 2.2,
    }),
  );

  const tireMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x1a1c20,
      bumpMap: tex.tireTreadBump,
      bumpScale: 0.018,
      roughness: 0.82,
      metalness: 0.05,
    }),
  );

  const sidewallMat = trackM(
    new THREE.MeshStandardMaterial({
      map: wheelStyle === 'wire-whitewall' ? tex.tireWhitewallAlbedo : tex.tireBlackwallAlbedo,
      roughness: 0.72,
      metalness: 0.06,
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

  // Underbody chassis dark pan so wheel wells are shadowed and solid
  const chassisPanGeo = trackG(new THREE.CylinderGeometry(0.84, 0.88, 4.45, 18));
  chassisPanGeo.rotateX(Math.PI * 0.5);
  chassisPanGeo.scale(1.0, 0.08, 1.0);
  const chassisPan = new THREE.Mesh(chassisPanGeo, darkTrimMat);
  chassisPan.position.set(0, 0.22, 0.0);
  bodyTilt.add(chassisPan);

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

    // Sculpted side chrome spear molding running smoothly along the flank shoulder
    const spearCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.94, 0.76, -2.38),
      new THREE.Vector3(side * 1.015, 0.795, -1.48),
      new THREE.Vector3(side * 0.975, 0.79, 0.0),
      new THREE.Vector3(side * 1.025, 0.83, 1.46),
      new THREE.Vector3(side * 0.95, 0.80, 2.38),
    ]);
    const spearMesh = new THREE.Mesh(trackG(new THREE.TubeGeometry(spearCurve, 32, 0.017, 10, false)), chromeMat);
    bodyTilt.add(spearMesh);

    // Curved door shut-line seam + chrome handle + sculpted aero mirror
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
    bodyTilt.add(handle);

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

  // Driver silhouette seated in driver seat (-0.34, z = 0.02)
  const driverMat = trackM(
    new THREE.MeshStandardMaterial({ color: 0x101218, roughness: 0.78, metalness: 0.08 }),
  );
  const torso = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.15, 0.28, 8, 14)), driverMat);
  torso.scale.set(1.15, 1.0, 0.72);
  torso.rotation.x = 0.14;
  torso.position.set(-0.34, 0.68, 0.08);
  const driverHead = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.105, 16, 14)), driverMat);
  driverHead.scale.set(0.92, 1.08, 1.0);
  driverHead.position.set(-0.34, 0.99, 0.04);
  const shoulder = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.075, 0.28, 6, 12)), driverMat);
  shoulder.rotation.z = Math.PI * 0.5;
  shoulder.position.set(-0.34, 0.82, 0.06);
  interior.add(torso, driverHead, shoulder);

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

  // Front grille aperture & horizontal chrome slats
  const grilleBack = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 20)), darkTrimMat);
  grilleBack.rotation.x = Math.PI * 0.5;
  grilleBack.scale.set(1.0, 1.0, 0.22);
  grilleBack.position.set(0, 0.49, -2.53);
  bodyTilt.add(grilleBack);
  for (let s = 0; s < 5; s++) {
    const slat = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.011, 0.011, 1.18, 10)), chromeMat);
    slat.rotation.z = Math.PI * 0.5;
    slat.position.set(0, 0.43 + s * 0.032, -2.56);
    bodyTilt.add(slat);
  }

  // Quad optical projector headlights (real lens ring + inner projector)
  const headlightSpots: THREE.SpotLight[] = [];
  for (const side of [-1, 1]) {
    for (const dx of [0.64, 0.78]) {
      const bezel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.056, 0.012, 10, 24)), chromeMat);
      bezel.position.set(side * dx, 0.53, -2.51);
      const lens = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.048, 16, 12)), headlightMat);
      lens.scale.set(1, 1, 0.45);
      lens.position.set(side * dx, 0.53, -2.515);
      bodyTilt.add(bezel, lens);
    }
    if (opts.enableSpotLights) {
      const spot = new THREE.SpotLight(0xfff2dc, 8.5, 42, 0.42, 0.68, 1.3);
      spot.position.set(side * 0.70, 0.55, -2.52);
      spot.target.position.set(side * 0.95, 0.02, -22.0);
      bodyTilt.add(spot, spot.target);
      headlightSpots.push(spot);
    }
  }

  // Rear sculpted triple-cluster crimson taillights + horizontal chrome accent blade
  const brakeLights: THREE.MeshStandardMaterial[] = [taillightMat];
  for (const side of [-1, 1]) {
    for (const dx of [0.58, 0.70, 0.82]) {
      const tBezel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.048, 0.011, 10, 22)), chromeMat);
      tBezel.position.set(side * dx, 0.56, 2.50);
      const tLens = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.042, 14, 12)), taillightMat);
      tLens.scale.set(1.1, 0.82, 0.45);
      tLens.position.set(side * dx, 0.56, 2.505);
      bodyTilt.add(tBezel, tLens);
    }
    // Dual twin chrome exhaust tips below rear bumper
    for (const exOff of [-0.055, 0.055]) {
      const pipe = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.026, 0.028, 0.24, 14)), chromeMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(side * 0.56 + exOff, 0.20, 2.52);
      const bore = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.020, 0.020, 0.05, 12)), darkTrimMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(side * 0.56 + exOff, 0.20, 2.625);
      bodyTilt.add(pipe, bore);
    }
  }

  // Restrained crimson taillight center lightbar bridge
  const tailBar = new THREE.Mesh(
    trackG(new THREE.CapsuleGeometry(0.016, 0.78, 6, 14)),
    taillightMat,
  );
  tailBar.rotation.z = Math.PI * 0.5;
  tailBar.position.set(0, 0.56, 2.525);
  bodyTilt.add(tailBar);

  // Subtle dark crimson underbody glow card + optional PointLight (zero purple!)
  const underGlowPlane = new THREE.Mesh(trackG(new THREE.PlaneGeometry(1.75, 4.15)), underglowMat);
  underGlowPlane.rotation.x = -Math.PI * 0.5;
  underGlowPlane.position.set(0, 0.02, 0.0);
  root.add(underGlowPlane);

  let underglowLight: THREE.PointLight | null = null;
  if (opts.enableUnderglowLight) {
    underglowLight = new THREE.PointLight(0x9a0814, 1.8, 6.2, 1.8);
    underglowLight.position.set(0, 0.16, 0.0);
    root.add(underglowLight);
  }

  // 6) Four separate detailed rolling wheels (FL, FR steer + spin, RL, RR spin)
  const tireGeo = trackG(buildTireGeo());
  const rimGeo = trackG(buildDeepDishRimGeo());
  const sidewallGeo = trackG(new THREE.CircleGeometry(TIRE_RADIUS - 0.015, 36));
  const rotorGeo = trackG(new THREE.CylinderGeometry(0.175, 0.175, 0.024, 28));
  rotorGeo.rotateZ(Math.PI * 0.5);
  const spokeGeo = trackG(new THREE.CylinderGeometry(0.0045, 0.0045, 0.178, 6));
  const knockOffGeo = trackG(new THREE.CapsuleGeometry(0.014, 0.12, 6, 10));
  const hubCapGeo = trackG(new THREE.CylinderGeometry(0.056, 0.068, 0.065, 20));
  hubCapGeo.rotateZ(Math.PI * 0.5);

  const caliperShape = new THREE.Shape();
  caliperShape.moveTo(0, -0.05);
  caliperShape.quadraticCurveTo(0.06, -0.05, 0.065, 0);
  caliperShape.quadraticCurveTo(0.06, 0.05, 0, 0.05);
  caliperShape.closePath();
  const caliperGeo = trackG(
    new THREE.ExtrudeGeometry(caliperShape, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 }),
  );

  const buildWheelRig = (side: -1 | 1, axleZ: number) => {
    const steerGroup = new THREE.Group();
    steerGroup.position.set(side * HALF_TRACK, TIRE_RADIUS, axleZ);
    root.add(steerGroup);

    // Stationary brake caliper fixed to steering knuckle
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    caliper.position.set(-side * 0.035, 0.02, -0.14);
    steerGroup.add(caliper);

    const spinGroup = new THREE.Group();
    spinGroup.name = `WheelSpin_${side < 0 ? 'L' : 'R'}_${axleZ < 0 ? 'F' : 'R'}`;
    steerGroup.add(spinGroup);

    const tireMesh = new THREE.Mesh(tireGeo, tireMat);
    tireMesh.castShadow = true;
    spinGroup.add(tireMesh);

    // Outer & inner sidewalls
    const outerSide = new THREE.Mesh(sidewallGeo, sidewallMat);
    outerSide.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    outerSide.position.x = side * 0.125;
    const innerSide = new THREE.Mesh(sidewallGeo, sidewallMat);
    innerSide.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    innerSide.position.x = -side * 0.125;
    spinGroup.add(outerSide, innerSide);

    // Deep-dish chrome barrel
    const rimMesh = new THREE.Mesh(rimGeo, chromeMat);
    if (side < 0) rimMesh.rotation.y = Math.PI;
    spinGroup.add(rimMesh);

    // Cross-drilled brake rotor spinning with wheel
    const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);
    rotorMesh.position.x = -side * 0.03;
    spinGroup.add(rotorMesh);

    // Center hub + knock-off 2-bar spinner
    const hub = new THREE.Mesh(hubCapGeo, chromeMat);
    hub.position.x = side * 0.065;
    const spinner = new THREE.Mesh(knockOffGeo, chromeMat);
    spinner.position.x = side * 0.105;
    spinGroup.add(hub, spinner);

    if (wheelStyle === 'wire-whitewall') {
      // 24 laced wire spokes radiating from deep inner dish to outer rim bead
      const numSpokes = 24;
      for (let i = 0; i < numSpokes; i++) {
        const ang = (i / numSpokes) * Math.PI * 2;
        const spoke = new THREE.Mesh(spokeGeo, chromeMat);
        const rMid = 0.128;
        const yMid = Math.cos(ang) * rMid;
        const zMid = Math.sin(ang) * rMid;
        spoke.position.set(side * (i % 2 === 0 ? 0.042 : 0.025), yMid, zMid);
        spoke.rotation.x = ang;
        spoke.rotation.z = side * (i % 2 === 0 ? -0.22 : 0.24);
        spinGroup.add(spoke);
      }
    } else {
      // Deep-dish sculpted 7-blade turbine spokes
      const numBlades = 7;
      for (let i = 0; i < numBlades; i++) {
        const ang = (i / numBlades) * Math.PI * 2;
        const blade = new THREE.Mesh(trackG(new THREE.CapsuleGeometry(0.014, 0.15, 6, 8)), chromeMat);
        blade.position.set(side * 0.048, Math.cos(ang) * 0.125, Math.sin(ang) * 0.125);
        blade.rotation.x = ang + 0.16;
        spinGroup.add(blade);
      }
    }

    return { steerGroup, spinGroup };
  };

  const wFL = buildWheelRig(-1, FRONT_AXLE_Z);
  const wFR = buildWheelRig(1, FRONT_AXLE_Z);
  const wRL = buildWheelRig(-1, REAR_AXLE_Z);
  const wRR = buildWheelRig(1, REAR_AXLE_Z);

  const updateVisuals = (state: HeroCarState) => {
    // True suspension heave/pitch/roll while wheels stay grounded cleanly on roadY = 0
    bodyTilt.position.y = state.heave;
    bodyTilt.rotation.x = state.pitchRad;
    bodyTilt.rotation.z = state.rollRad;

    wFL.steerGroup.rotation.y = state.steerAngleRad;
    wFR.steerGroup.rotation.y = state.steerAngleRad;

    // Forward travel along -Z means wheel rolls forward around negative X axis
    const spinRad = -(state.distanceTraveled / TIRE_RADIUS);
    wFL.spinGroup.rotation.x = spinRad;
    wFR.spinGroup.rotation.x = spinRad;
    wRL.spinGroup.rotation.x = spinRad;
    wRR.spinGroup.rotation.x = spinRad;

    taillightMat.emissiveIntensity = 2.1 + THREE.MathUtils.clamp(state.brakeAmount, 0, 1) * 3.8;
    const headOn = state.headlightsOn !== false;
    headlightMat.emissiveIntensity = headOn ? 3.5 : 0.2;
    for (let i = 0; i < headlightSpots.length; i++) {
      headlightSpots[i].intensity = headOn ? 8.5 : 0.0;
    }
    const glowBoost = state.underglowBoost ?? 1.0;
    underglowMat.opacity = THREE.MathUtils.clamp(0.32 * glowBoost, 0.05, 0.55);
    if (underglowLight) {
      underglowLight.intensity = 1.7 * glowBoost;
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
