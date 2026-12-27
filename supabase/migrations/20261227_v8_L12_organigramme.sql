-- =====================================================================================================
-- V8 · Lot L12 : Organigramme (« Qui fait vivre la maison »)                              27/12/2026
-- Demande du président (27/12, 12 h 13) : le bureau, les pôles (responsables, adjoints, équipes), les instances,
-- les bénévoles et intervenants, avec photo, ce qu'ils font, leurs qualités, un mot sur eux. Mise à jour toute seule
-- au fil des arrivées. Espace membre seulement : rien de nominatif pour les visiteurs (aucun droit pour anon).
--
-- Ordre d'application : U → L0 → L1 → L4 → L2 → L2b → L3 → L6 → **L12** → données des portraits → L13. Une transaction, rejouable.
-- La composition n'est JAMAIS recopiée : elle se lit à chaque appel dans profils.fonction_bureau, pole_membres,
-- profils.benevole / intervenant (et volontariats validés si le lot L7 est passé), reglages.permanence_deces.
-- Les tables du lot ne gardent que la présentation (texte relu, photo, consentement, ordre) et les fiches sans compte.
--
-- Sections
--  §0  Rangement privé des photos « organigramme »
--  §1  Tables (fiches, instances, membres d'instance, bienvenues)
--  §2  Outils internes (droits, texte relu, libellés, une personne en JSON)
--  §3  Lecture : organigramme(), organigramme_personne()
--  §4  Ma présentation (Moi) : ma_presentation(), enregistrer_ma_presentation(), deposer_ma_photo(), retirer_ma_photo()
--  §5  Bienvenue dans l'équipe : déclencheurs d'arrivée et de départ, repondre_bienvenue()
--  §6  Back-office et « Vous voulez aider ? » : proposer_mon_aide(), org_aide_traitee(), org_bo(), org_relire(), org_enregistrer_fiche(), org_relier_compte(), org_supprimer_fiche(),
--      org_ordonner(), org_membre_instance(), org_mettre_en_avant()
--  §7  Photos : politiques du rangement
--  §8  Contenu de départ : les deux instances (statuts art. 16 et 17). Les portraits officiels (noms, textes) sont dans un
--      fichier à part, NON VERSIONNÉ (dépôt public) : v8_L12_donnees_portraits.sql, appliqué juste après celui-ci.
--  §9  Droits
--  §10 Notifications : catégories « organigramme.* » dans _categorie_notif (L3, intégration 2)
--  CONTRÔLES et RETOUR ARRIÈRE en fin de fichier.
-- =====================================================================================================
begin;

-- ===================================================================================== §0 Rangement
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('organigramme', 'organigramme', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  else   -- copie locale sans ces colonnes
    insert into storage.buckets (id, name, public) values ('organigramme', 'organigramme', false) on conflict (id) do update set public = false;
  end if;
end $$;

-- ===================================================================================== §1 Tables
create table if not exists public.organigramme_fiches (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid unique references public.profils(id) on delete set null,
  -- Fiche sans compte (créée par le secrétariat, reliée plus tard au compte) : nom et place dans l'organigramme
  prenom text check (length(prenom) <= 60),
  nom text check (length(nom) <= 80),
  feminin boolean not null default false,
  mineur_declare boolean not null default false,
  poste_bureau text check (poste_bureau in ('president','vice_president','secretaire','secretaire_adjoint','tresorier','tresorier_adjoint')),
  pole_id text references public.poles(id) on delete set null,
  pole_fonction text check (pole_fonction in ('responsable','adjoint','charge_mission','jeune_releve')),
  groupe text check (groupe in ('benevole','intervenant')),
  -- Présentation publiée (relue)
  nom_affiche text check (length(nom_affiche) <= 120),
  mission text check (length(mission) <= 200),
  ce_que_je_fais text check (length(ce_que_je_fais) <= 900),
  qualites text[] not null default '{}' check (cardinality(qualites) <= 8),
  mot text check (length(mot) <= 300),
  photo_chemin text,
  -- Proposition de la personne, en attente de relecture
  propose jsonb,
  propose_le timestamptz,
  photo_proposee text,
  photo_proposee_le timestamptz,
  refus_mot text check (length(refus_mot) <= 300),
  -- Consentement (bénévoles et intervenants) et ordre
  apparait boolean not null default true,
  bienvenue_ok boolean not null default true,
  ordre integer,
  source_cle text unique,              -- « portrait:… » (contenu de départ, jamais réécrit)
  relu_par uuid references public.profils(id) on delete set null,
  relu_le timestamptz,
  cree_par uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint organigramme_fiches_nom_ck check (profil_id is not null or (nullif(btrim(prenom), '') is not null)),
  constraint organigramme_fiches_pole_ck check ((pole_id is null) = (pole_fonction is null))
);
alter table public.organigramme_fiches enable row level security;

create table if not exists public.organigramme_instances (
  code text primary key,
  nom text not null,
  mission text not null,
  composition text,                    -- phrase montrée tant que personne n'est présenté
  ordre integer not null default 100
);
alter table public.organigramme_instances enable row level security;

create table if not exists public.organigramme_instance_membres (
  instance text not null references public.organigramme_instances(code) on delete cascade,
  fiche_id uuid not null references public.organigramme_fiches(id) on delete cascade,
  role text check (length(role) <= 60),
  ordre integer,
  primary key (instance, fiche_id)
);
alter table public.organigramme_instance_membres enable row level security;

create table if not exists public.organigramme_bienvenues (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid not null references public.profils(id) on delete cascade,
  equipe text not null check (equipe in ('pole','benevole','intervenant')),
  pole_id text references public.poles(id) on delete cascade,
  statut text not null default 'a_accepter' check (statut in ('a_accepter','acceptee','refusee','retiree')),
  publication_id uuid references public.publications(id) on delete set null,
  cree_le timestamptz not null default now(),
  repondu_le timestamptz
);
create unique index if not exists organigramme_bienvenues_u on public.organigramme_bienvenues (profil_id, equipe, coalesce(pole_id, '-'));
alter table public.organigramme_bienvenues enable row level security;

-- « Poste à pourvoir · Vous voulez aider ? » : la proposition arrive au secrétariat, au président et à la direction du pôle.
-- (Quand le lot L7 sera en ligne, le bouton mènera aussi à « Rejoindre les volontaires ».)
create table if not exists public.organigramme_aides (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid not null references public.profils(id) on delete cascade,
  pole_id text references public.poles(id) on delete set null,
  poste text check (length(poste) <= 60),
  mot text check (length(mot) <= 500),
  cree_le timestamptz not null default now(),
  traite_le timestamptz,
  traite_par uuid references public.profils(id) on delete set null
);
alter table public.organigramme_aides enable row level security;

-- ===================================================================================== §2 Outils internes
-- Lecteur : membre connecté, compte actif, charte signée.
create or replace function public._org_lecteur() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select auth.uid() is not null and a_signe_charte() and _profil_actif(auth.uid());
$$;

-- Relecture des présentations : le secrétariat et le président (décision du président).
create or replace function public._org_relecteur() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select auth.uid() is not null and _profil_actif(auth.uid())
     and (est_secretariat() or exists (select 1 from profils where id = auth.uid() and fonction_bureau = 'president'));
$$;

-- Écran du back-office : relecteurs, gouvernement, équipe Communication (mise en avant). Les actions ont leur propre garde.
create or replace function public._org_bo_lecteur() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select _org_relecteur() or (auth.uid() is not null and _profil_actif(auth.uid())
     and (est_gouvernement() or est_direction_bureau() or est_equipe_pole('communication')));
$$;

-- Le texte d'une présentation : ni numéro, ni adresse, ni lien, ni mot blessant. null = accepté, sinon la raison.
create or replace function public._org_texte_refus(t text) returns text
language plpgsql immutable set search_path to 'public' as $$
declare s text := coalesce(t, '');
begin
  if exists (select 1 from regexp_matches(s, '\+?\d[\d .\-/]*\d', 'g') m where length(regexp_replace(m[1], '\D', '', 'g')) >= 9) then
    return 'Pas de numéro dans une présentation (téléphone ou autre) : les membres vous écrivent avec le bouton « Écrire ».';
  end if;
  if s ~* '[[:alnum:]._%+\-]+@[[:alnum:].\-]+\.[a-z]{2,}' then
    return 'Pas d’adresse e-mail dans une présentation : les membres vous écrivent avec le bouton « Écrire ».';
  end if;
  if s ~* '(https?://|www\.)' then return 'Pas de lien dans une présentation.'; end if;
  if s ~* '\m(con|conne|connard|connasse|salope|salaud|pute|putain|encul\w*|b[aâ]tard|merde|niqu\w*|fdp|pd|abruti\w*|d[ée]bile|cr[ée]tin\w*|bouffon)s?\M' then
    return 'Ce texte contient un mot qui peut blesser : merci de le reformuler.';
  end if;
  return null;
end $$;

create or replace function public._org_nettoyer(t text, n int) returns text
language sql immutable set search_path to 'public' as $$
  select nullif(left(btrim(regexp_replace(coalesce(t, ''), '[[:cntrl:]]+', ' ', 'g')), n), '');
$$;

-- Féminin d'après la fiche de la personne (personnes.sexe), sinon la fiche sans compte.
create or replace function public._org_feminin(p_profil uuid, p_fiche organigramme_fiches) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select x.sexe = 'F' from personnes x where x.profil_id = p_profil and not x.efface limit 1), p_fiche.feminin, false);
$$;

create or replace function public._org_lib_bureau(p text, f boolean) returns text
language sql immutable set search_path to 'public' as $$
  select case p when 'president' then case when f then 'Présidente' else 'Président' end
                when 'vice_president' then case when f then 'Vice-présidente' else 'Vice-président' end
                when 'secretaire' then 'Secrétaire'
                when 'secretaire_adjoint' then case when f then 'Secrétaire adjointe' else 'Secrétaire adjoint' end
                when 'tresorier' then case when f then 'Trésorière' else 'Trésorier' end
                when 'tresorier_adjoint' then case when f then 'Trésorière adjointe' else 'Trésorier adjoint' end end;
$$;

create or replace function public._org_lib_pole(p text, f boolean) returns text
language sql immutable set search_path to 'public' as $$
  select case p when 'responsable' then 'Responsable du pôle'
                when 'adjoint' then case when f then 'Adjointe' else 'Adjoint' end
                when 'charge_mission' then case when f then 'Chargée de mission' else 'Chargé de mission' end
                when 'jeune_releve' then 'Jeune de la relève' end;
$$;

-- Famille d'un mineur : lui-même, ses parents, son foyer (même règle que photo_visible).
create or replace function public._org_famille_de(p_profil uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select auth.uid() = p_profil or exists (
    select 1 from personnes x where x.profil_id = p_profil and not x.efface
       and (_gere_personne_famille(x.id) or meme_foyer(x.id)));
$$;

-- Une personne de l'organigramme, en JSON, pour la personne connectée.
--  p_profil : le compte (null pour une fiche sans compte) ; p_fiche : la fiche (peut être vide) ; p_fonction : libellé.
--  Jamais : téléphone, e-mail, adresse, date de naissance, lien d'alliance. Mineur : prénom et initiale, photo pour sa famille seulement.
create or replace function public._org_p(p_profil uuid, p_fiche uuid, p_fonction text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare f organigramme_fiches; pr profils; mineur boolean; prenom text; nom text; v_nom text; photo text; fem boolean; ecrire boolean := false; avocate boolean := false;
begin
  if p_fiche is not null then select * into f from organigramme_fiches where id = p_fiche; end if;
  if f.id is null and p_profil is not null then select * into f from organigramme_fiches where profil_id = p_profil; end if;
  if p_profil is not null then
    select * into pr from profils where id = p_profil;
    if pr.id is null then return null; end if;
    prenom := btrim(coalesce(pr.prenom, '')); nom := btrim(coalesce(nullif(pr.nom_usage, ''), pr.nom, ''));
    mineur := est_mineur(p_profil);
    ecrire := p_profil <> auth.uid() and est_mineur(auth.uid()) = mineur and _profil_actif(p_profil);
    if to_regclass('public.avocate_reglage') is not null then
      execute 'select exists (select 1 from avocate_reglage where profil_id = $1 and coalesce(affiche, false))' into avocate using p_profil;
    end if;
  else
    prenom := btrim(coalesce(f.prenom, '')); nom := btrim(coalesce(f.nom, ''));
    mineur := f.mineur_declare;
  end if;
  fem := _org_feminin(p_profil, f);
  if mineur then
    v_nom := prenom || case when nom <> '' then ' ' || upper(left(nom, 1)) || '.' else '' end;
    photo := case when p_profil is not null and _org_famille_de(p_profil) then f.photo_chemin end;
  else
    v_nom := coalesce(f.nom_affiche, nullif(btrim(prenom || ' ' || nom), ''), 'Membre de la maison');
    photo := f.photo_chemin;
  end if;
  return jsonb_build_object(
    'cle', coalesce(p_profil, f.id), 'profil_id', p_profil, 'fiche_id', f.id,
    'nom', v_nom, 'prenom', prenom,
    'initiales', upper(left(prenom, 1) || left(nom, 1)),
    'mineur', mineur, 'feminin', fem, 'photo', photo, 'fonction', p_fonction,
    'mission', case when mineur then null else f.mission end,
    'texte', f.ce_que_je_fais, 'qualites', to_jsonb(coalesce(f.qualites, '{}')), 'mot', f.mot,
    'ecrire', ecrire, 'avocate', avocate, 'sans_compte', p_profil is null,
    'moi', p_profil is not null and p_profil = auth.uid());
end $$;

-- Familles de volontaires validées (lot L7), si la table existe ; sinon tableau vide.
create or replace function public._org_familles_volontaire(p_profil uuid) returns text[]
language plpgsql stable security definer set search_path to 'public' as $$
declare r text[];
begin
  if to_regclass('public.volontariats') is null then return '{}'; end if;
  execute 'select coalesce(array_agg(distinct famille order by famille), ''{}'') from volontariats where profil_id = $1 and statut = ''valide''' into r using p_profil;
  return r;
end $$;

-- Membres d'un pôle visibles (comptes actifs, charte signée)
create or replace function public._org_membre_visible(p uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from profils where id = p and charte_signee_le is not null) and _profil_actif(p);
$$;

-- Une fiche est visible des autres membres : par une fonction (bureau, pôle, instance), ou comme bénévole / intervenant
-- qui accepte d'apparaître. Sert aux photos (rangement) et à la fiche détaillée.
create or replace function public._org_fiche_visible(p_fiche uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from organigramme_fiches f left join profils p on p.id = f.profil_id
    where f.id = p_fiche and (
      exists (select 1 from organigramme_instance_membres m where m.fiche_id = f.id
               and (f.profil_id is null or _org_membre_visible(f.profil_id)))
      or (f.profil_id is null and (f.poste_bureau is not null or f.pole_id is not null or (f.groupe is not null and f.apparait)))
      or (f.profil_id is not null and _org_membre_visible(f.profil_id)
          and (p.fonction_bureau is not null or exists (select 1 from pole_membres m where m.profil_id = f.profil_id)
               or (f.apparait and (coalesce(p.benevole, false) or coalesce(p.intervenant, false)))))));
$$;

-- ===================================================================================== §3 Lecture
create or replace function public.organigramme() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare bureau jsonb := '[]'; poles jsonb := '[]'; inst jsonb := '[]'; benev jsonb := '[]'; perma jsonb := '[]';
        x record; pe jsonb; postes text[] := array['president','vice_president','secretaire','secretaire_adjoint','tresorier','tresorier_adjoint'];
        po text; resp jsonb; adj jsonb; eq jsonb; ids uuid[]; g record;
begin
  if not _org_lecteur() then raise exception 'L’organigramme est réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;

  -- Le bureau : la fonction posée en base prime ; une fiche sans compte peut occuper un poste vacant.
  foreach po in array postes loop
    select coalesce(jsonb_agg(z.j order by z.o, z.n), '[]') into pe from (
      select _org_p(p.id, null, _org_lib_bureau(po, _org_feminin(p.id, f))) j, coalesce(f.ordre, 0) o, p.prenom n
        from profils p left join organigramme_fiches f on f.profil_id = p.id
       where p.fonction_bureau = po and _org_membre_visible(p.id)
      union all
      select _org_p(null, f.id, _org_lib_bureau(po, f.feminin)), coalesce(f.ordre, 0), f.prenom
        from organigramme_fiches f where f.profil_id is null and f.poste_bureau = po
    ) z where z.j is not null;
    if jsonb_array_length(pe) > 0 or po in ('president','vice_president','secretaire','tresorier') then
      bureau := bureau || jsonb_build_object('poste', po, 'libelle', _org_lib_bureau(po, false), 'personnes', pe, 'a_pourvoir', jsonb_array_length(pe) = 0);
    end if;
  end loop;

  -- Les pôles
  for x in select o.id, o.nom, o.mission from poles o where coalesce(o.actif, true) order by o.ordre, o.nom loop
    select coalesce(jsonb_agg(z.j order by z.o, z.n), '[]') into resp from (
      select _org_p(m.profil_id, null, _org_lib_pole('responsable', false)) j, coalesce(f.ordre, 0) o, p.prenom n
        from pole_membres m join profils p on p.id = m.profil_id left join organigramme_fiches f on f.profil_id = p.id
       where m.pole_id = x.id and m.fonction = 'responsable' and _org_membre_visible(m.profil_id)
      union all
      select _org_p(null, f.id, _org_lib_pole('responsable', f.feminin)), coalesce(f.ordre, 0), f.prenom
        from organigramme_fiches f where f.profil_id is null and f.pole_id = x.id and f.pole_fonction = 'responsable') z where z.j is not null;
    select coalesce(jsonb_agg(z.j order by z.o, z.n), '[]') into adj from (
      select _org_p(m.profil_id, null, _org_lib_pole('adjoint', _org_feminin(m.profil_id, f))) j, coalesce(f.ordre, 0) o, p.prenom n
        from pole_membres m join profils p on p.id = m.profil_id left join organigramme_fiches f on f.profil_id = p.id
       where m.pole_id = x.id and m.fonction = 'adjoint' and _org_membre_visible(m.profil_id)
      union all
      select _org_p(null, f.id, _org_lib_pole('adjoint', f.feminin)), coalesce(f.ordre, 0), f.prenom
        from organigramme_fiches f where f.profil_id is null and f.pole_id = x.id and f.pole_fonction = 'adjoint') z where z.j is not null;
    select coalesce(jsonb_agg(z.j order by z.r, z.o, z.n), '[]') into eq from (
      select _org_p(m.profil_id, null, _org_lib_pole(m.fonction::text, _org_feminin(m.profil_id, f))) j,
             case m.fonction when 'charge_mission' then 1 else 2 end r, coalesce(f.ordre, 0) o, p.prenom n
        from pole_membres m join profils p on p.id = m.profil_id left join organigramme_fiches f on f.profil_id = p.id
       where m.pole_id = x.id and m.fonction in ('charge_mission','jeune_releve') and _org_membre_visible(m.profil_id)
      union all
      select _org_p(null, f.id, _org_lib_pole(f.pole_fonction, f.feminin)), case f.pole_fonction when 'charge_mission' then 1 else 2 end, coalesce(f.ordre, 0), f.prenom
        from organigramme_fiches f where f.profil_id is null and f.pole_id = x.id and f.pole_fonction in ('charge_mission','jeune_releve')) z where z.j is not null;
    poles := poles || jsonb_build_object('id', x.id, 'nom', x.nom, 'mission', x.mission,
      'responsables', resp, 'adjoints', adj, 'equipe', eq,
      'a_pourvoir', to_jsonb(array_remove(array[case when jsonb_array_length(resp) = 0 then 'responsable' end,
                                                 case when jsonb_array_length(adj) = 0 then 'adjoint' end], null)));
  end loop;

  -- Les instances (statuts art. 16 et 17). La commission compte d'office le trésorier (art. 16).
  for x in select * from organigramme_instances order by ordre, nom loop
    select coalesce(jsonb_agg(z.j order by z.o, z.n), '[]') into pe from (
      select _org_p(f.profil_id, f.id, coalesce(m.role, 'Membre')) j, coalesce(m.ordre, f.ordre, 50) o, coalesce(f.prenom, '') n
        from organigramme_instance_membres m join organigramme_fiches f on f.id = m.fiche_id
       where m.instance = x.code and (f.profil_id is null or _org_membre_visible(f.profil_id))
      union all
      select _org_p(p.id, null, _org_lib_bureau('tresorier', _org_feminin(p.id, null::organigramme_fiches)) || ', membre de droit'), 0, p.prenom
        from profils p where x.code = 'commission_solidarite' and p.fonction_bureau = 'tresorier' and _org_membre_visible(p.id)
         and not exists (select 1 from organigramme_instance_membres m join organigramme_fiches f on f.id = m.fiche_id
                          where m.instance = x.code and f.profil_id = p.id)
    ) z where z.j is not null;
    inst := inst || jsonb_build_object('code', x.code, 'nom', x.nom, 'mission', x.mission, 'composition', x.composition, 'membres', pe);
  end loop;

  -- Permanence décès (réglage du lot L2) : titulaire puis suppléant·e
  ids := coalesce((select array_agg(btrim(v)::uuid order by o) from reglages r,
                     unnest(string_to_array(r.valeur, ',')) with ordinality as t(v, o)
                    where r.cle = 'permanence_deces' and btrim(v) ~ '^[0-9a-f-]{36}$'), '{}');
  select coalesce(jsonb_agg(_org_p(u.id, null, case when u.o = 1 then 'Titulaire' else case when _org_feminin(u.id, null::organigramme_fiches) then 'Suppléante' else 'Suppléant' end end) order by u.o), '[]')
    into perma from unnest(ids) with ordinality as u(id, o) where _org_membre_visible(u.id);

  -- Bénévoles et intervenants : ceux qui acceptent d'apparaître (case cochée par défaut)
  for g in select * from (values ('evenements', 'L’équipe des événements', 1), ('accompagnants', 'Les accompagnants', 2),
                                 ('benevoles', 'Bénévoles de la maison', 3), ('intervenants', 'Les intervenants', 4)) v(k, l, o) order by o loop
    select coalesce(jsonb_agg(z.j order by z.o, z.n), '[]') into pe from (
      select _org_p(p.id, null, case g.k when 'evenements' then 'L’équipe des événements' when 'accompagnants' then 'Accompagnant'
                                          when 'intervenants' then case when _org_feminin(p.id, f) then 'Intervenante' else 'Intervenant' end
                                          else 'Bénévole' end) j, coalesce(f.ordre, 1000) o, p.prenom n
        from profils p left join organigramme_fiches f on f.profil_id = p.id
       where _org_membre_visible(p.id) and coalesce(f.apparait, true)
         and case g.k when 'intervenants' then coalesce(p.intervenant, false)
                      when 'benevoles' then coalesce(p.benevole, false) and cardinality(_org_familles_volontaire(p.id)) = 0
                      else coalesce(p.benevole, false) and g.k = any(_org_familles_volontaire(p.id)) end
      union all
      select _org_p(null, f.id, case when f.groupe = 'intervenant' then case when f.feminin then 'Intervenante' else 'Intervenant' end else 'Bénévole' end), coalesce(f.ordre, 1000), f.prenom
        from organigramme_fiches f
       where f.profil_id is null and f.apparait and ((g.k = 'intervenants' and f.groupe = 'intervenant') or (g.k = 'benevoles' and f.groupe = 'benevole'))
    ) z where z.j is not null;
    if jsonb_array_length(pe) > 0 then benev := benev || jsonb_build_object('groupe', g.k, 'libelle', g.l, 'personnes', pe); end if;
  end loop;

  return jsonb_build_object('bureau', bureau, 'poles', poles, 'instances', inst, 'permanence', perma, 'benevoles', benev,
    'moi', jsonb_build_object('profil_id', auth.uid(), 'relecteur', _org_relecteur(), 'bo', _org_bo_lecteur()),
    'lu_le', now());
end $$;

-- Une personne (clé = compte ou fiche sans compte), avec toutes ses places dans l'organigramme.
create or replace function public.organigramme_personne(p_cle uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare f organigramme_fiches; pid uuid; places jsonb := '[]'; j jsonb; pr profils;
begin
  if not _org_lecteur() then raise exception 'L’organigramme est réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  select * into pr from profils where id = p_cle;
  if pr.id is not null then pid := pr.id; select * into f from organigramme_fiches where profil_id = pid;
  else select * into f from organigramme_fiches where id = p_cle; pid := f.profil_id; end if;
  if pid is null and f.id is null then raise exception 'Personne introuvable.'; end if;
  if pid is not null then
    if not _org_membre_visible(pid) then raise exception 'Personne introuvable.'; end if;
    select * into pr from profils where id = pid;
    if pr.fonction_bureau is not null then places := places || jsonb_build_object('type', 'bureau', 'libelle', _org_lib_bureau(pr.fonction_bureau, _org_feminin(pid, f))); end if;
    places := places || coalesce((select jsonb_agg(jsonb_build_object('type', 'pole', 'pole_id', o.id, 'libelle', _org_lib_pole(m.fonction::text, _org_feminin(pid, f)), 'pole', o.nom) order by o.ordre)
                                    from pole_membres m join poles o on o.id = m.pole_id where m.profil_id = pid), '[]');
    if coalesce(f.apparait, true) then
      if pr.benevole then places := places || jsonb_build_object('type', 'benevole', 'libelle', 'Bénévole'); end if;
      if pr.intervenant then places := places || jsonb_build_object('type', 'intervenant', 'libelle', case when _org_feminin(pid, f) then 'Intervenante' else 'Intervenant' end); end if;
    end if;
  else
    if f.poste_bureau is not null then places := places || jsonb_build_object('type', 'bureau', 'libelle', _org_lib_bureau(f.poste_bureau, f.feminin)); end if;
    if f.pole_id is not null then places := places || jsonb_build_object('type', 'pole', 'pole_id', f.pole_id, 'libelle', _org_lib_pole(f.pole_fonction, f.feminin), 'pole', (select nom from poles where id = f.pole_id)); end if;
    if f.groupe is not null and f.apparait then places := places || jsonb_build_object('type', f.groupe, 'libelle', case when f.groupe = 'intervenant' then 'Intervenant' else 'Bénévole' end); end if;
  end if;
  places := places || coalesce((select jsonb_agg(jsonb_build_object('type', 'instance', 'libelle', coalesce(m.role, 'Membre'), 'instance', i.nom))
                                  from organigramme_instance_membres m join organigramme_instances i on i.code = m.instance where m.fiche_id = f.id), '[]');
  -- Un bénévole qui a choisi de ne pas apparaître, sans autre fonction : invisible pour les autres
  if jsonb_array_length(places) = 0 and pid is distinct from auth.uid() then raise exception 'Personne introuvable.'; end if;
  j := _org_p(pid, f.id, coalesce(places->0->>'libelle', ''));
  return j || jsonb_build_object('places', places);
end $$;

-- ===================================================================================== §4 Ma présentation
-- Crée la fiche au besoin (pour déposer une photo) et rend ce que la personne voit d'elle-même.
create or replace function public.ma_presentation() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare f organigramme_fiches; pr profils; fonction boolean; benev boolean; b jsonb;
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  insert into organigramme_fiches (profil_id, cree_par) values (auth.uid(), auth.uid()) on conflict (profil_id) do nothing;
  select * into f from organigramme_fiches where profil_id = auth.uid();
  select * into pr from profils where id = auth.uid();
  fonction := pr.fonction_bureau is not null or exists (select 1 from pole_membres where profil_id = pr.id);
  benev := coalesce(pr.benevole, false) or coalesce(pr.intervenant, false);
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'equipe', x.equipe, 'pole', o.nom, 'statut', x.statut) order by x.cree_le desc), '[]') into b
    from organigramme_bienvenues x left join poles o on o.id = x.pole_id where x.profil_id = pr.id and x.statut = 'a_accepter';
  return jsonb_build_object(
    'fiche_id', f.id, 'mineur', est_mineur(pr.id),
    'par_fonction', fonction, 'benevole', benev,
    'apparait', f.apparait, 'bienvenue_ok', f.bienvenue_ok,
    'publie', jsonb_build_object('ce_que_je_fais', f.ce_que_je_fais, 'qualites', to_jsonb(f.qualites), 'mot', f.mot, 'mission', f.mission, 'photo', f.photo_chemin),
    'propose', f.propose, 'propose_le', f.propose_le, 'photo_proposee', f.photo_proposee, 'refus_mot', f.refus_mot,
    'bienvenues', b);
end $$;

-- La personne propose son texte ; il est visible après relecture (secrétariat ou président).
-- Le consentement (apparaître, bienvenue) s'applique tout de suite.
create or replace function public.enregistrer_ma_presentation(p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare f organigramme_fiches; t text; q text[]; m text; raison text; nouveau jsonb; change boolean;
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  insert into organigramme_fiches (profil_id, cree_par) values (auth.uid(), auth.uid()) on conflict (profil_id) do nothing;
  select * into f from organigramme_fiches where profil_id = auth.uid() for update;
  if p ? 'apparait' or p ? 'bienvenue_ok' then
    update organigramme_fiches set apparait = coalesce((p->>'apparait')::boolean, apparait),
                                   bienvenue_ok = coalesce((p->>'bienvenue_ok')::boolean, bienvenue_ok), maj_le = now()
     where id = f.id;
  end if;
  if p ? 'ce_que_je_fais' or p ? 'qualites' or p ? 'mot' then
    t := _org_nettoyer(p->>'ce_que_je_fais', 900);
    m := _org_nettoyer(p->>'mot', 300);
    q := coalesce(array(select min(y) from (select _org_nettoyer(e, 40) y, o
                    from jsonb_array_elements_text(coalesce(p->'qualites', '[]')) with ordinality as a(e, o)) s
                   where y is not null group by lower(y) order by min(o)), '{}');
    if cardinality(q) > 8 then raise exception 'Huit qualités au plus.'; end if;
    raison := coalesce(_org_texte_refus(t), _org_texte_refus(m), _org_texte_refus(array_to_string(q, ' ')));
    if raison is not null then raise exception '%', raison; end if;
    nouveau := jsonb_build_object('ce_que_je_fais', t, 'qualites', to_jsonb(q), 'mot', m);
    change := t is distinct from f.ce_que_je_fais or q is distinct from f.qualites or m is distinct from f.mot;
    if change then
      update organigramme_fiches set propose = nouveau, propose_le = now(), refus_mot = null, maj_le = now() where id = f.id;
      perform notifier(array(select id from profils where (fonction_bureau in ('secretaire','secretaire_adjoint','president')) and _profil_actif(id)),
                       'organigramme.relire', 'Une présentation à relire', 'Une présentation de l’organigramme attend votre relecture.',
                       '/admin#organigramme', 'org-relire:' || f.id || ':' || to_char(now(), 'YYYYMMDDHH24'), 1::smallint, false);
    else
      update organigramme_fiches set propose = null, propose_le = null where id = f.id;
    end if;
  end if;
  return ma_presentation();
end $$;

-- Photo déposée dans « organigramme/<fiche>/… » : visible après relecture (photo réelle de la personne, jamais générée).
create or replace function public.deposer_ma_photo(p_chemin text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare f organigramme_fiches;
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  select * into f from organigramme_fiches where profil_id = auth.uid();
  if f.id is null or p_chemin is null or split_part(p_chemin, '/', 1) <> f.id::text or p_chemin !~* '\.(jpe?g|png|webp)$' or p_chemin ~ '\.\.' then
    raise exception 'Photo refusée : déposez une image JPEG, PNG ou WebP depuis votre présentation.';
  end if;
  update organigramme_fiches set photo_proposee = p_chemin, photo_proposee_le = now(), refus_mot = null, maj_le = now() where id = f.id;
  perform notifier(array(select id from profils where fonction_bureau in ('secretaire','secretaire_adjoint','president') and _profil_actif(id)),
                   'organigramme.relire', 'Une photo à relire', 'Une photo de l’organigramme attend votre relecture.',
                   '/admin#organigramme', 'org-photo:' || f.id || ':' || to_char(now(), 'YYYYMMDDHH24'), 1::smallint, false);
  return ma_presentation();
end $$;

-- Retirer sa photo : immédiat, sans relecture.
create or replace function public.retirer_ma_photo() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  update organigramme_fiches set photo_chemin = null, photo_proposee = null, photo_proposee_le = null, maj_le = now() where profil_id = auth.uid();
  return ma_presentation();
end $$;

-- ===================================================================================== §5 Bienvenue dans l'équipe
-- Arrivée dans une équipe : on propose à la personne (adulte) une carte « Bienvenue » sur l'accueil, si elle l'accepte.
create or replace function public._org_arrivee(p_profil uuid, p_equipe text, p_pole text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_nom text; v_titre text;
begin
  if p_profil is null or not _org_membre_visible(p_profil) or est_mineur(p_profil) then return; end if;
  if exists (select 1 from organigramme_fiches where profil_id = p_profil and (not bienvenue_ok or (p_equipe <> 'pole' and not apparait))) then return; end if;
  insert into organigramme_bienvenues (profil_id, equipe, pole_id, statut)
  values (p_profil, p_equipe, p_pole, 'a_accepter')
  on conflict (profil_id, equipe, coalesce(pole_id, '-')) do update set statut = 'a_accepter', cree_le = now(), repondu_le = null
    where organigramme_bienvenues.statut in ('retiree')
  returning id into v_id;
  if v_id is null then return; end if;
  select nom into v_nom from poles where id = p_pole;
  v_titre := case p_equipe when 'pole' then 'Bienvenue dans l’équipe du pôle ' || coalesce(v_nom, '') || ' !'
                           when 'intervenant' then 'Bienvenue parmi les intervenants de la maison !'
                           else 'Bienvenue parmi les bénévoles de la maison !' end;
  perform notifier(array[p_profil], 'organigramme.bienvenue', v_titre,
    'Vous apparaissez dans l’organigramme. Acceptez-vous que la maison vous souhaite la bienvenue sur l’accueil ? Vous pouvez aussi écrire votre présentation.',
    '/espace#organigramme/moi', 'org-bienvenue:' || v_id, 1::smallint, false);
exception when others then
  raise log '_org_arrivee : %', sqlerrm;
end $$;

-- Départ : la carte de bienvenue quitte l'accueil (la personne disparaît de l'organigramme d'elle-même).
create or replace function public._org_depart(p_profil uuid, p_equipe text, p_pole text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare b record;
begin
  for b in select * from organigramme_bienvenues where profil_id = p_profil and equipe = p_equipe and coalesce(pole_id, '-') = coalesce(p_pole, '-')
                                                   and statut in ('a_accepter','acceptee') loop
    if b.publication_id is not null then
      update accueil_une set retire_le = now(), retire_par = auth.uid() where objet = 'publication' and objet_id = b.publication_id and retire_le is null;
      update publications set publie = false where id = b.publication_id;
    end if;
    update organigramme_bienvenues set statut = 'retiree' where id = b.id;
  end loop;
exception when others then
  raise log '_org_depart : %', sqlerrm;
end $$;

create or replace function public._org_trg_pole_membres() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then perform _org_arrivee(new.profil_id, 'pole', new.pole_id);
  elsif tg_op = 'DELETE' then perform _org_depart(old.profil_id, 'pole', old.pole_id);
  elsif tg_op = 'UPDATE' and (new.pole_id is distinct from old.pole_id or new.profil_id is distinct from old.profil_id) then
    perform _org_depart(old.profil_id, 'pole', old.pole_id); perform _org_arrivee(new.profil_id, 'pole', new.pole_id);
  end if;
  return null;
end $$;
drop trigger if exists zz_org_pole_membres on public.pole_membres;
create trigger zz_org_pole_membres after insert or update or delete on public.pole_membres
  for each row execute function public._org_trg_pole_membres();

create or replace function public._org_trg_profils() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(new.benevole, false) and not coalesce(old.benevole, false) then perform _org_arrivee(new.id, 'benevole', null); end if;
  if coalesce(old.benevole, false) and not coalesce(new.benevole, false) then perform _org_depart(new.id, 'benevole', null); end if;
  if coalesce(new.intervenant, false) and not coalesce(old.intervenant, false) then perform _org_arrivee(new.id, 'intervenant', null); end if;
  if coalesce(old.intervenant, false) and not coalesce(new.intervenant, false) then perform _org_depart(new.id, 'intervenant', null); end if;
  -- Sortie, décès, effacement, suspension : les cartes de bienvenue quittent l'accueil
  if (new.sortie_le is not null and old.sortie_le is null) or (new.decede_le is not null and old.decede_le is null)
     or (new.efface_le is not null and old.efface_le is null) or (new.statut = 'suspendue' and old.statut is distinct from 'suspendue') then
    perform _org_depart(new.id, b.equipe, b.pole_id) from organigramme_bienvenues b where b.profil_id = new.id and b.statut in ('a_accepter','acceptee');
  end if;
  return null;
end $$;
drop trigger if exists zz_org_profils on public.profils;
create trigger zz_org_profils after update of benevole, intervenant, sortie_le, decede_le, efface_le, statut on public.profils
  for each row execute function public._org_trg_profils();

-- Publication « Bienvenue » (membres seulement, jamais publique) ; réutilisée si elle existe déjà.
create or replace function public._org_publication_bienvenue(p_profil uuid, p_equipe text, p_pole text, p_auteur uuid) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_nom text; v_pole text; f organigramme_fiches; fem boolean; v_titre text; v_resume text;
begin
  select * into f from organigramme_fiches where profil_id = p_profil;
  fem := _org_feminin(p_profil, f);
  select coalesce(f.nom_affiche, btrim(coalesce(prenom, '') || ' ' || coalesce(nullif(nom_usage, ''), nom, ''))) into v_nom from profils where id = p_profil;
  select nom into v_pole from poles where id = p_pole;
  v_titre := left(case p_equipe when 'pole' then 'Bienvenue à ' || v_nom || ' dans l’équipe du pôle ' || coalesce(v_pole, '')
                                when 'intervenant' then 'Bienvenue à ' || v_nom || ' parmi les intervenants de la maison'
                                else 'Bienvenue à ' || v_nom || ' parmi les bénévoles de la maison' end, 200);
  v_resume := coalesce(left(f.ce_que_je_fais, 280),
                       case when fem then 'Elle' else 'Il' end || ' donne de son temps à la maison. Découvrez sa présentation dans l’organigramme.');
  insert into publications (titre, resume, public, publie, publie_le, pole_id, rubrique, action, action_libelle, action_url, auteur_id)
  values (v_titre, v_resume, false, true, now(), p_pole, 'information', 'lien', 'Voir sa présentation', '/espace#organigramme/' || p_profil, p_auteur)
  returning id into v_id;
  return v_id;
end $$;

-- La personne répond à la proposition de bienvenue.
create or replace function public.repondre_bienvenue(p_id uuid, p_oui boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare b organigramme_bienvenues; v_pub uuid; encore boolean;
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  select * into b from organigramme_bienvenues where id = p_id and profil_id = auth.uid() for update;
  if b.id is null then raise exception 'Proposition introuvable.'; end if;
  if b.statut <> 'a_accepter' then return ma_presentation(); end if;
  encore := case b.equipe when 'pole' then exists (select 1 from pole_membres where profil_id = b.profil_id and pole_id = b.pole_id)
                          when 'benevole' then (select benevole from profils where id = b.profil_id)
                          else (select intervenant from profils where id = b.profil_id) end;
  if not coalesce(p_oui, false) or not coalesce(encore, false) then
    update organigramme_bienvenues set statut = 'refusee', repondu_le = now() where id = b.id;
    return ma_presentation();
  end if;
  v_pub := _org_publication_bienvenue(b.profil_id, b.equipe, b.pole_id, auth.uid());
  insert into accueil_une (objet, objet_id, pole_id, public, fin, par)
  values ('publication', v_pub, b.pole_id, false, ((_auj_paris() + 15)::timestamp at time zone 'Europe/Paris'), auth.uid())
  on conflict (objet, objet_id) do nothing;
  update organigramme_bienvenues set statut = 'acceptee', repondu_le = now(), publication_id = v_pub where id = b.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'bienvenue sur l’accueil', 'organigramme', b.id::text, jsonb_build_object('equipe', b.equipe, 'pole', b.pole_id));
  return ma_presentation();
end $$;

-- ===================================================================================== §6 Back-office
-- Tout ce que l'écran « Organigramme » montre : présentations à relire, fiches, personnes visibles sans fiche, instances.
create or replace function public.org_bo() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare rel boolean := _org_relecteur();
begin
  if not _org_bo_lecteur() then raise exception 'Réservé au secrétariat, à la présidence et à la Communication.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'relecteur', rel,
    'a_relire', case when rel then coalesce((select jsonb_agg(jsonb_build_object(
        'fiche_id', f.id, 'profil_id', f.profil_id,
        'nom', coalesce(f.nom_affiche, btrim(coalesce(p.prenom, f.prenom, '') || ' ' || coalesce(p.nom, f.nom, ''))),
        'mineur', case when f.profil_id is null then f.mineur_declare else est_mineur(f.profil_id) end,
        'avant', jsonb_build_object('ce_que_je_fais', f.ce_que_je_fais, 'qualites', to_jsonb(f.qualites), 'mot', f.mot, 'photo', f.photo_chemin),
        'propose', f.propose, 'photo_proposee', f.photo_proposee, 'depuis', least(f.propose_le, f.photo_proposee_le)) order by least(f.propose_le, f.photo_proposee_le))
      from organigramme_fiches f left join profils p on p.id = f.profil_id
     where f.propose is not null or f.photo_proposee is not null), '[]') else '[]' end,
    'fiches', coalesce((select jsonb_agg(jsonb_build_object(
        'fiche_id', f.id, 'profil_id', f.profil_id, 'prenom', coalesce(p.prenom, f.prenom), 'nom', coalesce(p.nom, f.nom),
        'nom_affiche', f.nom_affiche, 'feminin', f.feminin, 'mineur', case when f.profil_id is null then f.mineur_declare else est_mineur(f.profil_id) end,
        'poste_bureau', f.poste_bureau, 'pole_id', f.pole_id, 'pole_fonction', f.pole_fonction, 'groupe', f.groupe,
        'fonction_base', p.fonction_bureau, 'poles_base', (select coalesce(jsonb_agg(jsonb_build_object('pole_id', m.pole_id, 'fonction', m.fonction)), '[]') from pole_membres m where m.profil_id = p.id),
        'benevole', coalesce(p.benevole, false), 'intervenant', coalesce(p.intervenant, false),
        'mission', f.mission, 'ce_que_je_fais', f.ce_que_je_fais, 'qualites', to_jsonb(f.qualites), 'mot', f.mot,
        'photo', f.photo_chemin, 'apparait', f.apparait, 'bienvenue_ok', f.bienvenue_ok, 'ordre', f.ordre,
        'instances', (select coalesce(jsonb_agg(jsonb_build_object('code', m.instance, 'role', m.role)), '[]') from organigramme_instance_membres m where m.fiche_id = f.id),
        'a_relire', f.propose is not null or f.photo_proposee is not null, 'source', f.source_cle)
      order by f.profil_id is not null, coalesce(p.prenom, f.prenom))
      from organigramme_fiches f left join profils p on p.id = f.profil_id
     where f.profil_id is null or f.ce_que_je_fais is not null or f.mission is not null or f.photo_chemin is not null
        or f.propose is not null or f.photo_proposee is not null or f.ordre is not null or f.source_cle is not null or not f.apparait), '[]'),
    'aides', case when rel then coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'profil_id', a.profil_id, 'nom', nom_affiche(a.profil_id),
        'pole', o.nom, 'pole_id', a.pole_id, 'poste', a.poste, 'mot', a.mot, 'cree_le', a.cree_le) order by a.cree_le)
      from organigramme_aides a left join poles o on o.id = a.pole_id where a.traite_le is null), '[]') else '[]' end,
    'instances', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'nom', nom) order by ordre), '[]') from organigramme_instances),
    'poles', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nom', nom) order by ordre), '[]') from poles where coalesce(actif, true)));
end $$;

-- Relire une proposition : publier (texte et/ou photo) ou la refuser avec un mot. La personne est prévenue.
create or replace function public.org_relire(p_fiche uuid, p_accepter boolean, p_mot text default null, p_quoi text default 'tout') returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare f organigramme_fiches; raison text;
begin
  if not _org_relecteur() then raise exception 'Réservé au secrétariat et au président.' using errcode = '42501'; end if;
  select * into f from organigramme_fiches where id = p_fiche for update;
  if f.id is null then raise exception 'Fiche introuvable.'; end if;
  if coalesce(p_quoi, 'tout') not in ('tout','texte','photo') then raise exception 'Choix inconnu.'; end if;
  if p_accepter then
    if p_quoi in ('tout','texte') and f.propose is not null then
      raison := coalesce(_org_texte_refus(f.propose->>'ce_que_je_fais'), _org_texte_refus(f.propose->>'mot'));
      if raison is not null then raise exception '%', raison; end if;
      update organigramme_fiches set ce_que_je_fais = f.propose->>'ce_que_je_fais', mot = f.propose->>'mot',
             qualites = coalesce(array(select jsonb_array_elements_text(f.propose->'qualites')), '{}'),
             propose = null, propose_le = null where id = f.id;
    end if;
    if p_quoi in ('tout','photo') and f.photo_proposee is not null then
      update organigramme_fiches set photo_chemin = f.photo_proposee, photo_proposee = null, photo_proposee_le = null where id = f.id;
    end if;
    update organigramme_fiches set relu_par = auth.uid(), relu_le = now(), refus_mot = null, maj_le = now() where id = f.id;
    perform notifier(array[f.profil_id], 'organigramme.relu', 'Votre présentation est en ligne', 'Elle apparaît maintenant dans l’organigramme. Merci !',
                     '/espace#organigramme/moi', 'org-relu:' || f.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 1::smallint, false);
  else
    if _org_nettoyer(p_mot, 300) is null then raise exception 'Écrivez un mot pour expliquer ce qu’il faut changer.'; end if;
    update organigramme_fiches set refus_mot = _org_nettoyer(p_mot, 300),
           propose = case when p_quoi in ('tout','texte') then null else propose end, propose_le = case when p_quoi in ('tout','texte') then null else propose_le end,
           photo_proposee = case when p_quoi in ('tout','photo') then null else photo_proposee end,
           photo_proposee_le = case when p_quoi in ('tout','photo') then null else photo_proposee_le end,
           relu_par = auth.uid(), relu_le = now(), maj_le = now() where id = f.id;
    perform notifier(array[f.profil_id], 'organigramme.a_revoir', 'Votre présentation est à revoir', _org_nettoyer(p_mot, 300),
                     '/espace#organigramme/moi', 'org-revoir:' || f.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 1::smallint, false);
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_accepter then 'présentation publiée' else 'présentation à revoir' end, 'organigramme', f.id::text, jsonb_build_object('quoi', p_quoi));
  return jsonb_build_object('ok', true);
end $$;

-- Créer ou modifier une fiche (le relecteur écrit directement le texte publié : il le relit en l'écrivant).
--  { fiche_id?, profil_id?, prenom, nom, feminin, mineur, poste_bureau, pole_id, pole_fonction, groupe,
--    nom_affiche, mission, ce_que_je_fais, qualites[], mot, photo, apparait }
create or replace function public.org_enregistrer_fiche(p jsonb) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := nullif(p->>'fiche_id', '')::uuid; v_profil uuid := nullif(p->>'profil_id', '')::uuid; f organigramme_fiches; raison text; q text[]; v_photo text;
begin
  if not _org_relecteur() then raise exception 'Réservé au secrétariat et au président.' using errcode = '42501'; end if;
  if v_id is null and v_profil is not null then select id into v_id from organigramme_fiches where profil_id = v_profil; end if;
  if v_id is null then
    if v_profil is not null then
      if not exists (select 1 from profils where id = v_profil) then raise exception 'Compte introuvable.'; end if;
      insert into organigramme_fiches (profil_id, cree_par) values (v_profil, auth.uid()) returning id into v_id;
    else
      if _org_nettoyer(p->>'prenom', 60) is null then raise exception 'Indiquez au moins le prénom.'; end if;
      insert into organigramme_fiches (prenom, cree_par) values (_org_nettoyer(p->>'prenom', 60), auth.uid()) returning id into v_id;
    end if;
  end if;
  select * into f from organigramme_fiches where id = v_id for update;
  if f.id is null then raise exception 'Fiche introuvable.'; end if;
  q := case when p ? 'qualites' then coalesce(array(select y from (select _org_nettoyer(e, 40) y from jsonb_array_elements_text(p->'qualites') e) s where y is not null), '{}') else f.qualites end;
  if cardinality(q) > 8 then raise exception 'Huit qualités au plus.'; end if;
  raison := coalesce(_org_texte_refus(p->>'ce_que_je_fais'), _org_texte_refus(p->>'mot'), _org_texte_refus(p->>'mission'),
                     _org_texte_refus(p->>'nom_affiche'), _org_texte_refus(array_to_string(q, ' ')));
  if raison is not null then raise exception '%', raison; end if;
  v_photo := case when p ? 'photo' then nullif(p->>'photo', '') else f.photo_chemin end;
  if v_photo is not null and v_photo is distinct from f.photo_chemin
     and (split_part(v_photo, '/', 1) <> f.id::text or v_photo !~* '\.(jpe?g|png|webp)$' or v_photo ~ '\.\.') then
    raise exception 'Photo refusée : déposez une image JPEG, PNG ou WebP depuis cette fiche.';
  end if;
  if (p->>'poste_bureau') is not null and f.profil_id is not null then
    raise exception 'La fonction d’une personne qui a un compte se change dans « Équipe et rôles ».';
  end if;
  update organigramme_fiches set
    prenom = case when f.profil_id is null and p ? 'prenom' then coalesce(_org_nettoyer(p->>'prenom', 60), prenom) else prenom end,
    nom = case when f.profil_id is null and p ? 'nom' then _org_nettoyer(p->>'nom', 80) else nom end,
    feminin = coalesce((p->>'feminin')::boolean, feminin),
    mineur_declare = case when f.profil_id is null then coalesce((p->>'mineur')::boolean, mineur_declare) else false end,
    poste_bureau = case when f.profil_id is null and p ? 'poste_bureau' then nullif(p->>'poste_bureau', '') else poste_bureau end,
    pole_id = case when f.profil_id is null and p ? 'pole_id' then nullif(p->>'pole_id', '') else pole_id end,
    pole_fonction = case when f.profil_id is null and p ? 'pole_id' then case when nullif(p->>'pole_id', '') is null then null else coalesce(nullif(p->>'pole_fonction', ''), 'charge_mission') end else pole_fonction end,
    groupe = case when f.profil_id is null and p ? 'groupe' then nullif(p->>'groupe', '') else groupe end,
    nom_affiche = case when p ? 'nom_affiche' then _org_nettoyer(p->>'nom_affiche', 120) else nom_affiche end,
    mission = case when p ? 'mission' then _org_nettoyer(p->>'mission', 200) else mission end,
    ce_que_je_fais = case when p ? 'ce_que_je_fais' then _org_nettoyer(p->>'ce_que_je_fais', 900) else ce_que_je_fais end,
    mot = case when p ? 'mot' then _org_nettoyer(p->>'mot', 300) else mot end,
    qualites = q, photo_chemin = v_photo,
    apparait = coalesce((p->>'apparait')::boolean, apparait),
    relu_par = auth.uid(), relu_le = now(), maj_le = now()
   where id = v_id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'fiche de l’organigramme enregistrée', 'organigramme', v_id::text, jsonb_build_object('sans_compte', f.profil_id is null));
  return v_id;
exception when check_violation then
  raise exception 'Fiche incomplète ou poste inconnu : vérifiez le prénom et la place dans l’organigramme.';
end $$;

-- Relier une fiche sans compte au compte de la personne, quand elle en a un. Si le compte avait déjà une fiche vide,
-- elle est remplacée. Intégration 2 (décision du président, 27/12, 13 h 49) : une fiche sans compte peut porter
-- une place au bureau ET une place dans un pôle. À la liaison, ces places passent dans la base (profils.fonction_bureau
-- par definir_acces, pole_membres par nommer_au_pole, avec leurs propres gardes) puis quittent la fiche : ensuite,
-- l'organigramme suit la base, comme pour tout compte (une sortie du pôle le retire de l'organigramme).
-- Seul un administrateur peut donner ces places : sinon la liaison est refusée (aucun gain de droit par cette voie),
-- sauf si le compte les a déjà.
create or replace function public.org_relier_compte(p_fiche uuid, p_profil uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare f organigramme_fiches; autre organigramme_fiches; pr profils; manque text[] := '{}'; poses text[] := '{}';
        bureau_a_poser boolean; pole_a_poser boolean;
begin
  if not _org_relecteur() then raise exception 'Réservé au secrétariat et au président.' using errcode = '42501'; end if;
  select * into f from organigramme_fiches where id = p_fiche for update;
  if f.id is null or f.profil_id is not null then raise exception 'Cette fiche est déjà reliée à un compte.'; end if;
  select * into pr from profils where id = p_profil;
  if pr.id is null then raise exception 'Compte introuvable.'; end if;
  bureau_a_poser := f.poste_bureau is not null and pr.fonction_bureau is distinct from f.poste_bureau;
  pole_a_poser := f.pole_id is not null and not exists (select 1 from pole_membres m where m.profil_id = p_profil and m.pole_id = f.pole_id
                                                         and m.fonction::text = f.pole_fonction);
  if bureau_a_poser then manque := manque || _org_lib_bureau(f.poste_bureau, f.feminin); end if;
  if pole_a_poser then manque := manque || (_org_lib_pole(f.pole_fonction, f.feminin) || ' ' || coalesce((select nom from poles where id = f.pole_id), f.pole_id)); end if;
  if cardinality(manque) > 0 and not (est_gouvernement() and est_admin()) then
    raise exception 'Cette fiche porte des places à donner au compte (%). Seul un administrateur peut les donner : demandez-lui de relier la fiche, ou donnez d’abord ces places dans « Équipe et rôles ».',
      array_to_string(manque, ' ; ');
  end if;
  select * into autre from organigramme_fiches where profil_id = p_profil;
  if autre.id is not null then
    if autre.ce_que_je_fais is not null or autre.photo_chemin is not null or autre.propose is not null or autre.source_cle is not null then
      raise exception 'Ce compte a déjà une présentation : retirez-la d’abord, ou complétez-la directement.';
    end if;
    update organigramme_instance_membres set fiche_id = f.id where fiche_id = autre.id
       and not exists (select 1 from organigramme_instance_membres x where x.fiche_id = f.id and x.instance = organigramme_instance_membres.instance);
    delete from organigramme_fiches where id = autre.id;
  end if;
  update organigramme_fiches set profil_id = p_profil, apparait = coalesce(autre.apparait, apparait), maj_le = now() where id = f.id;
  -- Les places de la fiche passent dans la base (les erreurs des fonctions de rôle remontent telles quelles : mineur, charte…)
  if bureau_a_poser then
    perform definir_acces(p_profil, null, f.poste_bureau);
    poses := poses || _org_lib_bureau(f.poste_bureau, f.feminin);
  end if;
  if pole_a_poser then
    perform nommer_au_pole(p_profil, f.pole_id, f.pole_fonction::fonction_pole);
    poses := poses || (_org_lib_pole(f.pole_fonction, f.feminin) || ' ' || coalesce((select nom from poles where id = f.pole_id), f.pole_id));
  end if;
  update organigramme_fiches set poste_bureau = null, pole_id = null, pole_fonction = null where id = f.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'fiche de l’organigramme reliée à un compte', 'organigramme', f.id::text,
          jsonb_build_object('places_posees', cardinality(poses)));
  return jsonb_build_object('ok', true, 'places_posees', to_jsonb(poses),
    'conseil', case when cardinality(poses) > 0 then 'Places données au compte : ' || array_to_string(poses, ' ; ')
                    || '. L’organigramme suit maintenant « Équipe et rôles » et la composition des pôles.' end);
end $$;

create or replace function public.org_supprimer_fiche(p_fiche uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not _org_relecteur() then raise exception 'Réservé au secrétariat et au président.' using errcode = '42501'; end if;
  if exists (select 1 from organigramme_fiches where id = p_fiche and profil_id is not null) then
    -- Avec un compte : on efface la présentation, pas la personne (elle reste à sa place si elle a une fonction).
    update organigramme_fiches set nom_affiche = null, mission = null, ce_que_je_fais = null, qualites = '{}', mot = null,
           photo_chemin = null, propose = null, photo_proposee = null, maj_le = now() where id = p_fiche;
  else
    delete from organigramme_fiches where id = p_fiche;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'fiche de l’organigramme retirée', 'organigramme', p_fiche::text, '{}'::jsonb);
end $$;

-- Ordre d'affichage : la liste des clés (comptes ou fiches) dans l'ordre voulu.
create or replace function public.org_ordonner(p_cles uuid[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c uuid; i int := 0;
begin
  if not _org_relecteur() then raise exception 'Réservé au secrétariat et au président.' using errcode = '42501'; end if;
  foreach c in array coalesce(p_cles, '{}') loop
    i := i + 10;
    if exists (select 1 from profils where id = c) then
      insert into organigramme_fiches (profil_id, cree_par, ordre) values (c, auth.uid(), i) on conflict (profil_id) do update set ordre = i, maj_le = now();
    else
      update organigramme_fiches set ordre = i, maj_le = now() where id = c;
    end if;
  end loop;
end $$;

create or replace function public.org_membre_instance(p_instance text, p_cle uuid, p_oui boolean, p_role text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_fiche uuid;
begin
  if not _org_relecteur() then raise exception 'Réservé au secrétariat et au président.' using errcode = '42501'; end if;
  if not exists (select 1 from organigramme_instances where code = p_instance) then raise exception 'Instance inconnue.'; end if;
  select id into v_fiche from organigramme_fiches where id = p_cle or profil_id = p_cle limit 1;
  if v_fiche is null then
    if not exists (select 1 from profils where id = p_cle) then raise exception 'Personne introuvable.'; end if;
    insert into organigramme_fiches (profil_id, cree_par) values (p_cle, auth.uid()) returning id into v_fiche;
  end if;
  if p_oui then
    insert into organigramme_instance_membres (instance, fiche_id, role) values (p_instance, v_fiche, _org_nettoyer(p_role, 60))
    on conflict (instance, fiche_id) do update set role = excluded.role;
  else
    delete from organigramme_instance_membres where instance = p_instance and fiche_id = v_fiche;
  end if;
end $$;

-- « Mettre en avant » un nouveau membre d'équipe sur l'accueil : contrat L6 (mettre_sur_accueil, droits du pôle, de la
-- Communication, du secrétariat et du gouvernement). Jamais un mineur, jamais sans l'accord de la personne.
create or replace function public.org_mettre_en_avant(p_profil uuid, p_jusqu_au date, p_pole text default null) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare f organigramme_fiches; v_pub uuid; v_equipe text;
begin
  if not _org_bo_lecteur() then raise exception 'Réservé au secrétariat, à la présidence et à la Communication.' using errcode = '42501'; end if;
  if not _org_membre_visible(p_profil) then raise exception 'Personne introuvable.'; end if;
  if est_mineur(p_profil) then raise exception 'Un mineur n’est pas mis en avant sur l’accueil.'; end if;
  select * into f from organigramme_fiches where profil_id = p_profil;
  if f.id is not null and (not f.bienvenue_ok or not f.apparait) then raise exception 'Cette personne a choisi de ne pas être mise en avant.'; end if;
  v_equipe := case when p_pole is not null then 'pole' when (select intervenant from profils where id = p_profil) then 'intervenant' else 'benevole' end;
  if p_pole is not null and not exists (select 1 from pole_membres where profil_id = p_profil and pole_id = p_pole) then
    raise exception 'Cette personne ne fait pas partie de ce pôle.';
  end if;
  if v_equipe <> 'pole' and not exists (select 1 from profils where id = p_profil and (benevole or intervenant)) then
    raise exception 'Cette personne n’est ni bénévole ni intervenante.';
  end if;
  select publication_id into v_pub from organigramme_bienvenues
   where profil_id = p_profil and equipe = v_equipe and coalesce(pole_id, '-') = coalesce(p_pole, '-') and statut = 'acceptee'
     and exists (select 1 from publications where id = publication_id and publie);
  if v_pub is null then
    v_pub := _org_publication_bienvenue(p_profil, v_equipe, p_pole, auth.uid());
    insert into organigramme_bienvenues (profil_id, equipe, pole_id, statut, publication_id, repondu_le)
    values (p_profil, v_equipe, p_pole, 'acceptee', v_pub, now())
    on conflict (profil_id, equipe, coalesce(pole_id, '-')) do update set statut = 'acceptee', publication_id = v_pub, repondu_le = now();
  end if;
  perform mettre_sur_accueil('publication', v_pub, p_jusqu_au, false);   -- droits et durée : règle de L6
  return v_pub;
end $$;

-- Proposer son aide sur un poste à pourvoir (ou en général). Trois propositions ouvertes au plus.
create or replace function public.proposer_mon_aide(p_pole text default null, p_poste text default null, p_mot text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v_mot text := _org_nettoyer(p_mot, 500); raison text; v_id uuid; v_pole text; dest uuid[];
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  if p_pole is not null and not exists (select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  if coalesce(p_poste, '') not in ('', 'responsable', 'adjoint', 'equipe', 'benevole', 'president', 'vice_president', 'secretaire', 'tresorier') then raise exception 'Poste inconnu.'; end if;
  raison := _org_texte_refus(v_mot);
  if raison is not null then raise exception '%', raison; end if;
  if (select count(*) from organigramme_aides where profil_id = auth.uid() and traite_le is null) >= 3 then
    raise exception 'Vous avez déjà trois propositions en cours : le secrétariat vous répond bientôt.';
  end if;
  insert into organigramme_aides (profil_id, pole_id, poste, mot) values (auth.uid(), p_pole, nullif(p_poste, ''), v_mot) returning id into v_id;
  select nom into v_pole from poles where id = p_pole;
  dest := array(select id from profils where fonction_bureau in ('secretaire','secretaire_adjoint','president') and _profil_actif(id)
                union select m.profil_id from pole_membres m where m.pole_id = p_pole and m.fonction in ('responsable','adjoint') and _profil_actif(m.profil_id));
  perform notifier(dest, 'organigramme.aide', 'Un membre propose son aide',
                   nom_affiche(auth.uid()) || ' propose son aide' || coalesce(' au pôle ' || v_pole, ' à la maison') || '.',
                   '/admin#organigramme/aides', 'org-aide:' || v_id, 1::smallint, false);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.org_aide_traitee(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not (_org_relecteur() or exists (select 1 from organigramme_aides a where a.id = p_id and a.pole_id is not null and dirige_le_pole(a.pole_id))) then
    raise exception 'Réservé au secrétariat, au président et à la direction du pôle.' using errcode = '42501';
  end if;
  update organigramme_aides set traite_le = now(), traite_par = auth.uid() where id = p_id and traite_le is null;
end $$;

-- ===================================================================================== §7 Photos : politiques
-- Lire : la photo publiée d'une personne visible (mineur : sa famille seulement) ; la sienne et celle à relire pour le relecteur.
create or replace function public._org_photo_lisible(p_nom text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select _org_lecteur() and exists (
    select 1 from organigramme_fiches f
     where f.id::text = split_part(p_nom, '/', 1)
       and ( (f.photo_chemin = p_nom
              and _org_fiche_visible(f.id)
              and (case when f.profil_id is not null then not est_mineur(f.profil_id) or _org_famille_de(f.profil_id) else not f.mineur_declare end))
          or f.profil_id = auth.uid()
          or _org_relecteur()));
$$;
-- Déposer, remplacer, retirer : la personne pour sa fiche, le relecteur pour toutes.
create or replace function public._org_photo_depot(p_nom text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select _org_lecteur() and p_nom ~* '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}\.(jpe?g|png|webp)$' and exists (
    select 1 from organigramme_fiches f where f.id::text = split_part(p_nom, '/', 1) and (f.profil_id = auth.uid() or _org_relecteur()));
$$;

drop policy if exists organigramme_lecture on storage.objects;
drop policy if exists organigramme_depot on storage.objects;
drop policy if exists organigramme_maj on storage.objects;
drop policy if exists organigramme_suppression on storage.objects;
create policy organigramme_lecture on storage.objects for select to authenticated using (bucket_id = 'organigramme' and public._org_photo_lisible(name));
create policy organigramme_depot on storage.objects for insert to authenticated with check (bucket_id = 'organigramme' and public._org_photo_depot(name));
create policy organigramme_maj on storage.objects for update to authenticated using (bucket_id = 'organigramme' and public._org_photo_depot(name));
create policy organigramme_suppression on storage.objects for delete to authenticated using (bucket_id = 'organigramme' and public._org_photo_depot(name));

-- ===================================================================================== §8 Contenu de départ
insert into organigramme_instances (code, nom, mission, composition, ordre) values
 ('commission_solidarite', 'Commission de solidarité',
  'Elle instruit les demandes d’aide, décide selon des critères écrits, prévient par écrit et suit l’usage des aides. Elle rend compte à chaque assemblée générale.',
  'Au moins trois membres désignés par l’assemblée générale, dont le trésorier.', 1),
 ('conseil_anciens', 'Conseil des anciens',
  'Il éclaire le bureau et l’assemblée de sa sagesse et de sa mémoire, aide à concilier en cas de différend, et veille à la fidélité de la maison à la coutume et à la charte.',
  'Les aînés de la famille, désignés selon les usages, en concertation avec le bureau.', 2)
on conflict (code) do nothing;

-- Portraits officiels : sortis du fichier (le dépôt GitHub est public). Ils sont dans v8_L12_donnees_portraits.sql,
-- appliqué en production juste après ce fichier, et jamais versionné.

-- ===================================================================================== §9 Droits
revoke all on table public.organigramme_fiches, public.organigramme_instances, public.organigramme_instance_membres, public.organigramme_bienvenues,
  public.organigramme_aides from public, anon, authenticated;
grant all on table public.organigramme_fiches, public.organigramme_instances, public.organigramme_instance_membres, public.organigramme_bienvenues,
  public.organigramme_aides to service_role;

do $$
declare f text;
begin
  -- Fonctions internes : personne d'autre que la base
  foreach f in array array[
    'public._org_lecteur()', 'public._org_relecteur()', 'public._org_bo_lecteur()', 'public._org_texte_refus(text)', 'public._org_nettoyer(text, integer)',
    'public._org_feminin(uuid, organigramme_fiches)', 'public._org_lib_bureau(text, boolean)', 'public._org_lib_pole(text, boolean)',
    'public._org_famille_de(uuid)', 'public._org_p(uuid, uuid, text)', 'public._org_familles_volontaire(uuid)', 'public._org_membre_visible(uuid)',
    'public._org_arrivee(uuid, text, text)', 'public._org_depart(uuid, text, text)', 'public._org_trg_pole_membres()', 'public._org_trg_profils()',
    'public._org_publication_bienvenue(uuid, text, text, uuid)', 'public._org_fiche_visible(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  -- API des membres connectés (chaque fonction vérifie la charte et le rôle)
  foreach f in array array[
    'public.organigramme()', 'public.organigramme_personne(uuid)', 'public.ma_presentation()', 'public.enregistrer_ma_presentation(jsonb)',
    'public.deposer_ma_photo(text)', 'public.retirer_ma_photo()', 'public.repondre_bienvenue(uuid, boolean)',
    'public.org_bo()', 'public.org_relire(uuid, boolean, text, text)', 'public.org_enregistrer_fiche(jsonb)', 'public.org_relier_compte(uuid, uuid)',
    'public.org_supprimer_fiche(uuid)', 'public.org_ordonner(uuid[])', 'public.org_membre_instance(text, uuid, boolean, text)',
    'public.org_mettre_en_avant(uuid, date, text)', 'public.proposer_mon_aide(text, text, text)', 'public.org_aide_traitee(uuid)',
    -- évaluées par les politiques du rangement « organigramme » (rôle authenticated)
    'public._org_photo_lisible(text)', 'public._org_photo_depot(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;


-- ===================================================================================== §10 Notifications (intégration 2)
-- _categorie_notif (L3, en production) reçoit les types du lot. Corps identique à L3, plus les lignes « organigramme ».
-- (L13 la redéfinit ensuite avec, en plus, « courrier ».) create or replace garde les droits posés par L3 (fermée aux comptes).
create or replace function public._categorie_notif(p_type text, p_url text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_type like 'resume.%' then 'resume'
    -- deuil, urgence, décès : toujours « famille », même vers le back-office
    when p_type like 'deuil.%' or p_type like 'urgence.%' or p_type like 'deces.%' then 'famille'
    when coalesce(p_url, '') like '/admin%' then 'equipe'                       -- tout ce qui ouvre le back-office
    -- Intégration 2 (L12) : organigramme. Relecture et propositions d'aide : l'équipe ; bienvenue, présentation relue
    -- ou à revoir : « Mon engagement » (comme les autres messages sur sa place dans la maison)
    when p_type in ('organigramme.relire','organigramme.aide') then 'equipe'
    when p_type like 'organigramme.%' then 'engagement'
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

commit;

-- =====================================================================================================
-- CONTRÔLES (lecture seule, après application)
-- =====================================================================================================
-- 1. Tables fermées (RLS, aucune politique, aucun droit pour anon ni pour les comptes) :
--   select c.relname, c.relrowsecurity, has_table_privilege('anon', c.oid, 'select') anon_lit, has_table_privilege('authenticated', c.oid, 'select') membre_lit,
--          (select count(*) from pg_policy p where p.polrelid = c.oid) politiques
--     from pg_class c where c.relname like 'organigramme_%' and c.relkind = 'r';
--   → relrowsecurity = t, anon_lit = f, membre_lit = f, politiques = 0.
-- 2. Aucune fonction du lot exécutable par anon, search_path fixé partout ; internes fermées aux comptes :
--   select p.proname, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') membre, p.proconfig
--     from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '\_org\_%' or p.proname like 'org\_%'
--       or p.proname in ('organigramme','organigramme_personne','ma_presentation','enregistrer_ma_presentation','deposer_ma_photo','retirer_ma_photo','repondre_bienvenue'));
--   → anon = f partout ; membre = t seulement pour l'API et _org_photo_lisible / _org_photo_depot ; proconfig contient search_path.
-- 3. Rangement privé :  select id, public, file_size_limit from storage.buckets where id = 'organigramme';   → public = f
--    select policyname from pg_policies where schemaname = 'storage' and policyname like 'organigramme_%';  → 4 politiques
-- 4. Portraits reliés :  select source_cle, profil_id is not null relie, poste_bureau from organigramme_fiches where source_cle like 'portrait:%' order by 1;
--    → après v8_L12_donnees_portraits.sql : voir les contrôles de ce fichier (non versionné).
--    Une fiche « non reliée » n'apparaît nulle part : la relier dans le back-office (Organigramme › Fiches à relier).
-- 5. Instances :  select code, nom from organigramme_instances order by ordre;   → commission_solidarite, conseil_anciens
-- 6. Déclencheurs :  select tgname from pg_trigger where tgname in ('zz_org_pole_membres', 'zz_org_profils');   → 2
-- 7. Aucune publication « Bienvenue » publique :  select count(*) from publications p join organigramme_bienvenues b on b.publication_id = p.id where p.public;  → 0
--
-- RETOUR ARRIÈRE (dans une transaction, après une sauvegarde) :
--   1. update accueil_une set retire_le = now() where objet = 'publication' and objet_id in (select publication_id from organigramme_bienvenues where publication_id is not null);
--      update publications set publie = false where id in (select publication_id from organigramme_bienvenues where publication_id is not null);
--   2. drop trigger if exists zz_org_pole_membres on public.pole_membres; drop trigger if exists zz_org_profils on public.profils;
--   3. drop policy if exists organigramme_lecture on storage.objects; drop policy if exists organigramme_depot on storage.objects;
--      drop policy if exists organigramme_maj on storage.objects; drop policy if exists organigramme_suppression on storage.objects;
--   4. drop function if exists public.proposer_mon_aide(text, text, text), public.org_aide_traitee(uuid), public.org_mettre_en_avant(uuid, date, text), public.org_membre_instance(text, uuid, boolean, text), public.org_ordonner(uuid[]),
--        public.org_supprimer_fiche(uuid), public.org_relier_compte(uuid, uuid), public.org_enregistrer_fiche(jsonb), public.org_relire(uuid, boolean, text, text),
--        public.org_bo(), public.repondre_bienvenue(uuid, boolean), public._org_publication_bienvenue(uuid, text, text, uuid), public._org_trg_profils(),
--        public._org_trg_pole_membres(), public._org_depart(uuid, text, text), public._org_arrivee(uuid, text, text), public.retirer_ma_photo(),
--        public.deposer_ma_photo(text), public.enregistrer_ma_presentation(jsonb), public.ma_presentation(), public.organigramme_personne(uuid),
--        public.organigramme(), public._org_photo_depot(text), public._org_photo_lisible(text), public._org_membre_visible(uuid),
--        public._org_familles_volontaire(uuid), public._org_fiche_visible(uuid), public._org_p(uuid, uuid, text), public._org_famille_de(uuid), public._org_lib_pole(text, boolean),
--        public._org_lib_bureau(text, boolean), public._org_feminin(uuid, organigramme_fiches), public._org_nettoyer(text, integer),
--        public._org_texte_refus(text), public._org_bo_lecteur(), public._org_relecteur(), public._org_lecteur();
--   5. drop table if exists public.organigramme_aides, public.organigramme_bienvenues, public.organigramme_instance_membres, public.organigramme_instances, public.organigramme_fiches;
--   6. Les fichiers du rangement « organigramme » : les retirer depuis le tableau de bord Storage, puis delete from storage.buckets where id = 'organigramme';
