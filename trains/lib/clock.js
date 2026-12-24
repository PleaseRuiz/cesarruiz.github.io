// The time shown on the map: the real time, or a moment someone chose, running at any speed.
export function mapClock() {
  let live = true, speed = 1, at = 0, from = 0;
  const tick = () => performance.now() / 1000, real = () => Date.now() / 1000;
  const now = () => live ? real() : at + (tick() - from) * speed;
  return {
    now, real,
    get live() { return live; },
    get speed() { return live ? 1 : speed; },
    set(t) { at = t; from = tick(); live = false; },              // jump to a moment
    play(s) { const t = now(); speed = s; at = t; from = tick(); live = false; }, // 0 stops, 1 real pace, 60 a minute each second
    goLive() { live = true; speed = 1; },
  };
}
