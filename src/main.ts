import { mount } from 'svelte';
import App from './ui/App.svelte';
import './ui/app.css';
import { app } from './core/app.svelte';
mount(App, { target: document.getElementById('app')! });

// Ekran startowy: chwila na przeczytanie, ale kliknięcie lub klawisz zdejmuje go od razu.
const splash = document.getElementById('splash');
const close = () => { splash?.classList.add('gone'); setTimeout(() => splash?.remove(), 300); };
for (const e of ['pointerdown', 'keydown']) addEventListener(e, close, { capture: true, once: true });
setTimeout(close, Math.max(0, 1500 - performance.now()));
void app.init();
