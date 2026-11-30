# ALIGNN-FF

[ALIGNN](https://github.com/atomgptlab/alignn) force fields from NIST
(JARVIS): atomistic line graph neural networks trained on MPtrj, OMat24,
MatPES or JARVIS-DFT.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-alignn
~/.venvs/crysviz-alignn/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-alignn/bin/pip install -r examples/mlip_servers/alignn/requirements.txt
```

## Run

```bash
~/.venvs/crysviz-alignn/bin/python examples/mlip_servers/alignn/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what |
|---|---|
| `alignn_ff_mptrj` (default) | MPtrj (alignn's own default) |
| `alignn_ff_omat24_1m` | OMat24, 1M structures |
| `alignn_ff_matpes_pbe`, `alignn_ff_matpes_r2scan` | MatPES |
| `v12.2.2024_dft_3d_307k`, ... | JARVIS-DFT; `alignn/registry/alignn_ff.yml` lists all |
| a folder | your model: `best_model.pt` and `config.json` |

Models download from figshare (`ndownloader.figshare.com`) on first use and
are unzipped into `~/.cache/atomgptlab/alignn_ff` (`$ATOMGPTLAB_CACHE`). Code: MIT per PyPI (NIST). The licence of the figshare
models and their sizes were not checked here.

Not checked with real weights (figshare was unreachable from the test
machine): the sign convention of ALIGNN-FF's stress. `AlignnAtomwiseCalculator`
reports (1/V) Σ r ⊗ ∂E/∂r over the graph's edges, in eV/Å³, which is ASE's
sign if the model's `stress_multiplier` is 1; `check_server.py` settles it.

The `alignn_ff_*` models are ALIGNN 2.0 (`alignn/registry/alignn_ff.yml`,
section `alignn2`), meant for the pure-PyTorch model class
(`alignn_atomwise_pure`). Older folders whose `config.json` names
`alignn_atomwise` (the figshare models before 2026.10, and models you trained
with an older alignn) still need DGL: without it, loading fails with
`TypeError: 'NoneType' object is not callable` (`AvgPooling` is DGL's).

## Check it

```bash
~/.venvs/crysviz-alignn/bin/python examples/mlip_servers/alignn/server.py &   # downloads alignn_ff_mptrj from figshare on the first run
~/.venvs/crysviz-alignn/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
