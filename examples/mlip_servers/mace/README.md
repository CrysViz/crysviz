# MACE

[MACE](https://github.com/ACEsuit/mace) foundation models for materials
(MACE-MP-0, MPA-0, OMAT-0, MATPES, MH-1), MACE-OFF23 for organic molecules,
and any MACE `.model` file: your own fit or fine-tune, or models from others
that use the MACE architecture (Egret-1 from
[rowansci/egret-public](https://github.com/rowansci/egret-public), MIT).

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-mace
~/.venvs/crysviz-mace/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-mace/bin/pip install -r examples/mlip_servers/mace/requirements.txt
```

`mace-torch` brings PyTorch (CPU or CUDA build, whichever pip picks for your
platform; install a specific torch first to choose). Keep MACE in its own
environment: it pins `e3nn==0.4.4`, which SevenNet, MatterSim, NequIP and
FAIRChem cannot share.

## Run

```bash
~/.venvs/crysviz-mace/bin/python examples/mlip_servers/mace/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `medium-mpa-0` (default) | MACE-MPA-0 medium (MPtrj + sAlex) | GitHub releases, downloaded once (~80 MB); MIT |
| `small`, `medium`, `large`, `medium-0b3` | MACE-MP-0 (MPtrj) | GitHub release ACEsuit/mace-mp, 44 MB (medium); MIT |
| `small-omat-0`, `medium-omat-0` | MACE-OMAT-0 (OMat24) | GitHub release, 79 MB (medium); **ASL** |
| `mace-matpes-pbe-0`, `mace-matpes-r2scan-0` | MACE-MATPES | GitHub release ACEsuit/mace-foundations; **ASL** |
| `mh-1` (option `head=`) | MACE-MH-1, multi-head | GitHub release; **ASL** |
| `off:small`, `off:medium`, `off:large` | MACE-OFF23, organic molecules | ACEsuit/mace-off on GitHub; **ASL** |
| a path, e.g. `~/fits/my.model` | your model file | yours |

Downloads land in `~/.cache/mace` (or `$XDG_CACHE_HOME/mace`) on first use and
are reused. **ASL** is the [Academic Software License](https://github.com/gabor1/ASL):
non-commercial use only; MP-0 and MPA-0 are MIT (licences as listed in
[ACEsuit/mace-foundations](https://github.com/ACEsuit/mace-foundations)).
The code, `mace-torch`, is MIT.

```bash
crysviz-mlip-server --model examples/mlip_servers/mace/server.py:make \
    --model examples/mlip_servers/mace/server.py:make,model=medium-omat-0                    # both; pick in the page
.../python examples/mlip_servers/mace/server.py medium-mpa-0,dispersion=true             # + D3 dispersion (pip install torch-dftd)
.../python examples/mlip_servers/mace/server.py medium-mpa-0,dtype=float64               # tighter relaxations, ~2x slower
```

## Check it

```bash
~/.venvs/crysviz-mace/bin/python examples/mlip_servers/mace/server.py &   # downloads MACE-MPA-0 (~80 MB) on the first run
~/.venvs/crysviz-mace/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.

## Build on it

`make()` in `server.py` is the only part that knows MACE. For a
fine-tuned model, pass its file (`server.py path/to/model.model`); to add
options (say `enable_cueq=true` for cuEquivariance on a GPU), add a keyword
argument to `make()` and pass it on to `MACECalculator`.
