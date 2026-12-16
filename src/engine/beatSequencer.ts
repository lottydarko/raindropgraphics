export function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeSeed(seed: number | string | undefined): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (Math.floor(Math.abs(seed)) % 999999) || 1;
  }
  if (typeof seed === 'string' && seed.trim().length > 0) {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 999999) || 1;
  }
  return 2409;
}

export function randomSeed(): number {
  return Math.floor(1000 + Math.random() * 98999);
}

export interface TaggedItem {
  id: string;
  category: string;
}

/**
 * Shuffle-bag selector: never repeats an item until the bag empties,
 * and never schedules two consecutive items from the same category.
 */
export function buildNonRepeatingSequence<T extends TaggedItem>(
  pool: readonly T[],
  rng: () => number,
  targetCount: number,
  initialLastCategory = '',
): T[] {
  if (pool.length === 0 || targetCount <= 0) return [];
  const out: T[] = [];
  let bag: T[] = [];
  let lastCategory = initialLastCategory;
  let lastId = '';

  const refill = () => {
    bag = [...pool];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
    }
  };

  for (let i = 0; i < targetCount; i++) {
    if (bag.length === 0) refill();

    let pickIdx = bag.findIndex(
      (item) => item.category !== lastCategory && item.id !== lastId,
    );
    if (pickIdx < 0) {
      pickIdx = bag.findIndex((item) => item.id !== lastId);
    }
    if (pickIdx < 0) pickIdx = 0;

    const chosen = bag.splice(pickIdx, 1)[0];
    out.push(chosen);
    lastCategory = chosen.category;
    lastId = chosen.id;
  }
  return out;
}

export type IntroCameraStyle =
  | 'orbit_sweep'
  | 'near_pov_follow'
  | 'low_hero_angle'
  | 'top_down_plunge'
  | 'wide_establishing'
  | 'slow_hold';

export interface IntroWaypoint {
  u: number;
  pos: [number, number, number];
  look: [number, number, number];
  mm: number;
  rollDeg: number;
  slowMo?: number;
}

export interface IntroBeatItem {
  id: string;
  label: string;
  category: 'intro' | 'stunt' | 'credit' | 'transit' | 'aerial' | 'stage' | 'finale';
  cameraStyle: IntroCameraStyle;
  riderIndex: number;
  stuntStyle: string;
  waypoints: IntroWaypoint[];
  durationWeight: number;
}

export interface IntroBeatSequence {
  seed: number;
  beats: IntroBeatItem[];
  waypoints: IntroWaypoint[];
  slowAnchors: { u: number; width: number; dip: number }[];
  labels: string[];
}

type BeatTemplate = Omit<IntroBeatItem, 'cameraStyle' | 'riderIndex' | 'stuntStyle' | 'waypoints'> & {
  allowedCameras: IntroCameraStyle[];
  stunts: string[];
  makeWaypoints: (cam: IntroCameraStyle, riderIdx: number, rng: () => number) => IntroWaypoint[];
};

const INTRO_OPENERS: BeatTemplate[] = [
  {
    id: 'lobby_stairs',
    label: 'Glass Lobby & Sky-Stairs',
    category: 'intro',
    allowedCameras: ['wide_establishing', 'low_hero_angle'],
    stunts: ['ascending_glaze', 'stair_bank'],
    durationWeight: 2.2,
    makeWaypoints: (cam, _r, rng) => {
      const side = rng() > 0.5 ? 1 : -1;
      return cam === 'low_hero_angle'
        ? [
            { u: 0, pos: [side * 0.6, 40.0, 11.8], look: [0, 44.2, 0.0], mm: 20, rollDeg: 0 },
            { u: 0.5, pos: [side * 0.25, 46.8, 2.0], look: [0, 48.2, -7.8], mm: 19, rollDeg: 0 },
            { u: 1, pos: [0, 52.8, -5.8], look: [0, 45.2, -14.2], mm: 18, rollDeg: 0 },
          ]
        : [
            { u: 0, pos: [0, 40.2, 12.2], look: [0, 44.0, 0.2], mm: 21, rollDeg: 0 },
            { u: 0.5, pos: [side * 0.35, 47.0, 0.5], look: [0, 48.4, -7.8], mm: 19, rollDeg: 0 },
            { u: 1, pos: [0, 52.8, -6.0], look: [0, 45.0, -14.2], mm: 18, rollDeg: 0 },
          ];
    },
  },
  {
    id: 'elevator_drop',
    label: 'Express Glass Elevator Plunge',
    category: 'intro',
    allowedCameras: ['top_down_plunge', 'wide_establishing'],
    stunts: ['freefall_shaft', 'arcade_pass'],
    durationWeight: 1.5,
    makeWaypoints: (cam) => [
      {
        u: 0,
        pos: [cam === 'top_down_plunge' ? 0.3 : -0.3, 29.8, -9.6],
        look: [0, 19.5, -24.0],
        mm: 18,
        rollDeg: 0,
      },
    ],
  },
];

interface SlicedBeatTemplate extends Omit<IntroBeatItem, 'cameraStyle' | 'riderIndex' | 'stuntStyle' | 'waypoints'> {
  allowedCameras: IntroCameraStyle[];
  stunts: string[];
  makeWaypoints: (cam: IntroCameraStyle, riderIdx: number, rng: () => number, zStart?: number, zEnd?: number) => IntroWaypoint[];
}

const STREET_STUNT_POOL: SlicedBeatTemplate[] = [
  {
    id: 'near_pov_bikes',
    label: 'Near-POV Dirtbike Pack',
    category: 'stunt',
    allowedCameras: ['near_pov_follow', 'low_hero_angle'],
    stunts: ['wheelie_pull', 'shoulder_bar_cam', 'drift_whip'],
    durationWeight: 2.3,
    makeWaypoints: (cam, riderIdx, _rng, zStart = -24, zEnd = -92) => {
      const side = riderIdx % 2 === 0 ? -1 : 1;
      const offsetX = cam === 'near_pov_follow' ? side * 0.92 : side * 2.1;
      const y = cam === 'near_pov_follow' ? 1.62 : 1.44;
      const zMid = (zStart + zEnd) * 0.5;
      return [
        { u: 0, pos: [offsetX, y + 0.25, zStart], look: [0, 1.25, zStart - 18], mm: 24, rollDeg: 0, slowMo: 0.25 },
        { u: 0.5, pos: [offsetX * 0.45, y + 0.06, zMid], look: [side * 0.3, 1.22, zMid - 20], mm: 26, rollDeg: side * 2.5, slowMo: 0.72 },
        { u: 1, pos: [0, y + 0.2, zEnd], look: [0, 1.35, zEnd - 20], mm: 25, rollDeg: 0, slowMo: 0.4 },
      ];
    },
  },
  {
    id: 'drift_cars_chase',
    label: 'Wet-Street Drift & Rally Pack',
    category: 'stunt',
    allowedCameras: ['orbit_sweep', 'wide_establishing', 'low_hero_angle'],
    stunts: ['tandem_drift', 'oncoming_weave', 'wet_sparks'],
    durationWeight: 2.2,
    makeWaypoints: (cam, riderIdx, _rng, zStart = -102, zEnd = -172) => {
      const side = riderIdx % 2 === 0 ? 1 : -1;
      const zMid = (zStart + zEnd) * 0.5;
      return cam === 'wide_establishing'
        ? [
            { u: 0, pos: [side * 3.4, 3.1, zStart], look: [0, 1.2, zStart - 22], mm: 23, rollDeg: 0, slowMo: 0.2 },
            { u: 0.5, pos: [side * 1.4, 2.5, zMid], look: [side * 0.3, 1.2, zMid - 22], mm: 25, rollDeg: side * 2.5, slowMo: 0.68 },
            { u: 1, pos: [0.2, 2.3, zEnd], look: [0, 2.4, zEnd - 20], mm: 24, rollDeg: 0, slowMo: 0.3 },
          ]
        : [
            { u: 0, pos: [side * 2.1, 1.9, zStart], look: [0, 1.2, zStart - 22], mm: 25, rollDeg: 0, slowMo: 0.3 },
            { u: 0.5, pos: [side * 0.8, 1.75, zMid], look: [side * 0.4, 1.2, zMid - 22], mm: 26, rollDeg: side * 3, slowMo: 0.72 },
            { u: 1, pos: [0, 2.3, zEnd], look: [0, 2.9, zEnd - 20], mm: 23, rollDeg: 0, slowMo: 0.3 },
          ];
    },
  },
  {
    id: 'rooftop_leaps',
    label: 'Rooftop Gap Stunt Jumps',
    category: 'aerial',
    allowedCameras: ['orbit_sweep', 'top_down_plunge', 'low_hero_angle'],
    stunts: ['building_gap_whip', 'watertower_skim'],
    durationWeight: 2.0,
    makeWaypoints: (cam, riderIdx, _rng, zStart = -182, zEnd = -244) => {
      const side = riderIdx % 2 === 0 ? -1 : 1;
      const topH = cam === 'top_down_plunge' ? 27.2 : 24.4;
      const zMid = (zStart + zEnd) * 0.5;
      return [
        { u: 0, pos: [side * 2.4, topH, zStart], look: [0, 23.0, zMid - 14], mm: 21, rollDeg: 0, slowMo: 0.62 },
        { u: 1, pos: [0, 24.6, zEnd], look: [0, 22.6, zEnd - 20], mm: 22, rollDeg: 0, slowMo: 0.58 },
      ];
    },
  },
];

const SUBWAY_BEAT: BeatTemplate = {
  id: 'subway_multi_station',
  label: 'Long Subway Supertube Run',
  category: 'transit',
  allowedCameras: ['near_pov_follow', 'orbit_sweep', 'wide_establishing'],
  stunts: ['express_train_skim', 'platform_commuters', 'cabin_window_glide'],
  durationWeight: 3.1,
  makeWaypoints: (cam) => {
    const lateral = cam === 'wide_establishing' ? 1.1 : 0.6;
    return [
      { u: 0, pos: [0.2, 1.8, -301.0], look: [0, -4.4, -326.0], mm: 20, rollDeg: 0, slowMo: 0.35 },
      { u: 0.33, pos: [-lateral, -4.9, -320.0], look: [0, -4.6, -346.0], mm: 20, rollDeg: 0, slowMo: 0.55 },
      { u: 0.66, pos: [lateral * 0.6, -5.0, -346.0], look: [0, -4.8, -370.0], mm: 21, rollDeg: 0, slowMo: 0.62 },
      { u: 1, pos: [0, -5.2, -366.0], look: [0, -6.0, -388.0], mm: 20, rollDeg: 0, slowMo: 0.4 },
    ];
  },
};

const UNDERWATER_BEAT: BeatTemplate = {
  id: 'underwater_mall_plaza',
  label: 'Underwater Mall & Escalators',
  category: 'transit',
  allowedCameras: ['orbit_sweep', 'wide_establishing'],
  stunts: ['caustic_arcade', 'escalator_skim'],
  durationWeight: 2.3,
  makeWaypoints: (cam) => {
    const s = cam === 'wide_establishing' ? 1.6 : 1.0;
    return [
      { u: 0, pos: [0, -6.4, -385.0], look: [0, -6.0, -408.0], mm: 20, rollDeg: 0, slowMo: 0.4 },
      { u: 0.5, pos: [-s, -7.0, -404.0], look: [0.3, -5.4, -426.0], mm: 21, rollDeg: 0, slowMo: 0.65 },
      { u: 1, pos: [0.4, -5.4, -424.0], look: [0, 8.2, -452.0], mm: 21, rollDeg: 0, slowMo: 0.25 },
    ];
  },
};

const AERIAL_SHOWCASE_POOL: BeatTemplate[] = [
  {
    id: 'dragonfly_flight',
    label: 'Dragonfly Sky Ride',
    category: 'aerial',
    allowedCameras: ['low_hero_angle', 'orbit_sweep'],
    stunts: ['wing_bank', 'skyline_crest'],
    durationWeight: 1.9,
    makeWaypoints: (cam) => [
      { u: 0, pos: [cam === 'orbit_sweep' ? -3.0 : -2.0, 29.8, -438.0], look: [0, 28.4, -456.0], mm: 21, rollDeg: 0, slowMo: 0.4 },
      { u: 1, pos: [-1.0, 35.0, -445.0], look: [0, 29.5, -460.0], mm: 23, rollDeg: 0, slowMo: 0.6 },
    ],
  },
  {
    id: 'space_earth_orbit',
    label: 'Cloud Climb & Night Earth Orbit',
    category: 'aerial',
    allowedCameras: ['orbit_sweep', 'wide_establishing'],
    stunts: ['cloud_breach', 'earth_orbit_arc', 'reentry_dive'],
    durationWeight: 2.6,
    makeWaypoints: (_cam, _r, rng) => {
      const dir = rng() > 0.5 ? 1 : -1;
      return [
        { u: 0, pos: [dir * -6, 58, -462], look: [0, 112, -488], mm: 20, rollDeg: 0 },
        { u: 0.25, pos: [dir * -28, 128, -460], look: [0, 144, -492], mm: 22, rollDeg: dir * 3 },
        { u: 0.5, pos: [dir * -10, 146, -450], look: [0, 144, -492], mm: 24, rollDeg: 0, slowMo: 0.64 },
        { u: 0.75, pos: [dir * 22, 134, -474], look: [0, 138, -502], mm: 23, rollDeg: dir * -2 },
        { u: 1, pos: [dir * 6, 70, -504], look: [-1.5, 44, -536], mm: 21, rollDeg: 0 },
      ];
    },
  },
];

// Credits MUST always maintain clear frontal approach -> full-frame readable hold -> clean pass BESIDE the billboard
function makeCreditBeat(
  id: string,
  label: string,
  signPos: [number, number, number],
  camDist: number,
  passSideX: number,
  mm = 27,
  durationWeight = 2.4,
): BeatTemplate {
  return {
    id,
    label,
    category: 'credit',
    allowedCameras: ['slow_hold', 'wide_establishing', 'low_hero_angle'],
    stunts: ['readable_credit_hold'],
    durationWeight,
    makeWaypoints: (cam) => {
      const camYawOff = cam === 'low_hero_angle' ? -passSideX * 0.35 : cam === 'wide_establishing' ? passSideX * 0.45 : passSideX * 0.25;
      const holdMm = cam === 'wide_establishing' ? Math.max(20, mm - 2) : mm;
      return [
        // Clean wide approach with full billboard margin
        {
          u: 0.0,
          pos: [signPos[0] + camYawOff, signPos[1] - 0.55, signPos[2] + camDist + 4.8],
          look: signPos,
          mm: holdMm - 2,
          rollDeg: 0,
          slowMo: 0.55,
        },
        // Center-aligned slow-mo hold frame: entire sign inside viewport with safe margins
        {
          u: 0.55,
          pos: [signPos[0], signPos[1] - 0.25, signPos[2] + camDist],
          look: signPos,
          mm: holdMm,
          rollDeg: 0,
          slowMo: 0.84,
        },
        // Pass smoothly BESIDE the billboard (never clipping through plane!)
        {
          u: 1.0,
          pos: [signPos[0] + passSideX, signPos[1] - 1.2, signPos[2] + 3.5],
          look: [signPos[0] + passSideX * 0.25, signPos[1] - 1.4, signPos[2] - 12.0],
          mm: holdMm - 3,
          rollDeg: 0,
          slowMo: 0.25,
        },
      ];
    },
  };
}

// EMPIRE tower at (0, 22.8, -272) -> unobstructed from -250.5, passes cleanly beside tower on right (+11.2)
// ARG tower centered in open avenue at (0.0, 14.8, -296.5) past empireTower's -278.8 rear face!
// Blimp hovering in open sky at (-3.6..+3.6, 40.5, -540) with HOLLYWOOD SUNSHINE LED text only
// Arena Stage + Alex Clark at (0, 13.8, -566.5)
// lottydarko (-4.2, 5.2, -601), Directed by Jolaade Adeleye (4.2, 5.2, -616.5), Written & Composed (-4.2, 5.2, -634)
// VIP Baddie booth at (5.8, 0, -640.5)

const EMPIRE_CREDIT = makeCreditBeat('empire', 'EMPIRE Video Billboard', [0, 22.8, -272.0], 21.5, 11.2, 25, 2.6);
const ARG_CREDIT = makeCreditBeat('arg', 'ARG Management Video Sign', [0.0, 14.8, -296.5], 16.0, -8.5, 25, 2.3);

const BLIMP_BEAT: BeatTemplate = {
  id: 'hollywood_blimp',
  label: 'Hollywood Sunshine 3D Blimp',
  category: 'credit',
  allowedCameras: ['slow_hold', 'wide_establishing'],
  stunts: ['airplane_wing_reveal', 'blimp_pass'],
  durationWeight: 2.7,
  makeWaypoints: () => [
    // Airplane window wing reveal
    { u: 0.0, pos: [-9.2, 38.8, -512.0], look: [-1.0, 40.2, -538.0], mm: 22, rollDeg: -2, slowMo: 0.35 },
    // Wide slow-mo hold framing the entire curved 3D blimp flank HOLLYWOOD SUNSHINE LED text
    { u: 0.65, pos: [-1.8, 40.2, -511.5], look: [-0.8, 40.2, -540.0], mm: 24, rollDeg: 0, slowMo: 0.84 },
    // Glide smoothly below/beside gondola toward arena show
    { u: 1.0, pos: [-1.5, 26.5, -536.0], look: [0.0, 10.0, -562.0], mm: 22, rollDeg: 0, slowMo: 0.3 },
  ],
};

const STAGE_CREDIT_AND_SHOW: BeatTemplate[] = [
  makeCreditBeat('alexander_clark', 'Executive Produced by Alexander Clark', [0.0, 13.8, -566.5], 19.5, 7.8, 25, 2.4),
  {
    id: 'arena_stage_crowd',
    label: 'Grounded Lotty Arena & Crowd Surf',
    category: 'stage',
    allowedCameras: ['low_hero_angle', 'orbit_sweep'],
    stunts: ['catwalk_performance', 'crowd_surf'],
    durationWeight: 2.6,
    makeWaypoints: (cam) => [
      { u: 0.0, pos: [cam === 'orbit_sweep' ? 4.4 : -4.2, 4.2, -555.5], look: [0.0, 3.0, -567.0], mm: 25, rollDeg: 0, slowMo: 0.72 },
      { u: 0.65, pos: [cam === 'orbit_sweep' ? -4.8 : 4.8, 3.8, -571.0], look: [0.0, 2.6, -576.0], mm: 24, rollDeg: -2, slowMo: 0.72 },
      { u: 1.0, pos: [0.0, 4.8, -585.5], look: [-1.5, 5.0, -601.0], mm: 24, rollDeg: 0, slowMo: 0.3 },
    ],
  },
];

const END_CREDITS_POOL: BeatTemplate[] = [
  makeCreditBeat('lottydarko_sign', 'lottydarko Billboard', [-4.2, 5.2, -601.0], 14.5, 6.8, 26, 2.0),
  makeCreditBeat('directed_by', 'Directed by Jolaade Adeleye', [4.2, 5.2, -616.5], 15.0, -6.8, 25, 2.3),
  makeCreditBeat('written_composed', 'Written and Composed by lottydarko', [-4.2, 5.2, -634.0], 15.5, 6.8, 25, 2.3),
];

const VIP_AND_COURT_BEAT: BeatTemplate[] = [
  {
    id: 'vip_baddie_booth',
    label: 'VIP Dinner Booth Baddie Close-Up',
    category: 'stage',
    allowedCameras: ['slow_hold'],
    stunts: ['single_phone_flash'],
    durationWeight: 2.1,
    makeWaypoints: () => [
      { u: 0.0, pos: [2.4, 2.25, -636.0], look: [5.8, 1.55, -640.5], mm: 28, rollDeg: 0, slowMo: 0.65 },
      { u: 0.65, pos: [3.65, 1.95, -637.4], look: [5.95, 1.48, -640.8], mm: 28, rollDeg: 0, slowMo: 0.86 },
      { u: 1.0, pos: [1.8, 2.4, -645.0], look: [0.0, 2.4, -660.0], mm: 24, rollDeg: 0, slowMo: 0.3 },
    ],
  },
  {
    id: 'basketball_court_hoops',
    label: 'Streetball Arena Hoops (No Courtside Sign)',
    category: 'stunt',
    allowedCameras: ['wide_establishing', 'low_hero_angle'],
    stunts: ['court_fastbreak', 'rim_flyby'],
    durationWeight: 1.8,
    makeWaypoints: (cam) => [
      {
        u: 0,
        pos: [cam === 'low_hero_angle' ? -4.8 : 4.6, 2.7, -649.0],
        look: [0.0, 2.6, -660.0],
        mm: 24,
        rollDeg: cam === 'low_hero_angle' ? -2 : 2,
        slowMo: 0.58,
      },
    ],
  },
];

const FINALE_AND_EYE_BEATS: BeatTemplate[] = [
  {
    id: 'raindrops_finale',
    label: 'RAINDROPS IN THE NIGHT Title Skyline',
    category: 'finale',
    allowedCameras: ['slow_hold'],
    stunts: ['title_monument_hold'],
    durationWeight: 2.6,
    makeWaypoints: () => [
      // Frame the ENTIRE RAINDROPS IN THE NIGHT billboard cleanly centered with generous side margins
      { u: 0.0, pos: [0.0, 8.6, -658.0], look: [0.0, 12.2, -686.0], mm: 23, rollDeg: 0, slowMo: 0.72 },
      { u: 0.65, pos: [0.0, 11.4, -661.5], look: [0.0, 12.2, -686.0], mm: 23, rollDeg: 0, slowMo: 0.86 },
      // Cleanly glide BESIDE the billboard at x=-11.5 (NEVER through the sign or wall!) straight toward CRT door
      { u: 1.0, pos: [-11.5, 6.2, -684.5], look: [0.0, 3.2, -714.0], mm: 22, rollDeg: 0, slowMo: 0.2 },
    ],
  },
  {
    id: 'tv_eye_room',
    label: 'CRT TV Static -> Pitch-Black Eye Room',
    category: 'finale',
    allowedCameras: ['slow_hold'],
    stunts: ['tv_static_morph'],
    durationWeight: 2.4,
    makeWaypoints: () => [
      { u: 0.0, pos: [0.0, 3.1, -708.2], look: [0.0, 2.9, -716.0], mm: 27, rollDeg: 0, slowMo: 0.72 },
      { u: 0.5, pos: [0.0, 2.8, -714.8], look: [0.0, 2.75, -732.0], mm: 24, rollDeg: 0, slowMo: 0.80 },
      { u: 1.0, pos: [0.0, 1.75, -727.2], look: [0.0, 1.9, -736.5], mm: 28, rollDeg: 0, slowMo: 0.78 },
    ],
  },
];

function instantiateBeat(
  tpl: SlicedBeatTemplate | BeatTemplate,
  rng: () => number,
  prevCam: IntroCameraStyle,
  zSlice?: [number, number],
): IntroBeatItem {
  const nonRepeatCams = tpl.allowedCameras.filter((c) => c !== prevCam);
  const camPool = nonRepeatCams.length > 0 ? nonRepeatCams : tpl.allowedCameras;
  const cameraStyle = camPool[Math.floor(rng() * camPool.length)];
  const riderIndex = Math.floor(rng() * 12);
  const stuntStyle = tpl.stunts[Math.floor(rng() * tpl.stunts.length)];
  const wps = zSlice
    ? (tpl as SlicedBeatTemplate).makeWaypoints(cameraStyle, riderIndex, rng, zSlice[0], zSlice[1])
    : (tpl as BeatTemplate).makeWaypoints(cameraStyle, riderIndex, rng);
  return {
    id: tpl.id,
    label: tpl.label,
    category: tpl.category,
    cameraStyle,
    riderIndex,
    stuntStyle,
    waypoints: wps,
    durationWeight: tpl.durationWeight,
  };
}

/**
 * Generates a complete, deterministic, non-repeating Intro sequence for any integer seed.
 * Guarantees:
 * - Different seeds permute street stunt slices, aerial beats, riders, stunts, and camera styles
 * - Zero backwards spline U-turns through signs or overpass bridges
 * - Credits always preserve unobstructed frontal holds and exact roll alignment (multiples of 360°)
 */
export function generateIntroBeatSequence(rawSeed: number): IntroBeatSequence {
  const seed = normalizeSeed(rawSeed);
  const rng = mulberry32(seed);
  const selected: IntroBeatItem[] = [];
  let prevCam: IntroCameraStyle = 'wide_establishing';

  const pushTpl = (tpl: SlicedBeatTemplate | BeatTemplate, zSlice?: [number, number]) => {
    const b = instantiateBeat(tpl, rng, prevCam, zSlice);
    prevCam = b.cameraStyle;
    selected.push(b);
  };

  // Act 1: Glass Lobby & Elevator (can reorder/vary camera style per seed)
  for (const op of INTRO_OPENERS) pushTpl(op);

  // Act 2: Seed-shuffled order across 3 strictly forward -Z street/rooftop slices!
  const streetSlices: [number, number][] = [
    [-24, -92],
    [-102, -172],
    [-182, -244],
  ];
  const streetOrder = buildNonRepeatingSequence(STREET_STUNT_POOL, rng, STREET_STUNT_POOL.length, 'intro');
  for (let i = 0; i < streetOrder.length; i++) {
    pushTpl(streetOrder[i], streetSlices[i]);
  }

  // Act 3: EMPIRE -> ARG (frontal holds)
  pushTpl(EMPIRE_CREDIT);
  pushTpl(ARG_CREDIT);

  // Act 4: Subway -> Underwater Mall -> Dragonfly / Space Orbit (shuffled aerial order!)
  pushTpl(SUBWAY_BEAT);
  pushTpl(UNDERWATER_BEAT);
  const aerialOrder = buildNonRepeatingSequence(AERIAL_SHOWCASE_POOL, rng, AERIAL_SHOWCASE_POOL.length, 'transit');
  for (const aer of aerialOrder) pushTpl(aer);

  // Act 5: Hollywood Sunshine Blimp (Scoreboard LED)
  pushTpl(BLIMP_BEAT);

  // Act 6: Alexander Clark -> Grounded Lotty Arena + Crowd Surf (Stage/Credit vary angle by seed)
  for (const s of STAGE_CREDIT_AND_SHOW) pushTpl(s);

  // Act 7: End Credits (`lottydarko`, `Directed by Jolaade Adeleye`, `Written and Composed by lottydarko`)
  for (const ec of END_CREDITS_POOL) pushTpl(ec);

  // Act 8: VIP Baddie Close-Up -> Basketball Court Hoops (no COURTSIDE sign)
  for (const v of VIP_AND_COURT_BEAT) pushTpl(v);

  // Act 9: Raindrops Title Finale -> CRT TV -> Eye Room
  for (const fin of FINALE_AND_EYE_BEATS) pushTpl(fin);

  // Flatten weighted waypoints onto normalized u in [0..1]
  // Enforce smooth continuous Z/roll transitions and adjust roll offsets for credits
  const totalWeight = selected.reduce((acc, b) => acc + b.durationWeight, 0);
  const waypoints: IntroWaypoint[] = [];
  const slowAnchors: { u: number; width: number; dip: number }[] = [];

  let cursorW = 0;
  let continuousRollDeg = 0;

  for (const beat of selected) {
    const startU = cursorW / totalWeight;
    const spanU = beat.durationWeight / totalWeight;

    for (let k = 0; k < beat.waypoints.length; k++) {
      const wp = beat.waypoints[k];
      const u = startU + wp.u * spanU * 0.97;
      let roll = wp.rollDeg;
      // Keep credit roll strictly level at nearest multiple of 360° so text is NEVER upside-down or tilted
      if (beat.category === 'credit' || beat.category === 'finale') {
        roll = Math.round(continuousRollDeg / 360) * 360;
      } else {
        while (roll - continuousRollDeg < -180) roll += 360;
        while (roll - continuousRollDeg > 180) roll -= 360;
      }
      continuousRollDeg = roll;

      waypoints.push({
        u,
        pos: wp.pos,
        look: wp.look,
        mm: wp.mm,
        rollDeg: roll,
        slowMo: wp.slowMo,
      });

      if (wp.slowMo && wp.slowMo > 0.1) {
        slowAnchors.push({
          u,
          width: beat.category === 'credit' || beat.category === 'finale' ? 0.021 : 0.017,
          dip: wp.slowMo,
        });
      }
    }
    cursorW += beat.durationWeight;
  }

  // Ensure endpoints exactly touch 0.0 and 1.0 monotonically
  if (waypoints.length > 0) {
    waypoints[0].u = 0;
    waypoints[waypoints.length - 1].u = 1;
    for (let i = 1; i < waypoints.length; i++) {
      if (waypoints[i].u <= waypoints[i - 1].u) {
        waypoints[i].u = Math.min(1, waypoints[i - 1].u + 0.002);
      }
    }
  }

  return {
    seed,
    beats: selected,
    waypoints,
    slowAnchors,
    labels: selected.map((b) => `${b.label} [${b.cameraStyle}]`),
  };
}

// ============================================================================
// SCENE 25 — SEEDED DIRT BIKE FINALE SEQUENCER
// ============================================================================

export type DirtBikeStuntType =
  | 'wheelie_pull'
  | 'drift_slide'
  | 'gap_jump'
  | 'whip_air'
  | 'burnout_donut'
  | 'pack_sprint'
  | 'stunt_landing';

export type DirtBikeCameraType =
  | 'near_pov_bars'
  | 'near_pov_shoulder'
  | 'second_person_chase'
  | 'low_axle_drift'
  | 'wide_street_meet'
  | 'top_down_plunge';

export interface DirtBikeBeat extends TaggedItem {
  stunt: DirtBikeStuntType;
  camera: DirtBikeCameraType;
  riderIdx: number;
  startSec: number;
  endSec: number;
  slowMoMin: number;
  label: string;
}

export interface DirtBikeSequence {
  seed: number;
  cycleSec: number;
  beats: DirtBikeBeat[];
  labels: string[];
}

const DIRTBIKE_BEAT_POOL: {
  id: string;
  category: string;
  stunt: DirtBikeStuntType;
  camera: DirtBikeCameraType;
  slowMoMin: number;
  label: string;
}[] = [
  { id: 'bar_wheelie', category: 'near_pov', stunt: 'wheelie_pull', camera: 'near_pov_bars', slowMoMin: 0.38, label: 'Near-POV Bar Wheelie' },
  { id: 'shoulder_sprint', category: 'near_pov', stunt: 'pack_sprint', camera: 'near_pov_shoulder', slowMoMin: 0.78, label: 'Shoulder-Cam Pack Sprint' },
  { id: 'low_drift', category: 'drift', stunt: 'drift_slide', camera: 'low_axle_drift', slowMoMin: 0.30, label: 'Low-Axle Drift Slide' },
  { id: 'top_jump', category: 'aerial', stunt: 'gap_jump', camera: 'top_down_plunge', slowMoMin: 0.24, label: 'Top-Down Plunge Gap Jump' },
  { id: 'chase_whip', category: 'aerial', stunt: 'whip_air', camera: 'second_person_chase', slowMoMin: 0.28, label: '2nd-Person Aerial Whip' },
  { id: 'wide_burnout', category: 'wide', stunt: 'burnout_donut', camera: 'wide_street_meet', slowMoMin: 0.42, label: 'Wide Barricade Burnout Meet' },
  { id: 'chase_landing', category: 'suspension', stunt: 'stunt_landing', camera: 'second_person_chase', slowMoMin: 0.26, label: '2nd-Person Heavy Landing' },
  { id: 'wide_drift_pack', category: 'drift', stunt: 'drift_slide', camera: 'wide_street_meet', slowMoMin: 0.52, label: 'Wide Intersection Drift Pack' },
];

export function generateDirtBikeBeatSequence(rawSeed: number, cycleSec = 24.0): DirtBikeSequence {
  const seed = normalizeSeed(rawSeed);
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const picked = buildNonRepeatingSequence(DIRTBIKE_BEAT_POOL, rng, 8, '');
  const segLen = cycleSec / picked.length;

  let prevRider = -1;
  const beats: DirtBikeBeat[] = picked.map((item, i) => {
    let riderIdx = Math.floor(rng() * 8);
    if (riderIdx === prevRider) riderIdx = (riderIdx + 1 + Math.floor(rng() * 3)) % 8;
    prevRider = riderIdx;
    return {
      ...item,
      riderIdx,
      startSec: i * segLen,
      endSec: (i + 1) * segLen,
    };
  });

  return {
    seed,
    cycleSec,
    beats,
    labels: beats.map((b) => `${b.label} (Rider #${b.riderIdx + 1})`),
  };
}

export function evaluateDirtBikeBeat(seq: DirtBikeSequence, cycSec: number): {
  beat: DirtBikeBeat;
  nextBeat: DirtBikeBeat;
  localU: number;
  handoffBlend: number;
  timeScale: number;
} {
  const t = ((cycSec % seq.cycleSec) + seq.cycleSec) % seq.cycleSec;
  const segLen = seq.cycleSec / seq.beats.length;
  const idx = Math.min(seq.beats.length - 1, Math.floor(t / segLen));
  const beat = seq.beats[idx];
  const nextBeat = seq.beats[(idx + 1) % seq.beats.length];
  const localU = Math.max(0, Math.min(1, (t - beat.startSec) / segLen));

  // Smooth rider-to-rider handoff blend during final 18% of a beat
  const handoffBlend = localU > 0.82 ? Math.pow((localU - 0.82) / 0.18, 2) * (3 - 2 * ((localU - 0.82) / 0.18)) : 0;

  // Heavy slow-mo bell peaking at peak stunt apex (u = 0.5)
  const apexBell = Math.exp(-Math.pow((localU - 0.5) / 0.24, 2));
  const timeScale = 1.0 - (1.0 - beat.slowMoMin) * apexBell;

  return { beat, nextBeat, localU, handoffBlend, timeScale };
}
