/**
 * Preload Script — Context Bridge
 * Safely exposes Electron IPC APIs to the renderer process.
 * contextIsolation: true ensures renderer cannot access Node.js directly.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Open native file picker for .java / .zip files
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),

  // Open native folder picker (recursively scans for .java files)
  openFolderDialog: () => ipcRenderer.invoke('open-folder-dialog'),

  // Parse Java source content (array of { name, content })
  parseJavaContent: (files) => ipcRenderer.invoke('parse-java-content', files),

  // Open URL in system default browser
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // Get app version string
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),

  // Platform info (for conditional UI)
  platform: process.platform,
  arch: process.arch,
});
