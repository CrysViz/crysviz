"""Semi-empirical tight binding (tblite): GFN2-xTB and relatives, elements H-Rn,
molecules and periodic cells. A quantum-mechanical baseline next to the ML
potentials; slower than them per atom."""
from crysviz_ase import Model, family


@family("xtb", help="Extended tight binding via tblite. Options accuracy (default 1), electronic_temperature (K, default 300)",
        requires="tblite", modules=("tblite",),
        variants={"GFN2-xTB": "", "GFN1-xTB": "", "IPEA1-xTB": ""}, default="GFN2-xTB")
def xtb(variant, ctx):
    ctx.unused("accuracy", "electronic_temperature")
    from tblite.ase import TBLite
    calc = TBLite(method=variant, verbosity=0,
                  accuracy=ctx.option("accuracy", 1.0, float),
                  electronic_temperature=ctx.option("electronic_temperature", 300.0, float))
    return Model(calc, label=variant, elements=None, dtype="float64")
