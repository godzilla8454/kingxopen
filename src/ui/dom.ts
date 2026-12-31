export type Props = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

/**
 * Minimal DOM helper. Function props become event listeners (`onclick`, `oninput`…),
 * boolean `true` becomes a bare attribute, `false`/`null`/`undefined` are skipped.
 * Text is always inserted as text nodes, never as HTML.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') {
      node.addEventListener(key.replace(/^on/, ''), value);
    } else if (key === 'class') {
      node.className = String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/** Toggle the shared `.hidden` class (display: none). */
export function setShown(node: HTMLElement, shown: boolean): void {
  node.classList.toggle('hidden', !shown);
}
