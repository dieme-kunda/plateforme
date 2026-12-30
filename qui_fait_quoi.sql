-- =====================================================================================================================
-- qui_fait_quoi.sql : QUI DOIT AGIR, LES RENDEZ-VOUS, LES RELANCES (tests par personas, vagues 2, 3, 4 et 8).
-- Ordre : … demandes_defauts, messagerie_defauts, PUIS coffre_pieces.sql, adresse_postale.sql, referentiels.sql, PUIS CE LOT.
-- Idempotent (on peut le passer deux fois), begin/commit, gardes md5 sur chaque fonction remplacée (marque « (qui_fait_quoi) »).
-- Retour arrière : qui_fait_quoi.retour_arriere.sql (fonctions d'avant à l'octet près, textes des modèles, colonne gardée).
-- RLS : aucune table nouvelle ; une colonne (accompagnement.mode) sous la politique existante r_accompagnement ; rien pour anon.
--
--  1. UNE SEULE RÈGLE « QUI DOIT AGIR » (_qui_agit), calculée sur l'état réel, mêmes mots des deux côtés :
--       personne ne l'a prise  → famille : « Personne ne l'a encore prise (depuis 2 j) »   équipe : « C'est à : nous, la prendre »
--       la famille a une chose à faire (demandée par l'équipe, ou ses étapes après un premier contact)
--                               → famille : « À vous de jouer »                              équipe : « C'est à : la famille »
--       un autre pôle répond   → « Nous attendons la réponse de notre pôle X »               équipe : « C'est à : le pôle X »
--       sinon                  → « Nous nous en occupons » (+ le prochain rendez-vous)       équipe : « C'est à : nous, jeudi 31 décembre à 18 h »
--     espace_demande, suivi_demande, prochaine_chose (donc liste_demandes et Ma journée) et l'accueil lisent cette règle.
--  2. L'ÉCHÉANCE MONTRÉE À LA FAMILLE après une réponse = le prochain rendez-vous fixé, sinon rien (plus de « réponse d'ici
--     samedi » recalculé à +72 h). Avant toute réponse : l'objectif de première réponse.
--  3. RENDEZ-VOUS : planifier_rendez_vous (jour ET heure, à venir, mode appel / visite / visio / sur place), visible de la
--     famille (« Vos prochains rendez-vous avec la maison » : qui, quand, où ou comment), rappel la veille (rappeler_rendez_vous),
--     référente prévenue quand quelqu'un d'autre fixe ou fait une visite sur sa demande (déclencheur).
--  4. RÔLE : une prise par la présidence se dit « président de la maison », jamais « pôle Juridique » ; le modèle se présente et
--     signe au nom de la personne qui écrit (« Je m'appelle Rokhaya, responsable du pôle Éducation. Youssouf reste… »).
--  5. PRÉNOMS COMPOSÉS jamais coupés (_bo_prenom, _valeurs_demande, prochaine_etape) ; « …et de 1 autre chose » : tous les besoins.
--  6. RELANCES : messages de la famille vers l'équipe, relance de la famille, alertes de retard et « sans référent » passent
--     au-dessus du plafond de 6 par jour (la nuit : reportés selon les heures calmes de la personne) ; « Relancer » dès que le délai
--     est dépassé (une fois par 24 h, pôle + direction prévenus) ; demande sans référent : direction du pôle à 24 h, présidence à 48 h
--     (alerter_sans_referent) et groupe « Personne ne les a prises » en tête de Ma journée.
--  7. (contre-vérification) au passage, les fils « message de la famille » non lus restés « plafond » sous l'ancienne règle redeviennent
--     à envoyer (_qf_liberer_plafond : une sonnerie, la nuit à la fin des heures calmes) ; aucune autre notification n'est créée.
--     Les notifications de rendez-vous et de rappel écrivent la date en toutes lettres (elles peuvent partir à 8 h, le jour même).
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public.espace_demande(uuid)',                    '3cf12a953a3c0b25097693f1a14dd098'),
      ('public.suivi_demande(uuid)',                     'dd953c09158b12775df566e63be8b353'),
      ('public.prochaine_chose(uuid)',                   'df63d1dd626f506f5a7d512db5a43baf'),
      ('public.liste_demandes(text,jsonb)',              '130d90f848066c410294400f6dbb3271'),
      ('public.ma_journee()',                            'd192b5c6da9fd815dbc924d3cd608cad'),
      ('public.famille_demande(uuid,text,text)',         'f42bbb4984a06a4d6475b0c512ea56b4'),
      ('public._notif_hors_plafond(text,text)',          '1b25cc60bacdeb43ec30baa099f7379d'),
      ('public._bo_variables(uuid,jsonb)',               'ce5c96d3015c52a48ca025533a63d164'),
      ('public._valeurs_demande(uuid)',                  '9703f84de142e94c2788fb7e98181622'),
      ('public.prochaine_etape(uuid)',                   'cbd12a68e37c3c0c921e5b25ed217307'),
      ('public._bo_dit(uuid)',                           '46db11558c3ba983d70ed6ca4a64d411'),
      ('public._bo_prenom(uuid)',                        '9e6a0cc46715e60ee61ac0d6e5d945bd'),
      ('public._bo_acc_json(public.accompagnement,text)', '337af42d9e72f54a9d8d8c3a5251f0d2')) v(sig, avant) loop
    if to_regprocedure(r.sig) is null then
      raise exception 'qui_fait_quoi : % manque. Appliquer d''abord les lots précédents.', r.sig;
    end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and position('(qui_fait_quoi)' in pg_get_functiondef(r.sig::regprocedure)) = 0 then
      raise exception 'qui_fait_quoi : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  -- les trois lots de la release doivent être passés
  if to_regprocedure('public.coffre_contenu(uuid)') is null then raise exception 'qui_fait_quoi : appliquer d''abord coffre_pieces.sql.'; end if;
  if to_regprocedure('public.mon_adresse_postale()') is null then raise exception 'qui_fait_quoi : appliquer d''abord adresse_postale.sql.'; end if;
  if position('formation' in pg_get_functiondef('public.noter_valeur(text,text,text)'::regprocedure)) = 0 then
    raise exception 'qui_fait_quoi : appliquer d''abord referentiels.sql.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. La façon de se rencontrer
alter table public.accompagnement add column if not exists mode text;
alter table public.accompagnement drop constraint if exists accompagnement_mode_check;
alter table public.accompagnement add constraint accompagnement_mode_check
  check (mode is null or mode in ('appel','visite','visio','sur_place'));
comment on column public.accompagnement.mode is 'qui_fait_quoi : rendez-vous planifié (appel, visite, visio, sur place). Même règle de lecture que la ligne (r_accompagnement).';

-- ---------------------------------------------------------------- 2. Petits outils
-- Le prénom entier, tel qu'il est écrit (« Mamadou Lamine », « El Hadji Malick », « Marie-Claire ») ; mis en forme seulement
-- s'il est tout en minuscules ou tout en capitales.
create or replace function public._qf_prenom(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select nullif(case when x = lower(x) or x = upper(x) then initcap(x) else upper(left(x, 1)) || substr(x, 2) end, '')
    from (select regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g') x) z
$$;

-- « 18 h », « 18 h 30 », « midi »
create or replace function public._qf_heure(p timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when p is null then null
              when to_char(p at time zone 'Europe/Paris', 'HH24MI') = '1200' then 'midi'
              else extract(hour from p at time zone 'Europe/Paris')::int || ' h'
                   || case when extract(minute from p at time zone 'Europe/Paris') = 0 then ''
                           else ' ' || lpad(extract(minute from p at time zone 'Europe/Paris')::int::text, 2, '0') end end
$$;

-- « aujourd'hui », « demain », « jeudi 31 décembre »
create or replace function public._qf_jour(p timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when p is null then null
              when (p at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date then 'aujourd''hui'
              when (p at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date + 1 then 'demain'
              else _bo_jour_mots(p) end
$$;

-- « depuis 5 h », « depuis 2 j »
create or replace function public._qf_depuis(p timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when p is null then null
              when now() - p < interval '1 hour' then 'depuis moins d''une heure'
              when now() - p < interval '48 hours' then 'depuis ' || floor(extract(epoch from now() - p) / 3600)::int || ' h'
              else 'depuis ' || floor(extract(epoch from now() - p) / 86400)::int || ' j' end
$$;

-- Le rôle de quelqu'un pour une demande du pôle p_pole : « du pôle Juridique » / « pôle Juridique », « responsable du pôle
-- Éducation », « président de la maison » (prise par la présidence hors de son pôle), « bureau de la maison ».
create or replace function public._qf_role(p_profil uuid, p_pole text, out du_role text, out role text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f text; fb text; court text;
begin
  court := coalesce((select replace(split_part(nom, ' ', 1), ',', '') from poles where id = p_pole), 'de la maison');
  select m.fonction into f from pole_membres m where m.profil_id = p_profil and m.pole_id = p_pole and m.fonction <> 'jeune_releve'
   order by (m.fonction = 'responsable') desc limit 1;
  select fonction_bureau into fb from profils where id = p_profil;
  if f = 'responsable' then du_role := 'responsable du pôle ' || court; role := du_role;
  elsif f is not null then du_role := 'du pôle ' || court; role := 'pôle ' || court;
  elsif fb = 'president' then du_role := 'président de la maison'; role := du_role;
  elsif fb = 'vice_president' then du_role := 'à la vice-présidence de la maison'; role := 'vice-présidence de la maison';
  elsif fb is not null then du_role := 'au bureau de la maison'; role := 'bureau de la maison';
  else du_role := 'du pôle ' || court; role := 'pôle ' || court;
  end if;
end $$;

-- Un rendez-vous tel que la famille le lit : qui, quand, où ou comment
create or replace function public._qf_rdv_json(a public.accompagnement, d public.demandes) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare le timestamptz := coalesce(a.rdv_le, a.echeance); m text; qui text; q text; ph text; qd text; phd text;
begin
  if a.id is null then return null; end if;
  m := coalesce(a.mode, case a.type when 'rdv' then 'sur_place' when 'deplacement' then 'visite' else 'appel' end);
  qui := _bo_prenom(coalesce(a.responsable_id, d.referent_id));
  q := case when _qf_jour(le) in ('aujourd''hui', 'demain') then _qf_jour(le) else 'le ' || _qf_jour(le) end;
  qd := 'le ' || _bo_jour_mots(le);   -- phrase_date : la date en toutes lettres, pour une notification qui peut partir plus tard (8 h)
  ph := case m when 'appel' then coalesce(qui, 'La maison') || ' vous appelle ' || q || ' à ' || _qf_heure(le)
               when 'visio' then coalesce(qui, 'La maison') || ' vous retrouve en visio ' || q || ' à ' || _qf_heure(le)
               when 'visite' then coalesce(qui, 'Quelqu''un de la maison') || ' passe vous voir ' || q || ' à ' || _qf_heure(le)
               else 'Rendez-vous avec ' || coalesce(qui, 'la maison') || ' ' || q || ' à ' || _qf_heure(le) end
        || coalesce(', ' || a.lieu, '');
  phd := case m when 'appel' then coalesce(qui, 'La maison') || ' vous appelle ' || qd || ' à ' || _qf_heure(le)
                when 'visio' then coalesce(qui, 'La maison') || ' vous retrouve en visio ' || qd || ' à ' || _qf_heure(le)
                when 'visite' then coalesce(qui, 'Quelqu''un de la maison') || ' passe vous voir ' || qd || ' à ' || _qf_heure(le)
                else 'Rendez-vous avec ' || coalesce(qui, 'la maison') || ' ' || qd || ' à ' || _qf_heure(le) end
         || coalesce(', ' || a.lieu, '');
  return jsonb_strip_nulls(jsonb_build_object('id', a.id, 'type', a.type, 'mode', m, 'le', le, 'jour', _qf_jour(le), 'heure', _qf_heure(le),
    'qui', qui, 'role', (select r.role from _qf_role(coalesce(a.responsable_id, d.referent_id), d.pole_id) r where qui is not null),
    -- l'objet n'est montré que pour un rendez-vous planifié (mode connu) : jamais la « question à lui poser » d'un point de suivi (note interne)
    'lieu', a.lieu, 'libelle', a.libelle_famille, 'objet', case when a.mode is not null then a.question end, 'phrase', ph, 'phrase_date', phd));
end $$;

-- Le niveau de lecture d'une autre personne (pour ne prévenir que qui peut voir la demande) : niveau_demande joué sous son identité,
-- le temps d'un appel, puis l'identité d'avant est remise. Utilisé par les tâches planifiées (aucune identité).
create or replace function public._qf_niveau_pour(p_profil uuid, p_demande uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- request.jwt.claim.sub n'est touché que s'il existe déjà (sinon il resterait « vide » et masquerait request.jwt.claims)
declare c text := current_setting('request.jwt.claims', true); s text := current_setting('request.jwt.claim.sub', true); n text;
begin
  if s is not null then perform set_config('request.jwt.claim.sub', p_profil::text, true); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', p_profil, 'role', 'authenticated')::text, true);
  n := niveau_demande(p_demande);
  perform set_config('request.jwt.claims', coalesce(c, ''), true);
  if s is not null then perform set_config('request.jwt.claim.sub', s, true); end if;
  return coalesce(n, 'aucun');
exception when others then
  perform set_config('request.jwt.claims', coalesce(c, ''), true);
  if s is not null then perform set_config('request.jwt.claim.sub', s, true); end if;
  return 'aucun';
end $$;

-- Un rendez-vous déjà annoncé et pas encore lu est remplacé par le nouveau (le titre dit toujours la date la plus récente)
create or replace function public._qf_remplacer_notif(p_profils uuid[], p_type text, p_url text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update notifications set lue_le = now()
   where profil_id = any(coalesce(p_profils, '{}')) and type = p_type and url = p_url and lue_le is null
$$;

revoke all on function public._qf_prenom(text), public._qf_heure(timestamptz), public._qf_jour(timestamptz), public._qf_depuis(timestamptz),
  public._qf_role(uuid, text), public._qf_rdv_json(public.accompagnement, public.demandes), public._qf_niveau_pour(uuid, uuid),
  public._qf_remplacer_notif(uuid[], text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. LA règle « qui doit agir »
create or replace function public._qui_agit(d public.demandes) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (qui_fait_quoi) une seule règle, sur l'état réel ; famille = ce que lit la famille, equipe = « C'est à : … » côté équipe
declare fam uuid[]; contact boolean; rdv accompagnement; v_obj timestamptz; tache text; v_relais text; cote text; v_fam text; v_eq text;
        detail text; ech timestamptz; ech_mots text; rel_des timestamptz; dp demande_parcours; retard boolean := false; pole text;
        acc text; rw_role text; rw_du text; rj jsonb;
begin
  if d.id is null then return null; end if;
  if d.statut in ('resolue','close') then return jsonb_build_object('cote', null); end if;
  fam := _famille_demande(d.id);
  pole := (select nom from poles where id = d.pole_id);
  contact := d.premiere_reponse_le is not null
    or exists (select 1 from points_suivi s where s.demande_id = d.id and s.resultat = 'jointe')
    or exists (select 1 from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
                 and m.auteur_id is not null and not (m.auteur_id = any(coalesce(fam, '{}'))));
  select a.* into rdv from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.visible_famille
     and a.type in ('point_suivi','rdv','appel','deplacement') and coalesce(a.rdv_le, a.echeance) >= now() - interval '2 hours'
   order by coalesce(a.rdv_le, a.echeance) limit 1;
  v_obj := case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end;
  select * into dp from demande_parcours where demande_id = d.id;
  -- ce que la famille a à faire : ce que l'équipe lui a demandé (liste, pièce), ou ses étapes une fois que la maison lui a parlé
  select t.libelle into tache from taches_famille t where t.demande_id = d.id and t.faite_le is null and t.annulee_le is null order by t.ordre limit 1;
  if tache is null then
    select 'envoyer ' || lower(left(coalesce(p.libelle, 'le document demandé'), 1)) || substr(coalesce(p.libelle, 'le document demandé'), 2) into tache
      from demande_pieces p where p.demande_id = d.id and p.etat in ('demandee','a_refaire') order by p.created_at limit 1;
  end if;
  if tache is null and contact then
    select coalesce(x.libelle_famille, x.libelle) into tache from demarches_famille x join demande_besoins b on b.id = x.besoin_id
     where x.demande_id = d.id and x.visible_famille and x.annule_le is null and x.etat in ('a_faire','en_cours','bloque')
     order by b.ordre, x.ordre limit 1;
  end if;
  if tache ~ '^Envoyer : ' then tache := 'Envoyer ' || lower(left(substr(tache, 11), 1)) || substr(tache, 12); end if;
  select p.nom into v_relais from accompagnement a join poles p on p.id = a.pole_relais
   where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' and a.visible_famille limit 1;

  if d.referent_id is null and not contact and rdv.id is null then cote := 'personne';
  elsif tache is not null then cote := 'famille';
  elsif v_relais is not null then cote := 'pole';
  else cote := 'maison';
  end if;

  rj := _qf_rdv_json(rdv, d);
  -- l'échéance que lit la famille : avant toute réponse, l'objectif de première réponse ; ensuite, le prochain rendez-vous, sinon rien
  if rdv.id is not null then
    ech := coalesce(rdv.rdv_le, rdv.echeance); ech_mots := rj->>'phrase';
  elsif not contact and v_obj > now() then
    ech := v_obj;
    ech_mots := 'réponse ' || case when (v_obj at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date then 'avant ' || _qf_heure(v_obj)
                                   when (v_obj at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date + 1 then 'd''ici demain ' || _qf_heure(v_obj)
                                   else 'd''ici le ' || _bo_jour_mots(v_obj) end;
  end if;
  -- la maison est en retard : pas de première réponse dans l'objectif, ou l'étape du parcours dépassée sans rendez-vous à venir
  if cote in ('personne','maison') then
    retard := (not contact and v_obj < now())
           or (rdv.id is null and dp.attendu_de = 'equipe' and dp.echeance_le < now() and not contact)
           or (rdv.id is null and coalesce(dp.attendu_de, 'equipe') = 'equipe' and dp.echeance_le < now() - interval '24 hours'
               and not exists (select 1 from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.echeance >= now()));
    -- « Relancer » : dès que le délai est dépassé (sans référent : 24 h au plus), une fois par 24 h
    rel_des := case when cote = 'personne' then least(d.created_at + interval '24 hours', v_obj)
                    when not contact then v_obj
                    when rdv.id is not null then null
                    else greatest(dp.echeance_le, coalesce(d.premiere_reponse_le, d.created_at) + interval '72 hours') end;
    if rel_des is not null and d.relancee_le is not null then rel_des := greatest(rel_des, d.relancee_le + interval '24 hours'); end if;
  end if;

  acc := _bo_prenom(d.referent_id);
  if d.referent_id is not null then select x.role, x.du_role into rw_role, rw_du from _qf_role(d.referent_id, d.pole_id) x; end if;
  v_fam := case cote when 'personne' then 'Personne ne l''a encore prise'
                     when 'famille' then 'À vous de jouer'
                     when 'pole' then 'Nous attendons la réponse de notre pôle ' || v_relais
                     else 'Nous nous en occupons' end;
  v_eq := case cote when 'personne' then 'nous, la prendre'
                    when 'famille' then 'la famille'
                    when 'pole' then 'le pôle ' || v_relais
                    else 'nous' || coalesce(', ' || case when rdv.id is not null then _qf_jour(coalesce(rdv.rdv_le, rdv.echeance)) || ' à ' || _qf_heure(coalesce(rdv.rdv_le, rdv.echeance)) end, '') end;
  detail := case cote
    when 'personne' then 'Elle attend ' || _qf_depuis(d.created_at) || ' qu''une personne du pôle ' || coalesce(replace(split_part(pole, ' ', 1), ',', ''), 'concerné')
                         || ' la prenne.'
                         || case when rel_des <= now() then ' Vous pouvez relancer.'
                                 when ech_mots is not null then ' Délai annoncé : ' || ech_mots || '.' else '' end
    when 'famille' then 'Ce que vous devez faire : ' || lower(left(tache, 1)) || substr(tache, 2) || '.'
    when 'pole' then 'Le pôle ' || v_relais || ' regarde votre demande. Nous vous tenons au courant.'
    else coalesce(rj->>'phrase' || '.', case when ech_mots is not null then upper(left(ech_mots, 1)) || substr(ech_mots, 2) || '.' end,
                  case when acc is not null then acc || ' (' || coalesce(rw_role, 'la maison') || ') suit votre demande.' end, 'L''équipe suit votre demande.')
         || case when retard then ' La réponse tarde : vous pouvez relancer.' else '' end end;
  return jsonb_strip_nulls(jsonb_build_object(
    'cote', cote, 'famille', v_fam, 'equipe', v_eq, 'detail', detail,
    'depuis', case when cote = 'personne' then _qf_depuis(d.created_at) end,
    'attente_h', case when d.referent_id is null then floor(extract(epoch from now() - d.created_at) / 3600)::int end,
    'echeance', ech, 'echeance_mots', ech_mots, 'en_retard', retard, 'rendez_vous', rj,
    'accompagnant', acc, 'role', rw_role, 'du_role', rw_du, 'pole_nom', pole, 'tache', tache,
    'relance', case when rel_des is not null then jsonb_build_object('possible', rel_des <= now(), 'des', rel_des,
                    'des_mots', case when rel_des <= now() then null else _qf_jour(rel_des) || ' à ' || _qf_heure(rel_des) end) end));
end $$;
revoke all on function public._qui_agit(public.demandes) from public, anon, authenticated;

-- La règle, pour la famille (ou l'équipe qui la suit)
create or replace function public.qui_agit_demande(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not (_est_famille_demande(p_demande) or coalesce(_bo_equipe(p_demande), false)) then raise exception 'Demande introuvable.'; end if;
  return _qui_agit(d);
end $$;
revoke all on function public.qui_agit_demande(uuid) from public, anon;
grant execute on function public.qui_agit_demande(uuid) to authenticated;

-- L'accueil : pour chacune de MES demandes ouvertes, qui doit agir (l'accueil ne dit plus « À vous de jouer » à tort)
create or replace function public.mes_demandes_qui_agit() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'qui_agit', _qui_agit(d)) order by d.updated_at desc), '[]')
    from demandes d
   where auth.uid() is not null and d.statut not in ('resolue','close') and _est_famille_demande(d.id)
$$;
revoke all on function public.mes_demandes_qui_agit() from public, anon;
grant execute on function public.mes_demandes_qui_agit() to authenticated;

-- ---------------------------------------------------------------- 4. Planifier un appel ou un rendez-vous (jour ET heure, à venir)
create or replace function public.planifier_rendez_vous(p_demande uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
-- (qui_fait_quoi) p : le (horodatage), mode (appel | visite | visio | sur_place), objet (facultatif : « lire le courrier ensemble »),
-- lieu (visite, sur place : la ville ou le lieu), responsable_id, besoin_id, visible (défaut oui), prevenir (défaut oui : notification
-- à la famille ; non quand le rendez-vous part avec un message), remplace (le point d'avant, retiré)
declare d demandes; le timestamptz := nullif(p->>'le', '')::timestamptz; m text := coalesce(nullif(p->>'mode', ''), 'appel');
        resp uuid; prenom text; qui text; typ text; v uuid; vis boolean := coalesce((p->>'visible')::boolean, true); a accompagnement;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not coalesce(_bo_equipe(p_demande), false) then raise exception 'Demande introuvable.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if m not in ('appel','visite','visio','sur_place') then raise exception 'Choisissez : appel, visite, visio ou sur place.'; end if;
  if le is null or le < now() + interval '5 minutes' then
    raise exception 'Choisissez un jour et une heure à venir.' using hint = 'dk_rdv_passe';
  end if;
  if le > now() + interval '1 year' then raise exception 'Choisissez une date dans l''année qui vient.'; end if;
  perform _bo_garde_texte(p->>'objet'); perform _bo_garde_texte(p->>'lieu');
  resp := coalesce(nullif(p->>'responsable_id', '')::uuid, auth.uid());
  prenom := coalesce(_bo_prenom(d.auteur_id), 'la famille');
  qui := coalesce(_bo_prenom(resp), 'la maison');
  typ := case when m in ('appel','visio') then 'point_suivi' else 'rdv' end;
  perform set_config('dk.qf_planif', '1', true);   -- la référente est prévenue plus bas, une fois le mode écrit
  v := ajouter_accompagnement(p_demande, jsonb_strip_nulls(jsonb_build_object(
         'type', typ,
         'libelle', case m when 'appel' then 'Appeler ' when 'visio' then 'Visio avec ' when 'visite' then 'Passer voir ' else 'Rendez-vous avec ' end || prenom,
         'question', nullif(left(btrim(coalesce(p->>'objet', '')), 300), ''),
         'libelle_famille', case when vis then case m when 'appel' then qui || ' vous appelle' when 'visio' then qui || ' vous retrouve en visio'
                                                     when 'visite' then qui || ' passe vous voir' else 'Rendez-vous avec ' || qui end end,
         'visible_famille', vis, 'echeance', le, 'rdv_le', le, 'creneau', 'à ' || _qf_heure(le),
         'lieu', case when m in ('visite','sur_place') then nullif(left(btrim(coalesce(p->>'lieu', '')), 120), '') end,
         'responsable_id', resp, 'besoin_id', nullif(p->>'besoin_id', ''))));
  perform set_config('dk.qf_planif', '', true);
  update accompagnement set mode = m where id = v returning * into a;
  if nullif(p->>'remplace', '') is not null then
    update accompagnement set etat = 'annule' where id = (p->>'remplace')::uuid and demande_id = p_demande and etat = 'a_faire' and id <> v;
  end if;
  perform _qf_prevenir_referent(a, d, false);
  if vis and coalesce((p->>'prevenir')::boolean, true) then
    perform _qf_remplacer_notif(_famille_demande(d.id), 'demande.rdv', _url_famille_demande(d.id));
    -- santé : titre ET corps neutres (ni lieu, ni structure, ni heure sur l'écran verrouillé)
    perform notifier(_famille_demande(d.id), 'demande.rdv',
      case when coalesce(d.sante, false) then 'Du nouveau sur votre demande' else left(_qf_rdv_json(a, d)->>'phrase_date', 120) end,
      case when coalesce(d.sante, false) then null else 'Vous le retrouvez dans votre demande, avec un rappel la veille.' end,
      _url_famille_demande(d.id), 'rdv:' || v, 1::smallint, coalesce(d.sante, false));
  end if;
  -- rendez-vous demain, fixé après le passage du rappel de 18 h : le rappel part tout de suite (la nuit : à 8 h, heures calmes) ;
  -- la famille déjà prévenue ci-dessus ne reçoit pas un second message
  if (le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date + 1
     and extract(hour from now() at time zone 'Europe/Paris') >= 17 then
    perform _qf_rappel_un(a, d, vis and not coalesce((p->>'prevenir')::boolean, true));
  end if;
  return v;
end $$;
revoke all on function public.planifier_rendez_vous(uuid, jsonb) from public, anon;
grant execute on function public.planifier_rendez_vous(uuid, jsonb) to authenticated;

-- La référente est prévenue quand quelqu'un d'autre fixe ou fait un rendez-vous, une visite ou un point sur sa demande
-- (fixé : avec le vrai mode, lu après écriture ; un 2e rendez-vous non lu remplace le 1er : le titre dit la date la plus récente)
create or replace function public._qf_prevenir_referent(a public.accompagnement, d public.demandes, p_fait boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare qui text; quoi text; u text;
begin
  if a.type not in ('point_suivi','rdv','appel','deplacement') or auth.uid() is null then return; end if;
  if d.referent_id is null or d.referent_id = auth.uid() then return; end if;
  qui := coalesce(_bo_prenom(auth.uid()), 'Quelqu''un');
  quoi := case when a.mode = 'visio' then 'une visio' when a.mode = 'visite' or a.type = 'deplacement' then 'une visite'
               when a.mode = 'sur_place' or a.type = 'rdv' then 'un rendez-vous' else 'un appel' end;
  u := case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end;
  if not p_fait then
    -- ajouter_accompagnement prévient déjà la personne à qui la tâche est confiée
    if a.responsable_id = d.referent_id then return; end if;
    perform _qf_remplacer_notif(array[d.referent_id], 'demande.rdv_fixe', u);
    perform _notifier_equipe(array[d.referent_id], d, 'demande.rdv_fixe',
      case when d.sante then 'Une demande confidentielle a du nouveau'
           else qui || ' a fixé ' || quoi || ' : ' || coalesce('le ' || _bo_jour_mots(coalesce(a.rdv_le, a.echeance)) || ' à ' || _qf_heure(coalesce(a.rdv_le, a.echeance)), 'date à voir') end,
      case when d.sante then null else coalesce(d.numero || ' · ', '') || left(a.libelle, 120) end,
      'rdv-fixe:' || a.id, 1::smallint, coalesce(d.sante, false));
  else
    perform _notifier_equipe(array[d.referent_id], d, 'demande.rdv_fait',
      case when d.sante then 'Une demande confidentielle a du nouveau'
           else qui || ' a fait ' || case when a.type = 'point_suivi' and coalesce(a.mode, 'appel') <> 'visio' then 'le point' when a.mode = 'visio' then 'la visio'
                                          when a.mode = 'visite' or a.type = 'deplacement' then 'la visite' else 'le rendez-vous' end
                || case when a.compte_rendu is not null then ' : lire le compte rendu' else '' end end,
      case when d.sante then null else coalesce(d.numero || ' · ', '') || left(coalesce(a.compte_rendu, a.libelle), 140) end,
      'rdv-fait:' || a.id, 1::smallint, coalesce(d.sante, false));
  end if;
end $$;
revoke all on function public._qf_prevenir_referent(public.accompagnement, public.demandes, boolean) from public, anon, authenticated;

create or replace function public._qf_trg_rdv_referent() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes;
begin
  begin
    if new.type not in ('point_suivi','rdv','appel','deplacement') or auth.uid() is null then return null; end if;
    select * into d from demandes where id = new.demande_id;
    if tg_op = 'INSERT' and new.etat = 'a_faire' then
      if coalesce(current_setting('dk.qf_planif', true), '') = '1' then return null; end if;   -- planifier_rendez_vous prévient après
      perform _qf_prevenir_referent(new, d, false);
    elsif tg_op = 'UPDATE' and new.etat = 'fait' and old.etat is distinct from 'fait' then
      perform _qf_prevenir_referent(new, d, true);
    end if;
  exception when others then raise log '_qf_trg_rdv_referent : %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public._qf_trg_rdv_referent() from public, anon, authenticated;
drop trigger if exists qf_rdv_referent on public.accompagnement;
create trigger qf_rdv_referent after insert or update of etat on public.accompagnement
  for each row execute function public._qf_trg_rdv_referent();

-- Rappel la veille (famille et personne qui s'en charge) ; une fois par rendez-vous (clé).
-- Santé : titre neutre, sans heure ni lieu ni structure (écran verrouillé), corps neutralisé par notifier.
create or replace function public._qf_rappel_un(a public.accompagnement, d public.demandes, p_famille boolean) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0;
begin
  if p_famille and a.visible_famille and a.libelle_famille is not null then
    n := n + notifier(_famille_demande(d.id), 'demande.rdv_rappel',
           case when coalesce(d.sante, false) then 'Rappel : un rendez-vous le ' || _bo_jour_mots(coalesce(a.rdv_le, a.echeance))
                else left('Rappel : ' || (_qf_rdv_json(a, d)->>'phrase_date'), 120) end,
           case when coalesce(d.sante, false) then null else 'Si vous ne pouvez pas, écrivez-le dans votre demande.' end,
           _url_famille_demande(d.id), 'rdv-veille:' || a.id, 1::smallint, coalesce(d.sante, false));
  end if;
  n := n + _notifier_equipe(array[coalesce(a.responsable_id, d.referent_id)], d, 'tache.rdv_rappel',
         case when coalesce(d.sante, false) then 'Le ' || _bo_jour_mots(coalesce(a.rdv_le, a.echeance)) || ' : un rendez-vous (demande confidentielle)'
              else left('Le ' || _bo_jour_mots(coalesce(a.rdv_le, a.echeance)) || ' à ' || _qf_heure(coalesce(a.rdv_le, a.echeance)) || ' : ' || a.libelle, 120) end,
         case when coalesce(d.sante, false) then null else coalesce(d.numero || ' · ', '') || coalesce(a.lieu, a.question, '') end,
         'rdv-veille-eq:' || a.id, 1::smallint, coalesce(d.sante, false));
  return n;
end $$;
revoke all on function public._qf_rappel_un(public.accompagnement, public.demandes, boolean) from public, anon, authenticated;

create or replace function public.rappeler_rendez_vous() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0; demain date := (now() at time zone 'Europe/Paris')::date + 1;
begin
  if auth.uid() is not null and not coalesce(est_gouvernement(), false) then raise exception 'Réservé aux tâches planifiées.'; end if;
  for r in select a, d from accompagnement a join demandes d on d.id = a.demande_id
            where a.etat = 'a_faire' and a.type in ('point_suivi','rdv','appel','deplacement') and d.statut not in ('resolue','close')
              and (coalesce(a.rdv_le, a.echeance) at time zone 'Europe/Paris')::date = demain loop
    n := n + _qf_rappel_un(r.a, r.d, true);
  end loop;
  return n;
end $$;
revoke all on function public.rappeler_rendez_vous() from public, anon, authenticated;

-- Demande que personne n'a prise : direction du pôle à 24 h, présidence et bureau à 48 h (une fois chacun)
create or replace function public.alerter_sans_referent() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare r demandes; n int := 0; v_pole text; dest uuid[]; titre text; dernier timestamptz;
begin
  if auth.uid() is not null and not coalesce(est_gouvernement(), false) then raise exception 'Réservé aux tâches planifiées.'; end if;
  for r in select d.* from demandes d where d.statut not in ('resolue','close') and d.referent_id is null
              and d.created_at < now() - interval '24 hours' order by d.created_at loop
    v_pole := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    select max(m.created_at) into dernier from demande_messages m where m.demande_id = r.id and m.auteur_id = r.auteur_id and not coalesce(m.interne, false);
    titre := coalesce(r.numero || ' · ', '') || case when r.sante then 'demande confidentielle' else coalesce(r.motif, left(r.objet, 60)) end
             || ' : personne ne l''a prise ' || _qf_depuis(r.created_at);
    dest := _direction_pole(v_pole);
    if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
    n := n + _notifier_equipe(dest, r, 'dossier.sans_referent', titre,
           case when r.sante then null
                else 'Prenez-la ou confiez-la.' || coalesce(' La famille a écrit ' || _bo_quand(dernier) || ' à ' || _qf_heure(dernier) || '.', '') end,
           'sans-ref:' || r.id || ':24', 1::smallint, coalesce(r.sante, false));
    if r.created_at < now() - interval '48 hours' then
      if coalesce(r.sante, false) then
        -- santé : jamais hors de la Solidarité habilitée (niveau_demande B2) : la direction du pôle, une seconde fois
        dest := _direction_pole('solidarite');
        n := n + _notifier_equipe(dest, r, 'dossier.sans_referent', 'Toujours personne · ' || titre, null,
               'sans-ref:' || r.id || ':48', 1::smallint, true);
      else
        -- présidence et bureau, seulement ceux qui peuvent voir la demande (niveau_demande ≠ aucun)
        select coalesce(array_agg(x), '{}') into dest from (
          select distinct x from unnest(coalesce((select array_agg(p.id) from profils p where p.fonction_bureau in ('president','vice_president')
                                     and p.sortie_le is null and p.decede_le is null and p.efface_le is null), '{}') || _alerte_bureau()) x) z
         where _qf_niveau_pour(x, r.id) <> 'aucun';
        n := n + _notifier_equipe(dest, r, 'dossier.sans_referent', 'Bureau · ' || titre,
               'Elle attend depuis plus de 48 h. Nommez quelqu''un ou prenez-la.', 'sans-ref:' || r.id || ':48', 1::smallint, false);
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.alerter_sans_referent() from public, anon, authenticated;

-- Planification (production : pg_cron). Rappel la veille vers 18 h (heure de Paris en hiver), alerte sans référent chaque heure de 8 h à 20 h.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('dk-rdv-veille', 'dk-sans-referent');
    perform cron.schedule('dk-rdv-veille', '7 17 * * *', $c$select public.rappeler_rendez_vous()$c$);
    perform cron.schedule('dk-sans-referent', '19 7-19 * * *', $c$select public.alerter_sans_referent()$c$);
  else
    raise notice 'qui_fait_quoi : pg_cron absent, rappeler_rendez_vous() et alerter_sans_referent() à lancer à la main.';
  end if;
end $$;

-- Les alertes de retard passent au-dessus du plafond : au plus une par jour, par personne, pour la MÊME étape du dossier
-- (même préfixe de clé relance:<demande>:<étape>:<échéance>) ; l'étape suivante en retard et l'urgent (priorité 2) passent toujours
create or replace function public._qf_trg_retard_jour() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare pre text;
begin
  if new.type in ('dossier.en_retard', 'dossier.remontee') and coalesce(new.priorite, 1) < 2 and new.cle like 'relance:%' then
    pre := regexp_replace(new.cle, ':[0-9]+$', '');
    if exists (select 1 from notifications n where n.profil_id = new.profil_id and n.type in ('dossier.en_retard', 'dossier.remontee')
                 and (regexp_replace(coalesce(n.cle, ''), ':[0-9]+$', '') = pre
                      or exists (select 1 from unnest(coalesce(n.cles_fusionnees, '{}')) k where regexp_replace(k, ':[0-9]+$', '') = pre))
                 and (n.creee_le at time zone 'Europe/Paris')::date = (_dk_maintenant() at time zone 'Europe/Paris')::date) then
      return null;
    end if;
  end if;
  return new;
exception when others then
  raise log '_qf_trg_retard_jour : %', sqlerrm;
  return new;
end $$;
revoke all on function public._qf_trg_retard_jour() from public, anon, authenticated;
drop trigger if exists a00_qf_retard_jour on public.notifications;
create trigger a00_qf_retard_jour before insert on public.notifications
  for each row execute function public._qf_trg_retard_jour();

-- m8 : au passage du lot, les fils « message de la famille » non lus encore marqués « plafond » (ancienne règle) sortent du plafond :
-- ils redeviennent à envoyer (une sonnerie ; la nuit, à la fin des heures calmes de la personne), et les messages suivants s'y ajoutent
-- au lieu de se perdre sans bruit. Seulement les fils de moins de 12 h (au-delà, ils n'absorbent plus rien). Rien n'est marqué lu.
create or replace function public._qf_liberer_plafond() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  update notifications x set push_le = null, push_etat = null,
         envoi_prevu_le = case when coalesce(r.heures_calmes, true)
                               then _fin_heures_calmes(_dk_maintenant(), coalesce(r.calme_debut, 21)::smallint, coalesce(r.calme_fin, 8)::smallint, _fuseau_de(x.profil_id)) end
    from (select n.id, rn.heures_calmes, rn.calme_debut, rn.calme_fin from notifications n left join reglages_notif rn on rn.profil_id = n.profil_id
           where n.type = 'demande.message' and n.push_etat = 'plafond' and n.lue_le is null and n.resume_id is null
             and n.creee_le > _dk_maintenant() - interval '12 hours') r
   where x.id = r.id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._qf_liberer_plafond() from public, anon, authenticated;
do $$ declare n int := public._qf_liberer_plafond(); begin raise notice 'qui_fait_quoi : % fil(s) « message de la famille » sorti(s) du plafond.', n; end $$;

-- ---------------------------------------------------------------- 5. Au-dessus du plafond de 6 par jour
CREATE OR REPLACE FUNCTION public._notif_hors_plafond(p_type text, p_categorie text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (qui_fait_quoi) aussi : les messages de la famille vers l'équipe (demande.message, catégorie « equipe »), sa relance, les alertes
  -- de retard et « personne ne l'a prise », les rendez-vous et leur rappel. La nuit, ils restent reportés selon les heures calmes.
  select coalesce(p_type = 'message.prive'                                            -- message privé
               or p_type = 'demande.message'                                          -- réponse de l'équipe, message de la famille
               or p_type in ('demande.famille_relancer', 'dossier.en_retard', 'dossier.remontee', 'dossier.sans_referent',
                             'demande.rdv', 'demande.rdv_rappel', 'tache.rdv_rappel', 'demande.rdv_fixe', 'demande.rdv_fait'), false);
$function$;

-- ---------------------------------------------------------------- 6. Prénoms entiers
CREATE OR REPLACE FUNCTION public._bo_prenom(p uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (qui_fait_quoi) le prénom entier, jamais coupé : « Mamadou Lamine », « El Hadji Malick », « N'fally »
  select _qf_prenom(prenom) from profils where id = p $function$;

CREATE OR REPLACE FUNCTION public._bo_dit(p_demande uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) date : _dk_date_saisie (jamais « ::date », qui suit le DateStyle MDY) ; type et besoin : listes (_dk_reponses_en_listes)
-- (qui_fait_quoi) tous les besoins sont écrits (« …et de 1 autre chose » cachait le 4e)
declare d demandes; g text; typ text; bes text[]; lieu text; dt date; t text; objet text; n int;
begin
  select * into d from demandes where id = p_demande;
  d.reponses := _dk_reponses_en_listes(d.reponses, d.service_id, d.motif);
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select phrase into objet from phrases_famille where guide_cle = g and option = '__objet__';
  select string_agg(coalesce(p.phrase, lower(o)), ' et ') into typ
    from jsonb_array_elements_text(case when jsonb_typeof(d.reponses->'type') = 'array' then d.reponses->'type' else '[]' end) o
    left join phrases_famille p on p.guide_cle = g and p.option = o;
  select array_agg(coalesce(p.phrase, lower(o)) order by i) into bes
    from jsonb_array_elements_text(case when jsonb_typeof(d.reponses->'besoin') = 'array' then d.reponses->'besoin' else '[]' end) with ordinality x(o, i)
    left join phrases_famille p on p.guide_cle = g and p.option = x.o
   where x.o <> 'Je ne sais pas';
  select coalesce(p.phrase, d.reponses->>'lieu') into lieu from (select 1) z left join phrases_famille p on p.guide_cle = g and p.option = d.reponses->>'lieu';
  dt := _dk_date_saisie(d.reponses->>'date');
  t := 'Vous nous avez écrit pour ' || coalesce(typ, objet, 'votre demande')
       || coalesce(' du ' || _bo_date_mots(dt), '') || coalesce(', ' || lieu, '') || '.';
  n := coalesce(cardinality(bes), 0);
  if n > 0 then
    t := t || ' Vous avez besoin de ' || case when n = 1 then bes[1]
                                              else array_to_string(bes[1:n - 1], ', ') || ' et ' || bes[n] end || '.';
  end if;
  return t;
end $function$;

-- ---------------------------------------------------------------- 7. L'espace de la famille : rendez-vous, qui l'accompagne, qui doit agir
CREATE OR REPLACE FUNCTION public.espace_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) accompagnement[].objet : l'objet parti avec un message pour cette tâche (guide, fiche, service)
-- (qui_fait_quoi) c_est_a et qui_agit : LA règle (_qui_agit) ; rendez_vous : les rendez-vous, appels et visites à venir (qui, quand,
-- où ou comment), affichés même sans démarche ; prochain_point : le prochain d'entre eux ; accompagnant_role : « président de la maison »
-- pour une prise par la présidence ; un rendez-vous a une heure (« le jeudi 31 décembre à 14 h »), pas une date limite
declare d demandes; g text; objet text; qa jsonb; rdvs jsonb;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_famille_demande(p_demande) then raise exception 'Demande introuvable.'; end if;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select phrase into objet from phrases_famille where guide_cle = g and option = '__objet__';
  qa := _qui_agit(d);
  select coalesce(jsonb_agg(_qf_rdv_json(a, d) order by coalesce(a.rdv_le, a.echeance)), '[]') into rdvs
    from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.visible_famille and a.libelle_famille is not null
     and a.type in ('point_suivi','rdv','appel','deplacement') and coalesce(a.rdv_le, a.echeance) >= now() - interval '2 hours'
     and d.statut not in ('resolue','close');
  return jsonb_strip_nulls(jsonb_build_object(
    'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'titre', coalesce(initcap(left(objet, 1)) || substr(objet, 2), coalesce(d.motif, d.objet)),
        'pole_nom', (select nom from poles where id = d.pole_id), 'statut', d.statut,
        'etat_mot', case when d.statut in ('resolue','close') then _bo_etat_mot(d)
                         when d.referent_id is not null then coalesce(_bo_prenom(d.referent_id), 'Quelqu''un') || ' vous accompagne'
                         else 'Reçue par le pôle ' || coalesce((select replace(split_part(nom, ' ', 1), ',', '') from poles where id = d.pole_id), 'concerné') end,
        'c_est_a', qa->>'famille', 'accompagnant', _bo_prenom(d.referent_id), 'accompagnant_role', qa->>'role',
        'prochain_point', case when jsonb_array_length(rdvs) > 0 then jsonb_build_object('le', rdvs->0->>'le', 'mots', rdvs->0->>'phrase',
                               'jour', rdvs->0->>'jour', 'heure', rdvs->0->>'heure') end),
    'qui_agit', qa,
    'rendez_vous', rdvs,
    'besoins', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'libelle', coalesce(b.libelle_famille, b.libelle), 'sous_titre', b.sous_titre,
          'a_savoir', b.a_savoir, 'a_la_maison', b.a_la_maison, 'etat', b.etat,
          'progression', (select jsonb_build_object('faites', count(*) filter (where etat = 'fait'), 'total', count(*))
                            from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.visible_famille),
          'demarches', (select coalesce(jsonb_agg(_bo_demarche_json(x, true) || jsonb_strip_nulls(jsonb_build_object('annonce',
                            (select jsonb_build_object('id', n.id, 'etat', n.etat) from annonces_bonne_nouvelle n where n.demande_id = d.id and n.nature = x.bonne_nouvelle)))
                          order by x.ordre), '[]')
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.visible_famille))) order by b.ordre), '[]')
        from demande_besoins b where b.demande_id = d.id),
    'accompagnement', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', a.id, 'type', a.type, 'libelle', a.libelle_famille, 'etat', a.etat,
          'quand', case when a.etat = 'fait' then a.fait_le else coalesce(a.rdv_le, a.echeance) end,
          'mots', case when a.etat = 'fait' then 'le ' || _bo_jour_mots(a.fait_le)
                       when a.type in ('point_suivi','rdv','appel','deplacement') then 'le ' || _bo_jour_mots(coalesce(a.rdv_le, a.echeance)) || ' à ' || _qf_heure(coalesce(a.rdv_le, a.echeance))
                       else 'd''ici le ' || _bo_jour_mots(a.echeance) end,
          'rendez_vous', a.type in ('point_suivi','rdv','appel','deplacement') and a.etat = 'a_faire',
          'objet', (select jsonb_strip_nulls(jsonb_build_object('type', o.type, 'ref', o.ref, 'titre', o.titre, 'detail', o.detail))
                      from demande_message_objets o where o.accompagnement_id = a.id and o.message_id is not null order by o.cree_le desc limit 1)))
          order by (a.etat = 'fait'), a.echeance), '[]')
        from accompagnement a where a.demande_id = d.id and a.visible_famille and a.libelle_famille is not null and a.etat in ('a_faire','fait')),
    'annonces', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', n.id, 'nature', n.nature, 'etat', n.etat, 'niveau', n.niveau, 'texte', n.texte,
          'titre', n.titre, 'date_evenement', n.date_evenement, 'heure', n.heure, 'lieu_large', n.lieu_large, 'publiee_le', n.publiee_le))), '[]')
        from annonces_bonne_nouvelle n where n.demande_id = d.id),
    'bilan', (select jsonb_strip_nulls(jsonb_build_object('resultat', b.resultat, 'phrase', b.phrase, 'avis', b.avis, 'avis_le', b.avis_le,
          'avis_a_donner', b.avis is null and b.avis_demande_le is not null, 'deuil', b.deuil)) from bilans_demande b where b.demande_id = d.id),
    'temoignage', (select jsonb_build_object('id', t.id, 'statut', t.statut, 'forme', t.forme, 'texte', t.texte_famille)
                     from temoignages t where t.demande_id = d.id and t.statut <> 'retire' order by t.cree_le desc limit 1),
    'chronologie', chronologie_demande(p_demande, 8)));
end $function$;

-- ---------------------------------------------------------------- 8. Le suivi (ancienne vue) dit la même chose
CREATE OR REPLACE FUNCTION public.suivi_demande(p_id uuid)
 RETURNS TABLE(referent_prenom text, pole_nom text, statut text, delai_texte text, en_retard boolean, numero text, echeance_le timestamp with time zone, attendu_de text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (qui_fait_quoi) attendu_de, échéance et retard viennent de _qui_agit : après une réponse, l'échéance est le prochain rendez-vous
  -- fixé (sinon aucune) ; plus de « réponse d'ici samedi » recalculé à +72 h qui contredit l'appel promis
  select _bo_prenom(d.referent_id), o.nom, d.statut::text,
         case when d.statut in ('resolue','close') then null else qa->>'echeance_mots' end,
         case when d.statut in ('resolue','close') then false else coalesce((qa->>'en_retard')::boolean, false) end,
         d.numero, (qa->>'echeance')::timestamptz,
         case when qa->>'cote' = 'famille' then 'famille' when d.statut in ('resolue','close') then dp.attendu_de else 'equipe' end
    from demandes d
    left join poles o on o.id = d.pole_id
    left join demande_parcours dp on dp.demande_id = d.id
    cross join lateral (select public._qui_agit(d) as qa) q
   where d.id = p_id and _est_famille_demande(p_id);
$function$;

-- ---------------------------------------------------------------- 9. Fonctions reprises (patchs relus)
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
                             or (d.referent_id = auth.uid() and not coalesce(d.sante, false) and est_presidence())), false));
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

CREATE OR REPLACE FUNCTION public.liste_demandes(p_vue text DEFAULT 'a_moi'::text, p_filtres jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) chaque ligne dit si c'est un deuil (deuil)
-- (qui_fait_quoi) vue « en_attente » (sans référent depuis plus de 24 h : direction du pôle ; plus de 48 h : présidence et bureau),
-- groupe « sans_referent » en tête ; chaque ligne dit depuis quand elle attend (attente_h) et quand la famille a écrit
declare moi uuid := auth.uid(); bureau boolean; r record; pc jsonb; ligne jsonb; g text; lignes jsonb := '{}'; ordre text[];
        titres jsonb; out jsonb := '[]'; k text; mes_poles text[]; n_ouvertes int := 0; n_bloquees int := 0; n_retard int := 0;
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  select coalesce(array_agg(pole_id), '{}') into mes_poles from pole_membres where profil_id = moi and fonction <> 'jeune_releve';
  if p_vue not in ('a_moi','mon_pole','a_prendre','toutes','terminees','en_attente') then raise exception 'Vue inconnue.'; end if;
  if p_vue = 'toutes' and not bureau then p_vue := 'mon_pole'; end if;
  for r in
    select d.* from demandes d
     where case p_vue
             when 'a_moi' then d.statut not in ('resolue','close') and (d.referent_id = moi or exists (select 1 from accompagnement a where a.demande_id = d.id
                                and a.etat = 'a_faire' and a.responsable_id = moi))
             when 'mon_pole' then d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
             when 'a_prendre' then d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
             when 'toutes' then d.statut not in ('resolue','close')
             when 'en_attente' then d.statut not in ('resolue','close') and d.referent_id is null and d.created_at < now() - interval '24 hours'
                  and (dirige_le_pole(case when coalesce(d.sante, false) then 'solidarite' else d.pole_id end)
                       or (d.created_at < now() - interval '48 hours' and not coalesce(d.sante, false) and (est_presidence() or est_gouvernement())))
             else d.statut in ('resolue','close') and d.updated_at > now() - interval '90 days'
                  and (d.pole_id = any(mes_poles) or d.referent_id = moi or bureau) end
       and (nullif(p_filtres->>'pole', '') is null or d.pole_id = p_filtres->>'pole')
       and (nullif(p_filtres->>'service_id', '') is null or d.service_id = p_filtres->>'service_id')
     order by d.created_at
  loop
    continue when niveau_demande(r.id) not in ('complet','supervision','resume');
    pc := prochaine_chose(r.id);
    continue when nullif(p_filtres->>'c_est_a', '') is not null and pc->>'c_est_a' is distinct from p_filtres->>'c_est_a';
    continue when coalesce((p_filtres->>'en_retard')::boolean, false) and coalesce((pc->>'en_retard_jours')::int, 0) = 0;
    g := case when p_vue = 'en_attente' then 'sans_referent' else _bo_groupe(pc->>'regle') end;
    ligne := jsonb_strip_nulls(jsonb_build_object('demande_id', r.id, 'numero', r.numero, 'prenom', _bo_prenom(r.auteur_id),
      'pour', case when r.pour_personne_id is not null and niveau_demande(r.id) = 'complet'
                   then (select initcap(split_part(coalesce(x.prenom, ''), ' ', 1)) from personnes x where x.id = r.pour_personne_id) end,
      'motif', coalesce(r.motif, r.objet), 'ville', case when niveau_demande(r.id) = 'complet' then (select ville from profils where id = r.auteur_id) end,
      'pole_id', r.pole_id, 'pole_nom', (select nom from poles where id = r.pole_id), 'etat', pc->>'etat', 'etat_mot', pc->>'etat_mot',
      'suivie_par', pc->'suivie_par', 'c_est_a', pc->>'c_est_a', 'c_est_a_mot', pc->>'c_est_a_mot', 'elle_doit', pc->'elle_doit',
      'prochaine', jsonb_build_object('regle', pc->>'regle', 'type', pc->>'type', 'titre', pc->>'titre', 'raison', pc->>'raison',
                                      'bouton', pc->>'bouton', 'cible_id', pc->>'cible_id', 'echeance', pc->>'echeance',
                                      'peut_prendre', (pc->>'peut_prendre')::boolean, 'peut_confier', (pc->>'peut_confier')::boolean),
      'urgent', (pc->>'urgent')::boolean, 'deuil', coalesce((pc->>'deuil')::boolean, false), 'en_retard_jours', (pc->>'en_retard_jours')::int, 'groupe', g, 'cree_le', r.created_at,
      'attente_h', (pc->>'attente_h')::int, 'famille_a_ecrit_le', pc->>'famille_a_ecrit_le'));
    lignes := jsonb_set(lignes, array[g], coalesce(lignes->g, '[]') || ligne);
    if g <> 'terminees' then n_ouvertes := n_ouvertes + 1; end if;
    if g = 'bloquees' then n_bloquees := n_bloquees + 1; end if;
    if coalesce((pc->>'en_retard_jours')::int, 0) > 0 then n_retard := n_retard + 1; end if;
  end loop;
  ordre := array['urgent','sans_referent','points_du_jour','bloquees','ont_avance','a_nous','plus_tard','a_prendre','terminees'];
  titres := jsonb_build_object(
    'urgent', jsonb_build_array('Urgent', 'Toujours en premier.'),
    'sans_referent', jsonb_build_array('Personne ne les a prises', 'Sans référent depuis plus de 24 h : prenez-la ou confiez-la.'),
    'points_du_jour', jsonb_build_array('Points de suivi à faire aujourd''hui', 'Ses réponses cochent ses démarches.'),
    'bloquees', jsonb_build_array('Familles bloquées', 'Une aide à donner : expliquer, orienter, mobiliser.'),
    'ont_avance', jsonb_build_array('Familles qui ont avancé', 'Elles ont coché une étape ou écrit depuis le dernier point.'),
    'a_nous', jsonb_build_array('À nous d''agir', 'Une chose à faire pour l''équipe.'),
    'plus_tard', jsonb_build_array('Elles avancent, prochain point plus tard', 'C''est à la famille ou à un service. Rien à faire avant la date.'),
    'a_prendre', jsonb_build_array('À prendre', 'Personne ne suit encore.'),
    'terminees', jsonb_build_array('Terminées', 'Réglées ou fermées depuis 90 jours.'));
  foreach k in array ordre loop
    if lignes ? k then
      out := out || jsonb_build_object('cle', k, 'titre', titres->k->>0, 'aide', titres->k->>1, 'nombre', jsonb_array_length(lignes->k), 'lignes', lignes->k);
    end if;
  end loop;
  return jsonb_build_object('vue', p_vue,
    'compteurs', jsonb_build_object(
      'a_moi', (select count(*) from demandes d where d.statut not in ('resolue','close') and (d.referent_id = moi
                  or exists (select 1 from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.responsable_id = moi))),
      'mon_pole', (select count(*) from demandes d where d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
                     and (not coalesce(d.sante, false) or d.referent_id = moi or dirige_le_pole(d.pole_id))),
      'a_prendre', (select count(*) from demandes d where d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
                     and (not coalesce(d.sante, false) or dirige_le_pole(d.pole_id))),
      'toutes', case when bureau then (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)) end),
    'groupes', out,
    'resume', jsonb_build_object('ouvertes', n_ouvertes, 'bloquees', n_bloquees, 'en_retard', n_retard));
end $function$;

CREATE OR REPLACE FUNCTION public.ma_journee()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) arrivees_liste : les cartes d'arrivée (arrivees reste le nombre à saluer)
-- (qui_fait_quoi) « Personne ne les a prises » (sans référent depuis plus de 24 h) juste après l'urgent, sans doublon dans « À prendre » ;
-- un rendez-vous déjà « À heure fixe » n'est pas répété dans « À nous d'agir » ; bureau.sans_referent_24h pour le compteur en tête
declare l_att jsonb; ids_att text[] := '{}'; ids_rdv text[] := '{}'; moi uuid := auth.uid(); l_moi jsonb; l_prendre jsonb; rdv jsonb; maison jsonb; bureau boolean; g jsonb; groupes jsonb := '[]';
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  l_moi := liste_demandes('a_moi', '{}');
  l_prendre := liste_demandes('a_prendre', '{}');
  l_att := liste_demandes('en_attente', '{}');
  select coalesce(array_agg(x->>'demande_id'), '{}') into ids_att
    from jsonb_array_elements(l_att->'groupes') gg, jsonb_array_elements(gg->'lignes') x;
  select coalesce(jsonb_agg(jsonb_build_object('accompagnement_id', a.id, 'demande_id', a.demande_id, 'numero', d.numero, 'type', 'rdv',
           'titre', a.libelle, 'prenom', _bo_prenom(d.auteur_id), 'quand', coalesce(a.rdv_le, a.echeance), 'lieu', a.lieu,
           'heure', _bo_heure_mots(coalesce(a.rdv_le, a.echeance))) order by coalesce(a.rdv_le, a.echeance)), '[]') into rdv
    from accompagnement a join demandes d on d.id = a.demande_id
   where a.responsable_id = moi and a.etat = 'a_faire' and a.type in ('rdv','appel','deplacement')
     and (coalesce(a.rdv_le, a.echeance) at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date;
  select coalesce(jsonb_agg(z), '[]') into maison from (
    select jsonb_build_object('type', 'mobiliser', 'genre', 'annonce', 'annonce_id', n.id, 'demande_id', n.demande_id, 'numero', d.numero,
             'prenom', _bo_prenom(d.auteur_id), 'nature', n.nature, 'etat', n.etat,
             'titre', _bo_prenom(d.auteur_id) || ' a coché « Annoncer aux membres »', 'bouton', case when n.etat = 'validee' then 'Publier' else 'Relire avec elle' end) z
      from annonces_bonne_nouvelle n join demandes d on d.id = n.demande_id
     where n.etat in ('demandee','a_relire','validee') and (d.referent_id = moi or (n.etat = 'validee' and (dirige_le_pole(d.pole_id) or dirige_le_pole('communication'))))
    union all
    select jsonb_build_object('type', 'relais', 'genre', 'relais', 'accompagnement_id', (x->>'id')::uuid, 'demande_id', (x->>'demande_id')::uuid,
             'numero', x->>'numero', 'titre', x->>'libelle', 'raison', 'Demandé par le pôle ' || coalesce(x->>'pole_origine_nom', ''),
             'demande_par', x->>'demande_par', 'quand', x->>'echeance', 'relais_statut', x->>'relais_statut',
             'bouton', case when x->>'relais_statut' = 'envoye' then 'Accepter' else 'Répondre' end)
      from jsonb_array_elements(relais_recus()) x) y;
  select coalesce(array_agg(x->>'accompagnement_id'), '{}') into ids_rdv from jsonb_array_elements(rdv) x;
  -- les groupes de la journée, dans l'ordre fixe
  for g in select * from jsonb_array_elements(l_moi->'groupes') loop
    continue when g->>'cle' in ('plus_tard','terminees','a_prendre');
    g := jsonb_set(g, '{lignes}', coalesce((select jsonb_agg(x) from jsonb_array_elements(g->'lignes') x
                                              where coalesce(x->'prochaine'->>'cible_id', '') <> all(ids_rdv)), '[]'));
    g := jsonb_set(g, '{nombre}', to_jsonb(jsonb_array_length(g->'lignes')));
    continue when jsonb_array_length(g->'lignes') = 0;
    groupes := groupes || g;
  end loop;
  if jsonb_array_length(rdv) > 0 then
    groupes := jsonb_build_array(jsonb_build_object('cle', 'heure_fixe', 'titre', 'À heure fixe', 'aide', 'Rendez-vous du jour, par heure.', 'nombre', jsonb_array_length(rdv), 'items', rdv)) || groupes;
  end if;
  if jsonb_array_length(maison) > 0 then
    groupes := groupes || jsonb_build_object('cle', 'pour_la_maison', 'titre', 'Pour la maison', 'aide', 'Annonces à relire, relais des autres pôles.', 'nombre', jsonb_array_length(maison), 'items', maison);
  end if;
  for g in select * from jsonb_array_elements(l_prendre->'groupes') loop
    g := jsonb_set(g, '{lignes}', coalesce((select jsonb_agg(x) from jsonb_array_elements(g->'lignes') x where (x->>'demande_id') <> all(ids_att)), '[]'));
    g := jsonb_set(g, '{nombre}', to_jsonb(jsonb_array_length(g->'lignes')));
    continue when jsonb_array_length(g->'lignes') = 0;
    groupes := groupes || g;
  end loop;
  for g in select * from jsonb_array_elements(l_att->'groupes') loop
    groupes := groupes || g;
  end loop;
  -- l'urgent toujours en premier, puis ce que personne n'a pris depuis plus de 24 h
  select coalesce(jsonb_agg(x order by case x->>'cle' when 'urgent' then 0 when 'sans_referent' then 1 else 2 end), '[]') into groupes from jsonb_array_elements(groupes) x;
  return jsonb_build_object(
    'prenom', _bo_prenom(moi), 'jour', _bo_date_mots((now() at time zone 'Europe/Paris')::date),
    'groupes', groupes,
    'plus_tard', jsonb_build_object('nombre', (select count(*) from accompagnement a join demandes d on d.id = a.demande_id
                    where a.responsable_id = moi and a.etat = 'a_faire' and a.echeance > _bo_fin_du_jour() and a.echeance <= now() + interval '7 days'
                      and d.statut not in ('resolue','close')),
                  'prochaines', (select coalesce(jsonb_agg(jsonb_build_object('libelle', z.libelle, 'echeance', z.echeance, 'numero', z.numero)), '[]') from (
                      select a.libelle, a.echeance, d.numero from accompagnement a join demandes d on d.id = a.demande_id
                       where a.responsable_id = moi and a.etat = 'a_faire' and a.echeance > _bo_fin_du_jour() and d.statut not in ('resolue','close')
                       order by a.echeance limit 5) z)),
    'bureau', case when bureau then jsonb_build_object(
        'a_repartir', (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)
                         and (d.pole_id is null or d.referent_id is null) and d.created_at < now() - interval '24 hours'),
        'sans_referent_24h', (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)
                         and d.referent_id is null and d.created_at < now() - interval '24 hours'),
        'nouveaux_inscrits', (select count(*) from profils p where p.charte_signee_le is not null and p.accueilli_le is null
                                and p.efface_le is null and p.sortie_le is null)) end,
    'arrivees_liste', arrivees_recentes(),
    'arrivees', (select count(*) from jsonb_array_elements(arrivees_recentes()) x where not coalesce((x->>'coucou_fait')::boolean, false)),
    'engagement', (select jsonb_build_object('minutes', coalesce(sum(t.minutes), 0), 'familles', count(distinct t.demande_id),
                     'points', (select count(*) from points_suivi s where s.par = moi and s.le >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'))
                     from temps_donne t where t.profil_id = moi and t.statut in ('compte','valide')
                      and t.le >= date_trunc('month', now() at time zone 'Europe/Paris')::date));
end $function$;

CREATE OR REPLACE FUNCTION public.famille_demande(p_id uuid, p_action text, p_message text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (qui_fait_quoi) « Relancer » : dès que le délai est dépassé (_qui_agit.relance), une fois par 24 h ; la relance prévient la personne
-- qui suit (ou le pôle) ET la direction du pôle, au-dessus du plafond de notifications
declare qa jsonb; dest uuid[]; d demandes; msg text := nullif(left(btrim(coalesce(p_message, '')), 1000), ''); txt text; titre text;
begin
  if p_action is null or p_action not in ('annuler','reglee','relancer') then raise exception 'Action inconnue.'; end if;
  select * into d from demandes where id = p_id for update;
  if d.id is null or not _est_famille_demande(p_id) then raise exception 'Demande introuvable.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est déjà terminée.'; end if;
  if p_action = 'relancer' then
    if d.relancee_le is not null and d.relancee_le > now() - interval '24 hours' then
      raise exception 'Vous avez déjà relancé cette demande. Vous pourrez relancer à nouveau à partir du % (une relance par 24 h).',
        to_char((d.relancee_le + interval '24 hours') at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI') using hint = 'dk_relance_tot';
    end if;
    qa := _qui_agit(d);
    if not coalesce((qa->'relance'->>'possible')::boolean, false) then
      raise exception '%', case when qa->'relance'->>'des_mots' is not null
                                then 'Le délai de réponse n''est pas encore passé. Vous pourrez relancer ' || (qa->'relance'->>'des_mots') || '.'
                                else 'Pas besoin de relancer. ' || coalesce(qa->>'detail', 'La maison vous a répondu.') end
        using hint = 'dk_relance_tot';
    end if;
    update demandes set relancee_le = now() where id = d.id;
    txt := 'La famille relance la demande.';
    titre := 'La famille relance sa demande';
  elsif p_action = 'annuler' then
    update demandes set statut = 'close' where id = d.id;
    txt := 'La famille a annulé la demande.';
    titre := 'Demande annulée par la famille';
  else
    update demandes set statut = 'resolue' where id = d.id;
    txt := 'La famille indique que c’est réglé.';
    titre := 'Demande réglée selon la famille';
  end if;
  perform set_config('dk.sans_notif', '1', true);
  insert into demande_messages (demande_id, contenu, interne) values (d.id, txt || coalesce(E'\n' || msg, ''), false);
  perform set_config('dk.sans_notif', '0', true);
  dest := case when d.referent_id is not null then array[d.referent_id]
               else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end;
  if p_action = 'relancer' then
    dest := dest || _direction_pole(case when coalesce(d.sante, false) then 'solidarite' else d.pole_id end);
  end if;
  perform _notifier_equipe(dest,
    d, 'demande.famille_' || p_action,
    case when d.sante then 'Une demande confidentielle a du nouveau' else titre end,
    case when d.sante then null else left(d.objet, 140) end,
    'demande:' || d.id || ':famille:' || p_action || ':' || to_char(now(), 'YYYYMMDDHH24MI'),
    (case when p_action = 'relancer' and d.urgente then 2 else 1 end)::smallint, coalesce(d.sante, false));
  return case p_action when 'annuler' then 'close' when 'reglee' then 'resolue' else d.statut::text end;
end $function$;

CREATE OR REPLACE FUNCTION public._bo_variables(p_demande uuid, p_options jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) objet = _bo2_objet() (« le mariage de Moussa », « de votre fils », sinon « le mariage »)
-- (demandes_defauts) nous_faisons : « je vous envoie » + seulement les tâches expliquer/orienter qui ont un objet (_bo_objet_tache) ;
--                    jamais une tâche déjà jointe à un message programmé (_bo_taches_programmees)
-- (qui_fait_quoi) referent = la personne QUI ÉCRIT ; presentation et signature disent son vrai rôle (« président de la maison »,
-- « responsable du pôle Éducation ») et, si elle n'est pas la référente, qui reste le contact ; prochain_contact : le prochain
-- appel ou rendez-vous fixé, avec son heure
declare moi uuid; rw_du text; rw_role text; pres text; d demandes; pr profils; g text; v jsonb; proch accompagnement; nf text; vf text; vf1 text; s services_exterieurs; dernier timestamptz;
        rel accompagnement; appel_le timestamptz; ou text; prog uuid[];
begin
  select * into d from demandes where id = p_demande;
  select * into pr from profils where id = d.auteur_id;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.type in ('point_suivi','rdv','appel','deplacement') and a.etat = 'a_faire'
     and coalesce(a.rdv_le, a.echeance) >= now() order by coalesce(a.rdv_le, a.echeance) limit 1;
  moi := coalesce(auth.uid(), d.referent_id);
  select x.du_role, x.role into rw_du, rw_role from _qf_role(moi, d.pole_id) x;
  pres := coalesce(_bo_prenom(moi), 'l''équipe') || ', ' || rw_du
          || case when d.referent_id is null or d.referent_id = moi then ', et c''est moi qui vous accompagne'
                  else '. ' || coalesce(_bo_prenom(d.referent_id), 'La personne qui suit votre demande') || ' reste la personne qui vous accompagne' end;
  prog := _bo_taches_programmees(d.id);
  -- « De notre côté » : je vous envoie le guide, les fiches, les pistes (s'ils existent) ; puis ce que font les pôles et la maison (3 au plus)
  select concat_ws(', et ',
           'je vous envoie ' || string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t in ('expliquer','orienter')),
           string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t not in ('expliquer','orienter')))
    into nf from (
    select coalesce(a.libelle_famille, a.libelle) l, a.type t from accompagnement a
     where a.demande_id = d.id and a.etat = 'a_faire' and a.visible_famille and a.type <> 'point_suivi'
       and a.id <> all(prog)
       and (a.type not in ('expliquer','orienter') or _bo_objet_tache(a) is not null)
     order by (a.type in ('expliquer','orienter')) desc, a.echeance nulls last limit 3) z;
  nf := nullif(nf, '');
  select string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', '), min(z.l) filter (where z.r = 1) into vf, vf1 from (
    select coalesce(x.libelle_famille, x.libelle) l, row_number() over (order by b.ordre, x.ordre) r from demarches_famille x join demande_besoins b on b.id = x.besoin_id
     where x.demande_id = d.id and x.visible_famille and x.annule_le is null and x.etat in ('a_faire','en_cours','bloque') order by b.ordre, x.ordre limit 3) z;
  if nullif(p_options->>'service_id', '') is not null then
    select * into s from services_exterieurs where id::text = p_options->>'service_id' and actif;
  end if;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' order by a.cree_le desc limit 1;
  select max(le) into appel_le from points_suivi where demande_id = d.id and resultat = 'jointe';
  select greatest(max(m.created_at), (select max(le) from points_suivi where demande_id = d.id and resultat = 'jointe')) into dernier
    from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false);
  ou := case when proch.mode is not null or proch.type <> 'point_suivi' then 'à ' || _qf_heure(coalesce(proch.rdv_le, proch.echeance))
             when proch.creneau is not null then proch.creneau
             when proch.echeance is null then null
             when extract(hour from proch.echeance at time zone 'Europe/Paris') >= 16 then 'en fin d''après-midi'
             when extract(hour from proch.echeance at time zone 'Europe/Paris') < 12 then 'dans la matinée'
             else 'en début d''après-midi' end;
  v := jsonb_build_object(
    -- forme d'adresse : le prénom ; dès 60 ans, le référent choisit (« Madame » ou « Monsieur » + nom) : jamais « Tonton » ni « Tata » par l'outil
    'appel', case when pr.date_naissance is not null and pr.date_naissance <= current_date - interval '60 years' then null else _bo_prenom(d.auteur_id) end,
    'referent', _bo_prenom(moi),
    'presentation', pres,
    'signature', coalesce(_bo_prenom(moi), 'L''équipe') || ', ' || rw_role || ', Diémé Kunda',
    'role', rw_role,
    'pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = d.pole_id),
    'objet', _bo2_objet(p_demande),
    'ouverture', (select phrase from phrases_famille where guide_cle = g and option = '__ouverture__'),
    'dit', _bo_dit(p_demande),
    'dit_court', lower(left(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), 1)) || substr(regexp_replace(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), '\.$', ''), 2),
    'nous_faisons', nf, 'vous_faites', vf, 'vous_faites_1', lower(left(vf1, 1)) || substr(vf1, 2),
    'prochain_contact', case when proch.id is not null then 'le ' || _bo_jour_mots(coalesce(proch.rdv_le, proch.echeance)) || coalesce(' ' || ou, '') end,
    'jour_appel', case when appel_le is null then null when (appel_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date
                       then 'ce ' || case when extract(hour from appel_le at time zone 'Europe/Paris') >= 18 then 'soir' else 'jour' end
                       else _bo_jour_mots(appel_le) end,
    'service', s.nom, 'service_adresse', s.adresse, 'service_horaires', s.horaires,
    'service_tel', case when s.telephone is not null then 'Téléphone : ' || s.telephone || '.' end,
    'a_emporter', case when cardinality(s.a_apporter) > 0 then array_to_string(s.a_apporter[1:4], ', ') end,
    'autre_pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = rel.pole_relais),
    'objet_relais', (select lower(left(coalesce(b.libelle_famille, b.libelle), 1)) || substr(coalesce(b.libelle_famille, b.libelle), 2)
                       from demande_besoins b where b.id = rel.besoin_id),
    'date_relais', case when rel.echeance is not null then 'le ' || _bo_jour_mots(rel.echeance) end,
    'ce_que_je_garde', 'tout le reste',
    'reste', case when vf1 is null then 'Vous n''avez plus rien à faire.' else 'Il vous reste seulement : ' || lower(left(vf1, 1)) || substr(vf1, 2) || '.' end,
    'date_dernier_echange', _bo_date_mots((coalesce(dernier, d.created_at) at time zone 'Europe/Paris')::date),
    'responsable_pole', (select _bo_prenom(m.profil_id) from pole_membres m where m.pole_id = d.pole_id and m.fonction = 'responsable' limit 1));
  -- ce que la personne qui envoie a choisi ou écrit (document, résultat, raison…) l'emporte
  return v || coalesce(p_options - 'service_id', '{}');
end $function$;

CREATE OR REPLACE FUNCTION public._valeurs_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (qui_fait_quoi) prenom : le prénom entier (« Mamadou Lamine »), jamais le premier mot seulement
declare d demandes; v_cle text; g guides; vp boolean; v_rep text; v_q text; v_pr text; v_pm text; v_t text; v_i text; v_sol text;
begin
  select * into d from demandes where id = p_demande;
  v_cle := _parcours_de_demande(p_demande);
  select gg.* into g from parcours p join guides gg on gg.cle = p.guide_cle where p.cle = v_cle;
  vp := voit_pieces(p_demande);
  select string_agg('- ' || coalesce(qq.q->>'label', e.key) || ' : ' ||
                    case when jsonb_typeof(e.value) = 'array' then (select string_agg(x, ', ') from jsonb_array_elements_text(e.value) x)
                         else e.value #>> '{}' end, E'\n')
    into v_rep
    from jsonb_each(case when jsonb_typeof(d.reponses) = 'object' then d.reponses - 'accord_personne' else '{}'::jsonb end) e
    left join lateral (select q from jsonb_array_elements(coalesce(g.questions, '[]'::jsonb)) q where q->>'id' = e.key limit 1) qq on true
   where e.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb);
  -- questions de l'étape : jamais une question à laquelle la famille a déjà répondu (payload.reponse_cle)
  select string_agg('- ' || (a.payload->>'texte'), E'\n' order by a.ordre) into v_q
    from actions_types a where a.parcours_cle = v_cle and a.actif and a.type = 'question'
     and not (coalesce(a.payload->>'reponse_cle', '') <> '' and coalesce(d.reponses ? (a.payload->>'reponse_cle'), false));
  if vp then
    select string_agg('- ' || coalesce(x.libelle, x.nature), E'\n') into v_pr from demande_pieces x where x.demande_id = p_demande and x.etat in ('recue','acceptee') and x.chemin is not null;
  else
    select case when count(*) > 0 then '- ' || count(*) || ' document(s)' end into v_pr from demande_pieces x where x.demande_id = p_demande and x.etat in ('recue','acceptee') and x.chemin is not null;
  end if;
  select string_agg('- ' || coalesce(x.libelle, x.nature), E'\n') into v_pm from demande_pieces x where x.demande_id = p_demande and x.etat in ('demandee','a_refaire');
  select string_agg('- ' || t.libelle, E'\n' order by t.ordre) into v_t from taches_famille t where t.demande_id = p_demande and t.faite_le is null and t.annulee_le is null;
  select string_agg('- ' || t.libelle_famille, E'\n' order by t.cree_le) into v_i from taches_internes t
   where t.demande_id = p_demande and t.statut = 'a_faire' and t.libelle_famille is not null;
  select nullif(btrim(p.solution_famille), '') into v_sol from parcours p where p.cle = v_cle;
  return jsonb_build_object(
    'prenom', _bo_prenom(d.auteur_id),
    'motif', coalesce(d.motif, d.objet),
    'numero', d.numero,
    'accompagnant', (select coalesce(nullif(btrim(pr.prenom), ''), nom_affiche(auth.uid())) from profils pr where pr.id = auth.uid()),
    'reponses', v_rep, 'questions', v_q, 'pieces_recues', v_pr, 'pieces_manquantes', v_pm, 'taches', v_t, 'interne', v_i,
    'solution', v_sol,
    'bloc_reponses', case when v_rep is not null then 'Voici ce que vous nous avez déjà indiqué, pour ne rien vous redemander :' || E'\n' || v_rep else '' end,
    'bloc_questions', case when v_q is not null then 'Pour bien vous aider, dites-nous si vous le pouvez :' || E'\n' || v_q else '' end,
    'bloc_pieces_recues', case when v_pr is not null then 'Merci, nous avons bien reçu :' || E'\n' || v_pr else '' end,
    'bloc_pieces_manquantes', case when v_pm is not null then 'Il nous manque encore :' || E'\n' || v_pm else '' end,
    'bloc_taches', case when v_t is not null then 'Il reste dans votre liste « Ce que vous devez faire » :' || E'\n' || v_t else '' end,
    'bloc_interne', case when v_i is not null then 'Ce que nous faisons de notre côté :' || E'\n' || v_i else '' end,
    'bloc_solution', case when v_sol is not null then 'Ce qui a été fait : ' || rtrim(v_sol, '.') || '.' else '' end);
end $function$;

CREATE OR REPLACE FUNCTION public.prochaine_etape(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (qui_fait_quoi) prenom_famille : le prénom entier
declare d demandes; v_cle text; dp demande_parcours;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  perform _initialiser_parcours(p_demande);
  select * into d from demandes where id = p_demande;
  select * into dp from demande_parcours where demande_id = p_demande;
  v_cle := dp.parcours_cle;
  return jsonb_build_object(
    'demande_id', d.id, 'numero', d.numero, 'statut', d.statut, 'urgente', coalesce(d.urgente, false), 'sante', coalesce(d.sante, false),
    'deuil', _est_deuil(d), 'motif', coalesce(d.motif, d.objet),
    'prenom_famille', _bo_prenom(d.auteur_id),
    'accord_annonce', _accord_annonce(d.id),
    'prefere_oral', exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false)
                             and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)'),
    'referent_id', d.referent_id, 'guide_pieces', (select g.pieces from parcours p join guides g on g.cle = p.guide_cle where p.cle = v_cle),
    'peut_ajuster', dirige_le_pole(d.pole_id) or d.referent_id = auth.uid(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', nom_affiche(m.profil_id), 'fonction', m.fonction)
                        order by (m.profil_id = auth.uid()) desc, nom_affiche(m.profil_id)), '[]'::jsonb)
                 from pole_membres m where m.pole_id = d.pole_id and m.fonction <> 'jeune_releve'
                  and (not coalesce(d.sante, false) or m.fonction in ('responsable','adjoint') or m.profil_id = d.referent_id)),
    'parcours', (select jsonb_build_object('cle', p.cle, 'libelle', p.libelle, 'objectif', p.objectif, 'critere_cloture', p.critere_cloture,
                        'pieces_mode', p.pieces_mode, 'alerte', p.alerte, 'statut', p.statut, 'relu_le', p.relu_le) from parcours p where p.cle = v_cle),
    'etape_courante', dp.etape_ordre, 'attendu_de', dp.attendu_de, 'echeance_le', dp.echeance_le,
    'en_retard', dp.echeance_le < now(), 'relances', dp.relances, 'remontee_le', dp.remontee_le,
    'etapes', (select coalesce(jsonb_agg(jsonb_build_object('ordre', e.ordre, 'code', e.code, 'titre', e.titre_equipe, 'attendu_de', e.attendu_de,
                        'delai_heures', e.delai_heures, 'delai_urgent_heures', e.delai_urgent_heures, 'note', e.delai_note) order by e.ordre), '[]'::jsonb)
                 from parcours_etapes e where e.parcours_cle = v_cle),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'etape', a.etape_ordre, 'type', a.type, 'libelle', a.libelle,
                        'payload', a.payload, 'modele', a.modele_cle, 'actif', a.actif, 'statut', a.statut) order by a.etape_ordre, a.ordre), '[]'::jsonb)
                 from actions_types a where a.parcours_cle = v_cle and a.statut <> 'archive'),
    'reponses_preparees', reponses_preparees(p_demande),
    'services', services_disponibles(p_demande),
    'fiches', (select coalesce(jsonb_agg(jsonb_build_object('cle', f.cle, 'titre', f.titre, 'etapes', f.etapes, 'a_garder', f.a_garder,
                        'lien', f.lien_officiel, 'source', f.source_titre, 'source_date', f.source_date, 'consultee_le', f.consultee_le,
                        'prochaine_revue', f.prochaine_revue, 'actif', f.actif, 'statut', f.statut)), '[]'::jsonb)
                 from fiches_demarches f where f.cle in (select a.payload->>'fiche' from actions_types a where a.parcours_cle = v_cle and a.type = 'envoyer_fiche')),
    'taches_famille', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'type', t.type, 'libelle', t.libelle, 'detail', t.detail, 'lien', t.lien,
                        'faite_le', t.faite_le, 'action_cle', t.action_cle, 'piece_id', t.piece_id, 'reponse', t.reponse, 'cree_le', t.cree_le) order by t.ordre, t.cree_le), '[]'::jsonb)
                 from taches_famille t where t.demande_id = p_demande and t.annulee_le is null),
    'taches_internes', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'genre', t.genre, 'libelle', t.libelle, 'libelle_famille', t.libelle_famille,
                        'responsable_id', t.responsable_id, 'responsable', nom_affiche(t.responsable_id), 'note', t.note, 'fait_le', t.fait_le,
                        'echeance', t.echeance, 'en_retard', t.statut = 'a_faire' and t.echeance < now(), 'statut', t.statut, 'resultat', t.resultat) order by t.echeance), '[]'::jsonb)
                 from taches_internes t where t.demande_id = p_demande and t.statut <> 'annule'),
    'deja_tente', (select coalesce(jsonb_agg(jsonb_build_object('le', t.fait_le, 'genre', t.genre, 'service', s.nom, 'resultat', t.resultat) order by t.fait_le desc), '[]'::jsonb)
                 from taches_internes t join demandes x on x.id = t.demande_id left join services_exterieurs s on s.id = t.service_id
                where t.statut = 'fait' and x.beneficiaire_id is not distinct from d.beneficiaire_id
                  and (d.beneficiaire_id is not null or x.id = d.id)
                  and peut_repondre_demande(x.id)),
    'actions_deja_faites', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null),
    'actions_en_attente', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null and t.faite_le is null),
    'pieces', case when voit_pieces(p_demande) then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'libelle', x.libelle,
                        'nature', x.nature, 'etat', x.etat)), '[]'::jsonb) from demande_pieces x where x.demande_id = p_demande
                        and (not x.confidentiel or x.chemin is null or coffre_acces(x.demande_id))) end,   -- (coffre_pieces)
    'nb_pieces', (select count(*) from demande_pieces x where x.demande_id = p_demande),
    'questions_deja_repondues', (select coalesce(jsonb_agg(k), '[]'::jsonb)
                 from jsonb_object_keys(case when jsonb_typeof(d.reponses) = 'object' then d.reponses else '{}'::jsonb end) k));
end $function$;

CREATE OR REPLACE FUNCTION public._bo_acc_json(a accompagnement, p_niveau text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (qui_fait_quoi) mode (appel, visite, visio, sur place) ; un rendez-vous n'est « en retard » que 2 h après l'heure (1 h pour un appel)
  select jsonb_strip_nulls(case when p_niveau = 'complet' then jsonb_build_object(
      'id', a.id, 'besoin_id', a.besoin_id, 'type', a.type, 'libelle', a.libelle, 'detail', a.detail, 'libelle_famille', a.libelle_famille,
      'visible_famille', a.visible_famille, 'etat', a.etat, 'condition', a.condition,
      'responsable', case when a.responsable_id is not null then jsonb_build_object('id', a.responsable_id, 'prenom', _bo_prenom(a.responsable_id)) end,
      'echeance', a.echeance, 'creneau', a.creneau, 'question', a.question, 'fiche_cle', a.fiche_cle,
      'service', (select jsonb_build_object('id', s.id, 'nom', s.nom) from services_exterieurs s where s.id = a.service_id),
      'niveau_orientation', a.niveau_orientation, 'retour_prevu_le', a.retour_prevu_le,
      'pole_relais', a.pole_relais, 'pole_relais_nom', (select nom from poles where id = a.pole_relais), 'relais_statut', a.relais_statut,
      'relais_reponse', a.relais_reponse, 'relais_motif', a.relais_motif, 'lieu', a.lieu, 'rdv_le', a.rdv_le,
      'exceptionnel_motif', a.exceptionnel_motif, 'personnes', a.personnes, 'duree_min', a.duree_min, 'resultat', a.resultat,
      'compte_rendu', a.compte_rendu, 'fait_le', a.fait_le, 'fait_par', _bo_prenom(a.fait_par), 'proposee', a.proposee,
      'mode', a.mode,
      'en_retard', a.etat = 'a_faire' and a.type <> 'relais' and a.echeance < now() - case when a.type in ('rdv','deplacement') then interval '2 hours'
                                                                                      when a.type in ('point_suivi','appel') then interval '1 hour' else interval '0' end)
    else jsonb_build_object('id', a.id, 'besoin_id', a.besoin_id, 'type', a.type, 'libelle', a.libelle, 'etat', a.etat,
      'responsable', case when a.responsable_id is not null then jsonb_build_object('id', a.responsable_id, 'prenom', _bo_prenom(a.responsable_id)) end,
      'echeance', a.echeance, 'pole_relais', a.pole_relais, 'pole_relais_nom', (select nom from poles where id = a.pole_relais) /* (bo2) */,
      'relais_statut', a.relais_statut, 'fait_le', a.fait_le) end) $function$;

-- ---------------------------------------------------------------- 10. Textes : se présenter et signer au nom de la personne qui écrit, planifier
update public.modeles_reponse_blocs set texte = 'Je m''appelle {presentation}.'
 where modele_cle = 'bo:accuse' and bloc = 'corps' and texte = 'Je m''appelle {referent}, du pôle {pole}, et c''est moi qui vous accompagne.';
update public.modeles_reponse_blocs set texte = '{signature}'
 where bloc = 'signature' and texte = '{referent}, pôle {pole}, Diémé Kunda';
update public.regles_prochaine_chose set titre = 'Planifier le prochain appel avec {prenom}', bouton = 'Planifier un appel'
 where code = 'sans_date' and titre = 'Fixer le prochain point avec {prenom}' and bouton = 'Fixer un point';

-- droits des fonctions remplacées (inchangés, redits)
revoke all on function public._bo_variables(uuid, jsonb), public._valeurs_demande(uuid), public._bo_dit(uuid), public._bo_prenom(uuid),
  public._bo_acc_json(public.accompagnement, text) from public, anon;
revoke all on function public.espace_demande(uuid), public.suivi_demande(uuid), public.prochaine_chose(uuid), public.liste_demandes(text, jsonb),
  public.ma_journee(), public.famille_demande(uuid, text, text), public.prochaine_etape(uuid) from public, anon;
grant execute on function public.espace_demande(uuid), public.suivi_demande(uuid), public.prochaine_chose(uuid), public.liste_demandes(text, jsonb),
  public.ma_journee(), public.famille_demande(uuid, text, text), public.prochaine_etape(uuid) to authenticated;

commit;
