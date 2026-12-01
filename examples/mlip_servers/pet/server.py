"""PET example server for CrysViz: PET-MAD and the other uPET models
(lab-cosmo), fine-tuned PET checkpoints, and any exported metatomic model.

    python examples/mlip_servers/pet/server.py                            # PET-MAD S, latest version
    python examples/mlip_servers/pet/server.py pet-mad-xs         # the in-browser model, in PyTorch
    python examples/mlip_servers/pet/server.py pet-mad-s,version=1.5.0   # a release
    python examples/mlip_servers/pet/server.py pet-oam-l
    python examples/mlip_servers/pet/server.py ~/runs/finetune.ckpt    # a metatrain checkpoint
    python examples/mlip_servers/pet/server.py ~/runs/model.pt         # an exported metatomic model
    crysviz-mlip-server --model examples/mlip_servers/pet/server.py:make,device=cuda   # the same, options as key=value

Named models download from Hugging Face (lab-cosmo/upet, BSD-3-Clause) into
the Hugging Face cache on first use. README.md here.
"""
import sys
from pathlib import Path

from ase.data import chemical_symbols

from crysviz.mlip_server import Model

# upet.ase.UPETCalculator's docstring (upet 0.3.1); upet.list_upet() prints the current list.
MODELS = {
    "pet-mad-s": "PET-MAD S: materials, surfaces, molecules; r2SCAN; 113 MB",
    "pet-mad-xs": "PET-MAD XS: the in-browser PET-MAD-XS; 21 MB",
    "pet-mad-m": "PET-MAD M; 454 MB",
    "pet-omat-xs": "PET-OMat XS: materials, PBE (OMat24); 18 MB",
    "pet-omat-s": "PET-OMat S; 104 MB", "pet-omat-m": "PET-OMat M; 435 MB",
    "pet-omat-l": "PET-OMat L; 1 GB", "pet-omat-xl": "PET-OMat XL; 2.9 GB",
    "pet-oam-l": "PET-OAM L: MP-compatible PBE (OMat24 + sAlex + MPtrj); 772 MB",
    "pet-oam-xl": "PET-OAM XL; 2.9 GB",
    "pet-omatpes-l": "PET-OMATPES L: r2SCAN; 772 MB",
    "pet-omol-s": "PET-OMol S: molecules, wB97M-V; 114 MB",
    "pet-spice-s": "PET-SPICE S: molecules, wB97M-D3; 56 MB",
    "pet-mols-s": "PET-MOLS S: organic molecular crystals, PBE0+MBD; 14 MB",
}


def make(model="pet-mad-s", device="cpu", dtype="float32", version="latest", non_conservative=False, variant=""):
    """UPETCalculator for a uPET name or a .ckpt file; MetatomicCalculator for an exported .pt.

    version: a model release (1.5.0), or latest.
    non_conservative: forces and stress from the model's direct heads; faster,
        not energy-conserving (fine for relaxations, not for NVE).
    variant: the energy variant of a multi-variant model (e.g. r2scan).
    """
    import torch

    common = dict(device=device, non_conservative=non_conservative,
                  variants={"energy": variant} if variant else None)
    path = Path(model).expanduser()
    if path.suffix == ".pt":  # exported with `mtt export`: any metatrain architecture
        from metatomic_ase import MetatomicCalculator
        calc = MetatomicCalculator(str(path), **common)
        label = f"metatomic {path.name}"
    else:
        from upet.ase import UPETCalculator
        common["dtype"] = getattr(torch, dtype)
        if path.suffix == ".ckpt":  # a metatrain checkpoint, e.g. PET-MAD fine-tuned on your data
            calc = UPETCalculator(checkpoint_path=str(path), **common)
            label = f"PET {path.stem}"
        else:
            calc = UPETCalculator(model=model, version=str(version), **common)
            label = f"{model.upper()} {version}"
    return Model(calc, label=label, elements=_elements(calc))


def _elements(calc):
    """The elements in the model's capabilities, when it exposes them."""
    for obj in (calc, getattr(calc, "_calculator", None), getattr(calc, "calculator", None)):
        model = getattr(obj, "_model", None)
        if model is not None and hasattr(model, "capabilities"):
            try:
                return [chemical_symbols[z] for z in sorted(set(model.capabilities().atomic_types))]
            except Exception:
                return None
    return None


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
