-- Notifications sur le téléphone (Web Push). Le membre active les notifications dans son espace :
-- son abonnement est gardé ici. Les notifications attendent dans une file, que le site envoie (route /api/push)
-- avec un jeton partagé (secrets_internes.push_envoi = variable PUSH_SECRET du site).
create table if not exists abonnements_push (
  endpoint text primary key,
  profil_id uuid not null references profils(id) on delete cascade,
  p256dh text not null, auth text not null,
  appareil text,
  created_at timestamptz not null default now(), dernier_envoi timestamptz
);
alter table abonnements_push enable row level security;
create table if not exists notifications_push (
  id bigint generated always as identity primary key,
  profil_id uuid not null references profils(id) on delete cascade,
  titre text not null, corps text not null, url text not null default '/espace',
  cle text,                               -- évite les doublons (ex. evenement:<id>)
  creee_le timestamptz not null default now(), envoyee_le timestamptz, echec text,
  unique (profil_id, cle)
);
alter table notifications_push enable row level security;

create or replace function enregistrer_abonnement_push(p_endpoint text, p_p256dh text, p_auth text, p_appareil text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  insert into abonnements_push (endpoint, profil_id, p256dh, auth, appareil) values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_appareil, 120))
  on conflict (endpoint) do update set profil_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, appareil = excluded.appareil;
end $$;
create or replace function retirer_abonnement_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from abonnements_push where endpoint = p_endpoint and profil_id = auth.uid();
$$;
create or replace function mes_notifications_actives() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from abonnements_push where profil_id = auth.uid();
$$;

-- Mettre une notification dans la file (seulement si la personne a un téléphone abonné)
create or replace function _notifier(p_profil uuid, p_titre text, p_corps text, p_url text, p_cle text) returns void
language sql security definer set search_path = public as $$
  insert into notifications_push (profil_id, titre, corps, url, cle)
  select p_profil, left(p_titre, 80), left(p_corps, 200), coalesce(p_url, '/espace'), p_cle
   where exists (select 1 from abonnements_push where profil_id = p_profil)
  on conflict (profil_id, cle) do nothing;
$$;

-- Sollicitation (âge d'un enfant, accompagnateurs) → notification ciblée
create or replace function _push_sollicitation() returns trigger language plpgsql security definer set search_path = public as $$
declare e evenements;
begin
  select * into e from evenements where id = new.evenement_id;
  if new.raison = 'accompagner' then
    perform _notifier(new.profil_id, 'On cherche des accompagnateurs', e.titre || ', ' || to_char(e.debut at time zone 'Europe/Paris', 'DD/MM') || '. Pouvez-vous venir ?', '/espace#accompagner', 'accompagner:' || e.id);
  else
    perform _notifier(new.profil_id, 'Pour ' || array_to_string(new.pour, ', '), e.titre || ', le ' || to_char(e.debut at time zone 'Europe/Paris', 'DD/MM') || '. Inscriptions ouvertes.', '/activites/' || e.slug, 'evenement:' || e.id);
  end if;
  return new;
end $$;
drop trigger if exists push_sollicitation on sollicitations;
create trigger push_sollicitation after insert on sollicitations for each row execute function _push_sollicitation();

-- Événement publié → tout le monde abonné (ceux déjà sollicités ont déjà leur message, la clé évite le doublon)
create or replace function _push_evenement() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.statut = 'publie' and new.debut > now() and (tg_op = 'INSERT' or old.statut is distinct from 'publie') then
    insert into notifications_push (profil_id, titre, corps, url, cle)
    select distinct a.profil_id, 'Nouveau à la maison', left(new.titre || ', le ' || to_char(new.debut at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI'), 200),
           '/activites/' || new.slug, 'evenement:' || new.id
      from abonnements_push a join profils p on p.id = a.profil_id
     where p.charte_signee_le is not null
    on conflict (profil_id, cle) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists push_evenement on evenements;
-- « zz » : passe après le déclencheur des sollicitations (ordre alphabétique), pour garder le message ciblé
create trigger zz_push_evenement after insert or update of statut on evenements for each row execute function _push_evenement();

-- Côté site : lire la file et noter les envois (jeton partagé)
create or replace function push_a_envoyer(p_jeton text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_jeton is null or p_jeton <> (select valeur from secrets_internes where cle = 'push_envoi') then raise exception 'Jeton invalide'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'titre', n.titre, 'corps', n.corps, 'url', n.url,
            'abonnements', (select jsonb_agg(jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth)) from abonnements_push a where a.profil_id = n.profil_id)))
     from (select * from notifications_push where envoyee_le is null and echec is null and creee_le > now() - interval '3 days' order by id limit 200) n), '[]');
end $$;
create or replace function push_envoyes(p_jeton text, p_ids bigint[], p_expires text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_jeton is null or p_jeton <> (select valeur from secrets_internes where cle = 'push_envoi') then raise exception 'Jeton invalide'; end if;
  update notifications_push set envoyee_le = now() where id = any(p_ids);
  delete from abonnements_push where endpoint = any(coalesce(p_expires, '{}'));
end $$;
revoke all on function _notifier(uuid,text,text,text,text), push_a_envoyer(text), push_envoyes(text,bigint[],text[]) from public, authenticated;
grant execute on function push_a_envoyer(text), push_envoyes(text,bigint[],text[]) to anon, authenticated;
revoke all on function enregistrer_abonnement_push(text,text,text,text), retirer_abonnement_push(text), mes_notifications_actives() from public, anon;
grant execute on function enregistrer_abonnement_push(text,text,text,text), retirer_abonnement_push(text), mes_notifications_actives() to authenticated;
