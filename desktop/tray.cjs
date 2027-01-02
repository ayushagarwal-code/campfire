'use strict';

// Keep file names, source links and local paths out of the Windows shell.
function activity(items) {
  const counts = { active: 0, queued: 0, retrying: 0, paused: 0, scheduled: 0 };
  for (const { status } of items) {
    if (status === 'downloading') counts.active++;
    else if (Object.hasOwn(counts, status)) counts[status]++;
  }
  const labels = Object.entries(counts).filter(([, count]) => count)
    .map(([label, count]) => count + ' ' + label);
  return {
    tooltip: ['Campfire', ...labels].join(' · '),
    canPause: !!(counts.active || counts.queued || counts.retrying),
    canResume: counts.paused > 0
  };
}

function createTray({ Tray, Menu, icon, show, hide, toggleMini, pauseAll, resumeAll, quit }) {
  let tray, previousTip, previousMenu;

  function destroy() {
    const old = tray;
    tray = null;
    try { old?.destroy(); }
    catch { /* The notification area may already have closed with Windows. */ }
  }

  function action(fn) {
    return async () => {
      if (!tray) return;
      try { await fn(); }
      catch { console.warn('Could not perform the Campfire tray action.'); }
    };
  }

  function render({ items = [], mini = false, visible = true }) {
    const { tooltip, canPause, canResume } = activity(items);
    if (previousTip !== tooltip) {
      tray.setToolTip(tooltip);
      previousTip = tooltip;
    }
    // Progress events are frequent. Only rebuild the native menu when its
    // controls change, so a menu the user is reading stays open.
    const key = [mini, visible, canPause, canResume].join('/');
    if (key === previousMenu) return;
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Campfire', click: action(show) },
      { label: 'Mini mode', type: 'checkbox', checked: mini, click: action(toggleMini) },
      { type: 'separator' },
      { label: 'Pause all', enabled: canPause, click: action(pauseAll) },
      { label: 'Resume all', enabled: canResume, click: action(resumeAll) },
      { type: 'separator' },
      ...(visible ? [{ label: 'Hide to tray', click: action(hide) }] : []),
      { label: 'Quit Campfire', click: action(quit) }
    ]));
    previousMenu = key;
  }

  try {
    tray = new Tray(icon);
    tray.on('click', action(show));
    render({});
  } catch {
    destroy();
    return null;
  }
  return {
    update(state) {
      if (!tray) return;
      try { render(state); }
      catch { console.warn('Could not refresh the Campfire tray icon.'); }
    },
    destroy
  };
}

module.exports = { createTray };
