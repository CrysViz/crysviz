"""DeePMD-kit example server for CrysViz: the DPA-2, DPA-3 and DPA-4
pretrained models, or any DeePMD model file.

    python examples/mlip_servers/deepmd/server.py                         # DPA-3.3-1M, its Omat24 branch
    python examples/mlip_servers/deepmd/server.py DPA-3.3-1M,head=OMol25     # another branch
    python examples/mlip_servers/deepmd/server.py DPA4-Air-OMat24-v20260805
    python examples/mlip_servers/deepmd/server.py ~/fits/frozen_model.pth
    crysviz-mlip-server --model examples/mlip_servers/deepmd/server.py:make,device=cuda   # the same, options as key=value

Named models download from Hugging Face (deepmodelingcommunity; mirrors on
hf-mirror.com and ModelScope) into ~/.cache/deepmd/pretrained/models on first
use, the same as `dp pretrained download NAME`. README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# deepmd.pretrained.registry.MODEL_REGISTRY (deepmd-kit 3.2.0).
MODELS = {
    "DPA-3.3-1M": "DPA-3.3, 1M parameters, multi-task: head=Omat24 unless given (42 MB; CC-BY-4.0)",
    "DPA-3.2-5M": "DPA-3.2, 5M parameters, multi-task: its default head is OMat24 (65 MB; CC-BY-4.0)",
    "DPA-3.1-3M": "DPA-3.1, multi-task: head=Omat24 unless given (47 MB; CC-BY-4.0)",
    "DPA-2.4-7M": "DPA-2.4, multi-task: head=Omat24 unless given (169 MB; CC-BY-4.0)",
    "DPA3-Omol-Large": "DPA-3, OMol25 molecules (224 MB; CC-BY-4.0)",
    "DPA4-Mini-OMat24-v20260805": "DPA-4 Mini, OMat24 (3 MB; CC-BY-NC-4.0)",
    "DPA4-Neo-OMat24-v20260805": "DPA-4 Neo, OMat24 (5 MB; CC-BY-NC-4.0)",
    "DPA4-Nano-OMat24-v20260805": "DPA-4 Nano, OMat24 (2 MB; CC-BY-NC-4.0)",
    "DPA4-Air-OMat24-v20260805": "DPA-4 Air, OMat24 (21 MB; CC-BY-NC-4.0)",
    "DPA4-Plus-OMat24-v20260805": "DPA-4 Plus, OMat24 (36 MB; CC-BY-NC-4.0)",
}

# Multi-task models whose file names no default branch: the branch their model
# cards suggest starting with (dp --pt show MODEL model-branch lists the rest).
DEFAULT_HEADS = {"DPA-3.3-1M": "Omat24", "DPA-3.1-3M": "Omat24", "DPA-2.4-7M": "Omat24"}


def make(model="DPA-3.3-1M", device="cpu", dtype="float32", head=""):
    """deepmd's DP calculator for a pretrained name or a model file (.pth, .pt2, .pb).

    head: the branch of a multi-task model (dp --pt show MODEL model-branch
    lists them); DEFAULT_HEADS when not given. DeePMD-kit uses a GPU when it
    sees one; CUDA_VISIBLE_DEVICES= keeps it on the CPU.
    """
    from deepmd.calculator import DP

    path = Path(model).expanduser()
    name = path.stem if path.is_file() else model
    if not path.is_file():
        from deepmd.pretrained.download import resolve_model_path
        path = resolve_model_path(model)  # downloads once, checks the SHA-256
        head = head or DEFAULT_HEADS.get(model, "")
    calc = DP(model=str(path), head=head or None)
    return Model(calc, label=name + (f" ({head})" if head else ""))


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
