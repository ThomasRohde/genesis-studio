// Runs before the page of a studio window, and only there. A preload script of a page in the sandbox has to be CommonJS.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('genesisApp', {
  do: (name) => { ipcRenderer.send('order', String(name)); },
  // Tells what became of a file that the page saved, see src/downloads.ts.
  onSaved: (hear) => { ipcRenderer.on('saved', (_e, x) => hear(x)); },
});
