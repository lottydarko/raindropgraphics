import { SplatMesh, SplatSPZLoader } from '@viggle/splat-engine-three';
import { ZSTDDecoder } from './zstddecLocal.js';

let localZstdPromise: Promise<ZSTDDecoder> | null = null;

async function getLocalZstdDecoder(): Promise<ZSTDDecoder> {
  if (!localZstdPromise) {
    localZstdPromise = (async () => {
      const decoder = new ZSTDDecoder();
      await decoder.init();
      return decoder;
    })();
    localZstdPromise.catch(() => {
      localZstdPromise = null;
    });
  }
  return localZstdPromise;
}

interface SpzHeader {
  version: number;
  numPoints: number;
  shDegree: number;
  fractionalBits: number;
  antialiased: boolean;
  numStreams: number;
  tocByteOffset: number;
}

const SPZ_MAGIC = 0x5053474e; // "NGSP"

function readSpzHeader(file: Uint8Array): SpzHeader | null {
  if (file.byteLength < 16) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== SPZ_MAGIC) return null;
  const version = view.getUint32(4, true);
  return {
    version,
    numPoints: view.getUint32(8, true),
    shDegree: file[12],
    fractionalBits: file[13],
    antialiased: (file[14] & 1) !== 0,
    numStreams: file[15],
    tocByteOffset: version >= 4 && file.byteLength >= 32 ? view.getUint32(16, true) : 0,
  };
}

function spzExpectedStreamSizes(head: SpzHeader): number[] {
  const n = head.numPoints;
  const shDim = [0, 3, 8, 15, 24][head.shDegree] ?? 0;
  return [
    (head.version >= 2 ? 9 : 6) * n,
    n,
    3 * n,
    3 * n,
    (head.version >= 3 ? 4 : 3) * n,
    shDim * 3 * n,
  ];
}

async function gzipCompressBytes(raw: Uint8Array): Promise<ArrayBuffer> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('CompressionStream("gzip") unavailable');
  }
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/**
 * Converts SPZ v4 (zstd-compressed streams) into a gzipped SPZ v3 buffer using our
 * statically-bundled local ZSTDDecoder so SplatSPZLoader NEVER executes a dynamic
 * `import("zstddec")` fetch against node_modules.
 */
async function transcodeSpzV4ToV3Gzip(file: Uint8Array, head: SpzHeader): Promise<ArrayBuffer> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const sizes = spzExpectedStreamSizes(head);
  const presentCount = sizes.filter((s) => s > 0).length;
  if (presentCount !== head.numStreams && head.numStreams !== 5) {
    throw new Error(`Invalid SPZ v4 stream count (${head.numStreams} vs ${presentCount})`);
  }

  const toc = head.tocByteOffset;
  if (toc < 32 || toc + head.numStreams * 16 > file.byteLength) {
    throw new Error(`Invalid SPZ v4 table of contents at ${toc}`);
  }

  const decoder = await getLocalZstdDecoder();
  const decodedStreams: Uint8Array[] = [];
  let totalPayloadBytes = 0;
  let at = toc + head.numStreams * 16;

  for (let i = 0; i < head.numStreams; i++) {
    const compressed = Number(view.getBigUint64(toc + i * 16, true));
    const expectedSize = Number(view.getBigUint64(toc + i * 16 + 8, true));
    if (compressed === 0 && expectedSize === 0) {
      decodedStreams.push(new Uint8Array(0));
      continue;
    }
    if (at + compressed > file.byteLength) {
      throw new Error(`SPZ v4 stream ${i} runs past end of file`);
    }
    const out = decoder.decode(file.subarray(at, at + compressed), expectedSize);
    if (out.byteLength !== expectedSize) {
      throw new Error(`SPZ v4 stream ${i} failed zstd decompression (${out.byteLength} != ${expectedSize})`);
    }
    decodedStreams.push(out);
    totalPayloadBytes += out.byteLength;
    at += compressed;
  }

  const hasShStream = decodedStreams.length >= 6 && decodedStreams[5].byteLength > 0;
  const outShDegree = hasShStream ? head.shDegree : 0;

  const v3Raw = new Uint8Array(16 + totalPayloadBytes);
  const outView = new DataView(v3Raw.buffer);
  outView.setUint32(0, SPZ_MAGIC, true);
  outView.setUint32(4, 3, true);
  outView.setUint32(8, head.numPoints, true);
  v3Raw[12] = outShDegree;
  v3Raw[13] = head.fractionalBits;
  v3Raw[14] = head.antialiased ? 1 : 0;
  v3Raw[15] = 0;

  let writeOffset = 16;
  const streamCap = hasShStream ? 6 : 5;
  for (let i = 0; i < streamCap && i < decodedStreams.length; i++) {
    const s = decodedStreams[i];
    if (s.byteLength > 0) {
      v3Raw.set(s, writeOffset);
      writeOffset += s.byteLength;
    }
  }

  return gzipCompressBytes(v3Raw.subarray(0, writeOffset));
}

export async function parseSpzWithLocalDecoder(
  buf: ArrayBuffer,
  name: string,
): Promise<SplatMesh> {
  const bytes = new Uint8Array(buf);
  const head = readSpzHeader(bytes);
  let loadBuf = buf;

  if (head && head.version === 4) {
    loadBuf = await transcodeSpzV4ToV3Gzip(bytes, head);
  }

  const spzLoader = new SplatSPZLoader();
  return spzLoader.parseAsync(loadBuf, name);
}
