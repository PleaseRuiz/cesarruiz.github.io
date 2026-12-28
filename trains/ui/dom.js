// Small helpers for building the page's furniture.
const MARKS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
class Html { constructor(text) { this.text = text; } toString() { return this.text; } }
const put = v => v == null || v === false ? '' : Array.isArray(v) ? v.map(put).join('') : v instanceof Html ? v.text : String(v).replace(/[&<>"']/g, c => MARKS[c]);

/** A piece of HTML. Everything put into it is escaped, except other pieces made here; lists are joined, null and false leave nothing. */
export const html = (parts, ...values) => new Html(parts.reduce((s, p, i) => s + p + (i < values.length ? put(values[i]) : ''), ''));

const shown = new WeakMap(); let held = null; // what a finger is on: Safari on an iPhone does not say so by itself
if (globalThis.document) { addEventListener('pointerdown', e => { held = e.button ? null : e.target; }, true); addEventListener('blur', () => { held = null; }); for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { const was = held; setTimeout(() => { if (held === was) held = null; }, 50); }, true); }
/** Puts HTML into an element, only if it changed; the focus stays on the button with the same data-id. gently: not while a finger is on it, or the tap would be lost. */
export function fill(el, content, gently) {
  const text = put(content); if (shown.get(el) === text || (gently && (el.contains(held) || el.matches(':active')))) return false;
  const id = el.contains(document.activeElement) && document.activeElement.dataset.id;
  shown.set(el, text); el.innerHTML = text;
  if (id) el.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  return true;
}
/** Sets text or an attribute only if it changed. */
export const say = (el, text) => { if (el.textContent !== text) el.textContent = text; };
/** Tells people who use a screen reader what has changed on the page. */
export const tell = text => { const el = document.getElementById('said'); if (el) say(el, text); };
export const mark = (el, name, value) => { if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value); };

/** 'a, b and c' */
export const list = words => words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
