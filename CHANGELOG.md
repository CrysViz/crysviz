# Changelog

## 0.12.0

### Highlights

- **Preprint:** CrysViz has a preprint, [arXiv:2611.41613](https://arxiv.org/abs/2611.41613). The README and the About box show how to cite it (BibTeX in `CITATION.bib`) and link the [manual](https://crysviz.github.io/manual/#home).
- **Symmetry elements in 3D:** the Symmetry window draws mirror and glide planes, rotation and screw axes and inversion centres with their standard symbols, with a key that also appears in image and video exports.
- **Video export:** Download ▸ Video… records a 360° turn or a free recording as MP4 or WebM.
- **EOS fitting:** fit an equation of state to a series of relaxations or to a trajectory (Birch–Murnaghan 2nd and 3rd order, Vinet), with checks for bad points and phase changes. Fits can be saved and compared. Also in Python as `crysviz.eos`.
- **Sync camera across tabs** (Visual ▸ Camera): tabs and windows turn and zoom together.
- **ASE server:** `crysviz-mlip-server` runs any ASE calculator (MACE by default) for the Atomistic window. `examples/mlip_servers/` has ready-made servers for the common universal potentials.
- **MCP server:** `crysviz-mcp` lets Claude and other AI assistants work in a CrysViz window you share with them. Every command is also a `crysviz.Viewer` method in Python.
- **Faster PET-MAD:** up to 30× faster in the browser (in a worker, on several cores or on WebGPU), with exact forces. Fine-tuned PET models load from a link.
- **Polyhedra:** much faster on large cells and MD, colour by distortion, volume, tilt or sublattice, shown in the Composition legend, and better at finding corners and cages.
- **Large trajectories:** GB-sized `.xyz` and ASE `.traj` files load and play. MD uses about half the memory, asks before it goes over the memory limit, and records its settings (Files ▸ Parameters ▸ Run).
- **Ray tracing:** less noise, correct shadows for see-through objects, and depth of field that can focus on an atom.
- **Selections:** a click picks the nearest visible object, the selection bar has Atoms, Bonds and Polyhedra tabs, and selections can be saved.
- **Accuracy warnings:** windows that compute with a potential say the results need checking against DFT. NEP warns at 5 GPa and above.

### Other changes

- Examples gallery (*Browse examples →*)
- Histograms: group by Wyckoff site, CIF uncertainties, click a bar to highlight its atoms or bonds
- Atom labels and charges in 3D; CIF uncertainties in Files ▸ Parameters
- Sites with three or more species are shown correctly, and occupancies are saved
- Cut Slab (h k l), a trajectory from a phonon mode, and an Extended XYZ download with all frames
- Camera: lock rotation to an axis, look along a plane's normal, more ground positions
- One font size for all plots; the Trajectory plot has one panel per quantity
- Atomistic window: loading and progress bars, and Stop for relaxations
- Arrows and colour bars: outlines, force arrows scaled by |F|, cleaner ticks
- Search: type `2x2x2` to build a supercell, or `bonds off` to switch a setting
- Faster start-up and about 1.4 MB less to download
- Share links and sessions keep arrows, colour bars, planes and each frame's energy and stress
- The Wyckoff lock moves nearly symmetric structures onto exact positions

### Fixes

- Jana2006 CIF files load
- Apply with an empty supercell field no longer deletes all atoms
- Editing colours or sizes, or measuring, no longer drops the selection highlight
- A second click no longer starts a second relaxation or collapses the Relax or MD panel
- PET-MAD no longer hangs on machines with more than 8 cores
- Force and spin arrows stay on the right atoms during playback
- The axes gizmo lines up with the Structure bar
- Polyhedra: none left over after loading a session, no hatching on shared faces, no cut edges, no picking of hidden atoms
- A saved EOS shows when its row is selected
- Files over ~512 MB load through Python and MCP
- The Modify Structure window no longer overwrites edits made elsewhere
- Changes from scripts and MCP show at once
- CHGCAR and ELFCAR files load in the background, and a WAVECAR adds to a structure's fields instead of replacing them
- An atom changed to another element takes that element's colour, and the change is faster on large structures
- Very fine grids no longer crash the isosurface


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
