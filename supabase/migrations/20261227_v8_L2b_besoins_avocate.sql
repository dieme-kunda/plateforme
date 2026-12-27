-- =====================================================================================================
-- V8 · Lot L2b — Besoins déclarés et avocate de l'organisation (décision du président, 27/12/2026 11 h 33,
-- précisions 11 h 35 : tout vit dans le pôle Juridique ; « Inclus pour les membres » / « Prestation de l'avocate » ;
-- l'avocate est nommée dans l'espace membre : Jessica — Maître Afula, avocate au barreau de Paris).
--
-- Ordre : U → L0 → L1 → L4 → L2 → **L2b** (→ L3 → L6). Une transaction, rejouable.
--
-- Règles tenues ici :
--   • Un besoin déclaré n'est jamais montré au gouvernement ni dans le répertoire : il sert au ciblage des envois
--     (envoyer_ressource de L2) et aux pôles concernés (compte pour l'équipe, noms pour la direction du pôle).
--   • « Santé et handicap » : pôle Solidarité seulement, et seulement avec l'accord explicite de la personne.
--   • Aucune table nouvelle n'est lisible directement (RLS sans politique, aucun droit à anon ni à authenticated) :
--     tout passe par des fonctions qui vérifient qui demande.
--   • Demandes à l'avocate : AUCUN détail de l'affaire n'est demandé ni gardé (domaine, disponibilités, moyen de contact).
--     Rien de pénal. Le gouvernement ne les voit jamais. Le responsable Juridique et le président n'ont qu'un compteur.
--     Le journal ne garde que « rendez-vous demandé / accepté / clos », sans nom ni domaine.
-- =====================================================================================================
begin;

-- §0 Dépendances -----------------------------------------------------------------------------------------
do $$ begin
  if to_regprocedure('public._destinataires_ressource(ressources, jsonb)') is null
     or to_regprocedure('public._prochain_numero_dossier(timestamp with time zone)') is null then
    raise exception 'Appliquez d’abord v8_urgences, v8_L0, v8_L1, v8_L4 puis v8_L2_demandes_poles.sql.';
  end if;
end $$;

-- §1 Référentiel des besoins ---------------------------------------------------------------------------
-- Les sept choix de base + les « Autre » validés (comme les langues et les villages).
-- poles : les pôles concernés (qui peuvent cibler et voir) ; sante : réservé à Solidarité avec accord.
create table if not exists public.ref_besoins (
  code text primary key check (code ~ '^aide_[a-z0-9_]{2,50}$'),
  libelle text not null check (char_length(btrim(libelle)) between 2 and 80),
  aide text check (aide is null or char_length(aide) <= 200),
  poles text[] not null default '{}',
  sante boolean not null default false,
  ordre int not null default 100,
  valide boolean not null default true,
  cle text,
  alias text[] not null default '{}',
  propose_par uuid references public.profils(id) on delete set null,
  nb int not null default 0,
  ecarte_le timestamptz,
  ecarte_par uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now());
alter table public.ref_besoins enable row level security;

insert into public.ref_besoins (code, libelle, aide, poles, sante, ordre, cle) values
  ('aide_caf', 'CAF et allocations', 'Allocations, aide au logement, RSA, prime d’activité', '{juridique,solidarite}', false, 1, 'cafetallocations'),
  ('aide_logement', 'Logement', 'Trouver un logement, HLM, loyer, souci avec le propriétaire', '{juridique,solidarite}', false, 2, 'logement'),
  ('aide_emploi', 'Emploi et formation', 'Trouver un travail, un stage, une formation', '{entrepreneuriat,education}', false, 3, 'emploietformation'),
  ('aide_papiers', 'Papiers et démarches (France, Sénégal)', 'Identité, état civil, impôts, retraite, banque', '{juridique}', false, 4, 'papiersetdemarchesfrancesenegal'),
  ('aide_scolarite', 'Scolarité des enfants', 'Soutien scolaire, orientation, école', '{education}', false, 5, 'scolaritedesenfants'),
  ('aide_juridique', 'Questions juridiques', 'Famille, divorce, travail, logement, contrats', '{juridique}', false, 6, 'questionsjuridiques'),
  ('aide_sante', 'Santé et handicap', 'Vu seulement par le pôle Solidarité, avec votre accord. Aucun détail médical n’est demandé.', '{solidarite}', true, 7, 'santeethandicap')
on conflict (code) do nothing;

-- §2 Besoins déclarés par chaque compte ------------------------------------------------------------------
create table if not exists public.besoins_declares (
  profil_id uuid not null references public.profils(id) on delete cascade,
  code text not null references public.ref_besoins(code) on update cascade on delete cascade,
  declare_le timestamptz not null default now(),
  primary key (profil_id, code));
create index if not exists besoins_declares_code on public.besoins_declares(code);
alter table public.besoins_declares enable row level security;

-- Accord explicite pour « Santé et handicap » (case à cocher). Sans accord, le choix santé n'est pas gardé.
create table if not exists public.besoins_accords (
  profil_id uuid primary key references public.profils(id) on delete cascade,
  sante_accord_le timestamptz,
  maj_le timestamptz not null default now());
alter table public.besoins_accords enable row level security;

-- §3 Fonctions internes du ciblage ------------------------------------------------------------------------
create or replace function public._scolaires() returns text[]
language sql immutable set search_path = public as $$
  select array['soutien_scolaire','orientation','stage_alternance','activites','garde']::text[];
$$;

-- Prénoms des enfants pour qui un besoin scolaire est DÉJÀ indiqué dans leur fiche (pas de doublon : on le montre, on ne le recopie pas)
create or replace function public._scolarite_enfants(p_profil uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct initcap(lower(e.prenom))) filter (where e.prenom is not null), '{}')
    from personnes e
   where not e.efface and not e.decede and e.besoins_codes && _scolaires()
     and (e.cree_par = p_profil
          or exists (select 1 from liens l join personnes moi on moi.id = l.de_id
                      where moi.profil_id = p_profil and l.vers_id = e.id and l.type = 'parent'));
$$;

-- Codes de besoin d'un compte qui servent au ciblage d'un pôle donné.
--  • seulement les besoins validés, dont le pôle fait partie des pôles concernés ;
--  • santé : seulement pour Solidarité, et seulement avec l'accord ;
--  • scolarité déduite des fiches des enfants : seulement si la famille a accepté le partage avec les pôles (règle existante).
create or replace function public._besoins_cibles(p_profil uuid, p_pole text, p_partage boolean default false) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x.c), '{}') from (
    select b.code as c
      from besoins_declares b join ref_besoins r on r.code = b.code
     where b.profil_id = p_profil and r.valide and r.ecarte_le is null and p_pole = any(r.poles)
       and (not r.sante or (p_pole = 'solidarite'
            and exists (select 1 from besoins_accords a where a.profil_id = p_profil and a.sante_accord_le is not null)))
    union
    select 'aide_scolarite' where coalesce(p_partage, false) and p_pole = 'education'
                              and cardinality(_scolarite_enfants(p_profil)) > 0
  ) x;
$$;

-- Proposer un « Autre » : rattaché à un choix existant s'il ressemble, sinon en attente de validation
create or replace function public._proposer_besoin(p_libelle text) returns text
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text := btrim(regexp_replace(coalesce(p_libelle, ''), '\s+', ' ', 'g')); c text; r ref_besoins; v_code text;
begin
  if char_length(t) < 2 or char_length(t) > 60 then raise exception 'Écrivez votre besoin en quelques mots (2 à 60 lettres).'; end if;
  if _numero_sensible(t) then raise exception 'N’écrivez aucun numéro ici.'; end if;
  c := village_cle(t);
  if c is null or c = '' then raise exception 'Écrivez votre besoin en quelques mots.'; end if;
  select * into r from ref_besoins
   where cle = c or village_cle(libelle) = c or exists (select 1 from unnest(alias) a where village_cle(a) = c)
   order by valide desc, ecarte_le nulls first limit 1;
  if r.code is not null then
    update ref_besoins set nb = nb + 1 where code = r.code;
    return r.code;
  end if;
  if (select count(*) from ref_besoins where propose_par = auth.uid() and not valide and ecarte_le is null) >= 3 then
    raise exception 'Vous avez déjà proposé plusieurs besoins : l’équipe les range avant d’en ajouter d’autres.';
  end if;
  v_code := 'aide_x_' || left(regexp_replace(c, '[^a-z0-9]+', '_', 'g'), 40);
  insert into ref_besoins (code, libelle, poles, sante, ordre, valide, cle, propose_par, nb)
  values (v_code, left(upper(left(t, 1)) || substr(t, 2), 60), '{}', false, 500, false, c, auth.uid(), 1)
  on conflict (code) do update set nb = ref_besoins.nb + 1;
  return v_code;
end $$;

-- §4 Côté famille : lire et enregistrer « Sur quoi aimeriez-vous être aidé ? » ----------------------------
create or replace function public.mes_besoins() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare moi uuid := auth.uid();
begin
  if moi is null then raise exception 'Connectez-vous pour choisir vos besoins.'; end if;
  return jsonb_build_object(
    'choix', (select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'libelle', r.libelle, 'aide', r.aide, 'sante', r.sante) order by r.ordre, r.libelle), '[]'::jsonb)
                from ref_besoins r where r.valide and r.ecarte_le is null),
    'coches', (select coalesce(jsonb_agg(b.code order by b.code), '[]'::jsonb) from besoins_declares b where b.profil_id = moi),
    'en_attente', (select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'libelle', r.libelle)), '[]'::jsonb)
                     from besoins_declares b join ref_besoins r on r.code = b.code
                    where b.profil_id = moi and (not r.valide or r.ecarte_le is not null)),
    'sante_accord', exists (select 1 from besoins_accords a where a.profil_id = moi and a.sante_accord_le is not null),
    'scolarite_enfants', to_jsonb(_scolarite_enfants(moi)),
    'partage_poles', coalesce((select consentement_poles_le is not null from profils where id = moi), false));
end $$;

-- p_codes : les choix cochés ; p_sante_accord : la case d'accord ; p_autre : texte libre court (facultatif).
-- Rien n'est journalisé (un besoin n'apparaît ni au journal ni au gouvernement).
create or replace function public.enregistrer_besoins(p_codes text[], p_sante_accord boolean default false, p_autre text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare moi uuid := auth.uid(); v text[] := array(select distinct c from unnest(coalesce(p_codes, '{}')) c where c is not null); inconnu text; v_autre text;
begin
  if moi is null then raise exception 'Connectez-vous pour choisir vos besoins.'; end if;
  if cardinality(v) > 20 then raise exception 'Vingt choix au plus.'; end if;
  select c into inconnu from unnest(v) c
   where not exists (select 1 from ref_besoins r where r.code = c and r.valide and r.ecarte_le is null)
     and not exists (select 1 from besoins_declares b where b.profil_id = moi and b.code = c)
   limit 1;
  if inconnu is not null then raise exception 'Ce choix n’existe plus. Rechargez la page.'; end if;
  if exists (select 1 from ref_besoins r where r.code = any(v) and r.sante) and not coalesce(p_sante_accord, false) then
    raise exception 'Pour « Santé et handicap », cochez la case d’accord (ou retirez ce choix).';
  end if;
  if nullif(btrim(coalesce(p_autre, '')), '') is not null then
    v_autre := _proposer_besoin(p_autre);
    if exists (select 1 from ref_besoins r where r.code = v_autre and r.sante) and not coalesce(p_sante_accord, false) then
      raise exception 'Pour « Santé et handicap », cochez la case d’accord (ou retirez ce choix).';
    end if;
    v := array_append(v, v_autre);
  end if;
  delete from besoins_declares where profil_id = moi and code <> all(v);
  insert into besoins_declares (profil_id, code) select moi, c from unnest(v) c on conflict do nothing;
  insert into besoins_accords (profil_id, sante_accord_le, maj_le)
  values (moi, case when coalesce(p_sante_accord, false) and exists (select 1 from ref_besoins r where r.code = any(v) and r.sante) then now() end, now())
  on conflict (profil_id) do update set
    sante_accord_le = case when excluded.sante_accord_le is null then null else coalesce(besoins_accords.sante_accord_le, excluded.sante_accord_le) end,
    maj_le = now();
  return mes_besoins();
end $$;

-- §5 Côté pôles : compte pour l'équipe du pôle, noms pour la direction du pôle, « Autre » à ranger ---------
-- Jamais pour le gouvernement en tant que tel : il faut être membre du pôle (hors jeune de la relève).
create or replace function public._peut_ranger_besoins() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint'))
      or exists (select 1 from profils where id = auth.uid() and fonction_bureau in ('president','vice_president','secretaire','secretaire_adjoint'));
$$;

create or replace function public.besoins_du_pole(p_pole text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare dirige boolean; equipe boolean;
begin
  if auth.uid() is null then raise exception 'Réservé à l’équipe du pôle.'; end if;
  equipe := est_equipe_pole(p_pole);
  dirige := exists (select 1 from pole_membres where profil_id = auth.uid() and pole_id = p_pole and fonction in ('responsable','adjoint'));
  if not equipe and not _peut_ranger_besoins() then raise exception 'Réservé à l’équipe du pôle.'; end if;
  return jsonb_build_object(
    'equipe', equipe, 'noms', dirige,
    'compte', case when equipe then (
      select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'libelle', r.libelle, 'n', n) order by r.ordre, r.libelle), '[]'::jsonb)
        from ref_besoins r
        join lateral (select count(*)::int n from besoins_declares b join profils pr on pr.id = b.profil_id
                       where b.code = r.code and pr.efface_le is null and pr.decede_le is null
                         and (not r.sante or exists (select 1 from besoins_accords a where a.profil_id = b.profil_id and a.sante_accord_le is not null))) k on true
       where r.valide and r.ecarte_le is null and p_pole = any(r.poles)) else '[]'::jsonb end,
    'liste', case when dirige then (
      select coalesce(jsonb_agg(jsonb_build_object('profil_id', pr.id, 'prenom', pr.prenom, 'nom', pr.nom, 'ville', pr.ville,
                                                   'besoins', x.libelles, 'depuis', x.depuis) order by x.depuis desc), '[]'::jsonb)
        from (select b.profil_id, array_agg(r.libelle order by r.ordre) libelles, max(b.declare_le) depuis
                from besoins_declares b join ref_besoins r on r.code = b.code
               where r.valide and r.ecarte_le is null and p_pole = any(r.poles)
                 and (not r.sante or exists (select 1 from besoins_accords a where a.profil_id = b.profil_id and a.sante_accord_le is not null))
               group by b.profil_id) x
        join profils pr on pr.id = x.profil_id and pr.efface_le is null and pr.decede_le is null) else '[]'::jsonb end,
    'a_ranger', case when _peut_ranger_besoins() then (
      select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'libelle', r.libelle, 'nb', r.nb) order by r.cree_le), '[]'::jsonb)
        from ref_besoins r where not r.valide and r.ecarte_le is null) else '[]'::jsonb end,
    'choix', (select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'libelle', r.libelle, 'poles', r.poles) order by r.ordre, r.libelle), '[]'::jsonb)
                from ref_besoins r where r.valide and r.ecarte_le is null and not r.sante));
end $$;

-- Valider un « Autre » (libellé seulement, jamais le nom de qui l'a proposé) et dire quels pôles il concerne
create or replace function public.valider_besoin(p_code text, p_libelle text, p_poles text[]) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text := btrim(coalesce(p_libelle, ''));
begin
  if not _peut_ranger_besoins() then raise exception 'Réservé aux directions de pôle et au bureau.'; end if;
  if not exists (select 1 from ref_besoins where code = p_code and not sante) then raise exception 'Besoin introuvable.'; end if;
  if cardinality(coalesce(p_poles, '{}')) = 0 or exists (select 1 from unnest(p_poles) x where not exists (select 1 from poles where id = x)) then
    raise exception 'Choisissez au moins un pôle concerné.'; end if;
  if t <> '' and (char_length(t) < 2 or char_length(t) > 80) then raise exception 'Libellé de 2 à 80 lettres.'; end if;
  update ref_besoins set valide = true, ecarte_le = null, ecarte_par = null, poles = p_poles, ordre = least(ordre, 100),
         libelle = coalesce(nullif(t, ''), libelle), cle = village_cle(coalesce(nullif(t, ''), libelle)),
         alias = case when t <> '' and village_cle(t) <> village_cle(libelle) and not libelle = any(alias) then array_append(alias, libelle) else alias end
   where code = p_code;
end $$;

create or replace function public.ecarter_besoin(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not _peut_ranger_besoins() then raise exception 'Réservé aux directions de pôle et au bureau.'; end if;
  if p_code in ('aide_caf','aide_logement','aide_emploi','aide_papiers','aide_scolarite','aide_juridique','aide_sante') then
    raise exception 'Les choix de base ne s’écartent pas.'; end if;
  update ref_besoins set ecarte_le = now(), ecarte_par = auth.uid() where code = p_code;
end $$;

-- Ranger un « Autre » dans un choix existant (« aide pour la caf » → « CAF et allocations »). Jamais dans la santé (accord).
create or replace function public.fusionner_besoin(p_code text, p_vers text) returns void
language plpgsql security definer set search_path = public as $$
declare lib text;
begin
  if not _peut_ranger_besoins() then raise exception 'Réservé aux directions de pôle et au bureau.'; end if;
  if p_code = p_vers or not exists (select 1 from ref_besoins where code = p_vers and valide and ecarte_le is null and not sante) then
    raise exception 'Choisissez un autre besoin existant (pas la santé).'; end if;
  select libelle into lib from ref_besoins where code = p_code and not valide;
  if lib is null then raise exception 'Seul un besoin proposé (en attente) se range dans un autre.'; end if;
  insert into besoins_declares (profil_id, code, declare_le) select profil_id, p_vers, declare_le from besoins_declares where code = p_code on conflict do nothing;
  delete from besoins_declares where code = p_code;
  update ref_besoins set alias = case when lib = any(alias) then alias else array_append(alias, lib) end, nb = nb + 1 where code = p_vers;
  delete from ref_besoins where code = p_code;
end $$;

-- §6 Ciblage de L2 branché sur les besoins déclarés ---------------------------------------------------------
-- Même contrat que L2 (critères, plafond, jamais deux fois la même famille, santé = Solidarité). En plus :
--   • les codes « aide_* » dans « cibles » touchent les comptes qui ont déclaré ce besoin, si le pôle de la ressource
--     fait partie des pôles concernés ;
--   • déclarer un besoin vaut accord pour recevoir les informations de ce besoin, même sans le partage général
--     avec les pôles (seuls les besoins servent alors, aucune autre donnée de la fiche) ;
--   • « aide_sante » : Solidarité seulement, avec l'accord de la personne.
create or replace function public._destinataires_ressource(r ressources, p_criteres jsonb)
returns table(personne_id uuid, destinataire uuid)
language sql stable security definer set search_path = public as $$
  with c as (
    select coalesce((select array_agg(v) from jsonb_array_elements_text(case when jsonb_typeof(p_criteres->'cibles') = 'array' then p_criteres->'cibles' end) v), r.cibles) as cibles,
           coalesce(nullif(p_criteres->>'age_min', '')::int, r.age_min) as amin,
           coalesce(nullif(p_criteres->>'age_max', '')::int, r.age_max) as amax,
           (select array_agg(v) from jsonb_array_elements_text(case when jsonb_typeof(p_criteres->'departements') = 'array' then p_criteres->'departements' end) v) as deps,
           coalesce((p_criteres->>'parents')::boolean, false) as parents,
           r.pole_id = 'solidarite' as sante_permise),
  base as (
    select x, _personne_partageable(x) as partage
      from personnes x
     where not x.efface and not x.decede
       and (_personne_partageable(x)
            or (x.profil_id is not null and exists (select 1 from besoins_declares b where b.profil_id = x.profil_id)
                and exists (select 1 from profils pr where pr.id = x.profil_id and pr.statut is distinct from 'suspendue'
                              and pr.efface_le is null and pr.decede_le is null)))),
  p as (
    select (b.x).id as personne_id,
           case when (b.x).profil_id is not null and not est_mineur((b.x).profil_id) then (b.x).profil_id else (b.x).cree_par end as destinataire,
           b.partage,
           case when b.partage then _cibles(b.x, exists (select 1 from liens l join personnes e on e.id = l.vers_id where l.de_id = (b.x).id and l.type = 'parent'
                                and not e.decede and _age(e.date_naissance, e.annee_naissance) < 18)) else '{}'::text[] end as ses_cibles,
           case when (b.x).profil_id is not null then _besoins_cibles((b.x).profil_id, r.pole_id, b.partage) else '{}'::text[] end as ses_besoins,
           _age((b.x).date_naissance, (b.x).annee_naissance) as age
      from base b)
  select distinct on (p.destinataire) p.personne_id, p.destinataire
    from p cross join c
    join profils dp on dp.id = p.destinataire
   where p.destinataire is not null
     and ((p.partage and (cardinality(c.cibles) = 0 or 'tout_public' = any(c.cibles)))
          or ((case when c.sante_permise then p.ses_cibles else array_remove(p.ses_cibles, 'handicap') end) || p.ses_besoins)
             && (case when c.sante_permise then c.cibles else array_remove(array_remove(c.cibles, 'handicap'), 'aide_sante') end))
     and (c.amin is null or coalesce(p.age, 200) >= c.amin)
     and (c.amax is null or coalesce(p.age, -1) <= c.amax)
     and (c.deps is null or dp.departement = any(c.deps))
     and (not c.parents or 'parent' = any(p.ses_cibles))
     and not exists (select 1 from recommandations rc where rc.ressource_id = r.id and rc.destinataire = p.destinataire)
   order by p.destinataire, p.personne_id
   limit 2000;
$$;

-- envoyer_ressource : identique à L2, avec « aide_sante » ajouté à « handicap » (Solidarité seulement)
create or replace function public.envoyer_ressource(p_ressource uuid, p_criteres jsonb default '{}'::jsonb, p_essai boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r ressources; n int; dest uuid[];
begin
  select * into r from ressources where id = p_ressource;
  if r.id is null or not (est_equipe_pole(r.pole_id) or est_gouvernement()) then raise exception 'Réservé à l’équipe du pôle.'; end if;
  if r.statut <> 'validee' then raise exception 'Gardez d’abord cette ressource (validation), puis envoyez-la.'; end if;
  if jsonb_typeof(coalesce(p_criteres, '{}'::jsonb)) <> 'object' then raise exception 'Critères invalides.'; end if;
  if r.pole_id <> 'solidarite' and (p_criteres->'cibles' ? 'handicap' or p_criteres->'cibles' ? 'aide_sante') then
    raise exception 'Un critère de santé ne sert qu’au pôle Solidarité.'; end if;
  select count(*)::int, array_agg(destinataire) into n, dest from _destinataires_ressource(r, coalesce(p_criteres, '{}'::jsonb));
  if coalesce(p_essai, true) then return jsonb_build_object('essai', true, 'destinataires', coalesce(n, 0)); end if;
  if coalesce(n, 0) = 0 then return jsonb_build_object('essai', false, 'destinataires', 0); end if;
  if n > 500 then raise exception 'Plus de 500 familles : précisez les critères (âge, département, public).'; end if;
  insert into recommandations (ressource_id, personne_id, destinataire, par)
  select r.id, d.personne_id, d.destinataire, auth.uid() from _destinataires_ressource(r, coalesce(p_criteres, '{}'::jsonb)) d
  on conflict (ressource_id, personne_id, destinataire) do nothing;
  perform notifier(dest, 'ressource.recommandee', left('Pour vous : ' || r.titre, 120),
    left(concat_ws(' · ', r.organisme, case when r.date_limite is not null then 'avant le ' || to_char(r.date_limite, 'DD/MM') end), 300),
    '/espace#ressources', 'ressource:' || r.id, 0::smallint, false);
  insert into ressource_envois (ressource_id, criteres, destinataires, par) values (r.id, coalesce(p_criteres, '{}'::jsonb), n, auth.uid());
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'envoi_ressource', 'ressources', r.id::text, jsonb_build_object('destinataires', n));
  return jsonb_build_object('essai', false, 'destinataires', n);
end $$;

-- §7 L'avocate de l'organisation : réglage ---------------------------------------------------------------
-- Une seule ligne. Valeurs confirmées par le président le 27/12 (à faire relire par l'avocate avant diffusion).
create table if not exists public.avocate_reglage (
  id boolean primary key default true check (id),
  prenom text check (prenom is null or char_length(prenom) <= 60),
  nom_exercice text check (nom_exercice is null or char_length(nom_exercice) <= 80),
  barreau text check (barreau is null or char_length(barreau) <= 80),
  presentation text check (presentation is null or char_length(presentation) <= 600),
  domaines text[] not null default '{}',
  modalites text not null default 'sur_demande' check (modalites in ('sur_demande','creneaux')),
  creneaux text check (creneaux is null or char_length(creneaux) <= 300),
  transmission_contrats text check (transmission_contrats is null or char_length(transmission_contrats) <= 300),
  photo_url text check (photo_url is null or photo_url ~ '^(/[A-Za-z0-9._/-]+|https://[^\s]+)$'),
  site_web text check (site_web is null or site_web ~* '^https://[^\s]+$'),
  instagram text check (instagram is null or instagram ~ '^@?[A-Za-z0-9._]{1,30}$'),
  profil_id uuid references public.profils(id) on delete set null,
  affiche boolean not null default false,
  accueil_jusqu_au date,
  ressource_id uuid references public.ressources(id) on delete set null,
  maj_par uuid references public.profils(id) on delete set null,
  maj_le timestamptz not null default now());
alter table public.avocate_reglage enable row level security;

-- Valeurs par défaut arrêtées par le président le 27/12 à 12 h 11 (présentation officielle de ses documents de pôle ;
-- domaines d'exercice + « Contrats » ; aucun délai affiché). Corrigées plus tard dans le réglage si besoin.
insert into public.avocate_reglage (id, prenom, nom_exercice, barreau, presentation, domaines, modalites, transmission_contrats, photo_url, site_web, instagram, profil_id, affiche)
select true, 'Jessica', 'Afula', 'Paris',
       'Avocate au barreau de Paris, Maître Jessica Afula est responsable du pôle Juridique & Protection des familles de Diémé Kunda. Sa mission : bâtir un dispositif d’information, d’orientation et de prévention, pour qu’aucun membre ne reste seul face aux démarches importantes : nationalité, assurances, retraite, succession, droits administratifs. Issue d’un double héritage sénégalais et congolais, elle inscrit son engagement dans une vision de transmission, de responsabilité et de solidarité entre générations.',
       array['Droit des affaires et création d’entreprise', 'Droit du travail', 'Droit des étrangers', 'Contrats'],
       'sur_demande', 'Maître Afula vous indique dans sa réponse comment lui transmettre le contrat.', '/equipe/avocate.jpg', 'https://www.maitreafula.com', '@jessicaafula_avocat',
       (select id from profils where id = '507862d9-9b78-4af1-93d7-36a61f68e1a1'), true
on conflict (id) do nothing;

create or replace function public._est_avocate() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from avocate_reglage where profil_id = auth.uid());
$$;

-- Président et responsable du pôle Juridique seulement (pas tout administrateur : D12 est suspendue pendant les tests)
create or replace function public._regle_avocate() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profils where id = auth.uid() and fonction_bureau = 'president'
                   and statut is distinct from 'suspendue' and efface_le is null)
      or exists (select 1 from pole_membres where profil_id = auth.uid() and pole_id = 'juridique' and fonction = 'responsable');
$$;

create or replace function public._titre_avocate(a avocate_reglage) returns text
language sql immutable set search_path = public as $$
  select concat_ws(', ',
           nullif(concat_ws(' — ', nullif(btrim(a.prenom), ''), 'Maître ' || nullif(btrim(a.nom_exercice), '')), ''),
           'avocate' || coalesce(' au barreau de ' || nullif(btrim(a.barreau), ''), ''));
$$;

-- Lecture pour l'espace membre (comptes qui ont signé la charte). Non affichée : seulement {affiche:false}.
create or replace function public.avocate() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a avocate_reglage;
begin
  if auth.uid() is null or not a_signe_charte() then return jsonb_build_object('affiche', false); end if;
  select * into a from avocate_reglage where id;
  if a.id is null or not a.affiche then
    return jsonb_build_object('affiche', false, 'moi', _est_avocate());
  end if;
  return jsonb_build_object('affiche', true, 'prenom', a.prenom, 'nom_exercice', a.nom_exercice, 'barreau', a.barreau,
    'titre', _titre_avocate(a), 'presentation', a.presentation, 'domaines', to_jsonb(a.domaines), 'modalites', a.modalites,
    'creneaux', a.creneaux, 'transmission_contrats', a.transmission_contrats, 'photo_url', a.photo_url, 'site_web', a.site_web,
    'instagram', a.instagram, 'disponible', a.profil_id is not null, 'moi', a.profil_id = auth.uid());
end $$;

-- Compteur sans contenu (président, responsable Juridique, avocate)
create or replace function public.avocate_compteur() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (_regle_avocate() or _est_avocate()) then raise exception 'Réservé au président et au responsable du pôle Juridique.'; end if;
  return (select jsonb_build_object(
    'en_attente', count(*) filter (where statut in ('demandee','creneau_propose')),
    'acceptees', count(*) filter (where statut = 'acceptee'),
    'ce_mois', count(*) filter (where statut <> 'proposee' and cree_le >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'),
    'total', count(*) filter (where statut <> 'proposee'))
    from avocate_demandes);
end $$;

-- §8 Demandes à l'avocate (rendez-vous, contrat à relire) ----------------------------------------------------
-- Pas de champ « affaire » : domaine, disponibilités et moyen de contact seulement. Numéro DOS- commun avec les demandes.
create table if not exists public.avocate_demandes (
  id uuid primary key default gen_random_uuid(),
  numero text unique,
  auteur_id uuid not null references public.profils(id) on delete cascade,
  type text not null check (type in ('rdv','contrat')),
  domaine text check (domaine in ('entreprise','travail','etrangers','famille','contrat','autre','logement','droits')),
  type_contrat text check (type_contrat in ('bail','travail','achat','pret','autre')),
  jours text[] not null default '{}' check (jours <@ array['lundi','mardi','mercredi','jeudi','vendredi','samedi']::text[]),
  moments text[] not null default '{}' check (moments <@ array['matin','apres_midi','soir']::text[]),
  contact_mode text check (contact_mode in ('appel','message','email')),
  contact text check (contact is null or char_length(contact) <= 120),
  statut text not null default 'demandee' check (statut in ('proposee','demandee','acceptee','creneau_propose','orientee','close','annulee')),
  creneau timestamptz,
  message_avocate text check (message_avocate is null or char_length(message_avocate) <= 600),
  origine_demande uuid references public.demandes(id) on delete set null,
  proposee_par uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  close_le timestamptz);
create index if not exists avocate_demandes_auteur on public.avocate_demandes(auteur_id);
create index if not exists avocate_demandes_statut on public.avocate_demandes(statut);
-- Domaines du formulaire (président, 12 h 11) : jamais de « pénal » ; rejouable si la table existe déjà
alter table public.avocate_demandes drop constraint if exists avocate_demandes_domaine_check;
alter table public.avocate_demandes add constraint avocate_demandes_domaine_check
  check (domaine in ('entreprise','travail','etrangers','famille','contrat','autre','logement','droits'));
alter table public.avocate_demandes enable row level security;

-- Journal : seulement l'action, ni nom, ni domaine, ni lien vers la demande
create or replace function public._journal_avocate(p_action text) returns void
language sql security definer set search_path = public as $$
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details) values (null, null, p_action, 'avocate', null, '{}'::jsonb);
$$;

create or replace function public._lib_domaine_avocate(p_type text, p_domaine text, p_contrat text) returns text
language sql immutable set search_path = public as $$
  select case when p_type = 'contrat' then 'Contrat à relire' || coalesce(' : ' || case p_contrat when 'bail' then 'bail' when 'travail' then 'contrat de travail'
                when 'achat' then 'achat ou vente' when 'pret' then 'prêt' else 'autre contrat' end, '')
              else coalesce(case p_domaine when 'entreprise' then 'Création d’entreprise et affaires' when 'travail' then 'Travail'
                when 'etrangers' then 'Étrangers et nationalité' when 'famille' then 'Famille (mariage, divorce, filiation)'
                when 'contrat' then 'Contrat' when 'autre' then 'Autre domaine'
                when 'logement' then 'Logement' when 'droits' then 'Défense de vos droits' end, 'Rendez-vous') end;
$$;

-- Demander (ou confirmer une proposition venue du pôle Juridique : p_proposition)
create or replace function public.demander_avocate(p_type text, p_domaine text, p_type_contrat text, p_jours text[], p_moments text[],
  p_contact_mode text, p_contact text, p_proposition uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare moi uuid := auth.uid(); a avocate_reglage; v_id uuid; v_num text; v_contact text := btrim(coalesce(p_contact, '')); prop avocate_demandes;
begin
  if moi is null or not a_signe_charte() then raise exception 'Connectez-vous et signez la charte pour demander un rendez-vous.'; end if;
  if est_mineur(moi) then raise exception 'Un rendez-vous avec l’avocate se demande par un adulte : demandez à votre parent de le faire avec vous.'; end if;
  if exists (select 1 from profils where id = moi and (statut = 'suspendue' or efface_le is not null)) then raise exception 'Votre compte ne permet pas cette demande.'; end if;
  select * into a from avocate_reglage where id;
  if a.id is null or not a.affiche or a.profil_id is null then
    raise exception 'L’avocate n’est pas encore joignable par l’application : appelez la maison, nous faisons le lien.'; end if;
  if a.profil_id = moi then raise exception 'Vous êtes l’avocate de l’organisation : vous ne pouvez pas vous adresser une demande.'; end if;
  if p_type not in ('rdv','contrat') then raise exception 'Choisissez : rendez-vous ou contrat à relire.'; end if;
  if p_type = 'rdv' and coalesce(p_domaine, '') not in ('entreprise','travail','etrangers','famille','contrat','autre') then raise exception 'Choisissez le domaine.'; end if;
  if p_type = 'contrat' and coalesce(p_type_contrat, '') not in ('bail','travail','achat','pret','autre') then raise exception 'Choisissez le type de contrat.'; end if;
  if cardinality(coalesce(p_jours, '{}')) + cardinality(coalesce(p_moments, '{}')) = 0 then raise exception 'Indiquez quand vous êtes disponible.'; end if;
  if not (coalesce(p_jours, '{}') <@ array['lundi','mardi','mercredi','jeudi','vendredi','samedi']::text[])
     or not (coalesce(p_moments, '{}') <@ array['matin','apres_midi','soir']::text[]) then raise exception 'Disponibilités invalides.'; end if;
  if coalesce(p_contact_mode, '') not in ('appel','message','email') then raise exception 'Choisissez comment l’avocate vous joint.'; end if;
  if p_contact_mode in ('appel','message') and length(regexp_replace(v_contact, '\D', '', 'g')) < 9 then raise exception 'Indiquez un numéro de téléphone.'; end if;
  if p_contact_mode = 'email' and v_contact !~ '^\S+@\S+\.\S+$' then raise exception 'Indiquez une adresse e-mail valide.'; end if;
  if char_length(v_contact) > 120 then raise exception 'Coordonnée trop longue.'; end if;

  if p_proposition is not null then
    select * into prop from avocate_demandes where id = p_proposition and auteur_id = moi for update;
    if prop.id is null or prop.statut <> 'proposee' then raise exception 'Cette proposition n’est plus en attente.'; end if;
    update avocate_demandes set type = p_type, domaine = case when p_type = 'contrat' then 'contrat' else p_domaine end,
           type_contrat = case when p_type = 'contrat' then p_type_contrat end, jours = coalesce(p_jours, '{}'), moments = coalesce(p_moments, '{}'),
           contact_mode = p_contact_mode, contact = v_contact, statut = 'demandee', maj_le = now()
     where id = prop.id returning id, numero into v_id, v_num;
  else
    if (select count(*) from avocate_demandes where auteur_id = moi and statut in ('demandee','acceptee','creneau_propose')) >= 3 then
      raise exception 'Vous avez déjà trois demandes en cours avec l’avocate : attendez sa réponse.'; end if;
    v_num := _prochain_numero_dossier(now());
    insert into avocate_demandes (numero, auteur_id, type, domaine, type_contrat, jours, moments, contact_mode, contact)
    values (v_num, moi, p_type, case when p_type = 'contrat' then 'contrat' else p_domaine end, case when p_type = 'contrat' then p_type_contrat end,
            coalesce(p_jours, '{}'), coalesce(p_moments, '{}'), p_contact_mode, v_contact)
    returning id into v_id;
  end if;
  perform notifier(array[a.profil_id], 'avocate.demande',
    case when p_type = 'contrat' then 'Un contrat à relire' else 'Nouvelle demande de rendez-vous' end,
    'Ouvrez votre espace avocate pour répondre.', '/espace#demandes/avocate', 'avocate:' || v_id, 1::smallint, false);
  perform _journal_avocate('rdv_avocate_demande');
  return jsonb_build_object('id', v_id, 'numero', v_num);
end $$;

-- Côté famille : annuler, accepter le créneau proposé, en demander un autre, refuser une proposition
create or replace function public.famille_avocate(p_id uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d avocate_demandes; a avocate_reglage;
begin
  select * into d from avocate_demandes where id = p_id and auteur_id = auth.uid() for update;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  select * into a from avocate_reglage where id;
  if p_action = 'annuler' then
    if d.statut in ('close','annulee','orientee') then raise exception 'Cette demande est déjà terminée.'; end if;
    update avocate_demandes set statut = 'annulee', close_le = now(), maj_le = now() where id = d.id;
    if d.statut <> 'proposee' then
      perform notifier(array[a.profil_id], 'avocate.annulee', 'Une demande a été annulée par la famille', null, '/espace#demandes/avocate', 'avocate-annulee:' || d.id, 0::smallint, false);
      perform _journal_avocate('rdv_avocate_clos');
    end if;
  elsif p_action in ('creneau_ok','autre_creneau') then
    if d.statut <> 'creneau_propose' then raise exception 'Aucun créneau n’attend votre réponse.'; end if;
    update avocate_demandes set statut = case when p_action = 'creneau_ok' then 'acceptee' else 'demandee' end,
           creneau = case when p_action = 'creneau_ok' then creneau end, maj_le = now() where id = d.id;
    perform notifier(array[a.profil_id], 'avocate.reponse_famille',
      case when p_action = 'creneau_ok' then 'Créneau confirmé par la famille' else 'La famille demande un autre créneau' end,
      null, '/espace#demandes/avocate', 'avocate-famille:' || d.id || ':' || extract(epoch from now())::bigint, 1::smallint, false);
    if p_action = 'creneau_ok' then perform _journal_avocate('rdv_avocate_accepte'); end if;
  else
    raise exception 'Action inconnue.';
  end if;
  return jsonb_build_object('statut', (select statut from avocate_demandes where id = d.id));
end $$;

create or replace function public.mes_demandes_avocate()
returns table(id uuid, numero text, type text, domaine text, type_contrat text, libelle text, statut text, creneau timestamptz,
              message_avocate text, jours text[], moments text[], contact_mode text, contact text, proposee boolean, cree_le timestamptz, maj_le timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id, d.numero, d.type, d.domaine, d.type_contrat, _lib_domaine_avocate(d.type, d.domaine, d.type_contrat), d.statut, d.creneau,
         d.message_avocate, d.jours, d.moments, d.contact_mode, d.contact, d.origine_demande is not null, d.cree_le, d.maj_le
    from avocate_demandes d where d.auteur_id = auth.uid() and auth.uid() is not null
   order by d.statut in ('close','annulee','orientee'), d.maj_le desc;
$$;

-- Espace de l'avocate : ses demandes (jamais les propositions pas encore confirmées par la famille)
create or replace function public.demandes_avocate()
returns table(id uuid, numero text, type text, libelle text, statut text, creneau timestamptz, message_avocate text, jours text[], moments text[],
              contact_mode text, contact text, prenom text, nom text, cree_le timestamptz, maj_le timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not _est_avocate() then raise exception 'Réservé à l’avocate de l’organisation.'; end if;
  return query
    select d.id, d.numero, d.type, _lib_domaine_avocate(d.type, d.domaine, d.type_contrat), d.statut, d.creneau, d.message_avocate, d.jours, d.moments,
           d.contact_mode, d.contact, p.prenom, p.nom, d.cree_le, d.maj_le
      from avocate_demandes d join profils p on p.id = d.auteur_id
     where d.statut <> 'proposee'
     order by d.statut not in ('demandee','creneau_propose'), d.statut in ('close','annulee','orientee'), d.cree_le desc;
end $$;

-- Réponse de l'avocate : accepter, proposer un créneau, orienter (vers un confrère), clore. Message court pour la famille.
create or replace function public.repondre_demande_avocate(p_id uuid, p_action text, p_creneau timestamptz default null, p_message text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d avocate_demandes; m text := nullif(btrim(coalesce(p_message, '')), ''); titre text;
begin
  if not _est_avocate() then raise exception 'Réservé à l’avocate de l’organisation.'; end if;
  select * into d from avocate_demandes where id = p_id for update;
  if d.id is null or d.statut = 'proposee' then raise exception 'Demande introuvable.'; end if;
  if d.statut in ('close','annulee','orientee') then raise exception 'Cette demande est terminée.'; end if;
  if m is not null and (char_length(m) > 600 or _numero_sensible(m)) then raise exception 'Message trop long ou contenant un numéro sensible.'; end if;
  if p_action = 'accepter' then
    update avocate_demandes set statut = 'acceptee', message_avocate = coalesce(m, message_avocate), maj_le = now() where id = d.id;
    titre := 'L’avocate a accepté votre demande'; perform _journal_avocate('rdv_avocate_accepte');
  elsif p_action = 'proposer' then
    if p_creneau is null or p_creneau < now() then raise exception 'Choisissez une date à venir.'; end if;
    update avocate_demandes set statut = 'creneau_propose', creneau = p_creneau, message_avocate = coalesce(m, message_avocate), maj_le = now() where id = d.id;
    titre := 'L’avocate vous propose un rendez-vous';
  elsif p_action = 'orienter' then
    if m is null then raise exception 'Écrivez à la famille vers qui elle peut se tourner.'; end if;
    update avocate_demandes set statut = 'orientee', message_avocate = m, close_le = now(), maj_le = now() where id = d.id;
    titre := 'L’avocate vous oriente'; perform _journal_avocate('rdv_avocate_clos');
  elsif p_action = 'clore' then
    update avocate_demandes set statut = 'close', message_avocate = coalesce(m, message_avocate), close_le = now(), maj_le = now() where id = d.id;
    titre := 'Votre demande à l’avocate est close'; perform _journal_avocate('rdv_avocate_clos');
  else raise exception 'Action inconnue.';
  end if;
  perform notifier(array[d.auteur_id], 'avocate.reponse', titre, null, '/espace#demandes/avocat/' || d.id,
    'avocate-reponse:' || d.id || ':' || p_action || ':' || extract(epoch from now())::bigint, 1::smallint, false);
  return jsonb_build_object('statut', (select statut from avocate_demandes where id = d.id));
end $$;

-- Passerelle : depuis une demande d'aide juridique (pôle Juridique), « Orienter vers l'avocate » en un clic.
-- Crée une proposition (la famille confirme ses disponibilités) et écrit le message type dans les échanges.
create or replace function public.orienter_vers_avocate(p_demande uuid, p_type text default 'rdv', p_domaine text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d demandes; a avocate_reglage; v_id uuid; v_num text; pren text; txt text;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not peut_repondre_demande(d.id) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  if d.pole_id <> 'juridique' or coalesce(d.sante, false) then raise exception 'La passerelle vers l’avocate part d’une demande du pôle Juridique.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  select * into a from avocate_reglage where id;
  if a.id is null or not a.affiche or a.profil_id is null then raise exception 'L’avocate n’est pas encore réglée dans l’application (Réglage du pôle Juridique).'; end if;
  if d.auteur_id = a.profil_id then raise exception 'Cette demande vient de l’avocate elle-même.'; end if;
  if coalesce(p_type, 'rdv') not in ('rdv','contrat') or (p_domaine is not null and p_domaine not in ('entreprise','travail','etrangers','famille','contrat','autre')) then
    raise exception 'Type ou domaine inconnu.'; end if;
  if exists (select 1 from avocate_demandes where origine_demande = d.id and statut in ('proposee','demandee','acceptee','creneau_propose')) then
    raise exception 'Une proposition de rendez-vous est déjà en cours pour cette demande.'; end if;
  v_num := _prochain_numero_dossier(now());
  insert into avocate_demandes (numero, auteur_id, type, domaine, statut, origine_demande, proposee_par)
  values (v_num, d.auteur_id, coalesce(p_type, 'rdv'), case when p_type = 'contrat' then 'contrat' else p_domaine end, 'proposee', d.id, auth.uid())
  returning id into v_id;
  select initcap(lower(prenom)) into pren from profils where id = d.auteur_id;
  txt := 'Bonjour ' || coalesce(pren, '') || E',\n'
      || 'Pour ce que vous nous décrivez, il faut un avocat : c’est une prestation de l’avocate de l’organisation, '
      || _titre_avocate(a) || E'.\n'
      || E'Nous vous proposons un rendez-vous avec elle. Ouvrez « Mes demandes » : la proposition vous attend, il vous reste à indiquer vos disponibilités et comment elle peut vous joindre.\n'
      || E'Ne racontez pas votre affaire dans l’application : vous en parlerez directement avec elle.\n'
      || E'Elle vous présentera une convention d’honoraires avant tout engagement ; ses honoraires lui sont réglés directement, l’organisation ne perçoit rien. Vous restez libre de choisir un autre avocat.\n'
      || E'Nous restons à vos côtés pour tout ce qui relève de l’accompagnement (informations, démarches).\n'
      || nom_affiche(auth.uid());
  insert into demande_messages (demande_id, auteur_id, auteur_nom, contenu, interne) values (d.id, auth.uid(), nom_affiche(auth.uid()), txt, false);
  return jsonb_build_object('id', v_id, 'numero', v_num);
end $$;

-- §9 Réglage (président et responsable Juridique) -----------------------------------------------------------
create or replace function public.avocate_reglage_lire() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a avocate_reglage;
begin
  if not _regle_avocate() then raise exception 'Réservé au président et au responsable du pôle Juridique.'; end if;
  select * into a from avocate_reglage where id;
  return to_jsonb(a) - 'id' - 'maj_par' || jsonb_build_object('titre', _titre_avocate(a),
    'compte_nom', case when a.profil_id is not null then nom_affiche(a.profil_id) end, 'compteur', avocate_compteur(),
    'accueil_actif', exists (select 1 from ressources r where r.id = a.ressource_id and r.mise_en_avant and r.statut = 'validee' and r.mise_en_avant_jusqu_au >= current_date));
end $$;

-- p : seulement les clés à changer. « profil_id » : le compte de l'avocate (adulte, actif).
-- « accueil_jusqu_au » : mise en avant sur l'accueil (contrat L6 : une ressource du pôle Juridique, mise en avant, 90 jours au plus).
create or replace function public.regler_avocate(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a avocate_reglage; k text; v_prof uuid; v_res uuid; v_fin date;
begin
  if not _regle_avocate() then raise exception 'Réservé au président et au responsable du pôle Juridique.'; end if;
  if jsonb_typeof(coalesce(p, '{}'::jsonb)) <> 'object' then raise exception 'Réglage invalide.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('prenom','nom_exercice','barreau','presentation','domaines','modalites','creneaux','transmission_contrats','photo_url','site_web','instagram','profil_id','affiche','accueil_jusqu_au') then
      raise exception 'Champ inconnu : %', k; end if;
  end loop;
  insert into avocate_reglage (id) values (true) on conflict do nothing;
  if p ? 'profil_id' and nullif(p->>'profil_id', '') is not null then
    v_prof := (p->>'profil_id')::uuid;
    if not exists (select 1 from profils where id = v_prof and statut is distinct from 'suspendue' and efface_le is null and decede_le is null) or est_mineur(v_prof) then
      raise exception 'Choisissez le compte d’une personne adulte, active.'; end if;
  end if;
  if p ? 'domaines' and jsonb_typeof(p->'domaines') <> 'array' then raise exception 'Domaines invalides.'; end if;
  update avocate_reglage set
    prenom = case when p ? 'prenom' then nullif(left(btrim(p->>'prenom'), 60), '') else prenom end,
    nom_exercice = case when p ? 'nom_exercice' then nullif(left(btrim(regexp_replace(p->>'nom_exercice', '^\s*(Ma[iî]tre|Me)\s+', '', 'i')), 80), '') else nom_exercice end,
    barreau = case when p ? 'barreau' then nullif(left(btrim(regexp_replace(p->>'barreau', '^\s*(au\s+)?barreau\s+de\s+', '', 'i')), 80), '') else barreau end,
    presentation = case when p ? 'presentation' then nullif(left(btrim(p->>'presentation'), 600), '') else presentation end,
    domaines = case when p ? 'domaines' then array(select left(btrim(x), 60) from jsonb_array_elements_text(p->'domaines') x where btrim(x) <> '' limit 10) else domaines end,
    modalites = case when p ? 'modalites' then coalesce(nullif(p->>'modalites', ''), 'sur_demande') else modalites end,
    creneaux = case when p ? 'creneaux' then nullif(left(btrim(p->>'creneaux'), 300), '') else creneaux end,
    transmission_contrats = case when p ? 'transmission_contrats' then nullif(left(btrim(p->>'transmission_contrats'), 300), '') else transmission_contrats end,
    photo_url = case when p ? 'photo_url' then nullif(btrim(p->>'photo_url'), '') else photo_url end,
    site_web = case when p ? 'site_web' then nullif(btrim(p->>'site_web'), '') else site_web end,
    instagram = case when p ? 'instagram' then nullif(btrim(p->>'instagram'), '') else instagram end,
    profil_id = case when p ? 'profil_id' then v_prof else profil_id end,
    affiche = case when p ? 'affiche' then coalesce((p->>'affiche')::boolean, false) else affiche end,
    accueil_jusqu_au = case when p ? 'accueil_jusqu_au' then nullif(p->>'accueil_jusqu_au', '')::date else accueil_jusqu_au end,
    maj_par = auth.uid(), maj_le = now()
  where id returning * into a;

  -- Mise en avant sur l'accueil : une ressource du pôle Juridique (lue par mises_en_avant() et le fil de L6)
  v_fin := case when a.affiche then a.accueil_jusqu_au end;
  if v_fin is not null and (v_fin < current_date or v_fin > current_date + 90) then raise exception 'La mise en avant dure au plus 90 jours.'; end if;
  if v_fin is not null then
    if a.ressource_id is null or not exists (select 1 from ressources where id = a.ressource_id) then
      insert into ressources (pole_id, titre, description, lien, cibles, statut, source, propose_par, valide_par, valide_le, gratuit)
      values ('juridique', 'L’avocate de la famille', 'x', '/espace#demandes/juridique', '{tout_public}', 'validee', 'pole', auth.uid(), auth.uid(), now(), null)
      returning id into v_res;
      update avocate_reglage set ressource_id = v_res where id;
      a.ressource_id := v_res;
    end if;
    update ressources set titre = left('L’avocate de la famille : ' || coalesce(nullif(btrim(a.prenom), ''), 'notre avocate'), 140),
           description = 'Le pôle Juridique informe, conseille et oriente gratuitement. Pour être défendu, divorcer, faire valoir vos droits ou faire relire un contrat : rendez-vous avec '
                         || _titre_avocate(a) || '.',
           lien = '/espace#demandes/juridique', statut = 'validee', mise_en_avant = true, mise_en_avant_jusqu_au = v_fin,
           mise_en_avant_par = auth.uid(), mise_en_avant_le = coalesce(mise_en_avant_le, now()), updated_at = now()
     where id = a.ressource_id;
  elsif a.ressource_id is not null then
    update ressources set mise_en_avant = false, mise_en_avant_jusqu_au = null,
           statut = case when a.affiche then statut else 'archivee' end, updated_at = now()
     where id = a.ressource_id;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'reglage_avocate', 'avocate', null,
          jsonb_build_object('champs', (select jsonb_agg(x) from jsonb_object_keys(p) x)));
  return avocate_reglage_lire();
end $$;

-- §10 Réponses types du parcours juridique : « Inclus pour les membres » / « Prestation de l'avocate » -------------
insert into public.modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, source, statut)
values
  ('juridique:inclus', null, 'juridique', 'solution', 'Inclus pour les membres (gratuit)',
   E'Bonjour {prenom},\nBonne nouvelle : ce que vous demandez fait partie de l’accompagnement offert aux membres. Nous vous informons, vous conseillons, vous orientons vers le bon organisme et vous aidons dans vos démarches, gratuitement.\nNous revenons vers vous très vite avec la suite.\n{accompagnant}',
   'L2b, décision du président du 27/12/2026 (inclus / prestation)', 'propose'),
  ('juridique:prestation', null, 'juridique', 'solution', 'Prestation de l’avocate (rendez-vous)',
   E'Bonjour {prenom},\nPour ce que vous nous décrivez, il faut un avocat (être défendu ou représenté, divorcer, faire valoir vos droits, faire relire un contrat). C’est une prestation de l’avocate de l’organisation : dans « Mes demandes », touchez « Juridique et avocate », puis « Prendre rendez-vous avec l’avocate » ou « Faire relire un contrat ».\nNe racontez pas votre affaire dans l’application : vous en parlerez directement avec elle.\nElle vous présentera une convention d’honoraires avant tout engagement ; ses honoraires lui sont réglés directement, l’organisation ne perçoit rien. Vous restez libre de choisir un autre avocat.\nNous gardons votre demande ouverte pour tout ce qui relève de notre accompagnement.\n{accompagnant}',
   'L2b, décision du président du 27/12/2026 (inclus / prestation)', 'propose')
on conflict (cle) do nothing;

-- Une action de chaque sorte à l'étape 3 (solution) de chaque parcours du service « Démarches & droits »
insert into public.actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut)
select e.parcours_cle || '#inclus', e.parcours_cle, 3, 90, 'message', 'Inclus pour les membres : informer, conseiller, orienter (gratuit)', '{"juridique":"inclus"}'::jsonb, 'juridique:inclus', true, 'propose'
  from parcours_etapes e where e.parcours_cle like 'demarches:%' and e.ordre = 3
on conflict (cle) do nothing;
insert into public.actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut)
select e.parcours_cle || '#avocate', e.parcours_cle, 3, 91, 'message', 'Prestation de l’avocate : défense, divorce, procédure, contrat (rendez-vous)', '{"juridique":"prestation"}'::jsonb, 'juridique:prestation', true, 'propose'
  from parcours_etapes e where e.parcours_cle like 'demarches:%' and e.ordre = 3
on conflict (cle) do nothing;

-- §11 Droits ------------------------------------------------------------------------------------------------
-- Tables : aucune lecture ni écriture directe (ni anon, ni comptes connectés)
revoke all on public.ref_besoins, public.besoins_declares, public.besoins_accords, public.avocate_reglage, public.avocate_demandes from anon, authenticated;
grant all on public.ref_besoins, public.besoins_declares, public.besoins_accords, public.avocate_reglage, public.avocate_demandes to service_role;
-- Fonctions internes
revoke all on function public._scolaires(), public._scolarite_enfants(uuid), public._besoins_cibles(uuid, text, boolean), public._proposer_besoin(text),
  public._peut_ranger_besoins(), public._est_avocate(), public._regle_avocate(), public._titre_avocate(avocate_reglage),
  public._journal_avocate(text), public._lib_domaine_avocate(text, text, text), public._destinataires_ressource(ressources, jsonb)
  from public, anon, authenticated;
-- Fonctions appelées par le front (comptes connectés seulement ; chacune vérifie qui demande)
revoke all on function public.mes_besoins(), public.enregistrer_besoins(text[], boolean, text), public.besoins_du_pole(text),
  public.valider_besoin(text, text, text[]), public.ecarter_besoin(text), public.fusionner_besoin(text, text),
  public.envoyer_ressource(uuid, jsonb, boolean),
  public.avocate(), public.avocate_compteur(), public.demander_avocate(text, text, text, text[], text[], text, text, uuid),
  public.famille_avocate(uuid, text), public.mes_demandes_avocate(), public.demandes_avocate(),
  public.repondre_demande_avocate(uuid, text, timestamptz, text), public.orienter_vers_avocate(uuid, text, text),
  public.avocate_reglage_lire(), public.regler_avocate(jsonb)
  from public, anon;
grant execute on function public.mes_besoins(), public.enregistrer_besoins(text[], boolean, text), public.besoins_du_pole(text),
  public.valider_besoin(text, text, text[]), public.ecarter_besoin(text), public.fusionner_besoin(text, text),
  public.envoyer_ressource(uuid, jsonb, boolean),
  public.avocate(), public.avocate_compteur(), public.demander_avocate(text, text, text, text[], text[], text, text, uuid),
  public.famille_avocate(uuid, text), public.mes_demandes_avocate(), public.demandes_avocate(),
  public.repondre_demande_avocate(uuid, text, timestamptz, text), public.orienter_vers_avocate(uuid, text, text),
  public.avocate_reglage_lire(), public.regler_avocate(jsonb)
  to authenticated;
grant execute on all functions in schema public to service_role;

commit;

-- =====================================================================================================
-- CONTRÔLES (lecture seule, après application)
-- =====================================================================================================
-- 1. Aucune table nouvelle lisible directement, aucune politique :
--   select c.relname, c.relrowsecurity, has_table_privilege('anon', c.oid, 'select') anon_lit, has_table_privilege('authenticated', c.oid, 'select') membre_lit,
--          (select count(*) from pg_policy p where p.polrelid = c.oid) politiques
--     from pg_class c where c.relname in ('ref_besoins','besoins_declares','besoins_accords','avocate_reglage','avocate_demandes');
--   → relrowsecurity = t, anon_lit = f, membre_lit = f, politiques = 0 partout.
-- 2. Aucune fonction nouvelle exécutable par anon, toutes avec search_path fixé :
--   select p.proname, has_function_privilege('anon', p.oid, 'execute') anon, p.proconfig from pg_proc p
--    where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'besoin|avocate' or p.proname in ('_scolaires','_scolarite_enfants','_destinataires_ressource','envoyer_ressource'));
--   → anon = f ; proconfig contient search_path=…
-- 3. Les sept choix de base :  select code, libelle, poles, sante from ref_besoins order by ordre;
-- 4. Réglage de l'avocate :     select prenom, nom_exercice, barreau, affiche, profil_id is not null compte_lie, photo_url, site_web, instagram from avocate_reglage;
--    → Jessica, Afula, Paris, affiche = t ; compte_lie = t en production (profil 507862d9-…).
-- 5. Réponses types :           select count(*) from actions_types where cle like 'demarches:%#inclus' or cle like 'demarches:%#avocate';  → 2 × 10
-- 6. Journal sans nom ni domaine :  select action, acteur_id, acteur_nom, details from journal where objet = 'avocate' and action like 'rdv_%' limit 5;
--    → acteur_id et acteur_nom vides, details = {}.
-- 7. Aperçu d'un envoi « CAF » (équipe Juridique) :
--    select envoyer_ressource('<id ressource juridique validée>', '{"cibles":["aide_caf"]}', true);   → {"essai":true,"destinataires":n}
--
-- RETOUR ARRIÈRE (dans une transaction, après une sauvegarde) :
--   1. Rejouer, depuis v8_L2_demandes_poles.sql, les définitions de _destinataires_ressource et envoyer_ressource (§ ressources)
--      ainsi que la section §15 Droits correspondante.
--   2. delete from actions_types where cle like 'demarches:%#inclus' or cle like 'demarches:%#avocate';
--      delete from modeles_reponse where cle in ('juridique:inclus','juridique:prestation');
--   3. update ressources set mise_en_avant = false, statut = 'archivee' where id = (select ressource_id from avocate_reglage);
--   4. drop function if exists public.regler_avocate(jsonb), public.avocate_reglage_lire(), public.orienter_vers_avocate(uuid, text, text),
--        public.repondre_demande_avocate(uuid, text, timestamptz, text), public.demandes_avocate(), public.mes_demandes_avocate(),
--        public.famille_avocate(uuid, text), public.demander_avocate(text, text, text, text[], text[], text, text, uuid),
--        public._lib_domaine_avocate(text, text, text), public._journal_avocate(text), public.avocate_compteur(), public.avocate(),
--        public._titre_avocate(avocate_reglage), public._regle_avocate(), public._est_avocate(),
--        public.fusionner_besoin(text, text), public.ecarter_besoin(text), public.valider_besoin(text, text, text[]), public.besoins_du_pole(text),
--        public._peut_ranger_besoins(), public.enregistrer_besoins(text[], boolean, text), public.mes_besoins(), public._proposer_besoin(text),
--        public._besoins_cibles(uuid, text, boolean), public._scolarite_enfants(uuid), public._scolaires();
--   5. drop table if exists public.avocate_demandes, public.avocate_reglage, public.besoins_accords, public.besoins_declares, public.ref_besoins;
--   (Les numéros DOS- déjà donnés restent consommés dans compteurs_dossiers : c'est voulu, un numéro ne resert jamais.)
