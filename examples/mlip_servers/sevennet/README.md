# SevenNet

[SevenNet](https://github.com/MDIL-SNU/SevenNet) (scalable equivariance-enabled
neural network, MDIL, Seoul National University): SevenNet-0, l3i5, OMat,
the multi-fidelity MF-ompa and the multi-task Omni.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-sevennet
~/.venvs/crysviz-sevennet/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-sevennet/bin/pip install -r examples/mlip_servers/sevennet/requirements.txt
```

Not with MACE in one environment: SevenNet needs `e3nn>=0.5`, mace-torch pins 0.4.4.

## Run

```bash
~/.venvs/crysviz-sevennet/bin/python examples/mlip_servers/sevennet/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `7net-0` (default) | SevenNet-0, MPtrj | inside the `sevenn` wheel |
| `7net-l3i5` | higher-order SevenNet, MPtrj | inside the wheel |
| `7net-omat` | OMat24 | GitHub release, 63 MB |
| `7net-mf-ompa,modal=mpa` (or `modal=omat24`) | multi-fidelity | GitHub release, 103 MB |
| `7net-omni,modal=...` | multi-task: `mpa`, `omat24`, `matpes_pbe`, `matpes_r2scan`, `mp_r2scan`, `oc20`, `oc22`, `odac23`, `omol25_low`, `omol25_high`, `spice`, `qcml`, `pet_mad` | GitHub release, 103 MB |
| a path | your checkpoint | yours |

Downloads come from the [SevenNet releases](https://github.com/MDIL-SNU/SevenNet/releases)
and go into the package folder, or `~/.cache/sevennet` when that is not
writable. The multi-fidelity models default to `modal=mpa` here. Code and
weights: MIT (PyPI metadata of sevenn 0.13.0). Runs in float32. Option
`cueq=true` uses NVIDIA cuEquivariance on a GPU (`pip install sevenn[cueq12]`).

## Check it

```bash
~/.venvs/crysviz-sevennet/bin/python examples/mlip_servers/sevennet/server.py &   # SevenNet-0 came with the package
~/.venvs/crysviz-sevennet/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
