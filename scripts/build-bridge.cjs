'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const project = path.resolve(__dirname, '..')
const output = path.join(project, 'build', 'generated', 'CampfireBridge.exe')
fs.mkdirSync(path.dirname(output), { recursive: true })
const result = spawnSync('go', [
  'build', '-trimpath', '-buildvcs=false', '-ldflags=-H=windowsgui -s -w', '-o', output, '.'
], {
  cwd: path.join(project, 'native'),
  env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0', GOWORK: 'off' },
  stdio: 'inherit'
})
if (result.error) throw new Error('Install Go 1.26 or later to build the Windows browser bridge.', { cause: result.error })
process.exitCode = result.status ?? 1
