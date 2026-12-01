// Loading many structures and deleting them all, over and over (the Files
// table's × buttons):
//   1. Volumetric fields: switching between a field's row and others, and
//      deleting it, leaves no isosurface group in the scene and no field held
//      (an empty group used to stay behind for every switch, keeping the
//      field's grid alive).
//   2. The last row deleted, every window open: nothing is selected, the view
//      shows no structure, the Structure window says so, and the windows that
//      follow the selection (EOS, Lattice Analysis) no longer name a deleted
//      row — they went on showing the deleted structure. Every window builds
//      for no structure, the mouse over the view and the shortcuts are
//      harmless while empty; a structure loaded next is shown as usual,
//      without the start-up example coming back.
//   3. Over the cycles nothing of a deleted row survives (no trajectory,
//      isosurface or field — the Field window's list kept the last one), and
//      no rebuilt window: the EOS window's notice kept every rebuilt EOS
//      window alive, and each camera move left framebuffers on the depth-peel
//      textures. The JS heap stays bounded.
//   4. Selections made in code — Shift+↑/↓, the host's select_structure (and
//      so the plot points of Lattice Analysis, EOS and the phonon windows) —
//      rebuild the windows when the row changes, as a row click does: the
//      Trajectory player went on driving the trajectory selected before. A
//      frame change within the row (playback, scrubbing) rebuilds nothing.
//   5. The Files window closed: a loaded structure is selected and shown (it
//      was not: the table is out of the document then), deletes work, and the
//      window opens again on the same rows.
'use strict';
const H = require('../harness');

const SI = (name, n = 1, jitter = 0) => {
  const basis = [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0],
    [0.25, 0.25, 0.25], [0.25, 0.75, 0.75], [0.75, 0.25, 0.75], [0.75, 0.75, 0.25]];
  const pos = [];
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) for (let k = 0; k < n; k += 1) {
    basis.forEach((b) => pos.push([(b[0] + i) / n, (b[1] + j) / n, (b[2] + k) / n]));
  }
  const moved = pos.map((p, i) => p.map((x, k) => x + jitter * Math.sin(3 * i + 5 * k + 1)));
  const a = 5.43 * n;
  return `${name}\n1.0\n${a} 0 0\n0 ${a} 0\n0 0 ${a}\nSi\n${pos.length}\ndirect\n${moved.map((p) => p.join(' ')).join('\n')}\n`;
};
const XYZ = (frames, atoms = 8) => {
  const parts = [];
  for (let t = 0; t < frames; t++) {
    parts.push(String(atoms), `Lattice="10 0 0 0 10 0 0 0 10" Properties=species:S:1:pos:R:3 energy=${(-40 + 0.01 * Math.sin(t)).toFixed(5)} pbc="T T T"`);
    for (let i = 0; i < atoms; i++) parts.push(`Si ${(1 + 2 * (i % 4) + 0.05 * Math.sin(t + i)).toFixed(4)} ${(1 + 3 * Math.floor(i / 4)).toFixed(4)} 2.0000`);
  }
  return `${parts.join('\n')}\n`;
};
const CHGCAR = (n) => {
  const values = [];
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    values.push((Math.sin(i / 2) * Math.cos(j / 3) + Math.sin(k / 2) + 2).toExponential(8));
  }
  const lines = [];
  for (let i = 0; i < values.length; i += 5) lines.push(` ${values.slice(i, i + 5).join(' ')}`);
  return `Si2\n 1.0\n 0.0 2.715 2.715\n 2.715 0.0 2.715\n 2.715 2.715 0.0\n Si\n 2\nDirect\n 0 0 0\n 0.25 0.25 0.25\n\n ${n} ${n} ${n}\n${lines.join('\n')}\n`;
};
const CUBE = [
  'H2', 'cube', '    2    0.000000    0.000000    0.000000',
  '    4    1.000000    0.000000    0.000000', '    4    0.000000    1.000000    0.000000', '    4    0.000000    0.000000    1.000000',
  '    1    1.000000    1.000000    1.500000    1.500000', '    1    1.000000    1.500000    1.500000    1.500000',
  ...Array.from({ length: 16 }, (_, i) => Array.from({ length: 4 }, (__, j) => (0.1 + 0.05 * ((i + j) % 5)).toExponential(5)).join(' ')),
].join('\n');
const NACL_CIF = `data_NaCl
_cell_length_a 5.64
_cell_length_b 5.64
_cell_length_c 5.64
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'P 1'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Na1 Na 0.0 0.0 0.0
Cl1 Cl 0.5 0.5 0.5
`;

const FILES = (cycle) => [
  ['Si.vasp', SI('Si8', 1)],
  ['Si_222.vasp', SI('Si64', 2, 0.01)],
  ['NaCl.cif', NACL_CIF],
  [`traj_${cycle}.xyz`, XYZ(120)],
  ['traj_dup.xyz', XYZ(40)],
  ['CHGCAR', CHGCAR(16)],
  ['H2.cube', CUBE],
  ['Si_333.vasp', SI('Si216', 3)],
  ['traj_dup.xyz', XYZ(40)],
];

const load = (page, files) => page.evaluate(async (list) => {
  const cv = await import('./core/crystal-viewer.js');
  const out = [];
  for (const [name, text] of list) out.push(!!(await cv.loadStructure(text, name))?.ok);
  return out;
}, files);
const select = (page, name) => page.evaluate(async (n) => {
  const { structureShip } = await import('./state/store.js');
  const i = structureShip.container.findIndex((c) => c.fileName === n);
  document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.name-cell').click();
}, name);
const isosurfaces = (page) => page.evaluate(async () => {
  const { app, groups } = await import('./state/store.js');
  return { inScene: app.scene.children.filter((o) => o.constructor?.name === 'Isosurface').length, activeField: !!groups.activeField };
});
/** Delete every row through its × button: from the bottom, the top, or the selected row. */
const deleteAll = (page, mode) => page.evaluate(async (m) => {
  const { fileBrowser } = await import('./state/store.js');
  for (let guard = 0; guard < 200; guard++) {
    const rows = [...document.querySelectorAll('#objectTable tbody tr')];
    if (!rows.length) break;
    const row = m === 'first' ? rows[0] : m === 'selected' && fileBrowser.selectedRow?.isConnected ? fileBrowser.selectedRow : rows[rows.length - 1];
    row.querySelector('.delete').click();
  }
}, mode);
const emptyState = (page) => page.evaluate(async () => {
  const { app, groups, fileBrowser, structureShip } = await import('./state/store.js');
  // Objects drawn: visible themselves and every parent up to the scene.
  let drawn = 0;
  app.scene.traverse((o) => {
    if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite || o.isCSS2DObject)) return;
    for (let p = o; p && p !== app.scene; p = p.parent) if (!p.visible) return;
    if (o === groups.groundMesh) return;
    drawn += 1;
  });
  return {
    rows: structureShip.container.length,
    tableRows: document.querySelectorAll('#objectTable tbody tr').length,
    selected: fileBrowser.selectedStructure ? fileBrowser.selectedStructure.atoms.length : null,
    selectedRow: !!fileBrowser.selectedRow,
    drawn,
    heading: document.querySelector('#structureToggle h4')?.textContent ?? '',
    eos: document.querySelector('#cvPanelBody-eos .eos-column-info')?.textContent ?? '',
    lattice: document.getElementById('laSourceName')?.textContent ?? '',
  };
});

/** What a heap snapshot holds of deleted rows and rebuilt windows: objects of
 *  the rows' kinds, EOS windows (each has one energy-units select), WebGL
 *  framebuffers, and DOM nodes out of the document. */
async function heapCounts(cdp) {
  for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
  let chunks = [];
  const onChunk = (e) => chunks.push(e.chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  cdp.off('HeapProfiler.addHeapSnapshotChunk', onChunk);
  const snap = JSON.parse(chunks.join(''));
  chunks = null;
  const meta = snap.snapshot.meta;
  const NF = meta.node_fields.length;
  const nName = meta.node_fields.indexOf('name');
  const nType = meta.node_fields.indexOf('type');
  const nDetached = meta.node_fields.indexOf('detachedness');
  const out = { TrajectoryContainer: 0, Isosurface: 0, Field: 0, eosWindows: 0, framebuffers: 0, detached: 0 };
  for (let i = 0; i < snap.nodes.length; i += NF) {
    const name = snap.strings[snap.nodes[i + nName]];
    const type = meta.node_types[0][snap.nodes[i + nType]];
    if (type === 'object' && (name === 'TrajectoryContainer' || name === 'Isosurface' || name === 'Field')) out[name] += 1;
    if (type === 'native' && name.startsWith('<select id="eosEnergyUnits"')) out.eosWindows += 1;
    if (type === 'native' && name === 'WebGLFramebuffer') out.framebuffers += 1;
    if (nDetached >= 0 && snap.nodes[i + nDetached] === 2) out.detached += 1;
  }
  return out;
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  // Every window open: each is rebuilt for "no structure" when the last row
  // goes (the Spins window failed to build then, which broke the delete).
  await page.evaluate(async () => {
    const { openPanel, listPanels } = await import('./ui/panels/PanelManager.js');
    for (const panel of listPanels()) {
      const id = panel.id ?? panel;
      if (id !== 'splitDemo') openPanel(id);
    }
  });
  const example = (await emptyState(page)).heading;
  const heaps = [];
  // Heap snapshots need CDP (Chromium); in Firefox, the default runner, the
  // heap checks are skipped and the rest of the test runs as usual.
  const cdp = browser.browserType().name() === 'chromium' ? await page.context().newCDPSession(page) : null;
  if (cdp) await cdp.send('HeapProfiler.enable');
  else console.log('  (skipped: heap checks need CDP, run with CRYSVIZ_BROWSER=chromium)');
  const programs = () => page.evaluate(async () => (await import('./state/store.js')).app.renderer?.info?.programs?.length ?? -1);
  const heapMB = async () => {
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 2 ** 20;
  };
  const modes = ['last', 'first', 'selected'];
  const CYCLES = 5;
  let early = null;
  for (let cycle = 0; cycle < CYCLES; cycle++) {
    const files = FILES(cycle);
    const ok = await load(page, files);
    await page.waitForTimeout(800);
    H.check(`cycle ${cycle}: ${files.length} structures loaded, one row each`, ok.every(Boolean)
      && (await emptyState(page)).rows === files.length + (cycle === 0 ? 1 : 0), JSON.stringify(ok));
    // 1. Back and forth between the field's row and others.
    for (const name of ['CHGCAR', 'Si.vasp', 'H2.cube', 'NaCl.cif', 'CHGCAR', `traj_${cycle}.xyz`]) {
      await select(page, name);
      await page.waitForTimeout(250);
    }
    const iso = await isosurfaces(page);
    H.check(`cycle ${cycle}: switching away from fields leaves no isosurface group behind`, iso.inScene === 0 && !iso.activeField, JSON.stringify(iso));
    // 4 (once). Selections made in code rebuild the windows when the row
    // changes, as a row click does — not on a frame change within the row.
    if (cycle === 0) {
      await select(page, 'traj_dup.xyz');
      await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('trajectory'));
      await page.waitForTimeout(600);
      const player = () => page.evaluate(async () => {
        const { structureShip, fileBrowser } = await import('./state/store.js');
        const c = structureShip.container[fileBrowser.selectedRowIndex];
        return { name: c?.fileName, frames: c?.frameCount, max: Number(document.getElementById('frameSlider')?.max ?? -1) };
      });
      const before = await player();
      await page.mouse.move(900, 450);
      await page.keyboard.press('Shift+ArrowDown');
      await page.waitForTimeout(800);
      const after = await player();
      H.check('Shift+↓ to another trajectory: the Trajectory player follows it', before.max === 39
        && after.name === `traj_${cycle}.xyz` && after.max === after.frames - 1, JSON.stringify({ before, after }));
      // The host's select_structure (as the Lattice Analysis, EOS and phonon
      // plot points: all go through selectStructure) back to the 40 frames.
      const viaHost = await page.evaluate(async () => {
        const { structureShip } = await import('./state/store.js');
        const { getContainerId } = await import('./state/structures.js');
        const target = structureShip.container.find((c) => c.fileName === 'traj_dup.xyz');
        const res = await window.crysvizHost.dispatch({ command: 'select_structure', args: { structure: getContainerId(target), frame: 5 } });
        return { ok: res.ok !== false, max: Number(document.getElementById('frameSlider')?.max ?? -1) };
      });
      H.check('the host\'s select_structure to another trajectory: the Trajectory player follows it', viaHost.ok && viaHost.max === 39,
        JSON.stringify(viaHost));
      // A frame change within the shown row (a plot point of it, playback,
      // scrubbing) rebuilds nothing.
      const builds = await page.evaluate(async (other) => {
        const { getPanel } = await import('./ui/panels/PanelManager.js');
        const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
        const { fileBrowser, structureShip } = await import('./state/store.js');
        const def = getPanel('trajectory').def;
        const original = def.buildContent;
        let count = 0;
        def.buildContent = function counted(...args) { count += 1; return original.apply(this, args); };
        const row = fileBrowser.selectedRowIndex;
        for (let k = 0; k < 20; k += 1) selectStructure(row, k);
        document.getElementById('playPauseBtn')?.click();
        await new Promise((r) => setTimeout(r, 1200));
        document.getElementById('playPauseBtn')?.click();
        const slider = /** @type {HTMLInputElement} */ (document.getElementById('frameSlider'));
        for (const v of [3, 9, 17]) { slider.value = String(v); slider.dispatchEvent(new Event('input', { bubbles: true })); }
        await new Promise((r) => setTimeout(r, 300));
        const sameRow = count;
        selectStructure(structureShip.container.findIndex((c) => c.fileName === other), 0);
        const otherRow = count - sameRow;
        def.buildContent = original;
        return { sameRow, otherRow };
      }, `traj_${cycle}.xyz`);
      H.check('frame changes within the row (selectStructure, playback, scrubbing) rebuild no window', builds.sameRow === 0, JSON.stringify(builds));
      H.check('...and selecting another row in code rebuilds the Trajectory window once', builds.otherRow === 1, JSON.stringify(builds));
    }
    // 2. Delete everything.
    await select(page, 'CHGCAR');
    await page.waitForTimeout(300);
    await deleteAll(page, modes[cycle % modes.length]);
    await page.waitForTimeout(1500);
    const empty = await emptyState(page);
    H.check(`cycle ${cycle} (${modes[cycle % modes.length]}): every row deleted, nothing selected`, empty.rows === 0 && empty.tableRows === 0
      && empty.selected === null && !empty.selectedRow, JSON.stringify(empty));
    H.check(`cycle ${cycle}: the view shows no structure`, empty.drawn === 0, `${empty.drawn} objects drawn`);
    H.check(`cycle ${cycle}: the Structure window says so`, empty.heading === 'No structure loaded', empty.heading);
    const deletedNames = files.map(([n]) => n.replace(/\..*$/, ''));
    H.check(`cycle ${cycle}: EOS and Lattice Analysis name no deleted row`,
      !deletedNames.some((n) => empty.eos.includes(n) || empty.lattice.includes(n)), JSON.stringify({ eos: empty.eos, lattice: empty.lattice }));
    const isoEmpty = await isosurfaces(page);
    H.check(`cycle ${cycle}: no isosurface or field kept`, isoEmpty.inScene === 0 && !isoEmpty.activeField, JSON.stringify(isoEmpty));
    // Harmless while empty: the mouse over the view, a click, shortcuts.
    const errorsBefore = errors.length;
    await page.mouse.move(800, 400);
    await page.mouse.move(900, 450, { steps: 5 });
    await page.mouse.click(900, 450);
    await page.mouse.wheel(0, 200);
    for (const key of ['Shift+ArrowUp', 'Shift+ArrowRight', 'KeyR']) await page.keyboard.press(key);
    await page.waitForTimeout(500);
    const fresh = errors.slice(errorsBefore).filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
    H.check(`cycle ${cycle}: mouse and shortcuts over the empty view raise no errors`, fresh.length === 0, fresh.slice(0, 2).join(' | '));
    if (cdp) heaps.push(await heapMB());
    if (cycle === 1) early = { ...(cdp ? await heapCounts(cdp) : {}), programs: await programs() };
  }
  // 3. Over the cycles: nothing of the deleted rows, and no rebuilt window,
  //    left behind. Every rebuild of the EOS window (each load and row switch)
  //    used to leave the old one alive — its high-pressure notice listened on
  //    window until the potential changed — every camera move left the
  //    depth-peel targets' framebuffers on the shared depth textures, and
  //    every isosurface shown kept its shader program (materials undisposed).
  const late = { ...(cdp ? await heapCounts(cdp) : {}), programs: await programs() };
  console.log(`  after cycle 2: ${JSON.stringify(early)}; after cycle ${CYCLES}: ${JSON.stringify(late)}`);
  if (cdp) {
    console.log(`  heap after deleting everything (MB): ${heaps.map((h) => h.toFixed(1)).join(', ')}`);
    H.check('no trajectory, isosurface or field of a deleted row survives', late.TrajectoryContainer === 0
      && late.Isosurface === 0 && late.Field === 0, JSON.stringify(late));
    H.check(`rebuilt EOS windows are let go (${late.eosWindows} alive)`, late.eosWindows <= 2 && late.eosWindows <= early.eosWindows,
      JSON.stringify({ early: early.eosWindows, late: late.eosWindows }));
    H.check(`DOM out of the document does not pile up (${early.detached} → ${late.detached} nodes over ${CYCLES - 2} cycles)`,
      late.detached - early.detached < 300, JSON.stringify({ early: early.detached, late: late.detached }));
    H.check(`WebGL framebuffers do not pile up (${early.framebuffers} → ${late.framebuffers})`, late.framebuffers - early.framebuffers <= 2,
      JSON.stringify({ early: early.framebuffers, late: late.framebuffers }));
    const growth = heaps[CYCLES - 1] - heaps[1];
    H.check(`the JS heap stays bounded (+${growth.toFixed(2)} MB from cycle 2 to ${CYCLES}: compiled code, console messages)`, growth < 1.5,
      heaps.join(', '));
  }
  H.check(`shader programs do not pile up (${early.programs} → ${late.programs})`, late.programs <= early.programs,
    JSON.stringify({ early: early.programs, late: late.programs }));
  // A structure loaded after it all is shown as usual; the example does not come back.
  await load(page, [['after.vasp', SI('After', 2)]]);
  await page.waitForTimeout(1000);
  const after = await emptyState(page);
  H.check('a structure loaded next is selected and drawn, alone in the table',
    after.rows === 1 && after.selected === 64 && after.selectedRow && after.drawn > 0 && after.heading !== example && /64 Atoms/.test(after.heading),
    JSON.stringify(after));

  // 5. The Files window closed: loads are still selected (the table is out of
  //    the document then, and a document query found no rows), deletes work,
  //    and the window opens again on the same rows.
  const closedState = () => page.evaluate(async () => {
    const { fileBrowser, structureShip } = await import('./state/store.js');
    const { filesTableRows } = await import('./ui/filesTable.js');
    const rows = filesTableRows();
    return {
      inDocument: !!document.querySelector('#objectTable tbody'),
      rows: rows.length,
      names: structureShip.container.map((c) => c.fileName),
      selected: fileBrowser.selectedStructure?.atoms?.length ?? null,
      selectedName: structureShip.container[fileBrowser.selectedRowIndex]?.fileName ?? null,
      highlighted: rows.findIndex((r) => r.classList.contains('selected')),
    };
  });
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).closePanel('files'));
  await load(page, [['closed8.vasp', SI('Closed8', 1)], ['closed64.vasp', SI('Closed64', 2)]]);
  await page.waitForTimeout(800);
  let closed = await closedState();
  H.check('Files window closed: a loaded structure is selected and shown', !closed.inDocument && closed.rows === 3
    && closed.selectedName === 'closed64.vasp' && closed.selected === 64 && closed.highlighted === 2, JSON.stringify(closed));
  await page.evaluate(async () => {
    const { filesTableRows } = await import('./ui/filesTable.js');
    for (const row of filesTableRows()) row.querySelector('.delete').click();
  });
  await load(page, [['again8.vasp', SI('Again8', 1)]]);
  await page.waitForTimeout(800);
  closed = await closedState();
  H.check('Files window closed: every row deleted, then a load is selected', closed.rows === 1 && closed.selected === 8
    && closed.selectedName === 'again8.vasp', JSON.stringify(closed));
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('files'));
  await page.waitForTimeout(500);
  closed = await closedState();
  H.check('the Files window opened again shows the rows, the selected one marked', closed.inDocument && closed.rows === 1 && closed.highlighted === 0,
    JSON.stringify(closed));

  const pageErrors = errors.filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
  H.check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
