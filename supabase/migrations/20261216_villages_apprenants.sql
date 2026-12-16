-- Villages « apprenants » : chaque village tapé par un membre entre dans la base,
-- et la base le propose ensuite à tous, même avec une faute ou sans accent.
create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Clé de comparaison : minuscules, sans accent, sans espace ni tiret ni apostrophe.
create or replace function village_cle(t text) returns text
language sql immutable parallel safe set search_path = extensions, public, pg_temp as $$
  select nullif(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))), '[^a-z0-9]', '', 'g'), '')
$$;

alter table villages add column if not exists alias text[] not null default '{}';
alter table villages add column if not exists cle text;
update villages set cle = village_cle(nom) where cle is distinct from village_cle(nom);

create or replace function _villages_cle() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.nom := btrim(regexp_replace(new.nom, '\s+', ' ', 'g'));
  -- Première lettre en majuscule si tout a été tapé en minuscules
  if new.nom = lower(new.nom) then new.nom := initcap(new.nom); end if;
  new.cle := village_cle(new.nom);
  return new;
end $$;
drop trigger if exists villages_cle on villages;
create trigger villages_cle before insert or update of nom on villages for each row execute function _villages_cle();

drop index if exists villages_nom_uidx;
create unique index if not exists villages_cle_uidx on villages (cle);
create index if not exists villages_cle_trgm on villages using gin (cle extensions.gin_trgm_ops);

-- Retrouve un village par son nom ou par un ancien nom fusionné (sans création).
create or replace function _village_existant(p_nom text) returns int
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select id from villages
   where cle = village_cle(p_nom)
      or village_cle(p_nom) = any (select village_cle(a) from unnest(alias) a)
   order by valide desc, id limit 1
$$;

-- Retrouve ou crée (proposé, à valider par le pôle Culture & Patrimoine).
create or replace function _village_pour(p_nom text, p_par uuid default null, p_commune text default null) returns int
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v int;
begin
  if village_cle(p_nom) is null or char_length(btrim(p_nom)) < 2 then return null; end if;
  v := _village_existant(p_nom);
  if v is null then
    insert into villages (nom, commune, propose_par, valide)
    values (left(btrim(p_nom), 80), nullif(left(btrim(coalesce(p_commune, '')), 80), ''), p_par, false)
    on conflict (cle) do nothing
    returning id into v;
    if v is null then v := _village_existant(p_nom); end if;
  end if;
  return v;
end $$;

create or replace function proposer_village(p_nom text, p_commune text default null) returns int
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v int;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour ajouter un village.'; end if;
  if coalesce(btrim(p_nom), '') = '' then raise exception 'Nom du village obligatoire.'; end if;
  v := _village_pour(p_nom, auth.uid(), p_commune);
  if est_gouvernement() then update villages set valide = true where id = v; end if;
  return v;
end $$;

-- Suggestions pendant la saisie : début du nom d'abord, puis noms proches (fautes, accents).
create or replace function chercher_villages(q text, n int default 8)
returns table(id int, nom text, commune text, valide boolean, familles int, proche boolean)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with k as (select village_cle(q) as c),
  base as (
    select v.id, v.nom, v.commune, v.valide,
           (select count(*)::int from profils p where p.village_id = v.id) as familles,
           (v.cle like k.c || '%' or exists (select 1 from unnest(v.alias) a where village_cle(a) like k.c || '%')) as debut,
           greatest(extensions.similarity(v.cle, k.c),
                    coalesce((select max(extensions.similarity(village_cle(a), k.c)) from unnest(v.alias) a), 0)) as sim
      from villages v, k
     where k.c is not null
  )
  select id, nom, commune, valide, familles, not debut as proche
    from base
   where debut or sim >= 0.3
   order by debut desc, valide desc, familles desc, sim desc, nom
   limit least(greatest(coalesce(n, 8), 1), 20)
$$;

-- Le texte saisi dans la fiche alimente la base des villages automatiquement.
create or replace function _profils_village() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.village is distinct from old.village then
    if village_cle(new.village) is not null and char_length(btrim(new.village)) >= 2 then
      new.village_id := _village_pour(new.village, new.id);
    elsif coalesce(btrim(new.village), '') = '' and tg_op = 'UPDATE' and new.village_id is not distinct from old.village_id then
      new.village_id := null;
    end if;
  end if;
  if new.village_id is not null and (tg_op = 'INSERT' or new.village_id is distinct from old.village_id) then
    select nom into new.village from villages where id = new.village_id;
  end if;
  return new;
end $$;
drop trigger if exists profils_village on profils;
create trigger profils_village before insert or update of village, village_id on profils
  for each row execute function _profils_village();

-- Back-office : liste, validation, correction, fusion des doublons.
create or replace function liste_villages()
returns table(id int, nom text, commune text, valide boolean, alias text[], familles int, personnes int, cree_le timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au bureau.'; end if;
  return query
    select v.id, v.nom, v.commune, v.valide, v.alias,
           (select count(*)::int from profils p where p.village_id = v.id),
           (select count(*)::int from personnes x where x.village_id = v.id),
           v.created_at
      from villages v order by v.valide, v.nom;
end $$;

create or replace function valider_village(p_id int, p_nom text default null, p_commune text default null) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare ancien text;
begin
  if not est_gouvernement() then raise exception 'Réservé au bureau.'; end if;
  select nom into ancien from villages where id = p_id;
  if ancien is null then raise exception 'Village introuvable.'; end if;
  update villages set valide = true,
         nom = coalesce(nullif(btrim(p_nom), ''), nom),
         commune = coalesce(nullif(btrim(p_commune), ''), commune),
         alias = case when nullif(btrim(p_nom), '') is not null and village_cle(p_nom) <> village_cle(ancien)
                      then array_append(alias, ancien) else alias end
   where id = p_id;
  update profils set village = (select nom from villages where id = p_id) where village_id = p_id;
end $$;

create or replace function fusionner_villages(p_garder int, p_retirer int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r villages;
begin
  if not est_gouvernement() then raise exception 'Réservé au bureau.'; end if;
  if p_garder = p_retirer then raise exception 'Choisissez deux villages différents.'; end if;
  select * into r from villages where id = p_retirer;
  if r.id is null or not exists (select 1 from villages where id = p_garder) then raise exception 'Village introuvable.'; end if;
  update profils set village_id = p_garder where village_id = p_retirer;
  update personnes set village_id = p_garder where village_id = p_retirer;
  delete from villages where id = p_retirer;
  update villages set alias = (select array_agg(distinct a) from unnest(alias || r.alias || array[r.nom]) a),
                      commune = coalesce(commune, r.commune)
   where id = p_garder;
end $$;

revoke all on function village_cle(text), _village_existant(text), _village_pour(text, uuid, text),
  proposer_village(text, text), chercher_villages(text, int), liste_villages(),
  valider_village(int, text, text), fusionner_villages(int, int) from public;
grant execute on function village_cle(text) to anon, authenticated;
grant execute on function chercher_villages(text, int) to anon, authenticated;
grant execute on function proposer_village(text, text), liste_villages(), valider_village(int, text, text),
  fusionner_villages(int, int) to authenticated;

-- Rattrapage : les villages déjà tapés dans les fiches entrent dans la base.
update profils set village_id = _village_pour(village, id) where coalesce(btrim(village), '') <> '' and village_id is null;
