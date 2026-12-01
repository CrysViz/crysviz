// A polyhedron as a small flat symbol for legends (2D canvas): the convex
// hull of its corners seen from one fixed oblique angle, the faces in three
// tones of its colour (lit, mid, shade), the real edges as thin lines and
// the outline thicker. No atoms or bonds — at legend size (a few tens of
// pixels) a rendered polyhedron with its atoms is too small to read, while
// the shape alone is. The symbol is the polyhedron's own shape, so an
// octahedron reads as one and a clathrate cage as its cage; drawn as vector
// paths it stays crisp at any size (the image export repaints it at the
// output resolution).

import * as THREE from '../external/three/three.module.js';
import { ConvexHull } from '../external/three/ConvexHull.js';

// Every symbol is drawn in a canonical pose, whatever its tilt in the
// crystal: its most symmetric corner or face axis (the highest n-fold
// rotation that maps the corners onto themselves) is turned straight up — an
// octahedron stands on a corner (4-fold), a cube on a face (4-fold), a
// tetrahedron on a corner, a trigonal prism on a triangle; ties go to a
// corner, then to the axis nearest the crystal's up — then the shape is
// turned a little about the vertical (seen square on, an octahedron is a
// flat diamond) and tipped slightly towards the viewer: a gentle
// three-quarter view rather than a steep one.
const UP = new THREE.Vector3(0, 0, 1);       // crystal up
const SCREEN_UP = new THREE.Vector3(0, 1, 0);
const TURN = 0.42;  // rad about the vertical, off square-on
const TILT = 0.26;  // rad, the top tipped towards the viewer
const LIGHT = new THREE.Vector3(-0.45, 0.7, 1).normalize();
const EDGE_COS = Math.cos(THREE.MathUtils.degToRad(2)); // flatter: a seam, not an edge

/**
 * The symbol's geometry for corner points (any frame, any size): visible
 * faces with a tone (0 lit, 1 mid, 2 shade) and edges, in a unit disc,
 * y up.
 * @param {Array<[number, number, number]>} points
 * @returns {{faces: Array<{pts: Array<[number, number]>, tone: number}>,
 *            edges: Array<{a: [number, number], b: [number, number], outline: boolean}>} | null}
 */
export function polyhedronSymbolShape(points) {
  if (!points || points.length < 4) return null;
  const centre = new THREE.Vector3();
  for (const p of points) centre.add(new THREE.Vector3(p[0], p[1], p[2]));
  centre.multiplyScalar(1 / points.length);
  const vs = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]).sub(centre));
  const pose = canonicalPose(vs);
  if (pose) for (const v of vs) v.applyQuaternion(pose);
  let radius = 0;
  for (const v of vs) radius = Math.max(radius, Math.hypot(v.x, v.y));
  if (!(radius > 1e-9)) return null;
  for (const v of vs) v.multiplyScalar(1 / radius);
  let hull;
  try {
    hull = new ConvexHull().setFromPoints(vs);
  } catch {
    return null; // flat or degenerate
  }
  if (!hull.faces.length) return null;
  const xy = (v) => /** @type {[number, number]} */ ([v.x, v.y]);
  // The hull is triangles: the ones in one plane make one face (a hexagon,
  // a square), drawn as one polygon — no seams inside it.
  /** @type {Array<{normal: THREE.Vector3, faces: Set<any>}>} */
  const groups = [];
  const groupOf = new Map();
  for (const face of hull.faces) {
    let g = groups.find((x) => x.normal.dot(face.normal) > EDGE_COS);
    if (!g) groups.push(g = { normal: face.normal.clone(), faces: new Set() });
    g.faces.add(face);
    groupOf.set(face, g);
  }
  const front = (g) => g.normal.z > 1e-6;
  const faces = [];
  for (const g of groups) {
    if (!front(g)) continue;
    // its outline: the half-edges whose twin lies in another face, chained
    const nextFrom = new Map();
    for (const f of g.faces) {
      let e = f.edge;
      do { if (groupOf.get(e.twin?.face) !== g) nextFrom.set(e.tail(), e); e = e.next; } while (e !== f.edge);
    }
    const start = nextFrom.values().next().value;
    if (!start) continue;
    const pts = [];
    let e = start;
    for (let k = 0; k <= nextFrom.size && e; k++) {
      pts.push(xy(e.head().point));
      e = nextFrom.get(e.head());
      if (e === start) break;
    }
    const lit = g.normal.dot(LIGHT);
    faces.push({ pts, tone: lit > 0.78 ? 0 : lit > 0.42 ? 1 : 2 });
  }
  const edges = [];
  const seen = new Set();
  for (const face of hull.faces) {
    let e = face.edge;
    do {
      const twin = e.twin;
      if (twin && !seen.has(twin)) {
        seen.add(e);
        const g1 = groupOf.get(face), g2 = groupOf.get(twin.face);
        const f1 = front(g1), f2 = front(g2);
        if (g1 !== g2 && (f1 || f2)) edges.push({ a: xy(e.tail().point), b: xy(e.head().point), outline: f1 !== f2 });
      }
      e = e.next;
    } while (e !== face.edge);
  }
  return { faces, edges };
}

/**
 * The rotation to the canonical pose (see UP above) for corner vectors about
 * the centre, or null when they have no hull.
 * @param {THREE.Vector3[]} vs
 */
function canonicalPose(vs) {
  let hull;
  try {
    hull = new ConvexHull().setFromPoints(vs);
  } catch {
    return null;
  }
  if (!hull.faces.length) return null;
  // Up: the candidate axis (corner directions, then face normals) of the
  // highest rotational symmetry; ties keep the earlier (a corner), then the
  // one nearest the crystal's up.
  let radius = 0;
  for (const v of vs) radius = Math.max(radius, v.length());
  const tol = 0.08 * radius;
  /** @type {THREE.Vector3[]} */
  const axes = [];
  const addAxis = (a) => {
    if (a.length() < 1e-9) return;
    const u = a.clone().normalize();
    if (!axes.some((b) => b.dot(u) > 0.999)) axes.push(u);
  };
  for (const v of vs) addAxis(v);
  for (const f of hull.faces) addAxis(f.normal);
  const order = (u) => {
    for (const n of [6, 5, 4, 3, 2]) {
      const q = new THREE.Quaternion().setFromAxisAngle(u, (2 * Math.PI) / n);
      const maps = vs.every((v) => {
        const w = v.clone().applyQuaternion(q);
        return vs.some((x) => x.distanceTo(w) < tol);
      });
      if (maps) return n;
    }
    return 1;
  };
  let up = null, bestOrder = 0, bestZ = -Infinity;
  for (const u of axes) {
    const n = order(u);
    if (n > bestOrder || (n === bestOrder && u.z > bestZ + 1e-6 && n === 1)) {
      up = u; bestOrder = n; bestZ = u.z;
    } else if (n === bestOrder && n > 1 && u.z > bestZ + 1e-6 && up && axisKind(up, vs) === axisKind(u, vs)) {
      up = u; bestZ = u.z; // same symmetry and kind: the one nearest crystal up
    }
  }
  if (!up) up = UP.clone();
  // crystal → screen: x stays, z (up) becomes y, -y comes towards the viewer
  const toScreen = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const upScreen = up.clone().applyQuaternion(toScreen);
  const q = new THREE.Quaternion().setFromUnitVectors(upScreen, SCREEN_UP).multiply(toScreen);
  // Turn about the vertical: a corner farthest from the axis (a corner of
  // the "equator") goes TURN off straight towards the viewer. Of several
  // equally far (symmetric, or mirror pairs), the one at the smallest
  // azimuth — the geometry decides, not the order the corners come in, so
  // equal polyhedra always come out alike.
  const ws = vs.map((v) => v.clone().applyQuaternion(q));
  const far = Math.max(...ws.map((w) => Math.hypot(w.x, w.z)));
  const azimuth = (w) => (Math.atan2(w.x, w.z) + 2 * Math.PI) % (2 * Math.PI);
  let ref = null;
  for (const w of ws) {
    if (far < 1e-9 || Math.hypot(w.x, w.z) < far - 0.02 * radius) continue;
    if (!ref || azimuth(w) < azimuth(ref) - 1e-6) ref = w;
  }
  const spin = ref ? TURN - Math.atan2(ref.x, ref.z) : TURN;
  const turn = new THREE.Quaternion().setFromAxisAngle(SCREEN_UP, spin);
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), TILT);
  return tilt.multiply(turn).multiply(q);
}

/** Whether an axis runs through a corner ('corner') or not ('face'). */
function axisKind(u, vs) {
  return vs.some((v) => v.length() > 1e-9 && v.clone().normalize().dot(u) > 0.999) ? 'corner' : 'face';
}

/** sRGB hex → [r, g, b] in 0..1. */
function rgbOf(hex) {
  const v = parseInt(String(hex).replace('#', '').slice(0, 6), 16) || 0;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
const mix = (c, t, w) => c.map((x, k) => x + (t[k] - x) * w);
const css = (c, a = 1) => `rgba(${c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)).join(', ')}, ${a})`;

/**
 * Paint a symbol into a canvas (cleared first), centred, filling most of it.
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<typeof polyhedronSymbolShape>} shape
 * @param {string} hex face colour (sRGB, as drawn in the scene)
 * @param {{alpha?: number}} [options] alpha: the faces' opacity (the
 *   outline stays, so a light see-through polyhedron still reads)
 */
export function drawPolyhedronSymbol(canvas, shape, hex, { alpha = 1 } = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const s = Math.min(canvas.width, canvas.height);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!shape) return;
  const r = s * 0.43, cx = canvas.width / 2, cy = canvas.height / 2;
  const at = (p) => [cx + p[0] * r, cy - p[1] * r];
  const base = rgbOf(hex);
  const white = [1, 1, 1], black = [0, 0, 0];
  const tones = [mix(base, white, 0.28), base, mix(base, black, 0.3)];
  const faceAlpha = Math.max(0.15, Math.min(1, alpha));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const f of shape.faces) {
    ctx.beginPath();
    f.pts.forEach((p, k) => { const [x, y] = at(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = css(tones[f.tone], faceAlpha);
    ctx.fill();
  }
  const ink = mix(base, black, 0.62);
  for (const outline of [false, true]) {
    ctx.beginPath();
    for (const e of shape.edges) {
      if (e.outline !== outline) continue;
      const [x1, y1] = at(e.a), [x2, y2] = at(e.b);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.strokeStyle = css(ink, outline ? 0.95 : 0.55);
    ctx.lineWidth = outline ? Math.max(1.2, s / 30) : Math.max(0.8, s / 64);
    ctx.stroke();
  }
}

/**
 * A merged legend row's swatch: the symbol in its first colour (the
 * strongest), a little smaller, over a strip of all the row's colours.
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<typeof polyhedronSymbolShape>} shape
 * @param {string[]} hexes the strongest first
 * @param {{alpha?: number}} [options]
 */
export function drawPolyhedronSymbolStrip(canvas, shape, hexes, options = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const size = Math.round(Math.min(canvas.width, canvas.height) * 0.8);
  const tmp = document.createElement('canvas');
  tmp.width = size;
  tmp.height = size;
  drawPolyhedronSymbol(tmp, shape, hexes[0], options);
  ctx.drawImage(tmp, (canvas.width - size) / 2, 0);
  const n = hexes.length;
  const x0 = canvas.width * 0.12, w = (canvas.width * 0.76) / n;
  const y = canvas.height * 0.84, h = Math.max(2, canvas.height * 0.12);
  hexes.forEach((hex, k) => {
    ctx.fillStyle = hex;
    ctx.fillRect(x0 + k * w, y, Math.max(1, w - Math.max(1, canvas.width / 96)), h);
  });
}

/** An octahedron's corners: the stand-in symbol for "polyhedra" in menus. */
export const OCTAHEDRON_POINTS = /** @type {Array<[number, number, number]>} */ (
  [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
