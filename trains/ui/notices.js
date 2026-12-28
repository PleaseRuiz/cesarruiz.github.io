// The card with BART's current notices.
import { html } from './dom.js';

export function noticesCard(list, bart) {
  const found = id => bart?.stations.findIndex(s => s[3] === id) ?? -1;
  return {
    style: '--c:var(--sign-band);--on:var(--sign-ink)', name: list.length === 1 ? '1 notice' : `${list.length} notices`, sub: 'From BART only. Other railroads\' notices are not on this map.', top: null, foot: null, extra: 260,
    main: list.length ? html`<ul class="notes">${list.map(a => html`<li><b class="to">${a.title}</b>${a.text && html`<p>${a.text}</p>`}<div>${a.stations.slice(0, 4).map(id => found(id) >= 0 && html`<button data-do="station" data-sys="bart" data-i="${found(id)}" data-id="${a.id}${id}">${bart.stations[found(id)][0]}</button>`)}</div></li>`)}</ul>` : html`<p class="side">No notices right now.</p>`,
  };
}
