// Runs before the page of a studio window, and only there. A preload script of a page in the sandbox has to be CommonJS.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('genesisApp', { do: (name) => { ipcRenderer.send('order', String(name)); } });
