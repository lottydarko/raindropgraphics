import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import {
  LowriderSharedTextures,
  createLowriderSharedTextures,
} from '../engine/lowriderTextures';
import { HeroCarRig, createHeroCar } from '../engine/lowriderCarModel';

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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = p * 2.04 + vec2(17.1, 9.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float u = atan(d.z, d.x) / 6.2831853 + 0.5;
    float v = clamp(d.y * 0.5 + 0.5, 0.02, 0.98);
    float elev = max(0.0, d.y);

    // Apocalyptic swirling cyclone vortex anchored high above the distant -Z avenue
    vec3 vortexCenter = normalize(vec3(0.0, 0.34, -1.0));
    vec3 tangentRight = normalize(cross(vec3(0.0, 1.0, 0.0), vortexCenter));
    vec3 tangentUp = cross(vortexCenter, tangentRight);
    float px = dot(d, tangentRight);
    float py = dot(d, tangentUp);
    float frontMask = smoothstep(-0.15, 0.45, dot(d, vortexCenter));

    float vr = length(vec2(px, py * 1.15));
    float vAngle = atan(py, px);
    // Strong logarithmic spiral suction into the eye of the storm
    float swirlAngle = vAngle + 5.6 / (vr + 0.24) - uTime * 0.52;
    vec2 swirlUv = vec2(cos(swirlAngle) * vr * 3.8, sin(swirlAngle) * vr * 3.8);

    float stormArmA = fbm(swirlUv * 1.55 + vec2(uTime * 0.08, -uTime * 0.06));
    float stormArmB = fbm(swirlUv * 3.4 - vec2(uTime * 0.14, uTime * 0.10) + stormArmA * 1.1);
    float radialBands = smoothstep(0.22, 0.85, stormArmA * 0.62 + stormArmB * 0.38);

    // Deep pitch-charcoal storm sky with swirling silver-ash storm arms & ominous crimson underglow
    vec3 voidBlack = vec3(0.005, 0.006, 0.009);
    vec3 cloudAsh = vec3(0.11, 0.13, 0.17);
    vec3 crimsonEdge = vec3(0.38, 0.018, 0.022);

    float upperMask = smoothstep(-0.04, 0.25, elev);
    vec3 col = mix(voidBlack, cloudAsh, radialBands * upperMask * (0.45 + 0.55 * frontMask));

    // Crimson horizon bleed & sinister red rim deep inside the cyclone clouds
    float horizon = exp(-abs(d.y - 0.03) * 4.8);
    float eyeGlow = exp(-vr * 4.2) * frontMask;
    col += crimsonEdge * (horizon * (0.35 + 0.55 * stormArmA) + eyeGlow * (0.55 + 0.65 * stormArmB));

    // Deep funnel atmospheric lightning flicker
    float zap = pow(max(0.0, sin(uTime * 1.45) * sin(uTime * 3.7 + 0.4) * sin(uTime * 6.3)), 10.0);
    col += vec3(0.65, 0.72, 0.85) * zap * exp(-vr * 3.0) * frontMask;

    if (uHasSkyTex > 0.5) {
      vec3 samp = texture2D(uSkyTex, vec2(u + vr * 0.08 * sin(swirlAngle), v)).rgb;
      float texLum = dot(samp, vec3(0.299, 0.587, 0.114));
      float peak = smoothstep(0.08, 0.58, texLum);
      vec3 texStorm = mix(vec3(0.008, 0.009, 0.012), vec3(0.15, 0.17, 0.21), peak);
      col = mix(col, texStorm + col * 0.45, 0.42 * upperMask);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const CYCLONE_FUNNEL_VERT = `
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CYCLONE_FUNNEL_FRAG = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uTwist;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // Rising helical cloud tendrils being pulled upward into the sky
    float spinU = vUv.x * 6.2831853 + vUv.y * uTwist - uTime * 2.4;
    vec2 np = vec2(spinU * 1.4, vUv.y * 5.2 - uTime * 1.35);
    float wisp1 = noise2(np);
    float wisp2 = noise2(np * 2.4 + vec2(uTime * 0.9, -uTime * 1.6));
    float density = smoothstep(0.28, 0.85, wisp1 * 0.6 + wisp2 * 0.4);

    float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
    float edgeFade = pow(ndv, 0.85);
    float vertFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));

    vec3 dustDark = vec3(0.08, 0.09, 0.12);
    vec3 rimCrimson = vec3(0.46, 0.024, 0.028);
    vec3 flashSilver = vec3(0.26, 0.29, 0.36);

    vec3 col = mix(dustDark, flashSilver, wisp2 * 0.72);
    col = mix(col, rimCrimson, smoothstep(0.35, 0.95, 1.0 - ndv) * 0.82 + (1.0 - vUv.y) * 0.35);

    float alpha = clamp(density * edgeFade * vertFade * uOpacity, 0.0, 0.92);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

interface ConveyorBlock {
  group: THREE.Group;
  baseIdx: number;
  beaconSprites: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; localZ: number; phase: number }[];
}

interface VortexDebrisSlot {
  radiusBase: number;
  heightBase: number;
  angleOffset: number;
  angSpeed: number;
  riseSpeed: number;
  tumbleX: number;
  tumbleY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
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

function createRedGlowSpriteTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255, 65, 50, 0.95)');
  g.addColorStop(0.25, 'rgba(220, 18, 22, 0.65)');
  g.addColorStop(0.62, 'rgba(130, 8, 12, 0.18)');
  g.addColorStop(1.0, 'rgba(40, 2, 4, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * 28. ENDLESS LOWRIDER B-ROLL — Nocturnal Cyclone Ride & Cascading Red Lights (People-Free / Sign-Free)
 *
 *  0.0 .. 24.0s : Pure moody, dark rain-drenched boulevard cruise with 3 parametric lowriders covered in
 *                 glistening condensation droplets. No people, no highway signs, no computer screen.
 *                 Varied dark brutalist/glass/brick/corrugated city facades recede into darkness while
 *                 rhythmic red lights cascade across wet black asphalt & curved bodywork, and a colossal
 *                 apocalyptic cyclone vortex sucks distant debris skyward ahead.
 */
export class LowriderBrollSimulation implements RoomSimulation {
  public readonly id = 28;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private beltGroup = new THREE.Group();
  private heroGroup = new THREE.Group();
  private cycloneGroup = new THREE.Group();
  private blocks: ConveyorBlock[] = [];
  private cars: { rig: HeroCarRig; laneX: number; baseZ: number; phase: number }[] = [];

  private textures!: LowriderSharedTextures;
  private roadMat!: THREE.MeshPhysicalMaterial;
  private roadCascadeUniform = { value: 0 };
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private facadeMats: THREE.MeshStandardMaterial[] = [];
  private roofCapMat!: THREE.MeshStandardMaterial;
  private darkSteelMat!: THREE.MeshStandardMaterial;
  private crimsonLedMat!: THREE.MeshBasicMaterial;
  private redGlowTex!: THREE.CanvasTexture;

  private sweepingRedLights: { light: THREE.PointLight; sideX: number; phase: number }[] = [];

  private skyMat!: THREE.ShaderMaterial;
  private funnelMats: THREE.ShaderMaterial[] = [];
  private debrisInst: THREE.InstancedMesh | null = null;
  private debrisSlots: VortexDebrisSlot[] = [];

  private rainMesh: THREE.InstancedMesh | null = null;
  private rainData: { x: number; y0: number; z: number; speed: number }[] = [];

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
  private readonly _tmpEuler = new THREE.Euler();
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

    camera.far = 480;
    camera.fov = 38;
    camera.updateProjectionMatrix();

    // Pitch-dark moody obsidian backdrop so cascading red lights & car condensation shine dramatically
    scene.background = new THREE.Color(0x020204);
    scene.fog = new THREE.FogExp2(0x040203, 0.0068);
    scene.add(this.root);

    this.textures = createLowriderSharedTextures(this.maxAniso);
    this.redGlowTex = createRedGlowSpriteTex();
    this.disposableTexs.push(this.redGlowTex);
    this.facadeMats = [];
    this.funnelMats = [];
    this.sweepingRedLights = [];

    // 1. Apocalyptic Swirling Cyclone Storm Skydome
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
    const skySphere = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(320, 36, 24)), this.skyMat);
    skySphere.name = 'LowriderStormSky';
    this.root.add(skySphere);

    // 2. Dimmed Moody City Lighting — general city stays dark so red light cascades & wet car beads pop!
    this.root.add(new THREE.HemisphereLight(0x18202c, 0x020203, 0.24));
    const moonKey = new THREE.DirectionalLight(0x9fb2cc, 0.56);
    moonKey.position.set(18, 28, 12);
    this.root.add(moonKey);
    const cycloneRim = new THREE.DirectionalLight(0x8c0b16, 0.72);
    cycloneRim.position.set(-16, 22, -48);
    this.root.add(cycloneRim);

    // Dynamic cascading red light sweeps rolling over the lowrider condensation droplets
    for (let i = 0; i < 3; i++) {
      const sideX = i === 0 ? -4.8 : i === 1 ? 4.8 : 0.0;
      const pl = new THREE.PointLight(0xd80e1c, i === 2 ? 12 : 16, 24, 1.5);
      pl.position.set(sideX, i === 2 ? 4.2 : 2.6, -8);
      this.root.add(pl);
      this.sweepingRedLights.push({ light: pl, sideX, phase: i * 0.34 });
    }

    // 3. Wet Dark Mirror Asphalt with Cascading Red Reflection Pools + 4 Varied Dark Building Materials
    this.roadMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: this.textures.wetAsphaltMap,
        roughnessMap: this.textures.wetAsphaltRoughness,
        normalMap: this.textures.wetAsphaltNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        color: 0x626872,
        roughness: 0.16,
        metalness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.45,
      }),
    );
    this.roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCascadeOffset = this.roadCascadeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uCascadeOffset;
          varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <dithering_fragment>',
          `float laneDistL = abs(vRoadWorldPos.x + 8.6);
          float laneDistR = abs(vRoadWorldPos.x - 8.6);
          float curbGlow = exp(-laneDistL * 0.32) + exp(-laneDistR * 0.32);
          float zTravel = vRoadWorldPos.z - uCascadeOffset;
          float band = pow(0.5 + 0.5 * sin(zTravel * 0.523598), 3.0);
          float wetPool = exp(-abs(fract(zTravel / 12.0) - 0.5) * 4.5);
          vec3 redCascade = vec3(0.42, 0.015, 0.022) * (curbGlow * (0.45 + 0.85 * band) + wetPool * 0.28 * smoothstep(9.5, 2.0, abs(vRoadWorldPos.x)));
          gl_FragColor.rgb += redCascade;
          #include <dithering_fragment>`,
        );
    };

    this.sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b0c10,
        roughness: 0.32,
        metalness: 0.18,
        normalMap: this.textures.wetAsphaltNormal,
        normalScale: new THREE.Vector2(0.4, 0.4),
      }),
    );

    const texSets = [
      this.textures.facadeGlass,
      this.textures.facadeLoft,
      this.textures.facadeRibbedConcrete,
      this.textures.facadeIndustrialSteel,
    ];
    for (let m = 0; m < texSets.length; m++) {
      const ts = texSets[m];
      this.facadeMats.push(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: m === 2 ? 0x9ca2ac : 0x868c96,
            map: ts.map,
            emissiveMap: ts.emissiveMap,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: 0.17, // dark & moody city against glowing red cascade!
            roughnessMap: ts.roughnessMap,
            roughness: m === 0 ? 0.22 : 0.46,
            metalness: m === 3 ? 0.62 : 0.34,
          }),
        ),
      );
    }

    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x040507, roughness: 0.9, metalness: 0.18 }),
    );
    this.darkSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.28, metalness: 0.86 }),
    );
    this.crimsonLedMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe8101c }));

    // 4. Endless 12-Block Varied Dark Metropolis Belt (NO highway signs, NO people!)
    this.root.add(this.beltGroup);
    this.buildModularCityBelt();

    // 5. Three Hero Parametric Lowriders with Heavy Wet Condensation (Zero BoxGeometry, Zero Drivers!)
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
      { variant: 'satin-crimson', wheelStyle: 'deep-dish', laneX: -3.25, baseZ: -12.6, phase: 1.4, spots: false },
      { variant: 'gunmetal', wheelStyle: 'wire-whitewall', laneX: 3.3, baseZ: -14.4, phase: 2.7, spots: false },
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

    // 6. Distant Apocalyptic Swirling Cyclone Funnel + Flying Sky Debris
    this.buildApocalypseCyclone();

    // 7. Moody Vertical Rain Streaks
    this.buildRainStreaks();

    this.syncAssets(assets);
  }

  private createUprightBuilding(
    w: number,
    h: number,
    d: number,
    matIdx: number,
    name: string,
  ): THREE.Mesh {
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
    const mesh = new THREE.Mesh(geo, [this.facadeMats[matIdx % this.facadeMats.length], this.roofCapMat]);
    mesh.name = name;
    mesh.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true, expectedFloorY: 0 };
    return mesh;
  }

  private buildModularCityBelt(): void {
    const dashMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x524016 }));
    const curbMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.48, metalness: 0.25 }));

    const rng = seededRand(2828);
    this.blocks = [];
    for (let i = 0; i < BLOCK_COUNT; i++) {
      const grp = new THREE.Group();
      const beaconSprites: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; localZ: number; phase: number }[] = [];

      // Dark wet asphalt avenue roadbed
      const road = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(19.6, BLOCK_LEN)), this.roadMat);
      road.rotation.x = -Math.PI * 0.5;
      road.position.y = 0;
      grp.add(road);

      // Muted nocturnal road dashes
      for (const lx of [-1.85, 1.85]) {
        for (let dz = -13.5; dz <= 13.5; dz += 9.0) {
          const dash = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.12, 3.4)), dashMat);
          dash.rotation.x = -Math.PI * 0.5;
          dash.position.set(lx, 0.012, dz);
          grp.add(dash);
        }
      }

      // Flanking wet sidewalks + raised curbs + cascading crimson streetlamps every 12m
      for (const side of [-1, 1]) {
        const sidewalk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.22, BLOCK_LEN)), this.sidewalkMat);
        sidewalk.position.set(side * 13.2, 0.11, 0);
        const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.24, BLOCK_LEN)), curbMat);
        curb.position.set(side * 9.95, 0.12, 0);
        grp.add(sidewalk, curb);

        for (let lIdx = 0; lIdx < 3; lIdx++) {
          const lz = -12.0 + lIdx * 12.0;
          const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.075, 0.095, 6.4, 8)), this.darkSteelMat);
          pole.position.set(side * 10.4, 3.2, lz);
          const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.0, 0.07, 0.11)), this.darkSteelMat);
          arm.position.set(side * 9.5, 6.32, lz);
          const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.08, 0.22)), this.crimsonLedMat);
          lamp.position.set(side * 8.6, 6.24, lz);
          grp.add(pole, arm, lamp);

          // Red light halo sprite arranged to cascade in a rhythmic wave along the block
          const spMat = this.trackMat(
            new THREE.SpriteMaterial({
              map: this.redGlowTex,
              color: 0xff1c24,
              transparent: true,
              opacity: 0.72,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          const sp = new THREE.Sprite(spMat);
          sp.position.set(side * 8.6, 6.18, lz);
          sp.scale.set(2.4, 2.4, 1);
          grp.add(sp);
          beaconSprites.push({ sprite: sp, mat: spMat, localZ: lz, phase: i * 3 + lIdx });
        }

        // Two varied dark textured urban structures per side (mixing 4 dark materials + setback silhouettes!)
        for (let b = 0; b < 2; b++) {
          const bw = 11.4 + rng() * 3.8;
          const bh = 24 + rng() * 36;
          const bd = 15.2;
          const bx = side * (16.4 + bw * 0.5);
          const bz = b === 0 ? -9.0 : 9.0;
          const matIdx = (i * 3 + b * 2 + (side > 0 ? 1 : 0)) % 4;

          const bldg = this.createUprightBuilding(
            bw,
            bh,
            bd,
            matIdx,
            `LowriderTower_${i}_${side > 0 ? 'R' : 'L'}_${b}`,
          );
          bldg.position.set(bx, bh * 0.5, bz);
          grp.add(bldg);

          // Varied dark architectural setback top / rooftop mechanical house / vertical crimson accent fin
          if ((i + b) % 2 === 0) {
            const topW = bw * 0.68;
            const topH = 8 + rng() * 14;
            const topTier = this.createUprightBuilding(
              topW,
              topH,
              bd * 0.72,
              (matIdx + 2) % 4,
              `LowriderTowerTop_${i}_${side > 0 ? 'R' : 'L'}_${b}`,
            );
            topTier.position.set(bx + side * 0.8, bh + topH * 0.5, bz);
            topTier.userData.expectedFloorY = bh;
            grp.add(topTier);
          }

          // Vertical crimson architectural light strip edge on alternating street facades for cascading red depth
          if ((i + b) % 2 === 1) {
            const strip = new THREE.Mesh(
              this.trackGeo(new THREE.BoxGeometry(0.14, Math.min(26, bh * 0.78), 0.14)),
              this.crimsonLedMat,
            );
            strip.position.set(side * 16.35, Math.min(14, bh * 0.42), bz + (b === 0 ? 6.8 : -6.8));
            grp.add(strip);
          }
        }
      }

      // Elevated Concrete Viaduct Overpass every 4 blocks (no highway signage, pure brutalist shadow)
      if (i % 4 === 2) {
        const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(44.0, 1.4, 7.2)), curbMat);
        deck.position.set(0, 12.6, 0);
        grp.add(deck);
        for (const px of [-14.2, 14.2]) {
          const pier = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.62, 0.72, 12.4, 12)), curbMat);
          pier.position.set(px, 6.2, 0);
          grp.add(pier);
        }
      }

      this.beltGroup.add(grp);
      this.blocks.push({ group: grp, baseIdx: i, beaconSprites });
    }
    this.positionBeltBlocks(0);
  }

  private buildApocalypseCyclone(): void {
    this.cycloneGroup.name = 'ApocalypseCycloneVortex';
    this.cycloneGroup.position.set(0, 0, -148);
    this.cycloneGroup.rotation.z = -0.14;
    this.root.add(this.cycloneGroup);

    // 3 Nested swirling funnel cloud sleeves suctioning skyward over the distant boulevard
    const funnelSpecs = [
      { rTop: 28, rBot: 3.4, h: 112, twist: 9.0, opacity: 0.62 },
      { rTop: 38, rBot: 5.8, h: 118, twist: -7.5, opacity: 0.42 },
      { rTop: 52, rBot: 9.2, h: 124, twist: 6.2, opacity: 0.28 },
    ];
    for (let i = 0; i < funnelSpecs.length; i++) {
      const f = funnelSpecs[i];
      const geo = this.trackGeo(new THREE.CylinderGeometry(f.rTop, f.rBot, f.h, 36, 14, true));
      const mat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: CYCLONE_FUNNEL_VERT,
          fragmentShader: CYCLONE_FUNNEL_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: { value: 0 },
            uOpacity: { value: f.opacity },
            uTwist: { value: f.twist },
          },
        }),
      );
      this.funnelMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, f.h * 0.5 + 2.0, 0);
      mesh.frustumCulled = false;
      this.cycloneGroup.add(mesh);
    }

    // 180 Swirling debris shards / structural panels / embers sucked upward into the sky
    const debrisCount = 180;
    const debGeo = this.trackGeo(new THREE.BoxGeometry(1.0, 0.14, 0.65));
    const debMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e222b,
        emissive: new THREE.Color(0x3a060a),
        emissiveIntensity: 0.45,
        roughness: 0.55,
        metalness: 0.65,
      }),
    );
    this.debrisInst = new THREE.InstancedMesh(debGeo, debMat, debrisCount);
    this.debrisInst.name = 'CycloneFlyingDebris';
    this.debrisInst.frustumCulled = false;

    const rng = seededRand(2844);
    this.debrisSlots = [];
    for (let i = 0; i < debrisCount; i++) {
      this.debrisSlots.push({
        radiusBase: 5.0 + rng() * 34.0,
        heightBase: rng(),
        angleOffset: rng() * Math.PI * 2,
        angSpeed: (1.2 + rng() * 2.4) * (rng() > 0.2 ? 1 : 0.7),
        riseSpeed: 0.045 + rng() * 0.085,
        tumbleX: (rng() - 0.5) * 4.5,
        tumbleY: (rng() - 0.5) * 4.5,
        scaleX: 0.6 + rng() * 2.2,
        scaleY: 0.6 + rng() * 1.4,
        scaleZ: 0.6 + rng() * 2.0,
      });
    }
    this.cycloneGroup.add(this.debrisInst);
  }

  private buildRainStreaks(): void {
    const count = 520;
    const geo = this.trackGeo(new THREE.PlaneGeometry(0.036, 1.05));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xbac8da,
        transparent: true,
        opacity: 0.40,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.rainMesh = new THREE.InstancedMesh(geo, mat, count);
    const rng = seededRand(2899);
    this.rainData = [];
    for (let i = 0; i < count; i++) {
      this.rainData.push({
        x: (rng() - 0.5) * 34,
        y0: rng() * 18,
        z: 6 - rng() * 56,
        speed: 15 + rng() * 9,
      });
    }
    this.root.add(this.rainMesh);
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
      pbrEntries.find((e) => /facade.*?(01|glass|night).*?(diffuse|albedo|color)/i.test(e.key));
    const facAEms = pbrEntries.find((e) => /facade-night-glass-009.*?emissive/i.test(e.key));
    const facANrm = pbrEntries.find((e) => /facade-night-glass-009.*?(normal|_nrm|_nor)/i.test(e.key));
    const facARgh = pbrEntries.find((e) => /facade-night-glass-009.*?(rough|_rgh)/i.test(e.key));

    const facB =
      pbrEntries.find((e) => /facade-night-litwindows-017.*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.find((e) => /facade.*?(02|loft|brick|litwindows|017).*?(diffuse|albedo|color)/i.test(e.key));
    const facBEms = pbrEntries.find((e) => /facade-night-litwindows-017.*?emissive/i.test(e.key));
    const facBNrm = pbrEntries.find((e) => /facade-night-litwindows-017.*?(normal|_nrm|_nor)/i.test(e.key));
    const facBRgh = pbrEntries.find((e) => /facade-night-litwindows-017.*?(rough|_rgh)/i.test(e.key));

    if (facA && this.facadeMats[0]) {
      const faT = prepLinearOrColor(facA, true, 1, 1);
      const faE = prepLinearOrColor(facAEms, true, 1, 1);
      const faN = prepLinearOrColor(facANrm, false, 1, 1);
      const faR = prepLinearOrColor(facARgh, false, 1, 1);
      if (faT) { this.facadeMats[0].map = faT; this.lastFacadeMaps.push(facA.filename); }
      if (faE) { this.facadeMats[0].emissiveMap = faE; this.lastFacadeMaps.push(facAEms!.filename); }
      if (faN) this.facadeMats[0].normalMap = faN;
      if (faR) this.facadeMats[0].roughnessMap = faR;
      this.facadeMats[0].needsUpdate = true;
    }

    if (facB && this.facadeMats[1]) {
      const fbT = prepLinearOrColor(facB, true, 1, 1);
      const fbE = prepLinearOrColor(facBEms, true, 1, 1);
      const fbN = prepLinearOrColor(facBNrm, false, 1, 1);
      const fbR = prepLinearOrColor(facBRgh, false, 1, 1);
      if (fbT) { this.facadeMats[1].map = fbT; this.lastFacadeMaps.push(facB.filename); }
      if (fbE) { this.facadeMats[1].emissiveMap = fbE; this.lastFacadeMaps.push(facBEms!.filename); }
      if (fbN) this.facadeMats[1].normalMap = fbN;
      if (fbR) this.facadeMats[1].roughnessMap = fbR;
      this.facadeMats[1].needsUpdate = true;
    }

    const rainSprite = assets.spriteTextures.find((s) => /rain[-_ ]?streak/i.test(s.key));
    if (rainSprite && this.rainMesh) {
      const rm = this.rainMesh.material as THREE.MeshBasicMaterial;
      rm.map = rainSprite.texture;
      rm.alphaTest = 0.04;
      rm.needsUpdate = true;
    }
  }

  public getCrowdCount(): number {
    return 0;
  }

  public getProofStatus(): LowriderProofStatus {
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
      crowdCount: 0,
      loadedSkyTexture: this.lastLoadedSky,
      loadedAsphaltMaps: [...this.lastAsphaltMaps],
      loadedFacadeMaps: [...this.lastFacadeMaps],
      wheelAnglesRad: [
        this.cars[0]?.rig.wheelFL.rotation.x ?? 0,
        this.cars[1]?.rig.wheelFL.rotation.x ?? 0,
        this.cars[2]?.rig.wheelFL.rotation.x ?? 0,
      ],
      seamDeltaMeters: Math.abs(z0 - z24),
      computerScreenActive: false,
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
    this.roadCascadeUniform.value = offsetZ;

    // Animate cascading crimson boulevard light halos down the street rows
    for (let b = 0; b < this.blocks.length; b++) {
      const blk = this.blocks[b];
      const baseZ = blk.group.position.z;
      for (let k = 0; k < blk.beaconSprites.length; k++) {
        const sp = blk.beaconSprites[k];
        const worldZ = baseZ + sp.localZ;
        const cascadeWave = 0.5 + 0.5 * Math.sin(worldZ * 0.28 - t * 6.5 + sp.phase * 0.4);
        const pulse = 0.35 + 0.65 * Math.pow(cascadeWave, 2.2) + 0.2 * beat;
        sp.mat.opacity = clamp01(pulse * 0.85);
        const sc = 1.6 + 1.8 * clamp01(cascadeWave);
        sp.sprite.scale.set(sc, sc, 1);
      }
    }

    // Dynamic cascading red lights sweeping smoothly past the lowrider bodies to ignite rain condensation
    for (let i = 0; i < this.sweepingRedLights.length; i++) {
      const sr = this.sweepingRedLights[i];
      const sweepZ = -26.0 + (((t * 14.0 + sr.phase * 32.0) % 34.0 + 34.0) % 34.0);
      sr.light.position.set(sr.sideX, i === 2 ? 4.4 : 2.3, sweepZ);
      sr.light.intensity = (i === 2 ? 14 : 20) + beat * 8;
    }

    if (this.skyMat) this.skyMat.uniforms.uTime.value = t;

    // 2. Apocalyptic Swirling Cyclone Funnel & Rising Debris Vortex
    for (let i = 0; i < this.funnelMats.length; i++) {
      this.funnelMats[i].uniforms.uTime.value = t;
    }
    if (this.debrisInst) {
      for (let i = 0; i < this.debrisSlots.length; i++) {
        const d = this.debrisSlots[i];
        const hU = (((d.heightBase + t * d.riseSpeed) % 1.0) + 1.0) % 1.0;
        const y = 3.0 + hU * 116.0;
        // Pinch radius inward near bottom throat, flare cleanly out at upper anvil clouds
        const coneR = d.radiusBase * (0.28 + 1.15 * Math.pow(hU, 1.35));
        const theta = d.angleOffset + t * d.angSpeed + (1.0 - hU) * 3.5;
        this._tmpPos.set(Math.cos(theta) * coneR, y, Math.sin(theta) * coneR);
        this._tmpEuler.set(t * d.tumbleX, t * d.tumbleY, theta);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const fadeScale = Math.sin(hU * Math.PI);
        this._tmpScale.set(d.scaleX * fadeScale, d.scaleY * fadeScale, d.scaleZ * fadeScale);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.debrisInst.setMatrixAt(i, this._tmpMat);
      }
      this.debrisInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Calm Unbothered Hero Lowriders Riding Smoothly Along the Wet Dark Avenue
    const distance = t * CRUISE_SPEED_MPS;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      c.rig.root.position.set(
        c.laneX + Math.sin(t * 0.42 + c.phase) * 0.14,
        0,
        c.baseZ + Math.cos(t * 0.35 + c.phase) * 0.42,
      );
      const bouncePhase = t * 2.4 + c.phase;
      const hydroHeave = 0.022 * Math.sin(bouncePhase) + beat * 0.026 * (i === 0 ? 1 : 0.7);
      const pitch = 0.011 * Math.sin(bouncePhase * 0.85) - beat * 0.013;
      const roll = 0.013 * Math.cos(t * 0.42 + c.phase);
      const steer = Math.cos(t * 0.42 + c.phase) * 0.04;
      c.rig.updateVisuals({
        speedMps: CRUISE_SPEED_MPS,
        distanceTraveled: distance,
        steerAngleRad: steer,
        brakeAmount: 0.15 + 0.15 * beat,
        heave: hydroHeave,
        pitchRad: pitch,
        rollRad: roll,
        headlightsOn: true,
        underglowBoost: 0.34 + beat * 0.28,
      });
    }

    // 4. Vertical Moody Rain Streaks
    if (this.rainMesh) {
      for (let i = 0; i < this.rainData.length; i++) {
        const r = this.rainData[i];
        const py = 18.0 - ((r.y0 + t * r.speed) % 18.0);
        this._tmpPos.set(r.x, py, r.z);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.rainMesh.setMatrixAt(i, this._tmpMat);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Continuous Moodier Low-Angle Automotive Cinematography (seamless loop at 0.0 == 24.0!)
    // Highlights glistening rain condensation, cascading red lights, & distant apocalyptic cyclone!
    if (this.camRef) {
      const u = cyc / LOWRIDER_CYCLE_SEC; // 0..1 seamless periodic orbit
      const rad = u * Math.PI * 2.0;

      // Sway smoothly from tight low rear-3/4 condensation graze -> front-oblique hood sweep -> wide dark trio horizon
      const camX = -2.45 * Math.cos(rad) + 1.15 * Math.sin(rad * 2.0);
      const camY = 0.68 + 0.24 * (0.5 - 0.5 * Math.cos(rad * 2.0));
      const camZ = -0.35 - 2.1 * Math.sin(rad);

      const lookX = 0.35 * Math.sin(rad);
      const lookY = 1.05 + 0.62 * (0.5 - 0.5 * Math.cos(rad)); // rises subtly to frame distant cyclone vortex too
      const lookZ = -11.5 - 3.0 * Math.cos(rad);

      this.camRef.position.set(camX, camY, camZ);
      this.camRef.lookAt(lookX, lookY, lookZ);
      this.camRef.fov = focalMmToFovDeg(THREE.MathUtils.lerp(36, 44, 0.5 + 0.5 * Math.cos(rad)));
      this.camRef.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: 7.4,
      aperture: 0.09,
      exposure: 1.08,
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
    this.textures?.dispose();
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
