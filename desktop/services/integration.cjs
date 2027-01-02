'use strict';

const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const fs = require('node:fs/promises');

async function openBrowser(name) {
  const chrome = name === 'chrome';
  if (!chrome && name !== 'edge') throw new Error('Choose Chrome or Edge.');
  const executable = chrome ? 'Google/Chrome/Application/chrome.exe' : 'Microsoft/Edge/Application/msedge.exe';
  for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
    if (!root || !path.isAbsolute(root)) continue;
    const file = path.join(root, executable);
    if (!(await fs.stat(file).catch(() => null))?.isFile()) continue;
    const child = spawn(file, [chrome ? 'chrome://extensions/' : 'edge://extensions/'], {
      detached:true, shell:false, stdio:'ignore'
    });
    await once(child, 'spawn');
    child.unref();
    return;
  }
  throw new Error('Open the Extensions page in your browser to finish setup.');
}

// Consolidate batch completions. No filenames, paths or URLs on the lock screen.
function completionAlerts(Notification, show, delay = 650) {
  let count = 0, timer, last;
  function add(number) {
    if (!number || !Notification.isSupported()) return;
    count += number;
    if (timer) return;
    timer = setTimeout(() => {
      const files = count;
      count = 0;
      timer = null;
      try {
        last = new Notification({
          title: files === 1 ? 'Download complete' : files + ' downloads complete',
          body: 'Open Campfire to see your files.'
        });
        last.once('click', show);
        last.show();
      } catch { console.warn('Desktop notifications are unavailable.'); }
    }, delay);
  }
  function clear() {
    clearTimeout(timer);
    timer = null;
    count = 0;
    last?.close();
    last = null;
  }
  return { add, clear };
}

module.exports = { completionAlerts, openBrowser };
