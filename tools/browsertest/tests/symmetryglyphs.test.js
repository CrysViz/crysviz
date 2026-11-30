// Screw-axis glyphs in 3D (render/SymmetryElementsModule.js): a screw has the
// same hand seen from either end of its axis, so its barbs must read the same
// way whichever end the camera looks down. A flat glyph laid once per end
// reads mirrored from the far side - a 3₁ looking like a 3₂ from below - so
// each end carries two one-sided copies back to back. Checked on the
// drawing's own primitives (symmetryElementsVectorParts, what the vector SVG
// export draws), projected with the live camera: from +c and from -c, at
// both ends of the axis, the barbs facing the camera sweep anticlockwise for
// a right-handed screw (quartz's 3₁, β-Sn's 4₁) and clockwise for a
// left-handed one (β-Sn's 4₃), and each end shows exactly one set; the
// subscript shows at the near end only.
'use strict';
const H = require('../harness');

const hexagonal = (a, c) => [`${a} 0 0`, `${-a / 2} ${(a * Math.sqrt(3)) / 2} 0`, `0 0 ${c}`];

// Right-handed α-quartz, P3₁21, from its asymmetric unit (Si on 3a, O on 6c).
const QUARTZ = (() => {
  const ops = [
    ([x, y, z]) => [x, y, z], ([x, y, z]) => [-y, x - y, z + 1 / 3], ([x, y, z]) => [-x + y, -x, z + 2 / 3],
    ([x, y, z]) => [y, x, -z], ([x, y, z]) => [x - y, -y, -z + 2 / 3], ([x, y, z]) => [-x, -x + y, -z + 1 / 3],
  ];
  const orbit = (p) => {
    const out = [];
    for (const op of ops) {
      const q = op(p).map((v) => ((v % 1) + 1) % 1);
      if (!out.some((r) => r.every((v, k) => Math.min(Math.abs(v - q[k]), 1 - Math.abs(v - q[k])) < 1e-4))) out.push(q);
    }
    return out;
  };
  const si = orbit([0.4697, 0, 1 / 3]);
  const o = orbit([0.4135, 0.2669, 0.1191 + 1 / 3]);
  return ['quartz P3_121', '1.0', ...hexagonal(4.913, 5.405), 'Si O', `${si.length} ${o.length}`, 'Direct',
    ...[...si, ...o].map((p) => p.map((v) => v.toFixed(6)).join(' ')), ''].join('\n');
})();

// β-Sn, I4₁/amd: 4₁ and 4₃ axes along c.
const BETA_SN = `beta-Sn
1.0
5.831 0 0
0 5.831 0
0 0 3.182
Sn
4
Direct
0 0 0
0 0.5 0.25
0.5 0.5 0.5
0.5 0 0.75
`;

async function show(page, text, name) {
  await page.evaluate(async ({ text, name }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, name);
  }, { text, name });
  await page.waitForTimeout(2000);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('symmetry'));
  await page.waitForTimeout(1500);
  await H.clickById(page, 'symElShowBtn');
  await page.waitForTimeout(400);
  const asked = await page.evaluate(() => {
    const modal = document.getElementById('confirmModal');
    return !!modal && !modal.hidden;
  });
  if (asked) await H.clickById(page, 'symCellConventional');
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.querySelector('#symElResult [data-view="all"]').click());
  await page.waitForTimeout(300);
  return page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const axes = [...new Set(model.elements.filter((e) => e.family === 'axes').map((e) => e.symbol))];
    render.setSymmetrySymbolsVisible(axes, true);
    return { group: model.info?.hm ?? null, axes };
  });
}

/**
 * Look down `dir` and read, for every drawn screw axis along it, the barbs
 * that face the camera at each end: how many, and which way they sweep on
 * screen (+1 anticlockwise). Also which ends show their subscript.
 */
function lookDown(page, dir) {
  return page.evaluate(async (dir) => {
    const v = await import('./ui/WindowAndSceneControls.js');
    v.setViewDirection(dir, { refit: true });
    const { app, groups } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const { Vector3 } = await import('./external/three/three.module.js');
    render.requestRender();
    app.camera.updateMatrixWorld();
    const root = groups.symmetryElementsGroup;
    root.updateWorldMatrix(true, false);
    const model = render.symmetryElementsModel();
    const lat = model.lattice;
    const cart = (f) => [0, 1, 2].map((k) => f[0] * lat[0][k] + f[1] * lat[1][k] + f[2] * lat[2][k]);
    // On screen, x right and y up, in units of equal length.
    const project = (p) => {
      const q = p.clone().project(app.camera);
      return app.camera.isOrthographicCamera ? [q.x * app.camera.right, q.y * app.camera.top] : [q.x * app.camera.aspect, q.y];
    };
    const area = (pts) => pts.reduce((s, [x, y], k) => {
      const [u, w] = pts[(k + 1) % pts.length];
      return s + x * w - u * y;
    }, 0) / 2;
    const angle = ([x, y], [cx, cy]) => Math.atan2(y - cy, x - cx);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const parts = render.symmetryElementsVectorParts();
    const out = [];
    for (const element of model.elements) {
      if (element.family !== 'axes' || !element.screw || element.direction[0] || element.direction[1]) continue;
      if (!render.isSymmetryElementDrawn(element)) continue;
      const [a, b] = element.segment.map((f) => cart(f));
      const mid = a.map((x, k) => (x + b[k]) / 2);
      const axis = b.map((x, k) => x - a[k]);
      const len = Math.hypot(...axis);
      const unit = axis.map((x) => x / len);
      const centreWorld = root.localToWorld(new Vector3(...mid));
      const centre = project(centreWorld);
      const ends = { lo: { barbs: [], digits: 0 }, hi: { barbs: [], digits: 0 } };
      for (const poly of parts.polygons) {
        if (poly.label !== element.text) continue;
        const local = poly.points.map((p) => root.worldToLocal(p.clone()));
        const along = local.reduce((s, p) => s + (p.x - mid[0]) * unit[0] + (p.y - mid[1]) * unit[1]
          + (p.z - mid[2]) * unit[2], 0) / local.length;
        const pts = poly.points.map(project);
        // Facing away: culled, as on screen and in the SVG (a two-sided one shows either way).
        if (poly.oneSided && !(area(pts) > 0)) continue;
        const end = ends[along < 0 ? 'lo' : 'hi'];
        const reach = Math.max(...pts.map(([x, y]) => Math.hypot(x - centre[0], y - centre[1])));
        const [cx, cy] = [0, 1].map((i) => pts.reduce((sum, p) => sum + p[i], 0) / pts.length);
        if (pts.length !== 3 || Math.hypot(cx - centre[0], cy - centre[1]) < 0.3 * reach) {
          // The outline sits on the axis; the subscript's strokes are quads.
          if (poly.oneSided && pts.length === 4) end.digits += 1;
          continue;
        }
        // A barb: two points on the ray through its corner, the third its tail.
        let best = null;
        for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
          const d = Math.abs(wrap(angle(pts[i], centre) - angle(pts[j], centre)));
          if (!best || d < best.d) best = { d, ray: angle(pts[i], centre), tip: pts[k] };
        }
        end.barbs.push(Math.sign(wrap(angle(best.tip, centre) - best.ray)));
      }
      // Which end is nearer the camera.
      const toCamera = app.camera.position.clone().sub(app.controls.target).normalize();
      const worldUnit = root.localToWorld(new Vector3(...unit)).sub(root.localToWorld(new Vector3(0, 0, 0))).normalize();
      out.push({ symbol: element.symbol, text: element.text, screw: element.screw, order: element.order,
        near: worldUnit.dot(toCamera) > 0 ? 'hi' : 'lo', ends });
    }
    return out;
  }, dir);
}

const sweepOf = (symbol) => ({ '3_1': 1, '3_2': -1, '4_1': 1, '4_3': -1, '6_1': 1, '6_5': -1 })[symbol];

function checkView(label, axes, symbols, barbCount) {
  const seen = axes.filter((a) => symbols.includes(a.symbol));
  H.check(`${label}: the screw axes along c are drawn (${symbols.join(', ')})`,
    symbols.every((s) => seen.some((a) => a.symbol === s)), JSON.stringify(axes.map((a) => a.symbol)));
  const bad = [];
  for (const a of seen) {
    for (const key of ['lo', 'hi']) {
      const { barbs } = a.ends[key];
      if (barbs.length !== barbCount[a.symbol] || !barbs.every((s) => s === sweepOf(a.symbol))) {
        bad.push({ text: a.text, end: key, barbs });
      }
    }
  }
  H.check(`${label}: at both ends one set of barbs faces the camera, sweeping in the screw's own sense`,
    seen.length > 0 && bad.length === 0, JSON.stringify(bad.slice(0, 4)));
  const digits = seen.filter((a) => a.ends[a.near].digits === 0 || a.ends[a.near === 'hi' ? 'lo' : 'hi'].digits !== 0);
  H.check(`${label}: the subscript reads at the near end only`, seen.length > 0 && digits.length === 0,
    JSON.stringify(digits.slice(0, 3).map((a) => ({ text: a.text, near: a.near, ends: a.ends }))));
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  if (!(await H.webglAvailable(page))) {
    H.check('WebGL2 available', false);
    await H.finish(browser);
    return;
  }

  const quartz = await show(page, QUARTZ, 'quartz_P3121');
  H.check('quartz is P3₁21 with its 3₁ axes', quartz.group === 'P3_121' && quartz.axes.includes('3_1'),
    JSON.stringify(quartz));
  checkView('quartz from +c', await lookDown(page, [0, 0, 1]), ['3_1'], { '3_1': 3 });
  checkView('quartz from -c', await lookDown(page, [0, 0, -1]), ['3_1'], { '3_1': 3 });

  const tin = await show(page, BETA_SN, 'beta_Sn');
  H.check('β-Sn is I4₁/amd with 4₁ and 4₃ axes', tin.group === 'I4_1/amd'
    && tin.axes.includes('4_1') && tin.axes.includes('4_3'), JSON.stringify(tin));
  checkView('β-Sn from +c', await lookDown(page, [0, 0, 1]), ['4_1', '4_3'], { '4_1': 4, '4_3': 4 });
  checkView('β-Sn from -c', await lookDown(page, [0, 0, -1]), ['4_1', '4_3'], { '4_1': 4, '4_3': 4 });

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
