// The Symmetry elements card's key and legend, and the screw subscripts in
// the scene (ui/BackendPanel/MoyoWASM.js, ui/SymmetryLegendWidget.js,
// render/symmetrySymbols.js, render/SymmetryElementsModule.js).
//
// What a and b mean follows the axes the letters are read in: corundum (R-3c)
// drawn in its rhombohedral cell lists b with the glide (0,½,0) and a with
// (½,0,0), the plain ½b and ½a of that cell (ITA Vol. A, Table 1.3.1), and
// its key and legend say so; a hexagonal cell keeps the orthohexagonal
// meanings, ½(a+2b) for b.
'use strict';
const H = require('../harness');

function poscar(title, lattice, species, sites) {
  const counts = species.map((s) => sites.filter((x) => x[0] === s).length);
  const ordered = species.flatMap((s) => sites.filter((x) => x[0] === s));
  return [title, '1.0', ...lattice.map((r) => r.map((v) => v.toFixed(6)).join(' ')), species.join(' '), counts.join(' '),
    'Direct', ...ordered.map(([, p]) => p.map((v) => (((v % 1) + 1) % 1).toFixed(6)).join(' ')), ''].join('\n');
}

const hex = (a, c) => [[a, 0, 0], [-a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]];

// Corundum (R-3c) in rhombohedral axes: a third of the hexagonal cell, the
// 3-fold along [111] (as tests/symmetrycells.test.js builds it).
const CORUNDUM_RH = (() => {
  const [A, B, C] = hex(4.759, 12.991);
  const comb = (p, q, r) => [0, 1, 2].map((k) => (p * A[k] + q * B[k] + r * C[k]) / 3);
  const x = 0.3523;
  const y = 0.556;
  return poscar('Al2O3 rhombohedral axes', [comb(2, 1, 1), comb(-1, 1, 1), comb(-1, -2, 1)], ['Al', 'O'], [
    ['Al', [x, x, x]], ['Al', [0.5 - x, 0.5 - x, 0.5 - x]], ['Al', [-x, -x, -x]], ['Al', [x + 0.5, x + 0.5, x + 0.5]],
    ['O', [y, 0.5 - y, 0.25]], ['O', [0.25, y, 0.5 - y]], ['O', [0.5 - y, 0.25, y]],
    ['O', [-y, y + 0.5, 0.75]], ['O', [0.75, -y, y + 0.5]], ['O', [y + 0.5, 0.75, -y]],
  ]);
})();

// Mg, P6_3/mmc, its conventional cell: b glides read in the orthohexagonal cell.
const MG = poscar('Mg', hex(3.209, 5.211), ['Mg'], [['Mg', [1 / 3, 2 / 3, 0.25]], ['Mg', [2 / 3, 1 / 3, 0.75]]]);

async function load(page, text, name) {
  await page.evaluate(async ({ text, name }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, name);
  }, { text, name });
  await page.waitForTimeout(1500);
}

async function openSymmetry(page) {
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('symmetry'));
  await page.waitForTimeout(1500);
}

/** Show the elements, answering the cell question with `answer` if it is asked; whether it was. */
async function showElements(page, answer = 'symCellHere') {
  await H.clickById(page, 'symElShowBtn');
  let asked = false;
  for (let i = 0; i < 60; i += 1) {
    const state = await page.evaluate(async () => {
      const modal = document.getElementById('confirmModal');
      const render = await import('./render/index.js');
      return { open: !!modal && !modal.hidden, drawn: !!render.symmetryElementsModel() };
    });
    if (state.open) {
      asked = true;
      await H.clickById(page, answer);
    }
    if (state.drawn && !state.open) break;
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(500);
  return asked;
}

async function hide(page) {
  await page.evaluate(() => document.getElementById('symElShowBtn').click());
  await page.waitForTimeout(400);
}

/** The key's rows and the legend's, for some symbols: their short text and their tooltip. */
function keyAndLegend(page, symbols) {
  return page.evaluate(async (symbols) => {
    const widget = await import('./ui/SymmetryLegendWidget.js');
    const render = await import('./render/index.js');
    render.setSymmetryElementFamilies({ planes: true, axes: true, inversion: true });
    render.setSymmetryView({ kind: 'all' });
    widget.setSymmetryLegendEnabled(true);
    await new Promise((r) => setTimeout(r, 300));
    const out = {};
    for (const symbol of symbols) {
      const key = document.querySelector(`#symElResult .sym-el-key-row[data-symbol="${symbol}"]`);
      const legend = document.querySelector(`.symel-legend-row[data-symbol="${symbol}"]`);
      out[symbol] = {
        key: key?.querySelector('.sym-el-key-text')?.textContent ?? null,
        keyTitle: key?.getAttribute('title') ?? null,
        legend: legend?.querySelector('.symel-legend-text')?.textContent ?? null,
        legendTitle: legend?.getAttribute('title') ?? null,
      };
    }
    const model = render.symmetryElementsModel();
    out.glides = {};
    for (const e of model.elements.filter((el) => el.family === 'planes' && symbols.includes(el.symbol))) {
      out.glides[e.symbol] = e.glide;
    }
    out.cell = model.info.cell;
    widget.setSymmetryLegendEnabled(false);
    return out;
  }, symbols);
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);

  // --- B: a and b in rhombohedral axes ----------------------------------------
  await load(page, CORUNDUM_RH, 'corundum_rh');
  await openSymmetry(page);
  await showElements(page, 'symCellHere');
  const rh = await keyAndLegend(page, ['a', 'b']);
  H.check('corundum in rhombohedral axes: b glides (0,½,0) and a (½,0,0) in the list',
    rh.glides.b?.join() === '0,0.5,0' && rh.glides.a?.join() === '0.5,0,0' && rh.cell?.rhombohedral === true,
    JSON.stringify({ glides: rh.glides, cell: rh.cell }));
  H.check('...the key says ½b and ½a, as the list and Table 1.3.1 do',
    rh.b.key === 'glide plane, ½b shift' && rh.a.key === 'glide plane, ½a shift'
      && /move ½b$/.test(rh.b.keyTitle?.split('\n')[0] ?? '') && /move ½a$/.test(rh.a.keyTitle?.split('\n')[0] ?? ''),
    JSON.stringify({ a: rh.a, b: rh.b }));
  H.check('...and so does the legend',
    rh.b.legend === 'glide plane, ½b shift' && rh.a.legend === 'glide plane, ½a shift'
      && !/a\+2b|an a axis/.test(`${rh.a.legendTitle}${rh.b.legendTitle}`),
    JSON.stringify({ a: rh.a, b: rh.b }));
  await hide(page);

  await load(page, MG, 'Mg_hcp');
  await openSymmetry(page);
  await showElements(page, 'symCellHere');
  const mg = await keyAndLegend(page, ['b']);
  H.check('a hexagonal cell keeps the orthohexagonal b, ½(a+2b), in the key and the legend',
    mg.b.key === 'glide plane, ½(a+2b)-type shift' && mg.b.legend === 'glide plane, ½(a+2b)-type shift',
    JSON.stringify(mg.b));
  await hide(page);

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
