'use strict';

const { randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const dns = require('node:dns');
const net = require('node:net');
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

// The browser automatically offers untrusted links. Check both literal IPs and
// DNS answers at connection time, without a second lookup or a pooled socket.
const nonPublic = new net.BlockList();
for (const cidr of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20'
]) {
  const [address, prefix] = cidr.split('/');
  nonPublic.addSubnet(address, Number(prefix), net.isIPv6(address) ? 'ipv6' : 'ipv4');
}

function isPublic(address) {
  if (net.isIPv4(address)) return !nonPublic.check(address);
  // Only IPv6 global unicast. This excludes local and IPv4-mapped addresses.
  return net.isIPv6(address) && /^[23]/.test(address) && !nonPublic.check(address, 'ipv6');
}

function decline() {
  return new DownloadError('Continue this download in your browser.');
}

function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some(({ address }) => !isPublic(address))) return callback(decline());
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

const activeFile = /\.(?:exe|com|msi|msp|msix|msixbundle|appx(?:bundle)?|appinstaller|application|msc|jar|jnlp|ps[12]|ps1xml|ps[dm]1|sh|bash|pyw?|pl|rb|bat|cmd|scr|pif|cpl|sys|dll|ocx|hta|html?|xhtml|jse?|[cm]js|vbs?|vbe|ws[cfh]|lnk|url|scf|settingcontent-ms|library-ms|search-ms|reg|inf|chm|docm|xlsm|pptm|iso|img|vhdx?|svgz?|crx|xpi|xll|xlam|ppam|gadget|diagcab|sct|wsc|hlp|mst|der|cer|crt|pfx)$/i;
const activeType = /(?:html|javascript|ecmascript|executable|msdos-program|msdownload|x-msi|x-sh|x-bat|x-powershell|java-archive|svg\+xml|macroenabled)/i;
const mediaType = type => (type || '').split(';')[0].trim().toLowerCase();

function browserOffer({ url: link, filename = '', total = -1, mime = '' } = {}) {
  const url = parseLink(link);
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (url.port || (net.isIP(host) ? !isPublic(host)
    : !host.includes('.') || /\.(?:localhost|local|internal|arpa|onion)$/i.test(host))) throw decline();
  if (typeof filename !== 'string' || filename.length > 1024 ||
      typeof mime !== 'string' || mime.length > 256 ||
      !Number.isSafeInteger(total) || total < -1) throw decline();
  const name = filename && safeName(filename);
  if (activeFile.test(name) || activeFile.test(fileName(url)) || activeType.test(mime)) throw decline();
  return { url, name, total, mime: mediaType(mime) };
}

function validateFile(response, offer) {
  const headers = response.headers;
  const encoding = headers['content-encoding'];
  const length = headers['content-length'];
  const type = mediaType(headers['content-type']);
  const disposition = headers['content-disposition'] || '';
  const serverName = fileName(offer.url, disposition);
  const name = offer.name || serverName;
  if (headers['www-authenticate'] || headers['content-range'] ||
      (encoding && encoding.toLowerCase() !== 'identity') ||
      (length !== undefined && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)))) ||
      (offer.total > 0 && Number(length) !== offer.total)) throw decline();

  const attachment = /^attachment(?:\s*;|$)/i.test(disposition);
  const ext = path.extname(name).toLowerCase();
  if (activeType.test(type) || activeFile.test(serverName) ||
      (offer.mime && type && offer.mime !== type) ||
      ((!offer.mime || !type) && !attachment && !ext) ||
      (/filename\*?\s*=/i.test(disposition) && ext && path.extname(serverName) &&
        ext !== path.extname(serverName).toLowerCase())) throw decline();
  return name;
}

// Check the body too. Some login portals return a successful response with a
// file MIME type. A small prefix is enough to reject obvious HTML or PE files.
function validatePrefix(bytes) {
  const start = bytes.toString('utf8', 0, 512).trimStart();
  if (/^MZ|^<(?:!doctype\s+html|html|head|body|script|form|meta|title|iframe|svg)\b/i.test(start)) throw decline();
  // If a possible tag or executable signature was split across packets, hold
  // readiness until enough bytes arrive to classify it, or the stream ends.
  return bytes.length >= 512 || (start.length > 0 && !/^m$/i.test(start) &&
    !start.startsWith('\ufffd') && (!start.startsWith('<') || start.length >= 32));
}

async function getResponse(url, job, redirects = 0) {
  const client = url.protocol === 'https:' ? https : http;
  const response = await new Promise((resolve, reject) => {
    const request = (job.browserRequest || client.get)(url, {
      ...(job.offer && { agent: false, lookup: publicLookup }),
      signal: job.controller.signal,
      headers: { 'User-Agent': 'Campfire/1.0', 'Accept-Encoding': 'identity' }
    }, resolve);
    request.on('error', reject);
  });

  job.lastProgress = performance.now();
  const code = response.statusCode;
  if (code === 200) return { url, response };
  response.destroy();
  if (job.offer) throw decline();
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

async function writeBody(job, file, response, notify, prepare) {
  const { item, controller: { signal } } = job;
  const size = Number(response.headers['content-length']);
  item.total = Number.isSafeInteger(size) && size > 0 ? size : 0;
  if (!prepare) notify();
  let prefix = job.offer && Buffer.alloc(0);
  for await (const chunk of response) {
    while (job.paused) await job.paused;
    signal.throwIfAborted();
    if (prefix) {
      prefix = Buffer.concat([prefix, chunk.subarray(0, 512 - prefix.length)]);
      if (validatePrefix(prefix)) prefix = null;
    }
    await file.writeFile(chunk);
    item.received += chunk.length;
    if (prepare && !prefix) {
      await prepare(response);
      signal.throwIfAborted();
      prepare = null;
    }
  }
  if (!response.complete || (item.total && item.total !== item.received)) {
    throw new DownloadError('The connection closed before the file was complete.');
  }
  if (prepare) await prepare(response);
}

async function transfer(job, notify, prepare) {
  const { directory, item, controller: { signal } } = job;
  const part = path.join(directory, `.campfire-${randomUUID()}.part`);
  const file = await fs.open(part, 'wx', 0o600);
  try {
    let source;
    try {
      signal.throwIfAborted();
      source = await getResponse(parseLink(item.url), job);
      item.name = job.offer
        ? validateFile(source.response, job.offer)
        : fileName(source.url, source.response.headers['content-disposition']);
      await writeBody(job, file, source.response, notify, prepare);
    } finally {
      source?.response.destroy();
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
  if (item.browser) return; // Automatic links are only retryable in the session that received them.
  try { item.url = parseLink(item.url).href; } catch { return; }
  if (!['completed', 'error', 'canceled'].includes(item.status)) {
    item.status = 'error';
    item.error = 'Interrupted when Campfire closed. Retry to start again.';
    item.path = '';
  }
  return item;
}

function createManager({ getDirectory, onChange = () => {}, initialItems = [], browserRequest }) {
  const items = new Map();
  const jobs = new Map();
  const reservations = new Set();
  const browserOffers = new WeakMap();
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

  function createJob(link, id = randomUUID(), offer) {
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
    if (offer) {
      item.browser = true;
      browserOffers.set(item, offer);
    }
    return { item, directory, offer, browserRequest: offer && browserRequest, controller: new AbortController() };
  }

  function activate(job, running) {
    const { item } = job;
    const id = item.id;
    // Each retry gets its own object so cleanup of the old attempt cannot affect it.
    items.delete(id);
    items.set(id, item);
    job.lastProgress = performance.now();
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
    job.done = running.catch(error => {
      if (item.status === 'canceled') return;
      item.status = 'error';
      item.error = describeError(job.controller.signal.reason || error);
    }).finally(() => {
      clearInterval(timer);
      item.speed = 0;
      jobs.delete(item);
      if (item.browser && item.status === 'completed') {
        item.url = '';
        browserOffers.delete(item);
      }
      notify();
    });
    notify();
    return id;
  }

  function start(link, id, offer) {
    const job = createJob(link, id, offer);
    return activate(job, transfer(job, notify));
  }

  // The original browser transfer can still be resumed until the bridge commits.
  // Hold the same request after its first successful write. No second GET, history
  // event, reward or published file can occur while the reservation is pending.
  async function prepareBrowser(input, { signal } = {}) {
    signal?.throwIfAborted();
    const offer = browserOffer(input);
    const job = createJob(offer.url.href, undefined, offer);
    const ready = Promise.withResolvers();
    const proceed = Promise.withResolvers();
    const running = transfer(job, notify, response => {
      ready.resolve(response);
      return proceed.promise;
    });
    function detach() {
      reservations.delete(abort);
      signal?.removeEventListener('abort', abort);
    }
    let cleanup = Promise.resolve();
    function abort() {
      if (reservations.has(abort)) {
        detach();
        job.controller.abort();
        proceed.resolve();
        cleanup = running.catch(() => {});
      }
      return cleanup;
    }
    reservations.add(abort);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const response = await Promise.race([ready.promise, running]);
      signal?.throwIfAborted();
      function commit() {
        if (!reservations.has(abort) || closing || response.errored ||
            (response.destroyed && !response.complete)) {
          abort();
          throw decline();
        }
        detach();
        const id = activate(job, running);
        proceed.resolve();
        return id;
      }
      return { commit, abort };
    } catch (error) {
      await abort();
      throw error;
    }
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
    list, pause, prepareBrowser,
    add: link => start(link),
    resume: id => release(id, false),
    cancel: id => release(id, true),
    retry(id) {
      const item = items.get(id);
      if (item && ['error', 'canceled'].includes(item.status)) return start(item.url, id, browserOffers.get(item));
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
      await Promise.all([...Array.from(reservations, abort => abort()), ...Array.from(jobs.values(), job => job.done)]);
    }
  };
}

module.exports = { createManager };
