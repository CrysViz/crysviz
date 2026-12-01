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

**Show Symmetry Elements** draws the symmetry elements of the detected space group in the unit
cell, as a space-group diagram does (the button then reads **Hide Symmetry Elements**). They come
in three families:

- **Mirror & glide planes** — translucent planes clipped to the cell. Their outlines follow the
  International Tables' line styles (Vol. A, Table 1.4.1), edge by edge: each edge is drawn as the
  Tables draw the plane seen edge-on along it — solid for a mirror `m`; dashed where the glide runs
  along the edge and dotted where it runs along the line of sight (`a`, `b`, `c`, and a general
  `g` by its parts); dash-dot for the diagonal glide `n`; dash-dot-dot for the double glide `e`;
  dash-dot with arrows for the diamond glide `d`, pointing the way whose part along the line of
  sight is positive (arrows both ways, "◄►", on an edge of a primitive cell of an I lattice, where
  the cell leaves that sense open). Looking down a cell axis you see the space-group diagram's lines. A glide
  plane has a different tint, and its
  letter sits on the plane by its lowest edge. The letter follows the glide vector as the International
  Tables define it: half a cell edge for `a`/`b`/`c`; for a plane normal to a cell axis, half the
  face diagonal for `n` and a quarter of it for `d`; for a diagonal plane such as x,x,z, `n` and
  `d` only for half or a quarter of the body diagonal, (a+b+c)/2 — the (a+b)/2 glide there is a
  `g`, as in P4bm. In the cubic groups the Tables' extended symbols (Vol. A, Table 4.3.2.1) name
  the general glides on the planes normal to <110> by their glide components: `g` (½,½,0), `g₁`
  (¼,¼,0), a quarter of the face diagonal, and `g₂` (¼,¼,½), that and half the cell edge in the
  plane — `g` in P-43m, Pm-3m and Pn-3m, `g₂` in F-43m, Fm-3m and Fd-3m, `g₁` in F-43c, Fm-3c and
  Fd-3c; any other general glide stays `g`. A plane carries one letter, its most specific: the
  (½,½,0) glide the Tables also list for F-43m, Fm-3m and Fd-3m lies on their mirrors (it is a
  lattice vector of F), so those planes read `m`. A plane carrying two glides at once is `e`: a/2
  and b/2 (Cmce), or c/2 and (a+b)/2 on the diagonal planes of an I cell (I4/mcm, Im-3m); its
  tooltip gives both glides. In hexagonal and trigonal groups a plane containing the 3-fold axis
  is lettered as in the C-centred
  orthohexagonal cell, as the tables' extended symbols are: `b` for a plane normal to an a axis,
  `a` for one containing an a axis, `n` when half of c is added, `c` for c/2 alone — so every plane
  of a set of equivalent planes carries the same letter (P31m `a`, P3m1 `b`, R-3c `n`). The key and
  the legend give `a` and `b` these meanings only while the letters are read in hexagonal axes: in
  rhombohedral axes (see **Which cell**) they are the plain ½a and ½b of that cell.
- **Rotation & screw axes** — lines through the cell, with the usual symbol where each axis leaves
  the cell, facing along it: a lens for 2, a triangle for 3, a square for 4, a hexagon for 6. A
  screw axis nₘ has barbs turning in its screw sense — n/gcd(n, m) of them, so 4₁ has
  four and 4₂ two, 6₁ six, 6₂ three and 6₃ two — and its subscript m written at the symbol's
  lower right, upright when you look down the axis with **View down** (from either end, and in a
  cell with left-handed axes too).
  The barbs read the same from either end of the axis (a right-handed screw looks right-handed
  from both); the screws without a hand, 2₁, 4₂ and 6₃, sweep clockwise, as in the tables. Look
  down an axis to see its symbol as the tables draw it.
- **Inversion centres & rotoinversions** — as in the Tables (Table 1.4.5): a small open circle at
  every centre of symmetry (`-1`), drawn as a ring that faces you; a filled triangle with an open
  circle at each `-3` point; a square with a lens from corner to corner at each `-4` point; a
  hexagon with a triangle on alternate corners at each `-6` point. A `-3` point is always a
  centre too; it is listed and drawn once, as the `-3` — except where a `-6` sits on the same point
  (a 6/m site), which is listed and drawn as its `-6` and its centre `-1`. Where the `-3` axis only
  touches the cell at its point (a corner of garnet's or diamond's cell), only its open circle is
  drawn there, counted with that `-3`.

**What is drawn first: Representatives.** A cell holds far more elements than can be read at once (a
cubic one, hundreds), so showing them starts with **Representatives**: one element for each
part of the space group's *full* Hermann–Mauguin symbol, the copy nearest the cell centre. The
full symbol writes, for each symmetry direction of the crystal system, the axis along it and the
plane across it — Pm-3m in full is P 4/m -3 2/m, rutile's P4₂/mnm is P 4₂/m 2₁/n 2/m, Pmmm is
P 2/m 2/m 2/m — so for SrTiO₃ you see a 4-fold axis along [001] with the mirror across it, the
-3 along [111] (with its 3-fold axis) and a 2-fold axis along [1-10] with its mirror, all through
the middle of the cell. The card shows the symbol part by part, each with its direction: hover a
part to preview what clicking it draws (lit over the picture, the rest faded). The symmetry directions are those of the International Tables
(Vol. A, Table 2.1.3.1): [100] [010] [001] for monoclinic (P2₁/c is P 1 2₁/c 1: a `1` means
nothing along that direction) and orthorhombic; [001] [100] [1-10] for tetragonal, trigonal (an
R group in hexagonal axes has the first two) and hexagonal; [001] [111] [1-10] for cubic. P-1
draws its centre nearest the middle; P1 has nothing to draw.

**Along a direction.** Click a part of the symbol to draw everything along its direction instead:
the axes along it and the planes that contain it, every copy in the cell (the planes across it,
the other axes and the inversion centres are left out, and the card says how many). **View down**
then turns the camera to look straight down that direction, keeping the zoom — the picture the
International Tables draw for the group: axes as their symbols, planes as lines in the Tables'
styles (solid for a mirror; dashed, dotted, dash-dot or dash-dot-dot for a glide, with arrows for
a `d`). Click the part again, or **Representatives**, to go back.

**Everything** draws every element in the cell. Elements are shown on every face and edge of the
cell they meet (an axis on a cell edge is drawn on all four edges). A busy cell — a family with
more than 60 elements in the cell, as in most cubic groups and some others such as F222, I4/mmm,
R-3m or P6/mmm — starts Everything without its screw axes and `-4` points, except those the full
symbol names (P6₃/mmc keeps its 6₃, Fd-3m its 4₁), and, in a supercell holding that many planes,
without its general glides `g` (`g₁`, `g₂`); the card names them, a tick in the key brings them back, and the
Representatives and direction views always draw them.

**Graphical symbols of symmetry elements** (open the first time; it stays as you leave it) — the
International Tables' term — is also where you choose what is drawn. It says where the symbols come
from: the International Tables (Vol. A, 2.1.2), set in 3D — axes where they leave the cell, plane
outlines drawn edge by edge as the Tables draw a plane seen edge-on. Then, family by family, it lists each
symbol of the group with its tick, its glyph as in the 3D view, a short name and how many of its
elements are drawn of those in the cell. Hover a line for the full meaning — for example `2₁`:
twofold screw axis, turn 180° and move ½ along the axis; `-4`: fourfold rotoinversion, turn 90° and
then invert through the point — and to pick its elements out in 3D. Untick a symbol to hide that
kind in every view; a family's tick switches all its symbols at once (it shows a dash while only
some are on). **How to read screw axes and plane outlines** says once that nₘ turns by 360°/n and
moves m/n of the lattice repeat, with n/gcd(n, m) barbs sweeping in the screw's sense and the digit
m beside it, and how the plane outlines are drawn.

**Pick single elements** (closed until you open it) lists the elements one line per symbol and
direction — for example `n ⊥ [100] x = ¼ ¾`, `2₁ ∥ [001] x, y = ¼, 0 …`, `-1 (0, 0, 0) …` — with
each position in the cell as a small button. Hover a line or a position to pick it out in the 3D
view (the rest fade), click a line to keep it picked; a position's tooltip gives the element in
full, its copies in the cell (an element on a cell face is drawn on both faces), a glide's vector
and the symmetry operations it carries. Lines and positions that are not drawn are greyed. Tick a
line (all its positions) or click single positions to check them: in the Representatives and direction views
a checked element is drawn too — every copy of it in the cell — so checking is how you add to the
picture, and the third view, **Checked**, draws only the checked elements. **Clear** unchecks them
all. The key's ticks still apply on top. Checks carry over to a new tolerance where the same
element is still there, and go when you switch structure.

**Legend in images and videos** (off until you switch it on; remembered) puts a small legend of the
symbols drawn — glyph, symbol and a few words, headed by the space group — on the 3D view. Drag it
where it should sit, and drag its corner handle (shown on hover) to make it bigger or smaller: text,
glyphs and spacing scale together, like the composition legend. A long press opens its menu:
**Transparent background** (glyphs and text straight over the scene; remembered), **Reset size**,
**Reset position**, **Lock** (no dragging or resizing until unlocked) and **Close**. Its size and
place are kept for the session, also when you switch it off and on or change structure. PNG and SVG
exports (as editable shapes and text in an SVG) and videos draw it where it sits and at its size.
It lists only what is drawn, so a tick in the key, the view or a check changes it, and with nothing
drawn it is gone. Drag it off the view to remove it (the option switches off with it).

**Relaxed and rounded structures.** A structure that has its symmetry only within the tolerance —
relaxed atoms a little off their sites, coordinates given to four decimals, a cell slightly strained
but read as the higher group — is drawn with the elements of its symmetrised structure: the exact
group, seen from the structure's own origin, so every copy on a cell face is on both faces and no
plane leaves a sliver along a cell edge. When the structure is off its symmetry by more than float
rounding, the card says so: "Slightly off its exact symmetry (relaxed or rounded): the elements are
drawn for the symmetrised structure, within the tolerance 0.01 Å" — hover it for how far: how much
the symmetry operations miss the atoms, how far they were moved to make them an exact group, how far
the cell is from one its rotations keep exactly. It does so in the conventional cell and with
**Draw in this cell** alike; an exact structure gets no note, and neither does the symmetrised cell
**Make the conventional cell** adds. An origin that really is elsewhere
(the structure shifted on purpose) is kept, exact only in the directions where it is a simple
fraction of the cell; there an element within the tolerance of a face or an edge is drawn on it,
on every face it touches, and a plane thinner or an axis shorter than the tolerance inside the cell
only grazes it and is not drawn.

**Which cell.** The elements, like the asymmetric unit, are named in the **conventional cell**:
that is the cell the tables' glide letters and axis directions refer to. A cell that already is a
conventional cell of its group — the same symbol in its own axes, its elements where the tables put
them — is drawn in straight away, as it is, even when moyo's symmetrised standard cell differs from
it: relaxed atoms a little off their sites, the cell turned in space, a and b swapped (a textbook
Pban), another of the monoclinic cells that keep P2₁/c, any P1 cell. The card says so, and offers
**Make the conventional cell** for that standard cell as a new structure. If the structure on
screen is any other cell — a supercell, a primitive cell of a centred lattice, a cell in
rhombohedral axes, or the conventional cell with its axes in another order or its origin elsewhere —
the window asks before doing anything, and says which of these it is (for example "a 2×2×1
supercell of the conventional cell"; supercells of a conventional cell, or of a cell in
rhombohedral axes, are named by their multiples, "a 2×2×3 supercell", "a 2×1×1 supercell of the
rhombohedral cell"):

- **Draw in this cell** (elements only) draws the group's elements in the cell on screen, with no
  new structure: a supercell gets every copy of each element in it. Positions and directions in the
  list are in that cell's axes. A cell that is the conventional one in another setting (its axes in
  another order or direction, another origin or cell choice — Pbnm for Pnma, say) reads the glide
  letters in its own axes too, so a line reads `b ⊥ [100]` there; an n₁×n₂×n₃ supercell reads
  them as the conventional cell would with the axes on screen (a glide along the b on screen is a
  `b`), and any other cell — a primitive cell of a centred lattice, an orthohexagonal or √2×√2
  cell — keeps the conventional cell's letters. Of the conventional cells the group's own rotations
  turn into each other, it takes the one whose axes line up best with the cell on screen (the most
  of them along the cell axis of the same name), so in a √2×√2×1 cell of a cubic crystal a glide
  along the c on screen is a `c`. An R group in rhombohedral axes, the Tables' other
  description of it, reads the letters they give in those axes: the symbol's letters refer to
  hexagonal axes, so R-3c's `c` glide (½c there) is ½(a+b+c) in rhombohedral axes, an `n`, and the
  glides between are `a`, `b` or `c` (Vol. A, Table 1.3.1). The card says which (when the relation
  to the conventional cell cannot be worked out, the letters are read in the cell's own axes and may
  differ from the tables). The symbol's parts are taken to the same cell: a rhombohedral cell's
  3-fold axis is its [111], a cell with its axes in another order shows each part on the axis it is
  along there. A cell whose lattice cannot hold all of the crystal's symmetry — a supercell with
  unequal multiples along equivalent axes, such as a 2×1×1 cell of a tetragonal crystal — cannot
  show the elements of the rotations it lacks: the card says how many of the group's rotations fit
  it, names the parts of the symbol it lacks (the 4₂ of [001]), marks them, and offers **Make the
  conventional cell**, which draws them all.
- **Make the conventional cell (new row)** symmetrises it — the same transformation as
  **Conv. Cell**, added as a new `sym_conv_` structure in the Files list — and draws on that. The
  asymmetric unit is only defined in moyo's symmetrised standard cell, so this is its only way: it
  asks for every cell that is not that cell, a conventional cell of the group included.
  With the Wyckoff editor on, the new row is locked too, at the same tolerance (as are the
  Conv. Cell and Prim. Cell copies), so you stay in Wyckoff mode.
- **Cancel** draws nothing (the button stays **Show Symmetry Elements**).

The answer is remembered for that structure for the session (Cancel is not); a structure that
already is a conventional cell of its group is never asked about. A cell given with left-handed axes is
named by the crystal's own group, as its elements are: a P3₁21 crystal stays P3₁21, not its
mirror image P3₂21.

**When the structure changes.** The elements belong to the structure, tolerance and atoms they were
found for. Switching structure or changing the cell removes them (the Wyckoff editor's
symmetry-preserving strain is followed), and a new tolerance recomputes them, keeping the view (a
direction one if the new symbol has that direction), the symbols you ticked on or off in the key and
the elements you checked — also when the new tolerance means a new group. A new structure starts
at Representatives again. When atoms are moved, deleted, added, hidden or shown while the cell stays the same (the
Modify Structure window, Hide mode, a trajectory frame with a fixed cell, an MD or relaxation step),
the symmetry found may no longer be true, so the elements and the asymmetric unit are **hidden** — in
the 3D view, the legend and every export — and each card says "The atoms changed since the symmetry
was found" with a **Recompute** button, which runs the analysis again at the current tolerance for
the atoms as they are and keeps your key ticks, checks and options where the new result allows.
Nothing is recomputed by itself. If the atoms come back exactly as they were analysed (an undo, or a
trajectory back on the analysed frame) both are drawn again without a click; during playback they
show on that frame only. The Wyckoff editor moves atoms only in ways that keep the symmetry, so its
edits are followed rather than hidden. A structure with no symmetry besides the identity (P1) has nothing
to draw, and the card says so. The vector SVG export includes the elements as editable shapes;
the ray and path tracers leave them out.
