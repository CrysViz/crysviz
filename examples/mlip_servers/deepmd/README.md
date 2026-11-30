# DeePMD-kit: DPA-2, DPA-3, DPA-4

[DeePMD-kit](https://github.com/deepmodeling/deepmd-kit) with its PyTorch
backend and the DPA pretrained models (DeepModeling community), or any
DeePMD model you trained or fine-tuned.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-deepmd
~/.venvs/crysviz-deepmd/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-deepmd/bin/pip install -r examples/mlip_servers/deepmd/requirements.txt
```

## Run

```bash
~/.venvs/crysviz-deepmd/bin/python examples/mlip_servers/deepmd/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `DPA-3.3-1M` (default) | DPA-3.3, 1M parameters, multi-task (branch `Omat24` unless `head=` says otherwise) | 42 MB, CC-BY-4.0 |
| `DPA-3.2-5M` | DPA-3.2, 5M parameters, multi-task (its default branch is OMat24) | 65 MB, CC-BY-4.0 |
| `DPA-3.1-3M` | DPA-3.1, multi-task (`Omat24` unless `head=`) | 47 MB, CC-BY-4.0 |
| `DPA-2.4-7M` | DPA-2.4, multi-task (`Omat24` unless `head=`) | 169 MB, CC-BY-4.0 |
| `DPA3-Omol-Large` | molecules (OMol25) | 224 MB, CC-BY-4.0 |
| `DPA4-{Nano,Mini,Neo,Air,Plus}-OMat24-v20260805` | DPA-4, OMat24 (the card recommends Mini or Neo) | 2-36 MB, **CC-BY-NC-4.0** |
| a path (`.pth`, `.pt2`, `.pb`) | your model | yours |

The names are deepmd-kit 3.2.0's built-in registry
(`deepmd/pretrained/registry.py`). They download from Hugging Face
(`deepmodelingcommunity/<model>`, with hf-mirror.com and ModelScope as
mirrors) into `~/.cache/deepmd/pretrained/models` on first use, checked
against a SHA-256; `dp pretrained download NAME` does the same ahead of time.
Licences are the Hugging Face model cards' (Nov 2026); DeePMD-kit itself is
LGPL-3.0-or-later.

DPA-3.3-1M, DPA-3.1-3M and DPA-2.4-7M are multi-task models that name no
default branch, so DeePMD-kit refuses them without `head=`; `server.py` picks
`Omat24` for them (the branch the DPA-3.3 card suggests starting with;
`MPTrj` or `MP_traj_v024_alldata_mixu` give MP-compatible energies,
`OMol25` molecules, `OC20M` catalysis). List a model's branches with
`dp --pt show ~/.cache/deepmd/pretrained/models/DPA-3.3-1M.pt model-branch`
and pick one with `server.py DPA-3.3-1M,head=<branch>`. DPA-3.2-5M has its own
default branch; DPA3-Omol-Large and the DPA-4 models are single-task.

DeePMD-kit uses a GPU when it finds one; `CUDA_VISIBLE_DEVICES= python ...`
keeps it on the CPU.

## Check it

```bash
~/.venvs/crysviz-deepmd/bin/python examples/mlip_servers/deepmd/server.py &   # downloads DPA-3.3-1M (42 MB) on the first run
~/.venvs/crysviz-deepmd/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
