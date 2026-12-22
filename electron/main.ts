import { app, BrowserWindow, MessageChannelMain, ipcMain, net, protocol, session, shell, utilityProcess } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const root = path.join(__dirname, '..', 'dist');

if (!app.requestSingleInstanceLock()) app.quit();

ipcMain.on('engine-connect', (event) => {
  const host = utilityProcess.fork(path.join(__dirname, 'engine-host.cjs'), [], { serviceName: 'Launchpad audio' });
  const { port1, port2 } = new MessageChannelMain();
  host.postMessage(null, [port1]);
  event.sender.postMessage('engine-port', null, [port2]);
  const stop = () => host.kill();
  event.sender.once('destroyed', stop);
  event.sender.once('did-start-navigation', stop);
  host.once('exit', () => { if (!event.sender.isDestroyed()) event.sender.send('engine-died'); });
});

void app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const file = path.normalize(path.join(root, decodeURIComponent(new URL(req.url).pathname)));
    if (!file.startsWith(root + path.sep)) return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const allowed = new Set(['midi', 'midiSysex', 'media']);
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(allowed.has(p)));
  session.defaultSession.setPermissionCheckHandler((_w, p) => allowed.has(p));

  const win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 900, minHeight: 640, backgroundColor: '#111315', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus(); });
  void win.loadURL('app://launchpad/index.html');
});
app.on('window-all-closed', () => app.quit());
