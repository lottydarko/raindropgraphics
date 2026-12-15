import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SplatCharacter, SplatColorModifier } from '@viggle/splat-engine-three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import { createContactShadowTexture } from '../engine/proceduralTextures';
import {
  CrtPlate,
  buildClinicalCrtPlates,
  drawMaxHeadroomHijack,
  drawRainOnGlass,
} from './scene17CrtLibrary';
import {
  RetroMaterialKit,
  addChromeJewelryCables,
  addFrostedPinkPanel,
  addLedStrip,
  addRealAlbumPlaques,
  addServerTelemetryRack,
  addSmokedGlassPartition,
  addWallTelemetryScreen,
  createRetroMaterials,
} from '../engine/roomDetails';

/**
 * 17. WHITE COMPUTER ROOM — Lotty, in his own words across one night:
 * "a white computer room of just spinning around a computer table to
 * remind the viewer of iMac nostalgia and windows XP nostalgia" …
 * "we need his brain connected to the computer in the white room the
 * computer will have the video playing and other images circulating to
 * represent project monarch" … "we also want butterflies floating and
 * flying around in this room" … "its an all white room" … "spinning
 * around and then in other instances zoom to the computer and the dude
 * in the chair" … "we need the wires really attached to him" … "the
 * wires are thick", liquid literally pumped through them,
 * "information goop" … "strapped him to the char [chair] like a crazy
 * person" … "ponkly one computer screen for the brainwashing monarc
 * one" [only one] … "and hands strapped in like solitary confinement."
 *
 * So exactly one computer, and nothing else in the world: a literally
 * all-white seamless clinical room — walls, floor, ceiling, table,
 * restraint chair, straps — and the only colour is Lotty, the
 * translucent bondi all-in-one and its one screen, the thick goop
 * hose, and the monarchs. That screen is both nostalgias at once: a
 * candy translucent CRT shell running a rolling-green-hill desktop,
 * blue taskbar, green pill button, no logos anywhere. The actual
 * loaded Raindrops video plays in its player window all song while
 * Project Monarch windows circulate through and over it — butterfly,
 * metamorphosis, eye, checkerboard, mirror double, crown, cage and
 * key, spiral, subject file — canvas-painted symbolism, eerie and
 * beautiful, no text dump. They multiply and take the screen over at
 * 1:18, then settle back to a few quiet popups.
 *
 * He is strapped into the chair like solitary confinement: chest and
 * waist bands, both forearms laid on the armrests and locked there
 * with padded cuffs, webbing and buckles, shins strapped to the leg
 * rest. Every strap is positioned from the measured real vsplat bones
 * each frame, so they wrap the body that is actually there. He does
 * not type and he does not float: quiet constrained breathing, a
 * small tremor, and a clean strain against the straps at 1:18.
 *
 * The hose is non-negotiable: its endpoint is the measured head/neck
 * bone world position, read every frame after the pose, with a visible
 * connector seated on the back of his head — no gap, no hard-coded
 * point, no cheat. It is a thick translucent cable with real sag and
 * weight, a glossy viscous core, and bulges of information goop
 * pumped along the exact curve into him on the song's rhythm, faster
 * and fatter at 1:18, bubbles and data flecks riding inside.
 *
 * Camera (his robotic-crane law): one expensive robotic arm spinning
 * around the one screen and the dude for the whole 3:47 — smooth
 * inertia, coordinated head, constant motivated movement, high and
 * overhead orbits interwoven with low close passes — breaking the
 * orbit in instances to zoom to the computer, the Monarch windows,
 * the straps, the cord, and his face, then returning smoothly. No
 * teleports, no clipping, never sluggish. Sequence plays the authored
 * zooms at full strength; One-Take is the same continuous choreography
 * ridden a little wider. This scene drives its own camera in both
 * modes (cameraOverride, like 14 and 16).
 *
 * Known framings (Sequence): 0:10 high wide, 0:35 straps, 0:47 face
 * across the table, 1:07 the one screen, 1:18 low climax spiral,
 * 1:31 overhead butterflies, 1:52 Monarch windows, 2:06 cord close,
 * 2:30 valley face, 3:47 high settle.
 *
 * Performance (Chromebook): one real vsplat, one computer, shared
 * geometries and canvas textures, 28 butterflies of two wing planes
 * and a capsule each, two preallocated dynamic tubes for the hose, no
 * per-frame geometry building, contact shadows under everything.
 */

const lerp = THREE.MathUtils.lerp;
const SCREEN_W = 0.36;
const SCREEN_H = 0.27;
const SCREEN_C = new THREE.Vector3(0, 1.1, 0.175);
/** Video window inside the 640x480 desktop, [x, y, w, h] px. */
const WIN: [number, number, number, number] = [134, 94, 420, 236];
const ACTOR = new THREE.Vector3(0, -0.42, 1.1); // sunk into the chair

/** Keyframe track, smoothstep between keys — robotic accel/decel. */
function track(t: number, keys: readonly (readonly [number, number])[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t < t1) return lerp(v0, v1, smoothstep(t0, t1, t));
  }
  return keys[keys.length - 1][1];
}

/**
 * Orbit angle: Hermite with averaged tangents, so the arm carries
 * inertia through every key — it eases into a zoom instance and
 * accelerates out, but it never stops and never jumps.
 */
function angleTrack(t: number, keys: readonly (readonly [number, number])[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1][0]) i++;
  const [t0, v0] = keys[i];
  const [t1, v1] = keys[i + 1];
  const slope = (j: number) => {
    const a = keys[Math.max(0, j - 1)];
    const b = keys[Math.min(n - 1, j + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };
  const h = t1 - t0;
  const u = (t - t0) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * v0 +
    (u3 - 2 * u2 + u) * h * slope(i) +
    (-2 * u3 + 3 * u2) * v1 +
    (u3 - u2) * h * slope(i + 1)
  );
}

function canvasTex(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
  repeat = false,
): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

/** A monarch, painted once and reused at every size. s = half wingspan px. */
function drawButterflyGlyph(c: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  for (const m of [-1, 1]) {
    c.save();
    c.translate(cx, cy);
    c.scale(m, 1);
    // Forewing and hindwing: black ground, orange fields, white spots
    const wing = (pts: [number, number][], fields: [number, number, number, number, number][]) => {
      c.beginPath();
      c.moveTo(0, 0);
      for (let i = 0; i < pts.length; i += 3) {
        c.bezierCurveTo(
          pts[i][0] * s, pts[i][1] * s, pts[i + 1][0] * s, pts[i + 1][1] * s,
          pts[i + 2][0] * s, pts[i + 2][1] * s,
        );
      }
      c.closePath();
      c.fillStyle = '#16110d';
      c.fill();
      c.save();
      c.clip();
      for (const [x, y, rx, ry, rot] of fields) {
        const g = c.createRadialGradient(x * s, y * s, 1, x * s, y * s, rx * s);
        g.addColorStop(0, '#ffb03a');
        g.addColorStop(0.7, '#f07d12');
        g.addColorStop(1, '#c65308');
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(x * s, y * s, rx * s, ry * s, rot, 0, 7);
        c.fill();
      }
      c.strokeStyle = 'rgba(18,12,8,.92)';
      c.lineWidth = Math.max(1, s * 0.045);
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(s * (0.55 + i * 0.1), s * (-0.85 + i * 0.34));
        c.stroke();
      }
      c.restore();
    };
    wing(
      [[0.25, -0.55], [0.75, -0.98], [1.02, -0.82], [1.1, -0.55], [0.9, -0.18], [0.55, -0.05], [0.3, 0.02], [0.1, 0.04], [0, 0.02]],
      [[0.42, -0.42, 0.3, 0.17, -0.7], [0.72, -0.58, 0.24, 0.13, -0.5], [0.66, -0.24, 0.26, 0.12, -0.25], [0.3, -0.14, 0.2, 0.1, -0.2]],
    );
    wing(
      [[0.3, 0.08], [0.72, 0.1], [0.86, 0.38], [0.94, 0.72], [0.66, 0.96], [0.36, 0.92], [0.14, 0.86], [0.04, 0.5], [0, 0.1]],
      [[0.4, 0.38, 0.28, 0.16, 0.5], [0.62, 0.62, 0.22, 0.13, 0.7], [0.3, 0.68, 0.18, 0.12, 0.9]],
    );
    c.fillStyle = '#fdf6ec';
    const spots: [number, number, number][] = [
      [0.98, -0.74, 0.055], [1.04, -0.52, 0.05], [0.94, -0.3, 0.045], [0.8, -0.84, 0.04],
      [0.86, 0.42, 0.05], [0.82, 0.68, 0.05], [0.62, 0.88, 0.045], [0.38, 0.9, 0.04],
    ];
    for (const [x, y, r] of spots) {
      c.beginPath(); c.arc(x * s, y * s, r * s, 0, 7); c.fill();
    }
    c.restore();
  }
  // Body and antennae
  c.fillStyle = '#1c1410';
  c.beginPath(); c.ellipse(cx, cy + s * 0.12, s * 0.085, s * 0.52, 0, 0, 7); c.fill();
  c.beginPath(); c.arc(cx, cy - s * 0.42, s * 0.11, 0, 7); c.fill();
  c.strokeStyle = '#1c1410';
  c.lineWidth = Math.max(1, s * 0.035);
  for (const m of [-1, 1]) {
    c.beginPath();
    c.moveTo(cx, cy - s * 0.48);
    c.quadraticCurveTo(cx + m * s * 0.22, cy - s * 0.82, cx + m * s * 0.42, cy - s * 0.9);
    c.stroke();
    c.beginPath(); c.arc(cx + m * s * 0.44, cy - s * 0.91, s * 0.05, 0, 7); c.fill();
  }
  c.fillStyle = 'rgba(253,246,236,.9)';
  for (let i = 0; i < 5; i++) {
    c.beginPath(); c.arc(cx, cy - s * 0.2 + i * s * 0.17, s * 0.028, 0, 7); c.fill();
  }
}

// ------------------------------------------------------------- the desktop
// Era-evoking, brand-free: the rolling green hill, blue taskbar, green
// pill button, icons, one player window. The candy shell around it is
// the other nostalgia. No logos anywhere.

function drawCursor(c: CanvasRenderingContext2D, x: number, y: number): void {
  c.beginPath();
  c.moveTo(x, y); c.lineTo(x, y + 24); c.lineTo(x + 6.5, y + 18);
  c.lineTo(x + 10, y + 26); c.lineTo(x + 14, y + 24); c.lineTo(x + 10.5, y + 16.5);
  c.lineTo(x + 18, y + 16.5); c.closePath();
  c.fillStyle = '#101216'; c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 1.6; c.stroke();
}

function windowChrome(
  c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, title: string,
): void {
  c.shadowColor = 'rgba(4,20,60,.45)'; c.shadowBlur = 14; c.shadowOffsetY = 4;
  c.fillStyle = '#ece9d8';
  rr(c, x, y, w, h, 9); c.fill();
  c.shadowBlur = 0; c.shadowOffsetY = 0;
  const tb = c.createLinearGradient(0, y, 0, y + 34);
  tb.addColorStop(0, '#3f8bf0'); tb.addColorStop(0.45, '#1660d8'); tb.addColorStop(1, '#0d47b4');
  c.fillStyle = tb;
  rr(c, x, y, w, 34, 9); c.fill();
  c.fillRect(x, y + 22, w, 12);
  c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + 4, y + 3, w - 8, 5);
  c.fillStyle = '#fff';
  c.font = '700 14px Tahoma, Verdana, sans-serif';
  c.shadowColor = 'rgba(0,20,80,.7)'; c.shadowBlur = 2;
  c.fillText(title, x + 14, y + 23);
  c.shadowBlur = 0;
  ['#3f7fe0', '#3f7fe0', '#e07a4a'].forEach((col, i) => {
    const bx = x + w - 86 + i * 27;
    const d = c.createLinearGradient(0, y + 7, 0, y + 28);
    d.addColorStop(0, '#cfe2fb'); d.addColorStop(0.4, col); d.addColorStop(1, col);
    c.fillStyle = d; rr(c, bx, y + 7, 22, 21, 4); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#fff'; c.font = '700 12px Tahoma, sans-serif'; c.textAlign = 'center';
    c.fillText(['_', '▢', '✕'][i], bx + 11, y + 22);
    c.textAlign = 'left';
  });
}

function drawDesktop(c: CanvasRenderingContext2D): void {
  const sky = c.createLinearGradient(0, 0, 0, 330);
  sky.addColorStop(0, '#2e6fd8');
  sky.addColorStop(0.55, '#6fa8ea');
  sky.addColorStop(1, '#c4e2f7');
  c.fillStyle = sky;
  c.fillRect(0, 0, 640, 480);
  const cloud = (x: number, y: number, s: number) => {
    c.fillStyle = 'rgba(255,255,255,.94)';
    for (const [dx, dy, r] of [[0, 0, 26], [-30, 6, 18], [30, 5, 20], [-8, -10, 18], [14, -8, 15]] as const) {
      c.beginPath(); c.ellipse(x + dx * s, y + dy * s, r * s, r * 0.62 * s, 0, 0, 7); c.fill();
    }
    c.fillStyle = 'rgba(190,215,240,.5)';
    c.beginPath(); c.ellipse(x, y + 13 * s, 44 * s, 8 * s, 0, 0, 7); c.fill();
  };
  cloud(110, 66, 1.15); cloud(330, 42, 0.8); cloud(520, 88, 1.3); cloud(440, 150, 0.62);
  c.fillStyle = '#5d9c4e';
  c.beginPath();
  c.moveTo(0, 300); c.bezierCurveTo(170, 238, 330, 262, 470, 240);
  c.bezierCurveTo(560, 226, 620, 244, 640, 252); c.lineTo(640, 480); c.lineTo(0, 480); c.fill();
  const hill = c.createLinearGradient(0, 250, 0, 480);
  hill.addColorStop(0, '#79c25c');
  hill.addColorStop(0.4, '#4f9c38');
  hill.addColorStop(1, '#2f7023');
  c.fillStyle = hill;
  c.beginPath();
  c.moveTo(0, 356); c.bezierCurveTo(140, 272, 300, 252, 430, 282);
  c.bezierCurveTo(540, 306, 600, 330, 640, 322); c.lineTo(640, 480); c.lineTo(0, 480); c.fill();
  c.strokeStyle = 'rgba(220,255,190,.35)'; c.lineWidth = 3;
  c.beginPath();
  c.moveTo(0, 356); c.bezierCurveTo(140, 272, 300, 252, 430, 282);
  c.bezierCurveTo(540, 306, 600, 330, 640, 322); c.stroke();
  const icon = (y: number, label: string, paint: () => void) => {
    c.save(); c.translate(48, y); paint(); c.restore();
    c.fillStyle = '#fff';
    c.font = '11px Tahoma, Verdana, sans-serif';
    c.textAlign = 'center';
    c.shadowColor = 'rgba(0,30,80,.9)'; c.shadowBlur = 3;
    c.fillText(label, 48, y + 34);
    c.shadowBlur = 0; c.textAlign = 'left';
  };
  icon(52, 'Computer', () => {
    c.fillStyle = '#dfe6ee'; rr(c, -19, -16, 38, 30, 3); c.fill();
    c.fillStyle = '#2e6fd8'; c.fillRect(-15, -12, 30, 20);
    c.fillStyle = '#4f9c38';
    c.beginPath(); c.moveTo(-15, 8); c.bezierCurveTo(-4, -2, 6, -2, 15, 4); c.lineTo(15, 8); c.fill();
    c.fillStyle = '#aeb9c6'; c.fillRect(-8, 14, 16, 4); c.fillRect(-14, 18, 28, 3);
  });
  icon(126, 'Music', () => {
    c.fillStyle = '#f6d365'; rr(c, -20, -8, 40, 28, 3); c.fill();
    c.fillStyle = '#e8b93e'; rr(c, -20, -14, 18, 9, 3); c.fill();
    c.fillStyle = '#2b4a8f'; c.font = '700 20px Tahoma, sans-serif';
    c.textAlign = 'center'; c.fillText('♪', 0, 14); c.textAlign = 'left';
  });
  icon(200, 'MONARCH', () => {
    c.fillStyle = '#f6d365'; rr(c, -20, -8, 40, 28, 3); c.fill();
    c.fillStyle = '#e8b93e'; rr(c, -20, -14, 18, 9, 3); c.fill();
    drawButterflyGlyph(c, 0, 5, 15);
  });
  icon(274, 'Recycle', () => {
    c.fillStyle = 'rgba(210,230,245,.9)';
    c.beginPath(); c.moveTo(-14, -10); c.lineTo(14, -10); c.lineTo(10, 20); c.lineTo(-10, 20); c.fill();
    c.strokeStyle = '#7fa6c4'; c.lineWidth = 2;
    for (const x of [-7, 0, 7]) { c.beginPath(); c.moveTo(x, -6); c.lineTo(x * 0.8, 16); c.stroke(); }
  });
  // The one player window; the actual video lands in WIN
  windowChrome(c, 118, 52, 456, 342, 'raindrops.avi — Media Player');
  c.fillStyle = '#05070c';
  c.fillRect(WIN[0] - 3, WIN[1] - 3, WIN[2] + 6, WIN[3] + 6);
  c.fillStyle = '#c9c4ae'; rr(c, 140, 342, 408, 7, 3); c.fill();
  c.fillStyle = '#1660d8'; rr(c, 140, 342, 172, 7, 3); c.fill();
  c.fillStyle = '#4a5468';
  c.beginPath(); c.moveTo(330, 356); c.lineTo(330, 376); c.lineTo(349, 366); c.fill();
  c.fillRect(292, 357, 5, 18); c.fillRect(302, 357, 5, 18);
  c.font = '11px Tahoma, sans-serif';
  c.fillText('1:18 / 3:47', 478, 371);
  // Taskbar: blue bar, green pill, task button, tray clock
  const bar = c.createLinearGradient(0, 442, 0, 480);
  bar.addColorStop(0, '#3f8bf0'); bar.addColorStop(0.18, '#1c66dc');
  bar.addColorStop(0.85, '#124fb8'); bar.addColorStop(1, '#0d3f96');
  c.fillStyle = bar;
  c.fillRect(0, 442, 640, 38);
  const pill = c.createLinearGradient(0, 442, 0, 480);
  pill.addColorStop(0, '#7ec95e'); pill.addColorStop(0.35, '#3f9c2e'); pill.addColorStop(1, '#2a7020');
  c.fillStyle = pill;
  c.beginPath();
  c.moveTo(0, 442); c.lineTo(86, 442);
  c.bezierCurveTo(108, 448, 108, 474, 86, 480);
  c.lineTo(0, 480); c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,.4)';
  c.beginPath(); c.ellipse(42, 449, 38, 5, 0, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,255,255,.95)';
  c.beginPath(); c.arc(30, 461, 9, 0, 7); c.fill();
  c.fillStyle = '#2a7020';
  c.beginPath(); c.moveTo(27, 455); c.lineTo(27, 467); c.lineTo(36, 461); c.fill();
  c.fillStyle = 'rgba(10,50,140,.55)';
  rr(c, 122, 448, 190, 27, 5); c.fill();
  c.strokeStyle = 'rgba(160,200,255,.6)'; c.lineWidth = 1; c.stroke();
  c.fillStyle = '#fff';
  c.font = '12px Tahoma, Verdana, sans-serif';
  c.fillText('raindrops.avi', 140, 466);
  const tray = c.createLinearGradient(0, 442, 0, 480);
  tray.addColorStop(0, '#2b8fe8'); tray.addColorStop(1, '#1565c4');
  c.fillStyle = tray;
  c.fillRect(536, 442, 104, 38);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.fillText('3:47 PM', 592, 466);
  c.textAlign = 'left';
  drawCursor(c, 92, 392);
}

// ------------------------------------------------------- Monarch imagery
// Nine canvas-painted windows that circulate over the one screen.
// Visual symbolism only — eerie, beautiful, no graphic abuse.

function monarchTexture(kind: number): THREE.CanvasTexture {
  const titles = [
    'monarch.bmp', 'metamorphosis.bmp', 'eye.bmp', 'floor.bmp',
    'mirror.bmp', 'crown.bmp', 'cage.bmp', 'spiral.bmp', 'SUBJECT 07',
  ];
  return canvasTex(384, 288, (c) => {
    windowChrome(c, 2, 2, 380, 284, titles[kind]);
    const x = 12, y = 44, w = 360, h = 232;
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    const cx = x + w / 2, cy = y + h / 2;
    if (kind === 0) { // the butterfly, pinned in clinical white
      c.fillStyle = '#f2f0ea'; c.fillRect(x, y, w, h);
      c.strokeStyle = 'rgba(120,120,115,.35)'; c.lineWidth = 1;
      for (let i = 1; i < 9; i++) {
        c.beginPath(); c.moveTo(x + i * 40, y); c.lineTo(x + i * 40, y + h); c.stroke();
        c.beginPath(); c.moveTo(x, y + i * 29); c.lineTo(x + w, y + i * 29); c.stroke();
      }
      c.shadowColor = 'rgba(40,30,20,.35)'; c.shadowBlur = 10; c.shadowOffsetY = 6;
      drawButterflyGlyph(c, cx, cy, 104);
      c.shadowBlur = 0; c.shadowOffsetY = 0;
      c.strokeStyle = '#8a8d92'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(cx, cy - 74); c.lineTo(cx, cy + 6); c.stroke();
      c.fillStyle = '#c8ccd2'; c.beginPath(); c.arc(cx, cy - 78, 6, 0, 7); c.fill();
    } else if (kind === 1) { // metamorphosis, three frames
      c.fillStyle = '#101820'; c.fillRect(x, y, w, h);
      for (let i = 0; i < 3; i++) {
        c.strokeStyle = 'rgba(200,220,240,.5)'; c.lineWidth = 2;
        c.strokeRect(x + 14 + i * 118, y + 22, 104, 188);
      }
      // caterpillar
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#f2e6c8' : '#1c1c1c';
        c.beginPath();
        c.ellipse(x + 34 + i * 9.5, cy + 34 - Math.sin(i * 0.7) * 22, 10, 13, i * 0.2, 0, 7);
        c.fill();
        c.fillStyle = '#e8b93e';
        c.beginPath(); c.arc(x + 34 + i * 9.5, cy + 26 - Math.sin(i * 0.7) * 22, 3, 0, 7); c.fill();
      }
      // chrysalis
      c.strokeStyle = '#7fae7a'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(cx, y + 24); c.lineTo(cx, y + 58); c.stroke();
      const g = c.createLinearGradient(cx - 26, 0, cx + 26, 0);
      g.addColorStop(0, '#3f7a4a'); g.addColorStop(0.45, '#8fd0a0'); g.addColorStop(1, '#2c5c38');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(cx, y + 56);
      c.bezierCurveTo(cx + 30, y + 78, cx + 26, y + 150, cx, y + 186);
      c.bezierCurveTo(cx - 26, y + 150, cx - 30, y + 78, cx, y + 56);
      c.fill();
      c.fillStyle = '#ffd94d';
      for (let i = 0; i < 7; i++) {
        c.beginPath(); c.arc(cx - 18 + i * 6, y + 92 + Math.abs(i - 3) * 3, 2.6, 0, 7); c.fill();
      }
      drawButterflyGlyph(c, x + 302, cy, 46);
    } else if (kind === 2) { // the eye
      c.fillStyle = '#0b0e14'; c.fillRect(x, y, w, h);
      const g = c.createRadialGradient(cx, cy, 8, cx, cy, 170);
      g.addColorStop(0, 'rgba(90,140,200,.5)'); g.addColorStop(1, 'rgba(10,14,24,0)');
      c.fillStyle = g; c.fillRect(x, y, w, h);
      c.fillStyle = '#e9e4da';
      c.beginPath();
      c.moveTo(cx - 158, cy);
      c.bezierCurveTo(cx - 70, cy - 96, cx + 70, cy - 96, cx + 158, cy);
      c.bezierCurveTo(cx + 70, cy + 88, cx - 70, cy + 88, cx - 158, cy);
      c.fill();
      c.save(); c.clip();
      c.strokeStyle = 'rgba(190,90,80,.4)'; c.lineWidth = 1.6;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * 62, cy + Math.sin(a) * 58);
        c.quadraticCurveTo(cx + Math.cos(a + 0.2) * 110, cy + Math.sin(a + 0.2) * 74,
          cx + Math.cos(a) * 160, cy + Math.sin(a) * 60);
        c.stroke();
      }
      const iris = c.createRadialGradient(cx, cy, 6, cx, cy, 66);
      iris.addColorStop(0, '#6a3d16'); iris.addColorStop(0.55, '#3a2008'); iris.addColorStop(1, '#140a02');
      c.fillStyle = iris; c.beginPath(); c.arc(cx, cy, 66, 0, 7); c.fill();
      c.strokeStyle = 'rgba(230,170,80,.55)'; c.lineWidth = 1.4;
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26);
        c.lineTo(cx + Math.cos(a + 0.06) * 62, cy + Math.sin(a + 0.06) * 62);
        c.stroke();
      }
      c.fillStyle = '#050505'; c.beginPath(); c.arc(cx, cy, 27, 0, 7); c.fill();
      drawButterflyGlyph(c, cx, cy + 2, 17); // reflected in the pupil
      c.fillStyle = 'rgba(255,255,255,.9)';
      c.beginPath(); c.arc(cx - 20, cy - 24, 8, 0, 7); c.fill();
      c.restore();
    } else if (kind === 3) { // checkerboard floor, one butterfly
      c.fillStyle = '#171a20'; c.fillRect(x, y, w, h);
      const horizon = y + 74;
      for (let r2 = 0; r2 < 9; r2++) {
        const y0 = horizon + Math.pow(r2 / 9, 1.7) * (h - 74);
        const y1 = horizon + Math.pow((r2 + 1) / 9, 1.7) * (h - 74);
        for (let col = -6; col < 6; col++) {
          const spread = (yy: number) => 26 + ((yy - horizon) / (h - 74)) * 150;
          c.fillStyle = (r2 + col) % 2 ? '#e8e6e0' : '#14161c';
          c.beginPath();
          c.moveTo(cx + col * spread(y0) / 3, y0);
          c.lineTo(cx + (col + 1) * spread(y0) / 3, y0);
          c.lineTo(cx + (col + 1) * spread(y1) / 3, y1);
          c.lineTo(cx + col * spread(y1) / 3, y1);
          c.fill();
        }
      }
      const g = c.createRadialGradient(cx, horizon - 10, 4, cx, horizon - 10, 150);
      g.addColorStop(0, 'rgba(255,230,190,.75)'); g.addColorStop(1, 'rgba(255,230,190,0)');
      c.fillStyle = g; c.fillRect(x, y, w, h);
      drawButterflyGlyph(c, cx, y + 66, 42);
    } else if (kind === 4) { // mirror double
      c.fillStyle = '#20242e'; c.fillRect(x, y, w, h);
      c.fillStyle = '#2c3444'; c.fillRect(cx, y, w / 2, h);
      const profile = (m: number, col: string) => {
        c.save(); c.translate(cx, cy); c.scale(m, 1);
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(-128, 116);
        c.bezierCurveTo(-124, 58, -104, 44, -88, 30);   // shoulder
        c.bezierCurveTo(-92, 6, -96, -6, -94, -26);    // neck
        c.bezierCurveTo(-104, -66, -88, -104, -52, -108); // skull back
        c.bezierCurveTo(-24, -112, -12, -92, -14, -72); // forehead
        c.lineTo(-6, -58); c.lineTo(-15, -50);          // nose
        c.lineTo(-10, -38); c.lineTo(-16, -30);         // lips
        c.bezierCurveTo(-12, -16, -20, -8, -34, -4);   // chin, jaw
        c.bezierCurveTo(-40, 14, -38, 26, -30, 38);
        c.bezierCurveTo(-8, 52, 2, 78, 4, 116);
        c.closePath(); c.fill();
        c.restore();
      };
      profile(1, '#0d0f14');
      profile(-1, '#d8dde6');
      c.strokeStyle = 'rgba(220,235,255,.85)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(cx, y + 6); c.lineTo(cx, y + h - 6); c.stroke();
      drawButterflyGlyph(c, cx, y + 44, 26);
    } else if (kind === 5) { // crown
      c.fillStyle = '#141021'; c.fillRect(x, y, w, h);
      const g = c.createRadialGradient(cx, cy - 10, 6, cx, cy, 180);
      g.addColorStop(0, 'rgba(255,214,120,.55)'); g.addColorStop(1, 'rgba(255,214,120,0)');
      c.fillStyle = g; c.fillRect(x, y, w, h);
      const gold = c.createLinearGradient(cx - 110, 0, cx + 110, 0);
      gold.addColorStop(0, '#8a5c10'); gold.addColorStop(0.35, '#f4c95c');
      gold.addColorStop(0.6, '#ffe9a8'); gold.addColorStop(1, '#9a6a14');
      c.fillStyle = gold;
      c.beginPath();
      c.moveTo(cx - 108, cy + 62);
      c.lineTo(cx - 118, cy - 52); c.lineTo(cx - 58, cy - 8);
      c.lineTo(cx, cy - 82); c.lineTo(cx + 58, cy - 8);
      c.lineTo(cx + 118, cy - 52); c.lineTo(cx + 108, cy + 62);
      c.closePath(); c.fill();
      c.fillStyle = '#5c1a2e';
      c.beginPath();
      c.moveTo(cx - 92, cy + 54);
      c.bezierCurveTo(cx - 60, cy - 6, cx + 60, cy - 6, cx + 92, cy + 54);
      c.closePath(); c.fill();
      c.fillStyle = gold; c.fillRect(cx - 110, cy + 56, 220, 20);
      for (const [dx, dy] of [[-118, -60], [0, -92], [118, -60]] as const) {
        c.beginPath(); c.arc(cx + dx, cy + dy, 10, 0, 7); c.fill();
      }
      ['#e45d7a', '#37c8c0', '#7d5fd0', '#37c8c0', '#e45d7a'].forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath(); c.ellipse(cx - 76 + i * 38, cy + 66, 8, 6.5, 0, 0, 7); c.fill();
      });
      drawButterflyGlyph(c, cx, cy - 108, 24);
    } else if (kind === 6) { // cage and key
      c.fillStyle = '#1a1e26'; c.fillRect(x, y, w, h);
      c.strokeStyle = '#c8ccd4'; c.lineWidth = 4;
      c.beginPath(); c.arc(cx - 40, y + 30, 13, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(cx - 40, y + 43); c.lineTo(cx - 40, y + 62); c.stroke();
      for (let i = -5; i <= 5; i++) {
        const bx = cx - 40 + i * 19;
        c.lineWidth = 3.4;
        c.beginPath();
        c.moveTo(cx - 40 + i * 6, y + 60);
        c.quadraticCurveTo(bx, y + 74, bx, y + 108);
        c.lineTo(bx, y + 196);
        c.stroke();
      }
      c.lineWidth = 5;
      for (const yy of [108, 152, 196]) {
        c.beginPath(); c.moveTo(cx - 140, y + yy); c.lineTo(cx + 60, y + yy); c.stroke();
      }
      c.fillStyle = '#2a2f3a'; c.fillRect(cx - 146, y + 196, 212, 12);
      drawButterflyGlyph(c, cx - 40, cy + 16, 44);
      // The key, outside, hanging
      c.strokeStyle = '#f4c95c'; c.lineWidth = 6;
      c.beginPath(); c.arc(cx + 122, y + 78, 24, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(cx + 122, y + 102); c.lineTo(cx + 122, y + 196); c.stroke();
      c.lineWidth = 7;
      c.beginPath(); c.moveTo(cx + 122, y + 172); c.lineTo(cx + 148, y + 172); c.stroke();
      c.beginPath(); c.moveTo(cx + 122, y + 194); c.lineTo(cx + 142, y + 194); c.stroke();
    } else if (kind === 7) { // spiral
      c.fillStyle = '#0c0c10'; c.fillRect(x, y, w, h);
      for (let arm = 0; arm < 2; arm++) {
        c.fillStyle = arm ? '#0c0c10' : '#eceae4';
        c.beginPath();
        for (let i = 0; i <= 220; i++) {
          const u = i / 220;
          const a = arm * Math.PI + u * Math.PI * 7.5;
          const r2 = 4 + u * 128;
          const px = cx + Math.cos(a) * r2 * 1.35, py = cy + Math.sin(a) * r2 * 0.88;
          if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        for (let i = 220; i >= 0; i--) {
          const u = i / 220;
          const a = arm * Math.PI + Math.PI * 0.92 + u * Math.PI * 7.5;
          const r2 = 4 + u * 128;
          c.lineTo(cx + Math.cos(a) * r2 * 1.35, cy + Math.sin(a) * r2 * 0.88);
        }
        c.closePath(); c.fill();
      }
      drawButterflyGlyph(c, cx, cy, 30);
    } else { // subject file
      c.fillStyle = '#e6e2d4'; c.fillRect(x, y, w, h);
      c.fillStyle = '#b8322a'; c.fillRect(x, y, w, 12);
      c.fillStyle = '#20242c'; c.fillRect(x + 22, y + 30, 118, 150);
      c.fillStyle = '#39424f';
      c.beginPath(); c.arc(x + 81, y + 92, 30, 0, 7); c.fill();
      c.beginPath(); c.ellipse(x + 81, y + 178, 46, 34, 0, Math.PI, 0); c.fill();
      drawButterflyGlyph(c, x + 81, y + 88, 20);
      c.fillStyle = '#2a2e36';
      c.font = '700 17px Courier New, monospace';
      c.fillText('SUBJECT 07', x + 162, y + 52);
      c.font = '12px Courier New, monospace';
      c.fillText('MONARCH // RED ROOM', x + 162, y + 76);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = i % 3 === 1 ? '#20242c' : 'rgba(60,64,74,.55)';
        c.fillRect(x + 162, y + 96 + i * 17, i % 3 === 1 ? 120 : 158 - (i % 4) * 22, 8);
      }
      c.save();
      c.translate(cx + 66, cy + 66); c.rotate(-0.22);
      c.strokeStyle = 'rgba(184,50,42,.85)'; c.lineWidth = 3;
      c.strokeRect(-72, -18, 144, 36);
      c.fillStyle = 'rgba(184,50,42,.85)';
      c.font = '700 19px Courier New, monospace'; c.textAlign = 'center';
      c.fillText('PROGRAMMED', 0, 7);
      c.restore();
      c.textAlign = 'left';
    }
    c.restore();
  });
}

// ---------------------------------------------------------- dynamic tube
// Preallocated hose geometry: the curve is re-solved from the measured
// head bone every frame and the rings rewritten in place, radius and
// all, so goop bulges genuinely swell the cable as they pass.

class DynamicTube {
  readonly mesh: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private pos: Float32Array;
  private nor: Float32Array;
  private readonly seg = 72;
  private readonly rad = 12;
  private _p = new THREE.Vector3();
  private _n = new THREE.Vector3();

  constructor(mat: THREE.Material) {
    const rings = this.seg + 1;
    this.pos = new Float32Array(rings * this.rad * 3);
    this.nor = new Float32Array(rings * this.rad * 3);
    const idx: number[] = [];
    for (let i = 0; i < this.seg; i++) {
      for (let j = 0; j < this.rad; j++) {
        const a = i * this.rad + j;
        const b = i * this.rad + ((j + 1) % this.rad);
        const c2 = a + this.rad;
        const d = b + this.rad;
        idx.push(a, c2, b, b, c2, d);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  update(curve: THREE.CatmullRomCurve3, radiusAt: (u: number) => number): void {
    const frames = curve.computeFrenetFrames(this.seg, false);
    for (let i = 0; i <= this.seg; i++) {
      const u = i / this.seg;
      curve.getPoint(u, this._p);
      const r = radiusAt(u);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      for (let j = 0; j < this.rad; j++) {
        const a = (j / this.rad) * Math.PI * 2;
        const sin = Math.sin(a), cos = Math.cos(a);
        this._n.set(
          cos * N.x + sin * B.x,
          cos * N.y + sin * B.y,
          cos * N.z + sin * B.z,
        ).normalize();
        const k = (i * this.rad + j) * 3;
        this.pos[k] = this._p.x + this._n.x * r;
        this.pos[k + 1] = this._p.y + this._n.y * r;
        this.pos[k + 2] = this._p.z + this._n.z * r;
        this.nor[k] = this._n.x;
        this.nor[k + 1] = this._n.y;
        this.nor[k + 2] = this._n.z;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
  }
}

// --------------------------------------------------------------- camera
// [t, orbitDeg, radius, height, lookX, lookY, lookZ, mm] — one robotic
// arm spinning around the table and chair (0deg = behind him, 90 = his
// cord side, 180 = across the table into his face), zooming in
// instances to the computer and the dude, always returning smoothly.
const KEYS: readonly (readonly number[])[] = [
  [0, -130, 4.35, 3.1, 0, 0.95, 0.35, 22],
  [10, -48, 3.85, 2.35, 0, 0.95, 0.35, 25],          // high wide inside sphere
  [17, 6, 4.05, 1.9, 0, 1.0, 0.6, 28],              // behind the chair
  [24, 58, 3.0, 1.7, 0.1, 1.02, 0.3, 34],
  [29, 88, 2.55, 1.45, 0, 1.0, 0.55, 44],          // profile: cord, chair
  [35, 126, 2.8, 1.75, 0, 0.95, 0.9, 44],          // straps
  [41, 166, 3.1, 2.5, 0, 1.0, 0.5, 30],
  [47, 192, 2.95, 2.0, 0, 1.16, 1.05, 68],         // face across the table
  [54, 234, 3.4, 2.9, 0, 0.95, 0.35, 26],
  [61, 284, 2.8, 1.7, 0, 1.05, 0.2, 36],
  [67, 322, 2.0, 1.38, 0, 1.1, 0.16, 70],          // the one screen
  [71, 348, 3.2, 2.2, 0, 1.02, 0.5, 30],
  [75, 382, 3.85, 3.35, 0, 0.95, 0.35, 23],        // climb inside sphere
  [78.5, 418, 2.6, 1.15, 0.1, 1.02, 0.45, 24],     // 1:18 low spiral in
  [83, 462, 3.2, 2.5, 0, 0.98, 0.4, 27],
  [91, 524, 3.9, 3.55, 0, 0.9, 0.35, 23],          // overhead, butterflies
  [99, 584, 3.2, 2.2, 0, 1.0, 0.4, 30],
  [106, 638, 2.6, 1.6, 0, 1.05, 0.3, 40],
  [112, 680, 2.05, 1.42, 0, 1.1, 0.16, 66],        // Monarch windows
  [119, 726, 3.4, 2.0, 0, 1.02, 0.6, 30],
  [126, 774, 2.65, 1.6, 0.05, 1.14, 1.02, 54],     // cord close
  [134, 830, 3.6, 3.15, 0, 0.95, 0.4, 25],
  [143, 890, 3.0, 2.2, 0, 1.0, 0.5, 32],
  [150, 924, 2.9, 1.95, 0, 1.14, 1.02, 64],        // valley face
  [158, 978, 3.6, 3.1, 0, 0.95, 0.35, 25],
  [167, 1038, 2.2, 1.45, 0, 1.1, 0.16, 64],        // screen again, quieter
  [175, 1090, 3.75, 2.6, 0, 0.98, 0.45, 27],
  [183, 1150, 2.7, 1.7, 0, 1.0, 0.55, 38],
  [190, 1204, 3.5, 3.0, 0, 0.95, 0.4, 25],
  [195, 1248, 2.85, 2.0, 0, 1.08, 0.8, 42],        // surge push
  [200, 1294, 3.2, 1.6, 0, 1.0, 0.4, 30],
  [208, 1354, 3.8, 3.25, 0, 0.95, 0.35, 24],
  [217, 1410, 4.1, 2.7, 0, 0.97, 0.4, 25],
  [227.8, 1462, 4.3, 2.95, 0, 0.98, 0.45, 23],     // settle inside sphere
];
const col = (i: number) => KEYS.map((k) => [k[0], k[i]] as const);

interface Butterfly {
  group: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  seed: number;
  center: THREE.Vector3;
  radius: number;
  height: number;
  speed: number;
  phase: number;
  flapHz: number;
  perched: boolean;
  perchPos: THREE.Vector3;
  perchYaw: number;
}

interface EnvScaledMat {
  mat: THREE.MeshStandardMaterial;
  baseEnv: number;
}

interface RoomFadeMat {
  mat: THREE.MeshStandardMaterial;
  startColor: THREE.Color;
  endColor: THREE.Color;
  startEmissive?: THREE.Color;
  startEmissiveInt?: number;
  startEnv: number;
  endEnv: number;
}

interface H {
  add: (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => THREE.Mesh;
  box: (parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, r?: number) => THREE.Mesh;
  mat: (color: number, roughness?: number, extra?: object) => THREE.MeshStandardMaterial;
  redRoom?: THREE.Material; redGloss?: THREE.Material; redSoft?: THREE.Material;
  bezelMat?: THREE.Material; chrome?: THREE.Material;
  contact?: (x: number, y: number, z: number, w: number, d: number, op?: number) => THREE.Mesh;
  trackFade?: (mat: THREE.MeshStandardMaterial, endColor: number, startEnv: number, endEnv?: number, startEmissiveInt?: number) => void;
  trackEnv?: (mat: THREE.MeshStandardMaterial, baseEnv: number) => void;
}

export class WhiteComputerRoomSimulation implements RoomSimulation {
  public readonly id = 17;

  private sceneRef!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private rendererRef!: THREE.WebGLRenderer;
  private lotty!: ManActor;
  private videoMat!: THREE.MeshBasicMaterial;
  private fallbackTex!: THREE.CanvasTexture;
  private desktopTex!: THREE.CanvasTexture;
  private monarchTex: THREE.CanvasTexture[] = [];
  private popups: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];

  private crtPlates: CrtPlate[] = [];
  private flashMesh!: THREE.Mesh;
  private flashMat!: THREE.MeshBasicMaterial;
  private rainCanvas!: HTMLCanvasElement;
  private rainCtx!: CanvasRenderingContext2D;
  private rainTex!: THREE.CanvasTexture;
  private hijackCanvas!: HTMLCanvasElement;
  private hijackCtx!: CanvasRenderingContext2D;
  private hijackTex!: THREE.CanvasTexture;
  private recursiveRTs: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private recursiveFlip = 0;
  private recursiveCam!: THREE.PerspectiveCamera;
  private recursiveMesh!: THREE.Mesh;
  private recursiveMat!: THREE.MeshBasicMaterial;
  private lastRecursiveRender = -999;
  private currentFlashSource: CanvasImageSource | null = null;
  private currentFlashOpacity = 0;
  private currentRecursiveOpacity = 0;

  private hemi!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private screenSpot!: THREE.SpotLight;
  private screenBounce!: THREE.PointLight;
  private fogRef!: THREE.FogExp2;

  private roomFadeMats: RoomFadeMat[] = [];
  private envScaledMats: EnvScaledMat[] = [];
  private shadowMats: { mat: THREE.MeshBasicMaterial; baseOp: number }[] = [];
  private wingMat!: THREE.MeshPhysicalMaterial;
  private bodyMat!: THREE.MeshStandardMaterial;
  private hoseCoreMat!: THREE.MeshPhysicalMaterial;
  private hoseOuterMat!: THREE.MeshPhysicalMaterial;
  private bondiMat!: THREE.MeshPhysicalMaterial;

  // Throttled live screen sampler (desktop + active Raindrops video + Monarch/CRT program)
  private desktopSampleCanvas!: HTMLCanvasElement;
  private sampleCanvas!: HTMLCanvasElement;
  private sampleCtx!: CanvasRenderingContext2D;
  private lastSampleTime = -999;
  private lastUpdateT = -999;
  private targetScreenCol = new THREE.Color(0x4c88cc);
  private targetScreenLuma = 0.45;
  private smoothScreenCol = new THREE.Color(0x4c88cc);
  private smoothScreenLuma = 0.45;

  // Per-splat directional + distance screen reflection modifier
  private attachedSplat: SplatCharacter | null = null;
  private splatUniforms = {
    uRoomAmbient: { value: new THREE.Vector3(0.42, 0.1, 0.11) },
    uScreenColor: { value: new THREE.Vector3(0.28, 0.54, 0.88) },
    uScreenIntensity: { value: 1.0 },
    uScreenPos: { value: new THREE.Vector3(SCREEN_C.x, SCREEN_C.y, SCREEN_C.z + 0.01) },
    uFacePos: { value: new THREE.Vector3(0, 1.16, 1.1) },
    uSpinePos: { value: new THREE.Vector3(0, 0.94, 1.1) },
    uPelvisPos: { value: new THREE.Vector3(0, 0.58, 1.1) },
  };
  private splatModifier: SplatColorModifier = {
    uniforms: this.splatUniforms,
    glsl: `
void modifySplatColor(vec3 center, vec3 modelCenter, vec3 restCenter, uint splatIndex, inout vec4 color) {
  float h = clamp((center.y - uPelvisPos.y) / max(0.08, uFacePos.y - uPelvisPos.y), 0.0, 1.0);
  vec3 axisPos = mix(uPelvisPos, uSpinePos, smoothstep(0.0, 0.55, h));
  axisPos = mix(axisPos, uFacePos, smoothstep(0.55, 1.0, h));

  vec3 radial = vec3(center.x - axisPos.x, (center.y - axisPos.y) * 0.35, center.z - axisPos.z);
  float rLen = length(radial);
  vec3 outDir = rLen > 0.002 ? radial / rLen : vec3(0.0, 0.0, -1.0);

  vec3 toScreen = uScreenPos - center;
  float dist = length(toScreen);
  vec3 dirToScreen = toScreen / max(dist, 0.001);

  float screenCone = smoothstep(0.25, 0.92, dot(-dirToScreen, vec3(0.0, 0.0, 1.0)));
  float frontFacing = smoothstep(-0.18, 0.72, dot(outDir, dirToScreen));
  float distAtten = 1.0 / (1.0 + 0.62 * dist * dist);

  float faceDist = length(center - uFacePos);
  float faceFocus = exp(-faceDist * faceDist * 13.5);
  float chestFocus = exp(-length(center - uSpinePos) * length(center - uSpinePos) * 4.5);

  float bounceWeight = screenCone * frontFacing * distAtten * (0.38 + 1.25 * faceFocus + 0.35 * chestFocus);
  vec3 screenLight = uScreenColor * (uScreenIntensity * bounceWeight);

  vec3 totalLit = uRoomAmbient + screenLight;
  // Preserve natural skin tones and likeness while letting strong screen highlights catch forehead, cheeks, eyes
  color.rgb = color.rgb * totalLit + color.rgb * screenLight * (0.28 * faceFocus);
  color.rgb = min(color.rgb, vec3(2.2));
}`,
  };

  private hoseOuter!: DynamicTube;
  private hoseCore!: DynamicTube;
  private connector = new THREE.Group();
  private flecks: THREE.Mesh[] = [];
  private chestStrap = new THREE.Group();
  private waistStrap = new THREE.Group();
  private frontStrap!: THREE.Mesh;
  private cuffs: THREE.Group[] = [];
  private forearmStraps: THREE.Group[] = [];
  private shinStraps: THREE.Group[] = [];
  private butterflies: Butterfly[] = [];
  private extraGroup = new THREE.Group();
  private labPlaquesGroup: THREE.Group | null = null;
  private retroKit: RetroMaterialKit | null = null;
  private labAccentLights: { light: THREE.PointLight; baseInt: number }[] = [];
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];
  private _v = new THREE.Vector3();
  private _v2 = new THREE.Vector3();
  private _v3 = new THREE.Vector3();
  private _bgRed = new THREE.Color(0x130628);
  private _bgBlack = new THREE.Color(0x060313);
  private _look = new THREE.Vector3();
  private _nape = new THREE.Vector3(0, 1.16, 1.2);
  private _headPos = new THREE.Vector3(0, 1.16, 1.1);
  private _neckPos = new THREE.Vector3(0, 1.08, 1.1);
  private _spinePos = new THREE.Vector3(0, 0.94, 1.1);
  private _pelvisPos = new THREE.Vector3(0, 0.58, 1.1);
  private curvePts = Array.from({ length: 7 }, () => new THREE.Vector3());
  private curve = new THREE.CatmullRomCurve3(this.curvePts, false, 'centripetal');

  init(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, assets: AssetStore): void {
    this.sceneRef = scene;
    this.camera = camera;
    this.rendererRef = renderer;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.roomFadeMats = [];
    this.envScaledMats = [];
    this.shadowMats = [];
    this.butterflies = [];
    this.popups = [];
    this.flecks = [];
    this.cuffs = [];
    this.forearmStraps = [];
    this.shinStraps = [];
    this.crtPlates = [];
    this.lastSampleTime = -999;
    this.lastUpdateT = -999;
    this.lastRecursiveRender = -999;
    this.currentFlashSource = null;
    this.currentFlashOpacity = 0;
    this.currentRecursiveOpacity = 0;
    this.labAccentLights = [];
    this.extraGroup.clear();
    this.labPlaquesGroup = null;
    this.retroKit?.dispose();
    this.retroKit = createRetroMaterials(this.maxAniso);
    scene.add(this.extraGroup);

    scene.background = new THREE.Color(0x130628);
    this.fogRef = new THREE.FogExp2(0x110624, 0.026);
    scene.fog = this.fogRef;

    // Deep purple/navy lab illumination that dims gently at 78s while keeping retrofuturist pink/violet lab depth readable
    this.hemi = new THREE.HemisphereLight(0xa364ff, 0x160a2e, 0.72);
    scene.add(this.hemi);
    this.keyLight = new THREE.DirectionalLight(0xe6d8ff, 1.05);
    this.keyLight.position.set(3.2, 5.5, 2.4);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -4; this.keyLight.shadow.camera.right = 4;
    this.keyLight.shadow.camera.top = 4; this.keyLight.shadow.camera.bottom = -4;
    this.keyLight.shadow.bias = -0.0004;
    scene.add(this.keyLight);
    this.fillLight = new THREE.DirectionalLight(0xff42b4, 0.52);
    this.fillLight.position.set(-3.5, 3.5, -2);
    scene.add(this.fillLight);

    for (const [lx, ly, lz, lcol, lint] of [
      [-4.9, 2.8, -3.6, 0xff3ea8, 4.2],
      [4.9, 2.8, -3.6, 0x9b4dff, 4.2],
      [-5.1, 2.5, 3.8, 0xa848ff, 3.6],
      [5.1, 2.5, 3.8, 0xff46bc, 3.6],
    ] as const) {
      const pl = new THREE.PointLight(lcol, lint, 11, 1.7);
      pl.position.set(lx, ly, lz);
      scene.add(pl);
      this.labAccentLights.push({ light: pl, baseInt: lint });
    }

    // Live screen-positioned illumination aimed at the patient and swirling monarchs
    this.screenSpot = new THREE.SpotLight(0x7fb4ff, 2.4, 4.6, 1.02, 0.82, 1.45);
    this.screenSpot.position.set(SCREEN_C.x, SCREEN_C.y + 0.01, SCREEN_C.z + 0.03);
    this.screenSpot.target.position.set(0, 1.12, 1.12);
    scene.add(this.screenSpot);
    scene.add(this.screenSpot.target);

    this.screenBounce = new THREE.PointLight(0x7fb4ff, 0.9, 2.8, 1.65);
    this.screenBounce.position.set(SCREEN_C.x, SCREEN_C.y, SCREEN_C.z + 0.08);
    scene.add(this.screenBounce);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.85, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, ...extra });
      D.push(m);
      return m;
    };
    const trackFade = (
      m: THREE.MeshStandardMaterial,
      endColor: number,
      startEnv: number,
      endEnv = 0,
      startEmissiveInt = 0,
    ) => {
      m.envMapIntensity = startEnv;
      this.roomFadeMats.push({
        mat: m,
        startColor: m.color.clone(),
        endColor: new THREE.Color(endColor),
        startEmissive: m.emissive ? m.emissive.clone() : undefined,
        startEmissiveInt,
        startEnv,
        endEnv,
      });
    };
    const trackEnv = (m: THREE.MeshStandardMaterial, baseEnv: number) => {
      m.envMapIntensity = baseEnv;
      this.envScaledMats.push({ mat: m, baseEnv });
    };
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material,
      x: number, y: number, z: number) => {
      D.push(geo);
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    const box = (parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material,
      x: number, y: number, z: number, r = 0) =>
      add(parent, r > 0 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d), m, x, y, z);

    // Deep navy-violet & oxblood architectural room surfaces (never dead black empty void)
    const redRoom = mat(0x281244, 0.78);
    trackFade(redRoom, 0x110722, 0.35, 0.14);
    const redGloss = mat(0x21103a, 0.28);
    trackFade(redGloss, 0x140a28, 0.45, 0.18);
    const redSoft = mat(0x1a0b2e, 0.9);
    trackFade(redSoft, 0x0b0516, 0.2, 0.08);
    const bezelMat = mat(0xc4c4be, 0.38);
    trackEnv(bezelMat, 0.22);
    const chrome = mat(0x727888, 0.22, { metalness: 0.9 });
    trackEnv(chrome, 0.45);

    // ---- Textured Japanese retrofuturist lab: iridescent tiled floor, architectural wall ribs, frosted pink & smoked glass bays
    const floorTex = canvasTex(512, 512, (c) => {
      c.fillStyle = '#180d30'; c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2600; i++) {
        c.fillStyle = i % 3 === 0 ? 'rgba(255,66,184,.18)' : i % 2 ? 'rgba(130,68,255,.2)' : 'rgba(24,14,48,.34)';
        c.fillRect((i * 137) % 512, (i * 251) % 512, 2, 2);
      }
      c.strokeStyle = 'rgba(164,88,255,.35)'; c.lineWidth = 2;
      c.strokeRect(1, 1, 510, 510);
      c.beginPath(); c.moveTo(256, 0); c.lineTo(256, 512); c.stroke();
      c.beginPath(); c.moveTo(0, 256); c.lineTo(512, 256); c.stroke();
    }, true);
    floorTex.repeat.set(8, 8);
    D.push(floorTex);
    const floorMat = mat(0x6440a8, 0.22, { map: floorTex, metalness: 0.28 });
    trackFade(floorMat, 0x2a1850, 0.48, 0.24);
    const floor = add(scene, new THREE.CircleGeometry(7.2, 64), floorMat, 0, 0, 0.35);
    floor.rotation.x = -Math.PI / 2;
    floor.castShadow = false;

    const wallTex = canvasTex(512, 256, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, '#1e0e40'); g.addColorStop(0.65, '#140930'); g.addColorStop(1, '#090418');
      c.fillStyle = g; c.fillRect(0, 0, 512, 256);
      c.strokeStyle = 'rgba(255,70,192,.28)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(1, 0); c.lineTo(1, 256); c.stroke();
      c.strokeStyle = 'rgba(130,72,255,.32)';
      c.beginPath(); c.moveTo(0, 196); c.lineTo(512, 196); c.stroke();
      c.fillStyle = 'rgba(255,70,192,.14)';
      c.fillRect(14, 24, 484, 6);
    }, true);
    wallTex.repeat.set(16, 1);
    D.push(wallTex);
    const wallMat = mat(0x52348c, 0.72, { map: wallTex, side: THREE.BackSide });
    trackFade(wallMat, 0x261448, 0.28, 0.14);
    const wall = add(scene, new THREE.CylinderGeometry(7.2, 7.2, 5.2, 72, 1, true), wallMat, 0, 2.6, 0.35);
    wall.castShadow = false;

    const coveMat = mat(0x1a0b36, 0.78);
    trackFade(coveMat, 0x0c051c, 0.24, 0.12);
    const cove = add(scene, new THREE.TorusGeometry(7.05, 0.16, 10, 72), coveMat, 0, 0.02, 0.35);
    cove.rotation.x = Math.PI / 2;
    cove.castShadow = false;

    const ceilingMat = mat(0x160a2e, 0.82);
    trackFade(ceilingMat, 0x0a0418, 0.2, 0.08);
    const ceiling = add(scene, new THREE.CircleGeometry(7.2, 64), ceilingMat, 0, 5.2, 0.35);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.castShadow = false;

    const lampMat = mat(0x461c6e, 0.35, { emissive: 0xb642ff, emissiveIntensity: 0.95 });
    trackFade(lampMat, 0x220c42, 0.24, 0.12, 0.42);
    for (const [r, tube] of [[1.5, 0.042], [2.9, 0.032], [4.6, 0.028]] as const) {
      const ring = add(scene, new THREE.TorusGeometry(r, tube, 8, 72), lampMat, 0, 5.14, 0.35);
      ring.rotation.x = Math.PI / 2;
      ring.castShadow = false;
    }

    // Perimeter computer-lab equipment ring (strictly outside max 4.45m camera orbit, visible inside 5.85m dome)
    if (this.retroKit) {
      const kit = this.retroKit;
      // Frosted pink backlit panels & smoked glass partitions in alternating radial bays
      const bayAngles = [0.42, 1.32, 2.18, 3.05, 3.92, 4.82, 5.68];
      bayAngles.forEach((ang, idx) => {
        const rx = Math.sin(ang) * 6.72;
        const rz = 0.35 + Math.cos(ang) * 6.72;
        const faceYaw = ang + Math.PI;
        if (idx % 2 === 0) {
          addFrostedPinkPanel(this.extraGroup, kit, rx, 2.35, rz, faceYaw, 1.55, 2.8);
        } else {
          addSmokedGlassPartition(this.extraGroup, kit, rx, 1.8, rz, faceYaw, 1.9, 3.2);
        }
      });

      // Server telemetry racks & secondary Monarch/lab wall displays
      for (const ang of [0.85, 2.62, 4.38, 5.25]) {
        const sx = Math.sin(ang) * 6.05;
        const sz = 0.35 + Math.cos(ang) * 6.05;
        addServerTelemetryRack(
          this.extraGroup,
          sx,
          0,
          sz,
          ang + Math.PI,
          0xff3ea8,
          0x9b4dff,
          0.95,
          2.55,
          0.72,
        );
      }
      for (const [ang, colA, colB] of [
        [1.72, '#ff45b4', '#9b4dff'],
        [3.48, '#ffd24d', '#ff45b4'],
        [6.02, '#9b4dff', '#52e0ff'],
      ] as const) {
        const tx = Math.sin(ang) * 6.85;
        const tz = 0.35 + Math.cos(ang) * 6.85;
        addWallTelemetryScreen(this.extraGroup, tx, 2.55, tz, ang + Math.PI, 1.85, 1.05, colA, colB);
      }

      // Chrome jewelry cables draped overhead around the outer lab ceiling perimeter
      for (let ci = 0; ci < 6; ci++) {
        const a0 = (ci / 6) * Math.PI * 2 + 0.15;
        const a1 = a0 + 0.72;
        const am = (a0 + a1) * 0.5;
        addChromeJewelryCables(
          this.extraGroup,
          [
            new THREE.Vector3(Math.sin(a0) * 6.4, 4.65, 0.35 + Math.cos(a0) * 6.4),
            new THREE.Vector3(Math.sin(am) * 5.7, 3.85 + (ci % 2) * 0.25, 0.35 + Math.cos(am) * 5.7),
            new THREE.Vector3(Math.sin(a1) * 6.4, 4.72, 0.35 + Math.cos(a1) * 6.4),
          ],
          0.022,
          kit.chromeMat,
          kit.brushedGoldMat,
        );
      }

      // LED floor perimeter ring accent
      for (let li = 0; li < 8; li++) {
        const ang = (li / 8) * Math.PI * 2;
        addLedStrip(
          this.extraGroup,
          2.2,
          0.028,
          0.032,
          Math.sin(ang) * 6.9,
          0.16,
          0.35 + Math.cos(ang) * 6.9,
          li % 2 === 0 ? 0xff3ea5 : 0x9b4dff,
          0,
          ang + Math.PI,
          0,
          false,
        );
      }
      this.rebuildLabPlaques(assets);
    }

    const shadowTex = createContactShadowTexture();
    D.push(shadowTex);
    const contact = (x: number, y: number, z: number, w: number, d: number, op = 0.62) => {
      const g = new THREE.PlaneGeometry(w, d);
      D.push(g);
      const m = new THREE.MeshBasicMaterial({
        map: shadowTex, transparent: true, depthWrite: false, opacity: op,
      });
      D.push(m);
      this.shadowMats.push({ mat: m, baseOp: op });
      const o = new THREE.Mesh(g, m);
      o.rotation.x = -Math.PI / 2;
      o.position.set(x, y, z);
      o.renderOrder = 1;
      scene.add(o);
      return o;
    };
    contact(0, 0.006, 0.45, 4.6, 4.2, 0.36);
    contact(0, 0.01, 0, 2.3, 1.5, 0.58);
    contact(0, 0.012, 1.12, 1.5, 1.5, 0.58);

    // ---- the dark oxblood table
    box(scene, 1.78, 0.055, 0.92, redGloss, 0, 0.752, -0.02, 0.02);
    box(scene, 1.66, 0.04, 0.8, redRoom, 0, 0.705, -0.02);
    for (const s of [-1, 1]) {
      box(scene, 0.055, 0.69, 0.78, redRoom, s * 0.8, 0.345, -0.02, 0.015);
      box(scene, 0.2, 0.03, 0.86, redSoft, s * 0.8, 0.015, -0.02, 0.012);
    }
    box(scene, 1.56, 0.3, 0.035, redSoft, 0, 0.52, -0.42);

    const h: H = {
      add, box, mat, redRoom, redGloss, redSoft, bezelMat, chrome, contact, trackFade, trackEnv,
    };
    this.buildComputer(scene, assets, h);
    this.buildChair(scene, h);
    this.buildStraps(scene, h);
    this.buildHose(scene, h);
    this.buildButterflies(scene);

    // Prepare throttled screen-sampling buffers (desktop cached once)
    this.desktopSampleCanvas = document.createElement('canvas');
    this.desktopSampleCanvas.width = 32;
    this.desktopSampleCanvas.height = 24;
    const dCtx = this.desktopSampleCanvas.getContext('2d');
    if (dCtx) {
      dCtx.drawImage(this.desktopTex.image as HTMLCanvasElement, 0, 0, 32, 24);
    }
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 32;
    this.sampleCanvas.height = 24;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true })!;

    // ---- him, sunk into the chair, facing the one screen
    this.lotty = new ManActor(assets, this.maxAniso, {
      lotty: true, modelSlot: 'lotty', cloneMaterials: true,
    });
    this.lotty.root.position.copy(ACTOR);
    this.lotty.root.rotation.y = Math.PI;
    scene.add(this.lotty.root);
    this.attachSplatModifier();

    camera.position.set(-3.4, 2.8, 3.4);
    camera.lookAt(0, 0.95, 0.35);
  }

  private attachSplatModifier(): void {
    const splatChar = this.lotty.root.children.find(
      (c): c is SplatCharacter => c instanceof SplatCharacter,
    ) ?? null;
    if (splatChar !== this.attachedSplat) {
      this.attachedSplat?.setColorModifier(null);
      this.attachedSplat = splatChar;
      if (splatChar) {
        splatChar.setColorModifier(this.splatModifier);
      }
    }
  }

  // ------------------------------------------------------ the one computer
  private buildComputer(scene: THREE.Scene, assets: AssetStore, h: H): void {
    const D = this.disposables;
    const bondi = new THREE.MeshPhysicalMaterial({
      color: 0x0b93b4, roughness: 0.14, transparent: true, opacity: 0.82,
      clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.35,
    });
    this.bondiMat = bondi;
    D.push(bondi);
    const dark = h.mat(0x181a1e, 0.6);
    h.trackEnv!(dark, 0.12);
    h.contact!(0, 0.786, -0.05, 0.78, 0.66, 0.52);

    // Innards first, so the translucent shell has something to reveal
    const tube = h.add(scene, new THREE.CylinderGeometry(0.055, 0.165, 0.3, 24), dark, 0, 1.1, -0.1);
    tube.rotation.x = Math.PI / 2;
    const chassis = h.mat(0x2e343a, 0.7);
    h.trackEnv!(chassis, 0.12);
    h.box(scene, 0.34, 0.15, 0.3, chassis, 0, 0.9, -0.1, 0.02);
    const board = h.mat(0x164a38, 0.6);
    h.trackEnv!(board, 0.1);
    h.box(scene, 0.2, 0.05, 0.2, board, 0.02, 0.99, -0.16);
    // The candy shell
    const shell = h.add(scene, new THREE.SphereGeometry(1, 44, 30), bondi, 0, 1.065, -0.105);
    shell.scale.set(0.252, 0.236, 0.262);
    const foot = h.add(scene, new THREE.CylinderGeometry(0.15, 0.18, 0.035, 32), bondi, 0, 0.797, -0.06);
    foot.scale.z = 0.82;
    // Nostalgic CRT face bezel, recess, and the one screen
    h.box(scene, 0.478, 0.448, 0.082, h.bezelMat!, 0, 1.065, 0.112, 0.072);
    h.box(scene, 0.392, 0.302, 0.028, dark, 0, SCREEN_C.y, 0.156, 0.03);
    this.desktopTex = canvasTex(640, 480, drawDesktop);
    D.push(this.desktopTex);
    const desktopMat = new THREE.MeshBasicMaterial({ map: this.desktopTex });
    D.push(desktopMat);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), desktopMat);
    D.push(screen.geometry);
    screen.position.copy(SCREEN_C);
    scene.add(screen);

    this.fallbackTex = canvasTex(512, 288, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 288);
      g.addColorStop(0, '#16283e'); g.addColorStop(1, '#060a12');
      c.fillStyle = g; c.fillRect(0, 0, 512, 288);
      c.strokeStyle = 'rgba(180,220,255,.65)'; c.lineWidth = 1.6;
      for (let i = 0; i < 130; i++) {
        const x = (i * 167) % 512, y = (i * 97) % 288;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - 3, y + 15 + (i % 5) * 4); c.stroke();
      }
      c.fillStyle = 'rgba(230,244,255,.95)';
      c.font = '300 34px Helvetica, Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('R A I N D R O P S', 256, 156);
      c.textAlign = 'left';
    });
    D.push(this.fallbackTex);
    this.videoMat = new THREE.MeshBasicMaterial({ map: assets.videoTexture ?? this.fallbackTex });
    D.push(this.videoMat);
    const vw = (WIN[2] / 640) * SCREEN_W;
    const vh = (WIN[3] / 480) * SCREEN_H;
    const video = new THREE.Mesh(new THREE.PlaneGeometry(vw, vh), this.videoMat);
    D.push(video.geometry);
    video.position.set(
      SCREEN_C.x + ((WIN[0] + WIN[2] / 2) / 640 - 0.5) * SCREEN_W,
      SCREEN_C.y + (0.5 - (WIN[1] + WIN[3] / 2) / 480) * SCREEN_H,
      SCREEN_C.z + 0.0016,
    );
    scene.add(video);

    // Monarch windows, layered over the video on the same one screen
    this.monarchTex = Array.from({ length: 9 }, (_, i) => monarchTexture(i));
    this.monarchTex.forEach((t) => D.push(t));
    for (let i = 0; i < 5; i++) {
      const m = new THREE.MeshBasicMaterial({ map: this.monarchTex[i], transparent: true });
      D.push(m);
      const g = new THREE.PlaneGeometry(1, 0.75);
      D.push(g);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.z = SCREEN_C.z + 0.0032 + i * 0.0011;
      scene.add(mesh);
      this.popups.push({ mesh, mat: m });
    }

    // Full-screen CRT programming flash bank (B&W clinical plates, actual *-bw.jpg stills, rain-on-glass, Max Headroom)
    this.crtPlates = buildClinicalCrtPlates();
    this.crtPlates.forEach((p) => D.push(p.texture));

    this.rainCanvas = document.createElement('canvas');
    this.rainCanvas.width = 320;
    this.rainCanvas.height = 240;
    this.rainCtx = this.rainCanvas.getContext('2d')!;
    this.rainTex = new THREE.CanvasTexture(this.rainCanvas);
    this.rainTex.colorSpace = THREE.SRGBColorSpace;
    D.push(this.rainTex);

    this.hijackCanvas = document.createElement('canvas');
    this.hijackCanvas.width = 320;
    this.hijackCanvas.height = 240;
    this.hijackCtx = this.hijackCanvas.getContext('2d')!;
    this.hijackTex = new THREE.CanvasTexture(this.hijackCanvas);
    this.hijackTex.colorSpace = THREE.SRGBColorSpace;
    D.push(this.hijackTex);

    this.flashMat = new THREE.MeshBasicMaterial({
      map: this.crtPlates[0].texture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    D.push(this.flashMat);
    const flashGeo = new THREE.PlaneGeometry(SCREEN_W, SCREEN_H);
    D.push(flashGeo);
    this.flashMesh = new THREE.Mesh(flashGeo, this.flashMat);
    this.flashMesh.position.set(SCREEN_C.x, SCREEN_C.y, SCREEN_C.z + 0.0094);
    this.flashMesh.visible = false;
    scene.add(this.flashMesh);

    // Ping-pong render targets for 1:18 live recursive camera behind Lotty
    const rtA = new THREE.WebGLRenderTarget(320, 240, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
    });
    const rtB = new THREE.WebGLRenderTarget(320, 240, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
    });
    this.recursiveRTs = [rtA, rtB];
    D.push(rtA, rtB);
    this.recursiveCam = new THREE.PerspectiveCamera(44, 4 / 3, 0.08, 36);
    this.recursiveCam.position.set(0.16, 1.34, 1.92);
    this.recursiveCam.lookAt(0, 1.03, 0.34);

    this.recursiveMat = new THREE.MeshBasicMaterial({
      map: rtA.texture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    D.push(this.recursiveMat);
    const recGeo = new THREE.PlaneGeometry(SCREEN_W, SCREEN_H);
    D.push(recGeo);
    this.recursiveMesh = new THREE.Mesh(recGeo, this.recursiveMat);
    this.recursiveMesh.position.set(SCREEN_C.x, SCREEN_C.y, SCREEN_C.z + 0.0102);
    this.recursiveMesh.visible = false;
    scene.add(this.recursiveMesh);
    // CRT glass sheen over everything
    const sheenTex = canvasTex(256, 192, (c) => {
      c.clearRect(0, 0, 256, 192);
      const g = c.createLinearGradient(0, 0, 256, 192);
      g.addColorStop(0, 'rgba(255,255,255,.20)');
      g.addColorStop(0.32, 'rgba(255,255,255,.05)');
      g.addColorStop(0.55, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(10,16,30,.10)');
      c.fillStyle = g; c.fillRect(0, 0, 256, 192);
    });
    D.push(sheenTex);
    const sheenMat = new THREE.MeshBasicMaterial({ map: sheenTex, transparent: true, depthWrite: false });
    D.push(sheenMat);
    const sheen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), sheenMat);
    D.push(sheen.geometry);
    sheen.position.set(SCREEN_C.x, SCREEN_C.y, SCREEN_C.z + 0.011);
    scene.add(sheen);

    // Slot drive, speakers, power — and no logo, ever
    h.box(scene, 0.2, 0.013, 0.012, dark, 0, 0.918, 0.156, 0.006);
    const speakerMat = h.mat(0xb0b0aa, 0.7);
    h.trackEnv!(speakerMat, 0.14);
    for (const s of [-1, 1]) {
      const sp = h.add(scene, new THREE.CylinderGeometry(0.026, 0.026, 0.008, 20),
        speakerMat, s * 0.185, 0.9, 0.154);
      sp.rotation.x = Math.PI / 2;
    }
    const pwr = h.add(scene, new THREE.CylinderGeometry(0.013, 0.013, 0.008, 16), bondi, 0.185, 0.862, 0.152);
    pwr.rotation.x = Math.PI / 2;
    const led = h.add(scene, new THREE.SphereGeometry(0.006, 10, 8),
      h.mat(0x39d353, 0.4, { emissive: 0x1fae3c, emissiveIntensity: 2 }), -0.185, 0.862, 0.156);
    led.castShadow = false;

    // Classic keyboard he will never touch, bondi puck mouse
    const keysTex = canvasTex(512, 176, (c) => {
      c.fillStyle = '#cfcfc9'; c.fillRect(0, 0, 512, 176);
      for (let r2 = 0; r2 < 5; r2++) {
        for (let i = 0; i < 15; i++) {
          const w = r2 === 4 && i === 5 ? 150 : 28;
          if (r2 === 4 && i > 5 && i < 10) continue;
          const x = 12 + i * 33 + (r2 % 2) * 6, y = 10 + r2 * 33;
          c.fillStyle = 'rgba(120,120,116,.9)';
          rr(c, x, y + 3, w, 27, 5); c.fill();
          const g = c.createLinearGradient(0, y, 0, y + 27);
          g.addColorStop(0, '#deded8'); g.addColorStop(1, '#bcbcb6');
          c.fillStyle = g;
          rr(c, x, y, w, 27, 5); c.fill();
          c.fillStyle = 'rgba(70,75,85,.75)';
          c.fillRect(x + 6, y + 6, 7, 2.4);
        }
      }
    });
    D.push(keysTex);
    const kb = new THREE.Group();
    kb.position.set(-0.03, 0.795, 0.315);
    kb.rotation.x = 0.055;
    scene.add(kb);
    h.box(kb, 0.47, 0.022, 0.175, h.bezelMat!, 0, 0, 0, 0.01);
    const keysMat = h.mat(0xdadcd6, 0.55, { map: keysTex });
    h.trackEnv!(keysMat, 0.15);
    const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.155), keysMat);
    D.push(keys.geometry);
    keys.rotation.x = -Math.PI / 2;
    keys.position.y = 0.0125;
    keys.receiveShadow = true;
    kb.add(keys);
    const puck = h.add(scene, new THREE.SphereGeometry(1, 24, 16), bondi, 0.36, 0.8, 0.32);
    puck.scale.set(0.037, 0.02, 0.037);
    const cordMat = h.mat(0x5a4a4c, 0.7);
    h.trackEnv!(cordMat, 0.08);
    for (const pts of [
      [new THREE.Vector3(-0.03, 0.8, 0.24), new THREE.Vector3(-0.14, 0.788, 0.14),
       new THREE.Vector3(-0.05, 0.788, 0.05), new THREE.Vector3(-0.1, 0.82, -0.02)],
      [new THREE.Vector3(0.36, 0.805, 0.29), new THREE.Vector3(0.3, 0.788, 0.16),
       new THREE.Vector3(0.36, 0.788, 0.06), new THREE.Vector3(0.22, 0.82, -0.02)],
    ]) {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0035, 6);
      D.push(g);
      const o = new THREE.Mesh(g, cordMat);
      o.castShadow = true;
      scene.add(o);
    }
  }

  // ------------------------------------------------- solitary restraint chair
  private buildChair(scene: THREE.Scene, h: H): void {
    const base = h.add(scene, new THREE.CylinderGeometry(0.36, 0.4, 0.045, 40), h.redRoom!, 0, 0.023, 1.14);
    base.scale.z = 1.12;
    h.add(scene, new THREE.CylinderGeometry(0.075, 0.11, 0.34, 24), h.redGloss!, 0, 0.22, 1.16);
    h.box(scene, 0.46, 0.07, 0.42, h.redRoom!, 0, 0.425, 1.12, 0.02);
    // Seat and back: molded, padded dark crimson
    h.box(scene, 0.6, 0.12, 0.56, h.redSoft!, 0, 0.5, 1.1, 0.05);
    const back = h.box(scene, 0.58, 0.62, 0.11, h.redSoft!, 0, 0.83, 1.42, 0.055);
    back.rotation.x = 0.07;
    const backShell = h.box(scene, 0.62, 0.66, 0.045, h.redGloss!, 0, 0.83, 1.485, 0.05);
    backShell.rotation.x = 0.07;
    for (const s of [-1, 1]) {
      const padM = h.box(scene, 0.17, 0.06, 0.58, h.redSoft!, s * 0.315, 0.885, 0.97, 0.028);
      padM.rotation.x = 0.06;
      h.box(scene, 0.05, 0.42, 0.09, h.redGloss!, s * 0.315, 0.66, 1.2, 0.015);
      h.box(scene, 0.05, 0.38, 0.07, h.redGloss!, s * 0.315, 0.68, 0.78, 0.015);
      h.box(scene, 0.025, 0.025, 0.5, h.chrome!, s * 0.315, 0.835, 0.97);
      for (const z of [0.78, 0.97, 1.16]) {
        const bolt = h.add(scene, new THREE.CylinderGeometry(0.013, 0.013, 0.02, 12), h.chrome!, s * 0.405, 0.885, z);
        bolt.rotation.z = Math.PI / 2;
      }
    }
    const leg = h.box(scene, 0.52, 0.5, 0.055, h.redSoft!, 0, 0.27, 0.8, 0.03);
    leg.rotation.x = -0.06;
    h.box(scene, 0.5, 0.03, 0.3, h.redRoom!, 0, 0.135, 0.66, 0.012);
    for (const s of [-1, 1]) {
      h.box(scene, 0.04, 0.04, 0.34, h.chrome!, s * 0.24, 0.1, 0.92);
    }
  }

  // ---------------------------------------------------------------- straps
  private buildStraps(scene: THREE.Scene, h: H): void {
    const D = this.disposables;
    const webTex = canvasTex(256, 64, (c) => {
      c.fillStyle = '#330a0f'; c.fillRect(0, 0, 256, 64);
      c.fillStyle = 'rgba(22,4,7,.92)';
      c.fillRect(0, 24, 256, 16);
      c.strokeStyle = 'rgba(110,28,34,.9)'; c.lineWidth = 2;
      c.setLineDash([7, 5]);
      for (const y of [7, 57]) {
        c.beginPath(); c.moveTo(0, y); c.lineTo(256, y); c.stroke();
      }
      c.setLineDash([]);
      c.fillStyle = 'rgba(72,14,20,.85)';
      c.fillRect(0, 0, 256, 3); c.fillRect(0, 61, 256, 3);
    }, true);
    D.push(webTex);
    const web = h.mat(0xffffff, 0.9, { map: webTex, side: THREE.DoubleSide });
    h.trackEnv!(web, 0.1);
    const pad = h.mat(0x2c070b, 0.95);
    h.trackEnv!(pad, 0.1);
    const buckleMetal = h.mat(0x4b4e56, 0.35, { metalness: 0.82 });
    h.trackEnv!(buckleMetal, 0.18);
    const buckle = (parent: THREE.Object3D, x: number, y: number, z: number, w = 0.075) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      h.box(g, w, 0.055, 0.016, h.chrome!, 0, 0, 0, 0.006);
      h.box(g, w * 0.72, 0.032, 0.02, buckleMetal, 0, 0, 0);
      h.box(g, 0.012, 0.05, 0.024, h.chrome!, 0, 0, 0);
      return g;
    };
    const band = (group: THREE.Group, radius: number, height: number, zScale: number) => {
      const b = h.add(group, new THREE.CylinderGeometry(radius, radius, height, 36, 1, true), web, 0, 0, 0);
      b.scale.z = zScale;
      for (const s of [-1, 1]) {
        const rim = h.add(group, new THREE.TorusGeometry(radius, 0.007, 8, 36), pad, 0, s * height / 2, 0);
        rim.rotation.x = Math.PI / 2;
        rim.scale.y = zScale;
      }
      buckle(group, 0, 0, -radius * zScale - 0.006);
      for (const s of [-1, 1]) {
        const a = h.box(group, 0.055, height * 0.8, 0.3, web, s * radius * 0.92, 0, 0.16);
        a.rotation.y = -s * 0.18;
      }
      scene.add(group);
    };
    band(this.chestStrap, 0.205, 0.09, 0.74);
    band(this.waistStrap, 0.196, 0.085, 0.78);
    this.frontStrap = h.box(scene, 0.068, 0.34, 0.014, web, 0, 0.85, 0.92);

    const cuff = (radius: number, len: number) => {
      const g = new THREE.Group();
      const p = h.add(g, new THREE.CylinderGeometry(radius, radius, len, 24, 1, true), pad, 0, 0, 0);
      p.rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) {
        const rim = h.add(g, new THREE.TorusGeometry(radius, 0.009, 8, 24), pad, 0, 0, s * len / 2);
        rim.castShadow = true;
      }
      const w = h.add(g, new THREE.CylinderGeometry(radius + 0.007, radius + 0.007, 0.04, 24, 1, true), web, 0, 0, 0);
      w.rotation.x = Math.PI / 2;
      const b = buckle(g, 0, radius + 0.014, 0, 0.06);
      b.rotation.x = Math.PI / 2;
      h.box(g, 0.045, 0.14, 0.012, web, 0, -radius - 0.055, 0);
      scene.add(g);
      return g;
    };
    this.cuffs = [cuff(0.062, 0.115), cuff(0.062, 0.115)];
    this.forearmStraps = [cuff(0.07, 0.08), cuff(0.07, 0.08)];
    this.shinStraps = [0, 1].map(() => {
      const g = new THREE.Group();
      const b = h.add(g, new THREE.CylinderGeometry(0.092, 0.092, 0.075, 24, 1, true), web, 0, 0, 0);
      b.scale.z = 0.88;
      buckle(g, 0, 0, -0.088, 0.065);
      h.box(g, 0.05, 0.06, 0.16, web, 0, 0, 0.12);
      scene.add(g);
      return g;
    });
  }

  // ------------------------------------------------------------- goop hose
  private buildHose(scene: THREE.Scene, h: H): void {
    const D = this.disposables;
    const outer = new THREE.MeshPhysicalMaterial({
      color: 0xd6f2f2, roughness: 0.18, transparent: true, opacity: 0.16,
      clearcoat: 1, clearcoatRoughness: 0.08, depthWrite: false, envMapIntensity: 0.25,
    });
    const core = new THREE.MeshPhysicalMaterial({
      color: 0x14b6c4, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25,
      emissive: 0x075866, emissiveIntensity: 0.65, envMapIntensity: 0.08,
    });
    this.hoseOuterMat = outer;
    this.hoseCoreMat = core;
    D.push(outer, core);
    this.hoseCore = new DynamicTube(core);
    this.hoseOuter = new DynamicTube(outer);
    this.hoseCore.mesh.castShadow = true;
    this.hoseOuter.mesh.renderOrder = 4;
    scene.add(this.hoseCore.mesh, this.hoseOuter.mesh);

    // Bubbles and data flecks riding inside the goop
    const fleckGeo = new THREE.SphereGeometry(1, 10, 8);
    D.push(fleckGeo);
    const fleckMats = [
      new THREE.MeshBasicMaterial({ color: 0xd8fbff }),
      new THREE.MeshBasicMaterial({ color: 0xffc46b }),
      new THREE.MeshBasicMaterial({ color: 0x7df0d4 }),
    ];
    fleckMats.forEach((m) => D.push(m));
    for (let i = 0; i < 30; i++) {
      const o = new THREE.Mesh(fleckGeo, fleckMats[i % 3]);
      o.frustumCulled = false;
      scene.add(o);
      this.flecks.push(o);
    }

    const bondiDark = h.mat(0x0a6d84, 0.25);
    h.trackEnv!(bondiDark, 0.2);
    const capMat = h.mat(0x280609, 0.95);
    h.trackEnv!(capMat, 0.06);
    const reliefMat = h.mat(0x1f242a, 0.55);
    h.trackEnv!(reliefMat, 0.08);

    const cap = h.add(this.connector, new THREE.CylinderGeometry(0.052, 0.058, 0.028, 24),
      capMat, 0, 0, 0.012);
    cap.rotation.x = Math.PI / 2;
    const housing = h.add(this.connector, new THREE.CylinderGeometry(0.047, 0.052, 0.075, 24),
      bondiDark, 0, 0, 0.062);
    housing.rotation.x = Math.PI / 2;
    const ring = h.add(this.connector, new THREE.TorusGeometry(0.052, 0.009, 10, 28), h.chrome!, 0, 0, 0.038);
    ring.castShadow = true;
    const relief = h.add(this.connector, new THREE.CylinderGeometry(0.037, 0.046, 0.07, 20),
      reliefMat, 0, 0, 0.13);
    relief.rotation.x = Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      h.add(this.connector, new THREE.TorusGeometry(0.043 - i * 0.002, 0.005, 8, 20),
        reliefMat, 0, 0, 0.105 + i * 0.018);
    }
    const led = h.add(this.connector, new THREE.SphereGeometry(0.007, 10, 8),
      h.mat(0x39d353, 0.4, { emissive: 0x1fae3c, emissiveIntensity: 2.2 }), 0, 0.052, 0.062);
    led.castShadow = false;
    scene.add(this.connector);

    const port = h.add(scene, new THREE.CylinderGeometry(0.055, 0.06, 0.05, 24), bondiDark, 0.245, 1.0, -0.04);
    port.rotation.z = Math.PI / 2;
    const portRing = h.add(scene, new THREE.TorusGeometry(0.055, 0.008, 10, 28), h.chrome!, 0.27, 1.0, -0.04);
    portRing.rotation.y = Math.PI / 2;
  }

  // ------------------------------------------------------------ butterflies
  private buildButterflies(scene: THREE.Scene): void {
    const D = this.disposables;
    const wingTex = canvasTex(160, 256, (c) => {
      c.clearRect(0, 0, 160, 256);
      drawButterflyGlyph(c, 3, 128, 122);
    });
    D.push(wingTex);
    // Slightly glossy, strictly non-emissive wings so they catch crisp screen glints
    // and fall back into complete darkness away from the CRT light.
    this.wingMat = new THREE.MeshPhysicalMaterial({
      map: wingTex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.24,
      metalness: 0.12,
      clearcoat: 0.58,
      clearcoatRoughness: 0.18,
      emissive: 0x000000,
      emissiveIntensity: 0,
      envMapIntensity: 0.12,
    });
    D.push(this.wingMat);
    const wingGeo = new THREE.PlaneGeometry(0.084, 0.134);
    wingGeo.rotateX(-Math.PI / 2);
    wingGeo.translate(0.042, 0, 0);
    D.push(wingGeo);
    const bodyGeo = new THREE.CapsuleGeometry(0.0062, 0.058, 4, 10);
    bodyGeo.rotateX(Math.PI / 2);
    D.push(bodyGeo);
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0x160f0c, roughness: 0.55, envMapIntensity: 0.08,
    });
    D.push(this.bodyMat);

    let seed = 1707;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const perches: [THREE.Vector3, number][] = [
      [new THREE.Vector3(0.13, 1.325, -0.1), 0.7],    // on the computer
      [new THREE.Vector3(-0.62, 0.795, 0.28), -0.5],  // table corner
      [new THREE.Vector3(0.66, 0.795, 0.2), 2.4],
      [new THREE.Vector3(-0.2, 1.155, 1.42), 3.4],    // chair back
      [new THREE.Vector3(-0.18, 1.305, 0.04), -1.1],  // CRT crown
      [new THREE.Vector3(0.32, 0.92, 0.74), 0.4],     // armrest tip
    ];
    const totalCount = 76;
    const perchedStart = totalCount - perches.length;
    for (let i = 0; i < totalCount; i++) {
      const group = new THREE.Group();
      const wingL = new THREE.Group();
      const wingR = new THREE.Group();
      const mr = new THREE.Mesh(wingGeo, this.wingMat);
      const ml = new THREE.Mesh(wingGeo, this.wingMat);
      ml.scale.x = -1;
      const shadowHero = i < 16 || i >= perchedStart;
      mr.castShadow = ml.castShadow = shadowHero;
      wingR.add(mr);
      wingL.add(ml);
      const body = new THREE.Mesh(bodyGeo, this.bodyMat);
      body.castShadow = shadowHero;
      group.add(wingL, wingR, body);
      const perched = i >= perchedStart;
      // Four organic flight families:
      // 0: screen beam corridor (passing between CRT & patient's face)
      // 1: tight orbit around patient, head & goop hose
      // 2: mid circuits over table, CRT & chair
      // 3: wide dark-room circuits emerging into light & back into shadow
      const family = i % 4;
      const center = family === 0
        ? new THREE.Vector3(0, 1.15, 0.56)
        : family === 1
          ? new THREE.Vector3(0.12, 1.32, 1.02)
          : family === 2
            ? new THREE.Vector3(0, 1.32, 0.28)
            : new THREE.Vector3(0, 1.65, 0.45);
      const radius = family === 0
        ? 0.22 + rand() * 0.24
        : family === 1
          ? 0.44 + rand() * 0.48
          : family === 2
            ? 0.85 + rand() * 0.85
            : 1.7 + rand() * 1.9;
      const b: Butterfly = {
        group, wingL, wingR,
        seed: rand() * 100,
        center: family === 1 ? new THREE.Vector3(0.14, 1.45, 1.05) : center,
        radius,
        height: family === 0 ? 0.18 + rand() * 0.34 : 0.24 + rand() * 0.65,
        speed: (0.22 + rand() * 0.34) * (i % 2 ? 1 : -1),
        phase: rand() * Math.PI * 2,
        flapHz: 2.5 + rand() * 2.5,
        perched,
        perchPos: perched ? perches[i - perchedStart][0] : new THREE.Vector3(),
        perchYaw: perched ? perches[i - perchedStart][1] : 0,
      };
      group.scale.setScalar(perched ? 1.05 : 0.72 + rand() * 0.62);
      scene.add(group);
      this.butterflies.push(b);
    }
  }

  private rebuildLabPlaques(assets: AssetStore): void {
    if (!this.retroKit) return;
    if (this.labPlaquesGroup) {
      this.extraGroup.remove(this.labPlaquesGroup);
    }
    this.labPlaquesGroup = addRealAlbumPlaques(
      this.extraGroup,
      [
        { x: Math.sin(0.05) * 6.95, y: 2.3, z: 0.35 + Math.cos(0.05) * 6.95, ry: Math.PI, size: 0.88 },
        { x: Math.sin(2.92) * 6.95, y: 2.3, z: 0.35 + Math.cos(2.92) * 6.95, ry: 0.22, size: 0.88 },
        { x: Math.sin(-1.12) * 6.95, y: 2.3, z: 0.35 + Math.cos(-1.12) * 6.95, ry: 2.02, size: 0.88 },
        { x: Math.sin(1.12) * 6.95, y: 2.3, z: 0.35 + Math.cos(1.12) * 6.95, ry: -2.02, size: 0.88 },
      ],
      assets,
      this.retroKit,
    );
  }

  onAssetsChanged(assets: AssetStore): void {
    this.videoMat.map = assets.videoTexture ?? this.fallbackTex;
    this.videoMat.needsUpdate = true;
    this.lotty.rebuildVisual(this.maxAniso);
    this.attachedSplat = null;
    this.attachSplatModifier();
    this.rebuildLabPlaques(assets);
  }

  update(song: SongState, dt: number, assets: AssetStore, cameraMode: CameraMode = 'sequence'): LensSettings {
    const t = song.time;
    const targetTex = assets.videoTexture ?? this.fallbackTex;
    if (this.videoMat.map !== targetTex) {
      this.videoMat.map = targetTex;
      this.videoMat.needsUpdate = true;
    }

    // Room deepens from rich nocturnal purple/crimson (0s) into moody navy-violet lab (78s), keeping retrofuturist lab depth visible
    const darkFactor = smoothstep(4, 78, t);
    const roomLit = lerp(1, 0.44, darkFactor);

    if (this.sceneRef.background instanceof THREE.Color) {
      this.sceneRef.background.copy(this._bgRed).lerp(this._bgBlack, darkFactor);
    }
    this.fogRef.color.copy(this._bgRed).lerp(this._bgBlack, darkFactor);
    this.fogRef.density = lerp(0.022, 0.032, darkFactor);

    this.hemi.intensity = 0.76 * roomLit;
    this.keyLight.intensity = 1.12 * roomLit;
    this.fillLight.intensity = 0.56 * lerp(1, 0.55, darkFactor);
    for (const al of this.labAccentLights) {
      al.light.intensity = al.baseInt * lerp(1, 0.56, darkFactor);
    }

    for (const r of this.roomFadeMats) {
      r.mat.color.copy(r.startColor).lerp(r.endColor, darkFactor);
      r.mat.envMapIntensity = lerp(r.startEnv, r.endEnv, darkFactor);
      if (r.startEmissive && r.startEmissiveInt !== undefined) {
        r.mat.emissive.copy(r.startEmissive).lerp(this._bgBlack, darkFactor * 0.65);
        r.mat.emissiveIntensity = r.startEmissiveInt * lerp(1, 0.45, darkFactor);
      }
    }
    for (const e of this.envScaledMats) {
      e.mat.envMapIntensity = lerp(e.baseEnv, e.baseEnv * 0.35, darkFactor);
    }
    for (const s of this.shadowMats) {
      s.mat.opacity = s.baseOp * lerp(1, 0.45, darkFactor);
    }
    this.wingMat.envMapIntensity = 0.14 * roomLit;
    this.bodyMat.envMapIntensity = 0.1 * roomLit;
    this.bondiMat.envMapIntensity = lerp(0.38, 0.14, darkFactor);
    this.hoseOuterMat.envMapIntensity = lerp(0.28, 0.12, darkFactor);
    this.hoseCoreMat.emissiveIntensity = 0.5 + song.climaxFactor * 0.35 + song.beatPulse * 0.2;

    const climax = song.climaxFactor;
    const strain = climax + song.surgeFactor * 0.6;
    const tremor = song.isSilence ? 0 : Math.sin(t * 23) * (0.25 + strain * 0.9);

    // Quiet, constrained: breathing, a small tremor, eyes on the one
    // screen, and a clean strain against the straps at 1:18.
    this.lotty.root.position.copy(ACTOR);
    this.lotty.root.rotation.y = Math.PI;
    this.lotty.setPose(
      {
        clipKind: 'standingIdle',
        clipPhaseOffset: 0.001,
        stripHorizontalRootMotion: true,
        seatedFactor: 1,
        armrestFactor: 1,
        torsoLeanDeg: 3 + strain * 5 + tremor * 0.4,
        torsoYawDeg: Math.sin(t * 0.21) * 2.5 * (1 - climax * 0.7),
        headPitchDeg: 4 - strain * 3 + song.valleyFactor * 5 + tremor * 0.5,
        headYawDeg: Math.sin(t * 0.27) * 5 * (1 - climax * 0.85),
        headRollDeg: song.valleyFactor * 3.5 + tremor * 0.4,
        eyeClosed: song.valleyFactor * 0.3 - climax * 0.25,
        browExpr: clamp01(0.18 + strain * 0.75),
        jawDeg: song.peakWindowFactor * 4,
        breath: song.isSilence ? 0 : 0.3 + song.beatPulse * 0.25 + strain * 0.3,
        shoulderBounce: strain * song.rawBeatPulse * 0.35,
      },
      song.isSilence ? 0 : dt,
    );
    this.attachSplatModifier();
    if (!this.lotty.isSplat) {
      const procEnv = lerp(0.24, 0.0, darkFactor);
      this.lotty.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial) {
          mesh.material.envMapIntensity = procEnv;
        }
      });
    }

    this.updateBodyAttachments(song);
    this.updateScreen(song, assets);
    this.updateRecursiveFeed(song);
    this.sampleScreenLight(song, dt, assets);
    this.updateButterflies(song);

    // Drive real Three.js CRT lights (hits procedural Lotty, furniture, straps, glossy butterfly wings)
    const screenLumBoost = (0.65 + this.smoothScreenLuma * 1.45) * (1.0 + 0.55 * darkFactor);
    const spotInt = 2.1 * screenLumBoost + climax * 1.15;
    this.screenSpot.color.copy(this.smoothScreenCol);
    this.screenSpot.intensity = spotInt;
    this.screenBounce.color.copy(this.smoothScreenCol);
    this.screenBounce.intensity = 0.82 * screenLumBoost + climax * 0.45;

    // Drive per-splat directional/distance screen reflection + dark-room ambient
    this.splatUniforms.uRoomAmbient.value.set(
      lerp(0.5, 0.01, darkFactor),
      lerp(0.18, 0.01, darkFactor),
      lerp(0.19, 0.012, darkFactor),
    );
    this.splatUniforms.uScreenColor.value.set(
      this.smoothScreenCol.r,
      this.smoothScreenCol.g,
      this.smoothScreenCol.b,
    );
    this.splatUniforms.uScreenIntensity.value = (1.15 + this.smoothScreenLuma * 2.15 + climax * 0.65)
      * lerp(0.85, 1.35, darkFactor);
    this.splatUniforms.uFacePos.value.copy(this._headPos);
    this.splatUniforms.uSpinePos.value.copy(this._spinePos);
    this.splatUniforms.uPelvisPos.value.copy(this._pelvisPos);

    // ---- the robotic arm (strictly inside the 5.85m holographic sphere with him)
    const a = THREE.MathUtils.degToRad(angleTrack(t, col(1)));
    let radius = track(t, col(2));
    const height = track(t, col(3));
    this._look.set(track(t, col(4)), track(t, col(5)), track(t, col(6)));
    let mm = track(t, col(7));
    if (cameraMode === 'one-take') {
      radius = Math.min(4.45, radius + 0.25);
      mm = lerp(mm, 29, 0.35);
    } else {
      radius = Math.min(4.45, radius);
    }
    this.camera.position.set(
      Math.sin(a) * radius,
      height,
      0.35 + Math.cos(a) * radius,
    );
    this.camera.lookAt(this._look);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._look),
      aperture: 0.06,
      exposure: 0.98,
    };
  }

  /**
   * Sample the actual screen composition (desktop + playing Raindrops video
   * + visible Monarch windows) at ~12 Hz, smooth exponentially so video cuts
   * and Monarch slides register vividly without strobing.
   */
  private sampleScreenLight(song: SongState, dt: number, assets: AssetStore): void {
    const t = song.time;
    const jumped = Math.abs(t - this.lastUpdateT) > 0.35;
    this.lastUpdateT = t;

    if (jumped || Math.abs(t - this.lastSampleTime) >= 0.08) {
      this.lastSampleTime = t;
      const ctx = this.sampleCtx;
      ctx.globalAlpha = 1;
      ctx.drawImage(this.desktopSampleCanvas, 0, 0);

      const vx = (WIN[0] / 640) * 32;
      const vy = (WIN[1] / 480) * 24;
      const vw = (WIN[2] / 640) * 32;
      const vh = (WIN[3] / 480) * 24;
      const vid = assets.videoElement;
      let drewVideo = false;
      if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        try {
          ctx.drawImage(vid, vx, vy, vw, vh);
          drewVideo = true;
        } catch {
          drewVideo = false;
        }
      }
      if (!drewVideo && this.fallbackTex?.image) {
        ctx.drawImage(this.fallbackTex.image as CanvasImageSource, vx, vy, vw, vh);
      }

      for (const pop of this.popups) {
        if (!pop.mesh.visible || pop.mat.opacity <= 0.02) continue;
        const img = (pop.mat.map as THREE.Texture | null)?.image as CanvasImageSource | undefined;
        if (!img) continue;
        const pw = (pop.mesh.scale.x / SCREEN_W) * 32;
        const ph = ((pop.mesh.scale.y * 0.75) / SCREEN_H) * 24;
        const cx = ((pop.mesh.position.x - SCREEN_C.x) / SCREEN_W + 0.5) * 32;
        const cy = (0.5 - (pop.mesh.position.y - SCREEN_C.y) / SCREEN_H) * 24;
        ctx.globalAlpha = pop.mat.opacity;
        ctx.drawImage(img, cx - pw * 0.5, cy - ph * 0.5, pw, ph);
      }
      if (this.currentFlashOpacity > 0.02 && this.currentFlashSource) {
        ctx.globalAlpha = clamp01(this.currentFlashOpacity);
        ctx.drawImage(this.currentFlashSource, 0, 0, 32, 24);
      }
      if (this.currentRecursiveOpacity > 0.02) {
        ctx.globalAlpha = clamp01(this.currentRecursiveOpacity);
        ctx.fillStyle = '#aeb6c4';
        ctx.fillRect(0, 0, 32, 24);
      }
      ctx.globalAlpha = 1;

      const data = ctx.getImageData(0, 0, 32, 24).data;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let wSum = 0;
      for (let y = 0; y < 24; y++) {
        const wy = 1 - Math.abs((y + 0.5) / 24 - 0.5) * 0.7;
        for (let x = 0; x < 32; x++) {
          const wx = 1 - Math.abs((x + 0.5) / 32 - 0.5) * 0.7;
          const w = wx * wy;
          const idx = (y * 32 + x) * 4;
          rSum += data[idx] * w;
          gSum += data[idx + 1] * w;
          bSum += data[idx + 2] * w;
          wSum += w;
        }
      }
      const inv = 1 / (wSum * 255);
      let r = rSum * inv;
      let g = gSum * inv;
      let b = bSum * inv;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // Modest chromatic contrast boost around luma so color cuts read cleanly
      r = clamp01(luma + (r - luma) * 1.32);
      g = clamp01(luma + (g - luma) * 1.32);
      b = clamp01(luma + (b - luma) * 1.32);
      this.targetScreenLuma = clamp01(luma);
      // Normalize hue vector so color & luminance scale cleanly without muddying skin
      const peak = Math.max(0.08, Math.max(r, g, b));
      this.targetScreenCol.setRGB(
        THREE.MathUtils.lerp(r / peak, r, 0.35),
        THREE.MathUtils.lerp(g / peak, g, 0.35),
        THREE.MathUtils.lerp(b / peak, b, 0.35),
        THREE.SRGBColorSpace,
      );
    }

    const alpha = jumped || dt <= 0 ? 1 : 1 - Math.exp(-9.5 * dt);
    this.smoothScreenCol.lerp(this.targetScreenCol, alpha);
    this.smoothScreenLuma = lerp(this.smoothScreenLuma, this.targetScreenLuma, alpha);
  }

  /**
   * Straps and hose, solved from the measured bones after the pose.
   * If the vsplat is not loaded the same points are estimated from the
   * seated procedural body, so the chair never reads empty or broken.
   */
  private updateBodyAttachments(song: SongState): void {
    const t = song.time;
    const bone = (name: string, fallback: THREE.Vector3, out: THREE.Vector3) =>
      this.lotty.getBoneWorldPosition(name, out) ?? out.copy(fallback);

    const head = bone('head', this._v3.set(0, 1.16, 1.1), this._headPos);
    const neck = bone('neck_01', this._v3.set(0, 1.08, 1.1), this._neckPos);
    const spine = bone('spine_03', this._v3.set(0, 0.94, 1.1), this._spinePos);
    const pelvis = bone('pelvis', this._v3.set(0, 0.58, 1.1), this._pelvisPos);

    // Chest and waist bands wrap the torso that is actually there
    this.chestStrap.position.set(spine.x, lerp(spine.y, neck.y, 0.42), spine.z + 0.01);
    this.waistStrap.position.set(pelvis.x, pelvis.y + 0.1, pelvis.z + 0.01);
    this.frontStrap.position.set(
      spine.x,
      (this.chestStrap.position.y + this.waistStrap.position.y) / 2,
      spine.z - 0.152,
    );
    this.frontStrap.scale.y = Math.max(
      0.4,
      Math.abs(this.chestStrap.position.y - this.waistStrap.position.y) / 0.34,
    );

    // Hands locked down: cuffs on the measured wrists, second straps
    // mid-forearm, tethers dropping to the armrest rails
    const sides = [
      { hand: 'hand_l', elbow: 'lowerarm_l', calf: 'calf_l', x: 0.375 },
      { hand: 'hand_r', elbow: 'lowerarm_r', calf: 'calf_r', x: -0.375 },
    ];
    sides.forEach((s, i) => {
      const hand = bone(s.hand, this._v3.set(s.x, 0.76, 0.78), new THREE.Vector3());
      const elbow = bone(s.elbow, this._v3.set(s.x, 0.78, 1.08), new THREE.Vector3());
      const calf = bone(s.calf, this._v3.set(s.x * 0.42, 0.5, 0.7), new THREE.Vector3());
      this.cuffs[i].position.set(hand.x, hand.y, hand.z + 0.045);
      this.forearmStraps[i].position.lerpVectors(elbow, hand, 0.42);
      this.forearmStraps[i].position.y += 0.004;
      // Shin strap below the measured knee, against the leg rest
      this.shinStraps[i].position.set(calf.x, Math.max(0.2, calf.y - 0.2), calf.z + 0.015);
      if (i === 0) {
        (window as unknown as { __white17?: object }).__white17 = {
          head: head.toArray(), neck: neck.toArray(), spine: spine.toArray(),
          pelvis: pelvis.toArray(), handL: hand.toArray(), elbowL: elbow.toArray(),
          calfL: calf.toArray(), splat: this.lotty.isSplat,
          thighL: this.lotty.getBoneWorldPosition('thigh_l', new THREE.Vector3())?.toArray(),
          footL: this.lotty.getBoneWorldPosition('foot_l', new THREE.Vector3())?.toArray(),
        };
      } else {
        const d = (window as unknown as { __white17?: Record<string, unknown> }).__white17;
        if (d) { d.handR = hand.toArray(); d.elbowR = elbow.toArray(); d.calfR = calf.toArray(); }
      }
    });

    // ---- the hose, really attached to him
    // Nape = measured head bone, eased toward the neck, on the skull's
    // back surface (he faces -Z, so the back of his head is +Z)
    this._nape.lerpVectors(head, neck, 0.22);
    this._nape.y += 0.018;
    this._nape.z += 0.098;
    this.connector.position.copy(this._nape);

    const sway = song.isSilence ? 0 : Math.sin(t * 0.7) * 0.012 * (1 + song.climaxFactor);
    const p = this.curvePts;
    p[0].set(this._nape.x, this._nape.y, this._nape.z + 0.145);
    p[1].set(this._nape.x + 0.12, this._nape.y + 0.035, this._nape.z + 0.4);
    p[2].set(0.5, 1.1 + sway, 1.82);
    p[3].set(0.87, 0.68 + sway * 1.6, 1.44);   // heavy sag, real weight
    p[4].set(0.94, 0.53 + sway, 0.72);
    p[5].set(0.68, 0.76, 0.12);
    p[6].set(0.29, 1.0, -0.04);                // the computer's port

    // Information goop, pumped from the computer into him: bulges ride
    // the exact curve on the song's rhythm, fatter and faster at 1:18
    const pump = t / 6.2 + 1.5 * smoothstep(71, 83, t) + 0.8 * smoothstep(190, 200, t);
    const amp = (0.72 + song.beatPulse * 0.45 + song.climaxFactor * 0.75 + song.surgeFactor * 0.4);
    const pulses = [0, 1, 2, 3].map((i) => 1 - ((pump + i / 4) % 1));
    const swell = (u: number) => {
      let s = 0;
      for (const q of pulses) {
        const d = (u - q) / 0.058;
        s += Math.exp(-d * d);
      }
      return s * amp * smoothstep(0, 0.05, u) * smoothstep(1, 0.95, u);
    };
    this.hoseCore.update(this.curve, (u) => 0.0245 + swell(u) * 0.016);
    this.hoseOuter.update(this.curve, (u) => 0.036 + swell(u) * 0.0105);

    // Bubbles and flecks in the goop, between core and hose wall
    this.flecks.forEach((f, i) => {
      const u = 1 - ((t / 7.4 + i / 30 + 1.5 * smoothstep(71, 83, t)) % 1);
      this.curve.getPoint(u, this._v);
      const a = i * 2.4 + t * 0.6;
      f.position.set(
        this._v.x + Math.cos(a) * 0.026,
        this._v.y + Math.sin(a) * 0.026,
        this._v.z + Math.sin(a * 1.7) * 0.014,
      );
      f.scale.setScalar(0.0045 + (i % 4) * 0.0016 + song.climaxFactor * 0.002);
    });
  }

  /**
   * 1:18 Live recursive self-feed: renders Scene 17 from behind Lotty into
   * alternating ping-pong render targets so the one CRT monitor shows him
   * strapped in watching himself (one frame inside the next).
   */
  private updateRecursiveFeed(song: SongState): void {
    const t = song.time;
    const recOp = smoothstep(77.2, 78.0, t) * (1 - smoothstep(82.4, 83.4, t));
    this.currentRecursiveOpacity = recOp;
    this.recursiveMesh.visible = recOp > 0.015;
    this.recursiveMat.opacity = recOp;
    if (!this.recursiveMesh.visible || !this.recursiveRTs) return;

    const jumped = Math.abs(t - this.lastRecursiveRender) > 0.35;
    if (!jumped && Math.abs(t - this.lastRecursiveRender) < 0.05) return;
    this.lastRecursiveRender = t;

    const readIdx = 1 - this.recursiveFlip;
    const writeIdx = this.recursiveFlip;
    this.recursiveMat.map = this.recursiveRTs[readIdx].texture;
    this.recursiveMat.needsUpdate = true;

    const prevTarget = this.rendererRef.getRenderTarget();
    const prevExposure = this.rendererRef.toneMappingExposure;
    this.rendererRef.toneMappingExposure = 1.12;
    this.rendererRef.setRenderTarget(this.recursiveRTs[writeIdx]);
    this.rendererRef.clear();
    this.rendererRef.render(this.sceneRef, this.recursiveCam);
    this.rendererRef.setRenderTarget(prevTarget);
    this.rendererRef.toneMappingExposure = prevExposure;
    this.recursiveFlip = readIdx;
  }

  /**
   * One-screen programming: XP desktop + actual Raindrops video early,
   * Monarch popups + accelerating clinical B&W sequences + actual *-bw.jpg stills
   * + rain-on-glass wipes + 1:18 recursive feed + Max Headroom hijack in darkness.
   * Every image lives inside the one CRT screen only.
   */
  private updateScreen(song: SongState, assets: AssetStore): void {
    const t = song.time;
    const stills = assets.monarchStills;
    const inRecursive = t >= 77.2 && t < 83.4;
    const inMaxHeadroom = t >= 93.5 && t < 98.4;

    const clock = t / 7 + 2.6 * smoothstep(71, 83, t) + 1.3 * smoothstep(190, 200, t);
    const active =
      inRecursive || inMaxHeadroom
        ? 0
        : 2.2 +
          song.firstLiftFactor * 1.1 +
          song.climaxFactor * 2.4 +
          song.surgeFactor * 1.4 -
          song.valleyFactor * 1.1;

    const slots: [number, number, number][] = [
      [-0.112, 0.072, 0.138], [0.118, 0.078, 0.128], [-0.118, -0.068, 0.124],
      [0.122, -0.062, 0.142], [-0.02, 0.092, 0.112], [-0.045, -0.092, 0.118],
      [0.075, 0.012, 0.152], [-0.082, 0.004, 0.134],
    ];

    this.popups.forEach((pop, i) => {
      if (inRecursive || inMaxHeadroom) {
        pop.mesh.visible = false;
        pop.mat.opacity = 0;
        return;
      }
      if (i === 4) {
        // Monarch emblem popup swelling as the tension rises & in the quiet valley
        const k = clamp01(song.climaxFactor * 0.85 + song.surgeFactor * 0.55 + song.valleyFactor * 0.38);
        pop.mat.map = this.monarchTex[0];
        pop.mat.opacity = k;
        pop.mesh.visible = k > 0.02;
        const s = lerp(0.14, 0.21, k);
        pop.mesh.scale.set(s, s, 1);
        pop.mesh.position.x = SCREEN_C.x + 0.018;
        pop.mesh.position.y = SCREEN_C.y + 0.008;
        return;
      }
      const local = clock + i * 0.41;
      const step = Math.floor(local);
      const frac = local - step;
      // Mix Monarch painted windows + real loaded *-bw.jpg stills inside floating windows after 20s
      const useRealStill = t >= 20 && stills.length > 0 && (step + i) % 3 === 0;
      const targetMap: THREE.Texture = useRealStill
        ? stills[((step + i * 3) % stills.length + stills.length) % stills.length].texture
        : this.monarchTex[((step * 3 + i * 2 + 1) % 9 + 9) % 9];
      if (pop.mat.map !== targetMap) {
        pop.mat.map = targetMap;
        pop.mat.needsUpdate = true;
      }
      const slot = slots[((step + i * 3) % 8 + 8) % 8];
      const fade = smoothstep(0, 0.1, frac) * (1 - smoothstep(0.9, 1, frac));
      pop.mat.opacity = fade * clamp01(active - i);
      pop.mesh.visible = pop.mat.opacity > 0.02;
      const s = slot[2] * (1 + song.climaxFactor * 0.22) * (0.92 + fade * 0.08);
      pop.mesh.scale.set(s, s, 1);
      pop.mesh.position.x = SCREEN_C.x + slot[0] + Math.sin(t * 0.4 + i * 2.1) * 0.004;
      pop.mesh.position.y = SCREEN_C.y + slot[1] + Math.cos(t * 0.33 + i * 1.7) * 0.003;
    });

    // Full-screen B&W flash / Rain-on-glass / Max Headroom Hijack layer
    if (inRecursive) {
      this.flashMesh.visible = false;
      this.flashMat.opacity = 0;
      this.currentFlashOpacity = 0;
      this.currentFlashSource = null;
    } else if (inMaxHeadroom) {
      drawMaxHeadroomHijack(this.hijackCtx, 320, 240, t);
      this.hijackTex.needsUpdate = true;
      if (this.flashMat.map !== this.hijackTex) {
        this.flashMat.map = this.hijackTex;
        this.flashMat.needsUpdate = true;
      }
      const fadeEdge = smoothstep(93.5, 93.75, t) * (1 - smoothstep(98.1, 98.4, t));
      this.flashMat.opacity = 0.96 * fadeEdge;
      this.flashMesh.visible = this.flashMat.opacity > 0.02;
      this.currentFlashOpacity = this.flashMat.opacity;
      this.currentFlashSource = this.hijackCanvas;
    } else {
      // Progressive programming cadence: gentle early -> dense climax barrage -> quiet valley/end
      const rateHz =
        t < 18
          ? 0.65
          : t < 46
            ? 1.5
            : t < 77.2
              ? 4.6 + smoothstep(46, 77, t) * 4.2
              : t < 126
                ? 4.2 - smoothstep(84, 126, t) * 2.6
                : t < 188
                  ? 0.65
                  : t < 201
                    ? 2.8
                    : 0.55;

      const phase = t * rateHz;
      const step = Math.floor(phase);
      const frac = phase - step;

      // Rain on glass transitions occupy the tail of bursts
      const isRainSlice = frac > 0.72 && t >= 12;
      let op = 0;
      if (t < 12) {
        op = 0;
      } else if (t < 24) {
        op = frac < 0.35 ? 0.32 * smoothstep(12, 24, t) : 0;
      } else if (t < 46) {
        op = frac < 0.52 ? 0.62 : isRainSlice ? 0.42 : 0.14;
      } else if (t < 77.2) {
        op = isRainSlice ? 0.78 : 0.94;
      } else if (t < 126) {
        op = isRainSlice ? 0.62 : lerp(0.88, 0.38, smoothstep(84, 126, t));
      } else if (t < 188) {
        // Quiet valley: occasional whispered rain/monarch flash, video mostly visible
        op = step % 4 === 0 && frac < 0.42 ? 0.36 : 0;
      } else if (t < 201) {
        op = frac < 0.65 ? 0.72 : 0.35;
      } else {
        // Clean ending: video + subtle rain/butterfly only
        op = isRainSlice && step % 3 === 0 ? 0.2 : 0;
      }

      if (op > 0.02) {
        if (isRainSlice) {
          drawRainOnGlass(this.rainCtx, 320, 240, t);
          this.rainTex.needsUpdate = true;
          if (this.flashMat.map !== this.rainTex) {
            this.flashMat.map = this.rainTex;
            this.flashMat.needsUpdate = true;
          }
          this.currentFlashSource = this.rainCanvas;
        } else {
          // Pick sequence-aware clinical plate OR actual loaded *-bw.jpg still
          // Early (<24): childhood/monarch; Mid-rise (24..52): Columbine/Towers/Clinical/Propaganda/Stills;
          // Peak build (52..77.2): All categories + all real *-bw.jpg stills + Room flashbacks + Da Hip Hop Witch
          const pool = this.selectPlatesForTime(t);
          const mixRealStills = stills.length > 0 && t >= 22 && (step % 3 === 1 || (t >= 54 && step % 2 === 1));
          if (mixRealStills) {
            const still = stills[(step * 7) % stills.length];
            if (this.flashMat.map !== still.texture) {
              this.flashMat.map = still.texture;
              this.flashMat.needsUpdate = true;
            }
            this.currentFlashSource = still.image;
          } else {
            const plate = pool[(step * 5 + Math.floor(t * 0.5)) % pool.length];
            if (this.flashMat.map !== plate.texture) {
              this.flashMat.map = plate.texture;
              this.flashMat.needsUpdate = true;
            }
            this.currentFlashSource = plate.canvas;
          }
        }
        this.flashMat.opacity = op;
        this.flashMesh.visible = true;
        this.currentFlashOpacity = op;
      } else {
        this.flashMesh.visible = false;
        this.flashMat.opacity = 0;
        this.currentFlashOpacity = 0;
        this.currentFlashSource = null;
      }
    }

    const g = 0.94 + song.intensity * 0.1;
    this.videoMat.color.setScalar(g);
  }

  private selectPlatesForTime(t: number): CrtPlate[] {
    if (t < 28) {
      const early = this.crtPlates.filter((p) => p.category === 'childhood' || p.category === 'monarch');
      return early.length ? early : this.crtPlates;
    }
    if (t < 48) {
      const mid = this.crtPlates.filter(
        (p) => p.category === 'columbine' || p.category === 'clinical' || p.category === 'propaganda' || p.category === 'monarch',
      );
      return mid.length ? mid : this.crtPlates;
    }
    return this.crtPlates;
  }

  private butterflyPos(b: Butterfly, t: number, out: THREE.Vector3): void {
    const a = b.phase + t * b.speed;
    const r = b.radius * (1 + Math.sin(t * 0.37 + b.seed) * 0.2);
    out.set(
      b.center.x + Math.sin(a) * r + Math.sin(t * 0.9 + b.seed * 3) * 0.09,
      b.center.y + Math.sin(t * 0.53 + b.seed * 2) * b.height
        + Math.sin(t * b.flapHz * Math.PI * 2 + b.seed) * 0.018,
      b.center.z + Math.cos(a) * r * 0.86 + Math.cos(t * 0.77 + b.seed) * 0.09,
    );
  }

  private updateButterflies(song: SongState): void {
    const t = song.time;
    // More alive at 1:18 without a step in the paths: time itself
    // runs a little faster through the climax and the surge
    const te = t + 3.2 * smoothstep(72, 83, t) + 1.4 * smoothstep(190, 200, t);
    for (const b of this.butterflies) {
      if (b.perched) {
        b.group.position.copy(b.perchPos);
        b.group.rotation.set(0, b.perchYaw, 0);
        const open = 0.92 + Math.sin(t * 0.8 + b.seed) * 0.22
          - song.climaxFactor * Math.abs(Math.sin(t * 6 + b.seed)) * 0.4;
        b.wingR.rotation.z = open;
        b.wingL.rotation.z = -open;
        continue;
      }
      this.butterflyPos(b, te, this._v);
      this.butterflyPos(b, te + 0.14, this._v2);
      b.group.position.copy(this._v);
      this._v2.sub(this._v);
      b.group.rotation.order = 'YXZ';
      b.group.rotation.y = Math.atan2(-this._v2.x, -this._v2.z);
      b.group.rotation.x = THREE.MathUtils.clamp(-this._v2.y * 3.2, -0.55, 0.55);
      b.group.rotation.z = Math.sin(te * 0.6 + b.seed) * 0.22;
      const glide = 0.5 + 0.5 * Math.sin(te * 0.31 + b.seed * 2);
      const flap = Math.sin(te * b.flapHz * Math.PI * 2 + b.seed)
        * (0.3 + glide * 0.85 + song.climaxFactor * 0.25);
      b.wingR.rotation.z = flap + 0.1;
      b.wingL.rotation.z = -flap - 0.1;
    }
  }

  dispose(): void {
    this.attachedSplat?.setColorModifier(null);
    this.attachedSplat = null;
    this.hoseOuter.dispose();
    this.hoseCore.dispose();
    this.retroKit?.dispose();
    this.retroKit = null;
    this.extraGroup.clear();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
