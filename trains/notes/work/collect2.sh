#!/bin/bash
# Record Caltrain's public GPS and prediction files (every 30 s) and the open Amtrak feed (every 2 min).
cd /tmp/claude-0/s/943567885707/scratchpad
end=$((SECONDS+${1:-3000})); i=0
while [ $SECONDS -lt $end ]; do
  t=$(date +%s)
  curl -sS -m 12 -o samples_ct/$t.vp.json https://www.caltrain.com/files/rt/vehiclepositions/CT.json 2>/dev/null &
  curl -sS -m 12 -o samples_ct/$t.tu.json https://www.caltrain.com/files/rt/tripupdates/CT.json 2>/dev/null &
  if [ $((i%2)) = 0 ]; then for s in san_francisco place_MLBR hillsdale redwood_city palo_alto mountain_view sj_diridon tamien; do curl -sS -m 12 -o samples_ct/$t.$s.json https://www.caltrain.com/gtfs/stops/$s/predictions 2>/dev/null & done; fi
  if [ $((i%4)) = 0 ]; then curl -sS -m 25 --compressed -o samples_amt/$t.json https://api-v3.amtraker.com/v3/trains 2>/dev/null & fi
  wait; i=$((i+1))
  n=$(( 30 - ($(date +%s) - t) )); [ $n -gt 0 ] && sleep $n
done
echo "done: $(ls samples_ct/*.vp.json | wc -l) Caltrain, $(ls samples_amt/*.json | wc -l) Amtrak"
