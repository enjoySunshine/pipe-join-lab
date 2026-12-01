const path = require('path')
const ROOT = '/workspace/packages/modeling/src'
const { cylinder } = require(path.join(ROOT, 'primitives'))
const { union } = require(path.join(ROOT, 'operations/booleans'))
const geom3 = require(path.join(ROOT, 'geometries/geom3'))
const poly3 = require(path.join(ROOT, 'geometries/poly3'))

function build(segments) {
  const a = cylinder({ radius: 10, height: 20, segments })
  const b = cylinder({ radius: 10, height: 20, segments, center: [6, 0, 0] })
  return union(a, b)
}
for (const seg of [96, 8]) {
  const g = build(seg)
  const polys = geom3.toPolygons(g)
  const byN = {}
  let caps = []
  polys.forEach((p, i) => {
    const n = p.vertices.length
    byN[n] = (byN[n] || 0) + 1
    const zs = p.vertices.map(v => v[2])
    const zmin = Math.min(...zs), zmax = Math.max(...zs)
    if (zmax - zmin < 1e-9) caps.push({ i, n, z: zmin, first: p.vertices[0].slice() })
  })
  console.log('seg', seg, 'total', polys.length, 'vertex-count histogram', byN)
  console.log('caps:', JSON.stringify(caps))
  // sample side polygons near seam x~6? print polygons whose vertices include x between 2.5 and 3.5
  const seam = polys.map((p,i)=>({i, n:p.vertices.length, vs: p.vertices.map(v=>v.map(x=>Number(x.toFixed(6))))}))
    .filter(p => p.vs.some(v => v[0] > 2.5 && v[0] < 3.6) && p.vs.every(v => Math.abs(v[2]) < 9.999 || true))
  console.log('near-x=3 polys count', seam.length)
  console.log(JSON.stringify(seam.slice(0, 12), null, 1))
}
