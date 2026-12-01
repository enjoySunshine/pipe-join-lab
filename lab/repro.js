const path = require('path')
const ROOT = '/workspace/packages/modeling/src'
const { cylinder } = require(path.join(ROOT, 'primitives'))
const { union } = require(path.join(ROOT, 'operations/booleans'))
const measureVolume = require(path.join(ROOT, 'measurements/measureVolume'))
const measureBoundingBox = require(path.join(ROOT, 'measurements/measureBoundingBox'))
const geom3 = require(path.join(ROOT, 'geometries/geom3'))

function build(segments) {
  const a = cylinder({ radius: 10, height: 20, segments })
  const b = cylinder({ radius: 10, height: 20, segments, center: [6, 0, 0] })
  return union(a, b)
}

for (const seg of [96, 8]) {
  const g = build(seg)
  const polys = geom3.toPolygons(g)
  const vol = measureVolume(g)
  const bb = measureBoundingBox(g)
  console.log(JSON.stringify({
    seg,
    polygonCount: polys.length,
    volume: vol,
    volumeFixed: vol.toFixed(12),
    bbox: bb.map(p => p.map(n => Number(n.toFixed(12)))),
    maxYraw: Math.max(...polys.flatMap(p => p.vertices.map(v => v[1])))
  }, null, 2))
}
