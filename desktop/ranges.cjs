'use strict';

const { createHash } = require('node:crypto');
const { shouldRetry } = require('./limits.cjs');

const parallelThreshold = 4 * 1024 * 1024;
const sha = () => createHash('sha256');
const identity = headers => !headers['content-encoding'] || /^identity$/i.test(headers['content-encoding']);
const mime = headers => (headers['content-type'] || '').split(';')[0].trim().toLowerCase();

function validatorFor(headers) {
  if (!identity(headers) || headers['content-range'] || !/^bytes$/i.test(headers['accept-ranges'])) return;
  const tag = headers.etag;
  if (tag !== undefined) return /^"[\x21\x23-\x7e\x80-\xff]{0,1024}"$/.test(tag) ? tag : undefined;
  // HTTP dates only have one-second precision. Use the conservative 60-second
  // rule for a strong Last-Modified validator when no entity tag was sent.
  const modified = headers['last-modified'];
  const stamp = Date.parse(modified);
  if (Number.isFinite(stamp) && modified === new Date(stamp).toUTCString() &&
      Date.parse(headers.date) - stamp >= 60_000) return modified;
}

function matchesRange(response, source, part, key) {
  const h = response.headers;
  const contentRange = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(h['content-range']);
  const validator = key.validator.startsWith('"') ? h.etag : h['last-modified'];
  return response.statusCode === 206 && identity(h) && !h['www-authenticate'] &&
    validator === key.validator && contentRange &&
    Number(contentRange[1]) === part.next && Number(contentRange[2]) === part.end - 1 &&
    Number(contentRange[3]) === key.total && Number(h['content-length']) === part.end - part.next &&
    (!mime(h) || !mime(source.headers) || mime(h) === mime(source.headers)) &&
    mime(h) !== 'multipart/byteranges';
}

// Internally each segment spans [start, end). next is the first missing byte.
// A snapshot contains only value types. Never persist URLs or live hash objects.
function segment(start, end) {
  return { start, end, next: start, hash: sha() };
}

async function restore(file, saved, key, signal, heartbeat) {
  if (saved?.v !== 1 || saved.total !== key.total || saved.validator !== key.validator ||
      saved.resource !== key.resource || !Array.isArray(saved.parts) ||
      ![1, 2, 4, 8].includes(saved.parts.length)) return;

  const { size } = await file.stat();
  if (size > key.total) return;
  const parts = [];
  let cursor = 0;
  for (const s of saved.parts) {
    if (!s || s.start !== cursor || !Number.isSafeInteger(s.end) || s.end <= s.start || s.end > key.total ||
        !Number.isSafeInteger(s.next) || s.next < s.start || s.next > s.end ||
        (s.next > s.start && s.next > size) || typeof s.digest !== 'string' || s.digest.length !== 64) return;
    parts.push(segment(s.start, s.end));
    cursor = s.end;
  }
  if (cursor !== key.total) return;

  // Never trust offsets alone. After a crash an old file, a hole or a short
  // buffered write may have the right length but contain the wrong data.
  const buffer = Buffer.allocUnsafe(256 * 1024);
  for (const [i, part] of parts.entries()) {
    const s = saved.parts[i];
    while (part.next < s.next) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(buffer, 0, Math.min(s.next - part.next, buffer.length), part.next);
      heartbeat?.();
      if (!bytesRead) return;
      part.hash.update(buffer.subarray(0, bytesRead));
      part.next += bytesRead;
    }
    if (part.hash.copy().digest('hex') !== s.digest) return;
  }
  return parts;
}

function incomplete() {
  return Object.assign(new Error('The connection closed before the file was complete.'), { code: 'ECONNRESET' });
}

async function* chunks({ response, prefix, iterator }) {
  if (prefix?.length) yield prefix;
  if (iterator) {
    for (;;) {
      const result = await iterator.next();
      if (result.done) return;
      yield result.value;
    }
  } else {
    yield* response;
  }
}

// FileHandle.write can complete a short write. Always address writes by byte
// position so concurrently active workers cannot move one another's cursor.
async function copy(input, part, file, wait, signal, report, cutShort = false) {
  for await (const chunk of chunks(input)) {
    const remaining = part.end - part.next;
    if (chunk.length > remaining && !cutShort) throw incomplete();
    const amount = Math.min(remaining, chunk.length);
    signal.throwIfAborted();
    await wait(amount, signal);
    let offset = 0;
    while (offset < amount) {
      signal.throwIfAborted();
      const { bytesWritten } = await file.write(chunk, offset, amount - offset, part.next + offset);
      if (!bytesWritten) throw Object.assign(new Error('Incomplete write.'), { code: 'EIO' });
      offset += bytesWritten;
    }
    part.hash?.update(chunk.subarray(0, amount));
    part.next += amount;
    report();
    if (cutShort && part.next === part.end) {
      input.response.destroy();
      return;
    }
  }
  if (!input.response.complete || (Number.isFinite(part.end) && part.next !== part.end)) throw incomplete();
}

class UnsupportedRange extends Error {}

// Validate the entire batch before consuming the original GET. If a server
// ignores Range or changes validators, that GET remains a coherent fallback.
async function batch(parts, source, key, options, last, report) {
  const { request, file, wait, signal } = options;
  const local = new AbortController();
  const combined = AbortSignal.any([signal, local.signal]);
  const streams = new Map();
  let active = parts.length;
  const runs = [];
  let reading = false;
  try {
    report(active);
    for (const part of parts) {
      if (last && part.next === 0) {
        streams.set(part, source);
        continue;
      }
      runs.push((async () => {
        const response = await request(part.next, part.end - 1, key.validator, combined);
        streams.set(part, { response });
        // Temporary overload is not evidence that byte ranges are unsupported.
        // Preserve the checkpoint and use the same backoff as the initial GET.
        if (shouldRetry(response)) {
          throw Object.assign(new Error('Range request failed.'), {
            statusCode: response.statusCode, retryAfter: response.headers['retry-after']
          });
        }
        if (!matchesRange(response, source.response, part, key)) throw new UnsupportedRange();
      })());
    }
    await Promise.all(runs);
    combined.throwIfAborted();
    reading = true;
    if (last && ![...streams.values()].includes(source)) source.response.destroy();
    for (const [part, input] of streams) {
      const cutShort = input === source && part.end !== key.total;
      runs.push(copy(input, part, file, wait, combined, () => report(active), cutShort)
        .then(() => report(--active)));
    }
    await Promise.all(runs);
  } finally {
    local.abort();
    if (reading && last) source.response.destroy();
    await Promise.allSettled(runs);
    for (const input of streams.values()) {
      if (input !== source) input.response.destroy();
    }
  }
}

async function downloadRanges(options) {
  const { source, file, saved, signal, wait, progress, checkpoint, connections } = options;
  const { response } = source;
  const count = [1, 2, 4, 8].includes(connections) ? connections : 1;
  const size = Number(response.headers['content-length']);
  const total = Number.isSafeInteger(size) && size > 0 ? size : 0;
  const validator = validatorFor(response.headers);

  async function single() {
    signal.throwIfAborted();
    checkpoint(null);
    await file.truncate(0);
    const part = { next: 0, end: total || Infinity };
    const report = () => progress(part.next, total, 1, false);
    report();
    await copy(source, part, file, wait, signal, report);
    progress(part.next, total || part.next, 0, false);
  }

  try {
    signal.throwIfAborted();
    if (!validator || !total) return await single();
    const key = { v: 1, total, validator, resource: sha().update(String(source.url)).digest('hex') };
    let parts = await restore(file, saved, key, signal, options.heartbeat);
    if (!parts) {
      checkpoint(null);
      await file.truncate(0);
      const n = total >= parallelThreshold ? count : 1;
      parts = Array.from({ length: n }, (_, i) =>
        segment(Math.floor(total * i / n), Math.floor(total * (i + 1) / n)));
    }
    const report = active => {
      const received = parts.reduce((bytes, p) => bytes + p.next - p.start, 0);
      progress(received, total, active, true);
      checkpoint({ ...key, parts: parts.map(({ start, end, next, hash }) =>
        ({ start, end, next, digest: hash.copy().digest('hex') })) });
    };
    const pending = parts.filter(p => p.next < p.end);
    if (!pending.length) report(0);
    while (pending.length) {
      const group = pending.splice(0, count);
      await batch(group, source, key, options, pending.length === 0, report);
    }
  } catch (error) {
    if (!(error instanceof UnsupportedRange)) throw error;
    await single();
  } finally {
    response.destroy();
  }
}

module.exports = { downloadRanges };
