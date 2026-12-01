// See-through polyhedra that share a face (the H32 cages of LaH10 share every
// hexagon) drew both copies of the face at one depth, and depth peeling kept
// one copy or the other pixel by pixel: a fine grid of stripes and blocks that
// changed with every camera move. See-through faces now get a small depth bias
// by facing (PolyhedraMesh SEE_THROUGH_DEPTH_BIAS_UNIFORM): towards the camera
// a little further, away a little nearer, so the two copies are two layers in
// a fixed order. Only depth changes, never the position on screen.
//   1. every face normal points out of its polyhedron (the bias reads it)
//   2. three see-through cages sharing faces: far less of that grid with the
//      bias than with it at 0, same frame otherwise
//   3. close up at a cage corner: the pixels a see-through cage covers are the
//      same with and without the bias (no crack or gap along its edges, as an
//      inset along the normal had opened)
//   4. opaque cages: pixel-identical with and without the bias
//   5. wide edges (width 4): not cut into wedges by the faces meeting there —
//      the edge bands are lifted towards the camera in depth
//      (PolyhedraMesh EDGE_LIFT_UNIFORM), so more of every edge shows
'use strict';
const fs = require('fs');
const { PNG } = require(`${__dirname}/../env/node_modules/pngjs`);
const H = require('../harness');

const A = 5.09, X = 0.12053, N = 2; // LaH10 Fm-3m: a near 172 GPa, H on 8c and 32f (x)

/** LaH10 2×2×2 conventional cells as a .crysviz session (perspective camera
 *  given), and the conventional coordinates of every atom. */
function lah10Session(camera) {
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

/** A perspective camera `dist` Å from `target` (Cartesian), looking back along `dir`. */
function cameraAt(target, dir, dist) {
  const len = Math.hypot(...dir);
  return {
    position: target.map((v, k) => v + (dir[k] / len) * dist), target, up: [0, 0, 1],
    pan: [0, 0], zoom: 1, orthographic: false,
  };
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

/** Pixels covered in one image and not the other: covered = differs from the
 *  background (the top-left pixel) by more than a little. */
function coverageDifference(fileA, fileB) {
  const a = PNG.sync.read(fs.readFileSync(fileA)), b = PNG.sync.read(fs.readFileSync(fileB));
  if (a.width !== b.width || a.height !== b.height) return { diff: Infinity, covered: 0 };
  const covered = (png, i) => Math.abs(png.data[i] - png.data[0]) + Math.abs(png.data[i + 1] - png.data[1])
    + Math.abs(png.data[i + 2] - png.data[2]) > 6;
  let diff = 0, n = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const ca = covered(a, i), cb = covered(b, i);
    if (ca) n++;
    if (ca !== cb) diff++;
  }
  return { diff, covered: n };
}

/** Open a session and wait for its 32 cages. */
async function load(page, session, name) {
  return page.evaluate(async ({ session, name }) => {
    const sm = await import('./ui/ShareModule.js');
    const { fileBrowser } = await import('./state/store.js');
    await sm.loadCrysvizFile(session, name);
    const t0 = performance.now();
    while (!(fileBrowser.selectedStructure?.polyhedra?.polyhedra?.length) && performance.now() - t0 < 60000) {
      await new Promise((r) => setTimeout(r, 200));
    }
    await new Promise((r) => setTimeout(r, 3000));
    const ps = fileBrowser.selectedStructure?.polyhedra?.polyhedra ?? [];
    return { n: ps.length, cn: ps.map((p) => p.vertices?.length ?? 0) };
  }, { session, name });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  const C = [1, 1, 1]; // conventional coordinates of the cage the views centre on
  const { session, fconv } = lah10Session(cameraAt(C.map((v) => v * A), [0.62, -1.0, 0.52], 16.5));

  const loaded = await load(page, session, 'LaH10.crysviz');
  H.check('LaH10: 32 cages of 32 H', loaded.n === 32 && loaded.cn.every((c) => c === 32), JSON.stringify({ n: loaded.n }));

  // 1. Outward normals: the bias reads which way a face looks from its normal.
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

  /** Style the cages (mode), set the bias, draw, and grab the canvas. */
  const shoot = async (name, mode, bias) => {
    await page.evaluate(async ({ fconv, C, mode, bias }) => {
      const pm = await import('./render/PolyhedraModule.js');
      const mesh = await import('./render/PolyhedraMesh.js');
      const { requestRender } = await import('./render/index.js');
      const { fileBrowser } = await import('./state/store.js');
      const st = fileBrowser.selectedStructure;
      const sumC = C[0] + C[1] + C[2];
      const colors = ['#4A78A8', '#E0A040', '#9A6FC0'];
      let k = 0;
      for (const p of st.polyhedra.polyhedra) {
        const f = fconv[p.centerIndex];
        const d2 = f.reduce((t, x, j) => t + (x - C[j]) ** 2, 0);
        let style = { alpha: 0, edgeAlpha: 0 };
        if (mode === 'opaque') style = { alpha: 1, edgeAlpha: 1 };
        else if (mode === 'single' && d2 < 1e-9) style = { alpha: 0.5, edgeAlpha: 1, color: '#4A78A8' };
        else if (mode === 'shared' && Math.abs(d2 - 0.5) < 1e-9 && f[0] + f[1] + f[2] - sumC > 0.5) {
          style = { alpha: 0.3, edgeAlpha: 1, color: colors[k++ % 3] }; // three cages, each sharing a face with the other two
        }
        pm.setPolyhedronStyles(st, [p.key], style);
      }
      mesh.setPolySeeThroughDepthBias(bias);
      requestRender();
      await new Promise((r) => setTimeout(r, 1500));
      requestRender();
      await new Promise((r) => setTimeout(r, 1500));
    }, { fconv, C, mode, bias });
    return H.shotCanvas(page, name);
  };

  const defaultBias = await page.evaluate(async () => (await import('./render/PolyhedraMesh.js')).polySeeThroughDepthBias());
  H.check('see-through faces get a depth bias by default', defaultBias > 1e-6 && defaultBias < 1e-4, `${defaultBias}`);

  // 2. Three see-through cages sharing faces.
  const withBias = gridPixels(await shoot('polysharedfaces_bias', 'shared', defaultBias));
  const without = gridPixels(await shoot('polysharedfaces_nobias', 'shared', 0));
  H.check('shared see-through faces: far less grid with the bias',
    withBias <= Math.max(0.5 * without, 150), `grid pixels ${withBias} with, ${without} without`);

  // 4. Opaque cages are untouched by the bias.
  const opaqueA = await shoot('polysharedfaces_opaque_bias', 'opaque', defaultBias);
  const opaqueB = await shoot('polysharedfaces_opaque_nobias', 'opaque', 0);
  const diff = differingPixels(opaqueA, opaqueB);
  H.check('opaque polyhedra: identical with and without the bias', diff === 0, `${diff} pixels differ`);

  // 5. Wide edges (width 4): the faces meeting at an edge no longer cut its
  //    band into wedges, so more of every edge shows with the lift.
  const edgeShot = async (name, lift) => {
    await page.evaluate(async ({ lift }) => {
      const pm = await import('./render/PolyhedraModule.js');
      const mesh = await import('./render/PolyhedraMesh.js');
      const { requestRender } = await import('./render/index.js');
      pm.setPolyEdgeWidth(4);
      mesh.setPolyEdgeLift(lift);
      requestRender();
      await new Promise((r) => setTimeout(r, 1500));
      requestRender();
      await new Promise((r) => setTimeout(r, 1500));
    }, { lift });
    return H.shotCanvas(page, name);
  };
  const defaultLift = await page.evaluate(async () => (await import('./render/PolyhedraMesh.js')).polyEdgeLift());
  const liftedDark = H.darkFraction(await edgeShot('polysharedfaces_edges_lift', defaultLift), 40);
  const flatDark = H.darkFraction(await edgeShot('polysharedfaces_edges_nolift', 0), 40);
  H.check('wide edges: not cut by the faces meeting there (more edge shows with the lift)',
    defaultLift > 0 && liftedDark >= 1.05 * flatDark, `dark fraction ${liftedDark.toFixed(4)} lifted, ${flatDark.toFixed(4)} flat`);
  await page.evaluate(async (lift) => {
    (await import('./render/PolyhedraModule.js')).setPolyEdgeWidth(1);
    (await import('./render/PolyhedraMesh.js')).setPolyEdgeLift(lift);
  }, defaultLift);

  // 3. Close up at an 8c corner of the cage at C, from outside it.
  const corner = C.map((v) => (v + 0.25) * A);
  const out = [1, 1, 1].map((v) => v / Math.sqrt(3)), side = [1, -1, 0].map((v) => v / Math.sqrt(2));
  const closeup = lah10Session(cameraAt(corner, out.map((v, k) => 0.8 * v + 0.6 * side[k]), 2.5)).session;
  await load(page, closeup, 'LaH10-closeup.crysviz');
  const single = coverageDifference(await shoot('polysharedfaces_corner_bias', 'single', defaultBias),
    await shoot('polysharedfaces_corner_nobias', 'single', 0));
  H.check('close up: a see-through cage covers the same pixels with and without the bias',
    single.covered > 1000 && single.diff === 0, JSON.stringify(single));

  await page.evaluate(async (v) => (await import('./render/PolyhedraMesh.js')).setPolySeeThroughDepthBias(v), defaultBias);
  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
