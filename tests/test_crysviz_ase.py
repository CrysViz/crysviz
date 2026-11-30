"""The model registry (crysviz_ase) and the server protocol, with ASE's own
calculators only (pip install -e '.[ase]'):

    python -m pytest tests/test_crysviz_ase.py
"""
import os
import tempfile
import textwrap
import unittest

import numpy as np

import crysviz_ase
from crysviz_ase import Model, ModelError, family, modifier, parse_spec

crysviz_ase.discover()


def cu_cell():
    from ase.build import bulk
    atoms = bulk("Cu", "fcc", a=3.61, cubic=True)
    atoms.rattle(0.05, seed=3)
    return atoms


class SpecTests(unittest.TestCase):
    def test_parts(self):
        s = parse_spec("mace-mp:medium+d3:zero,d3_xc=pbesol")
        self.assertEqual((s.family, s.variant, s.version), ("mace-mp", "medium", None))
        self.assertEqual(s.modifiers, [("d3", "zero")])
        self.assertEqual(s.options, {"d3_xc": "pbesol"})
        s = parse_spec("sevennet:7net-mf-ompa,modal=mpa")
        self.assertEqual((s.family, s.variant, s.options), ("sevennet", "7net-mf-ompa", {"modal": "mpa"}))

    def test_version(self):
        s = parse_spec("pet-mad-s@1.5.0")
        self.assertEqual((s.family, s.variant, s.version), ("pet-mad-s", None, "1.5.0"))
        s = parse_spec("upet:pet-omat-l@latest")
        self.assertEqual((s.family, s.variant, s.version), ("upet", "pet-omat-l", "latest"))

    def test_paths_keep_their_colons(self):
        self.assertEqual(parse_spec("upet:/data/run 1/model.ckpt").variant, "/data/run 1/model.ckpt")
        self.assertEqual(parse_spec("python:C:/x/calc.py:make").variant, "C:/x/calc.py:make")

    def test_bad_option(self):
        with self.assertRaises(ModelError):
            parse_spec("emt,sigma")

    def test_which_family(self):
        self.assertEqual(crysviz_ase.check("pet-mad-s").name, "upet")
        self.assertEqual(crysviz_ase.check("mace-mpa-0").name, "mace")
        self.assertEqual(crysviz_ase.check("uma").name, "fairchem")
        self.assertEqual(crysviz_ase.check("ase.calculators.emt:EMT").name, "python")
        with self.assertRaises(ModelError) as raised:
            crysviz_ase.check("no-such-model")
        self.assertIn("--list", str(raised.exception))


class LoadTests(unittest.TestCase):
    def energy(self, spec):
        model, _ = crysviz_ase.load(spec)
        atoms = cu_cell()
        atoms.calc = model.calc
        return model, atoms.get_potential_energy()

    def test_emt_equals_ase(self):
        from ase.calculators.emt import EMT
        model, energy = self.energy("emt")
        atoms = cu_cell()
        atoms.calc = EMT()
        self.assertAlmostEqual(energy, atoms.get_potential_energy(), places=12)
        self.assertEqual(model.label, "EMT")
        self.assertIn("Cu", model.elements)

    def test_options_reach_the_family(self):
        model, _ = crysviz_ase.load("lj,sigma=2.3,epsilon=0.4")
        self.assertEqual((model.calc.parameters.sigma, model.calc.parameters.epsilon), (2.3, 0.4))

    def test_unknown_option_is_refused(self):
        with self.assertRaises(ModelError) as raised:
            crysviz_ase.load("emt,sigma=2")
        self.assertIn("sigma", str(raised.exception))

    def test_python_factory_with_and_without_prefix(self):
        _, a = self.energy("python:ase.calculators.lj:LennardJones,sigma=2.3,epsilon=0.4,rc=6.9,smooth=true")
        _, b = self.energy("lj,sigma=2.3,epsilon=0.4")
        _, c = self.energy("ase.calculators.emt:EMT")
        _, d = self.energy("emt")
        self.assertAlmostEqual(a, b, places=12)
        self.assertAlmostEqual(c, d, places=12)

    def test_missing_package_says_what_to_install(self):
        @family("needs-missing", help="test", requires="definitely-missing-pkg", modules=("definitely_missing_pkg",))
        def needs_missing(variant, ctx):
            raise AssertionError("must not be called")
        with self.assertRaises(ModelError) as raised:
            crysviz_ase.load("needs-missing")
        self.assertIn("pip install definitely-missing-pkg", str(raised.exception))

    def test_modifier_gets_its_options_and_the_family_does_not(self):
        @modifier("scaled", help="test: energies times factor", options=("factor",))
        def scaled(model, argument, ctx):
            from ase.calculators.mixing import LinearCombinationCalculator
            factor = ctx.option("factor", 1.0, float)
            return Model(LinearCombinationCalculator([model.calc], [factor]), label=f"{model.label} x{factor}")
        model, doubled = self.energy("emt+scaled,factor=2")
        _, single = self.energy("emt")
        self.assertAlmostEqual(doubled, 2 * single, places=10)
        self.assertEqual(model.label, "EMT x2.0")


class PluginTests(unittest.TestCase):
    def test_plugin_file_registers_a_family(self):
        with tempfile.TemporaryDirectory() as tmp:
            good = os.path.join(tmp, "toy_models.py")
            with open(good, "w") as f:
                f.write(textwrap.dedent('''
                    from crysviz_ase import family, Model

                    @family("toy-lj", help="a plugin family", variants={"argon": "", "neon": ""}, default="argon")
                    def toy(variant, ctx):
                        from ase.calculators.lj import LennardJones
                        sigma = {"argon": 3.4, "neon": 2.75}[variant]
                        return Model(LennardJones(sigma=sigma, epsilon=0.01, rc=3 * sigma), label=f"toy {variant}")
                '''))
            broken = os.path.join(tmp, "broken.py")
            with open(broken, "w") as f:
                f.write("raise RuntimeError('broken on purpose')\n")
            problems = crysviz_ase.discover([good, broken])
        self.assertTrue(any("broken on purpose" in p for p in problems), problems)
        model, _ = crysviz_ase.load("toy-lj:neon")
        self.assertEqual(model.label, "toy neon")
        with self.assertRaises(ModelError):
            crysviz_ase.load("toy-lj:xenon")
        self.assertIn("toy-lj:argon  (default)", crysviz_ase.describe_families())


class StartupLineTests(unittest.TestCase):
    """The line the server prints once it listens."""

    def line(self, specs, dtype):
        from crysviz_ase import server
        pool = server.ModelPool(specs, device="cpu", dtype=dtype)
        pool.get(pool.default)
        return server.startup_line(pool, "127.0.0.1", 5001)

    def test_precision_is_the_default_models(self):
        # EMT is ASE's own and runs in float64 whatever --dtype asks; the line
        # used to say float32 (the --dtype default) while info said float64.
        line = self.line(["emt", "lj"], "float32")
        self.assertTrue(line.startswith("CrysViz ASE server: EMT on cpu (float64, "), line)
        self.assertTrue(line.endswith("; also offers lj at http://127.0.0.1:5001"), line)

    def test_precision_is_dtype_where_the_family_leaves_it(self):
        line = self.line(["ase.calculators.emt:EMT"], "float32")
        self.assertIn(" on cpu (float32, ", line)


@unittest.skipUnless(crysviz_ase._has_module("flask_socketio"), "needs flask-socketio")
class ThreadsTests(unittest.TestCase):
    """--threads: also for a server without PyTorch (xTB, NEP, GRACE)."""

    def test_threads_set_the_variables_and_need_no_pytorch(self):
        import builtins
        from unittest import mock

        from crysviz_ase import server
        real_import = builtins.__import__

        def no_torch(name, *args, **kwargs):
            if name == "torch":
                raise ImportError("No module named 'torch'")
            return real_import(name, *args, **kwargs)

        with mock.patch.dict(os.environ), mock.patch("builtins.__import__", no_torch):
            server.apply_threads(3)
            self.assertEqual((os.environ["OMP_NUM_THREADS"], os.environ["TF_NUM_INTRAOP_THREADS"]), ("3", "3"))


class ProtocolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from crysviz_ase import server
        cls.server = server
        cls.pool = server.ModelPool(["emt", "lj,sigma=2.3,epsilon=0.4"], device="cpu", dtype="float32")
        cls.pool.get("emt")
        cls.app, cls.socketio = server.create_app(cls.pool)

    def setUp(self):
        self.client = self.socketio.test_client(self.app)

    def tearDown(self):
        self.client.disconnect()

    def request(self, atoms, **extra):
        return {"numbers": atoms.numbers.astype(np.int32).tobytes(), "positions": atoms.positions.tobytes(),
                "cell": atoms.cell.array.reshape(-1).tolist(), "pbc": True, "stress": True, **extra}

    def test_info_lists_the_models(self):
        info = self.client.emit("info", callback=True)
        self.assertEqual((info["server"], info["protocol"], info["default"]), ("crysviz-ase", 3, "emt"))
        self.assertEqual([m["id"] for m in info["models"]], ["emt", "lj,sigma=2.3,epsilon=0.4"])
        self.assertEqual(info["models"][0]["label"], "EMT")
        self.assertIn("Cu", info["elements"])

    def test_compute_default_and_selected_model(self):
        from ase.calculators.emt import EMT
        from ase.calculators.lj import LennardJones
        atoms = cu_cell()
        reply = self.client.emit("compute", self.request(atoms), callback=True)
        atoms.calc = EMT()
        self.assertAlmostEqual(reply["energy"], atoms.get_potential_energy(), places=10)
        np.testing.assert_allclose(np.frombuffer(reply["forces"]).reshape(-1, 3), atoms.get_forces(), atol=1e-12)
        self.assertEqual(reply["model"], "emt")

        selected = self.client.emit("select", {"model": "lj,sigma=2.3,epsilon=0.4"}, callback=True)
        self.assertTrue(selected["loaded"])
        reply = self.client.emit("compute", self.request(atoms, model="lj,sigma=2.3,epsilon=0.4"), callback=True)
        atoms.calc = LennardJones(sigma=2.3, epsilon=0.4, rc=6.9, smooth=True)
        self.assertAlmostEqual(reply["energy"], atoms.get_potential_energy(), places=10)

    def test_errors(self):
        atoms = cu_cell()
        reply = self.client.emit("compute", self.request(atoms, model="orb"), callback=True)
        self.assertIn("does not offer", reply["error"])
        atoms.numbers[0] = 26  # Fe: not an EMT element
        reply = self.client.emit("compute", self.request(atoms), callback=True)
        self.assertIn("no parameters for Fe", reply["error"])
        reply = self.client.emit("select", {"model": "nope"}, callback=True)
        self.assertIn("does not offer", reply["error"])


if __name__ == "__main__":
    unittest.main()
