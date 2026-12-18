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
  facadeRibbedConcrete: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  facadeIndustrialSteel: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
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
  // Dual-scale realistic automotive rain condensation: dense mist beads + crisp hero droplets
  for (let b = 0; b < 520; b++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const isHero = b < 190;
    const r = isHero ? 2.2 + rand() * 3.8 : 0.9 + rand() * 1.4;
    const rInt = Math.ceil(r);
    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const distSq = dx * dx + dy * dy;
        if (distSq > r * r) continue;
        const px = ((Math.round(cx + dx) % size) + size) % size;
        const py = ((Math.round(cy + dy) % size) + size) % size;
        const nx = dx / r;
        const ny = dy / r;
        const nz = Math.sqrt(Math.max(0.04, 1.0 - nx * nx - ny * ny));
        const idx = (py * size + px) * 4;
        d[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.78 + 0.5) * 255)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.78 + 0.5) * 255)));
        d[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 4);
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

  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#626262';
  rctx.fillRect(0, 0, size, size);

  // Glossy wet tire wear ruts reflecting city & crimson light ribbons
  for (const wx of [185, 325, 695, 835]) {
    const g = ctx.createLinearGradient(wx - 48, 0, wx + 48, 0);
    g.addColorStop(0, 'rgba(3,4,6,0)');
    g.addColorStop(0.5, 'rgba(11,13,18,0.82)');
    g.addColorStop(1, 'rgba(3,4,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(wx - 48, 0, 96, size);

    const rg = rctx.createLinearGradient(wx - 55, 0, wx + 55, 0);
    rg.addColorStop(0, 'rgba(98,98,98,0)');
    rg.addColorStop(0.5, 'rgba(10,10,10,0.95)');
    rg.addColorStop(1, 'rgba(98,98,98,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(wx - 55, 0, 110, size);
  }

  // Dark mirror puddles
  for (let p = 0; p < 28; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 38 + rand() * 88;
    const ry = 70 + rand() * 140;
    const pg = rctx.createRadialGradient(px, py, 6, px, py, Math.max(rx, ry));
    pg.addColorStop(0, '#070707');
    pg.addColorStop(0.65, '#181818');
    pg.addColorStop(1, 'rgba(98,98,98,0)');
    rctx.fillStyle = pg;
    rctx.beginPath();
    rctx.ellipse(px, py, rx, ry, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
    rctx.fill();
  }

  // Subtle aggregate mineral grain
  for (let i = 0; i < 11000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.52;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.28)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Muted dark-nocturnal road striping so road stays dark & atmospheric
  ctx.fillStyle = '#5c4114';
  ctx.fillRect(498, 0, 10, size);
  ctx.fillRect(516, 0, 10, size);

  ctx.fillStyle = 'rgba(130,138,150,0.34)';
  for (const lx of [254, 766]) {
    for (let y = 32; y < size; y += 170) {
      ctx.fillRect(lx, y, 8, 84);
    }
  }
  ctx.fillStyle = 'rgba(110,10,18,0.52)';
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

  // Deep pitch-dark nocturnal concrete & smoked-glass cladding
  ctx.fillStyle = glassStyle ? '#030406' : '#050608';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  rctx.fillStyle = glassStyle ? '#222222' : '#909090';
  rctx.fillRect(0, 0, w, h);

  const cols = glassStyle ? 10 : 8;
  const rows = 24;
  const cw = w / cols;
  const ch = h / rows;

  // Dark nocturnal city windows — 86% shadowed black/smoked glass, sparse restrained dimly lit windows
  for (let r = 0; r < rows; r++) {
    const isGround = r >= rows - 2;
    for (let c = 0; c < cols; c++) {
      const padX = glassStyle ? 3 : 7;
      const padY = glassStyle ? 5 : 8;
      const wx = c * cw + padX;
      const wy = r * ch + padY;
      const ww = cw - padX * 2;
      const wh = ch - padY * 2;

      rctx.fillStyle = '#141414';
      rctx.fillRect(wx, wy, ww, wh);

      const roll = rand();
      const lit = isGround ? roll > 0.72 : roll > 0.86;
      if (lit) {
        let winHex = '#384658';
        if (isGround) {
          winHex = roll > 0.88 ? '#6e0a12' : '#586272';
        } else if (roll > 0.96) {
          winHex = '#720b14'; // subtle deep red architectural accent
        } else if (roll > 0.91) {
          winHex = '#745e3e'; // muted late-night warm desk lamp
        } else {
          winHex = '#3b485a'; // dim cool steel skylight interior
        }
        ctx.fillStyle = winHex;
        ctx.fillRect(wx, wy, ww, wh);
        ectx.fillStyle = winHex;
        ectx.fillRect(wx, wy, ww, wh);

        // Subtle vertical blind / mullion interior detail
        ctx.fillStyle = 'rgba(2,3,5,0.55)';
        ctx.fillRect(wx + ww * 0.48, wy, 2, wh);
        ectx.fillStyle = 'rgba(0,0,0,0.6)';
        ectx.fillRect(wx + ww * 0.48, wy, 2, wh);
      } else {
        ctx.fillStyle = '#05070b';
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
    // Horizontal floor slab spandrel line
    ctx.fillStyle = '#020203';
    ctx.fillRect(0, r * ch, w, 5);
    rctx.fillStyle = '#707070';
    rctx.fillRect(0, r * ch, w, 5);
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

function createBrutalistConcreteFacade(
  maxAniso: number,
  seed: number,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 1024;
  const [cv, ctx] = createOffscreenCanvas(w, h);
  const [ecv, ectx] = createOffscreenCanvas(w, h);
  const [rcv, rctx] = createOffscreenCanvas(w, h);
  const rand = seededRand(seed);

  ctx.fillStyle = '#07080b';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#a8a8a8';
  rctx.fillRect(0, 0, w, h);

  // Brutalist vertical concrete fins & damp soot staining
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = x % 64 === 0 ? '#0c0e13' : '#040507';
    ctx.fillRect(x, 0, 8, h);
  }
  for (let s = 0; s < 140; s++) {
    const sx = rand() * w;
    const sy = rand() * h;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(sx, sy, 3 + rand() * 8, 40 + rand() * 140);
  }

  // Deep-set narrow slit windows & muted crimson/steel ledges
  const rows = 28;
  const cols = 6;
  for (let r = 0; r < rows; r++) {
    const ry = r * (h / rows);
    ctx.fillStyle = '#111319';
    ctx.fillRect(0, ry, w, 7);
    rctx.fillStyle = '#4a4a4a';
    rctx.fillRect(0, ry, w, 7);

    for (let c = 0; c < cols; c++) {
      const wx = c * (w / cols) + 12;
      const wy = ry + 11;
      const ww = w / cols - 24;
      const wh = 12;
      const lit = rand() > 0.89;
      if (lit) {
        const col = rand() > 0.72 ? '#6e0b13' : '#4a5668';
        ctx.fillStyle = col;
        ctx.fillRect(wx, wy, ww, wh);
        ectx.fillStyle = col;
        ectx.fillRect(wx, wy, ww, wh);
      } else {
        ctx.fillStyle = '#030406';
        ctx.fillRect(wx, wy, ww, wh);
      }
      rctx.fillStyle = '#1c1c1c';
      rctx.fillRect(wx, wy, ww, wh);
    }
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

function createIndustrialSteelFacade(
  maxAniso: number,
  seed: number,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 1024;
  const [cv, ctx] = createOffscreenCanvas(w, h);
  const [ecv, ectx] = createOffscreenCanvas(w, h);
  const [rcv, rctx] = createOffscreenCanvas(w, h);
  const rand = seededRand(seed);

  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#383838';
  rctx.fillRect(0, 0, w, h);

  // Dark corrugated metal vertical ribs & riveted bay joints
  for (let x = 0; x < w; x += 12) {
    ctx.fillStyle = (x / 12) % 2 === 0 ? '#090b0f' : '#020203';
    ctx.fillRect(x, 0, 5, h);
    rctx.fillStyle = (x / 12) % 2 === 0 ? '#242424' : '#585858';
    rctx.fillRect(x, 0, 5, h);
  }
  for (let y = 0; y < h; y += 64) {
    ctx.fillStyle = '#12151c';
    ctx.fillRect(0, y, w, 4);
    for (let x = 8; x < w; x += 32) {
      if (rand() > 0.85) {
        const vent = rand() > 0.5 ? '#5c0810' : '#354050';
        ctx.fillStyle = vent;
        ctx.fillRect(x, y + 18, 22, 16);
        ectx.fillStyle = vent;
        ectx.fillRect(x, y + 18, 22, 16);
      }
    }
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

export function createLowriderSharedTextures(maxAniso: number): LowriderSharedTextures {
  const rainBeadNormal = createRainBeadNormalMap(maxAniso);
  const tireTreadBump = createTireTreadBump(maxAniso);
  const tireWhitewallAlbedo = createTireSidewallTexture(maxAniso, true);
  const tireBlackwallAlbedo = createTireSidewallTexture(maxAniso, false);
  const brakeDiscMap = createBrakeDiscTexture(maxAniso);
  const asphalt = createWetAsphaltBundle(maxAniso);
  const facadeGlass = createSkyscraperFacade(maxAniso, 9123, true);
  const facadeLoft = createSkyscraperFacade(maxAniso, 4719, false);
  const facadeRibbedConcrete = createBrutalistConcreteFacade(maxAniso, 6103);
  const facadeIndustrialSteel = createIndustrialSteelFacade(maxAniso, 7451);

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
    facadeRibbedConcrete.map,
    facadeRibbedConcrete.emissiveMap,
    facadeRibbedConcrete.roughnessMap,
    facadeIndustrialSteel.map,
    facadeIndustrialSteel.emissiveMap,
    facadeIndustrialSteel.roughnessMap,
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
    facadeRibbedConcrete,
    facadeIndustrialSteel,
    computerScreen,
    computerScreenCanvas,
    computerScreenCtx,
    dispose: () => {
      for (const t of allTex) t.dispose();
    },
  };
}
