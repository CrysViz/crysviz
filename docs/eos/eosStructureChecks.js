// Structural signals of a jump in an EOS series (the EOS window's checks,
// for a fit whose points are structures): the space group of each point at
// three tolerances, and steps in the cell shape. Pure functions over numbers
// the caller reads (moyo space-group numbers, latticeSeries.js cell
// parameters), in volume order. No DOM, no moyo here.

/** The tolerances (Å) each point's space group is determined at. A group
 *  that is the same at all of them is "robust"; one that changes with the
 *  tolerance is not counted as a change between points (a distorted cell
 *  reads as a higher symmetry at a loose tolerance). */
export const SPACEGROUP_TOLERANCES = Object.freeze([1e-3, 1e-2, 1e-1]);

/**
 * Space-group changes between neighbouring points.
 * @param {({number: number, hm: string} | null)[][]} groups per point (volume
 *   order), one entry per tolerance of SPACEGROUP_TOLERANCES (null where moyo
 *   failed)
 * @returns {{changes: {between: number[], from: {number: number, hm: string},
 *            to: {number: number, hm: string}}[],
 *            sensitive: {index: number, groups: ({number: number, hm: string} | null)[]}[]}}
 *   changes: neighbours whose robust groups differ (indices are points);
 *   sensitive: points whose group depends on the tolerance
 */
export function spaceGroupChanges(groups) {
  const robust = groups.map((g) => {
    if (!Array.isArray(g) || !g.length || g.some((x) => !x)) return null;
    return g.every((x) => x.number === g[0].number) ? g[0] : null;
  });
  const sensitive = [];
  groups.forEach((g, index) => {
    if (Array.isArray(g) && g.length && g.every((x) => x) && robust[index] === null) sensitive.push({ index, groups: g });
  });
  const changes = [];
  for (let k = 0; k + 1 < robust.length; k++) {
    const a = robust[k];
    const b = robust[k + 1];
    if (a && b && a.number !== b.number) changes.push({ between: [k, k + 1], from: a, to: b });
  }
  return { changes, sensitive };
}

/** The cell-shape quantities followed: ratios and angles. */
export const CELL_SHAPE_QUANTITIES = Object.freeze([
  { key: 'c/a', label: 'c/a', unit: '', floor: 0.005, of: (s, i) => s.c[i] / s.a[i] },
  { key: 'b/a', label: 'b/a', unit: '', floor: 0.005, of: (s, i) => s.b[i] / s.a[i] },
  { key: 'alpha', label: 'α', unit: '°', floor: 0.5, of: (s, i) => s.alpha[i] },
  { key: 'beta', label: 'β', unit: '°', floor: 0.5, of: (s, i) => s.beta[i] },
  { key: 'gamma', label: 'γ', unit: '°', floor: 0.5, of: (s, i) => s.gamma[i] },
]);

/**
 * Steps in the cell shape between neighbouring points that are much larger
 * than the series' typical step: for each quantity, a step counts when it is
 * `factor` times the median step and larger than the quantity's floor (so a
 * cell that barely changes does not flag noise).
 * @param {{a: number[], b: number[], c: number[], alpha: number[], beta: number[], gamma: number[]}} series
 *   cell parameters in volume order
 * @param {{factor?: number}} [options]
 * @returns {{between: number[], key: string, label: string, unit: string,
 *            from: number, to: number, ratio: number}[]}
 */
export function cellShapeSteps(series, { factor = 5 } = {}) {
  const n = series?.a?.length ?? 0;
  if (n < 4) return [];
  const out = [];
  for (const q of CELL_SHAPE_QUANTITIES) {
    const values = Array.from({ length: n }, (_, i) => q.of(series, i));
    if (!values.every(Number.isFinite)) continue;
    const steps = values.slice(1).map((v, k) => v - values[k]);
    const sorted = steps.map(Math.abs).sort((x, y) => x - y);
    const median = sorted[Math.floor((sorted.length - 1) / 2)];
    steps.forEach((d, k) => {
      const size = Math.abs(d);
      if (size > q.floor && size > factor * median) {
        out.push({
          between: [k, k + 1], key: q.key, label: q.label, unit: q.unit,
          from: values[k], to: values[k + 1], ratio: median > 0 ? size / median : Infinity,
        });
      }
    });
  }
  return out.sort((x, y) => y.ratio - x.ratio);
}
