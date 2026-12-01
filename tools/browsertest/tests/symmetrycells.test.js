// The Symmetry window's "which cell" question and drawing in the cell on
// screen, for cells moyo standardises in another frame
// (ui/BackendPanel/symmetryFrame.js, MoyoWASM.js).
//
// Quick in a big cell: a 512-atom 4×4×4 diamond supercell (12288 operations)
// asks its question about as soon as moyo is done, and draws in the cell
// after; the asymmetric unit's question too. (The true operations used to be
// matched atom by atom for every operation, three times, before the question
// showed: minutes.) And exactly right: a hexagonal cell whose origin is
// elsewhere is the conventional cell with its origin elsewhere, not "not in
// the conventional setting"; a uniform hexagonal supercell is "2×2×3"; a
// textbook Pban cell, which moyo hands back with a and b swapped, is a
// conventional cell of its group - drawn in straight away, without the
// question, its symbol reading 2/b along [100] and 2/a along [010] in its own
// axes, the card offering the symmetrised standard cell - while the
// asymmetric unit, which needs that standard cell, still asks, and says so.
'use strict';
const H = require('../harness');

function poscar(title, lattice, species, sites) {
  const counts = species.map((s) => sites.filter((x) => x[0] === s).length);
  const ordered = species.flatMap((s) => sites.filter((x) => x[0] === s));
  return [title, '1.0', ...lattice.map((r) => r.map((v) => v.toFixed(6)).join(' ')), species.join(' '), counts.join(' '),
    'Direct', ...ordered.map(([, p]) => p.map((v) => (((v % 1) + 1) % 1).toFixed(6)).join(' ')), ''].join('\n');
}

const SI_444 = (() => {
  const base = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5], [0.25, 0.25, 0.25], [0.75, 0.75, 0.25], [0.75, 0.25, 0.75], [0.25, 0.75, 0.75]];
  const n = 4;
  const sites = [];
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) for (let k = 0; k < n; k += 1) {
    for (const p of base) sites.push(['Si', [(p[0] + i) / n, (p[1] + j) / n, (p[2] + k) / n]]);
  }
  return poscar('Si 4x4x4', [[5.43 * n, 0, 0], [0, 5.43 * n, 0], [0, 0, 5.43 * n]], ['Si'], sites);
})();

const hex = (a, c) => [[a, 0, 0], [-a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]];
const HCP = [[1 / 3, 2 / 3, 1 / 4], [2 / 3, 1 / 3, 3 / 4]];
const HCP_SHIFTED = poscar('Mg hcp origin elsewhere', hex(3.209, 5.211), ['Mg'],
  HCP.map((p) => ['Mg', [p[0] + 0.1, p[1] + 0.2, p[2] + 0.3]]));
const HCP_223 = (() => {
  const sites = [];
  for (let i = 0; i < 2; i += 1) for (let j = 0; j < 2; j += 1) for (let k = 0; k < 3; k += 1) {
    for (const p of HCP) sites.push(['Mg', [(p[0] + 0.1 + i) / 2, (p[1] + 0.2 + j) / 2, (p[2] + 0.3 + k) / 3]]);
  }
  return poscar('Mg hcp 2x2x3', hex(3.209, 5.211).map((r, i) => r.map((v) => v * [2, 2, 3][i])), ['Mg'], sites);
})();

// Pban (50) in the tables' reference setting: two general sites through its operations.
const PBAN = (() => {
  const ops = ['x,y,z', '-x+1/2,-y+1/2,z', '-x+1/2,y,-z', 'x,-y+1/2,-z', '-x,-y,-z', 'x+1/2,y+1/2,-z', 'x+1/2,-y,z', '-x,y+1/2,z'];
  const apply = (xyz, p) => xyz.split(',').map((part) => {
    let v = 0;
    for (const term of part.replace(/-/g, '+-').split('+').filter(Boolean)) {
      const m = term.match(/^(-?)([xyz])$/);
      if (m) v += (m[1] ? -1 : 1) * p['xyz'.indexOf(m[2])];
      else { const [a, b] = term.split('/'); v += Number(a) / Number(b || 1); }
    }
    return ((v % 1) + 1) % 1;
  });
  const sites = [];
  for (const [el, p] of [['Si', [0.1371, 0.3513, 0.4127]], ['O', [0.3319, 0.0823, 0.2291]]]) {
    for (const op of ops) sites.push([el, apply(op, p)]);
  }
  return poscar('Pban reference setting', [[5.1, 0, 0], [0, 6.3, 0], [0, 0, 7.2]], ['Si', 'O'], sites);
})();

// Corundum (R-3c) in rhombohedral axes: a third of the hexagonal cell, the
// 3-fold along [111].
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
  await page.waitForTimeout(1500);
}

/** The open question, or null. */
async function dialog(page) {
  return page.evaluate(() => {
    const modal = document.getElementById('confirmModal');
    if (!modal || modal.hidden) return null;
    return {
      message: document.getElementById('confirmModalMessage')?.textContent ?? '',
      choices: [...document.querySelectorAll('#confirmModalActions button')].map((b) => b.id),
    };
  });
}

/**
 * Click a button and time it: until the question is up (the click handler runs
 * moyo and the cell's frame before it first waits), then, after `answer`,
 * until the elements are drawn and a frame rendered.
 */
async function timedShow(page, buttonId, answer) {
  return page.evaluate(async ({ buttonId, answer }) => {
    const render = await import('./render/index.js');
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    // The modal is built on first use: look it up after the click.
    const open = () => {
      const modal = document.getElementById('confirmModal');
      return !!modal && !modal.hidden;
    };
    const t0 = performance.now();
    document.getElementById(buttonId).click();
    for (let i = 0; i < 600 && !open(); i += 1) await new Promise((r) => setTimeout(r, 10));
    const asked = performance.now() - t0;
    const message = document.getElementById('confirmModalMessage')?.textContent ?? '';
    if (!answer) return { asked, message };
    const t1 = performance.now();
    document.getElementById(answer).click();
    for (let i = 0; i < 6000 && !render.symmetryElementsModel(); i += 1) await new Promise((r) => setTimeout(r, 10));
    await frame();
    await frame();
    return { asked, message, drawn: performance.now() - t1, total: performance.now() - t0 };
  }, { buttonId, answer });
}

/**
 * Click Show Symmetry Elements on a cell that should not be asked about:
 * whether a question came up all the same, and whether the elements are drawn.
 */
async function showUnasked(page) {
  return page.evaluate(async () => {
    const render = await import('./render/index.js');
    const open = () => {
      const modal = document.getElementById('confirmModal');
      return !!modal && !modal.hidden;
    };
    document.getElementById('symElShowBtn').click();
    let asked = false;
    for (let i = 0; i < 600 && !render.symmetryElementsModel(); i += 1) {
      if (open()) {
        asked = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    return { asked, drawn: !!render.symmetryElementsModel() };
  });
}

/** The card: its text, the symbol's tiles with their directions. */
async function card(page) {
  return page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const box = document.getElementById('symElResult');
    return {
      hm: model?.info?.hm ?? null,
      elements: model?.elements?.length ?? 0,
      cell: model?.info?.cell ?? null,
      text: box ? box.textContent.replace(/\s+/g, ' ').trim() : '',
      parts: (model?.symbol?.parts ?? []).map((p) => `${p.text} [${p.direction?.join('') ?? ''}]`),
    };
  });
}

/** Switch the elements off again and forget the structure's answer by loading the next one. */
async function hide(page) {
  await page.evaluate(() => document.getElementById('symElShowBtn').click());
  await page.waitForTimeout(500);
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);

  // --- a big supercell: the question and the drawing are quick ----------------
  await load(page, SI_444, 'Si_444');
  await openSymmetry(page);
  // moyo alone on this cell, for scale (its time varies with the machine's load: the slower of two runs).
  const moyoOnce = () => page.evaluate(async () => {
    const m = await import('./ui/BackendPanel/MoyoWASM.js');
    const t0 = performance.now();
    const r = m.callMoyo('getConvUnit', 0.01);
    return { ms: performance.now() - t0, ops: r.operations.length };
  });
  const moyoFirst = await moyoOnce();
  const si = await timedShow(page, 'symElShowBtn', 'symCellHere');
  const siCard = await card(page);
  const moyoAlone = { ops: moyoFirst.ops, ms: Math.max(moyoFirst.ms, (await moyoOnce()).ms) };
  console.log(`Si 4×4×4 (512 atoms, ${moyoAlone.ops} operations): moyo alone ${moyoAlone.ms.toFixed(0)} ms; `
    + `question after ${si.asked.toFixed(0)} ms; drawn ${si.drawn.toFixed(0)} ms after the answer (${siCard.elements} elements)`);
  H.check('Si 4×4×4: the question names a 4×4×4 supercell', /a 4×4×4 supercell of the conventional cell/.test(si.message), si.message);
  H.check('Si 4×4×4: the question is up about as soon as moyo is done',
    si.asked < 1.5 * moyoAlone.ms + 2000, `${si.asked.toFixed(0)} ms vs moyo ${moyoAlone.ms.toFixed(0)} ms`);
  H.check('Si 4×4×4: drawn in the cell, every operation kept, in seconds',
    siCard.hm === 'Fd-3m' && siCard.elements > 10000 && siCard.cell?.letters === 'reduced' && si.drawn < 20000,
    JSON.stringify({ hm: siCard.hm, elements: siCard.elements, cell: siCard.cell, drawn: si.drawn }));
  await hide(page);

  // The asymmetric unit asks the same, as quickly.
  await load(page, SI_444, 'Si_444_asu');
  await openSymmetry(page);
  const asu = await timedShow(page, 'showAsuBtn', null);
  console.log(`Si 4×4×4 asymmetric unit: question after ${asu.asked.toFixed(0)} ms`);
  H.check('Si 4×4×4 asymmetric unit: asked, naming the supercell, about as soon as moyo is done',
    /a 4×4×4 supercell of the conventional cell/.test(asu.message) && asu.asked < 1.5 * moyoAlone.ms + 2000,
    `${asu.asked.toFixed(0)} ms: ${asu.message}`);
  await H.clickById(page, 'asuCellCancel');
  await page.waitForTimeout(300);

  // --- hexagonal cells moyo turns by the crystal's own 3-fold -----------------
  await load(page, HCP_SHIFTED, 'Mg_shifted');
  await openSymmetry(page);
  const hcp = await timedShow(page, 'symElShowBtn', 'symCellHere');
  const hcpCard = await card(page);
  H.check('hcp with its origin elsewhere: the conventional cell with its origin elsewhere',
    /This structure is the conventional cell with its origin elsewhere\./.test(hcp.message), hcp.message);
  H.check('...drawn in it, read in its own axes: 6_3/m [001], 2/m [100], 2/c [1-10]',
    hcpCard.hm === 'P6_3/mmc' && hcpCard.cell?.letters === 'own'
      && hcpCard.parts.join(' | ') === '6_3/m [001] | 2/m [100] | 2/c [1-10]'
      && /it is a conventional cell of the group/.test(hcpCard.text),
    JSON.stringify(hcpCard.parts) + ' ' + hcpCard.text.slice(0, 300));
  await hide(page);

  await load(page, HCP_223, 'Mg_223');
  await openSymmetry(page);
  const hcp223 = await timedShow(page, 'symElShowBtn', 'symCellHere');
  const hcp223Card = await card(page);
  H.check('a uniform hexagonal supercell: "a 2×2×3 supercell of the conventional cell"',
    /a 2×2×3 supercell of the conventional cell/.test(hcp223.message), hcp223.message);
  H.check('...its letters read with its own axes, the symbol along [001], [100], [1-10]',
    hcp223Card.cell?.letters === 'reduced' && hcp223Card.parts.join(' | ') === '6_3/m [001] | 2/m [100] | 2/c [1-10]',
    JSON.stringify({ parts: hcp223Card.parts, cell: hcp223Card.cell }));
  await hide(page);

  // --- a textbook cell moyo hands back with a and b swapped -------------------
  await load(page, PBAN, 'Pban');
  await openSymmetry(page);
  const pban = await showUnasked(page);
  await page.waitForTimeout(500);
  const pbanCard = await card(page);
  H.check('Pban in its reference setting: a conventional cell of its group, drawn in without a question',
    !pban.asked && pban.drawn && pbanCard.cell?.description === 'a conventional cell of its group'
      && pbanCard.cell?.conventionalOfGroup === true && /this cell \(a conventional cell of its group\)/.test(pbanCard.text),
    JSON.stringify({ pban, cell: pbanCard.cell }));
  H.check('...its symbol in its own axes: 2/b [100], 2/a [010], 2/n [001]',
    pbanCard.hm === 'Pban' && pbanCard.parts.join(' | ') === '2/b [100] | 2/a [010] | 2/n [001]' && pbanCard.cell?.letters === 'own',
    JSON.stringify(pbanCard.parts));
  H.check('...and the card offers the symmetrised standard cell',
    /Drawn in this cell, a conventional cell of Pban\. Make the conventional cell adds the symmetrised standard cell as a new structure\./
      .test(pbanCard.text) && await page.evaluate(() => !!document.querySelector('#symElResult .sym-el-standard [data-action="make-conventional"]')),
    pbanCard.text.slice(0, 400));
  await hide(page);
  await load(page, PBAN, 'Pban_asu');
  await openSymmetry(page);
  const pbanAsu = await timedShow(page, 'showAsuBtn', null);
  H.check('...the asymmetric unit still asks, as it needs the standard cell, and says so without contradicting itself',
    /^This structure is a conventional cell of its group\. The asymmetric unit is drawn in the symmetrised standard cell, which would be added to the Files list as a new structure\.$/
      .test(pbanAsu.message), pbanAsu.message);
  await H.clickById(page, 'asuCellCancel');

  // --- an R group in rhombohedral axes: the Tables' letters there ------------
  await load(page, CORUNDUM_RH, 'corundum_rh');
  await openSymmetry(page);
  const rh = await timedShow(page, 'symElShowBtn', 'symCellHere');
  const rhPlanes = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const counts = {};
    for (const e of render.symmetryElementsModel().elements.filter((el) => el.family === 'planes')) {
      const key = `${e.symbol}/${e.conventionalSymbol}`;
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  });
  const rhCard = await card(page);
  H.check('corundum in rhombohedral axes: named so',
    /This structure is in rhombohedral axes \(the primitive cell of its R lattice\)\./.test(rh.message), rh.message);
  H.check('...the c glide (½c in hexagonal axes) is an n here, the glides between a, b and c (ITA Table 1.3.1)',
    rhCard.cell?.letters === 'own' && rhPlanes['n/c'] === 3
      && ['a/n', 'b/n', 'c/n'].every((k) => rhPlanes[k] === 2) && Object.keys(rhPlanes).length === 4,
    JSON.stringify({ rhPlanes, letters: rhCard.cell?.letters }));
  H.check('...and the symbol R-3 2/c is drawn whole, -3 along [111]',
    rhCard.parts.join(' | ') === '-3 [111] | 2/c [1-10]' && !rhCard.cell?.partial, JSON.stringify(rhCard.parts));
  await hide(page);

  // --- Wyckoff mode carries over to a symmetrised copy ------------------------
  // A locked supercell: "Make the conventional cell" adds and selects a new row,
  // which is locked too (same tolerance), and so is a Conv. Cell copy of it.
  await load(page, HCP_223, 'Mg_223_wyckoff');
  await openSymmetry(page);
  const lockState = () => page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    const { isWyckoffModeActive } = await import('./ui/SymmetryEditModule.js');
    const s = fileBrowser.selectedStructure;
    return { name: fileBrowser.fileData[fileBrowser.selectedRowIndex]?.name ?? null, locked: isWyckoffModeActive(s),
      tolerance: s?.symmetry?.tolerance ?? null, button: document.getElementById('getWyckoffBtn')?.textContent.trim() };
  });
  const waitLocked = async () => {
    for (let i = 0; i < 100; i += 1) {
      const state = await lockState();
      if (state.locked && /Disable/.test(state.button)) return state;
      await page.waitForTimeout(100);
    }
    return lockState();
  };
  await H.clickById(page, 'getWyckoffBtn');
  const lockedSource = await waitLocked();
  await timedShow(page, 'symElShowBtn', 'symCellConventional');
  const lockedCopy = await waitLocked();
  H.check('Wyckoff mode: Make the conventional cell selects a new row that is locked too, at the same tolerance',
    lockedSource.locked && lockedCopy.locked && lockedCopy.name !== lockedSource.name
      && lockedCopy.tolerance === lockedSource.tolerance && /Disable/.test(lockedCopy.button),
    JSON.stringify({ lockedSource, lockedCopy }));
  await hide(page);
  await H.clickById(page, 'getConvBtn');
  const convCopy = await waitLocked();
  H.check('...and a Conv. Cell copy of a locked structure is locked as well',
    convCopy.locked && convCopy.name !== lockedCopy.name && /^sym_conv_/.test(convCopy.name ?? ''), JSON.stringify(convCopy));

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
