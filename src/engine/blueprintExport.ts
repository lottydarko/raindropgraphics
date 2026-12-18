import { AssetStatus } from './AssetStore';
import { AUDIO_END, BEAT_INTERVAL, BPM, SCENES, SceneId, TOTAL_DURATION } from './songMap';
import {
  LOWRIDER_REQUIRED_FILES,
  RealismCheckResult,
  TRAIN_PBR_REQUIRED_FILES,
  TrainRideMetrics,
} from './realismChecker';

export interface BlueprintSceneSpec {
  id: SceneId;
  title: string;
  role: string;
  loopDurationSec: string;
  camera: string;
  subjects: string;
  assetsAndSlots: string;
  lightingAndPalette: string;
  effects: string;
  knownDefects: string;
}

export interface BlueprintAssetSlotRow {
  slot: string;
  expectedFilenames: string;
  types: string;
  status: string;
  fallback: string;
}

export interface BlueprintJsonPayload {
  title: string;
  generatedAtIso: string;
  sections: {
    project: {
      name: string;
      stack: string;
      bpm: number;
      beatIntervalSec: number;
      audioEndSec: number;
      totalDurationSec: number;
      totalScenes: number;
      entryFiles: string[];
      sourceFileMap: Record<string, string>;
    };
    scenes: BlueprintSceneSpec[];
    assetLoader: {
      slots: BlueprintAssetSlotRow[];
      spzZstdNote: string;
      pbrDimensions: Record<string, string>;
      failedFiles: { name: string; reason: string }[];
    };
    world: {
      skies: string[];
      cloudsAndFog: string;
      buildings: string;
      highwaysAndGround: string;
      trains: string;
      signsAndMarquees: string;
      peopleAndCrowd: string;
      texturesVsSprites: string;
      paletteHex: Record<string, string>;
      purpleHits: number;
    };
    camera: {
      smoothingAndShakePolicy: string;
      continuousForwardRule: string;
      dynamicSequencer: string;
    };
    characters: Record<string, string>;
    vehicles: Record<string, string>;
    sound: {
      engine: string;
      bpm: number;
      audioEndSec: number;
      totalDurationSec: number;
      layers: string[];
      expectedFiles: string[];
      mixBehavior: string;
    };
    render: {
      pipeline: string;
      resolutions: Record<string, string>;
      fpsOptions: number[];
      containers: string[];
      pieceRanges: string;
      hardwareLimits: string;
      determinismRules: string[];
    };
    signsAndCredits: {
      flatCreditSigns: string[];
      removedOrBanned: string[];
      ledTypography: string;
      blimpRule: string;
      endingRule: string;
    };
    canonLaws: string[];
    openDefects: string[];
    collaborationFromMuse: string[];
    nextBuildPlan: string[];
  };
  liveRealismChecks: Record<string, RealismCheckResult>;
  latestRealismCheck: RealismCheckResult | null;
  trainRideMetrics: TrainRideMetrics | null;
}

const SOURCE_FILE_MAP: Record<string, string> = {
  'src/main.tsx': 'React 19 root mount entry rendering App',
  'src/index.css': 'Tailwind CSS v4 entry + Graduate / IBM Plex Mono font imports + studio scrubber styles',
  'src/App.tsx': 'Main 4:3 viewport stage UI, transport dock, Assets drawer, Mediabunny Render drawer, Realism Checker HUD',
  'src/engine/songMap.ts': '99 BPM timeline (222.98s audio, 227.83s master), 28-scene enum & intensity curve',
  'src/engine/AssetStore.ts': 'Multi-file & ZIP flat asset auto-sorter, IndexedDB cache, KTX2/GLB/VSplat/SPZ/PBR/Video loaders',
  'src/engine/RoomStage.ts': 'Three.js WebGLRenderer, ACES tone mapping, bloom composer, scene prewarmer & lifecycle manager',
  'src/engine/audioClock.ts': 'Web Audio 99 BPM master pulse + rain/subway/wind/crowd/engine synth layers + offline WAV mixer',
  'src/engine/beatSequencer.ts': 'Seeded shuffle-bag waypoint & camera/slow-mo planner for Scene 24 continuous track',
  'src/engine/cinematicDirector.ts': 'Lens focal-mm to FOV converter & deterministic Sequence vs One-Take camera rig',
  'src/engine/cinematicMix.ts': '99 BPM bar-aligned automatic cross-scene mix generator & zoom envelope',
  'src/engine/characterRig.ts': 'Articulated fallback humanoid rig + GLTF/AnimationMixer lip-sync & walk/rap clip controller',
  'src/engine/instancedCrowd.ts': 'GPU InstancedMesh foreground/background animated crowd characters (walk/cheer/sit)',
  'src/engine/craneRig.ts': 'Overhead industrial crane rig helper',
  'src/engine/localSpzLoader.ts': 'Local Gaussian splat (.spz / .vsplat) parser & WebGL splat renderer with zstddec decompression',
  'src/engine/zstddecLocal.js': 'Local Zstandard WASM decoder used for compressed .spz room scans (e.g. broll-15-pinoc-bedroom.spz)',
  'src/engine/lowriderTextures.ts': '1024px wet asphalt/facade/chrome procedural maps & dark Computer Screen frame drawer (zero Eye-Scene)',
  'src/engine/lowriderCarModel.ts': 'Parametric 56-station Catmull-Rom lofted lowrider car rig (zero BoxGeometry, spinning/steering wheels)',
  'src/engine/proceduralTextures.ts': 'Deterministic tileable canvas noise/bump/grime texture helpers',
  'src/engine/roomDetails.ts': 'Architectural trim, cables, pipes & industrial room dressing helpers',
  'src/engine/sphereHologram.ts': 'Shader-driven volumetric hologram sphere helper',
  'src/engine/realismChecker.ts': 'Live SceneGraph + Box3 audit checking clip, crop, UVs, 1-train, lowrider Geo/tires, purple=0, sky & files',
  'src/engine/blueprintExport.ts': '14-section Production Blueprint generator (.md + .json) synced with static /public copies',
  'src/engine/videoExporter.ts': 'Deterministic offline WebCodecs + Mediabunny MP4/WebM & 720p..8K PNG/video renderer',
  'src/engine/filmStills.ts': 'Supersampled 3-pack scene stills, contact sheets, multi-aspect thumbnails, Intro & Lowrider proof packs',
  'src/engine/assetDb.ts': 'IndexedDB blob persistence helper for imported ZIP/media assets across sessions',
  'src/engine/zipWriter.ts': 'Client-side ZIP store packager for proof still packs',
  'src/scenes/scene1EyeRoom.ts': 'Scene 1 Eye Room monochrome CRT sanctuary & camera rig',
  'src/scenes/scene2PossessedLevitation.ts': 'Scene 2 Possessed Levitation bedroom (.spz target) & suspended figure',
  'src/scenes/scene3CloneRoom.ts': 'Scene 3 Clone Room mirrored clone row choreography',
  'src/scenes/scene4Autopsy.ts': 'Scene 4 Autopsy stainless examination slab & overhead lamps',
  'src/scenes/scene5Funeral.ts': 'Scene 5 Funeral dark chapel & vigil choreography',
  'src/scenes/scene6TubeRow.ts': 'Scene 6 Tube Row cryo-specimen containment corridor',
  'src/scenes/scene7ScientistTesting.ts': 'Scene 7 Scientist Testing MK-Ultra observation bay + REC CAM 04 HUD',
  'src/scenes/scene8Lineup.ts': 'Scene 8 Lineup police mugshot height wall & interrogation key light',
  'src/scenes/scene9Flood.ts': 'Scene 9 Flood submerged ankle-deep chamber & water ripples',
  'src/scenes/scene10Church.ts': 'Scene 10 Church vaulted sanctuary pews & stained shadow light',
  'src/scenes/scene11Lecture.ts': 'Scene 11 The Lecture tiered auditorium & projection beam',
  'src/scenes/scene12GlassBox.ts': 'Scene 12 Glass Box transparent interrogation cube',
  'src/scenes/scene13Baptism.ts': 'Scene 13 Baptism ritual basin & dramatic top backlight',
  'src/scenes/scene14Phone.ts': 'Scene 14 The Phone booth / receiver spotlight vignette',
  'src/scenes/scene15SpeakerRoom.ts': 'Scene 15 Speaker Room sub-bass speaker wall & vibration',
  'src/scenes/scene16Door.ts': 'Scene 16 The Door stark corridor threshold & backlight slit',
  'src/scenes/scene17WhiteComputerRoom.ts': 'Scene 17 White Computer Room CRT monitor banks (with scene17CrtLibrary.ts)',
  'src/scenes/scene17CrtLibrary.ts': 'Procedural multi-screen CRT shader/texture library for Scene 17 & workstations',
  'src/scenes/scene18ConveyorBelt.ts': 'Scene 18 Conveyor Belt rolling assembly track & silhouettes',
  'src/scenes/scene19VendingMachine.ts': 'Scene 19 Vending Machine nocturnal hum & glass glow',
  'src/scenes/scene20Elevator.ts': 'Scene 20 Elevator steel shaft & vertical light bars',
  'src/scenes/scene21Dollhouse.ts': 'Scene 21 Dollhouse miniature cutaway rooms',
  'src/scenes/scene22Commercial.ts': 'Scene 22 The Commercial infomercial set (paired with scene22Hud.ts)',
  'src/scenes/scene22Hud.ts': '2:47 AM Infomercial Broadcast HUD overlay canvas for preview & export parity',
  'src/scenes/scene23HotLottyNearYou.ts': 'Scene 23 Hot Lotty Near You nocturnal promo set',
  'src/scenes/scene24Intro.ts': 'Scene 24 Raindrops Intro 840m city/subway/underwater/rooftop/arena -> Computer Screen finale',
  'src/scenes/scene25DirtBikes.ts': 'Scene 25 Dirt Bikes dedicated slow-mo wheelie, drift & jump arena',
  'src/scenes/scene26Empire3d.ts': 'Scene 26 EMPIRE 3D (8.5s) atomization -> bloody wet dripping 360 spin -> crimson rim hold',
  'src/scenes/scene27TakeTheStairs.ts': 'Scene 27 TAKE THE STAIRS heavy rain-slicked skyscraper ascent + storm sky + flashing scoreboard + EMPIRE summit',
  'src/scenes/scene28LowriderBroll.ts': 'Scene 28 Lowrider B-Roll endless 432m loop + 3 parametric hero lowriders -> Computer Screen',
};

const ALL_28_SCENES: BlueprintSceneSpec[] = [
  {
    id: 1,
    title: 'Eye Room',
    role: 'Primary vocal verse sanctuary',
    loopDurationSec: '227.83s song-synced',
    camera: 'Sequence / One-Take orbital & dolly pushes (mm 24–50)',
    subjects: 'Hero singer + Lotty figure + CRT monitors',
    assetsAndSlots: 'heroModel, lottyModel, audio/video master, jawJson, monochrome textures',
    lightingAndPalette: 'Cold tungsten #d6dce6, charcoal #07080a, crimson rim #9e0b18',
    effects: 'Shader CRT scanlines, lip-sync jaw envelope, subtle mist',
    knownDefects: 'Awaiting external hero.vsplat/audio drop for non-procedural playback',
  },
  {
    id: 2,
    title: 'Possessed Levitation',
    role: 'Suspended dream / peak chorus verse',
    loopDurationSec: '227.83s song-synced',
    camera: 'Low crane sweep upward toward floating figure',
    subjects: 'Levitation subject + bedroom environment',
    assetsAndSlots: 'roomGlbOrSpz (broll-15-pinoc-bedroom.spz), heroModel, standingIdle',
    lightingAndPalette: 'Moonlit slate #6d7c8f, shadow #050507, blood accent #8a0b15',
    effects: 'Zero-gravity body float synced to intensity envelope',
    knownDefects: 'Bedroom .spz relies on external user drop; procedural room active until imported',
  },
  {
    id: 3,
    title: 'Clone Room',
    role: 'Synchronized multi-clone choreography',
    loopDurationSec: '227.83s song-synced',
    camera: 'Tracking dolly across clone grid',
    subjects: 'Cloned performers in formation',
    assetsAndSlots: 'heroModel, crowdGlbs, rap/idle animation clips',
    lightingAndPalette: 'Overhead cool fluorescent #cfd8e3, matte black #090a0d',
    effects: 'Beat-synced stepped choreography',
    knownDefects: 'None reported in geometry; GLB clones await v4 ZIP',
  },
  {
    id: 4,
    title: 'Autopsy',
    role: 'Forensic lab verse chamber',
    loopDurationSec: '227.83s song-synced',
    camera: 'Clinical overhead + table-level push',
    subjects: 'Scientists 01–03 + stainless operating slab',
    assetsAndSlots: 'scientist01/02/03 .vsplat, heroModel, prop-*.glb',
    lightingAndPalette: 'Surgical lamp #eef2f8, dark tile #0b0c10, warning red #a4101c',
    effects: 'Overhead surgical pool falloff',
    knownDefects: 'Scientists 01–03 .vsplat external until imported',
  },
  {
    id: 5,
    title: 'Funeral',
    role: 'Somber chapel vigil break',
    loopDurationSec: '227.83s song-synced',
    camera: 'Slow solemn aisle dolly',
    subjects: 'Mourners + casket dais + stained glow',
    assetsAndSlots: 'crowdGlbs, prop-*.glb, monarch B&W plates',
    lightingAndPalette: 'Candle amber #d8882a, obsidian #040406',
    effects: 'Warm vignette candlelight flicker',
    knownDefects: 'None flagged',
  },
  {
    id: 6,
    title: 'Tube Row',
    role: 'Cryo-containment corridor',
    loopDurationSec: '227.83s song-synced',
    camera: 'Corridor glide past backlit specimen cylinders',
    subjects: 'Row of glass containment tubes + figures',
    assetsAndSlots: 'heroModel, scientist .vsplat, glass shaders',
    lightingAndPalette: 'Steel mist #526478, abyss #050608, alarm red #c80d1e',
    effects: 'Rising specimen bubbles + glass specular highlights',
    knownDefects: 'None flagged',
  },
  {
    id: 7,
    title: 'Scientist Testing',
    role: 'MK-Ultra found-footage observation room',
    loopDurationSec: '227.83s song-synced',
    camera: 'Observation window + REC CAM 04 overlay (App HUD)',
    subjects: 'Subject 07 + Scientists 01–03 behind glass',
    assetsAndSlots: 'scientist01/02/03, heroModel, MK-U camcorder overlay',
    lightingAndPalette: 'Fluorescent green-gray #8b9a94 (muted), dark bay #07090b',
    effects: 'REC CAM 04 live HUD frame & beat pulse',
    knownDefects: 'None flagged',
  },
  {
    id: 8,
    title: 'Lineup',
    role: 'Police height-chart wall scene',
    loopDurationSec: '227.83s song-synced',
    camera: 'Lateral mugshot pan across suspect line',
    subjects: 'Suspect lineup figures + plaque board',
    assetsAndSlots: 'crowdGlbs, heroModel, lottyModel',
    lightingAndPalette: 'Harsh strobe bar #eef3fa, dark floor #0a0b0e',
    effects: 'Sharp flashbulb pop on bar downbeats',
    knownDefects: 'None flagged',
  },
  {
    id: 9,
    title: 'Flood',
    role: 'Flooded ankle-deep concrete chamber',
    loopDurationSec: '227.83s song-synced',
    camera: 'Low water-skimming track',
    subjects: 'Wading figure + suspended lamps',
    assetsAndSlots: 'heroModel, water ripple shader, tex-* concrete',
    lightingAndPalette: 'Slate reflection #3c4d60, obsidian #040507',
    effects: 'Animated specular water surface ripples',
    knownDefects: 'None flagged',
  },
  {
    id: 10,
    title: 'Church',
    role: 'Gothic vaulted sanctuary',
    loopDurationSec: '227.83s song-synced',
    camera: 'Nave push toward altar',
    subjects: 'Pews, congregants, gothic arches',
    assetsAndSlots: 'crowdGlbs, heroModel',
    lightingAndPalette: 'Moonlight shaft #9cb0c8, amber candle #d8882a',
    effects: 'Volumetric dust shafts',
    knownDefects: 'None flagged',
  },
  {
    id: 11,
    title: 'The Lecture',
    role: 'Tiered noir lecture hall',
    loopDurationSec: '227.83s song-synced',
    camera: 'Stepped gallery sweep',
    subjects: 'Lecturer + seated audience + blackboard',
    assetsAndSlots: 'scientist .vsplat, crowdGlbs',
    lightingAndPalette: 'Projector cone #dce4f0, shadow #060709',
    effects: 'Flickering slide beam',
    knownDefects: 'None flagged',
  },
  {
    id: 12,
    title: 'Glass Box',
    role: 'Isolated transparent cube chamber',
    loopDurationSec: '227.83s song-synced',
    camera: '360° perimeter orbit around glass cell',
    subjects: 'Subject trapped in steel-framed glass cube',
    assetsAndSlots: 'heroModel, clearcoat physical glass',
    lightingAndPalette: 'Cold rim #8ea4be, blood floor #750810',
    effects: 'Specular glass refractions',
    knownDefects: 'None flagged',
  },
  {
    id: 13,
    title: 'Baptism',
    role: 'Submersion basin sequence',
    loopDurationSec: '227.83s song-synced',
    camera: 'Slow plunge & pull-back around water ring',
    subjects: 'Figures at ceremonial pool',
    assetsAndSlots: 'heroModel, crowdGlbs',
    lightingAndPalette: 'Overhead key #dce6f2, dark red rim #a80b18',
    effects: 'Concentric water rings',
    knownDefects: 'None flagged',
  },
  {
    id: 14,
    title: 'The Phone',
    role: 'Isolated nocturnal phone booth / call',
    loopDurationSec: '227.83s song-synced',
    camera: 'Tight close-up dolly into receiver',
    subjects: 'Caller figure + rotary booth',
    assetsAndSlots: 'heroModel, prop-*.glb',
    lightingAndPalette: 'Booth sodium lamp #d8882a, black void #030305',
    effects: 'Signal static hum',
    knownDefects: 'None flagged',
  },
  {
    id: 15,
    title: 'Speaker Room',
    role: 'Monumental sub-bass speaker wall',
    loopDurationSec: '227.83s song-synced',
    camera: 'Low wide punch-in to woofers',
    subjects: 'Performer before giant speaker stacks',
    assetsAndSlots: 'heroModel, procedural speaker grill tex',
    lightingAndPalette: 'Deep crimson cones #c8101c, matte black #070709',
    effects: 'Woofer excursion synced to song bass & beatPulse',
    knownDefects: 'None flagged',
  },
  {
    id: 16,
    title: 'The Door',
    role: 'Stark threshold silhouette',
    loopDurationSec: '227.83s song-synced',
    camera: 'Corridor dolly toward blinding door crack',
    subjects: 'Heavy steel door + threshold figure',
    assetsAndSlots: 'heroModel, architectural door mesh',
    lightingAndPalette: 'Slit key #f4f6fa, dark hall #050507',
    effects: 'Threshold light bloom',
    knownDefects: 'None flagged',
  },
  {
    id: 17,
    title: 'White Computer Room',
    role: 'CRT data archive bank (paired with scene17CrtLibrary.ts)',
    loopDurationSec: '227.83s song-synced',
    camera: 'Rack-aisle glide into terminal glow',
    subjects: 'CRT monitor stacks + operator',
    assetsAndSlots: 'scene17CrtLibrary shaders, customTextures',
    lightingAndPalette: 'Clean overcast white #e8ecf2, monitor accents #c8121e',
    effects: 'Live shader screens across monitor banks',
    knownDefects: 'None flagged',
  },
  {
    id: 18,
    title: 'Conveyor Belt',
    role: 'Factory assembly line loop',
    loopDurationSec: '227.83s song-synced',
    camera: 'Side tracking move synced to belt speed',
    subjects: 'Moving figures & props on rolling belt',
    assetsAndSlots: 'crowdGlbs, prop-*.glb',
    lightingAndPalette: 'Industrial amber #d8882a, steel #262b33',
    effects: 'Continuous belt UV & roller rotation',
    knownDefects: 'None flagged',
  },
  {
    id: 19,
    title: 'Vending Machine',
    role: 'Late-night neon machine alcove',
    loopDurationSec: '227.83s song-synced',
    camera: 'Slow push on glowing glass front',
    subjects: 'Illuminated machine + loiterer',
    assetsAndSlots: 'plaque-* album covers, prop-*.glb',
    lightingAndPalette: 'Machine warm white #eae6dc, dark alley #08090c',
    effects: 'Fluorescent buzz flicker',
    knownDefects: 'None flagged',
  },
  {
    id: 20,
    title: 'Elevator',
    role: 'Ascending steel cab shaft',
    loopDurationSec: '227.83s song-synced',
    camera: 'Inside/outside cab glass framing',
    subjects: 'Passengers + vertical shaft indicator bars',
    assetsAndSlots: 'heroModel, crowdGlbs',
    lightingAndPalette: 'Warm bronze #c99848, crimson floor indicator #b8101c',
    effects: 'Floor counter & cable pass-by',
    knownDefects: 'None flagged',
  },
  {
    id: 21,
    title: 'Dollhouse',
    role: 'Miniature cutaway architectural rooms',
    loopDurationSec: '227.83s song-synced',
    camera: 'Multi-room dolly panning across exposed cross-sections',
    subjects: 'Miniature interior vignettes',
    assetsAndSlots: 'monarch B&W plates, prop-*.glb',
    lightingAndPalette: 'Doll lamp amber #d8882a, deep charcoal #0a0b0e',
    effects: 'Per-room warmth alternation',
    knownDefects: 'None flagged',
  },
  {
    id: 22,
    title: 'The Commercial',
    role: '2:47 AM infomercial broadcast',
    loopDurationSec: '227.83s song-synced',
    camera: 'Static studio broadcast cam + zoom pushes',
    subjects: 'Host + Scene 22 Broadcast HUD (scene22Hud.ts)',
    assetsAndSlots: 'scene22Hud canvas, plaque-* covers, audio track',
    lightingAndPalette: 'TV studio key #f2eee6, red chyron #d0121e',
    effects: 'Identical live & exported Scene 22 HUD chyron',
    knownDefects: 'None flagged',
  },
  {
    id: 23,
    title: 'Hot Lotty Near You',
    role: 'Nocturnal broadcast promo room',
    loopDurationSec: '227.83s song-synced',
    camera: 'Smooth push-in & close-up framing',
    subjects: 'Lotty figure + red marquee display',
    assetsAndSlots: 'lottyModel, baddieGlbs, lottydarko brand tex',
    lightingAndPalette: 'Crimson key #c4121e, obsidian #060405',
    effects: 'Beat-synced marquee pulse',
    knownDefects: 'None flagged',
  },
  {
    id: 24,
    title: 'Raindrops Intro',
    role: 'Flagship continuous 840m world-journey intro (Lobby -> Street -> Subway -> Underwater Mall -> Clouds -> Space -> Stage -> Courtside -> Computer Screen)',
    loopDurationSec: '42.0s cycle (INTRO_CYCLE_SEC)',
    camera: 'Seeded beatSequencer (2409 default) smooth Catmull-Rom spline, continuous -Z progression through 360° roll, zero sudden camera shake',
    subjects: 'Rally cars, wheelie #24 dirt bikes, ONE 7-car Express Train, Hollywood Sunshine blimp (zero cigarette), VIP Baddie, crowded sidewalks/pit/bleachers, dark Computer Screen workstation finale',
    assetsAndSlots: 'v4 zip (vsplat/dirtbike/crowd/baddie/court/empire-intro-v2.mp4/arg-90s.mp4/sign-*.png), REALISM-ASSETS (kloofendal + kloppenheim07 4K skies, skyline, PBR facades/ground, model-*.glb), TRAIN-TEXTURES (14 files: subway-car-side-8k-* + 4K steel/grime/tunnel)',
    lightingAndPalette: 'Noir rain obsidian #050508, freakish storm slate #303845, crimson cloud rim & LEDs #c80d1e, sodium amber #d8882a, purple=0',
    effects: 'Layered FBM + dual equirect storm sky dome, red scoreboard dot-matrix shaders, wet specular asphalt, slow-mo dirtbike ramps, CRT Computer Screen workstation',
    knownDefects: 'External v4 / REALISM-ASSETS / TRAIN-TEXTURES ZIPs must be dropped at runtime; procedural textures & rigs stand in cleanly until imported',
  },
  {
    id: 25,
    title: 'Dirt Bikes',
    role: 'Dedicated slow-motion stunt & wheelie showcase',
    loopDurationSec: '24.0s cycle',
    camera: 'Smooth low chase + slow-mo speed-ramped tracking passes',
    subjects: 'Wheelie/drift/jump riders + packed roadside crowd',
    assetsAndSlots: 'dirtbikeGlbs, dirtbikeRiderGlbs, crowdGlbs, wet asphalt PBR',
    lightingAndPalette: 'Nocturnal steel #526478, brake red #c80d1e, warm sodium #d8882a',
    effects: 'Smooth eased time-scale ramps into slow-motion tire spin & dirt spray',
    knownDefects: 'External dirtbike-*.glb & rider GLBs await v4 ZIP import',
  },
  {
    id: 26,
    title: 'EMPIRE 3D',
    role: '14.0s magical bud/unfurl -> exaggerated 80s SEGA/Panasonic/GBA chrome shine -> blood saved for the end',
    loopDurationSec: '14.0s (EMPIRE_CYCLE_SEC)',
    camera: 'Centered front-on tracking dolly (9.75m -> 8.20m) with gentle cosmic drift',
    subjects: 'One rigid 3D EMPIRE emblem + wordmark (buds out & unfurls), cosmic seed & 4-point starburst optical glints, late blood drips',
    assetsAndSlots: 'empire-logo-3d.glb / empire-logo-mask-2048.png / empire-logo-alpha-2048.png + contour fallback',
    lightingAndPalette: 'Midnight cobalt studio #030812 -> SEGA chrome #d4e6f8 & cobalt steel #4c82bd -> final crimson backing #140204 & blood clearcoat #42040a, purple=0',
    effects: 'Wholesome stardust bud/unfurl (0..4.8s) -> exaggerated 80s SEGA/Panasonic/GBA split-chrome & sweeping glints + 360° spin (4.6..10.6s) -> late wet blood drips & red bevel hold (10.4..14.0s) + distorted Daft Punk synth',
    knownDefects: 'Uses procedural vector contour fallback until empire-logo-3d.glb / 2048 masks are dropped',
  },
  {
    id: 27,
    title: 'TAKE THE STAIRS',
    role: 'Heavy rain-slicked monumental skyscraper ascent -> flashing basketball scoreboard & still 3D EMPIRE summit',
    loopDurationSec: '24.0s (STAIRS_CYCLE_SEC)',
    camera: 'Continuous upward stairwell climb (0..11.5s) -> low-angle crane framing flashing TAKE THE STAIRS scoreboard and super-high EMPIRE skyscraper summit (11.5..24s)',
    subjects: '28 wet concrete & steel steps, rooftop puddles, 4-tier 143m skyscraper + still 3D EMPIRE summit crown, 14 horizon towers, animated crowd',
    assetsAndSlots: 'sky-storm-overcast-kloofendal-skydome-4k.jpg, sky-night-overcast-kloppenheim07-skydome-4k.jpg, skyline-dark-night-manila.jpg, skyline-black-towers-guangzhou-crop.jpg, all 4 facades (009/017/013/024a), tex-dark-asphalt/concrete, sprite-rain-streak-trace-01.png, sprite-red-glow-dark.png, crowd-*.glb, empire-logo-3d.glb',
    lightingAndPalette: 'Obsidian night #030305, storm cloud silver #38404e, blood-red storm rim & sconces #c8121e, wet clearcoat puddles, purple=0',
    effects: 'Dual-layer storm sky dome + skyline ring visible in frame, heavy instanced rain streaks, continuously flashing classic basketball scoreboard marquee',
    knownDefects: 'External REALISM-ASSETS & LOWRIDERS textures await user ZIP import; procedural PBR fallbacks keep geometry & lighting verifiable',
  },
  {
    id: 28,
    title: 'Lowrider B-Roll',
    role: 'Endless cinematic title-sequence lowrider cruise -> clean Computer Screen ending',
    loopDurationSec: '24.0s seamless 432m loop (t=0s === t=24s seam, CRUISE_SPEED=18 m/s)',
    camera: 'Hero low tracking cruise around 3 custom lowriders (0..21s), smooth push onto Computer Screen workstation (21..24s)',
    subjects: '3 parametric 56-station Catmull-Rom lofted hero lowriders (zero BoxGeometry, driver silhouettes, wire/deep-dish spinning/steering wheels) + 12-block upright tower canyon + counted crowd + LowriderComputerScreen',
    assetsAndSlots: 'raindrops-LOWRIDERS-FLAT-2026-12-16.zip: sky-storm-overcast-kloofendal-skydome-4k.jpg, tex-dark-asphalt-*, facade-night-glass-009-*, facade-night-litwindows-017-*, sprite-rain-streak-trace-01.png, sprite-red-glow-dark.png, crowd-*.glb',
    lightingAndPalette: 'Noir wet obsidian #030305, crimson cloud rim, glossy Obsidian / Satin Crimson / Gunmetal clearcoat paints, purple=0',
    effects: 'Wet clearcoat reflections, rolling 3D wheels (`dist/0.355`), hydraulic bounce, heavy rain sprites, dark CRT Computer Screen ending',
    knownDefects: 'Awaits raindrops-LOWRIDERS-FLAT-2026-12-16.zip & crowd GLB drop; car-lab parametric hull is complete with zero BoxGeometry',
  },
];

export function buildProjectBlueprintPayload(
  status: AssetStatus | null,
  checkerResult: RealismCheckResult | null,
  multiSceneChecks?: Record<number, RealismCheckResult>,
  trainRideMetrics?: TrainRideMetrics | null,
): BlueprintJsonPayload {
  const checksMap: Record<string, RealismCheckResult> = {};
  if (multiSceneChecks) {
    for (const [k, v] of Object.entries(multiSceneChecks)) {
      checksMap[String(k)] = v;
    }
  }
  if (checkerResult) {
    checksMap[String(checkerResult.sceneId)] = checkerResult;
  }

  const pbrDims = status?.pbrDimensions ?? {};
  const dimSummary =
    Object.keys(pbrDims).length > 0
      ? Object.entries(pbrDims)
          .slice(0, 8)
          .map(([k, dim]) => `${k}: ${dim}`)
          .join(', ')
      : 'UNKNOWN (external PBR ZIPs not imported yet; procedural fallbacks active)';

  const assetSlots: BlueprintAssetSlotRow[] = [
    {
      slot: 'Hero / Lotty / Scientists / Crowd (.vsplat)',
      expectedFilenames: 'hero.vsplat / broll-07*.vsplat, lotty*.vsplat, scientist-01..03.vsplat, broll-14*.vsplat',
      types: '.vsplat (Gaussian splat)',
      status: status?.heroModelName || status?.lottyModelName ? `Loaded (${status?.heroModelName ?? 'lotty'})` : 'MISSING (external v4 ZIP)',
      fallback: 'Articulated Three.js CharacterRig & InstancedCrowdSystem',
    },
    {
      slot: 'Bedroom Scan (.spz)',
      expectedFilenames: 'broll-15-pinoc-bedroom.spz',
      types: '.spz (Zstandard compressed splat)',
      status: status?.roomName ? `Loaded (${status.roomName})` : 'MISSING (external v4 ZIP)',
      fallback: 'Procedural gothic bedroom / levitation room',
    },
    {
      slot: 'Characters & People Pack (GLB)',
      expectedFilenames: 'standing-idle.glb, walk/run/rap/hang/death.glb, crowd-*.glb, baddie-blonde-phone-meshy.glb',
      types: '.glb (glTF 2.0)',
      status: status && (status.crowdGlbCount > 0 || status.baddieGlbCount > 0) ? `Loaded (crowd:${status.crowdGlbCount}, baddie:${status.baddieGlbCount})` : 'MISSING (external v4 ZIP)',
      fallback: 'GPU InstancedCrowdSystem + parametric performer rig',
    },
    {
      slot: 'Vehicles & Stunt Props (GLB)',
      expectedFilenames: 'prop-dirt-bike-meshy.glb, prop-dirt-bike-rider-meshy.glb, prop-*.glb, basketball court .glb',
      types: '.glb (glTF 2.0) + parametric createHeroCar (Lowriders)',
      status: status && status.dirtbikeCount > 0 ? `Loaded (${status.dirtbikeCount} bike, ${status.dirtbikeRiderCount} rider)` : 'Dirtbike GLBs MISSING (Lowriders use 100% parametric createHeroCar in-repo)',
      fallback: 'Procedural tubular dirt bike & parametric 56-station Catmull-Rom lowrider rig',
    },
    {
      slot: 'Hero Videos & Flat Scoreboard Signs',
      expectedFilenames: 'empire-intro-v2.mp4, sign-arg-management-90s.mp4, sign-directed-by-jolaade-adeleye.png, sign-written-and-composed-by-lottydarko.png, sign-lottydarko.png, sign-raindrops-in-the-night.png, sign-executive-produced-alexander-clark.png',
      types: '.mp4 / .png (flat — no sign-courtside.png)',
      status: status ? `Videos: ${status.empireVideoName ? 'EMPIRE ' : ''}${status.argVideoName ? 'ARG' : '0'}, Signs: ${status.signAssetCount}` : 'MISSING (external v4 ZIP)',
      fallback: 'Red Graduate dot-matrix CanvasTexture LED scoreboards (1024x256)',
    },
    {
      slot: 'EMPIRE 3D Studio (Scene 26)',
      expectedFilenames: 'empire-logo-3d.glb, empire-logo-mask-2048.png, empire-logo-alpha-2048.png (empire-3D-BLACK-STUDIO-FLAT-2026-12-16.zip)',
      types: '.glb + 2048px .png mask/alpha',
      status: status?.empireStudioReady ? `Loaded (${status.empireStudioNames.join(', ')})` : 'MISSING (external studio ZIP)',
      fallback: 'Extruded rigid 3D EMPIRE contour mesh + animated drip clearcoat shader',
    },
    {
      slot: 'Storm Skies & Night Skylines (JPG only, zero .hdr)',
      expectedFilenames: 'sky-storm-overcast-kloofendal-skydome-4k.jpg, sky-night-overcast-kloppenheim07-skydome-4k.jpg, skyline-dark-night-manila.jpg, skyline-black-towers-guangzhou-crop.jpg',
      types: '4096x2048 .jpg equirect & skyline panoramas',
      status: status && (status.skyCount > 0 || status.skylineCount > 0) ? `Loaded (sky:${status.skyCount}, skyline:${status.skylineCount})` : 'MISSING (REALISM-ASSETS / LOWRIDERS ZIP)',
      fallback: 'Procedural FBM noir storm-cloud & blood-crimson horizon sky shaders',
    },
    {
      slot: 'City PBR Facades, Streets & Rain/Glow Sprites',
      expectedFilenames: 'facade-night-glass-009-*, facade-night-litwindows-017-*, facade-night-skyscraper-013-*, facade-dark-sleek-skyscraper-024a-*, tex-dark-asphalt-*, tex-concrete-*, tex-s15-concrete-panels-diff.jpg, sprite-rain-streak-trace-01.png, sprite-red-glow-dark.png',
      types: '2048x2048 / 1024x1024 PBR .jpg/.png + .glb infra (model-*.glb)',
      status: status && (status.pbrCount > 0 || status.spriteCount > 0) ? `Loaded (PBR:${status.pbrCount}, sprites:${status.spriteCount}, infra:${status.infraGlbCount})` : 'MISSING (REALISM-ASSETS / LOWRIDERS ZIP)',
      fallback: 'Procedural 512x1024 window facades + wet asphalt maps + rain/glow CanvasTextures',
    },
    {
      slot: 'Express Subway Train & Tunnel PBR (14 files)',
      expectedFilenames: TRAIN_PBR_REQUIRED_FILES.join(', '),
      types: '8192x2048 subway side diffuse/emissive + 4K Poly Haven CC0 steel/grime/concrete/wall PBR',
      status: 'Tracked via TRAIN_PBR_REQUIRED_FILES in AssetStore & Realism Checker',
      fallback: 'Corrugated procedural steel hull + cabin light windows until TRAIN-TEXTURES ZIP is imported',
    },
    {
      slot: 'Master Audio / Video Track & Vocal Stem',
      expectedFilenames: 'raindrops-2.wav (99 BPM, 222.98s audio end), vocal stem .wav/.mp3, jaw lip-sync .json',
      types: '.wav / .mp3 / .mp4 / .json',
      status: status?.audioName || status?.videoName ? `Loaded (${status.audioName ?? status.videoName})` : 'Procedural 99 BPM fallback active (external WAV awaiting drop)',
      fallback: 'Web Audio 99 BPM deterministic master + offline WAV synthesizer in audioClock.ts',
    },
  ];

  const openDefects: string[] = [
    'Workspace has no .git repository folder; HEAD commit hash 821977e cannot be independently verified from local git history (UNKNOWN).',
    `External asset ZIPs (v4 main, REALISM-ASSETS, empire-3D-BLACK-STUDIO, TRAIN-TEXTURES, LOWRIDERS) are client-side runtime drops, not bundled in repo; loaded count right now: skies=${status?.skyCount ?? 0}, skylines=${status?.skylineCount ?? 0}, pbr=${status?.pbrCount ?? 0}, sprites=${status?.spriteCount ?? 0}, crowdGlb=${status?.crowdGlbCount ?? 0}. Measured PBR dims: ${dimSummary}.`,
    'Scenes 24, 26, 27, 28 browser visual sign-off requires real WebGL proof stills after dropping the 6 runtime ZIPs into the running browser.',
  ];

  if (checkerResult && !checkerResult.geometryPassed) {
    openDefects.push(
      `Live geometry defect on Scene ${checkerResult.sceneId}: ${checkerResult.problems.filter((p) => p.code !== 'ASSETS').map((p) => `${p.objectName} (${p.whatIsWrong})`).join('; ')}`,
    );
  }

  return {
    title: 'RAINDROPS IN THE NIGHT — Production Blueprint (14 Sections)',
    generatedAtIso: new Date().toISOString(),
    sections: {
      project: {
        name: 'RAINDROPS IN THE NIGHT',
        stack: 'React 19 + TypeScript + Vite 6 + Three.js + Tailwind CSS v4 + WebCodecs/Mediabunny + IndexedDB',
        bpm: BPM,
        beatIntervalSec: BEAT_INTERVAL,
        audioEndSec: AUDIO_END,
        totalDurationSec: TOTAL_DURATION,
        totalScenes: SCENES.length,
        entryFiles: ['index.html', 'src/main.tsx', 'src/App.tsx', 'src/index.css'],
        sourceFileMap: SOURCE_FILE_MAP,
      },
      scenes: ALL_28_SCENES,
      assetLoader: {
        slots: assetSlots,
        spzZstdNote: 'broll-15-pinoc-bedroom.spz decompresses locally via src/engine/localSpzLoader.ts + src/engine/zstddecLocal.js (zero network CDN requests).',
        pbrDimensions: pbrDims,
        failedFiles: status?.failedFiles ?? [],
      },
      world: {
        skies: [
          'sky-storm-overcast-kloofendal-skydome-4k.jpg (4096x2048 equirect primary storm dome)',
          'sky-night-overcast-kloppenheim07-skydome-4k.jpg (4096x2048 secondary overcast night blend)',
          'JPG equirect skies strictly enforced; .hdr files are rejected in AssetStore & Realism Checker',
        ],
        cloudsAndFog: 'Multi-octave FBM storm clouds starting at elev=0.01 above tower horizon + THREE.FogExp2 dark obsidian/blood haze (density 0.0024–0.014)',
        buildings: 'World-unit upright BoxGeometry UVs (rotation=0) mixing all 4 facade sets (009, 017, 013, 024a) with matte #090a0d roof caps and grounded floor contact',
        highwaysAndGround: 'Elevated concrete viaducs + wet clearcoat black asphalt roads (tex-dark-asphalt-*) & puddle planes (clearcoat=1.0)',
        trains: 'ONE continuous 7-car MetroExpressTrain (-Z) on dark ballasted subway track inside enclosed dim tunnel (speed -28.5 m/s, ~148m ride) with crack seep lights & 14-map 8K/4K PBR',
        signsAndMarquees: 'Red dot-matrix Graduate basketball scoreboard shaders (flash/scroll/blink -> hold readable & uncropped); Zero COURTSIDE',
        peopleAndCrowd: 'GPU InstancedCrowdSystem + cloned crowd-*.glb filling sidewalks, subway platform, underwater mall, arena pit, bleachers, rooftop stairs, and lowrider sidewalks',
        texturesVsSprites: 'All opaque surfaces use wrapped/upright PBR diffuse/normal/roughness/emissive maps; rain streaks (sprite-rain-streak-trace-01.png) & lamp/beacon halos (sprite-red-glow-dark.png) use transparent depthWrite:false sprites',
        paletteHex: {
          obsidianBg: '#040406',
          stormSlateCloud: '#333a47',
          bloodRedRim: '#c80d1e',
          deepRedStudioBackdrop: '#140204',
          satinBloodFace: '#42040a',
          sodiumAmberAccent: '#d8882a',
          coldMoonKey: '#d4e0ee',
        },
        purpleHits: 0,
      },
      camera: {
        smoothingAndShakePolicy: 'Zero violent camera shake or teleport glitches; ultra-gentle architectural bob allowed only on stairs/EMPIRE space',
        continuousForwardRule: 'Scene 24 intro advances monotonically along -Z through every street, subway, underwater, stage, and Computer Screen beat including 360° roll transitions',
        dynamicSequencer: 'Seeded mulberry32 shuffle-bag sequencer (default seed 2409) varies beat order/lenses without breaking monotonic -Z splines',
      },
      characters: {
        hero: 'Hero performer .vsplat / articulated CharacterRig + jaw-synced performance',
        lotty: 'Lotty .vsplat / stylized nocturnal performer across Scenes 1, 8, 23',
        crowd: 'InstancedCrowdSystem (walk/cheer/sit modes) swapped dynamically with crowd-*.glb clones when imported',
        baddie: 'VIP Baddie (baddie-blonde-phone-meshy.glb) positioned in Scene 24 concert VIP deck',
        riders: 'Dirtbike stunt riders (prop-dirt-bike-rider-meshy.glb) & sculpted lowrider drivers seated behind windshield',
      },
      vehicles: {
        lowriders: '3 parametric 56-station Catmull-Rom lofted hero lowriders (createHeroCar: obsidian, satin-crimson, gunmetal; zero BoxGeometry; spinning/steering wheels radius 0.355m; hydraulic bounce)',
        dirtBikes: 'Speed-ramped slow-mo wheelie/drift/jump #24 dirt bikes (prop-dirt-bike-meshy.glb + tubular fallback)',
        subwayTrain: 'ONE 7-car MetroExpressTrain with aerodynamic end cabs, bogie trucks, rotating steel wheels grounded at railTopY=-8.36, 8K car side + 4K steel/grime PBR',
        cityBusesAndTraffic: 'Multi-lane rally cars & nocturnal city buses with lit windows and wet tire spray',
      },
      sound: {
        engine: 'Web Audio API (AudioClock) + offline renderOfflineMixedAudioBuffer',
        bpm: BPM,
        audioEndSec: AUDIO_END,
        totalDurationSec: TOTAL_DURATION,
        layers: ['99 BPM sub-bass heartbeat', 'rain noise bed', 'subway rumble filter', 'underwater muffled lowpass', 'aerial wind', 'crowd roar', 'CRT static -> exact silence after 222.98s'],
        expectedFiles: ['raindrops-2.wav (master audio)', 'vocal stem .wav/.mp3', 'jaw lip-sync .json'],
        mixBehavior: 'Master WAV/video clock takes precedence when dropped; procedural multi-layer bed plays deterministically otherwise',
      },
      render: {
        pipeline: 'Deterministic offline frame-by-frame WebCodecs VideoEncoder (H.264 AVC preferred, VP9 fallback) + Mediabunny MP4/WebM muxer + supersampled PNG stills',
        resolutions: {
          '720p': '960x720 (4:3)',
          '1080p': '1440x1080 (4:3)',
          '4k': '2880x2160 (4:3 native, no fake upscaling)',
          '8k': '5760x4320 (4:3 native, VRAM-guarded, no fake upscaling)',
        },
        fpsOptions: [24, 30],
        containers: ['mp4', 'webm'],
        pieceRanges: 'Full timeline (0..227.83s), scene loops (24s / 14s), or Partial In/Out piece ranges for safe 8K chunked rendering',
        hardwareLimits: '8K (5760x4320 4:3) requires high GPU maxTextureSize & VRAM; probeHighResExportCapability warns plainly and falls back to 1080p if allocation fails',
        determinismRules: ['Fixed dt per frame (1/fps)', 'Strict waiting on GPU/video readiness before encode', 'Zero UI overlays in rendered canvas'],
      },
      signsAndCredits: {
        flatCreditSigns: [
          'empire-intro-v2.mp4',
          'sign-arg-management-90s.mp4',
          'sign-lottydarko.png',
          'sign-directed-by-jolaade-adeleye.png',
          'sign-written-and-composed-by-lottydarko.png',
          'sign-raindrops-in-the-night.png',
          'sign-executive-produced-alexander-clark.png',
          'TAKE THE STAIRS (Scene 27 flashing classic basketball scoreboard)',
        ],
        removedOrBanned: ['NO sign-courtside.png / COURTSIDE sign anywhere', 'NO cigarette picture on Hollywood Sunshine blimp', 'NO Eye-Scene window ending in Scene 24 or 28'],
        ledTypography: 'Red Digital Basketball Scoreboard Dot-Matrix LED ("Graduate" font), continuous stadium flash + chasing border bulbs',
        blimpRule: 'Moving 3D metallic blimp with crisp red HOLLYWOOD SUNSHINE scrolling LED scoreboard side, zero cigarette art',
        endingRule: 'Scene 24 Raindrops Intro pushes into a dark grimy room on a retro CRT TV fading to static forever; Scene 28 Lowrider pushes onto a dark CRT Computer Screen workstation',
      },
      canonLaws: [
        'NO purple, pink, magenta, or violet lights, fog, sky, or slabs anywhere (purpleHits === 0)',
        'TAKE THE STAIRS is canon name for Scene 27 (classic scoreboard + super-high EMPIRE skyscraper summit)',
        'Every sky dome & window building facade uses JPG/PNG textures with rotation=0 and upright world-unit UVs (no .hdr)',
        'Never upscale lower-res textures or renders and label them 8K/12K (train car side is honest 8192x2048; facades 2048; skies 4096x2048)',
        'Lowriders must use sculpted Catmull-Rom lofted meshes (boxGeometryPartsInCars === 0)',
        'Hero signs & computer screens must never crop at 4:3 frame edges or clip through buildings',
      ],
      openDefects,
      collaborationFromMuse: [
        '6 runtime flat ZIPs ready to drop in browser: raindrops-ALL-FILES-FLAT-v4-2026-12-15.zip, raindrops-REALISM-ASSETS-FLAT-2026-12-16.zip, empire-3D-BLACK-STUDIO-FLAT-2026-12-16.zip, raindrops-TRAIN-TEXTURES-FLAT-2026-12-16.zip, raindrops-LOWRIDERS-FLAT-2026-12-16.zip',
        'Final vocal stem & master raindrops-2.wav for final Mediabunny mux',
        'If 8K piecewise MP4 stitching requires desktop ffmpeg concat, confirm preferred segment duration (10s–15s per chunk)',
      ],
      nextBuildPlan: [
        '1. Verify TypeScript compile + ESLint clean across all 28 scenes & engine modules.',
        '2. Run headless verification audit on Scenes 24, 26, 27, 28 asserting purple=0, BoxGeometry=0 in lowriders, cropsChecked>0, clipIntersections=0, skyVisible=true, continuous -Z motion, and seamless 432m loop.',
        '3. In browser: drop all flat asset ZIPs, check Realism Checker GREEN (0 issues), export proof stills (Intro 13-pack, Lowrider 5-pack, Scene 26 & 27 3-packs), then render 1080p MP4 proof before 4K/8K piecewise export.',
      ],
    },
    liveRealismChecks: checksMap,
    latestRealismCheck: checkerResult,
    trainRideMetrics: trainRideMetrics ?? checkerResult?.trainRideMetrics ?? null,
  };
}

export function buildProjectBlueprintMarkdown(
  status: AssetStatus | null,
  checkerResult: RealismCheckResult | null,
  multiSceneChecks?: Record<number, RealismCheckResult>,
  trainRideMetrics?: TrainRideMetrics | null,
): string {
  const p = buildProjectBlueprintPayload(status, checkerResult, multiSceneChecks, trainRideMetrics);
  const s = p.sections;
  const out: string[] = [
    `# ${p.title}`,
    ``,
    `Generated: \`${p.generatedAtIso}\``,
    ``,
    `## 1. PROJECT`,
    `- **Name**: ${s.project.name}`,
    `- **Stack**: ${s.project.stack}`,
    `- **Tempo & Runtime**: ${s.project.bpm} BPM (${s.project.beatIntervalSec.toFixed(4)}s/beat) | Audio ends ${s.project.audioEndSec}s | Master ${s.project.totalDurationSec}s | ${s.project.totalScenes} scenes`,
    `- **Entry Files**: ${s.project.entryFiles.join(', ')}`,
    `- **Source File Map (${Object.keys(s.project.sourceFileMap).length} files)**:`,
    ...Object.entries(s.project.sourceFileMap).map(([file, desc]) => `  - \`${file}\`: ${desc}`),
    ``,
    `## 2. SCENES (1–${s.scenes.length})`,
    ...s.scenes.flatMap((sc) => [
      `### Scene ${sc.id}: ${sc.title}`,
      `- **Role / Cycle**: ${sc.role} (\`${sc.loopDurationSec}\`)`,
      `- **Camera**: ${sc.camera}`,
      `- **Subjects**: ${sc.subjects}`,
      `- **Assets & Slots**: ${sc.assetsAndSlots}`,
      `- **Lighting & Palette**: ${sc.lightingAndPalette}`,
      `- **Effects**: ${sc.effects}`,
      `- **Known Defects**: ${sc.knownDefects}`,
    ]),
    ``,
    `## 3. ASSET LOADER`,
    `- **SPZ Decompression**: ${s.assetLoader.spzZstdNote}`,
    `| Slot | Expected Filenames | Types | Live Status | Fallback |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
    ...s.assetLoader.slots.map(
      (r) => `| ${r.slot} | ${r.expectedFilenames} | ${r.types} | ${r.status} | ${r.fallback} |`,
    ),
    ``,
    `## 4. WORLD`,
    `- **Skies**: ${s.world.skies.join(' | ')}`,
    `- **Clouds & Fog**: ${s.world.cloudsAndFog}`,
    `- **Buildings**: ${s.world.buildings}`,
    `- **Highways & Ground**: ${s.world.highwaysAndGround}`,
    `- **Trains**: ${s.world.trains}`,
    `- **Signs & Marquees**: ${s.world.signsAndMarquees}`,
    `- **People & Crowd**: ${s.world.peopleAndCrowd}`,
    `- **Textures vs Sprites**: ${s.world.texturesVsSprites}`,
    `- **Palette Hexes**: ${Object.entries(s.world.paletteHex).map(([k, v]) => `${k}=\`${v}\``).join(', ')} (purpleHits=${s.world.purpleHits})`,
    ``,
    `## 5. CAMERA`,
    `- **Smoothing**: ${s.camera.smoothingAndShakePolicy}`,
    `- **Forward Rule**: ${s.camera.continuousForwardRule}`,
    `- **Sequencer**: ${s.camera.dynamicSequencer}`,
    ``,
    `## 6. CHARACTERS`,
    ...Object.entries(s.characters).map(([k, v]) => `- **${k}**: ${v}`),
    ``,
    `## 7. VEHICLES`,
    ...Object.entries(s.vehicles).map(([k, v]) => `- **${k}**: ${v}`),
    ``,
    `## 8. SOUND`,
    `- **Engine**: ${s.sound.engine} | ${s.sound.bpm} BPM | Silence after ${s.sound.audioEndSec}s`,
    `- **Layers**: ${s.sound.layers.join(', ')}`,
    `- **Expected Files**: ${s.sound.expectedFiles.join(', ')}`,
    `- **Mix**: ${s.sound.mixBehavior}`,
    ``,
    `## 9. RENDER`,
    `- **Pipeline**: ${s.render.pipeline}`,
    `- **Resolutions**: ${Object.entries(s.render.resolutions).map(([k, v]) => `${k}=${v}`).join(' | ')}`,
    `- **FPS / Containers**: ${s.render.fpsOptions.join('/')} fps | ${s.render.containers.join(', ').toUpperCase()}`,
    `- **Piece Ranges**: ${s.render.pieceRanges}`,
    `- **Hardware Limits**: ${s.render.hardwareLimits}`,
    ``,
    `## 10. SIGNS / CREDITS`,
    `- **Flat Signs**: ${s.signsAndCredits.flatCreditSigns.join(', ')}`,
    `- **Banned / Removed**: ${s.signsAndCredits.removedOrBanned.join(' | ')}`,
    `- **Typography**: ${s.signsAndCredits.ledTypography}`,
    `- **Blimp**: ${s.signsAndCredits.blimpRule}`,
    `- **Ending**: ${s.signsAndCredits.endingRule}`,
    ``,
    `## 11. CANON LAWS`,
    ...s.canonLaws.map((l) => `- ${l}`),
    ``,
    `## 12. OPEN DEFECTS & LIVE REALISM CHECKER RESULTS`,
    ...s.openDefects.map((d) => `- ${d}`),
    ...Object.entries(p.liveRealismChecks).flatMap(([sid, res]) => [
      `- **Scene ${sid} Live Audit**: \`${res.summaryLine}\``,
      ...res.problems.slice(0, 6).map((pr) => `  - [${pr.code}] ${pr.objectName}: ${pr.whatIsWrong}`),
    ]),
    ...(p.trainRideMetrics
      ? [
          `- **Train Ride Metrics**: ${p.trainRideMetrics.durationSec.toFixed(2)}s (${p.trainRideMetrics.travelMeters.toFixed(1)}m @ avg ${p.trainRideMetrics.avgSpeedMps.toFixed(1)} m/s, peak ${p.trainRideMetrics.peakSpeedMps.toFixed(1)} m/s)`,
        ]
      : []),
    ``,
    `## 13. COLLABORATION (NEEDED FROM MUSE)`,
    ...s.collaborationFromMuse.map((c) => `- ${c}`),
    ``,
    `## 14. NEXT BUILD PLAN`,
    ...s.nextBuildPlan.map((n) => `- ${n}`),
    ``,
  ];
  return out.join('\n');
}

function triggerDownloadText(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBlueprintFiles(
  status: AssetStatus | null,
  checkerResult: RealismCheckResult | null,
  multiSceneChecks?: Record<number, RealismCheckResult>,
  trainRideMetrics?: TrainRideMetrics | null,
): void {
  const md = buildProjectBlueprintMarkdown(status, checkerResult, multiSceneChecks, trainRideMetrics);
  const json = JSON.stringify(
    buildProjectBlueprintPayload(status, checkerResult, multiSceneChecks, trainRideMetrics),
    null,
    2,
  );
  triggerDownloadText(md, 'raindrops-blueprint.md', 'text/markdown;charset=utf-8');
  window.setTimeout(() => {
    triggerDownloadText(json, 'raindrops-blueprint.json', 'application/json;charset=utf-8');
  }, 220);
}
