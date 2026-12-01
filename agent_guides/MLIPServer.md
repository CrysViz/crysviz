# Your own calculator in CrysViz: the MLIP server

CrysViz runs NEP and PET-MAD inside the browser. For anything else (MACE, a
model you trained, a potential you wrote, any ASE calculator) it can use a
small server on your own machine: the **MLIP server**. With it, every
workflow in the app computes with your calculator unchanged: energies and
forces (EFS), relaxations with or without the cell, MD (NVT, NPT, annealing),
equations of state and phonons.

```
 crysviz.org, the desktop app,          your machine
 or a Viewer window
 ┌──────────────────────────┐  energy   ┌──────────────────────────────┐
 │ Atomistic window:        │  request  │ crysviz-mlip-server          │
 │ potential "ASE"          │ ────────▶ │   atoms → your calculator    │
 │ Relax / MD / EOS /       │ ◀──────── │   energy, forces, stress     │
 │ phonons                  │  answer   │ (ASE: MACE, yours, ...)      │
 └──────────────────────────┘           └──────────────────────────────┘
```

The page sends one request per evaluation: atomic numbers, positions and the
cell. The server answers with the energy, forces and stress. A step costs
the calculator's own time plus a few milliseconds. The structures go to that
server and nowhere else.

Contents:

- [Install](#install)
- [Quick start: MACE with crysviz.org](#quick-start-mace-with-crysvizorg)
- [Serving your own calculator](#serving-your-own-calculator)
- [MACE models](#mace-models)
- [Other potentials](#other-potentials)
- [Connecting a window](#connecting-a-window)
- [A server on another machine](#a-server-on-another-machine)
- [Reference: command line](#reference-command-line)
- [Reference: Python](#reference-python)
- [Writing a server without crysviz](#writing-a-server-without-crysviz)
- [Security](#security)
- [Troubleshooting](#troubleshooting)

## Install

```bash
pip install 'crysviz[mlip-server]'   # the server and ASE
pip install 'crysviz[mace]'          # the same, plus MACE (mace-torch), the default model
```

Install it in the environment that has your calculator's package, since the
server imports and runs it there.

**One environment cannot hold every potential.** For example, MACE pins
`e3nn` 0.4.4 while SevenNet and MatterSim need 0.6. Give each potential its
own environment and run a server in each, on different ports (`--port`). The
window's **server** field picks which one to use.

## Quick start: MACE with crysviz.org

```bash
crysviz-mlip-server
```

It loads MACE-MPA-0 (downloaded once, then cached by mace-torch) and prints:

```
CrysViz MLIP server: mace at http://127.0.0.1:5001
```

Then, in [crysviz.org](https://crysviz.org) or the desktop app (CrysViz 0.12.0
or later, which has a **server** field next to Connect; 0.11.0 has none and
does not work with this server):

1. Load a structure.
2. Open the **Atomistic** window and choose the **ASE** potential.
3. Check that the **server** field says `http://localhost:5001` (the default) and press **Connect**.
   The status line shows `Backend: mace (cpu, float32) at http://localhost:5001`.
4. Press **Relax**, start **MD**, or use **EOS ▸ Compute from potential**.

Starting a run also connects by itself. Ctrl-C stops the server.

## Serving your own calculator

Anything that is an ASE calculator works. CrysViz needs no adapter or
plugin for it. There are two ways to serve one.

### From a Python script

Build the calculator the way you always do, then serve it:

```python
# serve_mine.py
from crysviz.mlip_server import serve
from my_package import MyCalculator

serve(MyCalculator(cutoff=5.0))          # http://127.0.0.1:5001 until Ctrl-C
```

```bash
python serve_mine.py
```

This is the most flexible way. You choose the weights, device, precision and
anything else in your own code. You can also wrap or combine calculators,
for example adding a dispersion correction with ASE's `SumCalculator`
(see [Other potentials](#other-potentials)).

### From the command line

Name the class, or a function that returns a calculator, as
`module:name`, or as `path/to/file.py:name` for a plain file:

```bash
crysviz-mlip-server --model my_package:MyCalculator
crysviz-mlip-server --model ./my_calc.py:make_calculator
```

Keyword arguments follow after commas as `,key=value`:

```bash
crysviz-mlip-server --model my_package:MyCalculator,cutoff=5.0,device=cuda,use_d3=true
```

Each value is read as JSON when it can be: `5.0` is a float, `true` a
boolean, `[1, 2]` a list. Anything else stays a string (`device=cuda`). Paths
with commas cannot be written this way; use a script.

### What the window shows: `Model`

By default the window names the model by its id (the spec, or the class
name). Wrap the calculator in `Model` to give it a name and say which
elements it covers:

```python
from crysviz.mlip_server import Model, serve

serve(Model(MyCalculator(), label="My potential v2", elements=["Cu", "Ni", "Al"]))
```

With `elements`, the page refuses a structure with other elements by name,
before it computes. Without them, your calculator's own error is shown
instead. A factory on the command line can return a `Model` too. For MACE
models the server reads the elements from the model.

### Several models on one server

Pass a dict of name → model. The first is the default, and the window's
**model** menu lists them all:

```python
serve({
    "mine": MyCalculator(),                          # ready now
    "mine-large": lambda: MyCalculator(size="large"),  # loads when first picked
    "mine-class": MyCalculator,                      # a class is a factory too
    "mace": "mace",                                  # a spec, as on the command line
})
```

```bash
crysviz-mlip-server --model mace --model mace:medium-omat-0 --model ./my_calc.py:make
```

The default model loads when the server starts, so a broken install shows at
once. The others load the first time someone picks them; the menu says
"(loads on first use)" until then. The window remembers the model you picked
last time.

### What your calculator must support

- `get_potential_energy()` and `get_forces()`, in eV and eV/Å, for
  energies, fixed-cell relaxations and NVT MD.
- `get_stress()`, in eV/Å³ in ASE's convention (positive is tension), for
  cell relaxations, NPT MD and equations of state. A calculator without
  stress reports an error for those, and the page shows it.
- Periodic cells. The page sends every structure as periodic.

The server reuses one `Atoms` object per model and changes its positions and
cell in place, so a calculator that caches neighbour lists keeps them. It
creates a new `Atoms` object when the atoms change. Evaluations run one at a
time, so the calculator need not be thread-safe.

The status line shows the model's `device` and `default_dtype` attributes
(MACE has both). Calculators without them are shown as `cpu, float64`;
`Model(calc, dtype="float32")` says the precision of one that has no
`default_dtype`.

## MACE models

`mace` is MACE-MPA-0, the server's default. Put another model after
`mace:`: a name, a file or a URL. It is passed to
`mace.calculators.mace_mp(model=...)`:

```bash
crysviz-mlip-server --model mace:medium-omat-0                 # a named foundation model
crysviz-mlip-server --model mace:/data/my-finetune.model       # your own model file
crysviz-mlip-server --model mace:https://example.org/x.model   # downloaded once, cached
```

Names that mace-torch knows: `small`, `medium`, `large`, `small-0b`,
`medium-0b`, `small-0b2`, `medium-0b2`, `large-0b2`, `medium-0b3`,
`medium-mpa-0` (the default), `small-omat-0`, `medium-omat-0`,
`mace-matpes-pbe-0`, `mace-matpes-r2scan-0`, `mh-0`, `mh-1`. Some of these
are under the Academic Software License; mace-torch says so when it loads
them.

`mace_mp` options go after the model:

```bash
crysviz-mlip-server --model mace:medium-omat-0,default_dtype=float64   # tight relaxations
crysviz-mlip-server --model mace,device=cuda                           # default: cuda when present, else cpu
crysviz-mlip-server --model mace,dispersion=true                       # add D3 (needs torch-dftd)
```

float32 (the default) is faster and fine for MD. Use float64 for
relaxations to small `fmax`.

Other MACE calculators go through `module:name`:

```bash
crysviz-mlip-server --model mace.calculators:mace_off,model=medium     # MACE-OFF, organic molecules
crysviz-mlip-server --model mace.calculators:MACECalculator,model_paths=/data/x.model,device=cuda
```

From Python:

```python
from mace.calculators import mace_mp
from crysviz.mlip_server import serve

serve({"finetune": mace_mp(model="/data/my-finetune.model", default_dtype="float64"),
       "mpa": "mace"})
```

## Other potentials

[examples/mlip_servers](../examples/mlip_servers/README.md) has a ready
server for each universal potential with an ASE calculator. Each is a
`server.py` whose `make()` returns the calculator, a `requirements.txt` to
install in its own environment, and a README with the models it offers,
where their weights come from and under which licence:

| example | models |
|---|---|
| [pet](../examples/mlip_servers/pet/) | PET-MAD, PET-OMat and the other uPET models; fine-tuned checkpoints |
| [mace](../examples/mlip_servers/mace/) | MACE-MPA-0, MP-0, OMAT-0, MATPES, MH-1, OFF23; your `.model` files |
| [grace](../examples/mlip_servers/grace/) | GRACE FS / 1L / 2L / 3L, OMAT and OAM |
| [nep](../examples/mlip_servers/nep/) | NEP89 (the in-browser NEP) and any `nep.txt` |
| [chgnet](../examples/mlip_servers/chgnet/) | CHGNet 0.3.0, r2SCAN |
| [matgl](../examples/mlip_servers/matgl/) | M3GNet, TensorNet, CHGNet, QET on MatPES |
| [sevennet](../examples/mlip_servers/sevennet/) | SevenNet-0, l3i5, OMat, MF-ompa, Omni |
| [orb](../examples/mlip_servers/orb/) | Orb v3 and v2 |
| [mattersim](../examples/mlip_servers/mattersim/) | MatterSim v1 1M and 5M |
| [fairchem](../examples/mlip_servers/fairchem/) | UMA, eSEN, AllScAIP (gated weights) |
| [deepmd](../examples/mlip_servers/deepmd/) | DPA-2.4, DPA-3.x, DPA-4 and any DeePMD model |
| [nequip](../examples/mlip_servers/nequip/) | NequIP and Allegro models |
| [alignn](../examples/mlip_servers/alignn/) | ALIGNN-FF |
| [xtb](../examples/mlip_servers/xtb/) | GFN2-xTB, GFN1-xTB (semi-empirical) |
| [template](../examples/mlip_servers/template/) | a starting point for your own model |

Run one either way; both serve the same calculator:

```bash
python examples/mlip_servers/mace/server.py medium-omat-0,device=cuda --port 5002
crysviz-mlip-server --model examples/mlip_servers/mace/server.py:make,model=medium-omat-0,device=cuda
```

`examples/mlip_servers/check_server.py` checks a running server's energies,
forces and stress against finite differences. The
[examples README](../examples/mlip_servers/README.md#run-one) shows the
whole sequence, from a fresh environment to a checked server.

**Dispersion for any model.** Most universal potentials are fitted to
PBE-type energies, which miss van der Waals attraction. Layered and molecular
crystals need it added:

```python
# pip install torch-dftd
from ase.calculators.mixing import SumCalculator
from torch_dftd.torch_dftd3_calculator import TorchDFTD3Calculator
from crysviz.mlip_server import Model, serve

base = make_my_model()
d3 = TorchDFTD3Calculator(device="cpu", damping="bj", xc="pbe")   # damping "zero" for zero damping
serve(Model(SumCalculator([base, d3]), label="my model + D3"))
```

## Connecting a window

**crysviz.org or the desktop app.** Use the Atomistic window: choose **ASE**,
check the **server** field, and press **Connect**. The window remembers the
address and the model for next time. A server started with several models
shows a **model** menu.

**A Python script: `Viewer(calculator=...)`.** The viewer starts a server on
a free port, connects its window to it and chooses ASE as the potential.
There is nothing to start or connect by hand:

```python
from ase.calculators.emt import EMT
from crysviz import Viewer

with Viewer(["Al.vasp"], calculator=EMT()) as v:
    relax = v.run_relax(fmax=0.01, relax_cell=True)["result"]
```

`calculator=` takes what `serve` takes: a calculator, a `Model`, a spec
(`"mace"`, `"mace:medium-omat-0"`), a factory, or a dict of them. The server
stops when the window closes, and its address is not remembered for later
windows.

**A Python script and a server that is already running.** Connect with
`connect_ase`:

```python
with Viewer(["Al.vasp"]) as v:
    v.connect_ase(url="http://127.0.0.1:5001")   # also chooses ASE as the potential
    v.run_md(steps=2000, temperature_k=600)
```

`run_relax`, `run_md`, `run_energy`, `run_eos` and `run_ordering` also take
`potential="ase"` to choose the ASE potential for one call, once a server is
connected ([Python.md](Python.md)).

**Claude and other MCP clients.** `connect_ase` is an MCP tool too
([MCP.md](MCP.md)).

## A server on another machine

To compute on a GPU machine, **tunnel the port over SSH** and leave the
server on loopback:

```bash
ssh -L 5001:localhost:5001 gpu-box          # on your laptop; keep it open
crysviz-mlip-server --model mace,device=cuda  # on gpu-box
```

The page then connects to `http://localhost:5001` as if the server were
local. Browsers allow an `https://` page such as crysviz.org to reach
`localhost`, but often not plain `http://` addresses on other machines.

`--host 0.0.0.0` makes the server listen on the network. **It has no
authentication**: anyone who can reach the port can use your calculator. The
server does not run code it receives, though: it only computes with the
models given when it started (see [Security](#security)).

## Reference: command line

```
crysviz-mlip-server [--model SPEC]... [--host HOST] [--port PORT]
```

| option | default | |
|---|---|---|
| `--model SPEC` | `mace` | a model to offer; repeat it to offer several, the first is the default |
| `--host` | `127.0.0.1` | the interface to listen on; `0.0.0.0` serves other machines (no authentication) |
| `--port` | `5001` | the port; the page's default address is `http://localhost:5001` |

A **SPEC** is one of:

| spec | means |
|---|---|
| `mace` | `mace.calculators.mace_mp(model="medium-mpa-0")` |
| `mace:NAME` | `mace_mp(model=NAME)`: a name, a model file or a URL |
| `emt` | `ase.calculators.emt.EMT()`, for tests and toy systems (Al, Cu, Ag, Au, Ni, Pd, Pt) |
| `module:name` | `name(...)` imported from `module`: a calculator class or a function that returns one |
| `path/file.py:name` | the same from a Python file |

followed by keyword arguments as `,key=value,key=value` (values read as JSON
when they can be). The same spec strings work wherever Python takes a model.

## Reference: Python

Everything is in `crysviz.mlip_server` (needs `crysviz[mlip-server]`).

**`serve(models, host="127.0.0.1", port=5001)`** serves until Ctrl-C.

**`Server(models, host="127.0.0.1", port=5001)`** is a server you control.
`port=0` takes any free port. Creating it loads the default model.

| | |
|---|---|
| `server.url` | its address, e.g. `http://127.0.0.1:41473` |
| `server.start()` | serve from a background thread; returns the server |
| `server.serve_forever()` | serve in this thread (blocks) |
| `server.close()` | stop and free the port |
| `with Server(...) as server:` | closes at the end of the block |

```python
from crysviz.mlip_server import Server

with Server({"mine": MyCalculator()}, port=0) as server:
    server.start()
    print("connect to", server.url)
    ...                                 # use it from windows, scripts, tests
```

**`models`**, in `serve`, `Server` and `Viewer(calculator=...)`, is one of:

| value | means |
|---|---|
| an ASE calculator | served as it is |
| a calculator class, or a function with no arguments | called when the model is first used |
| `Model(calc, label=None, elements=None, dtype=None)` | a calculator with the name the window shows, the elements it covers and, for a calculator without `default_dtype`, its precision |
| a spec string | as on the command line: `"mace"`, `"my_pkg:Calc,cutoff=5"` |
| a dict of name → any of the above | several models, the first the default |

A function may return a calculator or a `Model`.

**`resolve(spec)`** returns the `Model` a spec names, without a server. It
is useful for checking a spec.

**`ModelError`** is a spec or model that cannot be loaded, with a message
saying why (a missing package, a typo in the class name, a bad option).

## Writing a server without crysviz

Any program that speaks this protocol works with every CrysViz page: one in
another language, one inside your own application, or one that sends the
work to a cluster. `crysviz-mlip-server` implements it in
`src/crysviz/mlip_server/_app.py`; the page side is
`docs/atomistic/aseClient.js`.

**Transport.** [Socket.IO](https://socket.io) over WebSocket only (no
long-polling fallback), on any address the page's **server** field names.
Allow the page's origin, for example `https://crysviz.org`, or `*`. Every
request is an event whose answer is the Socket.IO **acknowledgement**, so
each event handler returns its reply. Binary fields are Socket.IO binary
attachments (bytes in Python, ArrayBuffer in the page), little-endian.

**Protocol 3**, three events:

| event | request | reply |
|---|---|---|
| `info` | none | `{server: "crysviz-ase", protocol: 3, default, device, dtype, models}` |
| `select` | `{model: id}` | the model's entry once loaded, or `{error}` |
| `compute` | `{model, numbers, positions, cell, pbc, stress}` | `{energy, forces, stress, ms?, model?}` or `{error}` |

- **`info`**: `server` must be exactly `"crysviz-ase"` and `protocol` exactly
  `3`, or the page refuses the server. `models` is a non-empty list of model
  entries, and `default` is the id of the model the page uses first. The
  top-level `device` and `dtype` (strings) are shown for any model entry
  that lacks its own.
- **A model entry**: `{id, label, loaded, elements, device, dtype, error}`.
  `id` is what `select` and `compute` send back. `label` is what the window
  shows. `loaded` is false for a model that loads on first use (the menu
  says so). `elements` is a list of symbols, or null when unknown (with a
  list, the page refuses other elements itself). `error` is the last load
  failure, or null.
- **`select`**: the page sends it when the user picks another model, and
  waits up to 20 minutes, since loading can mean downloading weights. Load
  the model and reply with its entry, now with `loaded: true`.
- **`compute`**, one per evaluation:
  - `model`: the id to compute with.
  - `numbers`: the atomic numbers, int32 bytes (N).
  - `positions`: Cartesian, Å, float64 bytes (N × 3, row-major).
  - `cell`: 9 numbers, the rows a, b, c in Å.
  - `pbc`: true. `stress`: whether stress is wanted.
- **The reply to `compute`**:
  - `energy`: total energy, eV.
  - `forces`: eV/Å, float64 bytes (N × 3), in the order of `numbers`.
  - `stress`: 6 numbers in eV/Å³, ASE Voigt order `xx yy zz yz xz xy`, ASE
    sign (positive is tension), or null. The page converts it to its own
    convention.
  - `ms`: optional, the evaluation time, shown in timings.
  - `{error: "message"}`: shown to the user, and the run stops.
- **Timeouts on the page side**: 3 s to connect, 30 s for `info`, 20 min for
  `select`, 30 min for one `compute`.

A complete server in about 40 lines, with Flask-SocketIO and ASE
(`pip install ase flask-socketio simple-websocket`):

```python
"""A CrysViz MLIP server written from scratch: Flask-SocketIO and ASE, no crysviz."""
import numpy as np
from ase import Atoms
from ase.calculators.emt import EMT
from flask import Flask
from flask_socketio import SocketIO

app = Flask(__name__)
socketio = SocketIO(app, cors_allowed_origins="*", max_http_buffer_size=64 * 1024 * 1024)
calc = EMT()
MODEL = {"id": "emt", "label": "EMT", "loaded": True, "elements": None, "device": "cpu", "dtype": "float64"}


@socketio.on("info")
def info():
    return {"server": "crysviz-ase", "protocol": 3, "default": "emt",
            "device": "cpu", "dtype": "float64", "models": [MODEL]}


@socketio.on("select")
def select(data):
    return MODEL if data.get("model") == "emt" else {"error": f"no model {data.get('model')!r}"}


@socketio.on("compute")
def compute(data):
    try:
        atoms = Atoms(numbers=np.frombuffer(data["numbers"], dtype=np.int32),
                      positions=np.frombuffer(data["positions"], dtype=np.float64).reshape(-1, 3),
                      cell=np.reshape(data["cell"], (3, 3)), pbc=data.get("pbc", True))
        atoms.calc = calc
        return {"energy": atoms.get_potential_energy(),
                "forces": np.ascontiguousarray(atoms.get_forces(), dtype=np.float64).tobytes(),
                "stress": atoms.get_stress(voigt=True).tolist() if data.get("stress", True) else None,
                "model": "emt"}
    except Exception as error:  # the page shows the message
        return {"error": f"{type(error).__name__}: {error}"}


if __name__ == "__main__":
    socketio.run(app, host="127.0.0.1", port=5001, allow_unsafe_werkzeug=True)
```

For real use, add what `crysviz-mlip-server` does on top: reuse one `Atoms`
object between steps, run one evaluation at a time behind a lock, and set
`TCP_NODELAY` on accepted sockets. Without that last one, each reply waits
about 40 ms for a delayed TCP acknowledgement.

## Security

- The server listens on `127.0.0.1` unless you pass `--host`.
- The page can only pick models the server was started with. Nothing the
  page sends is imported or run, so a spec such as `os:system` from a web
  page is refused as a model the server does not offer.
- The server accepts requests from any origin, so a web page open in your
  browser could ask it for energies of its own structures while it runs.
  That costs compute time but cannot read your files. Stop the server when
  you do not need it.
- `--host 0.0.0.0` has no authentication. On a shared network, prefer an SSH
  tunnel.

## Troubleshooting

| message | cause and fix |
|---|---|
| `ASE backend not found. Start the server and reconnect.`, and no **server** field | The page is CrysViz 0.11.0 or older, whose ASE client speaks an older protocol. Use a newer page: the desktop app (`crysviz`) from this version, or crysviz.org once it is updated. |
| `no ASE server at http://localhost:5001 (websocket error)` | No server at that address: start `crysviz-mlip-server`, or fix the **server** field (another port, a tunnel that closed). |
| `... is not a CrysViz MLIP server` | Something else answers on that port, or a server of your own sends a wrong `server` field or no `models` (see [the protocol](#writing-a-server-without-crysviz)). |
| `the MLIP server at ... speaks protocol N, this page 3` | A server of your own sends another `protocol`. |
| `cannot import mace.calculators: ... (pip install 'crysviz[mace]')` | The package is not installed in the environment the server runs in. |
| `my_pkg has no MyCalc` | The name after the colon is not in that module. |
| `... has no parameters for Fe` | The model's `elements` do not include an element of the structure. |
| `NotImplementedError: ...` (or another calculator error) during a run | Your calculator raised it, for example for an element or a property (stress) it does not support. The message is the calculator's own. |
| the first step is slow | The model loads or compiles on first use; later steps are fast. |
| `crysviz-mlip-server: command not found` | Install `crysviz[mlip-server]` in the active environment, or run `python -m crysviz.mlip_server`. |
