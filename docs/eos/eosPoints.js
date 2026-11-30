// The EOS window's "From loaded structures" dataset: turns the per-point
// numbers of a set of loaded frames (latticeSeries.js: volume, energy,
// pressure, atom count — every frame of a trajectory, or one frame of each
// checked Files-table row) into what eosFit.js fits, sorted by volume, and
// says in words what it had to leave out. No DOM here.

/** "a", "a and b", "a, b and 2 more" — names for a note. */
function nameList(names) {
  if (names.length <= 3) return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/**
 * Build the fit dataset of a set of points.
 *
 * A point takes part only when it has a cell (a finite, positive volume) and
 * an energy or a stress: a structure with neither (a plain POSCAR ticked
 * along with the relaxations) has nothing to fit and is left out, by name.
 * The energies go into the fit only when every used point carries one, and
 * the pressures (the stress trace / 3, GPa) likewise: the E–V and P–V fits
 * each run on all points or not at all, never on a different subset per
 * curve. Points with different atom counts are an error, not a fit.
 *
 * `order` maps the dataset back to the source: dataset point k is source
 * point order[k] (the index a plot click hands back). `names` (one per
 * source point) name the left-out points in the notes.
 *
 * @param {{volume: number[], energy: number[], pressure: number[], nAtoms?: number[]}} series
 * @param {{minPoints?: number, names?: string[]}} [options]
 * @returns {{order: number[], volumes: number[], energies: number[] | null,
 *            pressures: number[] | null, notes: string[], error: string | null}}
 */
export function eosDatasetFromSeries(series, { minPoints = 3, names = [] } = {}) {
  const n = series?.volume?.length ?? 0;
  const finite = (arr, i) => Number.isFinite(arr?.[i]);
  const nameOf = (i) => names[i] ?? `point ${i + 1}`;
  const order = [];
  const noCell = [];
  const noData = [];
  for (let i = 0; i < n; i++) {
    if (!(finite(series.volume, i) && series.volume[i] > 0)) noCell.push(nameOf(i));
    else if (!finite(series.energy, i) && !finite(series.pressure, i)) noData.push(nameOf(i));
    else order.push(i);
  }
  order.sort((i, j) => series.volume[i] - series.volume[j] || i - j);

  const notes = [];
  const leftOut = (list, why) => {
    if (list.length) notes.push(`Left out ${why}: ${nameList(list)}.`);
  };
  leftOut(noCell, 'without a cell');
  leftOut(noData, 'with neither an energy nor a stress');

  const result = { order, volumes: order.map((i) => series.volume[i]), energies: null, pressures: null, notes, error: null };
  if (order.length < minPoints) {
    const have = order.length === 0 ? 'there are none' : `there ${order.length === 1 ? 'is' : 'are'} ${order.length}`;
    result.error = n > 0 && noData.length === n
      ? 'The points carry neither energies nor stresses: there is nothing to fit.'
      : `Too few structures available: an EOS fit needs at least ${minPoints} with a cell and an energy or a stress; ${have}.`;
    return result;
  }

  const used = order.length;
  const withEnergy = order.filter((i) => finite(series.energy, i)).length;
  const withPressure = order.filter((i) => finite(series.pressure, i)).length;
  if (withEnergy === used) result.energies = order.map((i) => series.energy[i]);
  else if (withEnergy > 0) notes.push(`${used - withEnergy} of ${used} points carry no energy, so there is no E–V fit.`);
  if (withPressure === used) result.pressures = order.map((i) => series.pressure[i]);
  else if (withPressure > 0) notes.push(`${used - withPressure} of ${used} points carry no stress, so there is no P–V fit.`);

  if (!result.energies && !result.pressures) {
    result.error = `Neither energies nor stresses are present at every point (energy at ${withEnergy}, stress at ${withPressure} of ${used}): there is nothing to fit.`;
    return result;
  }
  if (!result.pressures && withPressure === 0) notes.push('The points carry no stress: E–V fit only.');
  if (!result.energies && withEnergy === 0) notes.push('The points carry no energy: P–V fit only.');

  // Energies and volumes are per cell: points of different cells (a
  // primitive and a conventional cell ticked together) are no one EOS, and
  // are refused, naming which structures have how many atoms.
  /** @type {Map<number, string[]>} */
  const byCount = new Map();
  for (const i of order) {
    const count = series.nAtoms?.[i];
    if (!Number.isFinite(count)) continue;
    if (!byCount.has(count)) byCount.set(count, []);
    byCount.get(count).push(nameOf(i));
  }
  if (byCount.size > 1) {
    const groups = [...byCount.entries()].sort((a, b) => a[0] - b[0])
      .map(([count, list]) => `${count} atoms: ${nameList(list)}`);
    result.energies = null;
    result.pressures = null;
    result.error = `Not fitted: the structures have different numbers of atoms (${groups.join('; ')}). `
      + 'Energies and volumes are per cell, so every point must be the same cell. Untick the ones that differ.';
  }
  return result;
}
