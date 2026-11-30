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

const EOS_PYTHON = `
import json
import numpy as np
from scipy.optimize import curve_fit

A3_GPA_TO_EV = 0.006241509

def bm3_energy(V, E0, V0, K0, K0Prime):
    eta = (V0 / V) ** (2/3)
    eta_minus_1 = eta - 1
    term1 = (eta_minus_1 ** 3) * K0Prime
    term2 = (eta_minus_1 ** 2) * (6 - 4 * eta)
    return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * (term1 + term2)

def bm3_pressure(V, V0, K0, K0Prime):
    ratio = V0 / V
    r53 = ratio ** (5/3)
    r73 = ratio ** (7/3)
    r23 = ratio ** (2/3)
    term3 = 1 + (3/4) * (K0Prime - 4) * (r23 - 1)
    return (3 * K0 / 2) * (r73 - r53) * term3

# Vinet, PRB 35, 1945 (1987); the energy as in ASE (PRB 70, 224107).
def vinet_energy(V, E0, V0, K0, K0Prime):
    x = (V / V0) ** (1/3)
    eta = 1.5 * (K0Prime - 1)
    return E0 + (2 * K0 * V0 / (K0Prime - 1) ** 2) * A3_GPA_TO_EV * (
        2 - (5 + 3 * K0Prime * (x - 1) - 3 * x) * np.exp(-eta * (x - 1)))

def vinet_pressure(V, V0, K0, K0Prime):
    x = (V / V0) ** (1/3)
    return 3 * K0 * (1 - x) / x ** 2 * np.exp(1.5 * (K0Prime - 1) * (1 - x))

# The form ids of eosMath.js's EOS_FORMS. bm2 is bm3 with K0' held at 4.
FORMS = {
    'bm3': (bm3_energy, bm3_pressure, None),
    'bm2': (bm3_energy, bm3_pressure, 4.0),
    'vinet': (vinet_energy, vinet_pressure, None),
}

def estimate_k0(volumes, pressures):
    v0 = volumes[np.argmin(np.abs(pressures))]
    sum_num, sum_den = 0.0, 0.0
    for i in range(len(volumes)):
        dV = volumes[i] - v0
        if abs(dV) / v0 < 0.05:
            sum_num += pressures[i] * dV
            sum_den += dV * dV
    return v0, (-v0 * (sum_num / sum_den) if sum_den != 0 else 300.0)

# Starting guesses for an E-V fit with no P-V fit to start from: the vertex
# of a parabola through the points for V0 (the lowest point when the vertex
# lies outside them) and its curvature for K0 = V d2E/dV2, in GPa.
def estimate_ev_start(volumes, energies):
    v0 = float(volumes[np.argmin(energies)])
    k0 = 100.0
    if len(volumes) >= 3:
        a, b, _ = np.polyfit(volumes, energies, 2)
        if a > 0:
            vertex = -b / (2 * a)
            if np.min(volumes) <= vertex <= np.max(volumes):
                v0 = float(vertex)
            k0 = float(v0 * 2 * a / A3_GPA_TO_EV)
    return v0, k0

# JSON has no Infinity or NaN: json.dumps writes them anyway and JSON.parse
# then rejects the whole result, so non-finite numbers cross as null.
def finite_or_none(x):
    x = float(x)
    return x if np.isfinite(x) else None

# curve_fit returns an infinite covariance when it cannot estimate one (no
# more points than parameters, or degenerate data): the fit has no errors,
# and is reported as not converged ('no-errors') with its values.
def fit_errors(pcov, n):
    if pcov is None:
        return [None] * n
    with np.errstate(invalid='ignore'):
        return [finite_or_none(x) for x in np.sqrt(np.diag(pcov))]

def run_fit(form, model, x, y, p0):
    """Fit model(V, ..., K0Prime) to (x, y) from p0 (K0Prime last). A form
    that fixes K0Prime fits the other parameters only; its K0Prime comes
    back as the fixed value, error None, fixed True. Never raises: a fit that
    does not converge returns its starting guesses, failed 'not-converged'."""
    fixed_k0p = FORMS[form][2]
    n = len(p0)
    fixed = [False] * (n - 1) + [fixed_k0p is not None]
    stats = {'rms': 0.0, 'maxRes': 0.0, 'nPoints': int(len(y))}
    free_p0 = list(p0[:-1]) if fixed_k0p is not None else list(p0)
    try:
        if fixed_k0p is None:
            popt, pcov = curve_fit(model, x, y, p0=free_p0, maxfev=5000)
            popt = list(popt)
            errors = fit_errors(pcov, n)
        else:
            popt, pcov = curve_fit(lambda V, *p: model(V, *p, fixed_k0p), x, y, p0=free_p0, maxfev=5000)
            popt = list(popt) + [fixed_k0p]
            errors = fit_errors(pcov, n - 1) + [None]
        res = y - model(x, *popt)
        stats['rms'] = finite_or_none(np.sqrt(np.mean(res ** 2)))
        stats['maxRes'] = finite_or_none(np.max(np.abs(res)))
        params = [finite_or_none(v) for v in popt]
        free_errors = [e for e, f in zip(errors, fixed) if not f]
        if any(p is None for p in params):
            failed = 'error'
        elif any(e is None for e in free_errors):
            failed = 'no-errors'
        else:
            failed = None
    except Exception:
        guess = free_p0 + ([fixed_k0p] if fixed_k0p is not None else [])
        params = [finite_or_none(v) for v in guess]
        errors = [None] * n
        failed = 'not-converged'
    return {'params': params, 'errors': errors, 'failed': failed, 'fitStats': stats,
            'form': form, 'fixed': fixed}

def fit_pv(form, volumes, pressures, v0_initial=None):
    v0_est, k0_est = estimate_k0(volumes, pressures)
    v0 = v0_est if v0_initial is None else v0_initial
    return run_fit(form, FORMS[form][1], volumes, pressures, [v0, k0_est, 4.0])

def fit_ev(form, volumes, energies, start):
    """E0 comes back relative to the lowest energy (the JS side adds it)."""
    energy = FORMS[form][0]
    min_energy = float(np.min(energies))
    model = lambda V, E0, V0, K0, K0Prime: energy(V, E0, V0, K0, K0Prime) + min_energy
    return run_fit(form, model, volumes, energies, [0.0] + list(start))
`;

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
  for (const [k, v] of Object.entries(inputs)) pyodide.globals.set(names[k], v);
  try {
    return JSON.parse(await pyodide.runPythonAsync(`${EOS_PYTHON}\n${body(names)}`));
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
  const q = JSON.stringify(id);

  let body;
  if (!hasPressure) {
    if (!hasEnergy) return { pvResult: null, evResult: nullResult(4, id) };
    body = (n) => `
volumes = np.array(${n.volumes})
energies = np.array(${n.energies})
json.dumps([None, fit_ev(${q}, volumes, energies, estimate_ev_start(volumes, energies) + (4.0,))], allow_nan=False)
`;
  } else if (!hasEnergy) {
    body = (n) => `
json.dumps([fit_pv(${q}, np.array(${n.volumes}), np.array(${n.pressures})), None], allow_nan=False)
`;
  } else {
    // The E-V fit starts from the P-V fit's parameters (or its guesses).
    body = (n) => `
volumes = np.array(${n.volumes})
energies = np.array(${n.energies})
pressures = np.array(${n.pressures})
pv_v0 = float(volumes[np.argmin(np.abs(pressures))])
pv_v0 += 1e-10 * max(pv_v0, float(volumes[np.argmin(energies)]))
pv = fit_pv(${q}, volumes, pressures, pv_v0)
start = pv['params'] if all(p is not None for p in pv['params']) else [pv_v0, estimate_k0(volumes, pressures)[1], 4.0]
json.dumps([pv, fit_ev(${q}, volumes, energies, start)], allow_nan=False)
`;
  }
  const inputs = { volumes, ...(hasEnergy ? { energies } : {}), ...(hasPressure ? { pressures } : {}) };
  const out = await runEOSPython(pyodide, inputs, body, 'EOS SciPy fitting');
  if (!out) {
    return { pvResult: hasPressure ? nullResult(3, id) : null, evResult: hasEnergy ? nullResult(4, id) : null };
  }
  const [pvResult, evResult] = out;
  if (evResult?.params[0] != null) evResult.params[0] += Math.min(...energies);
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
    (n) => `json.dumps([fit_pv(${JSON.stringify(id)}, np.array(${n.volumes}), np.array(${n.pressures})), None], allow_nan=False)`,
    'Reference P-V fit');
  return out?.[0] ?? nullResult(3, id);
}
