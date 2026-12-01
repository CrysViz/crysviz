import {structureShip,fileBrowser,general,app} from '../../state/store.js'
import { createRow,selectLastAddedRow } from '../FileBrowswerPanel.js';
import { filesTableBody } from '../filesTable.js';
import init, { analyze_cell } from '../../external/moyo-test/moyo_wasm.js';
import { Structure } from "../../model/index.js";
import { Atom } from "../../model/index.js";
import { StructureContainer } from "../../model/index.js";
import { generateID } from "../../utils/index.js";
import { activateWyckoffMode, deactivateWyckoffMode, isWyckoffModeActive, describeMoyoFailure, defaultSymprec } from '../SymmetryEditModule.js';
import { renderComposition } from '../StructureInfoPanel/General.js';
import { removePanel, getPanelPref, setPanelPref } from '../panels/PanelManager.js';
import { refreshBackendTheme } from './BackendTheme.js';
import { normalizeFractional } from "../../math/index.js";
import { runPeriodicWrapped } from "../../render/index.js";
import { hallEntry, symdataHallUrl } from './hallSymbols.js';
import { asymmetricUnitForHallNumber } from './asuGeometry.js';
import { loadSymmetryData } from '../addToStructureModule/WyckoffProjector.js';
import {
  showAsymmetricUnit, hideAsymmetricUnit, isAsymmetricUnitVisible,
  asymmetricUnitNeedsCellBox, latticesMatch, requestRender,
  refreshAsuAppearance, setAsuAtomHighlight, isAsuAtomHighlightOn,
  asuAtomsInside, asymmetricUnitShift, ASU_DROPPED_EVENT, isAsymmetricUnitStale,
  showSymmetryElements, setSymmetryElementFamilies, symmetryElementFamilies, isSymmetryElementsStale,
  symmetryInputs, SYMMETRY_STALE_EVENT,
  symmetryElementsModel, highlightSymmetryElements, refreshSymmetryElementsAppearance,
  setSymmetrySymbolsVisible, hiddenSymmetrySymbols,
  setSymmetryElementsChecked, checkedSymmetryElements,
  isSymmetryShowOnlyChecked, isSymmetryElementDrawn,
  SYMMETRY_ELEMENTS_EVENT, SYMMETRY_ELEMENT_FAMILIES,
  setSymmetryView, symmetryView, symmetrySymbolSettings, busySymmetrySymbols, previewSymmetryView, symmetryViewUp,
} from '../../render/index.js';
import {
  symmetryElementsInCell, rowMajorOperations, groupByLatticeTranslation, formatFraction, conventionalTransform,
  formatDirection, letterAxes, beyondRounding,
} from './symmetryElements.js';
import {
  trueCellOperations, trueCellDeviation, cellFrame, describeCell, rhombohedralDivisions, isConventionalCellOfGroup,
  alignedConventional,
} from './symmetryFrame.js';
import { symbolView, cartesianDirection, isAlongDirection, fullSymbol } from './symmetrySymbol.js';
import { setViewDirection } from '../WindowAndSceneControls.js';
import {
  symbolMeaning, meaningContextOf, symbolGlyphSvg, sortSymbols, subscriptScrews, isGeneralGlide, SCREW_RULE, PLANE_RULE,
} from '../../render/symmetrySymbols.js';
import {
  isSymmetryLegendEnabled, setSymmetryLegendEnabled, SYMMETRY_LEGEND_EVENT,
} from '../SymmetryLegendWidget.js';
import { openSwatchColorPicker } from '../SwatchColorPicker.js';
import { choiceDialog } from '../ConfirmModal.js';



export const PT = {
  1: "H",   2: "He",
  3: "Li",  4: "Be",  5: "B",   6: "C",   7: "N",   8: "O",   9: "F",   10: "Ne",
  11: "Na", 12: "Mg", 13: "Al", 14: "Si", 15: "P",  16: "S",  17: "Cl", 18: "Ar",
  19: "K",  20: "Ca", 21: "Sc", 22: "Ti", 23: "V",  24: "Cr", 25: "Mn", 26: "Fe",
  27: "Co", 28: "Ni", 29: "Cu", 30: "Zn", 31: "Ga", 32: "Ge", 33: "As", 34: "Se",
  35: "Br", 36: "Kr",
  37: "Rb", 38: "Sr", 39: "Y",  40: "Zr", 41: "Nb", 42: "Mo", 43: "Tc", 44: "Ru",
  45: "Rh", 46: "Pd", 47: "Ag", 48: "Cd", 49: "In", 50: "Sn", 51: "Sb", 52: "Te",
  53: "I",  54: "Xe",
  55: "Cs", 56: "Ba",
  // Lanthanides
  57: "La", 58: "Ce", 59: "Pr", 60: "Nd", 61: "Pm", 62: "Sm", 63: "Eu", 64: "Gd",
  65: "Tb", 66: "Dy", 67: "Ho", 68: "Er", 69: "Tm", 70: "Yb", 71: "Lu",
  // Transition continues
  72: "Hf", 73: "Ta", 74: "W",  75: "Re", 76: "Os", 77: "Ir", 78: "Pt", 79: "Au",
  80: "Hg", 81: "Tl", 82: "Pb", 83: "Bi", 84: "Po", 85: "At", 86: "Rn",
  87: "Fr", 88: "Ra",
  // Actinides
  89: "Ac", 90: "Th", 91: "Pa", 92: "U",  93: "Np", 94: "Pu", 95: "Am", 96: "Cm",
  97: "Bk", 98: "Cf", 99: "Es", 100: "Fm", 101: "Md", 102: "No", 103: "Lr",
  // Final row
  104: "Rf", 105: "Db", 106: "Sg", 107: "Bh", 108: "Hs", 109: "Mt", 110: "Ds",
  111: "Rg", 112: "Cn", 113: "Nh", 114: "Fl", 115: "Mc", 116: "Lv", 117: "Ts",
  118: "Og"
};

export const PT_INVERTED = {
  "H": 1,   "He": 2,
  "Li": 3,  "Be": 4,  "B": 5,   "C": 6,   "N": 7,   "O": 8,   "F": 9,   "Ne": 10,
  "Na": 11, "Mg": 12, "Al": 13, "Si": 14, "P": 15,  "S": 16,  "Cl": 17, "Ar": 18,
  "K": 19,  "Ca": 20, "Sc": 21, "Ti": 22, "V": 23,  "Cr": 24, "Mn": 25, "Fe": 26,
  "Co": 27, "Ni": 28, "Cu": 29, "Zn": 30, "Ga": 31, "Ge": 32, "As": 33, "Se": 34,
  "Br": 35, "Kr": 36,
  "Rb": 37, "Sr": 38, "Y": 39,  "Zr": 40, "Nb": 41, "Mo": 42, "Tc": 43, "Ru": 44,
  "Rh": 45, "Pd": 46, "Ag": 47, "Cd": 48, "In": 49, "Sn": 50, "Sb": 51, "Te": 52,
  "I": 53,  "Xe": 54,
  "Cs": 55, "Ba": 56,
  "La": 57, "Ce": 58, "Pr": 59, "Nd": 60, "Pm": 61, "Sm": 62, "Eu": 63, "Gd": 64,
  "Tb": 65, "Dy": 66, "Ho": 67, "Er": 68, "Tm": 69, "Yb": 70, "Lu": 71,
  "Hf": 72, "Ta": 73, "W": 74,  "Re": 75, "Os": 76, "Ir": 77, "Pt": 78, "Au": 79,
  "Hg": 80, "Tl": 81, "Pb": 82, "Bi": 83, "Po": 84, "At": 85, "Rn": 86,
  "Fr": 87, "Ra": 88,
  "Ac": 89, "Th": 90, "Pa": 91, "U": 92,  "Np": 93, "Pu": 94, "Am": 95, "Cm": 96,
  "Bk": 97, "Cf": 98, "Es": 99, "Fm": 100, "Md": 101, "No": 102, "Lr": 103,
  "Rf": 104, "Db": 105, "Sg": 106, "Bh": 107, "Hs": 108, "Mt": 109, "Ds": 110,
  "Rg": 111, "Cn": 112, "Nh": 113, "Fl": 114, "Mc": 115, "Lv": 116, "Ts": 117,
  "Og": 118
};


let asuDroppedListener = null;
let symElChangedListener = null;
let symLegendListener = null;
let symStaleListener = null;
/** The asymmetric-unit card's re-read, while the panel is built. */
let syncAsuCard = null;

async function initMoyo() {
  const _wasmReady = await init(); // no-arg: moyo_wasm.js resolves the .wasm via import.meta.url
}

/** Ensure the Moyo WASM module is initialised. Idempotent (moyo's init caches
 *  its instance), so callers outside the Symmetry panel (e.g. ui/WidgetMode.js)
 *  can await it before calling moyoDataset/callMoyo. */
export async function ensureMoyoReady() {
  await initMoyo();
}

/**
 * Run moyo on a structure and return the RAW dataset plus the visible-atom
 * element list it was computed from (index-aligned to dataset.orbits/wyckoffs).
 * The raw dataset carries the full standardisation record — std_cell,
 * prim_std_cell, std_rotation_matrix, mapping_std_prim, … — that callMoyo only
 * partly surfaces and that cell/spin remapping (ui/WidgetMode.js) needs.
 *
 * @param {any} structure
 * @param {number} [tolerance] symprec in Å
 * @returns {{dataset:any, elements:string[]}}
 */
export function moyoDataset(structure, tolerance = defaultSymprec()) {
  // Hidden atoms are excluded from symmetry detection entirely — filtered
  // together (elements/positions in lockstep) before anything is indexed, so
  // dataset.wyckoffs/dataset.orbits (one entry per surviving atom, in this same
  // order) stay aligned with `elements` below.
  const visibleIndices = structure.atoms
    .map((/** @type {any} */ atom, /** @type {number} */ i) => (atom.hidden ? -1 : i))
    .filter((/** @type {number} */ i) => i !== -1);
  const elements = visibleIndices.map((/** @type {number} */ i) => structure.elements[i]);
  const numbers = elements.map((/** @type {string} */ el) => {
    const n = PT_INVERTED[el];
    if (n === undefined) {
      throw new Error(`Moyo: unknown element symbol "${el}" (not found in periodic table map). ` +
        `Check that the structure's species were parsed as clean chemical symbols.`);
    }
    return n;
  });
  const positions = visibleIndices.map((/** @type {number} */ i) => structure.atoms[i].position);
  const lattice = structure.lattice.map((/** @type {number[]} */ r) => [...r]);
  const struct = { positions, lattice: { basis: lattice.flat() }, numbers };
  const dataset = analyze_cell(JSON.stringify(struct), tolerance, 'Standard');
  return { dataset, elements };
}

// Builds the Moyo symmetry tools into the given container (the unified
// "Symmetry" panel window's body).
export async function addMoyoPanel(target = "cvPanelBody-symmetry") {
    const panel = document.getElementById(target);
    if (!panel) return;

    await initMoyo(); // call once on page load

    // Clear panel
    panel.innerHTML = "";

    panel.innerHTML = `
    <div id="panel" class="sym-body">
      <p class="sym-caption">Analyse symmetry with Moyo</p>

      <div class="sym-card">
        <div class="sym-card-title">Symmetry information</div>
        <div class="sym-row">
          <label for="symTolInput">Tolerance (Å)
            <input type="number" id="symTolInput" value="${defaultSymprec()}" min="0" step="0.001">
          </label>
        </div>
        <div class="sym-row">
          <button class="calcButton" id="getSymBtn">Get Symmetry Info</button>
        </div>
        <div class="sym-result" id="symResult" hidden></div>
      </div>

      <div class="sym-card">
        <div class="sym-card-title">Symmetrize cell</div>
        <div class="sym-row">
          <button class="calcButton" id="getPrimBtn">Prim. Cell</button>
          <button class="calcButton" id="getConvBtn">Conv. Cell</button>
        </div>
      </div>

      <div class="sym-card">
        <div class="sym-card-title">Asymmetric unit</div>
        <div class="sym-row">
          <button class="calcButton sym-wide" id="showAsuBtn">Show Asymmetric Unit</button>
        </div>
        <div class="sym-row sym-asu-controls">
          <span class="sym-asu-control">
            <span class="sym-asu-control-label">Colour</span>
            <span id="asuColorSlot"></span>
          </span>
          <label class="sym-asu-control" for="asuOpacityInput">
            <span class="sym-asu-control-label">Opacity</span>
            <input type="range" id="asuOpacityInput" min="0" max="1" step="0.01">
          </label>
        </div>
        <div class="sym-row">
          <label class="sym-asu-check" for="asuHighlightChk">
            <input type="checkbox" id="asuHighlightChk">
            Highlight atoms inside
          </label>
        </div>
        <div class="sym-result" id="asuResult" hidden></div>
        <div class="sym-stale" id="asuStale" hidden>
          <p class="sym-asu-note sym-stale-note">The atoms changed since the symmetry was found, so the
            asymmetric unit is hidden.</p>
          <button class="calcButton" type="button" id="asuRecomputeBtn">Recompute</button>
        </div>
      </div>

      <div class="sym-card" id="symElCard">
        <div class="sym-card-title">Symmetry elements</div>
        <div class="sym-row">
          <button class="calcButton sym-wide" type="button" id="symElShowBtn" aria-pressed="false"
            title="Draw the space group's symmetry elements in the cell; the key below picks which kinds">Show Symmetry Elements</button>
        </div>
        <div class="sym-row sym-asu-controls">
          <label class="sym-asu-control" for="symElOpacityInput">
            <span class="sym-asu-control-label">Plane opacity</span>
            <input type="range" id="symElOpacityInput" min="0" max="1" step="0.01">
          </label>
        </div>
        <div class="sym-row">
          <label class="sym-asu-check" for="symElLegendChk"
            title="A legend of the symbols drawn, on the scene: drag it where it should sit, and image and video exports draw it there">
            <input type="checkbox" id="symElLegendChk">
            Legend in images and videos
          </label>
        </div>
        <div class="sym-stale" id="symElStale" hidden>
          <p class="sym-asu-note sym-stale-note">The atoms changed since the symmetry was found, so the
            symmetry elements are hidden.</p>
          <button class="calcButton" type="button" id="symElRecomputeBtn">Recompute</button>
        </div>
        <div class="sym-result sym-el-result" id="symElResult" hidden></div>
      </div>

      <div class="sym-card">
        <div class="sym-card-title">Wyckoff positions</div>
        <div class="sym-row">
          <button class="calcButton sym-wide" id="getWyckoffBtn">Enable Wyckoff Editor</button>
        </div>
      </div>

      <p class="sym-status" id="calcResult"></p>
    </div>
    `;

    // The box is the single place the tolerance is edited; every read pushes
    // it back into the store so a panel rebuild (structure switch, dock move)
    // and every internal analysis keep the value the user set.
    const getTol = () => {
      const v = parseFloat(document.getElementById("symTolInput")?.value);
      const tol = Number.isFinite(v) && v > 0 ? v : defaultSymprec();
      general.symmetryTolerance = tol;
      return tol;
    };

    const setStatus = (text = '') => {
      const el = document.getElementById("calcResult");
      if (el) el.textContent = text;
    };

    // moyo throws for cells it cannot handle (atoms closer than the tolerance,
    // a heavily distorted MD frame, ...). Those are ordinary user situations,
    // not bugs: report them in the panel and leave the app untouched, rather
    // than letting an exception escape and kill the click handler.
    const failSoft = (action) => {
      try {
        action();
      } catch (error) {
        const box = document.getElementById('symResult');
        if (box) box.hidden = true;
        setStatus(describeMoyoFailure(error, getTol()));
      }
    };

    document.getElementById("getSymBtn").onclick = () => failSoft(() => {
      renderSymmetryResult(callMoyo("getSymmetryInfo", getTol()));
      setStatus();
    });

    document.getElementById("getConvBtn").onclick = () => failSoft(() => {
      const result = callMoyo("getConvUnit", getTol());
      renderSymmetryResult(result);
      setStatus();
      newContainerFromSymmetrisation("conv", result.positions, result.lattice, result.elements)
    });

    document.getElementById("getPrimBtn").onclick = () => failSoft(() => {
      const result = callMoyo("getPrimUnit", getTol());
      renderSymmetryResult(result);
      setStatus();
      newContainerFromSymmetrisation("prim", result.positions, result.lattice, result.elements)
    });

    const wyckoffBtn = document.getElementById("getWyckoffBtn");

    wyckoffBtn.onclick = async () => {
      // Toggling the mode swaps which body the Modify panel would show (orbit
      // rows vs atom rows). Rather than re-mount it live, close it if open - it
      // reopens in the right mode on the next click of the ✎ button. (The
      // panel's own Revert re-locks through activateWyckoffMode without coming
      // through here, so it keeps re-mounting itself.)
      if (isWyckoffModeActive(fileBrowser.selectedStructure)) {
        deactivateWyckoffMode(fileBrowser.selectedStructure);
        removePanel('modifyStructure');
        renderComposition('open');
        document.getElementById("calcResult").textContent = 'Wyckoff editor disabled';
        syncWyckoffButton();
        refreshBackendTheme();
        return;
      }

      let result;
      try {
        result = await enableWyckoffEditor(fileBrowser.selectedStructure, getTol());
      } catch (error) {
        // Nothing was locked (activateWyckoffMode assigns only on success), so
        // the structure stays exactly as editable as it was.
        const box = document.getElementById('symResult');
        if (box) box.hidden = true;
        setStatus(describeMoyoFailure(error, getTol()));
        syncWyckoffButton();
        return;
      }
      renderSymmetryResult(result);
      setStatus('Wyckoff editor active');
    };

    syncWyckoffButton();

    // --- asymmetric unit ("irreducible wedge") ---------------------------
    const asuBtn = document.getElementById("showAsuBtn");

    // The button says what the wedge is: "Hide" while one is held for this
    // structure - drawn, or stale (its atoms changed; the note under it says
    // so and offers Recompute) - "Show" otherwise.
    const syncAsuButton = () => {
      const stale = isAsymmetricUnitStale();
      const held = stale || isAsymmetricUnitVisible();
      asuBtn.textContent = held ? 'Hide Asymmetric Unit' : 'Show Asymmetric Unit';
      asuBtn.classList.toggle('sym-btn-active', held);
      const box = document.getElementById('asuResult');
      if (box && !held) {
        box.hidden = true;
        box.innerHTML = '';
      } else if (box) {
        // Kept while stale, to come back with the wedge if the atoms do.
        box.hidden = stale || !box.innerHTML.trim();
      }
      const note = document.getElementById('asuStale');
      if (note) note.hidden = !stale;
    };
    syncAsuCard = () => { if (asuBtn.isConnected) syncAsuButton(); };

    // Run moyo, symmetrise to the conventional cell if the user agrees, and
    // draw the wedge: the Show button and Recompute.
    const showAsu = async () => {
      // The two failure modes want different words, so they get different
      // try blocks: moyo's are tolerance problems (describeMoyoFailure knows
      // how to phrase those), while the dataset's are a failed 8.9 MB fetch.
      const selected = fileBrowser.selectedStructure;
      // What moyo reads, taken now: the question below can wait while a
      // trajectory plays on, and the wedge must belong to these atoms.
      const inputs = selected ? symmetryInputs(selected) : null;
      let result;
      try {
        // getConvUnit rather than getSymmetryInfo: the wedge is only defined
        // in the conventional cell, so this is the analysis that produces both
        // that cell and the Hall number to look the wedge up by.
        result = callMoyo("getConvUnit", getTol());
      } catch (error) {
        setStatus(describeMoyoFailure(error, getTol()));
        return;
      }

      // Symmetrise to the conventional cell FIRST, and draw the wedge onto
      // the result.
      //
      // A conventional cell is in general rotated and axis-permuted relative
      // to the cell that was loaded — moyo reorders Pmmm's axes so that
      // a <= b <= c, and a primitive cell is a different cell entirely — so a
      // wedge drawn against the cell on screen sits at the wrong orientation
      // even though its shape is right. Transforming the structure into the
      // frame the wedge is defined in is what makes the two agree, and it is
      // the same transform the Conv. Cell button applies, committed as its own
      // structure so it is visible in the Files list rather than happening
      // invisibly under the user. Which is why the user is asked first (once
      // per structure): it adds a structure they did not load.
      let structure = selected;
      let symmetrised = false;
      if (!isConventionalCellDisplayed(result, structure, getTol())) {
        if (!asuCellChoice.has(selected)) {
          const choice = await askAsuCell(result, selected, getTol());
          if (fileBrowser.selectedStructure !== selected) {
            setStatus('The structure changed while the question was open — nothing was drawn');
            syncAsuButton();
            return;
          }
          if (!choice) {
            setStatus();
            syncAsuButton();
            return;
          }
          asuCellChoice.set(selected, choice);
        }
        newContainerFromSymmetrisation(
          "conv", result.positions, result.lattice, result.elements
        );
        // Row selection sets this synchronously, so the wedge below is
        // attached to the conventional cell rather than the one it replaced.
        structure = fileBrowser.selectedStructure;
        symmetrised = true;
      }

      asuBtn.disabled = true;
      try {
        await loadSymmetryData();
        const asu = asymmetricUnitForHallNumber(result.hall_number);
        if (!asu) {
          throw new Error(`no asymmetric unit tabulated for Hall number ${result.hall_number}`);
        }
        showAsymmetricUnit({
          polyhedron: asu.polyhedron,
          halfSpaces: asu.halfSpaces,
          lattice: result.lattice,
          structure,
          inputs: structure === selected ? inputs : null,
        });
        requestRender();
        renderSymmetryResult(result);
        renderAsuResult(asu, result.hall_number);
        setStatus(symmetrised
          ? 'Symmetrised to the conventional cell — the wedge is drawn in it'
          : '');
      } catch (error) {
        hideAsymmetricUnit();
        setStatus(`Could not build the asymmetric unit: ${error?.message ?? error}`);
      } finally {
        asuBtn.disabled = false;
        syncAsuButton();
      }
    };

    asuBtn.onclick = async () => {
      if (isAsymmetricUnitVisible() || isAsymmetricUnitStale()) {
        hideAsymmetricUnit();
        requestRender();
        syncAsuButton();
        setStatus();
        return;
      }
      await showAsu();
    };

    // Recompute a stale wedge for the atoms as they are now (the colour,
    // opacity and highlight are the module's and the store's, so they stay).
    document.getElementById('asuRecomputeBtn').onclick = () => showAsu();

    // --- wedge appearance: colour swatch + opacity slider ----------------
    // Both repaint in place (refreshAsuAppearance) rather than rebuilding the
    // wedge: the shape has not moved, and a slider drag emits a change per
    // pixel of travel.
    const themeAsuColor = () => getComputedStyle(document.documentElement)
      .getPropertyValue('--asu-color').trim();

    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'color-swatch-btn';
    swatch.title = 'Wedge colour';
    const paintSwatch = (hex) => {
      // The swatch's own fill IS the value it represents, so it stays inline
      // — same call the shared picker makes (ui/SwatchColorPicker.js).
      swatch.style.background = hex;
      swatch.dataset.hex = hex;
    };
    paintSwatch(general.asuColor || themeAsuColor());

    swatch.addEventListener('click', (event) => {
      event.stopPropagation();
      openSwatchColorPicker(swatch, swatch.dataset.hex, (hex) => {
        general.asuColor = hex;
        // Pins the choice against the next theme switch (ui/ThemeManager.js).
        general.asuColorUserSet = true;
        refreshAsuAppearance();
        requestRender();
      }, {
        onReset: () => {
          // Back to the palette's own --asu-color, and back under the theme's
          // control for the next palette switch.
          general.asuColorUserSet = false;
          general.asuColor = themeAsuColor();
          paintSwatch(general.asuColor);
          refreshAsuAppearance();
          requestRender();
        },
      });
    });
    document.getElementById('asuColorSlot').appendChild(swatch);

    const opacityInput = document.getElementById('asuOpacityInput');
    opacityInput.value = String(general.asuOpacity);
    opacityInput.addEventListener('input', () => {
      general.asuOpacity = parseFloat(opacityInput.value);
      refreshAsuAppearance();
      requestRender();
    });

    // --- highlight the atoms inside the wedge ----------------------------
    const highlightChk = document.getElementById('asuHighlightChk');
    highlightChk.checked = isAsuAtomHighlightOn();
    highlightChk.addEventListener('change', () => {
      setAsuAtomHighlight(highlightChk.checked);
      requestRender();
      if (!highlightChk.checked) {
        setStatus();
        return;
      }
      if (!isAsymmetricUnitVisible()) {
        setStatus('Show the asymmetric unit first — nothing to be inside of yet');
        return;
      }
      // Distinct atoms, not drawn copies: an atom on a wedge face is drawn
      // once per periodic image, and all of them are ringed, but the count
      // that means something is how many atoms the wedge actually holds.
      const { atoms, instances } = asuAtomsInside();
      setStatus(`${atoms} atom${atoms === 1 ? '' : 's'} inside the wedge`
        + (instances > atoms ? ` (${instances} images ringed)` : ''));
    });

    // A new selection or a changed cell drops the wedge from outside the
    // panel; without this the button would still offer to hide it.
    if (asuDroppedListener) document.removeEventListener(ASU_DROPPED_EVENT, asuDroppedListener);
    asuDroppedListener = () => { if (asuBtn.isConnected) syncAsuButton(); };
    document.addEventListener(ASU_DROPPED_EVENT, asuDroppedListener);

    // Atoms changed under the wedge or the elements (or changed back): both
    // cards re-read, once things settle - see scheduleStaleSync.
    if (symStaleListener) document.removeEventListener(SYMMETRY_STALE_EVENT, symStaleListener);
    symStaleListener = () => scheduleStaleSync();
    document.addEventListener(SYMMETRY_STALE_EVENT, symStaleListener);

    syncAsuButton();

    wireSymmetryElementsCard({ getTol, setStatus });
}

// How long the cards wait after the wedge or the elements go stale (or fresh
// again) before saying so. A trajectory played through the frame that was
// analysed is fresh for that one frame and stale again on the next: the
// overlays rightly show on that frame, but the note should not blink off and
// on with it. One timer for both cards; it reads the state when it fires.
const STALE_SETTLE_MS = 150;
let staleSyncTimer = 0;

function scheduleStaleSync() {
  if (staleSyncTimer) return;
  staleSyncTimer = window.setTimeout(() => {
    staleSyncTimer = 0;
    syncAsuCard?.();
    if (document.getElementById('symElCard')?.isConnected) syncSymmetryElementsCard();
  }, STALE_SETTLE_MS);
}

// --- which cell to draw in ---------------------------------------------------

// The user's answer, per structure, to "the structure on screen is not the
// conventional cell: what now?" - asked the first time and remembered for the
// session (Cancel is not remembered). Elements: 'here' or 'conventional';
// asymmetric unit: 'conventional' (it only exists in that cell).
/** @type {WeakMap<object, 'here' | 'conventional'>} */
const symElCellChoice = new WeakMap();
/** @type {WeakMap<object, 'conventional'>} */
const asuCellChoice = new WeakMap();

/**
 * The structure moyo just analysed (getConvUnit's result) next to its
 * conventional cell (cellFrame): x_conv = P x - taken to the cell's own axes
 * when they already are a conventional cell of the group, or a supercell of
 * one - or null when it cannot be told (conventionalTransform); with the
 * cell's true operations (trueCellOperations), worked out once per moyo run
 * and shared with the elements drawn after. Any other cell gets moyo's frame
 * turned by the rotation of the group that lines its axes up best with the
 * cell's (alignedConventional): the letters it reads in its conventional
 * cell, the symbol's directions and what the cell is called follow P.
 * @returns {import('./symmetryFrame.js').CellFrame & {operations: any[]}}
 */
function conventionalFrameOf(result, structure, tolerance = defaultSymprec()) {
  const operations = trueCellOperations(result.operations, structure, tolerance);
  let P = null;
  try {
    P = conventionalTransform(structure.lattice, result.lattice, result.std_rotation, operations);
  } catch {
    P = null;
  }
  // The group's operations in the standard cell, from moyo on it: asked for
  // at most once, by cellFrame (for a supercell) or for the turn below.
  /** @type {any[] | null | undefined} */
  let standardOps;
  const standard = () => {
    if (standardOps === undefined) standardOps = standardCellOperations(result, tolerance);
    return standardOps;
  };
  try {
    const frame = cellFrame(P, {
      operations,
      lattice: structure.lattice,
      tolerance,
      all: () => rowMajorOperations(result.operations ?? []),
      linear: result.std_linear ?? null,
      originShift: result.std_origin_shift ?? null,
      standard,
    });
    // Read in its own axes ('same'), or no frame: nothing to turn.
    if (frame.setting === 'same' || !frame.conventional) return { ...frame, operations };
    const conventional = alignedConventional(frame.conventional, {
      lattice: structure.lattice,
      rotations: standard()?.map((op) => op.rotation) ?? null,
      cellRotations: operations.map((op) => op.rotation),
    });
    return { ...frame, conventional, operations };
  } catch {
    return { conventional: P, setting: null, divisions: null, origin: null, operations };
  }
}

/**
 * The group's operations in moyo's standard cell (getConvUnit's), row-major,
 * from moyo on that cell: the whole group, which a supercell may hold only
 * part of. Null if moyo fails on it.
 */
function standardCellOperations(result, tolerance) {
  try {
    const numbers = result.elements.map((el) => PT_INVERTED[el]);
    const cell = { positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers };
    return rowMajorOperations(analyze_cell(JSON.stringify(cell), tolerance, 'Standard').operations ?? []);
  } catch {
    return null;
  }
}

/** Ask where to draw the symmetry elements. Resolves 'here', 'conventional' or null (Cancel). */
function askSymmetryElementsCell(description) {
  return choiceDialog(
    `This structure is ${description}. Symmetry elements are usually drawn in the conventional cell, `
      + 'which would be added to the Files list as a new structure.',
    {
      title: 'Draw the symmetry elements in which cell?',
      choices: [
        { value: 'here', label: 'Draw in this cell', id: 'symCellHere',
          description: 'No new structure: the elements of this cell, every copy in it. Directions and positions '
            + 'are given in its axes.' },
        { value: 'conventional', label: 'Make the conventional cell (new row)', id: 'symCellConventional',
          description: 'Adds a sym_conv_ structure, as Conv. Cell does, and draws the elements on it.' },
        { value: null, label: 'Cancel', id: 'symCellCancel', description: 'Draw nothing.' },
      ],
      cancelValue: null,
    },
  );
}

/** Ask whether to make the conventional cell for the asymmetric unit. Resolves 'conventional' or null. */
function askAsuCell(result, structure, tolerance) {
  const frame = conventionalFrameOf(result, structure, tolerance);
  const description = describeCell(frame, frame.operations);
  // A conventional cell of the group is one, but not the standard cell the
  // tabulated wedge is defined in (turned, axes swapped, atoms symmetrised).
  const where = isConventionalCellOfGroup(frame)
    ? 'The asymmetric unit is drawn in the symmetrised standard cell, which would be added to the Files list '
      + 'as a new structure.'
    : 'The asymmetric unit is only defined in the conventional cell, which would be added to the Files list '
      + 'as a new structure.';
  return choiceDialog(
    `This structure is ${description}. ${where}`,
    {
      title: 'Make the conventional cell?',
      choices: [
        { value: 'conventional', label: 'Make the conventional cell (new row)', id: 'asuCellConventional',
          description: 'Adds a sym_conv_ structure, as Conv. Cell does, and draws the wedge in it.' },
        { value: null, label: 'Cancel', id: 'asuCellCancel', description: 'Draw nothing.' },
      ],
      cancelValue: null,
    },
  );
}

// --- symmetry elements -------------------------------------------------------

const SYM_EL_FAMILY_TITLES = {
  planes: 'Mirror & glide planes',
  axes: 'Rotation & screw axes',
  inversion: 'Inversion centres & rotoinversions',
};

// A family with more elements in the cell than this is unreadable drawn all
// at once: a cubic cell has over a hundred axes, most of them the screw axes
// the lattice translations add between the rotation axes. Everything leaves
// those out there - the card says so, and one click on their chip brings them
// back; the symbol and direction views, which draw far fewer, keep them. A
// group with fewer shows everything, screws included (Pnma has nothing else).
const BUSY_FAMILY = 60;

/**
 * The order of a space group's point group, from its number (ITA): how many
 * operations the group has per lattice point. A cell that holds fewer
 * distinct rotations than this does not have the lattice symmetry the
 * group needs, and the elements of the others cannot be drawn in it.
 */
function pointGroupOrder(number) {
  // [last group number of a crystal class, its order]: 1, -1, 2, m, 2/m,
  // 222, mm2, mmm, 4, -4, 4/m, 422, 4mm, -42m, 4/mmm, 3, -3, 32, 3m, -3m, 6,
  // -6, 6/m, 622, 6mm, -6m2, 6/mmm, 23, m-3, 432, -43m, m-3m.
  const ranges = [[1, 1], [2, 2], [5, 2], [9, 2], [15, 4], [24, 4], [46, 4], [74, 8], [80, 4], [82, 4],
    [88, 8], [98, 8], [110, 8], [122, 8], [142, 16], [146, 3], [148, 6], [155, 6], [161, 6], [167, 12],
    [173, 6], [174, 6], [176, 12], [182, 12], [186, 12], [190, 12], [194, 24], [199, 12], [206, 24],
    [214, 24], [220, 24], [230, 48]];
  for (const [last, order] of ranges) if (number <= last) return order;
  return 0;
}

/**
 * The enantiomorphic pairs (P3_1/P3_2, P4_122/P4_322, ...). A cell given with
 * left-handed axes makes moyo report the partner of the crystal's group; the
 * elements, worked out in Cartesian space (`handedness`), are the crystal's
 * own, and so must the group named with them be.
 */
const ENANTIOMORPH = Object.fromEntries([[76, 78], [91, 95], [92, 96], [144, 145], [151, 153], [152, 154],
  [169, 170], [171, 172], [178, 179], [180, 181], [212, 213]].flatMap(([p, q]) => [[p, q], [q, p]]));

/**
 * Which axes a cell drawn in ("Draw in this cell") reads its glide letters
 * in (letterAxes, symmetryElements.js): 'own' when it is the conventional
 * cell in another setting (axes swapped or turned, another origin or cell
 * choice), 'reduced' for a supercell that divides into conventional cells
 * (their letters, with the axes on screen), 'conventional' otherwise (a
 * primitive cell, say), 'cell' when the relation is unknown.
 * @param {number[] | null} P x_conv = P x, row-major
 * @param {Array<{rotation: number[], translation: number[]}>} operations the cell's true ones
 */
function lettersFrame(P, operations) {
  if (!P) return 'cell';
  return letterAxes(P, operations).frame;
}

/**
 * What of the group a cell cannot hold: fewer distinct rotations among its
 * own operations than the point group has (a 2×1×1 supercell of a
 * tetragonal cell keeps no 4-fold), with the parts of the symbol it lacks.
 * Null when it holds them all.
 */
function missingSymmetry(operations, number, symbol) {
  const need = pointGroupOrder(number);
  const have = new Set(operations.map((op) => op.rotation.join(','))).size;
  if (!need || have >= need) return null;
  // The symbol's parts it lacks, each with its direction: the 4₂ of [001].
  const parts = (symbol?.parts ?? []).filter((part) => part.missing.length && part.direction)
    .map((part) => ({ missing: part.missing, direction: part.direction }));
  return { have, need, parts };
}

/** The symbols Everything leaves out for these elements (see BUSY_FAMILY). */
function busyCellSymbols(elements, symbol = null) {
  const hidden = new Set();
  // What the full symbol names stays on: P6_3/mmc keeps its 6_3, Fd-3m its 4_1.
  const named = new Set((symbol?.parts ?? []).map((part) => part.axis).filter(Boolean));
  const busy = (family, extra, keep) => {
    const members = elements.filter((e) => e.family === family);
    // `keep`: never hide a family down to nothing.
    if (members.length <= BUSY_FAMILY || !members.some(keep)) return;
    for (const e of members) if (extra(e) && !named.has(e.symbol)) hidden.add(e.symbol);
  };
  busy('axes', (e) => e.screw > 0, (e) => e.screw === 0);
  // General glides (g, and the cubic groups' g₁ and g₂) go only where a
  // glide with a proper letter stays drawn.
  busy('planes', (e) => isGeneralGlide(e.symbol), (e) => e.kind === 'glide' && !isGeneralGlide(e.symbol));
  busy('inversion', (e) => e.symbol === '-4', (e) => e.symbol !== '-4');
  return [...hidden];
}

/**
 * What the user set on a set of elements - chips, ticked entries and the
 * view - read from the renderer now, to carry over to their recomputed
 * replacement. A direction view is remembered by its conventional direction,
 * which the new symbol may put in another position.
 */
function snapshotSettings(previous) {
  const symbolOf = new Map(previous.elements.map((e) => [e.classKey, e.symbol]));
  const { hidden, busy } = symmetrySymbolSettings();
  const view = symmetryView();
  return {
    symbols: new Set(previous.elements.map((e) => e.symbol)),
    hidden,
    busy,
    checked: new Map(checkedSymmetryElements().map((key) => [key, symbolOf.get(key)])),
    onlyChecked: isSymmetryShowOnlyChecked(),
    view: view.kind === 'direction'
      ? { kind: 'direction', direction: previous.symbol?.parts?.[view.part ?? -1]?.conventionalDirection ?? null }
      : view,
  };
}

/**
 * The settings for a recomputed set of elements (a new tolerance can mean a
 * new group): the user's chip choices for every symbol the old set had, the
 * busy-cell default for the ones that are new; the ticks on entries that are
 * still there with the same symbol, and "Only checked" while any is; the same
 * view, a direction one if the new symbol has that direction (else the
 * symbol).
 */
function carriedSettings(elements, symbol, carried) {
  const hidden = carried.hidden.filter((s) => carried.symbols.has(s));
  const busy = new Set(carried.busy.filter((s) => carried.symbols.has(s)));
  for (const s of busyCellSymbols(elements, symbol)) if (!carried.symbols.has(s)) busy.add(s);
  const checked = [...new Set(elements.filter((e) => carried.checked.get(e.classKey) === e.symbol)
    .map((e) => e.classKey))];
  let view = carried.view;
  if (view?.kind === 'direction') {
    const wanted = view.direction?.join(',');
    const part = (symbol?.parts ?? []).findIndex((p) => p.conventionalDirection?.join(',') === wanted);
    view = part >= 0 ? { kind: 'direction', part } : { kind: 'symbol' };
  }
  if (view?.kind === 'checked') view = null;
  return { hidden, busy: [...busy], checked, onlyChecked: carried.onlyChecked && checked.length > 0, view };
}

// The list entry a click pinned: its highlight outlives the pointer leaving.
/** @type {string[] | null} */
let pinnedSymElIds = null;

// Elements already worked out, per structure on screen: switching structure
// drops them from the renderer, and coming back (or a tolerance set back to
// an earlier value) should not rerun moyo and the enumeration. Keyed by the
// tolerance and what the elements depend on - the cell and the atoms - so an
// edited structure is recomputed.
/** @type {WeakMap<object, Map<string, {elements: any[], symbol: any, info: any, result: any}>>} */
const symElCache = new WeakMap();

function symElCacheKey(structure, tolerance) {
  const atoms = (structure.atoms ?? []).map((a, i) => `${structure.elements?.[i]}${a.hidden ? '!' : ''}:`
    + `${a.position.map((v) => v.toFixed(6)).join(',')}`).join(';');
  return `${tolerance}|${structure.lattice.flat().map((v) => v.toFixed(6)).join(',')}|${atoms}`;
}

/**
 * Run moyo and hand the selected structure's symmetry elements to the
 * renderer.
 *
 * Same frame rule as the asymmetric unit: the elements are named in the
 * conventional cell, so for a structure that is not already in it the user is
 * asked (once per structure): symmetrise first (a new sym_conv_ structure,
 * visible in the Files list) and draw on that, or draw in the cell on screen.
 * There its own operations are used - a supercell's extra translations tile
 * the elements through it, a primitive cell's hold the whole group - and the
 * glide letters are still read in the conventional cell (conventionalTransform);
 * directions and positions are in the cell's own axes, and the card says so.
 *
 * @param {number} tolerance
 * @param {(text?: string) => void} setStatus
 * @param {{families?: Partial<Record<string, boolean>>, previous?: any}} [options]
 *   families: switched on or off with the new elements, in the same rebuild.
 *   previous: the elements these replace, whose chip choices carry over.
 * @returns {Promise<boolean>} whether new elements are now held for the selected structure
 */
async function computeSymmetryElements(tolerance, setStatus, { families, previous } = {}) {
  // What the user set on the elements these replace, taken NOW: symmetrising
  // to a new conventional cell below selects a new structure, and that drops
  // the old elements - chips and ticks with them - before show() runs. Read
  // in show(), as it once was, every symbol the old set had came back shown
  // (a busy cubic cell's screw axes included) and every tick was lost.
  const carried = previous ? snapshotSettings(previous) : null;
  const settingsFor = (elements, symbol) => (carried
    ? carriedSettings(elements, symbol, carried)
    : { busy: busyCellSymbols(elements, symbol) });
  const show = (structure, { elements, info, result, symbol }, inputs = null) => {
    showSymmetryElements({
      elements, lattice: structure.lattice, structure, info, families, inputs, symbol, ...settingsFor(elements, symbol),
    });
    renderSymmetryResult(result);
  };

  const selected = fileBrowser.selectedStructure;
  const cached = symElCache.get(selected)?.get(symElCacheKey(selected, tolerance));
  if (cached) {
    show(selected, cached);
    setStatus('');
    return true;
  }

  // What moyo reads, taken now: the question below can wait while a
  // trajectory plays on, and the elements must belong to these atoms.
  const inputs = symmetryInputs(selected);
  let result;
  try {
    result = callMoyo('getConvUnit', tolerance);
  } catch (error) {
    setStatus(describeMoyoFailure(error, tolerance));
    return false;
  }
  let structure = selected;
  let operations = result.operations;
  let symmetrised = false;
  /** @type {{description: string, conventional: number[] | null, setting: string | null, rhombohedral: boolean,
   *   conventionalOfGroup: boolean} | null} */
  let here = null;
  if (!isConventionalCellDisplayed(result, structure, tolerance)) {
    const frame = conventionalFrameOf(result, selected, tolerance);
    const description = describeCell(frame, frame.operations);
    // A conventional cell of the group (relaxed atoms, turned in space, a and
    // b swapped by a map of the group onto itself...): its own axes are the
    // conventional ones, so it is drawn in as it is, without asking; the card
    // still offers moyo's symmetrised cell (Make the conventional cell).
    const conventionalOfGroup = isConventionalCellOfGroup(frame);
    let choice = symElCellChoice.get(selected) ?? (conventionalOfGroup ? 'here' : undefined);
    if (!choice) {
      choice = await askSymmetryElementsCell(description);
      if (fileBrowser.selectedStructure !== selected) {
        setStatus('The structure changed while the question was open — nothing was drawn');
        return false;
      }
      if (!choice) {
        setStatus('');
        return false;
      }
      symElCellChoice.set(selected, choice);
    }
    if (choice === 'here') {
      here = {
        description,
        conventional: frame.conventional,
        setting: frame.setting,
        rhombohedral: !!rhombohedralDivisions(frame.conventional, frame.operations),
        conventionalOfGroup,
      };
    } else {
      newContainerFromSymmetrisation('conv', result.positions, result.lattice, result.elements);
      // Row selection sets this synchronously (see the asymmetric unit above).
      structure = fileBrowser.selectedStructure;
      symmetrised = true;
      try {
        // The operations of the structure now on screen, in its own basis.
        operations = moyoDataset(structure, tolerance).dataset.operations;
      } catch (error) {
        setStatus(describeMoyoFailure(error, tolerance));
        return false;
      }
    }
  }
  const [a, b, c] = structure.lattice;
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0])
    + a[2] * (b[0] * c[1] - b[1] * c[0]);
  // Only true symmetry operations of what is on screen (see trueOperations):
  // for the cell asked about, the ones its frame was worked out with.
  const cellOperations = trueCellOperations(operations, structure, tolerance);
  // The group's number decides the hexagonal letter frame (a supercell may
  // have lost its 3-fold, a cell of a cubic crystal may keep just one) and
  // whether general glides in cubic axes are the Tables' g₁ and g₂ (a cell
  // of a cubic crystal may keep fewer than two 3-folds); the lattice keeps
  // glides shortest. cellOperations already passed
  // trueOperations at this tolerance, the one test of which operations the
  // crystal has: `filtered` keeps the element finder from testing them again
  // (and dropping some the card counts).
  const number0 = result.spg_number;
  // How far the finder moved the operations (or found the cell off the
  // rotations) to draw an exact structure, and how far the operations move
  // the atoms (moyo's own are exact for a structure only a little off): the
  // card says the elements are the symmetrised structure's when either is
  // more than float rounding.
  const atomsOff = trueCellDeviation(operations, structure, tolerance);
  /** @type {import('./symmetryElements.js').Symmetrisation} */
  const symmetrisation = { translations: 0, lattice: 0, symmetrised: false };
  const elements = symmetryElementsInCell(cellOperations, {
    handedness: Math.sign(det) || 1,
    conventional: here?.conventional ?? null,
    hexagonal: number0 >= 143 && number0 <= 194,
    cubic: number0 >= 195 && number0 <= 230,
    lattice: structure.lattice,
    filtered: true,
    // A relaxed or rounded structure's operations are an exact group seen
    // from an origin off by up to the tolerance: drawn as the ideal one's.
    tolerance,
    symmetrisation,
  });
  // Left-handed axes: moyo names the partner of an enantiomorphic group.
  const partner = det < 0 ? ENANTIOMORPH[result.spg_number] : undefined;
  const number = partner ?? result.spg_number;
  const hm = partner ? String(fullSymbol(partner)).replace(/\s+/g, '') : String(result.spg_symbol).replace(/\s+/g, '');
  const symbol = symbolView(elements, {
    number, lattice: structure.lattice, conventional: here?.conventional ?? null,
    short: hm, operations: cellOperations,
  });
  const entry = {
    elements,
    // What the symbol names, and each part's direction, in the cell drawn in.
    symbol,
    info: {
      hm,
      number,
      tolerance,
      // Off its exact symmetry (relaxed, rounded, a slightly strained cell):
      // the elements are the symmetrised structure's, and how far it was off.
      symmetrised: symmetrisation.symmetrised || beyondRounding(atomsOff, structure.lattice)
        ? { translations: symmetrisation.translations, lattice: symmetrisation.lattice, atoms: atomsOff } : null,
      // Drawn in a cell that is not moyo's conventional one: what it is,
      // which axes the glide letters are read in (rhombohedral: it is in
      // rhombohedral axes, or a supercell of such a cell), whether it is a
      // conventional cell of the group all the same (drawn without asking),
      // and what of the group it cannot hold.
      cell: here ? {
        description: here.description,
        letters: lettersFrame(here.conventional, cellOperations),
        setting: here.setting,
        rhombohedral: here.rhombohedral,
        conventionalOfGroup: here.conventionalOfGroup,
        partial: missingSymmetry(cellOperations, number, symbol),
      } : null,
    },
    result,
  };
  if (!symElCache.has(structure)) symElCache.set(structure, new Map());
  symElCache.get(structure).set(symElCacheKey(structure, tolerance), entry);
  show(structure, entry, structure === selected ? inputs : null);
  setStatus(symmetrised
    ? 'Symmetrised to the conventional cell — the symmetry elements are drawn in it'
    : '');
  return true;
}

/**
 * The Symmetry elements card: one switch, the plane opacity, the legend
 * option, what to show (the symbol part by part, a part's direction,
 * everything, the checked elements), the key - which is also where kinds are
 * switched, a family at a time or a symbol at a time - and the single
 * elements to pick. State lives in the renderer
 * (render/SymmetryElementsModule.js); the card only ever reads it back, so a
 * panel rebuild or a drop from outside cannot leave the two disagreeing.
 */
function wireSymmetryElementsCard({ getTol, setStatus }) {
  const card = document.getElementById('symElCard');
  if (!card) return;

  // "Show Symmetry Elements" draws all three families together ("Hide" takes
  // them away); the key then hides and shows kinds. Like Show Asymmetric
  // Unit, showing runs moyo - also over stale elements that had nothing on
  // (they would only say "recompute"); their key ticks and picks carry over.
  const showBtn = /** @type {HTMLButtonElement} */ (document.getElementById('symElShowBtn'));
  let computing = false;
  showBtn.addEventListener('click', async () => {
    if (computing) return;
    const held = symmetryElementsModel();
    const nothingOn = !SYMMETRY_ELEMENT_FAMILIES.some((f) => symmetryElementFamilies()[f]);
    const show = !held || nothingOn;
    const all = Object.fromEntries(SYMMETRY_ELEMENT_FAMILIES.map((f) => [f, show]));
    if (show && (!held || isSymmetryElementsStale())) {
      computing = true;
      try {
        const computed = await computeSymmetryElements(getTol(), setStatus, { families: all, previous: held ?? undefined });
        if (!computed) {
          syncSymmetryElementsCard();
          return;
        }
      } finally {
        computing = false;
      }
    } else {
      // Every kind unticked in the key: showing again draws them, not nothing.
      const { hidden } = symmetrySymbolSettings();
      if (show && held && held.elements.every((e) => hidden.includes(e.symbol))) {
        setSymmetrySymbolsVisible(hidden, true);
      }
      setSymmetryElementFamilies(all);
    }
    pinnedSymElIds = null;
    highlightSymmetryElements(null);
    requestRender();
    syncSymmetryElementsCard();
  });

  const opacityInput = /** @type {HTMLInputElement} */ (document.getElementById('symElOpacityInput'));
  opacityInput.value = String(general.symmetryPlaneOpacity);
  opacityInput.addEventListener('input', () => {
    general.symmetryPlaneOpacity = parseFloat(opacityInput.value);
    refreshSymmetryElementsAppearance();
    requestRender();
  });

  // The legend is a widget on the scene (ui/SymmetryLegendWidget.js); this
  // only switches it. Dragging it off the scene switches it off from there.
  const legendCheck = /** @type {HTMLInputElement} */ (document.getElementById('symElLegendChk'));
  legendCheck.checked = isSymmetryLegendEnabled();
  legendCheck.addEventListener('change', () => setSymmetryLegendEnabled(legendCheck.checked));
  if (symLegendListener) document.removeEventListener(SYMMETRY_LEGEND_EVENT, symLegendListener);
  symLegendListener = () => { if (legendCheck.isConnected) legendCheck.checked = isSymmetryLegendEnabled(); };
  document.addEventListener(SYMMETRY_LEGEND_EVENT, symLegendListener);

  // Elements belong to the tolerance they were found at: a new tolerance can
  // mean a new group, so they are recomputed with the same families on.
  // The families on, the chips and the ticks the user set carry over, in one
  // rebuild (the symmetrise a new tolerance may need drops them in between).
  // Recompute (stale elements: the atoms changed since) is the same, at the
  // same tolerance.
  const recompute = async () => {
    const previous = symmetryElementsModel();
    if (!previous) return;
    await computeSymmetryElements(getTol(), setStatus, { families: symmetryElementFamilies(), previous });
    pinnedSymElIds = null;
    requestRender();
    syncSymmetryElementsCard();
  };
  document.getElementById('symTolInput')?.addEventListener('change', recompute);
  // A cell with less symmetry than the crystal ("Draw in this cell"): draw in
  // the conventional cell after all, as the question's second answer does.
  const makeConventional = async () => {
    const previous = symmetryElementsModel();
    const selected = fileBrowser.selectedStructure;
    if (!previous || !selected) return;
    symElCellChoice.set(selected, 'conventional');
    symElCache.delete(selected);
    await computeSymmetryElements(getTol(), setStatus, { families: symmetryElementFamilies(), previous });
    pinnedSymElIds = null;
    requestRender();
    syncSymmetryElementsCard();
  };
  document.getElementById('symElRecomputeBtn')?.addEventListener('click', recompute);

  // Hover or focus something to pick its elements out in 3D: a symbol in the
  // key (every drawn element of it), a line of the single elements (all its
  // positions) or one position; a click on a line keeps it picked. A part of
  // the symbol previews what clicking it draws (see tileView below).
  const box = document.getElementById('symElResult');
  // A line with nothing on screen (its symbol is unticked in the key, or the
  // view does not draw it) neither lights anything nor dims the rest (a
  // pinned line stays lit), and a click does not pin it.
  const idsOf = (row) => (row?.dataset.ids && !row.classList.contains('is-hidden')
    ? row.dataset.ids.split(' ') : null);
  const idsOfSymbol = (symbol) => (symmetryElementsModel()?.elements ?? [])
    .filter((e) => e.symbol === symbol).map((e) => e.id);
  /**
   * What the thing under the pointer (or focused) picks out: ids, null for
   * nothing (the pin, if any, shows), undefined when it picks nothing at all.
   * @returns {string[] | null | undefined}
   */
  const pickedBy = (target) => {
    if (!(target instanceof Element)) return undefined;
    const pos = target.closest('.sym-el-pos[data-ids]');
    if (pos instanceof HTMLElement) return idsOf(pos);
    const tile = target.closest('.sym-el-part[data-ids]');
    if (tile instanceof HTMLElement) return tile.dataset.ids ? tile.dataset.ids.split(' ') : null;
    const keyRow = target.closest('.sym-el-key-row[data-symbol]');
    if (keyRow instanceof HTMLElement) return idsOfSymbol(keyRow.dataset.symbol);
    const row = target.closest('.sym-el-item')?.querySelector('.sym-el-row');
    if (row instanceof HTMLElement) return idsOf(row);
    return undefined;
  };
  const show = (ids) => {
    previewSymmetryView(null);
    highlightSymmetryElements(ids);
    requestRender();
  };
  // Hovering a part of the symbol shows, lit over the view drawn, what
  // clicking it draws: everything along its direction. Not on the part that
  // is pressed (what it draws is on screen), and not on a part just clicked
  // until the pointer has left it: the card is rebuilt under the pointer, and
  // a preview of the next click would hide what the click just did.
  /** @type {number | null} */
  let justClicked = null;
  const tileOf = (target) => (target instanceof Element ? target.closest('.sym-el-part[data-part]') : null);
  const tileView = (target) => {
    const tile = tileOf(target);
    if (!(tile instanceof HTMLElement)) return null;
    const part = Number(tile.dataset.part);
    const now = symmetryView();
    if (part === justClicked || (now.kind === 'direction' && now.part === part)) return 'none';
    return { kind: 'direction', part };
  };
  const changed = () => {
    requestRender();
    syncSymmetryElementsCard();
  };
  const pick = (event) => {
    const next = tileView(event.target);
    if (next === 'none') return;
    if (next) {
      previewSymmetryView(next);
      requestRender();
      return;
    }
    const ids = pickedBy(event.target);
    if (ids !== undefined) show(ids ?? pinnedSymElIds);
  };
  box.addEventListener('mouseover', pick);
  box.addEventListener('focusin', pick);
  box.addEventListener('mouseout', (event) => {
    const item = event.target instanceof Element
      ? event.target.closest('.sym-el-item, .sym-el-part, .sym-el-key-row, .sym-el-pos') : null;
    const into = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (item && !item.contains(into)) {
      if (tileOf(item)) justClicked = null;
      show(pinnedSymElIds);
    }
  });
  box.addEventListener('focusout', () => show(pinnedSymElIds));
  // The key's ticks (a symbol, or a family's every symbol) and a line's tick
  // (every position on it in or out of the checked set).
  box.addEventListener('change', (event) => {
    const input = event.target instanceof HTMLInputElement ? event.target : null;
    if (!input) return;
    if (input.classList.contains('sym-el-key-tick') && input.dataset.symbol) {
      setSymmetrySymbolsVisible([input.dataset.symbol], input.checked);
    } else if (input.classList.contains('sym-el-family-tick') && input.dataset.family) {
      const family = input.dataset.family;
      setSymmetrySymbolsVisible(new Set((symmetryElementsModel()?.elements ?? [])
        .filter((e) => e.family === family).map((e) => e.symbol)), input.checked);
    } else if (input.classList.contains('sym-el-line-tick') && input.dataset.classes) {
      setSymmetryElementsChecked(input.dataset.classes.split(' '), input.checked);
    } else {
      return;
    }
    changed();
  });
  // The key's and the single elements' open/closed state is remembered
  // ('toggle' does not bubble).
  box.addEventListener('toggle', (event) => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement)) return;
    if (details.classList.contains('sym-el-picks')) setPanelPref('symmetryPicksOpen', details.open);
    else if (details.classList.contains('sym-el-key')) setPanelPref('symmetryKeyOpen', details.open);
  }, true);
  box.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    // One position: in or out of the checked set.
    const pos = target?.closest('.sym-el-pos[data-class]');
    if (pos instanceof HTMLElement) {
      setSymmetryElementsChecked([pos.dataset.class ?? ''], pos.getAttribute('aria-pressed') !== 'true');
      changed();
      return;
    }
    // What to draw: the symbol, everything, the checked elements, or
    // everything along one part's direction (its tile; again for the symbol).
    const viewButton = target?.closest('[data-view]');
    if (viewButton instanceof HTMLButtonElement) {
      previewSymmetryView(null);
      setSymmetryView({ kind: /** @type {any} */ (viewButton.dataset.view) });
      pinnedSymElIds = null;
      highlightSymmetryElements(null);
      changed();
      return;
    }
    const tile = target?.closest('.sym-el-part[data-part]');
    if (tile instanceof HTMLButtonElement) {
      previewSymmetryView(null);
      const part = Number(tile.dataset.part);
      justClicked = part;
      const now = symmetryView();
      setSymmetryView(now.kind === 'direction' && now.part === part ? { kind: 'symbol' } : { kind: 'direction', part });
      pinnedSymElIds = null;
      changed();
      return;
    }
    if (target?.closest('[data-action="view-down"]')) {
      viewDownSymmetryDirection();
      return;
    }
    if (target?.closest('[data-action="make-conventional"]')) {
      makeConventional();
      return;
    }
    if (target?.closest('[data-action="uncheck"]')) {
      setSymmetryElementsChecked(checkedSymmetryElements(), false);
      changed();
      return;
    }
    // A tick box and its label: their 'change' handles it.
    if (target?.closest('.sym-el-pick, .sym-el-key-row, .sym-el-key-family')) return;
    const row = target?.closest('.sym-el-row');
    const ids = idsOf(row);
    if (!(row instanceof HTMLElement) || !ids) return;
    const same = !!pinnedSymElIds && pinnedSymElIds.join(' ') === ids.join(' ');
    pinnedSymElIds = same ? null : ids;
    for (const other of box.querySelectorAll('.sym-el-row.is-pinned')) other.classList.remove('is-pinned');
    if (!same) row.classList.add('is-pinned');
    show(pinnedSymElIds ?? ids);
  });

  // A structure switch or a changed cell drops the elements from outside the
  // panel; the boxes must not go on claiming they are drawn.
  if (symElChangedListener) document.removeEventListener(SYMMETRY_ELEMENTS_EVENT, symElChangedListener);
  symElChangedListener = () => { if (card.isConnected) syncSymmetryElementsCard(); };
  document.addEventListener(SYMMETRY_ELEMENTS_EVENT, symElChangedListener);

  syncSymmetryElementsCard();
}

/**
 * Turn the camera to look down the direction of the part the view shows (its
 * symmetry direction, in the cell drawn in), keeping the zoom, as the toolbar's
 * a, b and c do; a sideways direction keeps the cell's z upright on screen.
 * @returns {boolean} whether the camera moved
 */
function viewDownSymmetryDirection() {
  const model = symmetryElementsModel();
  const now = symmetryView();
  const part = now.kind === 'direction' ? model?.symbol?.parts?.[now.part ?? -1] : null;
  if (!part?.direction || !app?.camera) return false;
  const v = cartesianDirection(part.direction, model.lattice);
  const length = Math.hypot(v[0], v[1], v[2]);
  if (!(length > 1e-12)) return false;
  // Snap float noise to exact zeros: setViewDirection picks its up vector by
  // testing for exactly axial directions.
  const dir = v.map((c) => (Math.abs(c / length) < 1e-9 ? 0 : c / length));
  setViewDirection(dir);
  // The cell's z upright, or y looking down it (symmetryViewUp): the up the
  // screw subscripts are laid upright for.
  app.camera.up.set(...symmetryViewUp(dir));
  app.controls?.update();
  requestRender();
  return true;
}

/** A list as a sentence says it: 'A', 'A and B', 'A, B and C'. */
function listInWords(items) {
  return items.length > 2 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items.join(' and ');
}

/** One line per element a part draws: '4₂ ∥ [001]', 'm ⊥ [001]', '-1 at (½, ½, ½)'. */
function partElementLine(element) {
  if (!element.direction) return `${element.label} at ${element.locus}`;
  return `${element.label} ${element.family === 'planes' ? '⊥' : '∥'} ${formatDirection(element.direction)}`;
}

/**
 * What to draw (The symbol | Everything | Checked), the symbol's parts as
 * tiles (a click shows everything along that part's direction), and a line on
 * what is drawn.
 */
function symbolViewHtml(model, on, ticked) {
  // `ticked`: the checked entries (classes); Checked draws them, and the
  // symbol and direction views add them.
  const symbol = model.symbol;
  const parts = symbol?.parts ?? [];
  const now = symmetryView();
  const byId = new Map(model.elements.map((e) => [e.id, e]));
  const hm = escapeHtml(subscriptScrews(model.info.hm));
  const full = escapeHtml(subscriptScrews(symbol?.full ?? model.info.hm));
  const lattices = {
    P: 'primitive lattice', A: 'A-centred lattice', B: 'B-centred lattice', C: 'C-centred lattice',
    I: 'body-centred lattice', F: 'face-centred lattice', R: 'rhombohedral lattice (hexagonal axes)',
  };
  const tiles = parts.map((part, k) => {
    const label = escapeHtml(subscriptScrews(part.text));
    const where = part.direction ? escapeHtml(formatDirection(part.direction)) : '';
    if (!part.ids.length) {
      // A 1: nothing along that direction (P 1 2_1/c 1, P 3 1 m).
      const what = part.text === '1' && where ? `nothing along ${where}` : 'not found in this cell';
      return `<span class="sym-el-part is-empty" title="${escapeHtml(`${subscriptScrews(part.text)}: ${what}`)}">`
        + `<span class="sym-el-part-text">${label}</span><span class="sym-el-part-dir">${where || '—'}</span></span>`;
    }
    const lines = part.ids.map((id) => byId.get(id)).filter(Boolean).map((e) => partElementLine(e));
    const pressed = now.kind === 'direction' && now.part === k;
    // Found in part only (a cell with less symmetry than the crystal).
    const lacks = part.missing.length
      ? `\nNot in this cell: ${part.missing.map((sym) => symbolMeaning(sym)?.label ?? subscriptScrews(sym)).join(', ')}.` : '';
    // Hovering lights every copy of what the part names; only the drawn ones
    // show, so Representatives lights its one of each and Everything all of them.
    const ids = escapeHtml(part.copies.join(' '));
    if (!part.direction || !part.along.length) {
      // P-1's centre: no direction to look along.
      return `<span class="sym-el-part" data-ids="${ids}" title="${escapeHtml(`${subscriptScrews(part.text)}: ${lines.join(', ')}`)}">`
        + `<span class="sym-el-part-text">${label}</span><span class="sym-el-part-dir">centre</span></span>`;
    }
    const title = `${subscriptScrews(part.text)}: ${lines.join(', ')}.${lacks}\n${pressed
      ? 'Click to go back to the representatives.' : `Click to draw everything along ${formatDirection(part.direction)}.`}`;
    return `<button type="button" class="sym-el-part${lacks ? ' is-partial' : ''}" data-part="${k}" data-ids="${ids}" aria-pressed="${pressed}"
        title="${escapeHtml(title)}"><span class="sym-el-part-text">${label}</span><span
        class="sym-el-part-dir">${where}</span></button>`;
  }).join('');
  const letter = symbol?.lattice ?? model.info.hm[0];
  const seg = `<div class="sym-el-seg" role="group" aria-label="What to draw">
      <button type="button" class="sym-el-seg-btn" data-view="symbol" aria-pressed="${now.kind === 'symbol'}"${
  symbol?.ids?.length ? '' : ' disabled'}
        title="Representatives: one element for each part of the full symbol, the copy nearest the cell centre">Representatives</button>
      <button type="button" class="sym-el-seg-btn" data-view="all" aria-pressed="${now.kind === 'all'}"
        title="Every element in the cell">Everything</button>
      <button type="button" class="sym-el-seg-btn" data-view="checked" aria-pressed="${now.kind === 'checked'}"${
  ticked || now.kind === 'checked' ? ' title="Only the checked elements, every copy in the cell"'
    : ' disabled title="Tick single elements below first"'}>Checked${ticked ? ` (${ticked})` : ''}</button>
    </div>`;
  const plus = ticked ? ` The ${ticked} checked ${ticked === 1 ? 'element is' : 'elements are'} drawn too.` : '';
  let note = '';
  if (now.kind === 'symbol') {
    note = `${hm} in full is ${full}: one element for each part, the copy nearest the cell centre. Click a
      part for everything along its direction, or tick single elements below to add them.${plus}`;
  } else if (now.kind === 'direction') {
    const part = parts[now.part ?? -1];
    const dir = part?.direction ? formatDirection(part.direction) : '';
    // What this view leaves out, of the families on.
    const shown = model.elements.filter((e) => on[e.family]);
    const across = groupByLatticeTranslation(shown.filter((e) => e.family === 'planes'
      && !isAlongDirection(e, part.direction, model.lattice))).length;
    const crossing = groupByLatticeTranslation(shown.filter((e) => e.family === 'axes'
      && !isAlongDirection(e, part.direction, model.lattice))).length;
    // The points left out, by what they are: the inversion centres, the -4
    // points, ... - "the other -3 points" where those along it are drawn.
    const pointsOn = shown.filter((e) => e.family === 'inversion');
    const keptPoints = new Set(pointsOn.filter((e) => isAlongDirection(e, part.direction, model.lattice))
      .map((e) => e.symbol));
    const points = sortSymbols(new Set(pointsOn.filter((e) => !isAlongDirection(e, part.direction, model.lattice))
      .map((e) => e.symbol)))
      .map((sym) => (sym === '-1' ? 'the inversion centres'
        : `the ${keptPoints.has(sym) ? 'other ' : ''}${escapeHtml(symbolMeaning(sym)?.label ?? sym)} points`));
    const left = [across ? `${across} ${across === 1 ? 'plane' : 'planes'}` : '',
      crossing ? `${crossing} ${crossing === 1 ? 'axis' : 'axes'}` : ''].filter(Boolean).join(' and ');
    const out = [left ? `${left} across it` : '', listInWords(points)].filter(Boolean).join(', and ');
    note = `Along ${escapeHtml(dir)}: the axes along it and the planes that contain it, every copy in the cell;
      looked down, the International Tables' diagram.${plus}
      ${out ? `<span class="sym-el-view-left">Not drawn here: ${out}.</span>` : ''}
      <button type="button" class="sym-el-seg-btn sym-el-view-down" data-action="view-down"
        title="Turn the camera to look down ${escapeHtml(dir)}, keeping the zoom">View down ${escapeHtml(dir)}</button>`;
  } else if (now.kind === 'all') {
    // A busy cell's defaults: say what is left out and where to get it back.
    const busy = sortSymbols(new Set(busySymmetrySymbols()))
      .filter((sym) => model.elements.some((e) => e.symbol === sym && on[e.family]));
    note = busy.length
      ? `Every element in the cell, but a busy cell starts without its ${busy.map((sym) => escapeHtml(
        symbolMeaning(sym)?.label ?? sym)).join(', ')}: tick them in the key.`
      : 'Every element in the cell.';
  } else if (now.kind === 'checked') {
    note = ticked
      ? `Only the ${ticked} checked ${ticked === 1 ? 'element' : 'elements'}, every copy in the cell.`
      : 'Nothing is checked, so nothing is drawn: tick single elements below, or pick another view.';
  }
  return `<div class="sym-el-view">
      <div class="sym-el-view-bar">${seg}</div>
      ${parts.length ? `<div class="sym-el-hm" role="group" aria-label="The full symbol, part by part">
        <span class="sym-el-lattice" title="${escapeHtml(lattices[letter] ?? 'lattice')}">${escapeHtml(letter)}</span>${tiles}
      </div>` : ''}
      ${note ? `<p class="sym-asu-note sym-el-view-note">${note}</p>` : ''}
    </div>`;
}

/** The colour class of an element's list swatch (styles/symmetryPanel.css). */
function symElTint(element) {
  if (element.family === 'planes') return element.kind === 'mirror' ? 'sym-el-mirror' : 'sym-el-glide';
  return element.family === 'axes' ? 'sym-el-axis' : 'sym-el-inversion';
}

/** What the symbol means, as the key, the chips and the list rows say it. */
function meaningLine(symbol, context = {}) {
  return symbolMeaning(symbol, context)?.line ?? symbol;
}

const SYM_EL_FAMILY_SWATCH = { planes: 'sym-el-mirror', axes: 'sym-el-axis', inversion: 'sym-el-inversion' };

/**
 * "Graphical symbols of symmetry elements" (the International Tables' term),
 * which is also where kinds are switched: a group per family, its tick for
 * every symbol in it (part ticked when some are off), then one line per
 * symbol of the group - its tick, its glyph drawn from the scene's own shapes
 * and colours, a short name (the full meaning on hover) and how many of its
 * elements the view draws, of those in the cell.
 */
function symbolKeyHtml(model, on) {
  const hiddenNow = new Set(hiddenSymmetrySymbols());
  const groups = SYMMETRY_ELEMENT_FAMILIES.map((family) => {
    const members = model.elements.filter((e) => e.family === family);
    if (!members.length) return '';
    const symbols = sortSymbols(new Set(members.map((e) => e.symbol))).filter((sym) => symbolMeaning(sym));
    const isOn = (sym) => on[family] && !hiddenNow.has(sym);
    const ticked = symbols.filter(isOn).length;
    const drawnHere = members.filter((e) => isSymmetryElementDrawn(e)).length;
    const rows = symbols.map((symbol) => {
      const meaning = /** @type {any} */ (symbolMeaning(symbol, meaningContextOf(model.info)));
      const own = members.filter((e) => e.symbol === symbol);
      const drawn = own.filter((e) => isSymmetryElementDrawn(e)).length;
      const tick = isOn(symbol);
      const count = `${drawn} of ${own.length} in the cell drawn${tick && !drawn ? ' (not in this view)' : ''}`;
      return `<li><label class="sym-el-key-row${tick ? '' : ' is-off'}" data-symbol="${escapeHtml(symbol)}"
          title="${escapeHtml(`${meaning.line}\n${count}`)}"><input type="checkbox" class="sym-el-key-tick"
          data-symbol="${escapeHtml(symbol)}"${tick ? ' checked' : ''}
          aria-label="${escapeHtml(`Draw ${meaning.label}: ${meaning.short}`)}">`
        + `${symbolGlyphSvg(symbol, { className: 'sym-glyph sym-el-key-glyph', size: 28 })}`
        + `<span class="sym-el-key-symbol">${escapeHtml(meaning.label)}</span>`
        + `<span class="sym-el-key-text">${escapeHtml(meaning.short)}</span>`
        + `<span class="sym-el-key-count">${drawn}/${own.length}</span></label></li>`;
    }).join('');
    const title = SYM_EL_FAMILY_TITLES[family];
    return `<div class="sym-el-key-family" data-family="${family}">
        <label class="sym-asu-check"><input type="checkbox" class="sym-el-family-tick" data-family="${family}"${
  ticked === symbols.length ? ' checked' : ''}${ticked && ticked < symbols.length ? ' data-mixed="true"' : ''}
          aria-label="${escapeHtml(`Draw every kind of ${title.toLowerCase()}`)}"><span
          class="sym-el-swatch ${SYM_EL_FAMILY_SWATCH[family]}" aria-hidden="true"></span>${escapeHtml(title)}</label>
        <span class="sym-el-count">${drawnHere} drawn</span>
      </div>
      <ul class="sym-el-key-list">${rows}</ul>`;
  }).join('');
  const rules = [];
  if (model.elements.some((e) => e.family === 'axes' && e.screw)) rules.push(SCREW_RULE);
  if (model.elements.some((e) => e.family === 'planes')) rules.push(PLANE_RULE);
  return `<details class="sym-el-key"${getPanelPref('symmetryKeyOpen') ? ' open' : ''}>
      <summary>Graphical symbols of symmetry elements</summary>
      <p class="sym-asu-note sym-el-key-intro">Tick what to draw; hover a symbol to find it in 3D. Symbols as
        in the International Tables (Vol. A, 2.1.2), set in 3D: axes where they leave the cell, plane outlines
        drawn edge by edge as the Tables draw a plane seen edge-on.</p>
      ${groups}
      ${rules.length ? `<details class="sym-el-rules"><summary>How to read screw axes and plane outlines</summary>
        ${rules.map((rule) => `<p class="sym-asu-note sym-el-key-rule">${escapeHtml(rule)}</p>`).join('')}
      </details>` : ''}
    </details>`;
}

const SYM_EL_FAMILY_NOUNS = {
  planes: ['plane', 'planes'], axes: ['axis', 'axes'], inversion: ['point', 'points'],
};

/**
 * Where a set of positions is written as "name=value[, name=value]" with
 * the same names ("z=0", "z=½"; "x=0, y=½"), the names once and the values:
 * { label: 'x, y', values: ['0, ½', ...] }. Otherwise no label and each
 * position as it is ("x, -x+1, ½", "(½, ½, ½)").
 * @param {string[]} positions
 */
function factorPositions(positions) {
  const split = positions.map((pos) => pos.split(/,\s*/).map((term) => term.match(/^([^=]+)=(.+)$/)));
  const names = split[0]?.every(Boolean) ? split[0].map((m) => m?.[1]).join(', ') : null;
  const same = names && split.every((terms) => terms.every(Boolean) && terms.map((m) => m?.[1]).join(', ') === names);
  return same
    ? { label: names, values: split.map((terms) => terms.map((m) => m?.[2]).join(', ')) }
    : { label: '', values: positions };
}

/**
 * "Pick single elements": a line per symbol and orientation ("n ⊥ [100]"),
 * its positions in the cell as toggles ("x = ¼ ¾"). Hover a line or a
 * position to find it in 3D, click a line to keep it lit; tick a line (all
 * its positions) or a position, and Checked draws just those.
 */
function picksHtml(model, checked, ticked, pinnedKey) {
  const byId = new Map(model.elements.map((e) => [e.id, e]));
  const counts = [];
  const sections = SYMMETRY_ELEMENT_FAMILIES.map((family) => {
    const members = model.elements.filter((e) => e.family === family);
    if (!members.length) return '';
    const classes = groupByLatticeTranslation(members);
    const [one, many] = SYM_EL_FAMILY_NOUNS[family];
    counts.push(`${classes.length} ${classes.length === 1 ? one : many}`);
    /** @type {Map<string, {e: any, orientation: string, classes: any[]}>} */
    const lines = new Map();
    for (const c of classes) {
      const e = c.representative;
      const rest = e.text.slice(e.label.length).trim();
      const orientation = rest.startsWith('at ') ? '' : rest.slice(0, rest.lastIndexOf(' at ')).trim();
      const key = `${e.symbol}|${orientation}`;
      if (!lines.has(key)) lines.set(key, { e, orientation, classes: [] });
      lines.get(key)?.classes.push(c);
    }
    // Counted alike: positions listed, positions with something drawn; the
    // copies (an element on a face, edge or corner is drawn at each) apart.
    const copies = members.filter((e) => isSymmetryElementDrawn(e)).length;
    const drawn = classes.filter((c) => c.ids.some((id) => isSymmetryElementDrawn(byId.get(id)))).length;
    const items = [...lines.entries()].map(([key, { e, orientation, classes: on }]) => {
      const { label, values } = factorPositions(on.map((c) => c.representative.locus));
      // The positions sit on a grid whose cells fit the line's widest value:
      // a fraction (¼), a pair (¼, ¾), a point ((½, ½, ½)) or a longer locus.
      const longest = Math.max(...values.map((v) => [...v].length));
      const cell = longest <= 2 ? 's' : longest <= 5 ? 'm' : longest <= 9 ? 'l' : 'xl';
      const isDrawn = (c) => c.ids.some((id) => isSymmetryElementDrawn(byId.get(id)));
      const pills = on.map((c, k) => {
        const rep = c.representative;
        const tick = checked.has(c.classKey);
        // A double glide e names both its glides.
        const glides = rep.kind === 'glide' ? (rep.glides ?? [rep.glide]) : [];
        const glide = glides.length ? `${glides.length > 1 ? 'glides' : 'glide'} ${glides.map((g) => `(${
          g.map((v) => formatFraction(v, { unicode: false })).join(', ')})`).join(' and ')}\n` : '';
        const copies = c.ids.length > 1 ? ` (${c.ids.length} copies in the cell)` : '';
        const title = `${rep.text}${copies}\n${glide}${rep.operations.join('\n')}\nClick to ${tick ? 'untick' : 'tick'} it.`;
        return `<button type="button" class="sym-el-pos${isDrawn(c) ? '' : ' is-hidden'}"
            data-class="${escapeHtml(c.classKey)}" data-ids="${escapeHtml(c.ids.join(' '))}" aria-pressed="${tick}"
            title="${escapeHtml(title)}">${escapeHtml(values[k])}</button>`;
      }).join('');
      const ids = on.flatMap((c) => c.ids);
      const off = on.some(isDrawn) ? '' : ' is-hidden';
      const pin = !off && pinnedKey === ids.join(' ') ? ' is-pinned' : '';
      const ticks = on.filter((c) => checked.has(c.classKey)).length;
      const where = [orientation, label ? `${label} =` : ''].filter(Boolean).join(' ');
      const name = `${e.label}${orientation ? ` ${orientation}` : ''}`;
      return `<li class="sym-el-item${off}" data-line="${escapeHtml(key)}"><input type="checkbox"
          class="sym-el-pick sym-el-line-tick" data-classes="${escapeHtml(on.map((c) => c.classKey).join(' '))}"${
  ticks === on.length ? ' checked' : ''}${ticks && ticks < on.length ? ' data-mixed="true"' : ''}
          aria-label="${escapeHtml(`Pick every ${name}`)}" title="Tick every position; Checked draws just the ticked ones"><button
          type="button" class="sym-el-row${off}${pin}" data-ids="${escapeHtml(ids.join(' '))}"
          title="${escapeHtml(`${meaningLine(e.symbol, meaningContextOf(model.info))}\nHover to find ${on.length === 1 ? 'it' : 'them'}, click to keep ${
  on.length === 1 ? 'it' : 'them'} lit.`)}"><span class="sym-el-swatch ${symElTint(e)}" aria-hidden="true"></span><span
          class="sym-el-symbol">${escapeHtml(e.label)}</span><span class="sym-el-locus">${escapeHtml(where)}</span></button><span
          class="sym-el-positions" data-cell="${cell}">${pills}</span></li>`;
    }).join('');
    return `<div class="sym-el-group" data-family="${family}">
        <div class="sym-el-group-title"><span>${escapeHtml(SYM_EL_FAMILY_TITLES[family])}</span>
          <span class="sym-el-count" title="${escapeHtml(`${drawn} of the ${classes.length} positions listed are drawn${
  copies > drawn ? `, as ${copies} copies: an element on a face, edge or corner of the cell is drawn at each` : ''}.`)}">${
  classes.length} listed · ${drawn} drawn</span></div>
        <ul class="sym-el-list">${items}</ul>
      </div>`;
  }).join('');
  return `<details class="sym-el-key sym-el-picks"${getPanelPref('symmetryPicksOpen') ? ' open' : ''}>
      <summary>Pick single elements (${counts.join(', ')})</summary>
      <p class="sym-asu-note sym-el-picks-intro">Hover a line or a position to find it in 3D, click a line to keep
        it lit. Tick lines or positions, then <strong>Checked</strong> draws just those.</p>
      ${ticked ? `<p class="sym-el-pickbar"><span class="sym-el-pickcount">${ticked} checked</span>
        <button type="button" class="sym-el-link" data-action="uncheck">Clear</button></p>` : ''}
      <div class="sym-el-scroll">${sections}</div>
    </details>`;
}

/** Something to find the focused control by again after the list is rebuilt. */
function focusKeyOf(el, box) {
  if (!(el instanceof HTMLElement) || !box.contains(el)) return null;
  const esc = (v) => CSS.escape(v ?? '');
  if (el.classList.contains('sym-el-line-tick')) return `.sym-el-line-tick[data-classes="${esc(el.dataset.classes)}"]`;
  if (el.classList.contains('sym-el-pos')) return `.sym-el-pos[data-class="${esc(el.dataset.class)}"]`;
  if (el.classList.contains('sym-el-key-tick')) return `.sym-el-key-tick[data-symbol="${esc(el.dataset.symbol)}"]`;
  if (el.classList.contains('sym-el-family-tick')) return `.sym-el-family-tick[data-family="${esc(el.dataset.family)}"]`;
  if (el.dataset.view) return `[data-view="${el.dataset.view}"]`;
  if (el.dataset.part) return `.sym-el-part[data-part="${el.dataset.part}"]`;
  if (el.dataset.action === 'view-down') return '[data-action="view-down"]';
  if (el.classList.contains('sym-el-row')) return `.sym-el-row[data-ids="${CSS.escape(el.dataset.ids ?? '')}"]`;
  if (el.tagName === 'SUMMARY') {
    if (el.parentElement?.classList.contains('sym-el-picks')) return '.sym-el-picks > summary';
    if (el.parentElement?.classList.contains('sym-el-rules')) return '.sym-el-rules > summary';
    return '.sym-el-key:not(.sym-el-picks) > summary';
  }
  return null;
}

/** Checkboxes, key and list, read back from what the renderer holds. */
function syncSymmetryElementsCard() {
  const model = symmetryElementsModel();
  const on = symmetryElementFamilies();
  // The button says what the elements are: "Hide" while they are drawn (or
  // held stale with a family on - the note under it offers Recompute).
  const showBtn = document.getElementById('symElShowBtn');
  if (showBtn) {
    const shownNow = !!model && SYMMETRY_ELEMENT_FAMILIES.some((family) => on[family]);
    showBtn.textContent = shownNow ? 'Hide Symmetry Elements' : 'Show Symmetry Elements';
    showBtn.classList.toggle('sym-btn-active', shownNow);
    showBtn.setAttribute('aria-pressed', String(shownNow));
  }
  const legendCheck = /** @type {HTMLInputElement | null} */ (document.getElementById('symElLegendChk'));
  if (legendCheck) legendCheck.checked = isSymmetryLegendEnabled();
  const box = document.getElementById('symElResult');
  if (!box) return;
  const shown = SYMMETRY_ELEMENT_FAMILIES.filter((family) => on[family]);
  // Stale (the atoms changed since): nothing is drawn, the note says why and
  // offers Recompute, and the list waits - hidden, not cleared - in case the
  // atoms come back.
  const stale = !!model && shown.length > 0 && isSymmetryElementsStale();
  const staleNote = document.getElementById('symElStale');
  if (staleNote) staleNote.hidden = !stale;
  if (!model || !shown.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  if (stale) {
    box.hidden = true;
    return;
  }

  const { elements, info } = model;
  const cellName = info.cell ? `this cell (${escapeHtml(info.cell.description)})` : 'conventional cell';
  const where = `${escapeHtml(subscriptScrews(info.hm))} (${info.number}), ${cellName}, tolerance ${info.tolerance} Å`;
  // Drawn in the cell on screen: its axes are not the tables', so say whose
  // the directions, positions and letters are.
  // In rhombohedral axes, or a supercell of a cell in them (rhombohedralDivisions).
  const rhombohedral = !!info.cell?.rhombohedral;
  const tablesRhombohedral = 'as the International Tables give them in rhombohedral axes (the symbol\'s'
    + ' letters refer to hexagonal axes: a c glide in it, ½c there, is ½(a+b+c) here, an n).';
  const letters = {
    own: rhombohedral
      ? `so are the glide letters, ${tablesRhombohedral}`
      : info.cell?.setting === 'same'
        ? 'so are the glide letters (it is a conventional cell of the group).'
        : 'so are the glide letters (it is the conventional cell in another setting).',
    reduced: rhombohedral
      ? `the glide letters are those of the rhombohedral cell, read with this cell's axes, ${tablesRhombohedral}`
      : 'the glide letters are those of the conventional cell, read with this cell\'s axes.',
    conventional: 'the glide letters are those of the conventional cell.',
    cell: 'so are the glide letters, which may differ from the tables.',
  }[info.cell?.letters ?? 'cell'];
  const partial = info.cell?.partial;
  const lacking = partial?.parts.length
    ? `${partial.parts.map((part) => `the ${part.missing.map((sym) => escapeHtml(symbolMeaning(sym)?.label
      ?? subscriptScrews(sym))).join('/')} of ${escapeHtml(formatDirection(part.direction))}`).join(', ')} and other elements`
    : 'some of its elements';
  // A conventional cell of the group, drawn in without asking: one note says
  // so (and, below, whether it was symmetrised), and moyo's symmetrised
  // standard cell is one click away.
  const ofGroup = !!info.cell?.conventionalOfGroup && !partial;
  const cellNote = info.cell && !ofGroup
    ? `<p class="sym-asu-note sym-el-cell-note">Drawn in the cell on screen: directions and positions are
      in its axes; ${letters}</p>${partial ? `<div class="sym-el-partial">
      <p class="sym-asu-note sym-el-partial-note">This cell has less symmetry than the crystal: only ${partial.have} of
        the ${partial.need} rotations of ${escapeHtml(subscriptScrews(info.hm))} fit its lattice, so ${lacking}
        cannot be drawn in it.</p>
      <button type="button" class="calcButton" data-action="make-conventional"
        title="Add the conventional cell as a new structure and draw every element in it">Make the conventional cell</button>
    </div>` : ''}`
    : '';
  // Off its exact symmetry: the elements are the symmetrised structure's
  // (symmetryElementsInCell's Symmetrisation); how far, on hover.
  const off = info.symmetrised;
  const angstrom = (x) => `${Number(x.toPrecision(2))} Å`;
  const offBy = off ? [
    off.atoms > 1e-8 ? `the symmetry operations miss the atoms by up to ${angstrom(off.atoms)}` : '',
    off.translations > 1e-8 ? `the operations were moved by up to ${angstrom(off.translations)} to an exact group` : '',
    off.lattice > 1e-8 ? `the cell is up to ${angstrom(off.lattice)} off one its rotations keep exactly` : '',
  ].filter(Boolean).join('; ') : '';
  const offTitle = offBy ? ` title="${escapeHtml(`${offBy[0].toUpperCase()}${offBy.slice(1)}.`)}"` : '';
  const symmetrisedNote = off && !ofGroup
    ? `<p class="sym-asu-note sym-el-symmetrised-note"${offTitle}>Slightly
      off its exact symmetry (relaxed or rounded): the elements are drawn for the symmetrised structure, within the
      tolerance ${info.tolerance} Å.</p>`
    : '';
  const standardNote = ofGroup
    ? `<div class="sym-el-standard">
      <p class="sym-asu-note sym-el-standard-note${off ? ' sym-el-symmetrised-note' : ''}"${off ? offTitle : ''}>Drawn
        in this cell, a conventional cell of ${escapeHtml(subscriptScrews(info.hm))}.${off ? ` It is slightly off its
        exact symmetry (relaxed or rounded), so the elements are those of the symmetrised structure (tolerance
        ${info.tolerance} Å).` : ''}</p>
      <p class="sym-asu-note sym-el-standard-row"><button type="button" class="calcButton" data-action="make-conventional"
        title="Add the symmetrised standard cell as a new structure and draw the elements in it">Make the conventional
        cell</button> adds the symmetrised standard cell as a new structure.</p>
    </div>` : '';
  if (!elements.length) {
    box.innerHTML = `<p class="sym-asu-note sym-el-none">${where}: nothing to draw — no symmetry
      element besides the identity and the lattice translations.</p>`;
    box.hidden = false;
    return;
  }

  // The list is rebuilt on every change; keep the reader's place in it.
  const scrollTop = box.querySelector('.sym-el-scroll')?.scrollTop ?? 0;
  const focusKey = focusKeyOf(document.activeElement, box);

  const checked = new Set(checkedSymmetryElements());
  // A pin on a line that has just gone off screen goes with it.
  if (pinnedSymElIds) {
    const pinned = new Set(pinnedSymElIds);
    if (!elements.some((e) => pinned.has(e.id) && isSymmetryElementDrawn(e))) {
      pinnedSymElIds = null;
      highlightSymmetryElements(null);
    }
  }
  const pinnedKey = pinnedSymElIds?.join(' ') ?? null;
  const ticked = new Set(elements.filter((e) => checked.has(e.classKey)).map((e) => e.classKey)).size;
  box.innerHTML = `
    <p class="sym-asu-note sym-el-where">${where}.</p>
    ${symbolViewHtml(model, on, ticked)}
    ${symmetrisedNote}
    ${standardNote}
    ${cellNote}
    ${symbolKeyHtml(model, on)}
    ${picksHtml(model, checked, ticked, pinnedKey)}`;
  // A family or a line partly ticked.
  for (const input of box.querySelectorAll('input[data-mixed="true"]')) {
    /** @type {HTMLInputElement} */ (input).indeterminate = true;
  }
  box.hidden = false;
  const scroller = box.querySelector('.sym-el-scroll');
  if (scroller) scroller.scrollTop = scrollTop;
  if (focusKey) /** @type {HTMLElement | null} */ (box.querySelector(focusKey))?.focus({ preventScroll: true });
}

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

// AFLOW anonymous formula from per-element atom counts given in the label's
// element order (alphabetical, the same order as the Wyckoff groups and the
// ":C-N" suffix): stoichiometry reduced by its gcd, labelled A, B, C... with
// a count of 1 written as nothing (Al2O3 -> "A2B3", TiO2 = O2Ti -> "A2B",
// C11N4 -> "A11B4"). The counts are NOT sorted: letter i is element i.
function anonymousFormula(counts) {
  if (!counts.length) return '';
  const g = counts.reduce((acc, c) => gcd(acc, c));
  return counts
    .map((c, i) => String.fromCharCode(65 + i) + (c / g > 1 ? c / g : ''))
    .join('');
}

// Build the protostructure (AFLOW prototype) label:
//   "{anonymous formula}_{Pearson}_{spg number}_{wyckoffs per element}:{elements}"
// e.g. "A2B3_hR10_167_1c_1e:Al-O".
//
// The number in front of a Wyckoff letter is NOT the site multiplicity — it is
// how many DISTINCT orbits of that element sit on that letter, and it is always
// written, including when it is 1. So `orbits` (moyo's crystallographic orbits,
// one representative atom index per orbit) is what gets counted here, never the
// raw per-atom Wyckoff list.
//
// `elements` is the per-atom element list of the input cell, parallel to
// `result.orbits` / `result.wyckoffs`. The anonymous formula is counted on that
// cell too (any cell of the crystal has the same reduced stoichiometry), per
// element in the label's alphabetical order.
function buildProtostructureLabel(result, elements) {
  const reps = [...new Set(result.orbits)]; // one representative atom per orbit
  const lettersByElement = new Map();
  for (const i of reps) {
    const el = elements[i];
    if (!lettersByElement.has(el)) lettersByElement.set(el, []);
    lettersByElement.get(el).push(result.wyckoffs[i]);
  }

  const sortedElements = [...lettersByElement.keys()].sort();
  const wyckParts = sortedElements.map(el => {
    const perLetter = new Map();
    for (const letter of lettersByElement.get(el)) {
      perLetter.set(letter, (perLetter.get(letter) || 0) + 1);
    }
    return [...perLetter.keys()].sort()
      .map(letter => `${perLetter.get(letter)}${letter}`)
      .join('');
  });

  const anon = anonymousFormula(sortedElements.map(el => elements.filter(e => e === el).length));
  const pearson = result.pearson_symbol || '';

  return `${anon}_${pearson}_${result.number}_${wyckParts.join('_')}:${sortedElements.join('-')}`;
}

// Fill the panel's result block: space group (linked to symdata), Hall symbol,
// Pearson symbol and protostructure label. No-op when the panel is not built.
function renderSymmetryResult(result) {
  const box = document.getElementById('symResult');
  if (!box) return;

  const hall = hallEntry(result.hall_number);
  const url = hall ? symdataHallUrl(hall.symbol) : null;
  const link = (text) => (url
    ? `<a class="sym-link" href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`
    : text);

  // moyo writes the HM symbol with spaces ("P m m m"); the usual display form
  // is unspaced.
  const hm = String(result.spg_symbol).replace(/\s+/g, '');

  box.innerHTML = `
    <div class="sym-spg">
      <span class="sym-spg-symbol">${link(hm)}</span>
    </div>
    <dl class="sym-kv">
      <dt>Hall</dt><dd class="sym-mono">${hall ? link(hall.symbol) : '—'}</dd>
      <dt>Number</dt><dd class="sym-mono">${result.spg_number}</dd>
    </dl>
    <div class="sym-proto">
      <span class="sym-proto-label">Protostructure</span>
      <span class="sym-mono sym-proto-value">${result.protostructure}</span>
    </div>`;
  box.hidden = false;
}

// Whether the selected structure already IS in moyo's conventional setting, in
// which case the wedge can be drawn straight onto it.
//
// Checked on the SYMMETRY OPERATIONS as well as the lattice. An origin shift
// leaves the lattice identical while moving every atom, and the asymmetric unit
// is defined relative to the conventional cell's own origin — so a lattice-only
// test would pass a structure whose wedge lands in the right box against the
// wrong atoms, which is exactly the kind of quietly-wrong picture this
// feature must not produce. The wedge is a fundamental domain of the group, so
// "the structure's own operations are the standard cell's" is exactly the
// condition under which it is right.
//
// Not the sites: moyo's standardisation is not idempotent. Run on 2H-MoS2's
// conventional cell it returns the same cell with z -> -z (Mo on 2d instead of
// 2c — an equally standard description of the same crystal, same group), and
// a site comparison then failed on every click, committing another sym_conv_
// copy each time — including straight after Conv. Cell.
//
// Deliberately errs towards saying "no": a false negative costs one extra
// symmetrised structure, which is visible and harmless, while a false
// positive is a misplaced wedge.
function isConventionalCellDisplayed(result, structure, tolerance) {
  if (!structure || !latticesMatch(result.lattice, structure.lattice)) return false;
  if ((structure.atoms?.length ?? 0) !== result.positions.length) return false;

  let standard;
  try {
    const numbers = result.elements.map((el) => PT_INVERTED[el]);
    const cell = { positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers };
    standard = analyze_cell(JSON.stringify(cell), tolerance, 'Standard').operations ?? [];
  } catch {
    return false;
  }
  const own = result.operations ?? [];
  if (own.length !== standard.length) return false;

  // Both lists come from moyo in the same (column-major) layout, so rotations
  // compare as they are; translations only modulo a lattice vector, and moyo
  // is free to list the operations in any order.
  return standard.every((op) => own.some((mine) =>
    op.rotation.every((v, k) => v === mine.rotation[k])
    && op.translation.every((v, axis) => {
      const delta = v - mine.translation[axis];
      return Math.abs(delta - Math.round(delta)) <= 1e-6;
    })));
}

// The asymmetric-unit conditions are inequalities, so the strings genuinely
// contain "<" and ">" ("x<=1/2 [y<=0]") and cannot go near innerHTML unescaped.
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Fill the asymmetric-unit block: how much of the cell the wedge is, and the
// two condition strings behind it — the full asymmetric unit, and the
// shape-only one that is what actually gets drawn (see asuGeometry.js for why
// they differ and why only the second is drawable).
function renderAsuResult(asu, hallNumber) {
  const box = document.getElementById('asuResult');
  if (!box) return;

  // Which of the 530 settings this wedge came from. Recorded because the
  // setting is what decides the wedge and it is not otherwise recoverable
  // from the panel: Fd-3m's two origin choices give genuinely different
  // asymmetric units (525 wants y<=1/8, 526 wants y<=0).
  box.dataset.hallNumber = String(hallNumber);

  // Taken from the polyhedron that was just built, not from the dataset's
  // symop count, so the number describes the shape on screen. That the two
  // always agree is the invariant checked across all 530 settings by
  // tools/browsertest/tests/asymmetricunit.test.js.
  const denominator = Math.round(1 / asu.volumeFraction);

  // A fallback, not the normal path: the button symmetrises to the
  // conventional cell before drawing, so the wedge and the cell on screen are
  // normally the same frame and no box is needed. This covers the case where
  // that transform did not take — the wedge is then still correct, but it is
  // correct about a cell that is not the one on screen, and saying nothing
  // would make it look misplaced instead of merely elsewhere.
  const boxNote = asymmetricUnitNeedsCellBox()
    ? `<p class="sym-asu-note sym-asu-cellbox-note">Drawn in the conventional cell, which is not the
         cell on screen — the thin outline is that conventional cell.</p>`
    : '';
  // The conditions below are the tables' own; the wedge on screen may be a
  // lattice translation of them (moved into the cell — render/AsymmetricUnitModule.js).
  const shift = asymmetricUnitShift();
  const shiftNote = shift.some((v) => v !== 0)
    ? `<p class="sym-asu-note sym-asu-shift-note">Shown shifted by (${shift.join(', ')}) into the cell —
         a lattice translation, so the same asymmetric unit.</p>`
    : '';
  const note = boxNote + shiftNote;

  box.innerHTML = `
    <dl class="sym-kv">
      <dt>Volume</dt><dd class="sym-mono">1/${denominator} of the cell</dd>
      <dt>Faces</dt><dd class="sym-mono">${asu.polyhedron.faces.length}</dd>
    </dl>
    <div class="sym-asu-block">
      <span class="sym-asu-label">Asymmetric unit</span>
      <span class="sym-mono sym-asu-conditions">${escapeHtml(asu.conditions)}</span>
    </div>
    <div class="sym-asu-block">
      <span class="sym-asu-label">Shape only (drawn)</span>
      <span class="sym-mono sym-asu-conditions">${escapeHtml(asu.shapeConditions)}</span>
    </div>
    ${note}`;
  box.hidden = false;
}

/** The Symmetry window's reading of a structure (and the host's get_symmetry / symmetrize). Call ensureMoyoReady() first. */
/** The Symmetry window's Wyckoff button, labelled for the selected structure's mode (if built). */
function syncWyckoffButton() {
  const wyckoffBtn = document.getElementById('getWyckoffBtn');
  if (!wyckoffBtn) return;
  const active = isWyckoffModeActive(fileBrowser.selectedStructure);
  wyckoffBtn.textContent = active
    ? 'Disable Wyckoff Editor'
    : 'Enable Wyckoff Editor';
  wyckoffBtn.classList.toggle('sym-wyckoff-on', active); // symmetryPanel.css
}

/**
 * Lock `structure` to its symmetry at `tolerance` (the Wyckoff editor): edits,
 * relaxations and MD then keep the space group. The Symmetry window's Enable
 * button and the host's symmetry-constrained jobs. Throws (moyo) without
 * locking anything; returns the symmetry the lock was built from.
 */
export async function enableWyckoffEditor(structure, tolerance) {
  const result = callMoyo('getSymmetryInfo', tolerance, structure);
  await activateWyckoffMode(structure, tolerance);
  // The Modify panel's body differs by mode (orbit rows vs atom rows): close it,
  // it reopens in the right mode on the next click of the ✎ button.
  removePanel('modifyStructure');
  renderComposition('open');
  syncWyckoffButton();
  refreshBackendTheme();
  return result;
}

export function callMoyo(calcType="getSymmetryInfo", tolerance=defaultSymprec(), structure = fileBrowser.selectedStructure) {
  // Display-only strings or a freshly-computed primitive/conventional cell with
  // no back-reference to original atom indices — unlike SymmetryEditModule.js's
  // Wyckoff editing, which mutates structure.atoms by raw index. The hidden-atom
  // filtering and moyo call live in moyoDataset().
  const { dataset: result, elements } = moyoDataset(structure, tolerance);
  const protostructure = buildProtostructureLabel(result, elements);
  const info = {
    spg_symbol: result.hm_symbol,
    spg_number: result.number,
    hall_number: result.hall_number,
    pearson: result.pearson_symbol,
    protostructure,
    wyckoffs: result.wyckoffs,
  };

  if (calcType === "getSymmetryInfo"){
      return info;
  }
  else if (calcType === "getPrimUnit"){
      const flat = result.prim_std_cell.lattice.basis;
      const lattice3x3 = [flat.slice(0,3), flat.slice(3,6), flat.slice(6,9)];
      const primElements = result.prim_std_cell.numbers.map(el => PT[el]);
      return {...info, lattice:lattice3x3, positions:result.prim_std_cell.positions, elements:primElements};
  }
  else if (calcType === "getConvUnit"){
      const flat = result.std_cell.lattice.basis;
      const lattice3x3 = [flat.slice(0,3), flat.slice(3,6), flat.slice(6,9)];
      const convElements = result.std_cell.numbers.map(el => PT[el]);
      // `operations` are the input cell's own, for isConventionalCellDisplayed;
      // `std_rotation` takes its Cartesian frame to the conventional cell's
      // (conventionalTransform, for drawing in the input cell).
      // `std_linear` and `std_origin_shift` place moyo's standard cell
      // (x_std = (std_linear)^-T (x - std_origin_shift)): cellFrame.
      return {...info, lattice:lattice3x3, positions:result.std_cell.positions, elements:convElements,
        operations:result.operations, std_rotation:result.std_rotation_matrix,
        std_linear:result.std_linear, std_origin_shift:result.std_origin_shift};
  }
  else {
      console.warn("Unknown calculation type!");
  }
}



/**
 * Build a StructureContainer for a symmetrised (primitive/conventional) cell,
 * WITHOUT registering it in the file browser. The caller owns registration
 * (a Files-table row + structureShip push) or, for widget mode, attaches
 * remapped spins first. Positions are wrapped into [0,1) here.
 *
 * @param {string} fileName
 * @param {number[][]} positions fractional
 * @param {number[][]} lattice rows a,b,c (Cartesian)
 * @param {string[]} elements per-atom
 * @returns {any} StructureContainer with one structure
 */
export function buildSymmetrisedContainer(fileName, positions, lattice, elements) {
  const atoms = [];
  const container = new StructureContainer({ fileName });
  const normPositions = positions.map(p => p.map(normalizeFractional));
  normPositions.forEach((pos, i) => {
    atoms.push(new Atom({
      position: pos,
      element: elements[i],
      uuid: generateID([elements[i]])
    }));
  });
  const periodic = runPeriodicWrapped({ hash: "None", wrapped: {} }, normPositions, elements, lattice);
  const structure = new Structure({
    elements: elements,
    uniqueElements: [...new Set(elements)],
    lattice: lattice,
    atoms: atoms,
    periodic: periodic,
  });
  container.appendFrame(structure);
  return container;
}

/**
 * Register a standardised cell as a new, selected row: the Prim./Conv. Cell
 * buttons, "Make the conventional cell" (symmetry elements, asymmetric unit)
 * and the host's symmetrize. Made from a structure locked in the Wyckoff
 * editor, the new row is locked too, at the same tolerance, so selecting it
 * does not drop out of Wyckoff mode.
 */
export function newContainerFromSymmetrisation(primConv,positions,lattice,elements){
  const source = fileBrowser.selectedStructure;
  const lockTolerance = isWyckoffModeActive(source) ? (source.symmetry?.tolerance ?? defaultSymprec()) : null;
  const fileName = `sym_${primConv}_${structureShip.container[fileBrowser.selectedRowIndex].fileName}`;
  const container = buildSymmetrisedContainer(fileName, positions, lattice, elements);
  structureShip.container.push(container)
  const row = createRow({ name: fileName, traj: container.structures.length, step: container.structures.length });
  filesTableBody()?.appendChild(row);
  fileBrowser.fileData.push({ name: fileName, traj: container.structures.length, step: container.structures.length });
  selectLastAddedRow();
  if (lockTolerance !== null) {
    const copy = fileBrowser.selectedStructure;
    enableWyckoffEditor(copy, lockTolerance).catch((error) => {
      const status = document.getElementById('calcResult');
      if (status) status.textContent = `The new cell could not be locked: ${describeMoyoFailure(error, lockTolerance)}`;
      syncWyckoffButton();
    });
  }
  return container;
  }
