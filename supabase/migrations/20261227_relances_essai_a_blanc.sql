-- =====================================================================
--  DIÉMÉ KUNDA : ESSAI À BLANC des relances automatiques (dk-relances)
--  Montre ce que relancer_dossiers() enverrait MAINTENANT : une ligne « (résumé) » puis une ligne par notification
--  (destinataire, type, titre, texte, priorité, sensible, clé). N'ENVOIE RIEN et NE MODIFIE RIEN : tout se passe dans
--  un sous-bloc annulé, et la transaction ci-dessous est en plus annulée (rollback).
--  À lancer dans l'éditeur SQL de Supabase (rôle postgres), après saisie_listes_v2.sql puis parcours_reponse_v2.sql,
--  de préférence tout de suite après l'application (le premier passage réel a lieu à la prochaine « h 07 », entre 8 h et
--  19 h heure de Paris). Si les relances n'étaient pas encore activées, l'essai simule l'activation à l'instant.
--  Résultat attendu au premier passage (départ doux) : 0 relance d'équipe, 0 rappel famille, 0 tâche interne ;
--  seulement « N contenu(s) à revoir » pour les directions de pôle (rappel hebdomadaire).
--  Si le résultat ne convient pas : select cron.unschedule(jobid) from cron.job where jobname = 'dk-relances';
-- =====================================================================
begin;
select * from public.relances_a_blanc();
rollback;

-- Contrôles (lecture seule) :
-- select jobname, schedule, command from cron.job order by jobname;      -- dk-menage-cron, dk-notifier, dk-relances
-- select valeur from public.reglages where cle = 'relances_depart';      -- instant de l'activation
-- select now() at time zone 'Europe/Paris' as heure_paris;                -- la tâche ne passe qu'entre 8 h et 19 h 07
