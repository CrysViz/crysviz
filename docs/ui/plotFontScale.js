// Font size of the Plotly charts, one setting per chart: a slider in each
// plot card's button row, next to its light/dark, export and expand buttons,
// scales every font of that chart (axis titles, tick labels, legend, the
// parameter boxes) from 60 % to 250 %. Each chart remembers its own size in
// the panel prefs, keyed by its plot id, across reloads.
//
// The plot modules (EOS, Lattice, Phonon plots, the analysis histograms, the
// Trajectory plot) pass every layout through withPlotFontScale() as they
// draw, so a chart redrawn for any reason keeps its size; the slider
// re-scales the chart as it stands (its live layout, with whatever the
// module relayouted since — bin edges, a cursor — by the ratio of new to
// drawn size; Plotly.react, data untouched), with no help from the module. The slider is added to the card the first time
// its chart draws (mountPlotFontSlider), so cards built later — the Bond
// Length Histogram's one per pair — get one too.

import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { loadPlotly } from '../utils/plotlyLoader.js';

const PREF = 'plotFontScales';
export const PLOT_FONT_SCALE = Object.freeze({ min: 0.6, max: 2.5, step: 0.1, default: 1 });
// Plotly's own base font size, used when a layout leaves it unset.
const PLOTLY_BASE_FONT = 12;

/** @type {Map<string, {scale: number, config: object}>} plot id -> the font
 *  scale it is drawn at, and the config its module draws with */
const drawn = new Map();

function clampScale(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return PLOT_FONT_SCALE.default;
  const stepped = Math.round(v / PLOT_FONT_SCALE.step) * PLOT_FONT_SCALE.step;
  return Math.round(Math.min(PLOT_FONT_SCALE.max, Math.max(PLOT_FONT_SCALE.min, stepped)) * 100) / 100;
}

/** The font scale of the chart with this plot id (1 unless set). */
export function getPlotFontScale(plotId) {
  const stored = getPanelPref(PREF)?.[plotId];
  return stored === undefined ? PLOT_FONT_SCALE.default : clampScale(stored);
}

/** Remember the font scale of one chart (rounded to the slider's step,
 *  clamped to its range); the default is stored as no entry at all. */
export function setPlotFontScale(plotId, scale) {
  const value = clampScale(scale);
  const all = { ...(getPanelPref(PREF) ?? {}) };
  if (value === PLOT_FONT_SCALE.default) delete all[plotId];
  else all[plotId] = value;
  setPanelPref(PREF, all);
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
 * @param {string} plotId
 * @param {object} layout
 * @param {object} [config] the config the module draws with
 */
export function withPlotFontScale(plotId, layout, config = { responsive: true, displayModeBar: false }) {
  const scale = getPlotFontScale(plotId);
  drawn.set(plotId, { scale, config });
  mountPlotFontSlider(plotId);
  return scaleLayoutFonts(layout, scale);
}

/** Redraw one chart at its remembered font size: its live layout scaled by
 *  new / drawn size (data untouched). A chart not drawn yet is left alone. */
export async function rescalePlot(plotId) {
  const was = drawn.get(plotId);
  const el = /** @type {any} */ (document.getElementById(plotId));
  if (!was || !el || !Array.isArray(el.data) || !el.layout) return;
  const scale = getPlotFontScale(plotId);
  if (scale === was.scale) return;
  const Plotly = await loadPlotly();
  if (!document.body.contains(el)) return;
  drawn.set(plotId, { ...was, scale });
  await Plotly.react(el, el.data, scaleLayoutFonts(el.layout, scale / was.scale), was.config);
}

function sliderTitle(scale) {
  return `Font size of this plot: ${Math.round(scale * 100)} % (remembered; double-click to reset)`;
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
  const scale = getPlotFontScale(plotId);
  const label = document.createElement('label');
  label.className = 'plot-font-scale';
  label.title = sliderTitle(scale);
  label.innerHTML = '<span class="plot-font-scale-icon" aria-hidden="true">A</span>';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(PLOT_FONT_SCALE.min);
  input.max = String(PLOT_FONT_SCALE.max);
  input.step = String(PLOT_FONT_SCALE.step);
  input.value = String(scale);
  input.dataset.plotFontScale = plotId;
  input.setAttribute('aria-label', 'Plot font size');
  label.appendChild(input);
  row.insertBefore(label, anchor);
}

// One redraw per frame while the slider is dragged.
const pending = new Map();
function scheduleRescale(plotId) {
  if (pending.has(plotId)) return;
  pending.set(plotId, requestAnimationFrame(() => {
    pending.delete(plotId);
    rescalePlot(plotId).catch((error) => console.error('Plot font size change failed:', error));
  }));
}

function applyFromSlider(input, value) {
  const plotId = input.dataset.plotFontScale;
  const scale = setPlotFontScale(plotId, value);
  input.value = String(scale);
  const label = input.closest('.plot-font-scale');
  if (label) label.title = sliderTitle(scale);
  scheduleRescale(plotId);
}

// Delegated once: the sliders live in cards that are built, rebuilt and
// moved between docks at any time.
document.addEventListener('input', (e) => {
  const input = e.target;
  if (!(input instanceof HTMLInputElement) || !input.dataset.plotFontScale) return;
  applyFromSlider(input, input.value);
});
document.addEventListener('dblclick', (e) => {
  const label = e.target instanceof Element ? e.target.closest('.plot-font-scale') : null;
  const input = label?.querySelector('input[data-plot-font-scale]');
  if (input instanceof HTMLInputElement) applyFromSlider(input, PLOT_FONT_SCALE.default);
});
