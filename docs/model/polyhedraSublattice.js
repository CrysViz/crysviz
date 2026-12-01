// Sublattice colouring of polyhedra ("every other"), behind Polyhedra ▸
// Colour by ▸ Sublattice: every polyhedron gets one of a few colours so that
// two polyhedra sharing a FACE never have the same colour, with as few colours
// as possible, in a pattern that repeats with the crystal. Pure: no three.js,
// no app state.
//
// The colours come from the crystal's own translations, not from the cell the
// file happens to use, so LaH10 gives its four fcc sublattices whether it is
// read as the primitive cell, the conventional cell or a supercell:
//
//  1. Translations: the pure translations T of the whole structure (every atom
//     onto an atom of its element) inside the file's cell, plus the cell
//     vectors, generate the crystal's lattice Λ (basis B, in the cell's
//     fractional coordinates).
//  2. Orbits: polyhedra whose centres differ by a vector of Λ are one orbit
//     (a sublattice in the crystallographic sense); each centre is its
//     orbit's representative plus a vector λ of Λ (integer coordinates).
//  3. Sublattice: the smallest-index sublattice Λ' of Λ (index 1, 2, … 8,
//     every Hermite normal form) such that no two face-sharing polyhedra of
//     one orbit differ by a vector of Λ'; among equal indices the most
//     compact one (shortest basis). A polyhedron's class is (orbit, λ mod Λ').
//     For fcc LaH10 that is the conventional simple-cubic lattice, index 4.
//  4. Merge: classes that never touch may share a colour — the class graph is
//     coloured with as few colours as possible, separately per kind (a kind is
//     what the caller groups, e.g. the centre element), so kinds keep their
//     own colours. Colour order: by kind, then by the representative's
//     position (z, then y, then x), so the corner sublattice comes first.
//
// When the structure has no translations beyond its cell (noise from MD, a
// disordered cell), Λ is the cell's own lattice and every polyhedron of the
// cell is its own orbit: the result is still valid, only less regular.

const MAX_INDEX = 8;
const MAX_DENOMINATOR = 24;

const wrap01 = (x) => x - Math.floor(x);
/** Signed distance to the nearest integer. */
const nearInt = (x) => x - Math.round(x);

/**
 * Face-sharing links between sites. A site is one polyhedron of the cell; its
 * corners are atoms (source index `src`) in the periodic image `cell`
 * relative to the site's own cell. Sites a and b (b in the image d of the
 * cell) share a face when at least `minShared` corners are the same atoms.
 * @param {Array<{verts: Array<{src: number, cell: number[]}>}>} sites
 * @param {number} [minShared]
 * @returns {Array<{a: number, b: number, d: number[], shared: number}>} each
 *   link once (a < b, or a === b with d lexicographically positive)
 */
export function faceLinks(sites, minShared = 3) {
  /** @type {Map<number, Array<{site: number, cell: number[]}>>} */
  const bySrc = new Map();
  sites.forEach((s, i) => {
    for (const v of s.verts) {
      let list = bySrc.get(v.src);
      if (!list) bySrc.set(v.src, list = []);
      list.push({ site: i, cell: v.cell });
    }
  });
  const links = [];
  sites.forEach((s, a) => {
    /** @type {Map<string, number>} */
    const count = new Map();
    for (const v of s.verts) {
      for (const o of bySrc.get(v.src) ?? []) {
        const d0 = v.cell[0] - o.cell[0], d1 = v.cell[1] - o.cell[1], d2 = v.cell[2] - o.cell[2];
        if (o.site === a && d0 === 0 && d1 === 0 && d2 === 0) continue;
        const key = `${o.site},${d0},${d1},${d2}`;
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    }
    for (const [key, n] of count) {
      if (n < minShared) continue;
      const [b, d0, d1, d2] = key.split(',').map(Number);
      const positive = d0 > 0 || (d0 === 0 && (d1 > 0 || (d1 === 0 && d2 > 0)));
      if (a < b || (a === b && positive)) links.push({ a, b, d: [d0, d1, d2], shared: n });
    }
  });
  return links;
}

/**
 * Pure translations of the structure inside its cell (fractional, each in
 * [0, 1)), the zero translation first.
 * @param {number[][]} frac fractional positions of every atom
 * @param {Array<string|number>} species per atom
 * @param {number} tol fractional tolerance per axis
 */
export function cellTranslations(frac, species, tol = 1e-3) {
  const n = frac.length;
  if (!n) return [[0, 0, 0]];
  const G = Math.max(4, Math.min(256, Math.floor(0.5 / tol)));
  /** @type {Map<string, number[]>} */
  const grid = new Map();
  const bin = (x) => ((Math.floor(wrap01(x) * G) % G) + G) % G;
  for (let i = 0; i < n; i++) {
    const p = frac[i];
    const key = `${species[i]}|${bin(p[0])},${bin(p[1])},${bin(p[2])}`;
    let list = grid.get(key);
    if (!list) grid.set(key, list = []);
    list.push(i);
  }
  const hasAtom = (sp, x, y, z) => {
    const bx = bin(x), by = bin(y), bz = bin(z);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(`${sp}|${(bx + dx + G) % G},${(by + dy + G) % G},${(bz + dz + G) % G}`);
      if (!list) continue;
      for (const j of list) {
        const q = frac[j];
        if (Math.abs(nearInt(x - q[0])) < tol && Math.abs(nearInt(y - q[1])) < tol && Math.abs(nearInt(z - q[2])) < tol) return true;
      }
    }
    return false;
  };
  // candidates: from one atom of the rarest element to every atom of it
  /** @type {Map<string|number, number[]>} */
  const bySpecies = new Map();
  species.forEach((sp, i) => { let l = bySpecies.get(sp); if (!l) bySpecies.set(sp, l = []); l.push(i); });
  const rarest = [...bySpecies.values()].reduce((m, l) => (l.length < m.length ? l : m));
  const i0 = rarest[0];
  const out = [[0, 0, 0]];
  for (const j of rarest) {
    if (j === i0) continue;
    const t = [0, 1, 2].map((k) => wrap01(frac[j][k] - frac[i0][k]));
    for (let k = 0; k < 3; k++) if (t[k] > 1 - tol) t[k] = 0;
    if (t.every((x) => x < tol)) continue;
    if (out.some((u) => u.every((x, k) => Math.abs(nearInt(x - t[k])) < tol))) continue;
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      const p = frac[i];
      ok = hasAtom(species[i], p[0] + t[0], p[1] + t[1], p[2] + t[2]);
    }
    if (ok) out.push(t);
  }
  return out;
}

// ------------------------------------------------------------ integer lattices

function det3(m) {
  return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
}

function inv3(m) {
  const d = det3(m);
  const c = (r1, c1, r2, c2) => m[r1][c1] * m[r2][c2] - m[r1][c2] * m[r2][c1];
  return [
    [c(1, 1, 2, 2) / d, -c(0, 1, 2, 2) / d, c(0, 1, 1, 2) / d],
    [-c(1, 0, 2, 2) / d, c(0, 0, 2, 2) / d, -c(0, 0, 1, 2) / d],
    [c(1, 0, 2, 1) / d, -c(0, 0, 2, 1) / d, c(0, 0, 1, 1) / d],
  ];
}

/** Row vector times matrix. */
const vecMat = (v, m) => [0, 1, 2].map((k) => v[0] * m[0][k] + v[1] * m[1][k] + v[2] * m[2][k]);

/**
 * A basis (3 integer rows) of the lattice the integer row vectors generate
 * (row-style Hermite reduction by repeated Euclid steps).
 * @param {number[][]} rows
 */
function latticeBasis(rows) {
  const r = rows.map((v) => v.slice()).filter((v) => v.some((x) => x !== 0));
  const basis = [];
  for (let col = 0; col < 3; col++) {
    // gcd-reduce column `col` among the remaining rows
    for (;;) {
      const nz = r.filter((v) => v[col] !== 0);
      if (nz.length <= 1) break;
      nz.sort((u, v) => Math.abs(u[col]) - Math.abs(v[col]));
      const p = nz[0];
      for (const v of nz.slice(1)) {
        const q = Math.trunc(v[col] / p[col]);
        for (let k = 0; k < 3; k++) v[k] -= q * p[k];
      }
    }
    const idx = r.findIndex((v) => v[col] !== 0);
    if (idx < 0) return null; // rank < 3
    const p = r.splice(idx, 1)[0];
    if (p[col] < 0) for (let k = 0; k < 3; k++) p[k] = -p[k];
    basis.push(p);
  }
  return basis;
}

/** Every Hermite normal form of index k: rows (a,0,0), (b,c,0), (d,e,f). */
function* hermiteForms(k) {
  for (let a = 1; a <= k; a++) {
    if (k % a) continue;
    for (let c = 1; c <= k / a; c++) {
      if ((k / a) % c) continue;
      const f = k / a / c;
      for (let b = 0; b < a; b++) for (let d = 0; d < a; d++) for (let e = 0; e < c; e++) {
        yield [[a, 0, 0], [b, c, 0], [d, e, f]];
      }
    }
  }
}

/** Coset of the integer vector v modulo the HNF lattice h, as an index < det h. */
function cosetIndex(h, v) {
  let x = v[0], y = v[1], z = v[2];
  const x3 = Math.floor(z / h[2][2]);
  x -= x3 * h[2][0]; y -= x3 * h[2][1]; z -= x3 * h[2][2];
  const x2 = Math.floor(y / h[1][1]);
  x -= x2 * h[1][0]; y -= x2 * h[1][1];
  const x1 = Math.floor(x / h[0][0]);
  x -= x1 * h[0][0];
  return x + h[0][0] * (y + h[1][1] * z);
}

const inLattice = (h, v) => cosetIndex(h, v) === 0;

/** Sum of squared lengths of three short independent vectors of a lattice
 *  (rows of h in Λ coordinates, `toCart` maps them to Å): its compactness. */
function compactness(h, toCart) {
  const vecs = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
    if (!i && !j && !k) continue;
    const v = [0, 1, 2].map((c) => i * h[0][c] + j * h[1][c] + k * h[2][c]);
    const x = toCart(v);
    vecs.push({ v, len2: x[0] * x[0] + x[1] * x[1] + x[2] * x[2] });
  }
  vecs.sort((p, q) => p.len2 - q.len2);
  const chosen = [];
  for (const c of vecs) {
    if (chosen.length === 0) chosen.push(c);
    else if (chosen.length === 1) {
      const a = chosen[0].v, b = c.v;
      const cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      if (cr.some((x) => x !== 0)) chosen.push(c);
    } else if (det3([chosen[0].v, chosen[1].v, c.v]) !== 0) { chosen.push(c); break; }
  }
  return chosen.reduce((s, c) => s + c.len2, 0);
}

/** Fewest colours for a small graph (adjacency sets), exact by backtracking. */
function colourGraph(n, adj) {
  if (!n) return { colours: [], count: 0 };
  const order = [...Array(n).keys()].sort((p, q) => adj[q].size - adj[p].size);
  for (let k = 1; k <= n; k++) {
    const col = new Array(n).fill(-1);
    const place = (pos) => {
      if (pos === n) return true;
      const v = order[pos];
      for (let c = 0; c < k; c++) {
        let free = true;
        for (const u of adj[v]) if (col[u] === c) { free = false; break; }
        if (!free) continue;
        col[v] = c;
        if (place(pos + 1)) return true;
        col[v] = -1;
      }
      return false;
    };
    if (place(0)) return { colours: col, count: k };
  }
  return { colours: [...Array(n).keys()], count: n };
}

/**
 * Sublattice colouring.
 * @param {object} input
 * @param {number[][]} input.lattice cell vectors (rows, Å)
 * @param {number[][]} input.atomFrac fractional positions of every atom
 * @param {Array<string|number>} input.atomSpecies per atom
 * @param {Array<{centre: number[], verts: Array<{src: number, cell: number[]}>}>} input.sites
 *   one per polyhedron of the cell: centre (fractional), corners
 * @param {Array<string|number>} [input.kinds] per site; colours are never
 *   shared between kinds (default: one kind)
 * @param {number} [input.tol] fractional tolerance (default 1e-3)
 * @returns {{
 *   colourCount: number, index: number, translations: number,
 *   orbitCount: number, regular: boolean, links: number,
 *   colourOf: (site: number, cell?: number[]) => number,
 *   kindOfColour: Array<string|number>,
 * }}
 *   colourOf gives the colour of a site's image in `cell` (cell offset of
 *   the file's lattice); `regular` is false when the structure showed no
 *   translations beyond its cell.
 */
export function sublatticeColouring({ lattice, atomFrac, atomSpecies, sites, kinds, tol = 1e-3 }) {
  const n = sites.length;
  const kindOf = (i) => (kinds ? kinds[i] : 0);
  const links = faceLinks(sites);

  // 1. the crystal's lattice Λ from the translations
  const T = cellTranslations(atomFrac, atomSpecies, tol);
  let D = 1;
  for (; D <= MAX_DENOMINATOR; D++) {
    if (T.every((t) => t.every((x) => Math.abs(nearInt(x * D)) < tol * D))) break;
  }
  let B = null;
  if (D <= MAX_DENOMINATOR) {
    const rows = T.map((t) => t.map((x) => Math.round(x * D)));
    rows.push([D, 0, 0], [0, D, 0], [0, 0, D]);
    B = latticeBasis(rows);
  }
  const regular = !!B && T.length > 1;
  if (!B) { D = 1; B = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; }
  const Binv = inv3(B);
  /** cell fractional → Λ coordinates */
  const toLambda = (p) => vecMat([p[0] * D, p[1] * D, p[2] * D], Binv);
  const toCart = (v) => {
    const f = vecMat(v, B).map((x) => x / D);
    return vecMat(f, lattice);
  };

  // 2. orbits and λ per site
  const orbitKeys = new Map();
  const orbitOf = new Int32Array(n);
  const lambda = [];
  for (let i = 0; i < n; i++) {
    const c = toLambda(sites[i].centre);
    const fl = c.map((x) => Math.floor(x + 1e-6));
    const fr = c.map((x, k) => x - fl[k]);
    const key = `${kindOf(i)}|${fr.map((x) => Math.round(x * 1000) % 1000).join(',')}`;
    let o = orbitKeys.get(key);
    if (o === undefined) { o = orbitKeys.size; orbitKeys.set(key, o); }
    orbitOf[i] = o;
    lambda.push(fl);
  }
  const cellToLambda = (d) => toLambda(d).map((x) => Math.round(x));

  // same-orbit link vectors (must not lie in Λ')
  const sameOrbit = [];
  const linkVec = [];
  for (const l of links) {
    const md = cellToLambda(l.d);
    const v = [0, 1, 2].map((k) => lambda[l.b][k] + md[k] - lambda[l.a][k]);
    linkVec.push(v);
    if (orbitOf[l.a] === orbitOf[l.b]) sameOrbit.push(v);
  }

  // 3. smallest valid sublattice Λ', most compact among equals
  let H = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let index = 1;
  if (sameOrbit.some((v) => v.every((x) => x === 0))) {
    index = 0; // a polyhedron sharing a face with itself: no colouring by sublattice
  } else if (sameOrbit.length) {
    let found = false;
    for (let k = 2; k <= MAX_INDEX && !found; k++) {
      let best = null, bestScore = Infinity;
      for (const h of hermiteForms(k)) {
        if (sameOrbit.some((v) => inLattice(h, v))) continue;
        const score = compactness(h, toCart);
        if (score < bestScore - 1e-9) { best = h; bestScore = score; }
      }
      if (best) { H = best; index = k; found = true; }
    }
    if (!found) index = 0;
  }

  if (index === 0) {
    // fallback: plain greedy colouring of the cell's sites (classes per site)
    const adj = Array.from({ length: n }, () => new Set());
    for (const l of links) if (l.a !== l.b) { adj[l.a].add(l.b); adj[l.b].add(l.a); }
    const col = new Int32Array(n).fill(-1);
    let count = 0;
    for (let i = 0; i < n; i++) {
      const used = new Set([...adj[i]].map((j) => col[j]));
      let c = 0;
      while (used.has(c)) c++;
      col[i] = c;
      count = Math.max(count, c + 1);
    }
    return {
      colourCount: count, index: 0, translations: T.length, orbitCount: orbitKeys.size,
      regular: false, links: links.length,
      colourOf: (site) => col[site] ?? 0,
      kindOfColour: Array.from({ length: count }, () => kindOf(0)),
    };
  }

  // 4. classes (orbit, coset) → merged colours, per kind
  const classKey = (orbit, v) => orbit * index + cosetIndex(H, v);
  const classOfSite = (i, md) => classKey(orbitOf[i], [0, 1, 2].map((k) => lambda[i][k] + md[k]));
  const orbitCount = orbitKeys.size;
  const nClass = orbitCount * index;
  const orbitKind = new Array(orbitCount);
  for (let i = 0; i < n; i++) orbitKind[orbitOf[i]] = kindOf(i);
  // A link between a's class and b's repeats at every lattice vector, so it
  // joins every coset of a's orbit to the coset one link vector away.
  const cosetReps = [];
  for (let z = 0; z < H[2][2]; z++) for (let y = 0; y < H[1][1]; y++) for (let x = 0; x < H[0][0]; x++) cosetReps.push([x, y, z]);
  const adj = Array.from({ length: nClass }, () => new Set());
  links.forEach((l, li) => {
    const oa = orbitOf[l.a], ob = orbitOf[l.b];
    for (const v of cosetReps) {
      const ca = classKey(oa, v);
      const cb = classKey(ob, [0, 1, 2].map((k) => v[k] + linkVec[li][k]));
      if (ca !== cb) { adj[ca].add(cb); adj[cb].add(ca); }
    }
  });
  // representative per class: its lowest (z, y, x) member among the images
  // in cells 0…3 along each axis (a primitive cell holds one polyhedron of
  // an fcc orbit; its other sublattices only appear in the neighbouring cells)
  const rep = new Array(nClass).fill(null);
  for (let i = 0; i < n; i++) {
    const w = sites[i].centre.map((x) => { const f = wrap01(x); return f > 1 - tol ? 0 : f; });
    const shift = sites[i].centre.map((x, k) => Math.round(w[k] - x));
    for (let d0 = 0; d0 <= 3; d0++) for (let d1 = 0; d1 <= 3; d1++) for (let d2 = 0; d2 <= 3; d2++) {
      const d = [d0 + shift[0], d1 + shift[1], d2 + shift[2]];
      const c = classOfSite(i, cellToLambda(d));
      const x = vecMat([w[0] + d0, w[1] + d1, w[2] + d2], lattice);
      if (!rep[c] || before(x, rep[c])) rep[c] = x;
    }
  }
  const kindsInOrder = [];
  for (let o = 0; o < orbitCount; o++) if (!kindsInOrder.includes(orbitKind[o])) kindsInOrder.push(orbitKind[o]);
  const colourOfClass = new Int32Array(nClass).fill(-1);
  const kindOfColour = [];
  for (const kind of kindsInOrder) {
    const members = [];
    for (let c = 0; c < nClass; c++) if (rep[c] && orbitKind[Math.floor(c / index)] === kind) members.push(c);
    const local = new Map(members.map((c, i) => [c, i]));
    const ladj = members.map((c) => new Set([...adj[c]].filter((u) => local.has(u)).map((u) => local.get(u))));
    const { colours, count } = colourGraph(members.length, ladj);
    // order this kind's colours by their lowest representative
    const firstRep = new Array(count).fill(null);
    members.forEach((c, i) => { const r = rep[c]; if (!firstRep[colours[i]] || before(r, firstRep[colours[i]])) firstRep[colours[i]] = r; });
    const order = [...Array(count).keys()].sort((p, q) => (before(firstRep[p], firstRep[q]) ? -1 : 1));
    const rank = new Map(order.map((c, i) => [c, i]));
    const base = kindOfColour.length;
    members.forEach((c, i) => { colourOfClass[c] = base + rank.get(colours[i]); });
    for (let i = 0; i < count; i++) kindOfColour.push(kind);
  }
  const colourCount = kindOfColour.length;

  return {
    colourCount, index, translations: T.length, orbitCount, regular, links: links.length,
    colourOf: (site, cell = [0, 0, 0]) => {
      const c = classOfSite(site, cellToLambda(cell));
      const col = colourOfClass[c];
      return col >= 0 ? col : 0;
    },
    kindOfColour,
  };
}

/** Lexicographic (z, y, x) with a small tolerance. */
function before(p, q) {
  for (const k of [2, 1, 0]) {
    if (Math.abs(p[k] - q[k]) > 1e-3) return p[k] < q[k];
  }
  return false;
}
