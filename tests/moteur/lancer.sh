#!/bin/bash
# Lancer les parcours d'écran du moteur (famille et équipe), au bac à sable seulement.
#   bash tests/moteur/lancer.sh base        # (re)construit la base mf_moteur : production + chaîne + moteur (M1a, M0, données, M1)
#   bash tests/moteur/lancer.sh front       # compile ce worktree pour la passerelle 3471 (passe par lourd.sh)
#   bash tests/moteur/lancer.sh vraie       # parcours sur la VRAIE base du moteur, en 390 puis 1440
#   bash tests/moteur/lancer.sh faux        # parcours complets avec le faux moteur isolé (base mf_bac), en 390 et 1440
#   bash tests/moteur/lancer.sh arreter     # arrête la passerelle et PostgREST du lot (rien d'autre)
# Ports : passerelle 3471, PostgREST 54771 (vérifier qu'ils sont libres). Captures : CAMPAGNE-PARCOURS/captures/moteur-front/.
set -e
ICI=$(cd "$(dirname "$0")/../.." && pwd); B=/home/claude/acteurs/CAMPAGNE-PARCOURS/bac; R=/var/tmp/mf; M=/home/claude/plateforme-migrations
H="-h /var/tmp/bac/sock -p 5970"
# un port tout juste libéré par l'arrêt du lot peut mettre quelques secondes à se fermer
libre() { for i in 1 2 3 4 5 6 7 8 9 10; do (exec 3<>/dev/tcp/127.0.0.1/$1) 2>/dev/null || return 0; sleep 1; done; echo "Port $1 occupé : arrêtez d'abord ce qui l'utilise." >&2; exit 1; }
case "$1" in
  base)
    mkdir -p $R/logs; chown postgres $R/logs; chmod 755 $R
    sed 's#/var/tmp/ms/logs/#/var/tmp/mf/logs/#' /var/tmp/ms/scripts/base.sh > $R/base.sh
    su postgres -s /bin/bash -c "bash $R/base.sh mf_moteur"
    for f in moteur_m1a.c859d3ef.sql moteur_m0.d7414865.sql moteur_m1_donnees_test.1574fbcf.sql moteur_m1.1ec72d5a.sql; do
      su postgres -s /bin/bash -c "psql $H -d mf_moteur -v ON_ERROR_STOP=1 -f $M/$f" 2>&1 | grep -E "NOTICE|ERROR" | tail -2
    done ;;
  front)
    source $B/cles.env; cd "$ICI"; [ -e node_modules ] || ln -s /home/claude/wt-L2/node_modules node_modules; rm -rf .next
    env NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3471 NEXT_PUBLIC_SUPABASE_ANON_KEY=$BAC_ANON_KEY NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3471 \
      VERCEL_GIT_COMMIT_SHA=$(git rev-parse --short HEAD) NEXT_TELEMETRY_DISABLED=1 bash $B/lourd.sh npx next build ;;
  vraie|faux)
    [ "$1" = vraie ] && DB=mf_moteur || DB=mf_bac
    if [ "$DB" = mf_bac ] && ! su postgres -s /bin/bash -c "psql $H -lqt" | cut -d'|' -f1 | grep -qw mf_bac; then su postgres -s /bin/bash -c "createdb $H -T bac_inst_integ_30_12 mf_bac"; fi
    [ -f $R/run/passerelle.pid ] && bash "$ICI/tests/moteur/bac-arreter.sh" >/dev/null; libre 3471; libre 54771
    MF_DB=$DB bash "$ICI/tests/moteur/bac-demarrer.sh"; cd "$ICI"
    if [ "$1" = vraie ]; then MF_LARGEUR=390 node tests/moteur/parcours-vrai.cjs; MF_LARGEUR=1440 node tests/moteur/parcours-vrai.cjs
    else node tests/moteur/parcours.cjs; fi ;;
  arreter) bash "$ICI/tests/moteur/bac-arreter.sh" ;;
  *) sed -n 2,8p "$0" ;;
esac
