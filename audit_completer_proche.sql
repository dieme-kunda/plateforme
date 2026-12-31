-- =====================================================================================================================
--  DIÉMÉ KUNDA : audit_completer_proche.sql (version fix_proche_6b, 31/12/2026) — LECTURE SEULE (une seule requête SELECT).
--  Version 6b (M4 de VERIF-FIX-PROCHE-6) : ajoute la visibilité, la photo, les accords et les bascules de décès ; les liens et les
--  foyers créés, changés ou retirés par des comptes du bureau ou par quelqu'un qui n'est à aucun bout ; les réunions de fiches ; et
--  ne compte plus comme « parent » un lien de parent que l'auteur s'est posé lui-même depuis le 18/12 (greffe B3).
--  But : savoir si la faille P13 (fix_proche_6) a déjà servi. Depuis le 18/12/2026 : toute modification du prénom, du sexe, de la
--  date ou de l'année de naissance (ou de « mineur ») d'une fiche, faite par quelqu'un qui n'est ni la personne elle-même, ni son
--  parent ou tuteur, ni son foyer.
--  Source : la table journal (déclencheur journal_personnes : une ligne par modification, auteur = compte connecté, liste des
--  colonnes changées ; les valeurs ne sont PAS gardées). Le résultat ne contient que des comptes et des identifiants techniques :
--  aucun prénom, aucun nom, aucun texte saisi.
--  Limites (à lire avant de conclure) :
--   - les liens de famille sont ceux d'AUJOURD'HUI (un lien ajouté après coup fait passer une modification pour « famille ») ;
--   - « passage_18_possible » : la naissance a été touchée par un tiers et la personne est majeure aujourd'hui. L'ancienne valeur
--     n'étant pas gardée, c'est un SIGNAL à vérifier à la main (sauvegarde du 18/12, ou les parents), pas une preuve ;
--   - les modifications sans compte connecté (tâches de la maison, dk.systeme sans utilisateur) ne sont pas comptées ;
--   - « contexte » : 'arbitrage' = désaccord tranché par la maison dans la même transaction (chemin normal), 'fusion' = deux fiches
--     réunies dans la même transaction (chemin normal) ; à ne pas confondre avec une modification directe.
--  Colonnes : section, cle, nombre (sections « resume » et « par_relation ») ; puis le détail des modifications hors famille réelle ;
--  la colonne « infos » (sections 5 à 8) ne contient que des identifiants, des noms de champs et des vrai/faux.
-- =====================================================================================================================
with params as (
  select timestamptz '2026-12-18 00:00:00+01' as depuis
), modifs as (
  select j.id as journal_id, j.le, j.acteur_id, j.objet_id::uuid as personne_id,
         array(select c from jsonb_array_elements_text(j.details->'champs') c
                where c in ('prenom','sexe','date_naissance','annee_naissance','mineur_declare') order by c) as champs
    from journal j cross join params
   where j.objet = 'personnes' and j.action = 'modification' and j.le >= params.depuis and j.acteur_id is not null
     and j.objet_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     and jsonb_typeof(j.details->'champs') = 'array'
     and j.details->'champs' ?| array['prenom','sexe','date_naissance','annee_naissance','mineur_declare']
), enrichi as (
  select m.*, x.id is not null as fiche_existe, x.profil_id is not null as fiche_avec_compte, x.cree_par,
         ap.id as acteur_personne,
         coalesce(x.profil_id = m.acteur_id, false) as soi,
         exists(select 1 from liens l where l.de_id = ap.id and l.vers_id = m.personne_id and l.type = 'parent'
                  and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
                  and not (l.cree_par = m.acteur_id and l.created_at >= (select depuis from params)))
           or exists(select 1 from profils pm where pm.id = x.profil_id and pm.foyer_parent_id = m.acteur_id) as parent_tuteur,
         exists(select 1 from liens l where l.de_id = ap.id and l.vers_id = m.personne_id and l.type = 'parent'
                  and l.cree_par = m.acteur_id and l.created_at >= (select depuis from params)) as lien_parent_pose_par_lui,
         exists(select 1 from foyer_membres a join foyer_membres b on b.foyer_id = a.foyer_id
                 where a.personne_id = m.personne_id and b.personne_id = ap.id) as foyer,
         exists(select 1 from liens l where l.de_id = ap.id and l.vers_id = m.personne_id and l.type = 'parent'
                  and l.qualite in ('alliance','confie')) as beau_parent_ou_confie,
         exists(select 1 from liens l where l.de_id = m.personne_id and l.vers_id = ap.id and l.type = 'parent') as enfant_de_la_personne,
         coalesce(x.cree_par = m.acteur_id, false) as createur,
         case when ap.id is not null and x.id is not null then coalesce(public._parente_proche(ap.id, m.personne_id), false) else false end as famille_elargie,
         exists(select 1 from profils pa where pa.id = m.acteur_id and pa.role in ('gouvernement','admin')) as acteur_gouvernement,
         exists(select 1 from profils pa where pa.id = m.acteur_id and pa.fonction_bureau in ('secretaire','secretaire_adjoint')) as acteur_secretariat,
         case when x.id is null then null else coalesce(public.personne_mineure(x.id), false) end as mineur_aujourdhui,
         (m.champs && array['date_naissance','annee_naissance','mineur_declare']) as naissance_touchee,
         case when exists(select 1 from personnes_desaccords d where d.personne_id = m.personne_id and d.decide_par = m.acteur_id
                            and d.decide_le between m.le - interval '2 seconds' and m.le + interval '2 seconds') then 'arbitrage'
              when exists(select 1 from personnes_fusionnees f where f.gardee = m.personne_id
                            and f.le between m.le - interval '2 seconds' and m.le + interval '2 seconds') then 'fusion' end as contexte
    from modifs m
    left join personnes x on x.id = m.personne_id
    left join personnes ap on ap.profil_id = m.acteur_id
   where cardinality(m.champs) > 0
), classe as (
  select e.*,
         case when e.soi then 'soi' when e.parent_tuteur then 'parent_tuteur' when e.lien_parent_pose_par_lui then 'parent_lien_pose_par_lui'
              when e.foyer then 'foyer'
              when e.beau_parent_ou_confie then 'beau_parent_ou_confie' when e.createur then 'createur_de_la_fiche'
              when e.enfant_de_la_personne then 'enfant_de_la_personne' when e.famille_elargie then 'famille_elargie'
              when not e.fiche_existe then 'fiche_supprimee'
              else 'aucun_lien' end as relation,
         not (e.soi or e.parent_tuteur or e.foyer) as hors_famille_reelle,
         (e.naissance_touchee and e.fiche_existe and not e.fiche_avec_compte and e.mineur_aujourdhui is false) as passage_18_possible
    from enrichi e
), proches as (
  select * from classe where not fiche_avec_compte    -- fiches sans compte (et fiches supprimées depuis)
), bureau as (
  select p.id from profils p where p.role in ('gouvernement','admin') or p.fonction_bureau in ('secretaire','secretaire_adjoint','president','vice_president')
), choix as (      -- 5. visibilité, accords, photo, décès d'une fiche sans compte, par un autre que la personne, un parent ou le foyer
  select j.id as journal_id, j.le, j.acteur_id, j.objet_id::uuid as personne_id,
         array(select c from jsonb_array_elements_text(j.details->'champs') c
                where c in ('visibilite','visibilite_consentie_le','origine_consentie_le','photo_path','decede','date_deces','annee_deces') order by c) as champs
    from journal j cross join params
   where j.objet = 'personnes' and j.action = 'modification' and j.le >= params.depuis and j.acteur_id is not null
     and j.objet_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     and jsonb_typeof(j.details->'champs') = 'array'
     and j.details->'champs' ?| array['visibilite','visibilite_consentie_le','origine_consentie_le','photo_path','decede','date_deces','annee_deces']
), choix_classe as (
  select c.*, x.id is not null as fiche_existe,
         coalesce(x.profil_id = c.acteur_id, false) as soi,
         exists(select 1 from liens l where l.de_id = ap.id and l.vers_id = c.personne_id and l.type = 'parent'
                  and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
                  and not (l.cree_par = c.acteur_id and l.created_at >= (select depuis from params))) as parent_tuteur,
         exists(select 1 from foyer_membres a join foyer_membres b on b.foyer_id = a.foyer_id
                 where a.personne_id = c.personne_id and b.personne_id = ap.id) as foyer,
         c.acteur_id in (select id from bureau) as acteur_bureau,
         case when x.id is null then null
              when x.profil_id is not null then coalesce(public.est_mineur(x.profil_id), false)
              when x.date_naissance is not null then x.date_naissance > current_date - interval '18 years'
              when x.annee_naissance is not null then x.annee_naissance >= extract(year from current_date)::int - 18
              else coalesce(x.mineur_declare, false) end as mineur_valeurs,
         coalesce(x.profil_id is not null, false) as fiche_avec_compte
    from choix c left join personnes x on x.id = c.personne_id left join personnes ap on ap.profil_id = c.acteur_id
   where cardinality(c.champs) > 0
), liens_ev as (   -- 6. liens créés, changés ou retirés depuis le 18/12 par un compte du bureau, ou par quelqu'un qui n'est à aucun bout
  select j.id as journal_id, j.le, j.acteur_id, j.action, j.objet_id as lien_id, j.details->>'type' as type_lien,
         l.de_id, l.vers_id, ap.id as acteur_personne,
         j.acteur_id in (select id from bureau) as acteur_bureau
    from journal j cross join params
    left join liens l on l.id::text = j.objet_id
    left join personnes ap on ap.profil_id = j.acteur_id
   where j.objet = 'liens' and j.le >= params.depuis and j.acteur_id is not null
), liens_classe as (
  select e.*, (e.acteur_personne is not null and e.acteur_personne in (e.de_id, e.vers_id)) as acteur_a_un_bout,
         case when e.vers_id is null then null else
           coalesce((select case when x.profil_id is not null then public.est_mineur(x.profil_id)
                                 when x.date_naissance is not null then x.date_naissance > current_date - interval '18 years'
                                 when x.annee_naissance is not null then x.annee_naissance >= extract(year from current_date)::int - 18
                                 else coalesce(x.mineur_declare, false) end from personnes x where x.id = e.vers_id), false) end as vers_mineur
    from liens_ev e
), foyers_ev as (  -- 7. foyers : entrées, changements, sorties par un compte du bureau qui n'est pas de ce foyer
  select j.id as journal_id, j.le, j.acteur_id, j.action, split_part(j.objet_id, ':', 1) as foyer_id, split_part(j.objet_id, ':', 2) as personne_id,
         j.details->>'role' as role, j.acteur_id in (select id from bureau) as acteur_bureau,
         exists(select 1 from foyer_membres f join personnes ap on ap.id = f.personne_id
                 where f.foyer_id::text = split_part(j.objet_id, ':', 1) and ap.profil_id = j.acteur_id) as acteur_dans_ce_foyer
    from journal j cross join params
   where j.objet in ('foyer_membres','foyers') and j.le >= params.depuis and j.acteur_id is not null
), fusions as (    -- 8. réunions de fiches depuis le 18/12 : qui, et la fiche absorbée avait-elle été créée par lui ?
  select f.absorbee, f.gardee, f.le,
         (select j.acteur_id from journal j where j.objet = 'personnes' and j.objet_id = f.absorbee::text and j.action = 'suppression'
           order by abs(extract(epoch from (j.le - f.le))) limit 1) as acteur_id
    from personnes_fusionnees f cross join params where f.le >= params.depuis
), fusions_classe as (
  select u.*, u.acteur_id in (select id from bureau) as acteur_bureau,
         exists(select 1 from journal j where j.objet = 'personnes' and j.objet_id = u.absorbee::text and j.action = 'création' and j.acteur_id = u.acteur_id) as absorbee_creee_par_lui,
         exists(select 1 from liens l join personnes ap on ap.id = l.de_id where l.vers_id = u.gardee and ap.profil_id = u.acteur_id) as auteur_parent_de_la_gardee_aujourdhui,
         coalesce((select case when x.date_naissance is not null then x.date_naissance > current_date - interval '18 years'
                               when x.annee_naissance is not null then x.annee_naissance >= extract(year from current_date)::int - 18
                               else coalesce(x.mineur_declare, false) end from personnes x where x.id = u.gardee), false) as gardee_mineure
    from fusions u
)
select 1 as ordre, 'resume' as section, cle, nombre,
       null::bigint as journal_id, null::timestamptz as le, null::uuid as acteur_id, null::uuid as personne_id, null::text[] as champs,
       null::text as relation, null::boolean as acteur_gouvernement, null::boolean as mineur_aujourdhui,
       null::boolean as passage_18_possible, null::text as contexte, null::jsonb as infos
  from (values
    ('proches_modifications_identite_depuis_18_12', (select count(*) from proches)),
    ('proches_hors_famille_reelle', (select count(*) from proches where hors_famille_reelle)),
    ('proches_hors_famille_reelle_hors_arbitrage_fusion', (select count(*) from proches where hors_famille_reelle and contexte is null)),
    ('proches_hors_famille_reelle_par_gouvernement', (select count(*) from proches where hors_famille_reelle and acteur_gouvernement)),
    ('proches_hors_famille_reelle_aucun_lien', (select count(*) from proches where relation = 'aucun_lien')),
    ('proches_hors_famille_reelle_sur_mineur_aujourdhui', (select count(*) from proches where hors_famille_reelle and mineur_aujourdhui)),
    ('proches_hors_famille_reelle_passage_18_possible', (select count(*) from proches where hors_famille_reelle and passage_18_possible)),
    ('proches_hors_famille_reelle_prenom', (select count(*) from proches where hors_famille_reelle and 'prenom' = any(champs))),
    ('proches_hors_famille_reelle_sexe', (select count(*) from proches where hors_famille_reelle and 'sexe' = any(champs))),
    ('proches_hors_famille_reelle_naissance', (select count(*) from proches where hors_famille_reelle and naissance_touchee)),
    ('proches_hors_famille_reelle_fiches_distinctes', (select count(distinct personne_id) from proches where hors_famille_reelle)),
    ('proches_hors_famille_reelle_auteurs_distincts', (select count(distinct acteur_id) from proches where hors_famille_reelle)),
    ('membres_fiche_modifiee_par_un_autre', (select count(*) from classe where fiche_avec_compte and not soi and not parent_tuteur)),
    ('membres_fiche_modifiee_par_un_autre_gouvernement', (select count(*) from classe where fiche_avec_compte and not soi and not parent_tuteur and acteur_gouvernement)),
    ('proches_identite_par_lien_parent_pose_par_lui', (select count(*) from proches where relation = 'parent_lien_pose_par_lui')),
    ('choix_visibilite_photo_deces_hors_famille', (select count(*) from choix_classe where not fiche_avec_compte and not (soi or parent_tuteur or foyer))),
    ('choix_hors_famille_sur_mineur', (select count(*) from choix_classe where not fiche_avec_compte and not (soi or parent_tuteur or foyer) and mineur_valeurs)),
    ('choix_hors_famille_photo', (select count(*) from choix_classe where not fiche_avec_compte and not (soi or parent_tuteur or foyer) and 'photo_path' = any(champs))),
    ('choix_hors_famille_deces', (select count(*) from choix_classe where not fiche_avec_compte and not (soi or parent_tuteur or foyer) and champs && array['decede','date_deces','annee_deces'])),
    ('liens_par_le_bureau_ou_sans_bout', (select count(*) from liens_classe where acteur_bureau or not acteur_a_un_bout)),
    ('liens_par_le_bureau_vers_un_mineur', (select count(*) from liens_classe where acteur_bureau and vers_mineur)),
    ('liens_retires_par_le_bureau', (select count(*) from liens_classe where acteur_bureau and action = 'suppression')),
    ('foyers_par_le_bureau_hors_de_son_foyer', (select count(*) from foyers_ev where acteur_bureau and not acteur_dans_ce_foyer)),
    ('fusions_depuis_18_12', (select count(*) from fusions_classe)),
    ('fusions_par_le_bureau', (select count(*) from fusions_classe where acteur_bureau)),
    ('fusions_absorbee_creee_par_l_auteur', (select count(*) from fusions_classe where absorbee_creee_par_lui))
  ) v(cle, nombre)
union all
select 2, 'par_relation', relation, count(*), null, null, null, null, null, null, null, null, null, null, null
  from proches group by relation
union all
select 3, 'detail_hors_famille_reelle', null, null, journal_id, le, acteur_id, personne_id, champs, relation, acteur_gouvernement,
       mineur_aujourdhui, passage_18_possible, contexte, null
  from proches where hors_famille_reelle
union all
select 4, 'detail_membres_par_un_autre', null, null, journal_id, le, acteur_id, personne_id, champs, relation, acteur_gouvernement,
       mineur_aujourdhui, null, contexte, null
  from classe where fiche_avec_compte and not soi and not parent_tuteur
union all
select 5, 'detail_choix_hors_famille', null, null, journal_id, le, acteur_id, personne_id, champs, null, acteur_bureau, mineur_valeurs, null, null,
       jsonb_build_object('fiche_existe', fiche_existe)
  from choix_classe where not fiche_avec_compte and not (soi or parent_tuteur or foyer)
union all
select 6, 'detail_liens', action, null, journal_id, le, acteur_id, null, null, type_lien, acteur_bureau, vers_mineur, null, null,
       jsonb_build_object('lien_id', lien_id, 'de', de_id, 'vers', vers_id, 'acteur_a_un_bout', acteur_a_un_bout, 'lien_encore_la', de_id is not null)
  from liens_classe where acteur_bureau or not acteur_a_un_bout
union all
select 7, 'detail_foyers', action, null, journal_id, le, acteur_id, null, null, role, acteur_bureau, null, null, null,
       jsonb_build_object('foyer_id', foyer_id, 'personne_id', nullif(personne_id, ''), 'acteur_dans_ce_foyer', acteur_dans_ce_foyer)
  from foyers_ev where acteur_bureau and not acteur_dans_ce_foyer
union all
select 8, 'detail_fusions', null, null, null, le, acteur_id, gardee, null, null, acteur_bureau, gardee_mineure, null, null,
       jsonb_build_object('absorbee', absorbee, 'absorbee_creee_par_lui', absorbee_creee_par_lui, 'auteur_parent_de_la_gardee_aujourdhui', auteur_parent_de_la_gardee_aujourdhui)
  from fusions_classe
order by 1, 3, 6;
