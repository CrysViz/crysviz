// symmetrySymbols.js
//
// What each symmetry-element symbol looks like and what it means: the one
// source for both. The 3D drawing (SymmetryElementsModule.js) lays these
// glyphs on its axes and planes; the Symmetry card's key, its chip and list
// tooltips (ui/BackendPanel/MoyoWASM.js) and the legend on the scene and in
// exports (ui/SymmetryLegendWidget.js) draw and quote the same definitions,
// so the key cannot drift away from the picture.
//
// Glyphs are 2D, in a frame whose unit is the symbol's circumradius, with y
// up. An axis symbol is the face you see looking down its axis from the
// end it points to; a plane's glyph is a square of the plane seen face on,
// with the outline and glide letter the 3D plane carries.
//
// The shapes are the International Tables' (Vol. A, chapter 1.4 / 2.1.2,
// "Graphical symbols for symmetry elements"), as U. Müller's cryst font draws
// them: -1 a small open circle, -3 a filled triangle with an open circle in
// it, -4 an open square holding a filled lens from corner to corner, -6 an
// open hexagon holding a filled triangle on alternate corners; and a plane's
// outline styled edge by edge as the Tables draw the plane seen edge-on
// (Table 1.4.1, planes normal to the plane of projection: planeEdgeStyles).
//
// Pure: no three.js and no DOM, so node can import it
// (tools/unittest/symmetryelements.test.mjs, symmetryglyphs.test.mjs,
// symmetryedges.test.mjs).

// ---------------------------------------------------------------------------
// Outlines
// ---------------------------------------------------------------------------

/** A regular n-gon of circumradius `radius`, its first vertex at angle `phase`. */
export function polygonPoints(n, radius, phase) {
  const out = [];
  for (let k = 0; k < n; k += 1) {
    const angle = phase + (2 * Math.PI * k) / n;
    out.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
  }
  return out;
}

/** The lens of a 2-fold: two arcs meeting in points on the x axis. */
export function lensPoints(radius) {
  const width = radius * 0.42;
  const out = [];
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const s = 1 - (2 * i) / steps;
    out.push([radius * s, width * (1 - s * s)]);
  }
  for (let i = 1; i < steps; i += 1) {
    const s = -1 + (2 * i) / steps;
    out.push([radius * s, -width * (1 - s * s)]);
  }
  return out;
}

/** The outline of the n-fold symbol: lens for 2, regular polygon otherwise. */
export function symbolOutline(order, radius) {
  if (order === 2) return lensPoints(radius);
  // Square with its edges along the frame (like the cell edges it is drawn
  // between); triangle and hexagon with a vertex along e1.
  return polygonPoints(order, radius, order === 4 ? Math.PI / 4 : 0);
}

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

// The screw symbols are the International Tables' (ITA Vol. A, symbols of
// symmetry axes normal to the plane of projection), as Ulrich Müller's cryst
// font draws them (CTAN fonts/cryst, "cf. International Tables Vol. A"): the
// n-gon with n/gcd(n, m) tails on evenly spaced vertices - 2₁ two (at the
// lens's points), 3₁ and 3₂ three, 4₁ and 4₃ four, 4₂ two on opposite
// corners, 6₁ and 6₅ six, 6₂ and 6₄ three on alternate corners, 6₃ two on
// opposite corners - and nothing inside (a circle is added only for an
// inversion centre on the axis, which is drawn apart here). Seen with the
// axis pointing at the viewer the tails sweep anticlockwise for a
// right-handed screw (3₁, 4₁, 6₁, 6₂) and clockwise for a left-handed one
// (3₂, 4₃, 6₄, 6₅); 2₁, 4₂ and 6₃ have no hand and are drawn clockwise.

/** How many barbs a screw n_m carries: n/gcd(n, m). */
export function barbCount(order, screw) {
  return screw ? order / gcd(order, screw) : 0;
}

/** The screw's hand: +1 right-handed (m < n/2), -1 left-handed (m > n/2), 0 for 2₁, 4₂ and 6₃. */
export function screwHand(order, screw) {
  return screw ? Math.sign(order - 2 * screw) : 0;
}

/**
 * The way a screw's barbs sweep, seen with the axis pointing at the viewer:
 * +1 anticlockwise (right-handed), -1 clockwise (left-handed, and 2₁, 4₂,
 * 6₃, which have no hand, as the tables draw them).
 */
export function screwTurn(order, screw) {
  return screwHand(order, screw) > 0 ? 1 : -1;
}

/**
 * The barbs of a screw symbol n_m, sweeping round in the screw's sense (`turn`
 * +1 anticlockwise about the axis, -1 clockwise), each a triangle wound
 * anticlockwise. n/gcd(n,m) of them, on evenly spaced vertices, so the screws
 * of one order tell apart in 3D: 4₁ 4 barbs, 4₂ 2; 6₁ 6, 6₂ 3, 6₃ 2.
 */
export function screwBarbs(order, screw, radius, turn) {
  const tips = order === 2
    ? [[radius, 0], [-radius, 0]]
    : polygonPoints(order, radius, order === 4 ? Math.PI / 4 : 0);
  const count = barbCount(order, screw);
  const step = tips.length / count;
  const out = [];
  for (let k = 0; k < count; k += 1) {
    const [x, y] = tips[k * step];
    const r = Math.hypot(x, y);
    const rx = x / r;
    const ry = y / r;
    const tx = -ry * turn;
    const ty = rx * turn;
    const tri = [
      [x - 0.3 * radius * rx, y - 0.3 * radius * ry],
      [x + 0.75 * radius * tx + 0.05 * radius * rx, y + 0.75 * radius * ty + 0.05 * radius * ry],
      [x + 0.12 * radius * rx, y + 0.12 * radius * ry],
    ];
    out.push(turn > 0 ? [tri[0], tri[2], tri[1]] : tri);
  }
  return out;
}

/** An axis symbol as convex polygons: its outline and, for a screw, the barbs. */
export function axisSymbolPolygons(order, screw, radius) {
  const glyph = [symbolOutline(order, radius)];
  if (screw) glyph.push(...screwBarbs(order, screw, radius, screwTurn(order, screw)));
  return glyph;
}

/**
 * Points of a circle of `radius` about the origin, anticlockwise from +x:
 * 48, so a corner every 7.5° - one on each corner of a triangle, square or
 * hexagon set on +x, and a hole cut in one is cut along those rays.
 */
export function circlePoints(radius, steps = 48) {
  return polygonPoints(steps, radius, 0);
}

/**
 * Where a ray from the origin at `angle` leaves a contour that is star-shaped
 * about the origin (a convex outline around it, a circle's polygon).
 */
function rayExit(contour, angle) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = Infinity;
  for (let k = 0; k < contour.length; k += 1) {
    const [ax, ay] = contour[k];
    const [bx, by] = contour[(k + 1) % contour.length];
    // t (dx, dy) = a + s (b - a)
    const ex = bx - ax;
    const ey = by - ay;
    const det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-12) continue;
    const t = (ex * ay - ey * ax) / det;
    const s = (dx * ay - dy * ax) / det;
    if (t > 1e-12 && s > -1e-9 && s < 1 + 1e-9) best = Math.min(best, t);
  }
  return [best * dx, best * dy];
}

/**
 * A filled region with a hole - the even-odd fill of [outer, hole], both
 * star-shaped about the origin - cut into convex quads for what can only draw
 * convex polygons (the 3D scene, an export painter). The cuts run along rays
 * through every corner of either contour, so each piece is bounded by one
 * straight stretch of each: convex, wound anticlockwise.
 * @param {number[][][]} shape [outer, hole]; an outline alone (convex) is returned as it is
 * @returns {number[][][]}
 */
export function shapePolygons(shape) {
  const [outer, hole] = shape;
  if (!hole) return [outer];
  const turn = 2 * Math.PI;
  const angles = [...new Set([...outer, ...hole].map(([x, y]) => {
    const a = Math.atan2(y, x);
    return Math.round((a < 0 ? a + turn : a) * 1e9) / 1e9;
  }))].sort((p, q) => p - q);
  return angles.map((a, k) => {
    const b = k + 1 < angles.length ? angles[k + 1] : angles[0] + turn;
    return [rayExit(hole, a), rayExit(outer, a), rayExit(outer, b), rayExit(hole, b)];
  });
}

/** Sizes relative to the axis symbol's circumradius, shared by the scene and the key. */
export const SYMBOL_SIZES = {
  /** a rotoinversion's n-gon */
  rotoinversion: 0.9,
  /** how far in the open n-gon of a -4 or -6 reaches (its inner outline, scaled) */
  rotoinversionInner: 0.78,
  /** -1's open circle: outer and inner radius */
  centre: 0.42,
  centreInner: 0.26,
  /** the open circle in a -3's filled triangle, and the hole cut for it (between the circle's radii) */
  rotoCentre: 0.32,
  rotoCentreInner: 0.2,
  rotoHole: 0.26,
  /** the ball at a -4 or -6 point, which is not a centre of symmetry */
  smallBall: 0.25,
  /** a screw's subscript digit, and where its box starts: right of and below the symbol */
  subscript: 0.75,
  subscriptAt: [1.15, -0.9],
  /** a glide letter on its plane */
  letter: 1.5,
};

/**
 * @typedef {object} PointSymbol
 * @property {number[][][][]} shapes  filled regions with a hole ([outer, hole]; shapePolygons cuts them)
 * @property {number[][][]} polygons  filled convex marks
 * @property {{r: number, inner: number} | null} ring  an open circle, the
 *   centre of symmetry: in 3D it faces the viewer, so it reads as a circle
 *   from every side
 * @property {number} ball  radius of the ball at a -4 or -6 point (not a
 *   centre of symmetry), 0 for none; seen down the axis its lens or triangle
 *   covers it
 */

/**
 * The symbol of an inversion point - -1 (`order` 1) or a rotoinversion -n -
 * for an axis symbol of circumradius `unit`, as the Tables draw it (Vol. A,
 * Table 1.4.5; the cryst font's characters 10, 30, 24/84 and 36): -1 a small
 * open circle; -3 a filled triangle with the open circle of its centre of
 * symmetry; -4 an open square with a filled lens from corner to corner, its
 * 2-fold; -6 an open hexagon with a filled triangle on alternate corners, its
 * 3-fold.
 * @returns {PointSymbol}
 */
export function pointSymbol(order, unit = 1) {
  const S = SYMBOL_SIZES;
  if (order === 1) return { shapes: [], polygons: [], ring: { r: S.centre * unit, inner: S.centreInner * unit }, ball: 0 };
  const radius = S.rotoinversion * unit;
  const outline = symbolOutline(order, radius);
  if (order === 3) {
    return {
      shapes: [[outline, circlePoints(S.rotoHole * unit)]],
      polygons: [],
      ring: { r: S.rotoCentre * unit, inner: S.rotoCentreInner * unit },
      ball: 0,
    };
  }
  const open = [outline, outline.map(([x, y]) => [x * S.rotoinversionInner, y * S.rotoinversionInner])];
  // The square has its corners on the diagonals (edges along the frame), the
  // hexagon on e1 and every 60° from it.
  const mark = order === 4
    ? lensPoints(radius).map(([x, y]) => [(x - y) * Math.SQRT1_2, (x + y) * Math.SQRT1_2])
    : polygonPoints(3, radius, 0);
  return { shapes: [open], polygons: [mark], ring: null, ball: S.smallBall * unit };
}

/** Where the subscript's box starts (bottom-left), for a symbol of `radius`. */
export function subscriptOrigin(radius) {
  const h = SYMBOL_SIZES.subscript * radius;
  return [radius * SYMBOL_SIZES.subscriptAt[0], radius * SYMBOL_SIZES.subscriptAt[1] - h * 0.55];
}

// ---------------------------------------------------------------------------
// Plane outlines: the line styles of ITA Vol. A, Table 1.4.1
// ---------------------------------------------------------------------------

// The Tables draw a plane normal to the plane of projection as a line whose
// style says how it glides, read against that projection: solid for a
// mirror; dashed for a glide of half the lattice vector along the line;
// dotted for half the one normal to the projection plane; dash-dot for the
// diagonal glide n, one glide with both parts; dash-dot with arrows for the
// diamond glide d, a quarter of each, the arrows pointing along the line the
// way whose normal part is positive; dash-dot-dot for the double glide e, two
// glides, one along the line and one normal to the projection plane. So the
// style belongs to the plane AND the view: a c-glide plane normal to a is
// dashed seen down b (its line runs along c) and dotted seen down c. In 3D a
// plane is seen edge-on along each edge of its outline in turn, and each edge
// gets the style the Tables give the plane seen that way (planeEdgeStyles):
// looking down a cell axis, the planes through it read as in the space-group
// diagrams.
//
// "Lattice vector" is the lattice's, not the cell's: the glides of one plane
// are a coset g + L of L, the lattice vectors lying in the plane - centrings
// included, and in a primitive cell of a centred lattice vectors no two edges
// of the outline span - and each row of the Table asks something of that
// coset (glideView). Read against the edges instead, an e plane of Fm-3m
// drawn in its primitive cell came out dash-dot-dot on every edge.

/** The styles an outline edge can take. */
export const LINE_STYLES = /** @type {const} */ (['solid', 'dashed', 'dotted', 'dash-dot', 'dash-dot-dot']);

/**
 * The repeat of a line style, [dash, gap, dash, gap, ...] in units of `dash`
 * (a dot is a quarter dash); null for a solid line.
 * @param {string} style one of LINE_STYLES
 */
export function linePattern(style, dash) {
  const gap = dash * 0.7;
  const dot = dash * 0.25;
  switch (style) {
    case 'dashed': return [dash, gap];
    case 'dotted': return [dot, gap * 0.6];
    case 'dash-dot': return [dash, gap * 0.7, dot, gap * 0.7];
    case 'dash-dot-dot': return [dash, gap * 0.6, dot, gap * 0.6, dot, gap * 0.6];
    default: return null;
  }
}

/**
 * The style a glide letter's outline takes on its commonest edges (the key's
 * line in the Tables). g₁ glides half the lattice step along a face diagonal
 * of an F lattice, dashed like a; g₂ that and half the step at right angles,
 * dash-dot like n.
 */
const LETTER_STYLE = {
  m: 'solid', a: 'dashed', b: 'dashed', c: 'dashed', g: 'dashed', g_1: 'dashed', g_2: 'dash-dot',
  n: 'dash-dot', d: 'dash-dot', e: 'dash-dot-dot',
};

/** The line style of a glide letter seen with its glide along the line: Table 1.4.1's row for it. */
export function letterLineStyle(letter) {
  return LETTER_STYLE[letter] ?? 'solid';
}

/**
 * The dash pattern of a glide letter's outline as Table 1.4.1 draws it (its
 * glide along the line), or of a style named outright; see linePattern.
 */
export function dashPattern(letterOrStyle, dash) {
  return linePattern(LINE_STYLES.includes(letterOrStyle) ? letterOrStyle : letterLineStyle(letterOrStyle), dash);
}

/**
 * Where the marks of `pattern` ([dash, gap, dash, gap, ...], repeated) fall
 * along a line of `length`, centred on it: [[from, to, k], ...], k the mark's
 * index in the pattern (0 the dash, 2 and 4 the dots of a dash-dot line).
 * Whole repeats and one more dash, so the line starts and ends with a dash
 * and reads the same from either end: a plane's opposite edges, seen
 * edge-on, fall on one line and their marks on each other, not in each
 * other's gaps.
 */
export function dashIntervals(length, pattern) {
  if (!(length > 1e-9)) return [];
  const period = pattern.reduce((a, b) => a + b, 0);
  const count = Math.max(0, Math.floor((length - pattern[0]) / period));
  let at = (length - (count * period + pattern[0])) / 2;
  if (at < 0) return [[0, length, 0]];
  const out = [];
  for (let i = 0; i <= count; i += 1) {
    for (let k = 0; k < (i < count ? pattern.length : 1); k += 2) {
      out.push([at, at + pattern[k], k]);
      at += pattern[k] + pattern[k + 1];
    }
  }
  return out;
}

/**
 * The marks of one outline edge of `length` in `style`: `strokes` [[from,
 * to]] to draw as line, and for a d (`arrow` +1 towards the edge's end, -1
 * towards its start, 2 both ways) `arrows` [[base, tip]], dashes drawn as
 * arrowheads pointing that way instead - every third dash counted out from
 * the middle one (the middle two of an even count), as the Tables' "–·–·◄·–"
 * puts one now and then along the line; the same dashes from either end.
 * Both ways, a dash is two heads back to back from its middle ("◄►").
 */
export function edgeMarks(length, style, dash, arrow = 0) {
  const pattern = linePattern(style, dash);
  if (!pattern) return { strokes: length > 1e-9 ? [[0, length]] : [], arrows: [] };
  const marks = dashIntervals(length, pattern);
  const dashes = marks.filter((m) => m[2] === 0);
  const n = dashes.length;
  const middle = Math.floor((n - 1) / 2);
  const isArrow = new Set(arrow ? dashes.filter((_, i) => (middle - Math.min(i, n - 1 - i)) % 3 === 0) : []);
  /** @type {number[][]} */
  const heads = [];
  for (const [from, to] of isArrow) {
    if (arrow === 2) heads.push([(from + to) / 2, to], [(from + to) / 2, from]);
    else heads.push(arrow > 0 ? [from, to] : [to, from]);
  }
  return {
    strokes: marks.filter((m) => !isArrow.has(m)).map(([from, to]) => [from, to]),
    arrows: heads,
  };
}

const dotProduct = (u, v) => u.reduce((s, x, i) => s + x * v[i], 0);
const crossProduct = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Whether x is a whole number, as near as glides and centrings are known (1e-4 of a cell edge). */
const whole = (x) => Math.abs(x - Math.round(x)) < 1e-4;

/** A vector of the plane's own frame (the key's tile, 2D) as a 3D one, z = 0. */
const lift = (v) => (v.length === 2 ? [v[0], v[1], 0] : v);

/**
 * The smallest integer vector along a fractional direction (an outline
 * edge's: it runs along a lattice row), or the direction itself if it is no
 * small one.
 */
export function latticeDirection(v) {
  const m = Math.max(...v.map(Math.abs));
  if (!(m > 1e-12)) return v.map(() => 0);
  const unit = v.map((x) => x / m);
  for (let k = 1; k <= 24; k += 1) {
    if (unit.every((x) => Math.abs(x * k - Math.round(x * k)) < 1e-4)) return unit.map((x) => Math.round(x * k) + 0);
  }
  return unit;
}

/** +1 if the first non-zero component of `v` is positive, else -1: the sense the Tables count "up" along. */
function positiveSign(v) {
  return (v.find((x) => Math.abs(x) > 1e-9) ?? 0) < 0 ? -1 : 1;
}

// --- lattice vectors in a plane ------------------------------------------------

/** [g, x, y] with a x + b y = g = gcd(a, b) >= 0, for integers a and b. */
function extendedGcd(a, b) {
  let [r, rNext, s, sNext, t, tNext] = [a, b, 1, 0, 0, 1];
  while (rNext !== 0) {
    const q = Math.trunc(r / rNext);
    [r, rNext] = [rNext, r - q * rNext];
    [s, sNext] = [sNext, s - q * sNext];
    [t, tNext] = [tNext, t - q * tNext];
  }
  return r < 0 ? [-r, -s, -t] : [r, s, t];
}

/** The least n <= 1000 that makes n x whole, 0 if none does: x is no lattice fraction. */
function denominator(x) {
  for (let n = 1; n <= 1000; n += 1) {
    if (Math.abs(n * x - Math.round(n * x)) < 1e-6) return n;
  }
  return 0;
}

/**
 * A basis of the lattice that integer rows span: Euclid's steps down each
 * column in turn (row echelon form).
 */
function integerBasis(rows) {
  const left = rows.map((r) => [...r]).filter((r) => r.some((x) => x !== 0));
  const basis = [];
  for (let col = 0; col < 3 && left.length; col += 1) {
    for (;;) {
      const live = left.filter((r) => r[col] !== 0).sort((p, q) => Math.abs(p[col]) - Math.abs(q[col]));
      if (live.length < 2) break;
      const [pivot, ...rest] = live;
      for (const r of rest) {
        const f = Math.trunc(r[col] / pivot[col]);
        for (let i = 0; i < 3; i += 1) r[i] -= f * pivot[i];
      }
    }
    const at = left.findIndex((r) => r[col] !== 0);
    if (at >= 0) basis.push(left.splice(at, 1)[0]);
  }
  return basis;
}

/**
 * A 2D basis Lagrange-reduced: the shortest vector, then the shortest independent one.
 * @param {number[][]} basis
 */
function reducedBasis(basis) {
  let [p, q] = basis;
  for (;;) {
    if (dotProduct(q, q) < dotProduct(p, p)) [p, q] = [q, p];
    const m = Math.round(dotProduct(p, q) / dotProduct(p, p));
    if (m === 0) return [p, q];
    q = q.map((x, i) => x - m * p[i]);
  }
}

/**
 * The lattice vectors in a plane h . x = const (h a primitive integer row):
 * the integer ones, the cell's centrings that lie in it, and `known`, vectors
 * in it already known to be lattice vectors - as a reduced basis, or null
 * where h is no primitive integer row.
 * @param {number[]} h
 * @param {number[][]} centrings the cell's, fractional
 * @param {number[][]} known
 * @returns {number[][] | null}
 */
function planeLattice(h, centrings, known) {
  const [g01, a0, a1] = extendedGcd(h[0], h[1]);
  const [g, b01, b2] = extendedGcd(g01, h[2]);
  if (g !== 1) return null;
  // An integer step with h . e = 1: c - (h . c) e is c brought into the
  // plane through the origin, for a centring c that lies in a parallel one.
  const e = [b01 * a0, b01 * a1, b2];
  // h × the cell axes span the integer vectors in the plane (h primitive).
  const vectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => crossProduct(h, axis));
  for (const c of centrings) {
    const k = dotProduct(h, c);
    if (whole(k)) vectors.push(c.map((x, i) => x - Math.round(k) * e[i]));
  }
  for (const v of known) if (Math.abs(dotProduct(h, v)) < 1e-6) vectors.push(v);
  // Exact: every vector times a common denominator is an integer row.
  let scale = 1;
  const rows = [];
  for (const v of vectors) {
    const denominators = v.map(denominator);
    if (denominators.includes(0)) continue;
    const next = denominators.reduce((s, n) => (s * n) / gcd(s, n), scale);
    if (next > 1e6) continue;
    scale = next;
    rows.push(v);
  }
  const basis = integerBasis(rows.map((v) => v.map((x) => Math.round(x * scale))));
  return basis.length === 2 ? reducedBasis(basis.map((r) => r.map((x) => x / scale))) : null;
}

/**
 * The coordinates of `v` (in the plane) in the basis [p, q].
 * @param {number[][]} basis
 * @param {number[]} v
 */
function planeCoordinates(basis, v) {
  const [p, q] = basis;
  const pp = dotProduct(p, p);
  const pq = dotProduct(p, q);
  const qq = dotProduct(q, q);
  const vp = dotProduct(v, p);
  const vq = dotProduct(v, q);
  const det = pp * qq - pq * pq;
  return [(vp * qq - vq * pq) / det, (vq * pp - vp * pq) / det];
}

/**
 * The shortest lattice vector along plane coordinates [x, y], the same way:
 * a coprime integer pair, or null if [x, y] runs along no lattice row.
 * @param {number[]} coordinates
 */
function latticeStep(coordinates) {
  const [x, y] = coordinates;
  const m = Math.max(Math.abs(x), Math.abs(y));
  if (!(m > 1e-9)) return null;
  for (let k = 1; k <= 1000; k += 1) {
    const a = (x / m) * k;
    const b = (y / m) * k;
    if (Math.abs(a - Math.round(a)) < 1e-6 && Math.abs(b - Math.round(b)) < 1e-6) {
      return [Math.round(a) + 0, Math.round(b) + 0];
    }
  }
  return null;
}

/**
 * A glide plane read against its lattice: a basis of the lattice vectors in
 * it, and the coordinates of its glide there. Its glides are that glide plus
 * any of them; so are `glides`, the ones it was handed (two for e), and
 * twice a glide is a lattice vector (the operation squared): both go into
 * the lattice as known vectors.
 * @param {number[]} normal primitive integer row h of the plane h . x = d
 * @param {number[][]} glides non-zero, fractional
 * @param {number[][]} centrings the cell's
 */
function glidePlane(normal, glides, centrings) {
  const g = glides[0];
  const known = [g.map((x) => 2 * x), ...glides.slice(1).map((o) => o.map((x, i) => x - g[i]))];
  const basis = planeLattice(normal, centrings, known);
  return basis && { basis, glide: planeCoordinates(basis, g) };
}

/**
 * How Table 1.4.1 draws a plane seen edge-on along `along`, looking down
 * `across` (both lattice directions in it): what its coset of glides holds,
 * in units of l and v, the shortest lattice vectors along the line and along
 * the view (v counted up `across`, in its positive sense):
 *   0             solid - no glide, a mirror
 *   ½l and ½v     dash-dot-dot - two glides, one along the line and one
 *                 along the view (e)
 *   ½l            dashed
 *   ½v            dotted
 *   neither       dash-dot - one glide with both parts (n, and a general g);
 *                 with arrows where it holds ¼l ± ¼v (d), pointing along +l
 *                 or -l, the way whose part along v is positive
 * A coset that meets the line along l holds ½l (twice a glide is a lattice
 * vector), so "holds ½l" is det(g, l) whole in the lattice's coordinates.
 * Twice ¼l ± ¼v is a lattice vector and ½v is none, so ¼l + ¼v and ¼l - ¼v
 * are never both glides: the arrow's sense is the coset's. Where a d plane
 * holds neither - every glide ½l ± ½v, seen across a primitive cell of an I
 * lattice - both ways along the line have a glide whose part along v is
 * positive, so the sense is open there: arrows both ways (2), so the line
 * still reads as a d and not as an n. Arrows only for a d (`diamond` true),
 * or for any plane if null (one sense only); never if false.
 * @returns {{style: string, arrow: number} | null} null where a direction
 *   runs along no lattice row
 */
function glideView(plane, along, across, diamond) {
  const l = latticeStep(planeCoordinates(plane.basis, along));
  const step = latticeStep(planeCoordinates(plane.basis, across));
  if (!l || !step) return null;
  const v = step.map((x) => x * positiveSign(across));
  const [gx, gy] = plane.glide;
  if (whole(gx) && whole(gy)) return { style: 'solid', arrow: 0 };
  /** Whether the coset meets the line along the lattice step `s`: det(g, s) whole. */
  const meets = (/** @type {number[]} */ s) => whole(gx * s[1] - gy * s[0]);
  const onLine = meets(l);
  const onView = meets(v);
  if (onLine && onView) return { style: 'dash-dot-dot', arrow: 0 };
  if (onLine) return { style: 'dashed', arrow: 0 };
  if (onView) return { style: 'dotted', arrow: 0 };
  let arrow = 0;
  if (diamond !== false) {
    for (const sense of [1, -1]) {
      if (whole(gx - (l[0] + sense * v[0]) / 4) && whole(gy - (l[1] + sense * v[1]) / 4)) arrow = sense;
    }
    if (diamond === true && !arrow) arrow = 2;
  }
  return { style: 'dash-dot', arrow };
}

const isGlide = (g) => g.some((x) => Math.abs(x) > 1e-6);

/**
 * How the Tables draw a plane seen edge-on along `along`, looking down
 * `across` (Table 1.4.1; glideView): the plane is the one through both, its
 * glides `glides` (fractional, as the directions are) modulo its lattice
 * vectors - the cell's integer ones and the `centrings` in it.
 * @param {number[][]} glides the plane's (one, or two for e; none for a mirror)
 * @param {number[]} along
 * @param {number[]} across
 * @param {boolean | null} [diamond] whether the plane is a d (glideView)
 * @param {number[][] | null} [centrings] the cell's centring vectors (none: primitive)
 * @returns {{style: string, arrow: number}}
 */
export function edgeLineStyle(glides, along, across, diamond = null, centrings = null) {
  const real = glides.map(lift).filter(isGlide);
  if (!real.length) return { style: 'solid', arrow: 0 };
  const normal = latticeDirection(crossProduct(lift(along), lift(across)));
  const plane = glidePlane(normal, real, centrings ?? []);
  return (plane && glideView(plane, lift(along), lift(across), diamond)) ?? { style: letterLineStyle('n'), arrow: 0 };
}

/**
 * The normal of an outline, as a primitive integer row: from its two edges
 * most nearly at right angles (in fractional axes); null if they are not
 * lattice rows.
 */
function outlineNormal(dirs) {
  let best = null;
  let size = 1e-9;
  dirs.forEach((p, i) => dirs.slice(i + 1).forEach((q) => {
    const c = crossProduct(p, q);
    const s = Math.hypot(...c);
    if (s > size) { size = s; best = c; }
  }));
  const h = best && latticeDirection(best);
  return h && h.every(Number.isInteger) ? h : null;
}

/**
 * Each edge of a plane's outline styled as the Tables draw the plane seen
 * edge-on along that edge (glideView), looking down the outline's other
 * edge direction most nearly at right angles to it: for a parallelogram the
 * neighbouring edges, for a plane through a cell axis that axis, as the
 * space-group diagrams look down c.
 * @param {number[][]} polygon the outline's vertices, fractional, in order
 *   (2D for a plane drawn in its own frame, the key's tile)
 * @param {number[][]} glides the plane's glide vectors, fractional (none or a zero one for a mirror)
 * @param {number[][]} [lattice] row-major cell vectors, to judge right angles (fractional axes if left out)
 * @param {boolean | null} [diamond] whether the plane is a d (glideView)
 * @param {{centrings?: number[][] | null, normal?: number[] | null}} [options]
 *   centrings: the cell's centring vectors (elementCentrings; none: the cell
 *   is primitive); normal: the plane's h, if known (else from the outline)
 * @returns {Array<{style: string, arrow: number}>} per edge k, from vertex k to k+1
 */
export function planeEdgeStyles(polygon, glides, lattice = null, diamond = null, { centrings = null, normal = null } = {}) {
  const n = polygon.length;
  const corners = polygon.map(lift);
  const dirs = corners.map((p, k) => latticeDirection(corners[(k + 1) % n].map((x, i) => x - p[i])));
  const real = glides.map(lift).filter(isGlide);
  if (!real.length) return dirs.map(() => ({ style: 'solid', arrow: 0 }));
  const cart = (v) => (lattice ? [0, 1, 2].map((j) => v.reduce((s, x, i) => s + x * lattice[i][j], 0)) : v);
  const unit = (v) => {
    const c = cart(v);
    const len = Math.hypot(...c);
    return len > 1e-12 ? c.map((x) => x / len) : c;
  };
  const units = dirs.map(unit);
  const h = normal ?? outlineNormal(dirs);
  const plane = h && glidePlane(h, real, centrings ?? []);
  return dirs.map((along, k) => {
    let across = null;
    let best = 1 - 1e-6;
    units.forEach((u, j) => {
      const cos = Math.abs(dotProduct(u, units[k]));
      if (cos < best) { best = cos; across = dirs[j]; }
    });
    return (across && plane && glideView(plane, along, across, diamond)) ?? { style: 'dash-dot', arrow: 0 };
  });
}

/**
 * An operation in the xyz form symmetryElements.js lists them in ("-y+1/2,x,
 * z+1/4"): {W (row-major, flat), w}, or null if it is not one, or if a
 * translation is written as a decimal - only an exact fraction is trusted.
 */
function parseOperation(text) {
  const parts = String(text).replace(/\s+/g, '').split(',');
  if (parts.length !== 3) return null;
  const W = [];
  const w = [];
  for (const part of parts) {
    const row = [0, 0, 0];
    let shift = 0;
    for (const term of part.match(/[+-]?[^+-]+/g) ?? []) {
      const m = term.match(/^([+-]?)(\d+(?:\/\d+)?)?([xyz])?$/);
      if (!m || !(m[2] || m[3])) return null;
      const [num, den] = (m[2] ?? '1').split('/').map(Number);
      const value = (m[1] === '-' ? -num : num) / (den ?? 1);
      if (m[3]) row['xyz'.indexOf(m[3])] += value;
      else shift += value;
    }
    W.push(...row);
    w.push(shift);
  }
  return { W, w };
}

/**
 * The cell's centring vectors - its lattice translations modulo the cell,
 * [0, 0, 0] first, and alone for a primitive cell - as its symmetry elements
 * (ui/BackendPanel/symmetryElements.js) prove them, for planeEdgeStyles:
 * each element is one or more operations x -> W x + w of the group, and two
 * operations with the same W differ by a lattice translation; a plane's
 * operation squared is the translation 2g, g its glide, and two glides of
 * one plane differ by one. So the group these generate (modulo 1) is never
 * more than the cell's. It is all of it wherever each centring takes some
 * element to one the cell's integer translations do not - a 2 to a 2₁, a
 * plane to one in between - always, where there is a point (-1, -3, -4,
 * -6): any translation moves a point.
 *
 * The operations are the ones each element lists (where every translation
 * is written as a fraction), and a plane's and a centre's own, from their
 * numbers: the reflection I - 2 u h / (h . u) through h . x = d, u its
 * normal direction, with w = g + 2 d u / (h . u); -1 with w = 2p.
 * @param {any[]} elements
 * @returns {number[][]}
 */
export function elementCentrings(elements) {
  const generators = [];
  /** @type {Map<string, number[]>} the first translation seen with each W */
  const first = new Map();
  const operation = (W, w) => {
    const key = W.join(',');
    const seen = first.get(key);
    if (seen) generators.push(w.map((x, i) => x - seen[i]));
    else first.set(key, w);
  };
  for (const e of elements ?? []) {
    for (const text of e.operations ?? []) {
      const op = parseOperation(text);
      if (op) operation(op.W, op.w);
    }
    if (e.family === 'planes') {
      const g = e.glide ?? [0, 0, 0];
      if (e.kind !== 'mirror') {
        const glides = e.glides?.length ? e.glides : [g];
        generators.push(glides[0].map((x) => 2 * x), ...glides.slice(1).map((o) => o.map((x, i) => x - glides[0][i])));
      }
      const u = e.direction;
      const h = e.plane?.h;
      const hu = u && h ? dotProduct(h, u) : 0;
      if (!(Math.abs(hu) > 1e-9)) continue;
      const W = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) - (2 * u[i] * h[j]) / hu));
      if (W.every((x) => Math.abs(x - Math.round(x)) < 1e-9)) {
        operation(W.map((x) => Math.round(x) + 0), g.map((x, i) => x + (2 * e.plane.d * u[i]) / hu));
      }
    } else if (e.point && (e.symbol === '-1' || (e.symbol === '-3' && e.centre))) {
      operation([-1, 0, 0, 0, -1, 0, 0, 0, -1], e.point.map((x) => 2 * x));
    }
  }
  return translationGroup(generators);
}

/** The translations modulo 1 that `generators` generate, in [0, 1); none that is no lattice fraction. */
function translationGroup(generators) {
  const wrap = (v) => v.map((x) => {
    const r = x - Math.floor(x);
    return r > 1 - 1e-6 ? 0 : r;
  });
  const key = (v) => v.map((x) => Math.round(x * 1e6) % 1e6).join(',');
  const out = [[0, 0, 0]];
  const seen = new Set([key(out[0])]);
  for (const raw of generators) {
    const step = wrap(raw);
    if (seen.has(key(step)) || !step.every((x) => denominator(x))) continue;
    // The group so far plus every multiple of the step: each member and
    // each one added since, plus the step once more.
    for (let i = 0; i < out.length && out.length < 4096; i += 1) {
      const next = wrap(out[i].map((x, k) => x + step[k]));
      if (!seen.has(key(next))) {
        seen.add(key(next));
        out.push(next);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Letters: a small stroke font for the glide letters and screw subscripts
// ---------------------------------------------------------------------------

/** Points of an ellipse arc (degrees, anticlockwise from +x). */
function arc(cx, cy, rx, ry, from, to, steps = 10) {
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return out;
}

// Strokes in a box 0.6 wide, baseline 0, x-height 0.62, cap height 1.
const BOWL = (from, to) => arc(0.3, 0.31, 0.26, 0.31, from, to, 14);
const STROKES = {
  1: [[[0.12, 0.78], [0.34, 1], [0.34, 0]]],
  2: [[...arc(0.3, 0.72, 0.26, 0.28, 160, -30, 8), [0.04, 0], [0.58, 0]]],
  3: [arc(0.29, 0.75, 0.25, 0.25, 150, -90, 9), arc(0.29, 0.25, 0.28, 0.25, 90, -150, 9)],
  4: [[[0.46, 0], [0.46, 1], [0.02, 0.3], [0.6, 0.3]]],
  5: [[[0.55, 1], [0.1, 1], [0.06, 0.55], ...arc(0.3, 0.32, 0.27, 0.32, 120, -150, 9)]],
  a: [BOWL(0, 360), [[0.56, 0.62], [0.56, 0]]],
  b: [BOWL(0, 360), [[0.04, 1], [0.04, 0]]],
  c: [BOWL(40, 320)],
  d: [BOWL(0, 360), [[0.56, 1], [0.56, 0]]],
  e: [[[0.04, 0.33], [0.56, 0.33], ...arc(0.3, 0.31, 0.26, 0.31, 0, 320, 13)]],
  g: [BOWL(0, 360), [[0.56, 0.62], ...arc(0.3, -0.06, 0.26, 0.2, 0, -160, 8)]],
  n: [[[0.04, 0], [0.04, 0.62]], [[0.04, 0.4], ...arc(0.3, 0.36, 0.26, 0.26, 160, 0, 8), [0.56, 0]]],
};

/** Width of a character in the stroke font, in units of its height. */
export const CHAR_WIDTH = 0.6;

/**
 * A character as convex quads (one per stroke segment, square-capped so the
 * joins close), scaled to `height`, its box's bottom-left at (x0, y0).
 */
export function strokeChar(char, height, x0, y0, weight = 0.13) {
  const strokes = STROKES[char];
  if (!strokes) return [];
  const w = (weight * height) / 2;
  const quads = [];
  for (const line of strokes) {
    for (let k = 0; k + 1 < line.length; k += 1) {
      const [ax, ay] = line[k];
      const [bx, by] = line[k + 1];
      const len = Math.hypot(bx - ax, by - ay) * height;
      if (!(len > 1e-9)) continue;
      const dx = ((bx - ax) * height) / len;
      const dy = ((by - ay) * height) / len;
      const sx = x0 + ax * height - dx * w;
      const sy = y0 + ay * height - dy * w;
      const ex = x0 + bx * height + dx * w;
      const ey = y0 + by * height + dy * w;
      // Anticlockwise: start-right, end-right, end-left, start-left.
      quads.push([[sx + dy * w, sy - dx * w], [ex + dy * w, ey - dx * w], [ex - dy * w, ey + dx * w],
        [sx - dy * w, sy + dx * w]]);
    }
  }
  return quads;
}

/**
 * A subscript - the 1 of g_1, written so as the screws are (2_1) - is set at
 * this fraction of the letter's height, its baseline dropped by SUBSCRIPT_DROP
 * of it: below the letter's x-height and above its descender. At a glide
 * letter's height (SYMBOL_SIZES.letter) the digit is as tall as a screw's
 * subscript (SYMBOL_SIZES.subscript).
 */
const SUBSCRIPT_SCALE = 0.5;
const SUBSCRIPT_DROP = 0.2;

/**
 * Where each character of `text` goes at `height`: a `_` makes the character
 * after it a subscript (g_1: g, then a small lowered 1). `advance` is how far
 * the line reaches, spacing after its last character included.
 */
function textLayout(text, height) {
  /** @type {Array<{char: string, size: number, x: number, y: number}>} */
  const glyphs = [];
  let x = 0;
  let subscript = false;
  for (const char of String(text)) {
    if (char === '_') {
      subscript = true;
      continue;
    }
    const size = subscript ? height * SUBSCRIPT_SCALE : height;
    glyphs.push({ char, size, x, y: subscript ? -height * SUBSCRIPT_DROP : 0 });
    x += CHAR_WIDTH * size * 1.1;
    subscript = false;
  }
  return { glyphs, advance: x };
}

/** How far a line of `text` reaches at `height`. */
export function textAdvance(text, height) {
  return textLayout(text, height).advance;
}

/** The width of `text`'s characters at `height`, from its first box to the end of its last: what centres it. */
export function textWidth(text, height) {
  const { glyphs } = textLayout(text, height);
  const last = glyphs[glyphs.length - 1];
  return last ? last.x + CHAR_WIDTH * last.size : 0;
}

/** `text` as quads, its box's bottom-left at the origin; `_` sets the next character as a subscript (g_1). */
export function textQuads(text, height) {
  const quads = [];
  for (const { char, size, x, y } of textLayout(text, height).glyphs) quads.push(...strokeChar(char, size, x, y));
  return quads;
}

// ---------------------------------------------------------------------------
// Symbols: parsing, tint, order
// ---------------------------------------------------------------------------

const SUBSCRIPT = ['₀', '₁', '₂', '₃', '₄', '₅', '₆'];

/**
 * Every symbol the element finder (ui/BackendPanel/symmetryElements.js) can
 * name, in the order a key lists them: planes, then axes from the highest
 * order down, then the points.
 */
export const SYMMETRY_SYMBOLS = [
  'm', 'a', 'b', 'c', 'n', 'd', 'e', 'g', 'g_1', 'g_2',
  '6', '6_1', '6_2', '6_3', '6_4', '6_5',
  '4', '4_1', '4_2', '4_3',
  '3', '3_1', '3_2',
  '2', '2_1',
  '-1', '-3', '-4', '-6',
];

const SYMBOL_RANK = new Map(SYMMETRY_SYMBOLS.map((s, i) => [s, i]));

/** Sort symbols into key order (unknown ones last, as given). */
export function sortSymbols(symbols) {
  const rank = (s) => SYMBOL_RANK.get(s) ?? SYMMETRY_SYMBOLS.length;
  return [...symbols].sort((p, q) => rank(p) - rank(q));
}

/**
 * @typedef {{family: 'planes'|'axes'|'inversion', order: number, screw: number, letter: string}} ParsedSymbol
 */

/** @returns {ParsedSymbol | null} */
function parseSymbol(symbol) {
  const s = String(symbol);
  if (/^(?:[mabcndeg]|g_[12])$/.test(s)) return { family: 'planes', order: 2, screw: 0, letter: s };
  let m = s.match(/^([2346])(?:_([1-5]))?$/);
  if (m) {
    const order = Number(m[1]);
    const screw = m[2] ? Number(m[2]) : 0;
    return screw < order ? { family: 'axes', order, screw, letter: '' } : null;
  }
  m = s.match(/^-([1346])$/);
  if (m) return { family: 'inversion', order: Number(m[1]), screw: 0, letter: '' };
  return null;
}

/** Whether a symbol is a general glide plane: g, or the cubic groups' g₁ and g₂. */
export function isGeneralGlide(symbol) {
  return /^g(?:_[12])?$/.test(String(symbol));
}

/** Subscripts as written: 2_1 -> 2₁, P4_2/mnm -> P4₂/mnm, g_1 -> g₁. */
export function subscriptScrews(text) {
  return String(text).replace(/_(\d)/g, (_, d) => SUBSCRIPT[Number(d)]);
}

/** The display form of a symbol: subscripted screws and general glides (2_1 -> 2₁, g_2 -> g₂). */
export function symbolLabel(symbol) {
  return subscriptScrews(symbol);
}

/** The colour a symbol is drawn in: 'mirror', 'glide', 'axis' or 'inversion'. */
export function symbolTint(symbol) {
  const parsed = parseSymbol(symbol);
  if (!parsed) return 'axis';
  if (parsed.family === 'planes') return parsed.letter === 'm' ? 'mirror' : 'glide';
  return parsed.family === 'axes' ? 'axis' : 'inversion';
}

// ---------------------------------------------------------------------------
// Meanings
// ---------------------------------------------------------------------------

const FOLD = { 2: 'twofold', 3: 'threefold', 4: 'fourfold', 6: 'sixfold' };
const TURN = { 2: '180°', 3: '120°', 4: '90°', 6: '60°' };
const FRACTION = {
  '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/6': '⅙', '5/6': '⅚',
};
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

function fraction(num, den) {
  const g = gcd(num, den);
  const plain = `${num / g}/${den / g}`;
  return FRACTION[plain] ?? plain;
}

/**
 * What each symbol means, in plain words:
 *   name     what it is ("twofold screw axis")
 *   meaning  name and what it does ("twofold screw axis: turn 180° and
 *            move ½ along the axis") - the key's line and the tooltips'
 *   short    a few words for the legend in a figure
 * @typedef {{symbol: string, label: string, family: string, tint: string,
 *   name: string, meaning: string, short: string, line: string}} SymbolMeaning
 */

/**
 * In hexagonal axes the Tables read a and b in the C-centred orthohexagonal
 * cell (ui/BackendPanel/symmetryElements.js, hexagonalGlide): a glides along
 * an a axis lying in the plane, b along the plane, at right angles to the a
 * axis the plane is normal to - half the shortest lattice step there, (½, 1,
 * 0) for a plane normal to a. Never ½b of the hexagonal cell.
 */
const HEXAGONAL_GLIDE = {
  a: {
    meaning: 'glide plane containing an a axis: mirror, then move half that axis (½a, ½b or ½(a+b))',
    short: 'glide plane, ½ an a axis shift',
  },
  b: {
    meaning: 'glide plane normal to an a axis: mirror, then move half the shortest lattice step at right angles '
      + 'to that axis (½(a+2b) for a plane normal to a)',
    short: 'glide plane, ½(a+2b)-type shift',
  },
};

/**
 * The general glides the International Tables name in the cubic groups'
 * extended symbols (Vol. A, Table 4.3.2.1: "The glide planes g, g₁ and g₂
 * have the glide components g(½,½,0), g₁(¼,¼,0) and g₂(¼,¼,½)"), on planes
 * normal to a <110> direction of an F lattice (ui/BackendPanel/
 * symmetryElements.js, cubicGeneralGlide). The plain g is (½,½,0) there.
 */
const CUBIC_GLIDE = {
  g_1: {
    meaning: 'general glide plane: mirror, then glide ¼ of a face diagonal, (¼,¼,0), as the International '
      + 'Tables\' extended symbols name it (vector in the tooltip)',
    short: 'glide plane, (¼,¼,0) shift',
  },
  g_2: {
    meaning: 'general glide plane: mirror, then glide ¼ of a face diagonal and ½ of the cell edge in the plane, '
      + '(¼,¼,½), as the International Tables\' extended symbols name it (vector in the tooltip)',
    short: 'glide plane, (¼,¼,½) shift',
  },
};

/**
 * The context symbolMeaning reads a and b in, for elements drawn with `info`
 * (ui/BackendPanel/MoyoWASM.js, the renderer model's info): `hexagonal` when
 * the group is hexagonal or trigonal (No. 143-194) and the glide letters are
 * read in hexagonal axes - in the conventional cell, or in a cell whose
 * letters are the conventional cell's. Not when they are read in rhombohedral
 * axes: a cell in them, or a uniform supercell of one, reads its letters in
 * its own (or that) cell (`cell.letters` 'own' or 'reduced'), where a and b
 * are the plain ½a and ½b of the rhombohedral cell (ITA Vol. A, Table 1.3.1).
 * A supercell with unequal multiples is read in hexagonal axes ('conventional').
 * @param {{number?: number, cell?: {letters?: string, rhombohedral?: boolean} | null} | null | undefined} info
 * @returns {{hexagonal: boolean}}
 */
export function meaningContextOf(info) {
  const number = Number(info?.number);
  const cell = info?.cell;
  const rhombohedralAxes = !!cell?.rhombohedral && (cell.letters === 'own' || cell.letters === 'reduced');
  return { hexagonal: number >= 143 && number <= 194 && !rhombohedralAxes };
}

/**
 * What a symbol means. `hexagonal`: the group is hexagonal or trigonal (No.
 * 143-194) and its letters are read in hexagonal axes (meaningContextOf),
 * where a and b are read in the orthohexagonal cell and glide by half an a
 * axis, or by half the lattice step at right angles to one.
 * @param {string} symbol
 * @param {{hexagonal?: boolean}} [context]
 * @returns {SymbolMeaning | null}
 */
export function symbolMeaning(symbol, { hexagonal = false } = {}) {
  const parsed = parseSymbol(symbol);
  if (!parsed) return null;
  const label = symbolLabel(symbol);
  const { family, order, screw, letter } = parsed;
  let name;
  let meaning;
  let short;
  if (family === 'planes') {
    if (letter === 'm') {
      name = 'mirror plane';
      meaning = 'mirror plane: reflect through the plane';
      short = 'mirror plane';
    } else if (hexagonal && letter in HEXAGONAL_GLIDE) {
      name = 'glide plane';
      ({ meaning, short } = HEXAGONAL_GLIDE[letter]);
    } else if ('abc'.includes(letter)) {
      name = 'glide plane';
      meaning = `glide plane: mirror, then move ½${letter}`;
      short = `glide plane, ½${letter} shift`;
    } else if (letter === 'n') {
      name = 'diagonal glide plane';
      meaning = 'glide plane: mirror, then move half a diagonal';
      short = 'diagonal glide plane';
    } else if (letter === 'd') {
      name = '"diamond" glide plane';
      meaning = '"diamond" glide: mirror, then move ¼ of a diagonal';
      short = '"diamond" glide plane';
    } else if (letter === 'e') {
      name = 'double glide plane';
      meaning = 'double glide plane: two glides through the same plane';
      short = 'double glide plane';
    } else if (letter in CUBIC_GLIDE) {
      name = 'general glide plane';
      ({ meaning, short } = CUBIC_GLIDE[letter]);
    } else {
      name = 'general glide plane';
      // ITA's g: a glide plane whose glide vector is none of those the
      // letters a, b, c, n, d, e stand for - most often ½(a+b) in a plane
      // x, x, z (P4bm), which is half a face diagonal but no n there: n on a
      // diagonal plane is ½(a+b+c).
      meaning = 'general glide plane: mirror, then glide by a vector none of a, b, c, n, d, e stands for, '
        + 'e.g. ½(a+b) in a plane x, x, z (vector in the tooltip)';
      short = 'general glide plane';
    }
  } else if (family === 'axes') {
    if (!screw) {
      name = `${FOLD[order]} rotation axis`;
      meaning = `${name}: turn ${TURN[order]}`;
      short = name;
    } else {
      name = `${FOLD[order]} screw axis`;
      const barbs = barbCount(order, screw);
      const notes = [];
      if (barbs !== order) notes.push(`${COUNT[barbs]} barbs`);
      if (screwHand(order, screw) < 0) notes.push('left-handed');
      meaning = `${name}: turn ${TURN[order]} and move ${fraction(screw, order)} along the axis`
        + (notes.length ? ` (${notes.join(', ')})` : '');
      short = `${name}, ${fraction(screw, order)} shift`;
    }
  } else if (order === 1) {
    name = 'inversion centre';
    meaning = 'inversion centre: every point goes through it to the opposite side';
    short = name;
  } else {
    name = `${FOLD[order]} rotoinversion`;
    const extra = {
      3: ' (the point is an inversion centre too: the open circle)',
      4: ' (its axis is a twofold axis too: the lens inside)',
      6: ' (a mirror plane normal to a threefold axis: the triangle inside)',
    }[order];
    meaning = `${name}: turn ${TURN[order]}, then invert through the point${extra}`;
    short = name;
  }
  return { symbol: String(symbol), label, family, tint: symbolTint(symbol), name, meaning, short, line: `${label} — ${meaning}` };
}

/** Said once under a key that lists a screw axis. */
export const SCREW_RULE = 'A screw axis nₘ turns by 360°/n and moves m/n of the lattice repeat along the axis. '
  + 'Its symbol carries n/gcd(n, m) barbs, as in the International Tables, sweeping anticlockwise for a '
  + 'right-handed screw and clockwise for a left-handed one, whichever end you look down (2₁, 4₂ and 6₃ have '
  + 'no hand and sweep clockwise); the small digit beside it is m.';

/** Said once under a key that lists a plane. */
export const PLANE_RULE = 'Each edge of a plane\'s outline is drawn as the International Tables draw the plane '
  + 'seen edge-on along that edge: solid for a mirror, dashed where the glide runs along the edge, dotted where '
  + 'it runs along the line of sight, dash-dot where it does both (n, and d with arrows along the line; both ways where the cell leaves '
  + 'the sense open), '
  + 'dash-dot-dot for the two glides of e. A glide plane carries its letter by its lowest edge.';

// ---------------------------------------------------------------------------
// The key's glyphs
// ---------------------------------------------------------------------------

/** Half the side of the square every glyph is laid out in. */
export const GLYPH_HALF = 1.75;

// A plane's glyph: a square of plane face on, sized to the axis symbols.
const TILE_HALF = 1.3;
const TILE_LINE = 0.17;
const TILE_DASH = 0.45;
const TILE_LETTER = 1.15;
const TILE_FACE_ALPHA = 0.28;
/** Half the base of a d's arrowhead on the tile. */
const TILE_ARROW = 0.24;

/**
 * The glides a letter's tile is drawn for, in the tile's frame (x right, y
 * up): g₁ half a lattice step like g, g₂ half of both like n (in the plane's
 * lattice, (½,½,0) is a step of an F lattice).
 */
const TILE_GLIDES = {
  a: [[0, 0.5]], b: [[0, 0.5]], c: [[0, 0.5]], g: [[0, 0.5]], g_1: [[0, 0.5]],
  n: [[0.5, 0.5]], g_2: [[0.5, 0.5]], d: [[0.25, 0.25]], e: [[0.5, 0], [0, 0.5]],
};

/**
 * An arrowhead from `base` (the middle of its base) to `tip`, of half base
 * `halfWidth`, wound anticlockwise: a d's mark on its outline.
 */
export function arrowHead(base, tip, halfWidth) {
  const len = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
  const nx = (-(tip[1] - base[1]) / len) * halfWidth;
  const ny = ((tip[0] - base[0]) / len) * halfWidth;
  return [[base[0] - nx, base[1] - ny], tip, [base[0] + nx, base[1] + ny]];
}

/** A stroke from a to b of width w, square-capped, as a quad. */
function strokeQuad(a, b, w, cap = true) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const h = w / 2;
  const ext = cap ? h : 0;
  const s = [a[0] - ux * ext, a[1] - uy * ext];
  const e = [b[0] + ux * ext, b[1] + uy * ext];
  return [[s[0] + uy * h, s[1] - ux * h], [e[0] + uy * h, e[1] - ux * h], [e[0] - uy * h, e[1] + ux * h],
    [s[0] - uy * h, s[1] + ux * h]];
}

/**
 * @typedef {object} SymbolGlyph
 * @property {string} tint
 * @property {number[][][]} polygons  solid convex polygons
 * @property {number[][][][]} shapes  solid regions with a hole, [outer, hole]
 *   contours filled even-odd (shapePolygons cuts one into convex polygons)
 * @property {number[][][]} faces     translucent fills (a plane's face)
 * @property {number} faceAlpha
 * @property {Array<{x: number, y: number, r: number, inner?: number}>} circles
 *   discs (balls seen from anywhere), or with `inner` an open circle: the
 *   ring between the radii
 */

/**
 * A symbol as the scene draws it, flattened for a key: in the unit frame
 * (the axis symbol's circumradius is 1), y up, inside the square of half
 * side GLYPH_HALF.
 * @returns {SymbolGlyph | null}
 */
export function symbolGlyph(symbol) {
  const parsed = parseSymbol(symbol);
  if (!parsed) return null;
  /** @type {SymbolGlyph} */
  const glyph = {
    tint: symbolTint(symbol), polygons: [], shapes: [], faces: [], faceAlpha: TILE_FACE_ALPHA, circles: [],
  };
  const { family, order, screw, letter } = parsed;
  if (family === 'planes') {
    const h = TILE_HALF;
    const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
    glyph.faces.push(corners);
    // Each edge as the scene draws it (planeEdgeStyles), for the letter's
    // usual glide with "up" the way its letter stands: a, b, c, g and g₁
    // along the vertical edges (dashed there, dotted across), n, g₂ and d
    // along the diagonal (dash-dot all round, d's arrows pointing right and
    // up), e's two glides one each way (dash-dot-dot).
    const styles = planeEdgeStyles(corners, TILE_GLIDES[letter] ?? []);
    for (let k = 0; k < 4; k += 1) {
      const a = corners[k];
      const b = corners[(k + 1) % 4];
      if (styles[k].style === 'solid') {
        glyph.polygons.push(strokeQuad(a, b, TILE_LINE));
        continue;
      }
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const at = (t) => [a[0] + u[0] * t, a[1] + u[1] * t];
      const { strokes, arrows } = edgeMarks(length, styles[k].style, TILE_DASH, styles[k].arrow);
      for (const [from, to] of strokes) glyph.polygons.push(strokeQuad(at(from), at(to), TILE_LINE, false));
      for (const [base, tip] of arrows) glyph.polygons.push(arrowHead(at(base), at(tip), TILE_ARROW));
    }
    if (letter !== 'm') {
      // On the plane by its lowest edge, as in the scene; g₁'s digit low beside it.
      const x0 = -textWidth(letter, TILE_LETTER) / 2;
      const y0 = -h + TILE_LETTER * 0.4;
      for (const quad of textQuads(letter, TILE_LETTER)) glyph.polygons.push(quad.map(([x, y]) => [x + x0, y + y0]));
    }
  } else if (family === 'axes') {
    glyph.polygons.push(...axisSymbolPolygons(order, screw, 1));
    if (screw) {
      const [x0, y0] = subscriptOrigin(1);
      for (const quad of textQuads(String(screw), SYMBOL_SIZES.subscript)) {
        glyph.polygons.push(quad.map(([x, y]) => [x + x0, y + y0]));
      }
    }
  } else {
    const point = pointSymbol(order, 1);
    glyph.shapes.push(...point.shapes);
    glyph.polygons.push(...point.polygons);
    if (point.ring) glyph.circles.push({ x: 0, y: 0, r: point.ring.r, inner: point.ring.inner });
    if (point.ball) glyph.circles.push({ x: 0, y: 0, r: point.ball });
  }
  return glyph;
}

/** Circle of radius r about (x, y) as SVG path data (two arcs, y flipped). */
function circlePath(x, y, r) {
  return `M${n3(x + r)},${n3(-y)}A${n3(r)},${n3(r)} 0 1 0 ${n3(x - r)},${n3(-y)}`
    + `A${n3(r)},${n3(r)} 0 1 0 ${n3(x + r)},${n3(-y)}Z`;
}

const n3 = (v) => String(Math.round(v * 1000) / 1000);

/**
 * The glyph as inline SVG markup, painted by class (`sym-glyph-<tint>`, the
 * --symel-* tokens in styles/symmetryPanel.css) so it follows the palette as
 * the scene does.
 * @param {string} symbol
 * @param {{className?: string, size?: number}} [options]
 */
export function symbolGlyphSvg(symbol, { className = 'sym-glyph', size = 22 } = {}) {
  const glyph = symbolGlyph(symbol);
  if (!glyph) return '';
  const pts = (poly) => poly.map(([x, y]) => `${n3(x)},${n3(-y)}`).join(' ');
  const paint = `sym-glyph-${glyph.tint}`;
  // A hole is an even-odd path: the class paints the fill, so fill="none"
  // could not open it.
  const contour = (poly) => `M${poly.map(([x, y]) => `${n3(x)},${n3(-y)}`).join('L')}Z`;
  const parts = [
    ...glyph.faces.map((poly) => `<polygon class="${paint}" fill-opacity="${glyph.faceAlpha}" points="${pts(poly)}"/>`),
    ...glyph.shapes.map((shape) => `<path class="${paint}" fill-rule="evenodd" d="${shape.map(contour).join('')}"/>`),
    ...glyph.polygons.map((poly) => `<polygon class="${paint}" points="${pts(poly)}"/>`),
    ...glyph.circles.map((c) => (c.inner
      ? `<path class="${paint}" fill-rule="evenodd" d="${circlePath(c.x, c.y, c.r)}${circlePath(c.x, c.y, c.inner)}"/>`
      : `<circle class="${paint}" cx="${n3(c.x)}" cy="${n3(-c.y)}" r="${n3(c.r)}"/>`)),
  ];
  const h = GLYPH_HALF;
  return `<svg class="${className}" viewBox="${-h} ${-h} ${2 * h} ${2 * h}" width="${size}" height="${size}"`
    + ` aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
