// Font size of the Plotly charts, one setting for all of them: a slider in
// each plot card's button row, next to its light/dark, export and expand
// buttons, sets the tick labels' size in whole px (7–28 px, shown beside it,
// with a reset to 11 px), and every font of every chart (axis titles, tick
// labels, legend, the parameter boxes) scales with it. Moving any slider
// moves them all and re-scales every chart drawn, so plots — and the PNGs
// exported from them — always share one font size. Remembered in the panel
// prefs (as the scale, tick px / 11).
//
// At 11 px (100 %) every chart's card view uses the same sizes
// (PLOT_FONT_SIZES: ticks 11 px, axis titles 12 px, legend and boxes 10 px);
// the expanded view has larger ones of its own.
//
// The plot modules (EOS, Lattice, Phonon plots, the analysis histograms, the
// Trajectory plot) pass every layout through withPlotFontScale() as they
// draw, so a chart redrawn for any reason keeps the size; the slider
// re-scales each chart as it stands (its live layout, with whatever the
// module relayouted since — bin edges, a cursor — by the ratio of new to
// drawn size; Plotly.react, data untouched), with no help from the module.
// The slider is added to a card the first time its chart draws
// (mountPlotFontSlider), so cards built later — the Bond Length Histogram's
// one per pair — get one too.

import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { loadPlotly } from '../utils/plotlyLoader.js';

const PREF = 'plotFontScale';
// Before one scale for all: a scale per plot id. Read once, then cleared.
const OLD_PREF = 'plotFontScales';
/** Font sizes (px) of every chart's card view at 100 %, so charts of every
 *  kind read alike and export alike. */
export const PLOT_FONT_SIZES = Object.freeze({ base: 11, tick: 11, title: 12, legend: 10, annotation: 10 });
/** The slider: the tick labels' size in whole px (the default is 100 %). */
export const PLOT_TICK_PX = Object.freeze({ min: 7, max: 28, default: PLOT_FONT_SIZES.tick });
// Plotly's own base font size, used when a layout leaves it unset.
const PLOTLY_BASE_FONT = 12;

/** @type {Map<string, {scale: number, config: object, onRescale?: (() => void) | null}>}
 *  plot id -> the font scale it is drawn at, the config its module draws
 *  with, and its own redraw for a size change (withPlotFontScale) */
const drawn = new Map();

/** The tick labels' size (whole px) at a font scale. */
export function tickPxOf(scale) {
  return Math.round(scale * PLOT_FONT_SIZES.tick);
}

/** A scale snapped to the slider: whole tick px, 7–28. */
function clampScale(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 1;
  const px = Math.min(PLOT_TICK_PX.max, Math.max(PLOT_TICK_PX.min, tickPxOf(v)));
  return px / PLOT_FONT_SIZES.tick;
}

/** A browser that kept a size per chart keeps the largest one for all
 *  (those were raised because the fonts were too small). */
function migrateOldScales() {
  const old = getPanelPref(OLD_PREF);
  const values = old && typeof old === 'object' ? Object.values(old).map(Number).filter(Number.isFinite) : [];
  if (!values.length) return;
  if (getPanelPref(PREF) === 1) setPanelPref(PREF, clampScale(Math.max(...values)));
  setPanelPref(OLD_PREF, {});
}

/** The font scale of every chart (1 unless set). */
export function getPlotFontScale() {
  migrateOldScales();
  return clampScale(getPanelPref(PREF) ?? 1);
}

/** Remember the font scale of every chart, snapped to the slider (whole
 *  tick px, 7–28); returns it. */
export function setPlotFontScale(scale) {
  const value = clampScale(scale);
  setPanelPref(PREF, value);
  return value;
}

/**
 * A copy of a Plotly layout with every font size multiplied by `scale`:
 * each `size` of an object under a key ending in "font" (font, tickfont,
 * title.font, legend.font, grouptitlefont, annotations' font, ...). A scaled
 * layout also lets every axis grow its margin (automargin), so bigger
 * labels are not clipped. Scale 1 returns the layout itself.
 * @param {object} layout
 * @param {number} scale
 */
export function scaleLayoutFonts(layout, scale) {
  if (!layout || scale === 1) return layout;
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      out[key] = walk(v);
      if (/font$/i.test(key) && v && typeof v === 'object' && Number.isFinite(v.size)) {
        out[key].size = v.size * scale;
      }
    }
    return out;
  };
  const scaled = walk(layout);
  // Fonts that inherit the base size grow with it.
  if (!Number.isFinite(scaled.font?.size)) scaled.font = { ...(scaled.font ?? {}), size: PLOTLY_BASE_FONT * scale };
  for (const key of Object.keys(scaled)) {
    if (/^[xy]axis\d*$/.test(key)) scaled[key] = { ...scaled[key], automargin: true };
  }
  return scaled;
}

/**
 * What a plot module calls with every layout it is about to draw: remembers
 * it (and the draw's config) for the slider's redraws, makes sure the
 * chart's card has its slider, and returns the layout scaled to the chart's
 * font size.
 *
 * A chart that lays itself out by its font sizes (the Trajectory plot: row
 * labels and margins sized from them, Plotly calls kept from overlapping)
 * passes `prescaled`: it built the layout at getPlotFontScale() already, so
 * it is returned as it is; and `onRescale`: the slider then asks the module
 * to redraw (through its own queue) instead of re-scaling the live layout.
 * @param {string} plotId
 * @param {object} layout
 * @param {object} [config] the config the module draws with
 * @param {{ prescaled?: boolean, onRescale?: (() => void) | null }} [options]
 */
export function withPlotFontScale(plotId, layout, config = { responsive: true, displayModeBar: false }, { prescaled = false, onRescale = null } = {}) {
  const scale = getPlotFontScale();
  drawn.set(plotId, { scale, config, onRescale });
  mountPlotFontSlider(plotId);
  return prescaled ? layout : scaleLayoutFonts(layout, scale);
}

/** Redraw one chart at the remembered font size: its live layout scaled by
 *  new / drawn size (data untouched). A chart not drawn yet, or no longer on
 *  the page, is left alone (it is drawn at the new size when it next draws). */
export async function rescalePlot(plotId) {
  const was = drawn.get(plotId);
  const el = /** @type {any} */ (document.getElementById(plotId));
  if (!was || !el || !Array.isArray(el.data) || !el.layout) return;
  const scale = getPlotFontScale();
  if (scale === was.scale) return;
  if (was.onRescale) {
    // The module redraws at the new size itself (withPlotFontScale).
    drawn.set(plotId, { ...was, scale });
    was.onRescale();
    return;
  }
  const Plotly = await loadPlotly();
  if (!document.body.contains(el)) return;
  drawn.set(plotId, { ...was, scale });
  await Plotly.react(el, el.data, scaleLayoutFonts(el.layout, scale / was.scale), was.config);
}

function sliderTitle(scale) {
  return `Font size of all plots: tick labels ${tickPxOf(scale)} px (${Math.round(scale * 100)} %), `
    + `the other text in step; remembered. Double-click or ↺ to reset to ${PLOT_TICK_PX.default} px.`;
}

/** Show a scale on one slider group: the slider, the px value, the reset. */
function showScale(group, scale) {
  const px = tickPxOf(scale);
  const input = group.querySelector('input[data-plot-font-scale]');
  if (input) /** @type {HTMLInputElement} */ (input).value = String(px);
  const value = group.querySelector('.plot-font-scale-value');
  if (value) value.textContent = `${px} px`;
  const reset = /** @type {HTMLButtonElement|null} */ (group.querySelector('.plot-font-scale-reset'));
  if (reset) reset.disabled = px === PLOT_TICK_PX.default;
  /** @type {HTMLElement} */ (group).title = sliderTitle(scale);
}

/**
 * Put the font-size slider into the button row of the card holding the
 * chart `plotId`, before its light/dark button (or the first button of the
 * row), once. Cards without such a row get none.
 * @param {string} plotId
 */
export function mountPlotFontSlider(plotId) {
  const el = document.getElementById(plotId);
  const card = el?.closest('.split-item, .trajPlot');
  if (!card) return;
  const anchor = card.querySelector(`[data-split-action="theme"][data-split-item="${CSS.escape(plotId)}"]`)
    ?? card.querySelector('[data-split-action="theme"], .trajPlotThemeBtn')
    ?? card.querySelector('[data-split-action="export"]');
  if (!anchor?.parentElement) return;
  const row = anchor.parentElement;
  if (row.querySelector(`input[data-plot-font-scale="${CSS.escape(plotId)}"]`)) return;
  const group = document.createElement('span');
  group.className = 'plot-font-scale';
  group.setAttribute('role', 'group');
  group.innerHTML = '<span class="plot-font-scale-icon" aria-hidden="true">A</span>';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(PLOT_TICK_PX.min);
  input.max = String(PLOT_TICK_PX.max);
  input.step = '1';
  input.dataset.plotFontScale = plotId;
  input.setAttribute('aria-label', 'Plot font size (tick labels, px)');
  const value = document.createElement('span');
  value.className = 'plot-font-scale-value';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'plot-font-scale-reset';
  reset.title = `Reset the font size of all plots to ${PLOT_TICK_PX.default} px (100 %)`;
  reset.setAttribute('aria-label', 'Reset plot font size');
  group.append(input, value, reset);
  showScale(group, getPlotFontScale());
  row.insertBefore(group, anchor);
}

// One redraw of every chart per frame while a slider is dragged.
let pending = 0;
function scheduleRescaleAll() {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = 0;
    for (const plotId of drawn.keys()) {
      if (!document.getElementById(plotId)) {
        drawn.delete(plotId);
        continue;
      }
      rescalePlot(plotId).catch((error) => console.error('Plot font size change failed:', error));
    }
  });
}

/** Set every chart's font size (a scale: tick px / 11): all sliders show
 *  it, every chart drawn follows. */
export function applyPlotFontScale(value) {
  const scale = setPlotFontScale(value);
  for (const group of document.querySelectorAll('.plot-font-scale')) showScale(group, scale);
  scheduleRescaleAll();
  return scale;
}

// Delegated once: the sliders live in cards that are built, rebuilt and
// moved between docks at any time.
document.addEventListener('input', (e) => {
  const input = e.target;
  if (!(input instanceof HTMLInputElement) || !input.dataset.plotFontScale) return;
  applyPlotFontScale(Number(input.value) / PLOT_FONT_SIZES.tick);
});
document.addEventListener('click', (e) => {
  const reset = e.target instanceof Element ? e.target.closest('.plot-font-scale-reset') : null;
  if (reset) applyPlotFontScale(1);
});
document.addEventListener('dblclick', (e) => {
  const group = e.target instanceof Element ? e.target.closest('.plot-font-scale') : null;
  if (group && !(e.target instanceof Element && e.target.closest('.plot-font-scale-reset'))) applyPlotFontScale(1);
});
