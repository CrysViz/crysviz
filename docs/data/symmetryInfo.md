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
picked; the tooltip lists the symmetry operations it carries. The chips above each list show or
hide one kind of element; a busy cell (a cubic group has over a hundred axes) starts with its
screw axes, general glides and `-4` points hidden, and says so.

Like the asymmetric unit, the elements are drawn in the **conventional cell**: that is the cell
the glide letters and axis directions are named in, and a primitive cell of a centred lattice
would hold only part of the picture. If the structure on screen is not already in it, switching a
family on first symmetrises it — the same transformation as **Conv. Cell**, added as a new
`sym_conv_` structure in the Files list — and draws the elements on that. They belong to the
structure and tolerance they were found for: switching structure or changing the cell removes
them (the Wyckoff editor's symmetry-preserving strain is followed), and a new tolerance
recomputes them, keeping the families and the symbols you switched on or off. Moving atoms
without changing the cell does not update them yet (the asymmetric unit behaves the same); a new
tolerance recomputes them for the atoms as they are. A structure with no symmetry besides the identity (P1) has nothing
to draw, and the card says so. The vector SVG export includes the elements as editable shapes;
the ray and path tracers leave them out.
