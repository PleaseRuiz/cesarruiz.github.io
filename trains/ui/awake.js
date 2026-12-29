// A phone goes dark when nobody touches it, and on a ride nobody does. This keeps the screen on for as long as it is wanted, but no longer than half an
// hour after the last touch. Where the browser does not offer it or says no (a low battery, for one), the screen goes dark as it always did.
const LONG = 1800e3; // milliseconds

/** wanted(): whether the screen should stay on now. Gives back a function to call whenever that may have changed, and now and then while it stays on. */
export function awake(wanted, { nav = navigator, doc = document, win = window, now = () => performance.now() } = {}) {
  let held = null, asking = false, no = false, touched = now(); // no: the browser refused; it is asked again only after a touch
  async function look() {
    if (!wanted() || doc.hidden || now() - touched > LONG) { const h = held; held = null; return h?.release().catch(() => {}); }
    if (held || asking || no || !nav.wakeLock) return; asking = true;
    try { const h = await nav.wakeLock.request('screen'); held = h; h.addEventListener('release', () => { if (held === h) held = null; }); } catch { no = true; }
    asking = false; if (held) look(); // it may be over by now
  }
  const again = () => { no = false; look(); };
  doc.addEventListener('visibilitychange', again); // out of sight the browser lets go of it by itself
  for (const kind of ['pointerdown', 'keydown']) win.addEventListener(kind, () => { touched = now(); again(); }, { capture: true, passive: true });
  return look;
}
