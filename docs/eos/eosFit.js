// SciPy (via Pyodide, in-browser) equation-of-state curve fitting for the
// EOS panel, in any of the forms of eosMath.js's EOS_FORMS (Birch–Murnaghan
// 3rd and 2nd order, Vinet). Pyodide + numpy/scipy are heavy (several MB) so
// they are only imported the first time a fit is actually requested.

import { EOS_FORMS, DEFAULT_EOS_FORM } from './eosMath.js';

const PYODIDE_MODULE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pyodide.mjs';
const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/';

let pyodidePromise = null;

/**
 * Load Pyodide + numpy/scipy once and cache it. `onStatus(text)` is called
 * with human-readable progress; safe to omit.
 * @param {(text: string) => void} [onStatus]
 */
export function ensurePyodideReady(onStatus = () => {}) {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      onStatus('Loading Pyodide…');
      const { loadPyodide } = await import(PYODIDE_MODULE_URL);
      const pyodide = await loadPyodide({ indexURL: PYODIDE_INDEX_URL });
      onStatus('Loading numpy…');
      await pyodide.loadPackage('numpy');
      onStatus('Loading scipy…');
      await pyodide.loadPackage('scipy');
      onStatus('Ready');
      return pyodide;
    })().catch((error) => {
      pyodidePromise = null; // allow retry on next call
      const unavailable = new Error('SciPy fitting is unavailable offline; connect to the network and try again.');
      unavailable.cause = error;
      onStatus(unavailable.message);
      throw unavailable;
    });
  }
  return pyodidePromise;
}

// The EOS Python (forms, fits, checks) is one file shared with the crysviz
// Python package (crysviz.eos): docs/eos/eos_analysis.py, fetched once and
// run before each call's own lines.
const EOS_PYTHON_URL = new URL('./eos_analysis.py', import.meta.url);
let eosPythonPromise = null;

function eosPythonSource() {
  if (!eosPythonPromise) {
    eosPythonPromise = fetch(EOS_PYTHON_URL).then((response) => {
      if (!response.ok) throw new Error(`Could not load the EOS fitting code (${response.status}).`);
      return response.text();
    }).catch((error) => {
      eosPythonPromise = null; // allow a retry
      throw error;
    });
  }
  return eosPythonPromise;
}

/** What a fit that could not run at all returns; `failed` lets the panel say
 *  so instead of "Fit complete." over zeros. A fit that ran has `failed`
 *  null, 'not-converged' (params are the starting guesses) or 'no-errors'
 *  (fitted params, errors null: the covariance was infinite). Any number
 *  that was not finite arrives as null. Every result names its `form`, and
 *  `fixed` flags the parameters the form held (K0' = 4 in bm2), whose
 *  errors are null. */
function nullResult(nParams, form) {
  return {
    params: Array(nParams).fill(0), errors: Array(nParams).fill(undefined), fitStats: { rms: 0, maxRes: 0, nPoints: 0 },
    failed: 'error', form, fixed: Array(nParams).fill(false),
  };
}

// Every call names its inputs apart: runPythonAsync can yield before it runs
// (it loads imports first), so a reference fit started meanwhile would
// otherwise overwrite this call's globals.
let callCounter = 0;

/** Run `body` (Python that ends in a json.dumps([pv, ev]) expression) after
 *  EOS_PYTHON with `inputs` as Python globals, available in the body under
 *  the names `body(names)` gets. Resolves to the parsed [pv, ev], or null
 *  when Python failed (logged). */
async function runEOSPython(pyodide, inputs, body, label) {
  const tag = ++callCounter;
  const names = Object.fromEntries(Object.keys(inputs).map((k) => [k, `js_eos_${tag}_${k}`]));
  try {
    const source = await eosPythonSource();
    for (const [k, v] of Object.entries(inputs)) pyodide.globals.set(names[k], v);
    return JSON.parse(await pyodide.runPythonAsync(`${source}\n${body(names)}`));
  } catch (error) {
    console.error(`${label} failed:`, error);
    return null;
  } finally {
    for (const name of Object.values(names)) {
      try { pyodide.globals.delete(name); } catch { /* already gone */ }
    }
  }
}

function knownForm(form) {
  return EOS_FORMS[form] ? form : DEFAULT_EOS_FORM;
}

/**
 * Fit the P-V curve, and the E-V curve too if energies are provided (a
 * P/V-only dataset skips the E-V fit and returns evResult: null; an E/V-only
 * one — pressures null — skips the P-V fit and returns pvResult: null), in
 * the equation of state `form` (an EOS_FORMS id; default Birch–Murnaghan
 * 3rd order).
 * Returns { pvResult: {params:[V0,K0,K0Prime], errors, fitStats, form, fixed} | null,
 * evResult: {params:[E0,V0,K0,K0Prime], errors, fitStats, form, fixed} | null } — E0 is
 * the total energy (not an offset from minEnergy).
 * @param {number[]} volumes
 * @param {number[] | null} energies
 * @param {number[] | null} pressures
 * @param {(text: string) => void} [onStatus]
 * @param {{form?: string}} [options]
 */
export async function fitEOS(volumes, energies, pressures, onStatus = () => {}, { form = DEFAULT_EOS_FORM } = {}) {
  const pyodide = await ensurePyodideReady(onStatus);
  onStatus('Fitting with SciPy…');
  const id = knownForm(form);
  const hasEnergy = Array.isArray(energies) && energies.length > 0;
  const hasPressure = Array.isArray(pressures) && pressures.length > 0;
  if (!hasEnergy && !hasPressure) return { pvResult: null, evResult: nullResult(4, id) };
  const inputs = { volumes, ...(hasEnergy ? { energies } : {}), ...(hasPressure ? { pressures } : {}) };
  // fit_eos: the P-V fit when there are pressures, the E-V fit when there are
  // energies (started from the P-V fit's parameters); E0 is the total energy.
  const out = await runEOSPython(pyodide, inputs, (n) => `
r = fit_eos(np.array(${n.volumes}), ${hasEnergy ? `np.array(${n.energies})` : 'None'}, ${hasPressure ? `np.array(${n.pressures})` : 'None'}, ${JSON.stringify(id)})
json.dumps(_jsonable([r["pressure_volume"], r["energy_volume"]]), allow_nan=False)
`, 'EOS SciPy fitting');
  if (!out) {
    return { pvResult: hasPressure ? nullResult(3, id) : null, evResult: hasEnergy ? nullResult(4, id) : null };
  }
  const [pvResult, evResult] = out;
  return { pvResult, evResult };
}

/**
 * Fit just the P-V curve (used for the reference-dataset overlay), in `form`.
 * @param {number[]} volumes
 * @param {number[]} pressures
 * @param {(text: string) => void} [onStatus]
 * @param {{form?: string}} [options]
 */
export async function fitReferencePV(volumes, pressures, onStatus = () => {}, { form = DEFAULT_EOS_FORM } = {}) {
  const pyodide = await ensurePyodideReady(onStatus);
  const id = knownForm(form);
  const out = await runEOSPython(pyodide, { volumes, pressures },
    (n) => `json.dumps(_jsonable([fit_eos(np.array(${n.volumes}), None, np.array(${n.pressures}), ${JSON.stringify(id)})["pressure_volume"], None]), allow_nan=False)`,
    'Reference P-V fit');
  return out?.[0] ?? nullResult(3, id);
}

/**
 * The checks of a fit (eos_analysis.py analyze_eos): parameter warnings,
 * points that do not fit (leave-one-out), two branches instead of one (a
 * jump: where, both branches' fits, the transition pressure), and volume
 * steps the compressibility cannot explain. `jumps` false skips the
 * leave-one-out and branch searches (n + 2 (n - 7) small fits). Resolves to
 * analyze_eos's result, or null when Python failed (logged).
 * @param {number[]} volumes
 * @param {number[] | null} energies
 * @param {number[] | null} pressures
 * @param {{form?: string, nAtoms?: number | null, jumps?: boolean}} [options]
 */
export async function analyzeEOS(volumes, energies, pressures, { form = DEFAULT_EOS_FORM, nAtoms = null, jumps = true } = {}) {
  const pyodide = await ensurePyodideReady();
  const id = knownForm(form);
  const hasEnergy = Array.isArray(energies) && energies.length > 0;
  const hasPressure = Array.isArray(pressures) && pressures.length > 0;
  const inputs = { volumes, ...(hasEnergy ? { energies } : {}), ...(hasPressure ? { pressures } : {}) };
  const atoms = Number.isInteger(nAtoms) && nAtoms > 0 ? String(nAtoms) : 'None';
  return runEOSPython(pyodide, inputs, (n) => `
json.dumps(analyze_eos(np.array(${n.volumes}), ${hasEnergy ? `np.array(${n.energies})` : 'None'}, ${hasPressure ? `np.array(${n.pressures})` : 'None'}, ${JSON.stringify(id)}, ${atoms}, ${jumps ? 'True' : 'False'}), allow_nan=False)
`, 'EOS checks');
}
