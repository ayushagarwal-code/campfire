'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createTray } = require('../desktop/tray.cjs');

function fixture(overrides = {}) {
  const clicks = [];
  let icon;
  class Tray extends EventEmitter {
    constructor(image) {
      super();
      icon = this;
      this.image = image;
      this.tips = [];
      this.menus = [];
      this.destroyed = 0;
    }
    destroy() { this.destroyed++; }
    setToolTip(text) { this.tips.push(text); }
    setContextMenu(menu) { this.menus.push(menu); }
  }
  const Menu = { buildFromTemplate: template => template };
  const actions = ['show', 'hide', 'toggleMini', 'pauseAll', 'resumeAll', 'quit'];
  const tray = createTray({
    Tray, Menu, icon: 'app.ico',
    ...Object.fromEntries(actions.map(name => [name, () => clicks.push(name)])),
    ...overrides
  });
  const button = label => icon.menus.at(-1).find(item => item.label === label);
  return { tray, icon, clicks, button };
}

test('tray shows counts only, skips native calls on progress and keeps scheduled jobs separate', () => {
  const { tray, icon, button } = fixture();
  assert.equal(icon.image, 'app.ico');
  assert.equal(icon.tips.at(-1), 'Campfire');
  assert.equal(button('Pause all').enabled, false);
  assert.equal(button('Resume all').enabled, false);
  const items = [{ status: 'scheduled', name: 'private.zip' }, { status: 'completed', path: '/private' }];
  tray.update({ items });
  assert.equal(icon.tips.at(-1), 'Campfire · 1 scheduled');
  assert.equal(button('Pause all').enabled, false);
  assert.equal(button('Resume all').enabled, false);
  assert.equal(icon.menus.length, 1);
  items.push({ status: 'retrying' }, { status: 'paused' });
  tray.update({ items });
  assert.equal(button('Pause all').enabled, true);
  assert.equal(button('Resume all').enabled, true);
  items.push({ status: 'downloading', url: 'https://example.org/private' }, { status: 'queued' });
  tray.update({ items });
  assert.equal(icon.tips.at(-1), 'Campfire · 1 active · 1 queued · 1 retrying · 1 paused · 1 scheduled');
  items.at(-2).speed = 123456;
  tray.update({ items });
  assert.equal(icon.tips.length, 4);
  assert.equal(icon.menus.length, 2);
  tray.destroy();
});

test('clicks restore the window, menu actions follow visibility and mini mode, shutdown is idempotent', async () => {
  const { tray, icon, clicks, button } = fixture();
  icon.emit('click');
  assert.equal(button('Mini mode').checked, false);
  await button('Hide to tray').click();
  tray.update({ visible: false, mini: true, items: [{ status: 'queued' }, { status: 'paused' }] });
  assert.equal(button('Hide to tray'), undefined);
  assert.equal(button('Mini mode').checked, true);
  for (const label of ['Open Campfire', 'Mini mode', 'Pause all', 'Resume all', 'Quit Campfire']) {
    await button(label).click();
  }
  tray.destroy();
  tray.destroy();
  tray.update({ visible: true });
  icon.emit('click');
  await button('Open Campfire').click();
  assert.equal(icon.destroyed, 1);
  assert.equal(icon.menus.length, 2);
  assert.deepEqual(clicks, ['show', 'hide', 'show', 'toggleMini', 'pauseAll', 'resumeAll', 'quit']);
});

test('tray creation and native menu failures leave the desktop app available', () => {
  assert.equal(fixture({ Tray: class { constructor() { throw new Error('No tray'); } } }).tray, null);
  const { tray, icon } = fixture({ Menu: { buildFromTemplate() { throw new Error('No menu'); } } });
  assert.equal(tray, null);
  assert.equal(icon.destroyed, 1);
});
