import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export const DIRT_BIKES_CYCLE_SEC = 24.0;

type BikeRole = 'lead-pack' | 'street-meet' | 'city-ramp';

interface CityBikeRig {
  group: THREE.Group;
  tiltGroup: THREE.Group;
  whipGroup: THREE.Group;
  procGroup: THREE.Group;
  glbMount: THREE.Group;
  riderGlbMount: THREE.Group;
  wheelF: THREE.Mesh;
  wheelR: THREE.Mesh;
  smoke: THREE.InstancedMesh;
  dirtSpecks: THREE.InstancedMesh;
  trail: THREE.Mesh;
  role: BikeRole;
  phase: number;
  baseRadiusX: number;
  baseRadiusZ: number;
  centerX: number;
  centerZ: number;
  parkPos: [number, number];
  wheelAngle: number;
  smokeAngle: number;
  rampX: number;
  rampZ0: number;
  rampZ1: number;
}

interface SpectatorSlot {
  wrapper: THREE.Group;
  baseY: number;
  phase: number;
}

interface ButterflySlot {
  group: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  cx: number;
  cy: number;
  cz: number;
  phase: number;
  speed: number;
}

/**
 * 25. DIRT BIKES — Wide Street Meet + Giant Basketball City + Stratosphere Cloud Jumps
 *
 * 24-second multi-shot choreography (`cyc = t % 24.0`):
 *   0.0 ..  3.8s : Wide Street Meet (NO basketball court in frame) — kids doing wheelies & burnouts behind barricades
 *   3.8 ..  7.4s : Far-Up Top-Down Bird's-Eye View over the massive Giant Basketball City & weaving pack
 *   7.4 .. 11.4s : Swoop Down Close + Drifting Chase around glowing courts & backboards (slow-mo apex + rack focus)
 *  11.4 .. 15.2s : Moderately Fast Forward-Tracking Still Shot racing down Grand Basketball Boulevard
 *  15.2 .. 20.8s : Mega-Ramp Launch PAST CLOUDS into Earth's Stratosphere -> Slow-Mo Tail Whip above clouds
 *  20.8 .. 24.0s : Plunge back down through clouds off Catch Landing Ramp into hard city drift
 */
export class DirtBikesSimulation implements RoomSimulation {
  public readonly id = 25;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  private bikes: CityBikeRig[] = [];
  private spectators: SpectatorSlot[] = [];
  private butterflies: ButterflySlot[] = [];
  private crowdContainer = new THREE.Group();
  private propsContainer = new THREE.Group();
  private courtContainer = new THREE.Group();

  private cloudDeckGroup = new THREE.Group();
  private cloudPuffs: { mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; speed: number; phase: number }[] = [];
  private stratosphereGroup = new THREE.Group();
  private earthLimb!: THREE.Mesh;
  private earthMat!: THREE.MeshStandardMaterial;

  private lastAssetSig = '';

  private bikeTexMat!: THREE.MeshStandardMaterial;
  private wingMat!: THREE.MeshBasicMaterial;
  private courtMat!: THREE.MeshStandardMaterial;
  private facadeMats: THREE.MeshStandardMaterial[] = [];

  private camSmoothPos = new THREE.Vector3(0, 2.5, 36.0);
  private camSmoothLook = new THREE.Vector3(0, 1.35, 66.0);
  private camInit = false;

  private readonly cityBg = new THREE.Color(0x070412);
  private readonly stratBg = new THREE.Color(0x02020a);
  private readonly workColor = new THREE.Color();

  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpEuler = new THREE.Euler();
  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredCamLook = new THREE.Vector3();

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 480;
    camera.updateProjectionMatrix();
    this.camInit = false;

    scene.background = new THREE.Color(0x070412);
    scene.fog = new THREE.FogExp2(0x100720, 0.0046);
    scene.add(this.root);

    this.bikes = [];
    this.spectators = [];
    this.butterflies = [];
    this.cloudPuffs = [];
    this.facadeMats = [];

    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));

    const chromeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeaf0ff, metalness: 0.92, roughness: 0.18 }),
    );
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1a1526, metalness: 0.68, roughness: 0.36 }),
    );
    const pinkGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff36bd }));
    const violetGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x9b44ff }));
    const goldGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffd356 }));
    const cyanGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x4de6ff }));
    const glassBoardMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x261248,
        metalness: 0.12,
        roughness: 0.08,
        transparent: true,
        opacity: 0.38,
        clearcoat: 1.0,
        depthWrite: false,
      }),
    );

    // Warm South LA streetlamp + cool twilight sky + violet rim
    this.root.add(new THREE.HemisphereLight(0xb274ff, 0x1a0e2e, 1.02));
    const sodiumKey = new THREE.DirectionalLight(0xffb878, 1.48);
    sodiumKey.position.set(24, 52, 32);
    this.root.add(sodiumKey);
    const neonRim = new THREE.DirectionalLight(0xb054ff, 1.32);
    neonRim.position.set(-28, 38, -64);
    this.root.add(neonRim);

    // -------------------------------------------------------------------------
    // 1. MASSIVE CITY ASPHALT DECK (`x: -115..+115`, `z: -185..+105`)
    //    North Half (`z: +18..+100`) = WIDE STREET MEET (zero basketball courts!)
    //    South Half (`z: -165..+10`) = GIANT BASKETBALL CITY (7 courts + blocks + mega ramps)
    // -------------------------------------------------------------------------
    const roadTex = this.createBoulevardAsphaltTexture(maxAniso);
    const roadMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.18, metalness: 0.42 }),
    );
    const groundDeck = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(240, 295)), roadMat);
    groundDeck.rotation.x = -Math.PI * 0.5;
    groundDeck.position.set(0, -0.02, -40);
    this.root.add(groundDeck);

    // Grand central avenue double-amber center stripes & white dashes (`x = 0`, `z = -175..+95`)
    const aveFloor = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(24, 272)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: this.createGrandAvenueTexture(maxAniso),
          roughness: 0.12,
          metalness: 0.48,
        }),
      ),
    );
    aveFloor.rotation.x = -Math.PI * 0.5;
    aveFloor.position.set(0, 0.005, -40);
    this.root.add(aveFloor);

    // Cross-avenues connecting the Giant Basketball City grid (`z = +12, -54, -104, -156`)
    const crossMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createCrossStreetTexture(maxAniso),
        roughness: 0.14,
        metalness: 0.44,
      }),
    );
    for (const cz of [12, -54, -104, -156]) {
      const cs = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(165, 13.5)), crossMat);
      cs.rotation.x = -Math.PI * 0.5;
      cs.position.set(0, 0.008, cz);
      this.root.add(cs);
    }

    // -------------------------------------------------------------------------
    // 2. WIDE STREET MEET ZONE (`z = +26 .. +90`) — Barricades + Storefronts + NO Courts!
    // -------------------------------------------------------------------------
    const barrierTex = this.createOuterAsphaltTexture(maxAniso);
    const barrierMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: barrierTex, color: 0x3b314f, roughness: 0.7, metalness: 0.25 }),
    );
    // Wide 34m street-meet barricades (`x = ±17.2`, `z = +26..+88`)
    for (const bx of [-17.2, 17.2]) {
      for (let bz = 26; bz <= 86; bz += 7.5) {
        const j = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.65, 0.9, 6.8)), barrierMat);
        j.position.set(bx, 0.45, bz);
        const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.16, 0.12, 6.8)), chromeMat);
        rail.position.set(bx, 1.12, bz);
        const stripe = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.08, 0.14, 6.2)),
          ((bz / 7.5) | 0) % 2 === 0 ? pinkGlowMat : goldGlowMat,
        );
        stripe.position.set(bx - Math.sign(bx) * 0.34, 0.72, bz);
        this.root.add(j, rail, stripe);
      }
    }

    // Also city boulevard barricades along Grand Avenue (`x = ±14.8`, `z = -15..-140`)
    for (const bx of [-14.8, 14.8]) {
      for (let bz = -16; bz >= -140; bz -= 10.0) {
        if (Math.abs(bz + 54) < 8 || Math.abs(bz + 104) < 8) continue;
        const j = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 0.84, 7.6)), barrierMat);
        j.position.set(bx, 0.42, bz);
        const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.1, 7.6)), chromeMat);
        rail.position.set(bx, 1.06, bz);
        const stripe = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.06, 0.12, 7.0)),
          Math.abs(bz) % 20 < 10 ? cyanGlowMat : pinkGlowMat,
        );
        stripe.position.set(bx - Math.sign(bx) * 0.3, 0.68, bz);
        this.root.add(j, rail, stripe);
      }
    }

    // -------------------------------------------------------------------------
    // 3. GIANT BASKETBALL CITY — 7 Glowing Courts + Backlit Hoops + Giant Hoop Skyline Arches!
    // -------------------------------------------------------------------------
    this.courtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createSouthLaCourtTexture(maxAniso),
        roughness: 0.14,
        metalness: 0.42,
      }),
    );

    const cityCourts: { cx: number; cz: number; w: number; d: number; rotY: number; featured?: boolean }[] = [
      // Central Showcase Court straddling Grand Avenue plaza (`z = -24`)
      { cx: 0, cz: -24, w: 30.0, d: 17.5, rotY: 0, featured: true },
      // West & East Side Courts
      { cx: -36, cz: -24, w: 26.0, d: 15.5, rotY: 0 },
      { cx: 36, cz: -24, w: 26.0, d: 15.5, rotY: 0 },
      // Midtown Plaza Courts (`z = -78`)
      { cx: 0, cz: -78, w: 28.0, d: 16.5, rotY: 0 },
      { cx: -36, cz: -78, w: 26.0, d: 15.5, rotY: 0 },
      { cx: 36, cz: -78, w: 26.0, d: 15.5, rotY: 0 },
      // Deep Horizon Stadium Court (`z = -132`)
      { cx: 0, cz: -132, w: 30.0, d: 17.5, rotY: 0 },
    ];

    const netMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xe6e0ff, wireframe: true, transparent: true, opacity: 0.72 }),
    );
    const chainTex = this.createChainLinkTexture(maxAniso);
    const chainMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: chainTex,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    for (let cIdx = 0; cIdx < cityCourts.length; cIdx++) {
      const c = cityCourts[cIdx];
      const cg = new THREE.Group();
      cg.position.set(c.cx, 0, c.cz);
      cg.rotation.y = c.rotY;
      this.root.add(cg);

      const floor = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(c.w, c.d)), this.courtMat);
      floor.rotation.x = -Math.PI * 0.5;
      floor.position.y = 0.015;
      cg.add(floor);

      // Glowing neon court border curbs
      for (const sz of [-c.d * 0.5 - 0.18, c.d * 0.5 + 0.18]) {
        const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(c.w + 0.6, 0.12, 0.28)), darkMetalMat);
        curb.position.set(0, 0.06, sz);
        const led = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(c.w + 0.4, 0.06, 0.08)),
          sz < 0 ? pinkGlowMat : cyanGlowMat,
        );
        led.position.set(0, 0.13, sz);
        cg.add(curb, led);
      }
      for (const sx of [-c.w * 0.5 - 0.18, c.w * 0.5 + 0.18]) {
        const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.12, c.d + 0.4)), darkMetalMat);
        curb.position.set(sx, 0.06, 0);
        const led = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.06, c.d + 0.2)), goldGlowMat);
        led.position.set(sx, 0.13, 0);
        cg.add(curb, led);
      }

      // Backlit Glass Backboards & Hoops at both ends (`±(c.w * 0.5 - 0.8)`)
      const hoopX = c.w * 0.5 - 0.8;
      for (const endX of [-hoopX, hoopX]) {
        const dir = endX < 0 ? 1 : -1;
        const stanchion = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 3.85, 0.32)), darkMetalMat);
        stanchion.position.set(endX, 1.92, 0);
        const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.15, 0.24, 0.24)), chromeMat);
        arm.position.set(endX + dir * 0.52, 3.35, 0);
        const bboard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 1.48, 2.24)), glassBoardMat);
        bboard.position.set(endX + dir * 1.05, 3.45, 0);
        const bbTrim = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.06, 1.56, 2.32)),
          endX < 0 ? pinkGlowMat : violetGlowMat,
        );
        bbTrim.position.set(endX + dir * 1.0, 3.45, 0);
        const rim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.28, 0.036, 8, 16)), goldGlowMat);
        rim.rotation.x = Math.PI * 0.5;
        rim.position.set(endX + dir * 1.38, 3.05, 0);
        const net = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.27, 0.16, 0.45, 10, 1, true)), netMat);
        net.position.set(endX + dir * 1.38, 2.82, 0);
        cg.add(stanchion, arm, bboard, bbTrim, rim, net);
      }

      // Chain-link side fences on outer courts (kept clear of center Grand Avenue racing corridor!)
      if (!c.featured && Math.abs(c.cx) > 10) {
        for (const fz of [-c.d * 0.5 - 1.2, c.d * 0.5 + 1.2]) {
          const fence = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(c.w + 2, 3.2)), chainMat);
          fence.position.set(0, 1.6, fz);
          cg.add(fence);
        }
      }

      // Floodlight poles at court corners
      if (cIdx < 4) {
        for (const [lx, lz] of [[-c.w * 0.5 - 1.0, -c.d * 0.5 - 1.0], [c.w * 0.5 + 1.0, c.d * 0.5 + 1.0]]) {
          const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 9.2, 6)), darkMetalMat);
          pole.position.set(lx, 4.6, lz);
          const bar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.5, 0.36, 0.55)), goldGlowMat);
          bar.position.set(lx, 9.2, lz);
          cg.add(pole, bar);
        }
      }
    }

    // Monumental Giant Basketball Hoop Skyline Arches over Grand Avenue (`z = -6, -62, -118`)
    for (let a = 0; a < 3; a++) {
      const az = -6 - a * 56;
      const archRing = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(13.5, 0.24, 8, 24, Math.PI)),
        a % 2 === 0 ? pinkGlowMat : goldGlowMat,
      );
      archRing.position.set(0, 4.2, az);
      const pylonL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.9, 15.0, 0.9)), darkMetalMat);
      pylonL.position.set(-13.5, 7.5, az);
      const pylonR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.9, 15.0, 0.9)), darkMetalMat);
      pylonR.position.set(13.5, 7.5, az);
      // Giant floating neon basketball icon crowning the city arch
      const bballCrown = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(1.75, 14, 12)),
        this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff6e24, emissive: 0xaa2800, emissiveIntensity: 0.75, roughness: 0.4 })),
      );
      bballCrown.position.set(0, 17.8, az);
      const crownRim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(2.3, 0.14, 8, 20)), goldGlowMat);
      crownRim.rotation.x = Math.PI * 0.5;
      crownRim.position.set(0, 16.2, az);
      this.root.add(archRing, pylonL, pylonR, bballCrown, crownRim);
    }

    // -------------------------------------------------------------------------
    // 4. MEGA LAUNCH RAMP + CATCH LANDING RAMP + SIDE STUNT RAMPS
    // -------------------------------------------------------------------------
    const buildNeonRamp = (cx: number, zStart: number, zEnd: number, width: number, hStart: number, hEnd: number, accent: THREE.Material) => {
      const len = Math.abs(zEnd - zStart);
      const midZ = (zStart + zEnd) * 0.5;
      const midY = (hStart + hEnd) * 0.5;
      const slopeAng = Math.atan2(hEnd - hStart, len);
      const hyp = Math.hypot(len, hEnd - hStart);

      const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(width, 0.45, hyp)), darkMetalMat);
      deck.position.set(cx, midY, midZ);
      deck.rotation.x = zEnd < zStart ? slopeAng : -slopeAng;
      this.root.add(deck);

      for (const sx of [-width * 0.5 + 0.18, width * 0.5 - 0.18]) {
        const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.22, hyp)), accent);
        rail.position.set(cx + sx, midY + 0.26, midZ);
        rail.rotation.x = deck.rotation.x;
        this.root.add(rail);
      }
      // Support piers underneath
      const maxH = Math.max(hStart, hEnd);
      if (maxH > 1.0) {
        const pier = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(width * 0.82, maxH, 1.4)), darkMetalMat);
        pier.position.set(cx, maxH * 0.5, zEnd < zStart ? zEnd + 1.2 : zStart + 1.2);
        this.root.add(pier);
      }
    };

    // Main Mega Stratosphere Launch Ramp (`z: -36 -> -49`, rising `0m -> 7.2m` heading -Z)
    buildNeonRamp(0, -36, -49, 7.6, 0.0, 7.2, pinkGlowMat);
    // Catch Landing Ramp (`z: -101 -> -119`, descending `8.2m -> 0.0m` heading -Z)
    buildNeonRamp(0, -101, -119, 8.8, 8.2, 0.0, cyanGlowMat);
    // Side Stunt Ramps around Midtown & Side Courts
    buildNeonRamp(-22, -46, -54, 4.4, 0.0, 3.6, goldGlowMat);
    buildNeonRamp(22, -46, -54, 4.4, 0.0, 3.6, violetGlowMat);
    buildNeonRamp(-22, -88, -96, 4.4, 0.0, 3.8, cyanGlowMat);
    buildNeonRamp(22, -88, -96, 4.4, 0.0, 3.8, pinkGlowMat);

    // -------------------------------------------------------------------------
    // 5. GIANT CITY SKYLINE BUILDINGS, PALM TREES & STREETLAMPS
    // -------------------------------------------------------------------------
    for (let f = 0; f < 3; f++) {
      this.facadeMats.push(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            map: this.createCityTowerTexture(f, maxAniso),
            roughness: 0.65,
            metalness: 0.22,
          }),
        ),
      );
    }
    const rng = seededRand(2599);

    // Street-meet flanking low-rise shops + Giant Basketball City perimeter skyscrapers
    const blockCoords: { x: number; z: number; w: number; d: number; h: number }[] = [
      // Street-meet flanking blocks (`z = +28 .. +88`, outside `x = ±24`)
      { x: -29, z: 76, w: 12, d: 14, h: 11 }, { x: 29, z: 76, w: 12, d: 14, h: 12 },
      { x: -30, z: 54, w: 13, d: 16, h: 15 }, { x: 30, z: 54, w: 13, d: 16, h: 14 },
      { x: -29, z: 32, w: 12, d: 14, h: 13 }, { x: 29, z: 32, w: 12, d: 14, h: 16 },
      // Giant Basketball City towering blocks (`x = ±56..±78` and `z = -165..-12`)
      { x: -58, z: -24, w: 14, d: 18, h: 32 }, { x: 58, z: -24, w: 14, d: 18, h: 36 },
      { x: -76, z: -26, w: 16, d: 22, h: 48 }, { x: 76, z: -26, w: 16, d: 22, h: 44 },
      { x: -58, z: -54, w: 14, d: 16, h: 28 }, { x: 58, z: -54, w: 14, d: 16, h: 34 },
      { x: -58, z: -80, w: 14, d: 18, h: 42 }, { x: 58, z: -80, w: 14, d: 18, h: 38 },
      { x: -76, z: -82, w: 16, d: 22, h: 52 }, { x: 76, z: -82, w: 16, d: 22, h: 50 },
      { x: -58, z: -126, w: 15, d: 20, h: 46 }, { x: 58, z: -126, w: 15, d: 20, h: 40 },
      { x: -32, z: -132, w: 15, d: 18, h: 34 }, { x: 32, z: -132, w: 15, d: 18, h: 30 },
      // Far horizon towers (`z = -168..-176`)
      { x: -42, z: -170, w: 16, d: 14, h: 54 }, { x: -18, z: -172, w: 14, d: 14, h: 46 },
      { x: 18, z: -172, w: 14, d: 14, h: 48 }, { x: 42, z: -170, w: 16, d: 14, h: 56 },
    ];
    for (let i = 0; i < blockCoords.length; i++) {
      const b = blockCoords[i];
      const tower = new THREE.Mesh(boxGeo, this.facadeMats[i % this.facadeMats.length]);
      tower.scale.set(b.w, b.h, b.d);
      tower.position.set(b.x, b.h * 0.5, b.z);
      const crown = new THREE.Mesh(
        boxGeo,
        i % 3 === 0 ? pinkGlowMat : i % 3 === 1 ? cyanGlowMat : goldGlowMat,
      );
      crown.scale.set(b.w + 0.2, 0.28, b.d + 0.2);
      crown.position.set(b.x, b.h + 0.14, b.z);
      this.root.add(tower, crown);
    }

    // Palm trees & boulevard streetlamps
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1e1424, roughness: 0.9 }));
    const frondMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x162426, roughness: 0.8 }));
    for (let pz = 84; pz >= -150; pz -= 26) {
      for (const side of [-1, 1]) {
        const px = side * (pz > 16 ? 21.0 : 16.5);
        const palm = new THREE.Group();
        palm.position.set(px, 0, pz);
        const trunk = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.24, 10.2, 6)), trunkMat);
        trunk.position.y = 5.1;
        trunk.rotation.z = (rng() - 0.5) * 0.14;
        palm.add(trunk);
        for (let f = 0; f < 6; f++) {
          const frond = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 0.08, 0.45)), frondMat);
          frond.position.set(0, 10.1, 0);
          frond.rotation.y = (f / 6) * Math.PI * 2;
          frond.rotation.z = -0.35;
          palm.add(frond);
        }
        this.root.add(palm);

        const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 7.6, 6)), darkMetalMat);
        pole.position.set(px - side * 1.4, 3.8, pz + 7.5);
        const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.1, 0.24, 0.4)), goldGlowMat);
        lamp.position.set(px - side * 2.0, 7.6, pz + 7.5);
        this.root.add(pole, lamp);
      }
    }

    // Main court floodlights
    for (const [lx, lz] of [[-16, 48], [16, 48], [-15, -24], [15, -24], [-15, -78], [15, -78]]) {
      const spot = new THREE.PointLight(lx < 0 ? 0xff7ae0 : 0xffd286, 26, 44);
      spot.position.set(lx, 8.8, lz);
      this.root.add(spot);
    }

    // -------------------------------------------------------------------------
    // 6. LAYERED CLOUD DECK (`y = 26..42`) + STRATOSPHERE STARS & EARTH LIMB (`y > 40`)
    // -------------------------------------------------------------------------
    this.root.add(this.cloudDeckGroup);
    const cloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.createCloudPuffTexture(maxAniso),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const cloudGeo = this.trackGeo(new THREE.PlaneGeometry(58, 58));
    for (let c = 0; c < 34; c++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat);
      const ringAngle = (c / 34) * Math.PI * 2;
      const rad = 18 + (c % 4) * 24;
      const bx = Math.cos(ringAngle) * rad + (c % 2 === 0 ? -8 : 8);
      const by = 27.5 + (c % 5) * 3.1;
      const bz = -72 + Math.sin(ringAngle) * (rad * 0.9);
      puff.rotation.x = -Math.PI * 0.5;
      puff.rotation.z = c * 0.47;
      puff.position.set(bx, by, bz);
      this.cloudDeckGroup.add(puff);
      this.cloudPuffs.push({ mesh: puff, baseX: bx, baseY: by, baseZ: bz, speed: 0.4 + (c % 3) * 0.25, phase: c * 0.8 });
    }

    this.root.add(this.stratosphereGroup);
    this.stratosphereGroup.visible = false;

    const starGeo = this.trackGeo(new THREE.BoxGeometry(0.45, 0.45, 0.45));
    const starMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xeef5ff }));
    const starMesh = new THREE.InstancedMesh(starGeo, starMat, 750);
    for (let i = 0; i < 750; i++) {
      const th = rng() * Math.PI * 2;
      const uY = 0.08 + rng() * 0.92; // Upper hemisphere above cloud deck
      const rad = 145 + rng() * 140;
      const horiz = Math.sqrt(Math.max(0, 1 - uY * uY));
      this._tmpPos.set(Math.cos(th) * horiz * rad, 36 + uY * rad, -72 + Math.sin(th) * horiz * rad);
      this._tmpQuat.identity();
      this._tmpScale.setScalar(0.6 + rng() * 1.5);
      this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
      starMesh.setMatrixAt(i, this._tmpMat);
    }
    starMesh.instanceMatrix.needsUpdate = true;
    this.stratosphereGroup.add(starMesh);

    // Giant glowing Earth curvature arc visible in the stratosphere horizon above the clouds!
    const earthTex = this.createEarthNightTexture(maxAniso);
    this.earthMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: earthTex,
        emissiveMap: earthTex,
        emissive: new THREE.Color(0x98b4ff),
        emissiveIntensity: 1.25,
        roughness: 0.35,
        metalness: 0.14,
      }),
    );
    this.earthLimb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(185, 48, 32)), this.earthMat);
    this.earthLimb.position.set(0, -148, -190);
    const atmoShell = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(191, 40, 28)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x52a8ff,
          transparent: true,
          opacity: 0.24,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    this.earthLimb.add(atmoShell);
    this.stratosphereGroup.add(this.earthLimb);

    // -------------------------------------------------------------------------
    // 7. HOLOGRAM BUTTERFLIES OVER SHOWCASE COURT
    // -------------------------------------------------------------------------
    const wingTex = this.createButterflyWingTexture(maxAniso);
    this.wingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: wingTex,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const wingGeo = this.trackGeo(new THREE.PlaneGeometry(0.75, 0.62));
    for (let b = 0; b < 10; b++) {
      const bg = new THREE.Group();
      const wL = new THREE.Group();
      const wR = new THREE.Group();
      const mL = new THREE.Mesh(wingGeo, this.wingMat);
      mL.rotation.x = -Math.PI * 0.5;
      mL.position.x = -0.38;
      wL.add(mL);
      const mR = new THREE.Mesh(wingGeo, this.wingMat);
      mR.rotation.x = -Math.PI * 0.5;
      mR.scale.x = -1;
      mR.position.x = 0.38;
      wR.add(mR);
      bg.add(wL, wR);
      this.root.add(bg);
      this.butterflies.push({
        group: bg,
        wingL: wL,
        wingR: wR,
        cx: (rng() - 0.5) * 18,
        cy: 2.5 + rng() * 3.2,
        cz: -24 + (rng() - 0.5) * 14,
        phase: rng() * Math.PI * 2,
        speed: 0.7 + rng() * 0.6,
      });
    }

    // -------------------------------------------------------------------------
    // 8. 14 KID-RIDDEN DIRT BIKES (Lead Pack + Street Meet Kids + Giant City Ramp Jumpers)
    // -------------------------------------------------------------------------
    this.bikeTexMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createBikeDecalTexture(maxAniso),
        roughness: 0.28,
        metalness: 0.52,
      }),
    );
    const bikeColors = [0xff36bd, 0x4de6ff, 0xffd356, 0x9b44ff, 0xff5a36, 0x4effc4];

    // 4 Lead Pack kids (Street Meet -> Court Drifts -> City Race -> Stratosphere Cloud Tail-Whip!)
    const leadParks: [number, number][] = [
      [-1.5, 58.0], [2.4, 55.5], [-4.4, 53.0], [5.0, 59.5],
    ];
    for (let i = 0; i < 4; i++) {
      const rig = this.buildCityDirtbike(bikeColors[i % bikeColors.length], chromeMat, darkMetalMat, i, 'lead-pack', leadParks[i], 0, 0);
      this.root.add(rig.group, rig.smoke, rig.dirtSpecks, rig.trail);
      this.bikes.push(rig);
    }

    // 4 Wide Street Meet kids popping stationary burnouts/wheelies & slow passes (`z = +46..+72`)
    const meetParks: [number, number][] = [
      [-8.6, 52.0], [8.8, 50.0], [-7.2, 66.0], [7.6, 65.0],
    ];
    for (let i = 0; i < 4; i++) {
      const rig = this.buildCityDirtbike(bikeColors[(i + 2) % bikeColors.length], chromeMat, darkMetalMat, 4 + i, 'street-meet', meetParks[i], 0, 56);
      this.root.add(rig.group, rig.smoke, rig.dirtSpecks, rig.trail);
      this.bikes.push(rig);
    }

    // 6 Giant Basketball City & Side-Ramp jumping kids (`z = -18..-132`)
    const cityLoops: { cx: number; cz: number; rx: number; rz: number; rampX: number; rampZ0: number; rampZ1: number }[] = [
      { cx: -36, cz: -24, rx: 10.5, rz: 6.2, rampX: -22, rampZ0: -46, rampZ1: -54 },
      { cx: 36, cz: -24, rx: 10.5, rz: 6.2, rampX: 22, rampZ0: -46, rampZ1: -54 },
      { cx: 0, cz: -78, rx: 11.5, rz: 6.5, rampX: -22, rampZ0: -88, rampZ1: -96 },
      { cx: -36, cz: -78, rx: 10.5, rz: 6.0, rampX: 22, rampZ0: -88, rampZ1: -96 },
      { cx: 36, cz: -78, rx: 10.5, rz: 6.0, rampX: -22, rampZ0: -46, rampZ1: -54 },
      { cx: 0, cz: -132, rx: 12.0, rz: 6.8, rampX: 22, rampZ0: -46, rampZ1: -54 },
    ];
    for (let i = 0; i < cityLoops.length; i++) {
      const cfg = cityLoops[i];
      const rig = this.buildCityDirtbike(
        bikeColors[(i + 1) % bikeColors.length],
        chromeMat,
        darkMetalMat,
        8 + i,
        'city-ramp',
        [cfg.cx, cfg.cz],
        cfg.cx,
        cfg.cz,
        cfg.rx,
        cfg.rz,
        cfg.rampX,
        cfg.rampZ0,
        cfg.rampZ1,
      );
      this.root.add(rig.group, rig.smoke, rig.dirtSpecks, rig.trail);
      this.bikes.push(rig);
    }

    this.root.add(this.courtContainer);
    this.root.add(this.propsContainer);
    this.root.add(this.crowdContainer);

    this.syncAssets(assets);
  }

  private buildCityDirtbike(
    paintHex: number,
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    idx: number,
    role: BikeRole,
    parkPos: [number, number],
    centerX: number,
    centerZ: number,
    rx = 11.5,
    rz = 6.5,
    rampX = 0,
    rampZ0 = -46,
    rampZ1 = -54,
  ): CityBikeRig {
    const grp = new THREE.Group();
    const tiltGroup = new THREE.Group();
    const whipGroup = new THREE.Group();
    grp.add(tiltGroup);
    tiltGroup.add(whipGroup);

    const procGroup = new THREE.Group();
    const glbMount = new THREE.Group();
    glbMount.visible = false;
    const riderGlbMount = new THREE.Group();
    riderGlbMount.position.set(0, 0.42, 0.12);
    riderGlbMount.visible = false;
    whipGroup.add(procGroup, glbMount);
    tiltGroup.add(riderGlbMount);

    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.24, metalness: 0.6 }),
    );
    const frame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.38, 0.48, 1.66)), darkMat);
    frame.position.set(0, 0.72, 0);
    const tankShroud = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.36, 0.78)), this.bikeTexMat);
    tankShroud.position.set(0, 0.92, -0.22);
    const seat = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.86)), darkMat);
    seat.position.set(0, 1.02, 0.28);
    const frontFender = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.08, 0.72)), accentMat);
    frontFender.position.set(0, 0.94, -0.84);
    frontFender.rotation.x = -0.28;
    const rearFender = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.08, 0.66)), accentMat);
    rearFender.position.set(0, 0.98, 0.84);
    rearFender.rotation.x = 0.22;
    const fork = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.34, 1.02, 0.12)), chromeMat);
    fork.position.set(0, 0.82, -0.66);
    fork.rotation.x = 0.38;
    const bars = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.96, 0.07, 0.09)), chromeMat);
    bars.position.set(0, 1.24, -0.48);
    const head = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.26, 0.18, 0.09)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff8d8 })),
    );
    head.position.set(0, 1.0, -0.82);

    const tireGeo = this.trackGeo(new THREE.TorusGeometry(0.38, 0.11, 8, 14));
    tireGeo.rotateY(Math.PI * 0.5);
    const hubGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.18, 8));
    hubGeo.rotateZ(Math.PI * 0.5);
    const wheelF = new THREE.Mesh(tireGeo, darkMat);
    wheelF.position.set(0, 0.42, -0.84);
    wheelF.add(new THREE.Mesh(hubGeo, chromeMat));
    const wheelR = new THREE.Mesh(tireGeo, darkMat);
    wheelR.position.set(0, 0.42, 0.82);
    wheelR.add(new THREE.Mesh(hubGeo, chromeMat));

    procGroup.add(frame, tankShroud, seat, frontFender, rearFender, fork, bars, head, wheelF, wheelR);

    const smokeMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xd9c8f4, transparent: true, opacity: 0.38, depthWrite: false }),
    );
    const smoke = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.26, 0.22, 0.26)), smokeMat, 14);

    const dirtMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xd49654, transparent: true, opacity: 0.84 }),
    );
    const dirtSpecks = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.065, 0.065, 0.065)), dirtMat, 20);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: paintHex,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const trail = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.45, 3.8)), trailMat);
    trail.rotation.x = -Math.PI * 0.5;

    return {
      group: grp,
      tiltGroup,
      whipGroup,
      procGroup,
      glbMount,
      riderGlbMount,
      wheelF,
      wheelR,
      smoke,
      dirtSpecks,
      trail,
      role,
      phase: idx * 1.12,
      baseRadiusX: rx,
      baseRadiusZ: rz,
      centerX,
      centerZ,
      parkPos,
      wheelAngle: 0,
      smokeAngle: 0,
      rampX,
      rampZ0,
      rampZ1,
    };
  }

  private syncAssets(assets: AssetStore): void {
    const geminiKeys = Object.keys(assets.geminiTextures).sort().join(',');
    const sig = [
      assets.dirtbikeGlbs.map((m) => m.filename).join(','),
      assets.dirtbikeRiderGlbs.map((m) => m.filename).join(','),
      assets.crowdGlbs.map((m) => m.filename).join(','),
      assets.propGlbs.map((m) => m.filename).join(','),
      assets.courtGlbs.map((m) => m.filename).join(','),
      geminiKeys,
    ].join('|');
    if (sig === this.lastAssetSig) return;
    this.lastAssetSig = sig;

    const g = assets.geminiTextures;
    if (g['ps2_dirtbike_motocross.jpg'] && this.bikeTexMat) {
      this.bikeTexMat.map = g['ps2_dirtbike_motocross.jpg'];
      this.bikeTexMat.needsUpdate = true;
    }
    if (g['ps2_earth_night_lights.jpg'] && this.earthMat) {
      this.earthMat.map = g['ps2_earth_night_lights.jpg'];
      this.earthMat.emissiveMap = g['ps2_earth_night_lights.jpg'];
      this.earthMat.needsUpdate = true;
    }

    // Mount real dirtbike + kid-sized rider model onto EVERY bike
    for (let i = 0; i < this.bikes.length; i++) {
      const bike = this.bikes[i];
      while (bike.glbMount.children.length > 0) bike.glbMount.remove(bike.glbMount.children[0]);
      while (bike.riderGlbMount.children.length > 0) bike.riderGlbMount.remove(bike.riderGlbMount.children[0]);

      let bikeH = 1.16;
      if (assets.dirtbikeGlbs.length > 0) {
        const src = assets.dirtbikeGlbs[i % assets.dirtbikeGlbs.length];
        const bClone = cloneSkeleton(src.scene) as THREE.Group;
        const bSize = src.scene.userData.boxSize as THREE.Vector3 | undefined;
        if (bSize) bikeH = bSize.y;
        bike.glbMount.add(bClone);
        bike.glbMount.visible = true;
        bike.procGroup.visible = false;
      } else {
        bike.glbMount.visible = false;
        bike.procGroup.visible = true;
      }

      const riderPool = assets.dirtbikeRiderGlbs.length > 0 ? assets.dirtbikeRiderGlbs : assets.crowdGlbs;
      if (riderPool.length > 0) {
        const rSrc = riderPool[i % riderPool.length];
        const rClone = cloneSkeleton(rSrc.scene) as THREE.Group;
        const isDed = assets.dirtbikeRiderGlbs.length > 0;
        bike.riderGlbMount.add(rClone);
        // Kid proportions (0.72-0.76 scale) seated cleanly on the saddle gripping bars
        bike.riderGlbMount.position.set(0, bikeH * (isDed ? 0.36 : 0.40), isDed ? 0.08 : 0.14);
        bike.riderGlbMount.rotation.set(isDed ? -0.14 : -0.26, Math.PI, 0);
        bike.riderGlbMount.scale.setScalar(isDed ? 0.76 : 0.70);
        bike.riderGlbMount.visible = true;
      } else {
        bike.riderGlbMount.visible = false;
      }
    }

    // Mount court GLBs across showcase & midtown courts
    while (this.courtContainer.children.length > 0) this.courtContainer.remove(this.courtContainer.children[0]);
    if (assets.courtGlbs.length > 0) {
      const courtSpots: [number, number][] = [
        [-11.8, -31.5], [11.8, -16.5], [-11.8, -85.0], [11.8, -71.0],
      ];
      for (let i = 0; i < courtSpots.length; i++) {
        const [cx, cz] = courtSpots[i];
        const cInst = cloneSkeleton(assets.courtGlbs[i % assets.courtGlbs.length].scene) as THREE.Group;
        cInst.position.set(cx, 0.04, cz);
        this.courtContainer.add(cInst);
      }
    }

    // Populate dense real crowd behind barricades along BOTH Wide Street Meet (`+28..+84`) AND Grand Avenue (`-14..-136`)
    while (this.crowdContainer.children.length > 0) this.crowdContainer.remove(this.crowdContainer.children[0]);
    this.spectators = [];
    if (assets.crowdGlbs.length > 0) {
      // 1) 48 spectators cheering behind Street Meet barricades (`x = ±18.2..19.2`, `z = +27..+85`)
      for (let i = 0; i < 48; i++) {
        const sideX = i % 2 === 0 ? -1 : 1;
        const row = (i >> 1) % 2;
        const col = Math.floor(i / 4);
        const pz = 28 + (col / 11) * 56;
        const px = sideX * (18.2 + row * 0.95);
        const src = assets.crowdGlbs[i % assets.crowdGlbs.length];
        const inst = cloneSkeleton(src.scene) as THREE.Group;
        const w = new THREE.Group();
        w.add(inst);
        w.position.set(px, 0.02, pz);
        w.rotation.y = sideX < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        this.crowdContainer.add(w);
        this.spectators.push({ wrapper: w, baseY: 0.02, phase: i * 0.58 });
      }
      // 2) 56 spectators cheering behind City Boulevard barricades (`x = ±15.8..16.8`, `z = -14..-138`)
      for (let i = 0; i < 56; i++) {
        const sideX = i % 2 === 0 ? -1 : 1;
        const row = (i >> 1) % 2;
        const col = Math.floor(i / 4);
        const pz = -16 - (col / 13) * 120;
        if (Math.abs(pz + 54) < 8 || Math.abs(pz + 104) < 8) continue;
        const px = sideX * (15.8 + row * 0.95);
        const src = assets.crowdGlbs[(i + 3) % assets.crowdGlbs.length];
        const inst = cloneSkeleton(src.scene) as THREE.Group;
        const w = new THREE.Group();
        w.add(inst);
        w.position.set(px, 0.02, pz);
        w.rotation.y = sideX < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        this.crowdContainer.add(w);
        this.spectators.push({ wrapper: w, baseY: 0.02, phase: (48 + i) * 0.58 });
      }
    }

    // Mount real prop GLBs along both zones behind barricades
    while (this.propsContainer.children.length > 0) this.propsContainer.remove(this.propsContainer.children[0]);
    if (assets.propGlbs.length > 0) {
      const spots: [number, number, number][] = [
        [-19.5, 42.0, 0.2], [19.5, 44.0, -0.3], [-19.5, 70.0, 0.4], [19.5, 72.0, -0.4],
        [-17.0, -18.0, 0.2], [17.0, -18.0, -0.2], [-17.0, -72.0, 0.3], [17.0, -72.0, -0.3],
      ];
      for (let i = 0; i < spots.length; i++) {
        const [px, pz, ry] = spots[i];
        const src = assets.propGlbs[i % assets.propGlbs.length];
        const inst = cloneSkeleton(src.scene) as THREE.Group;
        inst.position.set(px, 0.02, pz);
        inst.rotation.y = ry;
        this.propsContainer.add(inst);
      }
    }
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  /** Computes exact deterministic position, attitude, tail-whip yaw, and altitude for the Lead Pack bikes along the 24s loop. */
  private evalLeadPackPose(cyc: number, idx: number): {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    roll: number;
    tailWhip: number;
    isMoving: number;
    inJump: number;
  } {
    const laneOff = (idx - 1.5) * 2.15;
    const park = this.bikes[idx]?.parkPos ?? [laneOff, 56];

    // Segment 1: 0.0..3.8s Wide Street Meet (stationary burnout & wheelie -> rolling launch at 2.8s)
    if (cyc < 3.8) {
      const launch = smoothstep(2.6, 3.8, cyc);
      const px = THREE.MathUtils.lerp(park[0], laneOff * 0.85, launch);
      const pz = THREE.MathUtils.lerp(park[1], 30.0 - idx * 3.5, launch);
      const yaw = (idx % 2 === 0 ? -0.18 : 0.18) * (1 - launch) + Math.sin(cyc * 2.0 + idx) * 0.08;
      const wheelie = (1 - launch) * (0.42 + Math.max(0, Math.sin(cyc * 2.4 + idx)) * 0.22) + launch * 0.28;
      return { x: px, y: 0.04 + wheelie * 0.16, z: pz, yaw, pitch: wheelie, roll: 0, tailWhip: 0, isMoving: launch, inJump: 0 };
    }

    // Segment 2: 3.8..11.4s Weaving & Drifting around Showcase Basketball Court (`z = -24`, centered `(0, -24)`)
    if (cyc < 11.4) {
      const f = (cyc - 3.8) / 7.6; // 0..1
      const entryBlend = smoothstep(0.0, 0.18, f);
      const exitBlend = smoothstep(0.84, 1.0, f);
      const ang = -Math.PI * 0.5 + f * Math.PI * 2.25 + idx * 0.34;
      const rx = 12.2 + (idx % 2) * 1.9;
      const rz = 7.4 + (idx % 3) * 1.2;
      let px = Math.cos(ang) * rx;
      let pz = -24.0 + Math.sin(ang) * rz;
      const tangX = -Math.sin(ang) * rx;
      const tangZ = Math.cos(ang) * rz;
      let yaw = Math.atan2(-tangX, -tangZ) + Math.sin(cyc * 2.5 + idx) * 0.24;

      if (entryBlend < 1) {
        px = THREE.MathUtils.lerp(laneOff * 0.85, px, entryBlend);
        pz = THREE.MathUtils.lerp(30.0 - idx * 3.5, pz, entryBlend);
      }
      if (exitBlend > 0) {
        px = THREE.MathUtils.lerp(px, laneOff * 0.9, exitBlend);
        pz = THREE.MathUtils.lerp(pz, 10.0 - idx * 2.8, exitBlend);
        const exitYawDiff = Math.atan2(Math.sin(0 - yaw), Math.cos(0 - yaw));
        yaw = yaw + exitYawDiff * exitBlend;
      }
      const driftRoll = -0.36 - Math.sin(cyc * 2.1 + idx) * 0.14;
      const wheelie = Math.max(0, Math.sin(cyc * 2.2 + idx)) * 0.36;
      return { x: px, y: 0.04 + wheelie * 0.12, z: pz, yaw, pitch: wheelie, roll: driftRoll, tailWhip: 0, isMoving: 1, inJump: 0 };
    }

    // Segment 3: 11.4..15.2s Moderately Fast Straight Racing Sprint down Grand Avenue toward Mega Launch Ramp (`z: +10 -> -36`)
    if (cyc < 15.2) {
      const f = (cyc - 11.4) / 3.8;
      const px = THREE.MathUtils.lerp(laneOff * 0.9, idx === 0 ? 0.0 : laneOff * 0.72, smoothstep(0.5, 1.0, f));
      const pz = THREE.MathUtils.lerp(10.0 - idx * 2.6, -36.0 - idx * 2.0, f);
      const weave = Math.sin(f * Math.PI * 2 + idx) * 0.08;
      const wheelie = smoothstep(0.25, 0.95, f) * (idx === 0 ? 0.26 : 0.20);
      return { x: px, y: 0.04, z: pz, yaw: weave, pitch: wheelie, roll: -weave * 1.4, tailWhip: 0, isMoving: 1, inJump: 0 };
    }

    // Segment 4: 15.2..21.2s MEGA STRATOSPHERE JUMP UP PAST CLOUDS -> SLOW-MO TAIL WHIP -> CATCH LANDING RAMP!
    if (cyc < 21.2) {
      // Sub-phase 4a: 15.2..16.0s Climbing the 7.2m Launch Ramp (`z: -36 -> -49`, `y: 0 -> 7.2`)
      if (cyc < 16.0) {
        const rf = (cyc - 15.2) / 0.8;
        const px = idx === 0 ? 0.0 : laneOff * 0.75;
        const pz = THREE.MathUtils.lerp(-36.0, -49.0, rf);
        const py = THREE.MathUtils.lerp(0.05, 7.25, rf);
        return { x: px, y: py, z: pz, yaw: 0, pitch: 0.52, roll: 0, tailWhip: 0, isMoving: 1, inJump: rf };
      }

      // Sub-phase 4b: 16.0..20.4s Stratosphere Flight past Clouds (`y` peaks at `58.5m` at `cyc = 18.2s`, `z: -49 -> -102`)
      if (cyc < 20.4) {
        const af = (cyc - 16.0) / 4.4;
        const px = (idx === 0 ? 0.0 : laneOff * 1.45) + Math.sin(af * Math.PI) * (idx === 0 ? 0 : (idx % 2 === 0 ? -2.2 : 2.2));
        const pz = THREE.MathUtils.lerp(-49.0, -102.0, af);
        const arcHeight = Math.sin(af * Math.PI);
        const py = THREE.MathUtils.lerp(7.25, 8.2, af) + Math.pow(arcHeight, 0.82) * (idx === 0 ? 51.0 : 41.0 - idx * 3.0);

        // Slow-mo Tail Whip (`af = 0.22..0.78`): bike frame whips 145 deg sideways & snaps back!
        const whipBell = Math.sin(clamp01((af - 0.18) / 0.64) * Math.PI);
        const tailWhip = whipBell * (idx % 2 === 0 ? 2.45 : -2.25);
        const pitch = Math.cos(af * Math.PI) * 0.58;
        const roll = whipBell * (idx % 2 === 0 ? -0.38 : 0.38);
        return { x: px, y: py, z: pz, yaw: 0, pitch, roll, tailWhip, isMoving: 1, inJump: 1 };
      }

      // Sub-phase 4c: 20.4..21.2s Riding down Catch Landing Ramp (`z: -102 -> -119`, `y: 8.2 -> 0.0`)
      const lf = (cyc - 20.4) / 0.8;
      const px = idx === 0 ? 0.0 : laneOff * 0.9;
      const pz = THREE.MathUtils.lerp(-102.0, -119.0, lf);
      const py = THREE.MathUtils.lerp(8.2, 0.06, lf);
      return { x: px, y: py, z: pz, yaw: 0, pitch: -0.44, roll: 0, tailWhip: 0, isMoving: 1, inJump: 1 - lf };
    }

    // Segment 5: 21.2..24.0s Hard Midtown Drift & Loop back toward Wide Street Meet
    const df = (cyc - 21.2) / 2.8;
    const sweepAng = df * Math.PI;
    const px = Math.sin(sweepAng) * (9.5 + idx * 1.4);
    const pz = THREE.MathUtils.lerp(-119.0, park[1], smoothstep(0.15, 1.0, df));
    const yaw = df < 0.45 ? -0.55 : Math.PI;
    return {
      x: px,
      y: 0.04,
      z: pz,
      yaw,
      pitch: 0.18,
      roll: df < 0.7 ? -0.34 : 0,
      tailWhip: 0,
      isMoving: 1,
      inJump: 0,
    };
  }

  public update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const t = song.time;
    const cyc = ((t % DIRT_BIKES_CYCLE_SEC) + DIRT_BIKES_CYCLE_SEC) % DIRT_BIKES_CYCLE_SEC;
    const safeDt = song.isSilence ? 0 : Math.min(0.05, Math.max(0, dt));
    const beat = song.beatPulse;

    if (this.camRef && this.camRef.far !== 480) {
      this.camRef.far = 480;
      this.camRef.updateProjectionMatrix();
    }

    // Slow-mo time dilation curves for Wheelies (1.8s), Court Drift Apex (9.4s), & Stratosphere Tail Whip (18.2s)
    const slowMeet = Math.exp(-Math.pow((cyc - 1.8) / 0.8, 2)) * 0.74;
    const slowDrift = Math.exp(-Math.pow((cyc - 9.4) / 0.9, 2)) * 0.80;
    const slowTailWhip = Math.exp(-Math.pow((cyc - 18.2) / 1.15, 2)) * 0.84;
    const timeScale = Math.max(0.16, 1.0 - slowMeet - slowDrift - slowTailWhip);

    let heroX = 0;
    let heroY = 0;
    let heroZ = 58;
    let heroYaw = 0;

    for (let i = 0; i < this.bikes.length; i++) {
      const bike = this.bikes[i];
      let px = 0;
      let py = 0.04;
      let pz = 0;
      let yaw = 0;
      let pitch = 0;
      let roll = 0;
      let tailWhip = 0;
      let isMoving = 1;
      let inJump = 0;

      if (bike.role === 'lead-pack') {
        const pose = this.evalLeadPackPose(cyc, i);
        px = pose.x;
        py = pose.y;
        pz = pose.z;
        yaw = pose.yaw;
        pitch = pose.pitch;
        roll = pose.roll;
        tailWhip = pose.tailWhip;
        isMoving = pose.isMoving;
        inJump = pose.inJump;
      } else if (bike.role === 'street-meet') {
        // Kids hanging out & popping wheelies / donuts in Wide Street Meet (`z = +46..+72`)
        const meetDrift = smoothstep(0.8, 2.2, Math.sin(t * 0.7 + bike.phase) + 1.0);
        const orbitAng = t * 1.15 + bike.phase;
        px = THREE.MathUtils.lerp(bike.parkPos[0], Math.cos(orbitAng) * 6.5, meetDrift * 0.45);
        pz = THREE.MathUtils.lerp(bike.parkPos[1], 58 + Math.sin(orbitAng) * 11.0, meetDrift * 0.45);
        yaw = (i % 2 === 0 ? -0.42 : 0.42) + Math.sin(t * 1.5 + bike.phase) * 0.35;
        pitch = 0.34 + Math.max(0, Math.sin(t * 2.5 * timeScale + bike.phase)) * 0.32;
        roll = -meetDrift * 0.18;
        py = 0.04 + pitch * 0.16;
        isMoving = 0.25 + meetDrift * 0.55;
      } else {
        // City & Basketball Court stunt kids riding & hitting side ramps continuously!
        const ang = t * 1.08 + bike.phase;
        px = bike.centerX + Math.cos(ang) * bike.baseRadiusX;
        pz = bike.centerZ + Math.sin(ang) * bike.baseRadiusZ;
        const tx = -Math.sin(ang) * bike.baseRadiusX;
        const tz = Math.cos(ang) * bike.baseRadiusZ;
        yaw = Math.atan2(-tx, -tz) + Math.sin(t * 2.2 + bike.phase) * 0.22;

        // Periodic stunt ramp air-time & side whip
        const jCyc = (t * 0.38 + bike.phase) % 4.0;
        if (jCyc < 1.35) {
          const jf = jCyc / 1.35;
          const air = Math.sin(jf * Math.PI);
          py = 0.04 + air * 14.5;
          pitch = Math.cos(jf * Math.PI) * 0.45;
          tailWhip = air * (i % 2 === 0 ? 1.45 : -1.45);
          inJump = air;
        } else {
          pitch = Math.max(0, Math.sin(t * 2.1 + bike.phase)) * 0.36;
          roll = -0.32 - Math.sin(t * 1.8 + bike.phase) * 0.12;
          py = 0.04 + pitch * 0.12;
        }
      }

      bike.group.position.set(px, py, pz);
      bike.group.rotation.set(0, yaw, 0);
      bike.tiltGroup.rotation.set(pitch, 0, roll);
      bike.whipGroup.rotation.set(0, tailWhip, 0);
      // Kid rider shifts grip subtly with the handlebars while the rear frame whips underneath
      bike.riderGlbMount.rotation.y = Math.PI + tailWhip * 0.16;

      // Wheel spins (deterministic fallback when dt === 0 during film still capture!)
      const rearRate = (isMoving * 24.0 + (1 - isMoving) * 32.0) * timeScale;
      const frontRate = isMoving * 22.0 * timeScale;
      if (safeDt > 0) {
        bike.wheelAngle -= safeDt * rearRate;
        bike.smokeAngle += safeDt * (isMoving * 3.8 + (1 - isMoving) * 5.0) * timeScale;
      } else {
        bike.wheelAngle = -t * rearRate * 0.35;
        bike.smokeAngle = t * 2.6 * timeScale;
      }
      bike.wheelR.rotation.x = bike.wheelAngle;
      bike.wheelF.rotation.x = bike.wheelAngle * (frontRate / Math.max(1, rearRate));

      bike.trail.position.set(px + Math.sin(yaw) * 1.4, Math.max(0.03, py), pz + Math.cos(yaw) * 1.4);
      bike.trail.rotation.y = yaw;
      bike.trail.visible = isMoving > 0.18;

      // Tire burnout smoke (grounded when on asphalt, golden cloud trail when airborne)
      const rearX = px + Math.sin(yaw) * 0.88;
      const rearZ = pz + Math.cos(yaw) * 0.88;
      for (let s = 0; s < 14; s++) {
        const life = (bike.smokeAngle + s * 0.21) % 1;
        this._tmpPos.set(
          rearX + Math.sin(s * 2.1 + bike.phase) * (0.2 + life * 1.3),
          Math.max(0.1, py) + life * (inJump > 0.2 ? 0.55 : 1.05),
          rearZ + Math.cos(s * 1.7 + bike.phase) * (0.2 + life * 1.3),
        );
        this._tmpQuat.identity();
        this._tmpScale.setScalar(0.65 + life * 1.45);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        bike.smoke.setMatrixAt(s, this._tmpMat);
      }
      bike.smoke.instanceMatrix.needsUpdate = true;

      // Slow-mo flying dirt specks & spark embers off knobby rear tire
      for (let d = 0; d < 20; d++) {
        const life = (bike.smokeAngle * 0.85 + d * 0.13 + bike.phase) % 1;
        const arcH = py + 0.15 + life * 1.6 - life * life * 1.25;
        const ejectX = Math.sin(yaw) * (0.65 + life * 2.5) + Math.sin(d * 2.8) * (0.28 + life * 1.0);
        const ejectZ = Math.cos(yaw) * (0.65 + life * 2.5) + Math.cos(d * 2.3) * (0.28 + life * 1.0);
        this._tmpPos.set(px + ejectX, Math.max(0.04, arcH), pz + ejectZ);
        this._tmpEuler.set(d + t * 5.0 * timeScale, d * 0.9, 0);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        this._tmpScale.setScalar(0.8 + (1 - life) * 0.75);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        bike.dirtSpecks.setMatrixAt(d, this._tmpMat);
      }
      bike.dirtSpecks.instanceMatrix.needsUpdate = true;

      if (i === 0) {
        heroX = px;
        heroY = py;
        heroZ = pz;
        heroYaw = yaw;
      }
    }

    // Drift cloud puffs gently above the city (`y = 27..42`)
    for (let c = 0; c < this.cloudPuffs.length; c++) {
      const cp = this.cloudPuffs[c];
      cp.mesh.position.set(
        cp.baseX + Math.sin(t * 0.18 * cp.speed + cp.phase) * 4.5,
        cp.baseY + Math.cos(t * 0.25 + cp.phase) * 0.8,
        cp.baseZ + Math.cos(t * 0.15 * cp.speed + cp.phase) * 3.5,
      );
    }

    // Hologram butterflies floating lazily over showcase court
    for (let b = 0; b < this.butterflies.length; b++) {
      const bf = this.butterflies[b];
      const flap = Math.sin(t * 7.5 * timeScale + bf.phase) * 0.58 + 0.12;
      bf.wingL.rotation.z = flap;
      bf.wingR.rotation.z = -flap;
      bf.group.position.set(
        bf.cx + Math.sin(t * bf.speed + bf.phase) * 1.3,
        bf.cy + Math.sin(t * 2.2 + bf.phase) * 0.35,
        bf.cz + Math.cos(t * bf.speed * 0.8 + bf.phase) * 1.1,
      );
      bf.group.rotation.y = Math.cos(t * bf.speed + bf.phase) * 0.8;
    }

    // Spectators cheering behind barricades
    for (let s = 0; s < this.spectators.length; s++) {
      const sp = this.spectators[s];
      sp.wrapper.position.y = sp.baseY + Math.max(0, Math.sin(t * 5.2 + sp.phase)) * (0.1 + beat * 0.12);
    }

    // -------------------------------------------------------------------------
    // MULTI-SHOT CINEMATIC CAMERA (Wide Street Meet -> Far-Up Top-Down City ->
    // Close Court Drift -> Fast Forward Tracking -> Stratosphere Cloud Tail-Whip -> Down Ramp)
    // -------------------------------------------------------------------------
    let targetMm = 28;
    let rollDeg = 0;

    if (cyc < 3.8) {
      // Shot 1: Wide Street Meet (camera at z = +34..+40 looking toward +68, NO basketball court in view!)
      const f = cyc / 3.8;
      this._desiredCamPos.set(THREE.MathUtils.lerp(-3.5, 2.2, f), 2.35, THREE.MathUtils.lerp(35.0, 41.0, f));
      this._desiredCamLook.set(0.0, 1.32, 66.0);
      targetMm = 22;
    } else if (cyc < 7.4) {
      // Shot 2: Far-Up Top-Down Giant Basketball City Bird's-Eye View (`y = 74m`)
      const f = (cyc - 3.8) / 3.6;
      this._desiredCamPos.set(Math.sin(f * Math.PI) * 5.0, 74.0, THREE.MathUtils.lerp(-24.0, -44.0, f));
      this._desiredCamLook.set(0.0, 0.0, THREE.MathUtils.lerp(-42.0, -64.0, f));
      targetMm = 21;
    } else if (cyc < 11.4) {
      // Shot 3: Swoop Down Close + Drifting Chase Around Basketball Courts
      const f = (cyc - 7.4) / 4.0;
      const swoopDown = smoothstep(0.0, 0.25, f);
      const sideSign = -1;
      const cx = heroX + Math.sin(heroYaw) * 4.8 + Math.cos(heroYaw) * (2.9 * sideSign);
      const cz = heroZ + Math.cos(heroYaw) * 4.8 - Math.sin(heroYaw) * (2.9 * sideSign);
      this._desiredCamPos.set(cx, THREE.MathUtils.lerp(18.0, 1.38, swoopDown), cz);
      this._desiredCamLook.set(heroX - Math.sin(heroYaw) * 0.4, heroY + 0.92, heroZ - Math.cos(heroYaw) * 0.4);
      targetMm = THREE.MathUtils.lerp(26, 35, 1 - timeScale);
      rollDeg = Math.sin(t * 1.4) * 4.2;
    } else if (cyc < 15.2) {
      // Shot 4: Moderately Fast Forward-Tracking Still Shot racing down Grand Basketball Boulevard
      this._desiredCamPos.set(heroX + 3.4, 1.75, heroZ - 8.2);
      this._desiredCamLook.set(heroX * 0.5, 1.25, heroZ + 2.8);
      targetMm = 32;
    } else if (cyc < 20.8) {
      // Shot 5: Mega-Ramp Launch Past Clouds into Stratosphere + Slow-Mo Tail Whip!
      const af = clamp01((cyc - 15.2) / 5.6);
      const orbitAng = THREE.MathUtils.lerp(-0.95, 0.85, af);
      const camDist = heroY > 24 ? 5.6 : 6.4;
      this._desiredCamPos.set(
        heroX + Math.sin(orbitAng) * camDist,
        heroY + (heroY > 24 ? -0.6 : 0.9),
        heroZ + Math.cos(orbitAng) * camDist,
      );
      this._desiredCamLook.set(heroX, heroY + 0.72, heroZ - 1.2);
      targetMm = heroY > 24 ? 28 : 26;
      rollDeg = Math.sin(af * Math.PI) * -5.5;
    } else {
      // Shot 6: Down-Ramp Touchdown & Hard City Drift
      this._desiredCamPos.set(heroX - 4.4, heroY + 1.85, heroZ + 5.8);
      this._desiredCamLook.set(heroX, heroY + 0.95, heroZ - 2.0);
      targetMm = 28;
    }

    if (this.camRef) {
      const snapCam = !this.camInit || song.isSilence || dt === 0;
      if (snapCam) {
        this.camSmoothPos.copy(this._desiredCamPos);
        this.camSmoothLook.copy(this._desiredCamLook);
        this.camInit = true;
      } else {
        // Quick clean cut when switching shot chapters, smooth tracking inside each shot
        const jumpDist = this.camSmoothPos.distanceTo(this._desiredCamPos);
        if (jumpDist > 16.0) {
          this.camSmoothPos.copy(this._desiredCamPos);
          this.camSmoothLook.copy(this._desiredCamLook);
        } else {
          const alpha = 1 - Math.exp(-safeDt * 6.0);
          this.camSmoothPos.lerp(this._desiredCamPos, alpha);
          this.camSmoothLook.lerp(this._desiredCamLook, alpha);
        }
      }

      this.camRef.position.copy(this.camSmoothPos);
      this.camRef.up.set(0, 1, 0);
      this.camRef.lookAt(this.camSmoothLook);
      if (rollDeg !== 0) this.camRef.rotateZ(THREE.MathUtils.degToRad(rollDeg));

      const targetFov = focalMmToFovDeg(targetMm);
      if (Math.abs(this.camRef.fov - targetFov) > 0.05) {
        this.camRef.fov = targetFov;
        this.camRef.updateProjectionMatrix();
      }
    }

    // Atmosphere & Stratosphere reveal: ONLY show stars & Earth horizon once past the clouds (`y > 24`)!
    const camAlt = this.camRef ? this.camRef.position.y : heroY;
    const altBlend = smoothstep(24.0, 44.0, Math.max(heroY, camAlt > 55 ? 0 : camAlt));
    const inStratosphere = heroY > 24.0 || (cyc >= 16.2 && cyc <= 20.4);
    this.stratosphereGroup.visible = inStratosphere;
    if (this.earthLimb) this.earthLimb.rotation.y = t * 0.08;

    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (this.scene.background instanceof THREE.Color) {
      this.workColor.copy(this.cityBg).lerp(this.stratBg, altBlend);
      this.scene.background.copy(this.workColor);
    }
    if (fog) {
      fog.color.copy(this.cityBg).lerp(this.stratBg, altBlend);
      fog.density = THREE.MathUtils.lerp(0.0046, 0.0009, altBlend);
    }

    // Rack focus: pull smoothly during slow-mo wheelies, drifts, and cloud tail-whip
    const bikeDist = this.camRef
      ? this.camRef.position.distanceTo(new THREE.Vector3(heroX, heroY + 0.8, heroZ))
      : 5.5;
    const rackPull = (Math.sin(t * 1.45) * 0.5 + 0.5) * (1.0 - timeScale * 0.45);
    const focusDistance = cyc >= 3.8 && cyc < 7.4
      ? 72.0
      : THREE.MathUtils.clamp(bikeDist + (rackPull - 0.35) * 4.0, 2.4, 18.0);
    const aperture = cyc >= 3.8 && cyc < 7.4
      ? 0.08
      : THREE.MathUtils.lerp(0.28, 0.52, clamp01(1.0 - timeScale * 0.7));

    return {
      cameraOverride: true,
      focusDistance,
      aperture,
      exposure: inStratosphere ? 1.24 : 1.18,
      starburstBoost: 0,
    };
  }

  private createSouthLaCourtTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 640;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#0d0918';
    c.fillRect(0, 0, 1024, 640);

    const rng = seededRand(301);
    for (let i = 0; i < 120; i++) {
      c.fillStyle = i % 3 === 0 ? 'rgba(255,54,189,0.10)' : i % 2 === 0 ? 'rgba(130,68,255,0.11)' : 'rgba(255,211,86,0.08)';
      c.beginPath();
      c.ellipse(rng() * 1024, rng() * 640, 26 + rng() * 68, 10 + rng() * 24, rng() * 0.4, 0, Math.PI * 2);
      c.fill();
    }

    c.strokeStyle = '#ff48cc';
    c.lineWidth = 8;
    c.strokeRect(42, 42, 940, 556);
    c.beginPath();
    c.moveTo(512, 42);
    c.lineTo(512, 598);
    c.stroke();

    c.strokeStyle = '#ffd356';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(512, 320, 92, 0, Math.PI * 2);
    c.stroke();

    c.fillStyle = 'rgba(128, 52, 235, 0.26)';
    c.fillRect(42, 224, 175, 192);
    c.fillRect(807, 224, 175, 192);
    c.strokeStyle = '#9b58ff';
    c.strokeRect(42, 224, 175, 192);
    c.strokeRect(807, 224, 175, 192);

    c.beginPath();
    c.arc(92, 320, 210, -Math.PI * 0.42, Math.PI * 0.42);
    c.stroke();
    c.beginPath();
    c.arc(932, 320, 210, Math.PI * 0.58, Math.PI * 1.42);
    c.stroke();

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBoulevardAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#090712';
    c.fillRect(0, 0, 512, 512);
    const rng = seededRand(88);
    for (let i = 0; i < 850; i++) {
      c.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(140,80,220,0.045)';
      c.fillRect(rng() * 512, rng() * 512, 6, 3);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 18);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createGrandAvenueTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#0d0917';
    c.fillRect(0, 0, 512, 512);
    const rng = seededRand(412);
    for (let i = 0; i < 120; i++) {
      c.fillStyle = i % 2 === 0 ? 'rgba(255,58,164,0.07)' : 'rgba(84,200,255,0.06)';
      c.beginPath();
      c.ellipse(rng() * 512, rng() * 512, 16 + rng() * 38, 6 + rng() * 14, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#ffcf4d';
    c.fillRect(247, 0, 6, 512);
    c.fillRect(259, 0, 6, 512);
    c.fillStyle = 'rgba(242,248,255,0.72)';
    for (const lx of [124, 388]) {
      for (let y = 16; y < 512; y += 64) c.fillRect(lx, y, 5, 34);
    }
    c.fillStyle = 'rgba(255,96,214,0.52)';
    c.fillRect(10, 0, 6, 512);
    c.fillRect(496, 0, 6, 512);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 22);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createCrossStreetTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#0e0a1a';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#ffd356';
    c.fillRect(0, 122, 256, 4);
    c.fillRect(0, 130, 256, 4);
    c.fillStyle = 'rgba(77,230,255,0.45)';
    c.fillRect(0, 8, 256, 4);
    c.fillRect(0, 244, 256, 4);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(12, 1);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createOuterAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#0b0816';
    c.fillRect(0, 0, 256, 256);
    const rng = seededRand(77);
    for (let i = 0; i < 500; i++) {
      c.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(160,90,255,0.04)';
      c.fillRect(rng() * 256, rng() * 256, 4, 2);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createChainLinkTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, 128, 128);
    c.strokeStyle = 'rgba(206, 214, 238, 0.72)';
    c.lineWidth = 3;
    for (let x = -128; x < 256; x += 24) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + 128, 128);
      c.stroke();
      c.beginPath();
      c.moveTo(x + 128, 0);
      c.lineTo(x, 128);
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 2);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createCityTowerTexture(kind: number, maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 512;
    const c = cv.getContext('2d')!;
    const rng = seededRand(901 + kind * 61);
    c.fillStyle = kind === 0 ? '#181028' : kind === 1 ? '#12122a' : '#1e1224';
    c.fillRect(0, 0, 256, 512);
    const palette = ['#ffd578', '#ff64d2', '#9b64ff', '#6edaff', '#140c20'];
    for (let r = 0; r < 14; r++) {
      for (let col = 0; col < 5; col++) {
        c.fillStyle = palette[Math.floor(rng() * palette.length)];
        c.fillRect(16 + col * 46, 18 + r * 34, 30, 22);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createCloudPuffTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, 256, 256);
    const rng = seededRand(512);
    for (let i = 0; i < 16; i++) {
      const x = 64 + rng() * 128;
      const y = 64 + rng() * 128;
      const r = 34 + rng() * 52;
      const g = c.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, 'rgba(235, 226, 255, 0.56)');
      g.addColorStop(0.55, 'rgba(165, 138, 232, 0.28)');
      g.addColorStop(1, 'rgba(90, 62, 160, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createEarthNightTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    const bg = c.createLinearGradient(0, 0, 0, 256);
    bg.addColorStop(0, '#091436');
    bg.addColorStop(0.5, '#0c2052');
    bg.addColorStop(1, '#081230');
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 256);
    const rng = seededRand(611);
    for (let i = 0; i < 420; i++) {
      c.fillStyle = i % 4 === 0 ? '#ffd876' : i % 3 === 0 ? '#ff64d2' : '#7ae2ff';
      c.fillRect(rng() * 512, 24 + rng() * 208, 2 + rng() * 3, 2);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createButterflyWingTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, 256, 256);
    const g = c.createRadialGradient(240, 128, 10, 120, 128, 210);
    g.addColorStop(0, '#ffd356');
    g.addColorStop(0.5, '#ff42cc');
    g.addColorStop(1, '#58c8ff');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(250, 128);
    c.quadraticCurveTo(100, 16, 20, 68);
    c.quadraticCurveTo(10, 128, 42, 216);
    c.quadraticCurveTo(130, 240, 250, 128);
    c.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBikeDecalTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#180d2c';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#ff36bd';
    c.fillRect(0, 82, 256, 52);
    c.fillStyle = '#ffd356';
    c.fillRect(0, 134, 256, 18);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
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
