'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { openRepository } = require('../repositories/profile.cjs');
const { decodeHistory, encodeHistory, writeRecovery } = require('../history.cjs');

async function readLegacy(file) {
  try {
    const raw = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) throw new SyntaxError('Bad saved profile.');
    return raw;
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    if (error instanceof SyntaxError) throw new Error('The previous Campfire profile is damaged. Restore a saved copy before continuing.');
    throw error;
  }
}

async function openProfile(folder, defaultFolder, protection, onWarning = () => {}) {
  const file = path.join(folder, 'campfire.json');
  const db = path.join(folder, 'campfire.sqlite');
  let repository, restored = false, history;
  try {
    repository = openRepository(db);
  } catch (error) {
    // Only quarantine confirmed corruption. Never reset a busy, read-only,
    // incompatible or temporarily inaccessible database.
    if (![11,26].includes(error.errcode & 255)) throw error;
    const backup = await readLegacy(file);
    if (!backup) throw new Error('Campfire could not open the database. Keep the profile folder for recovery.');
    decodeHistory(backup, defaultFolder, protection, true);
    const suffix = '.damaged-' + Date.now();
    for (const ext of ['-wal','-shm','']) {
      try { await fs.rename(db + ext, db + suffix + ext); }
      catch (err) { if (err.code !== 'ENOENT' || !ext) throw err; }
    }
    repository = openRepository(db);
    restored = true;
  }

  let secrets = new Map();
  let latest, timer, writing = Promise.resolve(), closed = false;
  function commit(state) {
    if (closed) throw new Error('Campfire profile is closed.');
    const active = new Map();
    const encoded = encodeHistory(state, protection, text => {
      const protectedText = secrets.get(text) || protection.encryptString(text).toString('base64');
      active.set(text, protectedText);
      return protectedText;
    });
    repository.commit(encoded);
    secrets = active;
    latest = { ...encoded, camp: structuredClone(encoded.camp) };
    // A burst of checkpoint updates should result in one JSON recovery copy.
    if (!timer) timer = setTimeout(() => {
      flush().catch(() => onWarning('Could not refresh the recovery copy. Check your disk space.'));
    }, 1200).unref();
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    const snapshot = latest;
    const write = () => writeRecovery(file, snapshot);
    writing = writing.then(write, write);
    return writing;
  }
  function close() {
    if (closed) return;
    clearTimeout(timer);
    closed = true;
    secrets.clear();
    repository.close();
  }
  try {
    const current = repository.load();
    const raw = current || await readLegacy(file);
    history = decodeHistory(raw, defaultFolder, protection, true);
    if (restored) {
      // A backup may predate completion. Do not silently re-download files.
      for (const item of history.items) {
        if (item.resumeOnOpen) {
          item.status = 'paused';
          delete item.startAt;
        }
      }
      onWarning('Recovered your last saved profile. Review paused downloads before resuming.');
    }
    if (!current) {
      commit(history);
      await flush();
    }
  } catch (error) {
    close();
    throw error;
  }
  return { history, commit, flush, close };
}

module.exports = { openProfile };
