
<img src="https://raw.githubusercontent.com/CrysViz/crysviz/main/docs/data/CrysViz_logo_clear_back.png" width="400">

# CrysViz - Crystal Structure Visualisation & Analysis

## Light-weight browser-based crystal structure visualisation and analysis with on-device rendering.

Run it in your browser at [crysviz.org](https://crysviz.org). The manual is at [crysviz.github.io/manual](https://crysviz.github.io/manual/#home).

<img width="900" alt="CrysViz: fields, forces, polyhedra, relaxation and MD, spins, the selection inspector, phone mode, light and dark mode" src="https://raw.githubusercontent.com/CrysViz/crysviz/main/docs/data/CrysViz_summary.png" />


CrysViz is a standalone visualisation and analysis tool built on top of Three.js. Paste a POSCAR/CIF snippet, drop a local file, or paste an OPTIMADE structure URL or an Alexandria ID. Everything runs on your device: your structures stay on it unless you connect to a calculation server or share a link.

Copyright (C) 2025-2026 Florian Trybel, Abhijith S Parackal, Oscar Bulancea-Lindvall, Henricus R.A. ten Eikelder and Rickard Armiento


## Key Features
- No backend required: runs entirely in the browser. Works in nearly every browser and on nearly every device, including phones and tablets.
- Reads VASP, Quantum ESPRESSO, CIF, XYZ, CASTEP, FHI-aims, phonopy and more; exports CIF, POSCAR and other formats, and images (raster or ray-traced).
- Measure distances and angles; custom bond lengths, colours and radii for any atom.
- Coordination polyhedra, charge densities and other volumetric fields as isosurfaces.
- Forces and spins, also along relaxation and MD trajectories, with a trajectory player.
- Symmetry analysis and structure refinement (powered by Moyo WASM).
- Build and edit structures: atoms, supercells, lattice transformations, vacuum and slabs.
- Relaxations and molecular dynamics directly on your device with machine-learned potentials (NEP for up to 15,000 atoms, PET-MAD for up to 1,000).
- Any ASE calculator (e.g. MACE, VASP, QE) through a local server (see below).
- Phonons from phonopy: band structure, DOS and animated modes.
- Share a structure with a link or QR code, and find any feature with Search everything (Ctrl/⌘+F).
- Python API and an MCP server, so you or an AI assistant such as Claude can drive CrysViz (see below).
- and many more...


This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details. You should have received a copy of the GNU Affero General Public License along with this program. If not, see https://www.gnu.org/licenses/.


## Maintainer
- **[Florian Trybel](https://github.com/ftrybel)** - Project lead
- **[Abhijith S Parackal](https://github.com/Abhivega)**
- **[Rickard Armiento](https://github.com/rartino)**
- **[Oscar Bulancea-Lindvall](https://github.com/oscarlindbul)**
- **[Henricus R.A. ten Eikelder](https://github.com/RicktenE)**


## Installation and use

### In your browser

Open [crysviz.org](https://crysviz.org). Nothing to install.

### Locally, in your browser

To run CrysViz without the Internet, serve it from your own computer:

```bash
git clone https://github.com/CrysViz/crysviz.git
cd crysviz
make serve
```

Then open the URL shown.

### Stand-alone application

The `crysviz` Python package opens CrysViz in its own window (pywebview). It
needs a native GUI backend, which the `qt` or `gtk` extra installs:

```bash
pip install 'crysviz[qt]'        # or 'crysviz[gtk]'
crysviz structure.cif            # open files in a window
crysviz --browser structure.cif  # or in your system browser, no GUI backend needed
```

On Linux you can reuse the system's Qt instead of downloading it. Create the
venv with access to the system packages, for example with uv:

```bash
uv venv --system-site-packages .venv
uv pip install --python .venv/bin/python crysviz
.venv/bin/crysviz
```

If the window does not open, check that pywebview works on its own (see
[examples/README.md](https://github.com/CrysViz/crysviz/blob/main/examples/README.md) and the
[pywebview installation guide](https://pywebview.flowrl.com/guide/installation.html)).

Optional extras (combine them, e.g. `'crysviz[qt,mcp]'`):

```bash
pip install 'crysviz[mcp]'          # crysviz-mcp, the MCP server for AI assistants (below)
pip install 'crysviz[eos]'          # crysviz.eos: EOS fits and checks in Python
pip install 'crysviz[mlip-server]'  # crysviz-mlip-server: any ASE calculator for the Atomistic window ('crysviz[mace]' adds MACE)
```


## Python API

If you have the standalone application installed, you can also use the Python API for visualization and remote-control from Python. For example:

```python
from crysviz import Payload, Viewer, show

SI_CIF = """data_Si
_cell_length_a 5.43
_cell_length_b 5.43
_cell_length_c 5.43
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Si1 Si 0.1 0.1 0.1
"""

payload = Payload("silicon.cif", SI_CIF)
with Viewer([payload]) as viewer:
    structures = viewer.list_structures()
    viewer.select(structures[0].id, frame=0)
    viewer.update_lattice([[5.7, 0.0, 0.0], [0.2, 5.4, 0.0], [0.0, 0.0, 5.2]])
    viewer.update_fractional_positions([[0.0, 0.0, 0.0]], commit=False)
    viewer.commit_positions()
    viewer.recenter_camera()

# Equivalent concise construction; returns once the window is ready.
viewer = show(["structure.cif"])
```

For more, see [examples](https://github.com/CrysViz/crysviz/blob/main/examples/) and the guide [agent_guides/Python.md](https://github.com/CrysViz/crysviz/blob/main/agent_guides/Python.md).


## Claude and other AI assistants (MCP)

`crysviz-mcp` is a local MCP server. It lets Claude, or another MCP client,
work in a CrysViz window on your computer together with you: load and edit
structures, find atoms, bonds, polyhedra and voids, set the view, run MD,
relaxations and EOS scans, read symmetry, phonons and fields, export files and
get pictures back.

Install it with `pip install 'crysviz[mcp]'`, then add it to your client.

### What `crysviz-mcp` is

`crysviz-mcp` is a program, not a folder. Installing CrysViz with the `mcp`
extra puts it in the `bin` folder of the Python environment you installed
into, next to `python`. With a venv in `.venv`:

- Linux and macOS: `/path/to/.venv/bin/crysviz-mcp`
- Windows: `C:\path\to\.venv\Scripts\crysviz-mcp.exe`

With the environment active, `which crysviz-mcp` (Windows: `where crysviz-mcp`)
prints that full path. Your MCP client starts the program itself, usually
without your environment active, so give the client the **full path**. Check
that it runs with `/path/to/.venv/bin/crysviz-mcp --help`.

Options: `--gui qt|gtk|cef` picks the window backend (by default pywebview
chooses), and `--export-dir DIR` sets where pictures and exported files go
(default `./crysviz-exports`).

### Connect your client

Any MCP client that can start a local (stdio) server works: give it the full
path of `crysviz-mcp` as the command. Setup for the most common clients:

**Claude Code** (add `-s user` to use it in every project, not only this one):

```bash
claude mcp add crysviz -- /path/to/.venv/bin/crysviz-mcp
```

**Claude Desktop**: add this to `claude_desktop_config.json` (Settings >
Developer > Edit Config) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "crysviz": { "command": "/path/to/.venv/bin/crysviz-mcp" }
  }
}
```

**Codex** (CLI and IDE extension): add this to `~/.codex/config.toml`:

```toml
[mcp_servers.crysviz]
command = "/path/to/.venv/bin/crysviz-mcp"
# Linux only: Codex passes a server only a few environment variables, and the
# window needs these to open on your screen.
env_vars = ["DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR"]
```

(`codex mcp add crysviz -- /path/to/.venv/bin/crysviz-mcp` writes the first two
lines for you; on Linux add the `env_vars` line yourself.)

**VS Code** (Copilot Chat in agent mode): run **MCP: Add Server** from the
Command Palette, choose **Command (stdio)**, enter
`/path/to/.venv/bin/crysviz-mcp` and the name `crysviz`, and pick the global
(user) destination.

The window opens on the first request. Then ask, for example:

- "Load ~/NaCl.cif and show me the view along c."
- "Make a 3x3x3 supercell, remove one O, relax it and tell me how far the neighbours moved."
- "Find all TiO6 octahedra and colour them blue."
- "Run 2 ps of MD at 600 K and export the trajectory."

The window is shared. Claude leaves your camera, zoom and display settings
alone unless you ask, and it is told about the changes you make by hand. Only
clients on your own computer can use it; claude.ai in the browser is not
supported yet. The tools and options are in
[agent_guides/MCP.md](https://github.com/CrysViz/crysviz/blob/main/agent_guides/MCP.md), and [examples/mcp_quickstart.md](https://github.com/CrysViz/crysviz/blob/main/examples/mcp_quickstart.md)
walks through a first session.

## Other potentials: the ASE server

The Atomistic window runs NEP89 and PET-MAD in the browser. For any other
potential with an ASE calculator (MACE, Orb, SevenNet, CHGNet, UMA, xTB, ...),
run the CrysViz MLIP server on your machine:

```bash
pip install 'crysviz[mace]'                         # the server with MACE ('crysviz[mlip-server]' without a model)
crysviz-mlip-server                                 # MACE-MPA-0, on http://127.0.0.1:5001
crysviz-mlip-server --model emt                     # a stand-in without a model, to check the connection
crysviz-mlip-server --model my_calc.py:make,cutoff=5   # any calculator class or factory, with keyword arguments
```

Then pick **ASE** in the Atomistic window, check the server address and press
**Connect**. From Python, `crysviz.mlip_server.serve(calculator)` serves a
calculator you built, and `crysviz.Viewer(calculator=calculator)` serves it to
that window and connects by itself.

[examples/mlip_servers](https://github.com/CrysViz/crysviz/blob/main/examples/mlip_servers/README.md)
has a ready server for each universal potential (PET-MAD/uPET, MACE, GRACE,
NEP89, CHGNet, MatGL, SevenNet, Orb, MatterSim, UMA/eSEN, DPA, NequIP/Allegro,
ALIGNN-FF, xTB), with its install line, where its weights come from and their
licence, a template for your own model, and `check_server.py` to test a running
server. Install each in its own environment.

Full guide: [agent_guides/MLIPServer.md](https://github.com/CrysViz/crysviz/blob/main/agent_guides/MLIPServer.md).

## Widget mode / embedding

CrysViz can be embedded in another site as a compact interactive viewer with
`?widget=1`. The full guide, with the integration steps, the complete message
protocol and the rules for changing widget code, is
[`agent_guides/Widget.md`](https://github.com/CrysViz/crysviz/blob/main/agent_guides/Widget.md); a working host page is
[`docs/widget-embed-demo.html`](https://github.com/CrysViz/crysviz/blob/main/docs/widget-embed-demo.html).

Widget mode shows only the 3D structure view (with spin arrows), a locked
composition legend (lower right), a small axes gizmo (lower left) and a camera
control (top right: view along a, b or c, and reset). The CrysViz logo (top
left) is the menu:

- **Open in CrysViz**: the same structure in the full UI, in a new tab
- **Structures**: As loaded / Conventional / Primitive
- **Shading**: Metallic / Matte / Cel shading (plus Ray tracing / Path tracing
  with `tracers=1`)
- **Bonds** and **Polyhedra** toggles
- **Download POSCAR / CIF** of the cell shown
- any links the embedder adds (`menuLinks`, below)

**URL contract** — the embedder points an `<iframe>` at:

```
https://crysviz.org/index.html?widget=1[&control=1][&tracers=1][&theme=dark|light][&prefs=1]#<route>
```

| Query | Effect |
|---|---|
| `widget=1` | widget mode (required) |
| `control=1` | let the host page drive the widget over `postMessage` (below) |
| `tracers=1` | offer ray and path tracing (downloads the tracer pipelines; skipped by default) |
| `theme=dark` / `light` | force the UI theme at boot instead of following the OS; not persisted |
| `prefs=1` | re-apply the per-structure customisations (per-atom colours, focus regions) this browser saved in the full app. Off by default: the embed has no UI to see or reset them |

The fragment says where the structure comes from:

| Route | Use |
|---|---|
| `#load-file=<name>\|<base64>` | the file in the URL: name and base64 of its UTF-8 text, each URL-encoded. Simplest, for small text files; browsers cap URL length |
| `#load-url=<url>[\|<name>]` | fetched from an http(s) URL without cookies; the server must send `Access-Control-Allow-Origin` |
| `#load-message` | posted by the embedding page: no size limit, binary allowed. The widget posts `{source:'crysviz-widget', type:'awaitingSession'}` to its parent, which answers `{target:'crysviz-widget', type:'loadSession', name, data}` (`data`: string, ArrayBuffer, typed array or Blob) |

The file can be any format CrysViz reads, or a frames-style `.crysviz` session
(the "CrysViz" download format; `"format": "crysviz"` is required). The minimal
session is a single frame with `spins` and the display toggle on:

```json
{
  "format": "crysviz",
  "version": "2.16",
  "frames": [{
    "elements": ["Fe", "Fe", "O", "O"],
    "lattice": [[a,0,0],[0,a,0],[0,0,c]],
    "positions": [[0,0,0], ...],
    "spins": [{ "vector": [0,0,2] }, ...]
  }],
  "selectedFrameIndex": 0,
  "display": { "spinsActive": true }
}
```

Spin vectors are Cartesian magnetic moments, index-aligned to `positions`. The
Conventional/Primitive options symmetrise the cell (via moyo) on first pick
and remap the moments onto the new cell; a magnetic order that the smaller cell
cannot carry (a magnetic supercell) greys that option out. "Open in CrysViz"
opens the launch data in the full UI, on the frame shown when it is a
`.crysviz` session (a moyo-built cell, or any other file, opens as loaded): by
URL for a `#load-file=` launch that fits, otherwise by handing the data to the
new tab over `postMessage`.

**Precomputed cells (`frameKinds`)** — a database that already knows the
conventional and primitive cells can ship them as extra frames instead of
paying for the in-browser symmetrisation. Send a multi-frame session whose
`frames` are `[as-loaded, conventional?, primitive?]` and add a top-level
`frameKinds` array, order-aligned with `frames`, labelling each with
`"loaded"`, `"conventional"`, or `"primitive"` (kinds after the first are
optional):

```json
{
  "format": "crysviz",
  "version": "2.16",
  "frames": [ { …loaded… }, { …conventional… }, { …primitive… } ],
  "frameKinds": ["loaded", "conventional", "primitive"],
  "selectedFrameIndex": 0,
  "display": { "spinsActive": true }
}
```

When `frameKinds` is present the widget's Structures menu lists **exactly the
shipped frames**, one entry per kind (`"loaded"` reads "As loaded", other
strings are capitalised), and picking one selects that frame — no moyo runs
and no in-browser spin remapping happens. `frameKinds` must be an array of
strings with one entry per frame; otherwise it is dropped and the menu falls
back to the moyo build path above. The key is widget-only: the full app
ignores `frameKinds` entirely (a session with it loads as an ordinary
multi-frame trajectory).

**Menu links (`menuLinks`)** — the embedder can add its own dropdown items that
open URLs. A top-level `menuLinks` array of `{label, url}` (same channel as
`frameKinds`) renders as plain items in the widget menu after the Download
items; clicking one opens `url` in a new tab. The altermagnets DB uses this
for links to its files endpoint. Validated strictly: each `label` a non-empty
string (≤40 chars), each `url` an `http`/`https` URL that parses; invalid
entries are dropped, an empty result shows no group. Widget-only — the full
app ignores it.

```json
{ "menuLinks": [
  { "label": "Database entry", "url": "https://altermagnets.example/entry/x" },
  { "label": "Download VASP inputs", "url": "https://altermagnets.example/files/x.zip" }
] }
```

**Host control (`control=1`)** — the host page can step a trajectory, switch
between several structures loaded as frames, and link the cameras of two
widgets. Commands go to the iframe as
`{target:'crysviz-widget', type, …}`: `getState`, `setFrame {index, recenter?}`,
`fitView`, `play {fps?, loop?}`, `pause`, `getCamera`, `setCamera {view}`. The
widget answers with `{source:'crysviz-widget', type, …}`: `ready`, `state`,
`frame`, and `camera` (the user moved the camera; moves made by host commands
are never reported, so two linked widgets do not echo). Only the iframe's
direct parent can drive it. See [`agent_guides/Widget.md`](https://github.com/CrysViz/crysviz/blob/main/agent_guides/Widget.md)
for the fields and examples.

**Sandboxing** — the iframe does **not** need `allow-same-origin`; give it
`sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads"`
(popups for "Open in CrysViz" and menu links, downloads for POSCAR/CIF). Widget
mode runs correctly in an opaque origin where browser storage and web workers
are unavailable (preferences fall back to defaults, heavy work runs on the
main thread). An opaque-origin embed does, however, require the CrysViz host to
serve CORS headers (`Access-Control-Allow-Origin`) for its ES-module and WASM
fetches — true on GitHub Pages (where crysviz.org is served) and in
`make serve`, and something self-hosters must configure.

## Third-Party Libraries

1. THREE.js
   - Repository: https://github.com/mrdoob/three.js/
   - License: MIT
   - Copyright: THREE.js authors
   - See docs/external/three/LICENSE for the full license text.
   - License and code can be found in docs/external/three/
   
2. Moyo
   - Repository: https://github.com/spglib/moyo
   - License: MIT or Apache-2.0
   - Copyright: Kohei Shinohara
   - See docs/external/moyo-test/LICENSE for the full license text.
   - Explicitly moyo-wasm is used.
   - License and code can be found in docs/external/moyo-test/

3. NEP_CPU
   - Repository: https://github.com/brucefan1983/NEP_CPU
   - License: GPL-3.0
   - Copyright: NEP_CPU authors
   - See docs/external/nep_wasm/LICENSE-NEP_CPU for the full license text.
   - Explicitly NEP_CPU is compiled into a WASM module. 
   - License and code can be found in docs/external/nep_wasm/

4. NEP89 Weights (from GPUMD)
   - Repository: https://github.com/brucefan1983/GPUMD
   - License: GPL-3.0
   - Copyright: GPUMD authors
   - The weights can be found in docs/external/nep_wasm/
   - See docs/external/nep_wasm/LICENSE-GPUMD for the full license text.

5. three-wboit
   - Repository: https://github.com/stevinz/three-wboit
   - License: MIT
   - Copyright: Stephens Nunnally (@stevinz); portions mrdoob and three.js authors, Alexander Rose
   - See docs/external/three-wboit/LICENSE for the full license text.
   - Used by the optional "Weighted blended (WBOIT)" rendering pipeline.
   - License and code can be found in docs/external/three-wboit/

6. three-depthpeeling-demo
   - Repository: https://github.com/gkjohnson/three-depthpeeling-demo
   - License: MIT
   - Copyright: Garrett Johnson
   - See docs/external/three-depthpeeling/LICENSE for the full license text.
   - Adapted (not verbatim) for the optional "Depth peeling" rendering pipeline;
     see docs/external/three-depthpeeling/README.md for the divergences.
   - License and code can be found in docs/external/three-depthpeeling/

7. THREE.js-RayTracing-Renderer
   - Repository: https://github.com/erichlof/THREE.js-RayTracing-Renderer
   - License: CC0 1.0 (public domain; attribution given as a courtesy)
  The CC0 dedication applies to the upstream original only; CrysViz's
     local adaptations in docs/external/three-raytracing/ and the first-party ray/path
     tracing code under docs/render/pipeline/ are licensed AGPL-3.0.
   - Author: Erich Loftis (@erichlof)
   - See docs/external/three-raytracing/LICENSE for the full license text.
   - GLSL chunk library adapted for the optional "Ray tracing" rendering
     pipeline; see docs/external/three-raytracing/README.md for the adaptations.
   - License and code can be found in docs/external/three-raytracing/

8. THREE.js-PathTracing-Renderer
   - Repository: https://github.com/erichlof/THREE.js-PathTracing-Renderer
   - License: CC0 1.0 (public domain; attribution given as a courtesy)
  The CC0 dedication applies to the upstream original only; CrysViz's
     local adaptations in docs/external/three-pathtracing/ and the first-party ray/path
     tracing code under docs/render/pipeline/ are licensed AGPL-3.0.
   - Author: Erich Loftis (@erichlof)
   - See docs/external/three-pathtracing/LICENSE for the full license text.
   - GLSL chunk library adapted for the optional "Path tracing" rendering
     pipeline; see docs/external/three-pathtracing/README.md for the adaptations.
   - License and code can be found in docs/external/three-pathtracing/

9. QR Code generator
   - Repository: https://github.com/nayuki/QR-Code-generator
   - License: MIT
   - Copyright: Project Nayuki
   - Loaded on demand from jsDelivr (npm `nayuki-qr-code-generator`) to draw the
     QR code in the share-link dialog.

10. httk symdata
    - Website: https://symdata.anyterial.se/
    - License: CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/)
    - Copyright: Rickard Armiento
    - Generated with cctbx (https://cctbx.github.io/) and spglib
      (https://spglib.readthedocs.io/).
    - Space-group settings, symmetry operations, Wyckoff positions and
      asymmetric units. The dataset carries its own license and provenance
      metadata; both live in docs/data/symmetry_basics.json.

## Other Attributions

- CrysViz uses some color maps from the [Scientific colour maps by Fabio Crameri](https://doi.org/10.5281/zenodo.1243862) (Version 8)
- [OPTIMADE](https://www.optimade.org/) compatible structure providers including Materials Project and Alexandria.

## How to cite

If you use CrysViz in your work, please cite our preprint, [arXiv:2611.41613](https://arxiv.org/abs/2611.41613):

> A. S. Parackal, O. Bulancea-Lindvall, H. R. A. ten Eikelder, R. Armiento and F. Trybel, *CrysViz: A Portable, Browser-Based Tool for Crystal Structure Visualisation and Analysis*, arXiv:2611.41613 (2026).

The BibTeX entry is in [CITATION.bib](https://github.com/CrysViz/crysviz/blob/main/CITATION.bib):

```bibtex
@misc{parackal2026crysviz,
  title         = {{CrysViz}: A Portable, Browser-Based Tool for Crystal Structure Visualisation and Analysis},
  author        = {Parackal, Abhijith S. and Bulancea-Lindvall, Oscar and ten Eikelder, Henricus R. A. and Armiento, Rickard and Trybel, Florian},
  year          = {2026},
  eprint        = {2611.41613},
  archivePrefix = {arXiv},
  primaryClass  = {cond-mat.mtrl-sci},
  url           = {https://arxiv.org/abs/2611.41613}
}
```
