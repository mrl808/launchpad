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
contextBridge.exposeInMainWorld('desktop', {
  native: true, platform: process.platform, connect: () => ipcRenderer.send('engine-connect'),
  updates: {
    check: () => ipcRenderer.send('update-check'), install: () => ipcRenderer.send('update-install'),
    listen: (fn: (x: unknown) => void) => { ipcRenderer.on('update', (_e, x) => fn(x)); ipcRenderer.send('update-hello'); },
  },
});
