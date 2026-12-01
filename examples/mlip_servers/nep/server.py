"""NEP example server for CrysViz: neuroevolution potentials (GPUMD) through
calorine's CPU calculator -- NEP89 as in the browser, or any nep.txt.

    python examples/mlip_servers/nep/server.py                        # NEP89, the file CrysViz ships
    python examples/mlip_servers/nep/server.py ~/fits/nep.txt # your own NEP model
    python examples/mlip_servers/nep/server.py nep89,d3=pbe   # + D3(BJ) dispersion (calorine's)
    crysviz-mlip-server --model examples/mlip_servers/nep/server.py:make   # the same through the server command

NEP89 is docs/external/nep_wasm/nep89_20250409.txt in the CrysViz repository
(GPL-3.0, from GPUMD): nothing downloads. CPU only; GPUMD itself runs NEP on
GPUs, outside ASE. README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# The NEP89 file the in-browser NEP uses: the repository's docs/external/nep_wasm.
NEP89 = Path(__file__).resolve().parents[3] / "docs" / "external" / "nep_wasm" / "nep89_20250409.txt"

MODELS = {
    "nep89": "NEP89 (2025-04-09): 89 elements, the in-browser NEP; in this repository, 16 MB",
}


def make(model="nep89", device="cpu", dtype="float32", d3=""):
    """CPUNEP for nep89 or a nep.txt file. NEP runs in float64 on the CPU.

    d3: a functional (pbe, pbesol, ...) to add calorine's D3(BJ) dispersion.
    """
    from calorine.calculators import CPUNEP

    path = NEP89 if model == "nep89" else Path(model).expanduser()
    dftd3 = dict(functional=d3, potential_cutoff=12.0, coordination_number_cutoff=6.0) if d3 else None
    calc = CPUNEP(str(path), dftd3=dftd3)
    label = ("NEP89" if model == "nep89" else f"NEP {path.name}") + (f" + D3({d3})" if d3 else "")
    return Model(calc, label=label, elements=sorted(calc.supported_species), dtype="float64")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
