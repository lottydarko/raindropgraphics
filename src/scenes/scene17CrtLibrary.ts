import * as THREE from 'three';

export type CrtPlateCategory =
  | 'childhood'
  | 'columbine'
  | 'monarch'
  | 'clinical'
  | 'towers'
  | 'propaganda'
  | 'calamity'
  | 'rooms'
  | 'hiphopwitch';

export interface CrtPlate {
  id: string;
  category: CrtPlateCategory;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
}

const PW = 320;
const PH = 240;

function makePlate(
  id: string,
  category: CrtPlateCategory,
  draw: (c: CanvasRenderingContext2D, w: number, h: number) => void,
  seedOffset = 0,
): CrtPlate {
  const cv = document.createElement('canvas');
  cv.width = PW;
  cv.height = PH;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, PW, PH);
  draw(ctx, PW, PH);

  // Apply clinical B&W 16mm grain + crushed blacks / blown whites + CRT corner falloff
  applyClinicalMonochromePass(ctx, PW, PH, seedOffset);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { id, category, canvas: cv, texture: tex };
}

function applyClinicalMonochromePass(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seedOffset: number,
): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let seed = 9187 + seedOffset * 131;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const grain = ((seed & 255) / 255 - 0.5) * 26;
    // High contrast S-curve: crushed blacks, blown clinical whites
    let v = (lum - 128) * 1.42 + 128 + grain;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);

  // Subtle CRT scanlines + radial edge falloff
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.24, w * 0.5, h * 0.5, w * 0.66);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function drawButterflyMono(c: CanvasRenderingContext2D, cx: number, cy: number, s: number, invert = false): void {
  const dark = invert ? '#f4f4f4' : '#08080a';
  const light = invert ? '#121216' : '#efefef';
  for (const m of [-1, 1]) {
    c.save();
    c.translate(cx, cy);
    c.scale(m, 1);
    c.fillStyle = dark;
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(0.25 * s, -0.58 * s, 0.78 * s, -1.02 * s, 1.05 * s, -0.82 * s);
    c.bezierCurveTo(1.12 * s, -0.52 * s, 0.9 * s, -0.15 * s, 0.52 * s, -0.02 * s);
    c.bezierCurveTo(0.84 * s, 0.14 * s, 0.96 * s, 0.72 * s, 0.66 * s, 0.96 * s);
    c.bezierCurveTo(0.32 * s, 0.94 * s, 0.1 * s, 0.75 * s, 0, 0.1 * s);
    c.closePath();
    c.fill();

    c.fillStyle = light;
    for (const [x, y, rx, ry, rot] of [
      [0.48, -0.44, 0.28, 0.15, -0.65],
      [0.72, -0.54, 0.2, 0.11, -0.45],
      [0.44, 0.4, 0.24, 0.14, 0.55],
      [0.62, 0.64, 0.18, 0.1, 0.72],
    ] as const) {
      c.beginPath();
      c.ellipse(x * s, y * s, rx * s, ry * s, rot, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
  c.fillStyle = dark;
  c.beginPath();
  c.ellipse(cx, cy + s * 0.1, s * 0.08, s * 0.5, 0, 0, Math.PI * 2);
  c.fill();
}

export function buildClinicalCrtPlates(): CrtPlate[] {
  const plates: CrtPlate[] = [];
  let idx = 0;
  const add = (id: string, cat: CrtPlateCategory, fn: (c: CanvasRenderingContext2D, w: number, h: number) => void) => {
    plates.push(makePlate(id, cat, fn, idx++));
  };

  // ---------------- CHILDHOOD & INNOCENCE ----------------
  add('child_door', 'childhood', (c, w, h) => {
    c.fillStyle = '#070709'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8e8ec';
    c.beginPath(); c.moveTo(132, 22); c.lineTo(154, 22); c.lineTo(154, 198); c.lineTo(132, 198); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath(); c.moveTo(132, 198); c.lineTo(154, 198); c.lineTo(255, h); c.lineTo(80, h); c.fill();
  });

  add('child_desk', 'childhood', (c, w, h) => {
    c.fillStyle = '#dcdce0'; c.fillRect(0, 0, w, h * 0.62);
    c.fillStyle = '#19191d'; c.fillRect(0, h * 0.62, w, h * 0.38);
    // Row of stark school desks
    for (let i = 0; i < 3; i++) {
      const s = 0.65 + i * 0.25;
      const x = 68 + i * 74, y = 118 + i * 18;
      c.fillStyle = '#111114'; c.fillRect(x, y, 76 * s, 8 * s);
      c.strokeStyle = '#ececf0'; c.lineWidth = 3;
      c.strokeRect(x + 8, y + 8 * s, 58 * s, 44 * s);
      c.fillStyle = '#0a0a0c'; c.fillRect(x + 22, y - 24 * s, 32 * s, 22 * s);
    }
  });

  add('child_crt', 'childhood', (c, w, h) => {
    c.fillStyle = '#050507'; c.fillRect(0, 0, w, h);
    const g = c.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.45, 150);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#55555a'); g.addColorStop(1, '#050507');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#16161a'; c.fillRect(92, 46, 136, 114);
    c.fillStyle = '#f8f8fc'; c.fillRect(106, 58, 108, 82);
    c.fillStyle = '#0e0e12'; c.fillRect(62, 166, 196, 22);
  });

  add('child_swings', 'childhood', (c, w, h) => {
    c.fillStyle = '#101014'; c.fillRect(0, 0, w, h);
    const g = c.createRadialGradient(w * 0.72, 34, 4, w * 0.72, 34, 180);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, 'rgba(200,200,210,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e0e0e6'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(46, 210); c.lineTo(84, 52); c.lineTo(246, 52); c.lineTo(284, 210); c.stroke();
    c.lineWidth = 2;
    for (const sx of [126, 200]) {
      c.beginPath(); c.moveTo(sx - 12, 52); c.lineTo(sx - 12, 162); c.moveTo(sx + 12, 52); c.lineTo(sx + 12, 162); c.stroke();
      c.fillStyle = '#f0f0f5'; c.fillRect(sx - 16, 162, 32, 5);
    }
  });

  // ---------------- COLUMBINE CLINICAL B&W ----------------
  add('col_exterior', 'columbine', (c, w, h) => {
    c.fillStyle = '#ececf0'; c.fillRect(0, 0, w, h * 0.56);
    c.fillStyle = '#242428'; c.fillRect(24, 96, w - 48, 80);
    c.fillStyle = '#08080a';
    for (let i = 0; i < 8; i++) c.fillRect(42 + i * 32, 112, 18, 22);
    c.fillStyle = '#18181c'; c.fillRect(0, 176, w, h - 176);
    c.strokeStyle = '#0b0b0e'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(64, 18); c.lineTo(64, 176); c.stroke();
  });

  add('col_hallway_cctv', 'columbine', (c, w, h) => {
    c.fillStyle = '#1e1e22'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e2e2e8';
    c.beginPath(); c.moveTo(132, 86); c.lineTo(188, 86); c.lineTo(w, h); c.lineTo(0, h); c.fill();
    c.strokeStyle = '#0c0c0f'; c.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const xl = 132 - t * 132, xr = 188 + t * 132, yt = 86 - t * 86, yb = 148 + t * 92;
      c.strokeRect(xl, yt, 18, yb - yt);
      c.strokeRect(xr - 18, yt, 18, yb - yt);
    }
    // Grainy CCTV timestamp bars (no words)
    c.fillStyle = '#ffffff'; c.fillRect(16, 14, 72, 10); c.fillRect(w - 78, h - 22, 62, 10);
  });

  add('col_cafeteria', 'columbine', (c, w, h) => {
    c.fillStyle = '#d8d8de'; c.fillRect(0, 0, w, h * 0.45);
    c.fillStyle = '#141418'; c.fillRect(0, h * 0.45, w, h * 0.55);
    for (let r = 0; r < 3; r++) {
      const y = 122 + r * 36;
      c.fillStyle = '#ececf2'; c.fillRect(36 + r * 14, y, 248 - r * 28, 12);
      c.fillStyle = '#070709';
      for (let s = 0; s < 5; s++) {
        c.beginPath(); c.arc(60 + s * 48, y + 16, 6, 0, Math.PI * 2); c.fill();
      }
    }
  });

  add('col_hands_up', 'columbine', (c, w, h) => {
    c.fillStyle = '#e8e8ee'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1c1c20'; c.fillRect(0, 174, w, h - 174);
    for (let i = 0; i < 6; i++) {
      const x = 44 + i * 44, y = 128 + (i % 2) * 8;
      c.fillStyle = '#09090b';
      c.beginPath(); c.arc(x, y, 9, 0, Math.PI * 2); c.fill();
      c.fillRect(x - 8, y + 10, 16, 44);
      c.strokeStyle = '#09090b'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(x - 6, y + 12); c.lineTo(x - 16, y - 16); c.moveTo(x + 6, y + 12); c.lineTo(x + 14, y - 16); c.stroke();
    }
  });

  add('col_helicopter', 'columbine', (c, w, h) => {
    c.fillStyle = '#060608'; c.fillRect(0, 0, w, h);
    const beam = c.createLinearGradient(184, 62, 72, h);
    beam.addColorStop(0, 'rgba(255,255,255,0.95)');
    beam.addColorStop(1, 'rgba(255,255,255,0.08)');
    c.fillStyle = beam;
    c.beginPath(); c.moveTo(182, 62); c.lineTo(28, h); c.lineTo(148, h); c.closePath(); c.fill();
    c.fillStyle = '#e8e8ec';
    c.beginPath(); c.ellipse(196, 52, 26, 10, -0.1, 0, Math.PI * 2); c.fill();
    c.fillRect(142, 42, 108, 3);
    c.fillRect(218, 49, 44, 5);
  });

  add('col_candles', 'columbine', (c, w, h) => {
    c.fillStyle = '#040406'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const x = 44 + i * 28, y = 134 + (i % 3) * 14;
      const g = c.createRadialGradient(x, y - 16, 2, x, y - 16, 36);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, 'rgba(240,240,245,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x - 40, y - 54, 80, 80);
      c.fillStyle = '#f2f2f6'; c.fillRect(x - 5, y, 10, 62);
      c.beginPath(); c.ellipse(x, y - 12, 4, 10, 0, 0, Math.PI * 2); c.fill();
    }
  });

  // ---------------- MONARCH & CLINICAL MOTIFS ----------------
  add('bio_caterpillar', 'monarch', (c, w, h) => {
    c.fillStyle = '#ecece8'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#121216'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(20, 168); c.bezierCurveTo(100, 148, 220, 168, w - 20, 134); c.stroke();
    for (let i = 0; i < 11; i++) {
      const x = 68 + i * 17, y = 148 - Math.sin(i * 0.55) * 28;
      c.fillStyle = i % 2 ? '#ffffff' : '#0b0b0e';
      c.beginPath(); c.ellipse(x, y, 12, 15, 0.2, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#0b0b0e'; c.lineWidth = 2; c.stroke();
    }
  });

  add('bio_chrysalis', 'monarch', (c, w, h) => {
    c.fillStyle = '#0b0b0e'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e0e0e6'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(w / 2, 14); c.lineTo(w / 2, 58); c.stroke();
    const g = c.createLinearGradient(w / 2 - 42, 0, w / 2 + 42, 0);
    g.addColorStop(0, '#1d1d22'); g.addColorStop(0.5, '#f2f2f6'); g.addColorStop(1, '#1d1d22');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(w / 2, 56);
    c.bezierCurveTo(w / 2 + 48, 86, w / 2 + 38, 174, w / 2, 212);
    c.bezierCurveTo(w / 2 - 38, 174, w / 2 - 48, 86, w / 2, 56);
    c.fill();
  });

  add('bio_pinned', 'monarch', (c, w, h) => {
    c.fillStyle = '#f4f4f6'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 1;
    for (let x = 32; x < w; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 32; y < h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    drawButterflyMono(c, w / 2, h / 2 + 6, 86, false);
    c.strokeStyle = '#000'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(w / 2, 34); c.lineTo(w / 2, 124); c.stroke();
  });

  add('bio_microscope', 'monarch', (c, w, h) => {
    c.fillStyle = '#060608'; c.fillRect(0, 0, w, h);
    c.save();
    c.beginPath(); c.arc(w / 2, h / 2, 96, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#e8e8ee'; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 14; r++) {
      for (let col = 0; col < 18; col++) {
        c.fillStyle = (r + col) % 2 ? '#121216' : '#dcdce2';
        c.beginPath(); c.ellipse(36 + col * 15, 22 + r * 16 + (col % 2) * 6, 8, 11, 0, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
    c.strokeStyle = '#ffffff'; c.lineWidth = 3;
    c.beginPath(); c.arc(w / 2, h / 2, 96, 0, Math.PI * 2); c.stroke();
  });

  add('eye_open', 'clinical', (c, w, h) => {
    c.fillStyle = '#0a0a0c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f2f2f6';
    c.beginPath(); c.moveTo(26, h / 2);
    c.bezierCurveTo(96, 42, 224, 42, 294, h / 2);
    c.bezierCurveTo(224, 198, 96, 198, 26, h / 2);
    c.fill();
    c.fillStyle = '#202026'; c.beginPath(); c.arc(w / 2, h / 2, 54, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#040406'; c.beginPath(); c.arc(w / 2, h / 2, 24, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(w / 2 - 16, h / 2 - 18, 7, 0, Math.PI * 2); c.fill();
  });

  add('eye_closed', 'clinical', (c, w, h) => {
    c.fillStyle = '#18181c'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#f2f2f6'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(36, h / 2 - 8);
    c.bezierCurveTo(104, h / 2 + 44, 216, h / 2 + 44, 284, h / 2 - 8);
    c.stroke();
  });

  add('xray_teeth', 'clinical', (c, w, h) => {
    c.fillStyle = '#070709'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ececf2';
    for (let row = 0; row < 2; row++) {
      const y = row === 0 ? 74 : 132;
      for (let i = -5; i <= 5; i++) {
        const tw = 19 - Math.abs(i) * 1.1;
        c.beginPath();
        c.roundRect(w / 2 + i * 21 - tw / 2, y, tw, row === 0 ? 34 : 36, 5);
        c.fill();
      }
    }
  });

  add('xray_spine', 'clinical', (c, w, h) => {
    c.fillStyle = '#050507'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 11; i++) {
      const y = 16 + i * 20;
      c.fillStyle = '#e8e8ee'; c.beginPath(); c.roundRect(w / 2 - 24, y, 48, 13, 4); c.fill();
      c.fillStyle = '#a8a8b2'; c.fillRect(w / 2 - 44, y + 4, 88, 4);
    }
  });

  add('mri_brain', 'clinical', (c, w, h) => {
    c.fillStyle = '#040406'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#ffffff'; c.lineWidth = 5;
    c.beginPath(); c.ellipse(w / 2, h / 2, 74, 92, 0, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#b4b4bc';
    c.beginPath(); c.ellipse(w / 2, h / 2, 62, 78, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#18181d';
    for (let i = 0; i < 8; i++) {
      c.beginPath(); c.ellipse(w / 2 + (i % 2 ? 18 : -18), 72 + i * 14, 24, 5, i * 0.25, 0, Math.PI * 2); c.fill();
    }
  });

  add('checker_bw', 'monarch', (c, w, h) => {
    c.fillStyle = '#101014'; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) {
      const y0 = 76 + Math.pow(r / 8, 1.65) * 164;
      const y1 = 76 + Math.pow((r + 1) / 8, 1.65) * 164;
      for (let col = -6; col < 6; col++) {
        const sp = (yy: number) => 22 + ((yy - 76) / 164) * 130;
        c.fillStyle = (r + col) % 2 ? '#f4f4f6' : '#0c0c0e';
        c.beginPath();
        c.moveTo(w / 2 + col * sp(y0) / 3, y0);
        c.lineTo(w / 2 + (col + 1) * sp(y0) / 3, y0);
        c.lineTo(w / 2 + (col + 1) * sp(y1) / 3, y1);
        c.lineTo(w / 2 + col * sp(y1) / 3, y1);
        c.fill();
      }
    }
    drawButterflyMono(c, w / 2, 58, 38, true);
  });

  add('mirror_bw', 'monarch', (c, w, h) => {
    c.fillStyle = '#18181d'; c.fillRect(0, 0, w / 2, h);
    c.fillStyle = '#dcdce4'; c.fillRect(w / 2, 0, w / 2, h);
    const prof = (m: number, col: string) => {
      c.save(); c.translate(w / 2, h / 2); c.scale(m, 1);
      c.fillStyle = col;
      c.beginPath(); c.arc(-52, -32, 34, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(-52, 68, 48, 66, 0, Math.PI, 0); c.fill();
      c.restore();
    };
    prof(1, '#f4f4f8'); prof(-1, '#0c0c10');
    c.strokeStyle = '#888'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.stroke();
  });

  add('cage_key_bw', 'monarch', (c, w, h) => {
    c.fillStyle = '#0e0e12'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#ececf2'; c.lineWidth = 4;
    for (let i = -4; i <= 4; i++) {
      c.beginPath(); c.moveTo(w / 2 + i * 16, 44); c.lineTo(w / 2 + i * 16, 196); c.stroke();
    }
    c.strokeRect(w / 2 - 72, 44, 144, 152);
    // Key sitting INSIDE empty cage
    c.beginPath(); c.arc(w / 2 - 14, 156, 14, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.moveTo(w / 2, 156); c.lineTo(w / 2 + 44, 156); c.lineTo(w / 2 + 44, 170); c.stroke();
  });

  add('crown_bw', 'monarch', (c, w, h) => {
    c.fillStyle = '#08080a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f2f2f6';
    c.beginPath();
    c.moveTo(64, 184); c.lineTo(52, 74); c.lineTo(106, 120); c.lineTo(160, 48);
    c.lineTo(214, 120); c.lineTo(268, 74); c.lineTo(256, 184); c.closePath(); c.fill();
  });

  add('empty_chair_bw', 'clinical', (c, w, h) => {
    c.fillStyle = '#dcdce2'; c.fillRect(0, 0, w, h * 0.65);
    c.fillStyle = '#24242a'; c.fillRect(0, h * 0.65, w, h * 0.35);
    c.fillStyle = '#0b0b0e';
    c.fillRect(114, 48, 92, 84);
    c.fillRect(108, 132, 104, 18);
    c.fillRect(114, 150, 12, 54);
    c.fillRect(194, 150, 12, 54);
  });

  add('clock_hourglass', 'clinical', (c, w, h) => {
    c.fillStyle = '#070709'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#f2f2f6'; c.lineWidth = 4;
    c.beginPath(); c.arc(98, h / 2, 56, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.moveTo(98, h / 2); c.lineTo(98, h / 2 - 38); c.moveTo(98, h / 2); c.lineTo(126, h / 2 + 16); c.stroke();
    // Hourglass
    c.beginPath(); c.moveTo(192, 58); c.lineTo(266, 58); c.lineTo(229, h / 2); c.lineTo(266, 182); c.lineTo(192, 182); c.lineTo(229, h / 2); c.closePath(); c.stroke();
  });

  add('spiral_stairs', 'clinical', (c, w, h) => {
    c.fillStyle = '#08080a'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 22; i++) {
      const a = i * 0.45, r = 20 + i * 4.2;
      c.fillStyle = i % 2 ? '#e6e6ec' : '#55555d';
      c.save(); c.translate(w / 2, h / 2); c.rotate(a);
      c.fillRect(r * 0.2, -6, r, 12);
      c.restore();
    }
  });

  add('locked_door', 'clinical', (c, w, h) => {
    c.fillStyle = '#1c1c22'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#dcdce2'; c.fillRect(98, 22, 124, 198);
    c.strokeStyle = '#0c0c0f'; c.lineWidth = 4; c.strokeRect(98, 22, 124, 198);
    c.fillStyle = '#0c0c0f'; c.fillRect(134, 52, 52, 22);
    c.beginPath(); c.arc(204, 122, 7, 0, Math.PI * 2); c.fill();
  });

  add('hospital_hallway', 'clinical', (c, w, h) => {
    c.fillStyle = '#0b0b0e'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8e8ee';
    c.beginPath(); c.moveTo(142, 92); c.lineTo(178, 92); c.lineTo(w, h); c.lineTo(0, h); c.fill();
    c.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      const y = 24 + i * 16, ww = 84 - i * 14;
      c.fillRect(w / 2 - ww / 2, y, ww, 4);
    }
  });

  add('hospital_restraints', 'clinical', (c, w, h) => {
    c.fillStyle = '#e4e4ea'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#18181c'; c.fillRect(46, 98, 228, 38);
    c.fillStyle = '#050507';
    for (const sx of [78, 134, 186, 240]) c.fillRect(sx, 86, 14, 62);
  });

  add('syringe_bw', 'clinical', (c, w, h) => {
    c.fillStyle = '#08080a'; c.fillRect(0, 0, w, h);
    c.save(); c.translate(w / 2, h / 2); c.rotate(-0.45);
    c.strokeStyle = '#f2f2f6'; c.lineWidth = 4;
    c.strokeRect(-72, -16, 114, 32);
    c.fillStyle = '#d4d4dc'; c.fillRect(-108, -4, 36, 8);
    c.beginPath(); c.moveTo(42, 0); c.lineTo(122, 0); c.stroke();
    c.restore();
  });

  add('dossier_fingerprint', 'clinical', (c, w, h) => {
    c.fillStyle = '#eaeae4'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#0b0b0e'; c.lineWidth = 2.4;
    for (let r = 8; r < 68; r += 7) {
      c.beginPath(); c.ellipse(w / 2, h / 2, r * 0.72, r, 0.15, 0.2, Math.PI * 1.85); c.stroke();
    }
  });

  // ---------------- 9/11 & TOWERS SEQUENCE ----------------
  add('towers_standing', 'towers', (c, w, h) => {
    c.fillStyle = '#e2e2e8'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0c0c10';
    c.fillRect(112, 34, 36, 178);
    c.fillRect(170, 34, 36, 178);
    c.fillRect(128, 12, 3, 22);
    c.fillRect(0, 198, w, 42);
  });

  add('towers_plane', 'towers', (c, w, h) => {
    c.fillStyle = '#dcdce2'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0c0c10';
    c.fillRect(112, 34, 36, 178);
    c.fillRect(170, 34, 36, 178);
    // Approaching silhouette
    c.save(); c.translate(64, 72); c.rotate(0.18);
    c.fillRect(-20, -3, 38, 6);
    c.fillRect(-4, -16, 8, 32);
    c.restore();
  });

  add('towers_impact', 'towers', (c, w, h) => {
    c.fillStyle = '#18181c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#08080a';
    c.fillRect(112, 34, 36, 178);
    c.fillRect(170, 34, 36, 178);
    const g = c.createRadialGradient(130, 82, 4, 130, 82, 68);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });

  add('towers_smoke', 'towers', (c, w, h) => {
    c.fillStyle = '#d4d4da'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#101014';
    c.fillRect(112, 44, 36, 168);
    c.fillRect(170, 56, 36, 156);
    for (let i = 0; i < 10; i++) {
      c.fillStyle = `rgba(12,12,16,${0.85 - i * 0.06})`;
      c.beginPath(); c.arc(146 + i * 16, 76 - i * 4, 14 + i * 3, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(204 + i * 14, 96 - i * 3, 12 + i * 2.5, 0, Math.PI * 2); c.fill();
    }
  });

  add('towers_watching_tv', 'towers', (c, w, h) => {
    c.fillStyle = '#050507'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f4f4fa'; c.fillRect(94, 48, 132, 92);
    c.fillStyle = '#0d0d10'; c.fillRect(142, 62, 12, 64); c.fillRect(164, 62, 12, 64);
    // Back silhouettes watching
    c.fillStyle = '#030304';
    for (const x of [98, 212]) {
      c.beginPath(); c.arc(x, 174, 24, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(x, 224, 42, 34, 0, Math.PI, 0); c.fill();
    }
  });

  add('towers_empty_sky', 'towers', (c, w, h) => {
    c.fillStyle = '#ececf2'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0a0a0d';
    for (let i = 0; i < 16; i++) {
      if (i === 7 || i === 8 || i === 9) continue; // gap
      const bh = 30 + ((i * 37) % 52);
      c.fillRect(i * 20, h - bh, 18, bh);
    }
  });

  // ---------------- INFRASTRUCTURE / CALAMITY / COSMOS / ANIMALS ----------------
  add('infra_antenna', 'calamity', (c, w, h) => {
    c.fillStyle = '#dcdce2'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#08080a'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(132, h); c.lineTo(160, 28); c.lineTo(188, h); c.stroke();
    for (let r = 24; r < 84; r += 20) {
      c.beginPath(); c.arc(160, 28, r, -0.7, 0.7); c.stroke();
      c.beginPath(); c.arc(160, 28, r, Math.PI - 0.7, Math.PI + 0.7); c.stroke();
    }
  });

  add('infra_satellite', 'calamity', (c, w, h) => {
    c.fillStyle = '#030305'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#f2f2f6'; c.lineWidth = 2;
    c.beginPath(); c.arc(w / 2, h + 120, 180, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
    c.fillStyle = '#ffffff'; c.fillRect(142, 72, 36, 24);
    c.fillRect(88, 76, 48, 16); c.fillRect(184, 76, 48, 16);
  });

  add('infra_night_city', 'calamity', (c, w, h) => {
    c.fillStyle = '#050507'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#141418';
    for (let i = 0; i < 14; i++) {
      const x = i * 24, bh = 68 + ((i * 53) % 110);
      c.fillRect(x, h - bh, 22, bh);
      c.fillStyle = '#f2f2f6';
      for (let wy = h - bh + 10; wy < h - 10; wy += 12) {
        if ((wy + i * 7) % 3 === 0) c.fillRect(x + 5, wy, 4, 6);
        if ((wy + i * 11) % 4 === 0) c.fillRect(x + 13, wy, 4, 6);
      }
      c.fillStyle = '#141418';
    }
  });

  add('infra_empty_street', 'calamity', (c, w, h) => {
    c.fillStyle = '#08080a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#dcdce2';
    c.beginPath(); c.moveTo(154, 112); c.lineTo(166, 112); c.lineTo(w, h); c.lineTo(0, h); c.fill();
    for (const sx of [62, 118, 202, 258]) {
      const g = c.createRadialGradient(sx, 86, 2, sx, 86, 42);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(sx - 44, 42, 88, 88);
    }
  });

  add('cal_flood_house', 'calamity', (c, w, h) => {
    c.fillStyle = '#dcdce2'; c.fillRect(0, 0, w, h * 0.54);
    c.fillStyle = '#121216'; c.fillRect(0, h * 0.54, w, h * 0.46);
    c.fillStyle = '#08080a';
    c.beginPath(); c.moveTo(86, h * 0.56); c.lineTo(160, 74); c.lineTo(234, h * 0.56); c.fill();
    c.strokeStyle = '#f2f2f6'; c.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      c.beginPath(); c.moveTo(20, 148 + i * 18); c.lineTo(w - 20, 148 + i * 18); c.stroke();
    }
  });

  add('animal_horse', 'calamity', (c, w, h) => {
    c.fillStyle = '#ececf2'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#060608';
    c.beginPath(); c.ellipse(158, 120, 52, 22, -0.05, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(192, 116); c.lineTo(222, 68); c.lineTo(246, 82); c.lineTo(212, 126); c.fill();
    c.strokeStyle = '#060608'; c.lineWidth = 7;
    c.beginPath();
    c.moveTo(116, 132); c.lineTo(92, 188);
    c.moveTo(132, 134); c.lineTo(136, 192);
    c.moveTo(188, 132); c.lineTo(224, 184);
    c.moveTo(176, 132); c.lineTo(188, 194);
    c.stroke();
  });

  add('animal_snake', 'calamity', (c, w, h) => {
    c.fillStyle = '#08080a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#ececf2'; c.lineWidth = 14; c.lineCap = 'round';
    c.beginPath(); c.moveTo(46, 178); c.bezierCurveTo(106, 56, 196, 196, 256, 74); c.stroke();
  });

  add('animal_spider', 'calamity', (c, w, h) => {
    c.fillStyle = '#efefef'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(0,0,0,0.28)'; c.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos(a) * 180, h / 2 + Math.sin(a) * 180); c.stroke();
    }
    c.fillStyle = '#050507';
    c.beginPath(); c.ellipse(w / 2, h / 2 + 8, 14, 18, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#050507'; c.lineWidth = 3;
    for (let s = -1; s <= 1; s += 2) {
      for (let i = 0; i < 4; i++) {
        c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + s * 42, 78 + i * 26); c.lineTo(w / 2 + s * 68, 92 + i * 30); c.stroke();
      }
    }
  });

  add('cosmos_eclipse', 'calamity', (c, w, h) => {
    c.fillStyle = '#030304'; c.fillRect(0, 0, w, h);
    const g = c.createRadialGradient(w / 2, h / 2, 46, w / 2, h / 2, 92);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#000000'; c.beginPath(); c.arc(w / 2, h / 2, 48, 0, Math.PI * 2); c.fill();
  });

  // ---------------- PROPAGANDA (inside CRT only) ----------------
  add('prop_megaphone', 'propaganda', (c, w, h) => {
    c.fillStyle = '#f0f0f4'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0a0a0d';
    c.beginPath(); c.moveTo(86, 108); c.lineTo(222, 54); c.lineTo(222, 178); c.lineTo(86, 134); c.closePath(); c.fill();
    c.fillRect(98, 134, 18, 46);
    c.strokeStyle = '#0a0a0d'; c.lineWidth = 4;
    for (let i = 1; i <= 3; i++) {
      c.beginPath(); c.arc(228, 116, i * 22, -0.55, 0.55); c.stroke();
    }
  });

  add('prop_flag', 'propaganda', (c, w, h) => {
    c.fillStyle = '#121216'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = i % 2 ? '#08080a' : '#f2f2f6';
      c.beginPath();
      c.moveTo(40, 36 + i * 18);
      c.bezierCurveTo(120, 26 + i * 18, 200, 48 + i * 18, 286, 36 + i * 18);
      c.lineTo(286, 54 + i * 18);
      c.bezierCurveTo(200, 66 + i * 18, 120, 44 + i * 18, 40, 54 + i * 18);
      c.fill();
    }
    c.fillStyle = '#08080a'; c.fillRect(40, 36, 98, 86);
  });

  add('prop_monument', 'propaganda', (c, w, h) => {
    c.fillStyle = '#dcdce2'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0c0c10';
    c.beginPath(); c.moveTo(146, 204); c.lineTo(154, 34); c.lineTo(160, 18); c.lineTo(166, 34); c.lineTo(174, 204); c.fill();
    c.fillRect(114, 204, 92, 24);
  });

  add('prop_crowd_parade', 'propaganda', (c, w, h) => {
    c.fillStyle = '#e8e8ee'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#08080b';
    for (let r = 0; r < 5; r++) {
      const y = 78 + r * 30, count = 8 + r * 3;
      for (let i = 0; i < count; i++) {
        const x = 32 + (i / (count - 1)) * 256;
        c.beginPath(); c.arc(x, y, 5 + r * 1.2, 0, Math.PI * 2); c.fill();
        c.fillRect(x - (5 + r), y + 6, (5 + r) * 2, 18 + r * 3);
      }
    }
  });

  add('prop_anchor_mask', 'propaganda', (c, w, h) => {
    c.fillStyle = '#18181c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f2f2f6'; c.fillRect(36, 36, 248, 146);
    c.fillStyle = '#0c0c10';
    // Stylized broadcast desk + test pattern silhouette (no fake face)
    c.fillRect(62, 144, 196, 38);
    c.beginPath(); c.arc(160, 96, 28, 0, Math.PI * 2); c.fill();
    c.fillRect(132, 126, 56, 22);
    c.fillStyle = '#ffffff'; c.fillRect(46, 152, 82, 12);
  });

  add('prop_salute_row', 'propaganda', (c, w, h) => {
    c.fillStyle = '#ececf2'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#08080a';
    for (let i = 0; i < 6; i++) {
      const x = 44 + i * 46;
      c.beginPath(); c.arc(x, 114, 11, 0, Math.PI * 2); c.fill();
      c.fillRect(x - 10, 126, 20, 74);
      c.fillRect(x + 8, 92, 6, 38);
    }
  });

  add('prop_leader_wall', 'propaganda', (c, w, h) => {
    c.fillStyle = '#c8c8d0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0a0a0d';
    // Looming stark monumental eye/profile shadow on wall + tiny figures below
    c.fillRect(82, 16, 156, 152);
    c.fillStyle = '#ececf2';
    c.beginPath(); c.ellipse(160, 82, 46, 18, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0a0a0d';
    c.beginPath(); c.arc(160, 82, 14, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 12; i++) {
      c.fillRect(42 + i * 22, 198, 8, 28);
    }
  });

  add('prop_assembly_factory', 'propaganda', (c, w, h) => {
    c.fillStyle = '#0d0d10'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ececf2'; c.fillRect(0, 148, w, 14);
    for (let i = 0; i < 6; i++) {
      const x = 32 + i * 52;
      c.fillRect(x, 116, 28, 30);
      c.fillStyle = '#a8a8b4'; c.fillRect(x + 8, 34, 6, 62);
      c.fillStyle = '#ececf2';
    }
  });

  add('prop_torn_poster', 'propaganda', (c, w, h) => {
    c.fillStyle = '#202026'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f2f2f6';
    c.beginPath();
    c.moveTo(54, 24); c.lineTo(266, 24); c.lineTo(254, 134); c.lineTo(212, 112); c.lineTo(156, 178); c.lineTo(94, 128); c.lineTo(64, 198); c.closePath();
    c.fill();
    c.fillStyle = '#08080a';
    c.fillRect(88, 52, 144, 22);
    c.fillRect(108, 88, 104, 14);
  });

  // ---------------- APP ROOM FLASHBACKS ----------------
  add('room_tubes', 'rooms', (c, w, h) => {
    c.fillStyle = '#060608'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) {
      const x = 44 + i * 58;
      c.strokeStyle = '#ececf2'; c.lineWidth = 3; c.strokeRect(x, 28, 32, 180);
      c.fillStyle = '#0c0c10'; c.fillRect(x + 8, 66, 16, 128);
      c.beginPath(); c.arc(x + 16, 54, 8, 0, Math.PI * 2); c.fill();
    }
  });

  add('room_casket', 'rooms', (c, w, h) => {
    c.fillStyle = '#18181c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f0f0f6';
    c.beginPath(); c.moveTo(74, 152); c.lineTo(108, 116); c.lineTo(212, 116); c.lineTo(246, 152); c.lineTo(232, 194); c.lineTo(88, 194); c.closePath(); c.fill();
    c.fillStyle = '#0b0b0e'; c.fillRect(112, 124, 96, 24);
  });

  add('room_flood', 'rooms', (c, w, h) => {
    c.fillStyle = '#dcdce2'; c.fillRect(0, 0, w, 134);
    c.fillStyle = '#121216'; c.fillRect(0, 134, w, h - 134);
    c.fillStyle = '#070709';
    c.beginPath(); c.arc(w / 2, 74, 18, 0, Math.PI * 2); c.fill();
    c.fillRect(w / 2 - 22, 94, 44, 42);
  });

  add('room_scientists', 'rooms', (c, w, h) => {
    c.fillStyle = '#e8e8ee'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0a0a0d'; c.fillRect(28, 44, 264, 146);
    c.fillStyle = '#d4d4dc'; c.fillRect(36, 52, 248, 130);
    c.fillStyle = '#08080a';
    for (const sx of [96, 160, 224]) {
      c.beginPath(); c.arc(sx, 102, 14, 0, Math.PI * 2); c.fill();
      c.fillRect(sx - 18, 118, 36, 64);
    }
  });

  add('room_door_crowd', 'rooms', (c, w, h) => {
    c.fillStyle = '#08080a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffffff'; c.fillRect(108, 26, 104, 192);
    c.fillStyle = '#050507';
    for (let i = 0; i < 9; i++) {
      const x = 118 + i * 11, y = 104 + (i % 3) * 16;
      c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.fill();
      c.fillRect(x - 6, y + 7, 12, 84);
    }
  });

  add('room_conveyor', 'rooms', (c, w, h) => {
    c.fillStyle = '#141418'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8e8ee';
    c.beginPath(); c.moveTo(0, 156); c.lineTo(w, 122); c.lineTo(w, 162); c.lineTo(0, 212); c.fill();
    c.fillStyle = '#08080a';
    for (let i = 0; i < 4; i++) {
      const x = 44 + i * 74, y = 148 - i * 8;
      c.fillRect(x, y, 48, 16);
      c.beginPath(); c.arc(x + 54, y + 6, 8, 0, Math.PI * 2); c.fill();
    }
  });

  // ---------------- DA HIP HOP WITCH CAMCORDER MOTIF ----------------
  add('hiphop_witch_cam', 'hiphopwitch', (c, w, h) => {
    c.fillStyle = '#030304'; c.fillRect(0, 0, w, h);
    const beam = c.createRadialGradient(w * 0.54, h * 0.48, 8, w * 0.54, h * 0.48, 126);
    beam.addColorStop(0, '#f4f4fa');
    beam.addColorStop(0.5, 'rgba(200,200,210,0.45)');
    beam.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = beam; c.fillRect(0, 0, w, h);
    c.fillStyle = '#050507';
    for (const tx of [38, 92, 224, 274]) {
      c.fillRect(tx, 0, 14, h);
    }
    // Camcorder REC crosshair tick
    c.strokeStyle = '#ffffff'; c.lineWidth = 2;
    c.strokeRect(18, 18, 22, 22);
    c.fillStyle = '#ffffff';
    c.beginPath(); c.arc(w - 28, 28, 6, 0, Math.PI * 2); c.fill();
  });

  return plates;
}

/**
 * Draw animated rain-on-glass plate onto an existing 2D canvas (between image bursts).
 */
export function drawRainOnGlass(c: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  c.fillStyle = '#06070a';
  c.fillRect(0, 0, w, h);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(180,192,210,0.18)');
  g.addColorStop(1, 'rgba(20,24,32,0.04)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);

  // Diagonal wet streaks + sliding bright droplets
  c.strokeStyle = 'rgba(235,242,255,0.45)';
  c.lineWidth = 1.4;
  for (let i = 0; i < 42; i++) {
    const x = ((i * 73 + Math.sin(i * 4.1) * 20) % w + w) % w;
    const speed = 130 + (i % 5) * 38;
    const y = ((t * speed + i * 41) % (h + 50)) - 25;
    const len = 14 + (i % 4) * 9;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x - 2, y + len);
    c.stroke();
    if (i % 3 === 0) {
      c.fillStyle = 'rgba(248,252,255,0.75)';
      c.beginPath();
      c.arc(x - 2, y + len + 1, 2.1, 0, Math.PI * 2);
      c.fill();
    }
  }
}

/**
 * Draw stylized B&W Max Headroom broadcast hijack feed (signal tear,
 * corrugated wave ribs, swaying masked sunglasses figure silhouette).
 */
export function drawMaxHeadroomHijack(c: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  c.fillStyle = '#09090b';
  c.fillRect(0, 0, w, h);

  // Rotating/oscillating corrugated metal rib backdrop
  const wavePhase = t * 18;
  for (let y = 0; y < h; y += 6) {
    const lum = Math.round(138 + Math.sin(y * 0.24 + wavePhase) * 92);
    const shift = Math.sin(y * 0.08 + t * 24) * 10;
    c.fillStyle = `rgb(${lum},${lum},${lum})`;
    c.fillRect(shift, y, w + 20, 4);
  }

  // Horizontal broadcast tear offset
  const jitterX = Math.sin(t * 47) * 5 + (Math.sin(t * 9.3) > 0.72 ? 18 : 0);
  const sway = Math.sin(t * 5.2) * 8;

  c.save();
  c.translate(w / 2 + jitterX, h / 2 + 12);
  c.rotate(Math.sin(t * 3.8) * 0.06);

  // Coat shoulders & lapel silhouette
  c.fillStyle = '#070709';
  c.beginPath();
  c.moveTo(-104, 128);
  c.lineTo(-76, 36);
  c.lineTo(-26, 22);
  c.lineTo(26, 22);
  c.lineTo(76, 36);
  c.lineTo(104, 128);
  c.closePath();
  c.fill();

  // White shirt V & dark tie
  c.fillStyle = '#f2f2f6';
  c.beginPath();
  c.moveTo(-22, 24); c.lineTo(0, 84); c.lineTo(22, 24); c.closePath(); c.fill();
  c.fillStyle = '#070709';
  c.fillRect(-5, 32, 10, 56);

  // Stylized masked oval head + dark shades + swept hair cap (pure graphic mask)
  c.fillStyle = '#e8e8ee';
  c.beginPath(); c.ellipse(sway * 0.35, -24, 34, 44, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#070709';
  // Hair cap
  c.beginPath(); c.ellipse(sway * 0.35, -56, 36, 18, 0, Math.PI, 0); c.fill();
  // Iconic wide dark sunglasses
  c.fillRect(-26 + sway * 0.35, -36, 22, 13);
  c.fillRect(4 + sway * 0.35, -36, 22, 13);
  c.fillRect(-6 + sway * 0.35, -33, 12, 4);
  // Wide frozen grin bar
  c.fillRect(-14 + sway * 0.35, -4, 28, 7);
  c.restore();

  // Horizontal sync rolling tear bars & TV static bursts
  const rollY = ((t * 175) % (h + 40)) - 20;
  c.fillStyle = 'rgba(255,255,255,0.88)';
  c.fillRect(0, rollY, w, 9);
  c.fillStyle = 'rgba(0,0,0,0.82)';
  c.fillRect(0, (rollY + 96) % h, w, 14);
  for (let i = 0; i < 42; i++) {
    const sy = ((i * 59 + Math.floor(t * 60) * 19) % h);
    const sx = ((i * 97 + Math.floor(t * 48) * 31) % w);
    c.fillStyle = i % 2 ? '#ffffff' : '#000000';
    c.fillRect(sx, sy, 28 + (i % 5) * 14, 2);
  }
}
