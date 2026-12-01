'use strict'
// Build the two browser bundles used by lab/index.html:
//   web/vendor/old.bundle.js  -> window.OldModeling (pristine original engine)
//   web/vendor/new.bundle.js -> window.NewModeling (optimized package)
// Run: node build-web.js
const esbuild = require('esbuild')
const path = require('path')

const webDir = path.join(__dirname, 'web')

const common = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome90', 'firefox90', 'safari14'],
  logLevel: 'info',
  sourcemap: false
}

const builds = [
  { entry: path.join(webDir, 'old.entry.js'), globalName: 'OldModeling', out: path.join(webDir, 'vendor', 'old.bundle.js') },
  { entry: path.join(webDir, 'new.entry.js'), globalName: 'NewModeling', out: path.join(webDir, 'vendor', 'new.bundle.js') }
]

;(async () => {
  for (const b of builds) {
    await esbuild.build({ ...common, entryPoints: [b.entry], globalName: b.globalName, outfile: b.out })
    console.log('built', path.relative(process.cwd(), b.out))
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
