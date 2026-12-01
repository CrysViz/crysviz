# Orb

[Orb](https://github.com/orbital-materials/orb-models) force fields from
Orbital Materials: Orb v3 in conservative (energy-conserving) and direct
(faster) variants, with all neighbours (`inf`) or 20, trained on OMat24 or
MPtrj + sAlex (`mpa`), plus molecular models (OMol25) and the older v2.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-orb
~/.venvs/crysviz-orb/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-orb/bin/pip install -r examples/mlip_servers/orb/requirements.txt
```

Python 3.12 (orb-models pins `dm-tree==0.1.8`, which has no wheel for
3.13), not Windows. Not together with `upet` (they need different
`nvalchemi-toolkit-ops`).

## Run

```bash
~/.venvs/crysviz-orb/bin/python examples/mlip_servers/orb/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what |
|---|---|
| `orb-v3-conservative-inf-omat` (default) | OMat24, conservative, all neighbours: the most accurate |
| `orb-v3-conservative-20-omat` | 20 neighbours: faster |
| `orb-v3-direct-inf-omat`, `orb-v3-direct-20-omat` | direct forces: fastest, not energy-conserving (fine for relaxations, drifts in NVE) |
| `orb-v3-*-mpa` | MPtrj + sAlex: energies compatible with the Materials Project |
| `orb-v3-conservative-omol`, `orb-v3-direct-omol`, `orbmol-v2` | molecules (OMol25) |
| `orb-v2`, `orb-d3-v2` | older models |

Options: `precision=float32-high|float32-highest|float64` (defaults follow
`dtype`), `compile=true` (torch.compile: slow first evaluation, faster
after). Weights (~100 MB each, Nov 2026) download from Orbital Materials'
public S3 bucket into `~/.cache/cached_path` on first use. Code and models:
Apache-2.0.

## Check it

```bash
~/.venvs/crysviz-orb/bin/python examples/mlip_servers/orb/server.py &   # downloads about 100 MB on the first run
~/.venvs/crysviz-orb/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

For the direct models (`orb-v3-direct-*`) add `--no-fd`: their forces are not
the derivative of their energy, so the finite-difference check does not apply.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
