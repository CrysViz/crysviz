"""Equation-of-state fits and checks for CrysViz.

One file, two users: the CrysViz app runs it in the browser through Pyodide
(docs/eos/eosFit.js fetches it), and Python scripts import it as
``crysviz.eos`` (numpy and scipy only, no viewer). The app's numbers and a
script's are therefore the same.

Units: volumes in Å³ and energies in eV, both per cell; pressures and bulk
moduli in GPa (compression positive).

Forms (``form``): ``"bm3"`` Birch–Murnaghan 3rd order, ``"bm2"`` 2nd order
(K0' held at 4), ``"vinet"``.

Public API
    energy, pressure       the curves of a form
    fit_eos                E–V and/or P–V fit
    check_parameters       unphysical or unreliable fit parameters
    find_outliers          points that do not fit (leave-one-out)
    find_transition        two branches instead of one (a jump)
    volume_steps           volume steps the compressibility cannot explain
    analyze_eos            all of the above in one call (what the app runs)

Every result is plain JSON-ready Python (dicts, lists, floats, None).
"""

import json  # noqa: F401  (the app's calls end in json.dumps)
import math

import numpy as np
from scipy.optimize import brentq, curve_fit

__all__ = [
    "FORMS", "DEFAULTS", "energy", "pressure", "fit_eos", "check_parameters",
    "find_outliers", "find_transition", "volume_steps", "analyze_eos",
]

A3_GPA_TO_EV = 0.006241509


# ---- the forms ---------------------------------------------------------------

def bm3_energy(V, E0, V0, K0, K0Prime):
    eta = (V0 / V) ** (2/3)
    eta_minus_1 = eta - 1
    term1 = (eta_minus_1 ** 3) * K0Prime
    term2 = (eta_minus_1 ** 2) * (6 - 4 * eta)
    return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * (term1 + term2)


def bm3_pressure(V, V0, K0, K0Prime):
    ratio = V0 / V
    r23 = ratio ** (2/3)
    r53 = ratio * r23        # (V0/V)^(5/3) and ^(7/3) from the one power:
    r73 = r53 * r23          # the fits evaluate this thousands of times
    term3 = 1 + (3/4) * (K0Prime - 4) * (r23 - 1)
    return (3 * K0 / 2) * (r73 - r53) * term3


# Vinet, PRB 35, 1945 (1987); the energy as in ASE (PRB 70, 224107):
#   E0 + 2 K0 V0 / (K0' - 1)^2 [2 - (5 + 3 K0' (x - 1) - 3 x) exp(-t)],
# t = 1.5 (K0' - 1)(x - 1). It divides by (K0' - 1)^2, and its bracket
# cancels to ~t^2: near K0' = 1 it loses every digit, at K0' = 1 it divides
# by zero. There it is written as E0 + 9 K0 V0 (x - 1)^2 g(t), with
# g(t) = (1 - (1 + t) exp(-t)) / t^2 (a series for small t): the same curve,
# finite at K0' = 1 (g = 1/2, the limit E0 + 9/2 K0 V0 (x - 1)^2).
def _vinet_g(t):
    t = np.atleast_1d(np.asarray(t, dtype=float))
    g = np.empty_like(t)
    small = np.abs(t) < 1e-2
    big = t[~small]
    g[~small] = (-np.expm1(-big) - big * np.exp(-big)) / (big * big)
    # (1 - (1 + t) e^-t) / t^2 = sum over k >= 2 of (-1)^k (k - 1) t^(k-2) / k!
    ts = t[small]
    series, term = np.zeros_like(ts), np.full_like(ts, 0.5)  # t^(k-2) / k! at k = 2
    for k in range(2, 10):
        series += (-1) ** k * (k - 1) * term
        term = term * ts / (k + 1)
    g[small] = series
    return g


def vinet_energy(V, E0, V0, K0, K0Prime):
    x = (V / V0) ** (1/3)
    if np.ndim(K0Prime) == 0 and abs(K0Prime - 1) >= 0.05:
        eta = 1.5 * (K0Prime - 1)
        return E0 + (2 * K0 * V0 / (K0Prime - 1) ** 2) * A3_GPA_TO_EV * (
            2 - (5 + 3 * K0Prime * (x - 1) - 3 * x) * np.exp(-eta * (x - 1)))
    u = np.asarray(x - 1, dtype=float)
    g = _vinet_g(1.5 * (K0Prime - 1) * u).reshape(np.broadcast(u, K0Prime).shape)
    return E0 + 9 * K0 * V0 * A3_GPA_TO_EV * u ** 2 * g


def vinet_pressure(V, V0, K0, K0Prime):
    x = (V / V0) ** (1/3)
    return 3 * K0 * (1 - x) / x ** 2 * np.exp(1.5 * (K0Prime - 1) * (1 - x))


# form id -> (energy, pressure, K0' held fixed or None). The ids are the app's
# (docs/eos/eosMath.js EOS_FORMS).
FORMS = {
    "bm3": (bm3_energy, bm3_pressure, None),
    "bm2": (bm3_energy, bm3_pressure, 4.0),
    "vinet": (vinet_energy, vinet_pressure, None),
}

# The thresholds of the checks (all can be passed to analyze_eos and friends).
DEFAULTS = {
    "outlier_threshold": 4.0,           # flag a point this many scatters off when left out
    "energy_floor_ev_per_atom": 1e-3,   # noise floor of E (eV per atom; per cell without n_atoms)
    "pressure_floor_gpa": 0.1,          # noise floor of P
    "min_points_outliers": 6,           # fewer: no leave-one-out check
    "max_outlier_fraction": 0.25,       # at most this share of the points is flagged
    "min_branch_points": 4,             # points per branch of a transition, at least (raised to
                                        # the fit's parameters + 2, so each branch can be cross-validated)
    "transition_improvement": 4.0,      # two branches must predict this much better than one
    "step_ratio": 3.0,                  # a volume step this many times the expected one
    "k0_max_gpa": 500.0,                # stiffer than diamond (~440 GPa)
    "k0prime_range": (1.0, 12.0),
    "consistency_tol": 0.05,            # E–V vs P–V: V0 and K0 within 5 %
    "relative_error_max": 0.5,          # a parameter whose error is half its value
    "soft_pressure_gpa": 10.0,          # compressed from 0 to this pressure ...
    "soft_max_volume_change": 0.30,     # ... the volume shrinks by at most this fraction
}


def _check_form(form):
    if form not in FORMS:
        raise ValueError(f"form must be one of {', '.join(FORMS)}, not {form!r}")


def energy(V, E0, V0, K0, K0Prime, form="bm3"):
    """E(V) in eV of a form (K0' is ignored by bm2, which holds it at 4)."""
    _check_form(form)
    e, _, fixed = FORMS[form]
    return e(np.asarray(V, dtype=float), E0, V0, K0, fixed if fixed is not None else K0Prime)


def pressure(V, V0, K0, K0Prime, form="bm3"):
    """P(V) in GPa of a form (K0' is ignored by bm2, which holds it at 4)."""
    _check_form(form)
    _, p, fixed = FORMS[form]
    return p(np.asarray(V, dtype=float), V0, K0, fixed if fixed is not None else K0Prime)


# ---- fitting -----------------------------------------------------------------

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
# then rejects the whole result, so non-finite numbers cross as None (null).
def finite_or_none(x):
    if x is None:
        return None
    x = float(x)
    return x if np.isfinite(x) else None


# curve_fit returns an infinite covariance when it cannot estimate one (no
# more points than parameters, or degenerate data): the fit has no errors,
# and is reported as not converged ('no-errors') with its values.
def fit_errors(pcov, n):
    if pcov is None:
        return [None] * n
    with np.errstate(invalid="ignore"):
        return [finite_or_none(x) for x in np.sqrt(np.diag(pcov))]


def _curve_fit(form, model, x, y, p0):
    """curve_fit with K0' (the last parameter) held when the form holds it;
    returns (params, pcov or None) over all parameters. Raises on failure."""
    import warnings
    fixed_k0p = FORMS[form][2]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # OptimizeWarning: covariance not estimated
        if fixed_k0p is None:
            popt, pcov = curve_fit(model, x, y, p0=list(p0), maxfev=5000)
            return list(popt), pcov
        popt, pcov = curve_fit(lambda V, *p: model(V, *p, fixed_k0p), x, y, p0=list(p0[:-1]), maxfev=5000)
        return list(popt) + [fixed_k0p], pcov


def run_fit(form, model, x, y, p0):
    """Fit model(V, ..., K0Prime) to (x, y) from p0 (K0Prime last). A form
    that fixes K0Prime fits the other parameters only; its K0Prime comes
    back as the fixed value, error None, fixed True. Never raises: a fit that
    does not converge returns its starting guesses, failed 'not-converged'."""
    fixed_k0p = FORMS[form][2]
    n = len(p0)
    fixed = [False] * (n - 1) + [fixed_k0p is not None]
    stats = {"rms": 0.0, "maxRes": 0.0, "nPoints": int(len(y))}
    try:
        popt, pcov = _curve_fit(form, model, x, y, p0)
        errors = fit_errors(pcov, n - 1 if fixed_k0p is not None else n)
        if fixed_k0p is not None:
            errors = errors + [None]
        res = y - model(x, *popt)
        stats["rms"] = finite_or_none(np.sqrt(np.mean(res ** 2)))
        stats["maxRes"] = finite_or_none(np.max(np.abs(res)))
        params = [finite_or_none(v) for v in popt]
        free_errors = [e for e, f in zip(errors, fixed) if not f]
        if any(p is None for p in params):
            failed = "error"
        elif any(e is None for e in free_errors):
            failed = "no-errors"
        else:
            failed = None
    except Exception:
        guess = list(p0[:-1]) + [fixed_k0p] if fixed_k0p is not None else list(p0)
        params = [finite_or_none(v) for v in guess]
        errors = [None] * n
        failed = "not-converged"
    return {"params": params, "errors": errors, "failed": failed, "fitStats": stats,
            "form": form, "fixed": fixed}


def fit_pv(form, volumes, pressures, v0_initial=None):
    v0_est, k0_est = estimate_k0(volumes, pressures)
    v0 = v0_est if v0_initial is None else v0_initial
    return run_fit(form, FORMS[form][1], volumes, pressures, [v0, k0_est, 4.0])


# An E–V fit as curve_fit can resolve it. curve_fit (MINPACK) takes its
# derivatives by finite differences with steps relative to each parameter,
# so two things go wrong with total energies of hundreds of eV: a model that
# returns them carries rounding of |E| x 1e-16 (1e-13 eV), about what a
# relative step in K0 or K0' changes, and an E0 that starts at (or ends
# near) exactly 0 gets a step of nothing. Both made fits of clean data stop
# off the minimum or come back without errors ('no-errors'). So the energies
# are fitted relative to their lowest, and E0 is carried shifted by a
# constant c to sit near 2x the energies' spread, never near 0; the shift
# does not change the fit or E0's error.
def _energy_problem(form, V, E, shape, e0=None):
    """(model, y, p0, c, base) for an E–V fit started from shape [V0, K0,
    K0'] and e0 (E0 on the energies' scale; None: the offset that best fits
    the shape). Fitted E0 = params[0] - c + base on the energies' scale."""
    e = FORMS[form][0]
    base = float(np.min(E))
    y = E - base
    with np.errstate(all="ignore"):
        e0 = float(np.mean(y - e(V, 0.0, *shape))) if e0 is None else float(e0) - base
        span = float(np.max(y) - np.min(y))
    if not np.isfinite(e0):
        e0 = 0.0
    s = 2.0 * span if np.isfinite(span) and span > 0 else 1.0
    c = s - e0

    def model(V, E0, V0, K0, K0Prime):
        return e(V, E0 - c, V0, K0, K0Prime)
    return model, y, [s] + list(shape), c, base


def _energy_refit(form, V, E, params):
    """A leave-one-out E–V refit from params (E0 absolute): the fitted
    params, E0 absolute. Raises on failure."""
    model, y, p0, c, base = _energy_problem(form, V, E, params[1:], params[0])
    popt, _ = _curve_fit(form, model, V, y, p0)
    return [popt[0] - c + base] + list(popt[1:])


def fit_ev(form, volumes, energies, start):
    """E0 comes back relative to the lowest energy (fit_eos adds it back)."""
    model, y, p0, c, _ = _energy_problem(form, volumes, energies, list(start))
    r = run_fit(form, model, volumes, y, p0)
    if r["params"][0] is not None:
        r["params"][0] -= c
    return r


def _named(result, keys):
    """A fit result with its parameters also under their names."""
    if result is None:
        return None
    out = dict(result)
    for k, v in zip(keys, result["params"]):
        out[k] = v
    return out


# Points no fit can use: the checks say so (BAD_INPUT, failed "error") instead
# of raising from deep inside numpy or scipy. The app never sends these (it
# drops such points first); a script can.
def _input_problem(V, E, P):
    """What makes the points unusable, in words, or None."""
    if V.ndim != 1:
        return "the volumes must be a list of numbers"
    for name, a in (("energies", E), ("pressures", P)):
        if a is not None and len(a) and a.shape != V.shape:
            return f"{len(V)} volumes but {len(a)} {name}: one of each per point"
    bad = np.flatnonzero(~(np.isfinite(V) & (V > 0)))
    if len(bad):
        return f"volume {int(bad[0])} is {V[bad[0]]!r}: every volume must be a positive number"
    return None


def _failed_fit(form, n_params, n_points, note):
    """A fit that could not run, in the shape of run_fit's results."""
    fixed_k0p = FORMS[form][2]
    params = [None] * n_params
    if fixed_k0p is not None:
        params[-1] = fixed_k0p
    return {"params": params, "errors": [None] * n_params, "failed": "error",
            "fitStats": {"rms": None, "maxRes": None, "nPoints": int(n_points)},
            "form": form, "fixed": [False] * (n_params - 1) + [fixed_k0p is not None], "note": note}


def fit_eos(volumes, energies=None, pressures=None, form="bm3"):
    """Fit the equation of state ``form`` to the points.

    The P–V fit runs when pressures are given, the E–V fit when energies are
    (it starts from the P–V fit's parameters when there is one). Returns
    ``{"form", "energy_volume", "pressure_volume"}``; each fit is a dict with
    ``params`` ([E0, V0, K0, K0Prime] or [V0, K0, K0Prime]), the same under
    their names (``E0`` is the total energy), ``errors``, ``fitStats``
    (rms, maxRes, nPoints), ``failed`` (None, "not-converged": the values are
    the starting guesses, "no-errors": the covariance was infinite, "error"),
    and ``fixed`` (K0' of bm2). A missing quantity gives None. Points no fit
    can use (a volume that is not a positive number, lengths that differ)
    give failed "error" and a ``note`` saying why.
    """
    _check_form(form)
    V = np.asarray(volumes, dtype=float)
    E = None if energies is None else np.asarray(energies, dtype=float)
    P = None if pressures is None else np.asarray(pressures, dtype=float)
    problem = _input_problem(V, E, P)
    if problem:
        has = lambda a: a is not None and len(a) > 0  # noqa: E731
        return {"form": form,
                "energy_volume": _named(_failed_fit(form, 4, len(V), problem), ["E0", "V0", "K0", "K0Prime"]) if has(E) else None,
                "pressure_volume": _named(_failed_fit(form, 3, len(V), problem), ["V0", "K0", "K0Prime"]) if has(P) else None}
    pv = ev = None
    if P is not None and len(P):
        pv_v0 = None
        if E is not None and len(E):
            # The P-V start nudged off the E-V start (as the app always did).
            pv_v0 = float(V[np.argmin(np.abs(P))])
            pv_v0 += 1e-10 * max(pv_v0, float(V[np.argmin(E)]))
        pv = fit_pv(form, V, P, pv_v0)
    if E is not None and len(E):
        if pv is not None:
            start = pv["params"] if all(p is not None for p in pv["params"]) else \
                [float(V[np.argmin(np.abs(P))]), estimate_k0(V, P)[1], 4.0]
        else:
            start = list(estimate_ev_start(V, E)) + [4.0]
        ev = fit_ev(form, V, E, start)
        if ev["params"][0] is not None:
            ev["params"][0] += float(np.min(E))
    return {"form": form, "energy_volume": _named(ev, ["E0", "V0", "K0", "K0Prime"]),
            "pressure_volume": _named(pv, ["V0", "K0", "K0Prime"])}


# ---- checks ------------------------------------------------------------------

def _settings(overrides):
    s = dict(DEFAULTS)
    for k, v in (overrides or {}).items():
        if k not in DEFAULTS:
            raise ValueError(f"unknown setting {k!r} (one of {', '.join(DEFAULTS)})")
        s[k] = v
    return s


def check_parameters(fit, volumes, **settings):
    """Warnings about a fit_eos result: K0 not positive or stiffer than
    k0_max_gpa, K0' outside k0prime_range, V0 outside the fitted volumes
    (extrapolated), a curve so soft that the volume shrinks by more than
    soft_max_volume_change from 0 to soft_pressure_gpa (TOO_SOFT), E–V and
    P–V fits disagreeing on V0 or K0 by more than consistency_tol, a
    parameter whose error is relative_error_max of its value or more, a fit
    that failed. Each warning is ``{"code", "fit": "E-V" | "P-V" | None,
    "message"}``."""
    s = _settings(settings)
    warnings = []
    vol = np.asarray(volumes, dtype=float)
    vol = vol[np.isfinite(vol)]
    vmin, vmax = (float(np.min(vol)), float(np.max(vol))) if len(vol) else (None, None)

    def add(code, which, message):
        warnings.append({"code": code, "fit": which, "message": message})

    fits = [("E-V", fit.get("energy_volume")), ("P-V", fit.get("pressure_volume"))]
    for which, r in fits:
        if r is None:
            continue
        if r["failed"] in ("error", "not-converged"):
            add("FIT_FAILED", which, f"The {which} fit did not converge; its numbers are not a result.")
            continue
        V0, K0, K0p = r["V0"], r["K0"], r["K0Prime"]
        if K0 is not None and K0 <= 0:
            add("K0_NOT_POSITIVE", which, f"{which}: K0 = {K0:.3g} GPa is not positive.")
        elif K0 is not None and K0 > s["k0_max_gpa"]:
            add("K0_LARGE", which, f"{which}: K0 = {K0:.4g} GPa is stiffer than {s['k0_max_gpa']:g} GPa (diamond is about 440).")
        lo, hi = s["k0prime_range"]
        if not r["fixed"][-1] and K0p is not None and not (lo <= K0p <= hi):
            add("K0PRIME_RANGE", which, f"{which}: K0' = {K0p:.3g} is outside {lo:g}–{hi:g} (typical 3–8).")
        if None not in (V0, K0, K0p) and K0 > 0:
            soft = _volume_change(r["form"], V0, K0, K0p, s["soft_pressure_gpa"])
            limit = s["soft_max_volume_change"]
            if soft is None or soft > limit:
                how = "more than 70 %" if soft is None else f"{100 * soft:.0f} %"
                add("TOO_SOFT", which, f"{which}: the volume shrinks by {how} from 0 to {s['soft_pressure_gpa']:g} GPa "
                                       f"(more than {100 * limit:.0f} %): unusually soft — check the points and the fit.")
        if V0 is not None and vmin is not None and not (vmin <= V0 <= vmax):
            add("V0_EXTRAPOLATED", which, f"{which}: V0 = {V0:.4g} Å³ lies outside the fitted volumes "
                                          f"({vmin:.4g}–{vmax:.4g} Å³): it is extrapolated.")
        names = ["V0", "K0", "K0Prime"] if which == "P-V" else ["E0", "V0", "K0", "K0Prime"]
        for name, value, err, fixed in zip(names, r["params"], r["errors"], r["fixed"]):
            if name == "E0" or fixed or value is None or err is None or value == 0:
                continue
            if err >= s["relative_error_max"] * abs(value):
                add("PARAM_UNCERTAIN", which, f"{which}: {name} = {value:.4g} ± {err:.2g}, its error is "
                                              f"{100 * err / abs(value):.0f} % of its value.")
    ev, pv = fit.get("energy_volume"), fit.get("pressure_volume")
    ok = lambda r: r is not None and r["failed"] not in ("error", "not-converged")  # noqa: E731
    if ok(ev) and ok(pv):
        tol = s["consistency_tol"]
        for name in ("V0", "K0"):
            a, b = ev[name], pv[name]
            if a is not None and b is not None and abs(a - b) > tol * max(abs(a), abs(b)):
                add("EV_PV_MISMATCH", None, f"The E–V and P–V fits disagree on {name} ({a:.4g} vs {b:.4g}, "
                                            f"more than {100 * tol:.0f} %): a jump, or stresses that do not "
                                            f"match the energies.")
    return warnings


def _volume_change(form, V0, K0, K0p, p_gpa):
    """(V(0) - V(p)) / V(0) on a fitted curve, or None when the curve does
    not reach p before the volume is down to 30 % of V0.

    The first volume below V0 where the pressure reaches p: walked down from
    V0 in 1 % steps, then refined. (Bracketing [0.3 V0, V0] at once missed
    it on BM3 curves with K0' below about 2.9, whose pressure turns back
    and is negative again at 0.3 V0: a stiff curve was called softer than
    70 %.)"""
    _, pres, fixed = FORMS[form]
    k0p = fixed if fixed is not None else K0p
    f = lambda v: pres(v, V0, K0, k0p) - p_gpa  # noqa: E731
    try:
        grid = V0 * np.linspace(1.0, 0.3, 71)
        with np.errstate(all="ignore"):
            above = np.asarray(f(grid)) >= 0
        if not above.any():
            return None
        k = int(np.argmax(above))
        if k == 0:
            return 0.0
        vp = brentq(f, grid[k], grid[k - 1], xtol=1e-10)
    except Exception:
        return None
    return float((V0 - vp) / V0)


def _quantity_model(form, quantity, y):
    """(model, start-from-fit) of one quantity for leave-one-out refits."""
    e, p, _ = FORMS[form]
    if quantity == "energy":
        return e
    return p


def _refit(form, quantity, V, y, params):
    """A fit of one quantity started from params (E0 absolute), for the
    leave-one-out refits: the fitted params. Raises on failure."""
    if quantity == "energy":
        return _energy_refit(form, V, y, params)
    return _curve_fit(form, FORMS[form][1], V, y, params)[0]


def _loo(form, quantity, V, y, params):
    """Leave-one-out residuals: point i predicted by a fit to the others,
    started from the full fit's params (fast). NaN where a refit fails."""
    model = _quantity_model(form, quantity, y)
    n = len(V)
    out = np.full(n, np.nan)
    for i in range(n):
        keep = np.arange(n) != i
        try:
            popt = _refit(form, quantity, V[keep], y[keep], params)
            out[i] = y[i] - model(V[i], *popt)
        except Exception:
            pass
    return out


def _robust_scale(r):
    r = r[np.isfinite(r)]
    if not len(r):
        return 0.0
    return 1.4826 * float(np.median(np.abs(r - np.median(r))))


def _floor(quantity, n_atoms, s):
    if quantity == "energy":
        return s["energy_floor_ev_per_atom"] * (n_atoms if n_atoms else 1)
    return s["pressure_floor_gpa"]


def _quantities(E, P):
    out = []
    if E is not None:
        out.append(("energy", E))
    if P is not None:
        out.append(("pressure", P))
    return out


def _full_params(form, quantity, V, y):
    """Parameters of a fit to one quantity (E0 absolute), or None."""
    if quantity == "energy":
        r = fit_eos(V, energies=y, form=form)["energy_volume"]
    else:
        r = fit_eos(V, pressures=y, form=form)["pressure_volume"]
    if r is None or r["failed"] in ("error", "not-converged") or any(v is None for v in r["params"]):
        return None
    return r["params"]


def _free_count(form, quantity):
    n = 4 if quantity == "energy" else 3
    return n - 1 if FORMS[form][2] is not None else n


def _leverage(form, quantity, V, params):
    """Diagonal of the hat matrix of a fit at params (numerical Jacobian of
    the free parameters): how strongly each point pulls on its own fit."""
    model = _quantity_model(form, quantity, None)
    fixed = FORMS[form][2] is not None
    free = list(params[:-1]) if fixed else list(params)

    def f(theta):
        full = list(theta) + ([params[-1]] if fixed else [])
        return model(V, *full)
    base = f(free)
    J = np.empty((len(V), len(free)))
    for j, t in enumerate(free):
        h = 1e-6 * max(abs(t), 1.0)
        bumped = list(free)
        bumped[j] = t + h
        J[:, j] = (f(bumped) - base) / h
    # Not clipped below 1: an isolated point (an end point far from the
    # rest) has a leverage of 0.99 and more, its own fit bends to it, and
    # left out it is predicted only roughly. Clipped at 0.95, as it was, its
    # score came out up to 50x too high and clean sets with such a point
    # were flagged 10-40 % of the time instead of about 1 %.
    try:
        H = J @ np.linalg.pinv(J.T @ J) @ J.T
        return np.clip(np.diag(H), 0.0, 1.0 - 1e-12)
    except Exception:
        return np.zeros(len(V))


def _loo_scores(form, quantity, V, y, params, floor):
    """For each point: its leave-one-out residual and its score, the residual
    over the scatter of the fit WITHOUT that point (so a bad point cannot
    inflate the yardstick it is measured with), corrected for its leverage
    (an end point is predicted less precisely) — an externally studentised
    residual. The scatter is at least the noise floor."""
    model = _quantity_model(form, quantity, y)
    n = len(V)
    dof = n - 1 - _free_count(form, quantity)
    lev = _leverage(form, quantity, V, params)
    r = np.full(n, np.nan)
    score = np.full(n, np.nan)
    for i in range(n):
        keep = np.arange(n) != i
        try:
            popt = _refit(form, quantity, V[keep], y[keep], params)
        except Exception:
            continue
        r[i] = y[i] - model(V[i], *popt)
        sse = float(np.sum((y[keep] - model(V[keep], *popt)) ** 2))
        scatter = math.sqrt(sse / dof) if dof > 0 else 0.0
        score[i] = abs(r[i]) * math.sqrt(1.0 - lev[i]) / max(scatter, floor)
    return r, score


def _outlier_threshold(base, n, dof):
    """The score a point must pass to be called an outlier: ``base`` (4), or
    more with few points. The score is Student-t distributed with ``dof``
    degrees of freedom, whose tails are heavy when dof is small (7 P–V
    points of BM3: 3): there 4 would flag a point of clean data in about one
    set in seven. The t quantile that a set of n clean points passes only
    once in a hundred (two-sided, Bonferroni over the n points) is the
    floor, so the false-alarm rate stays near 1 % whatever the size."""
    if dof < 1:
        return math.inf
    from scipy.stats import t as student_t
    return max(float(base), float(student_t.ppf(1.0 - 0.01 / (2.0 * n), dof)))


def find_outliers(volumes, energies=None, pressures=None, form="bm3", n_atoms=None, **settings):
    """Points that do not fit. Each point is predicted by a fit to all the
    others (leave-one-out), and the miss is measured against the scatter of
    that fit — the fit without the point, so a bad point cannot hide behind
    the scatter it causes itself — corrected for the point's leverage, and
    never against less than the noise floor (energy_floor_ev_per_atom ×
    n_atoms, pressure_floor_gpa). The worst point above outlier_threshold is
    flagged and left out, and the search repeats on the rest (several bad
    points cannot mask each other), up to max_outlier_fraction of the points.

    Returns ``{"checked", "reason", "points": [{"index", "volume", "quantity",
    "residual", "score"}], "scale": {quantity: noise floor}}``, worst first;
    indices are the input order. Needs min_points_outliers points: with
    fewer, nothing is tested (checked False) and ``needed`` says how many."""
    s = _settings(settings)
    _check_form(form)
    V = np.asarray(volumes, dtype=float)
    n = len(V)
    problem = _input_problem(V, None if energies is None else np.asarray(energies, dtype=float),
                             None if pressures is None else np.asarray(pressures, dtype=float))
    if problem:
        return {"checked": False, "reason": problem, "points": [], "scale": {}}
    if n < s["min_points_outliers"]:
        return {"checked": False, "reason": f"needs {s['min_points_outliers']} points, has {n}",
                "needed": int(s["min_points_outliers"]), "points": [], "scale": {}}
    E = None if energies is None else np.asarray(energies, dtype=float)
    P = None if pressures is None else np.asarray(pressures, dtype=float)
    points, scales = [], {}
    max_flagged = max(1, int(s["max_outlier_fraction"] * n))
    for quantity, y in _quantities(E, P):
        floor = _floor(quantity, n_atoms, s)
        scales[quantity] = floor
        remaining = np.arange(n)
        for _ in range(max_flagged):
            if len(remaining) < s["min_points_outliers"]:
                break
            params = _full_params(form, quantity, V[remaining], y[remaining])
            if params is None:
                break
            r, score = _loo_scores(form, quantity, V[remaining], y[remaining], params, floor)
            if not np.any(np.isfinite(score)):
                break
            k = int(np.nanargmax(score))
            dof = len(remaining) - 1 - _free_count(form, quantity)
            if not score[k] > _outlier_threshold(s["outlier_threshold"], len(remaining), dof):
                break
            i = int(remaining[k])
            points.append({"index": i, "volume": float(V[i]), "quantity": quantity,
                           "residual": float(r[k]), "score": float(score[k])})
            remaining = np.delete(remaining, k)
    points.sort(key=lambda p: -p["score"])
    return {"checked": True, "reason": None, "points": points, "scale": scales}


# The split search of find_transition ranks splits by their two fits' sum of
# squares. A branch that no curve of the form fits well (heavy-tailed noise,
# a branch far from V0) can wander for thousands of evaluations, and such fits
# were nearly all of the checks' time. For the ranking a fit stops after
# _SPLIT_MAXFEV evaluations, finished or not: an unfinished fit only ranks
# worse than it would, and the split that wins is fitted again in full.
_SPLIT_MAXFEV = 600


def _ranking_fit(form, quantity, V, y, start):
    """Params of a fit of one quantity started from start (E0 absolute),
    after at most _SPLIT_MAXFEV evaluations, converged or not; None when
    nothing finite comes out."""
    from scipy.optimize import leastsq
    fixed_k0p = FORMS[form][2]
    if quantity == "energy":
        model, yy, p0, c, base = _energy_problem(form, V, y, list(start[1:]), start[0])
    else:
        model, yy, p0, c, base = FORMS[form][1], y, list(start), 0.0, 0.0
    free = p0[:-1] if fixed_k0p is not None else p0
    full = (lambda p: list(p) + [fixed_k0p]) if fixed_k0p is not None else list  # noqa: E731
    with np.errstate(all="ignore"):
        try:
            p = leastsq(lambda q: model(V, *full(q)) - yy, free, maxfev=_SPLIT_MAXFEV)[0]
        except Exception:
            return None
    p = full(np.atleast_1d(p))
    if quantity == "energy":
        p[0] = p[0] - c + base
    p = [float(v) for v in p]
    return p if all(math.isfinite(v) for v in p) else None


def _sse(form, quantity, V, y, start=None):
    """(sum of squared residuals, params) of a fit to one quantity, or (inf,
    None). ``start``: params to start from (a neighbouring fit's), for the
    split search (_ranking_fit); from scratch without one, or when that fit
    gives nothing."""
    model = _quantity_model(form, quantity, y)
    if start is not None:
        params = _ranking_fit(form, quantity, V, y, start)
        if params is not None:
            return float(np.sum((y - model(V, *params)) ** 2)), params
    params = _full_params(form, quantity, V, y)
    if params is None:
        return math.inf, None
    return float(np.sum((y - model(V, *params)) ** 2)), params


def _branch_volume_at(form, ev_or_pv, p_gpa, vlo, vhi):
    """V on a branch where its pressure is p_gpa (bracketed in [vlo, vhi]), or None."""
    _, pres, fixed = FORMS[form]
    V0, K0, K0p = ev_or_pv
    k0p = fixed if fixed is not None else K0p
    f = lambda v: pres(v, V0, K0, k0p) - p_gpa  # noqa: E731
    try:
        if f(vlo) * f(vhi) > 0:
            return None
        return brentq(f, vlo, vhi, xtol=1e-10)
    except Exception:
        return None


def _enthalpy_crossing(form, low_ev, high_ev, vmin, vmax, p_range):
    """The pressure where the two branches' enthalpies cross (E–V fits
    [E0, V0, K0, K0']), with each branch's volume there; None when they do
    not cross within p_range."""
    e, _, fixed = FORMS[form]

    def enthalpy(params, p):
        E0, V0, K0, K0p = params
        k0p = fixed if fixed is not None else K0p
        v = _branch_volume_at(form, (V0, K0, k0p), p, 0.5 * vmin, 1.5 * vmax)
        if v is None:
            return None, None
        return float(e(v, E0, V0, K0, k0p) + p * v * A3_GPA_TO_EV), v

    lo, hi = p_range
    grid = np.linspace(lo, hi, 241)
    prev = None
    for p in grid:
        h1, _ = enthalpy(low_ev, p)
        h2, _ = enthalpy(high_ev, p)
        if h1 is None or h2 is None:
            prev = None
            continue
        d = h1 - h2
        if prev is not None and prev[1] * d <= 0:
            def dh(x):
                a, _ = enthalpy(low_ev, x)
                b, _ = enthalpy(high_ev, x)
                return (a - b) if a is not None and b is not None else np.nan
            try:
                pt = brentq(dh, prev[0], p, xtol=1e-8)
            except Exception:
                pt = 0.5 * (prev[0] + p)
            _, v_low = enthalpy(low_ev, pt)
            _, v_high = enthalpy(high_ev, pt)
            return {"pressure": float(pt), "v_low": v_low, "v_high": v_high}
        prev = (p, d)
    return None


def find_transition(volumes, energies=None, pressures=None, form="bm3", n_atoms=None, **settings):
    """Whether the points are two EOS branches (a jump, e.g. a phase
    transition) rather than one curve.

    Every split between neighbouring volumes that leaves enough points on
    each side is fitted as two branches (P–V when there are pressures — the
    jump shows directly in V(P) and the fit has one parameter less — else
    E–V). A branch needs min_branch_points, and at least the fit's free
    parameters + 2, so that a fit to it with one point left out still has a
    spare point (P–V in bm3 or vinet: 5, E–V: 6; bm2 one less). The best
    split (lowest error) is kept when two branches predict the points left
    out at least transition_improvement times better than one curve, the
    single curve misses by more than twice the noise floor, and BIC prefers
    two branches.

    With too few points nothing is tested: checked False, ``needed`` (all
    points) and ``per_branch`` say how many it takes.

    Returns ``{"checked", "reason", "found", "improvement", "split":
    {"low_volume": [indices], "high_volume": [indices]}, "between":
    [index, index], "volumes": [V, V], "branches": {"low_volume": fit_eos,
    "high_volume": fit_eos}, "pressure", "pressure_method", "delta_volume"}``.
    The low-volume branch is the dense, high-pressure one. ``pressure`` is
    where the two branches' enthalpies cross ("enthalpy"; needs energies), or
    the middle of the two neighbouring points' pressures ("gap"); with a
    relaxation series that follows one branch past the transition, the
    break is where the run jumped, the enthalpy crossing the equilibrium
    transition. ``delta_volume`` is the volume collapse there (Å³).
    """
    s = _settings(settings)
    _check_form(form)
    V = np.asarray(volumes, dtype=float)
    n = len(V)
    result = {"checked": False, "reason": None, "found": False}
    E = None if energies is None else np.asarray(energies, dtype=float)
    P = None if pressures is None else np.asarray(pressures, dtype=float)
    quantity, y = ("pressure", P) if P is not None else ("energy", E)
    if y is None:
        result["reason"] = "no energies or pressures"
        return result
    problem = _input_problem(V, E, P)
    if problem:
        result["reason"] = problem
        return result
    m = max(int(s["min_branch_points"]), _free_count(form, quantity) + 2)
    if n < 2 * m:
        fit_name = "P–V" if quantity == "pressure" else "E–V"
        result["reason"] = f"needs {2 * m} points ({m} per branch for the {fit_name} fit), has {n}"
        result["needed"] = 2 * m
        result["per_branch"] = m
        return result
    order = np.argsort(V, kind="stable")
    Vs, ys = V[order], y[order]
    floor = _floor(quantity, n_atoms, s)

    tiny = (floor * 1e-6) ** 2 * n

    def single(f):
        # One smooth curve of form f over all points: its leave-one-out
        # scatter (a refit that fails counts against it, as inf) and BIC.
        sse, params = _sse(f, quantity, Vs, ys)
        if params is None:
            return None
        loo = _loo(f, quantity, Vs, ys, params)
        cv = float(np.sqrt(np.mean(loo ** 2))) if np.all(np.isfinite(loo)) else math.inf
        bic = n * math.log(max(sse, tiny) / n) + _free_count(f, quantity) * math.log(n)
        return cv, bic

    # Two branches must beat every smooth curve on offer, not only the form
    # asked for: data one form fits badly (Vinet data across 200 GPa fitted
    # with BM3) are no jump, and a form whose refit fails cannot hide one.
    singles = [r for r in (single(f) for f in dict.fromkeys([form, "bm3", "vinet"])) if r is not None]
    result["checked"] = True
    if not singles:
        result["reason"] = "the single fit failed"
        return result
    cv1 = min(r[0] for r in singles)
    bic1 = min(r[1] for r in singles)
    result["single_cv"] = cv1 if math.isfinite(cv1) else None

    # Each split's branch fits start from the same branch one point shorter
    # (the low branch grows with k, the high one as k falls), which is close,
    # and stop after _SPLIT_MAXFEV evaluations (see there): this loop was
    # most of the checks' time.
    splits = range(m, n - m + 1)
    lows, highs, prev = {}, {}, None
    for k in splits:
        lows[k] = _sse(form, quantity, Vs[:k], ys[:k], prev)
        prev = lows[k][1] if lows[k][1] is not None else prev
    prev = None
    for k in reversed(splits):
        highs[k] = _sse(form, quantity, Vs[k:], ys[k:], prev)
        prev = highs[k][1] if highs[k][1] is not None else prev
    best = None
    for k in splits:
        (a, pa), (b, pb) = lows[k], highs[k]
        if pa is None or pb is None:
            continue
        if best is None or a + b < best[0]:
            best = (a + b, k, pa, pb)
    if best is None:
        result["reason"] = "no split could be fitted"
        return result
    sse2, k, pa, pb = best
    # The winning split's branches fitted again in full, from scratch as
    # every split was before (its ranking fits may have stopped early).
    a, pa2 = _sse(form, quantity, Vs[:k], ys[:k])
    b, pb2 = _sse(form, quantity, Vs[k:], ys[k:])
    if pa2 is not None and pb2 is not None:
        sse2, pa, pb = a + b, pa2, pb2
    loo2 = np.concatenate([_loo(form, quantity, Vs[:k], ys[:k], pa), _loo(form, quantity, Vs[k:], ys[k:], pb)])
    cv2 = float(np.sqrt(np.mean(loo2 ** 2))) if np.all(np.isfinite(loo2)) else math.inf
    if not math.isfinite(cv2):
        result["reason"] = "a leave-one-out refit of a branch failed"
        result["found"] = False
        return result
    p_single = _free_count(form, quantity)
    bic2 = n * math.log(max(sse2, tiny) / n) + (2 * p_single + 1) * math.log(n)
    # No smooth curve could be cross-validated at all: as large as it gets
    # (kept finite for JSON).
    improvement = min(cv1 / max(cv2, floor * 1e-3), 1e6)
    result["improvement"] = float(improvement)
    result["branch_cv"] = cv2
    found = bool(improvement >= s["transition_improvement"] and cv1 > 2 * floor and bic2 < bic1)
    result["found"] = found
    if not found:
        return result

    low_idx = [int(i) for i in order[:k]]
    high_idx = [int(i) for i in order[k:]]
    result["split"] = {"low_volume": low_idx, "high_volume": high_idx}
    result["between"] = [low_idx[-1], high_idx[0]]
    result["volumes"] = [float(Vs[k - 1]), float(Vs[k])]

    def sub(idx):
        return fit_eos(V[idx], None if E is None else E[idx], None if P is None else P[idx], form)

    low_fit, high_fit = sub(low_idx), sub(high_idx)
    result["branches"] = {"low_volume": low_fit, "high_volume": high_fit}
    result["pressure"] = None
    result["pressure_method"] = None
    result["delta_volume"] = None
    lev, hev = low_fit["energy_volume"], high_fit["energy_volume"]
    if lev and hev and lev["failed"] not in ("error", "not-converged") and hev["failed"] not in ("error", "not-converged"):
        # The search spans every pressure either branch reaches at its own
        # points, and no further: what the window's ΔH plot spans
        # (eosCompare.js enthalpyDifference), so the two report the same
        # crossing. (Half a span more on each side, as before, found
        # crossings that lie beyond every point and that the plot never
        # shows; there the copy text says the enthalpies do not cross in
        # the range of the points, and the gap gives the pressure.)
        _, pres, fixed = FORMS[form]

        def branch_p(params, vols):
            E0, V0, K0, K0p = params
            return pres(np.asarray(vols), V0, K0, fixed if fixed is not None else K0p)
        pl = branch_p(lev["params"], Vs[:k])
        ph = branch_p(hev["params"], Vs[k:])
        allp = np.concatenate([pl, ph])
        cross = _enthalpy_crossing(form, lev["params"], hev["params"], float(Vs[0]), float(Vs[-1]),
                                   (float(np.min(allp)), float(np.max(allp))))
        if cross is not None:
            result["pressure"] = cross["pressure"]
            result["pressure_method"] = "enthalpy"
            if cross["v_low"] is not None and cross["v_high"] is not None:
                result["delta_volume"] = float(cross["v_high"] - cross["v_low"])
    if result["pressure"] is None and P is not None:
        result["pressure"] = float(0.5 * (P[low_idx[-1]] + P[high_idx[0]]))
        result["pressure_method"] = "gap"
        result["delta_volume"] = float(Vs[k] - Vs[k - 1])
    return result


def _neighbour_scatter(V, P):
    """The scatter of the pressures without a fit: each point's miss of the
    straight line through its two neighbours (V sorted), scaled to one
    point's noise, then their robust spread (the median-centred MAD, which
    also takes out the curve's own bend). A fit's residuals would not do:
    across a jump the fit misses every point, and the jump would hide behind
    the scatter it causes; here it spoils two or three misses, not their
    median."""
    d = []
    for i in range(1, len(V) - 1):
        if not V[i + 1] > V[i - 1]:
            continue
        w = (V[i] - V[i - 1]) / (V[i + 1] - V[i - 1])
        d.append((P[i] - ((1 - w) * P[i - 1] + w * P[i + 1])) / math.sqrt(1 + w * w + (1 - w) ** 2))
    return _robust_scale(np.array(d, dtype=float))


def volume_steps(volumes, pressures, form="bm3", **settings):
    """Volume steps between neighbouring points (by volume) that the
    compressibility cannot explain. Each pair of neighbours gives a local
    bulk modulus K = -V dP/dV; from 4 pairs on their robust trend K(P)
    gives the material's K at each pair's pressure (one jump cannot move it;
    fewer pairs: their median), and a step is flagged when it is step_ratio
    times larger than that K predicts for its pressure step (dV = V dP / K),
    the pressure step widened by the pressures' own scatter (from 7 points
    on; see _neighbour_scatter), so two close points whose pressures differ
    by noise read as no step. No fit is involved, so a jump that spoils the
    fit cannot hide here, and it works from 4 points, where find_transition
    needs more. Returns
    ``[{"between": [index, index], "volumes", "pressures", "ratio"}]``.
    ``form`` is accepted for a uniform signature and not used."""
    s = _settings(settings)
    _check_form(form)
    if pressures is None:
        return []
    V = np.asarray(volumes, dtype=float)
    P = np.asarray(pressures, dtype=float)
    if len(V) < 4 or _input_problem(V, None, P):
        return []
    order = np.argsort(V, kind="stable")
    pairs = []
    for a, b in zip(order[:-1], order[1:]):
        dv = float(V[b] - V[a])
        if dv <= 0:
            continue
        vm = 0.5 * float(V[a] + V[b])
        pairs.append((int(a), int(b), dv, vm, float(P[a] - P[b])))
    local = [(0.5 * (float(P[a]) + float(P[b])), vm * dp / dv) for a, b, dv, vm, dp in pairs if dp > 0]
    if len(local) < 2:
        return []
    ks = np.array([k for _, k in local])
    pm = np.array([p for p, _ in local])
    k_typ = float(np.median(ks))
    # K grows with pressure (K0 + K0' P): over a wide range one typical K
    # would call the soft low-pressure steps jumps. From 4 pairs on, each
    # pair is held against the trend K(P) at its own pressure, a Theil–Sen
    # line (medians of slopes and offsets, so a jump cannot bend it).
    slope = intercept = None
    if len(local) >= 4:
        slopes = [(ks[j] - ks[i]) / (pm[j] - pm[i]) for i in range(len(pm)) for j in range(i + 1, len(pm)) if pm[j] != pm[i]]
        if slopes:
            slope = float(np.median(slopes))
            intercept = float(np.median(ks - slope * pm))

    def k_at(p_mid):
        if slope is None:
            return k_typ
        # Never below a tenth of the typical K: the line must not explain a
        # jump by running towards zero.
        return max(intercept + slope * p_mid, 0.1 * k_typ)
    # A measured pressure step can be short of the true one by the noise of
    # two pressures: up to 2 sqrt(2) of their scatter is allowed for. With
    # the noise floor alone, noise of 0.3 GPa called a step in a third of
    # smooth sets with unevenly spaced volumes.
    allowance = 2.0 * math.sqrt(2.0) * (_neighbour_scatter(V[order], P[order]) if len(V) >= 7 else 0.0)
    out = []
    for a, b, dv, vm, dp in pairs:
        expected = (max(abs(dp), s["pressure_floor_gpa"]) + allowance) * vm / k_at(0.5 * (float(P[a]) + float(P[b])))
        ratio = dv / expected
        if ratio > s["step_ratio"]:
            out.append({"between": [a, b], "volumes": [float(V[a]), float(V[b])],
                        "pressures": [float(P[a]), float(P[b])], "ratio": float(ratio)})
    return out


def _jsonable(x):
    if isinstance(x, dict):
        return {str(k): _jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_jsonable(v) for v in x]
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    if isinstance(x, (int, np.integer)):
        return int(x)
    if isinstance(x, (float, np.floating)):
        return finite_or_none(x)
    return x


def analyze_eos(volumes, energies=None, pressures=None, form="bm3", n_atoms=None, jumps=True, **settings):
    """Fit and check: what the CrysViz EOS window runs after every fit.

    Returns ``{"form", "n_points", "fit" (fit_eos), "warnings"
    (check_parameters, plus TRANSITION when one is found), "transition"
    (find_transition), "outliers" (find_outliers: on each branch when there
    is a transition, else on all points), "steps" (volume_steps, without the
    steps next to a flagged point or at the transition's gap), "settings"}``.
    ``jumps=False`` skips the leave-one-out and branch searches (the costly
    part, about n + 2 (n - 7) small fits) and keeps the parameter checks.
    ``n_atoms`` (atoms per cell) sets the energy noise floor per atom.
    """
    s = _settings(settings)
    _check_form(form)
    V = np.asarray(volumes, dtype=float)
    E = None if energies is None else np.asarray(energies, dtype=float)
    P = None if pressures is None else np.asarray(pressures, dtype=float)
    fit = fit_eos(V, E, P, form)
    problem = "no points" if not len(V) else _input_problem(V, E, P)
    if problem:
        # Nothing can be checked: one warning says why, every check "not run".
        return _jsonable({
            "form": form, "n_points": int(len(V)), "fit": fit,
            "warnings": [{"code": "BAD_INPUT", "fit": None, "message": f"The points cannot be fitted: {problem}."}],
            "transition": {"checked": False, "reason": problem, "found": False},
            "outliers": {"checked": False, "reason": problem, "points": [], "scale": {}},
            "steps": [], "settings": {**s, "n_atoms": n_atoms}})
    warnings = check_parameters(fit, V, **settings)
    out = {"form": form, "n_points": int(len(V)), "fit": fit, "warnings": warnings,
           "transition": {"checked": False, "reason": "not run", "found": False},
           "outliers": {"checked": False, "reason": "not run", "points": [], "scale": {}},
           "steps": [], "settings": {**s, "n_atoms": n_atoms}}
    if P is not None:
        out["steps"] = volume_steps(V, P, form, **settings)
    if not jumps:
        return _jsonable(out)
    transition = find_transition(V, E, P, form, n_atoms, **settings)
    out["transition"] = transition
    if transition.get("found"):
        warnings.append({"code": "TRANSITION", "fit": None,
                         "message": "The points look like two branches (a jump): one EOS across them mixes two phases."})
        points, scales = [], {}
        for side in ("low_volume", "high_volume"):
            idx = transition["split"][side]
            o = find_outliers(V[idx], None if E is None else E[idx], None if P is None else P[idx], form, n_atoms, **settings)
            for p in o["points"]:
                p["index"] = idx[p["index"]]
                p["branch"] = side
                points.append(p)
            scales[side] = o["scale"]
        out["outliers"] = {"checked": True, "reason": None, "points": points, "scale": scales, "per_branch": True}
    else:
        out["outliers"] = find_outliers(V, E, P, form, n_atoms, **settings)
    # A step next to a point already flagged is that point; a step at the
    # transition's gap is the transition: each said once.
    flagged = {p["index"] for p in out["outliers"]["points"]}
    gap = set(transition.get("between", [])) if transition.get("found") else set()
    out["steps"] = [st for st in out["steps"]
                    if not flagged.intersection(st["between"]) and set(st["between"]) != gap]
    return _jsonable(out)
