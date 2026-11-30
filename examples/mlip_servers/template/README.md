# Template: your own potential

The example to copy. It serves a Lennard-Jones potential written as a complete
ASE calculator (`PairCalculator`: energy, forces, stress) and needs nothing
beyond the MLIP server's own packages, so it also runs on a machine with no
model packages at all.

## Run

```bash
python3.12 -m venv ~/.venvs/crysviz-template
~/.venvs/crysviz-template/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-template/bin/pip install -r examples/mlip_servers/template/requirements.txt
~/.venvs/crysviz-template/bin/python examples/mlip_servers/template/server.py
```

In CrysViz: Atomistic window, potential **ASE**, server `http://localhost:5001`,
**Connect**.

```bash
python examples/mlip_servers/template/server.py neon,epsilon=0.004   # another model, an option
python examples/mlip_servers/template/server.py --port 5002          # any crysviz-mlip-server option
crysviz-mlip-server --model examples/mlip_servers/template/server.py:make,model=neon \
                    --model examples/mlip_servers/template/server.py:make,model=argon   # two models: the page shows a menu
```

`python server.py MODEL,key=value` is `crysviz-mlip-server --model
server.py:make,model=MODEL,key=value`: the server imports the file and calls
`make()` with those keyword arguments.

## Make it yours

```bash
cp -r examples/mlip_servers/template examples/mlip_servers/my-model
```

1. **`make(model, device, dtype, **options)`** returns the ASE calculator.
   `model` is a name you look up or a file path (a fine-tuned checkpoint);
   pass `device` and `dtype` on to PyTorch models. Every keyword comes from
   the spec: `server.py:make,model=argon,epsilon=0.012` calls
   `make(model="argon", epsilon=0.012)` (values are read as JSON: numbers,
   `true`/`false`; anything else is text). Import your package *inside*
   `make()`, so the tests can import the file without it.
2. **`MODELS`**: the names you know, for your README and error messages.
3. **`requirements.txt`**: your package, pinned to the version you tested.

Return a `crysviz.mlip_server.Model(calc, label=..., elements=[...], dtype=...)`
to set what the page shows: with `elements`, the page refuses structures with
other elements by name instead of failing inside the model; `dtype` names the
precision when the calculator has no `default_dtype`.

If your model has no ASE calculator, write one like `PairCalculator`: fill
`self.results` with `energy` (eV), `forces` (eV/Å, N x 3) and, for cells,
`stress` (eV/Å³, Voigt order xx yy zz yz xz xy, positive under tension, as
`atoms.get_stress()` returns it). Check forces and stress against finite
differences (`ase.calculators.fd`) before trusting a relaxation.

## Check it

```bash
python examples/mlip_servers/template/server.py &
python examples/mlip_servers/check_server.py     # Si and NaCl: energy, forces, stress, and finite differences of them
python -m pytest tests/test_mlip_examples.py      # every example, without model packages or weights
```

`check_server.py` works with any CrysViz MLIP server: run it whenever you
change `make()`. A failed finite-difference check usually means forces or
stress in the wrong units or with the wrong sign.

Licence: part of CrysViz (AGPL-3.0-or-later). No weights.
