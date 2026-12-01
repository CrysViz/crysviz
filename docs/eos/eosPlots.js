// Plotly rendering for the EOS panel's E-V and P-V charts. Plotly is heavy
// (~1MB) so it is only imported the first time a plot is actually drawn.
// Layout here assumes the charts are stacked vertically in a narrow column
// (the EOS window's .cv-plot-stack, see docs/ui/EOSPanel.js), not side by side.

import { eosForm } from './eosMath.js';
import { loadPlotly } from '../utils/plotlyLoader.js';
import { downloadBlob } from '../ui/SavePanel.js';
import { withPlotFontScale, getPlotFontScale, PLOT_FONT_SIZES } from '../ui/plotFontScale.js';

const COLORS = {
  DATA: '#d62828',
  PV_FIT: '#0f3ad4',
  EV_FIT: '#04c9b9',
  REFERENCE: '#ff6b6b',
  V_DIFF: '#00bcd4',
};

/** Marker/symbol sizes (and error-bar cap dimensions) scale up 50% in the
 *  expanded view — the fonts already do this, but symbols didn't, and at the
 *  expanded view's much larger area they read as too small next to the text. */
function markerScale(isExpanded) {
  return isExpanded ? 1.5 : 1;
}

// Vertical guide lines on the V(P) diff subplot, at +-1/2/5 % — the
// conventional "good/fair/poor agreement" bands for this kind of comparison.
const V_DIFF_GUIDES = [
  { level: 1, color: '#2ecc71' },
  { level: 2, color: '#e67e22' },
  { level: 5, color: '#e74c3c' },
];

const plotThemes = new Map(); // plotId -> 'dark' | 'light'
let exportInProgress = false;

export function getPlotTheme(plotId) {
  return plotThemes.get(plotId) || 'dark';
}

export function togglePlotTheme(plotId) {
  const next = getPlotTheme(plotId) === 'dark' ? 'light' : 'dark';
  plotThemes.set(plotId, next);
  return next;
}

/** Font sizes scale up substantially in the fullscreen/expanded view, which
 *  has far more room than the narrow pane — plain proportional scaling reads
 *  as "barely readable" there. */
function fontSizes(isExpanded) {
  // The expanded view is roughly 2.5-3x the pane's area in each dimension,
  // so matching that in font size (not just a modest bump) is what actually
  // reads as "larger" rather than merely "less cramped". Dialed back one
  // notch from an earlier pass that read as too large for the tick/legend text.
  return isExpanded
    ? { base: 22, tick: 19, title: 26, legend: 18, annotation: 18 }
    : { ...PLOT_FONT_SIZES };
}

function axisTitle(text, size, standoff) {
  const t = { text, font: { size } };
  // Plotly's automatic gap between tick labels and an x-axis title scales
  // with tick font size; at the expanded view's larger fonts that automatic
  // gap grows enough to push the title past the fixed bottom margin (it
  // reads as "the label sits too low" / spills toward whatever is below the
  // plot). A fixed standoff keeps it just under the ticks regardless of font size.
  if (standoff !== undefined) t.standoff = standoff;
  return t;
}

function baseLayout(plotId, xLabel, yLabel, isExpanded) {
  const isLight = getPlotTheme(plotId) === 'light';
  const paperBg = isLight ? '#ffffff' : '#121212';
  const fontColor = isLight ? '#121212' : '#e0e0e0';
  const gridColor = isLight ? '#cccccc' : '#444444';
  const zeroLineColor = '#666666';
  const sizes = fontSizes(isExpanded);

  return {
    paper_bgcolor: paperBg,
    plot_bgcolor: paperBg,
    font: { color: fontColor, family: "'CrysViz Sans', 'CrysViz Sans Math', sans-serif", size: sizes.base },
    xaxis: {
      title: axisTitle(xLabel, sizes.title, isExpanded ? 15 : 6), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: zeroLineColor, showgrid: true,
    },
    yaxis: {
      title: axisTitle(yLabel, sizes.title), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: zeroLineColor, showgrid: true,
    },
    showlegend: true,
    legend: {
      bgcolor: isLight ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.3)',
      bordercolor: '#666666',
      borderwidth: 1,
      font: { color: fontColor, size: sizes.legend },
      x: 0.98, y: 0.98, xanchor: 'right', yanchor: 'top',
    },
    margin: isExpanded ? { t: 40, r: 50, b: 125, l: 130 } : { t: 20, r: 20, b: 45, l: 55 },
  };
}

function fitCurve(vMin, vMax, fn, nPoints = 200) {
  const xs = [];
  const ys = [];
  for (let i = 0; i <= nPoints; i++) {
    const V = vMin + (i / nPoints) * (vMax - vMin);
    xs.push(V);
    ys.push(fn(V));
  }
  return { xs, ys };
}

// plotId -> click handler for the DATA markers, looked up at event time so a
// cleared handler goes quiet immediately. Wiring differs from
// histogramPlotly.js's once-per-element WeakSet: these charts render through
// Plotly.newPlot (not Plotly.react), which drops the div's existing
// plotly_click listeners with the old plot — a once-only guard would silently
// unwire on the second redraw. Instead every render re-attaches one
// dispatcher, and the generation counters stop a double attach when
// onEOSPointClick is called between renders.
const pointClickHandlers = new Map();
const renderGeneration = new Map(); // plotId -> newPlot count
const wiredGeneration = new Map();  // plotId -> generation whose dispatcher is attached

function wirePointClick(plotId) {
  const el = document.getElementById(plotId);
  if (!el || typeof el.on !== 'function') return;
  if (wiredGeneration.get(plotId) === renderGeneration.get(plotId)) return;
  wiredGeneration.set(plotId, renderGeneration.get(plotId));
  el.on('plotly_click', (ev) => {
    const handler = pointClickHandlers.get(plotId);
    const pt = ev.points?.[0];
    if (handler && pt && pt.customdata !== undefined) handler(pt.customdata, pt);
  });
}

/** Register (or, with null, unregister) a click handler for the DATA markers
 *  of an EOS chart. `handler(pointIndex, point)` receives the marker's
 *  customdata — its index into the sorted volume/energy/pressure arrays. */
export function onEOSPointClick(plotId, handler) {
  if (handler) pointClickHandlers.set(plotId, handler);
  else pointClickHandlers.delete(plotId);
  wirePointClick(plotId);
}

// Each chart's last draw (its plot function with its arguments): a plot font
// size change draws it again, so where its legend goes (keepLegendClear)
// follows the new size — scaling the live layout's fonts alone left the
// legend and the parameter box running into each other.
/** @type {Map<string, () => Promise<void>>} */
const lastDraws = new Map();

async function renderInto(plotId, data, layout) {
  const Plotly = await loadPlotly();
  // The plots window may close while Plotly is loading. newPlot throws when
  // its target has disappeared, so treat a closed window as a cancelled draw.
  if (!document.getElementById(plotId)) return;
  const config = { responsive: true, displayModeBar: false };
  const onRescale = () => { lastDraws.get(plotId)?.().catch((error) => console.error('EOS plot redraw failed:', error)); };
  await Plotly.newPlot(plotId, data, withPlotFontScale(plotId, layout, config, { onRescale }), config);
  renderGeneration.set(plotId, (renderGeneration.get(plotId) || 0) + 1);
  wirePointClick(plotId);
  requestAnimationFrame(() => {
    if (document.getElementById(plotId)) Plotly.Plots.resize(plotId);
  });
}

/** The DATA markers of a chart. customdata = index into the sorted arrays,
 *  for onEOSPointClick consumers; `labels` (one per point: a file name, a
 *  frame) go into the hover when given. */
function dataTrace(xs, ys, yHover, labels, size, axes = {}, volUnit = 'Å³') {
  /** @type {any} */
  const trace = {
    x: xs, y: ys, customdata: xs.map((_, i) => i), mode: 'markers', type: 'scatter', name: 'Data',
    marker: { color: COLORS.DATA, size }, ...axes,
  };
  if (Array.isArray(labels) && labels.length === xs.length) {
    trace.text = labels;
    trace.hovertemplate = `%{text}<br>V = %{x:.4f} ${volUnit}<br>${yHover}<extra></extra>`;
  }
  return trace;
}

/** A hollow ring around the point shown in the viewer (same look as the
 *  Lattice plots), or null when no point is shown. */
function shownRing(plotId, xs, ys, currentIndex, size, axes = {}) {
  if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= xs.length) return null;
  if (!Number.isFinite(xs[currentIndex]) || !Number.isFinite(ys[currentIndex])) return null;
  const isLight = getPlotTheme(plotId) === 'light';
  return {
    x: [xs[currentIndex]], y: [ys[currentIndex]], customdata: [currentIndex],
    mode: 'markers', type: 'scatter', name: 'Shown', showlegend: false, hoverinfo: 'skip',
    marker: { color: 'rgba(0,0,0,0)', size, line: { color: isLight ? '#121212' : '#ffffff', width: 2 } },
    ...axes,
  };
}

/** The parameter box of a fit: V0, K0, K0' (marked when the form holds it
 *  fixed), and the form's short name. */
// A text's width in px in the plots' font (canvas metrics).
/** @type {CanvasRenderingContext2D | null | undefined} */
let measure;
function textWidth(text, px) {
  if (measure === undefined) measure = document.createElement('canvas').getContext('2d');
  if (!measure) return text.length * px * 0.6;
  measure.font = `${px}px 'CrysViz Sans', 'CrysViz Sans Math', sans-serif`;
  return measure.measureText(text).width;
}

/**
 * The parameter box sits at the top centre and the legend at the top right;
 * in a narrow card at a large plot font size they run into each other. Then
 * the legend goes outside the plot, on the right (Plotly widens the margin
 * for it), and the box to the plot's top right. Measured at the sizes they
 * will be drawn at, so a card where both fit keeps its layout.
 * @param {string} plotId
 * @param {any} layout
 * @param {any[]} data
 */
function keepLegendClear(plotId, layout, data) {
  const box = layout.annotations?.[0];
  const el = document.getElementById(plotId);
  if (!box || !el?.clientWidth || box.xanchor !== 'center' || layout.legend?.xanchor !== 'right') return;
  const names = data.filter((t) => t.showlegend !== false && t.name).map((t) => String(t.name));
  if (!names.length) return;
  const scale = getPlotFontScale();
  const width = el.clientWidth - (layout.margin?.l ?? 0) - (layout.margin?.r ?? 0);
  const boxPx = box.font.size * scale;
  const legendPx = layout.legend.font.size * scale;
  const boxWidth = Math.max(...String(box.text).split('<br>').map((line) => textWidth(line.replace(/<[^>]+>/g, ''), boxPx))) + 12;
  // Each entry: its symbol (~40 px) and its name, with the legend's padding.
  const legendWidth = Math.max(...names.map((name) => textWidth(name, legendPx))) + 40 + legendPx;
  const boxRight = box.x * width + boxWidth / 2;
  const legendLeft = layout.legend.x * width - legendWidth;
  if (boxRight + 4 > legendLeft) {
    Object.assign(layout.legend, { x: 1.02, xanchor: 'left' });
    // The legend's margin narrows the plot, at a large size to less than
    // the box is wide, so the box centred on it would reach the legend: it
    // goes to the plot's top right instead, where the legend was.
    Object.assign(box, { x: layout.xaxis?.domain?.[1] ?? 1, xanchor: 'right' });
  }
}

function paramText(form, V0, K0, K0Prime, prefix = '', volUnit = 'Å³') {
  const k0p = form.fixedK0Prime === null ? K0Prime.toFixed(2) : `${form.fixedK0Prime} (fixed)`;
  return `${prefix}${form.short}<br>V₀ = ${V0.toFixed(2)} ${volUnit}<br>K₀ = ${K0.toFixed(2)} GPa<br>K₀′ = ${k0p}`;
}

// The EOS checks' marks (EOSPanel.js, eos_analysis.py): points that do not
// fit, the volume gap of a jump, and the two branches of a transition.
// Colours encode data (which mark is which), as the series colours above.
const CHECK_COLORS = {
  OUTLIER: '#f4a261',
  BAND: 'rgba(244, 162, 97, 0.18)',
  BRANCHES: ['#e76f51', '#2a9d8f'],
};

/** The parameter box of the two-branch view: V0 and K0 of each branch. */
function branchText(branches, kind, volUnit = 'Å³') {
  return (branches ?? []).map((b) => {
    const p = kind === 'P' && b.pv ? b.pv : (b.ev ? b.ev.slice(1) : null);
    if (!p) return null;
    return `${b.name.replace(' branch', '')}: V₀ = ${p[0].toFixed(2)} ${volUnit}, K₀ = ${p[1].toFixed(1)} GPa`;
  }).filter(Boolean).join('<br>');
}

/** Open diamonds on the points the checks flag (indices into xs/ys). */
function outlierTrace(xs, ys, marks, size, axes = {}) {
  const idx = (marks?.outliers ?? []).filter((i) => Number.isFinite(xs[i]) && Number.isFinite(ys[i]));
  if (!idx.length) return null;
  return {
    x: idx.map((i) => xs[i]), y: idx.map((i) => ys[i]), customdata: idx,
    mode: 'markers', type: 'scatter', name: 'Does not fit',
    marker: { symbol: 'diamond-open', color: CHECK_COLORS.OUTLIER, size, line: { color: CHECK_COLORS.OUTLIER, width: 2 } },
    hovertemplate: 'does not fit the curve (see Checks)<extra></extra>',
    ...axes,
  };
}

/** Shaded volume bands (a jump's gap) on one x axis. */
function bandShapes(marks, xref, yref) {
  return (marks?.bands ?? []).filter((b) => Array.isArray(b) && b.length === 2 && b.every(Number.isFinite)).map(([a, b]) => ({
    type: 'rect', xref, yref, x0: Math.min(a, b), x1: Math.max(a, b), y0: 0, y1: 1,
    fillcolor: CHECK_COLORS.BAND, line: { width: 0 }, layer: 'below',
  }));
}

/** The two branches' curves (dashed), each over its own volumes (+5 %).
 *  kind 'E': E(V) from the branch's E–V fit; 'P': P(V) from its P–V fit, or
 *  the pressure its E–V fit implies. */
function branchTraces(branches, kind, form, axes = {}) {
  const out = [];
  (branches ?? []).forEach((b, i) => {
    const [lo, hi] = b.range;
    const pad = 0.05 * (hi - lo || hi);
    let fn = null;
    if (kind === 'E' && b.ev) fn = (V) => form.energy(V, ...b.ev);
    else if (kind === 'P' && b.pv) fn = (V) => form.pressure(V, ...b.pv);
    else if (kind === 'P' && b.ev) fn = (V) => form.pressure(V, b.ev[1], b.ev[2], b.ev[3]);
    if (!fn) return;
    const { xs, ys } = fitCurve(lo - pad, hi + pad, fn, 120);
    out.push({
      x: xs, y: ys, mode: 'lines', type: 'scatter', name: b.name,
      line: { color: CHECK_COLORS.BRANCHES[i % 2], width: 2.5, dash: 'dot' }, ...axes,
    });
  });
  return out;
}

// The overlays' points: open circles in their colour (the fit shown keeps
// its filled red points).
/** A name as plain text in a Plotly hover template (no markup, no %{...}). */
const hoverSafe = (text) => String(text).replace(/[<>&%{}]/g, ' ');

/**
 * Saved EOS drawn over the fit shown (ui/EOSPanel.js "Compare EOS"): each
 * one's curve and points in its colour under one legend entry, its name.
 * kind 'E': energies and E(V); 'P': pressures and P(V) (from its P-V fit, or
 * the pressure its E-V fit implies). Each overlay: { name, color, form,
 * volumes, energies, pressures, ev: [E0,V0,K0,K0'] | null, pv: [V0,K0,K0'] | null }
 * (eos/eosCompare.js overlayOf), already per cell or per atom.
 */
function overlayTraces(overlays, kind, size, units, axes = {}) {
  const out = [];
  for (const o of overlays ?? []) {
    const f = eosForm(o.form);
    const ys = kind === 'E' ? o.energies : o.pressures;
    let fn = null;
    if (kind === 'E' && o.ev) fn = (V) => f.energy(V, ...o.ev);
    else if (kind === 'P' && o.pv) fn = (V) => f.pressure(V, ...o.pv);
    else if (kind === 'P' && o.ev) fn = (V) => f.pressure(V, o.ev[1], o.ev[2], o.ev[3]);
    if (!fn && !ys) continue;
    const group = `overlay:${o.id ?? o.name}`;
    if (fn) {
      const lo = Math.min(...o.volumes);
      const hi = Math.max(...o.volumes);
      const c = fitCurve(lo, hi, fn, 150);
      out.push({ x: c.xs, y: c.ys, mode: 'lines', type: 'scatter', name: o.name, legendgroup: group,
        line: { color: o.color, width: 2 }, ...axes });
    }
    if (ys) {
      const yHover = kind === 'E' ? `E = %{y:.6f} ${units.energy}` : 'P = %{y:.4f} GPa';
      out.push({
        x: o.volumes, y: ys, mode: 'markers', type: 'scatter', name: o.name, legendgroup: group, showlegend: !fn,
        marker: { color: o.color, size, symbol: 'circle-open', line: { color: o.color, width: 1.5 } },
        hovertemplate: `${hoverSafe(o.name)}<br>V = %{x:.4f} ${units.volume}<br>${yHover}<extra></extra>`, ...axes,
      });
    }
  }
  return out;
}

/** The units the plots are in: per cell (Å³, eV) or per atom. */
function plotUnits(ctx) {
  return ctx.units ?? { volume: 'Å³', energy: 'eV' };
}

/** ctx: { volumes, energies, evParams: [E0,V0,K0,K0Prime],
 *         form?: EOS_FORMS id (default Birch–Murnaghan 3rd order),
 *         marks?: {outliers: number[] (indices), bands: [V, V][]} (the checks),
 *         branches?: {name, range: [V, V], ev: [E0,V0,K0,K0'] | null, pv: [V0,K0,K0'] | null}[]
 *           (a two-branch fit, drawn over the single one),
 *         labels?: string[] (hover text per point),
 *         currentIndex?: number | null (point shown in the viewer, ringed) } */
export async function plotEV(plotId, ctx, isExpanded = false) {
  lastDraws.set(plotId, () => plotEV(plotId, ctx, isExpanded));
  const { volumes, energies, evParams } = ctx;
  const form = eosForm(ctx.form);
  const vMin = Math.min(...volumes);
  const vMax = Math.max(...volumes);
  const { xs, ys } = fitCurve(vMin, vMax, (V) => form.energy(V, ...evParams));

  const units = plotUnits(ctx);
  const layout = baseLayout(plotId, `Volume (${units.volume})`, `Energy (${units.energy})`, isExpanded);
  const [, V0, K0, K0Prime] = evParams;
  const sizes = fontSizes(isExpanded);
  // The two-branch view shows the branches instead of the one curve.
  const twoBranches = !!ctx.branches?.length;
  layout.annotations = [{
    text: twoBranches ? branchText(ctx.branches, 'E', units.volume) : paramText(form, V0, K0, K0Prime, '', units.volume),
    xref: 'paper', yref: 'paper', x: 0.5, y: 0.98, xanchor: 'center', yanchor: 'top',
    showarrow: false, bgcolor: layout.legend.bgcolor, bordercolor: layout.legend.bordercolor,
    borderwidth: 1, font: { color: layout.font.color, size: sizes.annotation },
  }];

  const mScale = markerScale(isExpanded);
  /** @type {any[]} */
  const data = [
    dataTrace(volumes, energies, `E = %{y:.6f} ${units.energy}`, ctx.labels, 6 * mScale, {}, units.volume),
    ...(twoBranches ? [] : [{ x: xs, y: ys, mode: 'lines', type: 'scatter', name: 'Fit', line: { color: COLORS.EV_FIT, width: 2 } }]),
  ];
  data.push(...branchTraces(ctx.branches, 'E', form));
  data.push(...overlayTraces(ctx.overlays, 'E', 7 * mScale, units));
  const flagged = outlierTrace(volumes, energies, ctx.marks, 15 * mScale);
  if (flagged) data.push(flagged);
  const ring = shownRing(plotId, volumes, energies, ctx.currentIndex, 13 * mScale);
  if (ring) data.push(ring);
  layout.shapes = bandShapes(ctx.marks, 'x', 'paper');
  keepLegendClear(plotId, layout, data);

  await renderInto(plotId, data, layout);
}

/** An axis reference with x and y swapped: 'x' -> 'y', 'y2' -> 'x2',
 *  'y domain' -> 'x domain'; 'paper' and anything else unchanged. */
function swapAxisRef(ref) {
  return typeof ref === 'string' ? ref.replace(/^([xy])(\d*)(?= domain$|$)/, (_, a, n) => (a === 'x' ? 'y' : 'x') + n) : ref;
}

/**
 * A figure transposed in place: every trace's x and y (and error bars, and
 * the %{x}/%{y} of its hover) swapped, every axis pair swapped (xaxisN <->
 * yaxisN, their anchors and matches with them), every shape swapped. The
 * subplot domains are mirrored about the anti-diagonal ([a, b] -> [1-b,
 * 1-a]), so the plot at the top left stays there: a row below it becomes a
 * column to its right, a column to its right a row below it. Titles, legend
 * and annotations are the caller's (they do not simply transpose).
 */
function transposeFigure(data, layout) {
  const swapHover = (text) => text.replace(/%\{([xy])/g, (_, a) => `%{${a === 'x' ? 'y' : 'x'}`);
  for (const t of data) {
    [t.x, t.y] = [t.y, t.x];
    const { error_x: ex, error_y: ey } = t;
    delete t.error_x;
    delete t.error_y;
    if (ey) t.error_x = ey;
    if (ex) t.error_y = ex;
    if (typeof t.hovertemplate === 'string') t.hovertemplate = swapHover(t.hovertemplate);
  }
  const axisKeys = Object.keys(layout).filter((k) => /^[xy]axis\d*$/.test(k));
  const axes = axisKeys.map((k) => [k, layout[k]]);
  axisKeys.forEach((k) => delete layout[k]);
  for (const [key, axis] of axes) {
    const swapped = { ...axis };
    if (swapped.anchor) swapped.anchor = swapAxisRef(swapped.anchor);
    if (swapped.matches) swapped.matches = swapAxisRef(swapped.matches);
    if (Array.isArray(swapped.domain)) swapped.domain = [1 - swapped.domain[1], 1 - swapped.domain[0]];
    layout[(key[0] === 'x' ? 'y' : 'x') + key.slice(1)] = swapped;
  }
  layout.shapes = (layout.shapes ?? []).map((s) => ({
    ...s, xref: swapAxisRef(s.yref), yref: swapAxisRef(s.xref), x0: s.y0, x1: s.y1, y0: s.x0, y1: s.x1,
  }));
}

/**
 * ctx: {
 *   volumes, pressures, pvParams: [V0,K0,K0Prime], evParams: [E0,V0,K0,K0Prime],
 *   referenceData: {volumes,pressures,errors} | null,
 *   referenceFit: {params:[V0,K0,K0Prime]} | null,
 *   showErrorPlots: boolean,
 *   flip?: boolean (draw V(P): pressure across, volume up — the whole card
 *     transposed, its difference plots with it),
 *   form?, labels?: string[], currentIndex?: number | null (as plotEV's),
 * }
 * A dataset without pressures (frames with no stress) has pressures and
 * pvParams null: the card then shows the pressure the E-V fit implies, and
 * its parameters, with no data markers.
 */
export async function plotPV(plotId, ctx, isExpanded = false) {
  lastDraws.set(plotId, () => plotPV(plotId, ctx, isExpanded));
  const { volumes, evParams, referenceData, referenceFit, showErrorPlots } = ctx;
  const form = eosForm(ctx.form);
  const pAt = (V, V0, K0, K0Prime) => form.pressure(V, V0, K0, K0Prime);
  const pvParams = Array.isArray(ctx.pvParams) && ctx.pvParams.length === 3 ? ctx.pvParams : null;
  const pressures = Array.isArray(ctx.pressures) && ctx.pressures.length === volumes.length ? ctx.pressures : null;
  const vMin = Math.min(...volumes);
  const vMax = Math.max(...volumes);
  const hasEvCurve = Array.isArray(evParams) && evParams.length === 4;
  if (!pvParams && !hasEvCurve) return;
  const twoBranches = !!ctx.branches?.length;
  // The P difference is about the one curve: not in the two-branch view.
  const showPDiff = hasEvCurve && !!pvParams && showErrorPlots && !twoBranches;
  const showVDiff = !!(referenceData && referenceFit && showErrorPlots);
  const sizes = fontSizes(isExpanded);
  const mScale = markerScale(isExpanded);
  const units = plotUnits(ctx);
  const volTitle = `Volume (${units.volume})`;

  const pv = pvParams ? fitCurve(vMin, vMax, (V) => pAt(V, ...pvParams)) : null;
  const ev = hasEvCurve ? fitCurve(vMin, vMax, (V) => pAt(V, evParams[1], evParams[2], evParams[3])) : null;

  const isLight = getPlotTheme(plotId) === 'light';
  const fontColor = isLight ? '#121212' : '#e0e0e0';
  const gridColor = isLight ? '#cccccc' : '#444444';

  // Vertical split, top to bottom: main P-V row, then P-diff spanning below
  // it. The V(P) reference diff does NOT get its own row — it sits beside
  // the main plot within the main row (matching the original standalone
  // tool's layout).
  const rows = [{ key: 'main', frac: 1 }];
  if (showPDiff) rows.push({ key: 'pdiff', frac: 0.3 });
  const gap = 0.08;
  const totalFrac = rows.reduce((s, r) => s + r.frac, 0) + gap * (rows.length - 1);
  let cursor = 1;
  const domains = {};
  for (const row of rows) {
    const h = row.frac / totalFrac;
    domains[row.key] = [Math.max(0, cursor - h), cursor];
    cursor -= h + gap / totalFrac;
  }

  // Horizontal split within the main row: main P-V plot, and (if present)
  // the V(P) reference-diff column to its right.
  const mainXDomain = showVDiff ? [0, 0.62] : [0, 1];
  const vDiffXDomain = [0.72, 1];

  // The legend only actually collides with plotted content when the V-diff
  // column is present (it shares the main row's plotting area) — P-diff
  // alone sits in its own row below, out of the legend's way. Rather than
  // float the legend inside that shared area (it kept overlapping the V-diff
  // scatter/axis title no matter which corner), reserve real space for it in
  // the right margin so it sits fully outside every subplot's domain.
  // (Flipped too: the V-diff row's long legend would cover the V(P) curve.)
  const legendOutside = showVDiff;
  const legendMarginR = legendOutside ? (isExpanded ? 210 : 80) : 0;
  const legendPos = legendOutside
    ? { x: 1.02, y: 1, xanchor: 'left', yanchor: 'top' }
    : { x: 0.98, y: domains.main[1], xanchor: 'right', yanchor: 'top' };

  const baseMarginR = isExpanded ? 50 : 20;

  const layout = {
    paper_bgcolor: isLight ? '#ffffff' : '#121212',
    plot_bgcolor: isLight ? '#ffffff' : '#121212',
    font: { color: fontColor, family: "'CrysViz Sans', 'CrysViz Sans Math', sans-serif", size: sizes.base },
    showlegend: true,
    legend: {
      bgcolor: isLight ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.3)',
      bordercolor: '#666666', borderwidth: 1,
      font: { color: fontColor, size: sizes.legend },
      ...legendPos,
    },
    margin: isExpanded
      ? { t: 40, r: baseMarginR + legendMarginR, b: 125, l: 130 }
      : { t: 20, r: baseMarginR + legendMarginR, b: 45, l: 55 },
    xaxis: {
      // When the P-diff row is shown below, its own x-axis carries the
      // "Volume" title instead — showing it here too just duplicates it in
      // the middle of the stack. Its range stays locked to that axis (see
      // xaxis2.matches below) so dropping the title doesn't lose the tie.
      ...(showPDiff ? {} : { title: axisTitle(volTitle, sizes.title, isExpanded ? 15 : 6) }),
      tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: '#666666',
      showgrid: true, domain: mainXDomain, anchor: 'y',
    },
    yaxis: {
      title: axisTitle('Pressure (GPa)', sizes.title), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: '#666666',
      showgrid: true, domain: domains.main, anchor: 'x',
    },
  };

  const onMain = { xaxis: 'x', yaxis: 'y' };
  /** @type {any[]} */
  const data = [];
  if (pressures) data.push(dataTrace(volumes, pressures, 'P = %{y:.4f} GPa', ctx.labels, 6 * mScale, onMain, units.volume));
  if (pv && !twoBranches) {
    data.push({ x: pv.xs, y: pv.ys, mode: 'lines', type: 'scatter', name: 'P-V Fit', line: { color: COLORS.PV_FIT, width: 2 }, ...onMain });
  }
  if (ev && !twoBranches) {
    // Dashed next to a P-V fit; the only curve (solid) when there is none.
    data.push({ x: ev.xs, y: ev.ys, mode: 'lines', type: 'scatter', name: 'P from E-V', line: { color: COLORS.EV_FIT, width: 2, dash: pv ? 'dash' : 'solid' }, ...onMain });
  }
  data.push(...branchTraces(ctx.branches, 'P', form, onMain));
  data.push(...overlayTraces(ctx.overlays, 'P', 7 * mScale, units, onMain));
  const flagged = pressures ? outlierTrace(volumes, pressures, ctx.marks, 15 * mScale, onMain) : null;
  if (flagged) data.push(flagged);
  const ring = pressures ? shownRing(plotId, volumes, pressures, ctx.currentIndex, 13 * mScale, onMain) : null;
  if (ring) data.push(ring);

  // The parameters of the curve the card is about: the P-V fit's, or the
  // E-V fit's when the data carry no pressures.
  const [annoV0, annoK0, annoK0Prime] = pvParams ?? evParams.slice(1);
  const mainAnnoX = (mainXDomain[0] + mainXDomain[1]) / 2;
  layout.annotations = [{
    text: twoBranches ? branchText(ctx.branches, 'P', units.volume)
      : paramText(form, annoV0, annoK0, annoK0Prime, pvParams ? '' : 'from E-V · ', units.volume),
    xref: 'paper', yref: 'paper', x: mainAnnoX, y: domains.main[1], xanchor: 'center', yanchor: 'top',
    showarrow: false, bgcolor: layout.legend.bgcolor, bordercolor: '#666666', borderwidth: 1,
    font: { color: fontColor, size: sizes.annotation },
  }];

  layout.shapes = bandShapes(ctx.marks, 'x', 'y domain');

  if (showPDiff) {
    const diff = fitCurve(vMin, vMax, (V) => {
      const pPv = pAt(V, ...pvParams);
      const pEv = pAt(V, evParams[1], evParams[2], evParams[3]);
      return pEv - pPv;
    });
    layout.xaxis2 = {
      title: axisTitle(volTitle, sizes.title, isExpanded ? 15 : 6), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: '#666666', showgrid: true, domain: mainXDomain,
      anchor: 'y2', matches: 'x',
    };
    layout.yaxis2 = {
      title: axisTitle('P<sub>E-V</sub>−P<sub>P-V</sub> (GPa)', sizes.title), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: '#666666', showgrid: false, domain: domains.pdiff, anchor: 'x2',
    };
    data.push({ x: diff.xs, y: diff.ys, mode: 'lines', type: 'scatter', name: 'P Diff', line: { color: '#ff6b6b', width: 2 }, xaxis: 'x2', yaxis: 'y2' });
  }

  if (showVDiff) {
    // V(P) of the E-V fit, or of the P-V fit when the data carry no energy
    // (evParams[1] used to throw there).
    const [V0ev, K0ev, K0Primeev] = hasEvCurve ? [evParams[1], evParams[2], evParams[3]] : pvParams;
    const vFineMin = vMin * 0.95, vFineMax = vMax * 1.05;
    const nFine = 1000;
    const fineV = [], fineP = [];
    for (let i = 0; i <= nFine; i++) {
      const V = vFineMin + (i / nFine) * (vFineMax - vFineMin);
      fineV.push(V);
      fineP.push(pAt(V, V0ev, K0ev, K0Primeev));
    }
    const closestV = (targetP) => {
      let bestIdx = 0, bestDiff = Infinity;
      for (let j = 0; j < fineP.length; j++) {
        const d = Math.abs(fineP[j] - targetP);
        if (d < bestDiff) { bestDiff = d; bestIdx = j; }
      }
      return fineV[bestIdx];
    };

    const diffPercent = [], diffPressure = [], diffError = [];
    for (let i = 0; i < referenceData.pressures.length; i++) {
      const pRef = referenceData.pressures[i];
      const vRef = referenceData.volumes[i];
      const err = referenceData.errors[i] || 0;
      const vFit = closestV(pRef);
      const vPlus = closestV(pRef + err);
      const vMinus = closestV(pRef - err);
      const pct = vRef !== 0 ? 100 * (vRef - vFit) / Math.abs(vRef) : 0;
      const pctPlus = vRef !== 0 ? 100 * (vRef - vPlus) / Math.abs(vRef) : 0;
      const pctMinus = vRef !== 0 ? 100 * (vRef - vMinus) / Math.abs(vRef) : 0;
      diffPercent.push(pct);
      diffPressure.push(pRef);
      diffError.push(Math.max(Math.abs(pct - pctPlus), Math.abs(pct - pctMinus)));
    }

    // Symmetric x-range around 0, wide enough to include every point (with
    // its error bar) and the widest (+-5%) guide line.
    const maxGuide = V_DIFF_GUIDES[V_DIFF_GUIDES.length - 1].level;
    const dataExtent = diffPercent.reduce((m, p, i) => Math.max(m, Math.abs(p) + (diffError[i] || 0)), 0);
    const bound = Math.max(maxGuide, dataExtent) * 1.15;

    layout.xaxis3 = {
      title: axisTitle('(V<sub>Exp</sub>−V<sub>Fit</sub>)/V<sub>Exp</sub> (%)', sizes.title), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: '#666666', showgrid: true,
      domain: vDiffXDomain, anchor: 'y3', range: [-bound, bound],
    };
    layout.yaxis3 = {
      title: axisTitle('Pressure (GPa)', sizes.title), tickfont: { size: sizes.tick },
      color: fontColor, gridcolor: gridColor, zerolinecolor: '#666666', showgrid: true,
      domain: domains.main, anchor: 'x3', matches: 'y',
    };
    data.push({
      x: diffPercent, y: diffPressure,
      error_x: { type: 'data', array: diffError, visible: true, color: COLORS.V_DIFF, thickness: 2 * mScale, width: 6 * mScale },
      mode: 'markers', type: 'scatter', name: 'V Diff', marker: { color: COLORS.V_DIFF, size: 7 * mScale },
      xaxis: 'x3', yaxis: 'y3',
    });

    for (const { level, color } of V_DIFF_GUIDES) {
      for (const sign of [1, -1]) {
        layout.shapes.push({
          type: 'line', xref: 'x3', yref: 'y3 domain',
          x0: sign * level, x1: sign * level, y0: 0, y1: 1,
          line: { color, width: 1.5, dash: 'dot' },
        });
      }
    }
  }

  if (referenceData) {
    data.push({
      x: referenceData.volumes, y: referenceData.pressures,
      error_y: { type: 'data', array: referenceData.errors, visible: true, color: COLORS.REFERENCE, thickness: 1 * mScale, width: 4 * mScale },
      mode: 'markers', type: 'scatter', name: 'Reference', marker: { color: COLORS.REFERENCE, size: 8 * mScale, symbol: 'x', line: { width: 2 * mScale } },
      xaxis: 'x', yaxis: 'y',
    });
    if (referenceFit) {
      // In the reference fit's own form (it is refitted after a form switch).
      const refForm = eosForm(referenceFit.form ?? ctx.form);
      const refCurve = fitCurve(vMin, vMax, (V) => refForm.pressure(V, ...referenceFit.params));
      data.push({
        x: refCurve.xs, y: refCurve.ys, mode: 'lines', type: 'scatter', name: 'Reference Fit',
        line: { color: COLORS.REFERENCE, width: 2, dash: 'dash' }, xaxis: 'x', yaxis: 'y',
      });
    }
  }

  if (ctx.flip) flipPV(data, layout, { showPDiff, showVDiff, legendOutside, sizes, isExpanded, volTitle });
  else if (!legendOutside) keepLegendClear(plotId, layout, data);
  await renderInto(plotId, data, layout);
}

/** The P-V card (built as P(V)) turned into V(P): transposed, with the axis
 *  titles, legend and parameter box placed for the new arrangement — the
 *  main plot top left (pressure across, volume up), the P difference a
 *  column to its right sharing its volume axis, the reference V difference
 *  a row below sharing its pressure axis. */
function flipPV(data, layout, { showPDiff, showVDiff, legendOutside, sizes, isExpanded, volTitle = 'Volume (Å³)' }) {
  transposeFigure(data, layout);
  const xStandoff = isExpanded ? 15 : 6;
  for (const [key, axis] of Object.entries(layout)) {
    if (!/^[xy]axis\d*$/.test(key) || !axis.title) continue;
    axis.title = axisTitle(axis.title.text, sizes.title, key[0] === 'x' ? xStandoff : undefined);
  }
  // Volume up the main plot always; pressure across it unless the V-diff row
  // below carries that title (as the P-V card's P-diff row carries Volume).
  layout.yaxis.title = axisTitle(volTitle, sizes.title);
  if (showVDiff) delete layout.xaxis.title;
  else layout.xaxis.title = axisTitle('Pressure (GPa)', sizes.title, xStandoff);
  if (showPDiff) {
    // The P-diff column shares the main plot's volume axis: its own ticks
    // and title would only repeat them between the two plots.
    delete layout.yaxis2.title;
    layout.yaxis2.showticklabels = false;
  }
  // A V(P) curve falls from the top left to the bottom right, leaving the
  // top right and the bottom left free: the legend goes top right (unless it
  // has the right margin to itself), the parameter box bottom left (top
  // centre, as in P-V, meets the legend once the P-diff column narrows the
  // plot).
  const mainX = layout.xaxis.domain ?? [0, 1];
  const mainY = layout.yaxis.domain ?? [0, 1];
  const w = mainX[1] - mainX[0];
  const h = mainY[1] - mainY[0];
  if (!legendOutside) Object.assign(layout.legend, { x: mainX[1] - 0.02 * w, y: mainY[1], xanchor: 'right', yanchor: 'top' });
  if (layout.annotations?.[0]) {
    Object.assign(layout.annotations[0], { x: mainX[0] + 0.03 * w, y: mainY[0] + 0.04 * h, xanchor: 'left', yanchor: 'bottom' });
  }
}

/**
 * The enthalpy of each overlaid EOS against the fit shown, ΔH(P) (ui/EOSPanel.js
 * "Compare EOS", eos/eosCompare.js enthalpyDifference): one line per overlay
 * in its colour — solid where both fits are within their points, dotted where
 * one is extrapolated — the fit shown as the zero line, and a diamond where a
 * line crosses it (that overlay becomes the more stable, or the less).
 * ctx: { curves: {name, color, pressures, dh (meV), inside: boolean[]}[],
 *        crossings: {name, color, pressure, extrapolated}[], unit: 'meV/atom' | 'meV/cell',
 *        refName: string }
 */
export async function plotDH(plotId, ctx, isExpanded = false) {
  lastDraws.set(plotId, () => plotDH(plotId, ctx, isExpanded));
  const layout = baseLayout(plotId, 'Pressure (GPa)', `ΔH (${ctx.unit})`, isExpanded);
  const sizes = fontSizes(isExpanded);
  const mScale = markerScale(isExpanded);
  /** @type {any[]} */
  const data = [];
  for (const c of ctx.curves) {
    const group = `dh:${c.id ?? c.name}`;
    data.push({
      x: c.pressures, y: c.dh, mode: 'lines', type: 'scatter', name: c.name, legendgroup: group, showlegend: false,
      line: { color: c.color, width: 1.5, dash: 'dot' }, hoverinfo: 'skip',
    });
    data.push({
      x: c.pressures, y: c.dh.map((v, i) => (c.inside[i] ? v : null)), mode: 'lines', type: 'scatter', name: c.name,
      legendgroup: group, line: { color: c.color, width: 2.5 }, connectgaps: false,
      hovertemplate: `${hoverSafe(c.name)}<br>P = %{x:.2f} GPa<br>ΔH = %{y:.1f} ${ctx.unit}<extra></extra>`,
    });
  }
  const cross = ctx.crossings ?? [];
  if (cross.length) {
    data.push({
      x: cross.map((c) => c.pressure), y: cross.map(() => 0), mode: 'markers', type: 'scatter', name: 'ΔH = 0',
      marker: { symbol: 'diamond', size: 11 * mScale, color: cross.map((c) => c.color), line: { color: layout.font.color, width: 1 } },
      text: cross.map((c) => `${hoverSafe(c.name)}: ΔH = 0 at ${c.pressure.toFixed(2)} GPa${c.extrapolated ? ' (extrapolated)' : ''}`),
      hovertemplate: '%{text}<extra></extra>', showlegend: false,
    });
  }
  layout.shapes = [{
    type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 0,
    line: { color: COLORS.EV_FIT, width: 2 },
  }];
  layout.annotations = [{
    text: `0 = ${hoverSafe(ctx.refName)}${cross.length ? '<br>◆ ΔH = 0' : ''}<br>dotted: extrapolated`,
    xref: 'paper', yref: 'paper', x: 0.02, y: 0.02, xanchor: 'left', yanchor: 'bottom',
    showarrow: false, bgcolor: layout.legend.bgcolor, bordercolor: layout.legend.bordercolor,
    borderwidth: 1, font: { color: layout.font.color, size: sizes.annotation }, align: 'left',
  }];
  await renderInto(plotId, data, layout);
}

export async function exportPlotAsPNG(plotId) {
  // Plotly.downloadImage rejected overlap; toImage does not, so serialize exports.
  if (exportInProgress) return;
  exportInProgress = true;
  try {
    const Plotly = await loadPlotly();
    const plotDiv = document.getElementById(plotId);
    const width = plotDiv?.offsetWidth || 1200;
    const height = plotDiv?.offsetHeight || 900;
    const dataUrl = await Plotly.toImage(plotId, { format: 'png', width, height, scale: 3 });
    const blob = await (await fetch(dataUrl)).blob();
    downloadBlob(plotId + '.png', blob);
  } finally {
    exportInProgress = false;
  }
}

/** Wipes a chart back to empty (e.g. resetting the overall fit) — best-effort,
 *  since there may be no chart yet to purge. */
export async function clearPlot(plotId) {
  lastDraws.delete(plotId);
  try {
    const Plotly = await loadPlotly();
    if (document.getElementById(plotId)) await Plotly.purge(plotId);
  } catch {
    // No chart to clear, or Plotly failed to load — nothing to do.
  }
}

/** Best-effort: called on layout changes (pane opened/resized) before any
 *  chart may exist yet, so failures here are swallowed rather than surfaced. */
export async function resizePlot(plotId) {
  try {
    const Plotly = await loadPlotly();
    if (document.getElementById(plotId)) Plotly.Plots.resize(plotId);
  } catch {
    // No chart to resize yet, or Plotly failed to load — nothing to do.
  }
}
