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
// symmetry. Moving atoms without changing the cell does not: the elements
// stay those of the structure as it was found, like the wedge.
//
// The symbols follow the space-group diagrams, set where each axis leaves the
// cell and facing along it, so looking down an axis shows them as the tables
// do: a lens for 2, a triangle for 3, a square for 4, a hexagon for 6. A screw
// axis n_m gets n/gcd(n,m) barbs turning in its screw sense - 4₁ four, 4₂ two;
// 6₁ six, 6₂ three, 6₃ two - and its subscript m beside the symbol. Each
// symbol sits just OUTSIDE its face, on the axis extended: at a cubic corner a
// dozen axes meet, and each then stands off along its own axis instead of on
// one point. A glide plane has a dashed outline (dash-dot for n, d, e and g)
// and its letter on the plane, by the edge. Rotoinversions get an open polygon
// at their inversion point, -1 a ball.
//
// Geometry: every element is turned into flat polygons, tubes and balls once
// (cached per element and cell) and the drawn ones are merged into one mesh
// per (part, tint) - a handful of draw calls for a cubic group with
// everything on. A family toggle or a symbol chip only re-merges; a highlight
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

/** Fired whenever what is drawn changes from outside the panel (dropped on a structure switch). */
export const SYMMETRY_ELEMENTS_EVENT = 'crysviz:symmetry-elements-changed';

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
const PART_ORDER = { face: 0, solid: 1, text: 2, ball: 3 };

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

/** Ids of the elements asked to be highlighted, or null for no highlight. */
/** @type {Set<string> | null} */
let highlighted = null;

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
 *   text   glide letters and screw subscripts: unlit and one-sided - each
 *          is laid twice, back to back, so it reads the right way round from
 *          either side
 *   ball   inversion points: lit, so they read as points in space
 */
function materialFor(part, tint, state) {
  const key = `${part}:${tint}:${state}`;
  let material = materials.get(key);
  const opacity = stateOpacity(part, state);
  if (!material) {
    if (part === 'solid' || part === 'text') {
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
    /** @type {{positions: Float32Array, normals: Float32Array | null} | null} */
    this.arrays = null;
  }

  polygon(points) {
    if (points.length >= 3) this.polygons.push(points);
  }

  tube(from, to, radius, segments = ROUND_SEGMENTS) {
    if (from.distanceTo(to) > 1e-9) this.tubes.push({ from, to, radius, segments });
  }

  /**
   * A dashed tube following `pattern` ([dash, gap, dash, gap, ...], repeated),
   * centred on the segment.
   */
  dashedTube(from, to, radius, pattern) {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (!(length > 1e-9)) return;
    axis.divideScalar(length);
    const period = pattern.reduce((a, b) => a + b, 0);
    const lastGap = pattern[pattern.length - 1];
    const count = Math.max(1, Math.floor((length + lastGap) / period));
    let at = (length - (count * period - lastGap)) / 2;
    for (let i = 0; i < count; i += 1) {
      for (let k = 0; k < pattern.length; k += 2) {
        const end = Math.min(length, at + pattern[k]);
        if (at >= 0 && end > at) {
          this.tube(from.clone().addScaledVector(axis, at), from.clone().addScaledVector(axis, end), radius, 6);
        }
        at += pattern[k] + pattern[k + 1];
      }
    }
  }

  ball(centre, radius) {
    this.balls.push({ centre, radius });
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
    this.arrays = {
      positions: new Float32Array(positions),
      normals: lit ? new Float32Array(normals) : null,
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

/** The lens of a 2-fold: two arcs meeting in points on the x axis. */
function lensPoints(radius) {
  const width = radius * 0.42;
  const out = [];
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const s = 1 - (2 * i) / steps;
    out.push([radius * s, width * (1 - s * s)]);
  }
  for (let i = 1; i < steps; i += 1) {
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

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

/**
 * The barbs of a screw symbol n_m, sweeping round in the screw's sense (`turn`
 * +1 anticlockwise about the axis, -1 clockwise). n/gcd(n,m) of them, on
 * evenly spaced vertices, so the screws of one order tell apart in 3D:
 * 4₁ 4 barbs, 4₂ 2; 6₁ 6, 6₂ 3, 6₃ 2.
 */
function screwBarbs(order, screw, radius, turn) {
  const tips = order === 2
    ? [[radius, 0], [-radius, 0]]
    : polygonPoints(order, radius, order === 4 ? Math.PI / 4 : 0);
  const count = order / gcd(order, screw);
  const step = tips.length / count;
  const out = [];
  for (let k = 0; k < count; k += 1) {
    const [x, y] = tips[k * step];
    const r = Math.hypot(x, y);
    const rx = x / r;
    const ry = y / r;
    const tx = -ry * turn;
    const ty = rx * turn;
    const tri = [
      [x - 0.3 * radius * rx, y - 0.3 * radius * ry],
      [x + 0.75 * radius * tx + 0.05 * radius * rx, y + 0.75 * radius * ty + 0.05 * radius * ry],
      [x + 0.12 * radius * rx, y + 0.12 * radius * ry],
    ];
    out.push(turn > 0 ? tri : [tri[0], tri[2], tri[1]]);
  }
  return out;
}

/** An open ring: the band between an outline and the same outline scaled in, as quads. */
function ring(points, inner) {
  const quads = [];
  for (let k = 0; k < points.length; k += 1) {
    const a = points[k];
    const b = points[(k + 1) % points.length];
    quads.push([a, b, [b[0] * inner, b[1] * inner], [a[0] * inner, a[1] * inner]]);
  }
  return quads;
}

// ---------------------------------------------------------------------------
// Letters: a small stroke font for the glide letters and screw subscripts
// ---------------------------------------------------------------------------

/** Points of an ellipse arc (degrees, anticlockwise from +x). */
function arc(cx, cy, rx, ry, from, to, steps = 10) {
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return out;
}

// Strokes in a box 0.6 wide, baseline 0, x-height 0.62, cap height 1.
const BOWL = (from, to) => arc(0.3, 0.31, 0.26, 0.31, from, to, 14);
const STROKES = {
  1: [[[0.12, 0.78], [0.34, 1], [0.34, 0]]],
  2: [[...arc(0.3, 0.72, 0.26, 0.28, 160, -30, 8), [0.04, 0], [0.58, 0]]],
  3: [arc(0.29, 0.75, 0.25, 0.25, 150, -90, 9), arc(0.29, 0.25, 0.28, 0.25, 90, -150, 9)],
  4: [[[0.46, 0], [0.46, 1], [0.02, 0.3], [0.6, 0.3]]],
  5: [[[0.55, 1], [0.1, 1], [0.06, 0.55], ...arc(0.3, 0.32, 0.27, 0.32, 120, -150, 9)]],
  a: [BOWL(0, 360), [[0.56, 0.62], [0.56, 0]]],
  b: [BOWL(0, 360), [[0.04, 1], [0.04, 0]]],
  c: [BOWL(40, 320)],
  d: [BOWL(0, 360), [[0.56, 1], [0.56, 0]]],
  e: [[[0.04, 0.33], [0.56, 0.33], ...arc(0.3, 0.31, 0.26, 0.31, 0, 320, 13)]],
  g: [BOWL(0, 360), [[0.56, 0.62], ...arc(0.3, -0.06, 0.26, 0.2, 0, -160, 8)]],
  n: [[[0.04, 0], [0.04, 0.62]], [[0.04, 0.4], ...arc(0.3, 0.36, 0.26, 0.26, 160, 0, 8), [0.56, 0]]],
};

/** Width of a character in the stroke font, in units of its height. */
const CHAR_WIDTH = 0.6;

/**
 * A character as convex quads (one per stroke segment, square-capped so the
 * joins close), scaled to `height`, its box's bottom-left at (x0, y0).
 */
function strokeChar(char, height, x0, y0, weight = 0.13) {
  const strokes = STROKES[char];
  if (!strokes) return [];
  const w = (weight * height) / 2;
  const quads = [];
  for (const line of strokes) {
    for (let k = 0; k + 1 < line.length; k += 1) {
      const [ax, ay] = line[k];
      const [bx, by] = line[k + 1];
      const len = Math.hypot(bx - ax, by - ay) * height;
      if (!(len > 1e-9)) continue;
      const dx = ((bx - ax) * height) / len;
      const dy = ((by - ay) * height) / len;
      const sx = x0 + ax * height - dx * w;
      const sy = y0 + ay * height - dy * w;
      const ex = x0 + bx * height + dx * w;
      const ey = y0 + by * height + dy * w;
      // Anticlockwise: start-right, end-right, end-left, start-left.
      quads.push([[sx + dy * w, sy - dx * w], [ex + dy * w, ey - dx * w], [ex - dy * w, ey + dx * w],
        [sx - dy * w, sy + dx * w]]);
    }
  }
  return quads;
}

/**
 * Lay `text` in the plane (right, up) with its box's bottom-left at `origin`,
 * readable from the side right x up points to (the text material is
 * one-sided). `twoSided` adds its mirror image back to back, readable from
 * the other side; `lift` stands each copy that far off the plane towards its
 * reader, so a plane's own translucent face never washes its letter out.
 */
function layText(layer, text, origin, right, up, height, { twoSided = false, lift = 0 } = {}) {
  const quads = [];
  [...text].forEach((char, i) => quads.push(...strokeChar(char, height, i * CHAR_WIDTH * height * 1.1, 0)));
  const width = text.length * CHAR_WIDTH * height * 1.1;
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
    ball: symbol * 0.42,
    // How far a symbol stands off its face along the axis.
    lift: symbol * 0.55,
    dash: clamp(shortest * 0.03, 0.09, 0.3),
    letter: symbol * 1.5,
    subscript: symbol * 0.75,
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

/** Dash pattern of a glide plane's outline: dashed for a, b, c; dash-dot for n, e, g; dash-dot-dot for d. */
function dashPattern(letter, dash) {
  const gap = dash * 0.7;
  const dot = dash * 0.25;
  if ('abc'.includes(letter)) return [dash, gap];
  if (letter === 'd') return [dash, gap * 0.6, dot, gap * 0.6, dot, gap * 0.6];
  return [dash, gap * 0.7, dot, gap * 0.7];
}

function buildPlane(shape, element, lattice, size) {
  const tint = element.kind === 'mirror' ? 'mirror' : 'glide';
  const corners = element.polygon.map((p) => cart(p, lattice));
  shape.layer('face', tint).polygon(corners);

  // The outline is what carries the plane at low opacity, and its style is
  // what tells a glide from a mirror at a glance: solid for m, dashed for a
  // glide - the tables' own convention.
  const edges = shape.layer('solid', tint);
  for (let k = 0; k < corners.length; k += 1) {
    const a = corners[k];
    const b = corners[(k + 1) % corners.length];
    if (element.kind === 'mirror') edges.tube(a, b, size.outlineRadius, 6);
    else edges.dashedTube(a, b, size.outlineRadius, dashPattern(element.symbol, size.dash));
  }
  if (element.kind === 'glide') layGlideLetter(shape.layer('text', tint), element, corners, lattice, size);
}

/**
 * The glide letter, on the plane by its lowest edge: "up" is the cell axis
 * lying most in the plane (c first), so letters stand upright the way the
 * cell does. Along that edge it sits by the plane's position, so the letters
 * of a stack of parallel planes (b, a, b, a at z = 0, ¼, ½, ¾) stand side by
 * side when you look through the stack instead of on top of each other.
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
  const width = CHAR_WIDTH * height;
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
  /** @type {number[][][]} */
  const glyph = [symbolOutline(element.order, radius)];
  if (element.screw) {
    // A screw n_m turns right-handed for m < n/2, left-handed for m > n/2;
    // 2_1, 4_2, 6_3 are neither and keep the right-handed barbs.
    const turn = element.screw * 2 > element.order ? -1 : 1;
    glyph.push(...screwBarbs(element.order, element.screw, radius, turn));
  }
  solid.glyph(glyph, start, e1, e2);
  solid.glyph(glyph, end, e1, e2);

  // The subscript, low and right of the symbol as it is written (4₂), facing
  // out of the cell like the symbol: looking down the axis shows the near
  // end's digit, not also the far end's mirrored through it.
  if (element.screw) {
    const text = shape.layer('text', 'axis');
    const h = size.subscript;
    for (const [centre, outward] of [[start, -1], [end, 1]]) {
      const right = e1.clone().multiplyScalar(outward);
      const origin = centre.clone().addScaledVector(right, radius * 1.15).addScaledVector(e2, -radius * 0.9 - h * 0.55);
      layText(text, String(element.screw), origin, right, e2, h);
    }
  }
}

function buildPoint(shape, element, lattice, size) {
  const centre = cart(element.point, lattice);
  const balls = shape.layer('ball', 'inversion');

  if (element.kind === 'rotoinversion' && !element.centreOnly) {
    // The open n-gon at the inversion point, on a short stub of its axis
    // clipped to the cell, with the -n's own mark inside: -4 holds the lens
    // of its 2-fold, -6 the triangle of its 3-fold, -3 its centre of
    // symmetry (the -1 there is folded into the -3, see symmetryElements.js).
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
    const radius = size.symbol * 0.9;
    const glyph = ring(symbolOutline(element.order, radius), 0.62);
    if (element.order === 4) glyph.push(lensPoints(radius * 0.5));
    if (element.order === 6) glyph.push(polygonPoints(3, radius * 0.45, 0));
    solid.glyph(glyph, centre, e1, e2);
    // A -3's point is a centre of symmetry and gets the full -1 ball; the
    // point of a -4 or -6 is not, and gets a smaller one.
    balls.ball(centre, element.centre ? size.ball : size.ball * 0.6);
  } else {
    // A -1, or the centre of a -3 whose axis leaves the cell right there
    // (drawn with the neighbouring cell's picture, not this one's).
    balls.ball(centre, size.ball);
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
  if (element.family === 'planes') buildPlane(shape, element, model.lattice, size);
  else if (element.family === 'axes') buildAxis(shape, element, model.lattice, size);
  else buildPoint(shape, element, model.lattice, size);
  stats.shapeBuilds += 1;
  shapeCache.shapes.set(element.id, shape);
  return shape;
}

// ---------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------

/** The elements drawn now: family on, symbol not hidden. */
function drawnElements() {
  if (!model) return [];
  return model.elements.filter((e) => families[e.family] && !hiddenSymbols.has(e.symbol));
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
    const mesh = new THREE.Mesh(geometry, materialFor(part, tint, state));
    mesh.userData.symPart = part;
    mesh.userData.symTint = tint;
    mesh.userData.symLayer = state === 'hi' ? 'hi' : 'base';
    mesh.userData.symIds = [...ids];
    mesh.renderOrder = (part === 'face' ? 1 : 0) + (state === 'hi' ? 2 : 0);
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
  const lit = effectiveHighlight(drawn);
  const state = lit ? 'dim' : 'normal';
  for (const mesh of root.children) {
    if (mesh.isMesh) mesh.material = materialFor(mesh.userData.symPart, mesh.userData.symTint, state);
  }
  const key = lit ? [...lit].sort().join(' ') : '';
  if (key === root.userData.highlightKey) return;
  root.userData.highlightKey = key;
  const overlay = root.userData.overlay;
  for (const mesh of [...overlay.children]) {
    mesh.geometry.dispose();
    overlay.remove(mesh);
  }
  if (!lit) return;
  for (const mesh of mergedMeshes(drawn.filter((e) => lit.has(e.id)), 'hi')) overlay.add(mesh);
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
 * @param {Partial<Record<string, boolean>>} [options.families] families to
 *   switch on or off with them; the others keep their state
 */
export function showSymmetryElements({ elements, lattice, structure, info = null, hidden = [], families: on = {} }) {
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
  for (const family of SYMMETRY_ELEMENT_FAMILIES) {
    if (family in on) families[family] = !!on[family];
  }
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

/** Ids of the elements drawn now (family on, symbol shown). */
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
 * drawn elements light up: an entry whose symbol is hidden by its chip
 * highlights nothing and dims nothing. Hovering a list is many calls in a
 * row; each swaps materials and merges just the picked elements.
 * @param {Iterable<string> | null} ids
 */
export function highlightSymmetryElements(ids) {
  const set = ids ? new Set(ids) : null;
  highlighted = set && set.size ? set : null;
  applyHighlight(groups.symmetryElementsGroup);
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
 *   balls     inversion centres
 * @returns {{faces: any[], polygons: any[], segments: any[], balls: any[]}}
 */
export function symmetryElementsVectorParts() {
  const out = { faces: [], polygons: [], segments: [], balls: [] };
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

/** Rebuild only if the cell has changed under the elements. Cheap enough per frame. */
export function refreshSymmetryElementsIfStale() {
  if (model && !latticesMatch(model.cell, model.structure?.lattice)) updateSymmetryElements();
}

/**
 * Rebuild the scene group from the stored state. Called from
 * updateVisualization (so the elements survive every redraw, and so a
 * structure switch drops them) and whenever a family or chip is toggled.
 * Element shapes come from the cache: this only merges.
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
  if (!model) {
    shapeCache.model = null;
    shapeCache.shapes = new Map();
  }
  if (!model || !app?.scene || !SYMMETRY_ELEMENT_FAMILIES.some((f) => families[f])) {
    if (!model) disposeMaterials();
    return;
  }
  groups.symmetryElementsGroup = buildGroup();
  app.scene.add(groups.symmetryElementsGroup);
}
