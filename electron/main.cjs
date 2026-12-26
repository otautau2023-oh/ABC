const { app, BrowserWindow, shell } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const LOCAL_PORT = Number(process.env.PORT) || 3477;
const HOSTED_URL = process.env.OTAUTAU_APP_URL || '';

let serverProcess = null;
let mainWindow = null;

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Local server did not start in time.'));
          return;
        }
        setTimeout(check, 250);
      });
    };
    check();
  });
}

function startLocalServer() {
  const serverPath = path.join(__dirname, '..', 'server.ts');
  const nodeExec = process.env.NODE_BINARY || process.execPath;
  serverProcess = spawn(nodeExec, [serverPath], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(LOCAL_PORT),
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'ignore',
  });
}

async function createWindow() {
  let targetUrl = HOSTED_URL;

  if (!targetUrl) {
    startLocalServer();
    await waitForServer(`http://127.0.0.1:${LOCAL_PORT}/api/health`);
    targetUrl = `http://127.0.0.1:${LOCAL_PORT}`;
  }

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Otautau Hotel POS',
    backgroundColor: '#F6F5F1',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
