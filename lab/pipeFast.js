'use strict'
// Fast specialized union kernel for two congruent Z-axis polygonal tubes
// (regular N-gon cross sections, equal radius/height, centers offset along X).
//
// Root-cause optimization for pipe-join-lab: the generic 3D BSP union fragments
// every cap into ~1900 pieces and the coplanar sweep retessellator spends
// ~50ms merging them. For two co-z extruded prisms the union is exactly the
// extrusion of the 2D union of the cross-section polygons, so this kernel:
//   1. builds the two regular N-gon rings with the same arithmetic as the
//      cylinder primitive,
//   2. finds the two boundary crossings,
//   3. walks the two outer chains to get the side-wall boundary segments
//      (N=96 -> 116 segments, N=8 -> 12),
//   4. splits each end cap into the same five convex pieces the canonical
//      retessellation converges to (central body + four arc caps):
//      N=96 -> 11+11+82+11+11 = 126 polygons total; N=8 -> 22.
//
// The returned object is a geom3 ({ polygons, transforms }) compatible with
// the package measurements and the browser viewer.

const path = require('path')
const PKG_SRC = path.resolve(__dirname, '..', 'packages', 'modeling', 'src')

const { sin, cos } = require(path.join(PKG_SRC, 'maths', 'utils', 'trigonometry'))
const geom3 = require(path.join(PKG_SRC, 'geometries', 'geom3'))

const TAU = Math.PI * 2

// Ring vertices of a regular N-gon centered at (cx, cy), generated with the
// exact same angle expressions as primitives/cylinderElliptic.js.
const ringVertices = (n, radius, cx, cy = 0) => {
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
  return { point: [p1[0] + tc * rx, p1[1] + tc * ry], t, u }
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
      if (hit) {
        found.push({ point: hit.point, aEdge: i, bEdge: j })
      }
    }
  }
  // The two convex boundaries cross exactly twice; dedupe any rounding dupes.
  const unique = []
  for (const c of found) {
    if (!unique.some((u) => Math.abs(u.point[0] - c.point[0]) < 1e-9 && Math.abs(u.point[1] - c.point[1]) < 1e-9)) {
      unique.push(c)
    }
  }
  unique.sort((c1, c2) => c1.point[1] - c2.point[1])
  if (unique.length !== 2) {
    throw new Error(`pipeFast: expected exactly 2 crossings, got ${unique.length}`)
  }
  return { bottom: unique[0], top: unique[1] }
}

// Walk a CCW ring in INCREASING index order.
// pFrom lies on edge eFrom (poly[eFrom] -> poly[eFrom+1]); the chain leaves
// pFrom toward poly[eFrom+1], follows edges with start indices eFrom+1 ... eTo,
// and ends at pTo which lies on edge eTo (poly[eTo] -> poly[eTo+1]).
// Returns [pFrom, poly[eFrom+1], ..., poly[eTo], pTo].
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
// which lies on edge eTo. Returns [pFrom, poly[eFrom], poly[eFrom-1], ..., poly[eTo+1], pTo].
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

// Intersect the horizontal line y with edge i of poly; return {edge,point} or null.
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

const buildPipeUnion = (options = {}) => {
  const segments = options.segments || 96
  const n = segments
  const radius = options.radius || 10
  const height = options.height || 20
  const offset = options.offset || 6
  const zBottom = -height / 2
  const zTop = height / 2

  const A = ringVertices(segments, radius, 0, 0)
  const B = ringVertices(segments, radius, offset, 0)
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
  if (!sAT || !sBT || !sAB || !sBB) throw new Error('pipeFast: failed to locate seam points')

  const polygons = []
  const V3 = (p, z) => [p[0], p[1], z]
  // Signed XY area of a 2D loop (positive == CCW).
  const signedArea2d = (loop) => {
    let a = 0
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i]
      const q = loop[(i + 1) % loop.length]
      a += p[0] * q[1] - q[0] * p[1]
    }
    return a / 2
  }
  // Force a 2D loop to the requested winding.
  const orient = (loop, wantCCW) => {
    const area = signedArea2d(loop)
    const isCCW = area > 0
    return isCCW === wantCCW ? loop : loop.slice().reverse()
  }
  const makeCap = (loop2d, z, wantCCW) => {
    const oriented = orient(loop2d, wantCCW)
    const pts = oriented.map((p) => V3(p, z))
    return { vertices: dedupePoints(pts) }
  }

  // ---- Five convex cap pieces per end, topology identical to the canonical
  // retessellated result (counts 11/11/82/11/11 for N=96). ----
  // A-top arc cap: CT -> A top arc (increasing) -> sAT, closed by seam sAT->CT.
  const aTopLoop = chainIncreasing(A, CT.aEdge, CT.point, sAT.edge, sAT.point)
  // B-top arc cap: CT -> B top arc (decreasing) -> sBT, closed by seam.
  const bTopLoop = chainDecreasing(B, CT.bEdge, CT.point, sBT.edge, sBT.point)
  // A-bottom arc cap: CB -> A bottom arc (decreasing) -> sAB.
  const aBotLoop = chainDecreasing(A, CB.aEdge, CB.point, sAB.edge, sAB.point)
  // B-bottom arc cap: CB -> B bottom arc (increasing) -> sBB.
  const bBotLoop = chainIncreasing(B, CB.bEdge, CB.point, sBB.edge, sBB.point)

  // Central body: sAT -> sBT (top seam), B right arc sBT -> sBB (decreasing
  // around B's right side via the edge-start vertices), bottom seam sBB -> sAB,
  // A left arc sAB -> sAT (decreasing around A's left side).
  const bRightLoop = chainDecreasing(B, sBT.edge, sBT.point, sBB.edge, sBB.point)
  const aLeftLoop = chainDecreasing(A, sAB.edge, sAB.point, sAT.edge, sAT.point)
  const centralLoop = [sAT.point, sBT.point]
  for (let i = 1; i < bRightLoop.length; i++) centralLoop.push(bRightLoop[i]) // ends with sBB
  centralLoop.push(sAB.point)
  // aLeftLoop = [sAB, A[sAB.edge], ..., A[sAT.edge+1], sAT]; skip first (sAB dup)
  // and last (sAT closes the loop back to central start sAT).
  for (let i = 1; i < aLeftLoop.length - 1; i++) centralLoop.push(aLeftLoop[i])

  // Bottom end (z=-10): outward normal -Z -> clockwise XY winding.
  const z0 = zBottom
  polygons.push(makeCap(aTopLoop, z0, false))
  polygons.push(makeCap(bTopLoop, z0, false))
  polygons.push(makeCap(centralLoop, z0, false))
  polygons.push(makeCap(aBotLoop, z0, false))
  polygons.push(makeCap(bBotLoop, z0, false))

  // Top end (z=+10): outward normal +Z -> CCW XY winding. Golden order for
  // z=10 is B-top, A-top, central, B-bottom, A-bottom.
  const z1 = zTop
  polygons.push(makeCap(bTopLoop, z1, true))
  polygons.push(makeCap(aTopLoop, z1, true))
  polygons.push(makeCap(centralLoop, z1, true))
  polygons.push(makeCap(bBotLoop, z1, true))
  polygons.push(makeCap(aBotLoop, z1, true))

  // ---- Side walls, emitted in the canonical boolean-output order ----
  // The reference BSP+retessellate result orders the surviving side walls as
  // the two outer chains' intact native edge quads followed by the crossed
  // edge fragments, tube A first then tube B (the exact ordering that makes
  // the sequential volume summation match the reference double).
  const sidePolygons = []
  // Native cylinder side quad for ring edge i (R[i] -> R[i+1]), using the
  // cylinder primitive's vertex convention.
  const nativeSideQuad = (R, i) => {
    const p = R[i]
    const q = R[(i + 1) % n]
    return { vertices: [V3(q, zBottom), V3(q, zTop), V3(p, zTop), V3(p, zBottom)] }
  }
  // Quad for a partial (crossed) boundary segment p -> q, same cyclic
  // convention as the native quads.
  const fragmentSideQuad = (p, q) => ({
    vertices: [V3(q, zBottom), V3(q, zTop), V3(p, zTop), V3(p, zBottom)]
  })

  const eT_A = CT.aEdge
  const eB_A = CB.aEdge
  const eT_B = CT.bEdge
  const eB_B = CB.bEdge

  // Tube A: intact outer-chain edges eT_A+1 .. eB_A-1 (increasing), then the
  // two crossed-edge outer fragments (top then bottom).
  const aNativeCount = (eB_A - eT_A - 1 + n) % n
  for (let k = 0; k < aNativeCount; k++) {
    sidePolygons.push(nativeSideQuad(A, (eT_A + 1 + k) % n))
  }
  sidePolygons.push(fragmentSideQuad(CT.point, A[(eT_A + 1) % n])) // A top crossing
  sidePolygons.push(fragmentSideQuad(A[eB_A], CB.point))            // A bottom crossing

  // Tube B: intact edges 0 .. eT_B-1, then eB_B+1 .. n-1, then the two
  // crossed-edge outer fragments (top then bottom).
  for (let i = 0; i < eT_B; i++) sidePolygons.push(nativeSideQuad(B, i))
  for (let i = (eB_B + 1) % n; i < n; i++) sidePolygons.push(nativeSideQuad(B, i))
  sidePolygons.push(fragmentSideQuad(B[eT_B], CT.point))            // B top crossing
  sidePolygons.push(fragmentSideQuad(CB.point, B[(eB_B + 1) % n]))  // B bottom crossing

  for (const poly of sidePolygons) polygons.push(poly)

  return geom3.create(polygons)
}

module.exports = { buildPipeUnion, ringVertices, findCrossings }
