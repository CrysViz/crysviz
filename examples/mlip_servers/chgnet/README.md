# CHGNet

[CHGNet](https://github.com/CederGroupHub/chgnet), the crystal Hamiltonian
graph neural network of the Ceder group: a universal potential trained on
MPtrj that also predicts magnetic moments.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-chgnet
~/.venvs/crysviz-chgnet/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-chgnet/bin/pip install -r examples/mlip_servers/chgnet/requirements.txt
```

## Run

```bash
~/.venvs/crysviz-chgnet/bin/python examples/mlip_servers/chgnet/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `0.3.0` (default) | CHGNet 0.3.0, MPtrj (PBE/PBE+U) | inside the `chgnet` wheel |
| `0.2.0` | the earlier MPtrj model | inside the wheel |
| `r2scan` | 0.3.0 fine-tuned on MP r2SCAN | inside the wheel |
| a path | your fine-tuned `.pth.tar` | yours |

Nothing downloads at run time: the weights come with `pip install chgnet`
(13 MB wheel). Code and weights: BSD-3-Clause ("Modified BSD"). Runs in
float32; `dtype` does not apply.

MatGL (`../matgl/`) has its own, newer CHGNet trained on MatPES.

## Check it

```bash
~/.venvs/crysviz-chgnet/bin/python examples/mlip_servers/chgnet/server.py &   # the weights came with the package
~/.venvs/crysviz-chgnet/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
