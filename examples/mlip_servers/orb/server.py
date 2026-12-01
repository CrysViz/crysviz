"""Orb example server for CrysViz: the Orb v3 (and v2) force fields of
Orbital Materials.

    python examples/mlip_servers/orb/server.py                              # orb-v3-conservative-inf-omat
    python examples/mlip_servers/orb/server.py orb-v3-direct-20-omat    # fastest, not energy-conserving
    python examples/mlip_servers/orb/server.py orb-v3-conservative-inf-mpa,precision=float64
    crysviz-mlip-server --model examples/mlip_servers/orb/server.py:make,device=cuda   # the same, options as key=value

Weights download from Orbital Materials' public S3 bucket into the
cached_path cache (~/.cache/cached_path) on first use; ~100 MB each.
Apache-2.0. README.md here.
"""
import sys

from crysviz.mlip_server import Model, ModelError

# A few of orb_models.forcefield.pretrained.ORB_PRETRAINED_MODELS (orb-models 0.7.0).
MODELS = {
    "orb-v3-conservative-inf-omat": "OMat24, conservative, all neighbours (most accurate)",
    "orb-v3-conservative-20-omat": "OMat24, conservative, 20 neighbours (faster)",
    "orb-v3-direct-inf-omat": "OMat24, direct forces (fast; not energy-conserving)",
    "orb-v3-direct-20-omat": "OMat24, direct, 20 neighbours (fastest)",
    "orb-v3-conservative-inf-mpa": "MPtrj + sAlex (MP-compatible energies)",
    "orb-v3-conservative-omol": "molecules (OMol25)",
    "orbmol-v2": "molecules", "orb-v2": "older, direct forces",
}


def make(model="orb-v3-conservative-inf-omat", device="cpu", dtype="float32", precision="", compile=False):
    """ORBCalculator for a pretrained name.

    precision: float32-high (default with dtype=float32), float32-highest or
        float64 (default with dtype=float64).
    compile: torch.compile the model (slow first call, faster after).
    """
    from orb_models.forcefield import pretrained
    from orb_models.forcefield.inference.calculator import ORBCalculator

    load = pretrained.ORB_PRETRAINED_MODELS.get(model)
    if load is None:
        raise ModelError(f"orb-models has no model {model!r}; it has {', '.join(pretrained.ORB_PRETRAINED_MODELS)}")
    precision = precision or ("float64" if dtype == "float64" else "float32-high")
    orbff, atoms_adapter = load(device=device, precision=precision, compile=compile)
    calc = ORBCalculator(orbff, atoms_adapter, device=device)
    return Model(calc, label=model, dtype="float64" if precision == "float64" else "float32")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
