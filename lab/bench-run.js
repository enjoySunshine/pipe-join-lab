'use strict'
// Run the fixed 2-discard + 5-timed + median protocol against a modeling src tree.
//
// Usage:
//   node bench-run.js --root /workspace/lab/baseline/src-old --seg 96 --label old
//   node bench-run.js --root /workspace/packages/modeling/src  --seg 96 --label new
//
// Prints JSON with the five raw samples, sorted samples, median, and the
// validated polygon count / volume / bounding box of the final union.

const path = require('path')
const { runProtocol } = require('./protocol')

const parseArgs = (argv) => {
  const args = { root: '/workspace/packages/modeling/src', seg: 96, label: 'run' }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--root') args.root = argv[++i]
    else if (a === '--seg') args.seg = Number(argv[++i])
    else if (a === '--label') args.label = argv[++i]
    else if (a === '--repeat') args.repeat = Number(argv[++i])
  }
  return args
}

const main = () => {
  const args = parseArgs(process.argv)
  const ROOT = path.resolve(args.root)
  const { cylinder } = require(path.join(ROOT, 'primitives'))
  const { union } = require(path.join(ROOT, 'operations/booleans'))
  const measureVolume = require(path.join(ROOT, 'measurements/measureVolume'))
  const measureBoundingBox = require(path.join(ROOT, 'measurements/measureBoundingBox'))
  const geom3 = require(path.join(ROOT, 'geometries/geom3'))

  // Build the two tubes ONCE; construction is outside the timed region.
  const tubeA = cylinder({ radius: 10, height: 20, segments: args.seg })
  const tubeB = cylinder({ radius: 10, height: 20, segments: args.seg, center: [6, 0, 0] })

  const unionOnce = () => union(tubeA, tubeB)

  const protocol = runProtocol(unionOnce)
  const result = protocol.results[protocol.results.length - 1]
  const polygons = geom3.toPolygons(result)
  const volume = measureVolume(result)
  const bbox = measureBoundingBox(result)

  const out = {
    label: args.label,
    root: ROOT,
    seg: args.seg,
    samplesMs: protocol.samples.map((n) => Number(n.toFixed(6))),
    sortedMs: protocol.sorted.map((n) => Number(n.toFixed(6))),
    medianMs: Number(protocol.median.toFixed(6)),
    polygonCount: polygons.length,
    volume,
    volumeString: String(volume),
    bbox
  }
  console.log(JSON.stringify(out, null, 2))
}

main()
