"""crysviz.mlip_server with ASE's own calculators (needs crysviz[mlip-server]; skipped without it)."""

import importlib.util
import os
import tempfile
import textwrap
import unittest

HAVE_EXTRA = all(importlib.util.find_spec(name) for name in ("ase", "numpy", "flask_socketio"))


def aluminium():
    from ase.build import bulk

    atoms = bulk("Al", "fcc", a=4.05, cubic=True)
    atoms.rattle(0.05, seed=3)
    return atoms


@unittest.skipUnless(HAVE_EXTRA, "needs crysviz[mlip-server]")
class ResolveTests(unittest.TestCase):
    def test_alias_and_import_path(self):
        from ase.calculators.emt import EMT
        from ase.calculators.lj import LennardJones
        from crysviz.mlip_server import resolve

        self.assertIsInstance(resolve("emt").calc, EMT)
        lj = resolve("ase.calculators.lj:LennardJones,sigma=2.3,smooth=true").calc
        self.assertIsInstance(lj, LennardJones)
        self.assertEqual((lj.parameters.sigma, lj.parameters.smooth), (2.3, True))

    def test_file_factory(self):
        from crysviz.mlip_server import resolve

        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "my_calc.py")
            with open(path, "w") as handle:
                handle.write(textwrap.dedent("""
                    from ase.calculators.emt import EMT
                    from crysviz.mlip_server import Model

                    def make(label="mine"):
                        return Model(EMT(), label=label, elements=["Al"])
                """))
            model = resolve(f"{path}:make,label=Mine")
        self.assertEqual((model.label, model.elements), ("Mine", ["Al"]))

    def test_errors_name_the_problem(self):
        from crysviz.mlip_server import ModelError, resolve

        for spec, text in [("nonsense", "is not"), ("emt:large", "takes no"), ("emt,sigma", "key=value"),
                           ("no_such_module_x:F", "cannot import"), ("ase.calculators.emt:Nope", "has no"),
                           ("./no_such_file_x.py:make", "no file")]:
            with self.subTest(spec=spec), self.assertRaisesRegex(ModelError, text):
                resolve(spec)


@unittest.skipUnless(HAVE_EXTRA, "needs crysviz[mlip-server]")
class ProtocolTests(unittest.TestCase):
    def setUp(self):
        from ase.calculators.emt import EMT
        from crysviz.mlip_server._app import create_app
        from crysviz.mlip_server._models import ModelPool

        self.loads = 0

        def lazy_emt():
            self.loads += 1
            return EMT()

        from crysviz.mlip_server import Model

        app, socketio = create_app(ModelPool({"emt": EMT(), "lazy": lazy_emt, "class": EMT, "broken": "no_such_module_x:F",
                                              "single": lambda: Model(EMT(), label="EMT in float32", dtype="float32")}))
        self.client = socketio.test_client(app)

    def ask(self, event, data=None):
        return self.client.emit(event, data, callback=True) if data is not None else self.client.emit(event, callback=True)

    def test_info_lists_models_without_loading_them(self):
        info = self.ask("info")
        self.assertEqual((info["server"], info["protocol"], info["default"]), ("crysviz-ase", 3, "emt"))
        self.assertEqual([(m["id"], m["loaded"]) for m in info["models"]],
                         [("emt", False), ("lazy", False), ("class", False), ("broken", False), ("single", False)])
        self.assertEqual(self.loads, 0)

    def test_select_loads_once_and_reports_failures(self):
        self.assertTrue(self.ask("select", {"model": "lazy"})["loaded"])
        self.ask("select", {"model": "lazy"})
        self.assertEqual(self.loads, 1)
        self.assertTrue(self.ask("select", {"model": "class"})["loaded"])  # a class is a factory
        self.assertIn("cannot import", self.ask("select", {"model": "broken"})["error"])
        self.assertIn("does not offer", self.ask("select", {"model": "os:system"})["error"])

    def test_dtype_from_the_calculator_or_the_model(self):
        self.assertEqual(self.ask("select", {"model": "emt"})["dtype"], "float64")  # EMT says nothing
        single = self.ask("select", {"model": "single"})
        self.assertEqual((single["label"], single["dtype"]), ("EMT in float32", "float32"))

    def test_compute_matches_ase(self):
        import numpy as np
        from ase.calculators.emt import EMT

        atoms = aluminium()
        reply = self.ask("compute", {
            "model": "emt", "numbers": atoms.numbers.astype(np.int32).tobytes(),
            "positions": atoms.positions.tobytes(), "cell": atoms.cell.array.ravel().tolist(),
            "pbc": True, "stress": True})
        atoms.calc = EMT()
        self.assertAlmostEqual(reply["energy"], atoms.get_potential_energy(), places=10)
        np.testing.assert_allclose(np.frombuffer(reply["forces"]).reshape(-1, 3), atoms.get_forces(), atol=1e-12)
        np.testing.assert_allclose(reply["stress"], atoms.get_stress(voigt=True), atol=1e-12)

    def test_compute_refuses_mismatched_arrays(self):
        import numpy as np

        reply = self.ask("compute", {"model": "emt", "numbers": np.array([13], np.int32).tobytes(),
                                     "positions": np.zeros(6).tobytes(), "cell": np.eye(3).ravel().tolist()})
        self.assertIn("1 atomic numbers for 2 positions", reply["error"])


@unittest.skipUnless(HAVE_EXTRA, "needs crysviz[mlip-server]")
class ServerTests(unittest.TestCase):
    def test_starts_on_a_free_port_and_closes(self):
        from ase.calculators.emt import EMT
        from crysviz.mlip_server import Server

        server = Server(EMT(), port=0).start()
        try:
            self.assertRegex(server.url, r"^http://127\.0\.0\.1:[1-9]\d*$")
            self.assertEqual(server.pool.default, "EMT")
            self.assertTrue(server.pool.describe("EMT")["loaded"])
        finally:
            server.close()


if __name__ == "__main__":
    unittest.main()
