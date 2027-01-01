'use strict';

const { randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

class DownloadError extends Error {}

function parseLink(value, base) {
  if (typeof value === 'string' && value.trim() && value.length <= 16_384) {
    try {
      const url = new URL(value.trim(), base);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
        url.hash = '';
        return url;
      }
    } catch { /* Report the same validation error for all malformed links. */ }
  }
  throw new DownloadError('Enter an HTTP or HTTPS link without embedded credentials.');
}

function decode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

// Keep a short extension and leave room for conflict suffixes on Windows and Unix.
function safeName(value) {
  const name = value.split(/[\\/]/).pop()
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069<>:"|?*]/gu, '_')
    .trim().replace(/[. ]+$/, '') || 'download';
  const ext = path.extname(name);
  const suffix = Buffer.byteLength(ext) <= 32 ? ext : '';
  let stem = '';
  for (const char of name.slice(0, name.length - suffix.length)) {
    if (Buffer.byteLength(stem + char) > 180) break;
    stem += char;
  }
  const result = (stem + suffix).replace(/[. ]+$/, '') || 'download';
  return /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(?:\.|$)/i.test(result)
    ? '_' + result : result;
}

function fileName(url, disposition = '') {
  const utf = /(?:^|;)\s*filename\*\s*=\s*utf-8'[^']*'([^;]+)/i.exec(disposition);
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition);
  return safeName((utf && decode(utf[1].trim())) || plain?.[1] || plain?.[2]
    || decode(url.pathname.split('/').pop()));
}

async function getResponse(url, job, redirects = 0) {
  const client = url.protocol === 'https:' ? https : http;
  const response = await new Promise((resolve, reject) => {
    const request = client.get(url, {
      signal: job.controller.signal,
      headers: { 'User-Agent': 'Campfire/1.0', 'Accept-Encoding': 'identity' }
    }, resolve);
    request.on('error', reject);
  });

  job.lastProgress = performance.now();
  const code = response.statusCode;
  if (code === 200) return { url, response };
  response.destroy();
  if ([301, 302, 303, 307, 308].includes(code) && response.headers.location) {
    if (redirects >= 8) throw new DownloadError('Too many redirects.');
    const target = parseLink(response.headers.location, url);
    if (url.protocol === 'https:' && target.protocol !== 'https:') {
      throw new DownloadError('The link redirected to an insecure connection.');
    }
    return getResponse(target, job, redirects + 1);
  }
  throw new DownloadError(`The server returned HTTP ${code}.`);
}

// A hard link publishes the finished file atomically, without replacing anything.
// Use exclusive copy on volumes that do not support hard links, e.g. exFAT.
async function publish(part, directory, name) {
  if (process.platform === 'win32') {
    try {
      await fs.writeFile(part + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n');
    } catch (error) {
      if (!['EINVAL', 'ENOENT', 'ENOTSUP'].includes(error.code)) throw error;
    }
  }
  const { name: stem, ext } = path.parse(name);
  for (let index = 0; index < 1000; index++) {
    const candidate = path.join(directory, index ? `${stem} (${index})${ext}` : name);
    try {
      try {
        await fs.link(part, candidate);
      } catch (error) {
        if (!['EPERM', 'ENOTSUP', 'ENOSYS', 'EXDEV', 'EINVAL'].includes(error.code)) throw error;
        await fs.copyFile(part, candidate, constants.COPYFILE_EXCL);
      }
      return candidate;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new DownloadError('Too many files with this name. Choose another folder.');
}

async function transfer(job, directory, notify) {
  const { item, controller: { signal } } = job;
  const part = path.join(directory, `.campfire-${randomUUID()}.part`);
  const file = await fs.open(part, 'wx');
  try {
    try {
      const { response, url } = await getResponse(parseLink(item.url), job);
      item.name = fileName(url, response.headers['content-disposition']);
      const size = Number(response.headers['content-length']);
      item.total = Number.isSafeInteger(size) && size > 0 ? size : 0;
      notify();
      for await (const chunk of response) {
        while (job.paused) await job.paused;
        signal.throwIfAborted();
        await file.writeFile(chunk);
        item.received += chunk.length;
      }
      if (!response.complete || (item.total && item.total !== item.received)) {
        throw new DownloadError('The connection closed before the file was complete.');
      }
    } finally {
      await file.close();
    }
    while (job.paused) await job.paused;
    signal.throwIfAborted();
    job.finishing = true;
    item.path = await publish(part, directory, item.name);
    item.name = path.basename(item.path);
    item.status = 'completed';
    item.completedAt = Date.now();
    item.total = item.received;
  } finally {
    try { await fs.unlink(part); }
    catch (error) { console.warn('Could not remove the partial download.', error.code); }
  }
}

function describeError(error) {
  if (error instanceof DownloadError) return error.message;
  switch (error.code) {
    case 'ENOSPC': return 'The drive is out of space.';
    case 'EACCES': case 'EPERM': case 'EROFS': case 'ENOENT': case 'ENOTDIR':
      return 'Cannot save here. Choose a writable download folder.';
    case 'ENOTFOUND': case 'EAI_AGAIN': return 'Cannot find this server. Check the link.';
    case 'ECONNRESET': case 'ERR_STREAM_PREMATURE_CLOSE':
      return 'The connection closed before the file was complete.';
    default: return 'Download failed. Check your connection and try again.';
  }
}

function restore(entry) {
  if (typeof entry?.id !== 'string' || !entry.id || typeof entry.name !== 'string') return;
  const item = { ...entry, name: safeName(entry.name), speed: 0 };
  if (item.status === 'completed' && !item.url) return { ...item, url: '' };
  try { item.url = parseLink(item.url).href; } catch { return; }
  if (!['completed', 'error', 'canceled'].includes(item.status)) {
    item.status = 'error';
    item.error = 'Interrupted when Campfire closed. Retry to start again.';
    item.path = '';
  }
  return item;
}

function createManager({ getDirectory, onChange = () => {}, initialItems = [] }) {
  const items = new Map();
  const jobs = new Map();
  let closing = false;
  if (Array.isArray(initialItems)) {
    for (const record of initialItems.slice().reverse()) {
      const item = restore(record);
      if (item) items.set(item.id, item);
    }
  }

  const list = () => Array.from(items.values(), item => ({ ...item })).reverse();
  function notify() {
    try { onChange(list()); }
    catch (error) { console.warn('Could not update download status.', error); }
  }

  function start(link, id = randomUUID()) {
    if (closing) throw new DownloadError('Campfire is closing.');
    const url = parseLink(link);
    const directory = getDirectory();
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
      throw new DownloadError('Choose a download folder first.');
    }
    const item = {
      id, name: fileName(url), url: url.href, path: '', createdAt: Date.now(),
      received: 0, total: 0, speed: 0, status: 'downloading', error: ''
    };
    // Each retry gets its own object so cleanup of the old attempt cannot affect it.
    items.delete(id);
    items.set(id, item);
    const job = { item, controller: new AbortController(), lastProgress: performance.now() };
    jobs.set(item, job);
    let lastTime = performance.now();
    let lastBytes = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      const speed = Math.round((item.received - lastBytes) * 1000 / (now - lastTime));
      if (job.paused || speed > 0) job.lastProgress = now;
      // Include DNS and connection stalls, but never time out a user pause.
      if (!job.finishing && now - job.lastProgress > 30_000) {
        job.controller.abort(new DownloadError('The connection timed out.'));
      }
      lastBytes = item.received;
      lastTime = now;
      if (item.status === 'downloading' && (speed || item.speed)) {
        item.speed = speed;
        notify();
      }
    }, 250);
    job.done = transfer(job, directory, notify).catch(error => {
      if (item.status === 'canceled') return;
      item.status = 'error';
      item.error = describeError(job.controller.signal.reason || error);
    }).finally(() => {
      clearInterval(timer);
      item.speed = 0;
      jobs.delete(item);
      notify();
    });
    notify();
    return id;
  }

  function pause(id) {
    const job = jobs.get(items.get(id));
    if (!job || job.finishing || job.item.status !== 'downloading') return;
    job.paused = new Promise(resolve => { job.wake = resolve; });
    job.item.status = 'paused';
    job.item.speed = 0;
    notify();
  }

  function release(id, cancel) {
    const job = jobs.get(items.get(id));
    if (!job || job.finishing || job.controller.signal.aborted) return;
    if (!cancel && !job.paused) return;
    job.item.status = cancel ? 'canceled' : 'downloading';
    job.item.speed = 0;
    job.paused = null;
    job.wake?.();
    if (cancel) job.controller.abort();
    notify();
  }

  return {
    list, pause,
    add: link => start(link),
    resume: id => release(id, false),
    cancel: id => release(id, true),
    retry(id) {
      const item = items.get(id);
      if (item && ['error', 'canceled'].includes(item.status)) return start(item.url, id);
    },
    remove(id) {
      if (['error', 'canceled', 'completed'].includes(items.get(id)?.status)) {
        items.delete(id);
        notify();
      }
    },
    clearCompleted() {
      for (const item of items.values()) if (item.status === 'completed') items.delete(item.id);
      notify();
    },
    async shutdown() {
      closing = true;
      for (const item of items.values()) release(item.id, true);
      await Promise.all([...jobs.values()].map(job => job.done));
    }
  };
}

module.exports = { createManager };
