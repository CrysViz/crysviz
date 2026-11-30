# NequIP and Allegro

[NequIP](https://github.com/mir-group/nequip) and
[Allegro](https://github.com/mir-group/allegro) (MIR group, Harvard): the
foundation models on [nequip.net](https://www.nequip.net/) (NequIP-OAM and
Allegro-OAM in sizes S to XL: OMat24, then sAlex + MPtrj), or models you
trained. The ASE calculator runs a *compiled* model, so there is one extra
step.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-nequip
~/.venvs/crysviz-nequip/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-nequip/bin/pip install -r examples/mlip_servers/nequip/requirements.txt
```

## Compile a model (downloads it)

```bash
~/.venvs/crysviz-nequip/bin/nequip-compile \
    nequip.net:mir-group/NequIP-OAM-L:0.1 nequip-oam-l.nequip.pt2 \
    --mode aotinductor --device cpu --target ase      # --device cuda for a GPU
```

`nequip-compile` fetches the model from nequip.net into `~/.nequip/model_cache`
(`$NEQUIP_CACHE_DIR`) and
writes `nequip-oam-l.nequip.pt2`. The file works only with the device and
PyTorch version it was compiled for, so compile it in this environment.
`aotinductor` needs a C++ compiler; `--mode torchscript` (`.nequip.pth`) is
deprecated from PyTorch 2.10. On a GPU the docs recommend
`--modifiers enable_OpenEquivariance` for NequIP models.

## Run

```bash
~/.venvs/crysviz-nequip/bin/python examples/mlip_servers/nequip/server.py nequip-oam-l.nequip.pt2
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model ID on nequip.net | what |
|---|---|
| `mir-group/NequIP-OAM-S`, `-M`, `-L`, `-XL` | message passing, OAM |
| `mir-group/Allegro-OAM-*` | strictly local: scales to large cells and many GPUs |

(IDs as in the nequip 0.19.2 documentation, `foundation_potentials.md`;
nequip.net lists the current ones and their versions.) Code: MIT. The
models' licence is stated on nequip.net; it was not checked here.

## Check it

```bash
~/.venvs/crysviz-nequip/bin/python examples/mlip_servers/nequip/server.py nequip-oam-l.nequip.pt2 &   # the model compiled above
~/.venvs/crysviz-nequip/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Checked (Nov 2026, nequip 0.19.2, torch 2.15, CPU) with a small model trained
here on nequip's toy EMT copper data and compiled as above (about 1.5 minutes
for `aotinductor`): forces and stress agree with finite differences
(`--structures cu`). The OAM foundation models themselves were not run
(nequip.net was unreachable from the test machine).

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
