// The legend of the symmetry elements: a small box over the scene listing the
// symbols drawn, each with its glyph and a few words, for figures. The
// Symmetry card's "Legend in images and videos" option switches it on.
//
// It is a scene widget on ui/ColorBarDrag.js, like the Composition Display
// legend (ui/CompositionLegendWidget.js): you see it where it will be, drag
// it where it should sit, and every export draws it from there - PNG and SVG
// (drawSymmetryLegend, called by render/ImageExportModule.js's
// drawExportOverlays and render/SvgExportModule.js) and the videos, which
// composite their frames through drawExportOverlays. Dragging it off the
// scene puts it away and switches the option off.
//
// And like that legend it resizes from its corner handle - the drag scales
// everything in it, text, glyphs and gaps, through --legend-scale
// (ui/LegendWidgetControls.js) - and a long press opens its menu: transparent
// background, reset size, reset position, lock, close. Size and place are
// kept for the session, through a structure switch or the option going off
// and on; the transparent background is remembered. The exports draw it from
// its boxes on screen, so at the size and place it has there.
//
// It lists only what is drawn: a family switched off, a chip off or "Show
// only checked" takes symbols off it (SYMMETRY_SYMBOLS_DRAWN_EVENT), and
// with nothing drawn there is no legend. The glyphs and words come from
// render/symmetrySymbols.js, the same definitions the scene and the card's
// key use; in a trigonal or hexagonal group (No. 143-194) the words for a
// and b are those of the orthohexagonal letters (symbolMeaning's
// `hexagonal`), as the card's key says them.

import { makeColorBarDraggable } from './ColorBarDrag.js';
import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { wireLongPress } from '../utils/index.js';
import {
  buildLegendMenu, createLegendResizeFrame, trackContrastColor, wireLegendResize,
} from './LegendWidgetControls.js';
import {
  drawnSymmetrySymbols, symmetryElementsModel, symmetryTintColor, SYMMETRY_SYMBOLS_DRAWN_EVENT,
} from '../render/SymmetryElementsModule.js';
import {
  GLYPH_HALF, shapePolygons, subscriptScrews, symbolGlyph, symbolGlyphSvg, symbolLabel, symbolMeaning,
} from '../render/symmetrySymbols.js';
import { computeContentScreenBox } from '../render/ImageExportModule.js';

const FLOATING_ID = 'symmetryLegendFloating';
const PREF = 'symmetryLegendInExports';
const TRANSPARENT_PREF = 'symmetryLegendTransparent';

/** The legend's --legend-scale when it first opens, and its bounds. */
const DEFAULT_SCALE = 1;
const MIN_SCALE = 0.6;
const MAX_SCALE = 4;

/** Fired when the widget switches the option itself (dragged off the scene). */
export const SYMMETRY_LEGEND_EVENT = 'crysviz:symmetry-legend-changed';

/** Gap kept from #view's edges when the legend first appears. */
const FIRST_INSET = 14;

/** Stroke closing the seams between the convex pieces of a glyph's shape in an export, in output pixels. */
const SEAM_PX = 0.6;

/** Space groups 143-194 are trigonal and hexagonal: their a and b glides read in the orthohexagonal cell. */
function isHexagonalGroup(number) {
  return Number(number) >= 143 && Number(number) <= 194;
}

/** @type {{wrapper: HTMLElement, body: HTMLElement, title: HTMLElement, list: HTMLElement,
 *   drag: ReturnType<typeof makeColorBarDraggable>, destroy: () => void} | null} */
let widget = null;

/** Where it was put, so switching it off and on (or a structure switch) keeps the place. */
let lastAnchor = null;

/** Its scale, kept the same way (null: DEFAULT_SCALE). */
/** @type {number | null} */
let legendScale = null;

/** Locked from its menu: no drag, no resize. For the session. */
let legendLocked = false;

/** The scale it is drawn at (its resize handle), for the tests. */
export function symmetryLegendScale() {
  return legendScale ?? DEFAULT_SCALE;
}

/** What the last export drew, for the tests. */
let lastExport = { rows: 0, symbols: /** @type {string[]} */ ([]) };

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Whether the option is on (it is remembered). */
export function isSymmetryLegendEnabled() {
  return !!getPanelPref(PREF);
}

/** The card's checkbox. */
export function setSymmetryLegendEnabled(on) {
  setPanelPref(PREF, !!on);
  syncSymmetryLegend();
}

/** Whether the legend is on the scene right now. */
export function isSymmetryLegendShown() {
  return !!widget;
}

/** What the last export drew: rows and their symbols. */
export function lastSymmetryLegendExport() {
  return { ...lastExport, symbols: [...lastExport.symbols] };
}

/** Show, refill or put away the legend for what is drawn now. */
export function syncSymmetryLegend() {
  const symbols = isSymmetryLegendEnabled() ? drawnSymmetrySymbols() : [];
  if (!symbols.length) {
    closeLegend();
    return;
  }
  if (widget) {
    fill(symbols);
    widget.drag.reapplyAnchor();
  } else {
    openLegend(symbols);
  }
}

function fill(symbols) {
  if (!widget) return;
  const model = symmetryElementsModel();
  widget.title.textContent = model?.info?.hm ? `Symmetry elements, ${subscriptScrews(model.info.hm)}` : 'Symmetry elements';
  const context = { hexagonal: isHexagonalGroup(model?.info?.number) };
  widget.list.innerHTML = symbols.map((symbol) => {
    const meaning = symbolMeaning(symbol, context);
    if (!meaning) return '';
    return `<div class="symel-legend-row" data-symbol="${escapeHtml(symbol)}" title="${escapeHtml(meaning.line)}">`
      + `${symbolGlyphSvg(symbol, { className: 'sym-glyph symel-legend-glyph', size: 24 })}`
      + `<span class="symel-legend-symbol">${escapeHtml(meaning.label)}</span>`
      + `<span class="symel-legend-text">${escapeHtml(meaning.short)}</span></div>`;
  }).join('');
}

/** Strip (or restore) the legend's own surface: glyphs and text over the scene. */
function applyTransparent(on) {
  setPanelPref(TRANSPARENT_PREF, !!on);
  widget?.wrapper.classList.toggle('symel-legend-transparent', !!on);
}

/** Its first place: against the right or left edge of #view, clear of what is there. */
function placeFresh(drag, wrapper) {
  // Float first (so it has its real size), then move it somewhere free.
  drag.floatAt(window.innerWidth, window.innerHeight);
  const [left, top] = freePlace(wrapper);
  drag.floatAt(left, top);
}

function openLegend(symbols) {
  const wrapper = document.createElement('div');
  wrapper.className = 'symel-legend-widget';
  const body = document.createElement('div');
  body.className = 'symel-legend-body';
  body.title = 'Drag to place it in the picture, its corner to resize it; long-press for options. '
    + 'Drag it off the scene to remove it';
  body.style.setProperty('--legend-scale', String(legendScale ?? DEFAULT_SCALE));
  const title = document.createElement('div');
  title.className = 'symel-legend-title';
  const list = document.createElement('div');
  list.className = 'symel-legend-list';
  body.append(title, list);

  let abortInteractions = () => {};
  const menu = buildLegendMenu({ beforeOpen: () => syncLock() });
  const { frame: resizeFrame, handle: resizeHandle } = createLegendResizeFrame();
  wrapper.append(menu.menuWrap, body, resizeFrame);
  // ColorBarDrag puts the widget back into its parent on a drop outside the
  // scene; an own detached host, since that drop means "put it away".
  const host = document.createElement('div');
  host.appendChild(wrapper);

  const putAway = () => {
    closeLegend();
    setPanelPref(PREF, false);
    document.dispatchEvent(new CustomEvent(SYMMETRY_LEGEND_EVENT));
  };
  const drag = makeColorBarDraggable(wrapper, FLOATING_ID, {
    gripParent: null,
    extraHandles: [body],
    isLocked: () => legendLocked,
    onFloatChange: (floating) => {
      if (!floating) {
        putAway();
        return;
      }
      // beginFloating() pins the measured width; the legend shrink-wraps
      // its rows instead, which change with every chip and every resize.
      wrapper.style.width = '';
    },
  });

  menu.item('Transparent background', () => applyTransparent(!getPanelPref(TRANSPARENT_PREF)));
  menu.item('Reset size', () => {
    legendScale = DEFAULT_SCALE;
    body.style.setProperty('--legend-scale', String(DEFAULT_SCALE));
    drag.recaptureAnchor();
  });
  menu.item('Reset position', () => {
    lastAnchor = null;
    placeFresh(drag, wrapper);
  });
  const lockItem = menu.item('Lock', () => {
    legendLocked = !legendLocked;
    abortInteractions();
    syncLock();
  });
  menu.item('Close', putAway);
  function syncLock() {
    lockItem.textContent = legendLocked ? 'Unlock' : 'Lock';
    lockItem.classList.toggle('cv-colorbar-menu-item-active', legendLocked);
    wrapper.classList.toggle('cv-colorbar-locked', legendLocked);
  }

  const resize = wireLegendResize(resizeHandle, body, {
    min: MIN_SCALE,
    max: MAX_SCALE,
    onScale: (scale) => { legendScale = scale; },
    onEnd: () => drag.recaptureAnchor(),
    isLocked: () => legendLocked,
  });
  abortInteractions = () => {
    drag.abortAll?.();
    resize.abortPointer();
  };
  const disposeLongPress = wireLongPress(wrapper, ({ clientX, clientY }) => menu.openAt(clientX, clientY), {
    ignoreSelector: '.cv-colorbar-resize-handle',
    onFire: ({ pointerId }) => {
      drag.abortPointer(pointerId);
      resize.abortPointer(pointerId);
    },
  });
  // Transparent, the text reads against the scene: the colour bars' contrast colour.
  const stopContrast = trackContrastColor(wrapper);

  widget = {
    wrapper,
    body,
    title,
    list,
    drag,
    destroy() {
      stopContrast();
      disposeLongPress();
      menu.dispose();
      drag.destroy();
      wrapper.remove();
      host.remove();
    },
  };
  syncLock();
  if (getPanelPref(TRANSPARENT_PREF)) applyTransparent(true);
  fill(symbols);
  if (lastAnchor) drag.floatAtAnchor(lastAnchor);
  else placeFresh(drag, wrapper);
}

function closeLegend() {
  if (!widget) return;
  lastAnchor = widget.drag.getAnchor() ?? lastAnchor;
  const dying = widget;
  widget = null; // before destroy(): a dock-back would re-enter here
  dying.destroy();
}

/**
 * Where the legend first goes: against the right or left edge of #view, at a
 * height clear of what else is there - the structure, the toolbars and
 * windows over the scene, the gizmo, the colour bars and the composition
 * legend - the bottom right when nothing is in the way.
 * @returns {[number, number]} left, top in page pixels
 */
function freePlace(wrapper) {
  const view = document.getElementById('view')?.getBoundingClientRect();
  const w = wrapper.offsetWidth;
  const h = wrapper.offsetHeight;
  if (!view) return [0, 0];
  const pad = 6;
  /** @type {Array<{left: number, top: number, right: number, bottom: number}>} */
  const obstacles = [];
  const structure = computeContentScreenBox({ structureOnly: true });
  if (structure) {
    obstacles.push({
      left: view.left + structure.left, top: view.top + structure.top,
      right: view.left + structure.left + structure.width, bottom: view.top + structure.top + structure.height,
    });
  }
  const selectors = ['#axesGizmo', '#axesLegend', '.cv-colorbar-floating', '#measurementTools', '#cameraTools',
    '.cv-panel', '#structureInfoContent'];
  for (const el of document.querySelectorAll(selectors.join(','))) {
    if (el === wrapper || !(el instanceof HTMLElement) || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) obstacles.push(r);
  }
  const inset = FIRST_INSET;
  const lefts = [view.right - w - inset, view.left + inset];
  const tops = new Set([view.bottom - h - inset, view.top + inset]);
  for (const r of obstacles) {
    tops.add(r.bottom + inset);
    tops.add(r.top - h - inset);
  }
  const overlap = (left, top) => obstacles.reduce((sum, r) => {
    const x = Math.max(0, Math.min(left + w, r.right + pad) - Math.max(left, r.left - pad));
    const y = Math.max(0, Math.min(top + h, r.bottom + pad) - Math.max(top, r.top - pad));
    return sum + x * y;
  }, 0);
  /** @type {[number, number]} */
  let best = [lefts[0], view.bottom - h - inset];
  let bestScore = Infinity;
  for (const left of lefts) {
    for (const top of tops) {
      if (top < view.top + inset - 1e-6 || top + h > view.bottom - inset + 1e-6) continue;
      // Clear of everything first; then the nearer the bottom right, the better.
      const score = overlap(left, top) + 1e-3 * (Math.abs(view.right - (left + w)) + Math.abs(view.bottom - (top + h)));
      if (score < bestScore) { best = [left, top]; bestScore = score; }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** A CSS colour at an alpha, for a translucent plane face. */
function withAlpha(color, alpha) {
  const hex = String(color).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = String(color).match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  return rgb ? `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})` : color;
}

/** One glyph into an output box, from the same shapes as the scene. */
function drawGlyph(painter, symbol, out) {
  const glyph = symbolGlyph(symbol);
  if (!glyph) return;
  const scale = Math.min(out.width, out.height) / (2 * GLYPH_HALF);
  const cx = out.x + out.width / 2;
  const cy = out.y + out.height / 2;
  const at = (poly) => poly.map(([x, y]) => ({ x: cx + x * scale, y: cy - y * scale }));
  const color = symmetryTintColor(glyph.tint);
  const label = `${symbolLabel(symbol)} symbol`;
  for (const face of glyph.faces) painter.polygon(at(face), { fill: withAlpha(color, glyph.faceAlpha), label });
  // A shape with a hole (a -3's triangle, a -4's open square) in convex
  // pieces, each edged in its own colour so no seam shows between them.
  for (const shape of glyph.shapes) {
    for (const poly of shapePolygons(shape)) {
      painter.polygon(at(poly), { fill: color, stroke: color, lineWidth: SEAM_PX, label });
    }
  }
  for (const poly of glyph.polygons) painter.polygon(at(poly), { fill: color, label });
  for (const c of glyph.circles) {
    const x = cx + c.x * scale;
    const y = cy - c.y * scale;
    // An open circle (a centre of symmetry) is a stroke along its middle.
    if (c.inner) painter.circle(x, y, ((c.r + c.inner) / 2) * scale, { stroke: color, lineWidth: (c.r - c.inner) * scale, label });
    else painter.circle(x, y, c.r * scale, { fill: color, label });
  }
}

/** Text of an element of the legend, at its own on-screen box and computed font. */
function drawText(painter, el, toOutput, pxScale) {
  const text = (el.textContent || '').trim();
  if (!text) return;
  const out = toOutput(el.getBoundingClientRect());
  if (!out) return;
  const cs = window.getComputedStyle(el);
  painter.text(text, out.x, out.y + out.height / 2, {
    fontPx: (parseFloat(cs.fontSize) || 12) * pxScale,
    weight: cs.fontWeight,
    family: cs.fontFamily,
    align: 'left',
    baseline: 'middle',
    fill: cs.color,
    label: text,
  });
}

/**
 * Draw the legend into an export, where it sits on the scene. `toOutput`
 * maps an on-screen rect to the output's pixels (null when it falls outside
 * the picture) - the same crop mapping as every other overlay. Drawn from the
 * live widget's boxes, as the Composition Display legend is, with the glyphs
 * redrawn as shapes (vector in an SVG).
 * @param painter a painter of render/exportPainters.js (pixels or SVG elements)
 * @param {(rect: DOMRect) => ({x: number, y: number, width: number, height: number} | null)} toOutput
 */
export function drawSymmetryLegend(painter, toOutput) {
  lastExport = { rows: 0, symbols: [] };
  if (!widget || !widget.wrapper.classList.contains('cv-colorbar-floating')) return;
  const rows = [...widget.list.querySelectorAll('.symel-legend-row')];
  if (!rows.length) return;
  const bodyRect = widget.body.getBoundingClientRect();
  const bodyOut = toOutput(bodyRect);
  if (!bodyOut) return;
  const pxScale = bodyRect.width > 0 ? bodyOut.width / bodyRect.width : 1;

  const bs = window.getComputedStyle(widget.body);
  const surface = bs.backgroundColor;
  if (surface && surface !== 'transparent' && !surface.startsWith('rgba(0, 0, 0, 0)')) {
    // Flat: a 2D canvas has no backdrop-filter.
    const border = parseFloat(bs.borderTopWidth) || 0;
    painter.roundRect(bodyOut.x, bodyOut.y, bodyOut.width, bodyOut.height,
      (parseFloat(bs.borderTopLeftRadius) || 0) * pxScale, {
        fill: surface,
        stroke: border > 0 ? bs.borderTopColor : null,
        lineWidth: border * pxScale,
        label: 'Symmetry legend panel',
      });
  }
  drawText(painter, widget.title, toOutput, pxScale);
  for (const row of rows) {
    const symbol = row.dataset.symbol ?? '';
    const glyph = row.querySelector('svg');
    const out = glyph ? toOutput(glyph.getBoundingClientRect()) : null;
    if (out) drawGlyph(painter, symbol, out);
    for (const el of row.querySelectorAll('.symel-legend-symbol, .symel-legend-text')) {
      drawText(painter, el, toOutput, pxScale);
    }
    lastExport.rows += 1;
    lastExport.symbols.push(symbol);
  }
}

document.addEventListener(SYMMETRY_SYMBOLS_DRAWN_EVENT, () => syncSymmetryLegend());
