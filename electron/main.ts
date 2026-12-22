import { app, BrowserWindow, dialog, MessageChannelMain, ipcMain, net, protocol, session, shell, utilityProcess } from 'electron';
import { autoUpdater } from 'electron-updater';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const root = path.join(__dirname, '..', 'dist');

if (!app.requestSingleInstanceLock()) app.quit();

let audio: Electron.UtilityProcess | null = null;
ipcMain.on('engine-connect', function connect(event) {
  // sterownik ASIO może należeć tylko do jednego procesu, więc nowy czeka na koniec starego
  if (audio) { audio.once('exit', () => { if (!event.sender.isDestroyed()) connect(event); }); audio.kill(); return; }
  const host = audio = utilityProcess.fork(path.join(__dirname, 'engine-host.cjs'), [], { serviceName: 'Launchpad audio' });
  const { port1, port2 } = new MessageChannelMain();
  host.postMessage(null, [port1]);
  event.sender.postMessage('engine-port', null, [port2]);
  const stop = () => host.kill();
  event.sender.once('destroyed', stop);
  event.sender.once('did-start-navigation', stop);
  host.once('exit', () => { audio = null; if (!event.sender.isDestroyed()) event.sender.send('engine-died'); });
});

// Wtyczki VST3 (Windows): szukanie i proces, który eksportuje utwory z nimi.
async function vstFiles(dir: string, depth = 0): Promise<string[]> {
  const list = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const out = await Promise.all(list.map((x) => {
    const file = path.join(dir, x.name);
    // wtyczka to plik albo cały katalog z końcówką .vst3
    return /\.vst3$/i.test(x.name) ? [file] : x.isDirectory() && depth < 4 ? vstFiles(file, depth + 1) : [];
  }));
  return out.flat();
}
type Found = { list: object[] | null; missing?: boolean };
const vstRead = (file: string) => new Promise<Found>((ok) => {
  const p = utilityProcess.fork(path.join(__dirname, 'vst-scan.cjs'), [file], { serviceName: 'Launchpad plugin scan', stdio: 'ignore' });
  let got: Found = { list: null };
  const timer = setTimeout(() => p.kill(), 20000);
  p.once('message', (m: Found) => { got = m; p.kill(); });
  p.once('exit', () => { clearTimeout(timer); ok(got); });
});
ipcMain.handle('vst-scan', async (_e, folders: string[]) => {
  const roots = [path.join(process.env.CommonProgramFiles ?? 'C:\\Program Files\\Common Files', 'VST3'), path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Common', 'VST3'), ...folders];
  const files = [...new Set((await Promise.all(roots.map((r) => vstFiles(r)))).flat())], list: object[] = [], bad: string[] = [];
  let missing = false;
  const todo = [...files];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let f = todo.pop(); f && !missing; f = todo.pop()) {
      const r = await vstRead(f);
      if (r.missing) missing = true; else if (r.list) list.push(...r.list.map((x) => ({ ...x, path: f }))); else bad.push(path.basename(f));
    }
  }));
  if (missing) throw new Error('This version of the program cannot load plugins');
  return { list, bad };
});
ipcMain.handle('vst-folder', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  return win ? (await dialog.showOpenDialog(win, { properties: ['openDirectory'] })).filePaths[0] ?? null : null;
});
let render: Electron.UtilityProcess | null = null;
ipcMain.on('vst-render', (event, on: boolean) => {
  render?.kill(); render = null;
  if (!on) return;
  const host = render = utilityProcess.fork(path.join(__dirname, 'render-host.cjs'), [], { serviceName: 'Launchpad export' });
  const { port1, port2 } = new MessageChannelMain();
  host.postMessage(null, [port1]);
  event.sender.postMessage('render-port', null, [port2]);
  event.sender.once('destroyed', () => host.kill());
  host.once('exit', () => { if (render !== host) return; render = null; if (!event.sender.isDestroyed()) event.sender.send('render-died'); });
});

// Aktualizacje z wydań na GitHubie. Nic nie pobiera się bez kliknięcia „Pobierz i zainstaluj”.
const PAGE = 'https://github.com/mrl808/launchpad-studio/releases';
// Sam aktualizuje się tylko program z instalatora Windows i AppImage. Mac wymaga do tego płatnego podpisu, a .deb i .pacman hasła administratora.
const portable = process.platform === 'win32' ? !!process.env.PORTABLE_EXECUTABLE_DIR : process.platform === 'linux' ? !process.env.APPIMAGE : true;
let update: { state: string; version: string; next?: string; done?: number; portable: boolean } = { state: 'idle', version: app.getVersion(), portable };
const tell = (x: Partial<typeof update>) => { update = { ...update, ...x }; for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update', update); };
autoUpdater.autoDownload = false; autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowPrerelease = app.getVersion().startsWith('0.');
autoUpdater.logger = null;
autoUpdater.on('update-available', (i) => tell({ state: 'available', next: i.version }));
autoUpdater.on('update-not-available', () => tell({ state: 'none' }));
autoUpdater.on('download-progress', (p) => tell({ state: 'loading', done: Math.round(p.percent) }));
autoUpdater.on('update-downloaded', () => tell({ state: 'ready' }));
autoUpdater.on('error', () => tell({ state: 'error' }));
ipcMain.on('update-hello', () => tell({}));
ipcMain.on('update-check', () => {
  if (!app.isPackaged) { tell({ state: 'none' }); return; }
  if (update.state === 'checking' || update.state === 'loading') return;
  tell({ state: 'checking' });
  autoUpdater.checkForUpdates().then((r) => { if (!r) tell({ state: 'none' }); }).catch(() => tell({ state: 'error' }));
});
ipcMain.on('update-install', () => {
  if (update.state === 'ready') autoUpdater.quitAndInstall(true, true); // bez pytań instalatora, potem program wstaje sam
  else if (portable) void shell.openExternal(PAGE);
  else if (update.state === 'available') { tell({ state: 'loading', done: 0 }); autoUpdater.downloadUpdate().catch(() => tell({ state: 'error' })); }
});

void app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const file = path.normalize(path.join(root, decodeURIComponent(new URL(req.url).pathname)));
    if (!file.startsWith(root + path.sep)) return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const allowed = new Set(['midi', 'midiSysex', 'media', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(allowed.has(p)));
  session.defaultSession.setPermissionCheckHandler((_w, p) => allowed.has(p));

  const win = new BrowserWindow({
    show: false, width: 1360, height: 900, minWidth: 900, minHeight: 640, backgroundColor: '#111315', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus(); });
  win.once('ready-to-show', () => win.show()); // od razu z ekranem startowym, bez pustego okna
  void win.loadURL('app://launchpad/index.html');
});
app.on('window-all-closed', () => app.quit());
