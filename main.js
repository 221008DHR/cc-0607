const { app, BrowserWindow, Tray, Menu, ipcMain, Notification, globalShortcut, nativeImage } = require('electron');
const path = require('path');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let isAlwaysOnTop = false;

// ── Window Creation ──────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 820,
    height: 580,
    minWidth: 700,
    minHeight: 480,
    frame: false,
    transparent: false,
    backgroundColor: '#1a1a2e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: path.join(__dirname, 'assets', 'icon.png'),
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Minimize to tray instead of closing
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ── System Tray ──────────────────────────────────────────────────
function createTray() {
  // Create a simple 16x16 tray icon programmatically
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAARklEQVQ4T2NkoBAwUqifgXoGjBow' +
    'asCAdYFBHycD0jCgXBMYV4DBCkh8pKgJ9GMCqSYQqw6mfqA7gBgTyIofkg0YuE4AAGXgIhl1KZinAAAAAElFTkSuQmCC'
  );

  tray = new Tray(icon);
  tray.setToolTip('番茄钟');

  tray.on('click', () => {
    if (mainWindow) {
      mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
    }
  });
}

function updateTrayMenu(timerText) {
  const contextMenu = Menu.buildFromTemplate([
    { label: timerText || '番茄钟', enabled: false },
    { type: 'separator' },
    {
      label: '显示/隐藏',
      click: () => {
        if (mainWindow) {
          mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
}

// ── Notifications ────────────────────────────────────────────────
function sendNotification(title, body) {
  if (Notification.isSupported()) {
    const notification = new Notification({ title, body, silent: false });
    notification.show();
  }
}

// ── IPC Handlers ─────────────────────────────────────────────────
function setupIPC() {
  ipcMain.handle('send-notification', (_event, title, body) => {
    sendNotification(title, body);
  });

  ipcMain.handle('update-tray', (_event, timerText) => {
    updateTrayMenu(timerText);
    tray.setToolTip(timerText || '番茄钟');
  });

  ipcMain.handle('set-always-on-top', (_event, onTop) => {
    isAlwaysOnTop = onTop;
    if (mainWindow) {
      mainWindow.setAlwaysOnTop(onTop);
    }
  });

  ipcMain.handle('window-minimize', () => {
    if (mainWindow) mainWindow.minimize();
  });

  ipcMain.handle('window-close', () => {
    if (mainWindow) mainWindow.hide();
  });
}

// ── Global Shortcuts ─────────────────────────────────────────────
function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    if (mainWindow) {
      mainWindow.webContents.send('global-shortcut', 'toggle');
    }
  });
}

// ── App Lifecycle ────────────────────────────────────────────────
app.whenReady().then(() => {
  createWindow();
  createTray();
  setupIPC();
  registerShortcuts();
  updateTrayMenu('番茄钟');

  app.on('activate', () => {
    if (mainWindow === null) {
      createWindow();
    } else {
      mainWindow.show();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
