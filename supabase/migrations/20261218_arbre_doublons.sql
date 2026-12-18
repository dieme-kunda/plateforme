-- Arbre : « Est-ce bien vous ? » à l'inscription, et fiches presque pareilles (doublons)
--  1. Un membre qui s'inscrit et qui figure déjà dans l'arbre d'un proche (fiche ajoutée à la main)
--     se reconnaît : sa fiche reprend la place de l'ancienne, avec tous ses liens (frères, sœurs, parents).
--  2. En ajoutant quelqu'un, on est prévenu qu'une fiche presque pareille existe déjà.
--     Si c'est la même personne : fusion tout de suite quand on tient les deux fiches,
--     sinon la personne qui a ajouté l'autre fiche confirme ; sans réponse, le bureau tranche.

create or replace function _annee_de(x personnes) returns int language sql immutable as $$
  select coalesce(x.annee_naissance, extract(year from x.date_naissance)::int);
$$;

-- même prénom et même nom (accents, tirets et majuscules ignorés) ; années proches (on se trompe souvent)
create or replace function _ressemble(x personnes, p_prenom text, p_nom text, p_annee int) returns boolean
language sql immutable as $$
  select _norm_nom(p_prenom) <> '' and _norm_nom(p_nom) <> ''
     and _norm_nom(x.prenom) = _norm_nom(p_prenom)
     and _norm_nom(p_nom) in (_norm_nom(x.nom), _norm_nom(x.nom_usage))
     and (p_annee is null or _annee_de(x) is null or abs(_annee_de(x) - p_annee) <= 3);
$$;

create or replace function _nom_personne(p uuid) returns text language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  select nullif(btrim(concat_ws(' ', initcap(lower(prenom)), upper(coalesce(nullif(nom_usage, ''), nom)))), '')
    from personnes where id = p;
$$;

-- ce que la fiche est pour la personne qui l'a ajoutée : « comme sa sœur »
create or replace function _vu_par_createur(x personnes) returns text language plpgsql stable security definer
set search_path to 'public', 'pg_temp' as $$
declare c uuid; f boolean := x.sexe = 'F';
begin
  select id into c from personnes where profil_id = x.cree_par;
  if c is null then return null; end if;
  if exists(select 1 from liens where de_id = x.id and vers_id = c and type = 'parent') then return case when f then 'sa mère' else 'son père' end; end if;
  if exists(select 1 from liens where de_id = c and vers_id = x.id and type = 'parent') then return case when f then 'sa fille' else 'son fils' end; end if;
  if exists(select 1 from liens where type = 'conjoint' and x.id in (de_id, vers_id) and c in (de_id, vers_id)) then return case when f then 'sa conjointe' else 'son conjoint' end; end if;
  if exists(select 1 from liens a join liens b on a.de_id = b.de_id where a.vers_id = x.id and b.vers_id = c and a.type = 'parent' and b.type = 'parent')
    then return case when f then 'sa sœur' else 'son frère' end; end if;
  return null;
end $$;

/* ---------- 1. « Est-ce bien vous ? » ---------- */
create table if not exists fiches_ecartees (
  profil_id uuid not null references profils(id) on delete cascade,
  personne_id uuid not null references personnes(id) on delete cascade,
  le timestamptz default now(),
  primary key (profil_id, personne_id));
alter table fiches_ecartees enable row level security;

create or replace function fiches_qui_me_ressemblent()
returns table(id uuid, nom text, annee int, ajoute_par text, comme text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare pr profils;
begin
  if auth.uid() is null then return; end if;
  select * into pr from profils where profils.id = auth.uid();
  if pr.id is null or est_mineur(pr.id) then return; end if;
  return query
    select x.id, _nom_personne(x.id), _annee_de(x), nom_affiche(x.cree_par), _vu_par_createur(x)
      from personnes x
     where x.profil_id is null and not x.efface and x.cree_par is distinct from auth.uid() and x.cree_par is not null
       and (_ressemble(x, pr.prenom, pr.nom, extract(year from pr.date_naissance)::int)
            or (coalesce(pr.nom_usage, '') <> '' and _ressemble(x, pr.prenom, pr.nom_usage, extract(year from pr.date_naissance)::int)))
       and not exists(select 1 from fiches_ecartees e where e.profil_id = auth.uid() and e.personne_id = x.id)
       and (pr.date_naissance is not null or _annee_de(x) is null)
     order by x.created_at
     limit 3;
end $$;

create or replace function c_est_moi(p_fiche uuid) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare moi uuid; s text; pm uuid; pf uuid; ajoute uuid;
begin
  perform _exiger_membre_adulte();
  if not exists(select 1 from fiches_qui_me_ressemblent() f where f.id = p_fiche) then
    raise exception 'Cette fiche ne correspond pas à votre nom ou à votre date de naissance.';
  end if;
  select cree_par into ajoute from personnes where id = p_fiche;
  moi := _ma_personne_assuree();
  -- mes parents saisis à la main et ceux de la fiche : un seul père, une seule mère
  foreach s in array array['M','F'] loop
    select l.de_id into pm from liens l join personnes x on x.id = l.de_id where l.vers_id = moi and l.type = 'parent' and x.sexe = s limit 1;
    select l.de_id into pf from liens l join personnes x on x.id = l.de_id where l.vers_id = p_fiche and l.type = 'parent' and x.sexe = s limit 1;
    if pm is not null and pf is not null and pm <> pf then
      if (select profil_id from personnes where id = pm) is not null then perform _fusionner(pm, pf);
      else perform _fusionner(pf, pm); end if;
    end if;
    pm := null; pf := null;
  end loop;
  perform _fusionner(moi, p_fiche);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'c_est_moi', 'personne', moi::text,
          jsonb_build_object('fiche_ajoutee_par', nom_affiche(ajoute)));
  return 'relie';
end $$;

create or replace function pas_moi(p_fiche uuid) returns void
language sql security definer set search_path to 'public', 'pg_temp' as $$
  insert into fiches_ecartees (profil_id, personne_id) values (auth.uid(), p_fiche) on conflict do nothing;
$$;

/* ---------- 2. Fiches presque pareilles ---------- */
create or replace function doublons_probables(p_prenom text, p_nom text, p_annee int default null, p_sauf uuid default null)
returns table(id uuid, nom text, annee int, ajoute_par text, comme text, membre boolean, a_moi boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  perform _exiger_membre_adulte();
  return query
    select x.id, _nom_personne(x.id), _annee_de(x),
           case when x.cree_par = auth.uid() then null else nom_affiche(x.cree_par) end,
           _vu_par_createur(x), x.profil_id is not null, gere_personne(x.id)
      from personnes x
     where not x.efface and x.id is distinct from p_sauf and x.id is distinct from ma_personne()
       and _ressemble(x, p_prenom, p_nom, p_annee)
     order by x.profil_id is null, x.created_at
     limit 3;
end $$;

create table if not exists propositions_fusion (
  id uuid primary key default gen_random_uuid(),
  fiche_nouvelle uuid not null references personnes(id) on delete cascade,
  fiche_existante uuid not null references personnes(id) on delete cascade,
  propose_par uuid not null references profils(id) on delete cascade,
  cible uuid references profils(id) on delete set null,   -- la personne qui a ajouté la fiche existante
  statut text not null default 'en_attente' check (statut in ('en_attente','acceptee','refusee','tranchee')),
  cree_le timestamptz not null default now(),
  repondu_le timestamptz,
  unique (fiche_nouvelle, fiche_existante));
alter table propositions_fusion enable row level security;

create or replace function proposer_fusion(p_nouvelle uuid, p_existante uuid) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n personnes; e personnes;
begin
  perform _exiger_membre_adulte();
  select * into n from personnes where id = p_nouvelle;
  select * into e from personnes where id = p_existante;
  if n.id is null or e.id is null or n.id = e.id or not gere_personne(n.id) or n.profil_id is not null then
    raise exception 'Fiche introuvable.';
  end if;
  if not _ressemble(e, n.prenom, n.nom, _annee_de(n)) then raise exception 'Ces deux fiches ne se ressemblent pas assez.'; end if;
  -- je tiens les deux fiches, ou l'autre est celle d'un membre : on réunit tout de suite (la fiche existante reste)
  if gere_personne(e.id) and e.profil_id is null then
    perform _fusionner(e.id, n.id); return 'fusionnee';
  end if;
  insert into propositions_fusion (fiche_nouvelle, fiche_existante, propose_par, cible)
  values (n.id, e.id, auth.uid(), coalesce(e.profil_id, e.cree_par))
  on conflict (fiche_nouvelle, fiche_existante) do nothing;
  return 'proposee';
end $$;

create or replace function mes_propositions_fusion()
returns table(id uuid, sens text, nouvelle text, existante text, annee_nouvelle int, annee_existante int, par text, statut text, cree_le timestamptz)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select f.id, case when f.cible = auth.uid() then 'recue' else 'envoyee' end,
         _nom_personne(f.fiche_nouvelle), _nom_personne(f.fiche_existante),
         (select _annee_de(x) from personnes x where x.id = f.fiche_nouvelle),
         (select _annee_de(x) from personnes x where x.id = f.fiche_existante),
         nom_affiche(case when f.cible = auth.uid() then f.propose_par else f.cible end), f.statut, f.cree_le
    from propositions_fusion f
   where (f.cible = auth.uid() or f.propose_par = auth.uid())
     and (f.statut = 'en_attente' or f.repondu_le > now() - interval '15 days')
   order by f.cree_le desc;
$$;

create or replace function repondre_fusion(p_id uuid, p_accepte boolean) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare f propositions_fusion;
begin
  select * into f from propositions_fusion where id = p_id for update;
  if f.id is null or (f.cible is distinct from auth.uid() and not est_gouvernement()) then raise exception 'Proposition introuvable.'; end if;
  if f.statut <> 'en_attente' then raise exception 'Cette proposition a déjà reçu une réponse.'; end if;
  if p_accepte then
    perform _fusionner(f.fiche_existante, f.fiche_nouvelle);
    update propositions_fusion set statut = case when f.cible = auth.uid() then 'acceptee' else 'tranchee' end, repondu_le = now() where id = f.id;
    return 'fusionnee';
  end if;
  update propositions_fusion set statut = case when f.cible = auth.uid() then 'refusee' else 'tranchee' end, repondu_le = now() where id = f.id;
  return 'refusee';
end $$;

-- Bureau : propositions restées sans réponse 15 jours, et fiches presque pareilles dans tout l'arbre
create or replace function doublons_a_trancher()
returns table(proposition uuid, fiche_a uuid, nom_a text, annee_a int, ajoute_a text, fiche_b uuid, nom_b text, annee_b int, ajoute_b text, depuis timestamptz)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  return query
    select f.id, f.fiche_existante, _nom_personne(f.fiche_existante), (select _annee_de(x) from personnes x where x.id = f.fiche_existante),
           nom_affiche(f.cible), f.fiche_nouvelle, _nom_personne(f.fiche_nouvelle), (select _annee_de(x) from personnes x where x.id = f.fiche_nouvelle),
           nom_affiche(f.propose_par), f.cree_le
      from propositions_fusion f where f.statut = 'en_attente' and f.cree_le < now() - interval '15 days'
    union all
    select null::uuid, a.id, _nom_personne(a.id), _annee_de(a), nom_affiche(coalesce(a.profil_id, a.cree_par)),
           b.id, _nom_personne(b.id), _annee_de(b), nom_affiche(coalesce(b.profil_id, b.cree_par)), greatest(a.created_at, b.created_at)
      from personnes a join personnes b on a.id < b.id and _ressemble(b, a.prenom, a.nom, _annee_de(a))
     where not a.efface and not b.efface and (a.profil_id is null or b.profil_id is null)
       and not exists(select 1 from propositions_fusion f where f.statut in ('refusee','en_attente')
                        and least(f.fiche_nouvelle, f.fiche_existante) = a.id and greatest(f.fiche_nouvelle, f.fiche_existante) = b.id)
       and not exists(select 1 from fiches_ecartees e join personnes m on m.profil_id = e.profil_id where (m.id, e.personne_id) in ((a.id, b.id), (b.id, a.id)))
    order by 10;
end $$;

-- le bureau peut aussi dire « ce ne sont pas les mêmes »
create or replace function ecarter_doublon(p_a uuid, p_b uuid) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  insert into propositions_fusion (fiche_nouvelle, fiche_existante, propose_par, statut, repondu_le)
  values (greatest(p_a, p_b), least(p_a, p_b), auth.uid(), 'refusee', now())
  on conflict (fiche_nouvelle, fiche_existante) do update set statut = 'refusee', repondu_le = now();
end $$;

revoke all on function _ressemble(personnes, text, text, int), _vu_par_createur(personnes), _nom_personne(uuid) from public, anon, authenticated;
grant execute on function fiches_qui_me_ressemblent(), c_est_moi(uuid), pas_moi(uuid), doublons_probables(text, text, int, uuid),
  proposer_fusion(uuid, uuid), mes_propositions_fusion(), repondre_fusion(uuid, boolean), doublons_a_trancher(), ecarter_doublon(uuid, uuid) to authenticated;
