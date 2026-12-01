// Host command registry (docs/host/commands.js) and its description file
// (docs/host/commands.json), which the Python MCP server reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMMAND_HANDLERS, viewDirection } from '../../docs/host/commands.js';

const spec = JSON.parse(readFileSync(new URL('../../docs/host/commands.json', import.meta.url), 'utf8'));

test('commands.json describes exactly the registered handlers', () => {
  assert.deepEqual(spec.commands.map((c) => c.name).sort(), Object.keys(COMMAND_HANDLERS).sort());
});

test('every command has a known tier, a description and an object args schema', () => {
  for (const command of spec.commands) {
    assert.ok(Object.hasOwn(spec.tiers, command.tier), `${command.name} tier`);
    assert.ok(command.description.length > 10, `${command.name} description`);
    assert.equal(command.args.type, 'object', `${command.name} args`);
    assert.equal(command.args.additionalProperties, false, `${command.name} args`);
    for (const required of command.args.required || []) {
      assert.ok(Object.hasOwn(command.args.properties, required), `${command.name}.${required}`);
    }
  }
});

test('conventions: one target schema, one verb per kind, get_state sections in step', async () => {
  const { STATE_SECTIONS } = await import('../../docs/host/commands.js');
  const byName = Object.fromEntries(spec.commands.map((c) => [c.name, c]));
  // Every atom-addressed command takes the same atoms / selection pair.
  const targeted = ['apply', 'remove_atoms', 'set_element', 'move_atoms'];
  for (const name of targeted) {
    assert.deepEqual(byName[name].args.properties.atoms, byName.apply.args.properties.atoms, `${name}.atoms`);
    assert.deepEqual(byName[name].args.properties.selection, byName.apply.args.properties.selection, `${name}.selection`);
    assert.ok(byName[name].guard, `${name} takes expectedRevision`);
  }
  assert.deepEqual(byName.get_state.args.properties.include.items.enum, [...STATE_SECTIONS]);
  // Verbs: run_* are jobs (they all take waitS), build_* make rows, nothing else uses those prefixes.
  // One name for "how long to wait": the job starters and wait_job alike, nothing else.
  for (const c of spec.commands) {
    if (c.name.startsWith('run_')) assert.ok(c.args.properties.waitS, `${c.name} takes waitS`);
    if (c.args.properties.waitS) assert.ok(c.name.startsWith('run_') || c.name === 'wait_job', `${c.name} has waitS`);
    assert.ok(!c.args.properties.timeoutS, `${c.name} uses timeoutS; the name is waitS`);
  }
  // The symmetry-constrained jobs take the same symmetry option.
  for (const name of ['run_md', 'run_eos']) {
    assert.deepEqual(byName[name].args.properties.symmetry, byName.run_relax.args.properties.symmetry, `${name}.symmetry`);
  }
  // Python-only commands are marked, and nothing else is.
  assert.deepEqual(spec.commands.filter((c) => c.mcp === false).map((c) => c.name).sort(), ['commit_positions', 'update_fractional_positions']);
});

const LATTICE = [[2, 0, 0], [1, 3, 0], [0, 0, 5]];

test('set_view directions: world axes, lattice vectors and [uvw]', () => {
  assert.deepEqual(viewDirection('z', undefined), [0, 0, 1]);
  assert.deepEqual(viewDirection('a', LATTICE), [2, 0, 0]);
  assert.deepEqual(viewDirection('b', LATTICE), [1, 3, 0]);
  assert.deepEqual(viewDirection('c', LATTICE), [0, 0, 5]);
  assert.deepEqual(viewDirection([1, 1, 0], LATTICE), [3, 3, 0]);
  assert.deepEqual(viewDirection([0, 0, -1], LATTICE), [0, 0, -5]);
});

test('set_view rejects bad directions and lattice directions without a lattice', () => {
  const code = (fn) => { try { fn(); } catch (error) { return error.code; } return null; };
  assert.equal(code(() => viewDirection('d', LATTICE)), 'INVALID_ARGS');
  assert.equal(code(() => viewDirection([1, 0], LATTICE)), 'INVALID_ARGS');
  assert.equal(code(() => viewDirection([1, NaN, 0], LATTICE)), 'INVALID_ARGS');
  assert.equal(code(() => viewDirection([0, 0, 0], LATTICE)), 'INVALID_ARGS');
  assert.equal(code(() => viewDirection('c', undefined)), 'NO_LATTICE');
});

test('get_state lattice parameters and composition', async () => {
  const { latticeParameters, composition } = await import('../../docs/host/commands.js');
  const graphite = [[2.464, 0, 0], [-1.232, 2.133886, 0], [0, 0, 6.711]];
  const p = latticeParameters(graphite);
  assert.ok(Math.abs(p.a - 2.464) < 1e-4 && Math.abs(p.b - 2.464) < 1e-4 && p.c === 6.711);
  assert.ok(Math.abs(p.gamma - 120) < 1e-3 && p.alpha === 90 && p.beta === 90);
  const atom = (element, occupancy = 1) => ({ species: [{ element, occupancy }] });
  assert.deepEqual(composition([atom('C'), atom('C'), atom('C'), atom('C')]), { counts: { C: 4 }, formula: 'C4' });
  assert.deepEqual(composition([atom('Na'), atom('Cl')]), { counts: { Na: 1, Cl: 1 }, formula: 'NaCl' });
});

test('set_view up is made perpendicular to the direction; cartesian arrays pass through', async () => {
  const { screenUp } = await import('../../docs/host/commands.js');
  assert.deepEqual(screenUp([0, 1, 1], [0, 0, 1]), [0, 1, 0]);
  assert.throws(() => screenUp([0, 0, 2], [0, 0, 1]), (e) => e.code === 'INVALID_ARGS');
  assert.deepEqual(viewDirection([0.5, 0.866, 0], LATTICE, { cartesian: true }), [0.5, 0.866, 0]);
  assert.deepEqual(viewDirection('c', LATTICE, { cartesian: true }), [0, 0, 5]);
});

test('find polyhedra merges periodic images and puts a cage at its corners\' centroid', async () => {
  const { polyhedraSummary } = await import('../../docs/host/commands.js');
  const atom = (element, position) => ({ position, getRepresentativeElement: () => element });
  const structure = {
    lattice: [[4, 0, 0], [0, 4, 0], [0, 0, 4]],
    atoms: [atom('Ti', [0.5, 0.5, 0.5]), atom('O', [0.5, 0.5, 0]), atom('O', [0.5, 0, 0.5]), atom('O', [0, 0.5, 0.5])],
    polyhedra: { polyhedra: [
      { type: 'centered', centerIndex: 0, centerElement: 'Ti', vertices: [[2, 2, 0], [2, 2, 4]], vertexSrcList: [1, 1] },
      { type: 'centered', centerIndex: 0, centerElement: 'Ti', vertices: [[6, 2, 0], [6, 2, 4]], vertexSrcList: [1, 1] },
      { type: 'cage', centerIndex: null, vertices: [[2, 2, 0], [2, 0, 2], [0, 2, 2], [2, 2, 4]], vertexSrcList: [1, 2, 3, 1] },
    ] },
  };
  const all = polyhedraSummary(structure, undefined);
  assert.equal(all.length, 2);
  assert.equal(all[0].images, 2);
  assert.deepEqual(all[0].corners, { O: 2 });
  const [cage] = polyhedraSummary(structure, 'cage');
  assert.deepEqual(cage.center, [0.375, 0.375, 0.5]);
  assert.deepEqual(cage.cornerAtoms, [1, 2, 3]);
});

test('find voids finds the empty perovskite A site of ReO3-type WO3 with its 12 O', async () => {
  const { voidSites } = await import('../../docs/host/commands.js');
  const atom = (element, position) => ({ position, getRepresentativeElement: () => element });
  const structure = {
    lattice: [[3.75, 0, 0], [0, 3.75, 0], [0, 0, 3.75]],
    atoms: [atom('W', [0, 0, 0]), atom('O', [0.5, 0, 0]), atom('O', [0, 0.5, 0]), atom('O', [0, 0, 0.5])],
  };
  const { total, sites: [site] } = voidSites(structure, 0.7);
  assert.equal(total, 1);
  assert.deepEqual(site.position, [0.5, 0.5, 0.5]);
  assert.ok(Math.abs(site.radius - 3.75 / Math.SQRT2) < 1e-6);
  assert.deepEqual(site.neighbours, { O: 12 });
});

test('jobs: done, failed and cancelled runs; wait_job returns at the end or the timeout', async () => {
  const { startJob, waitJob, cancelJob, runningJob, getJob } = await import('../../docs/host/jobs.js');
  const done = startJob('t', async (job) => { job.progress = { step: 1 }; return { ok: 1 }; });
  assert.equal(runningJob('t'), done);
  const doneView = await waitJob(done.id, 1);
  assert.equal(doneView.status, 'done');
  assert.deepEqual(doneView.result, { ok: 1 });
  assert.equal(runningJob('t'), null);

  const failed = startJob('t', async () => { throw Object.assign(new Error('boom'), { code: 'X' }); });
  const failedView = await waitJob(failed.id, 1);
  assert.equal(failedView.status, 'failed');
  assert.equal(failedView.error.code, 'X');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const slow = startJob('t', async (job) => { await gate; return { stopped: job.cancelled }; });
  // One calculation at a time, whoever starts it (a host run_* or a window's button).
  assert.throws(() => startJob('u', async () => ({})), (e) => e.code === 'JOB_BUSY' && e.message.includes(slow.id));
  const t0 = Date.now();
  assert.equal((await waitJob(slow.id, 0.05)).status, 'running');
  assert.ok(Date.now() - t0 < 1000);
  cancelJob(slow.id);
  release();
  const cancelled = await waitJob(slow.id, 1);
  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual(cancelled.result, { stopped: true });
  assert.throws(() => getJob('nope'), (e) => e.code === 'JOB_NOT_FOUND');
});

test('get_bonding lists every element pair present with min, max and shown', async () => {
  const { bondingTable } = await import('../../docs/host/query.js');
  const table = bondingTable(['C', 'N', 'C', 'Va'], { 'C-C': { min: 0.1, max: 1.8 }, 'C-N': { max: 1.7 } }, { 'N-N': false });
  assert.deepEqual(table.pairs, [
    { elements: ['C', 'C'], min: 0.1, max: 1.8, shown: true },
    { elements: ['C', 'N'], min: 0, max: 1.7, shown: true },
    { elements: ['N', 'N'], min: 0, max: 0, shown: false },
  ]);
  assert.match(table.rule, /max\(min, 0\.005\) <= d <= max/);
});

test('find bonds: the full periodic graph under the get_bonding rule, each bond once', async () => {
  const { periodicBonds, FINDERS } = await import('../../docs/host/query.js');
  const atom = (element, position) => ({ position, getRepresentativeElement: () => element });
  // A 1D chain C0 (x=0.1) - C1 (x=0.6) along a 2 Å cell: bond 0-1 in the cell and 0-1' across x,
  // none along the 5 Å axes. Nothing is drawn: the search does not need the renderer.
  const structure = {
    lattice: [[2, 0, 0], [0, 5, 0], [0, 0, 5]],
    atoms: [atom('C', [0.1, 0, 0]), atom('C', [0.6, 0, 0])],
  };
  const lengths = { 'C-C': { min: 0, max: 1.5 } };
  assert.deepEqual(periodicBonds(structure, lengths, {}), [[0, 1, [-1, 0, 0], 1], [0, 1, [0, 0, 0], 1]]);
  // An atom bonds to its own periodic copy once (+t only).
  const single = { lattice: [[1.4, 0, 0], [0, 5, 0], [0, 0, 5]], atoms: [atom('C', [0, 0, 0])] };
  assert.deepEqual(periodicBonds(single, lengths, {}), [[0, 0, [1, 0, 0], 1.4]]);
  // Hidden pairs and the min cutoff are honoured.
  assert.deepEqual(periodicBonds(structure, lengths, { 'C-C': false }), []);
  assert.deepEqual(periodicBonds(structure, { 'C-C': { min: 1.2, max: 1.5 } }, {}), []);
  const { items, atoms } = FINDERS.bonds(structure, { elements: ['C', 'C'], maxLength: 1.5 }, lengths, {});
  assert.equal(items.length, 2);
  assert.deepEqual(atoms, [0, 1]);
  assert.deepEqual(FINDERS.atoms(structure, { element: 'C', indices: [1] }).items, [[1, 'C', [0.6, 0, 0]]]);
});

test('save_image default size: the view as seen, one side given keeps its aspect, fits maxSide', async () => {
  const { fitImageSize } = await import('../../docs/host/commands.js');
  assert.deepEqual(fitImageSize({ viewWidth: 1200, viewHeight: 600, dpr: 2 }), { width: 2400, height: 1200 });
  assert.deepEqual(fitImageSize({ viewWidth: 1200, viewHeight: 600, dpr: 2, maxSide: 2048 }), { width: 2048, height: 1024 });
  assert.deepEqual(fitImageSize({ viewWidth: 1200, viewHeight: 600, width: 3000 }), { width: 3000, height: 1500 });
  assert.deepEqual(fitImageSize({ viewWidth: 1200, viewHeight: 600, height: 300 }), { width: 600, height: 300 });
});

test('one target rule: atoms or selection, never both or neither; indices checked', async () => {
  const { resolveTargets } = await import('../../docs/host/query.js');
  const structure = { atoms: [{}, {}, {}] };
  assert.deepEqual(await resolveTargets(structure, { atoms: [2, 0, 2] }, 'apply'), [2, 0]);
  assert.deepEqual(await resolveTargets(structure, { selection: 'all' }, 'apply'), [0, 1, 2]);
  const code = async (args) => { try { await resolveTargets(structure, args, 'remove_atoms'); } catch (error) { return error.code + ':' + error.message; } return null; };
  assert.match(await code({ atoms: [3] }), /^INVALID_ARGS:remove_atoms\.atoms: index 3/);
  assert.match(await code({ atoms: [1.5] }), /^INVALID_ARGS/);
  assert.match(await code({ selection: 's999' }), /^SELECTION_NOT_FOUND/);
  assert.match(await code({}), /^INVALID_ARGS:remove_atoms needs atoms .* not neither/);
  assert.match(await code({ atoms: [0], selection: 'all' }), /not both/);
  assert.match(await code({ selection: 7 }), /^INVALID_ARGS/);
});

test('run_eos reports the EOS window fit as named numbers', async () => {
  const { eosFitSummary } = await import('../../docs/host/commands.js');
  const fit = eosFitSummary({
    evResult: { params: [-10.8, 40.9, 97.6, 4.2], fitStats: { rms: 1e-4 } },
    pvResult: { params: [40.8, 98.1, 4.1], fitStats: { rms: 0.02 }, failed: 'not-converged' },
  });
  assert.deepEqual(fit.energyVolume, { E0: -10.8, V0: 40.9, B0GPa: 97.6, B0Prime: 4.2, rms: 0.0001 });
  assert.equal(fit.pressureVolume.failed, 'not-converged');
  assert.equal(eosFitSummary({ evResult: null, pvResult: { params: [1, 2, 3], fitStats: { rms: 0 } } }).energyVolume, null);
  assert.equal(fit.form, 'Birch–Murnaghan (3rd order)', 'a fit without a form is the default, BM3');
  assert.equal(fit.eos, 'bm3');
});

test('run_eos names the equation of state, and BM2\'s held B0\'', async () => {
  const { eosFitSummary } = await import('../../docs/host/commands.js');
  const bm2 = eosFitSummary({
    evResult: { params: [-10.8, 40.9, 97.6, 4], fitStats: { rms: 1e-4 }, form: 'bm2', fixed: [false, false, false, true] },
    pvResult: { params: [40.8, 98.1, 4], fitStats: { rms: 0.02 }, form: 'bm2', fixed: [false, false, true] },
  });
  assert.equal(bm2.form, 'Birch–Murnaghan (2nd order)');
  assert.equal(bm2.eos, 'bm2');
  assert.equal(bm2.energyVolume.B0PrimeFixed, true);
  assert.equal(bm2.pressureVolume.B0PrimeFixed, true);
  const vinet = eosFitSummary({ evResult: { params: [-10.8, 40.9, 97.6, 4.6], fitStats: { rms: 1e-4 }, form: 'vinet', fixed: [false, false, false, false] }, pvResult: null });
  assert.equal(vinet.form, 'Vinet');
  assert.equal(vinet.energyVolume.B0PrimeFixed, undefined);
});

test('structure revision: atoms, species and the cell; not positions, not colours', async () => {
  const { structureRevision, structureContent, atomIdentity } = await import('../../docs/host/commands.js');
  const atom = (element, position, uuid) => ({ uuid, position, species: [{ element, occupancy: 1 }] });
  const s = { lattice: [[3, 0, 0], [0, 3, 0], [0, 0, 3]], atoms: [atom('Si', [0, 0, 0], 'a'), atom('O', [0.5, 0.5, 0.5], 'b')] };
  const r0 = structureRevision(s);
  const c0 = structureContent(s);
  const i0 = atomIdentity(s);
  assert.match(r0, /^r[0-9a-f]{8}$/);
  s.atoms[0].userColor = '#ff0000';
  assert.equal(structureRevision(s), r0, 'colour is not structure');
  // A phonon animation or a live MD moves the active structure every frame: no new revision,
  // or every guarded edit would fail while it runs. Indices still mean the same atoms.
  s.atoms[1].position = [0.5, 0.5, 0.500001];
  assert.equal(structureRevision(s), r0, 'a moved atom keeps the revision');
  assert.notEqual(structureContent(s), c0, 'but changes the content (what the editor table shows)');
  s.atoms[1].species[0].element = 'N';
  const r1 = structureRevision(s);
  assert.notEqual(r1, r0, 'a changed element');
  assert.equal(atomIdentity(s), i0, 'the same atoms: a selection stays valid');
  s.atoms.push(atom('H', [0.25, 0.25, 0.25], 'c'));
  assert.notEqual(structureRevision(s), r1, 'an added atom');
  assert.notEqual(atomIdentity(s), i0, 'an added atom: selections go stale');
  const r2 = structureRevision(s);
  s.lattice = [[6, 0, 0], [0, 3, 0], [0, 0, 3]];
  assert.notEqual(structureRevision(s), r2, 'a new cell (supercell)');
  s.atoms.reverse();
  assert.notEqual(atomIdentity({ atoms: [s.atoms[2], s.atoms[1], s.atoms[0]] }), atomIdentity(s), 'reordered atoms');
});

test('find refuses where keys its kind does not take, never ignores them', async () => {
  const { checkWhere, WHERE_KEYS } = await import('../../docs/host/query.js');
  const code = (fn) => { try { fn(); } catch (error) { return error.message; } return null; };
  assert.equal(code(() => checkWhere('atoms', { element: 'O', near: { atom: 0, within: 1 } })), null);
  assert.match(code(() => checkWhere('bonds', { element: 'O' })), /bonds where takes elements, atoms.*not element.*elements: \["A", "B"\]/);
  assert.match(code(() => checkWhere('voids', { element: 'O' })), /voids where takes minRadius; not element/);
  assert.match(code(() => checkWhere('polyhedra', { cn: 6, radius: 2 })), /not radius/);
  // commands.json describes every key some kind takes, and no other.
  const where = spec.commands.find((c) => c.name === 'find').args.properties.where;
  assert.equal(where.additionalProperties, false);
  assert.deepEqual(Object.keys(where.properties).sort(), [...new Set(Object.values(WHERE_KEYS).flat())].sort());
});

test('get_state lists jobs briefly (wait_job gives one job in full)', async () => {
  const { startJob, listJobs, waitJob } = await import('../../docs/host/jobs.js');
  const job = startJob('test', async () => ({ big: 'x'.repeat(1000) }));
  await waitJob(job.id, 1);
  const listed = listJobs().find((j) => j.jobId === job.id);
  assert.deepEqual(listed, { jobId: job.id, kind: 'test', status: 'done' });
  assert.equal((await waitJob(job.id, 0)).result.big.length, 1000);
});

test('pressure hint read from a structure name, uncertainty in brackets ignored', async () => {
  const { namedPressureGPa } = await import('../../docs/host/commands.js');
  assert.equal(namedPressureGPa('La3B32-LD177_p487_dom3_2_112(3) GPa_ID11_202610.cif'), 112);
  assert.equal(namedPressureGPa('Si_50GPa.vasp'), 50);
  assert.equal(namedPressureGPa('Si at -2.5 gpa'), -2.5);
  assert.equal(namedPressureGPa('Si.cif'), null);
});

test('colour summary: element colours, and custom colours grouped with their atoms', async () => {
  const { colorSummary } = await import('../../docs/host/commands.js');
  const atom = (element, color, userColor = null) => ({
    species: [{ element, occupancy: 1 }], color, elementColor: element === 'B' ? 0xffb5b5 : 0x909090, userColor,
    getRepresentativeElement: () => element, getColor: () => userColor ?? color,
  });
  const summary = colorSummary({ atoms: [atom('B', 0xffb5b5), atom('B', '#ffc0cb', '#ffc0cb'), atom('C', 0x909090), atom('B', '#ffc0cb', '#ffc0cb')] });
  assert.deepEqual(summary.elements, { B: '#ffb5b5', C: '#909090' });
  assert.deepEqual(summary.custom, [{ color: '#ffc0cb', count: 2, atoms: [1, 3] }]);
});

test('find filters: periodic fractional box and a sphere around a point', async () => {
  const { atomFilter } = await import('../../docs/host/query.js');
  const atom = (element, position) => ({ position, getRepresentativeElement: () => element });
  const s = {
    lattice: [[4, 0, 0], [0, 4, 0], [0, 0, 4]],
    atoms: [atom('C', [0.05, 0.5, 0.5]), atom('C', [0.95, 0.5, 0.5]), atom('C', [0.5, 0.5, 0.5]), atom('N', [0.02, 0.5, 0.5])],
  };
  const pick = (where) => s.atoms.map((_, i) => i).filter(atomFilter(s, where));
  // min > max wraps through 0: x in [0.9, 1) or [0, 0.1].
  assert.deepEqual(pick({ frac: { min: [0.9, 0, 0], max: [0.1, 1, 1] } }), [0, 1, 3]);
  assert.deepEqual(pick({ frac: { min: [0.9, 0, 0], max: [0.1, 1, 1] }, element: 'C' }), [0, 1]);
  // 0.05 and 0.95 are 0.4 Å apart across the boundary.
  assert.deepEqual(pick({ near: { atom: 0, within: 0.5 } }), [0, 1, 3]);
  assert.deepEqual(pick({ near: { point: [0.5, 0.5, 0.5], within: 0.1 } }), [2]);
  assert.throws(() => atomFilter(s, { near: { within: 1 } }), (e) => e.code === 'INVALID_ARGS');
});

test('find bonds where.atoms: each centre with its neighbours, images as seen from the centre', async () => {
  const { FINDERS } = await import('../../docs/host/query.js');
  const atom = (element, position) => ({ position, getRepresentativeElement: () => element });
  // A 1D chain along a: C at 0 and 0.5 of a 3 Å cell, bonds of 1.5 Å both ways.
  const s = { lattice: [[3, 0, 0], [0, 10, 0], [0, 0, 10]], atoms: [atom('C', [0, 0, 0]), atom('C', [0.5, 0, 0])] };
  const lengths = { 'C-C': { min: 0, max: 1.6 } };
  const { items } = FINDERS.bonds(s, { atoms: [0] }, lengths, {});
  assert.deepEqual(items.map(([c, n, image, d]) => [c, n, image.join(','), d]).sort(),
    [[0, 1, '-1,0,0', 1.5], [0, 1, '0,0,0', 1.5]]);
  const both = FINDERS.bonds(s, { atoms: [1] }, lengths, {}).items;
  assert.deepEqual(both.map(([c, n, image]) => [c, n, image.join(',')]).sort(), [[1, 0, '0,0,0'], [1, 0, '1,0,0']]);
});

test('every error code the app can raise is classified as an outcome or an error', async () => {
  const { ERROR_KINDS } = await import('../../docs/host/commands.js');
  const { readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('../../docs/', import.meta.url).pathname;
  const codes = new Set();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (!['external', 'compiled'].includes(name)) walk(path); continue; }
      if (!name.endsWith('.js')) continue;
      const text = readFileSync(path, 'utf8');
      for (const m of text.matchAll(/(?:commandError\(|code(?::| =) )'([A-Z][A-Z_]{3,})'/g)) codes.add(m[1]);
    }
  };
  walk(root);
  const missing = [...codes].filter((code) => !Object.hasOwn(ERROR_KINDS, code));
  assert.deepEqual(missing, []);
  for (const kind of Object.values(ERROR_KINDS)) assert.ok(kind === 'outcome' || kind === 'error');
});

test('sinceLastCall: element changes, atoms, selection, camera, renderer; nothing when nothing changed', async () => {
  const { diffSnapshots } = await import('../../docs/host/userChanges.js');
  const base = {
    structure: 'structure-2', name: 'LaB.cif', frame: 0, revision: 'r1', content: 'c1', formula: 'La1B4',
    atomCount: 5, elements: ['La', 'B', 'B', 'B', 'B'], selection: [], renderer: 'forward',
    camera: { direction: [0, 0, 1], up: [0, 1, 0], zoom: 1 }, jobs: '', jobRunning: false, animating: false,
  };
  assert.equal(diffSnapshots(base, { ...base }), null);
  assert.equal(diffSnapshots(null, base), null);
  // camera jitter within tolerance is no change
  assert.equal(diffSnapshots(base, { ...base, camera: { direction: [0, 0.001, 1], up: [0, 1, 0], zoom: 1.001 } }), null);
  const swapped = diffSnapshots(base, { ...base, revision: 'r2', formula: 'La1B2C2', elements: ['La', 'C', 'B', 'C', 'B'],
    selection: [1, 3], renderer: 'raytrace', camera: { direction: [1, 0, 0], up: [0, 0, 1], zoom: 2 } });
  assert.deepEqual(swapped.structure.elementChanges, { count: 2, atoms: [1, 3], pairs: { 'B->C': 2 } });
  assert.deepEqual(swapped.selection, { count: 2, atoms: [1, 3] });
  assert.deepEqual(swapped.renderer, { from: 'forward', to: 'raytrace' });
  assert.deepEqual(swapped.camera.direction, [1, 0, 0]);
  assert.match(swapped.note, /2 atoms changed element \(B->C x2\)/);
  const added = diffSnapshots(base, { ...base, revision: 'r3', atomCount: 6, formula: 'La1B5', elements: [...base.elements, 'B'] });
  assert.equal(added.structure.atomCountFrom, 5);
  assert.match(added.note, /indices may have shifted/);
  const switched = diffSnapshots(base, { ...base, structure: 'structure-3', name: 'Si.cif' });
  assert.equal(switched.structure.to, 'Si.cif');
  // a job's own changes are not the user's: structure left out while one runs or has just ended
  assert.equal(diffSnapshots({ ...base, jobRunning: true }, { ...base, structure: 'structure-4', name: 'md', jobRunning: false, jobs: 'run_md-1:done' }), null);
  // a playing phonon animation moves atoms every frame: not reported
  assert.equal(diffSnapshots({ ...base, animating: true }, { ...base, content: 'c9', animating: true }), null);
  assert.deepEqual(diffSnapshots(base, { ...base, content: 'c9' }).structure, { moved: true, revision: 'r1' });
});

test('expectedRevision refuses only when the addressed atoms are no longer the same atoms', async () => {
  const { checkExpectedRevision } = await import('../../docs/host/commands.js');
  const { fileBrowser } = await import('../../docs/state/store.js');
  const { atomIds, structureRevision } = await import('../../docs/model/structureRevision.js');
  const atom = (uuid, element) => ({ uuid, position: [0, 0, 0], species: [{ element, occupancy: 1 }] });
  const s = { lattice: [[3, 0, 0], [0, 3, 0], [0, 0, 3]], atoms: [atom('a', 'La'), atom('b', 'B'), atom('c', 'B'), atom('d', 'B')] };
  fileBrowser.selectedStructure = s;
  const seen = new Map([[structureRevision(s), atomIds(s)]]);
  const r0 = structureRevision(s);
  const idsAt = (r) => seen.get(r);
  const code = (fn) => { try { fn(); } catch (error) { return error.code; } return null; };
  // the user changes another atom's species: an edit of atoms 1 and 2 still applies
  s.atoms[3] = { ...s.atoms[3], species: [{ element: 'C', occupancy: 1 }] };
  assert.notEqual(structureRevision(s), r0);
  assert.equal(code(() => checkExpectedRevision(r0, [1, 2], idsAt)), null);
  assert.equal(code(() => checkExpectedRevision(r0, [1, 2], idsAt, true)), 'STRUCTURE_CHANGED');
  // nothing addressed by index: applies
  assert.equal(code(() => checkExpectedRevision(r0, [], idsAt)), null);
  // the user inserts an atom before them: indices 1 and 2 now point at other atoms
  s.atoms.splice(0, 0, atom('z', 'H'));
  assert.equal(code(() => checkExpectedRevision(r0, [1, 2], idsAt)), 'STRUCTURE_CHANGED');
  // a revision this host never reported cannot be compared
  assert.equal(code(() => checkExpectedRevision('r-unknown', [0], idsAt)), 'STRUCTURE_CHANGED');
  fileBrowser.selectedStructure = null;
});

test('run_eos flags a fit that is not a result', async () => {
  const { eosReliability } = await import('../../docs/host/commands.js');
  const good = {
    volumes: [40, 42, 44, 46, 48], energies: [-3.95, -4.02, -4.05, -4.03, -3.98],
    pressures: [12, 5, 0.3, -4, -7], converged: [true, true, true, true, true],
  };
  assert.deepEqual(eosReliability(good, { V0: 44.1, B0GPa: 140, B0Prime: 4.8 }), { fitReliable: true, warnings: [] });
  // The peer session's scan: unconverged, non-monotonic, one pressure sign, V0 far outside, B0' absurd.
  const bad = {
    volumes: [12000, 12400, 12800, 13200, 13600], energies: [-2749.40, -2749.64, -2742.62, -2744.15, -2741.0],
    pressures: [-0.5, -0.7, -0.9, -1.0, -1.2], converged: [false, false, false, false, false],
  };
  const r = eosReliability(bad, { V0: 14571, B0GPa: 0.1, B0Prime: -3700 });
  assert.equal(r.fitReliable, false);
  const text = r.warnings.join(' | ');
  for (const part of ['5 of 5 points did not converge', 'not monotonic', 'one sign', 'outside the scanned volumes', "B0' = -3700"]) {
    assert.ok(text.includes(part), `missing "${part}" in ${text}`);
  }
  assert.ok(eosReliability(good, null).warnings.some((w) => w.includes('fit failed')));
  assert.ok(eosReliability({ ...good, energies: [-4.05, -4.02, -4.0, -3.98, -3.95] }, { V0: 44, B0GPa: 1, B0Prime: 4 })
    .warnings.some((w) => w.includes('not bracketed')));
});

test('the calculation tools take one potential argument: nep, pet-mad or ase; anything else is INVALID_ARGS', async () => {
  const { publicPotential } = await import('../../docs/host/commands.js');
  const byName = Object.fromEntries(spec.commands.map((c) => [c.name, c]));
  const computing = ['run_relax', 'run_md', 'run_energy', 'run_eos', 'run_ordering'];
  for (const name of computing) {
    assert.deepEqual(byName[name].args.properties.potential, byName.run_relax.args.properties.potential, `${name}.potential`);
  }
  assert.deepEqual(byName.run_relax.args.properties.potential.enum, ['nep', 'pet-mad', 'ase']);
  for (const name of computing) {
    await assert.rejects(COMMAND_HANDLERS[name]({ potential: 'mace' }),
      (e) => e.code === 'INVALID_ARGS' && e.message.startsWith(`${name}.potential must be one of nep, pet-mad, ase`), name);
  }
  await assert.rejects(COMMAND_HANDLERS.run_ordering({ potential: 'nep', energies: false }),
    (e) => e.code === 'INVALID_ARGS' && /energies/.test(e.message));
  // A valid value gets past the argument checks (to the missing structure here).
  await assert.rejects(COMMAND_HANDLERS.run_energy({ potential: 'pet-mad' }), (e) => e.code === 'NO_ACTIVE_STRUCTURE');
  // Results name the potential as the argument does.
  assert.deepEqual(['nep', 'mlip', 'ase'].map(publicPotential), ['nep', 'pet-mad', 'ase']);
});
