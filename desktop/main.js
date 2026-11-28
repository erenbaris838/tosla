const { app, BrowserWindow, protocol, net, ipcMain, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('enable-gpu-rasterization');
let win;
function create() {
  win = new BrowserWindow({ width: 1280, height: 800, minWidth: 800, minHeight: 500, backgroundColor: '#7fc8ff', title: 'Tosla', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  Menu.setApplicationMenu(null);
  win.loadURL('app://tosla/index.html');
}
app.whenReady().then(() => {
  const root = path.join(__dirname, 'web');
  protocol.handle('app', req => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname); if (p === '/' || !p) p = '/index.html';
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  ipcMain.on('fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });
  create();
});
app.on('window-all-closed', () => app.quit());
