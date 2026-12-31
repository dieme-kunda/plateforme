#!/bin/bash
# Bac à sable du lot moteur-front : PostgREST 54771 + passerelle 3471, base mf_bac (copie de bac_inst_integ_30_12). Mes processus seulement.
set -e
B=/home/claude/acteurs/CAMPAGNE-PARCOURS/bac; R=/var/tmp/mf; mkdir -p $R/run $R/logs
source $B/cles.env
DB=${MF_DB:-mf_bac}
sed -e "s#/bac?host=#/$DB?host=#" -e "s/server-port = 54371/server-port = 54771/" $B/postgrest.conf > $R/postgrest.actif.conf
setsid nohup /var/tmp/bac/bin/postgrest $R/postgrest.actif.conf > $R/logs/postgrest.log 2>&1 < /dev/null & echo $! > $R/run/postgrest.pid
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:54771/ && break; sleep 0.5; done
cd $B/outils
env BAC_PORT=3471 BAC_DB=$DB BAC_PGRST_PORT=54771 BAC_FRONT=/home/claude/wt-moteur-front BAC_ANON_KEY=$BAC_ANON_KEY BAC_SANS_FRONT=0 \
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3471 NEXT_PUBLIC_SUPABASE_ANON_KEY=$BAC_ANON_KEY NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3471 \
  SUPABASE_SERVICE_ROLE_KEY=$BAC_SERVICE_KEY PUSH_SECRET=jeton-bac-local BREVO_API_KEY=bac-faux RESEND_API_KEY=bac-faux \
  HELLOASSO_CLIENT_ID=bac-faux HELLOASSO_CLIENT_SECRET=bac-faux HELLOASSO_ORG_SLUG=bac-a-sable HELLOASSO_SANDBOX=1 HELLOASSO_RAPPROCHEMENT_SECRET=bac-faux \
  COURRIER_WEBHOOK_SECRET=bac-faux FT_CLIENT_ID=bac-faux FT_CLIENT_SECRET=bac-faux LBA_API_KEY=bac-faux NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
  setsid nohup node --max-old-space-size=900 -r ./neutralise.js passerelle.js > $R/logs/passerelle.log 2>&1 < /dev/null & echo $! > $R/run/passerelle.pid
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3471/__bac/sante && break; sleep 1; done
echo "passerelle : $(curl -s http://127.0.0.1:3471/__bac/sante)"
