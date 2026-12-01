// Composition Display: a movable legend mapping each atom colour in the scene
// to its element — one row per distinct site kind, a 3D sphere swatch plus a
// label — and, chosen in its long-press menu (Show…: Atoms / Polyhedra /
// Both), each polyhedron colour to its polyhedron: one row per kind and
// drawn colour, with a flat symbol of the shape (ui/PolyhedronSymbol.js; no
// atoms, which at legend size only blur the shape). Under Colour by ▸
// Sublattice the polyhedron rows are the sublattices (La 1, La 2, …). Meant to be dropped next to the structure for figure-making, so the
// swatches don't approximate the atoms: they are rendered with the SAME
// material factory (MaterialStyles.createStyledMaterial + getAtomVisSettings),
// lighting rig and renderer colour pipeline as the main view (the
// PolyhedronMiniRenderer precedent), and a disordered site's swatch is built
// from wedgeDataForAtom's own slots — the exact colours and occupancy
// fractions the wedge shader draws — with the fractions written under the
// label.
//
// It is a SCENE WIDGET, not a panel window: the same float/dock/resize
// machinery the colour bars use (ui/ColorBarDrag.js), so it drags around the
// view anchored to #view's edges, survives the view resizing under it, and
// uses a long-press menu plus corner resize handle. Dragging
// it off the scene puts it away; ❖ in the Structure Info header brings it
// back. It was a PanelWindow before — a title bar and a dock slot are chrome
// for a thing that only ever wants to sit over the structure.
//
// Figure-making affordances: every label is contenteditable (edits survive
// refreshes for the session), the box resizes from its corner and its contents
// scale with the width, and the long-press menu offers a transparent mode that strips
// the surface so only swatches and text overlay the scene.
//
// One shared offscreen WebGL renderer paints every swatch and each row keeps
// only a 2D canvas copy: N rows cost one GL context, torn down when the legend
// closes. Rows refresh on 'crysviz:colors-changed' / 'crysviz:atoms-changed'
// (recolours, occupancy edits, render-style switches) and on the Structure
// Info panel's own re-render (refreshCompositionLegend), so a structure switch
// rebuilds them.

import * as THREE from '../external/three/three.module.js';
import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { makeColorBarDraggable } from './ColorBarDrag.js';
import { wireLongPress } from '../utils/index.js';
import {
  buildLegendMenu, createLegendResizeFrame, legendScaleOf, trackContrastColor, wireLegendResize,
} from './LegendWidgetControls.js';
import { createStyledMaterial } from '../render/MaterialStyles.js';
import { getAtomVisSettings } from '../defaults/color_texture_defaults.js';
import { wedgeDataForAtom } from '../render/WedgeAtoms.js';
import { fileBrowser, general } from '../state/store.js';
import { polyhedraTable, POLYHEDRA_SHOWN_COLORS } from '../render/PolyhedraModule.js';
import { polyhedraSublatticeInfo } from '../render/PolyhedraFrameModule.js';
import { getPolyhedraProperty } from '../model/polyhedraProperties.js';
import { polyhedronSymbolShape, drawPolyhedronSymbol, drawPolyhedronSymbolStrip, OCTAHEDRON_POINTS } from './PolyhedronSymbol.js';

const FLOATING_ID = 'compositionLegendFloating';
const SWATCH_PX = 30;   // on-screen swatch size at scale 1
const RENDER_PX = 256;  // offscreen render size — headroom for scaled-up boxes
const MAX_RENDER_PX = 1024; // ceiling when the PNG export asks for more
// Opens legible at figure size rather than at whatever is smallest — the
// legend is meant to be read next to the structure, and it's easier to drag
// smaller than to notice it could be bigger.
const DEFAULT_SCALE = 1.5;
const MIN_SCALE = 0.6;
const MAX_SCALE = 5;

// ---- shared swatch renderer -------------------------------------------------

/** @type {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: number } | null} */
let gl = null;

/** How each live swatch canvas is painted (a sphere, or a polyhedron
 *  symbol), so the PNG export can repaint it at the output's resolution
 *  instead of upscaling a 30px swatch. */
/** @type {WeakMap<HTMLCanvasElement, (canvas: HTMLCanvasElement) => void>} */
const swatchPainters = new WeakMap();

/** Paint a swatch canvas and remember how, for the export's repaint. */
function paintSwatch(canvas, painter) {
  swatchPainters.set(canvas, painter);
  painter(canvas);
}

/** The one offscreen renderer, grown (never shrunk) to whatever the largest
 *  swatch asked for — the PNG export repaints at its own output resolution,
 *  which is normally well past RENDER_PX. */
function ensureGL(px = RENDER_PX) {
  if (gl) {
    const want = Math.min(MAX_RENDER_PX, Math.max(RENDER_PX, Math.ceil(px)));
    if (want > gl.size) {
      gl.renderer.setSize(want, want, false);
      gl.size = want;
    }
    return gl;
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
  camera.position.set(0, 0, 4.2);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  // Same colour pipeline as the main viewer — without it the swatches read
  // flat next to the scene even with identical materials (see the same note
  // in PolyhedronMiniRenderer.js).
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const size = Math.min(MAX_RENDER_PX, Math.max(RENDER_PX, Math.ceil(px)));
  renderer.setSize(size, size, false);

  // Main-view lighting rig: soft ambient fill + one strong key light parked
  // upper-front-right of the camera (static here — the swatch never orbits).
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const keyLight = new THREE.DirectionalLight(0xffffff, 5.0);
  keyLight.position.copy(camera.position).add(new THREE.Vector3(3, 4, 3));
  scene.add(keyLight);
  scene.add(keyLight.target);

  gl = { renderer, scene, camera, size };
  return gl;
}

function disposeGL() {
  if (!gl) return;
  gl.renderer.dispose();
  gl = null;
}

/**
 * Paint a sphere swatch into `canvas`. Multiple slices become longitude
 * wedges (SphereGeometry phiStart/phiLength); together they always span the
 * full sphere, so there are no open shells to see into.
 * @param {HTMLCanvasElement} canvas
 * @param {Array<{color: number, fraction: number}>} slices
 */
function renderSwatchInto(canvas, slices) {
  const { renderer, scene, camera } = ensureGL(canvas.width);
  const group = new THREE.Group();
  let phi = 0;
  for (const s of slices) {
    const span = Math.max(s.fraction, 0.002) * Math.PI * 2;
    const geometry = new THREE.SphereGeometry(1, 48, 32, phi, span);
    const material = createStyledMaterial({ ...getAtomVisSettings(1.0), color: s.color });
    group.add(new THREE.Mesh(geometry, material));
    phi += span;
  }
  // Pole at the camera: the wedges become a pie around the view axis, the
  // same camera-facing split the scene's wedge shader draws (WedgeAtoms.js),
  // so every slice shows at its true share. The wedges used to run around
  // the vertical axis instead, and only the front half of those faces the
  // camera — a third or fourth species sat on the hidden back half, and a
  // (Sn, Li, Mg) site read as Sn/Li only. Tilting the +Y pole onto +Z sends
  // phi = 0 to 9 o'clock and runs phi counter-clockwise on screen: exactly
  // the shader's (atan(y, x) + π) / 2π, so the slices also sit where they
  // sit on the atoms.
  group.rotation.x = Math.PI / 2;
  scene.add(group);
  renderer.render(scene, camera);

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);

  scene.remove(group);
  for (const mesh of group.children) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}

/**
 * Repaint every swatch with a `px`-square backing store, for the PNG export
 * (render/ImageExportModule.js), and return a restore(). Only the backing
 * store changes — CSS fixes the displayed size — so nothing moves on screen;
 * without it a figure exported at 4K gets the 30px on-screen sphere upscaled.
 * @param {number} px
 * @returns {() => void}
 */
export function repaintSwatchesForExport(px) {
  /** @type {Array<{canvas: HTMLCanvasElement, w: number, h: number}>} */
  const previous = [];
  const size = Math.min(MAX_RENDER_PX, Math.max(8, Math.round(px)));
  for (const canvas of document.querySelectorAll('.comp-legend-swatch')) {
    const el = /** @type {HTMLCanvasElement} */ (canvas);
    const painter = swatchPainters.get(el);
    if (!painter || el.width >= size) continue;
    previous.push({ canvas: el, w: el.width, h: el.height });
    el.width = size;
    el.height = size;
    painter(el);
  }
  return () => {
    for (const { canvas, w, h } of previous) {
      canvas.width = w;
      canvas.height = h;
      swatchPainters.get(canvas)?.(canvas);
    }
  };
}

// ---- legend data ------------------------------------------------------------

/**
 * One entry per distinct site kind: ordered elements keyed by element+colour
 * (a custom-recoloured element gets its own row), disordered sites keyed by
 * their full slice signature so two different (K,Na) splits stay two rows.
 * @returns {Array<{key: string, label: string, sub: string | null, slices: Array<{color: number, fraction: number}>}>}
 */
function collectEntries(structure) {
  const entries = new Map();
  const atoms = structure?.atoms ?? [];
  const elements = structure?.elements ?? [];
  for (let i = 0; i < atoms.length; i++) {
    const atom = atoms[i];
    const wedge = wedgeDataForAtom(atom);
    if (wedge?.slots?.length) {
      const total = wedge.slots.reduce((sum, s) => sum + s.occupancy, 0) || 1;
      const slices = wedge.slots.map((s) => ({
        color: s.color,
        fraction: s.occupancy / total,
        element: s.element,
      }));
      const key = `site:${slices.map((s) => `${s.element}:${s.fraction.toFixed(3)}:${s.color}`).join('|')}`;
      if (!entries.has(key)) {
        entries.set(key, {
          key,
          label: `(${slices.map((s) => s.element).join(', ')})`,
          sub: slices.map((s) => `${s.element} ${(s.fraction * 100).toFixed(0)}%`).join(' · '),
          slices,
        });
      }
    } else {
      const el = elements[i] ?? atom?.species?.[0]?.element ?? '?';
      const color = typeof atom?.getColor === 'function' ? atom.getColor() : 0x808080;
      const key = `el:${el}:${color}`;
      if (!entries.has(key)) {
        // Just the symbol: a figure legend reads "Si", not "Si Atom" — and
        // the label is editable if a caption wants more than that.
        entries.set(key, { key, label: el, sub: null, slices: [{ color, fraction: 1 }] });
      }
    }
  }
  return [...entries.values()];
}

// The symbol colour while a property's colour map colours the polyhedra:
// they have no one colour then (the colour bar is their legend).
const POLY_SYMBOL_NEUTRAL = '#9AA4AE';

const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
/** A formula's counts as subscripts (SN6 → SN₆, LaH32 → LaH₃₂): digits right
 *  after a letter or bracket only, so "La 1" and "CN 32" stay. Unicode
 *  subscripts, not markup: the labels are plain editable text, and the
 *  image export draws them as they read. */
export function formulaSubscripts(text) {
  return String(text).replace(/([A-Za-z)\]])(\d+)/g, (_, a, d) => a + [...d].map((c) => SUBSCRIPT_DIGITS[Number(c)]).join(''));
}

/** Which rows the legend shows: 'atoms' | 'polyhedra' | 'both'. */
function legendContent() {
  const v = getPanelPref('legendContent');
  return v === 'polyhedra' || v === 'both' ? v : 'atoms';
}

/**
 * One entry per polyhedron kind (category) and drawn colour, from the drawn
 * polyhedra table: what is on screen, Colour by included. Under Sublattice
 * the entries are named by sublattice (La 1, La 2, …; light rest sublattices
 * drawn alike share a row), the category below. Hidden polyhedra (category
 * off, cut away) are left out.
 * @returns {Array<{key: string, kind: 'polyhedron', label: string, sub: string | null,
 *   hex: string, alpha: number, points: Array<[number, number, number]>, order: number}>}
 */
function collectPolyhedraEntries(structure) {
  const table = polyhedraTable();
  if (!table || general.showPolyhedra === false) return [];
  const polys = (table.topo?.model ?? structure?.polyhedra)?.polyhedra ?? [];
  const sub = polyhedraSublatticeInfo();
  const subColour = sub ? table.topo?.sublattice?.colour : null;
  const subRest = sub?.picking ? table.topo?.sublattice?.rest : null;
  /** @type {string[]} */
  const names = [];
  if (sub) {
    const perKind = new Map();
    for (const c of sub.colours) {
      const k = (perKind.get(c.kind) ?? 0) + 1;
      perKind.set(c.kind, k);
      names.push(`${c.kind} ${k}`);
    }
  }
  const id = general.polyhedraColor;
  const prop = !sub && id && id !== 'style' ? getPolyhedraProperty(id) : null;
  const c3 = new THREE.Color();
  const entries = new Map();
  // One symbol shape per kind: every row of it is drawn alike (its first
  // polyhedron's corners), only the colour differs.
  const kindPoints = new Map();
  for (let i = 0; i < table.n; i++) {
    if (!table.faceCount[i] || !table.visible[i] || table.topo?.hidden?.[i]) continue;
    const poly = polys[i];
    const hex = prop ? POLY_SYMBOL_NEUTRAL
      : `#${c3.setRGB(table.color[3 * i], table.color[3 * i + 1], table.color[3 * i + 2]).getHexString()}`;
    const f = table.focus[i];
    const alpha = f > 0 ? table.opacity[i] / f : table.baseOpacity[i];
    const catKey = table.catKey[i] ?? poly?.catKey ?? '';
    // drawn as the light rest of a Sublattice pick (by name or From selection)
    const isRest = !!subRest?.[i];
    const key = `poly:${catKey}:${hex}:${alpha.toFixed(2)}${isRest ? ':rest' : ''}`;
    let entry = entries.get(key);
    if (!entry) {
      let points = kindPoints.get(catKey);
      if (!points) {
        points = [];
        for (let k = 0; k < table.cn[i]; k++) {
          const v = 3 * (table.vertStart[i] + k);
          points.push(/** @type {[number, number, number]} */ ([table.vertXYZ[v], table.vertXYZ[v + 1], table.vertXYZ[v + 2]]));
        }
        kindPoints.set(catKey, points);
      }
      entry = {
        key, kind: /** @type {'polyhedron'} */ ('polyhedron'), label: formulaSubscripts(poly?.catLabel ?? 'Polyhedron'),
        sub: prop ? `Coloured by ${prop.label}` : null, hex, alpha, points, order: i, names: new Set(), rest: isRest,
      };
      entries.set(key, entry);
    }
    const c = subColour?.[i];
    if (c != null && c >= 0) entry.names.add(c);
  }
  const out = [...entries.values()];
  for (const e of out) {
    if (!e.names.size) continue;
    // the picked first, then the rest, each in sublattice order
    e.order = Math.min(...e.names) + (e.rest ? 1000 : 0);
    e.sub = e.rest ? `${e.label} · rest` : e.label;
    e.label = [...e.names].sort((a, b) => a - b).map((c) => names[c]).join(', ');
  }
  if (sub) out.sort((a, b) => a.order - b.order);
  const rows = out.map(({ names: _n, ...e }) => ({ ...e, hexes: [e.hex] }));
  return getPanelPref('legendMergeColours') ? mergeSimilarColours(rows) : rows;
}

/** Hue (degrees), saturation and lightness (0..1) of an sRGB hex. */
function hslOf(hex) {
  const v = parseInt(String(hex).slice(1), 16) || 0;
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => x / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d < 1e-6) return { h: 0, s: 0, l, chroma: 0 };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: (h + 360) % 360, s, l, chroma: d };
}

/** Whether two polyhedron rows' colours count as one family: the light
 *  rest of a pick together; greys of a like lightness; otherwise hues within
 *  30°. */
function similarColours(a, b) {
  if (a.rest || b.rest) return a.rest && b.rest;
  const p = hslOf(a.hex), q = hslOf(b.hex);
  const grey = (c) => c.s < 0.15 || c.chroma < 0.06;
  if (grey(p) || grey(q)) return grey(p) && grey(q) && Math.abs(p.l - q.l) < 0.3;
  const dh = Math.abs(p.h - q.h);
  return Math.min(dh, 360 - dh) <= 30;
}

/**
 * Show… ▸ Merge similar colours: the rows of one kind whose colours are one
 * family share a row — named after all of them, the symbol in the
 * strongest colour over a strip of every colour (the rest of a pick: its
 * light tints, "· rest" below). Fewer rows when a palette or a tinted rest
 * gives many shades.
 */
function mergeSimilarColours(rows) {
  /** @type {Array<{kind: string, members: any[]}>} */
  const groups = [];
  for (const r of rows) {
    const kind = r.key.replace(/:rest$/, '').split(':').slice(1, -2).join(':'); // poly:<catKey>:<hex>:<alpha>[:rest]
    const g = groups.find((x) => x.kind === kind && x.members.every((m) => similarColours(m, r)));
    if (g) g.members.push(r);
    else groups.push({ kind, members: [r] });
  }
  return groups.map(({ members }) => {
    if (members.length === 1) return members[0];
    const strongest = [...members].sort((a, b) => hslOf(b.hex).chroma - hslOf(a.hex).chroma)[0];
    const hexes = [strongest.hex, ...members.filter((m) => m !== strongest).map((m) => m.hex)];
    const first = members[0];
    const labels = [...new Set(members.map((m) => m.label))];
    const sub = first.sub && members.every((m) => m.sub === first.sub) ? first.sub : null;
    return {
      ...first, key: `${first.key}+${members.length}`, label: labels.join(', '),
      sub,
      hex: strongest.hex, alpha: strongest.alpha, hexes, merged: members.length,
    };
  });
}

// ---- widget -----------------------------------------------------------------

/** The one live legend, or null while it's put away. */
/** @type {{ wrapper: HTMLElement, body: HTMLElement, list: HTMLElement, drag: ReturnType<typeof makeColorBarDraggable>, refresh: () => void, destroy: () => void } | null} */
let widget = null;
/** Session-only user text overrides, keyed by entry key — they survive
 *  refreshes and structure round-trips within the session, and reset with it
 *  (labels are structure-specific; persisting them globally would bleed one
 *  structure's edits into another). */
const customText = new Map();
/** Remembered scale and place, so putting the legend away and bringing it back
 *  keeps the user's figure layout for the session. The box's own size isn't
 *  remembered because it isn't chosen — it is whatever the rows need at the
 *  current scale (see wireLegendResize). The anchor is ColorBarDrag's own
 *  #view-relative one, not page pixels — see floatAtAnchor. */
let legendScale = null;
let lastAnchor = null;

/** contenteditable wiring: Enter commits, blur saves; clearing the text (or
 *  retyping the default) drops the override. */
function wireEditable(el, key, field, defaultText) {
  // Editable only while UNLOCKED. The widget forces the lock on, so it is
  // read-only; the full app follows the Lock/Unlock menu item (see syncLock).
  el.contentEditable = general.compositionLegendLocked ? 'false' : 'true';
  el.spellcheck = false;
  // The body is a drag handle (see extraHandles): without this, pressing on a
  // label starts a window drag and preventDefault()s the click that would
  // have put the caret in it — the same guard ColorBarWidget.js's Min/Max
  // inputs use against the gradient bar's own drag handle.
  el.addEventListener('pointerdown', (event) => event.stopPropagation());
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      el.blur();
    }
  });
  el.addEventListener('blur', () => {
    const text = el.textContent.trim();
    const overrides = customText.get(key) ?? {};
    if (!text || text === defaultText) {
      delete overrides[field];
      el.textContent = defaultText;
    } else {
      overrides[field] = text;
    }
    if (Object.keys(overrides).length) customText.set(key, overrides);
    else customText.delete(key);
  });
}

function renderRows(list) {
  list.innerHTML = '';
  const structure = fileBrowser.selectedStructure;
  const content = legendContent();
  const atomEntries = content !== 'polyhedra' ? collectEntries(structure) : [];
  const polyEntries = content !== 'atoms' && structure ? collectPolyhedraEntries(structure) : [];
  /** @type {Array<any>} */
  const entries = [...atomEntries, ...polyEntries];
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'comp-legend-empty';
    empty.textContent = !structure?.atoms?.length ? 'No structure loaded.'
      : 'No polyhedra shown. Long-press the legend: Show…';
    list.appendChild(empty);
    return;
  }
  const body = list.closest('.comp-legend-body');
  const scale = body ? legendScaleOf(/** @type {HTMLElement} */ (body)) : 1;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.min(RENDER_PX, Math.max(8, Math.round(SWATCH_PX * scale * dpr)));
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'comp-legend-row';
    // a little space between the atoms and the polyhedra
    if (entry === polyEntries[0] && atomEntries.length) row.classList.add('comp-legend-row-group');

    const canvas = document.createElement('canvas');
    canvas.className = 'comp-legend-swatch';
    canvas.width = px;
    canvas.height = px;
    if (entry.kind === 'polyhedron') {
      canvas.classList.add('comp-legend-symbol');
      canvas.dataset.polyKey = entry.key;
      const shape = polyhedronSymbolShape(entry.points);
      // the faces at their drawn opacity, lifted a little: a 50 % cage
      // still reads as its colour next to the text, a light rest as light
      const faceAlpha = 0.35 + 0.65 * Math.min(1, Math.max(0, entry.alpha));
      if (entry.hexes?.length > 1) {
        canvas.dataset.colours = entry.hexes.join(' ');
        paintSwatch(canvas, (c) => drawPolyhedronSymbolStrip(c, shape, entry.hexes, { alpha: faceAlpha }));
      } else {
        paintSwatch(canvas, (c) => drawPolyhedronSymbol(c, shape, entry.hex, { alpha: faceAlpha }));
      }
    } else {
      paintSwatch(canvas, (c) => renderSwatchInto(c, entry.slices));
    }
    row.appendChild(canvas);

    const text = document.createElement('div');
    text.className = 'comp-legend-text';
    const label = document.createElement('div');
    label.className = 'comp-legend-label';
    label.textContent = customText.get(entry.key)?.label ?? entry.label;
    wireEditable(label, entry.key, 'label', entry.label);
    text.appendChild(label);
    if (entry.sub) {
      const sub = document.createElement('div');
      sub.className = 'comp-legend-sub';
      sub.textContent = customText.get(entry.key)?.sub ?? entry.sub;
      wireEditable(sub, entry.key, 'sub', entry.sub);
      text.appendChild(sub);
    }
    row.appendChild(text);
    list.appendChild(row);
  }
}

// The wrapper's `color` is the same contrast-safe colour the floating colour
// bars paint their ticks, frame and handle in (LegendWidgetControls.js
// trackContrastColor). The resize frame and handle are currentColor, so they
// read against the scene wherever the legend is parked; the row text only
// takes it in transparent mode (styles/structureInfoPanel.css) — with the
// surface on, the box supplies its own contrast and --fg-1 is already right.
// That matters beyond the screen: the PNG export copies each label's computed
// colour, so this is what keeps the labels visible in a light-background
// figure.

/** Strip (or restore) the legend's own surface, leaving only swatches and
 *  text over the scene. */
function applyTransparent(on) {
  setPanelPref('legendTransparent', on);
  widget?.wrapper.classList.toggle('comp-legend-transparent', !!on);
}

const CONTENT_CHOICES = [
  { value: 'atoms', text: 'Atoms', icons: ['atom'] },
  { value: 'polyhedra', text: 'Polyhedra', icons: ['polyhedron'] },
  { value: 'both', text: 'Both', icons: ['atom', 'polyhedron'] },
];
// The chooser's icons: a grey sphere as the atom swatches are drawn, and an
// octahedron symbol as the polyhedron rows are.
const CHOOSER_SPHERE = 0xb4bcc4;
const CHOOSER_POLY = '#7FA6C9';

/** Where the long-press menu was opened: the Show… chooser opens there. */
let menuPoint = { x: 0, y: 0 };
/** The open Show… chooser, or null. */
let chooser = null;

function closeContentChooser() {
  chooser?.close();
  chooser = null;
}

/** Show… : a small popup with a picture tile per choice (Atoms, Polyhedra,
 *  Both); a click switches the rows and closes it. */
function openContentChooser(x, y) {
  closeContentChooser();
  const host = document.createElement('div');
  host.className = 'cv-colorbar-menu-host';
  const panel = document.createElement('div');
  panel.className = 'cv-colorbar-menu cv-colorbar-menu-open comp-legend-chooser';
  panel.id = 'compositionLegendChooser';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'What the legend shows');
  const title = document.createElement('div');
  title.className = 'comp-legend-chooser-title';
  title.textContent = 'The legend shows';
  const tiles = document.createElement('div');
  tiles.className = 'comp-legend-chooser-tiles';
  const current = legendContent();
  const octahedron = polyhedronSymbolShape(OCTAHEDRON_POINTS);
  for (const choice of CONTENT_CHOICES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'comp-legend-chooser-tile';
    tile.dataset.content = choice.value;
    tile.setAttribute('aria-pressed', String(choice.value === current));
    const icons = document.createElement('span');
    icons.className = 'comp-legend-chooser-icons';
    for (const icon of choice.icons) {
      const canvas = document.createElement('canvas');
      canvas.className = 'comp-legend-chooser-icon';
      canvas.width = 64;
      canvas.height = 64;
      if (icon === 'atom') renderSwatchInto(canvas, [{ color: CHOOSER_SPHERE, fraction: 1 }]);
      else drawPolyhedronSymbol(canvas, octahedron, CHOOSER_POLY);
      icons.appendChild(canvas);
    }
    const text = document.createElement('span');
    text.textContent = choice.text;
    tile.append(icons, text);
    tile.addEventListener('click', (event) => {
      event.stopPropagation();
      setPanelPref('legendContent', choice.value);
      closeContentChooser();
      if (widget) {
        renderRows(widget.list);
        widget.drag.recaptureAnchor();
      }
    });
    tiles.appendChild(tile);
  }
  // the polyhedron rows: one per colour, or similar colours merged
  const merge = document.createElement('label');
  merge.className = 'comp-legend-chooser-option';
  merge.title = 'Polyhedra of one kind whose colours are one family (shades of a hue, the light rest of a pick) share a row, with a strip of their colours';
  const mergeBox = document.createElement('input');
  mergeBox.type = 'checkbox';
  mergeBox.id = 'compositionLegendMerge';
  mergeBox.checked = !!getPanelPref('legendMergeColours');
  mergeBox.disabled = current === 'atoms';
  mergeBox.addEventListener('change', () => {
    setPanelPref('legendMergeColours', mergeBox.checked);
    if (widget) {
      renderRows(widget.list);
      widget.drag.recaptureAnchor();
    }
  });
  merge.append(mergeBox, document.createTextNode(' Merge similar colours'));
  panel.append(title, tiles, merge);
  host.appendChild(panel);
  document.body.appendChild(host);
  const view = document.getElementById('view')?.getBoundingClientRect();
  const rect = panel.getBoundingClientRect();
  host.style.left = `${view ? Math.min(Math.max(x, view.left + 4), view.right - rect.width - 4) : x}px`;
  host.style.top = `${view ? Math.min(Math.max(y, view.top + 4), view.bottom - rect.height - 4) : y}px`;
  const onOutside = (event) => { if (!host.contains(/** @type {Node} */ (event.target))) closeContentChooser(); };
  const onEscape = (event) => { if (event.key === 'Escape') closeContentChooser(); };
  host.addEventListener('pointerdown', (event) => event.stopPropagation());
  setTimeout(() => document.addEventListener('pointerdown', onOutside), 0);
  document.addEventListener('keydown', onEscape);
  chooser = {
    close() {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onEscape);
      host.remove();
    },
  };
  /** @type {HTMLElement | null} */ (tiles.querySelector('[aria-pressed="true"]'))?.focus();
}

/** The dropdown is opened by long press on the legend. */
function buildControls(onLockChange = () => {}) {
  const controls = buildLegendMenu({ beforeOpen: () => { syncLock(); syncShow(); } });
  const { item } = controls;

  const showItem = item('Show: Atoms…', () => openContentChooser(menuPoint.x, menuPoint.y));
  const syncShow = () => {
    const text = CONTENT_CHOICES.find((c) => c.value === legendContent())?.text ?? 'Atoms';
    showItem.textContent = `Show: ${text}…`;
  };
  item('Transparent background', () => applyTransparent(!getPanelPref('legendTransparent')));
  item('Reset text edits', () => {
    customText.clear();
    if (widget) renderRows(widget.list);
  });
  item('Reset size', () => {
    if (!widget) return;
    legendScale = DEFAULT_SCALE;
    widget.body.style.setProperty('--legend-scale', String(DEFAULT_SCALE));
    renderRows(widget.list);
    widget.drag.recaptureAnchor();
  });
  item('Close', () => closeCompositionLegend());
  const lockItem = item(general.compositionLegendLocked ? 'Unlock' : 'Lock', () => {
    general.compositionLegendLocked = !general.compositionLegendLocked;
    onLockChange();
    syncLock();
  });

  function syncLock() {
    lockItem.textContent = general.compositionLegendLocked ? 'Unlock' : 'Lock';
    lockItem.classList.toggle('cv-colorbar-menu-item-active', general.compositionLegendLocked);
    widget?.wrapper.classList.toggle('cv-colorbar-locked', general.compositionLegendLocked);
    const editable = general.compositionLegendLocked ? 'false' : 'true';
    widget?.wrapper.querySelectorAll('.comp-legend-label, .comp-legend-sub')
      .forEach((el) => { /** @type {HTMLElement} */ (el).contentEditable = editable; });
  }

  return { ...controls, syncLock };
}

/** Build the legend and float it over the scene. */
function openCompositionLegend() {
  const wrapper = document.createElement('div');
  wrapper.className = 'comp-legend-widget';

  let abortInteractions = () => {};
  const { menuWrap, openAt, dispose: disposeControls, syncLock } = buildControls(() => abortInteractions());

  const body = document.createElement('div');
  body.className = 'comp-legend-body';
  const list = document.createElement('div');
  list.className = 'comp-legend-list';
  body.appendChild(list);
  body.style.setProperty('--legend-scale', String(legendScale ?? DEFAULT_SCALE));

  // The frame shows what the handle is about to resize around the box rather
  // than around a gradient strip and its tick labels.
  const { frame: resizeFrame, handle: resizeHandle } = createLegendResizeFrame();

  wrapper.append(menuWrap, body, resizeFrame);
  // makeColorBarDraggable reads wrapper.parentElement as the place to put the
  // widget back on a drop outside the scene — an own detached host, since
  // there is no panel to dock into: that drop means "put the legend away",
  // and onFloatChange(false) below finishes the job.
  const host = document.createElement('div');
  host.appendChild(wrapper);

  const drag = makeColorBarDraggable(wrapper, FLOATING_ID, {
    gripParent: null,
    extraHandles: [body],
    isLocked: () => general.compositionLegendLocked,
    onFloatChange: (floating) => {
      if (!floating) { closeCompositionLegend(); return; }
      // beginFloating() pins the measured width inline; the legend keeps
      // shrink-wrapping its rows instead, which every scale change and every
      // structure switch resizes.
      wrapper.style.width = '';
    },
  });

  const refresh = () => {
    // Never rebuild under an in-progress text edit — the next event
    // (or reopen) re-syncs.
    if (list.contains(document.activeElement)) return;
    renderRows(list);
  };
  // The swatches are canvases: they are repainted at the new size (once a
  // frame) or they would upscale into mush.
  const resizeController = wireLegendResize(resizeHandle, body, {
    min: MIN_SCALE,
    max: MAX_SCALE,
    onScale: (scale) => { legendScale = scale; },
    onFrame: refresh,
    onEnd: () => {
      refresh();
      drag.recaptureAnchor();
    },
    isLocked: () => general.compositionLegendLocked,
  });
  abortInteractions = () => {
    drag.abortAll?.();
    resizeController.abortPointer();
  };
  const disposeLongPress = wireLongPress(wrapper, ({ clientX, clientY }) => {
    menuPoint = { x: clientX, y: clientY };
    openAt(clientX, clientY);
  }, {
    ignoreSelector: '.cv-colorbar-resize-handle',
    onFire: ({ pointerId }) => {
      drag.abortPointer(pointerId);
      resizeController.abortPointer(pointerId);
    },
  });
  document.addEventListener('crysviz:colors-changed', refresh);
  document.addEventListener('crysviz:atoms-changed', refresh);
  // the polyhedron rows: a rebuild, and the drawn polyhedra colours (sent
  // once they are written — crysviz:colors-changed goes out before — and at
  // most once a frame, so a colour picker drag does not rebuild per move)
  const refreshPolyhedra = () => { if (legendContent() !== 'atoms') refresh(); };
  document.addEventListener('crysviz:polyhedra-rebuilt', refreshPolyhedra);
  document.addEventListener(POLYHEDRA_SHOWN_COLORS, refreshPolyhedra);

  let stopContrastSync = () => {};
  widget = {
    wrapper,
    body,
    list,
    drag,
    refresh,
    destroy() {
      document.removeEventListener('crysviz:colors-changed', refresh);
      document.removeEventListener('crysviz:atoms-changed', refresh);
      document.removeEventListener('crysviz:polyhedra-rebuilt', refreshPolyhedra);
      document.removeEventListener(POLYHEDRA_SHOWN_COLORS, refreshPolyhedra);
      closeContentChooser();
      stopContrastSync();
      disposeLongPress();
      disposeControls();
      drag.destroy();
      wrapper.remove();
      host.remove();
      disposeGL();
    },
  };

  syncLock();

  if (getPanelPref('legendTransparent')) applyTransparent(true);
  stopContrastSync = trackContrastColor(wrapper);
  renderRows(list);

  // Back where it was last, or a first-time spot clear of the scene's own
  // top-left furniture (the measurement toolbar).
  if (lastAnchor) {
    drag.floatAtAnchor(lastAnchor);
  } else {
    const view = document.getElementById('view')?.getBoundingClientRect();
    // Widget mode pins the legend to the lower-left by its BOTTOM edge (grows
    // upward, capped + scrollable) purely in CSS (docs/styles/widgetMode.css),
    // so this only needs to float it (attach + size); CSS overrides the offset.
    drag.floatAt((view?.left ?? 0) + 40, (view?.top ?? 0) + 200); // clear of the axis toolbar
  }
}

/** Put the legend away (the ❖ button brings it back where it was). */
export function closeCompositionLegend() {
  if (!widget) return;
  lastAnchor = widget.drag.getAnchor() ?? lastAnchor;
  const dying = widget;
  widget = null; // before destroy(): dockBack -> onFloatChange re-enters here
  dying.destroy();
}

/** Is the legend on the scene right now? */
export function isCompositionLegendOpen() {
  return !!widget;
}

/** The ❖ button in the Structure Info header. */
export function toggleCompositionLegend() {
  if (widget) closeCompositionLegend();
  else openCompositionLegend();
}

/** Re-read the structure — for callers that change it without broadcasting
 *  crysviz:atoms-changed (StructureInfoPanel's own re-render, i.e. a file
 *  switch). No-op while the legend is put away. */
export function refreshCompositionLegend() {
  widget?.refresh();
}
