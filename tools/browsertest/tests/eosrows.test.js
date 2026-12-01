// EOS window, a fit of loaded structures as rows come, go and change
// (ui/EOSPanel.js follow; FileBrowswerPanel.js renameRow):
//   - the followed trajectory deleted: its fit stays, the window saying its
//     row is gone; the same file loaded again (same place, same numbers):
//     the fit moves to the new row — ring, point clicks and Create EOS
//     trajectory work on it
//   - a followed trajectory with nothing to fit, deleted: the window no
//     longer names it
//   - a ticked row renamed: the point labels follow; a compared EOS row
//     renamed: the Compare list, its table and the plot legend follow
//   - Create EOS trajectory while following the selected trajectory: the
//     new row (selected) does not take the fit over, and "Created …" stays
'use strict';
const H = require('../harness');
const L = require('../eosHelpers');

const VOL = [34, 36, 38, 40, 42, 44, 46];

(async () => {
  const { browser, page, errors } = await H.launchApp();
  const h = L.helpers(page);
  await h.openEOS();
  await page.waitForTimeout(600);

  // Delete the followed trajectory, load the same file again.
  await h.load([['scan.OUTCAR', L.trajectory(VOL)]]);
  await page.waitForTimeout(800);
  await H.setSelect(page, 'eosStructSource', 'trajectory');
  await H.clickById(page, 'eosStructFitBtn');
  let r = await h.settled((s) => s.ev.n === 7 && /^Fit complete/.test(s.status), 30000);
  H.check('a fit of scan.OUTCAR (following the selected trajectory)', r.createDisabled === false, JSON.stringify({ s: r.status }));
  await h.deleteRow('scan.OUTCAR');
  await page.waitForTimeout(1000);
  r = await h.read();
  H.check('the followed trajectory deleted, no other selected: its fit stays, and the window says its row is gone',
    r.evShown && /^scan\.OUTCAR was deleted: its fit stays until another trajectory is selected\.$/.test(r.info ?? ''),
    JSON.stringify({ info: r.info, s: r.status, evShown: r.evShown }));
  await h.load([['scan.OUTCAR', L.trajectory(VOL)]]);
  await page.waitForTimeout(2500);
  r = await h.settled(() => true, 20000);
  const ring = r.evTraces.find((t) => t.name === 'Shown');
  H.check('the same file loaded again: the fit follows the new row (Create EOS trajectory on)', r.createDisabled === false,
    JSON.stringify({ s: r.status, info: r.info }));
  H.check('the new row\'s shown frame (the last) is ringed', !!ring && L.near(ring.x0, 46, 1e-6), JSON.stringify(r.evTraces));
  const clicked = await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    await (await import('./ui/FileBrowswerPanel.js')).selectStructure(0, 0);
    await new Promise((res) => setTimeout(res, 600));
    document.getElementById('ev-plot').emit('plotly_click', { points: [{ customdata: 2 }] });
    await new Promise((res) => setTimeout(res, 900));
    return { row: fileBrowser.selectedRow?.querySelector('.name-inner')?.textContent, step: fileBrowser.selectedRow?.querySelector('input[type="number"]')?.value };
  });
  H.check('a click on point 3 shows frame 3 of the new row', clicked.row === 'scan.OUTCAR' && clicked.step === '3', JSON.stringify(clicked));

  // Create EOS trajectory while following: the fit stays on scan.OUTCAR.
  await H.clickById(page, 'eosCreateTrajBtn');
  await page.waitForTimeout(500);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Create' && b.offsetParent)?.click());
  await page.waitForTimeout(3000);
  r = await h.settled(() => true, 20000);
  H.check('Create EOS trajectory while following: the fit stays on scan.OUTCAR, and "Created …" stays',
    /^scan\.OUTCAR: 7 frames/.test(r.info ?? '') && /^Created eos_bm3_scan\.OUTCAR/.test(r.status ?? ''), JSON.stringify({ info: r.info, s: r.status, rows: await h.rowNames() }));
  for (const name of await h.rowNames()) await h.deleteRow(name);
  await H.clickById(page, 'eosResetFitBtn');
  await page.waitForTimeout(500);

  // Rename a ticked row, and a compared EOS row.
  const VS = [34, 36, 38, 40, 42, 44];
  const names = VS.map((V) => `r${V}`);
  await h.load(VS.map((V, i) => [names[i], L.outcar(V)]));
  await page.waitForTimeout(800);
  await H.setSelect(page, 'eosStructSource', 'selected');
  await h.setChecked(names, true);
  await H.clickById(page, 'eosStructFitBtn');
  await h.settled((s) => s.ev.n === 6 && /^Fit complete/.test(s.status));
  await h.mod((m) => m.createEOSTrajectory('saved1'));
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-compare')?.setAttribute('open', ''));
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-compare-row="0"]').click());
  await page.waitForTimeout(800);
  await h.renameRow('r40', 'NEW40');
  await h.renameRow('saved1', 'NEWSAVED');
  await page.waitForTimeout(1500);
  const st = await page.evaluate(async () => ({
    labels: (document.getElementById('ev-plot')?.data ?? []).find((t) => t.name === 'Data')?.text,
    legend: (document.getElementById('ev-plot')?.data ?? []).map((t) => t.name),
    compare: [...document.querySelectorAll('#cvPanelBody-eos .eos-compare-name')].map((e) => e.textContent),
    table: [...document.querySelectorAll('#cvPanelBody-eos .eos-compare-table td.eos-compare-cell-name')].map((e) => e.textContent),
    copied: (await import('./ui/EOSPanel.js')).eosCopyText('all'),
  }));
  H.check('a ticked row renamed: its point label and the copied points follow', (st.labels ?? []).includes('NEW40') && /NEW40/.test(st.copied) && !/\br40\b/.test(st.copied),
    JSON.stringify(st.labels));
  H.check('a compared row renamed: the Compare list, its table and the legend follow',
    st.compare.includes('NEWSAVED') && st.table.includes('NEWSAVED') && st.legend.includes('NEWSAVED'), JSON.stringify({ compare: st.compare, table: st.table, legend: st.legend }));

  // A followed trajectory with nothing to fit (no energies, no stresses),
  // then deleted (a single structure left): nothing of it stays.
  for (const name of await h.rowNames()) await h.deleteRow(name);
  const frame = (a) => ['2', `Lattice="${a} 0 0 0 4 0 0 0 4" Properties=species:S:1:pos:R:3`, 'Na 0 0 0', 'Cl 2 0 0'].join('\n');
  await h.load([['single.xyz', `${frame(4)}\n`], ['bare.xyz', `${[4, 4.1, 4.2, 4.3].map(frame).join('\n')}\n`]]);
  await page.waitForTimeout(800);
  await H.setSelect(page, 'eosStructSource', 'trajectory');
  await H.clickById(page, 'eosStructFitBtn');
  r = await h.settled((s) => /nothing to fit/.test(s.status ?? ''), 20000);
  const before = { info: r.info, status: r.status };
  await h.deleteRow('bare.xyz');
  await page.waitForTimeout(1500);
  r = await h.read();
  H.check('a followed trajectory with nothing to fit, deleted: the window no longer names it',
    /^bare\.xyz: /.test(before.info ?? '') && !/bare/.test(`${r.info} ${r.status}`) && /no longer loaded/.test(r.status ?? ''),
    JSON.stringify({ before, after: { info: r.info, status: r.status } }));

  H.check('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
