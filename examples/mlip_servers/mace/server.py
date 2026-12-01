"""MACE example server for CrysViz: the MACE foundation models, or any MACE
model file (a fine-tune, Egret-1, MACE-OFF24, ...).

    python examples/mlip_servers/mace/server.py                         # MACE-MPA-0 medium (downloads once)
    python examples/mlip_servers/mace/server.py medium-omat-0   # a foundation model (downloads once)
    python examples/mlip_servers/mace/server.py off:medium      # MACE-OFF23, organic molecules
    python examples/mlip_servers/mace/server.py ~/fits/my.model # your own model file
    crysviz-mlip-server --model examples/mlip_servers/mace/server.py:make,device=cuda   # the same, options as key=value

Foundation models download from GitHub releases (ACEsuit) into ~/.cache/mace
on first use. MP-0 and MPA-0 are MIT; OMAT-0, MATPES, MH, OFF and OMOL are
under the Academic Software License (no commercial use). README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model, ModelError

# mace.calculators.foundations_models.mace_mp_urls (mace-torch 0.3.17), so
# the names are known without mace-torch; mace_mp() takes newer names too.
MODELS = {
    "medium-mpa-0": "MACE-MPA-0 medium, MPtrj + sAlex, PBE(+U); MIT",
    "small": "MACE-MP-0 small, MPtrj; MIT", "medium": "MACE-MP-0 medium; MIT", "large": "MACE-MP-0 large; MIT",
    "medium-0b3": "MACE-MP-0b3 medium; MIT",
    "small-omat-0": "MACE-OMAT-0 small, OMat24, PBE; ASL", "medium-omat-0": "MACE-OMAT-0 medium; ASL",
    "mace-matpes-pbe-0": "MACE-MATPES PBE; ASL", "mace-matpes-r2scan-0": "MACE-MATPES r2SCAN; ASL",
    "mh-1": "MACE-MH-1, multi-head (materials, molecules, surfaces); ASL",
    "off:small": "MACE-OFF23 small, organic molecules (SPICE, wB97M-D3); ASL",
    "off:medium": "MACE-OFF23 medium; ASL", "off:large": "MACE-OFF23 large; ASL",
}


def make(model="medium-mpa-0", device="cpu", dtype="float32", head="", dispersion=False):
    """MACECalculator for a foundation model name, off:<size>, or a .model file.

    head: the output head of a multi-head model (MACE-MH: omat_pbe, ...);
    empty for the model's default.
    dispersion: add Grimme's D3(BJ) (pip install torch-dftd), as mace_mp does;
    the MP-family names only.
    """
    from mace.calculators import MACECalculator, mace_mp, mace_off

    extra = {"head": head} if head else {}
    path = Path(model).expanduser()
    if dispersion and (path.is_file() or model.startswith("off:")):
        raise ModelError("dispersion=true is for the MACE-MP family names; for a file, add D3 as in the MLIP guide")
    if path.is_file():
        calc = MACECalculator(model_paths=str(path), device=device, default_dtype=dtype, **extra)
    elif model.startswith("off:"):
        calc = mace_off(model=model[4:], device=device, default_dtype=dtype, **extra)
    else:
        calc = mace_mp(model=model, device=device, default_dtype=dtype, dispersion=bool(dispersion), **extra)
    label = MODELS.get(model, path.name).split(",")[0].split(";")[0] + (" + D3" if dispersion else "")
    # The server reads the elements the model covers from its z_table (not
    # through the D3 sum, so the dtype is said here too).
    return Model(calc, label=label, dtype=dtype)


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
