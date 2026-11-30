"""Calculators that ship with ASE: no extra install, for tests and toy systems."""
from crysviz_ase import Model, family


@family("emt", help="ASE's effective medium theory: Al, Cu, Ag, Au, Ni, Pd, Pt (and H, C, N, O). Tests and toys.",
        requires="ase", modules=("ase",))
def emt(variant, ctx):
    ctx.unused()
    from ase.calculators.emt import EMT, parameters
    return Model(EMT(), label="EMT", elements=sorted(parameters), dtype="float64")


@family("lj", help="Lennard-Jones, one parameter set for all atoms: options sigma, epsilon (eV), rc (Å).",
        requires="ase", modules=("ase",))
def lennard_jones(variant, ctx):
    ctx.unused("sigma", "epsilon", "rc")
    from ase.calculators.lj import LennardJones
    sigma = ctx.option("sigma", 1.0, float)
    epsilon = ctx.option("epsilon", 1.0, float)
    rc = ctx.option("rc", 3.0 * sigma, float)
    return Model(LennardJones(sigma=sigma, epsilon=epsilon, rc=rc, smooth=True),
                 label=f"Lennard-Jones (σ {sigma} Å, ε {epsilon} eV)", dtype="float64")
