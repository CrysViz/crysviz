// Equation-of-state math: unit conversion, the curve equations of every form
// the EOS window fits (Birch–Murnaghan 3rd and 2nd order, Vinet — EOS_FORMS),
// and the column/format sniffing shared by the EOS panel and its fit/plot
// helpers. No DOM access and no fitting here — see eosFit.js for that.

export const CONVERSION_FACTORS = {
  volume: { 'Å³': 1, 'Bohr³': 0.1481847124 },
  pressure: { 'GPa': 1, 'kBar': 0.1 },
  energy: { 'eV': 1, 'Ry': 13.605693, 'Hartree': 27.211386246 },
};

// Pressure-volume constant (Å³·GPa -> eV).
export const A3_GPA_TO_EV = 0.006241509;

export function birchMurnaghanEnergy(V, E0, V0, K0, K0Prime) {
  const eta = Math.pow(V0 / V, 2 / 3);
  const etaMinus1 = eta - 1;
  const term1 = Math.pow(etaMinus1, 3) * K0Prime;
  const term2 = Math.pow(etaMinus1, 2) * (6 - 4 * eta);
  return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * (term1 + term2);
}

export function birchMurnaghanPressure(V, V0, K0, K0Prime) {
  const ratio = V0 / V;
  const r53 = Math.pow(ratio, 5 / 3);
  const r73 = Math.pow(ratio, 7 / 3);
  const r23 = Math.pow(ratio, 2 / 3);
  const term3 = 1 + (3 / 4) * (K0Prime - 4) * (r23 - 1);
  return (3 * K0 / 2) * (r73 - r53) * term3;
}

/** Vinet (universal) EOS, PRB 35, 1945 (1987); energy as in ASE (PRB 70,
 *  224107). x = (V/V0)^(1/3). Singular at K0' = 1. */
export function vinetEnergy(V, E0, V0, K0, K0Prime) {
  const x = Math.cbrt(V / V0);
  if (Math.abs(K0Prime - 1) >= 0.05) {
    const eta = 1.5 * (K0Prime - 1);
    return E0 + (2 * K0 * V0 / (K0Prime - 1) ** 2) * A3_GPA_TO_EV
      * (2 - (5 + 3 * K0Prime * (x - 1) - 3 * x) * Math.exp(-eta * (x - 1)));
  }
  // Near K0' = 1 the form above cancels to ~t^2 and loses every digit (at
  // K0' = 1 it divides by zero): the same curve as E0 + 9 K0 V0 (x - 1)^2
  // g(t), finite there (as eos_analysis.py vinet_energy).
  const u = x - 1;
  return E0 + 9 * K0 * V0 * A3_GPA_TO_EV * u * u * vinetG(1.5 * (K0Prime - 1) * u);
}

/** g(t) = (1 - (1 + t) e^-t) / t^2, with a series for small t (g(0) = 1/2). */
function vinetG(t) {
  if (Math.abs(t) >= 1e-2) return (-Math.expm1(-t) - t * Math.exp(-t)) / (t * t);
  // The sum over k >= 2 of (-1)^k (k - 1) t^(k-2) / k!.
  let series = 0;
  let term = 0.5;
  for (let k = 2; k < 10; k++) {
    series += (-1) ** k * (k - 1) * term;
    term *= t / (k + 1);
  }
  return series;
}

export function vinetPressure(V, V0, K0, K0Prime) {
  const x = Math.cbrt(V / V0);
  return 3 * K0 * ((1 - x) / (x * x)) * Math.exp(1.5 * (K0Prime - 1) * (1 - x));
}

/**
 * The equations of state the EOS window fits, by id. Every form takes the
 * same parameters — E(V; E0, V0, K0, K0'), P(V; V0, K0, K0') with K0 in
 * GPa — so fits, plots and tables handle them alike; the second-order
 * Birch–Murnaghan form is the third-order one with K0' held at 4
 * (`fixedK0Prime`: the fit does not vary it). eosFit.js implements the same
 * forms in Python under the same ids.
 */
export const EOS_FORMS = Object.freeze({
  bm3: {
    label: 'Birch–Murnaghan (3rd order)', short: 'BM3', fixedK0Prime: null,
    energy: birchMurnaghanEnergy, pressure: birchMurnaghanPressure,
  },
  bm2: {
    label: 'Birch–Murnaghan (2nd order)', short: 'BM2', fixedK0Prime: 4,
    energy: (V, E0, V0, K0) => birchMurnaghanEnergy(V, E0, V0, K0, 4),
    pressure: (V, V0, K0) => birchMurnaghanPressure(V, V0, K0, 4),
  },
  vinet: {
    label: 'Vinet', short: 'Vinet', fixedK0Prime: null,
    energy: vinetEnergy, pressure: vinetPressure,
  },
});

export const DEFAULT_EOS_FORM = 'bm3';

/** The form with this id, or the default for an unknown one. */
export function eosForm(id) {
  return EOS_FORMS[id] ?? EOS_FORMS[DEFAULT_EOS_FORM];
}

// ---- data and reference files ----------------------------------------------------
//
// Both are tables of numbers, one row per line: fields separated by
// whitespace, commas or semicolons (a .csv), comment lines starting with
// # ! or %, a trailing "# remark" on a data row ignored, Fortran exponents
// (1.5D+02) and a Unicode minus read as numbers. A header names the columns,
// either as the last comment line before the data ("# V E P") or as a first
// line of names only ("Volume(A^3) Energy(eV) Pressure(GPa)"); a unit of its
// own after a name ("P [GPa]", "V (A^3)") belongs to that name.

const isCommentLine = (line) => /^\s*[#!%]/.test(line);

/** A line's fields, without its comment marker or trailing remark. */
function lineFields(line) {
  return line.replace(/^\s*[#!%]+/, '').replace(/\s[#!].*$/, '').trim().split(/[\s,;]+/).filter(Boolean);
}

/** A field as a number (NaN when it is none). */
function fieldNumber(field) {
  const t = field.replace(/−/g, '-').replace(/^([-+]?(?:\d+\.?\d*|\.\d+))[dD]([-+]?\d+)$/, '$1e$2');
  return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(t) ? Number(t) : NaN;
}

/** Fields that are all names (none a number): a header line. */
const isNameRow = (fields) => fields.length > 0 && fields.every((f) => !Number.isFinite(fieldNumber(f)));

/** A header's column names: a field that does not start with a letter is
 *  the unit of the name before it ("P [GPa]" is one column). */
const headerNames = (fields) => fields.filter((f, i) => i === 0 || /^\p{L}/u.test(f)).map((f) => f.toLowerCase());

/** A column name's leading word: "V(Å³)" -> "v", "Press_GPa" -> "press". */
const headerWord = (name) => name.toLowerCase().match(/^\p{L}+/u)?.[0] || '';

/** What a data-file column holds by its name: 'v', 'e', 'p' or null. Whole
 *  leading words first (V, Volume, E, Energy, Etot, TOTEN, P, Pressure;
 *  bohr / a.u. for volumes in bohr³), then a name containing volume,
 *  energy or pressure ("cell_volume", "total_energy"). */
function dataColumnRole(name) {
  const w = headerWord(name);
  if (w === 'p' || w.startsWith('press')) return 'p';
  if (w === 'v' || w.startsWith('vol') || w === 'bohr' || w === 'au' || name.startsWith('a.u')) return 'v';
  if (w === 'e' || w.startsWith('energ') || w.startsWith('etot') || w === 'toten') return 'e';
  if (name.includes('press')) return 'p';
  if (name.includes('vol')) return 'v';
  if (name.includes('energ')) return 'e';
  return null;
}

/**
 * Read an EOS data file: which column holds V, E and P, and their values.
 * By the header's names when there is a header; columns it does not name
 * (or every column, without a header) by their values: all negative is
 * the energy, values of both signs the pressure, and of two all-positive
 * columns the one spanning the smaller ratio (max / min) the volume — an
 * EOS scan compresses by tens of percent while its pressures change many
 * times over. Volume and one of energy and pressure are required: a P–V
 * file has no energies (energies null), an E–V file no pressures
 * (pressures null). Rows with a missing or non-numeric value in a column
 * used are skipped (columnInfo.skipped counts them).
 * @param {string[]} lines
 */
export function detectColumns(lines) {
  const dataLines = lines.filter((line) => line.trim() && !isCommentLine(line));
  if (!dataLines.length) throw new Error('No data rows found: the file holds only comments or headers.');
  // The header: a first line of names only, else the last comment line
  // before the data with as many names as the data have columns, one of
  // them a column it knows (a remark such as "# EOS scan of Si" is none).
  let headers = null;
  let rows = dataLines;
  const first = lineFields(dataLines[0]);
  if (isNameRow(first)) {
    headers = headerNames(first);
    rows = dataLines.slice(1);
  } else {
    for (const line of lines) {
      if (line === dataLines[0]) break;
      if (!isCommentLine(line)) continue;
      const names = headerNames(lineFields(line));
      if (isNameRow(names) && names.length === first.length && names.some((n) => dataColumnRole(n))) headers = names;
    }
  }
  const nColumns = headers ? headers.length : first.length;
  const table = rows.map((line) => lineFields(line).map(fieldNumber)).filter((values) => values.length === nColumns);
  if (!table.some((values) => values.some(Number.isFinite))) {
    throw new Error(headers
      ? `No data rows with ${nColumns} numeric columns found (the header names ${nColumns}: ${headers.join(' ')}).`
      : `No data rows with ${nColumns} numeric columns found.`);
  }

  const role = { v: -1, e: -1, p: -1 };
  if (headers) {
    headers.forEach((name, i) => {
      const r = dataColumnRole(name);
      if (r && role[r] === -1) role[r] = i;
    });
  }
  // Columns the header does not name, by their values.
  const taken = new Set(Object.values(role));
  const free = [...Array(nColumns).keys()].filter((i) => !taken.has(i) && (!headers || !dataColumnRole(headers[i])));
  const stats = (i) => {
    const xs = table.map((values) => values[i]).filter(Number.isFinite);
    return { neg: xs.length > 0 && xs.every((x) => x < 0), pos: xs.length > 0 && xs.every((x) => x > 0), ratio: Math.max(...xs) / Math.min(...xs) };
  };
  const neg = free.filter((i) => stats(i).neg);
  const pos = free.filter((i) => stats(i).pos).sort((a, b) => stats(a).ratio - stats(b).ratio);
  const mixed = free.filter((i) => !stats(i).neg && !stats(i).pos);
  if (role.e === -1 && neg.length) role.e = neg.shift();
  if (role.p === -1 && mixed.length) role.p = mixed.shift();
  if (role.v === -1 && pos.length) role.v = pos.shift();
  if (role.p === -1 && pos.length) role.p = pos.shift();
  if (role.p === -1 && neg.length && role.e !== -1) role.p = neg.shift();
  if (role.v === -1 || (role.p === -1 && role.e === -1)) {
    throw new Error('Could not tell which column holds the volumes and which the energies or pressures. '
      + 'Name them in a header line, e.g. "# V E P" (V/Volume, E/Energy, P/Pressure; Energy or Pressure may be left out).');
  }

  const used = [role.v, role.e, role.p].filter((i) => i >= 0);
  const kept = table.filter((values) => used.every((i) => Number.isFinite(values[i])));
  if (!kept.length) throw new Error('No data rows with numbers in the volume and energy or pressure columns.');
  const column = (i) => (i >= 0 ? kept.map((values) => values[i]) : null);
  return {
    pressures: column(role.p),
    energies: column(role.e),
    volumes: column(role.v),
    columnInfo: {
      p: role.p, e: role.e, v: role.v,
      headers: headers ?? Array.from({ length: nColumns }, (_, i) => `col${i + 1}`),
      hasHeaders: !!headers, hasEnergy: role.e >= 0, hasPressure: role.p >= 0,
      skipped: rows.length - kept.length,
    },
  };
}

// Reference-file header names, by their leading word ("V(Å³)" -> "v",
// "Press_GPa" -> "press").
const isPHeader = (c) => c === 'p' || c.startsWith('press');
const isVHeader = (c) => c === 'v' || c.startsWith('vol');
const isErrHeader = (c) => c === 'e' || c === 'sd' || c === 'dp' || c.startsWith('err') || c.startsWith('sig') || c.startsWith('std') || c.startsWith('unc');

/** Parse a reference comparison file: pressure, volume and (optionally)
 *  error columns, in any order — named by a header (P/Pressure,
 *  V/Volume, err/sigma/sd/…, tolerant of units), else in the conventional
 *  P V error order. Rows without a number in P or V are skipped; a missing
 *  error is null. */
export function parseReferenceData(lines) {
  // The header: a first line of names only, or the last comment line
  // before the data whose names are all columns it knows, P and V among
  // them — a remark ("# MgO, Speziale et al.", "# volumes and pressures of
  // MgO") must not replace it or be read as one.
  const isColumn = (name) => { const c = headerWord(name); return isPHeader(c) || isVHeader(c) || isErrHeader(c); };
  const namesPV = (names) => names.every(isColumn)
    && names.some((n) => isPHeader(headerWord(n))) && names.some((n) => isVHeader(headerWord(n)));
  let header = null;
  const rows = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    if (isCommentLine(line)) {
      const names = headerNames(lineFields(line));
      if (!rows.length && isNameRow(names) && namesPV(names)) header = names;
      continue;
    }
    rows.push(line);
  }
  if (rows.length && isNameRow(lineFields(rows[0]))) {
    const names = headerNames(lineFields(rows[0]));
    rows.shift();
    if (names.some((n) => isPHeader(headerWord(n))) && names.some((n) => isVHeader(headerWord(n)))) header = names;
  }
  let pIndex = -1, vIndex = -1, errIndex = -1;
  (header ?? []).forEach((name, i) => {
    const c = headerWord(name);
    if (pIndex === -1 && isPHeader(c)) pIndex = i;
    else if (vIndex === -1 && isVHeader(c)) vIndex = i;
    else if (errIndex === -1 && isErrHeader(c)) errIndex = i;
  });
  const hasHeaders = pIndex !== -1 && vIndex !== -1;
  if (!hasHeaders) { pIndex = 0; vIndex = 1; errIndex = 2; }

  const pressures = [];
  const volumes = [];
  const errors = [];
  for (const line of rows) {
    const values = lineFields(line).map(fieldNumber);
    if (!Number.isFinite(values[pIndex]) || !Number.isFinite(values[vIndex])) continue;
    pressures.push(values[pIndex]);
    volumes.push(values[vIndex]);
    errors.push(errIndex >= 0 && Number.isFinite(values[errIndex]) ? values[errIndex] : null);
  }
  return { pressures, volumes, errors, hasHeaders };
}

export function formatParam(value, error) {
  if (value === undefined || value === null) return 'N/A';
  if (error !== undefined && error !== null && Number.isFinite(error)) {
    return `${value.toFixed(6)} ± ${error.toFixed(6)}`;
  }
  return value.toFixed(6);
}
