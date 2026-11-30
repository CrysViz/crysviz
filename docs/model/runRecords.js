// What an MD run or a relaxation in the Atomistic window was run with, kept on
// the trajectory it produced (container.runs: one record per run, so a
// trajectory grown by "Continue MD" lists each segment). Shown in the Files
// window's Parameters ▸ Run tab and saved in .crysviz sessions.
//
// A record is plain data (numbers, short strings, booleans, null and one
// small nested object for the annealing schedule), so it can go into a
// session as it is and be read back through sanitizeRunRecords, which keeps
// only what it recognises: a session file is outside input.

const MAX_RUNS = 200;
const MAX_TEXT = 80;

/** Fields a record may carry, and their kind. */
const FIELDS = {
  kind: 'text', // 'md' | 'relax'
  version: 'text', // the CrysViz version that ran it
  potential: 'text',
  // MD
  seed: 'number',
  startStep: 'number',
  steps: 'number',
  endStep: 'number',
  dtFs: 'number',
  ensemble: 'text',
  cell: 'text',
  temperatureK: 'number',
  pressureGPa: 'number',
  thermostatTauFs: 'number',
  barostatTauFs: 'number',
  bulkModulusGPa: 'number',
  bulkModulusSource: 'text',
  econsDriftMeVPerAtomPerPs: 'number',
  startVelocities: 'text', // 'auto' | 'T' | '2T' | 'continued'
  startTemperatureFactor: 'number', // what it came to: 1 or 2
  startMaxForceEvA: 'number', // the largest force at the start
  // relaxation
  maxSteps: 'number',
  forceTolEvA: 'number',
  stressTolGPa: 'number',
  converged: 'boolean',
  // both
  stopped: 'boolean',
  wyckoffLock: 'boolean',
  atoms: 'number',
};
const ANNEAL_FIELDS = ['minTemperatureK', 'maxTemperatureK', 'peakFraction'];

function cleanText(value) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, MAX_TEXT) : null;
}

/**
 * Run records as read from a session (or anywhere else): an array of records
 * with only the known fields of the right kind; [] for anything else.
 * @param {unknown} value
 * @returns {object[]}
 */
export function sanitizeRunRecords(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value.slice(0, MAX_RUNS)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const record = {};
    for (const [key, kind] of Object.entries(FIELDS)) {
      const v = raw[key];
      if (kind === 'number' && Number.isFinite(v)) record[key] = v;
      else if (kind === 'boolean' && typeof v === 'boolean') record[key] = v;
      else if (kind === 'text' && cleanText(v) !== null) record[key] = cleanText(v);
    }
    if (raw.anneal && typeof raw.anneal === 'object' && ANNEAL_FIELDS.every((k) => Number.isFinite(raw.anneal[k]))) {
      record.anneal = Object.fromEntries(ANNEAL_FIELDS.map((k) => [k, raw.anneal[k]]));
    }
    if (record.kind === 'md' || record.kind === 'relax') out.push(record);
  }
  return out;
}

const num = (v, digits) => (Number.isFinite(v) ? String(Number(v.toFixed(digits))) : null);

/** "drawn at 2 × 300 K (auto: relaxed start, max force 0.004 eV/Å)", "continued from the previous run". */
function startVelocitiesText(run) {
  if (run.startVelocities === 'continued') return 'continued from the previous run';
  if (!Number.isFinite(run.startTemperatureFactor)) return null;
  const temperature = num(run.temperatureK, 1);
  const drawn = run.startTemperatureFactor === 2 ? `drawn at 2 × ${temperature} K` : `drawn at ${temperature} K`;
  const force = num(run.startMaxForceEvA, 4);
  if (run.startVelocities === 'auto') {
    const why = run.startTemperatureFactor === 2 ? 'relaxed start' : 'not relaxed';
    return `${drawn} (auto: ${why}${force ? `, max force ${force} eV/Å` : ''})`;
  }
  return drawn;
}

/**
 * A record as labelled rows for display and copying: [label, value] pairs,
 * leaving out what the run did not have.
 * @param {any} run
 * @returns {[string, string][]}
 */
export function runRecordRows(run) {
  const rows = [];
  const add = (label, value) => { if (value !== null && value !== undefined && value !== '') rows.push([label, String(value)]); };
  if (run.kind === 'md') {
    const first = Number.isFinite(run.startStep) ? run.startStep + 1 : 1;
    const last = Number.isFinite(run.endStep) ? run.endStep : null;
    const requested = Number.isFinite(run.steps) ? run.steps : null;
    let outcome = '';
    if (last !== null) outcome = run.stopped ? ' (stopped)' : ' (finished)';
    add('Steps', last !== null ? `${first}–${last}${requested !== null ? ` of ${requested} asked` : ''}${outcome}` : (requested !== null ? `${requested} asked` : null));
    add('Ensemble', run.ensemble === 'NPT'
      ? `NPT, cell: ${run.cell === 'shape+volume' ? 'shape + volume' : 'volume'}`
      : run.ensemble);
    add('Potential', run.potential);
    add('Timestep', num(run.dtFs, 3) && `${num(run.dtFs, 3)} fs`);
    if (run.anneal) {
      add('Temperature', `annealing: ${num(run.temperatureK, 1)} K → ${num(run.anneal.maxTemperatureK, 1)} K at `
        + `${num(100 * run.anneal.peakFraction, 1)} % → ${num(run.anneal.minTemperatureK, 1)} K`);
    } else {
      add('Temperature', num(run.temperatureK, 1) && `${num(run.temperatureK, 1)} K`);
    }
    add('Start velocities', startVelocitiesText(run));
    add('Thermostat', num(run.thermostatTauFs, 1) && `stochastic velocity rescaling (Bussi), τ = ${num(run.thermostatTauFs, 1)} fs`);
    if (run.ensemble === 'NPT') {
      add('Pressure', num(run.pressureGPa, 3) && `${num(run.pressureGPa, 3)} GPa`);
      add('Barostat', `stochastic cell rescaling${run.cell === 'shape+volume' ? ', flexible cell' : ''}`
        + (num(run.barostatTauFs, 1) ? `, τ = ${num(run.barostatTauFs, 1)} fs` : ''));
      if (Number.isFinite(run.bulkModulusGPa)) {
        add('Bulk modulus', `${num(run.bulkModulusGPa, 1)} GPa${run.bulkModulusSource ? ` (${run.bulkModulusSource})` : ''}`);
      }
    }
    add('Seed', Number.isFinite(run.seed) ? String(run.seed) : null);
    add('E cons drift', num(run.econsDriftMeVPerAtomPerPs, 4) && `${num(run.econsDriftMeVPerAtomPerPs, 4)} meV/atom/ps`);
  } else {
    let outcome = '';
    if (run.converged) outcome = ' (converged)';
    else if (run.stopped) outcome = ' (stopped)';
    else if (Number.isFinite(run.endStep)) outcome = ' (max steps, not converged)';
    add('Steps', Number.isFinite(run.endStep)
      ? `${run.endStep}${Number.isFinite(run.maxSteps) ? ` of at most ${run.maxSteps}` : ''}${outcome}`
      : (Number.isFinite(run.maxSteps) ? `at most ${run.maxSteps}` : null));
    add('Method', 'FIRE, positions and cell');
    add('Potential', run.potential);
    add('Force tolerance', num(run.forceTolEvA, 5) && `${num(run.forceTolEvA, 5)} eV/Å`);
    add('Target pressure', num(run.pressureGPa, 3) && `${num(run.pressureGPa, 3)} GPa`);
    add('Stress tolerance', num(run.stressTolGPa, 3) && `${num(run.stressTolGPa, 3)} GPa`);
  }
  add('Atoms', Number.isFinite(run.atoms) ? String(run.atoms) : null);
  if (typeof run.wyckoffLock === 'boolean') add('Wyckoff lock', run.wyckoffLock ? 'on' : 'off');
  add('CrysViz', run.version);
  return rows;
}

/** A record's title: "MD run 2 (NVT)", "Relaxation". */
export function runRecordTitle(run, index, count) {
  const base = run.kind === 'md' ? `MD run${count > 1 ? ` ${index + 1}` : ''}` : `Relaxation${count > 1 ? ` ${index + 1}` : ''}`;
  return run.kind === 'md' && run.ensemble ? `${base} (${run.ensemble})` : base;
}

/** A record as copyable text: the title, then "label: value" lines. */
export function runRecordText(run, index, count) {
  return [runRecordTitle(run, index, count), ...runRecordRows(run).map(([label, value]) => `${label}: ${value}`)].join('\n');
}
