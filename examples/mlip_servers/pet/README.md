# PET-MAD and uPET

The [uPET](https://github.com/lab-cosmo/upet) models from the COSMO lab:
PET-MAD (the full PyTorch versions of the in-browser PET-MAD), PET-OMat,
PET-OAM, PET-OMATPES, PET-OMol, PET-SPICE and PET-MOLS, in sizes XS to XL;
fine-tuned PET checkpoints; and any model exported with
[metatrain](https://github.com/metatensor/metatrain) (`mtt export`), whatever
its architecture.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-pet
~/.venvs/crysviz-pet/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-pet/bin/pip install -r examples/mlip_servers/pet/requirements.txt
```

Python 3.11 or newer. PyTorch comes with it (through `metatomic-torch`).

## Run

```bash
~/.venvs/crysviz-pet/bin/python examples/mlip_servers/pet/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `pet-mad-s` (default), `pet-mad-xs`, `pet-mad-m` | PET-MAD 1.6: materials, surfaces, molecules (r2SCAN) | 113 MB, 21 MB, 454 MB |
| `pet-omat-xs` ... `pet-omat-xl` | PET-OMat (OMat24, PBE) | 18 MB to 2.9 GB |
| `pet-oam-l`, `pet-oam-xl` | PET-OAM: MP-compatible PBE, for materials discovery | 772 MB, 2.9 GB |
| `pet-omatpes-l` | PET-OMATPES (r2SCAN) | 772 MB |
| `pet-omol-s`/`-m`/`-l`, `pet-spice-s`/`-l`, `pet-mols-s` | molecules; organic molecular crystals | 14 MB to 1 GB |
| `NAME@1.5.0` or `NAME,version=1.5.0` | an older release of a model | |
| `path/to/model.ckpt` | a metatrain checkpoint (fine-tuned PET-MAD, ...) | yours |
| `path/to/model.pt` | an exported metatomic model | yours |

Named models download from Hugging Face,
[lab-cosmo/upet](https://huggingface.co/lab-cosmo/upet), into the Hugging Face
cache (`~/.cache/huggingface`) on first use. Sizes are of the current `.ckpt`
files there (Nov 2026). Code and weights: BSD-3-Clause.

Options: `version`, `non_conservative=true` (forces and stress from the
model's direct heads: faster, not energy-conserving), `variant` (an energy
variant of a multi-variant model).

## Check it

```bash
~/.venvs/crysviz-pet/bin/python examples/mlip_servers/pet/server.py &   # downloads PET-MAD S (113 MB) on the first run; pet-mad-xs is 21 MB
~/.venvs/crysviz-pet/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

With `non_conservative=true` add `--no-fd` to the check (direct forces and stress).

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.

## Build on it

Fine-tuning PET-MAD on your own data (metatrain) gives a `.ckpt`: serve it
with `server.py path.ckpt`. A model exported with `mtt export` (`.pt`) must be
exported with the same `metatomic-torch` version as this environment; export
it again here if it refuses to load, or serve the `.ckpt`.
