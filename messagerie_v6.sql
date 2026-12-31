-- messagerie_v6.sql — Messagerie « au niveau de WhatsApp » (vague 6 : P52, P53, P69, P70, P72, P73, P79, P80), 30/12/2026.
-- Base de départ : bac_inst_integ_30_12 (= production + intégration du 30/12). Les fonctions remplacées sont gardées par le md5
-- de leur définition : celle de bac_inst_integ_30_12, OU celle laissée par perf.sql (branche perf, même jour). Les deux ordres
-- d'application marchent : appliqué après perf.sql, ce lot reprend ses optimisations ; appliqué avant, perf.sql ignore (notice)
-- les fonctions et règles déjà changées ici, sans rien casser. Toute autre définition : ARRÊT, rien n'est changé.
-- Retour arrière : messagerie_v6.retour_arriere.sql. Tests : messagerie_v6_tests.sql.
-- ORDRE DE DÉPLOIEMENT : messagerie_v6 AVANT communication.sql (sa garde md5 sur ecrire_aux_membres refuserait sinon).
-- Section 13 (vérification du 30/12, VERIF-MESSAGERIE-V6.md) : groupes de famille fermés au gouvernement (ni lecture, ni ajout,
-- ni changement de type), règle des mineurs dans la base, historique depuis l'arrivée, invitations en famille, groupes « à deux »,
-- signalements gardés, journal des entrées et sorties visible des membres.
-- Section 14 (re-vérification du 30/12, REVERIF-MESSAGERIE-VOCAUX.md) : dates fixées par le serveur (created_at = now()), journal
-- des groupes sans aucun nom (« Ancien membre » après un effacement, sortie neutre), règle de retrait des groupes de famille
-- (créateur, ou qui a ajouté), salon avec un mineur jamais refermé, groupe vide supprimé après le traitement de son signalement.
-- Section 15 (2e re-vérification du 30/12, REVERIF2-MESSAGERIE.md) : RGPD. Plus aucun nom figé après un effacement de compte :
-- notifications « X vous a ajouté au groupe », coucous, mentions, messages (S-B1) ; nom des conversations privées jamais stocké
-- (S-B2) ; message clair au rejeu (F-1) ; drapeau dk.groupe_libre réservé à postgres (F-2). Retour arrière refusé tant que
-- communication est en place (R-1, dans messagerie_v6.retour_arriere.sql).
--
-- Contenu :
--  A. CONFIDENTIALITÉ. Un groupe (de famille ou créé par des membres) est un échange privé : seuls ses membres le lisent (messages,
--     vocaux, photos, accusés). Le gouvernement garde les annonces, les pôles et les salons ouverts à tous. Les groupes créés par
--     des membres (de_membres) sont aussi hors du journal et de la gestion du gouvernement (comme les conversations à deux).
--     Seule exception : un message signalé, que le cercle de modération voit seul (extrait, et désormais sa pièce jointe).
--  B. GROUPES créés par les membres : nom, photo, description, responsable(s) = créateur, ajout / retrait, quitter, revenir sur
--     invitation, « Infos du groupe » ; 256 membres au plus ; carte de membre, blocages et mineurs respectés (un mineur n'est
--     jamais dans un groupe avec un adulte hors de sa famille directe). Sourdine par conversation (8 h, 1 semaine, toujours).
--  C. NOTIFICATIONS de messages recalculées : une ligne par conversation, « 3 messages d'Alassane », « Message vocal (0:37) »,
--     « Photo » (clé par message, plus par quart d'heure) ; un message retiré ou masqué en sort (texte et compteur), et rien ne
--     part plus en push ou par e-mail pour lui ; @mentions (prévenue même en sourdine) ; plus de silence au-delà de 30 membres.
--  D. PHOTO / PIÈCE RETIRÉE : invisible pour tous (l'auteur compris), gardée 30 jours, lisible du seul cercle de modération si le
--     message est signalé, puis effacée par le ménage de nuit.
--  E. Répondre en citant, réactions (une par personne), transférer (jamais un contenu signalé ou retiré), chercher.
--  F. Règles d'envoi : 5 conversations NOUVELLES que J'OUVRE par 24 h (« dans X h ») ; 5 messages d'affilée sans réponse
--     (depuis la dernière réponse) ; motif de signalement « Harcèlement ou messages insistants ».
--  H. Plafond de notifications : seulement annonces, activités, ressources et sollicitations entre membres ; jamais le travail.
--  G. Convocation à l'AG : type à part (ag.convocation), elle sonne et part par e-mail même si « Annonces » est coupé (heures
--     calmes respectées) ; arrivées : « Envoyer un message » avec la même règle que la conversation ; un seul appel à l'ouverture
--     de l'espace pour les compteurs de la messagerie (etat_messagerie).
begin;

-- ============================================================================================ 0. Gardes md5
-- Rejeu (section 15, F-1) : si une version de messagerie_v6 est déjà en place, message clair (et non « peut_lire_canal a changé »).
do $deja$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'canaux' and column_name = 'de_membres') then
    raise exception 'messagerie_v6 : Lot déjà appliqué sur cette base : rien n''est changé. Pour appliquer une autre version, faites d''abord le retour arrière (messagerie_v6.retour_arriere.sql).';
  end if;
end $deja$;
do $garde$
declare r record; v text;
begin
  for r in select * from (values
    ('peut_lire_canal(uuid)',                 '76f75227fa1f7887398f39b39765e5f1', '732a7ae231f9f7a8ce9fe8ab4712c22a'),
    ('_canal_prive(uuid)',                    '9d25b29e2a097e148ad17487ea4c5e48', null),
    ('mes_conversations()',                   'c6d238089a7fc134ee4627e73aafc1cf', '830f9b2c1d9febf9bcdf9ed7034ef95b'),
    ('messages_non_lus()',                    '1dee974ef022a935bfd51501e64686c6', 'd0e9b39d4098a60b0c559e4273dbc397'),
    ('arrivees_recentes()',                   'c5751135b93e047de503013de55512e8', '3e33326e11328f7307977a257312b2ce'),
    ('_notif_message_canal()',                '1e93584c67dcdf5dcbcd42b558388402', null),
    ('_messages_garde()',                     'd7a1ba56a5eb442b9c79549c5e091e75', null),
    ('ouvrir_conversation(uuid)',             '7c43ba505b940dd14ca71104fb67654c', null),
    ('_l14_piece_lisible(text,text)',         'a67401eb5d4e1eff91260976b496265c', null),
    ('_l14_piece_supprimable(text,text)',     '090d562dc466a923ebd6ae8ebf29ab11', null),
    ('fichiers_a_effacer()',                  'ee23f8617dbed18770b3f9b802ab76ec', null),
    ('signaler_contenu(text,uuid,text,text)', '3b6c5e7313ee7acf48375118ee2cfebd', null),
    ('_notif_hors_plafond(text,text)',        '2d4001f694e4e27acba8d3d52f6203cc', null),
    ('ecrire_aux_membres(text,text,text,text,text,boolean,text)', '70d685cd59a275dec4609d86dbc57cda', null),
    ('repertoire(text,text,text,integer,text,text,integer,integer)', 'b74287706c34c25b869bf46dc69640b6', null)
  ) t(f, a, b) loop
    v := md5(pg_get_functiondef(r.f::regprocedure));
    if r.a is not null and v is distinct from r.a and v is distinct from coalesce(r.b, '') then
      raise exception 'messagerie_v6 : % a changé (md5 %, attendu % ou %) : rien n''est appliqué.', r.f, v, r.a, coalesce(r.b, '-');
    end if;
  end loop;
end $garde$;
-- signaler_contenu : garde à part (la définition est longue ; md5 relevé dans bac_inst_integ_30_12)
do $g$ begin
  if md5(pg_get_functiondef('signaler_contenu(text,uuid,text,text)'::regprocedure)) not in ('3b6c5e7313ee7acf48375118ee2cfebd') then
    raise exception 'messagerie_v6 : signaler_contenu a changé : rien n''est appliqué.';
  end if;
end $g$;

-- ============================================================================================ 1. Colonnes, index
alter table public.canaux add column if not exists de_membres boolean not null default false;
alter table public.canaux add column if not exists cree_par uuid;
alter table public.canaux add column if not exists photo_chemin text;
alter table public.canal_membres add column if not exists admin boolean not null default false;
alter table public.canal_membres add column if not exists ajoute_par uuid;
alter table public.canal_membres add column if not exists ajoute_le timestamptz;   -- vide = membre d'avant ce lot (tout l'historique)
alter table public.canal_membres alter column ajoute_le set default now();
alter table public.canal_membres add column if not exists sourdine_jusquau timestamptz;
alter table public.messages add column if not exists reponse_a uuid;
alter table public.messages add column if not exists transfere_de uuid;
alter table public.messages add column if not exists mentions uuid[];
comment on column public.canaux.de_membres is 'messagerie_v6 : groupe créé par un membre (privé : ni lu, ni géré, ni journalisé par le gouvernement)';
comment on column public.canal_membres.sourdine_jusquau is 'messagerie_v6 : conversation en sourdine jusqu''à cette date (infinity = toujours)';
create index if not exists canaux_cree_par_idx on public.canaux (cree_par, created_at) where cree_par is not null;
create index if not exists notifications_url_msg_idx on public.notifications (url) where type in ('message.prive', 'message.groupe');
create index if not exists messages_canal_auteur_idx on public.messages (canal_id, auteur_id, created_at desc);

alter table public.signalements_contenus drop constraint if exists signalements_contenus_motif_check;
alter table public.signalements_contenus add constraint signalements_contenus_motif_check
  check (motif = any (array['blessant','faux','prive','mineur','arnaque','division','harcelement','autre']));

-- ============================================================================================ 2. Petits outils
-- « d’Alassane », « de Fatimata » (élision devant une voyelle ; le h est laissé tel quel : « de Habib »)
create or replace function public._de(p_nom text) returns text language sql immutable set search_path = public, pg_temp as $$
  select case when coalesce(p_nom, '') ~* '^[aeiouyàâäéèêëîïôöùûüœæ]' then 'd’' || p_nom else 'de ' || coalesce(p_nom, '') end;
$$;
-- Famille directe entre deux comptes (parent / enfant rattaché, frères et sœurs rattachés au même parent, même foyer)
create or replace function public._famille_directe(p_a uuid, p_b uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select p_a is not null and p_b is not null and (
    exists (select 1 from profils a, profils b where a.id = p_a and b.id = p_b
              and (b.foyer_parent_id = a.id or a.foyer_parent_id = b.id
                   or (a.foyer_parent_id is not null and a.foyer_parent_id = b.foyer_parent_id)))
    or exists (select 1 from foyer_membres f1 join foyer_membres f2 on f2.foyer_id = f1.foyer_id
                where f1.personne_id = (select id from personnes where profil_id = p_a order by created_at limit 1)
                  and f2.personne_id = (select id from personnes where profil_id = p_b order by created_at limit 1)));
$$;
-- Conversation dont le contenu est privé : à deux, ou groupe (de famille ou de membres) non ouvert à tous
create or replace function public._canal_confidentiel(c uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from canaux where id = c and (type = 'prive' or (type = 'groupe' and not coalesce(ouvert_a_tous, false))));
$$;
-- Ce que montre la notification ou la liste pour un message
create or replace function public._msg_apercu(m messages) returns text language sql stable set search_path = public, pg_temp as $$
  select case when m.retire_le is not null then 'Message retiré.' else left(m.contenu, 160) end;
$$;

-- ============================================================================================ 3. Confidentialité (A)
-- _canal_prive (règles de gestion : membres, suppression, journal) : à deux, ou groupe créé par des membres
create or replace function public._canal_prive(c uuid)
 returns boolean language sql stable security definer set search_path to 'public' as $function$
  -- (messagerie_v6) aussi les groupes créés par des membres : le gouvernement ne les gère pas
  select exists (select 1 from canaux where id = c and (type = 'prive' or de_membres));
$function$;

create or replace function public.peut_lire_canal(c uuid)
 returns boolean language sql stable security definer set search_path to 'public' as $function$
  -- (perf) l'appartenance au fil d'abord ; (messagerie_v6) le gouvernement ne lit plus les groupes (de famille ou de membres) :
  -- seulement les annonces, les pôles et les salons ouverts à tous. Un groupe est un échange privé (règle de la maison).
  select exists (select 1 from canaux k where k.id = c and (
           exists (select 1 from canal_membres m where m.canal_id = k.id and m.profil_id = auth.uid())
        or exists (select 1 from pole_membres pm where pm.pole_id = k.pole_id and pm.profil_id = auth.uid())
        or (k.type = 'annonces' and a_signe_charte())
        or (k.ouvert_a_tous and a_signe_charte() and porte_la_carte())
        or (k.type in ('annonces', 'pole') and est_gouvernement())));
$function$;

-- Règles du gouvernement sur les fils : jamais les groupes créés par des membres (ni les lire, ni les créer, ni les changer)
alter policy r_canaux_gouv on public.canaux using ((( select est_gouvernement()) and (type <> 'prive'::type_canal) and not de_membres));
alter policy i_canaux on public.canaux with check ((( select est_gouvernement()) and (type <> 'prive'::type_canal) and not de_membres));
alter policy u_canaux on public.canaux using ((( select est_gouvernement()) and (type <> 'prive'::type_canal) and not de_membres))
  with check ((( select est_gouvernement()) and (type <> 'prive'::type_canal) and not de_membres));
alter policy d_canaux on public.canaux using ((( select est_gouvernement()) and (type <> 'prive'::type_canal) and not de_membres));
-- Journal : rien des groupes de membres (comme les conversations à deux)
drop trigger if exists journal_canaux_iu on public.canaux;
create trigger journal_canaux_iu after insert or update on public.canaux for each row
  when (new.type <> 'prive'::type_canal and not new.de_membres) execute function journaliser();
drop trigger if exists journal_canaux_d on public.canaux;
create trigger journal_canaux_d after delete on public.canaux for each row
  when (old.type <> 'prive'::type_canal and not old.de_membres) execute function journaliser();

-- Les colonnes de gestion d'un groupe ne se changent que par les fonctions ci-dessous (ou par le gouvernement pour ses groupes)
create or replace function public._canal_membres_garde() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('dk.groupe', true), '') = '1' or auth.uid() is null then return new; end if;
  if (new.admin, new.ajoute_par) is distinct from (old.admin, old.ajoute_par)
     and not (est_gouvernement() and not _canal_prive(new.canal_id)) then
    raise exception 'Seul un responsable du groupe peut changer cela.';
  end if;
  return new;
end $$;
drop trigger if exists canal_membres_garde on public.canal_membres;
create trigger canal_membres_garde before update on public.canal_membres for each row execute function _canal_membres_garde();

-- ============================================================================================ 4. Liste des conversations
drop function if exists public.mes_conversations();
create function public.mes_conversations()
 returns table(id uuid, type text, section text, nom text, description text, lecture_seule boolean, peut_ecrire boolean, pole_id text,
               autre_id uuid, bloque boolean, dernier_contenu text, dernier_auteur text, dernier_moi boolean, dernier_le timestamptz,
               non_lus integer, ordre integer,
               -- messagerie_v6
               de_membres boolean, groupe boolean, admin boolean, sourdine boolean, photo text, ne_recoit_plus boolean,
               autre_feminin boolean, nb_membres integer, vide boolean)
 language sql stable security definer set search_path to 'public' as $function$
  -- (perf) fils lisibles trouvés en une fois ; (messagerie_v6) le gouvernement ne voit plus les groupes (échanges privés),
  -- sourdine, groupe de membres, responsable, « ne reçoit plus vos messages », accord (« connectée »).
  with moi as materialized (
    select auth.uid() as uid, est_gouvernement() as gouv, a_signe_charte() as charte,
           (a_signe_charte() and porte_la_carte()) as carte,
           greatest(now() - interval '14 days', coalesce((select p.charte_signee_le from profils p where p.id = auth.uid()), now())) as lu_defaut
  ), lis as (
    select k.id as cid from canaux k, moi
     where moi.uid is not null and ((moi.gouv and k.type in ('annonces', 'pole')) or (k.type = 'annonces' and moi.charte) or (k.ouvert_a_tous and moi.carte))
    union
    select m.canal_id from canal_membres m, moi where m.profil_id = moi.uid
    union
    select k.id from pole_membres pm join canaux k on k.pole_id = pm.pole_id, moi where pm.profil_id = moi.uid
  )
  select k.id, k.type::text,
         case when k.type = 'prive' then 'prive' when k.type = 'annonces' then 'annonces' when k.type = 'pole' then 'pole' else 'salon' end,
         case when k.type = 'prive' then coalesce(nom_affiche(a.autre), 'Ancien membre') else k.nom end,
         case when k.type = 'prive' then null else k.description end,
         k.lecture_seule,
         (not k.lecture_seule or moi.gouv),
         k.pole_id,
         a.autre,
         coalesce(a.autre is not null and _l6_bloque(a.autre), false),
         case when d.id is null then null when d.retire_le is not null then 'Message retiré.' else left(d.contenu, 160) end,
         case when d.id is null then null when d.auteur_id = moi.uid then 'Vous' else d.auteur_nom end,
         d.auteur_id = moi.uid,
         d.created_at,
         (select count(*)::int from (select 1 from messages x
            where x.canal_id = k.id and x.auteur_id is distinct from moi.uid and x.retire_le is null
              and x.created_at > coalesce(cl.lu_jusquau, cm.lu_jusquau, moi.lu_defaut) limit 99) z),
         k.ordre,
         k.de_membres,
         k.type = 'groupe' and not coalesce(k.ouvert_a_tous, false),
         coalesce(cm.admin, false),
         coalesce(cm.sourdine_jusquau > now(), false),
         k.photo_chemin,
         coalesce(a.autre is not null and exists (select 1 from blocages b where b.profil_id = a.autre and b.bloque_id = moi.uid), false),
         case when a.autre is not null then (select pe.sexe = 'F' from personnes pe where pe.profil_id = a.autre order by pe.created_at limit 1) end,
         case when k.type = 'groupe' then (select count(*)::int from canal_membres z where z.canal_id = k.id) end,
         d.id is null
    from lis join canaux k on k.id = lis.cid cross join moi
    left join canal_lectures cl on cl.canal_id = k.id and cl.profil_id = moi.uid
    left join canal_membres cm on cm.canal_id = k.id and cm.profil_id = moi.uid
    left join lateral (select m.profil_id as autre from canal_membres m
                        where k.type = 'prive' and m.canal_id = k.id and m.profil_id <> moi.uid limit 1) a on true
    left join lateral (select x.id, x.contenu, x.auteur_id, x.auteur_nom, x.created_at, x.retire_le
                         from messages x where x.canal_id = k.id order by x.created_at desc limit 1) d on true
   order by coalesce(d.created_at, k.created_at) desc;
$function$;
revoke all on function public.mes_conversations() from public, anon;
grant execute on function public.mes_conversations() to authenticated, service_role;

create or replace function public.messages_non_lus()
 returns integer language sql stable security definer set search_path to 'public' as $function$
  -- (perf) seulement le compte ; (messagerie_v6) groupes privés hors du gouvernement, conversations en sourdine non comptées
  -- (comme WhatsApp : la pastille de l'appli ignore les conversations en sourdine).
  with moi as materialized (
    select auth.uid() as uid, est_gouvernement() as gouv, a_signe_charte() as charte,
           (a_signe_charte() and porte_la_carte()) as carte,
           greatest(now() - interval '14 days', coalesce((select p.charte_signee_le from profils p where p.id = auth.uid()), now())) as lu_defaut
  ), lis as (
    select k.id as cid from canaux k, moi
     where moi.uid is not null and ((moi.gouv and k.type in ('annonces', 'pole')) or (k.type = 'annonces' and moi.charte) or (k.ouvert_a_tous and moi.carte))
    union
    select m.canal_id from canal_membres m, moi where m.profil_id = moi.uid
    union
    select k.id from pole_membres pm join canaux k on k.pole_id = pm.pole_id, moi where pm.profil_id = moi.uid
  )
  select coalesce(sum(n.c), 0)::int
    from lis join canaux k on k.id = lis.cid cross join moi
    left join canal_lectures cl on cl.canal_id = k.id and cl.profil_id = moi.uid
    left join canal_membres cm on cm.canal_id = k.id and cm.profil_id = moi.uid
    left join lateral (select m.profil_id as autre from canal_membres m
                        where k.type = 'prive' and m.canal_id = k.id and m.profil_id <> moi.uid limit 1) a on true
    cross join lateral (select count(*)::int as c from (select 1 from messages x
            where x.canal_id = k.id and x.auteur_id is distinct from moi.uid and x.retire_le is null
              and x.created_at > coalesce(cl.lu_jusquau, cm.lu_jusquau, moi.lu_defaut) limit 99) z) n
   where not coalesce(a.autre is not null and _l6_bloque(a.autre), false)
     and not coalesce(cm.sourdine_jusquau > now(), false);
$function$;

-- Un seul appel à l'ouverture de l'espace : messages non lus, notifications non lues, réglages de la messagerie
create or replace function public.etat_messagerie() returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'messages_non_lus', messages_non_lus(),
    'notifications_non_lues', (select count(*)::int from notifications where profil_id = auth.uid() and lue_le is null),
    'reglages', mes_reglages_messagerie()) end;
$$;
revoke all on function public.etat_messagerie() from public, anon;
grant execute on function public.etat_messagerie() to authenticated, service_role;

-- ============================================================================================ 5. Notifications (C)
create or replace function public._notif_hors_plafond(p_type text, p_categorie text)
 returns boolean language sql immutable set search_path to 'public', 'pg_temp' as $function$
  -- (messagerie_v6, vague 12 P05-b) Le plafond anti-insistance (6 sonneries par jour) ne s'applique PLUS qu'aux annonces, aux
  -- activités, aux ressources et aux sollicitations entre membres (coucou, messages de groupe, talents). Une notification de
  -- travail (demande confiée, nouvelle demande, réponse, rendez-vous, deuil, urgence, AG, modération…) n'est jamais bloquée.
  -- La nuit, tout reste reporté selon les heures calmes (sauf urgence).
  select coalesce(not (
           (coalesce(p_categorie, '') in ('annonces', 'activites', 'ressources') and p_type is distinct from 'ag.convocation')
        or p_type in ('membre.coucou', 'message.groupe')
        or (p_type like 'talents.%' and coalesce(p_categorie, '') <> 'equipe')), true);
$function$;

-- Recalcule la notification « messages » de chaque destinataire d'une conversation : nombre de messages encore là, titre selon le
-- dernier (vocal, photo…), texte du dernier. Si plus rien : la ligne quitte la cloche (et ne part plus en push ni par e-mail).
-- p_message : un message retiré ou masqué (toutes les lignes qui le comptent, lues ou non) ; sinon : les lignes non lues.
-- (section 15, S-B1) Un message dont l'auteur a effacé son compte n'est plus compté : ni son nom ni son texte ne restent.
create or replace function public._notif_messages_recalculer(p_canal uuid, p_profils uuid[] default null, p_message uuid default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux; n notifications; ids uuid[]; cnt int; d messages; v_auteur text; v_titre text; v_corps text; v_lu timestamptz;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null then return; end if;
  for n in select x.* from notifications x
            where x.url = '/espace#messages/' || p_canal and x.type in ('message.prive', 'message.groupe') and x.resume_id is null
              and (p_profils is null or x.profil_id = any(p_profils))
              and (case when p_message is null then x.lue_le is null
                        else x.cle = 'msg:' || p_message or ('msg:' || p_message) = any(x.cles_fusionnees)
                             or (x.lue_le is null and coalesce(x.cle, '') not like 'msg:%') end)
  loop
    ids := array(select substr(c, 5)::uuid from unnest(array_prepend(n.cle, n.cles_fusionnees)) c
                  where c like 'msg:%' and substr(c, 5) ~ '^[0-9a-f-]{36}$');
    -- (section 15) « X vous a ajouté au groupe » sans message fondu dedans : ce n'est pas un compte de messages, on n'y touche pas
    if cardinality(ids) = 0 and coalesce(n.cle, '') like 'groupe:%' then continue; end if;
    d := null;
    if cardinality(ids) > 0 then
      select count(*) into cnt from messages m
       where m.id = any(ids) and m.retire_le is null and m.auteur_id is distinct from n.profil_id
         and not exists (select 1 from moderation_originaux o where o.type_contenu = 'message' and o.contenu_id = m.id)
         and not exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null);   -- (S-B1) compte effacé
      select m.* into d from messages m
       where m.id = any(ids) and m.retire_le is null and m.auteur_id is distinct from n.profil_id
         and not exists (select 1 from moderation_originaux o where o.type_contenu = 'message' and o.contenu_id = m.id)
         and not exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)
       order by m.created_at desc limit 1;
    else
      -- notification d'avant ce lot (clé par quart d'heure) : les messages non lus de la conversation, sur 12 h au plus
      v_lu := greatest(coalesce((select lu_jusquau from canal_lectures where canal_id = p_canal and profil_id = n.profil_id),
                                (select lu_jusquau from canal_membres where canal_id = p_canal and profil_id = n.profil_id), '-infinity'),
                       n.creee_le - interval '12 hours');
      select count(*) into cnt from messages m
       where m.canal_id = p_canal and m.created_at > v_lu and m.retire_le is null and m.auteur_id is distinct from n.profil_id
         and not exists (select 1 from moderation_originaux o where o.type_contenu = 'message' and o.contenu_id = m.id)
         and not exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null);
      select m.* into d from messages m
       where m.canal_id = p_canal and m.created_at > v_lu and m.retire_le is null and m.auteur_id is distinct from n.profil_id
         and not exists (select 1 from moderation_originaux o where o.type_contenu = 'message' and o.contenu_id = m.id)
         and not exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)
       order by m.created_at desc limit 1;
    end if;
    if coalesce(cnt, 0) = 0 or d.id is null then
      delete from notifications where id = n.id;
      continue;
    end if;
    v_auteur := coalesce(nullif(btrim(d.auteur_nom), ''), 'Un membre');
    if k.type = 'prive' then
      v_titre := case when cnt > 1 then cnt || ' messages ' || _de(v_auteur)
                      when d.piece_genre = 'vocal' then 'Message vocal ' || _de(v_auteur)
                      when d.piece_genre = 'photo' then 'Photo ' || _de(v_auteur)
                      when d.piece_genre = 'video' then 'Vidéo ' || _de(v_auteur)
                      when d.piece_genre = 'document' then 'Document ' || _de(v_auteur)
                      else 'Message ' || _de(v_auteur) end;
      v_corps := left(d.contenu, 140);
    else
      v_titre := left(k.nom, 80) || case when cnt > 1 then ' : ' || cnt || ' messages' else '' end;
      v_corps := split_part(v_auteur, ' ', 1) || ' : ' || left(d.contenu, 120);
    end if;
    update notifications set titre = left(v_titre, 120), corps = left(v_corps, 300), nombre = cnt
     where id = n.id and (titre, corps, nombre) is distinct from (left(v_titre, 120), left(v_corps, 300), cnt);
  end loop;
end $$;
revoke all on function public._notif_messages_recalculer(uuid, uuid[], uuid) from public, anon, authenticated;

create or replace function public._notif_message_canal()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
-- (messagerie_v6) clé PAR MESSAGE (plus par quart d'heure : le 2e message n'était jamais compté) ; la ligne du fil est recalculée
-- (« 3 messages d'Alassane », « Message vocal (0:37) ») ; groupes de toute taille (regroupement au lieu du silence au-delà de 30) ;
-- sourdine respectée ; @mentions : la personne citée est prévenue à part, même en sourdine.
declare k canaux; dest uuid[]; cites uuid[]; v_auteur text;
begin
  begin
    select * into k from canaux where id = new.canal_id;
    if k.id is null or k.type not in ('prive','groupe') or coalesce(k.ouvert_a_tous, false) then return null; end if;
    v_auteur := coalesce(nullif(btrim(new.auteur_nom), ''), 'Un membre');
    cites := case when k.type = 'groupe' then array(select distinct x from unnest(coalesce(new.mentions, '{}')) x
                                                      where x is distinct from new.auteur_id
                                                        and exists (select 1 from canal_membres m where m.canal_id = k.id and m.profil_id = x))
                  else '{}' end;
    dest := array(select m.profil_id from canal_membres m
                   where m.canal_id = k.id and m.profil_id is distinct from new.auteur_id
                     and not coalesce(m.sourdine_jusquau > now(), false)
                     and not (m.profil_id = any(cites)));
    if cardinality(dest) > 0 then
      perform notifier(dest, case when k.type = 'prive' then 'message.prive' else 'message.groupe' end,
        case when k.type = 'prive' then 'Message ' || _de(v_auteur) else left(k.nom, 80) end,
        case when k.type = 'prive' then left(new.contenu, 140) else split_part(v_auteur, ' ', 1) || ' : ' || left(new.contenu, 120) end,
        '/espace#messages/' || k.id, 'msg:' || new.id, 1::smallint);
      perform _notif_messages_recalculer(k.id, dest, null);
    end if;
    if cardinality(cites) > 0 then
      perform notifier(cites, 'message.mention', v_auteur || ' vous cite dans « ' || left(k.nom, 60) || ' »',
        left(new.contenu, 140), '/espace#messages/' || k.id, 'mention:' || new.id, 1::smallint);
    end if;
  exception when others then raise log '_notif_message_canal : %', sqlerrm;
  end;
  return null;
end $function$;

-- Un message retiré (auteur ou modération) ou masqué : la cloche se recalcule chez chacun, la mention disparaît
create or replace function public._notif_message_retire() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  begin
    perform _notif_messages_recalculer(new.canal_id, null, new.id);
    delete from notifications where cle = 'mention:' || new.id;
  exception when others then raise log '_notif_message_retire : %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public._notif_message_retire() from public, anon, authenticated;
drop trigger if exists zz_notif_message_retire on public.messages;
create trigger zz_notif_message_retire after update of retire_le, contenu on public.messages for each row
  when (old.retire_le is distinct from new.retire_le or old.contenu is distinct from new.contenu)
  execute function _notif_message_retire();

-- ============================================================================================ 6. Pièces retirées (D) et photos de groupe
create or replace function public._l14_piece_lisible(p_bucket text, p_nom text)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  -- (messagerie_v6) pièce d'un message retiré : plus personne (l'auteur non plus) ; le cercle de modération seul, si le message
  -- est signalé, pendant les 30 jours où elle est gardée. Photo d'un groupe : ses membres.
  select auth.uid() is not null and (
    exists (select 1 from messages m
             where (m.piece_chemin = p_nom or m.piece_mini = p_nom)
               and (case when m.piece_genre = 'vocal' then 'vocaux' else 'pieces_messages' end) = p_bucket
               and m.piece_retire_le is null and m.piece_efface_le is null
               and not exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)
               and peut_lire_canal(m.canal_id))
    or (split_part(p_nom, '/', 2) = auth.uid()::text
        and not exists (select 1 from messages m where m.piece_chemin = p_nom or m.piece_mini = p_nom)
        and not exists (select 1 from canaux k where k.photo_chemin = p_nom))
    or (p_bucket = 'pieces_messages' and exists (select 1 from canaux k where k.photo_chemin = p_nom and peut_lire_canal(k.id)))
    or (_moderateur_messages() and exists (
          select 1 from messages m
           where (m.piece_chemin = p_nom or m.piece_mini = p_nom)
             and (case when m.piece_genre = 'vocal' then 'vocaux' else 'pieces_messages' end) = p_bucket
             and m.piece_efface_le is null and coalesce(m.piece_retire_le, now()) > now() - interval '30 days'
             and exists (select 1 from signalements_contenus s where s.type_contenu = 'message' and s.contenu_id = m.id))));
$function$;

create or replace function public._l14_piece_supprimable(p_bucket text, p_nom text)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  -- (messagerie_v6) l'auteur n'efface plus le fichier d'un message (même retiré : il est gardé 30 jours pour la modération) ;
  -- seulement un envoi abandonné ou une ancienne photo de groupe qui n'est plus utilisée.
  select auth.uid() is not null and p_bucket in ('vocaux', 'pieces_messages')
     and split_part(p_nom, '/', 2) = auth.uid()::text
     and not exists (select 1 from messages m where m.piece_chemin = p_nom or m.piece_mini = p_nom)
     and not exists (select 1 from canaux k where k.photo_chemin = p_nom);
$function$;

do $f$
declare d text := pg_get_functiondef('fichiers_a_effacer()'::regprocedure); n text;
begin
  n := replace(d, $a$                   and (m.piece_retire_le is not null
                        or exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)))$a$,
    $b$                   and ((m.piece_retire_le is not null and m.piece_retire_le < now() - interval '30 days')   -- (messagerie_v6) gardée 30 jours
                        or exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)))$b$);
  n := replace(n, $a$     and not exists (select 1 from messages m where m.piece_chemin = o.name or m.piece_mini = o.name);$a$,
    $b$     and not exists (select 1 from messages m where m.piece_chemin = o.name or m.piece_mini = o.name)
     and not exists (select 1 from canaux k where k.photo_chemin = o.name);   -- (messagerie_v6) photo d'un groupe$b$);
  if n = d or position('30 days' in n) = 0 or position('photo_chemin' in n) = 0 then raise exception 'messagerie_v6 : fichiers_a_effacer non modifiable'; end if;
  execute n;
end $f$;

-- Le cercle de modération ouvre la pièce d'un message signalé (lien signé ensuite, par la règle ci-dessus)
create or replace function public.moderation_piece(p_message uuid) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when not _moderateur_messages() then null else (
    select jsonb_build_object('bucket', case when m.piece_genre = 'vocal' then 'vocaux' else 'pieces_messages' end,
                              'chemin', m.piece_chemin, 'genre', m.piece_genre, 'retire', m.piece_retire_le is not null)
      from messages m
     where m.id = p_message and m.piece_chemin is not null and m.piece_efface_le is null
       and coalesce(m.piece_retire_le, now()) > now() - interval '30 days'
       and exists (select 1 from signalements_contenus s where s.type_contenu = 'message' and s.contenu_id = m.id)) end;
$$;
revoke all on function public.moderation_piece(uuid) from public, anon;
grant execute on function public.moderation_piece(uuid) to authenticated, service_role;

-- ============================================================================================ 7. Règles d'envoi (F)
do $f$
declare d text := pg_get_functiondef('_messages_garde()'::regprocedure); n text;
begin
  n := replace(d, $a$    if not exists(select 1 from messages where canal_id = k.id and auteur_id = autre)
       and (select count(*) from messages where canal_id = k.id and auteur_id = auth.uid()) >= 5 then
      raise exception 'Attendez sa réponse avant d’écrire encore : 5 messages sont restés sans réponse.';
    end if;$a$,
  $b$    -- (messagerie_v6) 5 messages d'affilée sans réponse, comptés depuis SA dernière réponse (une réponse ancienne ne lève plus la règle)
    if (select count(*) from messages
         where canal_id = k.id and auth.uid() = auteur_id
           and created_at > coalesce((select max(created_at) from messages where canal_id = k.id and auteur_id = autre), '-infinity'::timestamptz)) >= 5 then
      raise exception 'Attendez sa réponse avant d’écrire encore : 5 messages sont restés sans réponse.';
    end if;$b$);
  if n = d then raise exception 'messagerie_v6 : _messages_garde non modifiable'; end if;
  execute n;
end $f$;

do $f$
declare d text := pg_get_functiondef('ouvrir_conversation(uuid)'::regprocedure); n text;
begin
  n := replace(d, $a$    if not est_gouvernement() and (select count(*) from canaux k join canal_membres a on a.canal_id = k.id and a.profil_id = auth.uid()
                                     where k.type = 'prive' and k.created_at > now() - interval '24 hours') >= 5 then
      raise exception 'Vous avez ouvert beaucoup de conversations aujourd’hui : réessayez demain.';
    end if;
    insert into canaux(nom, type) values (nom_affiche(auth.uid()) || ' · ' || nom_affiche(autre), 'prive') returning id into c;$a$,
  $b$    -- (messagerie_v6) seulement les conversations que J'OUVRE (24 h glissantes) : un nouveau qui reçoit des coucous peut répondre
    if not est_gouvernement() and (select count(*) from canaux k where k.cree_par = auth.uid() and (k.type = 'prive' or k.de_membres)
                                     and k.created_at > now() - interval '24 hours') >= 5 then
      raise exception 'Vous avez ouvert 5 nouvelles conversations en 24 heures : vous pourrez en ouvrir une autre dans %.',
        (select case when h <= 1 then 'moins d’une heure' else h || ' heures' end
           from (select ceil(extract(epoch from (min(x.created_at) + interval '24 hours' - now())) / 3600)::int as h
                   from (select k.created_at from canaux k where k.cree_par = auth.uid() and (k.type = 'prive' or k.de_membres)
                           and k.created_at > now() - interval '24 hours' order by k.created_at desc limit 5) x) z);
    end if;
    -- (messagerie_v6, S-B2) aucun nom stocké : le nom d'une conversation privée est construit à l'affichage (mes_conversations)
    insert into canaux(nom, type, cree_par) values ('Conversation', 'prive', auth.uid()) returning id into c;$b$);
  if n = d then raise exception 'messagerie_v6 : ouvrir_conversation non modifiable'; end if;
  execute n;
end $f$;

do $f$
declare d text := pg_get_functiondef('signaler_contenu(text,uuid,text,text)'::regprocedure); n text;
begin
  n := replace(d, $a$p_motif not in ('blessant','faux','prive','mineur','arnaque','division','autre')$a$,
                  $b$p_motif not in ('blessant','faux','prive','mineur','arnaque','division','harcelement','autre')$b$);
  if n = d then raise exception 'messagerie_v6 : signaler_contenu non modifiable'; end if;
  execute n;
end $f$;

-- Réponse citée, transfert, mentions : vérifiés par la base
create or replace function public._messages_v6_garde() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare s messages; k canaux;
begin
  if new.reponse_a is not null and not exists (select 1 from messages m where m.id = new.reponse_a and m.canal_id = new.canal_id) then
    new.reponse_a := null;
  end if;
  if new.transfere_de is not null then
    select * into s from messages where id = new.transfere_de;
    if s.id is null or not peut_lire_canal(s.canal_id) then raise exception 'Message introuvable : il ne peut pas être transféré.'; end if;
    if s.retire_le is not null or exists (select 1 from moderation_originaux o where o.type_contenu = 'message' and o.contenu_id = s.id) then
      raise exception 'Ce message a été retiré : il ne peut pas être transféré.'; end if;
    if exists (select 1 from signalements_contenus x where x.type_contenu = 'message' and x.contenu_id = s.id) then
      raise exception 'Ce message a été signalé au bureau : il ne peut pas être transféré.'; end if;
    if s.canal_id = new.canal_id then raise exception 'Choisissez une autre conversation.'; end if;
  end if;
  if new.mentions is not null then
    select * into k from canaux where id = new.canal_id;
    new.mentions := case when k.type = 'groupe' then
      (select array_agg(distinct x) from (select x from unnest(new.mentions) x
         where exists (select 1 from canal_membres m where m.canal_id = new.canal_id and m.profil_id = x) limit 20) z) end;
  end if;
  return new;
end $$;
drop trigger if exists messages_v6_garde on public.messages;
create trigger messages_v6_garde before insert on public.messages for each row execute function _messages_v6_garde();

-- ============================================================================================ 8. Groupes (B)
-- Peut-on mettre p_autre dans le groupe p_canal (ou un nouveau groupe, p_canal null, avec p_avec) ? null = oui, sinon la raison.
create or replace function public._groupe_refus(p_canal uuid, p_autre uuid, p_avec uuid[] default '{}') returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); tous uuid[];
begin
  if p_autre is null or p_autre = moi then return 'personne'; end if;
  if not _profil_actif(p_autre) or not exists (select 1 from profils where id = p_autre and charte_signee_le is not null) then
    return 'compte'; end if;
  if exists (select 1 from blocages where (profil_id = moi and bloque_id = p_autre) or (profil_id = p_autre and bloque_id = moi)) then
    return 'blocage'; end if;
  if p_canal is not null and exists (select 1 from canal_membres where canal_id = p_canal and profil_id = p_autre) then return 'deja'; end if;
  -- Mineurs : jamais dans un groupe avec un adulte hors de leur famille directe (ni ajoutés par lui)
  tous := array(select distinct x from (select profil_id x from canal_membres where canal_id = p_canal
                                        union select unnest(p_avec) union select moi) z where x is not null and x <> p_autre);
  if est_mineur(p_autre) then
    if exists (select 1 from unnest(tous) x where not est_mineur(x) and not _famille_directe(x, p_autre)) then return 'mineur'; end if;
    if exists (select 1 from unnest(tous) x where est_mineur(x))
       and exists (select 1 from profils where id = p_autre and foyer_parent_id is null) then return 'mineur'; end if;
  else
    if exists (select 1 from unnest(tous) x where est_mineur(x) and not _famille_directe(x, p_autre)) then return 'mineur'; end if;
  end if;
  return null;
end $$;
revoke all on function public._groupe_refus(uuid, uuid, uuid[]) from public, anon, authenticated;

create or replace function public._groupe_lib_refus(p_raison text) returns text language sql immutable as $$
  select case p_raison when 'deja' then 'déjà dans le groupe' when 'mineur' then 'pas possible (protection des jeunes)'
                       else 'ne peut pas être ajouté' end;
$$;

-- Qui gère ce groupe ? Groupe de membres : ses responsables. Groupe de la maison sans responsable : tout membre peut inviter.
create or replace function public._groupe_puis_gerer(p_canal uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from canaux k join canal_membres m on m.canal_id = k.id and m.profil_id = auth.uid()
                  where k.id = p_canal and k.type = 'groupe' and not coalesce(k.ouvert_a_tous, false)
                    and (m.admin or (not k.de_membres and not exists (select 1 from canal_membres z where z.canal_id = k.id and z.admin))));
$$;

create or replace function public.groupe_creer(p_nom text, p_membres uuid[], p_description text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); c uuid; x uuid; r text; ok uuid[] := '{}'; refus jsonb := '[]'; v_nom text := left(btrim(coalesce(p_nom, '')), 60);
begin
  if moi is null or not a_signe_charte() then raise exception 'Signez d’abord la charte de la maison.'; end if;
  if not porte_la_carte() then raise exception 'Créer un groupe est réservé aux porteurs de la carte.'; end if;
  if not _profil_actif(moi) then raise exception 'Votre compte ne permet plus d’écrire.'; end if;
  if char_length(v_nom) < 2 then raise exception 'Donnez un nom au groupe.'; end if;
  if _message_interdit(v_nom) then raise exception 'Ce nom ne peut pas être utilisé.'; end if;
  if coalesce(cardinality(p_membres), 0) = 0 then raise exception 'Choisissez au moins une personne.'; end if;
  if cardinality(p_membres) > 255 then raise exception 'Un groupe compte 256 personnes au plus.'; end if;
  if (select count(*) from canaux where cree_par = moi and de_membres and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Vous avez créé 5 groupes en 24 heures : réessayez plus tard.'; end if;
  foreach x in array (select array_agg(distinct y) from unnest(p_membres) y) loop
    r := _groupe_refus(null, x, ok);
    if r is null then ok := ok || x;
    elsif r <> 'personne' then refus := refus || jsonb_build_object('nom', nom_affiche(x), 'raison', _groupe_lib_refus(r)); end if;
  end loop;
  if cardinality(ok) = 0 then raise exception 'Aucune des personnes choisies ne peut être ajoutée.'; end if;
  perform set_config('dk.groupe', '1', true);
  insert into canaux (nom, type, de_membres, cree_par, description) values (v_nom, 'groupe', true, moi, nullif(left(btrim(coalesce(p_description, '')), 200), ''))
  returning id into c;
  insert into canal_membres (canal_id, profil_id, admin, ajoute_par) values (c, moi, true, moi);
  insert into canal_membres (canal_id, profil_id, admin, ajoute_par, lu_jusquau) select c, y, false, moi, now() - interval '1 second' from unnest(ok) y;
  perform set_config('dk.groupe', '', true);
  perform notifier(ok, 'message.groupe', nom_affiche(moi) || ' vous a ajouté au groupe « ' || v_nom || ' »', 'Touchez pour ouvrir le groupe.',
                   '/espace#messages/' || c, 'groupe:' || c || ':ajout:' || moi, 1::smallint);   -- (S-B1) clé : qui a ajouté
  return jsonb_build_object('canal', c, 'ajoutes', cardinality(ok), 'refus', refus);
end $$;

create or replace function public.groupe_ajouter(p_canal uuid, p_membres uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); x uuid; r text; ok uuid[] := '{}'; refus jsonb := '[]'; k canaux; n int;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or not _groupe_puis_gerer(p_canal) then raise exception 'Seul un responsable du groupe peut ajouter quelqu’un.'; end if;
  if not porte_la_carte() then raise exception 'Ajouter quelqu’un est réservé aux porteurs de la carte.'; end if;
  n := (select count(*) from canal_membres where canal_id = p_canal);
  foreach x in array (select array_agg(distinct y) from unnest(p_membres) y) loop
    r := _groupe_refus(p_canal, x, ok);
    if r is null and n + cardinality(ok) >= 256 then r := 'plein'; end if;
    if r is null then ok := ok || x;
    elsif r <> 'personne' then refus := refus || jsonb_build_object('nom', nom_affiche(x),
      'raison', case when r = 'plein' then 'le groupe est complet (256)' else _groupe_lib_refus(r) end); end if;
  end loop;
  if cardinality(ok) > 0 then
    perform set_config('dk.groupe', '1', true);
    insert into canal_membres (canal_id, profil_id, admin, ajoute_par, lu_jusquau) select p_canal, y, false, moi, now() - interval '1 second' from unnest(ok) y
    on conflict do nothing;
    perform set_config('dk.groupe', '', true);
    perform notifier(ok, 'message.groupe', nom_affiche(moi) || ' vous a ajouté au groupe « ' || k.nom || ' »', 'Touchez pour ouvrir le groupe.',
                     '/espace#messages/' || p_canal, 'groupe:' || p_canal || ':ajout:' || moi || ':' || extract(epoch from now())::bigint, 1::smallint);
  end if;
  return jsonb_build_object('ajoutes', cardinality(ok), 'refus', refus);
end $$;

create or replace function public.groupe_retirer(p_canal uuid, p_profil uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or not _groupe_puis_gerer(p_canal) or not exists (select 1 from canal_membres where canal_id = p_canal and profil_id = auth.uid() and admin)
  then raise exception 'Seul un responsable du groupe peut retirer quelqu’un.'; end if;
  if p_profil = auth.uid() then raise exception 'Pour partir, touchez « Quitter le groupe ».'; end if;
  perform set_config('dk.groupe', '1', true);
  delete from canal_membres where canal_id = p_canal and profil_id = p_profil;
  perform set_config('dk.groupe', '', true);
end $$;

create or replace function public.groupe_responsable(p_canal uuid, p_profil uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from canal_membres m join canaux k on k.id = m.canal_id
                  where m.canal_id = p_canal and m.profil_id = auth.uid() and m.admin and k.type = 'groupe') then
    raise exception 'Seul un responsable du groupe peut nommer un responsable.'; end if;
  if not p_oui and p_profil = auth.uid() and (select count(*) from canal_membres where canal_id = p_canal and admin) <= 1 then
    raise exception 'Le groupe a besoin d’au moins un responsable : nommez-en un autre d’abord.'; end if;
  perform set_config('dk.groupe', '1', true);
  update canal_membres set admin = coalesce(p_oui, false) where canal_id = p_canal and profil_id = p_profil;
  perform set_config('dk.groupe', '', true);
end $$;

create or replace function public.groupe_quitter(p_canal uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux; etait_admin boolean;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then raise exception 'Ce n’est pas un groupe.'; end if;
  select admin into etait_admin from canal_membres where canal_id = p_canal and profil_id = auth.uid();
  if not found then return; end if;
  perform set_config('dk.groupe', '1', true);
  delete from canal_membres where canal_id = p_canal and profil_id = auth.uid();
  delete from canal_lectures where canal_id = p_canal and profil_id = auth.uid();
  -- le dernier responsable part : le plus ancien membre le devient (groupe de membres)
  if etait_admin and k.de_membres and not exists (select 1 from canal_membres where canal_id = p_canal and admin) then
    update canal_membres set admin = true
     where canal_id = p_canal and profil_id = (select profil_id from canal_membres where canal_id = p_canal order by ajoute_le nulls last limit 1);
  end if;
  perform set_config('dk.groupe', '', true);
  -- groupe de membres vide : il disparaît (ses fichiers partent au ménage)
  if k.de_membres and not exists (select 1 from canal_membres where canal_id = p_canal) then delete from canaux where id = p_canal; end if;
  delete from notifications where profil_id = auth.uid() and url = '/espace#messages/' || p_canal;
end $$;

create or replace function public.groupe_modifier(p_canal uuid, p_nom text default null, p_description text default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux; v_nom text := nullif(left(btrim(coalesce(p_nom, '')), 60), '');
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or not k.de_membres or not exists (select 1 from canal_membres where canal_id = p_canal and profil_id = auth.uid() and admin) then
    raise exception 'Seul un responsable du groupe peut changer son nom ou sa photo.'; end if;
  if v_nom is not null and (char_length(v_nom) < 2 or _message_interdit(v_nom)) then raise exception 'Ce nom ne peut pas être utilisé.'; end if;
  if p_photo is not null and p_photo <> '' and (split_part(p_photo, '/', 1) <> p_canal::text or split_part(p_photo, '/', 2) <> auth.uid()::text
       or p_photo !~ '\.(jpg|jpeg|png|webp)$' or not exists (select 1 from storage.objects o where o.bucket_id = 'pieces_messages' and o.name = p_photo)) then
    raise exception 'La photo n’est pas arrivée : réessayez.'; end if;
  update canaux set nom = coalesce(v_nom, nom),
         description = case when p_description is null then description else nullif(left(btrim(p_description), 200), '') end,
         photo_chemin = case when p_photo is null then photo_chemin when p_photo = '' then null else p_photo end
   where id = p_canal;
end $$;

create or replace function public.regler_sourdine(p_canal uuid, p_duree text) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare v timestamptz;
begin
  v := case p_duree when '8h' then now() + interval '8 hours' when 'semaine' then now() + interval '7 days'
                    when 'toujours' then 'infinity'::timestamptz else null end;
  update canal_membres set sourdine_jusquau = v where canal_id = p_canal and profil_id = auth.uid();
  if not found then raise exception 'Conversation introuvable.'; end if;
  return v;
end $$;

-- Infos du groupe : nom, photo, responsables, membres (pour ses seuls membres)
create or replace function public.groupe_infos(p_canal uuid) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when not exists (select 1 from canal_membres where canal_id = p_canal and profil_id = auth.uid()) then null else (
    select jsonb_build_object(
      'id', k.id, 'nom', k.nom, 'description', k.description, 'photo', k.photo_chemin, 'de_membres', k.de_membres,
      'cree_le', k.created_at, 'cree_par', case when k.de_membres then nom_affiche(k.cree_par) end,
      'moi_admin', coalesce((select admin from canal_membres where canal_id = k.id and profil_id = auth.uid()), false),
      'peut_ajouter', _groupe_puis_gerer(k.id),
      'sourdine_jusquau', (select sourdine_jusquau from canal_membres where canal_id = k.id and profil_id = auth.uid()),
      'membres', coalesce((select jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', coalesce(nom_affiche(m.profil_id), 'Ancien membre'),
                                   'admin', m.admin, 'moi', m.profil_id = auth.uid()) order by m.admin desc, nom_affiche(m.profil_id))
                            from canal_membres m join profils p on p.id = m.profil_id and p.efface_le is null where m.canal_id = k.id), '[]'))
      from canaux k where k.id = p_canal and k.type = 'groupe') end;
$$;

-- Ma famille directe (pour mettre ses enfants ou ses parents dans un groupe : le répertoire ne montre que les majeurs)
create or replace function public.groupe_ma_famille() returns table(id uuid, nom text, mineur boolean) language sql stable security definer
set search_path = public, pg_temp as $$
  select p.id, nom_affiche(p.id), est_mineur(p.id) from profils p
   where auth.uid() is not null and p.id <> auth.uid() and p.charte_signee_le is not null and _profil_actif(p.id)
     and (p.foyer_parent_id = auth.uid() or p.id = (select foyer_parent_id from profils where id = auth.uid())
          or (p.foyer_parent_id is not null and p.foyer_parent_id = (select foyer_parent_id from profils where id = auth.uid())))
   order by 2 limit 30;
$$;

-- ============================================================================================ 9. Réactions, recherche (E)
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  profil_id uuid not null references public.profils(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','😮','😢','🙏')),
  le timestamptz not null default now(),
  primary key (message_id, profil_id));
alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated;
drop policy if exists r_message_reactions on public.message_reactions;
create policy r_message_reactions on public.message_reactions for select to authenticated
  using (exists (select 1 from messages m where m.id = message_id and peut_lire_canal(m.canal_id)));
grant select on public.message_reactions to authenticated;

create or replace function public.reagir(p_message uuid, p_emoji text) returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare m messages; k canaux; autre uuid;
begin
  select * into m from messages where id = p_message;
  if m.id is null or auth.uid() is null or not peut_lire_canal(m.canal_id) or m.retire_le is not null then raise exception 'Message introuvable.'; end if;
  select * into k from canaux where id = m.canal_id;
  if k.lecture_seule and not est_gouvernement() then raise exception 'On ne réagit pas aux annonces.'; end if;
  if k.type = 'prive' then
    select profil_id into autre from canal_membres where canal_id = k.id and profil_id <> auth.uid() limit 1;
    if exists (select 1 from blocages where (profil_id = auth.uid() and bloque_id = autre) or (profil_id = autre and bloque_id = auth.uid())) then
      raise exception 'Ce membre ne reçoit plus vos messages.'; end if;
  end if;
  if p_emoji is null or p_emoji = '' then delete from message_reactions where message_id = p_message and profil_id = auth.uid(); return; end if;
  insert into message_reactions (message_id, profil_id, emoji) values (p_message, auth.uid(), p_emoji)
  on conflict (message_id, profil_id) do update set emoji = excluded.emoji, le = now();
end $$;

create or replace function public.reactions_canal(p_canal uuid) returns table(message_id uuid, emoji text, nombre int, moi boolean, noms text)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.message_id, r.emoji, count(*)::int, bool_or(r.profil_id = auth.uid()),
         string_agg(case when r.profil_id = auth.uid() then 'Vous' else split_part(coalesce(nom_affiche(r.profil_id), ''), ' ', 1) end, ', ' order by r.le)
    from message_reactions r join messages m on m.id = r.message_id
   where peut_lire_canal(p_canal) and m.canal_id = p_canal and m.retire_le is null
     and m.created_at > now() - interval '120 days'
   group by r.message_id, r.emoji;
$$;

-- Chercher dans le texte de mes messages (toutes mes conversations, ou une seule)
create or replace function public.chercher_messages(p_q text, p_canal uuid default null)
returns table(id uuid, canal_id uuid, extrait text, auteur text, le timestamptz) language sql stable security definer
set search_path = public, pg_temp as $$
  with q as (select '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as motif)
  select m.id, m.canal_id, left(m.contenu, 200), case when m.auteur_id = auth.uid() then 'Vous' else m.auteur_nom end, m.created_at
    from messages m, q
   where auth.uid() is not null and char_length(btrim(coalesce(p_q, ''))) >= 2 and m.retire_le is null
     and (p_canal is null or m.canal_id = p_canal)
     and m.canal_id in (select x.id from mes_conversations() x where not x.bloque)
     and extensions.unaccent(lower(m.contenu)) like extensions.unaccent(lower(q.motif))
   order by m.created_at desc limit 40;
$$;

-- ============================================================================================ 10. Arrivées (même règle que la conversation)
create or replace function public.arrivees_recentes()
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  -- (perf) d'abord les 14 derniers jours, puis la règle de visibilité sur ces seules lignes.
  -- (messagerie_v6) « Envoyer un message » suit la règle d'ouvrir_conversation : MA carte, même âge (majeur / mineur) ;
  -- la carte du nouveau n'est plus exigée (le coucou lui ouvrait déjà une conversation).
  with moi as materialized (select auth.uid() as uid, porte_la_carte() as carte, est_mineur(auth.uid()) as mineur)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'profil_id', a.profil_id,
      'prenom', initcap(split_part(btrim(coalesce(p.prenom, '')), ' ', 1)),
      'nom', nullif(btrim(coalesce(nullif(p.nom_usage, ''), p.nom, '')), ''),
      'famille', nullif(btrim(coalesce(p.nom, '')), ''),
      'village', coalesce((select v.nom from villages v where v.id = p.village_id), nullif(btrim(p.village), '')),
      'arrive_le', a.arrive_le,
      'coucou_fait', exists (select 1 from coucous c where c.de = moi.uid and c.a = a.profil_id),
      'peut_ecrire', moi.carte and moi.mineur = est_mineur(a.profil_id) and not moi.mineur))
      order by a.arrive_le desc), '[]')
    from moi, arrivees a join profils p on p.id = a.profil_id
   where a.arrive_le > now() - interval '14 days' and a.profil_id <> moi.uid
     and _bo_arrivee_visible(a) $function$;

-- ============================================================================================ 10b. Parent ↔ enfant relié (vague 5, P43)
-- Une mère écrit à sa fille de 17 ans reliée ; frères et sœurs mineurs entre eux selon la famille directe.
do $f$
declare d text := pg_get_functiondef('ouvrir_conversation(uuid)'::regprocedure); n text;
begin
  n := replace(d, $a$  if est_mineur(auth.uid()) <> est_mineur(autre) then raise exception 'Conversation impossible'; end if;
  if est_mineur(auth.uid()) and exists(select 1 from profils where id in (auth.uid(), autre) and foyer_parent_id is null) then$a$,
  $b$  -- (messagerie_v6) majeur ↔ mineur : seulement en famille directe (parent et enfant relié, frères et sœurs rattachés)
  if est_mineur(auth.uid()) <> est_mineur(autre) and not _famille_directe(auth.uid(), autre) then raise exception 'Conversation impossible'; end if;
  if est_mineur(auth.uid()) and est_mineur(autre) and not _famille_directe(auth.uid(), autre)
     and exists(select 1 from profils where id in (auth.uid(), autre) and foyer_parent_id is null) then$b$);
  if n = d then raise exception 'messagerie_v6 : ouvrir_conversation (mineurs) non modifiable'; end if;
  execute n;
end $f$;

-- ============================================================================================ 10c. Répertoire (vague 5, P43/P54) : pays, ville libre
-- « Kafountine » trouve les membres qui y habitent ou qui en sont (ville, village du père, village complémentaire) ;
-- filtre Pays : un pays, ou « hors_france ».
drop function if exists public.repertoire(text, text, text, integer, text, text, integer, integer);
create function public.repertoire(p_recherche text DEFAULT NULL::text, p_ville text DEFAULT NULL::text, p_departement text DEFAULT NULL::text, p_village_id integer DEFAULT NULL::integer, p_competence text DEFAULT NULL::text, p_langue text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0, p_pays text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, prenom text, nom text, ville text, departement text, village text, metier text, competences text[], langues text[], precisions text, cote_mere text, village2 text, telephone text, personne_id uuid, photo text, fromager boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare q text; qv text;
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Le répertoire est réservé aux porteurs de la carte.'; end if;
  q := '%' || replace(replace(replace(btrim(coalesce(p_recherche, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  qv := '%' || replace(replace(replace(btrim(coalesce(p_ville, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select p.id, p.prenom, p.nom, p.ville, p.departement,
           _village_visible(p.village_id, p.village, p.id), p.metier,
           p.competences_codes, _langues_visibles(p.langues_codes, p.id), p.competences,
           case when p.afficher_cote_mere then (select cote_mere(x.id) from personnes x where x.profil_id = p.id) end,
           _village_visible(p.village2_id, p.village2, p.id),
           case when p.telephone_visible then nullif(btrim(p.telephone), '') end,
           mp.id, mp.photo_path, (mp.id is not null and niveau_personne(mp.id) <> 'masque')
      from profils p
      left join lateral (select x.id, x.photo_path from personnes x where x.profil_id = p.id and not x.efface limit 1) mp on true
     where p.visible_annuaire
       and p.charte_signee_le is not null
       and p.date_naissance is not null
       and p.date_naissance <= current_date - interval '18 years'
       and p.foyer_parent_id is null
       and p.statut is distinct from 'suspendue'
       and p.id <> auth.uid()
       -- (messagerie_v6) la recherche libre porte aussi sur la ville et les villages montrés
       and (p_recherche is null or extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'') || ' ' || coalesce(p.metier,'')
              || ' ' || coalesce(p.ville,'') || ' ' || coalesce(_village_visible(p.village_id, p.village, p.id),'') || ' ' || coalesce(_village_visible(p.village2_id, p.village2, p.id),'')))
            like extensions.unaccent(lower(q)))
       and (p_ville is null or extensions.unaccent(lower(coalesce(p.ville, ''))) like extensions.unaccent(lower(qv)))
       and (p_departement is null or p.departement = p_departement)
       and (p_pays is null or (p_pays = 'hors_france' and coalesce(nullif(btrim(p.pays), ''), 'France') <> 'France')
            or extensions.unaccent(lower(coalesce(nullif(btrim(p.pays), ''), 'France'))) = extensions.unaccent(lower(p_pays)))
       and (p_village_id is null or (_village_filtrable(p_village_id) and (p.village_id = p_village_id or p.village2_id = p_village_id)))
       and (p_competence is null or p_competence = any(p.competences_codes))
       and (p_langue is null or exists (select 1 from unnest(_langues_visibles(p.langues_codes, p.id)) lx
                                          join ref_langues rl on rl.code = lx where p_langue in (rl.code, rl.parent)))
     order by p.nom, p.prenom
     limit least(greatest(coalesce(p_limite, 50), 1), 100) offset greatest(coalesce(p_decalage, 0), 0);
end $function$;
revoke all on function public.repertoire(text, text, text, integer, text, text, integer, integer, text) from public, anon;
grant execute on function public.repertoire(text, text, text, integer, text, text, integer, integer, text) to authenticated, service_role;

-- ============================================================================================ 11. Convocation à l'AG (G)
do $f$
declare d text := pg_get_functiondef('ecrire_aux_membres(text,text,text,text,text,boolean,text)'::regprocedure); n text;
begin
  n := replace(d, $a$perform notifier(dest, 'annonce',$a$,
                  $b$perform notifier(dest, case when p_modele = 'convocation' then 'ag.convocation' else 'annonce' end,$b$);
  if n = d then raise exception 'messagerie_v6 : ecrire_aux_membres non modifiable'; end if;
  execute n;
end $f$;

-- La convocation (statuts, art. 18) arrive toujours : téléphone et e-mail, même si « Annonces » est coupé ou au résumé ;
-- les heures calmes restent respectées (elle part le matin).
create or replace function public._notif_convocation() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare r reglages_notif; fin timestamptz;
begin
  if new.type <> 'ag.convocation' then return new; end if;
  if new.push_etat in ('coupee_reglage', 'au_resume', 'plafond') then new.push_le := null; new.push_etat := null; end if;
  new.email_permis := true;
  if new.push_le is null and new.envoi_prevu_le is null then
    select * into r from reglages_notif where profil_id = new.profil_id;
    if coalesce(r.heures_calmes, true) then
      fin := _fin_heures_calmes(coalesce(new.creee_le, now()), coalesce(r.calme_debut, 21)::smallint, coalesce(r.calme_fin, 8)::smallint, _fuseau_de(new.profil_id));
      if fin is not null then new.envoi_prevu_le := fin; end if;
    end if;
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists ac_notif_convocation on public.notifications;
create trigger ac_notif_convocation before insert on public.notifications for each row
  when (new.type = 'ag.convocation') execute function _notif_convocation();

-- ============================================================================================ 12. Droits
do $d$
declare f text;
begin
  foreach f in array array['groupe_creer(text,uuid[],text)', 'groupe_ajouter(uuid,uuid[])', 'groupe_retirer(uuid,uuid)',
    'groupe_responsable(uuid,uuid,boolean)', 'groupe_quitter(uuid)', 'groupe_modifier(uuid,text,text,text)', 'regler_sourdine(uuid,text)',
    'groupe_infos(uuid)', 'groupe_ma_famille()', 'reagir(uuid,text)', 'reactions_canal(uuid)', 'chercher_messages(text,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  foreach f in array array['_famille_directe(uuid,uuid)', '_canal_confidentiel(uuid)', '_groupe_puis_gerer(uuid)', '_canal_membres_garde()',
    '_messages_v6_garde()', '_notif_message_retire()', '_notif_convocation()', '_groupe_lib_refus(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $d$;
grant execute on function public._de(text) to authenticated, service_role;
grant execute on function public._msg_apercu(messages) to authenticated, service_role;

-- ============================================================================================ 13. Vérification du 30/12 (B1-B3, S1-S5, mineurs)
-- Groupe « confidentiel » = groupe (de famille ou de membres) non ouvert à tous. Le gouvernement n'y a AUCUN droit :
-- ni lire, ni voir ses membres ou leurs heures de lecture, ni s'y ajouter, ni y ajouter quelqu'un, ni changer son type.
create or replace function public._canal_prive(c uuid)
 returns boolean language sql stable security definer set search_path to 'public' as $function$
  -- (messagerie_v6) conversations à deux ET groupes (de famille ou de membres) non ouverts à tous : hors de portée du gouvernement
  select exists (select 1 from canaux where id = c and (type = 'prive' or de_membres or (type = 'groupe' and not coalesce(ouvert_a_tous, false))));
$function$;

alter policy r_canaux_gouv on public.canaux using ((( select est_gouvernement()) and (type <> 'prive'::type_canal)
  and not de_membres and not (type = 'groupe'::type_canal and not coalesce(ouvert_a_tous, false))));
alter policy i_canaux on public.canaux with check ((( select est_gouvernement()) and (type <> 'prive'::type_canal)
  and not de_membres and not (type = 'groupe'::type_canal and not coalesce(ouvert_a_tous, false))));
alter policy u_canaux on public.canaux using ((( select est_gouvernement()) and (type <> 'prive'::type_canal)
  and not de_membres and not (type = 'groupe'::type_canal and not coalesce(ouvert_a_tous, false))))
  with check ((( select est_gouvernement()) and (type <> 'prive'::type_canal)
  and not de_membres and not (type = 'groupe'::type_canal and not coalesce(ouvert_a_tous, false))));
alter policy d_canaux on public.canaux using ((( select est_gouvernement()) and (type <> 'prive'::type_canal)
  and not de_membres and not (type = 'groupe'::type_canal and not coalesce(ouvert_a_tous, false))));
drop trigger if exists journal_canaux_iu on public.canaux;
create trigger journal_canaux_iu after insert or update on public.canaux for each row
  when (new.type <> 'prive'::type_canal and not new.de_membres and not (new.type = 'groupe'::type_canal and not coalesce(new.ouvert_a_tous, false)))
  execute function journaliser();
drop trigger if exists journal_canaux_d on public.canaux;
create trigger journal_canaux_d after delete on public.canaux for each row
  when (old.type <> 'prive'::type_canal and not old.de_membres and not (old.type = 'groupe'::type_canal and not coalesce(old.ouvert_a_tous, false)))
  execute function journaliser();

-- B2 : le type d'un groupe confidentiel est figé, quel que soit le chemin (ni salon ouvert, ni annonces, ni pôle)
create or replace function public._canal_groupe_fige() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if old.type = 'groupe' and not coalesce(old.ouvert_a_tous, false)
     and (new.type, coalesce(new.ouvert_a_tous, false), new.pole_id, new.lecture_seule, new.de_membres)
         is distinct from (old.type, false, old.pole_id, old.lecture_seule, old.de_membres) then
    raise exception 'Un groupe reste un groupe : il ne devient ni un salon ouvert, ni des annonces, ni un pôle.';
  end if;
  return new;
end $$;
drop trigger if exists canaux_groupe_fige on public.canaux;
create trigger canaux_groupe_fige before update on public.canaux for each row execute function _canal_groupe_fige();

-- S1 : dans un groupe, chacun lit à partir de son arrivée (ajoute_le ; vide = membre d'avant, tout l'historique)
create or replace function public._msg_depuis(c uuid) returns timestamptz language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce((select m.ajoute_le from canal_membres m join canaux k on k.id = m.canal_id
                    where m.canal_id = c and m.profil_id = auth.uid() and k.type = 'groupe' and not coalesce(k.ouvert_a_tous, false)),
                  '-infinity'::timestamptz);
$$;
alter policy r_messages on public.messages using (peut_lire_canal(canal_id) and created_at >= _msg_depuis(canal_id));

-- Journal des entrées et sorties d'un groupe (sans contenu), lu par ses seuls membres, depuis leur arrivée ; montré dans le fil
create table if not exists public.groupe_journal (
  id bigint generated always as identity primary key,
  canal_id uuid not null,
  le timestamptz not null default now(),
  acteur uuid, acteur_nom text, cible uuid, cible_nom text,
  action text not null check (action in ('cree', 'ajout', 'retrait', 'depart', 'responsable', 'plus_responsable', 'renomme', 'ferme')),
  inconnu boolean not null default false);
create index if not exists groupe_journal_canal_idx on public.groupe_journal (canal_id, le);
create index if not exists groupe_journal_acteur_idx on public.groupe_journal (acteur, le) where inconnu;
alter table public.groupe_journal enable row level security;
revoke all on public.groupe_journal from anon, authenticated;
grant select on public.groupe_journal to authenticated;
drop policy if exists r_groupe_journal on public.groupe_journal;
create policy r_groupe_journal on public.groupe_journal for select to authenticated
  using (exists (select 1 from canal_membres m where m.canal_id = groupe_journal.canal_id and m.profil_id = ( select auth.uid())
                   and groupe_journal.le >= coalesce(m.ajoute_le, '-infinity'::timestamptz)));

-- La personne connaît-elle déjà l'autre ? (famille du fromager, conversation à deux où les deux ont écrit, groupe en commun)
create or replace function public._se_connaissent(a uuid, b uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select a is not null and b is not null and (
       _famille_directe(a, b)
    or coalesce(_parente_proche(_personne_de(a), _personne_de(b)), false)
    or exists (select 1 from canaux k join canal_membres x on x.canal_id = k.id and x.profil_id = a
                 join canal_membres y on y.canal_id = k.id and y.profil_id = b
                where k.type = 'prive' and exists (select 1 from messages m where m.canal_id = k.id and m.auteur_id = a)
                  and exists (select 1 from messages m where m.canal_id = k.id and m.auteur_id = b))
    or exists (select 1 from canal_membres x join canal_membres y on y.canal_id = x.canal_id and y.profil_id = b
                 join canaux k on k.id = x.canal_id
                where x.profil_id = a and k.type = 'groupe' and not coalesce(k.ouvert_a_tous, false)
                  and coalesce(x.ajoute_le, '-infinity') < now() - interval '1 day' and coalesce(y.ajoute_le, '-infinity') < now() - interval '1 day'));
$$;

-- B3 / S5 : règle des mineurs pour TOUTE entrée dans un groupe, quel que soit le chemin (fonctions, gouvernement, reprise)
create or replace function public._groupe_mineurs_refus(p_canal uuid, p_autre uuid) returns text language plpgsql volatile security definer
set search_path = public, pg_temp as $$
declare e uuid; min_p boolean := est_mineur(p_autre); ratt_p boolean;
begin
  ratt_p := exists (select 1 from profils where id = p_autre and foyer_parent_id is not null);
  for e in select profil_id from canal_membres where canal_id = p_canal and profil_id <> p_autre loop
    if _famille_directe(e, p_autre) then continue; end if;
    if min_p and not est_mineur(e) then return 'mineur'; end if;                      -- un mineur avec un adulte hors famille
    if not min_p and est_mineur(e) then return 'mineur'; end if;                      -- un adulte hors famille avec un mineur
    if min_p and est_mineur(e) and (not ratt_p or not exists (select 1 from profils where id = e and foyer_parent_id is not null)) then
      return 'mineur';                                                                 -- entre jeunes : comptes rattachés à un parent
    end if;
  end loop;
  return null;
end $$;

-- Échappatoire de reprise de données (dk.groupe_libre) : seulement connecté en postgres, comme dk.date_libre (section 15, F-2)
create or replace function public._groupe_libre() returns boolean language sql stable set search_path = public, pg_temp as $$
  select coalesce(current_setting('dk.groupe_libre', true), '') = '1' and session_user::text in ('postgres', 'supabase_admin');
$$;

create or replace function public._canal_membres_entree() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare k canaux; r text;
begin
  select * into k from canaux where id = new.canal_id;
  if k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return new; end if;
  if _groupe_libre() then return new; end if;   -- échappatoire : reprise de données (connecté en postgres seulement)
  if auth.uid() is not null and new.profil_id = auth.uid() and coalesce(current_setting('dk.groupe', true), '') <> '1' then
    raise exception 'On n’entre pas seul dans un groupe : un membre doit vous y inviter.';
  end if;
  r := _groupe_mineurs_refus(new.canal_id, new.profil_id);
  if r is not null then raise exception 'Pas possible : pour protéger les jeunes, un mineur n’est jamais dans un groupe avec un adulte hors de sa famille directe.'; end if;
  if est_mineur(new.profil_id) then new.admin := false; end if;                       -- un mineur n'est jamais responsable
  if new.ajoute_le is null then new.ajoute_le := now(); end if;
  return new;
end $$;
drop trigger if exists canal_membres_entree on public.canal_membres;
create trigger canal_membres_entree before insert on public.canal_membres for each row execute function _canal_membres_entree();

create or replace function public._canal_membres_journal() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare k canaux; moi uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    select * into k from canaux where id = new.canal_id;
    if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return null; end if;
    insert into groupe_journal (canal_id, le, acteur, acteur_nom, cible, cible_nom, action, inconnu)
    values (new.canal_id, coalesce(new.ajoute_le, now()), coalesce(moi, new.ajoute_par), nom_affiche(coalesce(moi, new.ajoute_par)),
            new.profil_id, nom_affiche(new.profil_id),
            case when new.profil_id = coalesce(moi, new.ajoute_par) then 'cree' else 'ajout' end,
            coalesce(current_setting('dk.inconnu', true), '') like '%' || new.profil_id::text || '%');
  elsif tg_op = 'UPDATE' then
    if old.admin is distinct from new.admin then
      select * into k from canaux where id = new.canal_id;
      if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return null; end if;
      insert into groupe_journal (canal_id, acteur, acteur_nom, cible, cible_nom, action)
      values (new.canal_id, moi, nom_affiche(moi), new.profil_id, nom_affiche(new.profil_id), case when new.admin then 'responsable' else 'plus_responsable' end);
    end if;
  else
    select * into k from canaux where id = old.canal_id;
    -- une personne qui n'est plus dans le fil ne garde rien de lui dans sa cloche (titre, texte du dernier message)
    delete from notifications where profil_id = old.profil_id and url = '/espace#messages/' || old.canal_id;
    delete from canal_lectures where canal_id = old.canal_id and profil_id = old.profil_id;
    if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return null; end if;
    insert into groupe_journal (canal_id, acteur, acteur_nom, cible, cible_nom, action)
    values (old.canal_id, moi, nom_affiche(moi), old.profil_id, nom_affiche(old.profil_id), case when old.profil_id = moi then 'depart' else 'retrait' end);
  end if;
  return null;
exception when others then raise log '_canal_membres_journal : %', sqlerrm; return null;
end $$;
drop trigger if exists canal_membres_journal on public.canal_membres;
create trigger canal_membres_journal after insert or delete or update of admin on public.canal_membres for each row execute function _canal_membres_journal();

-- Refus pour une personne à ajouter (fonctions groupe_*) : compte, blocages, déjà là, mineurs (même règle que le déclencheur)
create or replace function public._groupe_refus(p_canal uuid, p_autre uuid, p_avec uuid[] default '{}') returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); tous uuid[]; x uuid; min_p boolean; ratt_p boolean;
begin
  if p_autre is null or p_autre = moi then return 'personne'; end if;
  if not _profil_actif(p_autre) or not exists (select 1 from profils where id = p_autre and charte_signee_le is not null) then return 'compte'; end if;
  if exists (select 1 from blocages where (profil_id = moi and bloque_id = p_autre) or (profil_id = p_autre and bloque_id = moi)) then return 'blocage'; end if;
  if p_canal is not null and exists (select 1 from canal_membres where canal_id = p_canal and profil_id = p_autre) then return 'deja'; end if;
  tous := array(select distinct y from (select profil_id y from canal_membres where canal_id = p_canal
                                        union select unnest(p_avec) union select moi) z where y is not null and y <> p_autre);
  min_p := est_mineur(p_autre);
  ratt_p := exists (select 1 from profils where id = p_autre and foyer_parent_id is not null);
  foreach x in array tous loop
    if _famille_directe(x, p_autre) then continue; end if;
    if min_p <> est_mineur(x) then return 'mineur'; end if;
    if min_p and (not ratt_p or not exists (select 1 from profils where id = x and foyer_parent_id is not null)) then return 'mineur'; end if;
  end loop;
  return null;
end $$;

create or replace function public._groupe_lib_refus(p_raison text) returns text language sql immutable as $$
  select case p_raison when 'deja' then 'déjà dans le groupe' when 'mineur' then 'pas possible (protection des jeunes)'
                       when 'famille' then 'hors de votre famille : seul un responsable du groupe peut l’ajouter'
                       when 'inconnus' then 'trop de personnes que vous ne connaissez pas encore ajoutées aujourd’hui'
                       when 'plein' then 'le groupe est complet (256)'
                       else 'ne peut pas être ajouté' end;
$$;

-- S2 : peut-on inviter dans ce groupe ? Responsable : oui. Groupe de famille : tout membre, mais seulement sa famille.
create or replace function public._groupe_puis_gerer(p_canal uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from canaux k join canal_membres m on m.canal_id = k.id and m.profil_id = auth.uid()
                  where k.id = p_canal and k.type = 'groupe' and not coalesce(k.ouvert_a_tous, false)
                    and not est_mineur(auth.uid()) and (m.admin or not k.de_membres));
$$;

-- Ajouts communs à la création et à l'ajout : famille / responsable, inconnus (20 par 24 h), 256 au plus
create or replace function public._groupe_trier(p_canal uuid, p_membres uuid[], p_admin boolean, p_de_membres boolean)
returns table(ok uuid[], refus jsonb, inconnus uuid[]) language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); x uuid; r text; n int; deja_inc int;
begin
  ok := '{}'; refus := '[]'; inconnus := '{}';
  n := coalesce((select count(*) from canal_membres where canal_id = p_canal), 1);
  deja_inc := (select count(*) from groupe_journal where acteur = moi and inconnu and le > now() - interval '24 hours');
  foreach x in array coalesce((select array_agg(distinct y) from unnest(p_membres) y), '{}') loop
    r := _groupe_refus(p_canal, x, ok);
    if r is null and n + cardinality(ok) >= 256 then r := 'plein'; end if;
    if r is null and not p_admin and not _se_connaissent(moi, x) then r := 'famille'; end if;
    if r is null and not p_admin and not p_de_membres and not (_famille_directe(moi, x) or coalesce(_parente_proche(_personne_de(moi), _personne_de(x)), false)) then
      r := 'famille'; end if;
    if r is null and not _se_connaissent(moi, x) then
      if deja_inc + cardinality(inconnus) >= 20 then r := 'inconnus'; else inconnus := inconnus || x; end if;
    end if;
    if r is null then ok := ok || x;
    elsif r <> 'personne' then refus := refus || jsonb_build_object('nom', nom_affiche(x), 'raison', _groupe_lib_refus(r)); end if;
  end loop;
  return next;
end $$;

create or replace function public.groupe_creer(p_nom text, p_membres uuid[], p_description text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); c uuid; t record; v_nom text := left(btrim(coalesce(p_nom, '')), 60);
        v_desc text := nullif(left(btrim(coalesce(p_description, '')), 200), '');
begin
  if moi is null or not a_signe_charte() then raise exception 'Signez d’abord la charte de la maison.'; end if;
  if not porte_la_carte() then raise exception 'Créer un groupe est réservé aux porteurs de la carte.'; end if;
  if not _profil_actif(moi) then raise exception 'Votre compte ne permet plus d’écrire.'; end if;
  if est_mineur(moi) then raise exception 'Un groupe se crée par un adulte : demandez à vos parents de créer celui de la famille.'; end if;
  if char_length(v_nom) < 2 then raise exception 'Donnez un nom au groupe.'; end if;
  if _message_interdit(v_nom) or _texte_numero(v_nom) then raise exception 'Ce nom ne peut pas être utilisé.'; end if;
  if v_desc is not null and (_message_interdit(v_desc) or _texte_numero(v_desc)) then
    raise exception 'La description ne peut contenir ni numéro, ni coordonnées bancaires, ni mot de passe.'; end if;
  if coalesce(cardinality(p_membres), 0) = 0 then raise exception 'Choisissez au moins une personne.'; end if;
  if cardinality(p_membres) > 255 then raise exception 'Un groupe compte 256 personnes au plus.'; end if;
  -- S3 : les groupes créés comptent avec les conversations ouvertes (5 par 24 h glissantes)
  if (select count(*) from canaux where cree_par = moi and (de_membres or type = 'prive') and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Vous avez ouvert 5 nouvelles conversations ou groupes en 24 heures : réessayez plus tard.'; end if;
  select * into t from _groupe_trier(null, p_membres, true, true);
  if cardinality(t.ok) = 0 then raise exception 'Aucune des personnes choisies ne peut être ajoutée.'; end if;
  perform set_config('dk.groupe', '1', true);
  perform set_config('dk.inconnu', array_to_string(t.inconnus, ','), true);
  insert into canaux (nom, type, de_membres, cree_par, description) values (v_nom, 'groupe', true, moi, v_desc) returning id into c;
  insert into canal_membres (canal_id, profil_id, admin, ajoute_par, ajoute_le) values (c, moi, true, moi, now());
  insert into canal_membres (canal_id, profil_id, admin, ajoute_par, ajoute_le, lu_jusquau) select c, y, false, moi, now(), now() - interval '1 second' from unnest(t.ok) y;
  perform set_config('dk.groupe', '', true); perform set_config('dk.inconnu', '', true);
  perform notifier(t.ok, 'message.groupe', nom_affiche(moi) || ' vous a ajouté au groupe « ' || v_nom || ' »', 'Touchez pour ouvrir le groupe.',
                   '/espace#messages/' || c, 'groupe:' || c || ':ajout:' || moi, 1::smallint);   -- (S-B1) clé : qui a ajouté
  return jsonb_build_object('canal', c, 'ajoutes', cardinality(t.ok), 'refus', t.refus);
end $$;

create or replace function public.groupe_ajouter(p_canal uuid, p_membres uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); k canaux; t record; adm boolean;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or not _groupe_puis_gerer(p_canal) then raise exception 'Seul un responsable du groupe peut ajouter quelqu’un.'; end if;
  if not porte_la_carte() then raise exception 'Ajouter quelqu’un est réservé aux porteurs de la carte.'; end if;
  adm := coalesce((select admin from canal_membres where canal_id = p_canal and profil_id = moi), false);
  select * into t from _groupe_trier(p_canal, p_membres, adm, k.de_membres);
  if cardinality(t.ok) > 0 then
    perform set_config('dk.groupe', '1', true);
    perform set_config('dk.inconnu', array_to_string(t.inconnus, ','), true);
    insert into canal_membres (canal_id, profil_id, admin, ajoute_par, ajoute_le, lu_jusquau) select p_canal, y, false, moi, now(), now() - interval '1 second' from unnest(t.ok) y
    on conflict do nothing;
    perform set_config('dk.groupe', '', true); perform set_config('dk.inconnu', '', true);
    perform notifier(t.ok, 'message.groupe', nom_affiche(moi) || ' vous a ajouté au groupe « ' || k.nom || ' »', 'Touchez pour ouvrir le groupe.',
                     '/espace#messages/' || p_canal, 'groupe:' || p_canal || ':ajout:' || moi || ':' || extract(epoch from now())::bigint, 1::smallint);
  end if;
  return jsonb_build_object('ajoutes', cardinality(t.ok), 'refus', t.refus);
end $$;

create or replace function public.groupe_responsable(p_canal uuid, p_profil uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from canal_membres m join canaux k on k.id = m.canal_id
                  where m.canal_id = p_canal and m.profil_id = auth.uid() and m.admin and k.type = 'groupe') then
    raise exception 'Seul un responsable du groupe peut nommer un responsable.'; end if;
  if coalesce(p_oui, false) and est_mineur(p_profil) then raise exception 'Un mineur ne peut pas être responsable d’un groupe.'; end if;
  if not p_oui and p_profil = auth.uid() and (select count(*) from canal_membres where canal_id = p_canal and admin) <= 1 then
    raise exception 'Le groupe a besoin d’au moins un responsable : nommez-en un autre d’abord.'; end if;
  perform set_config('dk.groupe', '1', true);
  update canal_membres set admin = coalesce(p_oui, false) where canal_id = p_canal and profil_id = p_profil;
  perform set_config('dk.groupe', '', true);
end $$;

-- Un groupe qui a un signalement en attente n'est jamais effacé (S4) : il reste, sans membres, pour la modération
create or replace function public._groupe_signale(p_canal uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from signalements_contenus s join messages m on m.id = s.contenu_id
                  where s.type_contenu = 'message' and m.canal_id = p_canal and s.statut = 'nouveau');
$$;
-- … ni par cascade (filet de sécurité : toute suppression d'un fil avec un signalement en attente est refusée)
create or replace function public._canal_suppression_garde() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if _groupe_signale(old.id) then raise exception 'Un message de cette conversation est signalé : elle est gardée jusqu’à la décision du bureau.'; end if;
  return old;
end $$;
drop trigger if exists canaux_suppression_garde on public.canaux;
create trigger canaux_suppression_garde before delete on public.canaux for each row execute function _canal_suppression_garde();

create or replace function public.groupe_quitter(p_canal uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux; etait_admin boolean; suivant uuid;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then raise exception 'Ce n’est pas un groupe.'; end if;
  select admin into etait_admin from canal_membres where canal_id = p_canal and profil_id = auth.uid();
  if not found then return; end if;
  perform set_config('dk.groupe', '1', true);
  delete from canal_membres where canal_id = p_canal and profil_id = auth.uid();
  -- B3 : le dernier responsable part. Un ADULTE prend la suite (de la famille directe d'un mineur présent, sinon le plus ancien) ;
  -- s'il ne reste que des mineurs, le groupe se ferme proprement (ils en sortent).
  if etait_admin and not exists (select 1 from canal_membres where canal_id = p_canal and admin) then
    select m.profil_id into suivant from canal_membres m
     where m.canal_id = p_canal and not est_mineur(m.profil_id)
     order by exists (select 1 from canal_membres j where j.canal_id = p_canal and est_mineur(j.profil_id) and _famille_directe(j.profil_id, m.profil_id)) desc,
              m.ajoute_le nulls first limit 1;
    if suivant is not null and k.de_membres then
      update canal_membres set admin = true where canal_id = p_canal and profil_id = suivant;
    elsif suivant is null and exists (select 1 from canal_membres where canal_id = p_canal) then
      insert into groupe_journal (canal_id, acteur, acteur_nom, action) values (p_canal, auth.uid(), nom_affiche(auth.uid()), 'ferme');
      delete from canal_membres where canal_id = p_canal;
    end if;
  end if;
  perform set_config('dk.groupe', '', true);
  -- groupe de membres vide : il disparaît, sauf s'il porte un signalement en attente (gardé pour la modération)
  if k.de_membres and not exists (select 1 from canal_membres where canal_id = p_canal) and not _groupe_signale(p_canal) then
    delete from canaux where id = p_canal;
  end if;
end $$;

create or replace function public._texte_numero(t text) returns boolean language sql immutable set search_path = public, pg_temp as $$
  select coalesce(t, '') ~ '(\+|00)?[0-9][0-9 .\-]{7,}[0-9]' or coalesce(t, '') ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}';
$$;

create or replace function public.groupe_modifier(p_canal uuid, p_nom text default null, p_description text default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux; v_nom text := nullif(left(btrim(coalesce(p_nom, '')), 60), ''); v_desc text := nullif(left(btrim(coalesce(p_description, '')), 200), '');
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or not k.de_membres or not exists (select 1 from canal_membres where canal_id = p_canal and profil_id = auth.uid() and admin) then
    raise exception 'Seul un responsable du groupe peut changer son nom ou sa photo.'; end if;
  if v_nom is not null and (char_length(v_nom) < 2 or _message_interdit(v_nom) or _texte_numero(v_nom)) then raise exception 'Ce nom ne peut pas être utilisé.'; end if;
  if v_desc is not null and (_message_interdit(v_desc) or _texte_numero(v_desc)) then
    raise exception 'La description ne peut contenir ni numéro, ni adresse e-mail, ni coordonnées bancaires.'; end if;
  if p_photo is not null and p_photo <> '' and (split_part(p_photo, '/', 1) <> p_canal::text or split_part(p_photo, '/', 2) <> auth.uid()::text
       or p_photo !~ '\.(jpg|jpeg|png|webp)$' or not exists (select 1 from storage.objects o where o.bucket_id = 'pieces_messages' and o.name = p_photo)) then
    raise exception 'La photo n’est pas arrivée : réessayez.'; end if;
  update canaux set nom = coalesce(v_nom, nom),
         description = case when p_description is null then description else v_desc end,
         photo_chemin = case when p_photo is null then photo_chemin when p_photo = '' then null else p_photo end
   where id = p_canal;
  if v_nom is not null and v_nom is distinct from k.nom then
    insert into groupe_journal (canal_id, acteur, acteur_nom, cible_nom, action) values (p_canal, auth.uid(), nom_affiche(auth.uid()), v_nom, 'renomme');
  end if;
end $$;

-- S3 : groupe de membres « à deux », ou où personne d'autre n'a jamais écrit : 5 messages d'affilée sans réponse au plus
do $f$
declare d text := pg_get_functiondef('_messages_garde()'::regprocedure); n text;
begin
  n := replace(d, $a$      raise exception 'Attendez sa réponse avant d’écrire encore : 5 messages sont restés sans réponse.';
    end if;
  end if;$a$, $b$      raise exception 'Attendez sa réponse avant d’écrire encore : 5 messages sont restés sans réponse.';
    end if;
  elsif k.type = 'groupe' and k.de_membres then
    -- (messagerie_v6) un groupe créé par un membre ne contourne pas la règle de la conversation à deux
    if ((select count(*) from canal_membres where canal_id = k.id) <= 2
        or not exists (select 1 from messages where canal_id = k.id and auteur_id is distinct from auth.uid()))
       and (select count(*) from messages
             where canal_id = k.id and auteur_id = auth.uid()
               and created_at > coalesce((select max(created_at) from messages where canal_id = k.id and auteur_id is distinct from auth.uid()), '-infinity'::timestamptz)) >= 5 then
      raise exception 'Attendez une réponse avant d’écrire encore : 5 messages sont restés sans réponse dans ce groupe.';
    end if;
  end if;$b$);
  if n = d then raise exception 'messagerie_v6 : _messages_garde (groupes) non modifiable'; end if;
  execute n;
end $f$;

-- S1 : partout où le contenu d'un groupe est lu par une fonction (dernier message, recherche, réactions, pièces, transfert)
create or replace function public._l14_piece_lisible(p_bucket text, p_nom text)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  -- (messagerie_v6) pièce d'un message retiré : plus personne ; le cercle de modération seul, si le message est signalé (30 jours,
  -- ou tant que le signalement attend). Photo d'un groupe : ses membres. Un membre ne voit que ce qui a été posté depuis son arrivée.
  select auth.uid() is not null and (
    exists (select 1 from messages m
             where (m.piece_chemin = p_nom or m.piece_mini = p_nom)
               and (case when m.piece_genre = 'vocal' then 'vocaux' else 'pieces_messages' end) = p_bucket
               and m.piece_retire_le is null and m.piece_efface_le is null
               and not exists (select 1 from profils pr where pr.id = m.auteur_id and pr.efface_le is not null)
               and peut_lire_canal(m.canal_id) and m.created_at >= _msg_depuis(m.canal_id))
    or (split_part(p_nom, '/', 2) = auth.uid()::text
        and not exists (select 1 from messages m where m.piece_chemin = p_nom or m.piece_mini = p_nom)
        and not exists (select 1 from canaux k where k.photo_chemin = p_nom))
    or (p_bucket = 'pieces_messages' and exists (select 1 from canaux k where k.photo_chemin = p_nom and peut_lire_canal(k.id)))
    or (_moderateur_messages() and exists (
          select 1 from messages m
           where (m.piece_chemin = p_nom or m.piece_mini = p_nom)
             and (case when m.piece_genre = 'vocal' then 'vocaux' else 'pieces_messages' end) = p_bucket
             and m.piece_efface_le is null
             and exists (select 1 from signalements_contenus s where s.type_contenu = 'message' and s.contenu_id = m.id
                           and (s.statut = 'nouveau' or coalesce(m.piece_retire_le, now()) > now() - interval '30 days')))));
$function$;

create or replace function public.moderation_piece(p_message uuid) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when not _moderateur_messages() then null else (
    select jsonb_build_object('bucket', case when m.piece_genre = 'vocal' then 'vocaux' else 'pieces_messages' end,
                              'chemin', m.piece_chemin, 'genre', m.piece_genre, 'retire', m.piece_retire_le is not null)
      from messages m
     where m.id = p_message and m.piece_chemin is not null and m.piece_efface_le is null
       and exists (select 1 from signalements_contenus s where s.type_contenu = 'message' and s.contenu_id = m.id
                     and (s.statut = 'nouveau' or coalesce(m.piece_retire_le, now()) > now() - interval '30 days'))) end;
$$;

do $f$
declare d text := pg_get_functiondef('fichiers_a_effacer()'::regprocedure); n text;
begin
  n := replace(d, $a$                   and ((m.piece_retire_le is not null and m.piece_retire_le < now() - interval '30 days')   -- (messagerie_v6) gardée 30 jours$a$,
    $b$                   and ((m.piece_retire_le is not null and m.piece_retire_le < now() - interval '30 days'   -- (messagerie_v6) gardée 30 jours,
                         and not exists (select 1 from signalements_contenus s where s.type_contenu = 'message' and s.contenu_id = m.id and s.statut = 'nouveau'))   -- et tant qu'un signalement attend$b$);
  if n = d then raise exception 'messagerie_v6 : fichiers_a_effacer (signalements) non modifiable'; end if;
  execute n;
end $f$;

create or replace function public.reactions_canal(p_canal uuid) returns table(message_id uuid, emoji text, nombre int, moi boolean, noms text)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.message_id, r.emoji, count(*)::int, bool_or(r.profil_id = auth.uid()),
         string_agg(case when r.profil_id = auth.uid() then 'Vous' else split_part(coalesce(nom_affiche(r.profil_id), ''), ' ', 1) end, ', ' order by r.le)
    from message_reactions r join messages m on m.id = r.message_id
   where peut_lire_canal(p_canal) and m.canal_id = p_canal and m.retire_le is null
     and m.created_at > now() - interval '120 days' and m.created_at >= _msg_depuis(p_canal)
   group by r.message_id, r.emoji;
$$;
drop policy if exists r_message_reactions on public.message_reactions;
create policy r_message_reactions on public.message_reactions for select to authenticated
  using (exists (select 1 from messages m where m.id = message_id and peut_lire_canal(m.canal_id) and m.created_at >= _msg_depuis(m.canal_id)));

create or replace function public.reagir(p_message uuid, p_emoji text) returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare m messages; k canaux; autre uuid;
begin
  select * into m from messages where id = p_message;
  if m.id is null or auth.uid() is null or not peut_lire_canal(m.canal_id) or m.retire_le is not null or m.created_at < _msg_depuis(m.canal_id) then
    raise exception 'Message introuvable.'; end if;
  select * into k from canaux where id = m.canal_id;
  if k.lecture_seule and not est_gouvernement() then raise exception 'On ne réagit pas aux annonces.'; end if;
  if k.type = 'prive' then
    select profil_id into autre from canal_membres where canal_id = k.id and profil_id <> auth.uid() limit 1;
    if exists (select 1 from blocages where (profil_id = auth.uid() and bloque_id = autre) or (profil_id = autre and bloque_id = auth.uid())) then
      raise exception 'Ce membre ne reçoit plus vos messages.'; end if;
  end if;
  if p_emoji is null or p_emoji = '' then delete from message_reactions where message_id = p_message and profil_id = auth.uid(); return; end if;
  insert into message_reactions (message_id, profil_id, emoji) values (p_message, auth.uid(), p_emoji)
  on conflict (message_id, profil_id) do update set emoji = excluded.emoji, le = now();
end $$;

create or replace function public.chercher_messages(p_q text, p_canal uuid default null)
returns table(id uuid, canal_id uuid, extrait text, auteur text, le timestamptz) language sql stable security definer
set search_path = public, pg_temp as $$
  with q as (select '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as motif)
  select m.id, m.canal_id, left(m.contenu, 200), case when m.auteur_id = auth.uid() then 'Vous' else m.auteur_nom end, m.created_at
    from messages m, q
   where auth.uid() is not null and char_length(btrim(coalesce(p_q, ''))) >= 2 and m.retire_le is null
     and (p_canal is null or m.canal_id = p_canal)
     and m.canal_id in (select x.id from mes_conversations() x where not x.bloque)
     and m.created_at >= _msg_depuis(m.canal_id)
     and extensions.unaccent(lower(m.contenu)) like extensions.unaccent(lower(q.motif))
   order by m.created_at desc limit 40;
$$;

create or replace function public._messages_v6_garde() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare s messages; k canaux;
begin
  if new.reponse_a is not null and not exists (select 1 from messages m where m.id = new.reponse_a and m.canal_id = new.canal_id
                                                and m.created_at >= _msg_depuis(new.canal_id)) then
    new.reponse_a := null;
  end if;
  if new.transfere_de is not null then
    select * into s from messages where id = new.transfere_de;
    if s.id is null or not peut_lire_canal(s.canal_id) or s.created_at < _msg_depuis(s.canal_id) then raise exception 'Message introuvable : il ne peut pas être transféré.'; end if;
    if s.retire_le is not null or exists (select 1 from moderation_originaux o where o.type_contenu = 'message' and o.contenu_id = s.id) then
      raise exception 'Ce message a été retiré : il ne peut pas être transféré.'; end if;
    if exists (select 1 from signalements_contenus x where x.type_contenu = 'message' and x.contenu_id = s.id) then
      raise exception 'Ce message a été signalé au bureau : il ne peut pas être transféré.'; end if;
    if s.canal_id = new.canal_id then raise exception 'Choisissez une autre conversation.'; end if;
  end if;
  if new.mentions is not null then
    select * into k from canaux where id = new.canal_id;
    new.mentions := case when k.type = 'groupe' then
      (select array_agg(distinct x) from (select x from unnest(new.mentions) x
         where exists (select 1 from canal_membres m where m.canal_id = new.canal_id and m.profil_id = x) limit 20) z) end;
  end if;
  return new;
end $$;

-- Liste des conversations : le dernier message d'un groupe est le dernier posté depuis mon arrivée
do $f$
declare d text := pg_get_functiondef('mes_conversations()'::regprocedure); n text;
begin
  n := replace(d, $a$                         from messages x where x.canal_id = k.id order by x.created_at desc limit 1) d on true$a$,
                  $b$                         from messages x where x.canal_id = k.id and x.created_at >= coalesce(case when k.type = 'groupe' then cm.ajoute_le end, '-infinity')
                        order by x.created_at desc limit 1) d on true$b$);
  if n = d then raise exception 'messagerie_v6 : mes_conversations (arrivée) non modifiable'; end if;
  execute n;
end $f$;

-- Signaler : seulement un message que l'on peut lire, donc posté depuis son arrivée dans le groupe
do $f$
declare d text := pg_get_functiondef('signaler_contenu(text,uuid,text,text)'::regprocedure); n text;
begin
  n := replace(d, $a$if m.id is null or not peut_lire_canal(m.canal_id) then raise exception 'Message introuvable.'; end if;$a$,
                  $b$if m.id is null or not peut_lire_canal(m.canal_id) or m.created_at < _msg_depuis(m.canal_id) then raise exception 'Message introuvable.'; end if;$b$);
  if n = d then raise exception 'messagerie_v6 : signaler_contenu (arrivée) non modifiable'; end if;
  execute n;
end $f$;

-- Infos du groupe : en plus, « ce qui s'est passé » (entrées, sorties, responsables, nom), depuis mon arrivée, et la date de mon arrivée
create or replace function public.groupe_infos(p_canal uuid) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when not exists (select 1 from canal_membres where canal_id = p_canal and profil_id = auth.uid()) then null else (
    select jsonb_build_object(
      'id', k.id, 'nom', k.nom, 'description', k.description, 'photo', k.photo_chemin, 'de_membres', k.de_membres,
      'cree_le', k.created_at, 'cree_par', case when k.de_membres then nom_affiche(k.cree_par) end,
      'moi_admin', coalesce((select admin from canal_membres where canal_id = k.id and profil_id = auth.uid()), false),
      'peut_ajouter', _groupe_puis_gerer(k.id),
      'sourdine_jusquau', (select sourdine_jusquau from canal_membres where canal_id = k.id and profil_id = auth.uid()),
      'arrive_le', (select ajoute_le from canal_membres where canal_id = k.id and profil_id = auth.uid()),
      'membres', coalesce((select jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', coalesce(nom_affiche(m.profil_id), 'Ancien membre'),
                                   'admin', m.admin, 'moi', m.profil_id = auth.uid()) order by m.admin desc, nom_affiche(m.profil_id))
                            from canal_membres m join profils p on p.id = m.profil_id and p.efface_le is null where m.canal_id = k.id), '[]'),
      'journal', coalesce((select jsonb_agg(jsonb_build_object('le', j.le, 'action', j.action, 'acteur', j.acteur, 'acteur_nom', j.acteur_nom,
                                   'cible', j.cible, 'cible_nom', j.cible_nom) order by j.le desc)
                            from (select * from groupe_journal j where j.canal_id = k.id
                                     and j.le >= coalesce((select ajoute_le from canal_membres where canal_id = k.id and profil_id = auth.uid()), '-infinity')
                                   order by j.le desc limit 60) j), '[]'))
      from canaux k where k.id = p_canal and k.type = 'groupe') end;
$$;

do $d$
declare f text;
begin
  foreach f in array array['_groupe_libre()', '_canal_groupe_fige()', '_groupe_mineurs_refus(uuid,uuid)', '_canal_membres_entree()', '_canal_membres_journal()',
    '_se_connaissent(uuid,uuid)', '_groupe_trier(uuid,uuid[],boolean,boolean)', '_groupe_signale(uuid)', '_canal_suppression_garde()', '_groupe_refus(uuid,uuid,uuid[])'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- _msg_depuis sert dans les règles RLS : exécutable par les membres connectés
  revoke all on function public._msg_depuis(uuid) from public, anon;
  grant execute on function public._msg_depuis(uuid) to authenticated, service_role;
  grant execute on function public._texte_numero(text) to authenticated, service_role;
end $d$;

-- ============================================================================================ 14. Re-vérification du 30/12 (S-A, S-B, S-C, mineurs)
-- REVERIF-MESSAGERIE-VOCAUX.md. S-A : la date d'un message (et de toute ligne dont la date sert aux règles) est celle du serveur.
-- S-B : le journal d'un groupe ne garde plus aucun nom (identifiants seulement, noms construits à l'affichage : « Ancien membre »
-- après un effacement) ; une sortie qui ne vient pas d'un membre du groupe s'écrit sans acteur. S-C : règle de retrait des
-- groupes de famille (décision du président). Mineurs : salon ouvert avec un mineur jamais refermé, groupe vide supprimé après
-- le traitement de son signalement.

-- 14.1 S-A. Dates fixées par le serveur. Seule échappatoire : reprise de données ou essais, connecté en postgres, drapeau posé.
create or replace function public._date_libre() returns boolean language sql stable set search_path = public, pg_temp as $$
  select coalesce(current_setting('dk.date_libre', true), '') = '1' and session_user::text in ('postgres', 'supabase_admin');
$$;

-- Message : created_at = now() à l'insertion, jamais changé ensuite ; un message n'arrive jamais déjà retiré.
create or replace function public._messages_date() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if _date_libre() then return new; end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.retire_le := null; new.retire_par := null; new.retire_motif := null;
    new.piece_retire_le := null; new.piece_efface_le := null;
  else
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists messages_a_date on public.messages;
create trigger messages_a_date before insert or update of created_at on public.messages for each row execute function _messages_date();

-- Fil : created_at = now() (règle des 5 ouvertures par 24 h, ordre de la liste)
create or replace function public._canaux_date() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if _date_libre() then return new; end if;
  if tg_op = 'INSERT' then new.created_at := now(); else new.created_at := old.created_at; end if;
  return new;
end $$;
drop trigger if exists canaux_a_date on public.canaux;
create trigger canaux_a_date before insert or update of created_at on public.canaux for each row execute function _canaux_date();

-- Membre d'un fil : arrivée = now() (lecture depuis l'arrivée), jamais changée ensuite ; heure de lecture jamais dans le futur
create or replace function public._canal_membres_dates() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if _date_libre() or _groupe_libre() then return new; end if;
  if tg_op = 'INSERT' then new.ajoute_le := now(); else new.ajoute_le := old.ajoute_le; end if;
  if new.lu_jusquau > now() then new.lu_jusquau := now(); end if;
  return new;
end $$;
drop trigger if exists canal_membres_a_date on public.canal_membres;
create trigger canal_membres_a_date before insert or update on public.canal_membres for each row execute function _canal_membres_dates();

-- 14.2 S-B. Journal sans noms : seulement des identifiants (le nom du groupe pour « renommé »).
alter table public.groupe_journal drop constraint if exists groupe_journal_action_check;
alter table public.groupe_journal add constraint groupe_journal_action_check
  check (action in ('cree', 'ajout', 'retrait', 'depart', 'sortie', 'responsable', 'plus_responsable', 'renomme', 'ferme'));
comment on column public.groupe_journal.acteur_nom is 'messagerie_v6 : plus utilisé (les noms sont construits à l''affichage : groupe_journal_lignes)';
comment on column public.groupe_journal.cible_nom is 'messagerie_v6 : seulement le nouveau nom du groupe (action renomme) ; jamais un nom de personne';
-- Migration : les journaux existants sont anonymisés (aucun nom de personne gardé) ; ceux d'un groupe supprimé disparaissent.
-- Rejouable (renvoie le nombre de lignes changées ou supprimées).
create or replace function public._groupe_journal_anonymiser() returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare n int; m int;
begin
  update groupe_journal set acteur_nom = null, cible_nom = case when action = 'renomme' then cible_nom end
   where acteur_nom is not null or (cible_nom is not null and action <> 'renomme');
  get diagnostics n = row_count;
  delete from groupe_journal j where not exists (select 1 from canaux k where k.id = j.canal_id);
  get diagnostics m = row_count;
  return n + m;
end $$;
select public._groupe_journal_anonymiser();
alter table public.groupe_journal drop constraint if exists groupe_journal_canal_fk;
alter table public.groupe_journal add constraint groupe_journal_canal_fk foreign key (canal_id) references public.canaux(id) on delete cascade;

create or replace function public._canal_membres_journal() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare k canaux; moi uuid := auth.uid(); v_membre boolean;
begin
  if tg_op = 'INSERT' then
    select * into k from canaux where id = new.canal_id;
    if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return null; end if;
    insert into groupe_journal (canal_id, le, acteur, cible, action, inconnu)
    values (new.canal_id, coalesce(new.ajoute_le, now()), coalesce(moi, new.ajoute_par), new.profil_id,
            case when new.profil_id = coalesce(moi, new.ajoute_par) then 'cree' else 'ajout' end,
            coalesce(current_setting('dk.inconnu', true), '') like '%' || new.profil_id::text || '%');
  elsif tg_op = 'UPDATE' then
    if old.admin is distinct from new.admin then
      select * into k from canaux where id = new.canal_id;
      if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return null; end if;
      -- nommé par un membre du groupe : il est l'acteur ; sinon (relève automatique) la ligne est sans acteur
      v_membre := moi is not null and exists (select 1 from canal_membres where canal_id = new.canal_id and profil_id = moi);
      insert into groupe_journal (canal_id, acteur, cible, action)
      values (new.canal_id, case when v_membre then moi end, new.profil_id, case when new.admin then 'responsable' else 'plus_responsable' end);
    end if;
  else
    select * into k from canaux where id = old.canal_id;
    -- une personne qui n'est plus dans le fil ne garde rien de lui dans sa cloche (titre, texte du dernier message)
    delete from notifications where profil_id = old.profil_id and url = '/espace#messages/' || old.canal_id;
    delete from canal_lectures where canal_id = old.canal_id and profil_id = old.profil_id;
    if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then return null; end if;
    -- S-B : départ de la personne elle-même, ou retrait par un membre du groupe. Toute autre sortie (effacement du compte par le
    -- gouvernement, tâche du serveur, fermeture) s'écrit sans acteur ni nom : « Un membre a quitté le groupe ».
    v_membre := moi is not null and coalesce(current_setting('dk.systeme', true), '') <> '1'
                and (old.profil_id = moi or exists (select 1 from canal_membres where canal_id = old.canal_id and profil_id = moi));
    if v_membre then
      insert into groupe_journal (canal_id, acteur, cible, action)
      values (old.canal_id, moi, old.profil_id, case when old.profil_id = moi then 'depart' else 'retrait' end);
    else
      insert into groupe_journal (canal_id, action) values (old.canal_id, 'sortie');
    end if;
  end if;
  return null;
exception when others then raise log '_canal_membres_journal : %', sqlerrm; return null;
end $$;

-- Les lignes du journal pour un membre (depuis son arrivée), noms construits maintenant : « Ancien membre » après un effacement.
-- cible_feminin : seulement quand la ligne parle de moi (« X vous a ajoutée »).
create or replace function public.groupe_journal_lignes(p_canal uuid, p_limite integer default 100)
returns table(id bigint, le timestamptz, action text, acteur uuid, acteur_nom text, cible uuid, cible_nom text, cible_feminin boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select j.id, j.le, j.action,
         j.acteur, case when j.acteur is not null then coalesce(nom_affiche(j.acteur), 'Ancien membre') end,
         j.cible, case when j.action = 'renomme' then j.cible_nom when j.cible is not null then coalesce(nom_affiche(j.cible), 'Ancien membre') end,
         case when j.cible = auth.uid() then (select pe.sexe = 'F' from personnes pe where pe.profil_id = auth.uid() order by pe.created_at limit 1) end
    from groupe_journal j
    join canal_membres m on m.canal_id = j.canal_id and m.profil_id = auth.uid()
   where auth.uid() is not null and j.canal_id = p_canal and j.le >= coalesce(m.ajoute_le, '-infinity'::timestamptz)
   -- même heure : « a créé le groupe » avant les ajouts
   order by j.le desc, (j.action = 'cree'), j.id desc
   limit least(greatest(coalesce(p_limite, 100), 1), 200);
$$;

-- 14.3 S-C. RÈGLE DE RETRAIT (décision du président, 30/12/2026). Toute la règle est ici : pour la changer, changer cette seule
-- fonction (l'écran suit : groupe_infos donne « retirable » pour chaque membre).
--  - Groupe de famille : la personne qui a créé le groupe retire n'importe quel membre ; la personne qui a ajouté un membre
--    retire les personnes qu'elle a ajoutées (et elles seules).
--  - Groupe créé par des membres : ses responsables (inchangé).
--  - Il faut être membre du groupe : le gouvernement, en tant que tel, n'a jamais ce droit (il n'a aucun accès aux groupes).
--    Un membre du gouvernement qui est aussi membre du groupe suit la règle de tout membre.
--  - Un mineur ne retire personne. Chacun peut quitter le groupe (groupe_quitter). Chaque retrait est annoncé dans le groupe
--    (journal : « X a retiré Y », ligne grise du fil).
create or replace function public._groupe_peut_retirer(p_canal uuid, p_cible uuid, p_qui uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_qui is not null and p_cible is not null and p_qui <> p_cible and not est_mineur(p_qui)
     and exists (select 1 from canaux k
                   join canal_membres q on q.canal_id = k.id and q.profil_id = p_qui
                   join canal_membres c on c.canal_id = k.id and c.profil_id = p_cible
                  where k.id = p_canal and k.type = 'groupe' and not coalesce(k.ouvert_a_tous, false)
                    and case when k.de_membres then q.admin
                             else k.cree_par = p_qui or c.ajoute_par = p_qui end), false);
$$;

create or replace function public.groupe_retirer(p_canal uuid, p_profil uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then raise exception 'Ce n’est pas un groupe.'; end if;
  if p_profil = auth.uid() then raise exception 'Pour partir, touchez « Quitter le groupe ».'; end if;
  if not _groupe_peut_retirer(p_canal, p_profil) then
    if k.de_membres then raise exception 'Seul un responsable du groupe peut retirer quelqu’un.'; end if;
    raise exception 'Dans un groupe de famille, seules la personne qui a créé le groupe et celle qui a ajouté ce membre peuvent le retirer.';
  end if;
  perform set_config('dk.groupe', '1', true);
  delete from canal_membres where canal_id = p_canal and profil_id = p_profil;   -- annoncé dans le groupe (journal « retrait »)
  perform set_config('dk.groupe', '', true);
end $$;

-- groupe_quitter : sans nom dans le journal (fermeture)
create or replace function public.groupe_quitter(p_canal uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k canaux; etait_admin boolean; suivant uuid;
begin
  select * into k from canaux where id = p_canal;
  if k.id is null or k.type <> 'groupe' or coalesce(k.ouvert_a_tous, false) then raise exception 'Ce n’est pas un groupe.'; end if;
  select admin into etait_admin from canal_membres where canal_id = p_canal and profil_id = auth.uid();
  if not found then return; end if;
  perform set_config('dk.groupe', '1', true);
  delete from canal_membres where canal_id = p_canal and profil_id = auth.uid();
  -- B3 : le dernier responsable part. Un ADULTE prend la suite (de la famille directe d'un mineur présent, sinon le plus ancien) ;
  -- s'il ne reste que des mineurs, le groupe se ferme proprement (ils en sortent).
  if etait_admin and not exists (select 1 from canal_membres where canal_id = p_canal and admin) then
    select m.profil_id into suivant from canal_membres m
     where m.canal_id = p_canal and not est_mineur(m.profil_id)
     order by exists (select 1 from canal_membres j where j.canal_id = p_canal and est_mineur(j.profil_id) and _famille_directe(j.profil_id, m.profil_id)) desc,
              m.ajoute_le nulls first limit 1;
    if suivant is not null and k.de_membres then
      update canal_membres set admin = true where canal_id = p_canal and profil_id = suivant;
    elsif suivant is null and exists (select 1 from canal_membres where canal_id = p_canal) then
      insert into groupe_journal (canal_id, action) values (p_canal, 'ferme');
      delete from canal_membres where canal_id = p_canal;
    end if;
  end if;
  perform set_config('dk.groupe', '', true);
  -- groupe de membres vide : il disparaît, sauf s'il porte un signalement en attente (gardé pour la modération)
  if k.de_membres and not exists (select 1 from canal_membres where canal_id = p_canal) and not _groupe_signale(p_canal) then
    delete from canaux where id = p_canal;
  end if;
end $$;

-- groupe_modifier : « renommé » sans le nom de la personne (seulement le nouveau nom du groupe)
do $f$
declare d text := pg_get_functiondef('groupe_modifier(uuid,text,text,text)'::regprocedure); n text;
begin
  n := replace(d, $a$insert into groupe_journal (canal_id, acteur, acteur_nom, cible_nom, action) values (p_canal, auth.uid(), nom_affiche(auth.uid()), v_nom, 'renomme');$a$,
                  $b$insert into groupe_journal (canal_id, acteur, cible_nom, action) values (p_canal, auth.uid(), v_nom, 'renomme');$b$);
  if n = d then raise exception 'messagerie_v6 : groupe_modifier (journal) non modifiable'; end if;
  execute n;
end $f$;

-- Infos du groupe : journal aux noms construits à l'affichage ; « retirable » pour chaque membre (règle S-C) ; mon accord
create or replace function public.groupe_infos(p_canal uuid) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when not exists (select 1 from canal_membres where canal_id = p_canal and profil_id = auth.uid()) then null else (
    select jsonb_build_object(
      'id', k.id, 'nom', k.nom, 'description', k.description, 'photo', k.photo_chemin, 'de_membres', k.de_membres,
      'cree_le', k.created_at, 'cree_par', case when k.de_membres then nom_affiche(k.cree_par) end,
      'moi_createur', k.cree_par = auth.uid(),
      'moi_admin', coalesce((select admin from canal_membres where canal_id = k.id and profil_id = auth.uid()), false),
      'peut_ajouter', _groupe_puis_gerer(k.id),
      'sourdine_jusquau', (select sourdine_jusquau from canal_membres where canal_id = k.id and profil_id = auth.uid()),
      'arrive_le', (select ajoute_le from canal_membres where canal_id = k.id and profil_id = auth.uid()),
      'moi_feminin', (select pe.sexe = 'F' from personnes pe where pe.profil_id = auth.uid() order by pe.created_at limit 1),
      'membres', coalesce((select jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', coalesce(nom_affiche(m.profil_id), 'Ancien membre'),
                                   'admin', m.admin, 'moi', m.profil_id = auth.uid(),
                                   'retirable', _groupe_peut_retirer(k.id, m.profil_id)) order by m.admin desc, nom_affiche(m.profil_id))
                            from canal_membres m join profils p on p.id = m.profil_id and p.efface_le is null where m.canal_id = k.id), '[]'),
      'journal', coalesce((select jsonb_agg(jsonb_build_object('le', j.le, 'action', j.action, 'acteur', j.acteur, 'acteur_nom', j.acteur_nom,
                                   'cible', j.cible, 'cible_nom', j.cible_nom, 'cible_feminin', j.cible_feminin) order by j.le desc, (j.action = 'cree'), j.id desc)
                            from groupe_journal_lignes(k.id, 60) j), '[]'))
      from canaux k where k.id = p_canal and k.type = 'groupe') end;
$$;

-- 14.4 m-e. Un fil qui compte un mineur ne devient jamais un groupe fermé (salon ouvert refermé, pôle changé en groupe…)
create or replace function public._canal_groupe_fige() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if old.type = 'groupe' and not coalesce(old.ouvert_a_tous, false)
     and (new.type, coalesce(new.ouvert_a_tous, false), new.pole_id, new.lecture_seule, new.de_membres)
         is distinct from (old.type, false, old.pole_id, old.lecture_seule, old.de_membres) then
    raise exception 'Un groupe reste un groupe : il ne devient ni un salon ouvert, ni des annonces, ni un pôle.';
  end if;
  if not (old.type = 'groupe' and not coalesce(old.ouvert_a_tous, false))
     and new.type = 'groupe' and not coalesce(new.ouvert_a_tous, false)
     and exists (select 1 from canal_membres m where m.canal_id = old.id and est_mineur(m.profil_id)) then
    raise exception 'Ce salon compte un mineur : il ne peut pas devenir un groupe fermé (protection des jeunes).';
  end if;
  return new;
end $$;

-- 14.5 m-g. Groupe de membres vide, gardé pour un signalement : supprimé quand le dernier signalement est traité
-- (le signalement garde son extrait et la décision).
create or replace function public._groupe_vide_apres_signalement() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare c uuid;
begin
  if new.type_contenu <> 'message' or old.statut <> 'nouveau' or new.statut = 'nouveau' then return null; end if;
  select m.canal_id into c from messages m where m.id = new.contenu_id;
  if c is not null and exists (select 1 from canaux k where k.id = c and k.type = 'groupe' and k.de_membres)
     and not exists (select 1 from canal_membres where canal_id = c) and not _groupe_signale(c) then
    delete from canaux where id = c;
  end if;
  return null;
end $$;
drop trigger if exists zz_groupe_vide_apres_signalement on public.signalements_contenus;
create trigger zz_groupe_vide_apres_signalement after update of statut on public.signalements_contenus for each row
  execute function _groupe_vide_apres_signalement();

do $d$
declare f text;
begin
  foreach f in array array['_groupe_journal_anonymiser()', '_date_libre()', '_messages_date()', '_canaux_date()', '_canal_membres_dates()', '_groupe_peut_retirer(uuid,uuid,uuid)',
                           '_groupe_vide_apres_signalement()', '_canal_membres_journal()', '_canal_groupe_fige()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['groupe_journal_lignes(uuid,integer)', 'groupe_retirer(uuid,uuid)', 'groupe_quitter(uuid)', 'groupe_infos(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $d$;

-- ============================================================================================ 15. 2e re-vérification du 30/12 (RGPD)
-- REVERIF2-MESSAGERIE.md. Recherche faite sur toutes les notifications et tous les textes enregistrés par la messagerie qui portent
-- un nom de personne :
--  - « X vous a ajouté au groupe « … » » (groupe_creer, groupe_ajouter) : la clé porte maintenant l'identifiant de X
--    (groupe:<groupe>:ajout:<X>[:<heure>]). À l'effacement de X : « Ancien membre vous a ajouté au groupe « … » ».
--  - « X vous fait coucou » (faire_coucou, clé coucou:<X>:<destinataire>) : « Un membre vous fait coucou ».
--  - « X vous cite dans « … » » (mentions, clé mention:<message>) : supprimée.
--  - « Message de X », « 3 messages de X », « Groupe : X : … » (clé msg:<message>, ou par quart d'heure avant ce lot) : recalculées
--    sans les messages de X (la ligne disparaît s'il ne reste rien) ; les anciennes lignes déjà lues d'avant ce lot, dans une
--    conversation où X a écrit, sont supprimées (on ne peut plus savoir quel nom elles portent).
--  - Nom d'une conversation privée (canaux.nom, « A · B ») : plus jamais stocké (« Conversation ») ; l'écran le construit
--    (mes_conversations : « Ancien membre » après un effacement).
--  Déjà sans nom : journal des groupes (identifiants, section 14) ; réactions et « qui a ajouté » (identifiants) ; signalements
--  (« Conversation privée » ou nom du groupe, identifiants, extrait du message signalé gardé pour la modération) ; messages
--  (auteur_nom = « Ancien membre » et texte effacé par effacer_compte) ; journal général (effacer_compte).
-- Tout passe par l'identifiant : aucun remplacement de texte, donc aucun risque avec un homonyme.

-- 15.1 S-B2. Une conversation privée ne stocke aucun nom, quel que soit le chemin (ouvrir_conversation, service, reprise).
create or replace function public._canaux_prive_sans_nom() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.nom := 'Conversation';
  return new;
end $$;
drop trigger if exists canaux_prive_sans_nom on public.canaux;
create trigger canaux_prive_sans_nom before insert or update on public.canaux for each row
  when (new.type = 'prive'::type_canal and new.nom is distinct from 'Conversation') execute function _canaux_prive_sans_nom();

-- 15.2 S-B1. Nettoyage des notifications de la messagerie qui portent le nom d'une personne dont le compte est effacé.
-- Renvoie le nombre de lignes (ou de conversations) changées : 0 si tout est déjà propre (rejouable).
create or replace function public._messagerie_anonymiser(p_profil uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0; c int; k uuid; mid uuid; v_avant text; v_apres text;
        v_ajout text := 'groupe:%:ajout:' || p_profil::text || '%';
        v_coucou text := 'coucou:' || p_profil::text || ':%';
begin
  if p_profil is null or not exists (select 1 from profils where id = p_profil and efface_le is not null) then return 0; end if;
  -- a. « X vous a ajouté au groupe « … » »
  update notifications set titre = left('Ancien membre' || substring(titre from ' vous a ajouté au groupe « .*$'), 120)
   where cle like v_ajout and titre ~ ' vous a ajouté au groupe « ' and titre !~ '^Ancien membre vous a ajouté au groupe « ';
  get diagnostics c = row_count; n := n + c;
  -- b. « X vous fait coucou » (le compte « (2) » d'un fil regroupé est gardé)
  update notifications set titre = 'Un membre vous fait coucou' || coalesce(substring(titre from ' \(\d+\)$'), '')
   where cle like v_coucou and titre !~ '^Un membre vous fait coucou( \(\d+\))?$';
  get diagnostics c = row_count; n := n + c;
  -- c. « X vous cite dans « … » »
  delete from notifications x
   where x.type = 'message.mention' and x.cle like 'mention:%'
     and exists (select 1 from messages m where m.auteur_id = p_profil and m.id::text = substr(x.cle, 9));
  get diagnostics c = row_count; n := n + c;
  -- d. notifications de messages, conversation par conversation
  for k in select distinct m.canal_id from messages m where m.auteur_id = p_profil loop
    select md5(coalesce(string_agg(x.id || '|' || x.titre || '|' || coalesce(x.corps, '') || '|' || x.nombre, ',' order by x.id), '')) into v_avant
      from notifications x where x.url = '/espace#messages/' || k and x.type in ('message.prive', 'message.groupe');
    -- lignes d'avant ce lot (clé par quart d'heure), déjà lues : supprimées
    delete from notifications x
     where x.url = '/espace#messages/' || k and x.type in ('message.prive', 'message.groupe') and x.lue_le is not null
       and coalesce(x.cle, '') not like 'msg:%' and coalesce(x.cle, '') not like 'groupe:%';
    -- lignes qui comptent un de ses messages (lues ou non) : recalculées sans lui ; puis les lignes non lues
    for mid in select distinct m.id from notifications x
                 cross join lateral unnest(array_prepend(x.cle, x.cles_fusionnees)) z(cle)
                 join messages m on m.id::text = substr(z.cle, 5) and m.auteur_id = p_profil and m.canal_id = k
                where x.url = '/espace#messages/' || k and x.type in ('message.prive', 'message.groupe') and z.cle like 'msg:%' loop
      perform _notif_messages_recalculer(k, null, mid);
    end loop;
    perform _notif_messages_recalculer(k, null, null);
    select md5(coalesce(string_agg(x.id || '|' || x.titre || '|' || coalesce(x.corps, '') || '|' || x.nombre, ',' order by x.id), '')) into v_apres
      from notifications x where x.url = '/espace#messages/' || k and x.type in ('message.prive', 'message.groupe');
    if v_avant is distinct from v_apres then n := n + 1; end if;
  end loop;
  -- e. conversations privées : filet (rien ne doit plus y porter de nom, voir 15.1)
  update canaux set nom = 'Conversation'
   where type = 'prive' and nom is distinct from 'Conversation'
     and (cree_par = p_profil or id in (select canal_id from messages where auteur_id = p_profil));
  get diagnostics c = row_count; n := n + c;
  return n;
end $$;

-- À l'effacement du compte (effacer_compte, anonymisation des inactifs : tout chemin qui pose profils.efface_le)
create or replace function public._messagerie_effacement() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  perform _messagerie_anonymiser(new.id);   -- pas d'exception avalée : un effacement qui laisserait un nom échoue
  return null;
end $$;
drop trigger if exists zz_messagerie_effacement on public.profils;
create trigger zz_messagerie_effacement after update of efface_le on public.profils for each row
  when (old.efface_le is null and new.efface_le is not null) execute function _messagerie_effacement();

-- 15.3 Migration de l'existant (rejouable : renvoie 0 la 2e fois).
create or replace function public._messagerie_noms_migrer() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0; c int; r record; v_acteur uuid; v_cle text;
begin
  -- a. conversations privées : plus de nom stocké
  update canaux set nom = 'Conversation' where type = 'prive' and nom is distinct from 'Conversation';
  get diagnostics c = row_count; n := n + c;
  -- b. « X vous a ajouté » d'une version précédente (clé sans identifiant) : X est retrouvé dans le journal du groupe ;
  --    introuvable : « Un membre vous a ajouté au groupe « … » » (clé marquée « - » : traitée une seule fois)
  for r in select x.id, x.profil_id, x.titre, x.creee_le, split_part(x.cle, ':', 2) as canal, nullif(split_part(x.cle, ':', 4), '') as heure
             from notifications x where x.cle ~ '^groupe:[0-9a-f-]{36}:ajout(:[0-9]+)?$' loop
    select j.acteur into v_acteur from groupe_journal j
     where j.canal_id::text = r.canal and j.cible = r.profil_id and j.action = 'ajout' and j.acteur is not null
     order by abs(extract(epoch from j.le - r.creee_le)) limit 1;
    v_cle := 'groupe:' || r.canal || ':ajout:' || coalesce(v_acteur::text, '-') || coalesce(':' || r.heure, '');
    if exists (select 1 from notifications y where y.profil_id = r.profil_id and y.cle = v_cle) then
      v_cle := v_cle || ':' || r.id;
    end if;
    update notifications set cle = v_cle,
           titre = case when v_acteur is null and titre ~ ' vous a ajouté au groupe « '
                        then left('Un membre' || substring(titre from ' vous a ajouté au groupe « .*$'), 120) else titre end
     where id = r.id;
    n := n + 1;
  end loop;
  -- c. comptes déjà effacés : le même nettoyage qu'à l'effacement
  for r in select id from profils where efface_le is not null loop
    n := n + _messagerie_anonymiser(r.id);
  end loop;
  return n;
end $$;
select public._messagerie_noms_migrer();

do $d$
declare f text;
begin
  foreach f in array array['_canaux_prive_sans_nom()', '_messagerie_anonymiser(uuid)', '_messagerie_effacement()', '_messagerie_noms_migrer()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $d$;

commit;
