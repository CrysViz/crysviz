"""CHGNet example server for CrysViz: the crystal Hamiltonian graph network
(Ceder group), with magnetic moments, trained on MPtrj.

    python examples/mlip_servers/chgnet/server.py                     # CHGNet 0.3.0
    python examples/mlip_servers/chgnet/server.py r2scan      # fine-tuned on MP r2SCAN
    python examples/mlip_servers/chgnet/server.py ~/fits/chgnet.pth.tar   # your own fine-tune
    crysviz-mlip-server --model examples/mlip_servers/chgnet/server.py:make,device=cuda   # the same, options as key=value

The pretrained weights are inside the chgnet package (BSD-3-Clause): nothing
downloads at run time. README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# chgnet.model.CHGNet.load(model_name=...) in chgnet 0.4.2.
MODELS = {
    "0.3.0": "MPtrj, PBE(+U) (the default and latest)",
    "0.2.0": "the earlier MPtrj model",
    "r2scan": "0.3.0 fine-tuned on MP r2SCAN",
}


def make(model="0.3.0", device="cpu", dtype="float32"):
    """CHGNetCalculator for a packaged model name or a checkpoint file. float32."""
    from chgnet.model import CHGNet
    from chgnet.model.dynamics import CHGNetCalculator

    path = Path(model).expanduser()
    if path.is_file():
        net = CHGNet.from_file(str(path))
    else:
        net = CHGNet.load(model_name=model, use_device=device, verbose=False)
    calc = CHGNetCalculator(model=net, use_device=device)  # stress in eV/Å³ (stress_weight=GPa)
    return Model(calc, label=f"CHGNet {path.name if path.is_file() else model}", dtype="float32")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
