// The arithmetic behind the Showroom window's videos (ui/ShowroomPanel.js):
// the turntable's frame schedule, the output frame size, the bitrate, the
// codec strings and the choice of container/encoder from what the browser
// can do. Pure functions with no DOM or three.js, so node can test them
// (tools/unittest/showroom.test.mjs); render/VideoEncoderModule.js and
// render/ShowroomModule.js do the browser side.

/** Seconds per full turn: the speed slider's range and default. */
export const TURN_SECONDS_MIN = 2;
export const TURN_SECONDS_MAX = 60;
export const TURN_SECONDS_DEFAULT = 12;

export const FRAME_RATES = [24, 30, 60];
export const DEFAULT_FPS = 30;

/**
 * Output sizes. A preset fixes the SHORT edge (720p is 1280×720 at 16:9 and
 * 720×720 at 1:1, a portrait region becomes 720 wide), so any region shape
 * keeps the vertical resolution its name promises; 'screen' records the
 * region pixel for pixel as the view draws it, 'half' at half that in each
 * direction (a quarter of the pixels: a free recording samples the view
 * down to it, a 360° turn renders it so).
 * @type {{id: string, label: string, shortEdge: number | null, screenScale?: number}[]}
 */
export const RESOLUTIONS = [
  { id: 'screen', label: 'As on screen', shortEdge: null, screenScale: 1 },
  { id: 'half', label: '½ of screen', shortEdge: null, screenScale: 0.5 },
  { id: '480p', label: '480p', shortEdge: 480 },
  { id: '720p', label: '720p', shortEdge: 720 },
  { id: '1080p', label: '1080p', shortEdge: 1080 },
  { id: '4k', label: '4K', shortEdge: 2160 },
];
export const DEFAULT_RESOLUTION = '1080p';

// H.264 level 5.2 (the highest that browser encoders commonly accept) caps a
// frame at 36864 macroblocks — 4096×2304 — so a 16:9 4K frame fits with
// headroom and "As on screen" on a large display is scaled down to it.
export const MAX_FRAME_DIM = 4096;
export const MAX_FRAME_PIXELS = 4096 * 2304;

/** @param {number} s */
export function clampTurnSeconds(s) {
  const v = Number(s);
  if (!Number.isFinite(v)) return TURN_SECONDS_DEFAULT;
  return Math.min(TURN_SECONDS_MAX, Math.max(TURN_SECONDS_MIN, v));
}

/** @param {number | string} fps a FRAME_RATES entry (a select's value is a string) */
export function cleanFps(fps) {
  return FRAME_RATES.includes(Number(fps)) ? Number(fps) : DEFAULT_FPS;
}

/** Angular speed shown next to the speed slider. @param {number} secondsPerTurn */
export function degreesPerSecond(secondsPerTurn) {
  return 360 / clampTurnSeconds(secondsPerTurn);
}

/**
 * Frames in one recorded turn: the clip is exactly one revolution at the
 * chosen frame rate.
 * @param {number} fps @param {number} secondsPerTurn
 */
export function turnFrameCount(fps, secondsPerTurn) {
  return Math.max(2, Math.round(fps * clampTurnSeconds(secondsPerTurn)));
}

/**
 * The turn angle of frame `i` of an `n`-frame clip, in degrees: i·360/n.
 * Frame n would be 360° — the same picture as frame 0 — so it is never
 * rendered, and a player looping the clip ("Loop until stopped" in
 * PowerPoint/Keynote) steps from the last frame into the first by exactly one
 * frame's angle: no stutter at the seam.
 * @param {number} i @param {number} n @param {1|-1} [sign] +1 counter-clockwise, -1 clockwise
 */
export function turntableAngle(i, n, sign = 1) {
  return (sign < 0 ? -1 : 1) * (i * 360) / n;
}

/** @param {number} n @param {1|-1} [sign] */
export function turntableAngles(n, sign = 1) {
  return Array.from({ length: n }, (_, i) => turntableAngle(i, n, sign));
}

/**
 * The live preview's angle after `elapsedMs`: time-based (not per animation
 * frame), so it turns at the recorded speed whatever the display refresh
 * rate, and wraps every turn.
 * @param {number} elapsedMs @param {number} secondsPerTurn @param {1|-1} [sign]
 */
export function previewAngle(elapsedMs, secondsPerTurn, sign = 1) {
  const turns = Math.max(0, elapsedMs) / (clampTurnSeconds(secondsPerTurn) * 1000);
  return (sign < 0 ? -1 : 1) * (turns - Math.floor(turns)) * 360;
}

/** Largest even integer <= n (at least 2): 4:2:0 video (H.264, VP9) needs
 *  even frame dimensions. @param {number} n */
export function evenFloor(n) {
  return Math.max(2, 2 * Math.floor(Number(n) / 2));
}

/**
 * The output frame size for a recording.
 * @param {{resolution: string, aspect: number, screenWidth?: number, screenHeight?: number,
 *   maxDim?: number, maxPixels?: number}} opts
 *   aspect: width/height of what is recorded (the region, or the whole view);
 *   screenWidth/screenHeight: its size in device pixels (for 'screen' and
 *   'half');
 *   maxDim/maxPixels: the caller's limits (GPU, encoder) on top of
 *   MAX_FRAME_DIM / MAX_FRAME_PIXELS.
 * @returns {{width: number, height: number}} even, within the limits, at the
 *   requested aspect (to within the even rounding)
 */
export function videoFrameSize({ resolution, aspect, screenWidth = 0, screenHeight = 0,
  maxDim = MAX_FRAME_DIM, maxPixels = MAX_FRAME_PIXELS }) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const preset = RESOLUTIONS.find((r) => r.id === resolution) || RESOLUTIONS.find((r) => r.id === DEFAULT_RESOLUTION);
  let w;
  let h;
  if (preset.shortEdge == null) {
    const sw = screenWidth > 0 ? screenWidth : 1280;
    const sh = screenHeight > 0 ? screenHeight : Math.round(sw / a);
    const scale = preset.screenScale ?? 1;
    w = sw * scale;
    h = sh * scale;
  } else if (a >= 1) {
    h = preset.shortEdge;
    w = h * a;
  } else {
    w = preset.shortEdge;
    h = w / a;
  }
  const dimCap = Math.min(MAX_FRAME_DIM, maxDim > 0 ? maxDim : MAX_FRAME_DIM);
  const pixCap = Math.min(MAX_FRAME_PIXELS, maxPixels > 0 ? maxPixels : MAX_FRAME_PIXELS);
  const k = Math.min(1, dimCap / w, dimCap / h, Math.sqrt(pixCap / (w * h)));
  return {
    width: evenFloor(Math.max(16, w * k)),
    height: evenFloor(Math.max(16, h * k)),
  };
}

/**
 * The Detail setting of a 360° recording: Normal renders each frame at the
 * video's size; Fine at twice its width and height, scaled down to it before
 * encoding (ShowroomModule.js recordTurntable) — four rendered pixels per
 * video pixel, so thin bonds and cell edges come out smooth and a tracer's
 * grain averages out, as in a PNG export at twice the size viewed at screen
 * size. About 4× the render time; the video's size, bitrate and file stay
 * those of Size and Quality.
 * @type {{id: string, label: string}[]}
 */
export const DETAILS = [
  { id: 'normal', label: 'Normal' },
  { id: 'fine', label: 'Fine (2×)' },
];
export const DEFAULT_DETAIL = 'normal';
/** Fine's render scale where nothing limits it. */
export const FINE_SCALE = 2;
/** Below this, a capped Fine is not worth its render time: Normal instead. */
export const MIN_FINE_SCALE = 1.25;
/** The largest frame Fine renders, in pixels: a 2D canvas every browser
 *  allocates (iOS Safari's area limit is 4096×4096). */
export const MAX_DETAIL_PIXELS = 4096 * 4096;

/**
 * The size a 360° frame is rendered at before it is scaled to the video's
 * width×height. Normal: the video's own. Fine: FINE_SCALE× in each direction,
 * unless that would exceed `maxScale` (what the caller can render in one pass:
 * the GPU's size limit and the Allocated GPU memory) or `maxPixels` — then the
 * largest scale that fits, in steps of 0.1, and none at all (Normal) below
 * MIN_FINE_SCALE.
 * @param {{width: number, height: number, detail?: string, maxScale?: number, maxPixels?: number}} opts
 * @returns {{width: number, height: number, scale: number, capped: boolean, limit: 'gpu'|'pixels'|null}}
 *   scale 1: rendered at the video's size; capped: Fine asked for, less than
 *   FINE_SCALE given (scale 1: not available at this size); limit: what
 *   capped it — maxScale ('gpu') or maxPixels ('pixels')
 */
export function detailRenderSize({ width, height, detail = DEFAULT_DETAIL, maxScale = Infinity,
  maxPixels = MAX_DETAIL_PIXELS }) {
  if (detail !== 'fine') return { width, height, scale: 1, capped: false, limit: null };
  const gpu = maxScale > 0 ? maxScale : 0;
  const pixels = Math.sqrt(Math.max(0, maxPixels) / Math.max(1, width * height));
  const fit = Math.min(gpu, pixels);
  if (fit >= FINE_SCALE) {
    return { width: width * FINE_SCALE, height: height * FINE_SCALE, scale: FINE_SCALE, capped: false, limit: null };
  }
  const limit = gpu <= pixels ? 'gpu' : 'pixels';
  // A 1 % margin for the renderer's own rounding up, then down to a tenth.
  const scale = Math.floor(fit * 0.99 * 10 + 1e-9) / 10;
  if (scale < MIN_FINE_SCALE) return { width, height, scale: 1, capped: true, limit };
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale, capped: true, limit };
}

/**
 * Halve an RGBA image in each direction, every output pixel the rounded mean
 * of the 2×2 block it covers: the exact filter for Fine detail's 2× (a canvas
 * drawImage gives the same in Chromium, but not by specification).
 * @param {Uint8ClampedArray | Uint8Array} src sw×sh RGBA
 * @param {number} sw even @param {number} sh even
 * @param {Uint8ClampedArray} [dst] (sw/2)×(sh/2) RGBA to fill (reused across frames)
 * @returns {Uint8ClampedArray} dst
 */
export function boxDownsample2x(src, sw, sh, dst = new Uint8ClampedArray((sw >> 1) * (sh >> 1) * 4)) {
  const dw = sw >> 1;
  const dh = sh >> 1;
  const row = sw * 4;
  let o = 0;
  for (let y = 0; y < dh; y++) {
    let a = 2 * y * row;
    for (let x = 0; x < dw; x++, a += 8) {
      const b = a + row;
      dst[o++] = (src[a] + src[a + 4] + src[b] + src[b + 4] + 2) >> 2;
      dst[o++] = (src[a + 1] + src[a + 5] + src[b + 1] + src[b + 5] + 2) >> 2;
      dst[o++] = (src[a + 2] + src[a + 6] + src[b + 2] + src[b + 6] + 2) >> 2;
      dst[o++] = (src[a + 3] + src[a + 7] + src[b + 3] + src[b + 7] + 2) >> 2;
    }
  }
  return dst;
}

/**
 * The Quality setting: a factor on the target bitrate (pickBitrate).
 * Balanced is the rate the line art needs to stay sharp while the whole
 * picture moves; Small file takes 40 % of it (thin lines soften and fine
 * detail smears a little while things move — fine for slides, mail, a
 * mostly still view); High doubles it, for a frame that is all motion or a
 * clip to edit further.
 * @type {{id: string, label: string, factor: number}[]}
 */
export const QUALITIES = [
  { id: 'small', label: 'Small file', factor: 0.4 },
  { id: 'balanced', label: 'Balanced', factor: 1 },
  { id: 'high', label: 'High', factor: 2 },
];
export const DEFAULT_QUALITY = 'balanced';

/** The bitrate factor of a QUALITIES id (Balanced's for anything else). @param {string} [quality] */
export function qualityFactor(quality) {
  return (QUALITIES.find((q) => q.id === quality) || QUALITIES.find((q) => q.id === DEFAULT_QUALITY)).factor;
}

/**
 * Target bitrate (bits/s). Structures are line art: thin bonds and cell
 * edges on a flat background, the whole picture moving every frame of a
 * turntable — what generic "web video" rates smear. 1080p30 H.264 gets
 * 12 Mbit/s at Balanced quality (about 1.5× the common streaming
 * recommendation), scaled sub-linearly with pixels (bigger frames compress
 * better per pixel) and with frame rate (at 60 fps consecutive frames differ
 * less); VP9 needs about 30 % less for the same quality, VP8 a bit more.
 * The quality factor scales the rate and its floor (1 Mbit/s at Balanced,
 * for tiny frames); the ceiling is the encoder's.
 * @param {{width: number, height: number, fps: number, codec?: string | null, quality?: string}} opts
 */
export function pickBitrate({ width, height, fps, codec = 'avc', quality = DEFAULT_QUALITY }) {
  const pixels = Math.max(1, width * height) / (1920 * 1080);
  const codecFactor = codec === 'vp9' ? 0.7 : codec === 'vp8' ? 1.2 : 1;
  const q = qualityFactor(quality);
  const bps = 12e6 * pixels ** 0.9 * (Math.max(1, fps) / 30) ** 0.7 * codecFactor * q;
  return Math.round(Math.min(80e6, Math.max(1e6 * q, bps)));
}

// H.264 levels: [level_idc, max macroblocks per frame, max macroblocks per
// second, max bitrate (kbit/s, Main profile; High allows 1.25×)].
const AVC_LEVELS = [
  [30, 1620, 40500, 10000],
  [31, 3600, 108000, 14000],
  [32, 5120, 216000, 20000],
  [40, 8192, 245760, 20000],
  [41, 8192, 245760, 50000],
  [42, 8704, 522240, 50000],
  [50, 22080, 589824, 135000],
  [51, 36864, 983040, 240000],
  [52, 36864, 2073600, 240000],
];

/** The smallest H.264 level_idc that holds this frame size, rate and bitrate.
 *  An encoder refuses a config whose level is too low for it (Chromium does:
 *  1080p at level 3.0 is "unsupported"), so the codec string has to carry a
 *  sufficient level. @param {number} width @param {number} height @param {number} fps @param {number} [bitrate] */
export function avcLevel(width, height, fps, bitrate = 0) {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const kbps = bitrate / 1000;
  for (const [level, maxFs, maxMbps, maxBr] of AVC_LEVELS) {
    if (mbs <= maxFs && mbs * fps <= maxMbps && kbps <= maxBr) return level;
  }
  return 52;
}

/** H.264 codec strings to try, best first: High, Main, Constrained Baseline
 *  (hardware encoders without High profile still take the latter two).
 *  @param {number} width @param {number} height @param {number} fps @param {number} [bitrate] */
export function avcCodecCandidates(width, height, fps, bitrate = 0) {
  const lv = avcLevel(width, height, fps, bitrate).toString(16).toUpperCase().padStart(2, '0');
  return [`avc1.6400${lv}`, `avc1.4D40${lv}`, `avc1.42E0${lv}`];
}

// VP9 levels: [level, max luma samples per second, max luma picture size].
const VP9_LEVELS = [
  [10, 829440, 36864], [11, 2764800, 73728], [20, 4608000, 122880], [21, 9216000, 245760],
  [30, 20736000, 552960], [31, 36864000, 983040], [40, 83558400, 2228224],
  [41, 160432128, 2228224], [50, 311951360, 8912896], [51, 588251136, 8912896],
  [52, 1176502272, 8912896], [60, 1176502272, 35651584],
];

/** VP9 profile 0, 8-bit, at the smallest level that holds the stream.
 *  @param {number} width @param {number} height @param {number} fps */
export function vp9CodecString(width, height, fps) {
  const pic = width * height;
  const level = (VP9_LEVELS.find(([, rate, size]) => pic <= size && pic * fps <= rate) || [61])[0];
  return `vp09.00.${String(level).padStart(2, '0')}.08`;
}

/** MediaRecorder types in order of preference (MP4 first: Safari records it,
 *  and recent Chromium can too). */
export const MEDIA_RECORDER_TYPES = [
  'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
];

/**
 * How a recording is encoded: WebCodecs into a muxer (exact frame timing, any
 * speed), or MediaRecorder on a canvas stream (real-time only, the fallback).
 * @typedef {object} VideoFormatPlan
 * @property {'webcodecs'|'mediarecorder'} method
 * @property {'mp4'|'webm'} container
 * @property {'avc'|'vp9'|'vp8'|null} codec null: whatever MediaRecorder picks for mimeType
 * @property {string|null} codecString the WebCodecs codec string
 * @property {string} mimeType
 * @property {string} extension 'mp4' | 'webm'
 * @property {string} label for the window, e.g. "MP4 (H.264)"
 */

/**
 * Pick the format from what the browser supports. Preference: MP4/H.264 (it
 * plays in PowerPoint, Keynote, QuickTime and every browser), then WebM
 * (VP9, then VP8) when H.264 cannot be encoded, then MediaRecorder when
 * WebCodecs is missing altogether.
 * @param {{webCodecs: boolean, avc?: string | null, vp9?: string | null,
 *   vp8?: string | null, recorderTypes?: string[]}} caps
 *   avc/vp9/vp8: a codec string the encoder accepted, or null;
 *   recorderTypes: the MEDIA_RECORDER_TYPES MediaRecorder supports
 * @returns {VideoFormatPlan | null} null when nothing can record video
 */
export function chooseVideoFormat(caps) {
  if (caps.webCodecs) {
    if (caps.avc) {
      return { method: 'webcodecs', container: 'mp4', codec: 'avc', codecString: caps.avc,
        mimeType: 'video/mp4', extension: 'mp4', label: 'MP4 (H.264)' };
    }
    if (caps.vp9) {
      return { method: 'webcodecs', container: 'webm', codec: 'vp9', codecString: caps.vp9,
        mimeType: 'video/webm', extension: 'webm', label: 'WebM (VP9)' };
    }
    if (caps.vp8) {
      return { method: 'webcodecs', container: 'webm', codec: 'vp8', codecString: caps.vp8,
        mimeType: 'video/webm', extension: 'webm', label: 'WebM (VP8)' };
    }
  }
  const type = MEDIA_RECORDER_TYPES.find((t) => (caps.recorderTypes || []).includes(t));
  if (!type) return null;
  const mp4 = type.startsWith('video/mp4');
  return { method: 'mediarecorder', container: mp4 ? 'mp4' : 'webm', codec: null, codecString: null,
    mimeType: type, extension: mp4 ? 'mp4' : 'webm',
    label: `${mp4 ? 'MP4' : 'WebM'} (recorded in real time)` };
}

/**
 * The part of a canvas a crop covers, in its own pixels, clamped inside it.
 * @param {{x0: number, y0: number, x1: number, y1: number}} crop fractions of the view
 * @param {number} canvasWidth @param {number} canvasHeight
 */
export function cropToCanvasRect(crop, canvasWidth, canvasHeight) {
  const x0 = Math.min(Math.max(crop.x0, 0), 1);
  const y0 = Math.min(Math.max(crop.y0, 0), 1);
  const x1 = Math.min(Math.max(crop.x1, x0), 1);
  const y1 = Math.min(Math.max(crop.y1, y0), 1);
  const sx = Math.round(x0 * canvasWidth);
  const sy = Math.round(y0 * canvasHeight);
  return {
    sx, sy,
    sw: Math.max(1, Math.round(x1 * canvasWidth) - sx),
    sh: Math.max(1, Math.round(y1 * canvasHeight) - sy),
  };
}

// A recording is assembled in memory until it is saved, so a free recording
// stops itself at this much encoded video, or this long, whichever comes
// first. The cap counts encoded bytes, but the peak is 2–3 times that: with
// the MP4 index written in front (fastStart 'in-memory') the muxer keeps
// every chunk until it finalizes, then writes them into a growing
// ArrayBuffer, and the Blob that is downloaded is one more copy.
export const MAX_RECORDING_BYTES = 250e6;
export const MAX_RECORDING_SECONDS = 30 * 60;

/** Seconds a free recording may run at `bitrate` before MAX_RECORDING_BYTES
 *  is reached — at the target rate; a view that is mostly still encodes far
 *  smaller, so the real limit is usually later. @param {number} bitrate bits/s */
export function recordingLimitSeconds(bitrate) {
  return Math.min(MAX_RECORDING_SECONDS, (MAX_RECORDING_BYTES * 8) / Math.max(1, bitrate));
}

/** File size estimate at the target bitrate. @param {number} bitrate bits/s @param {number} seconds */
export function estimateBytes(bitrate, seconds) {
  return (Math.max(0, bitrate) * Math.max(0, seconds)) / 8;
}

/** "m:ss" for the recording indicator. @param {number} ms */
export function formatElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** File name for a recording: the structure's name, a suffix naming the
 *  mode, the container's extension. Characters no file system accepts are
 *  replaced. @param {string} baseName @param {string} suffix @param {string} extension */
export function videoFileName(baseName, suffix, extension) {
  const base = String(baseName || 'structure').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'structure';
  return `${base}_${suffix}.${extension}`;
}
