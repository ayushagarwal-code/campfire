'use strict';

const fs = require('node:fs/promises');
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
  const browserResume = data?.browserResume === true && !!protection;
  const items = [];
  for (const entry of Array.isArray(data?.items) ? data.items : []) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.browser && entry.status !== 'completed') {
      if (!browserResume || typeof entry.encrypted !== 'string') continue;
      try {
        const { url, hint } = JSON.parse(protection.decryptString(Buffer.from(entry.encrypted, 'base64')));
        items.push({ ...entry, url, hint, restoredBrowser: true });
      } catch { /* Other Windows accounts cannot resume this browser transfer. */ }
    } else items.push(entry);
  }
  return {
    camp: restoreCamp(data?.camp, data?.marshmallows, items), closeToTray: data?.closeToTray === true,
    limits: normalizeLimits(data?.limits), browserResume, organize: data?.organize === true,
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

async function saveHistory(file, { folder, marshmallows, items, automatic = true, limits, browserResume = false, organize = false, camp, closeToTray = false }, protection) {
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
        record.encrypted = protection.encryptString(secret).toString('base64');
      } else record.url = item.url;
      record.directory = item.directory;
      if (item.status !== 'canceled') record.partial = item.partial;
      if (item.status === 'paused') record.pauseOrder = item.pauseOrder;
      record.resumeOnOpen = ['paused','downloading','retrying','queued','scheduled'].includes(item.status);
    }
    records.push(record);
  }
  const tmp = file + '.tmp';
  const state = { folder, marshmallows, camp, closeToTray: closeToTray === true, automatic, organize: organize === true, limits: normalizeLimits(limits), browserResume: remember, items: records };
  await fs.writeFile(tmp, JSON.stringify(state), { mode: 0o600, flush: true });
  await fs.rename(tmp, file);
}

module.exports = { loadHistory, updateHistory, publicItem, saveHistory };
