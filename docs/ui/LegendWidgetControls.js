// LegendWidgetControls.js
//
// What a legend scene widget has besides its rows, shared by the Composition
// Display legend (CompositionLegendWidget.js) and the symmetry legend
// (SymmetryLegendWidget.js), which both float on ui/ColorBarDrag.js like the
// colour bars and wear their menu and resize classes (styles/toggle_styles.css):
//
//   buildLegendMenu        the long-press dropdown (cv-colorbar-menu), closed by
//                          an outside press, a click elsewhere or Escape
//   createLegendResizeFrame the hover-revealed frame and corner handle
//   wireLegendResize       the handle's drag: it sets --legend-scale on the box,
//                          which every row dimension is a multiple of, so the
//                          whole legend - text, glyphs, gaps - scales as one and
//                          the box stays exactly what its rows need
//   trackContrastColor     the contrast-safe colour the floating colour bars
//                          paint their ticks in, for text that reads against
//                          the scene (a transparent legend)
//
// The long press itself is utils/LongPress.js (wireLongPress).

import { currentContrastColor } from './ColorBarWidget.js';

/** The box's current --legend-scale (1 when unset). */
export function legendScaleOf(body) {
  const v = parseFloat(getComputedStyle(body).getPropertyValue('--legend-scale'));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/**
 * The long-press menu. Add entries with item(); openAt() shows it at a point,
 * kept inside #view.
 * @param {{beforeOpen?: () => void}} [options] beforeOpen: refresh the
 *   entries' state (a Lock/Unlock label) just before the menu shows
 */
export function buildLegendMenu({ beforeOpen } = {}) {
  const menuWrap = document.createElement('div');
  menuWrap.className = 'cv-colorbar-menu-host';
  const menu = document.createElement('div');
  menu.className = 'cv-colorbar-menu';
  const close = () => menu.classList.remove('cv-colorbar-menu-open');

  /** @param {string} text @param {() => void} onSelect */
  const item = (text, onSelect) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cv-colorbar-menu-item';
    button.textContent = text;
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      close();
      onSelect();
    });
    menu.appendChild(button);
    return button;
  };

  menuWrap.addEventListener('pointerdown', (event) => event.stopPropagation());
  const onOutside = (event) => {
    if (!menu.classList.contains('cv-colorbar-menu-open')) return;
    if (!menuWrap.contains(/** @type {Node} */ (event.target))) close();
  };
  const onEscape = (event) => { if (event.key === 'Escape') close(); };
  document.addEventListener('pointerdown', onOutside);
  document.addEventListener('click', onOutside);
  document.addEventListener('keydown', onEscape);

  menuWrap.append(menu);
  return {
    menuWrap,
    menu,
    item,
    /** @param {number} x @param {number} y */
    openAt(x, y) {
      beforeOpen?.();
      menu.classList.add('cv-colorbar-menu-open');
      const view = document.getElementById('view')?.getBoundingClientRect();
      const rect = menu.getBoundingClientRect();
      const left = view ? Math.min(Math.max(x, view.left + 4), view.right - rect.width - 4) : x;
      const top = view ? Math.min(Math.max(y, view.top + 4), view.bottom - rect.height - 4) : y;
      menuWrap.style.left = `${left}px`;
      menuWrap.style.top = `${top}px`;
    },
    close,
    dispose() {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('click', onOutside);
      document.removeEventListener('keydown', onEscape);
    },
  };
}

/** The resize frame around the box and its bottom-right handle. */
export function createLegendResizeFrame() {
  const frame = document.createElement('div');
  frame.className = 'cv-colorbar-resize-frame';
  const handle = document.createElement('div');
  handle.className = 'cv-colorbar-resize-handle cv-colorbar-resize-handle-se';
  handle.title = 'Drag to resize';
  frame.appendChild(handle);
  return { frame, handle };
}

/**
 * Resize, mirroring ColorBarWidget's handle: one axis, like the bar's own
 * length drag. What the drag actually sets is --legend-scale - the box itself
 * is never sized, it is always exactly what the rows need. Sizing the BOX
 * instead (the obvious reading of a resize handle) left a legend of two short
 * symbols sitting in a wide empty rectangle, and could be dragged smaller than
 * its own text, which only cropped it.
 *
 * The anchor is deliberately NOT re-derived mid-drag: with the legend parked
 * nearer #view's right edge the anchor is a right-edge offset, and re-deriving
 * from it holds that edge still, so the box grew leftwards out from under the
 * cursor. The wrapper's inline left/top already pin its top-left corner, so
 * growing does the expected thing; `onEnd` re-takes the anchor on release.
 *
 * @param {HTMLElement} handle
 * @param {HTMLElement} body the box whose --legend-scale the drag sets
 * @param {{min: number, max: number, onScale?: (scale: number) => void,
 *   onFrame?: () => void, onEnd?: () => void, isLocked?: () => boolean}} options
 *   onScale: every new scale (to remember it); onFrame: at most once per
 *   animation frame while dragging (repaint what does not scale by CSS);
 *   onEnd: on release
 * @returns {{abortPointer: (pointerId?: number) => void}}
 */
export function wireLegendResize(handle, body, { min, max, onScale, onFrame, onEnd, isLocked = () => false }) {
  const clamp = (scale) => Math.min(max, Math.max(min, scale));
  let activeAbort = null;
  handle.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isLocked()) return;
    e.preventDefault();
    e.stopPropagation(); // never let this reach the wrapper's drag handles
    try { handle.setPointerCapture(e.pointerId); } catch { /* synthetic events cannot capture */ }
    const startX = e.clientX;
    const startScale = legendScaleOf(body);
    const startW = body.offsetWidth || 1;
    let raf = 0;
    let finished = false;

    const onMove = (mv) => {
      if (isLocked()) {
        abort(mv.pointerId);
        return;
      }
      // Proportional to the box's own width, so the far edge tracks the
      // cursor however large the legend already is.
      const scale = clamp(startScale * ((startW + mv.clientX - startX) / startW));
      body.style.setProperty('--legend-scale', String(scale));
      onScale?.(scale);
      if (onFrame) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(onFrame);
      }
    };
    const cleanup = () => {
      if (finished) return;
      finished = true;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      cancelAnimationFrame(raf);
      try { handle.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      if (activeAbort === abort) activeAbort = null;
    };
    const onUp = () => {
      cleanup();
      onEnd?.();
    };
    const abort = (pointerId) => {
      if (pointerId !== undefined && pointerId !== e.pointerId) return;
      if (finished) return;
      cleanup();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    activeAbort = abort;
  });
  return { abortPointer: (pointerId) => activeAbort?.(pointerId) };
}

/**
 * Keep `wrapper`'s colour at the contrast-safe value the floating colour bars
 * paint their ticks in (ColorBarWidget's currentContrastColor, tracking the
 * live scene background - theme switch, colour-picker drag, auto day/night,
 * none of which broadcast a change, hence the poll). The resize frame and
 * handle are currentColor, so they read against the scene wherever the legend
 * is parked, and so does any text that takes it. Returns the stop function.
 * @param {HTMLElement} wrapper
 */
export function trackContrastColor(wrapper) {
  let raf = 0;
  const tick = () => {
    wrapper.style.color = currentContrastColor() || '';
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => cancelAnimationFrame(raf);
}
