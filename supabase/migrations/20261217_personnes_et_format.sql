-- Inscriptions : on note chaque personne qui vient (prénom, nom, téléphone, lien avec la maison)
-- pour constituer la base de contacts ; chaque activité dit si elle a lieu sur place, en visio ou les deux.

-- 1. Format de l'activité
alter table evenements add column if not exists format text not null default 'sur_place';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'evenements_format_chk') then
    alter table evenements add constraint evenements_format_chk check (format in ('sur_place','visio','mixte'));
  end if;
end $$;
update evenements set format = case
    when lien_visio is not null and nullif(btrim(coalesce(lieu, '')), '') is not null and lieu !~* 'visio|en ligne' then 'mixte'
    when lien_visio is not null or lieu ~* 'visio|en ligne' then 'visio'
    else 'sur_place' end;
update evenements set lieu = null where lieu ~* '^en ligne \(visio\)$';

-- 2. Lien avec la maison et accord pour recevoir les nouvelles
alter table inscriptions add column if not exists lien_maison text;
alter table inscriptions add column if not exists contact_ok boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'inscriptions_lien_maison_chk') then
    alter table inscriptions add constraint inscriptions_lien_maison_chk check (lien_maison is null or lien_maison in ('dieme','joola','ami','autre'));
  end if;
end $$;

create table if not exists inscription_personnes (
  id uuid primary key default gen_random_uuid(),
  inscription_id uuid not null references inscriptions(id) on delete cascade,
  prenom text not null check (char_length(prenom) between 1 and 80),
  nom text check (char_length(nom) <= 80),
  telephone text check (char_length(telephone) <= 30),
  lien_maison text check (lien_maison is null or lien_maison in ('dieme','joola','ami','autre')),
  created_at timestamptz not null default now()
);
alter table inscription_personnes enable row level security;
revoke all on inscription_personnes from anon, authenticated;   -- lecture par les fonctions ci-dessous seulement

-- Écrit les accompagnants d'une inscription (remplace la liste précédente)
create or replace function _ecrire_personnes(p_inscription uuid, p_personnes jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0;
begin
  delete from inscription_personnes where inscription_id = p_inscription;
  if p_personnes is null or jsonb_typeof(p_personnes) <> 'array' then return 0; end if;
  if jsonb_array_length(p_personnes) > 19 then raise exception 'Vingt personnes au plus par inscription.'; end if;
  for x in select * from jsonb_array_elements(p_personnes) loop
    if nullif(btrim(coalesce(x->>'prenom', '')), '') is null then raise exception 'Indiquez le prénom de chaque personne qui vient avec vous.'; end if;
    insert into inscription_personnes (inscription_id, prenom, nom, telephone, lien_maison)
    values (p_inscription, left(btrim(x->>'prenom'), 80), left(nullif(btrim(coalesce(x->>'nom', '')), ''), 80),
            left(nullif(btrim(coalesce(x->>'telephone', '')), ''), 30),
            case when x->>'lien' in ('dieme','joola','ami','autre') then x->>'lien' end);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Inscription d'un visiteur (sans compte) avec les personnes qui l'accompagnent
create or replace function inscrire_evenement_complet(ev_slug text, p_nom text, p_tel text, p_email text, p_lien text, p_contact_ok boolean, p_personnes jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare code text; ins inscriptions; n int := coalesce(jsonb_array_length(case when jsonb_typeof(p_personnes) = 'array' then p_personnes end), 0);
begin
  code := inscrire_evenement(ev_slug, p_nom, p_tel, p_email, 1 + n);
  select i.* into ins from inscriptions i join evenements e on e.id = i.evenement_id where e.slug = ev_slug and i.code = code;
  if ins.id is null then return code; end if;
  update inscriptions set lien_maison = case when p_lien in ('dieme','joola','ami','autre') then p_lien end,
         contact_ok = coalesce(p_contact_ok, false) where id = ins.id;
  if ins.profil_id is null or ins.profil_id = auth.uid() then perform _ecrire_personnes(ins.id, p_personnes); end if;
  return code;
end $$;

-- Inscription d'un membre connecté avec les personnes qui l'accompagnent
create or replace function inscrire_activite_complet(p_evenement uuid, p_personnes jsonb, p_contact_ok boolean,
    p_urgence_nom text default null, p_urgence_tel text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; ins inscriptions; n int := coalesce(jsonb_array_length(case when jsonb_typeof(p_personnes) = 'array' then p_personnes end), 0);
begin
  r := inscrire_activite(p_evenement, 1 + n, p_urgence_nom, p_urgence_tel, null);
  select * into ins from inscriptions where evenement_id = p_evenement and profil_id = auth.uid() and annulee_le is null;
  if ins.id is not null then
    update inscriptions set contact_ok = coalesce(p_contact_ok, false), lien_maison = coalesce(lien_maison, 'dieme') where id = ins.id;
    perform _ecrire_personnes(ins.id, p_personnes);
  end if;
  return r;
end $$;

-- Les personnes inscrites à une activité (organisateurs) : l'inscrit et chacun de ses accompagnants
create or replace function personnes_inscrites(p_evenement uuid)
returns table (inscription_id uuid, prenom text, nom text, telephone text, lien_maison text, accompagnant boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query
    select p.inscription_id, p.prenom, p.nom, p.telephone, p.lien_maison, true
      from inscription_personnes p join inscriptions i on i.id = p.inscription_id
     where i.evenement_id = p_evenement and i.annulee_le is null
     order by p.created_at;
end $$;

-- La base de contacts : toutes les personnes qui ont accepté de recevoir les nouvelles de la maison
create or replace function contacts_maison()
returns table (prenom text, nom text, telephone text, email text, lien_maison text, membre boolean, activite text, le timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (est_gouvernement() or dirige_le_pole('communication')) then raise exception 'Réservé au gouvernement et au pôle Communication.'; end if;
  return query
    select split_part(i.nom, ' ', 1), nullif(substr(i.nom, length(split_part(i.nom, ' ', 1)) + 2), ''), i.telephone, i.email,
           i.lien_maison, i.profil_id is not null, e.titre, i.created_at
      from inscriptions i join evenements e on e.id = i.evenement_id
     where i.contact_ok and i.annulee_le is null
    union all
    select p.prenom, p.nom, p.telephone, null, p.lien_maison, false, e.titre, p.created_at
      from inscription_personnes p join inscriptions i on i.id = p.inscription_id join evenements e on e.id = i.evenement_id
     where i.contact_ok and i.annulee_le is null
    order by 8 desc;
end $$;

revoke all on function _ecrire_personnes(uuid, jsonb) from public, anon, authenticated;
revoke all on function inscrire_evenement_complet(text, text, text, text, text, boolean, jsonb) from public;
grant execute on function inscrire_evenement_complet(text, text, text, text, text, boolean, jsonb) to anon, authenticated;
revoke all on function inscrire_activite_complet(uuid, jsonb, boolean, text, text), personnes_inscrites(uuid), contacts_maison() from public, anon;
grant execute on function inscrire_activite_complet(uuid, jsonb, boolean, text, text), personnes_inscrites(uuid), contacts_maison() to authenticated;
