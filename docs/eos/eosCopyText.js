// The EOS window's results as plain text, for its copy buttons (ui/EOSPanel.js):
// one block per fit, as the Files window's Parameters copies its blocks — a
// "# heading" line, then a space-separated table, one row per parameter:
//
//   # P-V fit: Birch–Murnaghan (3rd order), 10 points
//   # parameter    value  error  unit
//   V₀             40.00   0.01  Å³
//   K₀             99.93   0.21  GPa
//   K₀′             4.50   0.03  -
//   RMS             0.05      -  GPa
//   max_residual    0.06      -  GPa
//
// rounded to what an EOS is good for: volumes to 0.01 Å³, bulk moduli and
// pressures to 0.01 GPa, K₀′ to 0.01, energies to 0.1 meV ("-" = none; a
// parameter the form holds has "fixed" as its error). "Copy all" adds what
// was fitted, the reference fit, the two branches of a jump and every point
// (V E P at full precision, so the points can be refitted elsewhere).

import { eosForm } from './eosMath.js';

/** Decimals per quantity: 0.01 Å³, 0.01 GPa, 0.01 in K₀′, 0.1 meV. */
export const COPY_DIGITS = Object.freeze({ volume: 2, pressure: 2, k0prime: 2, energy: 4 });

// A number at `digits` decimals; one that rounds to zero is "0.00", never
// "-0.00" (toFixed keeps the sign of a small negative number, or of -0).
const num = (v, digits) => {
  if (!Number.isFinite(v)) return 'nan';
  const text = v.toFixed(digits);
  return /^-0(\.0*)?$/.test(text) ? text.slice(1) : text;
};

/** Rows [name, value, error, unit] as a space-separated table with a
 *  "# parameter value error unit" header: names and units left-aligned,
 *  numbers right-aligned, every cell one word. */
function table(rows) {
  const all = [['# parameter', 'value', 'error', 'unit'], ...rows];
  const width = (k) => Math.max(...all.map((r) => r[k].length));
  const w = [width(0), width(1), width(2)];
  return all.map((r) => `${r[0].padEnd(w[0])}  ${r[1].padStart(w[1])}  ${r[2].padStart(w[2])}  ${r[3]}`).join('\n');
}

/** One parameter's row: its value and error at `digits` decimals; "fixed"
 *  as the error of a parameter the form holds, "-" when there is none. */
function paramRow(name, result, i, digits, unit) {
  if (result.fixed?.[i]) return [name, num(result.params[i], digits), 'fixed', unit];
  const err = result.errors?.[i];
  return [name, num(result.params[i], digits), Number.isFinite(err) ? num(err, digits) : '-', unit];
}

/** The parameter rows of a fit: [E0,] V0, K0, K0'. */
function paramRows(result) {
  const isEV = result.params.length === 4;
  const o = isEV ? 1 : 0;
  const d = COPY_DIGITS;
  return [
    ...(isEV ? [paramRow('E₀', result, 0, d.energy, 'eV')] : []),
    paramRow('V₀', result, o, d.volume, 'Å³'),
    paramRow('K₀', result, o + 1, d.pressure, 'GPa'),
    paramRow('K₀′', result, o + 2, d.k0prime, '-'),
  ];
}

/**
 * One fit as text. kind 'pv': params [V0, K0, K0'] (residuals in GPa);
 * 'ev': [E0, V0, K0, K0'] (residuals in eV).
 * @param {'pv'|'ev'} kind
 * @param {{params: number[], errors?: (number|undefined)[], fixed?: boolean[], form?: string,
 *          fitStats?: {rms: number, maxRes: number, nPoints: number}} | null} result
 */
export function fitText(kind, result) {
  if (!result?.params?.length) return '';
  const label = eosForm(result.form).label;
  const n = result.fitStats?.nPoints;
  const head = `# ${kind === 'pv' ? 'P-V' : 'E-V'} fit: ${label}${Number.isFinite(n) && n > 0 ? `, ${n} points` : ''}`;
  const [unit, digits] = kind === 'pv' ? ['GPa', COPY_DIGITS.pressure] : ['eV', COPY_DIGITS.energy];
  const rows = paramRows(result);
  if (result.fitStats) {
    rows.push(['RMS', num(result.fitStats.rms, digits), '-', unit], ['max_residual', num(result.fitStats.maxRes, digits), '-', unit]);
  }
  return `${head}\n${table(rows)}`;
}

/** The reference data's P-V fit as text, or '' when there is none. */
export function referenceText(fit, { name = '', nPoints = null } = {}) {
  if (!fit?.params?.length) return '';
  const label = eosForm(fit.form).label;
  const pts = Number.isFinite(nPoints) && nPoints > 0 ? `, ${nPoints} points` : '';
  return `# Reference P-V fit${name ? ` (${name})` : ''}: ${label}${pts}\n${table(paramRows(fit))}`;
}

/** A branch's fit (its E-V fit when it has one, else P-V) as text. */
function branchBlock(name, branch, nPoints) {
  const fit = branch?.energy_volume ?? branch?.pressure_volume;
  if (!fit?.params?.length) return `# ${name}: no fit`;
  return `# ${name} (${fit.params.length === 4 ? 'E-V' : 'P-V'} fit, ${nPoints} points)\n${table(paramRows(fit))}`;
}

/**
 * The two branches of a jump (eos_analysis.py find_transition, found) as
 * text: each branch's fit, then the transition pressure and the volume
 * collapse; '' when no transition was found.
 */
export function branchesText(transition) {
  const t = transition;
  if (!t?.found || !t.branches) return '';
  const how = t.pressure_method === 'enthalpy' ? 'where the enthalpies cross' : 'between the neighbouring points';
  const rows = [
    ['P_transition', num(t.pressure, COPY_DIGITS.pressure), '-', 'GPa'],
    ['ΔV', num(t.delta_volume, COPY_DIGITS.volume), '-', 'Å³'],
  ];
  const note = Number.isFinite(t.pressure)
    ? `# Transition (${how})`
    : '# Transition: the enthalpies do not cross in the range of the points';
  return [
    branchBlock('Low-volume branch', t.branches.low_volume, t.split?.low_volume?.length ?? 0),
    branchBlock('High-volume branch', t.branches.high_volume, t.split?.high_volume?.length ?? 0),
    `${note}\n${table(rows)}`,
  ].join('\n\n');
}

/**
 * Every point as a space-separated table: V, then E and P when the data
 * have them (6 decimals: enough to refit them), then the structure each
 * point is (when known; last, as a name may hold spaces).
 * @param {number[]} volumes
 * @param {number[]|null} energies
 * @param {number[]|null} pressures
 * @param {string[]|null} [labels]
 */
export function pointsText(volumes, energies, pressures, labels = null) {
  if (!volumes?.length) return '';
  const hasE = energies?.length === volumes.length;
  const hasP = pressures?.length === volumes.length;
  const hasL = labels?.length === volumes.length;
  const head = ['V(Å³)', ...(hasE ? ['E(eV)'] : []), ...(hasP ? ['P(GPa)'] : [])];
  const rows = volumes.map((V, i) => [num(V, 6), ...(hasE ? [num(energies[i], 6)] : []), ...(hasP ? [num(pressures[i], 6)] : [])]);
  const widths = head.map((h, k) => Math.max(h.length, ...rows.map((r) => r[k].length)));
  const line = (cells) => cells.map((c, k) => c.padStart(widths[k])).join('  ');
  return [
    `# ${line(head)}${hasL ? '  structure' : ''}`,
    ...rows.map((r, i) => `  ${line(r)}${hasL ? `  ${labels[i]}` : ''}`),
  ].join('\n');
}

/**
 * Everything the window shows, as one text: what was fitted, the P-V and
 * E-V fits, the reference fit, the two branches, every point.
 * @param {{form?: string, info?: string, pv?: object|null, ev?: object|null,
 *          reference?: {fit: object|null, name?: string, nPoints?: number|null} | null,
 *          transition?: object|null,
 *          points?: {volumes: number[], energies: number[]|null, pressures: number[]|null, labels?: string[]|null} | null}} parts
 */
export function allText({ form, info = '', pv = null, ev = null, reference = null, transition = null, points = null }) {
  const blocks = [
    [`# EOS fit: ${eosForm(form ?? pv?.form ?? ev?.form).label}`, info ? `# ${info}` : ''].filter(Boolean).join('\n'),
    fitText('pv', pv),
    fitText('ev', ev),
    reference ? referenceText(reference.fit, reference) : '',
    branchesText(transition),
    points ? pointsText(points.volumes, points.energies, points.pressures, points.labels) : '',
  ].filter(Boolean);
  return `${blocks.join('\n\n')}\n`;
}

/**
 * The Compare EOS table (ui/EOSPanel.js) as a space-separated table, one row
 * per fit — V₀, K₀, K₀′, E₀ (rounded as the fit copies), the pressures where
 * its enthalpy equals that of the fit shown when ΔH is on ("*" marks one
 * extrapolated beyond a fit's points, "-" none), then its name (last, as a
 * name may hold spaces).
 * @param {{name: string, h: {V0: number, K0: number, K0Prime: number, E0: number|null}|null,
 *          crossings: {pressure: number, extrapolated: boolean}[]|null}[]} rows
 * @param {{units: {volume: string, energy: string}, perAtom: boolean, withDH: boolean}} options
 */
export function compareTableText(rows, { units, perAtom, withDH }) {
  if (!rows?.length) return '';
  const d = COPY_DIGITS;
  const head = [`V₀(${units.volume})`, 'K₀(GPa)', 'K₀′', `E₀(${units.energy})`, ...(withDH ? ['P_ΔH=0(GPa)'] : [])];
  const cells = rows.map((r) => [
    r.h ? num(r.h.V0, d.volume) : 'nan',
    r.h ? num(r.h.K0, d.pressure) : 'nan',
    r.h ? num(r.h.K0Prime, d.k0prime) : 'nan',
    Number.isFinite(r.h?.E0) ? num(r.h.E0, d.energy) : '-',
    ...(withDH ? [r.crossings === null ? '-' : (r.crossings.length
      ? r.crossings.map((c) => `${num(c.pressure, d.pressure)}${c.extrapolated ? '*' : ''}`).join(',') : '-')] : []),
  ]);
  const widths = head.map((h, k) => Math.max(h.length, ...cells.map((c) => c[k].length)));
  const line = (c) => c.map((x, k) => x.padStart(widths[k])).join('  ');
  return [
    `# EOS comparison, ${perAtom ? 'per atom' : 'per cell'}${withDH ? '; P_ΔH=0: where the enthalpy equals that of the fit shown (* extrapolated)' : ''}`,
    `# ${line(head)}  name`,
    ...cells.map((c, i) => `  ${line(c)}  ${rows[i].name}`),
  ].join('\n');
}
