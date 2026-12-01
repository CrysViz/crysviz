import { app, general, groups, measurements, fileBrowser, structureShip, capturePolyhedraColourState, applyPolyhedraColourState } from '../state/store.js';

/** Deep copy of a sparse style-store object, or undefined when empty/absent
 *  (keeps captured sessions small). */
function nonEmptyDeepCopy(obj) {
  return obj && Object.keys(obj).length ? JSON.parse(JSON.stringify(obj)) : undefined;
}

/** A THREE.Color (or css string) to '#rrggbb', or null. */
function colorToHex(c) {
  if (!c) return null;
  if (typeof c === 'string') return c;
  return c.getHexString ? '#' + c.getHexString() : null;
}

/** Serialize a structure's per-atom force or spin arrows for a .crysviz frame.
 *  Index-aligned to structure.atoms (matching the file readers). Only `vector`
 *  is mandatory; scaling/color/hidden and the spin-only atomIndex/element/
 *  position are written when set, so a plain arrow list stays compact. A saved
 *  `color` means a pinned per-arrow pick (userColor) — the colormap otherwise
 *  recomputes color on load. userMaterial follows the same frame-only path. */
function serializeArrows(arrows, isSpin = false) {
  return arrows.map((a) => {
    const out = { vector: [...a.vector] };
    if (a.scaling != null) out.scaling = a.scaling;
    if (a.userColor) out.color = colorToHex(a.userColor);
    if (a.userMaterial) out.material = JSON.parse(JSON.stringify(a.userMaterial));
    if (a.hidden) out.hidden = true;
    if (isSpin) {
      if (a.atomIndex != null) out.atomIndex = a.atomIndex;
      if (a.element != null) out.element = a.element;
      if (a.position != null) out.position = [...a.position];
    }
    return out;
  });
}

// --- Volumetric-field byte <-> base64 helpers (used only by the .crysviz save) ---
// Field values are Float32Array; the .crysviz format stores their raw little-endian
// bytes base64-encoded. Endianness assumption: every platform CrysViz runs on is
// little-endian in practice (x86 / ARM / WASM), and a .crysviz is loaded back on a
// like-endian machine — no byte-swap is performed. No compression in v1: the load
// path is readAsText/JSON, so a large grid inflates ~1.33x; gzip via
// CompressionStream is a possible follow-up.
const B64_CHUNK = 0x8000; // String.fromCharCode.apply overflows on very large arrays

/** Encode a Float32Array's raw bytes to base64 (chunked to avoid arg overflow). */
function float32ToBase64(floatArray) {
  const bytes = new Uint8Array(floatArray.buffer, floatArray.byteOffset, floatArray.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += B64_CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + B64_CHUNK));
  }
  return btoa(binary);
}

/** Decode base64 (raw little-endian float bytes) back to a Float32Array. */
function base64ToFloat32(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/** Serialize a structure's volumetric fields for embedding in a .crysviz file.
 *  Returns undefined when there is nothing to save. */
function captureFields(structure) {
  const container = structure?.volumetricFields;
  const fields = container?.fields;
  if (!fields?.length) return undefined;

  // The field browser tracks which field is selected/shown; fall back to 0.
  const selectedIndex = (fieldBrowser?.selectedField && fieldBrowser.selectedFieldIndex >= 0)
    ? fieldBrowser.selectedFieldIndex : 0;

  return {
    fileName: container.fileName,
    source: container.source,
    selectedIndex,
    // Isosurface render material (pos/neg colors + opacity) — module globals.
    isoSettings: getIsosurfaceMaterialSettings(),
    fields: fields.map((f) => ({
      label: f.label,
      nx: f.nx, ny: f.ny, nz: f.nz,
      origin: f.origin, voxel: f.voxel,
      periodic: f.periodic,
      component: f.component,
      isoValue: f.isoValue,
      useAbsoluteIsoValue: f.useAbsoluteIsoValue,
      isVisible: f.isVisible,
      minValue: f.minValue, maxValue: f.maxValue,
      absMinValue: f.absMinValue, absMaxValue: f.absMaxValue,
      values: f.values ? float32ToBase64(f.values) : null,
    })),
  };
}
import * as THREE from '../external/three/three.module.js';
import { initializeWithPOSCAR, initializeUIOnLoad } from './StructureInputModule.js';
import { readPOSCAR } from '../io/ReadPOSCARModule.js';
import {
  StructureContainer, TrajectoryContainer, Field, FieldContainer, Force, Spin, Stress,
  cleanDataSource, dataSourceOf, getIsosurfaceMaterialSettings, setIsosurfaceMaterialSettings,
  applyMaterialSettingsToStoredIsosurfaces,
} from '../model/index.js';
import { updateAtoms } from '../render/index.js';
import { rebuildBonds, updatePolyhedra, holdPolyhedra, releasePolyhedra, ensureActivePipeline, holdRendering, updateGroundPlane, setActiveField, updateField, updateForces, updateSpins, removeForces, removeSpins, setCelOutlineColor } from '../render/index.js';
import { showTrajectoryFrame } from './TrajectoryPanel.js';
import { cleanGroundDirection } from '../render/groundDirection.js';
import { fieldBrowser } from './FieldPanel.js';
import { addDistanceMeasurement, addAngleMeasurement, serializeMeasurementRef } from '../render/MeasurementModule.js';
import { serializeCifErrors, restoreCifErrors } from '../model/cifErrors.js';
import { siteSpeciesRecord, restoreSiteSpecies } from '../model/siteSpecies.js';
import { createBondLengthControls } from './BondLengthPanel.js';
import { rebuildRenderPipelineMenu } from './ColorPanel.js';
import { sizeValueToSlider, ATOM_SIZE_RANGE, BOND_RADIUS_RANGE, GROUND_OFFSET_RANGE, GROUND_SIZE_RANGE, dofApertureToSlider, DOF_DEPTH_RANGE } from './ControlsWiring.js';
import { revealFeaturePanels, refreshPanelAvailability, openPanel } from './panels/PanelManager.js';
import { fracToCart, cartToFractional, normalizeFractional } from '../math/index.js';
import { updateAxesGizmoWidth, switchCameraType, resizeRenderer, applyCameraSnapshot } from './WindowAndSceneControls.js';
import { getContrastingBorder } from './BackgroundPicker.js';
import { syncSceneTone } from './SceneTone.js';
import { showShareLink, promptSharePassword } from './ShareLinkModal.js';
import {
  bytesToB64URL, b64URLToBytes, bytesToBase32, base32ToBytes,
  CODEC_FULL_JSON, CODEC_COMPACT_V3, sealEnvelope, openEnvelope, openLegacyEncrypted,
  inflateRaw, cryptoAvailable,
} from '../io/share/shareEnvelope.js';
import { encodeCompact, expandCompact, compactReference } from '../io/share/shareCodec.js';
import { fetchAlexandriaStructure, fetchOptimadeStructure } from '../io/OptimadeModule.js';
import { wasLaunchedByHost } from '../host/BrowserHost.js';
import { setLoadStep, finishLoadProgress, nextPaint, isLoadProgressShown } from './BootProgress.js';
import { listActiveColorBars } from './ColorBarRegistry.js';
import { captureStructurePrefField, restoreStructurePrefField } from '../state/structurePrefs.js';
import { getContainerForStructure } from '../state/structures.js';
import { sanitizeEOSRecord } from '../eos/eosRecord.js';
import { DiskFrameStore, isDiskFrameStore } from '../io/diskFrameStore.js';
import { sanitizeRunRecords } from '../model/runRecords.js';

// Share links carry their payload in the URL fragment, which browsers never
// send to the server — so there is no server URL limit (crysviz.org answers 414
// above ~8 190 query characters) and no structure lands in server logs. What
// remains are the limits of chat apps and browsers: note long links, and ask
// before handing out one that Safari (~80 000 characters) may refuse.
const URL_NOTE_CHARS = 8000;
const URL_CONFIRM_CHARS = 64000;
let lastRestorePromise = Promise.resolve();

// ---------------------------------------------------------------------------
// Colour bars (ColorBarWidget.js): Forces, Spins, the Atoms (by force) /
// Bonds (by length) bars of the Colors window, and the Planes bar.
// ---------------------------------------------------------------------------
//
// Each keeps its layout in `general` (store.js: <id>ColorBarOrientation,
// …FlipSide, …Floating, …FloatPos — an anchor —, …Locked, <id>LegendText, and
// the shared colorBarSize), which its window writes only when the bar is torn
// down, so a capture reads the live bar first. Shared and saved as flat
// display settings, as the share codec takes plain values and number maps
// only: the floating position as {x, y, r, b}, offsets from #view's left or
// right (r: 1) and top or bottom (b: 1) edge. A legend left at its default
// text is saved as null. The Planes bar's legend, colour map and range belong
// to each plane and travel with the planes (display.planes), so only its
// layout is here (legend: false) — and, like the planes, only in .crysviz
// sessions, not in share links.
//
// Restoring them never fails a load: a bar that cannot take the settings (a
// stale cached widget, an older build) is skipped and logged.

const COLOR_BARS = [
  { id: 'force', legend: 'Force (eV/Å)' },
  { id: 'spin', legend: 'Spin (\u03bcB)' },
  { id: 'atom', legend: 'Atom Force (eV/Å)' },
  { id: 'bond', legend: 'Bond Length (Å)' },
  { id: 'plane', legend: false },
];
const MAX_LEGEND = 256;
const MAX_ANCHOR_OFFSET = 20000;

/** A bar's floating anchor (ColorBarDrag.js) as a number map, or null. */
function anchorToShare(a) {
  if (!a || !Number.isFinite(a.offsetX) || !Number.isFinite(a.offsetY)) return null;
  return {
    x: Math.round(a.offsetX), y: Math.round(a.offsetY),
    r: a.edgeX === 'right' ? 1 : 0, b: a.edgeY === 'bottom' ? 1 : 0,
  };
}

/** …and back (untrusted: bounded), or null. */
function anchorFromShare(p) {
  if (!p || typeof p !== 'object' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const clamp = (v) => Math.min(Math.max(v, -MAX_ANCHOR_OFFSET), MAX_ANCHOR_OFFSET);
  return { edgeX: p.r ? 'right' : 'left', offsetX: clamp(p.x), edgeY: p.b ? 'bottom' : 'top', offsetY: clamp(p.y) };
}

/** The colour bars' display settings, for captureState(); the Planes bar
 *  only for a .crysviz session (`planes`). */
function captureColorBars({ planes = false } = {}) {
  const live = new Map(listActiveColorBars().map((b) => [b.id, b.instance]));
  /** @type {Record<string, any>} */
  const out = {};
  for (const { id, legend } of COLOR_BARS) {
    if (id === 'plane' && !planes) continue;
    const bar = live.get(id);
    const s = bar?.getSettings();
    const anchor = bar
      ? (bar.isFloating() ? bar.getAnchor() : null)
      : (general[`${id}ColorBarFloating`] ? general[`${id}ColorBarFloatPos`] : null);
    const text = s ? s.legend : general[`${id}LegendText`];
    out[`${id}ColorBarOrientation`] = (s ? s.orientation : general[`${id}ColorBarOrientation`]) === 'vertical' ? 'vertical' : 'horizontal';
    out[`${id}ColorBarFlipSide`] = !!(s ? s.flipSide : general[`${id}ColorBarFlipSide`]);
    if (legend !== false) out[`${id}LegendText`] = text == null || text === legend ? null : String(text).slice(0, MAX_LEGEND);
    out[`${id}ColorBarFloatAt`] = anchorToShare(anchor);
    out[`${id}ColorBarFloating`] = out[`${id}ColorBarFloatAt`] !== null;
    out[`${id}ColorBarLocked`] = !!general[`${id}ColorBarLocked`];
  }
  // Resizing any bar resizes all; null until one was resized.
  out.colorBarSize = Number.isFinite(general.colorBarSize) ? Math.round(general.colorBarSize) : null;
  return out;
}

/** Put saved colour-bar settings back: into `general` for bars built later,
 *  and onto any bar on screen now. Absent keys (older files) change nothing. */
function applyColorBars(display) {
  const has = (key) => display[key] !== undefined;
  if (has('colorBarSize')) {
    const size = display.colorBarSize;
    general.colorBarSize = Number.isFinite(size) && size > 0 ? size : null;
  }
  const live = new Map(listActiveColorBars().map((b) => [b.id, b.instance]));
  for (const { id, legend } of COLOR_BARS) {
    const keys = [`${id}ColorBarOrientation`, `${id}ColorBarFlipSide`,
      `${id}ColorBarFloating`, `${id}ColorBarFloatAt`, `${id}ColorBarLocked`];
    if (legend !== false) keys.push(`${id}LegendText`);
    if (!keys.some(has)) continue;
    const orientation = display[`${id}ColorBarOrientation`] === 'vertical' ? 'vertical' : 'horizontal';
    const flipSide = display[`${id}ColorBarFlipSide`] === true;
    const rawText = display[`${id}LegendText`];
    const text = typeof rawText === 'string' ? rawText.slice(0, MAX_LEGEND) : null;
    const anchor = display[`${id}ColorBarFloating`] === true ? anchorFromShare(display[`${id}ColorBarFloatAt`]) : null;
    general[`${id}ColorBarOrientation`] = orientation;
    general[`${id}ColorBarFlipSide`] = flipSide;
    if (legend !== false) general[`${id}LegendText`] = text;
    general[`${id}ColorBarFloating`] = anchor !== null;
    general[`${id}ColorBarFloatPos`] = anchor;
    general[`${id}ColorBarLocked`] = display[`${id}ColorBarLocked`] === true;
    const bar = live.get(id);
    if (typeof bar?.applySettings !== 'function') continue; // built later: it reads general
    try {
      bar.applySettings({
        floating: anchor !== null, anchor, orientation, flipSide,
        legend: legend === false ? undefined : (text ?? legend), size: general.colorBarSize ?? undefined,
      });
    } catch (err) {
      console.warn(`Restoring the ${id} colour bar failed`, err);
    }
  }
}

// ---------------------------------------------------------------------------
// Crystal planes (PlanesPanel.js): kept per structure in this browser through
// state/structurePrefs.js, and through the same capture/restore saved in
// .crysviz sessions (not in share links) — with each plane's field colour map,
// range, scale and legend (the Planes colour bar's content).
// ---------------------------------------------------------------------------

const MAX_PLANES = 64;
const PLANE_UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Saved planes from a link or file (untrusted): plain records only —
 *  numbers, booleans, short strings, small arrays and objects — each with
 *  its params; the Planes window's restorer fills the rest from defaults. */
function sanitizePlanes(list) {
  if (!Array.isArray(list)) return null;
  const clean = (v, depth = 0) => {
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'string') return v.length <= 256 ? v : undefined;
    if (depth >= 3) return undefined;
    if (Array.isArray(v)) {
      if (v.length > 64) return undefined;
      const a = v.map((x) => clean(x, depth + 1));
      return a.every((x) => x !== undefined) ? a : undefined;
    }
    if (typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v).slice(0, 32)) {
        if (PLANE_UNSAFE_KEYS.has(k) || k.length > 64) continue;
        const c = clean(x, depth + 1);
        if (c !== undefined) out[k] = c;
      }
      return out;
    }
    return undefined;
  };
  return list.slice(0, MAX_PLANES).map((p) => clean(p))
    .filter((p) => p && typeof p === 'object' && !Array.isArray(p)
      && p.params && typeof p.params === 'object' && !Array.isArray(p.params));
}

/**
 * A link or session that shows forces or spins, or a session with a plane
 * coloured by a field, opens those windows: they hold the colour bars (and the
 * controls), which a recipient whose sidebar lacks them would otherwise never
 * see — arrows with no scale. The Planes window opens on that plane.
 */
function revealWindowsForSharedData(structure) {
  const open = (id) => {
    try { openPanel(id); } catch (err) { console.warn(`Opening the ${id} window failed`, err); }
  };
  if (general.forcesActive && structure?.forces?.length) open('forces');
  if (general.spinsActive && structure?.spins?.length) open('spins');
  if ((structure?.planes ?? []).some((p) => p?.visualization === 'Field' && p.field)) {
    open('planes');
    import('./PlanesPanel.js').then((m) => m.selectFirstFieldPlane()).catch((err) => console.warn('Selecting the field plane failed', err));
  }
}

/** The Atoms (by force) and Bonds (by length) colour scales: range, scale,
 *  colour map. The Forces/Spins ones are shared already (forceMin, …). */
function captureColorScales() {
  return {
    atomColorMin: general.ForceMin,
    atomColorMax: general.ForceMax,
    atomColorScale: general.atomColorScale,
    atomColorMap: general.atomColorMap ?? null,
    bondColorMin: general.BondMin,
    bondColorMax: general.BondMax,
    bondColorScale: general.bondColorScale,
    bondColorMap: general.bondsColorMap ?? null,
  };
}

function applyColorScales(display) {
  const num = (v) => (Number.isFinite(v) ? v : null);
  const scale = (v) => (v === 'log' || v === 'linear' ? v : null);
  const cmap = (v) => (typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v) ? v : undefined);
  const set = (key, v) => { if (v != null) general[key] = v; };
  set('ForceMin', num(display.atomColorMin));
  set('ForceMax', num(display.atomColorMax));
  set('atomColorScale', scale(display.atomColorScale));
  if (display.atomColorMap === null) general.atomColorMap = null;
  else set('atomColorMap', cmap(display.atomColorMap));
  set('BondMin', num(display.bondColorMin));
  set('BondMax', num(display.bondColorMax));
  set('bondColorScale', scale(display.bondColorScale));
  if (display.bondColorMap === null) general.bondsColorMap = null;
  else set('bondsColorMap', cmap(display.bondColorMap));
  const live = new Map(listActiveColorBars().map((b) => [b.id, b.instance]));
  for (const [id, min, max, map, sc] of [
    ['atom', general.ForceMin, general.ForceMax, general.atomColorMap, general.atomColorScale],
    ['bond', general.BondMin, general.BondMax, general.bondsColorMap, general.bondColorScale],
  ]) {
    const bar = live.get(id);
    try {
      if (typeof bar?.setRange === 'function') bar.setRange(min, max);
      if (typeof bar?.update === 'function') bar.update(map ?? 'heatmap', sc);
    } catch (err) {
      console.warn(`Restoring the ${id} colour scale failed`, err);
    }
  }
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

/** Per-atom [vx, vy, vz] rows, one per atom. */
function isVelocityList(list, atomCount) {
  return Array.isArray(list) && list.length === atomCount && atomCount > 0
    && list.every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite));
}

const MAX_PLOT_SERIES = 24;

/**
 * A container's plot series (TrajectoryPanel.js: step, temperatureK, etotEv,
 * econsEv, pressure, ...) as plain data: arrays one value per frame, NaN as
 * null. Null when there is none, or it does not line up with the frames.
 * Also the reader's sanitizer: a session is outside input.
 * @param {unknown} series
 * @param {number} frameCount
 * @param {{ fromSession?: boolean }} [opts] fromSession: null back to NaN
 * @returns {Record<string, any[]> | null}
 */
function sanitizePlotSeries(series, frameCount, { fromSession = false } = {}) {
  if (!series || typeof series !== 'object' || Array.isArray(series) || !(frameCount > 0)) return null;
  /** @type {Record<string, any[]>} */
  const out = {};
  let any = false;
  for (const [key, values] of Object.entries(series).slice(0, MAX_PLOT_SERIES)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) || !Array.isArray(values) || values.length !== frameCount) continue;
    const clean = values.map(v => (Number.isFinite(v) ? v : (fromSession ? NaN : null)));
    if (clean.some(Number.isFinite)) any = true;
    out[key] = clean;
  }
  return any ? out : null;
}

/**
 * Collect the full visual state (structure, colors, display settings, style,
 * camera, measurements) — everything EXCEPT window placements, which live in
 * the panel system's own localStorage. Shared by the Share-URL feature and
 * the .crysviz file download (SavePanel).
 */
export function captureState({
  includeFrames = false, includeFields = false, structure: shown = null, container = null, includeMeasurements = true,
  physicsList: givenPhysics = null, diskFramesByReference = false,
} = {}) {
  // Another row than the selected one (ui/KeepStructures.js keeps every row):
  // `structure` is the frame it shows and `container` the row's container.
  // The measurements on screen belong to the selected row only.
  const structure = shown ?? fileBrowser.selectedStructure;
  if (!structure) return null;

  // Volumetric fields are embedded ONLY in the .crysviz file save (includeFields):
  // they are large (base64 float bytes) and must not bloat share URLs or the many
  // other captureState() callers/tests.
  const fields = includeFields ? captureFields(structure) : undefined;

  // Per-atom color overrides — only atoms whose color differs from their element color
  const atomColors = {};
  structure.atoms.forEach((atom, i) => {
    if (atom.color !== atom.elementColor) atomColors[i] = atom.color;
  });

  // Per-atom opacity / size overrides (sparse: only non-default values)
  const atomOpacities = {};
  const atomRadiusScales = {};
  structure.atoms.forEach((atom, i) => {
    const opacity = atom.getOpacity?.() ?? atom.opacity ?? 1;
    if (opacity < 0.999) atomOpacities[i] = opacity;
    const radiusScale = atom.getRadiusScale?.() ?? 1;
    if (Math.abs(radiusScale - 1) > 1e-9) atomRadiusScales[i] = radiusScale;
  });

  // Per-element color overrides — first occurrence per element
  const elementColors = {};
  structure.atoms.forEach((atom, i) => {
    const el = structure.elements[i];
    if (!(el in elementColors)) elementColors[el] = atom.elementColor;
  });

  // Measurements — labels carry the authoritative userData
  const measurementData = !includeMeasurements ? [] : measurements.measureLabels
    .map((l) => {
      const data = l.userData;
      if (!data?.type) return null;
      if (data.type === 'distance') {
        return {
          type: 'distance',
          atom1Ref: serializeMeasurementRef(data.atom1Ref),
          atom2Ref: serializeMeasurementRef(data.atom2Ref),
        };
      }
      if (data.type === 'angle') {
        return {
          type: 'angle',
          atom1Ref: serializeMeasurementRef(data.atom1Ref),
          atom2Ref: serializeMeasurementRef(data.atom2Ref),
          atom3Ref: serializeMeasurementRef(data.atom3Ref),
        };
      }
      return data;
    })
    .filter(d => d && d.type);

  // Whole-trajectory frames (all steps of the active container), so saving an
  // MD/relaxation run preserves every frame — not just the viewed one. Each
  // frame carries its native atom order plus the per-atom force/spin arrows
  // shown on screen (issue #53). Only the .crysviz file save opts in
  // (includeFrames); the share-URL omits them to keep the URL small. When
  // frames are present they are the sole source of truth for geometry — the
  // top-level `structure` field is dropped to avoid duplicating the viewed
  // frame (issue #53), and `selectedFrameIndex` records which one is on screen.
  let frames;
  let selectedFrameIndex;
  let containerSource = null;
  let eosRecord = null;
  let containerRuns = /** @type {object[]} */ ([]);
  let containerSeries = null;
  let diskFrames = null;
  if (includeFrames) {
    const activeContainer = container ?? structureShip.container?.[fileBrowser.selectedRowIndex];
    // A trajectory whose frames are in a file on disk (io/diskFrameStore.js),
    // kept in this browser (ui/KeepStructures.js): the session names the file
    // instead of copying every frame into it.
    const byReference = diskFramesByReference && isDiskFrameStore(activeContainer?.store);
    // Through the container seam: a store-backed trajectory serves frame
    // physics from its typed arrays without materialising Structures. The
    // entries carry Spin/Force objects or plain {vector, scaling} records —
    // serializeArrows reads the same fields off both. (A container whose
    // frames live on disk returns a Promise here; the .crysviz save is not
    // wired for that yet and such containers are not constructed today.)
    const physicsList = byReference ? [] : (givenPhysics ?? (activeContainer ? activeContainer.framePhysicsList() : null));
    if (physicsList && typeof (/** @type {any} */ (physicsList)).then === 'function') {
      throw new Error('This trajectory\'s frames are on disk: capture it with captureStateAsync.');
    }
    if (byReference) {
      const last = activeContainer.frameCount - 1;
      const velocities = activeContainer.frameVelocities?.(last) ?? null;
      diskFrames = {
        ...activeContainer.store.describe(),
        ...(isVelocityList(velocities, activeContainer.store.elementsTable?.[activeContainer.store.meta[last]?.e]?.length ?? -1)
          ? { velocities: { step: last, values: velocities } } : {}),
      };
    }
    const entries = Array.isArray(physicsList) && physicsList.length
      ? physicsList
      : [{
        elements: [...structure.elements],
        lattice: structure.lattice.map(r => [...r]),
        positions: structure.atoms.map(a => [...a.position]),
        forces: structure.forces?.length ? structure.forces : null,
        spins: structure.spins?.length ? structure.spins : null,
        species: siteSpeciesRecord(structure.atoms.map(a => a.species)),
        energy: structure.energy,
        stress: structure.stress?.tensor ?? null,
        dataSource: dataSourceOf(structure),
        velocities: structure.velocities ?? null,
      }];
    const lastFrame = entries.length - 1;
    frames = entries.map((frame, i) => ({
      elements: frame.elements,
      lattice: frame.lattice,
      positions: frame.positions,
      // Mixed / partially occupied sites (model/siteSpecies.js): sparse,
      // only when the frame has any.
      ...(frame.species ? { species: frame.species } : {}),
      ...(frame.forces?.length ? { forces: serializeArrows(frame.forces) } : {}),
      ...(frame.spins?.length ? { spins: serializeArrows(frame.spins, true) } : {}),
      // The frame's energy (eV) and stress (eV/Å³, compression positive,
      // model/Stress.js — the pressure is its trace/3), when it has them, and
      // the frame's own source when a computation in the app gave them
      // (the file's is `dataSource` below).
      ...(Number.isFinite(frame.energy) ? { energy: frame.energy } : {}),
      ...(isStressTensor(frame.stress) ? { stress: frame.stress.map(r => [...r]) } : {}),
      ...(cleanDataSource(frame.dataSource) ? { dataSource: cleanDataSource(frame.dataSource) } : {}),
      // The MD velocities (Å/fs) of the last frame, so "Continue MD" can go on
      // from it after the session is opened again (state v2.17+). Only the
      // last frame: every frame of an MD run has them, and only the tip is
      // ever continued.
      ...(i === lastFrame && isVelocityList(frame.velocities, frame.positions.length)
        ? { velocities: frame.velocities.map(v => [...v]) } : {}),
    }));
    if (byReference) frames = [];
    selectedFrameIndex = Math.max(0, activeContainer ? activeContainer.frameIndexOf(structure) : 0);
    // Where the file's energies, forces and stress came from ("VASP").
    containerSource = cleanDataSource(activeContainer?.dataSource);
    // What an MD run or relaxation in the app ran with: time step, ensemble,
    // thermostat, steps, target pressure, potential, ... (model/runRecords.js).
    containerRuns = sanitizeRunRecords(activeContainer?.runs);
    // An EOS trajectory's fit (eos/eosRecord.js), when it still matches the
    // frames being saved.
    eosRecord = sanitizeEOSRecord(activeContainer?.eos, frames.length);
    // The trajectory plot's per-frame series of an MD run or relaxation
    // (temperature, conserved energy, ...; state v2.17+), which the frames
    // alone cannot give back.
    containerSeries = sanitizePlotSeries(activeContainer?.plotSeries, byReference ? activeContainer.frameCount : frames.length);
  }

  // The errors read from a CIF (model/cifErrors.js), for the viewed
  // structure, aligned with its atoms (`frames[selectedFrameIndex]` or
  // `structure`). Sparse: only when there are any.
  const cifErrors = serializeCifErrors(structure);
  // Site occupancies of the viewed structure for the frame-less capture (the
  // frames carry their own).
  const viewedSpecies = frames ? null : siteSpeciesRecord(structure.atoms.map(a => a.species));
  const polyhedraColour = capturePolyhedraColourState();

  return {
    version: '2.18',
    ...(frames ? { frames, selectedFrameIndex } : {}),
    // Kept trajectories only (never a downloaded file): the frames file.
    ...(diskFrames ? { diskFrames } : {}),
    ...(containerSource ? { dataSource: containerSource } : {}),
    // Optional, .crysviz only: the EOS fit an EOS trajectory carries. Older
    // versions ignore the key and load the frames.
    ...(eosRecord ? { eos: eosRecord } : {}),
    // Optional: Polyhedra ▸ Colour by ▸ Sublattice with its palette, rest,
    // edges and pick (only while it is on; older versions ignore the key).
    ...(polyhedraColour ? { polyhedraColor: polyhedraColour } : {}),
    // State v2.17+: the trajectory plot's series (NaN gaps saved as null).
    ...(containerSeries ? { plotSeries: containerSeries } : {}),
    // State v2.18+: the trajectory's run records (settings and outcome of each
    // MD run or relaxation that made it). Absent = none, or an older state.
    ...(containerRuns.length ? { runs: containerRuns } : {}),
    ...(cifErrors ? { cifErrors } : {}),
    ...(fields ? { fields } : {}),
    // The viewed frame lives in `frames[selectedFrameIndex]` when frames are
    // present (the .crysviz file save); only the share-URL / frame-less capture
    // carries a standalone `structure` (issue #53 — no duplication).
    ...(frames ? {} : {
      structure: {
        elements: [...structure.elements],
        lattice: structure.lattice.map(r => [...r]),
        positions: structure.atoms.map(a => [...a.position]),
        ...(viewedSpecies ? { species: viewedSpecies } : {}),
        // The force and spin arrows on screen, as each .crysviz frame carries
        // them: a share link opens with them drawn (it had only their display
        // settings, so it showed none).
        ...(structure.forces?.length ? { forces: serializeArrows(structure.forces) } : {}),
        ...(structure.spins?.length ? { spins: serializeArrows(structure.spins, true) } : {}),
      },
    }),
    colors: {
      atomColors,
      elementColors,
      useDefaultColors: general.useDefaultColors,
      elementMaterialsMap: general.elementMaterialsMap,
      atomOpacities,
      atomRadiusScales,
      // The per-item / per-category style stores (all stably keyed, so they
      // re-attach after the load-time rebuilds; sparse — only saved when set).
      atomImageStyles: nonEmptyDeepCopy(structure.atomImageStyles),
      bondUserStyles: nonEmptyDeepCopy(structure.bondUserStyles),
      bondCategoryStyles: nonEmptyDeepCopy(structure.bondCategoryStyles),
      polyhedraUserStyles: nonEmptyDeepCopy(structure.polyhedraUserStyles),
      polyhedraCategoryStyles: nonEmptyDeepCopy(structure.polyhedraCategoryStyles),
      polyhedraElementStyles: nonEmptyDeepCopy(structure.polyhedraElementStyles),
      // Ray/path-tracing materials: per-species + per-atom overrides (bond/
      // poly materials ride in their user/category stores above).
      atomMaterials: nonEmptyDeepCopy(structure.atomMaterials),
      atomUserMaterials: nonEmptyDeepCopy(structure.atomUserMaterials),
      spinCategoryStyles: nonEmptyDeepCopy(structure.spinCategoryStyles),
      forceCategoryStyles: nonEmptyDeepCopy(structure.forceCategoryStyles),
      fieldMaterial: nonEmptyDeepCopy(structure.fieldMaterial),
    },
    display: {
      atomSize: general.atomSize,
      bondRadius: general.bondRadius,
      showAtoms: general.showAtoms,
      showBonds: general.showBonds,
      showCharges: general.showCharges,
      showCifErrors: general.showCifErrors,
      showLattice: general.showLattice,
      showPeriodic: general.showPeriodic,
      linkPeriodicCopies: general.linkPeriodicCopies,
      periodicFaceTol: general.periodicFaceTol,
      periodicBounds: general.periodicBounds,
      showPBCBonds: general.showPBCBonds,
      completeFragments: general.completeFragments,
      fragmentIgnoreMetalBonds: general.fragmentIgnoreMetalBonds,
      fragmentMaxRing: general.fragmentMaxRing,
      showAxes: general.showAxes,
      showPolyhedra: general.showPolyhedra,
      completePolyhedra: general.completePolyhedra,
      axesLineWidth: general.axesLineWidth,
      latticeLineWidth: general.latticeLineWidth,
      bondLengths: { ...general.bondLengths },
      bondVisibility: { ...general.bondVisibility },
      atomVisibility: { ...general.atomVisibility },
      focusRegions: nonEmptyDeepCopy(structure.focusRegions),
      selectionGroups: nonEmptyDeepCopy(structure.selectionGroups), // saved selections (StructureInfoPanel/SelectionGroups.js)
      bondCutImmunity: { ...general.bondCutImmunity },
      // Force / spin arrow display (issue #53). Only the values ForceModule/
      // SpinModule read to draw the arrows are persisted — not panel widget
      // state; undefined keys (e.g. never-toggled forcesActive) drop out of the
      // JSON and are left at their defaults on load.
      forcesActive: general.forcesActive,
      forceScale: general.forceScale,
      forceRadius: general.forceRadius,
      forceMin: general.forceMin,
      forceMax: general.forceMax,
      forceColorScale: general.forceColorScale,
      forceLengthLogScale: general.forceLengthLogScale,
      forceColorMap: general.forceColorMap,
      spinsActive: general.spinsActive,
      spinScale: general.spinScale,
      spinRadius: general.spinRadius,
      spinMin: general.spinMin,
      spinMax: general.spinMax,
      spinColorScale: general.spinColorScale,
      spinLengthLogScale: general.spinLengthLogScale,
      spinColorMap: general.spinColorMap,
      spinSpeciesVisibility: nonEmptyDeepCopy(general.speciesVisibility),
      // The colour bars' layout and legends, and the Atoms/Bonds colour scales.
      ...captureColorBars({ planes: includeFrames }),
      ...captureColorScales(),
      // The crystal planes (with their colour maps and legends), when any —
      // in a .crysviz session only (includeFrames), not in a share link.
      ...(includeFrames ? { planes: nonEmptyDeepCopy(captureStructurePrefField('planes', structure)) } : {}),
    },
    style: {
      renderStyle: general.renderStyle,
      renderPipeline: general.renderPipeline,
      depthPeelLayers: general.depthPeelLayers,
      depthPeelMotionLayers: general.depthPeelMotionLayers,
      rtResolutionScale: general.rtResolutionScale,
      rtTiledRender: general.rtTiledRender,
      rtRasterPreview: general.rtRasterPreview,
      rtBackgroundMatch: general.rtBackgroundMatch,
      rtToneMapLegacy: general.rtToneMapLegacy,
      rtReflectivity: general.rtReflectivity,
      ptDenoise: general.ptDenoise,
      ptLightSoftness: general.ptLightSoftness,
      rtDofAperture: general.rtDofAperture,
      rtDofFocus: general.rtDofFocus,
      rtDofDepth: general.rtDofDepth,
      rtGroundPlane: general.rtGroundPlane,
      rtGroundPattern: general.rtGroundPattern,
      rtGroundColor1: general.rtGroundColor1,
      rtGroundColor2: general.rtGroundColor2,
      rtGroundScale: general.rtGroundScale,
      rtGroundOffset: general.rtGroundOffset,
      rtGroundSize: general.rtGroundSize,
      rtGroundReflect: general.rtGroundReflect,
      rtGroundDirection: general.rtGroundDirection,
      rtLightIntensity: general.rtLightIntensity,
      rtAmbient: general.rtAmbient,
      rtSaturation: general.rtSaturation,
      celOutlineWidth: general.celOutlineWidth,
      celHullWidth: general.celHullWidth,
      celOutlineColorMode: general.celOutlineColorMode,
      celOutlineColor: general.celOutlineColor,
      polyEdgeWidth: general.polyEdgeWidth,
      atomsColor: general.atomsColor,
      bondsColor: general.bondsColor,
      background: app.scene?.background ? '#' + app.scene.background.getHexString() : null,
    },
    camera: {
      position: app.camera
        ? [app.camera.position.x, app.camera.position.y, app.camera.position.z]
        : null,
      target: app.controls
        ? [app.controls.target.x, app.controls.target.y, app.controls.target.z]
        : null,
      // The trackball controls roll the camera's up vector freely — without
      // it, position+target restore the view direction but not the rotation.
      up: app.camera
        ? [app.camera.up.x, app.camera.up.y, app.camera.up.z]
        : null,
      quaternion: app.camera
        ? [app.camera.quaternion.x, app.camera.quaternion.y, app.camera.quaternion.z, app.camera.quaternion.w]
        : null,
      pan: app.cameraPan ? [app.cameraPan.x, app.cameraPan.y] : [0, 0],
      zoom: app.camera?.zoom ?? null,
      orthographic: !!app.useOrthographicCamera,
      frustumSize: app.orthographicFrustumSize ?? null,
    },
    measurements: measurementData,
  };
}

/**
 * captureState for a row whose frames may be read from a file on disk
 * (io/diskFrameStore.js): reads them all first. The .crysviz download uses it.
 * @param {Parameters<typeof captureState>[0]} [opts]
 */
export async function captureStateAsync(opts = {}) {
  let physicsList = null;
  if (opts.includeFrames) {
    const container = opts.container ?? structureShip.container?.[fileBrowser.selectedRowIndex];
    const byReference = opts.diskFramesByReference && isDiskFrameStore(container?.store);
    if (byReference) await container.store.flush();
    else physicsList = container ? await container.framePhysicsList() : null;
  }
  return captureState({ ...opts, physicsList });
}

// ---------------------------------------------------------------------------
// POSCAR builder (for encoding into the URL)
// ---------------------------------------------------------------------------

function buildPOSCAR(state) {
  const { elements, lattice, positions } = state.structure;

  // Species RUNS, not one group per element: VASP 5 lets a symbol repeat
  // ("Ba Y Ba" over counts "1 1 1"), so the captured atom order survives.
  //
  // Grouping by element used to permute the atoms here. restoreAtomOrder put
  // structure.atoms back, but NOT structure.periodic, which readPOSCAR builds
  // from the order it parsed — and the renderer colours instance i from
  // atoms[periodic.wrapped.srcIndex[i]]. The two disagreed, so every per-atom
  // colour was drawn on a different atom. Invisible in a unit cell whose atoms
  // already arrive element-grouped; obvious in a supercell, where the tiling
  // interleaves species.
  const species = [];
  const counts = [];
  for (const el of elements) {
    if (species.length && species[species.length - 1] === el) counts[counts.length - 1]++;
    else { species.push(el); counts.push(1); }
  }

  const lines = [
    'Shared via CrysViz',
    '   1.0',
    ...lattice.map(v => v.map(x => x.toFixed(8).padStart(18)).join('')),
    '   ' + species.join('   '),
    '   ' + counts.join('   '),
    'Direct',
    ...positions.map(p => p.map(v => v.toFixed(8).padStart(18)).join('')),
  ];

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Share (capture → encode → clipboard)
// ---------------------------------------------------------------------------

// A share link is https://<base>/#z=<base64url(envelope)>; the QR code carries
// the same envelope as #q=<base32> so it fits QR alphanumeric mode. The
// envelope (io/share/shareEnvelope.js) is a codec byte + deflate-raw(JSON),
// optionally AES-GCM encrypted under a password.
//
// Links made before issue #144 put the payload in the query instead: ?z=
// (deflated JSON), ?state= (plain JSON) and ?e= (encrypted). They are still
// read, forever; they are just no longer written.
const LEGACY_PARAMS = ['state', 'z', 'e'];
// A desktop-app session is served from 127.0.0.1, which a recipient can't
// reach, so its links name the public site; the decoder ignores the domain.
const PUBLIC_BASE = 'https://crysviz.org/';

// Database references (a link that names the database entry instead of carrying
// the coordinates) are only written for, and only fetched from, these hosts —
// https only. A crafted link therefore cannot make a recipient's browser
// contact an arbitrary server.
export const SHARE_REFERENCE_HOSTS = Object.freeze([
  'alexandria.icams.rub.de',
  'optimade.materialsproject.org',
]);

/** Whether a database provenance record may be shared (and fetched) by reference. */
function referenceAllowed(ref) {
  if (ref?.kind === 'alexandria') return typeof ref.id === 'string';
  if (ref?.kind !== 'optimade' || typeof ref.url !== 'string') return false;
  try {
    const url = new URL(ref.url);
    return url.protocol === 'https:' && SHARE_REFERENCE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/** Human name of a reference's source, for the dialog and error messages. */
function referenceSource(ref) {
  return ref.kind === 'alexandria' ? 'Alexandria' : 'the OPTIMADE provider';
}

/** The database provenance of the selected structure's file row (set by the
 *  Paste Text box when a structure is fetched from OPTIMADE or Alexandria), or
 *  null. The codec decides whether the structure still matches it. */
function selectedProvenance() {
  const container = structureShip.container?.[fileBrowser.selectedRowIndex];
  const ref = container?.provenance;
  return referenceAllowed(ref) ? ref : null;
}

/**
 * Payload of a share link for `state`. The one place that picks the codec.
 * @returns {Promise<{ codec: number, jsonBytes: Uint8Array, reference: any }>}
 *   reference: the database reference the link uses instead of coordinates,
 *   or null when the structure is embedded.
 */
async function buildSharePayload(state) {
  const sc = fileBrowser.selectedStructure?.supercell;
  const supercell = sc && (sc.nx || 1) * (sc.ny || 1) * (sc.nz || 1) > 1
    ? { nx: sc.nx || 1, ny: sc.ny || 1, nz: sc.nz || 1 }
    : null;
  const provenance = selectedProvenance();
  const compact = encodeCompact(state, { supercell, reference: provenance });
  return {
    codec: CODEC_COMPACT_V3,
    jsonBytes: new TextEncoder().encode(JSON.stringify(compact)),
    reference: compact.r ? provenance : null,
  };
}

/** Fetch the database structure a compact link refers to, as plain arrays. */
async function fetchReferenceStructure(ref) {
  if (!referenceAllowed(ref)) {
    throw new Error('This link refers to a structure database CrysViz does not load share links from.');
  }
  const label = ref.kind === 'alexandria' ? ref.id : ref.url;
  let result;
  try {
    result = ref.kind === 'alexandria'
      ? await fetchAlexandriaStructure(ref.id)
      : await fetchOptimadeStructure(ref.url);
  } catch (error) {
    throw new Error(`Could not load ${label} from ${referenceSource(ref)}: ${error.message}`);
  }
  const structure = readPOSCAR(result.content, result.fileName);
  return {
    elements: [...structure.elements],
    lattice: structure.lattice.map((row) => [...row]),
    positions: structure.atoms.map((atom) => [...atom.position]),
  };
}

/** Inverse of buildSharePayload: a decoded payload object -> a full state for
 *  applySharedState. Compact links that name a database entry fetch it first. */
async function expandSharePayload(codec, obj) {
  if (codec === CODEC_FULL_JSON) return obj;
  if (codec === CODEC_COMPACT_V3) {
    const ref = compactReference(obj);
    if (!ref) return expandCompact(obj);
    setShareStatus(`Loading ${ref.kind === 'alexandria' ? ref.id : 'the structure'} from ${referenceSource(ref)}...`);
    return expandCompact(obj, { referenceStructure: await fetchReferenceStructure(ref) });
  }
  throw new Error(`Share format ${codec} is not supported by this version of CrysViz.`);
}

/** Write to the app's status line (#status), if present. */
function setShareStatus(text) {
  const el = document.getElementById('status');
  if (el) el.textContent = text;
}

/** The URL a share link is built on: this page without share/debug params,
 *  fragment or trailing index.html — or the public site for desktop sessions. */
function shareBaseURL() {
  if (wasLaunchedByHost()) return new URL(PUBLIC_BASE);
  const url = new URL(window.location.href);
  for (const p of LEGACY_PARAMS) url.searchParams.delete(p);
  // A debugging session's ?debug (debug/debugMode.js) and ?experimental
  // (debug/experimentalMode.js) are this tab's, not the recipient's.
  url.searchParams.delete('debug');
  url.searchParams.delete('experimental');
  url.hash = '';
  url.pathname = url.pathname.replace(/index\.html$/, '');
  return url;
}

/** Copy link and QR parts for an envelope. */
function shareURLs(envelope) {
  const base = shareBaseURL().toString();
  const text = `${base}#z=${bytesToB64URL(envelope)}`;
  return { text, qr: { prefix: `${base}#q=`, payload: bytesToBase32(envelope) } };
}

export async function shareStructure() {
  const state = captureState();
  if (!state) { alert('No structure loaded to share.'); return; }

  const { codec, jsonBytes, reference } = await buildSharePayload(state);
  const plain = shareURLs(await sealEnvelope(jsonBytes, { codec }));

  if (plain.text.length > URL_CONFIRM_CHARS) {
    const kb = (plain.text.length / 1024).toFixed(1);
    const ok = confirm(
      `Warning: the share link is very large (${kb} KB). Some browsers (Safari) and messaging apps may not open it. Continue?`
    );
    if (!ok) return;
  }

  // A dialog, not the address bar: long URLs are truncated there, and the
  // dialog is where the QR code lives. The eager clipboard write is only
  // best-effort now that an await sits between the click and here — some
  // browsers drop user activation across it — so the dialog's Copy button is
  // the path that always works.
  navigator.clipboard?.writeText(plain.text).catch(() => {});

  // Handed to the dialog's optional password field: the same payload,
  // encrypted, as the same kind of link. Null when Web Crypto is unavailable
  // (insecure origin), which tells the dialog to hide the password field.
  const encryptURL = cryptoAvailable()
    ? async (password) => shareURLs(await sealEnvelope(jsonBytes, { codec, password }))
    : null;

  const notes = [];
  if (reference) notes.push(`The structure loads from ${referenceSource(reference)} when the link is opened.`);
  if (plain.text.length > URL_NOTE_CHARS) {
    notes.push(`This link is ${plain.text.length.toLocaleString()} characters long; some chat apps shorten or break links this long.`);
  }
  showShareLink(plain, { encryptURL, lengthNote: notes.join(' ') });
}

// ---------------------------------------------------------------------------
// Restore helpers
// ---------------------------------------------------------------------------

function applyDisplaySettings(display) {
  if (!display) return;

  const setToggle = (id, val) => {
    if (val == null) return;
    const el = document.getElementById(id);
    if (el) el.checked = val;
  };
  const setSlider = (id, valueId, val, decimals) => {
    const s = document.getElementById(id);
    const sv = document.getElementById(valueId);
    if (s) s.value = val;
    if (sv) sv.textContent = Number(val).toFixed(decimals);
  };

  // The size sliders hold [0,1] positions with a quadratic value mapping —
  // write the inverse-mapped position, but show the real value in the span.
  if (display.atomSize != null) {
    general.atomSize = display.atomSize;
    setSlider('atomSize', 'atomSizeValue', sizeValueToSlider(display.atomSize, ATOM_SIZE_RANGE), 2);
    const span = document.getElementById('atomSizeValue');
    if (span) span.textContent = Number(display.atomSize).toFixed(2);
  }
  if (display.bondRadius != null) {
    general.bondRadius = display.bondRadius;
    setSlider('bondWidth', 'bondWidthValue', sizeValueToSlider(display.bondRadius, BOND_RADIUS_RANGE), 2);
    const span = document.getElementById('bondWidthValue');
    if (span) span.textContent = Number(display.bondRadius).toFixed(2);
  }
  if (display.axesLineWidth != null) {
    general.axesLineWidth = display.axesLineWidth;
    setSlider('axesWidth', 'axesWidthValue', display.axesLineWidth, 3);
    updateAxesGizmoWidth();
  }
  if (display.latticeLineWidth != null) {
    // The lattice outline is (re)built after the structure loads, so setting
    // the width here is enough.
    general.latticeLineWidth = display.latticeLineWidth;
    setSlider('latticeWidth', 'latticeWidthValue', display.latticeLineWidth, 3);
  }
  if (display.showAtoms != null)   { general.showAtoms   = display.showAtoms;   setToggle('showAtoms', display.showAtoms); }
  if (display.showBonds != null)   { general.showBonds   = display.showBonds;   setToggle('showBonds', display.showBonds); }
  if (display.showCharges != null) { general.showCharges = display.showCharges; setToggle('showCharges', display.showCharges); }
  if (display.showCifErrors != null) { general.showCifErrors = display.showCifErrors; setToggle('showCifErrorsToggle', display.showCifErrors); }
  if (display.showLattice != null) { general.showLattice = display.showLattice; setToggle('showLattice', display.showLattice); }
  if (display.showPeriodic != null){ general.showPeriodic= display.showPeriodic;setToggle('showPeriodic', display.showPeriodic); }
  if (display.periodicFaceTol != null){ general.periodicFaceTol = display.periodicFaceTol; }
  // Active Cell Boundary (VESTA-style display bounds); the Cell panel rebuilds
  // its inputs from `general` when next opened.
  if (display.periodicBounds != null){ general.periodicBounds = display.periodicBounds; }
  // The Atoms-tab toggle is rebuilt from `general` on the next renderComposition.
  if (display.linkPeriodicCopies != null){ general.linkPeriodicCopies = display.linkPeriodicCopies; }
  if (display.showPBCBonds != null){ general.showPBCBonds= display.showPBCBonds;setToggle('PBCBondToggle', display.showPBCBonds); }
  if (display.completeFragments != null){ general.completeFragments = display.completeFragments; setToggle('completeFragmentsToggle', display.completeFragments); }
  if (display.fragmentIgnoreMetalBonds != null){ general.fragmentIgnoreMetalBonds = display.fragmentIgnoreMetalBonds; }
  if (display.fragmentMaxRing != null){ general.fragmentMaxRing = display.fragmentMaxRing; }
  if (display.showAxes != null) {
    setToggle('showAxes', display.showAxes);
    // The change handler owns the gizmo/legend visibility (ControlsWiring).
    document.getElementById('showAxes')?.dispatchEvent(new Event('change'));
  }
  if (display.showPolyhedra != null) { general.showPolyhedra = display.showPolyhedra; setToggle('showPolyhedra', display.showPolyhedra); }
  if (display.completePolyhedra != null) { general.completePolyhedra = display.completePolyhedra; setToggle('completePolyhedraToggle', display.completePolyhedra); }
  if (display.bondLengths)    Object.assign(general.bondLengths, display.bondLengths);
  if (display.bondVisibility) Object.assign(general.bondVisibility, display.bondVisibility);
  if (display.atomVisibility) Object.assign(general.atomVisibility, display.atomVisibility);
  if (display.bondCutImmunity) Object.assign(general.bondCutImmunity, display.bondCutImmunity);

  // Force / spin arrow display (issue #53). Only general.* is restored — the
  // panels read it live and rebuild their own widgets; the arrows themselves
  // are (re)drawn by applySharedState once the structure's periodic wrap
  // exists. Absent keys keep the current default.
  const setGen = (key, val) => { if (val != null) general[key] = val; };
  setGen('forceScale', display.forceScale);
  setGen('forceRadius', display.forceRadius);
  setGen('forceMin', display.forceMin);
  setGen('forceMax', display.forceMax);
  setGen('forceColorScale', display.forceColorScale);
  setGen('forceLengthLogScale', display.forceLengthLogScale);
  setGen('forceColorMap', display.forceColorMap);
  setGen('spinScale', display.spinScale);
  setGen('spinRadius', display.spinRadius);
  setGen('spinMin', display.spinMin);
  setGen('spinMax', display.spinMax);
  setGen('spinColorScale', display.spinColorScale);
  setGen('spinLengthLogScale', display.spinLengthLogScale);
  setGen('spinColorMap', display.spinColorMap);
  if (display.spinSpeciesVisibility) general.speciesVisibility = { ...display.spinSpeciesVisibility };
  // Never fail a load over a colour bar (see COLOR_BARS above).
  try { applyColorBars(display); } catch (err) { console.warn('Restoring the colour bars failed', err); }
  try { applyColorScales(display); } catch (err) { console.warn('Restoring the colour scales failed', err); }
  if (display.forcesActive != null) { general.forcesActive = display.forcesActive; setToggle('showForcesToggle', display.forcesActive); }
  if (display.spinsActive != null) { general.spinsActive = display.spinsActive; setToggle('showSpinsToggle', display.spinsActive); }
}

/** Render style, color modes and scene background. Runs BEFORE the structure
 *  loads: the initial render then picks these up directly. */
function applyStyleSettings(style) {
  if (!style) return;
  const setSelect = (id, val) => {
    const el = document.getElementById(id);
    if (el && val != null) el.value = val;
  };
  if (style.renderStyle) { general.renderStyle = style.renderStyle; setSelect('renderStyleMenu', style.renderStyle); }
  if (style.renderPipeline) {
    // Unknown ids fall back to 'forward' inside setActivePipeline; the active
    // pipeline is kept when it is the one restored (no rebuild, no redraw).
    ensureActivePipeline(style.renderPipeline);
    // A restored id may be a hidden pipeline (superseded split/sorted) with no
    // dropdown option — rebuild the option list first so the select can hold it.
    rebuildRenderPipelineMenu();
    setSelect('renderPipelineMenu', general.renderPipeline);
  }
  if (style.depthPeelLayers != null) {
    general.depthPeelLayers = style.depthPeelLayers;
    setSelect('depthPeelLayersSlider', style.depthPeelLayers);
  }
  if (style.depthPeelMotionLayers != null) {
    general.depthPeelMotionLayers = style.depthPeelMotionLayers;
    setSelect('depthPeelMotionLayersSlider', style.depthPeelMotionLayers);
  }
  if (style.rtResolutionScale != null) {
    general.rtResolutionScale = style.rtResolutionScale;
    setSelect('rtResolutionScale', style.rtResolutionScale);
  }
  if (style.rtTiledRender != null) {
    general.rtTiledRender = style.rtTiledRender;
    const toggle = /** @type {HTMLInputElement|null} */ (document.getElementById('rtTiledToggle'));
    if (toggle) toggle.checked = style.rtTiledRender;
  }
  if (style.rtRasterPreview != null) {
    general.rtRasterPreview = style.rtRasterPreview;
    const toggle = /** @type {HTMLInputElement|null} */ (document.getElementById('rtPreviewToggle'));
    if (toggle) {
      toggle.checked = style.rtRasterPreview;
      toggle.dispatchEvent(new Event('change'));
    }
  }
  if (style.rtBackgroundMatch != null) {
    general.rtBackgroundMatch = style.rtBackgroundMatch;
    const toggle = /** @type {HTMLInputElement|null} */ (document.getElementById('rtBgMatchToggle'));
    if (toggle) toggle.checked = style.rtBackgroundMatch;
  }
  if (style.rtToneMapLegacy != null) {
    general.rtToneMapLegacy = style.rtToneMapLegacy;
    const toggle = /** @type {HTMLInputElement|null} */ (document.getElementById('rtLegacyToneToggle'));
    if (toggle) toggle.checked = style.rtToneMapLegacy;
  }
  // rtPreviewRestDelay is a hidden config-only setting (no GUI) and is no longer
  // persisted; older saves that still carry the key are simply ignored so they
  // can't override the current default.
  if (style.rtReflectivity != null) {
    general.rtReflectivity = style.rtReflectivity;
    setSelect('rtReflectivity', style.rtReflectivity);
  }
  if (style.ptDenoise != null) {
    general.ptDenoise = style.ptDenoise;
    const toggle = /** @type {HTMLInputElement|null} */ (document.getElementById('ptDenoiseToggle'));
    if (toggle) toggle.checked = style.ptDenoise;
  }
  if (style.ptLightSoftness != null) {
    general.ptLightSoftness = style.ptLightSoftness;
    setSelect('ptLightSoftness', style.ptLightSoftness);
  }
  // DoF aperture (quadratic in the lens radius) and focus depth are mapped
  // sliders: the ELEMENT holds a [0,1] position (see ColorPanel makeTracerSliderRow).
  if (style.rtDofAperture != null) {
    general.rtDofAperture = style.rtDofAperture;
    setSelect('rtDofAperture', dofApertureToSlider(style.rtDofAperture));
  }
  if (style.rtDofFocus != null) {
    general.rtDofFocus = style.rtDofFocus;
    setSelect('rtDofFocus', style.rtDofFocus);
  }
  if (style.rtDofDepth != null) {
    general.rtDofDepth = style.rtDofDepth;
    setSelect('rtDofDepth', sizeValueToSlider(style.rtDofDepth, DOF_DEPTH_RANGE));
  }
  if (style.rtGroundPlane != null) {
    general.rtGroundPlane = style.rtGroundPlane;
    const toggle = /** @type {HTMLInputElement|null} */ (document.getElementById('rtGroundToggle'));
    if (toggle) {
      toggle.checked = style.rtGroundPlane;
      toggle.dispatchEvent(new Event('change')); // also shows/hides the ground options
    }
  }
  if (style.rtGroundPattern != null) { general.rtGroundPattern = style.rtGroundPattern; setSelect('rtGroundPattern', style.rtGroundPattern); }
  // Which side the ground lies on (render/groundDirection.js); older links and
  // sessions have none and keep today's.
  if (style.rtGroundDirection != null) {
    general.rtGroundDirection = cleanGroundDirection(style.rtGroundDirection);
    setSelect('rtGroundDirection', general.rtGroundDirection);
  }
  if (style.rtGroundColor1 !== undefined) {
    general.rtGroundColor1 = style.rtGroundColor1;
    if (style.rtGroundColor1) setSelect('rtGroundColor1', style.rtGroundColor1);
  }
  if (style.rtGroundColor2 !== undefined) {
    general.rtGroundColor2 = style.rtGroundColor2;
    if (style.rtGroundColor2) setSelect('rtGroundColor2', style.rtGroundColor2);
  }
  if (style.rtGroundScale != null) { general.rtGroundScale = style.rtGroundScale; setSelect('rtGroundScale', style.rtGroundScale); }
  if (style.rtGroundOffset != null) { general.rtGroundOffset = style.rtGroundOffset; setSelect('rtGroundOffset', sizeValueToSlider(style.rtGroundOffset, GROUND_OFFSET_RANGE)); }
  if (style.rtGroundSize != null) { general.rtGroundSize = style.rtGroundSize; setSelect('rtGroundSize', sizeValueToSlider(style.rtGroundSize, GROUND_SIZE_RANGE)); }
  if (style.rtGroundReflect != null) { general.rtGroundReflect = style.rtGroundReflect; setSelect('rtGroundReflect', style.rtGroundReflect); }
  // Defensive: the toggle's change-dispatch fires before offset/size restore, so
  // sync the raster disc to the final restored state (placement is re-fixed by
  // the structure load's updateVisualization, which runs after applyStyleSettings).
  updateGroundPlane();
  if (style.rtLightIntensity != null) {
    general.rtLightIntensity = style.rtLightIntensity;
    setSelect('rtLightIntensity', style.rtLightIntensity);
  }
  if (style.rtAmbient != null) {
    general.rtAmbient = style.rtAmbient;
    setSelect('rtAmbient', style.rtAmbient);
  }
  if (style.rtSaturation != null) {
    general.rtSaturation = style.rtSaturation;
    setSelect('rtSaturation', style.rtSaturation);
  }
  if (style.celOutlineWidth != null) general.celOutlineWidth = style.celOutlineWidth;
  if (style.celHullWidth != null) general.celHullWidth = style.celHullWidth;
  if (style.celOutlineColor) general.celOutlineColor = style.celOutlineColor;
  if (style.celOutlineColorMode) {
    general.celOutlineColorMode = style.celOutlineColorMode;
    setSelect('celOutlineColorMenu', style.celOutlineColorMode);
    const customBlock = /** @type {any} */ (document.getElementById('celOutlineCustomColorBlock'));
    if (customBlock) {
      customBlock.hidden = style.celOutlineColorMode !== 'custom';
      // Sync the inline picker's swatch/inputs to the restored custom color.
      if (style.celOutlineColor) customBlock.setHex?.(style.celOutlineColor);
    }
  }
  if (style.polyEdgeWidth != null) {
    general.polyEdgeWidth = style.polyEdgeWidth;
    setSelect('polyEdgeWidth', style.polyEdgeWidth);
  }
  if (style.atomsColor) { general.atomsColor = style.atomsColor; setSelect('atomsMenu', style.atomsColor); }
  if (style.bondsColor) { general.bondsColor = style.bondsColor; setSelect('bondsMenu', style.bondsColor); }
  if (style.background && app?.scene) {
    app.scene.background = new THREE.Color(style.background);
    // Keep the lattice readable against the restored background, like the
    // background picker does (the lattice is built after this runs).
    general.currentLatticeColor = getContrastingBorder(style.background);
    syncSceneTone();
  }
  // Refresh any existing hull outline materials for the restored color mode /
  // background ('auto' depends on the background just applied above).
  setCelOutlineColor();
}

function applyAtomColors(colors, structure) {
  if (!colors || !structure) return;

  if (colors.useDefaultColors != null) general.useDefaultColors = colors.useDefaultColors;

  // Element-Materials-Map id (state v2.15+). Absent key = a pre-map state,
  // authored when everything defaulted to the plain standard material — force
  // 'standard' (NOT the fresh-session 'crysviz' default) so the saved look is
  // reproduced. Only the select VALUE is synced: dispatching 'change' would
  // run the dropdown's reset-manual-edits handler and wipe the materials
  // restored below.
  general.elementMaterialsMap = colors.elementMaterialsMap ?? 'standard';
  const materialsMapSelect = /** @type {HTMLSelectElement | null} */ (
    document.getElementById('atomsElementMaterialsMapMenu'));
  if (materialsMapSelect) materialsMapSelect.value = general.elementMaterialsMap;

  if (colors.elementColors) {
    structure.atoms.forEach((atom, i) => {
      const el = structure.elements[i];
      if (colors.elementColors[el] != null) {
        atom.elementColor = colors.elementColors[el];
        atom.color = colors.elementColors[el];
      }
    });
  }

  if (colors.atomColors) {
    Object.entries(colors.atomColors).forEach(([idx, color]) => {
      const atom = structure.atoms[parseInt(idx)];
      if (atom) atom.color = color;
    });
  }

  // Per-atom opacity/size overrides; updateAtoms() (run by the caller) pushes
  // both to the instanced mesh.
  if (colors.atomOpacities) {
    Object.entries(colors.atomOpacities).forEach(([idx, value]) => {
      structure.atoms[parseInt(idx)]?.setOpacity?.(value);
    });
  }
  if (colors.atomRadiusScales) {
    Object.entries(colors.atomRadiusScales).forEach(([idx, value]) => {
      structure.atoms[parseInt(idx)]?.setRadiusScale?.(value);
    });
  }

  // Per-periodic-copy overrides: keys are stable ("srcIndex:dx,dy,dz") and the
  // element sanity check in getAtomImageStyle drops any that no longer match;
  // the caller's updateAtoms() applies them.
  if (colors.atomImageStyles) {
    structure.atomImageStyles = JSON.parse(JSON.stringify(colors.atomImageStyles));
  }

  // Per-bond / per-polyhedron style stores. This runs after restoreAtomOrder
  // (see applySharedState), so the wrapped-index bondUserStyles keys match the
  // corrected atom order when the caller's rebuildBonds() re-applies them;
  // stale keys are silently ignored by the stores' element/geometry checks.
  for (const k of ['bondUserStyles', 'bondCategoryStyles', 'polyhedraUserStyles', 'polyhedraCategoryStyles', 'polyhedraElementStyles', 'atomMaterials', 'atomUserMaterials', 'spinCategoryStyles', 'forceCategoryStyles', 'fieldMaterial']) {
    if (colors[k]) structure[k] = JSON.parse(JSON.stringify(colors[k]));
  }
}

// readPOSCAR wraps every fractional coordinate into [0,1), so a saved position
// of 1.0 (or -1e-12) comes back as 0. Normalise both sides or the lookup misses
// and the whole reorder is abandoned.
function atomKey(element, position) {
  return [
    element,
    ...position.map(v => normalizeFractional(Number(v)).toFixed(8)),
  ].join('|');
}

/** Put the saved site occupancies (model/siteSpecies.js) back on a freshly
 *  read structure. The record is aligned with the saved atoms; each atom is
 *  matched by element and position first, so an atom the POSCAR round trip
 *  moved or reordered is left alone rather than given another site's species. */
function applySiteSpecies(saved, structure) {
  if (!saved?.species || !structure?.atoms?.length) return;
  restoreSiteSpecies(structure.atoms, saved.species, (i) => (
    Array.isArray(saved.positions?.[i]) && structure.elements[i] === saved.elements?.[i]
    && atomKey(structure.elements[i], structure.atoms[i].position) === atomKey(saved.elements[i], saved.positions[i])));
}

/** Put the loaded atoms in the saved order; false when it could not (the
 *  per-atom state that relies on the order is then best left alone). */
function restoreAtomOrder(savedStructure, loadedStructure) {
  if (!savedStructure || !loadedStructure?.atoms?.length) return false;

  const buckets = new Map();
  loadedStructure.atoms.forEach((atom, i) => {
    const key = atomKey(loadedStructure.elements[i], atom.position);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({
      element: loadedStructure.elements[i],
      atom,
    });
  });

  const reorderedAtoms = [];
  const reorderedElements = [];

  for (let i = 0; i < savedStructure.elements.length; i++) {
    const key = atomKey(savedStructure.elements[i], savedStructure.positions[i]);
    const bucket = buckets.get(key);
    if (!bucket?.length) {
      console.warn('Failed to restore original atom order for shared structure at index', i, key);
      return false;
    }

    const match = bucket.shift();
    reorderedAtoms.push(match.atom);
    reorderedElements.push(match.element);
  }

  loadedStructure.atoms = reorderedAtoms;
  loadedStructure.elements = reorderedElements;
  loadedStructure.uniqueElements = [...new Set(reorderedElements)];
  return true;
}

/** No atom of the structure has a colour, opacity or size of its own. */
function atomsLookAsLoaded(structure) {
  return structure.atoms.every((a) => a.color === a.defaultColor && a.elementColor === a.defaultColor
    && (a.opacity ?? 1) === 1 && (a.elementOpacity ?? 1) === 1 && (a.radiusScale ?? 1) === 1);
}

/** A lattice: three rows of three finite numbers. */
function isLattice(l) {
  return Array.isArray(l) && l.length === 3
    && l.every((row) => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite));
}

/**
 * A session's frames as store physics, when every frame is plain: elements,
 * a lattice, fractional positions, and at most forces without per-arrow
 * styles, energy, stress, source and (last frame) velocities. Null when one
 * is not (spins, mixed sites, styled arrows, anything malformed): those take
 * the full path through Structures.
 * @param {any[]} frames
 * @returns {{frames: import('../model/TrajectoryFrameStore.js').FramePhysics[], velocities: Map<number, number[][]>} | null}
 */
function plainFramePhysics(frames) {
  const out = [];
  const velocities = new Map();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const n = Array.isArray(f?.elements) ? f.elements.length : -1;
    if (n <= 0 || !f.elements.every((e) => typeof e === 'string' && e)) return null;
    if (!Array.isArray(f.positions) || f.positions.length !== n || !isLattice(f.lattice)) return null;
    if (f.species || (Array.isArray(f.spins) && f.spins.length)) return null;
    const positions = new Float64Array(n * 3);
    for (let a = 0; a < n; a++) {
      const p = f.positions[a];
      if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return null;
      positions[a * 3] = p[0]; positions[a * 3 + 1] = p[1]; positions[a * 3 + 2] = p[2];
    }
    let forces = null;
    if (Array.isArray(f.forces) && f.forces.length) {
      if (f.forces.length !== n) return null;
      forces = new Float64Array(n * 3);
      for (let a = 0; a < n; a++) {
        const force = f.forces[a];
        const v = force?.vector;
        if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) return null;
        if (force.color || force.hidden || force.material || (force.scaling != null && force.scaling !== 1)) return null;
        forces[a * 3] = v[0]; forces[a * 3 + 1] = v[1]; forces[a * 3 + 2] = v[2];
      }
    }
    const source = cleanDataSource(f.dataSource);
    out.push({
      elements: f.elements.slice(),
      spinFrame: { fileSaxis: [0, 0, 1] },
      lattice: f.lattice.map((row) => [...row]),
      positions,
      forces,
      spinVectors: null,
      spinRaw: null,
      energy: Number.isFinite(f.energy) ? f.energy : null,
      stress: isStressTensor(f.stress) ? f.stress.map((row) => [...row]) : null,
      ...(source ? { dataSource: source } : {}),
    });
    if (isVelocityList(f.velocities, n)) velocities.set(i, f.velocities.map((v) => [...v]));
  }
  return { frames: out, velocities };
}

/** A saved frame's MD velocities (v2.17+, the last frame only), on the
 *  structure once its atoms are back in the saved order. */
function applyVelocities(saved, structure) {
  if (isVelocityList(saved?.velocities, structure.atoms.length)) {
    structure.velocities = saved.velocities.map((v) => [...v]);
  }
}

/** Rebuild the Force/Spin arrow objects saved in a .crysviz frame and attach
 *  them to the structure, which must already have had its atom order restored
 *  (arrows are index-aligned to structure.atoms, like the file readers build
 *  them). A saved `color` marks a pinned per-arrow pick, so it becomes
 *  userColor; otherwise the colormap recomputes color when the arrows draw. */
function applyArrows(saved, structure) {
  if (!structure) return;
  if (saved?.forces?.length) {
    structure.forces = saved.forces.map((f) => {
      const force = new Force({ vector: [...f.vector], scaling: f.scaling ?? null, color: f.color ?? null });
      if (f.color) force.userColor = force.color;
      if (f.material) force.userMaterial = JSON.parse(JSON.stringify(f.material));
      if (f.hidden) force.hidden = true;
      return force;
    });
  }
  if (saved?.spins?.length) {
    structure.spins = saved.spins.map((s) => {
      const spin = new Spin({
        vector: [...s.vector], scaling: s.scaling ?? null, color: s.color ?? null,
        atomIndex: s.atomIndex ?? null, element: s.element ?? null,
        position: s.position ? [...s.position] : null,
      });
      if (s.color) spin.userColor = spin.color;
      if (s.material) spin.userMaterial = JSON.parse(JSON.stringify(s.material));
      if (s.hidden) spin.hidden = true;
      return spin;
    });
  }
}

/** Rebuild volumetric fields embedded in a .crysviz and re-attach them to the
 *  loaded structure, replicating the CHGCAR/cube reader's post-attach sequence
 *  (fieldBrowser.setCatalog -> setSelectedField -> setActiveField ->
 *  updateField) plus the isosurface material restore. Synchronous, like the
 *  rest of the state restore. A field saved hidden stays hidden (updateField
 *  early-returns on !isVisible). */
function restoreFields(fieldState, structure) {
  const savedFields = fieldState?.fields;
  if (!savedFields?.length || !structure) return;

  const fields = savedFields.map((f) => new Field({
    label: f.label,
    nx: f.nx, ny: f.ny, nz: f.nz,
    origin: f.origin, voxel: f.voxel,
    // Share payloads are untrusted: only a literal false restores a block.
    periodic: f.periodic === false ? false : true,
    component: f.component,
    isoValue: f.isoValue,
    useAbsoluteIsoValue: f.useAbsoluteIsoValue,
    isVisible: f.isVisible,
    minValue: f.minValue, maxValue: f.maxValue,
    absMinValue: f.absMinValue, absMaxValue: f.absMaxValue,
    values: f.values ? base64ToFloat32(f.values) : null,
  }));

  structure.volumetricFields = new FieldContainer({
    fileName: fieldState.fileName,
    source: fieldState.source,
    fields,
  });

  const selectedIndex = Math.min(Math.max(fieldState.selectedIndex ?? 0, 0), fields.length - 1);

  // Drive the browser from the container's own catalog rather than a separate
  // flat list, so the panel and the saved structure agree on one source of
  // truth. A .crysviz session only ever stores fully-materialised fields, so
  // this catalog is flat and every entry is loaded — setCatalog re-selects
  // index 0 and the saved index is applied straight after.
  fieldBrowser.setCatalog(structure.volumetricFields.catalog);
  fieldBrowser.setSelectedField(selectedIndex);
  const selected = fieldBrowser.selectedField;
  if (!selected) return;

  // The saved useAbsoluteIsoValue is already on the Field (a boolean, not null),
  // so pass it explicitly rather than letting setActiveField re-derive it.
  setActiveField(selected, selected.useAbsoluteIsoValue);
  updateField(selected.isoValue);

  // Isosurface material (positive/negative colors + opacity) — module globals.
  if (fieldState.isoSettings) {
    setIsosurfaceMaterialSettings(fieldState.isoSettings);
    applyMaterialSettingsToStoredIsosurfaces(groups.isosurfaceGroup, fieldState.isoSettings);
  }

  // The Field window is greyed until a structure carries volumetric fields.
  refreshPanelAvailability();
}

function restoreCamera(camState) {
  if (!camState?.position || !camState?.target) return Promise.resolve();
  try {
    // Camera type first: switching rebuilds app.camera at a default pose, so
    // it must precede the pose restore.
    if (camState.orthographic != null && camState.orthographic !== app.useOrthographicCamera) {
      app.useOrthographicCamera = camState.orthographic;
      const toggle = document.getElementById('orthographicCamera');
      if (toggle) /** @type {HTMLInputElement} */ (toggle).checked = camState.orthographic;
      switchCameraType();
    }
    if (camState.orthographic && camState.frustumSize != null) {
      app.orthographicFrustumSize = camState.frustumSize;
      resizeRenderer(camState.frustumSize); // re-derives the ortho frustum planes
    }
    applyCameraSnapshot({
      position: new THREE.Vector3(...camState.position),
      target: new THREE.Vector3(...camState.target),
      up: camState.up ? new THREE.Vector3(...camState.up) : app.camera.up.clone(),
      quaternion: camState.quaternion ? new THREE.Quaternion(...camState.quaternion) : null,
      pan: Array.isArray(camState.pan)
        ? { x: Number.isFinite(camState.pan[0]) ? camState.pan[0] : 0,
          y: Number.isFinite(camState.pan[1]) ? camState.pan[1] : 0 }
        : { x: 0, y: 0 },
      zoom: camState.zoom,
      orthographicFrustumSize: camState.orthographic ? camState.frustumSize : null,
    });
    return Promise.resolve();
  } catch (error) {
    return Promise.reject(error);
  }
}

function restoreMeasurements(measurementData) {
  if (!measurementData?.length) return Promise.resolve();

  // Measurement refs resolve against the loaded structure's periodic wrap. That
  // wrap is usually ready synchronously, but can lag behind on a heavy structure
  // or the file-load path. A single fixed 200 ms delay used to fire before the
  // wrap existed and then silently `return`, dropping every measurement with no
  // retry — the reason a saved measurement did not reliably survive a reload.
  // Poll until the wrap is present (applied immediately in the common case),
  // capped so a structure that never wraps can't spin forever.
  const stepMs = 100;
  const maxWaitMs = 3000;
  let waited = 0;

  return new Promise((resolve, reject) => {
    const apply = () => {
    const wrapped = fileBrowser.selectedStructure?.periodic?.visibleWrapped;
    if (!wrapped) {
      waited += stepMs;
      if (waited <= maxWaitMs) setTimeout(apply, stepMs);
      else reject(new Error('Structure wrap was not ready for saved measurements'));
      return;
    }

    measurementData.forEach(m => {
      if (m.type === 'distance' && (m.atom1Ref || m.atom1Index != null) && (m.atom2Ref || m.atom2Index != null)) {
        const a1 = makeAtomProxy(wrapped, m.atom1Ref ?? { atomIndex: m.atom1Index, atomPosition: m.atom1Position });
        const a2 = makeAtomProxy(wrapped, m.atom2Ref ?? { atomIndex: m.atom2Index, atomPosition: m.atom2Position });
        if (a1 && a2) addDistanceMeasurement(a1, a2);
      } else if (m.type === 'angle' && (m.atom1Ref || m.atom1Index != null) && (m.atom2Ref || m.atom2Index != null) && (m.atom3Ref || m.atom3Index != null)) {
        const a1 = makeAtomProxy(wrapped, m.atom1Ref ?? { atomIndex: m.atom1Index, atomPosition: m.atom1Position });
        const a2 = makeAtomProxy(wrapped, m.atom2Ref ?? { atomIndex: m.atom2Index, atomPosition: m.atom2Position });
        const a3 = makeAtomProxy(wrapped, m.atom3Ref ?? { atomIndex: m.atom3Index, atomPosition: m.atom3Position });
        if (a1 && a2 && a3) addAngleMeasurement(a1, a2, a3);
      }
    });
      resolve();
    };

    apply();
  });
}

function makeAtomProxy(wrapped, ref) {
  const atomIndex = ref?.atomIndex;
  const structure = fileBrowser.selectedStructure;

  // Resolve against structure.atoms by POSITION, not by atomIndex. atomIndex is
  // fragile across a reload — a supercell round-trips through buildPOSCAR (which
  // re-groups atoms by element), so the same source index points at a different
  // atom, AND the periodic wrap's srcIndex can be out of sync with the reordered
  // atoms. Resolving by index (or by the wrap's srcIndex) then lands on the
  // wrong atom / wrong periodic image — visible as measurements that jump to a
  // different cell after sharing, especially when both endpoints sit on a
  // boundary.
  //
  // The ref carries `lastResolvedFrac`: the picked copy's fractional position in
  // the saved lattice, which is the SAME lattice on reload. We find the base
  // atom whose own fractional position differs from it by an integer lattice
  // translation — that gives a self-consistent { atomIndex, imageOffset } pair
  // in the current structure, independent of any renumbering. (`atomPosition` is
  // the legacy Cartesian form of the same information.)
  let targetFrac = null;
  if (Array.isArray(ref?.lastResolvedFrac)) {
    targetFrac = ref.lastResolvedFrac;
  } else if (ref?.atomPosition?.length && structure?.lattice) {
    targetFrac = cartToFractional(ref.atomPosition, structure.lattice);
  }

  if (targetFrac && structure?.atoms?.length && structure.lattice) {
    let bestJ = -1;
    let bestResidual = Infinity;
    let bestOffset = null;
    for (let j = 0; j < structure.atoms.length; j++) {
      if (ref?.element && structure.elements?.[j] && structure.elements[j] !== ref.element) continue;
      const baseFrac = structure.atoms[j].position;
      const offset = targetFrac.map((value, axis) => Math.round(value - baseFrac[axis]));
      // Residual after removing the integer translation — zero for the true atom.
      const residual = targetFrac.reduce((sum, value, axis) => sum + Math.abs(value - baseFrac[axis] - offset[axis]), 0);
      if (residual < bestResidual) { bestResidual = residual; bestJ = j; bestOffset = offset; }
    }
    if (bestJ >= 0 && bestResidual < 0.05) {
      const wrappedFrac = structure.atoms[bestJ].position.map((value, axis) => value + bestOffset[axis]);
      const cart = fracToCart([wrappedFrac], structure.lattice)[0];
      return {
        position: new THREE.Vector3(...cart),
        userData: {
          atomIndex: bestJ,
          element: structure.elements?.[bestJ] ?? ref?.element ?? '?',
          wrappedFrac,
        },
      };
    }
  }

  // Legacy fallback: no saved position at all — resolve by atomIndex, honouring
  // imageOffset if present (never grab the first source-index match, which is
  // the base copy).
  for (let i = 0; i < wrapped.cart.length; i++) {
    const srcIdx = wrapped.srcIndex ? wrapped.srcIndex[i] : i;
    if (srcIdx !== atomIndex) continue;
    const candidate = {
      position: new THREE.Vector3(...wrapped.cart[i]),
      userData: {
        atomIndex: srcIdx,
        element: wrapped.elements[i],
        instanceId: i,
        wrappedFrac: wrapped.frac?.[i] ? [...wrapped.frac[i]] : null,
      },
    };
    if (Array.isArray(ref?.imageOffset) && candidate.userData.wrappedFrac) {
      const baseFrac = structure?.atoms?.[atomIndex]?.position;
      if (baseFrac) {
        const candidateOffset = candidate.userData.wrappedFrac.map((value, axis) => Math.round(value - baseFrac[axis]));
        if (candidateOffset.every((value, axis) => value === ref.imageOffset[axis])) return candidate;
      }
    }
    if (!Array.isArray(ref?.imageOffset)) return candidate;
  }

  if (Array.isArray(ref?.imageOffset) && structure?.atoms?.[atomIndex]) {
    const baseFrac = structure.atoms[atomIndex].position;
    const wrappedFrac = baseFrac.map((value, axis) => value + ref.imageOffset[axis]);
    const cart = fracToCart([wrappedFrac], structure.lattice)[0];
    return {
      position: new THREE.Vector3(...cart),
      userData: {
        atomIndex,
        element: structure.elements?.[atomIndex] ?? '?',
        wrappedFrac,
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Load from URL
// ---------------------------------------------------------------------------

/**
 * Where a share payload sits in `urlString`, whatever its domain: the fragment
 * (#z= base64url, #q= base32) or a legacy query param. Null for anything else,
 * including #load-file= and plain URLs.
 * @param {string} urlString
 * @returns {{ kind: 'z'|'q'|'state'|'legacy-z'|'e', value: string } | null}
 */
export function findSharePayload(urlString) {
  let url;
  try { url = new URL(String(urlString).trim()); } catch { return null; }
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  if (fragment.get('z')) return { kind: 'z', value: fragment.get('z') };
  if (fragment.get('q')) return { kind: 'q', value: fragment.get('q') };
  if (url.searchParams.get('e')) return { kind: 'e', value: url.searchParams.get('e') };
  if (url.searchParams.get('z')) return { kind: 'legacy-z', value: url.searchParams.get('z') };
  if (url.searchParams.get('state')) return { kind: 'state', value: url.searchParams.get('state') };
  return null;
}

/** Decode a payload found by findSharePayload to a full state, or null when
 *  the user cancelled the password prompt. */
async function decodeSharePayload({ kind, value }) {
  const normalized = value.trim().replace(/\s+/g, '');
  if (normalized.includes('...')) {
    throw new Error('Shared URL appears truncated (contains "..."). Copy the full link from the share dialog.');
  }
  const parse = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
  if (kind === 'z' || kind === 'q') {
    const bytes = kind === 'z' ? b64URLToBytes(normalized) : base32ToBytes(normalized);
    const opened = await openEnvelope(bytes, { requestPassword: promptSharePassword });
    if (!opened) return null;
    return expandSharePayload(opened.codec, parse(opened.json));
  }
  // Legacy query forms. URLSearchParams turned any '+' of old standard-base64
  // links into spaces; b64URLToBytes maps them back.
  const bytes = b64URLToBytes(value);
  if (kind === 'e') {
    const json = await openLegacyEncrypted(bytes, { requestPassword: promptSharePassword });
    return json ? parse(json) : null;
  }
  if (kind === 'legacy-z') return parse(await inflateRaw(bytes));
  return parse(bytes);
}

/**
 * Open a share link in this session: decode its payload (any domain — the
 * link may name crysviz.org, a local server or the desktop app) and apply it.
 * Used at boot for the page's own URL and by the Paste Text box.
 * @param {string} urlString
 * @returns {Promise<boolean>} false when there is no payload or the password
 *   prompt was cancelled; throws when the payload can't be decoded or applied
 */
export async function openShareLink(urlString) {
  const found = findSharePayload(urlString);
  if (!found) return false;

  // Progress over the 3D view for every step (ui/BootProgress.js): a large
  // styled link spends seconds building the structure, polyhedra and
  // measurements on the main thread, so each step is painted before it runs.
  // At start-up the bar is already most of the way (ui/BootProgress.js).
  const progress = shareProgressScale();
  setLoadStep('Opening the shared structure…', { fraction: progress(0.15) });
  await nextPaint();
  try {
    let state;
    try {
      state = await decodeSharePayload(found);
    } catch (e) {
      const invalidChars = [...found.value].filter(c => !/[A-Za-z0-9\-_+/= ]/.test(c));
      console.error('Failed to decode shared state:', e,
        'kind:', found.kind, 'length:', found.value.length,
        'invalid chars:', invalidChars.slice(0, 10));
      throw new Error(`Failed to decode shared state: ${e.message}`);
    }
    if (state === null) return false; // password prompt cancelled

    const warnings = Array.isArray(state.shareWarnings) ? state.shareWarnings : [];
    await applySharedStateWithProgress(state, 'shared.vasp', 'Shared state could not be applied.', progress);
    general.sharedStructureLoaded = true;
    if (warnings.length) {
      console.warn('Share link:', warnings.join(' '));
      setShareStatus(warnings.join(' '));
    }
    return true;
  } finally {
    finishLoadProgress();
  }
}

/** Map a share load's own progress (0–1) onto the bar: the whole bar when it
 *  opens on its own (Paste Text, a .crysviz file), its last stretch when it is
 *  the last step of start-up. */
function shareProgressScale() {
  const base = isLoadProgressShown() ? 0.8 : 0;
  return (f) => base + (1 - base) * f;
}

/** applySharedState + waitForStateRestoration, each step shown on the
 *  progress overlay first. Throws `failMessage` when the state cannot be
 *  applied. */
async function applySharedStateWithProgress(state, fileName, failMessage, progress = shareProgressScale(), diskStore = null) {
  // The view is drawn once, when everything is in (render/AnimateModule.js
  // holdRendering): not after each step, and not the old scene again.
  const releaseRendering = holdRendering();
  try {
    const viewed = state.structure ?? (Array.isArray(state.frames) ? state.frames[state.selectedFrameIndex ?? 0] : null);
    const atoms = viewed?.elements?.length ?? 0;
    setLoadStep(`Building the structure${atoms ? ` (${atoms.toLocaleString('en-US')} atoms)` : ''}…`, { fraction: progress(0.45) });
    await nextPaint();
    if (!applySharedState(state, fileName, { diskStore })) throw new Error(failMessage);
    const extras = [
      (general.showPolyhedra || general.completePolyhedra) && 'polyhedra',
      state.measurements?.length && 'measurements',
    ].filter(Boolean);
    setLoadStep(extras.length ? `Drawing the ${extras.join(' and ')}…` : 'Drawing…', { fraction: progress(0.8) });
    await nextPaint();
    await waitForStateRestoration();
  } finally {
    releaseRendering();
  }
}

/** Boot-time loader for a share link in the page's own URL. */
export async function loadSharedStructure() {
  const loaded = await openShareLink(window.location.href);
  if (!loaded) return false;

  // Clean URL: drop the payload so a reload or bookmark doesn't re-apply it.
  const newUrl = new URL(window.location.href);
  for (const p of LEGACY_PARAMS) newUrl.searchParams.delete(p);
  if (/^#(z|q)=/.test(newUrl.hash)) newUrl.hash = '';
  window.history.replaceState({}, document.title, newUrl.toString());
  return true;
}

/** A 3×3 tensor of finite numbers (a stored stress, model/Stress.js). */
function isStressTensor(t) {
  return Array.isArray(t) && t.length === 3
    && t.every((row) => Array.isArray(row) && row.length === 3 && row.every((v) => Number.isFinite(v)));
}

/**
 * A saved frame's energy, stress and source onto its rebuilt structure
 * (.crysviz sessions; older ones and links carry none, which leaves the
 * structure without them as before).
 * @param {any} frame the saved frame
 * @param {import('../model/Structure.js').Structure} structure
 * @param {unknown} [fallbackSource] the session's file-wide source
 */
function applyFrameScalars(frame, structure, fallbackSource = null) {
  structure.energy = Number.isFinite(frame?.energy) ? frame.energy : null;
  structure.stress = isStressTensor(frame?.stress) ? new Stress({ tensor: frame.stress.map((r) => [...r]) }) : null;
  structure.dataSource = cleanDataSource(frame?.dataSource) ?? cleanDataSource(fallbackSource);
}

/**
 * Apply a captured state (see captureState): load its structure and restore
 * colors, display/style settings, camera and measurements. Shared by the
 * ?state= share-URL loader and the .crysviz file loader.
 * @returns {boolean} whether the state was applied
 */
export function applySharedState(state, fileName = 'shared.vasp', { diskStore = null } = {}) {
  // Polyhedra wait for the restored atom order and styles (one compute, not
  // two: render/PolyhedraModule.js holdPolyhedra). On a failed restore any
  // held request still runs, so the view is not left with stale polyhedra.
  holdPolyhedra();
  let applied = false;
  try {
    applied = applySharedStateHeld(state, fileName, diskStore);
    return applied;
  } finally {
    if (releasePolyhedra() && !applied) updatePolyhedra();
  }
}

function applySharedStateHeld(state, fileName, diskStore = null) {
  if (!state?.version?.startsWith('2')) {
    console.warn('State version not supported:', state?.version);
    return false;
  }

  // Apply display/style settings before loading so parsePOSCAR renders with them
  applyDisplaySettings(state.display);
  applyStyleSettings(state.style);
  // Colour by ▸ Sublattice (a session saved with it on): set before the
  // polyhedra are built, so the first build draws it. Without the key the
  // window's Colour by stays as it is.
  applyPolyhedraColourState(state.polyhedraColor);

  // A saved trajectory carries every frame in `frames`; older single-frame
  // files (and the share-URL) carry only `structure`. New .crysviz files omit
  // the redundant top-level `structure` entirely (issue #53) — the viewed frame
  // is frames[selectedFrameIndex]; `viewed` resolves either form.
  // A kept trajectory whose frames are in a file on disk, opened by
  // loadCrysvizFile for ui/KeepStructures.js only (a file or link from
  // elsewhere never names files in this browser).
  const disk = diskStore;
  const frames = disk
    ? Array.from({ length: disk.frameCount }, () => null)
    : (Array.isArray(state.frames) ? state.frames : null);
  const multiFrame = !!disk || !!(frames && frames.length > 1);
  const selectedFrameIndex = frames
    ? Math.min(Math.max(state.selectedFrameIndex ?? 0, 0), frames.length - 1)
    : 0;
  const viewed = state.structure ?? (disk ? {} : (frames ? frames[selectedFrameIndex] : null));
  if (!viewed) {
    console.warn('State has neither frames nor a structure to load.');
    return false;
  }
  let trajectoryContainer = null;
  // Whether the viewed frame's atoms are back in the saved order (the CIF
  // errors below are aligned with it).
  let viewedOrdered = false;

  // Load structure (synchronous — triggers updateVisualization internally)
  try {
    const plain = multiFrame && !disk ? plainFramePhysics(frames) : null;
    if (disk) {
      trajectoryContainer = TrajectoryContainer.onStore(fileName, disk);
      const v = state.diskFrames.velocities;
      if (v && Number.isInteger(v.step) && v.step >= 0 && v.step < disk.frameCount
        && isVelocityList(v.values, disk.elementsTable[disk.meta[v.step].e].length)) {
        trajectoryContainer.setFrameVelocities(v.step, v.values.map((row) => [...row]));
      }
      viewedOrdered = true;
    } else if (plain) {
      // Plain frames (no spins, mixed sites or styled arrows — an MD run, a
      // relaxation, most trajectories) go straight into the store, in their
      // own atom order and full precision; no Structure is built per frame.
      trajectoryContainer = TrajectoryContainer.fromPhysics(fileName, plain.frames, plain.velocities);
      viewedOrdered = true;
    } else if (multiFrame) {
      // Rebuild each frame's Structure, restoring its native atom order (buildPOSCAR
      // groups by element) so per-atom indices stay stable across the trajectory,
      // then re-attach that frame's force/spin arrows (index-aligned to atoms).
      const structures = frames.map((f, i) => {
        const s = readPOSCAR(buildPOSCAR({ structure: f }), fileName);
        applySiteSpecies(f, s);
        applyFrameScalars(f, s);
        const ordered = restoreAtomOrder(f, s);
        if (i === selectedFrameIndex) viewedOrdered = ordered;
        applyArrows(f, s);
        if (ordered) applyVelocities(f, s);
        return s;
      });
      // Multi-frame sessions restore as store-backed trajectories, same as a
      // fresh load; per-frame arrow styling survives via the sparse records.
      trajectoryContainer = structures.length > 1
        ? TrajectoryContainer.fromStructures(fileName, structures)
        : new StructureContainer({ fileName, structures });
    }
    if (multiFrame) {
      trajectoryContainer.dataSource = cleanDataSource(state.dataSource);
      // What the runs that made it were run with (v2.18+; model/runRecords.js).
      const runs = sanitizeRunRecords(state.runs);
      if (runs.length) trajectoryContainer.runs = runs;
      // Optional per-frame cell-kind labels (altermagnets DB precomputes
      // loaded/conventional/primitive as frames). Order-aligned with `frames`;
      // stashed for widget mode to read. Ignored everywhere else. Validate
      // strictly (array of strings, one per frame) or drop it.
      if (Array.isArray(state.frameKinds)
        && state.frameKinds.length === frames.length
        && state.frameKinds.every((k) => typeof k === 'string')) {
        trajectoryContainer.frameKinds = state.frameKinds.slice();
      }
      // An EOS trajectory's fit (eos/eosRecord.js); dropped unless it matches
      // the frames. loadCrysvizFile shows it in the EOS window.
      const eosRecord = sanitizeEOSRecord(state.eos, frames.length);
      if (eosRecord) trajectoryContainer.eos = eosRecord;
      initializeUIOnLoad(trajectoryContainer, { restoreStoredPrefs: false });
      // Land on the frame the user was viewing before colors/fields are applied,
      // so `structure` below is that frame (also draws its arrows via the gated
      // updateForces/updateSpins in updateStructureFromFrame).
      showTrajectoryFrame(selectedFrameIndex, trajectoryContainer);
    } else {
      // The occupancies go on before the first render, so the composition,
      // the wedges and the disorder warnings see the mixed sites from the start.
      const s = readPOSCAR(buildPOSCAR({ structure: viewed }), fileName);
      applySiteSpecies(viewed, s);
      // Energy, stress and source before the first render (the Parameters
      // section shows them); the session's file-wide source goes on the
      // structure here, as there is no trajectory to hold it.
      applyFrameScalars(viewed, s, state.dataSource);
      initializeWithPOSCAR(s, fileName, { restoreStoredPrefs: false });
    }
  } catch (e) {
    console.error('Failed to load structure from state:', e);
    return false;
  }

  const structure = fileBrowser.selectedStructure;
  if (!structure) return false;

  if (Array.isArray(state.display?.focusRegions)) {
    structure.focusRegions = JSON.parse(JSON.stringify(state.display.focusRegions));
  }
  if (Array.isArray(state.display?.selectionGroups)) {
    structure.selectionGroups = state.display.selectionGroups
      .filter((g) => g && typeof g === 'object' && Array.isArray(g.atoms))
      .map((g) => ({
        name: String(g.name ?? 'Selection').slice(0, 60),
        tab: ['atoms', 'bonds', 'polyhedra'].includes(g.tab) ? g.tab : 'atoms',
        atoms: g.atoms.filter((a) => Array.isArray(a) && Number.isInteger(a[0]) && Number.isInteger(a[1])).map((a) => [a[0], a[1]]),
        bonds: Array.isArray(g.bonds) ? g.bonds.filter((k) => typeof k === 'string') : [],
        polyhedra: Array.isArray(g.polyhedra) ? g.polyhedra.filter((k) => typeof k === 'string') : [],
      }));
  }

  // Single-frame: buildPOSCAR() groups atoms by element, so restore the saved
  // atom ordering before applying any per-atom state that relies on stable
  // indices, then re-attach the arrows. (Multi-frame frames were already
  // restored above.)
  if (!multiFrame) {
    viewedOrdered = restoreAtomOrder(viewed, structure);
    applyArrows(viewed, structure);
    if (viewedOrdered) applyVelocities(viewed, structure);
  }
  // The trajectory plot's series of an MD run or relaxation (v2.17+).
  const loadedContainer = trajectoryContainer ?? getContainerForStructure(structure);
  const series = sanitizePlotSeries(state.plotSeries, loadedContainer?.frameCount ?? 0, { fromSession: true });
  if (series && loadedContainer) loadedContainer.plotSeries = series;

  // The errors read from a CIF, back on their atoms before the measurements
  // below are rebuilt (their labels carry them).
  if (state.cifErrors && viewedOrdered) restoreCifErrors(structure, state.cifErrors);

  revealFeaturePanels();
  // A share-URL boot restores through here instead of loadStructure(), so the
  // Share button (added by the normal load path, crystal-viewer.js) would never
  // be created — the loaded shared structure ended up with no Share button.
  // createShareButton() is idempotent (guards on #shareBtn).
  createShareButton();
  createBondLengthControls();

  // Apply colors on top of loaded structure, then push to GPU
  applyAtomColors(state.colors, structure);
  // Propagate the restored colors to every other frame so scrubbing the
  // trajectory keeps the saved appearance (indices align — all frames restored).
  // (Skipped when the session changed no atom's look: it builds every frame.)
  if (multiFrame && !atomsLookAsLoaded(structure)) trajectoryContainer.flushColorToAllStructures(structure);
  updateAtoms();

  // Volumetric fields embedded in a .crysviz: rebuild + re-attach after the
  // structure exists. Independent of the colors.fieldMaterial restore above
  // (that sets structure.fieldMaterial, consumed per-primitive by the tracer
  // SceneEncoder), so the two compose on the next trace.
  if (state.fields) restoreFields(state.fields, structure);

  // Crystal planes (.crysviz sessions), after the fields (a plane shows a field
  // by its label; one whose field comes later binds to it then: PlanesPanel.js
  // resolvePendingPlaneFields). Links and older files have none.
  const planes = sanitizePlanes(state.display?.planes);
  if (planes?.length) restoreStructurePrefField('planes', getContainerForStructure(structure), planes, structure);

  // Rebuild bonds to reflect any bondLength / bondVisibility changes
  rebuildBonds();

  // Force / spin arrows (issue #53): general.* was restored in
  // applyDisplaySettings; draw them now that periodic.wrapped exists. The
  // multi-frame path already drew the viewed frame's arrows via
  // showTrajectoryFrame, so only the single-frame view needs this kick.
  if (!multiFrame) {
    if (general.forcesActive && structure.forces?.length) updateForces(general.forceScale ?? 1.0, general.forceColorMap ?? 'heatmap');
    else removeForces();
    if (general.spinsActive && structure.spins?.length) updateSpins(general.spinScale ?? 1.0, false, [], general.spinColorMap ?? 'none');
    else removeSpins();
  } else {
    // Category stores follow the existing bondCategoryStyles restore scope:
    // they are restored on the selected frame only. Redraw that frame after
    // applying the stores so the raster arrow buffers no longer show the
    // pre-restore category colors.
    if (general.forcesActive && structure.forces?.length) updateForces(general.forceScale ?? 1.0, general.forceColorMap ?? 'heatmap');
    else removeForces();
    if (general.spinsActive && structure.spins?.length) updateSpins(general.spinScale ?? 1.0, false, [], general.spinColorMap ?? 'none');
    else removeSpins();
  }

  revealWindowsForSharedData(structure);

  // Polyhedra, once: requests made while the structure was being built were
  // held (applySharedState) until the atom order and styles above are restored.
  const restorationTasks = [restoreCamera(state.camera), restoreMeasurements(state.measurements)];
  const heldPolyhedra = releasePolyhedra();
  if (heldPolyhedra || general.showPolyhedra || general.completePolyhedra) restorationTasks.push(updatePolyhedra());
  lastRestorePromise = Promise.all(restorationTasks).then(() => undefined);
  // Legacy synchronous callers still receive the boolean below; the async
  // loaders await this same promise. Mark the rejection handled here so a
  // legacy caller cannot create an unhandled rejection while the async owner
  // still receives the original failure when it awaits the promise.
  lastRestorePromise.catch(() => {});

  // Cel style: re-fire the dropdown so its dependent controls (outline block)
  // appear; the handler re-renders, which is only paid for cel states.
  if (state.style?.renderStyle === 'cel') {
    document.getElementById('renderStyleMenu')?.dispatchEvent(new Event('change'));
  }
  // Re-fire the pipeline dropdown so ColorPanel's updateRenderingControlsVisibility
  // runs for EVERY restored pipeline id (not just the tracers): a raster restore
  // while the app is currently in a tracer must hide the tracer control blocks +
  // the `tracer-pipeline` body class and reveal the raster-only Render Style menu.
  // No tracer warning fires during a restore because the handler's
  // `isTracer && !wasTracer` guard is already false here (general.renderPipeline
  // was set by applyStyleSettings before this dispatch), so no one-shot
  // suppression is needed.
  if (state.style?.renderPipeline) {
    document.getElementById('renderPipelineMenu')?.dispatchEvent(new Event('change'));
  }

  return true;
}

export async function waitForStateRestoration() {
  await lastRestorePromise;
}

// ---------------------------------------------------------------------------
// The view on its own (ui/KeepStructures.js): the global display and style
// settings, the camera and the measurements on screen, apart from any row.
// ---------------------------------------------------------------------------

/** The view as it is now: display, style, camera and measurements; null
 *  when nothing is shown. */
export function captureViewState() {
  const state = captureState();
  if (!state) return null;
  const { display, style, camera, measurements: measured } = state;
  return { display, style, camera, measurements: measured };
}

/**
 * Bring a captured view back: the display and style settings first, then
 * `showRow()` (which selects and draws the row the view belongs to), then the
 * camera and the measurements on that row. Never throws: a view that cannot
 * be applied leaves the defaults.
 * @param {any} view from captureViewState
 * @param {() => void} showRow
 */
export async function applyViewState(view, showRow) {
  const valid = view && typeof view === 'object';
  try {
    if (valid) {
      applyDisplaySettings(view.display);
      applyStyleSettings(view.style);
    }
  } catch (err) { console.warn('Restoring the view settings failed', err); }
  showRow();
  if (!valid) return;
  try {
    await Promise.all([restoreCamera(view.camera), restoreMeasurements(view.measurements)]);
  } catch (err) { console.warn('Restoring the camera or measurements failed', err); }
  // As applySharedState: re-fire the style menus so their dependent controls follow.
  if (view.style?.renderStyle === 'cel') {
    document.getElementById('renderStyleMenu')?.dispatchEvent(new Event('change'));
  }
  if (view.style?.renderPipeline) {
    document.getElementById('renderPipelineMenu')?.dispatchEvent(new Event('change'));
  }
}

// ---------------------------------------------------------------------------
// Load from a .crysviz file (the Download menu's save format)
// ---------------------------------------------------------------------------

/**
 * @param {any} content the session's JSON text
 * @param {string} [fileName]
 * @param {{ keptFrames?: boolean }} [opts] keptFrames: a session from
 *   ui/KeepStructures.js, whose trajectory may name its frames file on disk
 */
export async function loadCrysvizFile(content, fileName = 'file.crysviz', { keptFrames = false } = {}) {
  const initialContainerCount = structureShip.container.length;
  let state;
  try {
    state = JSON.parse(content);
  } catch {
    throw new Error(`${fileName} is not a valid .crysviz file (JSON expected).`);
  }
  if (state?.format !== 'crysviz') {
    throw new Error(`${fileName} is not a CrysViz state file.`);
  }
  // The frames file of a kept trajectory: open it, and read the shown frame
  // first, so the restore can show it at once.
  let diskStore = null;
  if (keptFrames && state.diskFrames) {
    diskStore = DiskFrameStore.restore(state.diskFrames);
    try {
      const shown = Math.min(Math.max(Number(state.selectedFrameIndex) || 0, 0), diskStore.frameCount - 1);
      await diskStore.getFramePhysics(shown);
    } catch (error) {
      await diskStore.dispose({ keep: true });
      throw new Error(`The frames of ${fileName} could not be read back (${error.message}).`);
    }
  }
  try {
    await applySharedStateWithProgress(state, fileName,
      `Could not apply the state in ${fileName} (unsupported version?).`, undefined, diskStore);
  } finally {
    finishLoadProgress();
  }
  const container = structureShip.container.length > initialContainerCount
    ? structureShip.container.at(-1)
    : null;
  if (!container) {
    throw new Error(`Could not find the loaded structure in ${fileName}.`);
  }
  // Record whether the session actually restored a camera pose (restoreCamera
  // early-returns without one). loadStructure uses this to decide whether its
  // crysviz branch may skip the fit-to-structure camera: a session WITHOUT a
  // camera (widget #load-file= payloads, share links with no pose) must still
  // get centered, or the orbit target stays at the (0,0,0) cell corner.
  container.cameraRestored = !!(state.camera?.position && state.camera?.target);
  // Optional embedder-supplied menu links (widget mode only; full app ignores).
  container.menuLinks = validateMenuLinks(state.menuLinks);
  // An EOS trajectory: its fit opens in the EOS window (not in widget mode,
  // which has no windows, nor for kept rows restored at start-up, which must
  // not take the window from what was opened: Show saved EOS brings it).
  if (container.eos && !keptFrames && !document.body.classList.contains('widget-mode')) {
    import('./EOSPanel.js')
      .then((m) => m.showStoredEOS(container))
      .catch((error) => console.error('Could not show the saved EOS:', error));
  }
  return container;
}

/** Strictly validate a payload's top-level `menuLinks`: an array of
 *  {label, url} where label is a non-empty string (≤40 chars) and url parses
 *  via new URL() with an http/https scheme. Invalid entries are dropped; an
 *  empty result returns null (no menu group). */
function validateMenuLinks(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const entry of raw) {
    const label = typeof entry?.label === 'string' ? entry.label.trim() : '';
    const url = typeof entry?.url === 'string' ? entry.url : '';
    if (!label || label.length > 40 || !url) continue;
    let parsed;
    try { parsed = new URL(url); } catch { continue; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    out.push({ label, url });
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------------------
// Share button
// ---------------------------------------------------------------------------

export function createShareButton() {
  if (document.getElementById('shareBtn')) return;

  const shareBtn = document.createElement('button');
  shareBtn.id = 'shareBtn';
  shareBtn.type = 'button';
  shareBtn.textContent = 'Share';
  shareBtn.className = 'file-action-btn';
  // shareStructure is async (it deflates the state); swallow the rejection here
  // so a failure surfaces in the console rather than as an unhandled rejection.
  shareBtn.onclick = () => { shareStructure().catch(e => console.error('Share failed:', e)); };

  // The Share button joins the Open / Paste Text / Download action row in
  // the Files window (#uploadSection exists from startup, so this works even
  // before the panel windows are built).
  const container =
    document.querySelector('#uploadSection .file-actions') ||
    document.getElementById('cvPanelBody-files') ||
    document.getElementById('structureControls') ||
    document.getElementById('composition')?.parentElement;
  if (container) container.appendChild(shareBtn);
}
