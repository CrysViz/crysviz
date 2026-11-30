"""Other universal and trained potentials with an ASE calculator: Orb, SevenNet,
MatterSim, CHGNet, FAIRChem (UMA, eSEN), NequIP / Allegro and GRACE.

Their packages pin different versions of shared libraries (e3nn, torch), so
they rarely all install into one environment; run one server per environment
on different ports when needed (backend/README.md).
"""
from pathlib import Path

from crysviz_ase import Model, ModelError, family, symbols

ORB_MODELS = {
    "orb-v3-conservative-inf-omat": "conservative forces, all neighbours, OMat24 (most accurate)",
    "orb-v3-conservative-20-omat": "conservative, 20 neighbours (faster)",
    "orb-v3-direct-inf-omat": "direct forces (fastest; not energy-conserving)",
    "orb-v3-direct-20-omat": "direct, 20 neighbours",
    "orb-v3-conservative-inf-mpa": "conservative, MPtrj + Alexandria",
    "orb-v3-conservative-20-mpa": "", "orb-v3-direct-inf-mpa": "", "orb-v3-direct-20-mpa": "",
    "orb-v3-conservative-omol": "molecules (OMol25)", "orb-v3-direct-omol": "",
    "orb-v2": "older, direct forces", "orb-d3-v2": "orb-v2 with D3",
}


@family("orb", help="Orb force fields (Orbital Materials; downloaded on first use). "
                    "Option precision=float32-high|float32-highest|float64, compile=true",
        requires="orb-models", modules=("orb_models",), variants=ORB_MODELS,
        default="orb-v3-conservative-inf-omat", any_variant=True)
def orb(variant, ctx):
    ctx.unused("precision", "compile")
    from orb_models.forcefield import pretrained
    loader = pretrained.ORB_PRETRAINED_MODELS.get(variant)
    if loader is None:
        raise ModelError(f"orb has no model {variant!r}; it has {', '.join(pretrained.ORB_PRETRAINED_MODELS)}")
    precision = ctx.option("precision", "float64" if ctx.dtype == "float64" else "float32-high")
    loaded = loader(device=ctx.device, precision=precision, compile=ctx.option("compile", False, bool))
    try:  # orb-models >= 0.6: (model, atoms adapter), calculator in forcefield.inference
        from orb_models.forcefield.inference.calculator import ORBCalculator
    except ImportError:
        from orb_models.forcefield.calculator import ORBCalculator
    if isinstance(loaded, tuple):
        calc = ORBCalculator(loaded[0], loaded[1], device=ctx.device)
    else:
        calc = ORBCalculator(loaded, device=ctx.device)
    dtype = "float64" if precision == "float64" else "float32"
    return Model(calc, label=variant, dtype=dtype)


SEVENNET_MODELS = {
    "7net-0": "SevenNet-0 (MPtrj)", "7net-l3i5": "SevenNet-l3i5", "7net-omat": "SevenNet-OMat",
    "7net-mf-ompa": "multi-fidelity; option modal=mpa (PBE/PBE+U, default) or omat24",
    "7net-omni": "SevenNet-Omni; option modal",
}


@family("sevennet", help="SevenNet models (weights ship with the package or download on first use); "
                         "also a checkpoint file. Option modal=<fidelity> for multi-fidelity models",
        requires="sevenn", modules=("sevenn",), variants=SEVENNET_MODELS, default="7net-0", any_variant=True)
def sevennet(variant, ctx):
    ctx.unused("modal")
    from sevenn.calculator import SevenNetCalculator
    modal = ctx.option("modal")
    if modal is None and variant == "7net-mf-ompa":
        modal = "mpa"
    calc = SevenNetCalculator(model=variant, device=ctx.device, modal=modal)
    name = variant if variant in SEVENNET_MODELS else Path(variant).name
    label = f"SevenNet {name}" + (f" ({modal})" if modal else "")
    return Model(calc, label=label, elements=_sevennet_elements(calc), dtype="float32")


def _sevennet_elements(calc):
    species = getattr(calc, "type_map", None)
    if isinstance(species, dict):
        return symbols(species.keys())
    return None


@family("mattersim", help="MatterSim v1 (Microsoft): 1m or 5m parameters", requires="mattersim",
        modules=("mattersim",), variants={"1m": "MatterSim-v1.0.0-1M", "5m": "MatterSim-v1.0.0-5M"},
        default="5m", any_variant=True)
def mattersim(variant, ctx):
    ctx.unused()
    from mattersim.forcefield import MatterSimCalculator
    load_path = {"1m": "MatterSim-v1.0.0-1M.pth", "5m": "MatterSim-v1.0.0-5M.pth"}.get(variant.lower(), variant)
    calc = MatterSimCalculator.from_checkpoint(load_path=load_path, device=ctx.device)
    return Model(calc, label=f"MatterSim {variant.upper() if variant.lower() in ('1m', '5m') else Path(variant).name}",
                 dtype="float32")


@family("chgnet", help="CHGNet (MPtrj; weights ship with the package)", requires="chgnet",
        modules=("chgnet",), variants={"0.3.0": "", "0.2.0": "", "r2scan": "fine-tuned on r2SCAN"},
        default="0.3.0", any_variant=True)
def chgnet(variant, ctx):
    ctx.unused()
    from chgnet.model import CHGNet
    from chgnet.model.dynamics import CHGNetCalculator
    model = CHGNet.load(model_name=variant, use_device=ctx.device, verbose=False)
    calc = CHGNetCalculator(model=model, use_device=ctx.device)
    return Model(calc, label=f"CHGNet {variant}", dtype="float32")


@family("fairchem", aliases=("uma",),
        help="FAIRChem models: UMA (needs Hugging Face access to facebook/UMA and huggingface-cli login), "
             "eSEN. Option task=omat (default; inorganic materials), omol, oc20, odac, omc",
        requires="fairchem-core", modules=("fairchem",),
        variants={"uma-s-1p1": "UMA small 1.1", "uma-m-1p1": "UMA medium 1.1"}, default="uma-s-1p1",
        any_variant=True)
def fairchem(variant, ctx):
    ctx.unused("task")
    from fairchem.core import FAIRChemCalculator, pretrained_mlip
    task = ctx.option("task", "omat")
    predictor = pretrained_mlip.get_predict_unit(variant, device=ctx.device)
    calc = FAIRChemCalculator(predictor, task_name=task)
    return Model(calc, label=f"{variant.upper()} ({task})")


@family("nequip", aliases=("allegro",),
        help="A NequIP or Allegro model you trained: nequip:<compiled .nequip.pt2/.pth, or a deployed .pth>",
        requires="nequip", modules=("nequip",), any_variant=True)
def nequip(variant, ctx):
    ctx.unused()
    if not variant:
        raise ModelError("nequip: needs a model file, nequip:<model>")
    path = Path(variant).expanduser()
    if not path.is_file():
        raise ModelError(f"no model file at {path}")
    try:  # nequip >= 0.7: compiled models
        from nequip.integrations.ase import NequIPCalculator
        calc = NequIPCalculator.from_compiled_model(str(path), device=ctx.device)
    except ImportError:  # older nequip: deployed TorchScript models
        from nequip.ase import NequIPCalculator
        calc = NequIPCalculator.from_deployed_model(str(path), device=ctx.device)
    return Model(calc, label=f"NequIP {path.name}")


@family("grace", help="GRACE foundation models (tensorpotential, TensorFlow)", requires="tensorpotential",
        modules=("tensorpotential",),
        variants={"GRACE-2L-OMAT": "", "GRACE-2L-OAM": "", "GRACE-1L-OAM": "", "GRACE-FS-OAM": "fastest"},
        default="GRACE-2L-OAM", any_variant=True)
def grace(variant, ctx):
    ctx.unused()
    from tensorpotential.calculator import grace_fm
    return Model(grace_fm(variant), label=variant)
