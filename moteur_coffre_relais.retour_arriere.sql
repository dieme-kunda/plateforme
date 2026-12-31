-- =====================================================================================================================
--  moteur_coffre_relais.retour_arriere.sql (31/12/2026) — RETOUR du lot moteur_coffre_relais.sql : rend coffre_ouvrir (e35bfc2c),
--  demande_par_numero (4afecf6c) et espace_moteur (02ed91bd) à l'octet près. Le pôle relais ne voit plus aucune pièce (et une chargée du
--  pôle relais hors gouvernement ne peut de nouveau plus ouvrir la fiche par son numéro). Les lignes déjà écrites au journal du coffre
--  restent (la famille garde la trace des ouvertures faites) ; les engagements signés restent (ils valent pour tout le coffre).
--  Rapport : CAMPAGNE-PARCOURS/rapports/LOT-COFFRE-RELAIS.md. Front d'abord (retour au front d0fa281), puis ce fichier.
--  Une transaction, aucune méta-commande psql, empreintes en collate "C", rejouable (« déjà défait »).
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';
create or replace function pg_temp.cr_emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
create or replace function pg_temp.cr_acl(p text) returns text language sql as $$
  select coalesce(string_agg(coalesce(array_to_string(p.proacl, ','), ''), ';' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
create or replace function pg_temp.cr_pol(n text) returns text language sql as $$
  select coalesce((select left(md5(coalesce(qual,'') || '|' || coalesce(with_check,'')), 8) from pg_policies
                    where schemaname = 'storage' and tablename = 'objects' and policyname = n), 'absente') $$;
create temp table _cr_mod (nom text primary key, depart text, cible text, acl text) on commit drop;
create temp table _cr_lus (nom text primary key, emp text) on commit drop;
create temp table _cr_etat (cle text primary key, val text) on commit drop;
insert into _cr_mod values
      ('coffre_ouvrir', 'e35bfc2c', 'ff2052ea', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('demande_par_numero', '4afecf6c', 'a58fbc10', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('espace_moteur', '02ed91bd', '7f4c3530', 'postgres=X/postgres,authenticated=X/postgres');
insert into _cr_lus values
      ('_coffre_equipe', '39ede03e'),
      ('_coffre_version', '40fb4d53'),
      ('_est_famille_demande', 'd091b189'),
      ('_moteur_mes_relais', 'b98bc72d'),
      ('_moteur_niveau', '13fadd34'),
      ('_moteur_relais_ouvert', '10673b2b'),
      ('_moteur_trg_relais_fin', '043f8a0b'),
      ('_piece_fichier_lisible', '905bef37'),
      ('_referent_en_poste', '72e71eaa,53d0d8b0'),
      ('a_signe_engagement', '19377801'),
      ('coffre_acces', '0d406877'),
      ('coffre_contenu', '2f11f7ae'),
      ('engagement_confidentialite', 'ea712821'),
      ('lit_echanges_demande', '1e170e03'),
      ('niveau_demande', '31b1cef9'),
      ('signer_engagement_confidentialite', '6f68a7b8'),
      ('voit_pieces', '9e68236e');

do $garde$
declare e text := ''; n_ok int; n_deja int; n int;
begin
  select count(*) into n from _cr_mod;
  select count(*) filter (where pg_temp.cr_emp(nom) = cible), count(*) filter (where pg_temp.cr_emp(nom) = depart) into n_ok, n_deja from _cr_mod;
  if n_deja = n then insert into _cr_etat values ('etat', 'deja');
  elsif n_ok = n then insert into _cr_etat values ('etat', 'a_faire');
  else e := e || ' fonctions modifiées ailleurs : ' || (select string_agg(nom || '=' || pg_temp.cr_emp(nom), ', ' order by nom collate "C") from _cr_mod) || ' ;';
  end if;
  e := e || coalesce((select ' droits inattendus : ' || string_agg(nom || '=' || pg_temp.cr_acl(nom), ', ' order by nom collate "C") || ' ;' from _cr_mod where pg_temp.cr_acl(nom) <> acl), '');
  e := e || coalesce((select ' fonctions lues modifiées : ' || string_agg(nom || '=' || pg_temp.cr_emp(nom), ', ' order by nom collate "C") || ' ;' from _cr_lus where pg_temp.cr_emp(nom) <> emp), '');
  if pg_temp.cr_pol('pieces_lecture') <> '1bbba23f' then e := e || ' politique de stockage pieces_lecture modifiée ;'; end if;
  if to_regclass('public.demande_aides') is null or to_regclass('public.engagements_confidentialite') is null or to_regclass('public.coffre_journal') is null then
    e := e || ' moteur ou coffre absent ;'; end if;
  if e <> '' then raise exception 'moteur_coffre_relais (retour) : état inattendu, rien n''est appliqué :%', e; end if;
end $garde$;

CREATE OR REPLACE FUNCTION public.coffre_ouvrir(p_piece uuid, p_telecharger boolean DEFAULT false, p_noter boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare x demande_pieces;
begin
  select * into x from demande_pieces where id = p_piece;
  if x.id is null then raise exception 'Pièce introuvable.'; end if;
  if x.chemin is null or x.fichier_efface_le is not null then raise exception 'Ce fichier a été effacé.'; end if;
  if not x.confidentiel then
    if not (voit_pieces(x.demande_id) or lit_echanges_demande(x.demande_id)) then raise exception 'Pièce introuvable.'; end if;
  elsif not _est_famille_demande(x.demande_id) then
    if not (_coffre_equipe(x.demande_id) or lit_echanges_demande(x.demande_id)) then raise exception 'Pièce introuvable.'; end if;  -- hors de l'équipe : rien n'est dit
    if not _coffre_equipe(x.demande_id) then
      raise exception 'Cette pièce est dans le coffre : seuls la personne qui suit la demande et le responsable du pôle, ou à défaut son adjoint, l’ouvrent.' using hint = 'dk_coffre_refuse';
    end if;
    if not a_signe_engagement() then
      raise exception 'Signez d’abord l’engagement de confidentialité (panneau « Coffre » de la demande).' using hint = 'dk_coffre_engagement';
    end if;
    if coalesce(p_noter, true) then
      insert into coffre_journal (demande_id, piece_id, acteur_id, action, objet)
      values (x.demande_id, x.id, auth.uid(), case when p_telecharger then 'telechargement' else 'ouverture' end,
              left(coalesce(x.libelle, x.nom_fichier, 'Pièce'), 200));
    end if;
  end if;
  return jsonb_build_object('chemin', x.chemin, 'nom_fichier', x.nom_fichier, 'type_mime', x.type_mime);
end $function$;

CREATE OR REPLACE FUNCTION public.demande_par_numero(p_numero text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select d.id from demandes d where upper(d.numero) = upper(btrim(p_numero))
     and niveau_demande(d.id) in ('complet','supervision','resume','famille') limit 1 $function$;

CREATE OR REPLACE FUNCTION public.espace_moteur(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare d public.demandes; n text := public._moteur_niveau(p_demande); r jsonb; complet boolean; equipe boolean; rel uuid[];
begin
  select * into d from public.demandes where id = p_demande;
  -- le pôle relais d'une aide (hors fil) : CETTE aide seulement (§ 2.1, m5) ; un membre du gouvernement qui est aussi du pôle relais l'a aussi
  if d.id is not null and d.moteur = 2 and n not in ('famille', 'suivi', 'equipe', 'presidence_sante') then
    select array_agg(a.id) into rel from public.demande_aides a where a.demande_id = d.id and a.id in (select public._moteur_mes_relais());
  end if;
  if rel is not null then
    r := jsonb_build_object(
      'niveau', 'relais', 'nuit', public._moteur_hors_heures(public._dk_maintenant()),
      'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'sante', false,
          'pole', (select public._moteur_pole_nom(a.pole_id) from public.demande_aides a where a.id = rel[1]),
          'accompagnante', public._moteur_prenom(d.referent_id),
          'prenom', (select prenom from public.personnes where id = d.beneficiaire_id),
          'canal_prefere', d.canal_prefere, 'creneau_prefere', d.creneau_prefere),
      'aides', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', a.id, 'fiche', a.fiche_cle, 'titre', a.titre, 'tuile', a.tuile_id, 'variante', a.variante, 'etat', a.etat, 'relais', true,
          'barre', a.pct is not null, 'pct', a.pct, 'pct_phrase', a.pct_phrase, 'segments', a.segments, 'tour', a.tour, 'tour_texte', a.tour_texte,
          'prochaine', case when a.prochaine_action is not null then jsonb_build_object('action', a.prochaine_action, 'qui', a.prochaine_qui, 'le', a.prochaine_le) end,
          'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le, 'objectif_mots', a.objectif_mots, 'premiere_reponse_le', a.premiere_reponse_le,
          'a_preciser', a.a_preciser, 'reponses_depot', a.reponses_depot, 'reponses_cibles', a.reponses_cibles,
          'dossier', (select coalesce(jsonb_agg(jsonb_build_object('ligne', l.ligne_id, 'nom', l.nom, 'va', l.va, 'm_ou_s', l.m_ou_s, 'compte', l.compte,
                         'demandee', l.demandee, 'dans_liste', l.dans_liste, 'etat', l.etat, 'raison', l.raison, 'identite', l.nature = 'identite') order by l.ligne_id), '[]')
                        from public.demande_dossier l where l.aide_id = a.id),
          'etapes_faites', (select coalesce(jsonb_agg(jsonb_build_object('etape', s.etape_id, 'le', s.faite_le, 'preuve', s.preuve_type) order by s.faite_le), '[]')
                              from public.demande_aide_etapes s where s.aide_id = a.id),
          'differe', (select jsonb_build_object('part_le', x.part_le, 'par', public._moteur_prenom(x.auteur_id), 'acte', x.acte)
                        from public.moteur_differes x where x.aide_id = a.id))) order by a.ajoutee_le), '[]')
                 from public.demande_aides a where a.id = any(rel)),
      'carte', (select jsonb_build_object('id', c.id, 'aide_id', c.aide_id, 'genre', c.genre, 'texte', c.texte, 'choix', to_jsonb(c.choix))
                  from public.demande_cartes c where c.demande_id = d.id and c.aide_id = any(rel) and c.visible and c.repondue_le is null limit 1),
      'messages', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'le', m.created_at, 'genre', m.genre, 'aide_id', m.aide_id,
                      'auteur', case when m.auteur_id is null then null when m.genre = 'famille' then 'famille' else coalesce(public._moteur_prenom(m.auteur_id), 'L''équipe') end,
                      'texte', m.contenu)) order by m.created_at), '[]')
                     from public.demande_messages m where m.demande_id = d.id and m.aide_id = any(rel) and not coalesce(m.interne, false)));
    return (select jsonb_object_agg(k, v) from jsonb_each(r) e(k, v) where v <> 'null'::jsonb);
  end if;
  if d.id is null or d.moteur <> 2 or n = 'aucun' then raise exception using message = 'Cette demande n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if n in ('supervision', 'resume') then
    return jsonb_build_object('niveau', n, 'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'sante', d.sante),
      'aides', (select coalesce(jsonb_agg(jsonb_build_object('fiche', a.fiche_cle, 'titre', case when d.sante then 'Demande confidentielle' else a.titre end,
                   'etat', a.etat, 'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le, 'premiere_reponse_le', a.premiere_reponse_le) order by a.ajoutee_le), '[]')
                  from public.demande_aides a where a.demande_id = d.id));
  end if;
  equipe := n in ('suivi', 'equipe', 'presidence_sante');
  complet := n in ('suivi', 'famille');
  r := jsonb_build_object(
    'niveau', n, 'nuit', public._moteur_hors_heures(public._dk_maintenant()),
    'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'sante', d.sante,
        'pole', public._moteur_pole_nom(d.pole_id),   -- le pôle du fil, sous son seul nom (C5)
        'accompagnante', public._moteur_prenom(d.referent_id),
        'ouverte_par_presidence_le', (select max(le) from public.demande_ouvertures o where o.demande_id = d.id),
        'niveau_urgence', d.niveau_urgence, 'objectif_le', d.objectif_reponse_le),
    'aides', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', a.id, 'fiche', a.fiche_cle, 'titre', a.titre, 'tuile', a.tuile_id, 'variante', a.variante, 'etat', a.etat, 'issue', a.issue,
        'barre', a.pct is not null, 'pct', a.pct, 'pct_phrase', a.pct_phrase, 'segments', a.segments, 'tour', a.tour, 'tour_texte', a.tour_texte,
        'prochaine', case when a.prochaine_action is not null then jsonb_build_object('action', a.prochaine_action, 'qui', a.prochaine_qui, 'le', a.prochaine_le) end,
        'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le, 'objectif_mots', a.objectif_mots, 'premiere_reponse_le', a.premiere_reponse_le,
        'a_preciser', a.a_preciser, 'terminee_le', a.terminee_le, 'avis', a.avis, 'suite_de', a.suite_de, 'reponses_depot', case when complet or equipe then a.reponses_depot end,
        'reponses_cibles', case when complet or equipe then a.reponses_cibles end,
        'dossier', (select coalesce(jsonb_agg(jsonb_build_object('ligne', l.ligne_id, 'nom', l.nom, 'va', l.va, 'm_ou_s', l.m_ou_s, 'compte', l.compte,
                       'demandee', l.demandee, 'dans_liste', l.dans_liste, 'etat', l.etat, 'raison', l.raison, 'identite', l.nature = 'identite') order by l.ligne_id), '[]')
                      from public.demande_dossier l where l.aide_id = a.id),
        'etapes_faites', (select coalesce(jsonb_agg(jsonb_build_object('etape', s.etape_id, 'le', s.faite_le, 'preuve', s.preuve_type) order by s.faite_le), '[]')
                            from public.demande_aide_etapes s where s.aide_id = a.id),
        'differe', case when equipe then (select jsonb_build_object('part_le', x.part_le, 'par', public._moteur_prenom(x.auteur_id), 'acte', x.acte)
                                            from public.moteur_differes x where x.aide_id = a.id) end,
        -- l'accompagnante voit qu'une aide est suivie en relais par un autre pôle, et par qui si la tâche est acceptée
        'relais', case when equipe and a.pole_id <> d.pole_id then coalesce(
                      (select jsonb_build_object('pole', public._moteur_pole_nom(r.pole_relais), 'statut', r.relais_statut, 'par', public._moteur_prenom(r.responsable_id))
                         from public.accompagnement r where r.aide_id = a.id and r.type = 'relais' and r.etat = 'a_faire'),
                      (select jsonb_build_object('pole', public._moteur_pole_nom(a.pole_id), 'statut', case when c.repondue_le is null then 'propose' else 'pas_maintenant' end)
                         from public.demande_cartes c where c.aide_id = a.id and c.genre = 'relais' and (c.repondue_le is null or c.reponse <> c.choix[1])
                        order by c.creee_le desc limit 1)) end)) order by a.ajoutee_le), '[]')
               from public.demande_aides a where a.demande_id = d.id),
    'carte', (select jsonb_build_object('id', c.id, 'aide_id', c.aide_id, 'genre', c.genre, 'texte', c.texte, 'choix', to_jsonb(c.choix))
                from public.demande_cartes c where c.demande_id = d.id and c.visible and c.repondue_le is null limit 1),
    'cartes_en_attente', (select count(*) from public.demande_cartes c where c.demande_id = d.id and c.repondue_le is null and not c.visible),
    'coffre', jsonb_build_object('nombre', (select count(*) from public.demande_pieces p where p.demande_id = d.id and p.confidentiel and p.chemin is not null)),
    'messages', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'le', m.created_at, 'genre', m.genre, 'aide_id', m.aide_id,
                    'auteur', case when m.auteur_id is null then null when m.genre = 'famille' then 'famille' else coalesce(public._moteur_prenom(m.auteur_id), 'L''équipe') end,
                    'texte', m.contenu)) order by m.created_at), '[]')
                   from public.demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)),
    'pieces', case when public.coffre_acces(d.id) or n = 'famille' then
                (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'aide_id', p.aide_id, 'ligne', p.ligne_id, 'nom', p.nom_fichier, 'libelle', p.libelle,
                    'le', p.created_at, 'remplacee', p.remplacee, 'confidentiel', p.confidentiel)) order by p.created_at), '[]')
                   from public.demande_pieces p where p.demande_id = d.id and p.chemin is not null) end);
  return (select jsonb_object_agg(k, v) from jsonb_each(r) e(k, v) where v <> 'null'::jsonb);
end $function$;

-- droits : inchangés (create or replace les garde) ; jamais au visiteur
revoke execute on function public.coffre_ouvrir(uuid, boolean, boolean) from public, anon;
revoke execute on function public.demande_par_numero(text) from public, anon;
revoke execute on function public.espace_moteur(uuid) from public, anon;

do $fin$
begin
  if exists (select 1 from _cr_mod where pg_temp.cr_emp(nom) <> depart) then
    raise exception 'moteur_coffre_relais (retour) : empreintes finales inattendues : %', (select string_agg(nom || '=' || pg_temp.cr_emp(nom), ', ' order by nom collate "C") from _cr_mod);
  end if;
  if exists (select 1 from _cr_mod where pg_temp.cr_acl(nom) <> acl) then
    raise exception 'moteur_coffre_relais (retour) : droits finaux inattendus : %', (select string_agg(nom || '=' || pg_temp.cr_acl(nom), ', ' order by nom collate "C") from _cr_mod);
  end if;
  if exists (select 1 from _cr_lus where pg_temp.cr_emp(nom) <> emp) or pg_temp.cr_pol('pieces_lecture') <> '1bbba23f' then
    raise exception 'moteur_coffre_relais (retour) : une fonction lue ou la politique de stockage a changé';
  end if;
  if (select val from _cr_etat where cle = 'etat') = 'deja' then
    raise notice 'moteur_coffre_relais (retour) : déjà défait, rien n''est changé (coffre_ouvrir e35bfc2c, demande_par_numero 4afecf6c, espace_moteur 02ed91bd).';
  else
    raise notice 'moteur_coffre_relais (retour) : défait (coffre_ouvrir e35bfc2c, demande_par_numero 4afecf6c, espace_moteur 02ed91bd : rendues à l''octet).';
  end if;
end $fin$;
commit;
