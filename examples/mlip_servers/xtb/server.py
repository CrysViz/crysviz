"""xTB example server for CrysViz: GFN2-xTB and GFN1-xTB semi-empirical tight
binding through tblite -- a quantum-mechanical baseline next to the ML
potentials, for molecules and periodic cells, elements H to Rn.

    python examples/mlip_servers/xtb/server.py                         # GFN2-xTB
    python examples/mlip_servers/xtb/server.py GFN1-xTB,electronic_temperature=1000
    crysviz-mlip-server --model examples/mlip_servers/xtb/server.py:make,model=GFN1-xTB   # the same, options as key=value

No weights: the parameters are part of tblite (LGPL-3.0). README.md here.
"""
import sys

from crysviz.mlip_server import Model

MODELS = {
    "GFN2-xTB": "the default: geometries, frequencies, non-covalent interactions",
    "GFN1-xTB": "the earlier parametrisation",
    "IPEA1-xTB": "for ionisation potentials and electron affinities",
}


def make(model="GFN2-xTB", device="cpu", dtype="float32", accuracy=1.0, electronic_temperature=300.0):
    """tblite's ASE calculator. CPU, float64; slower per atom than the ML potentials.

    accuracy: tblite's numerical accuracy (smaller is tighter).
    electronic_temperature: in K, for the Fermi smearing (raise it for metals).
    The charge and spin come from the structure (initial charges, magnetic moments).
    """
    from tblite.ase import TBLite

    calc = TBLite(method=model, accuracy=accuracy, electronic_temperature=electronic_temperature, verbosity=0)
    return Model(calc, label=model, dtype="float64")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
