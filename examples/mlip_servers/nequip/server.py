"""NequIP / Allegro example server for CrysViz: the NequIP and Allegro
foundation models from nequip.net (OAM: OMat24, then sAlex + MPtrj), or a
model you trained -- in both cases a compiled model file.

    nequip-compile nequip.net:mir-group/NequIP-OAM-L:0.1 nequip-oam-l.nequip.pt2 \
        --mode aotinductor --device cpu --target ase          # once: downloads and compiles
    python examples/mlip_servers/nequip/server.py nequip-oam-l.nequip.pt2
    crysviz-mlip-server --model examples/mlip_servers/nequip/server.py:make,device=cuda   # the same, options as key=value

The compiled file is tied to the device (--device cpu or cuda) and the PyTorch
version it was compiled with: compile it in the environment that serves it.
MIT (code). README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model, ModelError

# Model IDs on nequip.net (nequip docs, foundation_potentials.md, Nov 2026);
# compile one to the file name given here, then pass that file.
MODELS = {
    "nequip-oam-l.nequip.pt2": "from nequip.net:mir-group/NequIP-OAM-L:0.1 (also -S, -M, -XL)",
    "allegro-oam-l.nequip.pt2": "from nequip.net:mir-group/Allegro-OAM-L:0.1 (strictly local, fastest)",
}


def make(model="nequip-oam-l.nequip.pt2", device="cpu", dtype="float32"):
    """NequIPCalculator for a compiled model (.nequip.pt2, aotinductor, --target ase; or .nequip.pth)."""
    from nequip.integrations.ase import NequIPCalculator

    path = Path(model).expanduser()
    if not path.is_file():
        raise ModelError(f"no compiled model at {path}: compile one first, e.g. nequip-compile "
                         f"nequip.net:mir-group/NequIP-OAM-L:0.1 {path.name} --mode aotinductor "
                         f"--device {device} --target ase")
    calc = NequIPCalculator.from_compiled_model(str(path), device=device)
    return Model(calc, label=f"NequIP {path.name.split('.')[0]}")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
