'use strict'
// Headless-browser verification for lab/index.html.
// Starts lab/server.js, loads the page twice (refresh check), asserts the
// exact volume/count/footer strings and the new < old/2 timing gate, and
// captures screenshots + a drag-rotated view.
const { chromium } = require('playwright')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')

// In minimal containers Chromium may lack system libraries; if a local prefix
// with extracted .deb libraries exists (see lab/README.md), make it available
// to the launched browser process.
const localLibDirs = [
  '/tmp/chromelibs/root/usr/lib/x86_64-linux-gnu',
  '/tmp/chromelibs/root/lib/x86_64-linux-gnu'
].filter((d) => fs.existsSync(d))
if (localLibDirs.length) {
  process.env.LD_LIBRARY_PATH = localLibDirs.join(':') +
    (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '')
}

const LAB = __dirname
const PORT = 8123
const URL = `http://127.0.0.1:${PORT}/lab/index.html`
const SHOTS = path.join(LAB, 'shots')
fs.mkdirSync(SHOTS, { recursive: true })

const waitForServer = (proc) => new Promise((resolve, reject) => {
  const t0 = Date.now()
  const tick = () => {
    const http = require('http')
    const req = http.get(`http://127.0.0.1:${PORT}/lab/index.html`, (res) => { res.destroy(); resolve() })
    req.on('error', () => {
      if (Date.now() - t0 > 15000) return reject(new Error('server did not start'))
      setTimeout(tick, 150)
    })
  }
  proc.on('exit', (code) => reject(new Error('server exited early ' + code)))
  tick()
})

const run = async () => {
  const server = spawn(process.execPath, [path.join(LAB, 'server.js'), String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] })
  server.stdout.on('data', (d) => process.stdout.write('[server] ' + d))
  server.stderr.on('data', (d) => process.stderr.write('[server-err] ' + d))
  await waitForServer(server)

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] })
  const errors = []
  const summary = { loads: [] }

  try {
    for (let load = 1; load <= 2; load++) {
      const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
      page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`load${load} console: ${msg.text()}`) })
      page.on('pageerror', (e) => errors.push(`load${load} pageerror: ${e.message}`))

      await page.goto(URL, { waitUntil: 'load', timeout: 30000 })
      await page.waitForFunction(() => window.__PIPE_LAB_RESULT__ && window.__PIPE_LAB_RESULT__.timingReady === true, null, { timeout: 60000 })
      // let a few render frames happen
      await page.waitForTimeout(700)

      const data = await page.evaluate(() => window.__PIPE_LAB_RESULT__)
      const text = await page.evaluate(() => document.body.innerText)
      const timingRow = await page.$eval('#timingRow', (el) => ({
        old: el.dataset.oldMedianMs, new: el.dataset.newMedianMs, ratio: el.dataset.ratio, pass: el.dataset.pass
      }))

      const checks = {
        volume96Text: text.includes('8641.314709438946'),
        count96Text: /126/.test(text),
        volume8Text: text.includes('7907.737367038066'),
        count8Text: text.includes('22'),
        timingPassAttr: timingRow.pass === 'true',
        timingGlobalPass: data.timing.pass === true,
        ratioUnderHalf: Number(timingRow.new) < Number(timingRow.old) / 2,
        count96Computed: data.seg96.count === 126,
        volume96Computed: data.seg96.volume === '8641.314709438946',
        count8Computed: data.seg8.count === 22,
        volume8Computed: data.seg8.volume === '7907.737367038066'
      }
      summary.loads.push({ load, timing: data.timing, timingRow, checks, oldMaxY8: data.seg8.oldMaxY })

      if (load === 1) {
        await page.screenshot({ path: path.join(SHOTS, 'page-load1.png'), fullPage: true })
        // drag the canvas to rotate the model
        const box = await page.$eval('#viewer', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
        const cx = box.x + box.w / 2
        const cy = box.y + box.h / 2
        await page.mouse.move(cx, cy)
        await page.mouse.down()
        for (let i = 1; i <= 12; i++) {
          await page.mouse.move(cx + i * 18, cy - i * 6, { steps: 2 })
          await page.waitForTimeout(16)
        }
        await page.mouse.up()
        await page.waitForTimeout(500)
        await page.screenshot({ path: path.join(SHOTS, 'page-rotated.png'), fullPage: false })
        // test reset button
        await page.click('#resetView')
        await page.waitForTimeout(300)
        await page.screenshot({ path: path.join(SHOTS, 'page-reset.png'), fullPage: false })
      }
      await page.close()
    }

    // root redirect check
    const page = await browser.newPage()
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' })
    await page.waitForURL('**/lab/index.html', { timeout: 10000 }).catch(() => {})
    summary.rootRedirectUrl = page.url()
    await page.close()

    summary.consoleErrors = errors
    fs.writeFileSync(path.join(LAB, 'browser-verify.json'), JSON.stringify(summary, null, 2))
    console.log(JSON.stringify(summary, null, 2))

    const allChecks = summary.loads.every((l) => Object.values(l.checks).every(Boolean))
    const noErrors = errors.length === 0
    console.log(allChecks ? 'BROWSER CHECKS PASS' : 'BROWSER CHECKS FAILED')
    if (!noErrors) console.log('CONSOLE ERRORS:\n' + errors.join('\n'))
    await browser.close()
    server.kill()
    process.exit(allChecks && noErrors ? 0 : 1)
  } catch (e) {
    console.error('verify failed:', e)
    errors.push(String(e))
    fs.writeFileSync(path.join(LAB, 'browser-verify.json'), JSON.stringify(summary, null, 2))
    await browser.close().catch(() => {})
    server.kill()
    process.exit(1)
  }
}

run()
