-- =====================================================================================================================
-- notifications_plafond.sql : messages privés et réponses à une demande AU-DESSUS du plafond du jour (décision du président,
-- 28/12, 19 h 08). À appliquer APRÈS notifications_activation (2a4657ea…). Idempotent, begin/commit.
-- Retour arrière : notifications_plafond.retour_arriere.sql (remet _notif_trier tel que notifications_activation l'a laissé,
-- retire _notif_hors_plafond).
--
-- LA RÈGLE (une seule fonction, _notif_hors_plafond) : passent au-dessus du plafond (6 par jour par défaut) et ne comptent pas
-- dans son décompte :
--   - message.prive                          : un message privé (déclencheur _notif_message_canal, conversation de type « prive ») ;
--   - demande.message en catégorie demandes  : la RÉPONSE de l'équipe à la personne qui a fait la demande (ou à sa famille)
--                                               (_notif_demande_message, côté équipe → notifier(_famille_demande…), lien
--                                               /espace?demande=…, donc catégorie « demandes »).
-- Ne sont PAS concernés (le plafond reste) : message.groupe (messages de groupe), demande.message vers l'équipe (catégorie
-- « equipe » : la famille écrit au pôle), demande.note (note interne), demande.statut, demande.confiee, demande.piece_*,
-- demande.rappel, relais.reponse, et tout le reste (annonces, activités, ressources…).
-- Inchangé : heures calmes 21 h – 8 h (ces messages attendent le matin ; le deuil et l'urgence passent toujours, comme avant),
-- regroupement par fil (« 3 nouveaux messages ») et anti-doublon, catégories coupées par la personne (« Jamais » reste « Jamais »),
-- e-mails, essai (test.notification). Aucune table touchée.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Garde : _notif_trier doit être celle de notifications_activation (ou déjà ce lot)
do $$
declare h text := md5(pg_get_functiondef('public._notif_trier()'::regprocedure));
begin
  if h not in ('986d050fc032ec5ffb8c7a18fc62e2e1', '05e7e4eec80396655dea0dc1df306c78') then
    raise exception 'notifications_plafond : _notif_trier n''est pas celle de notifications_activation (md5 %). Appliquer notifications_activation d''abord, ou relire.', h;
  end if;
end $$;

-- ---------------------------------------------------------------- 1. La règle
create or replace function public._notif_hors_plafond(p_type text, p_categorie text)
returns boolean
language sql immutable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(p_type = 'message.prive'                                            -- message privé
               or (p_type = 'demande.message' and p_categorie = 'demandes'), false);  -- réponse de l'équipe à la personne
$$;
comment on function public._notif_hors_plafond(text, text) is
  'notifications_plafond (28/12, 19 h 08) : vrai pour un message privé (message.prive) et la réponse de l''équipe à une demande (demande.message, catégorie demandes). Au-dessus du plafond du jour, hors décompte. Heures calmes inchangées.';

-- ---------------------------------------------------------------- 2. Le tri : deux lignes de plus (section « d. Téléphone »)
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
  -- notifications_plafond (décision du président, 28/12, 19 h 08) : messages privés et réponses à une demande passent au-dessus du plafond
  elsif not new.urgente and new.categorie <> 'resume' and not _notif_hors_plafond(new.type, new.categorie) then
    select count(*) into n_jour from notifications n
     where n.profil_id = new.profil_id and not n.urgente and coalesce(n.categorie, '') <> 'resume' and n.type not in ('compte.essai', 'test.notification')
       and not _notif_hors_plafond(n.type, coalesce(n.categorie, ''))   -- notifications_plafond : ils ne comptent pas non plus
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

revoke all on function public._notif_trier() from public, anon, authenticated;
revoke all on function public._notif_hors_plafond(text, text) from public, anon, authenticated;

commit;
