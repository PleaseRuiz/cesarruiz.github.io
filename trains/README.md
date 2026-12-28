# Bay Area trains

The trains, trams, cable cars and ferries of the San Francisco Bay Area, moving on a 3D map, at cesarruiz.com/trains/ once this is on
`main`. Pick one to see its stops, ride along behind it, plan a trip, or run the whole day forward and back. Every station, train and trip has
its own address, to keep or to send to somebody.

Inspired by Subwaze (subwaze.io), which does this for the New York subway. No code or artwork is taken from it.

## What is live, and what is not

| | How the map knows where it is |
|---|---|
| BART | **Live.** BART's open departures board, read every 30 seconds. It says when trains leave, not where they are, so places between stations are worked out |
| Capitol Corridor, Amtrak, Gold Runner | **Live.** Positions from Amtraker, a volunteer project, so it may pause without notice |
| Caltrain, SMART, Muni Metro and cable cars, VTA light rail, ferries | **Timetable,** until the relay below is running |
| Oakland Airport shuttle | Timetable, always. Nobody publishes where it is |
| ACE, the airport AirTrain | Not on the map. 511.org gives out ACE's timetable only with a key |

The page says which is which wherever it matters: a train with a solid roof is reported live, a hollow roof runs by the timetable.

How close is the BART estimate? It was compared with BART's separate trip feed on an evening and a morning in December 2026, about 1,000 trains
each time. Half of the next arrivals were within 6 seconds and nine in ten within half a minute, where the timetable alone was off by about two
minutes. Half of the trains were drawn within 75 meters of where that feed puts them, nine in ten within 425.

Caltrain's own website shows live times too, but its terms of use forbid automated reading. The page leaves it alone.

## Turn on live Caltrain, SMART, Muni, VTA and ferries

They all report to 511.org, which gives out free keys. A key must not sit in a public page, so a small relay on Cloudflare (free) holds it.

1. Ask for a key at https://511.org/open-data/token, and read the agreement there. It could not be read while this was built.
2. Put the relay online, one of two ways:
   - **In the browser:** open https://deploy.workers.cloudflare.com/?url=https://github.com/PleaseRuiz/cesarruiz.github.io/tree/main/trains/relay
     and follow it. It copies the relay's folder into a new repository of yours. Then, in Cloudflare: your Worker, Settings, Variables and Secrets,
     add a **secret** named `KEY_511` holding the key.
   - **In a terminal:** in the folder `trains/relay`, run `npx wrangler deploy`, then `npx wrangler secret put KEY_511`.
3. Put the relay's address (it ends in `workers.dev`) in `RELAY` in `settings.js`.

Stay on Cloudflare's free plan: if the map ever gets very busy, the relay then pauses until the next day, and there is never a bill. With the
relay on, BART comes through it too, from BART's more exact trip feed.

Never put the key itself in this repository. The relay has run in Cloudflare's own runtime on a test machine with made-up reports, not yet on
Cloudflare or with 511's real ones. If something stays on "timetable" after this, 511's trip numbers probably differ from the timetable's.

## Keeping it current

Every Monday before dawn, GitHub fetches the railroads' new timetables, tries each one, and saves the good ones to `main`
(`.github/workflows/trains-timetables.yml`). One that looks wrong is left out, and GitHub sends a notice. One that has lost a line or many trains
is held back for a week, in case it was a mistake. One published ahead of its first day waits until then. To stop this: on GitHub, Actions,
"Weekly timetable refresh", the three dots, Disable workflow. To run it now: the same page, Run workflow.

GitHub switches such weekly jobs off after 60 days without any activity in the repository. One click on the same page turns it back on.

Without a refresh the map still runs: past the end of a timetable it repeats the last ordinary week, before its start it borrows the first,
and it says so. If the clock of a phone or computer is minutes off, the map notices from BART's board and goes by the right time.

## What is where

| | |
|---|---|
| `index.html`, `style.css`, `app.js`, `ui/` | the page and its panels |
| `map/` | the map: scenery, tracks, trains, landmarks, the camera that rides along |
| `lib/` | timetables, live reports, trip planner, search. No drawing, all tested |
| `settings.js` | addresses of the live feeds and the relay |
| `data/` | timetables, one file per railroad, made by `tools/build_timetable.py` |
| `scenery/` | relief, night lights, heights, streets and buildings, made by `tools/build_relief.py` and `tools/build_detail.py` |
| `relay/` | the small Cloudflare program that holds the 511.org key |
| `vendor/` | MapLibre GL JS 5.24.1 and the Barlow typeface, with their licenses |
| `sw.js`, `manifest.webmanifest`, `icons/` | lets a phone keep the map for offline use and put it on the home screen |

No build step: the files are the site. To look at it on your own computer, run `python3 -m http.server` in the repository's folder and open
http://localhost:8000/trains/. Tests: `node --test trains/test/*.test.js`, and `python3 -I trains/test/refresh.py` for the weekly refresh.
The first of these also opens the page in Chrome, where there is one, and tries it out.

## Credits

The full list is in the page under "About this map". Timetables come from the railroads and ferry companies. The map is built from OpenStreetMap
and Overture Maps (© OpenStreetMap contributors) with heights from USGS and NOAA. Not an official map of any of them.
