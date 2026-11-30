# MatterSim

[MatterSim](https://github.com/microsoft/mattersim) v1 from Microsoft
Research: an M3GNet-architecture universal potential trained on structures
sampled over wide ranges of temperature and pressure.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-mattersim
~/.venvs/crysviz-mattersim/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-mattersim/bin/pip install -r examples/mlip_servers/mattersim/requirements.txt
```

Python 3.12 or newer; Linux or macOS. Not with mace-torch in one environment
(e3nn versions).

## Run

```bash
~/.venvs/crysviz-mattersim/bin/python examples/mlip_servers/mattersim/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `mattersim-v1.0.0-5m` (default) | 5M parameters | 91 MB |
| `mattersim-v1.0.0-1m` | 1M parameters, faster | 18 MB |
| a path | your fine-tuned checkpoint | yours |

Weights download from the
[microsoft/mattersim](https://github.com/microsoft/mattersim/tree/main/pretrained_models)
repository into `~/.local/mattersim/pretrained_models` on first use. Code and
weights: MIT. Runs in float32 here (`MatterSimCalculator` also takes
`dtype="float64"`; add it to `make()` if you need it).

## Check it

```bash
~/.venvs/crysviz-mattersim/bin/python examples/mlip_servers/mattersim/server.py &   # downloads the 5M model (91 MB) on the first run
~/.venvs/crysviz-mattersim/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
