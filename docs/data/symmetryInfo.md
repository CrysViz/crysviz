# Symmetry

Symmetry analysis using the WASM build of [Moyo](https://github.com/spglib/moyo) (from the
developers of spglib), running entirely in your browser — no data is sent anywhere. Detects the
space group and can symmetrize the structure to its conventional or primitive cell. Raise the
tolerance if a slightly distorted structure isn't recognized as symmetric.

The result block reports the Hermann–Mauguin symbol, the Hall symbol, the ITA space-group number
and the protostructure label
`{anonymous formula}_{Pearson}_{space group}_{Wyckoff sites per element}:{elements}`. In the
Wyckoff part the number in front of a letter is how many distinct orbits of that element occupy
that Wyckoff position — not the site multiplicity — and it is always written, including `1`.

The space group and Hall symbol link to the corresponding page on
[symdata.anyterial.se](https://symdata.anyterial.se), opened at its Wyckoff-positions section.

## Symmetry elements

Draws the symmetry elements of the detected space group in the unit cell, as a space-group diagram
does, in three families you switch on separately:

- **Mirror & glide planes** — translucent planes clipped to the cell. A mirror `m` has a solid
  outline; a glide plane (`a`, `b`, `c`, `n`, `d`, the double glide `e`, or a general `g`) has a
  dashed outline (dash-dot for `n`, `e`, `g`, dash-dot-dot for `d`), a different tint, and its
  letter on the plane by its lowest edge. The letter follows the glide vector as the International
  Tables define it: half a cell edge for `a`/`b`/`c`; for a plane normal to a cell axis, half the
  face diagonal for `n` and a quarter of it for `d`; for a diagonal plane such as x,x,z, `n` and
  `d` only for half or a quarter of the body diagonal, (a+b+c)/2 — the (a+b)/2 glide there is a
  `g`, as in P4bm. A plane carrying two glides at once is `e`: a/2 and b/2 (Cmce), or c/2 and
  (a+b)/2 on the diagonal planes of an I cell (I4/mcm, Im-3m).
- **Rotation & screw axes** — lines through the cell, with the usual symbol where each axis leaves
  the cell, facing along it: a lens for 2, a triangle for 3, a square for 4, a hexagon for 6. A
  screw axis nₘ has barbs turning in its screw sense — n/gcd(n, m) of them, so 4₁ has
  four and 4₂ two, 6₁ six, 6₂ three and 6₃ two — and its subscript m written beside the symbol.
  Look down an axis to see its symbol as the tables draw it.
- **Inversion centres & rotoinversions** — a ball at every centre of symmetry (`-1`), and an open
  triangle, square or hexagon at the point of each `-3`, `-4`, `-6` axis. A `-3` point is always a
  centre too; it is listed and drawn once, as the `-3`. Where the `-3` axis only touches the cell
  at its point (a corner of garnet's or diamond's cell), the ball alone is drawn there, counted
  with that `-3`.

**What is drawn first: the symbol.** A cell holds far more elements than can be read at once (a
cubic one, hundreds), so switching a family on starts with **The symbol**: one element for each
part of the space group's *full* Hermann–Mauguin symbol, the copy nearest the cell centre. The
full symbol writes, for each symmetry direction of the crystal system, the axis along it and the
plane across it — Pm-3m in full is P 4/m -3 2/m, rutile's P4₂/mnm is P 4₂/m 2₁/n 2/m, Pmmm is
P 2/m 2/m 2/m — so for SrTiO₃ you see a 4-fold axis along [001] with the mirror across it, the
-3 along [111] (with its 3-fold axis) and a 2-fold axis along [1-10] with its mirror, all through
the middle of the cell. The card shows the symbol part by part, each with its direction: hover a
part to pick its elements out. The symmetry directions are those of the International Tables
(Vol. A, Table 2.1.3.1): [100] [010] [001] for monoclinic (P2₁/c is P 1 2₁/c 1: a `1` means
nothing along that direction) and orthorhombic; [001] [100] [1-10] for tetragonal, trigonal (an
R group in hexagonal axes has the first two) and hexagonal; [001] [111] [1-10] for cubic. P-1
draws its centre nearest the middle; P1 has nothing to draw.

**Along a direction.** Click a part of the symbol to draw everything along its direction instead:
the axes along it and the planes that contain it, every copy in the cell (the planes across it,
the other axes and the inversion centres are left out, and the card says how many). **View down**
then turns the camera to look straight down that direction, keeping the zoom — the picture the
International Tables draw for the group: axes as their symbols, planes as lines (solid for a
mirror, dashed for a glide). Click the part again, or **The symbol**, to go back.

**Everything** draws every element in the cell. Elements are shown on every face and edge of the
cell they meet (an axis on a cell edge is drawn on all four edges). A busy cell (a cubic group has
over a hundred axes) leaves its screw axes, general glides and `-4` points out of Everything, and
the card says so; the symbol and direction views draw them.

The list below names each distinct element once — for example `2₁ ∥ [001] at x=¼, y=0`,
`m ⊥ [010] at y=¼`, `-1 at (0, 0, 0)` — with the number of copies in the cell; an entry that is not
drawn is greyed. Hover an entry to pick its element out in the 3D view (the rest fade), click it
to keep it picked; the tooltip says what the symbol means, gives a glide's vector and lists the
symmetry operations the element carries. The chips above each list show or hide one kind of
element in every view.

**Graphical symbols of symmetry elements** (above the list, open the first time; it stays as you
leave it) — the International Tables' term — first says where the symbols come from: rotation axes,
inversion centres and rotoinversions are drawn as in the International Tables (Vol. A, 2.1.2), screw
axes and glide planes in a simplified 3D form, explained there. It then lists the symbols of the
group in the families you have on, each drawn as in the 3D view, with one line on
what it does — for example `2₁`: twofold screw axis, turn 180° and move ½ along the axis; `c`:
glide plane, mirror and then move ½c; `-4`: fourfold rotoinversion, turn 90° and then invert
through the point. It also says once how to read a screw symbol: nₘ turns by 360°/n and moves m/n
of the lattice repeat, with n/gcd(n, m) barbs sweeping in the screw's sense and the digit m beside
it. The chips and list entries show the same words as tooltips.

**Picking elements.** Each list entry has a box to tick it. In the symbol and direction views a
ticked entry is drawn too — every copy of it in the cell — so ticking is how you add to the
picture. **Show only checked** draws only the ticked entries and hides the rest; switch it off to
go back to the view you had, and **Clear** unticks them all. The family switches and the chips
still apply on top. Ticks survive switching families and chips, carry over to a new tolerance
where the same element is still there, and go when you switch structure.

**Legend in images and videos** (off until you switch it on; remembered) puts a small legend of the
symbols drawn — glyph, symbol and a few words, headed by the space group — on the 3D view. Drag it
where it should sit, and drag its corner handle (shown on hover) to make it bigger or smaller: text,
glyphs and spacing scale together, like the composition legend. A long press opens its menu:
**Transparent background** (glyphs and text straight over the scene; remembered), **Reset size**,
**Reset position**, **Lock** (no dragging or resizing until unlocked) and **Close**. Its size and
place are kept for the session, also when you switch it off and on or change structure. PNG and SVG
exports (as editable shapes and text in an SVG) and videos draw it where it sits and at its size.
It lists only what is drawn, so switching a family, a chip, the view or Show only checked changes
it, and with nothing drawn it is gone. Drag it off the view to remove it (the option switches off with it).

**Which cell.** The elements, like the asymmetric unit, are named in the **conventional cell**:
that is the cell the tables' glide letters and axis directions refer to. If the structure on screen
is not in it — a supercell, a primitive cell of a centred lattice, or the conventional cell with its
axes in another order or its origin elsewhere — the window asks before doing anything, and says
which of these it is (for example "a 2×2×1 supercell of the conventional cell"):

- **Draw in this cell** (elements only) draws the group's elements in the cell on screen, with no
  new structure: a supercell gets every copy of each element in it. Positions and directions in the
  list are in that cell's axes, and the glide letters are still those of the conventional cell
  (the card says so; when the relation to the conventional cell cannot be worked out, the letters
  are read in the cell's own axes and may differ from the tables). The symbol's parts are taken to
  the same cell: a rhombohedral cell's 3-fold axis is its [111], a cell with its axes in another
  order shows each part on the axis it is along there.
- **Make the conventional cell (new row)** symmetrises it — the same transformation as
  **Conv. Cell**, added as a new `sym_conv_` structure in the Files list — and draws on that. The
  asymmetric unit is only defined in the conventional cell, so this is its only way.
- **Cancel** draws nothing (the switch goes back off).

The answer is remembered for that structure for the session (Cancel is not); a structure that
already is its conventional cell is never asked about.

**When the structure changes.** The elements belong to the structure, tolerance and atoms they were
found for. Switching structure or changing the cell removes them (the Wyckoff editor's
symmetry-preserving strain is followed), and a new tolerance recomputes them, keeping the families,
the view (a direction one if the new symbol has that direction), the symbols you switched on or off
and the entries you ticked — also when the new tolerance means a new group. A new structure starts
at the symbol again. When atoms are moved, deleted, added, hidden or shown while the cell stays the same (the
Modify Structure window, Hide mode, a trajectory frame with a fixed cell, an MD or relaxation step),
the symmetry found may no longer be true, so the elements and the asymmetric unit are **hidden** — in
the 3D view, the legend and every export — and each card says "The atoms changed since the symmetry
was found" with a **Recompute** button, which runs the analysis again at the current tolerance for
the atoms as they are and keeps your families, chips, ticks and options where the new result allows.
Nothing is recomputed by itself. If the atoms come back exactly as they were analysed (an undo, or a
trajectory back on the analysed frame) both are drawn again without a click; during playback they
show on that frame only. The Wyckoff editor moves atoms only in ways that keep the symmetry, so its
edits are followed rather than hidden. A structure with no symmetry besides the identity (P1) has nothing
to draw, and the card says so. The vector SVG export includes the elements as editable shapes;
the ray and path tracers leave them out.
