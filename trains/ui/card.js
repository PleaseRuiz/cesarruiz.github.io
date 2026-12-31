// The card: a panel on the right on wide screens, a sheet from the bottom on phones that opens from a peek to full height by a drag or a tap.
import { fill, say, mark } from './dom.js';

/** wide(): there is room beside the map. sized(): the sheet has another height, so the free part of the map has changed. */
export function cardFrame({ root, wide, still, sized }) {
  const band = root.querySelector('.band'), [name, sub, top, main, foot, back, grip] = ['h2', '.band p', '.top', '.main', '.acts', '.back', '.grip'].map(s => root.querySelector(s));
  let full = false, extra = 0, held = null, tall = 0, typing = false;

  const rest = () => band.offsetHeight + top.offsetHeight + foot.offsetHeight, page = () => document.documentElement.clientHeight, most = () => page() - (page() > 480 ? 64 : 8), seen = () => window.visualViewport?.scale < 1.02 ? visualViewport.height : page(); // seen: what an on-screen keyboard leaves
  const whole = () => Math.min(most(), rest() + main.scrollHeight), peek = () => Math.min(whole(), rest() + extra, page() * .62);
  /** Give the sheet its height for the state it is in. */
  function fit() { if (root.hidden) return; tall = Math.round(typing ? seen() - 8 : full ? whole() : peek()); root.style.height = wide() ? '' : `${tall}px`; main.style.visibility = full || extra || wide() ? '' : 'hidden'; mark(grip, 'aria-expanded', full); say(grip, full ? 'Show less' : 'Show more'); grip.hidden = !full && whole() - peek() < 8; }
  function turn(to) { full = to; fit(); sized(); }

  band.addEventListener('pointerdown', e => { if (wide() || e.target.closest('button:not(.grip)') || e.button) return; held = { y: e.clientY, h: root.offsetHeight, moved: false, at: e.timeStamp }; band.setPointerCapture(e.pointerId); });
  band.addEventListener('pointermove', e => { if (!held) return; const by = held.y - e.clientY; if (Math.abs(by) > 6) held.moved = true; if (held.moved) { main.style.visibility = ''; root.classList.add('held'); root.style.height = `${Math.max(90, Math.min(whole(), held.h + by))}px`; } });
  const drop = e => {
    if (!held) return; const { y, moved, h, at } = held, by = y - e.clientY, quick = Math.abs(by) > 24 && e.timeStamp - at < 260; held = null; root.classList.remove('held');
    if (!moved) turn(!full); else if (!full && (h + by < peek() * .6 || (quick && by < 0))) root.dispatchEvent(new Event('away')); else turn(quick ? by > 0 : root.offsetHeight > (peek() + whole()) / 2);
  };
  band.addEventListener('pointerup', drop); band.addEventListener('pointercancel', () => { if (held) { held = null; root.classList.remove('held'); fit(); } });
  grip.addEventListener('click', e => { if (!e.detail) turn(!full); }); // by keyboard; a tap is seen above
  main.addEventListener('keydown', e => { // a long list of stops is one step for the Tab key; the arrows move inside it
    const list = e.target.closest('[data-roving]'), by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!list || !by) return; e.preventDefault();
    const all = [...list.querySelectorAll('button')], to = all[all.indexOf(e.target) + by]; if (to) { e.target.tabIndex = -1; to.tabIndex = 0; to.focus(); }
  });

  return {
    main, top, name,
    /** How much of the screen the sheet takes, or will once it has moved. */
    get height() { return root.hidden || wide() ? 0 : tall; },
    /** parts: { style, name, sub, top, main, foot, extra } as the card modules make them. behind: name of the card to go back to. fresh: another card than before. gently: nobody asked for it, only time has passed. */
    draw(parts, { behind = null, fresh = false, gently = false } = {}) {
      if (root.hidden) { root.hidden = false; fresh = true; } if (fresh) { full = false; main.scrollTop = 0; }
      for (const [k, v] of parts.style.split(';').map(s => s.split(':'))) root.style.setProperty(k, v); say(name, parts.name); say(sub, parts.sub); sub.hidden = !parts.sub; back.hidden = !behind; if (behind) say(back, `Back to ${behind}`); extra = parts.extra;
      const changed = [fill(top, parts.top, gently), fill(main, parts.main, gently), fill(foot, parts.foot, gently)]; foot.hidden = !parts.foot;
      if (fresh || changed.some(Boolean)) { if (fresh && !still) { root.classList.add('held'); fit(); root.offsetHeight; root.classList.remove('held'); } else if (!held) fit(); }
      return changed[0];
    },
    /** Scrolls the card's list to one of its parts, unless its start is in view. */
    show(which) { const el = main.querySelector(which); if (!el) return; const a = main.getBoundingClientRect(), y = el.getBoundingClientRect().top; if (y < a.top || y > Math.min(a.bottom, page() - foot.offsetHeight) - 90) main.scrollTop += y - a.top - 34; },
    /** While a field is typed in, its suggestions get all the room there is: on phones the sheet stands as high as it can, on top of the keyboard. */
    grow(on) { if (root.hidden || on === typing) return; typing = on; root.classList.toggle('typing', on); if (!wide()) turn(on); },
    hide() { root.hidden = true; full = typing = false; root.classList.remove('typing'); }, fit,
  };
}
