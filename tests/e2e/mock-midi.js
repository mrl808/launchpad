window.__sent = [];
const mk = (name, type) => ({ id: type + name, name, type, state: 'connected', onmidimessage: null, send(m) { window.__sent.push([...m]); } });
const inp = mk('Launchpad Mini', 'in'), out = mk('Launchpad Mini', 'out');
window.__midi = (...m) => inp.onmidimessage({ data: new Uint8Array(m) });
Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['a', inp]]), outputs: new Map([['b', out]]), onstatechange: null }) });
