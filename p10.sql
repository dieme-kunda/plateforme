-- garde_mineur_aide.sql (30/12/2026) : proposer_mon_aide refuse toute personne mineure (est_mineur : même règle d'âge que
-- messagerie_v6 ; une fiche sans date de naissance n'est pas comptée mineure, comme partout ailleurs).
-- Fichier séparé (activites.sql et communication.sql restent figés). Base : définition de bac / bac_inst_integ_30_12
-- (md5 5e154d969843442139ae71e9e764d261), recopiée à l'identique, plus le seul contrôle d'âge : rien d'autre ne change.
-- Rejouable (déjà appliqué : rien ne change) ; une autre définition ARRÊTE tout. Retour : garde_mineur_aide.retour_arriere.sql.
begin;
do $g$ declare d text := pg_get_functiondef('public.proposer_mon_aide(text,text,text)'::regprocedure); begin
  if d not like '%(garde_mineur_aide%' and md5(d) <> '5e154d969843442139ae71e9e764d261' then
    raise exception 'garde_mineur_aide : proposer_mon_aide a une définition inattendue (md5 %) : rien n''est appliqué.', md5(d);
  end if;
end $g$;
CREATE OR REPLACE FUNCTION public.proposer_mon_aide(p_pole text DEFAULT NULL::text, p_poste text DEFAULT NULL::text, p_mot text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (garde_mineur_aide, 30/12) une personne mineure ne propose pas son aide (bénévole, poste, équipe) : même règle d'âge que messagerie_v6 (est_mineur)
declare v_mot text := _org_nettoyer(p_mot, 500); raison text; v_id uuid; v_pole text; dest uuid[];
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  if est_mineur(auth.uid()) then
    raise exception 'Proposer ton aide (bénévole, poste, équipe d’un pôle) est réservé aux adultes. Tu peux participer aux activités, et en parler à ton responsable de pôle ou à tes parents.' using errcode = '42501';
  end if;
  if p_pole is not null and not exists (select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  if coalesce(p_poste, '') not in ('', 'responsable', 'adjoint', 'equipe', 'benevole', 'president', 'vice_president', 'secretaire', 'tresorier') then raise exception 'Poste inconnu.'; end if;
  raison := _org_texte_refus(v_mot);
  if raison is not null then raise exception '%', raison; end if;
  if (select count(*) from organigramme_aides where profil_id = auth.uid() and traite_le is null) >= 3 then
    raise exception 'Vous avez déjà trois propositions en cours : le secrétariat vous répond bientôt.';
  end if;
  insert into organigramme_aides (profil_id, pole_id, poste, mot) values (auth.uid(), p_pole, nullif(p_poste, ''), v_mot) returning id into v_id;
  select nom into v_pole from poles where id = p_pole;
  dest := array(select id from profils where fonction_bureau in ('secretaire','secretaire_adjoint','president') and _profil_actif(id)
                union select m.profil_id from pole_membres m where m.pole_id = p_pole and m.fonction in ('responsable','adjoint') and _profil_actif(m.profil_id));
  perform notifier(dest, 'organigramme.aide', 'Un membre propose son aide',
                   nom_affiche(auth.uid()) || ' propose son aide' || coalesce(' au pôle ' || v_pole, ' à la maison') || '.',
                   '/admin#organigramme/aides', 'org-aide:' || v_id, 1::smallint, false);
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;
revoke all on function public.proposer_mon_aide(text,text,text) from public, anon;
grant execute on function public.proposer_mon_aide(text,text,text) to authenticated, service_role;
commit;
