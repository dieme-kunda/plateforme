-- =====================================================================================
--  messagerie_defauts.sql · Lot M « Défauts de messagerie » (décision du président, 29/12, 8 h 42)
--  29/12/2026 · NON APPLIQUÉ. Base de départ : production 144c8be + notifications_activation (2a4657ea…)
--  + notifications_plafond (b7c34dd8…). Ordre : …, notifications_activation, notifications_plafond, puis ce lot.
--  Indépendant de demandes_defauts.sql (aucune fonction commune : ni envoyer_reponse, ni envoyer_reponses_differees).
--
--  1. « Signaler ce message » marche (B1) : table signalements_contenus, signaler_contenu, file et décision du bureau.
--  2. Les messages suivants sonnent de nouveau (B2) : ouvrir la conversation ou la demande marque lues ses notifications ;
--     un fil non lu qui a sonné il y a plus de 15 minutes sonne de nouveau (messages privés, réponses à la famille).
--  3. L'auteur ne peut plus effacer son message par l'API (B3) : seul retirer_mon_message (trace gardée).
--  (4. « Réessayer » sans doublon et 5. liens cliquables : côté écran, identifiant choisi par l'appareil, rien en base.)
--
--  Vérification indépendante (29/12) : la personne qui signale ne relit plus l'extrait (droits par colonne) ; la notification
--  du bureau a une clé par message (un 2e message signalé dans l'heure n'est plus muet) ; pas de masquage automatique dans
--  les annonces du gouvernement. Copie d'avant : .avant_verif.sql.
--  Rejouable (create or replace, if not exists, drop … if exists). Gardes md5 : refuse de s'appliquer si les fonctions
--  touchées ne sont ni la version de production attendue, ni la version de ce lot.
--  Note pour v8_communaute.sql (L5, non appliqué) : sa partie D est remplacée par ce lot ; la retirer avant de l'appliquer
--  (même nom signaler_contenu, table signalements_contenus créée ici avec une colonne « lieu »).
-- =====================================================================================
begin;

do $garde$
declare f text; v text;
begin
  -- _notif_trier : version notifications_plafond, ou celle de ce lot
  v := md5(pg_get_functiondef('public._notif_trier()'::regprocedure));
  if v not in ('05e7e4eec80396655dea0dc1df306c78', '2171320db772e6fb3d0debae2953af0c') then
    raise exception 'messagerie_defauts : _notif_trier (%) n''est pas celle de notifications_plafond. Appliquer notifications_activation puis notifications_plafond d''abord.', v;
  end if;
  v := md5(pg_get_functiondef('public.marquer_notifications_lues(bigint[])'::regprocedure));
  if v not in ('53049bb21fe1be09417765a9b630b031', '3c046bfefcf7cd4bb70f4ed4af651ca9') then
    raise exception 'messagerie_defauts : marquer_notifications_lues (%) a changé depuis la production 144c8be.', v;
  end if;
  v := md5(pg_get_functiondef('public.marquer_canal_lu(uuid)'::regprocedure));
  if v not in ('e7789d507f129307e084198eb3e1ac6f', '5b8cdb760a8803cf319fb9a28071fbb5') then
    raise exception 'messagerie_defauts : marquer_canal_lu (%) a changé depuis la production 144c8be.', v;
  end if;
  -- fonctions utilisées telles quelles (vérifiées identiques à la production)
  for f, v in values ('public.retirer_mon_message(uuid)', '261736ae7ad49936ba96fe84daddf697'),
                     ('public._notif_hors_plafond(text,text)', '1b25cc60bacdeb43ec30baa099f7379d'),
                     ('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)', 'e52212c66ad009ec9d9111d11eaa9bde'),
                     ('public.peut_lire_canal(uuid)', '76f75227fa1f7887398f39b39765e5f1'),
                     ('public._canal_prive(uuid)', '9d25b29e2a097e148ad17487ea4c5e48'),
                     ('public._messages_piece_maj()', '2685a106fb25959237dca6460823b791'),
                     ('public._url_famille_demande(uuid)', 'c3a50f9b2875db42d82e592dd9ce08cf') loop
    if md5(pg_get_functiondef(f::regprocedure)) <> v then raise exception 'messagerie_defauts : % a changé depuis la production 144c8be.', f; end if;
  end loop;
  -- d_messages : celle de la production (auteur ou gouvernement) ou celle de ce lot (gouvernement seul)
  select qual into v from pg_policies where schemaname = 'public' and tablename = 'messages' and policyname = 'd_messages';
  if v is distinct from '((auteur_id = auth.uid()) OR (est_gouvernement() AND (NOT _canal_prive(canal_id))))'
     and v is distinct from '(est_gouvernement() AND (NOT _canal_prive(canal_id)))' then
    raise exception 'messagerie_defauts : la règle d_messages a changé (%).', v;
  end if;
  -- L5 appliqué entre-temps ? (sa table n'a pas la colonne « lieu ») : réconcilier d'abord
  if to_regclass('public.signalements_contenus') is not null
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'signalements_contenus' and column_name = 'lieu') then
    raise exception 'messagerie_defauts : signalements_contenus existe déjà sans la colonne « lieu » (lot L5 appliqué ?) : réconcilier avant.';
  end if;
  if to_regclass('public.moderation_originaux') is null then raise exception 'messagerie_defauts : moderation_originaux manque (lot L14).'; end if;
end $garde$;
-- -------------------------------------------------------------------------------------
-- 1. SIGNALER UN MESSAGE (extrait de v8_communaute.sql § D, lot L5, adapté à la production)
--    Qui reçoit et traite : la présidence (président, vice-président), le secrétariat et la direction du pôle
--    Communication (responsable, adjoint) : le même cercle que « Qui reçoit les notifications ». Pas tout le
--    gouvernement : il ne lit pas les échanges privés. Le cercle reçoit une copie figée du seul message signalé
--    (500 caractères au plus), jamais la conversation. Le nom de la personne qui signale n'est jamais montré à l'auteur.
--    Repli : si ce cercle est vide (aucune de ces fonctions pourvue), le gouvernement est prévenu.
-- -------------------------------------------------------------------------------------
create table if not exists public.signalements_contenus (
  id uuid primary key default gen_random_uuid(),
  type_contenu text not null check (type_contenu in ('message','annonce','mot_joola','nouvelle_cagnotte','temoignage','cagnotte','faq')),
  contenu_id uuid not null,
  motif text not null check (motif in ('blessant','faux','prive','mineur','arnaque','division','autre')),
  precision text check (char_length(precision) <= 300),
  auteur_id uuid not null references profils(id) on delete cascade,   -- la personne qui signale
  contenu_auteur_id uuid references profils(id) on delete set null,
  extrait text check (char_length(extrait) <= 500),                   -- copie figée du seul contenu signalé
  lieu text check (char_length(lieu) <= 100),                         -- « Conversation privée », « Salon « … » » (sans nom de personne)
  statut text not null default 'nouveau' check (statut in ('nouveau','garde','retire')),
  decision_par uuid references profils(id) on delete set null,
  decision_le timestamptz,
  decision_motif text check (char_length(decision_motif) <= 300),
  le timestamptz not null default now(),
  unique (type_contenu, contenu_id, auteur_id)
);
create index if not exists signalements_contenus_file_idx on signalements_contenus (statut, le);
create index if not exists signalements_contenus_auteur_idx on signalements_contenus (auteur_id, le);
alter table signalements_contenus enable row level security;
drop policy if exists r_signalements_contenus on signalements_contenus;
create policy r_signalements_contenus on signalements_contenus for select to authenticated using (auteur_id = auth.uid());
revoke all on signalements_contenus from anon;
-- (vérification 29/12) la personne qui signale ne relit jamais l'extrait : sinon un message retiré par son auteur,
-- ou masqué en attendant la décision, se relirait en le signalant. Elle voit seulement que son signalement existe et son état.
revoke all on signalements_contenus from authenticated;
grant select (id, type_contenu, contenu_id, motif, precision, auteur_id, statut, le) on signalements_contenus to authenticated;

-- Le cercle qui traite les signalements de messages (comptes actifs seulement)
create or replace function public._moderateurs_messages() returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select id x from profils where fonction_bureau in ('president','vice_president','secretaire','secretaire_adjoint')
    union select profil_id from pole_membres where pole_id = 'communication' and fonction in ('responsable','adjoint')
  ) z where _profil_actif(x);
$$;
create or replace function public._moderateur_messages() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and auth.uid() = any(_moderateurs_messages());
$$;

-- Masquer (provisoire ou définitif) un message : l'original va dans moderation_originaux (table déjà en production)
create or replace function public._masquer_message(p_id uuid, p_definitif boolean, p_motif text, p_auto boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m messages;
begin
  select * into m from messages where id = p_id for update;
  if m.id is null or m.retire_le is not null then return; end if;   -- déjà retiré (par son auteur ou la modération) : l'original est gardé
  insert into moderation_originaux (type_contenu, contenu_id, original, automatique) values ('message', p_id, m.contenu, p_auto)
  on conflict (type_contenu, contenu_id) do nothing;                -- un masquage provisoire a déjà gardé le vrai original
  update messages set contenu = case when p_definitif then 'Message retiré par la modération.' else 'Message masqué en attendant la modération.' end,
         retire_le = case when p_definitif then now() end, retire_par = case when p_definitif then auth.uid() end,
         retire_motif = case when p_definitif then left(btrim(p_motif), 300) end
   where id = p_id;
end $$;

-- Rétablir seulement un masquage provisoire (jamais un message que son auteur a retiré lui-même)
create or replace function public._retablir_message(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m messages; o moderation_originaux;
begin
  select * into m from messages where id = p_id for update;
  select * into o from moderation_originaux where type_contenu = 'message' and contenu_id = p_id;
  if m.id is null or o.original is null or m.retire_le is not null or m.contenu <> 'Message masqué en attendant la modération.' then return; end if;
  update messages set contenu = o.original, piece_retire_le = null,
         piece_legende = case when m.piece_genre is not null then nullif(regexp_replace(o.original, '^[^·]*· ', ''), o.original) end
   where id = p_id;
  delete from moderation_originaux where type_contenu = 'message' and contenu_id = p_id;
end $$;

-- Signaler un message : seulement ce qu'on peut lire, une fois par message, 10 par jour au plus.
-- Un message que son auteur a retiré reste signalable 30 jours (l'extrait vient de l'original gardé).
create or replace function public.signaler_contenu(p_type text, p_id uuid, p_motif text, p_precision text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare m messages; k canaux; orig text; v_extrait text; v_lieu text; nb int; dest uuid[];
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour signaler.'; end if;
  if not a_signe_charte() then raise exception 'Signez d’abord la charte de la maison : vous pourrez ensuite signaler un message.'; end if;
  if p_type is distinct from 'message' then raise exception 'Ce contenu ne se signale pas encore ici. Écrivez au bureau par une demande.'; end if;
  if p_motif is null or p_motif not in ('blessant','faux','prive','mineur','arnaque','division','autre') then raise exception 'Choisissez un motif.'; end if;
  if p_motif = 'autre' and char_length(btrim(coalesce(p_precision, ''))) < 5 then raise exception 'Dites en quelques mots ce qui ne va pas.'; end if;
  if (select count(*) from signalements_contenus where auteur_id = auth.uid() and le > now() - interval '24 hours') >= 10 then
    raise exception 'Vous avez fait 10 signalements aujourd’hui : le bureau les regarde d’abord.'; end if;
  select * into m from messages where id = p_id;
  if m.id is null or not peut_lire_canal(m.canal_id) then raise exception 'Message introuvable.'; end if;
  if m.auteur_id = auth.uid() then raise exception 'C’est votre message : vous pouvez le retirer vous-même.'; end if;
  select original into orig from moderation_originaux where type_contenu = 'message' and contenu_id = m.id;
  if m.retire_le is not null and (m.retire_motif is distinct from 'auteur' or m.retire_le < now() - interval '30 days' or orig is null) then
    raise exception 'Ce message a déjà été retiré.'; end if;
  v_extrait := left(coalesce(orig, m.contenu), 500);
  select * into k from canaux where id = m.canal_id;
  v_lieu := case when k.type = 'prive' then 'Conversation privée'
                 when k.type = 'groupe' then 'Groupe « ' || left(coalesce(k.nom, ''), 60) || ' »'
                 else 'Salon « ' || left(coalesce(k.nom, ''), 60) || ' »' end;
  insert into signalements_contenus (type_contenu, contenu_id, motif, precision, auteur_id, contenu_auteur_id, extrait, lieu)
  values ('message', m.id, p_motif, nullif(left(btrim(coalesce(p_precision, '')), 300), ''), auth.uid(), m.auteur_id, v_extrait, v_lieu)
  on conflict (type_contenu, contenu_id, auteur_id) do nothing;
  if not found then return 'deja'; end if;
  -- Masquage provisoire : 3 personnes différentes (jamais dans une conversation privée : elles n'y sont que deux ;
  -- (vérification 29/12) jamais dans les annonces du gouvernement : trois comptes ne font pas taire une annonce officielle)
  select count(distinct auteur_id) into nb from signalements_contenus where type_contenu = 'message' and contenu_id = m.id and statut = 'nouveau';
  if nb >= 3 and k.type not in ('prive', 'annonces') then perform _masquer_message(m.id, false, null, true); end if;
  -- Prévenir le cercle (jamais l'auteur du message, même s'il en fait partie) ; le texte du message n'est jamais dans la notification
  dest := array(select x from unnest(_moderateurs_messages()) x where x is distinct from m.auteur_id);
  if cardinality(dest) = 0 then
    dest := array(select id from profils where role in ('gouvernement','admin') and _profil_actif(id) and id is distinct from m.auteur_id);
  end if;
  if p_motif = 'mineur' then
    perform notifier(dest, 'moderation.mineur', 'Signalement : un enfant est concerné', 'À regarder en priorité, dans Signalements.',
                     '/admin#signalements', 'moderation:mineur:message:' || m.id, 2::smallint, false);
  else
    perform notifier(dest, 'moderation.nouveau', 'Un message a été signalé', 'Ouvrez Signalements pour le regarder.',
                     -- (vérification 29/12) clé par message, plus par heure : un 2e message signalé dans l'heure, après lecture
                     -- de la 1re notification, prévient de nouveau ; tant qu'elle n'est pas lue, il s'y regroupe (« (2) »)
                     '/admin#signalements', 'moderation:message:' || m.id, 1::smallint, false);
  end if;
  return 'ok';
end $$;

-- File du cercle : un message par ligne, les motifs, l'extrait figé, le lieu ; jamais la conversation, jamais qui a signalé.
-- p_statut : 'nouveau' (à traiter) ou 'traite' (décisions des 30 derniers jours). On ne voit pas les signalements de ses propres messages.
create or replace function public.signalements_a_traiter(p_statut text default 'nouveau') returns table (
  contenu_id uuid, nb int, motifs text[], precisions text[], extrait text, auteur text, lieu text, premier timestamptz,
  masque boolean, prioritaire boolean, retire_par_auteur boolean, je_signale boolean, statut text, decision_le timestamptz,
  decision_motif text, decision_par text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not _moderateur_messages() then raise exception 'Réservé à la présidence, au secrétariat et à la direction du pôle Communication.'; end if;
  return query
  select s.contenu_id, count(*)::int, array_agg(distinct s.motif), array_remove(array_agg(s.precision order by s.le), null),
         (array_agg(s.extrait order by s.le))[1], nom_affiche((array_agg(s.contenu_auteur_id))[1]), (array_agg(s.lieu order by s.le))[1], min(s.le),
         coalesce(bool_or(m.contenu = 'Message masqué en attendant la modération.' and m.retire_le is null), false),
         bool_or(s.motif = 'mineur'), coalesce(bool_or(m.retire_motif = 'auteur'), false), bool_or(s.auteur_id = auth.uid()),
         max(s.statut), max(s.decision_le), max(s.decision_motif), nom_affiche((array_agg(s.decision_par order by s.decision_le desc nulls last))[1])
    from signalements_contenus s
    left join messages m on m.id = s.contenu_id
   where s.type_contenu = 'message' and s.contenu_auteur_id is distinct from auth.uid()
     and (case when coalesce(p_statut, 'nouveau') = 'nouveau' then s.statut = 'nouveau'
               else s.statut in ('garde','retire') and s.decision_le > now() - interval '30 days' end)
   group by s.contenu_id
   order by bool_or(s.motif = 'mineur') desc, count(*) desc, min(s.le);
end $$;

-- Nombre de messages signalés à traiter (pastille du back-office) ; 0 hors du cercle
create or replace function public.signalements_en_attente() returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select case when _moderateur_messages() then (select count(distinct contenu_id)::int from signalements_contenus
                                                 where type_contenu = 'message' and statut = 'nouveau' and contenu_auteur_id is distinct from auth.uid())
              else 0 end;
$$;

-- Décider : garder (on rétablit un masquage provisoire) ou retirer (motif envoyé à l'auteur). Chacun est prévenu une fois.
-- Personne ne décide sur son propre message, ni sur un message qu'il a lui-même signalé. Tout va au journal (sans le texte).
create or replace function public.traiter_signalement(p_id uuid, p_decision text, p_motif text default null) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare signaleurs uuid[]; auteur uuid; n int;
begin
  if not _moderateur_messages() then raise exception 'Réservé à la présidence, au secrétariat et à la direction du pôle Communication.'; end if;
  if p_decision is null or p_decision not in ('garder','retirer') then raise exception 'Décision inconnue.'; end if;
  select array_agg(auteur_id), (array_agg(contenu_auteur_id))[1] into signaleurs, auteur
    from signalements_contenus where type_contenu = 'message' and contenu_id = p_id and statut = 'nouveau';
  if signaleurs is null then raise exception 'Ce signalement a déjà été traité.'; end if;
  if auteur = auth.uid() then raise exception 'C’est votre message : une autre personne du bureau doit décider.'; end if;
  if auth.uid() = any(signaleurs) then raise exception 'Vous avez signalé ce message : une autre personne du bureau doit décider.'; end if;
  if p_decision = 'retirer' and char_length(btrim(coalesce(p_motif, ''))) < 5 then raise exception 'Écrivez le motif du retrait : l’auteur le recevra.'; end if;
  if p_decision = 'retirer' then perform _masquer_message(p_id, true, p_motif, false);
  else perform _retablir_message(p_id); end if;
  update signalements_contenus set statut = case when p_decision = 'retirer' then 'retire' else 'garde' end,
         decision_par = auth.uid(), decision_le = now(), decision_motif = nullif(left(btrim(coalesce(p_motif, '')), 300), '')
   where type_contenu = 'message' and contenu_id = p_id and statut = 'nouveau';
  get diagnostics n = row_count;
  perform notifier(signaleurs, 'moderation.decision', 'Merci pour votre signalement',
                   case when p_decision = 'retirer' then 'Le bureau a regardé : le message est retiré.' else 'Le bureau a regardé : le message reste en ligne.' end,
                   '/espace#messages', 'moderation:decision:message:' || p_id, 0::smallint, false);
  if p_decision = 'retirer' and auteur is not null then
    perform notifier(array[auteur], 'moderation.retrait', 'Un de vos messages a été retiré', left('Motif : ' || btrim(p_motif), 200),
                     '/espace#messages', 'moderation:retrait:message:' || p_id, 1::smallint, false);
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'moderation_' || p_decision, 'message', p_id::text, jsonb_build_object('signalements', n));
  return n;
end $$;

revoke all on function public._moderateurs_messages(), public._moderateur_messages(), public._masquer_message(uuid, boolean, text, boolean),
  public._retablir_message(uuid) from public, anon, authenticated;
revoke all on function public.signaler_contenu(text, uuid, text, text), public.signalements_a_traiter(text), public.signalements_en_attente(),
  public.traiter_signalement(uuid, text, text) from public, anon;
grant execute on function public.signaler_contenu(text, uuid, text, text), public.signalements_a_traiter(text), public.signalements_en_attente(),
  public.traiter_signalement(uuid, text, text) to authenticated;

-- -------------------------------------------------------------------------------------
-- 3. L'AUTEUR NE PEUT PLUS EFFACER SON MESSAGE PAR L'API (B3)
--    La voie normale reste retirer_mon_message : « Message retiré par son auteur », original gardé pour un signalement.
--    Le gouvernement garde la suppression dans les salons (jamais dans le privé) ; chaque suppression va au journal (sans le texte).
-- -------------------------------------------------------------------------------------
drop policy if exists d_messages on messages;
create policy d_messages on messages for delete using (est_gouvernement() and not _canal_prive(canal_id));
drop trigger if exists zz_journal_messages_suppression on messages;
create trigger zz_journal_messages_suppression after delete on messages for each row execute function journaliser();

-- -------------------------------------------------------------------------------------
-- 2. CHAQUE NOUVEAU MESSAGE PEUT SONNER (B2)
-- -------------------------------------------------------------------------------------
-- Marquer lues des notifications de la personne connectée. Celle qui n'est pas encore partie ne sonnera plus
-- (push_etat 'lue_avant_envoi') : on ne fait pas sonner le téléphone pour un message déjà lu à l'écran.
-- Messages : la clé du quart d'heure (canal:<id>:<heure>:<quart>) est libérée, sinon le message suivant du même
-- quart d'heure, arrivé après la lecture, ne créerait aucune notification (anti-doublon « a » de _notif_trier).
create or replace function public._notif_lues(p_ids bigint[]) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is null or p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  update notifications set lue_le = now(),
         push_etat = case when push_le is null then 'lue_avant_envoi' else push_etat end,
         email_permis = case when push_le is null then false else email_permis end,
         push_le = coalesce(push_le, now()),
         cle = case when type like 'message.%' then null else cle end,
         cles_fusionnees = case when type like 'message.%' then '{}' else cles_fusionnees end
   where id = any(p_ids) and profil_id = auth.uid() and lue_le is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Ouvrir une demande (famille : /espace?demande=… ; équipe : fiche, « Mon pôle », ancienne file) marque lues ses notifications
create or replace function public.marquer_demande_lue(p_demande uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes;
begin
  if auth.uid() is null then return 0; end if;
  select * into d from demandes where id = p_demande;
  if d.id is null then return 0; end if;
  return _notif_lues(array(select n.id from notifications n where n.profil_id = auth.uid() and n.lue_le is null
    and (n.url = _url_famille_demande(d.id) or n.url = '/admin#demandes/' || d.id or n.url like '/admin#pole/%/' || d.id
         or (d.numero is not null and n.url = '/admin#demande/' || d.numero))));
end $$;

-- Toucher une notification sur le téléphone (service worker → route /api/notifications/lue, session de la personne)
create or replace function public.marquer_notification_touchee(p_id bigint) returns int
language sql security definer set search_path = public, pg_temp as $$
  select _notif_lues(array[p_id]);
$$;

-- La cloche (« Tout marquer lu », toucher une ligne) suit la même règle : clé des messages libérée, rien ne sonne après lecture
create or replace function public.marquer_notifications_lues(p_ids bigint[] default null::bigint[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return 0; end if;
  return _notif_lues(array(select id from notifications where profil_id = auth.uid() and lue_le is null and (p_ids is null or id = any(p_ids))));
end $$;

revoke all on function public._notif_lues(bigint[]) from public, anon, authenticated;
revoke all on function public.marquer_demande_lue(uuid), public.marquer_notification_touchee(bigint) from public, anon;
grant execute on function public.marquer_demande_lue(uuid), public.marquer_notification_touchee(bigint) to authenticated;

-- _notif_trier : version de production (notifications_plafond, md5 05e7e4ee…) + relance après 15 minutes (§ b)
CREATE OR REPLACE FUNCTION public._notif_trier()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t timestamptz := _dk_maintenant(); r reglages_notif; p preferences_notif; d record; x notifications;
        v_mode text; v_email boolean; n_jour int; fin timestamptz; base text; tz text;
        relance notifications;   -- messagerie_defauts : fil à faire sonner de nouveau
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
    -- messagerie_defauts (29/12) : un fil regroupé ne rend plus muet pendant 12 h. Pour un message privé ou une réponse à la
    -- famille (ceux qui passent au-dessus du plafond), si le fil a déjà sonné il y a plus de 15 minutes et n'est toujours pas lu,
    -- la même ligne sonne de nouveau (« Message de Awa (3) »), selon les réglages et les heures calmes de la personne (c et d).
    if x.id is not null and _notif_hors_plafond(new.type, new.categorie) and x.push_le is not null
       and x.push_etat in ('envoye', 'sans_appareil') and x.push_le <= t - interval '15 minutes' then
      relance := x;
    elsif x.id is not null then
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
  -- messagerie_defauts : la relance reprend la ligne du fil (une seule ligne dans la cloche) avec la décision prise ci-dessus
  if relance.id is not null then
    base := regexp_replace(relance.titre, ' \(\d+\)$', '');
    update notifications set nombre = relance.nombre + 1,
           titre = left(base, 112) || ' (' || (relance.nombre + 1) || ')',
           corps = coalesce(new.corps, relance.corps),
           creee_le = t,
           cles_fusionnees = case when new.cle is null then relance.cles_fusionnees else array_append(relance.cles_fusionnees, new.cle) end,
           push_le = new.push_le, push_etat = new.push_etat, envoi_prevu_le = new.envoi_prevu_le,
           email_permis = new.email_permis and relance.email_le is null
     where id = relance.id;
    return null;
  end if;
  return new;
exception when others then
  raise log '_notif_trier : %', sqlerrm;   -- jamais bloquer une notification
  return new;
end $function$;

-- marquer_canal_lu : version de production + notifications de la conversation marquées lues
CREATE OR REPLACE FUNCTION public.marquer_canal_lu(p_canal uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not peut_lire_canal(p_canal) then raise exception 'Salon introuvable.'; end if;
  insert into canal_lectures (canal_id, profil_id, lu_jusquau, recu_jusquau, lu_accuse_le) values (p_canal, auth.uid(), now(), now(), now())
  on conflict (canal_id, profil_id) do update set lu_jusquau = excluded.lu_jusquau, recu_jusquau = excluded.recu_jusquau,
                                                  lu_accuse_le = excluded.lu_accuse_le;
  -- garder canal_membres.lu_jusquau cohérent quand la ligne existe déjà (sans jamais en créer) ;
  -- (integ2) sauf pour un mineur : cette colonne est lisible du gouvernement dans les groupes et les salons de pôle
  update canal_membres set lu_jusquau = now() where canal_id = p_canal and profil_id = auth.uid() and not est_mineur(auth.uid());
  -- messagerie_defauts (29/12) : ouvrir la conversation marque lues ses notifications ; celle qui n'est pas encore partie ne sonnera pas
  perform _notif_lues(array(select n.id from notifications n where n.profil_id = auth.uid() and n.lue_le is null
                               and n.type like 'message.%' and n.url = '/espace#messages/' || p_canal));
end $function$;

commit;
