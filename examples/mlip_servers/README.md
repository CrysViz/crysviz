# Example MLIP servers

One small server per family of universal interatomic potentials, each with
its own `requirements.txt`, to install in its own Python environment, and a
`server.py` to read, run and change. Each `server.py` is a `make()` that
returns the model's ASE calculator, served to CrysViz's **ASE** potential by
the CrysViz MLIP server, `crysviz-mlip-server`
([guide](../../agent_guides/MLIPServer.md)). The repository adds no model
weights for them: each gets its model the way its package does, downloading
it on the first run or from a file you give, and its README says from where,
how large and under which licence.

Start with [`template/`](template/) to serve your own model.

| example | models | install (`pip install -r ...`) | weights | licence (weights) |
|---|---|---|---|---|
| [`template`](template/) | Lennard-Jones written as an ASE calculator: copy it | the server only | none | AGPL (CrysViz) |
| [`pet`](pet/) | PET-MAD, PET-OMat, PET-OAM, PET-OMol, ... (uPET); fine-tuned `.ckpt`; any metatomic `.pt` | `upet` | Hugging Face lab-cosmo/upet, 14 MB to 2.9 GB | BSD-3-Clause |
| [`mace`](mace/) | MACE-MPA-0, MP-0, OMAT-0, MATPES, MH-1, OFF23; any `.model` (Egret-1, fine-tunes) | `mace-torch` | GitHub releases, 45-80 MB | MIT (MP-0, MPA-0); ASL (others) |
| [`grace`](grace/) | GRACE FS / 1L / 2L / 3L, OMAT and OAM | `tensorpotential` (TensorFlow) | Hugging Face AMS-ICAMS-RUB, 1-150 MB | Academic Software License |
| [`nep`](nep/) | NEP89 (the in-browser NEP), any `nep.txt` | `calorine` (compiles C++) | NEP89 is in this repository: no download | GPL-3.0 |
| [`chgnet`](chgnet/) | CHGNet 0.3.0, r2SCAN | `chgnet` | inside the wheel (13 MB) | BSD-3-Clause |
| [`matgl`](matgl/) | M3GNet, TensorNet, CHGNet, QET on MatPES (PBE, r2SCAN) | `matgl` | Hugging Face materialyze, a few MB | BSD-3-Clause (code; cards silent) |
| [`sevennet`](sevennet/) | SevenNet-0, l3i5, OMat, MF-ompa, Omni | `sevenn` | 0 and l3i5 in the wheel; others GitHub releases, 63-103 MB | MIT |
| [`orb`](orb/) | Orb v3 conservative / direct, OMat / MPA / OMol; v2 | `orb-models` | S3 (Orbital Materials), ~100 MB | Apache-2.0 |
| [`mattersim`](mattersim/) | MatterSim v1 1M, 5M | `mattersim` | GitHub (microsoft/mattersim), 18 / 91 MB | MIT |
| [`fairchem`](fairchem/) | UMA (s 1.1, 1.2, 1.2.1; m 1.1), eSEN and AllScAIP (OMol25, OC25, ODAC25) | `fairchem-core` | Hugging Face facebook/UMA, **gated**, 1.2-11 GB | FAIR Chemistry License v1 |
| [`deepmd`](deepmd/) | DPA-2.4, DPA-3.1/3.2/3.3, DPA-4 (OMat24); any DeePMD model | `deepmd-kit[torch]` | Hugging Face deepmodelingcommunity, 2-224 MB | CC-BY-4.0 (DPA-2, DPA-3), CC-BY-NC-4.0 (DPA-4) |
| [`nequip`](nequip/) | NequIP-OAM, Allegro-OAM (nequip.net); your models | `nequip`, `nequip-allegro` | nequip.net, via `nequip-compile` | code MIT; models: see nequip.net |
| [`alignn`](alignn/) | ALIGNN-FF: MPtrj, OMat24, MatPES, JARVIS | `alignn` | figshare | code MIT; models: see figshare |
| [`xtb`](xtb/) | GFN2-xTB, GFN1-xTB (semi-empirical, not ML) | `tblite` | none | LGPL-3.0 |

Checked in November 2026 on a CPU with Python 3.12, each example in a fresh
environment from its `requirements.txt`, with `check_server.py` (Si and NaCl,
forces and stress against finite differences): `nep`, `mace`, `chgnet`,
`matgl`, `sevennet`, `pet`, `mattersim`, `orb`, `deepmd` and `grace` pass
with their default model and at least one other; `xtb` passes except GFN2's
NaCl stress (0.03-0.06 GPa off, see its README); `nequip` passes with a small
model trained and compiled locally; the OAM models are not yet tested. `alignn`
and `fairchem` were installed and imported only; their released weights are
not yet tested (UMA and the eSEN checkpoints are gated).

Versions and sizes as of November 2026. ASL, CC-BY-NC and the FAIR Chemistry
License restrict use (non-commercial, or an acceptable-use policy): read them
before using a model for work that is not academic.

## Run one

```bash
python3.12 -m venv ~/.venvs/crysviz-mace                         # one environment per example, outside the repository
~/.venvs/crysviz-mace/bin/pip install -e '.[mlip-server]'        # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-mace/bin/pip install -r examples/mlip_servers/mace/requirements.txt   # the model's package
~/.venvs/crysviz-mace/bin/python examples/mlip_servers/mace/server.py &   # loads (or downloads) its model, then listens
~/.venvs/crysviz-mace/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` checks any running server the way CrysViz uses it: the
energy, forces and stress of Si and NaCl, and finite differences of the
energy against the forces and the stress. It ends with `all checks passed`.

In CrysViz, open the **Atomistic** window, pick the potential **ASE**, check
that the **server** field says `http://localhost:5001` and press **Connect**.
Several examples at once: start each on its own port (`--port 5002`) and
switch the server field.

`python server.py [MODEL][,key=value...] [--port N] [--host H]` is the same as

```bash
crysviz-mlip-server --model examples/mlip_servers/mace/server.py:make,model=MODEL,key=value
```

so every option of `make()` (`device=cuda`, `dtype=float64`, the model's own)
is a `,key=value`, and several `--model` specs on one server show a menu in
the page. Without the model package, `crysviz-mlip-server --model emt` serves
ASE's EMT, to test the connection first.

## Why one environment each

The packages pin different versions of what they share: `mace-torch` pins
`e3nn==0.4.4` while SevenNet, MatterSim, NequIP and FAIRChem need 0.5 or
newer; `fairchem-core` pins `torch~=2.13`; `orb-models` needs
`nvalchemi-toolkit-ops<0.4` and `upet` `>=0.4`; GRACE runs on TensorFlow.
Each `requirements.txt` names what it was checked against.

## `crysviz-mlip-server` alone, or an example?

`crysviz-mlip-server --model module:Class,key=value` already serves any ASE
calculator class that needs no setup (the guide lists SevenNet, uPET and
tblite that way), and `--model mace` is built in. The examples are for the
rest, and for building on: the install line, the weights and the licence in
one place, the model names, and a `make()` to change for your fine-tuned
model, a new option or a model nobody has packaged yet.

## Your own

```bash
cp -r examples/mlip_servers/template examples/mlip_servers/my-model
```

and follow [`template/README.md`](template/README.md); check it with
`check_server.py`. `python -m pytest tests/test_mlip_examples.py` checks every example
without its packages or weights.

## Not here (yet)

Universal potentials with an ASE calculator that have no example: EquiformerV2
and eSEN-30M-OAM (OMat24; need `fairchem-core<2`), HIENet (`hienet`),
Eqnorm (`eqnorm`), Nequix (`nequix`, JAX), MatRIS (`matris`), TACE (`tace`),
and for molecules AIMNet2 (`aimnet`) and ANI-2x (`torchani`).
[janus-core](https://github.com/stfc/janus-core) wraps many of the above
behind one `choose_calculator(arch=...)` and pins tested versions per extra.
