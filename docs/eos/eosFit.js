// SciPy (via Pyodide, in-browser) Birch-Murnaghan curve fitting for the EOS
// panel. Pyodide + numpy/scipy are heavy (several MB) so they are only
// imported the first time a fit is actually requested.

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

const BM_PYTHON_FUNCTIONS = `
import numpy as np
from scipy.optimize import curve_fit

def birch_murnaghan_energy(V, E0, V0, K0, K0Prime):
    A3_GPA_TO_EV = 0.006241509
    eta = (V0 / V) ** (2/3)
    eta_minus_1 = eta - 1
    term1 = (eta_minus_1 ** 3) * K0Prime
    term2 = (eta_minus_1 ** 2) * (6 - 4 * eta)
    return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * (term1 + term2)

def birch_murnaghan_pressure(V, V0, K0, K0Prime):
    ratio = V0 / V
    r53 = ratio ** (5/3)
    r73 = ratio ** (7/3)
    r23 = ratio ** (2/3)
    term3 = 1 + (3/4) * (K0Prime - 4) * (r23 - 1)
    return (3 * K0 / 2) * (r73 - r53) * term3

def estimate_k0(volumes, pressures):
    v0 = volumes[np.argmin(np.abs(pressures))]
    sum_num, sum_den = 0.0, 0.0
    for i in range(len(volumes)):
        dV = volumes[i] - v0
        if abs(dV) / v0 < 0.05:
            sum_num += pressures[i] * dV
            sum_den += dV * dV
    return v0, (-v0 * (sum_num / sum_den) if sum_den != 0 else 300.0)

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

def fit_failed(params, errors):
    if any(p is None for p in params):
        return 'error'
    return 'no-errors' if any(e is None for e in errors) else None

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
            k0 = float(v0 * 2 * a / 0.006241509)
    return v0, k0
`;

/** What a fit that could not run at all returns; `failed` lets the panel say
 *  so instead of "Fit complete." over zeros. A fit that ran has `failed`
 *  null, 'not-converged' (params are the starting guesses) or 'no-errors'
 *  (fitted params, errors null: the covariance was infinite). Any number
 *  that was not finite arrives as null. */
function nullResult(nParams) {
  return { params: Array(nParams).fill(0), errors: Array(nParams).fill(undefined), fitStats: { rms: 0, maxRes: 0, nPoints: 0 }, failed: 'error' };
}

/** Fit just the Birch-Murnaghan P-V curve. Shared by the energy-less primary
 *  dataset path and the reference-dataset overlay. */
async function runPVFit(pyodide, volumes, pressures) {
  pyodide.globals.set('js_pv_volumes', volumes);
  pyodide.globals.set('js_pv_pressures', pressures);

  const pythonCode = `${BM_PYTHON_FUNCTIONS}
import json

volumes = np.array(js_pv_volumes)
pressures = np.array(js_pv_pressures)
v0_initial, k0_estimate = estimate_k0(volumes, pressures)

try:
    popt, pcov = curve_fit(
        birch_murnaghan_pressure, volumes, pressures,
        p0=[v0_initial, k0_estimate, 4.0], maxfev=5000
    )
    errors = fit_errors(pcov, 3)
    res = pressures - birch_murnaghan_pressure(volumes, *popt)
    rms = finite_or_none(np.sqrt(np.mean(res ** 2)))
    max_res = finite_or_none(np.max(np.abs(res)))
    params = [finite_or_none(x) for x in popt]
    failed = fit_failed(params, errors)
except Exception:
    params = [finite_or_none(x) for x in (v0_initial, k0_estimate, 4.0)]
    errors = [None, None, None]
    rms = 0.0
    max_res = 0.0
    failed = 'not-converged'

json.dumps({'params': params, 'errors': errors, 'failed': failed,
            'fitStats': {'rms': rms, 'maxRes': max_res, 'nPoints': int(len(pressures))}},
           allow_nan=False)
`;

  try {
    const resultJson = await pyodide.runPythonAsync(pythonCode);
    return JSON.parse(resultJson);
  } catch (error) {
    console.error('P-V fit failed:', error);
    return nullResult(3);
  }
}

/** Fit just the Birch-Murnaghan E-V curve: the pressure-less dataset path
 *  (frames that carry an energy but no stress). Its starting guesses come
 *  from the points themselves (estimate_ev_start), not from a P-V fit. E0 in
 *  the result is the total energy. */
async function runEVFit(pyodide, volumes, energies) {
  pyodide.globals.set('js_ev_volumes', volumes);
  pyodide.globals.set('js_ev_energies', energies);

  const pythonCode = `${BM_PYTHON_FUNCTIONS}
import json

volumes = np.array(js_ev_volumes)
energies = np.array(js_ev_energies)
min_energy = float(np.min(energies))
v0_initial, k0_initial = estimate_ev_start(volumes, energies)

try:
    popt, pcov = curve_fit(
        lambda V, E0, V0, K0, K0Prime: birch_murnaghan_energy(V, E0, V0, K0, K0Prime) + min_energy,
        volumes, energies,
        p0=[0.0, v0_initial, k0_initial, 4.0], maxfev=5000
    )
    errors = fit_errors(pcov, 4)
    res = energies - (birch_murnaghan_energy(volumes, *popt) + min_energy)
    rms = finite_or_none(np.sqrt(np.mean(res ** 2)))
    max_res = finite_or_none(np.max(np.abs(res)))
    params = [finite_or_none(x) for x in popt]
    failed = fit_failed(params, errors)
except Exception:
    params = [0.0, v0_initial, k0_initial, 4.0]
    errors = [None, None, None, None]
    rms = 0.0
    max_res = 0.0
    failed = 'not-converged'

json.dumps({'params': params, 'errors': errors, 'failed': failed,
            'fitStats': {'rms': rms, 'maxRes': max_res, 'nPoints': int(len(energies))}},
           allow_nan=False)
`;

  try {
    const result = JSON.parse(await pyodide.runPythonAsync(pythonCode));
    if (result.params[0] != null) result.params[0] += Math.min(...energies);
    return result;
  } catch (error) {
    console.error('E-V fit failed:', error);
    return nullResult(4);
  }
}

/**
 * Fit the P-V curve, and the E-V curve too if energies are provided (a
 * P/V-only dataset skips the E-V fit and returns evResult: null; an E/V-only
 * one — pressures null — skips the P-V fit and returns pvResult: null).
 * Returns { pvResult: {params:[V0,K0,K0Prime], errors, fitStats} | null,
 * evResult: {params:[E0,V0,K0,K0Prime], errors, fitStats} | null } — E0 is
 * the total energy (not an offset from minEnergy).
 * @param {number[]} volumes
 * @param {number[] | null} energies
 * @param {number[] | null} pressures
 * @param {(text: string) => void} [onStatus]
 */
export async function fitEOS(volumes, energies, pressures, onStatus = () => {}) {
  const pyodide = await ensurePyodideReady(onStatus);
  onStatus('Fitting with SciPy…');
  const hasEnergy = Array.isArray(energies) && energies.length > 0;
  const hasPressure = Array.isArray(pressures) && pressures.length > 0;

  if (!hasPressure) {
    const evResult = hasEnergy ? await runEVFit(pyodide, volumes, energies) : nullResult(4);
    return { pvResult: null, evResult };
  }
  if (!hasEnergy) {
    const pvResult = await runPVFit(pyodide, volumes, pressures);
    return { pvResult, evResult: null };
  }

  pyodide.globals.set('js_volumes', volumes);
  pyodide.globals.set('js_energies', energies);
  pyodide.globals.set('js_pressures', pressures);

  const pythonCode = `${BM_PYTHON_FUNCTIONS}
import json

volumes = np.array(js_volumes)
energies = np.array(js_energies)
pressures = np.array(js_pressures)

min_energy_idx = np.argmin(energies)
evV0_initial = float(volumes[min_energy_idx])
min_pressure_idx = np.argmin(np.abs(pressures))
pvV0_initial = float(volumes[min_pressure_idx])
v0_offset = 1e-10 * max(pvV0_initial, evV0_initial)
pvV0_initial += v0_offset
evV0_initial -= v0_offset

_, pvK0_estimate = estimate_k0(volumes, pressures)

try:
    pv_popt, pv_pcov = curve_fit(
        birch_murnaghan_pressure, volumes, pressures,
        p0=[pvV0_initial, pvK0_estimate, 4.0], maxfev=5000
    )
    pv_errors = fit_errors(pv_pcov, 3)
    pv_res = pressures - birch_murnaghan_pressure(volumes, *pv_popt)
    pv_rms = finite_or_none(np.sqrt(np.mean(pv_res ** 2)))
    pv_max_res = finite_or_none(np.max(np.abs(pv_res)))
    pv_failed = fit_failed([finite_or_none(x) for x in pv_popt], pv_errors)
except Exception:
    pv_popt = [pvV0_initial, pvK0_estimate, 4.0]
    pv_errors = [None, None, None]
    pv_rms = 0.0
    pv_max_res = 0.0
    pv_failed = 'not-converged'

min_energy = float(np.min(energies))
try:
    ev_popt, ev_pcov = curve_fit(
        lambda V, E0, V0, K0, K0Prime: birch_murnaghan_energy(V, E0, V0, K0, K0Prime) + min_energy,
        volumes, energies,
        p0=[0.0, float(pv_popt[0]), float(pv_popt[1]), float(pv_popt[2])], maxfev=5000
    )
    ev_errors = fit_errors(ev_pcov, 4)
    ev_res = energies - (birch_murnaghan_energy(volumes, *ev_popt) + min_energy)
    ev_rms = finite_or_none(np.sqrt(np.mean(ev_res ** 2)))
    ev_max_res = finite_or_none(np.max(np.abs(ev_res)))
    ev_failed = fit_failed([finite_or_none(x) for x in ev_popt], ev_errors)
except Exception:
    ev_popt = [0.0, float(pv_popt[0]), float(pv_popt[1]), float(pv_popt[2])]
    ev_errors = [None, None, None, None]
    ev_rms = 0.0
    ev_max_res = 0.0
    ev_failed = 'not-converged'

result_json = json.dumps([
    {'params': [finite_or_none(x) for x in pv_popt], 'errors': pv_errors, 'failed': pv_failed,
     'fitStats': {'rms': pv_rms, 'maxRes': pv_max_res, 'nPoints': int(len(pressures))}},
    {'params': [finite_or_none(x) for x in ev_popt], 'errors': ev_errors, 'failed': ev_failed,
     'fitStats': {'rms': ev_rms, 'maxRes': ev_max_res, 'nPoints': int(len(energies))}},
], allow_nan=False)
result_json
`;

  try {
    const resultJson = await pyodide.runPythonAsync(pythonCode);
    const [pvResult, evResult] = JSON.parse(resultJson);
    const minEnergy = Math.min(...energies);
    if (evResult.params[0] != null) evResult.params[0] += minEnergy;
    return { pvResult, evResult };
  } catch (error) {
    console.error('EOS SciPy fitting failed:', error);
    return { pvResult: nullResult(3), evResult: nullResult(4) };
  }
}

/**
 * Fit just the P-V curve (used for the reference-dataset overlay).
 * @param {(text: string) => void} [onStatus]
 */
export async function fitReferencePV(volumes, pressures, onStatus = () => {}) {
  const pyodide = await ensurePyodideReady(onStatus);
  return runPVFit(pyodide, volumes, pressures);
}
