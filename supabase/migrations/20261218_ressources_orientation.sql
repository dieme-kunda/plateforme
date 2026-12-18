-- Ressources et orientation : chaque pôle tient un catalogue d'organismes, droits, aides et opportunités
-- (sorties, formations gratuites, associations…). Chaque famille voit ce qui la concerne selon le profil
-- de son foyer (âges, retraite, logement, besoins). Un agent IA de veille propose de nouvelles ressources
-- chaque semaine ; le pôle valide avant que les familles les voient. Le pôle peut recommander une ressource
-- à une famille qui a donné son accord.

create table if not exists ressources (
  id uuid primary key default gen_random_uuid(),
  pole_id text not null references poles(id),
  titre text not null check (length(btrim(titre)) between 2 and 140),
  description text,
  organisme text,
  lien text,
  lieu text,
  zone text,
  cibles text[] not null default '{}',
  age_min int, age_max int,
  gratuit boolean,
  date_limite date,
  statut text not null default 'proposee' check (statut in ('proposee','validee','refusee','archivee')),
  source text not null default 'pole' check (source in ('agent','pole','membre')),
  propose_par uuid references profils(id) on delete set null,
  valide_par uuid references profils(id) on delete set null,
  valide_le timestamptz,
  motif_refus text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create unique index if not exists ressources_lien_unique on ressources (lower(btrim(lien))) where lien is not null and btrim(lien) <> '';
alter table ressources enable row level security;
drop policy if exists r_ressources on ressources;
create policy r_ressources on ressources for select to authenticated
  using ((statut = 'validee' and a_signe_charte()) or est_du_pole(pole_id) or est_gouvernement());

create table if not exists recommandations (
  id uuid primary key default gen_random_uuid(),
  ressource_id uuid not null references ressources(id) on delete cascade,
  personne_id uuid references personnes(id) on delete cascade,
  destinataire uuid not null references profils(id) on delete cascade,
  par uuid references profils(id) on delete set null,
  message text,
  vu_le timestamptz,
  created_at timestamptz not null default now(),
  unique (ressource_id, personne_id, destinataire));
alter table recommandations enable row level security;
drop policy if exists r_recommandations on recommandations;
create policy r_recommandations on recommandations for select to authenticated using (destinataire = auth.uid() or par = auth.uid() or est_gouvernement());

-- Ce que l'on sait d'une personne, traduit en « cibles » (âge, situation, logement, besoins)
create or replace function _cibles(x personnes, p_parent boolean default false) returns text[]
language sql stable as $$
  select array_remove(array[
    case when _age(x.date_naissance, x.annee_naissance) < 12 then 'enfant' end,
    case when _age(x.date_naissance, x.annee_naissance) between 12 and 15 then 'ado' end,
    case when _age(x.date_naissance, x.annee_naissance) between 16 and 25 then 'jeune' end,
    case when _age(x.date_naissance, x.annee_naissance) >= 63 then 'senior' end,
    case when x.activite = 'etudiant' then 'etudiant' end,
    case when x.activite = 'recherche_emploi' then 'recherche_emploi' end,
    case when x.activite = 'retraite' then 'retraite' end,
    case when x.logement in ('proprietaire','locataire','heberge') then x.logement end,
    case when p_parent then 'parent' end], null) || coalesce(x.besoins_codes, '{}');
$$;

-- Une ressource convient-elle à cette personne ?
create or replace function _convient(r ressources, x personnes, p_parent boolean default false) returns boolean
language sql stable as $$
  select (r.cibles && _cibles(x, p_parent) or 'tout_public' = any(r.cibles) or cardinality(r.cibles) = 0)
     and (r.age_min is null or coalesce(_age(x.date_naissance, x.annee_naissance), 200) >= r.age_min)
     and (r.age_max is null or coalesce(_age(x.date_naissance, x.annee_naissance), -1) <= r.age_max);
$$;

-- Espace membre : les ressources qui conviennent à ma famille, avec pour qui
create or replace function mes_ressources()
returns table(id uuid, pole_id text, titre text, description text, organisme text, lien text, lieu text, zone text,
              gratuit boolean, date_limite date, pour text[], recommande boolean, message text, recommande_par text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare moi uuid;
begin
  if auth.uid() is null or not a_signe_charte() then return; end if;
  moi := ma_personne();
  return query
    with famille as (
      select x as p, exists(select 1 from liens l join personnes e on e.id = l.vers_id
                          where l.de_id = x.id and l.type = 'parent' and not e.decede
                            and _age(e.date_naissance, e.annee_naissance) < 18) as est_parent
        from personnes x
       where not x.efface and not x.decede
         and (x.id = moi or gere_personne(x.id) or meme_foyer(x.id))),
    reco as (
      select rc.ressource_id, string_agg(distinct coalesce(rc.message, ''), ' ') as message,
             string_agg(distinct po.nom, ', ') as par_pole
        from recommandations rc join ressources r on r.id = rc.ressource_id join poles po on po.id = r.pole_id
       where rc.destinataire = auth.uid() group by rc.ressource_id)
    select r.id, r.pole_id, r.titre, r.description, r.organisme, r.lien, r.lieu, r.zone, r.gratuit, r.date_limite,
           case when 'tout_public' = any(r.cibles) or cardinality(r.cibles) = 0 then null
                else array(select distinct initcap(lower((f.p).prenom)) from famille f where _convient(r, f.p, f.est_parent)
                                                                          and (r.cibles && _cibles(f.p, f.est_parent))) end,
           rc.ressource_id is not null, nullif(btrim(rc.message), ''), rc.par_pole
      from ressources r left join reco rc on rc.ressource_id = r.id
     where r.statut = 'validee' and (r.date_limite is null or r.date_limite >= current_date)
       and (rc.ressource_id is not null or exists(select 1 from famille f where _convient(r, f.p, f.est_parent)))
     order by rc.ressource_id is null, r.date_limite nulls last, r.pole_id, r.titre;
end $$;

-- Proposer une ressource : un membre du pôle (validée tout de suite) ou n'importe quel membre (à valider)
create or replace function proposer_ressource(d jsonb) returns uuid
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r uuid; pole text := d->>'pole_id'; equipe boolean;
begin
  perform _exiger_membre_adulte();
  if not exists(select 1 from poles where id = pole) then raise exception 'Choisissez le pôle concerné.'; end if;
  if coalesce(btrim(d->>'titre'), '') = '' then raise exception 'Donnez un nom à cette ressource.'; end if;
  equipe := est_du_pole(pole) or est_gouvernement();
  insert into ressources (pole_id, titre, description, organisme, lien, lieu, zone, cibles, age_min, age_max, gratuit, date_limite,
                          statut, source, propose_par, valide_par, valide_le)
  values (pole, btrim(d->>'titre'), nullif(btrim(d->>'description'), ''), nullif(btrim(d->>'organisme'), ''), nullif(btrim(d->>'lien'), ''),
          nullif(btrim(d->>'lieu'), ''), nullif(btrim(d->>'zone'), ''),
          coalesce(array(select jsonb_array_elements_text(d->'cibles')), '{}'),
          nullif(d->>'age_min', '')::int, nullif(d->>'age_max', '')::int, (d->>'gratuit')::boolean, nullif(d->>'date_limite', '')::date,
          case when equipe then 'validee' else 'proposee' end, case when equipe then 'pole' else 'membre' end,
          auth.uid(), case when equipe then auth.uid() end, case when equipe then now() end)
  returning id into r;
  return r;
exception when unique_violation then raise exception 'Cette adresse est déjà dans le catalogue.';
end $$;

create or replace function modifier_ressource(p_id uuid, d jsonb) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare x ressources;
begin
  select * into x from ressources where id = p_id;
  if x.id is null or not (est_du_pole(x.pole_id) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  update ressources set
    pole_id = coalesce(nullif(d->>'pole_id', ''), pole_id),
    titre = coalesce(nullif(btrim(d->>'titre'), ''), titre),
    description = case when d ? 'description' then nullif(btrim(d->>'description'), '') else description end,
    organisme = case when d ? 'organisme' then nullif(btrim(d->>'organisme'), '') else organisme end,
    lien = case when d ? 'lien' then nullif(btrim(d->>'lien'), '') else lien end,
    lieu = case when d ? 'lieu' then nullif(btrim(d->>'lieu'), '') else lieu end,
    zone = case when d ? 'zone' then nullif(btrim(d->>'zone'), '') else zone end,
    cibles = case when d ? 'cibles' then coalesce(array(select jsonb_array_elements_text(d->'cibles')), '{}') else cibles end,
    age_min = case when d ? 'age_min' then nullif(d->>'age_min', '')::int else age_min end,
    age_max = case when d ? 'age_max' then nullif(d->>'age_max', '')::int else age_max end,
    gratuit = case when d ? 'gratuit' then (d->>'gratuit')::boolean else gratuit end,
    date_limite = case when d ? 'date_limite' then nullif(d->>'date_limite', '')::date else date_limite end,
    updated_at = now()
   where id = p_id;
end $$;

-- Valider, refuser ou archiver
create or replace function decider_ressource(p_id uuid, p_statut text, p_motif text default null) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare x ressources;
begin
  select * into x from ressources where id = p_id;
  if x.id is null or not (est_du_pole(x.pole_id) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  if p_statut not in ('validee','refusee','archivee','proposee') then raise exception 'Décision inconnue.'; end if;
  update ressources set statut = p_statut, motif_refus = case when p_statut = 'refusee' then nullif(btrim(p_motif), '') end,
         valide_par = case when p_statut = 'validee' then auth.uid() else valide_par end,
         valide_le = case when p_statut = 'validee' then now() else valide_le end, updated_at = now()
   where id = p_id;
end $$;

-- Catalogue d'un pôle (équipe), avec le nombre de personnes concernées parmi les familles qui ont donné leur accord
create or replace function ressources_pole(p_pole text)
returns table(id uuid, titre text, description text, organisme text, lien text, lieu text, zone text, cibles text[],
              age_min int, age_max int, gratuit boolean, date_limite date, statut text, source text, propose_par text,
              created_at timestamptz, concernes int, recommandees int)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not (est_du_pole(p_pole) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  return query
    select r.id, r.titre, r.description, r.organisme, r.lien, r.lieu, r.zone, r.cibles, r.age_min, r.age_max, r.gratuit, r.date_limite,
           r.statut, r.source, case when r.source = 'agent' then 'Agent de veille' else nom_affiche(r.propose_par) end, r.created_at,
           (select count(*)::int from personnes x where _personne_partageable(x) and _convient(r, x)
                                                     and (r.cibles && _cibles(x) or 'tout_public' = any(r.cibles))),
           (select count(*)::int from recommandations rc where rc.ressource_id = r.id)
      from ressources r where r.pole_id = p_pole and r.statut <> 'refusee'
     order by case r.statut when 'proposee' then 0 when 'validee' then 1 else 2 end, r.created_at desc;
end $$;

-- Personnes (familles qui ont donné leur accord) à qui une ressource conviendrait
create or replace function personnes_pour_ressource(p_ressource uuid)
returns table(personne_id uuid, nom text, age int, referent text, deja boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare r ressources;
begin
  select * into r from ressources where id = p_ressource;
  if r.id is null or not (est_du_pole(r.pole_id) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  return query
    select x.id, _nom_personne(x.id), _age(x.date_naissance, x.annee_naissance), nom_affiche(coalesce(x.profil_id, x.cree_par)),
           exists(select 1 from recommandations rc where rc.ressource_id = r.id and rc.personne_id = x.id)
      from personnes x
     where _personne_partageable(x) and _convient(r, x) and (r.cibles && _cibles(x) or 'tout_public' = any(r.cibles))
     order by 5, 2 limit 200;
end $$;

-- Recommander une ressource à une famille : elle apparaît en tête de son espace
create or replace function recommander_ressource(p_ressource uuid, p_personne uuid, p_message text default null) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r ressources; x personnes; dest uuid;
begin
  select * into r from ressources where id = p_ressource;
  if r.id is null or not (est_du_pole(r.pole_id) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  if r.statut <> 'validee' then raise exception 'Validez d’abord cette ressource.'; end if;
  select * into x from personnes where id = p_personne;
  if x.id is null or not _personne_partageable(x) then raise exception 'Cette famille n’a pas donné son accord pour être accompagnée par les pôles.'; end if;
  dest := case when x.profil_id is not null and not est_mineur(x.profil_id) then x.profil_id else x.cree_par end;
  insert into recommandations (ressource_id, personne_id, destinataire, par, message)
  values (r.id, x.id, dest, auth.uid(), nullif(left(btrim(coalesce(p_message, '')), 400), ''))
  on conflict (ressource_id, personne_id, destinataire) do update set message = excluded.message, par = excluded.par, created_at = now(), vu_le = null;
end $$;

create or replace function marquer_recommandations_vues() returns void
language sql security definer set search_path to 'public', 'pg_temp' as $$
  update recommandations set vu_le = now() where destinataire = auth.uid() and vu_le is null;
$$;

grant execute on function mes_ressources(), proposer_ressource(jsonb), modifier_ressource(uuid, jsonb), decider_ressource(uuid, text, text),
  ressources_pole(text), personnes_pour_ressource(uuid), recommander_ressource(uuid, uuid, text), marquer_recommandations_vues() to authenticated;
revoke all on function _cibles(personnes, boolean), _convient(ressources, personnes, boolean) from public, anon;

-- Le pôle Solidarité voit, pour les familles qui ont donné leur accord, les besoins d'accompagnement particulier
-- (handicap, TDAH, troubles DYS) ; les listes des pôles portent l'identifiant de la personne (pour recommander)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.vue_pole(text)'::regprocedure);
  d := replace(d, $q$jsonb_build_object('prenom', prenom,$q$, $q$jsonb_build_object('id', id, 'prenom', prenom,$q$);
  d := replace(d, $q$'au_pays', count(*) filter (where age >= 65 and pays_residence is not null and pays_residence <> 'France'))$q$,
                  $q$'au_pays', count(*) filter (where age >= 65 and pays_residence is not null and pays_residence <> 'France'),
        'handicap', count(*) filter (where 'handicap' = any(besoins_codes)))$q$);
  d := replace(d, $q$'ville', ville, 'pays', pays_residence, 'referent'$q$, $q$'ville', ville, 'pays', pays_residence, 'besoins', besoins_codes, 'referent'$q$);
  d := replace(d, $q$into lst from _fiches where age >= 65 or activite = 'retraite';$q$,
                  $q$into lst from _fiches where age >= 65 or activite = 'retraite' or 'handicap' = any(besoins_codes);$q$);
  execute d;
end $$;
