# Atomistic

Energies, forces, relaxations and molecular dynamics with interatomic potentials. Pick a **potential** (NEP, PET-MAD or ASE), then:

- **Relax**: **EFS** computes the energy, forces and stress of the current structure; **Relax** optimises positions and cell towards a target pressure until forces and stress fall below their tolerances (**Stop** ends it after the current step and keeps the steps so far); **Rattle** displaces atoms at random (and optionally strains the cell) to leave a saddle point or test stability.
- **MD**: molecular dynamics at constant temperature (**NVT**) or temperature and pressure (**NPT**), with an optional annealing schedule. The run is recorded as a trajectory and plotted live.

**Memory.** An MD run keeps every saved frame in memory: its positions and forces, about 48 bytes per atom and frame (the velocities only on the last frame, which is all Continue MD needs). A run whose frames would pass the trajectory memory limit (Settings ▸ Memory) asks before it starts: save every n-th step instead (the stride that fits), raise the limit, or run anyway (with `?experimental` on the address, also **keep the frames on disk**). MCP and Python `run_md` refuse such a run with `MEMORY_LIMIT`, naming the save stride that fits. A tab that runs out of memory loses everything in it.

**What a run was run with** is kept on its trajectory: Files ▸ **Parameters** ▸ **Run** lists the settings and outcome of each MD run or relaxation that made it (steps, time step, ensemble, temperature or annealing schedule, thermostat, target pressure and barostat for NPT, potential, the Wyckoff lock, the CrysViz version), with a copy button, and `.crysviz` sessions save it.

**Frames on disk** (experimental: only with `?experimental` on the address). Kept on disk, the frames go to a file in the browser's private file storage on this device as the run saves them (48 bytes per atom and frame), and memory holds only a few hundred bytes per frame (cell, energy, stress) plus the frames looked at last (up to 256 MB). The player reads a frame back from the file when it is shown, which can take a moment the first time. Continue MD goes on in the same file. A `.crysviz` download reads every frame back into one file. With Settings ▸ Storage ▸ Keep structures after reload on, the trajectory is kept by naming its file, so it comes back at once after a reload, however long; otherwise the file is removed when its row is deleted or at the next start. The offer appears when the browser storage has room for the run (it says how much is free).


The **EOS** (Compute from potential), **Order Structure** (Compare Energy) and **phonon mode map** windows compute with the potential chosen here; each says which one it uses.

## ⚠ Check before you trust

All potentials here are machine-learned approximations to DFT (xTB on an ASE server is semi-empirical). **They come with their own errors**, which grow for structures unlike their training data: unusual compositions or coordinations, high pressures or temperatures, defects, surfaces, molecules. Use them to explore, screen and pre-relax. **Check the results that matter (energies, lattice parameters, phase order, barriers, phonons) against DFT before using them in production runs or publications.** The warning saying so in this and the other windows that compute with a potential folds to a small orange **⚠** with its **Collapse** button; click the ⚠ to show it again (Settings ▸ Warnings ▸ **Collapse potential accuracy warning** does the same). The NEP high-pressure warning below always shows in full.

**NEP at high pressure.** NEP89 is not reliable at high pressure. CrysViz warns when NEP is used with a target or computed pressure of 5 GPa or more, and for EOS scans that reach it: for pressures above 5 GPa, PET-MAD models are recommended (and their results need checking against DFT too).

Different models are fitted to different DFT data (PBE, PBEsol, r2SCAN, …) with different energy references: compare energies only within one model.

## The potentials

### NEP (in your browser)

**NEP89**, a general-purpose neuroevolution potential (NEP, from the GPUMD project) covering 89 elements. It is small and fast: up to 15,000 atoms, and the quickest choice for MD on large cells. Of the three it is the least accurate. Nothing leaves your computer.

### PET-MAD (in your browser)

**PET-MAD**, a Point Edge Transformer trained on the MAD dataset (PBEsol, 85 elements), run by mlip.cpp compiled to WebAssembly. Up to 1,000 atoms; nothing leaves your computer.

- **model**: **xs** (17 MB) is fast; **s** (100 MB) is more accurate and slower. **from a link…** adds other PET models: a link to a `.gguf` file, or to a catalogue (a list of models someone hosts, such as PET-MAD-XS models fine-tuned for particular materials), shown with what each was trained for, its DFT reference and how to cite it. **local .gguf** loads a file from your computer. Models download once and are then cached by your browser.
- A fine-tuned model still runs for elements outside its training set; the status line says when the structure has such elements, since results for them are extrapolation.
- **backend**: **cpu**, **webgpu** (the graphics card; fastest in most browsers) or **auto**. **multi-threaded** lets the cpu backend use several cores. Switching it reloads the page, which loses loaded structures, calculations still running and results not downloaded, so CrysViz asks first; **threads** sets how many: **auto** tries all cores, one core and half the cores on the first evaluation of each system size and keeps the fastest; a number leaves cores free for other work.

### ASE (on your machine)

A server you run yourself computes with any ASE calculator on your CPU or GPU, without the in-browser size limits. Install it with `pip install 'crysviz[mace]'` and start it with `crysviz-mlip-server`. Pick **ASE**, check the **server** address and press **Connect**; a server started with several models (`--model A --model B`) shows a **model** menu.

- **MACE** is the default: MACE-MPA-0, or another MACE model by name or file (`--model mace:medium-omat-0`). `--model mace,dispersion=true` adds D3 dispersion, which layered and molecular crystals need.
- **Any other ASE calculator**, by its class or a function that makes one: `--model module:factory` or `--model my_calc.py:make`, with keyword arguments as `,key=value` (`--model ase.calculators.lj:LennardJones,sigma=2.3`). Orb, SevenNet, MatterSim, CHGNet, PET, UMA and the others all work this way, once their package is installed.
- **From Python**: `crysviz.mlip_server.serve(calculator)` serves a calculator you built, and `crysviz.Viewer(calculator=...)` serves it to that window and connects by itself.

**Example servers.** [examples/mlip_servers](https://github.com/CrysViz/crysviz/tree/HEAD/examples/mlip_servers) in the CrysViz repository has a small server for each universal potential (PET-MAD and uPET, MACE, GRACE, NEP89, CHGNet, MatGL, SevenNet, Orb, MatterSim, UMA, DPA, NequIP / Allegro, ALIGNN-FF, xTB), each with its install line, where its model's weights come from (its package downloads them on the first run, or you give a file) and their licence, and a template to serve your own model. Install each in its own Python environment: their packages pin versions the others cannot share. `crysviz-mlip-server --model emt` serves a stand-in without any model, to check the connection first.

The structures you compute are sent to that server, and only there.

## Size limits

The in-browser potentials run as WebAssembly with a fixed memory ceiling, so they refuse structures above a size they cannot evaluate: **NEP** up to 15,000 atoms, **PET-MAD** up to 1,000 atoms. Larger cells can still be built, viewed and played back; for energies, relaxation or MD on them, use a smaller cell or an ASE server.

Click the **i** button in the storage selection panel for more on when data is sent to a server.
