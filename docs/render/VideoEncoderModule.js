// Video encoding for the Showroom window (ui/ShowroomPanel.js), kept
// independent of what is being filmed: a sink takes canvases one frame at a
// time and hands back a finished file. recordFrames() is the offline driver
// (render frame i, encode it, next) — the 360° turntable uses it, and so
// could a trajectory video later; the free recording feeds a real-time sink
// itself.
//
// Preferred path: WebCodecs VideoEncoder, its chunks packed into a file by
// Mediabunny (external/mediabunny: only its MP4 and WebM writing, loaded when
// a recording starts) — H.264 in MP4 or, where the browser cannot encode
// H.264, VP9/VP8 in WebM. Timestamps are set per frame, so an offline render
// may take as long as it needs and the file still plays at the chosen frame
// rate; only encoded chunks are kept in memory, never raw frames.
// Fallback when WebCodecs is missing (old browsers, or a page that is not a
// secure context): MediaRecorder on a canvas stream, fed frame by frame and
// paused between frames, so an offline render is still timed right (to the
// accuracy of the browser's timers).

import { chooseVideoFormat, pickBitrate, avcCodecCandidates, vp9CodecString, MEDIA_RECORDER_TYPES } from './videoPlan.js';

/** @typedef {import('./videoPlan.js').VideoFormatPlan} VideoFormatPlan */

/**
 * @typedef {object} VideoSink
 * @property {VideoFormatPlan} format
 * @property {number} bitrate bits/s
 * @property {(source: CanvasImageSource, index: number) => Promise<boolean>} addFrame
 *   encode `source` (exactly width×height) as frame `index`, shown from
 *   index/fps seconds until the next frame added. Offline sinks wait while
 *   the encoder catches up; real-time sinks never wait and return false when
 *   the frame was dropped because the encoder is behind (the previous frame
 *   then simply stays on screen longer).
 * @property {(opts?: {salvage?: boolean}) => Promise<Blob>} finish flush and
 *   package the file. salvage: an earlier encoder failure does not stop it —
 *   the frames encoded before it are packaged (throws only when there are
 *   none, or the container cannot be finished). The encoder is closed
 *   whatever happens.
 * @property {() => void} cancel drop everything
 * @property {() => {bytes: number, dropped: number}} stats encoded bytes so
 *   far, and frames a real-time sink dropped because the encoder was behind
 */

/** WebCodecs is there and usable (it is only exposed in secure contexts). */
function hasWebCodecs() {
  return typeof window !== 'undefined' && typeof window.VideoEncoder === 'function'
    && typeof window.VideoFrame === 'function';
}

/** @param {{codec: string, width: number, height: number, bitrate: number, fps: number, realtime: boolean}} o */
function encoderConfig({ codec, width, height, bitrate, fps, realtime }) {
  /** @type {VideoEncoderConfig} */
  const config = {
    codec, width, height, bitrate, framerate: fps,
    bitrateMode: 'variable',
    // 'quality' lets an offline encoder take its time; a live recording must
    // keep up with the clock instead.
    latencyMode: realtime ? 'realtime' : 'quality',
  };
  // 'avc' = length-prefixed NAL units plus an avcC description, which is what
  // an MP4 track stores (the default 'annexb' is for raw streams).
  if (codec.startsWith('avc1')) config.avc = { format: 'avc' };
  return config;
}

/** The first codec string the encoder accepts at this size and rate, or null. */
async function firstSupported(codecs, { width, height, bitrate, fps, realtime }) {
  for (const codec of codecs) {
    try {
      const res = await VideoEncoder.isConfigSupported(encoderConfig({ codec, width, height, bitrate, fps, realtime }));
      if (res.supported) return codec;
    } catch { /* malformed for this browser: try the next */ }
  }
  return null;
}

/**
 * What this browser will record a width×height clip at `fps` as. Asked fresh
 * each time (a handful of isConfigSupported calls): support depends on the
 * size (H.264 levels, hardware encoder limits) and the bitrate.
 * @param {{width: number, height: number, fps: number, realtime?: boolean, quality?: string}} opts
 *   quality: a videoPlan.js QUALITIES id (the bitrate, pickBitrate)
 * @returns {Promise<VideoFormatPlan | null>}
 */
export async function probeVideoFormat({ width, height, fps, realtime = false, quality }) {
  const caps = { webCodecs: hasWebCodecs(), avc: null, vp9: null, vp8: null, recorderTypes: [] };
  if (caps.webCodecs) {
    const opts = (codec) => ({ width, height, fps, realtime, bitrate: pickBitrate({ width, height, fps, codec, quality }) });
    caps.avc = await firstSupported(avcCodecCandidates(width, height, fps, pickBitrate({ width, height, fps, codec: 'avc', quality })), opts('avc'));
    if (!caps.avc) caps.vp9 = await firstSupported([vp9CodecString(width, height, fps)], opts('vp9'));
    if (!caps.avc && !caps.vp9) caps.vp8 = await firstSupported(['vp8'], opts('vp8'));
  }
  if (typeof window !== 'undefined' && typeof window.MediaRecorder === 'function') {
    caps.recorderTypes = MEDIA_RECORDER_TYPES.filter((t) => {
      try { return MediaRecorder.isTypeSupported(t); } catch { return false; }
    });
  }
  return chooseVideoFormat(caps);
}

function abortError() {
  const err = new Error('Recording cancelled.');
  err.name = 'AbortError';
  return err;
}

/**
 * Open a sink for one clip.
 * @param {{format: VideoFormatPlan, width: number, height: number, fps: number, realtime?: boolean,
 *   quality?: string}} opts
 *   realtime: frames arrive on the wall clock (free recording) rather than
 *   as fast as they can be rendered (turntable); quality: a videoPlan.js
 *   QUALITIES id (the bitrate, pickBitrate).
 * @returns {Promise<VideoSink>}
 */
export async function createVideoSink({ format, width, height, fps, realtime = false, quality }) {
  if (width % 2 || height % 2) throw new Error(`Video frames must have even dimensions (got ${width}×${height}).`);
  const bitrate = pickBitrate({ width, height, fps, codec: format.codec, quality });
  return format.method === 'webcodecs'
    ? createWebCodecsSink({ format, width, height, fps, realtime, bitrate })
    : createRecorderSink({ format, width, height, fps, realtime, bitrate });
}

async function createWebCodecsSink({ format, width, height, fps, realtime, bitrate }) {
  const mb = await import('../external/mediabunny/mediabunny.js');
  const target = new mb.BufferTarget();
  const output = new mb.Output({
    target,
    // MP4 with in-memory fast start: the index (moov) goes in front of the
    // media, the layout QuickTime, PowerPoint and progressive playback expect.
    format: format.container === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
  });
  // Our own VideoEncoder (below) makes the packets; the muxer only stores
  // them. frameRate: timestamps snap to the frame grid.
  const track = new mb.EncodedVideoPacketSource(/** @type {'avc' | 'vp9' | 'vp8'} */ (format.codec));
  output.addVideoTrack(track, { frameRate: fps });
  await output.start();
  const dropOutput = () => {
    if (output.state !== 'finalized' && output.state !== 'canceled') output.cancel().catch(() => {});
  };

  /** @type {Error | null} */
  let failure = null;
  let bytes = 0;
  let dropped = 0;
  let muxed = 0; // packets the muxer took: what a salvaged file holds
  // The muxer takes a packet asynchronously: they are handed over one at a
  // time, in the order the encoder made them; finish() waits for the last.
  let muxing = Promise.resolve();
  let muxFailed = false;
  /** @type {number | null} µs */
  let firstTimestamp = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      bytes += chunk.byteLength;
      // The file starts at its first frame, whatever the encoder stamps on it
      // (Firefox's H.264 encoder can shift every chunk by a frame: Mozilla
      // bug 2082890).
      firstTimestamp ??= chunk.timestamp;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const packet = new mb.EncodedPacket(data, chunk.type, (chunk.timestamp - firstTimestamp) / 1e6, (chunk.duration ?? 0) / 1e6);
      muxing = muxing.then(async () => {
        if (muxFailed) return;
        try {
          await track.add(packet, meta);
          muxed++;
        } catch (e) {
          muxFailed = true;
          failure ??= /** @type {Error} */ (e);
        }
      });
    },
    error: (e) => { failure ??= e; },
  });
  encoder.configure(encoderConfig({ codec: format.codecString, width, height, bitrate, fps, realtime }));

  const frameUs = 1e6 / fps;
  // A keyframe every two seconds: seeking (and a player's loop restart) never
  // has far to decode from, at little cost for a mostly static background.
  const keyEvery = Math.max(1, Math.round(fps * 2));
  // Frames the encoder may hold before a caller waits (offline) or a frame is
  // dropped (real time): each queued VideoFrame is a full raw image.
  const MAX_QUEUE = realtime ? 6 : 3;
  let lastIndex = -1;
  let closed = false;

  const throwIfFailed = () => {
    if (failure) throw new Error(`Video encoding failed: ${failure.message || failure}`, { cause: failure });
  };
  const closeEncoder = () => {
    if (closed) return;
    closed = true;
    try { encoder.close(); } catch { /* already closed (an encoder error closes it) */ }
  };

  async function waitForQueue() {
    while (encoder.encodeQueueSize > MAX_QUEUE && !failure && !closed) {
      await new Promise((resolve) => setTimeout(resolve, 4));
    }
  }

  return {
    format, bitrate,
    async addFrame(source, index) {
      throwIfFailed();
      if (closed) throw abortError();
      if (index <= lastIndex) return false;
      if (realtime) {
        if (encoder.encodeQueueSize > MAX_QUEUE) { dropped++; return false; }
      } else {
        await waitForQueue();
        throwIfFailed();
      }
      const frame = new VideoFrame(/** @type {CanvasImageSource} */ (source), {
        timestamp: Math.round(index * frameUs),
        duration: Math.round(frameUs),
        // The canvases are opaque; an alpha plane would only cost encoder time.
        alpha: 'discard',
      });
      try {
        // The first frame of each two-second slot is a keyframe, also when a
        // real-time drop skipped the slot's exact first index.
        const key = lastIndex < 0 || Math.floor(index / keyEvery) !== Math.floor(lastIndex / keyEvery);
        encoder.encode(frame, { keyFrame: key });
      } catch (e) {
        failure ??= /** @type {Error} */ (e);
        throwIfFailed();
      } finally {
        frame.close();
      }
      lastIndex = index;
      return true;
    },
    async finish({ salvage = false } = {}) {
      try {
        if (!salvage) throwIfFailed();
        if (lastIndex < 0) throw new Error('Nothing was recorded.');
        // A failed encoder is closed and cannot flush; what it handed over
        // before is on its way to the muxer already.
        if (encoder.state === 'configured') {
          try { await encoder.flush(); } catch (e) { failure ??= e; }
        }
        closeEncoder(); // no packet may reach the muxer once it is finalized
        await muxing;
        if (!salvage) throwIfFailed();
        if (muxed === 0) throw new Error('No frame was encoded.', failure ? { cause: failure } : undefined);
        await output.finalize();
        return new Blob([/** @type {ArrayBuffer} */ (target.buffer)], { type: format.mimeType });
      } finally {
        closeEncoder();
        dropOutput(); // a file that could not be finished
      }
    },
    cancel: () => {
      closeEncoder();
      dropOutput();
    },
    stats: () => ({ bytes, dropped }),
  };
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createRecorderSink({ format, width, height, fps, realtime, bitrate }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
  // captureStream(0): a frame enters the stream only on requestFrame(), so
  // the stream carries exactly the frames handed in.
  const stream = canvas.captureStream(0);
  const track = /** @type {CanvasCaptureMediaStreamTrack} */ (stream.getVideoTracks()[0]);
  // Chromium and Safari put requestFrame() on the track; Firefox has it on
  // the stream (CanvasCaptureMediaStream) instead.
  const anyStream = /** @type {any} */ (stream);
  const requestFrame = typeof track?.requestFrame === 'function' ? () => track.requestFrame()
    : typeof anyStream.requestFrame === 'function' ? () => anyStream.requestFrame()
      : () => { throw new Error('This browser cannot feed frames to its video recorder.'); };
  const recorder = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: bitrate });
  /** @type {Blob[]} */
  const chunks = [];
  let bytes = 0;
  /** @type {Error | null} */
  let failure = null;
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) { chunks.push(e.data); bytes += e.data.size; }
  };
  recorder.onerror = (e) => {
    failure ??= /** @type {any} */ (e).error || new Error('the video recorder stopped');
  };
  const throwIfFailed = () => {
    if (failure) throw new Error(`Video encoding failed: ${failure.message || failure}`, { cause: failure });
  };
  // A timeslice hands data over as it is produced instead of holding the
  // whole recording inside the recorder until stop().
  recorder.start(1000);
  // Offline: the recorder runs only while a frame is on show (resume, hold it
  // one frame interval, pause), so render time between frames never reaches
  // the file.
  if (!realtime) recorder.pause();
  const frameMs = 1000 / fps;
  let lastIndex = -1;
  let closed = false;
  const cancel = () => {
    if (closed) return;
    closed = true;
    try { recorder.stop(); } catch { /* already stopped */ }
    track.stop();
  };

  return {
    format, bitrate,
    async addFrame(source, index) {
      throwIfFailed();
      if (closed) throw abortError();
      if (index <= lastIndex) return false;
      try {
        ctx.drawImage(source, 0, 0, width, height);
        if (realtime) {
          requestFrame();
        } else {
          recorder.resume();
          requestFrame();
          await sleep(frameMs * Math.max(1, index - lastIndex));
          recorder.pause();
        }
      } catch (e) {
        failure ??= /** @type {Error} */ (e);
        throwIfFailed();
      }
      lastIndex = index;
      return true;
    },
    async finish({ salvage = false } = {}) {
      if ((failure && !salvage) || lastIndex < 0) {
        cancel();
        throwIfFailed();
        throw new Error('Nothing was recorded.');
      }
      closed = true;
      try {
        // A recorder that hit an error has stopped by itself (and handed its
        // data over already).
        if (recorder.state !== 'inactive') {
          const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
          if (recorder.state === 'paused') recorder.resume();
          recorder.stop();
          await stopped;
        }
      } finally {
        track.stop();
      }
      if (!salvage) throwIfFailed();
      if (bytes === 0) throw new Error('No frame was encoded.', failure ? { cause: failure } : undefined);
      return new Blob(chunks, { type: format.mimeType.split(';')[0] });
    },
    cancel,
    stats: () => ({ bytes, dropped: 0 }),
  };
}

/**
 * Record a clip offline: frame i is rendered by `renderFrame(i)` and encoded
 * as soon as it is ready, for i = 0 … frameCount-1. Generic on purpose — it
 * knows nothing about cameras or structures.
 * @param {{frameCount: number, fps: number, width: number, height: number,
 *   renderFrame: (index: number) => Promise<CanvasImageSource>,
 *   onProgress?: (done: number, total: number) => void,
 *   signal?: AbortSignal, format?: VideoFormatPlan | null, quality?: string}} opts
 *   renderFrame must return a width×height image; format defaults to
 *   probeVideoFormat's choice; quality: a videoPlan.js QUALITIES id.
 * @returns {Promise<{blob: Blob, format: VideoFormatPlan}>}
 */
export async function recordFrames({ frameCount, fps, width, height, renderFrame, onProgress, signal, format = null, quality }) {
  const plan = format ?? await probeVideoFormat({ width, height, fps, quality });
  if (!plan) throw new Error('This browser cannot record video.');
  const sink = await createVideoSink({ format: plan, width, height, fps, quality });
  try {
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) throw abortError();
      const image = await renderFrame(i);
      if (signal?.aborted) throw abortError();
      await sink.addFrame(image, i);
      onProgress?.(i + 1, frameCount);
    }
    return { blob: await sink.finish(), format: plan };
  } catch (e) {
    sink.cancel();
    throw e;
  }
}
