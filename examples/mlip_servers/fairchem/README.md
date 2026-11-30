# FAIRChem: UMA and eSEN

[fairchem](https://github.com/facebookresearch/fairchem) from Meta FAIR
Chemistry: UMA, one model for materials, molecules, catalysts, MOFs and
molecular crystals (pick the domain with `task`), and the eSEN and AllScAIP
models trained on OMol25, OC25 and ODAC25.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-fairchem
~/.venvs/crysviz-fairchem/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-fairchem/bin/pip install -r examples/mlip_servers/fairchem/requirements.txt
```

fairchem-core 2.26 pins `torch~=2.13.0`: keep it in its own environment.

**UMA is gated.** Request access at
[huggingface.co/facebook/UMA](https://huggingface.co/facebook/UMA) (a form
asking for your legal name and organisation; the FAIR Chemistry License v1),
then log in once in this environment:

```bash
~/.venvs/crysviz-fairchem/bin/hf auth login
```

## Run

```bash
~/.venvs/crysviz-fairchem/bin/python examples/mlip_servers/fairchem/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `uma-s-1p2p1` (default) | UMA small 1.2.1 | 2.3 GB |
| `uma-s-1p1`, `uma-s-1p2` | UMA small 1.1, 1.2 | 1.2 GB, 2.3 GB |
| `uma-m-1p1` | UMA medium 1.1 | 11 GB |
| `uma-s-1p2p1-ft-r2scan`, `uma-s-1p2p1-ft-d4rev` | fine-tuned UMA small | 2.3 GB |
| `esen-sm-conserving-all-omol`, `esen-md-direct-all-omol`, `allscaip-md-conserving-all-omol` | molecules (OMol25; gated, facebook/OMol25) | 51 MB to 700 MB |
| `esen-sm-conserving-all-oc25`, `esen-sm-filtered-odac25` | catalysis, MOFs (gated too: facebook/OC25, facebook/ODAC25) | |
| a path | a checkpoint you fine-tuned | yours |

Option `task`: `omat` (default: inorganic materials, PBE(+U) like OMat24),
`omol` (molecules), `oc20`, `oc25`, `odac`, `omc`. Two specs, `--model examples/mlip_servers/fairchem/server.py:make,task=omat` and
the same with `task=omol`, offer both in the page's menu.

Weights land in `~/.cache/fairchem`. Code: MIT. UMA weights: FAIR Chemistry
License v1, which allows commercial use under an acceptable-use policy (read
it before use). The OMAT24 EquiformerV2 and eSEN-30M-OAM models are not in
fairchem-core 2: they need `fairchem-core<2` (`OCPCalculator`), in yet another
environment; not drafted here.

## Check it

```bash
~/.venvs/crysviz-fairchem/bin/python examples/mlip_servers/fairchem/server.py &   # downloads UMA small (2.3 GB) on the first run, after hf auth login
~/.venvs/crysviz-fairchem/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
