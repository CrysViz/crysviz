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
