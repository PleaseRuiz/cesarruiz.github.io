#!/bin/bash
# Record BART's public departures board and trip feed together, every 15 seconds.
cd /tmp/claude-0/s/943567885707/scratchpad/samples
end=$((SECONDS+${1:-3000}))
while [ $SECONDS -lt $end ]; do
  t=$(date +%s)
  curl -sS -m 12 -o $t.etd.json "https://api.bart.gov/api/etd.aspx?cmd=etd&orig=ALL&key=MW9S-E7SL-26DU-VV8V&json=y" 2>/dev/null &
  curl -sS -m 12 -o $t.rt.pb https://api.bart.gov/gtfsrt/tripupdate.aspx 2>/dev/null &
  wait
  n=$(( 15 - ($(date +%s) - t) )); [ $n -gt 0 ] && sleep $n
done
echo "done: $(ls *.etd.json | wc -l) pairs"
