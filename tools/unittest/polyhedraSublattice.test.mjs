// model/polyhedraSublattice.js: Polyhedra ▸ Colour by ▸ Sublattice. Face-
// sharing polyhedra never share a colour, with as few colours as the crystal
// allows, taken from the crystal's own translations, so the answer does not
// depend on the cell the file uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { faceLinks, cellTranslations, sublatticeColouring } from '../../docs/model/polyhedraSublattice.js';

const vecMat = (v, m) => [0, 1, 2].map((k) => v[0] * m[0][k] + v[1] * m[1][k] + v[2] * m[2][k]);
const cubic = (a) => [[a, 0, 0], [0, a, 0], [0, 0, a]];

/** One site per centre atom: its ligands within `cutoff` (periodic images). */
function buildSites(lattice, species, frac, centreEl, ligandEl, cutoff) {
  const sites = [], centres = [];
  frac.forEach((p, i) => {
    if (species[i] !== centreEl) return;
    const verts = [];
    frac.forEach((q, j) => {
      if (species[j] !== ligandEl) return;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const x = vecMat([q[0] + a - p[0], q[1] + b - p[1], q[2] + c - p[2]], lattice);
        if (Math.hypot(...x) < cutoff) verts.push({ src: j, cell: [a, b, c] });
      }
    });
    sites.push({ centre: p.slice(), verts });
    centres.push(i);
  });
  return { sites, centres };
}

/** Every face-sharing pair gets two colours, seen from a few cells. */
function assertProper(res, links) {
  for (const l of links) {
    for (const c of [[0, 0, 0], [1, 0, 0], [0, 1, 1], [-1, 2, 0], [3, -1, 2]]) {
      const ca = res.colourOf(l.a, c);
      const cb = res.colourOf(l.b, c.map((x, k) => x + l.d[k]));
      assert.notEqual(ca, cb, `link ${l.a}→${l.b} ${l.d} from cell ${c}`);
    }
  }
}

// ---- LaH10 (Fm-3m, a = 5.09 Å, H on 8c and 32f x = 0.12053)
const A = 5.09, X = 0.12053;
function lah10Conventional() {
  const fcc = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  const species = [], frac = [];
  fcc.forEach((t) => { species.push('La'); frac.push(t); });
  for (const x of [0.25, 0.75]) for (const y of [0.25, 0.75]) for (const z of [0.25, 0.75]) { species.push('H'); frac.push([x, y, z]); }
  const seen = new Set();
  for (const t of fcc) for (const dx of [X, -X]) for (const dy of [X, -X]) for (const dz of [X, -X]) {
    const p = [0.5 + t[0] + dx, 0.5 + t[1] + dy, 0.5 + t[2] + dz].map((v) => ((v % 1) + 1) % 1);
    const key = p.map((v) => v.toFixed(5)).join();
    if (seen.has(key)) continue;
    seen.add(key); species.push('H'); frac.push(p);
  }
  return { lattice: cubic(A), species, frac };
}
function supercell(s, n) {
  const species = [], frac = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    s.frac.forEach((p, a) => { species.push(s.species[a]); frac.push([(p[0] + i) / n, (p[1] + j) / n, (p[2] + k) / n]); });
  }
  return { lattice: s.lattice.map((r) => r.map((x) => x * n)), species, frac };
}
function lah10Primitive() {
  const conv = lah10Conventional();
  const P = [[0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]]; // rows, in conventional fractions
  // conventional fractional → primitive fractional: solve f_conv = f_prim · P
  const inv = (m) => {
    const d = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const c = (r1, c1, r2, c2) => m[r1][c1] * m[r2][c2] - m[r1][c2] * m[r2][c1];
    return [[c(1, 1, 2, 2) / d, -c(0, 1, 2, 2) / d, c(0, 1, 1, 2) / d], [-c(1, 0, 2, 2) / d, c(0, 0, 2, 2) / d, -c(0, 0, 1, 2) / d], [c(1, 0, 2, 1) / d, -c(0, 0, 2, 1) / d, c(0, 0, 1, 1) / d]];
  };
  const Pinv = inv(P);
  const species = [], frac = [], seen = new Set();
  conv.frac.forEach((p, i) => {
    const f = vecMat(p, Pinv).map((v) => { const w = ((v % 1) + 1) % 1; return w > 1 - 1e-6 ? 0 : w; });
    const key = `${conv.species[i]}|${f.map((v) => v.toFixed(5)).join()}`;
    if (seen.has(key)) return;
    seen.add(key); species.push(conv.species[i]); frac.push(f);
  });
  return { lattice: P.map((r) => r.map((x) => x * A)), species, frac };
}

function colourLaH10(s) {
  const { sites, centres } = buildSites(s.lattice, s.species, s.frac, 'La', 'H', 2.4);
  for (const site of sites) assert.equal(site.verts.length, 32, 'H32 cage');
  const res = sublatticeColouring({ lattice: s.lattice, atomFrac: s.frac, atomSpecies: s.species, sites });
  return { res, sites, centres, links: faceLinks(sites) };
}

test('face links: an H32 cage of LaH10 shares a hexagon with each of its 12 neighbours', () => {
  const s = lah10Conventional();
  const { sites } = buildSites(s.lattice, s.species, s.frac, 'La', 'H', 2.4);
  const links = faceLinks(sites);
  const perSite = new Array(sites.length).fill(0);
  for (const l of links) { perSite[l.a]++; perSite[l.b]++; assert.equal(l.shared, 6, 'a hexagon: 6 shared corners'); }
  assert.deepEqual(perSite, [12, 12, 12, 12]);
});

test('translations: the conventional LaH10 cell has its 4 F-centring vectors', () => {
  const s = lah10Conventional();
  const T = cellTranslations(s.frac, s.species);
  assert.equal(T.length, 4);
});

test('LaH10, conventional cell: the four fcc sublattices, corner first', () => {
  const s = lah10Conventional();
  const { res, links, centres } = colourLaH10(s);
  assert.equal(res.colourCount, 4);
  assert.equal(res.index, 4);
  assert.equal(res.regular, true);
  assertProper(res, links);
  // La at (0,0,0), (½,½,0), (½,0,½), (0,½,½) in that order of colours
  const order = centres.map((i, site) => ({ p: s.frac[i], c: res.colourOf(site) }));
  const colourAt = (p) => order.find((o) => o.p.every((x, k) => Math.abs(x - p[k]) < 1e-9)).c;
  assert.deepEqual([colourAt([0, 0, 0]), colourAt([0.5, 0.5, 0]), colourAt([0.5, 0, 0.5]), colourAt([0, 0.5, 0.5])], [0, 1, 2, 3]);
  // a cell over: still the same sublattice (the pattern repeats with the cell)
  assert.equal(res.colourOf(0, [1, 0, 0]), res.colourOf(0));
});

test('LaH10, 2×2×2 supercell: still 4 colours, 8 cages each, same sublattices', () => {
  const s = supercell(lah10Conventional(), 2);
  const { res, links, centres } = colourLaH10(s);
  assert.equal(res.colourCount, 4);
  assertProper(res, links);
  const counts = [0, 0, 0, 0];
  centres.forEach((i, site) => { counts[res.colourOf(site)]++; });
  assert.deepEqual(counts, [8, 8, 8, 8]);
  const colourAt = (pConv) => {
    const site = centres.findIndex((i) => s.frac[i].every((x, k) => Math.abs(x * 2 - pConv[k]) < 1e-9));
    return res.colourOf(site);
  };
  assert.equal(colourAt([1, 1, 1]), 0, 'every corner of the conventional cells: corner sublattice');
  assert.equal(colourAt([1.5, 1.5, 1]), 1);
  assert.equal(colourAt([0.5, 1, 1.5]), 2);
  assert.equal(colourAt([1, 0.5, 0.5]), 3);
});

test('LaH10, primitive cell (one La): 4 colours across its images', () => {
  const s = lah10Primitive();
  assert.equal(s.frac.length, 11);
  const { res, links } = colourLaH10(s);
  assert.equal(res.colourCount, 4);
  assertProper(res, links);
  const seen = new Set();
  for (let a = 0; a <= 1; a++) for (let b = 0; b <= 1; b++) for (let c = 0; c <= 1; c++) seen.add(res.colourOf(0, [a, b, c]));
  assert.equal(seen.size, 4);
  // the same sublattices in the same order as the conventional cell: the
  // images at (½,½,0)a, (½,0,½)a, (0,½,½)a are the primitive vectors a3, a2, a1
  assert.deepEqual([res.colourOf(0, [0, 0, 0]), res.colourOf(0, [0, 0, 1]), res.colourOf(0, [0, 1, 0]), res.colourOf(0, [1, 0, 0])], [0, 1, 2, 3]);
});

// ---- CaH6 (Im-3m, sodalite H24 cages on a bcc lattice)
function cah6(bodyEl = 'Ca') {
  const species = ['Ca', bodyEl], frac = [[0, 0, 0], [0.5, 0.5, 0.5]];
  const h = [[0.25, 0, 0.5], [0.75, 0, 0.5], [0.5, 0.25, 0], [0.5, 0.75, 0], [0, 0.5, 0.25], [0, 0.5, 0.75]];
  for (const p of h) {
    species.push('H', 'H');
    frac.push(p, p.map((x) => ((x + 0.5) % 1)));
  }
  return { lattice: cubic(3.5), species, frac };
}

test('CaH6: cages share hexagons (8) and squares (6): 4 colours', () => {
  const s = cah6();
  const sitesCa = buildSites(s.lattice, s.species, s.frac, 'Ca', 'H', 2.2);
  for (const site of sitesCa.sites) assert.equal(site.verts.length, 24);
  const res = sublatticeColouring({ lattice: s.lattice, atomFrac: s.frac, atomSpecies: s.species, sites: sitesCa.sites });
  const links = faceLinks(sitesCa.sites);
  assert.equal(res.colourCount, 4);
  assertProper(res, links);
});

test('two metals on the bcc sites (no centring): each kind its own 2 colours', () => {
  const s = cah6('Sr');
  const a = buildSites(s.lattice, s.species, s.frac, 'Ca', 'H', 2.2);
  const b = buildSites(s.lattice, s.species, s.frac, 'Sr', 'H', 2.2);
  const sites = [...a.sites, ...b.sites];
  const kinds = [...a.sites.map(() => 'Ca'), ...b.sites.map(() => 'Sr')];
  const res = sublatticeColouring({ lattice: s.lattice, atomFrac: s.frac, atomSpecies: s.species, sites, kinds });
  assert.equal(res.colourCount, 4);
  assert.deepEqual(res.kindOfColour, ['Ca', 'Ca', 'Sr', 'Sr']);
  assertProper(res, faceLinks(sites));
});

test('NiAs: face-sharing octahedra along c alternate in 2 colours', () => {
  const a = 3.62, c = 5.03;
  const lattice = [[a, 0, 0], [-a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]];
  const species = ['Ni', 'Ni', 'As', 'As'];
  const frac = [[0, 0, 0], [0, 0, 0.5], [1 / 3, 2 / 3, 0.25], [2 / 3, 1 / 3, 0.75]];
  const { sites } = buildSites(lattice, species, frac, 'Ni', 'As', 2.7);
  for (const site of sites) assert.equal(site.verts.length, 6);
  const links = faceLinks(sites);
  assert.ok(links.some((l) => l.shared === 3), 'octahedra share a triangle');
  const res = sublatticeColouring({ lattice, atomFrac: frac, atomSpecies: species, sites });
  assert.equal(res.colourCount, 2);
  assertProper(res, links);
});

test('corner-sharing perovskite octahedra share no face: 1 colour', () => {
  const species = ['Sr', 'Ti', 'O', 'O', 'O'];
  const frac = [[0, 0, 0], [0.5, 0.5, 0.5], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  const { sites } = buildSites(cubic(3.9), species, frac, 'Ti', 'O', 2.2);
  assert.equal(sites[0].verts.length, 6);
  assert.equal(faceLinks(sites).length, 0);
  const res = sublatticeColouring({ lattice: cubic(3.9), atomFrac: frac, atomSpecies: species, sites });
  assert.equal(res.colourCount, 1);
});

test('an isolated octahedron in a large cell: 1 colour', () => {
  const species = ['Ti', 'O', 'O', 'O', 'O', 'O', 'O'];
  const d = 1.95 / 15;
  const frac = [[0.5, 0.5, 0.5], [0.5 + d, 0.5, 0.5], [0.5 - d, 0.5, 0.5], [0.5, 0.5 + d, 0.5], [0.5, 0.5 - d, 0.5], [0.5, 0.5, 0.5 + d], [0.5, 0.5, 0.5 - d]];
  const { sites } = buildSites(cubic(15), species, frac, 'Ti', 'O', 2.2);
  const res = sublatticeColouring({ lattice: cubic(15), atomFrac: frac, atomSpecies: species, sites });
  assert.equal(res.colourCount, 1);
});
