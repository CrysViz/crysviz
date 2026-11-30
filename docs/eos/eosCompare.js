// Several EOS on top of each other (ui/EOSPanel.js "Compare EOS"): the fits
// saved with EOS trajectories, drawn over the fit shown, per cell or per atom,
// with energies absolute, and — optionally — the enthalpy of each against the
// fit shown, ΔH(P), with the pressures where they cross (a transition
// between phases). Pure: numbers in, numbers out.

import { eosForm, A3_GPA_TO_EV } from './eosMath.js';

/** The overlays' colours, in the order fits are ticked: they read apart from
 *  the fit shown (red points, blue and teal curves, the coral reference) and
 *  from the checks' marks (orange, and the branches' coral and green). */
export const COMPARE_COLORS = ['#8338ec', '#e09f00', '#ff006e', '#00a6fb', '#6a994e', '#9c6644'];

/** A fit's parameters per atom: volumes and energies divided by the atoms
 *  per cell, K0 and K0' unchanged (E(V) per atom has the same form). */
export function evPerAtom(ev, n) {
  return ev ? [ev[0] / n, ev[1] / n, ev[2], ev[3]] : null;
}

export function pvPerAtom(pv, n) {
  return pv ? [pv[0] / n, pv[1], pv[2]] : null;
}

const divide = (a, n) => (Array.isArray(a) ? a.map((x) => x / n) : a);

/**
 * The EOS plots' context (ui/EOSPanel.js redraw: volumes, energies, fits,
 * reference data, the checks' marks, the two branches) per atom: every
 * volume and energy divided by `n`, pressures unchanged.
 */
export function perAtomPlotContext(ctx, n) {
  if (!(n > 0) || n === 1) return ctx;
  const ref = ctx.referenceData ? { ...ctx.referenceData, volumes: divide(ctx.referenceData.volumes, n) } : ctx.referenceData;
  const refFit = ctx.referenceFit?.params ? { ...ctx.referenceFit, params: pvPerAtom(ctx.referenceFit.params, n) } : ctx.referenceFit;
  return {
    ...ctx,
    volumes: divide(ctx.volumes, n),
    energies: divide(ctx.energies, n),
    ...(ctx.evParams ? { evParams: evPerAtom(ctx.evParams, n) } : {}),
    ...(ctx.pvParams ? { pvParams: pvPerAtom(ctx.pvParams, n) } : {}),
    referenceData: ref,
    referenceFit: refFit,
    marks: ctx.marks ? { ...ctx.marks, bands: (ctx.marks.bands ?? []).map((b) => divide(b, n)) } : ctx.marks,
    branches: ctx.branches ? ctx.branches.map((b) => ({
      ...b, range: divide(b.range, n), ev: evPerAtom(b.ev, n), pv: pvPerAtom(b.pv, n),
    })) : ctx.branches,
  };
}

/**
 * One saved fit as an overlay to draw: { name, color, form, nAtoms,
 * volumes, energies, pressures, ev, pv } — per atom when `perAtom` (and
 * the atom count is known), else per cell.
 * @param {{form: string, volumes: number[], energies: number[]|null, pressures: number[]|null,
 *          evResult: {params: number[]}|null, pvResult: {params: number[]}|null}} fit
 * @param {{name: string, color: string, nAtoms: number|null, perAtom: boolean}} options
 */
export function overlayOf(fit, { name, color, nAtoms, perAtom }) {
  const n = perAtom && nAtoms > 0 ? nAtoms : 1;
  return {
    name, color, form: fit.form, nAtoms,
    volumes: divide(fit.volumes, n),
    energies: fit.energies ? divide(fit.energies, n) : null,
    pressures: fit.pressures ? [...fit.pressures] : null,
    ev: fit.evResult?.params?.every(Number.isFinite) ? evPerAtom(fit.evResult.params, n) : null,
    pv: fit.pvResult?.params?.every(Number.isFinite) ? pvPerAtom(fit.pvResult.params, n) : null,
  };
}

/**
 * Per cell or per atom, from the switch (`choice`: 'cell', 'atom' or null
 * for automatic) and the atom counts of every fit drawn (null = unknown):
 * automatic is per atom when the counts differ; per atom needs every count.
 * Resolves to { mode: 'cell' | 'atom', perAtomPossible, countsDiffer }.
 * @param {'cell'|'atom'|null} choice
 * @param {(number|null)[]} counts
 */
export function normalisation(choice, counts) {
  const known = counts.filter((c) => Number.isInteger(c) && c > 0);
  const perAtomPossible = counts.length > 0 && known.length === counts.length;
  const countsDiffer = new Set(known).size > 1;
  const wanted = choice ?? (countsDiffer ? 'atom' : 'cell');
  return { mode: wanted === 'atom' && perAtomPossible ? 'atom' : 'cell', perAtomPossible, countsDiffer };
}

/** The pressures an E-V fit covers over its points' volumes: [low, high]. */
export function pressureRange(ev, volumes, form) {
  const f = eosForm(form);
  const ps = [Math.min(...volumes), Math.max(...volumes)].map((V) => f.pressure(V, ev[1], ev[2], ev[3]));
  return [Math.min(...ps), Math.max(...ps)];
}

/**
 * The volume where an E-V fit's pressure is `p`, on the fit's compressive
 * side (volumes from 0.6 to 1.6 V0, where P(V) falls), or null when `p` is
 * not reached there.
 */
export function volumeAtPressure(ev, form, p) {
  const f = eosForm(form);
  const P = (V) => f.pressure(V, ev[1], ev[2], ev[3]);
  let lo = 0.6 * ev[1];
  let hi = 1.6 * ev[1];
  // Keep to where P falls with V (BM3 turns back at large expansion).
  const n = 400;
  let prev = P(lo);
  for (let i = 1; i <= n; i++) {
    const V = lo + (i / n) * (1.6 * ev[1] - lo);
    const cur = P(V);
    if (!(cur < prev)) { hi = lo + ((i - 1) / n) * (1.6 * ev[1] - lo); break; }
    prev = cur;
  }
  if (!(p <= P(lo) && p >= P(hi))) return null;
  for (let k = 0; k < 80; k++) {
    const mid = 0.5 * (lo + hi);
    if (P(mid) > p) lo = mid; else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** H(p) = E(V(p)) + p V(p) of an E-V fit, in eV (per cell or per atom, as
 *  its parameters), or null where the fit does not reach p. */
export function enthalpyAt(ev, form, p) {
  const V = volumeAtPressure(ev, form, p);
  if (V === null) return null;
  return eosForm(form).energy(V, ...ev) + p * V * A3_GPA_TO_EV;
}

/**
 * The enthalpy of `other` minus that of `ref` against pressure, in meV, and
 * the pressures where it changes sign (there `other` becomes the more
 * stable, or the less). Over every pressure either fit's points reach — a
 * transition usually lies beyond the points of one phase — with `inside`
 * telling where both fits are within their points (elsewhere at least one is
 * extrapolated, up to 0.6–1.6 V0). Each fit: { ev, form, volumes } (E-V
 * parameters, its points' volumes).
 * @returns {{pressures: number[], dh: number[], inside: boolean[],
 *            crossings: {pressure: number, extrapolated: boolean}[]} | null}
 *   null when no pressure is reached by both fits
 */
export function enthalpyDifference(ref, other, { points = 300 } = {}) {
  const [a0, a1] = pressureRange(ref.ev, ref.volumes, ref.form);
  const [b0, b1] = pressureRange(other.ev, other.volumes, other.form);
  const lo = Math.min(a0, b0);
  const hi = Math.max(a1, b1);
  const within = (p) => p >= Math.max(a0, b0) - 1e-9 && p <= Math.min(a1, b1) + 1e-9;
  const diff = (p) => {
    const hr = enthalpyAt(ref.ev, ref.form, p);
    const ho = enthalpyAt(other.ev, other.form, p);
    return hr === null || ho === null ? null : ho - hr;
  };
  const pressures = [];
  const dh = [];
  const inside = [];
  for (let i = 0; i <= points; i++) {
    const p = lo + (i / points) * (hi - lo);
    const d = diff(p);
    if (d === null) continue;
    pressures.push(p);
    dh.push(1000 * d);
    inside.push(within(p));
  }
  if (pressures.length < 2) return null;
  const crossings = [];
  for (let i = 1; i < dh.length; i++) {
    let pressure = null;
    if (dh[i - 1] === 0) pressure = pressures[i - 1];
    else if (dh[i - 1] * dh[i] < 0) {
      // Refine between the grid points by bisection on the difference.
      let l = pressures[i - 1];
      let h = pressures[i];
      const sign = Math.sign(dh[i - 1]);
      for (let k = 0; k < 60; k++) {
        const m = 0.5 * (l + h);
        if (Math.sign(diff(m)) === sign) l = m; else h = m;
      }
      pressure = 0.5 * (l + h);
    }
    if (pressure !== null) crossings.push({ pressure, extrapolated: !within(pressure) });
  }
  return { pressures, dh, inside, crossings };
}

/** A fit's headline parameters for the comparison table, from its E-V fit
 *  when it has one, else its P-V fit: { V0, K0, K0Prime, E0 } (E0 null
 *  without energies). */
export function headline(ev, pv) {
  if (ev) return { V0: ev[1], K0: ev[2], K0Prime: ev[3], E0: ev[0] };
  if (pv) return { V0: pv[0], K0: pv[1], K0Prime: pv[2], E0: null };
  return null;
}
