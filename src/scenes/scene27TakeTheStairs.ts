import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { InstancedCrowdSystem, CrowdPersonSpec } from '../engine/instancedCrowd';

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

    vec3 zenithCol = vec3(0.010, 0.012, 0.016);
    vec3 cloudDark = vec3(0.048, 0.055, 0.068);
    vec3 cloudSilver = vec3(0.20, 0.23, 0.28);
    vec3 crimsonGlow = vec3(0.38, 0.022, 0.026);

    float horizonBand = exp(-abs(dir.y - 0.04) * 4.2);
    float redRimMask = horizonBand * (0.45 + 0.55 * n1) + smoothstep(0.03, 0.34, elev) * (1.0 - strata) * 0.24;
    vec3 col = mix(zenithCol, cloudDark, strata * smoothstep(-0.04, 0.14, dir.y));
    col = mix(col, cloudSilver, wisps * 0.86 * smoothstep(0.01, 0.25, elev));
    col += crimsonGlow * redRimMask;

    float flashTick = pow(max(0.0, sin(uTime * 0.92) * sin(uTime * 2.41 + 0.7)), 12.0);
    col += vec3(0.42, 0.46, 0.54) * flashTick * wisps * smoothstep(0.04, 0.48, elev);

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
      vec3 stormRgb = mix(vec3(0.016, 0.018, 0.022), vec3(0.24, 0.27, 0.32), cloudPeak);
      stormRgb += crimsonGlow * (horizonBand * 0.88 + (1.0 - cloudPeak) * smoothstep(0.0, 0.32, elev) * 0.35);
      col = mix(col, stormRgb, smoothstep(-0.10, 0.22, dir.y) * 0.86);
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
    // 0.0..2.2s crisp double-blink + horizontal scan ripple, then steady readable HOLD
    float introBlend = 1.0 - smoothstep(1.8, 2.5, uPhase);
    float cyc = fract(uPhase * 1.45);
    float blink = mix(1.0, step(0.18, cyc) * 0.85 + 0.25, introBlend);
    float ripple = mix(1.0, 0.72 + 0.36 * sin(vUv.x * 16.0 - uPhase * 10.5), introBlend);

    vec4 tex = texture2D(uMap, vUv);
    vec2 cell = fract(vUv * vec2(128.0, 32.0)) - 0.5;
    float dotMask = smoothstep(0.52, 0.20, length(cell));
    float energy = max(tex.r, max(tex.g * 0.55, tex.b * 0.35)) * (0.45 + 0.55 * dotMask);

    float lit = smoothstep(0.06, 0.20, energy);
    vec3 cabinet = vec3(0.018, 0.004, 0.005);
    vec3 led = vec3(1.0, 0.075, 0.03) * energy * (1.05 + 0.14 * uBeat) * blink * ripple;
    vec3 col = mix(cabinet, led, lit);

    float border = step(vUv.x, 0.018) + step(0.982, vUv.x) + step(vUv.y, 0.055) + step(0.945, vUv.y);
    if (border > 0.5) {
      float idx = floor(vUv.x * 48.0) + floor(vUv.y * 14.0);
      float chase = step(0.35, fract(idx / 3.0 - uPhase * 4.2));
      col = max(col, vec3(0.95, 0.08, 0.025) * chase);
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
 * 27. UP THE STAIRS — Heavy Rain-Slicked Urban Ascent + Freakish Storm Sky + Crisp Red Digital Marquee
 *
 *   0.0 .. 12.0s : Monumental wet concrete & dark brick sky-stairwell rising above wet asphalt city blocks,
 *                  overlooking mixed 4-facade PBR towers and stormy crimson clouds overhead
 *  12.0 .. 24.0s : Rooftop portico arrival framing "UP THE STAIRS" digital marquee whole & uncropped
 *                  beneath the towering skyscrapers and freakish layered storm sky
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

  private facadeMats: THREE.MeshStandardMaterial[] = [];
  private concreteMat!: THREE.MeshPhysicalMaterial;
  private wallMat!: THREE.MeshStandardMaterial;
  private streetAsphaltMat!: THREE.MeshStandardMaterial;
  private roofCapMat!: THREE.MeshStandardMaterial;
  private rainMat!: THREE.MeshBasicMaterial;
  private rainMesh!: THREE.InstancedMesh;
  private rainSlots: RainDropSlot[] = [];
  private rainDummy = new THREE.Object3D();
  private redGlowSprites: THREE.Sprite[] = [];
  private redGlowMat!: THREE.SpriteMaterial;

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
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 420;
    camera.fov = 48;
    camera.updateProjectionMatrix();

    // Dark obsidian / deep red world matching Scene 24 (zero purple anywhere)
    scene.background = new THREE.Color(0x040406);
    scene.fog = new THREE.FogExp2(0x050406, 0.0052);
    scene.add(this.root);

    this.peopleSlots = [];
    this.facadeMats = [];
    this.redGlowSprites = [];
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    document.fonts?.ready.then(() => {
      if (this.disposed) return;
      this.scoreboardRedraw?.();
    });

    // Cool obsidian moonlight + blood-crimson urban bounce
    this.root.add(new THREE.HemisphereLight(0x4a5566, 0x09080a, 0.9));
    const moonKey = new THREE.DirectionalLight(0xcdd6e4, 1.05);
    moonKey.position.set(18, 42, -16);
    this.root.add(moonKey);
    const crimsonBounce = new THREE.DirectionalLight(0xa40b16, 0.95);
    crimsonBounce.position.set(-16, 20, -28);
    this.root.add(crimsonBounce);

    const blankTex = this.createBlankTex();

    // -------------------------------------------------------------------------
    // 1. FREAKISH LAYERED STORM SKY DOME + FAR DARK SKYLINES (VISIBLE IN FRAME)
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
      this.trackGeo(new THREE.SphereGeometry(260, 40, 26)),
      this.skyDomeMat,
    );
    this.skyDomeMesh.name = 'StairsStormSky';
    this.skyDomeMesh.position.set(0, 0, -18);
    this.root.add(this.skyDomeMesh);

    this.skylineRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb84048,
        transparent: true,
        opacity: 0.72,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.skylineRingMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(185, 185, 74, 48, 1, true)),
      this.skylineRingMat,
    );
    this.skylineRingMesh.name = 'StairsSkylineRing';
    this.skylineRingMesh.position.set(0, 26, -24);
    this.skylineRingMesh.visible = false;
    this.root.add(this.skylineRingMesh);

    // -------------------------------------------------------------------------
    // 2. WET CONCRETE, DARK BRICK, WET ASPHALT & GLOSSY PUDDLES
    // -------------------------------------------------------------------------
    const concreteTex = this.createConcreteStairTexture(maxAniso);
    this.concreteMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: concreteTex,
        roughness: 0.42,
        metalness: 0.18,
        clearcoat: 0.65,
        clearcoatRoughness: 0.12,
        reflectivity: 0.92,
      }),
    );
    const brickTex = this.createBrickWallTexture(maxAniso);
    this.wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: brickTex,
        roughness: 0.84,
        metalness: 0.12,
      }),
    );
    const wetAsphaltTex = this.createWetAsphaltFallbackTexture(maxAniso);
    this.streetAsphaltMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: wetAsphaltTex,
        roughness: 0.22,
        metalness: 0.28,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      }),
    );
    const puddleMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0b0d12,
        roughness: 0.03,
        metalness: 0.68,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        reflectivity: 1.0,
        transparent: true,
        opacity: 0.72,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x262a32, metalness: 0.86, roughness: 0.24 }),
    );
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0d0f13, metalness: 0.72, roughness: 0.34 }),
    );
    const sconceGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xd0121e }));
    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x090a0d, roughness: 0.9, metalness: 0.14 }),
    );

    const redGlowTex = this.createFallbackRedGlowTexture();
    this.redGlowMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: redGlowTex,
        color: 0xd81824,
        transparent: true,
        opacity: 0.75,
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

    // Wet asphalt avenue sprawling beneath & beside the monumental staircase (`y = -8`)
    const lowerStreet = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(160, 180)),
      this.streetAsphaltMat,
    );
    lowerStreet.rotation.x = -Math.PI * 0.5;
    lowerStreet.position.set(0, -8.0, -44);
    this.root.add(lowerStreet);

    // -------------------------------------------------------------------------
    // 3. MONUMENTAL OPEN-AIR STAIRWELL ASCENT (`z: 0 -> -18.2`, rising `0 -> 7.28m`)
    // Left: colonnade piers & wet brick parapet; Right & overhead: wide open to storm sky & skyline!
    // -------------------------------------------------------------------------
    const stepCount = 28;
    const stepRun = 0.65;
    const stepRise = 0.26;
    for (let i = 0; i < stepCount; i++) {
      const sz = -i * stepRun;
      const sy = i * stepRise;
      const tread = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.6, 0.15, stepRun + 0.04)),
        this.concreteMat,
      );
      tread.position.set(0, sy + 0.075, sz);
      const nosing = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.6, 0.04, 0.06)),
        steelMat,
      );
      nosing.position.set(0, sy + 0.15, sz + stepRun * 0.5);
      const riser = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.56, stepRise + 0.14, 0.1)),
        darkMetalMat,
      );
      riser.position.set(0, sy - stepRise * 0.3, sz + stepRun * 0.45);
      this.root.add(tread, nosing, riser);

      if (i % 5 === 2) {
        const puddle = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.1, 0.42)), puddleMat);
        puddle.rotation.x = -Math.PI * 0.5;
        puddle.position.set((i % 2 === 0 ? -0.9 : 0.9), sy + 0.154, sz);
        this.root.add(puddle);
      }
    }

    // Steel handrails + balusters along both edges of the stairs
    const stairLen = Math.hypot(stepCount * stepRun, stepCount * stepRise);
    const stairSlope = Math.atan2(stepCount * stepRise, stepCount * stepRun);
    for (const sideX of [-2.6, 2.6]) {
      const rail = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.08, 0.07, stairLen + 1.2)),
        steelMat,
      );
      rail.position.set(sideX, stepCount * stepRise * 0.5 + 1.05, -stepCount * stepRun * 0.5);
      rail.rotation.x = stairSlope;
      this.root.add(rail);

      for (let b = 0; b <= stepCount; b += 2) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 1.05, 0.06)), darkMetalMat);
        post.position.set(sideX, b * stepRise + 0.52, -b * stepRun);
        this.root.add(post);
      }
    }

    // Left brick balustrade + colonnade piers with crimson sconces (open at top so storm clouds fill upper frame)
    const leftParapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 4.2, 22.0)), this.wallMat);
    leftParapet.position.set(-3.05, 1.8, -9.2);
    leftParapet.rotation.x = stairSlope * 0.42;
    const rightParapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 4.2, 22.0)), this.wallMat);
    rightParapet.position.set(3.05, 1.8, -9.2);
    rightParapet.rotation.x = stairSlope * 0.42;
    this.root.add(leftParapet, rightParapet);

    for (let s = 0; s < 4; s++) {
      const lz = -2.2 - s * 4.5;
      const ly = 1.9 + s * 1.45;
      const pier = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 5.2, 0.7)), this.wallMat);
      pier.position.set(-3.1, ly - 0.6, lz);
      const fixture = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.22)), sconceGlowMat);
      fixture.position.set(-2.72, ly + 0.6, lz);
      const pl = new THREE.PointLight(0xb8101c, 11.5, 12.0);
      pl.position.set(-2.1, ly + 0.6, lz);
      this.root.add(pier, fixture, pl);
      addRedGlowSprite(-2.7, ly + 0.6, lz, 1.35);
    }

    // -------------------------------------------------------------------------
    // 4. TOP ROOFTOP PORTICO DECK + GLOSSY WET REFLECTION PUDDLES (`y = 7.28`, `z = -18..-34`)
    // -------------------------------------------------------------------------
    const topY = stepCount * stepRise; // 7.28m
    const roofDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.0, 0.5, 19.0)), this.concreteMat);
    roofDeck.position.set(0, topY - 0.25, -26.8);
    this.root.add(roofDeck);

    for (const [px, pz, pw, pd] of [
      [-1.8, -24.5, 4.8, 3.2],
      [2.1, -27.2, 4.2, 2.8],
      [0.0, -29.8, 6.4, 2.4],
    ] as const) {
      const pMesh = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(pw, pd)), puddleMat);
      pMesh.rotation.x = -Math.PI * 0.5;
      pMesh.position.set(px, topY + 0.012, pz);
      this.root.add(pMesh);
    }

    // Open-sky gateway pillars at rooftop threshold (no ceiling header blocking storm sky!)
    for (const sx of [-3.35, 3.35]) {
      const pillar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 4.8, 0.85)), this.wallMat);
      pillar.position.set(sx, topY + 2.4, -18.2);
      const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.28)), sconceGlowMat);
      lamp.position.set(sx, topY + 4.95, -18.2);
      this.root.add(pillar, lamp);
      addRedGlowSprite(sx, topY + 4.95, -18.2, 1.5);
    }

    for (const px of [-10.8, 10.8]) {
      const parapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 1.1, 17.5)), this.wallMat);
      parapet.position.set(px, topY + 0.55, -26.8);
      this.root.add(parapet);
    }

    // Low marquee wall stand (`z = -33.6`) & steel legs clear above rooftop
    const marqueeWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(14.5, 2.8, 1.4)), darkMetalMat);
    marqueeWall.position.set(0, topY + 1.4, -33.8);
    this.root.add(marqueeWall);

    for (const lx of [-3.6, 3.6]) {
      const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 2.2, 0.32)), steelMat);
      leg.position.set(lx, topY + 3.1, -32.2);
      this.root.add(leg);
    }

    // -------------------------------------------------------------------------
    // 5. HERO RED DIGITAL MARQUEE: "UP THE STAIRS" (`y = topY + 4.1`, `z = -31.8`)
    // -------------------------------------------------------------------------
    const marqueeGroup = new THREE.Group();
    marqueeGroup.name = 'UpTheStairsMarquee';
    marqueeGroup.position.set(0, topY + 4.1, -31.8);
    marqueeGroup.userData = {
      checkerRole: 'sign',
      supportType: 'mounted',
      heroLabel: 'UP THE STAIRS',
    };

    const marqueeTex = this.createScoreboardTexture('UP THE STAIRS', maxAniso);
    this.marqueeMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: STAIRS_MARQUEE_VERT,
        fragmentShader: STAIRS_MARQUEE_FRAG,
        uniforms: {
          uMap: { value: marqueeTex },
          uPhase: { value: 0 },
          uBeat: { value: 0 },
        },
      }),
    );

    const cabinet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.8, 2.75, 0.56)), darkMetalMat);
    const face = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(9.2, 2.25)), this.marqueeMat);
    face.position.z = 0.29;
    marqueeGroup.add(cabinet, face);
    this.root.add(marqueeGroup);

    const marqueeLight = new THREE.PointLight(0xc8121e, 24, 26);
    marqueeLight.position.set(0, topY + 4.3, -29.6);
    this.root.add(marqueeLight);

    // -------------------------------------------------------------------------
    // 6. FILLED CITY HORIZON: 14 TALL BUILDINGS MIXING ALL 4 FACADE SETS
    // -------------------------------------------------------------------------
    for (let f = 0; f < 4; f++) {
      const fTex = this.createExteriorTowerTexture(maxAniso, f);
      this.facadeMats.push(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            map: fTex.map,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: fTex.emissiveMap,
            emissiveIntensity: 0.72,
            roughness: 0.52,
            metalness: 0.28,
          }),
        ),
      );
    }

    const towers: { x: number; z: number; w: number; h: number; d: number; matIdx: number }[] = [
      { x: 18, z: -8, w: 12, h: 42, d: 13, matIdx: 0 },
      { x: -18, z: -12, w: 13, h: 46, d: 14, matIdx: 1 },
      { x: 24, z: -26, w: 14, h: 52, d: 14, matIdx: 2 },
      { x: -24, z: -28, w: 14, h: 50, d: 15, matIdx: 3 },
      { x: 22, z: -48, w: 15, h: 56, d: 15, matIdx: 1 },
      { x: -22, z: -50, w: 16, h: 58, d: 16, matIdx: 0 },
      { x: 14, z: -70, w: 16, h: 64, d: 16, matIdx: 3 },
      { x: -14, z: -72, w: 16, h: 62, d: 16, matIdx: 2 },
      { x: 38, z: -42, w: 16, h: 60, d: 16, matIdx: 0 },
      { x: -38, z: -44, w: 16, h: 62, d: 16, matIdx: 1 },
      { x: 36, z: -74, w: 18, h: 68, d: 18, matIdx: 2 },
      { x: -36, z: -76, w: 18, h: 66, d: 18, matIdx: 3 },
      { x: 0, z: -96, w: 20, h: 72, d: 16, matIdx: 0 },
      { x: 22, z: -102, w: 18, h: 66, d: 16, matIdx: 1 },
    ];
    for (let i = 0; i < towers.length; i++) {
      const b = towers[i];
      const baseFloorY = -8;
      const mesh = this.createTiledBuildingMesh(
        b.w,
        b.h,
        b.d,
        this.facadeMats[b.matIdx % 4],
        this.roofCapMat,
        `StairsHorizonTower_${i}`,
      );
      mesh.position.set(b.x, baseFloorY + b.h * 0.5, b.z);
      mesh.userData.expectedFloorY = baseFloorY;
      this.root.add(mesh);
      if (i < 8) {
        addRedGlowSprite(b.x, baseFloorY + b.h + 1.1, b.z, 2.4);
      }
    }

    // -------------------------------------------------------------------------
    // 7. HEAVY RAIN STREAKS AROUND STAIRWELL & ROOFTOP PORTICO
    // -------------------------------------------------------------------------
    const rainCount = 340;
    const rainGeo = this.trackGeo(new THREE.PlaneGeometry(0.032, 1.35));
    const rainTex = this.createRainStreakFallbackTexture();
    this.rainMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: rainTex,
        color: 0xc2d0de,
        transparent: true,
        opacity: 0.48,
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
        x: (rRng() - 0.5) * 32,
        y: rRng() * 22,
        z: 2 - rRng() * 44,
        speed: 14 + rRng() * 10,
        scaleY: 0.8 + rRng() * 0.65,
      });
    }
    this.root.add(this.rainMesh);

    // -------------------------------------------------------------------------
    // 8. ANIMATED CROWD ON ROOFTOP & STAIRWELL LANDINGS
    // -------------------------------------------------------------------------
    this.instancedCrowd = new InstancedCrowdSystem();
    const crowdSpecs: CrowdPersonSpec[] = [];
    for (let i = 0; i < 20; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      crowdSpecs.push({
        x: side * (4.4 + (row % 3) * 1.25),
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

  private syncAssets(assets: AssetStore): void {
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
        mat.emissiveIntensity = 0.42;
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
        [-6.6, 7.28, -24.5, 0.55],
        [6.4, 7.28, -25.2, -0.52],
        [-5.2, 7.28, -28.0, 0.28],
        [5.4, 7.28, -28.4, -0.25],
        [-7.8, 7.28, -22.0, 0.42],
        [7.6, 7.28, -22.4, -0.44],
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
      const arrivalPhase = cyc >= 10.5 ? cyc - 10.5 : cyc;
      this.marqueeMat.uniforms.uPhase.value = arrivalPhase;
      this.marqueeMat.uniforms.uBeat.value = song.beatPulse;
    }

    // Update falling heavy rain streaks
    if (this.rainMesh) {
      for (let i = 0; i < this.rainSlots.length; i++) {
        const r = this.rainSlots[i];
        const y = 24 - ((r.y + t * r.speed) % 30);
        this.rainDummy.position.set(r.x, y, r.z);
        this.rainDummy.rotation.set(0, 0, -0.08);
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
      if (cyc < 12.0) {
        // Continuous upward stair climb with storm clouds & skyline visibly filling upper frame
        const u = cyc / 12.0;
        const stepBob = Math.sin(cyc * 7.2) * 0.036;
        const swayX = Math.sin(cyc * 1.35) * 0.12;
        const camZ = THREE.MathUtils.lerp(-1.2, -18.2, u);
        const camY = THREE.MathUtils.lerp(1.95, 8.95, u) + stepBob;
        this.camRef.position.set(swayX, camY, camZ);
        this.camRef.lookAt(0.28 * Math.sin(u * Math.PI), camY + 1.85, camZ - 7.5);
        this.camRef.rotateZ(THREE.MathUtils.degToRad(Math.sin(u * Math.PI * 2.0) * 5.2));
        this.camRef.fov = 48;
      } else {
        // Rooftop portico arrival: "UP THE STAIRS" uncropped in lower/mid center + towering buildings & storm sky overhead
        const u = clamp01((cyc - 12.0) / 12.0);
        const camZ = THREE.MathUtils.lerp(-18.2, -19.2, smoothstep(0.0, 0.65, u));
        const camY = THREE.MathUtils.lerp(8.95, 9.35, smoothstep(0.0, 0.65, u)) + Math.sin(t * 0.85) * 0.022;
        this.camRef.position.set(Math.sin(t * 0.4) * 0.12, camY, camZ);
        this.camRef.lookAt(0, 12.05, -31.8);
        this.camRef.fov = 48;
      }
      this.camRef.updateProjectionMatrix();

      if (this.skyDomeMesh) {
        this.skyDomeMesh.position.set(this.camRef.position.x, 0, this.camRef.position.z);
      }
      if (this.skylineRingMesh) {
        this.skylineRingMesh.position.set(this.camRef.position.x, 26, this.camRef.position.z);
      }
    }

    return {
      cameraOverride: true,
      focusDistance: cyc < 12.0 ? 6.0 : 12.4,
      aperture: 0.11,
      exposure: 1.08,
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

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.rotation = 0;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);

    const drawScoreboard = () => {
      if (this.disposed) return;
      ctx.fillStyle = '#050102';
      ctx.fillRect(0, 0, W, H);

      mctx.fillStyle = '#000';
      mctx.fillRect(0, 0, W, H);
      mctx.fillStyle = '#fff';
      mctx.textAlign = 'center';
      mctx.textBaseline = 'middle';
      mctx.font = '700 94px "Graduate", Impact, "Arial Black", sans-serif';
      mctx.fillText(text, W * 0.5, H * 0.51, W - 76);

      const px = mctx.getImageData(0, 0, W, H).data;
      const step = 6;
      for (let y = 5; y < H - 4; y += step) {
        for (let x = 5; x < W - 4; x += step) {
          const lit = px[(y * W + x) * 4] > 105;
          if (lit) {
            ctx.fillStyle = 'rgba(255, 34, 16, 0.34)';
            ctx.beginPath();
            ctx.arc(x, y, 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ff2612';
            ctx.beginPath();
            ctx.arc(x, y, 2.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ff7446';
            ctx.beginPath();
            ctx.arc(x, y, 0.9, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = '#140406';
            ctx.beginPath();
            ctx.arc(x, y, 1.5, 0, Math.PI * 2);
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
    g.addColorStop(0.45, 'rgba(210,225,240,0.85)');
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
    c.fillStyle = '#090a0d';
    c.fillRect(0, 0, 512, 512);
    const rng = seededRand(2744);
    for (let i = 0; i < 2000; i++) {
      c.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.2)';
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

  private createConcreteStairTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#181a1e';
    c.fillRect(0, 0, 512, 512);
    const rng = seededRand(2701);
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.14)';
      c.fillRect(rng() * 512, rng() * 512, 3 + rng() * 6, 2 + rng() * 4);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBrickWallTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#131418';
    c.fillRect(0, 0, 512, 512);
    const rng = seededRand(2702);
    for (let row = 0; row < 16; row++) {
      const y = row * 32;
      const off = (row % 2) * 32;
      for (let col = -1; col < 9; col++) {
        const shade = 18 + Math.floor(rng() * 14);
        c.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade})`;
        c.fillRect(col * 64 + off + 2, y + 2, 60, 28);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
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

    const baseBg = ['#0c0e13', '#100c0d', '#090c11', '#0e1014'][variant % 4];
    c.fillStyle = baseBg;
    c.fillRect(0, 0, 512, 1024);
    ec.fillStyle = '#000000';
    ec.fillRect(0, 0, 512, 1024);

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
