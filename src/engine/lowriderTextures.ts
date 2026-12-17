import * as THREE from 'three';

function createOffscreenCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LowriderSharedTextures {
  rainBeadNormal: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  tireWhitewallAlbedo: THREE.CanvasTexture;
  tireBlackwallAlbedo: THREE.CanvasTexture;
  brakeDiscMap: THREE.CanvasTexture;
  wetAsphaltMap: THREE.CanvasTexture;
  wetAsphaltRoughness: THREE.CanvasTexture;
  wetAsphaltNormal: THREE.CanvasTexture;
  facadeGlass: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  facadeLoft: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  computerScreen: THREE.CanvasTexture;
  computerScreenCanvas: HTMLCanvasElement;
  computerScreenCtx: CanvasRenderingContext2D;
  dispose: () => void;
}

function createRainBeadNormalMap(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [cv, ctx] = createOffscreenCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 128;
    d[i + 1] = 128;
    d[i + 2] = 255;
    d[i + 3] = 255;
  }

  const rand = seededRand(8821);
  for (let b = 0; b < 170; b++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 1.6 + rand() * 3.8;
    const rInt = Math.ceil(r);
    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const distSq = dx * dx + dy * dy;
        if (distSq > r * r) continue;
        const px = ((Math.round(cx + dx) % size) + size) % size;
        const py = ((Math.round(cy + dy) % size) + size) % size;
        const nx = dx / r;
        const ny = dy / r;
        const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
        const idx = (py * size + px) * 4;
        d[idx] = Math.round((nx * 0.55 + 0.5) * 255);
        d[idx + 1] = Math.round((ny * 0.55 + 0.5) * 255);
        d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 3);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createTireTreadBump(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const [cv, ctx] = createOffscreenCanvas(w, h);
  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, w, h);

  // Circumferential wet channels
  ctx.fillStyle = '#222222';
  for (const gx of [108, 198, 314, 404]) {
    ctx.fillRect(gx - 8, 0, 16, h);
  }

  // Angled shoulder tread blocks
  ctx.strokeStyle = '#2a2a2a';
  ctx.lineWidth = 7;
  for (let y = -32; y < h + 32; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(192, y + 26);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(w, y);
    ctx.lineTo(w - 192, y + 26);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(212, y + 8);
    ctx.lineTo(300, y - 6);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 7);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createTireSidewallTexture(maxAniso: number, whitewall: boolean): THREE.CanvasTexture {
  const size = 512;
  const [cv, ctx] = createOffscreenCanvas(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.fillStyle = '#121317';
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric rubber mold rings
  for (let r = 135; r <= 245; r += 6) {
    ctx.strokeStyle = r % 12 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (whitewall) {
    // Classic clean lowrider narrow whitewall pinstripe ring
    ctx.strokeStyle = '#eceef2';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.arc(cx, cy, 174, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#1a1c22';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 162, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 186, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createBrakeDiscTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [cv, ctx] = createOffscreenCanvas(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.fillStyle = '#5a6069';
  ctx.fillRect(0, 0, size, size);

  for (let r = 46; r < 118; r += 2) {
    ctx.strokeStyle = r % 4 === 0 ? 'rgba(220,226,235,0.25)' : 'rgba(30,33,38,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross-drilled cooling vents
  ctx.fillStyle = '#14161a';
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const rr = 64 + k * 19;
      const th = ang + k * 0.11;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(th) * rr, cy + Math.sin(th) * rr, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createWetAsphaltBundle(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} {
  const size = 1024;
  const [cv, ctx] = createOffscreenCanvas(size, size);
  const [rcv, rctx] = createOffscreenCanvas(size, size);
  const [ncv, nctx] = createOffscreenCanvas(size, size);
  const rand = seededRand(4027);

  ctx.fillStyle = '#090a0e';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#8e8e8e';
  rctx.fillRect(0, 0, size, size);

  // Subtle tire wear sheen lanes (mirror wet tracks)
  for (const wx of [185, 325, 695, 835]) {
    const g = ctx.createLinearGradient(wx - 48, 0, wx + 48, 0);
    g.addColorStop(0, 'rgba(6,7,10,0)');
    g.addColorStop(0.5, 'rgba(18,20,27,0.75)');
    g.addColorStop(1, 'rgba(6,7,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(wx - 48, 0, 96, size);

    const rg = rctx.createLinearGradient(wx - 55, 0, wx + 55, 0);
    rg.addColorStop(0, 'rgba(142,142,142,0)');
    rg.addColorStop(0.5, 'rgba(26,26,26,0.9)');
    rg.addColorStop(1, 'rgba(142,142,142,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(wx - 55, 0, 110, size);
  }

  // Wet rain puddles reflecting crimson city neon & taillights
  for (let p = 0; p < 24; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 38 + rand() * 88;
    const ry = 70 + rand() * 140;
    const pg = rctx.createRadialGradient(px, py, 6, px, py, Math.max(rx, ry));
    pg.addColorStop(0, '#0f0f0f');
    pg.addColorStop(0.65, '#222222');
    pg.addColorStop(1, 'rgba(140,140,140,0)');
    rctx.fillStyle = pg;
    rctx.beginPath();
    rctx.ellipse(px, py, rx, ry, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
    rctx.fill();
  }

  // Aggregate mineral grain
  for (let i = 0; i < 11000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.52;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Double warm-amber center line + dashed lane markers + crimson curb hint
  ctx.fillStyle = '#c48420';
  ctx.fillRect(498, 0, 10, size);
  ctx.fillRect(516, 0, 10, size);

  ctx.fillStyle = 'rgba(208,216,228,0.62)';
  for (const lx of [254, 766]) {
    for (let y = 32; y < size; y += 170) {
      ctx.fillRect(lx, y, 9, 86);
    }
  }
  ctx.fillStyle = 'rgba(148,14,24,0.58)';
  ctx.fillRect(16, 0, 8, size);
  ctx.fillRect(size - 24, 0, 8, size);

  // Tangent-space normal map from subtle grain
  const nImg = nctx.createImageData(size, size);
  const nd = nImg.data;
  for (let i = 0; i < nd.length; i += 4) {
    const g = (rand() - 0.5) * 30;
    nd[i] = Math.max(0, Math.min(255, Math.round(128 + g)));
    nd[i + 1] = Math.max(0, Math.min(255, Math.round(128 + (rand() - 0.5) * 30)));
    nd[i + 2] = 248;
    nd[i + 3] = 255;
  }
  nctx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 2);
  map.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(rcv);
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(1, 2);
  roughness.anisotropy = maxAniso;

  const normal = new THREE.CanvasTexture(ncv);
  normal.colorSpace = THREE.NoColorSpace;
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.repeat.set(4, 8);
  normal.anisotropy = maxAniso;

  return { map, roughness, normal };
}

function createSkyscraperFacade(
  maxAniso: number,
  seed: number,
  glassStyle: boolean,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 1024;
  const [cv, ctx] = createOffscreenCanvas(w, h);
  const [ecv, ectx] = createOffscreenCanvas(w, h);
  const [rcv, rctx] = createOffscreenCanvas(w, h);
  const rand = seededRand(seed);

  // Dark obsidian spandrel / cladding
  ctx.fillStyle = glassStyle ? '#090b10' : '#101218';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  rctx.fillStyle = glassStyle ? '#2e2e2e' : '#b8b8b8';
  rctx.fillRect(0, 0, w, h);

  const cols = glassStyle ? 10 : 8;
  const rows = 24;
  const cw = w / cols;
  const ch = h / rows;

  // Ground floor street-level glass storefront / lobby at bottom (`r === rows - 1`)
  for (let r = 0; r < rows; r++) {
    const isGround = r >= rows - 2;
    for (let c = 0; c < cols; c++) {
      const padX = glassStyle ? 3 : 7;
      const padY = glassStyle ? 5 : 8;
      const wx = c * cw + padX;
      const wy = r * ch + padY;
      const ww = cw - padX * 2;
      const wh = ch - padY * 2;

      rctx.fillStyle = '#181818';
      rctx.fillRect(wx, wy, ww, wh);

      const roll = rand();
      const lit = isGround ? roll > 0.22 : roll > 0.54;
      if (lit) {
        let winHex = '#96a8be';
        if (isGround) {
          winHex = roll > 0.72 ? '#b81420' : '#ffd28e';
        } else if (roll > 0.91) {
          winHex = '#c81220'; // restrained dark crimson interior neon
        } else if (roll > 0.72) {
          winHex = '#f2c680'; // warm interior tungsten
        } else {
          winHex = '#7c8ea6'; // cool fluorescent office interior
        }
        ctx.fillStyle = winHex;
        ctx.fillRect(wx, wy, ww, wh);
        ectx.fillStyle = winHex;
        ectx.fillRect(wx, wy, ww, wh);

        // Subtle vertical blind / mullion interior detail
        ctx.fillStyle = 'rgba(6,8,12,0.34)';
        ctx.fillRect(wx + ww * 0.48, wy, 2, wh);
        ectx.fillStyle = 'rgba(0,0,0,0.45)';
        ectx.fillRect(wx + ww * 0.48, wy, 2, wh);
      } else {
        ctx.fillStyle = '#0e131b';
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
    // Horizontal floor slab spandrel line
    ctx.fillStyle = '#06070a';
    ctx.fillRect(0, r * ch, w, 4);
    rctx.fillStyle = '#909090';
    rctx.fillRect(0, r * ch, w, 4);
  }

  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const emissiveMap = new THREE.CanvasTexture(ecv);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rcv);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  return { map, emissiveMap, roughnessMap };
}

export function drawComputerScreenFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  timeSec: number,
): void {
  // Pitch-dark obsidian terminal aesthetic — crisp typography, restrained crimson accents, ZERO purple
  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, w, h);

  // Outer monitor bezel frame guide
  ctx.strokeStyle = '#380910';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Top dark crimson header bar
  ctx.fillStyle = '#7c0a14';
  ctx.fillRect(36, 36, w - 72, 62);
  ctx.fillStyle = '#f4f6fa';
  ctx.font = 'bold 28px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('RAINDROPS IN THE NIGHT // UNIT 01', 54, 68);

  const pulseOn = Math.sin(timeSec * 3.0) > 0;
  ctx.fillStyle = pulseOn ? '#ff3848' : '#7a121c';
  ctx.beginPath();
  ctx.arc(w - 72, 67, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e5e8f0';
  ctx.font = 'bold 18px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('REC', w - 92, 68);

  // Center main hero monitor readout window
  ctx.fillStyle = '#090b10';
  ctx.fillRect(48, 122, w - 96, 390);
  ctx.strokeStyle = '#242934';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 122, w - 96, 390);

  // Subtle dark scan-grid inside monitor window
  ctx.strokeStyle = 'rgba(180, 18, 30, 0.14)';
  ctx.lineWidth = 1;
  for (let gx = 48; gx < w - 48; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 122);
    ctx.lineTo(gx, 512);
    ctx.stroke();
  }
  for (let gy = 122; gy < 512; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(48, gy);
    ctx.lineTo(w - 48, gy);
    ctx.stroke();
  }

  // Clean readable title sequence prompt inside the screen
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e4e8f2';
  ctx.font = 'bold 58px "IBM Plex Mono", monospace';
  ctx.fillText('RAINDROPS IN THE NIGHT', w * 0.5, 250);

  ctx.fillStyle = '#c81422';
  ctx.font = 'bold 24px "IBM Plex Mono", monospace';
  ctx.fillText('SIGNAL LOCKED · 99.0 BPM · TITLE FEED ACTIVE', w * 0.5, 312);

  // Live audio/telemetry waveform line across lower window
  ctx.strokeStyle = '#d41624';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 84; x <= w - 84; x += 6) {
    const u = (x - 84) / (w - 168);
    const env = Math.sin(u * Math.PI);
    const y =
      422 +
      Math.sin(u * 26 + timeSec * 5.2) * 28 * env +
      Math.cos(u * 62 - timeSec * 8.4) * 11 * env;
    if (x === 84) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Bottom status bar (clean dark metadata)
  ctx.fillStyle = '#0e1117';
  ctx.fillRect(48, 536, w - 96, 176);
  ctx.strokeStyle = '#380910';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 536, w - 96, 176);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#9aa4b6';
  ctx.font = '20px "IBM Plex Mono", monospace';
  ctx.fillText('> ROUTE: SOUTH CORRIDOR EXPRESSWAY -> INTRO SEQUENCE', 74, 578);
  ctx.fillStyle = '#d6dce8';
  ctx.fillText('> CONVOY: OBSIDIAN / SATIN CRIMSON / GUNMETAL FORMATION', 74, 622);
  ctx.fillStyle = '#c81624';
  ctx.fillText(`> FRAME CLOCK: ${timeSec.toFixed(2)}s  |  STATUS: READY`, 74, 666);

  // Subtle CRT scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }
}

export function createLowriderSharedTextures(maxAniso: number): LowriderSharedTextures {
  const rainBeadNormal = createRainBeadNormalMap(maxAniso);
  const tireTreadBump = createTireTreadBump(maxAniso);
  const tireWhitewallAlbedo = createTireSidewallTexture(maxAniso, true);
  const tireBlackwallAlbedo = createTireSidewallTexture(maxAniso, false);
  const brakeDiscMap = createBrakeDiscTexture(maxAniso);
  const asphalt = createWetAsphaltBundle(maxAniso);
  const facadeGlass = createSkyscraperFacade(maxAniso, 9123, true);
  const facadeLoft = createSkyscraperFacade(maxAniso, 4719, false);

  const [computerScreenCanvas, computerScreenCtx] = createOffscreenCanvas(1024, 768);
  drawComputerScreenFrame(computerScreenCtx, 1024, 768, 0);
  const computerScreen = new THREE.CanvasTexture(computerScreenCanvas);
  computerScreen.colorSpace = THREE.SRGBColorSpace;
  computerScreen.anisotropy = maxAniso;
  computerScreen.minFilter = THREE.LinearMipmapLinearFilter;
  computerScreen.magFilter = THREE.LinearFilter;
  computerScreen.needsUpdate = true;

  const allTex = [
    rainBeadNormal,
    tireTreadBump,
    tireWhitewallAlbedo,
    tireBlackwallAlbedo,
    brakeDiscMap,
    asphalt.map,
    asphalt.roughness,
    asphalt.normal,
    facadeGlass.map,
    facadeGlass.emissiveMap,
    facadeGlass.roughnessMap,
    facadeLoft.map,
    facadeLoft.emissiveMap,
    facadeLoft.roughnessMap,
    computerScreen,
  ];

  return {
    rainBeadNormal,
    tireTreadBump,
    tireWhitewallAlbedo,
    tireBlackwallAlbedo,
    brakeDiscMap,
    wetAsphaltMap: asphalt.map,
    wetAsphaltRoughness: asphalt.roughness,
    wetAsphaltNormal: asphalt.normal,
    facadeGlass,
    facadeLoft,
    computerScreen,
    computerScreenCanvas,
    computerScreenCtx,
    dispose: () => {
      for (const t of allTex) t.dispose();
    },
  };
}
