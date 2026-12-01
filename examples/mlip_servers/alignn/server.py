"""ALIGNN-FF example server for CrysViz: the atomistic line graph neural
network force fields of NIST JARVIS.

    python examples/mlip_servers/alignn/server.py                       # alignn_ff_mptrj
    python examples/mlip_servers/alignn/server.py alignn_ff_omat24_1m
    python examples/mlip_servers/alignn/server.py ~/fits/alignn_run    # a folder with best_model.pt + config.json
    crysviz-mlip-server --model examples/mlip_servers/alignn/server.py:make,device=cuda   # the same, options as key=value

Models download from figshare into ~/.cache/atomgptlab/alignn_ff on first use.
README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# A few of alignn/registry/alignn_ff.yml, section figshare_ff (alignn 2026.11.2).
MODELS = {
    "alignn_ff_mptrj": "MPtrj (alignn's default)",
    "alignn_ff_omat24_1m": "OMat24, 1M structures",
    "alignn_ff_matpes_pbe": "MatPES PBE",
    "alignn_ff_matpes_r2scan": "MatPES r2SCAN",
    "v12.2.2024_dft_3d_307k": "JARVIS-DFT 3D",
}


def make(model="alignn_ff_mptrj", device="cpu", dtype="float32"):
    """AlignnAtomwiseCalculator for a figshare model name or a model folder."""
    from alignn.ff.calculators import AlignnAtomwiseCalculator, get_figshare_model_ff

    path = Path(model).expanduser()
    if not path.is_dir():
        path = Path(get_figshare_model_ff(model_name=model))  # downloads and unzips once
    calc = AlignnAtomwiseCalculator(path=str(path), device=device)
    return Model(calc, label=f"ALIGNN-FF {Path(model).name}")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
