'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { kindOf } = require('../ui/kinds.mjs');

// Keep partials and their checkpoints in the original download directory.
// Decide where to publish only after the server supplies the final filename.
async function destinationFor(item) {
  if (item.organize !== true) return item.directory;
  const kind = kindOf(item.name);
  const target = path.join(item.directory, kind);
  try {
    try { await fs.mkdir(target); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const stat = await fs.lstat(target);
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      const [base, actual] = await Promise.all([fs.realpath(item.directory), fs.realpath(target)]);
      if (path.relative(base, actual) === kind) return target;
    }
  } catch { /* The root still works if a subfolder cannot be created. */ }
  // A file, junction or restricted directory may already have the same name.
  item.organize = false;
  return item.directory;
}

module.exports = { destinationFor };
