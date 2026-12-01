"""Template: an example server to copy for your own potential.

    python examples/mlip_servers/template/server.py                    # Lennard-Jones argon
    python examples/mlip_servers/template/server.py neon,epsilon=0.004 --port 5002
    crysviz-mlip-server --model examples/mlip_servers/template/server.py:make,model=neon \
                        --model examples/mlip_servers/template/server.py:make,model=argon   # two: a menu

For your own model: copy this folder (cp -r examples/mlip_servers/template
examples/mlip_servers/my-model), then change MODELS, make() and
requirements.txt. Everything else -- the Socket.IO protocol, --port and
--host, the page's model menu -- is crysviz-mlip-server's
(pip install 'crysviz[mlip-server]').

make() may return any ASE calculator. PairCalculator below shows what one
needs when your model has none: energy (eV), forces (eV/Å) and, for periodic
cells, stress (eV/Å³, ASE's sign: positive when the cell pulls in). It needs
only ASE and NumPy.
"""
import sys

import numpy as np
from ase.calculators.calculator import Calculator, all_changes
from ase.neighborlist import neighbor_list
from ase.stress import full_3x3_to_voigt_6_stress

# The CrysViz MLIP server (pip install 'crysviz[mlip-server]', or -e '.[mlip-server]' in a checkout).
from crysviz.mlip_server import Model

# Lennard-Jones parameters (sigma Å, epsilon eV) of the noble gases.
MODELS = {
    "argon": (3.40, 0.0104),
    "neon": (2.75, 0.0031),
    "krypton": (3.65, 0.0141),
}


def make(model="argon", device="cpu", dtype="float32", epsilon=0.0, cutoff=3.0):
    """The ASE calculator for `model` (a name from MODELS here).

    crysviz-mlip-server calls it with the spec's keyword arguments:
    --model server.py:make,model=neon,epsilon=0.012 is make(model="neon",
    epsilon=0.012); values are read as JSON (numbers, true/false), else as
    text. device ('cpu', 'cuda', 'mps') and dtype ('float32', 'float64') are
    options like any other; a PyTorch model would pass them on.
    """
    if model not in MODELS:
        raise ValueError(f"no model {model!r}; this example has {', '.join(MODELS)}")
    sigma, default_epsilon = MODELS[model]
    calc = PairCalculator(sigma=sigma, epsilon=epsilon or default_epsilon, rc=cutoff * sigma)
    # Return the calculator alone, or a Model to say more: a label for the page,
    # and the elements the model has parameters for (None: any element).
    return Model(calc, label=f"Lennard-Jones {model}", elements=None, dtype="float64")


class PairCalculator(Calculator):
    """Lennard-Jones, shifted to zero at rc: a complete ASE calculator in ~25 lines."""

    implemented_properties = ["energy", "free_energy", "forces", "stress"]

    def __init__(self, sigma, epsilon, rc, **kwargs):
        super().__init__(**kwargs)
        self.sigma, self.epsilon, self.rc = sigma, epsilon, rc

    def calculate(self, atoms=None, properties=("energy",), system_changes=all_changes):
        super().calculate(atoms, properties, system_changes)
        # Every pair within rc, both ways round: i, j, distance d, vector D = r_j - r_i (+ cell shifts).
        i, j, d, D = neighbor_list("ijdD", self.atoms, self.rc)
        s6 = (self.sigma / d) ** 6
        shift = (self.sigma / self.rc) ** 6
        e = 4 * self.epsilon * (s6 * s6 - s6 - shift * shift + shift)  # zero at rc
        de = 4 * self.epsilon * (-12 * s6 * s6 + 6 * s6) / d          # dE/dd for one pair
        energy = 0.5 * e.sum()                                         # each pair is listed twice
        forces = np.zeros((len(self.atoms), 3))
        np.add.at(forces, i, (de / d)[:, None] * D)                   # F_i = sum_j e'(d) D/d
        self.results["energy"] = self.results["free_energy"] = energy
        self.results["forces"] = forces
        if self.atoms.cell.rank == 3:
            virial = 0.5 * np.einsum("p,pa,pb->ab", de / d, D, D)     # dE/dstrain
            self.results["stress"] = full_3x3_to_voigt_6_stress(virial / self.atoms.get_volume())


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
