# GRACE

[GRACE](https://github.com/ICAMS/grace-tensorpotential) (graph atomic cluster
expansion, ICAMS Bochum) foundation models through `tensorpotential`, on
TensorFlow: single-layer (FS, 1L) and message-passing (2L, 3L) models fitted
to OMat24 and fine-tuned on sAlex + MPtrj (OAM), and models you fit with
`gracemaker`.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-grace
~/.venvs/crysviz-grace/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-grace/bin/pip install -r examples/mlip_servers/grace/requirements.txt
```

On Linux this installs `tensorflow[and-cuda]` (several GB of CUDA libraries)
whether or not you have a GPU. TensorFlow and the PyTorch-based models do
not mix well in one environment: keep GRACE in its own.

Without a GPU, a CPU-only install is 2.3 GB instead (checked, Nov 2026):

```bash
~/.venvs/crysviz-grace/bin/pip install -e '.[mlip-server]' "tensorflow<=2.20" "tf_keras<2.21" \
    scipy matscipy sympy "pandas<3" pyyaml tqdm requests questionary rich scikit-learn
~/.venvs/crysviz-grace/bin/pip install --no-deps "tensorpotential~=0.6.2"
```

Plain `tensorflow` brings no CUDA libraries on Linux (its `[and-cuda]` extra
does). Not `tensorflow-cpu`: `tf_keras` requires the `tensorflow`
distribution and would install a second TensorFlow over it; and `tf_keras`
has to match TensorFlow's minor version.

## Run

```bash
~/.venvs/crysviz-grace/bin/python examples/mlip_servers/grace/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights (model + checkpoint archives) |
|---|---|---|
| `GRACE-2L-OAM` (default) | 2 layers, OAM | 97 MB |
| `GRACE-1L-OAM`, `GRACE-FS-OAM` | 1 layer; Finnis-Sinclair-like (fastest) | 27 MB; 0.8 MB |
| `GRACE-2L-OMAT` | OMat24 only | 97 MB |
| `GRACE-2L-OAM-L`, `-M`; `GRACE-1L-OAM-L`, `-M` | short names of `GRACE-*-OMAT-{large,medium}-ft-AM` (fp32) | 86-142 MB (2L-OAM-L: 119 MB) |
| `GRACE-...-fp64` | the float64 build of a 2025 model | |
| `GRACE-3L-OMAT-large`, `-ft-AM` | 3 layers (fp32) | |
| a directory | a saved model you fitted | yours |

`grace_models list` (installed with tensorpotential) prints every name.
Models download from Hugging Face,
[AMS-ICAMS-RUB/grace-foundation-models](https://huggingface.co/AMS-ICAMS-RUB/grace-foundation-models),
into `~/.cache/grace` (or `$GRACE_CACHE`). Code and models are under the
[Academic Software License](https://github.com/ICAMS/grace-tensorpotential/blob/master/LICENSE.md):
non-commercial use. Archive sizes are the Hugging Face file sizes (Nov 2026).

Short names (`GRACE-2L-OAM-L`) are resolved in `server.py`: `grace_fm()`
itself accepts only full names in tensorpotential 0.6.2.

TensorFlow uses a GPU when it finds one; `CUDA_VISIBLE_DEVICES= python ...`
keeps it on the CPU. `device` and `dtype` do not apply.

## Check it

```bash
~/.venvs/crysviz-grace/bin/python examples/mlip_servers/grace/server.py &   # downloads GRACE-2L-OAM (97 MB) on the first run
~/.venvs/crysviz-grace/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
