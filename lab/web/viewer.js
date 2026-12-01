/* PipeViewer: tiny dependency-free Canvas2D orbit renderer for the joined
 * pipe geometry. Painter's algorithm with flat shading and facet edges.
 * Exposes window.PipeViewer.create(canvas, options).
 */
(function () {
  'use strict'

  const TAU = Math.PI * 2

  const rotatePoint = (p, yaw, pitch, target) => {
    // translate orbit target
    const rx = p[0] - target[0]
    const ry = p[1] - target[1]
    const rz = p[2] - target[2]
    // yaw about Z (the tube axis)
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const x1 = rx * cy - ry * sy
    const y1 = rx * sy + ry * cy
    const z1 = rz
    // pitch about X
    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)
    const y2 = y1 * cp - z1 * sp
    const z2 = y1 * sp + z1 * cp
    return [x1, y2, z2]
  }

  const faceNormal = (pts) => {
    const a = pts[0]
    const b = pts[1]
    const c = pts[2] || pts[1]
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const uz = b[2] - a[2]
    const vx = c[0] - a[0]
    const vy = c[1] - a[1]
    const vz = c[2] - a[2]
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    return [nx / len, ny / len, nz / len]
  }

  function create (canvas, options) {
    const opts = options || {}
    const ctx = canvas.getContext('2d')
    let polygons = opts.polygons || []
    const bounds = opts.bounds || [[-10, -10, -10], [16, 10, 10]]
    const target = opts.target || [
      (bounds[0][0] + bounds[1][0]) / 2,
      (bounds[0][1] + bounds[1][1]) / 2,
      (bounds[0][2] + bounds[1][2]) / 2
    ]
    // Highlight lines in model space: [[x,y,z], [x,y,z]] pairs.
    const highlightLines = opts.highlightLines || []

    let yaw = opts.yaw != null ? opts.yaw : -0.7
    let pitch = opts.pitch != null ? opts.pitch : 0.42
    let zoom = 1
    let autoRotate = opts.autoRotate !== false
    let wireframe = opts.wireframe !== false
    let showBounds = opts.showBounds !== false
    let dragging = false
    let lastX = 0
    let lastY = 0
    let rafId = 0
    let lastT = 0
    let disposed = false

    const baseScale = () => {
      const w = canvas.clientWidth || 600
      const h = canvas.clientHeight || 460
      const spanX = bounds[1][0] - bounds[0][0]
      const spanZ = bounds[1][2] - bounds[0][2]
      // fit the longer projected extent with modest padding
      return Math.min(w / (spanX + 4), h / (spanZ + 7))
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const project = (rp, scale) => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      return [w / 2 + rp[0] * scale, h / 2 - rp[2] * scale, rp[1]]
    }

    const drawBoundsBox = (scale) => {
      if (!showBounds) return
      const [minx, miny, minz] = bounds[0]
      const [maxx, maxy, maxz] = bounds[1]
      const corners = [
        [minx, miny, minz], [maxx, miny, minz], [maxx, maxy, minz], [minx, maxy, minz],
        [minx, miny, maxz], [maxx, miny, maxz], [maxx, maxy, maxz], [minx, maxy, maxz]
      ].map((p) => rotatePoint(p, yaw, pitch, target))
      const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
      ctx.save()
      ctx.strokeStyle = 'rgba(90, 150, 200, 0.28)'
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      for (const [a, b] of edges) {
        const pa = project(corners[a], scale)
        const pb = project(corners[b], scale)
        ctx.moveTo(pa[0], pa[1])
        ctx.lineTo(pb[0], pb[1])
      }
      ctx.stroke()
      ctx.setLineDash([])
      // range labels on the bottom-front edge
      ctx.fillStyle = 'rgba(70, 110, 150, 0.9)'
      ctx.font = '11px ui-monospace, Menlo, Consolas, monospace'
      const labelAt = (p, text, dx, dy) => {
        const rp = rotatePoint(p, yaw, pitch, target)
        const s = project(rp, scale)
        ctx.fillText(text, s[0] + dx, s[1] + dy)
      }
      labelAt([minx, miny, minz], 'x=-10', -26, 14)
      labelAt([maxx, miny, minz], 'x=16', 6, 14)
      labelAt([maxx, maxy, maxz], 'z=10', 6, -4)
      labelAt([minx, maxy, minz], 'z=-10', -30, 12)
      ctx.restore()
    }

    const drawHighlightLines = (scale) => {
      if (!highlightLines.length) return
      ctx.save()
      ctx.lineWidth = 2.2
      ctx.shadowColor = 'rgba(240, 150, 40, 0.6)'
      ctx.shadowBlur = 6
      for (const line of highlightLines) {
        const a = project(rotatePoint(line.a, yaw, pitch, target), scale)
        const b = project(rotatePoint(line.b, yaw, pitch, target), scale)
        ctx.strokeStyle = line.color || 'rgba(240, 150, 40, 0.95)'
        ctx.beginPath()
        ctx.moveTo(a[0], a[1])
        ctx.lineTo(b[0], b[1])
        ctx.stroke()
      }
      ctx.restore()
      // labels
      ctx.save()
      ctx.font = '12px system-ui, sans-serif'
      for (const line of highlightLines) {
        const mid = [
          (line.a[0] + line.b[0]) / 2,
          (line.a[1] + line.b[1]) / 2,
          (line.a[2] + line.b[2]) / 2 + 1.2
        ]
        const s = project(rotatePoint(mid, yaw, pitch, target), scale)
        ctx.fillStyle = line.labelColor || 'rgba(190, 110, 10, 0.95)'
        ctx.fillText(line.label || '', s[0] + 6, s[1] - 6)
      }
      ctx.restore()
    }

    const render = () => {
      resize()
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      ctx.clearRect(0, 0, w, h)

      // subtle backdrop gradient
      const bg = ctx.createLinearGradient(0, 0, 0, h)
      bg.addColorStop(0, '#f4f8fc')
      bg.addColorStop(1, '#e6eef6')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      const scale = baseScale() * zoom
      drawBoundsBox(scale)

      // Light direction in rotated (view) space: from the viewer side (+y) and
      // above (+z), with a little from the left (-x). Two-sided diffuse so
      // fragments with any winding convention still shade sensibly.
      const L = (() => {
        const v = [-0.4, 0.72, 0.58]
        const l = Math.hypot(v[0], v[1], v[2])
        return [v[0] / l, v[1] / l, v[2] / l]
      })()
      const base = [96, 150, 192] // steel blue

      const faces = []
      for (let fi = 0; fi < polygons.length; fi++) {
        const verts = polygons[fi].vertices
        if (!verts || verts.length < 3) continue
        const rp = verts.map((v) => rotatePoint(v, yaw, pitch, target))
        const n = faceNormal(rp)
        let depth = 0
        for (const p of rp) depth += p[1]
        depth /= rp.length
        const nd = n[0] * L[0] + n[1] * L[1] + n[2] * L[2]
        const diff = Math.abs(nd)
        const shade = 0.52 + 0.48 * diff
        const r = Math.round(Math.min(255, base[0] * shade + 26 * diff))
        const g = Math.round(Math.min(255, base[1] * shade + 30 * diff))
        const b = Math.round(Math.min(255, base[2] * shade + 34 * diff))
        const projected = rp.map((p) => project(p, scale))
        faces.push({ depth, projected, color: `rgb(${r},${g},${b})`, edge: fi })
      }
      // painter: far (smaller y2) first. Viewer sits at +y looking toward -y.
      faces.sort((a, b) => a.depth - b.depth)

      for (const f of faces) {
        ctx.beginPath()
        ctx.moveTo(f.projected[0][0], f.projected[0][1])
        for (let i = 1; i < f.projected.length; i++) ctx.lineTo(f.projected[i][0], f.projected[i][1])
        ctx.closePath()
        ctx.fillStyle = f.color
        ctx.fill()
        if (wireframe) {
          ctx.strokeStyle = 'rgba(18, 38, 56, 0.34)'
          ctx.lineWidth = 1
          ctx.stroke()
        }
      }

      drawHighlightLines(scale)
    }

    const loop = (t) => {
      if (disposed) return
      const dt = lastT ? Math.min(50, t - lastT) : 16
      lastT = t
      if (autoRotate && !dragging) yaw += dt * 0.00025 // slow spin
      render()
      rafId = requestAnimationFrame(loop)
    }

    // ---- interaction ----
    const onPointerDown = (e) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId)
      canvas.style.cursor = 'grabbing'
    }
    const onPointerMove = (e) => {
      if (!dragging) return
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY
      yaw += dx * 0.01
      pitch = Math.max(-1.35, Math.min(1.35, pitch + dy * 0.01))
    }
    const onPointerUp = (e) => {
      dragging = false
      canvas.style.cursor = 'grab'
      canvas.releasePointerCapture && canvas.releasePointerCapture(e.pointerId)
    }
    const onWheel = (e) => {
      e.preventDefault()
      zoom = Math.max(0.5, Math.min(4, zoom * (e.deltaY < 0 ? 1.08 : 0.925)))
    }
    canvas.style.cursor = 'grab'
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    rafId = requestAnimationFrame(loop)

    return {
      setPolygons (p) { polygons = p || [] },
      setHighlightLines (l) { highlightLines.length = 0; for (const x of l || []) highlightLines.push(x) },
      setAutoRotate (v) { autoRotate = !!v },
      setWireframe (v) { wireframe = !!v },
      setShowBounds (v) { showBounds = !!v },
      reset () { yaw = opts.yaw != null ? opts.yaw : -0.7; pitch = opts.pitch != null ? opts.pitch : 0.42; zoom = 1 },
      zoomBy (f) { zoom = Math.max(0.5, Math.min(4, zoom * f)) },
      dispose () {
        disposed = true
        cancelAnimationFrame(rafId)
        canvas.removeEventListener('pointerdown', onPointerDown)
        canvas.removeEventListener('pointermove', onPointerMove)
        canvas.removeEventListener('pointerup', onPointerUp)
        canvas.removeEventListener('pointercancel', onPointerUp)
        canvas.removeEventListener('wheel', onWheel)
      }
    }
  }

  window.PipeViewer = { create }
})()
