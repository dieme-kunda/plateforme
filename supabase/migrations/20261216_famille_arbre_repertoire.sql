-- =====================================================================
--  DIÉMÉ KUNDA — Migration « Famille » : fiches structurées, foyer,
--  registre des familles (arbre), répertoire des membres, rattachements
-- ---------------------------------------------------------------------
--  À appliquer SUR la base existante (schema.sql + migration de prod
--  conjoint/enfants/fratrie/apport, compteur_forum, mon_billet).
--  Idempotente : peut être rejouée sans erreur. Ne supprime aucune table,
--  aucune colonne, aucune fonction existante (annuaire() reste en place).
--
--  Principes :
--   • une PERSONNE = un nœud du registre (membre ou non, vivant ou défunt) ;
--   • un LIEN = « parent de » ou « conjoint de » entre deux personnes ;
--   • un FOYER = le ménage d'un adhérent (lui, son conjoint, ses enfants) ;
--   • une personne vivante non membre n'est visible que de son foyer, de
--     celui qui l'a saisie et du gouvernement, sauf accord enregistré ;
--   • un mineur n'apparaît jamais dans le répertoire et ne peut être visé
--     par une demande de rattachement ;
--   • aucune donnée de religion ; l'origine (joola / autre) est facultative,
--     soumise à l'accord explicite de la personne, jamais montrée hors foyer ;
--   • tout passe au journal, sans les valeurs personnelles.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Types ----------
do $$ begin create type visibilite_personne as enum ('foyer','membres');
exception when duplicate_object then null; end $$;
do $$ begin create type type_lien_personne as enum ('parent','conjoint');
exception when duplicate_object then null; end $$;
do $$ begin create type role_foyer as enum ('responsable','conjoint','enfant','ascendant','autre');
exception when duplicate_object then null; end $$;
do $$ begin create type relation_rattachement as enum ('parent','enfant','conjoint','frere_soeur');
exception when duplicate_object then null; end $$;
do $$ begin create type statut_rattachement as enum ('en_attente','acceptee','refusee','annulee');
exception when duplicate_object then null; end $$;

-- ---------- Référentiels (listes de tuiles du formulaire) ----------
create table if not exists villages (
  id serial primary key,
  nom text not null check (char_length(nom) between 2 and 80),
  commune text check (char_length(commune) <= 80),
  region text default 'Casamance',
  pays text default 'Sénégal',
  valide boolean not null default false,          -- validé par le pôle Culture & Patrimoine
  propose_par uuid references profils(id) on delete set null,
  created_at timestamptz default now()
);
create unique index if not exists villages_nom_uidx on villages (lower(nom));

create table if not exists ref_langues (
  code text primary key, libelle text not null, ordre int default 100
);
insert into ref_langues (code, libelle, ordre) values
 ('joola','Joola',1),('francais','Français',2),('wolof','Wolof',3),('mandinka','Mandinka',4),
 ('manjak','Manjak',5),('mancagne','Mancagne',6),('balante','Balante',7),('pulaar','Pulaar',8),
 ('serere','Sérère',9),('creole','Créole (kriol)',10),('anglais','Anglais',11),
 ('portugais','Portugais',12),('espagnol','Espagnol',13),('autre','Autre langue',99)
on conflict (code) do nothing;

create table if not exists ref_competences (
  code text primary key, libelle text not null, categorie text not null, ordre int default 100
);
insert into ref_competences (code, libelle, categorie, ordre) values
 ('btp','Bâtiment, rénovation','Artisanat',1),('mecanique','Mécanique, automobile','Artisanat',2),
 ('couture','Couture, mode','Artisanat',3),('coiffure','Coiffure, esthétique','Artisanat',4),
 ('juridique','Droit, démarches','Conseil',10),('comptabilite','Comptabilité, gestion','Conseil',11),
 ('banque_assurance','Banque, assurance','Conseil',12),('immobilier','Immobilier','Conseil',13),
 ('sante','Métiers de la santé','Santé et social',20),('social','Travail social, aide à la personne','Santé et social',21),
 ('enseignement','Enseignement, soutien scolaire','Transmission',30),('langue_joola','Enseigner le joola','Transmission',31),
 ('musique_danse','Musique, chant, danse','Transmission',32),
 ('informatique','Informatique, numérique','Numérique et communication',40),
 ('communication','Communication, photo, vidéo','Numérique et communication',41),
 ('commerce','Commerce, vente','Entreprise',50),('entrepreneuriat','Création d''entreprise','Entreprise',51),
 ('restauration','Cuisine, restauration, traiteur','Entreprise',52),
 ('transport','Transport, logistique','Services',60),('evenementiel','Organisation d''événements','Services',61),
 ('administratif','Secrétariat, administration','Services',62)
on conflict (code) do nothing;

-- ---------- Profils : champs structurés (les anciens champs texte restent, en lecture seule côté front) ----------
alter table profils add column if not exists conjoint text;   -- déjà présents en prod : no-op
alter table profils add column if not exists enfants text;
alter table profils add column if not exists fratrie text;
alter table profils add column if not exists apport text;
alter table profils add column if not exists village_id int references villages(id) on delete set null;
alter table profils add column if not exists departement text
  constraint profils_departement_chk check (departement ~ '^(0[1-9]|[1-8][0-9]|9[0-5]|2A|2B|97[1-6]|99)$');
alter table profils add column if not exists metier text
  constraint profils_metier_chk check (char_length(metier) <= 80);
alter table profils add column if not exists langues_codes text[] not null default '{}';
alter table profils add column if not exists competences_codes text[] not null default '{}';
alter table profils add column if not exists disponibilites_codes text[] not null default '{}'
  constraint profils_dispo_chk check (disponibilites_codes <@ array['soir_semaine','weekend','vacances','ponctuel','a_distance']);
alter table profils add column if not exists apport_codes text[] not null default '{}'
  constraint profils_apport_chk check (apport_codes <@ array['temps','competence','trajet','materiel','don','reseau']);

comment on column profils.pere is 'OBSOLÈTE (texte libre) — remplacé par personnes/liens. Ne plus écrire.';
comment on column profils.mere is 'OBSOLÈTE (texte libre) — remplacé par personnes/liens. Ne plus écrire.';
comment on column profils.annee_arrivee_parents is 'OBSOLÈTE — porté par personnes.annee_arrivee_france des parents.';
comment on column profils.conjoint is 'OBSOLÈTE (texte libre) — remplacé par le foyer.';
comment on column profils.enfants is 'OBSOLÈTE (texte libre) — remplacé par le foyer.';
comment on column profils.fratrie is 'OBSOLÈTE (texte libre) — remplacé par liens (enfants des mêmes parents).';
comment on column profils.langues is 'OBSOLÈTE — remplacé par langues_codes.';
comment on column profils.apport is 'OBSOLÈTE — remplacé par apport_codes.';
comment on column profils.competences is 'Précisions libres (facultatif) ; la liste filtrable est competences_codes.';

-- ---------- Personnes (nœuds du registre des familles) ----------
create table if not exists personnes (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid unique references profils(id) on delete set null,   -- renseigné si la personne a un compte
  prenom text check (char_length(prenom) <= 80),
  nom text check (char_length(nom) <= 80),
  sexe text check (sexe in ('F','M')),                                -- sert à dire « père » / « mère »
  date_naissance date,
  annee_naissance int check (annee_naissance between 1850 and 2100), -- quand seule l'année est connue (anciens)
  lieu_naissance text check (char_length(lieu_naissance) <= 80),
  pays_naissance text check (char_length(pays_naissance) <= 60),
  village_id int references villages(id) on delete set null,          -- village d'origine
  pays_residence text check (char_length(pays_residence) <= 60),
  annee_arrivee_france int check (annee_arrivee_france between 1900 and 2100),
  decede boolean not null default false,
  date_deces date,
  annee_deces int check (annee_deces between 1850 and 2100),
  origine text check (origine in ('joola','autre')),                  -- donnée sensible : accord explicite obligatoire
  origine_precision text check (char_length(origine_precision) <= 60),
  origine_consentie_le timestamptz,
  visibilite visibilite_personne not null default 'foyer',
  visibilite_consentie_le timestamptz,
  efface boolean not null default false,                              -- compte supprimé : nœud vidé, structure gardée
  cree_par uuid references profils(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint personnes_identite_chk check (profil_id is not null or efface or prenom is not null),
  constraint personnes_deces_chk check (decede or (date_deces is null and annee_deces is null)),
  constraint personnes_dates_chk check (date_deces is null or date_naissance is null or date_deces >= date_naissance),
  constraint personnes_origine_chk check (origine is null or origine_consentie_le is not null)
);
create index if not exists personnes_cree_par_idx on personnes(cree_par);

create table if not exists liens (
  id uuid primary key default gen_random_uuid(),
  de_id uuid not null references personnes(id) on delete cascade,     -- parent : de_id est le parent de vers_id
  vers_id uuid not null references personnes(id) on delete cascade,
  type type_lien_personne not null,
  qualite text,
  cree_par uuid references profils(id) on delete set null,
  created_at timestamptz default now(),
  constraint liens_distincts_chk check (de_id <> vers_id),
  constraint liens_qualite_chk check (
       (type = 'parent'   and (qualite is null or qualite in ('naissance','adoption','tutelle','confie')))
    or (type = 'conjoint' and (qualite is null or qualite in ('mariage','union','separes','divorces')))),
  constraint liens_unique unique (de_id, vers_id, type)
);
create index if not exists liens_vers_idx on liens(vers_id, type);

create table if not exists foyers (
  id uuid primary key default gen_random_uuid(),
  cree_par uuid references profils(id) on delete set null,
  created_at timestamptz default now()
);
create table if not exists foyer_membres (
  foyer_id uuid not null references foyers(id) on delete cascade,
  personne_id uuid not null references personnes(id) on delete cascade,
  role role_foyer not null,
  ajoute_le timestamptz default now(),
  primary key (foyer_id, personne_id)
);
create index if not exists foyer_membres_personne_idx on foyer_membres(personne_id);
-- un adulte ne gère qu'un seul foyer
create unique index if not exists foyer_un_seul_gestionnaire on foyer_membres(personne_id)
  where role in ('responsable','conjoint');

create table if not exists demandes_rattachement (
  id uuid primary key default gen_random_uuid(),
  demandeur_id uuid not null references profils(id) on delete cascade,
  cible_id uuid not null references profils(id) on delete cascade,
  relation relation_rattachement not null,            -- ce que la cible est pour le demandeur
  personne_locale_id uuid references personnes(id) on delete set null,  -- fiche provisoire saisie par le demandeur, fusionnée à l'acceptation
  message text check (char_length(message) <= 300),
  statut statut_rattachement not null default 'en_attente',
  created_at timestamptz default now(),
  repondu_le timestamptz,
  constraint rattachement_distincts_chk check (demandeur_id <> cible_id)
);
create unique index if not exists rattachement_une_attente on demandes_rattachement(demandeur_id, cible_id)
  where statut = 'en_attente';

-- =====================================================================
--  Fonctions d'accès (SECURITY DEFINER, search_path fixé)
-- =====================================================================
create or replace function ma_personne() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from personnes where profil_id = auth.uid();
$$;

-- Mineur : profil mineur, ou personne vivante née il y a moins de 18 ans (année seule : prudence)
create or replace function personne_mineure(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select not x.decede and (
             (x.profil_id is not null and est_mineur(x.profil_id))
          or x.date_naissance > current_date - interval '18 years'
          or (x.date_naissance is null and x.annee_naissance >= extract(year from current_date)::int - 18))
      from personnes x where x.id = p), false);
$$;

-- Qui GÈRE une personne (lecture complète + modification)
create or replace function gere_personne(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (est_gouvernement() or exists(
    select 1 from personnes x where x.id = p and (
         x.profil_id = auth.uid()
      -- non-membre saisi par moi
      or (x.profil_id is null and x.cree_par = auth.uid())
      -- mes propres parents non membres (fiche partagée entre frères et sœurs)
      or (x.profil_id is null and exists(select 1 from liens l where l.de_id = x.id and l.type = 'parent'
                                          and l.vers_id = ma_personne()))
      -- membres non-adhérents ou mineurs du foyer que je gère (adulte responsable ou conjoint)
      or ((x.profil_id is null or est_mineur(x.profil_id)) and not est_mineur(auth.uid()) and exists(
            select 1 from foyer_membres f join foyer_membres moi on moi.foyer_id = f.foyer_id
             where f.personne_id = x.id and moi.personne_id = ma_personne()
               and moi.role in ('responsable','conjoint')))
      -- enfant mineur rattaché à mon compte (mécanisme existant foyer_parent_id)
      or (x.profil_id is not null and est_mineur(x.profil_id)
          and exists(select 1 from profils pr where pr.id = x.profil_id and pr.foyer_parent_id = auth.uid()))
  )));
$$;

create or replace function meme_foyer(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from foyer_membres a join foyer_membres b on b.foyer_id = a.foyer_id
                 where a.personne_id = p and b.personne_id = ma_personne());
$$;

create or replace function est_de_mon_foyer(f uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from foyer_membres where foyer_id = f and personne_id = ma_personne());
$$;

-- Lecture complète d'une fiche (dates exactes, lieux, origine)
create or replace function voit_personne(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select gere_personne(p) or meme_foyer(p);
$$;

-- Niveau de lecture dans l'arbre partagé : complet | defunt | membres | mineur | masque
create or replace function niveau_personne(p uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x personnes; adulte boolean; lien_direct boolean;
begin
  select * into x from personnes where id = p;
  if x.id is null then return 'masque'; end if;
  if voit_personne(p) then return 'complet'; end if;
  if x.efface then return 'masque'; end if;
  adulte := auth.uid() is not null and a_signe_charte() and not est_mineur(auth.uid());
  -- deux membres reliés après confirmation se voient au niveau « membres »
  lien_direct := x.profil_id is not null and exists(select 1 from liens l where
                   (l.de_id = p and l.vers_id = ma_personne()) or (l.vers_id = p and l.de_id = ma_personne()));
  if x.decede and x.visibilite = 'membres' and a_signe_charte() then return 'defunt'; end if;
  if (x.visibilite = 'membres' or lien_direct) and adulte then
    return case when personne_mineure(p) then 'mineur' else 'membres' end;
  end if;
  return 'masque';
end $$;

-- Fiche complète (réservée à ceux qui voient la personne)
create or replace function personne_json(p uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'sexe', x.sexe,
           'date_naissance', x.date_naissance, 'annee_naissance', x.annee_naissance,
           'lieu_naissance', x.lieu_naissance, 'pays_naissance', x.pays_naissance,
           'village_id', x.village_id, 'village', v.nom, 'pays_residence', x.pays_residence,
           'annee_arrivee_france', x.annee_arrivee_france, 'decede', x.decede,
           'date_deces', x.date_deces, 'annee_deces', x.annee_deces,
           'origine', x.origine, 'origine_precision', x.origine_precision,
           'visibilite', x.visibilite, 'est_membre', x.profil_id is not null,
           'mineur', personne_mineure(x.id), 'modifiable', gere_personne(x.id))
    from personnes x left join villages v on v.id = x.village_id where x.id = p;
$$;

-- Nœud de l'arbre, filtré selon le niveau de lecture
create or replace function noeud_json(p uuid, g int) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x personnes; niv text; vnom text;
begin
  niv := niveau_personne(p);
  select * into x from personnes where id = p;
  select nom into vnom from villages where id = x.village_id;
  if niv = 'complet' then
    return personne_json(p) - 'origine' - 'origine_precision' || jsonb_build_object('generation', g, 'niveau', niv);
  elsif niv = 'defunt' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'nom', x.nom, 'sexe', x.sexe,
             'date_naissance', x.date_naissance, 'annee_naissance', x.annee_naissance,
             'date_deces', x.date_deces, 'annee_deces', x.annee_deces, 'decede', true,
             'village', vnom, 'annee_arrivee_france', x.annee_arrivee_france, 'est_membre', x.profil_id is not null);
  elsif niv = 'membres' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'nom', x.nom, 'sexe', x.sexe,
             'annee_naissance', x.annee_naissance, 'decede', false, 'village', vnom,
             'annee_arrivee_france', x.annee_arrivee_france, 'est_membre', x.profil_id is not null);
  elsif niv = 'mineur' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'mineur', true);
  end if;
  return jsonb_build_object('id', p, 'generation', g, 'niveau', 'masque', 'masque', true);
end $$;

-- =====================================================================
--  Déclencheurs
-- =====================================================================
create or replace function personnes_controler() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('dk.systeme', true), '0') <> '1' then
    -- (le passage à NULL reste permis : c'est l'action ON DELETE SET NULL des clés étrangères)
    if not est_gouvernement() then
      if new.profil_id is not null then new.profil_id := old.profil_id; end if;
      if new.cree_par is not null then new.cree_par := old.cree_par; end if;
      new.efface := old.efface;
    end if;
    if old.profil_id is not null then
      -- l'identité d'un membre se modifie depuis sa fiche (profils), pas ici
      new.prenom := old.prenom; new.nom := old.nom; new.date_naissance := old.date_naissance;
      -- ses choix (visibilité, origine) n'appartiennent qu'à lui, ou à son parent s'il est mineur
      if old.profil_id is distinct from auth.uid()
         and not (est_mineur(old.profil_id) and gere_personne(old.id) and not est_gouvernement()) then
        new.visibilite := old.visibilite; new.visibilite_consentie_le := old.visibilite_consentie_le;
        new.origine := old.origine; new.origine_precision := old.origine_precision;
        new.origine_consentie_le := old.origine_consentie_le;
      end if;
    end if;
  end if;
  if new.date_naissance is not null then
    if new.date_naissance > current_date then raise exception 'La date de naissance est dans le futur.'; end if;
    new.annee_naissance := extract(year from new.date_naissance)::int;
  end if;
  if new.date_deces is not null then
    new.decede := true; new.annee_deces := extract(year from new.date_deces)::int;
  end if;
  if new.annee_deces is not null then new.decede := true; end if;
  if new.visibilite = 'foyer' then new.visibilite_consentie_le := null; end if;
  if new.visibilite = 'membres' and not new.decede and new.visibilite_consentie_le is null then
    if new.profil_id is not null then
      new.visibilite_consentie_le := now();          -- le membre choisit pour lui-même
    else
      raise exception 'Pour montrer une personne vivante à la famille, il faut son accord (ou celui de son parent).';
    end if;
  end if;
  if new.origine is null then new.origine_precision := null; new.origine_consentie_le := null; end if;
  if new.origine is not null and new.origine_consentie_le is null then
    raise exception 'L''origine ne s''enregistre qu''avec l''accord explicite de la personne.';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists personnes_controler on personnes;
create trigger personnes_controler before insert or update on personnes
  for each row execute function personnes_controler();

create or replace function liens_controler() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid;
begin
  if new.type = 'conjoint' and new.de_id > new.vers_id then
    t := new.de_id; new.de_id := new.vers_id; new.vers_id := t;    -- lien symétrique : ordre canonique
  end if;
  if new.type = 'parent' then
    -- pas de boucle : l'enfant ne peut pas être un ascendant du parent
    if exists(with recursive a(id, n) as (
                select new.de_id, 0
                union select l.de_id, a.n + 1 from liens l join a on l.vers_id = a.id
                       where l.type = 'parent' and a.n < 50)
              select 1 from a where a.id = new.vers_id) then
      raise exception 'Lien impossible : il créerait une boucle dans l''arbre.';
    end if;
    if coalesce(new.qualite, 'naissance') = 'naissance' and (
         select count(*) from liens where vers_id = new.vers_id and type = 'parent'
            and coalesce(qualite, 'naissance') = 'naissance' and de_id <> new.de_id) >= 2 then
      raise exception 'Cette personne a déjà deux parents de naissance.';
    end if;
  end if;
  if tg_op = 'INSERT' then new.cree_par := coalesce(auth.uid(), new.cree_par); end if;
  return new;
end $$;
drop trigger if exists liens_controler on liens;
create trigger liens_controler before insert or update on liens
  for each row execute function liens_controler();

-- Fiche du membre (profils) → sa personne dans le registre
create or replace function profils_vers_personne() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text; pid uuid; parent_p uuid; f uuid;
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  insert into personnes (profil_id, prenom, nom, date_naissance, village_id, cree_par)
  values (new.id, nullif(btrim(new.prenom),''), nullif(btrim(new.nom),''), new.date_naissance, new.village_id, new.id)
  on conflict (profil_id) do update set prenom = excluded.prenom, nom = excluded.nom,
         date_naissance = excluded.date_naissance,
         village_id = coalesce(excluded.village_id, personnes.village_id)
  returning id into pid;
  -- enfant mineur rattaché par le mécanisme existant : il rejoint le foyer du parent
  if new.foyer_parent_id is not null and est_mineur(new.id)
     and exists(select 1 from profils where id = new.foyer_parent_id) then
    select id into parent_p from personnes where profil_id = new.foyer_parent_id;
    if parent_p is null then
      insert into personnes (profil_id, cree_par) values (new.foyer_parent_id, new.foyer_parent_id) returning id into parent_p;
    end if;
    select foyer_id into f from foyer_membres where personne_id = parent_p and role in ('responsable','conjoint');
    if f is null then
      insert into foyers (cree_par) values (new.foyer_parent_id) returning id into f;
      insert into foyer_membres (foyer_id, personne_id, role) values (f, parent_p, 'responsable');
    end if;
    insert into foyer_membres (foyer_id, personne_id, role) values (f, pid, 'enfant') on conflict do nothing;
    if not exists(select 1 from liens where de_id = parent_p and vers_id = pid and type = 'parent') then
      insert into liens (de_id, vers_id, type, cree_par) values (parent_p, pid, 'parent', new.foyer_parent_id);
    end if;
  end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return null;
end $$;
drop trigger if exists profils_vers_personne on profils;
create trigger profils_vers_personne after insert or update of prenom, nom, date_naissance, village_id, foyer_parent_id
  on profils for each row execute function profils_vers_personne();

-- Suppression d'un compte : sa personne est vidée (la structure de l'arbre reste),
-- les personnes vivantes qu'il était seul à gérer sont supprimées
create or replace function profils_effacer_personne() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text;
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  delete from personnes x where x.cree_par = old.id and x.profil_id is null and not x.decede
     and not exists(select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
                     join personnes y on y.id = g.personne_id
                    where f.personne_id = x.id and g.role in ('responsable','conjoint')
                      and y.profil_id is not null and y.profil_id <> old.id);
  update personnes set prenom = null, nom = null, sexe = null, date_naissance = null, annee_naissance = null,
         lieu_naissance = null, pays_naissance = null, pays_residence = null, annee_arrivee_france = null,
         origine = null, visibilite = 'foyer', efface = true, profil_id = null
   where profil_id = old.id;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return old;
end $$;
drop trigger if exists profils_effacer_personne on profils;
create trigger profils_effacer_personne before delete on profils
  for each row execute function profils_effacer_personne();

-- Codes des listes (langues, compétences) contrôlés et dédoublonnés
create or replace function profils_valider_codes() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare inconnus text;
begin
  select string_agg(c, ', ') into inconnus from unnest(new.langues_codes) c
   where not exists(select 1 from ref_langues r where r.code = c);
  if inconnus is not null then raise exception 'Langue inconnue : %', inconnus; end if;
  select string_agg(c, ', ') into inconnus from unnest(new.competences_codes) c
   where not exists(select 1 from ref_competences r where r.code = c);
  if inconnus is not null then raise exception 'Compétence inconnue : %', inconnus; end if;
  new.langues_codes := coalesce((select array_agg(distinct c) from unnest(new.langues_codes) c), '{}');
  new.competences_codes := coalesce((select array_agg(distinct c) from unnest(new.competences_codes) c), '{}');
  return new;
end $$;
drop trigger if exists profils_valider_codes on profils;
create trigger profils_valider_codes before insert or update of langues_codes, competences_codes
  on profils for each row execute function profils_valider_codes();

-- Journal : qui a fait quoi, sur quel objet, quels champs — jamais les valeurs personnelles
create or replace function journaliser_famille() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare o jsonb; n jsonb; rid text; det jsonb; lib text;
begin
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  rid := coalesce(coalesce(n, o)->>'id',
                  (coalesce(n, o)->>'foyer_id') || ':' || (coalesce(n, o)->>'personne_id'), '');
  lib := case tg_op when 'INSERT' then 'création' when 'UPDATE' then 'modification' else 'suppression' end;
  if tg_op = 'UPDATE' then
    select jsonb_build_object('champs', coalesce(jsonb_agg(k), '[]'::jsonb)) into det
      from jsonb_object_keys(n) k where n->k is distinct from o->k and k not in ('updated_at');
    if det->'champs' = '[]'::jsonb then return null; end if;
  else
    det := '{}'::jsonb;
  end if;
  -- seuls des attributs non identifiants sont recopiés
  det := det || jsonb_strip_nulls(jsonb_build_object(
           'type', coalesce(n, o)->>'type', 'role', coalesce(n, o)->>'role',
           'relation', coalesce(n, o)->>'relation', 'statut', coalesce(n, o)->>'statut',
           'membre', case when tg_table_name = 'personnes' then (coalesce(n, o)->>'profil_id') is not null end));
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), case when auth.uid() is null then 'Système' else nom_affiche(auth.uid()) end,
          lib, tg_table_name, rid, det);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['personnes','liens','foyers','foyer_membres','demandes_rattachement','villages'] loop
    execute format('drop trigger if exists journal_%1$s on %1$s', t);
    execute format('create trigger journal_%1$s after insert or update or delete on %1$s for each row execute function journaliser_famille()', t);
  end loop;
end $$;

-- =====================================================================
--  Fonctions internes (non appelables depuis le front)
-- =====================================================================
create or replace function _exiger_membre_adulte() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  if est_mineur(auth.uid()) then raise exception 'Réservé aux membres majeurs'; end if;
end $$;

create or replace function _ma_personne_assuree() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare p uuid; pr profils;
begin
  p := ma_personne();
  if p is null then
    select * into pr from profils where id = auth.uid();
    insert into personnes (profil_id, prenom, nom, date_naissance, village_id, cree_par)
    values (pr.id, pr.prenom, pr.nom, pr.date_naissance, pr.village_id, pr.id) returning id into p;
  end if;
  return p;
end $$;

create or replace function _mon_foyer(creer boolean default true) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare f uuid; moi uuid;
begin
  moi := _ma_personne_assuree();
  select foyer_id into f from foyer_membres where personne_id = moi and role in ('responsable','conjoint');
  if f is null and creer then
    insert into foyers (cree_par) values (auth.uid()) returning id into f;
    insert into foyer_membres (foyer_id, personne_id, role) values (f, moi, 'responsable');
  end if;
  return f;
end $$;

create or replace function _ecrire_personne(p uuid, d jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare inconnus text;
begin
  d := coalesce(d, '{}'::jsonb);
  select string_agg(k, ', ') into inconnus from jsonb_object_keys(d) k
   where k not in ('prenom','nom','sexe','date_naissance','annee_naissance','lieu_naissance','pays_naissance',
                   'village_id','pays_residence','annee_arrivee_france','decede','date_deces','annee_deces',
                   'origine','origine_precision','consentement_origine','visibilite','consentement_personne','au_foyer');
  if inconnus is not null then raise exception 'Champ inconnu : %', inconnus; end if;
  update personnes set
    prenom = case when d ? 'prenom' then nullif(btrim(d->>'prenom'), '') else prenom end,
    nom = case when d ? 'nom' then nullif(btrim(d->>'nom'), '') else nom end,
    sexe = case when d ? 'sexe' then nullif(d->>'sexe', '') else sexe end,
    date_naissance = case when d ? 'date_naissance' then nullif(d->>'date_naissance', '')::date else date_naissance end,
    annee_naissance = case when d ? 'annee_naissance' then nullif(d->>'annee_naissance', '')::int else annee_naissance end,
    lieu_naissance = case when d ? 'lieu_naissance' then nullif(btrim(d->>'lieu_naissance'), '') else lieu_naissance end,
    pays_naissance = case when d ? 'pays_naissance' then nullif(btrim(d->>'pays_naissance'), '') else pays_naissance end,
    village_id = case when d ? 'village_id' then nullif(d->>'village_id', '')::int else village_id end,
    pays_residence = case when d ? 'pays_residence' then nullif(btrim(d->>'pays_residence'), '') else pays_residence end,
    annee_arrivee_france = case when d ? 'annee_arrivee_france' then nullif(d->>'annee_arrivee_france', '')::int else annee_arrivee_france end,
    decede = case when d ? 'decede' then coalesce((d->>'decede')::boolean, false) else decede end,
    date_deces = case when d ? 'date_deces' then nullif(d->>'date_deces', '')::date else date_deces end,
    annee_deces = case when d ? 'annee_deces' then nullif(d->>'annee_deces', '')::int else annee_deces end,
    origine = case when d ? 'origine' then nullif(d->>'origine', '') else origine end,
    origine_precision = case when d ? 'origine_precision' then nullif(btrim(d->>'origine_precision'), '') else origine_precision end,
    origine_consentie_le = case when coalesce((d->>'consentement_origine')::boolean, false) then now()
                                else origine_consentie_le end,
    visibilite = case when d ? 'visibilite' then (d->>'visibilite')::visibilite_personne else visibilite end,
    visibilite_consentie_le = case when coalesce((d->>'consentement_personne')::boolean, false) then now()
                                   else visibilite_consentie_le end
  where id = p;
end $$;

create or replace function _creer_personne(d jsonb, p_sexe text default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare p uuid;
begin
  if coalesce(btrim(d->>'prenom'), '') = '' then raise exception 'Le prénom est obligatoire.'; end if;
  insert into personnes (prenom, sexe, cree_par) values (btrim(d->>'prenom'), p_sexe, auth.uid()) returning id into p;
  -- un défunt apparaît par défaut dans le registre (sauf choix contraire)
  if coalesce((d->>'decede')::boolean, false) or d ? 'date_deces' or d ? 'annee_deces' then
    if not d ? 'visibilite' then d := d || '{"visibilite":"membres"}'; end if;
  end if;
  perform _ecrire_personne(p, d - 'au_foyer');
  return p;
end $$;

-- Fusion de deux fiches qui désignent la même personne (doublon)
create or replace function _fusionner(garder uuid, absorber uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text; l liens; a personnes;
begin
  if garder = absorber then return; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  select * into a from personnes where id = absorber;
  for l in select * from liens where de_id = absorber or vers_id = absorber loop
    begin
      if l.de_id = absorber and l.vers_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (garder, l.vers_id, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      elsif l.vers_id = absorber and l.de_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (l.de_id, garder, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      end if;
    exception when others then null;   -- lien incompatible (boucle, 3e parent) : ignoré
    end;
  end loop;
  insert into foyer_membres (foyer_id, personne_id, role)
    select foyer_id, garder, role from foyer_membres where personne_id = absorber on conflict do nothing;
  update personnes g set
    sexe = coalesce(g.sexe, a.sexe), village_id = coalesce(g.village_id, a.village_id),
    lieu_naissance = coalesce(g.lieu_naissance, a.lieu_naissance), pays_naissance = coalesce(g.pays_naissance, a.pays_naissance),
    annee_arrivee_france = coalesce(g.annee_arrivee_france, a.annee_arrivee_france),
    annee_naissance = coalesce(g.annee_naissance, a.annee_naissance)
   where g.id = garder;
  delete from personnes where id = absorber;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
end $$;

-- =====================================================================
--  RPC appelées par le front (membres connectés)
-- =====================================================================

-- Ajouter un parent (père ou mère) à soi-même ou à une personne qu'on gère (grands-parents…)
create or replace function ajouter_parent(p_pour uuid, p_sexe text, p_donnees jsonb, p_qualite text default 'naissance')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare cible uuid; p uuid;
begin
  perform _exiger_membre_adulte();
  cible := coalesce(p_pour, _ma_personne_assuree());
  if not gere_personne(cible) then raise exception 'Vous ne pouvez pas modifier cette fiche.'; end if;
  if p_sexe not in ('F','M') then raise exception 'Indiquez père (M) ou mère (F).'; end if;
  if coalesce(p_qualite, 'naissance') = 'naissance' and exists(
       select 1 from liens l join personnes x on x.id = l.de_id
        where l.vers_id = cible and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance' and x.sexe = p_sexe) then
    raise exception 'Ce parent est déjà renseigné : modifiez sa fiche.';
  end if;
  p := _creer_personne(p_donnees, p_sexe);
  insert into liens (de_id, vers_id, type, qualite) values (p, cible, 'parent', coalesce(p_qualite, 'naissance'));
  return p;
end $$;

create or replace function ajouter_conjoint(p_donnees jsonb, p_qualite text default 'mariage')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; p uuid; f uuid;
begin
  perform _exiger_membre_adulte();
  moi := _ma_personne_assuree();
  p := _creer_personne(p_donnees, nullif(p_donnees->>'sexe', ''));
  insert into liens (de_id, vers_id, type, qualite) values (moi, p, 'conjoint', p_qualite);
  if coalesce(p_qualite, 'mariage') in ('mariage','union') and not (select decede from personnes where id = p) then
    f := _mon_foyer(true);
    insert into foyer_membres (foyer_id, personne_id, role) values (f, p, 'conjoint') on conflict do nothing;
  end if;
  return p;
end $$;

create or replace function ajouter_enfant(p_donnees jsonb, p_autre_parent uuid default null, p_qualite text default 'naissance')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; p uuid; f uuid;
begin
  perform _exiger_membre_adulte();
  moi := _ma_personne_assuree();
  if coalesce(p_donnees->>'date_naissance', '') = '' and coalesce(p_donnees->>'annee_naissance', '') = '' then
    raise exception 'La date de naissance de l''enfant est obligatoire (elle protège les mineurs).';
  end if;
  if p_autre_parent is not null and not exists(select 1 from liens where type = 'conjoint'
        and ((de_id = moi and vers_id = p_autre_parent) or (vers_id = moi and de_id = p_autre_parent))) then
    raise exception 'L''autre parent doit d''abord être enregistré comme conjoint.';
  end if;
  p := _creer_personne(p_donnees, nullif(p_donnees->>'sexe', ''));
  insert into liens (de_id, vers_id, type, qualite) values (moi, p, 'parent', coalesce(p_qualite, 'naissance'));
  if p_autre_parent is not null then
    insert into liens (de_id, vers_id, type, qualite) values (p_autre_parent, p, 'parent', coalesce(p_qualite, 'naissance'));
  end if;
  if not (select decede from personnes where id = p)
     and (personne_mineure(p) or coalesce((p_donnees->>'au_foyer')::boolean, false)) then
    f := _mon_foyer(true);
    insert into foyer_membres (foyer_id, personne_id, role) values (f, p, 'enfant') on conflict do nothing;
  end if;
  return p;
end $$;

-- Frère ou sœur : enfant de mon père et/ou de ma mère (demi-frère : un seul parent commun)
create or replace function ajouter_frere_soeur(p_donnees jsonb, p_meme_pere boolean default true, p_meme_mere boolean default true)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; pere uuid; mere uuid; p uuid;
begin
  perform _exiger_membre_adulte();
  moi := _ma_personne_assuree();
  select l.de_id into pere from liens l join personnes x on x.id = l.de_id
   where l.vers_id = moi and l.type = 'parent' and x.sexe = 'M' order by coalesce(l.qualite,'naissance') = 'naissance' desc limit 1;
  select l.de_id into mere from liens l join personnes x on x.id = l.de_id
   where l.vers_id = moi and l.type = 'parent' and x.sexe = 'F' order by coalesce(l.qualite,'naissance') = 'naissance' desc limit 1;
  if (p_meme_pere and pere is null) or (p_meme_mere and mere is null) or not (p_meme_pere or p_meme_mere) then
    raise exception 'Renseignez d''abord votre père ou votre mère : la fratrie se rattache à eux.';
  end if;
  p := _creer_personne(p_donnees, nullif(p_donnees->>'sexe', ''));
  if p_meme_pere then insert into liens (de_id, vers_id, type, qualite) values (pere, p, 'parent', 'naissance'); end if;
  if p_meme_mere then insert into liens (de_id, vers_id, type, qualite) values (mere, p, 'parent', 'naissance'); end if;
  return p;
end $$;

create or replace function modifier_personne(p_id uuid, p_donnees jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not gere_personne(p_id) then raise exception 'Vous ne pouvez pas modifier cette fiche.'; end if;
  perform _ecrire_personne(p_id, p_donnees - 'au_foyer');
end $$;

create or replace function retirer_personne(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not gere_personne(p_id) then raise exception 'Vous ne pouvez pas retirer cette fiche.'; end if;
  if exists(select 1 from personnes where id = p_id and profil_id is not null) then
    raise exception 'Un membre ne se retire pas du registre : il supprime son compte.';
  end if;
  delete from personnes where id = p_id;
end $$;

-- Relier deux personnes que l'on gère (ex. grands-parents entre eux)
create or replace function relier_personnes(p_de uuid, p_vers uuid, p_type type_lien_personne, p_qualite text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare r uuid;
begin
  perform _exiger_membre_adulte();
  if not (gere_personne(p_de) and gere_personne(p_vers)) then
    raise exception 'Pour relier votre fiche à celle d''un autre membre, envoyez une demande de rattachement.';
  end if;
  insert into liens (de_id, vers_id, type, qualite) values (p_de, p_vers, p_type, p_qualite) returning id into r;
  return r;
end $$;

create or replace function retirer_du_foyer(p_personne uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare f uuid;
begin
  perform _exiger_membre_adulte();
  f := _mon_foyer(false);
  if f is null or p_personne = ma_personne() then raise exception 'Action impossible.'; end if;
  delete from foyer_membres where foyer_id = f and personne_id = p_personne;
end $$;

create or replace function proposer_village(p_nom text, p_commune text default null) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v int;
begin
  perform _exiger_membre_adulte();
  if coalesce(btrim(p_nom), '') = '' then raise exception 'Nom du village obligatoire.'; end if;
  select id into v from villages where lower(nom) = lower(btrim(p_nom));
  if v is null then
    insert into villages (nom, commune, propose_par, valide) values (btrim(p_nom), nullif(btrim(p_commune), ''), auth.uid(), est_gouvernement())
    returning id into v;
  end if;
  return v;
end $$;

-- ---------- Fiche famille pré-remplie ----------
create or replace function mes_rattachements() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'recues', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'de', nom_affiche(d.demandeur_id),
                 'relation', d.relation, 'message', d.message, 'statut', d.statut, 'le', d.created_at) order by d.created_at desc)
              from demandes_rattachement d where d.cible_id = auth.uid()), '[]'::jsonb),
    'envoyees', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'vers', nom_affiche(d.cible_id),
                 'relation', d.relation, 'statut', d.statut, 'le', d.created_at) order by d.created_at desc)
              from demandes_rattachement d where d.demandeur_id = auth.uid()), '[]'::jsonb));
$$;

create or replace function ma_fiche_famille() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; f uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  moi := _ma_personne_assuree();
  select foyer_id into f from foyer_membres where personne_id = moi order by (role in ('responsable','conjoint')) desc limit 1;
  return jsonb_build_object(
    'moi', personne_json(moi),
    'parents', coalesce((select jsonb_agg(noeud_json(l.de_id, 1) || jsonb_build_object('qualite', l.qualite) order by x.sexe desc)
                 from liens l join personnes x on x.id = l.de_id where l.vers_id = moi and l.type = 'parent'), '[]'::jsonb),
    'grands_parents', coalesce((select jsonb_agg(noeud_json(g.de_id, 2) || jsonb_build_object('enfant_id', l.de_id))
                 from liens l join liens g on g.vers_id = l.de_id and g.type = 'parent'
                where l.vers_id = moi and l.type = 'parent'), '[]'::jsonb),
    'conjoints', coalesce((select jsonb_agg(noeud_json(case when l.de_id = moi then l.vers_id else l.de_id end, 0)
                                            || jsonb_build_object('lien_id', l.id, 'qualite', l.qualite))
                 from liens l where l.type = 'conjoint' and moi in (l.de_id, l.vers_id)), '[]'::jsonb),
    'enfants', coalesce((select jsonb_agg(noeud_json(l.vers_id, -1) || jsonb_build_object('qualite', l.qualite)
                                          order by x.annee_naissance nulls last, x.date_naissance)
                 from liens l join personnes x on x.id = l.vers_id where l.de_id = moi and l.type = 'parent'), '[]'::jsonb),
    'fratrie', coalesce((select jsonb_agg(noeud_json(s.id, 0) || jsonb_build_object('demi', s.communs < s.mes_parents)
                                          order by s.annee nulls last)
                 from (select l2.vers_id id, count(*) communs, max(y.annee_naissance) annee,
                              (select count(*) from liens where vers_id = moi and type = 'parent') mes_parents
                         from liens l1 join liens l2 on l2.de_id = l1.de_id and l2.type = 'parent' and l2.vers_id <> moi
                         join personnes y on y.id = l2.vers_id
                        where l1.vers_id = moi and l1.type = 'parent' group by l2.vers_id) s), '[]'::jsonb),
    'foyer', case when f is null then null else jsonb_build_object('id', f,
               'membres', (select jsonb_agg(jsonb_build_object('role', fm.role) || noeud_json(fm.personne_id, 0)
                                            order by fm.role, x.annee_naissance)
                             from foyer_membres fm join personnes x on x.id = fm.personne_id where fm.foyer_id = f)) end,
    'rattachements', mes_rattachements());
end $$;

-- ---------- Arbre d'une personne sur N générations (JSON : nœuds + liens) ----------
create or replace function arbre(p_personne uuid default null, p_generations int default 3, p_collateraux boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare racine uuid; n int; res jsonb;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  racine := coalesce(p_personne, ma_personne());
  if racine is null then raise exception 'Fiche famille introuvable : complétez d''abord votre fiche.'; end if;
  if niveau_personne(racine) = 'masque' then raise exception 'Cette fiche n''est pas visible.'; end if;
  n := least(greatest(coalesce(p_generations, 3), 1), 6);
  with recursive
    asc_(id, g) as (
      select racine, 0
      union select l.de_id, a.g + 1 from liens l join asc_ a on l.vers_id = a.id where l.type = 'parent' and a.g < n),
    desc_(id, g) as (
      select racine, 0
      union select l.vers_id, d.g - 1 from liens l join desc_ d on l.de_id = d.id where l.type = 'parent' and d.g > -n),
    coll as (   -- fratrie toujours ; oncles, tantes, grands-oncles si p_collateraux
      select l.vers_id id, a.g - 1 g from asc_ a join liens l on l.de_id = a.id and l.type = 'parent'
       where a.g = 1 or (p_collateraux and a.g >= 2)),
    tous as (select id, g from asc_ union select id, g from desc_ union select id, g from coll),
    conj as (select case when l.de_id = t.id then l.vers_id else l.de_id end id, t.g
               from liens l join tous t on t.id in (l.de_id, l.vers_id) where l.type = 'conjoint'),
    noeuds as (select distinct on (id) id, g from (select * from tous union all select * from conj) x
                order by id, abs(g), g)
  select jsonb_build_object(
           'racine', racine, 'generations', n,
           'noeuds', (select jsonb_agg(noeud_json(id, g) order by g desc) from noeuds),
           'liens', coalesce((select jsonb_agg(jsonb_build_object('de', l.de_id, 'vers', l.vers_id, 'type', l.type,
                               'qualite', case when voit_personne(l.vers_id) then l.qualite end))
                      from liens l where l.de_id in (select id from noeuds) and l.vers_id in (select id from noeuds)), '[]'::jsonb))
    into res;
  return res;
end $$;

-- ---------- Répertoire des membres (annuaire enrichi) ----------
create or replace function repertoire(p_recherche text default null, p_ville text default null, p_departement text default null,
                                      p_village_id int default null, p_competence text default null, p_langue text default null,
                                      p_limite int default 50, p_decalage int default 0)
returns table(id uuid, prenom text, nom text, ville text, departement text, village text, metier text,
              competences text[], langues text[], precisions text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q text;
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Le répertoire est réservé aux porteurs de la carte.'; end if;
  q := '%' || replace(replace(replace(btrim(coalesce(p_recherche, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select p.id, p.prenom, p.nom, p.ville, p.departement, coalesce(v.nom, p.village), p.metier,
           p.competences_codes, p.langues_codes, p.competences
      from profils p left join villages v on v.id = p.village_id
     where p.visible_annuaire                                   -- consentement exprès
       and p.charte_signee_le is not null
       and p.date_naissance is not null                         -- âge connu…
       and p.date_naissance <= current_date - interval '18 years' -- …et majeur
       and p.foyer_parent_id is null                            -- jamais un compte enfant
       and p.statut is distinct from 'suspendue'
       and p.id <> auth.uid()
       and (p_recherche is null or (coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.metier,'')) ilike q)
       and (p_ville is null or p.ville ilike p_ville)
       and (p_departement is null or p.departement = p_departement)
       and (p_village_id is null or p.village_id = p_village_id)
       and (p_competence is null or p_competence = any(p.competences_codes))
       and (p_langue is null or p_langue = any(p.langues_codes))
     order by p.nom, p.prenom
     limit least(greatest(coalesce(p_limite, 50), 1), 100) offset greatest(coalesce(p_decalage, 0), 0);
end $$;

-- ---------- Rattachement entre membres : demande puis confirmation ----------
create or replace function demander_rattachement(p_relation relation_rattachement, p_numero_membre text default null,
                                                 p_cible uuid default null, p_personne_locale uuid default null,
                                                 p_message text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare c profils; r uuid;
begin
  perform _exiger_membre_adulte();
  perform _ma_personne_assuree();
  if p_cible is not null then select * into c from profils where id = p_cible;
  else select * into c from profils where numero_membre = upper(btrim(p_numero_membre)); end if;
  -- même message dans tous les cas : on ne révèle ni l'existence d'un compte ni l'âge
  if c.id is null or c.id = auth.uid() or c.charte_signee_le is null or c.date_naissance is null
     or est_mineur(c.id) or c.foyer_parent_id is not null or c.statut = 'suspendue' then
    raise exception 'Membre introuvable ou non joignable.';
  end if;
  if p_personne_locale is not null and not (gere_personne(p_personne_locale)
       and exists(select 1 from personnes where id = p_personne_locale and profil_id is null)) then
    raise exception 'La fiche provisoire indiquée ne vous appartient pas.';
  end if;
  if (select count(*) from demandes_rattachement where demandeur_id = auth.uid() and statut = 'en_attente') >= 10 then
    raise exception 'Trop de demandes en attente.';
  end if;
  select id into r from demandes_rattachement where demandeur_id = auth.uid() and cible_id = c.id and statut = 'en_attente';
  if r is not null then return r; end if;
  insert into demandes_rattachement (demandeur_id, cible_id, relation, personne_locale_id, message)
  values (auth.uid(), c.id, p_relation, p_personne_locale, left(p_message, 300)) returning id into r;
  return r;
end $$;

create or replace function repondre_rattachement(p_demande uuid, p_accepte boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes_rattachement; dp uuid; cp uuid; loc uuid; s text; pd uuid; pc uuid; fd uuid; fc uuid;
begin
  select * into d from demandes_rattachement where id = p_demande for update;
  -- seule la personne visée confirme (ni le demandeur, ni le gouvernement à sa place)
  if d.id is null or d.cible_id is distinct from auth.uid() then raise exception 'Demande introuvable.'; end if;
  if d.statut <> 'en_attente' then raise exception 'Cette demande a déjà reçu une réponse.'; end if;
  if not p_accepte then
    update demandes_rattachement set statut = 'refusee', repondu_le = now() where id = d.id;
    return 'refusee';
  end if;
  select id into dp from personnes where profil_id = d.demandeur_id;
  cp := _ma_personne_assuree();
  loc := d.personne_locale_id;
  if d.relation = 'parent' then
    -- doublon probable : le parent de même sexe saisi à la main par le demandeur
    if loc is null then
      select l.de_id into loc from liens l join personnes x on x.id = l.de_id
       where l.vers_id = dp and l.type = 'parent' and x.profil_id is null
         and x.sexe is not distinct from (select sexe from personnes where id = cp) limit 1;
    end if;
    if loc is not null then perform _fusionner(cp, loc); end if;
    insert into liens (de_id, vers_id, type, qualite) values (cp, dp, 'parent', 'naissance') on conflict do nothing;
  elsif d.relation = 'enfant' then
    if loc is not null then perform _fusionner(cp, loc); end if;
    insert into liens (de_id, vers_id, type, qualite) values (dp, cp, 'parent', 'naissance') on conflict do nothing;
  elsif d.relation = 'conjoint' then
    if loc is not null then perform _fusionner(cp, loc); end if;
    if not exists(select 1 from liens where type = 'conjoint' and least(de_id, vers_id) = least(dp, cp)
                    and greatest(de_id, vers_id) = greatest(dp, cp)) then
      insert into liens (de_id, vers_id, type, qualite) values (dp, cp, 'conjoint', 'mariage');
    end if;
    -- un seul foyer pour le couple
    select foyer_id into fd from foyer_membres where personne_id = dp and role in ('responsable','conjoint');
    select foyer_id into fc from foyer_membres where personne_id = cp and role in ('responsable','conjoint');
    if fd is null then
      insert into foyers (cree_par) values (d.demandeur_id) returning id into fd;
      insert into foyer_membres (foyer_id, personne_id, role) values (fd, dp, 'responsable');
    end if;
    if fc is not null and fc <> fd then
      delete from foyer_membres where foyer_id = fc and personne_id = cp;
      insert into foyer_membres (foyer_id, personne_id, role)
        select fd, personne_id, role from foyer_membres where foyer_id = fc and role not in ('responsable','conjoint')
        on conflict do nothing;
      delete from foyers where id = fc and not exists(select 1 from foyer_membres where foyer_id = fc and role in ('responsable','conjoint'));
    end if;
    delete from foyer_membres where foyer_id = fd and personne_id = cp;
    insert into foyer_membres (foyer_id, personne_id, role) values (fd, cp, 'conjoint');
  elsif d.relation = 'frere_soeur' then
    if loc is not null then perform _fusionner(cp, loc); end if;
    foreach s in array array['M','F'] loop
      select l.de_id into pd from liens l join personnes x on x.id = l.de_id where l.vers_id = dp and l.type = 'parent' and x.sexe = s limit 1;
      select l.de_id into pc from liens l join personnes x on x.id = l.de_id where l.vers_id = cp and l.type = 'parent' and x.sexe = s limit 1;
      if pd is not null and pc is not null and pd <> pc then
        -- même parent saisi deux fois : on garde la fiche du membre, sinon celle de la personne qui confirme
        if (select profil_id from personnes where id = pd) is not null then perform _fusionner(pd, pc); pc := pd;
        else perform _fusionner(pc, pd); pd := pc; end if;
      end if;
      if pd is not null then insert into liens (de_id, vers_id, type, qualite) values (pd, cp, 'parent', 'naissance') on conflict do nothing; end if;
      if pc is not null then insert into liens (de_id, vers_id, type, qualite) values (pc, dp, 'parent', 'naissance') on conflict do nothing; end if;
      pd := null; pc := null;
    end loop;
  end if;
  update demandes_rattachement set statut = 'acceptee', repondu_le = now() where id = d.id;
  return 'acceptee';
end $$;

create or replace function annuler_rattachement(p_demande uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update demandes_rattachement set statut = 'annulee', repondu_le = now()
   where id = p_demande and demandeur_id = auth.uid() and statut = 'en_attente';
  if not found then raise exception 'Demande introuvable.'; end if;
end $$;

-- ---------- Outils du gouvernement ----------
create or replace function fusionner_personnes(p_garder uuid, p_absorber uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  if exists(select 1 from personnes where id = p_absorber and profil_id is not null) then
    raise exception 'La fiche absorbée ne doit pas être celle d''un membre.';
  end if;
  perform _fusionner(p_garder, p_absorber);
end $$;

-- Fiches encore remplies en texte libre, à reprendre avec le membre (au forum, en mode accompagné)
create or replace function fiches_a_reprendre()
returns table(id uuid, membre text, numero text, pere text, mere text, conjoint text, enfants text, fratrie text,
              parents_saisis int, foyer_saisi boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  return query
    select p.id, nom_affiche(p.id), p.numero_membre, p.pere, p.mere, p.conjoint, p.enfants, p.fratrie,
           (select count(*)::int from liens l join personnes x on x.id = l.vers_id where x.profil_id = p.id and l.type = 'parent'),
           exists(select 1 from foyer_membres fm join personnes x on x.id = fm.personne_id where x.profil_id = p.id)
      from profils p
     where coalesce(p.pere, p.mere, p.conjoint, p.enfants, p.fratrie) is not null
     order by p.nom, p.prenom;
end $$;

-- =====================================================================
--  Reprise : une personne pour chaque profil existant
-- =====================================================================
do $$ begin
  perform set_config('dk.systeme', '1', true);
  insert into personnes (profil_id, prenom, nom, date_naissance, village_id, cree_par)
  select p.id, nullif(btrim(p.prenom),''), nullif(btrim(p.nom),''), p.date_naissance, p.village_id, p.id
    from profils p where not exists(select 1 from personnes x where x.profil_id = p.id);
  perform set_config('dk.systeme', '0', true);
end $$;

-- =====================================================================
--  Droits d'accès (Row Level Security)
-- =====================================================================
alter table villages enable row level security;
alter table ref_langues enable row level security;
alter table ref_competences enable row level security;
alter table personnes enable row level security;
alter table liens enable row level security;
alter table foyers enable row level security;
alter table foyer_membres enable row level security;
alter table demandes_rattachement enable row level security;

drop policy if exists r_ref_langues on ref_langues;     create policy r_ref_langues on ref_langues for select using (true);
drop policy if exists w_ref_langues on ref_langues;     create policy w_ref_langues on ref_langues for all using (est_admin()) with check (est_admin());
drop policy if exists r_ref_competences on ref_competences; create policy r_ref_competences on ref_competences for select using (true);
drop policy if exists w_ref_competences on ref_competences; create policy w_ref_competences on ref_competences for all using (est_admin()) with check (est_admin());
drop policy if exists r_villages on villages;           create policy r_villages on villages for select using (auth.uid() is not null);
drop policy if exists w_villages on villages;           create policy w_villages on villages for all using (est_gouvernement()) with check (est_gouvernement());

-- Personnes : lecture complète par le foyer, le gestionnaire et le gouvernement ; l'arbre partagé passe par arbre()
drop policy if exists r_personnes on personnes;  create policy r_personnes on personnes for select using (voit_personne(id));
drop policy if exists i_personnes on personnes;  create policy i_personnes on personnes for insert with check (est_gouvernement());
drop policy if exists u_personnes on personnes;  create policy u_personnes on personnes for update using (gere_personne(id)) with check (gere_personne(id));
drop policy if exists d_personnes on personnes;  create policy d_personnes on personnes for delete using (gere_personne(id) and profil_id is null);

drop policy if exists r_liens on liens;  create policy r_liens on liens for select using (voit_personne(de_id) or voit_personne(vers_id));
drop policy if exists i_liens on liens;  create policy i_liens on liens for insert with check (gere_personne(de_id) and gere_personne(vers_id));
drop policy if exists d_liens on liens;  create policy d_liens on liens for delete using (gere_personne(de_id) or gere_personne(vers_id));

drop policy if exists r_foyers on foyers;  create policy r_foyers on foyers for select using (est_gouvernement() or est_de_mon_foyer(id));
drop policy if exists w_foyers on foyers;  create policy w_foyers on foyers for all using (est_gouvernement()) with check (est_gouvernement());
drop policy if exists r_foyer_membres on foyer_membres;  create policy r_foyer_membres on foyer_membres for select using (est_gouvernement() or est_de_mon_foyer(foyer_id));
drop policy if exists w_foyer_membres on foyer_membres;  create policy w_foyer_membres on foyer_membres for all using (est_gouvernement()) with check (est_gouvernement());

drop policy if exists r_rattachements on demandes_rattachement;  create policy r_rattachements on demandes_rattachement for select using (
  demandeur_id = auth.uid() or cible_id = auth.uid() or est_gouvernement());

-- Tables : rien pour les visiteurs ; les membres passent par la RLS
-- (Supabase accorde ALL — TRUNCATE compris, que la RLS ne filtre pas — par défaut : on repart de zéro)
revoke all on villages, ref_langues, ref_competences, personnes, liens, foyers, foyer_membres, demandes_rattachement
  from anon, authenticated;
grant select on ref_langues, ref_competences to anon, authenticated;
grant select, insert, update, delete on villages, ref_langues, ref_competences, personnes, liens, foyers, foyer_membres
  to authenticated;                                   -- filtré par la RLS ci-dessus
grant select on demandes_rattachement to authenticated;  -- écriture par RPC uniquement
grant usage on sequence villages_id_seq to authenticated;

-- Fonctions : jamais pour public/anon ; internes jamais appelables depuis l'API
do $$ declare f text; begin
  foreach f in array array[
    'ma_personne()','est_de_mon_foyer(uuid)','gere_personne(uuid)','meme_foyer(uuid)','voit_personne(uuid)',
    'ajouter_parent(uuid,text,jsonb,text)','ajouter_conjoint(jsonb,text)','ajouter_enfant(jsonb,uuid,text)',
    'ajouter_frere_soeur(jsonb,boolean,boolean)','modifier_personne(uuid,jsonb)','retirer_personne(uuid)',
    'relier_personnes(uuid,uuid,type_lien_personne,text)','retirer_du_foyer(uuid)','proposer_village(text,text)',
    'mes_rattachements()','ma_fiche_famille()','arbre(uuid,int,boolean)',
    'repertoire(text,text,text,int,text,text,int,int)',
    'demander_rattachement(relation_rattachement,text,uuid,uuid,text)','repondre_rattachement(uuid,boolean)',
    'annuler_rattachement(uuid)','fusionner_personnes(uuid,uuid)','fiches_a_reprendre()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    '_exiger_membre_adulte()','_ma_personne_assuree()','_mon_foyer(boolean)','_ecrire_personne(uuid,jsonb)',
    '_creer_personne(jsonb,text)','_fusionner(uuid,uuid)',
    'personne_mineure(uuid)','niveau_personne(uuid)','personne_json(uuid)','noeud_json(uuid,int)',
    'personnes_controler()','liens_controler()','profils_vers_personne()','profils_effacer_personne()',
    'profils_valider_codes()','journaliser_famille()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
-- (personne_mineure, niveau_personne, personne_json, noeud_json ne servent qu'à l'intérieur des RPC)
