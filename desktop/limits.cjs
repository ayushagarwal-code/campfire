'use strict';

const defaults = { concurrent: 3, connections: 4, speed: 0, retries: 3 };

function validSpeed(value) {
  return value === 0 || (Number.isInteger(value) && value >= 16 && value <= 1_000_000);
}

function normalizeLimits(value, strict = false) {
  const options = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const result = { ...defaults };
  function read(key, valid, message) {
    const n = options[key];
    if (Object.hasOwn(options, key) && Number.isInteger(n) && valid(n)) result[key] = n;
    else if (strict) throw new Error(message);
  }
  read('concurrent', n => n >= 1 && n <= 8, 'Choose between 1 and 8 simultaneous downloads.');
  read('connections', n => [1, 2, 4, 8].includes(n), 'Choose 1, 2, 4 or 8 connections per file.');
  read('speed', validSpeed, 'Choose unlimited speed or enter 16 to 1,000,000 KB/s.');
  read('retries', n => n >= 0 && n <= 5, 'Choose between 0 and 5 automatic retries.');
  return result;
}

// Decimal KB/s equals bytes per millisecond. Every active connection shares a
// single budget. A small read can finish without queuing behind a much larger one.
function createLimiter(speed = 0) {
  if (!validSpeed(speed)) throw new RangeError('Invalid speed limit.');
  const pending = new Set();
  let last = performance.now();
  let spare = 0;
  let timer;

  function account() {
    const now = performance.now();
    let available = (now - last) * speed;
    last = now;
    if (!pending.size) return;
    while (pending.size && available > 0) {
      const share = available / pending.size;
      available = 0;
      for (const task of pending) {
        task.remaining -= share;
        if (task.remaining <= 0) {
          available -= task.remaining;
          task.finish();
        }
      }
    }
    // Preserve late timer ticks for the next chunk, but never build up a
    // large burst while the app is idle or the computer is asleep.
    spare = Math.min(available, speed * 20);
  }

  function schedule() {
    clearTimeout(timer);
    if (!pending.size) return;
    let smallest = Infinity;
    for (const task of pending) smallest = Math.min(smallest, task.remaining);
    const delay = Math.ceil(smallest * pending.size / speed);
    timer = setTimeout(() => {
      account();
      schedule();
    }, Math.min(delay, 2_147_483_647));
  }

  function setSpeed(next) {
    if (!validSpeed(next)) throw new RangeError('Invalid speed limit.');
    if (next === speed) return;
    account();
    speed = next;
    spare = 0;
    if (!next) {
      for (const task of pending) task.finish();
    }
    schedule();
  }

  async function wait(bytes, signal) {
    signal?.throwIfAborted();
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new RangeError('Invalid byte count.');
    if (!speed || !bytes) return;
    account();
    if (spare >= bytes) {
      spare -= bytes;
      return;
    }
    return new Promise((resolve, reject) => {
      const task = {
        remaining: bytes - spare,
        finish() {
          pending.delete(task);
          signal?.removeEventListener('abort', cancel);
          resolve();
        }
      };
      function cancel() {
        pending.delete(task);
        reject(signal.reason);
        account();
        schedule();
      }
      spare = 0;
      pending.add(task);
      signal?.addEventListener('abort', cancel, { once: true });
      schedule();
    });
  }

  return { wait, setSpeed };
}

const transient = new Set([
  'ECONNRESET', 'ECONNABORTED', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN',
  'EHOSTDOWN', 'EHOSTUNREACH', 'ENETDOWN', 'ENETRESET', 'ENETUNREACH',
  'ERR_STREAM_PREMATURE_CLOSE', 'ERR_SOCKET_CONNECTION_TIMEOUT', 'ERR_HTTP_REQUEST_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'
]);

function shouldRetry(error) {
  if (!error || error.name === 'AbortError' || error.code === 'ABORT_ERR') return false;
  const status = error.statusCode;
  if (status != null) {
    return status === 408 || status === 429 || (Number.isInteger(status) && status >= 500 && status <= 599);
  }
  return error.name === 'TimeoutError' || transient.has(error.code);
}

function retryDelay(error, attempt = 1) {
  const header = String(error?.retryAfter ?? '').trim();
  if (/^\d+$/.test(header)) return Math.min(60, Number(header)) * 1000;
  if (header.endsWith(' GMT')) {
    const deadline = Date.parse(header);
    if (Number.isFinite(deadline)) return Math.min(60_000, Math.max(0, deadline - Date.now()));
  }
  const step = Number.isInteger(attempt) ? Math.min(5, Math.max(attempt, 1)) : 1;
  return 1000 * 2 ** (step - 1);
}

module.exports = { createLimiter, normalizeLimits, shouldRetry, retryDelay };
