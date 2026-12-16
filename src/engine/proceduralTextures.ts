import * as THREE from 'three';

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an all-black 8K-style detailed human eye texture (black sclera,
 * jet-black fibrous iris, black pupil — strictly zero hue/color).
 */
export function createBlackEyeTextures(maxAniso: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 1024;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soot-black sclera base with subtle organic tonal variation (zero hue)
  const scleraGrad = aCtx.createRadialGradient(cx, cy, size * 0.14, cx, cy, size * 0.52);
  scleraGrad.addColorStop(0, '#070709');
  scleraGrad.addColorStop(0.45, '#101013');
  scleraGrad.addColorStop(0.85, '#0b0b0d');
  scleraGrad.addColorStop(1, '#030304');
  aCtx.fillStyle = scleraGrad;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle sclera veins in dark luminance & bump relief (pure monochrome)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let v = 0; v < 42; v++) {
    const angle = rand() * Math.PI * 2;
    let r = size * 0.22;
    let x = cx + Math.cos(angle) * r;
    let y = cy + Math.sin(angle) * r;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    let curA = angle;
    for (let step = 0; step < 12; step++) {
      r += size * 0.022;
      curA += (rand() - 0.5) * 0.35;
      x = cx + Math.cos(curA) * r;
      y = cy + Math.sin(curA) * r;
      aCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    aCtx.strokeStyle = 'rgba(28, 28, 32, 0.45)';
    aCtx.lineWidth = 1.2 + rand() * 1.4;
    aCtx.stroke();

    bCtx.strokeStyle = 'rgba(185, 185, 185, 0.5)';
    bCtx.lineWidth = 1.5 + rand() * 1.5;
    bCtx.stroke();
  }

  // Iris outer limbus ring (pure black/charcoal)
  const irisR = size * 0.21;
  const pupilR = size * 0.088;

  const limbus = aCtx.createRadialGradient(cx, cy, irisR * 0.88, cx, cy, irisR * 1.04);
  limbus.addColorStop(0, 'rgba(18, 18, 20, 0.95)');
  limbus.addColorStop(0.7, 'rgba(3, 3, 4, 1)');
  limbus.addColorStop(1, 'rgba(12, 12, 14, 0)');
  aCtx.fillStyle = limbus;
  aCtx.beginPath();
  aCtx.arc(cx, cy, irisR * 1.05, 0, Math.PI * 2);
  aCtx.fill();

  // Radial iris fibers (pure monochrome charcoal-to-black)
  for (let i = 0; i < 420; i++) {
    const theta = (i / 420) * Math.PI * 2 + (rand() - 0.5) * 0.02;
    const inner = pupilR * (1.02 + rand() * 0.14);
    const outer = irisR * (0.88 + rand() * 0.1);
    const mid = (inner + outer) * 0.52;
    const wobble = (rand() - 0.5) * 0.06;

    const shade = Math.floor(8 + rand() * 24); // strictly grayscale, near-black
    aCtx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, ${0.35 + rand() * 0.45})`;
    aCtx.lineWidth = 0.8 + rand() * 1.6;
    aCtx.beginPath();
    aCtx.moveTo(cx + Math.cos(theta) * inner, cy + Math.sin(theta) * inner);
    aCtx.quadraticCurveTo(
      cx + Math.cos(theta + wobble) * mid,
      cy + Math.sin(theta + wobble) * mid,
      cx + Math.cos(theta) * outer,
      cy + Math.sin(theta) * outer,
    );
    aCtx.stroke();

    const bShade = Math.floor(110 + rand() * 110);
    bCtx.strokeStyle = `rgba(${bShade}, ${bShade}, ${bShade}, 0.55)`;
    bCtx.lineWidth = 1.2 + rand() * 1.4;
    bCtx.beginPath();
    bCtx.moveTo(cx + Math.cos(theta) * inner, cy + Math.sin(theta) * inner);
    bCtx.lineTo(cx + Math.cos(theta) * outer, cy + Math.sin(theta) * outer);
    bCtx.stroke();
  }

  // Collarette ring (subtle radial ridge inside black iris)
  aCtx.strokeStyle = 'rgba(34, 34, 38, 0.5)';
  aCtx.lineWidth = 2.5;
  aCtx.beginPath();
  for (let a = 0; a <= 90; a++) {
    const ang = (a / 90) * Math.PI * 2;
    const rad = pupilR * 1.55 + Math.sin(ang * 13) * 3 + Math.cos(ang * 7) * 2.5;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (a === 0) aCtx.moveTo(px, py);
    else aCtx.lineTo(px, py);
  }
  aCtx.stroke();

  // Absolute jet-black pupil
  aCtx.fillStyle = '#000000';
  aCtx.beginPath();
  aCtx.arc(cx, cy, pupilR, 0, Math.PI * 2);
  aCtx.fill();

  bCtx.fillStyle = '#404040';
  bCtx.beginPath();
  bCtx.arc(cx, cy, pupilR, 0, Math.PI * 2);
  bCtx.fill();

  const albedo = configureTexture(albedoC, true, maxAniso);
  const bump = configureTexture(bumpC, false, maxAniso);
  albedo.wrapS = THREE.ClampToEdgeWrapping;
  albedo.wrapT = THREE.ClampToEdgeWrapping;
  bump.wrapS = THREE.ClampToEdgeWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  return { albedo, bump };
}

/**
 * Damp green-grey concrete corridor texture set (Clone Room).
 */
export function createDampConcreteTextures(
  maxAniso: number,
  repeatX = 3,
  repeatY = 2,
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);

  aCtx.fillStyle = '#3c433e';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  let s = 4242;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Soft feathered damp stains & concrete aggregate (no hard circles)
  for (let i = 0; i < 360; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 14 + rand() * 52;
    const dark = rand() > 0.45;
    const g = aCtx.createRadialGradient(x, y, 0, x, y, rad);
    if (dark) {
      const a = 0.04 + rand() * 0.08;
      g.addColorStop(0, `rgba(24, 28, 26, ${a})`);
      g.addColorStop(1, 'rgba(24, 28, 26, 0)');
    } else {
      const a = 0.03 + rand() * 0.06;
      g.addColorStop(0, `rgba(76, 82, 78, ${a})`);
      g.addColorStop(1, 'rgba(76, 82, 78, 0)');
    }
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    // Damp patches are subtly glossier (darker in roughnessMap)
    if (dark) {
      const rg = rCtx.createRadialGradient(x, y, 0, x, y, rad * 0.9);
      rg.addColorStop(0, `rgba(42, 42, 42, ${0.06 + rand() * 0.1})`);
      rg.addColorStop(1, 'rgba(42, 42, 42, 0)');
      rCtx.fillStyle = rg;
      rCtx.beginPath();
      rCtx.arc(x, y, rad * 0.9, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Vertical water streaks & concrete panel seams
  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const w = 1 + rand() * 4;
    const h = 80 + rand() * 320;
    const y = rand() * (size - h * 0.5);
    aCtx.fillStyle = `rgba(22, 27, 23, ${0.1 + rand() * 0.14})`;
    aCtx.fillRect(x, y, w, h);
    rCtx.fillStyle = 'rgba(42, 42, 42, 0.25)';
    rCtx.fillRect(x, y, w, h);
  }

  // Fine mineral pitting
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(95 + rand() * 65);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Seam lines
  aCtx.strokeStyle = 'rgba(18, 22, 19, 0.45)';
  aCtx.lineWidth = 2;
  aCtx.beginPath();
  aCtx.moveTo(0, size * 0.5);
  aCtx.lineTo(size, size * 0.5);
  aCtx.moveTo(size * 0.5, 0);
  aCtx.lineTo(size * 0.5, size);
  aCtx.stroke();

  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 3;
  bCtx.beginPath();
  bCtx.moveTo(0, size * 0.5);
  bCtx.lineTo(size, size * 0.5);
  bCtx.moveTo(size * 0.5, 0);
  bCtx.lineTo(size * 0.5, size);
  bCtx.stroke();

  return {
    map: configureTexture(albedoC, true, maxAniso, repeatX, repeatY),
    roughnessMap: configureTexture(roughC, false, maxAniso, repeatX, repeatY),
    bumpMap: configureTexture(bumpC, false, maxAniso, repeatX, repeatY),
  };
}

/**
 * Pure clinical matte white plaster/resin texture (Autopsy, Funeral, Tube Row).
 */
export function createClinicalWhiteTexture(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);

  aCtx.fillStyle = '#d9dde2';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  let s = 9001;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const shade = Math.floor(208 + rand() * 20);
    aCtx.fillStyle = `rgb(${shade},${shade},${shade + 2})`;
    aCtx.fillRect(x, y, 3, 3);

    const bShade = Math.floor(120 + rand() * 16);
    bCtx.fillStyle = `rgb(${bShade},${bShade},${bShade})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Subtle architectural tile / plaster panel joints so rooms read with depth
  aCtx.strokeStyle = 'rgba(176, 182, 190, 0.45)';
  aCtx.lineWidth = 2;
  aCtx.strokeRect(1, 1, size - 2, size - 2);
  aCtx.beginPath();
  aCtx.moveTo(0, size * 0.5);
  aCtx.lineTo(size, size * 0.5);
  aCtx.moveTo(size * 0.5, 0);
  aCtx.lineTo(size * 0.5, size);
  aCtx.stroke();

  return {
    map: configureTexture(albedoC, true, maxAniso, 4, 4),
    bumpMap: configureTexture(bumpC, false, maxAniso, 4, 4),
  };
}

/**
 * Dark polished mahogany wood texture (Funeral casket).
 */
export function createMahoganyTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size);
  ctx.fillStyle = '#3c2115';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.045) * 14 + Math.cos(y * 0.13) * 6;
    const lum = Math.floor(42 + Math.sin(y * 0.18 + wave * 0.1) * 16);
    ctx.fillStyle = `rgba(${lum + 22}, ${Math.floor(lum * 0.56)}, ${Math.floor(lum * 0.35)}, 0.55)`;
    ctx.fillRect(0, y, size, 2);
  }

  return configureTexture(canvas, true, maxAniso, 2, 1);
}

/**
 * Clinical dossier + Polaroid texture with ZERO text or labels (Autopsy side table).
 */
export function createPolaroidDossierTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size);

  // Off-white clinical folder paper
  ctx.fillStyle = '#eaeae6';
  ctx.fillRect(0, 0, size, size);

  // Polaroid frame 1 (tilted slightly)
  ctx.save();
  ctx.translate(150, 175);
  ctx.rotate(-0.08);
  ctx.fillStyle = '#f8f8f6';
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 10;
  ctx.fillRect(-75, -90, 150, 180);
  ctx.shadowBlur = 0;

  // Polaroid inner photo (dark clinical silhouette in white tube, zero text)
  ctx.fillStyle = '#d8dce0';
  ctx.fillRect(-62, -77, 124, 124);
  ctx.fillStyle = '#252629';
  ctx.beginPath();
  ctx.arc(0, -32, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f2f2f0';
  ctx.fillRect(-16, -15, 32, 34);
  ctx.fillStyle = '#18181a';
  ctx.fillRect(-15, 19, 30, 26);
  // Masking tape strips
  ctx.fillStyle = 'rgba(215, 206, 178, 0.85)';
  ctx.fillRect(-52, -96, 36, 14);
  ctx.fillRect(18, -94, 34, 14);
  ctx.restore();

  // Polaroid frame 2
  ctx.save();
  ctx.translate(345, 290);
  ctx.rotate(0.11);
  ctx.fillStyle = '#f8f8f6';
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 10;
  ctx.fillRect(-75, -90, 150, 180);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#cfd3d8';
  ctx.fillRect(-62, -77, 124, 124);
  // Abstract head & white headphones silhouette
  ctx.fillStyle = '#222224';
  ctx.beginPath();
  ctx.arc(0, -20, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f4f4f2';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, -24, 24, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();
  ctx.fillStyle = 'rgba(215, 206, 178, 0.85)';
  ctx.fillRect(-20, -98, 42, 14);
  ctx.restore();

  // Subtle geometric chart lines (no numbers, no text)
  ctx.strokeStyle = 'rgba(90, 95, 100, 0.28)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(56, 360 + i * 16);
    ctx.lineTo(220, 360 + i * 16);
    ctx.stroke();
  }

  return configureTexture(canvas, true, maxAniso);
}

/**
 * Character material texture set (deep warm brown skin, white ribbed cotton tank,
 * matte black cargo fabric).
 */
export function createCharacterTextures(maxAniso: number): {
  skinMap: THREE.CanvasTexture;
  skinBump: THREE.CanvasTexture;
  shirtMap: THREE.CanvasTexture;
  shirtBump: THREE.CanvasTexture;
  cargoMap: THREE.CanvasTexture;
  cargoBump: THREE.CanvasTexture;
} {
  // Skin
  const [skinC, sCtx] = createCanvas(256);
  const [skinBC, sbCtx] = createCanvas(256);
  sCtx.fillStyle = '#5a3827';
  sCtx.fillRect(0, 0, 256, 256);
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 256, 256);
  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    sCtx.fillStyle = rand() > 0.5 ? 'rgba(98, 63, 44, 0.14)' : 'rgba(66, 39, 26, 0.14)';
    sCtx.fillRect(x, y, 2, 2);
    const b = Math.floor(116 + rand() * 24);
    sbCtx.fillStyle = `rgb(${b},${b},${b})`;
    sbCtx.fillRect(x, y, 2, 2);
  }

  // White cotton sleeveless shirt
  const [shirtC, shCtx] = createCanvas(256);
  const [shirtBC, shbCtx] = createCanvas(256);
  shCtx.fillStyle = '#ededef';
  shCtx.fillRect(0, 0, 256, 256);
  shbCtx.fillStyle = '#808080';
  shbCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 4) {
    shCtx.fillStyle = 'rgba(215, 218, 224, 0.25)';
    shCtx.fillRect(x, 0, 1, 256);
    shbCtx.fillStyle = '#929292';
    shbCtx.fillRect(x, 0, 2, 256);
  }

  // Black cargo twill
  const [cargoC, caCtx] = createCanvas(256);
  const [cargoBC, cabCtx] = createCanvas(256);
  caCtx.fillStyle = '#141517';
  caCtx.fillRect(0, 0, 256, 256);
  cabCtx.fillStyle = '#808080';
  cabCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    caCtx.fillStyle = rand() > 0.5 ? 'rgba(30,32,36,0.22)' : 'rgba(10,10,12,0.22)';
    caCtx.fillRect(x, y, 2, 2);
    const b = Math.floor(110 + rand() * 36);
    cabCtx.fillStyle = `rgb(${b},${b},${b})`;
    cabCtx.fillRect(x, y, 2, 2);
  }

  return {
    skinMap: configureTexture(skinC, true, maxAniso, 2, 2),
    skinBump: configureTexture(skinBC, false, maxAniso, 2, 2),
    shirtMap: configureTexture(shirtC, true, maxAniso, 3, 3),
    shirtBump: configureTexture(shirtBC, false, maxAniso, 3, 3),
    cargoMap: configureTexture(cargoC, true, maxAniso, 3, 3),
    cargoBump: configureTexture(cargoBC, false, maxAniso, 3, 3),
  };
}

/**
 * Soft radial contact shadow decal texture for grounding actors and furniture.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = createCanvas(size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.12)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dark aged oak plank texture (Gothic bedroom floorboards & Church pews).
 */
export function createDarkWoodPlankTextures(
  maxAniso: number,
  repeatX = 4,
  repeatY = 4,
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);

  aCtx.fillStyle = '#1f1813';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const planks = 8;
  const pw = size / planks;
  let s = 3141;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let p = 0; p < planks; p++) {
    const x0 = p * pw;
    const base = 24 + Math.floor(rand() * 14);
    aCtx.fillStyle = `rgb(${base + 12}, ${base + 4}, ${base - 2})`;
    aCtx.fillRect(x0, 0, pw, size);

    for (let y = 0; y < size; y += 2) {
      const grain = Math.sin(y * 0.08 + p * 2.1) * 5 + (rand() - 0.5) * 4;
      const gLum = Math.max(8, Math.min(54, Math.floor(base + grain)));
      aCtx.fillStyle = `rgba(${gLum + 10}, ${gLum + 2}, ${gLum - 3}, 0.45)`;
      aCtx.fillRect(x0 + 1, y, pw - 2, 2);

      const bVal = Math.floor(118 + grain * 2);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(x0 + 1, y, pw - 2, 2);
    }

    // Plank seam
    aCtx.fillStyle = '#090705';
    aCtx.fillRect(x0, 0, 2, size);
    bCtx.fillStyle = '#282828';
    bCtx.fillRect(x0, 0, 2, size);
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, repeatX, repeatY),
    bumpMap: configureTexture(bumpC, false, maxAniso, repeatX, repeatY),
  };
}

/**
 * Muted gothic stained glass lancet window texture (zero text).
 */
export function createStainedGlassTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size);
  ctx.fillStyle = '#14171c';
  ctx.fillRect(0, 0, size, size);

  const colors = ['#2b3b4c', '#4b302b', '#3b3d2b', '#222b38', '#463829'];
  const rows = 8;
  const cols = 4;
  const cw = size / cols;
  const ch = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = colors[(r * 3 + c) % colors.length];
      ctx.fillRect(c * cw + 4, r * ch + 4, cw - 8, ch - 8);
    }
  }

  // Lead came lines
  ctx.strokeStyle = '#070809';
  ctx.lineWidth = 5;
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

  return configureTexture(canvas, true, maxAniso, 1, 1);
}

/**
 * Shared 256x256 subtle surface micro-bump + wear roughness variation
 * so untextured architectural surfaces, trim, metal, and wood gain
 * realistic tactile patina with zero extra draw calls (Chromebook-safe).
 */
export function createSharedSurfaceMicroTextures(maxAniso: number): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [bCanvas, bCtx] = createCanvas(size);
  const [rCanvas, rCtx] = createCanvas(size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  let s = 88421;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Soft wear blotches in roughness (subtle sheen variation)
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 10 + rand() * 34;
    const g = rCtx.createRadialGradient(x, y, 0, x, y, rad);
    const tone = rand() > 0.5 ? 165 : 235;
    g.addColorStop(0, `rgba(${tone},${tone},${tone},0.22)`);
    g.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
    rCtx.fillStyle = g;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Fine plaster/concrete/metal grain
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bv = Math.floor(108 + rand() * 40);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  return {
    bumpMap: configureTexture(bCanvas, false, maxAniso, 3, 3),
    roughnessMap: configureTexture(rCanvas, false, maxAniso, 3, 3),
  };
}

// ============================================================================
// Shared Cached Environmental Textures (Chromebook-safe: generated once,
// never disposed by individual scene cleanups).
// ============================================================================

let _sharedContactShadow: THREE.CanvasTexture | null = null;
export function getSharedContactShadowTexture(): THREE.CanvasTexture {
  if (_sharedContactShadow) return _sharedContactShadow;
  _sharedContactShadow = createContactShadowTexture();
  return _sharedContactShadow;
}

let _sharedSoftGlow: THREE.CanvasTexture | null = null;
export function getSharedSoftGlowTexture(): THREE.CanvasTexture {
  if (_sharedSoftGlow) return _sharedSoftGlow;
  const size = 128;
  const [canvas, ctx] = createCanvas(size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.45)');
  grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.12)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _sharedSoftGlow = tex;
  return tex;
}

let _sharedCornerGrime: THREE.CanvasTexture | null = null;
export function getSharedCornerGrimeTexture(): THREE.CanvasTexture {
  if (_sharedCornerGrime) return _sharedCornerGrime;
  const size = 128;
  const [canvas, ctx] = createCanvas(size);
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  g.addColorStop(0.35, 'rgba(0, 0, 0, 0.24)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  _sharedCornerGrime = tex;
  return tex;
}

let _sharedBrushedMetal: { roughnessMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;
export function getSharedBrushedMetalTextures(maxAniso: number): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedBrushedMetal) return _sharedBrushedMetal;
  const size = 256;
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  rCtx.fillStyle = '#929292';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  let s = 5151;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let y = 0; y < size; y++) {
    const tone = Math.floor(110 + rand() * 75);
    rCtx.fillStyle = `rgb(${tone},${tone},${tone})`;
    rCtx.fillRect(0, y, size, 1);
    const bt = Math.floor(114 + rand() * 28);
    bCtx.fillStyle = `rgb(${bt},${bt},${bt})`;
    bCtx.fillRect(0, y, size, 1);
  }
  _sharedBrushedMetal = {
    roughnessMap: configureTexture(rC, false, maxAniso, 2, 2),
    bumpMap: configureTexture(bC, false, maxAniso, 2, 2),
  };
  return _sharedBrushedMetal;
}

let _sharedScuffedTile: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedScuffedTileTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedScuffedTile) return _sharedScuffedTile;
  const size = 512;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  aCtx.fillStyle = '#d4d8dc';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#848484';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#848484';
  bCtx.fillRect(0, 0, size, size);

  let s = 19283;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  // Subtle tile-to-tile tonal variance
  const step = 128;
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const lum = Math.floor(206 + (rand() - 0.5) * 14);
      aCtx.fillStyle = `rgb(${lum},${lum + 2},${lum + 4})`;
      aCtx.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);
      const rough = Math.floor(112 + rand() * 38);
      rCtx.fillStyle = `rgb(${rough},${rough},${rough})`;
      rCtx.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);
    }
  }
  // Fine terrazzo aggregate & shoe scuffs
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(155 + rand() * 75);
    aCtx.fillStyle = `rgba(${v},${v},${v},0.28)`;
    aCtx.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 10 + rand() * 28;
    const ang = rand() * Math.PI;
    aCtx.strokeStyle = 'rgba(70, 74, 80, 0.14)';
    aCtx.lineWidth = 1.5 + rand() * 1.5;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    aCtx.stroke();
    rCtx.strokeStyle = 'rgba(220, 220, 220, 0.32)';
    rCtx.lineWidth = 2;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    rCtx.stroke();
  }
  // Grout seams
  aCtx.strokeStyle = 'rgba(110, 114, 120, 0.55)';
  aCtx.lineWidth = 3;
  rCtx.strokeStyle = '#ececec';
  rCtx.lineWidth = 4;
  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 4;
  for (let g = 0; g <= size; g += step) {
    for (const c of [aCtx, rCtx, bCtx]) {
      c.beginPath();
      c.moveTo(g, 0);
      c.lineTo(g, size);
      c.moveTo(0, g);
      c.lineTo(size, g);
      c.stroke();
    }
  }
  _sharedScuffedTile = {
    map: configureTexture(aC, true, maxAniso, 4, 4),
    roughnessMap: configureTexture(rC, false, maxAniso, 4, 4),
    bumpMap: configureTexture(bC, false, maxAniso, 4, 4),
  };
  return _sharedScuffedTile;
}

let _sharedMasonryStone: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedMasonryStoneTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedMasonryStone) return _sharedMasonryStone;
  const size = 512;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  aCtx.fillStyle = '#5c5956';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#8a8a8a';
  bCtx.fillRect(0, 0, size, size);

  let s = 77312;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = 4;
    const colW = size / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const lum = Math.floor(78 + rand() * 34);
      aCtx.fillStyle = `rgb(${lum + 4},${lum + 2},${lum - 2})`;
      aCtx.fillRect(x + 3, y + 3, colW - 6, rowH - 6);
      const bv = Math.floor(132 + rand() * 32);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x + 3, y + 3, colW - 6, rowH - 6);
      const rv = Math.floor(175 + rand() * 55);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x + 3, y + 3, colW - 6, rowH - 6);
    }
  }
  // Mineral pitting & damp streaks
  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const dark = rand() > 0.5;
    aCtx.fillStyle = dark ? 'rgba(20,18,16,0.18)' : 'rgba(155,150,142,0.12)';
    aCtx.fillRect(x, y, 2, 2);
    const bv = Math.floor(90 + rand() * 75);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  _sharedMasonryStone = {
    map: configureTexture(aC, true, maxAniso, 3, 2),
    roughnessMap: configureTexture(rC, false, maxAniso, 3, 2),
    bumpMap: configureTexture(bC, false, maxAniso, 3, 2),
  };
  return _sharedMasonryStone;
}

let _sharedCarpet: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedCarpetTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedCarpet) return _sharedCarpet;
  const size = 256;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  aCtx.fillStyle = '#b4b4ba';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dedede';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  let s = 33991;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const lum = Math.floor(150 + rand() * 52);
    aCtx.fillStyle = `rgb(${lum},${lum},${lum + 4})`;
    aCtx.fillRect(x, y, 2, 2);
    const bv = Math.floor(105 + rand() * 48);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  _sharedCarpet = {
    map: configureTexture(aC, true, maxAniso, 6, 6),
    roughnessMap: configureTexture(rC, false, maxAniso, 6, 6),
    bumpMap: configureTexture(bC, false, maxAniso, 6, 6),
  };
  return _sharedCarpet;
}

let _sharedGreenCorduroy: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedGreenCorduroyTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedGreenCorduroy) return _sharedGreenCorduroy;
  const size = 256;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  let s = 44291;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const waleW = 8;
  for (let x = 0; x < size; x += waleW) {
    for (let dx = 0; dx < waleW; dx++) {
      const arch = Math.sin((dx / (waleW - 1)) * Math.PI);
      const r = Math.round(14 + arch * 26);
      const g = Math.round(52 + arch * 78);
      const b = Math.round(34 + arch * 44);
      aCtx.fillStyle = `rgb(${r},${g},${b})`;
      aCtx.fillRect(x + dx, 0, 1, size);

      const bv = Math.round(54 + arch * 186);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x + dx, 0, 1, size);

      const rv = Math.round(235 - arch * 82);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x + dx, 0, 1, size);
    }
  }
  for (let y = 0; y < size; y += 3) {
    aCtx.fillStyle = `rgba(10, 28, 18, ${0.07 + rand() * 0.08})`;
    aCtx.fillRect(0, y, size, 1);
    bCtx.fillStyle = 'rgba(20, 20, 20, 0.14)';
    bCtx.fillRect(0, y, size, 1);
  }
  _sharedGreenCorduroy = {
    map: configureTexture(aC, true, maxAniso, 3, 3),
    roughnessMap: configureTexture(rC, false, maxAniso, 3, 3),
    bumpMap: configureTexture(bC, false, maxAniso, 3, 3),
  };
  return _sharedGreenCorduroy;
}

let _sharedPurpleVelvet: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedPurpleVelvetTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedPurpleVelvet) return _sharedPurpleVelvet;
  const size = 256;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  aCtx.fillStyle = '#480810';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c4c4c4';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  let s = 91823;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 42; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 28 + rand() * 64;
    const g = aCtx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    g.addColorStop(0, rand() > 0.45 ? 'rgba(138, 18, 28, 0.28)' : 'rgba(28, 4, 8, 0.34)');
    g.addColorStop(1, 'rgba(72, 8, 16, 0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    aCtx.fill();
  }
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bv = Math.floor(96 + rand() * 64);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  _sharedPurpleVelvet = {
    map: configureTexture(aC, true, maxAniso, 3, 3),
    roughnessMap: configureTexture(rC, false, maxAniso, 3, 3),
    bumpMap: configureTexture(bC, false, maxAniso, 3, 3),
  };
  return _sharedPurpleVelvet;
}

let _sharedNavyLeather: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedNavyLeatherTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedNavyLeather) return _sharedNavyLeather;
  const size = 256;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  aCtx.fillStyle = '#0e1b40';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#787878';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#7a7a7a';
  bCtx.fillRect(0, 0, size, size);
  let s = 71103;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 1.4 + rand() * 2.4;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(26, 46, 108, 0.36)' : 'rgba(6, 12, 32, 0.36)';
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();
    const bv = Math.floor(110 + rand() * 52);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.beginPath();
    bCtx.arc(x, y, rad, 0, Math.PI * 2);
    bCtx.fill();
  }
  _sharedNavyLeather = {
    map: configureTexture(aC, true, maxAniso, 3, 3),
    roughnessMap: configureTexture(rC, false, maxAniso, 3, 3),
    bumpMap: configureTexture(bC, false, maxAniso, 3, 3),
  };
  return _sharedNavyLeather;
}

let _sharedIridescentOil: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedIridescentOilFloorTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedIridescentOil) return _sharedIridescentOil;
  const size = 512;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);

  // Dark obsidian wet base with subtle nocturnal oil-slick swirls (blood crimson / sodium amber / cyan-steel)
  aCtx.fillStyle = '#090b0f';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#242424';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  let s = 61907;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const spectral = [
    'rgba(170, 18, 28, 0.22)',
    'rgba(96, 118, 146, 0.22)',
    'rgba(220, 168, 56, 0.16)',
    'rgba(48, 196, 210, 0.16)',
    'rgba(20, 32, 58, 0.26)',
  ];
  for (let i = 0; i < 34; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 48 + rand() * 140;
    const g = aCtx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
    g.addColorStop(0, spectral[i % spectral.length]);
    g.addColorStop(0.55, spectral[(i + 2) % spectral.length]);
    g.addColorStop(1, 'rgba(9, 11, 15, 0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    aCtx.fill();

    const rg = rCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    rg.addColorStop(0, '#0e0e0e');
    rg.addColorStop(1, 'rgba(36,36,36,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
  // Wet black tile grid seams
  const step = 128;
  aCtx.strokeStyle = 'rgba(2, 4, 10, 0.9)';
  aCtx.lineWidth = 3;
  bCtx.strokeStyle = '#2c2c2c';
  bCtx.lineWidth = 4;
  rCtx.strokeStyle = '#686868';
  rCtx.lineWidth = 3;
  for (let g = 0; g <= size; g += step) {
    for (const c of [aCtx, bCtx, rCtx]) {
      c.beginPath();
      c.moveTo(g, 0);
      c.lineTo(g, size);
      c.moveTo(0, g);
      c.lineTo(size, g);
      c.stroke();
    }
  }
  _sharedIridescentOil = {
    map: configureTexture(aC, true, maxAniso, 4, 4),
    roughnessMap: configureTexture(rC, false, maxAniso, 4, 4),
    bumpMap: configureTexture(bC, false, maxAniso, 4, 4),
  };
  return _sharedIridescentOil;
}

let _sharedBrushedGold: {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;
export function getSharedBrushedGoldTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  if (_sharedBrushedGold) return _sharedBrushedGold;
  const size = 256;
  const [aC, aCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  aCtx.fillStyle = '#d6a444';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#525252';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  let s = 31991;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let y = 0; y < size; y++) {
    const shade = 186 + Math.floor(rand() * 52);
    aCtx.fillStyle = `rgb(${shade},${Math.round(shade * 0.77)},${Math.round(shade * 0.32)})`;
    aCtx.fillRect(0, y, size, 1);
    const rv = 64 + Math.floor(rand() * 48);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, size, 1);
    const bv = 114 + Math.floor(rand() * 28);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, size, 1);
  }
  _sharedBrushedGold = {
    map: configureTexture(aC, true, maxAniso, 2, 2),
    roughnessMap: configureTexture(rC, false, maxAniso, 2, 2),
    bumpMap: configureTexture(bC, false, maxAniso, 2, 2),
  };
  return _sharedBrushedGold;
}

export function createEyelidSkinTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [aC, aCtx] = createCanvas(size);
  const [bC, bCtx] = createCanvas(size);
  const [rC, rCtx] = createCanvas(size);

  // Warm realistic eyelid flesh gradient (darker near crease & lash margin, slightly warmer vascular tone)
  const g = aCtx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0.0, '#966654');
  g.addColorStop(0.28, '#b6836f');
  g.addColorStop(0.54, '#c7937d');
  g.addColorStop(0.82, '#aa7562');
  g.addColorStop(1.0, '#805144');
  aCtx.fillStyle = g;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b8b8b8';
  rCtx.fillRect(0, 0, size, size);

  let s = 88193;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  // Fine skin pores & mottled melanin variation
  for (let i = 0; i < 4800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 0.7 + rand() * 1.4;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(130, 78, 66, 0.14)' : 'rgba(222, 174, 152, 0.14)';
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    const bv = Math.floor(110 + rand() * 38);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  // Subtle eyelid horizontal tarsal creases
  for (const cy of [size * 0.34, size * 0.62, size * 0.76]) {
    aCtx.strokeStyle = 'rgba(84, 48, 38, 0.32)';
    aCtx.lineWidth = 2.4;
    aCtx.beginPath();
    aCtx.moveTo(0, cy);
    aCtx.bezierCurveTo(size * 0.33, cy + 5, size * 0.66, cy - 4, size, cy + 2);
    aCtx.stroke();

    bCtx.strokeStyle = 'rgba(42, 42, 42, 0.55)';
    bCtx.lineWidth = 3;
    bCtx.beginPath();
    bCtx.moveTo(0, cy);
    bCtx.bezierCurveTo(size * 0.33, cy + 5, size * 0.66, cy - 4, size, cy + 2);
    bCtx.stroke();
  }
  // Faint delicate eyelid capillaries
  for (let i = 0; i < 16; i++) {
    let x = rand() * size;
    let y = rand() * size;
    aCtx.strokeStyle = 'rgba(166, 72, 78, 0.16)';
    aCtx.lineWidth = 0.8;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    for (let step = 0; step < 4; step++) {
      x += (rand() - 0.5) * 18;
      y += (rand() - 0.5) * 10;
      aCtx.lineTo(x, y);
    }
    aCtx.stroke();
  }

  return {
    map: configureTexture(aC, true, maxAniso, 1, 1),
    bumpMap: configureTexture(bC, false, maxAniso, 1, 1),
    roughnessMap: configureTexture(rC, false, maxAniso, 1, 1),
  };
}




