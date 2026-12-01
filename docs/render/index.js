// Public API barrel for the `render/` domain (three.js mesh + scene updates).
//
// Other domains should import render functionality from here, not from the
// individual module files, so the internal file layout can change without
// breaking consumers. Intra-render modules still import each other directly.
//
// This is a *curated* surface: only the symbols actually consumed by other
// domains are re-exported. Add to it when a new cross-domain function is needed.

import { captureSceneToPng, isPngCaptureInProgress, computeContentScreenBox } from './ImageExportModule.js';
import {
  captureSceneToSvg, estimateVectorPrimitiveCount, lastVectorExportInfo,
} from './SvgExportModule.js';
import {
  registerPipeline, listPipelines, getActivePipeline, setActivePipeline, ensureActivePipeline,
  isTracerPipelineActive,
} from './pipeline/index.js';

export { pauseRendering, resumeRendering, animation_update, requestRender, renderFrameNow, setRenderBenchmark, isRenderBenchmark, holdRendering, isRenderingHeld } from './AnimateModule.js';

export {
  rebuildAtoms, updateAtoms, updateSingleAtomDiameter, updateSingleAtomColor,
  updateAtomCutPlaneState, getUUIDFromGeometry, updateSingleAtomOpacity,
  updateSingleAtomCutPlaneImmunity,
  atomImageKey, getAtomImageStyle, setAtomImageStyle, clearAtomImageStyle,
  clearAtomImageStylesForAtom, getAtomImageColor, updateSingleAtomImageColor,
  deriveVisibleWrapped, refreshAtomWedgeTexture, setSpeciesColorBulk,
  refreshAtomColors,
} from './AtomsFracUpdateModule.js';

export {
  rebuildChargeBadges, updateChargeBadges, disposeChargeBadges, clearChargeTextureCache,
  formatCharge, parseChargeInput, applyFocusToChargeBadges,
} from './ChargeBadgeModule.js';

export {
  rebuildAtomLabels, updateAtomLabels, clearAtomLabelTextureCache, atomLabelTexts, refreshAtomLabelsIfStale,
  MAX_LABELLED_ATOMS,
} from './AtomLabelModule.js';

export {
  getBondCutoff, updateBonds, rebuildBonds, buildBondObjects, scheduleBondRebuild,
  updateSingleBondDiameter, applyBondRadius, disposeBondsMesh, updateSingleBondColor,
  updateSingleBondOpacity, bondKey, bondGroupKey, refreshBondColorsForAtoms,
} from './BondsFracUpdateModule.js';

export {
  rebuildOverlayAtoms, updateOverlayAtoms, disposeOverlayMeshes,
} from './CompAtomsFracUpdateModule.js';

export {
  updateOverlayBonds, rebuildOverlayBonds,
} from './CompBondsFracUpdateModule.js';

export { removeForces, updateForces, computeForceColor } from './ForceModule.js';

export {
  updateHydrogenBonds, clearHydrogenBonds, initHydrogenBondPairs,
  resetHydrogenBondLengths, getEligibleHydrogenBondPairs, hydrogenBondAcceptorOf,
  hydrogenBondColorFor, applyFocusToHydrogenBonds,
} from './HydrogenBondModule.js';

export { applyFrameFast, BOND_TOPOLOGY_STRIDE, lastFastFrameBail, isFrameDependentColorMode } from './FastFrameModule.js';

export {
  DEFAULT_FOCUS_REGION, POLYHEDRA_FOCUS_MODES, focusOpacityAt, focusDistanceTo, gradientStartRadius,
  combinedFocusOpacity, focusOpacityForPolyhedron, getFocusOpacityForPolyhedron, getFocusRegions,
  focusRegionsActive, getFocusOpacityForInstance, prepareFocusRegions, createFocusRegion, createFocusRegionAt,
  removeFocusRegion, clearFocusRegions, applyFocusRegions, applyFocusRegionEdit, persistFocusRegions,
  setFocusRegionCenterFractional,
  resetFocusRegionCenter, applyFocusToArrows, applyFocusToField,
} from './FocusRegionModule.js';
export { atomLodStats, imposterModeFor, ATOM_DETAIL_MODES } from './AtomLodModule.js';

export { updateGroundPlane } from './GroundPlaneModule.js';

export {
  runPeriodicWrapped, periodicWrapped, fracToCart, cartToFrac, updateLattice,
  recomputeLatticeDirs, latticeDirsNorm, latticeDirs, getCellCenterAndDist,
} from './LatticeModule.js';

export {
  showAsymmetricUnit, hideAsymmetricUnit, updateAsymmetricUnit,
  isAsymmetricUnitVisible, asymmetricUnitNeedsCellBox, latticesMatch,
  refreshAsuAppearance, setAsuAtomHighlight, isAsuAtomHighlightOn,
  asuAtomsInside, updateAsuAtomHighlight, refreshAsymmetricUnitIfStale, asymmetricUnitShift,
  isAsymmetricUnitStale, ASU_DROPPED_EVENT,
} from './AsymmetricUnitModule.js';

export { symmetryInputs, symmetryInputsChanged, SYMMETRY_STALE_EVENT } from './symmetryInputs.js';

export {
  showSymmetryElements, hideSymmetryElements, setSymmetryElementFamily, setSymmetryElementFamilies,
  symmetryElementFamilies,
  symmetryElementsModel, isSymmetryElementsVisible, highlightSymmetryElements,
  highlightedSymmetryElements, refreshSymmetryElementsAppearance, refreshSymmetryElementsIfStale,
  updateSymmetryElements, setSymmetrySymbolVisible, setSymmetrySymbolsVisible, hiddenSymmetrySymbols,
  drawnSymmetryElements, symmetryElementsDrawStats, symmetryElementsVectorParts,
  previewSymmetryView, previewedSymmetryElements,
  setSymmetryElementsChecked, checkedSymmetryElements, setSymmetryShowOnlyChecked,
  isSymmetryShowOnlyChecked, isSymmetryElementDrawn, drawnSymmetrySymbols, symmetryTintColor,
  isSymmetryElementsStale, SYMMETRY_ELEMENTS_EVENT, SYMMETRY_SYMBOLS_DRAWN_EVENT, SYMMETRY_ELEMENT_FAMILIES,
  setSymmetryView, symmetryView, symmetrySymbolSettings, busySymmetrySymbols, symmetryViewUp,
} from './SymmetryElementsModule.js';

export {
  updatePolyhedra, updatePolyhedraColors, setPolyhedronStyles, groupPolyhedraByCategory, holdPolyhedra, releasePolyhedra,
  resolvePolyhedronStyle, polyhedronShownStyle, notifyPolyhedraShownColors, POLYHEDRA_SHOWN_COLORS,
  polyhedraElementKeyOf, polyhedronGroupKey, setPolyEdgeWidth, notifyColorsChanged,
  polyhedronFaceColor, applyFocusToPolyhedra, effectivePolyhedraMode,
  polyhedraTable, polyhedraDrawnCount, polyhedraInScene, polyhedronInfo, polyhedraInfo, polyhedronIndexOfKey,
  polyhedronIndicesOfGroup, setPolyhedraGlow,
} from './PolyhedraModule.js';

export {
  polyhedraFastFrameStats, polyhedraPropertyValues, polyhedraTiltFrameInfo, polyhedraColorMapName,
  polyhedraPropertyColorActive, polyhedraColorRangeInfo,
  SUBLATTICE_PALETTES, SUBLATTICE_COLOR_MAPS, sublatticePaletteColours,
  polyhedraSublatticeInfo, polyhedraSublatticeActive, polyhedraSublatticePalette,
  restylePolyhedraSublattice, setPolyhedraSublatticeHover,
} from './PolyhedraFrameModule.js';

export {
  updateField, applyFieldPeriodicBounds, setActiveField, toggleFieldVisibility, clearField,
  deleteField, parseCHGCARFile, parseCubeFile, parseWavecarFile,
  revealFieldPanelForCurrentStructure, suggestIsoValue,
} from './Render3DFieldModule.js';

export { removeSpins, updateSpins, deleteSpins, computeSpinColor, autoSpinScale, SPIN_DRAW_THRESHOLD } from './SpinModule.js';
export { restyleArrowMaterials, refreshArrowCelOutlines } from './ArrowMaterial.js';

export {
  setupAxisControls, setupAxisLongPress, setAxisStepButtonsMode, setAxisStepDeg, applyRotationFromUI,
} from './cameraAngleControl.js';

export { setCelHullWidth, setCelHullPolyWidth, setCelOutlineColor } from './MaterialStyles.js';

export { captureSceneToPng, computeContentScreenBox, isPngCaptureInProgress };

export { captureSceneToSvg, estimateVectorPrimitiveCount, lastVectorExportInfo };

export { registerPipeline, listPipelines, getActivePipeline, setActivePipeline, ensureActivePipeline, isTracerPipelineActive };

export {
  startTurntablePreview, stopTurntablePreview, isTurntablePreviewActive, recordTurntable,
  startFreeRecording, tracerSamplesPerFrame, viewRegionPixels, showroomFrameSize, showroomRenderSize, turnCenterOnScreen,
  IMAGE_EXPORT_BLOCKED_REASON,
} from './ShowroomModule.js';
export { probeVideoFormat, recordFrames, createVideoSink } from './VideoEncoderModule.js';
export {
  TURN_SECONDS_MIN, TURN_SECONDS_MAX, TURN_SECONDS_DEFAULT, FRAME_RATES, DEFAULT_FPS, RESOLUTIONS,
  DEFAULT_RESOLUTION, QUALITIES, DEFAULT_QUALITY, DETAILS, DEFAULT_DETAIL, clampTurnSeconds, cleanFps, degreesPerSecond,
  turnFrameCount, pickBitrate, formatElapsed, videoFileName, recordingLimitSeconds, estimateBytes,
  MAX_RECORDING_BYTES,
} from './videoPlan.js';
