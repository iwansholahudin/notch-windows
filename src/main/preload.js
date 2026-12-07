'use strict';
// API minimal untuk renderer. Tidak ada token atau secret yang keluar dari main process.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const on = (channel) => (fn) => ipcRenderer.on(channel, (_event, value) => fn(value));

contextBridge.exposeInMainWorld('notch', {
  init: call('init'),
  pin: call('window:pin'),
  collapse: call('window:collapse'),
  animated: call('window:animated'),
  alertOpen: call('alert:open'),
  alertSeen: call('alert:seen'),
  editing: call('window:editing'),
  notes: { list: call('notes:list'), add: call('notes:add'), update: call('notes:update'), remove: call('notes:remove') },
  saveSettings: call('settings:save'),
  forgetLocation: call('location:forget'),
  locationConsent: call('location:consent'),
  mediaCommand: call('media:command'),
  mediaSeek: call('media:seek'),
  gmail: {
    setClient: call('gmail:setClient'),
    login: call('gmail:login'),
    logout: call('gmail:logout'),
    refresh: call('gmail:refresh'),
    open: call('gmail:open'),
    read: call('gmail:read'),
    prepareMarkAll: call('gmail:prepareMarkAll'),
    markAll: call('gmail:markAll'),
    enableMarkRead: call('gmail:enableMarkRead'),
    disableMarkRead: call('gmail:disableMarkRead'),
    setMarkOnOpen: call('gmail:setMarkOnOpen')
  },
  reader: call('window:reader'),
  adzan: { test: call('adzan:test'), choose: call('adzan:choose'), reset: call('adzan:reset') },
  onAdzan: on('adzan'),
  onWindow: on('window'),
  onPrayer: on('prayer'),
  onMedia: on('media'),
  onGmail: on('gmail'),
  onSecurity: on('security')
});
