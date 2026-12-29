// The camera that rides along behind a train.
import { at, hav, RAD, M } from '../lib/geo.js';
import { vehicle } from '../lib/look.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, f) => a + (b - a) * f, ease = x => x * x * x * (x * (6 * x - 15) + 10);
const near = (a, b, dt, slow) => mix(a, b, 1 - Math.exp(-dt / slow)); // closes most of the gap in `slow` seconds
const turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180; // degrees from one heading to another, the short way
const scale = (p, zoom) => 78271.517 * Math.cos(p[1] * RAD) / 2 ** zoom; // metres in a pixel
/** Would anybody see the camera go from a to b? */
const moved = (a, b) => Math.abs(b.zoom - a.zoom) > 5e-4 || Math.abs(turn(a.bearing, b.bearing)) > .01 || Math.abs(b.pitch - a.pitch) > .01 || Math.abs(b.elevation - a.elevation) > .05 || hav(a.center, b.center) > .05 * scale(b.center, b.zoom);

/**
 * spot(run) -> { p, d } | null: where the train is drawn and how far along its track (trainsLayer's). height(lngLat): ground in drawn metres.
 * dragged(): the visitor took hold of the map, the ride is over (run still says which one it was). done(run): the train has finished. still: no flights and no turning.
 */
export function rider({ map, spot, height, still = false, dragged = () => {}, done = () => {} }) {
  let run = null, cam = null, flight = null, told = null, last = 0, seen = null, far = 1, ended = false;
  const box = map.getCanvasContainer(), hands = ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'touchPitch', 'doubleClickZoom', 'boxZoom', 'keyboard'], were = new Map(), fingers = new Map();

  /** How low the picture is: 0 from 560 pixels up, 1 at 280. There a train has to be smaller and to stand higher, or the bar at the bottom hides its last cars. */
  const low = () => clamp(Math.log2(560 / map.transform.height), 0, 1);

  /** The view this train asks for, given its speed on the screen (metres a second, times the speed of the clock). */
  function aim(s, v) {
    const { cars, long: each, style } = vehicle(run), sea = style === 'ferry', zoom = 16.85 + (sea ? .6 : .5 * clamp(Math.log2(170 / (cars * each)), 0, 2.9)) - .35 * Math.min(1, v / 30) - .95 * Math.log2(1 + Math.max(0, v - 35) / 35) - .5 * low() - Math.log2(far), ahead = clamp(240 + v * 2, 240, 4000);
    const a = at(run.track, s.d - ahead / 6).p, b = at(run.track, s.d + ahead).p, long = hav(a, b);
    const heading = still ? 0 : long < 70 ? cam?.heading ?? 0 : Math.atan2((b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]) / RAD; // at the end of the line, keep looking the way it came
    return { zoom: clamp(zoom, 9.5, map.getMaxZoom()), heading, tilt: still ? 40 : clamp(74 - (15.5 - zoom) * 4, 46, sea ? 76 : 74), ground: height(s.p), room: { ferry: .2, tram: .35, pcc: .35, dmu: .35, cable: .7 }[style] || 1 }; // flat enough for the horizon. On the water nothing stands in the way, and along a street little
  }

  /** The flattest look that still clears the hills and houses between the camera and the train. */
  function clear(s, c, tilt) {
    const away = map.transform.cameraToCenterDistance * scale(s.p, c.zoom), e = Math.sin(c.heading * RAD), n = Math.cos(c.heading * RAD); let need = Math.cos(tilt * RAD);
    for (const f of [.3, .6, 1]) {
      const back = f * away * Math.sin(tilt * RAD), g = height([s.p[0] - e * back / (M * Math.cos(s.p[1] * RAD)), s.p[1] - n * back / M]);
      need = Math.max(need, (g + (28 + 70 * f) * c.room * Math.min(1, away / 450) - c.ground) / (f * away));
    }
    return Math.acos(Math.min(.94, need)) / RAD;
  }

  /** What MapLibre is told: the middle of the view lies a little ahead, so the train sits in the lower half with its road before it. In a low picture it sits a little above the middle. */
  function view(s, c) {
    const lead = (.09 - .17 * low()) * map.transform.height * scale(s.p, c.zoom) / Math.cos(c.tilt * RAD), p = s.p;
    return { center: [p[0] + lead * Math.sin(c.heading * RAD) / (M * Math.cos(p[1] * RAD)), p[1] + lead * Math.cos(c.heading * RAD) / M], zoom: c.zoom, bearing: c.heading, pitch: c.tilt, elevation: c.ground };
  }

  /** The way from the present view to the train: up and over when it is far, always moving evenly across the screen. */
  function takeOff(goal) {
    const c = map.getCenter(), from = { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), elevation: map.getCenterElevation() };
    const px = hav(from.center, goal.center) / scale(goal.center, Math.min(from.zoom, goal.zoom)), hop = clamp(Math.log2(px / 900), 0, 7), sum = [0], z = x => mix(from.zoom, goal.zoom, ease(x)) - hop * Math.sin(Math.PI * x) ** 2;
    for (let i = 1; i <= 60; i++) sum.push(sum[i - 1] + 2 ** -z((i - .5) / 60) * (ease(i / 60) - ease((i - 1) / 60)));
    return { from, hop, takes: clamp(1.5 + .3 * Math.abs(goal.zoom - from.zoom) + .35 * hop + Math.abs(turn(from.bearing, goal.bearing)) / 90, 1.5, 5.5), at: 0, gone: x => { const i = Math.min(59, Math.floor(x * 60)); return mix(sum[i], sum[i + 1], x * 60 - i) / sum[60]; } };
  }

  function wheel(e) { e.preventDefault(); far = clamp(far * Math.exp(clamp(e.deltaY * (e.deltaMode ? 18 : 1), -120, 120) * .0016), .4, 12); }
  const span = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
  function down(e) { if (e.isPrimary) fingers.clear(); fingers.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]); }
  function move(e) {
    const f = fingers.get(e.pointerId); if (!f) return;
    if (fingers.size === 2) { const old = span(); f[0] = e.clientX; f[1] = e.clientY; far = clamp(far * old / span(), .4, 12); f[2] = Infinity; return; }
    f[0] = e.clientX; f[1] = e.clientY; if (f[2] < Infinity && Math.hypot(f[0] - f[2], f[1] - f[3]) > 14) { hush(); dragged(); api.stop(); }
  }
  /** When a mouse button goes up the browser reports a click. This one belongs to the drag, not to whatever lies under the pointer by then. */
  function hush() { const stop = e => e.stopPropagation(); box.addEventListener('click', stop, { capture: true, once: true }); addEventListener('pointerdown', () => box.removeEventListener('click', stop, true), { capture: true, once: true }); }
  function up(e) { fingers.delete(e.pointerId); for (const f of fingers.values()) f[2] = Infinity; } // the second finger of a pinch is no drag
  const ears = [['wheel', wheel, { passive: false }], ['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]];

  const api = {
    get run() { return run; },
    /** Closer (above 1) or farther (below 1), for buttons and keys. */
    closer(by) { far = clamp(far / by, .4, 12); },
    start(r) {
      if (!run) {
        for (const h of hands) { were.set(h, map[h]?.isEnabled()); map[h]?.disable(); }
        for (const [name, f, how] of ears) box.addEventListener(name, f, how);
        map.getCanvas().style.touchAction = 'none'; map.stop(); map.setCenterClampedToGround(false);
      }
      run = r; cam = flight = seen = told = null; ended = false; far = 1; last = 0;
    },
    stop() {
      if (!run) return; run = null; fingers.clear();
      for (const [name, f, how] of ears) box.removeEventListener(name, f, how);
      map.getCanvas().style.touchAction = ''; for (const h of hands) if (were.get(h)) map[h].enable();
      map.setCenterClampedToGround(true); if (!still) map.easeTo({ pitch: Math.min(map.getPitch(), 62), duration: 600 }); // lets the ground take over again without a jolt
    },
    /** Once a frame. now: seconds on a steady clock, not the map's time. */
    frame(now) {
      if (!run) return; const s = spot(run); if (!s) { if (!ended) { ended = true; done(run); } return; }
      const gap = last ? now - last : 0, dt = clamp(gap, 0, .1), v = seen !== null && gap > 0 ? Math.abs(s.d - seen) / gap : 0; last = now; seen = s.d;
      if (!cam) {
        cam = { v: 0, spin: 0, heading: map.getBearing() }; Object.assign(cam, aim(s, 0)); cam.tilt = still ? cam.tilt : clear(s, cam, cam.tilt);
        if (!still) flight = takeOff(view(s, cam));
      }
      cam.v = near(cam.v, Math.min(v, 9000), dt, .8); const g = aim(s, cam.v);
      cam.zoom = near(cam.zoom, g.zoom, dt, 1.4); cam.ground = near(cam.ground, g.ground, dt, 1); cam.tilt = still ? g.tilt : near(cam.tilt, clear(s, cam, g.tilt), dt, .9);
      // Turning: a spring that never overshoots much, and never faster than a comfortable swing.
      const most = clamp(24 + cam.v / 8, 24, 80); cam.spin = near(cam.spin, clamp(turn(cam.heading, g.heading) * 1.1, -most, most), dt, .3); cam.heading = still ? 0 : cam.heading + cam.spin * dt;
      let c = view(s, cam);
      if (flight) {
        flight.at += dt; const x = Math.min(1, flight.at / flight.takes), k = ease(x), u = flight.gone(x), f = flight.from;
        c = { center: [mix(f.center[0], c.center[0], u), mix(f.center[1], c.center[1], u)], zoom: mix(f.zoom, c.zoom, k) - flight.hop * Math.sin(Math.PI * x) ** 2, bearing: f.bearing + turn(f.bearing, c.bearing) * k, pitch: mix(f.pitch, c.pitch, k), elevation: mix(f.elevation, c.elevation, k) };
        if (x === 1) flight = null;
      }
      if (!told || moved(told, c)) { told = c; map.jumpTo(c); } // while the train stands still so does the picture, and the phone rests
    },
  };
  return api;
}
