"""crysviz.eos: the EOS fits and checks the EOS window runs (docs/eos/eos_analysis.py).

Synthetic data from the forms themselves, so a correct fit lands on the
parameters and every check has a known answer. Skipped without numpy/scipy
(``pip install 'crysviz[eos]'``).
"""

import json
import time
import unittest

try:
    import numpy as np
    import scipy  # noqa: F401
    HAVE_SCIPY = True
except ImportError:  # pragma: no cover - the base install has neither
    HAVE_SCIPY = False


def _codes(result):
    return sorted({w["code"] for w in result["warnings"]})


@unittest.skipUnless(HAVE_SCIPY, "numpy and scipy are needed (crysviz[eos])")
class EOSAnalysisTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from crysviz import eos
        cls.eos = eos
        cls.rng = np.random.default_rng(7)

    def data(self, form="bm3", V0=40.0, K0=100.0, K0p=4.5, E0=-10.0, volumes=None, e_noise=2e-4, p_noise=0.02):
        V = np.linspace(34, 46, 10) if volumes is None else np.asarray(volumes, dtype=float)
        E = self.eos.energy(V, E0, V0, K0, K0p, form) + self.rng.normal(0, e_noise, len(V))
        P = self.eos.pressure(V, V0, K0, K0p, form) + self.rng.normal(0, p_noise, len(V))
        return V, E, P

    def test_fit_recovers_each_form(self):
        for form in ("bm3", "bm2", "vinet"):
            k0p = 4.0 if form == "bm2" else 4.5
            V, E, P = self.data(form, K0p=k0p, e_noise=0, p_noise=0)
            fit = self.eos.fit_eos(V, E, P, form)
            for which in ("energy_volume", "pressure_volume"):
                r = fit[which]
                self.assertAlmostEqual(r["V0"], 40.0, places=4, msg=(form, which))
                self.assertAlmostEqual(r["K0"], 100.0, places=2, msg=(form, which))
                self.assertAlmostEqual(r["K0Prime"], k0p, places=3, msg=(form, which))
                self.assertEqual(r["form"], form)
                self.assertEqual(r["fixed"][-1], form == "bm2")
            self.assertAlmostEqual(fit["energy_volume"]["E0"], -10.0, places=6)

    def test_clean_data_pass_every_check(self):
        V, E, P = self.data()
        r = self.eos.analyze_eos(V, E, P, n_atoms=2)
        self.assertEqual(r["warnings"], [])
        self.assertTrue(r["outliers"]["checked"])
        self.assertEqual(r["outliers"]["points"], [])
        self.assertTrue(r["transition"]["checked"])
        self.assertFalse(r["transition"]["found"])
        self.assertEqual(r["steps"], [])
        json.dumps(r, allow_nan=False)  # what the app parses

    def test_a_bad_point_is_found_by_leaving_it_out(self):
        V, E, P = self.data()
        E[6] += 0.05   # a relaxation stuck 50 meV too high
        P[6] += 3.0    # and its stress off by 3 GPa
        r = self.eos.analyze_eos(V, E, P, n_atoms=2)
        found = {(p["index"], p["quantity"]) for p in r["outliers"]["points"]}
        self.assertEqual(found, {(6, "energy"), (6, "pressure")}, r["outliers"])
        self.assertEqual(r["steps"], [], "a step next to the bad point is that point, said once")
        self.assertTrue(all(p["score"] > 4 for p in r["outliers"]["points"]))
        self.assertFalse(r["transition"]["found"], "one bad point is no transition")

    def test_two_phases_are_two_branches_with_the_enthalpy_crossing(self):
        # A dense phase (V0 34, K0 160) below 37 Å³, an open one (V0 40, K0 100)
        # above, with energies such that the transition is at a few GPa.
        dense = np.linspace(30, 35, 6)
        open_ = np.linspace(38, 44, 7)
        Ed = self.eos.energy(dense, -9.6, 34.0, 160.0, 4.2)
        Eo = self.eos.energy(open_, -10.0, 40.0, 100.0, 4.5)
        Pd = self.eos.pressure(dense, 34.0, 160.0, 4.2)
        Po = self.eos.pressure(open_, 40.0, 100.0, 4.5)
        V = np.concatenate([open_, dense])        # unsorted on purpose
        E = np.concatenate([Eo, Ed]) + self.rng.normal(0, 1e-4, len(V))
        P = np.concatenate([Po, Pd]) + self.rng.normal(0, 0.01, len(V))
        r = self.eos.analyze_eos(V, E, P, n_atoms=2)
        t = r["transition"]
        self.assertTrue(t["found"], t)
        self.assertGreater(t["improvement"], 4)
        self.assertEqual(sorted(t["split"]["low_volume"]), list(range(7, 13)))
        self.assertEqual(sorted(t["split"]["high_volume"]), list(range(0, 7)))
        self.assertEqual(t["volumes"], [35.0, 38.0])
        self.assertEqual(t["pressure_method"], "enthalpy")
        # The crossing, independently: H(P) = E(V(P)) + P V(P) per branch on a fine grid.
        Vf = np.linspace(25, 50, 200001)
        best = None
        for p in np.linspace(-5, 30, 701):
            hs = []
            for (E0, V0, K0, Kp) in ((-9.6, 34.0, 160.0, 4.2), (-10.0, 40.0, 100.0, 4.5)):
                v = Vf[np.argmin(np.abs(self.eos.pressure(Vf, V0, K0, Kp) - p))]
                hs.append(self.eos.energy(v, E0, V0, K0, Kp) + p * v * 0.006241509)
            if best is None or abs(hs[0] - hs[1]) < best[1]:
                best = (p, abs(hs[0] - hs[1]))
        self.assertAlmostEqual(t["pressure"], best[0], delta=0.1)
        self.assertGreater(t["delta_volume"], 0)
        branches = t["branches"]
        self.assertAlmostEqual(branches["low_volume"]["energy_volume"]["V0"], 34.0, delta=0.05)
        self.assertAlmostEqual(branches["high_volume"]["energy_volume"]["K0"], 100.0, delta=1.0)
        self.assertIn("TRANSITION", _codes(r))
        self.assertTrue(r["outliers"].get("per_branch"))
        self.assertEqual(r["outliers"]["points"], [], "no point is off its own branch")

    def test_a_pressure_scan_with_a_jump_and_no_energies(self):
        # Relaxations at 0..20 GPa: the open phase up to 10 GPa, the dense one above.
        ps = np.arange(0, 22, 2.0)
        Vs = []
        for p in ps:
            V0, K0, Kp = (40.0, 100.0, 4.5) if p < 11 else (34.0, 160.0, 4.2)
            grid = np.linspace(28, 42, 140001)
            Vs.append(grid[np.argmin(np.abs(self.eos.pressure(grid, V0, K0, Kp) - p))])
        r = self.eos.analyze_eos(Vs, None, ps)
        t = r["transition"]
        self.assertTrue(t["found"], t)
        self.assertEqual(t["pressure_method"], "gap")
        self.assertAlmostEqual(t["pressure"], 11.0, delta=1e-9)  # between the 10 and 12 GPa points
        # The step finder sees the same gap; analyze_eos reports it once, as the transition.
        gap = self.eos.volume_steps(Vs, ps)
        self.assertEqual([sorted(st["between"]) for st in gap], [sorted(t["between"])], gap)
        self.assertEqual(r["steps"], [])

    def test_volume_steps_hint_at_a_jump_with_few_points(self):
        # Relaxations at 6..14 GPa: 4.9 Å³ lost between the 10 and 12 GPa points.
        V = [33.0, 33.3, 38.2, 38.4, 38.6]
        P = [14.0, 12.0, 10.0, 8.0, 6.0]
        r = self.eos.analyze_eos(V, None, P)
        self.assertFalse(r["transition"]["checked"])
        self.assertIn("needs 10 points (5 per branch for the P–V fit)", r["transition"]["reason"])
        self.assertEqual([s["between"] for s in r["steps"]], [[1, 2]], r["steps"])
        self.assertGreater(r["steps"][0]["ratio"], 10)

    def test_parameter_warnings(self):
        def codes_for(**kw):
            V, E, P = self.data(e_noise=1e-5, p_noise=1e-3, **{k: v for k, v in kw.items() if k != "volumes_only"})
            return _codes(self.eos.analyze_eos(V, E, P, n_atoms=2, jumps=False))
        self.assertIn("K0PRIME_RANGE", codes_for(K0p=15.0))
        self.assertIn("K0_LARGE", codes_for(K0=800.0))
        self.assertIn("TOO_SOFT", codes_for(K0=10.0))   # 34 % from 0 to 10 GPa
        self.assertNotIn("TOO_SOFT", codes_for(K0=40.0))
        V, E, P = self.data(volumes=np.linspace(30, 36, 8))   # all compressed: V0 = 40 is beyond the data
        self.assertIn("V0_EXTRAPOLATED", _codes(self.eos.analyze_eos(V, E, P, jumps=False)))
        V, E, _ = self.data()
        _, _, P = self.data(K0=130.0)                          # stresses from another material
        self.assertIn("EV_PV_MISMATCH", _codes(self.eos.analyze_eos(V, E, P, jumps=False)))

    def test_the_soft_check_is_adjustable(self):
        V, E, P = self.data(K0=40.0, e_noise=1e-5, p_noise=1e-3)
        self.assertNotIn("TOO_SOFT", _codes(self.eos.analyze_eos(V, E, P, jumps=False)))
        tight = self.eos.analyze_eos(V, E, P, jumps=False, soft_max_volume_change=0.1)
        self.assertIn("TOO_SOFT", _codes(tight))
        with self.assertRaisesRegex(ValueError, "unknown setting"):
            self.eos.analyze_eos(V, E, P, softness=1)

    def test_too_few_points_say_so(self):
        V, E, P = self.data(volumes=[36, 38, 40, 42, 44])
        r = self.eos.analyze_eos(V, E, P)
        self.assertFalse(r["outliers"]["checked"])
        self.assertIn("needs 6 points", r["outliers"]["reason"])
        self.assertEqual(r["outliers"]["needed"], 6)
        self.assertFalse(r["transition"]["checked"])
        self.assertEqual((r["transition"]["needed"], r["transition"]["per_branch"]), (10, 5))
        self.assertEqual(r["outliers"]["points"], [], "not tested: nothing flagged")

    def test_bm2_and_vinet_checks_run(self):
        for form, k0p in (("bm2", 4.0), ("vinet", 4.5)):
            V, E, P = self.data(form, K0p=k0p)
            r = self.eos.analyze_eos(V, E, P, form=form, n_atoms=2)
            self.assertEqual(r["warnings"], [], form)
            self.assertFalse(r["transition"]["found"], form)

    def test_unknown_form_is_refused(self):
        with self.assertRaisesRegex(ValueError, "form must be one of"):
            self.eos.fit_eos([1, 2, 3], [1, 2, 3], form="murnaghan")

    def test_no_jump_where_only_the_form_misfits(self):
        # Vinet data over 0-214 GPa fitted as BM3: BM3 misfits smoothly, but
        # a smooth Vinet curve fits; that is no jump.
        V = np.linspace(0.6, 1.05, 14) * 40
        P = self.eos.pressure(V, 40, 100, 6, "vinet")
        E = self.eos.energy(V, -10, 40, 100, 6, "vinet")
        self.assertFalse(self.eos.analyze_eos(V, E, P, form="bm3")["transition"]["found"])

    def test_a_jump_is_found_even_when_one_form_cannot_refit(self):
        from scipy.optimize import brentq
        A, B = (-100, 40, 100, 4.5), (-99, 34, 140, 4.5)

        def v_at(p, par):
            return brentq(lambda v: self.eos.pressure(v, *par[1:]) - p, 0.2 * par[1], 1.5 * par[1])

        def h(par, p):
            v = v_at(p, par)
            return self.eos.energy(v, *par) + p * v * 0.006241509
        pt = brentq(lambda p: h(A, p) - h(B, p), 0, 100)
        ps = np.linspace(0, 67, 14)
        V = [v_at(p, A if p < pt else B) for p in ps]
        E = [self.eos.energy(v, *(A if p < pt else B)) for v, p in zip(V, ps)]
        t = self.eos.analyze_eos(V, E, ps, form="vinet")["transition"]
        self.assertTrue(t["found"], t)
        self.assertAlmostEqual(t["pressure"], pt, delta=0.5)

    def test_no_volume_step_on_a_smooth_wide_range(self):
        # K grows from 50 to ~1000 GPa over 0-200 GPa: no step is a jump.
        from scipy.optimize import brentq
        for ps in (np.arange(0, 201, 20.0), np.arange(-5, 146, 10.0)):
            V = [brentq(lambda v: self.eos.pressure(v, 40, 50, 5) - p, 8, 60) for p in ps]
            self.assertEqual(self.eos.volume_steps(V, ps), [], ps)

    def test_clean_small_sets_are_rarely_flagged(self):
        # 7 P-V points of BM3 leave 3 degrees of freedom: heavy tails, so the
        # threshold rises (about 1 % false alarms instead of ~15 %).
        rng = np.random.default_rng(3)
        V = np.linspace(34, 46, 7)
        flagged = sum(bool(self.eos.find_outliers(V, None, self.eos.pressure(V, 40, 100, 4.5) + rng.normal(0, 0.3, 7))["points"])
                      for _ in range(60))
        self.assertLessEqual(flagged, 3)

    def test_fast_enough_to_run_after_every_fit(self):
        V, E, P = self.data(volumes=np.linspace(32, 48, 20))
        start = time.perf_counter()
        self.eos.analyze_eos(V, E, P, n_atoms=2)
        elapsed = time.perf_counter() - start
        self.assertLess(elapsed, 5.0, f"20 points took {elapsed:.2f} s")


if __name__ == "__main__":
    unittest.main()
