import fs from 'node:fs'; const R='/home/user/cesarruiz.github.io/trains/'; const E=await import(R+'lib/engine.js'); const T=await import(R+'lib/time.js');
for(const k of ['bart','caltrain','smart','amtrak','muni','vta','ferry']){const s=E.system({key:k},JSON.parse(fs.readFileSync(R+`data/${k}.json`)));let o=k.padEnd(9);
 for(const iso of ['2026-12-24T16:30:00Z','2026-12-24T21:00:00Z','2026-12-25T01:30:00Z','2026-12-25T09:00:00Z','2026-12-25T20:00:00Z','2027-01-14T16:30:00Z','2027-01-20T16:30:00Z']){const t=Date.parse(iso)/1000;const a=performance.now();const w=E.out(E.runsOn(s,t),t);o+=` ${T.date(t).slice(5)} ${T.clock(t)}: ${w.length}${E.stale(s,t)?'(old)':''} |`}
 console.log(o)}
