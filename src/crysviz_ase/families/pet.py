"""PET models: the uPET family (PET-MAD, PET-OMat, ...), fine-tuned metatrain
checkpoints, and any exported metatomic model."""
import re
from pathlib import Path

from crysviz_ase import Model, ModelError, family, symbols

UPET_MODELS = {
    "pet-mad-xs": "PET-MAD XS, 85 elements (MAD)", "pet-mad-s": "PET-MAD S",
    "pet-omad-xs": "PET-OMAD XS", "pet-omad-s": "PET-OMAD S", "pet-omad-l": "PET-OMAD L",
    "pet-omat-xs": "PET-OMat XS (OMat24)", "pet-omat-s": "PET-OMat S", "pet-omat-m": "PET-OMat M",
    "pet-omat-l": "PET-OMat L", "pet-omat-xl": "PET-OMat XL",
    "pet-oam-l": "PET-OAM L (OMat24 + sAlex + MPtrj)", "pet-oam-xl": "PET-OAM XL",
    "pet-omatpes-l": "PET-OMATPES L", "pet-spice-s": "PET-SPICE S (molecules)", "pet-spice-l": "PET-SPICE L",
}
_UPET_NAME = re.compile(r"^pet-[a-z0-9]+-(?:xs|s|m|l|xl)$")


def _metatomic_model(calc):
    """The metatomic AtomisticModel inside an ASE calculator, if there is one."""
    for obj in (calc, getattr(calc, "_calculator", None), getattr(calc, "calculator", None),
                getattr(calc, "_mta_calculator", None)):
        model = getattr(obj, "_model", None)
        if model is not None and hasattr(model, "capabilities"):
            return model
    return None


def _describe(calc):
    """(elements, dtype) from the model's capabilities, when it exposes them."""
    model = _metatomic_model(calc)
    if model is None:
        return None, None
    try:
        caps = model.capabilities()
        return symbols(list(caps.atomic_types)), str(caps.dtype)
    except Exception:
        return None, None


@family("upet", help="uPET models by name (pet-mad-s, pet-omat-l, ...; '@version' picks a release) "
                     "or a metatrain checkpoint: upet:<file.ckpt>, e.g. a fine-tuned PET-MAD",
        requires="upet", modules=("upet",), variants=UPET_MODELS, default="pet-mad-s", any_variant=True,
        claims=lambda whole: bool(_UPET_NAME.match(whole)))
def upet(variant, ctx):
    ctx.unused("non_conservative")
    import torch
    from upet.ase import UPETCalculator
    common = dict(device=ctx.device, dtype=getattr(torch, ctx.dtype),
                  non_conservative=ctx.option("non_conservative", False, bool))
    if variant.endswith(".ckpt") or "/" in variant:
        path = Path(variant).expanduser()
        if not path.is_file():
            raise ModelError(f"no checkpoint at {path}")
        calc = UPETCalculator(checkpoint_path=str(path), **common)
        label = f"PET {path.stem} (checkpoint)"
    else:
        if variant not in UPET_MODELS and not _UPET_NAME.match(variant):
            raise ModelError(f"{variant!r} is neither a uPET model name (pet-<data>-<size>) nor a .ckpt file")
        version = ctx.version or "latest"
        calc = UPETCalculator(model=variant, version=version, **common)
        label = f"{variant.upper()} {version}"
    elements, _ = _describe(calc)
    return Model(calc, label=label, elements=elements)


@family("metatomic", help="Any exported metatomic model (.pt, from mtt export) or metatrain checkpoint (.ckpt): "
                          "metatomic:<file>; options variant=<output variant>, non_conservative=true",
        requires="metatomic-torch", modules=("metatomic",), any_variant=True)
def metatomic(variant, ctx):
    ctx.unused("variant", "non_conservative")
    from metatomic.torch.ase_calculator import MetatomicCalculator
    if not variant:
        raise ModelError("metatomic: needs a model file, metatomic:<model.pt or model.ckpt>")
    path = Path(variant).expanduser()
    if not path.is_file():
        raise ModelError(f"no model file at {path}")
    model = str(path)
    if path.suffix == ".ckpt":
        try:
            from metatrain.utils.io import load_model
        except ImportError as error:
            raise ModelError("a .ckpt needs metatrain (pip install metatrain), or export it: mtt export model.ckpt") from error
        model = load_model(str(path)).export()
    output_variant = ctx.option("variant")
    try:
        calc = MetatomicCalculator(model, device=ctx.device,
                                   variants={"energy": output_variant} if output_variant else None,
                                   non_conservative=ctx.option("non_conservative", False, bool))
    except (AttributeError, RuntimeError) as error:
        if path.suffix == ".ckpt":
            raise
        # TorchScript models do not load across metatomic-torch versions.
        raise ModelError(f"{path.name} does not load here ({type(error).__name__}: {error}); it was probably "
                         "exported with another metatomic-torch version: export it again in this environment "
                         "(mtt export model.ckpt), or load the checkpoint itself (upet:<file.ckpt>)") from error
    elements, dtype = _describe(calc)
    return Model(calc, label=f"metatomic {path.name}", elements=elements, dtype=dtype)
