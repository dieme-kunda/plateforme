-- =====================================================================================
-- V8 · Lot L0 « Socle front » — fiabilité S8 (surveillance), repris de v8_fiabilite.sql § S8.
--   a) erreurs_client + signaler_erreur_client() : l'écran « Un souci d'affichage » (app/error.tsx,
--      app/global-error.tsx) envoie la page et le message technique, nettoyés (ni e-mail, ni numéro,
--      ni identifiant, ni paramètre d'adresse). Anonymes et membres. 300 par heure au plus pour tout le site.
--   b) etat_sante() : l'état du site pour le gouvernement (panneau « État du site », lot suivant).
--   c) alerter_sante() : une notification par jour au plus aux administrateurs si quelque chose cloche.
--      AUCUNE tâche planifiée n'est créée ici (décision : ne pas planifier dans L0). La ligne
--      cron.schedule est en commentaire à la fin, à lancer par l'intégrateur quand c'est décidé.
-- Rejouable (passé deux fois de suite sans erreur). Une transaction. Rien n'est effacé ni modifié
-- dans les tables existantes. Compatible avec v8_fiabilite.sql (mêmes définitions, S8 peut y être rejoué).
-- Différences avec v8_fiabilite.sql § S8 : entrées tronquées avant nettoyage (pas d'expression régulière
-- sur un texte énorme), ménage des erreurs de plus de 30 jours fait au fil de l'eau (sans tâche planifiée),
-- pas de cron.schedule.
-- =====================================================================================
begin;

-- -------------------------------------------------------------------------------------
-- a) Erreurs des téléphones. Table fermée : aucune politique, aucun droit direct ; lecture par etat_sante().
-- -------------------------------------------------------------------------------------
create table if not exists public.erreurs_client (
  id bigserial primary key,
  le timestamptz not null default now(),
  page text,
  message text,
  version text,
  connecte boolean not null default false
);
alter table public.erreurs_client enable row level security;
revoke all on public.erreurs_client from anon, authenticated;
revoke all on sequence public.erreurs_client_id_seq from anon, authenticated;
create index if not exists erreurs_client_le_idx on public.erreurs_client (le desc);
comment on table public.erreurs_client is 'Erreurs d''affichage remontées par les téléphones (app/error.tsx), nettoyées, gardées 30 jours. Lecture : etat_sante().';

create or replace function public.signaler_erreur_client(p_page text, p_message text, p_version text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare nettoye text; page text;
begin
  if (select count(*) from erreurs_client where le > now() - interval '1 hour') >= 300 then return; end if;
  -- Ménage au fil de l'eau (environ un appel sur cinquante) : rien au-delà de 30 jours
  if random() < 0.02 then delete from erreurs_client where le < now() - interval '30 days'; end if;
  nettoye := left(coalesce(p_message, ''), 1000);
  nettoye := regexp_replace(nettoye, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[e-mail]', 'g');
  nettoye := regexp_replace(nettoye, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '[id]', 'g');
  nettoye := regexp_replace(nettoye, '\+?[0-9][0-9 .-]{7,}[0-9]', '[numéro]', 'g');
  page := regexp_replace(left(coalesce(p_page, ''), 400), '[?#].*$', '');
  page := regexp_replace(page, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '[id]', 'g');
  insert into erreurs_client (page, message, version, connecte)
  values (left(page, 200), left(nettoye, 300), left(coalesce(p_version, ''), 60), auth.uid() is not null);
end $$;
revoke all on function public.signaler_erreur_client(text, text, text) from public;
grant execute on function public.signaler_erreur_client(text, text, text) to anon, authenticated;

-- -------------------------------------------------------------------------------------
-- b) État du site, pour le gouvernement : file des notifications, e-mails, tâches planifiées, appels
--    du site, erreurs des téléphones, taille de la base et du stockage, inscriptions sans compte de la
--    dernière heure. Si une extension manque, la partie vaut null au lieu de faire échouer l'écran.
-- -------------------------------------------------------------------------------------
create or replace function public.etat_sante()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare res jsonb := '{}'::jsonb; x jsonb;
begin
  if not est_gouvernement() then raise exception 'Réservé au bureau.' using errcode = '42501'; end if;

  res := res || jsonb_build_object('le', now());
  res := res || jsonb_build_object('notifications', jsonb_build_object(
    'en_attente_plus_10_min', (select count(*) from notifications where push_le is null and creee_le < now() - interval '10 minutes'),
    'envoyees_24h', (select count(*) from notifications where push_etat = 'envoye' and push_le > now() - interval '24 hours'),
    'sans_appareil_24h', (select count(*) from notifications where push_etat = 'sans_appareil' and push_le > now() - interval '24 hours'),
    'email_sans_fournisseur_24h', (select count(*) from notifications where email_etat = 'pas_de_fournisseur' and creee_le > now() - interval '24 hours'),
    'email_echec_24h', (select count(*) from notifications where email_etat = 'echec' and creee_le > now() - interval '24 hours')));

  begin
    execute $q$select coalesce(jsonb_agg(jsonb_build_object('tache', j.jobname, 'active', j.active,
              'dernier', (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid),
              'echecs_24h', (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.status <> 'succeeded' and d.start_time > now() - interval '24 hours'))
              order by j.jobid), '[]'::jsonb) from cron.job j$q$ into x;
    res := res || jsonb_build_object('taches_planifiees', x);
  exception when others then res := res || jsonb_build_object('taches_planifiees', null);
  end;

  begin
    execute $q$select jsonb_build_object('total_24h', count(*), 'en_erreur_24h', count(*) filter (where status_code is null or status_code >= 400))
               from net._http_response where created > now() - interval '24 hours'$q$ into x;
    res := res || jsonb_build_object('appels_du_site', x);
  exception when others then res := res || jsonb_build_object('appels_du_site', null);
  end;

  res := res || jsonb_build_object('erreurs_telephones', jsonb_build_object(
    'nb_24h', (select count(*) from erreurs_client where le > now() - interval '24 hours'),
    'principales', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select page, message, count(*) as nb, max(le) as dernier from erreurs_client
         where le > now() - interval '24 hours' group by page, message order by count(*) desc limit 5) t)));

  begin
    res := res || jsonb_build_object('volumes', jsonb_build_object(
      'base_mo', round(pg_database_size(current_database()) / 1048576.0, 1),
      'base_pct_offre_gratuite', round(pg_database_size(current_database()) * 100.0 / (500 * 1048576.0), 1),
      'stockage_mo', (select round(coalesce(sum((metadata->>'size')::bigint), 0) / 1048576.0, 1) from storage.objects),
      'stockage_pct_offre_gratuite', (select round(coalesce(sum((metadata->>'size')::bigint), 0) * 100.0 / 1073741824.0, 1) from storage.objects),
      'comptes', (select count(*) from auth.users),
      'comptes_crees_24h', (select count(*) from auth.users where created_at > now() - interval '24 hours')));
  exception when others then res := res || jsonb_build_object('volumes', null);
  end;

  res := res || jsonb_build_object('inscriptions_sans_compte_derniere_heure', (
    select coalesce(jsonb_agg(jsonb_build_object('activite', e.titre, 'personnes', t.n,
             'plafond', coalesce(nullif(btrim((select valeur from reglages where cle = 'plafond_inscriptions_heure')), '')::int, 60))), '[]'::jsonb)
      from (select evenement_id, sum(nb_personnes) n from inscriptions
             where profil_id is null and created_at > now() - interval '1 hour' group by evenement_id) t
      join evenements e on e.id = t.evenement_id));
  return res;
end $$;
revoke all on function public.etat_sante() from public, anon;
grant execute on function public.etat_sante() to authenticated;

-- -------------------------------------------------------------------------------------
-- c) Alerte : une fois par jour au plus (clé « sante-AAAA-MM-JJ »), une notification aux administrateurs
--    si la file est bloquée, une tâche planifiée échoue, beaucoup d'erreurs arrivent des téléphones,
--    ou la base / le stockage dépassent 80 % de l'offre gratuite. Réservée au serveur (aucun rôle d'API).
-- -------------------------------------------------------------------------------------
create or replace function public.alerter_sante()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare msgs text[] := '{}'; n int := 0; echecs int := 0; stock bigint := 0; jour text := to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD');
begin
  if (select count(*) from notifications where push_le is null and creee_le < now() - interval '15 minutes') > 0 then
    msgs := array_append(msgs, 'des notifications attendent depuis plus de 15 minutes (envoi bloqué ?)'); end if;
  begin
    execute $q$select count(*) from cron.job_run_details where status <> 'succeeded' and start_time > now() - interval '24 hours'$q$ into echecs;
  exception when others then echecs := 0; end;
  if echecs > 0 then msgs := array_append(msgs, echecs || ' tâche(s) planifiée(s) en échec depuis hier'); end if;
  if (select count(*) from erreurs_client where le > now() - interval '24 hours') >= 50 then
    msgs := array_append(msgs, 'beaucoup d’erreurs sur les téléphones depuis hier'); end if;
  if pg_database_size(current_database()) > 0.8 * 500 * 1048576 then msgs := array_append(msgs, 'la base dépasse 80 % de l’offre gratuite'); end if;
  begin
    select coalesce(sum((metadata->>'size')::bigint), 0) into stock from storage.objects;
  exception when others then stock := 0; end;
  if stock > 0.8 * 1073741824 then msgs := array_append(msgs, 'le stockage des fichiers dépasse 80 % de l’offre gratuite'); end if;
  if cardinality(msgs) = 0 then return 0; end if;
  insert into notifications (profil_id, type, titre, corps, url, priorite, cle)
  select p.id, 'sante', 'État du site : à regarder', 'Le site signale : ' || array_to_string(msgs, ' ; ') || '.', '/admin#reglages', 1, 'sante-' || jour
    from profils p where p.role = 'admin'
  on conflict (profil_id, cle) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.alerter_sante() from public, anon, authenticated;

commit;

-- PLANIFICATION (NON FAITE PAR CE FICHIER — à lancer par l'intégrateur quand c'est décidé) :
--   chaque jour à 8 h 43 et 18 h 43, heure de Paris en hiver :
--   select cron.schedule('dk-sante', '43 7,17 * * *', 'select public.alerter_sante()');
--
-- RETOUR ARRIÈRE :
--   drop function if exists public.alerter_sante();
--   drop function if exists public.etat_sante();
--   drop function if exists public.signaler_erreur_client(text, text, text);
--   drop table if exists public.erreurs_client;   -- (seulement si l'on renonce aussi à app/error.tsx : il retombe en silence)
