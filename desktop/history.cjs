'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

async function loadHistory(file, defaultFolder) {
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
  return {
    automatic: data?.automatic !== false,
    folder: typeof data?.folder === 'string' && path.isAbsolute(data.folder) ? data.folder : defaultFolder,
    marshmallows: Number.isSafeInteger(data?.marshmallows) && data.marshmallows >= 0 ? data.marshmallows : 0,
    items: Array.isArray(data?.items) ? data.items : []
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
    if (item.status === 'completed' && !completed.has(item.id)) history.marshmallows++;
  }
  return true;
}

// Never pass source links or local file paths to the page.
function publicItem({ id, browser, name, received, speed, total, createdAt, completedAt, status, error }) {
  return { id, ...(browser ? { browser: true } : {}), name, received, speed, total, createdAt, completedAt, status, error };
}

async function saveHistory(file, { folder, marshmallows, items, automatic = true }) {
  // Browser-provided URLs may contain temporary tokens. Keep them in memory only.
  const records = items.filter(item => !item.browser || item.status === 'completed').map(item => {
    const record = publicItem(item);
    // Only unfinished downloads need the original link for retry.
    if (item.status === 'completed') record.path = item.path;
    else record.url = item.url;
    return record;
  });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify({ folder, marshmallows, automatic, items: records }), { mode: 0o600 });
  await fs.rename(tmp, file);
}

module.exports = { loadHistory, updateHistory, publicItem, saveHistory };
