#!/bin/bash
# Record the open Amtrak feed (every 2 min).
cd /tmp/claude-0/s/943567885707/scratchpad
end=$((SECONDS+${1:-3000})); i=0
while [ $SECONDS -lt $end ]; do
  t=$(date +%s)
  if [ $((i%4)) = 0 ]; then curl -sS -m 25 --compressed -o samples_amt/$t.json https://api-v3.amtraker.com/v3/trains 2>/dev/null & fi
  wait; i=$((i+1))
  n=$(( 30 - ($(date +%s) - t) )); [ $n -gt 0 ] && sleep $n
done
echo "done: $(ls samples_amt/*.json | wc -l)"
