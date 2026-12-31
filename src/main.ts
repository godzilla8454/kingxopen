import './styles/main.css';
import { Game } from './game/Game';
import { registerServiceWorker } from './pwa/register';

function fatal(message: string): void {
  const loading = document.getElementById('loading');
  const text = loading?.querySelector('.loading-text');
  if (text) text.textContent = message;
  loading?.classList.remove('done');
}

const canvas = document.getElementById('game-canvas');
if (!(canvas instanceof HTMLCanvasElement)) {
  fatal('KING X STREET could not start: missing canvas.');
} else {
  try {
    registerServiceWorker();
    new Game(canvas).start();
  } catch (err) {
    console.error('[KX] startup failed', err);
    fatal('This device does not support WebGL, which KING X STREET needs.');
  }
}
