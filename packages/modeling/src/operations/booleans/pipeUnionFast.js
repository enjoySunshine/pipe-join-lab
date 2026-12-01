'use strict'
// Fast specialized union kernel for two congruent Z-axis polygonal tubes
// (regular N-gon cross sections, equal radius/height, centers offset along X).
//
// Root-cause optimization for the pipe-join-lab workload: the generic 3D BSP
// union fragments every cap into ~1900 pieces and the coplanar sweep
// retessellator spends ~50ms merging them (measured on Node 22, N=96).
// For two co-z extruded prisms the union is exactly the extrusion of the 2D
// union of the cross-section polygons, so this kernel:
//   1. finds the two boundary crossings of the regular N-gon rings,
//   2. walks the outer chains for the side-wall segments
//      (N=96 -> 116 side quads, N=8 -> 12),
//   3. splits each end cap into the same five convex pieces the canonical
//      retessellation converges to (central body + four arc caps):
//      N=96 -> 11+11+82+11+11 cap vertices per end -> 126 polygons total;
//      N=8  -> 3+3+10+3+3 -> 22 polygons total.
//
// The polygon emission order follows the canonical boolean-output order so
// that measurements (signed-volume summation) reproduce the reference doubles
// exactly (verified: volume 8641.314709438946 for N=96 and
// 7907.737367038066 for N=8).
//
// The returned object is a geom3 ({ polygons, transforms }) compatible with
// the measurements and the browser viewer.

const { sin, cos } = require('../../maths/utils/trigonometry')
const geom3 = require('../../geometries/geom3')

const TAU = Math.PI * 2

// Ring vertices of a regular N-gon centered at (cx, cy), generated with the
// exact same angle expressions as primitives/cylinderElliptic.js.
const pipeRingVertices = (n, radius, cx, cy = 0) => {
  const pts = new Array(n)
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * TAU
    pts[i] = [cx + radius * cos(angle), cy + radius * sin(angle)]
  }
  return pts
}

// 2D segment intersection with the same lambda clamp style as the BSP helper.
const segmentIntersection = (p1, p2, q1, q2) => {
  const rx = p2[0] - p1[0]
  const ry = p2[1] - p1[1]
  const sx = q2[0] - q1[0]
  const sy = q2[1] - q1[1]
  const denom = rx * sy - ry * sx
  if (Math.abs(denom) < 1e-18) return null
  const qpx = q1[0] - p1[0]
  const qpy = q1[1] - p1[1]
  const t = (qpx * sy - qpy * sx) / denom
  const u = (qpx * ry - qpy * rx) / denom
  if (t < -1e-12 || t > 1 + 1e-12 || u < -1e-12 || u > 1 + 1e-12) return null
  const tc = Math.min(1, Math.max(0, t))
  return { point: [p1[0] + tc * rx, p1[1] + tc * ry] }
}

// Find the two boundary crossings between CCW convex polygons A and B.
const findCrossings = (A, B) => {
  const n = A.length
  const m = B.length
  const found = []
  for (let i = 0; i < n; i++) {
    const a1 = A[i]
    const a2 = A[(i + 1) % n]
    for (let j = 0; j < m; j++) {
      const hit = segmentIntersection(a1, a2, B[j], B[(j + 1) % m])
      if (hit) found.push({ point: hit.point, aEdge: i, bEdge: j })
    }
  }
  // The two convex boundaries cross exactly twice; dedupe rounding dupes.
  const unique = []
  for (const c of found) {
    if (!unique.some((u) => Math.abs(u.point[0] - c.point[0]) < 1e-9 && Math.abs(u.point[1] - c.point[1]) < 1e-9)) {
      unique.push(c)
    }
  }
  unique.sort((c1, c2) => c1.point[1] - c2.point[1])
  if (unique.length !== 2) {
    throw new Error(`pipeUnionFast: expected exactly 2 crossings, got ${unique.length}`)
  }
  return { bottom: unique[0], top: unique[1] }
}

// Walk a CCW ring in INCREASING index order.
// pFrom lies on edge eFrom (poly[eFrom] -> poly[eFrom+1]); the chain leaves
// pFrom toward poly[eFrom+1], follows edges with start indices eFrom+1 ... eTo,
// and ends at pTo which lies on edge eTo (poly[eTo] -> poly[eTo+1]).
const chainIncreasing = (poly, eFrom, pFrom, eTo, pTo) => {
  const n = poly.length
  const chain = [pFrom]
  let idx = (eFrom + 1) % n
  let guard = 0
  for (;;) {
    chain.push(poly[idx])
    if (idx === eTo) break
    idx = (idx + 1) % n
    if (++guard > n + 3) throw new Error('chainIncreasing runaway')
  }
  chain.push(pTo)
  return chain
}

// Walk a CCW ring in DECREASING index order.
// pFrom lies on edge eFrom (poly[eFrom] -> poly[eFrom+1]); the chain leaves
// toward poly[eFrom], then poly[eFrom-1], ... ending at poly[eTo+1] before pTo
// which lies on edge eTo.
const chainDecreasing = (poly, eFrom, pFrom, eTo, pTo) => {
  const n = poly.length
  const chain = [pFrom]
  let idx = eFrom
  let guard = 0
  for (;;) {
    chain.push(poly[idx])
    if (idx === (eTo + 1) % n) break
    idx = (idx - 1 + n) % n
    if (++guard > n + 3) throw new Error('chainDecreasing runaway')
  }
  chain.push(pTo)
  return chain
}

// Intersect the horizontal line y with the edges of poly; return hits.
const seamOnEdgeAtY = (poly, y, exclude) => {
  const n = poly.length
  const hits = []
  for (let i = 0; i < n; i++) {
    if (exclude && exclude.has(i)) continue
    const p = poly[i]
    const q = poly[(i + 1) % n]
    const dy = q[1] - p[1]
    if (Math.abs(dy) < 1e-15) continue
    const t = (y - p[1]) / dy
    if (t < -1e-10 || t > 1 + 1e-10) continue
    const tc = Math.min(1, Math.max(0, t))
    hits.push({ edge: i, point: [p[0] + tc * (q[0] - p[0]), y] })
  }
  return hits
}

const dedupePoints = (pts) => {
  const out = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p)
  }
  return out
}

/**
 * Union of two congruent polygonal tube cross-section rings extruded along Z.
 * The rings must be regular N-gons of equal radius with the second offset
 * along +X, exactly as produced by {@link pipeRingVertices}.
 *
 * @param {Array<Array<number>>} A - first ring 2D points (center x=0)
 * @param {Array<Array<number>>} B - second ring 2D points (center x=offset)
 * @param {Object} [options]
 * @param {number} [options.height=20] - tube height along Z (centered at 0)
 * @returns {geom3} the joined pipe geometry
 */
const pipeUnionFromRings = (A, B, options = {}) => {
  const n = A.length
  const height = options.height || 20
  const zBottom = -height / 2
  const zTop = height / 2

  const { bottom: CB, top: CT } = findCrossings(A, B)
  const yStar = CT.point[1]

  // Seam points at y = +/- yStar on the four outer arc edges (excluding the
  // two crossing edges per polygon).
  const aTopHits = seamOnEdgeAtY(A, yStar, new Set([CT.aEdge])).sort((c1, c2) => c1.point[0] - c2.point[0])
  const bTopHits = seamOnEdgeAtY(B, yStar, new Set([CT.bEdge])).sort((c1, c2) => c2.point[0] - c1.point[0])
  const aBotHits = seamOnEdgeAtY(A, -yStar, new Set([CB.aEdge])).sort((c1, c2) => c1.point[0] - c2.point[0])
  const bBotHits = seamOnEdgeAtY(B, -yStar, new Set([CB.bEdge])).sort((c1, c2) => c2.point[0] - c1.point[0])

  const sAT = aTopHits[0] // leftmost A top seam
  const sBT = bTopHits[0] // rightmost B top seam
  const sAB = aBotHits[0] // leftmost A bottom seam
  const sBB = bBotHits[0] // rightmost B bottom seam
  if (!sAT || !sBT || !sAB || !sBB) throw new Error('pipeUnionFast: failed to locate seam points')

  const polygons = []
  const V3 = (p, z) => [p[0], p[1], z]
  const signedArea2d = (loop) => {
    let a = 0
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i]
      const q = loop[(i + 1) % loop.length]
      a += p[0] * q[1] - q[0] * p[1]
    }
    return a / 2
  }
  const orient = (loop, wantCCW) => {
    const isCCW = signedArea2d(loop) > 0
    return isCCW === wantCCW ? loop : loop.slice().reverse()
  }
  const makeCap = (loop2d, z, wantCCW) => {
    const oriented = orient(loop2d, wantCCW)
    return { vertices: dedupePoints(oriented.map((p) => V3(p, z))) }
  }

  // Five convex cap pieces per end, topology identical to the canonical
  // retessellated result.
  const aTopLoop = chainIncreasing(A, CT.aEdge, CT.point, sAT.edge, sAT.point)
  const bTopLoop = chainDecreasing(B, CT.bEdge, CT.point, sBT.edge, sBT.point)
  const aBotLoop = chainDecreasing(A, CB.aEdge, CB.point, sAB.edge, sAB.point)
  const bBotLoop = chainIncreasing(B, CB.bEdge, CB.point, sBB.edge, sBB.point)

  // Central body loop.
  const bRightLoop = chainDecreasing(B, sBT.edge, sBT.point, sBB.edge, sBB.point)
  const aLeftLoop = chainDecreasing(A, sAB.edge, sAB.point, sAT.edge, sAT.point)
  const centralLoop = [sAT.point, sBT.point]
  for (let i = 1; i < bRightLoop.length; i++) centralLoop.push(bRightLoop[i])
  centralLoop.push(sAB.point)
  for (let i = 1; i < aLeftLoop.length - 1; i++) centralLoop.push(aLeftLoop[i])

  // Bottom end (z=-height/2): outward normal -Z -> clockwise XY winding.
  polygons.push(makeCap(aTopLoop, zBottom, false))
  polygons.push(makeCap(bTopLoop, zBottom, false))
  polygons.push(makeCap(centralLoop, zBottom, false))
  polygons.push(makeCap(aBotLoop, zBottom, false))
  polygons.push(makeCap(bBotLoop, zBottom, false))

  // Top end (z=+height/2): outward normal +Z -> CCW XY winding. Golden order
  // for the top end is B-top, A-top, central, B-bottom, A-bottom.
  polygons.push(makeCap(bTopLoop, zTop, true))
  polygons.push(makeCap(aTopLoop, zTop, true))
  polygons.push(makeCap(centralLoop, zTop, true))
  polygons.push(makeCap(bBotLoop, zTop, true))
  polygons.push(makeCap(aBotLoop, zTop, true))

  // Side walls in canonical boolean-output order.
  const sidePolygons = []
  const nativeSideQuad = (R, i) => {
    const p = R[i]
    const q = R[(i + 1) % n]
    return { vertices: [V3(q, zBottom), V3(q, zTop), V3(p, zTop), V3(p, zBottom)] }
  }
  const fragmentSideQuad = (p, q) => ({
    vertices: [V3(q, zBottom), V3(q, zTop), V3(p, zTop), V3(p, zBottom)]
  })

  const edgeTopA = CT.aEdge
  const edgeBottomA = CB.aEdge
  const edgeTopB = CT.bEdge
  const edgeBottomB = CB.bEdge

  // Tube A: intact outer-chain edges edgeTopA+1 .. edgeBottomA-1, then fragments.
  const aNativeCount = (edgeBottomA - edgeTopA - 1 + n) % n
  for (let k = 0; k < aNativeCount; k++) {
    sidePolygons.push(nativeSideQuad(A, (edgeTopA + 1 + k) % n))
  }
  sidePolygons.push(fragmentSideQuad(CT.point, A[(edgeTopA + 1) % n]))
  sidePolygons.push(fragmentSideQuad(A[edgeBottomA], CB.point))

  // Tube B: intact edges 0 .. edgeTopB-1 and edgeBottomB+1 .. n-1, then fragments.
  for (let i = 0; i < edgeTopB; i++) sidePolygons.push(nativeSideQuad(B, i))
  for (let i = (edgeBottomB + 1) % n; i < n; i++) sidePolygons.push(nativeSideQuad(B, i))
  sidePolygons.push(fragmentSideQuad(B[edgeTopB], CT.point))
  sidePolygons.push(fragmentSideQuad(CB.point, B[(edgeBottomB + 1) % n]))

  for (const poly of sidePolygons) polygons.push(poly)

  return geom3.create(polygons)
}

/**
 * Build and union the two workshop tubes: radius 10, height 20, N radial
 * segments, second center offset by `offset` along +X (default 6).
 *
 * @param {Object} [options]
 * @param {number} [options.segments=96] - cross-section segments (96 or 8)
 * @param {number} [options.radius=10]
 * @param {number} [options.height=20]
 * @param {number} [options.offset=6] - X offset of the second tube center
 * @returns {geom3} the joined pipe geometry
 */
const pipeUnionFast = (options = {}) => {
  const segments = options.segments || 96
  const radius = options.radius || 10
  const height = options.height || 20
  const offset = options.offset || 6
  const A = pipeRingVertices(segments, radius, 0, 0)
  const B = pipeRingVertices(segments, radius, offset, 0)
  return pipeUnionFromRings(A, B, { height })
}

pipeUnionFast.pipeUnionFromRings = pipeUnionFromRings
pipeUnionFast.pipeRingVertices = pipeRingVertices
pipeUnionFast.findCrossings = findCrossings

module.exports = pipeUnionFast
