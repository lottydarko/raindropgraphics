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
    durationWeight: 2.0,
    makeWaypoints: (cam, _r, rng) => {
      const side = rng() > 0.5 ? 1 : -1;
      return cam === 'low_hero_angle'
        ? [
            { u: 0, pos: [side * 0.7, 39.8, 12.2], look: [0, 44.5, 0.0], mm: 20, rollDeg: 0 },
            { u: 0.5, pos: [side * -0.9, 46.8, 2.2], look: [0, 48.6, -7.8], mm: 19, rollDeg: side * 14 },
            { u: 1, pos: [side * 0.4, 53.0, -5.8], look: [0, 45.6, -14.2], mm: 18, rollDeg: side * 22 },
          ]
        : [
            { u: 0, pos: [0, 40.0, 12.2], look: [0, 44.4, 0.2], mm: 21, rollDeg: 0 },
            { u: 0.5, pos: [side * 1.1, 47.0, 0.5], look: [0, 48.6, -7.8], mm: 19, rollDeg: side * -14 },
            { u: 1, pos: [side * -0.4, 53.0, -6.0], look: [0, 45.4, -14.2], mm: 18, rollDeg: side * -22 },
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
        pos: [cam === 'top_down_plunge' ? 0.9 : -0.9, 29.8, -9.6],
        look: [0, 19.5, -24.0],
        mm: 18,
        rollDeg: cam === 'top_down_plunge' ? 16 : -16,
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
      const offsetX = cam === 'near_pov_follow' ? side * 1.15 : side * 2.35;
      const y = cam === 'near_pov_follow' ? 1.68 : 1.48;
      const zMid = (zStart + zEnd) * 0.5;
      return [
        { u: 0, pos: [offsetX, y + 0.25, zStart], look: [0, 1.25, zStart - 18], mm: 23, rollDeg: side * -14, slowMo: 0.25 },
        { u: 0.5, pos: [offsetX * -0.55, y + 0.14, zMid], look: [side * 0.3, 1.25, zMid - 20], mm: 24, rollDeg: side * 20, slowMo: 0.55 },
        { u: 1, pos: [side * 0.4, y + 0.25, zEnd], look: [0, 1.35, zEnd - 20], mm: 24, rollDeg: side * -10, slowMo: 0.35 },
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
            { u: 0, pos: [side * 3.6, 3.2, zStart], look: [0, 1.2, zStart - 22], mm: 22, rollDeg: side * 14, slowMo: 0.2 },
            { u: 0.5, pos: [side * -2.0, 2.6, zMid], look: [side * 0.3, 1.2, zMid - 22], mm: 24, rollDeg: side * -18, slowMo: 0.5 },
            { u: 1, pos: [side * 0.8, 2.4, zEnd], look: [0, 2.4, zEnd - 20], mm: 23, rollDeg: side * 10, slowMo: 0.3 },
          ]
        : [
            { u: 0, pos: [side * 2.4, 1.95, zStart], look: [0, 1.2, zStart - 22], mm: 24, rollDeg: side * -16, slowMo: 0.3 },
            { u: 0.5, pos: [side * -1.4, 1.85, zMid], look: [side * 0.4, 1.2, zMid - 22], mm: 24, rollDeg: side * 22, slowMo: 0.55 },
            { u: 1, pos: [side * 0.4, 2.35, zEnd], look: [0, 2.9, zEnd - 20], mm: 22, rollDeg: 0, slowMo: 0.3 },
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
        { u: 0, pos: [side * 2.8, topH, zStart], look: [0, 23.0, zMid - 14], mm: 21, rollDeg: side * 18, slowMo: 0.45 },
        { u: 0.5, pos: [side * -1.8, topH + 1.4, zMid], look: [0, 23.2, zMid - 18], mm: 21, rollDeg: side * -22, slowMo: 0.45 },
        { u: 1, pos: [0, 24.6, zEnd], look: [0, 22.6, zEnd - 20], mm: 22, rollDeg: 0, slowMo: 0.4 },
      ];
    },
  },
];

const SUBWAY_BEAT: BeatTemplate = {
  id: 'subway_multi_station',
  label: 'Long Subway Supertube Side-Mount Chase',
  category: 'transit',
  allowedCameras: ['near_pov_follow', 'orbit_sweep', 'wide_establishing'],
  stunts: ['express_train_side_mount', 'platform_commuters', 'cabin_window_glide'],
  durationWeight: 7.5,
  makeWaypoints: (cam) => {
    const sidePad = cam === 'wide_establishing' ? 0.35 : 0.0;
    return [
      { u: 0.0, pos: [0.4, 1.8, -301.0], look: [-1.8, -4.8, -332.0], mm: 20, rollDeg: -10 },
      // Angled action camera mounted just off the right flank of the train streaking forward (-Z)
      { u: 0.28, pos: [-1.1 + sidePad, -6.15, -340.0], look: [-3.25, -6.05, -368.0], mm: 22, rollDeg: 18 },
      { u: 0.62, pos: [-0.95 + sidePad, -5.85, -398.0], look: [-3.35, -6.15, -426.0], mm: 22, rollDeg: 16 },
      { u: 0.85, pos: [1.45, -5.3, -440.0], look: [-2.1, -5.9, -464.0], mm: 21, rollDeg: -14 },
      { u: 1.0, pos: [0.0, -5.4, -466.0], look: [0.0, -6.4, -496.0], mm: 20, rollDeg: 0 },
    ];
  },
};

const UNDERWATER_BEAT: BeatTemplate = {
  id: 'underwater_mall_plaza',
  label: 'Underwater Mall & Escalators',
  category: 'transit',
  allowedCameras: ['orbit_sweep', 'wide_establishing'],
  stunts: ['caustic_arcade', 'escalator_skim'],
  durationWeight: 2.2,
  makeWaypoints: (cam) => {
    const s = cam === 'wide_establishing' ? 1.85 : 1.25;
    return [
      { u: 0, pos: [0.6, -6.4, -485.0], look: [0, -6.0, -508.0], mm: 20, rollDeg: -14 },
      { u: 0.5, pos: [-s, -6.8, -504.0], look: [0.3, -5.2, -526.0], mm: 21, rollDeg: 20 },
      { u: 1, pos: [0.4, -4.2, -524.0], look: [0, 9.8, -552.0], mm: 21, rollDeg: 0 },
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
      { u: 0, pos: [cam === 'orbit_sweep' ? -3.4 : -2.2, 30.2, -538.0], look: [0, 29.2, -556.0], mm: 21, rollDeg: 0 },
      { u: 0.5, pos: [1.8, 34.4, -542.0], look: [0, 32.0, -558.0], mm: 22, rollDeg: 24 },
      { u: 1, pos: [-1.0, 38.6, -548.0], look: [0, 35.0, -562.0], mm: 22, rollDeg: -18 },
    ],
  },
  {
    id: 'space_earth_orbit',
    label: 'Cloud Climb & Night Earth Orbit',
    category: 'aerial',
    allowedCameras: ['orbit_sweep', 'wide_establishing'],
    stunts: ['cloud_breach', 'earth_orbit_arc', 'reentry_dive'],
    durationWeight: 2.7,
    makeWaypoints: (_cam, _r, rng) => {
      const dir = rng() > 0.5 ? 1 : -1;
      // Smooth sweeping upward climb + continuous -Z forward motion through 360° barrel-orbit -> plunge to blimp
      return [
        { u: 0, pos: [dir * -7, 58, -562], look: [0, 114, -590], mm: 20, rollDeg: 0 },
        { u: 0.25, pos: [dir * -26, 124, -570], look: [0, 140, -598], mm: 22, rollDeg: dir * 115 },
        { u: 0.5, pos: [dir * -6, 146, -580], look: [0, 140, -606], mm: 23, rollDeg: dir * 235 },
        { u: 0.75, pos: [dir * 20, 130, -592], look: [0, 126, -616], mm: 22, rollDeg: dir * 340 },
        { u: 1, pos: [dir * 6, 70, -604], look: [-1.5, 44, -636], mm: 21, rollDeg: dir * 360 },
      ];
    },
  },
];

// Credits MUST always maintain clear frontal approach -> full-frame readable pass -> clean pass BESIDE the billboard
function makeCreditBeat(
  id: string,
  label: string,
  signPos: [number, number, number],
  camDist: number,
  passSideX: number,
  mm = 26,
  durationWeight = 2.2,
): BeatTemplate {
  return {
    id,
    label,
    category: 'credit',
    allowedCameras: ['slow_hold', 'wide_establishing', 'low_hero_angle'],
    stunts: ['readable_credit_hold'],
    durationWeight,
    makeWaypoints: (cam) => {
      const camYawOff = cam === 'low_hero_angle' ? -passSideX * 0.4 : cam === 'wide_establishing' ? passSideX * 0.5 : passSideX * 0.3;
      const holdMm = cam === 'wide_establishing' ? Math.max(20, mm - 2) : mm;
      return [
        {
          u: 0.0,
          pos: [signPos[0] + camYawOff, signPos[1] - 0.55, signPos[2] + camDist + 6.2],
          look: signPos,
          mm: holdMm - 2,
          rollDeg: 0,
        },
        {
          u: 0.5,
          pos: [signPos[0] - camYawOff * 0.25, signPos[1] - 0.25, signPos[2] + camDist],
          look: signPos,
          mm: holdMm,
          rollDeg: 0,
        },
        {
          u: 1.0,
          pos: [signPos[0] + passSideX, signPos[1] - 1.2, signPos[2] + 3.5],
          look: [signPos[0] + passSideX * 0.25, signPos[1] - 1.4, signPos[2] - 12.0],
          mm: holdMm - 3,
          rollDeg: 0,
        },
      ];
    },
  };
}

// EMPIRE tower at (0, 22.8, -272)
// ARG tower centered at (0.0, 14.8, -296.5) before extended Subway (`-302..-466`)
// Blimp hovering at (0, 40.5, -640)
// Arena Stage + Alex Clark at (0, 13.8, -666.5)
// lottydarko (-4.2, 5.2, -701), Directed by Jolaade Adeleye (4.2, 5.2, -716.5), Written & Composed (-4.2, 5.2, -734)
// VIP Baddie booth at (5.8, 0, -740.5), Court at -760, Raindrops Finale at -786
// Ending Building Facade at z = -816 -> One Lit Window (0, 5.56, -816) -> Room -> Back-wall TV (0, 5.56, -828.35) -> Static

const EMPIRE_CREDIT = makeCreditBeat('empire', 'EMPIRE Video Billboard', [0, 22.8, -272.0], 21.5, 11.2, 25, 2.4);
const ARG_CREDIT = makeCreditBeat('arg', 'ARG Management Video Sign', [0.0, 14.8, -296.5], 16.0, -8.5, 25, 2.1);

const BLIMP_BEAT: BeatTemplate = {
  id: 'hollywood_blimp',
  label: 'Hollywood Sunshine 3D Blimp',
  category: 'credit',
  allowedCameras: ['slow_hold', 'wide_establishing'],
  stunts: ['airplane_wing_reveal', 'blimp_pass'],
  durationWeight: 2.5,
  makeWaypoints: () => [
    { u: 0.0, pos: [-9.2, 38.8, -612.0], look: [-1.0, 40.2, -638.0], mm: 22, rollDeg: 0 },
    { u: 0.55, pos: [-1.8, 40.2, -611.5], look: [-0.8, 40.2, -640.0], mm: 24, rollDeg: 0 },
    { u: 1.0, pos: [-1.5, 26.5, -636.0], look: [0.0, 10.0, -662.0], mm: 22, rollDeg: 0 },
  ],
};

const STAGE_CREDIT_AND_SHOW: BeatTemplate[] = [
  makeCreditBeat('alexander_clark', 'Executive Produced by Alexander Clark', [0.0, 13.8, -666.5], 19.5, 7.8, 25, 2.2),
  {
    id: 'arena_stage_crowd',
    label: 'Grounded Lotty Arena & Crowd Surf',
    category: 'stage',
    allowedCameras: ['low_hero_angle', 'orbit_sweep'],
    stunts: ['catwalk_performance', 'crowd_surf'],
    durationWeight: 2.4,
    makeWaypoints: (cam) => [
      { u: 0.0, pos: [cam === 'orbit_sweep' ? 4.8 : -4.6, 4.4, -655.5], look: [0.0, 3.0, -667.0], mm: 24, rollDeg: cam === 'orbit_sweep' ? -12 : 12 },
      { u: 0.55, pos: [cam === 'orbit_sweep' ? -5.0 : 5.0, 3.8, -671.0], look: [0.0, 2.6, -676.0], mm: 24, rollDeg: cam === 'orbit_sweep' ? 14 : -14 },
      { u: 1.0, pos: [0.0, 4.8, -685.5], look: [-1.5, 5.0, -701.0], mm: 24, rollDeg: 0 },
    ],
  },
];

const END_CREDITS_POOL: BeatTemplate[] = [
  makeCreditBeat('lottydarko_sign', 'lottydarko Billboard', [-4.2, 5.2, -701.0], 14.5, 6.8, 26, 1.9),
  makeCreditBeat('directed_by', 'Directed by Jolaade Adeleye', [4.2, 5.2, -716.5], 15.0, -6.8, 25, 2.1),
  makeCreditBeat('written_composed', 'Written and Composed by lottydarko', [-4.2, 5.2, -734.0], 15.5, 6.8, 25, 2.1),
];

const VIP_AND_COURT_BEAT: BeatTemplate[] = [
  {
    id: 'vip_baddie_booth',
    label: 'VIP Dinner Booth Baddie Close-Up',
    category: 'stage',
    allowedCameras: ['slow_hold'],
    stunts: ['single_phone_flash'],
    durationWeight: 2.0,
    makeWaypoints: () => [
      { u: 0.0, pos: [2.2, 2.25, -735.5], look: [5.8, 1.55, -740.5], mm: 27, rollDeg: -8 },
      { u: 0.55, pos: [3.65, 1.95, -737.4], look: [5.95, 1.48, -740.8], mm: 27, rollDeg: 6 },
      { u: 1.0, pos: [1.8, 2.4, -745.0], look: [0.0, 2.4, -760.0], mm: 24, rollDeg: 0 },
    ],
  },
  {
    id: 'basketball_court_hoops',
    label: 'Streetball Arena Hoops (No Courtside Sign)',
    category: 'stunt',
    allowedCameras: ['wide_establishing', 'low_hero_angle'],
    stunts: ['court_fastbreak', 'rim_flyby'],
    durationWeight: 1.7,
    makeWaypoints: (cam) => [
      {
        u: 0,
        pos: [cam === 'low_hero_angle' ? -5.0 : 4.8, 2.7, -749.0],
        look: [0.0, 2.6, -760.0],
        mm: 24,
        rollDeg: cam === 'low_hero_angle' ? -14 : 14,
      },
    ],
  },
];

const FINALE_AND_EYE_BEATS: BeatTemplate[] = [
  {
    id: 'raindrops_finale',
    label: 'RAINDROPS IN THE NIGHT -> Lit Building Window',
    category: 'finale',
    allowedCameras: ['slow_hold'],
    stunts: ['title_monument_hold'],
    durationWeight: 2.2,
    makeWaypoints: () => [
      { u: 0.0, pos: [0.0, 8.6, -758.0], look: [0.0, 12.2, -786.0], mm: 23, rollDeg: 0 },
      { u: 0.52, pos: [0.0, 11.4, -761.5], look: [0.0, 12.2, -786.0], mm: 23, rollDeg: 0 },
      // Glide cleanly under RAINDROPS monument toward the lit window in the ending building facade
      { u: 1.0, pos: [0.0, 5.56, -796.5], look: [0.0, 5.56, -828.35], mm: 24, rollDeg: 0 },
    ],
  },
  {
    id: 'raindrops_window_tv_static',
    label: 'Lit Building Window -> Apartment Room -> Back Wall TV -> Static Finale',
    category: 'finale',
    allowedCameras: ['slow_hold'],
    stunts: ['window_tv_static_push'],
    durationWeight: 3.4,
    makeWaypoints: () => [
      // 1. Settle outside on the one lit window with the TV visible in the back of the dark room
      { u: 0.0, pos: [0.0, 5.56, -799.0], look: [0.0, 5.50, -828.35], mm: 25, rollDeg: 0 },
      // 2. Push up to the open window frame revealing the room interior and back-wall TV
      { u: 0.18, pos: [0.0, 5.50, -809.6], look: [0.0, 5.38, -828.35], mm: 26, rollDeg: 0 },
      // 3. Glide cleanly through the open window into the dark grimy apartment loft (wide lens to feel the walls, floor & lamp)
      { u: 0.34, pos: [0.0, 5.36, -816.2], look: [0.0, 5.20, -828.35], mm: 22, rollDeg: 0 },
      // 4. Float through the middle of the room past the rug, corner lamp & armchair toward the back-wall TV
      { u: 0.56, pos: [0.0, 5.18, -821.8], look: [0.0, 5.34, -828.35], mm: 23, rollDeg: 0 },
      // 5. Push directly onto the CRT TV screen at the back wall as picture fades to static
      { u: 0.78, pos: [0.0, 5.56, -827.02], look: [0.0, 5.56, -828.35], mm: 33, rollDeg: 0 },
      // 6. Hold steady on pure TV static as the final image
      { u: 1.0, pos: [0.0, 5.56, -827.02], look: [0.0, 5.56, -828.35], mm: 33, rollDeg: 0 },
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

  // Act 4: Subway -> Underwater Mall -> Dragonfly -> Space Orbit (monotonic -Z order, seeded cameras/rolls)
  pushTpl(SUBWAY_BEAT);
  pushTpl(UNDERWATER_BEAT);
  for (const aer of AERIAL_SHOWCASE_POOL) pushTpl(aer);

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
