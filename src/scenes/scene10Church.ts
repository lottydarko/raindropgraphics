import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
  getSharedCarpetTextures,
  getSharedCornerGrimeTexture,
  getSharedMasonryStoneTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import { addBaseboardBox } from '../engine/roomDetails';

function normalizeShapeUv(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const uv = geo.attributes.uv;
  if (!bb || !uv) return;
  const dx = Math.max(0.001, bb.max.x - bb.min.x);
  const dy = Math.max(0.001, bb.max.y - bb.min.y);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - bb.min.x) / dx, (pos.getY(i) - bb.min.y) / dy);
  }
  uv.needsUpdate = true;
}

function scaleArchUv(geo: THREE.BufferGeometry, scale: number): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

function createLuminousStainedGlassTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0e1016';
  ctx.fillRect(0, 0, size, size);

  const jewelPalette = [
    ['#2a5cb8', '#6ea4ff'], // cobalt sapphire
    ['#9c2228', '#ea5850'], // ruby crimson
    ['#b47e22', '#f7c85c'], // amber gold
    ['#1e6a4a', '#48b882'], // emerald
    ['#3c4e66', '#6b85a8'], // slate steel
  ];
  const rows = 9;
  const cols = 4;
  const cw = size / cols;
  const ch = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [edgeCol, coreCol] = jewelPalette[(r * 3 + c * 2) % jewelPalette.length];
      const cx = (c + 0.5) * cw;
      const cy = (r + 0.5) * ch;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, cw * 0.72);
      g.addColorStop(0, coreCol);
      g.addColorStop(1, edgeCol);
      ctx.fillStyle = g;
      ctx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);
    }
  }
  // Diamond quarry & horizontal lead cames
  ctx.strokeStyle = '#0c0d10';
  ctx.lineWidth = 4;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, size);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * ch);
    ctx.lineTo(size, r * ch);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createRoseWindowTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  ctx.fillStyle = '#0e1016';
  ctx.fillRect(0, 0, size, size);

  const petals = 12;
  const ringCols = ['#e8b64c', '#c83e3e', '#3a74d8', '#46a878', '#627894'];
  for (let ring = 4; ring >= 0; ring--) {
    const rad = half * (0.2 + ring * 0.19);
    for (let p = 0; p < petals; p++) {
      const a0 = (p / petals) * Math.PI * 2;
      const a1 = ((p + 1) / petals) * Math.PI * 2;
      ctx.fillStyle = ringCols[(p + ring) % ringCols.length];
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.arc(half, half, rad, a0, a1);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0c0d10';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

interface PewCloneSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  appearTime: number;
  phaseOffset: number;
  isFirstOne: boolean;
}

/** Creates a pointed Gothic lancet shape centered horizontally at x=0, base y=0. */
function createPointedLancetShape(width: number, totalHeight: number): THREE.Shape {
  const hw = width * 0.5;
  const springY = totalHeight * 0.64;
  const s = new THREE.Shape();
  s.moveTo(-hw, 0);
  s.lineTo(hw, 0);
  s.lineTo(hw, springY);
  s.quadraticCurveTo(hw * 0.92, totalHeight * 0.86, 0, totalHeight);
  s.quadraticCurveTo(-hw * 0.92, totalHeight * 0.86, -hw, springY);
  s.closePath();
  return s;
}

/** Creates a hollowed pointed Gothic stone arch spandrel / frame geometry. */
function createGothicArchSurroundGeo(
  outerW: number,
  outerH: number,
  openW: number,
  openH: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const hw = outerW * 0.5;
  const frame = new THREE.Shape();
  frame.moveTo(-hw, 0);
  frame.lineTo(hw, 0);
  frame.lineTo(hw, outerH * 0.66);
  frame.quadraticCurveTo(hw * 0.9, outerH * 0.88, 0, outerH);
  frame.quadraticCurveTo(-hw * 0.9, outerH * 0.88, -hw, outerH * 0.66);
  frame.closePath();

  const ohw = openW * 0.5;
  const oSpring = openH * 0.64;
  const hole = new THREE.Path();
  hole.moveTo(-ohw, 0.14);
  hole.lineTo(-ohw, oSpring);
  hole.quadraticCurveTo(-ohw * 0.9, openH * 0.86, 0, openH);
  hole.quadraticCurveTo(ohw * 0.9, openH * 0.86, ohw, oSpring);
  hole.lineTo(ohw, 0.14);
  hole.closePath();
  frame.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(frame, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geo.translate(0, 0, -depth * 0.5);
  scaleArchUv(geo, 0.24);
  return geo;
}

export class ChurchSimulation implements RoomSimulation {
  public readonly id = 10;

  private camera!: THREE.PerspectiveCamera;
  private clones: PewCloneSlot[] = [];
  private dustMesh!: THREE.Points;
  private dustMat!: THREE.PointsMaterial;
  private shaftMats: THREE.MeshBasicMaterial[] = [];
  private candleFlames: { mesh: THREE.Mesh; light?: THREE.PointLight; phase: number; baseInt: number }[] = [];
  private altarLight!: THREE.SpotLight;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x0c0d12);
    scene.fog = new THREE.FogExp2(0x0c0d12, 0.036);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 4, 4);
    const glassTex = createLuminousStainedGlassTexture(this.maxAniso);
    const roseTex = createRoseWindowTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    const stoneTex = getSharedMasonryStoneTextures(this.maxAniso);
    const carpetTex = getSharedCarpetTextures(this.maxAniso);
    const glowPoolTex = getSharedSoftGlowTexture();
    const grimeTex = getSharedCornerGrimeTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, glassTex, roseTex, shadowTex);

    // Readable atmospheric Gothic cathedral lighting: cool stained-glass skylight + warm candle altar rake
    const hemi = new THREE.HemisphereLight(0x94a6c8, 0x3b2c1e, 0.98);
    scene.add(hemi);

    this.altarLight = new THREE.SpotLight(0xffe6bd, 3.6, 24, Math.PI * 0.38, 0.68, 1.15);
    this.altarLight.position.set(0, 6.8, -1.6);
    this.altarLight.target.position.set(0, 1.35, -2.8);
    this.altarLight.castShadow = true;
    this.altarLight.shadow.mapSize.set(1024, 1024);
    this.altarLight.shadow.bias = -0.0005;
    scene.add(this.altarLight);
    scene.add(this.altarLight.target);

    // High stained-glass directional fill raking the stone piers, arches & pew backs
    const stainedFill = new THREE.DirectionalLight(0x9ebae8, 1.05);
    stainedFill.position.set(-1.6, 6.2, -5.0);
    scene.add(stainedFill);

    // Warm sanctuary candle bounce illuminating stone masonry, chancel arch & carved wood pews
    const candleBounce = new THREE.PointLight(0xffb868, 2.2, 16, 1.35);
    candleBounce.position.set(0, 2.6, -2.35);
    scene.add(candleBounce);

    const naveBounce = new THREE.PointLight(0xe5caa4, 1.75, 16, 1.3);
    naveBounce.position.set(0, 3.6, 2.8);
    scene.add(naveBounce);

    // Genuine medieval materials (weathered limestone, carved dark oak, crimson wool, wrought iron, aged brass, beeswax)
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x573724,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.018,
      roughness: 0.5,
      metalness: 0.03,
    });
    const carvedPewMat = new THREE.MeshStandardMaterial({
      color: 0x6b452d,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.44,
      metalness: 0.03,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x62605b,
      map: stoneTex.map,
      roughnessMap: stoneTex.roughnessMap,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.032,
      roughness: 0.86,
      metalness: 0.02,
    });
    const carvedStoneMat = new THREE.MeshStandardMaterial({
      color: 0x76726a,
      map: stoneTex.map,
      roughnessMap: stoneTex.roughnessMap,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.028,
      roughness: 0.8,
      metalness: 0.02,
    });
    const flagstoneMat = new THREE.MeshStandardMaterial({
      color: 0x3b3a38,
      map: stoneTex.map,
      roughnessMap: stoneTex.roughnessMap,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.58,
      metalness: 0.04,
    });
    const runnerMat = new THREE.MeshStandardMaterial({
      color: 0x5c1f22,
      map: carpetTex.map,
      roughnessMap: carpetTex.roughnessMap,
      bumpMap: carpetTex.bumpMap,
      bumpScale: 0.015,
      roughness: 0.92,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x242222,
      roughness: 0.82,
      metalness: 0.25,
    });
    const agedBrassMat = new THREE.MeshStandardMaterial({
      color: 0x8f6f3b,
      roughness: 0.52,
      metalness: 0.48,
    });
    const stainedMat = new THREE.MeshBasicMaterial({
      map: glassTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
    });
    const roseGlassMat = new THREE.MeshBasicMaterial({
      map: roseTex,
      color: 0xfff4e0,
      transparent: true,
      opacity: 0.98,
    });

    // Cathedral stone flagstone floor, crimson nave runner, masonry walls & vaulted stone ceiling
    const floorGeo = new THREE.PlaneGeometry(14, 22);
    const floor = new THREE.Mesh(floorGeo, flagstoneMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const runnerGeo = new THREE.PlaneGeometry(1.22, 13.8);
    const runner = new THREE.Mesh(runnerGeo, runnerMat);
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.004, 0.8);
    runner.receiveShadow = true;
    scene.add(runner);

    const backWallGeo = new THREE.PlaneGeometry(14, 10.5);
    const backWall = new THREE.Mesh(backWallGeo, stoneMat);
    backWall.position.set(0, 5.2, -5.85);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(22, 10.5);
    const leftWall = new THREE.Mesh(sideWallGeo, stoneMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-4.85, 5.2, 1.5);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, stoneMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(4.85, 5.2, 1.5);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Pitched stone vault slopes overhead
    const vaultSlopeGeo = new THREE.PlaneGeometry(6.4, 22);
    for (const sx of [-1, 1]) {
      const slope = new THREE.Mesh(vaultSlopeGeo, stoneMat);
      slope.position.set(sx * 2.45, 7.55, 1.5);
      slope.rotation.order = 'YXZ';
      slope.rotation.x = Math.PI / 2;
      slope.rotation.y = sx * 0.48;
      scene.add(slope);
    }

    // Gothic stone base plinths along perimeter
    addBaseboardBox(scene, 10.0, 0.34, 0.16, 0, 0.17, -5.78, 0, 0x3b3936, this.disposables);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.16, 0.34, 22, sx * 4.78, 0.17, 1.5, 0, 0x3b3936, this.disposables);
    }

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const grimeBackGeo = new THREE.PlaneGeometry(10, 1.1);
    const grimeBack = new THREE.Mesh(grimeBackGeo, grimeMat);
    grimeBack.rotation.x = -Math.PI / 2;
    grimeBack.position.set(0, 0.005, -5.35);
    scene.add(grimeBack);

    // --- GOTHIC POINTED ARCHES, CHANCEL ARCH & CLUSTERED STONE PIERS ---
    const archBayZs = [-4.6, -2.0, 0.6, 3.2];
    const pierPlinthGeo = new THREE.BoxGeometry(0.64, 0.46, 0.64);
    const pierCoreGeo = new THREE.BoxGeometry(0.48, 4.65, 0.5);
    const pierShaftGeo = new THREE.CylinderGeometry(0.09, 0.1, 4.65, 10);
    const capitalGeo = new THREE.BoxGeometry(0.7, 0.26, 0.72);
    const ridgeBossGeo = new THREE.BoxGeometry(0.3, 0.26, 22);

    // Transverse pointed arch rib geometry bridging from x=-4.52 to x=+4.52, spring y=4.65 -> apex y=8.45
    const makeTransverseArchGeo = () => {
      const ptsL: THREE.Vector3[] = [];
      const ptsR: THREE.Vector3[] = [];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const xl = THREE.MathUtils.lerp(-4.52, 0, u);
        const y = 4.65 + Math.sin(u * Math.PI * 0.5) * 3.8;
        ptsL.push(new THREE.Vector3(xl, y, 0));
        ptsR.push(new THREE.Vector3(-xl, y, 0));
      }
      return {
        left: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsL), 18, 0.16, 8, false),
        right: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsR), 18, 0.16, 8, false),
      };
    };
    const transRibs = makeTransverseArchGeo();

    // Side wall longitudinal arcade pointed arches spanning each 2.6m bay
    const sideArcadeGeo = createGothicArchSurroundGeo(2.58, 4.6, 1.85, 4.05, 0.24);
    // Pointed stone chancel arch framing the sanctuary behind the pews
    const chancelArchGeo = createGothicArchSurroundGeo(9.4, 7.8, 6.2, 6.45, 0.32);
    const chancelArch = new THREE.Mesh(chancelArchGeo, carvedStoneMat);
    chancelArch.position.set(0, 0.1, -3.72);
    scene.add(chancelArch);

    const ridgeBeam = new THREE.Mesh(ridgeBossGeo, carvedStoneMat);
    ridgeBeam.position.set(0, 8.5, 1.5);
    scene.add(ridgeBeam);

    // Wrought-iron pier candle sconce bracket geometry (no electronics)
    const sconceArmGeo = new THREE.BoxGeometry(0.24, 0.04, 0.04);
    const sconcePlateGeo = new THREE.BoxGeometry(0.08, 0.26, 0.03);

    archBayZs.forEach((pz, bIdx) => {
      for (const sx of [-1, 1]) {
        const px = sx * 4.55;
        const plinth = new THREE.Mesh(pierPlinthGeo, carvedStoneMat);
        plinth.position.set(px, 0.23, pz);
        plinth.receiveShadow = true;
        scene.add(plinth);

        const core = new THREE.Mesh(pierCoreGeo, stoneMat);
        core.position.set(px, 2.55, pz);
        core.castShadow = true;
        core.receiveShadow = true;
        scene.add(core);

        // Engaged colonnette shafts around stone pier
        for (const [ox, oz] of [[-0.21, 0], [0.21, 0], [0, -0.22], [0, 0.22]] as const) {
          const shaft = new THREE.Mesh(pierShaftGeo, carvedStoneMat);
          shaft.position.set(px + ox, 2.55, pz + oz);
          scene.add(shaft);
        }

        const cap = new THREE.Mesh(capitalGeo, carvedStoneMat);
        cap.position.set(px, 4.82, pz);
        scene.add(cap);

        // Wrought-iron wall sconce bracket on every stone pier
        const plate = new THREE.Mesh(sconcePlateGeo, ironMat);
        plate.position.set(px - sx * 0.26, 2.38, pz);
        plate.rotation.y = Math.PI / 2;
        scene.add(plate);
        const arm = new THREE.Mesh(sconceArmGeo, ironMat);
        arm.position.set(px - sx * 0.36, 2.35, pz);
        scene.add(arm);
      }

      // Transverse pointed stone rib pair meeting at central ridge boss (no low horizontal beams blocking view)
      const ribL = new THREE.Mesh(transRibs.left, carvedStoneMat);
      ribL.position.z = pz;
      scene.add(ribL);
      const ribR = new THREE.Mesh(transRibs.right, carvedStoneMat);
      ribR.position.z = pz;
      scene.add(ribR);

      // Pointed stone wall arcade arches between bays
      if (bIdx < archBayZs.length - 1) {
        const midZ = (pz + archBayZs[bIdx + 1]) * 0.5;
        for (const sx of [-1, 1]) {
          const arc = new THREE.Mesh(sideArcadeGeo, carvedStoneMat);
          arc.position.set(sx * 4.72, 0.2, midZ);
          arc.rotation.y = Math.PI / 2;
          scene.add(arc);
        }
      }
    });

    // --- STAINED GLASS LANCET WINDOWS, ROSE WINDOW, TRACERY & SOFT LIGHT SHAFTS ---
    const lancetShape = createPointedLancetShape(0.98, 3.25);
    const lancetGlassGeo = new THREE.ShapeGeometry(lancetShape, 16);
    normalizeShapeUv(lancetGlassGeo);
    const lancetFrameGeo = createGothicArchSurroundGeo(1.26, 3.52, 0.94, 3.22, 0.18);
    const mullionVGeo = new THREE.BoxGeometry(0.055, 2.55, 0.08);
    const shaftGeo = new THREE.PlaneGeometry(1.15, 5.4);
    const stainedPoolGeo = new THREE.PlaneGeometry(2.1, 2.8);

    const apseWinXs = [-1.52, 0, 1.52];
    const shaftColors = [0x6e98dc, 0xc85e54, 0xd8a84e];

    apseWinXs.forEach((wx, idx) => {
      const frame = new THREE.Mesh(lancetFrameGeo, carvedStoneMat);
      frame.position.set(wx, 1.72, -5.74);
      scene.add(frame);

      const glass = new THREE.Mesh(lancetGlassGeo, stainedMat);
      glass.position.set(wx, 1.75, -5.78);
      scene.add(glass);

      const mul = new THREE.Mesh(mullionVGeo, carvedStoneMat);
      mul.position.set(wx, 3.0, -5.73);
      scene.add(mul);

      const sCol = shaftColors[idx % shaftColors.length];
      // Soft feathered volumetric sunbeam plane (using soft radial glow texture so no hard cone edges)
      const sMat = new THREE.MeshBasicMaterial({
        map: glowPoolTex,
        color: sCol,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const shaft = new THREE.Mesh(shaftGeo, sMat);
      shaft.position.set(wx * 0.72, 2.5, -3.55);
      shaft.rotation.x = -0.58;
      scene.add(shaft);
      const shaftCross = new THREE.Mesh(shaftGeo, sMat);
      shaftCross.position.set(wx * 0.72, 2.5, -3.55);
      shaftCross.rotation.order = 'YXZ';
      shaftCross.rotation.y = Math.PI * 0.42;
      shaftCross.rotation.x = -0.58;
      scene.add(shaftCross);
      this.shaftMats.push(sMat);
      this.disposables.push(sMat);

      const poolMat = new THREE.MeshBasicMaterial({
        map: glowPoolTex,
        color: sCol,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sp = new THREE.Mesh(stainedPoolGeo, poolMat);
      sp.rotation.x = -Math.PI / 2;
      sp.position.set(wx * 0.65, 0.006, -2.15);
      scene.add(sp);
      this.disposables.push(poolMat);
    });

    // High Gothic Rose Window centered cleanly above the three apse lancets
    const roseGeo = new THREE.CircleGeometry(0.98, 28);
    const roseRingGeo = new THREE.TorusGeometry(1.02, 0.11, 10, 28);
    const roseSpokeGeo = new THREE.BoxGeometry(0.055, 1.98, 0.09);
    const roseY = 5.95;
    const roseGlass = new THREE.Mesh(roseGeo, roseGlassMat);
    roseGlass.position.set(0, roseY, -5.77);
    scene.add(roseGlass);
    const roseRing = new THREE.Mesh(roseRingGeo, carvedStoneMat);
    roseRing.position.set(0, roseY, -5.71);
    scene.add(roseRing);
    for (let s = 0; s < 6; s++) {
      const spoke = new THREE.Mesh(roseSpokeGeo, carvedStoneMat);
      spoke.position.set(0, roseY, -5.71);
      spoke.rotation.z = (s / 6) * Math.PI;
      scene.add(spoke);
    }

    // Side clerestory pointed lancets casting feathered colored shafts into the nave pews
    const sideGlassGeo = new THREE.ShapeGeometry(createPointedLancetShape(0.84, 2.35), 14);
    normalizeShapeUv(sideGlassGeo);
    const sideFrameGeo = createGothicArchSurroundGeo(1.08, 2.6, 0.8, 2.3, 0.16);
    [-3.3, -0.7, 1.9].forEach((wz, bIdx) => {
      for (const sx of [-1, 1]) {
        const sf = new THREE.Mesh(sideFrameGeo, carvedStoneMat);
        sf.position.set(sx * 4.74, 2.25, wz);
        sf.rotation.y = -sx * Math.PI / 2;
        scene.add(sf);

        const sg = new THREE.Mesh(sideGlassGeo, stainedMat);
        sg.position.set(sx * 4.77, 2.27, wz);
        sg.rotation.y = -sx * Math.PI / 2;
        scene.add(sg);

        const sCol = bIdx === 1 ? 0xd29e4c : 0x6b94d6;
        const sm = new THREE.MeshBasicMaterial({
          map: glowPoolTex,
          color: sCol,
          transparent: true,
          opacity: 0.11,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        const sh = new THREE.Mesh(shaftGeo, sm);
        sh.position.set(sx * 2.65, 2.35, wz);
        sh.rotation.z = sx * 0.65;
        scene.add(sh);
        this.shaftMats.push(sm);
        this.disposables.push(sm);
      }
    });

    // --- SANCTUARY DAIS, CARVED STONE & OAK ALTAR, REREDOS & AGED BRASS / IRON CANDLES ---
    const daisGeo = new THREE.BoxGeometry(5.6, 0.24, 2.4);
    const dais = new THREE.Mesh(daisGeo, carvedStoneMat);
    dais.position.set(0, 0.12, -4.5);
    dais.receiveShadow = true;
    scene.add(dais);

    const altarGeo = new THREE.BoxGeometry(2.55, 1.04, 0.96);
    const altar = new THREE.Mesh(altarGeo, carvedPewMat);
    altar.position.set(0, 0.76, -4.45);
    altar.castShadow = true;
    altar.receiveShadow = true;
    scene.add(altar);

    const altarTopGeo = new THREE.BoxGeometry(2.72, 0.1, 1.1);
    const altarTop = new THREE.Mesh(altarTopGeo, carvedStoneMat);
    altarTop.position.set(0, 1.32, -4.45);
    altarTop.castShadow = true;
    scene.add(altarTop);

    // Crimson altar cloth strip
    const altarClothGeo = new THREE.BoxGeometry(1.15, 0.78, 0.04);
    const altarCloth = new THREE.Mesh(altarClothGeo, runnerMat);
    altarCloth.position.set(0, 0.88, -3.96);
    scene.add(altarCloth);

    // Tall carved oak Gothic reredos screen behind the altar
    const reredosGeo = new THREE.BoxGeometry(3.4, 2.15, 0.18);
    const reredos = new THREE.Mesh(reredosGeo, carvedPewMat);
    reredos.position.set(0, 1.32, -5.35);
    reredos.castShadow = true;
    scene.add(reredos);
    for (let p = -1.2; p <= 1.2; p += 0.6) {
      const spireGeo = new THREE.ConeGeometry(0.11, 0.55, 4);
      const spire = new THREE.Mesh(spireGeo, carvedPewMat);
      spire.position.set(p, 2.66, -5.35);
      spire.rotation.y = Math.PI * 0.25;
      scene.add(spire);
      this.disposables.push(spireGeo);
    }

    // Candle building helpers (beeswax taper + warm flame + optional PointLight)
    const candleGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.3, 10);
    const pillarCandleGeo = new THREE.CylinderGeometry(0.045, 0.048, 0.22, 10);
    const flameGeo = new THREE.ConeGeometry(0.017, 0.068, 8);
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xe8dec8, roughness: 0.68 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });
    const holderStemGeo = new THREE.CylinderGeometry(0.024, 0.045, 0.85, 8);
    const holderBaseGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.06, 10);
    const holderBowlGeo = new THREE.CylinderGeometry(0.12, 0.05, 0.06, 10);

    const candlePoolGeo = new THREE.PlaneGeometry(1.45, 1.45);
    const candlePoolMat = new THREE.MeshBasicMaterial({
      map: glowPoolTex,
      color: 0xffb357,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const addFlameAt = (
      x: number,
      y: number,
      z: number,
      phase: number,
      withLight: boolean,
      int = 0.85,
      dist = 4.8,
      thick = false,
    ) => {
      const c = new THREE.Mesh(thick ? pillarCandleGeo : candleGeo, waxMat);
      c.position.set(x, y + (thick ? 0.11 : 0.15), z);
      scene.add(c);
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(x, y + (thick ? 0.25 : 0.33), z);
      scene.add(fl);
      let light: THREE.PointLight | undefined;
      if (withLight) {
        light = new THREE.PointLight(0xffc26e, int, dist, 2);
        light.position.set(x, y + 0.38, z + 0.05);
        scene.add(light);
      }
      this.candleFlames.push({ mesh: fl, light, phase, baseInt: int });
    };

    // Altar aged brass candlesticks
    [-0.92, -0.58, 0.58, 0.92].forEach((cx, idx) => {
      const base = new THREE.Mesh(holderBowlGeo, agedBrassMat);
      base.position.set(cx, 1.4, -4.45);
      scene.add(base);
      addFlameAt(cx, 1.42, -4.45, idx * 1.7, idx === 0 || idx === 3, 1.0, 5.5);
    });

    // Wrought-iron pier wall sconce candles
    archBayZs.forEach((pz, bIdx) => {
      for (const sx of [-1, 1]) {
        const cx = sx * 4.55 - sx * 0.44;
        const bowl = new THREE.Mesh(holderBowlGeo, ironMat);
        bowl.scale.set(0.65, 0.8, 0.65);
        bowl.position.set(cx, 2.38, pz);
        scene.add(bowl);
        addFlameAt(cx, 2.4, pz, bIdx * 2.1 + sx, bIdx === 1 || bIdx === 2, 0.72, 5.2);
      }
    });

    // Flanking wrought-iron candelabra stands on sanctuary steps
    for (const sx of [-1, 1]) {
      const cx = sx * 1.65;
      const cz = -4.15;
      const b = new THREE.Mesh(holderBaseGeo, ironMat);
      b.position.set(cx, 0.27, cz);
      scene.add(b);
      const st = new THREE.Mesh(holderStemGeo, ironMat);
      st.position.set(cx, 0.72, cz);
      scene.add(st);
      const barGeo = new THREE.BoxGeometry(0.46, 0.03, 0.03);
      const bar = new THREE.Mesh(barGeo, ironMat);
      bar.position.set(cx, 1.15, cz);
      scene.add(bar);
      this.disposables.push(barGeo);

      [-0.18, 0, 0.18].forEach((ox, k) => {
        addFlameAt(cx + ox, 1.16, cz, (sx + 2) * 1.9 + k, k === 1, 0.95, 5.2);
      });
    }

    // Aisle floor iron candlesticks
    [
      [-0.74, 1.72, true],
      [0.74, 1.72, true],
      [-0.74, -0.78, false],
      [0.74, -0.78, false],
      [-0.74, -2.55, false],
      [0.74, -2.55, false],
    ].forEach(([ax, az, lit], idx) => {
      const bx = ax as number;
      const bz = az as number;
      const b = new THREE.Mesh(holderBaseGeo, ironMat);
      b.position.set(bx, 0.03, bz);
      scene.add(b);
      const st = new THREE.Mesh(holderStemGeo, ironMat);
      st.scale.set(0.75, 0.36, 0.75);
      st.position.set(bx, 0.2, bz);
      scene.add(st);
      addFlameAt(bx, 0.35, bz, (idx + 3) * 1.4, lit as boolean, 0.65, 4.2, true);
      const cp = new THREE.Mesh(candlePoolGeo, candlePoolMat);
      cp.rotation.x = -Math.PI / 2;
      cp.position.set(bx, 0.006, bz);
      scene.add(cp);
    });

    // --- DARK CARVED WOOD PEWS IN 5 ROWS ---
    const benchGeo = new THREE.BoxGeometry(2.68, 0.075, 0.48);
    const backRestGeo = new THREE.BoxGeometry(2.68, 0.54, 0.065);
    const topRailGeo = new THREE.BoxGeometry(2.74, 0.06, 0.11);
    const pewEndGeo = new THREE.BoxGeometry(0.09, 0.98, 0.56);
    const pewFinialGeo = new THREE.ConeGeometry(0.065, 0.18, 4);

    const pewRowZs = [1.6, 0.35, -0.9, -2.15, -3.4];
    const sideXs = [-2.02, 2.02];

    const shGeo = new THREE.PlaneGeometry(0.78, 0.78);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    pewRowZs.forEach((pz) => {
      sideXs.forEach((sx) => {
        const pew = new THREE.Group();
        pew.position.set(sx, 0, pz);

        const bench = new THREE.Mesh(benchGeo, carvedPewMat);
        bench.position.set(0, 0.45, 0);
        bench.castShadow = true;
        bench.receiveShadow = true;
        pew.add(bench);

        const backRest = new THREE.Mesh(backRestGeo, carvedPewMat);
        backRest.position.set(0, 0.74, 0.22);
        backRest.castShadow = true;
        pew.add(backRest);

        const rail = new THREE.Mesh(topRailGeo, darkWoodMat);
        rail.position.set(0, 1.02, 0.22);
        rail.castShadow = true;
        pew.add(rail);

        [-1.32, 1.32].forEach((ex) => {
          const end = new THREE.Mesh(pewEndGeo, carvedPewMat);
          end.position.set(ex, 0.49, 0);
          end.castShadow = true;
          pew.add(end);

          const fin = new THREE.Mesh(pewFinialGeo, darkWoodMat);
          fin.position.set(ex, 1.07, 0.22);
          fin.rotation.y = Math.PI * 0.25;
          pew.add(fin);
        });
        scene.add(pew);
      });
    });

    // Populate pew seats: 1 appears at 0:00, section by section until all 20 pew spots filled at 1:18!
    const seatOffsets = [-0.82, 0.82];
    const spawnCoords: { x: number; z: number; sectionOrder: number }[] = [];
    pewRowZs.forEach((pz, rIdx) => {
      sideXs.forEach((sx, sIdx) => {
        seatOffsets.forEach((ox, oIdx) => {
          const x = sx + ox;
          const z = pz + 0.02;
          const order = rIdx === 0 && sIdx === 0 && oIdx === 1
            ? 0
            : 1 + rIdx * 3 + sIdx * 2 + oIdx;
          spawnCoords.push({ x, z, sectionOrder: order });
        });
      });
    });
    spawnCoords.sort((a, b) => a.sectionOrder - b.sectionOrder);

    spawnCoords.forEach((sc, idx) => {
      const isHeroPew = idx === 0;
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !isHeroPew,
      });
      const faceYaw = (sc.x < 0 ? 0.36 : -0.36) + idleRootYawRad(1000 + idx, 6);
      actor.root.position.set(sc.x, 0, sc.z);
      actor.root.rotation.y = faceYaw;
      actor.root.visible = idx === 0;
      scene.add(actor.root);

      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(sc.x, 0.004, sc.z);
      shadow.visible = idx === 0;
      scene.add(shadow);

      const appearTime = idx === 0 ? -1 : 4 + (idx / spawnCoords.length) * 69;
      this.clones.push({
        actor,
        shadow,
        appearTime,
        phaseOffset: idx * 0.77,
        isFirstOne: isHeroPew,
      });
    });

    // Cathedral dust motes suspended in stained-glass & candle light shafts
    const dCount = 380;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 19.1) * 0.5) * 7.8;
      dPos[i * 3 + 1] = 0.45 + ((i * 0.37) % 5.8);
      dPos[i * 3 + 2] = -4.6 + ((i * 0.73) % 8.2);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    this.dustMat = new THREE.PointsMaterial({
      map: glowPoolTex,
      color: 0xf7e6c8,
      size: 0.056,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, this.dustMat);
    scene.add(this.dustMesh);

    this.disposables.push(
      darkWoodMat,
      carvedPewMat,
      stoneMat,
      carvedStoneMat,
      flagstoneMat,
      runnerMat,
      ironMat,
      agedBrassMat,
      stainedMat,
      roseGlassMat,
      waxMat,
      flameMat,
      grimeMat,
      candlePoolMat,
      shMat,
      this.dustMat,
      floorGeo,
      runnerGeo,
      backWallGeo,
      sideWallGeo,
      vaultSlopeGeo,
      grimeBackGeo,
      pierPlinthGeo,
      pierCoreGeo,
      pierShaftGeo,
      capitalGeo,
      ridgeBossGeo,
      transRibs.left,
      transRibs.right,
      sideArcadeGeo,
      chancelArchGeo,
      sconceArmGeo,
      sconcePlateGeo,
      lancetGlassGeo,
      lancetFrameGeo,
      mullionVGeo,
      shaftGeo,
      stainedPoolGeo,
      roseGeo,
      roseRingGeo,
      roseSpokeGeo,
      sideGlassGeo,
      sideFrameGeo,
      daisGeo,
      altarGeo,
      altarTopGeo,
      altarClothGeo,
      reredosGeo,
      candleGeo,
      pillarCandleGeo,
      flameGeo,
      holderStemGeo,
      holderBaseGeo,
      holderBowlGeo,
      candlePoolGeo,
      benchGeo,
      backRestGeo,
      topRailGeo,
      pewEndGeo,
      pewFinialGeo,
      shGeo,
      dGeo,
    );

    camera.position.set(0, 1.75, 5.5);
    camera.lookAt(0, 2.2, -3.8);
  }

  onAssetsChanged(): void {
    this.clones.forEach((c) => c.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const firstRaisesHead = smoothstep(191.5, 197.5, t);

    for (let i = 0; i < this.clones.length; i++) {
      const cl = this.clones[i];
      const show = t >= cl.appearTime;
      cl.actor.root.visible = show;
      cl.shadow.visible = show;
      if (!show) continue;

      const headPitch = cl.isFirstOne
        ? THREE.MathUtils.lerp(26, 2, firstRaisesHead)
        : 26;

      cl.actor.setPose(
        {
          headPitchDeg: headPitch,
          breath: song.isSilence ? 0 : song.beatPulse * 0.25,
          clipKind: 'standingIdle',
          clipPhaseOffset: cl.phaseOffset,
          idleSeed: 1000 + i,
          idleAmount: cl.isFirstOne ? 0.5 - 0.3 * firstRaisesHead : 0.85,
          idleStyle: 'settled',
        },
        song.isSilence ? 0 : dt,
      );
    }

    // Stained-glass beams breathe subtly & candle flames flicker naturally
    for (let i = 0; i < this.shaftMats.length; i++) {
      const baseOp = i < 3 ? 0.13 : 0.095;
      this.shaftMats[i].opacity = song.isSilence
        ? baseOp * 0.9
        : baseOp + song.climaxFactor * 0.045 + song.beatPulse * 0.015;
    }
    for (let i = 0; i < this.candleFlames.length; i++) {
      const cf = this.candleFlames[i];
      const flk = song.isSilence ? 0 : Math.sin(t * 7.2 + cf.phase) * 0.08;
      cf.mesh.rotation.z = (i % 2 === 0 ? -0.1 : 0.1) + flk;
      if (cf.light) {
        cf.light.intensity = cf.baseInt + flk * 1.25;
      }
    }

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.015;
      this.dustMesh.position.y = Math.sin(t * 0.42) * 0.09;
      this.altarLight.position.x = Math.sin(t * 0.28) * 0.35;
    }

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 1.7 + song.valleyFactor * 0.75;
      const cyc = Math.sin(t * ((Math.PI * 2) / 44) + 0.4) * 0.5 + 0.5;
      this.camera.position.set(
        Math.sin(t * 0.1) * 0.35,
        1.68 + cyc * 2.9 - song.valleyFactor * 0.15,
        5.4 + cyc * 0.9 - push,
      );
      this.camera.lookAt(0, 1.95 - cyc * 0.25, -3.2);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.clones[0].actor.root.position),
      aperture: 0.16,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.clones = [];
    this.shaftMats = [];
    this.candleFlames = [];
  }
}
