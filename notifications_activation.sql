-- =====================================================================================================================
-- notifications_activation.sql : faire SONNER les téléphones (décision du président, 28/12, 18 h 09).
-- À appliquer après : …, presidence_prendre (ef16a1a8…), registre_activites (5b4d4ac8…). Idempotent (create or replace), begin/commit.
-- Retour arrière : notifications_activation.retour_arriere.sql (remet _notif_trier, notifications_a_envoyer et _notif_defaut tels qu'en production,
-- retire les fonctions ajoutées).
--
-- Constat : 2 membres sur 11 ont un abonnement (abonnements_push) ; les autres voient tout dans la cloche, mais rien ne sonne.
-- Ce que le lot donne :
--   envoyer_notification_test()            : « M'envoyer une notification de test ». Une ligne dans notifications pour soi seul
--                                            (type test.notification, catégorie Messages, priorité haute, aucun contenu privé),
--                                            3 essais par heure au plus. Elle part TOUT DE SUITE, même pendant les heures calmes et
--                                            même si « Messages » est coupé : c'est la personne qui la demande (documenté ici et
--                                            dans _notif_trier). Jamais d'e-mail, jamais comptée dans le plafond du jour.
--   notification_test_a_envoyer(jeton, p)  : pour la route serveur /api/notifier/essai (session de la personne vérifiée côté
--   notification_test_envoyee(jeton, …)      serveur, jeton PUSH_SECRET jamais envoyé au navigateur) : réserve les essais en attente
--                                            de CETTE personne (et seulement les essais), puis note le résultat. Sans la route,
--                                            l'envoi toutes les 2 minutes (pg_cron → /api/notifier) les envoie comme avant.
--   notifications_telephones()             : présidence, secrétariat, direction du pôle Communication. Combien d'adultes reçoivent
--                                            les notifications sur au moins un appareil, et la liste nominative de ceux à relancer
--                                            (prénom, nom, numéro de membre, date de la dernière relance). Aucun détail d'appareil,
--                                            aucune adresse. Les mineurs ne sont jamais listés (leurs parents s'en occupent).
--   relancer_notifications(p_profils)      : « Relancer » : une notification « Activez les notifications sur votre téléphone »
--                                            (compte.notifications_a_activer) par la voie normale (notifier → _notif_trier) :
--                                            heures calmes 21 h – 8 h, plafond du jour, désinscription des e-mails respectés ; e-mail
--                                            sans texte (titre + lien) ; une relance par personne tous les 7 jours au plus ; tracé au journal.
--   _notif_trier (modifiée, 2 lignes)      : test.notification traitée comme l'essai d'avant (compte.essai), dans « Messages ».
--   notifications_a_envoyer (1 champ)      : renvoie aussi 'type'. La route en déduit l'urgence Web Push (constat de 18 h 21 :
--                                            un essai reçu sur iPhone sans sonnerie, envoyé en urgency 'normal' = apns-priority 5).
--                                            Règle unique dans lib/push-urgence.ts : 'high' pour ce qui doit sonner (messages, demandes,
--                                            famille, deuil/urgence, rappels, test…), 'normal' pour les résumés et annonces générales.
--   _notif_defaut (modifiée, 1 ligne)     : décision du président (28/12, « Tout sonne tout de suite ») : Activités, Annonces de la
--                                            maison et « Pour vous » sonnent tout de suite par défaut (avant : résumé du soir).
--                                            Seulement pour qui n'a jamais réglé la catégorie (preferences_notif garde la main) ;
--                                            plafond du jour (6) et heures calmes 21 h – 8 h inchangés (décidés par _notif_trier).
-- Ce que le lot ne change pas : notification_essai() (l'écran d'avant l'appelle encore), les tables (aucune colonne ajoutée,
-- rien de plus n'est stocké), les choix déjà enregistrés par un membre.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Garde : _notif_trier doit être celle de la production (ou déjà ce lot)
do $$
declare h text := md5(pg_get_functiondef('public._notif_trier()'::regprocedure));
begin
  if h not in ('78851a9cc019d827a3435f5164ae0e91', '986d050fc032ec5ffb8c7a18fc62e2e1') then
    raise exception 'notifications_activation : _notif_trier a changé depuis la lecture de la production (md5 %). Relire avant d''appliquer.', h;
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Le tri des notifications : le test part comme l'essai, dans « Messages »
CREATE OR REPLACE FUNCTION public._notif_trier()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t timestamptz := _dk_maintenant(); r reglages_notif; p preferences_notif; d record; x notifications;
        v_mode text; v_email boolean; n_jour int; fin timestamptz; base text; tz text;
begin
  if coalesce(current_setting('dk.notif_brute', true), '') = '1' then return new; end if;   -- échappatoire (reprise de données)
  if session_user = 'postgres' and nullif(current_setting('dk.horloge', true), '') is not null then new.creee_le := t; end if;
  new.categorie := _categorie_notif(new.type, new.url);
  new.urgente := _notif_est_urgente(new.type, new.priorite, new.corps);

  -- a. Anti-doublon : une clé déjà vue (même fusionnée dans un fil) ne crée rien
  if new.cle is not null and exists (select 1 from notifications n where n.profil_id = new.profil_id
                                       and (n.cle = new.cle or new.cle = any(n.cles_fusionnees))) then
    return null;
  end if;

  -- Notification d'essai (« M'envoyer une notification d'essai ») : part tout de suite, sans e-mail
  -- notifications_activation : « M'envoyer une notification de test » (test.notification) part de la même façon, dans « Messages »,
  -- tout de suite, même la nuit et même si la catégorie est coupée (la personne l'a demandée), jamais par e-mail.
  if new.type in ('compte.essai', 'test.notification') then
    new.categorie := case when new.type = 'test.notification' then 'messages' else 'demandes' end;
    new.urgente := false; new.email_permis := false; return new;
  end if;

  -- b. Regroupement par fil (comme « 3 nouveaux messages ») : même personne, même type, même adresse, pas encore lue, < 12 h
  --    (une urgence ne se regroupe qu'avec le même fil dans le quart d'heure : deux messages d'affilée = une sonnerie)
  if new.categorie <> 'resume' then
    select * into x from notifications n
     where n.profil_id = new.profil_id and n.type = new.type and n.url = new.url and n.lue_le is null
       and n.creee_le > t - case when new.urgente then interval '15 minutes' else interval '12 hours' end
       and n.resume_id is null                                                  -- un fil déjà résumé n'est plus prolongé
     order by n.creee_le desc limit 1 for update;
    if x.id is not null then
      base := regexp_replace(x.titre, ' \(\d+\)$', '');
      update notifications set nombre = x.nombre + 1,
             titre = left(base, 112) || ' (' || (x.nombre + 1) || ')',
             corps = coalesce(new.corps, x.corps),
             creee_le = t,
             cles_fusionnees = case when new.cle is null then x.cles_fusionnees else array_append(x.cles_fusionnees, new.cle) end
       where id = x.id;
      return null;                -- pas de nouvelle sonnerie : le fil remonte en haut de la cloche
    end if;
  end if;

  -- c. Réglages de la personne
  select * into r from reglages_notif where profil_id = new.profil_id;
  if r.profil_id is null then
    r.heures_calmes := true; r.calme_debut := 21; r.calme_fin := 8; r.email_actif := true; r.plafond_jour := 6;
  end if;
  tz := _fuseau_de(new.profil_id);
  if new.categorie = 'resume' then
    v_mode := 'immediat'; v_email := true;
  else
    select * into p from preferences_notif where profil_id = new.profil_id and categorie = new.categorie;
    if p.profil_id is not null then v_mode := p.mode_push; v_email := p.email;
    else select * into d from _notif_defaut(new.categorie, new.type, new.profil_id); v_mode := d.mode_push; v_email := d.email;
    end if;
  end if;
  if new.urgente then v_mode := 'immediat'; v_email := true; end if;
  new.email_permis := coalesce(r.email_actif, true) and coalesce(v_email, false);

  -- d. Téléphone
  if v_mode = 'jamais' then
    new.push_le := t; new.push_etat := 'coupee_reglage';
  elsif v_mode = 'resume' then
    new.push_le := t; new.push_etat := 'au_resume';
  elsif not new.urgente and new.categorie <> 'resume' then
    select count(*) into n_jour from notifications n
     where n.profil_id = new.profil_id and not n.urgente and coalesce(n.categorie, '') <> 'resume' and n.type not in ('compte.essai', 'test.notification')
       and n.creee_le >= (date_trunc('day', t at time zone tz) at time zone tz)
       and (n.push_etat is null or n.push_etat in ('envoye','sans_appareil'));
    if n_jour >= coalesce(r.plafond_jour, 6) then
      new.push_le := t; new.push_etat := 'plafond';
    end if;
  end if;
  if new.push_le is null and not new.urgente and coalesce(r.heures_calmes, true) then
    fin := _fin_heures_calmes(t, coalesce(r.calme_debut, 21)::smallint, coalesce(r.calme_fin, 8)::smallint, tz);
    if fin is not null then new.envoi_prevu_le := fin; end if;
  end if;
  if new.push_le is not null then new.email_permis := false; end if;   -- pas d'e-mail à l'unité pour ce qui ne sonne pas (le résumé s'en charge)
  return new;
exception when others then
  raise log '_notif_trier : %', sqlerrm;   -- jamais bloquer une notification
  return new;
end $function$;

-- ---------------------------------------------------------------- 1 bis. La file d'envoi donne aussi le type (règle de sonnerie de la route)
do $$
declare h text := md5(pg_get_functiondef('public.notifications_a_envoyer(text)'::regprocedure));
begin
  if h not in ('c5ea70f069ec69a2e5f6ede194589db7', '372cb902c45b6bf2fbe219fd77df093a') then
    raise exception 'notifications_activation : notifications_a_envoyer a changé depuis la lecture de la production (md5 %). Relire avant d''appliquer.', h;
  end if;
end $$;
CREATE OR REPLACE FUNCTION public.notifications_a_envoyer(p_jeton text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi');
begin
  if s is null or p_jeton is null or p_jeton is distinct from s then raise exception 'Jeton invalide'; end if;
  update notifications set push_le = now(), push_etat = 'expiree'
   where push_le is null and creee_le <= now() - interval '3 days';
  perform _preparer_envois();
  -- notifications_activation : 'type' ajouté pour la règle de sonnerie de la route (lib/push-urgence.ts) ; rien d'autre ne change
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'type', n.type, 'titre', n.titre, 'corps', case when n.sensible then null else n.corps end, 'url', n.url,
             'priorite', n.priorite, 'sensible', n.sensible, 'categorie', n.categorie, 'urgente', n.urgente,
             'abonnements', coalesce((select jsonb_agg(jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth))
                                        from abonnements_push a where a.profil_id = n.profil_id), '[]'::jsonb),
             -- V8 : pas d'adresse = pas d'e-mail (réglage, désinscription, ou notification qui ne sonne pas)
             'email', case when n.email_permis then coalesce(nullif(btrim(p.email), ''), u.email::text) end,
             -- V8 : corps de l'e-mail sans contenu privé (demandes, équipe, messages, engagement) : titre + lien seulement
             'email_corps', case when n.sensible or n.categorie in ('demandes','equipe','messages','engagement') then null else n.corps end,
             'desabonnement', (select rn.jeton_desabonnement from reglages_notif rn where rn.profil_id = n.profil_id),
             'email_le', n.email_le)
           order by n.priorite desc, n.id)
      from (select * from notifications where push_le is null and creee_le > now() - interval '3 days'
              and (envoi_prevu_le is null or envoi_prevu_le <= now())
             order by priorite desc, id limit 200) n
      join profils p on p.id = n.profil_id
      left join auth.users u on u.id = n.profil_id), '[]'::jsonb);
end $function$;

-- ---------------------------------------------------------------- 1 ter. Par défaut, tout sonne tout de suite (décision du président, 28/12)
-- Activités, Annonces et « Pour vous » : 'immediat' au lieu de 'resume'. Les choix enregistrés (preferences_notif) passent
-- toujours avant (_notif_trier et mes_reglages_notif ne lisent _notif_defaut qu'en l'absence de choix). Les e-mails par défaut
-- ne changent pas. Les quelques types d'équipe listés plus bas (nouveau membre, contenus à revoir…) restent au résumé.
do $$
declare h text := md5(pg_get_functiondef('public._notif_defaut(text,text,uuid)'::regprocedure));
begin
  if h not in ('7ea27202491327e3e5d4dd7a15c8fc45', '8a0bf9736bcaf147fa044f195477eb25') then
    raise exception 'notifications_activation : _notif_defaut a changé depuis la lecture de la production (md5 %). Relire avant d''appliquer.', h;
  end if;
end $$;
CREATE OR REPLACE FUNCTION public._notif_defaut(p_categorie text, p_type text, p_profil uuid)
 RETURNS TABLE(mode_push text, email boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
           when p_type = 'assemblee' or p_type like 'ag.%' then 'immediat'           -- convocation, procuration
           when p_type = 'annonce' then 'immediat'                                    -- message du bureau à un groupe (envoi:*)
           -- notifications_activation (28/12, « Tout sonne tout de suite ») : activites, annonces, ressources ne vont plus au résumé
           when p_type in ('membre.nouveau','contenus.a_revoir','mot.propose','memoire.depot','volontariat.propose') then 'resume'
           else 'immediat' end,
         case
           when p_type = 'assemblee' or p_type like 'ag.%' then true
           when p_categorie in ('demandes','famille','resume') then true
           when p_categorie = 'annonces' then coalesce((select consentement_nouvelles from profils where id = p_profil), false)
           else false end;
$function$;
revoke all on function public._notif_defaut(text, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. « M'envoyer une notification de test »
create or replace function public.envoyer_notification_test()
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare moi uuid := auth.uid(); n int; premier timestamptz; nid bigint; app int;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  if not exists (select 1 from profils p where p.id = moi and p.decede_le is null and p.efface_le is null) then
    raise exception 'Votre compte n’est pas disponible.';
  end if;
  -- 3 essais par heure au plus (glissant)
  perform pg_advisory_xact_lock(hashtext('dk-test-notif:' || moi::text));
  select count(*), min(creee_le) into n, premier from notifications
   where profil_id = moi and type = 'test.notification' and creee_le > now() - interval '1 hour';
  if n >= 3 then
    raise exception 'Vous avez déjà fait 3 essais cette heure-ci. Réessayez dans % min.',
      greatest(1, ceil(extract(epoch from (premier + interval '1 hour' - now())) / 60)::int)
      using errcode = 'P0001';
  end if;
  insert into notifications (profil_id, type, titre, corps, url, priorite, sensible, cle)
  values (moi, 'test.notification', 'Test Diémé Kunda : est-ce que ça sonne ?',
          'Si votre téléphone a sonné ou vibré, tout marche. Sinon, ouvrez « Sonnerie, vibreur ou silencieux ».',
          '/espace#moi/sonnerie', 2, false, 'test:' || moi || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'))
  returning id into nid;
  select count(*) into app from abonnements_push where profil_id = moi;
  return jsonb_build_object('id', nid, 'appareils', app, 'restants', greatest(0, 2 - n));
end $$;

-- ---------------------------------------------------------------- 3. Envoi immédiat par la route serveur (jeton PUSH_SECRET, côté serveur seulement)
-- La route a vérifié la session de la personne ; elle ne peut réserver que les essais de CETTE personne, créés il y a moins de 10 minutes.
create or replace function public.notification_test_a_envoyer(p_jeton text, p_profil uuid)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi'); r jsonb;
begin
  if s is null or p_jeton is null or p_jeton is distinct from s then raise exception 'Jeton invalide'; end if;
  if p_profil is null then return '[]'::jsonb; end if;
  with pris as (
    update notifications n set push_le = now(), push_etat = 'envoi_direct'
     where n.profil_id = p_profil and n.type = 'test.notification' and n.push_le is null
       and n.creee_le > now() - interval '10 minutes'
    returning n.id, n.titre, n.corps, n.url, n.priorite)
  select coalesce(jsonb_agg(jsonb_build_object('id', pris.id, 'titre', pris.titre, 'corps', pris.corps, 'url', pris.url,
           'priorite', pris.priorite, 'urgente', false,
           'abonnements', coalesce((select jsonb_agg(jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth))
                                      from abonnements_push a where a.profil_id = p_profil), '[]'::jsonb)) order by pris.id), '[]'::jsonb)
    into r from pris;
  return r;
end $$;

create or replace function public.notification_test_envoyee(p_jeton text, p_profil uuid, p_id bigint, p_ok boolean, p_expires text[])
returns void
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi');
begin
  if s is null or p_jeton is null or p_jeton is distinct from s then raise exception 'Jeton invalide'; end if;
  update notifications set push_le = now(), push_etat = case when p_ok then 'envoye' else 'sans_appareil' end
   where id = p_id and profil_id = p_profil and type = 'test.notification' and push_etat = 'envoi_direct';
  if p_ok then update abonnements_push set dernier_envoi = now() where profil_id = p_profil; end if;
  -- Abonnements expirés (404/410) : seulement ceux de cette personne
  delete from abonnements_push where profil_id = p_profil and endpoint = any(coalesce(p_expires, '{}'));
end $$;

-- ---------------------------------------------------------------- 4. Back-office : qui reçoit les notifications, qui relancer
create or replace function public._peut_relancer_notifications()
returns boolean
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select auth.uid() is not null and (est_presidence() or est_secretariat()
      or exists (select 1 from pole_membres pm join profils p on p.id = pm.profil_id
                  where pm.profil_id = auth.uid() and pm.pole_id = 'communication' and pm.fonction in ('responsable', 'adjoint')
                    and p.decede_le is null and p.efface_le is null and p.sortie_le is null and p.statut is distinct from 'suspendue'
                    and not est_mineur(p.id)));
$$;

-- Les membres adultes concernés : charte signée, ni décédés, ni effacés, ni sortis, ni suspendus
create or replace function public._membres_adultes_notif()
returns table (id uuid, prenom text, nom text, numero_membre text, inscrit_le timestamptz, appareils int, relance_le timestamptz, par_email boolean)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select p.id, p.prenom::text, coalesce(nullif(btrim(p.nom_usage::text), ''), p.nom::text), p.numero_membre::text, p.charte_signee_le,
         (select count(*)::int from abonnements_push a where a.profil_id = p.id),
         (select max(n.creee_le) from notifications n where n.profil_id = p.id and n.type = 'compte.notifications_a_activer'),
         coalesce(rn.email_actif, true) and rn.email_desabonne_le is null
           and coalesce(pn.email, true)
           and coalesce(nullif(btrim(p.email), ''), (select u.email::text from auth.users u where u.id = p.id)) is not null
    from profils p
    left join reglages_notif rn on rn.profil_id = p.id
    left join preferences_notif pn on pn.profil_id = p.id and pn.categorie = 'demandes'
   where p.charte_signee_le is not null and p.decede_le is null and p.efface_le is null and p.sortie_le is null
     and p.statut is distinct from 'suspendue'
     and not coalesce(p.date_naissance > current_date - interval '18 years', false);
$$;

create or replace function public.notifications_telephones()
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare r jsonb;
begin
  if not _peut_relancer_notifications() then
    raise exception 'Réservé à la présidence, au secrétariat et à la direction du pôle Communication.' using errcode = 'P0001';
  end if;
  select jsonb_build_object(
           'adultes', count(*),
           'avec_appareil', count(*) filter (where m.appareils > 0),
           'sans_appareil', count(*) filter (where m.appareils = 0),
           'a_relancer', coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'prenom', m.prenom, 'nom', m.nom, 'numero_membre', m.numero_membre, 'inscrit_le', m.inscrit_le,
               'relance_le', m.relance_le, 'par_email', m.par_email, 'moi', m.id = auth.uid(),
               'relancable', m.id is distinct from auth.uid() and (m.relance_le is null or m.relance_le < now() - interval '7 days'))
             order by m.relance_le nulls first, lower(m.prenom), lower(m.nom)) filter (where m.appareils = 0), '[]'::jsonb),
           'regles', 'Une relance par personne tous les 7 jours. Rien ne part entre 21 h et 8 h : la relance attend le matin. Les mineurs ne sont pas relancés par l’équipe : leurs parents s’en occupent.')
    into r from _membres_adultes_notif() m;
  return r;
end $$;

create or replace function public.relancer_notifications(p_profils uuid[] default null)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare moi uuid := auth.uid(); cibles uuid[]; envoyees int := 0; demandees int; semaine text := to_char(now() at time zone 'Europe/Paris', 'IYYY-IW');
        x uuid;
begin
  if not _peut_relancer_notifications() then
    raise exception 'Réservé à la présidence, au secrétariat et à la direction du pôle Communication.' using errcode = 'P0001';
  end if;
  -- Seulement des adultes sans aucun appareil abonné, pas relancés depuis 7 jours ; jamais soi-même, jamais un mineur
  select coalesce(array_agg(m.id), '{}') into cibles from _membres_adultes_notif() m
   where m.appareils = 0 and (m.relance_le is null or m.relance_le < now() - interval '7 days') and m.id is distinct from moi
     and (p_profils is null or m.id = any(p_profils));
  demandees := case when p_profils is null then cardinality(cibles) else cardinality(p_profils) end;
  if cardinality(cibles) > 200 then cibles := cibles[1:200]; end if;
  foreach x in array cibles loop
    envoyees := envoyees + notifier(array[x], 'compte.notifications_a_activer',
      'Activez les notifications sur votre téléphone',
      'Pour être prévenu d’une réponse, d’un deuil ou d’une activité : ajoutez Diémé Kunda à l’écran d’accueil, puis activez les notifications. Une minute suffit.',
      '/espace#moi/notifications', 'relance-notif:' || x || ':' || semaine, 1::smallint, false);
  end loop;
  if envoyees > 0 then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (moi, nom_affiche(moi), 'relance', 'notifications', null, jsonb_build_object('relances', envoyees));
  end if;
  return jsonb_build_object('relancees', envoyees, 'ignorees', greatest(0, demandees - envoyees));
end $$;

-- ---------------------------------------------------------------- 5. Droits : jamais le public ni le visiteur ; les outils internes à personne
revoke all on function public._notif_trier() from public, anon, authenticated;
revoke all on function public._peut_relancer_notifications() from public, anon, authenticated;
revoke all on function public._membres_adultes_notif() from public, anon, authenticated;
revoke all on function public.envoyer_notification_test() from public, anon;
revoke all on function public.notifications_telephones() from public, anon;
revoke all on function public.relancer_notifications(uuid[]) from public, anon;
grant execute on function public.envoyer_notification_test() to authenticated;
grant execute on function public.notifications_telephones() to authenticated;
grant execute on function public.relancer_notifications(uuid[]) to authenticated;
-- Comme notifications_a_envoyer / notifications_envoyees : appelées par la route serveur avec la clé publique, protégées par le jeton
revoke all on function public.notification_test_a_envoyer(text, uuid) from public;
revoke all on function public.notification_test_envoyee(text, uuid, bigint, boolean, text[]) from public;
grant execute on function public.notification_test_a_envoyer(text, uuid) to anon, authenticated;
grant execute on function public.notification_test_envoyee(text, uuid, bigint, boolean, text[]) to anon, authenticated;

commit;
