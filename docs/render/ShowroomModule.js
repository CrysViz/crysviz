// The camera and capture side of the Showroom window (ui/ShowroomPanel.js):
//
// - the turntable: the camera orbits the structure 360° around a chosen
//   axis. Every pose is computed from a SAVED start pose plus an absolute
//   angle — never by adding small steps — so nothing drifts, the 360° pose is
//   exactly the start pose, and the start view (position, orientation, up,
//   zoom, target, pan) is put back exactly afterwards. The rotation is rigid
//   about the controls target, like the View window's step arrows
//   (render/cameraAngleControl.js applyRotationFromUI): the camera's offset
//   from the target, its orientation and its up vector all get the same
//   rotation, so the pan (a screen-space offset, app.cameraPan) and the zoom
//   carry over unchanged.
// - the live preview of that turn in the viewport, and the offline recording,
//   which renders every frame through the PNG export's path
//   (render/ImageExportModule.js renderStructureForExport) at the video's
//   resolution, overlays (gizmo, colour bars, legend) included — or, at
//   Detail: Fine, at twice it, scaled down to it before encoding;
// - the free recording, which samples the live view at a constant frame rate
//   while the user works, and draws the overlays on each frame the way the
//   PNG export does, at the video's size.

import * as THREE from '../external/three/three.module.js';
import { app, general } from '../state/store.js';
import { latticeDirs } from './LatticeModule.js';
import {
  requestRender, renderFrameNow, onFrameRendered, syncKeyLightToCamera, syncCameraDependentState,
} from './AnimateModule.js';
import {
  renderStructureForExport, drawExportOverlays, drawGizmoAndLegend, gizmoOutputRect, gizmoRenderSize,
  restoreLiveGizmo, computeExportViewMapping, mainExportSource, colorToCss, blockImageCaptures, exportOnePassScale,
} from './ImageExportModule.js';
import { CanvasPainter } from './exportPainters.js';
import { listActiveColorBars } from '../ui/ColorBarRegistry.js';
import { recordFrames, createVideoSink } from './VideoEncoderModule.js';
import {
  turntableAngle, turnFrameCount, previewAngle, clampTurnSeconds, cropToCanvasRect, videoFrameSize, MAX_FRAME_DIM,
  MAX_RECORDING_BYTES, MAX_RECORDING_SECONDS, detailRenderSize, boxDownsample2x,
} from './videoPlan.js';

/** @typedef {import('./videoPlan.js').VideoFormatPlan} VideoFormatPlan */
/** @typedef {'screen-v'|'screen-h'|'x'|'y'|'z'|'a'|'b'|'c'} TurnAxis */
/** @typedef {{x0: number, y0: number, x1: number, y1: number}} Crop */

const DEG = Math.PI / 180;
const FULL_VIEW = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** Why image exports are refused while a recording runs (ImageExportModule
 *  blockImageCaptures; the Download ▸ Image… entry says it too). */
export const IMAGE_EXPORT_BLOCKED_REASON = 'Not while the Showroom is recording a video: '
  + 'an image export would resize or take over the view being recorded.';

/**
 * Everything that makes up the view, captured so it can be put back exactly.
 * @typedef {object} CameraSnapshot
 * @property {any} camera the camera object itself (a camera-type switch replaces it)
 * @property {THREE.Vector3} position
 * @property {THREE.Quaternion} quaternion
 * @property {THREE.Vector3} up
 * @property {number} zoom
 * @property {THREE.Vector3} target
 * @property {number} panX
 * @property {number} panY
 * @property {THREE.Vector3} screenRight world direction of the screen's x axis
 * @property {THREE.Vector3} screenUp world direction of the screen's y axis
 */

/** @returns {CameraSnapshot | null} */
export function snapshotCamera() {
  const cam = app.camera;
  if (!cam || !app.controls) return null;
  cam.updateMatrixWorld(true);
  return {
    camera: cam,
    position: cam.position.clone(),
    quaternion: cam.quaternion.clone(),
    up: cam.up.clone(),
    zoom: cam.zoom,
    target: app.controls.target.clone(),
    panX: app.cameraPan.x,
    panY: app.cameraPan.y,
    screenRight: new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize(),
    screenUp: new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize(),
  };
}

/** Put the view back exactly as snapshotted (a no-op when the camera has been
 *  replaced since: a camera-type switch owns the new one's pose).
 *  @param {CameraSnapshot} snap */
export function restoreCamera(snap) {
  const cam = snap?.camera;
  if (!cam || cam !== app.camera) return;
  cam.position.copy(snap.position);
  cam.quaternion.copy(snap.quaternion);
  cam.up.copy(snap.up);
  if (cam.zoom !== snap.zoom) {
    cam.zoom = snap.zoom;
    cam.updateProjectionMatrix();
  }
  app.controls.target.copy(snap.target);
  app.cameraPan.x = snap.panX;
  app.cameraPan.y = snap.panY;
  cam.updateMatrixWorld(true);
  syncKeyLightToCamera();
  requestRender();
}

/**
 * The world direction of a turn axis. Screen axes are the start view's own
 * (fixed for the whole turn); lattice axes follow the loaded structure.
 * @param {TurnAxis} axis @param {CameraSnapshot} snap
 * @returns {THREE.Vector3} unit vector
 */
export function turnAxisVector(axis, snap) {
  if (axis === 'screen-h') return snap.screenRight.clone();
  if (axis === 'x') return new THREE.Vector3(1, 0, 0);
  if (axis === 'y') return new THREE.Vector3(0, 1, 0);
  if (axis === 'z') return new THREE.Vector3(0, 0, 1);
  if (axis === 'a' || axis === 'b' || axis === 'c') {
    let d = null;
    try { d = latticeDirs()?.[axis]; } catch { d = null; } // no structure
    const v = Array.isArray(d) ? new THREE.Vector3(d[0], d[1], d[2]) : null;
    if (v && v.lengthSq() > 0) return v.normalize();
  }
  return snap.screenUp.clone();
}

const _q = new THREE.Quaternion();

/**
 * Pose the camera at `deg` degrees into the turn. The STRUCTURE turns by +deg
 * about the axis (right-hand rule: counter-clockwise seen from the axis tip,
 * so for the screen's vertical axis, counter-clockwise seen from above — the
 * front swings to the right); the camera therefore orbits by -deg.
 * @param {CameraSnapshot} snap @param {THREE.Vector3} axis unit @param {number} deg
 */
export function applyTurnPose(snap, axis, deg) {
  const cam = snap.camera;
  _q.setFromAxisAngle(axis, -deg * DEG);
  // Rigid about the target: offset (pan included — it is part of the
  // offset, in the camera's own plane), orientation and up all turn together.
  cam.position.copy(snap.position).sub(snap.target).applyQuaternion(_q).add(snap.target);
  cam.quaternion.copy(_q).multiply(snap.quaternion);
  cam.up.copy(snap.up).applyQuaternion(_q);
  app.controls.target.copy(snap.target);
  cam.updateMatrixWorld(true);
  syncKeyLightToCamera();
}

/** Whether the camera is still where applyTurnPose last put it — anything
 *  else (a drag, a zoom, a keyboard pan, a toolbar view button, a recentre, a
 *  camera switch, a new structure's framing) means someone else has taken
 *  the view over.
 *  @param {CameraSnapshot} snap @param {{position: THREE.Vector3, quaternion: THREE.Quaternion}} last */
function cameraStillOurs(snap, last) {
  const cam = app.camera;
  if (cam !== snap.camera) return false;
  const scale = Math.max(1e-3, snap.position.distanceTo(snap.target));
  if (cam.position.distanceTo(last.position) > 1e-6 * scale) return false;
  if (1 - Math.abs(cam.quaternion.dot(last.quaternion)) > 1e-9) return false;
  if (cam.zoom !== snap.zoom) return false;
  // The pan is a screen-space offset the turn never changes.
  if (app.cameraPan.x !== snap.panX || app.cameraPan.y !== snap.panY) return false;
  return app.controls.target.distanceTo(snap.target) <= 1e-6 * scale;
}

// Auto-rotation (Visual ▸ Camera) turns the camera every frame by itself;
// it is paused while the turntable owns the view and resumed afterwards —
// only if it was on, and only if it still is: turned off in the meantime it
// stays off (turned on afresh, it already has its own new spin).
function suspendAutoRotation() {
  const saved = app.angularVelocity;
  if (saved == null) return () => {};
  app.angularVelocity = null;
  return () => {
    if (app.angularVelocity == null && general.autoRandomEnabled) app.angularVelocity = saved;
  };
}

// TrackballControls keeps coasting after a fling; that residual would turn
// the camera under the preview (and read as the user taking over).
function stopControlsMomentum() {
  const c = app.controls;
  if (!c || !c._moveCurr || !c._movePrev) return;
  c._movePrev.copy(c._moveCurr);
  c._zoomStart?.copy(c._zoomEnd);
  c._panStart?.copy(c._panEnd);
  c._lastAngle = 0;
}

// ---- live preview --------------------------------------------------------------

/**
 * @typedef {object} PreviewController
 * @property {(opts: {axis?: TurnAxis, sign?: 1|-1, secondsPerTurn?: number}) => void} update
 *   change speed/direction/axis while it plays (the angle carries on from
 *   where it is; a new axis turns from the start view)
 * @property {(opts?: {restore?: boolean}) => void} stop restore (default) puts
 *   the start view back
 * @property {() => boolean} isActive
 */

/** @type {PreviewController | null} */
let activePreview = null;

/**
 * Play the turn in the viewport, looping, at the chosen speed — time-based
 * (requestAnimationFrame + the clock), so it runs at the speed the video will
 * have whatever the display's refresh rate. Stops by itself, WITHOUT
 * restoring (the user has the view now), when the user grabs the view (a
 * pointer press or wheel on the canvas) or the camera is moved by anything
 * else.
 * @param {{axis: TurnAxis, sign: 1|-1, secondsPerTurn: number,
 *   onStop?: (reason: 'user'|'taken'|'stopped') => void}} opts
 * @returns {PreviewController | null} null when there is no view yet
 */
export function startTurntablePreview({ axis, sign, secondsPerTurn, onStop }) {
  activePreview?.stop();
  const snap = snapshotCamera();
  if (!snap) return null;
  stopControlsMomentum();
  const resumeAutoRotation = suspendAutoRotation();
  let axisName = axis;
  let axisVec = turnAxisVector(axis, snap);
  let dir = sign;
  let seconds = clampTurnSeconds(secondsPerTurn);
  let t0 = performance.now();
  let angle = 0;
  let raf = 0;
  let active = true;
  const last = { position: snap.position.clone(), quaternion: snap.quaternion.clone() };

  const canvas = app.renderer?.domElement;
  const onGrab = () => finish(false, 'user');
  canvas?.addEventListener('pointerdown', onGrab, { capture: true });
  canvas?.addEventListener('wheel', onGrab, { capture: true, passive: true });

  function finish(restore, reason) {
    if (!active) return;
    active = false;
    cancelAnimationFrame(raf);
    canvas?.removeEventListener('pointerdown', onGrab, { capture: true });
    canvas?.removeEventListener('wheel', onGrab, { capture: true });
    resumeAutoRotation();
    if (restore) restoreCamera(snap);
    if (activePreview === controller) activePreview = null;
    onStop?.(reason);
  }

  function tick(now) {
    if (!active) return;
    if (!cameraStillOurs(snap, last)) { finish(false, 'taken'); return; }
    angle = previewAngle(now - t0, seconds, dir);
    applyTurnPose(snap, axisVec, angle);
    last.position.copy(snap.camera.position);
    last.quaternion.copy(snap.camera.quaternion);
    requestRender();
    raf = requestAnimationFrame(tick);
  }

  /** Restart the clock so the current angle is kept under the new speed or
   *  direction (no jump when a slider moves mid-preview). */
  function retime() {
    const phase = (((dir * angle) % 360) + 360) % 360 / 360;
    t0 = performance.now() - phase * seconds * 1000;
  }

  /** @type {PreviewController} */
  const controller = {
    update({ axis: a, sign: s, secondsPerTurn: sec } = {}) {
      if (!active) return;
      if (sec != null) seconds = clampTurnSeconds(sec);
      if (s != null) dir = s;
      if (a != null && a !== axisName) {
        axisName = a;
        axisVec = turnAxisVector(a, snap);
      }
      retime();
    },
    stop({ restore = true } = {}) { finish(restore, 'stopped'); },
    isActive: () => active,
  };
  activePreview = controller;
  raf = requestAnimationFrame(tick);
  return controller;
}

/** Stop a running preview (start view restored). */
export function stopTurntablePreview() {
  activePreview?.stop();
}

// ---- offline turntable recording -------------------------------------------------

/**
 * The size each frame of a 360° recording of `crop` at width×height is
 * rendered at, before it is scaled to the video's size (videoPlan.js
 * detailRenderSize): the video's own at Detail: Normal; at Fine, twice it in
 * each direction — or the largest scale the export still renders in one pass
 * with the pipeline active now (ImageExportModule.js exportOnePassScale: the
 * GPU's size limit, the Allocated GPU memory) and a canvas every browser
 * allocates, none below 1.25×.
 * @param {{width: number, height: number, crop: Crop | null, detail?: string}} opts
 */
export function showroomRenderSize({ width, height, crop, detail }) {
  const maxScale = detail === 'fine' ? exportOnePassScale({ width, height, crop: crop ?? FULL_VIEW }) : Infinity;
  return detailRenderSize({ width, height, detail, maxScale });
}

/**
 * What scales a frame rendered at Fine detail down to the video's
 * width×height: an exact 2×2 box average at 2× (the same in every browser),
 * the canvas's high-quality smoothing at a capped, fractional scale. One
 * canvas for the whole recording (the encoder copies each frame as it takes
 * it).
 * @param {number} width @param {number} height
 * @returns {(ex: {canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D}) => HTMLCanvasElement}
 */
function createDownsampler(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  /** @type {ImageData | null} */
  let image = null;
  return ({ canvas: src, ctx: sctx }) => {
    if (src.width === 2 * width && src.height === 2 * height) {
      image ??= ctx.createImageData(width, height);
      boxDownsample2x(sctx.getImageData(0, 0, src.width, src.height).data, src.width, src.height, image.data);
      ctx.putImageData(image, 0, 0);
    } else {
      ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, width, height);
    }
    return canvas;
  };
}

/**
 * Record one full turn as a video: frame i at i·360°/N (N = fps × seconds
 * per turn; the 360° frame is left out so the clip loops seamlessly),
 * rendered through the image export's renderer — the same crop semantics,
 * overlays and background as a PNG of that region — at width×height, or at
 * Detail: Fine at showroomRenderSize's larger size (structure and overlays
 * alike, so the overlays keep their size relative to the picture), scaled
 * down to width×height before encoding. The camera is restored exactly
 * afterwards, also on cancel or error. With a ray/path tracer active, each
 * frame is traced to convergence.
 * @param {{axis: TurnAxis, sign: 1|-1, secondsPerTurn: number, fps: number,
 *   width: number, height: number, crop?: Crop | null, structureOnly?: boolean,
 *   format?: VideoFormatPlan | null, quality?: string, detail?: string, signal?: AbortSignal,
 *   onProgress?: (p: {frame: number, frames: number, fraction: number}) => void}} opts
 *   quality: a videoPlan.js QUALITIES id (the bitrate); detail: a DETAILS id
 * @returns {Promise<{blob: Blob, format: VideoFormatPlan, frames: number,
 *   render: {width: number, height: number, scale: number, capped: boolean, limit: 'gpu'|'pixels'|null}}>}
 *   render: the size the frames were rendered at (showroomRenderSize)
 */
export async function recordTurntable({ axis, sign, secondsPerTurn, fps, width, height,
  crop = null, structureOnly = false, format = null, quality, detail, signal, onProgress }) {
  stopTurntablePreview();
  const snap = snapshotCamera();
  if (!snap) throw new Error('Scene is not ready.');
  const frames = turnFrameCount(fps, secondsPerTurn);
  const render = showroomRenderSize({ width, height, crop, detail });
  const downsample = render.scale > 1 ? createDownsampler(width, height) : null;
  const axisVec = turnAxisVector(axis, snap);
  stopControlsMomentum();
  const resumeAutoRotation = suspendAutoRotation();
  // A drag mid-recording would fight the poses (and, with a tracer, restart
  // the accumulation of the frame being traced).
  const controlsWereEnabled = app.controls.enabled;
  app.controls.enabled = false;
  // An image export would take the renderer from the frame being drawn.
  const releaseImageCaptures = blockImageCaptures(IMAGE_EXPORT_BLOCKED_REASON);
  try {
    const result = await recordFrames({
      frameCount: frames, fps, width, height, format, quality, signal,
      onProgress: (done) => onProgress?.({ frame: done, frames, fraction: done / frames }),
      renderFrame: async (i) => {
        // One task per frame, so the window's progress bar and Cancel stay
        // live; the view itself repaints the turn whenever the browser draws
        // in between (the export requests a frame when it hands the renderer
        // back).
        await new Promise((resolve) => setTimeout(resolve, 0));
        applyTurnPose(snap, axisVec, turntableAngle(i, frames, sign));
        // What the live loop updates for a new camera before drawing (labels,
        // charge badges, imposter atoms, clip planes) — the export render
        // does not.
        syncCameraDependentState();
        return renderStructureForExport({
          width: render.width, height: render.height, crop: crop ?? FULL_VIEW, transparent: false, structureOnly, signal,
          // Tracers: a frame is many samples; report the fraction within it.
          onProgress: ({ current, target }) => {
            if (target > 0) onProgress?.({ frame: i, frames, fraction: (i + Math.min(1, current / target)) / frames });
          },
        }, async (ex) => {
          drawExportOverlays(new CanvasPainter(ex.ctx), ex, { structureOnly });
          return downsample ? downsample(ex) : ex.canvas;
        });
      },
    });
    return { ...result, frames, render };
  } finally {
    releaseImageCaptures();
    app.controls.enabled = controlsWereEnabled;
    restoreCamera(snap);
    resumeAutoRotation();
  }
}

// ---- free recording ---------------------------------------------------------------

/**
 * A canvas painter that puts the axes gizmo (the gizmo renderer's canvas, as
 * ImageExportModule drawGizmoAndLegend blits it) on a canvas of its own —
 * or nowhere, without one — and draws everything else as usual: the free
 * recording keeps the two as separate layers.
 */
class GizmoSplitPainter extends CanvasPainter {
  /** @param {CanvasRenderingContext2D} ctx the rest
   *  @param {CanvasRenderingContext2D | null} gizmoCtx */
  constructor(ctx, gizmoCtx) {
    super(ctx);
    this.gizmo = gizmoCtx ? new CanvasPainter(gizmoCtx) : null;
  }

  image(canvasEl, x, y, w, h) {
    if (canvasEl !== app.gizmoRenderer?.domElement) super.image(canvasEl, x, y, w, h);
    else this.gizmo?.image(canvasEl, x, y, w, h);
  }
}

/** @param {number} width @param {number} height */
function transparentLayer(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')) };
}

/** @type {WeakMap<Element, number>} */
const nodeIds = new WeakMap();
let nextNodeId = 1;
/** A number per element, so a widget that rebuilt its rows (new swatch
 *  canvases, same text) reads as changed. @param {Element} el */
function nodeId(el) {
  let id = nodeIds.get(el);
  if (!id) {
    id = nextNodeId++;
    nodeIds.set(el, id);
  }
  return id;
}

/** @param {{left: number, top: number, width: number, height: number}} r */
const rectKey = (r) => `${r.left},${r.top},${r.width},${r.height}`;

/**
 * What the overlays other than the gizmo show, as a string that changes
 * when they do: the axes legend box, every floating colour bar (its
 * settings — range, limits, ticks, colour map, legend — and place) and every
 * other floating scene widget (the composition legend, …: place, text,
 * fields, row canvases), and the scene's contrast colour their text takes.
 * Cheap enough to compare on every frame.
 */
function overlayStateKey() {
  const parts = [general.showAxes, general.gizmoLabelsOnArrows, general.currentLatticeColor];
  const legend = document.getElementById('axesLegend');
  parts.push(legend && !legend.hidden ? rectKey(legend.getBoundingClientRect()) : '-');
  for (const bar of listActiveColorBars()) {
    if (!bar.instance.isFloating()) continue;
    parts.push(bar.id, JSON.stringify(bar.instance.getSettings()), rectKey(bar.instance.getBarRect()));
  }
  for (const el of document.querySelectorAll('.cv-colorbar-floating')) {
    parts.push(el.className, rectKey(el.getBoundingClientRect()), el.textContent || '');
    for (const input of el.querySelectorAll('input')) parts.push(/** @type {HTMLInputElement} */ (input).value);
    for (const canvas of el.querySelectorAll('canvas')) parts.push(nodeId(canvas));
  }
  return parts.join('|');
}

// The overlays are redrawn at least this often while they look unchanged,
// for a change overlayStateKey does not see (a theme switch recolouring the
// composition legend's panel, say).
const OVERLAY_REFRESH_MS = 1000;

/**
 * The overlays of a free recording: drawn as the image export draws them
 * (ImageExportModule drawExportOverlays — the axes gizmo rendered at its
 * output size, the axes legend, the floating colour bars with their own
 * limits and ticks, the composition legend …) at the video's size and
 * through its area, as a PNG export of that area at that size would have
 * them. Kept in two layers between frames, so a frame costs two blits:
 * - the gizmo turns with the camera: it is drawn again with each render the
 *   recording takes (refreshGizmo);
 * - the rest is drawn again only when it changed (overlayStateKey), or after
 *   OVERLAY_REFRESH_MS: a draw can be costly (the composition legend repaints
 *   its swatch spheres at the output size).
 * The gizmo renderer is sized for the output to draw it, then put back and
 * drawn again for the view in the same task, so the view never shows it
 * blank or resized. An overlay that fails to draw is left out (and logged
 * once) rather than stopping the recording, or the view's render loop the
 * gizmo is drawn from.
 * @param {{width: number, height: number, crop: Crop, viewEl: HTMLElement}} opts
 */
function createOverlayLayers({ width, height, crop, viewEl }) {
  const gizmo = transparentLayer(width, height);
  const rest = transparentLayer(width, height);
  // What the gizmo pass also draws (its axes legend box) goes here: the rest
  // layer has it.
  const discard = transparentLayer(1, 1);
  // The export's own geometry for this area and size (overlays that place
  // scene content on the output use its map).
  const { map } = computeExportViewMapping({ width, height, crop });
  /** @type {string | null} */
  let restKey = null;
  let restAt = 0;
  let warned = false;

  /** @param {(painter: CanvasPainter, ex: any) => void} draw
   *  @param {CanvasRenderingContext2D} ctx @param {CanvasRenderingContext2D | null} gizmoCtx */
  function paint(draw, ctx, gizmoCtx) {
    const pixelRatio = app.gizmoRenderer?.getPixelRatio();
    let gizmoResized = false;
    // What renderStructureForExport hands its overlays, minus the output
    // canvas (they draw through the painter).
    const ex = {
      width, height, crop, map, viewRect: viewEl.getBoundingClientRect(), transparent: false,
      bgCss: colorToCss(app.scene?.background), source: mainExportSource(),
      noteGizmoResized: () => { gizmoResized = true; },
    };
    try {
      draw(new GizmoSplitPainter(ctx, gizmoCtx), ex);
    } catch (e) {
      if (!warned) console.warn('[showroom] an overlay could not be drawn into the video', e);
      warned = true;
    } finally {
      if (gizmoResized && pixelRatio != null && app.gizmoRenderer) {
        restoreLiveGizmo(pixelRatio);
        app.gizmoRenderer.render(app.gizmoScene, app.gizmoCamera);
      }
    }
  }

  return {
    /** Right after a render the recording takes: the gizmo for its camera. */
    refreshGizmo() {
      gizmo.ctx.clearRect(0, 0, width, height);
      const out = gizmoOutputRect(width, height, crop, viewEl.getBoundingClientRect());
      if (!out) return;
      // The view's own gizmo canvas, just drawn, already is the export's
      // picture when its backing store is the size the export renders at
      // (As on screen): taken as it is, without resizing the renderer.
      const live = app.gizmoRenderer?.domElement;
      const size = gizmoRenderSize(out);
      if (live && live.width === size && live.height === size) {
        new CanvasPainter(gizmo.ctx).image(live, out.x, out.y, out.width, out.height);
        return;
      }
      paint((painter, ex) => {
        if (drawGizmoAndLegend(painter, width, height, crop, ex.viewRect)) ex.noteGizmoResized();
      }, discard.ctx, gizmo.ctx);
    },
    /** Before each frame: the rest, when it changed. @param {number} now */
    refreshRest(now) {
      const key = overlayStateKey();
      if (key === restKey && now - restAt < OVERLAY_REFRESH_MS) return;
      restKey = key;
      restAt = now;
      rest.ctx.clearRect(0, 0, width, height);
      paint((painter, ex) => drawExportOverlays(painter, ex, { structureOnly: false }), rest.ctx, null);
    },
    /** Gizmo first, as the export draws it. @param {CanvasRenderingContext2D} ctx */
    drawOnto(ctx) {
      ctx.drawImage(gizmo.canvas, 0, 0);
      ctx.drawImage(rest.canvas, 0, 0);
    },
  };
}

/**
 * @typedef {object} FreeRecording
 * @property {() => Promise<{blob: Blob, format: VideoFormatPlan, frames: number,
 *   dropped: number, durationMs: number, error: Error | null}>} stop end the
 *   recording and package the file (dropped: frames the encoder could not
 *   keep up with). After an encoder failure (error) the file holds what was
 *   encoded before it; when not even that can be saved, stop() throws an
 *   error named 'VideoEncoderFailure' whose cause is the failure.
 * @property {() => void} cancel discard it
 * @property {() => number} elapsedMs
 */

// How long a frame slot waits for the render it asked for (the copy of the
// view a slot takes is made right after a render) before it takes the last
// copy as it is — renders can be held (holdRendering) or throttled.
const MAX_SLOT_WAIT_MS = 120;

/**
 * Record the live view, as drawn, at a constant frame rate until stop(): the
 * user works normally in the meantime (drag, zoom, play a trajectory, toggle
 * things). The view only renders when something changes, and its canvas only
 * holds a frame in the task that drew it, so a frame slot takes a copy made
 * right after a render (onFrameRendered). Copying is a full-canvas readback,
 * so it is made only for renders that a slot will take: the first render once
 * a slot is due. A render while no slot is due is only noted; the next slot
 * then asks for one more render and takes that. An unchanged view repeats
 * its last frame. Frames are encoded as they come; only encoded data is
 * kept, and that is assembled in memory, so the recording asks to be stopped
 * (onAutoStop) at MAX_RECORDING_BYTES or MAX_RECORDING_SECONDS — when the
 * view is resized, which would change what the region shows (the frames
 * recorded until then are kept; nothing from the new size is) — and at the
 * first encoder failure ('error', with the error), when stop() saves what was
 * encoded before it. The overlays (gizmo, axes legend, colour bars,
 * composition legend; none with structureOnly) are drawn on each frame as
 * the image export draws them, at the video's size (createOverlayLayers).
 * @param {{crop?: Crop | null, width: number, height: number, fps: number,
 *   structureOnly?: boolean, format: VideoFormatPlan, quality?: string,
 *   onAutoStop?: (reason: 'size'|'duration'|'resized'|'error', error?: Error) => void}} opts
 *   quality: a videoPlan.js QUALITIES id (the bitrate)
 * @returns {Promise<FreeRecording>}
 */
export async function startFreeRecording({ crop = null, width, height, fps, structureOnly = false, format, quality, onAutoStop }) {
  stopTurntablePreview();
  const region = crop ?? FULL_VIEW;
  const viewEl = /** @type {HTMLElement} */ (document.getElementById('view'));
  const overlays = structureOnly ? null : createOverlayLayers({ width, height, crop: region, viewEl });
  const sink = await createVideoSink({ format, width, height, fps, realtime: true, quality });

  // The latest copied render, scaled to the output (a WebGL canvas, so it
  // must be copied in the same task it was drawn).
  const still = document.createElement('canvas');
  still.width = width;
  still.height = height;
  const sctx = /** @type {CanvasRenderingContext2D} */ (still.getContext('2d', { alpha: false }));
  sctx.imageSmoothingQuality = 'high';
  // What goes to the encoder: the still plus the overlays.
  const frame = document.createElement('canvas');
  frame.width = width;
  frame.height = height;
  const fctx = /** @type {CanvasRenderingContext2D} */ (frame.getContext('2d', { alpha: false }));
  fctx.imageSmoothingQuality = 'high';
  let haveStill = false;
  // A render happened after the still was copied (the still is behind).
  let stale = false;

  const glAtStart = app.renderer?.domElement;
  const startSize = { width: glAtStart?.width ?? 0, height: glAtStart?.height ?? 0 };
  const resized = (gl) => gl.width !== startSize.width || gl.height !== startSize.height;

  let t0 = 0;
  let nextSlot = 0;
  /** The frame slot (1/fps wide) a time falls in. @param {number} t */
  const slotAt = (t) => Math.floor(((t - t0) * fps) / 1000);

  function copyLiveView() {
    const gl = app.renderer?.domElement;
    if (!gl || !gl.width || !gl.height || resized(gl)) return;
    const r = cropToCanvasRect(region, gl.width, gl.height);
    sctx.fillStyle = colorToCss(app.scene?.background);
    sctx.fillRect(0, 0, width, height);
    sctx.drawImage(gl, r.sx, r.sy, r.sw, r.sh, 0, 0, width, height);
    overlays?.refreshGizmo();
    haveStill = true;
    stale = false;
  }

  // Right after each render: copy it when a slot will take it, else note it.
  function onRendered() {
    if (!haveStill || slotAt(performance.now()) >= nextSlot) copyLiveView();
    else stale = true;
  }

  function composeFrame() {
    fctx.drawImage(still, 0, 0);
    if (!overlays) return;
    overlays.refreshRest(performance.now());
    overlays.drawOnto(fctx);
  }

  const unsubscribe = onFrameRendered(onRendered);
  renderFrameNow(); // the first frame exists before the clock starts
  t0 = performance.now();
  let encoded = 0;
  let raf = 0;
  let active = true;
  /** @type {Error | null} the first encoder failure */
  let failure = null;
  let failedAt = 0;
  let autoStopped = false;
  /** @type {number | null} when the slot now due asked for a render */
  let waitingSince = null;

  /** @param {'size'|'duration'|'resized'|'error'} reason */
  function autoStop(reason) {
    if (autoStopped) return;
    autoStopped = true;
    cancelAnimationFrame(raf);
    onAutoStop?.(reason, reason === 'error' ? failure : undefined);
  }

  /** The first encoder failure ends the recording: nothing after it could
   *  be encoded. @param {unknown} e */
  function fail(e) {
    if (failure) return;
    failure = e instanceof Error ? e : new Error(String(e));
    failedAt = performance.now();
    autoStop('error');
  }

  function sample(now) {
    if (!active || autoStopped) return;
    const gl = app.renderer?.domElement;
    if (gl && resized(gl)) { autoStop('resized'); return; }
    if (sink.stats().bytes >= MAX_RECORDING_BYTES) { autoStop('size'); return; }
    if (now - t0 >= MAX_RECORDING_SECONDS * 1000) { autoStop('duration'); return; }
    if (slotAt(now) >= nextSlot && haveStill) {
      if (stale) {
        // The view changed after the last copy, while no slot was due: one
        // more render (asked for once) is copied, being due, and taken.
        if (waitingSince == null) {
          waitingSince = now;
          requestRender();
        }
        if (now - waitingSince < MAX_SLOT_WAIT_MS) {
          raf = requestAnimationFrame(sample);
          return;
        }
      }
      waitingSince = null;
      const due = slotAt(now);
      composeFrame();
      // Slots skipped while the page was busy are not filled in: the frame
      // before simply stays on screen until this one (timestamps carry it).
      sink.addFrame(frame, due).then((ok) => { if (ok) encoded++; }, fail);
      nextSlot = due + 1;
    }
    raf = requestAnimationFrame(sample);
  }

  // An image export would resize the renderer under the recording.
  const releaseImageCaptures = blockImageCaptures(IMAGE_EXPORT_BLOCKED_REASON);
  raf = requestAnimationFrame(sample);

  function end() {
    active = false;
    cancelAnimationFrame(raf);
    unsubscribe();
    releaseImageCaptures();
  }

  return {
    elapsedMs: () => performance.now() - t0,
    async stop() {
      if (!active) throw new Error('This recording has already ended.');
      const durationMs = (failure ? failedAt : performance.now()) - t0;
      end();
      try {
        // Close the clip at the moment of Stop: the slot covering it gets the
        // last view, unless an encoded frame already covers it (the clip then
        // ends one frame after that one, at most 1/fps past Stop).
        const endSlot = Math.max(nextSlot === 0 ? 0 : -1, Math.ceil((durationMs * fps) / 1000) - 1);
        if (!failure && haveStill && endSlot >= nextSlot) {
          if (stale) {
            renderFrameNow();
            copyLiveView();
          }
          composeFrame();
          try {
            if (await sink.addFrame(frame, endSlot)) encoded++;
          } catch (e) {
            failure = e instanceof Error ? e : new Error(String(e));
          }
        }
        // After a failure, what was encoded before it is still a video.
        let blob;
        try {
          blob = await sink.finish({ salvage: !!failure });
        } catch (e) {
          if (!failure) throw e;
          console.warn('[showroom] nothing to save after the encoder failed', e);
          const err = new Error(`${failure.message} Nothing could be saved.`, { cause: failure });
          err.name = 'VideoEncoderFailure';
          throw err;
        }
        return { blob, format: sink.format, frames: encoded, dropped: sink.stats().dropped, durationMs, error: failure };
      } finally {
        sink.cancel(); // a no-op after finish(); closes the encoder if it threw first
      }
    },
    cancel() {
      if (!active) return;
      end();
      sink.cancel();
    },
  };
}

/** Where the turn's centre (the controls target, which every turn axis
 *  passes through) is on screen, in #view CSS px; null without a view. */
export function turnCenterOnScreen() {
  const view = document.getElementById('view');
  if (!app.camera || !app.controls || !view) return null;
  app.camera.updateMatrixWorld(true);
  const p = app.controls.target.clone().project(app.camera);
  return { x: (p.x * 0.5 + 0.5) * view.clientWidth, y: (0.5 - p.y * 0.5) * view.clientHeight };
}

/** Whether the turntable (preview) currently drives the camera. */
export function isTurntablePreviewActive() {
  return !!activePreview?.isActive();
}

/** The live tracer pipeline traces every recorded frame to convergence; the
 *  window warns with this many samples per frame. */
export function tracerSamplesPerFrame() {
  return app.pipeline?.isConverged ? (app.pipeline?._cfg?.targetSamples ?? 0) : 0;
}

/** Device-pixel size of a crop of the live view (what "As on screen" records). @param {Crop | null} crop */
export function viewRegionPixels(crop) {
  const gl = app.renderer?.domElement;
  const c = crop ?? FULL_VIEW;
  if (!gl) return { width: 0, height: 0 };
  return { width: (c.x1 - c.x0) * gl.width, height: (c.y1 - c.y0) * gl.height };
}

/**
 * The video frame size for a resolution choice and what is recorded (a crop
 * of the view, or all of it, at `aspect`), within the GPU's texture limit as
 * well as the encoder's (videoPlan.js videoFrameSize).
 * @param {{resolution: string, crop: Crop | null, aspect: number}} opts
 */
export function showroomFrameSize({ resolution, crop, aspect }) {
  const px = viewRegionPixels(crop);
  return videoFrameSize({
    resolution, aspect, screenWidth: px.width, screenHeight: px.height,
    maxDim: app.renderer?.capabilities?.maxTextureSize || MAX_FRAME_DIM,
  });
}
