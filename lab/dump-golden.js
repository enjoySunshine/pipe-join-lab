const path = require('path')
const fs = require('fs')
const ROOT = '/workspace/lab/baseline/src-old' // exact old engine
const { cylinder } = require(path.join(ROOT, 'primitives'))
const { union } = require(path.join(ROOT, 'operations/booleans'))
const geom3 = require(path.join(ROOT, 'geometries/geom3'))
for (const seg of [96, 8]) {
  const a = cylinder({ radius: 10, height: 20, segments: seg })
  const b = cylinder({ radius: 10, height: 20, segments: seg, center: [6, 0, 0] })
  const g = union(a, b)
  const polys = geom3.toPolygons(g).map(p => p.vertices.map(v => v.map(x => Number(x)) ))
  fs.writeFileSync(`/workspace/lab/golden-${seg}.json`, JSON.stringify(polys))
  console.log('seg', seg, 'polys', polys.length, 'bytes', JSON.stringify(polys).length)
}
