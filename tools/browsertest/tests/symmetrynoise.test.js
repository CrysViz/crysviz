// The Symmetry window's elements for structures that are not exact: atoms a
// little off (a relaxation's 1e-3 Å), coordinates written to four decimals.
// moyo's operations for those are an exact group seen from an origin a hair
// off; the card draws them as the ideal structure's (symmetryElements.js
// idealOperations), so every count in the key, every element and every
// listed position is the exact structure's - every copy on a cell face on
// both faces (Pnma's 19 2₁ axes and 27 inversion centres, not 12 and 8).
// The card says so ("Slightly off its exact symmetry ...") for a structure
// that is off, in the conventional cell and in a cell drawn in as it is, and
// not for an exact one or the symmetrised cell Make the conventional cell
// adds.
'use strict';
const H = require('../harness');

function rng(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/**
 * Sites through the operations (xyz strings), as a POSCAR; `noise` Å moves every atom, `decimals` rounds Cartesian
 * coordinates, `repeat` makes an n1×n2×n3 supercell of it.
 */
function poscar(title, conventional, ops, sites, { noise = 0, decimals = null, seed = 1, repeat = [1, 1, 1] } = {}) {
  const apply = (xyz, p) => xyz.split(',').map((part) => {
    let v = 0;
    for (const term of part.replace(/-/g, '+-').split('+').filter(Boolean)) {
      const m = term.match(/^(-?)([xyz])$/);
      if (m) v += (m[1] ? -1 : 1) * p['xyz'.indexOf(m[2])];
      else { const [a, b] = term.split('/'); v += Number(a) / Number(b || 1); }
    }
    return ((v % 1) + 1) % 1;
  });
  const species = [];
  const inCell = [];
  for (const [el, p] of sites) {
    if (!species.includes(el)) species.push(el);
    for (const op of ops) {
      const q = apply(op, p);
      if (!inCell.some(([e, r]) => e === el && r.every((v, i) => Math.abs(((v - q[i] + 1.5) % 1) - 0.5) < 1e-6))) inCell.push([el, q]);
    }
  }
  const lattice = conventional.map((r, i) => r.map((v) => v * repeat[i]));
  const positions = [];
  for (let a = 0; a < repeat[0]; a += 1) {
    for (let b = 0; b < repeat[1]; b += 1) {
      for (let c = 0; c < repeat[2]; c += 1) {
        for (const [el, q] of inCell) positions.push([el, [(q[0] + a) / repeat[0], (q[1] + b) / repeat[1], (q[2] + c) / repeat[2]]]);
      }
    }
  }
  const rand = rng(seed);
  const cart = (f) => [0, 1, 2].map((k) => f[0] * lattice[0][k] + f[1] * lattice[1][k] + f[2] * lattice[2][k]);
  const lines = positions.map(([el, f]) => {
    let x = cart(f).map((v) => v + (noise ? (rand() - 0.5) * 2 * noise / Math.sqrt(3) : 0));
    if (decimals !== null) x = x.map((v) => Number(v.toFixed(decimals)));
    return [el, x];
  });
  const L = decimals !== null ? lattice.map((r) => r.map((v) => Number(v.toFixed(decimals)))) : lattice;
  const ordered = species.flatMap((s) => lines.filter(([el]) => el === s));
  return [title, '1.0', ...L.map((r) => r.map((v) => v.toFixed(10)).join(' ')), species.join(' '),
    species.map((s) => lines.filter(([el]) => el === s).length).join(' '), 'Cartesian',
    ...ordered.map(([, x]) => x.map((v) => v.toFixed(10)).join(' ')), ''].join('\n');
}

const NOTE = 'Slightly off its exact symmetry (relaxed or rounded): the elements are drawn for the symmetrised structure, '
  + 'within the tolerance 0.01 Å.';
// A conventional cell of its group says it once, with the cell: "Drawn in this
// cell, a conventional cell of Pnma. It is slightly off ...".
const isNote = (text) => text === NOTE || /^Drawn in this cell, a conventional cell of \S+\. It is slightly off its exact symmetry \(relaxed or rounded\), so the elements are those of the symmetrised structure \(tolerance 0\.01 Å\)\.$/.test(text ?? '');
const PNMA_OPS = ['x,y,z', '-x+1/2,-y,z+1/2', '-x,y+1/2,-z', 'x+1/2,-y+1/2,-z+1/2', '-x,-y,-z', 'x+1/2,y,-z+1/2', 'x,-y+1/2,z',
  '-x+1/2,y+1/2,z+1/2'];
const PNMA_CELL = [[5.1, 0, 0], [0, 6.3, 0], [0, 0, 7.2]];
const PNMA_SITES = [['Si', [0.1371, 0.3513, 0.4127]], ['O', [0.3319, 0.0823, 0.2291]]];
const RUTILE_OPS = ['x,y,z', '-x,-y,z', '-y+1/2,x+1/2,z+1/2', 'y+1/2,-x+1/2,z+1/2', '-x+1/2,y+1/2,-z+1/2', 'x+1/2,-y+1/2,-z+1/2',
  'y,x,-z', '-y,-x,-z', '-x,-y,-z', 'x,y,-z', 'y+1/2,-x+1/2,-z+1/2', '-y+1/2,x+1/2,-z+1/2', 'x+1/2,-y+1/2,z+1/2',
  '-x+1/2,y+1/2,z+1/2', '-y,-x,z', 'y,x,z'];
const RUTILE_CELL = [[4.594, 0, 0], [0, 4.594, 0], [0, 0, 2.959]];
const RUTILE_SITES = [['Ti', [0, 0, 0]], ['O', [0.3053, 0.3053, 0]]];

async function load(page, text, name) {
  await page.evaluate(async ({ text, name }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, name);
  }, { text, name });
  await page.waitForTimeout(1500);
}

async function openSymmetry(page) {
  await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    pm.openPanel('symmetry');
  });
  await page.waitForTimeout(1000);
}

/**
 * Show the elements (drawn in the cell on screen if asked, or in the conventional cell with `choice`
 * 'symCellConventional'), Everything, and read the key, the elements and the card's notes back.
 */
async function show(page, choice = 'symCellHere') {
  await page.evaluate(async (choice) => {
    const render = await import('./render/index.js');
    const open = () => {
      const modal = document.getElementById('confirmModal');
      return !!modal && !modal.hidden;
    };
    document.getElementById('symElShowBtn').click();
    for (let i = 0; i < 3000 && !render.symmetryElementsModel(); i += 1) {
      if (open() && document.getElementById(choice)) document.getElementById(choice).click();
      await new Promise((r) => setTimeout(r, 10));
    }
  }, choice);
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#symElResult [data-view="all"]')?.click());
  await page.waitForTimeout(800);
  return page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const box = document.getElementById('symElResult');
    const els = model?.elements ?? [];
    return {
      hm: model?.info?.hm ?? null,
      key: [...(box?.querySelectorAll('.sym-el-key-row') ?? [])].map((r) => `${r.dataset.symbol} ${r.querySelector('.sym-el-key-count')?.textContent.trim()}`),
      texts: els.map((e) => e.text).sort(),
      operations: els.flatMap((e) => e.operations).filter((o) => /[xyz]0|[+-]0(?![.\d/])/.test(o)),
      listed: [...(box?.querySelectorAll('.sym-el-item') ?? [])].map((li) => `${li.querySelector('.sym-el-symbol')?.textContent} ${li.querySelector('.sym-el-locus')?.textContent} : ${[...li.querySelectorAll('.sym-el-pos')].map((b) => b.textContent).join(' ; ')}`).sort(),
      counts: Object.fromEntries([...new Set(els.map((e) => e.symbol))].map((s) => [s, els.filter((e) => e.symbol === s).length])),
      note: box?.querySelector('.sym-el-symmetrised-note')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      noteTitle: box?.querySelector('.sym-el-symmetrised-note')?.getAttribute('title') ?? null,
      cellNote: !!box?.querySelector('.sym-el-cell-note'),
    };
  });
}

async function hide(page) {
  await page.evaluate(() => document.getElementById('symElShowBtn').click());
  await page.waitForTimeout(400);
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);
  await openSymmetry(page);

  for (const [name, cell, ops, sites, expect] of [
    ['Pnma', PNMA_CELL, PNMA_OPS, PNMA_SITES, { '2_1': 19, '-1': 27 }],
    ['P4_2/mnm (rutile)', RUTILE_CELL, RUTILE_OPS, RUTILE_SITES, {}],
  ]) {
    await load(page, poscar(`${name} exact`, cell, ops, sites), `${name}_exact`);
    const exact = await show(page);
    await hide(page);
    for (const [what, options] of [['atoms moved by up to 1e-3 Å', { noise: 1e-3, seed: 7 }], ['Cartesian coordinates to four decimals', { decimals: 4 }]]) {
      await load(page, poscar(`${name} ${what}`, cell, ops, sites, options), `${name}_${what.replace(/\W+/g, '_')}`);
      const got = await show(page);
      console.log(`${name}, ${what}: ${got.hm}; key ${got.key.join(', ')} (exact: ${exact.key.join(', ')})`);
      H.check(`${name}, ${what}: the key counts the exact structure's elements`,
        got.hm === exact.hm && got.key.length > 0 && got.key.join('|') === exact.key.join('|')
          && Object.entries(expect).every(([s, n]) => got.counts[s] === n),
        JSON.stringify({ got: got.key, exact: exact.key, counts: got.counts }));
      H.check(`${name}, ${what}: the same elements, every copy on a face on both faces`,
        got.texts.join('\n') === exact.texts.join('\n'),
        JSON.stringify({ missing: exact.texts.filter((t) => !got.texts.includes(t)).slice(0, 4), extra: got.texts.filter((t) => !exact.texts.includes(t)).slice(0, 4) }));
      H.check(`${name}, ${what}: the same listed positions, no "x0" or "+0" in an operation`,
        got.listed.join('\n') === exact.listed.join('\n') && got.operations.length === 0,
        JSON.stringify({ listed: got.listed.filter((t) => !exact.listed.includes(t)).slice(0, 3), malformed: got.operations.slice(0, 3) }));
      // Pnma's and rutile's cells are along x, y, z with half-edges of four
      // decimals: rounding x and ½a - x alike keeps the structure exact.
      H.check(`${name}, ${what}: the note says it is drawn symmetrised when the atoms are off, and only then`,
        options.noise ? isNote(got.note) && /^The symmetry operations miss the atoms by up to [\d.e-]+ Å; the operations were moved/.test(got.noteTitle ?? '')
          : got.note === null,
        JSON.stringify({ note: got.note, title: got.noteTitle }));
      await hide(page);
    }
    H.check(`${name} exact: no note`, exact.note === null, JSON.stringify(exact.note));
  }

  // Rounded in a cell whose edges are no short decimals: off by up to 5e-5 Å, and said so.
  const odd = PNMA_CELL.map((r) => r.map((v) => v * 1.0123457));
  await load(page, poscar('Pnma odd cell, four decimals', odd, PNMA_OPS, PNMA_SITES, { decimals: 4 }), 'Pnma_odd_four_decimals');
  const rounded = await show(page);
  H.check('Pnma rounded to four decimals in an odd cell: the note', isNote(rounded.note) && rounded.hm === 'Pnma',
    JSON.stringify({ hm: rounded.hm, note: rounded.note, title: rounded.noteTitle }));
  await hide(page);

  // Draw in this cell: a relaxed 2×1×1 supercell says so with the cell note; Make the conventional cell draws
  // moyo's symmetrised cell, which is exact.
  await load(page, poscar('Pnma 2x1x1 relaxed', PNMA_CELL, PNMA_OPS, PNMA_SITES, { noise: 1e-3, seed: 11, repeat: [2, 1, 1] }), 'Pnma_2x1x1_relaxed');
  const here = await show(page);
  H.check('relaxed Pnma 2×1×1, Draw in this cell: the note, with the cell note', here.note === NOTE && here.cellNote,
    JSON.stringify({ hm: here.hm, note: here.note, cellNote: here.cellNote }));
  await hide(page);
  await load(page, poscar('Pnma 2x1x1 relaxed again', PNMA_CELL, PNMA_OPS, PNMA_SITES, { noise: 1e-3, seed: 12, repeat: [2, 1, 1] }), 'Pnma_2x1x1_relaxed_again');
  const symmetrised = await show(page, 'symCellConventional');
  H.check('relaxed Pnma 2×1×1, Make the conventional cell: drawn in the exact cell, no note',
    symmetrised.hm === 'Pnma' && symmetrised.note === null && !symmetrised.cellNote, JSON.stringify({ hm: symmetrised.hm, note: symmetrised.note }));
  await hide(page);

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
