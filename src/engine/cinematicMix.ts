import { CameraMode, CrashZoomEvent, evaluateCrashZoomMultiplier } from './cinematicDirector';
import {
  BAR_INTERVAL,
  SCENES,
  SceneId,
  TOTAL_DURATION,
} from './songMap';

export interface MixCut {
  index: number;
  startBar: number;
  endBar: number;
  startSec: number;
  endSec: number;
  sceneId: SceneId;
  sceneTitle: string;
  cameraMode: CameraMode;
  role: 'establish' | 'verse' | 'lift' | 'build' | 'climax' | 'chorus' | 'valley' | 'surge' | 'outro';
  note: string;
  officeZooms?: CrashZoomEvent[];
}

export interface CinematicMixPlan {
  seed: number;
  cuts: MixCut[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

const SCENE_TITLE_MAP: Record<SceneId, string> = Object.fromEntries(
  SCENES.map((s) => [s.id, s.title]),
) as Record<SceneId, string>;

// Section bar ranges aligned to songMap.ts (99 BPM, 94 bars = 227.83s)
const TOTAL_BARS = 94;

// Anchor rooms that return like a musical chorus (each visit shifts framing)
const CHORUS_ANCHORS: readonly SceneId[] = [17, 2, 16, 3, 22, 23, 1];

// Comedy / narrative demonstration scenes given breathing room in verses
const VERSE_FAVORITES: readonly SceneId[] = [27, 25, 23, 22, 18, 19, 20, 21, 14, 11, 8, 15];

// High-intensity / visceral / surreal scenes for build & 1:18 climax
const PEAK_FAVORITES: readonly SceneId[] = [26, 25, 17, 23, 2, 16, 4, 5, 6, 7, 9, 12, 22];

// Contemplative / haunting scenes for the 2:06-2:54 valley
const VALLEY_FAVORITES: readonly SceneId[] = [13, 10, 17, 23, 14, 9, 1, 2, 22];

interface BarSlot {
  startBar: number;
  endBar: number;
  role: MixCut['role'];
  lockedSceneId?: SceneId;
  lockedMode?: CameraMode;
}

function buildSectionBarSlots(rng: () => number): BarSlot[] {
  const slots: BarSlot[] = [];
  const pushSpan = (
    from: number,
    to: number,
    lengths: readonly number[],
    role: MixCut['role'],
  ) => {
    let cur = from;
    while (cur < to) {
      const rem = to - cur;
      const pick = lengths[Math.floor(rng() * lengths.length)];
      let len = Math.min(rem, pick);
      if (rem - len > 0 && rem - len < 2) {
        len = rem; // absorb tiny remainder so no <2-bar throwaway sliver exists
      }
      slots.push({ startBar: cur, endBar: cur + len, role });
      cur += len;
    }
  };

  // Intro (0..5 = 0..12.1s): wide establish
  pushSpan(0, 5, [2, 3], 'establish');
  // Verse 1 (5..18 = 12.1..43.6s): bars 9..12 (21.82..29.09s) locked to Scene 2 for synced lyrics
  pushSpan(5, 9, [2], 'verse');
  slots.push({ startBar: 9, endBar: 12, role: 'verse', lockedSceneId: 2, lockedMode: 'sequence' });
  pushSpan(12, 18, [2, 3], 'verse');
  // First lift (18..21 = 43.6..50.9s)
  pushSpan(18, 21, [3], 'lift');
  // Build (21..30 = 50.9..72.7s): tighter 2-bar rhythmic cuts
  pushSpan(21, 30, [2, 2, 3], 'build');
  // 1:18 Climax (30..34 = 72.7..82.4s): 2+2 or 1.5+2.5 peak punches (min 1.5 bars = 3.64s)
  slots.push({ startBar: 30, endBar: 32, role: 'climax' });
  slots.push({ startBar: 32, endBar: 34, role: 'climax' });
  // Post-climax / Verse 2 (34..52 = 82.4..126.1s): chorus + varied rooms
  pushSpan(34, 52, [2, 3], 'chorus');
  // Valley (52..72 = 126.1..174.5s): air & longer takes (3-4 bars)
  pushSpan(52, 72, [3, 4], 'valley');
  // Rebuild & 3:15 Surge (72..84 = 174.5..203.6s)
  pushSpan(72, 80, [2, 3], 'build');
  pushSpan(80, 84, [2], 'surge');
  // Outro (84..94 = 203.6..227.83s): breathing close onto final resonant image
  slots.push({ startBar: 84, endBar: 88, role: 'outro' });
  slots.push({ startBar: 88, endBar: TOTAL_BARS, role: 'outro' });

  return slots;
}

/**
 * Generates a deterministic, directed music-video edit across all 23 scenes.
 * Same seed always produces the exact same MixCut[] sequence.
 */
export function generateCinematicMix(seed: number): CinematicMixPlan {
  const rng = mulberry32(seed);
  const slots = buildSectionBarSlots(rng);

  // Pick 3 primary chorus anchors for this seed (always includes Monarch 17 or Door 16 + 2 others)
  const anchors = shuffleWithRng(CHORUS_ANCHORS, rng).slice(0, 3);
  const allScenes: SceneId[] = SCENES.map((s) => s.id);
  const unplaced = new Set<SceneId>(allScenes);

  const visitCount = new Map<SceneId, number>();
  const lastMode = new Map<SceneId, CameraMode>();
  const cuts: MixCut[] = [];

  const pickSceneForSlot = (slotIdx: number, slot: BarSlot): SceneId => {
    if (slot.lockedSceneId !== undefined) return slot.lockedSceneId;
    const role = slot.role;
    const prevScene = cuts.length > 0 ? cuts[cuts.length - 1].sceneId : null;
    const prevPrevScene = cuts.length > 1 ? cuts[cuts.length - 2].sceneId : null;
    const nextLockedScene = slots[slotIdx + 1]?.lockedSceneId ?? null;
    const remainingSlots = slots.length - slotIdx;

    // Guarantee every single scene 1..25 appears cleanly before running out of slots
    if (unplaced.size >= remainingSlots - 1) {
      const candidates = shuffleWithRng(Array.from(unplaced), rng).filter(
        (id) => id !== prevScene && id !== nextLockedScene,
      );
      if (candidates.length > 0) return candidates[0];
      return Array.from(unplaced)[0];
    }

    let pool: readonly SceneId[];
    if (role === 'establish') pool = [28, 26, 24, 25, 27, 1, 2, 17, 3, 22, 23];
    else if (role === 'verse') pool = VERSE_FAVORITES;
    else if (role === 'lift') pool = [anchors[0], 17, 16, 2, 22, 23];
    else if (role === 'climax') pool = [17, 26, 23, 2, 16, 22, 9];
    else if (role === 'surge') pool = [anchors[1], 17, 23, 7, 15, 22];
    else if (role === 'valley') pool = VALLEY_FAVORITES;
    else if (role === 'outro') pool = [27, anchors[0], 17, 23, 16, 2, 22];
    else if (role === 'chorus' && slotIdx % 2 === 0) pool = anchors;
    else pool = PEAK_FAVORITES;

    // Prefer unplaced scenes matching role affinity first, then chorus return, then balanced least-visited
    const unplacedInPool = shuffleWithRng(
      pool.filter((id) => unplaced.has(id) && id !== prevScene && id !== nextLockedScene),
      rng,
    );
    if (unplacedInPool.length > 0) {
      return unplacedInPool[0];
    }

    if (unplaced.size > 0 && (role === 'verse' || role === 'build' || role === 'chorus')) {
      const anyUnplaced = shuffleWithRng(Array.from(unplaced), rng).filter(
        (id) => id !== prevScene && id !== nextLockedScene,
      );
      if (anyUnplaced.length > 0) return anyUnplaced[0];
    }

    const eligible = shuffleWithRng(
      pool.filter((id) => id !== prevScene && id !== prevPrevScene && id !== nextLockedScene),
      rng,
    );
    if (eligible.length > 0) {
      eligible.sort((a, b) => (visitCount.get(a) ?? 0) - (visitCount.get(b) ?? 0));
      return eligible[0];
    }
    const fallback = shuffleWithRng(
      allScenes.filter((id) => id !== prevScene && id !== nextLockedScene),
      rng,
    );
    return fallback[0] ?? 17;
  };

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const sceneId = pickSceneForSlot(i, slot);
    unplaced.delete(sceneId);
    const visits = visitCount.get(sceneId) ?? 0;
    visitCount.set(sceneId, visits + 1);

    // Never repeat identical framing approach twice on chorus return
    let cameraMode: CameraMode;
    if (slot.lockedMode) {
      cameraMode = slot.lockedMode;
    } else {
      const prevSceneMode = lastMode.get(sceneId);
      if (prevSceneMode) {
        cameraMode = prevSceneMode === 'sequence' ? 'one-take' : 'sequence';
      } else if (slot.role === 'establish' || slot.role === 'valley' || slot.role === 'outro') {
        cameraMode = rng() > 0.45 ? 'one-take' : 'sequence';
      } else {
        cameraMode = 'sequence';
      }
    }
    lastMode.set(sceneId, cameraMode);

    const startSec = slot.startBar * BAR_INTERVAL;
    const endSec =
      slot.endBar >= TOTAL_BARS ? TOTAL_DURATION : slot.endBar * BAR_INTERVAL;

    const note =
      visits > 0
        ? `Chorus return #${visits + 1} (${cameraMode})`
        : slot.role === 'climax'
          ? '1:18 Peak cut'
          : slot.role === 'valley'
            ? 'Valley breathe'
            : slot.role === 'outro'
              ? 'Closing frame'
              : `${slot.role} (${cameraMode})`;

    const comedyZoomPool = new Set<SceneId>([8, 11, 14, 15, 18, 19, 20, 21, 22, 23]);
    const highComedy = new Set<SceneId>([22, 23, 14, 19, 20]);
    let officeZooms: CrashZoomEvent[] | undefined;
    const cutDur = endSec - startSec;
    if (
      comedyZoomPool.has(sceneId) &&
      cutDur >= 3.2 &&
      rng() < (highComedy.has(sceneId) ? 0.72 : 0.45)
    ) {
      const offset = Math.min(cutDur * 0.42, 0.9 + rng() * 1.1);
      const holdSec = Math.max(0.85, Math.min(1.65, cutDur - offset - 0.85));
      officeZooms = [
        {
          atSec: startSec + offset,
          mult: 1.85 + rng() * 0.55,
          inSec: 0.3,
          holdSec,
          outSec: 0.42,
        },
      ];
    }

    cuts.push({
      index: i,
      startBar: slot.startBar,
      endBar: slot.endBar,
      startSec,
      endSec,
      sceneId,
      sceneTitle: SCENE_TITLE_MAP[sceneId],
      cameraMode,
      role: slot.role,
      note: officeZooms ? `${note} · Office zoom` : note,
      officeZooms,
    });
  }

  return { seed, cuts };
}

export function evaluateMixZoomAt(cut: MixCut, timeSec: number): number {
  if (!cut.officeZooms || cut.officeZooms.length === 0) return 1;
  return evaluateCrashZoomMultiplier(timeSec, cut.officeZooms);
}

export function evaluateMixAt(
  plan: CinematicMixPlan,
  timeSec: number,
): { cut: MixCut; nextCut: MixCut | null; timeUntilNext: number } {
  const t = Math.max(0, Math.min(TOTAL_DURATION, timeSec));
  for (let i = 0; i < plan.cuts.length; i++) {
    const c = plan.cuts[i];
    if (t < c.endSec || i === plan.cuts.length - 1) {
      const nextCut = i + 1 < plan.cuts.length ? plan.cuts[i + 1] : null;
      return {
        cut: c,
        nextCut,
        timeUntilNext: nextCut ? Math.max(0, c.endSec - t) : 999,
      };
    }
  }
  const fallback = plan.cuts[0];
  return { cut: fallback, nextCut: plan.cuts[1] ?? null, timeUntilNext: 999 };
}

export function nextMixSeed(currentSeed: number): number {
  return ((currentSeed * 1664525 + 1013904223) >>> 0) % 9000 + 1000;
}
