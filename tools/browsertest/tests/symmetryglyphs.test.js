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
//
// The points and planes are the International Tables' too (Vol. A, chapter
// 1.4). A centre of symmetry is a small open circle that faces the camera,
// so it reads as a circle from every side: checked on the rendered pixels,
// open in the middle, ring round it, nothing outside, looking down c and
// obliquely (Pnma's -1). Each edge of a plane's outline is styled as the
// Tables draw the plane seen edge-on along that edge: Pnma's a-glide normal
// to c dashed along a and dotted along b, its n-glide dash-dot, its mirror
// solid; Si's d planes alone carry arrowheads. And in a hexagonal group the
// legend reads b as the orthohexagonal letter, ½(a+2b), not ½b.
'use strict';
const H = require('../harness');

const hexagonal = (a, c) => [`${a} 0 0`, `${-a / 2} ${(a * Math.sqrt(3)) / 2} 0`, `0 0 ${c}`];

/** The distinct images of `p` in the cell under `ops`. */
function orbit(ops, p) {
  const out = [];
  for (const op of ops) {
    const q = op(p).map((v) => ((v % 1) + 1) % 1);
    if (!out.some((r) => r.every((v, k) => Math.min(Math.abs(v - q[k]), 1 - Math.abs(v - q[k])) < 1e-4))) out.push(q);
  }
  return out;
}

const poscar = (name, lattice, species) => [name, '1.0', ...lattice, species.map((s) => s[0]).join(' '),
  species.map((s) => s[1].length).join(' '), 'Direct',
  ...species.flatMap((s) => s[1].map((p) => p.map((v) => v.toFixed(6)).join(' '))), ''].join('\n');

// Pnma (a-glide normal to c, n-glide normal to a, mirror normal to b), two
// atoms on 4c (x, ¼, z): no atom on its centres of symmetry.
const PNMA = (() => {
  const half = [
    ([x, y, z]) => [x, y, z], ([x, y, z]) => [-x + 0.5, -y, z + 0.5], ([x, y, z]) => [-x, y + 0.5, -z],
    ([x, y, z]) => [x + 0.5, -y + 0.5, -z + 0.5],
  ];
  const ops = [...half, ...half.map((op) => (p) => op(p).map((v) => -v))];
  return poscar('Pnma test', ['5.5 0 0', '0 3.6 0', '0 0 6.9'],
    [['Mn', orbit(ops, [0.13, 0.25, 0.36])], ['P', orbit(ops, [0.31, 0.25, 0.71])]]);
})();

// Diamond Si, Fd-3m: d-glide planes.
const SI = poscar('Si diamond', ['5.431 0 0', '0 5.431 0', '0 0 5.431'], [['Si',
  [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]].flatMap((t) => [t, t.map((v) => v + 0.25)])]]);

// Mg, P6_3/mmc: its b glides read in the orthohexagonal cell.
const MG = poscar('Mg', hexagonal(3.209, 5.211), [['Mg', [[1 / 3, 2 / 3, 0.25], [2 / 3, 1 / 3, 0.75]]]]);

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

/**
 * The open circle of the centre of symmetry nearest the cell's middle, as
 * rendered looking down `dir` (only the inversion family drawn, the atoms
 * hidden, the camera centred on it and zoomed until its radius is ~24 px):
 * the colour across the middle, round the circle's midline and outside it.
 */
async function ringPixels(page, dir) {
  const spot = await page.evaluate(async (dir) => {
    const render = await import('./render/index.js');
    const { app, groups } = await import('./state/store.js');
    const v = await import('./ui/WindowAndSceneControls.js');
    const { Vector3 } = await import('./external/three/three.module.js');
    render.setSymmetryElementFamilies({ planes: false, axes: false, inversion: true });
    v.setViewDirection(dir, { refit: true });
    const model = render.symmetryElementsModel();
    const centres = model.elements.filter((e) => e.symbol === '-1' && render.isSymmetryElementDrawn(e));
    const off = (e) => Math.hypot(...e.point.map((x) => x - 0.5));
    const target = centres.reduce((best, e) => (off(e) < off(best) ? e : best));
    const ring = render.symmetryElementsVectorParts().rings.find((r) => r.label === target.text);
    // Centre the view on it, then zoom.
    const shift = ring.centre.clone().sub(app.controls.target);
    app.camera.position.add(shift);
    app.controls.target.add(shift);
    app.camera.updateMatrixWorld();
    const rect = app.renderer.domElement.getBoundingClientRect();
    const right = new Vector3(1, 0, 0).applyQuaternion(app.camera.quaternion);
    const toPx = (p) => {
      const q = p.clone().project(app.camera);
      return [rect.left + ((q.x + 1) / 2) * rect.width, rect.top + ((1 - q.y) / 2) * rect.height];
    };
    const radiusPx = (r) => Math.hypot(...[0, 1].map((i) => toPx(ring.centre.clone().addScaledVector(right, r))[i]
      - toPx(ring.centre)[i]));
    app.camera.zoom *= 24 / radiusPx(ring.radius);
    app.camera.updateProjectionMatrix();
    app.camera.updateMatrixWorld();
    for (const mesh of [groups.atomsMesh, groups.bondsMesh]) if (mesh) mesh.visible = false;
    render.requestRender();
    const [x, y] = toPx(ring.centre);
    return { x, y, outer: radiusPx(ring.radius), inner: radiusPx(ring.inner), tint: render.symmetryTintColor('inversion') };
  }, dir);
  await page.waitForTimeout(600);
  const half = Math.ceil(spot.outer * 2);
  const clip = { x: Math.round(spot.x) - half, y: Math.round(spot.y) - half, width: 2 * half, height: 2 * half };
  const png = await page.screenshot({ clip });
  const seen = await page.evaluate(async ({ b64, spot, clip }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const at = (x, y) => [...ctx.getImageData(Math.round(x - clip.x), Math.round(y - clip.y), 1, 1).data.slice(0, 3)];
    const round = (r) => Array.from({ length: 16 }, (_, k) => at(spot.x + r * Math.cos((k * Math.PI) / 8),
      spot.y + r * Math.sin((k * Math.PI) / 8)));
    return {
      middle: at(spot.x, spot.y),
      midline: round((spot.outer + spot.inner) / 2),
      outside: round(spot.outer * 1.6),
    };
  }, { b64: png.toString('base64'), spot, clip });
  await page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    for (const mesh of [groups.atomsMesh, groups.bondsMesh]) if (mesh) mesh.visible = true;
    (await import('./render/index.js')).requestRender();
  });
  return { ...spot, ...seen };
}

/** Whether the pixels round a centre read as an open circle in its colour. */
function readsAsOpenCircle(seen) {
  const hex = String(seen.tint).trim().replace('#', '');
  const tint = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const near = (p, q, tol = 60) => p.every((v, i) => Math.abs(v - q[i]) <= tol);
  const ring = seen.midline.filter((p) => near(p, tint)).length;
  const outside = seen.outside.filter((p) => near(p, tint)).length;
  return { ok: ring >= 13 && !near(seen.middle, tint) && outside <= 3, ring, outside, middle: seen.middle, tint };
}

/**
 * Each drawn plane's outline as the vector export has it: the lengths of
 * its strokes by the Cartesian axis they run along, and its arrowheads
 * (three-cornered polygons on the outline; letters are four-cornered).
 */
function planeOutlines(page) {
  return page.evaluate(async () => {
    const render = await import('./render/index.js');
    const { groups } = await import('./state/store.js');
    render.setSymmetryElementFamilies({ planes: true, axes: false, inversion: false });
    const model = render.symmetryElementsModel();
    const parts = render.symmetryElementsVectorParts();
    const root = groups.symmetryElementsGroup;
    /** @type {Record<string, any[]>} */
    const out = {};
    for (const element of model.elements) {
      if (element.family !== 'planes' || !render.isSymmetryElementDrawn(element)) continue;
      /** @type {Record<string, number[]>} */
      const byAxis = {};
      for (const seg of parts.segments.filter((s) => s.label === element.text)) {
        const d = root.worldToLocal(seg.to.clone()).sub(root.worldToLocal(seg.from.clone()));
        const comps = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)];
        const axis = 'xyz'[comps.indexOf(Math.max(...comps))];
        (byAxis[axis] ??= []).push(d.length());
      }
      const arrows = parts.polygons.filter((p) => p.label === element.text && !p.oneSided && p.points.length === 3).length;
      (out[element.symbol] ??= []).push({ text: element.text, byAxis, arrows });
    }
    return out;
  });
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

  // --- centres of symmetry: the Tables' small open circle, from every side --
  const pnma = await show(page, PNMA, 'Pnma_test');
  H.check('the Pnma test structure is Pnma', pnma.group === 'Pnma', JSON.stringify(pnma));
  const centres = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const { groups } = await import('./state/store.js');
    render.setSymmetryElementFamilies({ planes: false, axes: false, inversion: true });
    const model = render.symmetryElementsModel();
    const parts = render.symmetryElementsVectorParts();
    const mesh = groups.symmetryElementsGroup.children.find((m) => m.userData.symPart === 'ring');
    return {
      drawn: model.elements.filter((e) => e.symbol === '-1' && render.isSymmetryElementDrawn(e)).length,
      rings: parts.rings.length,
      balls: parts.balls.length,
      thin: parts.rings.every((r) => r.inner > 0.5 * r.radius && r.inner < 0.75 * r.radius),
      attributes: mesh ? ['symCentre', 'symOffset'].every((name) => !!mesh.geometry.getAttribute(name)) : false,
    };
  });
  H.check('every centre of symmetry is an open circle (one camera-facing ring mesh), no ball',
    centres.drawn > 0 && centres.rings === centres.drawn && centres.balls === 0 && centres.thin && centres.attributes,
    JSON.stringify(centres));
  for (const [label, dir] of [['down c', [0, 0, 1]], ['obliquely', [1, 0.7, 0.4]]]) {
    const seen = readsAsOpenCircle(await ringPixels(page, dir));
    H.check(`a centre of symmetry seen ${label} reads as an open circle: its colour round it, open inside`,
      seen.ok, JSON.stringify(seen));
  }

  // --- plane outlines, edge by edge (Table 1.4.1) ------------------------------
  const outlines = await planeOutlines(page);
  const median = (xs) => [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)] ?? 0;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  // Per plane and direction: strokes, the longest and the shortest.
  const summary = (planes) => JSON.stringify(planes.slice(0, 2).map((p) => ({
    text: p.text, arrows: p.arrows,
    ...Object.fromEntries(Object.entries(p.byAxis).map(([axis, ls]) => [axis, [ls.length, r3(Math.max(...ls)), r3(Math.min(...ls))]])),
  })));
  const aPlanes = outlines.a ?? [];
  // The a-glide plane normal to c: seen down b its line runs along a with
  // the glide - dashed; seen down a the glide is along the view - dotted.
  H.check('Pnma\'s a-glide: dashed along a, dotted along b',
    aPlanes.length > 0 && aPlanes.every((p) => (p.byAxis.x?.length ?? 0) > 1 && (p.byAxis.y?.length ?? 0) > 1
      && median(p.byAxis.y) < 0.4 * median(p.byAxis.x)), summary(aPlanes));
  // The n-glide normal to a: dash-dot both ways, dashes and dots on each edge.
  const nPlanes = outlines.n ?? [];
  const dashDot = (lengths) => {
    const top = Math.max(...lengths);
    return lengths.some((l) => l > 0.8 * top) && lengths.some((l) => l < 0.4 * top);
  };
  H.check('Pnma\'s n-glide: dash-dot along b and along c',
    nPlanes.length > 0 && nPlanes.every((p) => dashDot(p.byAxis.y ?? [0]) && dashDot(p.byAxis.z ?? [0])),
    summary(nPlanes));
  const mPlanes = outlines.m ?? [];
  H.check('Pnma\'s mirror: a solid outline, one stroke per edge',
    mPlanes.length > 0 && mPlanes.every((p) => Object.values(p.byAxis).flat().length === 4),
    summary(mPlanes));
  H.check('no arrowheads on a, n or m', [...aPlanes, ...nPlanes, ...mPlanes].every((p) => p.arrows === 0),
    JSON.stringify([...aPlanes, ...nPlanes, ...mPlanes].map((p) => p.arrows)));

  const si = await show(page, SI, 'Si_diamond');
  H.check('Si is Fd-3m', si.group === 'Fd-3m', JSON.stringify(si));
  const siOutlines = await planeOutlines(page);
  const dPlanes = siOutlines.d ?? [];
  const others = Object.entries(siOutlines).filter(([symbol]) => symbol !== 'd').flatMap(([, planes]) => planes);
  H.check('Si\'s d planes carry arrowheads along their dash-dot outline (crossed pairs), no other plane does',
    dPlanes.length > 0 && dPlanes.every((p) => p.arrows > 0 && p.arrows % 2 === 0) && others.every((p) => p.arrows === 0),
    JSON.stringify({ d: dPlanes.slice(0, 3).map((p) => p.arrows), others: others.slice(0, 5).map((p) => p.arrows) }));

  // --- hexagonal letters: b read in the orthohexagonal cell ---------------------
  const mg = await show(page, MG, 'Mg_P63mmc');
  H.check('Mg is P6₃/mmc', mg.group === 'P6_3/mmc', JSON.stringify(mg));
  const legend = await page.evaluate(async () => {
    const widget = await import('./ui/SymmetryLegendWidget.js');
    const render = await import('./render/index.js');
    render.setSymmetryElementFamilies({ planes: true, axes: true, inversion: true });
    widget.setSymmetryLegendEnabled(true);
    const row = document.querySelector('.symel-legend-row[data-symbol="b"]');
    const out = { text: row?.textContent ?? null, title: row?.getAttribute('title') ?? null };
    widget.setSymmetryLegendEnabled(false);
    return out;
  });
  H.check('the legend reads a hexagonal b as half the step across an a axis, ½(a+2b), not ½b',
    /½\(a\+2b\)/.test(legend.text ?? '') && /normal to an a axis/.test(legend.title ?? '')
      && !/½b/.test(`${legend.text}${legend.title}`), JSON.stringify(legend));

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
