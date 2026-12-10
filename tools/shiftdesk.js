// Inside Shift Desk a tool follows Shift Desk's light or dark setting and is marked "in-app". On its own it follows the system theme.
(() => {
  const root = document.documentElement;
  if (window.parent === window) return;
  root.classList.add('in-app');
  const set = t => t === 'light' || t === 'dark' ? root.setAttribute('data-theme', t) : root.removeAttribute('data-theme');
  try { set(parent.document.documentElement.dataset.theme); } catch {} // same web address: known before the first paint
  // Opened from a file on this PC the parent cannot be read, so Shift Desk sends its setting by message (and again whenever it changes).
  addEventListener('message', e => { if (e.source === parent && e.data && e.data.shiftdeskTheme !== undefined) set(e.data.shiftdeskTheme); });
  parent.postMessage({shiftdeskHello: 1}, '*');
})();
