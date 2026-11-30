// The EOS record an "EOS trajectory" carries (EOS window ▸ Create EOS
// trajectory): the points that were fitted, both fits with their errors,
// the equation of state, and what each point was. It rides on the
// trajectory's container (`container.eos`) and is saved in a .crysviz session
// as the optional top-level `eos` key — readable JSON, named parameters,
// units spelt out. Sessions without it load as before, and older CrysViz
// versions ignore the key (they load the frames only). No DOM here.
//
// Frame k of the trajectory is point k (sorted by volume).

import { EOS_FORMS, eosForm } from './eosMath.js';

export const EOS_RECORD_VERSION = 1;

const EV_KEYS = ['E0', 'V0', 'K0', 'K0Prime'];
const PV_KEYS = ['V0', 'K0', 'K0Prime'];

const finiteOrNull = (x) => (Number.isFinite(x) ? x : null);

/** One fit (fitEOS's result shape) as named numbers. */
function namedFit(result, keys) {
  if (!result) return null;
  return {
    ...Object.fromEntries(keys.map((k, i) => [k, finiteOrNull(result.params?.[i])])),
    errors: Object.fromEntries(keys.map((k, i) => [k, finiteOrNull(result.errors?.[i])])),
    fixed: keys.filter((_, i) => !!result.fixed?.[i]),
    rms: finiteOrNull(result.fitStats?.rms),
    maxRes: finiteOrNull(result.fitStats?.maxRes),
    nPoints: Number.isInteger(result.fitStats?.nPoints) ? result.fitStats.nPoints : null,
    failed: result.failed ?? null,
  };
}

/** Back from named numbers to fitEOS's result shape; null when malformed. */
function fitFromNamed(named, keys, form) {
  if (!named || typeof named !== 'object') return null;
  const params = keys.map((k) => named[k]);
  if (!params.every(Number.isFinite)) return null;
  const fixed = Array.isArray(named.fixed) ? named.fixed : [];
  return {
    params,
    errors: keys.map((k) => finiteOrNull(named.errors?.[k])),
    fitStats: {
      rms: finiteOrNull(named.rms), maxRes: finiteOrNull(named.maxRes),
      nPoints: Number.isInteger(named.nPoints) ? named.nPoints : null,
    },
    failed: typeof named.failed === 'string' ? named.failed : null,
    form,
    fixed: keys.map((k) => fixed.includes(k)),
  };
}

/**
 * The record of a fit whose points are frames.
 * @param {{form: string, volumes: number[], energies: number[] | null,
 *          pressures: number[] | null, evResult: any, pvResult: any,
 *          names?: string[] | null, source?: string, createdAt?: string}} fit
 */
export function eosRecordFromFit({ form, volumes, energies, pressures, evResult, pvResult, names = null, source = '', createdAt = new Date().toISOString() }) {
  const id = EOS_FORMS[form] ? form : (evResult?.form ?? pvResult?.form ?? 'bm3');
  return {
    version: EOS_RECORD_VERSION,
    form: id,
    formLabel: eosForm(id).label,
    units: { volume: 'Å^3 per cell', energy: 'eV per cell', pressure: 'GPa', K0: 'GPa' },
    points: {
      volumes: [...volumes],
      energies: Array.isArray(energies) ? [...energies] : null,
      pressures: Array.isArray(pressures) ? [...pressures] : null,
      ...(Array.isArray(names) && names.length === volumes.length ? { names: names.map(String) } : {}),
    },
    energyVolume: namedFit(evResult, EV_KEYS),
    pressureVolume: namedFit(pvResult, PV_KEYS),
    ...(source ? { source: String(source) } : {}),
    createdAt,
  };
}

const finiteArray = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

/**
 * The fit a record holds, checked against the trajectory it rides on
 * (`frameCount` frames, one per point): { form, volumes, energies,
 * pressures, evResult, pvResult, names, source }, or null when the record
 * is missing, malformed, of an equation of state this version does not know,
 * or does not match the frames.
 * @param {any} record
 * @param {number} frameCount
 */
export function eosRecordToFit(record, frameCount) {
  if (!record || typeof record !== 'object' || !Number.isInteger(record.version) || record.version < 1) return null;
  const form = record.form;
  if (!EOS_FORMS[form]) return null;
  const points = record.points;
  const n = points?.volumes?.length;
  if (!Number.isInteger(n) || n < 3 || n !== frameCount || !finiteArray(points.volumes, n)) return null;
  const energies = points.energies == null ? null : points.energies;
  const pressures = points.pressures == null ? null : points.pressures;
  if (energies !== null && !finiteArray(energies, n)) return null;
  if (pressures !== null && !finiteArray(pressures, n)) return null;
  const evResult = energies ? fitFromNamed(record.energyVolume, EV_KEYS, form) : null;
  const pvResult = pressures ? fitFromNamed(record.pressureVolume, PV_KEYS, form) : null;
  if (!evResult && !pvResult) return null;
  const names = Array.isArray(points.names) && points.names.length === n ? points.names.map(String) : null;
  return {
    form, volumes: [...points.volumes], energies: energies && [...energies], pressures: pressures && [...pressures],
    evResult, pvResult, names, source: typeof record.source === 'string' ? record.source : '',
  };
}

/** The record if it is usable on `frameCount` frames, else null — what a
 *  loader keeps (a copy, so the session object is not shared). */
export function sanitizeEOSRecord(record, frameCount) {
  return eosRecordToFit(record, frameCount) ? JSON.parse(JSON.stringify(record)) : null;
}
