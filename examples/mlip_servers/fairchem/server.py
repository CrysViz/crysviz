"""FAIRChem example server for CrysViz: Meta's UMA (universal models for
atoms) and the eSEN / AllScAIP models of fairchem-core 2.

    python examples/mlip_servers/fairchem/server.py                          # UMA small 1.2.1, task omat
    python examples/mlip_servers/fairchem/server.py uma-s-1p2p1,task=omol   # molecules
    python examples/mlip_servers/fairchem/server.py uma-m-1p1        # UMA medium (11 GB)
    python examples/mlip_servers/fairchem/server.py ~/fits/finetune.pt
    crysviz-mlip-server --model examples/mlip_servers/fairchem/server.py:make,device=cuda   # the same, options as key=value

UMA is gated on Hugging Face: request access to facebook/UMA, accept the
FAIR Chemistry License, then `hf auth login`. Weights land in
~/.cache/fairchem. README.md here.
"""
import sys
from pathlib import Path

from crysviz.mlip_server import Model

# fairchem/core/calculate/pretrained_models.json (fairchem-core 2.26.0).
MODELS = {
    "uma-s-1p2p1": "UMA small 1.2.1 (2.3 GB); tasks omat, omol, oc20, oc25, odac, omc",
    "uma-s-1p1": "UMA small 1.1 (1.2 GB)",
    "uma-m-1p1": "UMA medium 1.1 (11 GB)",
    "uma-s-1p2p1-ft-r2scan": "UMA small 1.2.1 fine-tuned to r2SCAN",
    "esen-sm-conserving-all-omol": "eSEN small, OMol25 molecules (51 MB); task omol",
    "esen-sm-conserving-all-oc25": "eSEN small, OC25 catalysis; task oc25",
}


def make(model="uma-s-1p2p1", device="cpu", dtype="float32", task="omat"):
    """FAIRChemCalculator for a pretrained name or a checkpoint file.

    task: omat (inorganic materials, PBE(+U) like OMat24), omol (molecules;
        charge and spin from atoms.info), oc20 / oc25 (catalysis), odac
        (MOFs), omc (molecular crystals). UMA needs one; eSEN models have theirs.
    """
    from fairchem.core import FAIRChemCalculator, pretrained_mlip

    # fairchem takes cuda or cpu.
    predictor = pretrained_mlip.get_predict_unit(str(Path(model).expanduser()) if Path(model).expanduser().is_file()
                                                 else model, device="cuda" if device == "cuda" else "cpu")
    calc = FAIRChemCalculator(predictor, task_name=task)
    return Model(calc, label=f"{Path(model).name} ({task})")


if __name__ == "__main__":
    # python server.py [MODEL][,key=value...] [--port N]: this make() through crysviz-mlip-server.
    from crysviz.mlip_server.__main__ import main

    args = sys.argv[1:]
    spec = f"{__file__}:make"
    if args and not args[0].startswith("-"):
        spec += f",model={args.pop(0)}"
    sys.exit(main(["--model", spec, *args]))
