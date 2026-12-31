// The legend on the title plate: the lines come down from the title side by side, and each turns off to its own station, which is its switch.
import { html, fill, say, mark } from './dom.js';
import { SYSTEMS } from '../lib/look.js';

const NAMES = { amtrak: 'Capitol Corridor, Amtrak', muni: 'Muni, cable cars' }, TOP = 14, X = 74, BART = ['#ed1c24', '#f7941d', '#ffdd00', '#4db848', '#00a6e9'];

function diagram(h) {
  let x = 64; const out = [];
  SYSTEMS.forEach((s, row) => {
    const colors = s.key === 'bart' ? BART : [s.color], n = colors.length, w = n > 1 ? 2.6 : 4, y = TOP + h * (row + .5), tall = n > 1 ? n * w + 5 : 13;
    const lines = colors.map((c, i) => { const a = x - i * w - w / 2, b = y + (i - (n - 1) / 2) * w, k = 8 + i * w; return html`<path d="M${a} -10V${b - k}Q${a} ${b} ${a + k} ${b}H${X}" stroke="${c}" stroke-width="${w + .3}"/>`; }); x -= n * w + 3;
    out.push(html`<g data-key="${s.key}">${lines.reverse()}<rect class="ring" x="${X - 6.5}" y="${y - tall / 2}" width="13" height="${tall}" rx="6.5"/><rect class="dot" x="${X - 2.7}" y="${y - tall / 2 + 3.8}" width="5.4" height="${tall - 7.6}" rx="2.7"/></g>`);
  });
  return html`<svg width="88" height="${TOP + h * SYSTEMS.length}" aria-hidden="true">${out.reverse()}</svg>`; // the first lines lie on top
}

/** h: height of a row in pixels. */
export function legend(root, h) {
  fill(root, html`${diagram(h)}${SYSTEMS.map(s => html`<li><button role="switch" aria-checked="true" data-do="system" data-key="${s.key}" data-id="${s.key}" style="height:${h}px"><b>${NAMES[s.key] || s.name}</b><span class="num"></span><span class="how"></span></button></li>`)}`);
  const rows = new Map(SYSTEMS.map(s => [s.key, { button: root.querySelector(`button[data-key=${s.key}]`), lines: root.querySelector(`g[data-key=${s.key}]`) }]));
  /** One system: on or off, how many are out, and how we know: 'live', 'timetable', or that it is not there yet. */
  return (key, on, count, word) => {
    const { button, lines } = rows.get(key), [, num, how] = button.children; mark(button, 'aria-checked', on); lines.classList.toggle('off', !on);
    say(num, String(count)); say(how, word); how.classList.toggle('live', word === 'live');
  };
}
