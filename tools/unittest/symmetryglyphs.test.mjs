// render/symmetrySymbols.js: the glyphs of the screw axes, the inversion
// points and the plane outlines, and what the key says about them.
//
// The symbols are pinned to the International Tables (Vol. A, chapter 1.4,
// "Graphical symbols for symmetry elements") as Ulrich Müller's cryst font
// draws them (CTAN fonts/cryst, which follows the Tables). Screws: an n-gon
// with n/gcd(n, m) tails on evenly spaced corners and nothing inside,
// sweeping anticlockwise for a right-handed screw and clockwise for a
// left-handed one when the axis points at the viewer; 2₁, 4₂ and 6₃ have no
// hand and the Tables draw them clockwise. Points (Table 1.4.5): -1 a small
// open circle, -3 a filled triangle with an open circle in it, -4 an open
// square with a filled lens from corner to corner, -6 an open hexagon with a
// filled triangle on alternate corners. Planes (Table 1.4.1): the line style
// says how the plane glides relative to the view - dashed along the line,
// dotted along the line of sight, dash-dot for n, dash-dot with arrows for
// d, dash-dot-dot for e - so each edge of a 3D outline is styled for the
// plane seen edge-on along it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LINE_STYLES, PLANE_RULE, SCREW_RULE, SYMBOL_SIZES, barbCount, dashIntervals, dashPattern, edgeLineStyle, edgeMarks,
  letterLineStyle, linePattern, planeEdgeStyles, pointSymbol, screwBarbs, screwHand, screwTurn, shapePolygons,
  symbolGlyph, symbolGlyphSvg, symbolMeaning, symbolOutline,
} from '../../docs/render/symmetrySymbols.js';

/** The Tables' screw symbols: tails, which corners of the n-gon carry them, and the sweep. */
const ITA = {
  '2_1': { tails: 2, corners: [0, 1], sweep: -1 },
  '3_1': { tails: 3, corners: [0, 1, 2], sweep: 1 },
  '3_2': { tails: 3, corners: [0, 1, 2], sweep: -1 },
  '4_1': { tails: 4, corners: [0, 1, 2, 3], sweep: 1 },
  '4_2': { tails: 2, corners: [0, 2], sweep: -1 },
  '4_3': { tails: 4, corners: [0, 1, 2, 3], sweep: -1 },
  '6_1': { tails: 6, corners: [0, 1, 2, 3, 4, 5], sweep: 1 },
  '6_2': { tails: 3, corners: [0, 2, 4], sweep: 1 },
  '6_3': { tails: 2, corners: [0, 3], sweep: -1 },
  '6_4': { tails: 3, corners: [0, 2, 4], sweep: -1 },
  '6_5': { tails: 6, corners: [0, 1, 2, 3, 4, 5], sweep: -1 },
};

const parse = (s) => [Number(s[0]), Number(s[2])];

function area(poly) {
  let a = 0;
  poly.forEach(([x, y], k) => {
    const [u, v] = poly[(k + 1) % poly.length];
    a += x * v - u * y;
  });
  return a / 2;
}

/** The corners an outline's barbs sit on: the corner nearest each barb. */
function cornersOf(order, barbs) {
  const corners = order === 2 ? [[1, 0], [-1, 0]] : symbolOutline(order, 1);
  return barbs.map((tri) => {
    const [cx, cy] = [0, 1].map((i) => tri.reduce((s, p) => s + p[i], 0) / 3);
    let best = 0;
    corners.forEach(([x, y], k) => {
      if (Math.hypot(x - cx, y - cy) < Math.hypot(corners[best][0] - cx, corners[best][1] - cy)) best = k;
    });
    return best;
  }).sort((p, q) => p - q);
}

/**
 * Which way a barb sweeps about the centre: +1 anticlockwise, -1 clockwise.
 * Two of its points lie on the ray through its corner, the third is the
 * tail's tip, off to one side.
 */
const angle = ([x, y]) => Math.atan2(y, x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A barb's points: the two on the ray through its corner, and the tail's tip. */
function barbParts(tri) {
  let best = null;
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
    const d = Math.abs(wrap(angle(tri[i]) - angle(tri[j])));
    if (!best || d < best.d) best = { d, ray: angle(tri[i]), tip: tri[k] };
  }
  return best;
}

function sweep(tri) {
  const { ray, tip } = barbParts(tri);
  return Math.sign(wrap(angle(tip) - ray));
}

test('screw symbols carry the tails the International Tables draw, on the same corners', () => {
  for (const [symbol, want] of Object.entries(ITA)) {
    const [n, m] = parse(symbol);
    assert.equal(barbCount(n, m), want.tails, `${symbol}: tails`);
    const barbs = screwBarbs(n, m, 1, screwTurn(n, m));
    assert.equal(barbs.length, want.tails, symbol);
    assert.deepEqual(cornersOf(n, barbs), want.corners, `${symbol}: on corners ${want.corners}`);
  }
  // Every screw of an order tells apart from the others by count and sweep.
  for (const n of [3, 4, 6]) {
    const looks = Object.keys(ITA).filter((s) => s[0] === String(n)).map((s) => `${ITA[s].tails}:${ITA[s].sweep}`);
    assert.equal(new Set(looks).size, looks.length, `${n}-fold screws look different`);
  }
});

test('the tails sweep anticlockwise for a right-handed screw, clockwise otherwise', () => {
  for (const [symbol, want] of Object.entries(ITA)) {
    const [n, m] = parse(symbol);
    assert.equal(screwTurn(n, m), want.sweep, `${symbol}: turn`);
    for (const tri of screwBarbs(n, m, 1, screwTurn(n, m))) assert.equal(sweep(tri), want.sweep, symbol);
    // ...and the key's glyph is drawn that way too.
    const glyph = symbolGlyph(symbol);
    const tails = glyph.polygons.filter((p) => p.length === 3 && Math.max(...p.map(([x, y]) => Math.hypot(x, y))) > 1.01);
    assert.equal(tails.length, want.tails, `${symbol}: the key's glyph`);
    assert.ok(tails.every((tri) => sweep(tri) === want.sweep), `${symbol}: the key's glyph sweeps ${want.sweep}`);
  }
  assert.deepEqual(['2_1', '3_1', '3_2', '4_2', '6_2', '6_3', '6_4'].map((s) => screwHand(...parse(s))),
    [0, 1, -1, 0, 1, 0, -1]);
  assert.equal(screwHand(4, 0), 0, 'a rotation has no hand');
});

test('the barbs are wound anticlockwise, and the other sweep is their mirror image', () => {
  for (const symbol of Object.keys(ITA)) {
    const [n, m] = parse(symbol);
    const turn = screwTurn(n, m);
    const front = screwBarbs(n, m, 1, turn);
    const back = screwBarbs(n, m, 1, -turn);
    assert.ok([...front, ...back].every((tri) => area(tri) > 0), `${symbol}: anticlockwise`);
    // The 3D drawing lays `back` facing the other way at each end of the
    // axis; for that to read as the same screw from behind it must be
    // `front` reflected (here about the ray through the first barbed corner).
    const phi = barbParts(front[0]).ray;
    const reflect = ([x, y]) => [
      Math.cos(2 * phi) * x + Math.sin(2 * phi) * y, Math.sin(2 * phi) * x - Math.cos(2 * phi) * y];
    const r = (v) => (Math.round(v * 1e6) / 1e6 + 0).toFixed(6);
    const key = (tri) => tri.map(([x, y]) => `${r(x)},${r(y)}`).sort().join(' ');
    const mirrored = new Set(front.map((tri) => key(tri.map(reflect))));
    assert.deepEqual(new Set(back.map(key)), mirrored, `${symbol}: back = front mirrored`);
  }
});

test('a screw symbol holds nothing inside: outline, tails and the digit only', () => {
  for (const symbol of Object.keys(ITA)) {
    const [n] = parse(symbol);
    const glyph = symbolGlyph(symbol);
    assert.equal(glyph.circles.length, 0, `${symbol}: no centre mark`);
    const triangles = glyph.polygons.filter((p) => p.length === 3).length;
    // The digit is drawn in quads; a 3-fold's outline is a triangle itself.
    assert.equal(triangles, barbCount(n, Number(symbol[2])) + (n === 3 ? 1 : 0), symbol);
    const inside = glyph.polygons.filter((p) => p.length !== 4 && p !== glyph.polygons[0]
      && p.every(([x, y]) => Math.hypot(x, y) < 0.95));
    assert.equal(inside.length, 0, `${symbol}: nothing drawn wholly inside the outline`);
  }
});

test('the meanings name the tails and the hand', () => {
  const line = (s) => symbolMeaning(s).line;
  assert.equal(line('2_1'), '2₁ — twofold screw axis: turn 180° and move ½ along the axis');
  assert.equal(line('3_1'), '3₁ — threefold screw axis: turn 120° and move ⅓ along the axis');
  assert.equal(line('3_2'), '3₂ — threefold screw axis: turn 120° and move ⅔ along the axis (left-handed)');
  assert.equal(line('4_2'), '4₂ — fourfold screw axis: turn 90° and move ½ along the axis (two barbs)');
  assert.equal(line('6_2'), '6₂ — sixfold screw axis: turn 60° and move ⅓ along the axis (three barbs)');
  assert.equal(line('6_3'), '6₃ — sixfold screw axis: turn 60° and move ½ along the axis (two barbs)');
  assert.equal(line('6_4'), '6₄ — sixfold screw axis: turn 60° and move ⅔ along the axis (three barbs, left-handed)');
  assert.equal(line('6_5'), '6₅ — sixfold screw axis: turn 60° and move ⅚ along the axis (left-handed)');
  for (const symbol of Object.keys(ITA)) {
    const [n, m] = parse(symbol);
    const text = symbolMeaning(symbol).meaning;
    assert.equal(/barbs/.test(text), barbCount(n, m) !== n, `${symbol}: says its barbs when they are not n`);
    assert.equal(/left-handed/.test(text), screwHand(n, m) < 0, `${symbol}: says left-handed only when it is`);
  }
  assert.match(SCREW_RULE, /n\/gcd\(n, m\) barbs/);
  assert.match(SCREW_RULE, /anticlockwise for a right-handed screw and clockwise for a left-handed one/);
  assert.match(SCREW_RULE, /2₁, 4₂ and 6₃ have no hand/);
});

test('g is the glide no other letter names, not "no face diagonal"', () => {
  const g = symbolMeaning('g');
  assert.equal(g.name, 'general glide plane');
  assert.doesNotMatch(g.meaning, /face diagonal/);
  assert.match(g.meaning, /none of a, b, c, n, d, e/);
  // The commonest g, ½(a+b) in x, x, z (P4bm), is along a face diagonal.
  assert.match(g.meaning, /½\(a\+b\) in a plane x, x, z/);
  assert.match(g.meaning, /vector in the tooltip/);
});

test('in hexagonal groups a and b say the glide the orthohexagonal letters stand for', () => {
  const hex = { hexagonal: true };
  const b = symbolMeaning('b', hex);
  // P6_3/mmc's b: (½, 1, 0) on a plane normal to a, half the lattice step
  // at right angles to that a axis - never ½b of the hexagonal cell.
  assert.match(b.meaning, /normal to an a axis/);
  assert.match(b.meaning, /½\(a\+2b\)/);
  assert.doesNotMatch(b.meaning, /move ½b/);
  assert.match(b.short, /½\(a\+2b\)/);
  const a = symbolMeaning('a', hex);
  assert.match(a.meaning, /containing an a axis: mirror, then move half that axis/);
  assert.match(a.meaning, /½a, ½b or ½\(a\+b\)/);
  assert.ok(a.line.startsWith('a — ') && b.line.startsWith('b — '));
  // Elsewhere, and for every other letter, the plain meanings.
  assert.equal(symbolMeaning('b').meaning, 'glide plane: mirror, then move ½b');
  assert.equal(symbolMeaning('a', { hexagonal: false }).short, 'glide plane, ½a shift');
  for (const s of ['m', 'c', 'n', 'd', 'e', 'g', '6_3', '-6', '-1']) {
    assert.deepEqual(symbolMeaning(s, hex), symbolMeaning(s), `${s}: the same in hexagonal axes`);
  }
});

// --- plane outlines: Table 1.4.1, edge by edge --------------------------------

test('a line style per glide, read along the line and along the view, as Table 1.4.1 reads it', () => {
  const style = (glides, along, across) => edgeLineStyle(glides, along, across);
  const [A, B, C] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  assert.deepEqual(style([], A, B), { style: 'solid', arrow: 0 }, 'a mirror');
  assert.deepEqual(style([[0, 0, 0]], A, B), { style: 'solid', arrow: 0 }, 'a mirror, glide zero');
  // A c-glide plane normal to a: seen down b its line runs along c, the
  // glide along it - dashed; seen down c the glide is along the view - dotted.
  assert.deepEqual(style([[0, 0, 0.5]], C, B), { style: 'dashed', arrow: 0 });
  assert.deepEqual(style([[0, 0, 0.5]], B, C), { style: 'dotted', arrow: 0 });
  // n: one glide with both parts; the glide is only fixed modulo the lattice.
  assert.deepEqual(style([[0, 0.5, 0.5]], B, C), { style: 'dash-dot', arrow: 0 });
  assert.deepEqual(style([[0, -0.5, 0.5]], C, B), { style: 'dash-dot', arrow: 0 });
  // e: two glides, one along the line and one along the view.
  assert.deepEqual(style([[0.5, 0, 0], [0, 0.5, 0]], A, B), { style: 'dash-dot-dot', arrow: 0 });
  // d: a quarter of each; the arrow points along the line the way whose
  // part along the view (counted up its positive sense) is positive.
  assert.deepEqual(style([[0, 0.25, 0.25]], B, C), { style: 'dash-dot', arrow: 1 });
  assert.deepEqual(style([[0, 0.25, -0.25]], B, C), { style: 'dash-dot', arrow: -1 });
  assert.deepEqual(style([[0, 0.75, 0.25]], B, C), { style: 'dash-dot', arrow: -1 }, '¾ is -¼');
  assert.deepEqual(style([[0, 0.25, 0.25]], B, [0, 0, -1]), { style: 'dash-dot', arrow: 1 }, 'the view\'s sense is fixed');
  assert.deepEqual(style([[0, 0.25, 0.25]], [0, -1, 0], C), { style: 'dash-dot', arrow: -1 }, 'relative to the edge');
  // A general glide with both parts, no quarter-and-quarter: n's line, the
  // Tables' nearest for one glide with two parts.
  assert.deepEqual(style([[0, 0.5, 0.25]], B, C), { style: 'dash-dot', arrow: 0 });
  // Told it is not a d - as the drawing does, from the letter - no arrows.
  assert.deepEqual(edgeLineStyle([[0, 0.25, 0.25]], B, C, false), { style: 'dash-dot', arrow: 0 });
  // The quarters are the lattice's, not the cell's: in a doubled cell an n's
  // glide is a quarter of each cell vector and a d's an eighth, and with the
  // doubled cell's centrings they read as the n and the d they are.
  const doubledP = [[0, 0, 0], [0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5],
    [0.5, 0.5, 0.5]];
  const doubledF = [...doubledP, ...doubledP.flatMap((c) => [[0, 0.25, 0.25], [0.25, 0, 0.25], [0.25, 0.25, 0]]
    .map((f) => c.map((x, i) => (x + f[i]) % 1)))];
  assert.deepEqual(edgeLineStyle([[0, 0.25, 0.25]], B, C, null, doubledP), { style: 'dash-dot', arrow: 0 });
  assert.deepEqual(edgeLineStyle([[0, 0.125, -0.125]], B, C, true, doubledF), { style: 'dash-dot', arrow: -1 });
  assert.deepEqual(edgeLineStyle([[0, 0, 0.125]], B, C, true), { style: 'dotted', arrow: 0 }, 'no part along the line, no arrow');
});

test('each edge of an outline is styled for the plane seen edge-on along it', () => {
  // A c-glide plane normal to a in an orthorhombic cell: x = ¼, edges along b and c.
  const ortho = [[5, 0, 0], [0, 6, 0], [0, 0, 7]];
  const square = [[0.25, 0, 0], [0.25, 1, 0], [0.25, 1, 1], [0.25, 0, 1]];
  assert.deepEqual(planeEdgeStyles(square, [[0, 0, 0.5]], ortho).map((s) => s.style),
    ['dotted', 'dashed', 'dotted', 'dashed']);
  assert.deepEqual(planeEdgeStyles(square, [], ortho).map((s) => s.style), ['solid', 'solid', 'solid', 'solid']);
  // P6_3/mcm seen down c (its diagram): planes through c normal to an a axis
  // run along [120]; their edges along [120] are what the diagram shows -
  // dotted for c, dash-dot for n, dashed for the orthohexagonal b (½, 1, 0).
  const hex = [[7.46, 0, 0], [-3.73, 7.46 * Math.sqrt(3) / 2, 0], [0, 0, 5.15]];
  const across = [[0, 0, 0], [0.5, 1, 0], [0.5, 1, 1], [0, 0, 1]];
  const down = (glides) => planeEdgeStyles(across, glides, hex).map((s) => s.style);
  assert.deepEqual(down([[0, 0, 0.5]]), ['dotted', 'dashed', 'dotted', 'dashed']);
  assert.deepEqual(down([[0.5, 1, 0.5]]), ['dash-dot', 'dash-dot', 'dash-dot', 'dash-dot']);
  assert.deepEqual(down([[0.5, 1, 0]]), ['dashed', 'dotted', 'dashed', 'dotted']);
  // Monoclinic P2/c, β ≠ 90°: the c-glide plane normal to b is dotted along
  // a (seen down c) though c is not at right angles to a - the Tables read
  // the glide in lattice vectors, not in Cartesian parts.
  const mono = [[5, 0, 0], [0, 6, 0], [7 * Math.cos(1.9), 0, 7 * Math.sin(1.9)]];
  const plane = [[0, 0.25, 0], [1, 0.25, 0], [1, 0.25, 1], [0, 0.25, 1]];
  assert.deepEqual(planeEdgeStyles(plane, [[0, 0, 0.5]], mono).map((s) => s.style),
    ['dotted', 'dashed', 'dotted', 'dashed']);
  // Fd-3m's d at x = ⅛, glide (0, ¼, ¼): arrows along every edge, pointing
  // up b along the b edges and up c along the c edges, whichever way the
  // outline runs.
  const d = planeEdgeStyles([[0.125, 0, 0], [0.125, 1, 0], [0.125, 1, 1], [0.125, 0, 1]], [[0, 0.25, 0.25]],
    [[5.43, 0, 0], [0, 5.43, 0], [0, 0, 5.43]]);
  assert.deepEqual(d.map((s) => s.style), ['dash-dot', 'dash-dot', 'dash-dot', 'dash-dot']);
  assert.deepEqual(d.map((s) => s.arrow), [1, 1, -1, -1], 'edges run +b, +c, -b, -c');
  // e: dash-dot-dot all round (Cmce, z = ¼: a/2 and b/2).
  assert.deepEqual(planeEdgeStyles([[0, 0, 0.25], [1, 0, 0.25], [1, 1, 0.25], [0, 1, 0.25]],
    [[0.5, 0, 0], [0, 0.5, 0]], ortho).map((s) => s.style), Array(4).fill('dash-dot-dot'));
});

test('the line styles and their marks', () => {
  assert.deepEqual(LINE_STYLES, ['solid', 'dashed', 'dotted', 'dash-dot', 'dash-dot-dot']);
  assert.equal(linePattern('solid', 1), null);
  assert.equal(linePattern('dashed', 1).length, 2);
  const dotted = linePattern('dotted', 1);
  assert.ok(dotted.length === 2 && dotted[0] < 0.5, 'dotted: short dots');
  const dashDot = linePattern('dash-dot', 1);
  assert.ok(dashDot.length === 4 && dashDot[2] < dashDot[0], 'dash-dot: a dash and a dot');
  const dashDotDot = linePattern('dash-dot-dot', 1);
  assert.ok(dashDotDot.length === 6 && dashDotDot[2] === dashDotDot[4] && dashDotDot[2] < 1, 'dash-dot-dot: two dots');
  // A letter's own line: Table 1.4.1's row for it.
  assert.deepEqual([...'mabcgnde'].map(letterLineStyle),
    ['solid', 'dashed', 'dashed', 'dashed', 'dashed', 'dash-dot', 'dash-dot', 'dash-dot-dot']);
  assert.equal(dashPattern('e', 1).length, 6);
  assert.equal(dashPattern('d', 1).length, 4);
  assert.deepEqual(dashPattern('dotted', 1), dotted);
  // d: every third dash an arrowhead, the middle dash among them; the rest
  // of the marks stay strokes.
  const plain = edgeMarks(10, 'dash-dot', 0.5, 0);
  const marked = edgeMarks(10, 'dash-dot', 0.5, 1);
  assert.equal(plain.arrows.length, 0);
  assert.equal(marked.strokes.length + marked.arrows.length, plain.strokes.length);
  const dashes = plain.strokes.filter(([a, b]) => b - a > 0.3);
  const mid = dashes[Math.floor(dashes.length / 2)];
  assert.ok(dashes.length % 2 === 1 && marked.arrows.some(([a, b]) => a === mid[0] && b === mid[1]),
    'the middle dash is an arrow');
  assert.equal(marked.arrows.length, 3, 'every third dash out from it: 9 dashes, arrows on the 2nd, 5th and 8th');
  // Backwards the same dashes, base and tip swapped; both ways two heads per dash, back to back.
  const back = edgeMarks(10, 'dash-dot', 0.5, -1);
  assert.deepEqual(back.arrows, marked.arrows.map(([base, tip]) => [tip, base]));
  const both = edgeMarks(10, 'dash-dot', 0.5, 2);
  assert.deepEqual(both.strokes, marked.strokes);
  assert.deepEqual(both.arrows, marked.arrows.flatMap(([from, to]) => [[(from + to) / 2, to], [(from + to) / 2, from]]));
  assert.deepEqual(edgeMarks(2, 'solid', 0.5), { strokes: [[0, 2]], arrows: [] });
  // A line reads the same from either end - it starts and ends with a dash -
  // so a plane's opposite edges, falling on one line seen edge-on, put their
  // marks on each other's and not in each other's gaps; d's arrows too.
  const key = (marks) => marks.map(([a, b]) => `${a.toFixed(9)}:${b.toFixed(9)}`).join(' ');
  const flip = (marks, length) => marks.map(([a, b]) => [length - b, length - a]).reverse();
  for (const style of ['dashed', 'dotted', 'dash-dot', 'dash-dot-dot']) {
    for (const length of [0.3, 1, 2.6, 5.43, 7.1, 10]) {
      const marks = dashIntervals(length, linePattern(style, 0.5));
      assert.equal(key(flip(marks, length)), key(marks), `${style}, ${length}: the same from either end`);
      assert.ok(marks[0][2] === 0 && marks[marks.length - 1][2] === 0, `${style}, ${length}: a dash at each end`);
      assert.ok(marks.every(([a, b]) => a >= -1e-12 && b <= length + 1e-12 && b > a), `${style}, ${length}: on the line`);
      for (const n of [10, 11]) {
        const arrows = edgeMarks(length * n / 5, style, 0.5, 1).arrows;
        assert.equal(key(flip(arrows, length * n / 5)), key(arrows), `${style}: arrows the same from either end`);
      }
    }
  }
});

test('the key\'s plane tiles show the scene\'s edges, and the rule says how to read them', () => {
  // Arrowheads (triangles) only on d, one per edge; the letters are quads.
  for (const letter of 'mabcneg') {
    assert.equal(symbolGlyph(letter).polygons.filter((p) => p.length === 3).length, 0, `${letter}: no arrows`);
  }
  assert.equal(symbolGlyph('d').polygons.filter((p) => p.length === 3).length, 4, 'd: an arrow per edge');
  // The c tile: dashed up its sides (its glide), dotted along top and bottom.
  // A mark on an edge has its centre on that edge's line (x or y = ±1.3).
  const marks = (glyph, vertical) => glyph.polygons.filter((p) => p.length === 4).filter((p) => {
    const [cx, cy] = [0, 1].map((i) => p.reduce((s, q) => s + q[i], 0) / 4);
    const onSide = Math.abs(Math.abs(cx) - 1.3) < 0.01;
    const onTopOrBottom = Math.abs(Math.abs(cy) - 1.3) < 0.01;
    return vertical ? onSide && !onTopOrBottom : onTopOrBottom && !onSide;
  });
  const lengths = (quads, axis) => quads.map((p) => Math.max(...p.map((q) => q[axis])) - Math.min(...p.map((q) => q[axis])));
  const c = symbolGlyph('c');
  assert.ok(lengths(marks(c, true), 1).every((l) => l > 0.4), 'c: dashes up the sides');
  assert.ok(lengths(marks(c, false), 0).every((l) => l < 0.2), 'c: dots along the top and bottom');
  assert.match(PLANE_RULE, /edge-on/);
  assert.match(PLANE_RULE, /solid for a mirror/);
  assert.match(PLANE_RULE, /dashed where the glide runs along the edge/);
  assert.match(PLANE_RULE, /dotted where it runs along the line of sight/);
  assert.match(PLANE_RULE, /dash-dot where it does both \(n, and d with arrows along the line; both ways where the cell leaves the sense open\)/);
  assert.match(PLANE_RULE, /dash-dot-dot for the two glides of e/);
});

// --- points: Table 1.4.5 -----------------------------------------------------

const polyArea = (p) => area(p);
/** Every corner turns left: convex and anticlockwise. */
const convex = (poly) => poly.every(([ax, ay], k) => {
  const [bx, by] = poly[(k + 1) % poly.length];
  const [cx, cy] = poly[(k + 2) % poly.length];
  return (bx - ax) * (cy - by) - (by - ay) * (cx - bx) >= -1e-9;
});

test('-1 is a small open circle', () => {
  const p = pointSymbol(1);
  assert.deepEqual(p.shapes, []);
  assert.deepEqual(p.polygons, []);
  assert.equal(p.ball, 0, 'no ball');
  assert.ok(p.ring && p.ring.inner > 0.5 * p.ring.r && p.ring.r < 0.5, 'a thin ring, smaller than the axis symbols');
  const glyph = symbolGlyph('-1');
  assert.equal(glyph.polygons.length, 0);
  assert.deepEqual(glyph.circles, [{ x: 0, y: 0, r: SYMBOL_SIZES.centre, inner: SYMBOL_SIZES.centreInner }]);
  // Drawn open in the key: an even-odd path of two circles, no filled disc.
  const svg = symbolGlyphSvg('-1');
  assert.match(svg, /<path class="sym-glyph-inversion" fill-rule="evenodd" d="M[^"MZ]*ZM[^"MZ]*Z"\/>/);
  assert.doesNotMatch(svg, /<circle/);
});

test('-3 is a filled triangle with an open circle in it', () => {
  const p = pointSymbol(3);
  assert.equal(p.shapes.length, 1);
  const [outline, hole] = p.shapes[0];
  assert.equal(outline.length, 3, 'a triangle');
  assert.ok(hole.length >= 24 && hole.every(([x, y]) => Math.abs(Math.hypot(x, y) - SYMBOL_SIZES.rotoHole) < 1e-9),
    'a round hole');
  // The open circle covers the hole's edge, so no seam shows, and leaves it open inside.
  assert.ok(p.ring.inner < SYMBOL_SIZES.rotoHole && SYMBOL_SIZES.rotoHole < p.ring.r);
  const inradius = SYMBOL_SIZES.rotoinversion * Math.cos(Math.PI / 3);
  assert.ok(p.ring.r < inradius - 0.1, 'the circle leaves the triangle a solid band');
  assert.equal(p.ball, 0);
  // Cut up for the scene: convex, anticlockwise, the triangle less the hole.
  const pieces = shapePolygons(p.shapes[0]);
  for (const piece of pieces) assert.ok(polyArea(piece) > 0 && convex(piece), 'convex, anticlockwise');
  const total = pieces.reduce((s, piece) => s + polyArea(piece), 0);
  assert.ok(Math.abs(total - (polyArea(outline) - polyArea(hole))) < 1e-9, 'the triangle less the hole');
  assert.ok(pieces.every((piece) => piece.every(([x, y]) => Math.hypot(x, y) >= SYMBOL_SIZES.rotoHole - 1e-9)),
    'nothing in the hole');
  // In the key: the triangle and hole as one even-odd path, then the circle.
  const glyph = symbolGlyph('-3');
  assert.equal(glyph.shapes.length, 1);
  assert.deepEqual(glyph.circles, [{ x: 0, y: 0, r: p.ring.r, inner: p.ring.inner }]);
  assert.equal((symbolGlyphSvg('-3').match(/fill-rule="evenodd"/g) || []).length, 2);
});

test('-4 and -6: an open n-gon holding the lens or triangle of their axis, corner to corner', () => {
  const radius = SYMBOL_SIZES.rotoinversion;
  for (const order of [4, 6]) {
    const p = pointSymbol(order);
    assert.equal(p.ring, null, `-${order}: no centre of symmetry`);
    assert.ok(p.ball > 0, `-${order}: a small ball marks the point in 3D`);
    const [outline, inner] = p.shapes[0];
    assert.deepEqual(outline, symbolOutline(order, radius));
    assert.ok(inner.every(([x, y], k) => Math.abs(x - outline[k][0] * SYMBOL_SIZES.rotoinversionInner) < 1e-12
      && Math.abs(y - outline[k][1] * SYMBOL_SIZES.rotoinversionInner) < 1e-12), 'open: the same n-gon scaled in');
    const corners = new Set(outline.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`));
    const [mark] = p.polygons;
    const far = mark.filter(([x, y]) => Math.abs(Math.hypot(x, y) - radius) < 1e-9).map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`);
    if (order === 4) {
      // The lens: its two points on opposite corners of the square.
      assert.equal(far.length, 2, '-4: the lens reaches two corners');
      assert.ok(far.every((key) => corners.has(key)), '-4: on the corners');
    } else {
      // The triangle: on alternate corners of the hexagon.
      assert.equal(mark.length, 3);
      assert.ok(far.length === 3 && far.every((key) => corners.has(key)), '-6: on alternate corners');
    }
    for (const piece of shapePolygons(p.shapes[0])) assert.ok(polyArea(piece) > 0 && convex(piece));
  }
});
