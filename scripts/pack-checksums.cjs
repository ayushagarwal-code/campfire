'use strict';

// Hash the final installer and portable archive after compression.
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const dist = join(__dirname, '..', 'dist');
const files = ['Campfire-Setup-x64.exe', 'Campfire-windows-x64.zip'];

async function checksum(name) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(join(dist, name))) hash.update(bytes);
  return hash.digest('hex') + '  ' + name;
}

async function main() {
  const lines = await Promise.all(files.map(checksum));
  await writeFile(join(dist, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
}

main().catch(error => {
  console.error('Could not create package checksums.', error.message);
  process.exitCode = 1;
});
