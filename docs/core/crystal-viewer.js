// .........................................................................................................core
// store.js contains all state and default variables, e.g. three,js related, colors, default structure, etc.
//
//  This is currently necessary as classes are not yet fully adapter. structureData, originalStructureData,spinsData are global variables for now and should be replaced
//  with the proper classes. However, this already solved some problems with camera and controls getting redefined as a side effect of some functions of the viewing angle
//  control. The rest of the singletons should be preserved.
// .........................................................................................................

import { measurements,app,fileBrowser, general, groups} from '../state/store.js';
import {defaultPOSCAR4} from '../defaults/structure_defaults.js'

// import from the old file structure that need to be combined and ported to the new structure
import { setupStructureInput } from '../ui/StructureInputModule.js';
import { showLoadErrorModal, showLoadWarningModal } from '../ui/LoadErrorModal.js';
import { loadIncarSpins } from '../ui/IncarSpinImport.js';

// ........................................................................................................
// Import Modules
//
// These modules should contain all the functions related to specific functionalities
//
// .........................................................................................................
import { createBackgroundControl } from '../ui/BackgroundPicker.js';
import { setupThemeSystem } from '../ui/ThemeManager.js';
import { setupMobileMenu } from '../ui/MobileMenu.js';
import { setupControlsWiring, sizeSliderToValue, ATOM_SIZE_RANGE, BOND_RADIUS_RANGE } from '../ui/ControlsWiring.js';
import { setupSceneInteraction } from '../ui/SceneInteraction.js';
import { setupMeasurementToolbar } from '../ui/MeasurementToolbar.js';
import { pauseRendering, resumeRendering,animation_update,requestRender,runPeriodicWrapped,
  applyRotationFromUI, captureSceneToPng, captureSceneToSvg, getActivePipeline } from '../render/index.js'; // animate function is not really an animation, but the function that runs the frames.
import { setActivePipelineFromController, reapplyAtomForceColors } from '../ui/ColorPanel.js';
import {createShareButton,loadSharedStructure,loadCrysvizFile} from '../ui/ShareModule.js';
import {loadFromFilePath} from '../io/index.js';
import {updateBonds,rebuildBonds,disposeBondsMesh} from '../render/index.js'
import {updateOverlayBonds,rebuildOverlayBonds} from '../render/index.js'
import { updateLattice,recomputeLatticeDirs} from '../render/index.js'
import {
  updateAsymmetricUnit, updateAsuAtomHighlight, updateSymmetryElements,
  refreshAsymmetricUnitIfStale, refreshSymmetryElementsIfStale,
} from '../render/index.js'
import { updatePolyhedra, polyhedraInScene, notifyColorsChanged } from '../render/index.js'
import {rebuildAtoms,updateAtoms,deriveVisibleWrapped} from '../render/index.js';
import {rebuildOverlayAtoms,updateOverlayAtoms} from '../render/index.js';
import {updateHydrogenBonds} from '../render/index.js';


import {updateAllMeasurements,clearMeasureGraphics,clearMeasure} from '../render/MeasurementModule.js' // not all imports might be needed in this file


import { initModifyStructureButton } from '../ui/addToStructureModule/AddStructureModule.js'
import { refreshFileStructureSummary } from '../ui/FileStructureSummary.js';
import { selectStructure } from '../ui/FileBrowswerPanel.js'
import { repaintSelectionGlow } from '../ui/SelectAndHighlightModule.js'
// PanelManager stays in the shared graph (getPanelPref etc. are used by modules
// widget mode keeps, like TrajectoryPanel). revealFeaturePanels is called from
// the structure-load path below; in widget mode no panels are registered, so it
// is a safe no-op. The rest of the panel setup moved to core/fullApp.js.
import { revealFeaturePanels } from '../ui/panels/PanelManager.js'
import { exampleSignature } from '../state/exampleSignature.js';
import {initFontScale} from '../ui/FontScaleModule.js'

import { updateField, parseCHGCARFile, parseCubeFile, parseWavecarFile, clearField, revealFieldPanelForCurrentStructure } from '../render/index.js';
import { updateGroundPlane } from '../render/index.js';
import { applyFieldPeriodicBounds, updateForces, updateSpins } from '../render/index.js';
import { applyPlanesPeriodicBounds } from '../ui/PlanesPanel.js';

// Full-app-only UI (panels, backend/save/export/debug, phonopy, keyboard,
// projection) is loaded lazily from core/fullApp.js — during boot for the full
// app (so it stays offline-complete), never in widget mode. `fullAppHooks` holds
// the callbacks the shared load path needs from it (currently the phonopy loader).
let fullAppHooks = {};

// .........................................................................................................
// Import Panels
//
// Panel files should contain all the functions related to a specific panels
//
// // .........................................................................................................
import {setupScene, setupCameraButtons,resizeRenderer, switchCameraType, recenterCamera, setViewDirection
} from '../ui/WindowAndSceneControls.js'
import {initGizmoDrag} from '../ui/GizmoDrag.js'
import {renderComposition} from '../ui/StructureInfoPanel/General.js';
import { clearCompositionRowRegistry } from '../ui/StructureInfoPanel/components/CompositionRow.js';

// NOTE: share-related import utils still need to move into the "share" module.



// file browser test
//
//


// Class Structure
//

// New imports (which go here, because they need initializations that happen above until things are refactored)
import { parse_any } from '../io/index.js';
import { FileSource, detectFormat, materialize, HEAD_BYTES } from '../io/index.js';
import { planLoadedTrajectory, LoadCancelledError } from '../io/trajectoryLoadPlan.js';
import { initializeUIOnLoad } from '../ui/StructureInputModule.js';
import { fieldBrowser } from '../ui/FieldPanel.js';
import { resetMathBackend } from '../math/index.js';
import { applyFrameFast } from '../render/FastFrameModule.js';
import { getActiveStructure, getContainerForStructure } from '../state/structures.js';
import { setLoadStep } from '../ui/BootProgress.js';

// ........................................................................................................
//
// Some thing need to be globally defiend here. There should only be status variables left.
// Nothing should be defined here. Use store, classes, panels or modules for new definitions!
// ........................................................................................................

//console.log = () => {};
//console.warn = () => {};

// Only the very first structure shown gets a fresh fit-to-structure camera
// (switchCameraType); every later load/switch re-centers on the new
// structure but keeps the user's chosen rotation and zoom (recenterCamera).
let cameraFitted = false;

const status = document.getElementById('status');
const setStatus = (s) => {
  if (status) status.textContent = s;
};

// ........................................................................................................
//
//These will not be kept as sson as classes and therefore trajectories are workgin
// ........................................................................................................



// The Files list emptied (its last row deleted): no structure is selected, and
// the view must not go on showing the deleted one. Its objects in the scene
// (atoms, bonds, cell, polyhedra, arrows, labels, measurements) are hidden
// rather than torn down module by module: the next structure shown rebuilds or
// updates them as on any switch, and updateVisualization shows them again.
// Lights and the ground plane stay.
/** @type {Set<any>} */
const hiddenWhileEmpty = new Set();

export function clearStructureView() {
  for (const object of app.scene?.children ?? []) {
    if (object.isLight || object === groups.groundMesh || !object.visible) continue;
    object.visible = false;
    hiddenWhileEmpty.add(object);
  }
  // The Structure window's formula and atom rows were the deleted
  // structure's. Its row updaters go too: they would read the (now absent)
  // selected structure on the next colour change.
  clearCompositionRowRegistry();
  const heading = document.querySelector('#structureToggle h4');
  if (heading) heading.textContent = 'No structure loaded';
  const composition = document.getElementById('composition');
  if (composition) composition.innerHTML = '';
  requestRender();
}

function showHiddenWhileEmpty() {
  for (const object of hiddenWhileEmpty) object.visible = true;
  hiddenWhileEmpty.clear();
}

function updateOther() {
  clearMeasureGraphics();

  measurements.measureLines.forEach(line => app.scene.add(line));
  measurements.measureLabels.forEach(label => app.scene.add(label));

  recomputeLatticeDirs();
  console.time("other:updateAllMeasurements");
  updateAllMeasurements();
  console.timeEnd("other:updateAllMeasurements");
}

export function updateVisualization(options = {}) {
  const {
    // Main Structure
    atomsUpdate = true,
    reRenderAtoms = false,
    bondsUpdate = true,
    reRenderBonds = false,
    reRenderLattice = true,

    // Overlay structures (Structure Overlay module) — applies to every entry
    // in fileBrowser.overlayEntries, each rendered/updated with its own opacity
    // and bonds-visibility (no single shared "second" opacity/visibility anymore).
    SecondAtomsUpdate = false,
    SecondReRenderAtoms = false,
    SecondBondsUpdate = false,
    SecondReRenderBonds = false,

    // Panels
    reRenderOther = true,
    reRenderComposition = false,

    // Polyhedra are expensive (per-atom hull recompute). Default on to preserve
    // existing behavior for every panel/playback caller; the hot MD/relax paths
    // pass false so a fallback frame doesn't pay for a polyhedra rebuild every step.
    // Gated separately from reRenderOther because several reRenderOther:false
    // callers (lattice transform, cut planes, bond-length edits) DO move geometry
    // and rely on polyhedra refreshing.
    reRenderPolyhedra = true,

    // The periodic IMAGE SET itself changed — "Show Periodic Images", the
    // Cell & Supercell panel's display boundary (general.periodicBounds), PBC
    // bonds. Atoms and bonds are rebuilt from it by the flags above; the other
    // things drawn per image (force/spin arrows, the volumetric field) are
    // refreshed by this one, since nothing else in the app watches the
    // boundary. Off by default: the hot paths (MD/relax frames, trajectory
    // playback) move atoms within a FIXED image set and refresh their own
    // arrows.
    reRenderPeriodic = false,
    // The crysviz:colors-changed broadcast at the end (composition pie dots,
    // Polyhedron Inspector re-render). On by default as a safety net; the
    // trajectory player's light per-frame path passes false — a positions-only
    // frame switch changes no colours, and every settle frame broadcasts.
    notifyColors = true,

    mOpacity = general.mainOpacity,
    reRenderField = false
  } = options;


  if (!fileBrowser.selectedStructure) {
    return;
  }
  // A structure again after the Files list was emptied: what clearStructureView
  // hid comes back before it is updated for this structure.
  if (hiddenWhileEmpty.size) showHiddenWhileEmpty();

  // Every instance-indexed consumer below reads periodic.visibleWrapped, which is
  // derived from periodic.wrapped. Callers that recompute .wrapped themselves
  // (runPeriodicWrapped in the MD/relax loops, AddonAPI, polyhedra) would otherwise
  // leave .visibleWrapped pointing at the previous frame's object, so the atoms
  // never move on the non-rebuild path. Re-derive here, once, for all of them.
  // Cheap: same-reference no-op unless an atom is actually hidden.
  deriveVisibleWrapped(fileBrowser.selectedStructure);

  // Honor the active Atoms colour MODE before the atoms render below reads
  // atom.color. "Force" colouring is frame-dependent (magnitudes change every
  // step) and each new trajectory/MD frame is materialised with atom.color reset
  // to the element default (materializeFrame.applyFrameStyles), so without this
  // the force colour map would only ever paint the frame it was switched on.
  // Central here so every full-render caller — trajectory settle loads, the
  // scrub path, panel refreshes — keeps it alive; no-op unless force mode is on.
  reapplyAtomForceColors(fileBrowser.selectedStructure);

  // Main Structure
  if (reRenderAtoms) {
    console.warn("Calling rebuildAtoms")
    rebuildAtoms(mOpacity);
  }
  if (!reRenderAtoms && atomsUpdate) {
    console.warn("Calling updateAtoms with opacity")
    updateAtoms(mOpacity);
    // updateAtoms turns every glow off: the selection's goes back on (a
    // colour or size edit, a panel refresh, ... must not drop it).
    repaintSelectionGlow();
  }

  if (reRenderBonds) {
    if (general.showBonds) {
      console.warn("Calling rebuildBonds")
      rebuildBonds(mOpacity)
    } else {
      disposeBondsMesh(true);
    }
  }

  if (!reRenderBonds && bondsUpdate && general.showBonds) {
    console.warn("Calling updateBonds")
    updateBonds(mOpacity)
  }

  // Everything else that is drawn once per periodic image: one arrow per drawn
  // atom (render/SpinModule.js, render/ForceModule.js) and the volumetric
  // field repeated into the cells the boundary reaches (render/
  // Render3DFieldModule.js). Rebuilt, not moved — the image COUNT changed.
  // (Like ShareModule.js and SelectAndHighlightModule.js, this refresh always
  // draws the structure's own spins: SpinPanel.js's separate "manual spins"
  // textarea mode lives in that panel's DOM, so a boundary edit made while
  // manual spins are showing reverts to the structure's until the next manual
  // redraw.)
  if (reRenderPeriodic) {
    if (general.forcesActive) updateForces(general.forceScale ?? 1.0, general.forceColorMap ?? 'heatmap');
    if (general.spinsActive) updateSpins(general.spinScale ?? 1.0, false, [], general.spinColorMap ?? 'none');
    applyFieldPeriodicBounds();
    applyPlanesPeriodicBounds();
  }

  // Overlay structures — one rebuild/update pass per fileBrowser.overlayEntries
  // entry, each keeping its own opacity and bonds visibility.
  if (SecondReRenderAtoms || SecondAtomsUpdate || SecondReRenderBonds || SecondBondsUpdate) {
    for (const entry of fileBrowser.overlayEntries) {
      if (SecondReRenderAtoms) {
        console.warn("Calling rebuildOverlayAtoms")
        rebuildOverlayAtoms(entry.key, entry.structure, entry.opacity);
      } else if (SecondAtomsUpdate) {
        console.warn("Calling updateOverlayAtoms")
        updateOverlayAtoms(entry.key, entry.structure, entry.opacity);
      }

      if (SecondReRenderBonds) {
        console.warn("Calling rebuildOverlayBonds")
        rebuildOverlayBonds(entry.key, entry.structure, entry.opacity, entry.showBonds);
      } else if (SecondBondsUpdate) {
        console.warn("Calling updateOverlayBonds")
        updateOverlayBonds(entry.key, entry.structure, entry.opacity, entry.showBonds);
      }
    }
  }

  // TODO: overlay-structure lattice re-render is not implemented
  // (updateOverlayLattice does not exist). Left disabled rather than throwing.
  // if (SecondReRenderLattice) updateOverlayLattice(general.secondLatticeColor);

  // Panels
  if (reRenderComposition != false) {
    renderComposition(reRenderComposition);
    // #addButton is only (re)created when renderComposition() runs, so
    // (re)wire the Modify Structure panel here rather than on every
    // updateVisualization() call — avoids stacking duplicate click listeners
    // on the same live button node.
    initModifyStructureButton();
    // The Files window's Structure info section shows this structure's
    // geometry; a live edit (Modify Structure) or a relaxation step lands
    // here, so let it re-check (cheap when nothing changed).
    refreshFileStructureSummary();
  }
  console.time("uv:updateLattice");
  if (reRenderLattice) {
    updateLattice(general.currentLatticeColor);
    // The field copies are translated by the structure lattice (a supercell
    // repeats the field's original sub-cell, gaps included), so re-seat them
    // whenever the lattice is rebuilt. Idempotent and cheap when unchanged.
    if (!reRenderPeriodic) applyFieldPeriodicBounds();
    // Unconditional: this is also what drops a wedge whose structure is no
    // longer selected.
    updateAsymmetricUnit();
    // Same for the symmetry elements (render/SymmetryElementsModule.js).
    updateSymmetryElements();
  }
  // Atoms move, go, come and hide without the cell changing (Modify
  // Structure, Hide mode, delete, a fixed-cell frame, an MD step): the wedge
  // and the elements stop drawing a symmetry found for other atoms, and come
  // back if the atoms do (render/symmetryInputs.js). A comparison, not a
  // rebuild, unless that changed.
  refreshAsymmetricUnitIfStale();
  refreshSymmetryElementsIfStale();
  // Atoms can move without the cell changing (Wyckoff editor), so the
  // in-wedge highlight refreshes every pass; it is a no-op while off.
  updateAsuAtomHighlight();
  console.timeEnd("uv:updateLattice");
  console.time("uv:updateOther");
  if (reRenderOther) updateOther();
  // Polyhedra depend on atoms/bonds/lattice, so refresh them whenever the scene
  // re-renders and the feature is on (persists across structure & frame changes).
  // Also run when "Complete Polyhedra" is on (faces hidden) so the completing atoms are
  // computed and shown. And while polyhedra are still in the scene with the
  // feature off, so updatePolyhedra clears them: a .crysviz session, share
  // link or kept view that turns it off (ui/ShareModule.js applyDisplaySettings)
  // and the Polyhedron Inspector on close set the flag without the toggle's
  // handler, and the polyhedra of the structure shown before stayed on screen
  // over this one and every structure after it.
  if (reRenderPolyhedra && (general.showPolyhedra || general.completePolyhedra || polyhedraInScene())) updatePolyhedra();
  console.timeEnd("uv:updateOther");
  // Broad safety net: every colour edit path (individual atom/bond/polyhedron,
  // element/category bulk edits, force/length colour-mode switches) ends up
  // calling updateVisualization() to make the change visible, even the ones
  // that don't separately call updatePolyhedraColors() — so anything that
  // needs to stay in sync with live colour edits (e.g. the Polyhedron
  // Inspector's mini render) can listen for this instead of tracking down
  // every individual call site.
  if (notifyColors) notifyColorsChanged();
  if (reRenderField) {
    if (fileBrowser.selectedStructure.volumetricFields && fieldBrowser.selectedField) {
      updateField();
    }
    else {
      clearField();
    }
  }

  if (measurements.measureLines.length > 0) {
    updateAllMeasurements();
  }

  // Dashed D-H...A hydrogen bonds track the same geometry as bonds/measurements:
  // recompute them here so they follow structure switches, trajectory steps,
  // periodic-image changes and slider edits. Cheap no-op when nothing eligible
  // is enabled (see HydrogenBondModule.computeHydrogenBonds).
  updateHydrogenBonds(fileBrowser.selectedStructure);

  // Reposition the raster ground disc to the (possibly new) structure bottom —
  // covers load/switch, supercell, cut planes, atom-size rebuilds, trajectory
  // steps. O(1) when the ground is off.
  updateGroundPlane();

  // Everything above mutated the scene; schedule a frame (rendering is on-demand).
  requestRender();
}

function commitHostPositions() {
  const structure = getActiveStructure();
  if (!structure) return false;
  const frac = structure.atoms.map((atom) => atom.position);
  runPeriodicWrapped(structure.periodic, frac, [...structure.elements], structure.lattice);
  updateVisualization({
    atomsUpdate: true,
    bondsUpdate: true,
    reRenderAtoms: true,
    reRenderBonds: true,
    reRenderLattice: true,
    reRenderOther: false,
    reRenderComposition: false,
    reRenderPolyhedra: general.showPolyhedra || general.completePolyhedra,
  });
  return true;
}

export async function loadStructure(content, fileName = '', isDefault = false, format = '', options = {}) {
  try {

    const parserFileName = format && !String(fileName).toLowerCase().endsWith(`.${String(format).toLowerCase()}`)
      ? `${fileName}.${format}`
      : fileName;
    let structureContainer = null;

    // `content` may be a string, an ArrayBuffer, a Blob/File, or an io/FileSource.
    // Wrapping it here means nothing below has to care, and crucially means a
    // format can decline to be read in full — which is the only way a multi-GB
    // WAVECAR can be opened at all.
    const source = FileSource.from(content);

    // Format detection lives in io/formats.js and goes by the file's contents
    // first: the first HEAD_BYTES are read for every file (one cheap slice,
    // even for a multi-GB WAVECAR) and the name is only the tiebreak/fallback.
    const head = await source.readHead(HEAD_BYTES);
    const descriptor = detectFormat({ fileName: parserFileName, head });

    // Text formats get the whole file as a string exactly as before; .traj gets
    // an ArrayBuffer; WAVECAR gets the FileSource itself and reads byte ranges.
    const payload = await materialize(source, descriptor);

    switch (descriptor.id) {
      case 'crysviz':
        // A saved CrysViz session: structure + full visual state (ShareModule).
        // Loads its own structure via parsePOSCAR -> initializeUIOnLoad.
        structureContainer = await loadCrysvizFile(payload, fileName, { keptFrames: !!options?.keptFrames });
        break;

      case 'wavecar':
        // A proxy over the file rather than a parse of it: only the headers are
        // read now, and individual bands are expanded on demand. This may open a
        // dialog when the cell does not match the selected structure.
        // `materialize` returns the FileSource itself for a random-access format;
        // the cast tells the checker which arm of its union this branch is in.
        structureContainer = await parseWavecarFile(
          /** @type {import('../io/index.js').FileSource} */ (payload), fileName);
        break;

      case 'cube':
        structureContainer = await parseCubeFile(/** @type {string} */ (payload), fileName, { periodic: options?.periodic });
        break;

      case 'chgcar':
      case 'elfcar':
        // Random-access, like WAVECAR: the FileSource's Blob goes to the parse
        // worker by reference instead of being read into a string here.
        structureContainer = await parseCHGCARFile(
          /** @type {import('../io/index.js').FileSource} */ (payload), fileName,
          descriptor.id === 'elfcar' ? 'ELFCAR' : 'CHGCAR');
        break;

      case 'phonopy-modes':
      case 'phonopy-cells':
      case 'phonopy-dos':
        // phonopy output: the phonon session builds (or joins) the supercell
        // row the modes are shown on and opens the Phonon windows. Reached only
        // in the full app (via fullApp's hook) — widget mode loads .crysviz, not
        // phonopy, so the phonon module is never pulled into the embed.
        if (!fullAppHooks.loadPhonopyFile) throw new Error('Phonopy loading is unavailable in this mode');
        structureContainer = await fullAppHooks.loadPhonopyFile(/** @type {string} */ (payload), fileName, descriptor.id,
          { interactive: options?.interactive !== false });
        break;

      case 'incar': {
        // No atoms in an INCAR: its MAGMOM is offered to the selected structure
        // as spins, behind a dialog. Nothing about the scene's geometry changes,
        // so this returns before the camera/measurement resets below. A file
        // with no usable moments throws and reaches the modal in the catch.
        const imported = await loadIncarSpins(/** @type {string} */ (payload), fileName);
        if (!imported) {
          setStatus('Load cancelled.');
          return { ok: false, cancelled: true, name: fileName, format: format || undefined };
        }
        return { ok: true, container: imported.container, name: fileName, format: format || undefined };
      }

      // Everything else is a structure file and goes through the single pure
      // pipeline. parse_any picks the format (POSCAR is its fallback) and
      // returns a StructureContainer; registration happens once via
      // initializeUIOnLoad.
      default:
        structureContainer = await parse_any(payload, parserFileName, false, descriptor.id);
        // The parser filename may carry a format suffix, but the browser must
        // display the manifest/addon supplied name verbatim.
        if (structureContainer) structureContainer.fileName = fileName;
        // A parser that returns an empty container (no structures, or a
        // structure with no atoms) "loaded" nothing — treat it as a failure so
        // it reaches the warning modal instead of silently doing nothing.
        // Through the frame seam, not `structures` directly: a multi-frame
        // file comes back as a TrajectoryContainer whose `structures` is a
        // sparse array with no slot occupied until a frame is shown, and
        // `.some()` skips holes — indexing it here rejected every good
        // multi-step OUTCAR/XYZ/pw.x trajectory as "no atoms found".
        if (!structureContainer?.frameCount || !structureContainer.hasAtoms()) {
          throw new Error('No atoms or structures were found in this file.');
        }
        // A trajectory a reader could not plan before parsing is held against
        // the memory limit now, before it is shown (io/trajectoryLoadPlan.js).
        await planLoadedTrajectory(structureContainer);
        initializeUIOnLoad(structureContainer);
        // A CIF carries a declared space group. Offer to keep it (Wyckoff editor
        // in the file's own setting) once the structure is selected — skipped for
        // the built-in default so startup stays promptless. Routed through the
        // full-app hook (like the phonopy loader) so the symmetry modal loads at
        // boot in the full app but never in the widget embed, which only opens
        // .crysviz sessions and has no panel chrome anyway. An mCIF declares
        // no space group here but may still give errors (standard
        // uncertainties), which the same hook offers to read.
        if ((descriptor.id === 'cif' || descriptor.id === 'mcif') && !isDefault) {
          await fullAppHooks.offerCifSymmetryChoice?.(fileBrowser.selectedStructure, fileName,
            { interactive: options?.interactive !== false });
        }
        break;
    }

    // A WAVECAR or cube whose dialog was cancelled deliberately loads nothing. That is a
    // user decision, not a failure, so return quietly instead of falling into
    // the "loader returned no container" error below.
    if (structureContainer === null && (descriptor.id === 'wavecar' || descriptor.id === 'cube')) {
      setStatus('Load cancelled.');
      return { ok: false, cancelled: true, name: fileName, format: format || undefined };
    }

    if (!structureContainer) throw new Error('Structure loader returned no structure container');
    // The start-up demo, and an example from the catalogue (options.example,
    // io/ExampleCatalog.js), which is one more of the same: reloading loses
    // nothing the user made, so the reload guard (ui/LeaveGuard.js) does not
    // count it.
    const untouchedExample = isDefault || options?.example === true;
    if (untouchedExample) structureContainer.isBootDefault = true;

   revealFeaturePanels();

    // A file that carried volumetric data is opened for that data, so bring the
    // Volumetric Field window up rather than leaving it collapsed in the dock.
    // No-op for a plain structure file.
    revealFieldPanelForCurrentStructure();

    createShareButton();
    // NOTE: do not call updateVisualization() here. Every load path above funnels
    // through initializeUIOnLoad() -> selectLastAddedRow() -> updateStructureFromRowAndStep(),
    // which already performs a full atoms+bonds+field+other re-render. Re-rendering here
    // doubled the (expensive, O(n^2)) bond build on every load.
    // A .crysviz that restored a camera pose owns it — don't overwrite. But a
    // session WITHOUT a saved camera (widget #load-file= payloads, share links
    // with no pose) must still be fit/centered, or the orbit target is left at
    // the (0,0,0) cell corner. loadCrysvizFile stamps container.cameraRestored.
    const cameraRestored = descriptor.id === 'crysviz'
      && structureContainer?.cameraRestored === true;
    // Nothing selected (the Files list was emptied and the new row could not
    // be selected, e.g. with the Files window closed): no structure to fit.
    if (!cameraRestored && fileBrowser.selectedStructure) {
      // The first structure ever shown gets a fresh fit-to-structure camera;
      // later loads/switches keep the user's rotation and zoom, only
      // re-centering on the new structure (see `cameraFitted`).
      if (!cameraFitted) {
        switchCameraType();
        cameraFitted = true;
      } else {
        recenterCamera();
      }
      clearMeasure();
    }
    resizeRenderer(app.orthographicFrustumSize);

    // Soft warnings a parser attached for data it loaded WITHOUT (e.g. an
    // aims.out that is spin-polarised but whose per-atom moments we couldn't
    // read). The structure loaded fine; this just tells the user what dropped.
    const warnings = structureContainer.loadWarnings;
    if (Array.isArray(warnings) && warnings.length) {
      showLoadWarningModal({ fileName, message: warnings[0] });
    }

    // The example as loaded (the start-up one with its saved preferences):
    // the reload guard (ui/LeaveGuard.js) holds a reload once it differs from this.
    if (untouchedExample) structureContainer.bootSignature = exampleSignature(structureContainer);

    return { ok: true, container: structureContainer, name: fileName, format: format || undefined };
  } catch (error) {
    // Cancelled at the memory-limit prompt: a user decision, not a failure.
    if (error instanceof LoadCancelledError) {
      setStatus('Load cancelled.');
      return { ok: false, cancelled: true, name: fileName, format: format || undefined };
    }
    // Single choke point for every load path and every format: surface a
    // visible warning instead of failing silently. The status line is kept as
    // a secondary, non-blocking trace.
    setStatus(`Error: ${error.message}`);
    // Lead with the file name: a bare Error object serialises to just "Error"
    // in captured console text, which says nothing about what failed.
    console.error(`Failed to load structure "${fileName}":`, error);
    // An error may bring its own headline (`modalTitle` / `modalSummary`) for a
    // failure the generic "corrupt or unsupported" wording would misdescribe,
    // e.g. a valid INCAR whose MAGMOM does not fit the selected structure.
    showLoadErrorModal({
      fileName,
      message: error?.message,
      title: error?.modalTitle,
      summary: error?.modalSummary,
    });
    throw error;
  }
}


async function loadDefaultStructure() {
  setStatus('Loading default structure...');
  // No nextPaint() here: the example structure is quick, and waiting a frame
  // let the render loop draw (and compile shaders for) the still-empty scene
  // first — 0.5 s more start-up in the browser tests.
  setLoadStep('Loading the example structure…', { fraction: 0.7 });
  await loadStructure(defaultPOSCAR4, 'oP28-C3N4', true);
}

/**
 * @param {any} browserHostController
 * @param {{ structureFirst?: boolean, keep?: boolean }} [options] structureFirst (a first
 *   start-up in this browser, host/early.js): when the start-up only shows
 *   the example structure, draw it before the windows are downloaded and
 *   built (initFullAppChrome); a share link or a #load-… file still gets the
 *   windows first, as its loading may use them. keep (the full app, not the
 *   embed): restoreKept loads the structures kept in this browser
 *   (ui/KeepStructures.js).
 */
export async function initializeCore(browserHostController, { structureFirst = false, keep = false } = {}) {
  browserHostController.configure({
    loadStructure,
    selectStructure,
    applyFrameFast,
    commitPositions: commitHostPositions,
    recenterCamera,
    rotateCamera: (angle, axis) => { applyRotationFromUI(angle, axis); requestRender(); },
    // direction null keeps the current aim (and pan): set_view with only up or zoom.
    setViewDirection: (direction, /** @type {{up?: number[], zoom?: number}} */ { up, zoom } = {}) => {
      if (direction) setViewDirection(direction);
      // TrackballControls.update() re-aims the camera with camera.up, so an
      // explicit (already perpendicular) up only needs setting before it.
      if (up) { app.camera.up.set(...up); app.controls.update(); }
      if (zoom) { app.camera.zoom = zoom; app.camera.updateProjectionMatrix(); }
      requestRender();
    },
    setRenderPipeline: setActivePipelineFromController,
    getRenderPipeline: () => getActivePipeline()?.id ?? null,
    requestRender,
    captureSceneToPng,
    captureSceneToSvg,
  });
  await initApp();
  setupMobileMenu();
  await initUIPanels();
  /** @type {Promise<void>|null} */
  let chrome = null;
  // The windows: once, before a share link or file loads, or after the
  // example structure is drawn.
  const windowsReady = (afterStructure = false) => (chrome ||= (async () => {
    setLoadStep('Preparing the windows…', { fraction: afterStructure ? 0.85 : 0.75, compact: afterStructure });
    await initFullAppChrome();
  })());
  if (!structureFirst) await windowsReady();
  return {
    // The structures kept in this browser (Settings ▸ Storage ▸ Keep
    // structures after reload). behind: after a share link or file to open,
    // which stays the one shown. Resolves to how many came back; 0 when
    // keeping is off.
    restoreKept: async ({ behind = false } = {}) => {
      if (!keep) return 0;
      const { isKeepEnabled, restoreKeptStructures } = await import('../ui/KeepStructures.js');
      if (!isKeepEnabled()) {
        await restoreKeptStructures({ loadStructure });
        return 0;
      }
      await windowsReady();
      const restored = await restoreKeptStructures({ loadStructure, behind });
      if (restored && !behind) browserHostController.emitLoaded(getContainerForStructure(getActiveStructure()));
      return restored;
    },
    loadShared: async () => {
      await windowsReady();
      const result = await loadSharedStructure();
      if (result) browserHostController.emitLoaded(getContainerForStructure(getActiveStructure()));
      return result;
    },
    loadHash: async () => {
      await windowsReady();
      const result = await loadFromFilePath();
      if (result === true) browserHostController.emitLoaded(getContainerForStructure(getActiveStructure()));
      return result;
    },
    loadDefault: async () => {
      await loadDefaultStructure();
      if (structureFirst) await windowsReady(true);
      browserHostController.emitLoaded(getContainerForStructure(getActiveStructure()));
    },
  };
}

async function initApp() {
  await initializeMathBackend();
  setupScene();
  initGizmoDrag();

  // Click Atom
  setupSceneInteraction();




  setupCameraButtons();

 setupStructureInput({
   onLoadStructure: async (content, name) => {
     setStatus('Loading structure...');
     await loadStructure(content, name);
     setStatus('Structure loaded!');
   },
   setStatus,
 });


  setupControlsWiring();
  setupMeasurementToolbar();

  // Initialize atomSize from the UI slider so the initial view respects the
  // slider value. The sliders hold [0,1] positions with a quadratic mapping
  // into the value range (ui/ControlsWiring.js).
  (function initAtomSizeFromSlider(){
    const slider = document.getElementById('atomSize');
    const span = document.getElementById('atomSizeValue');
    if (slider) {
      const pos = parseFloat(slider.value);
      if (!isNaN(pos)) {
        general.atomSize = sizeSliderToValue(pos, ATOM_SIZE_RANGE);
        if (span) span.textContent = general.atomSize.toFixed(2);
      }
    }
  })();

  // Initialize bond width from slider
  (function initBondWidthFromSlider(){
    const slider = document.getElementById('bondWidth');
    const span = document.getElementById('bondWidthValue');
    if (slider) {
      const pos = parseFloat(slider.value);
      if (!isNaN(pos)) {
        general.bondRadius = sizeSliderToValue(pos, BOND_RADIUS_RANGE);
        if (span) span.textContent = general.bondRadius.toFixed(2);
      }
    }
  })();


  app.camera.position.set(20, 20, 20);
  app.controls.update();

  function handleVisibilityChange() {
  if (document.hidden) pauseRendering();
    else resumeRendering();
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('blur', pauseRendering);
  window.addEventListener('focus', resumeRendering);

  animation_update();
}

async function initializeMathBackend() {
  if (!general.useWasmMath) {
    resetMathBackend();
    return;
  }

  try {
    const { initMathWasmBackend, installMathWasmBackend } = await import('../math/backend-wasm.js');
    const backend = await initMathWasmBackend(new URL('../compiled/math_backend.wasm', import.meta.url));
    installMathWasmBackend(backend);
  } catch (error) {
    resetMathBackend();
    general.useWasmMath = false;
    console.warn('[math] Failed to initialize WASM backend, falling back to JavaScript backend', error);
  }
}
  // rAF-coalesced: a window drag-resize fires 'resize' many times per second,
  // and resizeRenderer() does real GPU work (renderer/pipeline/label/gizmo
  // setSize, a full polyhedra-group traversal). Calling all of that
  // synchronously on every raw event — outside the on-demand render loop's
  // own rAF tick — let the browser paint the just-cleared (WebGL clears its
  // drawing buffer on any canvas resize) but not-yet-redrawn canvas in
  // between, which showed up as the scene background flickering during any
  // resize. Coalescing into a single rAF callback per frame lands the resize
  // and the redraw it triggers in the same frame instead.
  let rendererResizePending = false;
  window.addEventListener('resize', () => {
    if (rendererResizePending) return;
    rendererResizePending = true;
    requestAnimationFrame(() => {
      rendererResizePending = false;
      resizeRenderer(app.orthographicFrustumSize);
    });
  });
  window.addEventListener('error', e => setStatus(`Error: ${e.message}`));
  window.addEventListener('unhandledrejection', e => setStatus(`Promise error: ${e.reason}`));

// The scene's look before the first structure (font scale, background,
// theme), and the full-app windows (initFullAppChrome) — separate so a plain
// start-up can draw its example structure in between (initializeCore).
async function initUIPanels() {
  initFontScale();
  createBackgroundControl();
  await setupThemeSystem();

  // Add viewport meta tag if not present for proper mobile scaling
  if (!document.querySelector('meta[name="viewport"]')) {
    const viewport = document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1.0, user-scalable=no';
    document.head.appendChild(viewport);
  }
}

async function initFullAppChrome() {
  // Full-app chrome — the panel system and every panel, plus the
  // backend/save/export/debug panels, phonopy loading, keyboard shortcuts and
  // the projection overlay. It is a lot of code the embed never shows, so it
  // lives in core/fullApp.js and is imported ONLY in full-app mode: widget mode
  // never downloads it. The full app loads it here, during boot, so it stays
  // offline-complete (nothing is fetched on demand later). Widget mode already
  // had no keyboard/projection, so nothing regresses there.
  if (!document.body.classList.contains('widget-mode')) {
    const fullApp = await import('./fullApp.js');
    fullAppHooks = fullApp.hooks;
    fullApp.initFullAppUI();
  }
}
