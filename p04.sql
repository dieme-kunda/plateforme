-- =====================================================================================================================
--  DIÉMÉ KUNDA : bureau_releve_corr.sql (31/12/2026) — M-1 de VERIF-ETAPE5 : un bénévole SUSPENDU ne prend plus de créneau (et
--  n'entre donc plus dans le canal de l'équipe) ; il n'est plus proposé ni affecté. Une seule fonction : _benev_peut_tenir, qui sert à
--  prendre_creneau, affecter_benevole, benevoles_disponibles, planning_benevoles, evenements_a_staffer, enregistrer_poste_benevole et
--  designer_responsable_equipe. À placer juste après bureau_releve dans le paquet 5. Rejouable, gardé (md5). Retour :
--  bureau_releve_corr.retour_arriere.sql. Tests : bureau_releve_corr_tests.sql.
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';
do $g$ declare h text; begin
  h := coalesce(md5(pg_get_functiondef(to_regprocedure('public._benev_peut_tenir(uuid)'))), 'absente');
  if h not in ('fd205d07edf330768ac3572d96bb7176', '3425d82d5da8e0bb5f8af7a2cf96f3c0') then raise exception 'bureau_releve_corr : _benev_peut_tenir n''est pas la version attendue (md5 %). Rien n''est appliqué.', h; end if;
  if md5(pg_get_functiondef('public._profil_actif(uuid)'::regprocedure)) <> '9f95ef11f6498c8ce4c652970c545d83' then raise exception 'bureau_releve_corr : _profil_actif a changé. Rien n''est appliqué.'; end if;
end $g$;

CREATE OR REPLACE FUNCTION public._benev_peut_tenir(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- bureau_releve_corr (M-1 de VERIF-ETAPE5) : un compte suspendu, sorti, décédé ou effacé ne tient plus de poste (règle « compte actif » de 6c)
  select p is not null and not est_mineur(p) and _profil_actif(p) and exists (select 1 from profils x where x.id = p and x.charte_signee_le is not null
           and x.decede_le is null and x.efface_le is null and x.sortie_le is null
           and (coalesce(x.benevole, false) or x.role in ('gouvernement','admin') or x.fonction_bureau is not null
                or exists (select 1 from pole_membres m where m.profil_id = x.id and m.fonction <> 'jeune_releve')))
$function$;

do $f$ begin
  if md5(pg_get_functiondef('public._benev_peut_tenir(uuid)'::regprocedure)) <> '3425d82d5da8e0bb5f8af7a2cf96f3c0' then raise exception 'bureau_releve_corr : écriture inattendue : annulé.'; end if;
  raise notice 'bureau_releve_corr : appliqué (compte actif pour tenir un poste de bénévole).';
end $f$;
commit;
