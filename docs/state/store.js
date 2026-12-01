import {StructureShip} from '../model/index.js'

export const bondLengths = {}

// Per-element coordination-number data for the Coordination Number
// histogram (docs/ui/AnalysisPanels/CoordinationHistogram.js): element ->
// [{ cn, atomIndex }, ...], one entry per atom of that element. Populated
// alongside bondLengths in docs/render/BondsFracUpdateModule.js.
export const coordinationNumbers = {}

export const periodic ={
  wrapped:null,
  hash:null
}

export const usedIDs = new Set();

export const fileBrowser = {
  fileData:[],
  selectedRow:null,
  selectedRowIndex:0,
  selectedStructure:null,
  // Shared engine behind both the classic Comparison panel (ui/ComparisonPanel.js,
  // general.compareModeOn, exactly one entry) and the Multi-Structure Overlay
  // panel (ui/OverlayPanel.js, general.overlayModeOn, any number of entries) —
  // the two modes are mutually exclusive (see syncOverlayFromCheckboxes in
  // ui/FileBrowswerPanel.js), so there is only ever one active consumer of this
  // array at a time. Each entry: { key (stable string id, also used as the
  // render mesh registry key in groups.overlayMeshes), row (the <tr> element,
  // the source of truth — rowIndex is re-derived from it), structure, opacity
  // (0-1, independent per overlay), showBonds (bool) }.
  overlayEntries:[],
  stepInput:null,
}

export const structureShip = new StructureShip();

export const highlightHover ={
   hoveredAtom:null,
   currentlyHighlightedAtom:null,
   currentlyHighlightedRow:null,
   currentlyHighlightedRows:[],
   currentlyHighlightedBond:null,
   currentlyHighlightedPolyhedron:null,
   // Instance ids currently glowing (recorded by SelectAndHighlightModule) so the
   // ray/path tracers can draw them as a post-present overlay and clear them
   // without a full mesh rebuild (which would restart the accumulation).
   currentlyHighlightedAtomInstances:[],
   currentlyHighlightedBondInstances:[],
   // Polyhedra table rows (render/PolyhedraMesh.js) glowing for the selection
   // bar's Polyhedra view (SelectAndHighlightModule setSelectionView); the
   // ghost overlays read them. Emptied when the polyhedra are rebuilt.
   currentlyHighlightedPolyIndices:[]
};

export const atomSelection = {
  selectedAtoms: [],
  subscribers: new Set(),
};

export const measurements ={
  measureLines: [],           // Array to store multiple measurement lines
  measureLabels: [],          // Array to store multiple measurement labels
  selectedAtoms: []
};


export const app = {
  clock:null,
  angularVelocity:null,
  renderer: null,
  pipeline: null, // active rendering pipeline instance (render/pipeline/index.js)
  scene: null,
  camera: null,
  controls: null,
  cameraPan: { x: 0, y: 0 },
  labelRenderer:null,
  gizmoScene:null,
  gizmoRenderer:null,
  gizmoCamera:null,
  useOrthographicCamera:true,
  defaultZoomScale:0.75,
  orthographicFrustumSize:null,
  // Default (true): one shared camera view across every loaded structure —
  // switching structures re-centers but keeps rotation/zoom, good for
  // comparing them. Off: each file-browser row remembers its own camera (not
  // per trajectory step within a row) — see FileBrowswerPanel.js's
  // updateStructureFromRowAndStep and the lock button in setupCameraButtons.
  cameraLocked:true,
  keyLight:null,
  // When true, an offscreen capture (PNG export, render/ImageExportModule.js)
  // owns the renderer: the AnimateModule loop skips its pipeline/gizmo/label
  // passes so the export is the SOLE render driver. Without this the animate
  // loop's interactive tracer frames fight the export's paced renders and reset
  // the accumulation (the "4/8/4" progress oscillation). Set around the whole
  // capture and cleared in captureSceneToPng's finally.
  offscreenRenderHold:false,
};

export const groups = {
  polyhedraGroup:null,
  latticeGroup:null,
  atomsMesh: null,
  ghostAtomsMesh: null, // render/GhostAtomsModule.js — hidden-atom ghosts, hide mode only
  bondsMesh: null,
  // Structure Overlay module: one { atomsMesh, bondsMesh } per fileBrowser.overlayEntries
  // entry, keyed by that entry's `key`. See render/CompAtomsFracUpdateModule.js /
  // CompBondsFracUpdateModule.js (build/update/dispose) and MaterialStyles.js
  // (cel-hull outline width) for the other places that iterate this map.
  overlayMeshes: new Map(),
  forcesShaftMesh: null,
  forcesTipMesh: null,
  spinShaftMesh: null,
  spinTipMesh: null,
  // Comparison spin set (structure.spins2, experimental), drawn by
  // render/SpinModule.js alongside the primary spins.
  spin2ShaftMesh: null,
  spin2TipMesh: null,
  // Phonon-mode displacement arrows (render/PhononArrowModule.js), owned by
  // phonon/phononSession.js and rebuilt per animation tick.
  phononShaftMesh: null,
  phononTipMesh: null,
  fieldGroup: null,
  fieldMeshPos: null,
  fieldMeshNeg: null,
  activeField: null,
  isosurfaceGroup: null,
  groundMesh: null, // persistent raster ground-plane disc (render/GroundPlaneModule.js); a scene fixture drawn by every raster/preview frame, visually matched to the tracers' analytic disc
  // Dashed D-H...A hydrogen-bond lines (render/HydrogenBondModule.js). A single
  // THREE.Group of short cylinder dashes, rebuilt from the current structure on
  // every updateVisualization when any eligible pair is enabled.
  hydrogenBondsGroup: null,
  // Real-space asymmetric unit ("irreducible wedge") of the detected space
  // group (render/AsymmetricUnitModule.js). A THREE.Group holding the wedge
  // hull, its outline, and — only when the displayed cell is not the
  // conventional one — the conventional cell box the wedge is defined in.
  asuGroup: null,
  // Halo shells marking the atoms that fall inside the wedge. Its own mesh
  // rather than a child of asuGroup: the wedge is static while this tracks
  // atoms that move (MD playback), so it is refreshed in place — rewriting
  // instance matrices and `count` — instead of being rebuilt with the group.
  asuHaloMesh: null,
  // Symmetry elements of the detected space group in the cell - planes, axes,
  // inversion points (render/SymmetryElementsModule.js). One child group per
  // element, so a highlight can restyle one without a rebuild.
  symmetryElementsGroup: null,
};


// Defaults for everything the Visual window's Rendering section controls —
// the single source for both `general`'s initial values (spread below) and
// the "Reset rendering" button (ui/ColorPanel.js resetRenderingSettings).
export const RENDERING_DEFAULTS = {
  renderStyle: 'metallic', // 'metallic' | 'matte' | 'cel' — atom/bond material style
  // Atom level of detail (render/AtomLodModule.js): 'spheres' = tessellated
  // instanced spheres; 'imposters' = one ray-cast quad per atom (pixel-exact
  // at every zoom, a fraction of the vertex work), with atoms that are large
  // on screen drawn as real spheres by a small near mesh; 'auto' = imposters
  // from atomDetailImposterMin instances up.
  atomDetail: 'auto', // 'auto' | 'spheres' | 'imposters'
  renderPipeline: 'depthpeel', // active rendering pipeline id; depthpeel self-optimizes to a plain forward pass when the scene has no transparency (DepthPeelPass fast path)
  showAllRenderPipelines: false, // HIDDEN (config-only, no GUI): list superseded/debug pipelines in the rendering dropdown
  depthPeelLayers: 15, // peel passes for the 'depthpeel' pipeline (1-50; more = deeper transparency, slower)
  depthPeelMotionLayers: 4, // 'depthpeel': peel passes while the camera moves (1-15); the full count returns when it rests
  rtResolutionScale: 0.95, // raytrace/pathtrace pipelines: internal resolution as a fraction of the canvas
  rtTiledRender: true, // raytrace/pathtrace: render each sample in scissored tiles (one/frame) to keep the shared GPU responsive; untiled half-res while the camera moves
  rtReflectivity: 0.15, // raytrace/pathtrace pipelines: extra mirror reflectivity on opaque surfaces (0-1)
  rtRasterPreview: true, // raytrace/pathtrace: while interacting, show cheap depth-peeled preview frames; resume tracing after rest
  rtBackgroundMatch: true, // both tracers: pin the traced backdrop to the exact picked background color (inverse tone-map on primary misses); off = classic look, backdrop tone-mapped with the scene
  rtToneMapLegacy: false, // both tracers: legacy Reinhard tone mapping (the original muted tracer look) instead of exposure x ACES (raster parity)
  rtPreviewRestDelay: 0.5, // HIDDEN (config-only, no GUI): raytrace/pathtrace seconds of no interaction before the tracer resumes (raster-preview rest delay)
  ptDenoise: true, // 'pathtrace' pipeline: edge-aware denoiser on the screen output
  ptLightSoftness: 0.3, // both tracers: light softness (0 = hard shadows, 1 = very soft; PT area-light radius / RT shadow-ray cone)
  rtDofAperture: 0, // both tracers: depth-of-field lens radius SQUARED in world units (0 = off; the slider is linear in the radius)
  rtDofFocus: 1, // both tracers: focal-plane distance as a factor of the camera->target distance
  rtDofDepth: 0, // HIDDEN (config-only, no GUI): both tracers: half-depth (Å) of a slab around the focal plane that stays sharp (0 = thin lens)
  // Ground plane (all pipelines): the tracers draw an analytic disc; the raster
  // pipelines + preview frames draw a visually-matched raster disc mesh via
  // render/GroundPlaneModule.js. Keys keep their rt* names for persistence
  // compatibility (they predate the raster mesh); rtGroundReflect is tracer-only.
  rtGroundPlane: false, // all pipelines: ground plane on/off (raster disc + tracer shadow catcher)
  rtGroundPattern: 'solid', // 'solid' | 'checker' | 'grid'
  rtGroundColor1: null, // hex or null = follow the background color
  rtGroundColor2: null, // hex or null = auto (darkened color1)
  rtGroundScale: 2, // pattern tile size in world units (Å)
  rtGroundOffset: 0.75, // distance from the structure bottom to the plane (all pipelines)
  rtGroundSize: 2.5, // ground disc radius in multiples of the structure radius (all pipelines)
  rtGroundReflect: 0, // ground mirror fraction (0 = matte ... 1 = mirror floor); TRACER-ONLY
  rtGroundDirection: 'down', // which side the ground lies on: 'down' (−y), 'view-below', 'view-behind', '±x/±y/±z', '±a/±b/±c' (render/groundDirection.js)
  rtLightIntensity: 1.2, // both tracers: key-light intensity multiplier
  rtAmbient: 0.3, // both tracers: ambient/fill light strength (RT ambient term / PT sky bounce)
  rtSaturation: 1, // both tracers: post-tone-map saturation grade (output pass; 1 = neutral)
  celOutlineMode: 'screen', // cel outlines: 'screen' (post-process) | 'hull' (inverted-hull geometry)
  celOutlineWidth: 0.0125, // screen-space outline width in world units (0 = off); slider 0.5
  celHullWidth: 0.025, // hull outline width in world units, atoms/bonds (0 = off)
  celHullPolyWidth: 0.025, // hull outline width in world units, polyhedra
  celOutlineArrows: true, // screen-space cel outlines also on force/spin/phonon arrows (3D hull: never)
  // Cel outline color, shared by both outline modes. 'auto' picks black or
  // white for maximum contrast against the scene background; 'black'/'white'
  // are fixed; 'custom' uses celOutlineColor.
  celOutlineColorMode: 'auto', // 'auto' | 'black' | 'white' | 'custom'
  celOutlineColor: '#000000', // custom outline color (used when mode === 'custom')
};

export const general = {
  ...RENDERING_DEFAULTS,
  polyEdgeWidth: 1, // polyhedra edge line thickness in pixels (fat lines; 1 = classic hairline)
  // Multiplier on mouse/touch rotate + pan sensitivity (Visual ▸ Camera slider).
  // 1 = the tuned default; <1 slower, >1 faster. Persisted via the panelPref of
  // the same name; applied to controls.rotateSpeed and the GestureArbiter pan.
  cameraSpeedFactor: 1,
  ForceMin:1e-4,
  ForceMax:2.5,
  BondMin:1.1,
  BondMax:4.5,
  autoRandomEnabled: false,
  // moyo's symmetry tolerance (symprec) in Å — the Symmetry panel's Tolerance
  // box starts here and writes back, so the value survives panel rebuilds and
  // structure switches, and every internal analysis uses the same number the
  // user sees (ui/SymmetryEditModule.js's defaultSymprec()).
  symmetryTolerance: 0.01,
  powerMode: true,
  currentLatticeColor:null,
  // Asymmetric-unit wedge colour. Mirrored from --asu-color by
  // ui/ThemeManager.js the same way currentLatticeColor mirrors
  // --lattice-color, so a palette can retint the wedge.
  asuColor:null,
  // Set once the user picks a wedge colour by hand, which stops a later theme
  // change from mirroring --asu-color over their choice. The picker's Reset
  // clears it, and the next theme read takes over again.
  asuColorUserSet:false,
  // Wedge face opacity (Symmetry panel slider). The outline stays opaque —
  // dropping this to 0 leaves a readable wireframe rather than nothing.
  asuOpacity:0.22,
  // Symmetry-element plane fill opacity (Symmetry panel slider); outlines,
  // axes and points stay opaque.
  symmetryPlaneOpacity:0.16,
  // Symmetry-element colours by family, mirrored from the --symel-* tokens
  // by ui/ThemeManager.js like asuColor ({mirror, glide, axis, inversion}).
  symmetryElementColors:null,
  defaultBackgroundColor:null,
  useDefaultColors:true,
  // "Element Materials Map" (Visual → Colors): per-species tracer-material
  // presets. 'crysviz' = defaults/material_defaults.js crysvizMaterialMap,
  // 'standard' = no presets (plain standard material everywhere). Resolved by
  // Structure.getDefaultElementMaterial below manual atomMaterials edits.
  elementMaterialsMap:'standard',
  // Sparse per-element overrides from the Custom User Settings panel (loaded
  // JSON or picked interactively) - element -> 0xRRGGBB / element -> radius
  // in Å. Only elements the user has actually touched are present; anything
  // else falls back to the built-in scheme (see
  // defaults/color_texture_defaults.js's getElementDefaultColor and
  // defaults/radii_defaults.js's getElementRadius).
  customColorMap:{},
  customAtomicRadii:{},
  // Bookkeeping-only sparse record of which bond pairs the user has
  // explicitly overridden via the Custom User Settings panel (for JSON
  // export/persistence) - the actual live values also live in bondLengths
  // below, which is what the render pipeline consults.
  customBondLengths:{},
  bondLengths:{},
  defaultBondLengths:{},
  bondVisibility:{},
  // Hydrogen bonds (render/HydrogenBondModule.js). Per eligible "H-X" pair
  // (X electronegative: N/O/F/Cl/S/Br/I) an H...A distance range and an on/off
  // flag, surfaced as a second slider in the Bonds tab next to the covalent
  // one. hydrogenBondMinAngle is a shared D-H...A angle floor (degrees).
  hydrogenBondLengths:{},
  defaultHydrogenBondLengths:{},
  hydrogenBondVisibility:{},
  hydrogenBondMinAngle:120,
  // Global default dashed-line colour; per-pair overrides live in
  // hydrogenBondColors (pair -> hex), picked via the small dot in the Bonds tab.
  hydrogenBondColor:'#33d6d6',
  hydrogenBondColors:{},
  // Per-element atom visibility (Atoms tab header checkbox): element -> bool;
  // undefined/true = shown. Hidden elements are zero-scaled (also unpickable).
  atomVisibility:{},
  // Per-element spin-arrow visibility (Spins panel toggles): element -> bool.
  // Was written by SpinPanel without ever being initialized (latent crash).
  speciesVisibility:{},
  // Per-pair bond cut-plane immunity (Bonds tab header toggle): "El1-El2" ->
  // bool; true = the pair's bonds are never culled by cut planes.
  bondCutImmunity:{},
  // Incremented on every buildBondObjects() run; expanded per-bond row lists in the
  // Bonds tab compare against it to know their cached rows are stale.
  bondsBuildCounter:0,
  // Same for polyhedra: incremented whenever the displayed polyhedra group is
  // replaced (async rebuild swap or clear), used by the Poly tab's lazy lists.
  polyhedraBuildCounter:0,
  bondRadius:0.08,
  forceScale: 1.0,
  forceRadius: 0.08,
  spinScale: 1.0,
  spinRadius: 0.08,
  // Spin arrowhead (cone) length in the same base units as the shaft; scales
  // with spinRadius like the shaft does. Default 0.4 = half the legacy 0.8.
  spinTipLength: 0.4,
  // Spin colormap range (Spins panel min/max inputs; read with ||-defaults).
  spinMin: 0,
  spinMax: 2,
  // Spins panel Color Map dropdown selection, mirroring forceColorMap below
  // (persisted so a panel rebuild — file change, collapse/reopen — restores
  // the user's last choice instead of resetting to "None").
  spinColorMap: 'none',
  // Spin arrow LENGTH normalization (Spins panel "log length" toggle),
  // independent of spinColorScale — same one-directional lock as
  // forceLengthLogScale above (render/SpinModule.js's normalizeMag()).
  spinLengthLogScale: false,
  // Comparison spin set (structure.spins2; Spins panel "Comparison Spins",
  // experimental). Length controls are shared with the primary set above;
  // these are the per-set colour and diameter settings.
  spin2Visible: true,
  // "Highlight" toggles (Comparison Spins section): make every arrow of the
  // primary / comparison set glow, to tell the two sets apart.
  spinHighlightAll: false,
  spin2HighlightAll: false,
  spin2Radius: 0.08,
  spin2ColorMap: 'none',
  spin2Min: 0,
  spin2Max: 2,
  spin2ColorScale: 'linear',
  // Force colormap range (Forces panel min/max inputs; read with ||-defaults).
  forceMin: 0,
  forceMax: 2,
  // Force colormap normalization: 'linear' | 'log' (Forces panel Log Scale toggle).
  forceColorScale: 'linear',
  // Custom legend text for the Forces color bar (ForcePanel.js), falls back
  // to "Force (eV/Å)" when unset.
  forceLegendText: null,
  // Where the user dragged that color bar's legend text (ColorBarWidget.js
  // legendOffset, CSS px), carried across rebuilds; null = default place.
  forceLegendOffset: null,
  // Spin colormap normalization: 'linear' | 'log' (Spins panel Log Scale
  // toggle), same role as forceColorScale above but for SpinModule.js.
  spinColorScale: 'linear',
  // Custom legend text for the Spins color bar (SpinPanel.js), falls back
  // to "Spin (μB)" when unset.
  spinLegendText: null,
  // Where the user dragged that color bar's legend text (ColorBarWidget.js
  // legendOffset, CSS px), carried across rebuilds; null = default place.
  spinLegendOffset: null,
  // Spin reference frame (Spins panel "Spin Reference Frame" dropdown): how
  // each spin's raw moments map to global Cartesian — 'file' (re-project from
  // the SAXIS the file was written with), 'cartesian', 'crystal', or 'custom'.
  // utils/spinFrame.js applies it. 'file' is the default so a loaded file
  // renders physically correct without touching the panel.
  spinFrameMode: 'file',
  // User-entered SAXIS for the 'custom' frame mode above (VASP convention).
  spinCustomSaxis: [0, 0, 1],
  // Decorative global rotation of every spin arrow, in DEGREES [pitch,yaw,roll]
  // (Spins panel rotation gizmo: turntable ball drives pitch/yaw, Roll slider
  // the roll). Fed to utils/spinFrame.js's eulerToMatrix path. Purely visual —
  // the absolute spin direction is arbitrary for collinear / no-spin-orbit
  // data, so this lets the user orient every arrow for a clearer picture
  // without changing the underlying values.
  spinVisualRot: [0, 0, 0],
  // Atoms "Force" mode colormap normalization: 'linear' | 'log' (ColorPanel.js
  // Log Scale toggle for the atom color bar).
  atomColorScale: 'linear',
  // Custom legend text for the Atoms color bar (ColorPanel.js), falls back
  // to "Atom Force (eV/Å)" when unset.
  atomLegendText: null,
  // Where the user dragged that color bar's legend text (ColorBarWidget.js
  // legendOffset, CSS px), carried across rebuilds; null = default place.
  atomLegendOffset: null,
  // Bonds "Length" mode colormap normalization: 'linear' | 'log' (ColorPanel.js
  // Log Scale toggle for the bond color bar).
  bondColorScale: 'linear',
  // Custom legend text for the Bonds color bar (ColorPanel.js), falls back
  // to "Bond Length (Å)" when unset.
  bondLegendText: null,
  // Where the user dragged that color bar's legend text (ColorBarWidget.js
  // legendOffset, CSS px), carried across rebuilds; null = default place.
  bondLegendOffset: null,
  // Force arrow LENGTH normalization (Forces panel "log length" toggle),
  // independent of forceColorScale above — but turning it on also forces
  // forceColorScale to 'log' and locks that toggle, since a log-length arrow
  // next to a linear color scale would disagree about what a given force
  // magnitude looks like. See render/ForceModule.js's normalizeMag().
  forceLengthLogScale: false,
  // Forces panel Color Map dropdown selection (persisted so trajectory/MD
  // playback and structure switches redraw with the user's last choice —
  // there is no "None" option, forces always render through a colormap).
  forceColorMap: 'heatmap',
  // Force/Spin color bar layout (ui/ColorBarWidget.js, ui/ColorBarDrag.js):
  // orientation and floating position live only inside that widget's own
  // closures, so a panel rebuild (file change, collapse/reopen, colormap
  // switch) throws them away unless captured here first. Captured in
  // ForcePanel.js/SpinPanel.js right before the live instance is torn down,
  // restored when the next instance is built. *FloatPos holds an anchor
  // ({edgeX, offsetX, edgeY, offsetY} — offsets from #view's edges, from
  // ColorBarDrag.js's getAnchor()/floatAtAnchor()), not raw left/top: #view
  // can shift during a file reload's own transient layout changes between
  // capture and restore, and a raw pixel target wouldn't track that.
  forceColorBarOrientation: 'horizontal',
  forceColorBarFloating: false,
  forceColorBarFloatPos: null,
  forceColorBarLocked: false,
  spinColorBarOrientation: 'horizontal',
  spinColorBarFloating: false,
  spinColorBarFloatPos: null,
  spinColorBarLocked: false,
  // Same trio for the Atoms ("Force" mode) and Bonds ("Length" mode) color
  // bars in ColorPanel.js, which now share the same ColorBarWidget.js as
  // Forces/Spins. ForceMin/ForceMax and BondMin/BondMax (above) already hold
  // the atom/bond range state; these three just cover layout/position.
  atomColorBarOrientation: 'horizontal',
  atomColorBarFloating: false,
  atomColorBarFloatPos: null,
  atomColorBarLocked: false,
  bondColorBarOrientation: 'horizontal',
  bondColorBarFloating: false,
  bondColorBarFloatPos: null,
  bondColorBarLocked: false,
  // Same trio for the Planes panel's colorbar (PlanesPanel.js).
  planeColorBarOrientation: 'horizontal',
  planeColorBarFloating: false,
  planeColorBarFloatPos: null,
  planeColorBarLocked: false,
  // Side the legend/tick labels render on, independent of orientation: the
  // "far" edge (below the bar in horizontal, right of it in vertical — the
  // original/default) or the "near" edge (above/left). Shared by all four
  // color bars via the layout menu's Flip Side item.
  forceColorBarFlipSide: false,
  spinColorBarFlipSide: false,
  atomColorBarFlipSide: false,
  bondColorBarFlipSide: false,
  planeColorBarFlipSide: false,
  // Length (px) a floating color bar's drag handle resizes to — shared by
  // all four bars (resizing any one resizes them all, ColorBarWidget.js's
  // setSize broadcasting via ColorBarRegistry.js), rather than a separate
  // size per bar. null uses the widget's own default.
  colorBarSize: null,
  atomSize:1.0,
  // Atom LOD tuning (render/AtomLodModule.js; no GUI): instance count from
  // which 'auto' switches to imposters; projected radius (CSS px) from which an
  // imposter-mode atom in view is drawn as a real sphere; and the most such
  // near spheres kept (past it everything stays an imposter).
  atomDetailImposterMin: 20000,
  atomDetailNearPx: 28,
  atomDetailNearMax: 4096,
  mainOpacity:1.0,
  showAtoms:true,
  showBonds:true,
  showLattice:true,
  showPolyhedra:false,
  // Formal-charge badges next to atoms that carry an oxidation state (from
  // _atom_type_oxidation_number, or the suffix on _atom_site_type_symbol).
  // Off by default: most structures have no charge data, and on those that do
  // a badge per atom is a lot of extra ink to opt into rather than inherit.
  showCharges:false,
  // Atom labels ("Fe1", "O3") on the atoms of the main view and in the
  // inspectors (render/AtomLabelModule.js); the label button next to ✎ in the
  // Structure window. Off by default.
  showAtomLabels:false,
  // Their size, a multiplier on the default (Settings ▸ Atom labels ▸ Names).
  atomLabelScale:1.0,
  // The charge badges' size (Settings ▸ Atom labels ▸ Charges), a multiplier.
  chargeLabelScale:1.0,
  // Standard uncertainties read from a CIF ("CIF errors", model/cifErrors.js),
  // written after measured lengths and angles: 2.3456(12) Å. They are only
  // read when the user says so at load; this switch (Features window) hides
  // or shows them afterwards.
  showCifErrors:true,
  showAxes:true,
  // Shaft radius of the a/b/c axes-gizmo arrows, in gizmo-scene units
  // (WindowAndSceneControls.initAxesGizmo; arrow length is 1).
  axesLineWidth:0.015,
  // Position of the draggable gizmo+legend overlay (GizmoDrag.js), captured
  // as an edge anchor relative to #view — same scheme as the color bars'
  // *ColorBarFloatPos fields — or null to use the CSS default (bottom-left).
  gizmoPos: null,
  // Startup gizmos are interaction-opaque by default; an explicit preference
  // assignment/restoration, when present, still overwrites this default.
  gizmoLocked: true,
  // When true, the a/b/c letters render as billboarded sprites at each
  // arrow's tip inside the gizmo's own 3D scene instead of in the separate
  // #axesLegend box (WindowAndSceneControls.initAxesGizmo).
  gizmoLabelsOnArrows: false,
  // Multiplier on the on-arrow a/b/c label sprite size (WindowAndSceneControls
  // gizmoLabelScale). 1 = the app default; widget mode bumps it so the letters
  // stay legible on the small embed compass without enlarging the arrows.
  gizmoLabelSizeFactor: 1,
  // Side length in px of the #axesGizmo box (ui/GizmoDrag.js's resize
  // handle), or null to use the CSS default (--gizmo-size, theme.css).
  gizmoSize: null,
  compositionLegendLocked: false,
  // Position and diameter of the draggable background picker dot. These are
  // viewport-local UI preferences, like gizmoPos/gizmoSize, not share state.
  backgroundDotPos: null,
  backgroundDotSize: null,
  // As with gizmoLocked, this default applies only when no explicit user
  // preference assignment/restoration overrides it.
  backgroundDotLocked: true,
  // Cylinder radius of the unit-cell outline edges, in world units (Å)
  // (LatticeModule.createLatticeLines).
  latticeLineWidth:0.015,
  // Measurement value-label size multiplier (render/MeasurementModule.js).
  // 1.0 is the default on-screen size; the Settings slider drives it.
  measureLabelScale: 1.0,
  // Measurement atom-marker appearance (render/MeasurementModule.js, wired by
  // ui/MeasurementSettingsPanel.js): 'shell' = translucent sphere hugging the
  // atom, 'ring' = three orthogonal rings around it, 'none' = no marker.
  measureMarkerStyle: 'shell',
  // One accent per measurement type, driving its line, atom markers, angle
  // arc and label outline. Defaults keep each type's existing signature
  // colour (distance blue, angle orange).
  measureDistanceColor: '#0066ff',
  measureAngleColor: '#ff6600',
  // 'dashed' (default) or 'solid' connecting line.
  measureLineStyle: 'dashed',
  // 0..1 opacity for the atom highlight (shell/rings) and for the line.
  measureMarkerOpacity: 0.32,
  measureLineOpacity: 1.0,
  showComparisonInfo:false,
  showPeriodic:true,
  // Atoms tab: edit all periodic-image copies of an atom together. When false
  // the list shows one row per on-screen copy and edits apply per copy
  // (structure.atomImageStyles). Wyckoff mode is unaffected.
  linkPeriodicCopies:true,
  // Tolerance (fractional coords) for treating an atom as sitting on a cell
  // face/edge/corner when generating periodic image copies. Real (e.g. relaxed
  // / DFT-output) structures carry small numerical offsets from 0/1, so this
  // must be much looser than machine eps or boundary atoms get missed.
  periodicFaceTol:1e-3,
  // Fractional-coordinate display bounds (VESTA-style "boundary"). When
  // showPeriodic is on, every periodic image of every atom whose wrapped
  // fractional coordinate lands inside [min,max] on each axis is drawn. The
  // default [0,1] per axis reproduces the classic face-mirror behaviour
  // (corner/edge/face atoms duplicated onto all their images); widening e.g.
  // xmax to 1.2 reveals atoms up to 0.2 of a cell past the boundary. Applied
  // in render/LatticeModule.js periodicWrapped (JS + WASM parity).
  // Everything else drawn per image follows the same region: one force/spin
  // arrow per drawn atom (render/ForceModule.js, render/SpinModule.js) and the
  // volumetric field, which is repeated into every cell the region reaches and
  // clipped to it (model/Isosurface.js setPeriodicBounds; the tracers march the
  // same box, render/pipeline/raytrace/fieldChunk.js).
  periodicBounds:{ xmin:0, xmax:1, ymin:0, ymax:1, zmin:0, zmax:1 },
  showPBCBonds:false, // Periodic image atoms + bonds across cell (off by default)
  completePolyhedra:false, // Show the out-of-cell atoms needed to complete the polyhedra
  // Complete Rings & Fragments: draw whole every finite bonded fragment (dimer,
  // molecule, molecular ion) that a cell face cuts, and in chains/layers/
  // frameworks every ring of up to fragmentMaxRing atoms through a bond leaving
  // the cell. Built into the
  // periodic image set (render/LatticeModule.js periodicWrapped; JS twin in
  // render/FragmentCompletion.js, WASM in periodic_wasm_src/src/fragments.rs).
  completeFragments:false,
  fragmentIgnoreMetalBonds:true, // bonds to metals do not hold a fragment together
  fragmentMaxRing:6, // largest ring completed in extended networks (0 = none)
  useWasmMath:true, // Use compiled WASM for selected math kernels (false = pure JS fallback)
  useWasmPeriodic:true, // Use compiled WASM for periodicWrapped (false = pure JS fallback)
  useWasmPolyhedra:true, // Use compiled WASM for computePolyhedra (false = pure JS fallback)
  useWasmBonds:true, // Use compiled WASM (cell list) for neighbour-bond pair finding (false = JS O(n²))
  serialPolyhedraAlgorithm:false, // true = single-threaded WASM; false = parallel over Web Workers
  // Polyhedra search (Features ▸ Show Polyhedra ▸ Fast | Auto | Advanced). 'advanced': radical-Voronoi
  // coordination, bridged-cation test and cage search (~0.24 ms per centre).
  // 'fast': the hull of each centre's bonded ligands
  // them — linear in the atom count, no cages; meant for large MD cells.
  // 'auto': fast when the structure has at least polyhedraFastMin atoms.
  // "Atoms" is structure.atoms.length — the cell's own atoms, not periodic
  // images or completing atoms: it is fixed per structure (the mode does not
  // flip while images are toggled) and is the number the Files window shows.
  // Both persist in this browser (savePolyhedraSearchPrefs below); they are
  // not part of share links or .crysviz sessions.
  polyhedraMode:'auto', // 'auto' | 'fast' | 'advanced'
  polyhedraFastMin:2000,
  // Polyhedra ▸ Bond breaking tolerance (render/BondBreakTolerance.js): during MD /
  // trajectory playback a bond — and the polyhedron corner with it — that
  // exists keeps existing until its length exceeds cutoff × (1 + this), and
  // one that does not exist forms within the plain cutoff, so thermal
  // vibration about a cutoff does not make it flicker. A fraction, 0–0.3;
  // 0 = strict. Persists in this browser (saveBondBreakPrefs below), not in
  // share links or sessions.
  bondBreakTolerance:0.10,
  // Polyhedra window ▸ Colour by (render/PolyhedraFrameModule.js): 'style'
  // (the category colours) or a model/polyhedraProperties.js id — 'bld',
  // 'angleVariance', 'quadraticElongation', 'volume', 'tiltA', 'tiltB',
  // 'tiltC', 'rotation' — recomputed after every rebuild and MD frame.
  // Tilt axes: 'auto' (per type, the mean orientation of its polyhedra in the
  // frame), 'cell' (the cell axes) or 'matrix' (polyhedraTiltMatrix: the
  // pseudo-cubic axes as rows in terms of a, b, c). polyhedraColorMap 'auto'
  // picks a diverging map for the signed tilts, a sequential one otherwise.
  // Range null = fit to the data on the next colouring (over the frames of a
  // trajectory, then kept, so MD frames stay comparable). GreyOthers: the
  // polyhedra the property does not apply to are drawn grey (else in their
  // style colour). Edges of the coloured polyhedra: 'grey' | 'property' (the
  // face's colour) | 'style'. Colour by, axes, matrix, map, grey and edges
  // persist in this browser (savePolyhedraColorPrefs below); share links and
  // sessions keep Colour by ▸ Sublattice only (capturePolyhedraColourState,
  // with its palette, rest, edges and pick). 'sublattice' is categorical, not a property: face-
  // sharing polyhedra in different colours (model/polyhedraSublattice.js),
  // from the palette polyhedraSublatticePalette. 'custom' is the palette a
  // legend swatch was changed in: polyhedraSublatticeCustom, copied from the
  // palette polyhedraSublatticeCustomFrom (Reset goes back to its colour).
  // Pick: the colours (indices) shown as they are; the other sublattices
  // drawn light ('tinted' towards white or 'grey') at their own face and line
  // opacity, on top of focus regions. PickKeys: single polyhedra picked from
  // the selection (From selection), also kept as they are. The pick is per
  // structure, not saved.
  polyhedraColor:'style',
  polyhedraSublatticePalette:'twoHues', // 'twoHues' | 'earth' | 'okabeIto' | 'map:<colour map>' | 'custom'
  polyhedraSublatticeCustom:null, // hex colours, one per sublattice colour, or null before a swatch was changed
  polyhedraSublatticeCustomFrom:'twoHues',
  polyhedraSublatticePick:[],
  polyhedraSublatticePickKeys:[], // single polyhedra picked (Pick ▸ From selection), by key
  polyhedraSublatticeRest:'tinted', // 'tinted' | 'grey'
  polyhedraSublatticeRestFaces:0.2,
  polyhedraSublatticeRestLines:0.5,
  // Edges of Colour by ▸ Sublattice, apart from a property's (polyhedraColorEdges):
  // the style's (black by default) read best between the flat sublattice colours.
  polyhedraSublatticeEdges:'style', // 'grey' | 'property' (the sublattice colour) | 'style'
  polyhedraTiltFrame:'auto', // 'auto' | 'cell' | 'matrix'
  polyhedraTiltMatrix:[[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  polyhedraColorMap:'auto',
  polyhedraColorGreyOthers:true,
  polyhedraColorEdges:'grey', // 'grey' | 'property' | 'style'
  polyhedraColorMin:null,
  polyhedraColorMax:null,
  // The Colour by bar's layout, kept across window rebuilds (as the Atoms bar's).
  polyColorBarFloating:false,
  polyColorBarFloatPos:null,
  polyColorBarOrientation:'horizontal',
  polyColorBarFlipSide:false,
  polyColorBarLocked:false,
  polyColorLegendText:null,
  backendViewerUpdateStride:1, // Update the viewer every N backend/NEP steps during relax/MD
  backendTrajectorySaveStride:4, // Save a trajectory snapshot every N steps during relax/MD
  // Console profile of the MD/relax loop: when true, runMDSimulation prints a
  // per-run breakdown (force eval vs integration vs viewer vs rAF wait, ms and
  // % of wall clock) plus steps/s. Set general.mdProfile = true from the
  // console before starting a run. Off by default — the timers themselves are
  // cheap, but the logging is noise for anyone not chasing frame rate.
  mdProfile:false,
  // Run the NEP potential in workers/nepWorker.js instead of on the main
  // thread during MD. Set false to force the in-thread path (the worker also
  // holds its own copy of the 14.9 MB model, so it costs memory).
  mdWorker:true,
  // With an off-thread potential, draw/save step i while the worker computes
  // step i+1 (atomistic/MD.js runMDSimulation). false = strictly sequential.
  mdPipelineViewer:true,
  // Run PET-MAD (mlip.cpp) in workers/mlipWorker.js instead of on the main
  // thread (everywhere it is used: relax, MD, EFS, EOS, phonons). Set false to
  // force the in-thread runner.
  mlipWorker:true,
  // CPU threads for the PET-MAD wasm when the threaded build can run (the page
  // is cross-origin isolated — see the PET-MAD "multi-threaded" control):
  // 'auto' = logical cores capped at 8, a number, or false for one thread.
  mlipThreads:'auto',
  // PET-MAD CPU matrix products: the blocked GEMM kernel (true) or ggml's
  // dot-product path (false) — an A/B switch for the Debug window's benchmark
  // (external/mlip_wasm/README.md "Matrix kernel").
  mlipBlockedGemm:true,
  // PET-MAD WebGPU result readback: 'auto' (through a canvas snapshot where
  // that is exact, else mapAsync) or 'map' (always mapAsync) — the other A/B
  // switch of the benchmark (external/mlip_wasm/README.md "Canvas readback").
  mlipGpuReadback:'auto',
  // PET-MAD WebGPU f32 matrix products: 'tile4' (vec4 accumulators) or
  // upstream's 'reg_tile' kernel — an A/B switch for the benchmark
  // (external/mlip_wasm/README.md "f32 matrix kernel").
  mlipGpuMatmul:'tile4',
  // Default (true): the Features window's toggles are one shared set of
  // values across every loaded structure. Off: each file-browser row
  // remembers its own toggle values (not per trajectory step within a row)
  // — see ui/FeatureLockModule.js and FileBrowswerPanel.js's
  // updateStructureFromRowAndStep.
  featuresLocked: true,
  // Feature activation flags, set by the toggles in the unified "Features"
  // window (ui/panels/defaultPanels.js) — NOT by panel expand state. When a
  // flag is off the corresponding feature panel is greyed out.
  forcesActive: false, // "Show Forces" toggle draws force arrows
  // Force histogram (ui/AnalysisPanels/ForceHistogram.js) "Live during MD"
  // toggle: redraw the histogram every MD/relax step instead of only when
  // idle (stats computation isn't free, hence opt-in).
  forceStatsLive: false,
  spinsActive: false, // "Show Spins" toggle draws spin arrows
  // Draw a spin arrow on every periodic-image copy of an atom too, not
  // just the primary (Spins panel toggle, default off). Only physically
  // meaningful when the cell is a magnetic unit cell — see the panel (i).
  showSpinsOnCopies: false,
  // Whether a plain structure load re-applies the per-structure preferences
  // saved for the same file in an earlier session (per-atom colours, focus
  // regions — state/structurePrefs.js). The full app leaves this on; widget
  // mode (host/early.js) turns it off at boot unless the embed URL opts in
  // with `prefs=1`, since the embed has no UI to inspect, change or reset
  // those preferences. Read as the default of initializeUIOnLoad's
  // restoreStoredPrefs option (ui/StructureInputModule.js); an explicit
  // option still wins (share-URL / .crysviz loads always pass false).
  restoreStoredPrefs: true,
  fieldActive: true, // "Show Volumetric Field" toggle draws the isosurface
  comparisonActive: false, // "Show Lattice Comparison" keeps the lattice popup synced (shared by both panels below)
  // Master "Enable Comparison" toggle (classic Comparison panel, ui/ComparisonPanel.js):
  // exactly one checked file-browser row becomes the comparison structure, with
  // the Main/Comp crossfade slider. Mutually exclusive with overlayModeOn below
  // (turning one on turns the other off) — both drive fileBrowser.overlayEntries
  // via the same checkboxes, so only one can interpret them at a time. See
  // ui/FileBrowswerPanel.js's syncOverlayFromCheckboxes.
  compareModeOn: false,
  // Comparison panel's "Show Comparison Bonds" toggle — the sole entry's
  // showBonds default (and live value, since there's only ever one entry).
  showSecondBond: true,
  // Master "Enable Overlay" toggle (Multi-Structure Overlay panel,
  // ui/OverlayPanel.js): any number of checked rows become independent overlay
  // entries, each with its own opacity/bonds toggle in a scrollable table.
  overlayModeOn: false,
  structurePanelMode: "atoms",
  backendState:"none",
  atomisticPotential:"nep",
  currentSupercell: null,
  modifiedLattice: null, // this needs to be part of the structure object 
  sharedStructureLoaded:false,
  bondsColor: "elements",
  solidBondColor: "#ffffff", // Bonds "Solid Color" mode picker value
  bondsColorMap: null, // Bonds "Length" mode colormap id (was misspelled `abondsColorMap`)
  atomsColor: "elements",
  atomColorMap: null, // Atoms "Force" mode colormap id (was misspelled `atomsColorMaps`)
  atomCutPlanes: [],
};

// ---- lock-toggle persistence (ui/LockToggleButton.js's camera/feature
// locks) — its own small localStorage-backed allowlist, same convention as
// panelPrefs (ui/panels/PanelManager.js): own key, explicit named booleans,
// saved immediately on change. Read as a top-level side effect right here
// (not deferred to some later init call) so both app.cameraLocked and
// general.featuresLocked already hold their persisted value the moment ANY
// consumer reads them — setupCameraButtons() (WindowAndSceneControls.js)
// reads app.cameraLocked well before registerDefaultPanels() reads
// general.featuresLocked, so there's no single "init" point after which
// every reader would already be ordered correctly.
const LOCK_PREFS_KEY = 'crysvizLockPrefs';
try {
  const raw = localStorage.getItem(LOCK_PREFS_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.cameraLocked === 'boolean') app.cameraLocked = parsed.cameraLocked;
    if (typeof parsed?.featuresLocked === 'boolean') general.featuresLocked = parsed.featuresLocked;
  }
} catch { /* corrupted/missing -> defaults */ }

/** Called by the lock buttons' onChange handlers (WindowAndSceneControls.js,
 *  FeatureLockModule.js) right after flipping app.cameraLocked /
 *  general.featuresLocked, so the choice survives a reload. */
export function saveLockPrefs() {
  try {
    localStorage.setItem(LOCK_PREFS_KEY, JSON.stringify({
      cameraLocked: app.cameraLocked,
      featuresLocked: general.featuresLocked,
    }));
  } catch { /* storage unavailable */ }
}

// ---- polyhedra search persistence (Features ▸ Show Polyhedra ▸ Fast | Auto | Advanced) — the same
// convention as the lock prefs above: own key, explicit named values, read
// here at import so the first computePolyhedra already sees them, saved
// immediately on change.
const POLY_SEARCH_PREFS_KEY = 'crysvizPolyhedraSearch';
const POLY_SEARCH_MODES = ['auto', 'fast', 'advanced'];
try {
  const raw = localStorage.getItem(POLY_SEARCH_PREFS_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (POLY_SEARCH_MODES.includes(parsed?.mode)) general.polyhedraMode = parsed.mode;
    if (Number.isFinite(parsed?.fastMin) && parsed.fastMin >= 0) general.polyhedraFastMin = parsed.fastMin;
  }
} catch { /* corrupted/missing -> defaults */ }

/** Called after general.polyhedraMode / polyhedraFastMin change, so the
 *  choice survives a reload. */
export function savePolyhedraSearchPrefs() {
  try {
    localStorage.setItem(POLY_SEARCH_PREFS_KEY, JSON.stringify({
      mode: general.polyhedraMode,
      fastMin: general.polyhedraFastMin,
    }));
  } catch { /* storage unavailable */ }
}

// ---- bond breaking tolerance persistence (Features ▸ Bond breaking
// tolerance) — the same convention as the search prefs above.
const BOND_BREAK_PREFS_KEY = 'crysvizBondBreak';
/** Upper bound of general.bondBreakTolerance (a fraction). */
export const BOND_BREAK_TOLERANCE_MAX = 0.3;
try {
  const raw = localStorage.getItem(BOND_BREAK_PREFS_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    const tol = Number(parsed?.tolerance);
    if (Number.isFinite(tol)) general.bondBreakTolerance = Math.max(0, Math.min(BOND_BREAK_TOLERANCE_MAX, tol));
  }
} catch { /* corrupted/missing -> defaults */ }

/** Called after general.bondBreakTolerance changes, so it survives a reload. */
export function saveBondBreakPrefs() {
  try {
    localStorage.setItem(BOND_BREAK_PREFS_KEY, JSON.stringify({ tolerance: general.bondBreakTolerance }));
  } catch { /* storage unavailable */ }
}

// ---- polyhedra colouring persistence (Polyhedra window ▸ Colour by) — the
// same convention as the search prefs above.
const POLY_COLOR_PREFS_KEY = 'crysvizPolyhedraColor';
const POLY_COLOR_IDS = ['style', 'sublattice', 'bld', 'angleVariance', 'quadraticElongation', 'volume', 'tiltA', 'tiltB', 'tiltC', 'rotation'];
const POLY_SUBLATTICE_PALETTES = ['twoHues', 'earth', 'okabeIto', 'custom'];
const POLY_SUBLATTICE_MAPS = ['viridis', 'batlow', 'managua', 'spectralR', 'hawaii', 'plasma', 'heatmap', 'jet'];
const isSublatticePalette = (id) => POLY_SUBLATTICE_PALETTES.includes(id)
  || (typeof id === 'string' && id.startsWith('map:') && POLY_SUBLATTICE_MAPS.includes(id.slice(4)));
const POLY_SUBLATTICE_RESTS = ['tinted', 'grey'];
const isHex = (h) => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h);
const isUnit = (x) => Number.isFinite(x) && x >= 0 && x <= 1;
const POLY_TILT_FRAMES = ['auto', 'cell', 'matrix'];
const POLY_EDGE_MODES = ['grey', 'property', 'style'];
try {
  const raw = localStorage.getItem(POLY_COLOR_PREFS_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (POLY_COLOR_IDS.includes(parsed?.color)) general.polyhedraColor = parsed.color;
    if (POLY_TILT_FRAMES.includes(parsed?.tiltFrame)) general.polyhedraTiltFrame = parsed.tiltFrame;
    if (Array.isArray(parsed?.tiltMatrix) && parsed.tiltMatrix.length === 3
        && parsed.tiltMatrix.every((row) => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite))) {
      general.polyhedraTiltMatrix = parsed.tiltMatrix;
    }
    if (typeof parsed?.colorMap === 'string') general.polyhedraColorMap = parsed.colorMap;
    if (typeof parsed?.greyOthers === 'boolean') general.polyhedraColorGreyOthers = parsed.greyOthers;
    if (POLY_EDGE_MODES.includes(parsed?.edges)) general.polyhedraColorEdges = parsed.edges;
    if (isSublatticePalette(parsed?.palette)) general.polyhedraSublatticePalette = parsed.palette;
    if (Array.isArray(parsed?.custom) && parsed.custom.length >= 1 && parsed.custom.length <= 256 && parsed.custom.every(isHex)) {
      general.polyhedraSublatticeCustom = parsed.custom;
    }
    if (isSublatticePalette(parsed?.customFrom) && parsed.customFrom !== 'custom') {
      general.polyhedraSublatticeCustomFrom = parsed.customFrom;
    }
    if (general.polyhedraSublatticePalette === 'custom' && !general.polyhedraSublatticeCustom) {
      general.polyhedraSublatticePalette = 'twoHues';
    }
    if (POLY_SUBLATTICE_RESTS.includes(parsed?.rest)) general.polyhedraSublatticeRest = parsed.rest;
    if (POLY_EDGE_MODES.includes(parsed?.subEdges)) general.polyhedraSublatticeEdges = parsed.subEdges;
    if (isUnit(parsed?.restFaces)) general.polyhedraSublatticeRestFaces = parsed.restFaces;
    if (isUnit(parsed?.restLines)) general.polyhedraSublatticeRestLines = parsed.restLines;
  }
} catch { /* corrupted/missing -> defaults */ }

/** Called after the Colour by settings change, so they survive a reload. */
export function savePolyhedraColorPrefs() {
  try {
    localStorage.setItem(POLY_COLOR_PREFS_KEY, JSON.stringify({
      color: general.polyhedraColor,
      tiltFrame: general.polyhedraTiltFrame,
      tiltMatrix: general.polyhedraTiltMatrix,
      colorMap: general.polyhedraColorMap,
      greyOthers: general.polyhedraColorGreyOthers,
      edges: general.polyhedraColorEdges,
      palette: general.polyhedraSublatticePalette,
      custom: general.polyhedraSublatticeCustom,
      customFrom: general.polyhedraSublatticeCustomFrom,
      rest: general.polyhedraSublatticeRest,
      restFaces: general.polyhedraSublatticeRestFaces,
      restLines: general.polyhedraSublatticeRestLines,
      subEdges: general.polyhedraSublatticeEdges,
    }));
  } catch { /* storage unavailable */ }
}

/**
 * Colour by ▸ Sublattice for a .crysviz session or share link: the mode,
 * its palette (Custom colours included), the rest's settings, its edges and
 * the pick (sublattices by colour, single polyhedra by key). null while
 * Colour by is anything else (sessions keep no other Colour by).
 */
export function capturePolyhedraColourState() {
  if (general.polyhedraColor !== 'sublattice') return null;
  return {
    colorBy: 'sublattice',
    palette: general.polyhedraSublatticePalette,
    ...(Array.isArray(general.polyhedraSublatticeCustom) ? { custom: general.polyhedraSublatticeCustom.slice() } : {}),
    customFrom: general.polyhedraSublatticeCustomFrom,
    rest: general.polyhedraSublatticeRest,
    restFaces: general.polyhedraSublatticeRestFaces,
    restLines: general.polyhedraSublatticeRestLines,
    edges: general.polyhedraSublatticeEdges,
    pick: [...(general.polyhedraSublatticePick ?? [])],
    pickKeys: [...(general.polyhedraSublatticePickKeys ?? [])],
  };
}

/** Apply a session's capturePolyhedraColourState() (checked field by field;
 *  a missing or bad block changes nothing). True when applied. */
export function applyPolyhedraColourState(block) {
  if (!block || typeof block !== 'object' || block.colorBy !== 'sublattice') return false;
  general.polyhedraColor = 'sublattice';
  if (Array.isArray(block.custom) && block.custom.length && block.custom.length <= 256 && block.custom.every(isHex)) {
    general.polyhedraSublatticeCustom = block.custom.slice();
  }
  if (isSublatticePalette(block.palette) && (block.palette !== 'custom' || general.polyhedraSublatticeCustom)) {
    general.polyhedraSublatticePalette = block.palette;
  }
  if (isSublatticePalette(block.customFrom) && block.customFrom !== 'custom') general.polyhedraSublatticeCustomFrom = block.customFrom;
  if (POLY_SUBLATTICE_RESTS.includes(block.rest)) general.polyhedraSublatticeRest = block.rest;
  if (isUnit(block.restFaces)) general.polyhedraSublatticeRestFaces = block.restFaces;
  if (isUnit(block.restLines)) general.polyhedraSublatticeRestLines = block.restLines;
  if (POLY_EDGE_MODES.includes(block.edges)) general.polyhedraSublatticeEdges = block.edges;
  general.polyhedraSublatticePick = Array.isArray(block.pick)
    ? block.pick.filter((c) => Number.isInteger(c) && c >= 0 && c < 256) : [];
  general.polyhedraSublatticePickKeys = Array.isArray(block.pickKeys)
    ? block.pickKeys.filter((k) => typeof k === 'string' && k.length < 200).slice(0, 100000) : [];
  return true;
}

export const mode = {
  measureMode:'none', // 'none', 'distance', 'angle', 'hide', 'restore'
  overlayMode:'none', // 'none', comparison, trajectory_force,  trajectory_spin
};


// Optional style defaults
export const polyStyle = {
  FACE_OPACITY: 0.80,
};
