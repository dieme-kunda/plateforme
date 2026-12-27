-- =====================================================================================================
--  DIÉMÉ KUNDA — V8 LOT L3 : NOTIFICATIONS, JOURNAL, DONNÉES PERSONNELLES      (27/12/2026, NON APPLIQUÉ)
--  Plan : /home/claude/acteurs/V8-PLAN.md § C.2 L3 et § C.0 (effacement, conservation, mes_donnees, journal).
--  Rapport source : /home/claude/acteurs/V8-notifications-journal-donnees.md
--  Notes du lot : /home/claude/acteurs/V8-L3-NOTES.md
--
--  Repris de v8_notifications_journal.sql, avec :
--    - §2.1 _journal_epure = texte EXACT de U3 (v8_urgences.sql) ; le déclencheur aa_journal_classer reste ;
--    - profils.fuseau + poser_fuseau(), lus par les heures calmes (diaspora G5) ;
--    - catégories des types nouveaux des autres lots (carnet.*, cagnotte.*, mission.*, piste.*, assemblée,
--      « annonce » des envois groupés envoi:*, deces.*…) et une catégorie « engagement » (bénévoles) ;
--    - SANS l'option v8_notifications_journal_droits.sql (registre = demandes_rgpd de L9, effacement =
--      effacer_compte de L4) ;
--    - décisions du président (27/12) : D14 (6 par jour, calme 21 h–8 h sauf deuil/urgence, activités au
--      résumé de 18 h), D15 (durées), D17 (inactifs 33/36 mois : préparé, NON planifié), D20 (notes de
--      l'équipe sur demande après relecture), D32 (ménage planifié en ESSAI À BLANC pendant un mois).
--  Corrigé par rapport à la source : demandes.reponses est NOT NULL (le ménage met '{}' et non null) ;
--    mes_notifications renvoie aussi categorie, urgente, nombre (cloche) ; notifications_envoyees ne note
--    plus « échec d'e-mail » quand l'e-mail n'était pas permis ; résumé de la semaine ouvert au secrétariat.
--
--  Ordre : APRÈS v8_urgences.sql et v8_L0_socle.sql (et, en production, après L1, L4, L2). Rejouable.
--  Compatible avec le notifier() de L4 (défunt, effacé, bloqué) : le tri agit à l'entrée de la table.
--
--  Sections
--    0. Horloge de test, prérequis
--    1. Notifications : colonnes, fuseau, réglages, catégories, tri à l'entrée, file, résumés, désinscription
--    2. Journal : épuration (U3), classement bureau / technique, lecture groupée, résumé de la semaine
--    3. Données personnelles : « Mes données », comptes inactifs, fichiers à effacer, ménage (D15, D32)
--    4. Tâches planifiées
--    5. Droits d'exécution
--    (fin) Contrôles après application, retour arrière
-- =====================================================================================================

-- Vérification d'intégration (27/12) : le fichier n'était pas dans une transaction (les 5 autres le sont). Un échec en
-- cours de route laissait L3 à moitié appliqué (mes_notifications supprimée sans être recréée, fonctions internes encore
-- ouvertes à anon par les droits par défaut tant que la section 5 n'est pas passée). Tout tient maintenant en une seule.
begin;

-- ---------------------------------------------------------------------------------------------------
-- 0. Horloge : now(), sauf dans une session « postgres » qui a posé dk.horloge (tests seulement).
--    Un membre (PostgREST : session authenticator) ne peut jamais la changer.
-- ---------------------------------------------------------------------------------------------------
create or replace function public._dk_maintenant() returns timestamptz
language sql stable set search_path = public, pg_temp as $$
  select case when session_user = 'postgres' and nullif(current_setting('dk.horloge', true), '') is not null
              then current_setting('dk.horloge', true)::timestamptz else now() end;
$$;

-- Prérequis (idempotent, déjà en production et confirmé par U7) : l'index profils_nom_trgm appelle _norm_nom.
grant execute on function public._norm_nom(text) to authenticated, anon;

-- =====================================================================================================
-- 1. NOTIFICATIONS
-- =====================================================================================================

-- 1.1 Colonnes ajoutées (les anciennes lignes gardent le comportement d'avant : email_permis = true)
alter table public.notifications add column if not exists categorie text;
alter table public.notifications add column if not exists urgente boolean not null default false;
alter table public.notifications add column if not exists envoi_prevu_le timestamptz;
alter table public.notifications add column if not exists email_permis boolean not null default true;
alter table public.notifications add column if not exists nombre integer not null default 1;
alter table public.notifications add column if not exists cles_fusionnees text[] not null default '{}';
alter table public.notifications add column if not exists resume_id bigint;
create index if not exists notifications_file_idx on public.notifications (envoi_prevu_le) where push_le is null;
create index if not exists notifications_fil_idx on public.notifications (profil_id, type, url) where lue_le is null;
create index if not exists notifications_resume_idx on public.notifications (profil_id, creee_le) where push_etat in ('au_resume','plafond') and resume_id is null;

-- 1.2 Fuseau du téléphone (diaspora G5) : posé par le front à l'ouverture de l'espace, jamais demandé.
--     Sert seulement aux heures calmes et au plafond du jour. Forme IANA (« Africa/Dakar ») ou « UTC ».
alter table public.profils add column if not exists fuseau text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profils_fuseau_forme' and conrelid = 'public.profils'::regclass) then
    alter table public.profils add constraint profils_fuseau_forme
      check (fuseau is null or (char_length(fuseau) <= 60 and fuseau ~ '^(UTC|[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2})$'));
  end if;
end $$;

create or replace function public.poser_fuseau(p_fuseau text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); f text := nullif(btrim(coalesce(p_fuseau, '')), '');
begin
  if moi is null or f is null or char_length(f) > 60 then return null; end if;
  if f !~ '^(UTC|[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2})$' or not exists (select 1 from pg_timezone_names where name = f) then return null; end if;
  -- seulement quand il change (voyage, nouveau téléphone) : pas d'écriture à chaque ouverture
  update profils set fuseau = f where id = moi and fuseau is distinct from f;
  return f;
end $$;

-- 1.3 Réglages de la personne
create table if not exists public.reglages_notif (
  profil_id uuid primary key references public.profils(id) on delete cascade,
  heures_calmes boolean not null default true,
  calme_debut smallint not null default 21 check (calme_debut between 19 and 23),
  calme_fin smallint not null default 8 check (calme_fin between 6 and 10),
  email_actif boolean not null default true,              -- « Ne plus recevoir aucun e-mail » (désinscription en un clic)
  plafond_jour smallint not null default 6 check (plafond_jour between 1 and 30),
  jeton_desabonnement uuid not null default gen_random_uuid() unique,
  email_desabonne_le timestamptz,
  maj_le timestamptz not null default now()
);
alter table public.reglages_notif enable row level security;
drop policy if exists r_reglages_notif on public.reglages_notif;
create policy r_reglages_notif on public.reglages_notif for select using (profil_id = auth.uid());
-- écriture : seulement par les RPC (regler_notif*, desabonner_email) ; le jeton n'est jamais lisible
revoke all on public.reglages_notif from anon, authenticated;
grant select (profil_id, heures_calmes, calme_debut, calme_fin, email_actif, plafond_jour, email_desabonne_le, maj_le)
  on public.reglages_notif to authenticated;

create table if not exists public.preferences_notif (
  profil_id uuid not null references public.profils(id) on delete cascade,
  categorie text not null,
  mode_push text not null check (mode_push in ('immediat','resume','jamais')),
  email boolean not null,
  maj_le timestamptz not null default now(),
  primary key (profil_id, categorie)
);
alter table public.preferences_notif drop constraint if exists preferences_notif_categorie_check;
alter table public.preferences_notif add constraint preferences_notif_categorie_check
  check (categorie in ('demandes','famille','messages','activites','engagement','annonces','equipe','ressources'));
alter table public.preferences_notif enable row level security;
drop policy if exists r_preferences_notif on public.preferences_notif;
create policy r_preferences_notif on public.preferences_notif for select using (profil_id = auth.uid());
revoke all on public.preferences_notif from anon, authenticated;
grant select on public.preferences_notif to authenticated;

-- 1.4 Catégorie d'une notification (vue de celui qui la reçoit). Types des autres lots V8 compris.
create or replace function public._categorie_notif(p_type text, p_url text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_type like 'resume.%' then 'resume'
    -- deuil, urgence, décès : toujours « famille », même vers le back-office
    when p_type like 'deuil.%' or p_type like 'urgence.%' or p_type like 'deces.%' then 'famille'
    when coalesce(p_url, '') like '/admin%' then 'equipe'                       -- tout ce qui ouvre le back-office
    when p_type like 'famille.%' or p_type like 'rattachement.%' or p_type like 'liste.%' or p_type like 'carnet.%'
      or p_type like 'rassemblement.%' or p_type like 'memoire.%' or p_type like 'fiche.%' or p_type = 'majorite'
      or p_type in ('cours.bilan','cours.absences') then 'famille'
    when p_type like 'message.%' then 'messages'
    when p_type like 'ressource.%' then 'ressources'   -- intégration L2 : « Pour vous » (envoyer_ressource), jamais la nuit, au résumé par défaut
    when p_type like 'mission.%' or p_type like 'volontariat.%' or p_type = 'volontaire' or p_type like 'engagement.%'
      or p_type like 'pointage.%' or p_type like 'etat.%' or p_type = 'merci' or p_type like 'cours.%' then 'engagement'
    when p_type in ('activite.publiee','activite.annulee') or p_type like 'accompagne%' or p_type like 'evenement%'
      or p_type like 'inscription.%' then 'activites'
    when p_type in ('info','annonce','assemblee','communaute.cagnotte') or p_type like 'annonce.%' or p_type like 'publication.%'
      or p_type like 'ag.%' then 'annonces'
    else 'demandes'           -- demande.*, piste.*, avenir.*, relais.*, cagnotte.* (référent), mot.decision, compte.*, rgpd…
  end;
$$;

-- 1.5 Urgent : passe toujours (réglages de catégorie, plafond et heures calmes ignorés ; l'e-mail reste
--     soumis à la désinscription générale, comme la loi l'exige)
create or replace function public._notif_est_urgente(p_type text, p_priorite smallint, p_corps text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p_type like 'deuil.%' or p_type like 'urgence.%' or p_type like 'deces.%'
      or (coalesce(p_priorite, 1) = 2 and p_type in ('demande.nouvelle','demande.message','activite.annulee',
                                                    'inscription.absence','inscription.retard','accompagnement.desistement'))
      or (p_type = 'cagnotte.sortie_a_valider' and coalesce(p_corps, '') like '%(obsèques)%');
$$;

-- 1.6 Valeurs par défaut (sans réglage de la personne) — décision D14
create or replace function public._notif_defaut(p_categorie text, p_type text, p_profil uuid) returns table(mode_push text, email boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select case
           when p_type = 'assemblee' or p_type like 'ag.%' then 'immediat'           -- convocation, procuration
           when p_type = 'annonce' then 'immediat'                                    -- message du bureau à un groupe (envoi:*)
           when p_categorie in ('activites','annonces','ressources') then 'resume'
           when p_type in ('membre.nouveau','contenus.a_revoir','mot.propose','memoire.depot','volontariat.propose') then 'resume'
           else 'immediat' end,
         case
           when p_type = 'assemblee' or p_type like 'ag.%' then true
           when p_categorie in ('demandes','famille','resume') then true
           when p_categorie = 'annonces' then coalesce((select consentement_nouvelles from profils where id = p_profil), false)
           else false end;
$$;

-- 1.7 Fin des heures calmes, dans le fuseau de la personne (Paris par défaut ou si le fuseau est illisible)
drop function if exists public._fin_heures_calmes(timestamptz, smallint, smallint);
create or replace function public._fin_heures_calmes(p_t timestamptz, p_debut smallint, p_fin smallint, p_fuseau text default 'Europe/Paris')
returns timestamptz language plpgsql stable set search_path = public, pg_temp as $$
declare z text := coalesce(nullif(p_fuseau, ''), 'Europe/Paris'); loc timestamp; h int; prochain timestamp;
begin
  begin loc := p_t at time zone z; exception when others then z := 'Europe/Paris'; loc := p_t at time zone z; end;
  h := extract(hour from loc);
  if h >= p_fin and h < p_debut then return null; end if;            -- hors heures calmes
  prochain := date_trunc('day', loc) + make_interval(hours => p_fin);
  if h >= p_debut then prochain := prochain + interval '1 day'; end if;
  return prochain at time zone z;
end $$;

create or replace function public._fuseau_de(p uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare z text;
begin
  select fuseau into z from profils where id = p;
  z := coalesce(nullif(z, ''), 'Europe/Paris');
  begin perform now() at time zone z; exception when others then z := 'Europe/Paris'; end;
  return z;
end $$;

-- 1.8 Tri à l'entrée
create or replace function public._notif_trier() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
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
  if new.type = 'compte.essai' then
    new.categorie := 'demandes'; new.email_permis := false; return new;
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
     where n.profil_id = new.profil_id and not n.urgente and coalesce(n.categorie, '') <> 'resume' and n.type <> 'compte.essai'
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
end $$;

drop trigger if exists aa_notif_trier on public.notifications;
create trigger aa_notif_trier before insert on public.notifications for each row execute function public._notif_trier();

-- libellés des résumés
create or replace function public._libelle_compte(p_categorie text, p_type text, p_n int) returns text
language sql immutable set search_path = public, pg_temp as $$
  select p_n || ' ' || case
    when p_type = 'membre.nouveau' then case when p_n > 1 then 'nouveaux inscrits' else 'nouvel inscrit' end
    when p_type = 'activite.publiee' then case when p_n > 1 then 'nouvelles activités' else 'nouvelle activité' end
    when p_type = 'demande.nouvelle' then case when p_n > 1 then 'nouvelles demandes' else 'nouvelle demande' end
    when p_type = 'demande.message' and p_categorie = 'equipe' then case when p_n > 1 then 'messages de familles' else 'message d’une famille' end
    when p_type like 'dossier.%' or p_type like 'tache.%' then case when p_n > 1 then 'dossiers en attente' else 'dossier en attente' end
    when p_categorie = 'messages' then case when p_n > 1 then 'messages' else 'message' end
    when p_categorie = 'demandes' then case when p_n > 1 then 'nouvelles sur vos demandes' else 'nouvelle sur vos demandes' end
    when p_categorie = 'famille' then case when p_n > 1 then 'nouvelles de la famille' else 'nouvelle de la famille' end
    when p_categorie = 'annonces' then case when p_n > 1 then 'annonces' else 'annonce' end
    when p_categorie = 'activites' then case when p_n > 1 then 'nouvelles des activités' else 'nouvelle des activités' end
    when p_categorie = 'engagement' then case when p_n > 1 then 'nouvelles de votre engagement' else 'nouvelle de votre engagement' end
    when p_categorie = 'equipe' then case when p_n > 1 then 'éléments pour votre pôle ou le bureau' else 'élément pour votre pôle ou le bureau' end
    when p_categorie = 'ressources' then case when p_n > 1 then 'informations pour vous' else 'information pour vous' end
    else 'notifications' end;
$$;

-- 1.9 À la fin des heures calmes : ce qui a attendu la nuit part en UN seul message quand il y en a 3 ou plus
create or replace function public._preparer_envois() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare t timestamptz := _dk_maintenant(); r record; n int := 0; detail text;
begin
  for r in select profil_id, count(*) nb, array_agg(id) ids
             from notifications
            where push_le is null and envoi_prevu_le is not null and envoi_prevu_le <= t and not urgente
            group by profil_id having count(*) >= 3 loop
    update notifications set push_le = t, push_etat = 'regroupee' where id = any(r.ids);
    select string_agg(lib, ' · ' order by lib) into detail from (
      select _libelle_compte(categorie, type, sum(nombre)::int) lib from notifications where id = any(r.ids) group by categorie, type) z;
    perform notifier(array[r.profil_id], 'resume.nuit', (select sum(nombre) from notifications where id = any(r.ids)) || ' nouveautés depuis hier soir', left(detail, 300), '/espace',
                     'resume-nuit:' || to_char(t at time zone 'Europe/Paris', 'YYYY-MM-DD'), 1::smallint, false);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 1.10 Résumé quotidien (18 h, heure de Paris) : un seul message pour tout ce qui n'a pas sonné dans la journée
create or replace function public.resumes_quotidiens() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare t timestamptz := _dk_maintenant(); r record; n int := 0; detail text; rid bigint; jour text := to_char(t at time zone 'Europe/Paris', 'YYYY-MM-DD');
begin
  for r in select profil_id, count(*) nb, array_agg(id) ids from notifications
            where push_etat in ('au_resume','plafond') and resume_id is null and lue_le is null
              and creee_le > t - interval '36 hours'
            group by profil_id loop
    select string_agg(lib, ' · ' order by ord, lib) into detail from (
      select _libelle_compte(categorie, type, sum(nombre)::int) lib,
             case categorie when 'famille' then 1 when 'demandes' then 2 when 'equipe' then 3 when 'messages' then 4
                            when 'engagement' then 5 when 'activites' then 6 else 7 end ord
        from notifications where id = any(r.ids) group by categorie, type) z;
    perform notifier(array[r.profil_id], 'resume.quotidien', 'Votre résumé du jour', left(detail, 300), '/espace',
                     'resume-jour:' || jour, 1::smallint, false);
    select id into rid from notifications where profil_id = r.profil_id and cle = 'resume-jour:' || jour;
    update notifications set resume_id = coalesce(rid, 0) where id = any(r.ids);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 1.11 File d'envoi (même signature : la route actuelle continue de marcher)
create or replace function public.notifications_a_envoyer(p_jeton text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi');
begin
  if s is null or p_jeton is null or p_jeton is distinct from s then raise exception 'Jeton invalide'; end if;
  update notifications set push_le = now(), push_etat = 'expiree'
   where push_le is null and creee_le <= now() - interval '3 days';
  perform _preparer_envois();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'titre', n.titre, 'corps', case when n.sensible then null else n.corps end, 'url', n.url,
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
end $$;

-- Retour de la route : on ne note plus « échec d'e-mail » quand l'e-mail n'était pas permis (même signature)
create or replace function public.notifications_envoyees(p_jeton text, p_push_ok bigint[], p_sans_appareil bigint[], p_email_ok bigint[], p_expires text[])
returns void language plpgsql security definer set search_path = public as $$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi');
  ok bigint[] := coalesce(p_push_ok, '{}'); sans bigint[] := coalesce(p_sans_appareil, '{}'); mail bigint[] := coalesce(p_email_ok, '{}');
begin
  if s is null or p_jeton is null or p_jeton is distinct from s then raise exception 'Jeton invalide'; end if;
  update notifications set push_le = now(), push_etat = 'envoye' where id = any(ok) and push_le is null;
  update notifications set push_le = now(), push_etat = 'sans_appareil' where id = any(sans) and push_le is null;
  update notifications set email_le = now(), email_etat = 'envoye' where id = any(mail) and email_le is null;
  update notifications set email_etat = case when p_email_ok is null then 'pas_de_fournisseur' else 'echec' end
   where id = any(ok || sans) and email_le is null and email_etat is null and not (id = any(mail)) and email_permis
     and (priorite = 2 or urgente or (priorite = 1 and id = any(sans)));
  update abonnements_push a set dernier_envoi = now()
   where a.profil_id in (select n.profil_id from notifications n where n.id = any(ok));
  delete from abonnements_push where endpoint = any(coalesce(p_expires, '{}'));
end $$;

-- Le jeton de désinscription doit exister pour chaque personne qui reçoit un e-mail
create or replace function public._reglages_notif_de(p uuid) returns reglages_notif
language plpgsql security definer set search_path = public, pg_temp as $$
declare r reglages_notif;
begin
  insert into reglages_notif (profil_id) values (p) on conflict (profil_id) do nothing;
  select * into r from reglages_notif where profil_id = p;
  return r;
end $$;
create or replace function public._notif_reglages_auto() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.email_permis then
    insert into reglages_notif (profil_id) values (new.profil_id) on conflict (profil_id) do nothing;
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists zz_notif_reglages_auto on public.notifications;
create trigger zz_notif_reglages_auto after insert on public.notifications for each row
  when (new.email_permis) execute function public._notif_reglages_auto();

-- 1.12 L'appel à la route ne part que s'il y a vraiment quelque chose à envoyer (pas toute la nuit)
create or replace function public._appeler_notifier() returns bigint
language plpgsql security definer set search_path = public as $$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi'); rid bigint;
begin
  update notifications set push_le = now(), push_etat = 'expiree'
   where push_le is null and creee_le <= now() - interval '3 days';
  if not exists (select 1 from notifications where push_le is null and (envoi_prevu_le is null or envoi_prevu_le <= now())) then return null; end if;
  if s is null then raise log '_appeler_notifier : secret push_envoi absent'; return null; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise log '_appeler_notifier : extension pg_net absente'; return null;
  end if;
  execute $q$select net.http_post(url := 'https://diemekunda.com/api/notifier', body := '{}'::jsonb,
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-dk-jeton', $1),
            timeout_milliseconds := 25000)$q$ into rid using s;
  return rid;
exception when others then
  raise log '_appeler_notifier : %', sqlerrm;
  return null;
end $$;

-- 1.13 Écran Moi › « Notifications et e-mails » : lecture et écriture
create or replace function public.mes_reglages_notif() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); r reglages_notif; equipe boolean; engage boolean; pr profils;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  r := _reglages_notif_de(moi);
  select * into pr from profils where id = moi;
  equipe := pr.role in ('gouvernement','admin') or pr.fonction_bureau is not null
            or exists (select 1 from pole_membres where profil_id = moi and fonction <> 'jeune_releve');
  engage := equipe or coalesce(pr.benevole, false) or coalesce(pr.intervenant, false)
            or exists (select 1 from notifications n where n.profil_id = moi and n.categorie = 'engagement')
            or exists (select 1 from preferences_notif x where x.profil_id = moi and x.categorie = 'engagement');
  return jsonb_build_object(
    'heures_calmes', r.heures_calmes, 'calme_debut', r.calme_debut, 'calme_fin', r.calme_fin,
    'email_actif', r.email_actif, 'plafond_jour', r.plafond_jour, 'fuseau', pr.fuseau,
    'email', coalesce(nullif(btrim(pr.email), ''), (select u.email::text from auth.users u where u.id = moi)),
    'appareils', (select count(*) from abonnements_push where profil_id = moi),
    'categories', (select jsonb_agg(jsonb_build_object(
        'categorie', c.k, 'titre', c.titre, 'aide', c.aide,
        'mode_push', coalesce(p.mode_push, d.mode_push), 'email', coalesce(p.email, d.email), 'personnalise', p.profil_id is not null)
        order by c.ordre)
      from (values (1, 'demandes', 'Mes demandes et mon compte', 'Réponses de la maison, demande qui avance, document à envoyer'),
                   (2, 'famille', 'Famille', 'Deuils, naissances, carnet, rattachements, suivi des enfants'),
                   (3, 'messages', 'Messages', 'Messages privés et groupes'),
                   (4, 'activites', 'Activités', 'Nouvelles activités, inscriptions, accompagnement'),
                   (5, 'engagement', 'Mon engagement bénévole', 'Missions, cours, engagement à signer, remerciements'),
                   (6, 'annonces', 'Annonces de la maison', 'Nouvelles générales, assemblée générale'),
                   (7, 'equipe', 'Mon pôle et le bureau', 'Demandes à traiter, retards, validations'),
                   (8, 'ressources', 'Pour vous', 'Aides, bons plans et informations qu’un pôle vous envoie')) c(ordre, k, titre, aide)
      left join preferences_notif p on p.profil_id = moi and p.categorie = c.k
      cross join lateral _notif_defaut(c.k, '', moi) d
      where (c.k <> 'equipe' or equipe) and (c.k <> 'engagement' or engage)),
    'urgences', 'Les deuils et les urgences arrivent toujours, même la nuit et même si une catégorie est coupée.');
end $$;

create or replace function public.regler_notif(p_categorie text, p_mode text, p_email boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid();
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  if p_categorie not in ('demandes','famille','messages','activites','engagement','annonces','equipe','ressources') then raise exception 'Catégorie inconnue.'; end if;
  if p_mode not in ('immediat','resume','jamais') then raise exception 'Choix inconnu.'; end if;
  insert into preferences_notif (profil_id, categorie, mode_push, email, maj_le) values (moi, p_categorie, p_mode, coalesce(p_email, false), now())
  on conflict (profil_id, categorie) do update set mode_push = excluded.mode_push, email = excluded.email, maj_le = now();
  if p_categorie = 'annonces' then update profils set consentement_nouvelles = coalesce(p_email, false) where id = moi and consentement_nouvelles is distinct from coalesce(p_email, false); end if;
  return mes_reglages_notif();
end $$;

create or replace function public.regler_notif_general(p_heures_calmes boolean default null, p_email_actif boolean default null,
                                                       p_calme_debut smallint default null, p_calme_fin smallint default null,
                                                       p_plafond_jour smallint default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid();
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  if p_calme_debut is not null and p_calme_debut not between 19 and 23 then raise exception 'Le calme commence entre 19 h et 23 h.'; end if;
  if p_calme_fin is not null and p_calme_fin not between 6 and 10 then raise exception 'Le calme finit entre 6 h et 10 h.'; end if;
  if p_plafond_jour is not null and p_plafond_jour not between 1 and 30 then raise exception 'Choisissez entre 1 et 30 notifications par jour.'; end if;
  perform _reglages_notif_de(moi);
  update reglages_notif set heures_calmes = coalesce(p_heures_calmes, heures_calmes),
         email_actif = coalesce(p_email_actif, email_actif),
         email_desabonne_le = case when p_email_actif is false then now() when p_email_actif then null else email_desabonne_le end,
         calme_debut = coalesce(p_calme_debut, calme_debut), calme_fin = coalesce(p_calme_fin, calme_fin),
         plafond_jour = coalesce(p_plafond_jour, plafond_jour), maj_le = now()
   where profil_id = moi;
  return mes_reglages_notif();
end $$;

-- « M'envoyer une notification d'essai » : arrive sur les téléphones abonnés dans les 2 minutes (une par minute au plus)
create or replace function public.notification_essai() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); n int;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  insert into notifications (profil_id, type, titre, corps, url, priorite, sensible, cle)
  values (moi, 'compte.essai', 'Notification d’essai', 'Si ce message s’affiche sur votre téléphone, tout marche.', '/espace#moi/notifications',
          1, false, 'essai:' || moi || ':' || to_char(now(), 'YYYYMMDDHH24MI'))
  on conflict do nothing;
  select count(*) into n from abonnements_push where profil_id = moi;
  return jsonb_build_object('appareils', n);
end $$;

-- 1.14 Désinscription en un clic (lien de l'e-mail, sans connexion ; jeton secret de 122 bits)
create or replace function public.desabonner_email(p_jeton uuid, p_categorie text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare r reglages_notif;
begin
  select * into r from reglages_notif where jeton_desabonnement = p_jeton;
  if r.profil_id is null then return 'Ce lien n’est plus valable. Vous pouvez régler vos e-mails dans votre espace.'; end if;
  if p_categorie is null or p_categorie not in ('demandes','famille','messages','activites','engagement','annonces','equipe','ressources') then
    update reglages_notif set email_actif = false, email_desabonne_le = now(), maj_le = now() where profil_id = r.profil_id;
    update profils set consentement_nouvelles = false where id = r.profil_id and consentement_nouvelles;
    return 'C’est fait : vous ne recevrez plus d’e-mail de Diémé Kunda. Les notifications restent dans la cloche de votre espace.';
  end if;
  insert into preferences_notif (profil_id, categorie, mode_push, email)
  select r.profil_id, p_categorie, d.mode_push, false from _notif_defaut(p_categorie, '', r.profil_id) d
  on conflict (profil_id, categorie) do update set email = false, maj_le = now();
  if p_categorie = 'annonces' then update profils set consentement_nouvelles = false where id = r.profil_id and consentement_nouvelles; end if;
  return 'C’est fait : plus d’e-mail pour cette catégorie. Vous pouvez tout régler dans votre espace.';
end $$;

-- 1.15 Cloche : urgences non lues en tête ; la catégorie, l'étiquette « Urgent » et le nombre regroupé sont rendus
--      (le type de retour change : la fonction est recréée ; l'ancien front ignore les colonnes en plus)
drop function if exists public.mes_notifications(integer);
create function public.mes_notifications(p_limite integer default 50)
returns table(id bigint, type text, titre text, corps text, url text, priorite smallint, creee_le timestamptz, lue_le timestamptz,
              categorie text, urgente boolean, nombre integer)
language sql stable security definer set search_path = public as $$
  select n.id, n.type, n.titre, n.corps, n.url, n.priorite, n.creee_le, n.lue_le, n.categorie, n.urgente, n.nombre
    from notifications n where n.profil_id = auth.uid()
   order by (n.urgente and n.lue_le is null) desc, n.creee_le desc, n.id desc
   limit least(greatest(coalesce(p_limite, 50), 1), 200);
$$;

-- =====================================================================================================
-- 2. JOURNAL
-- =====================================================================================================

-- 2.1 Épuration : texte EXACT de U3 (v8_urgences.sql), rejoué ici pour que l'ordre d'application ne compte pas.
create or replace function public._journal_epure(p_objet text, d jsonb) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case when d is null or jsonb_typeof(d) <> 'object' then d else
    (d - array['lien','pere','mere','conjoint','carte_jeton',
               'formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
               'paye_le','paye_note','prix_applique',
               'telephone','email','date_naissance','ville','pays','departement','prenom','nom','nom_usage','village','village2',
               'parrain','enfants','fratrie','langues','langues_codes','competences','competences_codes','metier','activite',
               'logement','disponibilites','disponibilites_codes','apport','apport_codes','annee_arrivee_parents',
               'charte_signature','contact_urgence_nom','contact_urgence_tel','remarque','motif','payeur_nom']
       -- note libre d'un paiement (peut nommer qui a payé) : mise à part aussi
       - case when p_objet = 'paiements' then array['note'] else '{}'::text[] end)
    || case when d ?| array['lien','pere','mere','conjoint'] then '{"famille_modifiee": true}'::jsonb else '{}'::jsonb end
    || case when d ? 'carte_jeton' then '{"nouveau_qr": true}'::jsonb else '{}'::jsonb end
    || coalesce((select jsonb_build_object('finances_modifiees',
                    coalesce(d->'finances_modifiees', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
                              'paye_le','paye_note','prix_applique')
                 having count(*) > 0), '{}'::jsonb)
    || coalesce((select jsonb_build_object('champs_modifies', coalesce(d->'champs_modifies', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('telephone','email','date_naissance','ville','pays','departement','prenom','nom','nom_usage','village','village2',
                              'parrain','enfants','fratrie','langues','langues_codes','competences','competences_codes','metier','activite',
                              'logement','disponibilites','disponibilites_codes','apport','apport_codes','annee_arrivee_parents',
                              'charte_signature','contact_urgence_nom','contact_urgence_tel','remarque','payeur_nom')
                     or (k = 'note' and p_objet = 'paiements')
                 having count(*) > 0), '{}'::jsonb)
    -- le motif d'une suspension de carte ou d'une clôture de cagnotte est rédigé par le bureau : il reste lisible
    -- (celui d'une décision du Fonds d'avenir, qui peut décrire la situation d'une famille, est mis à part)
    || case when d ? 'motif' and p_objet in ('profils','cagnottes') then jsonb_build_object('motif', d->'motif') else '{}'::jsonb end
  end;
$$;

-- 2.2 Classement
alter table public.journal add column if not exists niveau text;
alter table public.journal add column if not exists categorie text;
alter table public.journal add column if not exists pole_id text;
alter table public.journal add column if not exists personne_id uuid;
create index if not exists journal_le_idx on public.journal (le desc);
create index if not exists journal_niveau_le_idx on public.journal (niveau, le desc);
create index if not exists journal_acteur_le_idx on public.journal (acteur_id, le desc);
create index if not exists journal_personne_idx on public.journal (personne_id, le desc) where personne_id is not null;

create or replace function public._journal_classement(p_objet text, p_action text, p_objet_id text, p_acteur uuid, d jsonb,
                                                      out o_niveau text, out o_categorie text, out o_pole text, out o_personne uuid)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare oid_u uuid; equipe boolean; cible uuid;
begin
  begin oid_u := nullif(p_objet_id, '')::uuid; exception when others then oid_u := null; end;
  o_categorie := case
    when p_objet in ('paiements','cagnottes','cagnotte_sorties','depenses','depots','exercices') then 'finances'
    when p_objet in ('tarifs','reglages') then 'reglages'
    when p_objet in ('pole_membres','poles','services') then 'organisation'
    when p_objet in ('profils','profil') and (p_action = 'a signé la charte' or p_action = 'création') then 'inscriptions'
    when p_objet = 'profils' and d is not null and (d ? 'role' or d ? 'fonction_bureau' or d ? 'benevole' or d ? 'intervenant') then 'organisation'
    when p_objet = 'profils' and d is not null and (d ? 'statut' or d ? 'carte_valide_jusquau' or d ? 'nouveau_qr' or d ? 'finances_modifiees') then 'cartes'
    when p_objet in ('profils','profil') then 'fiches'
    when p_objet = 'demandes' then 'demandes'
    when p_objet in ('evenements','inscriptions','presences','accompagnements') then 'activites'
    when p_objet in ('publications','canaux') then 'communication'
    when p_objet in ('personnes','personne','liens','foyers','foyer_membres','demandes_rattachement','villages') then 'familles'
    when p_objet = 'dossiers_avenir' then 'avenir'
    else 'autre' end;

  equipe := p_acteur is not null and (
              exists (select 1 from profils where id = p_acteur and (role in ('gouvernement','admin') or fonction_bureau is not null))
           or exists (select 1 from pole_membres where profil_id = p_acteur and fonction <> 'jeune_releve'));

  -- personne concernée (pour le filtre « Personne » et la fiche)
  cible := case
    when p_objet in ('profils','profil') then oid_u
    when p_objet = 'paiements' then (select profil_id from paiements where id = oid_u)
    when p_objet = 'inscriptions' then (select profil_id from inscriptions where id = oid_u)
    when p_objet = 'demandes' then (select auteur_id from demandes where id = oid_u)
    when p_objet in ('personnes','personne') then (select coalesce(profil_id, cree_par) from personnes where id = oid_u)
    when p_objet = 'dossiers_avenir' then (select profil_id from dossiers_avenir where id = oid_u)
    else null end;
  o_personne := cible;

  o_pole := case
    when p_objet = 'demandes' then (select pole_id from demandes where id = oid_u)
    when p_objet = 'evenements' then (select pole_id from evenements where id = oid_u)
    when p_objet = 'inscriptions' then (select e.pole_id from inscriptions i join evenements e on e.id = i.evenement_id where i.id = oid_u)
    when p_objet = 'paiements' then (select pole_id from paiements where id = oid_u)
    when p_objet = 'poles' then p_objet_id
    else null end;

  -- Journal de BUREAU : décisions et actes de l'équipe sur autrui ; argent ; organisation ; réglages ; suppressions.
  -- Journal TECHNIQUE : ce que chacun fait sur sa propre fiche ou sa famille, les inscriptions en ligne, le système.
  o_niveau := case
    when o_categorie in ('finances','organisation','reglages','cartes','avenir') then 'bureau'
    when p_objet in ('evenements','publications','canaux') then 'bureau'
    when p_action not in ('création','modification','suppression','a signé la charte','definir_photo') then 'bureau'   -- attribution, réorientation, reprise, effacement…
    when p_acteur is null then 'technique'
    when p_action = 'suppression' and equipe then 'bureau'
    when equipe and cible is not null and cible <> p_acteur then 'bureau'
    when p_objet = 'demandes' and p_action <> 'création' and equipe then 'bureau'
    else 'technique' end;
end $$;

create or replace function public._journal_classer() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; ep jsonb;
begin
  -- le fuseau du téléphone (posé automatiquement) n'est pas une action : pas de ligne au journal
  if new.objet = 'profils' and new.action = 'modification' and jsonb_typeof(new.details) = 'object' and new.details ? 'fuseau' then
    new.details := new.details - 'fuseau';
    if new.details = '{}'::jsonb then return null; end if;
  end if;
  -- toute écriture directe dans le journal passe aussi par l'épuration (les RPC qui écrivent elles-mêmes)
  if new.details is not null and jsonb_typeof(new.details) = 'object' and coalesce(new.objet, '') not in ('profils_anonymises') then
    ep := _journal_epure(new.objet, new.details);
    if ep is distinct from new.details then
      new.details := ep;   -- l'original est déjà mis de côté par journaliser() ; pour les autres écrivains il est perdu à dessein
    end if;
  end if;
  select * into c from _journal_classement(new.objet, new.action, new.objet_id, new.acteur_id, new.details);
  new.niveau := coalesce(new.niveau, c.o_niveau);
  new.categorie := coalesce(new.categorie, c.o_categorie);
  new.pole_id := coalesce(new.pole_id, c.o_pole);
  new.personne_id := coalesce(new.personne_id, c.o_personne);
  return new;
exception when others then
  raise log '_journal_classer : %', sqlerrm;
  return new;
end $$;
drop trigger if exists aa_journal_classer on public.journal;
create trigger aa_journal_classer before insert on public.journal for each row execute function public._journal_classer();

-- 2.3 Reprise de l'existant : épurer (original gardé dans journal_masque ; U3 l'a déjà fait, rien ne bouge alors) puis classer
insert into public.journal_masque (journal_id, details_origine)
select j.id, j.details from public.journal j
 where jsonb_typeof(j.details) = 'object' and public._journal_epure(j.objet, j.details) is distinct from j.details
on conflict (journal_id) do nothing;
update public.journal j set details = public._journal_epure(j.objet, j.details)
 where jsonb_typeof(j.details) = 'object' and public._journal_epure(j.objet, j.details) is distinct from j.details;
update public.journal j set (niveau, categorie, pole_id, personne_id) =
       (select c.o_niveau, c.o_categorie, c.o_pole, c.o_personne
          from public._journal_classement(j.objet, j.action, j.objet_id, j.acteur_id, j.details) c)
 where j.niveau is null;

-- 2.4 Lecture groupée : « Awa a ajouté 5 personnes au registre » au lieu de 5 lignes.
--     SECURITY INVOKER : la politique r_journal (gouvernement ; secrétariat avec L4 ; masquage santé et salons privés) s'applique.
create or replace function public.journal_groupe(p_niveau text default 'bureau', p_categorie text default null,
                                                 p_acteur uuid default null, p_personne uuid default null, p_pole text default null,
                                                 p_du date default null, p_au date default null,
                                                 p_avant timestamptz default null, p_limite integer default 60)
returns table(debut timestamptz, fin timestamptz, acteur_id uuid, acteur_nom text, objet text, action text,
              categorie text, niveau text, pole_id text, nombre integer, ids bigint[], objet_ids text[], details jsonb)
language sql stable security invoker set search_path = public, pg_temp as $$
  with l as (
    select j.*, lag(j.le) over w as le_prec, lag(j.acteur_id) over w as a_prec, lag(j.objet) over w as o_prec, lag(j.action) over w as ac_prec
      from journal j
     where (p_niveau is null or p_niveau = 'tout' or j.niveau = p_niveau)
       and (p_categorie is null or j.categorie = p_categorie)
       and (p_acteur is null or j.acteur_id = p_acteur)
       and (p_personne is null or j.personne_id = p_personne)
       and (p_pole is null or j.pole_id = p_pole)
       and (p_du is null or j.le >= (p_du::timestamp at time zone 'Europe/Paris'))
       and (p_au is null or j.le < ((p_au + 1)::timestamp at time zone 'Europe/Paris'))
       and (p_avant is null or j.le < p_avant)
     window w as (order by j.le desc, j.id desc)
     order by j.le desc, j.id desc
     limit 2000
  ), g as (
    select l.*, sum(case when l.le_prec is null or l.acteur_id is distinct from l.a_prec or l.objet is distinct from l.o_prec
                             or l.action is distinct from l.ac_prec or l.le_prec - l.le > interval '15 minutes' then 1 else 0 end)
                  over (order by l.le desc, l.id desc) as grp
      from l
  )
  select min(g.le), max(g.le), (array_agg(g.acteur_id))[1], (array_agg(g.acteur_nom))[1], (array_agg(g.objet))[1], (array_agg(g.action))[1],
         (array_agg(g.categorie))[1], (array_agg(g.niveau))[1], (array_agg(g.pole_id))[1], count(*)::int,
         array_agg(g.id order by g.le desc), array_agg(g.objet_id order by g.le desc), (array_agg(g.details order by g.le desc))[1]
    from g group by g.grp
   order by max(g.le) desc
   limit least(greatest(coalesce(p_limite, 60), 1), 300);
$$;

-- 2.5 « Résumé de la semaine » (gouvernement, secrétariat) : une quinzaine de lignes au lieu de centaines.
--     Le total encaissé n'est donné qu'à qui voit les finances (trésorier, adjoint, présidence).
create or replace function public.journal_resume(p_du date default null, p_au date default null)
returns table(ordre integer, rubrique text, libelle text, nombre bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare du timestamptz; au timestamptz;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  du := (coalesce(p_du, (current_date - 6))::timestamp at time zone 'Europe/Paris');
  au := ((coalesce(p_au, current_date) + 1)::timestamp at time zone 'Europe/Paris');
  return query
  with j as (select * from journal x where x.le >= du and x.le < au and _journal_ligne_visible(x.objet, x.objet_id))
  select 1, 'Membres', 'nouvelles inscriptions (charte signée)', count(*) from j where j.action = 'a signé la charte'
  union all select 2, 'Membres', 'cartes activées ou prolongées', count(*) from j where j.objet = 'profils' and j.details ? 'carte_valide_jusquau'
  union all select 3, 'Membres', 'cartes suspendues ou passées à un autre statut', count(*) from j where j.objet = 'profils' and j.details ? 'statut' and not j.details ? 'carte_valide_jusquau'
  union all select 4, 'Argent', 'encaissements enregistrés', count(*) from j where j.objet = 'paiements' and j.action = 'création'
  union all select 5, 'Argent', 'total encaissé (€)', case when voit_finances() then (select coalesce(round(sum(p.montant)), 0)::bigint from paiements p
                        where p.created_at >= du and p.created_at < au and p.sens = 'encaissement') end
  union all select 6, 'Demandes', 'demandes déposées', count(*) from j where j.objet = 'demandes' and j.action = 'création'
  union all select 7, 'Demandes', 'demandes confiées à un référent', count(*) from j where j.objet = 'demandes' and (j.details ? 'referent_id' or j.action = 'attribution_referent')
  union all select 8, 'Demandes', 'demandes réglées ou fermées', count(*) from j where j.objet = 'demandes' and j.details->>'statut' in ('resolue','close')
  union all select 9, 'Demandes', 'demandes réorientées', count(*) from j where j.objet = 'demandes' and j.action = 'reorientation'
  union all select 10, 'Activités', 'inscriptions aux activités', count(*) from j where j.objet = 'inscriptions' and j.action = 'création'
  union all select 11, 'Activités', 'entrées pointées', count(*) from j where j.objet = 'inscriptions' and j.details ? 'pointe_le'
  union all select 12, 'Activités', 'activités créées ou modifiées', count(*) from j where j.objet = 'evenements'
  union all select 13, 'Communication', 'annonces écrites, publiées ou retirées', count(*) from j where j.objet = 'publications'
  union all select 14, 'Organisation', 'changements dans les pôles, les rôles et les accès', count(*) from j where j.categorie = 'organisation'
  union all select 15, 'Familles', 'fiches du registre mises à jour (personnes différentes)', count(distinct j.objet_id) from j where j.categorie = 'familles'
  union all select 16, 'Réglages', 'réglages ou tarifs modifiés', count(*) from j where j.categorie = 'reglages'
  union all select (20 + row_number() over (order by count(*) desc))::int, 'Qui a agi', coalesce(min(j.acteur_nom), 'Système'), count(*)
              from j where j.niveau = 'bureau' and j.acteur_id is not null group by j.acteur_id
  order by 1;
end $$;

-- 2.6 Archive des comptages (les lignes effacées par le ménage, D15, restent comptées par mois)
create table if not exists public.journal_archive (
  mois date not null, niveau text not null, categorie text not null, objet text not null, action text not null,
  nombre integer not null, primary key (mois, niveau, categorie, objet, action));
alter table public.journal_archive enable row level security;
drop policy if exists r_journal_archive on public.journal_archive;
create policy r_journal_archive on public.journal_archive for select using (est_gouvernement());
revoke all on public.journal_archive from anon, authenticated;
grant select on public.journal_archive to authenticated;

-- Purge d'un niveau du journal plus ancien que p_mois (archive des comptages d'abord). Appelée par le ménage.
create or replace function public._purger_journal(p_niveau text, p_mois integer, p_appliquer boolean) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare limite timestamptz := now() - make_interval(months => greatest(coalesce(p_mois, 13), 6)); n int;
begin
  select count(*) into n from journal where niveau = p_niveau and le < limite;
  if not p_appliquer or n = 0 then return n; end if;
  insert into journal_archive (mois, niveau, categorie, objet, action, nombre)
  select date_trunc('month', le)::date, niveau, coalesce(categorie, 'autre'), coalesce(objet, '-'), coalesce(action, '-'), count(*)
    from journal where niveau = p_niveau and le < limite group by 1, 2, 3, 4, 5
  on conflict (mois, niveau, categorie, objet, action) do update set nombre = journal_archive.nombre + excluded.nombre;
  delete from journal_masque where journal_id in (select id from journal where niveau = p_niveau and le < limite);
  delete from journal where niveau = p_niveau and le < limite;
  return n;
end $$;

-- Gardée pour l'essai à la main (rapport source) : journal technique seulement
create or replace function public.purger_journal_technique(p_mois integer default 13, p_appliquer boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return jsonb_build_object('essai', not coalesce(p_appliquer, false), 'lignes', _purger_journal('technique', p_mois, coalesce(p_appliquer, false)),
                            'avant', now() - make_interval(months => greatest(coalesce(p_mois, 13), 6)));
end $$;

-- =====================================================================================================
-- 3. DONNÉES PERSONNELLES
-- =====================================================================================================

alter table public.demande_pieces add column if not exists fichier_efface_le timestamptz;   -- le chemin reste (contraintes), le fichier n'existe plus

-- 3.1 « Mes données » (Moi › Mes données) : tout ce que la maison garde sur moi, en un appel (écran + fichier).
--     Une seule fonction mes_donnees : celle-ci (C.0). L9 retire la sienne de v8_gouvernance.sql.
--     D20 : les notes et rapports de l'équipe sont COMPTÉS ici et communiqués sur demande, après relecture.
create or replace function public.mes_donnees() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); p profils; ma_fiche uuid; res jsonb; extra jsonb;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  select * into p from profils where id = moi;
  select id into ma_fiche from personnes where profil_id = moi limit 1;
  res := jsonb_build_object(
    'exporte_le', now(),
    'responsable', 'Diémé Kunda, organisation familiale (association loi 1901, RNA W952016533) — contactdiemekunda@gmail.com',
    'compte', (to_jsonb(p) - array['charte_signature','carte_jeton','saisie_aidee_par','foyer_parent_id'])
              || jsonb_build_object('charte_signee', p.charte_signee_le is not null,
                                    'compte_cree_par_un_proche', p.foyer_parent_id is not null,
                                    'fiche_saisie_avec_aide', p.saisie_aidee_par is not null),
    'consentements', jsonb_build_object('donnees', p.consentement_rgpd, 'repertoire', p.visible_annuaire, 'telephone_visible', p.telephone_visible,
                                        'photos', p.consentement_image, 'nouvelles_par_email', p.consentement_nouvelles,
                                        'partage_poles_depuis', p.consentement_poles_le),
    'personnes_que_je_gere', coalesce((select jsonb_agg(to_jsonb(x) - array['photo_path','notes'] order by x.created_at)
                                         from personnes x where (x.cree_par = moi or x.profil_id = moi) and not coalesce(x.efface, false)), '[]'::jsonb),
    'foyers', coalesce((select jsonb_agg(jsonb_build_object('foyer', fm.foyer_id, 'personne', fm.personne_id, 'role', fm.role))
                          from foyer_membres fm where fm.foyer_id in (select foyer_id from foyer_membres where personne_id = ma_fiche)), '[]'::jsonb),
    'demandes', coalesce((select jsonb_agg(jsonb_build_object(
                   'numero', d.numero, 'service', d.service_id, 'objet', d.objet, 'description', d.description, 'statut', d.statut,
                   'deposee_le', d.created_at, 'mise_a_jour_le', d.updated_at,
                   'messages', coalesce((select jsonb_agg(jsonb_build_object('le', m.created_at, 'de_moi', m.auteur_id = moi, 'texte', m.contenu) order by m.created_at)
                                           from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)), '[]'::jsonb),
                   'documents_envoyes', coalesce((select jsonb_agg(jsonb_build_object('nom', pc.nom_fichier, 'le', pc.created_at, 'etat', pc.etat))
                                                    from demande_pieces pc where pc.demande_id = d.id and pc.chemin is not null and pc.fichier_efface_le is null), '[]'::jsonb))
                   order by d.created_at) from demandes d where d.auteur_id = moi), '[]'::jsonb),
    'notes_de_l_equipe', jsonb_build_object(
        'nombre', (select count(*) from notes_personne n where n.personne_id = ma_fiche)
                  + (select count(*) from rapports_suivi r where r.personne_id = ma_fiche),
        'explication', 'Les notes et rapports de suivi écrits par l’équipe vous sont communiqués sur demande (« Demander une copie complète »), après relecture par le secrétariat, pour protéger les autres personnes qui y sont citées.'),
    'inscriptions', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'date', e.debut, 'personnes', i.nb_personnes,
                                                                  'entree_pointee', i.pointe_le is not null, 'annulee_le', i.annulee_le) order by e.debut desc)
                                from inscriptions i join evenements e on e.id = i.evenement_id where i.profil_id = moi), '[]'::jsonb),
    'presences', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'seance', pr.seance, 'present', pr.present) order by pr.seance)
                             from presences pr join inscriptions i on i.id = pr.inscription_id join evenements e on e.id = pr.evenement_id
                            where i.profil_id = moi), '[]'::jsonb),
    'accompagnements', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'statut', a.statut))
                                   from accompagnements a join evenements e on e.id = a.evenement_id where a.profil_id = moi), '[]'::jsonb),
    'paiements', coalesce((select jsonb_agg(jsonb_build_object('recu', x.numero_recu, 'objet', x.objet, 'montant', x.montant, 'moyen', x.moyen,
                                                               'sens', x.sens, 'le', x.created_at) order by x.created_at desc)
                             from paiements x where x.profil_id = moi), '[]'::jsonb),
    'fonds_avenir', coalesce((select jsonb_agg(jsonb_build_object('numero', a.numero, 'statut', a.statut))
                                from dossiers_avenir a where a.profil_id = moi), '[]'::jsonb),
    'appareils_notifications', coalesce((select jsonb_agg(jsonb_build_object('appareil', a.appareil, 'depuis', a.created_at, 'dernier_envoi', a.dernier_envoi))
                                           from abonnements_push a where a.profil_id = moi), '[]'::jsonb),
    'notifications_gardees', (select count(*) from notifications n where n.profil_id = moi),
    'reglages_notifications', (select to_jsonb(r) - 'jeton_desabonnement' from reglages_notif r where r.profil_id = moi),
    -- Durées décidées par le président (D15, 27/12)
    'durees_de_conservation', jsonb_build_object(
       'compte', 'tant que vous êtes membre, puis anonymisé 3 ans après votre dernière connexion (nous vous prévenons 3 mois avant)',
       'demandes', 'visibles 2 ans après leur clôture, puis le contenu est effacé (seuls restent le service et les dates)',
       'documents_envoyes', 'effacés 6 mois après la clôture de la demande',
       'inscriptions', 'téléphone, e-mail des visiteurs, contact d’urgence et remarque effacés 3 mois après l’activité',
       'notifications', 'effacées 90 jours après lecture, 1 an au plus',
       'paiements', 'reçus gardés 10 ans (obligation comptable)',
       'journal', 'aucune valeur personnelle ; journal technique 13 mois, journal du bureau 5 ans ; originaux mis à part 3 ans'));
  -- Compléments selon les lots appliqués (L4 cas limites, L9 gouvernance) : une seule fonction mes_donnees, la plus complète
  if to_regclass('public.demandes_suppression_compte') is not null then
    execute 'select to_jsonb(s) - ''traite_par'' from demandes_suppression_compte s where s.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('suppression_du_compte', extra);
  end if;
  if to_regclass('public.blocages') is not null then
    execute 'select count(*) from blocages b where b.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('membres_bloques', extra);
  end if;
  if to_regclass('public.demandes_rgpd') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(r) - ''traitee_par''), ''[]'') from demandes_rgpd r where r.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('demandes_sur_mes_donnees', extra);
  end if;
  if to_regclass('public.qualites_membre') is not null then
    execute 'select to_jsonb(q) from qualites_membre q where q.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('qualite', extra);
  end if;
  if to_regclass('public.ag_presences') is not null and to_regclass('public.assemblees') is not null then
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''assemblee'', a.titre, ''date'', a.date_ag)), ''[]'') from assemblees a
              where exists (select 1 from ag_presences x where x.assemblee_id = a.id and x.profil_id = $1)' into extra using moi;
    res := res || jsonb_build_object('assemblees', extra);
  end if;
  -- Intégration L2b : besoins déclarés et rendez-vous avec l'avocate (sans aucun détail d'affaire : il n'y en a pas en base)
  if to_regprocedure('public.mes_besoins()') is not null then
    execute 'select public.mes_besoins()' into extra;
    res := res || jsonb_build_object('besoins_declares', extra);
  end if;
  if to_regprocedure('public.mes_demandes_avocate()') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(x) - ''id''), ''[]'') from public.mes_demandes_avocate() x' into extra;
    res := res || jsonb_build_object('rendez_vous_avocate', extra);
  end if;
  return res;
exception when undefined_column or undefined_table then
  -- un lot postérieur a changé une table : on rend au moins l'essentiel plutôt qu'une erreur
  raise log 'mes_donnees : %', sqlerrm;
  return coalesce(res, jsonb_build_object('exporte_le', now(), 'compte', to_jsonb(p) - array['charte_signature','carte_jeton']));
end $$;

-- 3.2 Comptes inactifs (D17 : avertissement à 33 mois, anonymisation à 36). PRÉPARÉ, NON PLANIFIÉ (voir § 4).
create table if not exists public.inactifs_prevenus (
  profil_id uuid primary key references public.profils(id) on delete cascade,
  prevenu_le timestamptz not null default now());
alter table public.inactifs_prevenus enable row level security;
drop policy if exists r_inactifs_prevenus on public.inactifs_prevenus;
create policy r_inactifs_prevenus on public.inactifs_prevenus for select using (est_gouvernement() or est_secretariat());
revoke all on public.inactifs_prevenus from anon, authenticated;
grant select on public.inactifs_prevenus to authenticated;

-- motif qui empêche l'anonymisation automatique (null = rien n'empêche)
create or replace function public._blocage_inactif(p uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when exists (select 1 from dossiers_avenir a where a.profil_id = p and a.statut in ('verse','en_remboursement','mediation')) then 'prêt en cours'
              when exists (select 1 from demandes d where d.auteur_id = p and d.statut not in ('resolue','close')) then 'demande ouverte'
              when exists (select 1 from profils x where x.id = p and x.carte_valide_jusquau >= current_date) then 'carte encore valable'
              when exists (select 1 from profils x where x.id = p and (x.role <> 'membre' or x.fonction_bureau is not null))
                or exists (select 1 from pole_membres m where m.profil_id = p) then 'membre de l’équipe' end;
$$;

create or replace function public.comptes_inactifs(p_mois integer default 33)
returns table(profil_id uuid, numero_membre text, derniere_connexion timestamptz, carte text, prevenu_le timestamptz, blocage text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_secretariat() or est_gouvernement()) then raise exception 'Réservé au bureau.'; end if;
  return query
    select p.id, p.numero_membre::text, u.last_sign_in_at, p.statut::text, ip.prevenu_le, _blocage_inactif(p.id)
      from profils p join auth.users u on u.id = p.id left join inactifs_prevenus ip on ip.profil_id = p.id
     where coalesce(u.last_sign_in_at, p.created_at) < now() - make_interval(months => greatest(coalesce(p_mois, 33), 12))
       and not (p.prenom = 'Ancien' and p.nom = 'membre')
     order by u.last_sign_in_at nulls first;
end $$;

create or replace function public.prevenir_inactifs() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0; r record;
begin
  for r in select p.id from profils p join auth.users u on u.id = p.id
            where coalesce(u.last_sign_in_at, p.created_at) < now() - interval '33 months'
              and not (p.prenom = 'Ancien' and p.nom = 'membre')
              and not exists (select 1 from inactifs_prevenus ip where ip.profil_id = p.id
                                and ip.prevenu_le > coalesce(u.last_sign_in_at, p.created_at)) loop
    perform notifier(array[r.id], 'compte.inactif', 'Votre compte Diémé Kunda va être anonymisé',
      'Sans connexion de votre part d’ici 3 mois, votre compte sera anonymisé. Connectez-vous simplement pour le garder.',
      '/espace', 'inactif:' || r.id || ':' || to_char(now(), 'YYYY-MM'), 1::smallint, false);
    insert into inactifs_prevenus (profil_id, prevenu_le) values (r.id, now())
    on conflict (profil_id) do update set prevenu_le = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- Anonymisation des comptes inactifs depuis 36 mois, prévenus depuis 85 jours au moins, sans blocage.
-- Essai par défaut : rend la liste. Réel : passe par effacer_compte (L4, seul moteur d'effacement, C.0).
-- ⚠ L4 doit accepter cet appel système (voir V8-L3-NOTES.md « À intégrer par le propriétaire ») ; tant que ce
-- n'est pas fait, le mode réel s'arrête proprement à la première erreur et le dit.
create or replace function public.anonymiser_inactifs(p_appliquer boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; liste jsonb := '[]'; n int := 0; err text;
begin
  for r in select p.id, p.numero_membre from profils p join auth.users u on u.id = p.id join inactifs_prevenus ip on ip.profil_id = p.id
            where coalesce(u.last_sign_in_at, p.created_at) < now() - interval '36 months'
              and ip.prevenu_le <= now() - interval '85 days'
              and ip.prevenu_le > coalesce(u.last_sign_in_at, p.created_at)
              and not (p.prenom = 'Ancien' and p.nom = 'membre')
              and _blocage_inactif(p.id) is null loop
    liste := liste || jsonb_build_array(r.numero_membre);
    if p_appliquer then
      if to_regprocedure('public.effacer_compte(uuid,text)') is null then err := 'effacer_compte absente (lot L4)'; exit; end if;
      begin
        perform set_config('dk.effacement_inactif', '1', true);
        perform effacer_compte(r.id, 'Compte inactif depuis 36 mois, prévenu 3 mois avant (anonymisation automatique)');
        n := n + 1;
      exception when others then err := sqlerrm; exit;
      end;
    end if;
  end loop;
  perform set_config('dk.effacement_inactif', '0', true);
  return jsonb_build_object('applique', p_appliquer, 'comptes', liste, 'anonymises', n, 'erreur', err);
end $$;

-- 3.3 Fichiers à effacer du stockage (la base ne peut pas effacer un fichier : storage.protect_objects_delete).
--     Lu par la route /api/menage avec la clé de service, qui efface puis rappelle fichiers_effaces().
create or replace function public.fichiers_a_effacer() returns table(bucket text, chemin text, raison text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'pieces', pc.chemin, 'demande close depuis plus de 6 mois'
    from demande_pieces pc join demandes d on d.id = pc.demande_id
   where pc.chemin is not null and pc.fichier_efface_le is null and d.statut in ('resolue','close') and d.updated_at < now() - interval '6 months'
  union all
  select o.bucket_id, o.name, 'photo qui n’appartient plus à aucune fiche'
    from storage.objects o
   where o.bucket_id = 'photos' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from personnes p where p.photo_path = o.name or p.photo_path = 'photos/' || o.name)
  union all
  select o.bucket_id, o.name, 'document d’une demande supprimée'
    from storage.objects o
   where o.bucket_id = 'pieces' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from demande_pieces pc where pc.chemin = o.name);
$$;

create or replace function public.fichiers_effaces(p_chemins text[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  update demande_pieces set fichier_efface_le = now() where chemin = any(p_chemins) and fichier_efface_le is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- 3.4 Ménage (D15, D32). Seul exécutant de la conservation (C.0) ; retention_apercu (L9) reste en lecture.
--     p_appliquer = false : compte seulement (essai à blanc). Chaque étape a son réglage (« oui » = décidé, D15).
--     La tâche quotidienne lit reglages.menage_mode : « essai » (défaut, un mois, D32) puis « reel ».
insert into public.reglages (cle, valeur, libelle) values
  ('menage_mode', 'essai', 'Ménage des données : « essai » (compte seulement) ou « reel » (efface). Passer à « reel » après un mois d’essai (D32).'),
  ('menage_visiteurs', 'oui', 'Ménage : contacts des visiteurs, contact d’urgence et remarque effacés 3 mois après l’activité (D15)'),
  ('menage_demandes', 'oui', 'Ménage : contenu des demandes effacé 2 ans après leur clôture (D15)'),
  ('menage_journal_masque', 'oui', 'Ménage : originaux masqués du journal effacés à 3 ans (D15)'),
  ('menage_journal', 'oui', 'Ménage : journal technique effacé à 13 mois, journal du bureau à 5 ans, comptages gardés (D15)')
on conflict (cle) do nothing;

create table if not exists public.menage_rapports (
  id bigserial primary key, le timestamptz not null default now(), mode text not null, resultat jsonb not null);
alter table public.menage_rapports enable row level security;
drop policy if exists r_menage_rapports on public.menage_rapports;
create policy r_menage_rapports on public.menage_rapports for select using (est_gouvernement());
revoke all on public.menage_rapports from anon, authenticated;
grant select on public.menage_rapports to authenticated;

create or replace function public.menage_donnees(p_appliquer boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare res jsonb := '{}'; n int; prev text; anciennes uuid[];
  f_vis boolean := coalesce((select valeur from reglages where cle = 'menage_visiteurs'), 'non') = 'oui';
  f_dem boolean := coalesce((select valeur from reglages where cle = 'menage_demandes'), 'non') = 'oui';
  f_msq boolean := coalesce((select valeur from reglages where cle = 'menage_journal_masque'), 'non') = 'oui';
  f_jnl boolean := coalesce((select valeur from reglages where cle = 'menage_journal'), 'non') = 'oui';
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  perform set_config('dk.sans_notif', '1', true);
  -- a. notifications : lues depuis 90 jours, ou vieilles d'un an ; ancienne file push : 30 jours
  select count(*) into n from notifications where (lue_le < now() - interval '90 days') or creee_le < now() - interval '1 year';
  res := res || jsonb_build_object('notifications', n);
  if p_appliquer then delete from notifications where (lue_le < now() - interval '90 days') or creee_le < now() - interval '1 year'; end if;
  select count(*) into n from notifications_push where creee_le < now() - interval '30 days';
  res := res || jsonb_build_object('ancienne_file_push', n);
  if p_appliquer then delete from notifications_push where creee_le < now() - interval '30 days'; end if;
  -- b. inscriptions : contacts des visiteurs, contact d'urgence et remarque, 3 mois après l'activité
  select count(*) into n from inscriptions i join evenements e on e.id = i.evenement_id
   where e.debut < now() - interval '3 months'
     and ((i.profil_id is null and (i.telephone is not null or i.email is not null))
          or i.contact_urgence_nom is not null or i.contact_urgence_tel is not null or i.remarque is not null);
  res := res || jsonb_build_object('inscriptions_contacts', n, 'inscriptions_actif', f_vis);
  if p_appliquer and f_vis and n > 0 then
    update inscriptions i set telephone = case when i.profil_id is null then null else i.telephone end,
           email = case when i.profil_id is null then null else i.email end,
           contact_urgence_nom = null, contact_urgence_tel = null, remarque = null
      from evenements e where e.id = i.evenement_id and e.debut < now() - interval '3 months'
       and ((i.profil_id is null and (i.telephone is not null or i.email is not null))
            or i.contact_urgence_nom is not null or i.contact_urgence_tel is not null or i.remarque is not null);
    update inscription_personnes ip set telephone = null
      from inscriptions i join evenements e on e.id = i.evenement_id
     where ip.inscription_id = i.id and e.debut < now() - interval '3 months' and ip.telephone is not null;
  end if;
  -- c. demandes closes depuis 2 ans : messages effacés, le squelette (service, pôle, dates, statut) reste
  --    (liste figée d'abord : effacer les messages met à jour la demande, donc sa date)
  select coalesce(array_agg(id), '{}') into anciennes from demandes where statut in ('resolue','close') and updated_at < now() - interval '2 years';
  select count(*) into n from demande_messages m where m.demande_id = any(anciennes);
  res := res || jsonb_build_object('messages_anciens', n, 'demandes_a_vider', (select count(*) from demandes where id = any(anciennes)
                                     and (description is not null or reponses <> '{}'::jsonb)), 'demandes_actif', f_dem);
  if p_appliquer and f_dem and cardinality(anciennes) > 0 then
    delete from demande_messages m where m.demande_id = any(anciennes);
    update demandes set description = null, reponses = '{}'::jsonb, recherche = null
     where id = any(anciennes) and (description is not null or reponses <> '{}'::jsonb);
  end if;
  -- d. originaux masqués du journal : 3 ans
  select count(*) into n from journal_masque where masque_le < now() - interval '3 years';
  res := res || jsonb_build_object('journal_masque', n, 'journal_masque_actif', f_msq);
  if p_appliquer and f_msq then delete from journal_masque where masque_le < now() - interval '3 years'; end if;
  -- e. journal technique 13 mois, journal du bureau 5 ans (comptages mensuels gardés dans journal_archive)
  res := res || jsonb_build_object('journal_technique', _purger_journal('technique', 13, p_appliquer and f_jnl),
                                   'journal_bureau', _purger_journal('bureau', 60, p_appliquer and f_jnl), 'journal_actif', f_jnl);
  -- f. fichiers du stockage : effacés par la route /api/menage (ici, le compte seulement)
  select count(*) into n from fichiers_a_effacer();
  res := res || jsonb_build_object('fichiers_a_effacer', n);
  perform set_config('dk.sans_notif', '0', true);
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return res || jsonb_build_object('applique', p_appliquer, 'le', now());
end $$;

-- Tâche quotidienne : essai ou réel selon reglages.menage_mode ; chaque passage laisse un rapport (gouvernement)
create or replace function public.menage_quotidien() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m text := coalesce((select valeur from reglages where cle = 'menage_mode'), 'essai'); r jsonb;
begin
  r := menage_donnees(m = 'reel');
  insert into menage_rapports (mode, resultat) values (case when m = 'reel' then 'reel' else 'essai' end, r);
  delete from menage_rapports where le < now() - interval '13 months';
  return r;
end $$;

-- Aperçu pour la présidence (écran « Ménage des données », L4) : essai à blanc maintenant + derniers rapports
create or replace function public.menage_apercu() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  return jsonb_build_object('mode', coalesce((select valeur from reglages where cle = 'menage_mode'), 'essai'),
                            'maintenant', menage_donnees(false),
                            'rapports', coalesce((select jsonb_agg(jsonb_build_object('le', x.le, 'mode', x.mode, 'resultat', x.resultat) order by x.le desc)
                                                    from (select * from menage_rapports order by le desc limit 31) x), '[]'::jsonb));
end $$;

-- Appel de la route /api/menage (fichiers du stockage). Créée maintenant, planifiée seulement quand la clé de
-- service est posée sur Vercel (voir § 4).
create or replace function public._appeler_menage() returns bigint
language plpgsql security definer set search_path = public as $$
declare s text := (select valeur from secrets_internes where cle = 'push_envoi'); rid bigint;
begin
  if s is null or not exists (select 1 from pg_extension where extname = 'pg_net') then return null; end if;
  execute $q$select net.http_post(url := 'https://diemekunda.com/api/menage', body := '{}'::jsonb,
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-dk-jeton', $1),
            timeout_milliseconds := 25000)$q$ into rid using s;
  return rid;
exception when others then
  raise log '_appeler_menage : %', sqlerrm;
  return null;
end $$;

-- =====================================================================================================
-- 4. TÂCHES PLANIFIÉES (pg_cron est en UTC : la garde « heure de Paris » gère l'heure d'été)
-- =====================================================================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('dk-resume-quotidien','dk-menage-donnees');
    perform cron.schedule('dk-resume-quotidien', '3 16,17 * * *',
      $c$select public.resumes_quotidiens() where extract(hour from now() at time zone 'Europe/Paris') = 18$c$);
    -- D32 : tous les jours, en ESSAI À BLANC tant que reglages.menage_mode vaut « essai » (rapport dans menage_rapports)
    perform cron.schedule('dk-menage-donnees', '41 2 * * *', $c$select public.menage_quotidien()$c$);
  end if;
end $$;
-- PRÉPARÉ, NON ACTIVÉ (D17, décision du 27/12 : planification préparée mais pas activée) :
--   select cron.schedule('dk-inactifs-prevenir', '13 9 1 * *', 'select public.prevenir_inactifs()');
--   select cron.schedule('dk-inactifs-anonymiser', '19 9 1 * *', 'select public.anonymiser_inactifs(true)');   -- après l'intégration L4
-- Fichiers du stockage, quand SUPABASE_SERVICE_ROLE_KEY est posée sur Vercel :
--   select cron.schedule('dk-menage-fichiers', '23 3 * * *', 'select public._appeler_menage()');
-- Passage du ménage en réel, après un mois d'essai (D32) :
--   update public.reglages set valeur = 'reel' where cle = 'menage_mode';

-- =====================================================================================================
-- 5. DROITS D'EXÉCUTION. En production, toute fonction créée reçoit EXECUTE pour anon et authenticated
--    (privilèges par défaut de Supabase) : on les retire partout, puis on rouvre le strict nécessaire.
-- =====================================================================================================
revoke all on function public._dk_maintenant(), public._categorie_notif(text, text), public._notif_est_urgente(text, smallint, text),
  public._notif_defaut(text, text, uuid), public._fin_heures_calmes(timestamptz, smallint, smallint, text), public._fuseau_de(uuid),
  public._notif_trier(), public._libelle_compte(text, text, int), public._preparer_envois(), public.resumes_quotidiens(),
  public._reglages_notif_de(uuid), public._notif_reglages_auto(), public._appeler_notifier(), public._journal_epure(text, jsonb),
  public._journal_classement(text, text, text, uuid, jsonb), public._journal_classer(), public._purger_journal(text, integer, boolean),
  public.purger_journal_technique(integer, boolean), public._blocage_inactif(uuid), public.prevenir_inactifs(),
  public.anonymiser_inactifs(boolean), public.fichiers_a_effacer(), public.fichiers_effaces(text[]), public.menage_donnees(boolean),
  public.menage_quotidien(), public._appeler_menage(),
  public.mes_reglages_notif(), public.regler_notif(text, text, boolean),
  public.regler_notif_general(boolean, boolean, smallint, smallint, smallint), public.notification_essai(), public.poser_fuseau(text),
  public.mes_donnees(), public.comptes_inactifs(integer), public.journal_resume(date, date), public.menage_apercu(),
  public.journal_groupe(text, text, uuid, uuid, text, date, date, timestamptz, integer), public.mes_notifications(integer),
  public.desabonner_email(uuid, text)
  from public, anon, authenticated;
-- Écrans connectés
grant execute on function public.mes_reglages_notif(), public.regler_notif(text, text, boolean),
  public.regler_notif_general(boolean, boolean, smallint, smallint, smallint), public.notification_essai(), public.poser_fuseau(text),
  public.mes_donnees(), public.comptes_inactifs(integer), public.journal_resume(date, date), public.menage_apercu(),
  public.journal_groupe(text, text, uuid, uuid, text, date, date, timestamptz, integer), public.mes_notifications(integer)
  to authenticated;
-- Lien de désinscription (sans connexion)
grant execute on function public.desabonner_email(uuid, text) to anon, authenticated;
-- Route /api/menage (clé de service)
grant execute on function public.fichiers_a_effacer(), public.fichiers_effaces(text[]) to service_role;
-- Tables nouvelles : aucun accès direct en dehors des lectures posées plus haut
revoke insert, update, delete, truncate, references, trigger on public.reglages_notif, public.preferences_notif, public.journal_archive,
  public.inactifs_prevenus, public.menage_rapports from anon, authenticated;
revoke all on sequence public.menage_rapports_id_seq from anon, authenticated;

commit;

-- =====================================================================================================
-- CONTRÔLES APRÈS APPLICATION (lecture, en production)
--   select jobname, schedule from cron.job order by 1;
--     → dk-menage-cron, dk-menage-donnees, dk-notifier, dk-relances, dk-resume-quotidien (et rien pour les inactifs)
--   select count(*) from journal where details ?| array['telephone','date_naissance','langues_codes'];   → 0
--   select niveau, count(*) from journal group by 1;                                                     → bureau / technique, aucun null
--   select tgname from pg_trigger where tgname in ('aa_notif_trier','zz_notif_reglages_auto','aa_journal_classer');  → 3
--   select public.menage_donnees(false);                                                                   → essai à blanc lisible
--   select oid::regprocedure, proacl from pg_proc where proname in ('mes_donnees','desabonner_email','menage_donnees','fichiers_a_effacer');
--     → mes_donnees : authenticated ; desabonner_email : anon, authenticated ; menage_donnees : ni anon ni authenticated ;
--       fichiers_a_effacer : service_role seulement
--
-- RETOUR ARRIÈRE (section par section ; rien n'est perdu : les originaux du journal sont dans journal_masque)
--   Notifications : drop trigger aa_notif_trier on notifications; drop trigger zz_notif_reglages_auto on notifications;
--     puis recréer notifications_a_envoyer, notifications_envoyees, _appeler_notifier et mes_notifications depuis
--     /root/v8L3/avant_l3.sql (définitions de production du 27/12). Les colonnes ajoutées peuvent rester.
--   Journal : drop trigger aa_journal_classer on journal; (les colonnes niveau, categorie… peuvent rester).
--   Ménage : select cron.unschedule(jobid) from cron.job where jobname in ('dk-menage-donnees','dk-resume-quotidien');
-- =====================================================================================================
