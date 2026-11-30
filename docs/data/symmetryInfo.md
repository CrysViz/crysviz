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

Elements are shown on every face and edge of the cell they meet (an axis on a cell edge is drawn
on all four edges). The list below the toggles names each distinct element once — for example
`2₁ ∥ [001] at x=¼, y=0`, `m ⊥ [010] at y=¼`, `-1 at (0, 0, 0)` — with the number of copies in the
cell. Hover an entry to pick its element out in the 3D view (the rest fade), click it to keep it
picked; the tooltip says what the symbol means, gives a glide's vector and lists the symmetry
operations the element carries. The chips above each list show or hide one kind of element; a busy
cell (a cubic group has over a hundred axes) starts with its screw axes, general glides and `-4`
points hidden, and says so.

**What the symbols mean** (above the list, open the first time; it stays as you leave it) lists the
symbols of the group in the families you have on, each drawn as in the 3D view, with one line on
what it does — for example `2₁`: twofold screw axis, turn 180° and move ½ along the axis; `c`:
glide plane, mirror and then move ½c; `-4`: fourfold rotoinversion, turn 90° and then invert
through the point. It also says once how to read a screw symbol: nₘ turns by 360°/n and moves m/n
of the lattice repeat, with n/gcd(n, m) barbs sweeping in the screw's sense and the digit m beside
it. The chips and list entries show the same words as tooltips.

**Picking elements.** Each list entry has a box to tick it. **Show only checked** then draws only
the ticked entries — every copy of each in the cell — and hides the rest; **Show all** draws
everything again, and **Clear** unticks them all. The family switches and the chips still apply on
top. Ticks survive switching families and chips, carry over to a new tolerance where the same
element is still there, and go when you switch structure.

**Legend in images and videos** (off until you switch it on; remembered) puts a small legend of the
symbols drawn — glyph, symbol and a few words, headed by the space group — on the 3D view. Drag it
where it should sit; PNG and SVG exports (as editable shapes and text in an SVG) and videos draw it
there, like the composition legend. It lists only what is drawn, so switching a family, a chip or
Show only checked changes it, and with nothing drawn it is gone. Drag it off the view to remove it
(the option switches off with it).

Like the asymmetric unit, the elements are drawn in the **conventional cell**: that is the cell
the glide letters and axis directions are named in, and a primitive cell of a centred lattice
would hold only part of the picture. If the structure on screen is not already in it, switching a
family on first symmetrises it — the same transformation as **Conv. Cell**, added as a new
`sym_conv_` structure in the Files list — and draws the elements on that. They belong to the
structure and tolerance they were found for: switching structure or changing the cell removes
them (the Wyckoff editor's symmetry-preserving strain is followed), and a new tolerance
recomputes them, keeping the families, the symbols you switched on or off and the entries you
ticked — also when the new tolerance means a new group and so a newly symmetrised cell. Moving atoms
without changing the cell does not update them yet (the asymmetric unit behaves the same); a new
tolerance recomputes them for the atoms as they are. A structure with no symmetry besides the identity (P1) has nothing
to draw, and the card says so. The vector SVG export includes the elements as editable shapes;
the ray and path tracers leave them out.
