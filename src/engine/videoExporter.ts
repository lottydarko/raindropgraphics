import { AssetStore } from './AssetStore';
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

export type ExportResolution = '720p' | '1080p' | '8k';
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
  fps: ExportFps;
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
  container: 'webm';
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationSec: number;
  audioIncluded: boolean;
  audioNote: string;
  byteSize: number;
  fallbackWarning?: string;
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

export interface EightKCapabilityProbe {
  supportedForStill: boolean;
  supportedForVideo: boolean;
  warning: string | null;
  videoWarning: string | null;
}

export function getResolutionDimensions(res: ExportResolution): { width: number; height: number } {
  if (res === '8k') return { width: 7680, height: 4320 };
  if (res === '1080p') return { width: 1440, height: 1080 };
  return { width: 960, height: 720 };
}

// ============================================================================
// Minimal zero-dependency EBML / WebM muxer (VP8/VP9 + optional Opus audio)
// ============================================================================

interface MuxChunk {
  track: 1 | 2;
  timestampMs: number;
  isKey: boolean;
  data: Uint8Array;
}

function encodeVintLength(len: number): Uint8Array {
  if (len < 0x7f) {
    return new Uint8Array([0x80 | len]);
  }
  if (len < 0x3fff) {
    return new Uint8Array([0x40 | (len >> 8), len & 0xff]);
  }
  if (len < 0x1fffff) {
    return new Uint8Array([0x20 | (len >> 16), (len >> 8) & 0xff, len & 0xff]);
  }
  if (len < 0x0fffffff) {
    return new Uint8Array([
      0x10 | (len >>> 24),
      (len >> 16) & 0xff,
      (len >> 8) & 0xff,
      len & 0xff,
    ]);
  }
  // 5-byte VINT supports up to ~34 GB
  const hi = Math.floor(len / 0x100000000);
  const lo = len >>> 0;
  return new Uint8Array([
    0x08 | (hi & 0x07),
    (lo >>> 24) & 0xff,
    (lo >>> 16) & 0xff,
    (lo >>> 8) & 0xff,
    lo & 0xff,
  ]);
}

function ebmlUint(id: number[], value: number): Uint8Array {
  const bytes: number[] = [];
  let v = Math.max(0, Math.floor(value));
  if (v === 0) {
    bytes.push(0);
  } else {
    while (v > 0) {
      bytes.unshift(v & 0xff);
      v = Math.floor(v / 256);
    }
  }
  return ebmlElement(id, new Uint8Array(bytes));
}

function ebmlFloat64(id: number[], value: number): Uint8Array {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, value, false);
  return ebmlElement(id, new Uint8Array(buf));
}

function ebmlAscii(id: number[], text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0x7f;
  }
  return ebmlElement(id, bytes);
}

function concatParts(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function ebmlElement(id: number[], payload: Uint8Array | Uint8Array[]): Uint8Array {
  const body = Array.isArray(payload) ? concatParts(payload) : payload;
  const idArr = new Uint8Array(id);
  const lenArr = encodeVintLength(body.byteLength);
  const out = new Uint8Array(idArr.byteLength + lenArr.byteLength + body.byteLength);
  out.set(idArr, 0);
  out.set(lenArr, idArr.byteLength);
  out.set(body, idArr.byteLength + lenArr.byteLength);
  return out;
}

function buildDefaultOpusHead(sampleRate = 48000, channels = 2): Uint8Array {
  const buf = new ArrayBuffer(19);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const magic = 'OpusHead';
  for (let i = 0; i < magic.length; i++) bytes[i] = magic.charCodeAt(i);
  view.setUint8(8, 1); // version
  view.setUint8(9, channels);
  view.setUint16(10, 0, true); // pre-skip
  view.setUint32(12, sampleRate, true);
  view.setInt16(16, 0, true); // output gain
  view.setUint8(18, 0); // channel mapping family 0
  return bytes;
}

function buildSimpleBlock(track: 1 | 2, relTimeMs: number, isKey: boolean, data: Uint8Array): Uint8Array {
  const clampedRel = Math.max(-32768, Math.min(32767, Math.round(relTimeMs)));
  const header = new Uint8Array(4);
  header[0] = 0x80 | track; // 1-byte VINT track number
  header[1] = (clampedRel >> 8) & 0xff;
  header[2] = clampedRel & 0xff;
  header[3] = isKey ? 0x80 : 0x00;

  const id = new Uint8Array([0xa3]);
  const size = encodeVintLength(header.byteLength + data.byteLength);
  const out = new Uint8Array(id.byteLength + size.byteLength + header.byteLength + data.byteLength);
  let off = 0;
  out.set(id, off);
  off += id.byteLength;
  out.set(size, off);
  off += size.byteLength;
  out.set(header, off);
  off += header.byteLength;
  out.set(data, off);
  return out;
}

function buildWebmBlob(params: {
  videoCodecId: 'V_VP8' | 'V_VP9';
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoChunks: MuxChunk[];
  audioChunks: MuxChunk[];
  opusPrivate?: Uint8Array;
}): Blob {
  const {
    videoCodecId,
    width,
    height,
    fps,
    durationSec,
    videoChunks,
    audioChunks,
    opusPrivate,
  } = params;

  const ebmlHeader = ebmlElement([0x1a, 0x45, 0xdf, 0xa3], [
    ebmlUint([0x42, 0x86], 1),
    ebmlUint([0x42, 0xf7], 1),
    ebmlUint([0x42, 0xf2], 4),
    ebmlUint([0x42, 0xf3], 8),
    ebmlAscii([0x42, 0x82], 'webm'),
    ebmlUint([0x42, 0x87], 4),
    ebmlUint([0x42, 0x85], 2),
  ]);

  const info = ebmlElement([0x15, 0x49, 0xa9, 0x66], [
    ebmlUint([0x2a, 0xd7, 0xb1], 1_000_000), // 1 ms TimestampScale
    ebmlAscii([0x4d, 0x80], 'lotty-studio'),
    ebmlAscii([0x57, 0x41], 'raindrops-webm-muxer'),
    ebmlFloat64([0x44, 0x89], durationSec * 1000),
  ]);

  const trackEntries: Uint8Array[] = [
    ebmlElement([0xae], [
      ebmlUint([0xd7], 1),
      ebmlUint([0x73, 0xc5], 1),
      ebmlUint([0x83], 1), // video
      ebmlUint([0x9c], 0),
      ebmlAscii([0x86], videoCodecId),
      ebmlUint([0x23, 0xe3, 0x83], Math.round(1_000_000_000 / fps)),
      ebmlElement([0xe0], [
        ebmlUint([0xb0], width),
        ebmlUint([0xba], height),
      ]),
    ]),
  ];

  const hasAudio = audioChunks.length > 0;
  if (hasAudio) {
    trackEntries.push(
      ebmlElement([0xae], [
        ebmlUint([0xd7], 2),
        ebmlUint([0x73, 0xc5], 2),
        ebmlUint([0x83], 2), // audio
        ebmlUint([0x9c], 0),
        ebmlAscii([0x86], 'A_OPUS'),
        ebmlElement([0x63, 0xa2], opusPrivate ?? buildDefaultOpusHead(48000, 2)),
        ebmlUint([0x56, 0xaa], 0),
        ebmlUint([0x56, 0xbb], 80_000_000),
        ebmlElement([0xe1], [
          ebmlFloat64([0xb5], 48000),
          ebmlUint([0x9f], 2),
          ebmlUint([0x62, 0x64], 16),
        ]),
      ]),
    );
  }

  const tracks = ebmlElement([0x16, 0x54, 0xae, 0x6b], trackEntries);

  const allChunks: MuxChunk[] = [...videoChunks, ...audioChunks].sort((a, b) => {
    if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
    return a.track - b.track;
  });

  const clusters: Uint8Array[] = [];
  let clusterBlocks: Uint8Array[] = [];
  let clusterStartMs = allChunks.length > 0 ? allChunks[0].timestampMs : 0;

  const flushCluster = () => {
    if (clusterBlocks.length === 0) return;
    clusters.push(
      ebmlElement([0x1f, 0x43, 0xb6, 0x75], [
        ebmlUint([0xe7], clusterStartMs),
        ...clusterBlocks,
      ]),
    );
    clusterBlocks = [];
  };

  for (const ch of allChunks) {
    const startNew =
      clusterBlocks.length > 0 &&
      ((ch.track === 1 && ch.isKey && ch.timestampMs - clusterStartMs >= 1000) ||
        ch.timestampMs - clusterStartMs >= 20000);
    if (startNew) {
      flushCluster();
      clusterStartMs = ch.timestampMs;
    }
    clusterBlocks.push(buildSimpleBlock(ch.track, ch.timestampMs - clusterStartMs, ch.isKey, ch.data));
  }
  flushCluster();

  const segment = ebmlElement([0x18, 0x53, 0x80, 0x67], [info, tracks, ...clusters]);
  return new Blob(
    [ebmlHeader.buffer as ArrayBuffer, segment.buffer as ArrayBuffer],
    { type: 'video/webm' },
  );
}

// ============================================================================
// Helpers: deterministic media seek, optional Opus encoding, download trigger
// ============================================================================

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

async function encodeLoadedTrackToOpus(
  assets: AssetStore,
  durationSec: number,
  signal: AbortSignal,
): Promise<{
  chunks: MuxChunk[];
  opusPrivate?: Uint8Array;
  note: string;
}> {
  const media = assets.videoElement ?? assets.audioElement;
  if (!media || !media.src) {
    return { chunks: [], note: 'Video-only WebM (no music/video track loaded)' };
  }
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return { chunks: [], note: 'Video-only WebM (AudioEncoder unavailable in this browser)' };
  }

  try {
    const support = await AudioEncoder.isConfigSupported({
      codec: 'opus',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
    if (!support.supported) {
      return { chunks: [], note: 'Video-only WebM (Opus AudioEncoder unsupported)' };
    }

    const res = await fetch(media.src);
    const rawBuf = await res.arrayBuffer();
    if (signal.aborted) return { chunks: [], note: 'Canceled' };

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return { chunks: [], note: 'Video-only WebM (AudioContext unavailable)' };
    }

    const ctx = new AudioCtx();
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(rawBuf);
    } finally {
      await ctx.close().catch(() => {});
    }

    const targetSamples = Math.min(
      Math.ceil(durationSec * 48000),
      Math.ceil(decoded.duration * 48000),
    );
    if (targetSamples <= 0) {
      return { chunks: [], note: 'Video-only WebM (empty audio track)' };
    }

    // Resample cleanly to stereo 48kHz for standard WebM Opus
    const offline = new OfflineAudioContext(2, targetSamples, 48000);
    const srcNode = offline.createBufferSource();
    srcNode.buffer = decoded;
    srcNode.connect(offline.destination);
    srcNode.start(0);
    const stereo48k = await offline.startRendering();

    if (signal.aborted) return { chunks: [], note: 'Canceled' };

    const ch0 = stereo48k.getChannelData(0);
    const ch1 = stereo48k.getChannelData(1);

    const chunks: MuxChunk[] = [];
    let opusPrivate: Uint8Array | undefined;

    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (!opusPrivate && meta?.decoderConfig?.description) {
          const desc = meta.decoderConfig.description;
          opusPrivate =
            desc instanceof ArrayBuffer
              ? new Uint8Array(desc.slice(0))
              : ArrayBuffer.isView(desc)
                ? new Uint8Array(desc.buffer.slice(desc.byteOffset, desc.byteOffset + desc.byteLength))
                : undefined;
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        chunks.push({
          track: 2,
          timestampMs: Math.round(chunk.timestamp / 1000),
          isKey: true,
          data,
        });
      },
      error: () => {
        // Handled cleanly via chunk count check
      },
    });

    encoder.configure({
      codec: 'opus',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });

    const frameSize = 960; // 20ms @ 48kHz
    for (let offset = 0; offset < targetSamples; offset += frameSize) {
      if (signal.aborted) break;
      const count = Math.min(frameSize, targetSamples - offset);
      // f32-planar layout: all ch0 samples followed by all ch1 samples
      const planar = new Float32Array(count * 2);
      planar.set(ch0.subarray(offset, offset + count), 0);
      planar.set(ch1.subarray(offset, offset + count), count);

      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: 48000,
        numberOfChannels: 2,
        numberOfFrames: count,
        timestamp: Math.round((offset / 48000) * 1_000_000),
        data: planar,
      });
      encoder.encode(ad);
      ad.close();

      if ((offset / frameSize) % 200 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await encoder.flush();
    encoder.close();

    return chunks.length > 0
      ? { chunks, opusPrivate, note: 'Synced Opus audio track muxed' }
      : { chunks: [], note: 'Video-only WebM (audio encoder emitted no frames)' };
  } catch {
    return { chunks: [], note: 'Video-only WebM (audio decode/encode skipped)' };
  }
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

async function selectWebCodecsVideoConfig(
  width: number,
  height: number,
  fps: number,
): Promise<{
  codec: string;
  muxCodecId: 'V_VP8' | 'V_VP9';
  bitrate: number;
} | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const bitrate = width >= 7680 ? 45_000_000 : width >= 1440 ? 10_000_000 : 5_500_000;
  const candidates: { codec: string; muxCodecId: 'V_VP8' | 'V_VP9' }[] =
    width >= 7680
      ? [
          { codec: 'vp09.00.60.08', muxCodecId: 'V_VP9' },
          { codec: 'vp09.00.51.08', muxCodecId: 'V_VP9' },
          { codec: 'vp09.00.50.08', muxCodecId: 'V_VP9' },
          { codec: 'vp09.00.10.08', muxCodecId: 'V_VP9' },
          { codec: 'vp8', muxCodecId: 'V_VP8' },
        ]
      : [
          { codec: 'vp09.00.10.08', muxCodecId: 'V_VP9' },
          { codec: 'vp8', muxCodecId: 'V_VP8' },
        ];
  for (const c of candidates) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec: c.codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (res.supported) {
        return { codec: c.codec, muxCodecId: c.muxCodecId, bitrate };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function probe8kExportCapability(
  stage: RoomStage | null,
  fps: ExportFps,
): Promise<EightKCapabilityProbe> {
  if (!stage) {
    return {
      supportedForStill: false,
      supportedForVideo: false,
      warning: 'WebGL stage unavailable; 8K (7680x4320) will fall back plainly to 1080p (1440x1080).',
      videoWarning: 'WebGL stage unavailable; 8K video will fall back plainly to 1080p (1440x1080).',
    };
  }

  const limits = stage.checkExportHardwareLimits(7680, 4320);
  if (!limits.ok) {
    const msg = `8K (7680x4320) unavailable on this GPU/memory (${limits.reason}). Will fall back plainly to 1080p (1440x1080) with no upscaling.`;
    return {
      supportedForStill: false,
      supportedForVideo: false,
      warning: msg,
      videoWarning: msg,
    };
  }

  const codec = await selectWebCodecsVideoConfig(7680, 4320, fps);
  if (!codec) {
    return {
      supportedForStill: true,
      supportedForVideo: false,
      warning: null,
      videoWarning:
        '8K (7680x4320) WebCodecs VP9/VP8 video encoder is unsupported on this device; Render Video will fall back plainly to 1080p (1440x1080) with no upscaling.',
    };
  }

  const memNote =
    limits.deviceMemoryGb !== null && limits.deviceMemoryGb <= 8
      ? `Browser reports ${limits.deviceMemoryGb} GB RAM — native 8K (7680x4320) uses heavy GPU/VRAM and will fall back plainly to 1080p if allocation fails.`
      : null;

  return {
    supportedForStill: true,
    supportedForVideo: true,
    warning: memNote,
    videoWarning: memNote,
  };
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

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d');
  if (!ctx || compositeCanvas.width !== width || compositeCanvas.height !== height) {
    throw new Error(`Could not allocate native ${width}x${height} 2D canvas.`);
  }

  stage.beginExportSize(width, height);
  try {
    const nativeCheck = stage.verifyNativeExportSize(width, height);
    if (!nativeCheck.ok) {
      throw new Error(nativeCheck.reason ?? `Native ${width}x${height} WebGL allocation failed.`);
    }

    await seekVideoDeterministically(assets.videoElement, timeSec);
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

  if (resolution === '8k') {
    const limits = stage.checkExportHardwareLimits(7680, 4320);
    if (!limits.ok) {
      const res1080 = await renderStillAtNativeResolution(opts, '1080p');
      return {
        ...res1080,
        fallbackWarning: `8K (7680x4320) unavailable: ${limits.reason} Fell back plainly to native 1080p (1440x1080) with no upscaling.`,
      };
    }

    try {
      return await renderStillAtNativeResolution(opts, '8k');
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const res1080 = await renderStillAtNativeResolution(opts, '1080p');
      return {
        ...res1080,
        fallbackWarning: `8K (7680x4320) failed (${reason}). Fell back plainly to native 1080p (1440x1080) with no upscaling.`,
      };
    }
  }

  return await renderStillAtNativeResolution(opts, resolution);
}

async function renderVideoAtNativeResolution(
  opts: VideoExportOptions,
  activeRes: ExportResolution,
  codecChoice: {
    codec: string;
    muxCodecId: 'V_VP8' | 'V_VP9';
    bitrate: number;
  } | null,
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

  const { width, height } = getResolutionDimensions(activeRes);
  const durationSec = TOTAL_DURATION;
  const totalFrames = Math.ceil(durationSec * fps);

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d');
  if (!ctx || compositeCanvas.width !== width || compositeCanvas.height !== height) {
    throw new Error(`Could not allocate native ${width}x${height} 2D composite canvas.`);
  }

  if (assets.videoElement) assets.videoElement.pause();
  if (assets.audioElement) assets.audioElement.pause();
  if (assets.vocalAudioElement) assets.vocalAudioElement.pause();

  onProgress({
    phase: 'preparing',
    frame: 0,
    totalFrames,
    timeSec: 0,
    percent: 0,
    sceneId: selectedSceneId,
    statusText: `Preparing native ${width}x${height} @ ${fps}fps render...`,
  });

  stage.beginExportSize(width, height);

  try {
    const nativeCheck = stage.verifyNativeExportSize(width, height);
    if (!nativeCheck.ok) {
      throw new Error(nativeCheck.reason ?? `Native ${width}x${height} WebGL allocation failed.`);
    }

    if (codecChoice) {
      return await renderWithWebCodecs({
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
        durationSec,
        totalFrames,
        compositeCanvas,
        ctx,
        codecChoice,
        createSimulation,
        signal,
        onProgress,
      });
    }

    // Clean fallback for 720p/1080p: manual frame stepping via canvas.captureStream(0) + MediaRecorder
    return await renderWithMediaRecorderFallback({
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
      durationSec,
      totalFrames,
      compositeCanvas,
      ctx,
      createSimulation,
      signal,
      onProgress,
    });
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
  const { stage, resolution, fps, selectedSceneId, signal, onProgress } = opts;

  if (resolution === '8k') {
    const limits = stage.checkExportHardwareLimits(7680, 4320);
    if (!limits.ok) {
      const warning = `8K (7680x4320) unavailable on this GPU/memory (${limits.reason}). Fell back plainly to 1080p (1440x1080) with same timing and no upscaling.`;
      onProgress({
        phase: 'preparing',
        frame: 0,
        totalFrames: Math.ceil(TOTAL_DURATION * fps),
        timeSec: 0,
        percent: 0,
        sceneId: selectedSceneId,
        statusText: warning,
      });
      const fallbackCodec = await selectWebCodecsVideoConfig(1440, 1080, fps);
      const res1080 = await renderVideoAtNativeResolution(opts, '1080p', fallbackCodec);
      return { ...res1080, fallbackWarning: warning };
    }

    const codec8k = await selectWebCodecsVideoConfig(7680, 4320, fps);
    if (!codec8k) {
      const warning =
        '8K (7680x4320) video encoder unsupported on this GPU/browser (WebCodecs VP9/VP8 limit). Fell back plainly to 1080p (1440x1080) with same timing and no upscaling.';
      onProgress({
        phase: 'preparing',
        frame: 0,
        totalFrames: Math.ceil(TOTAL_DURATION * fps),
        timeSec: 0,
        percent: 0,
        sceneId: selectedSceneId,
        statusText: warning,
      });
      const fallbackCodec = await selectWebCodecsVideoConfig(1440, 1080, fps);
      const res1080 = await renderVideoAtNativeResolution(opts, '1080p', fallbackCodec);
      return { ...res1080, fallbackWarning: warning };
    }

    try {
      return await renderVideoAtNativeResolution(opts, '8k', codec8k);
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw err;
      }
      const reason = err instanceof Error ? err.message : String(err);
      const warning = `8K (7680x4320) render stopped (${reason}). Fell back plainly to 1080p (1440x1080) with same timing and no upscaling.`;
      onProgress({
        phase: 'preparing',
        frame: 0,
        totalFrames: Math.ceil(TOTAL_DURATION * fps),
        timeSec: 0,
        percent: 0,
        sceneId: selectedSceneId,
        statusText: warning,
      });
      const fallbackCodec = await selectWebCodecsVideoConfig(1440, 1080, fps);
      const res1080 = await renderVideoAtNativeResolution(opts, '1080p', fallbackCodec);
      return { ...res1080, fallbackWarning: warning };
    }
  }

  const { width, height } = getResolutionDimensions(resolution);
  const codecChoice = await selectWebCodecsVideoConfig(width, height, fps);
  return await renderVideoAtNativeResolution(opts, resolution, codecChoice);
}

async function renderWithWebCodecs(params: {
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
  durationSec: number;
  totalFrames: number;
  compositeCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  codecChoice: { codec: string; muxCodecId: 'V_VP8' | 'V_VP9'; bitrate: number };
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
    durationSec,
    totalFrames,
    compositeCanvas,
    ctx,
    codecChoice,
    createSimulation,
    signal,
    onProgress,
  } = params;

  const videoChunks: MuxChunk[] = [];
  let encoderError: Error | null = null;

  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      videoChunks.push({
        track: 1,
        timestampMs: Math.round(chunk.timestamp / 1000),
        isKey: chunk.type === 'key',
        data,
      });
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec: codecChoice.codec,
    width,
    height,
    bitrate: codecChoice.bitrate,
    framerate: fps,
  });

  const dt = 1 / fps;
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyEveryFrames = fps * 2;

  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        throw new DOMException('Render canceled', 'AbortError');
      }
      if (encoderError) throw encoderError;

      const t = Math.min(durationSec, f / fps);
      let activeSceneId = selectedSceneId;
      let activeCamMode = cameraMode;
      let mixZoomMult = 1;

      if (target === 'mix') {
        const mixEval = evaluateMixAt(mixPlan, t);
        activeSceneId = mixEval.cut.sceneId;
        activeCamMode = mixEval.cut.cameraMode;
        mixZoomMult = evaluateMixZoomAt(mixEval.cut, t);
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

      await seekVideoDeterministically(assets.videoElement, t);

      const song = evaluateSongState(t);
      stage.renderFrame(song, dt, assets, activeCamMode, mixZoomMult);

      const healthErr = stage.checkNativeExportHealth(width, height);
      if (healthErr) {
        throw new Error(healthErr);
      }

      ctx.drawImage(stage.renderer.domElement, 0, 0, width, height);
      if (activeSceneId === 22) {
        drawScene22BroadcastHud(ctx, width, height, t);
      }

      // Backpressure guard so VideoEncoder queue stays bounded on Chromebooks
      while (encoder.encodeQueueSize > 8 && !signal.aborted) {
        await new Promise((r) => setTimeout(r, 4));
      }
      if (signal.aborted) {
        throw new DOMException('Render canceled', 'AbortError');
      }

      const vf = new VideoFrame(compositeCanvas, {
        timestamp: Math.round(f * frameDurationUs),
        duration: frameDurationUs,
      });
      encoder.encode(vf, { keyFrame: f % keyEveryFrames === 0 });
      vf.close();

      if (f % 4 === 0 || f === totalFrames - 1) {
        onProgress({
          phase: 'rendering',
          frame: f + 1,
          totalFrames,
          timeSec: t,
          percent: Math.round(((f + 1) / totalFrames) * 88),
          sceneId: activeSceneId,
          statusText: `Frame ${f + 1}/${totalFrames} · ${formatTimecode(t)} · Scene ${activeSceneId}`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress({
      phase: 'audio',
      frame: totalFrames,
      totalFrames,
      timeSec: durationSec,
      percent: 91,
      sceneId: stage.getActiveSceneId() as SceneId,
      statusText: 'Flushing video encoder & preparing audio...',
    });

    await encoder.flush();
    encoder.close();

    if (signal.aborted) {
      throw new DOMException('Render canceled', 'AbortError');
    }

    const audioRes = await encodeLoadedTrackToOpus(assets, durationSec, signal);
    if (signal.aborted) {
      throw new DOMException('Render canceled', 'AbortError');
    }

    onProgress({
      phase: 'muxing',
      frame: totalFrames,
      totalFrames,
      timeSec: durationSec,
      percent: 97,
      sceneId: stage.getActiveSceneId() as SceneId,
      statusText: 'Muxing WebM container...',
    });

    const blob = buildWebmBlob({
      videoCodecId: codecChoice.muxCodecId,
      width,
      height,
      fps,
      durationSec,
      videoChunks,
      audioChunks: audioRes.chunks,
      opusPrivate: audioRes.opusPrivate,
    });

    const tag = target === 'mix' ? `mix-${mixPlan.seed}` : `scene-${selectedSceneId}`;
    const filename = `raindrops-${tag}-${resolution}-${fps}fps.webm`;
    triggerBlobDownload(blob, filename);

    return {
      filename,
      codec: codecChoice.muxCodecId === 'V_VP9' ? 'VP9' : 'VP8',
      container: 'webm',
      width,
      height,
      fps,
      totalFrames,
      durationSec,
      audioIncluded: audioRes.chunks.length > 0,
      audioNote: audioRes.note,
      byteSize: blob.size,
    };
  } catch (err) {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      // ignore close errors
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
    videoBitsPerSecond: width >= 1440 ? 10_000_000 : 5_500_000,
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

      const t = Math.min(durationSec, f / fps);
      let activeSceneId = selectedSceneId;
      let activeCamMode = cameraMode;
      let mixZoomMult = 1;
      if (target === 'mix') {
        const mixEval = evaluateMixAt(mixPlan, t);
        activeSceneId = mixEval.cut.sceneId;
        activeCamMode = mixEval.cut.cameraMode;
        mixZoomMult = evaluateMixZoomAt(mixEval.cut, t);
      }
      if (stage.getActiveSceneId() !== activeSceneId) {
        stage.activateScene(activeSceneId, () => createSimulation(activeSceneId), assets);
      }

      await seekVideoDeterministically(assets.videoElement, t);

      const song = evaluateSongState(t);
      stage.renderFrame(song, dt, assets, activeCamMode, mixZoomMult);

      ctx.drawImage(stage.renderer.domElement, 0, 0, width, height);
      if (activeSceneId === 22) {
        drawScene22BroadcastHud(ctx, width, height, t);
      }

      track?.requestFrame?.();
      await new Promise((r) => setTimeout(r, Math.max(4, Math.round(frameMs * 0.6))));

      if (f % 4 === 0 || f === totalFrames - 1) {
        onProgress({
          phase: 'rendering',
          frame: f + 1,
          totalFrames,
          timeSec: t,
          percent: Math.round(((f + 1) / totalFrames) * 95),
          sceneId: activeSceneId,
          statusText: `Fallback recorder frame ${f + 1}/${totalFrames} · Scene ${activeSceneId}`,
        });
      }
    }

    recorder.stop();
    await stopped;

    const blob = new Blob(parts, { type: 'video/webm' });
    const tag = target === 'mix' ? `mix-${mixPlan.seed}` : `scene-${selectedSceneId}`;
    const filename = `raindrops-${tag}-${resolution}-${fps}fps.webm`;
    triggerBlobDownload(blob, filename);

    return {
      filename,
      codec: mimeType.includes('vp9') ? 'VP9 (MediaRecorder)' : 'VP8 (MediaRecorder)',
      container: 'webm',
      width,
      height,
      fps,
      totalFrames,
      durationSec,
      audioIncluded: false,
      audioNote: 'Video-only WebM (WebCodecs unavailable; MediaRecorder fallback used)',
      byteSize: blob.size,
    };
  } finally {
    stream.getTracks().forEach((tr) => tr.stop());
  }
}
