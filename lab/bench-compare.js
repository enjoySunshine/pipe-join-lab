'use strict'
// Same-process old-vs-new benchmark for the pipe-join lab.
//
// Protocol (fixed by the task spec), applied independently to each engine:
//   * build the two tube representations ONCE (outside the timed region)
//   * run the union twice and discard (warmup)
//   * run the union five times, timing ONLY the union call
//   * sort the five ms readings ascending and take the 3rd (median)
//
// Old engine: pristine snapshot of the original @jscad/modeling boolean
//            implementation (generic 3D BSP union + sweep retessellate),
//            copied to lab/baseline/src-old before optimization.
// New engine: the specialized direct 2D cross-section pipe-union kernel
//            shipped in packages/modeling (booleans.pipeUnion).
//
// Also verifies the fixed acceptance numbers for BOTH segment counts.
//
// Usage: node lab/bench-compare.js [--runs N]
//   --runs N  repeat the whole old/new protocol pair N times (default 1) and
//             report the median of each run's median (for stable baseline).

const path = require('path')
const fs = require('fs')
const { runProtocol } = require('./protocol')

const LAB = __dirname
const OLD_SRC = path.resolve(LAB, 'baseline', 'src-old')
const NEW_SRC = '/workspace/packages/modeling/src'

const OLD_MODEL = require(path.join(OLD_SRC, 'index.js'))
const NEW_MODEL = require(path.join(NEW_SRC, 'index.js'))
const newMeasureVolume = require(path.join(NEW_SRC, 'measurements', 'measureVolume'))
const newMeasureBoundingBox = require(path.join(NEW_SRC, 'measurements', 'measureBoundingBox'))
const newGeom3 = require(path.join(NEW_SRC, 'geometries', 'geom3'))
const oldMeasureVolume = require(path.join(OLD_SRC, 'measurements', 'measureVolume'))
const oldGeom3 = require(path.join(OLD_SRC, 'geometries', 'geom3'))

const EXPECTED = {
  96: { count: 126, volume: '8641.314709438946', bbox: [[-10, -10, -10], [16, 10, 10]] },
  8: { count: 22, volume: '7907.737367038066' }
}

const median = (xs) => {
  const s = xs.slice().sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

const validateNew = (seg) => {
  const g = NEW_MODEL.booleans.pipeUnion({ segments: seg })
  const polys = newGeom3.toPolygons(g)
  const volume = newMeasureVolume(g)
  const bb = newMeasureBoundingBox(g)
  const maxY = Math.max(...polys.flatMap((p) => p.vertices.map((v) => v[1])))
  return {
    seg,
    count: polys.length,
    volume: String(volume),
    volumeOk: String(volume) === EXPECTED[seg].volume,
    countOk: polys.length === EXPECTED[seg].count,
    bbox: bb,
    maxY,
    bboxOk: seg === 96
      ? JSON.stringify(bb) === JSON.stringify(EXPECTED[96].bbox)
      : bb[0][0] === -10 && bb[1][0] === 16 && bb[0][2] === -10 && bb[1][2] === 10
  }
}

const runOld96 = () => {
  // Build the two tubes once; construction is outside the timed region.
  const tubeA = OLD_MODEL.primitives.cylinder({ radius: 10, height: 20, segments: 96 })
  const tubeB = OLD_MODEL.primitives.cylinder({ radius: 10, height: 20, segments: 96, center: [6, 0, 0] })
  const proto = runProtocol(() => OLD_MODEL.booleans.union(tubeA, tubeB))
  const result = proto.results[proto.results.length - 1]
  const count = oldGeom3.toPolygons(result).length
  const volume = oldMeasureVolume(result)
  return {
    samplesMs: proto.samples.map((n) => Number(n.toFixed(4))),
    sortedMs: proto.sorted.map((n) => Number(n.toFixed(4))),
    medianMs: Number(proto.median.toFixed(4)),
    count,
    volume: String(volume),
    expectedCount: EXPECTED[96].count,
    expectedVolume: EXPECTED[96].volume,
    outputOk: count === EXPECTED[96].count && String(volume) === EXPECTED[96].volume
  }
}

const runNew96 = () => {
  // Build the two cross-section rings once (the tube representation); the timed
  // call is ONLY the union kernel.
  const pipeUnion = NEW_MODEL.booleans.pipeUnion
  const A = pipeUnion.pipeRingVertices(96, 10, 0, 0)
  const B = pipeUnion.pipeRingVertices(96, 10, 6, 0)
  const proto = runProtocol(() => pipeUnion.pipeUnionFromRings(A, B, { height: 20 }))
  const result = proto.results[proto.results.length - 1]
  const count = newGeom3.toPolygons(result).length
  const volume = newMeasureVolume(result)
  return {
    samplesMs: proto.samples.map((n) => Number(n.toFixed(4))),
    sortedMs: proto.sorted.map((n) => Number(n.toFixed(4))),
    medianMs: Number(proto.median.toFixed(4)),
    count,
    volume: String(volume),
    expectedCount: EXPECTED[96].count,
    expectedVolume: EXPECTED[96].volume,
    outputOk: count === EXPECTED[96].count && String(volume) === EXPECTED[96].volume
  }
}

const main = () => {
  const repeatIdx = process.argv.indexOf('--runs')
  const repeats = repeatIdx >= 0 ? Number(process.argv[repeatIdx + 1]) || 1 : 1

  const oldRuns = []
  const newRuns = []
  for (let r = 0; r < repeats; r++) {
    // Old engine first, matching the workshop order (existing algorithm measured
    // before the change). Each call has its own 2 warmups + 5 timed runs.
    oldRuns.push(runOld96())
    newRuns.push(runNew96())
  }

  const oldMedians = oldRuns.map((r) => r.medianMs)
  const newMedians = newRuns.map((r) => r.medianMs)
  const oldMedian = repeats === 1 ? oldRuns[0].medianMs : Number(median(oldMedians).toFixed(4))
  const newMedian = repeats === 1 ? newRuns[0].medianMs : Number(median(newMedians).toFixed(4))
  const ratio = newMedian / oldMedian
  const passesHalf = newMedian < oldMedian / 2

  const checks96 = validateNew(96)
  const checks8 = validateNew(8)

  const report = {
    protocol: 'warmup=2 discarded, timed=5, median=3rd of ascending sorted samples',
    repeats,
    old: { engine: 'baseline/src-old (original BSP + sweep retessellate)', runs: oldRuns, medianMs: oldMedian },
    new: { engine: 'packages/modeling booleans.pipeUnion (direct 2D kernel)', runs: newRuns, medianMs: newMedian },
    ratioNewOverOld: Number(ratio.toFixed(4)),
    speedup: Number((1 / ratio).toFixed(2)),
    passesLessThanHalf: passesHalf,
    checks: { seg96: checks96, seg8: checks8 }
  }

  fs.writeFileSync(path.join(LAB, 'bench-report.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(LAB, 'baseline-timing.json'), JSON.stringify({
    recordedAt: new Date().toISOString(),
    protocol: report.protocol,
    oldMedianMs: oldMedian,
    oldMediansPerRepeat: oldMedians,
    newMedianMs: newMedian,
    newMediansPerRepeat: newMedians,
    ratio: report.ratioNewOverOld,
    passesLessThanHalf: passesHalf
  }, null, 2))

  console.log('=== pipe-join lab: same-process protocol compare (96 segments) ===')
  console.log('OLD median ms:', oldMedian, ' per-repeat medians:', oldMedians)
  console.log('NEW median ms:', newMedian, ' per-repeat medians:', newMedians)
  console.log(`ratio new/old = ${ratio.toFixed(3)}  (speedup ${(1 / ratio).toFixed(1)}x)`)
  console.log('new < old/2 ?', passesHalf ? 'PASS ✅' : 'FAIL ❌', `(threshold ${(oldMedian / 2).toFixed(3)} ms)`)
  console.log('96 check:', JSON.stringify(checks96))
  console.log('8  check:', JSON.stringify(checks8))
  const ok = passesHalf && checks96.volumeOk && checks96.countOk && checks96.bboxOk && checks8.volumeOk && checks8.countOk
  console.log(ok ? 'ALL CHECKS PASS' : 'CHECKS FAILED')
  process.exit(ok ? 0 : 1)
}

main()
