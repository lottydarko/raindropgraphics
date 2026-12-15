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

interface CourtBikeRig {
  group: THREE.Group;
  tiltGroup: THREE.Group;
  procGroup: THREE.Group;
  glbMount: THREE.Group;
  riderGlbMount: THREE.Group;
  wheelF: THREE.Mesh;
  wheelR: THREE.Mesh;
  smoke: THREE.InstancedMesh;
  dirtSpecks: THREE.InstancedMesh;
  trail: THREE.Mesh;
  phase: number;
  baseRadiusX: number;
  baseRadiusZ: number;
  parkPos: [number, number];
  wheelAngle: number;
  smokeAngle: number;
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
 * 25. DIRT BIKES — South LA Night Basketball Court
 *
 * Kids on dirt bikes (`prop-dirt-bike-meshy.glb` + seated rider models) alternating
 * between sitting still doing balance-point wheelies & smoking burnouts and racing/drifting
 * around a wet reflective South LA outdoor basketball court with chain-link fences,
 * backlit LED hoops, barricades with dense spectators, hologram butterflies,
 * slow-mo <-> fast <-> slow-mo wheel spins, flying dirt specks, following drift camera,
 * and cinematic rack focus.
 */
export class DirtBikesSimulation implements RoomSimulation {
  public readonly id = 25;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private camRef: THREE.PerspectiveCamera | null = null;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  private bikes: CourtBikeRig[] = [];
  private spectators: SpectatorSlot[] = [];
  private butterflies: ButterflySlot[] = [];
  private crowdContainer = new THREE.Group();
  private propsContainer = new THREE.Group();
  private courtContainer = new THREE.Group();
  private lastAssetSig = '';

  private bikeTexMat!: THREE.MeshStandardMaterial;
  private wingMat!: THREE.MeshBasicMaterial;
  private courtMat!: THREE.MeshStandardMaterial;

  private camSmoothPos = new THREE.Vector3(0, 1.85, 8.2);
  private camSmoothLook = new THREE.Vector3(0, 1.15, 0);
  private camInit = false;

  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpEuler = new THREE.Euler();

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.scene = scene;
    this.camRef = camera;
    this.camInit = false;

    scene.background = new THREE.Color(0x070412);
    scene.fog = new THREE.FogExp2(0x100720, 0.014);
    scene.add(this.root);

    this.bikes = [];
    this.spectators = [];
    this.butterflies = [];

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

    // Warm South LA streetlamp + cool night twilight sky + purple/pink court rim lights
    this.root.add(new THREE.HemisphereLight(0xb274ff, 0x1a0e2e, 0.95));
    const sodiumKey = new THREE.DirectionalLight(0xffb878, 1.45);
    sodiumKey.position.set(14, 24, 16);
    this.root.add(sodiumKey);
    const neonRim = new THREE.DirectionalLight(0xb054ff, 1.35);
    neonRim.position.set(-18, 18, -14);
    this.root.add(neonRim);

    // 1. Wet Reflective Asphalt Court + Outer Blacktop
    const outerAsphalt = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(140, 140)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: this.createOuterAsphaltTexture(maxAniso),
          roughness: 0.24,
          metalness: 0.38,
        }),
      ),
    );
    outerAsphalt.rotation.x = -Math.PI * 0.5;
    outerAsphalt.position.y = -0.01;
    this.root.add(outerAsphalt);

    this.courtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createSouthLaCourtTexture(maxAniso),
        roughness: 0.14,
        metalness: 0.42,
      }),
    );
    const courtFloor = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(28.0, 16.5)), this.courtMat);
    courtFloor.rotation.x = -Math.PI * 0.5;
    courtFloor.position.y = 0.01;
    this.root.add(courtFloor);

    // Glowing court border curb apron (purple / pink / gold LED base trim)
    for (const sz of [-8.45, 8.45]) {
      const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(28.8, 0.14, 0.32)), darkMetalMat);
      curb.position.set(0, 0.07, sz);
      const led = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(28.6, 0.07, 0.08)),
        sz < 0 ? pinkGlowMat : violetGlowMat,
      );
      led.position.set(0, 0.15, sz);
      this.root.add(curb, led);
    }
    for (const sx of [-14.2, 14.2]) {
      const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.14, 17.2)), darkMetalMat);
      curb.position.set(sx, 0.07, 0);
      const led = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.07, 17.0)), goldGlowMat);
      led.position.set(sx, 0.15, 0);
      this.root.add(curb, led);
    }

    // 2. Backlit Glass Backboards & Hoops at both ends (`x = ±13.2`)
    for (const endX of [-13.2, 13.2]) {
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
      const net = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.27, 0.16, 0.45, 10, 1, true)),
        this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe6e0ff, wireframe: true, transparent: true, opacity: 0.7 })),
      );
      net.position.set(endX + dir * 1.38, 2.82, 0);
      this.root.add(stanchion, arm, bboard, bbTrim, rim, net);
    }

    // 3. Chain-Link Perimeter Fencing + Street-Side Barricades keeping spectators behind court edges
    const chainTex = this.createChainLinkTexture(maxAniso);
    const chainMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: chainTex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    for (const fz of [-10.8, 10.8]) {
      const fence = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(34, 3.6)), chainMat);
      fence.position.set(0, 1.8, fz);
      this.root.add(fence);
      for (let fx = -16; fx <= 16; fx += 4) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 3.7, 6)), chromeMat);
        post.position.set(fx, 1.85, fz);
        this.root.add(post);
      }
      // Top fence rail
      const topRail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(34, 0.09, 0.09)), chromeMat);
      topRail.position.set(0, 3.6, fz);
      this.root.add(topRail);
    }
    for (const fx of [-17.0, 17.0]) {
      const fence = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(21.6, 3.6)), chainMat);
      fence.rotation.y = Math.PI * 0.5;
      fence.position.set(fx, 1.8, 0);
      this.root.add(fence);
    }

    // Physical crowd-control barricades inside the fence line at z = ±9.2
    const barrierTex = this.createOuterAsphaltTexture(maxAniso);
    const barrierMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: barrierTex, color: 0x3b314f, roughness: 0.7, metalness: 0.25 }),
    );
    for (const bz of [-9.0, 9.0]) {
      for (let bx = -12; bx <= 12; bx += 6) {
        const j = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.85, 0.52)), barrierMat);
        j.position.set(bx, 0.42, bz);
        const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.1, 0.14)), chromeMat);
        rail.position.set(bx, 1.08, bz);
        const stripe = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(5.2, 0.12, 0.06)),
          (Math.abs(bx) / 6) % 2 === 0 ? pinkGlowMat : goldGlowMat,
        );
        stripe.position.set(bx, 0.68, bz + (bz < 0 ? 0.27 : -0.27));
        this.root.add(j, rail, stripe);
      }
    }

    // 4. South LA Night Neighborhood Backdrop (streetlights, brick corner liquor/storefront blocks, palms)
    const brickTex = this.createBrickWallTexture(maxAniso);
    const brickMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.78, metalness: 0.14 }),
    );
    const rng = seededRand(2525);
    for (let i = 0; i < 14; i++) {
      const sideZ = i % 2 === 0 ? -1 : 1;
      const bx = -24 + (i % 7) * 8.2;
      const bz = sideZ * (17.5 + (i % 3) * 4.5);
      const bh = 6.5 + (i % 4) * 3.2;
      const bldg = new THREE.Mesh(boxGeo, brickMat);
      bldg.scale.set(7.2, bh, 6.2);
      bldg.position.set(bx, bh * 0.5, bz);
      const neonRoof = new THREE.Mesh(boxGeo, i % 2 === 0 ? pinkGlowMat : cyanGlowMat);
      neonRoof.scale.set(7.3, 0.18, 6.3);
      neonRoof.position.set(bx, bh + 0.1, bz);
      this.root.add(bldg, neonRoof);
    }

    // Court Floodlight Towers + Warm South LA Streetlamps
    for (const [lx, lz] of [[-14.6, -10.5], [14.6, -10.5], [-14.6, 10.5], [14.6, 10.5]]) {
      const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 8.2, 8)), darkMetalMat);
      pole.position.set(lx, 4.1, lz);
      const lampBar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 0.35, 0.55)), goldGlowMat);
      lampBar.position.set(lx, 8.1, lz);
      const spot = new THREE.PointLight(lx < 0 ? 0xff7ae0 : 0xffd286, 24, 34);
      spot.position.set(lx * 0.85, 7.8, lz * 0.85);
      this.root.add(pole, lampBar, spot);
    }

    // Palm silhouettes around perimeter
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1e1424, roughness: 0.9 }));
    const frondMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x162426, roughness: 0.8 }));
    for (let p = 0; p < 10; p++) {
      const ang = (p / 10) * Math.PI * 2;
      const px = Math.cos(ang) * 23.0;
      const pz = Math.sin(ang) * 14.5;
      const palm = new THREE.Group();
      palm.position.set(px, 0, pz);
      const trunk = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.24, 10.5, 6)), trunkMat);
      trunk.position.y = 5.25;
      trunk.rotation.z = (rng() - 0.5) * 0.14;
      palm.add(trunk);
      for (let f = 0; f < 6; f++) {
        const frond = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 0.08, 0.45)), frondMat);
        frond.position.set(0, 10.4, 0);
        frond.rotation.y = (f / 6) * Math.PI * 2;
        frond.rotation.z = -0.35;
        palm.add(frond);
      }
      this.root.add(palm);
    }

    // 5. Hologram Butterflies hovering over court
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
    for (let b = 0; b < 9; b++) {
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
        cx: (rng() - 0.5) * 16,
        cy: 2.2 + rng() * 2.8,
        cz: (rng() - 0.5) * 10,
        phase: rng() * Math.PI * 2,
        speed: 0.7 + rng() * 0.6,
      });
    }

    // 6. Dirt Bikes + Seated Riders + Tire Smoke + Flying Dirt Specks
    this.bikeTexMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createBikeDecalTexture(maxAniso),
        roughness: 0.28,
        metalness: 0.52,
      }),
    );
    const bikeColors = [0xff36bd, 0x4de6ff, 0xffd356, 0x9b44ff, 0xff5a36, 0x4effc4];
    const parkPositions: [number, number][] = [
      [-1.4, 0.6],
      [1.8, -1.2],
      [-4.2, -1.6],
      [4.5, 1.8],
      [-7.2, 2.2],
      [7.4, -2.1],
    ];
    for (let i = 0; i < 6; i++) {
      const rig = this.buildCourtDirtbike(bikeColors[i], chromeMat, darkMetalMat, i, parkPositions[i]);
      this.root.add(rig.group, rig.smoke, rig.dirtSpecks, rig.trail);
      this.bikes.push(rig);
    }

    this.root.add(this.courtContainer);
    this.root.add(this.propsContainer);
    this.root.add(this.crowdContainer);

    this.syncAssets(assets);
  }

  private buildCourtDirtbike(
    paintHex: number,
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    idx: number,
    parkPos: [number, number],
  ): CourtBikeRig {
    const grp = new THREE.Group();
    const tiltGroup = new THREE.Group();
    grp.add(tiltGroup);

    const procGroup = new THREE.Group();
    const glbMount = new THREE.Group();
    glbMount.visible = false;
    const riderGlbMount = new THREE.Group();
    riderGlbMount.position.set(0, 0.44, 0.12);
    riderGlbMount.visible = false;
    tiltGroup.add(procGroup, glbMount, riderGlbMount);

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
    const smoke = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.22, 0.24)), smokeMat, 16);

    const dirtMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xc48b52, transparent: true, opacity: 0.82 }),
    );
    const dirtSpecks = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.06, 0.06)), dirtMat, 22);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: paintHex,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const trail = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.45, 3.6)), trailMat);
    trail.rotation.x = -Math.PI * 0.5;

    return {
      group: grp,
      tiltGroup,
      procGroup,
      glbMount,
      riderGlbMount,
      wheelF,
      wheelR,
      smoke,
      dirtSpecks,
      trail,
      phase: idx * 1.05,
      baseRadiusX: 8.8 + (idx % 3) * 1.6,
      baseRadiusZ: 4.6 + (idx % 2) * 1.3,
      parkPos,
      wheelAngle: 0,
      smokeAngle: 0,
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

    // Mount real loaded dirtbike + rider onto EVERY bike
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
        bike.riderGlbMount.position.set(0, bikeH * (isDed ? 0.34 : 0.38), isDed ? 0.08 : 0.14);
        bike.riderGlbMount.rotation.set(isDed ? -0.14 : -0.28, Math.PI, 0);
        bike.riderGlbMount.scale.setScalar(isDed ? 0.92 : 0.82);
        bike.riderGlbMount.visible = true;
      } else {
        bike.riderGlbMount.visible = false;
      }
    }

    // Mount court GLBs if loaded
    while (this.courtContainer.children.length > 0) this.courtContainer.remove(this.courtContainer.children[0]);
    if (assets.courtGlbs.length > 0) {
      for (let i = 0; i < assets.courtGlbs.length; i++) {
        const cInst = cloneSkeleton(assets.courtGlbs[i].scene) as THREE.Group;
        cInst.position.set((i % 2 === 0 ? -1 : 1) * 11.4, 0.04, i % 2 === 0 ? -7.2 : 7.2);
        this.courtContainer.add(cInst);
      }
    }

    // Mount dense real crowd behind barricades (`z = ±9.85`)
    while (this.crowdContainer.children.length > 0) this.crowdContainer.remove(this.crowdContainer.children[0]);
    this.spectators = [];
    if (assets.crowdGlbs.length > 0) {
      for (let i = 0; i < 48; i++) {
        const sideZ = i % 2 === 0 ? -1 : 1;
        const row = i % 2;
        const col = Math.floor(i / 2);
        const px = -12.6 + (col / 23) * 25.2;
        const pz = sideZ * (9.7 + row * 0.72);
        const src = assets.crowdGlbs[i % assets.crowdGlbs.length];
        const inst = cloneSkeleton(src.scene) as THREE.Group;
        const w = new THREE.Group();
        w.add(inst);
        w.position.set(px, 0.02, pz);
        w.rotation.y = sideZ < 0 ? 0 : Math.PI;
        this.crowdContainer.add(w);
        this.spectators.push({ wrapper: w, baseY: 0.02, phase: i * 0.61 });
      }
    }

    // Mount props around perimeter behind barricades
    while (this.propsContainer.children.length > 0) this.propsContainer.remove(this.propsContainer.children[0]);
    if (assets.propGlbs.length > 0) {
      const spots: [number, number, number][] = [
        [-15.2, -9.8, 0.2], [15.2, -9.8, -0.3], [-15.2, 9.8, 0.4], [15.2, 9.8, -0.4],
        [-7.5, -10.0, 0.1], [7.5, 10.0, -0.1],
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

  public update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const t = song.time;
    const safeDt = song.isSilence ? 0 : Math.min(0.05, Math.max(0, dt));
    const beat = song.beatPulse;

    // 12-second continuous loop alternating:
    //   0.0..3.4s : Sitting still popping balance-point wheelies & smoking burnouts (slow <-> fast)
    //   3.4..10.2s: Drifting & racing laps around court with slow-mo <-> fast <-> slow-mo time warps
    //   10.2..12.0s: Sliding burnout stop back into stationary wheelie stance
    const cyc = t % 12.0;
    const isMoving = smoothstep(2.9, 3.8, cyc) * (1.0 - smoothstep(9.8, 11.2, cyc));
    const burnoutPulse = 1.0 - isMoving;

    // Alternating slow-mo <-> fast <-> slow-mo time dilation curve
    const slowA = Math.exp(-Math.pow((cyc - 2.1) / 0.85, 2)) * 0.74; // Slow-mo wheelie balance
    const slowB = Math.exp(-Math.pow((cyc - 6.8) / 0.95, 2)) * 0.82; // Dramatic slow-mo drift apex
    const slowC = Math.exp(-Math.pow((cyc - 9.4) / 0.85, 2)) * 0.76; // Second slow-mo whip/burnout entry
    const fastBoost = Math.exp(-Math.pow((cyc - 4.9) / 0.85, 2)) * 0.45 + Math.exp(-Math.pow((cyc - 8.2) / 0.65, 2)) * 0.4;
    const timeScale = Math.max(0.16, 1.0 + fastBoost - slowA - slowB - slowC);

    let heroX = 0;
    let heroY = 0;
    let heroZ = 0;
    let heroYaw = 0;

    for (let i = 0; i < this.bikes.length; i++) {
      const bike = this.bikes[i];
      // Continuous orbit angle driven seamlessly when moving, blended with parked burnout spot
      const lapAng = t * 1.15 + bike.phase;
      const moveX = Math.cos(lapAng) * bike.baseRadiusX;
      const moveZ = Math.sin(lapAng) * bike.baseRadiusZ;
      const tangX = -Math.sin(lapAng) * bike.baseRadiusX;
      const tangZ = Math.cos(lapAng) * bike.baseRadiusZ;
      const moveYaw = Math.atan2(-tangX, -tangZ);

      const parkX = bike.parkPos[0];
      const parkZ = bike.parkPos[1];
      const parkYaw = (i % 2 === 0 ? -0.35 : 0.35) + Math.sin(t * 2.2 * timeScale + bike.phase) * 0.16;

      const px = THREE.MathUtils.lerp(parkX, moveX, isMoving);
      const pz = THREE.MathUtils.lerp(parkZ, moveZ, isMoving);
      // Smoothly resolve yaw between stationary & tangent
      const yawDiff = Math.atan2(Math.sin(moveYaw - parkYaw), Math.cos(moveYaw - parkYaw));
      const driftSlide = isMoving * Math.sin(t * 2.4 + bike.phase) * 0.28;
      const yaw = parkYaw + yawDiff * isMoving + driftSlide;

      // Balance-point wheelies when parked/burnout + drift leans when ripping around court
      const stationaryWheelie = burnoutPulse * (0.38 + Math.max(0, Math.sin(t * 2.6 * timeScale + bike.phase)) * 0.28);
      const movingWheelie = isMoving * Math.max(0, Math.sin(t * 1.9 + bike.phase)) * 0.44;
      const wheeliePitch = stationaryWheelie + movingWheelie;
      const bankRoll = isMoving * (-0.34 - Math.sin(t * 1.6 + bike.phase) * 0.14);

      const py = 0.04 + wheeliePitch * 0.18;
      bike.group.position.set(px, py, pz);
      bike.group.rotation.set(0, yaw, 0);
      bike.tiltGroup.rotation.set(wheeliePitch, 0, bankRoll);

      // Slow-mo spinning wheels (rear wheel spins hard during burnouts even while sitting still!)
      const rearSpinRate = (isMoving * 24.0 + burnoutPulse * 34.0) * timeScale;
      const frontSpinRate = isMoving * 22.0 * timeScale;
      bike.wheelAngle -= safeDt * rearSpinRate;
      bike.wheelR.rotation.x = bike.wheelAngle;
      bike.wheelF.rotation.x -= safeDt * frontSpinRate;

      // Trail strip behind bike
      bike.trail.position.set(px + Math.sin(yaw) * 1.4, 0.03, pz + Math.cos(yaw) * 1.4);
      bike.trail.rotation.y = yaw;
      bike.trail.visible = isMoving > 0.12;

      // Tire burnout smoke billowing behind rear tire
      bike.smokeAngle += safeDt * (isMoving * 3.8 + burnoutPulse * 5.2) * timeScale;
      const rearX = px + Math.sin(yaw) * 0.88;
      const rearZ = pz + Math.cos(yaw) * 0.88;
      for (let s = 0; s < 16; s++) {
        const life = (bike.smokeAngle + s * 0.19) % 1;
        this._tmpPos.set(
          rearX + Math.sin(s * 2.1 + bike.phase) * (0.18 + life * 1.25),
          0.14 + life * (0.95 + burnoutPulse * 0.65),
          rearZ + Math.cos(s * 1.7 + bike.phase) * (0.18 + life * 1.25),
        );
        this._tmpQuat.identity();
        this._tmpScale.setScalar(0.65 + life * (1.4 + burnoutPulse * 0.8));
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        bike.smoke.setMatrixAt(s, this._tmpMat);
      }
      bike.smoke.instanceMatrix.needsUpdate = true;

      // Flying dirt specks kicking off the spinning rear tire (slow-mo crisp airborne specks!)
      for (let d = 0; d < 22; d++) {
        const life = (bike.smokeAngle * 0.9 + d * 0.13 + bike.phase) % 1;
        const arcH = 0.18 + life * 1.45 - life * life * 1.15;
        const ejectDirX = Math.sin(yaw) * (0.65 + life * 2.4) + Math.sin(d * 2.8) * (0.25 + life * 0.9);
        const ejectDirZ = Math.cos(yaw) * (0.65 + life * 2.4) + Math.cos(d * 2.3) * (0.25 + life * 0.9);
        this._tmpPos.set(px + ejectDirX, Math.max(0.04, arcH), pz + ejectDirZ);
        this._tmpEuler.set(d + t * 5.0 * timeScale, d * 0.9, 0);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        this._tmpScale.setScalar(0.75 + (1 - life) * 0.7);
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

    // Hologram butterflies floating lazily
    for (let b = 0; b < this.butterflies.length; b++) {
      const bf = this.butterflies[b];
      const flap = Math.sin(t * 7.5 * timeScale + bf.phase) * 0.58 + 0.12;
      bf.wingL.rotation.z = flap;
      bf.wingR.rotation.z = -flap;
      bf.group.position.set(
        bf.cx + Math.sin(t * bf.speed + bf.phase) * 1.2,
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

    // Dynamic Following Drift Camera + Stationary Wheelie Low Orbit
    if (this.camRef) {
      // Chase offset behind & slightly beside the drifting lead bike, pulling low during slow-mo wheelies
      const sideSign = Math.sin(t * 0.55) >= 0 ? 1 : -1;
      const chaseDist = THREE.MathUtils.lerp(4.4, 5.6, isMoving);
      const chaseSide = sideSign * THREE.MathUtils.lerp(2.4, 3.2, isMoving);
      const desiredX = heroX + Math.sin(heroYaw) * chaseDist + Math.cos(heroYaw) * chaseSide;
      const desiredZ = heroZ + Math.cos(heroYaw) * chaseDist - Math.sin(heroYaw) * chaseSide;
      const desiredY = heroY + THREE.MathUtils.lerp(1.18, 1.85, isMoving) + Math.sin(t * 0.8) * 0.16;

      // Clamp cleanly inside court chain-link perimeter
      const clampedX = THREE.MathUtils.clamp(desiredX, -13.2, 13.2);
      const clampedZ = THREE.MathUtils.clamp(desiredZ, -8.4, 8.4);

      const lookX = heroX - Math.sin(heroYaw) * 0.45 * isMoving;
      const lookY = heroY + 0.92;
      const lookZ = heroZ - Math.cos(heroYaw) * 0.45 * isMoving;

      if (!this.camInit || song.isSilence) {
        this.camSmoothPos.set(clampedX, desiredY, clampedZ);
        this.camSmoothLook.set(lookX, lookY, lookZ);
        this.camInit = true;
      } else {
        const lerpAlpha = 1 - Math.exp(-safeDt * 4.5);
        this.camSmoothPos.lerp(new THREE.Vector3(clampedX, desiredY, clampedZ), lerpAlpha);
        this.camSmoothLook.lerp(new THREE.Vector3(lookX, lookY, lookZ), lerpAlpha);
      }

      this.camRef.position.copy(this.camSmoothPos);
      this.camRef.up.set(0, 1, 0);
      this.camRef.lookAt(this.camSmoothLook);
      this.camRef.rotateZ(THREE.MathUtils.degToRad(isMoving * Math.sin(t * 1.3) * 4.2));

      const targetFov = focalMmToFovDeg(THREE.MathUtils.lerp(26, 34, 1 - timeScale));
      if (Math.abs(this.camRef.fov - targetFov) > 0.05) {
        this.camRef.fov = targetFov;
        this.camRef.updateProjectionMatrix();
      }
    }

    // Rack focus: pull smoothly between close spinning wheel/dirt specks and rider/court background during slow-mo
    const bikeDist = this.camRef
      ? this.camRef.position.distanceTo(new THREE.Vector3(heroX, heroY + 0.8, heroZ))
      : 4.8;
    const rackPull = (Math.sin(t * 1.45) * 0.5 + 0.5) * (1.0 - timeScale * 0.45);
    const focusDistance = THREE.MathUtils.clamp(bikeDist + (rackPull - 0.35) * 4.2, 2.2, 13.5);
    const aperture = THREE.MathUtils.lerp(0.34, 0.56, clamp01(1.0 - timeScale * 0.65));

    return {
      cameraOverride: true,
      focusDistance,
      aperture,
      exposure: 1.18,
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

    // Wet iridescent puddle reflections on black asphalt
    const rng = seededRand(301);
    for (let i = 0; i < 120; i++) {
      c.fillStyle = i % 3 === 0 ? 'rgba(255,54,189,0.10)' : i % 2 === 0 ? 'rgba(130,68,255,0.11)' : 'rgba(255,211,86,0.08)';
      c.beginPath();
      c.ellipse(rng() * 1024, rng() * 640, 26 + rng() * 68, 10 + rng() * 24, rng() * 0.4, 0, Math.PI * 2);
      c.fill();
    }

    // Painted South LA court boundary & center lines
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

    // Key paint boxes & 3-pt arcs on left/right ends
    c.fillStyle = 'rgba(128, 52, 235, 0.24)';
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

  private createOuterAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#090712';
    c.fillRect(0, 0, 256, 256);
    const rng = seededRand(88);
    for (let i = 0; i < 600; i++) {
      c.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(140,80,220,0.04)';
      c.fillRect(rng() * 256, rng() * 256, 4, 2);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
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
    tex.repeat.set(18, 2);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBrickWallTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#1c1226';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#ffd074';
    for (let y = 24; y < 220; y += 52) {
      for (let x = 22; x < 230; x += 58) {
        c.fillRect(x, y, 28, 24);
      }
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
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
