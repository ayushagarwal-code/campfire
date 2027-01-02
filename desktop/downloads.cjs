'use strict';

const { randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const dns = require('node:dns');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const { normalizeLimits, createLimiter, shouldRetry, retryDelay } = require('./limits.cjs');
const { downloadRanges } = require('./ranges.cjs');
const { openPart, discard, checkPart } = require('./partials.cjs');

class DownloadError extends Error {}

const year = 365 * 24 * 60 * 60 * 1000;

function validateStart(startAt) {
  const now = Date.now();
  if (!Number.isSafeInteger(startAt) || startAt <= now || startAt > now + year) {
    throw new DownloadError('Choose a future start time within the next 365 days.');
  }
}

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

// Compare normalized links in the main process so the renderer never needs
// the URLs (including any private query parameters) of existing downloads.
function uniqueLinks(links) {
  if (!Array.isArray(links) || !links.length || links.length > 100) {
    throw new DownloadError('Enter 1 to 100 download links.');
  }
  const unique = new Set();
  let size = links.length - 1;
  let canonicalSize = size;
  for (const [index, value] of links.entries()) {
    let href;
    try {
      // URL accepts tabs, embedded newlines and "https:example.org". A batch
      // must use one complete link per line, matching the desktop form.
      if (typeof value !== 'string' || value.length > 16_384 || !/^https?:\/\//i.test(value.trim()) ||
          /[\s\\\x00-\x1f\x7f]/u.test(value.trim())) throw new TypeError();
      href = parseLink(value).href;
    } catch {
      throw new DownloadError('Enter an HTTP or HTTPS link without spaces or credentials on line ' + (index + 1) + '.');
    }
    if (/[\r\n]/.test(value) || href.length > 16_384) {
      throw new DownloadError('Enter one link of at most 16,384 characters per line.');
    }
    size += Buffer.byteLength(value);
    canonicalSize += Buffer.byteLength(href);
    if (Math.max(size, canonicalSize) > 512 * 1024) throw new DownloadError('Use at most 512 KiB of links at once.');
    unique.add(href);
  }
  return unique;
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
  const length = headers['content-length'];
  const type = mediaType(headers['content-type']);
  const disposition = headers['content-disposition'] || '';
  const serverName = fileName(offer.url, disposition);
  const name = offer.name || serverName;
  if (headers['www-authenticate'] ||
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

async function request(url, job, signal, headers = {}) {
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = (job.browserRequest || client.get)(url, {
      ...(job.offer && { agent: false, lookup: publicLookup }),
      signal,
      headers: { 'User-Agent': 'Campfire/1.0', 'Accept-Encoding': 'identity', ...headers }
    }, resolve);
    request.on('error', reject);
  });
}

async function getResponse(url, job, redirects = 0) {
  const response = await request(url, job, job.controller.signal);
  job.lastProgress = performance.now();
  const code = response.statusCode;
  if (code === 200) {
    // The writer stores bytes verbatim. Neither a partial response nor a
    // transport-encoded body can be published as the requested identity file.
    const headers = response.headers;
    const length = headers['content-length'];
    if (headers['content-range'] !== undefined ||
        (headers['content-encoding'] && !/^identity$/i.test(headers['content-encoding'])) ||
        (length !== undefined && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length))))) {
      response.destroy();
      throw job.offer ? decline() : new DownloadError('The server sent a partial or encoded file. Try the browser.');
    }
    return { url, response };
  }
  response.destroy();
  const failure = job.offer ? decline() : new DownloadError(`The server returned HTTP ${code}.`);
  failure.statusCode = code;
  failure.retryAfter = response.headers['retry-after'];
  if (job.offer) throw failure;
  if ([301, 302, 303, 307, 308].includes(code) && response.headers.location) {
    if (redirects >= 8) throw new DownloadError('Too many redirects.');
    const target = parseLink(response.headers.location, url);
    if (url.protocol === 'https:' && target.protocol !== 'https:') {
      throw new DownloadError('The link redirected to an insecure connection.');
    }
    return getResponse(target, job, redirects + 1);
  }
  throw failure;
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

function describeError(error) {
  if (error instanceof DownloadError) return error.message;
  switch (error.code) {
    case 'ENOSPC': return 'The drive is out of space.';
    case 'EACCES': case 'EPERM': case 'EROFS': case 'ENOENT': case 'ENOTDIR':
      return 'Cannot save here. Choose a writable download folder.';
    case 'ENOTFOUND': case 'EAI_AGAIN': return 'Cannot find this server. Check the link.';
    case 'ETIMEDOUT': return 'The connection timed out.';
    case 'ECONNRESET': case 'ERR_STREAM_PREMATURE_CLOSE':
      return 'The connection closed before the file was complete.';
    default: return 'Download failed. Check your connection and try again.';
  }
}

// Browser downloads must pass the original checks before the extension cancels
// its copy. Keep the first response and feed its prefix to the normal engine.
async function inspectBrowser(source, file) {
  source.iterator = source.response[Symbol.asyncIterator]();
  let prefix = Buffer.alloc(0);
  while (true) {
    const { value, done } = await source.iterator.next();
    if (done) {
      if (!source.response.complete) throw decline();
      break;
    }
    prefix = Buffer.concat([prefix, value]);
    if (validatePrefix(prefix)) break;
  }
  source.prefix = prefix;
  if (file && prefix.length) await file.write(prefix, 0, prefix.length, 0);
}

function restore(record) {
  if (typeof record?.id !== 'string' || !record.id || typeof record.name !== 'string') return;
  const item = { ...record, name: safeName(record.name), speed: 0, connections: 0 };
  if (item.status === 'completed') return { ...item, url: '', partial: undefined };
  if (item.browser && !item.restoredBrowser) return;
  try {
    item.url = parseLink(item.url).href;
    if (item.browser) browserOffer({ ...item.hint, url: item.url });
  } catch { return; }
  if (!Number.isSafeInteger(item.retryCount) || item.retryCount < 0) item.retryCount = 0;
  if (typeof item.directory !== 'string' || !path.isAbsolute(item.directory)) {
    delete item.directory;
    delete item.partial;
  }
  if (!['error', 'canceled'].includes(item.status)) {
    if (item.resumeOnOpen && item.directory) {
      if (item.status === 'scheduled') {
        // A missed start time is valid. A damaged timestamp must never
        // silently turn a future download into an immediate one.
        if (!Number.isSafeInteger(item.startAt) || item.startAt <= 0 || item.startAt > Date.now() + year) {
          item.status = 'error';
          item.error = 'Saved start time unavailable. Retry to start now.';
        }
      } else if (item.status !== 'paused') item.status = 'queued';
    } else {
      item.status = 'error';
      item.error = 'Interrupted when Campfire closed. Retry to start again.';
    }
    item.path = '';
  }
  if (item.status !== 'scheduled') delete item.startAt;
  if (item.status !== 'paused' || !Number.isSafeInteger(item.pauseOrder) || item.pauseOrder < 1) delete item.pauseOrder;
  return item;
}

function createManager({
  getDirectory, onChange = () => {}, initialItems = [], browserRequest,
  limits: initialLimits, checkDirectory = async () => {},
  getOrganize = () => false, destinationFor = item => item.directory,
  canStartScheduled = () => true
}) {
  const items = new Map();
  const pending = new Map();
  const queue = new Set();
  const active = new Set();
  const scheduled = new Set();
  let scheduleTimer;
  let pauseOrder = 0;
  const reservations = new Set();
  const settling = new Set();
  let limits = normalizeLimits(initialLimits);
  const limiter = createLimiter(limits.speed);
  let closing = false;
  let restored = false;

  function track(promise) {
    settling.add(promise);
    promise.then(() => settling.delete(promise), () => settling.delete(promise));
    return promise;
  }

  function makeJob(item) {
    return {
      item, controller: new AbortController(),
      offer: item.browser ? browserOffer({ ...item.hint, url: item.url }) : null,
      browserRequest: item.browser ? browserRequest : undefined,
      waiting: 0, lastProgress: performance.now()
    };
  }

  if (Array.isArray(initialItems)) {
    for (const record of initialItems.slice().reverse()) {
      const item = restore(record);
      if (!item) continue;
      items.set(item.id, item);
      if (item.pauseOrder) pauseOrder = Math.max(pauseOrder, item.pauseOrder);
    }
  }

  function list() {
    let position = 1;
    const order = new Map();
    for (const { item } of queue) order.set(item, position++);
    return Array.from(items.values(), item => ({ ...item, queuePosition: closing ? item.queuePosition : order.get(item) })).reverse();
  }

  function notify(dirty = false) {
    try { onChange(list(), dirty); }
    catch { console.warn('Could not update download status.'); }
  }

  function createItem(link, id = randomUUID(), hint) {
    if (closing) throw new DownloadError('Campfire is closing.');
    const url = parseLink(link);
    const directory = getDirectory();
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
      throw new DownloadError('Choose a download folder first.');
    }
    const item = {
      id, name: fileName(url), url: url.href, path: '', directory, createdAt: Date.now(),
      received: 0, total: 0, speed: 0, status: 'queued', error: '', retryCount: 0,
      connections: 0, resumable: false, organize: Boolean(getOrganize())
    };
    if (hint) {
      item.hint = { filename: hint.name, total: hint.total, mime: hint.mime };
      item.browser = true;
    }
    return item;
  }

  function wake(job) {
    const gate = job.gate;
    job.gate = null;
    gate?.resolve();
    job.lastProgress = performance.now();
  }

  async function wait(job, bytes, signal) {
    signal.throwIfAborted();
    while (job.gate) await job.gate.promise;
    signal.throwIfAborted();
    if (bytes) {
      job.waiting++;
      try { await limiter.wait(bytes, signal); }
      finally { job.waiting--; job.lastProgress = performance.now(); }
    }
    while (job.gate) await job.gate.promise;
    signal.throwIfAborted();
  }

  async function connect(job) {
    const { item } = job;
    await checkDirectory(item.directory);
    await wait(job, 0, job.controller.signal);
    const { file } = await openPart(item);
    job.file = file;
    await wait(job, 0, job.controller.signal);
    const source = await getResponse(parseLink(item.url), job);
    job.source = source;
    source.response.on('error', () => {}); // A paused or provisional body can disconnect before the next read.
    item.name = job.offer ? validateFile(source.response, job.offer)
      : fileName(source.url, source.response.headers['content-disposition']);
    if (job.offer) await inspectBrowser(source, item.partial.saved ? null : file);
  }

  async function releaseFiles(job) {
    job.source?.response.destroy();
    if (job.file) {
      const file = job.file;
      job.file = null;
      await file.close();
    }
  }

  async function transfer(job) {
    const { item, controller: { signal } } = job;
    const connections = limits.connections;
    try {
      if (!job.source) await connect(job);
      const { file, source } = job;
      signal.throwIfAborted();
      await wait(job, 0, signal);
      const saved = item.partial.saved;
      let lastCheckpoint = -Infinity;
      let lastConnections;
      await downloadRanges({
        file, source, saved, connections, signal,
        heartbeat() { job.lastProgress = performance.now(); },
        request: (start, end, validator, rangeSignal) => request(source.url, job, rangeSignal, {
          Range: 'bytes=' + start + '-' + end, 'If-Range': validator
        }),
        wait: (bytes, rangeSignal = signal) => wait(job, bytes, rangeSignal),
        progress(received, total, count, resumable) {
          item.received = received;
          item.total = total;
          item.connections = count;
          item.resumable = resumable;
          job.lastProgress = performance.now();
          if (lastConnections !== count) {
            lastConnections = count;
            notify();
          }
        },
        checkpoint(saved) {
          item.partial = { ...item.partial, saved };
          const now = performance.now();
          if (now - lastCheckpoint >= 2000) {
            lastCheckpoint = now;
            notify(true);
          }
        }
      });
      await wait(job, 0, signal);
      signal.throwIfAborted();
      job.finishing = true;
      await file.sync();
    } finally {
      await releaseFiles(job);
    }
    const destination = await destinationFor(item);
    const part = await checkPart(item);
    item.path = await publish(part, destination, item.name);
    item.name = path.basename(item.path);
    item.status = 'completed';
    item.completedAt = Date.now();
    item.total = item.received;
    item.error = '';
    item.url = '';
    item.partial = undefined;
    item.hint = undefined;
    item.resumable = false;
    try { await fs.unlink(part); }
    catch { console.warn('Could not remove a completed temporary file.'); }
  }

  function measure(job) {
    const { item } = job;
    job.lastProgress = performance.now();
    let time = job.lastProgress;
    let bytes = item.received;
    return setInterval(() => {
      const now = performance.now();
      const speed = Math.max(0, Math.round((item.received - bytes) * 1000 / (now - time)));
      if (!job.gate && !job.waiting && !job.finishing && now - job.lastProgress > 30_000) {
        const timeout = new DownloadError('The connection timed out.');
        timeout.code = 'ETIMEDOUT';
        job.controller.abort(timeout);
      }
      bytes = item.received;
      time = now;
      if (item.status === 'downloading' && (speed || item.speed)) {
        item.speed = speed;
        notify();
      }
    }, 250);
  }

  async function run(job) {
    const { item } = job;
    const meter = measure(job);
    let failure;
    try { await transfer(job); }
    catch (error) { failure = job.controller.signal.reason || error; }
    finally { clearInterval(meter); }
    item.speed = 0;
    item.connections = 0;
    if (failure && job.suspended && !closing && pending.get(item) === job) {
      // Resume may already have put this job back into the FIFO or even
      // assigned it a slot. Reopen only after the previous writers exited.
      job.controller = new AbortController();
      job.source = null;
      job.suspended = false;
      job.running = active.has(job) ? track(run(job)) : null;
      notify(true);
      return;
    }
    const canceled = item.status === 'canceled';
    if (failure && (canceled || !item.partial?.saved)) {
      await discard(item);
      item.received = 0;
    }
    active.delete(job);
    queue.delete(job);
    if (pending.get(item) === job) pending.delete(item);
    if (failure && !closing && item.status !== 'canceled' && items.get(item.id) === item) {
      const next = makeJob(item);
      if (item.status === 'paused') {
        pending.set(item, next);
      } else if (item.retryCount < limits.retries && shouldRetry(failure)) {
        const delay = retryDelay(failure, ++item.retryCount);
        item.status = 'retrying';
        item.retryAt = Date.now() + delay;
        pending.set(item, next);
        next.timer = setTimeout(() => {
          if (closing || item.status !== 'retrying') return;
          enqueue(next);
        }, delay);
      } else {
        item.status = 'error';
        item.error = describeError(failure);
      }
    }
    pump();
    notify(true);
  }

  function pump() {
    if (closing) return;
    for (const job of queue) {
      if (active.size >= limits.concurrent) break;
      queue.delete(job);
      active.add(job);
      job.item.status = 'downloading';
      wake(job);
      if (!job.running) job.running = track(run(job));
    }
  }

  function register(job) {
    if (closing) throw new DownloadError('Campfire is closing.');
    const { item } = job;
    items.set(item.id, item);
    pending.set(item, job);
  }

  function queueJob(job) {
    register(job);
    const { item } = job;
    scheduled.delete(job);
    item.status = 'queued';
    item.retryAt = undefined;
    delete item.startAt;
    delete item.pauseOrder;
    queue.add(job);
  }

  function enqueue(job) {
    queueJob(job);
    pump();
    notify();
    return job.item.id;
  }

  function schedule(job, startAt) {
    register(job);
    job.item.status = 'scheduled';
    job.item.startAt = startAt;
    scheduled.add(job);
  }

  // One timer for all scheduled jobs. Recheck the wall clock periodically
  // for clock changes and long waits that exceed Node's timer limit.
  function checkSchedule() {
    clearTimeout(scheduleTimer);
    if (closing || !scheduled.size || !canStartScheduled()) return;
    const now = Date.now();
    const due = [];
    let delay = 60_000;
    for (const job of scheduled) {
      const remaining = job.item.startAt - now;
      if (remaining <= 0) due.push(job);
      else delay = Math.min(delay, remaining);
    }
    due.sort((a, b) => a.item.startAt - b.item.startAt);
    for (const job of due) queueJob(job);
    if (scheduled.size) scheduleTimer = setTimeout(checkSchedule, delay).unref();
    if (due.length) {
      pump();
      notify();
    }
  }

  function startNow(id) {
    const job = pending.get(items.get(id));
    if (!scheduled.has(job)) return;
    enqueue(job);
    checkSchedule();
  }

  function reschedule(value) {
    const job = pending.get(items.get(value?.id));
    if (!scheduled.has(job)) throw new DownloadError('This download is no longer scheduled.');
    if (value.startAt === 0) return startNow(value.id);
    validateStart(value.startAt);
    job.item.startAt = value.startAt;
    checkSchedule();
    notify(true);
  }

  function filterPending(unique) {
    for (const item of items.values()) {
      if (['downloading', 'queued', 'paused', 'retrying', 'scheduled'].includes(item.status)) {
        unique.delete(item.url);
      }
    }
  }

  function inspect(links) {
    const unique = uniqueLinks(links);
    const count = unique.size;
    filterPending(unique);
    return { duplicates: count - unique.size };
  }

  function addBatch(value) {
    const { links, startAt = 0, allowDuplicates = false } = value || {};
    if (closing) throw new DownloadError('Campfire is closing.');
    if (typeof allowDuplicates !== 'boolean') throw new DownloadError('Invalid duplicate preference.');
    if (startAt !== 0) validateStart(startAt);
    const unique = uniqueLinks(links);
    if (!allowDuplicates) filterPending(unique);
    // Complete validation and prepare every item before starting any one of
    // them. Publish a single queue update even for a full 100-link batch.
    const jobs = Array.from(unique, link => makeJob(createItem(link)));
    for (const job of jobs) {
      if (startAt) schedule(job, startAt);
      else queueJob(job);
    }
    if (jobs.length) {
      if (startAt) checkSchedule();
      else pump();
      notify();
    }
    return { added: jobs.length, skipped: links.length - jobs.length };
  }

  function prioritize(id) {
    const job = pending.get(items.get(id));
    if (!queue.has(job) || queue.values().next().value === job) return;
    const previous = [...queue];
    queue.clear();
    queue.add(job);
    for (const other of previous) queue.add(other);
    notify(true);
  }

  function startPending() {
    if (restored || closing) return;
    restored = true;
    const waiting = [];
    for (const item of items.values()) {
      // Browser capture can enqueue work before the window has finished loading.
      if (pending.has(item)) continue;
      if (item.status === 'paused') pending.set(item, makeJob(item));
      if (item.status === 'scheduled') schedule(makeJob(item), item.startAt);
      if (item.status === 'queued') waiting.push(item);
    }
    // Previously active jobs get their slots before the existing FIFO queue.
    waiting.sort((a,b) => (a.queuePosition || 0) - (b.queuePosition || 0));
    for (const item of waiting) queueJob(makeJob(item));
    if (waiting.length) {
      pump();
      notify();
    }
    checkSchedule();
  }

  async function prepareBrowser(input, { signal } = {}) {
    if (closing) throw decline();
    signal?.throwIfAborted();
    const offer = browserOffer(input);
    const job = makeJob(createItem(offer.url.href, undefined, offer));
    const ready = Promise.withResolvers();
    let cleanup;
    function detach() {
      reservations.delete(abort);
      signal?.removeEventListener('abort', abort);
    }
    function abort() {
      if (!reservations.has(abort)) return cleanup || Promise.resolve();
      detach();
      job.controller.abort();
      cleanup = track(ready.promise.then(async () => {
        await releaseFiles(job).catch(() => {});
        await discard(job.item);
      }));
      return cleanup;
    }
    reservations.add(abort);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      try { await connect(job); }
      finally { ready.resolve(); }
      signal?.throwIfAborted();
      job.controller.signal.throwIfAborted();
      return {
        commit() {
          const { response } = job.source;
          if (!reservations.has(abort) || closing || response.errored ||
              (response.destroyed && !response.complete)) {
            abort();
            throw decline();
          }
          detach();
          return enqueue(job);
        },
        abort
      };
    } catch (error) {
      await abort();
      throw error;
    }
  }

  function pauseJob(job) {
    if (!job || job.finishing || !['downloading', 'queued', 'retrying'].includes(job.item.status)) return false;
    const { item } = job;
    clearTimeout(job.timer);
    active.delete(job);
    queue.delete(job);
    if (job.running && item.partial?.saved) {
      // Checkpointed streams can release their sockets, disk handle and speed
      // budget. Keep a non-resumable response open for the same-GET resume.
      job.suspended = true;
      job.controller.abort();
      wake(job);
    } else if (job.running && !job.gate) job.gate = Promise.withResolvers();
    item.status = 'paused';
    item.pauseOrder = ++pauseOrder;
    item.retryAt = undefined;
    item.speed = 0;
    return true;
  }

  function pause(id) {
    if (!pauseJob(pending.get(items.get(id)))) return;
    pump();
    notify();
  }

  function pauseAll() {
    // Don't pump between pauses, or a waiting link could open as a slot
    // becomes free. Record the active jobs first, then the user's queue order.
    let changed = false;
    for (const job of active) if (pauseJob(job)) changed = true;
    for (const job of queue) if (pauseJob(job)) changed = true;
    for (const job of pending.values()) if (job.item.status === 'retrying' && pauseJob(job)) changed = true;
    if (changed) notify();
  }

  function resumeAll() {
    const paused = [...pending.values()].filter(job => job.item.status === 'paused');
    if (!paused.length) return;
    paused.sort((a, b) => (a.item.pauseOrder || 0) - (b.item.pauseOrder || 0));
    for (const job of paused) queueJob(job);
    pump();
    notify();
  }

  function stop(job, preserve) {
    const { item } = job;
    if (job.finishing) return;
    clearTimeout(job.timer);
    active.delete(job);
    queue.delete(job);
    scheduled.delete(job);
    pending.delete(item);
    if (!preserve) {
      item.status = 'canceled';
      item.received = 0;
      item.resumable = false;
      item.connections = 0;
      delete item.startAt;
      delete item.pauseOrder;
    } else if (!['paused','scheduled'].includes(item.status)) item.status = 'queued';
    item.speed = 0;
    item.retryAt = undefined;
    job.controller.abort();
    wake(job);
    if (!job.running) track((async () => {
      await releaseFiles(job).catch(() => {});
      if (!preserve || !item.partial?.saved) await discard(item);
    })());
  }

  function retry(id) {
    const previous = items.get(id);
    if (!previous || !['error','canceled'].includes(previous.status)) return;
    const item = createItem(previous.url, id, previous.browser && browserOffer({ ...previous.hint, url: previous.url }));
    if (previous.status === 'error' && previous.partial?.saved) {
      if (item.directory === previous.directory) {
        Object.assign(item, { partial: previous.partial, received: previous.received, total: previous.total,
          resumable: true, organize: previous.organize === true });
      } else {
        track(discard(previous));
      }
    }
    items.delete(id);
    return enqueue(makeJob(item));
  }

  return {
    list, pause, prepareBrowser, startPending, retry,
    addBatch, inspect, checkSchedule, startNow, reschedule, pauseAll, resumeAll, prioritize,
    add: link => enqueue(makeJob(createItem(link))),
    setLimits(value) {
      limits = normalizeLimits(value, true);
      limiter.setSpeed(limits.speed);
      pump();
      notify(true);
    },
    resume(id) {
      const item = items.get(id);
      const job = pending.get(item);
      if (job && item.status === 'paused') enqueue(job);
    },
    cancel(id) {
      const job = pending.get(items.get(id));
      if (!job || job.finishing) return;
      const wasScheduled = scheduled.has(job);
      stop(job, false);
      if (wasScheduled) checkSchedule();
      pump();
      notify(true);
    },
    remove(id) {
      const item = items.get(id);
      if (!['error','canceled','completed'].includes(item?.status)) return;
      if (item.status === 'error') track(discard(item));
      items.delete(id);
      notify();
    },
    clearCompleted() {
      for (const item of items.values()) if (item.status === 'completed') items.delete(item.id);
      notify();
    },
    async shutdown({ preserve = false, rememberBrowser = false } = {}) {
      // Keep the FIFO order even when paused jobs have rejoined behind newer ones.
      if (!closing) {
        for (const item of items.values()) item.queuePosition = undefined;
        let position = 1;
        for (const { item } of queue) item.queuePosition = position++;
      }
      closing = true;
      clearTimeout(scheduleTimer);
      for (const abort of [...reservations]) abort();
      for (const job of pending.values()) stop(job, preserve && (!job.item.browser || rememberBrowser));
      await Promise.all([...settling]);
      for (const item of items.values()) {
        if (item.browser && !rememberBrowser && item.partial) await discard(item);
      }
      if (items.size) notify(true);
    }
  };
}

module.exports = { createManager };
