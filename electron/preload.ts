import { contextBridge, ipcRenderer } from 'electron';
let died: MessagePort | null = null;
ipcRenderer.on('engine-port', (e) => {
  // pośrednik pozwala zgłosić interfejsowi śmierć procesu dźwięku
  const real = e.ports[0];
  const ch = new MessageChannel();
  real.onmessage = (m) => ch.port1.postMessage(m.data);
  ch.port1.onmessage = (m) => real.postMessage(m.data);
  died = ch.port1;
  window.postMessage('engine-port', '*', [ch.port2]);
});
ipcRenderer.on('engine-died', () => died?.postMessage({ t: 'died' }));
ipcRenderer.on('render-port', (e) => window.postMessage('render-port', '*', [e.ports[0]]));
contextBridge.exposeInMainWorld('desktop', {
  native: true, platform: process.platform, connect: () => ipcRenderer.send('engine-connect'),
  ...(process.platform === 'win32' && {
    vst: {
      scan: (folders: string[]) => ipcRenderer.invoke('vst-scan', folders),
      folder: () => ipcRenderer.invoke('vst-folder'),
      render: (on: boolean) => ipcRenderer.send('vst-render', on),
      died: (fn: () => void) => { ipcRenderer.on('render-died', () => fn()); },
    },
  }),
  updates: {
    check: () => ipcRenderer.send('update-check'), install: () => ipcRenderer.send('update-install'),
    listen: (fn: (x: unknown) => void) => { ipcRenderer.on('update', (_e, x) => fn(x)); ipcRenderer.send('update-hello'); },
  },
});
