// Equations of state (docs/eos/eosMath.js EOS_FORMS): each form's P(V) is
// -dE/dV, V0 is the minimum, K0 = -V dP/dV and K0' = dK/dP there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EOS_FORMS, DEFAULT_EOS_FORM, eosForm, A3_GPA_TO_EV, birchMurnaghanEnergy } from '../../docs/eos/eosMath.js';

const E0 = -10;
const V0 = 40;
const K0 = 100;
const K0P = 4.5;

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

for (const [id, form] of Object.entries(EOS_FORMS)) {
  const k0p = form.fixedK0Prime ?? K0P;
  const E = (V) => form.energy(V, E0, V0, K0, k0p);
  const P = (V) => form.pressure(V, V0, K0, k0p);

  test(`${id}: P(V) = -dE/dV over a ±15 % range`, () => {
    for (let V = 34; V <= 46; V += 0.5) {
      const h = 1e-5;
      const dEdV = (E(V + h) - E(V - h)) / (2 * h) / A3_GPA_TO_EV; // eV/Å³ -> GPa
      near(P(V), -dEdV, 1e-5, `V = ${V}`);
    }
  });

  test(`${id}: E(V0) = E0, P(V0) = 0, K = -V dP/dV = K0 and dK/dP = K0' at V0`, () => {
    near(E(V0), E0, 1e-12, 'E(V0)');
    near(P(V0), 0, 1e-12, 'P(V0)');
    const h = 1e-4;
    const K = (V) => -V * (P(V + h) - P(V - h)) / (2 * h);
    near(K(V0), K0, 1e-4, 'K0');
    const dV = 1e-2;
    const dKdP = (K(V0 + dV) - K(V0 - dV)) / (P(V0 + dV) - P(V0 - dV));
    near(dKdP, k0p, 1e-3, "K0'");
  });
}

test('bm2 is bm3 with K0\' held at 4, whatever K0\' it is handed', () => {
  assert.equal(EOS_FORMS.bm2.fixedK0Prime, 4);
  for (const V of [35, 40, 45]) {
    near(EOS_FORMS.bm2.energy(V, E0, V0, K0, 7), birchMurnaghanEnergy(V, E0, V0, K0, 4), 1e-12, `E(${V})`);
  }
});

test('Vinet and BM3 differ away from V0 for the same parameters', () => {
  const d = EOS_FORMS.vinet.pressure(34, V0, K0, K0P) - EOS_FORMS.bm3.pressure(34, V0, K0, K0P);
  assert.ok(Math.abs(d) > 0.05, `ΔP at 34 Å³ = ${d} GPa`);
});

test('eosForm falls back to the default for an unknown id', () => {
  assert.equal(DEFAULT_EOS_FORM, 'bm3');
  assert.equal(eosForm('nope'), EOS_FORMS.bm3);
  assert.equal(eosForm('vinet').label, 'Vinet');
});

test('Vinet energy is finite and continuous through K0\' = 1 (the textbook form divides by zero there)', async () => {
  const { vinetEnergy, vinetPressure } = await import('../../docs/eos/eosMath.js');
  for (const V of [30, 36, 40, 44, 50]) {
    const at1 = vinetEnergy(V, -10, 40, 100, 1);
    assert.ok(Number.isFinite(at1), `V = ${V}: ${at1}`);
    for (const kp of [1 + 1e-9, 1 - 1e-6, 1.049, 1.051]) {
      const e = vinetEnergy(V, -10, 40, 100, kp);
      assert.ok(Math.abs(e - at1) < 0.02 * Math.abs(at1 + 10) + 1e-9, `V = ${V}, K0' = ${kp}: ${e} vs ${at1}`);
    }
    // P = -dE/dV holds on the series side too.
    const h = 1e-4;
    const dEdV = (vinetEnergy(V + h, -10, 40, 100, 1.01) - vinetEnergy(V - h, -10, 40, 100, 1.01)) / (2 * h);
    assert.ok(Math.abs(-dEdV / 0.006241509 - vinetPressure(V, 40, 100, 1.01)) < 1e-4 * Math.max(1, Math.abs(vinetPressure(V, 40, 100, 1.01))), `P at V = ${V}`);
  }
});
