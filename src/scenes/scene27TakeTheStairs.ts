import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';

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

    // Subtle chasing stadium perimeter border
    float border = step(vUv.x, 0.018) + step(0.982, vUv.x) + step(vUv.y, 0.055) + step(0.945, vUv.y);
    if (border > 0.5) {
      float idx = floor(vUv.x * 48.0) + floor(vUv.y * 14.0);
      float chase = step(0.35, fract(idx / 3.0 - uPhase * 4.2));
      col = max(col, vec3(0.95, 0.08, 0.025) * chase);
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

/**
 * 27. TAKE THE STAIRS — Atmospheric Chiaroscuro Ascent + Rooftop Red Digital Marquee
 *
 *   0.0 .. 12.0s : Textured stone & steel stairwell climb with subtle walking bob,
 *                  dark crimson sconces, bystanders, and window overlooking lit skyscrapers
 *  12.0 .. 24.0s : Rooftop portico arrival facing crisp uncropped scoreboard marquee "TAKE THE STAIRS"
 */
export class TakeTheStairsSimulation implements RoomSimulation {
  public readonly id = 27;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private marqueeMat!: THREE.ShaderMaterial;
  private facadeMat!: THREE.MeshStandardMaterial;
  private concreteMat!: THREE.MeshStandardMaterial;
  private roofCapMat!: THREE.MeshStandardMaterial;
  private peopleContainer = new THREE.Group();
  private peopleSlots: { grp: THREE.Group; baseY: number; phase: number }[] = [];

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
    camera.far = 260;
    camera.fov = 46;
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(0x030305);
    scene.fog = new THREE.FogExp2(0x050406, 0.012);
    scene.add(this.root);

    this.peopleSlots = [];
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    document.fonts?.ready.then(() => {
      if (this.disposed) return;
      this.scoreboardRedraw?.();
    });

    // Cool obsidian fill + warm key + dark crimson architectural rim
    this.root.add(new THREE.HemisphereLight(0x3e4552, 0x0b0a0c, 0.85));
    const moonKey = new THREE.DirectionalLight(0xc2cad6, 0.92);
    moonKey.position.set(16, 28, -12);
    this.root.add(moonKey);
    const crimsonBounce = new THREE.DirectionalLight(0x9e0b16, 0.85);
    crimsonBounce.position.set(-14, 14, -22);
    this.root.add(crimsonBounce);

    const concreteTex = this.createConcreteStairTexture(maxAniso);
    this.concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: concreteTex,
        roughness: 0.84,
        metalness: 0.14,
      }),
    );
    const brickTex = this.createBrickWallTexture(maxAniso);
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: brickTex,
        roughness: 0.88,
        metalness: 0.1,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x262a32, metalness: 0.86, roughness: 0.28 }),
    );
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0e1014, metalness: 0.72, roughness: 0.36 }),
    );
    const sconceGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc4121e }));
    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0a0b0e, roughness: 0.9, metalness: 0.14 }),
    );

    // -------------------------------------------------------------------------
    // 1. ARCHITECTURAL STAIRWELL RUN (`z: 0 -> -18.2`, 28 steps rising `0 -> 7.28m`)
    // -------------------------------------------------------------------------
    const stepCount = 28;
    const stepRun = 0.65;
    const stepRise = 0.26;
    for (let i = 0; i < stepCount; i++) {
      const sz = -i * stepRun;
      const sy = i * stepRise;
      const tread = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 0.14, stepRun + 0.04)), this.concreteMat);
      tread.position.set(0, sy + 0.07, sz);
      const nosing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 0.04, 0.06)), steelMat);
      nosing.position.set(0, sy + 0.145, sz + stepRun * 0.5);
      const riser = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.16, stepRise + 0.12, 0.1)), darkMetalMat);
      riser.position.set(0, sy - stepRise * 0.3, sz + stepRun * 0.45);
      this.root.add(tread, nosing, riser);
    }

    // Continuous brushed steel handrails + vertical balusters on both sides
    const stairLen = Math.hypot(stepCount * stepRun, stepCount * stepRise);
    const stairSlope = Math.atan2(stepCount * stepRise, stepCount * stepRun);
    for (const sideX of [-2.4, 2.4]) {
      const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.07, stairLen + 1.2)), steelMat);
      rail.position.set(sideX, stepCount * stepRise * 0.5 + 1.05, -stepCount * stepRun * 0.5);
      rail.rotation.x = stairSlope;
      this.root.add(rail);

      for (let b = 0; b <= stepCount; b += 2) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 1.05, 0.06)), darkMetalMat);
        post.position.set(sideX, b * stepRise + 0.52, -b * stepRun);
        this.root.add(post);
      }
    }

    // Left solid brick stairwell wall + crimson sconces (`x = -2.8`)
    const leftWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 13.5, 22.0)), wallMat);
    leftWall.position.set(-2.85, 5.2, -9.2);
    this.root.add(leftWall);

    // Right wall with open panoramic stairwell window (`z = -5..-13`, `y = 2.8..7.8`) looking out to city towers
    const rightLowWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 4.8, 22.0)), wallMat);
    rightLowWall.position.set(2.85, 1.8, -9.2);
    const rightTopWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 4.2, 22.0)), wallMat);
    rightTopWall.position.set(2.85, 9.8, -9.2);
    this.root.add(rightLowWall, rightTopWall);

    for (let s = 0; s < 4; s++) {
      const lz = -2.2 - s * 4.5;
      const ly = 2.1 + s * 1.75;
      const fixture = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.22)), sconceGlowMat);
      fixture.position.set(-2.55, ly, lz);
      const pl = new THREE.PointLight(0xb8101c, 10.5, 11.0);
      pl.position.set(-2.1, ly, lz);
      this.root.add(fixture, pl);
    }

    // -------------------------------------------------------------------------
    // 2. TOP ROOFTOP LANDING & PORTICO (`y = 7.28`, `z = -18.0..-33.5`)
    // -------------------------------------------------------------------------
    const topY = stepCount * stepRise; // 7.28m
    const roofDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(22.0, 0.5, 18.0)), this.concreteMat);
    roofDeck.position.set(0, topY - 0.25, -26.5);
    this.root.add(roofDeck);

    // Doorway portal framing the emergence onto the rooftop (`z = -18.2`)
    const frameL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 4.6, 0.7)), wallMat);
    frameL.position.set(-3.1, topY + 2.3, -18.2);
    const frameR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 4.6, 0.7)), wallMat);
    frameR.position.set(3.1, topY + 2.3, -18.2);
    const header = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.6, 1.4, 0.7)), wallMat);
    header.position.set(0, topY + 5.1, -18.2);
    this.root.add(frameL, frameR, header);

    // Portico parapets flanking the rooftop deck
    for (const px of [-9.5, 9.5]) {
      const parapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 1.25, 16.0)), wallMat);
      parapet.position.set(px, topY + 0.62, -26.5);
      this.root.add(parapet);
    }

    // Dark theater marquee wall stand at far end of rooftop (`z = -33.2`) — distinct from sign Box3
    const marqueeWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(14.0, 3.2, 1.4)), darkMetalMat);
    marqueeWall.position.set(0, topY + 1.6, -33.6);
    this.root.add(marqueeWall);

    // Two steel support legs holding the crisp red LED scoreboard marquee clear above parapet/wall
    for (const lx of [-3.6, 3.6]) {
      const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 2.2, 0.32)), steelMat);
      leg.position.set(lx, topY + 3.4, -32.2);
      this.root.add(leg);
    }

    // -------------------------------------------------------------------------
    // 3. HERO RED DIGITAL MARQUEE: "TAKE THE STAIRS" (`y = topY + 4.4`, `z = -31.8`)
    // -------------------------------------------------------------------------
    const marqueeGroup = new THREE.Group();
    marqueeGroup.name = 'TakeTheStairsMarquee';
    marqueeGroup.position.set(0, topY + 4.4, -31.8);
    marqueeGroup.userData = {
      checkerRole: 'sign',
      supportType: 'mounted',
      heroLabel: 'TAKE THE STAIRS',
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
      }),
    );

    const cabinet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.8, 2.75, 0.56)), darkMetalMat);
    const face = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(9.2, 2.25)), this.marqueeMat);
    face.position.z = 0.29;
    marqueeGroup.add(cabinet, face);
    this.root.add(marqueeGroup);

    const marqueeLight = new THREE.PointLight(0xc8121e, 22, 24);
    marqueeLight.position.set(0, topY + 4.5, -29.8);
    this.root.add(marqueeLight);

    // -------------------------------------------------------------------------
    // 4. EXTERIOR UV-TILED LIT SKYSCRAPERS OUTSIDE WINDOW & ROOFTOP HORIZON
    // -------------------------------------------------------------------------
    this.facadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createExteriorTowerTexture(maxAniso),
        roughness: 0.65,
        metalness: 0.22,
      }),
    );

    const towers: { x: number; z: number; w: number; h: number; d: number }[] = [
      { x: 22, z: -12, w: 12, h: 38, d: 14 },
      { x: 26, z: -34, w: 14, h: 46, d: 14 },
      { x: -24, z: -36, w: 14, h: 44, d: 16 },
      { x: -16, z: -58, w: 16, h: 52, d: 14 },
      { x: 18, z: -56, w: 15, h: 48, d: 14 },
    ];
    for (let i = 0; i < towers.length; i++) {
      const b = towers[i];
      const baseFloorY = -12;
      const mesh = this.createTiledBuildingMesh(b.w, b.h, b.d, this.facadeMat, this.roofCapMat, `StairsHorizonTower_${i}`);
      mesh.position.set(b.x, baseFloorY + b.h * 0.5, b.z);
      mesh.userData.expectedFloorY = baseFloorY;
      this.root.add(mesh);
    }

    this.root.add(this.peopleContainer);
    this.syncAssets(assets);
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private syncAssets(assets: AssetStore): void {
    const pbrKeys = Object.keys(assets.pbrTextures).sort().join(',');
    const sig = [assets.crowdGlbs.map((c) => c.filename).join(','), pbrKeys].join('|');
    if (sig === this.lastAssetSig) return;
    this.lastAssetSig = sig;

    const pbrList = Object.values(assets.pbrTextures);
    const groundPbr = pbrList.find((p) => /ground|concrete|pavement|asphalt/i.test(p.filename))?.texture;
    if (groundPbr && this.concreteMat) {
      groundPbr.wrapS = THREE.RepeatWrapping;
      groundPbr.wrapT = THREE.RepeatWrapping;
      groundPbr.rotation = 0;
      this.concreteMat.bumpMap = groundPbr;
      this.concreteMat.bumpScale = 0.24;
      this.concreteMat.needsUpdate = true;
    }

    while (this.peopleContainer.children.length > 0) this.peopleContainer.remove(this.peopleContainer.children[0]);
    this.peopleSlots = [];
    if (assets.crowdGlbs.length > 0) {
      // Rooftop onlookers & stairwell climbers flanking the sides cleanly out of camera collision path
      const spots: [number, number, number, number][] = [
        [-6.6, 7.28, -24.5, 0.55],
        [6.4, 7.28, -25.2, -0.52],
        [-5.2, 7.28, -28.0, 0.28],
        [5.4, 7.28, -28.4, -0.25],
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

    // Update marquee phase (relative to arrival at rooftop so viewer sees blink/flash then steady HOLD)
    if (this.marqueeMat) {
      const arrivalPhase = cyc >= 10.5 ? cyc - 10.5 : cyc;
      this.marqueeMat.uniforms.uPhase.value = arrivalPhase;
      this.marqueeMat.uniforms.uBeat.value = song.beatPulse;
    }

    for (const p of this.peopleSlots) {
      p.grp.position.y = p.baseY + Math.max(0, Math.sin(t * 4.2 + p.phase)) * 0.05;
    }

    if (this.camRef) {
      if (cyc < 12.0) {
        // Swift continuous ascent up the 28-step stairwell (`z: -1.2 -> -18.2`, `y: 1.85 -> 8.95`) with subtle banking rotation
        const u = cyc / 12.0;
        const stepBob = Math.sin(cyc * 7.2) * 0.04;
        const swayX = Math.sin(cyc * 1.45) * 0.14;
        const camZ = THREE.MathUtils.lerp(-1.2, -18.2, u);
        const camY = THREE.MathUtils.lerp(1.85, 8.95, u) + stepBob;
        this.camRef.position.set(swayX, camY, camZ);
        this.camRef.lookAt(0.25 * Math.sin(u * Math.PI), camY + 0.35, camZ - 7.5);
        this.camRef.rotateZ(THREE.MathUtils.degToRad(Math.sin(u * Math.PI * 2.0) * 6.5));
        this.camRef.fov = 48;
      } else {
        // Rooftop portico arrival framing "TAKE THE STAIRS" digital marquee whole & uncropped
        const u = clamp01((cyc - 12.0) / 12.0);
        const camZ = THREE.MathUtils.lerp(-18.2, -19.6, smoothstep(0.0, 0.65, u));
        const camY = THREE.MathUtils.lerp(8.95, 9.65, smoothstep(0.0, 0.65, u)) + Math.sin(t * 0.85) * 0.025;
        this.camRef.position.set(Math.sin(t * 0.4) * 0.14, camY, camZ);
        this.camRef.lookAt(0, 11.45, -31.8);
        this.camRef.fov = 44;
      }
      this.camRef.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: cyc < 12.0 ? 5.5 : 11.0,
      aperture: 0.12,
      exposure: 1.05,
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

  private createExteriorTowerTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 1024;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#0e1015';
    c.fillRect(0, 0, 512, 1024);
    const rng = seededRand(2703);
    const palette = ['#ffd584', '#dce6f2', '#c8202a', '#0a0c10'];
    for (let r = 0; r < 14; r++) {
      for (let col = 0; col < 5; col++) {
        const wx = 32 + col * 92;
        const wy = 34 + r * 68;
        c.fillStyle = palette[Math.floor(rng() * palette.length)];
        c.fillRect(wx, wy, 58, 42);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.rotation = 0;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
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
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
