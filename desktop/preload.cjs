'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('campfire', {
  async invoke(action, value) {
    try {
      return await ipcRenderer.invoke('campfire:invoke', action, value);
    } catch (error) {
      throw new Error(error.message.replace(/^Error invoking remote method 'campfire:invoke': \w+: /, ''));
    }
  },
  onCapture(callback) {
    if (typeof callback !== 'function') throw new TypeError('Expected a capture listener.');
    const listener = () => callback();
    ipcRenderer.on('campfire:captured', listener);
    return () => ipcRenderer.removeListener('campfire:captured', listener);
  },
  onChange(callback) {
    if (typeof callback !== 'function') throw new TypeError('Expected a change listener.');
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('campfire:change', listener);
    return () => ipcRenderer.removeListener('campfire:change', listener);
  }
});
