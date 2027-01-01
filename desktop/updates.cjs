'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const verify = promisify(crypto.verify);
const repository = 'ayushagarwal-code/campfire';
const latest = 'https://api.github.com/repos/' + repository + '/releases/latest';
const installer = 'Campfire-Setup-x64.exe';
const signature = installer + '.sig';
const assetHosts = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com'
]);
const limits = { metadata: 1024 * 1024, signature: 256, installer: 256 * 1024 * 1024 };
const invalid = 'Campfire could not verify this update. Nothing was installed.';
const unavailable = 'This release is missing a signed Windows installer. Check again later.';
const generatedFolder = /^campfire-[a-zA-Z0-9]{6}$/;

class UpdateError extends Error {}

function versionParts(version) {
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d{0,14})(?:\.(?:0|[1-9]\d{0,14})){2}$/.test(version)) {
    throw new UpdateError('Campfire could not determine a stable version.');
  }
  return version.split('.').map(Number);
}

function newer(version, currentVersion) {
  const next = versionParts(version);
  const current = versionParts(currentVersion);
  const difference = next.findIndex((part, i) => part !== current[i]);
  return difference !== -1 && next[difference] > current[difference];
}

function parseRelease(bytes, currentVersion) {
  let metadata;
  try { metadata = JSON.parse(bytes.toString('utf8')); }
  catch { throw new UpdateError('GitHub returned unreadable release details.'); }
  if (metadata?.draft !== false || metadata.prerelease !== false ||
      typeof metadata.tag_name !== 'string' || !metadata.tag_name.startsWith('v')) {
    throw new UpdateError('No stable Campfire release is available on GitHub yet.');
  }
  const version = metadata.tag_name.slice(1);
  if (!newer(version, currentVersion)) return null;

  // Construct both asset URLs locally. Never follow a URL from release metadata.
  const base = 'https://github.com/' + repository + '/releases/download/v' + version + '/';
  if (!Array.isArray(metadata.assets)) throw new UpdateError(unavailable);
  function asset(name, limit) {
    const matches = metadata.assets.filter(file => file?.name === name);
    if (matches.length !== 1) throw new UpdateError(unavailable);
    const [file] = matches;
    if (file.state !== 'uploaded' || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > limit) {
      throw new UpdateError(unavailable);
    }
    return { url: base + name, size: file.size };
  }
  return { version, binary: asset(installer, limits.installer), sig: asset(signature, limits.signature) };
}

function validateRedirect(location, base, count) {
  if (!location || location.length > 8192 || count >= 4 || base === latest) throw new UpdateError(invalid);
  const url = new URL(location, base);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      !assetHosts.has(url.hostname)) throw new UpdateError(invalid);
  return url.href;
}

async function readResponse(fetchImpl, resource, prefix = Buffer.alloc(0), progress) {
  const { size, url } = resource;
  const limit = size || limits.metadata;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const idle = setTimeout(abort, 30_000);
  const deadline = setTimeout(abort, progress ? 600_000 : 30_000);
  try {
    let target = url;
    for (let redirects = 0; ; redirects++) {
      const response = await fetchImpl(target, {
        signal: controller.signal, redirect: 'manual', credentials: 'omit', cache: 'no-store',
        headers: {
          'User-Agent': 'Campfire-Updater', 'Accept-Encoding': 'identity',
          Accept: url === latest ? 'application/vnd.github+json' : 'application/octet-stream'
        }
      });
      if (response.redirected || (response.url && response.url !== target)) throw new UpdateError(invalid);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        target = validateRedirect(response.headers.get('location'), target, redirects);
        continue;
      }
      if (response.status === 404) {
        throw new UpdateError(url === latest
          ? 'The Campfire repository or its first stable release is not available on GitHub yet.'
          : unavailable);
      }
      if ([403, 429].includes(response.status)) throw new UpdateError('GitHub limited requests. Try again later.');
      if (response.status !== 200 || !response.body) throw new UpdateError('GitHub is unavailable. Try again later.');
      const length = response.headers.get('content-length');
      if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit ||
          (size && Number(length) !== size))) throw new UpdateError(invalid);

      // Ed25519 signs the whole message. Bound both declared and streamed lengths,
      // and reserve prefix space to avoid concatenating a second large copy.
      const bytes = Buffer.allocUnsafe(prefix.length + limit);
      prefix.copy(bytes);
      let received = 0;
      for await (const chunk of response.body) {
        idle.refresh();
        if (chunk.byteLength > limit - received) throw new UpdateError(invalid);
        bytes.set(chunk, prefix.length + received);
        received += chunk.byteLength;
        progress?.(Math.floor(99 * received / limit));
      }
      if (!received || (size && received !== size)) throw new UpdateError(invalid);
      return bytes.subarray(0, prefix.length + received);
    }
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    if (controller.signal.aborted) throw new UpdateError('GitHub timed out. Try again later.');
    throw new UpdateError('Could not reach GitHub. Check your connection and try again.');
  } finally {
    clearTimeout(idle);
    clearTimeout(deadline);
    controller.abort();
  }
}

async function readProof(fetchImpl, release, publicKey) {
  const text = (await readResponse(fetchImpl, release.sig)).toString('utf8').replace(/\r?\n$/, '');
  const sig = Buffer.from(text, 'base64');
  if (sig.length !== 64 || sig.toString('base64') !== text) throw new UpdateError(invalid);
  let key;
  try { key = crypto.createPublicKey(publicKey ?? await fs.readFile(path.join(__dirname, 'update-key.pem'))); }
  catch { throw new UpdateError(invalid); }
  if (key.asymmetricKeyType !== 'ed25519') throw new UpdateError(invalid);
  const prefix = Buffer.from('Campfire v' + release.version + '\n', 'utf8');
  return { key, sig, prefix, size: release.binary.size };
}

async function authenticate(bytes, proof) {
  if (!(await verify(null, bytes, proof.key, proof.sig))) throw new UpdateError(invalid);
}

async function cacheEntry(file) {
  const folder = path.dirname(file);
  if (path.basename(file) !== installer || !generatedFolder.test(path.basename(folder)) ||
      !(await fs.lstat(path.dirname(folder))).isDirectory() || !(await fs.lstat(folder)).isDirectory()) {
    throw new UpdateError(invalid);
  }
  const entry = await fs.lstat(file);
  if (!entry.isFile()) throw new UpdateError(invalid);
  return entry;
}

async function discard(file, olderThan = Infinity) {
  try {
    const entry = await cacheEntry(file);
    if (!(entry.mtimeMs < olderThan)) return;
    await fs.unlink(file);
    await fs.rmdir(path.dirname(file));
  } catch { /* Never recursively delete a directory or unrelated content. */ }
}

async function cleanupStale(directory) {
  try {
    if (!path.isAbsolute(directory) || !(await fs.lstat(directory)).isDirectory()) return;
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && generatedFolder.test(entry.name)) {
        await discard(path.join(directory, entry.name, installer), cutoff);
      }
    }
  } catch { /* A missing or locked update cache must not delay startup. */ }
}

async function stage(directory, bytes) {
  if (!path.isAbsolute(directory)) throw new UpdateError('Cannot find the update folder.');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await fs.lstat(directory)).isDirectory()) throw new UpdateError('Cannot use the update folder.');
  const folder = await fs.mkdtemp(path.join(directory, 'campfire-'));
  const file = path.join(folder, installer);
  try {
    await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    if (process.platform === 'win32') {
      await fs.writeFile(file + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n');
    }
    return file;
  } catch (error) {
    if (error.code !== 'EEXIST') await discard(file);
    throw error;
  }
}

async function verifyOnDisk(file, proof) {
  const before = await cacheEntry(file);
  if (before.size !== proof.size) throw new UpdateError(invalid);
  const bytes = Buffer.allocUnsafe(proof.size + proof.prefix.length);
  proof.prefix.copy(bytes);
  const handle = await fs.open(file, 'r');
  try {
    for (let offset = proof.prefix.length; offset < bytes.length;) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw new UpdateError(invalid);
      offset += bytesRead;
    }
    await authenticate(bytes, proof);
    const after = await cacheEntry(file);
    if (after.size !== proof.size || before.dev !== after.dev ||
        before.ino !== after.ino || before.mtimeMs !== after.mtimeMs) throw new UpdateError(invalid);
  } finally { await handle.close(); }
}

function createUpdater({ currentVersion, directory, onChange = () => {}, fetchImpl = globalThis.fetch, publicKey }) {
  let snapshot = { status: 'idle', version: '', progress: 0, message: '' };
  let busy = false;
  let release;
  let staged;
  const state = () => ({ ...snapshot });
  function update(status, message, version = '', progress = 0) {
    snapshot = { status, version, progress, message };
    try { onChange(state()); }
    catch { console.warn('Could not update Campfire installer status.'); }
  }

  async function check() {
    if (busy || staged) return state();
    busy = true;
    release = null;
    try {
      update('checking', 'Checking GitHub for updates…');
      release = parseRelease(await readResponse(fetchImpl, { url: latest }), currentVersion);
      if (release) update('available', 'A new version of Campfire is available.', release.version);
      else update('current', 'Campfire is up to date.', currentVersion);
    } catch (error) {
      update('error', error instanceof UpdateError ? error.message : 'Could not check for updates.');
    } finally { busy = false; }
    return state();
  }

  async function download() {
    if (busy || staged || !release) return state();
    busy = true;
    const { version } = release;
    try {
      update('downloading', 'Downloading update…', version);
      const proof = await readProof(fetchImpl, release, publicKey);
      const bytes = await readResponse(fetchImpl, release.binary, proof.prefix, progress => {
        if (progress !== snapshot.progress) update('downloading', 'Downloading update…', version, progress);
      });
      update('downloading', 'Verifying update…', version, 99);
      await authenticate(bytes, proof);
      const file = await stage(directory, bytes.subarray(proof.prefix.length));
      staged = { file, proof };
      update('ready', 'Verified and ready to install.', version, 100);
    } catch (error) {
      update('error', error instanceof UpdateError ? error.message : 'Could not save the update. Check your disk space.', version);
    } finally { busy = false; }
    return state();
  }

  async function verifiedInstaller() {
    if (busy || !staged) throw new UpdateError('No verified update is ready to install.');
    busy = true;
    try {
      await verifyOnDisk(staged.file, staged.proof);
      return staged.file;
    } catch {
      await discard(staged.file);
      staged = null;
      update('error', invalid, release.version);
      throw new UpdateError(invalid);
    } finally { busy = false; }
  }

  return { state, check, download, verifiedInstaller };
}

module.exports = { createUpdater, cleanupStale };
