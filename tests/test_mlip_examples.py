"""The example servers in examples/mlip_servers, without their model packages
or weights (pip install -e '.[mlip-server]'):

    python -m pytest tests/test_mlip_examples.py

Every example is imported (which must not import its model package) and
checked for its files and its make(); the template is served through
crysviz.mlip_server, from Python and as `python server.py`, and its own
calculator is checked against ASE and finite differences, as is
check_server.py.
"""
import importlib.util
import inspect
import os
import socket
import subprocess
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
EXAMPLES = os.path.join(ROOT, "examples", "mlip_servers")


def has(module):
    return importlib.util.find_spec(module) is not None


HAVE_SERVER = all(has(m) for m in ("ase", "numpy", "flask_socketio", "simple_websocket"))
# Packages an example may import when it is merely imported: the server's own.
SERVER_PACKAGES = {"crysviz", "ase", "numpy", "scipy"}


def example_names():
    return sorted(name for name in os.listdir(EXAMPLES)
                  if os.path.isfile(os.path.join(EXAMPLES, name, "server.py")))


def example_path(name):
    return os.path.join(EXAMPLES, name, "server.py")


def load_example(name):
    spec = importlib.util.spec_from_file_location(f"crysviz_example_{name.replace('-', '_')}", example_path(name))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FilesTests(unittest.TestCase):
    def test_there_are_examples(self):
        self.assertGreaterEqual(len(example_names()), 14)
        self.assertIn("template", example_names())

    def test_every_example_has_its_files_and_an_index_entry(self):
        with open(os.path.join(EXAMPLES, "README.md"), encoding="utf-8") as f:
            index = f.read()
        for name in example_names():
            with self.subTest(example=name):
                for filename in ("server.py", "README.md", "requirements.txt"):
                    self.assertTrue(os.path.isfile(os.path.join(EXAMPLES, name, filename)), filename)
                # The server is installed first (the [mlip-server] extra), then the model's package.
                for filename in ("requirements.txt", "README.md"):
                    with open(os.path.join(EXAMPLES, name, filename), encoding="utf-8") as f:
                        self.assertIn("pip install -e '.[mlip-server]'", f.read(), filename)
                with open(example_path(name), encoding="utf-8") as f:
                    self.assertIn(f"examples/mlip_servers/{name}/server.py", f.read(), "its docstring says how to run it")
                self.assertIn(f"]({name}/)", index, "examples/mlip_servers/README.md must list it")


@unittest.skipUnless(has("ase") and has("numpy"), "needs the mlip-server extra")
class MakeTests(unittest.TestCase):
    def test_importing_an_example_imports_no_model_package(self):
        stdlib = set(sys.stdlib_module_names) | {"cython_runtime"}
        load_example("template")  # what ASE and NumPy import lazily on first use comes in here
        for name in example_names():
            with self.subTest(example=name):
                before = set(sys.modules)
                load_example(name)
                new = {m.split(".")[0] for m in set(sys.modules) - before if not m.startswith("_")}
                self.assertEqual(sorted(new - stdlib - SERVER_PACKAGES), [],
                                 f"{name}: import the model package inside make()")

    def test_make_takes_model_device_dtype_with_defaults(self):
        for name in example_names():
            with self.subTest(example=name):
                module = load_example(name)
                params = list(inspect.signature(module.make).parameters.values())
                self.assertEqual([p.name for p in params[:3]], ["model", "device", "dtype"])
                self.assertTrue(all(p.default is not inspect.Parameter.empty for p in params), "every option has a default")
                if hasattr(module, "MODELS") and not params[0].default.endswith((".pt2", ".txt")):
                    self.assertIn(params[0].default, module.MODELS, "the default model is a known one")

    def test_a_missing_model_package_is_named(self):
        from crysviz.mlip_server import ModelError, resolve
        for name in example_names():
            if name == "template":
                continue
            with self.subTest(example=name):
                try:
                    resolve(f"{example_path(name)}:make")
                except (ImportError, ModelError) as error:
                    self.assertRegex(str(error), r"No module named|cannot import|no compiled model|not found|no file")
                except Exception as error:  # noqa: BLE001 -- installed here, but no weights
                    self.skipTest(f"{name}'s package is installed here ({type(error).__name__})")


@unittest.skipUnless(has("ase") and has("numpy"), "needs the mlip-server extra")
class TemplateTests(unittest.TestCase):
    """The template's PairCalculator, the pattern for a model with no ASE calculator."""

    def setUp(self):
        from ase.build import bulk
        from crysviz.mlip_server import resolve
        self.model = resolve(f"{example_path('template')}:make")
        atoms = bulk("Ar", "fcc", a=5.3, cubic=True).repeat(2)
        atoms.rattle(0.05, seed=1)
        atoms.set_cell(atoms.cell.array @ [[1.01, 0.02, 0], [0, 0.99, 0], [0, 0, 1]], scale_atoms=True)
        atoms.calc = self.model.calc
        self.atoms = atoms

    def test_the_spec_reaches_make(self):
        from crysviz.mlip_server import resolve
        self.assertEqual((self.model.label, self.model.dtype), ("Lennard-Jones argon", "float64"))
        neon = resolve(f"{example_path('template')}:make,model=neon,epsilon=0.02,cutoff=2.5")
        self.assertEqual((neon.label, neon.calc.epsilon, neon.calc.rc), ("Lennard-Jones neon", 0.02, 2.5 * 2.75))
        with self.assertRaises(TypeError):
            resolve(f"{example_path('template')}:make,epsilom=0.02")

    def test_equals_ases_lennard_jones(self):
        import numpy as np
        from ase.calculators.lj import LennardJones
        other = self.atoms.copy()
        other.calc = LennardJones(sigma=3.40, epsilon=0.0104, rc=10.2, smooth=False)
        self.assertAlmostEqual(self.atoms.get_potential_energy(), other.get_potential_energy(), places=10)
        np.testing.assert_allclose(self.atoms.get_forces(), other.get_forces(), atol=1e-12)
        np.testing.assert_allclose(self.atoms.get_stress(), other.get_stress(), atol=1e-12)

    def test_forces_and_stress_are_derivatives(self):
        import numpy as np
        from ase.calculators.fd import calculate_numerical_forces, calculate_numerical_stress
        np.testing.assert_allclose(self.atoms.get_forces(), calculate_numerical_forces(self.atoms, eps=1e-5),
                                   atol=1e-8)
        np.testing.assert_allclose(self.atoms.get_stress(), calculate_numerical_stress(self.atoms, eps=1e-6),
                                   atol=1e-9)


@unittest.skipUnless(HAVE_SERVER, "needs the mlip-server extra")
class ProtocolTests(unittest.TestCase):
    """An example served by crysviz.mlip_server answers the page."""

    def test_info_select_and_compute(self):
        import numpy as np
        from ase.build import bulk
        from crysviz.mlip_server._app import create_app
        from crysviz.mlip_server._models import ModelPool

        spec = f"{example_path('template')}:make,model=neon"
        app, socketio = create_app(ModelPool({spec: spec}))
        client = socketio.test_client(app)
        try:
            info = client.emit("info", callback=True)
            self.assertEqual((info["protocol"], info["default"], info["models"][0]["loaded"]), (3, spec, False))
            selected = client.emit("select", {"model": spec}, callback=True)
            self.assertEqual((selected["label"], selected["dtype"]), ("Lennard-Jones neon", "float64"))
            atoms = bulk("Ne", "fcc", a=4.4, cubic=True)
            atoms.rattle(0.05, seed=2)
            reply = client.emit("compute", {
                "numbers": atoms.numbers.astype(np.int32).tobytes(), "positions": atoms.positions.tobytes(),
                "cell": atoms.cell.array.reshape(-1).tolist(), "pbc": True, "stress": True, "model": spec}, callback=True)
            atoms.calc = load_example("template").make("neon").calc
            self.assertAlmostEqual(reply["energy"], atoms.get_potential_energy(), places=10)
            self.assertEqual(len(reply["stress"]), 6)
        finally:
            client.disconnect()


@unittest.skipUnless(HAVE_SERVER and has("socketio") and has("websocket"), "needs the mlip-server extra and websocket-client")
class CommandLineTests(unittest.TestCase):
    """python server.py MODEL,key=value --port N: crysviz-mlip-server with that make()."""

    def test_python_server_py_serves_its_make(self):
        import socketio
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        env = {**os.environ, "PYTHONPATH": os.path.join(ROOT, "src") + os.pathsep + os.environ.get("PYTHONPATH", "")}
        server = subprocess.Popen([sys.executable, example_path("template"), "neon,epsilon=0.004", "--port", str(port)],
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)
        client = socketio.SimpleClient()
        try:
            for _ in range(100):
                try:
                    client.connect(f"http://127.0.0.1:{port}", transports=["websocket"])
                    break
                except Exception:  # noqa: BLE001 -- not listening yet
                    if server.poll() is not None:
                        self.fail(server.stdout.read())
                    time.sleep(0.1)
            info = client.call("info", timeout=10)
            model = info["models"][0]
            self.assertTrue(model["id"].endswith("template/server.py:make,model=neon,epsilon=0.004"), model["id"])
            self.assertEqual((model["label"], model["loaded"]), ("Lennard-Jones neon", True))
        finally:
            client.disconnect()
            server.terminate()
            server.wait(10)


@unittest.skipUnless(HAVE_SERVER, "needs the mlip-server extra")
class CheckServerTests(unittest.TestCase):
    """examples/mlip_servers/check_server.py, through the Socket.IO test client."""

    def run_check(self, models, names, select=None):
        from crysviz.mlip_server._app import create_app
        from crysviz.mlip_server._models import ModelPool

        spec = importlib.util.spec_from_file_location("crysviz_check_server", os.path.join(EXAMPLES, "check_server.py"))
        checker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(checker)
        app, socketio = create_app(ModelPool(models))
        client = socketio.test_client(app)
        lines = []
        try:
            ok = checker.check(lambda event, data=None: client.emit(event, callback=True) if data is None
                               else client.emit(event, data, callback=True), names=names, model=select, out=lines.append)
        finally:
            client.disconnect()
        return ok, "\n".join(lines)

    def template(self, model="argon"):
        return f"{example_path('template')}:make,model={model}"

    def test_a_correct_calculator_passes(self):
        ok, report = self.run_check({"argon": self.template()}, ["si", "nacl"])
        self.assertTrue(ok, report)
        self.assertIn("all checks passed", report)

    def test_a_model_picked_by_id(self):
        # The server's entry for a loaded model has error: None, which is not a failure.
        ok, report = self.run_check({"argon": self.template(), "neon": self.template("neon")}, ["si"], select="neon")
        self.assertTrue(ok, report)
        self.assertIn("(Lennard-Jones neon, cpu, float64)", report)

    def test_a_stress_in_gpa_is_caught(self):
        template = load_example("template")

        class GPaStress(template.PairCalculator):
            def calculate(self, *args, **kwargs):
                super().calculate(*args, **kwargs)
                self.results["stress"] = self.results["stress"] * 160.21766208

        ok, report = self.run_check({"gpa": GPaStress(sigma=3.4, epsilon=0.0104, rc=10.2)}, ["si"])
        self.assertFalse(ok)
        self.assertIn("force atom 0 x", report)
        self.assertRegex(report, r"stress xx: .* FAIL")


if __name__ == "__main__":
    unittest.main()
