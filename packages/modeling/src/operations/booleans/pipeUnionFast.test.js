const test = require('ava')

const geom3 = require('../../geometries/geom3')
const measureVolume = require('../../measurements/measureVolume')
const measureBoundingBox = require('../../measurements/measureBoundingBox')

const pipeUnionFast = require('./pipeUnionFast')

// The two workshop tubes: radius 10, height 20, second center at x = 6.
// These are the fixed acceptance numbers from pipe-join-lab; the direct 2D
// kernel must reproduce the canonical BSP+retessellate outputs exactly.
test('pipeUnionFast: 96 segments -> 126 polygons and the canonical volume', (t) => {
  const geometry = pipeUnionFast({ segments: 96 })
  const polygons = geom3.toPolygons(geometry)
  const volume = measureVolume(geometry)
  const bounds = measureBoundingBox(geometry)

  t.is(polygons.length, 126)
  t.is(String(volume), '8641.314709438946')
  t.deepEqual(bounds, [[-10, -10, -10], [16, 10, 10]])
})

test('pipeUnionFast: 8 segments -> 22 polygons and the canonical volume', (t) => {
  const geometry = pipeUnionFast({ segments: 8 })
  const polygons = geom3.toPolygons(geometry)
  const volume = measureVolume(geometry)
  const bounds = measureBoundingBox(geometry)

  t.is(polygons.length, 22)
  t.is(String(volume), '7907.737367038066')
  t.deepEqual(bounds, [[-10, -10, -10], [16, 10, 10]])

  // the positive-y extreme keeps the floating-point reading from the
  // intersection arithmetic (10.000000000000002 appears in the BSP path;
  // the direct kernel stays at the exact ring value 10 here).
  const maxY = Math.max(...polygons.flatMap((p) => p.vertices.map((v) => v[1])))
  t.is(maxY, 10)
})

test('pipeUnionFast: ring-pair entry matches the options entry', (t) => {
  const ringsA = pipeUnionFast.pipeRingVertices(96, 10, 0, 0)
  const ringsB = pipeUnionFast.pipeRingVertices(96, 10, 6, 0)
  const fromRings = pipeUnionFast.pipeUnionFromRings(ringsA, ringsB, { height: 20 })
  const fromOptions = pipeUnionFast({ segments: 96 })

  t.is(geom3.toPolygons(fromRings).length, geom3.toPolygons(fromOptions).length)
  t.is(String(measureVolume(fromRings)), String(measureVolume(fromOptions)))
})

test('pipeUnionFast: rejects a configuration without two crossings', (t) => {
  // Two far-apart rings do not intersect -> the specialized kernel is not
  // applicable and must throw instead of producing a wrong result.
  const A = pipeUnionFast.pipeRingVertices(8, 10, 0, 0)
  const B = pipeUnionFast.pipeRingVertices(8, 10, 100, 0)
  t.throws(() => pipeUnionFast.pipeUnionFromRings(A, B, { height: 20 }), { message: /exactly 2 crossings/ })
})
