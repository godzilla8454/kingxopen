let container: HTMLElement | null = null;

/** Brief, non-blocking message (e.g. "Fullscreen unavailable"). */
export function showToast(message: string, durationMs = 2600): void {
  if (!container) {
    container = document.getElementById('toast');
    if (!container) return;
  }
  const item = document.createElement('div');
  item.className = 'toast';
  item.setAttribute('role', 'status');
  item.textContent = message;
  container.appendChild(item);
  window.setTimeout(() => {
    item.classList.add('out');
    window.setTimeout(() => item.remove(), 300);
  }, durationMs);
}
