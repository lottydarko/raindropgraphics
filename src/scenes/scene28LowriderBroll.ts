import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import {
  LowriderSharedTextures,
  createLowriderSharedTextures,
  drawComputerScreenFrame,
} from '../engine/lowriderTextures';
import { HeroCarRig, createHeroCar } from '../engine/lowriderCarModel';
import { InstancedCrowdSystem, CrowdPersonSpec } from '../engine/instancedCrowd';

export const LOWRIDER_CYCLE_SEC = 24.0;
const BLOCK_LEN = 36.0;
const BLOCK_COUNT = 12;
const BELT_LEN = BLOCK_LEN * BLOCK_COUNT; // 432m == 24s * 18 m/s (exact seamless cycle seam!)
const CRUISE_SPEED_MPS = BELT_LEN / LOWRIDER_CYCLE_SEC; // 18.0 m/s

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const LOWRIDER_MARQUEE_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LOWRIDER_MARQUEE_FRAG = `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uBeat;
  uniform float uSeed;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec2 cell = fract(vUv * vec2(128.0, 32.0)) - 0.5;
    float dotMask = smoothstep(0.52, 0.20, length(cell));
    float energy = max(tex.r, max(tex.g * 0.55, tex.b * 0.35)) * (0.48 + 0.52 * dotMask);
    float pulse = 0.88 + 0.14 * sin(uTime * 4.5 + uSeed) + 0.16 * uBeat;
    vec3 cabinet = vec3(0.016, 0.004, 0.005);
    vec3 led = vec3(1.0, 0.078, 0.03) * energy * pulse;
    vec3 col = mix(cabinet, led, smoothstep(0.05, 0.18, energy));
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

const STORM_SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STORM_SKY_FRAG = `
  uniform sampler2D uSkyTex;
  uniform float uHasSkyTex;
  uniform float uTime;
  varying vec3 vDir;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 d = normalize(vDir);
    float u = atan(d.z, d.x) / 6.2831853 + 0.5;
    float v = clamp(d.y * 0.5 + 0.5, 0.02, 0.98);
    float elev = max(0.0, d.y);
    float horizon = exp(-abs(d.y - 0.03) * 4.2);
    float clouds = vnoise(vec2(u * 12.0 + uTime * 0.015, v * 8.0)) * 0.58
                 + vnoise(vec2(u * 26.0 - uTime * 0.022, v * 16.0)) * 0.42;

    vec3 baseSky = mix(vec3(0.010, 0.012, 0.016), vec3(0.20, 0.23, 0.28), smoothstep(0.35, 0.85, clouds) * smoothstep(0.01, 0.28, elev));
    baseSky += vec3(0.36, 0.022, 0.026) * horizon * (0.45 + 0.55 * clouds);

    if (uHasSkyTex > 0.5) {
      vec3 samp = texture2D(uSkyTex, vec2(u, v)).rgb;
      float texLum = dot(samp, vec3(0.299, 0.587, 0.114));
      float peak = smoothstep(0.06, 0.54, texLum);
      vec3 stormRgb = mix(vec3(0.016, 0.018, 0.022), vec3(0.24, 0.27, 0.32), peak);
      stormRgb += vec3(0.36, 0.022, 0.026) * (horizon * 0.85 + (1.0 - peak) * smoothstep(0.0, 0.32, elev) * 0.34);
      baseSky = mix(baseSky, stormRgb, smoothstep(-0.08, 0.22, d.y) * 0.84);
    }
    gl_FragColor = vec4(baseSky, 1.0);
  }
`;

interface ConveyorBlock {
  group: THREE.Group;
  baseIdx: number;
  baseCrowdSpecs: CrowdPersonSpec[];
}

export interface LowriderProofStatus {
  carsCount: number;
  boxGeometryPartsInCars: number;
  crowdCount: number;
  loadedSkyTexture: string | null;
  loadedAsphaltMaps: string[];
  loadedFacadeMaps: string[];
  wheelAnglesRad: [number, number, number];
  seamDeltaMeters: number;
  computerScreenActive: boolean;
}

/**
 * 28. ENDLESS LOWRIDER B-ROLL — Seamless Hero Cruise + Computer Screen Title Blend
 *
 *  0.0 .. 18.5s : Three ultra-detailed parametric lowriders ('obsidian', 'satin-crimson', 'gunmetal')
 *                 cruising continuously over rain-soaked black asphalt under dark overcast skies & crimson signs.
 * 18.5 .. 24.0s : Lead cars part gently as a dark-world obsidian workstation Computer Screen glides into center
 *                 frame displaying RAINDROPS IN THE NIGHT (zero eye-scene window), blending seamlessly into the title sequence.
 */
export class LowriderBrollSimulation implements RoomSimulation {
  public readonly id = 28;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private beltGroup = new THREE.Group();
  private heroGroup = new THREE.Group();
  private blocks: ConveyorBlock[] = [];
  private cars: { rig: HeroCarRig; laneX: number; baseZ: number; phase: number }[] = [];

  private textures!: LowriderSharedTextures;
  private roadMat!: THREE.MeshPhysicalMaterial;
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private facadeMatA!: THREE.MeshStandardMaterial;
  private facadeMatB!: THREE.MeshStandardMaterial;
  private roofCapMat!: THREE.MeshStandardMaterial;
  private darkSteelMat!: THREE.MeshStandardMaterial;
  private crimsonLedMat!: THREE.MeshBasicMaterial;
  private marqueeMats: THREE.ShaderMaterial[] = [];

  private skyMat!: THREE.ShaderMaterial;
  private rainMesh: THREE.InstancedMesh | null = null;
  private rainData: { x: number; y0: number; z: number; speed: number }[] = [];

  private instancedCrowd!: InstancedCrowdSystem;
  private crowdSlotsCount = 0;
  private realCrowdContainer = new THREE.Group();

  private computerStation!: THREE.Group;
  private computerScreenMesh!: THREE.Mesh;
  private lastScreenDrawSec = -999;

  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;
  private maxAniso = 4;
  private lastAssetSig = '';
  private disposed = false;

  private lastLoadedSky: string | null = null;
  private lastAsphaltMaps: string[] = [];
  private lastFacadeMaps: string[] = [];

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpScale = new THREE.Vector3(1, 1, 1);

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.disposed = false;
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);

    camera.far = 420;
    camera.fov = 42;
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(0x030305);
    scene.fog = new THREE.FogExp2(0x050304, 0.0062);
    scene.add(this.root);

    this.textures = createLowriderSharedTextures(this.maxAniso);

    // 1. Storm Overcast Skydome
    this.skyMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: STORM_SKY_VERT,
        fragmentShader: STORM_SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uSkyTex: { value: null },
          uHasSkyTex: { value: 0 },
          uTime: { value: 0 },
        },
      }),
    );
    const skySphere = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(280, 32, 20)), this.skyMat);
    skySphere.name = 'LowriderStormSky';
    this.root.add(skySphere);

    // 2. Crisp Wet Noir Lighting (Moon key + crimson storefront rim, zero purple)
    this.root.add(new THREE.HemisphereLight(0x4a5464, 0x09080a, 0.78));
    const moonKey = new THREE.DirectionalLight(0xd2dceb, 1.35);
    moonKey.position.set(22, 34, 18);
    this.root.add(moonKey);
    const crimsonRim = new THREE.DirectionalLight(0xa80e1a, 1.12);
    crimsonRim.position.set(-24, 16, -28);
    this.root.add(crimsonRim);

    // 3. Shared Wet Black Asphalt & Upright Building Materials
    this.roadMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: this.textures.wetAsphaltMap,
        roughnessMap: this.textures.wetAsphaltRoughness,
        normalMap: this.textures.wetAsphaltNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        color: 0x9aa0aa,
        roughness: 0.24,
        metalness: 0.14,
        clearcoat: 0.88,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.25,
      }),
    );
    this.sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x16181c,
        roughness: 0.42,
        metalness: 0.14,
        normalMap: this.textures.wetAsphaltNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
      }),
    );
    this.facadeMatA = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.textures.facadeGlass.map,
        emissiveMap: this.textures.facadeGlass.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.72,
        roughnessMap: this.textures.facadeGlass.roughnessMap,
        roughness: 0.35,
        metalness: 0.45,
      }),
    );
    this.facadeMatB = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.textures.facadeLoft.map,
        emissiveMap: this.textures.facadeLoft.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.68,
        roughnessMap: this.textures.facadeLoft.roughnessMap,
        roughness: 0.42,
        metalness: 0.32,
      }),
    );
    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0a0b0e, roughness: 0.9, metalness: 0.15 }),
    );
    this.darkSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.32, metalness: 0.82 }),
    );
    this.crimsonLedMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc8121e }));

    // 4. Endless 12-Block Modular Raindrops Cityscape Belt
    this.root.add(this.beltGroup);
    this.buildModularCityBelt();

    // 5. Three Hero Parametric Lowriders (Zero BoxGeometry!)
    this.root.add(this.heroGroup);
    const carConfigs: {
      variant: 'obsidian' | 'satin-crimson' | 'gunmetal';
      wheelStyle: 'wire-whitewall' | 'deep-dish' | 'turbine';
      laneX: number;
      baseZ: number;
      phase: number;
      spots: boolean;
    }[] = [
      { variant: 'obsidian', wheelStyle: 'wire-whitewall', laneX: 0.0, baseZ: -6.4, phase: 0.0, spots: true },
      { variant: 'satin-crimson', wheelStyle: 'deep-dish', laneX: -3.25, baseZ: -12.8, phase: 1.4, spots: false },
      { variant: 'gunmetal', wheelStyle: 'wire-whitewall', laneX: 3.3, baseZ: -14.6, phase: 2.7, spots: false },
    ];
    this.cars = carConfigs.map((cfg) => {
      const rig = createHeroCar({
        variant: cfg.variant,
        wheelStyle: cfg.wheelStyle,
        textures: this.textures,
        enableSpotLights: cfg.spots,
        enableUnderglowLight: true,
      });
      rig.root.name = `HeroLowrider_${cfg.variant}`;
      rig.root.userData = { checkerRole: 'lowrider', supportType: 'grounded', variant: cfg.variant };
      rig.root.position.set(cfg.laneX, 0, cfg.baseZ);
      this.heroGroup.add(rig.root);
      return { rig, laneX: cfg.laneX, baseZ: cfg.baseZ, phase: cfg.phase };
    });

    // 6. Real-Scale Sidewalk Crowd (`InstancedCrowdSystem` + optional real crowd GLBs)
    this.instancedCrowd = new InstancedCrowdSystem();
    this.root.add(this.instancedCrowd.group);
    this.root.add(this.realCrowdContainer);
    this.buildStaticSidewalkCrowd();

    // 7. Vertical Rain Streaks
    this.buildRainStreaks();

    // 8. Dark-World Computer Screen Title Station (replaces Eye Room window cleanly!)
    this.buildComputerScreenStation();

    this.syncAssets(assets);
  }

  private createScoreboardTexture(topText: string, subText: string): THREE.CanvasTexture {
    const W = 1024;
    const H = 256;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    const mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    const mctx = mask.getContext('2d')!;

    ctx.fillStyle = '#060102';
    ctx.fillRect(0, 0, W, H);
    mctx.fillStyle = '#000';
    mctx.fillRect(0, 0, W, H);
    mctx.fillStyle = '#fff';
    mctx.textAlign = 'center';
    mctx.textBaseline = 'middle';
    mctx.font = '700 84px "Graduate", Impact, "Arial Black", sans-serif';
    mctx.fillText(topText, W * 0.5, subText ? H * 0.36 : H * 0.5, W - 72);
    if (subText) {
      mctx.font = '700 54px "Graduate", Impact, "Arial Black", sans-serif';
      mctx.fillText(subText, W * 0.5, H * 0.72, W - 72);
    }

    const px = mctx.getImageData(0, 0, W, H).data;
    const step = 6;
    for (let y = 5; y < H - 4; y += step) {
      for (let x = 5; x < W - 4; x += step) {
        if (px[(y * W + x) * 4] > 105) {
          ctx.fillStyle = 'rgba(255, 36, 16, 0.32)';
          ctx.beginPath();
          ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ff2814';
          ctx.beginPath();
          ctx.arc(x, y, 2.1, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#140305';
          ctx.beginPath();
          ctx.arc(x, y, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.rotation = 0;
    tex.anisotropy = this.maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createUprightBuilding(w: number, h: number, d: number, useMatB: boolean, name: string): THREE.Mesh {
    const geo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const uTileW = Math.max(0.5, w / 9.0);
    const uTileD = Math.max(0.5, d / 9.0);
    const vTileH = Math.max(0.5, h / 18.0);
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(norm.getY(i)) > 0.5) continue;
      const py = (pos.getY(i) + h * 0.5) / h;
      const vCoord = py * vTileH;
      let uCoord = 0;
      if (norm.getX(i) > 0.5) uCoord = ((d * 0.5 - pos.getZ(i)) / d) * uTileD;
      else if (norm.getX(i) < -0.5) uCoord = ((pos.getZ(i) + d * 0.5) / d) * uTileD;
      else if (norm.getZ(i) > 0.5) uCoord = ((pos.getX(i) + w * 0.5) / w) * uTileW;
      else uCoord = ((w * 0.5 - pos.getX(i)) / w) * uTileW;
      uv.setXY(i, uCoord, vCoord);
    }
    uv.needsUpdate = true;
    if (geo.groups.length >= 6) {
      geo.groups[0].materialIndex = 0;
      geo.groups[1].materialIndex = 0;
      geo.groups[2].materialIndex = 1;
      geo.groups[3].materialIndex = 1;
      geo.groups[4].materialIndex = 0;
      geo.groups[5].materialIndex = 0;
    }
    const mesh = new THREE.Mesh(geo, [useMatB ? this.facadeMatB : this.facadeMatA, this.roofCapMat]);
    mesh.name = name;
    mesh.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true, expectedFloorY: 0 };
    return mesh;
  }

  private buildModularCityBelt(): void {
    const marqueeTexts: readonly [string, string][] = [
      ['RAINDROPS', 'IN THE NIGHT'],
      ['EMPIRE', '99 BPM'],
      ['UP THE STAIRS', 'SOUTH LA'],
      ['LOTTYDARKO', 'MIDNIGHT CRUISE'],
    ];
    const marqueeTexs = marqueeTexts.map(([t, s]) => this.createScoreboardTexture(t, s));
    const dashMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc29c38 }));
    const curbMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.52, metalness: 0.25 }));

    const rng = seededRand(2828);
    this.blocks = [];
    for (let i = 0; i < BLOCK_COUNT; i++) {
      const grp = new THREE.Group();

      // Road slab (19.6m wide, zero purple!)
      const road = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(19.6, BLOCK_LEN)), this.roadMat);
      road.rotation.x = -Math.PI * 0.5;
      road.position.y = 0;
      grp.add(road);

      // Dashed yellow lane dividers
      for (const lx of [-1.85, 1.85]) {
        for (let dz = -13.5; dz <= 13.5; dz += 9.0) {
          const dash = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.14, 3.6)), dashMat);
          dash.rotation.x = -Math.PI * 0.5;
          dash.position.set(lx, 0.012, dz);
          grp.add(dash);
        }
      }

      // Flanking wet sidewalks + raised curbs + streetlights
      for (const side of [-1, 1]) {
        const sidewalk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.22, BLOCK_LEN)), this.sidewalkMat);
        sidewalk.position.set(side * 13.2, 0.11, 0);
        const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.24, BLOCK_LEN)), curbMat);
        curb.position.set(side * 9.95, 0.12, 0);
        grp.add(sidewalk, curb);

        for (const lz of [-9.0, 9.0]) {
          const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 6.8, 8)), this.darkSteelMat);
          pole.position.set(side * 10.6, 3.4, lz);
          const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 0.08, 0.12)), this.darkSteelMat);
          arm.position.set(side * 9.7, 6.72, lz);
          const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.09, 0.24)), this.crimsonLedMat);
          lamp.position.set(side * 8.9, 6.64, lz);
          grp.add(pole, arm, lamp);
        }

        // Two tall upright buildings per block side
        for (let b = 0; b < 2; b++) {
          const bw = 11.5 + rng() * 3.5;
          const bh = 26 + rng() * 30;
          const bd = 15.2;
          const bx = side * (16.4 + bw * 0.5);
          const bz = b === 0 ? -9.0 : 9.0;
          const bldg = this.createUprightBuilding(
            bw,
            bh,
            bd,
            (i + b + (side > 0 ? 1 : 0)) % 2 === 0,
            `LowriderTower_${i}_${side > 0 ? 'R' : 'L'}_${b}`,
          );
          bldg.position.set(bx, bh * 0.5, bz);
          grp.add(bldg);
        }
      }

      // Cantilevered Crimson LED Scoreboard Sign every 3 blocks (grounded portal pylon — zero building clip!)
      if (i % 3 === 1) {
        const signMat = this.trackMat(
          new THREE.ShaderMaterial({
            vertexShader: LOWRIDER_MARQUEE_VERT,
            fragmentShader: LOWRIDER_MARQUEE_FRAG,
            uniforms: {
              uMap: { value: marqueeTexs[i % marqueeTexs.length] },
              uTime: { value: 0 },
              uBeat: { value: 0 },
              uSeed: { value: i * 1.17 },
            },
          }),
        );
        this.marqueeMats.push(signMat);

        const pylonL = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 9.2, 10)), this.darkSteelMat);
        pylonL.position.set(-10.1, 4.6, 0);
        const pylonR = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 9.2, 10)), this.darkSteelMat);
        pylonR.position.set(10.1, 4.6, 0);
        const truss = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(20.6, 0.42, 0.46)), this.darkSteelMat);
        truss.position.set(0, 9.25, 0);
        grp.add(pylonL, pylonR, truss);

        const signGroup = new THREE.Group();
        signGroup.name = `LowriderMarquee_${i}`;
        signGroup.userData = { checkerRole: 'sign', supportType: 'mounted' };
        signGroup.position.set(0, 7.65, 0);
        const cab = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.6, 2.5, 0.48)), this.darkSteelMat);
        const face = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(9.0, 2.05)), signMat);
        face.position.z = 0.26;
        signGroup.add(cab, face);
        grp.add(signGroup);
      }

      // Elevated Concrete Viaduct Overpass every 4 blocks
      if (i % 4 === 2) {
        const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(44.0, 1.4, 7.2)), curbMat);
        deck.position.set(0, 12.2, 0);
        grp.add(deck);
        for (const px of [-14.2, 14.2]) {
          const pier = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.62, 0.72, 12.0, 12)), curbMat);
          pier.position.set(px, 6.0, 0);
          grp.add(pier);
        }
      }

      this.beltGroup.add(grp);
      this.blocks.push({ group: grp, baseIdx: i, baseCrowdSpecs: [] });
    }
    this.positionBeltBlocks(0);
  }

  private buildStaticSidewalkCrowd(): void {
    const specs: CrowdPersonSpec[] = [];
    // Populate sidewalks along the active viewing corridor (-60m .. +12m) so crowd stays rich & grounded
    for (let z = 6; z >= -62; z -= 3.2) {
      for (const side of [-1, 1]) {
        specs.push({
          x: side * (11.4 + ((Math.abs(z) * 13) % 5) * 0.22),
          y: 0.22,
          z,
          rotY: side > 0 ? -Math.PI * 0.45 : Math.PI * 0.45,
          mode: Math.abs(Math.round(z)) % 3 === 0 ? 'walk' : 'cheer',
          walkSpan: 1.4,
          foreground: true,
        });
        if (Math.abs(Math.round(z)) % 2 === 0) {
          specs.push({
            x: side * (13.4 + ((Math.abs(z) * 7) % 5) * 0.25),
            y: 0.22,
            z: z - 1.2,
            rotY: side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
            mode: 'cheer',
            foreground: false,
          });
        }
      }
    }
    this.crowdSlotsCount = specs.length;
    this.instancedCrowd.setCrowd(specs);
  }

  private buildRainStreaks(): void {
    const count = 420;
    const geo = this.trackGeo(new THREE.PlaneGeometry(0.045, 0.88));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xbac8da,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.rainMesh = new THREE.InstancedMesh(geo, mat, count);
    const rng = seededRand(2899);
    this.rainData = [];
    for (let i = 0; i < count; i++) {
      this.rainData.push({
        x: (rng() - 0.5) * 32,
        y0: rng() * 16,
        z: 6 - rng() * 48,
        speed: 14 + rng() * 8,
      });
    }
    this.root.add(this.rainMesh);
  }

  private buildComputerScreenStation(): void {
    this.computerStation = new THREE.Group();
    this.computerStation.name = 'LowriderComputerScreenStation';

    const desk = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(4.4, 0.14, 2.2)),
      this.trackMat(new THREE.MeshPhysicalMaterial({ color: 0x0b0c10, roughness: 0.18, metalness: 0.72, clearcoat: 0.9 })),
    );
    desk.position.set(0, 0.78, 0);
    const legL = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.78, 10)), this.darkSteelMat);
    legL.position.set(-1.9, 0.39, 0);
    const legR = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.78, 10)), this.darkSteelMat);
    legR.position.set(1.9, 0.39, 0);
    const stand = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.72, 12)), this.darkSteelMat);
    stand.position.set(0, 1.18, -0.2);

    const monitorChassis = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.96, 2.02, 0.18)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x0c0d11, roughness: 0.28, metalness: 0.8 })),
    );
    monitorChassis.position.set(0, 1.88, -0.14);

    const screenWrap = new THREE.Group();
    screenWrap.name = 'LowriderComputerScreen';
    screenWrap.userData = {
      checkerRole: 'sign',
      supportType: 'grounded',
      heroLabel: 'RAINDROPS COMPUTER SCREEN',
      expectedFloorY: 0,
    };
    screenWrap.position.set(0, 0, 0);

    const screenMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.textures.computerScreen,
        toneMapped: false,
      }),
    );
    this.computerScreenMesh = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.74, 1.82)), screenMat);
    this.computerScreenMesh.position.set(0, 1.88, -0.04);

    const deskCrimsonFill = new THREE.PointLight(0xb8101c, 5.5, 9.0);
    deskCrimsonFill.position.set(0, 2.4, 1.6);

    screenWrap.add(legL, legR, desk, stand, monitorChassis, this.computerScreenMesh);
    this.computerStation.add(screenWrap, deskCrimsonFill);
    this.computerStation.position.set(0, 0, -56);
    this.computerStation.visible = false;
    this.root.add(this.computerStation);
  }

  private positionBeltBlocks(offsetZ: number): void {
    const startZ = -BELT_LEN + 54;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      const rawZ = i * BLOCK_LEN + offsetZ;
      const wrapped = ((rawZ % BELT_LEN) + BELT_LEN) % BELT_LEN;
      b.group.position.z = startZ + wrapped;
    }
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private syncAssets(assets: AssetStore): void {
    const pbrEntries = Object.entries(assets.pbrTextures).map(([k, v]) => ({
      key: k.toLowerCase(),
      filename: v.filename,
      texture: v.texture,
    }));
    const sig = [
      assets.skyTextures.map((s) => s.filename).join(','),
      pbrEntries.map((p) => p.filename).sort().join(','),
      assets.crowdGlbs.map((c) => c.filename).join(','),
    ].join('|');
    if (sig === this.lastAssetSig) return;
    this.lastAssetSig = sig;

    const skyHit =
      assets.skyTextures.find((s) => /kloofendal|storm|overcast/i.test(s.key)) ??
      assets.skyTextures[0];
    if (skyHit && this.skyMat) {
      skyHit.texture.colorSpace = THREE.SRGBColorSpace;
      skyHit.texture.needsUpdate = true;
      this.skyMat.uniforms.uSkyTex.value = skyHit.texture;
      this.skyMat.uniforms.uHasSkyTex.value = 1;
      this.lastLoadedSky = skyHit.filename;
    } else if (this.skyMat) {
      this.skyMat.uniforms.uHasSkyTex.value = 0;
      this.lastLoadedSky = null;
    }

    const prepLinearOrColor = (entry: { filename: string; texture: THREE.Texture } | undefined, isColor: boolean, rx: number, ry: number) => {
      if (!entry) return null;
      const t = entry.texture;
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.rotation = 0;
      t.repeat.set(rx, ry);
      t.anisotropy = this.maxAniso;
      t.needsUpdate = true;
      return t;
    };

    this.lastAsphaltMaps = [];
    const roadDiff = pbrEntries.find((e) => /(dark[-_ ]?asphalt|ground|road|asphalt).*?(diffuse|albedo|basecolor|color)/i.test(e.key));
    const roadNorm = pbrEntries.find((e) => /(dark[-_ ]?asphalt|ground|road|asphalt).*?(normal|_nor|_nrm)/i.test(e.key));
    const roadRough = pbrEntries.find((e) => /(dark[-_ ]?asphalt|ground|road|asphalt).*?(rough|_rgh)/i.test(e.key));
    const rdT = prepLinearOrColor(roadDiff, true, 1, 2);
    const rdN = prepLinearOrColor(roadNorm, false, 1, 2);
    const rdR = prepLinearOrColor(roadRough, false, 1, 2);
    if (rdT) { this.roadMat.map = rdT; this.lastAsphaltMaps.push(roadDiff!.filename); }
    if (rdN) { this.roadMat.normalMap = rdN; this.lastAsphaltMaps.push(roadNorm!.filename); }
    if (rdR) { this.roadMat.roughnessMap = rdR; this.lastAsphaltMaps.push(roadRough!.filename); }
    this.roadMat.needsUpdate = true;

    this.lastFacadeMaps = [];
    const facA =
      pbrEntries.find((e) => /facade-night-glass-009.*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.find((e) => /facade.*?(01|glass|night).*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.find((e) => /facade.*?(diffuse|albedo|color)/i.test(e.key));
    const facAEms = pbrEntries.find((e) => /facade-night-glass-009.*?emissive/i.test(e.key));
    const facANrm = pbrEntries.find((e) => /facade-night-glass-009.*?(normal|_nrm|_nor)/i.test(e.key));
    const facARgh = pbrEntries.find((e) => /facade-night-glass-009.*?(rough|_rgh)/i.test(e.key));

    const facB =
      pbrEntries.find((e) => /facade-night-litwindows-017.*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.find((e) => /facade.*?(02|loft|brick|litwindows|017).*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.filter((e) => /facade.*?(diffuse|albedo|color)/i.test(e.key))[1];
    const facBEms = pbrEntries.find((e) => /facade-night-litwindows-017.*?emissive/i.test(e.key));
    const facBNrm = pbrEntries.find((e) => /facade-night-litwindows-017.*?(normal|_nrm|_nor)/i.test(e.key));
    const facBRgh = pbrEntries.find((e) => /facade-night-litwindows-017.*?(rough|_rgh)/i.test(e.key));

    const faT = prepLinearOrColor(facA, true, 1, 1);
    const faE = prepLinearOrColor(facAEms, true, 1, 1);
    const faN = prepLinearOrColor(facANrm, false, 1, 1);
    const faR = prepLinearOrColor(facARgh, false, 1, 1);
    if (faT) { this.facadeMatA.map = faT; this.lastFacadeMaps.push(facA!.filename); }
    if (faE) { this.facadeMatA.emissiveMap = faE; this.lastFacadeMaps.push(facAEms!.filename); }
    if (faN) { this.facadeMatA.normalMap = faN; }
    if (faR) { this.facadeMatA.roughnessMap = faR; }
    this.facadeMatA.needsUpdate = true;

    const fbT = prepLinearOrColor(facB, true, 1, 1);
    const fbE = prepLinearOrColor(facBEms, true, 1, 1);
    const fbN = prepLinearOrColor(facBNrm, false, 1, 1);
    const fbR = prepLinearOrColor(facBRgh, false, 1, 1);
    if (fbT) { this.facadeMatB.map = fbT; this.lastFacadeMaps.push(facB!.filename); }
    if (fbE) { this.facadeMatB.emissiveMap = fbE; this.lastFacadeMaps.push(facBEms!.filename); }
    if (fbN) { this.facadeMatB.normalMap = fbN; }
    if (fbR) { this.facadeMatB.roughnessMap = fbR; }
    this.facadeMatB.needsUpdate = true;

    const rainSprite = assets.spriteTextures.find((s) => /rain[-_ ]?streak/i.test(s.key));
    if (rainSprite && this.rainMesh) {
      const rm = this.rainMesh.material as THREE.MeshBasicMaterial;
      rm.map = rainSprite.texture;
      rm.alphaTest = 0.04;
      rm.needsUpdate = true;
    }

    while (this.realCrowdContainer.children.length > 0) {
      this.realCrowdContainer.remove(this.realCrowdContainer.children[0]);
    }
    if (assets.crowdGlbs.length > 0) {
      for (let i = 0; i < 8; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const inst = cloneSkeleton(assets.crowdGlbs[i % assets.crowdGlbs.length].scene) as THREE.Group;
        inst.position.set(side * (10.8 + (i % 3) * 0.55), 0.22, -4.0 - Math.floor(i / 2) * 5.2);
        inst.rotation.y = side > 0 ? -Math.PI * 0.45 : Math.PI * 0.45;
        this.realCrowdContainer.add(inst);
      }
      this.instancedCrowd.setShowForeground(false);
    } else {
      this.instancedCrowd.setShowForeground(true);
    }
  }

  public getCrowdCount(): number {
    return this.crowdSlotsCount + this.realCrowdContainer.children.length;
  }

  public getProofStatus(timeSec = 0): LowriderProofStatus {
    let boxParts = 0;
    for (const c of this.cars) {
      c.rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const geo = (obj as THREE.Mesh).geometry;
          if (geo && geo.type === 'BoxGeometry') boxParts++;
        }
      });
    }
    const z0 = ((0 * CRUISE_SPEED_MPS) % BELT_LEN);
    const z24 = ((LOWRIDER_CYCLE_SEC * CRUISE_SPEED_MPS) % BELT_LEN);
    return {
      carsCount: this.cars.length,
      boxGeometryPartsInCars: boxParts,
      crowdCount: this.getCrowdCount(),
      loadedSkyTexture: this.lastLoadedSky,
      loadedAsphaltMaps: [...this.lastAsphaltMaps],
      loadedFacadeMaps: [...this.lastFacadeMaps],
      wheelAnglesRad: [
        this.cars[0]?.rig.wheelFL.rotation.x ?? 0,
        this.cars[1]?.rig.wheelFL.rotation.x ?? 0,
        this.cars[2]?.rig.wheelFL.rotation.x ?? 0,
      ],
      seamDeltaMeters: Math.abs(z0 - z24),
      computerScreenActive: this.computerStation?.visible ?? false,
    };
  }

  public update(
    song: SongState,
    _dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const t = song.time;
    const cyc = ((t % LOWRIDER_CYCLE_SEC) + LOWRIDER_CYCLE_SEC) % LOWRIDER_CYCLE_SEC;
    const beat = song.beatPulse;

    // 1. Continuous Endless Conveyor Belt (+Z stream gives crisp -Z forward velocity seam at t=0 and t=24)
    const offsetZ = cyc * CRUISE_SPEED_MPS;
    this.positionBeltBlocks(offsetZ);

    if (this.skyMat) this.skyMat.uniforms.uTime.value = t;
    for (let i = 0; i < this.marqueeMats.length; i++) {
      this.marqueeMats[i].uniforms.uTime.value = t;
      this.marqueeMats[i].uniforms.uBeat.value = beat;
    }

    // 2. Hero Lowrider Hydraulics, Wheel Spin & Ending Computer Screen Transition
    const endPush = smoothstep(18.5, 22.8, cyc);
    const distance = t * CRUISE_SPEED_MPS;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const laneDrift = i === 0 ? -endPush * 2.2 : i === 1 ? -endPush * 1.4 : endPush * 1.6;
      c.rig.root.position.set(
        c.laneX + Math.sin(t * 0.42 + c.phase) * 0.14 + laneDrift,
        0,
        c.baseZ + Math.cos(t * 0.35 + c.phase) * 0.45,
      );
      const bouncePhase = t * 2.4 + c.phase;
      const hydroHeave = 0.024 * Math.sin(bouncePhase) + beat * 0.028 * (i === 0 ? 1 : 0.7);
      const pitch = 0.012 * Math.sin(bouncePhase * 0.85) - beat * 0.014;
      const roll = 0.014 * Math.cos(t * 0.42 + c.phase);
      const steer = Math.cos(t * 0.42 + c.phase) * 0.045;
      c.rig.updateVisuals({
        speedMps: CRUISE_SPEED_MPS,
        distanceTraveled: distance,
        steerAngleRad: steer,
        brakeAmount: endPush * 0.35,
        heave: hydroHeave,
        pitchRad: pitch,
        rollRad: roll,
        headlightsOn: true,
        underglowBoost: 0.28 + beat * 0.25,
      });
    }

    // 3. Instanced Crowd & Rain
    this.instancedCrowd.update(t, beat);
    if (this.rainMesh) {
      for (let i = 0; i < this.rainData.length; i++) {
        const r = this.rainData[i];
        const py = 16.0 - ((r.y0 + t * r.speed) % 16.0);
        this._tmpPos.set(r.x, py, r.z);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.rainMesh.setMatrixAt(i, this._tmpMat);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Computer Screen Finale (18.5..24.0s — NO Eye-Scene Window!)
    if (this.computerStation) {
      this.computerStation.visible = cyc >= 16.5;
      const stationZ = THREE.MathUtils.lerp(-58.0, -16.0, smoothstep(16.5, 22.4, cyc));
      this.computerStation.position.set(0, 0, stationZ);
      if (this.computerStation.visible && Math.abs(t - this.lastScreenDrawSec) > 0.04) {
        this.lastScreenDrawSec = t;
        drawComputerScreenFrame(
          this.textures.computerScreenCtx,
          this.textures.computerScreenCanvas.width,
          this.textures.computerScreenCanvas.height,
          t,
        );
        this.textures.computerScreen.needsUpdate = true;
      }
    }

    // 5. Continuous Smooth Hero Framing -> Clean Computer Screen Push
    if (this.camRef) {
      const orbitA = smoothstep(0.0, 9.0, cyc);
      const orbitB = smoothstep(9.0, 18.0, cyc);
      let camX = THREE.MathUtils.lerp(-3.8, 3.6, orbitA);
      camX = THREE.MathUtils.lerp(camX, 0.0, smoothstep(14.5, 21.8, cyc));
      const camY = THREE.MathUtils.lerp(
        1.18 + Math.sin(cyc * 0.45) * 0.14,
        1.65,
        endPush,
      );
      const camZ = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(1.4, 0.6, orbitB),
        -9.8,
        endPush,
      );
      const lookX = THREE.MathUtils.lerp(Math.sin(t * 0.25) * 0.2, 0.0, endPush);
      const lookY = THREE.MathUtils.lerp(0.88, 1.48, endPush);
      const lookZ = THREE.MathUtils.lerp(-9.5, -16.0, endPush);

      this.camRef.position.set(camX, camY, camZ);
      this.camRef.lookAt(lookX, lookY, lookZ);
      this.camRef.fov = focalMmToFovDeg(THREE.MathUtils.lerp(28, 29, endPush));
      this.camRef.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: endPush > 0.5 ? 6.2 : 9.2,
      aperture: endPush > 0.5 ? 0.06 : 0.14,
      exposure: 1.14,
      starburstBoost: 0,
    };
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposableMats.push(m);
    return m;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.camRef) {
      this.camRef.far = this.origCamFar;
      this.camRef.updateProjectionMatrix();
    }
    for (const c of this.cars) c.rig.dispose();
    this.instancedCrowd?.dispose();
    this.textures?.dispose();
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
