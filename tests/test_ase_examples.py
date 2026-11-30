"""The example servers in backend/examples, without their model packages or
weights (pip install -e '.[ase]'):

    python -m pytest tests/test_ase_examples.py

Every example is imported (which must not import its model package), served
with --dry-run (ASE's EMT stands in for the model) and checked for its files.
The template's own calculator is checked against ASE and finite differences.
"""
import contextlib
import importlib.util
import io
import os
import sys
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
EXAMPLES = os.path.join(os.path.dirname(HERE), "backend", "examples")

import crysviz_ase  # noqa: E402
from crysviz_ase import ModelError  # noqa: E402
from crysviz_ase.example import Example  # noqa: E402

crysviz_ase.discover()

# Packages an example must not import when it is merely imported.
HEAVY = ("torch", "tensorflow", "jax")


def example_names():
    return sorted(name for name in os.listdir(EXAMPLES)
                  if os.path.isfile(os.path.join(EXAMPLES, name, "server.py")))


def load_example(name):
    path = os.path.join(EXAMPLES, name, "server.py")
    spec = importlib.util.spec_from_file_location(f"crysviz_example_{name.replace('-', '_')}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def cu_cell():
    from ase.build import bulk
    atoms = bulk("Cu", "fcc", a=3.61, cubic=True)
    atoms.rattle(0.05, seed=3)
    return atoms


def emt_energy(atoms):
    from ase.calculators.emt import EMT
    atoms = atoms.copy()
    atoms.calc = EMT()
    return atoms.get_potential_energy()


class FilesTests(unittest.TestCase):
    def test_there_are_examples(self):
        self.assertIn("template", example_names())
        self.assertGreater(len(example_names()), 5)

    def test_every_example_has_its_files_and_an_index_entry(self):
        with open(os.path.join(EXAMPLES, "README.md"), encoding="utf-8") as f:
            index = f.read()
        for name in example_names():
            with self.subTest(example=name):
                for filename in ("README.md", "requirements.txt"):
                    self.assertTrue(os.path.isfile(os.path.join(EXAMPLES, name, filename)), filename)
                with open(os.path.join(EXAMPLES, name, "requirements.txt"), encoding="utf-8") as f:
                    self.assertIn("-r ../../requirements.txt", f.read())
                self.assertIn(f"]({name}/)", index, "backend/examples/README.md must list it")


class ImportTests(unittest.TestCase):
    def test_importing_an_example_imports_no_model_package(self):
        for name in example_names():
            with self.subTest(example=name):
                before = set(sys.modules)
                example = load_example(name).EXAMPLE
                self.assertIsInstance(example, Example)
                watched = (*example.modules, *HEAVY)
                new = sorted(m for m in watched if m not in before and m in sys.modules)
                self.assertEqual(new, [], f"{name}: import the model package inside make_calculator()")

    def test_make_takes_model_device_dtype_first(self):
        import inspect
        for name in example_names():
            with self.subTest(example=name):
                params = list(inspect.signature(load_example(name).EXAMPLE.make).parameters)
                self.assertEqual(params[:3], ["model", "device", "dtype"])

    def test_check_names_the_install_line_when_the_package_is_missing(self):
        for name in example_names():
            example = load_example(name).EXAMPLE
            if example.modules and not all(crysviz_ase._has_module(m) for m in example.modules):
                ok, report = example.check()
                self.assertFalse(ok)
                self.assertIn("pip install -r ", report)
                self.assertIn(os.path.join("examples", name, "requirements.txt"), report)
                return
        self.skipTest("every example's package is installed here")

    def test_template_check_passes(self):
        ok, report = load_example("template").EXAMPLE.check()
        self.assertTrue(ok, report)
        self.assertIn("ase.calculators.calculator:Calculator  (ASE calculator)", report)


class DryRunTests(unittest.TestCase):
    def test_every_example_serves_emt_for_its_models(self):
        reference = emt_energy(cu_cell())
        for name in example_names():
            example = load_example(name).EXAMPLE
            family = example.register(name=f"dry-{name}", dry_run="emt")
            for model in [example.default, *list(example.models)[:3]]:
                with self.subTest(example=name, model=model):
                    loaded, _ = crysviz_ase.load(f"{family}:{model}")
                    self.assertTrue(loaded.label.endswith("[dry run: EMT]"), loaded.label)
                    atoms = cu_cell()
                    atoms.calc = loaded.calc
                    self.assertAlmostEqual(atoms.get_potential_energy(), reference, places=12)

    def test_lennard_jones_stand_in(self):
        family = load_example("template").EXAMPLE.register(name="dry-lj", dry_run="lj")
        loaded, _ = crysviz_ase.load(f"{family}:argon")
        self.assertIn("[dry run: LJ]", loaded.label)

    def test_options_are_checked_even_in_a_dry_run(self):
        family = load_example("template").EXAMPLE.register(name="dry-options", dry_run="emt")
        crysviz_ase.load(f"{family}:argon,epsilon=0.02,cutoff=2.5")
        with self.assertRaises(ModelError) as raised:
            crysviz_ase.load(f"{family}:argon,epsilom=0.02")
        self.assertIn("epsilon, cutoff", str(raised.exception))
        with self.assertRaises(ModelError):
            crysviz_ase.load(f"{family}:argon,epsilon=lots")

    def test_version_is_an_option_where_the_example_takes_one(self):
        names = example_names()
        if "pet" in names:
            family = load_example("pet").EXAMPLE.register(name="dry-pet", dry_run="emt")
            crysviz_ase.load(f"{family}:pet-mad-s@1.5.0")
        family = load_example("template").EXAMPLE.register(name="dry-noversion", dry_run="emt")
        with self.assertRaises(ModelError) as raised:
            crysviz_ase.load(f"{family}:argon@1.0")
        self.assertIn("no @version", str(raised.exception))


class TemplateTests(unittest.TestCase):
    """The template's PairCalculator, the pattern for a model with no ASE calculator."""

    def setUp(self):
        from ase.build import bulk
        self.model = load_example("template").EXAMPLE.calculator("argon")
        atoms = bulk("Ar", "fcc", a=5.3, cubic=True).repeat(2)
        atoms.rattle(0.05, seed=1)
        atoms.set_cell(atoms.cell.array @ [[1.01, 0.02, 0], [0, 0.99, 0], [0, 0, 1]], scale_atoms=True)
        atoms.calc = self.model.calc
        self.atoms = atoms

    def test_equals_ases_lennard_jones(self):
        from ase.calculators.lj import LennardJones
        other = self.atoms.copy()
        other.calc = LennardJones(sigma=3.40, epsilon=0.0104, rc=10.2, smooth=False)
        self.assertAlmostEqual(self.atoms.get_potential_energy(), other.get_potential_energy(), places=10)
        np.testing.assert_allclose(self.atoms.get_forces(), other.get_forces(), atol=1e-12)
        np.testing.assert_allclose(self.atoms.get_stress(), other.get_stress(), atol=1e-12)

    def test_forces_and_stress_are_derivatives(self):
        from ase.calculators.fd import calculate_numerical_forces, calculate_numerical_stress
        np.testing.assert_allclose(self.atoms.get_forces(), calculate_numerical_forces(self.atoms, eps=1e-5),
                                   atol=1e-8)
        np.testing.assert_allclose(self.atoms.get_stress(), calculate_numerical_stress(self.atoms, eps=1e-6),
                                   atol=1e-9)


class CommandLineTests(unittest.TestCase):
    def serve(self, example, argv):
        from crysviz_ase import server
        calls = []
        main = server.main
        server.main = lambda args: calls.append(args) or 0
        try:
            self.assertEqual(example.serve(argv), 0)
        finally:
            server.main = main
        return calls

    def test_models_and_server_options_reach_the_server(self):
        example = load_example("template").EXAMPLE
        with contextlib.redirect_stderr(io.StringIO()):
            calls = self.serve(example, ["--dry-run", "--model", "neon", "--model", "argon,epsilon=0.012",
                                         "--port", "5009", "--device", "cpu"])
        self.assertEqual(calls, [["--model", "my-model:neon", "--model", "my-model:argon,epsilon=0.012",
                                  "--port", "5009", "--device", "cpu"]])

    def test_default_model(self):
        example = load_example("template").EXAMPLE
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(self.serve(example, ["--dry-run"]), [["--model", "my-model:argon"]])

    def test_a_missing_package_is_named_before_the_server_starts(self):
        example = Example(name="needs-missing", make=lambda model, device, dtype: None, default="x",
                          package="definitely-missing-pkg", modules=("definitely_missing_pkg",))
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            from crysviz_ase import server
            calls = []
            main = server.main
            server.main = lambda args: calls.append(args) or 0
            try:
                self.assertEqual(example.serve([]), 2)
                self.assertEqual(example.serve(["--dry-run"]), 0)  # the stand-in needs no package
            finally:
                server.main = main
        self.assertIn("needs definitely-missing-pkg", err.getvalue())
        self.assertIn("pip install -r ", err.getvalue())
        self.assertEqual(calls, [["--model", "needs-missing:x"]])

    def test_list_and_check_do_not_start_a_server(self):
        example = load_example("template").EXAMPLE
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(self.serve(example, ["--list"]), [])
            self.assertEqual(self.serve(example, ["--check"]), [])
        self.assertIn("argon", out.getvalue())
        self.assertIn("(default)", out.getvalue())


@unittest.skipUnless(crysviz_ase._has_module("flask_socketio"), "needs flask-socketio")
class ProtocolTests(unittest.TestCase):
    """A dry-run example answers the page like the main server."""

    def test_info_and_compute(self):
        from crysviz_ase import server
        example = load_example(example_names()[0]).EXAMPLE
        family = example.register(name="dry-protocol", dry_run="emt")
        spec = f"{family}:{example.default}"
        pool = server.ModelPool([spec], device="cpu", dtype="float32")
        pool.get(spec)
        app, socketio = server.create_app(pool)
        client = socketio.test_client(app)
        try:
            info = client.emit("info", callback=True)
            self.assertEqual((info["protocol"], info["default"]), (3, spec))
            self.assertTrue(info["models"][0]["label"].endswith("[dry run: EMT]"))
            atoms = cu_cell()
            reply = client.emit("compute", {
                "numbers": atoms.numbers.astype(np.int32).tobytes(), "positions": atoms.positions.tobytes(),
                "cell": atoms.cell.array.reshape(-1).tolist(), "pbc": True, "stress": True}, callback=True)
            self.assertAlmostEqual(reply["energy"], emt_energy(atoms), places=10)
            self.assertEqual(len(reply["stress"]), 6)
        finally:
            client.disconnect()


@unittest.skipUnless(crysviz_ase._has_module("flask_socketio"), "needs flask-socketio")
class CheckServerTests(unittest.TestCase):
    """backend/examples/check_server.py, through the Socket.IO test client."""

    def run_check(self, example, names, model="argon"):
        from crysviz_ase import server
        spec = importlib.util.spec_from_file_location("crysviz_check_server", os.path.join(EXAMPLES, "check_server.py"))
        checker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(checker)
        family = example.register(name=f"check-{id(example)}")
        pool = server.ModelPool([f"{family}:{model}"], device="cpu", dtype="float64")
        app, socketio = server.create_app(pool)
        client = socketio.test_client(app)
        lines = []
        try:
            ok = checker.check(lambda event, data=None: client.emit(event, callback=True) if data is None
                               else client.emit(event, data, callback=True), names=names, out=lines.append)
        finally:
            client.disconnect()
        return ok, "\n".join(lines)

    def test_a_correct_calculator_passes(self):
        ok, report = self.run_check(load_example("template").EXAMPLE, ["si", "nacl"])
        self.assertTrue(ok, report)
        self.assertIn("all checks passed", report)

    def test_a_stress_in_gpa_is_caught(self):
        template = load_example("template")

        class GPaStress(template.PairCalculator):
            def calculate(self, *args, **kwargs):
                super().calculate(*args, **kwargs)
                self.results["stress"] = self.results["stress"] * 160.21766208

        example = Example(name="gpa", default="argon",
                          make=lambda model, device, dtype: GPaStress(sigma=3.4, epsilon=0.0104, rc=10.2))
        ok, report = self.run_check(example, ["si"])
        self.assertFalse(ok)
        self.assertIn("force atom 0 x", report)
        self.assertRegex(report, r"stress xx: .* FAIL")


if __name__ == "__main__":
    unittest.main()
