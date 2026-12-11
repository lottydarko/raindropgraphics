import React, { useEffect, useRef, useState, useCallback } from 'react';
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
import { RoomStage, RoomSimulation } from './engine/RoomStage';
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
    default:
      return new EyeRoomSimulation();
  }
}

const INITIAL_ASSET_STATUS: AssetStatus = {
  heroModelName: null,
  heroType: 'procedural',
  perfModelName: null,
  scientistNames: [null, null, null],
  lottyModelName: null,
  clipsLoaded: [],
  roomName: null,
  roomType: 'fallback-gothic',
  roomFloorMeasuredY: -1.5,
  roomCaptureHeight: 1.5,
  roomSplatCount: 0,
  roomError: null,
  videoName: null,
  isVideoStream: false,
  vocalStemName: null,
  jawJsonName: null,
  notice: null,
  restoringFromDb: false,
  hasSavedCache: false,
};

export default function App() {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const stageRef = useRef<RoomStage | null>(null);
  const assetsRef = useRef<AssetStore | null>(null);
  const audioRef = useRef<AudioClock | null>(null);

  const [sceneId, setSceneId] = useState<SceneId>(1);
  const [cameraMode, setCameraMode] = useState<CameraMode>('sequence');
  const [playing, setPlaying] = useState<boolean>(true);
  const [timeSec, setTimeSec] = useState<number>(0);
  const [fps, setFps] = useState<number>(60);
  const [soundOn, setSoundOn] = useState<boolean>(false);
  const [cleanMode, setCleanMode] = useState<boolean>(false);
  const [assetsOpen, setAssetsOpen] = useState<boolean>(false);
  const [draggingFiles, setDraggingFiles] = useState<boolean>(false);
  const [assetStatus, setAssetStatus] = useState<AssetStatus>(INITIAL_ASSET_STATUS);
  const [loadError, setLoadError] = useState<string | null>(null);

  const playingRef = useRef(playing);
  const timeRef = useRef(timeSec);
  const sceneIdRef = useRef(sceneId);
  const cameraModeRef = useRef(cameraMode);
  playingRef.current = playing;
  sceneIdRef.current = sceneId;
  cameraModeRef.current = cameraMode;

  const seekTo = useCallback((sec: number) => {
    const clamped = Math.max(0, Math.min(TOTAL_DURATION, sec));
    timeRef.current = clamped;
    setTimeSec(clamped);
    audioRef.current?.syncMedia(clamped, playingRef.current);
  }, []);

  const restart = useCallback(() => {
    timeRef.current = 0;
    setTimeSec(0);
    setPlaying(true);
    audioRef.current?.syncMedia(0, true);
  }, []);

  const togglePlay = useCallback(() => {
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
    stage.onFpsUpdate = (measured) => setFps(measured);

    assetsRef.current = assets;
    audioRef.current = audio;
    stageRef.current = stage;

    const unsubAssets = assets.subscribe(() => {
      setAssetStatus({ ...assets.status });
      const activeMedia = assets.videoElement ?? assets.audioElement;
      if (activeMedia) {
        audio.attachMediaElement(activeMedia);
        audio.syncMedia(timeRef.current, playingRef.current);
      }
      stage.notifyAssetsChanged(assets);
    });

    stage.setSimulation(createSimulation(sceneIdRef.current), assets);
    assets.hydrateFromIndexedDb().catch(() => {});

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

      let t = timeRef.current;
      const isPlaying = playingRef.current;

      const loadedMedia = assets.videoElement ?? assets.audioElement;
      if (isPlaying) {
        if (loadedMedia && !loadedMedia.paused && !Number.isNaN(loadedMedia.currentTime)) {
          t = Math.min(TOTAL_DURATION, loadedMedia.currentTime);
        } else {
          t = Math.min(TOTAL_DURATION, t + rawDt);
        }
        timeRef.current = t;
        if (t >= TOTAL_DURATION) {
          playingRef.current = false;
          setPlaying(false);
        }
      }

      audio.syncMedia(t, isPlaying);
      audio.updateProceduralPulse(t, isPlaying);

      const song = evaluateSongState(t);
      stage.renderFrame(song, isPlaying ? rawDt : 0, assets, cameraModeRef.current);

      if (now - lastUiSync > 90) {
        lastUiSync = now;
        setTimeSec(t);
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
  }, []);

  // Switch scene simulation when sceneId changes
  useEffect(() => {
    if (!stageRef.current || !assetsRef.current) return;
    stageRef.current.setSimulation(createSimulation(sceneId), assetsRef.current);
  }, [sceneId]);

  useEffect(() => {
    audioRef.current?.setSoundEnabled(soundOn);
  }, [soundOn]);

  // Keyboard shortcuts: 1-9 & 0 (10), [ / ] step scene, Space play/pause, R restart, V camera mode, H/C/Esc clean mode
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
        setSceneId((s) => (s > 1 ? ((s - 1) as SceneId) : 21));
      } else if (e.key === ']') {
        setSceneId((s) => (s < 21 ? ((s + 1) as SceneId) : 1));
      } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        restart();
      } else if (e.key === 'v' || e.key === 'V') {
        setCameraMode((m) => (m === 'sequence' ? 'one-take' : 'sequence'));
      } else if (e.key === 'h' || e.key === 'H' || e.key === 'c' || e.key === 'C') {
        setCleanMode((v) => !v);
        setAssetsOpen(false);
      } else if (e.key === 'Escape') {
        setCleanMode(false);
        setAssetsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, restart]);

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

  const hasStandingIdle = assetStatus.clipsLoaded.includes('standingIdle');
  const sciLoadedCount = assetStatus.scientistNames.filter(Boolean).length;

  const assetChecklist: { label: string; ok: boolean; detail: string }[] = [
    {
      label: 'Hero (.vsplat / .glb)',
      ok: Boolean(assetStatus.heroModelName),
      detail: assetStatus.heroModelName ?? 'Missing (procedural rig active)',
    },
    {
      label: 'Crowd Tier (.vsplat)',
      ok: Boolean(assetStatus.perfModelName),
      detail: assetStatus.perfModelName ?? 'Optional',
    },
    {
      label: 'Scientists 01–03 (.vsplat)',
      ok: sciLoadedCount === 3,
      detail: `${sciLoadedCount}/3 loaded`,
    },
    {
      label: 'Lotty (.vsplat)',
      ok: Boolean(assetStatus.lottyModelName),
      detail: assetStatus.lottyModelName ?? 'Missing (procedural Lotty active)',
    },
    {
      label: 'Standing Idle (.glb)',
      ok: hasStandingIdle,
      detail: hasStandingIdle ? 'Loaded' : 'Required for .vsplat',
    },
    {
      label: 'Motion / Rap Clips (.glb)',
      ok: assetStatus.clipsLoaded.length > 1,
      detail: `${assetStatus.clipsLoaded.length} clip(s)`,
    },
    {
      label: 'Bedroom Room (.spz)',
      ok: assetStatus.roomType === 'spz',
      detail:
        assetStatus.roomType === 'spz' && assetStatus.roomName
          ? `${assetStatus.roomName} (${(assetStatus.roomSplatCount / 1000).toFixed(0)}k)`
          : 'Missing (gothic bedroom fallback)',
    },
    {
      label: 'Video / Audio Track',
      ok: Boolean(assetStatus.videoName),
      detail: assetStatus.videoName ?? 'Missing (procedural clock active)',
    },
    {
      label: 'Vocal Stem (.wav / .mp3)',
      ok: Boolean(assetStatus.vocalStemName),
      detail: assetStatus.vocalStemName ?? 'Optional phrase fallback active',
    },
    {
      label: 'Jaw Lip-Sync (.json)',
      ok: Boolean(assetStatus.jawJsonName),
      detail: assetStatus.jawJsonName ?? 'Optional',
    },
  ];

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
            Drop .vsplat, .glb, .spz, .mp4/.wav, or .json files anywhere to auto-sort and save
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

          {/* Restrained MK Ultra Found Footage Camcorder Overlay — ONLY on Scene 7 */}
          {sceneId === 7 && (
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

          {/* Row 2: 1-17 Scene Selector + Sequence/One-Take + Sound + Assets + Clean Mode */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {SCENES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSceneId(s.id)}
                  className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                    sceneId === s.id
                      ? 'bg-zinc-100 text-zinc-950 font-medium'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
                  }`}
                >
                  {s.id}. {s.title}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                onClick={() => setSoundOn((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{soundOn ? 'Audio On' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setAssetsOpen((v) => !v)}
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

          {/* Unified Multi-File Assets Loader + IndexedDB Cache Drawer */}
          {assetsOpen && (
            <div className="absolute bottom-[92px] right-4 z-30 w-[440px] rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-300 shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-medium text-zinc-100">
                  Runtime Assets {assetStatus.restoringFromDb ? '(Restoring...)' : ''}
                </span>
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

              <label className="mb-3 flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded border border-dashed border-zinc-700 bg-zinc-900/60 px-3 py-3 text-center hover:border-zinc-500">
                <Upload className="h-4 w-4 text-zinc-300" />
                <div className="font-medium text-zinc-200">
                  Select or Drop All Files Together
                </div>
                <div className="text-[11px] text-zinc-400">
                  Auto-sorts .vsplat (hero, crowd, scientist-01..03, lotty), .glb clips, .spz room, .mp4/.wav, vocal stem, & jaw JSON (saved in IndexedDB)
                </div>
                <input
                  type="file"
                  accept=".vsplat,.glb,.gltf,.spz,.json,video/*,audio/*,.mp4,.mov,.webm,.mp3,.wav,.m4a"
                  multiple
                  className="hidden"
                  onChange={(e) => handleMultiFiles(e.target.files)}
                />
              </label>

              <div className="max-h-[250px] space-y-1.5 overflow-y-auto pr-1">
                {assetChecklist.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded bg-zinc-900/50 px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                      )}
                      <span className="truncate text-zinc-200">{item.label}</span>
                    </div>
                    <span
                      className={`ml-2 truncate text-[11px] ${
                        item.ok ? 'text-emerald-300' : 'text-zinc-500'
                      }`}
                    >
                      {item.detail}
                    </span>
                  </div>
                ))}
              </div>

              {(loadError || assetStatus.roomError || assetStatus.notice) && (
                <div className="mt-2.5 rounded bg-zinc-900 px-2.5 py-1.5 text-[11px] text-amber-300">
                  {loadError ?? assetStatus.roomError ?? assetStatus.notice}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
