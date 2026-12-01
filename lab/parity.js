'use strict'
// Exact parity + timing check: optimized package union vs golden output
// captured from the original (snapshot) engine.
const path = require('path')
const fs = require('fs')
const { runProtocol } = require('./protocol')

const NEW_ROOT = '/workspace/packages/modeling/src'
const { cylinder } = require(path.join(NEW_ROOT, 'primitives'))
const { union } = require(path.join(NEW_ROOT, 'operations/booleans'))
const measureVolume = require(path.join(NEW_ROOT, 'measurements/measureVolume'))
const measureBoundingBox = require(path.join(NEW_ROOT, 'measurements/measureBoundingBox'))
const geom3 = require(path.join(NEW_ROOT, 'geometries/geom3'))

const exactEqualVertices = (a, b) => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].length !== b[i].length) return false
    for (let j = 0; j < a[i].length; j++) {
      if (a[i][j].length !== b[i][j].length) return false
      for (let k = 0; k < a[i][j].length; k++) {
        if (a[i][j][k] !== b[i][j][k]) return false
      }
    }
  }
  return true
}

let allOk = true
for (const seg of [96, 8]) {
  const golden = JSON.parse(fs.readFileSync(`/workspace/lab/golden-${seg}.json`, 'utf8'))
  const tubeA = cylinder({ radius: 10, height: 20, segments: seg })
  const tubeB = cylinder({ radius: 10, height: 20, segments: seg, center: [6, 0, 0] })

  // correctness result (single call)
  const g = union(tubeA, tubeB)
  const polys = geom3.toPolygons(g)
  const actual = polys.map((p) => p.vertices.map((v) => [v[0], v[1], v[2]]))
  const volume = measureVolume(g)
  const bb = measureBoundingBox(g)

  const countOk = polys.length === golden.length
  const exactOk = exactEqualVertices(actual, golden)
  const expectedVol = seg === 96 ? '8641.314709438946' : '7907.737367038066'
  const volOk = String(volume) === expectedVol
  if (!countOk || !exactOk || !volOk) allOk = false

  console.log(`seg=${seg} count: actual=${polys.length} golden=${golden.length} ${countOk ? 'OK' : 'MISMATCH'}`)
  console.log(`seg=${seg} exact-vertex parity: ${exactOk ? 'OK (bit-identical)' : 'DIFFERS'}`)
  console.log(`seg=${seg} volume: ${String(volume)} expected ${expectedVol} ${volOk ? 'OK' : 'MISMATCH'}`)
  console.log(`seg=${seg} bbox:`, JSON.stringify(bb))

  if (!exactOk) {
    // locate first differing polygon / vertex for diagnosis
    const n = Math.min(actual.length, golden.length)
    for (let i = 0; i < n; i++) {
      if (!exactEqualVertices([actual[i]], [golden[i]])) {
        console.log('  first differing polygon index', i, 'actual n=', actual[i].length, 'golden n=', golden[i].length)
        const m = Math.min(actual[i].length, golden[i].length)
        for (let j = 0; j < m; j++) {
          for (let k = 0; k < 3; k++) {
            if (actual[i][j][k] !== golden[i][j][k]) {
              console.log('   vertex', j, 'xyz', k, 'actual', actual[i][j][k], 'golden', golden[i][j][k])
            }
          }
        }
        break
      }
    }
  }

  // timing protocol (only 96 is the timed workload)
  if (seg === 96) {
    const proto = runProtocol(() => union(tubeA, tubeB))
    console.log('new protocol samples ms:', proto.samples.map((n) => n.toFixed(3)).join(', '))
    console.log('new sorted ms:', proto.sorted.map((n) => n.toFixed(3)).join(', '))
    console.log('NEW MEDIAN MS:', proto.median.toFixed(3))
  }
}
console.log(allOk ? 'PARITY ALL OK' : 'PARITY FAILURES')
process.exit(allOk ? 0 : 1)
