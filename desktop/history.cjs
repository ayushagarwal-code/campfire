'use strict';

const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { recordFile, restoreCamp } = require('../ui/camp.mjs');
const { normalizeLimits } = require('./limits.cjs');

async function loadHistory(file, defaultFolder, protection) {
  let data;
  try {
    data = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) {
      // Keep the original available for recovery if a file was damaged.
      await fs.rename(file, file + '.invalid-' + Date.now());
    } else if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  return decodeHistory(data, defaultFolder, protection);
}

function decodeHistory(data, defaultFolder, protection, strict = false) {
  const browserResume = data?.browserResume === true && !!protection;
  const items = [];
  for (const entry of Array.isArray(data?.items) ? data.items : []) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.status === 'completed') {
      items.push(entry);
      continue;
    }
    if (typeof entry.encrypted !== 'string') {
      if (!entry.browser) items.push(entry);
      continue;
    }
    if (!protection) {
      if (strict) throw new Error('Windows link protection is unavailable. Reopen Campfire under the original Windows account.');
      continue;
    }
    if (entry.browser && !browserResume) continue;
    try {
      const { url, hint } = JSON.parse(protection.decryptString(Buffer.from(entry.encrypted, 'base64')));
      if (typeof url !== 'string') throw new Error('Invalid saved download.');
      const { encrypted, ...rest } = entry;
      items.push({ ...rest, url, ...(entry.browser ? { hint, restoredBrowser:true } : {}) });
    } catch {
      if (strict) throw new Error('Windows could not unlock your saved links. The original profile has been preserved.');
    }
  }
  return {
    camp: restoreCamp(data?.camp, data?.marshmallows, items), closeToTray: data?.closeToTray === true,
    limits: normalizeLimits(data?.limits), browserResume, organize: data?.organize === true,
    theme: ['dark','light','system'].includes(data?.theme) ? data.theme : 'dark',
    notifications: data?.notifications === true,
    setupComplete: !!data && data.setupComplete !== false,
    automatic: data?.automatic !== false,
    folder: typeof data?.folder === 'string' && path.isAbsolute(data.folder) ? data.folder : defaultFolder,
    marshmallows: Number.isSafeInteger(data?.marshmallows) && data.marshmallows >= 0 ? data.marshmallows : 0,
    items
  };
}

// A completion can appear in several progress updates, including other jobs' updates.
// Count transitions once and skip disk writes for speed and byte changes alone.
function updateHistory(history, items) {
  const previous = history.items;
  history.items = items;
  if (items.length === previous.length && items.every((item, i) =>
    item.id === previous[i].id && item.status === previous[i].status)) return false;

  const completed = new Set(previous.filter(item => item.status === 'completed').map(item => item.id));
  for (const item of items) {
    if (item.status === 'completed' && !completed.has(item.id)) {
      history.marshmallows++;
      if (history.camp) recordFile(history.camp.stats, item);
    }
  }
  return true;
}

// Never pass source links or local file paths to the page.
function publicItem({ id, browser, name, received, speed, total, createdAt, completedAt, status, error,
  connections, resumable, retryCount, retryAt, queuePosition, startAt, organize }) {
  return { id, ...(browser ? { browser: true } : {}), name, received, speed, total, createdAt, completedAt,
    status, error, connections, resumable, retryCount, retryAt, queuePosition, startAt, organize: organize === true };
}

function encodeHistory({ theme = "dark", notifications = false, setupComplete = true, folder, marshmallows, items, automatic = true, limits, browserResume = false, organize = false, camp, closeToTray = false }, protection, seal = text => protection.encryptString(text).toString('base64')) {
  const remember = browserResume && !!protection;
  const records = [];
  for (const item of items) {
    const record = publicItem(item);
    if (item.status === 'completed') {
      record.path = item.path;
    } else {
      if (item.browser) {
        // Never downgrade to plaintext when Windows protection isn't available.
        if (!remember || item.status === 'canceled') continue;
        const secret = JSON.stringify({ url: item.url, hint: item.hint });
        record.encrypted = seal(secret);
      } else if (protection && item.url) {
        record.encrypted = seal(JSON.stringify({ url: item.url }));
      } else record.url = item.url;
      record.directory = item.directory;
      if (item.status !== 'canceled') record.partial = item.partial;
      if (item.status === 'paused') record.pauseOrder = item.pauseOrder;
      record.resumeOnOpen = ['paused','downloading','retrying','queued','scheduled'].includes(item.status);
    }
    records.push(record);
  }
  return { folder, marshmallows, camp, closeToTray: closeToTray === true, automatic, organize: organize === true,
    theme, notifications, setupComplete, limits: normalizeLimits(limits), browserResume: remember, items: records };
}

async function writeRecovery(file, encoded) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, JSON.stringify(encoded), { flag:'wx', mode:0o600, flush:true });
    await fs.rename(tmp, file);
  } catch (error) {
    if (error.code !== 'EEXIST') await fs.rm(tmp, { force:true }).catch(() => console.warn('Could not remove temporary profile.'));
    throw error;
  }
}

async function saveHistory(file, state, protection) {
  return writeRecovery(file, encodeHistory(state, protection));
}

module.exports = { loadHistory, updateHistory, publicItem, saveHistory, encodeHistory, decodeHistory, writeRecovery };
