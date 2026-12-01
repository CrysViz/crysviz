
import * as THREE from '../external/three/three.module.js';

import { app, general} from '../state/store.js';
import {latticeDirsNorm, syncLatticeLineWidth} from './LatticeModule.js'
import { syncGroundPlaneVisibility } from './GroundPlaneModule.js'

import {updateRandomColors, startDisco, stopDisco} from '../ui/DiscoModule.js'
import { updateChargeBadges } from './ChargeBadgeModule.js'
import { updateAtomLabels } from './AtomLabelModule.js'
import { updateMeasurementLabelVisibility } from './MeasurementModule.js'
import { renderScanlinePass, toggleScanlineMode } from './ScanlinePass.js'
import { count as traceCount } from '../debug/debugTrace.js'
import { syncAtomLod } from './AtomLodModule.js'
import { updateCameraClipRange } from './CameraClipModule.js'


let isRendering = true;

// On-demand rendering: the rAF loop always runs (controls damping needs it),
// but the actual renderer/gizmo/label passes only happen when something
// invalidated the frame. Anything that changes what's on screen must call
// requestRender() — camera motion is covered by the TrackballControls 'change'
// event, scene changes by updateVisualization(), and synchronous UI-driven
// changes by the document-level catch-all listeners wired below.
let needsRender = true;

// Scratch for the camera-relative key light (animation_update).
const _keyLightOffset = new THREE.Vector3();

export function requestRender() {
  needsRender = true;
}

// Render holds: while one is held the loop keeps running (controls, timers)
// but does not draw, and the page goes on painting (the load progress bar).
// A .crysviz session or a share link changes the scene in several steps
// (structure, display settings, camera, pipeline, measurements, polyhedra),
// each of which used to get its own frame between the progress steps; held,
// the view is drawn once, when the last step is done.
let renderHolds = 0;
const RENDER_HOLD_MAX_MS = 60000;

/**
 * Hold drawing the 3D view until the returned function is called (safe to
 * call twice). Holds nest. A hold is let go by itself after a minute, so a
 * step that never finishes cannot freeze the view.
 * @returns {() => void} release
 */
export function holdRendering() {
  renderHolds += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearTimeout(timer);
    renderHolds = Math.max(0, renderHolds - 1);
    needsRender = true;
  };
  const timer = setTimeout(() => {
    if (!released) console.warn('[render] a render hold was let go after a minute');
    release();
  }, RENDER_HOLD_MAX_MS);
  return release;
}

/** Whether drawing is held (holdRendering). */
export function isRenderingHeld() {
  return renderHolds > 0;
}

/** The actual pipeline/gizmo/label draw calls for one frame, with no camera/
 *  controls/lighting update — just paint whatever the scene currently holds.
 *  Used by the on-demand animate loop (interactive:true) and, synchronously,
 *  by resizeRenderer() (interactive:false) right after it resizes the canvas:
 *  resizing a canvas clears its WebGL drawing buffer immediately (and this
 *  renderer is alpha:true, so a cleared-but-unpainted canvas is transparent),
 *  so leaving the repaint to wait for needsRender's next throttled/queued rAF
 *  tick left a real gap the browser could composite in between — the cleared,
 *  transparent canvas revealing the page's background color underneath — on
 *  every resize event during a drag. Rendering immediately, in the same tick
 *  as the resize, closes that gap. */
// ---- render benchmark mode (Debug window) ----------------------------------
// The loop below renders on demand and caps at targetFPS, so the "render f/s"
// the Debug window reports is the DEMAND rate, not what the scene could
// sustain. Benchmark mode lifts both: every tick renders, uncapped (still one
// render per animation frame, so vsync-bound), and each render ends in a 1-px
// readPixels that blocks until the GPU has finished — the measured time per
// frame then includes GPU work, and 1000/ms is the scene's real capacity.
let renderBenchmark = false;
const gpuSyncPixel = new Uint8Array(4);

export function setRenderBenchmark(enabled) {
  renderBenchmark = !!enabled;
  if (renderBenchmark) needsRender = true;
}

export function isRenderBenchmark() {
  return renderBenchmark;
}

function gpuSync() {
  try {
    const gl = app.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, gpuSyncPixel);
  } catch { /* context lost or no default framebuffer bound — timing is CPU-only then */ }
}

/**
 * Bring everything that depends on the camera's pose up to date for it,
 * without drawing: what renderFrameNow does before each frame, and what a
 * renderer of a moved camera of its own (the Showroom turntable, through the
 * image export) needs first.
 */
export function syncCameraDependentState() {
  // Charge badges are placed in screen space and culled against the current
  // camera, so they have to be updated before the scene is drawn. Cheap when
  // there are none, and the loop only runs on frames that actually render.
  updateChargeBadges();
  updateAtomLabels();
  updateMeasurementLabelVisibility();
  // Large cells reach past the default far plane; keep it behind the scene.
  updateCameraClipRange(app.camera);
  // The cell lines keep a minimum width on screen at every zoom level.
  syncLatticeLineWidth(app.camera, app.renderer);
  // Imposter atoms: refresh the near-sphere set for this camera (throttled
  // while the view moves — a deferred recompute asks for one more frame).
  if (syncAtomLod(app.camera)) requestRender();
}

export function renderFrameNow({ interactive = false } = {}) {
  if (!app.renderer || !app.pipeline || !app.scene || !app.camera) return;
  // One tick of the Debug panel's render counter per frame actually drawn
  // (the on-demand loop skips idle ticks above, so this IS the render rate),
  // plus the wall time this frame took (GPU-inclusive in benchmark mode).
  traceCount('render');
  const renderStart = performance.now();
  syncCameraDependentState();
  app.pipeline.render({ renderer: app.renderer, scene: app.scene, camera: app.camera, interactive });
  renderScanlinePass(app.renderer);
  if (app.gizmoRenderer && app.gizmoScene && app.gizmoCamera) {
    const invCamQ = app.camera.quaternion.clone().invert();
    const { a, b, c } = latticeDirsNorm();
    app.gizmoScene.userData.aArrow.setDirection(a.clone().applyQuaternion(invCamQ));
    app.gizmoScene.userData.bArrow.setDirection(b.clone().applyQuaternion(invCamQ));
    app.gizmoScene.userData.cArrow.setDirection(c.clone().applyQuaternion(invCamQ));
    app.gizmoRenderer.render(app.gizmoScene, app.gizmoCamera);
  }
  if (app.labelRenderer) app.labelRenderer.render(app.scene, app.camera);
  if (renderBenchmark) gpuSync();
  traceCount('renderMs', performance.now() - renderStart);
  // Last, while the frame is still in the drawing buffer: the renderer keeps
  // no copy (preserveDrawingBuffer off), so a reader in a later task would
  // get a cleared canvas.
  for (const fn of frameRenderedListeners) fn();
}

const frameRenderedListeners = new Set();

/**
 * Call `fn` right after every frame renderFrameNow draws, while the main and
 * gizmo canvases still hold it — the Showroom window's free recording copies
 * the view there (ui/ShowroomPanel.js).
 * @param {() => void} fn
 * @returns {() => void} unsubscribe
 */
export function onFrameRendered(fn) {
  frameRenderedListeners.add(fn);
  return () => { frameRenderedListeners.delete(fn); };
}

/** Put the camera-relative key light where it belongs for the camera's
 *  current pose: upper front-right of the camera (scratch vector, no
 *  per-frame allocation). The animate loop does this before each frame it
 *  draws; anything that renders a moved camera itself (the Showroom
 *  turntable) has to as well. */
export function syncKeyLightToCamera() {
  if (!app.keyLight || !app.camera) return;
  app.keyLight.position.copy(app.camera.position).add(
    _keyLightOffset.set(3, 4, 3).applyQuaternion(app.camera.quaternion)
  );
}

let renderOnDemandWired = false;

function wireRenderOnDemand() {
  if (renderOnDemandWired) return;
  renderOnDemandWired = true;

  // Catch-all: any user interaction that could change the scene arrives
  // through one of these. Capture phase so the flag is set even if a handler
  // stops propagation; the render itself happens on the next rAF tick, after
  // all handlers of the event have run.
  ['pointerup', 'click', 'input', 'change', 'keydown'].forEach((type) =>
    document.addEventListener(type, requestRender, { capture: true, passive: true }));

  // Deliberately NO pointermove listener: mice emit micro-move events almost
  // continuously while the cursor rests on the canvas, which would keep the
  // renderer hot. Plain hover only drives the DOM tooltip (no scene change);
  // camera drags are covered by the controls 'change' event. A future
  // hover-reactive *scene* effect must call requestRender() itself.

  window.addEventListener('resize', requestRender);
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', requestRender);
  }
}

export function pauseRendering() {
  if (!general.powerMode) {
    let now = getCurrentTime()
    //alert("Power saving mode is active. Click OK to resume rendering.");
    isRendering = false;
    console.warn(`Pause rendering ${now}`)
  }
  else{
    return;
  }
}

export function resumeRendering() {
  if (!isRendering) {
    let now = getCurrentTime()
    isRendering = true;
    needsRender = true;
    console.warn(`Resume rendering ${now}`)
    animation_update(); // restart loop
  }
}

function getCurrentTime() {
  const now = new Date();
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');

  return `${hours}:${minutes}:${seconds}`;
}

let targetFPS = 80;           // desired max FPS
let lastFrameTime = 0;
let lastTime = performance.now();
let frames = 0;
let fps = 0;
let keyState={};
let isKeyComboActive = false;
// Disco mode requires holding the combo for DISCO_HOLD_MS before it engages —
// a bare press-and-release must not trigger it. comboHeldSince is the
// timestamp the combo most recently became active (null while inactive);
// discoEngaged tracks whether the hold threshold has actually been reached
// (and thus whether stopDisco() is owed on release).
const DISCO_HOLD_MS = 1000;
let comboHeldSince = null;
let discoEngaged = false;

const cameraPanRight = new THREE.Vector3();
const cameraPanUp = new THREE.Vector3();
const cameraPanOffset = new THREE.Vector3();
const cameraPanDrift = new THREE.Vector3();
const cameraPanTarget = new THREE.Vector3();

let _counter = 1;


window.addEventListener('keydown', (event) => {
  keyState[event.code] = true;
  //console.log('Key pressed:', event.code, keyState);
  // Hidden scanline mode: Alt+8, a one-shot toggle (not a hold, unlike disco
  // above) — press once to enter, press again to leave. event.repeat guards
  // against the OS's key-repeat re-firing this on every autorepeat tick
  // while the combo is held down.
  if (event.altKey && event.code === 'Digit8' && !event.shiftKey && !event.ctrlKey
      && !event.metaKey && !event.repeat) {
    toggleScanlineMode();
    requestRender();
  }
});

window.addEventListener('keyup', (event) => {
  keyState[event.code] = false;
  //console.log('Key released:', event.code, keyState);
});

// A held combo's keyup can be missed if the window loses focus mid-hold (e.g.
// alt-tab) — clear all key state so a stuck combo (disco mode) exits on the
// next frame instead of leaving colors scrambled indefinitely.
window.addEventListener('blur', () => { keyState = {}; });

/** Zero the TrackballControls damping momentum once it is sub-perceptual.
 *  The residuals live in the (private) gap vectors `_moveCurr - _movePrev`,
 *  `_zoomEnd - _zoomStart`, `_panEnd - _panStart` and the decaying
 *  `_lastAngle`; each shrinks by dynamicDampingFactor per frame and only
 *  approaches zero asymptotically. When noPan is set, Trackball can still
 *  receive touch pan samples, but `_panCamera()` is intentionally skipped, so
 *  its pan gap is already irrelevant. Thresholds are chosen at the sub-pixel
 *  level (screen-normalized units / radians). No-op for staticMoving. */
function settleControlsMomentum(controls) {
  if (!controls || controls.staticMoving || !controls._moveCurr) return;
  const GAP2 = 1e-8; // squared length of a ~1e-4 screen-units residual
  const ANGLE = 1e-4; // radians — sub-pixel rotation at typical view sizes
  const panSettled = controls.noPan
    || controls._panEnd.distanceToSquared(controls._panStart) < GAP2;
  if (controls._moveCurr.distanceToSquared(controls._movePrev) < GAP2
      && Math.abs(controls._lastAngle ?? 0) < ANGLE
      && controls._zoomEnd.distanceToSquared(controls._zoomStart) < GAP2
      && panSettled) {
    controls._movePrev.copy(controls._moveCurr);
    controls._zoomStart.copy(controls._zoomEnd);
    controls._panStart.copy(controls._panEnd);
    controls._lastAngle = 0;
  }
}

export function animation_update(time = 0) {
  if (_counter == 1){
     app.clock = new THREE.Clock();
     wireRenderOnDemand();
  }
  if (!isRendering) return;
  requestAnimationFrame(animation_update);
  const interval = 1000 / targetFPS;
  if (!renderBenchmark && time - lastFrameTime < interval) return;
  lastFrameTime = time;

  // Keep the target fixed on the structure center, and represent the camera
  // plane translation as an offset so later rotations continue to pivot around
  // the structure in place. Mouse and touch pan are direct now, so Trackball's
  // target drift is normally zero; this remains a safety net for residual
  // drift. The pre/post offset removal and reapplication are load-bearing.
  const camera = app.camera;
  const controls = app.controls;
  camera.updateMatrixWorld(true);
  cameraPanRight.setFromMatrixColumn(camera.matrixWorld, 0);
  cameraPanUp.setFromMatrixColumn(camera.matrixWorld, 1);
  cameraPanOffset.copy(cameraPanRight).multiplyScalar(app.cameraPan.x)
    .addScaledVector(cameraPanUp, app.cameraPan.y);
  camera.position.sub(cameraPanOffset);
  cameraPanTarget.copy(controls.target);

  // Damping needs to keep progressing, and update() fires the 'change' event
  // (-> requestRender) whenever the camera actually moved — including
  // programmatic moves and the damping coast-down.
  controls.update();

  // Absorb native pan drift into the persistent 2D state using the NEW camera
  // basis, then restore the structure center as controls.target. Trackball's
  // update() has already called lookAt(target), so translating the camera back
  // and reapplying the offset does not require (and must not cause) another
  // lookAt call.
  cameraPanDrift.subVectors(controls.target, cameraPanTarget);
  camera.updateMatrixWorld(true);
  cameraPanRight.setFromMatrixColumn(camera.matrixWorld, 0);
  cameraPanUp.setFromMatrixColumn(camera.matrixWorld, 1);
  app.cameraPan.x += cameraPanDrift.dot(cameraPanRight);
  app.cameraPan.y += cameraPanDrift.dot(cameraPanUp);
  controls.target.copy(cameraPanTarget);
  camera.position.sub(cameraPanDrift);
  camera.position.addScaledVector(cameraPanRight, app.cameraPan.x);
  camera.position.addScaledVector(cameraPanUp, app.cameraPan.y);
  // The matrix update above captured the UNPANNED pose, and an idle frame
  // returns before rendering (which is what would refresh it) — so between
  // renders every reader of camera.matrixWorld (raycast picking, tooltips,
  // projections) saw the camera sitting one pan away from where it is.
  camera.updateMatrixWorld(true);
  // Snap out the damping tail: TrackballControls' momentum decays
  // exponentially and never reaches zero on its own, so 'change' events (and
  // thus render-on-demand frames + tracer accumulation resets) trail on for
  // seconds at sub-pixel amplitude. Once every residual is below perception,
  // zero it EXACTLY so the camera is strictly static from then on.
  settleControlsMomentum(app.controls);

  // Offscreen capture in progress (PNG export): skip the pipeline/gizmo/label
  // passes for this tick so the export is the SOLE render driver. Otherwise an
  // interactive animate frame would take the tiled path, leave a round in
  // flight, and the export's next paced render would abandon it with
  // resetAccumulation() — the "Rendering… 4/8/4…" oscillation + permanent
  // stall. controls.update() above (damping) and the RAF chain stay live, and
  // needsRender is left untouched so the view resumes on the first free tick
  // (the export's finally also calls requestRender()).
  if (app.offscreenRenderHold) return;
  // A session being applied (holdRendering): drawn once it is done.
  if (renderHolds > 0) return;
  //if (_counter%60 === 0 || _counter=== 1) {
  //  console.log('[animate] rendered camera UUID:', camera.uuid, 'controls.object UUID:', controls.object?.uuid);
  //}

  // Continuous animations hold the render flag high while active.
  isKeyComboActive = keyState['ControlLeft'] && keyState['KeyD'];
  if (isKeyComboActive && comboHeldSince == null) {
    comboHeldSince = time; // rising edge — start timing the hold
  } else if (!isKeyComboActive) {
    if (discoEngaged) stopDisco();
    discoEngaged = false;
    comboHeldSince = null;
  } else if (!discoEngaged && time - comboHeldSince >= DISCO_HOLD_MS) {
    // Combo has been held continuously past the threshold — engage now,
    // rather than on a quick press-and-release.
    discoEngaged = true;
    startDisco();
  }
  const autoRotating = app.angularVelocity != null &&
    general.autoRandomEnabled && app.angularVelocity.lengthSq() > 0;
  if (autoRotating || isKeyComboActive || renderBenchmark) needsRender = true;

  if (!needsRender) {
    // Idle: skip all render work; restart the FPS window so the counter only
    // measures continuously rendered stretches.
    frames = 0;
    lastTime = time;
    return;
  }
  needsRender = false;

  frames++;
  const delta = time - lastTime;
  if (delta >= 1000) { // every 1 second
    fps = (frames / delta) * 1000;
    console.debug('FPS:', Math.round(fps));
    frames = 0;
    lastTime = time;
  }

  _counter = _counter+1;

  // A per-frame block here used to re-derive the scene background and lattice
  // colour from prefers-color-scheme. ThemeManager owns both now, and it
  // stores --lattice-color as a CSS string, so the numeric comparisons this
  // block guarded on could never match — it was dead, and it would have
  // fought the theme every frame the moment those types lined up again.

  // Update camera-relative lighting position: single key light from upper
  // front-right relative to the camera.
  syncKeyLightToCamera();

  // Keep the ground disc's visibility in sync with a possibly-direct
  // general.rtGroundPlane write (O(1); onBeforeRender can't un-hide a hidden mesh).
  syncGroundPlaneVisibility();

  renderFrameNow({ interactive: true });
  if (autoRotating) {
      const delta = app.clock.getDelta(); // seconds since last frame
      const axis = app.angularVelocity.clone().normalize();
      const angle = app.angularVelocity.length() * delta;

      const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);

      // Rotate camera position around the target
      app.camera.position.sub(app.controls.target);
      app.camera.position.applyQuaternion(q);
      app.camera.position.add(app.controls.target);

      // Rotate camera orientation
      app.camera.quaternion.premultiply(q);

      // Optionally add decay
      //app.angularVelocity.multiplyScalar(0.98); // damping if desired
    }

  //console.log(keyState)
  if (discoEngaged) {
    // Update colors every 20th timestep
    if (_counter >= 20) {
      if (_counter%10 == 0){
        updateRandomColors();
      }
    }
  }


  }
