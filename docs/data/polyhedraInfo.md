# Polyhedra

Draws coordination polyhedra (e.g. octahedra, tetrahedra) around chosen centre atoms, built from
their nearest bonded neighbours. Toggle per-category colour/opacity and completeness (whether a
polyhedron needs all its corner atoms present to be drawn). Still under active development.

**Colour by** paints every polyhedron by a number computed from its shape: **Bond-length
distortion** (Baur's distortion index), **Bond-angle variance**, **Quadratic elongation**,
**Volume**, **Tilt about a**, **b** or **c**, or **Total rotation**; **Style** keeps the category
colours. A colour bar shows the scale; it is fitted to the data when you choose a property — on a
trajectory over its frames (up to 25, evenly spaced) — (long press the bar for **Auto Range**, or
type the limits). During trajectory playback, relaxations and MD the colours follow every frame.
**Grey the rest** draws the polyhedra the property does not apply to in grey (off: their style
colour); **Edges** colours the edges grey, like the faces (**Property**) or as the style (**Style**). Tilts and the total rotation are measured against **Tilt axes**:
*Automatic* takes, for each polyhedron type, the mean orientation of its octahedra or tetrahedra —
the untilted pseudo-cubic axes in any cell setting, so neighbours tilting in opposite senses get
opposite colours; *Cell axes* uses a, b, c; *Matrix* takes two axes typed as rows in terms of a, b,
c, and the third is their cross product (always right-handed). Changing the axes, or editing the
matrix, fits the colour range again.

**Colour by ▸ Sublattice** colours by where a polyhedron sits instead: polyhedra that share a face
never get the same colour, in as few colours as the crystal allows. The colours are the crystal's
sublattices, found from its own translations, so the cell the file uses does not matter: the
H32 cages of LaH10 get its four fcc sublattices (corner first) in the primitive cell, the
conventional cell and any supercell. Polyhedra with different centre elements (or cage types)
keep separate colours. **Colours** picks the palette: *Two hues* (a dark and a light shade per
hue, so a layer of two sublattices is a checkerboard of one hue), *Earth tones*, *Okabe–Ito*, or one
of the colour maps (Viridis, Batlow, …), sampled to one colour per sublattice. A palette with fewer
colours than the structure needs adds lighter and darker shades instead of repeating one. The
Composition legend (❖, long-press: **Show… ▸ Polyhedra**) lists the sublattices with a symbol of
the polyhedron in each colour, for a figure.
The legend lists each colour with the number of polyhedra on screen in it. Polyhedra sharing
only corners or edges count as apart (a perovskite's octahedra are all one colour).

Click a swatch in the legend to change that colour with the colour picker: the palette becomes
*Custom*, copied from the one you started from, and **Reset** in the picker takes the colour back
to it. Click a name to pick that sublattice (click more names to add them, a picked name again to
drop it): its polyhedra stay in colour, while the rest is drawn light so you see how they sit in
the bulk. A pick is not a selection: nothing glows, and the selection stays as it was. Hovering a
row lights its polyhedra's edges up in cyan (as focus peaking marks what is sharp). **From selection** keeps the polyhedra you selected instead: double-click one in the
view (Shift+double-click adds more, or select atoms to use their polyhedra), then click it; with
nothing selected it says so. It takes the selection as it is: while “Link colors of periodic
copies” is on, a polyhedron stands for all its periodic copies, and a note says how many came
along. **Show all** drops every pick. **The rest** is *Tinted* (each polyhedron's own colour mixed
towards white) or *Grey*, with its own **Faces** and **Lines** opacity (focus regions still apply on
top). The pick stays when the selection is cleared. **Edges** under Sublattice is its own setting,
the style's (black) by default — a property's colouring keeps grey — and *Sublattice colour* draws
each polyhedron's edges in its face colour. A .crysviz session or share link saved with Colour by ▸
Sublattice opens with it: the palette (Custom colours too), the rest, the edges and the pick; one
saved with any other Colour by leaves the window's as it is. The colours and the rest's settings
are also kept in this browser.

A polyhedron's own style wins over every Colour by: a colour, alpha or edge set in the Structure
window (Edit on its row) or in the selection bar is drawn as set, over the sublattice colour, the
light rest or a property's colour map. The Structure window and the selection bar show the colours
and alphas as drawn.

While frames play (a trajectory, a relaxation, an MD run) a polyhedron corner follows its bond: a
corner breaks off only once its bond is longer than the cutoff by the **Bond breaking tolerance**
(Polyhedra window, 10 % by default), and comes back within the cutoff, so a vibrating bond does not
make the polyhedron flicker. A polyhedron that keeps fewer than four corners is not drawn until
they return.
