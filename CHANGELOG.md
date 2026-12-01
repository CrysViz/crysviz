# Changelog

## 0.12.0

### Highlights

- **Citing CrysViz:** a CrysViz preprint is available, [arXiv:2611.41613](https://arxiv.org/abs/2611.41613). The README and the About box show how to cite it, with a BibTeX entry (also in `CITATION.bib`), and link the manual at [crysviz.github.io/manual](https://crysviz.github.io/manual/#home)
- **Symmetry elements in 3D** (Symmetry window): mirror and glide planes, rotation and screw axes, inversion centres and −3/−4/−6 points drawn with the International Tables' symbols and letters (including e, d and the cubic g₁/g₂), as representatives, along one symbol direction, everything, or only the ones you tick; a key with a tick per symbol, and the legend in PNG, SVG and video exports. Supercells, primitive cells and other settings ask whether to draw in this cell or make the conventional cell; relaxed structures are drawn with their exact symmetry. The elements and the asymmetric unit hide with a **Recompute** button once the atoms change
- **Video export:** Download ▸ Video… opens the Showroom, a 360° turn about a chosen axis or a free recording, written as MP4 or WebM with the image export's overlays
- **EOS Fitting for series of relaxations:** fit the rows ticked in the Files window or every frame of a trajectory; Birch–Murnaghan 3rd and 2nd order and Vinet; checks after every fit (outliers, a jump as two branches with the enthalpy crossing, volume steps, unphysical K₀/K₀′, space-group changes) marked on the plots; *Create EOS trajectory* keeps a fit as a row saved in `.crysviz`; **Compare EOS** draws saved fits together with an optional ΔH(P) plot. Data files are read by their header's column names. The fitting code is also `crysviz.eos` in Python
- **One plot font size** for every chart (EOS, Lattice, Phonon, histograms, Trajectory), with a slider on each card
- **MLIP server:** `crysviz-mlip-server` (`pip install 'crysviz[mlip-server]'`) serves any ASE calculator to the Atomistic window, MACE-MPA-0 by default, and energies, relaxations, MD, EOS and phonons all run on it (a server with several models shows a **model** menu); `Viewer(calculator=calc)` serves one from Python and the `connect_ase` command connects to a running server. It replaces `backend/`. `examples/mlip_servers/` has one server per universal potential (PET-MAD/uPET, MACE, GRACE, NEP89, CHGNet, MatGL, SevenNet, Orb, MatterSim, UMA/eSEN, DPA, NequIP/Allegro, ALIGNN-FF, xTB), a template and `check_server.py`
- **MD memory and run records:** MD trajectories take about half the memory, and a run that would exceed the memory limit asks first (save every n-th step, raise the limit, or run anyway). MD and relaxation trajectories record what they were run with (potential, ensemble, temperature, pressure, tolerances, convergence) in a **Run** tab of Files ▸ Parameters, kept in `.crysviz` sessions
- **Polyhedra for large cells and MD:** Fast | Auto | Advanced search (SrTiO3 with 40 000 atoms: 11 s → 0.5 s), polyhedra drawn as one mesh, colour by bond-length distortion, bond-angle variance, quadratic elongation, volume or tilt, polyhedra that follow their atoms during playback, and a **bond breaking tolerance** so thermal vibration no longer makes bonds and polyhedra flicker. The Structure window's Poly tab is grouped by centre element
- **Ray tracing and depth of field:** see-through objects no longer cast solid shadows; the depth-of-field aperture is in Å, the focal plane can be picked on an atom, and **focus peaking** shows the sharp band while a slider is dragged
- **Picking and selections:** the nearest visible object wins (invisible or cut-away atoms are not picked, an opaque polyhedron hides the atoms inside); the selection bar has **Atoms | Bonds | Polyhedra** tabs, and **saved selections** are kept per structure, in sessions and in share links
- **Examples catalogue:** *Browse examples →* opens a gallery of ready-made sessions, with `#example=<id>` links; the View window's step arrows turn by an angle you choose
- **PET-MAD up to 30× faster in the browser:** it runs in a worker, on several cores (a **threads** selector) or on WebGPU, and its forces are now exact
- **Fine-tuned PET models from any link:** *from a link…* takes a `.gguf` file or a catalogue (a hosted list of models with their training elements, DFT reference, licence and citation); downloads are checked, catalogues are kept for offline use, and `tools/pet_catalogue/` turns a model into a catalogue entry
- **Accuracy warnings:** every window that computes with a potential says that machine-learned potentials need checking against DFT; NEP warns when a pressure in play reaches 5 GPa; the Atomistic help page is rewritten
- **Atomistic window:** a loading bar for whichever potential is loading, progress bars for MD and relaxations with the run's status in the window's title bar, and **Stop** for a relaxation (the steps so far are kept)
- **Large trajectories:** columnar loading and playback for trajectories of 10⁵ atoms, GB-sized `.xyz` and ASE `.traj` files, and a trajectory memory limit in Settings
- **Bond Length and Force histograms:** **Group by Wyckoff** (in Wyckoff mode), stacked bins on a numeric axis with readable labels, CIF uncertainties on bond lengths, and a click on a bar highlights those bonds or atoms in 3D
- **Disordered sites:** a site with three or more species shows each at its share in the legend and the inspectors, and site occupancies are kept in `.crysviz` sessions and share links
- **Polyhedra ▸ Colour by ▸ Sublattice:** polyhedra that share a face never share a colour, using the crystal's sublattices (LaH10's H32 cages get the four fcc sublattices in any cell); palettes and colour maps, a colour picker per swatch, pick a sublattice or keep the selected polyhedra with the rest drawn light, tinted or grey; colours set on a polyhedron win; kept in sessions and share links
- **Polyhedra in the Composition legend:** Show ▸ Atoms / Polyhedra / Both, with a flat symbol of each polyhedron's shape and its formula, and **Merge similar colours**
- **Polyhedra on complex structures:** a stricter corner rule (diopside, perovskites, YBCO, LiNbO3) and a new cage finder (B12 in boron and UB12, CaB6, the Si46 clathrate, C60), with cages on the cell boundary drawn at every periodic image
- **Atom labels and charges:** **Aₓ** and **Aˣ⁺** switches in the Structure window and the inspectors label atoms (with Wyckoff orbit names under the lock) and their charges in 3D; the inspectors also show the measurements made in the view
- **CIF uncertainties in Files ▸ Parameters:** lattice vectors, cell parameters, volume and fractional positions carry their propagated uncertainties while *Show CIF Errors* is on
- **Cel shading, arrows and colour bars:** arrows get their own outline (**Outline arrows**) and screen-space outlines are cleaner; a force arrow's length is |F| × the scale, independent of the colour range; colour bars set their range when a structure loads, with rounded ticks that never overlap
- **Trajectory plot:** one panel per quantity (T, E, |F|, P), each with its unit and range; the image export's **Choose region** is remembered for the session
- **Search actions:** type `222` or `2x3x2` to build that supercell, and end a search with *on* or *off* (`bonds off`) to switch a toggle without opening its window
- **Faster start-up:** a progress bar from the first paint, the example structure drawn about 1.3 s sooner, and about 1.4 MB less to download
- **Share links and sessions** keep force and spin arrows, colour bars, crystal planes and each frame's energy and stress; Files ▸ Parameters names the code or potential a structure came from
- **Cleaner ray and path tracing:** see-through atoms, bonds and polyhedra are blended exactly and soft shadows use stratified sampling, so a render has much less grain at the same number of samples
- **Ground position** (Visual window): below the structure, behind the view, a fixed side, or under or over a crystal axis; and a long press on **Reset** offers **Recenter** and **Recenter and fit**
- **MCP server:** `crysviz-mcp` (`pip install 'crysviz[mcp]'`) lets Claude and other MCP clients drive a local CrysViz window shared with the user: load and edit structures, find atoms, bonds, polyhedra and voids, set the view, run MD, relaxations, EOS and ordering as jobs, read symmetry, phonons and fields, export files and get pictures back (see agent_guides/MCP.md)
- MCP shares the window with the user: every result reports what the user changed by hand since the model's last call (`sinceLastCall`); a refused call (structure changed under its atoms, a job running, atoms too close) returns `applied: false` with a reason
- Python for people scripting by hand: every command is a `Viewer` method (`v.find(...)`, `v.set_view(...)`, `v.run_relax(...)`, listed by `dir()`, documented by `help()`); `run_*` methods block until the job ends (`wait=False` to return at once); `v.on("user_changed", ...)` hears the user's hand edits as they happen and `take_user_changes()` always checks the window first; `repr(v)` shows what the window shows and `save_image` displays inline in Jupyter. Guide: agent_guides/Python.md; new examples for polyhedra colours, rings with networkx and a slab
- Python: `Viewer.call(name, **args)` runs any command (snake_case arguments accepted), `Viewer.run_job()` waits for a calculation, `Viewer.set_view()` looks along a, b, c, x, y, z or [u, v, w] with up and zoom, `Viewer.export_structure()` writes CIF, POSCAR, extended XYZ or a CrysViz session; `Viewer.load(..., interactive=False)` loads a CIF without the symmetry dialog
- Symmetry-constrained calculations from MCP and Python: `run_relax`, `run_md` and `run_eos` take `symmetry` and lock the structure with the Wyckoff editor first; the result says whether the group held. `run_eos` reports `fitReliable` with warnings (unconverged points, minimum not bracketed, V0 outside the scan, unphysical B0/B0'). `wait_job` takes `waitS` like the job starters; `get_symmetry` gives counts per Wyckoff letter (`listAtoms` for indices)
- MCP and Python: `save_image` writes SVG too (`format: "svg"`, or a `.svg` path; `vector` for shapes), through the Download Image window's own SVG export; `revert_structure` goes back to the structure as loaded (the Modify Structure window's Revert, without the confirm); `click_control` reports what a click did (windows and dialogs opened, files saved); `get_state` lists windows with refs for `read_window`, and says how the user's selection was made (a click on one atom, or a group)
- The app's Download and Save buttons in a window crysviz-mcp opens save into its export folder (and are reported to the model); `crysviz.Viewer(download_dir=...)` does the same for scripts and raises `file_saved`, while a plain Viewer window keeps its Save dialog
- Wyckoff editor: locking a structure that is only close to symmetric now moves each site onto its exact position, so symmetry-constrained relaxations of such structures work
- README brought up to date (features, installation, Python API, MCP), and the examples rewritten for the current API with new ones for user-edit events, relax + EOS jobs and an MCP quickstart
- **Cut Slab (h k l)** in the Cell & Supercell window: a surface slab along (h k l), N layers thick with vacuum along the normal, as a new row
- Phonons window: **Make trajectory** keeps one period of the selected mode (2 to 200 frames, at the current amplitude) as a new trajectory row to step through or export
- Download menu: **Extended XYZ (all frames)** writes every frame of the row on show for ASE, pymatgen or OVITO
- **Sync camera across tabs** (Visual ▸ Camera): tabs and windows of one browser with sync on turn and zoom together, gliding rather than jumping; the tab you touch leads. **Same view** shows the same angle and zoom in every tab (*Also match pan and rotation centre* for the same structure shown twice); **Same turns** keeps each tab's own angle and zoom and turns them all by as much, for structures set up side by side. *Line up all tabs with this one* brings them back to one view; a status shows how many tabs are linked
- **Camera and planes:** mouse rotation can be locked to an axis from the keyboard (a, b, c, x, y, z, or the view's in-plane and out-of-plane directions); the view can be set along or against a crystal plane's normal; each plane's colour map has its own resolution

### Fixes

- Jana2006 CIF files load
- Apply with an empty supercell field no longer removes every atom
- Colour, opacity and size edits, and the measuring tools, no longer drop the selection's highlight
- Clicking the selected Relax or MD mode again no longer collapses its panel, and two clicks no longer start two relaxations
- PET-MAD no longer hangs on machines that report more than 8 cores
- Stepping through a trajectory draws the force and spin arrows on the right atoms
- The axes gizmo and its a/b/c legend sit on the collapsed Structure bar's centre line instead of riding high above it
- Polyhedra no longer stay on screen after a session switches them off
- See-through polyhedra that share a face no longer show depth-peeling hatching, and wide edges are no longer cut by the faces
- Double-clicking a see-through polyhedron with atoms hidden no longer selects the atom inside
- A row with a saved EOS shows its fit when selected; Compare EOS marks the one shown
- Loading a structure file larger than ~512 MB through the Python launcher or MCP (e.g. a 1 GB CHGCAR) no longer fails
- An open Modify Structure window no longer writes its table back over edits made elsewhere
- A change made by a script or MCP command shows without clicking the window; host-launched windows no longer show the release-note card on every launch
- CHGCAR and ELFCAR files are read in a background worker, with a loading bar
- An atom changed to another element takes that element's default colour
- Changing an atom's element or occupancy is faster on large structures
- A WAVECAR is added to a structure's fields instead of replacing them
- Isosurfaces of very fine grids (e.g. a 300x300x324 CHGCAR) no longer crash: a field too large for the isosurface code is resampled onto a coarser grid


## 0.11.0

### Highlights

- **Search everything:** press Ctrl/⌘+F (or click the search field) to find any window, button or setting by name, including descriptive terms such as *lattice vibrations*.
- **Choose your panels:** new users start with the essential windows; **+ Add panels** brings in the others and **Reset to Essentials** goes back. Opening a feature from the search adds its window automatically.
- **Selection Inspector:** the selected atoms in their own 3D view, with every bond length and angle. **Compare** shows the same values in a second structure (experiment vs DFT, before vs after a relaxation, two trajectory steps), and the neighbour tool grows the selection bond by bond.
- **Asymmetric unit:** the Symmetry window draws the asymmetric unit in the cell, with its own colour and opacity, highlights the atoms inside it, and exports it to SVG.
- **Lattice analysis:** new Lattice Analysis and Lattice Comparison windows, and a **Parameters** tab in the Files window with the lattice, positions and Wyckoff sites ready to copy.
- **Complete Rings & Fragments:** molecules and rings that cross the cell boundary are drawn whole.
- **CIF symmetry and errors:** CIF files load with their symmetry detected, and standard uncertainties are read and can be shown with the values (**Show CIF Errors**).
- **Settings remembered per structure:** atom colours, atom and bond sizes, changed bond lengths, focus regions, field isosurface value/colour/opacity, crystal planes (with their field and colour map), spin and force arrow settings, the supercell and the cell boundary are stored in this browser and come back when the same file is loaded again.
- **Compressed URLs and QR codes:** much more compact share links and QR codes for large structures and custom settings (older links still work).
- **Spins from a VASP INCAR:** load an `INCAR` onto the selected structure to replace its spins with the file's `MAGMOM`.
- **Install as an app:** in Chrome or Edge on desktop, install CrysViz and open structure files straight from the file manager (*Open with* → *CrysViz*), or make it the default app for them.
- **Files list:** full-width names, a list that grows with its rows up to a height set by dragging its bottom edge, column titles that stay in view while scrolling, and drag-and-drop to reorder structures.
- **Stress and pressure:** one convention throughout (compression positive), and the stress tensor and energy are shown after EFS, relaxations and MD.
- **Widget mode:** live trajectory control, cameras linked between widgets, recentring over the control channel, and a leaner start-up.
- **Reload warning:** CrysViz asks before a reload throws away loaded structures.

### Fixes

- Pressure was shown with different units and signs in different places (an OUTCAR showed 10× its pressure, a NEP calculation the wrong sign); all readers and calculators now use one convention.
- Protostructure labels assigned the formula letters in the wrong order for some compositions: C11N4 now reads `A11B4_tP15_111_…:C-N` (was `A4B11_…`).
- VASP 4 POSCAR/CONTCAR files without a line of element names (as written by AFLOW) now open; the elements are taken from the per-atom labels or the title.
- Force and bond-length colour maps stay correct across trajectory frames, relaxations and MD, and the trajectory player's plots work in full screen.
- "Clear local data" in the Settings window now really clears everything: pending saves are cancelled and nothing is written back afterwards (focus regions were re-saved during trajectory playback).
- Bonds now end more closely to the atom surface instead of reaching 20% into the atom.
- Fewer transparency ghosts in large structures: the default number of depth-peeling layers is now 15 (was 10).
- Large structures and fields no longer get cut away depending on camera angle and pan: the orthographic camera is kept outside the structure (loading a big molecule after a small cell used to leave it inside), and the far clipping plane now grows with the scene.
- Focus region fading now applies to the phonon displacement arrows.
- Focus regions are no longer locked to the atoms they were created from; they stay at the specified centre.
- The plane d-parameter slider now moves between the limits of the plane within the cell.
- Dropping a window into the dock no longer clicks whatever is underneath it.
- The Cell window's Reset buttons use the standard reset style, and the "+ Add panels" button no longer shows a missing-character box in some fonts.

## 0.10.0

### Highlights

- **Phonopy support:** load `band.yaml`, `mesh.yaml` or `qpoints.yaml` (plus `total_dos.dat`/`projected_dos.dat` and `phonopy.yaml`) to get the band structure and DOS in a new Phonon Plots window. Click any point to animate that mode on the atoms, with displacement arrows and a suggested supercell for modes away from Γ. Å/Bohr length units are detected automatically. Mode-map energy scans are experimental and only appear when you open the app with `?experimental`.
- **New file formats:** CASTEP `.cell` files and `.geom`/`.md`/`.ts` trajectories (with per-frame energy, forces and stress), SHELX/AIRSS `.res` files (including many structures in one file), and FHI-aims `geometry.in` and `aims.out` (relaxation/MD trajectory, forces, spin moments). File types are now recognised from the file contents, not only the file name.
- **More export formats:** CIF (plain P1, or symmetrised with a tolerance preview), CASTEP `.cell`, FHI-aims `geometry.in`, and Quantum ESPRESSO structural cards you can copy.
- **Focus Regions:** fade everything outside a sphere around selected atoms, a molecule or a defect, with a soft radial edge, exclusions and a "Select inner atoms" action. Bonds, polyhedra, spins, forces and volumetric fields all follow the region, and regions are remembered per structure.
- **Load from online databases:** paste an OPTIMADE structure URL or an Alexandria ID (`agm…`) to fetch the structure directly.
- **Embeddable widget mode** (`?widget=1`): a structure-only view for embedding in other web pages. It includes a compact menu, a conventional/primitive cell switch, bond and polyhedra toggles, a light or dark theme, and an "Open in CrysViz" link.
- **Faster, lighter trajectories:** large multi-frame OUTCARs are read in the background and loaded frame by frame, so they use far less memory. Smooth trajectories play back by moving atoms and bonds in place, and there is a new "max" playback speed.
- **Fields, spins and forces:** volumetric fields, spin arrows and force arrows now repeat across an extended cell boundary. You can type an exact isosurface level. Spin arrows can be scaled automatically and have an arrowhead-length slider.

### Fixes

- Wyckoff mode: the "Add Site" dropdown no longer gets stuck on "free" for some cells (for example NaCl, primitive or conventional).
- POSCAR files with a negative scale factor (a target cell volume) now load with the correct cell, and Cartesian coordinates are scaled together with the lattice.
- WBOIT transparency mode no longer loses anti-aliasing when the scene is fully opaque, and the change from opaque to slightly transparent is smoother.
- Custom atom colours are once again kept after a browser reload.
- Isosurfaces no longer show artifacts at full opacity, and fields render correctly when a supercell is combined with an extended cell boundary.
- Spin and force arrows no longer vanish when zooming in after changing the cell boundary, and magnetic moments from mCIF files load correctly again.
- Playing long trajectories no longer makes memory use grow steadily.

## 0.1.0

Initial public release of CrysViz.
