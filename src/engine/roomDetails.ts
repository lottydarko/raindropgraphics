import * as THREE from 'three';
import { AssetStore } from './AssetStore';
import {
  getSharedBrushedGoldTextures,
  getSharedBrushedMetalTextures,
  getSharedGreenCorduroyTextures,
  getSharedIridescentOilFloorTextures,
  getSharedNavyLeatherTextures,
  getSharedPurpleVelvetTextures,
} from './proceduralTextures';

function createTexCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext('2d')!];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  srgb: boolean,
  maxAniso: number,
  rx = 1,
  ry = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = Math.min(4, maxAniso);
  return tex;
}

function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

let _clapboard: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

export function getSharedClapboardTextures(maxAniso: number) {
  if (_clapboard) return _clapboard;
  const size = 256;
  const [aC, aCtx] = createTexCanvas(size, size);
  const [bC, bCtx] = createTexCanvas(size, size);
  const [rC, rCtx] = createTexCanvas(size, size);
  const rand = prng(4109);

  aCtx.fillStyle = '#cfcac2';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);

  const plankH = 32;
  for (let y = 0; y < size; y += plankH) {
    const shade = 200 + Math.floor((rand() - 0.5) * 18);
    const g = aCtx.createLinearGradient(0, y, 0, y + plankH);
    g.addColorStop(0, `rgb(${shade + 12},${shade + 10},${shade + 6})`);
    g.addColorStop(0.84, `rgb(${shade - 6},${shade - 8},${shade - 10})`);
    g.addColorStop(0.88, '#4a4540');
    g.addColorStop(1, '#2f2b27');
    aCtx.fillStyle = g;
    aCtx.fillRect(0, y, size, plankH);

    const bg = bCtx.createLinearGradient(0, y, 0, y + plankH);
    bg.addColorStop(0, '#c8c8c8');
    bg.addColorStop(0.84, '#707070');
    bg.addColorStop(0.88, '#282828');
    bg.addColorStop(1, '#d8d8d8');
    bCtx.fillStyle = bg;
    bCtx.fillRect(0, y, size, plankH);
  }
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(20,18,15,0.08)';
    aCtx.fillRect(x, y, 4 + rand() * 14, 1.5);
  }
  _clapboard = {
    map: finalizeTex(aC, true, maxAniso, 2, 2),
    bumpMap: finalizeTex(bC, false, maxAniso, 2, 2),
    roughnessMap: finalizeTex(rC, false, maxAniso, 2, 2),
  };
  return _clapboard;
}

let _shingle: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

export function getSharedShingleTextures(maxAniso: number) {
  if (_shingle) return _shingle;
  const size = 256;
  const [aC, aCtx] = createTexCanvas(size, size);
  const [bC, bCtx] = createTexCanvas(size, size);
  const [rC, rCtx] = createTexCanvas(size, size);
  const rand = prng(8821);

  aCtx.fillStyle = '#2d2b2e';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  const rowH = 32;
  const tabW = 64;
  for (let r = 0; r < size / rowH; r++) {
    const y = r * rowH;
    const off = (r % 2) * (tabW * 0.5);
    for (let x = -tabW; x < size + tabW; x += tabW) {
      const lum = 40 + Math.floor(rand() * 20);
      aCtx.fillStyle = `rgb(${lum + 2},${lum},${lum + 4})`;
      aCtx.fillRect(x + 2 + off, y + 2, tabW - 4, rowH - 5);
      const bVal = 118 + Math.floor(rand() * 44);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(x + 2 + off, y + 2, tabW - 4, rowH - 5);
    }
    aCtx.fillStyle = 'rgba(12,11,12,0.8)';
    aCtx.fillRect(0, y + rowH - 3, size, 3);
    bCtx.fillStyle = '#242424';
    bCtx.fillRect(0, y + rowH - 3, size, 3);
  }
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(95,90,94,0.22)' : 'rgba(18,16,18,0.25)';
    aCtx.fillRect(x, y, 2, 2);
  }
  _shingle = {
    map: finalizeTex(aC, true, maxAniso, 4, 3),
    bumpMap: finalizeTex(bC, false, maxAniso, 4, 3),
    roughnessMap: finalizeTex(rC, false, maxAniso, 4, 3),
  };
  return _shingle;
}

let _bark: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;

export function getSharedBarkTextures(maxAniso: number) {
  if (_bark) return _bark;
  const size = 256;
  const [aC, aCtx] = createTexCanvas(size, size);
  const [bC, bCtx] = createTexCanvas(size, size);
  const rand = prng(5513);

  aCtx.fillStyle = '#3f3228';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 24 + rand() * 88;
    const dark = rand() > 0.35;
    aCtx.strokeStyle = dark ? 'rgba(24,18,13,0.65)' : 'rgba(92,76,60,0.4)';
    aCtx.lineWidth = 1.5 + rand() * 3.5;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.bezierCurveTo(x + (rand() - 0.5) * 6, y + len * 0.33, x + (rand() - 0.5) * 6, y + len * 0.66, x, y + len);
    aCtx.stroke();

    bCtx.strokeStyle = dark ? '#2a2a2a' : '#c4c4c4';
    bCtx.lineWidth = aCtx.lineWidth;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + (rand() - 0.5) * 4, y + len);
    bCtx.stroke();
  }
  _bark = {
    map: finalizeTex(aC, true, maxAniso, 1, 3),
    bumpMap: finalizeTex(bC, false, maxAniso, 1, 3),
  };
  return _bark;
}

let _leafClusterTex: THREE.CanvasTexture | null = null;

export function getSharedFoliageLeafTexture(maxAniso: number): THREE.CanvasTexture {
  if (_leafClusterTex) return _leafClusterTex;
  const size = 256;
  const [cv, ctx] = createTexCanvas(size, size);
  const rand = prng(7791);
  ctx.clearRect(0, 0, size, size);

  // Subtle twig veins in core
  ctx.strokeStyle = '#352b20';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 224);
  ctx.quadraticCurveTo(124, 150, 128, 56);
  ctx.stroke();
  ctx.lineWidth = 3;
  for (const ang of [-0.7, 0.7, -0.45, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(128, 165);
    ctx.lineTo(128 + Math.sin(ang) * 74, 165 - Math.cos(ang) * 70);
    ctx.stroke();
  }

  // Dense individual oval/pointed leaves arranged around crown
  const palette = ['#2f4428', '#3c5331', '#486239', '#35492c', '#546b42'];
  for (let i = 0; i < 160; i++) {
    const rad = Math.pow(rand(), 0.6) * 96;
    const th = rand() * Math.PI * 2;
    const lx = 128 + Math.cos(th) * rad;
    const ly = 126 + Math.sin(th) * rad * 0.92;
    const rx = 10 + rand() * 14;
    const ry = 6 + rand() * 8;
    const rot = th + (rand() - 0.5) * 1.1;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = palette[i % palette.length];
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,245,210,0.08)';
    ctx.beginPath();
    ctx.ellipse(0, -ry * 0.25, rx * 0.65, ry * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAniso);
  _leafClusterTex = tex;
  return tex;
}

// ---------------------------------------------------------------------------
// Shared tiny geometry + material pools for wall outlets, vents & cables
// ---------------------------------------------------------------------------
let _outletParts: {
  plateGeo: THREE.BoxGeometry;
  slotGeo: THREE.BoxGeometry;
  plateMat: THREE.MeshStandardMaterial;
  slotMat: THREE.MeshStandardMaterial;
} | null = null;

export function addElectricalOutlet(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry = 0,
): THREE.Group {
  if (!_outletParts) {
    _outletParts = {
      plateGeo: new THREE.BoxGeometry(0.082, 0.128, 0.014),
      slotGeo: new THREE.BoxGeometry(0.036, 0.024, 0.018),
      plateMat: new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.44, metalness: 0.06 }),
      slotMat: new THREE.MeshStandardMaterial({ color: 0x191c22, roughness: 0.8 }),
    };
  }
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.add(new THREE.Mesh(_outletParts.plateGeo, _outletParts.plateMat));
  for (const sy of [-0.024, 0.024]) {
    const s = new THREE.Mesh(_outletParts.slotGeo, _outletParts.slotMat);
    s.position.set(0, sy, 0.002);
    g.add(s);
  }
  parent.add(g);
  return g;
}

let _ventParts: {
  frameGeo: THREE.BoxGeometry;
  slatGeo: THREE.BoxGeometry;
  metalMat: THREE.MeshStandardMaterial;
  slatMat: THREE.MeshStandardMaterial;
} | null = null;

export function addAirVent(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry = 0,
  scale = 1,
): THREE.Group {
  if (!_ventParts) {
    _ventParts = {
      frameGeo: new THREE.BoxGeometry(0.36, 0.22, 0.022),
      slatGeo: new THREE.BoxGeometry(0.3, 0.012, 0.026),
      metalMat: new THREE.MeshStandardMaterial({ color: 0x767f8c, roughness: 0.42, metalness: 0.65 }),
      slatMat: new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.85 }),
    };
  }
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.scale.setScalar(scale);
  g.add(new THREE.Mesh(_ventParts.frameGeo, _ventParts.metalMat));
  for (let i = -3; i <= 3; i++) {
    const s = new THREE.Mesh(_ventParts.slatGeo, _ventParts.slatMat);
    s.position.set(0, i * 0.024, 0.003);
    g.add(s);
  }
  parent.add(g);
  return g;
}

let _cableMat: THREE.MeshStandardMaterial | null = null;

export function addFloorCable(
  parent: THREE.Object3D,
  pts: [number, number, number][],
  radius = 0.011,
  disposables?: { dispose(): void }[],
): THREE.Mesh {
  if (!_cableMat) {
    _cableMat = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.58, metalness: 0.12 });
  }
  const curve = new THREE.CatmullRomCurve3(pts.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)));
  const geo = new THREE.TubeGeometry(curve, Math.max(10, pts.length * 4), radius, 6, false);
  disposables?.push(geo);
  const mesh = new THREE.Mesh(geo, _cableMat);
  parent.add(mesh);
  return mesh;
}

let _trimMatDark: THREE.MeshStandardMaterial | null = null;

export function addBaseboardBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
  color = 0x3b3d44,
  disposables?: { dispose(): void }[],
): THREE.Mesh {
  const mat =
    color === 0x3b3d44
      ? (_trimMatDark ??= new THREE.MeshStandardMaterial({ color: 0x3b3d44, roughness: 0.72 }))
      : new THREE.MeshStandardMaterial({ color, roughness: 0.72 });
  const geo = new THREE.BoxGeometry(w, h, d);
  disposables?.push(geo);
  if (color !== 0x3b3d44) disposables?.push(mat);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------------------
// Cached PBR texture sets for non-white futuristic / architectural surfaces
// ---------------------------------------------------------------------------
let _futuristicPanel: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

export function getSharedFuturisticPanelTextures(maxAniso: number) {
  if (_futuristicPanel) return _futuristicPanel;
  const size = 512;
  const [aC, aCtx] = createTexCanvas(size, size);
  const [bC, bCtx] = createTexCanvas(size, size);
  const [rC, rCtx] = createTexCanvas(size, size);
  const rand = prng(9241);

  aCtx.fillStyle = '#8b949e';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#9a9a9a';
  rCtx.fillRect(0, 0, size, size);

  // Subtle architectural brushed streaks & mottled tonal depth (supports multiplying by scene tint)
  for (let i = 0; i < 160; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 18 + rand() * 58;
    const dark = rand() > 0.45;
    const g = aCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, dark ? 'rgba(55,62,70,0.12)' : 'rgba(195,205,216,0.08)');
    g.addColorStop(1, 'rgba(130,140,150,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    const rg = rCtx.createRadialGradient(x, y, 0, x, y, rad);
    const tone = dark ? 78 : 176;
    rg.addColorStop(0, `rgba(${tone},${tone},${tone},0.22)`);
    rg.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Fine metallic micro-grain
  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(118 + rand() * 44);
    aCtx.fillStyle = `rgba(${v},${v},${v + 4},0.28)`;
    aCtx.fillRect(x, y, 6, 1.5);
    const bv = Math.floor(110 + rand() * 36);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 4, 1.5);
  }

  // Architectural modular bulkhead seams + corner fastener dimples
  const cols = 2;
  const rows = 4;
  const pw = size / cols;
  const ph = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * pw;
      const py = r * ph;
      // Subtle bevel highlight & shadow inside panel
      aCtx.strokeStyle = 'rgba(220,232,244,0.16)';
      aCtx.lineWidth = 2;
      aCtx.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
      aCtx.strokeStyle = 'rgba(20,24,30,0.65)';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);

      bCtx.strokeStyle = '#303030';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);
      bCtx.strokeStyle = '#b4b4b4';
      bCtx.lineWidth = 2;
      bCtx.strokeRect(px + 5, py + 5, pw - 10, ph - 10);

      rCtx.strokeStyle = '#e0e0e0';
      rCtx.lineWidth = 4;
      rCtx.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);

      // Fasteners at corners
      for (const [fx, fy] of [
        [px + 12, py + 12],
        [px + pw - 12, py + 12],
        [px + 12, py + ph - 12],
        [px + pw - 12, py + ph - 12],
      ]) {
        aCtx.fillStyle = 'rgba(30,36,42,0.75)';
        aCtx.beginPath();
        aCtx.arc(fx, fy, 2.6, 0, Math.PI * 2);
        aCtx.fill();
        bCtx.fillStyle = '#484848';
        bCtx.beginPath();
        bCtx.arc(fx, fy, 2.8, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  _futuristicPanel = {
    map: finalizeTex(aC, true, maxAniso, 3, 2),
    bumpMap: finalizeTex(bC, false, maxAniso, 3, 2),
    roughnessMap: finalizeTex(rC, false, maxAniso, 3, 2),
  };
  return _futuristicPanel;
}

let _warmPlaster: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

export function getSharedWarmPlasterTextures(maxAniso: number) {
  if (_warmPlaster) return _warmPlaster;
  const size = 512;
  const [aC, aCtx] = createTexCanvas(size, size);
  const [bC, bCtx] = createTexCanvas(size, size);
  const [rC, rCtx] = createTexCanvas(size, size);
  const rand = prng(6123);

  aCtx.fillStyle = '#dcd0ba';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  // Warm Venetian limewash mottling
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 18 + rand() * 68;
    const warm = rand() > 0.45;
    const g = aCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, warm ? 'rgba(232,220,198,0.16)' : 'rgba(176,158,132,0.14)');
    g.addColorStop(1, 'rgba(218,204,180,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    const rg = rCtx.createRadialGradient(x, y, 0, x, y, rad);
    const rv = warm ? 168 : 222;
    rg.addColorStop(0, `rgba(${rv},${rv},${rv},0.2)`);
    rg.addColorStop(1, `rgba(${rv},${rv},${rv},0)`);
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  for (let i = 0; i < 2000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(114 + rand() * 30);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Subtle classical plaster panel molding reveals
  aCtx.strokeStyle = 'rgba(148,132,108,0.34)';
  aCtx.lineWidth = 2;
  aCtx.strokeRect(18, 18, size - 36, size - 36);
  bCtx.strokeStyle = '#5c5c5c';
  bCtx.lineWidth = 3;
  bCtx.strokeRect(18, 18, size - 36, size - 36);

  _warmPlaster = {
    map: finalizeTex(aC, true, maxAniso, 3, 2),
    bumpMap: finalizeTex(bC, false, maxAniso, 3, 2),
    roughnessMap: finalizeTex(rC, false, maxAniso, 3, 2),
  };
  return _warmPlaster;
}

let _acousticDiffuser: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

export function getSharedAcousticDiffuserTextures(maxAniso: number) {
  if (_acousticDiffuser) return _acousticDiffuser;
  const size = 512;
  const [aC, aCtx] = createTexCanvas(size, size);
  const [bC, bCtx] = createTexCanvas(size, size);
  const [rC, rCtx] = createTexCanvas(size, size);
  const rand = prng(4477);

  aCtx.fillStyle = '#25272d';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#cccccc';
  rCtx.fillRect(0, 0, size, size);

  // Vertical acoustic rib slats over recessed charcoal felt
  const slats = 16;
  const sw = size / slats;
  for (let i = 0; i < slats; i++) {
    const x = i * sw;
    const lum = 40 + Math.floor(rand() * 14);
    aCtx.fillStyle = `rgb(${lum},${lum + 2},${lum + 5})`;
    aCtx.fillRect(x + 4, 0, sw - 8, size);
    aCtx.fillStyle = '#0f1014';
    aCtx.fillRect(x, 0, 4, size);
    aCtx.fillRect(x + sw - 4, 0, 4, size);

    bCtx.fillStyle = '#c4c4c4';
    bCtx.fillRect(x + 4, 0, sw - 8, size);
    bCtx.fillStyle = '#262626';
    bCtx.fillRect(x, 0, 4, size);
    bCtx.fillRect(x + sw - 4, 0, 4, size);

    rCtx.fillStyle = '#9a9a9a';
    rCtx.fillRect(x + 4, 0, sw - 8, size);
  }
  // Horizontal acoustic joint bars
  for (let y = 0; y < size; y += 128) {
    aCtx.fillStyle = 'rgba(10,11,14,0.8)';
    aCtx.fillRect(0, y, size, 5);
    bCtx.fillStyle = '#202020';
    bCtx.fillRect(0, y, size, 5);
  }

  _acousticDiffuser = {
    map: finalizeTex(aC, true, maxAniso, 4, 2),
    bumpMap: finalizeTex(bC, false, maxAniso, 4, 2),
    roughnessMap: finalizeTex(rC, false, maxAniso, 4, 2),
  };
  return _acousticDiffuser;
}

// ---------------------------------------------------------------------------
// Shared Futuristic Prop Builders
// ---------------------------------------------------------------------------
const _ledMatCache = new Map<number, THREE.MeshBasicMaterial>();
function getPooledLedMat(colorHex: number): THREE.MeshBasicMaterial {
  let m = _ledMatCache.get(colorHex);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: colorHex });
    _ledMatCache.set(colorHex, m);
  }
  return m;
}

let _housingMat: THREE.MeshStandardMaterial | null = null;
let _rackBodyMat: THREE.MeshStandardMaterial | null = null;
let _steelMat: THREE.MeshStandardMaterial | null = null;
let _unitBoxGeo: THREE.BoxGeometry | null = null;
let _unitCylGeo: THREE.CylinderGeometry | null = null;

function ensurePropPools() {
  if (!_housingMat) {
    _housingMat = new THREE.MeshStandardMaterial({
      color: 0x10141a,
      roughness: 0.42,
      metalness: 0.72,
    });
  }
  if (!_rackBodyMat) {
    _rackBodyMat = new THREE.MeshStandardMaterial({
      color: 0x171c24,
      roughness: 0.54,
      metalness: 0.55,
    });
  }
  if (!_steelMat) {
    _steelMat = new THREE.MeshStandardMaterial({
      color: 0x7a8490,
      roughness: 0.3,
      metalness: 0.85,
    });
  }
  if (!_unitBoxGeo) _unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  if (!_unitCylGeo) _unitCylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
  return {
    housingMat: _housingMat,
    rackBodyMat: _rackBodyMat,
    steelMat: _steelMat,
    boxGeo: _unitBoxGeo,
    cylGeo: _unitCylGeo,
  };
}

function addScaledBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  castShadow = false,
): THREE.Mesh {
  const { boxGeo } = ensurePropPools();
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function addLedStrip(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  colorHex: number,
  rx = 0,
  ry = 0,
  rz = 0,
  withHousing = true,
): THREE.Group {
  const { housingMat } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(rx, ry, rz);
  if (withHousing) {
    addScaledBox(g, housingMat, w + 0.024, h + 0.024, d * 0.8, 0, 0, -d * 0.15);
  }
  addScaledBox(g, getPooledLedMat(colorHex), w, h, d, 0, 0, 0);
  parent.add(g);
  return g;
}

const _telemetryMatCache = new Map<string, THREE.MeshBasicMaterial>();
function getTelemetryScreenMat(primaryHex: string, secondaryHex: string): THREE.MeshBasicMaterial {
  const key = `${primaryHex}|${secondaryHex}`;
  const hit = _telemetryMatCache.get(key);
  if (hit) return hit;

  const [cv, ctx] = createTexCanvas(256, 160);
  ctx.fillStyle = '#060a0e';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (let gx = 16; gx < 256; gx += 24) {
    ctx.beginPath();
    ctx.moveTo(gx, 10);
    ctx.lineTo(gx, 150);
    ctx.stroke();
  }
  for (let gy = 16; gy < 160; gy += 24) {
    ctx.beginPath();
    ctx.moveTo(10, gy);
    ctx.lineTo(246, gy);
    ctx.stroke();
  }
  // Dual waveform traces (zero gibberish text)
  ctx.strokeStyle = primaryHex;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let x = 14; x <= 242; x += 4) {
    const y = 52 + Math.sin(x * 0.08) * 16 + Math.cos(x * 0.21) * 7;
    if (x === 14) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let x = 14; x <= 242; x += 4) {
    const y = 104 + Math.cos(x * 0.06) * 14 * Math.sin(x * 0.02);
    if (x === 14) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Status bar meters
  for (let b = 0; b < 10; b++) {
    ctx.fillStyle = b < 7 ? primaryHex : secondaryHex;
    ctx.fillRect(16 + b * 22, 132, 14, 10);
  }
  ctx.strokeStyle = primaryHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 152);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  _telemetryMatCache.set(key, mat);
  return mat;
}

export function addWallTelemetryScreen(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry: number,
  w = 0.88,
  h = 0.56,
  primaryHex = '#2ef2d0',
  secondaryHex = '#d8882a',
): THREE.Group {
  const { housingMat, boxGeo } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  addScaledBox(g, housingMat, w + 0.08, h + 0.08, 0.055, 0, 0, 0, true);
  const scr = new THREE.Mesh(boxGeo, getTelemetryScreenMat(primaryHex, secondaryHex));
  scr.scale.set(w, h, 0.012);
  scr.position.set(0, 0, 0.028);
  g.add(scr);
  addScaledBox(g, getPooledLedMat(new THREE.Color(primaryHex).getHex()), w * 0.85, 0.014, 0.016, 0, -h * 0.5 - 0.025, 0.028);
  parent.add(g);
  return g;
}

export function addServerTelemetryRack(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry: number,
  accentHex = 0x22e8d4,
  secondaryHex = 0xb81220,
  w = 0.78,
  h = 2.25,
  d = 0.62,
): THREE.Group {
  const { rackBodyMat, housingMat, steelMat } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  addScaledBox(g, rackBodyMat, w, h, d, 0, h * 0.5, 0, true);
  addScaledBox(g, housingMat, w + 0.04, 0.08, d + 0.04, 0, 0.04, 0);
  addScaledBox(g, housingMat, w + 0.04, 0.07, d + 0.04, 0, h - 0.035, 0);
  // Stacked server blades + glowing LED strips
  const blades = 7;
  for (let i = 0; i < blades; i++) {
    const by = 0.24 + i * ((h - 0.42) / blades);
    addScaledBox(g, housingMat, w * 0.84, 0.18, 0.025, 0, by, d * 0.5 + 0.008);
    addScaledBox(
      g,
      getPooledLedMat(i % 3 === 1 ? secondaryHex : accentHex),
      w * 0.56,
      0.016,
      0.016,
      -w * 0.06,
      by + 0.04,
      d * 0.5 + 0.02,
    );
    addScaledBox(g, steelMat, 0.025, 0.12, 0.03, w * 0.36, by, d * 0.5 + 0.014);
  }
  // Vertical edge LED rail
  addScaledBox(g, getPooledLedMat(accentHex), 0.016, h - 0.22, 0.018, -w * 0.45, h * 0.5, d * 0.5 + 0.012);
  parent.add(g);
  return g;
}

export function addCryoMorgueWallBay(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry: number,
  accentHex = 0x2bf2ca,
  secondaryHex = 0xb81220,
): THREE.Group {
  const { housingMat, steelMat } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const bayW = 2.05;
  const bayH = 2.42;
  addScaledBox(g, housingMat, bayW, bayH, 0.26, 0, bayH * 0.5, 0, true);
  // 2x3 brushed stainless morgue drawer doors
  for (let col = 0; col < 2; col++) {
    for (let row = 0; row < 3; row++) {
      const dx = (col - 0.5) * 0.94;
      const dy = 0.44 + row * 0.74;
      addScaledBox(g, steelMat, 0.86, 0.66, 0.04, dx, dy, 0.135);
      addScaledBox(g, housingMat, 0.28, 0.032, 0.04, dx, dy - 0.12, 0.165);
      addScaledBox(
        g,
        getPooledLedMat(row === 1 && col === 0 ? secondaryHex : accentHex),
        0.06,
        0.016,
        0.018,
        dx + 0.3,
        dy + 0.22,
        0.162,
      );
    }
  }
  // Flanking LED vertical trim bars
  for (const sx of [-1, 1]) {
    addScaledBox(g, getPooledLedMat(accentHex), 0.018, bayH - 0.16, 0.02, sx * (bayW * 0.5 - 0.03), bayH * 0.5, 0.135);
  }
  parent.add(g);
  return g;
}

export function addIndustrialPumpTower(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry: number,
  accentHex = 0x2de0ff,
): THREE.Group {
  const { housingMat, steelMat, cylGeo } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  addScaledBox(g, housingMat, 0.68, 0.18, 0.68, 0, 0.09, 0, true);
  const tank = new THREE.Mesh(cylGeo, steelMat);
  tank.scale.set(0.42, 1.55, 0.42);
  tank.position.set(0, 0.95, 0);
  tank.castShadow = true;
  tank.receiveShadow = true;
  g.add(tank);
  for (const cy of [0.35, 0.95, 1.55]) {
    const collar = new THREE.Mesh(cylGeo, housingMat);
    collar.scale.set(0.49, 0.09, 0.49);
    collar.position.set(0, cy, 0);
    g.add(collar);
  }
  // Glowing vertical fluid sight-line + cap beacon
  addScaledBox(g, getPooledLedMat(accentHex), 0.038, 1.28, 0.038, 0, 0.96, 0.22);
  addScaledBox(g, getPooledLedMat(accentHex), 0.14, 0.03, 0.14, 0, 1.76, 0);
  parent.add(g);
  return g;
}

export function addAcousticBassTrapPillar(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  h = 7.5,
  accentHex = 0xff9b38,
): THREE.Group {
  const { rackBodyMat, housingMat } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  addScaledBox(g, rackBodyMat, 0.72, h, 0.72, 0, h * 0.5, 0, true);
  for (const sx of [-1, 1]) {
    addScaledBox(g, housingMat, 0.08, h, 0.08, sx * 0.34, h * 0.5, 0.34);
  }
  addScaledBox(g, getPooledLedMat(accentHex), 0.028, h * 0.88, 0.028, 0, h * 0.5, 0.37);
  parent.add(g);
  return g;
}

export function addFlightCaseCluster(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry: number,
  accentHex = 0xff9e3c,
): THREE.Group {
  const { rackBodyMat, housingMat, steelMat } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  // Base road case
  addScaledBox(g, housingMat, 1.24, 0.68, 0.76, 0, 0.38, 0, true);
  addScaledBox(g, steelMat, 1.27, 0.032, 0.79, 0, 0.66, 0);
  addScaledBox(g, steelMat, 1.27, 0.032, 0.79, 0, 0.1, 0);
  for (const lx of [-0.36, 0.36]) {
    addScaledBox(g, steelMat, 0.11, 0.16, 0.03, lx, 0.5, 0.39);
  }
  // Stacked angled case on top + small status badge glow
  const top = new THREE.Group();
  top.position.set(-0.08, 0.94, 0.02);
  top.rotation.y = 0.09;
  addScaledBox(top, rackBodyMat, 0.84, 0.44, 0.56, 0, 0, 0, true);
  addScaledBox(top, steelMat, 0.86, 0.026, 0.58, 0, 0.18, 0);
  addScaledBox(top, getPooledLedMat(accentHex), 0.12, 0.022, 0.02, 0.26, 0.06, 0.285);
  g.add(top);
  parent.add(g);
  return g;
}

export function addSurgicalCart(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  ry: number,
  accentHex = 0x2cf0c4,
): THREE.Group {
  const { housingMat, steelMat, cylGeo } = ensurePropPools();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  // Shelves
  addScaledBox(g, steelMat, 0.86, 0.035, 0.52, 0, 0.82, 0, true);
  addScaledBox(g, steelMat, 0.84, 0.03, 0.5, 0, 0.36, 0, true);
  // Legs
  for (const lx of [-0.38, 0.38]) {
    for (const lz of [-0.22, 0.22]) {
      const leg = new THREE.Mesh(cylGeo, steelMat);
      leg.scale.set(0.032, 0.82, 0.032);
      leg.position.set(lx, 0.41, lz);
      g.add(leg);
    }
  }
  // Cryo canister & glowing analyzer box on shelf
  const vial = new THREE.Mesh(cylGeo, getPooledLedMat(accentHex));
  vial.scale.set(0.08, 0.26, 0.08);
  vial.position.set(-0.24, 0.96, -0.05);
  g.add(vial);
  addScaledBox(g, housingMat, 0.32, 0.2, 0.24, 0.18, 0.93, -0.04, true);
  addScaledBox(g, getPooledLedMat(accentHex), 0.24, 0.1, 0.02, 0.18, 0.95, 0.08);
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Japanese Retrofuturist Materials & Signature Details
// Palette: deep royal navy base, deep purple, deep pink, violet, deep yellow
// gold trim, green corduroy, navy leather, iridescent oil-slick floor,
// smoked glass, frosted pink-backlit glass, chrome jewelry cables,
// hologram butterflies, real-album-only plaques.
// NEVER used in Scene 10 (Gothic Church).
// ---------------------------------------------------------------------------

export interface RetroMaterialKit {
  oilSlickFloorMat: THREE.MeshPhysicalMaterial;
  wetBlackTileMat: THREE.MeshPhysicalMaterial;
  smokedGlassMat: THREE.MeshPhysicalMaterial;
  frostedPinkGlassMat: THREE.MeshStandardMaterial;
  brushedGoldMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  purpleVelvetMat: THREE.MeshPhysicalMaterial;
  greenCorduroyMat: THREE.MeshPhysicalMaterial;
  navyLeatherMat: THREE.MeshStandardMaterial;
  navyWallMat: THREE.MeshStandardMaterial;
  dispose(): void;
}

export function createRetroMaterials(maxAniso: number): RetroMaterialKit {
  const oil = getSharedIridescentOilFloorTextures(maxAniso);
  const gold = getSharedBrushedGoldTextures(maxAniso);
  const metal = getSharedBrushedMetalTextures(maxAniso);
  const velvet = getSharedPurpleVelvetTextures(maxAniso);
  const cord = getSharedGreenCorduroyTextures(maxAniso);
  const leather = getSharedNavyLeatherTextures(maxAniso);

  const oilSlickFloorMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: oil.map,
    roughnessMap: oil.roughnessMap,
    bumpMap: oil.bumpMap,
    bumpScale: 0.008,
    roughness: 0.1,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    iridescence: 1.0,
    iridescenceIOR: 1.42,
    iridescenceThicknessRange: [180, 620],
    envMapIntensity: 1.55,
  });

  const wetBlackTileMat = new THREE.MeshPhysicalMaterial({
    color: 0x090b14,
    roughnessMap: oil.roughnessMap,
    bumpMap: oil.bumpMap,
    bumpScale: 0.006,
    roughness: 0.07,
    metalness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.65,
  });

  const smokedGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e1014,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.44,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.95,
    envMapIntensity: 1.5,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const frostedPinkGlassMat = new THREE.MeshStandardMaterial({
    color: 0x9c1824,
    emissive: 0x6b0812,
    emissiveIntensity: 0.95,
    roughness: 0.42,
    metalness: 0.08,
    transparent: true,
    opacity: 0.88,
  });

  const brushedGoldMat = new THREE.MeshStandardMaterial({
    color: 0xffcf6b,
    map: gold.map,
    roughnessMap: gold.roughnessMap,
    bumpMap: gold.bumpMap,
    bumpScale: 0.004,
    metalness: 0.92,
    roughness: 0.24,
    envMapIntensity: 1.4,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xeaf0ff,
    roughnessMap: metal.roughnessMap,
    bumpMap: metal.bumpMap,
    bumpScale: 0.002,
    metalness: 0.98,
    roughness: 0.08,
    envMapIntensity: 1.75,
  });

  const purpleVelvetMat = new THREE.MeshPhysicalMaterial({
    color: 0x6e0b16,
    map: velvet.map,
    roughnessMap: velvet.roughnessMap,
    bumpMap: velvet.bumpMap,
    bumpScale: 0.012,
    roughness: 0.88,
    metalness: 0.04,
    sheen: 0.95,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0xc42834),
  });

  const greenCorduroyMat = new THREE.MeshPhysicalMaterial({
    color: 0x3ea872,
    map: cord.map,
    roughnessMap: cord.roughnessMap,
    bumpMap: cord.bumpMap,
    bumpScale: 0.018,
    roughness: 0.86,
    metalness: 0.02,
    sheen: 0.65,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0x88f5b8),
  });

  const navyLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x243b7a,
    map: leather.map,
    roughnessMap: leather.roughnessMap,
    bumpMap: leather.bumpMap,
    bumpScale: 0.01,
    roughness: 0.46,
    metalness: 0.08,
    envMapIntensity: 0.65,
  });

  const navyWallMat = new THREE.MeshStandardMaterial({
    color: 0x10183a,
    roughnessMap: metal.roughnessMap,
    bumpMap: metal.bumpMap,
    bumpScale: 0.005,
    roughness: 0.58,
    metalness: 0.24,
    envMapIntensity: 0.65,
  });

  return {
    oilSlickFloorMat,
    wetBlackTileMat,
    smokedGlassMat,
    frostedPinkGlassMat,
    brushedGoldMat,
    chromeMat,
    purpleVelvetMat,
    greenCorduroyMat,
    navyLeatherMat,
    navyWallMat,
    dispose() {
      oilSlickFloorMat.dispose();
      wetBlackTileMat.dispose();
      smokedGlassMat.dispose();
      frostedPinkGlassMat.dispose();
      brushedGoldMat.dispose();
      chromeMat.dispose();
      purpleVelvetMat.dispose();
      greenCorduroyMat.dispose();
      navyLeatherMat.dispose();
      navyWallMat.dispose();
    },
  };
}

/** Gleaming draped chrome cables like jewelry with brushed gold bead collars. */
export function addChromeJewelryCables(
  parent: THREE.Object3D,
  points: THREE.Vector3[],
  radius = 0.018,
  chromeMat?: THREE.Material,
  goldMat?: THREE.Material,
): THREE.Group {
  const { steelMat } = ensurePropPools();
  const cMat =
    chromeMat ??
    new THREE.MeshStandardMaterial({
      color: 0xedf2ff,
      metalness: 0.98,
      roughness: 0.08,
      envMapIntensity: 1.75,
    });
  const gMat = goldMat ?? steelMat;
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.45);
  const geo = new THREE.TubeGeometry(curve, 36, radius, 8, false);
  const tube = new THREE.Mesh(geo, cMat);
  tube.castShadow = true;
  group.add(tube);

  // Jewelry bead/clasp collars spaced evenly along the drape
  const beadGeo = new THREE.TorusGeometry(radius * 1.45, radius * 0.42, 8, 16);
  const up = new THREE.Vector3(0, 1, 0);
  for (const u of [0.18, 0.5, 0.82]) {
    const pos = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();
    const bead = new THREE.Mesh(beadGeo, gMat);
    bead.position.copy(pos);
    bead.quaternion.setFromUnitVectors(up, tan);
    bead.rotation.x += Math.PI * 0.5;
    group.add(bead);
  }
  parent.add(group);
  return group;
}

/** Illuminated frosted glass lightbox panel backed with deep pink glow & brushed gold frame. */
export function addFrostedPinkPanel(
  parent: THREE.Object3D,
  kit: RetroMaterialKit,
  x: number,
  y: number,
  z: number,
  ry: number,
  w = 1.6,
  h = 2.4,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;

  const pane = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.045), kit.frostedPinkGlassMat);
  g.add(pane);

  // Brushed gold surround frame
  const f = 0.055;
  addScaledBox(g, kit.brushedGoldMat, w + f * 2, f, 0.08, 0, h * 0.5 + f * 0.4, 0);
  addScaledBox(g, kit.brushedGoldMat, w + f * 2, f, 0.08, 0, -h * 0.5 - f * 0.4, 0);
  addScaledBox(g, kit.brushedGoldMat, f, h, 0.08, -w * 0.5 - f * 0.4, 0, 0);
  addScaledBox(g, kit.brushedGoldMat, f, h, 0.08, w * 0.5 + f * 0.4, 0, 0);

  // Smoked glass horizontal louvers across the front
  for (let i = -2; i <= 2; i++) {
    addScaledBox(g, kit.smokedGlassMat, w - 0.06, 0.025, 0.075, 0, i * (h * 0.16), 0.02);
  }
  parent.add(g);
  return g;
}

/** Smoked glass partition wall framed in brushed gold & violet LED top/bottom strips. */
export function addSmokedGlassPartition(
  parent: THREE.Object3D,
  kit: RetroMaterialKit,
  x: number,
  y: number,
  z: number,
  ry: number,
  w = 2.4,
  h = 2.6,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), kit.smokedGlassMat);
  g.add(glass);
  addScaledBox(g, kit.brushedGoldMat, w + 0.08, 0.05, 0.08, 0, h * 0.5, 0);
  addScaledBox(g, kit.brushedGoldMat, w + 0.08, 0.07, 0.1, 0, -h * 0.5, 0);
  addScaledBox(g, kit.chromeMat, 0.045, h, 0.07, -w * 0.5, 0, 0);
  addScaledBox(g, kit.chromeMat, 0.045, h, 0.07, w * 0.5, 0, 0);
  addScaledBox(g, getPooledLedMat(0xd49a38), w - 0.08, 0.018, 0.022, 0, h * 0.5 - 0.04, 0.032);
  addScaledBox(g, getPooledLedMat(0xb81220), w - 0.08, 0.018, 0.022, 0, -h * 0.5 + 0.05, 0.032);
  parent.add(g);
  return g;
}

/** Compact retrofuturist lounge booth / sofa in green corduroy, purple velvet, navy leather & gold trim. */
export function addRetroLoungeBanquette(
  parent: THREE.Object3D,
  kit: RetroMaterialKit,
  x: number,
  y: number,
  z: number,
  ry: number,
  fabric: 'corduroy' | 'velvet' | 'leather' = 'corduroy',
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const mat =
    fabric === 'corduroy'
      ? kit.greenCorduroyMat
      : fabric === 'velvet'
        ? kit.purpleVelvetMat
        : kit.navyLeatherMat;

  // Plinth base with brushed gold kickplate
  addScaledBox(g, kit.navyWallMat, 1.85, 0.14, 0.84, 0, 0.07, 0, true);
  addScaledBox(g, kit.brushedGoldMat, 1.88, 0.035, 0.87, 0, 0.02, 0);
  // Cushions & backrest
  addScaledBox(g, mat, 1.8, 0.24, 0.78, 0, 0.26, 0.02, true);
  addScaledBox(g, mat, 1.8, 0.58, 0.2, 0, 0.58, -0.3, true);
  // Side bolsters
  addScaledBox(g, kit.navyLeatherMat, 0.14, 0.44, 0.78, -0.88, 0.44, 0, true);
  addScaledBox(g, kit.navyLeatherMat, 0.14, 0.44, 0.78, 0.88, 0.44, 0, true);
  // Gold pipe rail along backrest top
  addScaledBox(g, kit.brushedGoldMat, 1.84, 0.03, 0.04, 0, 0.88, -0.3);
  parent.add(g);
  return g;
}

export interface HologramButterflySystem {
  group: THREE.Group;
  update(timeSec: number, pulse?: number): void;
}

let _holoButterflyTex: THREE.CanvasTexture | null = null;
function getHoloButterflyWingTex(): THREE.CanvasTexture {
  if (_holoButterflyTex) return _holoButterflyTex;
  const [cv, ctx] = createTexCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  // Stylized luminous holographic butterfly forewing + hindwing silhouette (gold/crimson/steel)
  const grad = ctx.createRadialGradient(28, 60, 4, 62, 62, 80);
  grad.addColorStop(0, 'rgba(255, 224, 96, 0.95)');
  grad.addColorStop(0.35, 'rgba(184, 18, 32, 0.9)');
  grad.addColorStop(0.75, 'rgba(180, 198, 220, 0.78)');
  grad.addColorStop(1, 'rgba(56, 200, 255, 0.0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(6, 54);
  ctx.bezierCurveTo(22, 10, 96, 6, 114, 34);
  ctx.bezierCurveTo(120, 52, 86, 68, 48, 66);
  ctx.bezierCurveTo(96, 74, 102, 106, 68, 118);
  ctx.bezierCurveTo(36, 126, 14, 94, 6, 68);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 232, 130, 0.85)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _holoButterflyTex = tex;
  return tex;
}

/**
 * Animated iridescent hologram butterflies drifting gracefully in a room.
 */
export function addHologramButterflies(
  parent: THREE.Object3D,
  count: number,
  center: [number, number, number],
  bounds: [number, number, number],
  seed = 901,
): HologramButterflySystem {
  const rand = prng(seed);
  const tex = getHoloButterflyWingTex();
  const group = new THREE.Group();
  const wingGeo = new THREE.PlaneGeometry(0.14, 0.14);
  wingGeo.translate(0.07, 0, 0);

  const palette = [0xc81c28, 0xb8c4d4, 0xffe066, 0x52e0ff];
  interface ButterflyItem {
    pivot: THREE.Group;
    leftW: THREE.Mesh;
    rightW: THREE.Mesh;
    base: THREE.Vector3;
    amp: THREE.Vector3;
    speed: number;
    phase: number;
    flapHz: number;
  }
  const items: ButterflyItem[] = [];

  for (let i = 0; i < count; i++) {
    const col = palette[i % palette.length];
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: col,
      transparent: true,
      opacity: 0.84,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pivot = new THREE.Group();
    const scale = 0.72 + rand() * 0.65;
    pivot.scale.setScalar(scale);

    const leftW = new THREE.Mesh(wingGeo, mat);
    leftW.rotation.order = 'YXZ';
    leftW.rotation.x = Math.PI * 0.42;
    const rightW = new THREE.Mesh(wingGeo, mat);
    rightW.scale.x = -1;
    rightW.rotation.order = 'YXZ';
    rightW.rotation.x = Math.PI * 0.42;
    pivot.add(leftW, rightW);
    group.add(pivot);

    items.push({
      pivot,
      leftW,
      rightW,
      base: new THREE.Vector3(
        center[0] + (rand() - 0.5) * bounds[0] * 2,
        center[1] + (rand() - 0.5) * bounds[1] * 2,
        center[2] + (rand() - 0.5) * bounds[2] * 2,
      ),
      amp: new THREE.Vector3(0.28 + rand() * 0.45, 0.16 + rand() * 0.25, 0.28 + rand() * 0.45),
      speed: 0.45 + rand() * 0.55,
      phase: rand() * Math.PI * 2,
      flapHz: 5.5 + rand() * 4.5,
    });
  }
  parent.add(group);

  return {
    group,
    update(timeSec: number, pulse = 0) {
      for (const b of items) {
        const t = timeSec * b.speed + b.phase;
        const nx = b.base.x + Math.sin(t * 1.1) * b.amp.x;
        const ny = b.base.y + Math.sin(t * 1.7 + 1.1) * b.amp.y;
        const nz = b.base.z + Math.cos(t * 0.9) * b.amp.z;
        const dx = Math.cos(t * 1.1) * b.amp.x * 1.1;
        const dz = -Math.sin(t * 0.9) * b.amp.z * 0.9;
        b.pivot.position.set(nx, ny, nz);
        b.pivot.rotation.y = Math.atan2(dx, dz);
        const flap = Math.sin(timeSec * b.flapHz * Math.PI + b.phase) * (0.72 + pulse * 0.2);
        b.leftW.rotation.z = flap;
        b.rightW.rotation.z = -flap;
      }
    },
  };
}

export interface PlaquePlacement {
  x: number;
  y: number;
  z: number;
  ry: number;
  size?: number;
}

/**
 * Wall plaques that ONLY display real loaded album cover textures (`assets.albumCovers`).
 * When no album covers are loaded, renders clean brushed-gold/smoked-glass minimalist wall
 * frames without any invented album text, logos, or fake cover art.
 */
export function addRealAlbumPlaques(
  parent: THREE.Object3D,
  placements: PlaquePlacement[],
  assets: AssetStore,
  kit?: RetroMaterialKit,
): THREE.Group {
  const group = new THREE.Group();
  const frameMat =
    kit?.brushedGoldMat ??
    new THREE.MeshStandardMaterial({ color: 0xe6b85c, metalness: 0.92, roughness: 0.24 });
  const backingMat =
    kit?.smokedGlassMat ??
    new THREE.MeshStandardMaterial({ color: 0x161228, roughness: 0.25, metalness: 0.35 });
  const matBoardMat = new THREE.MeshStandardMaterial({
    color: 0x100c1e,
    roughness: 0.85,
    metalness: 0.06,
  });
  const glassPaneMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4ecff,
    roughness: 0.06,
    metalness: 0.04,
    transparent: true,
    opacity: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 0.95,
    depthWrite: false,
  });

  // Deduplicate identical covers (by name / image src) so adjacent plaques never mirror duplicate art
  const rawCovers = assets.albumCovers;
  const uniqueCovers: typeof rawCovers = [];
  const seenKeys = new Set<string>();
  for (const c of rawCovers) {
    const imgSrc = c.image?.src ?? '';
    const key = (c.filename || c.key || imgSrc || String(c.texture.uuid)).toLowerCase().trim();
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueCovers.push(c);
    }
  }
  const covers = uniqueCovers.length > 0 ? uniqueCovers : rawCovers;

  let prevCoverIdx = -1;
  placements.forEach((p, idx) => {
    const s = p.size ?? 0.68;
    const plaque = new THREE.Group();
    plaque.position.set(p.x, p.y, p.z);
    plaque.rotation.y = p.ry;

    // Gold perimeter frame, recessed smoked glass shadowbox & dark inner matboard
    addScaledBox(plaque, frameMat, s + 0.09, s + 0.09, 0.036, 0, 0, 0, true);
    addScaledBox(plaque, backingMat, s + 0.025, s + 0.025, 0.038, 0, 0, 0.005);
    addScaledBox(plaque, matBoardMat, s - 0.015, s - 0.015, 0.041, 0, 0, 0.006);

    if (covers.length > 0) {
      let cIdx = idx % covers.length;
      if (covers.length > 1 && cIdx === prevCoverIdx) {
        cIdx = (cIdx + 1) % covers.length;
      }
      prevCoverIdx = cIdx;
      const cover = covers[cIdx];
      const artMat = new THREE.MeshStandardMaterial({
        map: cover.texture,
        roughness: 0.32,
        metalness: 0.04,
      });
      const art = new THREE.Mesh(new THREE.PlaneGeometry(s - 0.08, s - 0.08), artMat);
      art.position.z = 0.028;
      plaque.add(art);
    } else {
      // Minimalist metallic record disc relief inside empty plaque frame (no invented cover/text)
      const discMat = new THREE.MeshStandardMaterial({
        color: 0x111322,
        metalness: 0.78,
        roughness: 0.16,
      });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.34, s * 0.34, 0.012, 24), discMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.z = 0.028;
      plaque.add(disc);
      const centerRing = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.11, s * 0.11, 0.016, 16), frameMat);
      centerRing.rotation.x = Math.PI / 2;
      centerRing.position.z = 0.029;
      plaque.add(centerRing);
    }

    // Physical protective glass front reflection pane
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(s + 0.01, s + 0.01), glassPaneMat);
    glass.position.z = 0.033;
    plaque.add(glass);

    group.add(plaque);
  });

  parent.add(group);
  return group;
}


