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
hue, so a layer of two sublattices is a checkerboard of one hue), *Earth tones* or *Okabe–Ito*.
The legend lists each colour with the number of polyhedra on screen in it. Polyhedra sharing
only corners or edges count as apart (a perovskite's octahedra are all one colour).

Click a swatch in the legend to change that colour with the colour picker: the palette becomes
*Custom*, copied from the one you started from, and **Reset** in the picker takes the colour back
to it. Click a name to pick that sublattice (click more names to add them, a picked name again to
drop it): the picked polyhedra stay as they are, the rest is drawn light so you see how the picked
ones sit in the bulk. **From selection** picks single polyhedra instead: double-click one in the
view (Shift+double-click adds more, or select atoms to use their polyhedra), then click it; with
nothing selected it says so. **Show all** drops every pick. **The rest** is *Tinted* (each polyhedron's own colour mixed towards white) or
*Grey*, with its own **Faces** and **Lines** opacity (focus regions still apply on top). The pick
belongs to the structure on screen and is not saved; the colours and the rest's settings are kept
in this browser.

While frames play (a trajectory, a relaxation, an MD run) a polyhedron corner follows its bond: a
corner breaks off only once its bond is longer than the cutoff by the **Bond breaking tolerance**
(Polyhedra window, 10 % by default), and comes back within the cutoff, so a vibrating bond does not
make the polyhedron flicker. A polyhedron that keeps fewer than four corners is not drawn until
they return.
