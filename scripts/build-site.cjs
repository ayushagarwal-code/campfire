'use strict'

// Build a self-contained static site. No release token or API calls are needed.
const fs = require('node:fs/promises')
const path = require('node:path')
const { version } = require('../package.json')
const root = path.resolve(__dirname, '..')
const site = path.join(root, 'dist/site')
const repo = 'https://github.com/ayushagarwal-code/campfire'
const installer = repo + '/releases/latest/download/Campfire-Setup-x64.exe'

async function build() {
  const source = path.join(root, 'website')
  const template = await fs.readFile(path.join(source, 'index.html'), 'utf8')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable release version in package.json')
  const html = template.replaceAll('{{version}}',version).replaceAll('{{repo}}',repo).replaceAll('{{installer}}',installer)
  if (html.includes('{{')) throw new Error('Unresolved site template variable')
  await fs.mkdir(path.dirname(site), {recursive:true})
  const staging = await fs.mkdtemp(path.join(path.dirname(site), 'site-build-'))
  try {
    await fs.writeFile(path.join(staging, 'index.html'), html)
    for (const file of ['site.css','site.js']) await fs.copyFile(path.join(source,file),path.join(staging,file))
    await fs.cp(path.join(root,'ui'), path.join(staging,'demo'), {
      recursive:true,
      filter(file) {
        const name = path.relative(path.join(root,'ui'), file).split(path.sep).join('/')
        return !name || name === 'assets' || /^(?:assets\/)?[\w.-]+\.(?:js|mjs|html|css|png|txt|woff2|svg|ogg)$/.test(name)
      }
    })
    await fs.writeFile(path.join(staging,'.nojekyll'),'')
    await fs.rm(site,{force:true,recursive:true})
    await fs.rename(staging,site)
  } finally {
    await fs.rm(staging,{force:true,recursive:true})
  }
  console.log('Built Campfire v' + version + ' site and interactive demo in dist/site')
}
build().catch(error=>{console.error(error.message);process.exitCode=1})
