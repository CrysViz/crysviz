# xTB (GFN2-xTB)

Extended tight binding through [tblite](https://github.com/tblite/tblite):
GFN2-xTB, GFN1-xTB and IPEA1-xTB, semi-empirical quantum chemistry for
molecules and periodic cells, elements H to Rn. Not machine-learned: a
baseline to compare the ML potentials against, slower per atom than them.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-xtb
~/.venvs/crysviz-xtb/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-xtb/bin/pip install -r examples/mlip_servers/xtb/requirements.txt
```

`tblite` has wheels for Linux x86_64 and macOS; on other platforms use
conda-forge (`conda install -c conda-forge tblite-python`). No PyTorch.

## Run

```bash
~/.venvs/crysviz-xtb/bin/python examples/mlip_servers/xtb/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what |
|---|---|
| `GFN2-xTB` (default) | geometries, frequencies, non-covalent interactions |
| `GFN1-xTB` | the earlier parametrisation |
| `IPEA1-xTB` | ionisation potentials and electron affinities |

Options: `accuracy` (default 1; smaller is tighter), `electronic_temperature`
(K, default 300; raise it for metals). The total charge and spin come from
the structure's initial charges and magnetic moments. No weights: the
parameters are part of tblite (LGPL-3.0-or-later).

## Check it

```bash
~/.venvs/crysviz-xtb/bin/python examples/mlip_servers/xtb/server.py &   # no weights
~/.venvs/crysviz-xtb/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

With GFN2-xTB (tblite 0.8.0) one check fails by a hair: NaCl's stress is
0.10 GPa where the finite difference gives 0.13-0.16 GPa, whatever the
`accuracy`; Si passes, and GFN1-xTB passes on both. The difference is
tblite's (its GFN2 stress of ionic cells), small next to the stresses a
relaxation removes.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
