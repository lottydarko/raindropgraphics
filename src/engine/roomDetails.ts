import * as THREE from 'three';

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
