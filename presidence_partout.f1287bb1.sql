-- =====================================================================================================================
--  presidence_partout.sql (31/12/2026) — décision du président (31/12, 13 h 16) : « En tant que président, je dois avoir accès à tous
--  les pôles et pouvoir répondre à tout si un pôle ne répond pas. Moi et le vice-président. Comme ça on ne perd pas de temps. »
--  Prérequis : production (M1a c859d3ef, M0 698e089a, données, M1 a4b13ac3, moteur_coffre_relais 144e6560, talents c6c4e05e).
--  La présidence = fonction_bureau président ou vice-président, compte actif (est_presidence, inchangée). Sur toute demande HORS santé,
--  de tout pôle, elle a les droits de la direction du pôle de la demande ; sur une demande de SANTÉ, seulement après l'avoir ouverte avec
--  l'accord santé de la famille (Q6 inchangée : ouvrir_demande_sante, journalisé, la famille le voit), et alors elle répond et agit aussi.
--  Une fonction nouvelle, interne, fermée à tous (ni visiteur, ni compte connecté : appelée par les fonctions ci-dessous seulement) :
--    _presidence_agit(uuid)  la règle ci-dessus, en un seul endroit.
--  Treize fonctions modifiées (le minimum, à partir de leur définition en production) :
--    _moteur_niveau          'suivi' pour la présidence (avant : 'supervision' ; santé ouverte : 'suivi' au lieu de 'presidence_sante') :
--                            lire le fil complet, répondre, noter un appel, franchir une étape, ajouter une aide, clôturer (_moteur_peut) ;
--    _moteur_peut            « descendre l'urgence » (direction du pôle) : aussi la présidence ;
--    niveau_demande          'complet' pour la présidence (ancien circuit ; santé : seulement ouverte avec l'accord) ;
--    peut_voir_demande       la présidence voit la ligne de la demande ;
--    _coffre_equipe, voit_pieces   les pièces : comme la direction du pôle (coffre : engagement de confidentialité signé, journal) ;
--    contact_demande         le téléphone de la famille, pour appeler ;
--    ma_journee_moteur       Ma journée de la présidence : les aides de TOUS les pôles qui attendent (rappeler, répondre), en tête celles
--                            en retard (objectif dépassé) ou remontées à la présidence ; chaque ligne d'un autre pôle dit son pôle ;
--    peut_prendre_demande, prendre_demande, attribuer_referent, _demandes_referent_controle, prochaine_chose
--                            prendre (même suivie par quelqu'un) et confier une demande hors santé, comme la direction du pôle.
--  Personne d'autre ne gagne rien : gouvernement (hors présidence), secrétariat, membres : inchangés. RLS, tables, politiques : inchangées.
--  Une transaction ; AUCUNE méta-commande psql : gardes et notices en blocs DO ; empreintes triées en collate "C" ; rejouable (« déjà
--  appliqué ») ; retour : presidence_partout.retour_arriere.sql.
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';
create or replace function pg_temp.pp_emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
create or replace function pg_temp.pp_acl(p text) returns text language sql as $$
  select coalesce(string_agg(coalesce(array_to_string(p.proacl, ','), ''), ';' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
create temp table _pp_mod (nom text primary key, depart text, cible text, acl text) on commit drop;
create temp table _pp_lus (nom text primary key, emp text) on commit drop;
create temp table _pp_etat (cle text primary key, val text) on commit drop;
insert into _pp_mod values
      ('_coffre_equipe', '39ede03e', 'a555f6d5', 'postgres=X/postgres,service_role=X/postgres'),
      ('_demandes_referent_controle', 'b106a453', 'dd6f9f56', 'postgres=X/postgres,service_role=X/postgres'),
      ('_moteur_niveau', '13fadd34', 'f8e0f8bb', 'postgres=X/postgres'),
      ('_moteur_peut', 'bd9a1b47', '6cac27b1', 'postgres=X/postgres'),
      ('attribuer_referent', 'a5c3d746', '1eacc593', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('contact_demande', '4efcde54', 'b2cf7bae', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('ma_journee_moteur', '9553a6b2', 'd6f29e47', 'postgres=X/postgres,authenticated=X/postgres'),
      ('niveau_demande', '31b1cef9', '4189f8d2', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('peut_prendre_demande', '1af3b48d', '6f79cf70', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('peut_voir_demande', '3bc03a61', '0f791606', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('prendre_demande', '54c78863', '1505eef6', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('prochaine_chose', 'fb10152c', '16fd5c4a', 'postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres'),
      ('voit_pieces', '9e68236e', '1346d219', '=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres');
insert into _pp_mod values ('_presidence_agit', 'absente', 'a979fa46', 'postgres=X/postgres,service_role=X/postgres');
insert into _pp_lus values
      ('_coffre_responsable', 'ba97e9f1'),
      ('_moteur_mes_demandes', 'a87274a8'),
      ('_profil_actif', '9f95ef11'),
      ('_referent_en_poste', '72e71eaa,53d0d8b0'),
      ('coffre_acces', '0d406877'),
      ('coffre_contenu', '2f11f7ae'),
      ('coffre_ouvrir', 'ff2052ea'),
      ('dirige_le_pole', '53266605'),
      ('espace_moteur', '7f4c3530'),
      ('est_gouvernement', 'a3b816a1'),
      ('est_presidence', '49e09e9c'),
      ('est_secretariat', 'a01238c1'),
      ('lit_echanges_demande', '1e170e03'),
      ('ouvrir_demande_sante', '2ef8b814'),
      ('traite_demande', '0977cc58');

do $garde$
declare e text := ''; n_ok int; n_deja int; n int;
begin
  select count(*) into n from _pp_mod;
  select count(*) filter (where pg_temp.pp_emp(nom) = depart), count(*) filter (where pg_temp.pp_emp(nom) = cible) into n_ok, n_deja from _pp_mod;
  if n_deja = n then insert into _pp_etat values ('etat', 'deja');
  elsif n_ok = n then insert into _pp_etat values ('etat', 'a_faire');
  else e := e || ' fonctions modifiées ailleurs : ' || (select string_agg(nom || '=' || pg_temp.pp_emp(nom), ', ' order by nom collate "C") from _pp_mod) || ' ;';
  end if;
  e := e || coalesce((select ' droits inattendus : ' || string_agg(nom || '=' || pg_temp.pp_acl(nom), ', ' order by nom collate "C") || ' ;'
                        from _pp_mod where nom <> '_presidence_agit' and pg_temp.pp_acl(nom) <> acl), '');
  e := e || coalesce((select ' fonctions lues modifiées : ' || string_agg(nom || '=' || pg_temp.pp_emp(nom), ', ' order by nom collate "C") || ' ;' from _pp_lus where pg_temp.pp_emp(nom) <> emp), '');
  if to_regclass('public.demande_aides') is null or to_regclass('public.demande_ouvertures') is null or to_regclass('public.coffre_journal') is null then
    e := e || ' moteur ou coffre absent ;'; end if;
  if e <> '' then raise exception 'presidence_partout : état inattendu, rien n''est appliqué :%', e; end if;
end $garde$;

CREATE OR REPLACE FUNCTION public._presidence_agit(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (presidence_partout, décision du président du 31/12) la présidence (président, vice-président, compte actif : est_presidence) a sur
  -- une demande les droits de la direction de son pôle : toute demande hors santé ; une demande de santé seulement si elle l'a ouverte
  -- avec l'accord santé de la famille (Q6 : ouvrir_demande_sante, journalisé, la famille le voit). Jamais sa propre demande.
  select auth.uid() is not null and est_presidence() and exists (select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid()
     and (not coalesce(x.sante, false)
          or (x.moteur = 2 and x.accord_sante_le is not null
              and exists (select 1 from demande_ouvertures o where o.demande_id = d and o.profil_id = auth.uid()))));
$function$;
revoke all on function public._presidence_agit(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public._moteur_niveau(d uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
-- famille | suivi | equipe | presidence_sante | supervision | resume | aucun. S'appuie sur _referent_en_poste (A3 réduit, M1a).
declare x public.demandes; moi uuid := auth.uid();
begin
  if moi is null then return 'aucun'; end if;
  select * into x from public.demandes where id = d;
  if x.id is null then return 'aucun'; end if;
  if x.auteur_id = moi then return 'famille'; end if;
  if not coalesce(x.sante, false) and moi = any(public._famille_demande(d)) then return 'famille'; end if;
  if not public._profil_actif(moi) then return 'aucun'; end if;
  if coalesce(x.sante, false) then
    if public._referent_en_poste(x.referent_id, x.pole_id, true) or public.dirige_le_pole(x.pole_id) then return 'suivi'; end if;
    -- Q6 (décision du président) : la présidence ouvre une demande de santé avec l'accord santé de la famille, et la famille le voit
    if public.est_presidence() and x.accord_sante_le is not null
       and exists (select 1 from public.demande_ouvertures o where o.demande_id = d and o.profil_id = moi) then return 'suivi'; end if;   -- (presidence_partout) une fois ouverte, elle répond et agit
    return 'aucun';
  end if;
  -- (presidence_partout, décision du président du 31/12) la présidence (président, vice-président) : les droits de la direction du pôle
  if public._referent_en_poste(x.referent_id, x.pole_id, false) or public.dirige_le_pole(x.pole_id) or public.est_presidence() then return 'suivi'; end if;
  if exists (select 1 from public.pole_membres m where m.profil_id = moi and m.pole_id = x.pole_id and m.fonction in ('responsable','adjoint','charge_mission')) then
    return 'equipe'; end if;
  if public.est_gouvernement() or public.est_presidence() then return 'supervision'; end if;
  if public.est_secretariat() then return 'resume'; end if;
  return 'aucun';
end $function$;

CREATE OR REPLACE FUNCTION public._moteur_peut(d uuid, p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare n text := public._moteur_niveau(d); x public.demandes;
begin
  select * into x from public.demandes where id = d;
  if x.id is null or x.moteur <> 2 then return false; end if;
  return case p_action
    when 'lire'      then n <> 'aucun'
    when 'repondre'  then n = 'suivi' or (n = 'equipe' and x.referent_id is null)
    when 'clore'     then n = 'suivi'
    when 'descendre' then (public.dirige_le_pole(x.pole_id) or public._presidence_agit(d)) and public._profil_actif(auth.uid())   -- (presidence_partout)
    when 'famille'   then n = 'famille'
    else false end;
end $function$;

CREATE OR REPLACE FUNCTION public.niveau_demande(p_demande uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x demandes;
begin
  if auth.uid() is null then return 'aucun'; end if;
  select * into x from demandes where id = p_demande;
  if x.id is null then return 'aucun'; end if;
  if x.auteur_id = auth.uid() then return 'famille'; end if;
  if coalesce(x.sante, false) then
    -- B2 (V5) : une demande santé n'existe que pour la Solidarité habilitée (référent, direction du pôle).
    -- Plus de niveau 'confidentiel' pour le gouvernement ni la présidence : ni ligne, ni compteur, ni numéro.
    -- (moteur M1a, S2) un ancien référent sorti du pôle n'est plus « en poste » : il ne lit plus rien
    if _referent_en_poste(x.referent_id, x.pole_id, true) or dirige_le_pole(x.pole_id) then return 'complet'; end if;
    if _presidence_agit(p_demande) then return 'complet'; end if;   -- (presidence_partout) santé ouverte avec l'accord santé (Q6)
    return 'aucun';
  end if;
  if _referent_en_poste(x.referent_id, x.pole_id, x.sante)   -- (moteur M1a, S2) référent encore dans l'équipe du pôle (ou présidence qui a pris)
     or exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')
     or _presidence_agit(p_demande) then   -- (presidence_partout) la présidence lit tout, comme la direction du pôle
    return 'complet';
  end if;
  if est_gouvernement() or est_direction_bureau() then return 'supervision'; end if;
  if est_secretariat() then return 'resume'; end if;            -- la jeune relève ne voit pas les dossiers
  if x.pour_personne_id is not null and est_referent_de(x.pour_personne_id) then return 'famille'; end if;
  return 'aucun';
end $function$;

CREATE OR REPLACE FUNCTION public.peut_voir_demande(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(select 1 from demandes x where x.id = d and (
      x.auteur_id = auth.uid()
   or (x.sante and (_referent_en_poste(x.referent_id, x.pole_id, true) or dirige_le_pole(x.pole_id)))
   -- (moteur M1a, S2 et S3) équipe du pôle HORS jeune relève, compte actif ; référent en poste ; gouvernement (supervision)
   or (not x.sante and ((est_equipe_pole(x.pole_id) and _profil_actif(auth.uid()))
                        or _referent_en_poste(x.referent_id, x.pole_id, false) or est_gouvernement()))
   or _presidence_agit(x.id)));   -- (presidence_partout) la présidence ; la santé seulement ouverte avec l'accord (Q6)
$function$;

CREATE OR REPLACE FUNCTION public._coffre_equipe(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and exists (select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid()
     and _profil_actif(auth.uid())
     and (_referent_en_poste(x.referent_id, x.pole_id, x.sante) or _coffre_responsable(x.pole_id) or _presidence_agit(x.id)));   -- (presidence_partout)
$function$;

CREATE OR REPLACE FUNCTION public.voit_pieces(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from demandes x where x.id = d and (
           x.auteur_id = auth.uid()
        or _referent_en_poste(x.referent_id, x.pole_id, x.sante)
        or (x.pour_personne_id is not null and not coalesce(x.sante, false) and est_referent_de(x.pour_personne_id))
        or dirige_le_pole(x.pole_id)
        or _presidence_agit(x.id)));   -- (presidence_partout)
$function$;

CREATE OR REPLACE FUNCTION public.contact_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb;
begin
  if not (traite_demande(p_demande) or _presidence_agit(p_demande)) then   -- (presidence_partout) la présidence appelle, comme la direction du pôle
    -- (moteur M1, C2) le pôle relais d'une aide de cette demande, tant que la tâche est ouverte : prénom et téléphone de l'auteur, tracé
    -- comme contact_permanence_deces. La fonction n'est plus STABLE : elle écrit cette trace.
    if exists (select 1 from demande_aides a where a.demande_id = p_demande and a.id in (select _moteur_mes_relais())) then
      select jsonb_build_object('prenom', nullif(btrim(p.prenom), ''), 'telephone', nullif(btrim(p.telephone), ''))
        into r from demandes d join profils p on p.id = d.auteur_id where d.id = p_demande;
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
      values (auth.uid(), nom_affiche(auth.uid()), 'contact_relais', 'demandes', p_demande::text,
              jsonb_build_object('numero', (select numero from demandes where id = p_demande)));
      return r;
    end if;
    raise exception 'Réservé à ceux qui traitent cette demande.';
  end if;
  select jsonb_build_object('nom', trim(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'')), 'telephone', nullif(btrim(p.telephone), ''),
                            'email', p.email, 'ville', p.ville)
    into r from demandes d join profils p on p.id = d.auteur_id where d.id = p_demande;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.ma_journee_moteur()
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare a record; n text; dir boolean; quoi text; dern record; pres boolean := public.est_presidence();
begin
  if auth.uid() is null or not public._profil_actif(auth.uid()) then return; end if;
  for a in select x.*, d.numero, d.referent_id, d.pole_id, d.sante, d.beneficiaire_id from public.demande_aides x join public.demandes d on d.id = x.demande_id
            where d.moteur = 2 and x.etat <> 'terminee'
              and (d.referent_id = auth.uid() or exists (select 1 from public.pole_membres m where m.profil_id = auth.uid() and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve')
                   or pres)   -- (presidence_partout) la présidence : les demandes de tous les pôles
            order by (pres and (x.escalade_presidence_le is not null or (x.premiere_reponse_le is null and x.objectif_reponse_le < now()))) desc, x.objectif_reponse_le loop
    n := public._moteur_niveau(a.demande_id);
    if n not in ('suivi', 'equipe') then continue; end if;
    if n = 'equipe' and a.referent_id is not null then continue; end if;   -- une demande suivie par quelqu'un d'autre n'apparaît pas
    dir := public.dirige_le_pole(a.pole_id) or public._presidence_agit(a.demande_id);
    select m.created_at, m.genre into dern from public.demande_messages m where m.demande_id = a.demande_id and not coalesce(m.interne, false)
     order by m.created_at desc limit 1;
    quoi := case when exists (select 1 from public.moteur_differes z where z.aide_id = a.id) then 'programme'
                 when a.premiere_reponse_le is null then 'rappeler'
                 when dern.genre = 'famille' then 'repondre'
                 when dir and a.prochaine_le is not null and public._moteur_plus_heures(a.prochaine_le::timestamp at time zone 'Europe/Paris', interval '13 hours') < now() then 'rien_n_a_bouge'
                 else null end;
    if quoi is null then continue; end if;
    return next jsonb_strip_nulls(jsonb_build_object('demande_id', a.demande_id, 'numero', a.numero, 'aide_id', a.id,
      'titre', case when a.sante and not dir and a.referent_id is distinct from auth.uid() then 'Demande confidentielle' else a.titre end,
      'prenom', case when n = 'suivi' then (select prenom from public.personnes where id = a.beneficiaire_id) end,
      'quoi', quoi, 'depuis', coalesce(case when quoi = 'repondre' then dern.created_at end, a.ajoutee_le), 'urgence', a.niveau_urgence,
      'objectif_le', a.objectif_reponse_le, 'en_retard', a.premiere_reponse_le is null and a.objectif_reponse_le < now(), 'url', '/admin#demande/' || a.numero,
      'pole', case when pres and a.referent_id is distinct from auth.uid() and not exists (select 1 from public.pole_membres m where m.profil_id = auth.uid() and m.pole_id = a.pole_id)
                   then public._moteur_pole_nom(a.pole_id) end,
      'escaladee', case when pres and a.escalade_presidence_le is not null then true end));
  end loop;
  -- les aides que mon pôle suit en relais (hors de mon fil) : CETTE aide, à rappeler ou à répondre
  for a in select x.*, d.numero from public.demande_aides x join public.demandes d on d.id = x.demande_id
            where x.id in (select public._moteur_mes_relais()) and public._moteur_niveau(x.demande_id) not in ('suivi', 'equipe', 'famille')
            order by x.objectif_reponse_le loop
    select m.created_at, m.genre into dern from public.demande_messages m where m.demande_id = a.demande_id and m.aide_id = a.id and not coalesce(m.interne, false)
     order by m.created_at desc limit 1;
    quoi := case when exists (select 1 from public.moteur_differes z where z.aide_id = a.id) then 'programme'
                 when a.premiere_reponse_le is null then 'rappeler'
                 when dern.genre = 'famille' then 'repondre' else null end;
    if quoi is null then continue; end if;
    return next jsonb_strip_nulls(jsonb_build_object('demande_id', a.demande_id, 'numero', a.numero, 'aide_id', a.id, 'titre', a.titre, 'relais', true,
      'quoi', quoi, 'depuis', coalesce(case when quoi = 'repondre' then dern.created_at end, a.ajoutee_le), 'urgence', a.niveau_urgence,
      'objectif_le', a.objectif_reponse_le, 'en_retard', a.premiere_reponse_le is null and a.objectif_reponse_le < now(), 'url', '/admin#demande/' || a.numero));
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION public.peut_prendre_demande(p_demande uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select auth.uid() is not null and d.statut not in ('resolue','close') and (
             (est_equipe_pole(d.pole_id) and (not coalesce(d.sante, false) or dirige_le_pole(d.pole_id))
              and (d.referent_id is null or (d.referent_id <> auth.uid() and dirige_le_pole(d.pole_id))))
          or (not est_equipe_pole(d.pole_id) and est_presidence() and not coalesce(d.sante, false)
              and (d.referent_id is null or d.referent_id <> auth.uid()) and d.auteur_id is distinct from auth.uid()))   -- (presidence_partout) comme la direction du pôle
     from demandes d where d.id = p_demande), false);
$function$;

CREATE OR REPLACE FUNCTION public.prendre_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) la prise est notée (prises_demande) pour pouvoir l'annuler dans les 10 minutes (annuler_prise)
-- (presidence_prendre, décision du président du 28/12) la présidence (président, vice-président) prend aussi une demande d'un pôle
-- dont elle n'est pas membre : elle en devient la référente et lit ses échanges, comme un référent. Jamais une demande confidentielle
-- (santé : la direction du pôle la confie), jamais sa propre demande, jamais celle qu'un autre suit déjà ; la prise est au journal.
declare d demandes; v_taches jsonb; v_presidence boolean := false;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  if not est_equipe_pole(d.pole_id) then
    if niveau_demande(p_demande) = 'aucun' then raise exception 'Demande introuvable.'; end if;
    if not est_presidence() then
      raise exception 'Cette demande est suivie par le pôle % : seule son équipe la prend (ou la présidence).%',
        coalesce((select nom from poles where id = d.pole_id), d.pole_id),
        case when est_gouvernement() or est_secretariat() or est_direction_bureau() then ' Vous pouvez la réorienter vers un autre service si elle n''est pas au bon pôle.' else '' end;
    end if;
    if coalesce(d.sante, false) then raise exception 'Une demande confidentielle est confiée par la direction du pôle.'; end if;
    if d.auteur_id = auth.uid() then raise exception 'C''est votre propre demande : l''équipe du pôle la suit.'; end if;
    v_presidence := true;
  end if;
  if coalesce(d.sante, false) and not dirige_le_pole(d.pole_id) then
    raise exception 'Une demande confidentielle est confiée par la direction du pôle.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if d.referent_id is not null and d.referent_id <> auth.uid() and not dirige_le_pole(d.pole_id)
     and not (est_presidence() and not coalesce(d.sante, false)) then   -- (presidence_partout) la présidence reprend, comme la direction du pôle
    raise exception 'Cette demande est déjà suivie par %.', coalesce(_bo_prenom(d.referent_id), 'quelqu''un'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'responsable_id', a.responsable_id, 'echeance', a.echeance)), '[]') into v_taches
    from accompagnement a where a.demande_id = p_demande and a.etat in ('propose','si_besoin') and a.type <> 'relais'
     and (a.responsable_id is null or a.echeance is null);
  if d.referent_id is distinct from auth.uid() then
    insert into prises_demande (demande_id, par, ancien_referent, ancien_statut, taches) values (p_demande, auth.uid(), d.referent_id, d.statut, v_taches);
  end if;
  update demandes set referent_id = auth.uid(), statut = case when statut = 'nouvelle' then 'prise_en_charge' else statut end
   where id = p_demande;
  if v_presidence and d.referent_id is distinct from auth.uid() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'prise_presidence', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', 'présidence'));
  end if;
  update accompagnement a set responsable_id = coalesce(a.responsable_id, auth.uid()),
         echeance = coalesce(a.echeance, _bo_echeance_defaut(a.id))
   where a.demande_id = p_demande and a.etat in ('propose','si_besoin') and a.type <> 'relais';
  return prochaine_chose(p_demande);
end $function$;

CREATE OR REPLACE FUNCTION public.attribuer_referent(p_demande uuid, p_referent uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes;
begin
  select * into d from demandes where id = p_demande;
  -- (presidence_prendre) ou la présidence, pour une demande qu'elle suit elle-même (jamais une demande confidentielle)
  if d.id is null or not (dirige_le_pole(d.pole_id)
                          or (not coalesce(d.sante, false) and est_presidence())) then   -- (presidence_partout) la présidence confie toute demande hors santé
    raise exception 'Réservé à la direction du pôle de la demande (responsable ou adjoint), ou à la présidence pour une demande qu''elle suit. Le bureau peut la réorienter vers un autre pôle.';
  end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if p_referent is not null and not exists (select 1 from pole_membres m where m.profil_id = p_referent
                                             and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve') then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  update demandes set referent_id = p_referent,
         statut = case when statut = 'nouvelle' and p_referent is not null then 'prise_en_charge' else statut end
   where id = p_demande;
  if est_gouvernement() or est_direction_bureau() or est_presidence() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'attribution_referent', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', case when dirige_le_pole(d.pole_id) then 'direction du pôle' else 'présidence' end,
                               'soi_meme', p_referent = auth.uid()));
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public._demandes_referent_controle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.referent_id is not distinct from old.referent_id then return new; end if;
  if auth.uid() is null or coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  -- (presidence_prendre) la présidence peut se nommer elle-même référente d'une demande non confidentielle (prendre_demande)
  if new.referent_id is not null and not exists (select 1 from pole_membres m where m.profil_id = new.referent_id
                                                  and m.pole_id = new.pole_id and m.fonction <> 'jeune_releve')
     and not (new.referent_id = auth.uid() and not coalesce(new.sante, false) and est_presidence()) then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  -- (coffre_pieces) vérification 3, I2 : se nommer soi-même référent suit la règle de prendre_demande : jamais quand une autre
  -- personne suit déjà la demande, jamais sur une demande terminée (sauf la direction du pôle). Être référent ouvre le coffre.
  if new.referent_id = auth.uid() and not dirige_le_pole(new.pole_id) and not (not coalesce(new.sante, false) and est_presidence()) then   -- (presidence_partout)
    if old.referent_id is not null and old.referent_id <> auth.uid() then
      raise exception 'Cette demande est déjà suivie par %. Demandez à la direction du pôle de vous la confier.', coalesce(_bo_prenom(old.referent_id), 'quelqu''un')
        using hint = 'dk_referent_refuse';
    end if;
    if old.statut in ('resolue','close') then
      raise exception 'Cette demande est terminée.' using hint = 'dk_referent_refuse';
    end if;
  end if;
  if not (dirige_le_pole(new.pole_id)
          or (new.referent_id = auth.uid())
          or (new.referent_id is null and old.referent_id = auth.uid())
          -- (presidence_prendre) la présidence qui suit la demande la confie ensuite à un membre du pôle
          or (not coalesce(new.sante, false) and est_presidence())) then   -- (presidence_partout) la présidence confie, comme la direction du pôle
    raise exception 'Seule la direction du pôle nomme un autre référent.';
  end if;
  -- (coffre_pieces) l'ancien référent est prévenu quand la demande est confiée à quelqu'un d'autre (il n'ouvre plus le coffre)
  if old.referent_id is not null and old.referent_id is distinct from auth.uid() and old.referent_id is distinct from new.referent_id then
    begin
      perform _notifier_equipe(array[old.referent_id], new, 'demande.referent_change',
        coalesce(new.numero || ' · ', '') || 'Demande confiée à ' || coalesce(_bo_prenom(new.referent_id), 'personne pour l’instant'),
        'Vous ne suivez plus cette demande.', 'referent-change:' || new.id || ':' || extract(epoch from now())::bigint, 1::smallint, coalesce(new.sante, false));
    exception when others then raise log '_demandes_referent_controle : %', sqlerrm;
    end;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.prochaine_chose(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) famille_bloquee : une aide compte à partir de son activation (active_le), pas de sa création
-- (demandes_defauts) une tâche jointe à un message programmé ne se refait pas (exclue de tache_due / tache_a_venir) ; règle
-- « message_programme » tant qu'un message attend 8 h (sauf si la famille a écrit depuis) ; « famille_a_avance » sur une étape
-- seulement « en cours » : « {prenom} y travaille », pas de félicitations
-- (qui_fait_quoi) « C'est à » vient de LA règle (_qui_agit), comme chez la famille ; un point fixé à venir est « à nous, jeudi à 18 h »,
-- jamais « à la famille » ; sans_date : planifier un appel ; qui_agit, attente_h et famille_a_ecrit_le pour les cartes
declare qa jsonb; d demandes; niv text; r regles_prochaine_chose; ok boolean; vals jsonb; cible uuid; ech timestamptz;
        contact boolean; n_propose int; dernier_equipe timestamptz; msg_famille timestamptz; prefere boolean; appel_ok boolean;
        bloq demarches_famille; pt accompagnement; avance demarches_famille; due accompagnement; rel accompagnement; proch accompagnement;
        tout_regle boolean; orga text; prenom text; compte jsonb; c_est text; c_mot text; ret jsonb;
        prog uuid[]; progm reponses_differees; prog_objets text; titre text; bouton text;
begin
  select * into d from demandes where id = p_demande;
  niv := niveau_demande(p_demande);
  if d.id is null or niv not in ('complet','supervision','resume') then raise exception 'Demande introuvable.'; end if;
  prenom := coalesce(_bo_prenom(d.auteur_id), 'la famille');
  compte := _bo_compte(p_demande);
  ret := jsonb_build_object('demande_id', d.id, 'numero', d.numero, 'etat', _bo_etat(d), 'etat_mot', _bo_etat_mot(d),
           'suivie_par', case when d.referent_id is not null then jsonb_build_object('id', d.referent_id, 'prenom', _bo_prenom(d.referent_id)) end,
           'urgent', coalesce(d.urgente, false) or _est_deuil(d), 'deuil', _est_deuil(d),
           'elle_doit', case when niv = 'complet' then compte->'elle_doit' else (compte->'elle_doit') - 'bloquee' end, 'nous_devons', compte->'nous_devons',
           -- (presidence_prendre) ce que la personne connectée peut faire de la demande : la prendre, la confier
           'peut_prendre', peut_prendre_demande(d.id),
           'peut_confier', coalesce(d.statut not in ('resolue','close') and (dirige_le_pole(d.pole_id)
                             or (not coalesce(d.sante, false) and est_presidence())), false));   -- (presidence_partout)
  qa := _qui_agit(d);
  ret := ret || jsonb_strip_nulls(jsonb_build_object('qui_agit', case when niv = 'complet' then qa else qa - 'detail' - 'tache' - 'rendez_vous' - 'echeance_mots' end,
           'attente_h', qa->'attente_h'));
  if d.statut in ('resolue','close') then
    return ret || jsonb_build_object('regle', 'terminee', 'titre', 'Demande terminée', 'raison', null, 'bouton', 'Voir le bilan',
                                     'type', 'expliquer', 'c_est_a', null, 'c_est_a_mot', null);
  end if;

  contact := d.premiere_reponse_le is not null or exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  select count(*) into n_propose from accompagnement where demande_id = d.id and etat = 'propose';
  select greatest(d.created_at, (select max(le) from points_suivi where demande_id = d.id),
                  (select max(m.created_at) from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
                     and m.auteur_id is distinct from d.auteur_id)) into dernier_equipe;
  select max(m.created_at) into msg_famille from demande_messages m
   where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false);
  if msg_famille is not null and msg_famille > coalesce(dernier_equipe, d.created_at) then
    ret := ret || jsonb_build_object('famille_a_ecrit_le', msg_famille);
  end if;
  prefere := d.canal_prefere = 'appel' or exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id
                                                   and not coalesce(m.interne, false) and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)');
  appel_ok := exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  prog := _bo_taches_programmees(d.id);
  select x.* into progm from reponses_differees x where x.demande_id = d.id and x.envoye_le is null and x.annule_le is null order by x.cree_le desc limit 1;
  select string_agg(o.titre, ', ' order by o.cree_le) into prog_objets from demande_message_objets o join reponses_differees x on x.id = o.differee_id
   where x.demande_id = d.id and x.envoye_le is null and x.annule_le is null;
  select x.* into bloq from demarches_famille x where x.demande_id = d.id and x.etat = 'bloque' and x.annule_le is null
     and not exists (select 1 from accompagnement a where a.demande_id = d.id and a.besoin_id = x.besoin_id and a.etat = 'a_faire'
                       and a.type in ('expliquer','orienter','relais','mobiliser') and coalesce(a.active_le, a.cree_le) >= coalesce(x.coche_le, x.cree_le))
   order by x.coche_le nulls last limit 1;
  select a.* into pt from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire'
     and a.echeance <= _bo_fin_du_jour() order by a.echeance limit 1;
  select x.* into avance from demarches_famille x where x.demande_id = d.id and x.coche_source = 'famille' and x.etat in ('fait','en_cours')
     and x.annule_le is null and x.coche_le > coalesce(dernier_equipe, d.created_at) order by x.coche_le desc limit 1;
  select a.* into due from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type not in ('point_suivi','relais')
     and a.echeance <= _bo_fin_du_jour() and a.id <> all(prog) order by a.echeance limit 1;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire'
     and a.relais_statut in ('envoye','accepte') order by a.echeance limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type <> 'relais'
     and a.echeance > _bo_fin_du_jour() and a.id <> all(prog) order by a.echeance limit 1;
  tout_regle := exists (select 1 from demande_besoins where demande_id = d.id)
                and not exists (select 1 from demande_besoins where demande_id = d.id and etat in ('a_traiter','en_cours'));
  if proch.id is not null and proch.type = 'point_suivi' then
    select coalesce(s.nom, 'un service') into orga from accompagnement o left join services_exterieurs s on s.id = o.service_id
     where o.demande_id = d.id and o.type = 'orienter' and o.etat = 'fait' and o.besoin_id is not distinct from proch.besoin_id
       and o.retour_prevu_le = (proch.echeance at time zone 'Europe/Paris')::date limit 1;
  end if;

  for r in select * from regles_prochaine_chose where actif order by ordre loop
    vals := jsonb_build_object('prenom', prenom); cible := null; ech := null;
    ok := case r.code
      when 'urgence_sans_contact' then (coalesce(d.urgente, false) or _est_deuil(d)) and not contact
      when 'sans_referent' then d.referent_id is null
      when 'plan_a_valider' then n_propose > 0
      when 'message_programme' then progm.id is not null and (msg_famille is null or msg_famille <= progm.cree_le)
      when 'famille_a_repondu' then msg_famille is not null and msg_famille > coalesce(dernier_equipe, d.created_at) and contact
      when 'prefere_appel' then prefere and not appel_ok
      when 'premiere_reponse' then d.premiere_reponse_le is null
           and (case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                     else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end) < now()
      when 'famille_bloquee' then bloq.id is not null
      when 'point_du_jour' then pt.id is not null
      when 'famille_a_avance' then avance.id is not null
      when 'tache_due' then due.id is not null
      when 'tout_regle' then tout_regle
      when 'attente_relais' then rel.id is not null and proch.id is null
      when 'attente_organisme' then orga is not null
      when 'tache_a_venir' then proch.id is not null and proch.type <> 'point_suivi'
      when 'attente_famille' then proch.id is not null and proch.type = 'point_suivi'
      when 'sans_date' then true
      else false end;
    continue when not coalesce(ok, false);
    case r.code
      when 'message_programme' then vals := vals || jsonb_build_object('avec', coalesce(', avec ' || lower(left(prog_objets, 1)) || substr(prog_objets, 2), ''));
           cible := progm.id; ech := progm.part_le;
      when 'famille_a_repondu' then vals := vals || jsonb_build_object('quand', _bo_quand(msg_famille));
      when 'premiere_reponse' then vals := vals || jsonb_build_object('quand', _bo_quand(d.created_at));
      when 'plan_a_valider' then vals := vals || jsonb_build_object('n', n_propose);
      when 'famille_bloquee' then vals := vals || jsonb_build_object('libelle', coalesce(bloq.libelle_famille, bloq.libelle), 'quand', _bo_quand(bloq.coche_le));
           cible := bloq.id;
      when 'point_du_jour' then vals := vals || jsonb_build_object('creneau', case when pt.echeance < now() - interval '1 day' then '(en retard)'
                                       else coalesce(pt.creneau, _bo_quand(pt.echeance)) end, 'question', coalesce(pt.question, pt.libelle));
           cible := pt.id; ech := pt.echeance;
      when 'famille_a_avance' then vals := vals || jsonb_build_object('libelle', coalesce(avance.libelle_famille, avance.libelle), 'quand', _bo_quand(avance.coche_le));
           cible := avance.id;
      when 'tache_due' then vals := vals || jsonb_build_object('libelle', due.libelle, 'quand', _bo_quand(due.echeance)); cible := due.id; ech := due.echeance;
      when 'attente_relais' then vals := vals || jsonb_build_object('pole', coalesce((select nom from poles where id = rel.pole_relais), rel.pole_relais),
                                   'quand', 'd''ici ' || coalesce(_bo_jour_mots(rel.echeance), 'quelques jours')); cible := rel.id; ech := rel.echeance;
      when 'attente_organisme' then vals := vals || jsonb_build_object('libelle', orga, 'quand', 'le ' || _bo_jour_mots(proch.echeance)); cible := proch.id; ech := proch.echeance;
      when 'tache_a_venir' then vals := vals || jsonb_build_object('libelle', proch.libelle, 'quand', 'le ' || _bo_jour_mots(proch.echeance));
           cible := proch.id; ech := proch.echeance;
      when 'attente_famille' then vals := vals || jsonb_build_object('quand', 'le ' || _bo_jour_mots(proch.echeance), 'question', coalesce(proch.question, proch.libelle));
           cible := proch.id; ech := proch.echeance;
      else null;
    end case;
    -- vérification du 28/12 : en lecture restreinte (bureau, gouvernement), ni le détail des démarches ni ce que l'équipe a écrit
    if niv <> 'complet' then
      vals := vals || jsonb_build_object('libelle', case when r.code in ('famille_bloquee','famille_a_avance') then 'une étape de la famille' else vals->>'libelle' end,
                                         'question', null, 'avec', '');
    end if;
    c_est := r.c_est_a;
    if c_est <> 'organisme' then
      c_est := case qa->>'cote' when 'famille' then 'famille' when 'pole' then 'pole' else 'nous' end;
    end if;
    c_mot := case c_est when 'nous' then case when qa->>'cote' = 'personne' then 'nous, la prendre'
                                             when r.code in ('point_du_jour','attente_famille','tache_a_venir','tache_due') and ech is not null
                                               then 'nous, ' || _qf_jour(ech) || ' à ' || _qf_heure(ech)
                                             else 'nous' || coalesce(', ' || _bo_quand(coalesce(ech, now())), '') end
                        when 'famille' then 'la famille'
                        when 'pole' then coalesce(qa->>'equipe', 'le pôle ' || coalesce((select nom from poles where id = rel.pole_relais), ''))
                        when 'organisme' then coalesce(orga, 'un service') end;
    titre := _bo_gabarit(r.titre, vals); bouton := _bo_gabarit(r.bouton, vals);
    if r.code = 'message_programme' then c_mot := case when c_est = 'famille' then 'la famille' else 'nous : message à 8 h' end; end if;
    if r.code = 'famille_a_avance' and avance.etat = 'en_cours' then
      titre := _bo_gabarit('{prenom} y travaille : {libelle}', vals); bouton := 'Lire';
    end if;
    return ret || jsonb_build_object('regle', r.code, 'titre', titre, 'raison', case when niv = 'complet' then nullif(_bo_gabarit(r.raison, vals), '') end,
                    'bouton', bouton, 'type', case when r.code = 'tache_due' then
                       case due.type when 'orienter' then 'orienter' when 'mobiliser' then 'mobiliser' when 'rdv' then 'rdv' else 'expliquer' end else r.type end,
                    'c_est_a', c_est, 'c_est_a_mot', c_mot, 'cible_id', cible, 'echeance', ech,
                    'en_retard_jours', case when ech is not null and ech < now() - interval '1 day'
                                            then ((now() at time zone 'Europe/Paris')::date - (ech at time zone 'Europe/Paris')::date) end);
  end loop;
  return ret || jsonb_build_object('regle', 'sans_date', 'titre', 'Planifier le prochain appel', 'bouton', 'Planifier un appel', 'type', 'point_suivi',
                                   'c_est_a', case when qa->>'cote' = 'famille' then 'famille' else 'nous' end,
                                   'c_est_a_mot', case when qa->>'cote' = 'famille' then 'la famille' else 'nous' end);
end $function$;

-- droits : inchangés (create or replace les garde) ; la fonction nouvelle n'est ouverte à personne
revoke all on function public._presidence_agit(uuid) from public, anon, authenticated;

do $fin$
begin
  if exists (select 1 from _pp_mod where pg_temp.pp_emp(nom) <> cible) then
    raise exception 'presidence_partout : empreintes finales inattendues : %', (select string_agg(nom || '=' || pg_temp.pp_emp(nom), ', ' order by nom collate "C") from _pp_mod);
  end if;
  if exists (select 1 from _pp_mod where nom <> '_presidence_agit' and pg_temp.pp_acl(nom) <> acl) then
    raise exception 'presidence_partout : droits finaux inattendus : %', (select string_agg(nom || '=' || pg_temp.pp_acl(nom), ', ' order by nom collate "C") from _pp_mod);
  end if;
  if exists (select 1 from _pp_lus where pg_temp.pp_emp(nom) <> emp) then raise exception 'presidence_partout : une fonction lue a changé'; end if;
  if has_function_privilege('anon', 'public._presidence_agit(uuid)', 'execute') or has_function_privilege('authenticated', 'public._presidence_agit(uuid)', 'execute') then
    raise exception 'presidence_partout : _presidence_agit ne doit être ouverte à personne'; end if;
  if (select val from _pp_etat where cle = 'etat') = 'deja' then
    raise notice 'presidence_partout : déjà appliqué, rien n''est changé (_presidence_agit a979fa46, _moteur_niveau f8e0f8bb, _moteur_peut 6cac27b1, niveau_demande 4189f8d2, peut_voir_demande 0f791606, _coffre_equipe a555f6d5, voit_pieces 1346d219, contact_demande b2cf7bae, ma_journee_moteur d6f29e47, peut_prendre_demande 6f79cf70, prendre_demande 1505eef6, attribuer_referent 1eacc593, _demandes_referent_controle dd6f9f56, prochaine_chose 16fd5c4a).';
  else
    raise notice 'presidence_partout : appliqué (1 fonction nouvelle fermée : _presidence_agit a979fa46 ; 13 fonctions modifiées : _moteur_niveau f8e0f8bb, _moteur_peut 6cac27b1, niveau_demande 4189f8d2, peut_voir_demande 0f791606, _coffre_equipe a555f6d5, voit_pieces 1346d219, contact_demande b2cf7bae, ma_journee_moteur d6f29e47, peut_prendre_demande 6f79cf70, prendre_demande 1505eef6, attribuer_referent 1eacc593, _demandes_referent_controle dd6f9f56, prochaine_chose 16fd5c4a).';
  end if;
end $fin$;
commit;
