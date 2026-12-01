// See-through polyhedra that share a face (the H32 cages of LaH10 share every
// hexagon) drew both copies of the face at one depth, and depth peeling kept
// one copy or the other pixel by pixel: a fine grid of stripes and blocks that
// changed with every camera move. See-through faces are now drawn a little
// inside their own polyhedron (PolyhedraMesh SEE_THROUGH_INSET_UNIFORM), so the
// two copies are two layers in a fixed order.
//   1. every face normal points out of its polyhedron (the inset moves inward)
//   2. three see-through cages sharing faces: far less of that grid with the
//      inset than with it at 0, same frame otherwise
//   3. opaque cages: pixel-identical with and without the inset
'use strict';
const fs = require('fs');
const { PNG } = require(`${__dirname}/../env/node_modules/pngjs`);
const H = require('../harness');

const A = 5.09, X = 0.12053, N = 2; // LaH10 Fm-3m: a near 172 GPa, H on 8c and 32f (x)

/** LaH10 2×2×2 conventional cells as a .crysviz session, perspective camera
 *  on the cage at conventional (1,1,1). Also the conventional coordinates. */
function lah10Session() {
  const fcc = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  const conv = fcc.map((t) => ['La', t]);
  for (const x of [0.25, 0.75]) for (const y of [0.25, 0.75]) for (const z of [0.25, 0.75]) conv.push(['H', [x, y, z]]);
  const f32 = new Set();
  for (const t of fcc) for (const dx of [X, -X]) for (const dy of [X, -X]) for (const dz of [X, -X]) {
    f32.add([0.5 + t[0] + dx, 0.5 + t[1] + dy, 0.5 + t[2] + dz].map((v) => (((v % 1) + 1) % 1).toFixed(6)).join(','));
  }
  for (const k of [...f32].sort()) conv.push(['H', k.split(',').map(Number)]);
  if (conv.length !== 44) throw new Error(`LaH10 cell has ${conv.length} atoms, expected 44`);
  const elements = [], positions = [], fconv = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    for (const [el, p] of conv) {
      const f = [p[0] + i, p[1] + j, p[2] + k];
      elements.push(el); fconv.push(f); positions.push(f.map((v) => v / N));
    }
  }
  const dir = [0.62, -1.0, 0.52]; const len = Math.hypot(...dir);
  const target = [A, A, A];
  const camera = {
    position: target.map((v, k) => v + (dir[k] / len) * 16.5), target, up: [0, 0, 1],
    pan: [0, 0], zoom: 1, orthographic: false,
  };
  const session = {
    format: 'crysviz', version: '2.17',
    frames: [{ elements, lattice: [[A * N, 0, 0], [0, A * N, 0], [0, 0, A * N]], positions }],
    selectedFrameIndex: 0,
    colors: { atomColors: {}, elementColors: {}, useDefaultColors: true, atomOpacities: {}, atomRadiusScales: {} },
    display: {
      showAtoms: false, showBonds: false, showLattice: false, showPeriodic: false,
      showPolyhedra: true, completePolyhedra: true, showAxes: false,
    },
    style: { renderPipeline: 'depthpeel' },
    camera,
  };
  return { session: JSON.stringify(session), fconv };
}

/** Thin-line pixels: grey value 6–60 away from its 3×3 median (the grid the
 *  shared faces drew; edges and flat faces barely count). */
function gridPixels(file) {
  const png = PNG.sync.read(fs.readFileSync(file));
  const { width: w, height: h, data } = png;
  const g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = Math.round(0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2]);
  const win = new Uint8Array(9);
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) win[k++] = g[(y + dy) * w + x + dx];
      win.sort();
      const d = Math.abs(g[y * w + x] - win[4]);
      if (d > 6 && d < 60) n++;
    }
  }
  return n;
}

function differingPixels(fileA, fileB) {
  const a = PNG.sync.read(fs.readFileSync(fileA)), b = PNG.sync.read(fs.readFileSync(fileB));
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++;
  }
  return n;
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  const { session, fconv } = lah10Session();

  const loaded = await page.evaluate(async ({ session }) => {
    const sm = await import('./ui/ShareModule.js');
    const { fileBrowser } = await import('./state/store.js');
    await sm.loadCrysvizFile(session, 'LaH10.crysviz');
    const t0 = performance.now();
    while (!(fileBrowser.selectedStructure?.polyhedra?.polyhedra?.length) && performance.now() - t0 < 60000) {
      await new Promise((r) => setTimeout(r, 200));
    }
    await new Promise((r) => setTimeout(r, 3000));
    const ps = fileBrowser.selectedStructure?.polyhedra?.polyhedra ?? [];
    return { n: ps.length, cn: ps.map((p) => p.vertices?.length ?? 0) };
  }, { session });
  H.check('LaH10: 32 cages of 32 H', loaded.n === 32 && loaded.cn.every((c) => c === 32), JSON.stringify({ n: loaded.n }));

  // 1. Outward normals: the shader moves see-through faces by -normal.
  const normals = await page.evaluate(async () => {
    const pm = await import('./render/PolyhedraModule.js');
    const t = pm.polyhedraTable();
    let faces = 0, inward = 0;
    for (let i = 0; i < t.n; i++) {
      const cx = t.center[3 * i], cy = t.center[3 * i + 1], cz = t.center[3 * i + 2];
      for (let f = 0; f < t.faceCount[i]; f++) {
        const o = (t.faceStart[i] + f) * 9;
        const d = t.normals[o] * (t.positions[o] - cx) + t.normals[o + 1] * (t.positions[o + 1] - cy)
          + t.normals[o + 2] * (t.positions[o + 2] - cz);
        faces++;
        if (!(d > 0)) inward++;
      }
    }
    return { faces, inward };
  });
  H.check('every face normal points out of its polyhedron', normals.faces > 0 && normals.inward === 0, JSON.stringify(normals));

  /** Style the cages, set the inset, draw, and grab the canvas. */
  const shoot = async (name, mode, inset) => {
    await page.evaluate(async ({ fconv, mode, inset }) => {
      const pm = await import('./render/PolyhedraModule.js');
      const mesh = await import('./render/PolyhedraMesh.js');
      const { requestRender } = await import('./render/index.js');
      const { fileBrowser } = await import('./state/store.js');
      const st = fileBrowser.selectedStructure;
      const C = [1, 1, 1]; const sumC = 3;
      const colors = ['#4A78A8', '#E0A040', '#9A6FC0'];
      let k = 0;
      for (const p of st.polyhedra.polyhedra) {
        const f = fconv[p.centerIndex];
        const d2 = f.reduce((t, x, j) => t + (x - C[j]) ** 2, 0);
        let style;
        if (mode === 'opaque') style = { alpha: 1, edgeAlpha: 1 };
        else if (Math.abs(d2 - 0.5) < 1e-9 && f[0] + f[1] + f[2] - sumC > 0.5) {
          style = { alpha: 0.3, edgeAlpha: 1, color: colors[k++ % 3] }; // three cages, each sharing a face with the other two
        } else style = { alpha: 0, edgeAlpha: 0 };
        pm.setPolyhedronStyles(st, [p.key], style);
      }
      mesh.setPolySeeThroughInset(inset);
      requestRender();
      await new Promise((r) => setTimeout(r, 1500));
      requestRender();
      await new Promise((r) => setTimeout(r, 1500));
    }, { fconv, mode, inset });
    return H.shotCanvas(page, name);
  };

  const defaultInset = await page.evaluate(async () => (await import('./render/PolyhedraMesh.js')).polySeeThroughInset());
  H.check('see-through faces are inset by default', defaultInset > 0 && defaultInset < 0.02, `${defaultInset} Å`);

  // 2. Three see-through cages sharing faces.
  const withInset = gridPixels(await shoot('polysharedfaces_inset', 'seeThrough', defaultInset));
  const without = gridPixels(await shoot('polysharedfaces_noinset', 'seeThrough', 0));
  H.check('shared see-through faces: far less grid with the inset',
    withInset <= Math.max(0.5 * without, 150), `grid pixels ${withInset} with, ${without} without`);

  // 3. Opaque cages are untouched by the inset.
  const opaqueA = await shoot('polysharedfaces_opaque_inset', 'opaque', defaultInset);
  const opaqueB = await shoot('polysharedfaces_opaque_noinset', 'opaque', 0);
  const diff = differingPixels(opaqueA, opaqueB);
  H.check('opaque polyhedra: identical with and without the inset', diff === 0, `${diff} pixels differ`);

  await page.evaluate(async (v) => (await import('./render/PolyhedraMesh.js')).setPolySeeThroughInset(v), defaultInset);
  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
