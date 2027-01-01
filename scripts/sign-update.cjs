'use strict'
const fs = require('node:fs')
const { sign, verify } = require('node:crypto')
const path = require('node:path')

try {
  const root = path.resolve(__dirname,'..')
  const { version } = require('../package.json')
  const exe = path.join(root, 'dist/Campfire-Setup-x64.exe')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Only stable x.y.z versions can be signed.')
  const key = process.env.CAMPFIRE_UPDATE_KEY || (process.argv[2] && fs.readFileSync(process.argv[2],'utf8'))
  if (!key) throw new Error('Provide the release key through CAMPFIRE_UPDATE_KEY or the path to a private PEM file.')
  const publicKey = fs.readFileSync(path.join(root,'desktop/update-key.pem'))
  const payload = Buffer.concat([Buffer.from('Campfire v' + version + '\n'), fs.readFileSync(exe)])
  const signature = sign(null, payload, key)
  if (!verify(null, payload, publicKey, signature)) throw new Error('This key does not match the public key embedded in Campfire.')
  fs.writeFileSync(exe + '.sig', signature.toString('base64') + '\n')
  console.log('Verified and saved the Campfire v' + version + ' installer signature.')
} catch (error) {
  console.error('Update signing failed.',error.message)
  process.exitCode = 1
}
