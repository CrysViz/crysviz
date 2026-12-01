# NEP (NEP89)

Neuroevolution potentials from [GPUMD](https://github.com/brucefan1983/GPUMD),
run on the CPU by [calorine](https://calorine.materialsmodeling.org)'s
`CPUNEP` (the `nep_cpu` code, compiled into calorine). The default is NEP89,
the general-purpose 89-element model CrysViz runs in the browser; any
`nep.txt` you trained with GPUMD works too.

Next to the in-browser NEP (15,000 atoms at most) this server has no size
limit, runs natively rather than as WebAssembly, and adds calorine's D3
dispersion.

## Install

```bash
python3.12 -m venv ~/.venvs/crysviz-nep
~/.venvs/crysviz-nep/bin/pip install -e '.[mlip-server]'   # the CrysViz MLIP server (or 'crysviz[mlip-server]'), from the repository root
~/.venvs/crysviz-nep/bin/pip install -r examples/mlip_servers/nep/requirements.txt
```

calorine 4.1 is published as source: pip compiles it, which needs a C++17
compiler (`g++`/`clang`; Microsoft C++ Build Tools on Windows). No PyTorch.

## Run

```bash
~/.venvs/crysviz-nep/bin/python examples/mlip_servers/nep/server.py
```

then in CrysViz: Atomistic window, potential **ASE**, server
`http://localhost:5001`, **Connect**.

| model | what | weights |
|---|---|---|
| `nep89` (default) | NEP89, 2025-04-09 | `docs/external/nep_wasm/nep89_20250409.txt` in this repository, 16 MB: no download |
| a path | your `nep.txt` (potential models; dipole, polarizability and charge models load too) | yours |

Option `d3=<functional>` (`pbe`, `pbesol`, ...) adds calorine's D3(BJ)
dispersion with a 12 Å cutoff.

Licences: calorine is MPL-2.0; NEP89 and `nep_cpu` are GPL-3.0 (GPUMD,
see `NOTICE`). NEP89 is not reliable at high pressure (see the Atomistic
window's information): above ~5 GPa prefer PET-MAD.

## Check it

```bash
~/.venvs/crysviz-nep/bin/python examples/mlip_servers/nep/server.py &   # NEP89 from docs/external/nep_wasm: no download
~/.venvs/crysviz-nep/bin/python examples/mlip_servers/check_server.py --wait 600
```

`check_server.py` asks for the energy, forces and stress of Si and NaCl as
CrysViz does, and compares forces and stress with finite differences of the
energy (wrong units or signs show there). It ends with `all checks passed`.

Without the model package, `crysviz-mlip-server --model emt` serves ASE's EMT in
its place, to test the connection from CrysViz first.
