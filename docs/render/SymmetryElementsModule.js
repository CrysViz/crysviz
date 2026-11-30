// SymmetryElementsModule.js
//
// Draws the symmetry elements of the detected space group in the unit cell:
// mirror and glide planes, rotation and screw axes, inversion centres and
// rotoinversion points (the Symmetry window's "Symmetry elements" card).
//
// The panel owns the crystallography (ui/BackendPanel/symmetryElements.js
// turns the operations into elements, already clipped to the cell in
// fractional coordinates) and this module owns the picture. Like the
// asymmetric-unit wedge (AsymmetricUnitModule.js), the elements are only drawn
// against the cell they were computed for: the panel symmetrises to the
// conventional cell first, switching structure drops them, and a changed cell
// drops them unless the Wyckoff editor strained it without breaking the
// symmetry.
//
// The symbols follow the space-group diagrams, set where each axis leaves the
// cell and facing along it, so looking down an axis shows them as the tables
// do: a lens for 2, a triangle for 3, a square for 4, a hexagon for 6, with
// barbs turning in the screw sense for a screw axis. Each sits just OUTSIDE
// its face, on the axis extended: at a cubic corner a dozen axes meet, and
// each symbol then stands off along its own axis instead of on one point.
// Rotoinversions get an open polygon at their inversion point, -1 a ball.
//
// The raytrace/pathtrace pipelines enumerate the groups they encode
// (pipeline/raytrace/SceneEncoder.js) and this is not one of them, so a traced
// frame omits the elements; so does the vector SVG export, which reads the
// groups it knows by name (SvgSceneVector.js). The raster pipelines and PNG
// export draw them.

import * as THREE from '../external/three/three.module.js';

import { app, groups, fileBrowser, general } from '../state/store.js';
import { disposeGroup } from '../ui/WindowAndSceneControls.js';
import { applyTransparency } from '../utils/TransparencyPolicy.js';
import { fracToCartPoint } from '../math/index.js';
import { latticesMatch } from './AsymmetricUnitModule.js';

/** Fired whenever what is drawn changes from outside the panel (dropped on a structure switch). */
export const SYMMETRY_ELEMENTS_EVENT = 'crysviz:symmetry-elements-changed';

/** The three toggles of the card. */
export const SYMMETRY_ELEMENT_FAMILIES = /** @type {const} */ (['planes', 'axes', 'inversion']);

/** Plane opacity when `general.symmetryPlaneOpacity` is unset or nonsense. */
const DEFAULT_PLANE_OPACITY = 0.16;

/** Fallbacks if a theme supplies no --symel-* colour (theme.css is the source). */
const FALLBACK_COLORS = {
  mirror: '#1a9aa6',
  glide: '#3a9a55',
  axis: '#d23f7a',
  inversion: '#c98f12',
};

/** Opacity of everything that is not highlighted while something is. */
const DIM_OPACITY = 0.12;

/** Segments of the round parts (axis cylinders, outlines, balls). */
const ROUND_SEGMENTS = 10;

// What to draw, or null. `structure` is the structure the elements were
// computed FOR and `cell` its lattice at that moment, exactly as for the
// wedge: switching structure drops them, a changed cell drops or follows them
// (reconcileCell).
/** @type {null | {elements: any[], lattice: number[][], cell: number[][], structure: any, info: any}} */
let model = null;

/** Which families are drawn. Reset whenever the model goes. */
const families = { planes: false, axes: false, inversion: false };

/** Symbols not drawn (the card's chips): '3_1', 'g', ... Reset with each new model. */
/** @type {Set<string>} */
const hiddenSymbols = new Set();

/** Ids of the highlighted elements, or null for no highlight. */
/** @type {Set<string> | null} */
let highlighted = null;

// Shared materials, one per (part, tint, state), so a highlight is a material
// swap rather than a rebuild. Owned here, not by the group: disposeGroup would
// otherwise dispose a material the next build still holds.
/** @type {Map<string, any>} */
const materials = new Map();

function planeOpacity() {
  const value = Number(general.symmetryPlaneOpacity);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_PLANE_OPACITY;
}

function tintColor(tint) {
  return general.symmetryElementColors?.[tint] || FALLBACK_COLORS[tint];
}

function stateOpacity(part, state) {
  if (part === 'face') {
    const base = planeOpacity();
    if (state === 'dim') return base * 0.25;
    if (state === 'hi') return Math.min(0.85, Math.max(0.4, base * 2.5));
    return base;
  }
  return state === 'dim' ? DIM_OPACITY : 1;
}

/**
 * The shared material for one part of an element.
 *   face   a plane's translucent fill: lit, so overlapping planes at
 *          different angles shade apart
 *   solid  lines and symbols: unlit, so a symbol reads as a flat glyph
 *   ball   inversion points: lit, so they read as points in space
 */
function materialFor(part, tint, state) {
  const key = `${part}:${tint}:${state}`;
  let material = materials.get(key);
  const opacity = stateOpacity(part, state);
  if (!material) {
    if (part === 'solid') {
      material = new THREE.MeshBasicMaterial({ color: tintColor(tint), side: THREE.DoubleSide });
    } else {
      material = new THREE.MeshStandardMaterial({
        color: tintColor(tint),
        side: part === 'face' ? THREE.DoubleSide : THREE.FrontSide,
        roughness: 0.6,
        metalness: 0,
      });
    }
    // disposeGroup skips persistent materials: the cache owns these.
    material.userData.persistent = true;
    materials.set(key, material);
  }
  material.opacity = opacity;
  // Re-declared on every use, not only at creation: a pipeline switch
  // re-applies policy by walking the scene, and a material that was cached
  // but unattached at that moment would otherwise keep the old flags.
  // 'asuFace' / 'asuEdge' are the wedge's kinds and mean the same thing here:
  // a skin drawn around the structure that must not occlude it, and lines that
  // behave like the cell edges.
  applyTransparency(material, part === 'face'
    ? { kind: 'asuFace', opacity }
    : { kind: 'asuEdge', opacity });
  return material;
}

function disposeMaterials() {
  for (const material of materials.values()) material.dispose();
  materials.clear();
}

// ---------------------------------------------------------------------------
// Geometry: triangle soups, one per part of an element
// ---------------------------------------------------------------------------

/** Accumulates triangles into one non-indexed position array. */
class Soup {
  constructor() {
    /** @type {number[]} */
    this.positions = [];
  }

  tri(a, b, c) {
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }

  /** A closed tube from `from` to `to`, no caps (its ends are always inside something). */
  tube(from, to, radius, segments = ROUND_SEGMENTS) {
    const axis = new THREE.Vector3().subVectors(to, from);
    if (!(axis.length() > 1e-9)) return;
    const [u, v] = perpendicularBasis(axis.clone().normalize());
    const ring = (centre, k) => {
      const angle = (2 * Math.PI * k) / segments;
      return centre.clone()
        .addScaledVector(u, Math.cos(angle) * radius)
        .addScaledVector(v, Math.sin(angle) * radius);
    };
    for (let k = 0; k < segments; k += 1) {
      const a0 = ring(from, k);
      const a1 = ring(from, k + 1);
      const b0 = ring(to, k);
      const b1 = ring(to, k + 1);
      this.tri(a0, b0, b1);
      this.tri(a0, b1, a1);
    }
  }

  /** A dashed tube: dashes of `dash` with gaps of `gap`, centred on the segment. */
  dashedTube(from, to, radius, dash, gap) {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (!(length > 1e-9)) return;
    axis.divideScalar(length);
    const period = dash + gap;
    const count = Math.max(1, Math.floor((length + gap) / period));
    const used = count * period - gap;
    let at = (length - used) / 2;
    for (let i = 0; i < count; i += 1) {
      this.tube(
        from.clone().addScaledVector(axis, at),
        from.clone().addScaledVector(axis, Math.min(length, at + dash)),
        radius,
        6,
      );
      at += period;
    }
  }

  /** A ball, as a UV sphere. */
  ball(centre, radius, rings = 8, segments = 12) {
    const point = (i, j) => {
      const theta = (Math.PI * i) / rings;
      const phi = (2 * Math.PI * j) / segments;
      return new THREE.Vector3(
        centre.x + radius * Math.sin(theta) * Math.cos(phi),
        centre.y + radius * Math.sin(theta) * Math.sin(phi),
        centre.z + radius * Math.cos(theta),
      );
    };
    for (let i = 0; i < rings; i += 1) {
      for (let j = 0; j < segments; j += 1) {
        const a = point(i, j);
        const b = point(i + 1, j);
        const c = point(i + 1, j + 1);
        const d = point(i, j + 1);
        if (i > 0) this.tri(a, b, d);
        if (i < rings - 1) this.tri(b, c, d);
      }
    }
  }

  /** 2D triangles laid in the plane (centre; e1, e2). */
  glyph(triangles, centre, e1, e2) {
    const map = ([x, y]) => centre.clone().addScaledVector(e1, x).addScaledVector(e2, y);
    for (const [a, b, c] of triangles) this.tri(map(a), map(b), map(c));
  }

  geometry({ normals = false } = {}) {
    if (!this.positions.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    if (normals) geometry.computeVertexNormals();
    return geometry;
  }
}

/** Two unit vectors completing `axis` to an orthonormal frame. */
function perpendicularBasis(axis) {
  const helper = Math.abs(axis.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(axis, helper).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u).normalize();
  return [u, v];
}

// ---------------------------------------------------------------------------
// Glyphs, in a 2D frame with the symbol's circumradius as the unit
// ---------------------------------------------------------------------------

function polygonPoints(n, radius, phase) {
  const out = [];
  for (let k = 0; k < n; k += 1) {
    const angle = phase + (2 * Math.PI * k) / n;
    out.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
  }
  return out;
}

/** A filled convex outline, fanned from its centre. */
function fan(points) {
  const tris = [];
  for (let k = 0; k < points.length; k += 1) {
    tris.push([[0, 0], points[k], points[(k + 1) % points.length]]);
  }
  return tris;
}

/** The lens of a 2-fold: two arcs meeting in points on the x axis. */
function lensPoints(radius) {
  const width = radius * 0.42;
  const out = [];
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const s = -1 + (2 * i) / steps;
    out.push([radius * s, width * (1 - s * s)]);
  }
  for (let i = steps - 1; i > 0; i -= 1) {
    const s = -1 + (2 * i) / steps;
    out.push([radius * s, -width * (1 - s * s)]);
  }
  return out;
}

/** The outline of the n-fold symbol: lens for 2, regular polygon otherwise. */
function symbolOutline(order, radius) {
  if (order === 2) return lensPoints(radius);
  // Square with its edges along the frame (like the cell edges it is drawn
  // between); triangle and hexagon with a vertex along e1.
  return polygonPoints(order, radius, order === 4 ? Math.PI / 4 : 0);
}

/**
 * The barbs of a screw symbol: one per vertex, sweeping round in the screw's
 * sense (`turn` +1 anticlockwise about the axis, -1 clockwise).
 */
function screwBarbs(order, radius, turn) {
  const tips = order === 2
    ? [[radius, 0], [-radius, 0]]
    : polygonPoints(order, radius, order === 4 ? Math.PI / 4 : 0);
  return tips.map(([x, y]) => {
    const r = Math.hypot(x, y);
    const rx = x / r;
    const ry = y / r;
    const tx = -ry * turn;
    const ty = rx * turn;
    return [
      [x - 0.3 * radius * rx, y - 0.3 * radius * ry],
      [x + 0.75 * radius * tx + 0.05 * radius * rx, y + 0.75 * radius * ty + 0.05 * radius * ry],
      [x + 0.12 * radius * rx, y + 0.12 * radius * ry],
    ];
  });
}

/** An open ring: the band between an outline and the same outline scaled in. */
function ring(points, inner) {
  const tris = [];
  for (let k = 0; k < points.length; k += 1) {
    const a = points[k];
    const b = points[(k + 1) % points.length];
    const ai = [a[0] * inner, a[1] * inner];
    const bi = [b[0] * inner, b[1] * inner];
    tris.push([a, b, bi], [a, bi, ai]);
  }
  return tris;
}

// ---------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------

/** Sizes in Å, from the cell: a symbol a few percent of the shortest edge, within sane bounds. */
function metrics(lattice) {
  const shortest = Math.min(...lattice.map((r) => Math.hypot(r[0], r[1], r[2])));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const symbol = clamp(shortest * 0.07, 0.18, 0.55);
  return {
    symbol,
    axisRadius: clamp(shortest * 0.006, 0.02, 0.045),
    outlineRadius: clamp(shortest * 0.004, 0.014, 0.03),
    ball: symbol * 0.42,
    // How far a symbol stands off its face along the axis.
    lift: symbol * 0.55,
    dash: clamp(shortest * 0.03, 0.09, 0.3),
  };
}

function cart(frac, lattice) {
  return new THREE.Vector3(...fracToCartPoint(frac, lattice));
}

/** A lattice direction [uvw] as a Cartesian unit vector. */
function cartDirection(direction, lattice) {
  return cart(direction, lattice).normalize();
}

/**
 * The in-plane frame of a symbol on an axis: e1 along whichever cell vector is
 * most nearly perpendicular to the axis, projected into the plane, so a square
 * lines up with the cell edges it sits between.
 */
function symbolFrame(axis, lattice) {
  let best = null;
  let bestDot = Infinity;
  for (const row of lattice) {
    const v = new THREE.Vector3(...row).normalize();
    const d = Math.abs(v.dot(axis));
    if (d < bestDot - 1e-9) { best = v; bestDot = d; }
  }
  const e1 = best.clone().addScaledVector(axis, -best.dot(axis)).normalize();
  const e2 = new THREE.Vector3().crossVectors(axis, e1).normalize();
  return [e1, e2];
}

function addMesh(group, geometry, part, tint) {
  if (!geometry) return;
  const mesh = new THREE.Mesh(geometry, materialFor(part, tint, 'normal'));
  mesh.userData.symPart = part;
  mesh.userData.symTint = tint;
  if (part === 'face') mesh.renderOrder = 1;
  group.add(mesh);
}

function buildPlane(element, lattice, size) {
  const group = new THREE.Group();
  const tint = element.kind === 'mirror' ? 'mirror' : 'glide';
  const corners = element.polygon.map((p) => cart(p, lattice));

  const face = new Soup();
  for (let k = 1; k + 1 < corners.length; k += 1) face.tri(corners[0], corners[k], corners[k + 1]);
  addMesh(group, face.geometry({ normals: true }), 'face', tint);

  // The outline is what carries the plane at low opacity, and its style is
  // what tells a glide from a mirror at a glance: solid for m, dashed for a
  // glide - the tables' own convention.
  const edges = new Soup();
  for (let k = 0; k < corners.length; k += 1) {
    const a = corners[k];
    const b = corners[(k + 1) % corners.length];
    if (element.kind === 'mirror') edges.tube(a, b, size.outlineRadius, 6);
    else edges.dashedTube(a, b, size.outlineRadius, size.dash, size.dash * 0.7);
  }
  addMesh(group, edges.geometry(), 'solid', tint);
  return group;
}

function buildAxis(element, lattice, size) {
  const group = new THREE.Group();
  const axis = cartDirection(element.direction, lattice);
  const a = cart(element.segment[0], lattice);
  const b = cart(element.segment[1], lattice);
  // Ends ordered along +axis, so "outward" is -axis at the first, +axis at the last.
  const [lo, hi] = new THREE.Vector3().subVectors(b, a).dot(axis) >= 0 ? [a, b] : [b, a];
  const lift = size.lift;
  const start = lo.clone().addScaledVector(axis, -lift);
  const end = hi.clone().addScaledVector(axis, lift);

  const solid = new Soup();
  solid.tube(start, end, size.axisRadius);

  const [e1, e2] = symbolFrame(axis, lattice);
  const outline = symbolOutline(element.order, size.symbol);
  const glyph = fan(outline);
  if (element.screw) {
    // A screw n_m turns right-handed for m < n/2, left-handed for m > n/2;
    // 2_1, 4_2, 6_3 are neither and keep the right-handed barbs.
    const turn = element.screw * 2 > element.order ? -1 : 1;
    glyph.push(...screwBarbs(element.order, size.symbol, turn));
  }
  solid.glyph(glyph, start, e1, e2);
  solid.glyph(glyph, end, e1, e2);
  addMesh(group, solid.geometry(), 'solid', 'axis');
  return group;
}

function buildPoint(element, lattice, size) {
  const group = new THREE.Group();
  const centre = cart(element.point, lattice);
  const ball = new Soup();

  if (element.kind === 'rotoinversion') {
    // The open n-gon at the inversion point, on a short stub of its axis
    // clipped to the cell, with the -n's own mark inside: -4 holds the lens
    // of its 2-fold, -6 the triangle of its 3-fold, -3 its centre of
    // symmetry (the -1 there is folded into the -3, see symmetryElements.js).
    const axis = cartDirection(element.direction, lattice);
    const solid = new Soup();
    if (element.segment) {
      const reach = size.symbol * 1.5;
      const ends = element.segment.map((p) => cart(p, lattice).sub(centre).dot(axis));
      const from = Math.max(Math.min(...ends), -reach);
      const to = Math.min(Math.max(...ends), reach);
      if (to - from > 1e-6) {
        solid.tube(centre.clone().addScaledVector(axis, from), centre.clone().addScaledVector(axis, to),
          size.axisRadius * 0.8);
      }
    }
    const [e1, e2] = symbolFrame(axis, lattice);
    const radius = size.symbol * 0.9;
    const glyph = ring(symbolOutline(element.order, radius), 0.62);
    if (element.order === 4) glyph.push(...fan(lensPoints(radius * 0.5)));
    if (element.order === 6) glyph.push(...fan(polygonPoints(3, radius * 0.45, 0)));
    solid.glyph(glyph, centre, e1, e2);
    addMesh(group, solid.geometry(), 'solid', 'inversion');
    // A -3's point is a centre of symmetry and gets the full -1 ball; the
    // point of a -4 or -6 is not, and gets a smaller one.
    ball.ball(centre, element.centre ? size.ball : size.ball * 0.6);
  } else {
    ball.ball(centre, size.ball);
  }
  addMesh(group, ball.geometry({ normals: true }), 'ball', 'inversion');
  return group;
}

function buildGroup() {
  const { elements, lattice } = model;
  const size = metrics(lattice);
  const root = new THREE.Group();
  root.name = 'symmetryElements';
  for (const element of elements) {
    if (!families[element.family] || hiddenSymbols.has(element.symbol)) continue;
    let group;
    if (element.family === 'planes') group = buildPlane(element, lattice, size);
    else if (element.family === 'axes') group = buildAxis(element, lattice, size);
    else group = buildPoint(element, lattice, size);
    group.userData.symElementId = element.id;
    group.userData.symFamily = element.family;
    root.add(group);
  }
  applyHighlight(root);
  return root;
}

/** Point every part at its normal, dimmed or highlighted material. */
function applyHighlight(root) {
  if (!root) return;
  for (const group of root.children) {
    const id = group.userData.symElementId;
    let state = 'normal';
    if (highlighted) state = highlighted.has(id) ? 'hi' : 'dim';
    for (const mesh of group.children) {
      mesh.material = materialFor(mesh.userData.symPart, mesh.userData.symTint, state);
    }
  }
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

function notify() {
  document.dispatchEvent(new CustomEvent(SYMMETRY_ELEMENTS_EVENT));
}

/**
 * Hold the elements of one structure, to be drawn as the families are switched
 * on. Replaces any earlier set; the families and highlight carry over (the
 * panel recomputes on a tolerance change with the same families on).
 *
 * @param {object} options
 * @param {any[]} options.elements from symmetryElementsInCell (fractional,
 *   clipped to the cell)
 * @param {number[][]} options.lattice row-major lattice those coordinates
 *   are in - the cell on screen
 * @param {any} options.structure the structure they were computed for
 * @param {any} [options.info] what the panel wants to keep with them
 *   (space group, tolerance)
 * @param {string[]} [options.hidden] symbols to start hidden
 */
export function showSymmetryElements({ elements, lattice, structure, info = null, hidden = [] }) {
  model = {
    elements,
    lattice: lattice.map((row) => [...row]),
    cell: structure?.lattice?.map((row) => [...row]) ?? null,
    structure,
    info,
  };
  highlighted = null;
  hiddenSymbols.clear();
  for (const symbol of hidden) hiddenSymbols.add(symbol);
  updateSymmetryElements();
}

/** Draw or hide every element with this symbol ('m', '2_1', '-4', ...). */
export function setSymmetrySymbolVisible(symbol, visible) {
  if (visible) hiddenSymbols.delete(symbol);
  else hiddenSymbols.add(symbol);
  updateSymmetryElements();
}

/** The symbols currently hidden. */
export function hiddenSymmetrySymbols() {
  return [...hiddenSymbols];
}

/** Forget the elements and switch every family off. */
export function hideSymmetryElements() {
  model = null;
  for (const family of SYMMETRY_ELEMENT_FAMILIES) families[family] = false;
  highlighted = null;
  hiddenSymbols.clear();
  updateSymmetryElements();
}

/** Draw or stop drawing one family. */
export function setSymmetryElementFamily(family, on) {
  if (!(family in families)) return;
  families[family] = !!on;
  updateSymmetryElements();
}

/** Which families are on. */
export function symmetryElementFamilies() {
  return { ...families };
}

/**
 * The held elements and what came with them, if they belong to the selected
 * structure; null otherwise.
 */
export function symmetryElementsModel() {
  return model && model.structure === fileBrowser.selectedStructure ? model : null;
}

/** Whether anything is being drawn. */
export function isSymmetryElementsVisible() {
  return !!symmetryElementsModel() && SYMMETRY_ELEMENT_FAMILIES.some((f) => families[f]);
}

/**
 * Highlight some elements and dim the rest, or clear with null/empty. Swaps
 * materials in place - hovering a list is many calls in a row.
 * @param {Iterable<string> | null} ids
 */
export function highlightSymmetryElements(ids) {
  const set = ids ? new Set(ids) : null;
  highlighted = set && set.size ? set : null;
  applyHighlight(groups.symmetryElementsGroup);
}

/** The ids currently highlighted. */
export function highlightedSymmetryElements() {
  return highlighted ? [...highlighted] : [];
}

/**
 * Re-apply colours and plane opacity without rebuilding: the theme changed
 * (ThemeManager mirrors the --symel-* tokens into general) or the opacity
 * slider moved.
 */
export function refreshSymmetryElementsAppearance() {
  for (const [key, material] of materials) {
    const [part, tint, state] = key.split(':');
    material.color.set(tintColor(tint));
    materialFor(part, tint, state);
  }
}

// The Wyckoff editor strains the cell without breaking the symmetry, so the
// fractional elements follow the new lattice there. Any other cell change
// (variable-cell frame, supercell, vacuum, transform) invalidates them.
function reconcileCell() {
  const lattice = model?.structure?.lattice;
  if (!model || latticesMatch(model.cell, lattice)) return;
  if (model.structure.symmetry?.mode === 'wyckoff') {
    model.lattice = lattice.map((row) => [...row]);
    model.cell = lattice.map((row) => [...row]);
  } else {
    model = null;
  }
}

/** Rebuild only if the cell has changed under the elements. Cheap enough per frame. */
export function refreshSymmetryElementsIfStale() {
  if (model && !latticesMatch(model.cell, model.structure?.lattice)) updateSymmetryElements();
}

/**
 * Rebuild the scene group from the stored state. Called from
 * updateVisualization (so the elements survive every redraw, and so a
 * structure switch drops them) and whenever a family is toggled.
 */
export function updateSymmetryElements() {
  disposeGroup(groups.symmetryElementsGroup);
  groups.symmetryElementsGroup = null;

  // Elements describe one structure's space group in one cell. Once the
  // selection has moved on they are not out of date, they are wrong.
  const had = !!model;
  if (model && model.structure !== fileBrowser.selectedStructure) model = null;
  reconcileCell();
  if (had && !model) {
    for (const family of SYMMETRY_ELEMENT_FAMILIES) families[family] = false;
    highlighted = null;
    hiddenSymbols.clear();
    notify();
  }
  if (!model || !app?.scene || !SYMMETRY_ELEMENT_FAMILIES.some((f) => families[f])) {
    if (!model) disposeMaterials();
    return;
  }
  groups.symmetryElementsGroup = buildGroup();
  app.scene.add(groups.symmetryElementsGroup);
}
