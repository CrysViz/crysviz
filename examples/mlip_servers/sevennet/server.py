"""SevenNet example server for CrysViz: the scalable equivariant potentials of
Seoul National University (MDIL), from SevenNet-0 to the multi-fidelity Omni.

    python examples/mlip_servers/sevennet/server.py                        # SevenNet-0 (in the package)
    python examples/mlip_servers/sevennet/server.py 7net-mf-ompa,modal=mpa
    python examples/mlip_servers/sevennet/server.py 7net-omni,modal=omat24
    python examples/mlip_servers/sevennet/server.py ~/fits/checkpoint_best.pth
    crysviz-mlip-server --model examples/mlip_servers/sevennet/server.py:make,device=cuda   # the same, options as key=value

SevenNet-0 and l3i5 are inside the sevenn package; OMat, MF-ompa and Omni
download from SevenNet's GitHub releases on first use. MIT. README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# sevenn.util.pretrained_name_to_path (sevenn 0.13.0).
MODELS = {
    "7net-0": "SevenNet-0, MPtrj (in the package)",
    "7net-l3i5": "SevenNet-l3i5, MPtrj, higher order (in the package)",
    "7net-omat": "OMat24 (63 MB download)",
    "7net-mf-ompa": "multi-fidelity: modal=mpa (MPtrj + sAlex) or omat24 (103 MB)",
    "7net-omni": "multi-task: modal=mpa, omat24, matpes_pbe, matpes_r2scan, omol25_low, ... (103 MB)",
}


def make(model="7net-0", device="cpu", dtype="float32", modal="", cueq=False):
    """SevenNetCalculator for a pretrained name or a checkpoint. float32.

    modal: the fidelity of a multi-fidelity model (7net-mf-ompa: mpa or
        omat24; 7net-omni: see MODELS). Required for those models.
    cueq: NVIDIA cuEquivariance kernels (GPU; pip install sevenn[cueq12]).
    """
    from sevenn.calculator import SevenNetCalculator

    if not modal and model in ("7net-mf-ompa", "7net-omni"):
        modal = "mpa"
    calc = SevenNetCalculator(model=str(Path(model).expanduser()) if Path(model).expanduser().is_file() else model,
                              device=device, modal=modal or None, enable_cueq=cueq)
    return Model(calc, label=f"SevenNet {Path(model).name}" + (f" ({modal})" if modal else ""), dtype="float32")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
