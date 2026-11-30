// The Symmetry elements card's key and legend, and the screw subscripts in
// the scene (ui/BackendPanel/MoyoWASM.js, ui/SymmetryLegendWidget.js,
// render/symmetrySymbols.js, render/SymmetryElementsModule.js).
//
// What a and b mean follows the axes the letters are read in: corundum (R-3c)
// drawn in its rhombohedral cell lists b with the glide (0,½,0) and a with
// (½,0,0), the plain ½b and ½a of that cell (ITA Vol. A, Table 1.3.1), and
// its key and legend say so; a hexagonal cell keeps the orthohexagonal
// meanings, ½(a+2b) for b.
//
// A screw's subscript reads upright, at the symbol's lower right, looking
// straight down its axis with the card's "View down" camera (z up, or y
// looking down z): Pnma's 2₁ down [100], [010] and [001], in right-handed axes
// and with c -> -c, CsCl's (Pm-3m) 2₁ down [110] and 3₁/3₂ down [111], from
// both ends of each axis. Read off the drawing's own primitives
// (symmetryElementsVectorParts): the subscript's quads, projected, fitted to
// the stroke font's (textQuads) as p = o + x r + y u - r must point right on
// screen, u up, and the subscript sit right of and below the symbol's centre.
//
// A cell that already is a conventional cell of its group - relaxed atoms, or
// turned in space - is drawn in straight away, no question; the card says it
// is one and offers Make the conventional cell, which adds moyo's symmetrised
// standard cell. The asymmetric unit, which needs that cell, still asks, in
// words that do not contradict themselves; a supercell is still asked about.
//
// A cell that reads its letters in the conventional cell reads them in the
// conventional frame lined up best with it: A15 Cr3Si (Pm-3n) as a √2×√2×1
// cell lists its glide along the c on screen, a cube edge, as a c.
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

// Pnma (2₁ along all three axes), two atoms on 4c (x, ¼, z); and the same with c -> -c.
const PNMA_SITES = (() => {
  const half = [([x, y, z]) => [x, y, z], ([x, y, z]) => [-x + 0.5, -y, z + 0.5], ([x, y, z]) => [-x, y + 0.5, -z],
    ([x, y, z]) => [x + 0.5, -y + 0.5, -z + 0.5]];
  const ops = [...half, ...half.map((op) => (p) => op(p).map((v) => -v))];
  const orbit = (p) => {
    const out = [];
    for (const op of ops) {
      const q = op(p).map((v) => ((v % 1) + 1) % 1);
      if (!out.some((r) => r.every((v, k) => Math.min(Math.abs(v - q[k]), 1 - Math.abs(v - q[k])) < 1e-4))) out.push(q);
    }
    return out;
  };
  return [...orbit([0.13, 0.25, 0.36]).map((p) => ['Mn', p]), ...orbit([0.31, 0.25, 0.71]).map((p) => ['P', p])];
})();
const PNMA = poscar('Pnma', [[5.5, 0, 0], [0, 3.6, 0], [0, 0, 6.9]], ['Mn', 'P'], PNMA_SITES);
const PNMA_LH = poscar('Pnma c -> -c', [[5.5, 0, 0], [0, 3.6, 0], [0, 0, -6.9]], ['Mn', 'P'],
  PNMA_SITES.map(([el, [x, y, z]]) => [el, [x, y, -z]]));
// CsCl, Pm-3m: 2₁ along <110>, 3₁ and 3₂ along <111>; and with c -> -c.
const CSCL = poscar('CsCl', [[4.12, 0, 0], [0, 4.12, 0], [0, 0, 4.12]], ['Cs', 'Cl'], [['Cs', [0, 0, 0]], ['Cl', [0.5, 0.5, 0.5]]]);
const CSCL_LH = poscar('CsCl c -> -c', [[4.12, 0, 0], [0, 4.12, 0], [0, 0, -4.12]], ['Cs', 'Cl'],
  [['Cs', [0, 0, 0]], ['Cl', [0.5, 0.5, 0.5]]]);

// The same Pnma relaxed (atoms off their sites by ~1e-3 Å), turned in space, and 2×1×1.
const PNMA_RELAXED = poscar('Pnma relaxed', [[5.5, 0, 0], [0, 3.6, 0], [0, 0, 6.9]], ['Mn', 'P'],
  PNMA_SITES.map(([el, p], i) => [el, p.map((v, k) => v + 2e-4 * Math.sin(5 * i + 2 * k + 1))]));
const PNMA_TURNED = (() => {
  const [c, s] = [Math.cos(0.6), Math.sin(0.6)];
  return poscar('Pnma turned', [[5.5 * c, 5.5 * s, 0], [-3.6 * s, 3.6 * c, 0], [0, 0, 6.9]], ['Mn', 'P'], PNMA_SITES);
})();
const PNMA_211 = poscar('Pnma 2x1x1', [[11, 0, 0], [0, 3.6, 0], [0, 0, 6.9]], ['Mn', 'P'],
  PNMA_SITES.flatMap(([el, [x, y, z]]) => [[el, [x / 2, y, z]], [el, [(x + 1) / 2, y, z]]]));

// A15 Cr3Si (Pm-3n) as a √2×√2×1 cell: a' = a + b, b' = -a + b, c' = c.
const A15_ROOT2 = (() => {
  const sites = [['Si', [0, 0, 0]], ['Si', [0.5, 0.5, 0.5]], ['Cr', [0.25, 0, 0.5]], ['Cr', [0.75, 0, 0.5]],
    ['Cr', [0.5, 0.25, 0]], ['Cr', [0.5, 0.75, 0]], ['Cr', [0, 0.5, 0.25]], ['Cr', [0, 0.5, 0.75]]];
  const a = 4.56;
  const out = [];
  // x_conv = (x' - y') u + (x' + y') v: x' = (x + y) / 2, y' = (y - x) / 2, z' = z.
  for (const [el, [x, y, z]] of sites) {
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const p = [((x + i) + (y + j)) / 2, ((y + j) - (x + i)) / 2, z].map((v) => ((v % 1) + 1) % 1);
      if (!out.some(([e, q]) => e === el && q.every((v, k) => Math.abs(v - p[k]) < 1e-6))) out.push([el, p]);
    }
  }
  return poscar('Cr3Si sqrt2 x sqrt2 x 1', [[a, a, 0], [-a, a, 0], [0, 0, a]], ['Cr', 'Si'], out);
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

/**
 * Draw only the screw axes along `d` (a direction of the cell), every copy;
 * look down `d` from its + end (sign 1) or its - end (-1) - with the card's
 * View down when `viaCard` - and read every near-end subscript: upright, at
 * the symbol's lower right?
 */
async function subscriptsDown(page, d, sign, { viaCard = false } = {}) {
  await page.evaluate(async ({ d }) => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const L = model.lattice;
    const cart = (f) => [0, 1, 2].map((k) => f[0] * L[0][k] + f[1] * L[1][k] + f[2] * L[2][k]);
    const unit = (w) => { const n = Math.hypot(...w); return w.map((x) => x / n); };
    const dir = unit(cart(d));
    const along = (e) => Math.abs(unit(cart(e.direction)).reduce((s, x, k) => s + x * dir[k], 0)) > 1 - 1e-6;
    const screws = model.elements.filter((e) => e.family === 'axes' && e.screw && along(e));
    render.setSymmetryElementFamilies({ planes: false, axes: true, inversion: false });
    render.setSymmetrySymbolsVisible([...new Set(screws.map((e) => e.symbol))], true);
    render.setSymmetryElementsChecked(render.checkedSymmetryElements(), false);
    render.setSymmetryElementsChecked([...new Set(screws.map((e) => e.classKey))], true);
    render.setSymmetryView({ kind: 'checked' });
  }, { d });
  await page.waitForTimeout(300);
  return page.evaluate(async ({ d, sign, viaCard }) => {
    const render = await import('./render/index.js');
    const symbols = await import('./render/symmetrySymbols.js');
    const views = await import('./ui/WindowAndSceneControls.js');
    const { app, groups } = await import('./state/store.js');
    const model = render.symmetryElementsModel();
    const L = model.lattice;
    const cart = (f) => [0, 1, 2].map((k) => f[0] * L[0][k] + f[1] * L[1][k] + f[2] * L[2][k]);
    const unit = (w) => { const n = Math.hypot(...w); return w.map((x) => x / n); };
    const dir = unit(cart(d)).map((x) => (Math.abs(x) < 1e-9 ? 0 : sign * x));
    if (viaCard) {
      // The card's own button, from the direction view of the part along d.
      const part = model.symbol.parts.findIndex((p) => p.direction
        && unit(cart(p.direction)).reduce((s, x, k) => s + x * dir[k], 0) > 1 - 1e-6);
      if (part < 0) return { up: null, axes: [], why: `no part along +[${d.join('')}]` };
      document.querySelector(`#symElResult .sym-el-part[data-part="${part}"]`).click();
      let button = null;
      for (let i = 0; i < 50 && !button; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        button = document.querySelector('#symElResult [data-action="view-down"]');
      }
      if (!button) return { up: null, axes: [], why: 'no View down button' };
      button.click();
      render.setSymmetryView({ kind: 'checked' });
    } else {
      views.setViewDirection(dir, { refit: true });
      app.camera.up.set(...render.symmetryViewUp(dir));
      app.controls.update();
    }
    app.camera.updateMatrixWorld();
    const root = groups.symmetryElementsGroup;
    root.updateWorldMatrix(true, false);
    const toCamera = app.camera.position.clone().sub(app.controls.target).normalize();
    // On screen, x right and y up.
    const screen = (p) => {
      const q = p.clone().project(app.camera);
      return app.camera.isOrthographicCamera ? [q.x * app.camera.right, q.y * app.camera.top] : [q.x * app.camera.aspect, q.y];
    };
    const area = (pts) => pts.reduce((s, [x, y], k) => {
      const [u, w] = pts[(k + 1) % pts.length];
      return s + x * w - u * y;
    }, 0) / 2;
    const solve3 = (M, rhs) => {
      const m = M.map((r, i) => [...r, rhs[i]]);
      for (let i = 0; i < 3; i += 1) {
        let pivot = i;
        for (let k = i + 1; k < 3; k += 1) if (Math.abs(m[k][i]) > Math.abs(m[pivot][i])) pivot = k;
        [m[i], m[pivot]] = [m[pivot], m[i]];
        for (let k = 0; k < 3; k += 1) {
          if (k === i) continue;
          const f = m[k][i] / m[i][i];
          for (let j = i; j < 4; j += 1) m[k][j] -= f * m[i][j];
        }
      }
      return m.map((r, i) => r[3] / r[i]);
    };
    const parts = render.symmetryElementsVectorParts();
    const out = [];
    for (const e of model.elements) {
      if (e.family !== 'axes' || !e.screw || !render.isSymmetryElementDrawn(e)) continue;
      if (Math.abs(unit(cart(e.direction)).reduce((s, x, k) => s + x * dir[k], 0)) < 1 - 1e-6) continue;
      const [a, b] = e.segment.map(cart);
      const mid = a.map((x, k) => (x + b[k]) / 2);
      // The near end's polygons: those beyond the middle towards the camera.
      const near = parts.polygons.filter((p) => p.label === e.text && p.points.reduce((s, q) => {
        const l = root.worldToLocal(q.clone());
        return s + (l.x - mid[0]) * toCamera.x + (l.y - mid[1]) * toCamera.y + (l.z - mid[2]) * toCamera.z;
      }, 0) > 0);
      const outline = near.filter((p) => !p.oneSided).flatMap((p) => p.points.map(screen));
      const centre = [0, 1].map((i) => outline.reduce((s, q) => s + q[i], 0) / Math.max(1, outline.length));
      const quads = near.filter((p) => p.oneSided && p.points.length === 4 && area(p.points.map(screen)) > 0);
      const font = symbols.textQuads(String(e.screw), 1);
      if (quads.length !== font.length) {
        out.push({ text: e.text, ok: false, why: `${quads.length} quads face the camera, the subscript has ${font.length}` });
        continue;
      }
      // p = o + x r + y u, least squares over every corner.
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      const bx = [0, 0, 0];
      const by = [0, 0, 0];
      quads.forEach((poly, k) => poly.points.forEach((q, j) => {
        const f = [1, font[k][j][0], font[k][j][1]];
        const p = screen(q);
        for (let i = 0; i < 3; i += 1) {
          for (let l = 0; l < 3; l += 1) A[i][l] += f[i] * f[l];
          bx[i] += f[i] * p[0];
          by[i] += f[i] * p[1];
        }
      }));
      const sx = solve3(A, bx);
      const sy = solve3(A, by);
      const right = unit([sx[1], sy[1]]);
      const up = unit([sx[2], sy[2]]);
      const corners = quads.flatMap((p) => p.points.map(screen));
      const at = [0, 1].map((i) => corners.reduce((s, q) => s + q[i], 0) / corners.length - centre[i]);
      out.push({ text: e.text, right: right.map((v) => +v.toFixed(3)), up: up.map((v) => +v.toFixed(3)),
        at: at.map((v) => +v.toFixed(4)), ok: right[0] > 0.99 && up[1] > 0.99 && at[0] > 0 && at[1] < 0 });
    }
    return { up: app.camera.up.toArray(), axes: out };
  }, { d, sign, viaCard });
}

function checkSubscripts(label, seen) {
  const bad = seen.axes.filter((a) => !a.ok);
  H.check(`${label}: every subscript upright at its symbol's lower right (${seen.axes.length} axes)`,
    seen.axes.length > 0 && bad.length === 0, JSON.stringify({ up: seen.up, why: seen.why, bad: bad.slice(0, 3) }));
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

  // --- D: a conventional cell of its group is drawn in without asking --------
  for (const [label, text] of [['Pnma relaxed', PNMA_RELAXED], ['Pnma turned in space', PNMA_TURNED]]) {
    await load(page, text, label.replace(/\W+/g, '_'));
    await openSymmetry(page);
    const asked = await showElements(page, 'symCellCancel');
    const seen = await page.evaluate(async () => {
      const render = await import('./render/index.js');
      const { fileBrowser } = await import('./state/store.js');
      const model = render.symmetryElementsModel();
      return {
        hm: model?.info?.hm ?? null,
        cell: model?.info?.cell ?? null,
        name: fileBrowser.fileData[fileBrowser.selectedRowIndex]?.name ?? null,
        text: document.getElementById('symElResult')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        button: !!document.querySelector('#symElResult .sym-el-standard [data-action="make-conventional"]'),
      };
    });
    H.check(`${label}: a conventional cell of Pnma, drawn in as it is without the question`,
      !asked && seen.hm === 'Pnma' && seen.cell?.conventionalOfGroup === true && seen.cell?.letters === 'own'
        && !!seen.name && !/^sym_conv_/.test(seen.name), JSON.stringify({ asked, hm: seen.hm, cell: seen.cell, name: seen.name }));
    H.check(`${label}: the card says so and offers the symmetrised standard cell`,
      /this cell \(a conventional cell of its group\)/.test(seen.text)
        && /Drawn in this cell, a conventional cell of Pnma\./.test(seen.text)
        && /Make the conventional cell adds the symmetrised standard cell as a new structure\./.test(seen.text) && seen.button,
      seen.text.slice(0, 400));
    await hide(page);
  }
  // The card's button makes the standard cell: a new sym_conv_ row, drawn in.
  await load(page, PNMA_RELAXED, 'Pnma_relaxed_make');
  await openSymmetry(page);
  await showElements(page, 'symCellCancel');
  const rowsBefore = await page.evaluate(() => document.querySelectorAll('#objectTable tbody tr').length);
  await page.evaluate(() => document.querySelector('#symElResult [data-action="make-conventional"]').click());
  await page.waitForTimeout(2500);
  const made = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const { fileBrowser } = await import('./state/store.js');
    const model = render.symmetryElementsModel();
    return { name: fileBrowser.fileData[fileBrowser.selectedRowIndex]?.name ?? null, cell: model?.info?.cell ?? null, hm: model?.info?.hm ?? null,
      rows: document.querySelectorAll('#objectTable tbody tr').length };
  });
  H.check('Make the conventional cell in the card adds the symmetrised standard cell and draws in it',
    /^sym_conv_/.test(made.name ?? '') && made.cell === null && made.hm === 'Pnma' && made.rows === rowsBefore + 1,
    JSON.stringify({ made, rowsBefore }));
  await hide(page);
  // The asymmetric unit still asks (it needs the standard cell), without contradicting itself.
  await load(page, PNMA_RELAXED, 'Pnma_relaxed_asu');
  await openSymmetry(page);
  await H.clickById(page, 'showAsuBtn');
  let asu = null;
  for (let i = 0; i < 40 && !asu; i += 1) {
    await page.waitForTimeout(250);
    asu = await page.evaluate(() => {
      const modal = document.getElementById('confirmModal');
      return modal && !modal.hidden ? document.getElementById('confirmModalMessage')?.textContent ?? '' : null;
    });
  }
  H.check('the asymmetric unit asks for it, saying it is drawn in the symmetrised standard cell',
    asu === 'This structure is a conventional cell of its group. The asymmetric unit is drawn in the symmetrised '
      + 'standard cell, which would be added to the Files list as a new structure.', String(asu));
  if (asu !== null) await H.clickById(page, 'asuCellCancel');
  await page.waitForTimeout(300);
  // Any other cell is still asked about.
  await load(page, PNMA_211, 'Pnma_211');
  await openSymmetry(page);
  await H.clickById(page, 'symElShowBtn');
  let question = null;
  for (let i = 0; i < 40 && !question; i += 1) {
    await page.waitForTimeout(250);
    question = await page.evaluate(() => {
      const modal = document.getElementById('confirmModal');
      return modal && !modal.hidden ? document.getElementById('confirmModalMessage')?.textContent ?? '' : null;
    });
  }
  H.check('a 2×1×1 supercell is still asked about', /^This structure is a 2×1×1 supercell of the conventional cell\./.test(question ?? ''),
    String(question));
  if (question !== null) await H.clickById(page, 'symCellCancel');
  await page.waitForTimeout(300);

  // --- E: letters read in the conventional frame lined up with the cell --------
  await load(page, A15_ROOT2, 'Cr3Si_root2');
  await openSymmetry(page);
  const a15Asked = await showElements(page, 'symCellHere');
  const a15 = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const glides = model.elements.filter((e) => e.family === 'planes' && e.kind === 'glide');
    const along = (g) => g.join() === '0,0,0.5' || g.join() === '0,0,-0.5';
    return {
      hm: model.info.hm,
      cell: model.info.cell,
      alongC: [...new Set(glides.filter((e) => (e.glides ?? [e.glide]).length === 1 && along(e.glide)).map((e) => e.symbol))],
      planes: [...new Set(glides.map((e) => `${e.symbol} ⊥ [${e.direction.join('')}] (${e.glide.join(',')})`))],
    };
  });
  H.check('Cr3Si (Pm-3n) as a √2×√2×1 cell: asked, drawn in it, letters of the conventional cell',
    a15Asked && a15.hm === 'Pm-3n' && a15.cell?.letters === 'conventional', JSON.stringify({ a15Asked, cell: a15.cell }));
  H.check('...its glides along the c on screen, a cube edge, are c glides',
    a15.alongC.length > 0 && a15.alongC.every((x) => x === 'c'), JSON.stringify({ alongC: a15.alongC, planes: a15.planes }));
  await hide(page);

  // --- C: screw subscripts upright looking down the axis --------------------
  if (!(await H.webglAvailable(page))) {
    H.check('WebGL2 available', false);
  } else {
    for (const [label, text] of [['Pnma', PNMA], ['Pnma with c -> -c', PNMA_LH]]) {
      await load(page, text, label.replace(/\W+/g, '_'));
      await openSymmetry(page);
      await showElements(page, 'symCellHere');
      for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
        checkSubscripts(`${label}, View down [${d.join('')}]`, await subscriptsDown(page, d, 1, { viaCard: true }));
        checkSubscripts(`${label}, from the other end of [${d.join('')}]`, await subscriptsDown(page, d, -1));
      }
      await hide(page);
    }
    for (const [label, text] of [['CsCl', CSCL], ['CsCl with c -> -c', CSCL_LH]]) {
      await load(page, text, label.replace(/\W+/g, '_'));
      await openSymmetry(page);
      await showElements(page, 'symCellHere');
      for (const d of [[1, 1, 0], [1, 1, 1]]) {
        for (const sign of [1, -1]) {
          checkSubscripts(`${label}, down ${sign > 0 ? '' : '-'}[${d.join('')}]`, await subscriptsDown(page, d, sign));
        }
      }
      await hide(page);
    }
  }

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
