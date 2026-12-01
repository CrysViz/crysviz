// The cubic groups' general glides g₁ and g₂ (ui/BackendPanel/
// symmetryElements.js, cubicGeneralGlide; render/symmetrySymbols.js).
//
// The International Tables' extended symbols of the cubic groups (Vol. A,
// Table 4.3.2.1) write g, g₁ and g₂ for the glides on planes normal to <110>:
// "The glide planes g, g₁ and g₂ have the glide components g(½,½,0),
// g₁(¼,¼,0) and g₂(¼,¼,½)." The extended symbol lists every glide of a
// plane, one per centring vector; the card letters a plane once, by its most
// specific letter, so a g the Tables list on a mirror (Fm-3m's 2/m 2/g) is
// that mirror here. The expectations below are the table's, read per plane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { symmetryElementsInCell, centringVectors, letterAxes } from '../../docs/ui/BackendPanel/symmetryElements.js';
import {
  CHAR_WIDTH, GLYPH_HALF, SYMMETRY_SYMBOLS, isGeneralGlide, letterLineStyle, sortSymbols, subscriptScrews,
  symbolGlyph, symbolGlyphSvg, symbolLabel, symbolMeaning, textAdvance, textQuads, textWidth,
} from '../../docs/render/symmetrySymbols.js';

// --- the tables' settings --------------------------------------------------

function parseXyz(text) {
  const rotation = [];
  const translation = [];
  for (const part of text.split(',')) {
    const coeff = [0, 0, 0];
    let shift = 0;
    for (const term of part.trim().replace(/-/g, '+-').split('+').filter(Boolean)) {
      const m = term.match(/^(-?)(\d*)([xyz])$/);
      if (m) {
        coeff['xyz'.indexOf(m[3])] += (m[1] ? -1 : 1) * (m[2] ? Number(m[2]) : 1);
      } else {
        const [num, den] = term.split('/');
        shift += Number(num) / (den ? Number(den) : 1);
      }
    }
    rotation.push(...coeff);
    translation.push(shift);
  }
  return { rotation, translation };
}

const TABLES = JSON.parse(readFileSync(new URL('../../docs/data/symmetry_basics.json', import.meta.url), 'utf8'));
const settingName = (sg) => `${sg.it_number} ${sg.hm_short.replace(/\s+/g, '')}${sg.it_coordinate_system_code
  ? ` (${sg.it_coordinate_system_code})` : ''}`;
const CUBIC = TABLES.spacegroups.filter((sg) => sg.it_number >= 195);

/** The reference setting's operations (centrings included). */
function tableGroup(number) {
  return TABLES.spacegroups.find((s) => s.is_reference_setting && s.it_number === number).symops_xyz.map(parseXyz);
}

const planes = (els) => els.filter((e) => e.family === 'planes');
/** A plane normal to a <110> direction: two components ±1, one 0. */
const across110 = (e) => e.plane.h.map(Math.abs).sort().join() === '0,1,1';
const sorted = (set) => [...set].sort();

// --- what the Tables list on each plane --------------------------------------

/** x reduced to (-½, ½]. */
function reduce(x) {
  let r = x - Math.round(x);
  if (r <= -0.5 + 1e-9) r += 1;
  return Math.abs(r) < 1e-9 ? 0 : r;
}

/**
 * The glide v on a plane normal to <110> named as the Tables' extended
 * symbols name it, modulo the integer lattice vectors in the plane (the
 * extended symbol's own lattice: one entry per centring vector): with i, j
 * the normal's ±1 components and k its 0, by |v_i| (= |v_j|) and |v_k|.
 */
function tableName(v, h) {
  const i = h.findIndex((c) => c !== 0);
  const k = h.findIndex((c) => c === 0);
  const key = `${Math.abs(reduce(v[i]))},${Math.abs(reduce(v[k]))}`;
  return { '0,0': 'm', '0,0.5': 'axial', '0.5,0': 'g', '0.5,0.5': 'n', '0.25,0': 'g_1', '0.25,0.5': 'g_2' }[key]
    ?? (key.split(',').every((x) => x === '0.25') ? 'd' : `other ${key}`);
}

/**
 * Every glide a plane normal to <110> carries, by the Tables' names: its
 * glide combined with each centring vector that lies in the plane (brought
 * there by an integer step along the normal's first ±1 axis). A plane with
 * both c/2 and (a+b)/2 is the double glide plane e (the diagonal planes of
 * an I cell, I-43m, Im-3m), whose (a+b)/2 is no g of its own.
 */
function carried(e, centrings) {
  const h = e.plane.h;
  const i = h.findIndex((c) => c !== 0);
  const names = new Set();
  for (const c of centrings) {
    const hc = h[0] * c[0] + h[1] * c[1] + h[2] * c[2];
    if (Math.abs(hc - Math.round(hc)) > 1e-9) continue;
    const inPlane = [...c];
    inPlane[i] -= Math.round(hc) / h[i];
    names.add(tableName(e.glide.map((x, k) => x + inPlane[k]), h));
  }
  if (names.has('axial') && names.has('g')) {
    names.delete('axial');
    names.delete('g');
    names.add('e');
  }
  return names;
}

// Table 4.3.2.1, the position across [1-10] (the <110> set), every glide
// the extended symbol writes there that is a g: Pm-3m's 2/m 2₁/g, F-43m's
// m g g₂ g₂, Fm-3c's 2/c 2₁/g₁ 2₁/g₁, ... Every other cubic group has none.
const TABLE_G = {
  215: ['g'], 216: ['g', 'g_2'], 219: ['g_1'], 221: ['g'], 224: ['g'], 225: ['g', 'g_2'], 226: ['g_1'],
  227: ['g', 'g_2'], 228: ['g_1'],
};
// What the card letters g-something. The g of F-43m, Fm-3m and Fd-3m -
// g(½,½,0), half a face diagonal, a lattice vector of F - lies on their
// mirrors (x - y = 0 carries both m and g), and a plane is lettered once, m.
const LETTERED_G = { ...TABLE_G, 216: ['g_2'], 225: ['g_2'], 227: ['g_2'] };

test('cubic groups: the general glides across <110> are the Tables\' g, g₁ and g₂, every setting', () => {
  let checked = 0;
  for (const sg of CUBIC) {
    const ops = sg.symops_xyz.map(parseXyz);
    const centrings = centringVectors(ops);
    const name = settingName(sg);
    const els = planes(symmetryElementsInCell(ops));
    const lettered = new Set(els.filter((e) => isGeneralGlide(e.symbol)).map((e) => e.symbol));
    assert.deepEqual(sorted(lettered), LETTERED_G[sg.it_number] ?? [], `${name}: lettered`);
    // The Tables' list: every glide of every plane across <110>.
    const listed = new Set(els.filter(across110).flatMap((e) => [...carried(e, centrings)]).filter(isGeneralGlide));
    assert.deepEqual(sorted(listed), TABLE_G[sg.it_number] ?? [], `${name}: the extended symbol's g's`);
    for (const e of els) {
      if (!isGeneralGlide(e.symbol)) continue;
      assert.ok(across110(e), `${name}: ${e.text} is across <110>`);
      // The letter is the plane's own glide's name, one of the Tables'.
      assert.ok(carried(e, centrings).has(e.symbol), `${name}: ${e.text} carries ${e.symbol}`);
      assert.equal(tableName(e.glide, e.plane.h), e.symbol, `${name}: ${e.text} glide ${e.glide}`);
      assert.equal(e.conventionalSymbol, e.symbol, `${name}: ${e.text}`);
    }
    // The g the card does not letter is on a mirror, which carries it.
    for (const g of TABLE_G[sg.it_number] ?? []) {
      if (lettered.has(g)) continue;
      const hosts = els.filter((e) => across110(e) && carried(e, centrings).has(g));
      assert.ok(hosts.length > 0 && hosts.every((e) => e.symbol === 'm'), `${name}: ${g} on ${hosts.map((e) => e.text)}`);
    }
    checked += 1;
  }
  assert.equal(checked, CUBIC.length);
  assert.ok(checked >= 36, `${checked} cubic settings`);
});

test('the g₁ and g₂ of the reference settings, plane by plane', () => {
  // x - y = d across [1-10]: the planes the extended symbols list there.
  const along = (number) => planes(symmetryElementsInCell(tableGroup(number)))
    .filter((e) => e.plane.h.join() === '1,-1,0')
    .map((e) => `${e.symbol} ${e.locus}`).sort();
  assert.deepEqual(along(216), ['g_2 x-y=-¼', 'g_2 x-y=-¾', 'g_2 x-y=¼', 'g_2 x-y=¾', 'm x-y=-½', 'm x-y=0',
    'm x-y=½']);
  assert.deepEqual(along(219), ['c x-y=-½', 'c x-y=0', 'c x-y=½', 'g_1 x-y=-¼', 'g_1 x-y=-¾', 'g_1 x-y=¼',
    'g_1 x-y=¾']);
  assert.deepEqual(along(221), ['g x-y=-½', 'g x-y=½', 'm x-y=0'].sort());
  const fm3m = planes(symmetryElementsInCell(tableGroup(225))).filter((e) => e.symbol === 'g_2');
  assert.equal(fm3m.length, 24);
  assert.ok(fm3m.every((e) => e.label === 'g₂' && e.text.startsWith('g₂ ⊥ ') && e.glides.length === 1));
  // Shortest glide of the coset: ¼ of the face diagonal and ½ of the cell edge in the plane.
  const xy = fm3m.find((e) => e.locus === 'x-y=¼');
  assert.deepEqual(xy.glide.map(Math.abs), [0.25, 0.25, 0.5]);
  const yz = fm3m.find((e) => e.plane.h.join() === '0,1,-1');
  assert.deepEqual(yz.glide.map(Math.abs), [0.5, 0.25, 0.25]);
  const fm3c = planes(symmetryElementsInCell(tableGroup(226))).filter((e) => e.symbol === 'g_1');
  assert.equal(fm3c.length, 24);
  assert.ok(fm3c.every((e) => e.label === 'g₁' && e.glide.filter((x) => Math.abs(Math.abs(x) - 0.25) < 1e-9).length === 2
    && e.glide.filter((x) => x === 0).length === 1), fm3c.map((e) => e.glide).join(' | '));
});

test('no g₁ or g₂ outside the cubic groups, and nothing else changes: every setting', () => {
  let settings = 0;
  let renamed = 0;
  for (const sg of TABLES.spacegroups) {
    const ops = sg.symops_xyz.map(parseXyz);
    const name = settingName(sg);
    const els = symmetryElementsInCell(ops);
    // cubic: false reads every general glide as g, as before g₁ and g₂.
    const plain = symmetryElementsInCell(ops, { cubic: false });
    assert.equal(els.length, plain.length, name);
    els.forEach((e, k) => {
      const p = plain[k];
      if (/^g_[12]$/.test(e.symbol)) {
        assert.ok(sg.it_number >= 195, `${name}: ${e.text}`);
        renamed += 1;
        const back = (s) => (s && /^g_[12]$/.test(s) ? 'g' : s);
        assert.deepEqual({ ...e, symbol: 'g', label: 'g', conventionalSymbol: back(e.conventionalSymbol),
          text: e.text.replace(/^g[₁₂]/, 'g') }, p, `${name}: ${e.text}`);
      } else {
        assert.deepEqual(e, p, `${name}: ${e.text}`);
      }
      assert.ok(!/^g_/.test(p.symbol) && !/^g_/.test(p.conventionalSymbol ?? ''), `${name}: ${p.text}`);
    });
    settings += 1;
  }
  assert.ok(settings > 500, `${settings} settings`);
  // F-43m, F-43c, Fm-3m, Fm-3c, Fd-3m, Fd-3c, both origins of the last two.
  assert.equal(renamed, 186);
  // The card's options for a cubic group give the same as the guess.
  for (const number of [216, 219, 221, 225, 226, 227, 228]) {
    assert.deepEqual(symmetryElementsInCell(tableGroup(number), { hexagonal: false, cubic: true }),
      symmetryElementsInCell(tableGroup(number)), `${number}`);
  }
});

// --- the same crystal in another cell ------------------------------------------

const det3 = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
  + m[2] * (m[3] * m[7] - m[4] * m[6]);
const inverse3 = (m) => {
  const d = det3(m);
  return [(m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d];
};
const mul3 = (a, b) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j]
  + a[3 * i + 2] * b[6 + j]));
const apply3 = (m, v) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
const wrap = (x) => { const r = x - Math.floor(x); return r > 1 - 1e-9 ? 0 : r; };
const isInt = (x, tol = 1e-6) => Math.abs(x - Math.round(x)) < tol;
const diag = (a, b, c) => [a, 0, 0, 0, b, 0, 0, 0, c];
const columns = (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
const FCC_PRIMITIVE = [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0];
/** The hexagonal cell with c along the cube's [111]: it keeps one 3-fold. */
const FCC_HEXAGONAL = columns([0.5, -0.5, 0], [0, 0.5, -0.5], [1, 1, 1]);

/** The crystal's operations in the cell x_conv = P x (as symmetrycells.test.mjs builds them). */
function cellOps(ops, P) {
  const inverse = inverse3(P);
  const convCentrings = ops.filter((o) => o.rotation.every((v, k) => v === [1, 0, 0, 0, 1, 0, 0, 0, 1][k]))
    .map((o) => o.translation.map(wrap));
  const generators = [...[0, 1, 2].map((i) => [inverse[i], inverse[3 + i], inverse[6 + i]]),
    ...convCentrings.map((c) => apply3(inverse, c))].map((v) => v.map(wrap));
  const centrings = [[0, 0, 0]];
  const known = (v) => centrings.some((u) => u.every((x, k) => isInt(x - v[k], 1e-7)));
  for (let i = 0; i < centrings.length; i += 1) {
    for (const g of generators) {
      const v = centrings[i].map((x, k) => wrap(x + g[k]));
      if (!known(v)) centrings.push(v);
    }
  }
  const out = new Map();
  for (const { rotation, translation } of ops) {
    const raw = mul3(inverse, mul3(rotation, P));
    if (!raw.every((v) => isInt(v, 1e-9))) continue;
    const W = raw.map((v) => Math.round(v) + 0);
    for (const c of centrings) {
      const t = apply3(inverse, translation).map((v, k) => wrap(v + c[k]));
      out.set(`${W.join()}|${t.map((v) => Math.round(v * 1e6)).join()}`, { rotation: W, translation: t });
    }
  }
  return [...out.values()];
}

/** The planes' letters, shown/conventional, counted. */
function letterPairs(els) {
  const counts = new Map();
  for (const e of planes(els)) {
    const key = `${e.symbol}/${e.conventionalSymbol}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort().map(([k, n]) => `${k}:${n}`).join(' ');
}

test('another cell of a cubic crystal names g₁ and g₂ as its conventional cell does', () => {
  // As the card asks (MoyoWASM.js): the group's number says cubic.
  const card = { hexagonal: false, cubic: true };
  for (const [what, number, P, frame, want] of [
    ['Fm-3m primitive cell', 225, FCC_PRIMITIVE, 'conventional', 'e/e:6 g_2/g_2:18 m/m:15'],
    ['Fm-3c primitive cell', 226, FCC_PRIMITIVE, 'conventional', 'a/a:4 b/b:4 c/c:4 e/e:6 g_1/g_1:18 m/m:3'],
    ['Fd-3m primitive cell', 227, FCC_PRIMITIVE, 'conventional', 'd/d:9 g_2/g_2:15 m/m:15'],
    ['Fm-3m (111) hexagonal cell', 225, FCC_HEXAGONAL, 'conventional', 'g_2/g_2:8 m/m:5'],
    ['Fd-3m 2×2×2', 227, diag(2, 2, 2), 'reduced', 'd/d:27 g_2/g_2:45 m/m:45'],
    ['Fm-3m 2×1×1', 225, diag(2, 1, 1), 'reduced', 'e/e:8 g_2/g_2:8 m/m:17'],
    ['Fd-3c 1×1×3', 228, diag(1, 1, 3), 'reduced', 'c/c:7 d/d:23 g_1/g_1:7'],
    ['Fm-3m with a and b swapped', 225, [0, 1, 0, 1, 0, 0, 0, 0, -1], 'own', 'e/e:6 g_2/g_2:24 m/m:27'],
    ['F-43m 2×2×1 of the primitive cell', 216, mul3(FCC_PRIMITIVE, diag(2, 2, 1)), 'conventional', 'g_2/g_2:10 m/m:8'],
    ['Pm-3m 2×2×2', 221, diag(2, 2, 2), 'reduced', 'g/g:24 m/m:33'],
  ]) {
    const ops = cellOps(tableGroup(number), P);
    assert.equal(letterAxes(P, ops).frame, frame, what);
    assert.equal(letterPairs(symmetryElementsInCell(ops, { conventional: P, ...card })), want, what);
    // cubic: false is the old reading, g for both.
    assert.equal(letterPairs(symmetryElementsInCell(ops, { conventional: P, hexagonal: false, cubic: false })),
      want.replace(/g_[12]/g, 'g'), `${what}, cubic: false`);
  }
  // Left out, the 3-folds the cell keeps decide, as for `hexagonal`: a cell
  // keeping one of the four (or none) is not taken for cubic, which is why
  // the card says.
  for (const [number, P] of [[225, FCC_HEXAGONAL], [225, diag(2, 1, 1)], [228, diag(1, 1, 3)]]) {
    const els = symmetryElementsInCell(cellOps(tableGroup(number), P), { conventional: P, hexagonal: false });
    assert.ok(!planes(els).some((e) => /^g_/.test(e.symbol)), `${number} ${P}`);
  }
  for (const P of [FCC_PRIMITIVE, diag(2, 2, 2)]) {
    const els = symmetryElementsInCell(cellOps(tableGroup(225), P), { conventional: P });
    assert.ok(planes(els).some((e) => e.symbol === 'g_2'), `225 ${P}: all four 3-folds kept`);
  }
  // A sheared re-setting reads its own axes, which are no cube's: its own
  // letters are no g₁ or g₂, its conventional ones are.
  const sheared = [1, 1, 0, 0, 1, 0, 0, 0, 1];
  const els = symmetryElementsInCell(cellOps(tableGroup(225), sheared), { conventional: sheared, ...card });
  assert.ok(!planes(els).some((e) => /^g_/.test(e.symbol)));
  assert.ok(planes(els).some((e) => e.conventionalSymbol === 'g_2'));
  // A hexagonal crystal is never read so, whatever it is told about 3-folds.
  const p6 = symmetryElementsInCell(tableGroup(191), { hexagonal: true, cubic: false });
  assert.ok(!planes(p6).some((e) => /^g_/.test(e.symbol)));
});

// --- the key, the list and the letters -----------------------------------------

test('g₁ and g₂ in the key: after g, written with a subscript, meaning the Tables\' glides', () => {
  assert.deepEqual(SYMMETRY_SYMBOLS.slice(SYMMETRY_SYMBOLS.indexOf('e'), SYMMETRY_SYMBOLS.indexOf('6')),
    ['e', 'g', 'g_1', 'g_2']);
  assert.deepEqual(sortSymbols(['2_1', 'g_2', 'm', 'g', 'g_1', '-1']), ['m', 'g', 'g_1', 'g_2', '2_1', '-1']);
  assert.equal(symbolLabel('g_1'), 'g₁');
  assert.equal(subscriptScrews('g_2'), 'g₂');
  assert.deepEqual(['g', 'g_1', 'g_2', 'e', 'n', 'g_3', '2_1', 'g1'].map(isGeneralGlide),
    [true, true, true, false, false, false, false, false]);
  const one = symbolMeaning('g_1');
  const two = symbolMeaning('g_2');
  assert.equal(one.family, 'planes');
  assert.equal(one.tint, 'glide');
  assert.equal(one.line, 'g₁ — general glide plane: mirror, then glide ¼ of a face diagonal, (¼,¼,0), as the '
    + 'International Tables\' extended symbols name it (vector in the tooltip)');
  assert.equal(two.line, 'g₂ — general glide plane: mirror, then glide ¼ of a face diagonal and ½ of the cell '
    + 'edge in the plane, (¼,¼,½), as the International Tables\' extended symbols name it (vector in the tooltip)');
  assert.deepEqual([one.short, two.short], ['glide plane, (¼,¼,0) shift', 'glide plane, (¼,¼,½) shift']);
  // The same in a hexagonal group's context (none has them; nothing breaks).
  assert.equal(symbolMeaning('g_2', { hexagonal: true }).line, two.line);
  assert.equal(symbolMeaning('g_3'), null);
  // The outline as the plane's: g₁ dashed like g, g₂ dash-dot like n.
  assert.deepEqual(['g', 'g_1', 'g_2', 'n'].map(letterLineStyle), ['dashed', 'dashed', 'dash-dot', 'dash-dot']);
});

/** Bounding box of quads. */
function box(quads) {
  const pts = quads.flat();
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

test('the stroke font sets g₁\'s digit small and low beside the g, as a screw\'s subscript', () => {
  const h = 2;
  const g = textQuads('g', h);
  const gSub = textQuads('g_1', h);
  // The g as it was, then the digit.
  assert.deepEqual(gSub.slice(0, g.length), g);
  const digit = box(gSub.slice(g.length));
  const letter = box(g);
  assert.ok(digit.left > letter.right, `beside it: ${digit.left} > ${letter.right}`);
  // Half the letter's height (a 1 is cap height in its box), its baseline a
  // fifth of the letter's height below the letter's: under the x-height
  // (0.62), above the g's descender.
  assert.ok(Math.abs((digit.top - digit.bottom) - 0.5 * h) < 0.1 * h, `${digit.top - digit.bottom}`);
  assert.ok(digit.bottom < 0 && digit.bottom > letter.bottom, `${digit.bottom} vs ${letter.bottom}`);
  assert.ok(digit.top < 0.62 * h, `${digit.top}`);
  // Widths: the g alone as before (one box); g_1 is wider by the small digit.
  assert.equal(textWidth('g', h), CHAR_WIDTH * h);
  assert.ok(Math.abs(textWidth('g_1', h) - (CHAR_WIDTH * h * 1.1 + CHAR_WIDTH * h * 0.5)) < 1e-12);
  assert.ok(Math.abs(textAdvance('ab', h) - 2 * CHAR_WIDTH * h * 1.1) < 1e-12, 'plain text as before');
  assert.deepEqual(textQuads('12', h).length, [...textQuads('1', h), ...textQuads('2', h)].length);
  // The key's tile: the g₁ and g₂ glyphs fit their box, the label centred on the tile.
  for (const symbol of ['g', 'g_1', 'g_2']) {
    const glyph = symbolGlyph(symbol);
    const points = [...glyph.polygons, ...glyph.faces].flat();
    assert.ok(points.every(([x, y]) => Math.abs(x) <= GLYPH_HALF && Math.abs(y) <= GLYPH_HALF), symbol);
    assert.match(symbolGlyphSvg(symbol), /class="sym-glyph-glide"/);
  }
  const tileLetter = (symbol) => {
    const all = symbolGlyph(symbol).polygons;
    // The letter's quads are the last ones (after the outline's dashes).
    const quads = textQuads(symbol, 1.15).length;
    return box(all.slice(all.length - quads));
  };
  for (const symbol of ['g_1', 'g_2']) {
    const b = tileLetter(symbol);
    assert.ok(Math.abs((b.left + b.right) / 2) < 0.15, `${symbol} centred: ${b.left} ${b.right}`);
  }
  // g₂'s outline is n's (dash-dot all round), g₁'s is g's.
  const outline = (symbol) => symbolGlyph(symbol).polygons.length - textQuads(symbol, 1.15).length;
  assert.equal(outline('g_1'), outline('g'));
  assert.equal(outline('g_2'), outline('n'));
});
