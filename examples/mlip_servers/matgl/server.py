"""MatGL example server for CrysViz: M3GNet, TensorNet, CHGNet and QET
potentials from the Materials Virtual Lab's MatGL, trained on MatPES.

    python examples/mlip_servers/matgl/server.py                        # TensorNet, MatPES PBE
    python examples/mlip_servers/matgl/server.py M3GNet-PES-MatPES-r2SCAN-2025.2
    python examples/mlip_servers/matgl/server.py ~/fits/my_potential    # a saved model directory
    crysviz-mlip-server --model examples/mlip_servers/matgl/server.py:make,device=cuda   # the same, options as key=value

Named models download from Hugging Face (the materialyze organisation) into
~/.cache/matgl on first use. README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# Potentials (PES) in https://huggingface.co/materialyze, Nov 2026;
# matgl.get_available_pretrained_models() lists them all.
MODELS = {
    "TensorNet-PES-MatPES-PBE-2025.2": "TensorNet, MatPES PBE",
    "TensorNet-PES-MatPES-r2SCAN-2025.2": "TensorNet, MatPES r2SCAN",
    "M3GNet-PES-MatPES-PBE-2025.2": "M3GNet, MatPES PBE",
    "M3GNet-PES-MatPES-r2SCAN-2025.2": "M3GNet, MatPES r2SCAN",
    "CHGNet-PES-MatPES-PBE-1M-2026.9": "CHGNet (MatGL's), MatPES PBE",
    "QET-PES-MatPES-PBE-2025.2": "QET, MatPES PBE",
}


def make(model="TensorNet-PES-MatPES-PBE-2025.2", device="cpu", dtype="float32"):
    """PESCalculator for a model name, a Hugging Face repo (owner/name) or a saved directory.

    Runs on the CPU (MatGL builds its graphs there).
    """
    import matgl
    from matgl.ext.ase import PESCalculator

    potential = matgl.load_model(str(Path(model).expanduser()) if Path(model).expanduser().exists() else model)
    # PESCalculator reports stress in GPa unless told otherwise; ASE (and
    # CrysViz) need eV/Å³, in Voigt order.
    calc = PESCalculator(potential, stress_unit="eV/A3", use_voigt=True)
    return Model(calc, label=Path(model).name, elements=list(calc.element_types), dtype="float32")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
