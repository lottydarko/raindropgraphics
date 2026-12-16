import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  VideoCodec,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import { AssetStore } from './AssetStore';
import { renderOfflineMixedAudioBuffer } from './audioClock';
import { CameraMode } from './cinematicDirector';
import { CinematicMixPlan, evaluateMixAt, evaluateMixZoomAt } from './cinematicMix';
import { RoomSimulation, RoomStage } from './RoomStage';
import {
  SceneId,
  TOTAL_DURATION,
  evaluateSongState,
  formatTimecode,
} from './songMap';
import { drawScene22BroadcastHud } from '../scenes/scene22Hud';

export type ExportResolution = '720p' | '1080p' | '1080p-wide' | '4k' | '8k';
export type ExportContainer = 'mp4' | 'webm';
export type ExportFps = 24 | 30;
export type ExportTarget = 'scene' | 'mix';

export interface VideoExportOptions {
  stage: RoomStage;
  assets: AssetStore;
  target: ExportTarget;
  selectedSceneId: SceneId;
  cameraMode: CameraMode;
  mixPlan: CinematicMixPlan;
  resolution: ExportResolution;
  container?: ExportContainer;
  fps: ExportFps;
  startSec?: number;
  endSec?: number;
  createSimulation: (id: SceneId) => RoomSimulation;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'audio' | 'muxing';
  frame: number;
  totalFrames: number;
  timeSec: number;
  percent: number;
  sceneId: SceneId;
  statusText: string;
}

export interface VideoExportResult {
  filename: string;
  codec: string;
  container: ExportContainer;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  audioIncluded: boolean;
  audioNote: string;
  byteSize: number;
  fallbackWarning?: string;
  missingAssetsWarning?: string;
}

export interface StillExportOptions {
  stage: RoomStage;
  assets: AssetStore;
  sceneId: SceneId;
  cameraMode: CameraMode;
  timeSec: number;
  resolution: ExportResolution;
}

export interface StillExportResult {
  filename: string;
  width: number;
  height: number;
  fallbackWarning?: string;
}

export interface HighResCapabilityProbe {
  resolution: ExportResolution;
  supportedForStill: boolean;
  supportedForVideo: boolean;
  warning: string | null;
  videoWarning: string | null;
}

export type EightKCapabilityProbe = HighResCapabilityProbe;

export function getResolutionDimensions(res: ExportResolution): { width: number; height: number } {
  if (res === '8k') return { width: 7680, height: 4320 };
  if (res === '4k') return { width: 3840, height: 2160 };
  if (res === '1080p-wide') return { width: 1920, height: 1080 };
  if (res === '1080p') return { width: 1440, height: 1080 };
  return { width: 960, height: 720 };
}

function getBitrateForWidth(width: number): number {
  if (width >= 7680) return 45_000_000;
  if (width >= 3840) return 24_000_000;
  if (width >= 1440) return 10_000_000;
  return 5_500_000;
}

async function seekVideoDeterministically(
  video: HTMLVideoElement | null,
  targetTime: number,
): Promise<void> {
  if (!video || video.readyState < 1) return;
  const clamped = Math.max(0, Math.min(video.duration || TOTAL_DURATION, targetTime));
  if (Math.abs(video.currentTime - clamped) < 0.002) return;

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 240);
    video.addEventListener('seeked', finish, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 4000);
}

interface MediabunnyTrackSelection {
  container: ExportContainer;
  videoCodec: VideoCodec;
  bitrate: number;
  audioCodec: 'aac' | 'opus' | null;
}

async function selectMediabunnyCodecs(
  preferredContainer: ExportContainer,
  width: number,
  height: number,
  fps: number,
): Promise<MediabunnyTrackSelection | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const bitrate = getBitrateForWidth(width);
  const order: ExportContainer[] =
    preferredContainer === 'mp4' ? ['mp4', 'webm'] : ['webm', 'mp4'];

  for (const container of order) {
    const format =
      container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat();
    const supportedVideo = format.getSupportedVideoCodecs();
    const preferredOrder: VideoCodec[] =
      container === 'mp4'
        ? ['avc', 'hevc', 'vp9', 'av1']
        : ['vp9', 'vp8', 'av1'];
    const videoCandidates = preferredOrder.filter((c) => supportedVideo.includes(c));
    const videoCodec = await getFirstEncodableVideoCodec(videoCandidates, {
      width,
      height,
      bitrate,
      frameRate: fps,
    });
    if (!videoCodec) continue;

    let audioCodec: 'aac' | 'opus' | null = null;
    if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      const supportedAudio = format.getSupportedAudioCodecs();
      const audioOrder: ('aac' | 'opus')[] =
        container === 'mp4' ? ['aac', 'opus'] : ['opus'];
      const audioCandidates = audioOrder.filter((c) => supportedAudio.includes(c));
      const foundAudio = await getFirstEncodableAudioCodec(audioCandidates, {
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
      if (foundAudio === 'aac' || foundAudio === 'opus') {
        audioCodec = foundAudio;
      }
    }

    return { container, videoCodec, bitrate, audioCodec };
  }

  return null;
}

export async function probeHighResExportCapability(
  stage: RoomStage | null,
  resolution: ExportResolution,
  container: ExportContainer,
  fps: ExportFps,
): Promise<HighResCapabilityProbe> {
  const { width, height } = getResolutionDimensions(resolution);
  const label = resolution.toUpperCase();

  if (!stage) {
    return {
      resolution,
      supportedForStill: false,
      supportedForVideo: false,
      warning: `WebGL stage unavailable; ${label} (${width}×${height}) will fall back plainly to 1080p (1440×1080).`,
      videoWarning: `WebGL stage unavailable; ${label} video will fall back plainly to 1080p (1440×1080).`,
    };
  }

  const limits = stage.checkExportHardwareLimits(width, height);
  if (!limits.ok) {
    const msg = `${label} (${width}×${height}) unavailable on this GPU/memory (${limits.reason}). Will fall back plainly to 1080p (1440×1080) with no upscaling.`;
    return {
      resolution,
      supportedForStill: false,
      supportedForVideo: false,
      warning: msg,
      videoWarning: msg,
    };
  }

  const codec = await selectMediabunnyCodecs(container, width, height, fps);
  if (!codec) {
    return {
      resolution,
      supportedForStill: true,
      supportedForVideo: false,
      warning: null,
      videoWarning: `${label} (${width}×${height}) WebCodecs video encoder is unsupported on this device; Render Video will fall back plainly to 1080p (1440×1080) with no upscaling.`,
    };
  }

  const memNote =
    limits.deviceMemoryGb !== null && limits.deviceMemoryGb <= 8
      ? `Browser reports ${limits.deviceMemoryGb} GB RAM — native ${label} (${width}×${height}) requires heavy GPU/VRAM and falls back to 1080p if allocation fails.`
      : `${label} (${width}×${height}) renders every frame natively via Mediabunny (${codec.container.toUpperCase()} / ${codec.videoCodec.toUpperCase()}) and takes significantly longer than 1080p.`;

  return {
    resolution,
    supportedForStill: true,
    supportedForVideo: true,
    warning: memNote,
    videoWarning: memNote,
  };
}

export async function probe8kExportCapability(
  stage: RoomStage | null,
  fps: ExportFps,
  container: ExportContainer = 'mp4',
): Promise<EightKCapabilityProbe> {
  return probeHighResExportCapability(stage, '8k', container, fps);
}

// ============================================================================
// Public Export APIs
// ============================================================================

async function renderStillAtNativeResolution(
  opts: StillExportOptions,
  activeRes: ExportResolution,
): Promise<{ filename: string; width: number; height: number }> {
  const { stage, assets, sceneId, cameraMode, timeSec } = opts;
  const { width, height } = getResolutionDimensions(activeRes);

  await assets.preloadSceneAssets();

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d');
  if (!ctx || compositeCanvas.width !== width || compositeCanvas.height !== height) {
    throw new Error(`Could not allocate native ${width}×${height} 2D canvas.`);
  }

  stage.beginExportSize(width, height);
  try {
    const nativeCheck = stage.verifyNativeExportSize(width, height);
    if (!nativeCheck.ok) {
      throw new Error(nativeCheck.reason ?? `Native ${width}×${height} WebGL allocation failed.`);
    }

    await seekVideoDeterministically(assets.videoElement, timeSec);
    await assets.seekBrandVideosToTime(timeSec);
    const song = evaluateSongState(timeSec);
    stage.renderFrame(song, 0, assets, cameraMode);

    const healthErr = stage.checkNativeExportHealth(width, height);
    if (healthErr) {
      throw new Error(healthErr);
    }

    ctx.drawImage(stage.renderer.domElement, 0, 0, width, height);
    if (sceneId === 22) {
      drawScene22BroadcastHud(ctx, width, height, timeSec);
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      compositeCanvas.toBlob(
        (b) => (b && b.size > 0 ? resolve(b) : reject(new Error('Failed to encode PNG still'))),
        'image/png',
      );
    });
    const tc = formatTimecode(timeSec).replace(':', 'm') + 's';
    const filename = `raindrops-s${sceneId}-${activeRes}-${tc}.png`;
    triggerBlobDownload(blob, filename);
    return { filename, width, height };
  } finally {
    stage.endExportSize();
  }
}

export async function renderStillFrame(opts: StillExportOptions): Promise<StillExportResult> {
  const { stage, resolution } = opts;

  if (resolution === '8k' || resolution === '4k') {
    const { width, height } = getResolutionDimensions(resolution);
    const label = resolution.toUpperCase();
    const limits = stage.checkExportHardwareLimits(width, height);
    if (!limits.ok) {
      const res1080 = await renderStillAtNativeResolution(opts, '1080p');
      return {
        ...res1080,
        fallbackWarning: `${label} (${width}×${height}) unavailable: ${limits.reason} Fell back plainly to native 1080p (1440×1080) with no upscaling.`,
      };
    }

    try {
      return await renderStillAtNativeResolution(opts, resolution);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const res1080 = await renderStillAtNativeResolution(opts, '1080p');
      return {
        ...res1080,
        fallbackWarning: `${label} (${width}×${height}) failed (${reason}). Fell back plainly to native 1080p (1440×1080) with no upscaling.`,
      };
    }
  }

  return await renderStillAtNativeResolution(opts, resolution);
}

async function renderVideoAtNativeResolution(
  opts: VideoExportOptions,
  activeRes: ExportResolution,
  selection: MediabunnyTrackSelection | null,
  missingAssetsWarning?: string,
): Promise<VideoExportResult> {
  const {
    stage,
    assets,
    target,
    selectedSceneId,
    cameraMode,
    mixPlan,
    fps,
    createSimulation,
    signal,
    onProgress,
  } = opts;

  const safeStart = Math.max(0, Math.min(TOTAL_DURATION - 0.5, opts.startSec ?? 0));
  const safeEnd = Math.max(safeStart + 0.5, Math.min(TOTAL_DURATION, opts.endSec ?? TOTAL_DURATION));
  const { width, height } = getResolutionDimensions(activeRes);
  const durationSec = safeEnd - safeStart;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d');
  if (!ctx || compositeCanvas.width !== width || compositeCanvas.height !== height) {
    throw new Error(`Could not allocate native ${width}×${height} 2D composite canvas.`);
  }

  if (assets.videoElement) assets.videoElement.pause();
  if (assets.audioElement) assets.audioElement.pause();
  if (assets.vocalAudioElement) assets.vocalAudioElement.pause();
  if (assets.empireVideoElement) assets.empireVideoElement.pause();
  if (assets.argVideoElement) assets.argVideoElement.pause();

  onProgress({
    phase: 'preparing',
    frame: 0,
    totalFrames,
    timeSec: safeStart,
    percent: 0,
    sceneId: selectedSceneId,
    statusText: `Preparing native ${width}×${height} @ ${fps}fps (${formatTimecode(safeStart)}–${formatTimecode(safeEnd)})...`,
  });

  stage.beginExportSize(width, height);

  try {
    const nativeCheck = stage.verifyNativeExportSize(width, height);
    if (!nativeCheck.ok) {
      throw new Error(nativeCheck.reason ?? `Native ${width}×${height} WebGL allocation failed.`);
    }

    if (selection) {
      const res = await renderWithMediabunny({
        stage,
        assets,
        target,
        selectedSceneId,
        cameraMode,
        mixPlan,
        resolution: activeRes,
        width,
        height,
        fps,
        startSec: safeStart,
        endSec: safeEnd,
        durationSec,
        totalFrames,
        compositeCanvas,
        ctx,
        selection,
        createSimulation,
        signal,
        onProgress,
      });
      return missingAssetsWarning ? { ...res, missingAssetsWarning } : res;
    }

    const resFallback = await renderWithMediaRecorderFallback({
      stage,
      assets,
      target,
      selectedSceneId,
      cameraMode,
      mixPlan,
      resolution: activeRes,
      width,
      height,
      fps,
      startSec: safeStart,
      endSec: safeEnd,
      durationSec,
      totalFrames,
      compositeCanvas,
      ctx,
      createSimulation,
      signal,
      onProgress,
    });
    return missingAssetsWarning ? { ...resFallback, missingAssetsWarning } : resFallback;
  } finally {
    stage.endExportSize();
    if (stage.getActiveSceneId() !== selectedSceneId) {
      stage.activateScene(selectedSceneId, () => createSimulation(selectedSceneId), assets);
    }
  }
}

export async function renderVideoDeterministically(
  opts: VideoExportOptions,
): Promise<VideoExportResult> {
  const { stage, assets, resolution, fps, selectedSceneId, signal, onProgress } = opts;
  const preferredContainer: ExportContainer = opts.container ?? 'mp4';

  // Preflight asset check: preload bundled assets & report missing external files explicitly
  await assets.preloadSceneAssets();
  const reportScope =
    opts.target === 'mix'
      ? 'all'
      : selectedSceneId === 24
        ? 'intro'
        : selectedSceneId === 25
          ? 'dirtbikes'
          : 'all';
  const missingReport = assets.getMissingAssetReport(reportScope);
  const missingAssetsWarning =
    missingReport.missingCritical.length > 0
      ? `Missing critical asset(s): ${missingReport.missingCritical.join(', ')}`
      : undefined;

  if (resolution === '8k' || resolution === '4k') {
    const { width, height } = getResolutionDimensions(resolution);
    const label = resolution.toUpperCase();
    const limits = stage.checkExportHardwareLimits(width, height);
    if (!limits.ok) {
      const warning = `${label} (${width}×${height}) unavailable on this GPU/memory (${limits.reason}). Fell back plainly to 1080p (1440×1080) with same timing and no upscaling.`;
      onProgress({
        phase: 'preparing',
        frame: 0,
        totalFrames: Math.ceil(TOTAL_DURATION * fps),
        timeSec: 0,
        percent: 0,
        sceneId: selectedSceneId,
        statusText: warning,
      });
      const fallbackCodec = await selectMediabunnyCodecs(preferredContainer, 1440, 1080, fps);
      const res1080 = await renderVideoAtNativeResolution(opts, '1080p', fallbackCodec, missingAssetsWarning);
      return { ...res1080, fallbackWarning: warning };
    }

    const highCodec = await selectMediabunnyCodecs(preferredContainer, width, height, fps);
    if (!highCodec) {
      const warning = `${label} (${width}×${height}) WebCodecs video encoder unsupported on this GPU/browser. Fell back plainly to 1080p (1440×1080) with same timing and no upscaling.`;
      onProgress({
        phase: 'preparing',
        frame: 0,
        totalFrames: Math.ceil(TOTAL_DURATION * fps),
        timeSec: 0,
        percent: 0,
        sceneId: selectedSceneId,
        statusText: warning,
      });
      const fallbackCodec = await selectMediabunnyCodecs(preferredContainer, 1440, 1080, fps);
      const res1080 = await renderVideoAtNativeResolution(opts, '1080p', fallbackCodec, missingAssetsWarning);
      return { ...res1080, fallbackWarning: warning };
    }

    try {
      return await renderVideoAtNativeResolution(opts, resolution, highCodec, missingAssetsWarning);
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw err;
      }
      const reason = err instanceof Error ? err.message : String(err);
      const warning = `${label} (${width}×${height}) render stopped (${reason}). Fell back plainly to 1080p (1440×1080) with same timing and no upscaling.`;
      onProgress({
        phase: 'preparing',
        frame: 0,
        totalFrames: Math.ceil(TOTAL_DURATION * fps),
        timeSec: 0,
        percent: 0,
        sceneId: selectedSceneId,
        statusText: warning,
      });
      const fallbackCodec = await selectMediabunnyCodecs(preferredContainer, 1440, 1080, fps);
      const res1080 = await renderVideoAtNativeResolution(opts, '1080p', fallbackCodec, missingAssetsWarning);
      return { ...res1080, fallbackWarning: warning };
    }
  }

  const { width, height } = getResolutionDimensions(resolution);
  const selection = await selectMediabunnyCodecs(preferredContainer, width, height, fps);
  return await renderVideoAtNativeResolution(opts, resolution, selection, missingAssetsWarning);
}

async function renderWithMediabunny(params: {
  stage: RoomStage;
  assets: AssetStore;
  target: ExportTarget;
  selectedSceneId: SceneId;
  cameraMode: CameraMode;
  mixPlan: CinematicMixPlan;
  resolution: ExportResolution;
  width: number;
  height: number;
  fps: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  totalFrames: number;
  compositeCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  selection: MediabunnyTrackSelection;
  createSimulation: (id: SceneId) => RoomSimulation;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}): Promise<VideoExportResult> {
  const {
    stage,
    assets,
    target,
    selectedSceneId,
    cameraMode,
    mixPlan,
    resolution,
    width,
    height,
    fps,
    startSec,
    endSec,
    durationSec,
    totalFrames,
    compositeCanvas,
    ctx,
    selection,
    createSimulation,
    signal,
    onProgress,
  } = params;

  const format =
    selection.container === 'mp4'
      ? new Mp4OutputFormat({ fastStart: 'in-memory' })
      : new WebMOutputFormat();
  const bufferTarget = new BufferTarget();
  const output = new Output({ format, target: bufferTarget });

  const videoSource = new CanvasSource(compositeCanvas, {
    codec: selection.videoCodec,
    bitrate: selection.bitrate,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(videoSource, { frameRate: fps });

  // Prepare synced offline audio mix (user audio/video track + procedural SFX bed sliced at startSec)
  const loadedMedia = assets.audioElement ?? assets.videoElement;
  const mediaSrc = loadedMedia?.src ?? null;

  let audioBufferResult: { buffer: AudioBuffer | null; note: string } = {
    buffer: null,
    note: 'Video-only export (audio codec unavailable)',
  };

  if (selection.audioCodec) {
    onProgress({
      phase: 'audio',
      frame: 0,
      totalFrames,
      timeSec: startSec,
      percent: 2,
      sceneId: selectedSceneId,
      statusText: 'Mixing synced audio + scene sound effects...',
    });
    audioBufferResult = await renderOfflineMixedAudioBuffer(
      mediaSrc,
      durationSec,
      (t) => (target === 'mix' ? evaluateMixAt(mixPlan, t).cut.sceneId : selectedSceneId),
      signal,
      startSec,
    );
    if (signal.aborted) {
      throw new DOMException('Render canceled', 'AbortError');
    }
  }

  let audioSource: AudioBufferSource | null = null;
  if (selection.audioCodec && audioBufferResult.buffer) {
    audioSource = new AudioBufferSource({
      codec: selection.audioCodec,
      bitrate: 128_000,
    });
    output.addAudioTrack(audioSource);
  }

  await output.start();

  const dt = 1 / fps;
  const keyEveryFrames = fps * 2;
  let canceled = false;

  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        canceled = true;
        throw new DOMException('Render canceled', 'AbortError');
      }

      const trackTime = f / fps;
      const songTime = Math.min(endSec, startSec + trackTime);
      let activeSceneId = selectedSceneId;
      let activeCamMode = cameraMode;
      let mixZoomMult = 1;

      if (target === 'mix') {
        const mixEval = evaluateMixAt(mixPlan, songTime);
        activeSceneId = mixEval.cut.sceneId;
        activeCamMode = mixEval.cut.cameraMode;
        mixZoomMult = evaluateMixZoomAt(mixEval.cut, songTime);
        if (mixEval.nextCut && mixEval.timeUntilNext < 0.75) {
          stage.prewarmSimulation(
            mixEval.nextCut.sceneId,
            () => createSimulation(mixEval.nextCut!.sceneId),
            assets,
          );
        }
      }

      if (stage.getActiveSceneId() !== activeSceneId) {
        stage.activateScene(activeSceneId, () => createSimulation(activeSceneId), assets);
      }

      await seekVideoDeterministically(assets.videoElement, songTime);
      await assets.seekBrandVideosToTime(songTime);

      const song = evaluateSongState(songTime);
      stage.renderFrame(song, dt, assets, activeCamMode, mixZoomMult);

      const healthErr = stage.checkNativeExportHealth(width, height);
      if (healthErr) {
        throw new Error(healthErr);
      }

      ctx.drawImage(stage.renderer.domElement, 0, 0, width, height);
      if (activeSceneId === 22) {
        drawScene22BroadcastHud(ctx, width, height, songTime);
      }

      await videoSource.add(trackTime, dt, { keyFrame: f % keyEveryFrames === 0 });

      if (f % 4 === 0 || f === totalFrames - 1) {
        onProgress({
          phase: 'rendering',
          frame: f + 1,
          totalFrames,
          timeSec: songTime,
          percent: Math.round(4 + ((f + 1) / totalFrames) * 86),
          sceneId: activeSceneId,
          statusText: `Mediabunny ${selection.container.toUpperCase()} frame ${f + 1}/${totalFrames} · ${formatTimecode(songTime)} · Scene ${activeSceneId}`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    videoSource.close();

    if (audioSource && audioBufferResult.buffer) {
      onProgress({
        phase: 'audio',
        frame: totalFrames,
        totalFrames,
        timeSec: endSec,
        percent: 93,
        sceneId: stage.getActiveSceneId() as SceneId,
        statusText: `Encoding ${selection.audioCodec?.toUpperCase()} audio track...`,
      });
      await audioSource.add(audioBufferResult.buffer);
      audioSource.close();
    }

    if (signal.aborted) {
      canceled = true;
      throw new DOMException('Render canceled', 'AbortError');
    }

    onProgress({
      phase: 'muxing',
      frame: totalFrames,
      totalFrames,
      timeSec: endSec,
      percent: 97,
      sceneId: stage.getActiveSceneId() as SceneId,
      statusText: `Finalizing ${selection.container.toUpperCase()} via Mediabunny...`,
    });

    await output.finalize();

    const rawBuf = bufferTarget.buffer;
    if (!rawBuf) {
      throw new Error('Mediabunny finalized an empty buffer.');
    }

    const mime = selection.container === 'mp4' ? 'video/mp4' : 'video/webm';
    const blob = new Blob([rawBuf], { type: mime });
    const tag = target === 'mix' ? `mix-${mixPlan.seed}` : `scene-${selectedSceneId}`;
    const isPartial = startSec > 0.05 || endSec < TOTAL_DURATION - 0.05;
    const rangeTag = isPartial
      ? `-${formatTimecode(startSec).replace(':', 'm')}s-${formatTimecode(endSec).replace(':', 'm')}s`
      : '';
    const filename = `raindrops-${tag}${rangeTag}-${resolution}-${fps}fps.${selection.container}`;
    triggerBlobDownload(blob, filename);

    return {
      filename,
      codec: `${selection.videoCodec.toUpperCase()}${selection.audioCodec ? ` + ${selection.audioCodec.toUpperCase()}` : ''} (Mediabunny)`,
      container: selection.container,
      width,
      height,
      fps,
      totalFrames,
      startSec,
      endSec,
      durationSec,
      audioIncluded: Boolean(audioSource && audioBufferResult.buffer),
      audioNote: audioBufferResult.note,
      byteSize: blob.size,
    };
  } catch (err) {
    if (canceled) {
      await output.cancel().catch(() => {});
    } else {
      await output.cancel().catch(() => {});
    }
    throw err;
  }
}

async function renderWithMediaRecorderFallback(params: {
  stage: RoomStage;
  assets: AssetStore;
  target: ExportTarget;
  selectedSceneId: SceneId;
  cameraMode: CameraMode;
  mixPlan: CinematicMixPlan;
  resolution: ExportResolution;
  width: number;
  height: number;
  fps: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  totalFrames: number;
  compositeCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  createSimulation: (id: SceneId) => RoomSimulation;
  signal: AbortSignal;
  onProgress: (info: ExportProgress) => void;
}): Promise<VideoExportResult> {
  const {
    stage,
    assets,
    target,
    selectedSceneId,
    cameraMode,
    mixPlan,
    resolution,
    width,
    height,
    fps,
    startSec,
    endSec,
    durationSec,
    totalFrames,
    compositeCanvas,
    ctx,
    createSimulation,
    signal,
    onProgress,
  } = params;

  const stream = compositeCanvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };

  const mimeCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType =
    mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ??
    'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: getBitrateForWidth(width),
  });

  const parts: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) parts.push(ev.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start(500);
  const frameMs = 1000 / fps;
  const dt = 1 / fps;

  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        recorder.stop();
        await stopped;
        throw new DOMException('Render canceled', 'AbortError');
      }

      const songTime = Math.min(endSec, startSec + f / fps);
      let activeSceneId = selectedSceneId;
      let activeCamMode = cameraMode;
      let mixZoomMult = 1;
      if (target === 'mix') {
        const mixEval = evaluateMixAt(mixPlan, songTime);
        activeSceneId = mixEval.cut.sceneId;
        activeCamMode = mixEval.cut.cameraMode;
        mixZoomMult = evaluateMixZoomAt(mixEval.cut, songTime);
      }
      if (stage.getActiveSceneId() !== activeSceneId) {
        stage.activateScene(activeSceneId, () => createSimulation(activeSceneId), assets);
      }

      await seekVideoDeterministically(assets.videoElement, songTime);
      await assets.seekBrandVideosToTime(songTime);

      const song = evaluateSongState(songTime);
      stage.renderFrame(song, dt, assets, activeCamMode, mixZoomMult);

      ctx.drawImage(stage.renderer.domElement, 0, 0, width, height);
      if (activeSceneId === 22) {
        drawScene22BroadcastHud(ctx, width, height, songTime);
      }

      track?.requestFrame?.();
      await new Promise((r) => setTimeout(r, Math.max(4, Math.round(frameMs * 0.6))));

      if (f % 4 === 0 || f === totalFrames - 1) {
        onProgress({
          phase: 'rendering',
          frame: f + 1,
          totalFrames,
          timeSec: songTime,
          percent: Math.round(((f + 1) / totalFrames) * 95),
          sceneId: activeSceneId,
          statusText: `Fallback recorder frame ${f + 1}/${totalFrames} · ${formatTimecode(songTime)} · Scene ${activeSceneId}`,
        });
      }
    }

    recorder.stop();
    await stopped;

    const blob = new Blob(parts, { type: 'video/webm' });
    const tag = target === 'mix' ? `mix-${mixPlan.seed}` : `scene-${selectedSceneId}`;
    const isPartial = startSec > 0.05 || endSec < TOTAL_DURATION - 0.05;
    const rangeTag = isPartial
      ? `-${formatTimecode(startSec).replace(':', 'm')}s-${formatTimecode(endSec).replace(':', 'm')}s`
      : '';
    const filename = `raindrops-${tag}${rangeTag}-${resolution}-${fps}fps.webm`;
    triggerBlobDownload(blob, filename);

    return {
      filename,
      codec: mimeType.includes('vp9') ? 'VP9 (MediaRecorder)' : 'VP8 (MediaRecorder)',
      container: 'webm',
      width,
      height,
      fps,
      totalFrames,
      startSec,
      endSec,
      durationSec,
      audioIncluded: false,
      audioNote: 'Video-only WebM (WebCodecs/Mediabunny unavailable; MediaRecorder fallback used)',
      byteSize: blob.size,
    };
  } finally {
    stream.getTracks().forEach((tr) => tr.stop());
  }
}
