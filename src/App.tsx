import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  EyeOff,
  FolderOpen,
  Upload,
  X,
  Film,
  Video,
  Trash2,
  CheckCircle2,
  Circle,
  Clapperboard,
  Shuffle,
  Download,
  Camera,
  Images,
  Layers,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import {
  SCENES,
  PROOF_TIMESTAMPS,
  TOTAL_DURATION,
  SceneId,
  evaluateSongState,
  formatTimecode,
} from './engine/songMap';
import { CameraMode } from './engine/cinematicDirector';
import { AudioClock } from './engine/audioClock';
import { AssetStore, AssetStatus } from './engine/AssetStore';
import { QualityMode, RoomStage, RoomSimulation } from './engine/RoomStage';
import {
  evaluateMixAt,
  evaluateMixZoomAt,
  generateCinematicMix,
  nextMixSeed,
} from './engine/cinematicMix';
import {
  ExportContainer,
  ExportFps,
  ExportProgress,
  ExportResolution,
  ExportTarget,
  HighResCapabilityProbe,
  VideoExportResult,
  probeHighResExportCapability,
  renderStillFrame,
  renderVideoDeterministically,
} from './engine/videoExporter';
import { normalizeSeed, randomSeed } from './engine/beatSequencer';
import {
  INTRO_LABEL_STILL_PRESETS,
  LOWRIDER_PROOF_STILL_PRESETS,
  exportAllStillsContactSheetAndZip,
  exportIntroLabelStillsPack,
  exportLowriderProofPack,
  exportSceneStills3Pack,
  exportThumbnailsPack,
} from './engine/filmStills';
import { drawScene22BroadcastHud } from './scenes/scene22Hud';
import { EyeRoomSimulation } from './scenes/scene1EyeRoom';
import { PossessedLevitationSimulation } from './scenes/scene2PossessedLevitation';
import { CloneRoomSimulation } from './scenes/scene3CloneRoom';
import { AutopsySimulation } from './scenes/scene4Autopsy';
import { FuneralSimulation } from './scenes/scene5Funeral';
import { TubeRowSimulation } from './scenes/scene6TubeRow';
import { ScientistTestingSimulation } from './scenes/scene7ScientistTesting';
import { LineupSimulation } from './scenes/scene8Lineup';
import { FloodSimulation } from './scenes/scene9Flood';
import { ChurchSimulation } from './scenes/scene10Church';
import { LectureSimulation } from './scenes/scene11Lecture';
import { GlassBoxSimulation } from './scenes/scene12GlassBox';
import { BaptismSimulation } from './scenes/scene13Baptism';
import { PhoneSimulation } from './scenes/scene14Phone';
import { SpeakerRoomSimulation } from './scenes/scene15SpeakerRoom';
import { DoorSimulation } from './scenes/scene16Door';
import { WhiteComputerRoomSimulation } from './scenes/scene17WhiteComputerRoom';
import { ConveyorBeltSimulation } from './scenes/scene18ConveyorBelt';
import { VendingMachineSimulation } from './scenes/scene19VendingMachine';
import { ElevatorSimulation } from './scenes/scene20Elevator';
import { DollhouseSimulation } from './scenes/scene21Dollhouse';
import { CommercialSimulation } from './scenes/scene22Commercial';
import { HotLottyNearYouSimulation } from './scenes/scene23HotLottyNearYou';
import {
  INTRO_CYCLE_SEC,
  RaindropsIntroSimulation,
  evalWarpedIntroU,
} from './scenes/scene24Intro';
import { DirtBikesSimulation } from './scenes/scene25DirtBikes';
import { Empire3dSimulation } from './scenes/scene26Empire3d';
import { TakeTheStairsSimulation } from './scenes/scene27TakeTheStairs';
import { LowriderBrollSimulation } from './scenes/scene28LowriderBroll';
import { RealismCheckResult, TrainRideMetrics, runRealismCheck } from './engine/realismChecker';
import { downloadBlueprintFiles } from './engine/blueprintExport';

function createSimulation(id: SceneId): RoomSimulation {
  switch (id) {
    case 1:
      return new EyeRoomSimulation();
    case 2:
      return new PossessedLevitationSimulation();
    case 3:
      return new CloneRoomSimulation();
    case 4:
      return new AutopsySimulation();
    case 5:
      return new FuneralSimulation();
    case 6:
      return new TubeRowSimulation();
    case 7:
      return new ScientistTestingSimulation();
    case 8:
      return new LineupSimulation();
    case 9:
      return new FloodSimulation();
    case 10:
      return new ChurchSimulation();
    case 11:
      return new LectureSimulation();
    case 12:
      return new GlassBoxSimulation();
    case 13:
      return new BaptismSimulation();
    case 14:
      return new PhoneSimulation();
    case 15:
      return new SpeakerRoomSimulation();
    case 16:
      return new DoorSimulation();
    case 17:
      return new WhiteComputerRoomSimulation();
    case 18:
      return new ConveyorBeltSimulation();
    case 19:
      return new VendingMachineSimulation();
    case 20:
      return new ElevatorSimulation();
    case 21:
      return new DollhouseSimulation();
    case 22:
      return new CommercialSimulation();
    case 23:
      return new HotLottyNearYouSimulation();
    case 24:
      return new RaindropsIntroSimulation();
    case 25:
      return new DirtBikesSimulation();
    case 26:
      return new Empire3dSimulation();
    case 27:
      return new TakeTheStairsSimulation();
    case 28:
      return new LowriderBrollSimulation();
    default:
      return new EyeRoomSimulation();
  }
}

const INITIAL_ASSET_STATUS: AssetStatus = {
  heroModelName: null,
  heroType: 'none',
  perfModelName: null,
  scientistNames: [null, null, null],
  lottyModelName: null,
  crowdGlbCount: 0,
  crowdGlbNames: [],
  baddieGlbCount: 0,
  baddieGlbNames: [],
  empireVideoName: null,
  argVideoName: null,
  brandTextureNames: { empire: null, hollywoodPack: null, lottydarko: null },
  signAssetCount: 0,
  signAssetNames: [],
  geminiGraphicsCount: 0,
  geminiGraphicsNames: [],
  animatedMarqueeCount: 5,
  clipsLoaded: [],
  roomName: null,
  roomType: 'fallback-gothic',
  roomFloorMeasuredY: -1.5,
  roomCaptureHeight: 1.5,
  roomSplatCount: 0,
  roomError: null,
  heroError: null,
  videoName: null,
  audioName: null,
  isVideoStream: false,
  vocalStemName: null,
  jawJsonName: null,
  monarchImageCount: 0,
  monarchImageNames: [],
  albumCoverCount: 0,
  albumCoverNames: [],
  propGlbCount: 0,
  propGlbNames: [],
  customTextureCount: 0,
  customTextureNames: [],
  sketchRefCount: 7,
  sketchRefNames: [],
  dirtbikeCount: 0,
  dirtbikeNames: [],
  dirtbikeRiderCount: 0,
  dirtbikeRiderNames: [],
  courtCount: 0,
  courtNames: [],
  hdriCount: 0,
  hdriNames: [],
  skyCount: 0,
  skyNames: [],
  skylineCount: 0,
  skylineNames: [],
  pbrCount: 0,
  pbrNames: [],
  pbrDimensions: {},
  spriteCount: 0,
  spriteNames: [],
  infraGlbCount: 0,
  infraGlbNames: [],
  empireStudioReady: false,
  empireStudioNames: [],
  failedFiles: [],
  notice: null,
  restoringFromDb: false,
  hasSavedCache: false,
};

export default function App() {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const scene22HudCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stageRef = useRef<RoomStage | null>(null);
  const assetsRef = useRef<AssetStore | null>(null);
  const audioRef = useRef<AudioClock | null>(null);

  const [sceneId, setSceneId] = useState<SceneId>(24);
  const [cameraMode, setCameraMode] = useState<CameraMode>('sequence');
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [playing, setPlaying] = useState<boolean>(true);
  const [timeSec, setTimeSec] = useState<number>(0);
  const [fps, setFps] = useState<number>(60);
  const [soundOn, setSoundOn] = useState<boolean>(false);
  const [cleanMode, setCleanMode] = useState<boolean>(false);
  const [assetsOpen, setAssetsOpen] = useState<boolean>(false);
  const [renderOpen, setRenderOpen] = useState<boolean>(false);
  const [draggingFiles, setDraggingFiles] = useState<boolean>(false);
  const [assetStatus, setAssetStatus] = useState<AssetStatus>(INITIAL_ASSET_STATUS);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hideMissingBar, setHideMissingBar] = useState(false);
  const [realismCheck, setRealismCheck] = useState<RealismCheckResult | null>(null);
  const [sceneLoadError, setSceneLoadError] = useState<string | null>(null);
  const multiSceneChecksRef = useRef<Record<number, RealismCheckResult>>({});
  const latestTrainMetricsRef = useRef<TrainRideMetrics | null>(null);

  // Automatic Cinematic Mix
  const [mixEnabled, setMixEnabled] = useState<boolean>(false);
  const [mixSeed, setMixSeed] = useState<number>(1047);
  const mixPlan = useMemo(() => generateCinematicMix(mixSeed), [mixSeed]);
  const mixEval = useMemo(() => evaluateMixAt(mixPlan, timeSec), [mixPlan, timeSec]);
  const activeDisplaySceneId: SceneId = mixEnabled ? mixEval.cut.sceneId : sceneId;

  // Dynamic Seeded Sequence System (Scene 24 / 25 & stage)
  const [seqSeed, setSeqSeed] = useState<number>(2409);
  const [seqBeatsOpen, setSeqBeatsOpen] = useState<boolean>(false);
  const [seqSummary, setSeqSummary] = useState<{ seed: number; beats: string[] } | null>(null);

  // Deterministic Renderer UI state (Mediabunny MP4/WebM + 720p/1080p/4K/8K)
  const [exportTarget, setExportTarget] = useState<ExportTarget>('scene');
  const [exportRes, setExportRes] = useState<ExportResolution>('720p');
  const [exportContainer, setExportContainer] = useState<ExportContainer>('mp4');
  const [exportFps, setExportFps] = useState<ExportFps>(24);
  const [partialRenderEnabled, setPartialRenderEnabled] = useState<boolean>(false);
  const [renderStartSec, setRenderStartSec] = useState<number>(0);
  const [renderEndSec, setRenderEndSec] = useState<number>(42);
  const [highResConfirmed, setHighResConfirmed] = useState<boolean>(false);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<VideoExportResult | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [highResProbe, setHighResProbe] = useState<HighResCapabilityProbe | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const effectiveStartSec = partialRenderEnabled
    ? Math.max(0, Math.min(TOTAL_DURATION - 0.5, renderStartSec))
    : 0;
  const effectiveEndSec = partialRenderEnabled
    ? Math.max(effectiveStartSec + 0.5, Math.min(TOTAL_DURATION, renderEndSec))
    : TOTAL_DURATION;
  const effectiveDurationSec = Math.max(0.5, effectiveEndSec - effectiveStartSec);
  const effectiveTotalFrames = Math.max(1, Math.ceil(effectiveDurationSec * exportFps));

  const playingRef = useRef(playing);
  const timeRef = useRef(timeSec);
  const sceneIdRef = useRef(sceneId);
  const cameraModeRef = useRef(cameraMode);
  const mixEnabledRef = useRef(mixEnabled);
  const mixPlanRef = useRef(mixPlan);
  const isRenderingRef = useRef(isRendering);

  playingRef.current = playing;
  sceneIdRef.current = sceneId;
  cameraModeRef.current = cameraMode;
  mixEnabledRef.current = mixEnabled;
  mixPlanRef.current = mixPlan;
  isRenderingRef.current = isRendering;

  const drawLiveScene22Hud = useCallback((t: number) => {
    const c = scene22HudCanvasRef.current;
    if (!c) return;
    if (c.width !== 960 || c.height !== 720) {
      c.width = 960;
      c.height = 720;
    }
    const ctx = c.getContext('2d');
    if (ctx) drawScene22BroadcastHud(ctx, 960, 720, t);
  }, []);

  const seekTo = useCallback((sec: number) => {
    if (isRenderingRef.current) return;
    const clamped = Math.max(0, Math.min(TOTAL_DURATION, sec));
    timeRef.current = clamped;
    setTimeSec(clamped);
    audioRef.current?.syncMedia(clamped, playingRef.current);
  }, []);

  const restart = useCallback(() => {
    if (isRenderingRef.current) return;
    timeRef.current = 0;
    setTimeSec(0);
    setPlaying(true);
    audioRef.current?.syncMedia(0, true);
  }, []);

  const runLiveRealismCheck = useCallback(() => {
    const stage = stageRef.current;
    const assets = assetsRef.current;
    if (!stage || !assets) return null;
    const activeId = stage.getActiveSceneId();
    const sim = stage.getActiveSimulation() as {
      getLoadError?: () => string | null;
      getTrainRideMetrics?: () => TrainRideMetrics;
      getCrowdCount?: () => number;
    } | null;
    const trainMetrics = sim?.getTrainRideMetrics?.();
    if (trainMetrics) latestTrainMetricsRef.current = trainMetrics;
    const res = runRealismCheck({
      scene: stage.scene,
      camera: stage.camera,
      assets,
      sceneId: activeId,
      trainRideMetrics: trainMetrics,
      crowdCount: sim?.getCrowdCount?.(),
    });
    multiSceneChecksRef.current[activeId] = res;
    setRealismCheck(res);
    setSceneLoadError(sim?.getLoadError?.() ?? null);
    return res;
  }, []);

  const togglePlay = useCallback(() => {
    if (isRenderingRef.current) return;
    setPlaying((prev) => {
      const next = !prev;
      if (next && timeRef.current >= TOTAL_DURATION - 0.05) {
        timeRef.current = 0;
        setTimeSec(0);
      }
      audioRef.current?.syncMedia(timeRef.current, next);
      return next;
    });
  }, []);

  // Initialize Three.js RoomStage once + hydrate IndexedDB cache
  useEffect(() => {
    const mount = canvasMountRef.current;
    const frame = frameRef.current;
    if (!mount || !frame) return;

    const assets = new AssetStore();
    const audio = new AudioClock();
    const stage = new RoomStage(mount);
    stage.setQualityMode(qualityMode);
    stage.onFpsUpdate = (measured) => setFps(measured);

    assetsRef.current = assets;
    audioRef.current = audio;
    stageRef.current = stage;
    assets.setRenderer(stage.renderer);

    const unsubAssets = assets.subscribe(() => {
      setAssetStatus({ ...assets.status });
      const activeMedia = assets.audioElement ?? assets.videoElement;
      if (activeMedia) {
        audio.attachMediaElement(activeMedia);
        audio.syncMedia(timeRef.current, playingRef.current);
      }
      stage.notifyAssetsChanged(assets);
      window.setTimeout(() => runLiveRealismCheck(), 90);
    });
    setAssetStatus({ ...assets.status });

    stage.setSeed(seqSeed);
    stage.setSimulation(createSimulation(sceneIdRef.current), assets);
    setSeqSummary(stage.getActiveSequenceSummary());
    window.setTimeout(() => runLiveRealismCheck(), 140);
    assets.hydrateFromIndexedDb().catch((err) => {
      setLoadError(err instanceof Error ? err.message : String(err));
    });

    const resizeObserver = new ResizeObserver(() => {
      if (!frameRef.current || !stageRef.current) return;
      stageRef.current.resize(
        frameRef.current.clientWidth,
        frameRef.current.clientHeight,
      );
    });
    resizeObserver.observe(frame);

    let frameId = 0;
    let lastPerf = performance.now();
    let lastUiSync = 0;
    let unmounted = false;

    const afterDraw = (cb: () => void) => {
      const gl = stage.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (unmounted) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (unmounted) return;
      const now = performance.now();
      const rawDt = Math.min(0.1, (now - lastPerf) / 1000);
      lastPerf = now;

      if (!isRenderingRef.current) {
        let t = timeRef.current;
        const isPlaying = playingRef.current;

        const loadedMedia = assets.audioElement ?? assets.videoElement;
        if (isPlaying) {
          if (loadedMedia && !loadedMedia.paused && !Number.isNaN(loadedMedia.currentTime)) {
            t = Math.min(TOTAL_DURATION, loadedMedia.currentTime);
          } else {
            t = Math.min(TOTAL_DURATION, t + rawDt);
          }
          if (assets.audioElement && assets.videoElement) {
            if (assets.videoElement.paused) {
              assets.videoElement.play().catch(() => {});
            }
            if (Math.abs(assets.videoElement.currentTime - t) > 0.25) {
              try {
                assets.videoElement.currentTime = t % Math.max(0.5, assets.videoElement.duration || TOTAL_DURATION);
              } catch {
                // ignore seek error before metadata
              }
            }
          }
          timeRef.current = t;
          if (t >= TOTAL_DURATION) {
            playingRef.current = false;
            setPlaying(false);
          }
        }

        let targetScene = sceneIdRef.current;
        let targetCam = cameraModeRef.current;
        let mixZoomMult = 1;
        if (mixEnabledRef.current) {
          const m = evaluateMixAt(mixPlanRef.current, t);
          targetScene = m.cut.sceneId;
          targetCam = m.cut.cameraMode;
          mixZoomMult = evaluateMixZoomAt(m.cut, t);
          if (isPlaying && m.nextCut && m.timeUntilNext <= 1.2) {
            stage.prewarmSimulation(
              m.nextCut.sceneId,
              () => createSimulation(m.nextCut!.sceneId),
              assets,
            );
          }
        }

        const introU = targetScene === 24 ? evalWarpedIntroU(t % INTRO_CYCLE_SEC) : 0;
        audio.syncMedia(t, isPlaying);
        audio.updateProceduralPulse(t, isPlaying, targetScene, introU);

        if (stage.getActiveSceneId() !== targetScene) {
          stage.activateScene(targetScene, () => createSimulation(targetScene), assets);
        }

        const song = evaluateSongState(t);
        stage.renderFrame(song, isPlaying ? rawDt : 0, assets, targetCam, mixZoomMult);

        if (targetScene === 22) {
          drawLiveScene22Hud(t);
        }

        if (now - lastUiSync > 90) {
          lastUiSync = now;
          setTimeSec(t);
        }
      }

      if (stage.isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (stage.isSoftwareGl) {
      stage.renderFrame(evaluateSongState(0), 0, assets, cameraModeRef.current);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      unmounted = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      unsubAssets();
      stage.dispose();
      audio.dispose();
      assets.dispose();
    };
  }, [drawLiveScene22Hud]);

  // Switch scene simulation immediately when sceneId, Cinematic Mix, or seqSeed changes
  useEffect(() => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    const t = timeRef.current;
    const targetScene = mixEnabled ? evaluateMixAt(mixPlan, t).cut.sceneId : sceneId;
    stageRef.current.setSeed(seqSeed);
    stageRef.current.activateScene(
      targetScene,
      () => createSimulation(targetScene),
      assetsRef.current,
    );
    setSeqSummary(stageRef.current.getActiveSequenceSummary());
    if (targetScene === 22) {
      drawLiveScene22Hud(t);
    }
    const timer = window.setTimeout(() => runLiveRealismCheck(), 90);
    return () => window.clearTimeout(timer);
  }, [sceneId, mixEnabled, mixPlan, seqSeed, drawLiveScene22Hud, runLiveRealismCheck]);

  useEffect(() => {
    audioRef.current?.setSoundEnabled(soundOn);
  }, [soundOn]);

  useEffect(() => {
    stageRef.current?.setQualityMode(qualityMode);
  }, [qualityMode]);

  useEffect(() => {
    if (!renderOpen || (exportRes !== '4k' && exportRes !== '8k')) {
      setHighResProbe(null);
      return;
    }
    let canceled = false;
    probeHighResExportCapability(stageRef.current, exportRes, exportContainer, exportFps).then((probe) => {
      if (!canceled) setHighResProbe(probe);
    });
    return () => {
      canceled = true;
    };
  }, [renderOpen, exportRes, exportContainer, exportFps]);

  // Keyboard shortcuts: 1-9 & 0 (10), [ / ] step scene, Space play/pause, R restart, V camera mode, C realism check, H/Esc clean mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement &&
        e.target.type !== 'range'
      ) {
        return;
      }
      if (e.key >= '1' && e.key <= '9') {
        setSceneId(Number(e.key) as SceneId);
      } else if (e.key === '0') {
        setSceneId(10);
      } else if (e.key === '[') {
        setSceneId((s) => (s > 1 ? ((s - 1) as SceneId) : 28));
      } else if (e.key === ']') {
        setSceneId((s) => (s < 28 ? ((s + 1) as SceneId) : 1));
      } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        restart();
      } else if (e.key === 'v' || e.key === 'V') {
        setCameraMode((m) => (m === 'sequence' ? 'one-take' : 'sequence'));
      } else if (e.key === 'c' || e.key === 'C') {
        runLiveRealismCheck();
      } else if (e.key === 'h' || e.key === 'H') {
        setCleanMode((v) => !v);
        setAssetsOpen(false);
      } else if (e.key === 'Escape') {
        setCleanMode(false);
        setAssetsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, restart, runLiveRealismCheck]);

  const handleMultiFiles = useCallback(async (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !assetsRef.current) return;
    setLoadError(null);
    try {
      await assetsRef.current.loadAutoSortedFiles(files, true);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load dropped assets.');
    }
  }, []);

  const handleClearCache = useCallback(async () => {
    if (!assetsRef.current) return;
    await assetsRef.current.clearCachedAssets();
  }, []);

  const handleToggleMix = useCallback(() => {
    setMixEnabled((prev) => {
      const next = !prev;
      setExportTarget(next ? 'mix' : 'scene');
      return next;
    });
  }, []);

  const handleRemix = useCallback(() => {
    setMixSeed((s) => nextMixSeed(s));
    setMixEnabled(true);
    setExportTarget('mix');
  }, []);

  const handleStartVideoRender = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    if ((exportRes === '4k' || exportRes === '8k') && !highResConfirmed) {
      setExportNotice(`Confirm ${exportRes.toUpperCase()} render warning before starting native high-res export.`);
      return;
    }
    const wasPlaying = playingRef.current;
    const savedTime = timeRef.current;
    setPlaying(false);
    audioRef.current?.syncMedia(savedTime, false);

    const abort = new AbortController();
    exportAbortRef.current = abort;
    setIsRendering(true);
    setExportResult(null);
    setExportNotice(null);
    setExportProgress({
      phase: 'preparing',
      frame: 0,
      totalFrames: effectiveTotalFrames,
      timeSec: effectiveStartSec,
      percent: 0,
      sceneId: activeDisplaySceneId,
      statusText: partialRenderEnabled
        ? `Initializing partial render (${formatTimecode(effectiveStartSec)}–${formatTimecode(effectiveEndSec)})...`
        : 'Initializing Mediabunny deterministic render...',
    });

    try {
      const result = await renderVideoDeterministically({
        stage: stageRef.current,
        assets: assetsRef.current,
        target: exportTarget,
        selectedSceneId: sceneId,
        cameraMode,
        mixPlan,
        resolution: exportRes,
        container: exportContainer,
        fps: exportFps,
        startSec: effectiveStartSec,
        endSec: effectiveEndSec,
        createSimulation,
        signal: abort.signal,
        onProgress: (info) => setExportProgress(info),
      });
      setExportResult(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportNotice('Render canceled.');
      } else {
        setExportNotice(err instanceof Error ? err.message : 'Video render failed.');
      }
    } finally {
      exportAbortRef.current = null;
      setIsRendering(false);
      timeRef.current = savedTime;
      setTimeSec(savedTime);
      audioRef.current?.syncMedia(savedTime, wasPlaying);
      setPlaying(wasPlaying);
    }
  }, [exportTarget, sceneId, cameraMode, mixPlan, exportRes, exportContainer, exportFps, partialRenderEnabled, effectiveStartSec, effectiveEndSec, effectiveTotalFrames, highResConfirmed, activeDisplaySceneId]);

  const handleRenderStill = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    setExportNotice(null);
    try {
      const t = timeRef.current;
      const targetScene = mixEnabled ? evaluateMixAt(mixPlan, t).cut.sceneId : sceneId;
      const targetCam = mixEnabled ? evaluateMixAt(mixPlan, t).cut.cameraMode : cameraMode;
      const res = await renderStillFrame({
        stage: stageRef.current,
        assets: assetsRef.current,
        sceneId: targetScene,
        cameraMode: targetCam,
        timeSec: t,
        resolution: exportRes,
      });
      setExportNotice(
        res.fallbackWarning
          ? `Saved still frame (${res.width}×${res.height}): ${res.filename} — ${res.fallbackWarning}`
          : `Saved still frame (${res.width}×${res.height}): ${res.filename}`,
      );
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Still export failed.');
    }
  }, [mixEnabled, mixPlan, sceneId, cameraMode, exportRes]);

  const handleExportFilmStills = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    const wasPlaying = playingRef.current;
    const savedTime = timeRef.current;
    setPlaying(false);
    audioRef.current?.syncMedia(savedTime, false);

    const abort = new AbortController();
    exportAbortRef.current = abort;
    setIsRendering(true);
    setExportResult(null);
    setExportNotice(null);
    setExportProgress({
      phase: 'preparing',
      frame: 0,
      totalFrames: SCENES.length * 3,
      timeSec: 0,
      percent: 0,
      sceneId: activeDisplaySceneId,
      statusText: `Preparing 2x supersampled ${SCENES.length * 3}-frame Film Stills...`,
    });

    try {
      const { sheetFilename, zipFilename } = await exportAllStillsContactSheetAndZip({
        stage: stageRef.current,
        assets: assetsRef.current,
        createSimulation,
        restoreSceneId: activeDisplaySceneId,
        signal: abort.signal,
        onProgress: (info) => setExportProgress(info),
      });
      setExportNotice(`Saved ${sheetFilename} + ${zipFilename}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportNotice('Film stills export canceled.');
      } else {
        setExportNotice(err instanceof Error ? err.message : 'Film stills export failed.');
      }
    } finally {
      exportAbortRef.current = null;
      setIsRendering(false);
      timeRef.current = savedTime;
      setTimeSec(savedTime);
      audioRef.current?.syncMedia(savedTime, wasPlaying);
      setPlaying(wasPlaying);
    }
  }, [activeDisplaySceneId]);

  const handleExportLowriderProofs = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    const wasPlaying = playingRef.current;
    const savedTime = timeRef.current;
    setPlaying(false);
    audioRef.current?.syncMedia(savedTime, false);

    const abort = new AbortController();
    exportAbortRef.current = abort;
    setIsRendering(true);
    setExportResult(null);
    setExportNotice(null);
    setExportProgress({
      phase: 'preparing',
      frame: 0,
      totalFrames: LOWRIDER_PROOF_STILL_PRESETS.length,
      timeSec: 0,
      percent: 0,
      sceneId: 28,
      statusText: `Preparing ${LOWRIDER_PROOF_STILL_PRESETS.length} Lowrider B-Roll Proof Stills...`,
    });

    try {
      const { sheetFilename, zipFilename } = await exportLowriderProofPack({
        stage: stageRef.current,
        assets: assetsRef.current,
        createSimulation,
        restoreSceneId: activeDisplaySceneId,
        signal: abort.signal,
        onProgress: (info) => setExportProgress(info),
      });
      setExportNotice(`Saved ${sheetFilename} + ${zipFilename}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportNotice('Lowrider proof stills export canceled.');
      } else {
        setExportNotice(err instanceof Error ? err.message : 'Lowrider proof stills export failed.');
      }
    } finally {
      exportAbortRef.current = null;
      setIsRendering(false);
      timeRef.current = savedTime;
      setTimeSec(savedTime);
      audioRef.current?.syncMedia(savedTime, wasPlaying);
      setPlaying(wasPlaying);
    }
  }, [activeDisplaySceneId]);

  const handleExportScene3Pack = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    setExportNotice(null);
    try {
      const targetScene = mixEnabled ? evaluateMixAt(mixPlan, timeRef.current).cut.sceneId : sceneId;
      if (stageRef.current.getActiveSceneId() !== targetScene) {
        stageRef.current.activateScene(targetScene, () => createSimulation(targetScene), assetsRef.current);
      }
      const filename = await exportSceneStills3Pack(stageRef.current, assetsRef.current, targetScene);
      setExportNotice(`Saved 3-pack (wide/hero/close): ${filename}`);
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Scene 3-pack export failed.');
    }
  }, [mixEnabled, mixPlan, sceneId]);

  const handleExportThumbnails = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    const wasPlaying = playingRef.current;
    const savedTime = timeRef.current;
    setPlaying(false);
    audioRef.current?.syncMedia(savedTime, false);

    const abort = new AbortController();
    exportAbortRef.current = abort;
    setIsRendering(true);
    setExportResult(null);
    setExportNotice(null);
    setExportProgress({
      phase: 'preparing',
      frame: 0,
      totalFrames: 15,
      timeSec: 0,
      percent: 0,
      sceneId: activeDisplaySceneId,
      statusText: 'Preparing 1280x720 / 1080x1080 / 1080x1920 thumbnails...',
    });

    try {
      const filename = await exportThumbnailsPack({
        stage: stageRef.current,
        assets: assetsRef.current,
        createSimulation,
        restoreSceneId: activeDisplaySceneId,
        signal: abort.signal,
        onProgress: (info) => setExportProgress(info),
      });
      setExportNotice(`Saved 15 multi-aspect thumbnails: ${filename}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportNotice('Thumbnails export canceled.');
      } else {
        setExportNotice(err instanceof Error ? err.message : 'Thumbnails export failed.');
      }
    } finally {
      exportAbortRef.current = null;
      setIsRendering(false);
      timeRef.current = savedTime;
      setTimeSec(savedTime);
      audioRef.current?.syncMedia(savedTime, wasPlaying);
      setPlaying(wasPlaying);
    }
  }, [activeDisplaySceneId]);

  const handleExportIntroLabels = useCallback(async () => {
    if (!stageRef.current || !assetsRef.current || isRenderingRef.current) return;
    const wasPlaying = playingRef.current;
    const savedTime = timeRef.current;
    setPlaying(false);
    audioRef.current?.syncMedia(savedTime, false);

    const abort = new AbortController();
    exportAbortRef.current = abort;
    setIsRendering(true);
    setExportResult(null);
    setExportNotice(null);
    setExportProgress({
      phase: 'preparing',
      frame: 0,
      totalFrames: INTRO_LABEL_STILL_PRESETS.length,
      timeSec: 0,
      percent: 0,
      sceneId: 24,
      statusText: `Preparing ${INTRO_LABEL_STILL_PRESETS.length} Intro Label Proof Stills...`,
    });

    try {
      const { sheetFilename, zipFilename } = await exportIntroLabelStillsPack({
        stage: stageRef.current,
        assets: assetsRef.current,
        createSimulation,
        restoreSceneId: activeDisplaySceneId,
        signal: abort.signal,
        onProgress: (info) => setExportProgress(info),
      });
      setExportNotice(`Saved ${sheetFilename} + ${zipFilename}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportNotice('Intro label stills export canceled.');
      } else {
        setExportNotice(err instanceof Error ? err.message : 'Intro label stills export failed.');
      }
    } finally {
      exportAbortRef.current = null;
      setIsRendering(false);
      timeRef.current = savedTime;
      setTimeSec(savedTime);
      audioRef.current?.syncMedia(savedTime, wasPlaying);
      setPlaying(wasPlaying);
    }
  }, [activeDisplaySceneId]);

  const handleCancelRender = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const hasStandingIdle = assetStatus.clipsLoaded.includes('standingIdle');
  const missingScientists = ([0, 1, 2] as const)
    .filter((idx) => !assetStatus.scientistNames[idx])
    .map((idx) => `0${idx + 1}`);
  const sciLoadedCount = 3 - missingScientists.length;
  const hasVipMeshyBaddie = assetStatus.baddieGlbNames.some((n) =>
    n.toLowerCase().includes('baddie-blonde-phone-meshy'),
  );

  const assetChecklist: { label: string; ok: boolean; count: string; detail: string }[] = [
    {
      label: 'Hero (.vsplat)',
      ok: Boolean(assetStatus.heroModelName),
      count: assetStatus.heroModelName ? '1' : '0',
      detail: assetStatus.heroError ?? assetStatus.heroModelName ?? 'Missing hero / broll-07 .vsplat',
    },
    {
      label: 'Lotty (.vsplat)',
      ok: Boolean(assetStatus.lottyModelName),
      count: assetStatus.lottyModelName ? '1' : '0',
      detail: assetStatus.heroError ?? assetStatus.lottyModelName ?? 'Missing lotty .vsplat',
    },
    {
      label: 'Crowd (.vsplat)',
      ok: Boolean(assetStatus.perfModelName),
      count: assetStatus.perfModelName ? '1' : '0',
      detail: assetStatus.perfModelName ?? 'Missing broll-14 crowd .vsplat',
    },
    {
      label: 'Scientists 01–03 (.vsplat)',
      ok: sciLoadedCount === 3,
      count: `${sciLoadedCount}/3`,
      detail:
        sciLoadedCount === 3
          ? 'All 3 loaded'
          : `Missing scientist ${missingScientists.join(', ')} .vsplat`,
    },
    {
      label: 'Standing Idle (.glb)',
      ok: hasStandingIdle,
      count: hasStandingIdle ? '1' : '0',
      detail: hasStandingIdle ? 'Loaded' : 'Missing standing-idle.glb',
    },
    {
      label: 'Motion / Rap Clips (.glb)',
      ok: assetStatus.clipsLoaded.length > 1,
      count: `${assetStatus.clipsLoaded.length}`,
      detail:
        assetStatus.clipsLoaded.length > 1
          ? `${assetStatus.clipsLoaded.length} clip(s)`
          : 'Missing walk/run/hang/death .glb clips',
    },
    {
      label: 'People Pack (crowd-*.glb)',
      ok: assetStatus.crowdGlbCount > 0,
      count: `${assetStatus.crowdGlbCount}`,
      detail:
        assetStatus.crowdGlbCount > 0
          ? `${assetStatus.crowdGlbCount} GLB model(s)`
          : 'Missing crowd-*.glb models',
    },
    {
      label: 'VIP Baddie Meshy',
      ok: hasVipMeshyBaddie,
      count: `${assetStatus.baddieGlbCount}`,
      detail: hasVipMeshyBaddie
        ? assetStatus.baddieGlbNames[0]
        : assetStatus.baddieGlbCount > 0
          ? `${assetStatus.baddieGlbNames[0]} (needs baddie-blonde-phone-meshy.glb)`
          : 'Missing baddie-blonde-phone-meshy.glb',
    },
    {
      label: 'Dirt Bike (.glb)',
      ok: assetStatus.dirtbikeCount > 0,
      count: `${assetStatus.dirtbikeCount}`,
      detail:
        assetStatus.dirtbikeCount > 0
          ? assetStatus.dirtbikeNames.join(', ')
          : 'Missing prop-dirt-bike-meshy.glb',
    },
    {
      label: 'Dirt Bike Rider (.glb)',
      ok: assetStatus.dirtbikeRiderCount > 0,
      count: `${assetStatus.dirtbikeRiderCount}`,
      detail:
        assetStatus.dirtbikeRiderCount > 0
          ? assetStatus.dirtbikeRiderNames.join(', ')
          : 'Missing prop-dirt-bike-rider-meshy.glb',
    },
    {
      label: 'Basketball Court (.glb)',
      ok: assetStatus.courtCount > 0,
      count: `${assetStatus.courtCount}`,
      detail:
        assetStatus.courtCount > 0
          ? assetStatus.courtNames.join(', ')
          : 'Missing basketball court .glb',
    },
    {
      label: 'Import Props (prop-*.glb)',
      ok: assetStatus.propGlbCount > 0,
      count: `${assetStatus.propGlbCount}`,
      detail:
        assetStatus.propGlbCount > 0
          ? `${assetStatus.propGlbCount} prop GLB(s)`
          : 'Missing prop-*.glb props',
    },
    {
      label: 'EMPIRE Animation (.mp4)',
      ok: Boolean(assetStatus.empireVideoName),
      count: assetStatus.empireVideoName ? '1' : '0',
      detail: assetStatus.empireVideoName ?? 'Missing empire-intro-v2.mp4',
    },
    {
      label: 'ARG 90s Logo (.mp4)',
      ok: Boolean(assetStatus.argVideoName),
      count: assetStatus.argVideoName ? '1' : '0',
      detail: assetStatus.argVideoName ?? 'Missing sign-arg-management-90s.mp4',
    },
    {
      label: 'Hollywood Sunshine LED',
      ok: Boolean(assetStatus.brandTextureNames.hollywoodPack),
      count: assetStatus.brandTextureNames.hollywoodPack ? '1' : '0',
      detail: assetStatus.brandTextureNames.hollywoodPack ?? 'Scoreboard LED active (no pack image)',
    },
    {
      label: 'Billboard / Signs & Gemini',
      ok: assetStatus.signAssetCount + assetStatus.geminiGraphicsCount > 0,
      count: `${assetStatus.signAssetCount}+${assetStatus.geminiGraphicsCount}g+${assetStatus.animatedMarqueeCount}m`,
      detail: `sign-*.png: ${assetStatus.signAssetCount}, Gemini: ${assetStatus.geminiGraphicsCount}`,
    },
    {
      label: 'Album Plaques (plaque-*)',
      ok: assetStatus.albumCoverCount > 0,
      count: `${assetStatus.albumCoverCount}`,
      detail:
        assetStatus.albumCoverCount > 0
          ? `${assetStatus.albumCoverCount} cover(s)`
          : 'Missing plaque-* album covers',
    },
    {
      label: 'Textures (tex-*)',
      ok: assetStatus.customTextureCount > 0,
      count: `${assetStatus.customTextureCount}`,
      detail:
        assetStatus.customTextureCount > 0
          ? `${assetStatus.customTextureCount} texture(s)`
          : 'Missing tex-* real textures',
    },
    {
      label: 'Sketches (Reference Only)',
      ok: assetStatus.sketchRefCount > 0,
      count: `${assetStatus.sketchRefCount}`,
      detail: `${assetStatus.sketchRefCount} cataloged`,
    },
    {
      label: 'Bedroom (.spz / Scene 2)',
      ok: Boolean(assetStatus.roomName),
      count: assetStatus.roomName ? '1' : '0',
      detail: assetStatus.roomName ?? 'Missing bedroom .spz (3D bedroom active)',
    },
    {
      label: 'Video / Audio Track',
      ok: Boolean(assetStatus.videoName || assetStatus.audioName),
      count: assetStatus.videoName || assetStatus.audioName ? '1' : '0',
      detail: assetStatus.videoName ?? assetStatus.audioName ?? 'Missing song video/audio',
    },
    {
      label: 'Vocal Stem (.wav/.mp3)',
      ok: Boolean(assetStatus.vocalStemName),
      count: assetStatus.vocalStemName ? '1' : '0',
      detail: assetStatus.vocalStemName ?? 'Missing vocal stem .wav/.mp3',
    },
    {
      label: 'Jaw Lip-Sync (.json)',
      ok: Boolean(assetStatus.jawJsonName),
      count: assetStatus.jawJsonName ? '1' : '0',
      detail: assetStatus.jawJsonName ?? 'Missing jaw lip-sync .json',
    },
    {
      label: 'Realism Skies (sky-*.jpg)',
      ok: assetStatus.skyCount > 0,
      count: `${assetStatus.skyCount}`,
      detail:
        assetStatus.skyCount > 0
          ? assetStatus.skyNames.slice(0, 3).join(', ')
          : 'Missing sky-*.jpg',
    },
    {
      label: 'Realism Infra (model-*.glb)',
      ok: assetStatus.infraGlbCount > 0,
      count: `${assetStatus.infraGlbCount}`,
      detail:
        assetStatus.infraGlbCount > 0
          ? `${assetStatus.infraGlbCount} infra GLB(s)`
          : 'Missing model-viaduct/metro/rail*.glb',
    },
    {
      label: 'PBR Facades / Ground / Skylines',
      ok: assetStatus.pbrCount + assetStatus.skylineCount > 0,
      count: `${assetStatus.pbrCount}+${assetStatus.skylineCount}`,
      detail:
        assetStatus.pbrCount + assetStatus.skylineCount > 0
          ? `${assetStatus.pbrCount} PBR, ${assetStatus.skylineCount} skyline(s)`
          : 'Missing facade-*/ground-*/skyline-*',
    },
    {
      label: 'EMPIRE 3D Studio (Alpha / Mask)',
      ok: assetStatus.empireStudioReady,
      count: `${assetStatus.empireStudioNames.length}/3`,
      detail: assetStatus.empireStudioReady
        ? assetStatus.empireStudioNames.join(', ')
        : 'Missing empire-logo-alpha-2048.png',
    },
    {
      label: 'Monarch B&W (*-bw.jpg)',
      ok: assetStatus.monarchImageCount > 0,
      count: `${assetStatus.monarchImageCount}`,
      detail: `${assetStatus.monarchImageCount} loaded`,
    },
  ];
  const missingSlots = assetChecklist.filter((item) => !item.ok);
  const exactMissingReport = useMemo(() => {
    void assetStatus;
    return assetsRef.current?.getMissingAssetReport('all') ?? { missingCritical: [], missingRecommended: [] };
  }, [assetStatus]);

  return (
    <div
      className="relative flex h-screen w-screen flex-col items-center justify-center bg-[#050505] select-none overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingFiles(false);
        handleMultiFiles(e.dataTransfer.files);
      }}
    >
      {/* Window-wide Drop Overlay */}
      {draggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center border-2 border-dashed border-zinc-400 bg-black/75">
          <div className="rounded-lg border border-zinc-700 bg-zinc-950 px-6 py-4 text-center text-sm text-zinc-100">
            Drop flat .zip packs (v4 main, REALISM-ASSETS, empire-3D-BLACK-STUDIO), .vsplat, model-*.glb, sky-*.jpg, empire-logo-alpha-2048.png, props, textures, video/audio, or *-bw.jpg together to auto-sort and save
          </div>
        </div>
      )}

      {/* Strict 4:3 Viewport Stage */}
      <div
        className={`relative flex items-center justify-center w-full ${
          cleanMode ? 'h-full p-0' : 'h-[calc(100vh-92px)] pt-3 px-4'
        }`}
      >
        <div
          ref={frameRef}
          className="relative aspect-[4/3] h-full max-h-full max-w-full bg-black overflow-hidden"
          style={{
            width: 'auto',
            maxWidth: 'min(100%, calc((100vh - 92px) * 4 / 3))',
            ...(cleanMode
              ? { maxWidth: 'min(100vw, calc(100vh * 4 / 3))', height: '100%' }
              : {}),
          }}
        >
          <div ref={canvasMountRef} className="h-full w-full" />

          {/* Top-Left Live RAINDROPS REALISM CHECKER HUD */}
          {realismCheck && (
            <div
              data-testid="realism-check-hud"
              className={`absolute top-2.5 left-2.5 z-30 max-w-[78%] rounded border px-2.5 py-1.5 font-mono text-[10px] leading-snug shadow-lg backdrop-blur-sm ${
                realismCheck.passed
                  ? 'border-emerald-500/60 bg-black/80 text-emerald-300'
                  : 'border-red-500/75 bg-red-950/90 text-red-100'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                <span>{realismCheck.summaryLine}</span>
                {!cleanMode && (
                  <button
                    type="button"
                    onClick={() => runLiveRealismCheck()}
                    className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-medium text-zinc-200 hover:bg-white/20"
                  >
                    Re-check (C)
                  </button>
                )}
              </div>
              {!realismCheck.passed && (
                <div className="mt-1 max-h-24 space-y-0.5 overflow-y-auto text-[9.5px] text-red-200">
                  {realismCheck.problems.map((p, idx) => (
                    <div key={`${p.code}-${p.objectName}-${idx}`}>
                      [FAIL] {p.objectName} ({p.code}) — {p.whatIsWrong} — {p.where}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Plain Always-Visible Asset / Hero VSplat / EMPIRE Studio Error Banner */}
          {!cleanMode && (loadError || sceneLoadError || assetStatus.heroError || assetStatus.failedFiles.length > 0) && (
            <div className="absolute top-12 left-3 right-3 z-40 flex items-start justify-between gap-3 rounded-md border border-red-500/80 bg-red-950/92 px-3.5 py-2.5 text-xs text-red-100 shadow-xl">
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold text-red-200">
                  {assetStatus.heroError
                    ? 'Hero / Lotty (.vsplat) Load Error'
                    : sceneLoadError
                      ? 'Scene Asset Error'
                      : loadError
                        ? 'Asset Load Error'
                        : `Failed ${assetStatus.failedFiles.length} Asset(s)`}
                </div>
                <div className="break-words text-red-100">
                  {loadError ??
                    sceneLoadError ??
                    assetStatus.heroError ??
                    assetStatus.failedFiles.map((f) => `${f.name}: ${f.reason}`).join(' | ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setAssetsOpen(true)}
                  className="rounded bg-red-800/80 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-700"
                >
                  Open Assets
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoadError(null);
                    setSceneLoadError(null);
                    if (assetsRef.current) {
                      assetsRef.current.status.heroError = null;
                      assetsRef.current.status.failedFiles = [];
                      setAssetStatus({ ...assetsRef.current.status });
                    }
                  }}
                  aria-label="Dismiss error"
                  className="rounded p-1 text-red-200 hover:bg-red-900/70 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Plain Missing-Assets Notice Strip with Exact Filenames (Hidden in Clean Mode) */}
          {!cleanMode && !hideMissingBar && !assetsOpen && (exactMissingReport.missingCritical.length > 0 || missingSlots.length > 0) && (
            <div className="absolute bottom-2.5 left-2.5 right-2.5 z-30 flex items-center justify-between gap-3 rounded border border-amber-500/45 bg-zinc-950/92 px-3 py-1.5 text-[11px] text-amber-100 shadow-lg backdrop-blur-sm">
              <div className="min-w-0 truncate">
                <span className="font-semibold text-amber-300">
                  Missing Assets ({exactMissingReport.missingCritical.length > 0 ? exactMissingReport.missingCritical.length : missingSlots.length}):
                </span>{' '}
                <span className="text-zinc-200 font-mono text-[10px]">
                  {exactMissingReport.missingCritical.length > 0
                    ? exactMissingReport.missingCritical.join(', ')
                    : missingSlots.map((m) => m.label).join(', ')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setAssetsOpen(true)}
                  className="rounded bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-amber-300"
                >
                  View List
                </button>
                <button
                  type="button"
                  onClick={() => setHideMissingBar(true)}
                  aria-label="Hide missing slots bar"
                  className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Restrained MK Ultra Found Footage Camcorder Overlay — ONLY on Scene 7 */}
          {activeDisplaySceneId === 7 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-5 font-mono text-[11px] tracking-widest text-zinc-200/80">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-2 w-2 rounded-full bg-red-500/85" />
                  <span>REC · CAM 04</span>
                </div>
                <div className="text-right text-zinc-300/75">
                  <div>SUBJECT 07</div>
                  <div className="text-[10px] text-zinc-400/75">CLASSIFIED // MK-U</div>
                </div>
              </div>
              <div className="flex items-end justify-between text-[10px] text-zinc-300/75">
                <span>OBS BAY 2B · 99 BPM SYNC</span>
                <span className="font-mono-tabular">{formatTimecode(timeSec)}</span>
              </div>
            </div>
          )}

          {/* Shared 2:47 AM Infomercial Broadcast HUD Canvas — ONLY on Scene 22 (matches exported renders 1:1) */}
          {activeDisplaySceneId === 22 && (
            <canvas
              ref={scene22HudCanvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
          )}
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (Hidden completely in Clean Mode) */}
      {!cleanMode && (
        <div className="relative z-20 flex w-full max-w-[1320px] flex-col gap-1.5 px-4 py-2">
          {/* Row 1: Play/Restart + Scrubber + Proof Timestamps + FPS + Timecode */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-7 w-7 items-center justify-center rounded bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white transition-colors"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={restart}
                aria-label="Restart"
                className="flex h-7 w-7 items-center justify-center rounded bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            <input
              type="range"
              min={0}
              max={TOTAL_DURATION}
              step={0.05}
              value={timeSec}
              onChange={(e) => seekTo(parseFloat(e.target.value))}
              aria-label="Timeline scrubber"
              className="studio-scrubber flex-1"
            />

            <div className="flex items-center gap-1">
              {PROOF_TIMESTAMPS.map((pt) => (
                <button
                  key={pt.label}
                  type="button"
                  onClick={() => seekTo(pt.seconds)}
                  className={`px-1.5 py-0.5 text-[11px] font-mono-tabular rounded transition-colors whitespace-nowrap shrink-0 ${
                    Math.abs(timeSec - pt.seconds) < 1.2
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:text-zinc-100 bg-zinc-900/70'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>

            <span
              className="px-1.5 py-0.5 text-[11px] font-mono-tabular rounded bg-zinc-900/80 text-zinc-400 whitespace-nowrap shrink-0"
              title="Measured render framerate"
            >
              {fps} FPS
            </span>

            <span className="w-[100px] text-right text-xs text-zinc-400 font-mono-tabular whitespace-nowrap shrink-0">
              {formatTimecode(timeSec)} / {formatTimecode(TOTAL_DURATION)}
            </span>
          </div>

          {/* Row 2: 1-22 Scene Selector + Cinematic Mix / Remix + Sequence/One-Take + Sound + Assets + Render + Clean Mode */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {SCENES.map((s) => {
                const isActive = mixEnabled ? activeDisplaySceneId === s.id : sceneId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setMixEnabled(false);
                      setExportTarget('scene');
                      setSceneId(s.id);
                    }}
                    className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? mixEnabled
                          ? 'bg-amber-300 text-zinc-950 font-medium'
                          : 'bg-zinc-100 text-zinc-950 font-medium'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
                    }`}
                  >
                    {s.id}. {s.title}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Seeded Sequence Generator Control + Beat List Toggle */}
              <div className="flex items-center gap-1 rounded bg-zinc-900 px-1.5 py-0.5">
                <span className="text-[10px] uppercase tracking-wide text-zinc-400">Seed</span>
                <input
                  type="number"
                  aria-label="Sequence seed"
                  value={seqSeed}
                  onChange={(e) => setSeqSeed(normalizeSeed(parseInt(e.target.value, 10)))}
                  className="w-[60px] rounded bg-zinc-950 px-1.5 py-0.5 text-[11px] font-mono-tabular text-zinc-100 outline-none focus:ring-1 focus:ring-sky-400"
                />
                <button
                  type="button"
                  onClick={() => setSeqSeed(randomSeed())}
                  title="Generate a brand-new seeded sequence order (no two plays identical)"
                  className="flex items-center gap-1 rounded bg-sky-400/90 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-sky-300"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>New Seed</span>
                </button>
                {seqSummary && seqSummary.beats.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAssetsOpen(false);
                      setRenderOpen(false);
                      setSeqBeatsOpen((v) => !v);
                    }}
                    title="Inspect active seeded sequence beats"
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      seqBeatsOpen
                        ? 'bg-zinc-200 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                    }`}
                  >
                    Beats ({seqSummary.beats.length})
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleMix}
                title="Automatic bar-aligned Cinematic Mix across rooms"
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  mixEnabled
                    ? 'bg-amber-300 text-zinc-950 font-medium'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>{mixEnabled ? `Mix #${mixSeed}` : 'Cinematic Mix'}</span>
              </button>

              {mixEnabled && (
                <button
                  type="button"
                  onClick={handleRemix}
                  title={`Generate a new deterministic cut pattern (current #${mixSeed}: ${mixEval.cut.sceneTitle})`}
                  className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-zinc-900 text-amber-300 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>Remix</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setCameraMode((m) => (m === 'sequence' ? 'one-take' : 'sequence'))
                }
                title="Switch between bar-aligned Sequence cuts and continuous One-Take (V)"
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  cameraMode === 'sequence'
                    ? 'bg-zinc-200 text-black font-medium'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {cameraMode === 'sequence' ? (
                  <Film className="h-3.5 w-3.5" />
                ) : (
                  <Video className="h-3.5 w-3.5" />
                )}
                <span>{cameraMode === 'sequence' ? 'Sequence' : 'One Take'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQualityMode((q) =>
                    q === 'auto' ? 'fast' : q === 'fast' ? 'high' : 'auto',
                  )
                }
                title="Live render quality: Auto / Fast (Chromebook 2-8 FPS boost) / High"
                className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  qualityMode === 'fast'
                    ? 'bg-sky-300 text-zinc-950 font-medium'
                    : qualityMode === 'high'
                      ? 'bg-zinc-200 text-zinc-950 font-medium'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {qualityMode === 'auto' ? 'Auto' : qualityMode === 'fast' ? 'Fast' : 'High'}
              </button>

              <button
                type="button"
                onClick={() => setSoundOn((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{soundOn ? 'Audio On' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRenderOpen(false);
                  setAssetsOpen((v) => !v);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  assetsOpen
                    ? 'bg-zinc-200 text-black'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Load Assets</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAssetsOpen(false);
                  setRenderOpen((v) => !v);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  renderOpen || isRendering
                    ? 'bg-emerald-400 text-zinc-950 font-medium'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isRendering ? `${exportProgress?.percent ?? 0}%` : 'Render'}</span>
              </button>

              <button
                type="button"
                onClick={() => runLiveRealismCheck()}
                title="Run RAINDROPS Realism Checker on current scene (C)"
                className={`flex items-center gap-1 px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  realismCheck?.passed
                    ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-600/50 hover:bg-emerald-900'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Check</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadBlueprintFiles(
                    assetStatus,
                    realismCheck,
                    multiSceneChecksRef.current,
                    latestTrainMetricsRef.current,
                  )
                }
                title="Download 14-Section Raindrops Project Blueprint (.md + .json)"
                className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Blueprint</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAssetsOpen(false);
                  setRenderOpen(false);
                  setCleanMode(true);
                }}
                title="Hide all controls for recording (H)"
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span>Clean Mode</span>
              </button>
            </div>
          </div>

          {/* Seeded Active Sequence Beats Panel */}
          {seqBeatsOpen && seqSummary && (
            <div className="absolute bottom-[92px] left-4 z-30 w-[440px] max-w-[calc(100vw-2rem)] rounded-lg border border-zinc-800 bg-zinc-950 p-3.5 text-xs text-zinc-200 shadow-2xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-medium text-sky-300">
                  Active Sequence — Seed #{seqSummary.seed} ({seqSummary.beats.length} beats)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSeqSeed(randomSeed())}
                    className="rounded bg-sky-400 px-2 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-sky-300"
                  >
                    New Seed
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeqBeatsOpen(false)}
                    aria-label="Close beats panel"
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <ol className="max-h-56 space-y-1 overflow-y-auto pr-1 text-[11px] font-mono text-zinc-300">
                {seqSummary.beats.map((b, i) => (
                  <li key={`${i}-${b}`} className="rounded bg-zinc-900/75 px-2 py-1">
                    <span className="mr-1.5 text-sky-400">{String(i + 1).padStart(2, '0')}.</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Unified Multi-File Assets Loader + IndexedDB Cache Drawer */}
          {assetsOpen && (
            <div className="absolute bottom-[92px] right-4 z-30 w-[680px] max-w-[calc(100vw-2rem)] rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-300 shadow-2xl">
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="font-medium text-zinc-100">
                    Assets Loader — Every Slot ({assetChecklist.filter((i) => i.ok).length}/{assetChecklist.length} active)
                    {assetStatus.restoringFromDb ? ' · Restoring...' : ''}
                  </span>
                  <span className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-mono-tabular text-zinc-400">
                    Failures: {assetStatus.failedFiles.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {assetStatus.hasSavedCache && (
                    <button
                      type="button"
                      onClick={handleClearCache}
                      className="flex items-center gap-1 rounded bg-zinc-900 px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Clear Cache</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAssetsOpen(false)}
                    aria-label="Close assets panel"
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <label className="mb-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded border border-dashed border-zinc-700 bg-zinc-900/60 px-3 py-2.5 text-center hover:border-zinc-500">
                <Upload className="h-4 w-4 text-zinc-300" />
                <div className="font-medium text-zinc-200">
                  Select or Drop All Files Together
                </div>
                <div className="text-[11px] text-zinc-400">
                  Flat .zip (no folders) or folder .zip + multi-file drop supported. Hero / Lotty .vsplat loads first and persists in IndexedDB.
                </div>
                <input
                  type="file"
                  accept=".zip,.vsplat,.glb,.gltf,.spz,.hdr,.exr,.json,.jpg,.jpeg,.png,.webp,image/*,video/*,audio/*,.mp4,.mov,.webm,.mp3,.wav,.m4a"
                  multiple
                  className="hidden"
                  onChange={(e) => handleMultiFiles(e.target.files)}
                />
              </label>

              {exactMissingReport.missingCritical.length > 0 && (
                <div className="mb-2.5 rounded border border-red-500/45 bg-red-950/35 px-2.5 py-2 text-[11px]">
                  <div className="mb-1 flex items-center justify-between font-semibold text-red-200">
                    <span>Missing Exact Filenames ({exactMissingReport.missingCritical.length})</span>
                    <span className="font-normal text-[10px] text-red-200/80">
                      Load via flat zip or multi-file drop
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 font-mono text-[10px] text-red-100">
                    {exactMissingReport.missingCritical.map((fname) => (
                      <span key={fname} className="rounded bg-red-900/60 px-1.5 py-0.5">
                        {fname}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {missingSlots.length > 0 ? (
                <div className="mb-2.5 rounded border border-amber-500/45 bg-amber-950/30 px-2.5 py-2 text-[11px]">
                  <div className="mb-1 flex items-center justify-between font-semibold text-amber-300">
                    <span>Missing Slots ({missingSlots.length})</span>
                    <span className="font-normal text-[10px] text-amber-200/80">
                      Every missing slot listed plainly below
                    </span>
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-0.5 pr-1 text-amber-100">
                    {missingSlots.map((m) => (
                      <div key={`missing-${m.label}`} className="flex items-center justify-between gap-2">
                        <span className="font-medium text-amber-200">{m.label}</span>
                        <span className="truncate text-[10px] text-amber-100/80">{m.detail}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mb-2.5 rounded border border-emerald-700/50 bg-emerald-950/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300">
                  All {assetChecklist.length} slots loaded.
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5 max-h-[42vh] overflow-y-auto pr-1">
                {assetChecklist.map((item) => (
                  <div
                    key={item.label}
                    className={`flex items-center justify-between gap-2 rounded px-2.5 py-1.5 border ${
                      item.ok
                        ? 'bg-zinc-900/60 border-zinc-800/70'
                        : 'bg-amber-950/20 border-amber-600/35'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      )}
                      <span className="truncate font-medium text-zinc-200">{item.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-mono-tabular ${
                          item.ok
                            ? 'bg-emerald-950/70 text-emerald-300'
                            : 'bg-amber-950/70 text-amber-300'
                        }`}
                      >
                        {item.count}
                      </span>
                      <span
                        title={item.detail}
                        className={`max-w-[130px] truncate text-[10px] ${
                          item.ok ? 'text-emerald-300/90' : 'text-amber-300/90'
                        }`}
                      >
                        {item.detail}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {assetStatus.failedFiles.length > 0 && (
                <div className="mt-2 rounded border border-red-900/60 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-300">
                  <div className="font-medium">Failures ({assetStatus.failedFiles.length}):</div>
                  <div className="max-h-14 overflow-y-auto">
                    {assetStatus.failedFiles.map((f, idx) => (
                      <div key={`${f.name}-${idx}`} className="truncate">
                        {f.name}: {f.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(loadError || assetStatus.heroError || assetStatus.roomError || assetStatus.notice) && (
                <div
                  className={`mt-2 rounded px-2.5 py-1.5 text-[11px] ${
                    loadError || assetStatus.heroError || assetStatus.roomError
                      ? 'border border-red-700/70 bg-red-950/60 text-red-200'
                      : 'bg-zinc-900 text-amber-300'
                  }`}
                >
                  {loadError ?? assetStatus.heroError ?? assetStatus.roomError ?? assetStatus.notice}
                </div>
              )}
            </div>
          )}

          {/* Deterministic Studio Render Drawer */}
          {renderOpen && (
            <div className="absolute bottom-[92px] right-4 z-30 w-[390px] rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-300 shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-medium text-zinc-100">
                  Mediabunny Studio Render ({exportContainer.toUpperCase()} / PNG)
                </span>
                <button
                  type="button"
                  onClick={() => setRenderOpen(false)}
                  aria-label="Close render panel"
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                {exactMissingReport.missingCritical.length > 0 && (
                  <div className="rounded border border-amber-500/50 bg-amber-950/35 px-2.5 py-1.5 text-[10px] text-amber-200">
                    <span className="font-semibold">Missing before render:</span>{' '}
                    <span className="font-mono">{exactMissingReport.missingCritical.join(', ')}</span>
                  </div>
                )}

                <div className="grid grid-cols-[1.45fr_1fr] gap-2">
                  <div>
                    <div className="mb-1 text-[11px] text-zinc-400">Target</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setExportTarget('scene')}
                        className={`rounded px-2 py-1.5 text-left transition-colors ${
                          exportTarget === 'scene'
                            ? 'bg-zinc-100 text-zinc-950 font-medium'
                            : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        Scene {sceneId}
                      </button>
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setExportTarget('mix')}
                        className={`rounded px-2 py-1.5 text-left transition-colors ${
                          exportTarget === 'mix'
                            ? 'bg-amber-300 text-zinc-950 font-medium'
                            : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        Mix #{mixSeed}
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] text-zinc-400">Format</div>
                    <div className="grid grid-cols-2 gap-1">
                      {(['mp4', 'webm'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          disabled={isRendering}
                          onClick={() => setExportContainer(fmt)}
                          className={`rounded px-2 py-1.5 text-center uppercase ${
                            exportContainer === fmt
                              ? 'bg-emerald-400 text-zinc-950 font-semibold'
                              : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                          }`}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Partial / Clip Range Controls */}
                <div className="space-y-2 rounded border border-zinc-800/80 bg-zinc-900/50 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] text-zinc-400">Clip Range</div>
                    <div className="grid grid-cols-2 gap-1 text-[11px]">
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setPartialRenderEnabled(false)}
                        className={`rounded px-2 py-0.5 transition-colors ${
                          !partialRenderEnabled
                            ? 'bg-zinc-200 text-zinc-950 font-medium'
                            : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        Full ({formatTimecode(TOTAL_DURATION)})
                      </button>
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setPartialRenderEnabled(true)}
                        className={`rounded px-2 py-0.5 transition-colors ${
                          partialRenderEnabled
                            ? 'bg-amber-300 text-zinc-950 font-medium'
                            : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        Partial Range
                      </button>
                    </div>
                  </div>

                  {partialRenderEnabled && (
                    <div className="space-y-2 pt-0.5">
                      <div className="grid grid-cols-3 gap-1 text-[10px]">
                        <button
                          type="button"
                          disabled={isRendering}
                          onClick={() => {
                            setRenderStartSec(0);
                            setRenderEndSec(42);
                          }}
                          className="rounded bg-zinc-800 px-1.5 py-1 text-zinc-200 hover:bg-zinc-700"
                        >
                          Intro (0:00–0:42)
                        </button>
                        <button
                          type="button"
                          disabled={isRendering}
                          onClick={() => {
                            const s = Math.max(0, Math.min(TOTAL_DURATION - 1, Math.round(timeSec)));
                            setRenderStartSec(s);
                            setRenderEndSec(Math.min(TOTAL_DURATION, s + 15));
                          }}
                          className="rounded bg-zinc-800 px-1.5 py-1 text-zinc-200 hover:bg-zinc-700"
                        >
                          Playhead (+15s)
                        </button>
                        <button
                          type="button"
                          disabled={isRendering}
                          onClick={() => {
                            const s = Math.max(0, Math.round(timeSec) - 12);
                            const e = Math.min(TOTAL_DURATION, Math.max(s + 1, Math.round(timeSec) + 12));
                            setRenderStartSec(s);
                            setRenderEndSec(e);
                          }}
                          className="rounded bg-zinc-800 px-1.5 py-1 text-zinc-200 hover:bg-zinc-700"
                        >
                          Window (±12s)
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <span>Start (s)</span>
                            <button
                              type="button"
                              disabled={isRendering}
                              onClick={() => {
                                const next = Math.max(0, Math.min(TOTAL_DURATION - 0.5, Number(timeSec.toFixed(1))));
                                setRenderStartSec(next);
                                if (renderEndSec <= next + 0.5) {
                                  setRenderEndSec(Math.min(TOTAL_DURATION, Number((next + 10).toFixed(1))));
                                }
                              }}
                              className="text-amber-300 hover:underline"
                            >
                              Set In ({formatTimecode(timeSec)})
                            </button>
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={TOTAL_DURATION - 0.5}
                            step={0.5}
                            disabled={isRendering}
                            value={renderStartSec}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              const clamped = Math.max(0, Math.min(TOTAL_DURATION - 0.5, v));
                              setRenderStartSec(clamped);
                              if (renderEndSec <= clamped + 0.5) {
                                setRenderEndSec(Math.min(TOTAL_DURATION, clamped + 1));
                              }
                            }}
                            aria-label="Partial render start seconds"
                            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono-tabular text-zinc-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <span>End (s)</span>
                            <button
                              type="button"
                              disabled={isRendering}
                              onClick={() => {
                                const next = Math.max(renderStartSec + 0.5, Math.min(TOTAL_DURATION, Number(timeSec.toFixed(1))));
                                setRenderEndSec(next);
                              }}
                              className="text-amber-300 hover:underline"
                            >
                              Set Out ({formatTimecode(timeSec)})
                            </button>
                          </div>
                          <input
                            type="number"
                            min={0.5}
                            max={TOTAL_DURATION}
                            step={0.5}
                            disabled={isRendering}
                            value={renderEndSec}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              setRenderEndSec(Math.max(renderStartSec + 0.5, Math.min(TOTAL_DURATION, v)));
                            }}
                            aria-label="Partial render end seconds"
                            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono-tabular text-zinc-100"
                          />
                        </div>
                      </div>

                      <div className="font-mono-tabular text-[10px] text-zinc-400">
                        Slice: {formatTimecode(effectiveStartSec)} → {formatTimecode(effectiveEndSec)} ·{' '}
                        {effectiveDurationSec.toFixed(1)}s ({effectiveTotalFrames.toLocaleString()} frames)
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-[1.65fr_1fr] gap-2">
                  <div>
                    <div className="mb-1 text-[11px] text-zinc-400">Resolution</div>
                    <div className="grid grid-cols-5 gap-1">
                      {([
                        { id: '720p', label: '720p', title: '960×720 (4:3 native)' },
                        { id: '1080p', label: '1080p', title: '1440×1080 (4:3 native)' },
                        { id: '1080p-wide', label: '16:9', title: '1920×1080 (16:9 widescreen)' },
                        { id: '4k', label: '4K', title: '3840×2160 native (GPU intensive)' },
                        { id: '8k', label: '8K', title: '7680×4320 native (no fake upscaling)' },
                      ] as const).map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          title={res.title}
                          disabled={isRendering}
                          onClick={() => {
                            setExportRes(res.id);
                            setHighResConfirmed(res.id !== '4k' && res.id !== '8k');
                          }}
                          className={`rounded px-1 py-1 text-center text-[10px] ${
                            exportRes === res.id
                              ? res.id === '8k' || res.id === '4k'
                                ? 'bg-amber-300 text-black font-medium'
                                : 'bg-zinc-200 text-black font-medium'
                              : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                          }`}
                        >
                          {res.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] text-zinc-400">Frame Rate</div>
                    <div className="grid grid-cols-2 gap-1">
                      {([24, 30] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          disabled={isRendering}
                          onClick={() => setExportFps(r)}
                          className={`rounded px-2 py-1 text-center ${
                            exportFps === r
                              ? 'bg-zinc-200 text-black font-medium'
                              : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                          }`}
                        >
                          {r} fps
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {(exportRes === '4k' || exportRes === '8k') && (
                  <div
                    className={`space-y-1.5 rounded px-2.5 py-2 text-[11px] ${
                      highResProbe?.videoWarning || highResProbe?.warning
                        ? 'border border-amber-500/50 bg-amber-950/40 text-amber-200'
                        : 'border border-zinc-800 bg-zinc-900/70 text-zinc-300'
                    }`}
                  >
                    <div>
                      {highResProbe?.videoWarning ??
                        highResProbe?.warning ??
                        `Native ${exportRes.toUpperCase()} deterministic render uses heavy VRAM and falls back plainly to 1080p if GPU memory fails.`}
                    </div>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[10px] font-medium text-amber-100">
                      <input
                        type="checkbox"
                        checked={highResConfirmed}
                        onChange={(e) => setHighResConfirmed(e.target.checked)}
                        className="accent-amber-300"
                      />
                      <span>Confirm heavy {exportRes.toUpperCase()} render (slow on low-VRAM GPUs)</span>
                    </label>
                  </div>
                )}

                {!isRendering ? (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleStartVideoRender}
                        className="flex items-center justify-center gap-1.5 rounded bg-emerald-400 px-3 py-2 font-medium text-zinc-950 hover:bg-emerald-300 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Render Video</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRenderStill}
                        className="flex items-center justify-center gap-1.5 rounded bg-zinc-800 px-3 py-2 font-medium text-zinc-100 hover:bg-zinc-700 transition-colors"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Still Frame</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleExportFilmStills}
                        className="flex items-center justify-center gap-1.5 rounded bg-amber-300 px-2.5 py-2 font-medium text-zinc-950 hover:bg-amber-200 transition-colors"
                      >
                        <Images className="h-3.5 w-3.5" />
                        <span>Film Stills (Sheet + ZIP)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportScene3Pack}
                        className="flex items-center justify-center gap-1.5 rounded bg-zinc-800 px-2.5 py-2 font-medium text-zinc-100 hover:bg-zinc-700 transition-colors"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>Scene 3-Pack</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleExportThumbnails}
                        className="flex items-center justify-center gap-1.5 rounded bg-zinc-800 px-2.5 py-2 font-medium text-zinc-100 hover:bg-zinc-700 transition-colors"
                      >
                        <Film className="h-3.5 w-3.5" />
                        <span>Thumbnails (ZIP)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportIntroLabels}
                        className="flex items-center justify-center gap-1.5 rounded bg-red-800 px-2.5 py-2 font-medium text-zinc-100 hover:bg-red-700 transition-colors"
                      >
                        <Clapperboard className="h-3.5 w-3.5" />
                        <span>Intro Labels ({INTRO_LABEL_STILL_PRESETS.length}-Pack)</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleExportLowriderProofs}
                        className="flex items-center justify-center gap-1.5 rounded bg-zinc-800 px-2.5 py-1.5 font-medium text-zinc-100 hover:bg-zinc-700 transition-colors"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Lowrider Proof ({LOWRIDER_PROOF_STILL_PRESETS.length}-Pack)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlueprintFiles(
                            assetStatus,
                            realismCheck,
                            multiSceneChecksRef.current,
                            latestTrainMetricsRef.current,
                          )
                        }
                        className="flex items-center justify-center gap-1.5 rounded bg-zinc-900 border border-zinc-700/80 px-2.5 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>Blueprint (.md + .json)</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 rounded bg-zinc-900/90 p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="truncate text-zinc-200">
                        {exportProgress?.statusText ?? 'Rendering...'}
                      </span>
                      <span className="font-mono-tabular text-emerald-300">
                        {exportProgress?.percent ?? 0}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded bg-zinc-800">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-150"
                        style={{ width: `${exportProgress?.percent ?? 0}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleCancelRender}
                      className="w-full rounded bg-red-500/20 px-2.5 py-1 text-center text-[11px] font-medium text-red-300 hover:bg-red-500/30"
                    >
                      Cancel Render
                    </button>
                  </div>
                )}

                {exportResult && (
                  <div className="space-y-1.5">
                    <div className="rounded bg-emerald-950/50 border border-emerald-800/60 px-2.5 py-2 text-[11px] text-emerald-200 space-y-0.5">
                      <div className="font-medium truncate">Saved {exportResult.filename}</div>
                      <div className="text-emerald-300/80">
                        {exportResult.width}×{exportResult.height} · {exportResult.fps}fps ·{' '}
                        {exportResult.codec} · {(exportResult.byteSize / (1024 * 1024)).toFixed(1)} MB
                        {exportResult.durationSec < TOTAL_DURATION - 0.5
                          ? ` · ${formatTimecode(exportResult.startSec)}–${formatTimecode(exportResult.endSec)}`
                          : ''}
                      </div>
                      <div className="text-emerald-300/80">{exportResult.audioNote}</div>
                    </div>
                    {exportResult.fallbackWarning && (
                      <div className="rounded border border-amber-500/50 bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-200">
                        {exportResult.fallbackWarning}
                      </div>
                    )}
                    {exportResult.missingAssetsWarning && (
                      <div className="rounded border border-amber-500/50 bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-mono text-amber-200">
                        {exportResult.missingAssetsWarning}
                      </div>
                    )}
                  </div>
                )}

                {exportNotice && (
                  <div className="rounded bg-zinc-900 px-2.5 py-1.5 text-[11px] text-amber-300">
                    {exportNotice}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
