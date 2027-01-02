'use strict';

const { app, BrowserWindow, Tray, Menu, dialog, ipcMain, screen, shell, clipboard, powerMonitor, safeStorage, Notification } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { listenBrowser } = require('./browser.cjs');
const { normalizeLimits } = require('./limits.cjs');
const { createManager } = require('./downloads.cjs');
const { changeCamp } = require('../ui/camp.mjs');
const { createTray } = require('./tray.cjs');
const { destinationFor } = require('./folders.cjs');
const { createUpdater, cleanupStale } = require('./updates.cjs');
const { loginPreference, appId, argument } = require('./startup.cjs');
const { openProfile } = require('./services/profile.cjs');
const { completionAlerts, openBrowser } = require('./services/integration.cjs');
const { updateHistory, publicItem } = require('./history.cjs');

const pageURL = pathToFileURL(path.join(__dirname, '../ui/index.html')).href;
const fromBrowser = '--browser-download';
const minWidth = 680, minHeight = 560;
const miniWidth = 416, miniHeight = 216;

function createWindow() {
  const win = new BrowserWindow({
    title: 'Campfire', width: 1040, height: 800, minWidth, minHeight,
    frame: false, fullscreenable: false, show: false, backgroundColor: '#191722',
    icon: path.join(__dirname, '../ui/assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, navigateOnDragDrop: false
    }
  });
  win.setMenu(null);
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-frame-navigate', event => event.preventDefault());
  contents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.on('will-download', event => event.preventDefault());
  win.once('ready-to-show', () => win.show());
  return win;
}

function defaultFolder() {
  const downloads = app.getPath('downloads');
  // Linux can return the home directory when XDG_DOWNLOAD_DIR is unset.
  return process.platform === 'linux' && downloads === app.getPath('home')
    ? path.join(downloads, 'Downloads') : downloads;
}

async function ensureFolder(folder) {
  if (app.isPackaged) {
    const relative = path.relative(path.dirname(process.execPath), folder);
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
      throw new Error('Choose a folder outside the Campfire installation so updates keep your files.');
    }
  }
  try {
    if (folder === defaultFolder()) await fs.mkdir(folder, { recursive: true });
    if ((await fs.stat(folder)).isDirectory()) return;
  } catch { /* Show the same recovery action for a missing or inaccessible directory. */ }
  throw new Error('Download folder unavailable. Choose another folder.');
}

async function start() {
  const file = path.join(app.getPath('userData'), 'campfire.json');
  const protection = process.platform === 'win32' && safeStorage.isEncryptionAvailable() ? safeStorage : null;
  let storageWarning = '', reportWarning;
  const profile = await openProfile(app.getPath('userData'), defaultFolder(), protection, message => {
    storageWarning = message;
    reportWarning?.();
  });
  const { history } = profile;
  const login = loginPreference(app);
  let startup = login.read();
  const win = createWindow();
  let restore = null;
  let closing = false;
  let installing = false;
  let lastWrite = Promise.resolve(), pendingWrite = false;
  const windowsBuild = app.isPackaged && process.platform === 'win32';
  const directory = path.join(app.getPath('userData'), 'updates');
  const extension = path.join(process.resourcesPath, 'extension');
  let browser = null;
  let tray = null;
  let quitting = false;
  const updater = createUpdater({ currentVersion: app.getVersion(), directory, onChange: notify });
  const hasActive = () => history.items.some(item => ['downloading', 'paused', 'queued', 'retrying'].includes(item.status));

  const alerts = completionAlerts(Notification, show);
  let progressTimer;
  reportWarning = notify;
  win.once('closed', () => {
    clearTimeout(progressTimer);
    alerts.clear();
    profile.close();
  });

  function save(state) {
    try {
      profile.commit(state);
    } catch {
      storageWarning = 'Changes could not be saved. Check your disk space and reopen Campfire.';
      notify();
      throw new Error(storageWarning);
    }
  }

  // Changes to preferences and shop purchases take effect only after COMMIT.
  function configure(changes) {
    save({ ...history, ...changes });
    Object.assign(history, changes);
    notify();
  }

  function persist() {
    // Batch synchronous queue transitions into a single atomic checkpoint.
    if (pendingWrite) return lastWrite;
    pendingWrite = true;
    lastWrite = Promise.resolve().then(() => {
      pendingWrite = false;
      save(history);
    });
    lastWrite.catch(error => console.warn('Could not save Campfire history.', error.code));
    return lastWrite;
  }

  function snapshot() {
    return {
      theme: history.theme, notifications: history.notifications, storageWarning,
      onboarding: windowsBuild && !history.setupComplete && !restore,
      items: history.items.map(publicItem), limits: history.limits, browserResume: history.browserResume,
      camp: history.camp, trayAvailable: !!tray, closeToTray: !!tray && history.closeToTray,
      folder: history.folder, organize: history.organize, marshmallows: history.marshmallows,
      mini: Boolean(restore), maximized: !restore && win.isMaximized(), startup,
      version: app.getVersion(), update: updater.state(), windowsBuild, automatic: history.automatic,
      extensionFolder: windowsBuild ? extension : null
    };
  }

  function notify() {
    clearTimeout(progressTimer);
    progressTimer = null;
    if (win.isDestroyed()) return;
    tray?.update({ items: history.items, mini: !!restore, visible: win.isVisible() });
    win.webContents.send('campfire:change', snapshot());
  }

  const manager = createManager({
    getDirectory: () => history.folder, getOrganize: () => history.organize, destinationFor,
    canStartScheduled: () => !installing,
    initialItems: history.items, limits: history.limits, checkDirectory: ensureFolder,
    onChange(items, dirty) {
      const before = history.marshmallows;
      const changed = updateHistory(history, items);
      if (changed || dirty) persist();
      if (history.notifications && !closing) alerts.add(history.marshmallows - before);
      if (changed) notify();
      else if (!progressTimer) progressTimer = setTimeout(notify, 100);
    }
  });
  history.items = manager.list();

  async function install() {
    if (!windowsBuild) throw new Error('Updates require a packaged Windows app.');
    if (hasActive()) throw new Error('Finish or cancel your active downloads before installing.');
    closing = installing = true;
    try {
      await persist();
      await profile.flush();
      await fs.copyFile(file, file + '.before-update');
      win.webContents.session.flushStorageData();
      const installer = await updater.verifiedInstaller();
      // The NSIS updater retains the current installation and profile, then restarts Campfire.
      const child = spawn(installer, ['/S', '--updated', '--force-run'], {
        detached: true, stdio: 'ignore', shell: false
      });
      await once(child, 'spawn');
      child.unref();
      win.destroy();
    } catch (error) {
      closing = installing = false;
      manager.checkSchedule();
      if (updater.state().status === 'error') throw error;
      throw new Error('Could not safely start the installer. Your current installation is still open.');
    }
  }

  function toggleMini() {
    if (!restore) {
      const { x, y, width, height } = screen.getDisplayMatching(win.getBounds()).workArea;
      restore = { bounds: win.getNormalBounds(), maximized: win.isMaximized() };
      if (restore.maximized) win.unmaximize();
      win.setMinimumSize(miniWidth, miniHeight);
      win.setBounds({
        x: x + width - miniWidth - 16, y: y + height - miniHeight - 16,
        width: miniWidth, height: miniHeight
      });
      win.setResizable(false);
      win.setMaximizable(false);
      win.setAlwaysOnTop(true);
    } else {
      const { bounds, maximized } = restore;
      restore = null;
      win.setAlwaysOnTop(false);
      win.setResizable(true);
      win.setMaximizable(true);
      win.setMinimumSize(minWidth, minHeight);
      win.setBounds(bounds);
      if (maximized) win.maximize();
    }
    notify();
  }

  function reveal() {
    if (!win.isVisible()) win.show();
    if (win.isMinimized()) win.restore();
    win.focus();
  }

  function show() {
    if (closing || win.isDestroyed()) return;
    if (restore) toggleMini();
    reveal();
  }

  if (windowsBuild) {
    tray = createTray({
      Tray, Menu, icon: path.join(__dirname, '../ui/assets/icon.ico'), show,
      hide() { if (!closing) win.hide(); },
      toggleMini() { if (!closing) { toggleMini(); reveal(); } },
      pauseAll() { if (!closing) manager.pauseAll(); },
      resumeAll() { if (!closing) manager.resumeAll(); },
      quit() {
        if (closing) return;
        quitting = true;
        if (hasActive()) reveal();
        win.close();
      }
    });
    if (tray) {
      const beforeQuit = () => { quitting = true; };
      app.on('before-quit', beforeQuit);
      win.once('closed', () => {
        app.removeListener('before-quit', beforeQuit);
        tray.destroy();
        tray = null;
      });
      win.on('show', notify);
      win.on('hide', notify);
      tray.update({ items: history.items, mini: false, visible: win.isVisible() });
    }
  }

  win.on('maximize', notify);
  win.on('unmaximize', notify);
  win.on('focus', () => {
    const enabled = login.read();
    if (enabled !== startup) { startup = enabled; notify(); }
  });
  win.on('close', async event => {
    event.preventDefault();
    if (closing) return;
    if (tray && history.closeToTray && !quitting) {
      win.hide();
      return;
    }
    closing = true;
    const active = hasActive();
    if (active) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning', title: 'Quit Campfire?', message: 'Save unfinished downloads and quit?',
        detail: 'Campfire will resume supported files when it reopens. Other files restart from the beginning. Paused downloads stay paused.' +
          (!history.browserResume && history.items.some(i => i.browser && ['downloading','retrying','paused','queued'].includes(i.status))
            ? ' Browser links are not saved. Restart them from the website.' : ''),
        buttons: ['Stay in Campfire', 'Save and quit'], defaultId: 0, cancelId: 0, noLink: true
      });
      if (response !== 1) {
        closing = quitting = false;
        return;
      }
    }
    try {
      await manager.shutdown({ preserve: true, rememberBrowser: history.browserResume });
      await persist();
      await profile.flush();
    } catch {
      dialog.showErrorBox('Campfire', 'Could not finish saving your download history.');
    }
    win.destroy();
  });

  ipcMain.handle('campfire:invoke', async (event, action, value) => {
    const frame = event.senderFrame;
    if (event.sender !== win.webContents || !frame || frame !== win.webContents.mainFrame || frame.url !== pageURL) {
      throw new Error('Untrusted sender.');
    }
    if (closing) throw new Error('Campfire is closing.');
    const previousWrite = lastWrite;
    switch (action) {
      case 'get': break;
      case 'finishOnboarding':
        configure({setupComplete:true});
        break;
      case 'theme':
        if (!['dark','light','system'].includes(value)) throw new Error('Invalid appearance.');
        configure({theme:value});
        break;
      case 'notifications':
        if (typeof value !== 'boolean') throw new Error('Invalid notification preference.');
        configure({notifications:value});
        if (!value) alerts.clear();
        break;
      case 'openBrowser':
        if (!windowsBuild) throw new Error('Install Campfire on Windows to connect your browser.');
        await openBrowser(value);
        break;
      case 'copyExtension':
        if (!windowsBuild) throw new Error('Install Campfire on Windows to connect your browser.');
        await fs.access(path.join(extension, 'manifest.json'));
        clipboard.writeText(extension);
        break;
      case 'openExtension':
        if (!windowsBuild || await shell.openPath(extension)) throw new Error('Cannot find the extension. Reinstall Campfire.');
        break;
      case 'checkUpdate': await updater.check(); break;
      case 'downloadUpdate':
        if (!windowsBuild) throw new Error('Use the Windows build to download updates.');
        await updater.download();
        break;
      case 'installUpdate': return install();
      case 'limits': {
        const settings = normalizeLimits(value, true);
        const remember = value.browserResume ?? history.browserResume;
        if (typeof remember !== 'boolean' || (remember && (!windowsBuild || !protection))) {
          throw new Error('Windows protection for browser links is unavailable.');
        }
        configure({limits:settings, browserResume:remember});
        manager.setLimits(settings);
        break;
      }
      case 'automatic':
        if (typeof value !== 'boolean' || !windowsBuild) throw new Error('Invalid update preference.');
        configure({automatic:value});
        break;
      case 'startup':
        login.write(value);
        startup = login.read();
        notify();
        break;
      case 'hideToTray':
        if (tray) win.hide();
        break;
      case 'closeToTray':
        if (!tray || typeof value !== 'boolean') throw new Error('The system tray is unavailable.');
        configure({closeToTray:value});
        break;
      case 'companion': case 'weather': case 'unlock': {
        const next = {camp: structuredClone(history.camp), marshmallows: history.marshmallows};
        changeCamp(next, action, value);
        configure(next);
        break;
      }
      case 'organize':
        if (typeof value !== 'boolean') throw new Error('Invalid folder preference.');
        configure({organize:value});
        break;
      case 'inspect': return manager.inspect(value);
      case 'addBatch': {
        await ensureFolder(history.folder);
        if (closing) throw new Error('Campfire is closing.');
        const batch = manager.addBatch(value);
        if (!batch.added) throw new Error('All of these links are already in progress or scheduled.');
        await lastWrite.catch(() => { throw new Error('The batch was added but could not be saved. Check your disk space.'); });
        return { ...snapshot(), batch };
      }
      case 'pauseAll': case 'resumeAll':
        manager[action]();
        break;
      case 'add': case 'retry':
        await ensureFolder(history.folder);
        if (closing) throw new Error('Campfire is closing.');
        manager[action](value);
        break;
      case 'startNow': case 'reschedule': case 'prioritize':
      case 'pause': case 'resume': case 'cancel': case 'remove':
        manager[action](value);
        break;
      case 'clearCompleted': manager.clearCompleted(); break;
      case 'show': {
        const item = history.items.find(item => item.id === value && item.status === 'completed');
        if (!item?.path || !path.isAbsolute(item.path) || !(await fs.stat(item.path).catch(() => null))?.isFile()) {
          throw new Error('This file has moved or is no longer available.');
        }
        shell.showItemInFolder(item.path);
        break;
      }
      case 'chooseFolder': {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          title: 'Choose download folder', defaultPath: history.folder,
          properties: ['openDirectory', 'createDirectory']
        });
        if (!canceled && filePaths.length) {
          await ensureFolder(filePaths[0]);
          if (!closing) configure({folder:filePaths[0]});
        }
        break;
      }
      case 'openFolder': {
        const folder = history.folder;
        await ensureFolder(folder);
        if (await shell.openPath(folder)) throw new Error('Could not open the download folder.');
        break;
      }
      case 'minimize': win.minimize(); break;
      case 'maximize':
        if (!restore) win.isMaximized() ? win.unmaximize() : win.maximize();
        break;
      case 'mini': toggleMini(); break;
      case 'close': win.close(); break;
      default: throw new Error('Unknown Campfire action.');
    }
    if (lastWrite !== previousWrite) {
      try { await lastWrite; }
      catch { throw new Error('Could not save download history. Check your disk space.'); }
    }
    return snapshot();
  });

  app.on('second-instance', (_event, argv) => {
    if (argv.includes(argument) || argv.includes(fromBrowser)) return;
    show();
  });
  if (process.argv.includes(argument) || process.argv.includes(fromBrowser)) toggleMini();
  if (windowsBuild) {
    try {
      browser = await listenBrowser(app.getPath('userData'), {
        manager, version: app.getVersion(),
        canAccept: () => !closing && !win.isDestroyed(),
        prepareFolder: () => ensureFolder(history.folder),
        onAccepted() {
          if (win.isMinimized()) win.restore();
          win.webContents.send('campfire:captured');
        }
      });
      win.once('closed', () => browser.close());
    } catch {
      // The extension will leave the download with the browser.
      console.warn('Browser integration unavailable.');
    }
  }
  await win.loadURL(pageURL);
  manager.startPending();
  powerMonitor.on('resume', manager.checkSchedule);
  win.once('closed', () => powerMonitor.removeListener('resume', manager.checkSchedule));
  if (windowsBuild) {
    cleanupStale(directory).catch(() => console.warn('Could not clean the update cache.'));
    const check = () => {
      if (history.automatic && !closing && !['available','ready'].includes(updater.state().status)) updater.check();
    };
    setTimeout(check, 15000).unref();
    setInterval(check, 86400000).unref();
  }
}

app.setAppUserModelId(appId);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('Campfire could not start', error.message);
    app.quit();
  });
}
