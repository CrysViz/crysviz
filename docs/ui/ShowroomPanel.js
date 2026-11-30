// The Showroom window: videos of the structure for presentations.
//
// Two modes share the frame rate, area and overlay settings (each keeps its
// own size and quality):
// - Showroom 360°: the structure turns once around a chosen axis at a chosen
//   speed. Preview plays it live in the viewport; Record renders every frame
//   offline at the chosen resolution (render/ShowroomModule.js recordTurntable)
//   into a clip that loops seamlessly — at Detail: Fine, at twice it, scaled
//   down.
// - Free recording: like a screen recording of the 3D view — Start, work
//   with the structure as usual, Stop (the floating indicator, Esc, or the
//   window) and the clip downloads. While it runs the window folds up to its
//   title bar, as a screen recorder hides its toolbar, and the indicator can
//   be dragged off whatever it covers.
// While a recording runs, Download ▸ Image… is off: an image export resizes
// the renderer (or takes it from a turntable frame).
// The area is the whole view or a region framed with the image export's crop
// overlay (ui/CropOverlay.js) right before recording, remembered for the
// browser session like the image export's region.
//
// openShowroom() is the one way in (Download ▸ Video…, the search palette),
// so any other button can call it.

import { openPanel, getPanel, getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { downloadBlob, currentBaseName } from './SavePanel.js';
import { openCropOverlay } from './CropOverlay.js';
import { closeMobilePanel, isCompactViewport } from './MobileMenu.js';
import { isSideDockActive, setSideDockCollapsed, getSideDockLayout } from './panels/SideDock.js';
import { fileBrowser, general } from '../state/store.js';
import { PIPELINE_CHANGED_EVENT } from '../render/pipeline/index.js';
import { onActiveStructureChange, getContainerCount } from '../state/structures.js';
import {
  startTurntablePreview, recordTurntable, startFreeRecording, probeVideoFormat,
  tracerSamplesPerFrame, viewRegionPixels, showroomFrameSize, showroomRenderSize, isTracerPipelineActive,
  computeContentScreenBox, turnCenterOnScreen, IMAGE_EXPORT_BLOCKED_REASON,
  TURN_SECONDS_MIN, TURN_SECONDS_MAX, TURN_SECONDS_DEFAULT, FRAME_RATES, DEFAULT_FPS, RESOLUTIONS,
  DEFAULT_RESOLUTION, QUALITIES, DEFAULT_QUALITY, DETAILS, DEFAULT_DETAIL, clampTurnSeconds, cleanFps, degreesPerSecond,
  turnFrameCount, pickBitrate,
  formatElapsed, videoFileName, recordingLimitSeconds, estimateBytes, MAX_RECORDING_BYTES,
  isPngCaptureInProgress,
} from '../render/index.js';

/** @typedef {import('../render/videoPlan.js').VideoFormatPlan} VideoFormatPlan */
/** @typedef {import('../render/ShowroomModule.js').TurnAxis} TurnAxis */
/** @typedef {{x0: number, y0: number, x1: number, y1: number}} Crop */
/**
 * @typedef {object} ShowroomSettings
 * @property {'turntable'|'free'} mode
 * @property {TurnAxis} axis
 * @property {'ccw'|'cw'} direction
 * @property {number} seconds per full turn
 * @property {number} fps
 * @property {string} resolution the turntable's size, a RESOLUTIONS id
 * @property {string} freeResolution the free recording's size: it samples
 *   the live view, so a preset above the view's own pixels only upscales
 * @property {string} quality the turntable's bitrate, a QUALITIES id
 * @property {string} freeQuality the free recording's
 * @property {string} detail the turntable's render detail, a DETAILS id (a
 *   free recording samples the live view: it has none)
 * @property {string} area an AREAS id
 * @property {boolean} structureOnly
 */

export const SHOWROOM_PANEL_ID = 'showroom';

/** @type {[TurnAxis, string][]} */
const AXES = [
  ['screen-v', 'Screen vertical'],
  ['screen-h', 'Screen horizontal'],
  ['x', 'World x'], ['y', 'World y'], ['z', 'World z'],
  ['a', 'Lattice a'], ['b', 'Lattice b'], ['c', 'Lattice c'],
];

// What is recorded: the whole view, or a region framed with the crop
// overlay — which starts at this shape (and keeps it while its Lock aspect
// toggle is on; "free" starts unlocked).
/** @type {[string, string, number | null][]} */
const AREAS = [
  ['view', 'Whole view', null],
  ['16:9', 'Region 16:9', 16 / 9],
  ['4:3', 'Region 4:3', 4 / 3],
  ['1:1', 'Region 1:1', 1],
  ['free', 'Region, free shape', null],
];

const DEFAULTS = {
  mode: 'turntable',
  axis: 'screen-v',
  direction: 'ccw',
  seconds: TURN_SECONDS_DEFAULT,
  fps: DEFAULT_FPS,
  resolution: DEFAULT_RESOLUTION,
  freeResolution: 'screen',
  quality: DEFAULT_QUALITY,
  freeQuality: DEFAULT_QUALITY,
  detail: DEFAULT_DETAIL,
  area: 'view',
  structureOnly: false,
};

/** The stored settings, each field checked (an old or hand-edited value
 *  falls back to its default instead of breaking the window).
 *  @returns {ShowroomSettings} */
function loadSettings() {
  const raw = getPanelPref('showroom');
  const p = raw && typeof raw === 'object' ? raw : {};
  const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  return {
    mode: pick(p.mode, ['turntable', 'free'], DEFAULTS.mode),
    axis: pick(p.axis, AXES.map(([id]) => id), DEFAULTS.axis),
    direction: pick(p.direction, ['ccw', 'cw'], DEFAULTS.direction),
    seconds: clampTurnSeconds(p.seconds ?? DEFAULTS.seconds),
    fps: cleanFps(p.fps),
    resolution: pick(p.resolution, RESOLUTIONS.map((r) => r.id), DEFAULTS.resolution),
    freeResolution: pick(p.freeResolution, RESOLUTIONS.map((r) => r.id), DEFAULTS.freeResolution),
    quality: pick(p.quality, QUALITIES.map((q) => q.id), DEFAULTS.quality),
    freeQuality: pick(p.freeQuality, QUALITIES.map((q) => q.id), DEFAULTS.freeQuality),
    detail: pick(p.detail, DETAILS.map((d) => d.id), DEFAULTS.detail),
    area: pick(p.area, AREAS.map(([id]) => id), DEFAULTS.area),
    structureOnly: !!p.structureOnly,
  };
}

let settings = loadSettings();

function saveSettings() {
  setPanelPref('showroom', { ...settings });
}

/** The Size of the current mode (each mode keeps its own). */
function modeResolution() {
  return settings.mode === 'free' ? settings.freeResolution : settings.resolution;
}

/** The Quality of the current mode (each mode keeps its own). */
function modeQuality() {
  return settings.mode === 'free' ? settings.freeQuality : settings.quality;
}

// ---- the region, remembered for the browser session ---------------------------

// Like the image export's (ui/ImageExportPanel.js): it belongs to the view
// and camera of the moment, so it survives a reload of the tab but not the
// session. A key of its own — a video is usually framed wider than a figure.
const REGION_KEY = 'crysviz.videoRegion.v1';

/** @returns {(Crop & {aspect: number}) | null} */
function loadRegion() {
  try {
    const r = JSON.parse(sessionStorage.getItem(REGION_KEY));
    const ok = r && [r.x0, r.y0, r.x1, r.y1, r.aspect].every((v) => Number.isFinite(v))
      && r.x1 > r.x0 && r.y1 > r.y0 && r.aspect > 0;
    return ok ? r : null;
  } catch { return null; }
}

/** @param {Crop & {aspect: number}} crop */
function saveRegion(crop) {
  try {
    sessionStorage.setItem(REGION_KEY, JSON.stringify({ x0: crop.x0, y0: crop.y0, x1: crop.x1, y1: crop.y1, aspect: crop.aspect }));
  } catch { /* storage unavailable */ }
}

function viewBox() {
  const v = document.getElementById('view');
  return { width: (v && v.clientWidth) || 16, height: (v && v.clientHeight) || 9 };
}

function areaAspect() {
  return AREAS.find(([id]) => id === settings.area)?.[2] ?? null;
}

/** The remembered region when it fits the chosen area shape (any shape for
 *  "free"). */
function rememberedRegionForArea() {
  const r = loadRegion();
  if (!r) return null;
  const want = areaAspect();
  return want == null || Math.abs(r.aspect - want) <= want * 0.01 ? r : null;
}

/** What the next recording will cover, as far as it is known before the
 *  region is (re)framed: crop (null = whole view) and its aspect. */
function plannedArea() {
  const { width, height } = viewBox();
  if (settings.area === 'view') return { crop: null, aspect: width / height };
  const r = rememberedRegionForArea();
  if (r) return { crop: r, aspect: r.aspect };
  return { crop: null, aspect: areaAspect() ?? width / height };
}

// ---- state ------------------------------------------------------------------------

/** @type {ReturnType<typeof createShowroomDom> | null} the window's controls, once built */
let els = null;
/** @type {ReturnType<typeof startTurntablePreview>} */
let preview = null;
/**
 * The recording in progress, if any.
 * @type {null | {kind: 'turntable', abort: AbortController, row: Element | null}
 *   | {kind: 'free', rec: Awaited<ReturnType<typeof startFreeRecording>>, format: VideoFormatPlan,
 *      containers: number, stopping: boolean, cleanup: () => void}}
 */
let job = null;
// Set from a Record / Start click until its recording runs (or is called
// off): the region overlay and the encoder probe are awaited in between, and
// a second click must not start a second recording.
let starting = false;
let probeToken = 0;
/** @type {{key: string, done: boolean, format: VideoFormatPlan | null, failed: boolean}} */
let lastProbe = { key: '', done: false, format: null, failed: false };

/** Open the Showroom window (Download ▸ Video…, the search palette, or any
 *  other button that wants it). */
export function openShowroom() {
  openPanel(SHOWROOM_PANEL_ID);
}

// ---- building the window -------------------------------------------------------------

function option(value, label) {
  const o = document.createElement('option');
  o.value = String(value);
  o.textContent = label;
  return o;
}

/** A labelled select in a .showroom-field cell. */
function selectField(id, label, options) {
  const wrap = document.createElement('label');
  wrap.className = 'showroom-field';
  const text = document.createElement('span');
  text.textContent = label;
  const select = document.createElement('select');
  select.id = id;
  for (const [value, text2] of options) select.appendChild(option(value, text2));
  wrap.append(text, select);
  return { wrap, select };
}

function button(id, text, className = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.id = id;
  b.textContent = text;
  if (className) b.className = className;
  return b;
}

/** The window's DOM, returned as the handles the rest of this file uses. */
function createShowroomDom() {
  const root = document.createElement('div');
  root.className = 'showroom-panel';

  // Mode switch.
  const modes = document.createElement('div');
  modes.className = 'segmented-control showroom-modes';
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Recording mode');
  const modeTurn = button('showroomModeTurntable', 'Showroom 360°');
  const modeFree = button('showroomModeFree', 'Free recording');
  modes.append(modeTurn, modeFree);

  const fieldset = document.createElement('fieldset');
  fieldset.className = 'showroom-settings';

  // Turntable settings.
  const turn = document.createElement('div');
  turn.className = 'showroom-turntable';
  const axis = selectField('showroomAxis', 'Axis', AXES);
  const direction = selectField('showroomDirection', 'Direction', [['ccw', '↺ Counter-clockwise'], ['cw', '↻ Clockwise']]);
  const turnRow = document.createElement('div');
  turnRow.className = 'showroom-row';
  turnRow.append(axis.wrap, direction.wrap);

  const speed = document.createElement('div');
  speed.className = 'showroom-speed';
  const speedHead = document.createElement('div');
  speedHead.className = 'showroom-speed-heading';
  const speedLabel = document.createElement('label');
  speedLabel.htmlFor = 'showroomSpeed';
  speedLabel.textContent = 'Speed';
  const degOut = document.createElement('output');
  degOut.id = 'showroomDegPerSec';
  speedHead.append(speedLabel, degOut);
  const speedControls = document.createElement('div');
  speedControls.className = 'showroom-speed-controls';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.id = 'showroomSpeed';
  slider.min = String(TURN_SECONDS_MIN);
  slider.max = String(TURN_SECONDS_MAX);
  slider.step = '0.5';
  slider.setAttribute('aria-label', 'Seconds per turn');
  const seconds = document.createElement('input');
  seconds.type = 'number';
  seconds.id = 'showroomSeconds';
  seconds.min = String(TURN_SECONDS_MIN);
  seconds.max = String(TURN_SECONDS_MAX);
  seconds.step = '0.5';
  seconds.setAttribute('aria-label', 'Seconds per turn');
  const unit = document.createElement('span');
  unit.className = 'showroom-unit';
  unit.textContent = 's / turn';
  speedControls.append(slider, seconds, unit);
  speed.append(speedHead, speedControls);
  turn.append(turnRow, speed);

  // Shared settings (Size and Quality: each mode its own) and the 360°
  // turn's Detail, in one grid: hidden in a free recording, Detail leaves
  // Frame rate and Area the row they always had.
  const resolution = selectField('showroomResolution', 'Size', RESOLUTIONS.map((r) => [r.id, r.label]));
  const quality = selectField('showroomQuality', 'Quality', QUALITIES.map((q) => [q.id, q.label]));
  const detail = selectField('showroomDetail', 'Detail', DETAILS.map((d) => [d.id, d.label]));
  const fps = selectField('showroomFps', 'Frame rate', FRAME_RATES.map((f) => [f, `${f} fps`]));
  const area = selectField('showroomArea', 'Area', AREAS.map(([id, label]) => [id, label]));
  const sharedRow = document.createElement('div');
  sharedRow.className = 'showroom-row';
  sharedRow.append(resolution.wrap, quality.wrap, detail.wrap, fps.wrap, area.wrap);

  const onlyRow = document.createElement('label');
  onlyRow.className = 'showroom-check';
  const structureOnly = document.createElement('input');
  structureOnly.type = 'checkbox';
  structureOnly.id = 'showroomStructureOnly';
  onlyRow.append(structureOnly, document.createTextNode('Structure only (no axes, colour bars, legend)'));

  fieldset.append(turn, sharedRow, onlyRow);

  const info = document.createElement('p');
  info.className = 'showroom-info';
  info.id = 'showroomInfo';
  const note = document.createElement('p');
  note.className = 'showroom-note';
  note.id = 'showroomNote';
  // Ray / path tracing: a warning box, not a note line — recording is slow
  // and free recording is off (refresh() fills and shows it).
  const tracerWarning = document.createElement('div');
  tracerWarning.className = 'showroom-warning';
  tracerWarning.id = 'showroomTracerWarning';
  tracerWarning.setAttribute('role', 'status');
  tracerWarning.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'showroom-actions';
  const previewBtn = button('showroomPreviewBtn', '▶ Preview');
  const recordBtn = button('showroomRecordBtn', '● Record', 'showroom-primary');
  const startBtn = button('showroomStartBtn', '● Start recording', 'showroom-primary');
  actions.append(previewBtn, recordBtn, startBtn);

  const progress = document.createElement('div');
  progress.className = 'showroom-progress';
  progress.hidden = true;
  const track = document.createElement('div');
  track.className = 'showroom-progress-track';
  const fill = document.createElement('div');
  fill.className = 'showroom-progress-fill';
  track.appendChild(fill);
  const progressText = document.createElement('span');
  progressText.className = 'showroom-progress-text';
  progressText.id = 'showroomProgressText';
  const cancelBtn = button('showroomCancelBtn', 'Cancel');
  progress.append(track, progressText, cancelBtn);

  const status = document.createElement('p');
  status.className = 'showroom-status';
  status.id = 'showroomStatus';
  status.setAttribute('role', 'status');

  root.append(modes, fieldset, info, tracerWarning, note, actions, progress, status);
  return {
    root, modeTurn, modeFree, fieldset, turn, axis: axis.select, direction: direction.select,
    slider, seconds, degOut, fps: fps.select, resolution: resolution.select, quality: quality.select,
    detail: detail.select, detailField: detail.wrap, area: area.select, structureOnly, info, note, tracerWarning, previewBtn, recordBtn, startBtn, progress, fill, progressText,
    cancelBtn, status,
  };
}

/**
 * Build the window's body (panel builder, ui/panels/defaultPanels.js).
 * @param {HTMLElement} body
 */
export function buildShowroomPanel(body) {
  settings = loadSettings();
  els = createShowroomDom();
  body.appendChild(els.root);

  // Initial values.
  els.axis.value = settings.axis;
  els.direction.value = settings.direction;
  els.slider.value = String(settings.seconds);
  els.seconds.value = String(settings.seconds);
  els.fps.value = String(settings.fps);
  els.resolution.value = modeResolution();
  els.quality.value = modeQuality();
  els.detail.value = settings.detail;
  els.area.value = settings.area;
  els.structureOnly.checked = settings.structureOnly;

  // Wiring.
  const { slider, seconds } = els;
  els.modeTurn.addEventListener('click', () => setMode('turntable'));
  els.modeFree.addEventListener('click', () => setMode('free'));
  const onSetting = () => {
    settings.axis = /** @type {TurnAxis} */ (els.axis.value);
    settings.direction = els.direction.value === 'cw' ? 'cw' : 'ccw';
    settings.fps = cleanFps(Number(els.fps.value));
    if (settings.mode === 'free') {
      settings.freeResolution = els.resolution.value;
      settings.freeQuality = els.quality.value;
    } else {
      settings.resolution = els.resolution.value;
      settings.quality = els.quality.value;
    }
    settings.detail = DETAILS.some((d) => d.id === els.detail.value) ? els.detail.value : DEFAULT_DETAIL;
    settings.area = els.area.value;
    settings.structureOnly = els.structureOnly.checked;
    saveSettings();
    preview?.update({ axis: settings.axis, sign: sign() });
    refresh();
  };
  for (const el of [els.axis, els.direction, els.fps, els.resolution, els.quality, els.detail, els.area, els.structureOnly]) {
    el.addEventListener('change', onSetting);
  }
  const onSpeed = (value, from) => {
    const s = clampTurnSeconds(value);
    settings.seconds = s;
    if (from !== els.slider) els.slider.value = String(s);
    if (from !== els.seconds) els.seconds.value = String(s);
    saveSettings();
    preview?.update({ secondsPerTurn: s });
    refresh();
  };
  slider.addEventListener('input', () => onSpeed(slider.value, slider));
  seconds.addEventListener('change', () => {
    onSpeed(seconds.value, null); // also rewrites an out-of-range entry
  });
  els.previewBtn.addEventListener('click', togglePreview);
  els.recordBtn.addEventListener('click', () => { void recordShowroom(); });
  els.startBtn.addEventListener('click', () => {
    if (job?.kind === 'free') void stopFreeRecording();
    else void beginFreeRecording();
  });
  els.cancelBtn.addEventListener('click', () => {
    if (job?.kind === 'turntable') job.abort.abort();
  });

  watchStructures();
  refresh();
}

function sign() {
  return settings.direction === 'cw' ? -1 : 1;
}

function setMode(mode) {
  if (job) return;
  if (mode !== 'turntable') stopPreview();
  settings.mode = mode;
  saveSettings();
  if (els) {
    els.resolution.value = modeResolution();
    els.quality.value = modeQuality();
  }
  refresh();
}

// ---- Download ▸ Image… while recording -------------------------------------------

let imageEntryLocked = false;
let imageEntryTitle = '';

/** Download ▸ Image… is off while a recording runs, saying why (the render
 *  layer also refuses captures from elsewhere — the API's save_image —
 *  meanwhile: render/ImageExportModule.js blockImageCaptures). */
function syncImageExportEntry() {
  const lock = !!job;
  if (lock === imageEntryLocked) return;
  const btn = /** @type {HTMLButtonElement | null} */ (document.getElementById('saveImageButton'));
  if (!btn) return;
  imageEntryLocked = lock;
  if (lock) {
    imageEntryTitle = btn.title;
    btn.title = IMAGE_EXPORT_BLOCKED_REASON;
  } else {
    btn.title = imageEntryTitle;
  }
  btn.disabled = lock;
}

/** Bring every control and text in line with the settings and state. */
function refresh() {
  syncImageExportEntry();
  if (!els) return;
  const turntable = settings.mode === 'turntable';
  const busy = !!job || starting;
  els.modeTurn.classList.toggle('active', turntable);
  els.modeFree.classList.toggle('active', !turntable);
  els.modeTurn.setAttribute('aria-pressed', String(turntable));
  els.modeFree.setAttribute('aria-pressed', String(!turntable));
  els.modeTurn.disabled = busy;
  els.modeFree.disabled = busy;
  els.turn.hidden = !turntable;
  // A free recording samples the live view: no Detail.
  els.detailField.hidden = !turntable;
  els.fieldset.disabled = busy;
  els.degOut.textContent = `${formatNumber(degreesPerSecond(settings.seconds))} °/s`;

  els.previewBtn.hidden = !turntable;
  els.recordBtn.hidden = !turntable;
  els.startBtn.hidden = turntable;
  els.previewBtn.textContent = preview ? '■ Stop preview' : '▶ Preview';
  els.previewBtn.classList.toggle('showroom-active', !!preview);
  els.previewBtn.disabled = busy;
  els.recordBtn.disabled = busy;
  const freeRunning = job?.kind === 'free';
  els.startBtn.textContent = freeRunning ? '■ Stop recording' : '● Start recording';
  els.startBtn.classList.toggle('showroom-recording', freeRunning);
  const tracer = isTracerPipelineActive();
  els.startBtn.disabled = (busy && !freeRunning) || (tracer && !freeRunning);
  els.startBtn.title = tracer && !freeRunning ? freeRecordingOffText() : '';
  els.progress.hidden = job?.kind !== 'turntable';

  const { crop, aspect } = plannedArea();
  const size = showroomFrameSize({ resolution: modeResolution(), crop, aspect });
  const fps = settings.fps;
  const quality = modeQuality();
  const frames = turnFrameCount(fps, settings.seconds);
  const parts = [`${size.width}×${size.height}`, `${fps} fps`];
  if (turntable) parts.push(`${frames} frames (${formatNumber(frames / fps)} s, loops)`);
  const render = turntable ? showroomRenderSize({ ...size, crop, detail: settings.detail }) : null;
  const detail = render && detailTexts(render, size);
  els.detail.title = detail?.note || DETAIL_TITLE;
  const extra = { size, fps, quality, seconds: turntable ? frames / fps : 0, tail: detail?.info ?? '' };
  // The format depends on size, rate and bitrate only: ask the encoder again
  // only when one of those changed (the speed slider fires this per step).
  const probeKey = `${size.width}x${size.height}@${fps}:${quality}${turntable ? '' : ':live'}`;
  if (probeKey === lastProbe.key && lastProbe.done) {
    setInfo(lastProbe.format, parts, extra, lastProbe.failed);
  } else {
    setInfo(null, parts, null, false, extra.tail);
    const token = ++probeToken;
    lastProbe = { key: probeKey, done: false, format: null, failed: false };
    probeVideoFormat({ width: size.width, height: size.height, fps, quality, realtime: !turntable }).then((format) => {
      if (token !== probeToken) return;
      lastProbe = { key: probeKey, done: true, format, failed: false };
      setInfo(format, parts, extra);
    }, () => {
      if (token !== probeToken) return;
      lastProbe = { key: probeKey, done: true, format: null, failed: true };
      setInfo(null, parts, extra, true);
    });
  }

  els.tracerWarning.hidden = !tracer;
  if (tracer) els.tracerWarning.textContent = render ? tracerWarningText(frames, render.scale) : freeRecordingOffText();

  const notes = [];
  if (detail?.note) notes.push(detail.note);
  if (!turntable) {
    const limit = recordingLimitSeconds(pickBitrate({ width: size.width, height: size.height, fps, quality, codec: lastProbe.format?.codec ?? 'avc' }));
    notes.push(`Kept in memory until saved: stops by itself at ${Math.round(MAX_RECORDING_BYTES / 1e6)} MB `
      + `(about ${Math.max(1, Math.round(limit / 60))} min at this size; longer while the view is still).`);
    const px = viewRegionPixels(crop);
    const scale = px.width > 0 ? size.width / px.width : 1;
    if (scale > 1.25) {
      notes.push(`The area is ${Math.round(px.width)}×${Math.round(px.height)} px on screen, so the `
        + `video is upscaled ${formatNumber(scale)}×. "As on screen" records it pixel for pixel.`);
    }
  }
  if (settings.area !== 'view') notes.push('Record / Start first lets you frame the region.');
  els.note.textContent = notes.join(' ');
  els.note.hidden = notes.length === 0;
}

const DETAIL_TITLE = 'Fine renders each frame at twice the width and height and scales it down: '
  + 'smoother thin lines and edges, less ray-tracing grain, about 4× the render time. '
  + 'The video keeps its Size and Quality.';

/**
 * What the window says about the 360° turn's Detail: an addition to the
 * format line when frames render larger than the video ("Fine: rendered at
 * 3840×2160, ~4× the time"), and a note when Fine is capped at this size.
 * @param {{width: number, height: number, scale: number, capped: boolean, limit: string | null}} render
 *   showroomRenderSize
 * @param {{width: number, height: number}} size the video's
 */
function detailTexts(render, size) {
  const info = render.scale > 1
    ? `Fine: rendered at ${render.width}×${render.height}${render.capped ? ` (${formatNumber(render.scale)}×)` : ''}, `
      + `~${formatNumber(render.scale ** 2)}× the time`
    : '';
  let note = '';
  if (render.capped) {
    const why = `${size.width * 2}×${size.height * 2} is `
      + (render.limit === 'pixels' ? 'too large for some browsers' : 'more than the graphics card renders in one pass');
    note = render.scale > 1
      ? `At this size Fine renders at ${formatNumber(render.scale)}×: ${why}`
        + `${render.limit === 'gpu' ? ' (Settings ▸ Graphics ▸ Allocated GPU memory)' : ''}.`
      : `Fine is not available at this size (${why}): Record uses Normal detail.`;
  }
  return { info, note };
}

/**
 * The format line: "MP4 (H.264) · 1920×1080 · 30 fps · 360 frames … · ~12 Mbit/s, ≈18 MB"
 * (a free recording, of no set length: "… · ~12 Mbit/s, up to ≈90 MB/min"),
 * then what Detail adds.
 * @param {VideoFormatPlan | null} format null while probing (or none found)
 * @param {string[]} parts
 * @param {{size: {width: number, height: number}, fps: number, quality: string, seconds: number, tail?: string} | null} [extra]
 *   null while probing; tail: detailTexts' info
 * @param {boolean} [failed]
 * @param {string} [tail] extra's tail, while probing
 */
function setInfo(format, parts, extra = null, failed = false, tail = extra?.tail ?? '') {
  if (!els) return;
  const head = failed ? 'Video unavailable' : format ? format.label : (extra ? 'No video encoder in this browser' : '…');
  let rate = '';
  if (format && extra) {
    const bps = pickBitrate({ width: extra.size.width, height: extra.size.height, fps: extra.fps, codec: format.codec, quality: extra.quality });
    rate = ` · ~${formatNumber(bps / 1e6)} Mbit/s`;
    // The rate is a target: a turn moves the whole picture all the time and
    // comes close to it; a free recording of a mostly still view stays far
    // below it.
    if (extra.seconds > 0) rate += `, ≈${formatSize(estimateBytes(bps, extra.seconds))}`;
    else rate += `, up to ≈${formatSize(estimateBytes(bps, 60))}/min`;
  }
  els.info.textContent = `${head} · ${parts.join(' · ')}${rate}${tail ? ` · ${tail}` : ''}`;
}

function formatNumber(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function setStatus(text) {
  if (els) els.status.textContent = text;
}

// ---- preview ------------------------------------------------------------------------

function togglePreview() {
  if (preview) { stopPreview(); return; }
  if (job) return;
  setStatus('');
  preview = startTurntablePreview({
    axis: settings.axis, sign: sign(), secondsPerTurn: settings.seconds,
    onStop: (reason) => {
      preview = null;
      if (reason !== 'stopped') setStatus('Preview stopped: the view was moved.');
      refresh();
    },
  });
  refresh();
}

/** Stop the preview, putting the start view back. */
function stopPreview() {
  preview?.stop({ restore: true });
  preview = null;
}

// ---- area ---------------------------------------------------------------------------

/** The starting frame for a region when none is remembered: like the image
 *  export's, the visible content grown to the shape and a little roomier.
 *  For the 360° turn it is centred on the turn's centre and as wide as it is
 *  tall around it — the outline changes as the structure turns, and the
 *  farthest content may swing to either side. Shrunk to fit the view. */
function autoInitialRect(aspect) {
  const box = computeContentScreenBox({ structureOnly: settings.structureOnly });
  if (!box) return null;
  const { width: vw, height: vh } = viewBox();
  let cx = box.left + box.width / 2;
  let cy = box.top + box.height / 2;
  let hw = box.width / 2;
  let hh = box.height / 2;
  const c = settings.mode === 'turntable' ? turnCenterOnScreen() : null;
  if (c) {
    cx = c.x;
    cy = c.y;
    const r = Math.max(c.x - box.left, box.left + box.width - c.x, c.y - box.top, box.top + box.height - c.y);
    hw = r;
    hh = r;
  }
  let bw = hw * 2 * 1.1;
  let bh = hh * 2 * 1.1;
  if (aspect) {
    if (bw / Math.max(bh, 1) > aspect) bh = bw / aspect;
    else bw = bh * aspect;
  }
  const k = Math.min(1, vw / bw, vh / bh);
  bw *= k;
  bh *= k;
  if (!(bw > 0 && bh > 0)) return null;
  const left = Math.min(Math.max(cx - bw / 2, 0), vw - bw);
  const top = Math.min(Math.max(cy - bh / 2, 0), vh - bh);
  return { left, top, width: bw, height: bh };
}

/**
 * Settle what to record: the whole view straight away, or a region framed
 * with the crop overlay (the image export's), confirmed with `confirmLabel`.
 * @param {string} confirmLabel
 * @returns {Promise<{crop: (Crop & {aspect?: number}) | null, aspect: number} | null>} null: cancelled
 */
function chooseArea(confirmLabel) {
  if (settings.area === 'view') {
    const { width, height } = viewBox();
    return Promise.resolve({ crop: null, aspect: width / height });
  }
  const aspect = areaAspect();
  const remembered = rememberedRegionForArea();
  const { width: vw, height: vh } = viewBox();
  const initial = remembered
    ? { left: remembered.x0 * vw, top: remembered.y0 * vh, width: (remembered.x1 - remembered.x0) * vw, height: (remembered.y1 - remembered.y0) * vh }
    : autoInitialRect(aspect);
  // On a phone the panel sheet and the side dock cover the view being
  // framed: fold them away for the selection (as the image export does).
  let restoreDock = null;
  if (isCompactViewport()) {
    closeMobilePanel();
    if (isSideDockActive() && !getSideDockLayout().collapsed) {
      setSideDockCollapsed(true);
      restoreDock = () => setSideDockCollapsed(false);
    }
  }
  // The window steps aside while the region is framed, so it neither hides
  // part of the view nor reads as part of the picture.
  const panelEl = getPanel(SHOWROOM_PANEL_ID)?.el;
  panelEl?.classList.add('showroom-framing');
  const done = () => {
    panelEl?.classList.remove('showroom-framing');
    restoreDock?.();
  };
  return new Promise((resolve) => {
    openCropOverlay({
      aspect,
      locked: aspect != null,
      initial,
      confirmLabel,
      onConfirm: (crop) => {
        saveRegion(crop);
        done();
        resolve({ crop, aspect: crop.aspect });
      },
      onCancel: () => {
        done();
        resolve(null);
      },
    });
  });
}

// ---- Showroom 360° recording -----------------------------------------------------------

/** An image export (the dialog, or the API's save_image, maybe a long tracer
 *  render) owns the renderer while it runs; a recording started now would be
 *  ended by its resize or would take its frames. Says so and returns true. */
function imageExportRunning() {
  if (!isPngCaptureInProgress()) return false;
  setStatus('An image export is running. Record once it has finished.');
  return true;
}

async function recordShowroom() {
  if (job || starting) return;
  if (imageExportRunning()) return;
  stopPreview();
  setStatus('');
  starting = true;
  refresh();
  let format = null;
  let area = null;
  let size = null;
  const fps = settings.fps;
  try {
    area = await chooseArea('● Record');
    if (area) {
      size = showroomFrameSize({ resolution: settings.resolution, crop: area.crop, aspect: area.aspect });
      format = await probeVideoFormat({ width: size.width, height: size.height, fps, quality: settings.quality });
      if (!format) setStatus('This browser cannot record video.');
    }
  } finally {
    starting = false;
    refresh();
  }
  if (!area || !format) return;
  const abort = new AbortController();
  job = { kind: 'turntable', abort, row: fileBrowser.selectedRow };
  const frames = turnFrameCount(fps, settings.seconds);
  updateProgress(0, `Frame 0 / ${frames}`);
  refresh();
  const started = performance.now();
  try {
    const { blob, render } = await recordTurntable({
      axis: settings.axis, sign: sign(), secondsPerTurn: settings.seconds, fps,
      width: size.width, height: size.height, crop: area.crop, structureOnly: settings.structureOnly,
      format, quality: settings.quality, detail: settings.detail, signal: abort.signal,
      onProgress: ({ frame, fraction }) => updateProgress(fraction, `Frame ${frame} / ${frames}`),
    });
    const name = videoFileName(currentBaseName(), 'showroom', format.extension);
    downloadBlob(name, blob);
    const at = render.scale > 1 ? ` at ${formatNumber(render.scale)}×` : '';
    setStatus(`Saved ${name} (${formatSize(blob.size)}, rendered${at} in ${formatElapsed(performance.now() - started)}).`);
  } catch (e) {
    if (e?.name === 'AbortError') setStatus('Recording cancelled.');
    else {
      console.error('[showroom] recording failed', e);
      setStatus(`Recording failed: ${e?.message || e}`);
    }
  } finally {
    job = null;
    refresh();
  }
}

function updateProgress(fraction, text) {
  if (!els) return;
  els.fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10}%`;
  els.progressText.textContent = text;
}

function formatSize(bytes) {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} kB`;
}

// ---- free recording ---------------------------------------------------------------------

const AUTO_STOP_REASONS = {
  size: `it reached the ${Math.round(MAX_RECORDING_BYTES / 1e6)} MB limit`,
  duration: 'it reached the time limit',
  resized: 'the view was resized',
  error: 'the video encoder failed',
  tracer: 'ray or path tracing was switched on (free recording needs a raster style)',
};

/** The innermost message of an error and its causes ("Video encoding
 *  failed: X" → "X"). @param {any} e */
function rootMessage(e) {
  let err = e;
  while (err?.cause) err = err.cause;
  return String(err?.message || err || 'unknown error');
}

// Esc stops a free recording — unless it is meant for something else: a
// field being typed in, or a dialog, palette, menu or overlay that is open
// (each closes on Esc by itself). Checked before any of them sees the key.
const ESC_OWNERS = [
  '[aria-modal="true"]', '[role="dialog"]:not([aria-modal="false"])', '[role="alertdialog"]', 'dialog[open]',
  '[role="menu"]', '.cv-panel-menu', '.download-menu', '.cv-colorbar-menu-open',
  '.cv-crop-overlay', '#aboutOverlay', '.split-item.expanded', '.trajPlot.expanded', 'canvas.cv-focus-pick',
  // Pickers and tools whose Esc closes or ends them: the periodic-table
  // popup, a colour swatch picker, the Modify Structure window, the
  // Selection Inspector's neighbour tool, the projection overlay.
  '#periodicTablePopup', '.swatch-color-picker', '[data-panel-id="modifyStructure"]:not([hidden])',
  '#siNeighboursTool.active', 'canvas.cv-proj-overlay',
].join(', ');
// Inputs that take no typing (a checkbox ticked, a slider dragged mid-recording).
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image', 'range']);

/** A field Esc edits in. Not a <select>: focus stays on one after a
 *  choice, and Esc would then do nothing until the user clicked elsewhere
 *  (an open select's own list takes its Esc before the page sees it).
 *  @param {Element | null} el */
function isTypingTarget(el) {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has(/** @type {HTMLInputElement} */ (el).type);
}

/** Whether an Esc belongs to something other than the recording. @param {KeyboardEvent} e */
function escapeIsForSomethingElse(e) {
  if (e.defaultPrevented || e.isComposing) return true;
  if (isTypingTarget(/** @type {Element} */ (e.target)) || isTypingTarget(document.activeElement)) return true;
  for (const el of document.querySelectorAll(ESC_OWNERS)) {
    if (el.getClientRects().length && !el.closest('[hidden]')) return true;
  }
  return false;
}

async function beginFreeRecording() {
  if (job || starting) return;
  if (imageExportRunning()) return;
  if (isTracerPipelineActive()) {
    setStatus(freeRecordingOffText());
    return;
  }
  stopPreview();
  setStatus('');
  starting = true;
  refresh();
  let rec = null;
  let area = null;
  let format = null;
  try {
    area = await chooseArea('● Start');
    if (!area) return;
    const size = showroomFrameSize({ resolution: settings.freeResolution, crop: area.crop, aspect: area.aspect });
    const fps = settings.fps;
    const quality = settings.freeQuality;
    format = await probeVideoFormat({ width: size.width, height: size.height, fps, quality, realtime: true });
    if (!format) { setStatus('This browser cannot record video.'); return; }
    rec = await startFreeRecording({
      crop: area.crop, width: size.width, height: size.height, fps, structureOnly: settings.structureOnly, format, quality,
      onAutoStop: (reason, error) => { void stopFreeRecording({ reason, error }); },
    });
  } catch (e) {
    console.error('[showroom] could not start recording', e);
    setStatus(`Could not start recording: ${e?.message || e}`);
    return;
  } finally {
    starting = false;
    if (!rec) refresh();
  }
  const indicator = showIndicator(area.crop, rec);
  // Checked first (window, capture phase), before an open menu or dialog
  // closes itself on the same key and no longer looks open.
  const onKey = (e) => {
    if (e.key !== 'Escape' || escapeIsForSomethingElse(e)) return;
    e.preventDefault();
    e.stopPropagation();
    void stopFreeRecording();
  };
  window.addEventListener('keydown', onKey, true);
  const restoreWindow = foldWindowWhileRecording();
  job = {
    kind: 'free', rec, format, containers: getContainerCount(), stopping: false,
    cleanup: () => {
      window.removeEventListener('keydown', onKey, true);
      indicator.remove();
      restoreWindow();
    },
  };
  refresh();
}

/** Fold the floating window up to its title bar while recording (it would
 *  cover part of the view being recorded), showing "● REC" there; returns
 *  what puts it back. A docked window sits beside the view and stays — folding
 *  it could resize the view, which ends the recording. */
function foldWindowWhileRecording() {
  const panel = getPanel(SHOWROOM_PANEL_ID);
  if (!panel) return () => {};
  panel.setStatus('● REC');
  panel.el.classList.add('showroom-window-recording');
  const fold = !panel.docked && !panel.closed && panel.isExpanded();
  if (fold) panel.collapse();
  return () => {
    panel.setStatus(null);
    panel.el.classList.remove('showroom-window-recording');
    // Unless it was closed (which ended the recording) or opened meanwhile.
    if (fold && !panel.closed && !panel.isExpanded()) panel.expand();
  };
}

/** Stop the free recording and download what it holds.
 *  @param {{reason?: 'size'|'duration'|'resized'|'error'|'tracer', error?: Error}} [auto] why it
 *    stopped by itself (leads the status line) */
async function stopFreeRecording({ reason, error } = {}) {
  const j = job;
  if (!j || j.kind !== 'free' || j.stopping) return;
  j.stopping = true;
  j.cleanup();
  const failed = reason === 'error';
  const why = reason ? `Recording stopped: ${AUTO_STOP_REASONS[reason]}${failed ? ` (${rootMessage(error)})` : ''}.` : '';
  setStatus(failed ? `${why} Saving what was recorded before…` : 'Finishing the video…');
  try {
    const result = await j.rec.stop();
    const { blob, durationMs, dropped } = result;
    const name = videoFileName(currentBaseName(), 'recording', j.format.extension);
    downloadBlob(name, blob);
    if (result.error) {
      // The encoder failed (also possible on the closing frame, after Stop).
      console.warn('[showroom] the video encoder failed; saved what was encoded before', result.error);
      const lead = failed ? why : `Recording stopped: ${AUTO_STOP_REASONS.error} (${rootMessage(result.error)}).`;
      setStatus(`${lead} Saved what was recorded before it: ${name} (${formatElapsed(durationMs)}, ${formatSize(blob.size)}).`);
      return;
    }
    // Frames the encoder could not keep up with: the frame before each stays
    // on screen longer, which is worth knowing before a talk.
    const drops = dropped > 0 ? `; ${dropped} frame${dropped === 1 ? '' : 's'} dropped — the encoder fell behind, try a smaller size or frame rate` : '';
    setStatus(`${why ? `${why} ` : ''}Saved ${name} (${formatElapsed(durationMs)}, ${formatSize(blob.size)}${drops}).`);
  } catch (e) {
    console.error('[showroom] recording failed', e);
    if (failed || e?.name === 'VideoEncoderFailure') {
      setStatus(`Recording stopped: ${AUTO_STOP_REASONS.error} (${rootMessage(error ?? e)}). Nothing could be saved.`);
    } else {
      setStatus(`Recording failed: ${e?.message || e}`);
    }
  } finally {
    job = null;
    refresh();
  }
}

/**
 * The floating "● REC 0:12 ■ Stop" pill plus a dashed outline of the
 * recorded area. DOM over the canvas, so neither is ever in the video (the
 * recording copies the WebGL canvas). The pill sits just above the area, or
 * below it, or inside along the top when the area fills the view — and can
 * be dragged anywhere else.
 * @param {Crop | null} crop
 * @param {{elapsedMs: () => number}} rec
 */
function showIndicator(crop, rec) {
  const c = crop ?? { x0: 0, y0: 0, x1: 1, y1: 1 };
  const frame = document.createElement('div');
  frame.className = 'showroom-rec-frame';
  frame.setAttribute('aria-hidden', 'true');
  const pill = document.createElement('div');
  pill.className = 'showroom-rec-indicator';
  pill.id = 'showroomRecIndicator';
  const dot = document.createElement('span');
  dot.className = 'showroom-rec-dot';
  dot.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.textContent = 'REC';
  const time = document.createElement('span');
  time.className = 'showroom-rec-time';
  time.textContent = '0:00';
  const stop = button('showroomRecStopBtn', '■ Stop');
  stop.title = 'Stop and download (Esc)';
  stop.addEventListener('click', () => { void stopFreeRecording(); });
  pill.append(dot, label, time, stop);
  pill.title = 'Drag to move';
  // The whole-view outline would only trace the view's own edge.
  if (crop) document.body.appendChild(frame);
  document.body.appendChild(pill);

  // Dragged off what it covers, the pill stays where it was put.
  /** @type {{left: number, top: number} | null} */
  let moved = null;
  pill.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || /** @type {Element} */ (e.target).closest('button')) return;
    e.preventDefault();
    const r = pill.getBoundingClientRect();
    const grabX = e.clientX - r.left;
    const grabY = e.clientY - r.top;
    pill.setPointerCapture(e.pointerId);
    pill.classList.add('showroom-rec-dragging');
    const onMove = (ev) => {
      moved = {
        left: Math.min(Math.max(ev.clientX - grabX, 0), window.innerWidth - r.width),
        top: Math.min(Math.max(ev.clientY - grabY, 0), window.innerHeight - r.height),
      };
      pill.classList.add('showroom-rec-moved');
      pill.style.left = `${moved.left}px`;
      pill.style.top = `${moved.top}px`;
    };
    const onUp = () => {
      pill.classList.remove('showroom-rec-dragging');
      pill.removeEventListener('pointermove', onMove);
      pill.removeEventListener('pointerup', onUp);
      pill.removeEventListener('pointercancel', onUp);
    };
    pill.addEventListener('pointermove', onMove);
    pill.addEventListener('pointerup', onUp);
    pill.addEventListener('pointercancel', onUp);
  });

  const PILL_ROOM = 44;
  const place = () => {
    const v = document.getElementById('view')?.getBoundingClientRect();
    if (!v) return;
    const left = v.left + c.x0 * v.width;
    const top = v.top + c.y0 * v.height;
    const right = v.left + c.x1 * v.width;
    const bottom = v.top + c.y1 * v.height;
    frame.style.left = `${left}px`;
    frame.style.top = `${top}px`;
    frame.style.width = `${right - left}px`;
    frame.style.height = `${bottom - top}px`;
    if (moved) return;
    const above = top - v.top >= PILL_ROOM;
    const below = v.bottom - bottom >= PILL_ROOM;
    pill.style.left = `${(left + right) / 2}px`;
    pill.style.top = `${above ? top - PILL_ROOM + 6 : below ? bottom + 6 : v.top + 8}px`;
  };
  place();
  const timer = setInterval(() => {
    time.textContent = formatElapsed(rec.elapsedMs());
    place();
  }, 250);
  return {
    remove() {
      clearInterval(timer);
      pill.remove();
      frame.remove();
    },
  };
}

// ---- stopping cleanly --------------------------------------------------------------------

let structuresWatched = false;

/** A different structure: the preview and a 360° recording belong to the old
 *  one (stopped / cancelled); a free recording ends — and is saved — when a
 *  NEW structure loads (switching between loaded rows, or trajectory frames,
 *  is part of what one records). */
/** "Ray tracing" / "Path tracing", for the active tracer. */
function tracerName() {
  return general.renderPipeline === 'pathtrace' ? 'Path tracing' : 'Ray tracing';
}

/** The 360° mode's warning under a tracer: slow, and how to get a sharp
 *  video (Detail: Fine averages four traced pixels into each video pixel,
 *  as a PNG export at twice the size viewed at screen size does).
 *  @param {number} frames @param {number} scale the frames' render scale (showroomRenderSize) */
function tracerWarningText(frames, scale) {
  const samples = tracerSamplesPerFrame();
  const fine = settings.detail === 'fine';
  const at = scale > 1 ? ` at ${formatNumber(scale)}× (Detail: Fine, about ${formatNumber(scale ** 2)}× the time of Normal)` : '';
  return `${tracerName()} is on: Record traces each of the ${frames} frames fully`
    + `${samples ? ` (${samples} samples)` : ''}${at}, which can take long without a dedicated graphics card. `
    + (fine ? 'Choose Quality: High to keep it sharp in the video.'
      : 'For PNG-like sharpness choose Detail: Fine (about 4× the time) and Quality: High.')
    + ' For a quick video, pick a raster style in Visual ▸ Rendering.';
}

/** Why free recording is off under a tracer, and what to do instead. */
function freeRecordingOffText() {
  return `Free recording is off while ${tracerName().toLowerCase()} is on: the view is grainy `
    + 'whenever it moves. Pick a raster style in Visual ▸ Rendering, or use Showroom 360°, '
    + 'which renders every frame fully.';
}

function watchStructures() {
  if (structuresWatched) return;
  structuresWatched = true;
  // A switch to ray or path tracing during a free recording ends it (and
  // saves what was recorded); any switch updates the warning and buttons.
  window.addEventListener(PIPELINE_CHANGED_EVENT, () => {
    if (job?.kind === 'free' && isTracerPipelineActive()) void stopFreeRecording({ reason: 'tracer' });
    refresh();
  });
  let row = fileBrowser.selectedRow;
  onActiveStructureChange(() => {
    const rowChanged = fileBrowser.selectedRow !== row;
    row = fileBrowser.selectedRow;
    if (rowChanged && preview) {
      preview.stop({ restore: false });
      preview = null;
      refresh();
    }
    if (job?.kind === 'turntable' && fileBrowser.selectedRow !== job.row) job.abort.abort();
    if (job?.kind === 'free' && (getContainerCount() > job.containers || !fileBrowser.selectedStructure)) {
      void stopFreeRecording();
    }
  });
}

/** The window was closed (✕ or its menu): stop the preview, cancel a 360°
 *  recording (an unfinished turn does not loop), and end a free recording
 *  — saving it, as the Stop button would. */
export function onShowroomClosed() {
  stopPreview();
  if (job?.kind === 'turntable') job.abort.abort();
  if (job?.kind === 'free') void stopFreeRecording();
  if (els) refresh();
}

/** The Download menu's "Video…" entry. */
export function initShowroomButton() {
  document.getElementById('saveVideoButton')?.addEventListener('click', () => openShowroom());
}
