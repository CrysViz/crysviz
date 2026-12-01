"""MatterSim example server for CrysViz: Microsoft's MatterSim v1 (an M3GNet
architecture trained on structures sampled over wide ranges of temperature
and pressure).

    python examples/mlip_servers/mattersim/server.py                     # MatterSim-v1.0.0-5M
    python examples/mlip_servers/mattersim/server.py mattersim-v1.0.0-1m
    python examples/mlip_servers/mattersim/server.py ~/fits/finetuned.pth
    crysviz-mlip-server --model examples/mlip_servers/mattersim/server.py:make,device=cuda   # the same, options as key=value

Weights download from the microsoft/mattersim GitHub repository into
~/.local/mattersim/pretrained_models on first use (18 MB / 91 MB). MIT.
README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# mattersim.forcefield.potential.Potential.from_checkpoint (mattersim 1.2.5).
MODELS = {
    "mattersim-v1.0.0-5m": "5M parameters, more accurate (91 MB)",
    "mattersim-v1.0.0-1m": "1M parameters, faster (18 MB)",
}


def make(model="mattersim-v1.0.0-5m", device="cpu", dtype="float32"):
    """MatterSimCalculator for a pretrained name or a checkpoint file. float32."""
    from mattersim.forcefield import MatterSimCalculator

    path = Path(model).expanduser()
    load_path = str(path) if path.is_file() else model  # the names are matched case-insensitively
    calc = MatterSimCalculator.from_checkpoint(load_path=load_path, device=device)  # stress in eV/Å³
    name = path.name if path.is_file() else model.replace("mattersim-", "")
    return Model(calc, label=f"MatterSim {name}", dtype="float32")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
