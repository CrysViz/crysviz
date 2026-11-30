"""+d3: Grimme's D3 dispersion added to any model.

Most universal potentials are trained on PBE(sol) energies, which miss van der
Waals attraction; layered and molecular crystals need it added:

    mace-mp:medium+d3          D3 with Becke-Johnson damping, PBE parameters
    orb+d3:zero                zero damping
    chgnet+d3,d3_xc=pbesol     another functional's parameters (an option of the spec)

Uses torch-dftd (the implementation MACE uses), or simple-dftd3's Python API.
"""
from crysviz_ase import Model, ModelError, modifier


@modifier("d3", help="D3 dispersion; +d3 (BJ damping) or +d3:zero; option d3_xc=<functional> (default pbe)",
          requires="torch-dftd", modules=("torch_dftd", "dftd3"), options=("d3_xc",))
def d3(model, argument, ctx):
    damping = (argument or "bj").lower()
    if damping not in ("bj", "zero", "zerom", "bjm"):
        raise ModelError(f"+d3:{argument}: damping is bj, zero, bjm or zerom")
    xc = ctx.option("d3_xc", "pbe")
    from ase.calculators.mixing import SumCalculator
    try:
        import torch
        from torch_dftd.torch_dftd3_calculator import TorchDFTD3Calculator
        dispersion = TorchDFTD3Calculator(device=ctx.device, damping=damping, xc=xc,
                                          dtype=torch.float64 if ctx.dtype == "float64" else torch.float32)
    except ImportError:
        from dftd3.ase import DFTD3
        dispersion = DFTD3(method=xc.upper(), damping={"bj": "d3bj", "zero": "d3zero",
                                                        "bjm": "d3mbj", "zerom": "d3mzero"}[damping])
    return Model(SumCalculator([model.calc, dispersion]), label=f"{model.label} + D3({damping.upper()}, {xc})",
                 elements=model.elements, dtype=model.dtype)
