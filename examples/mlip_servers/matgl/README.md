# MatGL: M3GNet, TensorNet, CHGNet, QET

[MatGL](https://github.com/materialyzeai/matgl), the Materials Graph Library
of the Materials Virtual Lab: M3GNet, TensorNet, CHGNet and QET potentials,
the current ones trained on MatPES (PBE and r2SCAN).

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-matgl
~/.venvs/crysviz-matgl/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-matgl/bin/pip install -r examples/mlip_servers/matgl/requirements.txt
```

MatGL 4 runs on PyTorch and torch-geometric; DGL is no longer needed.

## Run

```bash
~/.venvs/crysviz-matgl/bin/python examples/mlip_servers/matgl/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what |
|---|---|
| `TensorNet-PES-MatPES-PBE-2025.2` (default), `TensorNet-PES-MatPES-r2SCAN-2025.2` | TensorNet (also `-m` sizes) |
| `M3GNet-PES-MatPES-PBE-2025.2`, `M3GNet-PES-MatPES-r2SCAN-2025.2` | M3GNet |
| `CHGNet-PES-MatPES-PBE-1M-2026.9`, `CHGNet-PES-MatPES-r2SCAN-1M-2026.9` | CHGNet (MatGL's) |
| `QET-PES-MatPES-PBE-2025.2`, `QET-PES-MatPES-r2SCAN-2025.2` | QET |
| `owner/name` | another Hugging Face repository in MatGL's format |
| a directory | a model you trained and saved |

Models download from Hugging Face, [materialyze](https://huggingface.co/materialyze),
into `~/.cache/matgl` (MatGL's own cache, not the Hugging Face one) on first
use: 1-5 MB each (TensorNet PBE 3.3 MB, M3GNet 1.2 MB, CHGNet 1M 4.3 MB). If a
download fails, MatGL reports "Bad serialized model or bad model name"; the
cause is in the exception it chains (`python -c "import matgl; matgl.load_model('<name>')"`). The names are those
listed there in November 2026; `python -c "import matgl; print(matgl.get_available_pretrained_models())"`
lists the current ones. Older names such as `M3GNet-MP-2021.2.8-PES` are no
longer in that organisation. Code: BSD-3-Clause; the Hugging Face model cards
give no separate licence (check before redistributing).

`PESCalculator` reports stress in GPa by default; `server.py` asks for eV/Å³,
which ASE and CrysViz expect. Keep that if you change the calculator.

## Check it

```bash
~/.venvs/crysviz-matgl/bin/python examples/mlip_servers/matgl/server.py &   # downloads TensorNet (3 MB) on the first run
~/.venvs/crysviz-matgl/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
