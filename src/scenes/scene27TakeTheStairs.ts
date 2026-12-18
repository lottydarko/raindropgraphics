import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { InstancedCrowdSystem, CrowdPersonSpec } from '../engine/instancedCrowd';
import { buildStillEmpireLogoModel } from '../engine/empireLogoMesh';

export const STAIRS_CYCLE_SEC = 24.0;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const STAIRS_SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const STAIRS_SKY_FRAG = `
  uniform float uTime;
  uniform sampler2D uSkyTex;
  uniform float uHasSkyTex;
  uniform sampler2D uSkyTex2;
  uniform float uHasSkyTex2;
  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
      v += amp * noise2(p);
      p = p * 2.05 + vec2(13.4, 7.9);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = max(0.0, dir.y);
    float angle = atan(dir.z, dir.x);

    vec2 cloudUv = dir.xz / (elev + 0.16);
    float n1 = fbm(cloudUv * 0.90 + vec2(uTime * 0.022, -uTime * 0.015));
    float n2 = fbm(cloudUv * 2.35 - vec2(uTime * 0.038, uTime * 0.020) + n1 * 0.95);
    float strata = smoothstep(0.24, 0.78, n1 * 0.58 + n2 * 0.42);
    float wisps = smoothstep(0.40, 0.86, sin(angle * 3.0 + n2 * 5.0 + uTime * 0.14) * 0.5 + 0.5) * n2;

    vec3 zenithCol = vec3(0.007, 0.009, 0.013);
    vec3 cloudDark = vec3(0.042, 0.050, 0.064);
    vec3 cloudSilver = vec3(0.22, 0.25, 0.31);
    vec3 crimsonGlow = vec3(0.44, 0.024, 0.026);

    float horizonBand = exp(-abs(dir.y - 0.05) * 3.8);
    float redRimMask = horizonBand * (0.48 + 0.52 * n1) + smoothstep(0.03, 0.38, elev) * (1.0 - strata) * 0.28;
    vec3 col = mix(zenithCol, cloudDark, strata * smoothstep(-0.04, 0.16, dir.y));
    col = mix(col, cloudSilver, wisps * 0.92 * smoothstep(0.01, 0.28, elev));
    col += crimsonGlow * redRimMask;

    float flashTick = pow(max(0.0, sin(uTime * 0.92) * sin(uTime * 2.41 + 0.7)), 10.0);
    col += vec3(0.52, 0.56, 0.64) * flashTick * wisps * smoothstep(0.04, 0.52, elev);

    if (uHasSkyTex > 0.5) {
      vec2 skyUv = vec2(angle / 6.2831853 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265 + 0.5);
      vec3 tex1 = texture2D(uSkyTex, skyUv).rgb;
      if (uHasSkyTex2 > 0.5) {
        vec2 skyUv2 = vec2(fract(skyUv.x + 0.31 + uTime * 0.002), skyUv.y);
        vec3 tex2 = texture2D(uSkyTex2, skyUv2).rgb;
        tex1 = mix(tex1, tex2, clamp(0.36 + 0.24 * n1, 0.0, 0.72));
      }
      float texLum = dot(tex1, vec3(0.299, 0.587, 0.114));
      float cloudPeak = smoothstep(0.06, 0.54, texLum);
      vec3 stormRgb = mix(vec3(0.013, 0.015, 0.020), vec3(0.24, 0.27, 0.33), cloudPeak);
      stormRgb += crimsonGlow * (horizonBand * 0.92 + (1.0 - cloudPeak) * smoothstep(0.0, 0.34, elev) * 0.36);
      col = mix(col, stormRgb, smoothstep(-0.10, 0.24, dir.y) * 0.86);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const STAIRS_MARQUEE_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STAIRS_MARQUEE_FRAG = `
  uniform sampler2D uMap;
  uniform float uPhase;
  uniform float uBeat;
  varying vec2 vUv;

  void main() {
    // Continuous classic basketball scoreboard flash & sweep throughout the entire scene loop
    float flashCycle = fract(uPhase * 1.45);
    float doubleStrobe = step(0.10, flashCycle) * step(flashCycle, 0.42) + step(0.52, flashCycle) * step(flashCycle, 0.92);
    float flashGain = mix(0.68, 1.46, clamp(doubleStrobe, 0.0, 1.0));
    float ripple = 0.88 + 0.18 * sin(vUv.x * 16.0 - uPhase * 9.5);

    vec4 tex = texture2D(uMap, vUv);
    vec2 cell = fract(vUv * vec2(192.0, 48.0)) - 0.5;
    float dotMask = smoothstep(0.54, 0.18, length(cell));
    float energy = max(tex.r, max(tex.g * 0.65, tex.b * 0.35)) * (0.48 + 0.52 * dotMask);

    float lit = smoothstep(0.05, 0.18, energy);
    vec3 cabinet = vec3(0.018, 0.004, 0.004);
    // Warm classic stadium scoreboard orange-red bulbs with amber filament cores
    vec3 redOuter = vec3(1.0, 0.09, 0.025) * energy;
    vec3 amberCore = vec3(0.95, 0.55, 0.08) * smoothstep(0.52, 0.98, tex.r * 0.6 + tex.g * 0.5);
    vec3 led = (redOuter * 1.12 + amberCore * 0.48) * (1.0 + 0.18 * uBeat) * flashGain * ripple;
    vec3 col = mix(cabinet, led, lit);

    // Classic basketball scoreboard double-row chasing border marquee bulbs
    float outerBorder = step(vUv.x, 0.022) + step(0.978, vUv.x) + step(vUv.y, 0.068) + step(0.932, vUv.y);
    float innerBorder = (step(0.025, vUv.x) * step(vUv.x, 0.036) + step(0.964, vUv.x) * step(vUv.x, 0.975))
                      + (step(0.078, vUv.y) * step(vUv.y, 0.105) + step(0.895, vUv.y) * step(vUv.y, 0.922));
    if (outerBorder > 0.5 || innerBorder > 0.5) {
      float idx = floor(vUv.x * 64.0) + floor(vUv.y * 18.0);
      float chaseA = step(0.32, fract(idx / 3.0 - uPhase * 5.2));
      float chaseB = step(0.32, fract(idx / 3.0 + uPhase * 3.8));
      vec3 rimCol = outerBorder > 0.5
        ? vec3(1.0, 0.14, 0.03) * (0.28 + 0.95 * chaseA)
        : vec3(1.0, 0.58, 0.10) * (0.22 + 0.85 * chaseB);
      col = max(col, rimCol);
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

interface RainDropSlot {
  x: number;
  y: number;
  z: number;
  speed: number;
  scaleY: number;
}

/**
 * 27. TAKE THE STAIRS — Monumental Rain-Slicked Skyscraper Ascent + Flashing Basketball Scoreboard + EMPIRE Summit
 *
 *   0.0 .. 12.0s : Rain-slicked monumental open-air stairwell rising above a 95m wet skyscraper canyon,
 *                  overlooking 4-facade noir horizon towers and layered lightning storm clouds
 *  12.0 .. 24.0s : Low-angle skyscraper hero arrival framing the continuous flashing "TAKE THE STAIRS"
 *                  classic basketball scoreboard AND the super-high skyscraper crowned with the still 3D EMPIRE logo
 */
export class TakeTheStairsSimulation implements RoomSimulation {
  public readonly id = 27;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private marqueeMat!: THREE.ShaderMaterial;
  private skyDomeMat!: THREE.ShaderMaterial;
  private skyDomeMesh!: THREE.Mesh;
  private skylineRingMat!: THREE.MeshBasicMaterial;
  private skylineRingMesh!: THREE.Mesh;

  private facadeMats: THREE.MeshPhysicalMaterial[] = [];
  private middleTowerMat!: THREE.MeshPhysicalMaterial;
  private middleTowerTimeUniform = { value: 0 };
  private concreteMat!: THREE.MeshPhysicalMaterial;
  private wallMat!: THREE.MeshPhysicalMaterial;
  private streetAsphaltMat!: THREE.MeshPhysicalMaterial;
  private roofCapMat!: THREE.MeshStandardMaterial;
  private rainMat!: THREE.MeshBasicMaterial;
  private rainMesh!: THREE.InstancedMesh;
  private rainSlots: RainDropSlot[] = [];
  private rainDummy = new THREE.Object3D();
  private redGlowSprites: THREE.Sprite[] = [];
  private redGlowMat!: THREE.SpriteMaterial;
  private radioBeacons: {
    bulbMat: THREE.MeshBasicMaterial;
    haloMat: THREE.SpriteMaterial;
    halo: THREE.Sprite;
    light?: THREE.PointLight;
    phase: number;
    speed: number;
  }[] = [];

  private empireSummitMount = new THREE.Group();
  private empireFrontMat!: THREE.MeshPhysicalMaterial;
  private empireSideMat!: THREE.MeshStandardMaterial;
  private builtEmpireAssetSig = '';

  private peopleContainer = new THREE.Group();
  private peopleSlots: { grp: THREE.Group; baseY: number; phase: number }[] = [];
  private instancedCrowd!: InstancedCrowdSystem;
  private crowdSpecCount = 0;

  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;
  private lastAssetSig = '';
  private disposed = false;
  private scoreboardRedraw: (() => void) | null = null;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.disposed = false;
    this.scoreboardRedraw = null;
    this.builtEmpireAssetSig = '';
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 1150;
    camera.fov = 64;
    camera.updateProjectionMatrix();

    // Deep obsidian noir storm palette (zero purple anywhere)
    scene.background = new THREE.Color(0x030305);
    scene.fog = new THREE.FogExp2(0x040406, 0.0034);
    scene.add(this.root);

    this.peopleSlots = [];
    this.facadeMats = [];
    this.redGlowSprites = [];
    this.radioBeacons = [];
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    document.fonts?.ready.then(() => {
      if (this.disposed) return;
      this.scoreboardRedraw?.();
    });

    // Dramatic Noir Chiaroscuro Lighting: cold silver storm sky + crimson urban bounce + key highlights
    this.root.add(new THREE.HemisphereLight(0x4c5d72, 0x050507, 0.62));
    const moonKey = new THREE.DirectionalLight(0xdce6f4, 1.38);
    moonKey.position.set(22, 74, -10);
    this.root.add(moonKey);
    const crimsonBounce = new THREE.DirectionalLight(0xb80e1c, 1.30);
    crimsonBounce.position.set(-22, 34, -26);
    this.root.add(crimsonBounce);
    const summitRimDir = new THREE.DirectionalLight(0xe4edf8, 0.92);
    summitRimDir.position.set(-14, 72, -64);
    this.root.add(summitRimDir);

    const blankTex = this.createBlankTex();

    // -------------------------------------------------------------------------
    // 1. FREAKISH LAYERED STORM SKY DOME + FAR DARK SKYLINES
    // -------------------------------------------------------------------------
    this.skyDomeMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSkyTex: { value: blankTex },
          uHasSkyTex: { value: 0 },
          uSkyTex2: { value: blankTex },
          uHasSkyTex2: { value: 0 },
        },
        vertexShader: STAIRS_SKY_VERT,
        fragmentShader: STAIRS_SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.skyDomeMesh = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(380, 40, 26)),
      this.skyDomeMat,
    );
    this.skyDomeMesh.name = 'StairsStormSky';
    this.skyDomeMesh.position.set(0, 0, -24);
    this.root.add(this.skyDomeMesh);

    this.skylineRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb84048,
        transparent: true,
        opacity: 0.68,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.skylineRingMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(280, 280, 110, 48, 1, true)),
      this.skylineRingMat,
    );
    this.skylineRingMesh.name = 'StairsSkylineRing';
    this.skylineRingMesh.position.set(0, 28, -32);
    this.skylineRingMesh.visible = false;
    this.root.add(this.skylineRingMesh);

    // -------------------------------------------------------------------------
    // 2. WET CONCRETE, DARK BRICK, WET CLEARCOAT ASPHALT & GLOSSY PUDDLES
    // -------------------------------------------------------------------------
    const concreteTex = this.createConcreteStairTexture(maxAniso);
    this.concreteMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: concreteTex.map,
        bumpMap: concreteTex.bumpMap,
        bumpScale: 0.038,
        roughness: 0.46,
        metalness: 0.16,
        clearcoat: 0.45,
        clearcoatRoughness: 0.22,
        reflectivity: 0.82,
      }),
    );
    const brickTex = this.createBrickWallTexture(maxAniso);
    this.wallMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: brickTex.map,
        bumpMap: brickTex.bumpMap,
        bumpScale: 0.044,
        roughness: 0.68,
        metalness: 0.16,
        clearcoat: 0.38,
        clearcoatRoughness: 0.18,
      }),
    );
    const wetAsphaltTex = this.createWetAsphaltFallbackTexture(maxAniso);
    this.streetAsphaltMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: wetAsphaltTex,
        roughness: 0.20,
        metalness: 0.34,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
      }),
    );
    const puddleMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0b0e14,
        roughness: 0.02,
        metalness: 0.72,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        reflectivity: 1.0,
        transparent: true,
        opacity: 0.78,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x303640, metalness: 0.88, roughness: 0.22 }),
    );
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0c0e13, metalness: 0.78, roughness: 0.30 }),
    );
    const sconceGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe01420 }));
    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.88, metalness: 0.18 }),
    );

    const redGlowTex = this.createFallbackRedGlowTexture();
    this.redGlowMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: redGlowTex,
        color: 0xd81824,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const addRedGlowSprite = (x: number, y: number, z: number, scale: number) => {
      const sp = new THREE.Sprite(this.redGlowMat);
      sp.position.set(x, y, z);
      sp.scale.set(scale, scale, 1);
      this.redGlowSprites.push(sp);
      this.root.add(sp);
    };

    // Deep wet skyscraper canyon avenue (`y = -88.0`) 95m below the rooftop terrace
    const streetFloorY = -88.0;
    const lowerStreet = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(240, 260)),
      this.streetAsphaltMat,
    );
    lowerStreet.rotation.x = -Math.PI * 0.5;
    lowerStreet.position.set(0, streetFloorY, -54);
    this.root.add(lowerStreet);

    // -------------------------------------------------------------------------
    // 3. MONUMENTAL OPEN-AIR STAIRWELL ASCENT (`z: 0 -> -18.2`, rising `0 -> 7.28m`)
    // -------------------------------------------------------------------------
    const stepCount = 28;
    const stepRun = 0.65;
    const stepRise = 0.26;
    for (let i = 0; i < stepCount; i++) {
      const sz = -i * stepRun;
      const sy = i * stepRise;
      const tread = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(6.8, 0.15, stepRun + 0.04)),
        this.concreteMat,
      );
      tread.position.set(0, sy + 0.075, sz);
      const nosing = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(6.8, 0.04, 0.06)),
        steelMat,
      );
      nosing.position.set(0, sy + 0.15, sz + stepRun * 0.5);
      const riser = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(6.76, stepRise + 0.14, 0.1)),
        darkMetalMat,
      );
      riser.position.set(0, sy - stepRise * 0.3, sz + stepRun * 0.45);
      this.root.add(tread, nosing, riser);

      if (i % 5 === 2) {
        const puddle = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.6, 0.44)), puddleMat);
        puddle.rotation.x = -Math.PI * 0.5;
        puddle.position.set((i % 2 === 0 ? -1.1 : 1.1), sy + 0.154, sz);
        this.root.add(puddle);
      }
    }

    // Steel handrails + balusters along both edges of the stairs
    const stairLen = Math.hypot(stepCount * stepRun, stepCount * stepRise);
    const stairSlope = Math.atan2(stepCount * stepRise, stepCount * stepRun);
    for (const sideX of [-3.15, 3.15]) {
      const rail = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.09, 0.08, stairLen + 1.2)),
        steelMat,
      );
      rail.position.set(sideX, stepCount * stepRise * 0.5 + 1.05, -stepCount * stepRun * 0.5);
      rail.rotation.x = stairSlope;
      this.root.add(rail);

      for (let b = 0; b <= stepCount; b += 2) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.07, 1.05, 0.07)), darkMetalMat);
        post.position.set(sideX, b * stepRise + 0.52, -b * stepRun);
        this.root.add(post);
      }
    }

    // Low wet brick stair cheek walls + colonnade piers with crimson sconces (wide open view of skyscraper & sky)
    const leftParapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 3.6, 22.0)), this.wallMat);
    leftParapet.position.set(-3.65, 1.5, -9.2);
    leftParapet.rotation.x = stairSlope * 0.42;
    const rightParapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 3.6, 22.0)), this.wallMat);
    rightParapet.position.set(3.65, 1.5, -9.2);
    rightParapet.rotation.x = stairSlope * 0.42;
    this.root.add(leftParapet, rightParapet);

    for (let s = 0; s < 4; s++) {
      const lz = -2.2 - s * 4.5;
      const ly = 1.9 + s * 1.45;
      const pier = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.62, 4.4, 0.72)), this.wallMat);
      pier.position.set(-3.7, ly - 0.8, lz);
      const fixture = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.22)), sconceGlowMat);
      fixture.position.set(-3.32, ly + 0.5, lz);
      const pl = new THREE.PointLight(0xb8101c, 13.0, 14.0);
      pl.position.set(-2.5, ly + 0.5, lz);
      this.root.add(pier, fixture, pl);
      addRedGlowSprite(-3.3, ly + 0.5, lz, 1.45);
    }

    // -------------------------------------------------------------------------
    // 4. SKYSCRAPER FACADE TEXTURES + PURE BLACK HERO OFFICE TOWER + HORIZON CANYON
    // -------------------------------------------------------------------------
    for (let f = 0; f < 4; f++) {
      const fTex = this.createExteriorTowerTexture(maxAniso, f);
      this.facadeMats.push(
        this.trackMat(
          new THREE.MeshPhysicalMaterial({
            map: fTex.map,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: fTex.emissiveMap,
            emissiveIntensity: 0.42,
            roughness: 0.62,
            metalness: 0.24,
            clearcoat: 0.16,
            clearcoatRoughness: 0.46,
          }),
        ),
      );
    }

    // Dedicated PURE BLACK obsidian architectural glass + white busy business-office facade with teaming lights
    const middleOfficeTex = this.createObsidianOfficeTowerTextures(maxAniso);
    this.middleTowerMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: middleOfficeTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: middleOfficeTex.emissiveMap,
        emissiveIntensity: 0.96,
        roughness: 0.18,
        metalness: 0.68,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
      }),
    );
    this.middleTowerMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTowerTime = this.middleTowerTimeUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTowerTime;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          vec2 cell = floor(vEmissiveMapUv * vec2(20.0, 44.0));
          float cellHash = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
          float teaming = 0.72 + 0.38 * sin(uTowerTime * (1.8 + cellHash * 4.2) + cellHash * 62.83);
          totalEmissiveRadiance *= teaming;`,
        );
    };

    const carvedStoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x030305,
        roughness: 0.76,
        metalness: 0.24,
      }),
    );
    const towerPitchCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x020203, roughness: 0.84, metalness: 0.22 }),
    );

    // Rooftop Portico Terrace Deck (`y = 7.28`, `z = -18 .. -34`) atop the Lower Hero Skyscraper Shaft
    const topY = stepCount * stepRise; // 7.28m
    const roofDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.6, 0.56, 17.5)), this.concreteMat);
    roofDeck.position.set(0, topY - 0.28, -26.5);
    this.root.add(roofDeck);

    // Lower Hero Skyscraper Shaft descending 95m straight down into the canyon (`y = -88.0 .. +7.0`)
    const heroLowerShaft = this.createTiledBuildingMesh(
      24.4,
      95.0,
      20.6,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperLower',
    );
    heroLowerShaft.position.set(0, streetFloorY + 47.5, -28.0);
    heroLowerShaft.userData.expectedFloorY = streetFloorY;
    this.root.add(heroLowerShaft);

    for (const [px, pz, pw, pd] of [
      [-2.4, -23.5, 5.2, 3.4],
      [2.6, -26.4, 4.6, 3.0],
      [0.0, -29.2, 7.6, 2.8],
    ] as const) {
      const pMesh = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(pw, pd)), puddleMat);
      pMesh.rotation.x = -Math.PI * 0.5;
      pMesh.position.set(px, topY + 0.012, pz);
      this.root.add(pMesh);
    }

    // Wide outer portico piers (`x = ±7.8`) so the 12.8m basketball scoreboard & engraved tower remain 100% unobstructed
    for (const sx of [-7.8, 7.8]) {
      const pillar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.05, 5.4, 0.95)), this.wallMat);
      pillar.position.set(sx, topY + 2.7, -18.2);
      const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.30, 0.30, 0.30)), sconceGlowMat);
      lamp.position.set(sx, topY + 5.55, -18.2);
      this.root.add(pillar, lamp);
      addRedGlowSprite(sx, topY + 5.55, -18.2, 1.65);
    }
    for (const px of [-11.8, 11.8]) {
      const parapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 1.1, 17.0)), this.wallMat);
      parapet.position.set(px, topY + 0.55, -26.5);
      this.root.add(parapet);
    }

    // Structural Scoreboard Pedestal & Steel Truss behind "TAKE THE STAIRS" (`z = -32.2 .. -34.2`)
    const marqueeBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.2, 2.7, 1.8)), darkMetalMat);
    marqueeBase.position.set(0, topY + 1.35, -33.2);
    this.root.add(marqueeBase);

    for (const lx of [-4.6, 0.0, 4.6]) {
      const trussLeg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.38, 3.0, 0.38)), steelMat);
      trussLeg.position.set(lx, topY + 3.4, -32.35);
      const backBrace = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.34, 0.34, 2.1)), steelMat);
      backBrace.position.set(lx, topY + 4.85, -33.15);
      this.root.add(trussLeg, backBrace);
    }

    // -------------------------------------------------------------------------
    // 5. SUPER-TALL PURE BLACK MIDDLE SKYSCRAPER + ENGRAVED EMPIRE FACADE + RADIO TOWER
    // Rising way higher (`y = 7.28 .. 114.0m` shaft + `114..148m` flashing red radio transmitter mast!)
    // -------------------------------------------------------------------------
    // Lower pedestal tier behind TAKE THE STAIRS (`y = 7.28 .. 22.0`, front `z = -34.2`)
    const tier1Base = this.createTiledBuildingMesh(
      24.4,
      14.72,
      17.8,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperTier1',
    );
    tier1Base.position.set(0, topY + 14.72 * 0.5, -43.1); // front z = -34.2, top y = 22.0
    tier1Base.userData.expectedFloorY = topY;

    // Engraved Facade Relief Bay (`y = 22.0 .. 37.2`): left/right black office piers + 0.78m recessed carved stone wall
    const engraveH = 15.2;
    const engraveMidY = 22.0 + engraveH * 0.5; // 29.6
    const wingL = this.createTiledBuildingMesh(
      5.4,
      engraveH,
      17.8,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperEngraveWingL',
    );
    wingL.position.set(-9.5, engraveMidY, -43.1); // x: -12.2..-6.8, front z = -34.2
    wingL.userData.expectedFloorY = 22.0;

    const wingR = this.createTiledBuildingMesh(
      5.4,
      engraveH,
      17.8,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperEngraveWingR',
    );
    wingR.position.set(9.5, engraveMidY, -43.1); // x: +6.8..+12.2, front z = -34.2
    wingR.userData.expectedFloorY = 22.0;

    const engraveBackWall = this.createTiledBuildingMesh(
      13.6,
      engraveH,
      16.2,
      carvedStoneMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperEngraveBack',
    );
    engraveBackWall.position.set(0, engraveMidY, -43.1); // z: -51.2..-35.0 (0.80m deep recessed stone cavity!)
    engraveBackWall.userData.expectedFloorY = 22.0;

    // Main Pure-Black Upper Shaft (`y = 37.2 .. 76.2`, front `z = -34.2`)
    const tier2Main = this.createTiledBuildingMesh(
      24.4,
      39.0,
      17.8,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperTier2',
    );
    tier2Main.position.set(0, 37.2 + 39.0 * 0.5, -43.1);
    tier2Main.userData.expectedFloorY = 37.2;

    // Setback Upper Tower Tier 3 (`y = 76.2 .. 100.2`)
    const tier3Upper = this.createTiledBuildingMesh(
      18.8,
      24.0,
      14.0,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperTier3',
    );
    tier3Upper.position.set(0, 76.2 + 24.0 * 0.5, -42.5);
    tier3Upper.userData.expectedFloorY = 76.2;

    // Setback Penthouse Crown Tier 4 (`y = 100.2 .. 114.2`)
    const tier4Crown = this.createTiledBuildingMesh(
      13.4,
      14.0,
      10.2,
      this.middleTowerMat,
      towerPitchCapMat,
      'TakeTheStairsSkyscraperTier4',
    );
    tier4Crown.position.set(0, 100.2 + 14.0 * 0.5, -42.0);
    tier4Crown.userData.expectedFloorY = 100.2;

    this.root.add(tier1Base, wingL, wingR, engraveBackWall, tier2Main, tier3Upper, tier4Crown);

    // Architectural carved stone reveal frame (sill, lintel, side pilasters) framing the recessed EMPIRE engraving
    const nicheSill = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(13.8, 0.42, 0.92)), darkMetalMat);
    nicheSill.position.set(0, 22.15, -34.55);
    const nicheLintel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(13.8, 0.46, 0.92)), darkMetalMat);
    nicheLintel.position.set(0, 37.02, -34.55);
    const nicheJambL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 15.0, 0.86)), darkMetalMat);
    nicheJambL.position.set(-6.68, engraveMidY, -34.55);
    const nicheJambR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 15.0, 0.86)), darkMetalMat);
    nicheJambR.position.set(6.68, engraveMidY, -34.55);
    this.root.add(nicheSill, nicheLintel, nicheJambL, nicheJambR);

    // Continuous sleek black steel mullions running up the full 107m facade flanks
    for (const px of [-11.85, -7.2, 7.2, 11.85]) {
      const fin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 68.9, 0.42)), darkMetalMat);
      fin.position.set(px, topY + 34.45, -34.12);
      this.root.add(fin);
    }

    // Grazing architectural uplights lighting the engraved recess cleanly inside the black stone bay
    const engraveUpL = new THREE.SpotLight(0xdce6f4, 24, 32, 0.72, 0.65, 1.1);
    engraveUpL.position.set(-5.2, 22.8, -32.2);
    engraveUpL.target.position.set(0, 29.8, -34.9);
    const engraveUpR = new THREE.SpotLight(0xdce6f4, 24, 32, 0.72, 0.65, 1.1);
    engraveUpR.position.set(5.2, 22.8, -32.2);
    engraveUpR.target.position.set(0, 29.8, -34.9);
    const engraveDownC = new THREE.SpotLight(0x9fb8d8, 16, 28, 0.76, 0.7, 1.2);
    engraveDownC.position.set(0, 36.2, -32.5);
    engraveDownC.target.position.set(0, 29.4, -34.9);
    this.root.add(engraveUpL, engraveUpL.target, engraveUpR, engraveUpR.target, engraveDownC, engraveDownC.target);

    // Deeply Engraved EMPIRE Relief carved inside the recessed building niche (`y = 29.6`, `z = -34.62`)
    this.empireFrontMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0d1016,
        emissive: new THREE.Color(0x18202c),
        emissiveIntensity: 0.48,
        roughness: 0.56,
        metalness: 0.42,
        clearcoat: 0.25,
        clearcoatRoughness: 0.38,
      }),
    );
    this.empireSideMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd0d9e6,
        emissive: new THREE.Color(0x4b5c74),
        emissiveIntensity: 0.68,
        roughness: 0.30,
        metalness: 0.78,
      }),
    );
    this.empireSummitMount = new THREE.Group();
    this.empireSummitMount.name = 'EmpireSummitLogo';
    this.empireSummitMount.position.set(0, engraveMidY, -34.62);
    // Shallow carved Z depth so EMPIRE sits etched cleanly INTO the facade stone bay
    this.empireSummitMount.scale.set(1.88, 1.88, 0.42);
    this.empireSummitMount.userData = {
      checkerRole: 'sign',
      supportType: 'mounted',
      heroLabel: 'EMPIRE ENGRAVED FACADE',
      expectedFloorY: 22.0,
    };
    this.root.add(this.empireSummitMount);

    // -------------------------------------------------------------------------
    // 5b. ROOFTOP RADIO TRANSMITTER TOWER WITH FLASHING RED AVIATION BEACONS (`y = 114.2 .. 148.5m`)
    // -------------------------------------------------------------------------
    const radioBaseY = 114.2;
    const radioZ = -41.5;
    const mastFoot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 1.6, 5.6)), darkMetalMat);
    mastFoot.position.set(0, radioBaseY + 0.8, radioZ);
    this.root.add(mastFoot);

    // 4 tapered steel lattice corner legs rising 20m (`115.0 .. 135.0m`)
    for (const [lx, lz] of [
      [-1.7, -1.7],
      [1.7, -1.7],
      [-1.7, 1.7],
      [1.7, 1.7],
    ] as const) {
      const leg = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.22, 20.5, 8)), steelMat);
      leg.position.set(lx * 0.58, radioBaseY + 10.6, radioZ + lz * 0.58);
      leg.rotation.z = lx > 0 ? 0.056 : -0.056;
      leg.rotation.x = lz > 0 ? -0.056 : 0.056;
      this.root.add(leg);
    }

    // Horizontal truss rings & microwave RF transmitter collars along lattice
    for (let h = 0; h < 5; h++) {
      const ry = radioBaseY + 3.2 + h * 4.0;
      const rw = 2.6 - h * 0.36;
      const collar = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(rw * 0.72, 0.08, 8, 24)), steelMat);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.set(0, ry, radioZ);
      this.root.add(collar);
    }

    // Dual lateral microwave dishes & dipole array crossbars (`y = 126m`, `134m`)
    for (const side of [-1, 1]) {
      const boom = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8)), steelMat);
      boom.rotation.z = Math.PI * 0.5;
      boom.position.set(side * 1.4, radioBaseY + 12.2, radioZ);
      const dish = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.75, 0.2, 0.35, 16)), darkMetalMat);
      dish.rotation.x = Math.PI * 0.5;
      dish.position.set(side * 2.5, radioBaseY + 12.2, radioZ + 0.2);
      this.root.add(boom, dish);
    }

    // Upper needle radio antenna spire rising to `y = 148.5m`
    const upperMast = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.07, 0.24, 15.0, 12)),
      steelMat,
    );
    upperMast.position.set(0, radioBaseY + 26.8, radioZ);
    this.root.add(upperMast);

    // 3 Flashing Red Radio Transmitter Beacons (`y = 124.0`, `134.8`, `148.6m`)
    const addFlashingBeacon = (bx: number, by: number, bz: number, radius: number, haloScale: number, phase: number, speed: number, withLight: boolean) => {
      const bulbMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff161c,
        }),
      );
      const bulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(radius, 12, 10)), bulbMat);
      bulb.position.set(bx, by, bz);
      this.root.add(bulb);

      const haloMat = this.trackMat(
        new THREE.SpriteMaterial({
          map: redGlowTex,
          color: 0xff1c24,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(bx, by, bz);
      halo.scale.set(haloScale, haloScale, 1);
      this.root.add(halo);

      let light: THREE.PointLight | undefined;
      if (withLight) {
        light = new THREE.PointLight(0xff141c, 18, 28);
        light.position.set(bx, by, bz + 0.8);
        this.root.add(light);
      }

      this.radioBeacons.push({ bulbMat, haloMat, halo, light, phase, speed });
    };

    addFlashingBeacon(0, radioBaseY + 10.2, radioZ, 0.24, 4.2, 0.0, 1.35, false);
    addFlashingBeacon(0, radioBaseY + 20.6, radioZ, 0.28, 5.4, 0.35, 1.35, true);
    addFlashingBeacon(0, radioBaseY + 34.4, radioZ, 0.36, 8.2, 0.72, 1.35, true);

    // -------------------------------------------------------------------------
    // 6. HERO CLASSIC BASKETBALL SCOREBOARD: "TAKE THE STAIRS" (`y = 12.18`, `z = -31.8`)
    // -------------------------------------------------------------------------
    const marqueeGroup = new THREE.Group();
    marqueeGroup.name = 'TakeTheStairsMarquee';
    marqueeGroup.position.set(0, topY + 4.9, -31.8);
    marqueeGroup.userData = {
      checkerRole: 'sign',
      supportType: 'mounted',
      heroLabel: 'TAKE THE STAIRS',
      expectedFloorY: topY,
    };

    const marqueeTex = this.createScoreboardTexture('TAKE THE STAIRS', maxAniso);
    this.marqueeMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: STAIRS_MARQUEE_VERT,
        fragmentShader: STAIRS_MARQUEE_FRAG,
        uniforms: {
          uMap: { value: marqueeTex },
          uPhase: { value: 0 },
          uBeat: { value: 0 },
        },
        toneMapped: false,
      }),
    );

    const cabinet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(12.8, 3.72, 0.68)), darkMetalMat);
    const topCrownTruss = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(13.1, 0.24, 0.78)), steelMat);
    topCrownTruss.position.y = 1.94;
    const face = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(12.1, 3.12)), this.marqueeMat);
    face.position.z = 0.35;
    marqueeGroup.add(cabinet, topCrownTruss, face);
    this.root.add(marqueeGroup);

    const marqueeLight = new THREE.PointLight(0xb81018, 9, 18);
    marqueeLight.position.set(0, topY + 5.1, -29.2);
    this.root.add(marqueeLight);

    // -------------------------------------------------------------------------
    // 7. FILLED CITY CANYON: 14 TALL SURROUNDING SKYSCRAPERS MIXING 4 FACADE SETS
    // -------------------------------------------------------------------------
    const towers: { x: number; z: number; w: number; h: number; d: number; matIdx: number }[] = [
      { x: 24, z: -8, w: 14, h: 122, d: 14, matIdx: 0 },
      { x: -24, z: -12, w: 14, h: 126, d: 14, matIdx: 1 },
      { x: 30, z: -28, w: 15, h: 136, d: 15, matIdx: 2 },
      { x: -30, z: -30, w: 15, h: 134, d: 15, matIdx: 3 },
      { x: 28, z: -52, w: 16, h: 142, d: 16, matIdx: 1 },
      { x: -28, z: -54, w: 16, h: 144, d: 16, matIdx: 0 },
      { x: 20, z: -76, w: 18, h: 146, d: 16, matIdx: 3 },
      { x: -20, z: -78, w: 18, h: 144, d: 16, matIdx: 2 },
      { x: 46, z: -42, w: 18, h: 140, d: 18, matIdx: 0 },
      { x: -46, z: -44, w: 18, h: 142, d: 18, matIdx: 1 },
      { x: 44, z: -80, w: 20, h: 148, d: 18, matIdx: 2 },
      { x: -44, z: -82, w: 20, h: 146, d: 18, matIdx: 3 },
      { x: 0, z: -108, w: 24, h: 152, d: 18, matIdx: 0 },
      { x: 28, z: -112, w: 20, h: 142, d: 18, matIdx: 1 },
    ];
    for (let i = 0; i < towers.length; i++) {
      const b = towers[i];
      const mesh = this.createTiledBuildingMesh(
        b.w,
        b.h,
        b.d,
        this.facadeMats[b.matIdx % 4],
        this.roofCapMat,
        `StairsHorizonTower_${i}`,
      );
      mesh.position.set(b.x, streetFloorY + b.h * 0.5, b.z);
      mesh.userData.expectedFloorY = streetFloorY;
      this.root.add(mesh);
      if (i < 8) {
        addRedGlowSprite(b.x, streetFloorY + b.h + 1.2, b.z, 2.8);
      }
    }

    // -------------------------------------------------------------------------
    // 8. HEAVY NOIR RAIN STREAKS AROUND STAIRWELL, SKYSCRAPER & ROOFTOP
    // -------------------------------------------------------------------------
    const rainCount = 720;
    const rainGeo = this.trackGeo(new THREE.PlaneGeometry(0.030, 1.75));
    const rainTex = this.createRainStreakFallbackTexture();
    this.rainMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: rainTex,
        color: 0xcbd8e6,
        transparent: true,
        opacity: 0.54,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, rainCount);
    this.rainMesh.name = 'StairsHeavyRain';
    this.rainMesh.frustumCulled = false;
    const rRng = seededRand(2788);
    this.rainSlots = [];
    for (let i = 0; i < rainCount; i++) {
      this.rainSlots.push({
        x: (rRng() - 0.5) * 48,
        y: rRng() * 145,
        z: 6 - rRng() * 56,
        speed: 18 + rRng() * 14,
        scaleY: 0.9 + rRng() * 0.75,
      });
    }
    this.root.add(this.rainMesh);

    // -------------------------------------------------------------------------
    // 9. ANIMATED CROWD ON ROOFTOP TERRACE
    // -------------------------------------------------------------------------
    this.instancedCrowd = new InstancedCrowdSystem();
    const crowdSpecs: CrowdPersonSpec[] = [];
    for (let i = 0; i < 20; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      crowdSpecs.push({
        x: side * (5.2 + (row % 3) * 1.4),
        y: topY,
        z: -20.5 - row * 1.15,
        rotY: side > 0 ? -Math.PI * 0.45 : Math.PI * 0.45,
        mode: row % 3 === 0 ? 'walk' : 'cheer',
        walkSpan: 0.9,
        foreground: i < 6,
      });
    }
    this.crowdSpecCount = crowdSpecs.length;
    this.instancedCrowd.setCrowd(crowdSpecs);
    this.root.add(this.instancedCrowd.group);
    this.root.add(this.peopleContainer);
    this.syncAssets(assets);
  }

  public getCrowdCount(): number {
    return this.crowdSpecCount + this.peopleSlots.length;
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private rebuildEmpireSummit(assets: AssetStore): void {
    const empSig = [
      assets.empireStudio.glb ? 'glb' : '',
      assets.empireStudio.maskName ?? '',
      assets.empireStudio.alphaName ?? '',
    ].join('|');
    if (empSig === this.builtEmpireAssetSig && this.empireSummitMount.children.length > 0) return;
    this.builtEmpireAssetSig = empSig;

    while (this.empireSummitMount.children.length > 0) {
      this.empireSummitMount.remove(this.empireSummitMount.children[0]);
    }
    const stillLogo = buildStillEmpireLogoModel(
      assets,
      this.empireFrontMat,
      this.empireSideMat,
      (g) => this.trackGeo(g),
    );
    this.empireSummitMount.add(stillLogo);
  }

  private syncAssets(assets: AssetStore): void {
    this.rebuildEmpireSummit(assets);

    const pbrKeys = Object.keys(assets.pbrTextures || {}).sort().join(',');
    const sig = [
      assets.crowdGlbs.map((c) => c.filename).join(','),
      assets.skyTextures.map((s) => s.filename).join(','),
      assets.skylineTextures.map((s) => s.filename).join(','),
      assets.spriteTextures.map((s) => s.filename).join(','),
      pbrKeys,
    ].join('|');
    if (sig === this.lastAssetSig) return;
    this.lastAssetSig = sig;

    // 1) Wire storm sky domes (kloofendal + kloppenheim07) & dark skylines
    if (this.skyDomeMat) {
      const sky1 =
        assets.skyTextures.find((s) => /kloofendal|storm/i.test(s.filename)) ?? assets.skyTextures[0];
      const sky2 =
        assets.skyTextures.find((s) => /kloppenheim|night/i.test(s.filename) && s !== sky1) ??
        assets.skyTextures[1];
      if (sky1?.texture) {
        sky1.texture.wrapS = THREE.RepeatWrapping;
        sky1.texture.wrapT = THREE.ClampToEdgeWrapping;
        sky1.texture.rotation = 0;
        sky1.texture.needsUpdate = true;
        this.skyDomeMat.uniforms.uSkyTex.value = sky1.texture;
        this.skyDomeMat.uniforms.uHasSkyTex.value = 1;
      } else {
        this.skyDomeMat.uniforms.uHasSkyTex.value = 0;
      }
      if (sky2?.texture) {
        sky2.texture.wrapS = THREE.RepeatWrapping;
        sky2.texture.wrapT = THREE.ClampToEdgeWrapping;
        sky2.texture.rotation = 0;
        sky2.texture.needsUpdate = true;
        this.skyDomeMat.uniforms.uSkyTex2.value = sky2.texture;
        this.skyDomeMat.uniforms.uHasSkyTex2.value = 1;
      } else {
        this.skyDomeMat.uniforms.uHasSkyTex2.value = 0;
      }
      this.skyDomeMat.needsUpdate = true;
    }

    if (this.skylineRingMat && this.skylineRingMesh) {
      const skyline =
        assets.skylineTextures.find((s) => /manila|guangzhou/i.test(s.filename)) ??
        assets.skylineTextures[0];
      if (skyline?.texture) {
        skyline.texture.wrapS = THREE.RepeatWrapping;
        skyline.texture.wrapT = THREE.ClampToEdgeWrapping;
        skyline.texture.repeat.set(3, 1);
        skyline.texture.rotation = 0;
        skyline.texture.needsUpdate = true;
        this.skylineRingMat.map = skyline.texture;
        this.skylineRingMat.needsUpdate = true;
        this.skylineRingMesh.visible = true;
      } else {
        this.skylineRingMesh.visible = false;
      }
    }

    // 2) Wire all 4 intro facade PBR sets (009, 017, 013, 024a)
    const pbrEntries = Object.values(assets.pbrTextures || {});
    const facadeIds = ['009', '017', '013', '024a'];
    for (let f = 0; f < this.facadeMats.length; f++) {
      const mat = this.facadeMats[f];
      const fid = facadeIds[f];
      const diff =
        pbrEntries.find((e) => e.key.includes('facade') && e.key.includes(fid) && !/(normal|rough|metal|ao|bump)/.test(e.key))?.texture ??
        pbrEntries.filter((e) => /facade|building/.test(e.key) && !/(normal|rough|metal|ao|bump)/.test(e.key))[f]?.texture;
      const norm =
        pbrEntries.find((e) => e.key.includes('facade') && e.key.includes(fid) && /(normal|_nor|_nrm)/.test(e.key))?.texture;
      const rough =
        pbrEntries.find((e) => e.key.includes('facade') && e.key.includes(fid) && /(rough|_rgh)/.test(e.key))?.texture;
      if (diff) {
        diff.wrapS = THREE.RepeatWrapping;
        diff.wrapT = THREE.RepeatWrapping;
        diff.rotation = 0;
        diff.needsUpdate = true;
        mat.map = diff;
        mat.emissiveMap = diff;
        mat.emissiveIntensity = 0.45;
      }
      if (norm) {
        norm.wrapS = THREE.RepeatWrapping;
        norm.wrapT = THREE.RepeatWrapping;
        norm.rotation = 0;
        mat.normalMap = norm;
      }
      if (rough) {
        rough.wrapS = THREE.RepeatWrapping;
        rough.wrapT = THREE.RepeatWrapping;
        rough.rotation = 0;
        mat.roughnessMap = rough;
      }
      mat.needsUpdate = true;
    }

    // 3) Wire concrete / asphalt PBR maps
    const concreteDiff = pbrEntries.find(
      (p) => /(concrete|s15-concrete-panels)/.test(p.key) && !/(normal|rough|bump|ao)/.test(p.key),
    )?.texture;
    const concreteNorm = pbrEntries.find(
      (p) => /(concrete|pavement)/.test(p.key) && /(normal|_nor|_nrm)/.test(p.key),
    )?.texture;
    if (concreteDiff && this.concreteMat) {
      concreteDiff.wrapS = THREE.RepeatWrapping;
      concreteDiff.wrapT = THREE.RepeatWrapping;
      concreteDiff.rotation = 0;
      this.concreteMat.map = concreteDiff;
      this.concreteMat.needsUpdate = true;
    }
    if (concreteNorm && this.concreteMat) {
      concreteNorm.wrapS = THREE.RepeatWrapping;
      concreteNorm.wrapT = THREE.RepeatWrapping;
      concreteNorm.rotation = 0;
      this.concreteMat.normalMap = concreteNorm;
      this.concreteMat.needsUpdate = true;
    }
    const asphaltDiff = pbrEntries.find(
      (p) => /(dark-asphalt|asphalt|road)/.test(p.key) && !/(normal|rough|bump|ao)/.test(p.key),
    )?.texture;
    if (asphaltDiff && this.streetAsphaltMat) {
      asphaltDiff.wrapS = THREE.RepeatWrapping;
      asphaltDiff.wrapT = THREE.RepeatWrapping;
      asphaltDiff.repeat.set(8, 8);
      asphaltDiff.rotation = 0;
      this.streetAsphaltMat.map = asphaltDiff;
      this.streetAsphaltMat.needsUpdate = true;
    }

    // 4) Wire sprite-rain-streak-trace-01.png + sprite-red-glow-dark.png
    const rainSprite = assets.spriteTextures.find((s) => /rain[-_ ]?streak/i.test(s.filename))?.texture;
    if (rainSprite && this.rainMat) {
      rainSprite.rotation = 0;
      this.rainMat.map = rainSprite;
      this.rainMat.needsUpdate = true;
    }
    const redGlowSprite = assets.spriteTextures.find((s) => /red[-_ ]?glow/i.test(s.filename))?.texture;
    if (redGlowSprite && this.redGlowMat) {
      redGlowSprite.rotation = 0;
      this.redGlowMat.map = redGlowSprite;
      this.redGlowMat.needsUpdate = true;
    }

    // 5) Wire GLB people
    while (this.peopleContainer.children.length > 0) this.peopleContainer.remove(this.peopleContainer.children[0]);
    this.peopleSlots = [];
    if (assets.crowdGlbs.length > 0) {
      const spots: [number, number, number, number][] = [
        [-7.0, 7.28, -24.5, 0.55],
        [7.0, 7.28, -25.2, -0.52],
        [-5.8, 7.28, -28.0, 0.28],
        [6.0, 7.28, -28.4, -0.25],
        [-8.4, 7.28, -22.0, 0.42],
        [8.2, 7.28, -22.4, -0.44],
      ];
      for (let i = 0; i < spots.length; i++) {
        const [px, py, pz, ry] = spots[i];
        const inst = cloneSkeleton(assets.crowdGlbs[i % assets.crowdGlbs.length].scene) as THREE.Group;
        const wrap = new THREE.Group();
        wrap.add(inst);
        wrap.position.set(px, py, pz);
        wrap.rotation.y = ry;
        this.peopleContainer.add(wrap);
        this.peopleSlots.push({ grp: wrap, baseY: py, phase: i * 1.1 });
      }
    }
  }

  public update(
    song: SongState,
    _dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const t = song.time;
    const cyc = ((t % STAIRS_CYCLE_SEC) + STAIRS_CYCLE_SEC) % STAIRS_CYCLE_SEC;

    if (this.skyDomeMat) {
      this.skyDomeMat.uniforms.uTime.value = t;
    }

    if (this.marqueeMat) {
      // Continuous animated classic scoreboard flashing phase
      this.marqueeMat.uniforms.uPhase.value = cyc;
      this.marqueeMat.uniforms.uBeat.value = song.beatPulse;
    }

    this.middleTowerTimeUniform.value = t;

    // Pulse red aviation & broadcast transmitter beacons at the top of the spire
    for (let i = 0; i < this.radioBeacons.length; i++) {
      const b = this.radioBeacons[i];
      const strobePhase = (((t * b.speed + b.phase) % 1.0) + 1.0) % 1.0;
      const doublePulse =
        Math.exp(-Math.pow((strobePhase - 0.14) * 14.0, 2.0)) +
        0.82 * Math.exp(-Math.pow((strobePhase - 0.34) * 14.0, 2.0));
      const amp = 0.12 + 0.88 * clamp01(doublePulse);
      b.bulbMat.color.setRGB(0.28 + 0.72 * amp, 0.03 * amp, 0.04 * amp);
      b.haloMat.opacity = 0.15 + 0.85 * amp;
      const hs = (i === 2 ? 8.5 : i === 1 ? 5.6 : 4.2) * (0.55 + 0.65 * amp);
      b.halo.scale.set(hs, hs, 1);
      if (b.light) {
        b.light.intensity = 4 + 22 * amp;
      }
    }

    // Update falling heavy rain streaks across entire skyscraper & radio mast height
    if (this.rainMesh) {
      for (let i = 0; i < this.rainSlots.length; i++) {
        const r = this.rainSlots[i];
        const y = 140 - ((r.y + t * r.speed) % 146);
        this.rainDummy.position.set(r.x, y, r.z);
        this.rainDummy.rotation.set(0, 0, -0.10);
        this.rainDummy.scale.set(1, r.scaleY, 1);
        this.rainDummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, this.rainDummy.matrix);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }

    this.instancedCrowd.setShowForeground(assets.crowdGlbs.length === 0);
    this.instancedCrowd.update(t, song.beatPulse);
    for (const p of this.peopleSlots) {
      p.grp.position.y = p.baseY + Math.max(0, Math.sin(t * 4.2 + p.phase)) * 0.05;
    }

    if (this.camRef) {
      if (this.camRef.far < 1150) {
        this.camRef.far = 1150;
      }
      if (cyc < 11.5) {
        // 0..11.5s: Monumental upward stair climb looking past wet treads & colonnade up the skyscraper facade
        const u = cyc / 11.5;
        const stepBob = Math.sin(cyc * 7.2) * 0.036;
        const swayX = Math.sin(cyc * 1.35) * 0.14;
        const camZ = THREE.MathUtils.lerp(0.8, -16.8, u);
        const camY = THREE.MathUtils.lerp(2.1, 8.95, u) + stepBob;
        this.camRef.position.set(swayX, camY, camZ);
        this.camRef.lookAt(0.24 * Math.sin(u * Math.PI), camY + 3.4, camZ - 9.0);
        this.camRef.rotateZ(THREE.MathUtils.degToRad(Math.sin(u * Math.PI * 2.0) * 4.2));
        this.camRef.fov = 56;
      } else {
        // 11.5..24.0s: Wide crane-back & upward tilt framing skinny TAKE THE STAIRS, engraved EMPIRE facade,
        // the supertall pure-black white-office tower, AND flashing red radio mast against the storm clouds!
        const u = clamp01((cyc - 11.5) / 12.5);
        const ease = smoothstep(0.0, 0.72, u);
        const camZ = THREE.MathUtils.lerp(-16.8, 22.0, ease);
        const camY = THREE.MathUtils.lerp(8.95, 10.5, ease) + Math.sin(t * 0.75) * 0.025;
        const lookY = THREE.MathUtils.lerp(16.0, 44.5, ease);
        const lookZ = THREE.MathUtils.lerp(-32.2, -37.5, ease);
        this.camRef.position.set(Math.sin(t * 0.35) * 0.14, camY, camZ);
        this.camRef.lookAt(0, lookY, lookZ);
        this.camRef.fov = THREE.MathUtils.lerp(56, 72, ease);
      }
      this.camRef.updateProjectionMatrix();

      if (this.skyDomeMesh) {
        this.skyDomeMesh.position.set(this.camRef.position.x, 0, this.camRef.position.z);
      }
      if (this.skylineRingMesh) {
        this.skylineRingMesh.position.set(this.camRef.position.x, 28, this.camRef.position.z);
      }
    }

    return {
      cameraOverride: true,
      focusDistance: cyc < 11.5 ? 7.0 : 32.0,
      aperture: 0.06,
      exposure: 1.12,
      starburstBoost: 0,
    };
  }

  private createTiledBuildingMesh(
    w: number,
    h: number,
    d: number,
    sideMat: THREE.Material,
    roofMat: THREE.Material,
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
    const mesh = new THREE.Mesh(geo, [sideMat, roofMat]);
    mesh.name = name;
    mesh.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true };
    return mesh;
  }

  private createScoreboardTexture(text: string, maxAniso: number): THREE.CanvasTexture {
    const W = 1536;
    const H = 384;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    const mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    const mctx = mask.getContext('2d')!;

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.rotation = 0;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);

    const drawScoreboard = () => {
      if (this.disposed) return;
      ctx.fillStyle = '#060102';
      ctx.fillRect(0, 0, W, H);

      // Classic basketball scoreboard inner dark amber/crimson panel trim lines
      ctx.strokeStyle = 'rgba(200, 30, 18, 0.22)';
      ctx.lineWidth = 4;
      ctx.strokeRect(24, 24, W - 48, H - 48);

      mctx.fillStyle = '#000';
      mctx.fillRect(0, 0, W, H);
      mctx.fillStyle = '#fff';
      mctx.textAlign = 'center';
      mctx.textBaseline = 'middle';
      // Crisp tall, skinny digital scoreboard typography matching the other marquee signs
      mctx.save();
      mctx.translate(W * 0.5, H * 0.52);
      mctx.scale(0.74, 1.24);
      mctx.font = '400 110px "IBM Plex Mono", monospace';
      mctx.fillText(text, 0, 0, (W - 140) / 0.74);
      mctx.restore();

      const px = mctx.getImageData(0, 0, W, H).data;
      const step = 4;
      for (let y = 4; y < H - 4; y += step) {
        for (let x = 4; x < W - 4; x += step) {
          const lit = px[(y * W + x) * 4] > 96;
          if (lit) {
            ctx.fillStyle = 'rgba(255, 42, 16, 0.34)';
            ctx.beginPath();
            ctx.arc(x, y, 2.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ff2a12';
            ctx.beginPath();
            ctx.arc(x, y, 1.65, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffae48';
            ctx.beginPath();
            ctx.arc(x, y, 0.72, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = '#140506';
            ctx.beginPath();
            ctx.arc(x, y, 0.95, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      tex.needsUpdate = true;
    };

    drawScoreboard();
    this.scoreboardRedraw = drawScoreboard;
    return tex;
  }

  private createBlankTex(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 4;
    cv.height = 4;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#08090c';
    c.fillRect(0, 0, 4, 4);
    const t = new THREE.CanvasTexture(cv);
    this.disposableTexs.push(t);
    return t;
  }

  private createRainStreakFallbackTexture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 16;
    cv.height = 128;
    const c = cv.getContext('2d')!;
    const g = c.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(210,225,240,0)');
    g.addColorStop(0.45, 'rgba(210,225,240,0.88)');
    g.addColorStop(1, 'rgba(210,225,240,0)');
    c.fillStyle = g;
    c.fillRect(5, 0, 6, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createFallbackRedGlowTexture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const c = cv.getContext('2d')!;
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,40,36,0.95)');
    g.addColorStop(0.4, 'rgba(180,10,16,0.45)');
    g.addColorStop(1, 'rgba(40,0,4,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createWetAsphaltFallbackTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#07080b';
    c.fillRect(0, 0, 512, 512);
    const rng = seededRand(2744);
    for (let i = 0; i < 2400; i++) {
      c.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.22)';
      c.fillRect(rng() * 512, rng() * 512, 2 + rng() * 4, 2 + rng() * 4);
    }
    c.fillStyle = 'rgba(216, 136, 42, 0.28)';
    c.fillRect(252, 0, 8, 512);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createConcreteStairTexture(maxAniso: number): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
  } {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = 512;
    bcv.height = 512;
    const bc = bcv.getContext('2d')!;

    c.fillStyle = '#15171c';
    c.fillRect(0, 0, 512, 512);
    bc.fillStyle = '#808080';
    bc.fillRect(0, 0, 512, 512);
    const rng = seededRand(2701);
    for (let i = 0; i < 2200; i++) {
      const bright = i % 3 === 0;
      c.fillStyle = bright ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.18)';
      const px = rng() * 512;
      const py = rng() * 512;
      const pw = 2 + rng() * 6;
      const ph = 2 + rng() * 4;
      c.fillRect(px, py, pw, ph);
      bc.fillStyle = bright ? '#a8a8a8' : '#525252';
      bc.fillRect(px, py, pw, ph);
    }
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createBrickWallTexture(maxAniso: number): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
  } {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = 512;
    bcv.height = 512;
    const bc = bcv.getContext('2d')!;

    c.fillStyle = '#0e0f13';
    c.fillRect(0, 0, 512, 512);
    bc.fillStyle = '#404040';
    bc.fillRect(0, 0, 512, 512);

    const rng = seededRand(2702);
    for (let row = 0; row < 16; row++) {
      const y = row * 32;
      const off = (row % 2) * 32;
      for (let col = -1; col < 9; col++) {
        const shade = 16 + Math.floor(rng() * 14);
        c.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade})`;
        c.fillRect(col * 64 + off + 2, y + 2, 60, 28);
        bc.fillStyle = `rgb(${145 + shade}, ${145 + shade}, ${145 + shade})`;
        bc.fillRect(col * 64 + off + 2, y + 2, 60, 28);
      }
    }
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(4, 2);
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(4, 2);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createObsidianOfficeTowerTextures(
    maxAniso: number,
  ): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
    const W = 512;
    const H = 1024;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d')!;
    const ecv = document.createElement('canvas');
    ecv.width = W;
    ecv.height = H;
    const ec = ecv.getContext('2d')!;

    // Pure pitch-black architectural stone/glass facade base
    c.fillStyle = '#010102';
    c.fillRect(0, 0, W, H);
    ec.fillStyle = '#000000';
    ec.fillRect(0, 0, W, H);

    // Subtle dark architectural spandrel & vertical mullion lines
    c.fillStyle = '#060709';
    for (let x = 0; x <= W; x += 64) c.fillRect(x, 0, 5, H);
    for (let y = 0; y <= H; y += 32) c.fillRect(0, y, W, 4);

    const rng = seededRand(2799);
    // 32 corporate floors x 8 office window bays per tile — crisp white windows + business office details
    const rows = 32;
    const cols = 8;
    const padX = 8;
    const padY = 6;
    const winW = W / cols - padX * 2; // 48px
    const winH = H / rows - padY * 2; // 20px

    for (let r = 0; r < rows; r++) {
      // Teaming office clusters (approx 72% busy lit corporate offices, 28% dark black-glass rooms)
      const floorLitBias = 0.60 + 0.30 * Math.sin(r * 0.9);
      for (let col = 0; col < cols; col++) {
        const wx = col * (W / cols) + padX;
        const wy = r * (H / rows) + padY;
        const litRoll = rng();
        if (litRoll > floorLitBias) {
          c.fillStyle = '#020204';
          c.fillRect(wx, wy, winW, winH);
          continue;
        }

        // Cool crisp fluorescent corporate white shades (strictly white/ice-white, no orange/purple)
        const tint = rng();
        const bgCol = tint < 0.45 ? '#ffffff' : tint < 0.78 ? '#eef3fa' : '#dce6f4';
        const emCol = tint < 0.45 ? '#f8fbff' : tint < 0.78 ? '#dce6f5' : '#b8c8dc';

        c.fillStyle = bgCol;
        c.fillRect(wx, wy, winW, winH);
        ec.fillStyle = emCol;
        ec.fillRect(wx, wy, winW, winH);

        // Business office ceiling fluorescent strip brightness at top of bay
        c.fillStyle = '#ffffff';
        c.fillRect(wx + 2, wy + 1, winW - 4, 3);
        ec.fillStyle = '#ffffff';
        ec.fillRect(wx + 2, wy + 1, winW - 4, 3);

        // Crisp vertical window transom divider
        const midX = wx + Math.floor(winW * 0.5);
        c.fillStyle = '#0a0b0e';
        c.fillRect(midX, wy, 2, winH);
        ec.fillStyle = '#050608';
        ec.fillRect(midX, wy, 2, winH);

        // Business office silhouettes (desks, monitors, blinds, office workers)
        const officeType = rng();
        if (officeType < 0.38) {
          // Executive desk + glowing dual workstation silhouette
          c.fillStyle = '#181c24';
          c.fillRect(wx + 5, wy + winH - 7, winW - 10, 7);
          c.fillRect(wx + 12, wy + winH - 12, 8, 5);
          ec.fillStyle = '#38404d';
          ec.fillRect(wx + 5, wy + winH - 7, winW - 10, 7);
          ec.fillRect(wx + 12, wy + winH - 12, 8, 5);
          if (rng() > 0.45) {
            // Subtle standing office person silhouette
            c.fillRect(wx + 31, wy + winH - 14, 5, 14);
            ec.fillRect(wx + 31, wy + winH - 14, 5, 14);
          }
        } else if (officeType < 0.72) {
          // Office horizontal venetian blinds upper strip + conference desk
          c.fillStyle = 'rgba(20, 24, 32, 0.35)';
          c.fillRect(wx + 1, wy + 4, winW - 2, 2);
          c.fillRect(wx + 1, wy + 8, winW - 2, 1.5);
          c.fillStyle = '#1c222c';
          c.fillRect(wx + 8, wy + winH - 6, winW - 16, 6);
          ec.fillStyle = '#485260';
          ec.fillRect(wx + 8, wy + winH - 6, winW - 16, 6);
        } else {
          // Two busy cubicle silhouettes working late
          c.fillStyle = '#181d26';
          c.fillRect(wx + 4, wy + winH - 8, 14, 8);
          c.fillRect(wx + 28, wy + winH - 8, 14, 8);
          ec.fillStyle = '#3e4856';
          ec.fillRect(wx + 4, wy + winH - 8, 14, 8);
          ec.fillRect(wx + 28, wy + winH - 8, 14, 8);
        }
      }
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.rotation = 0;
    map.anisotropy = maxAniso;

    const emissiveMap = new THREE.CanvasTexture(ecv);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.rotation = 0;
    emissiveMap.anisotropy = maxAniso;

    this.disposableTexs.push(map, emissiveMap);
    return { map, emissiveMap };
  }

  private createExteriorTowerTexture(
    maxAniso: number,
    variant: number,
  ): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 1024;
    const c = cv.getContext('2d')!;
    const ecv = document.createElement('canvas');
    ecv.width = 512;
    ecv.height = 1024;
    const ec = ecv.getContext('2d')!;

    const baseBg = ['#090b10', '#0e0a0b', '#070a0f', '#0b0d12'][variant % 4];
    c.fillStyle = baseBg;
    c.fillRect(0, 0, 512, 1024);
    ec.fillStyle = '#000000';
    ec.fillRect(0, 0, 512, 1024);

    // Architectural vertical steel piers between window bays
    for (const px of [0, 122, 248, 374, 496]) {
      c.fillStyle = 'rgba(255, 255, 255, 0.045)';
      c.fillRect(px, 0, 12, 1024);
    }

    const rng = seededRand(2703 + variant * 137);
    const palette = [
      ['#ffd584', '#dce6f2', '#c8202a', '#0a0c10'],
      ['#ffb85c', '#9ec0db', '#a8141e', '#090a0e'],
      ['#dce6f2', '#ffd278', '#d62828', '#08090d'],
      ['#e0ecff', '#d48628', '#9e0b18', '#0a0b0f'],
    ][variant % 4];

    for (let r = 0; r < 16; r++) {
      for (let col = 0; col < 5; col++) {
        const wx = 32 + col * 92;
        const wy = 28 + r * 60;
        const pick = palette[Math.floor(rng() * palette.length)];
        c.fillStyle = pick;
        c.fillRect(wx, wy, 56, 38);
        if (!pick.startsWith('#0')) {
          ec.fillStyle = pick;
          ec.fillRect(wx, wy, 56, 38);
        }
      }
    }
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.rotation = 0;
    map.anisotropy = maxAniso;

    const emissiveMap = new THREE.CanvasTexture(ecv);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.rotation = 0;
    emissiveMap.anisotropy = maxAniso;

    this.disposableTexs.push(map, emissiveMap);
    return { map, emissiveMap };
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
    this.scoreboardRedraw = null;
    if (this.camRef) {
      this.camRef.far = this.origCamFar;
      this.camRef.updateProjectionMatrix();
    }
    this.instancedCrowd?.dispose();
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
