// render/videoPlan.js: the Showroom window's video arithmetic — turntable
// frame schedule and seamless loop, frame sizes (presets, the view's own
// pixels or half of them), the Detail setting's render size (2×, capped to
// what renders in one pass) and its 2×2 box downsample, bitrate and its
// quality setting, codec levels and the format choice from what the browser
// can do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  turnFrameCount, turntableAngle, turntableAngles, previewAngle, degreesPerSecond, clampTurnSeconds,
  cleanFps, evenFloor, videoFrameSize, pickBitrate, qualityFactor, avcLevel, avcCodecCandidates, vp9CodecString,
  chooseVideoFormat, cropToCanvasRect, formatElapsed, videoFileName, recordingLimitSeconds, estimateBytes,
  TURN_SECONDS_MIN, TURN_SECONDS_MAX, TURN_SECONDS_DEFAULT, MAX_FRAME_DIM, MAX_FRAME_PIXELS,
  RESOLUTIONS, DEFAULT_RESOLUTION, QUALITIES, DEFAULT_QUALITY,
  MAX_RECORDING_BYTES, MAX_RECORDING_SECONDS,
  DETAILS, DEFAULT_DETAIL, FINE_SCALE, MIN_FINE_SCALE, MAX_DETAIL_PIXELS, detailRenderSize, boxDownsample2x,
} from '../../docs/render/videoPlan.js';

test('one turn: N = fps × seconds frames at i·360/N, the 360° frame left out', () => {
  assert.equal(turnFrameCount(30, 12), 360);
  assert.equal(turnFrameCount(24, 2.5), 60);
  assert.equal(turnFrameCount(10, 1), TURN_SECONDS_MIN * 10, 'below the minimum speed: clamped to 2 s');
  const angles = turntableAngles(360);
  assert.equal(angles.length, 360);
  assert.equal(angles[0], 0);
  assert.equal(angles[90], 90);
  assert.ok(angles.every((a) => a >= 0 && a < 360), 'never reaches 360°');
  // Seamless loop: the step from the last frame back to the first equals
  // every other step.
  const n = 37;
  const step = 360 / n;
  const a = turntableAngles(n);
  for (let i = 1; i < n; i++) assert.ok(Math.abs(a[i] - a[i - 1] - step) < 1e-9);
  assert.ok(Math.abs((a[0] + 360) - a[n - 1] - step) < 1e-9, 'wrap step = frame step');
});

test('clockwise is the same schedule mirrored', () => {
  assert.equal(turntableAngle(5, 20, -1), -90);
  assert.deepEqual(turntableAngles(4, -1), [-0, -90, -180, -270]);
});

test('preview angle is time based and wraps every turn', () => {
  assert.equal(previewAngle(0, 12), 0);
  assert.equal(previewAngle(3000, 12), 90);
  assert.equal(previewAngle(12000, 12), 0);
  assert.ok(Math.abs(previewAngle(15000, 12) - 90) < 1e-9);
  assert.ok(Math.abs(previewAngle(3000, 12, -1) + 90) < 1e-9);
  assert.equal(degreesPerSecond(12), 30);
  assert.equal(degreesPerSecond(1), 360 / TURN_SECONDS_MIN, 'clamped');
});

test('speed and frame rate inputs are cleaned', () => {
  assert.equal(clampTurnSeconds('abc'), TURN_SECONDS_DEFAULT);
  assert.equal(clampTurnSeconds(1000), TURN_SECONDS_MAX);
  assert.equal(clampTurnSeconds(0.1), TURN_SECONDS_MIN);
  assert.equal(cleanFps('60'), 60);
  assert.equal(cleanFps(25), 30);
});

test('even dimensions (4:2:0 video needs them)', () => {
  assert.equal(evenFloor(1081), 1080);
  assert.equal(evenFloor(1080.9), 1080);
  assert.equal(evenFloor(1), 2);
  for (const [w, h] of [[1203.7, 677.1], [999, 333], [17, 17]]) {
    const s = videoFrameSize({ resolution: 'screen', aspect: w / h, screenWidth: w, screenHeight: h });
    assert.equal(s.width % 2, 0);
    assert.equal(s.height % 2, 0);
  }
});

test('presets fix the short edge at the area aspect', () => {
  assert.deepEqual(videoFrameSize({ resolution: '1080p', aspect: 16 / 9 }), { width: 1920, height: 1080 });
  assert.deepEqual(videoFrameSize({ resolution: '720p', aspect: 16 / 9 }), { width: 1280, height: 720 });
  assert.deepEqual(videoFrameSize({ resolution: '1080p', aspect: 1 }), { width: 1080, height: 1080 });
  assert.deepEqual(videoFrameSize({ resolution: '1080p', aspect: 4 / 3 }), { width: 1440, height: 1080 });
  assert.deepEqual(videoFrameSize({ resolution: '1080p', aspect: 9 / 16 }), { width: 1080, height: 1920 });
  assert.deepEqual(videoFrameSize({ resolution: '4k', aspect: 16 / 9 }), { width: 3840, height: 2160 });
  assert.deepEqual(videoFrameSize({ resolution: 'screen', aspect: 1.5, screenWidth: 1500, screenHeight: 1000 }),
    { width: 1500, height: 1000 });
});

test('smaller sizes: 480p and half of the view\'s own pixels, even', () => {
  assert.deepEqual(RESOLUTIONS.map((r) => r.id), ['screen', 'half', '480p', '720p', '1080p', '4k']);
  assert.equal(DEFAULT_RESOLUTION, '1080p');
  assert.deepEqual(videoFrameSize({ resolution: '480p', aspect: 16 / 9 }), { width: 852, height: 480 });
  assert.deepEqual(videoFrameSize({ resolution: '480p', aspect: 4 / 3 }), { width: 640, height: 480 });
  assert.deepEqual(videoFrameSize({ resolution: '480p', aspect: 9 / 16 }), { width: 480, height: 852 });
  assert.deepEqual(videoFrameSize({ resolution: 'half', aspect: 1.5, screenWidth: 1500, screenHeight: 1000 }),
    { width: 750, height: 500 });
  // Odd halves round down to even: a 979×900 view records at 488×450.
  assert.deepEqual(videoFrameSize({ resolution: 'half', aspect: 979 / 900, screenWidth: 979, screenHeight: 900 }),
    { width: 488, height: 450 });
  const full = videoFrameSize({ resolution: 'screen', aspect: 1.6, screenWidth: 2560, screenHeight: 1600 });
  const half = videoFrameSize({ resolution: 'half', aspect: 1.6, screenWidth: 2560, screenHeight: 1600 });
  assert.equal(half.width * half.height * 4, full.width * full.height, 'a quarter of the pixels');
  // Unknown view size: half of the 1280-wide fallback.
  assert.deepEqual(videoFrameSize({ resolution: 'half', aspect: 16 / 9 }), { width: 640, height: 360 });
});

test('limits: encoder level and GPU texture size clamp the frame, keeping its shape', () => {
  const wide = videoFrameSize({ resolution: '4k', aspect: 21 / 9 });
  assert.ok(wide.width <= MAX_FRAME_DIM && wide.width * wide.height <= MAX_FRAME_PIXELS);
  assert.ok(Math.abs(wide.width / wide.height - 21 / 9) < 0.01);
  const big = videoFrameSize({ resolution: 'screen', aspect: 16 / 10, screenWidth: 5120, screenHeight: 3200 });
  assert.ok(big.width <= MAX_FRAME_DIM && big.width * big.height <= MAX_FRAME_PIXELS, `${big.width}x${big.height}`);
  assert.ok(Math.abs(big.width / big.height - 1.6) < 0.01);
  const gpu = videoFrameSize({ resolution: '4k', aspect: 16 / 9, maxDim: 2048 });
  assert.deepEqual(gpu, { width: 2048, height: 1152 });
});

test('detail: Normal renders at the video size, Fine at 2× each way', () => {
  assert.deepEqual(DETAILS.map((d) => d.id), ['normal', 'fine']);
  assert.equal(DEFAULT_DETAIL, 'normal');
  assert.equal(FINE_SCALE, 2);
  assert.deepEqual(detailRenderSize({ width: 1920, height: 1080 }),
    { width: 1920, height: 1080, scale: 1, capped: false, limit: null }, 'Normal by default');
  assert.deepEqual(detailRenderSize({ width: 1920, height: 1080, detail: 'normal', maxScale: 0.5 }),
    { width: 1920, height: 1080, scale: 1, capped: false, limit: null }, 'Normal ignores the limits');
  assert.deepEqual(detailRenderSize({ width: 1920, height: 1080, detail: 'fine' }),
    { width: 3840, height: 2160, scale: 2, capped: false, limit: null });
  assert.deepEqual(detailRenderSize({ width: 488, height: 450, detail: 'fine', maxScale: 2 }),
    { width: 976, height: 900, scale: 2, capped: false, limit: null }, 'exactly 2× fits');
  assert.equal(detailRenderSize({ width: 1920, height: 1080, detail: 'nonsense' }).scale, 1, 'unknown: Normal');
});

test('detail: Fine is capped to what renders in one pass, and off below 1.25×', () => {
  // 4K: 2× is 7680×4320. A raster export renders 1.25× that, so an 8192 GPU
  // limit allows 8192 / 4800 = 1.71× in one pass.
  const gpu = detailRenderSize({ width: 3840, height: 2160, detail: 'fine', maxScale: 8192 / 4800, maxPixels: Infinity });
  assert.deepEqual(gpu, { width: 6144, height: 3456, scale: 1.6, capped: true, limit: 'gpu' }, 'down to a tenth, with margin');
  // The canvas area: 4096² pixels at most, 1.42× of 4K.
  assert.equal(MAX_DETAIL_PIXELS, 4096 * 4096);
  const px = detailRenderSize({ width: 3840, height: 2160, detail: 'fine' });
  assert.deepEqual([px.scale, px.capped, px.limit], [1.4, true, 'pixels']);
  assert.ok(px.width * px.height <= MAX_DETAIL_PIXELS, `${px.width}×${px.height}`);
  assert.deepEqual([px.width, px.height], [5376, 3024]);
  // Whichever limit is tighter wins.
  assert.equal(detailRenderSize({ width: 3840, height: 2160, detail: 'fine', maxScale: 1.3 }).limit, 'gpu');
  // 1080p fits both comfortably.
  assert.equal(detailRenderSize({ width: 1920, height: 1080, detail: 'fine', maxScale: 2.27 }).scale, 2);
  // Too little room for Fine to be worth it: Normal, flagged as capped.
  assert.equal(MIN_FINE_SCALE, 1.25);
  assert.deepEqual(detailRenderSize({ width: 1920, height: 1080, detail: 'fine', maxScale: 1.2 }),
    { width: 1920, height: 1080, scale: 1, capped: true, limit: 'gpu' });
  assert.equal(detailRenderSize({ width: 1920, height: 1080, detail: 'fine', maxScale: 1.3 }).scale, 1, '1.3 × 0.99 → 1.2: under 1.25');
  assert.equal(detailRenderSize({ width: 1920, height: 1080, detail: 'fine', maxScale: 1.42 }).scale, 1.4);
  // No scene to measure (maxScale 0): Normal.
  assert.equal(detailRenderSize({ width: 1920, height: 1080, detail: 'fine', maxScale: 0 }).scale, 1);
  // A capped scale never exceeds its limit, whatever the size.
  for (const [w, h, m] of [[1920, 1080, 1.999], [852, 480, 1.55], [1080, 1920, 1.71], [3840, 2160, 1.649]]) {
    const r = detailRenderSize({ width: w, height: h, detail: 'fine', maxScale: m, maxPixels: Infinity });
    assert.ok(r.scale <= m * 0.99 + 1e-9 && r.scale >= MIN_FINE_SCALE, `${w}×${h} @${m}: ${r.scale}`);
    assert.deepEqual([r.width, r.height], [Math.round(w * r.scale), Math.round(h * r.scale)]);
  }
});

test('2×2 box downsample: each output pixel the rounded mean of its block', () => {
  // A 4×2 RGBA image → 2×1.
  const src = Uint8ClampedArray.from([
    0, 10, 255, 255,   4, 20, 255, 255,     100, 0, 0, 255,   101, 0, 0, 255,
    8, 30, 255, 255,   12, 41, 255, 255,    102, 0, 0, 255,   103, 0, 0, 255,
  ]);
  assert.deepEqual([...boxDownsample2x(src, 4, 2)], [6, 25, 255, 255, 102, 0, 0, 255]);
  // Rounds half up ((1+1+2+2)/4 = 1.5 → 2), stays exact for flat colour.
  const half = Uint8ClampedArray.from([1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2]);
  assert.deepEqual([...boxDownsample2x(half, 2, 2)], [2, 2, 2, 2]);
  // A one-pixel line (a thin bond at 2×) keeps its ink: half intensity in
  // the one column it falls in. dst is filled in place.
  const w = 8;
  const h = 4;
  const line = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) line.set([200, 200, 200, 255], (y * w + 3) * 4);
  const dst = new Uint8ClampedArray((w / 2) * (h / 2) * 4);
  assert.equal(boxDownsample2x(line, w, h, dst), dst);
  const reds = [];
  for (let i = 0; i < dst.length; i += 4) reds.push(dst[i]);
  assert.deepEqual(reds, [0, 100, 0, 0, 0, 100, 0, 0]);
});

test('bitrate: ~12 Mbit/s at 1080p30 H.264, scaling with pixels and rate, bounded', () => {
  const hd = pickBitrate({ width: 1920, height: 1080, fps: 30, codec: 'avc' });
  assert.equal(hd, 12e6);
  const hd60 = pickBitrate({ width: 1920, height: 1080, fps: 60, codec: 'avc' });
  assert.ok(hd60 > hd && hd60 < 2 * hd, 'more for 60 fps, but sub-linear');
  const uhd = pickBitrate({ width: 3840, height: 2160, fps: 30, codec: 'avc' });
  assert.ok(uhd > 3 * hd && uhd < 4 * hd, `4K ${uhd}`);
  assert.ok(pickBitrate({ width: 1920, height: 1080, fps: 30, codec: 'vp9' }) < hd, 'VP9 needs less');
  assert.equal(pickBitrate({ width: 64, height: 64, fps: 10 }), 1e6, 'floor');
  assert.ok(pickBitrate({ width: 4096, height: 2304, fps: 60, codec: 'vp8' }) <= 80e6, 'ceiling');
  const sd = pickBitrate({ width: 852, height: 480, fps: 30 });
  assert.ok(sd > 2.5e6 && sd < 3e6, `480p ${sd}`);
});

test('quality: Small file / Balanced / High scale the bitrate, Balanced is the default rate', () => {
  assert.deepEqual(QUALITIES.map((q) => q.id), ['small', 'balanced', 'high']);
  assert.equal(DEFAULT_QUALITY, 'balanced');
  assert.equal(qualityFactor('balanced'), 1);
  assert.equal(qualityFactor('nonsense'), 1, 'unknown: Balanced');
  const at = (quality, more = {}) => pickBitrate({ width: 1920, height: 1080, fps: 30, codec: 'avc', quality, ...more });
  assert.equal(at('balanced'), 12e6);
  assert.equal(at(undefined), 12e6, 'no quality: Balanced');
  assert.equal(at('small'), 4.8e6);
  assert.equal(at('high'), 24e6);
  assert.ok(at('small', { codec: 'vp9' }) < at('small'), 'codec factor still applies');
  // The floor scales too, so Small file still saves at small sizes.
  assert.equal(pickBitrate({ width: 64, height: 64, fps: 10, quality: 'small' }), 0.4e6);
  assert.equal(pickBitrate({ width: 64, height: 64, fps: 10, quality: 'high' }), 2e6);
  assert.equal(pickBitrate({ width: 3840, height: 2160, fps: 60, quality: 'high' }), 80e6, 'ceiling');
  // A 10 s clip at 1080p30: ≈6 / 15 / 30 MB.
  assert.equal(estimateBytes(at('small'), 10), 6e6);
  assert.equal(estimateBytes(at('balanced'), 10), 15e6);
  assert.equal(estimateBytes(at('high'), 10), 30e6);
  // High at 1080p30 needs H.264 level 4.1 (4.0 stops at 20 Mbit/s).
  assert.equal(avcLevel(1920, 1080, 30, at('high')), 41);
});

test('codec strings carry a level high enough for the stream', () => {
  assert.equal(avcLevel(1920, 1080, 30, 12e6), 40);
  assert.equal(avcLevel(1920, 1080, 60, 20e6), 42);
  assert.equal(avcLevel(3840, 2160, 30, 42e6), 51);
  assert.equal(avcLevel(3840, 2160, 60, 70e6), 52);
  assert.equal(avcLevel(320, 240, 10, 1e6), 30);
  assert.deepEqual(avcCodecCandidates(1920, 1080, 30, 12e6), ['avc1.640028', 'avc1.4D4028', 'avc1.42E028']);
  assert.equal(avcCodecCandidates(3840, 2160, 60)[0], 'avc1.640034');
  assert.equal(vp9CodecString(1920, 1080, 30), 'vp09.00.40.08');
  assert.equal(vp9CodecString(3840, 2160, 30), 'vp09.00.50.08');
});

test('format choice: MP4/H.264, else WebM VP9/VP8, else MediaRecorder, else none', () => {
  const mp4 = chooseVideoFormat({ webCodecs: true, avc: 'avc1.640028', vp9: 'vp09.00.40.08', recorderTypes: ['video/webm'] });
  assert.equal(mp4.method, 'webcodecs');
  assert.equal(mp4.container, 'mp4');
  assert.equal(mp4.codecString, 'avc1.640028');
  assert.equal(mp4.extension, 'mp4');
  const vp9 = chooseVideoFormat({ webCodecs: true, avc: null, vp9: 'vp09.00.40.08', vp8: 'vp8' });
  assert.deepEqual([vp9.container, vp9.codec, vp9.extension], ['webm', 'vp9', 'webm']);
  const vp8 = chooseVideoFormat({ webCodecs: true, avc: null, vp9: null, vp8: 'vp8' });
  assert.equal(vp8.codec, 'vp8');
  const recMp4 = chooseVideoFormat({ webCodecs: false, recorderTypes: ['video/webm', 'video/mp4'] });
  assert.deepEqual([recMp4.method, recMp4.container, recMp4.mimeType], ['mediarecorder', 'mp4', 'video/mp4']);
  const recWebm = chooseVideoFormat({ webCodecs: true, avc: null, vp9: null, vp8: null, recorderTypes: ['video/webm;codecs=vp9'] });
  assert.deepEqual([recWebm.method, recWebm.container], ['mediarecorder', 'webm']);
  assert.equal(chooseVideoFormat({ webCodecs: false, recorderTypes: [] }), null);
  assert.equal(chooseVideoFormat({ webCodecs: false }), null);
});

test('crop to canvas pixels, clamped inside the canvas', () => {
  assert.deepEqual(cropToCanvasRect({ x0: 0, y0: 0, x1: 1, y1: 1 }, 800, 600), { sx: 0, sy: 0, sw: 800, sh: 600 });
  assert.deepEqual(cropToCanvasRect({ x0: 0.25, y0: 0.5, x1: 0.75, y1: 1 }, 800, 600), { sx: 200, sy: 300, sw: 400, sh: 300 });
  assert.deepEqual(cropToCanvasRect({ x0: -0.1, y0: 0, x1: 1.2, y1: 0.5 }, 100, 100), { sx: 0, sy: 0, sw: 100, sh: 50 });
});

test('indicator time and file names', () => {
  assert.equal(formatElapsed(0), '0:00');
  assert.equal(formatElapsed(61999), '1:01');
  assert.equal(videoFileName('YBCO', 'showroom', 'mp4'), 'YBCO_showroom.mp4');
  assert.equal(videoFileName('a/b:c', 'recording', 'webm'), 'a_b_c_recording.webm');
  assert.equal(videoFileName('', 'showroom', 'mp4'), 'structure_showroom.mp4');
});

test('free recording memory limit: bytes at the target rate, capped in time', () => {
  assert.equal(estimateBytes(8e6, 10), 10e6);
  // Peak memory is 2–3× the encoded bytes (muxer chunks, growing buffer,
  // final Blob): the cap keeps that well under a gigabyte.
  assert.equal(MAX_RECORDING_BYTES, 250e6);
  assert.equal(MAX_RECORDING_SECONDS, 30 * 60);
  assert.equal(recordingLimitSeconds(12e6), (MAX_RECORDING_BYTES * 8) / 12e6);
  assert.equal(recordingLimitSeconds(1e3), MAX_RECORDING_SECONDS, 'tiny rates hit the time cap');
  assert.ok(recordingLimitSeconds(80e6) < recordingLimitSeconds(12e6));
});
