-- =====================================================================================================================
--  DIÉMÉ KUNDA : communication_garde_retour.sql (30/12/2026) — garde du retour arrière de communication.sql, sans réécrire
--  communication.sql (26cad85f) ni communication.retour_arriere.sql (db3c7e56), en cours de re-vérification.
--  Défaut (REVERIF-FROMAGER-UX §5, point 7) : défaire communication.sql pendant qu'ux_rapide est en place remet taches_communication
--  (4ad474e3) et _une_active (c672000d) d'origine, qui n'excluent pas les réunions réservées : la « Réunion du gouvernement »
--  réapparaît dans la Diffusion. Règle : défaire ux_rapide AVANT communication (ORDRE-RETOURS.md).
--  Pourquoi un déclencheur : un fichier à part ne peut pas ajouter une ligne au script de retour. Il installe donc une garde que ce
--  script rencontre forcément : communication.retour_arriere.sql exécute toujours, APRÈS avoir remis les fonctions d'origine et AVANT
--  de supprimer ses colonnes, « update public.diffusion_messages … where statut = 'programme' » (ligne 663 de db3c7e56). Un
--  déclencheur PAR INSTRUCTION (il se déclenche même si aucune ligne n'est touchée) sur diffusion_messages refuse alors, avec un
--  message clair, si ux_rapide est en place ; le retour étant une seule transaction, rien n'est défait.
--  Il ne se déclenche que dans cet état précis, impossible en fonctionnement normal : ux_rapide en place, taches_communication ET
--  _une_active revenues à l'origine, et les colonnes de communication (programme_le) encore là. Hors de cet état : sans effet.
--  À REVÉRIFIER si communication.retour_arriere.sql change (l'instruction de la ligne 663 doit rester après la remise des fonctions).
--  Rejouable, gardé (md5). Retour : communication_garde_retour.retour_arriere.sql. Tests : communication_garde_retour_tests.sh.
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';

do $garde$
begin
  if to_regprocedure('public._comm_garde_retour()') is not null
     and md5(pg_get_functiondef(to_regprocedure('public._comm_garde_retour()'))) <> 'da880edd94800042a06386c87d0d3b5d' then
    raise exception 'communication_garde_retour : _comm_garde_retour existe dans une autre version. Rien n''est appliqué.';
  end if;
end $garde$;

CREATE OR REPLACE FUNCTION public._comm_garde_retour()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if to_regclass('public._ux_rapide_sauvegarde') is null then return null; end if;                 -- ux_rapide pas en place
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'diffusion_messages'
                   and column_name = 'programme_le') then return null; end if;                    -- communication déjà défait
  if md5(pg_get_functiondef('public.taches_communication()'::regprocedure)) = '4ad474e308c854b015d4bfe8b8195ccb'
     and md5(pg_get_functiondef('public._une_active(accueil_une)'::regprocedure)) = 'c672000db481c90e6660b6feb95b91f5' then
    raise exception 'communication (retour arrière) : ux_rapide est en place. Défaites ux_rapide d''abord (ux_rapide.retour_arriere.sql), puis communication.retour_arriere.sql. Rien n''est défait.'
      using errcode = '55000', hint = 'Ordre des retours : plateforme-migrations/ORDRE-RETOURS.md';
  end if;
  return null;
end $function$;
revoke all on function public._comm_garde_retour() from public, anon, authenticated;

drop trigger if exists aa_comm_garde_retour on public.diffusion_messages;
create trigger aa_comm_garde_retour before update on public.diffusion_messages
  for each statement execute function public._comm_garde_retour();

do $fin$
begin
  if md5(pg_get_functiondef('public._comm_garde_retour()'::regprocedure)) <> 'da880edd94800042a06386c87d0d3b5d' then
    raise exception 'communication_garde_retour : fonction écrite dans une version inattendue : annulé.';
  end if;
  raise notice 'communication_garde_retour : en place (le retour de communication refusera tant qu''ux_rapide est en place).';
end $fin$;
commit;
