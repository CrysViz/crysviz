// EOS scans on the ASE backend (backend/server.py): EOS ▸ Compute from
// potential and MCP/Python run_eos compute with the Atomistic window's
// potential, the ASE server included, through the same relaxer as NEP and
// PET-MAD. Against ASE's EMT copper (4-atom fcc cell):
//   - run_eos with potential "ase", a volume scan of ±6 %: every point
//     computed on the server, the fit reliable, V0 and B0 equal to ASE's own
//     equation of state (ase.eos, Birch–Murnaghan) within 0.2 % and 2 %
//   - the EOS window's Compute (a pressure scan, -2 to 10 GPa): the points'
//     pressures within the scan's 0.2 GPa of their targets, the fit's K0
//     equal to ASE's, the window naming the ASE server as the potential
// Needs a Python with ase, flask-socketio and simple-websocket
// (CRYSVIZ_ASE_PYTHON, default python3) and SciPy in Pyodide for the fit;
// without the Python only the skip is reported.
'use strict';
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const H = require('../harness');

const PYTHON = process.env.CRYSVIZ_ASE_PYTHON || 'python3';
const PORT = Number(process.env.ASE_EOS_TEST_PORT || 5098);
const SERVER = path.join(__dirname, '..', '..', '..', 'backend', 'server.py');
const A = 3.6;
const POSCAR = ['Cu fcc', '1.0', `${A} 0 0`, `0 ${A} 0`, `0 0 ${A}`, 'Cu', '4', 'Direct',
  '0 0 0', '0.5 0.5 0', '0.5 0 0.5', '0 0.5 0.5'].join('\n');

// ASE's own EOS of the same cell (EMT): 13 volumes over ±6 %, Birch–Murnaghan.
const REFERENCE = `
import json, numpy as np
from ase.build import bulk
from ase.calculators.emt import EMT
from ase.eos import EquationOfState
from ase.units import GPa
a = bulk('Cu', 'fcc', a=${A}, cubic=True)
vols, ens = [], []
for s in np.linspace(0.94, 1.06, 13):
    b = a.copy(); b.set_cell(a.cell * s ** (1 / 3), scale_atoms=True); b.calc = EMT()
    vols.append(b.get_volume()); ens.append(b.get_potential_energy())
v0, e0, B = EquationOfState(vols, ens, eos='birchmurnaghan').fit()
print(json.dumps({'V0': v0, 'E0': e0, 'B0': B / GPa}))
`;

(async () => {
  const deps = spawnSync(PYTHON, ['-c', 'import ase, flask_socketio, simple_websocket'], { encoding: 'utf8' });
  if (deps.status !== 0) {
    console.log(`  (${PYTHON} lacks ase / flask-socketio / simple-websocket — EOS-on-ASE checks skipped)`);
    H.check('skipped: no Python with ASE', true);
    process.exit(0);
  }
  const ref = JSON.parse(spawnSync(PYTHON, ['-c', REFERENCE], { encoding: 'utf8' }).stdout);
  const server = spawn(PYTHON, [SERVER, '--model', 'emt', '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${log}`)), 30000);
    const onData = (chunk) => {
      log += chunk;
      if (/Running on/.test(log)) { clearTimeout(timer); resolve(); }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited (${code}):\n${log}`)); });
  });

  const { browser, page, errors } = await H.launchApp();
  try {
    await page.evaluate(async (poscar) => (await import('./core/crystal-viewer.js')).loadStructure(poscar, 'Cu4'), POSCAR);
    await page.waitForTimeout(1500);
    // Pick ASE in the Atomistic window and connect, as a user would.
    const state = await page.evaluate(async (port) => {
      const { openPanel } = await import('./ui/panels/PanelManager.js');
      openPanel('backend');
      await new Promise((r) => setTimeout(r, 300));
      document.querySelector('#BackendPotentialSelector button[data-potential="ase"]')?.click();
      await new Promise((r) => setTimeout(r, 200));
      const url = /** @type {HTMLInputElement} */ (document.querySelector('#BackendPotentialSelector [data-role="ase-url"]'));
      url.value = `http://127.0.0.1:${port}`;
      /** @type {HTMLElement} */ (document.querySelector('#BackendPotentialSelector [data-role="connect-ase"]')).click();
      const stateEl = document.querySelector('#BackendPotentialSelector [data-role="backend-state"]');
      for (let i = 0; i < 100 && !/EMT/.test(stateEl?.textContent || ''); i++) await new Promise((r) => setTimeout(r, 100));
      return stateEl?.textContent || '';
    }, PORT);
    H.check('the ASE server is connected (EMT)', /EMT/.test(state), state);

    // ---- MCP/Python: run_eos on the server, a volume scan --------------------------------
    const run = await page.evaluate(async () => {
      const host = /** @type {any} */ (window).crysvizHost;
      let r = await host.dispatch({ command: 'run_eos', args: { potential: 'ase', volumeRangePct: 6, points: 7, waitS: 25 } });
      if (!r.ok) return r;
      let view = r.result;
      for (let i = 0; i < 12 && view.status === 'running'; i++) {
        r = await host.dispatch({ command: 'wait_job', args: { jobId: view.jobId, waitS: 25 } });
        view = r.result;
      }
      return { ok: true, view };
    });
    const res = run.view?.result;
    const ev = res?.fit?.energyVolume;
    if (/SciPy|Pyodide/.test(run.view?.error?.message ?? '')) {
      H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, run.view.error.message);
    } else {
      H.check('run_eos with potential "ase": done on the server, 7 points of a volume scan, the fit reliable',
        run.ok && run.view.status === 'done' && res.potential === 'ase' && res.scan.mode === 'volume' && res.scan.points === 7
          && res.scan.unconverged === 0 && res.fitReliable === true, JSON.stringify(run.view).slice(0, 600));
      H.check(`its E-V fit is ASE's own EOS: V0 ${ref.V0.toFixed(3)} Å³ (±0.2 %), B0 ${ref.B0.toFixed(1)} GPa (±2 %)`,
        Math.abs(ev.V0 / ref.V0 - 1) < 0.002 && Math.abs(ev.B0GPa / ref.B0 - 1) < 0.02, JSON.stringify(ev));
      H.check('its energies are the server\'s (E0 equal to ASE\'s within 1 meV)', Math.abs(ev.E0 - ref.E0) < 1e-3, `${ev.E0} vs ${ref.E0}`);
    }

    // ---- the EOS window: Compute from potential (a pressure scan) ------------------------
    const ui = await page.evaluate(async () => {
      const { openPanel } = await import('./ui/panels/PanelManager.js');
      openPanel('eos');
      await new Promise((r) => setTimeout(r, 400));
      const body = document.getElementById('cvPanelBody-eos');
      body.querySelector('#eosComputePoints')?.closest('details')?.setAttribute('open', '');
      const set = (id, v) => {
        const el = /** @type {HTMLInputElement} */ (body.querySelector(id));
        el.value = String(v);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      set('#eosComputePoints', 5);
      set('#eosComputePMin', -2);
      set('#eosComputePMax', 10);
      /** @type {HTMLElement} */ (body.querySelector('#eosComputeBtn')).click();
      const status = () => body.querySelector('.eos-status')?.textContent ?? '';
      const info = () => body.querySelector('.eos-column-info')?.textContent ?? '';
      // The window still shows run_eos's 7 points: wait for its own 5.
      for (let i = 0; i < 600 && !(/^Fit complete/.test(status()) && /: 5 points/.test(info())) && !/Error/.test(status()); i++) {
        await new Promise((r) => setTimeout(r, 200));
      }
      return {
        status: status(),
        info: body.querySelector('.eos-column-info')?.textContent ?? '',
        notice: body.querySelector('.potential-notice, [data-role="potential-notice"]')?.textContent ?? body.textContent.match(/Potential:[^\n]*/)?.[0] ?? '',
        K0: parseFloat(document.getElementById('eos-ev-K0')?.textContent ?? ''),
        pv: [...(document.getElementById('pv-plot')?.data ?? [])].find((t) => t.name === 'Data')?.y ?? [],
      };
    });
    H.check('the EOS window computes on the server: 5 points, the fit completes, the data line names the ASE server',
      /^Fit complete/.test(ui.status) && /^Computed with ASE: EMT .* on http:\/\/127\.0\.0\.1:\d+: 5 points/.test(ui.info)
        && /Runs with ASE — EMT/.test(ui.notice), JSON.stringify(ui).slice(0, 500));
    const targets = [-2, 1, 4, 7, 10];
    // The scan's pressure tolerance (eos/eosCompute.js pressureTolGPa): 0.2 GPa.
    H.check('each point relaxed to its target pressure, within the scan\'s 0.2 GPa',
      ui.pv.length === 5 && [...ui.pv].sort((a, b) => a - b).every((p, i) => Math.abs(p - targets[i]) <= 0.2 + 1e-9), JSON.stringify(ui.pv));
    H.check(`its K0 is ASE's own (${ref.B0.toFixed(1)} GPa, ±3 %)`, Math.abs(ui.K0 / ref.B0 - 1) < 0.03, String(ui.K0));
    const relevant = errors.filter((e) => !/favicon|ERR_CONNECTION_REFUSED|127\.0\.0\.1:1\b/.test(e));
    H.check('no page errors', relevant.length === 0, relevant[0] || '');
  } finally {
    server.kill();
  }
  await H.finish(browser);
})().catch(H.crash);
