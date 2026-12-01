# EOS Fitting

Fits an equation of state — Birch–Murnaghan of third or second order, or Vinet — to a series of
structures, typically the same cell at several volumes or pressures, relaxed. The data come from one of three places: the
structures you have loaded, a scan computed with a potential, or a P/E/V data file. The fit plots
open in a separate EOS Fit window in the wide dock on the right of the 3D scene; like any window,
they can be dragged out to float or into the left bar. The **A** slider beside a plot's buttons sets the font size of every plot at once, as the size of the tick labels (7–28 px, shown beside it; the other text scales with it; remembered). The ↺ next to it, or a double-click on the **A** or the size, goes back to 11 px. All plots, and the PNGs saved from them, share one font size.
**V vs P** under the P vs V card turns it into volume against pressure (pressure across, volume
up; remembered): its difference plots turn with it, the P difference to the right of the plot and
the reference V difference below it.

## From loaded structures

Fits the structures open in the Files window, read straight from their frames: the volume from
the cell, the energy and the pressure (stress trace / 3, as in the Trajectory plot) from the
file — a VASP OUTCAR or vasprun.xml, a QE output, an extended XYZ with energies and stresses, …

- **Source** *Checked structures* — the rows ticked in the Files window, one point each. **Frame
  of each** picks its frame: *Last* (default; the end point of a relaxation) or *Shown* (the
  frame its step box shows, so a point moves when you step through that row).
- **Source** *Selected trajectory* — every frame of the selected row (a file with 2+ frames),
  for example a volume scan saved as one multi-frame file.

**Fit structures** fits them and opens the plots. From then on the fit follows the Files window:
tick or untick a row and it refits; with *Selected trajectory*, selecting another trajectory
refits to it (a single-frame row leaves the fit as it is, and a trajectory of fewer than 3
frames too, with a warning that it has too few structures). Picking another Source or Frame
refits too. A click on a plot point shows that structure, and the structure on screen is ringed
in both plots. Loading a data file, computing a scan or **Reset fit** stops following.

Frames that carry an energy but no stress give an E–V fit alone; the P vs V card then shows the
pressure that fit implies. A ticked structure with neither an energy nor a stress (a plain
POSCAR) is left out and named. Energies and volumes are per cell, so every point must be the
same cell: structures with different numbers of atoms (a primitive and a conventional cell) are
not fitted, and the window lists which have how many atoms.

## Equation of state

**Equation of state** picks the form every fit uses (the E–V fit, the P–V fit and the reference
fit); switching it refits the data on show.

- *Birch–Murnaghan (3rd order)* — the default; fits E₀, V₀, K₀ and K₀′.
- *Birch–Murnaghan (2nd order)* — K₀′ held at 4: fits E₀, V₀ and K₀ only; the tables and plots
  show K₀′ as "4 (fixed)". For few points or a narrow volume range, where K₀′ is poorly
  determined.
- *Vinet* — fits E₀, V₀, K₀ and K₀′; often the better form under strong compression.

## Checks

Every fit is checked in the background, and the **Checks** list at the top of the results says what
it found; flagged points are marked on the plots (open diamonds) and a jump's volume gap is shaded.

- **Points that do not fit.** Each point is predicted by a fit to all the others (leave-one-out). A
  point that this misses by more than 4× the scatter of that fit (more with few points, so that
  clean data are flagged about once in a hundred sets; never less than 1 meV per atom for energies,
  0.1 GPa for pressures) is flagged — a failed relaxation, or a point of another phase.
  Needs 6 points.
- **A jump: two branches.** Every split between neighbouring volumes is fitted as two EOS branches;
  when two branches predict the points left out far better (4×) than any one smooth curve (the chosen
  form, BM3 or Vinet), the jump is reported
  with the transition pressure — where the two branches' enthalpies cross — and the volume collapse.
  **Fit two branches** shows both branches' fits; **Back to one fit** returns. A relaxation series
  that starts each point from the previous one can stay on a phase past the transition (hysteresis):
  the jump in the points is where the run switched, the enthalpy crossing the equilibrium transition.
  Needs 5 points per branch for P–V data (6 for E–V only).
- **Volume steps.** With pressures, a volume step between neighbours much larger than the material's
  compressibility predicts for the pressure step hints at a jump, even with few points.
- **Parameters.** K₀ not positive or above 500 GPa (diamond is about 440); K₀′ outside 1–12; V₀
  outside the fitted volumes (extrapolated); a curve so soft that the volume shrinks by more than 30 %
  from 0 to 10 GPa; E–V and P–V fits disagreeing on V₀ or K₀ by more than 5 %; a parameter whose
  error is half its value or more.
- **Structures** (a fit of loaded structures): each point's space group is found at three tolerances
  (0.001, 0.01 and 0.1 Å) — a change counts only when it holds at all three, and a group that depends
  on the tolerance is named but not counted — and a step in c/a, b/a or an angle much larger than the
  typical one is reported. **Show in Lattice Analysis** opens Lattice Analysis on the same structures,
  against pressure.

**Ignore warnings** (at the top of the results) keeps the plots clean, e.g. for figures: no flagged
points, no shaded jumps and no branches on the plots, and no Checks list. The checks still run in
the background, and switching it off shows what they found. It lasts for the session.

Up to 150 points the checks run by themselves; with more, **Check for jumps** runs the outlier and
jump checks. The same checks are in Python: `from crysviz.eos import analyze_eos`.

## Copying the results

The **⧉** beside the P-V Fit and E-V Fit headings copies that fit, as the Files window's Parameters
blocks do: a heading line with the equation of state and the number of points, then a
space-separated table, one row per parameter — name, value, error, unit (V₀, K₀, K₀′, E₀, the RMS
error and the largest residual; "fixed" as the error of K₀′ in 2nd-order Birch–Murnaghan). The
numbers are rounded to what an EOS is good for: volumes to 0.01 Å³, K₀ and pressures to 0.01 GPa,
K₀′ to 0.01, energies to 0.1 meV. The two-branch view's **⧉** copies both branches' fits, the
transition pressure and the volume collapse. **Copy all** (under the results) copies everything at
once: what was fitted, both fits, the reference fit, the two branches when a jump was found, and
every point as a V E P table at full precision (with each point's structure last), so the points can
be fitted again elsewhere. A single value still copies, unrounded, with a click on it.

## Compare EOS

**Compare EOS** draws saved EOS on top of the fit shown: every row in the Files window that carries
one (made with **Create EOS trajectory…**, or opened from a .crysviz session) is listed with its
equation of state, atoms and points. Tick a row to draw its points (open circles) and its curve on
both plots in its own colour; the table below lists V₀, K₀, K₀′ and E₀ of the fit shown and of
each ticked one, and its **⧉** copies the table (space-separated, the name last). The row whose
saved EOS *is* the fit shown is tagged **shown** and cannot be ticked: it is drawn once, as the
fit.

- **Volumes and energies** *Per cell* or *Per atom*: per atom divides volumes, energies and E₀/V₀
  by the atoms per cell, so phases with different cells compare directly. It switches to per atom
  by itself when the ticked fits have different numbers of atoms per cell; a choice made by hand
  stays. Per atom needs every fit's atom count (a fit of a data file has none).
- Energies are absolute (as computed), so the lower curve is the more stable phase — this needs
  the same code and settings for all of them.
- **Show ΔH(P)** (off by default) adds a **ΔH vs P** plot: each ticked fit's enthalpy H = E + PV
  minus that of the fit shown, from their E–V fits, in meV per atom (or per cell). Where a line
  crosses zero (◆) that phase becomes the more stable: a transition pressure, also listed in the
  table. A line is solid where both fits are within their points and dotted where one is
  extrapolated; a crossing there is marked * in the table.

## EOS trajectory

**Create EOS trajectory…** (under the fit results) turns a fit of structures — loaded or computed —
into a new row in the Files window: a trajectory of the fitted structures in volume order (frame k is
plotted point k), each with its energy and stress, carrying the fit itself: the equation of state,
the points, both fits with their errors (K₀′ marked fixed for 2nd-order Birch–Murnaghan), and what
each point was, and the reference data shown with it (the P V err points, the "divide by" value,
the file name and their fit). It asks for a name first. **Download ▸ CrysViz** in the Files window
saves the row as a .crysviz session with all of that in it (under the key `eos`, in plain JSON).

Opening such a session restores the trajectory and shows its fit in this window straight away, as
saved, with its reference data (the line under Reference data names them); picking another
equation of state refits its points. Selecting a row with a saved EOS shows its fit again — also
when this window is opened later — unless the window shows a fit of your own (a data file, loaded
structures, a computed scan): that one stays, and the status line offers **Show <row>'s saved EOS**
in one click. **Show saved EOS** (under From loaded structures) brings it back as well. Older CrysViz
versions open the same file as a plain trajectory. A fit of a data file has no structures, so it
cannot become a trajectory.

## From a data file

Drop a table with Volume, Energy and Pressure columns, separated by spaces, tabs, commas (.csv)
or semicolons; Energy or Pressure may be left out (a P–V or an E–V file). A header names the columns,
as the first line or a comment line before the data (`# V E P`, `Volume(A^3) Energy(eV)
Pressure(GPa)`, `V [A^3] P [GPa]`; V/Volume, E/Energy/Etot/TOTEN, P/Pressure, units allowed). The
header is required: a file without one, or whose header names no volume and no energy or pressure
column, is not fitted, and a notice asks for one (columns are never guessed from their values). The
line under the drop zone says which column was taken for what; rows without numbers are skipped and
counted. Its units are set above the drop zone.

A **Reference** file (pressures and volumes to compare with, e.g. from experiment) has P and V
columns and, optionally, an error column, in any order named by a header (`# P V err`; else P V
err in that order).

## Compute from potential

Instead of loading data, **Compute from potential** makes the points: it relaxes the current structure (positions and cell) at **Points** pressures evenly spaced from **P min** to **P max**, with the potential chosen in the Atomistic window, and fits them. Each point's structure is kept as a frame of a new trajectory row, so a click on a plot point shows it.

The potential can be NEP or PET-MAD in the browser, or a model on an **ASE server** (`crysviz-mlip-server`, picked
and connected in the Atomistic window): then every point is computed on that server, on its CPU or GPU, and
the data line names the server and model. MCP and Python do the same with `run_eos` (`potential: "ase"`).

The section names the potential it runs with. ⚠ Machine-learned potentials come with their own errors: check the volumes, bulk modulus and phase order that matter against DFT before using them in production runs. **For pressures above 5 GPa, PET-MAD models are recommended** over NEP: the section warns when P max reaches 5 GPa with NEP (the default P max is 20 GPa).

