-- =====================================================================
--  DIÉMÉ KUNDA : parcours de résolution des demandes, réponses types préremplies (SANS IA),
--  annuaire des services extérieurs, tâches internes, relances, revue des contenus
--  Fichier : parcours_reponse_v2.sql   (PROPOSITION, NON APPLIQUÉE) — remplace parcours_reponse.sql
--  Conception : /home/claude/acteurs/V5-parcours-reponse.md ; front : /home/claude/acteurs/V6-parcours-front-NOTES.md
--  Base : hvgssknvcbuqqjclbzfm, relue en LECTURE SEULE le 27/12/2026 (02:15), APRÈS backoffice_dossier.sql et
--  backoffice_fiches.sql : 356 fonctions, colonnes et politiques identiques à la réplique locale (empreintes md5).
--
--  Changements v2 (par rapport à parcours_reponse.sql) :
--   - peut_repondre_demande() = lit_echanges_demande() (même règle que le dossier ; le gouvernement seul n'y est pas).
--   - Personne concernée = demandes.beneficiaire_id (département, « déjà tenté ») ; numéro DOS- dans les titres.
--   - mes_a_traiter_parcours() a les 13 colonnes de mes_a_traiter() (personne_id, profil_id, prenom, pour_prenom,
--     demande_id) pour s'afficher dans le même écran « À traiter ».
--   - prochaine_etape() renvoie aussi numero, guides.pieces, la liste des membres du pôle (responsables possibles).
--   - Tâches ajoutées à la main : contrôle _piece_interdite() (règle normalisée de la base) en plus de _libelle_interdit().
--   - Nouveau motif « École de mon enfant » (jeunesse:ecole-de-mon-enfant) : son parcours.
--   - Édition des contenus par le pôle : modifier_contenu() (versionnée), en plus des droits directs.
--   - Tâche planifiée dk-relances : ACTIVÉE (section 9, accord du président du 27/12) avec départ doux, de jour
--     seulement (8 h - 19 h 07, heure de Paris), au plus 3 rappels à la direction, sans doublon ni fermeture automatique.
--     Essai à blanc : select * from public.relances_a_blanc();  (relances_essai_a_blanc.sql)
--   - V6-corrections : _libelle_interdit / _piece_interdite normalisés, statut administratif d'étranger, nationalité,
--     religion refusés ; pièce d'identité seulement dans une démarche de papiers (demander_piece redéfinie).
--
--  Décisions du président appliquées :
--   - AUCUN assistant IA. Réponses types par motif et par étape, préremplies par gabarit (reponses_preparees).
--     Seul appliquer_actions(), déclenché par « Confirmer et envoyer » d'un membre du pôle, écrit à la famille.
--   - Orienter vers un service RÉELLEMENT disponible (annuaire filtré par département), tâches internes avec
--     responsable et échéance, jamais de dossier qui dort, contenus datés, sourcés, versionnés et revus.
--   - Le gouvernement ne lit JAMAIS les échanges famille–pôle (D1) ; santé : Solidarité habilitée seulement (B2).
--   - Jamais de RIB, IBAN, numéro de sécurité sociale, casier, document médical (_piece_interdite, _libelle_interdit).
--   - Ce qui n'a pas pu être vérifié est en statut 'a_valider' et inactif.
--  Rejouable : if not exists, create or replace, drop … if exists, on conflict. Testé deux fois de suite sur la
--  réplique locale (scripts /root/v6pr), avec tests de droits.
--  Les délais (heures) sont des PROPOSITIONS à faire valider par le président (tableau dans les NOTES V6).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Fonctions de droits
-- ---------------------------------------------------------------------
create or replace function public.peut_repondre_demande(d uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select lit_echanges_demande(d);
$$;
comment on function public.peut_repondre_demande(uuid) is
  'Répond à une demande au titre de son pôle (référent, membre du pôle hors jeune relève ; santé : référent ou direction du pôle). Le rôle gouvernement seul ne suffit pas (D1).';

create or replace function public._est_famille_demande(d uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and auth.uid() = any(_famille_demande(d));
$$;

create or replace function public._est_equipe()
returns boolean language sql stable security definer set search_path = public as $$
  select est_gouvernement() or exists(select 1 from pole_membres where profil_id = auth.uid());
$$;

-- Écrit un contenu de référence : gouvernement, ou direction du pôle responsable.
create or replace function public._gere_contenu(p_pole text)
returns boolean language sql stable security definer set search_path = public as $$
  select est_gouvernement() or (p_pole is not null and dirige_le_pole(p_pole));
$$;

create or replace function public._direction_pole(p_pole text)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(profil_id), '{}') from pole_membres where pole_id = p_pole and fonction in ('responsable','adjoint');
$$;

-- V6-corrections I4 : tout ce qui touche au statut administratif d'étranger, à la nationalité, à la religion.
-- Même normalisation que _piece_interdite (minuscules, sans accents, points retirés « R.I.B. » -> « rib », lettres
-- isolées recollées, version sans espaces pour les expressions). Utilisée par _libelle_interdit ET _piece_interdite.
create or replace function public._statut_etranger(t text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(t, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as s
  ), b as (
    select regexp_replace(s, '\m([a-z]) (?=[a-z]\M)', '\1', 'g') as mots, replace(s, ' ', '') as colle from a
  )
  select mots ~ '\m(oqtf|ofpra|cnda|ofii|asile|apatrides?|religions?|religieux|religieuses?|confessions?|nationalites?|naturalisations?|regularisations?)\M'
      or colle ~ ('(cartedesejour|cartesdesejour|titredesejour|titresdesejour|droitdesejour|autorisationdesejour|autorisationprovisoiredesejour'
              || '|visadelongsejour|cartederesident|cartesderesident|recepisse|prefecture|statutadministratif|situationadministrative'
              || '|statutdetranger|titredetranger|regularis|sanspapier|naturalis|demandedasile|demandeurdasile|droitdasile'
              || '|obligationdequitter|nationalit|religio)')
  from b;
$$;

-- Pièce d'identité (française ou autre) : demandable SEULEMENT dans une démarche de papiers (voir _demande_papiers).
create or replace function public._piece_identite(t text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(t, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as s
  )
  select s ~ '\m(cni|passeports?)\M'
      or replace(s, ' ', '') ~ '(cartedidentite|cartesdidentite|cartenationaledidentite|piecedidentite|piecesdidentite|titredidentite|justificatifdidentite|passeport)'
  from a;
$$;

-- Ce que la maison ne demande ni ne pose jamais (même règle que l’écran), normalisé (V6-corrections I4).
create or replace function public._libelle_interdit(t text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(t, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as s
  ), b as (
    select regexp_replace(s, '\m([a-z]) (?=[a-z]\M)', '\1', 'g') as mots, replace(s, ' ', '') as colle from a
  )
  select mots ~ '\m(ribs?|iban|nir|secu)\M'
      or colle ~ '(securitesociale|numerodesecu|casier|ordonnance|certificatmedical|certificatsmedicaux|compterendumedical|comptesrendusmedicaux)'
      or _statut_etranger(t)
  from b;
$$;

-- _piece_interdite (production, backoffice_fiches.sql § 11) : même règle, plus le statut administratif d'étranger,
-- la nationalité et la religion (V6-corrections I4). Utilisée par demander_piece (écran « Demander une pièce »).
create or replace function public._piece_interdite(p_libelle text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(p_libelle, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as t
  ), b as (
    select regexp_replace(t, '\m([a-z]) (?=[a-z]\M)', '\1', 'g') as mots, replace(t, ' ', '') as colle from a
  )
  select mots ~ '\m(ribs?|iban|nir|secu|cpam|ameli)\M'
      or colle ~ ('(identitebancaire|relevesbancaires?|relevesdecompte|relevedecompte|coordonneesbancaires|ibanfr'
              || '|securitesociale|numerodesecu|vitale|carnetdesante'
              || '|medic|medecin|ordonnance|hospitalis|resultatsdanalyse|resultatdanalyse|analysesdesang|analysedesang|bilansanguin'
              || '|arretdetravail|arretmaladie|avisdarret|casier|motdepasse|codedacces|codeacces|codepin|codesecret|codeconfidentiel)')
      or (colle ~ 'diagnostic' and colle !~ '(diagnosticsimmobiliers?|diagnosticimmobilier|diagnosticdeperformance|diagnosticsdeperformance|performanceenergetique|diagnostictechnique)')
      or _statut_etranger(p_libelle)
  from b;
$$;

-- Département de la personne concernée (celui de son compte si elle en a un, sinon celui de l’auteur).
create or replace function public._departement_demande(d uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(btrim(pr.departement), '') from demandes x join personnes pe on pe.id = coalesce(x.beneficiaire_id, x.pour_personne_id)
       join profils pr on pr.id = pe.profil_id where x.id = d),
    (select nullif(btrim(pr.departement), '') from demandes x join profils pr on pr.id = x.auteur_id where x.id = d));
$$;

-- ---------------------------------------------------------------------
-- 2. Contenus de référence (datés, sourcés, versionnés, revus)
-- ---------------------------------------------------------------------
create table if not exists public.versions_contenus (
  id          bigint generated always as identity primary key,
  objet       text not null check (objet in ('fiche','service','modele')),
  cle         text not null,
  version     int not null,
  contenu     jsonb not null,
  modifie_par uuid references profils(id),
  modifie_le  timestamptz not null default now()
);
create index if not exists versions_contenus_cle on public.versions_contenus (objet, cle, version desc);

create table if not exists public.fiches_demarches (
  cle             text primary key,
  pole_id         text not null references poles(id),          -- pôle responsable
  responsable_id  uuid references profils(id),                  -- personne du pôle qui tient la fiche
  titre           text not null,
  pour_qui        text,
  etapes          jsonb not null default '[]'::jsonb check (jsonb_typeof(etapes) = 'array'),
  a_garder        text,                                          -- « à garder pour vous, ne pas nous l’envoyer »
  lien_officiel   text not null check (lien_officiel ~ '^https://'),
  source_titre    text not null,
  source_date     text,                                          -- date affichée par la page (« Vérifié le … »)
  consultee_le    date not null,                                 -- date de vérification de la source
  contient_montant boolean not null default false,
  prochaine_revue date not null,
  statut          text not null default 'a_valider' check (statut in ('source_verifiee','a_valider','valide','a_reverifier','archive')),
  actif           boolean not null default false,
  relue_par       uuid references profils(id),
  relue_le        timestamptz,
  version         int not null default 1,
  maj_par         uuid references profils(id),
  maj_le          timestamptz not null default now(),
  constraint fiche_active_verifiee check (not actif or statut in ('source_verifiee','valide','a_reverifier'))
);

create table if not exists public.services_exterieurs (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,                          -- clé stable (ex. 'mdph-93')
  type            text not null,                                  -- ce que l’action « Orienter vers » cherche (ex. 'mdph')
  nom             text not null,
  portee          text not null check (portee in ('national','regional','departemental','communal','etablissement')),
  departements    text[] not null default '{}',                   -- vide = partout
  commune_nom     text,
  etablissement   text,
  pour_qui        text,
  telephone       text,
  telephone_note  text,
  email           text,
  site            text check (site is null or site ~ '^https://'),
  adresse         text,
  horaires        text,
  a_apporter      text[] not null default '{}',                   -- ce que la famille apporte AU SERVICE
  limites         text,
  pole_id         text not null references poles(id),
  responsable_id  uuid references profils(id),
  source_url      text not null check (source_url ~ '^https://'),
  source_date     text,
  verifie_le      date not null,
  verifie_par     uuid references profils(id),
  prochaine_revue date not null,
  statut          text not null default 'a_valider' check (statut in ('source_verifiee','a_valider','valide','a_reverifier','archive')),
  actif           boolean not null default false,
  version         int not null default 1,
  maj_par         uuid references profils(id),
  maj_le          timestamptz not null default now(),
  constraint service_actif_verifie check (not actif or statut in ('source_verifiee','valide','a_reverifier'))
);
create index if not exists services_exterieurs_type on public.services_exterieurs (type, actif);
create index if not exists services_exterieurs_dep on public.services_exterieurs using gin (departements);
comment on table public.services_exterieurs is
  'Annuaire des services extérieurs (reprend V3-services-exterieurs). Un numéro n’est affiché que s’il a été lu sur la page source.';

create table if not exists public.parcours (
  cle             text primary key,                         -- = guides.cle, ou 'commun:message-libre'
  guide_cle       text unique references guides(cle) on delete set null,
  service_id      text references services(id),
  pole_id         text not null references poles(id),
  libelle         text not null,
  objectif        text,
  critere_cloture text not null,
  pieces_mode     text not null default 'discret' check (pieces_mode in ('aucun','discret','depot')),
  alerte          text,
  statut          text not null default 'propose' check (statut in ('propose','valide','archive')),
  actif           boolean not null default true,
  valide_par      uuid references profils(id),
  valide_le       timestamptz,
  maj_le          timestamptz not null default now()
);

create table if not exists public.parcours_etapes (
  parcours_cle        text not null references parcours(cle) on delete cascade,
  ordre               smallint not null check (ordre between 1 and 20),
  code                text not null check (code in ('tri','accueil','pieces','solution','suivi','cloture')),
  titre_equipe        text not null,
  titre_famille       text not null,
  attendu_de          text not null check (attendu_de in ('equipe','famille','tiers')),
  delai_heures        int not null check (delai_heures between 1 and 2000),        -- délai cible (proposition)
  delai_urgent_heures int not null check (delai_urgent_heures between 1 and 2000), -- si la demande est urgente
  delai_note          text,
  primary key (parcours_cle, ordre)
);

create table if not exists public.modeles_reponse (
  cle             text primary key,
  parcours_cle    text references parcours(cle) on delete cascade,   -- null = modèle commun
  pole_id         text references poles(id),                           -- null = commun (gouvernement)
  responsable_id  uuid references profils(id),
  etape_code      text not null,
  titre           text not null,
  texte           text not null check (char_length(texte) <= 4000),
  source          text not null default 'Rédigé par V5 le 27/12/2026 (aucun fait hors des fiches démarches)',
  verifie_le      date not null default current_date,
  prochaine_revue date not null default (current_date + 365),
  statut          text not null default 'propose' check (statut in ('propose','valide','a_reverifier','archive')),
  actif           boolean not null default true,
  version         int not null default 1,
  maj_par         uuid references profils(id),
  maj_le          timestamptz not null default now()
);

create table if not exists public.actions_types (
  cle          text primary key,
  parcours_cle text not null,
  etape_ordre  smallint not null,
  ordre        smallint not null,
  type         text not null check (type in ('message','question','demander_piece','envoyer_fiche','orienter',
                                             'proposer_rdv','proposer_accompagnant','action_interne','clore','ranger_motif')),
  libelle      text not null,
  payload      jsonb not null default '{}'::jsonb,
  modele_cle   text references modeles_reponse(cle) on delete set null,
  actif        boolean not null default true,
  statut       text not null default 'propose' check (statut in ('propose','a_valider','valide','archive')),
  foreign key (parcours_cle, etape_ordre) references parcours_etapes(parcours_cle, ordre) on delete cascade,
  constraint action_inactive_si_a_valider check (statut <> 'a_valider' or not actif),
  constraint action_sans_interdit check (type not in ('question','demander_piece')
                                         or not _libelle_interdit(coalesce(payload->>'texte','') || ' ' || coalesce(payload->>'libelle','')))
);
create index if not exists actions_types_parcours on public.actions_types (parcours_cle, etape_ordre, ordre);

-- Une fiche envoyée doit exister ; une fiche inactive ne peut pas être une action active ; une orientation dit quel type de service chercher.
create or replace function public._actions_types_verif()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.type = 'envoyer_fiche' then
    if not exists(select 1 from fiches_demarches f where f.cle = new.payload->>'fiche') then
      raise exception 'Fiche démarche inconnue : %', new.payload->>'fiche';
    end if;
    if new.actif and not exists(select 1 from fiches_demarches f where f.cle = new.payload->>'fiche' and f.actif) then
      raise exception 'La fiche % n’est pas validée : l’action doit rester inactive.', new.payload->>'fiche';
    end if;
  end if;
  if new.type = 'orienter' and coalesce(new.payload->>'type_service', '') = '' then
    raise exception 'Une orientation doit dire quel type de service chercher.';
  end if;
  return new;
end $$;
drop trigger if exists actions_types_verif on public.actions_types;
create trigger actions_types_verif before insert or update on public.actions_types
  for each row execute function public._actions_types_verif();

-- Versions : chaque modification d’une fiche, d’un service ou d’un modèle garde l’ancienne version.
create or replace function public._versionner()
returns trigger language plpgsql security definer set search_path = public as $$
declare meta text[] := array['version','maj_par','maj_le'];
        v_objet text := case tg_table_name when 'fiches_demarches' then 'fiche' when 'services_exterieurs' then 'service' else 'modele' end;
        v_cle text := coalesce(to_jsonb(old)->>'code', to_jsonb(old)->>'cle');
begin
  if (to_jsonb(new) - meta) is distinct from (to_jsonb(old) - meta) then
    insert into versions_contenus (objet, cle, version, contenu, modifie_par)
    values (v_objet, v_cle, old.version, to_jsonb(old), auth.uid());
    new.version := old.version + 1;
    new.maj_par := auth.uid();
    new.maj_le := now();
  else
    new.version := old.version; new.maj_le := old.maj_le; new.maj_par := old.maj_par;
  end if;
  return new;
end $$;
drop trigger if exists fiches_demarches_versions on public.fiches_demarches;
create trigger fiches_demarches_versions before update on public.fiches_demarches for each row execute function public._versionner();
drop trigger if exists services_exterieurs_versions on public.services_exterieurs;
create trigger services_exterieurs_versions before update on public.services_exterieurs for each row execute function public._versionner();
drop trigger if exists modeles_reponse_versions on public.modeles_reponse;
create trigger modeles_reponse_versions before update on public.modeles_reponse for each row execute function public._versionner();

-- ---------------------------------------------------------------------
-- 3. Tables liées à une demande
-- ---------------------------------------------------------------------
create table if not exists public.demande_parcours (
  demande_id          uuid primary key references demandes(id) on delete cascade,
  parcours_cle        text not null references parcours(cle),
  etape_ordre         smallint not null default 1,
  attendu_de          text not null default 'equipe' check (attendu_de in ('equipe','famille','tiers')),
  echeance_le         timestamptz,                 -- prochaine action attendue
  relances            smallint not null default 0,
  derniere_relance_le timestamptz,
  remontee_le         timestamptz,                 -- remontée à la direction du pôle
  maj_le              timestamptz not null default now(),
  maj_par             uuid references profils(id)
);
create index if not exists demande_parcours_echeance on public.demande_parcours (echeance_le);

create table if not exists public.taches_famille (
  id          uuid primary key default gen_random_uuid(),
  demande_id  uuid not null references demandes(id) on delete cascade,
  type        text not null check (type in ('a_faire','piece','rdv','fiche','orientation')),
  libelle     text not null check (char_length(libelle) between 3 and 300),
  detail      text check (char_length(detail) <= 1000),
  lien        text check (lien is null or lien ~ '^https://'),
  fiche_cle   text references fiches_demarches(cle) on delete set null,
  service_id  uuid references services_exterieurs(id) on delete set null,
  piece_id    uuid references demande_pieces(id) on delete set null,
  action_cle  text references actions_types(cle) on delete set null,
  echeance    date,
  ordre       smallint not null default 0,
  faite_le    timestamptz,
  faite_par   uuid references profils(id),
  annulee_le  timestamptz,
  cree_par    uuid references profils(id) default auth.uid(),
  cree_le     timestamptz not null default now()
);
create index if not exists taches_famille_demande on public.taches_famille (demande_id, ordre);

-- Ce que la maison fait elle-même (appeler un organisme, prendre un rendez-vous, envoyer un accompagnant, préparer un courrier…).
-- Sert aussi de trace « déjà tenté pour cette personne » (résultat en liste fermée, comme recours_services de V3).
create table if not exists public.taches_internes (
  id                  uuid primary key default gen_random_uuid(),
  demande_id          uuid not null references demandes(id) on delete cascade,
  action_cle          text references actions_types(cle) on delete set null,
  genre               text not null check (genre in ('appeler_organisme','prendre_rdv','envoyer_accompagnant','preparer_courrier','action_maison','autre')),
  libelle             text not null check (char_length(libelle) between 3 and 300),
  libelle_famille     text check (char_length(libelle_famille) <= 300),   -- « Nous nous en occupons : … » (null = invisible pour la famille)
  service_id          uuid references services_exterieurs(id) on delete set null,
  responsable_id      uuid not null references profils(id) default auth.uid(),
  echeance            timestamptz not null,
  statut              text not null default 'a_faire' check (statut in ('a_faire','fait','annule')),
  resultat            text check (resultat in ('fait','en_attente','accorde','refuse','non_eligible','delai_trop_long',
                                               'injoignable','coordonnees_fausses','personne_refuse','sans_objet')),
  note                text check (char_length(note) <= 280),            -- pas de diagnostic ni de traitement
  accord_personne     boolean not null default false,                    -- obligatoire pour appeler un organisme au nom de la personne
  relances            smallint not null default 0,
  derniere_relance_le timestamptz,
  remontee_le         timestamptz,
  cree_par            uuid references profils(id) default auth.uid(),
  cree_le             timestamptz not null default now(),
  fait_le             timestamptz,
  constraint appel_avec_accord check (genre <> 'appeler_organisme' or accord_personne)
);
create index if not exists taches_internes_responsable on public.taches_internes (responsable_id, statut, echeance);
create index if not exists taches_internes_demande on public.taches_internes (demande_id);

-- ---------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------
alter table public.versions_contenus   enable row level security;
alter table public.fiches_demarches    enable row level security;
alter table public.services_exterieurs enable row level security;
alter table public.parcours            enable row level security;
alter table public.parcours_etapes     enable row level security;
alter table public.modeles_reponse     enable row level security;
alter table public.actions_types       enable row level security;
alter table public.demande_parcours    enable row level security;
alter table public.taches_famille      enable row level security;
alter table public.taches_internes     enable row level security;

-- Fiches : la famille lit les fiches actives (elle les reçoit) ; l’équipe lit tout ; la direction du pôle écrit.
drop policy if exists r_fiches_demarches on public.fiches_demarches;
create policy r_fiches_demarches on public.fiches_demarches for select to authenticated using (actif or _est_equipe());
drop policy if exists w_fiches_demarches on public.fiches_demarches;
create policy w_fiches_demarches on public.fiches_demarches for all to authenticated
  using (_gere_contenu(pole_id)) with check (_gere_contenu(pole_id));

-- Annuaire : lu par l’équipe ; écrit par la direction du pôle responsable.
drop policy if exists r_services_exterieurs on public.services_exterieurs;
create policy r_services_exterieurs on public.services_exterieurs for select to authenticated using (_est_equipe());
drop policy if exists w_services_exterieurs on public.services_exterieurs;
create policy w_services_exterieurs on public.services_exterieurs for all to authenticated
  using (_gere_contenu(pole_id)) with check (_gere_contenu(pole_id));

drop policy if exists r_versions_contenus on public.versions_contenus;
create policy r_versions_contenus on public.versions_contenus for select to authenticated using (_est_equipe());

drop policy if exists r_parcours on public.parcours;
create policy r_parcours on public.parcours for select to authenticated using (_est_equipe());
drop policy if exists w_parcours on public.parcours;
create policy w_parcours on public.parcours for all to authenticated using (_gere_contenu(pole_id)) with check (_gere_contenu(pole_id));

drop policy if exists r_parcours_etapes on public.parcours_etapes;
create policy r_parcours_etapes on public.parcours_etapes for select to authenticated using (_est_equipe());
drop policy if exists w_parcours_etapes on public.parcours_etapes;
create policy w_parcours_etapes on public.parcours_etapes for all to authenticated
  using (_gere_contenu((select p.pole_id from parcours p where p.cle = parcours_cle)))
  with check (_gere_contenu((select p.pole_id from parcours p where p.cle = parcours_cle)));

drop policy if exists r_modeles_reponse on public.modeles_reponse;
create policy r_modeles_reponse on public.modeles_reponse for select to authenticated using (_est_equipe());
drop policy if exists w_modeles_reponse on public.modeles_reponse;
create policy w_modeles_reponse on public.modeles_reponse for all to authenticated
  using (_gere_contenu(pole_id)) with check (_gere_contenu(pole_id));

drop policy if exists r_actions_types on public.actions_types;
create policy r_actions_types on public.actions_types for select to authenticated using (_est_equipe());
drop policy if exists w_actions_types on public.actions_types;
create policy w_actions_types on public.actions_types for all to authenticated
  using (_gere_contenu((select p.pole_id from parcours p where p.cle = parcours_cle)))
  with check (_gere_contenu((select p.pole_id from parcours p where p.cle = parcours_cle)));

-- Liées à une demande : le pôle qui répond et la famille. Écriture : fonctions seulement.
drop policy if exists r_demande_parcours on public.demande_parcours;
create policy r_demande_parcours on public.demande_parcours for select to authenticated
  using (peut_repondre_demande(demande_id) or _est_famille_demande(demande_id));
drop policy if exists r_taches_famille on public.taches_famille;
create policy r_taches_famille on public.taches_famille for select to authenticated
  using (peut_repondre_demande(demande_id) or _est_famille_demande(demande_id));
-- Tâches internes : le pôle seulement (la famille voit « Nous nous en occupons » par suivi_famille()).
drop policy if exists r_taches_internes on public.taches_internes;
create policy r_taches_internes on public.taches_internes for select to authenticated
  using (peut_repondre_demande(demande_id));

revoke all on public.versions_contenus, public.fiches_demarches, public.services_exterieurs, public.parcours, public.parcours_etapes,
              public.modeles_reponse, public.actions_types, public.demande_parcours, public.taches_famille, public.taches_internes from anon;
revoke insert, update, delete on public.versions_contenus, public.demande_parcours, public.taches_famille, public.taches_internes from authenticated;
grant select on public.versions_contenus, public.fiches_demarches, public.services_exterieurs, public.parcours, public.parcours_etapes,
               public.modeles_reponse, public.actions_types, public.demande_parcours, public.taches_famille, public.taches_internes to authenticated;
grant insert, update, delete on public.fiches_demarches, public.services_exterieurs, public.parcours, public.parcours_etapes,
               public.modeles_reponse, public.actions_types to authenticated;


-- =====================================================================
-- 5. DONNÉES (générées depuis les guides en base au 27/12/2026)
-- Rejouable : une ligne n’est réécrite que tant que le pôle ne l’a pas relue ou validée.
-- =====================================================================

-- 5.1 Annuaire des services extérieurs (pages lues le 27/12/2026 ; « a_valider » = non relu, inactif)
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('france-services', 'france_services', 'France Services (trouver la plus proche)', 'national', '{}'::text[], null, 'Toute personne qui a besoin d’aide pour une démarche en ligne (CAF, impôts, Carsat, CPAM, ANTS, France Travail, La Poste, MSA, point-justice…)', null, null, null, 'https://www.france-services.gouv.fr/le-reseau', null, null, array['Le courrier ou les documents de la démarche','Vos identifiants si vous en avez (ils restent à vous)']::text[], 'Accompagnement gratuit ; les déclarations d’impôts papier n’y sont pas acceptées (impots.gouv.fr).', 'juridique', 'https://www.info.gouv.fr/grand-dossier/les-maisons-france-services', 'Modifiée le 07/08/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('acces-droit-3039', 'acces_droit', '3039 : numéro unique de l’accès au droit (points-justice)', 'national', '{}'::text[], null, 'Toute question juridique : logement, famille, litige, contrat, succession', '3039', 'Gratuit et anonyme (horaires non indiqués sur la page)', null, null, null, null, array['Les courriers concernés']::text[], null, 'juridique', 'https://www.info.gouv.fr/actualite/3039-le-numero-unique-de-lacces-au-droit', 'Publiée le 03/10/2022, modifiée le 04/10/2022', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('banque-de-france', 'banque_de_france', 'Banque de France (droit au compte, surendettement)', 'national', '{}'::text[], null, 'Refus d’ouverture de compte, surendettement', '34 14', '8 h-18 h, prix d’un appel local', null, null, null, null, array['Droit au compte : formulaire, pièce d’identité, justificatif de domicile de moins de 3 mois, lettre de refus (F2417)','Surendettement : pièce d’identité, avis d’imposition, relevés de tous les comptes']::text[], 'Les relevés et le RIB vont à la Banque de France, jamais à la maison.', 'juridique', 'https://www.banque-france.fr/fr/a-votre-service/particuliers/dossier-surendettement', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('impots-national', 'impots', 'Impôts : numéro national des particuliers', 'national', '{}'::text[], null, null, '0 809 401 401', 'Appel non surtaxé, du lundi au vendredi de 8 h 30 à 19 h', null, null, null, null, array['Le courrier ou l’avis reçu']::text[], null, 'juridique', 'https://www.impots.gouv.fr/comment-nous-contacter-si-vous-avez-des-difficultes-avec-internet-0', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('logement-social', 'logement_social', 'Demande de logement social en ligne', 'national', '{}'::text[], null, null, '0 806 000 113', 'Du lundi au vendredi, 9 h-19 h', null, 'https://www.demande-logement-social.gouv.fr', null, null, array['Copie de la pièce d’identité (pièce obligatoire pour l’organisme)','Justificatifs de revenus et de situation si possible']::text[], null, 'juridique', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F869', 'Vérifié le 11/09/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('ccas-annuaire', 'ccas', 'CCAS de la commune (Annuaire Service Public)', 'national', '{}'::text[], null, 'Personnes en difficulté, aînés, personnes handicapées, familles', null, null, null, 'https://lannuaire.service-public.gouv.fr', null, null, '{}'::text[], 'Chercher la commune de la personne dans l’annuaire ; appeler avant de se déplacer.', 'solidarite', 'https://www.service-public.gouv.fr/particuliers/actualites/A18757', 'Publiée le 15/01/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mairie-annuaire', 'mairie', 'Mairie de la commune (Annuaire Service Public)', 'national', '{}'::text[], null, 'État civil, mariage, Pacs, papiers d’identité (mairies équipées)', null, null, null, 'https://lannuaire.service-public.gouv.fr', null, null, '{}'::text[], null, 'solidarite', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F930', 'Vérifié le 28/10/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('info-retraite', 'info_retraite', 'Info Retraite (compte retraite inter-régimes)', 'national', '{}'::text[], null, 'Carrière, demande de retraite ou de réversion en ligne', null, null, null, 'https://www.info-retraite.fr', null, null, '{}'::text[], null, 'juridique', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F13106', 'Vérifié le 01/01/2026 ; site consulté le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('consulat-sn-paris', 'consulat_sn', 'Consulat général du Sénégal à Paris (rendez-vous en ligne)', 'regional', '{}'::text[], null, null, null, null, null, 'https://paris.consulat.sn', null, null, '{}'::text[], 'Aucun téléphone ni adresse sur les pages lues : seul le rendez-vous en ligne est donné. Pièces : voir les fiches démarches.', 'juridique', 'https://consulsen-paris.gouv.sn/demande-de-carte-didentite/', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('france-travail', 'france_travail', 'France Travail', 'national', '{}'::text[], null, null, null, null, null, 'https://www.francetravail.fr', null, null, array['Carte Vitale (pour France Travail, pas pour la maison)','Pièce d’identité','Justificatif de domicile','Selon le cas : CV, diplômes, attestation employeur']::text[], null, 'entrepreneuriat', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F35433', 'Vérifié le 10/10/2025', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mission-locale', 'mission_locale', 'Mission locale (annuaire)', 'national', '{}'::text[], null, 'Jeunes de 16 à 25 ans sortis de l’école', null, null, null, 'https://www.mission-locale.fr/annuaire/', null, null, '{}'::text[], null, 'entrepreneuriat', 'https://www.info.gouv.fr/actualite/mission-locale-accompagnement-des-jeunes-vers-l-autonomie', 'Modifiée le 14/08/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('un-jeune-une-solution', 'un_jeune_une_solution', '1jeune1solution', 'national', '{}'::text[], null, 'Jeunes de 15 à 30 ans', null, null, null, 'https://www.1jeune1solution.gouv.fr', null, null, '{}'::text[], null, 'entrepreneuriat', 'https://www.1jeune1solution.gouv.fr', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('onisep', 'onisep', 'Onisep (métiers, formations, Parcoursup)', 'national', '{}'::text[], null, null, null, null, null, 'https://www.onisep.fr', null, null, '{}'::text[], null, 'education', 'https://www.onisep.fr/orientation/l-enseignement-superieur/parcoursup-2027/parcoursup-2027-calendrier-et-etapes-de-la-procedure', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('adie', 'adie', 'Adie (microcrédit et accompagnement des créateurs)', 'national', '{}'::text[], null, null, null, null, null, 'https://www.adie.org', null, null, '{}'::text[], 'La page indique que l’Adie ne demande jamais d’argent à l’avance.', 'entrepreneuriat', 'https://www.adie.org', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('initiative-france', 'initiative_france', 'Initiative France (prêt d’honneur à taux 0, sans garantie, et parrainage)', 'national', '{}'::text[], null, null, null, null, null, 'https://www.initiative-france.fr', null, null, '{}'::text[], null, 'entrepreneuriat', 'https://www.initiative-france.fr', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mission-cpam', 'mission_cpam', 'Assurance Maladie : 3646 (mission accompagnement santé)', 'national', '{}'::text[], null, 'Assurés qui ont du mal à accéder à leurs droits ou à leurs soins', '3646', 'Service gratuit + prix d’un appel, du lundi au vendredi de 8 h 30 à 17 h 30', null, null, null, null, '{}'::text[], 'Orientation par la maison SEULEMENT avec l’accord de la personne.', 'solidarite', 'https://assurance-maladie.ameli.fr/qui-sommes-nous/partenaires-solidarite/retrouver-les-canaux-d-information-et-de-contact', 'Page du 03/07/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('point-info-aines', 'point_info_aines', 'Point d’information des aînés (annuaire national)', 'national', '{}'::text[], null, 'Personnes âgées, familles, proches aidants', null, null, null, 'https://www.pour-les-personnes-agees.gouv.fr/preserver-son-autonomie/a-qui-s-adresser/les-points-d-information-locaux-dedies-aux-personnes-agees', null, null, '{}'::text[], 'Appeler avant de se déplacer.', 'solidarite', 'https://www.pour-les-personnes-agees.gouv.fr/preserver-son-autonomie/a-qui-s-adresser/les-points-d-information-locaux-dedies-aux-personnes-agees', 'Mise à jour le 30/01/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('n3133', 'maltraitance_3133', '3133 : numéro national contre les maltraitances', 'national', '{}'::text[], null, null, '3133', 'Gratuit, 7 j/7, 9 h-20 h, anonyme si souhaité', null, null, null, null, '{}'::text[], 'Danger immédiat : 15, 17, 18, 112 ; 114 par SMS.', 'solidarite', 'https://solidarites.gouv.fr/3133-maltraitances', 'Mise à jour le 01/06/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('pam-idf', 'pam', 'Pam francilien (transport adapté, Île-de-France Mobilités)', 'regional', array['75','77','78','91','92','93','94','95']::text[], null, 'Personnes handicapées éligibles (voir la page « Êtes-vous éligible ? »)', '0800 00 18 18', 'Service et appel gratuits, centre de 7 h à 20 h', null, 'https://pam.iledefrance-mobilites.fr', null, null, '{}'::text[], 'Selon la FAQ lue par V3 le 26/12/2026 : pas de trajets financés par l’Assurance maladie (à confirmer par le pôle).', 'solidarite', 'https://pam.iledefrance-mobilites.fr', 'Consultée le 27/12/2026', '2026-12-27', '2027-06-25', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-75', 'mdph', 'MDPH de Paris', 'departemental', array['75']::text[], null, null, '01 53 32 39 39', null, 'contact@mdph.paris.fr', 'https://handicap.paris.fr', '69 rue de la Victoire, 75009 Paris', 'Du lundi au vendredi, 9 h-12 h et 14 h-16 h', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/paris/00a066cb-ebf9-4de3-9a14-30dffb30d81a', 'Fiche modifiée le 04/08/2026', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-77', 'mdph', 'MDPH de Seine-et-Marne', 'departemental', array['77']::text[], null, null, '01 64 19 11 40', null, null, 'https://mdph77.fr/fr', '16 rue de l’Aluminium, 77543 Savigny-le-Temple Cedex', 'Lundi-mercredi 9 h-12 h 30 et 13 h 30-17 h ; jeudi 9 h-17 h ; vendredi 9 h-12 h 30', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/seine-et-marne/7a918fcf-41c7-463f-ad22-21d9a96bb088', 'Fiche modifiée le 04/11/2026', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-78', 'mdph', 'MDPH des Yvelines', 'departemental', array['78']::text[], null, null, '08 01 80 11 00', 'Service et appel gratuits', 'autonomie78@yvelines.fr', 'https://www.yvelines.fr/fiche/maison-departementale-des-personnes-handicapees-mdph-78/', 'TSA 60100, 78539 Buc Cedex (pas d’accueil du public)', 'Téléphone : lundi-jeudi 8 h 30-17 h 30, vendredi 8 h 30-16 h 30', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/yvelines/046d0e8b-e504-475b-af3c-8faec008c5f9', 'Fiche modifiée le 31/07/2026', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-91', 'mdph', 'MDPH de l’Essonne', 'departemental', array['91']::text[], null, null, '01 60 76 11 00', null, 'mdphe@cd-essonne.fr', 'https://www.essonne.fr/sante-social-solidarite/handicap/la-mdph', '93 rue Henri Rochefort, 91000 Évry', 'Lundi-mercredi 9 h-13 h et 14 h-16 h 30 ; jeudi 9 h-16 h 30 ; vendredi 14 h-16 h 30', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/essonne/eb9f20b0-458b-4fff-8047-e2c12e0665f6', 'Fiche modifiée le 10/04/2025', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-92', 'mdph', 'MDPH des Hauts-de-Seine', 'departemental', array['92']::text[], null, null, '01 41 91 92 50', null, null, 'https://mdphenligne.cnsa.fr/', 'Esplanade Mona-Lisa, 12 avenue Léonard-de-Vinci, 92400 Courbevoie', 'Lundi-mercredi 9 h-12 h 30 et 14 h-17 h ; jeudi 9 h-12 h 30 ; vendredi 9 h-12 h 30 et 14 h-17 h (sans rendez-vous le matin)', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/hauts-de-seine/3f9f35ee-4761-47c3-8643-bf7b11fcecb4', 'Fiche modifiée le 07/05/2026', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-93', 'mdph', 'MDPH de la Seine-Saint-Denis', 'departemental', array['93']::text[], null, null, '01 43 93 86 86', null, 'mdaa@seinesaintdenis.fr', 'https://place-handicap.fr/', 'Immeuble Pulse, 44 rue Proudhon, 93210 Saint-Denis', 'Lundi-jeudi 9 h-16 h ; vendredi 9 h-12 h', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/seine-saint-denis/b7261db7-56e9-47eb-9333-2a18d4ae4219', 'Fiche modifiée le 02/02/2026', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-94', 'mdph', 'MDPH du Val-de-Marne', 'departemental', array['94']::text[], null, null, '01 43 99 79 00', null, 'mdph94@valdemarne.fr', 'https://www.valdemarne.fr/a-votre-service/handicap/maison-departementale-des-personnes-handicapees-mdph', '7-9 voie Félix Éboué, Immeuble Solidarité, 94046 Créteil Cedex', 'Du lundi au vendredi, 9 h-12 h 30 et 13 h 30-16 h 30, sauf le mardi après-midi', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], null, 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/val-de-marne/98a4d3a3-3d62-452e-a9da-d7263de81bc2', 'Fiche modifiée le 17/02/2025', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('mdph-95', 'mdph', 'MDPH du Val-d’Oise', 'departemental', array['95']::text[], null, null, null, null, 'maisonduhandicap@valdoise.fr', 'https://www.mdph.valdoise.fr/', 'Bâtiment H, Conseil départemental du Val-d’Oise, 95032 Cergy-Pontoise Cedex', 'Lundi-mercredi et vendredi, 8 h-12 h et 13 h 30-17 h', array['Formulaire cerfa 15692*01','Certificat médical cerfa 15695 de moins d’un an, rempli par le médecin (il ne passe jamais par la maison)']::text[], 'Aucun téléphone sur la fiche de l’annuaire : à compléter depuis le site officiel par le pôle.', 'solidarite', 'https://lannuaire.service-public.gouv.fr/ile-de-france/val-d-oise/c173b0fc-8cb8-4653-8114-1152912a759b', 'Fiche modifiée le 14/02/2025', '2026-12-27', '2027-12-27', 'source_verifiee', true)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('adil', 'adil', 'ADIL du département (conseil logement gratuit)', 'national', '{}'::text[], null, null, null, null, null, 'https://www.anil.org', null, null, '{}'::text[], null, 'juridique', 'https://www.anil.org', 'Fiche d’aide du 16/12/2026 ; anil.org non lu le 27/12', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('notaires-sn', 'notaires_sn', 'Chambre des notaires du Sénégal', 'national', '{}'::text[], null, null, null, null, null, 'https://notairedusenegal.sn/', null, null, '{}'::text[], null, 'juridique', 'https://notairedusenegal.sn/', 'Fiche d’aide du 19/12/2026, non relue', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('bpifrance-creation', 'bpifrance_creation', 'Bpifrance Création', 'national', '{}'::text[], null, null, null, null, null, 'https://bpifrance-creation.fr', null, null, '{}'::text[], null, 'entrepreneuriat', 'https://bpifrance-creation.fr', 'Fiche d’aide du 16/12/2026, non relue', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('france-active', 'france_active', 'France Active', 'national', '{}'::text[], null, null, null, null, null, 'https://www.franceactive.org', null, null, '{}'::text[], null, 'entrepreneuriat', 'https://www.franceactive.org', 'Fiche d’aide du 16/12/2026, non relue', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('service-social-hopital', 'service_social_hopital', 'Service social de l’hôpital (à demander au service où la personne est soignée)', 'etablissement', '{}'::text[], null, null, null, null, null, null, null, null, '{}'::text[], 'Pas de numéro général. Une fiche par hôpital, à créer par le pôle avec sa source.', 'solidarite', 'https://huep.aphp.fr/le-service-social-une-equipe-a-lecoute-des-patients-de-leurs-proches/', 'Lu par V3 le 26/12/2026 ; non relu', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('m2a-paris-nord-est', 'point_info_aines', 'Maison des Aînés et des Aidants Paris Nord-Est (9e, 10e, 19e)', 'departemental', array['75']::text[], null, null, '01 40 40 27 80', null, null, null, '126 quai de Jemmapes, 75010 Paris', null, '{}'::text[], null, 'solidarite', 'https://www.paris.fr/lieux/maison-des-aines-et-des-aidants-paris-nord-est-9e-10e-et-19e-arrondissements-16337', 'Lu par V3 le 26/12/2026 ; non relu', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');
insert into services_exterieurs (code, type, nom, portee, departements, etablissement, pour_qui, telephone, telephone_note, email, site, adresse, horaires, a_apporter, limites, pole_id, source_url, source_date, verifie_le, prochaine_revue, statut, actif)
values ('handicap-360', 'handicap_360', '0 800 360 360 (Communautés 360)', 'national', '{}'::text[], null, null, '0 800 360 360', null, null, null, null, null, '{}'::text[], null, 'solidarite', 'https://handicap.gouv.fr/360', 'Lu par V3 le 26/12/2026 ; non relu', '2026-12-27', '2026-12-27', 'a_valider', false)
on conflict (code) do update set type = excluded.type, nom = excluded.nom, portee = excluded.portee, departements = excluded.departements, etablissement = excluded.etablissement, pour_qui = excluded.pour_qui, telephone = excluded.telephone, telephone_note = excluded.telephone_note, email = excluded.email, site = excluded.site, adresse = excluded.adresse, horaires = excluded.horaires, a_apporter = excluded.a_apporter, limites = excluded.limites, pole_id = excluded.pole_id, source_url = excluded.source_url, source_date = excluded.source_date, verifie_le = excluded.verifie_le, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where services_exterieurs.verifie_par is null and services_exterieurs.statut in ('source_verifiee','a_valider');

-- 5.2 Fiches démarches (sources lues le 27/12/2026)
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-logement-social', 'juridique', 'Demander un logement social (HLM)', 'Toute personne qui cherche un logement social. En Île-de-France, une seule demande couvre tous les départements.', '["Faire la demande en ligne sur demande-logement-social.gouv.fr, ou avec le formulaire n° 14069 déposé dans un guichet enregistreur.", "Aide par téléphone : 0 806 000 113, du lundi au vendredi de 9 h à 19 h.", "Joindre la copie de votre pièce d’identité (pièce obligatoire indiquée par la fiche officielle).", "Ajouter si possible les justificatifs de revenus (avis d’imposition, bulletins de salaire) et de situation.", "Gardez précieusement le numéro de votre demande : c’est vous qui le gardez."]'::jsonb, 'Vos justificatifs vont à l’organisme, pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F869', 'Service-Public F869 « Demande de logement social »', 'Vérifié le 11/09/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-treve-hivernale', 'juridique', 'Trêve hivernale : ce qu’elle protège', 'Locataire qui a reçu un courrier d’un commissaire de justice (huissier) ou du tribunal.', '["La trêve va du 1er novembre au 31 mars : pendant cette période, l’expulsion d’un locataire est reportée.", "Attention : la procédure peut quand même continuer pendant la trêve ; l’expulsion prend effet à la fin de la trêve si le juge l’ordonne.", "Elle ne s’applique pas s’il existe une solution de relogement adaptée.", "Ne restez pas seul : prenez rendez-vous avec l’ADIL ou un point-justice (voir le message de la maison)."]'::jsonb, 'Gardez tous les courriers reçus ; montrez-les à l’ADIL ou au point-justice.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F34736', 'Service-Public F34736 « Trêve hivernale »', 'Vérifié le 01/11/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-droit-au-compte', 'juridique', 'La banque refuse d’ouvrir un compte : le droit au compte', 'Personne domiciliée en France, sans compte de dépôt individuel en France, à qui une banque a refusé un compte.', '["Demandez à la banque une lettre de refus écrite (une absence de réponse pendant 15 jours vaut refus).", "Saisissez la Banque de France : en ligne (FranceConnect), au guichet d’une succursale ou par courrier (Banque de France, TSA 50120, 75035 Paris Cedex 01). La banque qui refuse peut aussi transmettre le dossier pour vous.", "Préparez : le formulaire, une pièce d’identité, un justificatif de domicile de moins de 3 mois, la lettre de refus, une déclaration sur l’honneur que vous n’avez pas de compte.", "La Banque de France désigne une banque sous 1 jour ouvré après réception des documents.", "Contactez la banque désignée (vous avez 6 mois) : le compte doit être ouvert sous 3 jours ouvrés après réception de tous les documents."]'::jsonb, 'N’envoyez jamais votre RIB ni vos relevés à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F2417', 'Service-Public F2417 « Droit au compte »', 'Vérifié le 19/10/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-surendettement', 'juridique', 'Déposer un dossier de surendettement', 'Personne qui n’arrive plus à rembourser ses dettes.', '["La procédure est gratuite et menée par la Banque de France.", "Déposez le dossier en ligne (FranceConnect, site « Vos demandes en ligne » de la Banque de France), par courrier simple (Banque de France Surendettement, TSA 41217, 75035 Paris Cedex 01) ou au guichet.", "Pièces obligatoires : copie de la pièce d’identité, avis d’imposition ou de non-imposition, relevés de tous les comptes. Gardez les originaux.", "Questions : 34 14, de 8 h à 18 h, prix d’un appel local.", "Vous pouvez vous faire aider par un travailleur social (Point conseil budget, CCAS)."]'::jsonb, 'Les relevés bancaires vont à la Banque de France, jamais à la maison.', 'https://www.banque-france.fr/fr/a-votre-service/particuliers/dossier-surendettement', 'Banque de France « Déposer un dossier de surendettement »', 'Page consultée le 27/12/2026 (pas de date affichée)', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-impots-contact', 'juridique', 'Joindre les impôts sans internet', 'Particulier qui a une question sur sa déclaration, son avis ou le prélèvement à la source.', '["Appelez le 0 809 401 401 (appel non surtaxé), du lundi au vendredi de 8 h 30 à 19 h.", "Ou demandez un rendez-vous téléphonique, ou allez au service des impôts des particuliers (SIP), rubrique « Contact et prise de RDV » de impots.gouv.fr.", "Des agents des impôts sont présents en France Services (les déclarations papier n’y sont pas acceptées).", "Ayez sous la main le courrier ou l’avis reçu."]'::jsonb, 'Votre numéro fiscal et votre mot de passe restent à vous.', 'https://www.impots.gouv.fr/comment-nous-contacter-si-vous-avez-des-difficultes-avec-internet-0', 'impots.gouv.fr « Comment nous contacter si vous avez des difficultés avec internet »', 'Page consultée le 27/12/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-retraite-demande', 'juridique', 'Demander sa retraite (salarié)', 'Salarié qui prépare son départ à la retraite.', '["La fiche officielle demande de déposer la demande au moins 5 mois avant la date de départ souhaitée.", "Faites la demande en ligne depuis votre compte retraite sur info-retraite.fr, service « Demander ma retraite » : une seule demande part vers tous vos régimes.", "Le formulaire est prérempli : joignez les justificatifs scannés ou photographiés.", "La demande peut être enregistrée et reprise pendant 90 jours.", "Besoin d’aide sur place : France Services (conseillers Carsat)."]'::jsonb, 'Votre numéro de sécurité sociale et votre RIB restent à vous : ne les envoyez pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F16344', 'Service-Public F16344 « Demande de retraite d’un salarié »', 'Vérifié le 01/09/2025', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-reversion', 'juridique', 'Demander une retraite de réversion', 'Conjoint d’une personne décédée (âge minimum indiqué par la fiche : 55 ans).', '["En ligne : sur votre compte info-retraite.fr, service « Demander une retraite de réversion » ; une seule demande couvre les régimes de base et complémentaires.", "Avant de commencer, l’outil « Mes justificatifs » liste les pièces à préparer.", "Sur papier : formulaire « Demande unique de retraite de base de réversion » ; dans ce cas, l’Agirc-Arrco demande une demande séparée."]'::jsonb, 'Les justificatifs vont à la caisse, pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F13106', 'Service-Public F13106 « Pension de réversion »', 'Vérifié le 01/01/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-france-services', 'juridique', 'Se faire aider gratuitement en France Services', 'Toute personne qui a besoin d’aide pour une démarche en ligne.', '["Trouvez la France Services la plus proche sur france-services.gouv.fr/le-reseau.", "Les conseillers aident gratuitement pour la CAF, l’ANTS, la Carsat, la CPAM, les impôts, France Travail, La Poste, la MSA, le chèque énergie, France Rénov’ et le point-justice.", "Emportez le courrier ou les documents de votre démarche, et vos identifiants si vous en avez."]'::jsonb, 'Vos identifiants et mots de passe restent à vous.', 'https://www.info.gouv.fr/grand-dossier/les-maisons-france-services', 'info.gouv.fr « Les maisons France services »', 'Modifiée le 07/08/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-acces-au-droit', 'juridique', 'Une question juridique : le 3039 et les points-justice', 'Toute personne qui a une question de droit (logement, famille, litige, contrat, succession).', '["Appelez le 3039 : numéro unique, gratuit et anonyme de l’accès au droit.", "Il vous met en relation avec le point-justice le plus proche et peut vous aider à prendre rendez-vous avec un professionnel du droit.", "Les points-justice sont des lieux d’accueil gratuits et ouverts à tous."]'::jsonb, 'Emportez les courriers concernés au rendez-vous.', 'https://www.info.gouv.fr/actualite/3039-le-numero-unique-de-lacces-au-droit', 'info.gouv.fr « 3039, le numéro unique de l’accès au droit »', 'Publiée le 03/10/2022, modifiée le 04/10/2022 (horaires non indiqués)', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-ccas', 'solidarite', 'Trouver le CCAS de sa commune', 'Personne en difficulté, aîné, personne handicapée, famille.', '["Cherchez votre commune dans l’Annuaire Service Public (lannuaire.service-public.gouv.fr) : les CCAS et CIAS y sont depuis le 12/01/2026.", "Appelez avant de vous déplacer pour savoir s’il faut un rendez-vous."]'::jsonb, null, 'https://www.service-public.gouv.fr/particuliers/actualites/A18757', 'Service-Public, actualité A18757', 'Publiée le 15/01/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-cni-fr', 'juridique', 'Carte d’identité française (majeur, première demande)', 'Majeur qui fait sa première carte d’identité.', '["Choisissez une mairie équipée d’une station d’enregistrement (rendez-vous souvent obligatoire).", "Pré-demande en ligne facultative (elle fait gagner du temps).", "Préparez : photo de moins de 6 mois, justificatif de domicile de moins de 1 an, et selon votre cas passeport ou acte de naissance de moins de 3 mois.", "Votre présence est obligatoire (empreintes). La carte se retire en personne dans les 3 mois.", "La fiche officielle indique que la carte d’identité est gratuite."]'::jsonb, 'Ne nous envoyez pas de copie de vos papiers d’identité.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1341', 'Service-Public F1341 « Carte d’identité d’un majeur »', 'Vérifié le 08/04/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-passeport-fr', 'juridique', 'Passeport français (majeur)', 'Majeur qui demande un passeport.', '["Choisissez n’importe quelle mairie équipée d’une station d’enregistrement (rendez-vous souvent demandé).", "Pré-demande en ligne facultative.", "Préparez : photo de moins de 6 mois, justificatif de domicile de moins de 1 an, et selon votre cas acte de naissance de moins de 3 mois.", "Achetez le timbre fiscal : 86 € (en ligne, en fin de pré-demande, ou dans un bureau de tabac agréé).", "Retirez le passeport en personne dans les 3 mois. Il est valable 10 ans."]'::jsonb, 'Ne nous envoyez pas de copie de vos papiers d’identité.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F14929', 'Service-Public F14929 « Passeport d’un majeur »', 'Vérifié le 08/04/2026', '2026-12-27', true, '2027-01-01', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-cni-sn', 'juridique', 'Carte d’identité sénégalaise (CEDEAO) au consulat de Paris', 'Ressortissant sénégalais d’au moins 5 ans.', '["Prenez rendez-vous (obligatoire) sur paris.consulat.sn.", "Vous avez déjà eu une carte numérisée ou biométrique : ancienne pièce (original et copie), extrait d’acte de naissance de moins d’un an, justificatif de domicile.", "Première carte, né en France : extrait de naissance transcrit de moins de 12 mois, pièce d’identité sénégalaise et extrait de naissance d’un parent (original et copie), justificatif de domicile.", "Première carte, né au Sénégal : extrait de naissance de moins de 12 mois, certificat de nationalité, copie de la carte d’identité d’un parent.", "Perte ou duplicata : timbre de 15,5 €, certificat de perte de la police, extrait de naissance de moins de 12 mois ou copie de la carte perdue."]'::jsonb, 'Ces papiers vont au consulat, pas à la maison.', 'https://consulsen-paris.gouv.sn/demande-de-carte-didentite/', 'Consulat général du Sénégal à Paris « Demande de carte d’identité »', 'Page consultée le 27/12/2026', '2026-12-27', true, '2027-01-01', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-passeport-sn', 'juridique', 'Passeport sénégalais au consulat de Paris', 'Ressortissant sénégalais (adulte ou mineur).', '["Prenez rendez-vous sur paris.consulat.sn.", "Adulte né à l’étranger : carte d’identité CEDEAO (original et copie), extrait de naissance de moins de 12 mois, justificatif de domicile, pièce d’identité d’un parent sénégalais, timbre de 30,5 €.", "Adulte né au Sénégal : carte CEDEAO, extrait de naissance de moins de 3 mois, certificat de nationalité, copie de la carte d’un parent, justificatif de domicile, timbre de 30,5 €.", "Mineur : la liste comprend une autorisation parentale légalisée ; vérifiez la liste exacte sur la page du consulat.", "Le passeport est valable 5 ans."]'::jsonb, 'Ces papiers vont au consulat, pas à la maison.', 'https://consulsen-paris.gouv.sn/demande-de-passeport/', 'Consulat général du Sénégal à Paris « Demande de passeport »', 'Page consultée le 27/12/2026', '2026-12-27', true, '2027-01-01', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-transcription-sn', 'juridique', 'Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France', 'Famille sénégalaise : enfant né en France, mariage ou décès en France (circonscription de Paris).', '["Naissance : par courrier ou sur rendez-vous ; deux copies intégrales originales de moins de 3 mois, pièce d’identité sénégalaise du père ou de la mère, enveloppe timbrée à votre adresse.", "Mariage : par courrier uniquement ; deux copies intégrales de moins de 3 mois, acte de naissance de l’époux sénégalais, copie de pièce d’identité, enveloppe timbrée. Délai indiqué : environ un mois.", "Décès : par courrier uniquement ; deux copies intégrales de moins de 3 mois, acte de naissance du défunt, pièce d’identité sénégalaise du défunt.", "Le consulat précise qu’un acte non conforme au code de la famille sénégalais est irrecevable."]'::jsonb, 'Ces actes vont au consulat, pas à la maison.', 'https://consulsen-paris.gouv.sn/transcription-dactes-detat-cvil/', 'Consulat général du Sénégal à Paris « Transcription d’actes d’état civil »', 'Page consultée le 27/12/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-france-travail', 'entrepreneuriat', 'S’inscrire à France Travail', 'Personne disponible pour chercher un emploi.', '["Inscrivez-vous en ligne sur francetravail.fr (« M’inscrire, me réinscrire »), ou en agence (ouverte le matin sans rendez-vous).", "Après une perte d’emploi, vous pouvez vous inscrire dès le lendemain du dernier jour de travail.", "Dans les 30 jours, un entretien avec votre conseiller : vous le réservez vous-même dans votre espace.", "Préparez votre carte Vitale, une pièce d’identité, un justificatif de domicile, et selon votre cas CV, diplômes, attestation employeur."]'::jsonb, 'Votre numéro de sécurité sociale et votre RIB vont à France Travail, jamais à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F35433', 'Service-Public F35433 « Inscription à France Travail »', 'Vérifié le 10/10/2025', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-mission-locale', 'entrepreneuriat', 'La mission locale (16-25 ans)', 'Jeunes de 16 à 25 ans sortis de l’école, en recherche d’emploi ou de formation.', '["Trouvez la mission locale la plus proche : mission-locale.fr/annuaire.", "L’accompagnement est gratuit, sans condition de diplôme, avec un conseiller référent.", "Elle aide pour l’orientation, l’emploi, la formation, et aussi le logement, la santé, la mobilité."]'::jsonb, null, 'https://www.info.gouv.fr/actualite/mission-locale-accompagnement-des-jeunes-vers-l-autonomie', 'info.gouv.fr « Mission locale »', 'Modifiée le 14/08/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-1jeune1solution', 'entrepreneuriat', 'Chercher un stage, une alternance ou un emploi sur 1jeune1solution', 'Jeunes de 15 à 30 ans.', '["Allez sur 1jeune1solution.gouv.fr : offres d’emploi, de stages d’études, d’alternance, jobs étudiants.", "Pour un stage d’observation, le site renvoie vers 1eleve1stage.education.gouv.fr.", "Le site propose aussi un créateur de CV et un simulateur d’aides."]'::jsonb, null, 'https://www.1jeune1solution.gouv.fr', '1jeune1solution.gouv.fr (ministère du Travail)', 'Page consultée le 27/12/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-gratification-stage', 'entrepreneuriat', 'Stage étudiant : quand il doit être payé', 'Étudiant en stage.', '["La gratification est obligatoire au-delà de 2 mois consécutifs (ou à partir de la 309e heure) sur une même année.", "Montant minimum 2026 indiqué par la fiche : 4,50 € de l’heure.", "Le montant doit figurer dans la convention de stage."]'::jsonb, null, 'https://www.service-public.gouv.fr/particuliers/vosdroits/F32131', 'Service-Public F32131 « Gratification du stagiaire »', 'Vérifié le 01/01/2026', '2026-12-27', true, '2027-01-01', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-parcoursup-2027', 'education', 'Parcoursup 2027 : les dates', 'Élèves de terminale et candidats à l’enseignement supérieur.', '["17/12/2026 : ouverture de la carte des formations.", "18/01/2027 : début de la saisie des vœux (jusqu’à 10).", "11/03/2027 : date limite pour formuler les vœux.", "01/04/2027 : date limite pour déposer les lettres de motivation et pièces demandées.", "01/06/2027 : premières propositions d’admission."]'::jsonb, 'Vos identifiants Parcoursup restent à vous.', 'https://www.onisep.fr/orientation/l-enseignement-superieur/parcoursup-2027/parcoursup-2027-calendrier-et-etapes-de-la-procedure', 'Onisep « Parcoursup 2027 : calendrier et étapes »', 'Page consultée le 27/12/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-naissance', 'solidarite', 'Déclarer une naissance', 'Parents d’un enfant né en France.', '["Déclaration à la mairie du lieu de naissance dans les 5 jours qui suivent l’accouchement (le jour de l’accouchement ne compte pas).", "Beaucoup de maternités font la déclaration pour les parents : demandez-le à la maternité.", "Pièces : pièces d’identité des parents, certificat d’accouchement, et selon le cas déclaration de choix de nom, acte de reconnaissance, livret de famille."]'::jsonb, null, 'https://www.service-public.gouv.fr/particuliers/vosdroits/F961', 'Service-Public F961 « Déclaration de naissance »', 'Vérifié le 18/06/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-mariage', 'solidarite', 'Se marier en mairie', 'Futurs époux.', '["Déposez le dossier à la mairie choisie pour la cérémonie (demandez s’il faut un rendez-vous).", "Chacun fournit sa pièce d’identité (original et copie), un justificatif de domicile, en général un acte de naissance de moins de 3 mois (6 mois pour un acte étranger), et les informations sur les témoins.", "Les bans sont affichés 10 jours ; le mariage ne peut pas être célébré avant.", "Une audition des deux futurs époux par l’officier d’état civil est en principe obligatoire."]'::jsonb, 'Ces pièces vont à la mairie, pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F930', 'Service-Public F930 « Mariage »', 'Vérifié le 28/10/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-pacs', 'solidarite', 'Se pacser', 'Couple qui veut conclure un Pacs.', '["Enregistrement gratuit à la mairie de votre résidence commune (ou payant chez un notaire).", "Chacun fournit : la déclaration conjointe et les attestations sur l’honneur, la convention de Pacs signée, une pièce d’identité (original et copie), un acte de naissance de moins de 3 mois (6 mois s’il est étranger).", "Le simulateur de service-public.fr indique les pièces en plus selon votre situation."]'::jsonb, 'Ces pièces vont à la mairie, pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1618', 'Service-Public F1618 « Se pacser »', 'Vérifié le 25/09/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-deces-declaration', 'solidarite', 'Déclarer un décès', 'Proches d’une personne décédée.', '["Décès à l’hôpital ou en maison de retraite : c’est l’établissement qui déclare.", "Décès à domicile : une personne majeure, de préférence un proche, déclare dès que possible à la mairie du lieu du décès, avec sa pièce d’identité et un document sur l’identité du défunt (livret de famille, pièce d’identité ou acte de naissance).", "Les pompes funèbres peuvent déclarer pour vous avec un mandat.", "Demandez plusieurs copies de l’acte de décès : elles serviront pour toutes les démarches."]'::jsonb, null, 'https://www.service-public.gouv.fr/particuliers/vosdroits/F909', 'Service-Public F909 « Déclaration de décès »', 'Vérifié le 09/10/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-inhumation-delais', 'solidarite', 'Délais pour les obsèques en France', 'Famille qui organise des obsèques en France.', '["L’inhumation ou la crémation a lieu au moins 24 heures et au plus tard 14 jours calendaires après le décès (dérogation possible par le préfet).", "Pour un rapatriement, voir la fiche « Laissez-passer mortuaire » et l’assurance obsèques ou rapatriement si le défunt en avait une."]'::jsonb, null, 'https://www.service-public.gouv.fr/particuliers/vosdroits/F16507', 'Service-Public F16507 « Délai d’inhumation »', 'Vérifié le 01/10/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-laissez-passer-mortuaire', 'solidarite', 'Rapatriement au Sénégal : le laissez-passer mortuaire du consulat', 'Famille qui rapatrie un défunt au Sénégal.', '["C’est la famille qui fait la démarche, souvent avec les pompes funèbres choisies.", "Pièces listées par le consulat : acte de décès, copie de la pièce d’identité sénégalaise du défunt, documents sanitaires des pompes funèbres, certificat de genre de mort, autorisation de transport (du préfet en cas de mort naturelle), itinéraire du transport.", "Le consulat n’indique ni délai ni coût sur sa page : demandez-les aux pompes funèbres et au consulat.", "Si le défunt avait une assurance obsèques ou rapatriement, appelez l’assistance avant de signer un devis."]'::jsonb, null, 'https://consulsen-paris.gouv.sn/laissez-passer-mortuaire/', 'Consulat général du Sénégal à Paris « Laissez-passer mortuaire »', 'Page consultée le 27/12/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-capital-deces', 'solidarite', 'Capital décès (salarié du privé)', 'Conjoint, partenaire de Pacs, enfants ou parents d’un salarié du privé décédé.', '["Demande à la CPAM (ou à la MSA) dont dépendait le défunt, avec le formulaire « Demande de capital décès » de service-public.fr.", "Les personnes qui étaient à la charge du défunt sont prioritaires si elles demandent dans le mois qui suit le décès.", "Sinon, la demande reste possible dans les 2 ans."]'::jsonb, 'Les pièces vont à la CPAM, pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F34569', 'Service-Public F34569 « Capital décès »', 'Vérifié le 01/04/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-transport-prescrit', 'solidarite', 'Transport pour un soin : demander la prescription au médecin', 'Personne qui doit aller à un soin et ne peut pas s’y rendre seule, dans les cas prévus par l’Assurance maladie.', '["C’est le médecin qui prescrit le transport et choisit le mode (taxi conventionné, VSL, ambulance) : demandez-lui AVANT le rendez-vous.", "Un taxi non conventionné n’est pas remboursé. Le taxi conventionné porte un logo bleu sur la vitre arrière droite.", "Il reste une franchise de 4 € par trajet (8 € par jour au plus) en taxi conventionné, VSL ou ambulance.", "Pour un transport avec accord préalable : envoyer la demande à la caisse avant et attendre 15 jours (sans réponse, c’est accordé)."]'::jsonb, 'La prescription va au transporteur et à la caisse, jamais à la maison.', 'https://www.ameli.fr/assure/remboursements/rembourse/frais-transport', 'ameli.fr « Frais de transport »', 'Mise à jour le 30/09/2026', '2026-12-27', true, '2027-01-01', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-forfait-hospitalier', 'solidarite', 'Les frais d’une hospitalisation : le forfait journalier', 'Personne hospitalisée et sa famille.', '["Le forfait journalier est de 23 € par jour à l’hôpital ou en clinique (17 € en psychiatrie) en 2026, jour de sortie compris.", "La mutuelle peut le rembourser : renseignez-vous auprès d’elle.", "Il n’est pas dû notamment avec la Complémentaire santé solidaire, l’AME, après un accident du travail, ou en hospitalisation à domicile.", "Pour les frais et le retour à la maison, demandez à parler au service social de l’hôpital (par le service où la personne est soignée)."]'::jsonb, 'Ne nous envoyez aucun document médical.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F200', 'Service-Public F200 « Forfait journalier »', 'Vérifié le 01/03/2026', '2026-12-27', true, '2027-01-01', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-mdph', 'solidarite', 'Faire une demande à la MDPH', 'Personne en situation de handicap (enfant ou adulte), ou sa famille.', '["Remplissez le formulaire cerfa 15692*01.", "Le médecin remplit le certificat médical cerfa 15695 (daté de moins d’un an) : il va directement à la MDPH avec le dossier.", "Envoyez le dossier à la MDPH de votre département.", "Délai de réponse : 4 mois ; sans réponse au bout de 4 mois, la demande est considérée comme rejetée."]'::jsonb, 'Le certificat médical ne passe jamais par la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/R19993', 'Service-Public R19993 « Formulaire de demande MDPH »', 'Vérifié le 13/07/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-apa', 'solidarite', 'Demander l’APA à domicile', 'Personne de 60 ans et plus en perte d’autonomie (GIR 1 à 4).', '["Demandez au conseil départemental : en ligne ou avec le cerfa n° 16301 selon le département (la fiche officielle a un outil de recherche par département).", "Le département accuse réception sous 10 jours et décide dans les 2 mois après le dossier complet.", "Le CCAS peut aider à remplir le dossier."]'::jsonb, 'Les pièces vont au département, pas à la maison.', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F10009', 'Service-Public F10009 « APA à domicile »', 'Vérifié le 01/12/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-point-info-aines', 'solidarite', 'Le point d’information des aînés près de chez soi', 'Personnes âgées, familles, proches aidants.', '["Accueil gratuit : aide pour rester à domicile, retour après l’hôpital, aides financières, adaptation du logement, droits.", "Il peut s’appeler CLIC, point info autonomie ou service senior selon le département.", "Trouvez-le dans l’annuaire de pour-les-personnes-agees.gouv.fr ; appelez avant de vous déplacer."]'::jsonb, null, 'https://www.pour-les-personnes-agees.gouv.fr/preserver-son-autonomie/a-qui-s-adresser/les-points-d-information-locaux-dedies-aux-personnes-agees', 'pour-les-personnes-agees.gouv.fr « Points d’information locaux »', 'Mise à jour le 30/01/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-3133', 'solidarite', 'Inquiétude pour un adulte vulnérable : le 3133', 'Victime, proche, aidant ou témoin, même en cas de simple doute.', '["Appelez le 3133 : gratuit, 7 jours sur 7 de 9 h à 20 h, anonyme si vous le souhaitez.", "Danger immédiat : 15 (Samu), 17 (police), 18 (pompiers), 112 ; 114 par SMS pour les personnes sourdes ou malentendantes."]'::jsonb, null, 'https://solidarites.gouv.fr/3133-maltraitances', 'solidarites.gouv.fr « 3133 »', 'Mise à jour le 01/06/2026', '2026-12-27', false, '2027-06-25', 'source_verifiee', true)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-caf-trop-percu', 'juridique', 'Trop-perçu de la CAF : les possibilités', 'Allocataire à qui la CAF réclame une somme.', '["À rédiger par le pôle à partir d’une page officielle caf.fr ou service-public.fr (caf.fr n’a pas pu être lu le 27/12/2026)."]'::jsonb, null, 'https://www.caf.fr', 'caf.fr (non lu)', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-mediation-assurance', 'juridique', 'Litige avec un assureur : la Médiation de l’assurance', 'Assuré en désaccord avec son assureur.', '["Conditions de saisine non lues le 27/12/2026 (la page d’accueil ne les donne pas) : à compléter par le pôle depuis la page « Constituer mon dossier »."]'::jsonb, null, 'https://www.mediation-assurance.org', 'mediation-assurance.org (conditions non lues)', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-creation-entreprise', 'entrepreneuriat', 'Immatriculer son entreprise : le guichet unique', 'Créateur d’entreprise.', '["formalites.entreprise.gouv.fr n’a pas pu être lu le 27/12/2026 ; la seule page lue date de 2023 : à rédiger par le pôle."]'::jsonb, null, 'https://formalites.entreprise.gouv.fr', 'non lu', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-sejour-senegal', 'village', 'Partir au Sénégal : formalités, santé, sécurité', 'Famille qui voyage au Sénégal.', '["La copie de la page France Diplomatie lue le 27/12/2026 porte la date du 09/01/2024 : à relire par le pôle sur la page en direct avant tout envoi."]'::jsonb, null, 'https://www.diplomatie.gouv.fr/fr/conseils-aux-voyageurs/conseils-par-pays-destination/senegal/', 'France Diplomatie (copie datée de 2024)', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-ast-mineur', 'village', 'Mineur qui voyage sans ses parents : l’autorisation de sortie du territoire', 'Mineur qui part à l’étranger sans un parent titulaire de l’autorité parentale.', '["La fiche lue (F1922, vérifiée le 16/04/2025) ne donne ni formulaire ni pièces : à compléter par le pôle depuis service-public.fr."]'::jsonb, null, 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1922', 'Service-Public F1922 (incomplète)', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-biens-senegal', 'juridique', 'Terrain ou maison au Sénégal : vérifier avant de payer', 'Famille qui achète, hérite ou construit au Sénégal.', '["La fiche d’aide existante (recherche du 19/12/2026) n’est pas relue par le pôle Juridique : à rédiger et valider par le pôle (notaire, titre foncier, légalisation de procuration au consulat)."]'::jsonb, null, 'https://consulsen-paris.gouv.sn/legalisation/', 'Consulat — légalisation (non relu le 27/12)', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');
insert into fiches_demarches (cle, pole_id, titre, pour_qui, etapes, a_garder, lien_officiel, source_titre, source_date, consultee_le, contient_montant, prochaine_revue, statut, actif)
values ('fd-projet-village', 'village', 'Financer un projet au village (associations issues des migrations)', 'Porteur de projet au village.', '["La page du FORIM lue le 27/12/2026 ne contient aucune condition (copie ancienne) : à compléter par le pôle Village."]'::jsonb, null, 'https://www.forim.net', 'forim.net (copie ancienne)', 'Non vérifié', '2026-12-27', false, '2026-12-27', 'a_valider', false)
on conflict (cle) do update set pole_id = excluded.pole_id, titre = excluded.titre, pour_qui = excluded.pour_qui, etapes = excluded.etapes, a_garder = excluded.a_garder, lien_officiel = excluded.lien_officiel, source_titre = excluded.source_titre, source_date = excluded.source_date, consultee_le = excluded.consultee_le, contient_montant = excluded.contient_montant, prochaine_revue = excluded.prochaine_revue, statut = excluded.statut, actif = excluded.actif
  where fiches_demarches.relue_par is null and fiches_demarches.statut in ('source_verifiee','a_valider');

-- 5.3 Modèles de réponse communs (pole_id null : tenus par le gouvernement)
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:accueil', null, null, 'accueil', 'Accusé de réception', 'Bonjour {prenom},
Nous avons bien reçu votre demande « {motif} ». Je m’appelle {accompagnant} et je la suis pour l’organisation familiale Diémé Kunda.
{questions}
Vous verrez dans votre espace la liste « Ce que vous devez faire » : elle se remplira au fil de nos échanges.
À très vite,
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:accueil-sante', null, null, 'accueil', 'Accusé de réception (Solidarité, confidentiel)', 'Bonjour {prenom},
Nous avons bien reçu votre demande. Je m’appelle {accompagnant}, du pôle Solidarité : je suis seul(e) à la suivre, avec la direction du pôle.
Nous ne vous demanderons rien sur la maladie ; dites-nous seulement ce dont vous avez besoin concrètement.
{questions}
À très vite,
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:condoleances', null, null, 'accueil', 'Condoléances et premier contact', 'Bonjour {prenom},
Toute la famille Diémé Kunda partage votre peine. Je m’appelle {accompagnant}, du pôle Solidarité, et je vous accompagne dans les jours qui viennent.
Je vous appelle dès que possible. Vous trouverez dans votre espace la liste des premières démarches ; faites seulement ce que vous pouvez, nous sommes là.
{questions}
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:fiche', null, null, 'solution', 'Envoi d’une fiche démarche', 'Voici la fiche « {fiche} » : elle explique les étapes à faire vous-même, avec le lien officiel. Cochez chaque étape quand c’est fait ; si vous bloquez, écrivez-nous.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:orientation', null, null, 'solution', 'Orientation vers un service', 'Le bon interlocuteur pour cette question est : {service}. {service_contact}
À apporter : {service_a_apporter}
Dites-nous quand c’est fait, ou si vous voulez que nous appelions pour vous (avec votre accord).', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:interne', null, null, 'solution', 'Nous nous en occupons', 'Bonjour {prenom},
Nous nous en occupons : {interne}. Nous revenons vers vous dès que c’est fait.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:rdv', null, null, 'solution', 'Proposition de rendez-vous', 'Je vous propose : {rdv}. Dites-moi le jour et l’heure qui vous conviennent, ou touchez « Ce créneau me va » dans votre espace.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:accompagnant', null, null, 'solution', 'Proposition d’un accompagnant', 'Si vous le souhaitez, un accompagnant de la famille Diémé Kunda peut venir avec vous : {rdv}. Répondez simplement oui ou non.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:relance', null, null, 'suivi', 'Relance polie', 'Bonjour {prenom},
Où en êtes-vous ? Il reste dans votre liste « Ce que vous devez faire » : {taches}. Si quelque chose bloque, dites-le-nous, nous trouverons une solution ensemble.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:piece-a-refaire', null, null, 'pieces', 'Pièce à refaire', 'Bonjour {prenom},
Merci pour votre envoi. Un document est à reprendre (photo floue, coupée ou mauvais document) : vous le voyez dans « Ce que vous devez faire ». Une photo nette, à la lumière, numéros masqués, suffit.
Documents encore attendus :
{pieces_manquantes}
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:pieces-recues', null, null, 'pieces', 'Accusé de réception des pièces', 'Bonjour {prenom},
Merci, nous avons bien reçu :
{pieces_recues}
Il nous manque encore :
{pieces_manquantes}
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:deja-dit', null, null, 'accueil', 'Vérifier ce que la famille a déjà dit (au lieu de redemander)', 'Bonjour {prenom},
Voici ce que vous nous avez déjà indiqué, pour ne rien vous redemander :
{reponses}
Si quelque chose a changé, dites-le-nous simplement.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('libre:reponse-simple', null, null, 'tri', 'Message libre : réponse directe', 'Bonjour {prenom},
Merci pour votre message. Voici notre réponse : …
Si vous avez besoin d’aide pour une démarche, vous pouvez aussi faire une demande depuis votre espace.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('libre:precision', null, null, 'tri', 'Message libre : demander une précision', 'Bonjour {prenom},
Merci pour votre message. Pour bien vous aider, pouvez-vous nous dire en une phrase ce dont vous avez besoin ? Nous rangerons ensuite votre demande au bon endroit et vous dirons qui la suit.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('libre:hors-champ', null, null, 'tri', 'Message libre : orienter hors de la maison', 'Bonjour {prenom},
Merci pour votre message. Cette question dépend d’un service public : vous pouvez être aidé gratuitement en France Services (france-services.gouv.fr/le-reseau) ou, pour une question de droit, au 3039 (gratuit). Nous restons disponibles si vous bloquez.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('libre:merci', null, null, 'tri', 'Message libre : remercier et clore', 'Bonjour {prenom},
Merci pour votre message, il a bien été transmis au pôle. Nous restons à votre écoute.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:cloture', null, null, 'cloture', 'Clôture avec solution', 'Bonjour {prenom},
Votre demande « {motif} » est réglée : {solution}.
Ce qui reste éventuellement à faire de votre côté : {taches}.
Si besoin, vous pouvez la rouvrir depuis votre espace. Merci de nous dire si cette aide vous a servi.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:sans-nouvelles', null, null, 'cloture', 'Clôture sans nouvelles', 'Bonjour {prenom},
Sans nouvelles de votre part, nous fermons la demande « {motif} ». Vous pouvez la rouvrir depuis votre espace pendant 30 jours, ou nous écrire à tout moment.
{accompagnant}', '2026-12-27', '2027-12-27')
on conflict (cle) do update set etape_code = excluded.etape_code, titre = excluded.titre, texte = excluded.texte where modeles_reponse.statut = 'propose';

-- 5.4 Parcours, étapes (délais proposés), réponse du motif, actions types

-- ---- adhesion:ma-carte ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('adhesion:ma-carte', 'adhesion:ma-carte', 'adhesion', 'finances', 'Finances · Ma carte', 'Que la carte soit à jour ou la question réglée.', 'Carte à jour, ou réponse donnée.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-carte', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-carte', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-carte', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-carte', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('adhesion:ma-carte:solution', 'adhesion:ma-carte', 'finances', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#01', 'adhesion:ma-carte', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#02', 'adhesion:ma-carte', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#03', 'adhesion:ma-carte', 2, 3, 'action_interne', 'Montrer l’état de la carte (Ma carte) et le lien de paiement en ligne', '{"genre": "action_maison", "libelle": "Montrer l’état de la carte (Ma carte) et le lien de paiement en ligne", "detail": "", "libelle_famille": "Nous nous en occupons : montrer l’état de la carte (Ma carte) et le lien de paiement en ligne", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#04', 'adhesion:ma-carte', 2, 4, 'action_interne', 'Enregistrer un paiement (trésorerie)', '{"genre": "action_maison", "libelle": "Enregistrer un paiement (trésorerie)", "detail": "", "libelle_famille": "Nous nous en occupons : enregistrer un paiement (trésorerie)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#05', 'adhesion:ma-carte', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'adhesion:ma-carte:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#06', 'adhesion:ma-carte', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#07', 'adhesion:ma-carte', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Carte à jour, ou réponse donnée."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-carte#08', 'adhesion:ma-carte', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- adhesion:ma-cotisation ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('adhesion:ma-cotisation', 'adhesion:ma-cotisation', 'adhesion', 'finances', 'Finances · Ma cotisation', 'Que la cotisation soit réglée ou la question réglée.', 'Cotisation enregistrée, ou réponse donnée.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-cotisation', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-cotisation', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-cotisation', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:ma-cotisation', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('adhesion:ma-cotisation:solution', 'adhesion:ma-cotisation', 'finances', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#01', 'adhesion:ma-cotisation', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#02', 'adhesion:ma-cotisation', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#03', 'adhesion:ma-cotisation', 2, 3, 'action_interne', 'Renvoyer vers « Mes paiements »', '{"genre": "action_maison", "libelle": "Renvoyer vers « Mes paiements »", "detail": "", "libelle_famille": "Nous nous en occupons : renvoyer vers « Mes paiements »", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#04', 'adhesion:ma-cotisation', 2, 4, 'action_interne', 'Enregistrer un paiement (trésorerie)', '{"genre": "action_maison", "libelle": "Enregistrer un paiement (trésorerie)", "detail": "", "libelle_famille": "Nous nous en occupons : enregistrer un paiement (trésorerie)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#05', 'adhesion:ma-cotisation', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'adhesion:ma-cotisation:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#06', 'adhesion:ma-cotisation', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#07', 'adhesion:ma-cotisation', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Cotisation enregistrée, ou réponse donnée."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:ma-cotisation#08', 'adhesion:ma-cotisation', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- adhesion:payer-pour-un-parent ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('adhesion:payer-pour-un-parent', 'adhesion:payer-pour-un-parent', 'adhesion', 'finances', 'Finances · Payer pour un parent', 'Que le paiement pour le parent soit fait depuis « Payer pour un proche ».', 'Paiement enregistré.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:payer-pour-un-parent', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:payer-pour-un-parent', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:payer-pour-un-parent', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:payer-pour-un-parent', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('adhesion:payer-pour-un-parent:solution', 'adhesion:payer-pour-un-parent', 'finances', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#01', 'adhesion:payer-pour-un-parent', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#02', 'adhesion:payer-pour-un-parent', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#03', 'adhesion:payer-pour-un-parent', 2, 3, 'action_interne', 'Renvoyer vers « Payer pour un proche »', '{"genre": "action_maison", "libelle": "Renvoyer vers « Payer pour un proche »", "detail": "", "libelle_famille": "Nous nous en occupons : renvoyer vers « Payer pour un proche »", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#04', 'adhesion:payer-pour-un-parent', 2, 4, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'adhesion:payer-pour-un-parent:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#05', 'adhesion:payer-pour-un-parent', 3, 5, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#06', 'adhesion:payer-pour-un-parent', 4, 6, 'clore', 'Clore avec solution', '{"critere": "Paiement enregistré."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:payer-pour-un-parent#07', 'adhesion:payer-pour-un-parent', 4, 7, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- adhesion:une-question ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('adhesion:une-question', 'adhesion:une-question', 'adhesion', 'finances', 'Finances · Une question', 'Que la question ait une réponse écrite.', 'Réponse écrite donnée.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:une-question', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:une-question', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:une-question', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('adhesion:une-question', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('adhesion:une-question:solution', 'adhesion:une-question', 'finances', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:une-question#01', 'adhesion:une-question', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:une-question#02', 'adhesion:une-question', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:une-question#03', 'adhesion:une-question', 2, 3, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'adhesion:une-question:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:une-question#04', 'adhesion:une-question', 3, 4, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:une-question#05', 'adhesion:une-question', 4, 5, 'clore', 'Clore avec solution', '{"critere": "Réponse écrite donnée."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('adhesion:une-question#06', 'adhesion:une-question', 4, 6, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- culture:apprendre-le-joola ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('culture:apprendre-le-joola', 'culture:apprendre-le-joola', 'culture', 'culture', 'Culture · Apprendre le joola', 'Que la personne soit inscrite à un cours de joola ou mise en relation avec un ancien.', 'Personne inscrite ou mise en relation faite.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:apprendre-le-joola', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:apprendre-le-joola', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:apprendre-le-joola', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:apprendre-le-joola', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('culture:apprendre-le-joola:solution', 'culture:apprendre-le-joola', 'culture', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#01', 'culture:apprendre-le-joola', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#02', 'culture:apprendre-le-joola', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#03', 'culture:apprendre-le-joola', 2, 3, 'action_interne', 'Inscrire au cours de joola (agenda des activités)', '{"genre": "action_maison", "libelle": "Inscrire au cours de joola (agenda des activités)", "detail": "", "libelle_famille": "Nous nous en occupons : inscrire au cours de joola (agenda des activités)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#04', 'culture:apprendre-le-joola', 2, 4, 'action_interne', 'Mettre en relation avec un ancien de la famille', '{"genre": "action_maison", "libelle": "Mettre en relation avec un ancien de la famille", "detail": "Avec l’accord de l’ancien", "libelle_famille": "Nous nous en occupons : mettre en relation avec un ancien de la famille", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#05', 'culture:apprendre-le-joola', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'culture:apprendre-le-joola:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#06', 'culture:apprendre-le-joola', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#07', 'culture:apprendre-le-joola', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Personne inscrite ou mise en relation faite."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:apprendre-le-joola#08', 'culture:apprendre-le-joola', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- culture:histoire-de-ma-famille ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('culture:histoire-de-ma-famille', 'culture:histoire-de-ma-famille', 'culture', 'culture', 'Culture · Histoire de ma famille', 'Que la famille avance sur son arbre ou son histoire avec le pôle Culture.', 'Rendez-vous fait et arbre complété ou pistes données.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:histoire-de-ma-famille', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:histoire-de-ma-famille', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:histoire-de-ma-famille', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:histoire-de-ma-famille', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:histoire-de-ma-famille', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('culture:histoire-de-ma-famille:solution', 'culture:histoire-de-ma-famille', 'culture', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#01', 'culture:histoire-de-ma-famille', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#02', 'culture:histoire-de-ma-famille', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#03', 'culture:histoire-de-ma-famille', 2, 3, 'demander_piece', 'Demander : Photos ou documents anciens (copies)', '{"nature": "photo", "libelle": "Photos ou documents anciens (copies)", "consigne": "Facultatif."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#04', 'culture:histoire-de-ma-famille', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#05', 'culture:histoire-de-ma-famille', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#06', 'culture:histoire-de-ma-famille', 3, 6, 'proposer_rdv', 'Proposer : Rendez-vous avec le pôle Culture pour compléter le fromager', '{"libelle": "Rendez-vous avec le pôle Culture pour compléter le fromager", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#07', 'culture:histoire-de-ma-famille', 3, 7, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'culture:histoire-de-ma-famille:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#08', 'culture:histoire-de-ma-famille', 4, 8, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#09', 'culture:histoire-de-ma-famille', 5, 9, 'clore', 'Clore avec solution', '{"critere": "Rendez-vous fait et arbre complété ou pistes données."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:histoire-de-ma-famille#10', 'culture:histoire-de-ma-famille', 5, 10, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- culture:recits-des-anciens ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('culture:recits-des-anciens', 'culture:recits-des-anciens', 'culture', 'culture', 'Culture · Récits des anciens', 'Que l’enregistrement (ou la rencontre) soit organisé, avec l’accord écrit de l’ancien.', 'Enregistrement ou rencontre fait, accord signé.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:recits-des-anciens', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:recits-des-anciens', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:recits-des-anciens', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('culture:recits-des-anciens', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('culture:recits-des-anciens:solution', 'culture:recits-des-anciens', 'culture', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#01', 'culture:recits-des-anciens', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#02', 'culture:recits-des-anciens', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#03', 'culture:recits-des-anciens', 2, 3, 'proposer_rdv', 'Proposer : Rencontre ou enregistrement avec le pôle Culture', '{"libelle": "Rencontre ou enregistrement avec le pôle Culture", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#04', 'culture:recits-des-anciens', 2, 4, 'action_interne', 'Recueillir l’accord d’enregistrement de l’ancien', '{"genre": "action_maison", "libelle": "Recueillir l’accord d’enregistrement de l’ancien", "detail": "Modèle d’accord à valider par le pôle", "libelle_famille": "Nous nous en occupons : recueillir l’accord d’enregistrement de l’ancien", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#05', 'culture:recits-des-anciens', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'culture:recits-des-anciens:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#06', 'culture:recits-des-anciens', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#07', 'culture:recits-des-anciens', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Enregistrement ou rencontre fait, accord signé."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('culture:recits-des-anciens#08', 'culture:recits-des-anciens', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:retraite ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:retraite', 'demarches:retraite', 'demarches', 'juridique', 'Juridique · Retraite', 'Que la personne sache quoi faire pour sa retraite (ou sa réversion) et que la demande soit déposée ou le courrier expliqué.', 'Demande de retraite ou de réversion déposée (la famille coche « déposée »), OU courrier expliqué par écrit avec la suite à faire, OU rendez-vous France Services pris.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:retraite', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:retraite', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:retraite', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:retraite', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:retraite', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:retraite:solution', 'demarches:retraite', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Demander sa retraite (salarié) » ; « Demander une retraite de réversion » ; « Se faire aider gratuitement en France Services » (liens officiels).
Le ou les services à contacter : Info Retraite (compte retraite), France Services (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#01', 'demarches:retraite', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#02', 'demarches:retraite', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#03', 'demarches:retraite', 1, 3, 'question', 'Poser : Quelle date de départ souhaitez-vous ? (si vous voulez faire la demande)', '{"texte": "Quelle date de départ souhaitez-vous ? (si vous voulez faire la demande)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#04', 'demarches:retraite', 1, 4, 'question', 'Poser : Avez-vous des papiers de vos périodes de travail à l’étranger (bulletins, certificats de travail) ? Gardez-les chez vous, ils serviront à la caisse.', '{"texte": "Avez-vous des papiers de vos périodes de travail à l’étranger (bulletins, certificats de travail) ? Gardez-les chez vous, ils serviront à la caisse."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#05', 'demarches:retraite', 2, 5, 'demander_piece', 'Demander : Le courrier de la caisse de retraite (photo, numéros masqués)', '{"nature": "courrier", "libelle": "Le courrier de la caisse de retraite (photo, numéros masqués)", "consigne": "Seulement si vous avez un courrier à comprendre ou un paiement arrêté."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#06', 'demarches:retraite', 2, 6, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#07', 'demarches:retraite', 2, 7, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#08', 'demarches:retraite', 3, 8, 'envoyer_fiche', 'Envoyer la fiche : Demander sa retraite (salarié)', '{"fiche": "fd-retraite-demande"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#09', 'demarches:retraite', 3, 9, 'envoyer_fiche', 'Envoyer la fiche : Demander une retraite de réversion', '{"fiche": "fd-reversion"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#10', 'demarches:retraite', 3, 10, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#11', 'demarches:retraite', 3, 11, 'orienter', 'Orienter vers : Info Retraite (compte retraite)', '{"type_service": "info_retraite", "nom": "Info Retraite (compte retraite)", "quand": "Carrière, demande de retraite ou de réversion en ligne"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#12', 'demarches:retraite', 3, 12, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#13', 'demarches:retraite', 3, 13, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#14', 'demarches:retraite', 3, 14, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour regarder ensemble votre compte retraite', '{"libelle": "Rendez-vous téléphonique pour regarder ensemble votre compte retraite", "detail": "30 minutes, au créneau que vous préférez", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#15', 'demarches:retraite', 3, 15, 'proposer_accompagnant', 'Proposer : Un accompagnant vous accompagne en France Services', '{"libelle": "Un accompagnant vous accompagne en France Services", "detail": "Pour une personne qui ne se sent pas à l’aise avec internet", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#16', 'demarches:retraite', 3, 16, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:retraite:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#17', 'demarches:retraite', 4, 17, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#18', 'demarches:retraite', 5, 18, 'clore', 'Clore avec solution', '{"critere": "Demande de retraite ou de réversion déposée (la famille coche « déposée »), OU courrier expliqué par écrit avec la suite à faire, OU rendez-vous France Services pris."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:retraite#19', 'demarches:retraite', 5, 19, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:caf ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:caf', 'demarches:caf', 'demarches', 'juridique', 'Juridique · CAF', 'Que la question CAF soit comprise et que la démarche (déclaration, réclamation, demande d’aide) soit faite.', 'Déclaration, réclamation ou demande d’aide envoyée à la CAF (la famille coche), OU rendez-vous France Services pris et confirmé.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:caf', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:caf', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:caf', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:caf', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:caf', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:caf:solution', 'demarches:caf', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans la fiche « Se faire aider gratuitement en France Services » (liens officiels).
Le ou les services à contacter : France Services, CCAS de la commune (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#01', 'demarches:caf', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#02', 'demarches:caf', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#03', 'demarches:caf', 1, 3, 'question', 'Poser : Quelle date limite est écrite sur le courrier de la CAF ?', '{"texte": "Quelle date limite est écrite sur le courrier de la CAF ?"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#04', 'demarches:caf', 2, 4, 'demander_piece', 'Demander : Le courrier de la CAF (photo, numéros d’allocataire masqués)', '{"nature": "courrier", "libelle": "Le courrier de la CAF (photo, numéros d’allocataire masqués)", "consigne": "Seulement pour un courrier, un contrôle ou un trop-perçu."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#05', 'demarches:caf', 2, 5, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#06', 'demarches:caf', 2, 6, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#07', 'demarches:caf', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#08', 'demarches:caf', 3, 8, 'envoyer_fiche', 'Envoyer la fiche : Trop-perçu de la CAF : les possibilités', '{"fiche": "fd-caf-trop-percu"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#09', 'demarches:caf', 3, 9, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#10', 'demarches:caf', 3, 10, 'orienter', 'Orienter vers : CCAS de la commune', '{"type_service": "ccas", "nom": "CCAS de la commune", "quand": "Difficultés financières, aide d’urgence, aide pour un dossier APA"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#11', 'demarches:caf', 3, 11, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#12', 'demarches:caf', 3, 12, 'action_interne', 'Préparer le courrier ou la réclamation avec la famille', '{"genre": "preparer_courrier", "libelle": "Préparer le courrier avec la famille", "libelle_famille": "Nous préparons le courrier avec vous", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#13', 'demarches:caf', 3, 13, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour lire ensemble le courrier ou votre compte CAF', '{"libelle": "Rendez-vous téléphonique pour lire ensemble le courrier ou votre compte CAF", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#14', 'demarches:caf', 3, 14, 'proposer_accompagnant', 'Proposer : Un accompagnant vous accompagne en France Services', '{"libelle": "Un accompagnant vous accompagne en France Services", "detail": "", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#15', 'demarches:caf', 3, 15, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:caf:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#16', 'demarches:caf', 4, 16, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#17', 'demarches:caf', 5, 17, 'clore', 'Clore avec solution', '{"critere": "Déclaration, réclamation ou demande d’aide envoyée à la CAF (la famille coche), OU rendez-vous France Services pris et confirmé."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:caf#18', 'demarches:caf', 5, 18, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:logement ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:logement', 'demarches:logement', 'demarches', 'juridique', 'Juridique · Logement', 'Que la famille ait déposé ou renouvelé sa demande de logement social, ou soit reçue par un conseil juridique gratuit (ADIL, point-justice) si elle a un problème avec son bailleur ou un courrier de commissaire de justice.', 'Demande de logement social déposée ou renouvelée (la famille coche), OU rendez-vous ADIL / point-justice pris pour un litige ou une expulsion.', 'discret', 'Courrier de commissaire de justice ou du tribunal : traiter en priorité, appeler la famille le jour même.')
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:logement', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:logement', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:logement', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:logement', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:logement', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:logement:solution', 'demarches:logement', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Demander un logement social (HLM) » ; « Trêve hivernale : ce qu’elle protège » ; « Une question juridique : le 3039 et les points-justice » (liens officiels).
Le ou les services à contacter : Demande de logement social en ligne, 3039 et points-justice, CCAS de la commune (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#01', 'demarches:logement', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#02', 'demarches:logement', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#03', 'demarches:logement', 1, 3, 'question', 'Poser : Avez-vous déjà un numéro de demande de logement social ? (oui / non, ne nous l’envoyez pas)', '{"texte": "Avez-vous déjà un numéro de demande de logement social ? (oui / non, ne nous l’envoyez pas)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#04', 'demarches:logement', 2, 4, 'demander_piece', 'Demander : Le courrier du commissaire de justice, du tribunal ou du bailleur (photo, numéros masqués)', '{"nature": "courrier", "libelle": "Le courrier du commissaire de justice, du tribunal ou du bailleur (photo, numéros masqués)", "consigne": "Seulement en cas d’impayés, d’huissier ou de litige."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#05', 'demarches:logement', 2, 5, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#06', 'demarches:logement', 2, 6, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#07', 'demarches:logement', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Demander un logement social (HLM)', '{"fiche": "fd-logement-social"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#08', 'demarches:logement', 3, 8, 'envoyer_fiche', 'Envoyer la fiche : Trêve hivernale : ce qu’elle protège', '{"fiche": "fd-treve-hivernale"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#09', 'demarches:logement', 3, 9, 'envoyer_fiche', 'Envoyer la fiche : Une question juridique : le 3039 et les points-justice', '{"fiche": "fd-acces-au-droit"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#10', 'demarches:logement', 3, 10, 'orienter', 'Orienter vers : Demande de logement social en ligne', '{"type_service": "logement_social", "nom": "Demande de logement social en ligne", "quand": "Déposer ou renouveler une demande de logement social"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#11', 'demarches:logement', 3, 11, 'orienter', 'Orienter vers : ADIL du département', '{"type_service": "adil", "nom": "ADIL du département", "quand": "Conseil juridique gratuit sur le logement : bail, impayés, expulsion"}'::jsonb, 'commun:orientation', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#12', 'demarches:logement', 3, 12, 'orienter', 'Orienter vers : 3039 et points-justice', '{"type_service": "acces_droit", "nom": "3039 et points-justice", "quand": "Question juridique : logement, litige, famille, succession"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#13', 'demarches:logement', 3, 13, 'orienter', 'Orienter vers : CCAS de la commune', '{"type_service": "ccas", "nom": "CCAS de la commune", "quand": "Difficultés financières, aide d’urgence, aide pour un dossier APA"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#14', 'demarches:logement', 3, 14, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#15', 'demarches:logement', 3, 15, 'action_interne', 'Préparer le courrier ou la réclamation avec la famille', '{"genre": "preparer_courrier", "libelle": "Préparer le courrier avec la famille", "libelle_famille": "Nous préparons le courrier avec vous", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#16', 'demarches:logement', 3, 16, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour faire ou renouveler la demande en ligne avec vous', '{"libelle": "Rendez-vous téléphonique pour faire ou renouveler la demande en ligne avec vous", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#17', 'demarches:logement', 3, 17, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:logement:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#18', 'demarches:logement', 4, 18, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#19', 'demarches:logement', 5, 19, 'clore', 'Clore avec solution', '{"critere": "Demande de logement social déposée ou renouvelée (la famille coche), OU rendez-vous ADIL / point-justice pris pour un litige ou une expulsion."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:logement#20', 'demarches:logement', 5, 20, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:impots ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:impots', 'demarches:impots', 'demarches', 'juridique', 'Juridique · Impôts', 'Que la déclaration soit faite ou la question réglée avec le bon service des impôts.', 'Déclaration faite, OU réclamation envoyée, OU rendez-vous avec le service des impôts pris.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:impots', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:impots', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:impots', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:impots', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:impots', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:impots:solution', 'demarches:impots', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Joindre les impôts sans internet » ; « Se faire aider gratuitement en France Services » (liens officiels).
Le ou les services à contacter : Impôts (numéro national), France Services (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#01', 'demarches:impots', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#02', 'demarches:impots', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#03', 'demarches:impots', 2, 3, 'demander_piece', 'Demander : L’avis ou le courrier des impôts (photo, numéro fiscal masqué)', '{"nature": "courrier", "libelle": "L’avis ou le courrier des impôts (photo, numéro fiscal masqué)", "consigne": "Seulement pour un avis à comprendre ou une somme réclamée."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#04', 'demarches:impots', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#05', 'demarches:impots', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#06', 'demarches:impots', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Joindre les impôts sans internet', '{"fiche": "fd-impots-contact"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#07', 'demarches:impots', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#08', 'demarches:impots', 3, 8, 'orienter', 'Orienter vers : Impôts (numéro national)', '{"type_service": "impots", "nom": "Impôts (numéro national)", "quand": "Déclaration, avis, prélèvement à la source"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#09', 'demarches:impots', 3, 9, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#10', 'demarches:impots', 3, 10, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#11', 'demarches:impots', 3, 11, 'action_interne', 'Préparer le courrier ou la réclamation avec la famille', '{"genre": "preparer_courrier", "libelle": "Préparer le courrier avec la famille", "libelle_famille": "Nous préparons le courrier avec vous", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#12', 'demarches:impots', 3, 12, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour faire la déclaration en ligne avec vous', '{"libelle": "Rendez-vous téléphonique pour faire la déclaration en ligne avec vous", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#13', 'demarches:impots', 3, 13, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:impots:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#14', 'demarches:impots', 4, 14, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#15', 'demarches:impots', 5, 15, 'clore', 'Clore avec solution', '{"critere": "Déclaration faite, OU réclamation envoyée, OU rendez-vous avec le service des impôts pris."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:impots#16', 'demarches:impots', 5, 16, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:banque ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:banque', 'demarches:banque', 'demarches', 'juridique', 'Juridique · Banque', 'Que la personne ait un compte (droit au compte) ou un dossier de surendettement déposé, ou un rendez-vous avec un conseil budget.', 'Saisine de la Banque de France faite, OU dossier de surendettement déposé, OU rendez-vous CCAS / conseil budget pris.', 'discret', 'Plus d’argent pour vivre : proposer tout de suite le CCAS (aide d’urgence).')
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:banque', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:banque', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:banque', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:banque', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:banque', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:banque:solution', 'demarches:banque', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « La banque refuse d’ouvrir un compte : le droit au compte » ; « Déposer un dossier de surendettement » (liens officiels).
Le ou les services à contacter : Banque de France, CCAS de la commune (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#01', 'demarches:banque', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#02', 'demarches:banque', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#03', 'demarches:banque', 2, 3, 'demander_piece', 'Demander : La lettre de refus de la banque (photo, numéros masqués)', '{"nature": "courrier", "libelle": "La lettre de refus de la banque (photo, numéros masqués)", "consigne": "Seulement si la banque a refusé d’ouvrir un compte."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#04', 'demarches:banque', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#05', 'demarches:banque', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#06', 'demarches:banque', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : La banque refuse d’ouvrir un compte : le droit au compte', '{"fiche": "fd-droit-au-compte"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#07', 'demarches:banque', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Déposer un dossier de surendettement', '{"fiche": "fd-surendettement"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#08', 'demarches:banque', 3, 8, 'orienter', 'Orienter vers : Banque de France', '{"type_service": "banque_de_france", "nom": "Banque de France", "quand": "Droit au compte, surendettement"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#09', 'demarches:banque', 3, 9, 'orienter', 'Orienter vers : CCAS de la commune', '{"type_service": "ccas", "nom": "CCAS de la commune", "quand": "Difficultés financières, aide d’urgence, aide pour un dossier APA"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#10', 'demarches:banque', 3, 10, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#11', 'demarches:banque', 3, 11, 'action_interne', 'Préparer le courrier ou la réclamation avec la famille', '{"genre": "preparer_courrier", "libelle": "Préparer le courrier avec la famille", "libelle_famille": "Nous préparons le courrier avec vous", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#12', 'demarches:banque', 3, 12, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour préparer le dossier Banque de France', '{"libelle": "Rendez-vous téléphonique pour préparer le dossier Banque de France", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#13', 'demarches:banque', 3, 13, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:banque:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#14', 'demarches:banque', 4, 14, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#15', 'demarches:banque', 5, 15, 'clore', 'Clore avec solution', '{"critere": "Saisine de la Banque de France faite, OU dossier de surendettement déposé, OU rendez-vous CCAS / conseil budget pris."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:banque#16', 'demarches:banque', 5, 16, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:assurance ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:assurance', 'demarches:assurance', 'demarches', 'juridique', 'Juridique · Assurance', 'Que la réclamation soit écrite à l’assureur, puis, si le litige continue, orientée vers la médiation ou un point-justice.', 'Réclamation écrite envoyée à l’assureur (la famille coche), OU rendez-vous point-justice pris.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:assurance', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:assurance', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:assurance', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:assurance', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:assurance', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:assurance:solution', 'demarches:assurance', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans la fiche « Une question juridique : le 3039 et les points-justice » (liens officiels).
Le ou les services à contacter : 3039 et points-justice (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#01', 'demarches:assurance', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#02', 'demarches:assurance', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#03', 'demarches:assurance', 1, 3, 'question', 'Poser : Avez-vous déjà écrit à votre assureur pour réclamer ? (oui / non)', '{"texte": "Avez-vous déjà écrit à votre assureur pour réclamer ? (oui / non)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#04', 'demarches:assurance', 2, 4, 'demander_piece', 'Demander : Le courrier de l’assureur (photo, numéros de contrat masqués)', '{"nature": "courrier", "libelle": "Le courrier de l’assureur (photo, numéros de contrat masqués)", "consigne": ""}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#05', 'demarches:assurance', 2, 5, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#06', 'demarches:assurance', 2, 6, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#07', 'demarches:assurance', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Une question juridique : le 3039 et les points-justice', '{"fiche": "fd-acces-au-droit"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#08', 'demarches:assurance', 3, 8, 'envoyer_fiche', 'Envoyer la fiche : Litige avec un assureur : la Médiation de l’assurance', '{"fiche": "fd-mediation-assurance"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#09', 'demarches:assurance', 3, 9, 'orienter', 'Orienter vers : 3039 et points-justice', '{"type_service": "acces_droit", "nom": "3039 et points-justice", "quand": "Question juridique : logement, litige, famille, succession"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#10', 'demarches:assurance', 3, 10, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#11', 'demarches:assurance', 3, 11, 'action_interne', 'Préparer le courrier ou la réclamation avec la famille', '{"genre": "preparer_courrier", "libelle": "Préparer le courrier avec la famille", "libelle_famille": "Nous préparons le courrier avec vous", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#12', 'demarches:assurance', 3, 12, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour rédiger ensemble la réclamation', '{"libelle": "Rendez-vous téléphonique pour rédiger ensemble la réclamation", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#13', 'demarches:assurance', 3, 13, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:assurance:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#14', 'demarches:assurance', 4, 14, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#15', 'demarches:assurance', 5, 15, 'clore', 'Clore avec solution', '{"critere": "Réclamation écrite envoyée à l’assureur (la famille coche), OU rendez-vous point-justice pris."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:assurance#16', 'demarches:assurance', 5, 16, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:courrier-a-comprendre ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:courrier-a-comprendre', 'demarches:courrier-a-comprendre', 'demarches', 'juridique', 'Juridique · Courrier à comprendre', 'Que la famille comprenne le courrier et sache, par écrit, ce qu’elle doit faire et avant quelle date.', 'Explication écrite envoyée (qui écrit, ce qu’il demande, avant quand, quoi faire), et la suite est passée à une autre étape ou à une autre demande si besoin.', 'depot', 'Date limite proche ou commissaire de justice : traiter le jour même.')
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:courrier-a-comprendre', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:courrier-a-comprendre', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:courrier-a-comprendre', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:courrier-a-comprendre', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:courrier-a-comprendre', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:courrier-a-comprendre:solution', 'demarches:courrier-a-comprendre', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Se faire aider gratuitement en France Services » ; « Une question juridique : le 3039 et les points-justice » (liens officiels).
Le ou les services à contacter : France Services, 3039 et points-justice (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#01', 'demarches:courrier-a-comprendre', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#02', 'demarches:courrier-a-comprendre', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#03', 'demarches:courrier-a-comprendre', 2, 3, 'demander_piece', 'Demander : La photo du courrier (numéros personnels masqués)', '{"nature": "courrier", "libelle": "La photo du courrier (numéros personnels masqués)", "consigne": "C’est le seul document utile ; une photo nette à la lumière suffit."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#04', 'demarches:courrier-a-comprendre', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#05', 'demarches:courrier-a-comprendre', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#06', 'demarches:courrier-a-comprendre', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#07', 'demarches:courrier-a-comprendre', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Une question juridique : le 3039 et les points-justice', '{"fiche": "fd-acces-au-droit"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#08', 'demarches:courrier-a-comprendre', 3, 8, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#09', 'demarches:courrier-a-comprendre', 3, 9, 'orienter', 'Orienter vers : 3039 et points-justice', '{"type_service": "acces_droit", "nom": "3039 et points-justice", "quand": "Question juridique : logement, litige, famille, succession"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#10', 'demarches:courrier-a-comprendre', 3, 10, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#11', 'demarches:courrier-a-comprendre', 3, 11, 'action_interne', 'Préparer le courrier ou la réclamation avec la famille', '{"genre": "preparer_courrier", "libelle": "Préparer le courrier avec la famille", "libelle_famille": "Nous préparons le courrier avec vous", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#12', 'demarches:courrier-a-comprendre', 3, 12, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour lire le courrier ensemble', '{"libelle": "Rendez-vous téléphonique pour lire le courrier ensemble", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#13', 'demarches:courrier-a-comprendre', 3, 13, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:courrier-a-comprendre:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#14', 'demarches:courrier-a-comprendre', 4, 14, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#15', 'demarches:courrier-a-comprendre', 5, 15, 'clore', 'Clore avec solution', '{"critere": "Explication écrite envoyée (qui écrit, ce qu’il demande, avant quand, quoi faire), et la suite est passée à une autre étape ou à une autre demande si besoin."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:courrier-a-comprendre#16', 'demarches:courrier-a-comprendre', 5, 16, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:papiers ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:papiers', 'demarches:papiers', 'demarches', 'juridique', 'Juridique · Papiers français', 'Que la personne ait un rendez-vous en mairie (ou le dossier prêt) pour son papier français.', 'Rendez-vous en mairie pris ou dossier déposé (la famille coche).', 'aucun', 'Titre de séjour : aucune question, aucun détail écrit ici ; orienter vers France Services ou le 3039 (point-justice).')
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:papiers:solution', 'demarches:papiers', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Carte d’identité française (majeur, première demande) » ; « Passeport français (majeur) » ; « Se faire aider gratuitement en France Services » (liens officiels).
Le ou les services à contacter : Mairie de la commune, France Services, Pam francilien (transport adapté) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#01', 'demarches:papiers', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#02', 'demarches:papiers', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#03', 'demarches:papiers', 2, 3, 'envoyer_fiche', 'Envoyer la fiche : Carte d’identité française (majeur, première demande)', '{"fiche": "fd-cni-fr"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#04', 'demarches:papiers', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Passeport français (majeur)', '{"fiche": "fd-passeport-fr"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#05', 'demarches:papiers', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#06', 'demarches:papiers', 2, 6, 'orienter', 'Orienter vers : Mairie de la commune', '{"type_service": "mairie", "nom": "Mairie de la commune", "quand": "État civil, mariage, Pacs, salles municipales"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#07', 'demarches:papiers', 2, 7, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#08', 'demarches:papiers', 2, 8, 'orienter', 'Orienter vers : Pam francilien (transport adapté)', '{"type_service": "pam", "nom": "Pam francilien (transport adapté)", "quand": "Trajet hors soins pour une personne handicapée éligible"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#09', 'demarches:papiers', 2, 9, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#10', 'demarches:papiers', 2, 10, 'proposer_rdv', 'Proposer : Aide pour prendre le rendez-vous en mairie et faire la pré-demande', '{"libelle": "Aide pour prendre le rendez-vous en mairie et faire la pré-demande", "detail": "Par téléphone", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#11', 'demarches:papiers', 2, 11, 'proposer_accompagnant', 'Proposer : Un accompagnant vous accompagne au rendez-vous en mairie', '{"libelle": "Un accompagnant vous accompagne au rendez-vous en mairie", "detail": "Pour un aîné ou une personne qui ne lit pas le français", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#12', 'demarches:papiers', 2, 12, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:papiers:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#13', 'demarches:papiers', 3, 13, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#14', 'demarches:papiers', 4, 14, 'clore', 'Clore avec solution', '{"critere": "Rendez-vous en mairie pris ou dossier déposé (la famille coche)."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers#15', 'demarches:papiers', 4, 15, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:papiers_senegalais ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:papiers_senegalais', 'demarches:papiers_senegalais', 'demarches', 'juridique', 'Juridique · Papiers sénégalais', 'Que la personne ait la liste exacte des pièces du consulat et un rendez-vous (ou l’envoi par courrier fait).', 'Rendez-vous au consulat obtenu (la famille note la date) ou dossier envoyé par courrier.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers_senegalais', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers_senegalais', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers_senegalais', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:papiers_senegalais', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:papiers_senegalais:solution', 'demarches:papiers_senegalais', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Carte d’identité sénégalaise (CEDEAO) au consulat de Paris » ; « Passeport sénégalais au consulat de Paris » ; « Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France » (liens officiels).
Le ou les services à contacter : Consulat général du Sénégal à Paris (rendez-vous en ligne) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#01', 'demarches:papiers_senegalais', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#02', 'demarches:papiers_senegalais', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#03', 'demarches:papiers_senegalais', 2, 3, 'envoyer_fiche', 'Envoyer la fiche : Carte d’identité sénégalaise (CEDEAO) au consulat de Paris', '{"fiche": "fd-cni-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#04', 'demarches:papiers_senegalais', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Passeport sénégalais au consulat de Paris', '{"fiche": "fd-passeport-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#05', 'demarches:papiers_senegalais', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France', '{"fiche": "fd-transcription-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#06', 'demarches:papiers_senegalais', 2, 6, 'orienter', 'Orienter vers : Consulat général du Sénégal à Paris (rendez-vous en ligne)', '{"type_service": "consulat_sn", "nom": "Consulat général du Sénégal à Paris (rendez-vous en ligne)", "quand": "Carte d’identité, passeport, état civil sénégalais"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#07', 'demarches:papiers_senegalais', 2, 7, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#08', 'demarches:papiers_senegalais', 2, 8, 'proposer_rdv', 'Proposer : Aide pour prendre le rendez-vous en ligne au consulat', '{"libelle": "Aide pour prendre le rendez-vous en ligne au consulat", "detail": "Par téléphone", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#09', 'demarches:papiers_senegalais', 2, 9, 'proposer_accompagnant', 'Proposer : Un accompagnant vous accompagne au consulat', '{"libelle": "Un accompagnant vous accompagne au consulat", "detail": "", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#10', 'demarches:papiers_senegalais', 2, 10, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:papiers_senegalais:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#11', 'demarches:papiers_senegalais', 3, 11, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#12', 'demarches:papiers_senegalais', 4, 12, 'clore', 'Clore avec solution', '{"critere": "Rendez-vous au consulat obtenu (la famille note la date) ou dossier envoyé par courrier."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:papiers_senegalais#13', 'demarches:papiers_senegalais', 4, 13, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- demarches:biens_au_senegal ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('demarches:biens_au_senegal', 'demarches:biens_au_senegal', 'demarches', 'juridique', 'Juridique · Biens au Sénégal', 'Qu’aucun argent ne soit versé avant vérification, et que la famille soit orientée vers un notaire.', 'Orientation vers un notaire donnée et rendez-vous pris, OU conseils écrits envoyés et compris.', 'discret', 'Rappeler : ne rien payer avant vérification par un notaire.')
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:biens_au_senegal', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:biens_au_senegal', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:biens_au_senegal', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:biens_au_senegal', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('demarches:biens_au_senegal', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('demarches:biens_au_senegal:solution', 'demarches:biens_au_senegal', 'juridique', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#01', 'demarches:biens_au_senegal', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#02', 'demarches:biens_au_senegal', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#03', 'demarches:biens_au_senegal', 1, 3, 'question', 'Poser : Dans quelle région ou commune se trouve le bien ? (pour trouver un notaire proche)', '{"texte": "Dans quelle région ou commune se trouve le bien ? (pour trouver un notaire proche)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#04', 'demarches:biens_au_senegal', 2, 4, 'demander_piece', 'Demander : La copie du papier du terrain ou de la maison (titre, bail, délibération), numéros personnels masqués', '{"nature": "autre", "libelle": "La copie du papier du terrain ou de la maison (titre, bail, délibération), numéros personnels masqués", "consigne": "Facultatif, pour que le pôle vous dise quoi vérifier."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#05', 'demarches:biens_au_senegal', 2, 5, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#06', 'demarches:biens_au_senegal', 2, 6, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#07', 'demarches:biens_au_senegal', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Terrain ou maison au Sénégal : vérifier avant de payer', '{"fiche": "fd-biens-senegal"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#08', 'demarches:biens_au_senegal', 3, 8, 'orienter', 'Orienter vers : Chambre des notaires du Sénégal', '{"type_service": "notaires_sn", "nom": "Chambre des notaires du Sénégal", "quand": "Trouver un notaire dans la région du bien"}'::jsonb, 'commun:orientation', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#09', 'demarches:biens_au_senegal', 3, 9, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#10', 'demarches:biens_au_senegal', 3, 10, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique avec le pôle Juridique', '{"libelle": "Rendez-vous téléphonique avec le pôle Juridique", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#11', 'demarches:biens_au_senegal', 3, 11, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'demarches:biens_au_senegal:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#12', 'demarches:biens_au_senegal', 4, 12, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#13', 'demarches:biens_au_senegal', 5, 13, 'clore', 'Clore avec solution', '{"critere": "Orientation vers un notaire donnée et rendez-vous pris, OU conseils écrits envoyés et compris."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('demarches:biens_au_senegal#14', 'demarches:biens_au_senegal', 5, 14, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- emploi:trouver-un-stage ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('emploi:trouver-un-stage', 'emploi:trouver-un-stage', 'emploi', 'entrepreneuriat', 'Entrepreneuriat · Trouver un stage', 'Que le jeune ait des offres adaptées, des candidatures envoyées et un relais dans le réseau de la famille.', 'Stage trouvé, OU au moins une mise en relation par le réseau et des candidatures envoyées (la famille coche).', 'depot', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-stage', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-stage', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-stage', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-stage', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-stage', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('emploi:trouver-un-stage:solution', 'emploi:trouver-un-stage', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Chercher un stage, une alternance ou un emploi sur 1jeune1solution » ; « Stage étudiant : quand il doit être payé » (liens officiels).
Le ou les services à contacter : 1jeune1solution, Onisep (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#01', 'emploi:trouver-un-stage', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#02', 'emploi:trouver-un-stage', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#03', 'emploi:trouver-un-stage', 2, 3, 'demander_piece', 'Demander : Votre CV (et votre lettre si vous en avez une)', '{"nature": "cv", "libelle": "Votre CV (et votre lettre si vous en avez une)", "consigne": "Photo, PDF ou Word."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#04', 'emploi:trouver-un-stage', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#05', 'emploi:trouver-un-stage', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#06', 'emploi:trouver-un-stage', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Chercher un stage, une alternance ou un emploi sur 1jeune1solution', '{"fiche": "fd-1jeune1solution"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#07', 'emploi:trouver-un-stage', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : Stage étudiant : quand il doit être payé', '{"fiche": "fd-gratification-stage"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#08', 'emploi:trouver-un-stage', 3, 8, 'orienter', 'Orienter vers : 1jeune1solution', '{"type_service": "un_jeune_une_solution", "nom": "1jeune1solution", "quand": "Jeune de 15 à 30 ans : stages, alternance, emploi"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#09', 'emploi:trouver-un-stage', 3, 9, 'orienter', 'Orienter vers : Onisep', '{"type_service": "onisep", "nom": "Onisep", "quand": "Métiers, formations, Parcoursup"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#10', 'emploi:trouver-un-stage', 3, 10, 'proposer_rdv', 'Proposer : Relecture du CV avec un membre de la famille', '{"libelle": "Relecture du CV avec un membre de la famille", "detail": "Par téléphone ou en visio", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#11', 'emploi:trouver-un-stage', 3, 11, 'action_interne', 'Solliciter le réseau de la maison (secteur, ville)', '{"genre": "action_maison", "libelle": "Solliciter le réseau de la maison (secteur, ville)", "detail": "Outil « Réseau de la maison » existant", "libelle_famille": "Nous nous en occupons : solliciter le réseau de la maison (secteur, ville)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#12', 'emploi:trouver-un-stage', 3, 12, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'emploi:trouver-un-stage:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#13', 'emploi:trouver-un-stage', 4, 13, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#14', 'emploi:trouver-un-stage', 5, 14, 'clore', 'Clore avec solution', '{"critere": "Stage trouvé, OU au moins une mise en relation par le réseau et des candidatures envoyées (la famille coche)."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-stage#15', 'emploi:trouver-un-stage', 5, 15, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- emploi:trouver-un-emploi ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('emploi:trouver-un-emploi', 'emploi:trouver-un-emploi', 'emploi', 'entrepreneuriat', 'Entrepreneuriat · Trouver un emploi', 'Que la personne soit inscrite et suivie (France Travail ou mission locale), avec un CV relu et un relais dans le réseau.', 'Inscription faite ou suivi en cours, CV relu, au moins une mise en relation proposée.', 'depot', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-emploi', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-emploi', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-emploi', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-emploi', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:trouver-un-emploi', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('emploi:trouver-un-emploi:solution', 'emploi:trouver-un-emploi', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « S’inscrire à France Travail » ; « La mission locale (16-25 ans) » ; « Chercher un stage, une alternance ou un emploi sur 1jeune1solution » (liens officiels).
Le ou les services à contacter : France Travail, Mission locale, 1jeune1solution (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#01', 'emploi:trouver-un-emploi', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#02', 'emploi:trouver-un-emploi', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#03', 'emploi:trouver-un-emploi', 1, 3, 'question', 'Poser : Êtes-vous inscrit à France Travail ? (oui / non)', '{"texte": "Êtes-vous inscrit à France Travail ? (oui / non)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#04', 'emploi:trouver-un-emploi', 2, 4, 'demander_piece', 'Demander : Votre CV', '{"nature": "cv", "libelle": "Votre CV", "consigne": "Photo, PDF ou Word."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#05', 'emploi:trouver-un-emploi', 2, 5, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#06', 'emploi:trouver-un-emploi', 2, 6, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#07', 'emploi:trouver-un-emploi', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : S’inscrire à France Travail', '{"fiche": "fd-france-travail"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#08', 'emploi:trouver-un-emploi', 3, 8, 'envoyer_fiche', 'Envoyer la fiche : La mission locale (16-25 ans)', '{"fiche": "fd-mission-locale"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#09', 'emploi:trouver-un-emploi', 3, 9, 'envoyer_fiche', 'Envoyer la fiche : Chercher un stage, une alternance ou un emploi sur 1jeune1solution', '{"fiche": "fd-1jeune1solution"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#10', 'emploi:trouver-un-emploi', 3, 10, 'orienter', 'Orienter vers : France Travail', '{"type_service": "france_travail", "nom": "France Travail", "quand": "Inscription, offres, ateliers"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#11', 'emploi:trouver-un-emploi', 3, 11, 'orienter', 'Orienter vers : Mission locale', '{"type_service": "mission_locale", "nom": "Mission locale", "quand": "Jeune de 16 à 25 ans sorti de l’école"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#12', 'emploi:trouver-un-emploi', 3, 12, 'orienter', 'Orienter vers : 1jeune1solution', '{"type_service": "un_jeune_une_solution", "nom": "1jeune1solution", "quand": "Jeune de 15 à 30 ans : stages, alternance, emploi"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#13', 'emploi:trouver-un-emploi', 3, 13, 'proposer_rdv', 'Proposer : Relecture du CV avec un membre de la famille', '{"libelle": "Relecture du CV avec un membre de la famille", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#14', 'emploi:trouver-un-emploi', 3, 14, 'action_interne', 'Solliciter le réseau de la maison (métier, ville)', '{"genre": "action_maison", "libelle": "Solliciter le réseau de la maison (métier, ville)", "detail": "Outil « Réseau de la maison » existant", "libelle_famille": "Nous nous en occupons : solliciter le réseau de la maison (métier, ville)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#15', 'emploi:trouver-un-emploi', 3, 15, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'emploi:trouver-un-emploi:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#16', 'emploi:trouver-un-emploi', 4, 16, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#17', 'emploi:trouver-un-emploi', 5, 17, 'clore', 'Clore avec solution', '{"critere": "Inscription faite ou suivi en cours, CV relu, au moins une mise en relation proposée."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:trouver-un-emploi#18', 'emploi:trouver-un-emploi', 5, 18, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- emploi:preparer-un-entretien ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('emploi:preparer-un-entretien', 'emploi:preparer-un-entretien', 'emploi', 'entrepreneuriat', 'Entrepreneuriat · Préparer un entretien', 'Que la personne se soit entraînée avant la date de l’entretien.', 'Simulation faite avant la date de l’entretien.', 'depot', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:preparer-un-entretien', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:preparer-un-entretien', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:preparer-un-entretien', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:preparer-un-entretien', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:preparer-un-entretien', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('emploi:preparer-un-entretien:solution', 'emploi:preparer-un-entretien', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Le ou les services à contacter : France Travail, Mission locale (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#01', 'emploi:preparer-un-entretien', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#02', 'emploi:preparer-un-entretien', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#03', 'emploi:preparer-un-entretien', 2, 3, 'demander_piece', 'Demander : L’offre (lien ou photo) et le CV envoyé', '{"nature": "autre", "libelle": "L’offre (lien ou photo) et le CV envoyé", "consigne": ""}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#04', 'emploi:preparer-un-entretien', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#05', 'emploi:preparer-un-entretien', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#06', 'emploi:preparer-un-entretien', 3, 6, 'orienter', 'Orienter vers : France Travail', '{"type_service": "france_travail", "nom": "France Travail", "quand": "Inscription, offres, ateliers"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#07', 'emploi:preparer-un-entretien', 3, 7, 'orienter', 'Orienter vers : Mission locale', '{"type_service": "mission_locale", "nom": "Mission locale", "quand": "Jeune de 16 à 25 ans sorti de l’école"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#08', 'emploi:preparer-un-entretien', 3, 8, 'proposer_rdv', 'Proposer : Simulation d’entretien avec un membre de la famille', '{"libelle": "Simulation d’entretien avec un membre de la famille", "detail": "Avant la date de l’entretien", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#09', 'emploi:preparer-un-entretien', 3, 9, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'emploi:preparer-un-entretien:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#10', 'emploi:preparer-un-entretien', 4, 10, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#11', 'emploi:preparer-un-entretien', 5, 11, 'clore', 'Clore avec solution', '{"critere": "Simulation faite avant la date de l’entretien."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:preparer-un-entretien#12', 'emploi:preparer-un-entretien', 5, 12, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- emploi:faire-mon-cv ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('emploi:faire-mon-cv', 'emploi:faire-mon-cv', 'emploi', 'entrepreneuriat', 'Entrepreneuriat · Faire mon CV', 'Que la personne ait un CV (ou une lettre) relu et prêt à envoyer.', 'CV final renvoyé à la personne.', 'depot', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:faire-mon-cv', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:faire-mon-cv', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:faire-mon-cv', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:faire-mon-cv', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('emploi:faire-mon-cv', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('emploi:faire-mon-cv:solution', 'emploi:faire-mon-cv', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans la fiche « Chercher un stage, une alternance ou un emploi sur 1jeune1solution » (liens officiels).
Le ou les services à contacter : France Travail, Mission locale (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#01', 'emploi:faire-mon-cv', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#02', 'emploi:faire-mon-cv', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#03', 'emploi:faire-mon-cv', 2, 3, 'demander_piece', 'Demander : Votre CV actuel, si vous en avez un', '{"nature": "cv", "libelle": "Votre CV actuel, si vous en avez un", "consigne": "Photo, PDF ou Word."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#04', 'emploi:faire-mon-cv', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#05', 'emploi:faire-mon-cv', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#06', 'emploi:faire-mon-cv', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Chercher un stage, une alternance ou un emploi sur 1jeune1solution', '{"fiche": "fd-1jeune1solution"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#07', 'emploi:faire-mon-cv', 3, 7, 'orienter', 'Orienter vers : France Travail', '{"type_service": "france_travail", "nom": "France Travail", "quand": "Inscription, offres, ateliers"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#08', 'emploi:faire-mon-cv', 3, 8, 'orienter', 'Orienter vers : Mission locale', '{"type_service": "mission_locale", "nom": "Mission locale", "quand": "Jeune de 16 à 25 ans sorti de l’école"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#09', 'emploi:faire-mon-cv', 3, 9, 'proposer_rdv', 'Proposer : Séance de relecture du CV', '{"libelle": "Séance de relecture du CV", "detail": "Par téléphone, en visio ou en face à face", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#10', 'emploi:faire-mon-cv', 3, 10, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'emploi:faire-mon-cv:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#11', 'emploi:faire-mon-cv', 4, 11, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#12', 'emploi:faire-mon-cv', 5, 12, 'clore', 'Clore avec solution', '{"critere": "CV final renvoyé à la personne."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('emploi:faire-mon-cv#13', 'emploi:faire-mon-cv', 5, 13, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- famille:fonder_un_foyer ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('famille:fonder_un_foyer', 'famille:fonder_un_foyer', 'famille', 'solidarite', 'Solidarité · Fonder un foyer', 'Que le couple sache quelles démarches faire (mariage, Pacs, transcription, CAF) et dans quel ordre.', 'Les démarches choisies sont listées et la première est faite ou datée.', 'aucun', 'Le guide pose encore « Nationalités du couple » : question contraire à la règle de la maison, à retirer (décision du pôle).')
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:fonder_un_foyer', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:fonder_un_foyer', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:fonder_un_foyer', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:fonder_un_foyer', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('famille:fonder_un_foyer:solution', 'famille:fonder_un_foyer', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Se marier en mairie » ; « Se pacser » ; « Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France » (liens officiels).
Le ou les services à contacter : Mairie de la commune, 3039 et points-justice, France Services (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#01', 'famille:fonder_un_foyer', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#02', 'famille:fonder_un_foyer', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#03', 'famille:fonder_un_foyer', 2, 3, 'envoyer_fiche', 'Envoyer la fiche : Se marier en mairie', '{"fiche": "fd-mariage"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#04', 'famille:fonder_un_foyer', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Se pacser', '{"fiche": "fd-pacs"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#05', 'famille:fonder_un_foyer', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France', '{"fiche": "fd-transcription-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#06', 'famille:fonder_un_foyer', 2, 6, 'orienter', 'Orienter vers : Mairie de la commune', '{"type_service": "mairie", "nom": "Mairie de la commune", "quand": "État civil, mariage, Pacs, salles municipales"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#07', 'famille:fonder_un_foyer', 2, 7, 'orienter', 'Orienter vers : 3039 et points-justice', '{"type_service": "acces_droit", "nom": "3039 et points-justice", "quand": "Question juridique : logement, litige, famille, succession"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#08', 'famille:fonder_un_foyer', 2, 8, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#09', 'famille:fonder_un_foyer', 2, 9, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#10', 'famille:fonder_un_foyer', 2, 10, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique avec le pôle', '{"libelle": "Rendez-vous téléphonique avec le pôle", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#11', 'famille:fonder_un_foyer', 2, 11, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'famille:fonder_un_foyer:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#12', 'famille:fonder_un_foyer', 3, 12, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#13', 'famille:fonder_un_foyer', 4, 13, 'clore', 'Clore avec solution', '{"critere": "Les démarches choisies sont listées et la première est faite ou datée."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:fonder_un_foyer#14', 'famille:fonder_un_foyer', 4, 14, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- famille:naissance ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('famille:naissance', 'famille:naissance', 'famille', 'solidarite', 'Solidarité · Naissance', 'Que la naissance soit déclarée, les démarches connues et la joie partagée avec la famille si les parents le souhaitent.', 'Déclaration faite (la famille coche), démarches suivantes listées.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:naissance', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:naissance', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:naissance', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:naissance', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('famille:naissance:solution', 'famille:naissance', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Déclarer une naissance » ; « Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France » ; « Se faire aider gratuitement en France Services » (liens officiels).
Le ou les services à contacter : France Services (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#01', 'famille:naissance', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#02', 'famille:naissance', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#03', 'famille:naissance', 1, 3, 'question', 'Poser : Souhaitez-vous que la maison annonce la naissance aux membres ? (oui / non)', '{"texte": "Souhaitez-vous que la maison annonce la naissance aux membres ? (oui / non)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#04', 'famille:naissance', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Déclarer une naissance', '{"fiche": "fd-naissance"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#05', 'famille:naissance', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France', '{"fiche": "fd-transcription-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#06', 'famille:naissance', 2, 6, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#07', 'famille:naissance', 2, 7, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#08', 'famille:naissance', 2, 8, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#09', 'famille:naissance', 2, 9, 'action_interne', 'Annoncer la naissance aux membres', '{"genre": "action_maison", "libelle": "Annoncer la naissance aux membres", "detail": "Seulement avec l’accord des parents", "libelle_famille": "Nous nous en occupons : annoncer la naissance aux membres", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#10', 'famille:naissance', 2, 10, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'famille:naissance:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#11', 'famille:naissance', 3, 11, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#12', 'famille:naissance', 4, 12, 'clore', 'Clore avec solution', '{"critere": "Déclaration faite (la famille coche), démarches suivantes listées."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:naissance#13', 'famille:naissance', 4, 13, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- famille:bapteme ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('famille:bapteme', 'famille:bapteme', 'famille', 'solidarite', 'Solidarité · Baptême', 'Que l’organisation soit lancée avec l’aide de la famille.', 'Date fixée, aides de la maison confirmées.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:bapteme', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:bapteme', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:bapteme', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:bapteme', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('famille:bapteme:solution', 'famille:bapteme', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Le ou les services à contacter : Mairie de la commune (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#01', 'famille:bapteme', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#02', 'famille:bapteme', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#03', 'famille:bapteme', 2, 3, 'orienter', 'Orienter vers : Mairie de la commune', '{"type_service": "mairie", "nom": "Mairie de la commune", "quand": "État civil, mariage, Pacs, salles municipales"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#04', 'famille:bapteme', 2, 4, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#05', 'famille:bapteme', 2, 5, 'proposer_rdv', 'Proposer : Point d’organisation avec le pôle', '{"libelle": "Point d’organisation avec le pôle", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#06', 'famille:bapteme', 2, 6, 'action_interne', 'Informer la famille (annonce)', '{"genre": "action_maison", "libelle": "Informer la famille (annonce)", "detail": "Avec l’accord de la famille", "libelle_famille": "Nous nous en occupons : informer la famille (annonce)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#07', 'famille:bapteme', 2, 7, 'action_interne', 'Prévenir les anciens et les tantes', '{"genre": "action_maison", "libelle": "Prévenir les anciens et les tantes", "detail": "", "libelle_famille": "Nous nous en occupons : prévenir les anciens et les tantes", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#08', 'famille:bapteme', 2, 8, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'famille:bapteme:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#09', 'famille:bapteme', 3, 9, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#10', 'famille:bapteme', 4, 10, 'clore', 'Clore avec solution', '{"critere": "Date fixée, aides de la maison confirmées."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:bapteme#11', 'famille:bapteme', 4, 11, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- famille:mariage ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('famille:mariage', 'famille:mariage', 'famille', 'solidarite', 'Solidarité · Mariage', 'Que le dossier de mairie soit compris et l’organisation lancée.', 'Dossier de mairie déposé ou daté, aides de la maison confirmées.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:mariage', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:mariage', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:mariage', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:mariage', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('famille:mariage:solution', 'famille:mariage', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Se marier en mairie » ; « Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France » (liens officiels).
Le ou les services à contacter : Mairie de la commune (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#01', 'famille:mariage', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#02', 'famille:mariage', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#03', 'famille:mariage', 2, 3, 'envoyer_fiche', 'Envoyer la fiche : Se marier en mairie', '{"fiche": "fd-mariage"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#04', 'famille:mariage', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Faire transcrire au consulat une naissance, un mariage ou un décès survenu en France', '{"fiche": "fd-transcription-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#05', 'famille:mariage', 2, 5, 'orienter', 'Orienter vers : Mairie de la commune', '{"type_service": "mairie", "nom": "Mairie de la commune", "quand": "État civil, mariage, Pacs, salles municipales"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#06', 'famille:mariage', 2, 6, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#07', 'famille:mariage', 2, 7, 'proposer_rdv', 'Proposer : Point d’organisation avec le pôle', '{"libelle": "Point d’organisation avec le pôle", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#08', 'famille:mariage', 2, 8, 'action_interne', 'Informer la famille et les anciens', '{"genre": "action_maison", "libelle": "Informer la famille et les anciens", "detail": "Avec l’accord des mariés", "libelle_famille": "Nous nous en occupons : informer la famille et les anciens", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#09', 'famille:mariage', 2, 9, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'famille:mariage:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#10', 'famille:mariage', 3, 10, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#11', 'famille:mariage', 4, 11, 'clore', 'Clore avec solution', '{"critere": "Dossier de mairie déposé ou daté, aides de la maison confirmées."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:mariage#12', 'famille:mariage', 4, 12, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- famille:celebration ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('famille:celebration', 'famille:celebration', 'famille', 'solidarite', 'Solidarité · Célébration', 'Que la célébration soit organisée avec l’aide de la famille.', 'Date et aides confirmées.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:celebration', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:celebration', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:celebration', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('famille:celebration', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('famille:celebration:solution', 'famille:celebration', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Le ou les services à contacter : Mairie de la commune (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#01', 'famille:celebration', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#02', 'famille:celebration', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#03', 'famille:celebration', 2, 3, 'orienter', 'Orienter vers : Mairie de la commune', '{"type_service": "mairie", "nom": "Mairie de la commune", "quand": "État civil, mariage, Pacs, salles municipales"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#04', 'famille:celebration', 2, 4, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#05', 'famille:celebration', 2, 5, 'proposer_rdv', 'Proposer : Point d’organisation avec le pôle', '{"libelle": "Point d’organisation avec le pôle", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#06', 'famille:celebration', 2, 6, 'action_interne', 'Informer la famille (annonce)', '{"genre": "action_maison", "libelle": "Informer la famille (annonce)", "detail": "Avec l’accord de la famille", "libelle_famille": "Nous nous en occupons : informer la famille (annonce)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#07', 'famille:celebration', 2, 7, 'action_interne', 'Demander des volontaires pour le jour J', '{"genre": "action_maison", "libelle": "Demander des volontaires pour le jour J", "detail": "", "libelle_famille": "Nous nous en occupons : demander des volontaires pour le jour J", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#08', 'famille:celebration', 2, 8, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'famille:celebration:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#09', 'famille:celebration', 3, 9, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#10', 'famille:celebration', 4, 10, 'clore', 'Clore avec solution', '{"critere": "Date et aides confirmées."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('famille:celebration#11', 'famille:celebration', 4, 11, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- jeunesse:orientation ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('jeunesse:orientation', 'jeunesse:orientation', 'jeunesse', 'education', 'Éducation · Orientation', 'Que le jeune et sa famille aient parlé avec quelqu’un et repartent avec des pistes écrites et les bonnes dates.', 'Entretien fait et pistes écrites envoyées.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:orientation', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:orientation', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:orientation', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:orientation', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:orientation', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('jeunesse:orientation:solution', 'jeunesse:orientation', 'education', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Parcoursup 2027 : les dates » ; « La mission locale (16-25 ans) » (liens officiels).
Le ou les services à contacter : Onisep, Mission locale (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#01', 'jeunesse:orientation', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#02', 'jeunesse:orientation', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#03', 'jeunesse:orientation', 2, 3, 'demander_piece', 'Demander : Les derniers bulletins (facultatif)', '{"nature": "autre", "libelle": "Les derniers bulletins (facultatif)", "consigne": "Seulement si vous le souhaitez."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#04', 'jeunesse:orientation', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#05', 'jeunesse:orientation', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#06', 'jeunesse:orientation', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Parcoursup 2027 : les dates', '{"fiche": "fd-parcoursup-2027"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#07', 'jeunesse:orientation', 3, 7, 'envoyer_fiche', 'Envoyer la fiche : La mission locale (16-25 ans)', '{"fiche": "fd-mission-locale"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#08', 'jeunesse:orientation', 3, 8, 'orienter', 'Orienter vers : Onisep', '{"type_service": "onisep", "nom": "Onisep", "quand": "Métiers, formations, Parcoursup"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#09', 'jeunesse:orientation', 3, 9, 'orienter', 'Orienter vers : Mission locale', '{"type_service": "mission_locale", "nom": "Mission locale", "quand": "Jeune de 16 à 25 ans sorti de l’école"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#10', 'jeunesse:orientation', 3, 10, 'proposer_rdv', 'Proposer : Entretien d’orientation avec un membre de la famille', '{"libelle": "Entretien d’orientation avec un membre de la famille", "detail": "Avec le jeune et un parent", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#11', 'jeunesse:orientation', 3, 11, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'jeunesse:orientation:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#12', 'jeunesse:orientation', 4, 12, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#13', 'jeunesse:orientation', 5, 13, 'clore', 'Clore avec solution', '{"critere": "Entretien fait et pistes écrites envoyées."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:orientation#14', 'jeunesse:orientation', 5, 14, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- jeunesse:cours-du-soir ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('jeunesse:cours-du-soir', 'jeunesse:cours-du-soir', 'jeunesse', 'education', 'Éducation · Cours du soir', 'Que la personne soit inscrite au cours.', 'Personne inscrite au cours.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:cours-du-soir', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:cours-du-soir', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:cours-du-soir', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:cours-du-soir', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('jeunesse:cours-du-soir:solution', 'jeunesse:cours-du-soir', 'education', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#01', 'jeunesse:cours-du-soir', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#02', 'jeunesse:cours-du-soir', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#03', 'jeunesse:cours-du-soir', 2, 3, 'action_interne', 'Inscrire au cours du soir (agenda des activités)', '{"genre": "action_maison", "libelle": "Inscrire au cours du soir (agenda des activités)", "detail": "Remplacer la demande par l’inscription à l’activité", "libelle_famille": "Nous nous en occupons : inscrire au cours du soir (agenda des activités)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#04', 'jeunesse:cours-du-soir', 2, 4, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'jeunesse:cours-du-soir:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#05', 'jeunesse:cours-du-soir', 3, 5, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#06', 'jeunesse:cours-du-soir', 4, 6, 'clore', 'Clore avec solution', '{"critere": "Personne inscrite au cours."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:cours-du-soir#07', 'jeunesse:cours-du-soir', 4, 7, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- jeunesse:aide-aux-devoirs ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('jeunesse:aide-aux-devoirs', 'jeunesse:aide-aux-devoirs', 'jeunesse', 'education', 'Éducation · Aide aux devoirs', 'Qu’un membre aide l’enfant régulièrement.', 'Première séance faite et rythme convenu.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:aide-aux-devoirs', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:aide-aux-devoirs', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:aide-aux-devoirs', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:aide-aux-devoirs', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('jeunesse:aide-aux-devoirs:solution', 'jeunesse:aide-aux-devoirs', 'education', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#01', 'jeunesse:aide-aux-devoirs', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#02', 'jeunesse:aide-aux-devoirs', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#03', 'jeunesse:aide-aux-devoirs', 1, 3, 'question', 'Poser : Quels jours et à quelle heure ?', '{"texte": "Quels jours et à quelle heure ?"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#04', 'jeunesse:aide-aux-devoirs', 2, 4, 'proposer_accompagnant', 'Proposer : Un membre pour l’aide aux devoirs', '{"libelle": "Un membre pour l’aide aux devoirs", "detail": "En visio, à domicile ou dans un lieu collectif", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#05', 'jeunesse:aide-aux-devoirs', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'jeunesse:aide-aux-devoirs:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#06', 'jeunesse:aide-aux-devoirs', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#07', 'jeunesse:aide-aux-devoirs', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Première séance faite et rythme convenu."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:aide-aux-devoirs#08', 'jeunesse:aide-aux-devoirs', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- (v2) nouveau motif ajouté en production par backoffice_fiches.sql § 6.6
-- ---- jeunesse:ecole-de-mon-enfant ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('jeunesse:ecole-de-mon-enfant', 'jeunesse:ecole-de-mon-enfant', 'jeunesse', 'education', 'Éducation · École de mon enfant', 'Que la famille sache quoi faire avec l’école et ait, si besoin, un accompagnant pour le rendez-vous ou le dossier.', 'Réponse donnée à la question sur l’école, ou accompagnant trouvé pour le rendez-vous ou le dossier.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:ecole-de-mon-enfant', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:ecole-de-mon-enfant', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:ecole-de-mon-enfant', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:ecole-de-mon-enfant', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('jeunesse:ecole-de-mon-enfant:solution', 'jeunesse:ecole-de-mon-enfant', 'education', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#01', 'jeunesse:ecole-de-mon-enfant', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#02', 'jeunesse:ecole-de-mon-enfant', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#03', 'jeunesse:ecole-de-mon-enfant', 1, 3, 'question', 'Poser : Quels jours pouvez-vous vous rendre à l’école (ou être joint) ?', '{"texte": "Quels jours pouvez-vous vous rendre à l’école (ou être joint) ?"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#04', 'jeunesse:ecole-de-mon-enfant', 2, 4, 'proposer_accompagnant', 'Proposer : Un accompagnant pour le rendez-vous ou le dossier avec l’école', '{"libelle": "Un accompagnant pour le rendez-vous ou le dossier avec l’école", "detail": "Il peut vous aider à préparer le rendez-vous, vous accompagner ou relire le dossier", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#05', 'jeunesse:ecole-de-mon-enfant', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'jeunesse:ecole-de-mon-enfant:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#06', 'jeunesse:ecole-de-mon-enfant', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#07', 'jeunesse:ecole-de-mon-enfant', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Réponse donnée à la question sur l’école, ou accompagnant trouvé pour le rendez-vous ou le dossier."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:ecole-de-mon-enfant#08', 'jeunesse:ecole-de-mon-enfant', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- jeunesse:sorties ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('jeunesse:sorties', 'jeunesse:sorties', 'jeunesse', 'education', 'Éducation · Sorties', 'Que le jeune soit inscrit à une sortie, ou que l’idée soit transmise au pôle.', 'Jeune inscrit, ou idée transmise et réponse donnée.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:sorties', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:sorties', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:sorties', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('jeunesse:sorties', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('jeunesse:sorties:solution', 'jeunesse:sorties', 'education', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#01', 'jeunesse:sorties', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#02', 'jeunesse:sorties', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#03', 'jeunesse:sorties', 2, 3, 'action_interne', 'Inscrire à une sortie (agenda des activités)', '{"genre": "action_maison", "libelle": "Inscrire à une sortie (agenda des activités)", "detail": "", "libelle_famille": "Nous nous en occupons : inscrire à une sortie (agenda des activités)", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#04', 'jeunesse:sorties', 2, 4, 'action_interne', 'Transmettre l’idée de sortie au pôle Éducation', '{"genre": "action_maison", "libelle": "Transmettre l’idée de sortie au pôle Éducation", "detail": "", "libelle_famille": "Nous nous en occupons : transmettre l’idée de sortie au pôle Éducation", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#05', 'jeunesse:sorties', 2, 5, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'jeunesse:sorties:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#06', 'jeunesse:sorties', 3, 6, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#07', 'jeunesse:sorties', 4, 7, 'clore', 'Clore avec solution', '{"critere": "Jeune inscrit, ou idée transmise et réponse donnée."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('jeunesse:sorties#08', 'jeunesse:sorties', 4, 8, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- projet:creer-mon-entreprise ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('projet:creer-mon-entreprise', 'projet:creer-mon-entreprise', 'projet', 'entrepreneuriat', 'Entrepreneuriat · Créer mon entreprise', 'Que le porteur soit relié à un réseau d’accompagnement gratuit et, si possible, à un entrepreneur de la famille.', 'Rendez-vous pris avec un réseau d’accompagnement, OU parrain de la famille désigné.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:creer-mon-entreprise', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:creer-mon-entreprise', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:creer-mon-entreprise', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:creer-mon-entreprise', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:creer-mon-entreprise', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('projet:creer-mon-entreprise:solution', 'projet:creer-mon-entreprise', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Le ou les services à contacter : Initiative France (prêt d’honneur), Adie (microcrédit), France Travail (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#01', 'projet:creer-mon-entreprise', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#02', 'projet:creer-mon-entreprise', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#03', 'projet:creer-mon-entreprise', 2, 3, 'demander_piece', 'Demander : Une description du projet (même une page)', '{"nature": "autre", "libelle": "Une description du projet (même une page)", "consigne": "Facultatif."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#04', 'projet:creer-mon-entreprise', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#05', 'projet:creer-mon-entreprise', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#06', 'projet:creer-mon-entreprise', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Immatriculer son entreprise : le guichet unique', '{"fiche": "fd-creation-entreprise"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#07', 'projet:creer-mon-entreprise', 3, 7, 'orienter', 'Orienter vers : Initiative France (prêt d’honneur)', '{"type_service": "initiative_france", "nom": "Initiative France (prêt d’honneur)", "quand": "Prêt à taux 0 sans garantie et parrainage pour créer ou reprendre"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#08', 'projet:creer-mon-entreprise', 3, 8, 'orienter', 'Orienter vers : Adie (microcrédit)', '{"type_service": "adie", "nom": "Adie (microcrédit)", "quand": "Créateur d’entreprise qui a besoin d’un petit financement"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#09', 'projet:creer-mon-entreprise', 3, 9, 'orienter', 'Orienter vers : Bpifrance Création', '{"type_service": "bpifrance_creation", "nom": "Bpifrance Création", "quand": "Guides gratuits pour créer, choisir un statut, financer"}'::jsonb, 'commun:orientation', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#10', 'projet:creer-mon-entreprise', 3, 10, 'orienter', 'Orienter vers : France Travail', '{"type_service": "france_travail", "nom": "France Travail", "quand": "Inscription, offres, ateliers"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#11', 'projet:creer-mon-entreprise', 3, 11, 'proposer_rdv', 'Proposer : Échange avec un entrepreneur de la famille', '{"libelle": "Échange avec un entrepreneur de la famille", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#12', 'projet:creer-mon-entreprise', 3, 12, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'projet:creer-mon-entreprise:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#13', 'projet:creer-mon-entreprise', 4, 13, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#14', 'projet:creer-mon-entreprise', 5, 14, 'clore', 'Clore avec solution', '{"critere": "Rendez-vous pris avec un réseau d’accompagnement, OU parrain de la famille désigné."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:creer-mon-entreprise#15', 'projet:creer-mon-entreprise', 5, 15, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- projet:choisir-un-statut ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('projet:choisir-un-statut', 'projet:choisir-un-statut', 'projet', 'entrepreneuriat', 'Entrepreneuriat · Choisir un statut', 'Que le porteur comprenne les pistes de statut et sache qui peut l’aider à choisir.', 'Orientation donnée et rendez-vous pris avec un réseau d’accompagnement.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:choisir-un-statut', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:choisir-un-statut', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:choisir-un-statut', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:choisir-un-statut', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:choisir-un-statut', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('projet:choisir-un-statut:solution', 'projet:choisir-un-statut', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Le ou les services à contacter : Initiative France (prêt d’honneur) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#01', 'projet:choisir-un-statut', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#02', 'projet:choisir-un-statut', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#03', 'projet:choisir-un-statut', 2, 3, 'demander_piece', 'Demander : Une description du projet', '{"nature": "autre", "libelle": "Une description du projet", "consigne": "Facultatif."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#04', 'projet:choisir-un-statut', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#05', 'projet:choisir-un-statut', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#06', 'projet:choisir-un-statut', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Immatriculer son entreprise : le guichet unique', '{"fiche": "fd-creation-entreprise"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#07', 'projet:choisir-un-statut', 3, 7, 'orienter', 'Orienter vers : Bpifrance Création', '{"type_service": "bpifrance_creation", "nom": "Bpifrance Création", "quand": "Guides gratuits pour créer, choisir un statut, financer"}'::jsonb, 'commun:orientation', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#08', 'projet:choisir-un-statut', 3, 8, 'orienter', 'Orienter vers : Initiative France (prêt d’honneur)', '{"type_service": "initiative_france", "nom": "Initiative France (prêt d’honneur)", "quand": "Prêt à taux 0 sans garantie et parrainage pour créer ou reprendre"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#09', 'projet:choisir-un-statut', 3, 9, 'proposer_rdv', 'Proposer : Échange avec un entrepreneur de la famille', '{"libelle": "Échange avec un entrepreneur de la famille", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#10', 'projet:choisir-un-statut', 3, 10, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'projet:choisir-un-statut:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#11', 'projet:choisir-un-statut', 4, 11, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#12', 'projet:choisir-un-statut', 5, 12, 'clore', 'Clore avec solution', '{"critere": "Orientation donnée et rendez-vous pris avec un réseau d’accompagnement."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:choisir-un-statut#13', 'projet:choisir-un-statut', 5, 13, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- projet:monter-un-dossier-de-financement ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('projet:monter-un-dossier-de-financement', 'projet:monter-un-dossier-de-financement', 'projet', 'entrepreneuriat', 'Entrepreneuriat · Monter un dossier de financement', 'Que le dossier soit présenté au bon financeur (prêt d’honneur, microcrédit…).', 'Dossier déposé auprès d’un financeur, OU rendez-vous pris.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:monter-un-dossier-de-financement', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:monter-un-dossier-de-financement', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:monter-un-dossier-de-financement', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:monter-un-dossier-de-financement', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('projet:monter-un-dossier-de-financement', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('projet:monter-un-dossier-de-financement:solution', 'projet:monter-un-dossier-de-financement', 'entrepreneuriat', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Le ou les services à contacter : Initiative France (prêt d’honneur), Adie (microcrédit) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#01', 'projet:monter-un-dossier-de-financement', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#02', 'projet:monter-un-dossier-de-financement', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#03', 'projet:monter-un-dossier-de-financement', 2, 3, 'demander_piece', 'Demander : Le prévisionnel ou le business plan', '{"nature": "autre", "libelle": "Le prévisionnel ou le business plan", "consigne": "Facultatif."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#04', 'projet:monter-un-dossier-de-financement', 2, 4, 'demander_piece', 'Demander : Les devis des achats prévus', '{"nature": "autre", "libelle": "Les devis des achats prévus", "consigne": "Facultatif."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#05', 'projet:monter-un-dossier-de-financement', 2, 5, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#06', 'projet:monter-un-dossier-de-financement', 2, 6, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#07', 'projet:monter-un-dossier-de-financement', 3, 7, 'orienter', 'Orienter vers : Initiative France (prêt d’honneur)', '{"type_service": "initiative_france", "nom": "Initiative France (prêt d’honneur)", "quand": "Prêt à taux 0 sans garantie et parrainage pour créer ou reprendre"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#08', 'projet:monter-un-dossier-de-financement', 3, 8, 'orienter', 'Orienter vers : Adie (microcrédit)', '{"type_service": "adie", "nom": "Adie (microcrédit)", "quand": "Créateur d’entreprise qui a besoin d’un petit financement"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#09', 'projet:monter-un-dossier-de-financement', 3, 9, 'orienter', 'Orienter vers : France Active', '{"type_service": "france_active", "nom": "France Active", "quand": "Projets solidaires : garanties et financements"}'::jsonb, 'commun:orientation', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#10', 'projet:monter-un-dossier-de-financement', 3, 10, 'proposer_rdv', 'Proposer : Relecture du dossier avec un membre de la famille', '{"libelle": "Relecture du dossier avec un membre de la famille", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#11', 'projet:monter-un-dossier-de-financement', 3, 11, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'projet:monter-un-dossier-de-financement:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#12', 'projet:monter-un-dossier-de-financement', 4, 12, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#13', 'projet:monter-un-dossier-de-financement', 5, 13, 'clore', 'Clore avec solution', '{"critere": "Dossier déposé auprès d’un financeur, OU rendez-vous pris."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('projet:monter-un-dossier-de-financement#14', 'projet:monter-un-dossier-de-financement', 5, 14, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- sante:hospitalisation ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('sante:hospitalisation', 'sante:hospitalisation', 'sante', 'solidarite', 'Solidarité · Hospitalisation', 'Que le besoin pratique (frais, retour à domicile, visites, garde, transport) soit couvert, d’abord par les services existants, puis par la maison en complément.', 'Le besoin pratique est couvert : retour organisé, frais expliqués, visite ou garde organisée ; la famille confirme.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:hospitalisation', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 24, 2, 'Santé : prise en charge sous 24 h, 2 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:hospitalisation', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 48, 24, 'Santé : première solution sous 48 h (proposition)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:hospitalisation', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:hospitalisation', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('sante:hospitalisation:solution', 'sante:hospitalisation', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Les frais d’une hospitalisation : le forfait journalier » ; « Transport pour un soin : demander la prescription au médecin » ; « Le point d’information des aînés près de chez soi » (liens officiels).
Le ou les services à contacter : Mission accompagnement santé de la CPAM (3646) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#01', 'sante:hospitalisation', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil-sante', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#02', 'sante:hospitalisation', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#03', 'sante:hospitalisation', 1, 3, 'question', 'Poser : Accord : acceptez-vous que la personne du pôle Solidarité qui suit votre demande lise vos réponses ? (aucun détail médical)', '{"texte": "Accord : acceptez-vous que la personne du pôle Solidarité qui suit votre demande lise vos réponses ? (aucun détail médical)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#04', 'sante:hospitalisation', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Les frais d’une hospitalisation : le forfait journalier', '{"fiche": "fd-forfait-hospitalier"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#05', 'sante:hospitalisation', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Transport pour un soin : demander la prescription au médecin', '{"fiche": "fd-transport-prescrit"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#06', 'sante:hospitalisation', 2, 6, 'envoyer_fiche', 'Envoyer la fiche : Le point d’information des aînés près de chez soi', '{"fiche": "fd-point-info-aines"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#07', 'sante:hospitalisation', 2, 7, 'orienter', 'Orienter vers : Service social de l’hôpital', '{"type_service": "service_social_hopital", "nom": "Service social de l’hôpital", "quand": "Frais, retour à domicile, aide pour un parent : le demander au service où la personne est soignée (pas de numéro général)"}'::jsonb, 'commun:orientation', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#08', 'sante:hospitalisation', 2, 8, 'orienter', 'Orienter vers : Mission accompagnement santé de la CPAM (3646)', '{"type_service": "mission_cpam", "nom": "Mission accompagnement santé de la CPAM (3646)", "quand": "Assuré perdu dans ses droits ou ses soins ; orientation par la maison SEULEMENT avec l’accord de la personne"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#09', 'sante:hospitalisation', 2, 9, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#10', 'sante:hospitalisation', 2, 10, 'proposer_accompagnant', 'Proposer : Un accompagnant pour une visite ou une présence', '{"libelle": "Un accompagnant pour une visite ou une présence", "detail": "En complément des services, jamais à la place des soignants", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#11', 'sante:hospitalisation', 2, 11, 'action_interne', 'Garde des enfants ou d’un parent : chercher un relais dans la famille', '{"genre": "action_maison", "libelle": "Garde des enfants ou d’un parent : chercher un relais dans la famille", "detail": "Réseau de la maison, avec l’accord de la famille", "libelle_famille": "Nous nous en occupons : garde des enfants ou d’un parent : chercher un relais dans la famille", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#12', 'sante:hospitalisation', 2, 12, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'sante:hospitalisation:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#13', 'sante:hospitalisation', 3, 13, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#14', 'sante:hospitalisation', 4, 14, 'clore', 'Clore avec solution', '{"critere": "Le besoin pratique est couvert : retour organisé, frais expliqués, visite ou garde organisée ; la famille confirme."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:hospitalisation#15', 'sante:hospitalisation', 4, 15, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- sante:maladie ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('sante:maladie', 'sante:maladie', 'sante', 'solidarite', 'Solidarité · Maladie', 'Que la personne soit aidée dans ses démarches pratiques (remboursements, transport, MDPH, aide à la maison) sans rien dire de sa maladie.', 'La démarche pratique est lancée (dossier MDPH envoyé, transport prescrit demandé, orientation CPAM acceptée) ou l’accompagnement est organisé ; la famille confirme.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:maladie', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 24, 2, 'Santé : prise en charge sous 24 h, 2 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:maladie', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 48, 24, 'Santé : première solution sous 48 h (proposition)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:maladie', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:maladie', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('sante:maladie:solution', 'sante:maladie', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Transport pour un soin : demander la prescription au médecin » ; « Faire une demande à la MDPH » ; « Se faire aider gratuitement en France Services » (liens officiels).
Le ou les services à contacter : Mission accompagnement santé de la CPAM (3646), MDPH du département de la personne, France Services, Point d’information des aînés (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#01', 'sante:maladie', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil-sante', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#02', 'sante:maladie', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#03', 'sante:maladie', 1, 3, 'question', 'Poser : Accord : acceptez-vous que la personne du pôle Solidarité qui suit votre demande lise vos réponses ? (aucun détail médical)', '{"texte": "Accord : acceptez-vous que la personne du pôle Solidarité qui suit votre demande lise vos réponses ? (aucun détail médical)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#04', 'sante:maladie', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Transport pour un soin : demander la prescription au médecin', '{"fiche": "fd-transport-prescrit"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#05', 'sante:maladie', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Faire une demande à la MDPH', '{"fiche": "fd-mdph"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#06', 'sante:maladie', 2, 6, 'envoyer_fiche', 'Envoyer la fiche : Se faire aider gratuitement en France Services', '{"fiche": "fd-france-services"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#07', 'sante:maladie', 2, 7, 'orienter', 'Orienter vers : Mission accompagnement santé de la CPAM (3646)', '{"type_service": "mission_cpam", "nom": "Mission accompagnement santé de la CPAM (3646)", "quand": "Assuré perdu dans ses droits ou ses soins ; orientation par la maison SEULEMENT avec l’accord de la personne"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#08', 'sante:maladie', 2, 8, 'orienter', 'Orienter vers : MDPH du département de la personne', '{"type_service": "mdph", "nom": "MDPH du département de la personne", "quand": "Demande liée au handicap (AAH, PCH, AEEH, CMI…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#09', 'sante:maladie', 2, 9, 'orienter', 'Orienter vers : France Services', '{"type_service": "france_services", "nom": "France Services", "quand": "Aide gratuite sur place pour une démarche en ligne (CAF, impôts, retraite, CPAM, ANTS, France Travail…)"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#10', 'sante:maladie', 2, 10, 'orienter', 'Orienter vers : Point d’information des aînés', '{"type_service": "point_info_aines", "nom": "Point d’information des aînés", "quand": "Rester à domicile, aides, répit des aidants"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#11', 'sante:maladie', 2, 11, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#12', 'sante:maladie', 2, 12, 'proposer_accompagnant', 'Proposer : Un accompagnant pour aller à un rendez-vous', '{"libelle": "Un accompagnant pour aller à un rendez-vous", "detail": "Seulement si le transport prescrit ou un service public ne couvre pas le besoin, ou en complément", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#13', 'sante:maladie', 2, 13, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'sante:maladie:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#14', 'sante:maladie', 3, 14, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#15', 'sante:maladie', 4, 15, 'clore', 'Clore avec solution', '{"critere": "La démarche pratique est lancée (dossier MDPH envoyé, transport prescrit demandé, orientation CPAM acceptée) ou l’accompagnement est organisé ; la famille confirme."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:maladie#16', 'sante:maladie', 4, 16, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- sante:deuil ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('sante:deuil', 'sante:deuil', 'sante', 'solidarite', 'Solidarité · Deuil', 'Que la famille ne soit pas seule les premiers jours : démarches listées, obsèques ou rapatriement organisés, solidarité de la maison proposée.', 'Obsèques ou rapatriement organisés, liste des démarches remise, point d’étape écrit envoyé à la famille.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:deuil', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 2, 1, 'Deuil : rappel de la famille sous 2 h, 1 h si urgent (M3 vise un rappel dans le quart d’heure par la permanence décès)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:deuil', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 24, 4, 'Deuil : démarches et solidarité organisées sous 24 h (M3 : première remise avant H+24)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:deuil', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:deuil', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('sante:deuil:solution', 'sante:deuil', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Déclarer un décès » ; « Délais pour les obsèques en France » ; « Rapatriement au Sénégal : le laissez-passer mortuaire du consulat » ; « Capital décès (salarié du privé) » ; « Demander une retraite de réversion » (liens officiels).
Le ou les services à contacter : Consulat général du Sénégal à Paris (rendez-vous en ligne) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#01', 'sante:deuil', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil-sante', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#02', 'sante:deuil', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#03', 'sante:deuil', 1, 3, 'question', 'Poser : Acceptez-vous que la maison annonce le décès aux membres ? (oui / non / plus tard)', '{"texte": "Acceptez-vous que la maison annonce le décès aux membres ? (oui / non / plus tard)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#04', 'sante:deuil', 1, 4, 'question', 'Poser : Nom du défunt et village, pour l’annonce (seulement si vous acceptez l’annonce)', '{"texte": "Nom du défunt et village, pour l’annonce (seulement si vous acceptez l’annonce)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#05', 'sante:deuil', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Déclarer un décès', '{"fiche": "fd-deces-declaration"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#06', 'sante:deuil', 2, 6, 'envoyer_fiche', 'Envoyer la fiche : Délais pour les obsèques en France', '{"fiche": "fd-inhumation-delais"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#07', 'sante:deuil', 2, 7, 'envoyer_fiche', 'Envoyer la fiche : Rapatriement au Sénégal : le laissez-passer mortuaire du consulat', '{"fiche": "fd-laissez-passer-mortuaire"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#08', 'sante:deuil', 2, 8, 'envoyer_fiche', 'Envoyer la fiche : Capital décès (salarié du privé)', '{"fiche": "fd-capital-deces"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#09', 'sante:deuil', 2, 9, 'envoyer_fiche', 'Envoyer la fiche : Demander une retraite de réversion', '{"fiche": "fd-reversion"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#10', 'sante:deuil', 2, 10, 'orienter', 'Orienter vers : Consulat général du Sénégal à Paris (rendez-vous en ligne)', '{"type_service": "consulat_sn", "nom": "Consulat général du Sénégal à Paris (rendez-vous en ligne)", "quand": "Carte d’identité, passeport, état civil sénégalais"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#11', 'sante:deuil', 2, 11, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#12', 'sante:deuil', 2, 12, 'proposer_rdv', 'Proposer : Appel de la personne qui suit le dossier', '{"libelle": "Appel de la personne qui suit le dossier", "detail": "Le jour même", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#13', 'sante:deuil', 2, 13, 'proposer_accompagnant', 'Proposer : Présence de la famille Diémé Kunda à la veillée', '{"libelle": "Présence de la famille Diémé Kunda à la veillée", "detail": "Selon ce que la famille souhaite", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#14', 'sante:deuil', 2, 14, 'action_interne', 'Proposer une cagnotte de recueillement', '{"genre": "action_maison", "libelle": "Proposer une cagnotte de recueillement", "detail": "Ouverture par le pôle Solidarité, selon les règles de la cagnotte", "libelle_famille": "Nous nous en occupons : proposer une cagnotte de recueillement", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#15', 'sante:deuil', 2, 15, 'action_interne', 'Annoncer le décès aux membres', '{"genre": "action_maison", "libelle": "Annoncer le décès aux membres", "detail": "Seulement après l’accord écrit de la famille", "libelle_famille": "Nous nous en occupons : annoncer le décès aux membres", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#16', 'sante:deuil', 2, 16, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'sante:deuil:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#17', 'sante:deuil', 3, 17, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#18', 'sante:deuil', 4, 18, 'clore', 'Clore avec solution', '{"critere": "Obsèques ou rapatriement organisés, liste des démarches remise, point d’étape écrit envoyé à la famille."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:deuil#19', 'sante:deuil', 4, 19, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- sante:besoin-de-presence ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('sante:besoin-de-presence', 'sante:besoin-de-presence', 'sante', 'solidarite', 'Solidarité · Besoin de présence', 'Que la personne ait une présence régulière, en activant d’abord les services existants (point info aînés, CCAS, APA) et la maison en complément.', 'Première visite ou premier appel fait, rythme convenu avec la famille, service public proposé.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:besoin-de-presence', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 24, 2, 'Santé : prise en charge sous 24 h, 2 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:besoin-de-presence', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 48, 24, 'Santé : première solution sous 48 h (proposition)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:besoin-de-presence', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:besoin-de-presence', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('sante:besoin-de-presence:solution', 'sante:besoin-de-presence', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Le point d’information des aînés près de chez soi » ; « Demander l’APA à domicile » ; « Trouver le CCAS de sa commune » ; « Inquiétude pour un adulte vulnérable : le 3133 » (liens officiels).
Le ou les services à contacter : Point d’information des aînés, CCAS de la commune, Pam francilien (transport adapté) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#01', 'sante:besoin-de-presence', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil-sante', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#02', 'sante:besoin-de-presence', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#03', 'sante:besoin-de-presence', 1, 3, 'question', 'Poser : La personne peut-elle sortir de chez elle ? Seule / avec de l’aide / non (sans dire pourquoi)', '{"texte": "La personne peut-elle sortir de chez elle ? Seule / avec de l’aide / non (sans dire pourquoi)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#04', 'sante:besoin-de-presence', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Le point d’information des aînés près de chez soi', '{"fiche": "fd-point-info-aines"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#05', 'sante:besoin-de-presence', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Demander l’APA à domicile', '{"fiche": "fd-apa"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#06', 'sante:besoin-de-presence', 2, 6, 'envoyer_fiche', 'Envoyer la fiche : Trouver le CCAS de sa commune', '{"fiche": "fd-ccas"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#07', 'sante:besoin-de-presence', 2, 7, 'envoyer_fiche', 'Envoyer la fiche : Inquiétude pour un adulte vulnérable : le 3133', '{"fiche": "fd-3133"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#08', 'sante:besoin-de-presence', 2, 8, 'orienter', 'Orienter vers : Point d’information des aînés', '{"type_service": "point_info_aines", "nom": "Point d’information des aînés", "quand": "Rester à domicile, aides, répit des aidants"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#09', 'sante:besoin-de-presence', 2, 9, 'orienter', 'Orienter vers : CCAS de la commune', '{"type_service": "ccas", "nom": "CCAS de la commune", "quand": "Difficultés financières, aide d’urgence, aide pour un dossier APA"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#10', 'sante:besoin-de-presence', 2, 10, 'orienter', 'Orienter vers : Pam francilien (transport adapté)', '{"type_service": "pam", "nom": "Pam francilien (transport adapté)", "quand": "Trajet hors soins pour une personne handicapée éligible"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#11', 'sante:besoin-de-presence', 2, 11, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#12', 'sante:besoin-de-presence', 2, 12, 'proposer_accompagnant', 'Proposer : Un accompagnant pour une visite ou un appel régulier', '{"libelle": "Un accompagnant pour une visite ou un appel régulier", "detail": "Dans la langue souhaitée", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#13', 'sante:besoin-de-presence', 2, 13, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'sante:besoin-de-presence:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#14', 'sante:besoin-de-presence', 3, 14, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#15', 'sante:besoin-de-presence', 4, 15, 'clore', 'Clore avec solution', '{"critere": "Première visite ou premier appel fait, rythme convenu avec la famille, service public proposé."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:besoin-de-presence#16', 'sante:besoin-de-presence', 4, 16, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- sante:visite-a-un-parent ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('sante:visite-a-un-parent', 'sante:visite-a-un-parent', 'sante', 'solidarite', 'Solidarité · Visite à un parent', 'Que la visite ait lieu et que la famille ait des nouvelles si elle le souhaite.', 'Visite faite ; nouvelles données à la famille si elle l’a demandé.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:visite-a-un-parent', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 24, 2, 'Santé : prise en charge sous 24 h, 2 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:visite-a-un-parent', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 48, 24, 'Santé : première solution sous 48 h (proposition)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:visite-a-un-parent', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('sante:visite-a-un-parent', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('sante:visite-a-un-parent:solution', 'sante:visite-a-un-parent', 'solidarite', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans les fiches « Le point d’information des aînés près de chez soi » ; « Inquiétude pour un adulte vulnérable : le 3133 » (liens officiels).
Le ou les services à contacter : Point d’information des aînés (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#01', 'sante:visite-a-un-parent', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil-sante', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#02', 'sante:visite-a-un-parent', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#03', 'sante:visite-a-un-parent', 1, 3, 'question', 'Poser : Quel jour et quelle heure conviennent à votre parent ?', '{"texte": "Quel jour et quelle heure conviennent à votre parent ?"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#04', 'sante:visite-a-un-parent', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Le point d’information des aînés près de chez soi', '{"fiche": "fd-point-info-aines"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#05', 'sante:visite-a-un-parent', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Inquiétude pour un adulte vulnérable : le 3133', '{"fiche": "fd-3133"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#06', 'sante:visite-a-un-parent', 2, 6, 'orienter', 'Orienter vers : Point d’information des aînés', '{"type_service": "point_info_aines", "nom": "Point d’information des aînés", "quand": "Rester à domicile, aides, répit des aidants"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#07', 'sante:visite-a-un-parent', 2, 7, 'action_interne', 'Nous appelons nous-mêmes le service pour la famille (avec son accord)', '{"genre": "appeler_organisme", "libelle": "Appeler le service pour la famille", "libelle_famille": "Nous appelons le service pour vous", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#08', 'sante:visite-a-un-parent', 2, 8, 'proposer_accompagnant', 'Proposer : Un accompagnant rend visite à votre parent', '{"libelle": "Un accompagnant rend visite à votre parent", "detail": "Avec l’accord de votre parent", "delai_heures": 72, "delai_urgent_heures": 24}'::jsonb, 'commun:accompagnant', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#09', 'sante:visite-a-un-parent', 2, 9, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'sante:visite-a-un-parent:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#10', 'sante:visite-a-un-parent', 3, 10, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#11', 'sante:visite-a-un-parent', 4, 11, 'clore', 'Clore avec solution', '{"critere": "Visite faite ; nouvelles données à la famille si elle l’a demandé."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('sante:visite-a-un-parent#12', 'sante:visite-a-un-parent', 4, 12, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- village:sejour-au-pays ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('village:sejour-au-pays', 'village:sejour-au-pays', 'village', 'village', 'Village · Séjour au pays', 'Que la famille parte avec les bonnes informations et que le village soit prévenu si elle le souhaite.', 'Informations envoyées et village prévenu si demandé.', 'aucun', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:sejour-au-pays', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:sejour-au-pays', 2, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:sejour-au-pays', 3, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:sejour-au-pays', 4, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('village:sejour-au-pays:solution', 'village:sejour-au-pays', 'village', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Les démarches à faire vous-même sont expliquées dans la fiche « Passeport sénégalais au consulat de Paris » (liens officiels).
Le ou les services à contacter : Consulat général du Sénégal à Paris (rendez-vous en ligne) (coordonnées dans votre liste).
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#01', 'village:sejour-au-pays', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#02', 'village:sejour-au-pays', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#03', 'village:sejour-au-pays', 2, 3, 'envoyer_fiche', 'Envoyer la fiche : Partir au Sénégal : formalités, santé, sécurité', '{"fiche": "fd-sejour-senegal"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#04', 'village:sejour-au-pays', 2, 4, 'envoyer_fiche', 'Envoyer la fiche : Mineur qui voyage sans ses parents : l’autorisation de sortie du territoire', '{"fiche": "fd-ast-mineur"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#05', 'village:sejour-au-pays', 2, 5, 'envoyer_fiche', 'Envoyer la fiche : Passeport sénégalais au consulat de Paris', '{"fiche": "fd-passeport-sn"}'::jsonb, 'commun:fiche', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#06', 'village:sejour-au-pays', 2, 6, 'orienter', 'Orienter vers : Consulat général du Sénégal à Paris (rendez-vous en ligne)', '{"type_service": "consulat_sn", "nom": "Consulat général du Sénégal à Paris (rendez-vous en ligne)", "quand": "Carte d’identité, passeport, état civil sénégalais"}'::jsonb, 'commun:orientation', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#07', 'village:sejour-au-pays', 2, 7, 'action_interne', 'Prévenir la famille au village', '{"genre": "action_maison", "libelle": "Prévenir la famille au village", "detail": "Avec l’accord de la famille", "libelle_famille": "Nous nous en occupons : prévenir la famille au village", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:interne', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#08', 'village:sejour-au-pays', 2, 8, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'village:sejour-au-pays:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#09', 'village:sejour-au-pays', 3, 9, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#10', 'village:sejour-au-pays', 4, 10, 'clore', 'Clore avec solution', '{"critere": "Informations envoyées et village prévenu si demandé."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:sejour-au-pays#11', 'village:sejour-au-pays', 4, 11, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- village:projet-au-village ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('village:projet-au-village', 'village:projet-au-village', 'village', 'village', 'Village · Projet au village', 'Que le pôle Village étudie le projet et dise comment l’organisation peut s’y associer.', 'Réponse écrite du pôle Village (oui, non, à quelles conditions).', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:projet-au-village', 1, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:projet-au-village', 2, 'pieces', 'Demander les pièces utiles (et seulement celles-là)', 'Les documents que la maison vous demande', 'famille', 168, 48, 'La famille envoie ; rappel à J+7 (proposition M4) ; chaque pièce vérifiée sous 48 h')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:projet-au-village', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:projet-au-village', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('village:projet-au-village', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('village:projet-au-village:solution', 'village:projet-au-village', 'village', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Si un document vous est demandé, envoyez-le depuis votre espace (jamais par WhatsApp), numéros masqués.
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#01', 'village:projet-au-village', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#02', 'village:projet-au-village', 1, 2, 'message', 'Rappeler ce que la famille a déjà dit (au lieu de redemander)', '{}'::jsonb, 'commun:deja-dit', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#03', 'village:projet-au-village', 2, 3, 'demander_piece', 'Demander : Description du projet et devis', '{"nature": "autre", "libelle": "Description du projet et devis", "consigne": "Facultatif."}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#04', 'village:projet-au-village', 2, 4, 'message', 'Accuser réception des pièces reçues', '{}'::jsonb, 'commun:pieces-recues', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#05', 'village:projet-au-village', 2, 5, 'message', 'Demander de refaire une pièce', '{}'::jsonb, 'commun:piece-a-refaire', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#06', 'village:projet-au-village', 3, 6, 'envoyer_fiche', 'Envoyer la fiche : Financer un projet au village (associations issues des migrations)', '{"fiche": "fd-projet-village"}'::jsonb, 'commun:fiche', false, 'a_valider')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#07', 'village:projet-au-village', 3, 7, 'proposer_rdv', 'Proposer : Rendez-vous avec le pôle Village', '{"libelle": "Rendez-vous avec le pôle Village", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#08', 'village:projet-au-village', 3, 8, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'village:projet-au-village:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#09', 'village:projet-au-village', 4, 9, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#10', 'village:projet-au-village', 5, 10, 'clore', 'Clore avec solution', '{"critere": "Réponse écrite du pôle Village (oui, non, à quelles conditions)."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('village:projet-au-village#11', 'village:projet-au-village', 5, 11, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- ---- commun:message-libre ----
insert into parcours (cle, guide_cle, service_id, pole_id, libelle, objectif, critere_cloture, pieces_mode, alerte)
values ('commun:message-libre', null, null, 'communication', 'Message libre (hors demande)', 'Comprendre ce que la personne demande, le ranger dans le bon motif et le bon pôle, puis suivre le parcours de ce motif.', 'Message rangé dans un motif (la demande suit alors ce parcours), OU réponse donnée directement.', 'discret', null)
on conflict (cle) do update set guide_cle = excluded.guide_cle, service_id = excluded.service_id, pole_id = excluded.pole_id, libelle = excluded.libelle, objectif = excluded.objectif, critere_cloture = excluded.critere_cloture, pieces_mode = excluded.pieces_mode, alerte = excluded.alerte, maj_le = now() where parcours.statut = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('commun:message-libre', 1, 'tri', 'Trier le message : catégorie, puis motif', 'Nous lisons votre message', 'equipe', 48, 4, 'Tri sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('commun:message-libre', 2, 'accueil', 'Accuser réception, prendre en charge, poser seulement les questions qui manquent', 'Votre demande est prise en charge', 'equipe', 48, 4, 'Prise en charge sous 48 h ouvrées, 4 h si urgent (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('commun:message-libre', 3, 'solution', 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison', 'Ce que nous vous proposons', 'equipe', 72, 24, 'Première solution sous 72 h après la prise en charge (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('commun:message-libre', 4, 'suivi', 'Vérifier que les démarches avancent', 'Où en êtes-vous ?', 'famille', 120, 48, 'Rappel à la famille à J+5 sans nouvelles (proposition B3)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into parcours_etapes (parcours_cle, ordre, code, titre_equipe, titre_famille, attendu_de, delai_heures, delai_urgent_heures, delai_note) values ('commun:message-libre', 5, 'cloture', 'Clore avec la solution apportée', 'Votre demande est réglée', 'equipe', 72, 24, 'Clôture sous 72 h une fois la solution apportée ; sans nouvelles de la famille : proposer la clôture (B3 : J+21)')
on conflict (parcours_cle, ordre) do update set code = excluded.code, titre_equipe = excluded.titre_equipe, titre_famille = excluded.titre_famille, attendu_de = excluded.attendu_de, delai_heures = excluded.delai_heures, delai_urgent_heures = excluded.delai_urgent_heures, delai_note = excluded.delai_note
  where (select p.statut from parcours p where p.cle = parcours_etapes.parcours_cle) = 'propose';
insert into modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, verifie_le, prochaine_revue) values ('commun:message-libre:solution', 'commun:message-libre', 'communication', 'solution', 'Réponse préparée du motif', 'Bonjour {prenom},
Voici ce que nous vous proposons pour votre demande « {motif} ».
Ce que nous faisons de notre côté :
{interne}
Tout est rangé dans votre liste « Ce que vous devez faire » :
{taches}
Je reste votre contact : {accompagnant}.', '2026-12-27', '2027-12-27')
on conflict (cle) do update set texte = excluded.texte, pole_id = excluded.pole_id where modeles_reponse.statut = 'propose';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#01', 'commun:message-libre', 1, 1, 'message', 'Envoyer l’accusé de réception', '{}'::jsonb, 'commun:accueil', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#02', 'commun:message-libre', 1, 2, 'message', 'Catégorie « Question simple » : répondre directement', '{"categorie": "question_simple"}'::jsonb, 'libre:reponse-simple', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#03', 'commun:message-libre', 1, 3, 'message', 'Catégorie « Besoin d’aide » : demander une précision puis ranger dans un motif', '{"categorie": "besoin_aide"}'::jsonb, 'libre:precision', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#04', 'commun:message-libre', 1, 4, 'message', 'Catégorie « Hors du champ de la maison » : orienter vers le bon service', '{"categorie": "hors_champ"}'::jsonb, 'libre:hors-champ', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#05', 'commun:message-libre', 1, 5, 'message', 'Catégorie « Information, remerciement, nouvelle » : remercier et clore', '{"categorie": "information"}'::jsonb, 'libre:merci', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#06', 'commun:message-libre', 1, 6, 'ranger_motif', 'Ranger dans un motif du même service (la demande suit ensuite ce parcours)', '{}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#07', 'commun:message-libre', 2, 7, 'question', 'Poser : Pour être sûrs de bien vous aider : votre message concerne-t-il … ? (le pôle propose 2 ou 3 motifs)', '{"texte": "Pour être sûrs de bien vous aider : votre message concerne-t-il … ? (le pôle propose 2 ou 3 motifs)"}'::jsonb, null, true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#08', 'commun:message-libre', 3, 8, 'proposer_rdv', 'Proposer : Rendez-vous téléphonique pour en parler', '{"libelle": "Rendez-vous téléphonique pour en parler", "detail": "", "delai_heures": 48, "delai_urgent_heures": 4}'::jsonb, 'commun:rdv', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#09', 'commun:message-libre', 3, 9, 'message', 'Envoyer la réponse préparée du motif', '{}'::jsonb, 'commun:message-libre:solution', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#10', 'commun:message-libre', 4, 10, 'message', 'Relancer la famille (poliment)', '{}'::jsonb, 'commun:relance', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#11', 'commun:message-libre', 5, 11, 'clore', 'Clore avec solution', '{"critere": "Message rangé dans un motif (la demande suit alors ce parcours), OU réponse donnée directement."}'::jsonb, 'commun:cloture', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';
insert into actions_types (cle, parcours_cle, etape_ordre, ordre, type, libelle, payload, modele_cle, actif, statut) values ('commun:message-libre#12', 'commun:message-libre', 5, 12, 'message', 'Clore sans nouvelles (message poli)', '{}'::jsonb, 'commun:sans-nouvelles', true, 'propose')
on conflict (cle) do update set etape_ordre = excluded.etape_ordre, ordre = excluded.ordre, type = excluded.type, libelle = excluded.libelle, payload = excluded.payload, modele_cle = excluded.modele_cle, actif = excluded.actif, statut = excluded.statut where actions_types.statut <> 'valide';

-- =====================================================================
-- 6. FONCTIONS (RPC) — SANS IA
-- =====================================================================

-- Parcours d’une demande : celui choisi (demande_parcours), sinon celui du guide de son motif, sinon « message libre ».
create or replace function public._parcours_de_demande(d uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select dp.parcours_cle from demande_parcours dp where dp.demande_id = d),
    (select p.cle from demandes x join guides g on g.service_id = x.service_id and g.motif = x.motif
                                  join parcours p on p.guide_cle = g.cle and p.actif
      where x.id = d limit 1),
    'commun:message-libre');
$$;

-- Délai cible d’une étape (urgence = délai plus court).
create or replace function public._delai_etape(p_parcours text, p_ordre smallint, p_urgente boolean)
returns interval language sql stable security definer set search_path = public as $$
  select make_interval(hours => coalesce((select case when coalesce(p_urgente, false) then e.delai_urgent_heures else e.delai_heures end
                                            from parcours_etapes e where e.parcours_cle = p_parcours and e.ordre = p_ordre), 48));
$$;

-- Crée la ligne de suivi d’une demande si elle n’existe pas (échéance comptée depuis l’envoi de la demande).
create or replace function public._initialiser_parcours(d uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x demandes; v_cle text;
begin
  select * into x from demandes where id = d;
  if x.id is null or exists(select 1 from demande_parcours where demande_id = d) then return; end if;
  v_cle := _parcours_de_demande(d);
  insert into demande_parcours (demande_id, parcours_cle, etape_ordre, attendu_de, echeance_le)
  values (d, v_cle, 1, coalesce((select attendu_de from parcours_etapes where parcours_cle = v_cle and ordre = 1), 'equipe'),
          x.created_at + _delai_etape(v_cle, 1::smallint, x.urgente))
  on conflict (demande_id) do nothing;
end $$;

-- Services de l’annuaire RÉELLEMENT disponibles pour la personne : type demandé par le parcours, actifs,
-- national, ou régional/départemental couvrant son département, ou établissement (au choix de l’équipe).
create or replace function public.services_disponibles(p_demande uuid, p_type text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cle text; v_dep text;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  v_cle := _parcours_de_demande(p_demande);
  v_dep := _departement_demande(p_demande);
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id, 'code', s.code, 'type', s.type, 'nom', s.nom, 'portee', s.portee, 'telephone', s.telephone,
            'telephone_note', s.telephone_note, 'email', s.email, 'site', s.site, 'adresse', s.adresse, 'horaires', s.horaires,
            'pour_qui', s.pour_qui, 'a_apporter', s.a_apporter, 'limites', s.limites, 'statut', s.statut,
            'verifie_le', s.verifie_le, 'source_url', s.source_url, 'source_date', s.source_date,
            'pres_de_la_personne', v_dep is not null and v_dep = any(s.departements))
          order by (v_dep = any(s.departements)) desc nulls last, s.portee, s.nom), '[]'::jsonb)
     from services_exterieurs s
    where s.actif
      and (p_type is null and s.type in (select a.payload->>'type_service' from actions_types a
                                          where a.parcours_cle = v_cle and a.type = 'orienter' and a.actif)
           or s.type = p_type)
      and (s.portee = 'national' and (cardinality(s.departements) = 0 or v_dep = any(s.departements) or v_dep is null)
        or s.portee = 'regional' and (cardinality(s.departements) = 0 or v_dep is null or v_dep = any(s.departements))
        or s.portee in ('departemental','communal') and v_dep = any(s.departements)
        or s.portee = 'etablissement'));
end $$;

-- Gabarit : remplace {cle} par la valeur de la demande (vide si inconnue). Un champ absent des valeurs reste
-- entre accolades, et appliquer_actions() refuse d’envoyer tant qu’il en reste.
create or replace function public._remplir(p_texte text, p_valeurs jsonb)
returns text language plpgsql immutable set search_path = public as $$
declare r record; t text := coalesce(p_texte, '');
begin
  for r in select key, value from jsonb_each_text(coalesce(p_valeurs, '{}'::jsonb)) loop
    t := replace(t, '{' || r.key || '}', coalesce(btrim(r.value), ''));
  end loop;
  t := regexp_replace(t, ' +([,.])', '\1', 'g');
  t := regexp_replace(t, E'\n{3,}', E'\n\n', 'g');
  return btrim(t);
end $$;

-- Valeurs de la demande utilisables dans les modèles (rien ne sort de la base).
create or replace function public._valeurs_demande(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d demandes; v_cle text; g guides; vp boolean;
begin
  select * into d from demandes where id = p_demande;
  v_cle := _parcours_de_demande(p_demande);
  select gg.* into g from parcours p join guides gg on gg.cle = p.guide_cle where p.cle = v_cle;
  vp := voit_pieces(p_demande);
  return jsonb_build_object(
    'prenom', (select nullif(btrim(pr.prenom), '') from profils pr where pr.id = d.auteur_id),
    'motif', coalesce(d.motif, d.objet),
    'accompagnant', (select coalesce(nullif(btrim(pr.prenom), ''), nom_affiche(auth.uid())) from profils pr where pr.id = auth.uid()),
    'reponses', (select string_agg('- ' || coalesce(qq.q->>'label', e.key) || ' : ' ||
                         case when jsonb_typeof(e.value) = 'array' then (select string_agg(x, ', ') from jsonb_array_elements_text(e.value) x)
                              else e.value #>> '{}' end, E'\n')
                   from jsonb_each(case when jsonb_typeof(d.reponses) = 'object' then d.reponses else '{}'::jsonb end) e
                   left join lateral (select q from jsonb_array_elements(coalesce(g.questions, '[]'::jsonb)) q where q->>'id' = e.key limit 1) qq on true),
    'questions', (select string_agg('- ' || (a.payload->>'texte'), E'\n' order by a.ordre)
                   from actions_types a where a.parcours_cle = v_cle and a.actif and a.type = 'question'),
    'pieces_recues', case when vp then (select string_agg('- ' || coalesce(x.libelle, x.nature), E'\n')
                   from demande_pieces x where x.demande_id = p_demande and x.etat in ('recue','acceptee'))
                   else (select case when count(*) > 0 then count(*) || ' document(s) reçu(s)' end from demande_pieces x
                          where x.demande_id = p_demande and x.etat in ('recue','acceptee')) end,
    'pieces_manquantes', (select string_agg('- ' || coalesce(x.libelle, x.nature), E'\n')
                   from demande_pieces x where x.demande_id = p_demande and x.etat in ('demandee','a_refaire')),
    'taches', (select string_agg('- ' || t.libelle, E'\n' order by t.ordre)
                   from taches_famille t where t.demande_id = p_demande and t.faite_le is null and t.annulee_le is null),
    'interne', (select string_agg('- ' || t.libelle_famille, E'\n' order by t.cree_le)
                   from taches_internes t where t.demande_id = p_demande and t.statut = 'a_faire' and t.libelle_famille is not null),
    'solution', (select p.critere_cloture from parcours p where p.cle = v_cle));
end $$;

-- Réponses types préremplies pour le panneau « Prochaine étape ». Le membre du pôle choisit, ajuste, confirme.
create or replace function public.reponses_preparees(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cle text; v_etape smallint; vals jsonb; v_services jsonb;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  v_cle := _parcours_de_demande(p_demande);
  v_etape := coalesce((select dp.etape_ordre from demande_parcours dp where dp.demande_id = p_demande), 1);
  vals := _valeurs_demande(p_demande);
  v_services := services_disponibles(p_demande);
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'action', a.cle, 'type', a.type, 'etape', a.etape_ordre, 'libelle', a.libelle, 'modele', m.cle, 'titre', m.titre,
            'courante', a.etape_ordre = v_etape,
            'services', case when a.type = 'orienter' then (select coalesce(jsonb_agg(s), '[]'::jsonb) from jsonb_array_elements(v_services) s
                                                              where s->>'type' = a.payload->>'type_service') end,
            'texte', _remplir(m.texte, vals || jsonb_build_object(
                       'fiche', (select f.titre from fiches_demarches f where f.cle = a.payload->>'fiche'),
                       'service', coalesce(sv->>'nom', a.payload->>'nom'),
                       'service_contact', concat_ws(' · ', 'Tél. ' || nullif(sv->>'telephone', ''), sv->>'site', sv->>'adresse', sv->>'horaires'),
                       'service_a_apporter', (select string_agg(x, ' ; ') from jsonb_array_elements_text(coalesce(sv->'a_apporter', '[]'::jsonb)) x),
                       'rdv', concat_ws(' — ', a.payload->>'libelle', nullif(a.payload->>'detail', '')),
                       'categorie', a.payload->>'categorie')
                       || case when a.type = 'action_interne' then jsonb_build_object('interne', a.payload->>'libelle_famille') else '{}'::jsonb end))
          order by (a.etape_ordre = v_etape) desc, a.etape_ordre, a.ordre), '[]'::jsonb)
     from actions_types a
     join modeles_reponse m on m.cle = a.modele_cle and m.actif
     left join lateral (select s from jsonb_array_elements(v_services) s where s->>'type' = a.payload->>'type_service'
                         order by (s->>'pres_de_la_personne')::boolean desc limit 1) ss(sv) on true
    where a.parcours_cle = v_cle and a.actif);
end $$;

-- Tout ce dont le panneau « Prochaine étape » a besoin, en un appel.
create or replace function public.prochaine_etape(p_demande uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d demandes; v_cle text; dp demande_parcours;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  perform _initialiser_parcours(p_demande);
  select * into d from demandes where id = p_demande;
  select * into dp from demande_parcours where demande_id = p_demande;
  v_cle := dp.parcours_cle;
  return jsonb_build_object(
    'demande_id', d.id, 'numero', d.numero, 'statut', d.statut, 'urgente', coalesce(d.urgente, false), 'sante', coalesce(d.sante, false),
    'referent_id', d.referent_id, 'guide_pieces', (select g.pieces from parcours p join guides g on g.cle = p.guide_cle where p.cle = v_cle),
    'peut_ajuster', dirige_le_pole(d.pole_id) or d.referent_id = auth.uid(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', nom_affiche(m.profil_id), 'fonction', m.fonction)
                        order by (m.profil_id = auth.uid()) desc, nom_affiche(m.profil_id)), '[]'::jsonb)
                 from pole_membres m where m.pole_id = d.pole_id and m.fonction <> 'jeune_releve'
                  and (not coalesce(d.sante, false) or m.fonction in ('responsable','adjoint') or m.profil_id = d.referent_id)),
    'parcours', (select jsonb_build_object('cle', p.cle, 'libelle', p.libelle, 'objectif', p.objectif, 'critere_cloture', p.critere_cloture,
                        'pieces_mode', p.pieces_mode, 'alerte', p.alerte, 'statut', p.statut) from parcours p where p.cle = v_cle),
    'etape_courante', dp.etape_ordre, 'attendu_de', dp.attendu_de, 'echeance_le', dp.echeance_le,
    'en_retard', dp.echeance_le < now(), 'relances', dp.relances, 'remontee_le', dp.remontee_le,
    'etapes', (select coalesce(jsonb_agg(jsonb_build_object('ordre', e.ordre, 'code', e.code, 'titre', e.titre_equipe, 'attendu_de', e.attendu_de,
                        'delai_heures', e.delai_heures, 'delai_urgent_heures', e.delai_urgent_heures, 'note', e.delai_note) order by e.ordre), '[]'::jsonb)
                 from parcours_etapes e where e.parcours_cle = v_cle),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'etape', a.etape_ordre, 'type', a.type, 'libelle', a.libelle,
                        'payload', a.payload, 'modele', a.modele_cle, 'actif', a.actif, 'statut', a.statut) order by a.etape_ordre, a.ordre), '[]'::jsonb)
                 from actions_types a where a.parcours_cle = v_cle and a.statut <> 'archive'),
    'reponses_preparees', reponses_preparees(p_demande),
    'services', services_disponibles(p_demande),
    'fiches', (select coalesce(jsonb_agg(jsonb_build_object('cle', f.cle, 'titre', f.titre, 'etapes', f.etapes, 'a_garder', f.a_garder,
                        'lien', f.lien_officiel, 'source', f.source_titre, 'source_date', f.source_date, 'consultee_le', f.consultee_le,
                        'prochaine_revue', f.prochaine_revue, 'actif', f.actif, 'statut', f.statut)), '[]'::jsonb)
                 from fiches_demarches f where f.cle in (select a.payload->>'fiche' from actions_types a where a.parcours_cle = v_cle and a.type = 'envoyer_fiche')),
    'taches_famille', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'type', t.type, 'libelle', t.libelle, 'detail', t.detail, 'lien', t.lien,
                        'faite_le', t.faite_le, 'action_cle', t.action_cle, 'piece_id', t.piece_id) order by t.ordre, t.cree_le), '[]'::jsonb)
                 from taches_famille t where t.demande_id = p_demande and t.annulee_le is null),
    'taches_internes', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'genre', t.genre, 'libelle', t.libelle, 'libelle_famille', t.libelle_famille,
                        'responsable_id', t.responsable_id, 'responsable', nom_affiche(t.responsable_id), 'note', t.note, 'fait_le', t.fait_le,
                        'echeance', t.echeance, 'en_retard', t.statut = 'a_faire' and t.echeance < now(), 'statut', t.statut, 'resultat', t.resultat) order by t.echeance), '[]'::jsonb)
                 from taches_internes t where t.demande_id = p_demande and t.statut <> 'annule'),
    -- « Déjà tenté pour cette personne », toutes demandes que l’on a le droit de traiter
    'deja_tente', (select coalesce(jsonb_agg(jsonb_build_object('le', t.fait_le, 'genre', t.genre, 'service', s.nom, 'resultat', t.resultat) order by t.fait_le desc), '[]'::jsonb)
                 from taches_internes t join demandes x on x.id = t.demande_id left join services_exterieurs s on s.id = t.service_id
                where t.statut = 'fait' and x.beneficiaire_id is not distinct from d.beneficiaire_id
                  and (d.beneficiaire_id is not null or x.id = d.id)
                  and peut_repondre_demande(x.id)),
    'actions_deja_faites', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null),
    'pieces', case when voit_pieces(p_demande) then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'libelle', x.libelle,
                        'nature', x.nature, 'etat', x.etat)), '[]'::jsonb) from demande_pieces x where x.demande_id = p_demande) end,
    'nb_pieces', (select count(*) from demande_pieces x where x.demande_id = p_demande),
    'questions_deja_repondues', (select coalesce(jsonb_agg(k), '[]'::jsonb)
                 from jsonb_object_keys(case when jsonb_typeof(d.reponses) = 'object' then d.reponses else '{}'::jsonb end) k));
end $$;

-- Responsable valable pour une tâche interne : la personne elle-même, ou un membre du pôle (hors jeune relève).
create or replace function public._responsable_valable(p_demande uuid, p_profil uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_profil = auth.uid() or exists(select 1 from demandes x join pole_membres m on m.pole_id = x.pole_id
     where x.id = p_demande and m.profil_id = p_profil and m.fonction <> 'jeune_releve'
       and (not coalesce(x.sante, false) or m.fonction in ('responsable','adjoint') or x.referent_id = p_profil));
$$;

-- Crée une tâche interne (utilisée par appliquer_actions et par l’écran « + Tâche interne »).
create or replace function public._creer_tache_interne(p_demande uuid, p_action text, p_genre text, p_libelle text, p_libelle_famille text,
                                                       p_service uuid, p_responsable uuid, p_echeance timestamptz, p_accord boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; d demandes;
begin
  select * into d from demandes where id = p_demande;
  p_responsable := coalesce(p_responsable, auth.uid());
  if not _responsable_valable(p_demande, p_responsable) then raise exception 'Le responsable doit être membre du pôle qui suit la demande.'; end if;
  if p_genre = 'appeler_organisme' and not coalesce(p_accord, false) then
    raise exception 'Notez d’abord l’accord de la personne pour que la maison appelle en son nom.';
  end if;
  insert into taches_internes (demande_id, action_cle, genre, libelle, libelle_famille, service_id, responsable_id, echeance, accord_personne)
  values (p_demande, p_action, p_genre, left(p_libelle, 300), left(p_libelle_famille, 300), p_service, p_responsable,
          coalesce(p_echeance, now() + interval '48 hours'), coalesce(p_accord, false))
  returning id into v;
  if p_responsable is distinct from auth.uid() then
    perform _notifier_equipe(array[p_responsable], d, 'tache.interne', 'Une tâche vous est confiée',
      case when d.sante then null else left(p_libelle, 140) end, 'tache-interne:' || v, 1::smallint, coalesce(d.sante, false));
  end if;
  return v;
end $$;

-- « Confirmer et envoyer » : le SEUL chemin qui écrit à la famille. Toujours déclenché par le clic d’un membre du pôle.
--  p_services : services de l’annuaire choisis pour les actions « Orienter vers » ;
--  p_internes : [{"action": cle, "responsable_id": uuid, "echeance": timestamptz, "service_id": uuid, "accord": bool}] pour ajuster les tâches internes.
create or replace function public.appliquer_actions(p_demande uuid, p_actions text[], p_message text,
                                                    p_taches jsonb default '[]'::jsonb, p_etape smallint default null,
                                                    p_services uuid[] default '{}'::uuid[], p_internes jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d demandes; v_cle text; a actions_types; f fiches_demarches; s services_exterieurs; k text; t jsonb; o jsonb;
        v_piece uuid; v_msg uuid; v_ordre smallint; n_t int := 0; n_p int := 0; n_i int := 0; v_clore boolean := false;
        v_max smallint; v_next smallint; v_dispo jsonb; v_ids uuid[]; v_sid uuid; v_ech timestamptz; v_genre text; v_lib text; v_libf text;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  select * into d from demandes where id = p_demande for update;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  p_message := btrim(coalesce(p_message, ''));
  if char_length(p_message) < 10 then raise exception 'Relisez et écrivez le message à la famille avant d’envoyer.'; end if;
  if char_length(p_message) > 4000 then raise exception 'Message trop long (4 000 caractères au plus).'; end if;
  if p_message ~ '\{[a-z_]+\}' then raise exception 'Le message contient encore un champ à remplir entre accolades.'; end if;

  perform _initialiser_parcours(p_demande);
  v_cle := _parcours_de_demande(p_demande);
  v_dispo := services_disponibles(p_demande);
  select coalesce(max(ordre), 0) into v_ordre from taches_famille where demande_id = p_demande;

  foreach k in array coalesce(p_actions, '{}'::text[]) loop
    select * into a from actions_types where cle = k and parcours_cle = v_cle and actif;
    if a.cle is null then raise exception 'Action inconnue ou pas encore validée par le pôle : %', k; end if;
    select x into o from jsonb_array_elements(case when jsonb_typeof(p_internes) = 'array' then p_internes else '[]'::jsonb end) x
     where x->>'action' = k limit 1;
    v_ech := coalesce((o->>'echeance')::timestamptz,
                      now() + make_interval(hours => coalesce(case when d.urgente then (a.payload->>'delai_urgent_heures')::int
                                                                   else (a.payload->>'delai_heures')::int end, 48)));
    v_ordre := v_ordre + 1;
    if a.type = 'demander_piece' then
      if coalesce(d.sante, false) then raise exception 'Aucune pièce n’est demandée dans une demande Solidarité confidentielle.'; end if;
      v_piece := demander_piece(p_demande, a.payload->>'nature', a.payload->>'libelle');
      insert into taches_famille (demande_id, type, libelle, detail, piece_id, action_cle, ordre)
      values (p_demande, 'piece', left('Envoyer : ' || (a.payload->>'libelle'), 300), nullif(a.payload->>'consigne', ''), v_piece, a.cle, v_ordre);
      n_p := n_p + 1; n_t := n_t + 1;
    elsif a.type = 'envoyer_fiche' then
      select * into f from fiches_demarches where cle = a.payload->>'fiche' and actif;
      if f.cle is null then raise exception 'Cette fiche n’est pas encore validée.'; end if;
      insert into taches_famille (demande_id, type, libelle, detail, lien, fiche_cle, action_cle, ordre)
      values (p_demande, 'fiche', left(f.titre, 300), f.a_garder, f.lien_officiel, f.cle, a.cle, v_ordre);
      n_t := n_t + 1;
    elsif a.type = 'orienter' then
      -- services choisis de ce type ; s’il n’y en a qu’un de disponible, il est pris d’office
      select array_agg((x->>'id')::uuid) into v_ids from jsonb_array_elements(v_dispo) x
       where x->>'type' = a.payload->>'type_service' and (x->>'id')::uuid = any(coalesce(p_services, '{}'::uuid[]));
      if v_ids is null then
        select array_agg((x->>'id')::uuid) into v_ids from jsonb_array_elements(v_dispo) x where x->>'type' = a.payload->>'type_service';
        if v_ids is null then raise exception 'Aucun service « % » disponible pour cette personne : complétez l’annuaire.', a.payload->>'nom'; end if;
        if cardinality(v_ids) > 1 then raise exception 'Choisissez le service « % » à proposer (plusieurs sont disponibles).', a.payload->>'nom'; end if;
      end if;
      foreach v_sid in array v_ids loop
        select * into s from services_exterieurs where id = v_sid;
        insert into taches_famille (demande_id, type, libelle, detail, lien, service_id, action_cle, ordre)
        values (p_demande, 'orientation', left('Contacter : ' || s.nom, 300),
                left(concat_ws(E'\n', concat_ws(' · ', 'Tél. ' || s.telephone, s.telephone_note), s.adresse, s.horaires,
                               case when cardinality(s.a_apporter) > 0 then 'À apporter : ' || array_to_string(s.a_apporter, ' ; ') end, s.limites), 1000),
                s.site, s.id, a.cle, v_ordre);
        n_t := n_t + 1;
      end loop;
    elsif a.type in ('proposer_rdv','proposer_accompagnant') then
      insert into taches_famille (demande_id, type, libelle, detail, action_cle, ordre)
      values (p_demande, 'rdv', left('Répondre à la proposition : ' || (a.payload->>'libelle'), 300), nullif(a.payload->>'detail', ''), a.cle, v_ordre);
      n_t := n_t + 1;
      if a.type = 'proposer_rdv' then
        v_genre := 'prendre_rdv'; v_lib := 'Fixer le rendez-vous : ' || (a.payload->>'libelle'); v_libf := 'Nous fixons le rendez-vous avec vous';
      else
        v_genre := 'envoyer_accompagnant'; v_lib := 'Trouver et confirmer l’accompagnant : ' || (a.payload->>'libelle'); v_libf := 'Nous cherchons un accompagnant pour vous';
      end if;
      perform _creer_tache_interne(p_demande, a.cle, v_genre, v_lib, v_libf, null, (o->>'responsable_id')::uuid, v_ech, false);
      n_i := n_i + 1;
    elsif a.type = 'action_interne' then
      perform _creer_tache_interne(p_demande, a.cle, a.payload->>'genre', coalesce(a.payload->>'libelle', a.libelle), a.payload->>'libelle_famille',
                                   (o->>'service_id')::uuid, (o->>'responsable_id')::uuid, v_ech, coalesce((o->>'accord')::boolean, false));
      n_i := n_i + 1;
    elsif a.type = 'question' then
      insert into taches_famille (demande_id, type, libelle, action_cle, ordre)
      values (p_demande, 'a_faire', left('Répondre à la question : ' || (a.payload->>'texte'), 300), a.cle, v_ordre);
      n_t := n_t + 1;
    elsif a.type = 'clore' then
      v_clore := true;
    end if;  -- 'message' et 'ranger_motif' : rien de plus ici
  end loop;

  for t in select value from jsonb_array_elements(case when jsonb_typeof(p_taches) = 'array' then p_taches else '[]'::jsonb end) loop
    continue when coalesce(btrim(t->>'libelle'), '') = '';
    if _libelle_interdit(t->>'libelle') or _libelle_interdit(t->>'detail') or _piece_interdite(t->>'libelle') or _piece_interdite(t->>'detail') then
      raise exception 'La maison ne demande jamais ce document ni cette information.';
    end if;
    if (_piece_identite(t->>'libelle') or _piece_identite(t->>'detail')) and not _demande_papiers(p_demande) then
      raise exception 'Une pièce d’identité ne se demande que dans une démarche de papiers (guide « Papiers »).';
    end if;
    v_ordre := v_ordre + 1;
    insert into taches_famille (demande_id, type, libelle, detail, lien, echeance, ordre)
    values (p_demande, 'a_faire', left(btrim(t->>'libelle'), 300), left(t->>'detail', 1000),
            case when t->>'lien' ~ '^https://' then t->>'lien' end,
            case when t->>'echeance' ~ '^\d{4}-\d{2}-\d{2}$' then (t->>'echeance')::date end, v_ordre);
    n_t := n_t + 1;
  end loop;

  -- Le message relu par un humain (auteur posé par message_auteur ; la famille est notifiée par _notif_demande_message).
  insert into demande_messages (demande_id, contenu, interne) values (p_demande, p_message, false) returning id into v_msg;

  update demandes set referent_id = coalesce(referent_id, auth.uid()),
         statut = case when v_clore then 'resolue'::statut_demande
                       when statut in ('nouvelle','prise_en_charge') then 'en_cours'::statut_demande else statut end
   where id = p_demande;

  -- Étape suivante, qui attend quoi, et nouvelle échéance : le dossier ne dort jamais.
  select max(ordre) into v_max from parcours_etapes where parcours_cle = v_cle;
  if p_etape is not null and p_etape between 1 and v_max then v_next := p_etape;
  elsif v_clore then v_next := v_max;
  else
    select least(v_max, coalesce(max(a2.etape_ordre), 0) + 1) into v_next from actions_types a2 where a2.cle = any(coalesce(p_actions, '{}'::text[]));
  end if;
  update demande_parcours dp set
         etape_ordre = greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre)),
         attendu_de = case when v_clore then 'equipe' else coalesce((select e.attendu_de from parcours_etapes e where e.parcours_cle = v_cle
                              and e.ordre = greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre))), dp.attendu_de) end,
         echeance_le = case when v_clore then null
                            else now() + _delai_etape(v_cle, greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre))::smallint, d.urgente) end,
         relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now(), maj_par = auth.uid()
   where dp.demande_id = p_demande;
  return jsonb_build_object('message_id', v_msg, 'taches_famille', n_t, 'pieces', n_p, 'taches_internes', n_i, 'cloture', v_clore, 'etape', v_next);
end $$;

-- V6-corrections I4 : une pièce d'identité (papier ordinaire) ne se demande que dans une démarche de papiers :
-- demande rangée sous un guide « Papiers » (demarches:papiers, demarches:papiers_senegalais).
create or replace function public._demande_papiers(d uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from demande_parcours dp where dp.demande_id = d and dp.parcours_cle in ('demarches:papiers','demarches:papiers_senegalais'))
      or exists (select 1 from demandes x join guides g on g.service_id = x.service_id and g.motif = x.motif
                  where x.id = d and g.cle in ('demarches:papiers','demarches:papiers_senegalais'));
$$;
revoke all on function public._demande_papiers(uuid) from public, anon, authenticated;

-- demander_piece (production, backoffice_fiches.sql) : identique, plus la règle des pièces d'identité ci-dessus.
-- Le statut administratif d'étranger, la nationalité et la religion sont refusés par _piece_interdite.
create or replace function public.demander_piece(p_demande uuid, p_nature text, p_libelle text)
returns uuid language plpgsql security definer set search_path = public as $$
declare d demandes; v uuid; lib text := nullif(left(btrim(coalesce(p_libelle, '')), 200), '');
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not traite_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if p_nature is null or p_nature not in ('cv','lettre','identite','etat_civil','justificatif','photo','courrier','autre') then
    raise exception 'Choisissez le type de pièce.'; end if;
  if lib is null then raise exception 'Précisez la pièce demandée (par exemple : « le dernier avis d’imposition »).'; end if;
  if _piece_interdite(lib) then                                    -- V5 (I6) + V6 (I4) : libellé normalisé
    raise exception 'La maison ne demande jamais ce document (RIB, IBAN, numéro de sécurité sociale, casier judiciaire, document médical, mot de passe, titre de séjour, statut administratif, nationalité, religion).';
  end if;
  if (p_nature = 'identite' or _piece_identite(lib)) and not _demande_papiers(d.id) then
    raise exception 'Une pièce d’identité ne se demande que dans une démarche de papiers (guide « Papiers »).';
  end if;
  insert into demande_pieces (demande_id, nature, chemin, ajoute_par, etat, libelle)
  values (d.id, p_nature, null, auth.uid(), 'demandee', lib) returning id into v;
  perform notifier(_famille_demande(d.id), 'demande.piece_demandee',
    case when d.sante then 'Du nouveau sur votre demande' else 'Une pièce vous est demandée' end,
    case when d.sante then null else lib end,
    _url_famille_demande(d.id), 'piece:' || v || ':demandee', 1::smallint, coalesce(d.sante, false));
  return v;
end $$;

-- Ajouter une tâche interne à la main (écran « + Tâche interne »).
create or replace function public.ajouter_tache_interne(p_demande uuid, p_genre text, p_libelle text, p_libelle_famille text default null,
                                                        p_responsable uuid default null, p_echeance timestamptz default null,
                                                        p_service uuid default null, p_accord boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  if _libelle_interdit(p_libelle) or _libelle_interdit(p_libelle_famille) or _piece_interdite(p_libelle) or _piece_interdite(p_libelle_famille) then raise exception 'Formulation interdite par les règles de la maison.'; end if;
  if (_piece_identite(p_libelle) or _piece_identite(p_libelle_famille)) and not _demande_papiers(p_demande) then
    raise exception 'Une pièce d’identité ne se demande que dans une démarche de papiers (guide « Papiers »).';
  end if;
  return _creer_tache_interne(p_demande, null, p_genre, p_libelle, p_libelle_famille, p_service, p_responsable, p_echeance, p_accord);
end $$;

-- Terminer une tâche interne avec son résultat (trace « déjà tenté »). Coordonnées fausses : le service repasse « à revérifier ».
create or replace function public.terminer_tache_interne(p_tache uuid, p_resultat text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t taches_internes;
begin
  select * into t from taches_internes where id = p_tache;
  if t.id is null or not peut_repondre_demande(t.demande_id) then raise exception 'Tâche introuvable.'; end if;
  update taches_internes set statut = 'fait', resultat = p_resultat, note = left(p_note, 280), fait_le = now() where id = p_tache;
  if p_resultat = 'coordonnees_fausses' and t.service_id is not null then
    update services_exterieurs set statut = 'a_reverifier' where id = t.service_id and statut in ('source_verifiee','valide');
  end if;
end $$;

create or replace function public.reassigner_tache_interne(p_tache uuid, p_responsable uuid, p_echeance timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare t taches_internes; d demandes;
begin
  select * into t from taches_internes where id = p_tache;
  if t.id is null or not peut_repondre_demande(t.demande_id) then raise exception 'Tâche introuvable.'; end if;
  if not _responsable_valable(t.demande_id, p_responsable) then raise exception 'Le responsable doit être membre du pôle qui suit la demande.'; end if;
  update taches_internes set responsable_id = p_responsable, echeance = coalesce(p_echeance, echeance), relances = 0, derniere_relance_le = null
   where id = p_tache;
  select * into d from demandes where id = t.demande_id;
  perform _notifier_equipe(array[p_responsable], d, 'tache.interne', 'Une tâche vous est confiée',
    case when d.sante then null else left(t.libelle, 140) end, 'tache-interne:' || t.id || ':' || p_responsable, 1::smallint, coalesce(d.sante, false));
end $$;

create or replace function public.annuler_tache_interne(p_tache uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t taches_internes;
begin
  select * into t from taches_internes where id = p_tache;
  if t.id is null or not peut_repondre_demande(t.demande_id) then raise exception 'Tâche introuvable.'; end if;
  update taches_internes set statut = 'annule' where id = p_tache and statut = 'a_faire';
end $$;

-- Ce que la famille voit : ce qu’elle doit faire, et « Nous nous en occupons ».
create or replace function public.suivi_famille(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare dp demande_parcours;
begin
  if not (_est_famille_demande(p_demande) or peut_repondre_demande(p_demande)) then raise exception 'Demande introuvable.'; end if;
  select * into dp from demande_parcours where demande_id = p_demande;
  return jsonb_build_object(
    'etape', (select e.titre_famille from parcours_etapes e where e.parcours_cle = dp.parcours_cle and e.ordre = dp.etape_ordre),
    'attendu_de', dp.attendu_de,
    'ce_que_vous_devez_faire', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'type', t.type, 'libelle', t.libelle, 'detail', t.detail,
                        'lien', t.lien, 'fiche', t.fiche_cle, 'service_id', t.service_id, 'piece_id', t.piece_id, 'echeance', t.echeance,
                        'faite_le', t.faite_le) order by t.ordre), '[]'::jsonb)
                 from taches_famille t where t.demande_id = p_demande and t.annulee_le is null),
    'nous_nous_en_occupons', (select coalesce(jsonb_agg(jsonb_build_object('libelle', t.libelle_famille,
                        'etat', case when t.statut = 'fait' then 'fait' else 'en_cours' end, 'fait_le', t.fait_le) order by t.cree_le), '[]'::jsonb)
                 from taches_internes t where t.demande_id = p_demande and t.libelle_famille is not null and t.statut <> 'annule'),
    -- v2 : fiches démarches envoyées (texte complet, lien officiel, date de vérification)
    'fiches', (select coalesce(jsonb_agg(jsonb_build_object('cle', f.cle, 'titre', f.titre, 'pour_qui', f.pour_qui, 'etapes', f.etapes,
                        'a_garder', f.a_garder, 'lien', f.lien_officiel, 'source', f.source_titre, 'source_date', f.source_date,
                        'verifiee_le', f.consultee_le)), '[]'::jsonb)
                 from fiches_demarches f where f.cle in (select t.fiche_cle from taches_famille t where t.demande_id = p_demande and t.annulee_le is null)),
    -- v2 : coordonnées des services vers lesquels la famille est orientée (seulement ceux-là)
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nom', s.nom, 'pour_qui', s.pour_qui, 'telephone', s.telephone,
                        'telephone_note', s.telephone_note, 'email', s.email, 'site', s.site, 'adresse', s.adresse, 'horaires', s.horaires,
                        'a_apporter', s.a_apporter, 'limites', s.limites, 'verifie_le', s.verifie_le)), '[]'::jsonb)
                 from services_exterieurs s where s.id in (select t.service_id from taches_famille t where t.demande_id = p_demande and t.annulee_le is null)));
end $$;

-- Message libre (hors demande) : le ranger dans un motif du même service (sinon : « Réorienter », réservé au bureau).
create or replace function public.ranger_message_libre(p_demande uuid, p_parcours text)
returns void language plpgsql security definer set search_path = public as $$
declare d demandes; p parcours;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  select * into d from demandes where id = p_demande;
  select * into p from parcours where cle = p_parcours and actif and guide_cle is not null;
  if p.cle is null then raise exception 'Motif inconnu.'; end if;
  if p.service_id is distinct from d.service_id then
    raise exception 'Ce motif dépend d’un autre service : demandez au bureau de réorienter la demande.';
  end if;
  insert into demande_parcours (demande_id, parcours_cle, etape_ordre, attendu_de, echeance_le, maj_par)
  values (p_demande, p.cle, 1, 'equipe', now() + _delai_etape(p.cle, 1::smallint, d.urgente), auth.uid())
  on conflict (demande_id) do update set parcours_cle = excluded.parcours_cle, etape_ordre = 1, attendu_de = 'equipe',
     echeance_le = excluded.echeance_le, relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now(), maj_par = auth.uid();
  update demandes set motif = (select g.motif from guides g where g.cle = p.guide_cle) where id = p_demande;
end $$;

-- Quand la famille agit (coche, écrit), le dossier repasse à l’équipe avec une nouvelle échéance.
create or replace function public._famille_a_agi(d uuid)
returns void language sql security definer set search_path = public as $$
  update demande_parcours dp set attendu_de = 'equipe',
         echeance_le = now() + _delai_etape(dp.parcours_cle, dp.etape_ordre, (select x.urgente from demandes x where x.id = d)),
         relances = 0, derniere_relance_le = null, maj_le = now()
   where dp.demande_id = d and dp.attendu_de = 'famille';
$$;

create or replace function public.cocher_tache(p_tache uuid, p_faite boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare t taches_famille; d demandes; fam boolean;
begin
  select * into t from taches_famille where id = p_tache and annulee_le is null;
  if t.id is null then raise exception 'Tâche introuvable.'; end if;
  fam := _est_famille_demande(t.demande_id);
  if not fam and not peut_repondre_demande(t.demande_id) then raise exception 'Tâche introuvable.'; end if;
  if t.type = 'piece' and fam then raise exception 'Envoyez le document depuis le bouton prévu : la tâche se cochera quand le pôle l’aura accepté.'; end if;
  update taches_famille set faite_le = case when p_faite then now() end, faite_par = case when p_faite then auth.uid() end where id = p_tache;
  if fam and p_faite then
    perform _famille_a_agi(t.demande_id);
    select * into d from demandes where id = t.demande_id;
    perform _notifier_equipe(case when d.referent_id is not null then array[d.referent_id] else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end,
      d, 'demande.tache_faite', case when d.sante then 'Une demande confidentielle a du nouveau' else 'La famille a avancé' end,
      case when d.sante then null else left(t.libelle, 140) end, 'tache:' || t.id, 1::smallint, coalesce(d.sante, false));
  end if;
end $$;

create or replace function public.annuler_tache(p_tache uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t taches_famille;
begin
  select * into t from taches_famille where id = p_tache;
  if t.id is null or not peut_repondre_demande(t.demande_id) then raise exception 'Tâche introuvable.'; end if;
  update taches_famille set annulee_le = now() where id = p_tache and annulee_le is null;
end $$;

-- Un message de la famille fait repasser le dossier à l’équipe.
create or replace function public._parcours_message_famille()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(new.interne, false) and _est_famille_demande(new.demande_id) and not peut_repondre_demande(new.demande_id) then
    perform _famille_a_agi(new.demande_id);
  end if;
  return null;
exception when others then
  raise log '_parcours_message_famille : %', sqlerrm; return null;
end $$;
drop trigger if exists zz_parcours_message_famille on public.demande_messages;
create trigger zz_parcours_message_famille after insert on public.demande_messages
  for each row execute function public._parcours_message_famille();

-- Une pièce acceptée par le pôle coche la tâche « Envoyer : … » ; « à refaire » la décoche et le dossier attend la famille.
create or replace function public._tache_suit_piece()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.etat is distinct from old.etat then
    if new.etat = 'acceptee' then
      update taches_famille set faite_le = now(), faite_par = auth.uid() where piece_id = new.id and faite_le is null;
    elsif new.etat = 'a_refaire' then
      update taches_famille set faite_le = null, faite_par = null where piece_id = new.id;
    elsif new.etat = 'recue' then
      perform _famille_a_agi(new.demande_id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists zz_tache_suit_piece on public.demande_pieces;
create trigger zz_tache_suit_piece after update of etat on public.demande_pieces
  for each row execute function public._tache_suit_piece();

-- ---------------------------------------------------------------------
-- 7. « Jamais de dossier qui dort » : relances automatiques (tâche planifiée dk-relances, § 9)
--    Équipe : échéance -> responsable (référent, sinon le pôle) ; +24 h -> direction du pôle ; puis toutes les 48 h,
--             AU PLUS 3 rappels à la direction, puis plus rien tant que personne n'agit (une action de l'équipe ou de la
--             famille repart d'une nouvelle échéance, donc d'un nouveau cycle).
--    Famille : échéance -> rappel à la famille ; + un délai -> 2e rappel + référent ; + un délai -> « proposer la clôture »
--             au référent. Jamais plus de 2 rappels à la famille.
--    Tâches internes : échéance -> responsable ; +24 h -> direction du pôle ; puis toutes les 48 h, au plus 3 fois.
--    Contenus à revoir : un rappel par semaine à la direction du pôle responsable.
--    V6-corrections (relances) :
--      - DÉPART DOUX : rien ne part tant que reglages.relances_depart n'existe pas (posé par le § 9 à l'activation).
--        Une échéance antérieure au départ compte comme si elle tombait « départ + délai de l'étape » (dossiers) ou
--        « départ + 24 h » (tâches internes) : les demandes déjà ouvertes partent de l'activation, pas de rafale.
--      - AUCUN DOUBLON : clé de notification unique par destinataire, qui contient le cycle (échéance) et le rang.
--      - JAMAIS DE FERMETURE : la fonction ne modifie jamais demandes.statut.
--      - SANTÉ : seulement la Solidarité (référent habilité, direction Solidarité) ; titres génériques, corps masqué ;
--        jamais le gouvernement, jamais le président ni le secrétariat.
-- ---------------------------------------------------------------------
create or replace function public.relancer_dossiers()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n_init int := 0; n_eq int := 0; n_fam int := 0; n_int int := 0; n_rev int := 0; dest uuid[]; v_delai interval;
        v_depart timestamptz; v_pole text; v_cycle text; v_titre text;
begin
  -- 0. relances non activées (pas de départ enregistré) : rien du tout
  begin
    select nullif(btrim(valeur), '')::timestamptz into v_depart from reglages where cle = 'relances_depart';
  exception when others then v_depart := null;
  end;
  if v_depart is null then return jsonb_build_object('actif', false); end if;

  -- 1. toute demande ouverte a une échéance
  for r in select x.id from demandes x where x.statut not in ('resolue','close')
             and not exists(select 1 from demande_parcours dp where dp.demande_id = x.id) loop
    perform _initialiser_parcours(r.id); n_init := n_init + 1;
  end loop;

  -- 2. dossiers en retard (échéance effective : jamais avant « départ + délai de l'étape »)
  for r in select dp.*, x.pole_id, x.referent_id, x.sante, x.urgente, x.objet, x.statut as statut_demande
             from demande_parcours dp join demandes x on x.id = dp.demande_id
            where x.statut not in ('resolue','close') and dp.echeance_le is not null
              and greatest(dp.echeance_le, v_depart + _delai_etape(dp.parcours_cle, dp.etape_ordre, x.urgente)) < now() loop
    v_delai := _delai_etape(r.parcours_cle, r.etape_ordre, r.urgente);
    v_pole  := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    v_cycle := r.demande_id || ':' || r.etape_ordre || ':' || floor(extract(epoch from r.echeance_le))::bigint;
    if r.attendu_de = 'equipe' then
      if r.relances = 0 then
        dest := case when r.referent_id is not null then array[r.referent_id] else destinataires_pole(v_pole, coalesce(r.sante, false)) end;
        perform notifier(dest, 'dossier.en_retard', case when r.sante then 'Une demande confidentielle attend une action' else 'Dossier en attente : ' || left(r.objet, 60) end,
                         null, '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'relance:' || v_cycle || ':1', 1::smallint, coalesce(r.sante, false));
      elsif r.relances between 1 and 3
            and r.derniere_relance_le < now() - (case when r.relances = 1 then interval '24 hours' else interval '48 hours' end) then
        dest := _direction_pole(v_pole);
        if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
        perform notifier(dest, 'dossier.remontee', case when r.sante then 'Une demande confidentielle est en retard' else 'Dossier en retard dans votre pôle : ' || left(r.objet, 60) end,
                         'Rien n’a bougé depuis l’échéance. Reprenez ou réattribuez le dossier.', '/admin#pole/' || r.pole_id || '/' || r.demande_id,
                         'relance:' || v_cycle || ':' || (r.relances + 1), 2::smallint, coalesce(r.sante, false));
      else continue;   -- pas encore l'heure, ou plafond atteint (3 rappels à la direction)
      end if;
      update demande_parcours set relances = relances + 1, derniere_relance_le = now(),
             remontee_le = case when relances >= 1 then coalesce(remontee_le, now()) else remontee_le end
       where demande_id = r.demande_id;
      n_eq := n_eq + 1;
    elsif r.attendu_de = 'famille' and r.relances < 3 then
      if r.relances = 0 or r.derniere_relance_le < now() - v_delai then
        if r.relances <= 1 then
          perform notifier(_famille_demande(r.demande_id), 'demande.rappel', 'La maison attend votre réponse',
                           case when r.sante then null else 'Regardez « Ce que vous devez faire » dans votre demande.' end,
                           _url_famille_demande(r.demande_id), 'rappel:' || v_cycle || ':' || (r.relances + 1), 1::smallint, coalesce(r.sante, false));
        end if;
        if r.relances >= 1 then
          dest := case when r.referent_id is not null then array[r.referent_id] else destinataires_pole(v_pole, coalesce(r.sante, false)) end;
          perform notifier(dest, 'dossier.sans_nouvelles',
                           case when r.relances = 1 then 'La famille n’a pas répondu : appelez-la' else 'Sans nouvelles : proposez la clôture (réponse type prête)' end,
                           null, '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'sans-nouvelles:' || v_cycle || ':' || r.relances, 1::smallint, coalesce(r.sante, false));
        end if;
        update demande_parcours set relances = relances + 1, derniere_relance_le = now() where demande_id = r.demande_id;
        n_fam := n_fam + 1;
      end if;
    end if;
  end loop;

  -- 3. tâches internes en retard (échéance effective : jamais avant « départ + 24 h ») ; au plus 3 rappels à la direction
  for r in select t.*, x.pole_id, x.sante from taches_internes t join demandes x on x.id = t.demande_id
            where t.statut = 'a_faire' and x.statut not in ('resolue','close') and t.relances <= 3
              and greatest(t.echeance, v_depart + interval '24 hours') < now() loop
    v_pole  := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    v_cycle := r.id || ':' || floor(extract(epoch from r.echeance))::bigint || ':' || left(r.responsable_id::text, 8);
    v_titre := case when r.sante then 'Une tâche confidentielle est en retard' else 'Tâche en retard : ' || left(r.libelle, 80) end;
    if r.relances = 0 then
      perform notifier(array[r.responsable_id], 'tache.en_retard', v_titre, null,
                       '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'tache-retard:' || v_cycle || ':1', 1::smallint, coalesce(r.sante, false));
    elsif r.relances between 1 and 3
          and r.derniere_relance_le < now() - (case when r.relances = 1 then interval '24 hours' else interval '48 hours' end) then
      dest := _direction_pole(v_pole);
      if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
      perform notifier(dest, 'tache.remontee', case when r.sante then 'Une tâche confidentielle est en retard dans votre pôle' else 'Tâche en retard dans votre pôle : ' || left(r.libelle, 80) end,
                       case when r.sante then null else 'Responsable : ' || nom_affiche(r.responsable_id) end,
                       '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'tache-retard:' || v_cycle || ':' || (r.relances + 1), 2::smallint, coalesce(r.sante, false));
    else continue;
    end if;
    update taches_internes set relances = relances + 1, derniere_relance_le = now(),
           remontee_le = case when relances >= 1 then coalesce(remontee_le, now()) else remontee_le end where id = r.id;
    n_int := n_int + 1;
  end loop;

  -- 4. contenus à revoir : un rappel par semaine et par pôle (jamais de santé : fiches, services et modèles seulement)
  for r in select pole_id, count(*) n from (
             select pole_id from fiches_demarches where statut <> 'archive' and (prochaine_revue <= current_date or statut in ('a_valider','a_reverifier'))
             union all select pole_id from services_exterieurs where statut <> 'archive' and (prochaine_revue <= current_date or statut in ('a_valider','a_reverifier'))
             union all select coalesce(pole_id, 'communication') from modeles_reponse where statut <> 'archive' and (prochaine_revue <= current_date or statut = 'a_reverifier')
           ) z group by pole_id loop
    dest := _direction_pole(r.pole_id);
    if cardinality(dest) > 0 then
      perform notifier(dest, 'contenus.a_revoir', r.n || ' contenu(s) à revoir dans votre pôle', 'Fiches démarches, services ou réponses types : écran « À revoir ».',
                       '/admin#a-revoir', 'revue:' || r.pole_id || ':' || to_char(now(), 'IYYY-IW'), 0::smallint, false);
      n_rev := n_rev + 1;
    end if;
  end loop;
  return jsonb_build_object('actif', true, 'depart', v_depart, 'initialises', n_init, 'relances_equipe', n_eq, 'rappels_famille', n_fam,
                            'taches_internes', n_int, 'poles_a_revoir', n_rev);
end $$;

-- ESSAI À BLANC (V6-corrections) : ce que relancer_dossiers() enverrait MAINTENANT, sans rien envoyer ni modifier.
-- Tout se fait dans un sous-bloc annulé (notifications, compteurs, échéances initialisées : tout est défait).
-- Si les relances ne sont pas encore activées, simule l'activation à l'instant (départ = maintenant).
-- À lancer dans l'éditeur SQL (rôle postgres) : select * from public.relances_a_blanc();
create or replace function public.relances_a_blanc()
returns table(destinataire text, type text, titre text, corps text, priorite smallint, sensible boolean, cle text)
language plpgsql security definer set search_path = public as $$
declare v_res jsonb := '[]'::jsonb; v_avant bigint; v_compte jsonb; v_simule boolean := false;
begin
  begin
    select coalesce(max(n.id), 0) into v_avant from notifications n;
    if not exists (select 1 from reglages g where g.cle = 'relances_depart') then
      insert into reglages (cle, valeur, libelle) values ('relances_depart', now()::text, 'essai à blanc');
      v_simule := true;
    end if;
    v_compte := relancer_dossiers();
    select coalesce(jsonb_agg(jsonb_build_object('d', nom_affiche(n.profil_id), 't', n.type, 'ti', n.titre, 'c', n.corps,
                                                 'p', n.priorite, 's', n.sensible, 'k', n.cle) order by n.type, n.cle), '[]'::jsonb)
      into v_res from notifications n where n.id > v_avant;
    raise exception 'relances_a_blanc:annule';
  exception when raise_exception then
    if sqlerrm <> 'relances_a_blanc:annule' then raise; end if;
  end;
  return query
    select '(résumé)'::text, 'resume'::text,
           (case when v_simule then 'Simulation de l’activation maintenant · ' else '' end) || coalesce(v_compte::text, ''),
           jsonb_array_length(v_res) || ' notification(s) partiraient', null::smallint, null::boolean, null::text
    union all
    select x->>'d', x->>'t', x->>'ti', x->>'c', (x->>'p')::smallint, (x->>'s')::boolean, x->>'k' from jsonb_array_elements(v_res) x;
end $$;

-- ---------------------------------------------------------------------
-- 8. « À traiter » (même forme que mes_a_traiter(), à afficher à la suite) et « À revoir »
-- ---------------------------------------------------------------------
-- v2 : mêmes 13 colonnes que mes_a_traiter() (backoffice_dossier.sql § 12), pour les afficher dans la même liste.
drop function if exists public.mes_a_traiter_parcours();
create or replace function public.mes_a_traiter_parcours()
returns table(type text, titre text, pole_id text, depuis timestamptz, en_retard boolean, qui text, url text, bouton text,
              personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid)
language sql stable security definer set search_path = public as $$
  with lignes as (
    -- mes tâches internes (seulement sur une demande que je peux encore traiter)
    select 'tache_interne'::text as type, coalesce(x.numero || ' · ', '') || t.libelle as titre, x.pole_id, t.echeance as depuis,
           t.echeance < now() as en_retard, 'vous'::text as qui,
           '/admin#pole/' || x.pole_id || '/' || x.id as url, 'Faire'::text as bouton, x.id as demande_id
      from taches_internes t join demandes x on x.id = t.demande_id
     where t.statut = 'a_faire' and t.responsable_id = auth.uid() and x.statut not in ('resolue','close')
       and peut_repondre_demande(x.id)
    union all
    -- dossiers dont l’échéance tombe (ou est passée) et qui attendent l’équipe
    select 'dossier_echeance', coalesce(x.numero || ' · ', '') || coalesce(x.motif, x.objet),
           x.pole_id, dp.echeance_le, dp.echeance_le < now(), coalesce(nom_affiche(x.referent_id), 'sans référent'),
           '/admin#pole/' || x.pole_id || '/' || x.id, 'Prochaine étape', x.id
      from demande_parcours dp join demandes x on x.id = dp.demande_id
     where dp.attendu_de = 'equipe' and x.statut not in ('resolue','close') and dp.echeance_le < now() + interval '12 hours'
       and peut_repondre_demande(x.id) and (x.referent_id = auth.uid() or x.referent_id is null or dirige_le_pole(x.pole_id))
    union all
    -- direction du pôle : tâches internes en retard des autres membres
    select 'tache_en_retard_pole', coalesce(x.numero || ' · ', '') || t.libelle, x.pole_id, t.echeance, true, nom_affiche(t.responsable_id),
           '/admin#pole/' || x.pole_id || '/' || x.id, 'Réattribuer', x.id
      from taches_internes t join demandes x on x.id = t.demande_id
     where t.statut = 'a_faire' and t.echeance < now() and t.responsable_id <> auth.uid() and dirige_le_pole(x.pole_id)
       and peut_repondre_demande(x.id) and x.statut not in ('resolue','close')
    union all
    -- direction du pôle (et gouvernement pour les contenus communs) : contenus à revoir
    select 'a_revoir', count(*) || ' contenu(s) à revoir', z.pole_id, min(z.revue)::timestamptz, true, 'direction du pôle', '/admin#a-revoir', 'Revoir', null::uuid
      from (select pole_id, prochaine_revue revue from fiches_demarches where statut <> 'archive' and (prochaine_revue <= current_date or statut in ('a_valider','a_reverifier'))
            union all select pole_id, prochaine_revue from services_exterieurs where statut <> 'archive' and (prochaine_revue <= current_date or statut in ('a_valider','a_reverifier'))
            union all select pole_id, prochaine_revue from modeles_reponse where statut <> 'archive' and (prochaine_revue <= current_date or statut = 'a_reverifier')) z
     where (z.pole_id is not null and dirige_le_pole(z.pole_id)) or (z.pole_id is null and est_gouvernement())
     group by z.pole_id
  )
  select l.type, l.titre, l.pole_id, l.depuis, coalesce(l.en_retard, false), l.qui, l.url, l.bouton,
         d.beneficiaire_id, d.auteur_id,
         nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), ''),
         case when d.pour_personne_id is not null and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)
              then nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), '') end,
         l.demande_id
    from lignes l
    left join demandes d on d.id = l.demande_id
    left join personnes x on x.id = d.beneficiaire_id
   order by coalesce(l.en_retard, false) desc, l.depuis asc nulls last;
$$;

-- Écran « À revoir » : ce qui est périmé, à valider ou signalé, pour les pôles que l’on dirige (tout pour le gouvernement).
create or replace function public.a_revoir(p_jours int default 14)
returns table(objet text, cle text, titre text, pole_id text, statut text, verifie_le date, prochaine_revue date, source text, version int, raison text)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'fiche'::text, f.cle, f.titre, f.pole_id, f.statut, f.consultee_le, f.prochaine_revue, f.lien_officiel, f.version,
           case when f.statut = 'a_valider' then 'À faire valider' when f.statut = 'a_reverifier' then 'Signalée à revérifier'
                when f.prochaine_revue < current_date then 'Revue dépassée' else 'Revue bientôt' end
      from fiches_demarches f where f.statut <> 'archive'
    union all
    select 'service', s.code, s.nom, s.pole_id, s.statut, s.verifie_le, s.prochaine_revue, s.source_url, s.version,
           case when s.statut = 'a_valider' then 'À faire valider' when s.statut = 'a_reverifier' then 'Coordonnées signalées fausses'
                when s.prochaine_revue < current_date then 'Revue dépassée' else 'Revue bientôt' end
      from services_exterieurs s where s.statut <> 'archive'
    union all
    select 'modele', m.cle, m.titre, m.pole_id, m.statut, m.verifie_le, m.prochaine_revue, m.source, m.version,
           case when m.statut = 'a_reverifier' then 'Signalé à revoir' when m.prochaine_revue < current_date then 'Revue dépassée' else 'Revue bientôt' end
      from modeles_reponse m where m.statut <> 'archive') z(objet, cle, titre, pole_id, statut, verifie_le, prochaine_revue, source, version, raison)
  where (z.statut in ('a_valider','a_reverifier') or z.prochaine_revue <= current_date + coalesce(p_jours, 14))
    and _gere_contenu(z.pole_id)
  order by z.prochaine_revue, z.objet;
$$;

-- « Revu » : la direction du pôle confirme la source (et peut valider). La date de prochaine revue repart.
create or replace function public.marquer_revu(p_objet text, p_cle text, p_valider boolean default false, p_source_date text default null)
returns date language plpgsql security definer set search_path = public as $$
declare v_pole text; v_rev date;
begin
  if p_objet = 'fiche' then
    select pole_id into v_pole from fiches_demarches where cle = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update fiches_demarches set consultee_le = current_date, source_date = coalesce(p_source_date, source_date), relue_par = auth.uid(), relue_le = now(),
           prochaine_revue = case when contient_montant then least(current_date + 180, make_date(extract(year from current_date)::int + 1, 1, 1)) else current_date + 180 end,
           statut = case when p_valider then 'valide' when statut = 'a_reverifier' then 'source_verifiee' else statut end,
           actif = case when p_valider then true else actif end
     where cle = p_cle returning prochaine_revue into v_rev;
  elsif p_objet = 'service' then
    select pole_id into v_pole from services_exterieurs where code = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update services_exterieurs set verifie_le = current_date, source_date = coalesce(p_source_date, source_date), verifie_par = auth.uid(),
           prochaine_revue = current_date + case when portee in ('national','regional') then 180 else 365 end,
           statut = case when p_valider then 'valide' when statut = 'a_reverifier' then 'source_verifiee' else statut end,
           actif = case when p_valider then true else actif end
     where code = p_cle returning prochaine_revue into v_rev;
  elsif p_objet = 'modele' then
    select pole_id into v_pole from modeles_reponse where cle = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update modeles_reponse set verifie_le = current_date, prochaine_revue = current_date + 365,
           statut = case when p_valider then 'valide' when statut = 'a_reverifier' then 'propose' else statut end
     where cle = p_cle returning prochaine_revue into v_rev;
  else raise exception 'Objet inconnu.';
  end if;
  if v_rev is null then raise exception 'Contenu introuvable.'; end if;
  return v_rev;
end $$;

-- v2 : édition par le pôle (direction du pôle responsable ; contenus communs : gouvernement). Chaque modification
-- crée une version (déclencheur _versionner) ; seuls les champs listés sont modifiables ; renvoie la nouvelle version.
create or replace function public.modifier_contenu(p_objet text, p_cle text, p_champs jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_pole text; v_ver int; c jsonb := coalesce(p_champs, '{}'::jsonb); k text;
        permis text[];
begin
  if jsonb_typeof(c) <> 'object' then raise exception 'Modification invalide.'; end if;
  permis := case p_objet
    when 'fiche'   then array['titre','pour_qui','etapes','a_garder','lien_officiel','source_titre','source_date','contient_montant','prochaine_revue']
    when 'service' then array['nom','pour_qui','telephone','telephone_note','email','site','adresse','horaires','a_apporter','limites','departements','source_url','source_date','prochaine_revue']
    when 'modele'  then array['titre','texte','prochaine_revue']
    else null end;
  if permis is null then raise exception 'Objet inconnu.'; end if;
  for k in select jsonb_object_keys(c) loop
    if not k = any(permis) then raise exception 'Champ non modifiable : %', k; end if;
  end loop;
  if c ? 'lien_officiel' and coalesce(c->>'lien_officiel', '') !~ '^https://' then raise exception 'Le lien officiel doit commencer par https://'; end if;
  if c ? 'source_url' and coalesce(c->>'source_url', '') !~ '^https://' then raise exception 'La source doit commencer par https://'; end if;
  if c ? 'site' and nullif(c->>'site', '') is not null and c->>'site' !~ '^https://' then raise exception 'Le site doit commencer par https://'; end if;
  if c ? 'etapes' and jsonb_typeof(c->'etapes') <> 'array' then raise exception 'Les étapes doivent être une liste.'; end if;
  if p_objet = 'fiche' then
    select pole_id into v_pole from fiches_demarches where cle = p_cle;
    if v_pole is null then raise exception 'Contenu introuvable.'; end if;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update fiches_demarches set
      titre = case when c ? 'titre' then nullif(btrim(c->>'titre'), '') else titre end,
      pour_qui = case when c ? 'pour_qui' then nullif(btrim(c->>'pour_qui'), '') else pour_qui end,
      etapes = case when c ? 'etapes' then c->'etapes' else etapes end,
      a_garder = case when c ? 'a_garder' then nullif(btrim(c->>'a_garder'), '') else a_garder end,
      lien_officiel = case when c ? 'lien_officiel' then c->>'lien_officiel' else lien_officiel end,
      source_titre = case when c ? 'source_titre' then nullif(btrim(c->>'source_titre'), '') else source_titre end,
      source_date = case when c ? 'source_date' then nullif(btrim(c->>'source_date'), '') else source_date end,
      contient_montant = case when c ? 'contient_montant' then (c->>'contient_montant')::boolean else contient_montant end,
      prochaine_revue = case when c ? 'prochaine_revue' then (c->>'prochaine_revue')::date else prochaine_revue end
     where cle = p_cle returning version into v_ver;
  elsif p_objet = 'service' then
    select pole_id into v_pole from services_exterieurs where code = p_cle;
    if v_pole is null then raise exception 'Contenu introuvable.'; end if;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update services_exterieurs set
      nom = case when c ? 'nom' then nullif(btrim(c->>'nom'), '') else nom end,
      pour_qui = case when c ? 'pour_qui' then nullif(btrim(c->>'pour_qui'), '') else pour_qui end,
      telephone = case when c ? 'telephone' then nullif(btrim(c->>'telephone'), '') else telephone end,
      telephone_note = case when c ? 'telephone_note' then nullif(btrim(c->>'telephone_note'), '') else telephone_note end,
      email = case when c ? 'email' then nullif(btrim(c->>'email'), '') else email end,
      site = case when c ? 'site' then nullif(btrim(c->>'site'), '') else site end,
      adresse = case when c ? 'adresse' then nullif(btrim(c->>'adresse'), '') else adresse end,
      horaires = case when c ? 'horaires' then nullif(btrim(c->>'horaires'), '') else horaires end,
      a_apporter = case when c ? 'a_apporter' then coalesce(array(select jsonb_array_elements_text(c->'a_apporter')), '{}') else a_apporter end,
      limites = case when c ? 'limites' then nullif(btrim(c->>'limites'), '') else limites end,
      departements = case when c ? 'departements' then coalesce(array(select jsonb_array_elements_text(c->'departements')), '{}') else departements end,
      source_url = case when c ? 'source_url' then c->>'source_url' else source_url end,
      source_date = case when c ? 'source_date' then nullif(btrim(c->>'source_date'), '') else source_date end,
      prochaine_revue = case when c ? 'prochaine_revue' then (c->>'prochaine_revue')::date else prochaine_revue end
     where code = p_cle returning version into v_ver;
  else
    select coalesce(pole_id, '') into v_pole from modeles_reponse where cle = p_cle;
    if v_pole is null then raise exception 'Contenu introuvable.'; end if;
    if not _gere_contenu(nullif(v_pole, '')) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    if c ? 'texte' and (char_length(btrim(coalesce(c->>'texte', ''))) < 10 or char_length(c->>'texte') > 4000) then
      raise exception 'Le texte doit faire entre 10 et 4 000 caractères.'; end if;
    update modeles_reponse set
      titre = case when c ? 'titre' then nullif(btrim(c->>'titre'), '') else titre end,
      texte = case when c ? 'texte' then btrim(c->>'texte') else texte end,
      prochaine_revue = case when c ? 'prochaine_revue' then (c->>'prochaine_revue')::date else prochaine_revue end,
      verifie_le = case when c ? 'texte' or c ? 'titre' then current_date else verifie_le end
     where cle = p_cle returning version into v_ver;
  end if;
  return v_ver;
end $$;

-- Historique des versions d’un contenu (écran « Versions »).
create or replace function public.versions_de(p_objet text, p_cle text)
returns setof versions_contenus language sql stable security definer set search_path = public as $$
  select * from versions_contenus where objet = p_objet and cle = p_cle and _est_equipe() order by version desc;
$$;

revoke all on function public.peut_repondre_demande(uuid), public._est_famille_demande(uuid), public._est_equipe(), public._gere_contenu(text),
  public._direction_pole(text), public._departement_demande(uuid), public._parcours_de_demande(uuid), public._delai_etape(text, smallint, boolean),
  public._initialiser_parcours(uuid), public.services_disponibles(uuid, text), public._valeurs_demande(uuid), public.reponses_preparees(uuid),
  public.prochaine_etape(uuid), public._responsable_valable(uuid, uuid),
  public._creer_tache_interne(uuid, text, text, text, text, uuid, uuid, timestamptz, boolean),
  public.appliquer_actions(uuid, text[], text, jsonb, smallint, uuid[], jsonb), public.ajouter_tache_interne(uuid, text, text, text, uuid, timestamptz, uuid, boolean),
  public.terminer_tache_interne(uuid, text, text), public.reassigner_tache_interne(uuid, uuid, timestamptz), public.annuler_tache_interne(uuid),
  public.suivi_famille(uuid), public.ranger_message_libre(uuid, text), public._famille_a_agi(uuid), public.cocher_tache(uuid, boolean),
  public.annuler_tache(uuid), public.relancer_dossiers(), public.mes_a_traiter_parcours(), public.a_revoir(int),
  public.marquer_revu(text, text, boolean, text), public.versions_de(text, text), public.modifier_contenu(text, text, jsonb) from public, anon;
revoke all on function public._valeurs_demande(uuid), public._initialiser_parcours(uuid), public._creer_tache_interne(uuid, text, text, text, text, uuid, uuid, timestamptz, boolean),
  public._famille_a_agi(uuid), public.relancer_dossiers() from authenticated;
-- Essai à blanc des relances : éditeur SQL seulement (rôle postgres).
revoke all on function public.relances_a_blanc() from public, anon, authenticated;
grant execute on function public.peut_repondre_demande(uuid), public._est_famille_demande(uuid), public._est_equipe(), public._gere_contenu(text),
  public.services_disponibles(uuid, text), public.reponses_preparees(uuid), public.prochaine_etape(uuid),
  public.appliquer_actions(uuid, text[], text, jsonb, smallint, uuid[], jsonb), public.ajouter_tache_interne(uuid, text, text, text, uuid, timestamptz, uuid, boolean),
  public.terminer_tache_interne(uuid, text, text), public.reassigner_tache_interne(uuid, uuid, timestamptz), public.annuler_tache_interne(uuid),
  public.suivi_famille(uuid), public.ranger_message_libre(uuid, text), public.cocher_tache(uuid, boolean), public.annuler_tache(uuid),
  public.mes_a_traiter_parcours(), public.a_revoir(int), public.marquer_revu(text, text, boolean, text), public.versions_de(text, text),
  public.modifier_contenu(text, text, jsonb) to authenticated;

commit;

-- ---------------------------------------------------------------------
-- 9. Tâche planifiée dk-relances : ACTIVÉE (décision du président du 27/12/2026 : délais validés, relances à activer)
--    - Départ doux : reglages.relances_depart = instant de l'activation. Les demandes et tâches déjà ouvertes partent
--      de là (voir § 7) : aucune rafale au premier passage. Rejeu du fichier avec la tâche déjà planifiée : le départ
--      n'est PAS remis à zéro. Réactivation après un arrêt : nouveau départ (pas de rattrapage en rafale).
--    - De jour seulement, heure de Paris : pg_cron compte en UTC (cron.timezone = GMT en production, vérifié le 27/12).
--      Planification '7 6-19 * * *' (UTC) + garde dans la commande : ne s'exécute que si l'heure de Paris est entre
--      8 h et 19 h (passages 8 h 07 … 19 h 07, été comme hiver). Aucune notification la nuit.
--    - La tâche existante dk-notifier (toutes les 2 minutes) distribue les notifications ; dk-relances n'envoie rien
--      lui-même, il écrit des notifications (clé unique par destinataire : aucun doublon).
--    ESSAI À BLANC (ne change rien, n'envoie rien) : select * from public.relances_a_blanc();
--      (fichier prêt : /home/claude/plateforme-migrations/relances_essai_a_blanc.sql)
--    ARRÊT : select cron.unschedule(jobid) from cron.job where jobname = 'dk-relances';
--    CONTRÔLE : select jobname, schedule, command from cron.job;   puis   select * from cron.job_run_details
--               where jobid = (select jobid from cron.job where jobname = 'dk-relances') order by start_time desc limit 5;
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron absent : dk-relances non planifiée (planifier relancer_dossiers() autrement).';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'dk-relances')
     or not exists (select 1 from public.reglages where cle = 'relances_depart') then
    insert into public.reglages (cle, valeur, libelle)
    values ('relances_depart', now()::text, 'Départ des relances automatiques (dk-relances) : un retard antérieur compte à partir de cette date')
    on conflict (cle) do update set valeur = excluded.valeur, libelle = excluded.libelle, updated_at = now();
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'dk-relances';
  perform cron.schedule('dk-relances', '7 6-19 * * *',
    $cmd$select public.relancer_dossiers() where extract(hour from now() at time zone 'Europe/Paris') between 8 and 19$cmd$);
end $$;

-- =====================================================================
-- 10. CONTRÔLES après application (lecture seule, à lancer à la main)
-- =====================================================================
-- select count(*) from parcours;                                    -- 42 (41 guides actifs + message libre)
-- select count(*) from guides g where g.actif and not exists (select 1 from parcours p where p.guide_cle = g.cle);  -- 0
-- select code, statut from services_exterieurs where not actif;     -- les services à faire valider
-- select cle from fiches_demarches where not actif;                 -- les fiches à faire valider
-- select jobname, schedule from cron.job where jobname = 'dk-relances';  -- 1 ligne : '7 6-19 * * *' (8 h 07 - 19 h 07 heure de Paris)
-- select valeur from reglages where cle = 'relances_depart';        -- instant de l'activation
