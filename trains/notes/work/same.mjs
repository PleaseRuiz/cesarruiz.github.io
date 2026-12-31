// The new engine against the page's old code: same trains out, same places, same departures, at many moments.
import fs from 'node:fs'; import vm from 'node:vm';
const R='/home/user/cesarruiz.github.io/trains/';
const E=await import(R+'lib/engine.js');
const src=fs.readFileSync(R+'app.js','utf8'); const a=src.indexOf('// --- time'), b=src.indexOf('function relist()');
const ctx={Intl,Date,Math,Object,Map,Array,String,console,out:{}}; vm.createContext(ctx);
vm.runInContext(src.slice(a,b).replace(/^const |^let /gm,'var ')+';out={runsOn,plan,where,measure,serviceDay}',ctx); const O=ctx.out;
const old=JSON.parse(fs.readFileSync(R+'timetable.json')); let n=0,bad=0,worst=0;
for(const g of old){ g.shapes=g.shapes.map(O.measure); g.last=Object.values(g.services).flatMap(s=>[s.end,...s.add]).sort().at(-1);
  const s=E.system({key:g.key},JSON.parse(fs.readFileSync(R+`data/${g.key}.json`)));
  for(const iso of ['2026-12-24T20:10:00Z','2026-12-25T20:00:00Z','2026-12-26T09:20:00Z','2027-01-09T22:00:00Z','2027-01-12T16:00:00Z','2027-03-14T18:00:00Z','2026-12-24T11:30:00Z','2027-09-07T17:00:00Z']){
    const t=Date.parse(iso)/1000, o=O.runsOn(g,t).map(O.plan).filter(r=>r.D[0]-60<t&&t<r.A.at(-1)+40), w=E.out(E.runsOn(s,t),t);
    const m=new Map(w.map(r=>[r.trip[0]+r.ymd,r])); if(o.length!==w.length){bad++;console.log(g.key,iso,'old',o.length,'new',w.length)}
    for(const r of o){const q=m.get(r.trip[0]+r.ymd);n++; if(!q){bad++;continue} const d=Math.abs(O.where(r,t)-r.pat.d[0]-(E.where(q,t)-q.pat.d[0]));worst=Math.max(worst,d); if(d>60)bad++}
    if(iso.startsWith('2027-09'))console.log(g.key,'after expiry: stale',E.stale(s,t),'trains',w.length);
  }}
console.log('compared',n,'trains; mismatches',bad,'; largest difference along the track',worst.toFixed(1),'m');
