"""GRACE example server for CrysViz: the GRACE foundation models (ICAMS,
tensorpotential, TensorFlow), or a GRACE model you fitted.

    python examples/mlip_servers/grace/server.py                          # GRACE-2L-OAM
    python examples/mlip_servers/grace/server.py GRACE-2L-OAM-L   # short names work too
    python examples/mlip_servers/grace/server.py GRACE-1L-OMAT-medium-ft-AM-fp64
    python examples/mlip_servers/grace/server.py ~/fits/seed/1/saved_model   # your own fit
    crysviz-mlip-server --model examples/mlip_servers/grace/server.py:make,device=cuda   # the same, options as key=value

Foundation models download from Hugging Face (AMS-ICAMS-RUB/grace-foundation-
models) into ~/.cache/grace ($GRACE_CACHE) on first use. Code and models are
under the Academic Software License (no commercial use). README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# A few of tensorpotential.calculator.foundation_models.MODELS_NAME_LIST
# (tensorpotential 0.6.2.1); `grace_models list` prints them all.
MODELS = {
    "GRACE-2L-OAM": "2 layers, OMat24 then sAlex + MPtrj (fp64)",
    "GRACE-1L-OAM": "1 layer, faster", "GRACE-FS-OAM": "Finnis-Sinclair-like, fastest",
    "GRACE-2L-OMAT": "2 layers, OMat24 only",
    "GRACE-2L-OAM-L": "= GRACE-2L-OMAT-large-ft-AM (fp32; add -fp64 to the full name for fp64)",
    "GRACE-2L-OAM-M": "= GRACE-2L-OMAT-medium-ft-AM",
    "GRACE-3L-OMAT-large-ft-AM": "3 layers (fp32)",
    "GRACE-2L-SMAX-OMAT-large": "SMAX data",
}


def make(model="GRACE-2L-OAM", device="cpu", dtype="float32"):
    """TPCalculator for a foundation model name or a saved-model directory.

    TensorFlow picks its device itself (a GPU when it sees one); run with
    CUDA_VISIBLE_DEVICES= to keep it on the CPU. The precision is the model's:
    names ending in -fp64 are float64.
    """
    from tensorpotential.calculator import TPCalculator, grace_fm
    from tensorpotential.calculator.foundation_models import MODELS_ALIASES_DICT

    path = Path(model).expanduser()
    if path.exists():  # a model you fitted (gracemaker writes seed/<n>/saved_model)
        return Model(TPCalculator(model=str(path)), label=f"GRACE {path.name}")
    # grace_fm() checks the name before it resolves short names: resolve them here.
    name = MODELS_ALIASES_DICT.get(model, model)
    return Model(grace_fm(name), label=model, dtype="float64" if name.endswith("-fp64") else None)


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
