// symmetryInputs.js
//
// What a symmetry analysis read from a structure: the species, which atoms are
// hidden, and the fractional positions of the others - moyo skips hidden atoms
// (ui/BackendPanel/MoyoWASM.js moyoDataset). The two overlays drawn from an
// analysis - the asymmetric-unit wedge (AsymmetricUnitModule.js) and the
// symmetry elements (SymmetryElementsModule.js) - keep these from the moment
// moyo ran and compare them with the structure on screen, so that once atoms
// are moved, deleted, added, hidden or shown they stop drawing a symmetry that
// may no longer be true. The cell is their own check (a changed cell drops
// them); this is everything else moyo saw.
//
// Cheap enough to run every playback frame: the comparison stops at the first
// atom that differs (on a moving trajectory, the first one), reads a deferred
// frame's position column instead of materialising its atoms
// (model/materializeFrame.js) and allocates nothing. A position is compared
// modulo a lattice translation - wrapping an atom back into the cell changes
// no symmetry - and to POSITION_TOL, so an undo, or a trajectory back on the
// frame that was analysed, matches again exactly.

import { peekAtoms, pendingFramePositions } from '../model/materializeFrame.js';

/**
 * Fired by either overlay when the atoms stop (or start again) being the ones
 * its symmetry was found for. The Symmetry window re-reads its cards.
 */
export const SYMMETRY_STALE_EVENT = 'crysviz:symmetry-stale';

/** Fractional; far below any tolerance moyo is run at. */
const POSITION_TOL = 1e-6;

/**
 * @typedef {{count: number, species: string[], hidden: Uint8Array, hiddenCount: number,
 *   frac: Float64Array}} SymmetryInputs
 */

/**
 * The inputs of a symmetry analysis of `structure` as it is now. With `into`,
 * written into that record (its arrays reused when the atom count is the same).
 * @param {any} structure
 * @param {SymmetryInputs | null} [into]
 * @returns {SymmetryInputs}
 */
export function symmetryInputs(structure, into = null) {
  const atoms = peekAtoms(structure) ?? [];
  const column = pendingFramePositions(structure);
  const species = structure?.elements ?? [];
  const n = atoms.length;
  const out = into ?? /** @type {SymmetryInputs} */ ({});
  if (out.count !== n || !out.frac) {
    out.count = n;
    out.species = new Array(n);
    out.hidden = new Uint8Array(n);
    out.frac = new Float64Array(3 * n);
  }
  let hiddenCount = 0;
  for (let i = 0; i < n; i += 1) {
    out.species[i] = species[i];
    const hidden = atoms[i]?.hidden ? 1 : 0;
    out.hidden[i] = hidden;
    hiddenCount += hidden;
    const p = column ? null : atoms[i]?.position;
    for (let k = 0; k < 3; k += 1) out.frac[3 * i + k] = column ? column[3 * i + k] : (p?.[k] ?? NaN);
  }
  out.hiddenCount = hiddenCount;
  return out;
}

/** Whether the structure still has exactly these inputs. Stops at the first difference. */
function sameInputs(inputs, structure) {
  const atoms = peekAtoms(structure);
  const n = atoms?.length ?? 0;
  if (n !== inputs.count) return false;
  const column = pendingFramePositions(structure);
  const species = structure.elements ?? [];
  const { frac, hidden } = inputs;
  for (let i = 0; i < n; i += 1) {
    const isHidden = atoms[i]?.hidden ? 1 : 0;
    if (isHidden !== hidden[i]) return false;
    if (isHidden) continue; // moyo never saw it: where it is or what it is does not matter
    const p = column ? null : atoms[i]?.position;
    for (let k = 0; k < 3; k += 1) {
      let d = (column ? column[3 * i + k] : p?.[k]) - frac[3 * i + k];
      d -= Math.round(d);
      if (!(Math.abs(d) <= POSITION_TOL)) return false;
    }
    if (species[i] !== inputs.species[i]) return false;
  }
  return true;
}

/** Whether any atom is hidden now. */
function anyHidden(structure) {
  const atoms = peekAtoms(structure) ?? [];
  for (let i = 0; i < atoms.length; i += 1) if (atoms[i]?.hidden) return true;
  return false;
}

/**
 * Whether the atoms of `structure` are no longer those `inputs` recorded, so a
 * symmetry found from them may not hold any more.
 *
 * Under the Wyckoff editor's lock the answer is no, whatever moved: the editor
 * moves, adds and removes atoms only as the locked operations allow, so the
 * inputs follow the atoms (as the overlays follow the cell through a Wyckoff
 * strain). Hiding atoms is not the editor's doing, so a structure with hidden
 * atoms is compared as any other.
 *
 * @param {SymmetryInputs | null | undefined} inputs
 * @param {any} structure
 * @returns {boolean}
 */
export function symmetryInputsChanged(inputs, structure) {
  if (!inputs || !structure) return false;
  if (sameInputs(inputs, structure)) return false;
  if (structure.symmetry?.mode === 'wyckoff' && inputs.hiddenCount === 0 && !anyHidden(structure)) {
    symmetryInputs(structure, inputs);
    return false;
  }
  return true;
}
