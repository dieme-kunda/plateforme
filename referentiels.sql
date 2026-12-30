-- =====================================================================
--  DIÉMÉ KUNDA : référentiels de saisie — liste « formation » (études, filières, diplômes) dans ref_valeurs
--  Fichier : referentiels.sql   (NON APPLIQUÉ EN PRODUCTION — à relire puis appliquer par le bureau technique)
--  Prérequis : saisie_listes_v2.sql (table ref_valeurs, fonctions village_cle, est_gouvernement, est_secretariat).
--
--  Pourquoi si peu de SQL : les grands référentiels ne sont PAS copiés dans la base.
--   - Métiers (ROME 4.0, ~14 300 appellations) : fichier lib/referentiels/donnees/metiers.json, reconstruit par
--     outils/referentiels/importer-rome.mjs, cherché par la route serveur /api/referentiels.
--   - Adresses, communes, écoles, collèges, lycées, supérieur, formations Parcoursup : services publics interrogés
--     par la même route (toujours à jour, rien à importer).
--   - Sénégal, Gambie, Guinée-Bissau, liste de départ des formations : fichiers lib/referentiels/*.ts.
--  La base garde seulement ce que la famille ajoute hors liste et que le bureau valide (ref_valeurs), comme pour
--  les métiers et les écoles. Cette migration ajoute la liste « formation » à ces listes qui apprennent.
--
--  Sécurité : RLS déjà active sur ref_valeurs (lecture : membres connectés, valeurs validées ou les siennes ;
--  écriture : bureau) ; aucun droit pour anon. Rejouable sans effet de bord.
-- =====================================================================
begin;

alter table ref_valeurs enable row level security;
revoke all on ref_valeurs from anon;

alter table ref_valeurs drop constraint if exists ref_valeurs_liste_check;
alter table ref_valeurs add constraint ref_valeurs_liste_check
  check (liste in ('bailleur','structure','metier','ecole','formation','hopital','service_exterieur','lieu_activite','fournisseur','autre'));

-- Identique à saisie_listes_v2.sql, avec « formation » dans les listes acceptées.
create or replace function noter_valeur(p_liste text, p_libelle text, p_detail text default null)
returns bigint language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c text := village_cle(p_libelle); v bigint;
begin
  if auth.uid() is null or c is null or char_length(btrim(coalesce(p_libelle, ''))) not between 2 and 160 then return null; end if;
  if p_liste not in ('bailleur','structure','metier','ecole','formation','hopital','service_exterieur','lieu_activite','fournisseur','autre') then return null; end if;
  select id into v from ref_valeurs where liste = p_liste and (cle = c or exists (select 1 from unnest(alias) a where village_cle(a) = c));
  if v is not null then update ref_valeurs set nb = nb + 1 where id = v; return v; end if;
  if not (est_gouvernement() or est_secretariat())
     and (select count(*) from ref_valeurs where propose_par = auth.uid() and not valide and cree_le > now() - interval '1 day') >= 30 then
    return null;
  end if;
  insert into ref_valeurs (liste, libelle, cle, detail, propose_par, valide)
    values (p_liste, left(btrim(p_libelle), 160), c, nullif(left(btrim(coalesce(p_detail, '')), 120), ''), auth.uid(),
            est_gouvernement() or est_secretariat())
    on conflict (liste, cle) do update set nb = ref_valeurs.nb + 1 returning id into v;
  return v;
end $$;

revoke all on function noter_valeur(text, text, text) from public, anon;
grant execute on function noter_valeur(text, text, text) to authenticated;

commit;

-- Retour arrière (si besoin) : remettre la contrainte et noter_valeur de saisie_listes_v2.sql
-- (supprimer d'abord les lignes liste = 'formation' : delete from ref_valeurs where liste = 'formation';).
