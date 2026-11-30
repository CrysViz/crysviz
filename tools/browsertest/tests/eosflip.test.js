// EOS Plots ▸ "V vs P" (ui/EOSPlotsPanel.js, eos/eosPlots.js flipPV): the
// P vs V card drawn as volume against pressure.
//   - the switch sits in the P vs V card, off by default; on, the heading
//     reads "V vs P" and the chart is the P-V chart transposed: data, fits,
//     error bars and hovers with x and y swapped, pressure across and volume
//     up, the P difference a column to the right sharing the volume axis,
//     the reference V difference a row below sharing the pressure axis, its
//     ±1/2/5 % guides horizontal, the parameter box bottom left
//   - a volume band of the checks becomes a horizontal band, the flagged
//     points and the two branches are transposed too (drawn on a scratch div)
//   - off again gives back the very same P-V chart; the choice is remembered
//     across a reload, the expanded view and the PNG export follow it
//   - at a large plot font size the parameter box and the legend stay apart
// Needs SciPy in Pyodide from jsdelivr; offline, point CRYSVIZ_PYODIDE_DIR at
// an unpacked Pyodide 0.25.0 (harness.js).
'use strict';
const H = require('../harness');

const V0 = 40;
const K0 = 100;
const K0P = 4.5;
const E0 = -10;
const A3_GPA_TO_EV = 0.006241509;
const bm3E = (V) => {
  const eta = (V0 / V) ** (2 / 3);
  return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * ((eta - 1) ** 3 * K0P + (eta - 1) ** 2 * (6 - 4 * eta));
};
const bm3P = (V) => {
  const r = V0 / V;
  return 1.5 * K0 * (r ** (7 / 3) - r ** (5 / 3)) * (1 + 0.75 * (K0P - 4) * (r ** (2 / 3) - 1));
};
const VOLUMES = [33, 34.5, 36, 37.5, 39, 40.5, 42, 43.5, 45, 46.5];
// A little scatter so the E-V and P-V fits differ (a P difference to show).
const DATA = ['# V E P', ...VOLUMES.map((V, i) => `${V} ${(bm3E(V) + (i % 3 - 1) * 2e-4).toFixed(10)} ${(bm3P(V) + (i % 2 ? 0.05 : -0.05)).toFixed(10)}`)].join('\n');
const REF = ['# P V err', ...[35, 38, 41, 44].map((V) => `${(bm3P(V) + 0.2).toFixed(8)} ${V} 0.3`)].join('\n');

const sameArray = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);

(async () => {
  let { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);

  const drop = (id, name, text) => page.evaluate(({ id, name, text }) => {
    const input = document.getElementById(id);
    const dt = new DataTransfer();
    dt.items.add(new File([text], name));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { id, name, text });

  // The P-V chart as drawn: traces (x, y, axes, error bars, hover) and layout.
  const chart = () => page.evaluate(() => {
    const el = document.getElementById('pv-plot');
    const pick = (t) => ({
      name: t.name, x: [...(t.x ?? [])], y: [...(t.y ?? [])], xaxis: t.xaxis ?? 'x', yaxis: t.yaxis ?? 'y',
      ex: t.error_x?.array ? [...t.error_x.array] : null, ey: t.error_y?.array ? [...t.error_y.array] : null,
      hover: t.hovertemplate ?? null, customdata: t.customdata ? [...t.customdata] : null,
    });
    const L = el?.layout ?? {};
    const axis = (k) => (L[k] ? {
      title: L[k].title?.text ?? null, domain: L[k].domain ? [...L[k].domain] : null, anchor: L[k].anchor ?? null,
      matches: L[k].matches ?? null, range: L[k].range ? [...L[k].range] : null, ticks: L[k].showticklabels !== false,
    } : null);
    return {
      heading: document.querySelector('#pv-plot-wrapper h4')?.textContent ?? '',
      toggle: document.getElementById('eosFlipPVToggle')?.checked ?? null,
      inCard: !!document.querySelector('#pv-plot-wrapper #eosFlipPVToggle'),
      traces: (el?.data ?? []).map(pick),
      axes: Object.fromEntries(['xaxis', 'yaxis', 'xaxis2', 'yaxis2', 'xaxis3', 'yaxis3'].map((k) => [k, axis(k)])),
      shapes: (L.shapes ?? []).map((s) => ({ xref: s.xref, yref: s.yref, x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, type: s.type })),
      legend: L.legend ? { x: L.legend.x, y: L.legend.y, xanchor: L.legend.xanchor } : null,
      anno: L.annotations?.[0] ? { x: L.annotations[0].x, y: L.annotations[0].y, text: L.annotations[0].text } : null,
      marginR: L.margin?.r ?? null,
    };
  });
  const status = () => page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? '');
  const waitChart = async (pred, timeout = 90000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await chart();
      if (pred(last)) return last;
      if (Date.now() > deadline) return last;
      await page.waitForTimeout(300);
    }
  };
  const flip = (on) => page.evaluate((on) => {
    const input = document.getElementById('eosFlipPVToggle');
    if (input.checked !== on) input.click();
  }, on);
  const trace = (c, name) => c.traces.find((t) => t.name === name);

  await drop('eosFileInput', 'bm3.dat', DATA);
  const pv = await waitChart((c) => !!trace(c, 'P Diff') && !!trace(c, 'Data'));
  const st = await status();
  if (/unavailable offline/.test(st)) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, st);
    await H.finish(browser);
    return;
  }
  H.check('the V vs P switch is in the P vs V card, off by default',
    pv.inCard && pv.toggle === false && pv.heading === 'P vs V', JSON.stringify(pv.heading));
  H.check('P vs V as before: volume across (on the P-diff row), pressure up',
    pv.axes.xaxis.title === null && pv.axes.xaxis2.title === 'Volume (Å³)' && pv.axes.yaxis.title === 'Pressure (GPa)'
      && sameArray(trace(pv, 'Data').x, VOLUMES), JSON.stringify(pv.axes));

  await flip(true);
  const vp = await waitChart((c) => c.heading === 'V vs P' && trace(c, 'Data') && sameArray(trace(c, 'Data').y, VOLUMES));
  H.check('on: the heading reads "V vs P", pressure across, volume up',
    vp.toggle === true && vp.axes.xaxis.title === 'Pressure (GPa)' && vp.axes.yaxis.title === 'Volume (Å³)', JSON.stringify(vp.axes));
  const transposed = pv.traces.length === vp.traces.length && pv.traces.every((t, i) => {
    const u = vp.traces[i];
    return u.name === t.name && sameArray(u.x, t.y) && sameArray(u.y, t.x) && u.xaxis === t.xaxis && u.yaxis === t.yaxis
      && JSON.stringify(u.customdata) === JSON.stringify(t.customdata);
  });
  H.check('every trace is the P-V trace with x and y swapped (data, both fits, P difference), clicks still name the point',
    transposed, JSON.stringify(vp.traces.map((t) => t.name)));
  const main = vp.axes;
  H.check('the P difference is a column to the right sharing the volume axis (its own volume ticks hidden)',
    main.xaxis2.domain[0] > main.xaxis.domain[1] && sameArray(main.yaxis2.domain, main.yaxis.domain)
      && main.yaxis2.matches === 'y' && main.yaxis2.ticks === false && main.yaxis2.title === null
      && /P<sub>E-V<\/sub>/.test(main.xaxis2.title ?? ''), JSON.stringify(main));
  H.check('the legend sits top right in the main plot, the parameter box bottom left (where V(P) leaves room)',
    vp.anno && vp.anno.x > main.xaxis.domain[0] && vp.anno.x < 0.1 && vp.anno.y > main.yaxis.domain[0] && vp.anno.y < 0.1
      && /^BM3<br>V₀ = 40\.0/.test(vp.anno.text)
      && vp.legend.x <= main.xaxis.domain[1] && vp.legend.xanchor === 'right' && vp.legend.y === main.yaxis.domain[1],
    JSON.stringify([vp.anno, vp.legend]));

  // Reference data: the V difference becomes a row below, sharing pressure.
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-collapsible:last-of-type')?.setAttribute('open', ''));
  await drop('eosRefFileInput', 'ref.dat', REF);
  const ref = await waitChart((c) => !!trace(c, 'V Diff') && !!trace(c, 'Reference Fit'));
  const a = ref.axes;
  H.check('reference V difference: a row below the plot, pressure across (shared), the % up, symmetric',
    a.yaxis3.domain[1] < a.yaxis.domain[0] && a.xaxis3.matches === 'x' && a.xaxis3.title === 'Pressure (GPa)'
      && /V<sub>Exp<\/sub>/.test(a.yaxis3.title ?? '') && a.yaxis3.range && Math.abs(a.yaxis3.range[0] + a.yaxis3.range[1]) < 1e-9
      && a.xaxis.title === null, JSON.stringify(a));
  const refPts = trace(ref, 'Reference');
  H.check('reference points: pressure across, volume up, their pressure errors horizontal',
    sameArray(refPts.y, [35, 38, 41, 44]) && refPts.ex && refPts.ex.every((e) => e === 0.3) && !refPts.ey, JSON.stringify(refPts));
  const guides = ref.shapes.filter((s) => s.yref === 'y3');
  H.check('the ±1/2/5 % guides are horizontal lines across the V-difference row',
    guides.length === 6 && guides.every((s) => s.xref === 'x3 domain' && s.y0 === s.y1 && s.x0 === 0 && s.x1 === 1)
      && JSON.stringify(guides.map((s) => s.y0).sort((p, q) => p - q)) === '[-5,-2,-1,1,2,5]', JSON.stringify(guides));
  H.check('with the V-difference row the legend moves out to the right margin, as in P vs V',
    ref.marginR > 50 && ref.legend.x > 1 && ref.legend.xanchor === 'left', JSON.stringify([ref.marginR, ref.legend]));

  // Off again: the same P-V chart as with the switch never touched.
  await flip(false);
  const back = await waitChart((c) => c.heading === 'P vs V' && trace(c, 'Data') && sameArray(trace(c, 'Data').x, VOLUMES));
  await flip(true);
  const again = await waitChart((c) => c.heading === 'V vs P' && trace(c, 'Data') && sameArray(trace(c, 'Data').y, VOLUMES));
  H.check('off gives back the P-V chart, on again the same V-P chart',
    back.axes.yaxis.title === 'Pressure (GPa)' && back.axes.xaxis2.title === 'Volume (Å³)'
      && back.traces.every((t, i) => sameArray(t.x, again.traces[i].y) && sameArray(t.y, again.traces[i].x))
      && JSON.stringify(again.axes) === JSON.stringify(ref.axes), JSON.stringify(back.axes));

  // The expanded view and the PNG export follow the switch.
  await page.click('#pv-plot-wrapper [data-split-action="expand"]');
  const big = await waitChart((c) => c.heading === 'V vs P' && trace(c, 'Data'), 20000);
  await page.waitForTimeout(500);
  const bigFonts = await page.evaluate(() => document.getElementById('pv-plot')?.layout?.yaxis?.title?.font?.size ?? null);
  H.check('expanded: still V vs P, with the expanded view\'s larger fonts',
    big.axes.yaxis.title === 'Volume (Å³)' && sameArray(trace(big, 'Data').y, VOLUMES) && bigFonts >= 20, String(bigFonts));
  const png = await page.evaluate(async () => {
    const { loadPlotly } = await import('./utils/plotlyLoader.js');
    const Plotly = await loadPlotly();
    const url = await Plotly.toImage('pv-plot', { format: 'png', width: 800, height: 600 });
    return url.length;
  });
  H.check('the flipped chart exports as PNG', png > 5000, String(png));
  await page.click('#pv-plot-wrapper [data-split-action="close"]');
  await page.waitForTimeout(400);

  // The checks' marks and a two-branch view, transposed (scratch div).
  const marks = await page.evaluate(async () => {
    const { plotPV } = await import('./eos/eosPlots.js');
    const div = document.createElement('div');
    div.id = 'flip-scratch';
    div.style.cssText = 'width:600px;height:400px;position:fixed;left:0;top:0';
    document.body.appendChild(div);
    const ctx = {
      volumes: [33, 35, 37, 39, 41, 43], pressures: [25, 18, 12, 6, 2, -1],
      pvParams: [40, 100, 4.5], evParams: [-10, 40, 100, 4.5], referenceData: null, referenceFit: null, showErrorPlots: true,
      marks: { outliers: [2], bands: [[37, 39]] }, labels: ['a', 'b', 'c', 'd', 'e', 'f'],
      branches: [{ name: 'Low-volume branch', range: [33, 37], ev: null, pv: [36, 150, 4] },
        { name: 'High-volume branch', range: [39, 43], ev: null, pv: [41, 95, 4.6] }],
    };
    const grab = () => {
      const L = div.layout;
      return {
        traces: div.data.map((t) => ({ name: t.name, x: [...t.x], y: [...t.y], hover: t.hovertemplate ?? null })),
        shapes: (L.shapes ?? []).map((s) => ({ xref: s.xref, yref: s.yref, x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 })),
      };
    };
    await plotPV('flip-scratch', ctx);
    const p = grab();
    await plotPV('flip-scratch', { ...ctx, flip: true });
    const f = grab();
    div.remove();
    return { p, f };
  });
  const same = marks.p.traces.length === marks.f.traces.length
    && marks.p.traces.every((t, i) => t.name === marks.f.traces[i].name && sameArray(t.x, marks.f.traces[i].y) && sameArray(t.y, marks.f.traces[i].x));
  H.check('flagged points and both branches are transposed',
    same && marks.f.traces.some((t) => t.name === 'Does not fit') && marks.f.traces.filter((t) => /branch/.test(t.name)).length === 2,
    JSON.stringify(marks.f.traces.map((t) => t.name)));
  const hover = marks.f.traces.find((t) => t.name === 'Data')?.hover ?? '';
  H.check('the hover of a point still says V = its volume, P = its pressure',
    /V = %\{y:\.4f\} Å³/.test(hover) && /P = %\{x:\.4f\} GPa/.test(hover)
      && /V = %\{x/.test(marks.p.traces.find((t) => t.name === 'Data')?.hover ?? ''), hover);
  const band = marks.f.shapes[0];
  H.check('the volume band of a jump becomes a horizontal band across the plot',
    marks.p.shapes[0].xref === 'x' && marks.p.shapes[0].yref === 'y domain'
      && band.xref === 'x domain' && band.yref === 'y' && band.y0 === 37 && band.y1 === 39 && band.x0 === 0 && band.x1 === 1,
    JSON.stringify(marks.f.shapes));

  // Remembered across a reload.
  H.check('no page errors', errors.length === 0, errors[0] || '');
  await page.reload();
  await page.waitForTimeout(1500);
  await H.loadDefaultStructure(page);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);
  await drop('eosFileInput', 'bm3.dat', DATA);
  const reloaded = await waitChart((c) => !!trace(c, 'Data') && !!trace(c, 'P Diff'));
  H.check('after a reload the switch is still on and the fit is drawn V vs P',
    reloaded.toggle === true && reloaded.heading === 'V vs P' && sameArray(trace(reloaded, 'Data').y, VOLUMES), JSON.stringify(reloaded.heading));
  await flip(false);

  // A large plot font size: the parameter box (top centre) and the legend
  // (top right) must not run into each other — the legend goes outside on
  // the right — and back at 11 px the legend is inside again.
  const boxes = (px) => page.evaluate(async (tick) => {
    const { applyPlotFontScale } = await import('./ui/plotFontScale.js');
    applyPlotFontScale(tick / 11);
    await new Promise((r) => setTimeout(r, 1500));
    const rect = (el) => { const b = el?.getBoundingClientRect(); return b ? { l: b.left, r: b.right, t: b.top, b: b.bottom } : null; };
    return Object.fromEntries(['ev-plot', 'pv-plot'].map((id) => {
      const el = /** @type {any} */ (document.getElementById(id));
      return [id, { legend: rect(el?.querySelector('g.legend')), box: rect(el?.querySelector('g.annotation')), x: el?.layout?.legend?.x }];
    }));
  }, px);
  const apart = (a, b) => !!a && !!b && (a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t);
  const large = await boxes(24);
  H.check('at 24 px the parameter box and the legend do not overlap (E vs V and P vs V)',
    apart(large['ev-plot'].legend, large['ev-plot'].box) && apart(large['pv-plot'].legend, large['pv-plot'].box), JSON.stringify(large));
  const normal = await boxes(11);
  H.check('back at 11 px the legend sits inside the plot, top right, again',
    normal['ev-plot'].x === 0.98 && normal['pv-plot'].x === 0.98 && apart(normal['ev-plot'].legend, normal['ev-plot'].box), JSON.stringify(normal));
  H.check('no page errors (font sizes)', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
