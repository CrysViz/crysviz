"""MACE (mace-torch): MACE-MPA-0, the foundation models and model files."""
from pathlib import Path

from crysviz_ase import Model, ModelError, family, symbols

# mace.calculators.foundations_models.mace_mp_names (mace-torch 0.3.17), so
# --list works without mace installed; newer names are accepted too.
MP_MODELS = {
    "small": "MACE-MP-0 small (MPtrj)", "medium": "MACE-MP-0 medium", "large": "MACE-MP-0 large",
    "medium-0b3": "MACE-MP-0b3 medium", "medium-mpa-0": "MACE-MPA-0 medium (MPtrj + Alexandria)",
    "small-omat-0": "MACE-OMAT-0 small", "medium-omat-0": "MACE-OMAT-0 medium (OMat24)",
    "mace-matpes-pbe-0": "MACE-MATPES PBE", "mace-matpes-r2scan-0": "MACE-MATPES r2SCAN",
    "mh-0": "MACE-MH-0", "mh-1": "MACE-MH-1",
}


def _elements(calc):
    table = getattr(calc, "z_table", None)
    return symbols(getattr(table, "zs", None))


@family("mace", aliases=("mace-mpa-0",),
        help="MACE-MPA-0 medium (downloaded once, as mace-mp:medium-mpa-0), or any MACE model file: mace:<file.model>",
        requires="mace-torch", modules=("mace",), any_variant=True)
def mace_file(variant, ctx):
    ctx.unused()
    from mace.calculators import MACECalculator
    from mace.calculators import mace_mp as load
    if not variant:
        # It used to be read from backend/external/MACE, a path an installed
        # package does not have; mace-torch fetches the same file once.
        calc = load(model="medium-mpa-0", device=ctx.device, default_dtype=ctx.dtype)
        return Model(calc, label="MACE-MPA-0 (medium)", elements=_elements(calc))
    path = Path(variant).expanduser()
    if not path.is_file():
        raise ModelError(f"no MACE model file at {path}")
    calc = MACECalculator(model_paths=str(path), device=ctx.device, default_dtype=ctx.dtype)
    return Model(calc, label=f"MACE {path.name}", elements=_elements(calc))


@family("mace-mp", help="MACE foundation models for materials (downloaded on first use); also a URL or file",
        requires="mace-torch", modules=("mace",), variants=MP_MODELS, default="medium-mpa-0", any_variant=True)
def mace_mp(variant, ctx):
    ctx.unused()
    from mace.calculators import mace_mp as load
    calc = load(model=variant, device=ctx.device, default_dtype=ctx.dtype)
    return Model(calc, label=MP_MODELS.get(variant, f"MACE {variant}"), elements=_elements(calc))


@family("mace-off", help="MACE-OFF23 organic force fields (H, C, N, O, F, P, S, Cl, Br, I)",
        requires="mace-torch", modules=("mace",),
        variants={"small": "", "medium": "", "large": ""}, default="medium")
def mace_off(variant, ctx):
    ctx.unused()
    from mace.calculators import mace_off as load
    calc = load(model=variant, device=ctx.device, default_dtype=ctx.dtype)
    return Model(calc, label=f"MACE-OFF23 {variant}", elements=_elements(calc))


@family("mace-omol", help="MACE-OMOL (OMol25 molecules)", requires="mace-torch", modules=("mace",),
        variants={"extra_large": ""}, default="extra_large", any_variant=True)
def mace_omol(variant, ctx):
    ctx.unused()
    try:
        from mace.calculators import mace_omol as load
    except ImportError as error:
        raise ModelError("this mace-torch has no MACE-OMOL; pip install -U mace-torch") from error
    calc = load(model=variant, device=ctx.device, default_dtype=ctx.dtype)
    return Model(calc, label=f"MACE-OMOL {variant}", elements=_elements(calc))
