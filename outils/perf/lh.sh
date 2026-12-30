#!/bin/bash
# lh.sh <port> <chemin> <etiquette> <profil: 4g|3g>  → Lighthouse mobile connecté en P43 (cookie de session du bac)
PORT=$1; CHEMIN=$2; ETIQ=$3; PROF=$4
SES=$(curl -s "http://127.0.0.1:$PORT/__bac/jeton?code=P43")
COOKIE="sb-127-auth-token=base64-$(printf '%s' "$SES" | base64 -w0 | tr '+/' '-_' | tr -d '=')"
printf '{"Cookie":"%s"}' "$COOKIE" > /var/tmp/perf/lh-entetes.json
T=""; [ "$PROF" = "3g" ] && T="--throttling.rttMs=300 --throttling.throughputKbps=700 --throttling.cpuSlowdownMultiplier=4"
CHROME_PATH=/usr/bin/google-chrome /var/tmp/perf/npm/node_modules/.bin/lighthouse "http://127.0.0.1:$PORT$CHEMIN" --quiet --only-categories=performance \
  --extra-headers=/var/tmp/perf/lh-entetes.json $T --chrome-flags="--headless=new --no-sandbox --disable-dev-shm-usage" \
  --output=json --output-path=/var/tmp/perf/lh-$ETIQ-$PROF.json
node -e 'const r=require(process.argv[1]); const a=r.audits; const f=(k)=>a[k]&&a[k].displayValue; console.log(process.argv[2], "score", Math.round(r.categories.performance.score*100), "FCP", f("first-contentful-paint"), "LCP", f("largest-contentful-paint"), "TBT", f("total-blocking-time"), "SI", f("speed-index"), "poids", f("total-byte-weight"), "requêtes", a["network-requests"].details.items.length, "JS", Math.round(a["network-requests"].details.items.filter(i=>i.resourceType==="Script").reduce((s,i)=>s+i.transferSize,0)/1024)+" Ko")' /var/tmp/perf/lh-$ETIQ-$PROF.json "$ETIQ $PROF $CHEMIN"
