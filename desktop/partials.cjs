'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

// Never open an arbitrary path from history. Use the original directory,
// a generated basename, and the identity of the file that we created.
const key = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function location(item) {
  const { directory, partial } = item;
  if (typeof directory !== 'string' || !path.isAbsolute(directory) ||
      typeof partial?.key !== 'string' || !key.test(partial.key)) return null;
  return path.join(directory, '.campfire-' + partial.key + '.part');
}

function matches(stat, expected) {
  return stat.isFile() && stat.nlink === 1n &&
    String(stat.dev) === expected.dev && String(stat.ino) === expected.ino &&
    String(stat.birthtimeNs) === expected.birth;
}

async function discard(item) {
  const name = location(item);
  const expected = item.partial;
  item.partial = undefined;
  item.resumable = false;
  if (!name) return;
  try {
    if (matches(await fs.lstat(name, { bigint: true }), expected)) await fs.unlink(name);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not remove the temporary file.', error.code);
  }
}

async function openPart(item) {
  const previous = location(item);
  if (previous) {
    try {
      if (matches(await fs.lstat(previous, { bigint: true }), item.partial)) {
        const file = await fs.open(previous, constants.O_RDWR | (constants.O_NOFOLLOW || 0));
        try {
          if (matches(await file.stat({ bigint: true }), item.partial)) return { file, name: previous };
        } catch (error) {
          await file.close();
          throw error;
        }
        await file.close();
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const partial = { key: randomUUID() };
  const name = location({ directory: item.directory, partial });
  const file = await fs.open(name, 'wx+', 0o600);
  try {
    const stat = await file.stat({ bigint: true });
    item.partial = { ...partial, dev: String(stat.dev), ino: String(stat.ino), birth: String(stat.birthtimeNs) };
    item.received = 0;
    item.resumable = false;
    return { file, name };
  } catch (error) {
    await file.close();
    throw error;
  }
}

async function checkPart(item) {
  const name = location(item);
  const stat = name && await fs.lstat(name, { bigint: true });
  if (!stat || !matches(stat, item.partial) || stat.size !== BigInt(item.received)) {
    throw new Error('Temporary file replaced.');
  }
  return name;
}

module.exports = { openPart, discard, checkPart };
