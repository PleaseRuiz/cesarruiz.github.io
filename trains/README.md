# Bay Area trains

Every BART, Caltrain and SMART train on a 3D map of the Bay, at cesarruiz.com/trains/ once this is on `main`.
Inspired by Subwaze (subwaze.io), which does this for the New York subway. No code or artwork is taken from it.

## What is live

- **BART: live now.** The page reads BART's open departures board every 30 seconds, matches each departure to a timetabled
  train, and places that train by how late it is. BART does not publish train positions, so these are estimates.
- **Caltrain and SMART: on the timetable until the relay is running.** Their live positions come from 511.org, which needs a
  private key. The relay keeps that key off the page.
- The Oakland Airport shuttle has no live report and always follows its timetable.

## Turn on live Caltrain and SMART

1. Get a free key at https://511.org/open-data/token
2. In a free Cloudflare account, create a Worker and paste in `tools/relay-worker.js`.
3. In the Worker's settings, add a secret named `KEY_511` holding the key. Never put the key in this repository.
4. Put the Worker's address in `RELAY` in `config.js`.

The position reader has been tested with made-up reports only, not with 511's real feed. If trains stay on "timetable" after
this, 511's train numbers probably differ from the timetable's.

## Keep the timetables current

SMART's timetable file ends 10 January 2027, Caltrain's 31 January 2027, BART's 8 August 2027. After that the page repeats the
last matching weekday and says "old timetable". `tools/build_timetable.py` lists where to download new ones and how to rebuild.

## Credits

Terrain from AWS Terrain Tiles; water from Overture Maps, (c) OpenStreetMap contributors; map drawing by MapLibre (`vendor/`).
