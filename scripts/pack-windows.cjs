'use strict'

const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { build } = require('../package.json')

async function main() {
  if (process.platform === 'win32' && !process.env.ELECTRON_BUILDER_NSIS_DIR) {
    // The NSIS 3.12 .cmd launcher loses quoting in /X commands on Windows.
    // Let the pinned builder fetch its verified bundle, then invoke the native compiler.
    const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows')
    const compiler = await getMakeNsisPath(build.toolsets.nsis)
    if (path.basename(compiler.path) === 'makensis.cmd') {
      process.env.ELECTRON_BUILDER_NSIS_DIR = path.join(path.dirname(compiler.path), 'windows')
    }
  }
  const args = [require.resolve('electron-builder/cli.js'), '--win', '--x64', '--publish', 'never', ...process.argv.slice(2)]
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
