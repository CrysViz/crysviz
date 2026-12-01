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
// conventional cell first (or, if the user asks for it, draws them in the
// cell on screen), switching structure drops them, and a changed cell drops
// them unless the Wyckoff editor strained it without breaking the symmetry.
// Moving, deleting, adding, hiding or showing atoms without changing the cell
// makes them stale, like the wedge: held but not drawn (nor listed, nor on the
// legend) until the panel recomputes them, or the atoms are back exactly as
// they were (symmetryInputs.js).
//
// The symbols follow the space-group diagrams, set where each axis leaves the
// cell and facing along it, so looking down an axis shows them as the tables
// do: a lens for 2, a triangle for 3, a square for 4, a hexagon for 6. A screw
// axis n_m gets n/gcd(n,m) barbs turning in its screw sense - 4₁ four, 4₂ two;
// 6₁ six, 6₂ three, 6₃ two - and its subscript m at the symbol's lower
// right, upright for the camera the Symmetry card's "View down" turns to
// that end (symmetryViewUp), in either hand of axes. A screw
// has the same hand seen from either end, so its barbs are laid twice, back
// to back, each copy showing only from its own side: whichever end, and from
// inside the cell or out, a 3₁ reads as a 3₁ and never as its mirror image 3₂.
// Each symbol sits just OUTSIDE its face, on the axis extended: at a cubic
// corner a dozen axes meet, and each then stands off along its own axis
// instead of on one point. A glide plane has its letter on the plane, by the
// edge, and each edge of its outline styled as the International Tables draw
// the plane seen edge-on along that edge (Vol. A, Table 1.4.1): solid for a
// mirror, dashed where the glide runs along the edge, dotted where it runs
// across, dash-dot for n, dash-dot with arrowheads for d, dash-dot-dot for e
// - so looking down a cell axis shows the planes through it as the
// space-group diagrams do. The points are the Tables' too: -1 a small open
// circle, drawn facing the camera so it reads as a circle from every side;
// -3 a filled triangle with that open circle in it; -4 and -6 an open square
// and hexagon holding the lens and triangle of their 2- and 3-fold. The flat
// glyphs, the stroke font and the line styles live in symmetrySymbols.js,
// which the card's key and the legend draw from too.
//
// What is drawn is the card's view (see `view` below): the elements the
// space-group symbol names (one per part, the panel picks them:
// ui/BackendPanel/symmetrySymbol.js), everything along one part's direction,
// only the ticked entries, or everything - always within the families and
// chips switched on.
//
// Geometry: every element is turned into flat polygons, tubes, balls and
// camera-facing rings once (cached per element and cell) and the drawn ones
// are merged into one mesh per (part, tint) - a handful of draw calls for a
// cubic group with everything on. A family toggle or a symbol chip only re-merges; a highlight
// swaps the base meshes' materials and merges the picked elements into a
// small overlay on top. The vector SVG export reads the same primitives
// (symmetryElementsVectorParts). The raytrace/pathtrace pipelines enumerate
// the groups they encode (pipeline/raytrace/SceneEncoder.js) and this is not
// one of them, so a traced frame omits the elements.

import * as THREE from '../external/three/three.module.js';

import { app, groups, fileBrowser, general } from '../state/store.js';
import { disposeGroup } from '../ui/WindowAndSceneControls.js';
import { applyTransparency } from '../utils/TransparencyPolicy.js';
import { fracToCartPoint } from '../math/index.js';
import { latticesMatch } from './AsymmetricUnitModule.js';
import { symmetryInputs, symmetryInputsChanged, SYMMETRY_STALE_EVENT } from './symmetryInputs.js';
import {
  SYMBOL_SIZES, edgeMarks, elementCentrings, planeEdgeStyles, pointSymbol, screwBarbs, screwTurn,
  shapePolygons, sortSymbols, subscriptOrigin, symbolOutline, textAdvance, textQuads, textWidth,
} from './symmetrySymbols.js';

/** Fired whenever what is drawn changes from outside the panel (dropped on a structure switch). */
export const SYMMETRY_ELEMENTS_EVENT = 'crysviz:symmetry-elements-changed';

/**
 * Fired whenever the set of symbols drawn changes, from anywhere (a family,
 * a chip, the checked entries, a new model, a drop): what the legend lists.
 * detail: {symbols: string[]} in key order.
 */
export const SYMMETRY_SYMBOLS_DRAWN_EVENT = 'crysviz:symmetry-symbols-drawn';

/** The three toggles of the card. */
export const SYMMETRY_ELEMENT_FAMILIES = /** @type {const} */ (['planes', 'axes', 'inversion']);

/** Plane opacity when `general.symmetryPlaneOpacity` is unset or nonsense. */
const DEFAULT_PLANE_OPACITY = 0.16;

/** Fallbacks if a theme supplies no --symel-* colour (theme.css is the source, these match it). */
const FALLBACK_COLORS = {
  mirror: '#1a9aa6',
  glide: '#3a9a55',
  axis: '#d23f7a',
  inversion: '#c2850f',
};

/** Opacity of everything that is not highlighted while something is. */
const DIM_OPACITY = 0.12;

/** Segments of the round parts (axis cylinders, outlines, balls). */
const ROUND_SEGMENTS = 10;

/** Draw order of the parts in a merged layer; the highlight overlay goes on top. */
const PART_ORDER = { face: 0, solid: 1, text: 2, ball: 3, ring: 4 };

/** Segments of a centre's open circle. */
const RING_SEGMENTS = 32;

// What to draw, or null. `structure` is the structure the elements were
// computed FOR and `cell` its lattice at that moment, exactly as for the
// wedge: switching structure drops them, a changed cell drops or follows them
// (reconcileCell). `atoms` is what moyo read and `stale` whether the atoms on
// screen have left it (symmetryInputs.js): then nothing is drawn, but the
// families, chips and ticks stay for a recompute to carry over. `centrings`
// are the cell's lattice translations as the elements prove them
// (elementCentrings): a plane's outline reads its glides against them.
/** @type {null | {elements: any[], lattice: number[][], cell: number[][], structure: any, info: any,
 *   atoms: any, stale: boolean, symbol: any, centrings: number[][]}} */
let model = null;

/** Which families are drawn. Reset whenever the model goes. */
const families = { planes: false, axes: false, inversion: false };

/** Symbols not drawn (the card's chips): '3_1', 'g', ... Reset with each new model. */
/** @type {Set<string>} */
const hiddenSymbols = new Set();

/**
 * Symbols a busy cell leaves out of Everything only (the card's busy-cell
 * default): the symbol and direction views draw them. A chip clicked on
 * takes its symbol out of here for good. Reset with each new model.
 * @type {Set<string>}
 */
const busySymbols = new Set();

/** The list entries the user ticked, by classKey (all copies of one element). Reset with each new model. */
/** @type {Set<string>} */
const checkedClasses = new Set();

/**
 * What is drawn, the card's "Show" choice (families and chips apply on top):
 *   symbol     what the space-group symbol names, one element per part
 *              (model.symbol), plus the ticked entries
 *   direction  everything along part `part`'s direction, plus the ticked entries
 *   checked    only the ticked entries ("Only checked")
 *   all        everything ("Everything"), less a busy cell's busySymbols
 * Reset with each new model.
 * @typedef {{kind: string, part?: number}} SymmetryView  kind: 'symbol', 'direction', 'checked' or 'all'
 * @type {SymmetryView}
 */
let view = { kind: 'all' };

/** The view to go back to when "Only checked" is switched off. */
/** @type {SymmetryView} */
let viewBeforeChecked = { kind: 'all' };

/** The element ids of the symbol view and of each part's direction (model.symbol), as sets. */
/** @type {{symbol: Set<string>, parts: Array<Set<string>>}} */
let viewSets = { symbol: new Set(), parts: [] };

/** The drawn symbols last announced (SYMMETRY_SYMBOLS_DRAWN_EVENT). */
let announcedSymbols = '';

/** Ids of the elements asked to be highlighted, or null for no highlight. */
/** @type {Set<string> | null} */
let highlighted = null;

// A view shown over the one drawn while the pointer is on what would switch
// to it (a part of the symbol): its elements lit, drawn or not, the rest
// dimmed. Only the overlay changes; the view, the card and the legend do not.
/** @type {Set<string> | null} */
let preview = null;

// Shared materials, one per (part, tint, state), so a highlight is a material
// swap rather than a rebuild. Owned here, not by the group: disposeGroup would
// otherwise dispose a material the next build still holds.
/** @type {Map<string, any>} */
const materials = new Map();

// Each element's primitives and GPU arrays, built the first time it is drawn
// and kept until the elements or the cell change.
/** @type {{model: any, lattice: string, shapes: Map<string, Shape>}} */
const shapeCache = { model: null, lattice: '', shapes: new Map() };

/** Counters for the tests: shapes built, merges run. */
const stats = { shapeBuilds: 0, merges: 0 };

function planeOpacity() {
  const value = Number(general.symmetryPlaneOpacity);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_PLANE_OPACITY;
}

function tintColor(tint) {
  return general.symmetryElementColors?.[tint] || FALLBACK_COLORS[tint];
}

/** The colour of one tint ('mirror', 'glide', 'axis', 'inversion') as the scene paints it. */
export function symmetryTintColor(tint) {
  return tintColor(tint);
}

function stateOpacity(part, state) {
  if (part === 'face') {
    const base = planeOpacity();
    if (state === 'dim') return base * 0.25;
    if (state === 'hi') return Math.min(0.85, Math.max(0.4, base * 2.5));
    // 'preview' (and 'normal'): as the view previewed will draw it.
    return base;
  }
  return state === 'dim' ? DIM_OPACITY : 1;
}

/**
 * The shared material for one part of an element.
 *   face   a plane's translucent fill: lit, so overlapping planes at
 *          different angles shade apart
 *   solid  lines and symbols: unlit, so a symbol reads as a flat glyph
 *   text   glide letters, screw subscripts and screw barbs: unlit and
 *          one-sided - a letter or a screw's barbs are laid twice, back to
 *          back, so they read the right way round from either side; a
 *          subscript once per end, facing out
 *   ball   the point of a -4 or -6: lit, so it reads as a point in space
 *   ring   a centre of symmetry's open circle: unlit, and turned to face
 *          the camera in the vertex shader (ringMaterial)
 */
function materialFor(part, tint, state) {
  const key = `${part}:${tint}:${state}`;
  let material = materials.get(key);
  const opacity = stateOpacity(part, state);
  if (!material) {
    if (part === 'ring') {
      material = ringMaterial(tintColor(tint));
    } else if (part === 'solid' || part === 'text') {
      material = new THREE.MeshBasicMaterial({
        color: tintColor(tint),
        side: part === 'text' ? THREE.FrontSide : THREE.DoubleSide,
      });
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

/**
 * The open circle of a centre of symmetry, the Tables' -1, must read as a
 * circle from every side, as a ball does. Its vertices carry the circle's
 * centre (symCentre) and their offset in the circle's own plane (symOffset);
 * the vertex shader lays that plane square to the view, about the centre's
 * own depth, so one merged mesh holds every centre and the camera turns none
 * of them. Its positions are the same circle lying flat, for bounds.
 */
function ringMaterial(color) {
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 symCentre;\nattribute vec2 symOffset;\n${shader.vertexShader}`
      .replace('#include <project_vertex>', `
        vec4 mvPosition = modelViewMatrix * vec4( symCentre, 1.0 );
        mvPosition.xy += symOffset * length( modelViewMatrix[ 0 ].xyz );
        gl_Position = projectionMatrix * mvPosition;
      `);
  };
  material.customProgramCacheKey = () => 'cv-symel-ring';
  return material;
}

function disposeMaterials() {
  for (const material of materials.values()) material.dispose();
  materials.clear();
}

// ---------------------------------------------------------------------------
// Primitives: an element as flat polygons, tubes and balls (Cartesian)
// ---------------------------------------------------------------------------

/**
 * One (part, tint) of an element. Polygons are convex and wound
 * anticlockwise about their front side (only `text` cares).
 */
class Layer {
  /** @param {string} part @param {string} tint */
  constructor(part, tint) {
    this.part = part;
    this.tint = tint;
    /** @type {any[][]} THREE.Vector3 vertices */
    this.polygons = [];
    /** @type {Array<{from: any, to: any, radius: number, segments: number}>} */
    this.tubes = [];
    /** @type {Array<{centre: any, radius: number}>} */
    this.balls = [];
    /** @type {Array<{centre: any, radius: number, inner: number}>} open circles facing the camera */
    this.rings = [];
    /** @type {{positions: Float32Array, normals: Float32Array | null,
     *   extra: Record<string, {array: Float32Array, size: number}> | null} | null} */
    this.arrays = null;
  }

  polygon(points) {
    if (points.length >= 3) this.polygons.push(points);
  }

  tube(from, to, radius, segments = ROUND_SEGMENTS) {
    if (from.distanceTo(to) > 1e-9) this.tubes.push({ from, to, radius, segments });
  }

  ball(centre, radius) {
    this.balls.push({ centre, radius });
  }

  /** An open circle about `centre`, from `inner` to `radius`, turned to the camera (part 'ring'). */
  ring(centre, radius, inner) {
    this.rings.push({ centre, radius, inner });
  }

  /**
   * A d's arrowhead on its outline, from `base` to `tip`: two flat triangles
   * crossed along the line - one in the plane, one square to it through the
   * line - so it reads as an arrowhead face on and edge-on alike.
   */
  arrowHead(base, tip, normal, halfWidth) {
    const along = new THREE.Vector3().subVectors(tip, base).normalize();
    const side = new THREE.Vector3().crossVectors(normal, along).normalize();
    for (const across of [side, normal]) {
      this.polygon([base.clone().addScaledVector(across, -halfWidth), tip.clone(),
        base.clone().addScaledVector(across, halfWidth)]);
    }
  }

  /** 2D convex polygons laid in the plane (centre; e1, e2). */
  glyph(polygons, centre, e1, e2) {
    const map = ([x, y]) => centre.clone().addScaledVector(e1, x).addScaledVector(e2, y);
    for (const polygon of polygons) this.polygon(polygon.map(map));
  }

  /** The GPU arrays, built once. */
  build() {
    if (this.arrays) return this.arrays;
    const lit = this.part === 'face' || this.part === 'ball';
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const normals = [];
    const push = (p, n) => {
      positions.push(p.x, p.y, p.z);
      if (lit) normals.push(n.x, n.y, n.z);
    };
    for (const polygon of this.polygons) {
      const n = lit ? polygonNormal(polygon) : null;
      for (let k = 1; k + 1 < polygon.length; k += 1) {
        push(polygon[0], n);
        push(polygon[k], n);
        push(polygon[k + 1], n);
      }
    }
    for (const { from, to, radius, segments } of this.tubes) {
      const axis = new THREE.Vector3().subVectors(to, from).normalize();
      const [u, v] = perpendicularBasis(axis);
      const spoke = (k) => {
        const angle = (2 * Math.PI * k) / segments;
        return u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
      };
      for (let k = 0; k < segments; k += 1) {
        const s0 = spoke(k);
        const s1 = spoke(k + 1);
        const a0 = from.clone().addScaledVector(s0, radius);
        const a1 = from.clone().addScaledVector(s1, radius);
        const b0 = to.clone().addScaledVector(s0, radius);
        const b1 = to.clone().addScaledVector(s1, radius);
        push(a0, s0); push(b0, s0); push(b1, s1);
        push(a0, s0); push(b1, s1); push(a1, s1);
      }
    }
    for (const { centre, radius } of this.balls) {
      const rings = 8;
      const segments = 12;
      const dir = (i, j) => {
        const theta = (Math.PI * i) / rings;
        const phi = (2 * Math.PI * j) / segments;
        return new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.sin(theta) * Math.sin(phi), Math.cos(theta));
      };
      const at = (n) => centre.clone().addScaledVector(n, radius);
      for (let i = 0; i < rings; i += 1) {
        for (let j = 0; j < segments; j += 1) {
          const a = dir(i, j);
          const b = dir(i + 1, j);
          const c = dir(i + 1, j + 1);
          const d = dir(i, j + 1);
          if (i > 0) { push(at(a), a); push(at(b), b); push(at(d), d); }
          if (i < rings - 1) { push(at(b), b); push(at(c), c); push(at(d), d); }
        }
      }
    }
    /** @type {number[]} */
    const centres = [];
    /** @type {number[]} */
    const offsets = [];
    for (const { centre, radius, inner } of this.rings) {
      const at = (k, r) => {
        const angle = (2 * Math.PI * k) / RING_SEGMENTS;
        const x = r * Math.cos(angle);
        const y = r * Math.sin(angle);
        positions.push(centre.x + x, centre.y + y, centre.z);
        centres.push(centre.x, centre.y, centre.z);
        offsets.push(x, y);
      };
      for (let k = 0; k < RING_SEGMENTS; k += 1) {
        at(k, inner); at(k, radius); at(k + 1, radius);
        at(k, inner); at(k + 1, radius); at(k + 1, inner);
      }
    }
    this.arrays = {
      positions: new Float32Array(positions),
      normals: lit ? new Float32Array(normals) : null,
      extra: this.rings.length ? {
        symCentre: { array: new Float32Array(centres), size: 3 },
        symOffset: { array: new Float32Array(offsets), size: 2 },
      } : null,
    };
    return this.arrays;
  }
}

/** Everything drawn for one element: its layers by `${part}:${tint}`. */
class Shape {
  constructor() {
    /** @type {Map<string, Layer>} */
    this.layers = new Map();
  }

  /** @returns {Layer} */
  layer(part, tint) {
    const key = `${part}:${tint}`;
    let layer = this.layers.get(key);
    if (!layer) {
      layer = new Layer(part, tint);
      this.layers.set(key, layer);
    }
    return layer;
  }
}

/** Newell's normal of a planar polygon (unit). */
function polygonNormal(points) {
  const n = new THREE.Vector3();
  for (let k = 0; k < points.length; k += 1) {
    const a = points[k];
    const b = points[(k + 1) % points.length];
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  return n.normalize();
}

/** Two unit vectors completing `axis` to an orthonormal frame. */
function perpendicularBasis(axis) {
  const helper = Math.abs(axis.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(axis, helper).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u).normalize();
  return [u, v];
}

// ---------------------------------------------------------------------------
// Letters: glide letters and screw subscripts in the stroke font of
// symmetrySymbols.js, laid in 3D
// ---------------------------------------------------------------------------

/**
 * Lay `text` in the plane (right, up) with its box's bottom-left at `origin`,
 * readable from the side right x up points to (the text material is
 * one-sided). `twoSided` adds its mirror image back to back, readable from
 * the other side; `lift` stands each copy that far off the plane towards its
 * reader, so a plane's own translucent face never washes its letter out.
 */
function layText(layer, text, origin, right, up, height, { twoSided = false, lift = 0 } = {}) {
  const quads = textQuads(text, height);
  const width = textAdvance(text, height);
  const normal = new THREE.Vector3().crossVectors(right, up).normalize();
  const near = origin.clone().addScaledVector(normal, lift);
  const far = origin.clone().addScaledVector(normal, -lift);
  const front = ([x, y]) => near.clone().addScaledVector(right, x).addScaledVector(up, y);
  // Seen from behind, the reading direction runs the other way along
  // `right`; the mirror image is wound the other way round, so it faces back.
  const back = ([x, y]) => far.clone().addScaledVector(right, width - x).addScaledVector(up, y);
  for (const quad of quads) {
    layer.polygon(quad.map(front));
    if (twoSided) layer.polygon(quad.map(back));
  }
}

// ---------------------------------------------------------------------------
// Building one element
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
    // How far a symbol stands off its face along the axis.
    lift: symbol * 0.55,
    dash: clamp(shortest * 0.03, 0.09, 0.3),
    letter: symbol * SYMBOL_SIZES.letter,
    subscript: symbol * SYMBOL_SIZES.subscript,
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
 * The camera's up when it looks straight down a Cartesian `direction` (from
 * its + side) with the Symmetry card's "View down" (ui/BackendPanel/
 * MoyoWASM.js, viewDownSymmetryDirection): the z axis upright on screen, or
 * the y axis for a direction within about 26° of z. The same for either sign
 * of the direction, so looking down an axis from its other end turns the
 * camera about the same up. A screw's subscript is laid upright for it.
 * @param {number[] | {x: number, y: number, z: number}} direction
 * @returns {[number, number, number]}
 */
export function symmetryViewUp(direction) {
  const [x, y, z] = Array.isArray(direction) ? direction : [direction.x, direction.y, direction.z];
  const length = Math.hypot(x, y, z);
  return length > 0 && Math.abs(z / length) >= 0.9 ? [0, 1, 0] : [0, 0, 1];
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

function buildPlane(shape, element, lattice, centrings, size) {
  const tint = element.kind === 'mirror' ? 'mirror' : 'glide';
  const corners = element.polygon.map((p) => cart(p, lattice));
  shape.layer('face', tint).polygon(corners);

  // The outline is what carries the plane at low opacity, and its style is
  // what tells the glides apart at a glance - each edge as the Tables draw
  // the plane seen edge-on along it (planeEdgeStyles): solid for m; dashed,
  // dotted, dash-dot (with arrowheads for d) or dash-dot-dot for a glide -
  // its glides read against the lattice vectors in it, centrings included,
  // not against the outline's edges.
  const edges = shape.layer('solid', tint);
  const glides = element.kind === 'mirror' ? [] : (element.glides ?? (element.glide ? [element.glide] : []));
  // Arrows only on a d, by its letter (the conventional cell's, which names it).
  const diamond = element.symbol === 'd' || element.conventionalSymbol === 'd';
  const styles = planeEdgeStyles(element.polygon, glides, lattice, diamond, { centrings, normal: element.plane?.h });
  const normal = polygonNormal(corners);
  for (let k = 0; k < corners.length; k += 1) {
    const a = corners[k];
    const b = corners[(k + 1) % corners.length];
    const { style, arrow } = styles[k];
    if (style === 'solid') {
      edges.tube(a, b, size.outlineRadius, 6);
      continue;
    }
    const axis = new THREE.Vector3().subVectors(b, a);
    const length = axis.length();
    if (!(length > 1e-9)) continue;
    axis.divideScalar(length);
    const at = (t) => a.clone().addScaledVector(axis, t);
    const { strokes, arrows } = edgeMarks(length, style, size.dash, arrow);
    for (const [from, to] of strokes) edges.tube(at(from), at(to), size.outlineRadius, 6);
    const halfWidth = Math.max(size.outlineRadius * 2.5, size.dash * 0.3);
    for (const [base, tip] of arrows) edges.arrowHead(at(base), at(tip), normal, halfWidth);
  }
  if (element.kind === 'glide') layGlideLetter(shape.layer('text', tint), element, corners, lattice, size);
}

/**
 * The glide letter, on the plane by its lowest edge: "up" is the cell axis
 * lying most in the plane (c first), so letters stand upright the way the
 * cell does. Along that edge it sits by the plane's position, so the letters
 * of a stack of parallel planes (b, a, b, a at z = 0, ¼, ½, ¾) stand side by
 * side when you look through the stack instead of on top of each other. A
 * cubic general glide's digit (g₁, g₂) is set small and low beside it, as a
 * screw's subscript is (the stroke font's `_`).
 */
function layGlideLetter(layer, element, corners, lattice, size) {
  // The normal towards increasing h . x, the same for every parallel plane.
  const normal = polygonNormal(corners);
  if (normal.dot(cart(element.plane.h, lattice)) < 0) normal.negate();
  let up = null;
  for (const k of [2, 1, 0]) {
    const v = new THREE.Vector3(...lattice[k]).normalize();
    const inPlane = v.addScaledVector(normal, -v.dot(normal));
    if (inPlane.length() > 0.5) { up = inPlane.normalize(); break; }
  }
  if (!up) up = new THREE.Vector3().subVectors(corners[1], corners[0]).normalize();
  const right = new THREE.Vector3().crossVectors(up, normal).normalize();
  // The edge whose midpoint is lowest along `up`, from its left end.
  let edge = null;
  let lowest = Infinity;
  for (let k = 0; k < corners.length; k += 1) {
    const a = corners[k];
    const b = corners[(k + 1) % corners.length];
    const h = (a.dot(up) + b.dot(up)) / 2;
    if (h < lowest - 1e-6) { lowest = h; edge = b.clone().sub(a).dot(right) >= 0 ? [a, b] : [b, a]; }
  }
  const offset = element.plane.d - Math.floor(element.plane.d + 1e-6);
  const at = edge[0].clone().lerp(edge[1], 0.2 + 0.6 * Math.max(0, offset));
  const height = size.letter;
  const width = textWidth(element.symbol, height);
  const origin = at.addScaledVector(up, height * 0.4).addScaledVector(right, -width / 2);
  layText(layer, element.symbol, origin, right, up, height, { twoSided: true, lift: size.outlineRadius });
}

function buildAxis(shape, element, lattice, size) {
  const axis = cartDirection(element.direction, lattice);
  const a = cart(element.segment[0], lattice);
  const b = cart(element.segment[1], lattice);
  // Ends ordered along +axis, so "outward" is -axis at the first, +axis at the last.
  const [lo, hi] = new THREE.Vector3().subVectors(b, a).dot(axis) >= 0 ? [a, b] : [b, a];
  const lift = size.lift;
  const start = lo.clone().addScaledVector(axis, -lift);
  const end = hi.clone().addScaledVector(axis, lift);

  const solid = shape.layer('solid', 'axis');
  solid.tube(start, end, size.axisRadius);

  const [e1, e2] = symbolFrame(axis, lattice);
  const radius = size.symbol;
  // The outline, shared with the card's key (symmetrySymbols.js): the same
  // from either side, so one two-sided polygon per end.
  const outline = [symbolOutline(element.order, radius)];
  solid.glyph(outline, start, e1, e2);
  solid.glyph(outline, end, e1, e2);
  if (!element.screw) return;

  // The barbs are what carries the screw's hand, and a flat chiral glyph
  // seen from behind is its mirror image: one glyph for both ends would read
  // as 3₂ from the -axis end of a 3₁. A screw is right- or left-handed
  // from either end, so each end gets two one-sided copies back to back:
  // facing +axis the barbs sweep in the screw's sense about +axis (as the
  // key draws it), facing -axis the opposite way about +axis - the same
  // sense about -axis. Whichever copy faces the camera reads true.
  const text = shape.layer('text', 'axis');
  const turn = screwTurn(element.order, element.screw);
  const front = screwBarbs(element.order, element.screw, radius, turn);
  const back = screwBarbs(element.order, element.screw, radius, -turn).map((tri) => [...tri].reverse());
  for (const centre of [start, end]) {
    text.glyph(front, centre, e1, e2);
    text.glyph(back, centre, e1, e2);
  }

  // The subscript, low and right of the symbol as it is written (4₂), facing
  // out of the cell: looking down the axis shows the near end's digit, not
  // also the far end's mirrored through it. Laid in the frame of the camera
  // that looks down at that end ("View down", symmetryViewUp), not the
  // symbol's: e2 = axis × e1 turns with the cell vector e1 is taken from and
  // with the hand of the axes, which left the digit upside down looking down
  // b, or down c in a cell with c -> -c. `up` is the camera's up across the
  // axis, `right` the screen's right for a camera looking along -facing, all
  // Cartesian.
  const [along, down] = subscriptOrigin(radius);
  for (const [centre, outward] of [[start, -1], [end, 1]]) {
    const facing = axis.clone().multiplyScalar(outward);
    const up = new THREE.Vector3(...symmetryViewUp(facing));
    up.addScaledVector(facing, -up.dot(facing)).normalize();
    const right = new THREE.Vector3().crossVectors(up, facing).normalize();
    const origin = centre.clone().addScaledVector(right, along).addScaledVector(up, down);
    layText(text, String(element.screw), origin, right, up, size.subscript);
  }
}

function buildPoint(shape, element, lattice, size) {
  const centre = cart(element.point, lattice);

  if (element.kind === 'rotoinversion' && !element.centreOnly) {
    // The Tables' symbol at the inversion point, on a short stub of its axis
    // clipped to the cell (pointSymbol): -3 a filled triangle with the open
    // circle of its centre of symmetry (the -1 there is folded into the -3,
    // see symmetryElements.js), -4 an open square with the lens of its
    // 2-fold, -6 an open hexagon with the triangle of its 3-fold.
    const axis = cartDirection(element.direction, lattice);
    const solid = shape.layer('solid', 'inversion');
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
    const symbol = pointSymbol(element.order, size.symbol);
    solid.glyph([...symbol.shapes.flatMap(shapePolygons), ...symbol.polygons], centre, e1, e2);
    // A -3's point is a centre of symmetry and gets its open circle, turned
    // to the camera; the point of a -4 or -6 is not, and gets a small ball,
    // there to be seen when the symbol is seen edge-on.
    if (symbol.ring) shape.layer('ring', 'inversion').ring(centre, symbol.ring.r, symbol.ring.inner);
    if (symbol.ball) shape.layer('ball', 'inversion').ball(centre, symbol.ball);
  } else {
    // A -1, or the centre of a -3 whose axis leaves the cell right there
    // (drawn with the neighbouring cell's picture, not this one's): the
    // Tables' small open circle.
    const { ring } = /** @type {{ring: {r: number, inner: number}}} */ (pointSymbol(1, size.symbol));
    shape.layer('ring', 'inversion').ring(centre, ring.r, ring.inner);
  }
}

/** The element's shape, from the cache or built now. */
function shapeOf(element) {
  const latticeKey = model.lattice.flat().join(',');
  if (shapeCache.model !== model || shapeCache.lattice !== latticeKey) {
    shapeCache.model = model;
    shapeCache.lattice = latticeKey;
    shapeCache.shapes = new Map();
  }
  let shape = shapeCache.shapes.get(element.id);
  if (shape) return shape;
  const size = metrics(model.lattice);
  shape = new Shape();
  if (element.family === 'planes') buildPlane(shape, element, model.lattice, model.centrings, size);
  else if (element.family === 'axes') buildAxis(shape, element, model.lattice, size);
  else buildPoint(shape, element, model.lattice, size);
  stats.shapeBuilds += 1;
  shapeCache.shapes.set(element.id, shape);
  return shape;
}

// ---------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------

/** Whether a symbol is unticked in a view (the busy-cell default counts in Everything only). */
function isSymbolHidden(symbol, v = view) {
  return hiddenSymbols.has(symbol) || (v.kind === 'all' && busySymbols.has(symbol));
}

/** Whether a view draws an element, families and key ticks aside. */
function inView(element, v = view) {
  switch (v.kind) {
    case 'all': return true;
    case 'checked': return checkedClasses.has(element.classKey);
    case 'symbol': return viewSets.symbol.has(element.id) || checkedClasses.has(element.classKey);
    case 'direction': return !!viewSets.parts[v.part ?? -1]?.has(element.id) || checkedClasses.has(element.classKey);
    default: return false;
  }
}

/** Whether an element is drawn in a view (the current one by default): family on, ticked, and in the view. */
function isDrawn(element, v = view) {
  return families[element.family] && !isSymbolHidden(element.symbol, v) && inView(element, v);
}

/** The elements drawn now. */
function drawnElements() {
  if (!model) return [];
  return model.elements.filter((e) => isDrawn(e));
}

/** The highlighted ids that are actually drawn; null when none are. */
function effectiveHighlight(drawn) {
  if (!highlighted) return null;
  const ids = new Set(drawn.filter((e) => highlighted.has(e.id)).map((e) => e.id));
  return ids.size ? ids : null;
}

/**
 * One mesh per (part, tint) holding every given element's layer of that kind.
 * `userData.symIds` lists the elements in it, for the tests.
 */
function mergedMeshes(elements, state) {
  /** @type {Map<string, {part: string, tint: string, chunks: any[], ids: Set<string>, length: number}>} */
  const byKey = new Map();
  for (const element of elements) {
    for (const [key, layer] of shapeOf(element).layers) {
      const arrays = layer.build();
      if (!arrays.positions.length) continue;
      let entry = byKey.get(key);
      if (!entry) {
        entry = { part: layer.part, tint: layer.tint, chunks: [], ids: new Set(), length: 0 };
        byKey.set(key, entry);
      }
      entry.chunks.push(arrays);
      entry.ids.add(element.id);
      entry.length += arrays.positions.length;
    }
  }
  stats.merges += 1;
  const meshes = [];
  for (const { part, tint, chunks, ids, length } of byKey.values()) {
    const positions = new Float32Array(length);
    const lit = !!chunks[0].normals;
    const normals = lit ? new Float32Array(length) : null;
    let offset = 0;
    for (const chunk of chunks) {
      positions.set(chunk.positions, offset);
      if (normals) normals.set(chunk.normals, offset);
      offset += chunk.positions.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (normals) geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    // A ring layer's centres and offsets (ringMaterial), merged the same way.
    for (const [name, { size }] of Object.entries(chunks[0].extra ?? {})) {
      const merged = new Float32Array((length / 3) * size);
      let at = 0;
      for (const chunk of chunks) {
        merged.set(chunk.extra[name].array, at);
        at += chunk.extra[name].array.length;
      }
      geometry.setAttribute(name, new THREE.BufferAttribute(merged, size));
    }
    const mesh = new THREE.Mesh(geometry, materialFor(part, tint, state));
    mesh.userData.symPart = part;
    mesh.userData.symTint = tint;
    const onTop = state === 'hi' || state === 'preview';
    mesh.userData.symLayer = onTop ? 'hi' : 'base';
    mesh.userData.symIds = [...ids];
    mesh.renderOrder = (part === 'face' ? 1 : 0) + (onTop ? 2 : 0);
    meshes.push(mesh);
  }
  meshes.sort((p, q) => PART_ORDER[p.userData.symPart] - PART_ORDER[q.userData.symPart]);
  return meshes;
}

function buildGroup() {
  const root = new THREE.Group();
  root.name = 'symmetryElements';
  const drawn = drawnElements();
  const lit = effectiveHighlight(drawn);
  for (const mesh of mergedMeshes(drawn, lit ? 'dim' : 'normal')) root.add(mesh);
  const overlay = new THREE.Group();
  overlay.name = 'symmetryElementsHighlight';
  root.add(overlay);
  root.userData.overlay = overlay;
  root.userData.drawnIds = drawn.map((e) => e.id);
  root.userData.highlightKey = '';
  applyHighlight(root, drawn);
  return root;
}

/**
 * Base meshes to their normal or dimmed materials, and the highlighted
 * elements merged into the overlay with the bright ones. The base keeps the
 * highlighted elements too (dimmed, under their bright copy), so a hover never
 * re-merges the whole cell.
 */
function applyHighlight(root, drawn = drawnElements()) {
  if (!root) return;
  // A preview lights its own elements, drawn in this view or not.
  const lit = preview?.size ? preview : effectiveHighlight(drawn);
  const state = lit ? 'dim' : 'normal';
  for (const mesh of root.children) {
    if (mesh.isMesh) mesh.material = materialFor(mesh.userData.symPart, mesh.userData.symTint, state);
  }
  const key = lit ? `${preview?.size ? 'preview:' : ''}${[...lit].sort().join(' ')}` : '';
  if (key === root.userData.highlightKey) return;
  root.userData.highlightKey = key;
  const overlay = root.userData.overlay;
  for (const mesh of [...overlay.children]) {
    mesh.geometry.dispose();
    overlay.remove(mesh);
  }
  if (!lit) return;
  // A preview draws its elements as the view previewed will (planes at their
  // own opacity), not emphasised: hover and click then show the same picture.
  const from = preview?.size ? (model?.elements ?? []) : drawn;
  for (const mesh of mergedMeshes(from.filter((e) => lit.has(e.id)), preview?.size ? 'preview' : 'hi')) overlay.add(mesh);
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

function notify() {
  document.dispatchEvent(new CustomEvent(SYMMETRY_ELEMENTS_EVENT));
}

/**
 * Hold the elements of one structure, to be drawn as the families are switched
 * on. Replaces any earlier set and clears the highlight; one rebuild.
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
 * @param {string[]} [options.busy] symbols Everything leaves out (a busy cell)
 * @param {string[]} [options.checked] classKeys of the entries to start ticked
 * @param {boolean} [options.onlyChecked] start drawing only the ticked entries
 * @param {any} [options.symbol] what the space-group symbol names (ui/BackendPanel/
 *   symmetrySymbol.js symbolView, with each part's `along` ids): the symbol and
 *   direction views draw from it
 * @param {SymmetryView} [options.view] the view to start in; by default the
 *   symbol's when it names anything, else Everything
 * @param {Partial<Record<string, boolean>>} [options.families] families to
 *   switch on or off with them; the others keep their state
 * @param {any} [options.inputs] what moyo read from the structure
 *   (symmetryInputs), when that was taken before now; by default the
 *   structure as it is
 */
export function showSymmetryElements({
  elements, lattice, structure, info = null, hidden = [], busy = [], checked = [], onlyChecked: only = false,
  families: on = {}, inputs = null, symbol = null, view: startView = null,
}) {
  model = {
    elements,
    lattice: lattice.map((row) => [...row]),
    cell: structure?.lattice?.map((row) => [...row]) ?? null,
    structure,
    info,
    atoms: inputs ?? symmetryInputs(structure),
    stale: false,
    symbol,
    centrings: elementCentrings(elements),
  };
  highlighted = null;
  preview = null;
  hiddenSymbols.clear();
  for (const s of hidden) hiddenSymbols.add(s);
  busySymbols.clear();
  for (const s of busy) busySymbols.add(s);
  checkedClasses.clear();
  for (const key of checked) checkedClasses.add(key);
  viewSets = {
    symbol: new Set(symbol?.ids ?? []),
    parts: (symbol?.parts ?? []).map((part) => new Set(part.along ?? [])),
  };
  const fallback = viewSets.symbol.size ? { kind: 'symbol' } : { kind: 'all' };
  view = validView(startView) ?? fallback;
  viewBeforeChecked = view.kind === 'checked' ? fallback : view;
  if (only && checkedClasses.size) {
    viewBeforeChecked = view;
    view = { kind: 'checked' };
  }
  for (const family of SYMMETRY_ELEMENT_FAMILIES) {
    if (family in on) families[family] = !!on[family];
  }
  updateSymmetryElements();
}

/** Draw or hide every element with this symbol ('m', '2_1', '-4', ...), in every view. */
export function setSymmetrySymbolVisible(symbol, visible) {
  setSymmetrySymbolsVisible([symbol], visible);
}

/**
 * Draw or hide every element with any of these symbols, in every view, in one
 * rebuild (a family's tick in the key). Drawing one takes it out of a busy
 * cell's defaults too.
 * @param {Iterable<string>} symbols
 * @param {boolean} visible
 */
export function setSymmetrySymbolsVisible(symbols, visible) {
  for (const symbol of symbols) {
    if (visible) {
      hiddenSymbols.delete(symbol);
      busySymbols.delete(symbol);
    } else {
      hiddenSymbols.add(symbol);
    }
  }
  updateSymmetryElements();
}

/** The symbols whose chip is off in the current view (a busy cell's in Everything included). */
export function hiddenSymmetrySymbols() {
  return [...new Set([...hiddenSymbols, ...(view.kind === 'all' ? busySymbols : [])])];
}

/** The chip settings to carry over to recomputed elements: switched off, and left out of a busy Everything. */
export function symmetrySymbolSettings() {
  return { hidden: [...hiddenSymbols], busy: [...busySymbols] };
}

/** The symbols Everything leaves out because the cell is busy (and the user has not switched them on). */
export function busySymmetrySymbols() {
  return [...busySymbols];
}

/** A view that the held elements can show, or null. */
function validView(candidate) {
  if (!candidate) return null;
  if (candidate.kind === 'all' || candidate.kind === 'checked') return { kind: candidate.kind };
  if (candidate.kind === 'symbol') return viewSets.symbol.size ? { kind: 'symbol' } : null;
  if (candidate.kind === 'direction') {
    const part = Number(candidate.part);
    return viewSets.parts[part]?.size ? { kind: 'direction', part } : null;
  }
  return null;
}

/**
 * Choose what is drawn: the symbol's elements, everything along one part's
 * direction, only the ticked entries, or everything. One rebuild; an
 * unknown or empty view is ignored.
 * @param {SymmetryView} next
 * @returns {boolean} whether the view is now `next`
 */
export function setSymmetryView(next) {
  const valid = validView(next);
  if (!valid) return false;
  if (valid.kind === 'checked' && view.kind !== 'checked') viewBeforeChecked = view;
  view = valid;
  updateSymmetryElements();
  return true;
}

/** What is drawn now: {kind, part?}. */
export function symmetryView() {
  return { ...view };
}

/**
 * Tick or untick list entries (classKeys: every copy of one element). Only
 * redraws when it changes what is drawn, i.e. under "Show only checked".
 * @param {Iterable<string>} classKeys
 * @param {boolean} on
 */
export function setSymmetryElementsChecked(classKeys, on) {
  for (const key of classKeys) {
    if (on) checkedClasses.add(key);
    else checkedClasses.delete(key);
  }
  // Everything draws them anyway; every other view adds or keeps only them.
  if (view.kind !== 'all') updateSymmetryElements();
}

/** The classKeys of the ticked entries. */
export function checkedSymmetryElements() {
  return [...checkedClasses];
}

/** Draw only the ticked entries ("Only checked"), or go back to the view before. */
export function setSymmetryShowOnlyChecked(on) {
  if ((view.kind === 'checked') === !!on) return;
  if (on) {
    viewBeforeChecked = view;
    view = { kind: 'checked' };
  } else {
    view = validView(viewBeforeChecked) ?? { kind: 'all' };
  }
  updateSymmetryElements();
}

/** Whether only the ticked entries are drawn. */
export function isSymmetryShowOnlyChecked() {
  return view.kind === 'checked';
}

/** Whether this element is drawn now (family, chip and ticks; nothing while stale). */
export function isSymmetryElementDrawn(element) {
  return !!model && !model.stale && isDrawn(element);
}

/** The symbols drawn now, in key order - what a legend lists. */
export function drawnSymmetrySymbols() {
  if (!symmetryElementsModel() || model.stale) return [];
  return sortSymbols(new Set(drawnElements().map((e) => e.symbol)));
}

function resetSettings() {
  highlighted = null;
  preview = null;
  hiddenSymbols.clear();
  busySymbols.clear();
  checkedClasses.clear();
  view = { kind: 'all' };
  viewBeforeChecked = { kind: 'all' };
  viewSets = { symbol: new Set(), parts: [] };
}

/** Forget the elements and switch every family off. */
export function hideSymmetryElements() {
  model = null;
  for (const family of SYMMETRY_ELEMENT_FAMILIES) families[family] = false;
  resetSettings();
  updateSymmetryElements();
}

/** Draw or stop drawing one family. */
export function setSymmetryElementFamily(family, on) {
  if (!(family in families)) return;
  families[family] = !!on;
  updateSymmetryElements();
}

/**
 * Switch several families at once, in one rebuild (the card's "Show symmetry
 * elements" switches all three).
 * @param {Partial<Record<'planes' | 'axes' | 'inversion', boolean>>} on
 */
export function setSymmetryElementFamilies(on) {
  for (const family of SYMMETRY_ELEMENT_FAMILIES) {
    if (family in on) families[family] = !!on[family];
  }
  updateSymmetryElements();
}

/** Which families are on. */
export function symmetryElementFamilies() {
  return { ...families };
}

/**
 * The held elements and what came with them, if they belong to the selected
 * structure; null otherwise. Also while they are stale (not drawn).
 */
export function symmetryElementsModel() {
  return model && model.structure === fileBrowser.selectedStructure ? model : null;
}

/** Whether anything is being drawn. */
export function isSymmetryElementsVisible() {
  return !!symmetryElementsModel() && !model.stale && SYMMETRY_ELEMENT_FAMILIES.some((f) => families[f]);
}

/**
 * Whether elements are held for the selected structure but not drawn, because
 * its atoms have changed since they were found. The panel offers to recompute.
 */
export function isSymmetryElementsStale() {
  return !!symmetryElementsModel() && model.stale;
}

/** Ids of the elements drawn now (family on, symbol shown, ticked if only the ticked are). */
export function drawnSymmetryElements() {
  return groups.symmetryElementsGroup ? [...groups.symmetryElementsGroup.userData.drawnIds] : [];
}

/**
 * What the scene holds, for the tests: meshes (draw calls) in the base and
 * the highlight overlay, element shapes built so far and merges run.
 */
export function symmetryElementsDrawStats() {
  const root = groups.symmetryElementsGroup;
  const base = root ? root.children.filter((c) => c.isMesh).length : 0;
  const overlay = root ? root.userData.overlay.children.length : 0;
  return { base, overlay, drawCalls: base + overlay, ...stats };
}

/**
 * Highlight some elements and dim the rest, or clear with null/empty. Only
 * drawn elements light up: an entry whose symbol is hidden by its chip (or
 * that is not ticked under "Show only checked") highlights nothing and dims
 * nothing. Hovering a list is many calls in a
 * row; each swaps materials and merges just the picked elements.
 * @param {Iterable<string> | null} ids
 */
export function highlightSymmetryElements(ids) {
  const set = ids ? new Set(ids) : null;
  highlighted = set && set.size ? set : null;
  applyHighlight(groups.symmetryElementsGroup);
}

/**
 * Show what a view would draw, over the view drawn: its elements lit (drawn
 * now or not), the rest dimmed - hovering a part of the symbol previews what
 * clicking it draws. Null ends the preview. The view, the card and the legend
 * stay as they are.
 * @param {SymmetryView | null} next
 */
export function previewSymmetryView(next) {
  const valid = next && model ? validView(next) : null;
  const ids = valid ? model.elements.filter((e) => isDrawn(e, valid)).map((e) => e.id) : [];
  preview = ids.length ? new Set(ids) : null;
  applyHighlight(groups.symmetryElementsGroup);
}

/** The ids a preview lights (previewSymmetryView), empty without one. */
export function previewedSymmetryElements() {
  return preview ? [...preview] : [];
}

/** The ids currently highlighted (drawn ones only). */
export function highlightedSymmetryElements() {
  const lit = effectiveHighlight(drawnElements());
  return lit ? [...lit] : [];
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

/**
 * The drawn elements as world-space primitives with their colour and opacity
 * as on screen, for the vector SVG export (render/SvgSceneVector.js):
 *   faces     plane fills (convex polygons, lit)
 *   polygons  flat symbols and letters (convex; `oneSided` ones only show
 *             from the side they are wound anticlockwise towards)
 *   segments  axes and plane outlines, as tubes of a radius
 *   balls     the points of -4 and -6
 *   rings     centres of symmetry (-1, and the centre of a -3): open
 *             circles from `inner` to `radius`, facing the camera
 * @returns {{faces: any[], polygons: any[], segments: any[], balls: any[], rings: any[]}}
 */
export function symmetryElementsVectorParts() {
  const out = { faces: [], polygons: [], segments: [], balls: [], rings: [] };
  const root = groups.symmetryElementsGroup;
  if (!model || !root?.visible || !root.parent) return out;
  root.updateWorldMatrix(true, false);
  const world = root.matrixWorld;
  const at = (v) => v.clone().applyMatrix4(world);
  const drawn = drawnElements();
  const lit = effectiveHighlight(drawn);
  for (const element of drawn) {
    let state = 'normal';
    if (lit) state = lit.has(element.id) ? 'hi' : 'dim';
    for (const layer of shapeOf(element).layers.values()) {
      const material = materialFor(layer.part, layer.tint, state);
      const paint = { color: material.color, alpha: material.transparent ? material.opacity : 1, label: element.text };
      for (const polygon of layer.polygons) {
        const points = polygon.map(at);
        if (layer.part === 'face') out.faces.push({ points, ...paint });
        else out.polygons.push({ points, oneSided: layer.part === 'text', ...paint });
      }
      for (const { from, to, radius } of layer.tubes) {
        out.segments.push({ from: at(from), to: at(to), radius, ...paint });
      }
      for (const { centre, radius } of layer.balls) out.balls.push({ centre: at(centre), radius, ...paint });
      for (const { centre, radius, inner } of layer.rings) out.rings.push({ centre: at(centre), radius, inner, ...paint });
    }
  }
  return out;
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

/**
 * Rebuild only if the cell has changed under the elements, or the atoms have
 * changed (or changed back) since they were found. Cheap enough per frame.
 */
export function refreshSymmetryElementsIfStale() {
  if (!model) return;
  if (!latticesMatch(model.cell, model.structure?.lattice)
    || symmetryInputsChanged(model.atoms, model.structure) !== model.stale) updateSymmetryElements();
}

/** Tell the legend when the symbols drawn have changed. */
function announceDrawnSymbols() {
  const symbols = drawnSymmetrySymbols();
  const key = symbols.join(' ');
  if (key === announcedSymbols) return;
  announcedSymbols = key;
  document.dispatchEvent(new CustomEvent(SYMMETRY_SYMBOLS_DRAWN_EVENT, { detail: { symbols } }));
}

/**
 * Rebuild the scene group from the stored state. Called from
 * updateVisualization (so the elements survive every redraw, and so a
 * structure switch drops them) and whenever a family, chip or tick changes.
 * Element shapes come from the cache: this only merges.
 */
export function updateSymmetryElements() {
  rebuild();
  announceDrawnSymbols();
}

function rebuild() {
  disposeGroup(groups.symmetryElementsGroup);
  groups.symmetryElementsGroup = null;

  // Elements describe one structure's space group in one cell. Once the
  // selection has moved on they are not out of date, they are wrong.
  const had = !!model;
  const wasStale = !!model?.stale;
  if (model && model.structure !== fileBrowser.selectedStructure) model = null;
  reconcileCell();
  if (had && !model) {
    for (const family of SYMMETRY_ELEMENT_FAMILIES) families[family] = false;
    resetSettings();
    notify();
  }
  // Atoms changed under unchanged cell: held, not drawn (see the model above).
  if (model) {
    model.stale = symmetryInputsChanged(model.atoms, model.structure);
    if (model.stale !== wasStale) document.dispatchEvent(new CustomEvent(SYMMETRY_STALE_EVENT));
  }
  if (!model) {
    shapeCache.model = null;
    shapeCache.shapes = new Map();
  }
  if (!model || model.stale || !app?.scene || !SYMMETRY_ELEMENT_FAMILIES.some((f) => families[f])) {
    if (!model) disposeMaterials();
    return;
  }
  groups.symmetryElementsGroup = buildGroup();
  app.scene.add(groups.symmetryElementsGroup);
}
