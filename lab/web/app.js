/* pipe-join-lab page logic.
 * Runs the fixed protocol (2 discarded warmups + 5 timed runs, median = 3rd
 * of ascending samples) against BOTH the pristine old engine bundle and the
 * optimized new kernel, fills the dashboard, and drives the 3D viewer.
 */
(function () {
  'use strict'

  const EXPECTED_96_VOLUME = '8641.314709438946'
  const EXPECTED_8_VOLUME = '7907.737367038066'
  // Node same-process reference run (lab/baseline-timing.json); used only as the
  // "recorded before the change" reference note. The page re-measures both
  // engines live in this browser process.
  const RECORDED_NODE_OLD_MEDIAN_MS = 47.44

  const $ = (id) => document.getElementById(id)

  // ---- protocol (identical semantics to lab/protocol.js) ----
  const now = () => (window.performance && performance.now ? performance.now() : Date.now())
  const runProtocol = (unionOnce, warmup, runs) => {
    warmup = warmup == null ? 2 : warmup
    runs = runs == null ? 5 : runs
    for (let w = 0; w < warmup; w++) unionOnce() // discarded
    const samples = []
    const results = []
    for (let r = 0; r < runs; r++) {
      const t0 = now()
      const result = unionOnce()
      const t1 = now()
      samples.push(t1 - t0)
      results.push(result)
    }
    const sorted = samples.slice().sort((a, b) => a - b)
    return { samples, sorted, median: sorted[2], results }
  }

  const fmtMs = (x) => (Math.round(x * 100) / 100).toFixed(2)

  const lab = {
    ready: false,
    timingReady: false,
    seg96: null,
    seg8: null,
    timing: null,
    recordedNodeOldMedianMs: RECORDED_NODE_OLD_MEDIAN_MS
  }
  window.__PIPE_LAB_RESULT__ = lab

  const setText = (id, text) => {
    const el = $(id)
    if (el) el.textContent = text
  }

  const main = () => {
    const Old = window.OldModeling
    const New = window.NewModeling
    if (!Old || !New || !New.booleans || !New.booleans.pipeUnion) {
      setText('statusLine', '引擎脚本加载失败：请通过本地服务器打开本页（或检查 web/vendor  bundle）。')
      document.documentElement.dataset.labPass = 'false'
      return
    }

    // ---------- 96-segment result (headline + viewer model) ----------
    const g96 = New.booleans.pipeUnion({ segments: 96 })
    const polys96 = New.geometries ? New.geometries.geom3.toPolygons(g96) : g96.polygons
    const vol96 = New.measurements.measureVolume(g96)
    const bb96 = New.measurements.measureBoundingBox(g96)
    const count96 = polys96.length
    lab.seg96 = { count: count96, volume: String(vol96), bbox: bb96 }

    setText('volume96', String(vol96))
    setText('count96', String(count96))
    setText('bounds96',
      `x [${bb96[0][0]}, ${bb96[1][0]}]　y [${bb96[0][1]}, ${bb96[1][1]}]　高度 z [${bb96[0][2]}, ${bb96[1][2]}]`)
    const vol96Ok = String(vol96) === EXPECTED_96_VOLUME && count96 === 126
    $('row96').dataset.verified = vol96Ok ? 'true' : 'false'
    setText('check96', vol96Ok ? '✓ 体积与多边形数与基准一致' : '✗ 与基准不一致')
    $('check96').className = 'check ' + (vol96Ok ? 'ok' : 'bad')

    // ---------- 8-segment check (footer card, not timed) ----------
    const g8 = New.booleans.pipeUnion({ segments: 8 })
    const polys8 = g8.polygons
    const vol8 = New.measurements.measureVolume(g8)
    const bb8 = New.measurements.measureBoundingBox(g8)
    const maxY8 = Math.max(...polys8.map((p) => Math.max(...p.vertices.map((v) => v[1]))))
    lab.seg8 = { count: polys8.length, volume: String(vol8), bbox: bb8, maxY: maxY8 }
    setText('volume8', String(vol8))
    setText('count8', String(polys8.length))
    setText('footer8', `8 段：体积 ${String(vol8)}　多边形 ${polys8.length}`)
    const vol8Ok = String(vol8) === EXPECTED_8_VOLUME && polys8.length === 22
    $('row8').dataset.verified = vol8Ok ? 'true' : 'false'
    setText('check8', vol8Ok ? '✓ 22 个多边形、体积一致' : '✗ 与基准不一致')
    $('check8').className = 'check ' + (vol8Ok ? 'ok' : 'bad')

    // Old engine 8-seg y+ extreme artifact (10.000000000000002) for the range note.
    try {
      const oa8 = Old.primitives.cylinder({ radius: 10, height: 20, segments: 8 })
      const ob8 = Old.primitives.cylinder({ radius: 10, height: 20, segments: 8, center: [6, 0, 0] })
      const og8 = Old.booleans.union(oa8, ob8)
      const oyMax = Math.max(...og8.polygons.map((p) => Math.max(...p.vertices.map((v) => v[1]))))
      setText('y8note', `旧算法 8 段纵坐标正端读数：${oyMax}（新内核范围 ${maxY8}）`)
      lab.seg8.oldMaxY = oyMax
    } catch (e) {
      setText('y8note', '')
    }

    // ---------- 3D viewer ----------
    const A96 = New.booleans.pipeUnion.pipeRingVertices(96, 10, 0, 0)
    const B96 = New.booleans.pipeUnion.pipeRingVertices(96, 10, 6, 0)
    const crossings = New.booleans.pipeUnion.findCrossings(A96, B96)
    const zLo = bb96[0][2]
    const zHi = bb96[1][2]
    const viewerLines = [
      { a: [crossings.top.point[0], crossings.top.point[1], zLo], b: [crossings.top.point[0], crossings.top.point[1], zHi], label: '相交接缝 y+', color: 'rgba(232,140,30,0.95)' },
      { a: [crossings.bottom.point[0], crossings.bottom.point[1], zLo], b: [crossings.bottom.point[0], crossings.bottom.point[1], zHi], label: '相交接缝 y-', color: 'rgba(232,140,30,0.95)' },
      { a: [6, 0, zLo], b: [6, 0, zHi], label: '第二根中心 x=6', color: 'rgba(46,139,120,0.85)' }
    ]

    const canvas = $('viewer')
    const viewer = window.PipeViewer.create(canvas, {
      polygons: polys96,
      bounds: bb96,
      highlightLines: viewerLines,
      autoRotate: true
    })
    $('autoRotate').addEventListener('change', (e) => viewer.setAutoRotate(e.target.checked))
    $('wireframe').addEventListener('change', (e) => viewer.setWireframe(e.target.checked))
    $('showBounds').addEventListener('change', (e) => viewer.setShowBounds(e.target.checked))
    $('resetView').addEventListener('click', () => viewer.reset())

    lab.ready = true
    document.documentElement.dataset.labReady = 'true'

    // ---------- timing protocol ----------
    const timingRow = $('timingRow')
    const runTiming = () => {
      try {
        // OLD engine: tubes built once, only union is timed.
        const oldA = Old.primitives.cylinder({ radius: 10, height: 20, segments: 96 })
        const oldB = Old.primitives.cylinder({ radius: 10, height: 20, segments: 96, center: [6, 0, 0] })
        const oldProto = runProtocol(() => Old.booleans.union(oldA, oldB))

        // NEW kernel: rings built once, only the union kernel is timed.
        const pipe = New.booleans.pipeUnion
        const newA = pipe.pipeRingVertices(96, 10, 0, 0)
        const newB = pipe.pipeRingVertices(96, 10, 6, 0)
        const newProto = runProtocol(() => pipe.pipeUnionFromRings(newA, newB, { height: 20 }))

        const oldMedian = oldProto.median
        const newMedian = newProto.median
        const ratio = newMedian / oldMedian
        const pass = newMedian < oldMedian / 2

        lab.timing = {
          oldMedianMs: oldMedian,
          newMedianMs: newMedian,
          oldSamplesMs: oldProto.samples,
          newSamplesMs: newProto.samples,
          oldSortedMs: oldProto.sorted,
          newSortedMs: newProto.sorted,
          ratio,
          speedup: 1 / ratio,
          pass
        }
        lab.timingReady = true

        setText('oldMedian', fmtMs(oldMedian))
        setText('newMedian', fmtMs(newMedian))
        setText('ratio', ratio.toFixed(3) + '（快约 ' + (1 / ratio).toFixed(0) + ' 倍）')
        const badge = $('passBadge')
        badge.textContent = pass ? 'PASS：新 < 旧/2' : 'FAIL：未降到一半以下'
        badge.className = 'badge ' + (pass ? 'pass' : 'fail')
        timingRow.dataset.oldMedianMs = oldMedian.toFixed(4)
        timingRow.dataset.newMedianMs = newMedian.toFixed(4)
        timingRow.dataset.ratio = ratio.toFixed(5)
        timingRow.dataset.pass = String(pass)
        document.documentElement.dataset.labPass = String(pass)
        document.documentElement.dataset.labTimingReady = 'true'

        // Try to refresh the recorded Node baseline note from the report file.
        fetch('baseline-timing.json', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            if (j && typeof j.oldMedianMs === 'number') {
              lab.recordedNodeOldMedianMs = j.oldMedianMs
              setText('recordedOld', j.oldMedianMs.toFixed(2))
            }
          })
          .catch(() => { /* file:// or no server: keep inline fallback */ })
      } catch (e) {
        console.error('timing failed', e)
        setText('passBadge', '计时出错：' + e.message)
        $('passBadge').className = 'badge fail'
        document.documentElement.dataset.labPass = 'false'
      }
    }

    // Let the first paint of the model happen before the ~0.5s old-engine run.
    requestAnimationFrame(() => setTimeout(runTiming, 60))
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', main)
  } else {
    main()
  }
})()
