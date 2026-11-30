// The EOS window's results as plain text, for its copy buttons (ui/EOSPanel.js):
// one block per fit, as the Files window's Parameters copies its blocks —
// a "# heading" line, then "name = value ± error unit" lines, the numbers as
// the result tables show them — and "Copy all": both fits, the reference
// fit, the two branches of a jump and every point (tab-separated, so the
// table pastes into a spreadsheet or a script).

import { eosForm, formatParam } from './eosMath.js';

/** A fit statistic as the window shows it ("N/A" when not finite). */
const stat = (value, unit) => (Number.isFinite(value) ? `${value.toFixed(6)} ${unit}` : 'N/A');

/** "K₀′ = 4 (fixed)" for a parameter the form holds, else value ± error. */
function paramLine(name, result, i, unit = '') {
  const text = result.fixed?.[i] ? `${result.params[i]} (fixed)` : formatParam(result.params[i], result.errors?.[i]);
  return `${name} = ${text}${unit && !result.fixed?.[i] ? ` ${unit}` : ''}`;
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
  const unit = kind === 'pv' ? 'GPa' : 'eV';
  const o = kind === 'ev' ? 1 : 0;
  const lines = [head];
  if (kind === 'ev') lines.push(paramLine('E₀', result, 0, 'eV'));
  lines.push(paramLine('V₀', result, o, 'Å³'), paramLine('K₀', result, o + 1, 'GPa'), paramLine('K₀′', result, o + 2));
  if (result.fitStats) {
    lines.push(`RMS error = ${stat(result.fitStats.rms, unit)}`, `Max residual = ${stat(result.fitStats.maxRes, unit)}`);
  }
  return lines.join('\n');
}

/** The reference data's P-V fit as text, or '' when there is none. */
export function referenceText(fit, { name = '', nPoints = null } = {}) {
  if (!fit?.params?.length) return '';
  const label = eosForm(fit.form).label;
  const pts = Number.isFinite(nPoints) && nPoints > 0 ? `, ${nPoints} points` : '';
  return [
    `# Reference P-V fit${name ? ` (${name})` : ''}: ${label}${pts}`,
    paramLine('V₀', fit, 0, 'Å³'), paramLine('K₀', fit, 1, 'GPa'), paramLine('K₀′', fit, 2),
  ].join('\n');
}

/** A branch fit's parameter (E-V fit when it has one, else P-V) as text. */
function branchLines(name, branch, nPoints) {
  const fit = branch?.energy_volume ?? branch?.pressure_volume;
  if (!fit?.params?.length) return [`# ${name}: no fit`];
  const isEV = fit.params.length === 4;
  const o = isEV ? 1 : 0;
  const lines = [`# ${name} (${isEV ? 'E-V' : 'P-V'} fit, ${nPoints} points)`];
  if (isEV) lines.push(paramLine('E₀', fit, 0, 'eV'));
  lines.push(paramLine('V₀', fit, o, 'Å³'), paramLine('K₀', fit, o + 1, 'GPa'), paramLine('K₀′', fit, o + 2));
  return lines;
}

/**
 * The two branches of a jump (eos_analysis.py find_transition, found) as
 * text: each branch's fit, then the transition pressure and the volume
 * collapse; '' when no transition was found.
 */
export function branchesText(transition) {
  const t = transition;
  if (!t?.found || !t.branches) return '';
  const lines = [
    ...branchLines('Low-volume branch', t.branches.low_volume, t.split?.low_volume?.length ?? 0),
    '',
    ...branchLines('High-volume branch', t.branches.high_volume, t.split?.high_volume?.length ?? 0),
    '',
  ];
  if (Number.isFinite(t.pressure)) {
    const how = t.pressure_method === 'enthalpy' ? 'where the enthalpies cross' : 'between the neighbouring points';
    lines.push(`Transition pressure = ${t.pressure.toFixed(4)} GPa (${how})`);
  } else {
    lines.push('Transition pressure: the enthalpies do not cross in the range of the points');
  }
  if (Number.isFinite(t.delta_volume)) lines.push(`Volume collapse = ${t.delta_volume.toFixed(4)} Å³`);
  return lines.join('\n');
}

/**
 * Every point as a tab-separated table: V, then E and P when the data have
 * them, then the structure each point is (when known).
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
  const cols = ['V (Å³)', ...(hasE ? ['E (eV)'] : []), ...(hasP ? ['P (GPa)'] : []), ...(hasL ? ['structure'] : [])];
  const num = (v) => (Number.isFinite(v) ? v.toFixed(6) : 'nan');
  const rows = volumes.map((V, i) => [num(V), ...(hasE ? [num(energies[i])] : []), ...(hasP ? [num(pressures[i])] : []),
    ...(hasL ? [labels[i]] : [])].join('\t'));
  return [`# ${cols.join('\t')}`, ...rows].join('\n');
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
