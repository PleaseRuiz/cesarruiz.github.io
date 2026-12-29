# Where the train map stands

Working notes for whoever picks this up. Delete this `notes` folder before the branch is merged. Design and contracts of the parts: `SPEC.md` beside this.

**Done.** Version 2 is the page on this branch: seven railroads (BART, Caltrain, SMART, Capitol Corridor and Amtrak, Muni, VTA, ferries), live BART and Amtrak,
3D trains and landmarks, riding along, trip planner, any day forward and back, links to share, offline copy, weekly timetable refresh, a relay for 511.org.
Reviewed part by part by separate helpers whose findings a second helper tried to disprove (`review.js`); what was confirmed is fixed.

**Newest work (28 December 2026):** Amtrak trains move on between two reports at the speed they last had, wait where they stand until a report says otherwise, and
arrive once; rides show sleepers, platforms and Caltrain's overhead line; hops in the railroads' own track files are straightened, so no train is drawn folded at a
stop; where the timetable gives one time for a stop, the train comes in a little earlier and stands; a tower between the camera and the ridden train turns to glass;
a Ride button in the phone's dock; the phone's opening picture shows the whole network; a 27-minute visit with recorded reports ran without an error and with steady
memory. A film of the page (40 seconds) went to the owner in the chat; it was recorded picture by picture. The sixteenth check found trains that hopped off their painted
line at San Jose, Benicia and the airport junction, platforms on top of neighbouring lines, two station marks in the wrong place, and words broken on narrow
phones: all fixed, with tests. Its last stage (a helper that tries the findings again) was stopped to stay inside the usage limit; the findings were tried again by hand.
A seventeenth check of those fixes (28 December, evening) found five smaller faults, all fixed and tried again in the page: marks at the Ferry Building and the Cable Car
Museum, an Amtrak trip that ends early, the map's tilt after a ride, a paused ride that never stopped drawing, and one leftover word. Added since: the clock says "Live" only while a railroad reports live, a phone's screen stays on during a ride, and iPhones
from before iOS 16.4 can run the page (without streets; two search patterns used to stop it there). The site was built with GitHub's own page builder (the `github-pages` gem,
`bundle exec jekyll build`, LANG=C.UTF-8): every file comes out unchanged.

**Next step:** let the page run for an hour or two with the real live servers and read the log (`work/live.cjs`, its first lines say how). The first 6 minutes, on
28 December from 6:29 PM, were clean: 51 of 53 BART trains and 5 of 6 Amtrak trains live, no error, no failed request, steady memory. Apart from that nothing is half done. The page is ready for the owner to look at on a real phone. Another run needs a wish of the owner's or one of the points below; more
checks of the same page find less and less.

**Check it:** `node --test trains/test/*.test.js` (one file opens the page in a real Chrome) and `python3 -I trains/test/refresh.py`. GitHub runs both on every push to
the pull request. `work/wk.cjs` drives WebKitGTK, the engine of Safari (`apt-get install webkit2gtk-driver`), and `work/srv.cjs` serves the page with recorded
feeds; the recordings themselves were in a scratch folder and may be gone.

**Waits for the owner**
- The free 511.org key and the relay (README, "Turn on live Caltrain"): live Caltrain, SMART, Muni, VTA and ferries, and ACE's timetable.
- Merging the pull request: squash it, and delete `trains/notes` first. That publishes the page and starts the weekly refresh.
- Hosts this environment does not reach: `acerail.com` (ACE has its own timetable file with its own terms: read them first), `www.transit.land` and
  `mobilitydatabase.org` (where the two ferry companies' own live feeds are described), `api.weather.gov` (an idea: the bay's real fog from the cloud heights that
  airports report; free, no key).
- The private preview (an artifact, slug `276d2521-5ea4-4aed-bfe6-0b1ef9eb447f`) still shows version 1. `node trains/notes/work/preview.mjs OUT` builds version 2 for
  it and lists the three calls that publish it (read its first lines). Tried in a sandboxed frame with the rules of such a page: no errors, everything by the timetable,
  because other hosts are blocked there. Whether the server takes `.pack` files is not known. Publish it only at the owner's word.

**Known and left alone**
- Faint darker stains along some shores by day come from the relief picture (`tools/build_relief.py`), only visible very close.
- Gold Runner trains at Sacramento stand where their own track file ends, about 200 metres from the station's mark. Coast Starlight trains at San Jose stand 157 metres
  from the mark, which lies where the 14 Capitol Corridor trains stop.
- Amtrak trains are still moved back, at worst by some kilometres, when a report says that they are later than expected.
- SMART's own timetable file has weekday trains on 1 January 2027: it names New Year's Eve as a holiday and says nothing of the day after. All other counts for
  27 December to 4 January agree with the railroads' files, counted separately.
- One uncaught error inside MapLibre when the mouse leaves the map while the graphics card is away.
- Never tried: a real iPhone or Android phone, real frame rates and battery, a screen reader, the published address, the relay with a real key.

**Rules that held for every run:** the usage limit is set by the owner's message for each run; push only to this branch; no merge, no deploy, no preview update, no new
pull request. **Caltrain's website is off limits** (its terms forbid automated reading; `credits.md`). At most three helpers at a time.
