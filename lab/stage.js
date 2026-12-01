'use strict'
// Stage timing + counters for the old engine, using the snapshot source tree.
const path = require('path')
const ROOT = process.argv[2] || '/workspace/lab/baseline/src-old'
const { cylinder } = require(path.join(ROOT, 'primitives'))
const unionSub = require(path.join(ROOT, 'operations/booleans/unionGeom3Sub'))
const retessellate = require(path.join(ROOT, 'operations/modifiers/retessellate'))
const geom3 = require(path.join(ROOT, 'geometries/geom3'))
const PTN = require(path.join(ROOT, 'operations/booleans/trees/PolygonTreeNode'))

let splitCalls = 0
let spanning = 0
const origSplit = PTN.prototype._splitByPlane
PTN.prototype._splitByPlane = function (...args) {
  splitCalls++
  return origSplit.apply(this, args)
}

const seg = Number(process.argv[3] || 96)
const tubeA = cylinder({ radius: 10, height: 20, segments: seg })
const tubeB = cylinder({ radius: 10, height: 20, segments: seg, center: [6, 0, 0] })

const timeit = (label, fn, reps = 7) => {
  // warm
  let r = fn()
  const times = []
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now()
    r = fn()
    times.push(performance.now() - t0)
  }
  times.sort((a, b) => a - b)
  console.log(label, 'median', times[Math.floor(reps / 2)].toFixed(3), 'all', times.map((x) => x.toFixed(2)).join(', '))
  return r
}

// warm everything once
let raw = unionSub(tubeA, tubeB)
console.log('raw BSP polygons (before retessellate):', geom3.toPolygons(raw).length)

splitCalls = 0
raw = timeit('unionSub (BSP only)', () => unionSub(tubeA, tubeB))
console.log('_splitByPlane calls per union (~8 runs):', splitCalls / 8)
const rawCount = geom3.toPolygons(raw).length
console.log('raw polygons:', rawCount)

const re = timeit('retessellate', () => retessellate(raw))
console.log('retessellated polygons:', geom3.toPolygons(re).length)

const full = timeit('full unionSub+retessellate', () => retessellate(unionSub(tubeA, tubeB)))
console.log('full count:', geom3.toPolygons(full).length)
