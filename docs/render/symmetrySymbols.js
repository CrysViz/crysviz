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
// Pure: no three.js and no DOM, so node can import it
// (tools/unittest/symmetryelements.test.mjs, symmetryglyphs.test.mjs).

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

/** An open ring: the band between an outline and the same outline scaled in, as quads. */
export function ring(points, inner) {
  const quads = [];
  for (let k = 0; k < points.length; k += 1) {
    const a = points[k];
    const b = points[(k + 1) % points.length];
    quads.push([a, b, [b[0] * inner, b[1] * inner], [a[0] * inner, a[1] * inner]]);
  }
  return quads;
}

/** An axis symbol as convex polygons: its outline and, for a screw, the barbs. */
export function axisSymbolPolygons(order, screw, radius) {
  const glyph = [symbolOutline(order, radius)];
  if (screw) glyph.push(...screwBarbs(order, screw, radius, screwTurn(order, screw)));
  return glyph;
}

/**
 * A rotoinversion's symbol: the open n-gon with the -n's own mark inside -
 * -4 holds the lens of its 2-fold, -6 the triangle of its 3-fold (-3 holds
 * its centre of symmetry, a ball, drawn apart).
 */
export function rotoinversionPolygons(order, radius) {
  const glyph = ring(symbolOutline(order, radius), 0.62);
  if (order === 4) glyph.push(lensPoints(radius * 0.5));
  if (order === 6) glyph.push(polygonPoints(3, radius * 0.45, 0));
  return glyph;
}

/** Sizes relative to the axis symbol's circumradius, shared by the scene and the key. */
export const SYMBOL_SIZES = {
  /** a rotoinversion's n-gon */
  rotoinversion: 0.9,
  /** an inversion centre's ball (-1, and the centre of a -3) */
  ball: 0.42,
  /** the ball at a -4 or -6 point, which is not a centre of symmetry */
  smallBall: 0.42 * 0.6,
  /** a screw's subscript digit, and where its box starts: right of and below the symbol */
  subscript: 0.75,
  subscriptAt: [1.15, -0.9],
  /** a glide letter on its plane */
  letter: 1.5,
};

/** Where the subscript's box starts (bottom-left), for a symbol of `radius`. */
export function subscriptOrigin(radius) {
  const h = SYMBOL_SIZES.subscript * radius;
  return [radius * SYMBOL_SIZES.subscriptAt[0], radius * SYMBOL_SIZES.subscriptAt[1] - h * 0.55];
}

/**
 * Dash pattern of a glide plane's outline, in units of `dash`: dashed for a,
 * b, c; dash-dot for n, e, g; dash-dot-dot for d.
 */
export function dashPattern(letter, dash) {
  const gap = dash * 0.7;
  const dot = dash * 0.25;
  if ('abc'.includes(letter)) return [dash, gap];
  if (letter === 'd') return [dash, gap * 0.6, dot, gap * 0.6, dot, gap * 0.6];
  return [dash, gap * 0.7, dot, gap * 0.7];
}

/**
 * Where the dashes of `pattern` ([dash, gap, dash, gap, ...], repeated) fall
 * along a line of `length`, centred on it: [[from, to], ...].
 */
export function dashIntervals(length, pattern) {
  if (!(length > 1e-9)) return [];
  const period = pattern.reduce((a, b) => a + b, 0);
  const lastGap = pattern[pattern.length - 1];
  const count = Math.max(1, Math.floor((length + lastGap) / period));
  let at = (length - (count * period - lastGap)) / 2;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    for (let k = 0; k < pattern.length; k += 2) {
      const end = Math.min(length, at + pattern[k]);
      if (at >= 0 && end > at) out.push([at, end]);
      at += pattern[k] + pattern[k + 1];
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

/** How far a line of `text` reaches at `height`. */
export function textAdvance(text, height) {
  return text.length * CHAR_WIDTH * height * 1.1;
}

/** `text` as quads, its box's bottom-left at the origin. */
export function textQuads(text, height) {
  const quads = [];
  [...text].forEach((char, i) => quads.push(...strokeChar(char, height, i * CHAR_WIDTH * height * 1.1, 0)));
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
  'm', 'a', 'b', 'c', 'n', 'd', 'e', 'g',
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
  if (/^[mabcndeg]$/.test(s)) return { family: 'planes', order: 2, screw: 0, letter: s };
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

/** Screw subscripts as written: 2_1 -> 2₁, P4_2/mnm -> P4₂/mnm. */
export function subscriptScrews(text) {
  return String(text).replace(/_(\d)/g, (_, d) => SUBSCRIPT[Number(d)]);
}

/** The display form of a symbol: subscripted screws (2_1 -> 2₁). */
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

/** @returns {SymbolMeaning | null} */
export function symbolMeaning(symbol) {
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
      3: ' (the point is an inversion centre too)',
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
export const PLANE_RULE = 'Plane outlines: solid for a mirror, dashed for a, b, c, dash-dot for n, e, g and '
  + 'dash-dot-dot for d; a glide plane carries its letter by its lowest edge.';

// ---------------------------------------------------------------------------
// The key's glyphs
// ---------------------------------------------------------------------------

/** Half the side of the square every glyph is laid out in. */
export const GLYPH_HALF = 1.75;

// A plane's glyph: a square of plane face on, sized to the axis symbols.
const TILE_HALF = 1.3;
const TILE_LINE = 0.17;
const TILE_DASH = 0.5;
const TILE_LETTER = 1.15;
const TILE_FACE_ALPHA = 0.28;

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
 * @property {number[][][]} faces     translucent fills (a plane's face)
 * @property {number} faceAlpha
 * @property {Array<{x: number, y: number, r: number}>} circles  balls, seen as discs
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
  const glyph = { tint: symbolTint(symbol), polygons: [], faces: [], faceAlpha: TILE_FACE_ALPHA, circles: [] };
  const { family, order, screw, letter } = parsed;
  if (family === 'planes') {
    const h = TILE_HALF;
    const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
    glyph.faces.push(corners);
    for (let k = 0; k < 4; k += 1) {
      const a = corners[k];
      const b = corners[(k + 1) % 4];
      if (letter === 'm') {
        glyph.polygons.push(strokeQuad(a, b, TILE_LINE));
        continue;
      }
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (const [from, to] of dashIntervals(length, dashPattern(letter, TILE_DASH))) {
        glyph.polygons.push(strokeQuad([a[0] + u[0] * from, a[1] + u[1] * from],
          [a[0] + u[0] * to, a[1] + u[1] * to], TILE_LINE, false));
      }
    }
    if (letter !== 'm') {
      // On the plane by its lowest edge, as in the scene.
      const x0 = -CHAR_WIDTH * TILE_LETTER / 2;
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
  } else if (order === 1) {
    glyph.circles.push({ x: 0, y: 0, r: SYMBOL_SIZES.ball });
  } else {
    glyph.polygons.push(...rotoinversionPolygons(order, SYMBOL_SIZES.rotoinversion));
    glyph.circles.push({ x: 0, y: 0, r: order === 3 ? SYMBOL_SIZES.ball : SYMBOL_SIZES.smallBall });
  }
  return glyph;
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
  const parts = [
    ...glyph.faces.map((poly) => `<polygon class="${paint}" fill-opacity="${glyph.faceAlpha}" points="${pts(poly)}"/>`),
    ...glyph.polygons.map((poly) => `<polygon class="${paint}" points="${pts(poly)}"/>`),
    ...glyph.circles.map((c) => `<circle class="${paint}" cx="${n3(c.x)}" cy="${n3(-c.y)}" r="${n3(c.r)}"/>`),
  ];
  const h = GLYPH_HALF;
  return `<svg class="${className}" viewBox="${-h} ${-h} ${2 * h} ${2 * h}" width="${size}" height="${size}"`
    + ` aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
