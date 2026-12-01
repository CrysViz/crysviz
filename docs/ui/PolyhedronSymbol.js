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

// The one view every symbol is drawn from: turned so no face is seen edge-on
// for the usual shapes (an octahedron shows three faces, a cube three).
const VIEW = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.52, 0.66, 0.08, 'XYZ'));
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
  const vs = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]).sub(centre).applyQuaternion(VIEW));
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
  const front = (f) => f.normal.z > 1e-6;
  const faces = [];
  const edges = [];
  const seen = new Set();
  for (const face of hull.faces) {
    if (front(face)) {
      const pts = [];
      let e = face.edge;
      do { pts.push(xy(e.head().point)); e = e.next; } while (e !== face.edge);
      const lit = face.normal.dot(LIGHT);
      faces.push({ pts, tone: lit > 0.78 ? 0 : lit > 0.42 ? 1 : 2 });
    }
    let e = face.edge;
    do {
      const twin = e.twin;
      const a = e.tail().point, b = e.head().point;
      const id = [a, b].map((p) => `${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`).sort().join('|');
      if (twin && !seen.has(id)) {
        seen.add(id);
        const f1 = front(face), f2 = front(twin.face);
        const crease = face.normal.dot(twin.face.normal) < EDGE_COS;
        if ((f1 || f2) && (crease || f1 !== f2)) edges.push({ a: xy(a), b: xy(b), outline: f1 !== f2 });
      }
      e = e.next;
    } while (e !== face.edge);
  }
  return { faces, edges };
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
    // the same colour round each triangle: no hairline seams inside a face
    ctx.strokeStyle = css(tones[f.tone], faceAlpha);
    ctx.lineWidth = Math.max(0.6, s / 128);
    ctx.stroke();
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

/** An octahedron's corners: the stand-in symbol for "polyhedra" in menus. */
export const OCTAHEDRON_POINTS = /** @type {Array<[number, number, number]>} */ (
  [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
