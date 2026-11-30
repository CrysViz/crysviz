// render/symmetrySymbols.js: the glyphs of the screw axes and what the key
// says about them and about the glide planes.
//
// The screw symbols are pinned to the International Tables (Vol. A, symbols
// of symmetry axes normal to the plane of projection) as Ulrich Müller's
// cryst font draws them (CTAN fonts/cryst, which follows the Tables): an
// n-gon with n/gcd(n, m) tails on evenly spaced corners and nothing inside,
// sweeping anticlockwise for a right-handed screw and clockwise for a
// left-handed one when the axis points at the viewer; 2₁, 4₂ and 6₃ have no
// hand and the Tables draw them clockwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLANE_RULE, SCREW_RULE, barbCount, dashPattern, screwBarbs, screwHand, screwTurn, symbolGlyph, symbolMeaning,
  symbolOutline,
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

test('the plane rule says the dash styles the planes are drawn with', () => {
  const style = (letter) => ({ 2: 'dashed', 4: 'dash-dot', 6: 'dash-dot-dot' })[dashPattern(letter, 1).length];
  const groups = {};
  for (const letter of 'abcndeg') (groups[style(letter)] ??= []).push(letter);
  assert.deepEqual(groups, { dashed: ['a', 'b', 'c'], 'dash-dot': ['n', 'e', 'g'], 'dash-dot-dot': ['d'] });
  assert.match(PLANE_RULE, /solid for a mirror/);
  assert.match(PLANE_RULE, /dashed for a, b, c/);
  assert.match(PLANE_RULE, /dash-dot for n, e, g/);
  assert.match(PLANE_RULE, /dash-dot-dot for d/);
  // dash-dot: one dot per period; dash-dot-dot: two.
  assert.equal(dashPattern('n', 1)[2] < dashPattern('n', 1)[0], true);
  assert.equal(dashPattern('d', 1)[2] === dashPattern('d', 1)[4] && dashPattern('d', 1)[2] < 1, true);
});
