// A text field with a list of suggestions under it: arrow keys, Enter and Escape work as one expects.
import { html, fill, mark, tell } from './dom.js';
import { search, sights } from '../lib/search.js';

const named = r => r.sys.stations[r.i][0];
/** A station in a list of results. Its railroads' colors stand at the edge, as on a departure board. */
export const place = r => { const all = [{ sys: r.sys }, ...r.others].map(x => x.sys), systems = [...new Set(all)]; return html`<i>${systems.map(s => html`<u style="background:${s.look.color}"></u>`)}</i><span><b class="to">${named(r)}</b><small>${r.by && `For ${r.by}. `}${systems.map(s => s.look.name).join(', ')}</small></span>`; };

/** options(text) -> [{ body, go(), apart }]. closed(): the list went away. */
export function finder({ input, list, options, opened = () => {}, closed = () => {} }) {
  let found = [], at = -1, open = false;
  const show = () => {
    found = options(input.value); at = input.value.trim() && found.length ? 0 : -1;
    fill(list, found.length ? found.map((f, n) => html`<li role="option" id="${list.id}-${n}" data-n="${n}" class="${f.apart ? 'apart' : ''}">${f.body}</li>`) : html`<li class="none">No station by that name.</li>`); tell(found.length ? '' : 'No station by that name.'); point();
  };
  const point = () => { for (const li of list.children) mark(li, 'aria-selected', +li.dataset.n === at); if (at < 0) input.removeAttribute('aria-activedescendant'); else { mark(input, 'aria-activedescendant', `${list.id}-${at}`); list.children[at]?.scrollIntoView({ block: 'nearest' }); } };
  // On a phone the keyboard can be put away, to see the whole list. That takes the focus from the field, and must not close the list; a tap elsewhere does.
  const phone = matchMedia('(pointer: coarse)'), outside = e => { if (e.target !== input && !list.contains(e.target)) set(false); };
  const set = on => { if (on === open) return; open = on; (on ? addEventListener : removeEventListener)('click', outside, true); list.hidden = !on; mark(input, 'aria-expanded', on); on ? opened() : closed(); };
  const take = n => { const f = found[n]; if (!f) return; set(false); f.go(); };
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-expanded': false, 'aria-controls': list.id, 'aria-autocomplete': 'list', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: false })) mark(input, k, v);
  list.setAttribute('role', 'listbox'); list.hidden = true;
  // The Tab key only passes through: the list would cover what comes next. It opens by a tap, by typing or by an arrow key.
  const start = () => { input.focus(); if (!open) { show(); set(true); input.select(); } };
  input.addEventListener('click', start); input.addEventListener('input', () => { show(); set(true); });
  input.addEventListener('blur', () => setTimeout(() => { const { activeElement: now } = document; if (now !== input && !(phone.matches && now === document.body)) set(false); }));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) { show(); set(true); } at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % (found.length || 1); point(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open) take(Math.max(0, at)); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); set(false); }
  });
  list.addEventListener('pointerdown', e => e.preventDefault()); // the field keeps the focus, so the list stays until the tap is done
  list.addEventListener('click', e => { const li = e.target.closest('[data-n]'); if (li) take(+li.dataset.n); });
  return { close: () => set(false), start, refresh: () => open && show() };
}

/**
 * Stations that fit the text, as options. first: places to offer before all others, as { sys, i, others }; not(place): leave it out.
 * see(sight): what to do with the Golden Gate Bridge and other sights without a station. walk: only those one can walk to.
 */
export function stations(systems, text, near, go, max = 7, { first = [], not = () => false, see = null, walk = false } = {}) {
  const has = (p, r) => [p, ...p.others].some(o => o.sys === r.sys && o.i === r.i);
  const found = [...first, ...search(systems, text, { near, max: max + 1 }).filter(r => !first.some(p => has(p, r)))].filter(r => !not(r)), all = see ? sights(text).filter(s => s.walk || !walk).slice(0, 3) : [], sure = all.filter(s => !s.loose);
  const own = found.map(r => ({ body: place(r), go: () => go(r) })), more = (sure.length ? sure : found.length ? [] : all).map(s => ({ body: html`<i></i><span><b class="to">${s.name}</b><small>${walk ? 'On foot from the nearest stop' : 'On the map. No train stops here'}</small></span>`, go: () => see(s) }));
  if (sure.length && found[0]?.loose) return more; // somebody who types "coit" does not mean Cotati
  return (found[0] && !found[0].by ? [...own.slice(0, max - more.length), ...more] : [...more, ...own]).slice(0, max); // a station of that very name comes first, one found by another name after the sights
}
