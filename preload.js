const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pomodoroAPI', {
  // Send a desktop notification
  sendNotification: (title, body) => ipcRenderer.invoke('send-notification', title, body),

  // Update the tray tooltip and menu with current timer text
  updateTray: (timerText) => ipcRenderer.invoke('update-tray', timerText),

  // Toggle always-on-top mode
  setAlwaysOnTop: (onTop) => ipcRenderer.invoke('set-always-on-top', onTop),

  // Minimize window
  minimizeWindow: () => ipcRenderer.invoke('window-minimize'),

  // Close/hide window
  closeWindow: () => ipcRenderer.invoke('window-close'),

  // Listen for global shortcut triggers from main process
  onGlobalShortcut: (callback) => {
    ipcRenderer.on('global-shortcut', (_event, action) => callback(action));
  },
});
