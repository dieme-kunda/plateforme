-- =====================================================================================================
-- bo1_socle.sql — Socle du nouveau back-office « version relais » (Diémé Kunda), 28/12/2026
-- Architecte socle. Base : production du 28/12 (U … L13, v9_piece_identite, v9_demo_membres, L14, L5,
-- annuaire, v9_integ2_correctifs). Ne dépend PAS de v8_volontaires_cours ni de v8_gouvernance (non appliqués).
--
-- Une seule transaction, rejouable (create … if not exists, create or replace, on conflict). Se termine par
-- des CONTRÔLES bloquants, puis une procédure de RETOUR ARRIÈRE en commentaire.
--
-- Principes (07-CORRECTION-PRESIDENT-RELAIS, COUTUMES-MARIAGE, 00-REGLES-EXPERTS) :
--   * la maison est un relais : la famille fait ses démarches, la maison explique, oriente, fait le point, mobilise ;
--   * le besoin est l'unité de travail ; une demande a des besoins, chacun avec son critère « Réglé quand… » ;
--   * 3 états (Reçue / Suivie par X / Terminée : Réglée ou Fermée + raison) et « C'est à qui », calculés par une
--     table de règles, sans IA ;
--   * un seul chemin pour écrire à la famille (modèles écrits à l'avance, relus par un humain) ; une seule clôture : le bilan ;
--   * jamais : religion, nationalité, titre de séjour, RIB, n° de sécurité sociale, dot ou montants de dot ;
--   * le gouvernement ne lit jamais les échanges ; les montants de frais : la personne et voit_finances() seulement ;
--   * aucune annonce publique (bonne nouvelle : membres seulement) ; anonyme : seulement maison_en_chiffres().
--   * Arrivées (demande du président, 28/12 1 h 31) : carte « X a rejoint la maison », coucou, notification groupée.
--
-- Vérification indépendante du 28/12 (après 2 h 23) : corrections marquées « vérification du 28/12 » dans le fichier ;
-- arrivées annoncées d'office (décision du président, 2 h 23). Rapport : /home/claude/acteurs/BO-VERIF-SOCLE.md.
--
-- Ce fichier ne casse pas l'existant : les anciennes tables (taches_internes, taches_famille, rapports_suivi…)
-- et leurs fonctions restent en place et continuent de servir les écrans actuels. La clôture « bilan seulement »
-- s'active par le réglage bo_cloture_par_bilan = 'oui', le soir où les nouveaux écrans sont en ligne.
-- =====================================================================================================

begin;
set local lock_timeout = '10s';
set local search_path = public, pg_temp;
set local client_min_messages = warning;

-- §0 Garde : la base doit être celle de la production du 28/12 -------------------------------------------
do $garde$
begin
  if to_regclass('public.demandes') is null or to_regclass('public.demande_parcours') is null
     or to_regclass('public.taches_internes') is null or to_regclass('public.services_exterieurs') is null
     or to_regclass('public.courrier_dossiers') is null then
    raise exception 'bo1_socle : la base n''a pas L2/L13 (demandes, parcours, courrier). Arrêt sans rien écrire.';
  end if;
  if to_regclass('public.deuil_dossiers') is null or to_regprocedure('public.mes_appels_deuil()') is null then
    raise exception 'bo1_socle : la base n''a pas L5 et v9_integ2_correctifs. Arrêt sans rien écrire.';
  end if;
  if to_regprocedure('public.niveau_demande(uuid)') is null or to_regprocedure('public.traite_demande(uuid)') is null
     or to_regprocedure('public.voit_finances()') is null or to_regprocedure('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)') is null then
    raise exception 'bo1_socle : fonctions de droits attendues absentes. Arrêt.';
  end if;
  if to_regclass('public.pointages') is not null then
    raise notice 'bo1_socle : la table pointages (v8_volontaires_cours) existe ; le socle utilise temps_donne, sans la toucher.';
  end if;
end $garde$;

-- §1 Colonnes ajoutées à demandes et réglages -------------------------------------------------------------
alter table public.demandes add column if not exists issue text;
alter table public.demandes add column if not exists premiere_reponse_le timestamptz;
alter table public.demandes add column if not exists canal_prefere text;
alter table public.demandes add column if not exists creneau_prefere text;
alter table public.demandes drop constraint if exists demandes_issue_check;
alter table public.demandes add constraint demandes_issue_check
  check (issue is null or issue in ('reglee','orientee','sans_nouvelles','annulee','hors_champ'));
alter table public.demandes drop constraint if exists demandes_canal_prefere_check;
alter table public.demandes add constraint demandes_canal_prefere_check check (canal_prefere is null or canal_prefere in ('appel','message'));
alter table public.demandes drop constraint if exists demandes_creneau_prefere_check;
alter table public.demandes add constraint demandes_creneau_prefere_check check (char_length(creneau_prefere) <= 60);

insert into public.reglages (cle, valeur, libelle) values
  ('bo_cloture_par_bilan', 'non', 'Clôture des demandes par le bilan seulement (oui quand les nouveaux écrans sont en ligne)'),
  ('bo_forfait_message_min', '5', 'Temps compté pour une réponse écrite à une famille (minutes)'),
  ('bo_forfait_appel_joint_min', '15', 'Temps compté pour un appel abouti de la permanence décès (minutes)'),
  ('bo_forfait_appel_non_joint_min', '5', 'Temps compté pour un appel sans réponse (minutes)'),
  ('bo_delai_reponse_h', '48', 'Première réponse visée (heures ouvrées)'),
  ('bo_delai_reponse_urgent_h', '4', 'Première réponse visée, demande urgente (heures)'),
  ('bo_delai_reponse_deuil_h', '3', 'Première réponse visée, deuil (heures)'),
  ('bo_seuil_interne', '3', 'Sous ce nombre, un chiffre interne est caché (« moins de 3 »)'),
  ('bo_seuil_public', '5', 'Sous ce nombre, un chiffre public n''est jamais publié (jamais moins de 5)'),
  -- vérification du 28/12 : un seul chemin pour écrire à la famille, heures comptées seules plafonnées
  ('bo_envoi_par_reponse', 'non', 'L''équipe écrit à la famille seulement par « Répondre » (oui quand les nouveaux écrans sont en ligne)'),
  ('bo_auto_max_min', '60', 'Au-delà de cette durée (minutes), une durée notée par soi-même attend une validation'),
  ('bo_auto_max_jour_min', '480', 'Au-delà de ce total par jour (minutes), le temps compté tout seul attend une validation')
on conflict (cle) do nothing;

-- §2 Référentiels ------------------------------------------------------------------------------------------

-- 2.1 Le code couleur : une couleur + une icône + un mot par type de chose (maquettes, commun.css « ty-* »)
create table if not exists public.bo_types (
  cle text primary key,
  mot text not null,
  aide text,
  couleur text not null,        -- jeton de couleur (latérite, indigo, mil, mangrove, karité, prune, rizière, nuit)
  classe text not null,         -- classe CSS des maquettes (ty-urgence, ty-appel…)
  icone text not null,
  ordre smallint not null
);
insert into public.bo_types (cle, mot, aide, couleur, classe, icone, ordre) values
  ('urgence',     'Urgence, deuil', 'en premier',            'laterite', 'ty-urgence',   'alerte',     1),
  ('point_suivi', 'Point de suivi', 'appel à une famille',   'indigo',   'ty-appel',     'telephone',  2),
  ('rdv',         'Rendez-vous',    'à heure fixe',          'mil',      'ty-rdv',       'horloge',    3),
  ('orienter',    'Orienter',       'vers un service',       'mangrove', 'ty-orienter',  'boussole',   4),
  ('relais',      'Relais',         'd''un autre pôle',      'karite',   'ty-relais',    'relais',     5),
  ('mobiliser',   'Mobiliser',      'annonce, anciens',      'prune',    'ty-mobiliser', 'groupe',     6),
  ('lire',        'À lire',         'la famille a avancé',   'riziere',  'ty-lire',      'coche',      7),
  ('expliquer',   'Expliquer',      'guide, fiche',          'nuit',     'ty-expliquer', 'livre',      8)
on conflict (cle) do update set mot = excluded.mot, aide = excluded.aide, couleur = excluded.couleur,
  classe = excluded.classe, icone = excluded.icone, ordre = excluded.ordre;

-- 2.2 Modèles de besoins, de démarches et d'accompagnement, par guide (écrits par la maison, relus par le pôle)
create table if not exists public.besoins_modeles (
  cle text primary key,
  guide_cle text not null references public.guides(cle) on delete cascade,
  options text[] not null default '{}',     -- options du guide qui créent ce besoin ; vide = toujours
  libelle text not null check (char_length(libelle) between 3 and 120),
  libelle_famille text check (char_length(libelle_famille) <= 120),
  sous_titre text check (char_length(sous_titre) <= 200),
  regle_quand text not null check (char_length(regle_quand) between 5 and 300),
  a_savoir text check (char_length(a_savoir) <= 400),
  a_la_maison boolean not null default false,  -- « Ici, c'est elle qui choisit, et la maison qui fait »
  ordre smallint not null default 1,
  statut text not null default 'propose' check (statut in ('propose','valide','archive')),
  actif boolean not null default true,
  maj_le timestamptz not null default now()
);
create table if not exists public.demarches_modeles (
  cle text primary key,
  besoin_cle text not null references public.besoins_modeles(cle) on delete cascade,
  ordre smallint not null,
  libelle text not null check (char_length(libelle) between 3 and 200),
  libelle_famille text check (char_length(libelle_famille) <= 200),
  comment_faire text check (char_length(comment_faire) <= 600),
  a_dire text check (char_length(a_dire) <= 300),            -- information à dire, sans question (ex. la mairie avant le religieux)
  ne_rien_noter text check (char_length(ne_rien_noter) <= 200), -- ex. la lettre de dot : rien n'est noté
  question text check (char_length(question) <= 200),
  options text[] not null default '{}',
  etat_initial text not null default 'a_faire' check (etat_initial in ('a_faire','plus_tard')),
  bonne_nouvelle text check (bonne_nouvelle in ('presentations','date_mariage','mariage','naissance','bapteme','resultat')),
  fiche_cle text references public.fiches_demarches(cle) on delete set null,
  guichet text check (char_length(guichet) <= 400),
  unique (besoin_cle, ordre)
);
create table if not exists public.accompagnement_modeles (
  cle text primary key,
  besoin_cle text not null references public.besoins_modeles(cle) on delete cascade,
  ordre smallint not null,
  type text not null check (type in ('expliquer','orienter','point_suivi','mobiliser','relais','rdv')),
  libelle text not null check (char_length(libelle) between 3 and 200),
  detail text check (char_length(detail) <= 300),
  libelle_famille text check (char_length(libelle_famille) <= 300),
  question text check (char_length(question) <= 300),
  condition text check (char_length(condition) <= 120),     -- « Seulement si… » : proposé en « si besoin »
  pole_relais text references public.poles(id),
  fiche_cle text references public.fiches_demarches(cle) on delete set null,
  delai_jours smallint not null default 2 check (delai_jours between 0 and 400),
  unique (besoin_cle, ordre)
);

-- 2.3 Phrases famille : chaque option du guide a une phrase, pour « Ce que vous nous avez dit » ({dit})
create table if not exists public.phrases_famille (
  guide_cle text not null references public.guides(cle) on delete cascade,
  option text not null,          -- texte exact de l'option, ou '__objet__' / '__ouverture__'
  phrase text not null check (char_length(phrase) between 2 and 200),
  primary key (guide_cle, option)
);

-- 2.4 Règles de la « prochaine chose » (03 §4.2, adaptées au mode relais). La première règle vraie l'emporte.
create table if not exists public.regles_prochaine_chose (
  code text primary key,
  ordre smallint not null unique,
  quand text not null,           -- en clair, pour l'équipe
  titre text not null,           -- gabarit : {prenom} {n} {libelle} {quand} {pole} {question} {creneau}
  raison text,
  bouton text not null,
  type text not null references public.bo_types(cle),
  c_est_a text not null check (c_est_a in ('nous','famille','pole','organisme')),
  actif boolean not null default true
);
insert into public.regles_prochaine_chose (code, ordre, quand, titre, raison, bouton, type, c_est_a) values
  ('urgence_sans_contact', 10, 'Urgente ou deuil, et personne n''a encore parlé à la famille',
     'Appeler {prenom} maintenant', 'Demande urgente : lui dire quoi faire dans les premières heures.', 'Appeler {prenom}', 'urgence', 'nous'),
  ('sans_referent', 20, 'Personne ne suit la demande',
     'La prendre', 'Personne ne la suit encore. Le plan d''accompagnement est déjà proposé.', 'Je m''en occupe', 'lire', 'nous'),
  ('plan_a_valider', 30, 'Des tâches proposées attendent d''être validées',
     'Valider le plan ({n} propositions)', 'Le plan proposé par le guide : gardez ce qui sert, retirez le reste.', 'Valider le plan', 'expliquer', 'nous'),
  ('famille_a_repondu', 40, 'La famille a écrit depuis notre dernier contact',
     'Lire sa réponse', '{prenom} a écrit {quand}.', 'Lire', 'lire', 'nous'),
  ('prefere_appel', 50, 'Elle préfère être appelée et aucun appel n''a abouti',
     'Appeler {prenom}', 'Elle a demandé qu''on l''appelle plutôt.', 'Appeler {prenom}', 'point_suivi', 'nous'),
  ('premiere_reponse', 60, 'Aucune première réponse depuis 48 heures ouvrées',
     'Lui répondre', 'Sa demande attend une première réponse depuis {quand}.', 'Répondre', 'lire', 'nous'),
  ('famille_bloquee', 70, 'Une démarche est bloquée et aucune aide n''est prévue',
     'Une aide à donner : {libelle}', 'Elle bloque depuis {quand}. Expliquer, orienter ou mobiliser.', 'Orienter', 'orienter', 'nous'),
  ('point_du_jour', 80, 'Un point de suivi est prévu aujourd''hui ou en retard',
     'Faire le point avec {prenom} {creneau}', '{question}', 'Appeler {prenom}', 'point_suivi', 'nous'),
  ('famille_a_avance', 90, 'La famille a coché une étape depuis le dernier point',
     'La féliciter : {libelle}', 'Elle a coché {quand}, dans son espace.', 'La féliciter', 'lire', 'nous'),
  ('tache_due', 100, 'Une tâche de l''équipe est due aujourd''hui ou en retard',
     '{libelle}', 'Prévu {quand}.', 'C''est fait', 'expliquer', 'nous'),
  ('tout_regle', 110, 'Tous les besoins sont réglés, orientés ou sans objet',
     'Terminer avec le bilan', 'Chaque besoin a sa réponse.', 'Terminer', 'expliquer', 'nous'),
  ('attente_relais', 120, 'Un relais est en cours dans un autre pôle',
     'Rien à faire : le pôle {pole} répond {quand}', 'Relais demandé au pôle {pole}.', 'Relancer le pôle', 'relais', 'pole'),
  ('attente_organisme', 130, 'La famille attend la réponse d''un service vers lequel on l''a orientée',
     'Rien à faire avant {quand} : retour de l''orientation', 'Orientée vers {libelle}.', 'Faire le point maintenant', 'orienter', 'organisme'),
  ('tache_a_venir', 135, 'La prochaine chose est une tâche de l''équipe, prévue plus tard',
     'Prochaine tâche : {libelle}', 'Prévue {quand}.', 'Le faire maintenant', 'expliquer', 'nous'),
  ('attente_famille', 140, 'C''est à la famille ; un point est prévu plus tard',
     'Rien à faire avant {quand} : prochain point', '{question}', 'Faire le point maintenant', 'point_suivi', 'famille'),
  ('sans_date', 150, 'Aucun prochain point daté (jamais 14 jours sans contact)',
     'Fixer le prochain point avec {prenom}', 'Une demande ouverte a toujours un prochain point daté.', 'Fixer un point', 'point_suivi', 'nous')
on conflict (code) do update set ordre = excluded.ordre, quand = excluded.quand, titre = excluded.titre, raison = excluded.raison,
  bouton = excluded.bouton, type = excluded.type, c_est_a = excluded.c_est_a;

-- §3 Tables du travail quotidien ---------------------------------------------------------------------------

-- 3.1 Les besoins d'une demande : l'unité de travail
create table if not exists public.demande_besoins (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  cle text not null,                         -- clé du modèle (mariage:demande…) ou 'opt:<md5>' / 'libre:<n>'
  modele_cle text references public.besoins_modeles(cle) on delete set null,
  option_guide text check (char_length(option_guide) <= 200),
  libelle text not null check (char_length(libelle) between 3 and 120),
  libelle_famille text check (char_length(libelle_famille) <= 120),
  sous_titre text check (char_length(sous_titre) <= 200),
  regle_quand text not null check (char_length(regle_quand) between 5 and 300),
  a_savoir text check (char_length(a_savoir) <= 400),
  a_la_maison boolean not null default false,
  pole_id text references public.poles(id),
  ordre smallint not null default 1,
  etat text not null default 'a_traiter' check (etat in ('a_traiter','en_cours','regle','oriente','abandonne')),
  resultat text check (resultat in ('abouti_aide','fait_seule','regle','oriente_ailleurs','plus_besoin','pas_abouti')),
  resultat_note text check (char_length(resultat_note) <= 300),
  regle_le timestamptz,
  source text not null default 'guide' check (source in ('guide','equipe')),
  cree_par uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  unique (demande_id, cle)
);
create index if not exists demande_besoins_demande on public.demande_besoins (demande_id, ordre);

-- 3.2 Les démarches de la famille (ce qu'ELLE fait)
create table if not exists public.demarches_famille (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  besoin_id uuid not null references public.demande_besoins(id) on delete cascade,
  modele_cle text references public.demarches_modeles(cle) on delete set null,
  ordre smallint not null default 1,
  libelle text not null check (char_length(libelle) between 3 and 200),
  libelle_famille text check (char_length(libelle_famille) <= 200),
  comment_faire text check (char_length(comment_faire) <= 600),
  a_dire text check (char_length(a_dire) <= 300),
  ne_rien_noter text check (char_length(ne_rien_noter) <= 200),
  question text check (char_length(question) <= 200),
  options text[] not null default '{}',
  reponse text check (char_length(reponse) <= 80),
  etat text not null default 'a_faire' check (etat in ('a_faire','en_cours','fait','bloque','plus_tard')),
  bloque_motif text check (char_length(bloque_motif) <= 200),
  fiche_cle text references public.fiches_demarches(cle) on delete set null,
  service_id uuid references public.services_exterieurs(id) on delete set null,
  guichet text check (char_length(guichet) <= 400),
  lien text check (lien is null or lien ~ '^https://'),
  bonne_nouvelle text check (bonne_nouvelle in ('presentations','date_mariage','mariage','naissance','bapteme','resultat')),
  visible_famille boolean not null default true,
  coche_par uuid references public.profils(id) on delete set null,
  coche_le timestamptz,
  coche_source text check (coche_source in ('famille','equipe','point')),
  annule_le timestamptz,
  cree_par uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  check (reponse is null or reponse = any(options))
);
create index if not exists demarches_famille_besoin on public.demarches_famille (besoin_id, ordre);
create index if not exists demarches_famille_demande on public.demarches_famille (demande_id);

-- 3.3 L'accompagnement : les tâches typées de l'équipe (« Comment on l'accompagne »)
create table if not exists public.accompagnement (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  besoin_id uuid references public.demande_besoins(id) on delete set null,
  modele_cle text references public.accompagnement_modeles(cle) on delete set null,
  type text not null check (type in ('expliquer','orienter','point_suivi','mobiliser','relais','rdv','appel','deplacement')),
  libelle text not null check (char_length(libelle) between 3 and 200),
  detail text check (char_length(detail) <= 400),
  libelle_famille text check (char_length(libelle_famille) <= 300),
  visible_famille boolean not null default false,
  etat text not null default 'a_faire' check (etat in ('propose','si_besoin','a_faire','fait','annule')),
  condition text check (char_length(condition) <= 120),
  responsable_id uuid references public.profils(id) on delete set null,
  echeance timestamptz,
  creneau text check (char_length(creneau) <= 60),
  question text check (char_length(question) <= 300),
  fiche_cle text references public.fiches_demarches(cle) on delete set null,
  service_id uuid references public.services_exterieurs(id) on delete set null,
  niveau_orientation text check (niveau_orientation in ('informer','diriger','accompagner','faire_avec')),
  retour_prevu_le date,
  pole_relais text references public.poles(id),
  relais_profil_id uuid references public.profils(id) on delete set null,   -- relais nominatif (avocate)
  relais_statut text check (relais_statut in ('envoye','accepte','pas_possible','fait')),
  relais_reponse text check (char_length(relais_reponse) <= 600),
  relais_motif text check (char_length(relais_motif) <= 200),
  lieu text check (char_length(lieu) <= 120),
  rdv_le timestamptz,
  exceptionnel_motif text check (char_length(exceptionnel_motif) <= 200),
  accord_famille boolean not null default false,
  personnes smallint check (personnes between 0 and 500),
  duree_min smallint check (duree_min between 1 and 720),
  km smallint check (km between 0 and 2000),
  compte_rendu text check (char_length(compte_rendu) <= 1000),
  resultat text check (resultat in ('fait','en_attente','accorde','refuse','non_eligible','delai_trop_long','injoignable',
                                    'coordonnees_fausses','personne_refuse','sans_objet')),
  proposee boolean not null default false,
  cree_par uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  fait_par uuid references public.profils(id) on delete set null,
  fait_le timestamptz,
  check (type not in ('appel','deplacement') or exceptionnel_motif is not null),   -- la maison ne se déplace pas à la place de la famille
  check (type <> 'relais' or pole_relais is not null),
  check (not (type = 'appel' and service_id is not null) or accord_famille)
);
create index if not exists accompagnement_demande on public.accompagnement (demande_id, etat);
create index if not exists accompagnement_responsable on public.accompagnement (responsable_id, etat, echeance);
create index if not exists accompagnement_relais on public.accompagnement (pole_relais, relais_statut) where type = 'relais';

-- 3.4 « Faire le point » : un appel ou un point avec la famille
create table if not exists public.points_suivi (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  accompagnement_id uuid references public.accompagnement(id) on delete set null,
  canal text not null default 'telephone' check (canal in ('telephone','sur_place','visio')),
  resultat text not null check (resultat in ('jointe','pas_jointe','message_laisse')),
  essai smallint not null default 1 check (essai between 1 and 9),
  duree_min smallint check (duree_min between 1 and 240),
  demarches jsonb not null default '[]',     -- [{id, avant, apres}] : ce que l'appel a coché
  reponses jsonb not null default '[]',      -- [{id, reponse}] : questions des démarches
  aides uuid[] not null default '{}',        -- accompagnement créé pendant le point (relais, orientation…)
  aide text check (char_length(aide) <= 300),
  prochain_point_le timestamptz,
  prochain_creneau text check (char_length(prochain_creneau) <= 60),
  phrase text check (char_length(phrase) <= 400),
  par uuid references public.profils(id) on delete set null default auth.uid(),
  le timestamptz not null default now()
);
create index if not exists points_suivi_demande on public.points_suivi (demande_id, le desc);
create index if not exists points_suivi_par on public.points_suivi (par, le);

-- 3.5 Accords de la famille (partage avec un pôle, annonce, témoignage, appel à un service…)
create table if not exists public.demande_accords (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  objet text not null check (objet in ('partage_pole','annonce','temoignage','appel_service','prevenir_anciens')),
  precision text check (char_length(precision) <= 120),
  moyen text not null check (moyen in ('appel','ecrit','sur_place','espace')),
  donne_le timestamptz not null default now(),
  note_par uuid references public.profils(id) on delete set null default auth.uid(),
  retire_le timestamptz
);
create index if not exists demande_accords_demande on public.demande_accords (demande_id, objet);

-- 3.6 Le journal de la demande (chronologie), sans doublon
create table if not exists public.demande_journal (
  id bigint generated always as identity primary key,
  demande_id uuid not null references public.demandes(id) on delete cascade,
  le timestamptz not null default now(),
  type text not null check (type in ('recue','prise','confiee','besoin','demarche','point','point_manque','aide','relais',
                                     'orientation','message_envoye','reponse_famille','annonce','bilan','avis','temoignage','etat','plan')),
  cle text not null,
  resume text check (char_length(resume) <= 200),
  acteur_id uuid references public.profils(id) on delete set null,
  acteur text not null default 'equipe' check (acteur in ('famille','equipe','systeme')),
  visible_famille boolean not null default false,
  objet_id uuid,
  unique (demande_id, cle)
);
create index if not exists demande_journal_demande on public.demande_journal (demande_id, le desc);

-- 3.7 Bilan de clôture, avis et témoignage
create table if not exists public.bilans_demande (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid unique references public.demandes(id) on delete set null,
  foyer_id uuid,
  pole_id text, service_id text, motif_cle text,
  deuil boolean not null default false,
  sante boolean not null default false,
  clos_le timestamptz not null default now(),
  clos_par uuid references public.profils(id) on delete set null,
  resultat text not null check (resultat in ('regle','en_partie','confie','pas_abouti','plus_besoin')),
  issue text check (issue in ('reglee','orientee','sans_nouvelles','annulee','hors_champ')),
  chiffres jsonb not null default '{}',
  chiffres_corriges boolean not null default false,
  corrections jsonb,
  personnes_aidees smallint check (personnes_aidees between 1 and 50),
  phrase text check (char_length(phrase) <= 300),
  ce_qu_on_retient text check (char_length(ce_qu_on_retient) <= 300),
  histoire_proposee boolean not null default false,
  premiere_reponse_h numeric(7,1),
  avis text check (avis in ('content','moyen','pas_content')),
  avis_le timestamptz, avis_demande_le timestamptz, avis_relance_le timestamptz,
  avis_mot text check (char_length(avis_mot) <= 600),
  anonymise_le timestamptz
);
create table if not exists public.temoignages (
  id uuid primary key default gen_random_uuid(),
  bilan_id uuid references public.bilans_demande(id) on delete set null,
  demande_id uuid references public.demandes(id) on delete set null,
  auteur_id uuid references public.profils(id) on delete set null,
  texte_famille text not null check (char_length(texte_famille) between 2 and 600),
  texte_publie text check (char_length(texte_publie) <= 800),
  forme text not null default 'anonyme' check (forme in ('anonyme','prenom')),
  accord_publication_le timestamptz,
  valide_famille_le timestamptz,
  statut text not null default 'interne' check (statut in ('interne','propose','valide_famille','publie','retire')),
  publie_le timestamptz, publie_par uuid references public.profils(id) on delete set null,
  retire_le timestamptz,
  cree_le timestamptz not null default now(),
  check (statut not in ('valide_famille','publie') or (accord_publication_le is not null and valide_famille_le is not null))
);

-- 3.8 Mon engagement : taux, temps donné, frais avancés
create table if not exists public.valorisation_taux (
  valable_du date primary key,
  taux_horaire numeric(6,2) not null check (taux_horaire > 0),
  source text not null check (char_length(source) between 3 and 300),
  saisi_par uuid references public.profils(id) on delete set null default auth.uid(),
  saisi_le timestamptz not null default now()
);
insert into public.valorisation_taux (valable_du, taux_horaire, source) values
  ('2026-10-04', 12.31, 'SMIC horaire brut au 1er janvier 2026 (Service-Public.fr)'),
  ('2026-12-01', 12.51, 'SMIC horaire brut depuis le 1er décembre 2026, décret du 25/11/2026 (Service-Public.fr A17008)')
on conflict (valable_du) do nothing;

create table if not exists public.temps_donne (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid not null references public.profils(id) on delete cascade,
  le date not null default ((now() at time zone 'Europe/Paris')::date),
  minutes smallint not null check (minutes between 1 and 720),
  nature text not null check (nature in ('accompagnement','reponse_ecrite','permanence_deces','permanence','bureau','forum','autre')),
  libelle text check (char_length(libelle) <= 120),
  source text not null default 'manuel' check (source in ('auto','manuel')),
  origine text unique,                       -- 'point:<id>', 'acc:<id>', 'msg:<id>', 'perm:<id>' : jamais compté deux fois
  demande_id uuid references public.demandes(id) on delete set null,
  statut text not null default 'a_valider' check (statut in ('compte','a_valider','valide','refuse')),
  paye boolean not null default false,       -- heures rémunérées : jamais valorisées
  valide_par uuid references public.profils(id) on delete set null,
  valide_le timestamptz,
  cree_le timestamptz not null default now()
);
create index if not exists temps_donne_profil on public.temps_donne (profil_id, le);

create table if not exists public.frais_avances (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid not null references public.profils(id) on delete cascade default auth.uid(),
  le date not null default ((now() at time zone 'Europe/Paris')::date),
  montant numeric(8,2) not null check (montant > 0 and montant <= 2000),
  libelle text not null check (char_length(libelle) between 2 and 120),
  justificatif text check (char_length(justificatif) <= 300),   -- la « pièce » : chemin dans le seau « justificatifs », <profil>/…
  nature text not null default 'autre' check (nature in ('transport','impression','fournitures','repas','telephone','autre')),
  pole_id text references public.poles(id),
  demande_id uuid references public.demandes(id) on delete set null,
  depense_id uuid references public.depenses(id) on delete set null,  -- posé par le lot Finances quand le frais validé devient une dépense
  statut text not null default 'en_attente' check (statut in ('en_attente','ticket_demande','valide','rembourse','refuse')),
  decide_par uuid references public.profils(id) on delete set null,
  decide_le timestamptz,
  motif text check (char_length(motif) <= 200),
  rembourse_le date,
  cree_le timestamptz not null default now()
);
create index if not exists frais_avances_profil on public.frais_avances (profil_id, le);
-- vérification du 28/12 : 150 € ou plus = deux accords de deux personnes différentes (08-FINANCES § 2.10, décision du 28/12 à 2 h 03)
alter table public.frais_avances add column if not exists accord1_par uuid references public.profils(id) on delete set null;
alter table public.frais_avances add column if not exists accord1_le timestamptz;

-- 3.9 Agrégats figés chaque mois (« La maison en chiffres »)
create table if not exists public.impact_mois (
  mois date not null,
  pole_id text not null default 'tous',
  indicateur text not null,
  valeur numeric not null,
  financier boolean not null default false,
  fige_le timestamptz not null default now(),
  primary key (mois, pole_id, indicateur)
);

-- 3.10 Annonces « bonne nouvelle » (membres seulement, jamais publiques)
create table if not exists public.annonces_bonne_nouvelle (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  demarche_id uuid references public.demarches_famille(id) on delete set null,
  nature text not null check (nature in ('presentations','date_mariage','mariage','naissance','bapteme','resultat')),
  etat text not null default 'demandee' check (etat in ('demandee','a_relire','validee','publiee','retiree')),
  niveau text not null default 'prenoms' check (niveau in ('prenoms','prenoms_village')),
  famille_de text check (char_length(famille_de) <= 60),
  prenoms text check (char_length(prenoms) <= 120),
  village text check (char_length(village) <= 80),
  texte text check (char_length(texte) <= 600),
  titre text check (char_length(titre) <= 120),
  date_evenement date,
  heure text check (char_length(heure) <= 20),
  lieu_large text check (char_length(lieu_large) <= 80),   -- département ou ville : jamais d'adresse exacte
  photo_accord boolean not null default false,
  publication_id uuid references public.publications(id) on delete set null,
  evenement_id uuid references public.evenements(id) on delete set null,
  demandee_par uuid references public.profils(id) on delete set null,
  demandee_le timestamptz not null default now(),
  valide_famille_le timestamptz,
  publiee_par uuid references public.profils(id) on delete set null,
  publiee_le timestamptz,
  retiree_le timestamptz,
  unique (demande_id, nature)
);

-- 3.11 Arrivées : « X a rejoint la maison » et coucous
create table if not exists public.arrivees (
  profil_id uuid primary key references public.profils(id) on delete cascade,
  annoncer boolean not null default true,
  montrer_nom boolean not null default true,
  montrer_famille boolean not null default true,
  montrer_village boolean not null default true,
  arrive_le timestamptz,
  notifiee_le timestamptz,
  maj_le timestamptz not null default now()
);
create table if not exists public.coucous (
  de uuid not null references public.profils(id) on delete cascade,
  a uuid not null references public.profils(id) on delete cascade,
  le timestamptz not null default now(),
  canal_id uuid references public.canaux(id) on delete set null,
  primary key (de, a),
  check (de <> a)
);

-- §4 Outils -------------------------------------------------------------------------------------------------

-- Une date en toutes lettres, avec le jour : « lundi 11 janvier », l'année seulement si ce n'est pas l'année en cours
create or replace function public._bo_date_mots(p date) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when p is null then null else
    (array['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'])[extract(dow from p)::int + 1] || ' '
    || case when extract(day from p) = 1 then '1er' else extract(day from p)::int::text end || ' '
    || (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from p)::int]
    || case when extract(year from p) <> extract(year from (now() at time zone 'Europe/Paris')) then ' ' || extract(year from p)::int::text else '' end
  end $$;

create or replace function public._bo_jour_mots(p timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  select public._bo_date_mots((p at time zone 'Europe/Paris')::date) $$;

-- « à 18 heures », « à 18 heures 30 », « à midi »
create or replace function public._bo_heure_mots(p timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when p is null then null else
    case when extract(hour from p at time zone 'Europe/Paris') = 12 then 'à midi'
         else 'à ' || extract(hour from p at time zone 'Europe/Paris')::int || ' heures' end
    || case when extract(minute from p at time zone 'Europe/Paris') = 0 then ''
            else ' ' || lpad(extract(minute from p at time zone 'Europe/Paris')::int::text, 2, '0') end
  end $$;

-- « aujourd'hui », « hier », « il y a 3 jours », « demain », « lundi 25 janvier »
create or replace function public._bo_quand(p timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  with x as (select (p at time zone 'Europe/Paris')::date - (now() at time zone 'Europe/Paris')::date as n)
  select case when p is null then null
              when n = 0 then 'aujourd''hui' when n = -1 then 'hier' when n = 1 then 'demain'
              when n < -1 then 'il y a ' || (-n) || ' jours'
              else 'le ' || public._bo_jour_mots(p) end from x $$;

-- Prénom d'un profil (premier mot, capitalisé)
create or replace function public._bo_prenom(p uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select nullif(initcap(split_part(btrim(coalesce(prenom, '')), ' ', 1)), '') from profils where id = p $$;

-- Gabarit simple : remplace {cle} par la valeur (vide si absente)
create or replace function public._bo_gabarit(p_texte text, p_valeurs jsonb) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare r record; t text := coalesce(p_texte, '');
begin
  for r in select key, value from jsonb_each_text(coalesce(p_valeurs, '{}'::jsonb)) loop
    t := replace(t, '{' || r.key || '}', coalesce(r.value, ''));
  end loop;
  t := regexp_replace(t, '\{[a-z_0-9]+\}', '', 'g');
  return btrim(regexp_replace(t, '\s{2,}', ' ', 'g'));
end $$;

-- Garde des textes libres de l'équipe et de la famille : rien d'interdit, ni dot chiffrée
create or replace function public._bo_garde_texte(p text) returns void
language plpgsql stable set search_path = public, pg_temp as $$
declare s text;
begin
  if p is null or btrim(p) = '' then return; end if;
  if _numero_sensible(p) then
    raise exception using message = 'Ce texte contient ce qui ressemble à un numéro de compte ou de sécurité sociale. La maison ne les note jamais.', hint = 'dk_texte_interdit';
  end if;
  if _libelle_interdit(p) or _message_interdit(p) then
    raise exception using message = 'Cette phrase touche à un sujet qu''on ne note jamais (religion, nationalité, titre de séjour, RIB, sécurité sociale). Reformulez.', hint = 'dk_texte_interdit';
  end if;
  s := lower(translate(p, 'ÀÂÄÉÈÊËÎÏÔÖÙÛÜÇàâäéèêëîïôöùûüç', 'AAAEEEEIIOOUUUCaaaeeeeiioouuuc'));
  if s ~ '\mdots?\M' and (s ~ '[0-9]' or s ~ '(€|\meuros?\M|\mf ?cfa\M|\mcfa\M|\mmontant)') then
    raise exception using message = 'La dot reste l''affaire des familles : ni son contenu ni ses montants ne sont notés dans l''application.', hint = 'dk_texte_interdit';
  end if;
end $$;

-- Heure calme (21 h – 8 h, heure de Paris)
create or replace function public._bo_nuit(p timestamptz) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select p is not null and (extract(hour from p at time zone 'Europe/Paris') >= 21 or extract(hour from p at time zone 'Europe/Paris') < 8) $$;

-- Fin de journée de Paris (pour « dû aujourd'hui »)
create or replace function public._bo_fin_du_jour() returns timestamptz
language sql stable set search_path = public, pg_temp as $$
  select (((now() at time zone 'Europe/Paris')::date + 1)::timestamp) at time zone 'Europe/Paris' $$;

-- Valeur d'un réglage numérique
create or replace function public._bo_reglage_int(p_cle text, p_defaut int) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select case when valeur ~ '^[0-9]+$' then valeur::int end from reglages where cle = p_cle), p_defaut) $$;

-- Taux de valorisation à une date
create or replace function public._bo_taux_au(p date) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select taux_horaire from valorisation_taux where valable_du <= coalesce(p, current_date) order by valable_du desc limit 1 $$;

-- Vérification du 28/12 : le temps compté tout seul ne se valide pas par soi-même au-delà du raisonnable.
-- Une durée notée par la personne (tâche, point) au-delà de bo_auto_max_min, ou tout ce qui dépasse bo_auto_max_jour_min
-- dans la journée, attend une validation (direction du pôle ou trésorerie, jamais soi-même).
create or replace function public._bo_statut_auto(p_profil uuid, p_le date, p_minutes int, p_declare boolean) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_declare and coalesce(p_minutes, 0) > _bo_reglage_int('bo_auto_max_min', 60) then 'a_valider'
              when coalesce((select sum(t.minutes) from temps_donne t where t.profil_id = p_profil and t.le = p_le
                               and t.source = 'auto' and t.statut = 'compte'), 0) + coalesce(p_minutes, 0)
                   > _bo_reglage_int('bo_auto_max_jour_min', 480) then 'a_valider'
              else 'compte' end $$;

-- La personne connectée travaille sur la demande (référent en poste ou membre du pôle, hors jeune relève)
create or replace function public._bo_equipe(p_demande uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(traite_demande(p_demande), false) $$;

-- Délai visé pour la première réponse, en heures
create or replace function public._bo_objectif_h(d public.demandes) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select case when _est_deuil(d) then _bo_reglage_int('bo_delai_reponse_deuil_h', 3)
              when coalesce(d.urgente, false) then _bo_reglage_int('bo_delai_reponse_urgent_h', 4)
              else _bo_reglage_int('bo_delai_reponse_h', 48) end $$;

-- Première réponse humaine : posée une fois
create or replace function public._bo_premiere_reponse(p_demande uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update demandes set premiere_reponse_le = now() where id = p_demande and premiere_reponse_le is null $$;

-- §5 Le journal de la demande (chronologie automatique, sans doublon) -------------------------------------
create or replace function public._bo_noter(p_demande uuid, p_type text, p_cle text, p_resume text,
                                            p_visible boolean default false, p_objet uuid default null, p_acteur text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a text := p_acteur;
begin
  if p_demande is null then return; end if;
  if a is null then
    a := case when auth.uid() is null then 'systeme'
              when exists (select 1 from demandes d where d.id = p_demande and d.auteur_id = auth.uid()) then 'famille'
              else 'equipe' end;
  end if;
  insert into demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille, objet_id)
  values (p_demande, p_type, left(p_cle, 200), left(p_resume, 200), auth.uid(), a, coalesce(p_visible, false), p_objet)
  on conflict (demande_id, cle) do nothing;
end $$;

-- Démarches : un fait par changement d'état et par jour (cocher, décocher, recocher le même jour = une ligne)
create or replace function public._bo_trg_demarche() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.etat is distinct from old.etat and new.annule_le is null then
    perform _bo_noter(new.demande_id, 'demarche',
      'demarche:' || new.id || ':' || new.etat || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
      left(coalesce(new.libelle_famille, new.libelle), 150) || ' : ' ||
        case new.etat when 'fait' then 'fait' when 'en_cours' then 'en cours' when 'bloque' then 'bloqué'
                      when 'plus_tard' then 'plus tard' else 'à faire' end,
      new.visible_famille, new.id, case new.coche_source when 'famille' then 'famille' else 'equipe' end);
  end if;
  return null;
end $$;
drop trigger if exists zz_bo_demarche on public.demarches_famille;
create trigger zz_bo_demarche after update on public.demarches_famille for each row execute function public._bo_trg_demarche();

-- Messages : « Message envoyé à la famille » / « La famille a répondu », sans jamais le contenu
create or replace function public._bo_trg_message() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; equipe boolean; m int;
begin
  if coalesce(new.interne, false) then return null; end if;
  select * into d from demandes where id = new.demande_id;
  if d.id is null then return null; end if;
  equipe := new.auteur_id is distinct from d.auteur_id
            and exists (select 1 from pole_membres pm where pm.profil_id = new.auteur_id and pm.fonction <> 'jeune_releve');
  if equipe then
    insert into demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille, objet_id)
    values (d.id, 'message_envoye', 'msg:' || new.id, 'Message envoyé à la famille', new.auteur_id, 'equipe', true, new.id)
    on conflict do nothing;
    update demandes set premiere_reponse_le = coalesce(premiere_reponse_le, new.created_at) where id = d.id;
    m := _bo_reglage_int('bo_forfait_message_min', 5);
    insert into temps_donne (profil_id, le, minutes, nature, libelle, source, origine, demande_id, statut)
    values (new.auteur_id, (new.created_at at time zone 'Europe/Paris')::date, m, 'reponse_ecrite', 'Réponses écrites aux familles',
            'auto', 'msg:' || new.id, d.id, _bo_statut_auto(new.auteur_id, (new.created_at at time zone 'Europe/Paris')::date, m, false))
    on conflict (origine) do nothing;
  elsif new.auteur_id = d.auteur_id or _est_famille_demande(d.id) then
    insert into demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille, objet_id)
    values (d.id, 'reponse_famille', 'msg:' || new.id, 'La famille a écrit', new.auteur_id, 'famille', true, new.id)
    on conflict do nothing;
  end if;
  return null;
exception when others then
  raise log '_bo_trg_message : %', sqlerrm;   -- le journal ne bloque jamais un message
  return null;
end $$;
drop trigger if exists zz_bo_message on public.demande_messages;
create trigger zz_bo_message after insert on public.demande_messages for each row execute function public._bo_trg_message();

-- Demandes : reçue, prise, confiée, terminée
create or replace function public._bo_trg_demande() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform _bo_noter(new.id, 'recue', 'recue', 'Demande reçue', true, null, 'famille');
  else
    if new.referent_id is distinct from old.referent_id and new.referent_id is not null then
      perform _bo_noter(new.id, case when new.referent_id = auth.uid() then 'prise' else 'confiee' end,
        'referent:' || new.referent_id || ':' || to_char(now(), 'YYYYMMDDHH24MI'),
        case when new.referent_id = auth.uid() then coalesce(_bo_prenom(new.referent_id), 'Quelqu''un') || ' suit la demande'
             else 'Confiée à ' || coalesce(_bo_prenom(new.referent_id), 'un accompagnant') end, true, null, 'equipe');
    end if;
    if new.statut is distinct from old.statut and new.statut in ('resolue','close') then
      perform _bo_noter(new.id, 'etat', 'etat:' || new.statut || ':' || to_char(now(), 'YYYYMMDDHH24MI'),
        case when new.statut = 'resolue' then 'Demande réglée' else 'Demande fermée' end, true);
    end if;
  end if;
  return null;
exception when others then
  raise log '_bo_trg_demande : %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_bo_demande on public.demandes;
create trigger zz_bo_demande after insert or update of referent_id, statut on public.demandes for each row execute function public._bo_trg_demande();

-- Permanence décès : un appel compte dans le temps donné (forfait), une seule fois
create or replace function public._bo_trg_permanence() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.profil_id is not null then
    insert into temps_donne (profil_id, le, minutes, nature, libelle, source, origine, demande_id, statut)
    values (new.profil_id, (new.appele_le at time zone 'Europe/Paris')::date,
            case when new.joint then _bo_reglage_int('bo_forfait_appel_joint_min', 15) else _bo_reglage_int('bo_forfait_appel_non_joint_min', 5) end,
            'permanence_deces', 'Permanence décès', 'auto', 'perm:' || new.id, new.demande_id,
            _bo_statut_auto(new.profil_id, (new.appele_le at time zone 'Europe/Paris')::date,
              case when new.joint then _bo_reglage_int('bo_forfait_appel_joint_min', 15) else _bo_reglage_int('bo_forfait_appel_non_joint_min', 5) end, false))
    on conflict (origine) do nothing;
  end if;
  return null;
exception when others then raise log '_bo_trg_permanence : %', sqlerrm; return null;
end $$;
drop trigger if exists zz_bo_permanence on public.permanence_appels;
create trigger zz_bo_permanence after insert on public.permanence_appels for each row execute function public._bo_trg_permanence();

-- Vérification du 28/12 : un seul chemin pour écrire à la famille. Garde des messages écrits EN DIRECT par l'équipe
-- (écran actuel) : jamais un [à compléter] ni une dot chiffrée ; quand bo_envoi_par_reponse = 'oui', plus d'écriture
-- directe de l'équipe (seulement envoyer_reponse et les fonctions de la base). Fonction appelée avec les droits de la
-- personne (pas security definer) : current_user = 'authenticated' pour un écran, le propriétaire dans une fonction.
create or replace function public._bo_trg_message_garde() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare s text;
begin
  if current_user <> 'authenticated' or coalesce(new.interne, false) then return new; end if;
  if not exists (select 1 from demandes d where d.id = new.demande_id and d.auteur_id is distinct from auth.uid()) then return new; end if;
  if not lit_echanges_demande(new.demande_id) then return new; end if;
  if new.contenu ~* '\[\s*à compléter\s*\]' then
    raise exception using message = 'Il reste un [à compléter] dans votre message.', hint = 'dk_texte_interdit';
  end if;
  s := lower(translate(new.contenu, 'ÀÂÄÉÈÊËÎÏÔÖÙÛÜÇàâäéèêëîïôöùûüç', 'AAAEEEEIIOOUUUCaaaeeeeiioouuuc'));
  if s ~ '\mdots?\M' and (s ~ '[0-9]' or s ~ '(€|\meuros?\M|\mf ?cfa\M|\mcfa\M|\mmontant)') then
    raise exception using message = 'La dot reste l''affaire des familles : ni son contenu ni ses montants ne sont notés dans l''application.', hint = 'dk_texte_interdit';
  end if;
  if coalesce((select valeur from reglages where cle = 'bo_envoi_par_reponse'), 'non') = 'oui' then
    raise exception using message = 'Écrivez à la famille avec « Répondre » : le message part relu, avec le bon modèle.', hint = 'dk_envoi_par_reponse';
  end if;
  return new;
end $$;
drop trigger if exists zz_bo_message_garde on public.demande_messages;
create trigger zz_bo_message_garde before insert on public.demande_messages for each row execute function public._bo_trg_message_garde();

-- Vérification du 28/12 : la première réponse et l'issue ne s'écrivent que par la base (envoyer_reponse, faire_le_point,
-- clore_avec_bilan…), jamais en direct depuis un écran (sinon on pourrait embellir les délais et les résultats).
create or replace function public._bo_trg_demande_garde() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' then
    new.premiere_reponse_le := old.premiere_reponse_le;
    new.issue := old.issue;
  end if;
  return new;
end $$;
drop trigger if exists bo_demande_garde on public.demandes;
create trigger bo_demande_garde before update of premiere_reponse_le, issue on public.demandes for each row execute function public._bo_trg_demande_garde();

-- §6 Le guide mariage, en démarches de la famille (COUTUMES-MARIAGE.md, récit du président du 28/12, 0 h 41) ----
-- À relire avec le conseil des anciens. Statut « propose » : le pôle Solidarité valide. Rejouer ce fichier ne
-- réécrit pas un modèle déjà validé par le pôle. Jamais : la dot, ses montants, une question sur la religion.

-- Le guide mariage reçoit une option de besoin de plus : « Préparer la demande en mariage » (en tête).
update public.guides g
   set questions = (select jsonb_agg(case when q->>'id' = 'besoin' and not (q->'options') ? 'Préparer la demande en mariage'
                                          then jsonb_set(q, '{options}', '["Préparer la demande en mariage"]'::jsonb || (q->'options'))
                                          else q end order by o)
                      from jsonb_array_elements(g.questions) with ordinality as t(q, o))
 where g.cle = 'famille:mariage'
   and exists (select 1 from jsonb_array_elements(g.questions) q where q->>'id' = 'besoin'
               and not (q->'options') ? 'Préparer la demande en mariage');

insert into public.besoins_modeles as m (cle, guide_cle, options, libelle, libelle_famille, sous_titre, regle_quand, a_savoir, a_la_maison, ordre)
select * from (values
  ('mariage:demande', 'famille:mariage', array['Préparer la demande en mariage','Cérémonie coutumière / familiale'],
   'Préparer la demande en mariage', 'Préparer la demande en mariage',
   'Le guide de la maison, étape par étape. Les coutumes changent selon la famille d''en face.',
   'Réglé quand les dates sont fixées avec l''autre famille.',
   'La dot reste l''affaire des familles : la maison ne la négocie pas et n''en note ni le contenu ni les montants.', false, 1),
  ('mariage:mairie', 'famille:mariage', array['Comprendre le dossier de mairie','Transcription au Sénégal'],
   'La mairie, puis la transcription au Sénégal', 'La mairie, puis le consulat',
   'Démarches extérieures, faites par les futurs époux auprès de la mairie et du consulat.',
   'Réglé quand la famille a envoyé son dossier au consulat, ou n''en a plus besoin.',
   'Les papiers vont à la mairie et au consulat, jamais à la maison.', false, 2),
  ('mariage:salle', 'famille:mariage', array['Organisation, salle'],
   'Trouver une salle', 'Trouver une salle',
   'Avec les pistes de la maison, près de chez elle.',
   'Réglé quand la famille a choisi sa salle, ou décidé de faire à huis clos.',
   'La maison oriente : elle ne cherche, ne visite, ne réserve ni ne paie à la place de la famille.', false, 3),
  ('mariage:prevenir', 'famille:mariage', array['Informer la famille','Présence des anciens'],
   'Prévenir la famille et la communauté', 'Prévenir la famille et la communauté',
   'Ici, c''est elle qui choisit, et la maison qui fait.',
   'Réglé quand ceux qu''elle a choisis sont prévenus.',
   'Une annonce aux membres part seulement si la famille coche la case et relit le texte. Jamais sur le site public.', true, 4)
) v(cle, guide_cle, options, libelle, libelle_famille, sous_titre, regle_quand, a_savoir, a_la_maison, ordre)
where exists (select 1 from public.guides where cle = 'famille:mariage')
on conflict (cle) do update set options = excluded.options, libelle = excluded.libelle, libelle_famille = excluded.libelle_famille,
  sous_titre = excluded.sous_titre, regle_quand = excluded.regle_quand, a_savoir = excluded.a_savoir,
  a_la_maison = excluded.a_la_maison, ordre = excluded.ordre, maj_le = now()
  where m.statut = 'propose';

insert into public.demarches_modeles as m (cle, besoin_cle, ordre, libelle, libelle_famille, comment_faire, a_dire, ne_rien_noter, question, options, etat_initial, bonne_nouvelle, fiche_cle, guichet)
select v.cle, v.besoin_cle, v.ordre, v.libelle, v.libelle_famille, v.comment_faire, v.a_dire, v.ne_rien_noter, v.question, v.options, v.etat_initial, v.bonne_nouvelle,
       (select f.cle from public.fiches_demarches f where f.cle = v.fiche_cle), v.guichet
from (values
  ('mariage:demande:1', 'mariage:demande', 1, 'Le futur marié prévient ses parents', 'Le futur marié prévient ses parents',
   'Il annonce son souhait. Ses parents prennent les choses en main.', null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:demande:2', 'mariage:demande', 2, 'Réunir la délégation : deux oncles', 'Réunir la délégation',
   'Convoquez les oncles proches : les frères du père et la famille de la mère. Deux personnes vont rendre visite à la famille de la future épouse. Chez les Diola, ce sont les oncles qui font cette démarche. Si l''autre famille n''est pas de nos coutumes, on y va souvent avec les oncles, les frères et sœurs et les parents.',
   null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:demande:3', 'mariage:demande', 3, 'Choisir le narrateur', 'Choisir le narrateur',
   'Un proche qui connaît bien le futur marié et parle bien français. Il présente la famille et traduit pour les anciens quand l''autre famille ne parle pas notre langue.',
   null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:demande:4', 'mariage:demande', 4, 'Préparer les présents', 'Préparer les présents',
   'De la boisson, des dattes, un peu de cola, un peu d''argent. Selon la famille d''en face.', null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:demande:5', 'mariage:demande', 5, 'La première visite : se présenter', 'La première visite : se présenter',
   'Dites qui vous êtes, votre ethnie, votre famille. Emmenez vos anciens et le narrateur. On rappelle les coutumes, et la religion si les familles le souhaitent.',
   null, null, 'Souhaitez-vous un référent spirituel ou des anciens pour la cérémonie ?',
   array['Des anciens','Un référent spirituel','Les deux','Pas pour l''instant'], 'a_faire', 'presentations', null, null),
  ('mariage:demande:6', 'mariage:demande', 6, 'Recevoir la lettre de dot, se concerter', 'Recevoir la lettre de dot, vous concerter',
   'La famille de la future épouse vous remet une lettre. Avez-vous les moyens ? Faut-il en parler ? Avec une autre ethnie, en général, on ne négocie pas : on regarde et on voit. Puis on donne la réponse.',
   null, 'La lettre reste chez vous. Ni son contenu ni les montants ne sont notés dans l''application.', null, array[]::text[], 'plus_tard', null, null, null),
  ('mariage:demande:7', 'mariage:demande', 7, 'Déposer ce qu''on apporte, donner la réponse', 'Déposer ce que vous apportez, donner la réponse',
   'Cadeaux, fleurs, argent, déposés devant la famille. Selon la coutume d''en face, vos accompagnants préparent un peu d''argent symbolique pour les neveux et nièces de la future épouse.',
   null, null, null, array[]::text[], 'plus_tard', null, null, null),
  ('mariage:demande:8', 'mariage:demande', 8, 'Faire le compte rendu à la famille', 'Faire le compte rendu',
   'À vos parents, à la famille et à la maison : comment ça s''est passé, et la date de retour annoncée.', null, null, null, array[]::text[], 'plus_tard', null, null, null),
  ('mariage:demande:9', 'mariage:demande', 9, 'Fixer les dates : coutumier, religieux si souhaité, mairie', 'Fixer les dates',
   'Par lettre ou par appel : la cérémonie coutumière, la religieuse si vous le souhaitez, et la mairie. S''il le faut, le chef spirituel et de quel côté il vient.',
   'En France, la mairie passe avant toute cérémonie religieuse.', null, null, array[]::text[], 'plus_tard', 'date_mariage', null, null),
  ('mariage:mairie:1', 'mariage:mairie', 1, 'Choisir la date de la mairie', 'Choisir la date de la mairie',
   'Certains se marient à la mairie le même jour que la cérémonie, d''autres plus tard. La date se fixe avec la mairie du lieu du mariage.',
   'En France, la mairie passe avant toute cérémonie religieuse.', null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:mairie:2', 'mariage:mairie', 2, 'Déposer le dossier de mariage à la mairie', 'Déposer le dossier de mariage à la mairie',
   'La mairie donne la liste des pièces et le délai. Les bans sont affichés 10 jours avant le mariage.', null, null, null, array[]::text[], 'plus_tard', null, 'fd-mariage', null),
  ('mariage:mairie:3', 'mariage:mairie', 3, 'Demander deux copies intégrales de l''acte de mariage', 'Après la mairie : demander deux copies intégrales de l''acte de mariage',
   'À la mairie où le mariage a été célébré. Elles doivent avoir moins de 3 mois à l''envoi au consulat.', null, null, null, array[]::text[], 'plus_tard', null, null,
   'Bonjour, je viens demander deux copies intégrales de l''acte de mariage, pour une transcription au consulat du Sénégal. J''ai ma pièce d''identité. Je suis accompagné par l''organisation familiale Diémé Kunda.'),
  ('mariage:mairie:4', 'mariage:mairie', 4, 'Envoyer le dossier au consulat, par courrier', 'Envoyer le dossier au consulat du Sénégal, par courrier',
   'Les 2 copies intégrales, l''acte de naissance de l''époux concerné, la photocopie de sa pièce d''identité, une enveloppe timbrée à son adresse. Délai indiqué : environ un mois.',
   null, 'Ces papiers vont au consulat, pas à la maison.', null, array[]::text[], 'plus_tard', null, 'fd-transcription-sn', null),
  ('mariage:salle:1', 'mariage:salle', 1, 'Appeler les salles et poser les questions', 'Appeler les salles et poser les questions',
   'Avec les pistes envoyées par la maison : la salle est-elle libre à la date ? Combien de personnes ? Quel prix, et qu''est-ce qui est compris ?',
   null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:salle:2', 'mariage:salle', 2, 'Visiter et comparer', 'Visiter et comparer', null, null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:salle:3', 'mariage:salle', 3, 'Réserver, ou choisir de faire à huis clos', 'Réserver, ou choisir de faire à huis clos',
   'C''est vous qui réservez et qui payez. Certains font la cérémonie à huis clos.', null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:prevenir:1', 'mariage:prevenir', 1, 'Choisir qui prévenir en premier', 'Choisir qui prévenir en premier',
   'Les anciens, les deux familles, le village : c''est vous qui choisissez l''ordre. La maison prévient ceux que vous choisissez.',
   null, null, null, array[]::text[], 'a_faire', null, null, null),
  ('mariage:prevenir:2', 'mariage:prevenir', 2, 'Prévenir ceux qui doivent être là le jour du mariage', 'Prévenir ceux qui doivent être là le jour du mariage',
   'Les parents et tous ceux qui doivent être là. On accompagne les mariés avec tout ce qui a été demandé.', null, null, null, array[]::text[], 'plus_tard', 'mariage', null, null)
) v(cle, besoin_cle, ordre, libelle, libelle_famille, comment_faire, a_dire, ne_rien_noter, question, options, etat_initial, bonne_nouvelle, fiche_cle, guichet)
where exists (select 1 from public.besoins_modeles b where b.cle = v.besoin_cle)
on conflict (cle) do update set libelle = excluded.libelle, libelle_famille = excluded.libelle_famille, comment_faire = excluded.comment_faire,
  a_dire = excluded.a_dire, ne_rien_noter = excluded.ne_rien_noter, question = excluded.question, options = excluded.options,
  etat_initial = excluded.etat_initial, bonne_nouvelle = excluded.bonne_nouvelle, fiche_cle = excluded.fiche_cle, guichet = excluded.guichet
  where (select statut from public.besoins_modeles b where b.cle = m.besoin_cle) = 'propose';

insert into public.accompagnement_modeles as m (cle, besoin_cle, ordre, type, libelle, detail, libelle_famille, question, condition, pole_relais, fiche_cle, delai_jours)
select v.cle, v.besoin_cle, v.ordre, v.type, v.libelle, v.detail, v.libelle_famille, v.question, v.condition,
       (select p.id from public.poles p where p.id = v.pole_relais), (select f.cle from public.fiches_demarches f where f.cle = v.fiche_cle), v.delai_jours
from (values
  ('mariage:demande:a1', 'mariage:demande', 1, 'expliquer', 'Lui envoyer le guide « Préparer une demande en mariage »', 'Elle coche ses étapes dans son espace.',
   'le guide de la demande en mariage', null, null, null, null, 1),
  ('mariage:demande:a2', 'mariage:demande', 2, 'point_suivi', 'Faire le point avec elle', null,
   'Nous faisons le point avec vous', 'Les oncles sont-ils réunis ? Le narrateur est-il trouvé ?', null, null, null, 14),
  ('mariage:demande:a3', 'mariage:demande', 3, 'relais', 'Lui proposer 2 narrateurs connus de la maison', 'Relais au pôle Culture.',
   'Notre pôle Culture vous propose deux narrateurs', null, 'Si elle ne trouve pas de narrateur', 'culture', null, 3),
  ('mariage:mairie:a1', 'mariage:mairie', 1, 'expliquer', 'Lui envoyer les fiches « Se marier à la mairie » et « Transcrire au consulat »', null,
   'les fiches mairie et consulat', null, null, null, 'fd-transcription-sn', 1),
  ('mariage:mairie:a2', 'mariage:mairie', 2, 'orienter', 'L''orienter vers la mairie du lieu du mariage, puis le consulat du Sénégal', 'Avec la carte « À montrer au guichet », dans son espace.',
   'ce qu''il faut apporter à la mairie, puis au consulat', null, null, null, null, 2),
  ('mariage:mairie:a3', 'mariage:mairie', 3, 'point_suivi', 'Faire le point sur la mairie', null,
   'Nous faisons le point avec vous', 'Le dossier est-il déposé à la mairie ?', null, null, null, 60),
  ('mariage:mairie:a4', 'mariage:mairie', 4, 'relais', 'Demander l''avis du pôle Juridique', 'Seulement s''il n''y a pas de mariage à la mairie : il n''y aurait alors rien à transcrire.',
   'Notre pôle Juridique regarde votre situation', null, 'Seulement s''il n''y a pas de mariage à la mairie', 'juridique', null, 4),
  ('mariage:salle:a1', 'mariage:salle', 1, 'orienter', 'Lui envoyer les pistes pour trouver une salle près de chez elle', 'Sites de location, salles municipales de sa ville, questions à poser avant de réserver.',
   'les pistes pour trouver une salle près de chez vous', null, null, null, null, 2),
  ('mariage:salle:a2', 'mariage:salle', 2, 'point_suivi', 'Faire le point sur la salle', null,
   'Nous faisons le point avec vous', 'A-t-elle trouvé ? Les salles ont-elles répondu ?', null, null, null, 21),
  ('mariage:prevenir:a1', 'mariage:prevenir', 1, 'relais', 'Demander quels anciens prévenir, et dans quel ordre', 'Relais au pôle Culture.',
   'Notre pôle Culture nous dit quels anciens prévenir', null, null, 'culture', null, 7),
  ('mariage:prevenir:a2', 'mariage:prevenir', 2, 'mobiliser', 'Prévenir les anciens', 'Dans l''ordre donné, après la première visite.',
   'Nous prévenons les anciens', null, 'Après la première visite', null, null, 30),
  ('mariage:prevenir:a3', 'mariage:prevenir', 3, 'mobiliser', 'L''annonce aux membres et l''événement dans l''Agenda', 'Seulement si elle coche la case et valide le texte.',
   'L''annonce aux membres, si vous le voulez', null, 'Si elle le veut', null, null, 30),
  ('mariage:prevenir:a4', 'mariage:prevenir', 4, 'mobiliser', 'Ouvrir une liste par nom de famille, s''il y a une participation', null,
   'Une liste par nom de famille, si vous le voulez', null, 'Si besoin', null, null, 60)
) v(cle, besoin_cle, ordre, type, libelle, detail, libelle_famille, question, condition, pole_relais, fiche_cle, delai_jours)
where exists (select 1 from public.besoins_modeles b where b.cle = v.besoin_cle)
on conflict (cle) do update set type = excluded.type, libelle = excluded.libelle, detail = excluded.detail, libelle_famille = excluded.libelle_famille,
  question = excluded.question, condition = excluded.condition, pole_relais = excluded.pole_relais, fiche_cle = excluded.fiche_cle, delai_jours = excluded.delai_jours
  where (select statut from public.besoins_modeles b where b.cle = m.besoin_cle) = 'propose';

insert into public.phrases_famille (guide_cle, option, phrase)
select v.g, v.o, v.p from (values
  ('famille:mariage', '__objet__', 'votre mariage'),
  ('famille:mariage', '__ouverture__', 'Toutes nos félicitations pour ce mariage.'),
  ('famille:mariage', 'Cérémonie coutumière / familiale', 'la cérémonie coutumière'),
  ('famille:mariage', 'Mariage civil en mairie', 'le mariage à la mairie'),
  ('famille:mariage', 'Fête', 'la fête'),
  ('famille:mariage', 'Préparer la demande en mariage', 'préparer la demande en mariage'),
  ('famille:mariage', 'Comprendre le dossier de mairie', 'comprendre le dossier de la mairie'),
  ('famille:mariage', 'Transcription au Sénégal', 'faire transcrire le mariage au Sénégal'),
  ('famille:mariage', 'Organisation, salle', 'trouver une salle'),
  ('famille:mariage', 'Informer la famille', 'prévenir la famille'),
  ('famille:mariage', 'Présence des anciens', 'la présence des anciens'),
  ('famille:mariage', 'En France', 'en France'),
  ('famille:mariage', 'Au Sénégal', 'au Sénégal'),
  ('famille:naissance', '__objet__', 'la naissance de votre enfant'),
  ('famille:naissance', '__ouverture__', 'Toutes nos félicitations pour cette naissance !'),
  ('famille:bapteme', '__objet__', 'le baptême'),
  ('famille:bapteme', '__ouverture__', 'Toutes nos félicitations pour ce baptême !'),
  ('demarches:caf', '__objet__', 'votre dossier CAF'),
  ('demarches:logement', '__objet__', 'votre logement'),
  ('demarches:papiers', '__objet__', 'vos papiers'),
  ('emploi:trouver-un-emploi', '__objet__', 'votre recherche d''emploi'),
  ('projet:creer-mon-entreprise', '__objet__', 'votre projet d''entreprise')
) v(g, o, p) where exists (select 1 from public.guides where cle = v.g)
on conflict (guide_cle, option) do nothing;

-- Le parcours mariage existant revu en mode relais (la maison oriente ; elle n'appelle pas les services à la place de la famille)
update public.parcours set
  objectif = 'Que la famille sache quoi faire et dans quel ordre, et qu''on vérifie avec elle où elle en est.',
  critere_cloture = 'Chaque besoin coché par la famille a une réponse : réglé, orienté ailleurs ou plus besoin.',
  solution_famille = 'Vous faites vos démarches, étape par étape, avec le guide de la maison. Nous vous expliquons, nous vous orientons et nous faisons le point avec vous. Nous prévenons les anciens et les membres si vous le souhaitez.',
  maj_le = now()
 where cle = 'famille:mariage' and critere_cloture is distinct from 'Chaque besoin coché par la famille a une réponse : réglé, orienté ailleurs ou plus besoin.';
update public.parcours_etapes set titre_equipe = 'Expliquer, orienter, fixer le point de suivi ; mobiliser si la famille le demande',
       titre_famille = 'Comment on vous accompagne'
 where parcours_cle = 'famille:mariage' and code = 'solution';
update public.parcours_etapes set titre_equipe = 'Faire le point avec la famille sur ses démarches'
 where parcours_cle = 'famille:mariage' and code = 'suivi';
update public.actions_types set actif = false, statut = 'archive'
 where cle = 'famille:mariage#06' and statut <> 'archive';            -- « Nous appelons le service pour la famille » : plus en mode relais
update public.actions_types set libelle = 'Proposer un point de suivi au téléphone',
       payload = payload || '{"libelle": "Point de suivi au téléphone"}'::jsonb
 where cle = 'famille:mariage#07' and libelle <> 'Proposer un point de suivi au téléphone';
update public.actions_types set libelle = 'Prévenir les anciens et la communauté, si la famille le demande',
       payload = payload || '{"libelle": "Prévenir les anciens et la communauté", "libelle_famille": "Nous prévenons les anciens et la communauté, avec votre accord"}'::jsonb
 where cle = 'famille:mariage#08' and libelle <> 'Prévenir les anciens et la communauté, si la famille le demande';
update public.actions_types set payload = jsonb_set(payload, '{critere}', '"Chaque besoin coché par la famille a une réponse : réglé, orienté ailleurs ou plus besoin."')
 where cle = 'famille:mariage#11' and payload->>'critere' is distinct from 'Chaque besoin coché par la famille a une réponse : réglé, orienté ailleurs ou plus besoin.';

-- §7 Générer les besoins d'une demande depuis les réponses du guide ------------------------------------------
create or replace function public.generer_besoins(p_demande uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v_guide text; opts text[]; r record; b uuid; n int := 0; o text; i int := 0;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or _est_deuil(d) then return 0; end if;     -- le deuil garde son dossier et sa page
  if auth.uid() is not null and auth.uid() is distinct from d.auteur_id and not _bo_equipe(p_demande) then
    raise exception 'Demande introuvable.';
  end if;
  select g.cle into v_guide from guides g where g.service_id = d.service_id and g.motif = d.motif limit 1;
  select coalesce(array_agg(distinct v) filter (where v is not null and v <> ''), '{}') into opts from (
    select jsonb_array_elements_text(value) v from jsonb_each(coalesce(d.reponses, '{}')) where jsonb_typeof(value) = 'array'
    union all
    select value #>> '{}' from jsonb_each(coalesce(d.reponses, '{}')) where jsonb_typeof(value) = 'string') z;

  for r in select * from besoins_modeles m
            where v_guide is not null and m.guide_cle = v_guide and m.actif and m.statut <> 'archive'
              and (m.options = '{}' or m.options && opts) order by m.ordre loop
    b := null;
    insert into demande_besoins (demande_id, cle, modele_cle, option_guide, libelle, libelle_famille, sous_titre, regle_quand, a_savoir, a_la_maison, pole_id, ordre)
    values (d.id, r.cle, r.cle, (select string_agg(x, ', ') from unnest(r.options) x where x = any(opts)),
            r.libelle, r.libelle_famille, r.sous_titre, r.regle_quand, r.a_savoir, r.a_la_maison, d.pole_id, r.ordre)
    on conflict (demande_id, cle) do nothing returning id into b;
    if b is not null then
      insert into demarches_famille (demande_id, besoin_id, modele_cle, ordre, libelle, libelle_famille, comment_faire, a_dire, ne_rien_noter,
                                     question, options, etat, bonne_nouvelle, fiche_cle, guichet)
      select d.id, b, dm.cle, dm.ordre, dm.libelle, dm.libelle_famille, dm.comment_faire, dm.a_dire, dm.ne_rien_noter,
             dm.question, dm.options, dm.etat_initial, dm.bonne_nouvelle, dm.fiche_cle, dm.guichet
        from demarches_modeles dm where dm.besoin_cle = r.cle order by dm.ordre;
      insert into accompagnement (demande_id, besoin_id, modele_cle, type, libelle, detail, libelle_famille, visible_famille, etat, condition,
                                  question, pole_relais, fiche_cle, proposee)
      select d.id, b, am.cle, am.type, am.libelle, am.detail, am.libelle_famille, am.libelle_famille is not null,
             case when am.condition is not null then 'si_besoin' else 'propose' end, am.condition, am.question, am.pole_relais, am.fiche_cle, true
        from accompagnement_modeles am where am.besoin_cle = r.cle order by am.ordre;
      perform _bo_noter(d.id, 'besoin', 'besoin:' || r.cle, 'Besoin : ' || r.libelle, true, b, 'systeme');
      n := n + 1;
    end if;
  end loop;

  if not exists (select 1 from demande_besoins where demande_id = d.id) then
    -- Guide sans modèle : un besoin par option cochée à « De quoi avez-vous besoin ? », sinon un besoin pour la demande
    if jsonb_typeof(d.reponses->'besoin') = 'array' then
      for o in select jsonb_array_elements_text(d.reponses->'besoin') loop
        exit when i >= 8;
        continue when char_length(btrim(o)) < 3;
        i := i + 1;
        insert into demande_besoins (demande_id, cle, option_guide, libelle, regle_quand, pole_id, ordre)
        values (d.id, 'opt:' || md5(o), left(o, 200), left(btrim(o), 120),
                'Réglé quand la famille a une réponse pour ce besoin : réglé, orienté ailleurs ou plus besoin.', d.pole_id, i)
        on conflict (demande_id, cle) do nothing;
        n := n + 1;
      end loop;
    end if;
    if n = 0 then
      insert into demande_besoins (demande_id, cle, libelle, regle_quand, pole_id, ordre)
      values (d.id, 'demande', coalesce(left(case when char_length(btrim(coalesce(d.motif, ''))) >= 3 then btrim(d.motif)
                                                   when char_length(btrim(coalesce(d.objet, ''))) >= 3 then btrim(d.objet) end, 120), 'Votre demande'),
              'Réglé quand la famille a une réponse à sa demande : réglée, orientée ailleurs ou plus besoin.', d.pole_id, 1)
      on conflict (demande_id, cle) do nothing;
      n := 1;
    end if;
  end if;
  return n;
end $$;

create or replace function public._bo_trg_besoins() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  begin
    perform generer_besoins(new.id);
  exception when others then
    raise log 'generer_besoins(%) : %', new.id, sqlerrm;   -- une demande ne doit jamais être refusée à cause du socle
  end;
  return null;
end $$;
drop trigger if exists zz_bo_besoins on public.demandes;
create trigger zz_bo_besoins after insert on public.demandes for each row execute function public._bo_trg_besoins();

-- §8 Les démarches de la famille --------------------------------------------------------------------------

-- Remonte l'état d'un besoin quand ses démarches bougent (sans jamais le régler tout seul : le bilan décide)
create or replace function public._bo_besoin_suit(p_besoin uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update demande_besoins b set etat = 'en_cours'
   where b.id = p_besoin and b.etat = 'a_traiter'
     and (exists (select 1 from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.etat in ('en_cours','fait','bloque'))
          or exists (select 1 from accompagnement a where a.besoin_id = b.id and a.etat = 'fait')) $$;

-- Cocher une démarche : la famille dans son espace, l'équipe au point de suivi
create or replace function public.cocher_demarche(p_demarche uuid, p_etat text, p_motif text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare x demarches_famille; d demandes; fam boolean; eq boolean;
begin
  select * into x from demarches_famille where id = p_demarche and annule_le is null;
  if x.id is null then raise exception 'Démarche introuvable.'; end if;
  fam := _est_famille_demande(x.demande_id) and x.visible_famille;
  eq := _bo_equipe(x.demande_id);
  if not fam and not eq then raise exception 'Démarche introuvable.'; end if;
  if p_etat not in ('a_faire','en_cours','fait','bloque','plus_tard') then raise exception 'État inconnu.'; end if;
  select * into d from demandes where id = x.demande_id;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  perform _bo_garde_texte(p_motif);
  update demarches_famille set etat = p_etat,
         bloque_motif = case when p_etat = 'bloque' then left(nullif(btrim(p_motif), ''), 200) end,
         coche_par = auth.uid(), coche_le = now(), coche_source = case when fam and not eq then 'famille' else 'equipe' end
   where id = p_demarche returning * into x;
  perform _bo_besoin_suit(x.besoin_id);
  if fam and not eq and p_etat in ('fait','bloque') then
    perform _notifier_equipe(case when d.referent_id is not null then array[d.referent_id] else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end,
      d, 'demande.demarche', case when p_etat = 'fait' then 'La famille a avancé' else 'La famille bloque sur une étape' end,
      case when d.sante then null else left(coalesce(x.libelle_famille, x.libelle), 140) end,
      'demarche:' || x.id || ':' || p_etat, 1::smallint, coalesce(d.sante, false));
  end if;
  return jsonb_build_object('id', x.id, 'etat', x.etat, 'coche_le', x.coche_le, 'coche_source', x.coche_source);
end $$;

-- Répondre à la question d'une démarche (ex. « Souhaitez-vous un référent spirituel ou des anciens ? »)
create or replace function public.repondre_demarche(p_demarche uuid, p_reponse text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x demarches_famille;
begin
  select * into x from demarches_famille where id = p_demarche and annule_le is null;
  if x.id is null or not ((_est_famille_demande(x.demande_id) and x.visible_famille) or _bo_equipe(x.demande_id)) then
    raise exception 'Démarche introuvable.'; end if;
  if x.question is null then raise exception 'Cette étape n''a pas de question.'; end if;
  if p_reponse is not null and not (p_reponse = any(x.options)) then raise exception 'Réponse inconnue.'; end if;
  update demarches_famille set reponse = p_reponse where id = p_demarche;
  perform _bo_noter(x.demande_id, 'demarche', 'reponse:' || x.id || ':' || coalesce(p_reponse, '-') || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
                    left(x.question, 120) || ' ' || coalesce(p_reponse, 'réponse retirée'), true, x.id);
end $$;

-- Ajouter une démarche à un besoin (orientation, carte « À montrer au guichet »)
create or replace function public.ajouter_demarche(p_besoin uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare b demande_besoins; v uuid; o smallint;
begin
  select * into b from demande_besoins where id = p_besoin;
  if b.id is null or not _bo_equipe(b.demande_id) then raise exception 'Besoin introuvable.'; end if;
  perform _bo_garde_texte(p->>'libelle'); perform _bo_garde_texte(p->>'comment_faire'); perform _bo_garde_texte(p->>'guichet');
  perform _bo_garde_texte(p->>'libelle_famille');
  select coalesce(max(ordre), 0) + 1 into o from demarches_famille where besoin_id = p_besoin;
  insert into demarches_famille (demande_id, besoin_id, ordre, libelle, libelle_famille, comment_faire, guichet, lien, fiche_cle, service_id, etat, visible_famille, cree_par)
  values (b.demande_id, p_besoin, o, p->>'libelle', nullif(p->>'libelle_famille', ''), nullif(p->>'comment_faire', ''), nullif(p->>'guichet', ''),
          nullif(p->>'lien', ''), (select cle from fiches_demarches where cle = p->>'fiche_cle'),
          (select id from services_exterieurs where id::text = p->>'service_id'),
          coalesce(nullif(p->>'etat', ''), 'a_faire'), coalesce((p->>'visible_famille')::boolean, true), auth.uid())
  returning id into v;
  return v;
end $$;

create or replace function public.retirer_demarche(p_demarche uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x demarches_famille;
begin
  select * into x from demarches_famille where id = p_demarche;
  if x.id is null or not _bo_equipe(x.demande_id) then raise exception 'Démarche introuvable.'; end if;
  update demarches_famille set annule_le = now() where id = p_demarche and annule_le is null;
end $$;

-- Ajouter un besoin à la main ; changer l'état d'un besoin (le résultat final se pose au bilan)
create or replace function public.ajouter_besoin(p_demande uuid, p_libelle text, p_regle_quand text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; d demandes; n int;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  perform _bo_garde_texte(p_libelle); perform _bo_garde_texte(p_regle_quand);
  select count(*) + 1 into n from demande_besoins where demande_id = p_demande;
  insert into demande_besoins (demande_id, cle, libelle, regle_quand, pole_id, ordre, source, cree_par)
  values (p_demande, 'libre:' || n || ':' || substr(md5(random()::text), 1, 6), left(btrim(p_libelle), 120),
          coalesce(nullif(btrim(p_regle_quand), ''), 'Réglé quand la famille a une réponse pour ce besoin.'), d.pole_id, n, 'equipe', auth.uid())
  returning id into v;
  perform _bo_noter(p_demande, 'besoin', 'besoin:' || v, 'Besoin : ' || left(btrim(p_libelle), 120), true, v);
  return v;
end $$;

create or replace function public.changer_etat_besoin(p_besoin uuid, p_etat text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare b demande_besoins;
begin
  select * into b from demande_besoins where id = p_besoin;
  if b.id is null or not _bo_equipe(b.demande_id) then raise exception 'Besoin introuvable.'; end if;
  if p_etat not in ('a_traiter','en_cours','regle','oriente','abandonne') then raise exception 'État inconnu.'; end if;
  update demande_besoins set etat = p_etat, regle_le = case when p_etat in ('regle','oriente','abandonne') then now() end where id = p_besoin;
  perform _bo_noter(b.demande_id, 'besoin', 'besoin-etat:' || b.id || ':' || p_etat || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
    b.libelle || ' : ' || case p_etat when 'regle' then 'réglé' when 'oriente' then 'orienté ailleurs' when 'abandonne' then 'plus besoin'
                                      when 'en_cours' then 'en cours' else 'à traiter' end, true, b.id);
end $$;

-- §9 L'accompagnement : prendre, confier, valider le plan, ajouter, faire ---------------------------------

-- « Je m'en occupe » : je deviens référent ; le plan proposé m'est pré-attribué avec des dates par défaut
create or replace function public.prendre_demande(p_demande uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not est_equipe_pole(d.pole_id) then raise exception 'Demande introuvable.'; end if;
  if coalesce(d.sante, false) and not dirige_le_pole(d.pole_id) then
    raise exception 'Une demande confidentielle est confiée par la direction du pôle.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if d.referent_id is not null and d.referent_id <> auth.uid() and not dirige_le_pole(d.pole_id) then
    raise exception 'Cette demande est déjà suivie par %.', coalesce(_bo_prenom(d.referent_id), 'quelqu''un'); end if;
  update demandes set referent_id = auth.uid(), statut = case when statut = 'nouvelle' then 'prise_en_charge' else statut end
   where id = p_demande;
  update accompagnement a set responsable_id = coalesce(a.responsable_id, auth.uid()),
         echeance = coalesce(a.echeance, _bo_echeance_defaut(a.id))
   where a.demande_id = p_demande and a.etat in ('propose','si_besoin') and a.type <> 'relais';
  return prochaine_chose(p_demande);
end $$;

-- Échéance par défaut d'une tâche proposée : délai du modèle, à 18 h (heure de Paris), jamais un dimanche
create or replace function public._bo_echeance_defaut(p_acc uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  with j as (select ((now() at time zone 'Europe/Paris')::date + coalesce(m.delai_jours, 2)) as jour
               from accompagnement a left join accompagnement_modeles m on m.cle = a.modele_cle where a.id = p_acc)
  select ((case when extract(dow from jour) = 0 then jour + 1 else jour end)::timestamp + interval '18 hours') at time zone 'Europe/Paris' from j $$;

-- « Confier à… » (direction du pôle) : passe par attribuer_referent (règles existantes)
create or replace function public.confier_demande(p_demande uuid, p_profil uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform attribuer_referent(p_demande, p_profil);
  update accompagnement set responsable_id = p_profil
   where demande_id = p_demande and etat in ('propose','si_besoin') and type <> 'relais'
     and (responsable_id is null or responsable_id = auth.uid());
  return prochaine_chose(p_demande);
end $$;

-- « Valider le plan » : garde ce qui sert (par défaut : tout le proposé), retire le reste
create or replace function public.valider_plan(p_demande uuid, p_garder uuid[] default null, p_retirer uuid[] default '{}')
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; n int;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  update accompagnement set etat = 'annule' where demande_id = p_demande and id = any(coalesce(p_retirer, '{}')) and etat in ('propose','si_besoin');
  -- vérification du 28/12 : un relais vers un autre pôle ne part jamais sans l'accord de la famille ; il attend en « si besoin »
  if not _bo_partage_ok(p_demande) then
    update accompagnement a set etat = 'si_besoin', condition = 'Avec l''accord de la famille pour en parler à ce pôle'
     where a.demande_id = p_demande and a.type = 'relais' and a.etat in ('propose','si_besoin')
       and ((p_garder is null and a.etat = 'propose') or (p_garder is not null and a.id = any(p_garder)));
  end if;
  update accompagnement a set etat = 'a_faire',
         responsable_id = case when a.type = 'relais' then null else coalesce(a.responsable_id, d.referent_id, auth.uid()) end,
         echeance = coalesce(a.echeance, _bo_echeance_defaut(a.id)),
         relais_statut = case when a.type = 'relais' then 'envoye' end
   where a.demande_id = p_demande
     and ((p_garder is null and a.etat = 'propose') or (p_garder is not null and a.id = any(p_garder) and a.etat in ('propose','si_besoin')))
     and not (a.type = 'relais' and (coalesce(d.sante, false) or not _bo_partage_ok(p_demande)));
  get diagnostics n = row_count;
  perform _bo_noter(p_demande, 'plan', 'plan:' || to_char(now(), 'YYYYMMDDHH24MI'), 'Plan validé : ' || n || ' tâches', false);
  -- les relais validés partent vers leur pôle
  perform _bo_prevenir_relais(a.id) from accompagnement a
    where a.demande_id = p_demande and a.type = 'relais' and a.etat = 'a_faire' and a.relais_statut = 'envoye'
      and (p_garder is null or a.id = any(p_garder));
  return n;
end $$;

-- Prévenir le pôle (ou l'avocate) qui reçoit un relais
create or replace function public._bo_prevenir_relais(p_acc uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a accompagnement; d demandes;
begin
  select * into a from accompagnement where id = p_acc;
  select * into d from demandes where id = a.demande_id;
  perform notifier(case when a.relais_profil_id is not null then array[a.relais_profil_id] else destinataires_pole(a.pole_relais, false) end,
    'demande.relais', 'Relais du pôle ' || coalesce((select nom from poles where id = d.pole_id), ''), left(a.libelle, 140),
    '/admin#journee', 'relais:' || a.id, 1::smallint, false);
  perform _bo_noter(a.demande_id, 'relais', 'relais:' || a.id, 'Relais demandé au pôle ' || coalesce((select nom from poles where id = a.pole_relais), a.pole_relais), true, a.id);
end $$;

-- Vérifie qu'un appel à la famille ou un rendez-vous ne tombe pas la nuit (sauf deuil et urgence)
create or replace function public._bo_pas_la_nuit(d public.demandes, p timestamptz) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p is not null and _bo_nuit(p) and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    raise exception 'Jamais entre 21 h et 8 h, sauf deuil et urgence. Choisissez une autre heure.';
  end if;
end $$;

-- Ajouter une tâche d'accompagnement (expliquer, orienter, point de suivi, mobiliser, rendez-vous, appel/déplacement exceptionnels)
create or replace function public.ajouter_accompagnement(p_demande uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid; t text := p->>'type'; resp uuid; ech timestamptz;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if t = 'relais' then raise exception 'Pour un relais, utilisez « Passer le relais à un pôle ».'; end if;
  if t not in ('expliquer','orienter','point_suivi','mobiliser','rdv','appel','deplacement') then raise exception 'Type de tâche inconnu.'; end if;
  perform _bo_garde_texte(p->>'libelle'); perform _bo_garde_texte(p->>'detail'); perform _bo_garde_texte(p->>'libelle_famille');
  perform _bo_garde_texte(p->>'question'); perform _bo_garde_texte(p->>'exceptionnel_motif');
  resp := coalesce(nullif(p->>'responsable_id', '')::uuid, auth.uid());
  if not _responsable_valable(p_demande, resp) then raise exception 'La personne choisie doit être membre du pôle qui suit la demande.'; end if;
  -- par défaut : dans deux jours à 18 h (heure de Paris), jamais un dimanche (et donc jamais la nuit)
  ech := coalesce(nullif(p->>'echeance', '')::timestamptz, nullif(p->>'rdv_le', '')::timestamptz,
                  (((now() at time zone 'Europe/Paris')::date + case when extract(dow from (now() at time zone 'Europe/Paris')::date + 2) = 0 then 3 else 2 end)
                    + time '18:00') at time zone 'Europe/Paris');
  if t in ('point_suivi','appel','rdv') then perform _bo_pas_la_nuit(d, ech); end if;
  if nullif(p->>'besoin_id', '') is not null and not exists (select 1 from demande_besoins where id = (p->>'besoin_id')::uuid and demande_id = p_demande) then
    raise exception 'Besoin introuvable.'; end if;
  insert into accompagnement (demande_id, besoin_id, type, libelle, detail, libelle_famille, visible_famille, etat, responsable_id, echeance, creneau,
                              question, fiche_cle, service_id, niveau_orientation, retour_prevu_le, lieu, rdv_le, exceptionnel_motif, accord_famille, personnes, cree_par)
  values (p_demande, nullif(p->>'besoin_id', '')::uuid, t, p->>'libelle', nullif(p->>'detail', ''), nullif(p->>'libelle_famille', ''),
          coalesce((p->>'visible_famille')::boolean, nullif(p->>'libelle_famille', '') is not null), 'a_faire', resp, ech, nullif(p->>'creneau', ''),
          nullif(p->>'question', ''), (select cle from fiches_demarches where cle = p->>'fiche_cle'),
          (select id from services_exterieurs where id::text = p->>'service_id'), nullif(p->>'niveau_orientation', ''),
          nullif(p->>'retour_prevu_le', '')::date, nullif(p->>'lieu', ''), nullif(p->>'rdv_le', '')::timestamptz,
          nullif(p->>'exceptionnel_motif', ''), coalesce((p->>'accord_famille')::boolean, false), nullif(p->>'personnes', '')::smallint, auth.uid())
  returning id into v;
  if resp is distinct from auth.uid() then
    perform _notifier_equipe(array[resp], d, 'tache.interne', 'Une tâche vous est confiée',
      case when d.sante then null else left(p->>'libelle', 140) end, 'acc:' || v, 1::smallint, coalesce(d.sante, false));
  end if;
  return v;
end $$;

-- Changer une tâche (date, créneau, qui) ou la passer de « si besoin » à « à faire »
create or replace function public.modifier_accompagnement(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a accompagnement; d demandes; resp uuid; ech timestamptz;
begin
  select * into a from accompagnement where id = p_id;
  if a.id is null or not _bo_equipe(a.demande_id) then raise exception 'Tâche introuvable.'; end if;
  if a.etat in ('fait','annule') then raise exception 'Cette tâche est déjà terminée.'; end if;
  select * into d from demandes where id = a.demande_id;
  perform _bo_garde_texte(p->>'libelle'); perform _bo_garde_texte(p->>'question'); perform _bo_garde_texte(p->>'libelle_famille');
  resp := coalesce(nullif(p->>'responsable_id', '')::uuid, a.responsable_id);
  if resp is not null and resp is distinct from a.responsable_id and not _responsable_valable(a.demande_id, resp) then
    raise exception 'La personne choisie doit être membre du pôle qui suit la demande.'; end if;
  ech := coalesce(nullif(p->>'echeance', '')::timestamptz, a.echeance);
  if a.type in ('point_suivi','appel','rdv') and ech is distinct from a.echeance then perform _bo_pas_la_nuit(d, ech); end if;
  -- vérification du 28/12 : activer un relais = le faire partir vers son pôle, seulement avec l'accord de la famille
  if a.type = 'relais' and coalesce((p->>'activer')::boolean, false) and a.etat in ('propose','si_besoin') then
    if coalesce(d.sante, false) then raise exception 'Une demande confidentielle ne se relaie pas à un autre pôle.'; end if;
    if not _bo_partage_ok(a.demande_id) then
      raise exception using message = 'Notez d''abord l''accord de la famille pour en parler à un autre pôle.', hint = 'dk_accord_manquant';
    end if;
    update accompagnement set etat = 'a_faire', relais_statut = 'envoye', responsable_id = null, condition = null,
           echeance = coalesce(nullif(p->>'echeance', '')::timestamptz, now() + interval '72 hours') where id = p_id;
    perform _bo_prevenir_relais(p_id);
    return;
  end if;
  update accompagnement set responsable_id = resp, echeance = ech,
         creneau = coalesce(nullif(p->>'creneau', ''), creneau), libelle = coalesce(nullif(p->>'libelle', ''), libelle),
         question = coalesce(nullif(p->>'question', ''), question), libelle_famille = coalesce(nullif(p->>'libelle_famille', ''), libelle_famille),
         visible_famille = coalesce((p->>'visible_famille')::boolean, visible_famille),
         etat = case when (p->>'activer')::boolean and etat in ('propose','si_besoin') then 'a_faire' else etat end
   where id = p_id;
end $$;

-- « C'est fait » : résultat, compte rendu, durée (pastilles) ; une orientation crée toujours son point de retour
create or replace function public.faire_accompagnement(p_id uuid, p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a accompagnement; d demandes; retour uuid; m int;
begin
  select * into a from accompagnement where id = p_id;
  -- vérification du 28/12 : le pôle qui reçoit ne clôt qu'un relais envoyé, adressé à lui (le relais nominatif : l'avocate seule),
  -- et jamais celui d'une demande devenue confidentielle
  if a.id is null or not coalesce(_bo_equipe(a.demande_id)
       or (a.type = 'relais' and coalesce(a.relais_statut, '') in ('envoye','accepte')
           and not exists (select 1 from demandes x where x.id = a.demande_id and coalesce(x.sante, false))
           and (coalesce(a.relais_profil_id = auth.uid(), false) or (a.relais_profil_id is null and est_equipe_pole(a.pole_relais)))), false) then
    raise exception 'Tâche introuvable.'; end if;
  if a.etat in ('fait','annule') then raise exception 'Cette tâche est déjà terminée.'; end if;
  select * into d from demandes where id = a.demande_id;
  perform _bo_garde_texte(p->>'compte_rendu');
  m := nullif(p->>'duree_min', '')::int;
  update accompagnement set etat = 'fait', fait_le = now(), fait_par = auth.uid(),
         resultat = coalesce(nullif(p->>'resultat', ''), 'fait'), compte_rendu = left(nullif(p->>'compte_rendu', ''), 1000),
         duree_min = coalesce(m, duree_min), personnes = coalesce(nullif(p->>'personnes', '')::smallint, personnes),
         km = coalesce(nullif(p->>'km', '')::smallint, km),
         relais_statut = case when type = 'relais' then 'fait' else relais_statut end,
         relais_reponse = case when type = 'relais' then coalesce(left(nullif(p->>'compte_rendu', ''), 600), relais_reponse) else relais_reponse end,
         retour_prevu_le = coalesce(nullif(p->>'retour_prevu_le', '')::date, retour_prevu_le)
   where id = p_id returning * into a;
  if a.besoin_id is not null then perform _bo_besoin_suit(a.besoin_id); end if;
  if m is not null then
    insert into temps_donne (profil_id, minutes, nature, libelle, source, origine, demande_id, statut)
    values (auth.uid(), least(m, 720), 'accompagnement', 'Points de suivi et orientations', 'auto', 'acc:' || a.id, a.demande_id,
            _bo_statut_auto(auth.uid(), (now() at time zone 'Europe/Paris')::date, least(m, 720), true))
    on conflict (origine) do nothing;
  end if;
  if a.type = 'orienter' then                        -- une orientation crée toujours sa date de retour
    insert into accompagnement (demande_id, besoin_id, type, libelle, libelle_famille, visible_famille, etat, responsable_id, echeance, question, cree_par)
    values (a.demande_id, a.besoin_id, 'point_suivi', left('Retour : ' || coalesce((select nom from services_exterieurs where id = a.service_id), a.libelle), 200),
            'Nous faisons le point avec vous', true, 'a_faire', coalesce(d.referent_id, auth.uid()),
            ((coalesce(a.retour_prevu_le, (now() at time zone 'Europe/Paris')::date + 15))::timestamp + interval '18 hours') at time zone 'Europe/Paris',
            'Vous avez pu les joindre ? Ça a donné quoi ?', auth.uid())
    returning id into retour;
  end if;
  perform _bo_noter(a.demande_id, case when a.type = 'orienter' then 'orientation' when a.type = 'relais' then 'relais' else 'aide' end,
    'fait:' || a.id, left(coalesce(a.libelle_famille, a.libelle), 150) || ' : fait', a.visible_famille, a.id);
  if a.type = 'relais' and d.referent_id is not null then
    perform _notifier_equipe(array[d.referent_id], d, 'demande.relais_fait', 'Le pôle a répondu à votre relais',
      case when d.sante then null else left(a.libelle, 140) end, 'relais-fait:' || a.id, 1::smallint, false);
  end if;
  return jsonb_build_object('id', a.id, 'etat', a.etat, 'retour_id', retour);
end $$;

create or replace function public.annuler_accompagnement(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a accompagnement;
begin
  select * into a from accompagnement where id = p_id;
  if a.id is null or not _bo_equipe(a.demande_id) then raise exception 'Tâche introuvable.'; end if;
  update accompagnement set etat = 'annule' where id = p_id and etat not in ('fait','annule');
end $$;

-- Noter un accord de la famille (partage avec un pôle, annonce, témoignage, appel à un service, prévenir les anciens)
create or replace function public.noter_accord(p_demande uuid, p_objet text, p_moyen text, p_precision text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; fam boolean := _est_famille_demande(p_demande);
begin
  if not (fam or _bo_equipe(p_demande)) then raise exception 'Demande introuvable.'; end if;
  perform _bo_garde_texte(p_precision);
  insert into demande_accords (demande_id, objet, precision, moyen)
  values (p_demande, p_objet, nullif(btrim(p_precision), ''), case when fam then 'espace' else p_moyen end) returning id into v;
  return v;
end $$;

create or replace function public._bo_accord(p_demande uuid, p_objet text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from demande_accords a where a.demande_id = p_demande and a.objet = p_objet and a.retire_le is null) $$;

-- La famille a dit oui pour qu'on parle de sa demande à un autre pôle (accord général du profil, ou accord noté pour cette demande)
create or replace function public._bo_partage_ok(p_demande uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from demandes d join profils p on p.id = d.auteur_id where d.id = p_demande and p.consentement_poles_le is not null)
      or _bo_accord(p_demande, 'partage_pole') $$;

-- Passer le relais à un pôle : la demande reste chez nous ; l'autre pôle fait UNE chose et répond
create or replace function public.passer_relais(p_demande uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid; pole text := p->>'pole'; prof uuid := nullif(p->>'profil_id', '')::uuid; ech timestamptz;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if coalesce(d.sante, false) then raise exception 'Une demande confidentielle ne se relaie pas à un autre pôle.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if not exists (select 1 from poles where id = pole) then raise exception 'Pôle inconnu.'; end if;
  if pole = d.pole_id then raise exception 'Ce pôle suit déjà la demande.'; end if;
  if prof is not null and not exists (select 1 from avocate_reglage where profil_id = prof) then
    raise exception 'Un relais nominatif ne va qu''à l''avocate de la maison.'; end if;
  if not _bo_partage_ok(p_demande) then
    raise exception using message = 'Notez d''abord l''accord de la famille pour en parler à un autre pôle.', hint = 'dk_accord_manquant';
  end if;
  perform _bo_garde_texte(p->>'libelle'); perform _bo_garde_texte(p->>'question'); perform _bo_garde_texte(p->>'libelle_famille');
  if nullif(p->>'besoin_id', '') is not null and not exists (select 1 from demande_besoins where id = (p->>'besoin_id')::uuid and demande_id = p_demande) then
    raise exception 'Besoin introuvable.'; end if;
  ech := coalesce(nullif(p->>'echeance', '')::timestamptz, now() + interval '72 hours');
  insert into accompagnement (demande_id, besoin_id, type, libelle, detail, libelle_famille, visible_famille, etat, echeance, question,
                              pole_relais, relais_profil_id, relais_statut, cree_par)
  values (p_demande, nullif(p->>'besoin_id', '')::uuid, 'relais', p->>'libelle', nullif(p->>'question', ''), nullif(p->>'libelle_famille', ''),
          nullif(p->>'libelle_famille', '') is not null, 'a_faire', ech, nullif(p->>'question', ''), pole, prof, 'envoye', auth.uid())
  returning id into v;
  perform _bo_prevenir_relais(v);
  return v;
end $$;

-- Le pôle qui reçoit : accepter, « pas possible » (avec une raison), ou répondre (fait)
create or replace function public.repondre_relais_pole(p_id uuid, p_action text, p_texte text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a accompagnement; d demandes;
begin
  select * into a from accompagnement where id = p_id and type = 'relais';
  if a.id is null or not (a.relais_profil_id = auth.uid() or (a.relais_profil_id is null and est_equipe_pole(a.pole_relais))) then
    raise exception 'Relais introuvable.'; end if;
  if a.etat in ('fait','annule') then raise exception 'Ce relais est déjà terminé.'; end if;
  perform _bo_garde_texte(p_texte);
  select * into d from demandes where id = a.demande_id;
  if p_action = 'accepter' then
    update accompagnement set relais_statut = 'accepte', responsable_id = auth.uid() where id = p_id;
  elsif p_action = 'pas_possible' then
    update accompagnement set relais_statut = 'pas_possible', relais_motif = left(nullif(btrim(p_texte), ''), 200), etat = 'annule' where id = p_id;
    if d.referent_id is not null then
      perform _notifier_equipe(array[d.referent_id], d, 'demande.relais_refuse', 'Relais pas possible', left(coalesce(p_texte, a.libelle), 140),
        'relais-non:' || a.id, 1::smallint, false);
    end if;
    perform _bo_noter(a.demande_id, 'relais', 'relais-non:' || a.id, 'Relais pas possible pour le pôle ' || coalesce((select nom from poles where id = a.pole_relais), ''), false, a.id);
  elsif p_action = 'fait' then
    perform faire_accompagnement(p_id, jsonb_build_object('compte_rendu', p_texte));
  else
    raise exception 'Action inconnue.';
  end if;
end $$;

-- Ce que mon pôle a reçu (sans les échanges, sans les notes : prénom, motif, besoin, question)
create or replace function public.relais_recus()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'demande_id', a.demande_id, 'numero', d.numero, 'prenom', _bo_prenom(d.auteur_id), 'motif', coalesce(d.motif, d.objet),
      'pole_origine', d.pole_id, 'pole_origine_nom', (select nom from poles where id = d.pole_id), 'pole_relais', a.pole_relais,
      'besoin', (select libelle from demande_besoins where id = a.besoin_id), 'libelle', a.libelle, 'question', a.question,
      'echeance', a.echeance, 'relais_statut', a.relais_statut, 'responsable_id', a.responsable_id,
      'responsable', _bo_prenom(a.responsable_id), 'demande_par', _bo_prenom(a.cree_par)) order by a.echeance), '[]'::jsonb)
    from accompagnement a join demandes d on d.id = a.demande_id
   where a.type = 'relais' and a.etat = 'a_faire' and a.relais_statut in ('envoye','accepte') and not coalesce(d.sante, false)
     and (a.relais_profil_id = auth.uid() or (a.relais_profil_id is null and est_equipe_pole(a.pole_relais))) $$;

-- Orienter vers l'extérieur : la fiche, la carte « À montrer au guichet », les démarches de la famille, et toujours un point de retour daté
create or replace function public.orienter(p_demande uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid; b uuid := nullif(p->>'besoin_id', '')::uuid; x jsonb; ids uuid[] := '{}'; dm uuid; r jsonb; retour date;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if b is not null and not exists (select 1 from demande_besoins where id = b and demande_id = p_demande) then raise exception 'Besoin introuvable.'; end if;
  if b is null and jsonb_array_length(coalesce(p->'demarches', '[]')) > 0 then raise exception 'Choisissez le besoin concerné.'; end if;
  retour := coalesce(nullif(p->>'retour_le', '')::date, (now() at time zone 'Europe/Paris')::date + 15);
  v := ajouter_accompagnement(p_demande, jsonb_build_object('type', 'orienter', 'besoin_id', b,
         'libelle', coalesce(nullif(p->>'libelle', ''), 'Orienter vers ' || coalesce((select nom from services_exterieurs where id::text = p->>'service_id'), 'le bon service')),
         'libelle_famille', p->>'libelle_famille', 'visible_famille', true, 'service_id', p->>'service_id', 'fiche_cle', p->>'fiche_cle',
         'niveau_orientation', coalesce(nullif(p->>'niveau', ''), 'informer'), 'retour_prevu_le', retour, 'detail', p->>'detail'));
  for x in select * from jsonb_array_elements(coalesce(p->'demarches', '[]')) loop
    dm := ajouter_demarche(b, x || jsonb_build_object('service_id', p->>'service_id'));
    ids := ids || dm;
  end loop;
  r := faire_accompagnement(v, jsonb_build_object('retour_prevu_le', retour));
  if nullif(p->>'question_retour', '') is not null and (r->>'retour_id') is not null then
    perform _bo_garde_texte(p->>'question_retour');
    update accompagnement set question = p->>'question_retour' where id = (r->>'retour_id')::uuid;
  end if;
  return jsonb_build_object('orientation_id', v, 'demarches', to_jsonb(ids), 'retour_id', r->'retour_id');
end $$;

-- §10 « Faire le point » : enregistrer un appel ou un point avec la famille ------------------------------------
-- p : { resultat: jointe | pas_jointe | message_laisse, duree_min, canal, accompagnement_id,
--       demarches: [{id, etat, motif}], reponses: [{id, reponse}],
--       aides: [{type: relais, besoin_id, pole, libelle, question, echeance, libelle_famille}
--               | {type: expliquer|orienter|mobiliser, besoin_id, libelle, libelle_famille, echeance}],
--       aide (texte court), accords: [objet…], prochain_point_le, prochain_creneau, phrase }
create or replace function public.faire_le_point(p_demande uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid; res text := p->>'resultat'; x jsonb; avant text; n_dem int := 0; v_aides uuid[] := '{}'; a uuid;
        prevu accompagnement; prochain timestamptz := nullif(p->>'prochain_point_le', '')::timestamptz; essai int := 1;
        suivant uuid; o text; dur int := nullif(p->>'duree_min', '')::int;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if res not in ('jointe','pas_jointe','message_laisse') then raise exception 'Dites si la famille a été jointe.'; end if;
  perform _bo_garde_texte(p->>'phrase'); perform _bo_garde_texte(p->>'aide');
  perform _bo_pas_la_nuit(d, prochain);
  if res = 'jointe' and prochain is null then
    raise exception 'Fixez la date du prochain point : une demande ouverte a toujours un prochain point daté.'; end if;

  if nullif(p->>'accompagnement_id', '') is not null then
    select * into prevu from accompagnement where id = (p->>'accompagnement_id')::uuid and demande_id = p_demande
       and type = 'point_suivi' and etat = 'a_faire';
  else
    select * into prevu from accompagnement where demande_id = p_demande and type = 'point_suivi' and etat = 'a_faire'
     order by echeance nulls last limit 1;
  end if;

  if res <> 'jointe' then
    -- compte seulement les essais manqués à la suite
    select coalesce((select count(*) from points_suivi s where s.demande_id = p_demande and s.resultat <> 'jointe'
                      and s.le > coalesce((select max(le) from points_suivi j where j.demande_id = p_demande and j.resultat = 'jointe'), '-infinity')), 0) + 1
      into essai;
  end if;

  insert into points_suivi (demande_id, accompagnement_id, canal, resultat, essai, duree_min, aide, prochain_point_le, prochain_creneau, phrase)
  values (p_demande, prevu.id, coalesce(nullif(p->>'canal', ''), 'telephone'), res, least(essai, 9),
          case when res = 'jointe' then least(coalesce(dur, 10), 240) else null end,
          left(nullif(btrim(p->>'aide'), ''), 300), prochain, left(nullif(p->>'prochain_creneau', ''), 60), left(nullif(btrim(p->>'phrase'), ''), 400))
  returning id into v;

  if res = 'jointe' then
    -- ses démarches, cochées pendant l'appel
    for x in select * from jsonb_array_elements(coalesce(p->'demarches', '[]')) loop
      select etat into avant from demarches_famille where id = (x->>'id')::uuid and demande_id = p_demande and annule_le is null;
      continue when avant is null or avant = x->>'etat';
      perform _bo_garde_texte(x->>'motif');
      update demarches_famille set etat = x->>'etat', coche_par = auth.uid(), coche_le = now(), coche_source = 'point',
             bloque_motif = case when x->>'etat' = 'bloque' then left(nullif(btrim(x->>'motif'), ''), 200) end
       where id = (x->>'id')::uuid;
      perform _bo_besoin_suit((select besoin_id from demarches_famille where id = (x->>'id')::uuid));
      update points_suivi set demarches = demarches || jsonb_build_object('id', x->>'id', 'avant', avant, 'apres', x->>'etat') where id = v;
      n_dem := n_dem + 1;
    end loop;
    for x in select * from jsonb_array_elements(coalesce(p->'reponses', '[]')) loop
      perform repondre_demarche((x->>'id')::uuid, nullif(x->>'reponse', ''));
      update points_suivi set reponses = reponses || x where id = v;
    end loop;
    for o in select jsonb_array_elements_text(coalesce(p->'accords', '[]')) loop
      perform noter_accord(p_demande, o, 'appel');
    end loop;
    -- l'aide à donner, décidée pendant l'appel
    for x in select * from jsonb_array_elements(coalesce(p->'aides', '[]')) loop
      if x->>'type' = 'relais' then a := passer_relais(p_demande, x);
      else a := ajouter_accompagnement(p_demande, x || jsonb_build_object('responsable_id', coalesce(x->>'responsable_id', auth.uid()::text)));
      end if;
      v_aides := v_aides || a;
    end loop;
    update points_suivi set aides = v_aides where id = v;
    -- le point prévu est fait ; le prochain point est daté et visible de la famille
    if prevu.id is not null then
      update accompagnement set etat = 'fait', fait_le = now(), fait_par = auth.uid(), resultat = 'fait', duree_min = least(coalesce(dur, 10), 240),
             compte_rendu = left(nullif(btrim(p->>'phrase'), ''), 1000)
       where id = prevu.id;
    end if;
    insert into accompagnement (demande_id, besoin_id, type, libelle, libelle_famille, visible_famille, etat, responsable_id, echeance, creneau, question, cree_par)
    values (p_demande, prevu.besoin_id, 'point_suivi', 'Faire le point avec ' || coalesce(_bo_prenom(d.auteur_id), 'la famille'),
            coalesce(_bo_prenom(auth.uid()), 'Votre accompagnant') || ' fait le point avec vous', true, 'a_faire',
            coalesce(d.referent_id, auth.uid()), prochain, left(nullif(p->>'prochain_creneau', ''), 60), coalesce(prevu.question, null), auth.uid())
    returning id into suivant;
    perform _bo_premiere_reponse(p_demande);
    insert into temps_donne (profil_id, minutes, nature, libelle, source, origine, demande_id, statut)
    values (auth.uid(), least(coalesce(dur, 10), 240), 'accompagnement', 'Points de suivi et orientations', 'auto', 'point:' || v, p_demande,
            _bo_statut_auto(auth.uid(), (now() at time zone 'Europe/Paris')::date, least(coalesce(dur, 10), 240), true))
    on conflict (origine) do nothing;
    perform _bo_noter(p_demande, 'point', 'point:' || v, 'Point de suivi au téléphone' ||
      case when n_dem > 0 then ' : ' || n_dem || ' démarche' || case when n_dem > 1 then 's' else '' end || ' à jour' else '' end, true, v);
  else
    -- pas jointe : l'essai est noté ; le point prévu revient à la date de rappel (une heure différente à chaque essai)
    if prevu.id is not null and prochain is not null then
      update accompagnement set echeance = prochain, creneau = coalesce(left(nullif(p->>'prochain_creneau', ''), 60), creneau) where id = prevu.id;
    elsif prevu.id is null and prochain is not null then
      insert into accompagnement (demande_id, type, libelle, visible_famille, etat, responsable_id, echeance, creneau, cree_par)
      values (p_demande, 'point_suivi', 'Rappeler ' || coalesce(_bo_prenom(d.auteur_id), 'la famille'), false, 'a_faire',
              coalesce(d.referent_id, auth.uid()), prochain, left(nullif(p->>'prochain_creneau', ''), 60), auth.uid())
      returning id into suivant;
    end if;
    insert into temps_donne (profil_id, minutes, nature, libelle, source, origine, demande_id, statut)
    values (auth.uid(), _bo_reglage_int('bo_forfait_appel_non_joint_min', 5), 'accompagnement', 'Points de suivi et orientations', 'auto', 'point:' || v, p_demande,
            _bo_statut_auto(auth.uid(), (now() at time zone 'Europe/Paris')::date, _bo_reglage_int('bo_forfait_appel_non_joint_min', 5), false))
    on conflict (origine) do nothing;
    perform _bo_noter(p_demande, 'point_manque', 'point:' || v, 'Appel sans réponse, essai ' || least(essai, 9) || ' sur 3', false, v);
  end if;

  return jsonb_build_object('point_id', v, 'resultat', res, 'essai', least(essai, 9), 'demarches_a_jour', n_dem,
                            'aides', to_jsonb(v_aides), 'prochain_point_id', coalesce(suivant, prevu.id), 'prochain_point_le', prochain);
end $$;

-- §11 Les 3 états, « C'est à qui » et la prochaine chose (table de règles, sans IA) -----------------------------

create or replace function public._bo_etat(d public.demandes) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when d.statut in ('resolue','close') then 'terminee'
              when d.referent_id is null and d.statut = 'nouvelle' then 'recue' else 'suivie' end $$;

create or replace function public._bo_etat_mot(d public.demandes) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when d.statut = 'resolue' then 'Réglée'
              when d.statut = 'close' then 'Fermée' || case d.issue when 'sans_nouvelles' then ' : sans nouvelles' when 'annulee' then ' : annulée par la famille'
                                                              when 'hors_champ' then ' : hors de notre champ' when 'orientee' then ' : orientée ailleurs' else '' end
              when d.referent_id is null and d.statut = 'nouvelle' then 'Reçue'
              when d.referent_id is null then 'Suivie par le pôle'
              else 'Suivie par ' || coalesce(_bo_prenom(d.referent_id), 'l''équipe') end $$;

-- Ses démarches et nos tâches, en chiffres
create or replace function public._bo_compte(p_demande uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'elle_doit', (select jsonb_build_object('total', count(*), 'faites', count(*) filter (where etat = 'fait'),
                          'en_cours', count(*) filter (where etat = 'en_cours'), 'bloquees', count(*) filter (where etat = 'bloque'),
                          'bloquee', (select coalesce(libelle_famille, libelle) from demarches_famille b where b.demande_id = p_demande and b.etat = 'bloque'
                                        and b.annule_le is null order by b.coche_le limit 1))
                    from demarches_famille where demande_id = p_demande and annule_le is null),
    'nous_devons', (select jsonb_build_object('a_faire', count(*) filter (where etat = 'a_faire'), 'faites', count(*) filter (where etat = 'fait'),
                          'proposees', count(*) filter (where etat = 'propose'),
                          'en_retard', count(*) filter (where etat = 'a_faire' and echeance < now() and type <> 'relais'),
                          'prochaine', (select libelle from accompagnement n where n.demande_id = p_demande and n.etat = 'a_faire' order by n.echeance nulls last limit 1))
                      from accompagnement where demande_id = p_demande)) $$;

create or replace function public.prochaine_chose(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; niv text; r regles_prochaine_chose; ok boolean; vals jsonb; cible uuid; ech timestamptz;
        contact boolean; n_propose int; dernier_equipe timestamptz; msg_famille timestamptz; prefere boolean; appel_ok boolean;
        bloq demarches_famille; pt accompagnement; avance demarches_famille; due accompagnement; rel accompagnement; proch accompagnement;
        tout_regle boolean; orga text; prenom text; compte jsonb; c_est text; c_mot text; ret jsonb;
begin
  select * into d from demandes where id = p_demande;
  niv := niveau_demande(p_demande);
  if d.id is null or niv not in ('complet','supervision','resume') then raise exception 'Demande introuvable.'; end if;
  prenom := coalesce(_bo_prenom(d.auteur_id), 'la famille');
  compte := _bo_compte(p_demande);
  ret := jsonb_build_object('demande_id', d.id, 'numero', d.numero, 'etat', _bo_etat(d), 'etat_mot', _bo_etat_mot(d),
           'suivie_par', case when d.referent_id is not null then jsonb_build_object('id', d.referent_id, 'prenom', _bo_prenom(d.referent_id)) end,
           'urgent', coalesce(d.urgente, false) or _est_deuil(d), 'deuil', _est_deuil(d),
           'elle_doit', case when niv = 'complet' then compte->'elle_doit' else (compte->'elle_doit') - 'bloquee' end, 'nous_devons', compte->'nous_devons');
  if d.statut in ('resolue','close') then
    return ret || jsonb_build_object('regle', 'terminee', 'titre', 'Demande terminée', 'raison', null, 'bouton', 'Voir le bilan',
                                     'type', 'expliquer', 'c_est_a', null, 'c_est_a_mot', null);
  end if;

  contact := d.premiere_reponse_le is not null or exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  select count(*) into n_propose from accompagnement where demande_id = d.id and etat = 'propose';
  select greatest(d.created_at, (select max(le) from points_suivi where demande_id = d.id),
                  (select max(m.created_at) from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
                     and m.auteur_id is distinct from d.auteur_id)) into dernier_equipe;
  select max(m.created_at) into msg_famille from demande_messages m
   where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false);
  prefere := d.canal_prefere = 'appel' or exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id
                                                   and not coalesce(m.interne, false) and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)');
  appel_ok := exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  select x.* into bloq from demarches_famille x where x.demande_id = d.id and x.etat = 'bloque' and x.annule_le is null
     and not exists (select 1 from accompagnement a where a.demande_id = d.id and a.besoin_id = x.besoin_id and a.etat = 'a_faire'
                       and a.type in ('expliquer','orienter','relais','mobiliser') and a.cree_le >= coalesce(x.coche_le, x.cree_le))
   order by x.coche_le nulls last limit 1;
  select a.* into pt from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire'
     and a.echeance <= _bo_fin_du_jour() order by a.echeance limit 1;
  select x.* into avance from demarches_famille x where x.demande_id = d.id and x.coche_source = 'famille' and x.etat in ('fait','en_cours')
     and x.annule_le is null and x.coche_le > coalesce(dernier_equipe, d.created_at) order by x.coche_le desc limit 1;
  select a.* into due from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type not in ('point_suivi','relais')
     and a.echeance <= _bo_fin_du_jour() order by a.echeance limit 1;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire'
     and a.relais_statut in ('envoye','accepte') order by a.echeance limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type <> 'relais'
     and a.echeance > _bo_fin_du_jour() order by a.echeance limit 1;
  tout_regle := exists (select 1 from demande_besoins where demande_id = d.id)
                and not exists (select 1 from demande_besoins where demande_id = d.id and etat in ('a_traiter','en_cours'));
  if proch.id is not null and proch.type = 'point_suivi' then
    select coalesce(s.nom, 'un service') into orga from accompagnement o left join services_exterieurs s on s.id = o.service_id
     where o.demande_id = d.id and o.type = 'orienter' and o.etat = 'fait' and o.besoin_id is not distinct from proch.besoin_id
       and o.retour_prevu_le = (proch.echeance at time zone 'Europe/Paris')::date limit 1;
  end if;

  for r in select * from regles_prochaine_chose where actif order by ordre loop
    vals := jsonb_build_object('prenom', prenom); cible := null; ech := null;
    ok := case r.code
      when 'urgence_sans_contact' then (coalesce(d.urgente, false) or _est_deuil(d)) and not contact
      when 'sans_referent' then d.referent_id is null
      when 'plan_a_valider' then n_propose > 0
      when 'famille_a_repondu' then msg_famille is not null and msg_famille > coalesce(dernier_equipe, d.created_at) and contact
      when 'prefere_appel' then prefere and not appel_ok
      when 'premiere_reponse' then d.premiere_reponse_le is null
           and (case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                     else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end) < now()
      when 'famille_bloquee' then bloq.id is not null
      when 'point_du_jour' then pt.id is not null
      when 'famille_a_avance' then avance.id is not null
      when 'tache_due' then due.id is not null
      when 'tout_regle' then tout_regle
      when 'attente_relais' then rel.id is not null and proch.id is null
      when 'attente_organisme' then orga is not null
      when 'tache_a_venir' then proch.id is not null and proch.type <> 'point_suivi'
      when 'attente_famille' then proch.id is not null and proch.type = 'point_suivi'
      when 'sans_date' then true
      else false end;
    continue when not coalesce(ok, false);
    case r.code
      when 'famille_a_repondu' then vals := vals || jsonb_build_object('quand', _bo_quand(msg_famille));
      when 'premiere_reponse' then vals := vals || jsonb_build_object('quand', _bo_quand(d.created_at));
      when 'plan_a_valider' then vals := vals || jsonb_build_object('n', n_propose);
      when 'famille_bloquee' then vals := vals || jsonb_build_object('libelle', coalesce(bloq.libelle_famille, bloq.libelle), 'quand', _bo_quand(bloq.coche_le));
           cible := bloq.id;
      when 'point_du_jour' then vals := vals || jsonb_build_object('creneau', case when pt.echeance < now() - interval '1 day' then '(en retard)'
                                       else coalesce(pt.creneau, _bo_quand(pt.echeance)) end, 'question', coalesce(pt.question, pt.libelle));
           cible := pt.id; ech := pt.echeance;
      when 'famille_a_avance' then vals := vals || jsonb_build_object('libelle', coalesce(avance.libelle_famille, avance.libelle), 'quand', _bo_quand(avance.coche_le));
           cible := avance.id;
      when 'tache_due' then vals := vals || jsonb_build_object('libelle', due.libelle, 'quand', _bo_quand(due.echeance)); cible := due.id; ech := due.echeance;
      when 'attente_relais' then vals := vals || jsonb_build_object('pole', coalesce((select nom from poles where id = rel.pole_relais), rel.pole_relais),
                                   'quand', 'd''ici ' || coalesce(_bo_jour_mots(rel.echeance), 'quelques jours')); cible := rel.id; ech := rel.echeance;
      when 'attente_organisme' then vals := vals || jsonb_build_object('libelle', orga, 'quand', 'le ' || _bo_jour_mots(proch.echeance)); cible := proch.id; ech := proch.echeance;
      when 'tache_a_venir' then vals := vals || jsonb_build_object('libelle', proch.libelle, 'quand', 'le ' || _bo_jour_mots(proch.echeance));
           cible := proch.id; ech := proch.echeance;
      when 'attente_famille' then vals := vals || jsonb_build_object('quand', 'le ' || _bo_jour_mots(proch.echeance), 'question', coalesce(proch.question, proch.libelle));
           cible := proch.id; ech := proch.echeance;
      else null;
    end case;
    -- vérification du 28/12 : en lecture restreinte (bureau, gouvernement), ni le détail des démarches ni ce que l'équipe a écrit
    if niv <> 'complet' then
      vals := vals || jsonb_build_object('libelle', case when r.code in ('famille_bloquee','famille_a_avance') then 'une étape de la famille' else vals->>'libelle' end,
                                         'question', null);
    end if;
    c_est := r.c_est_a;
    c_mot := case c_est when 'nous' then 'nous' || coalesce(', ' || _bo_quand(coalesce(ech, now())), '')
                        when 'famille' then 'la famille'
                        when 'pole' then 'le pôle ' || coalesce((select nom from poles where id = rel.pole_relais), '')
                        when 'organisme' then coalesce(orga, 'un service') end;
    return ret || jsonb_build_object('regle', r.code, 'titre', _bo_gabarit(r.titre, vals), 'raison', case when niv = 'complet' then nullif(_bo_gabarit(r.raison, vals), '') end,
                    'bouton', _bo_gabarit(r.bouton, vals), 'type', case when r.code = 'tache_due' then
                       case due.type when 'orienter' then 'orienter' when 'mobiliser' then 'mobiliser' when 'rdv' then 'rdv' else 'expliquer' end else r.type end,
                    'c_est_a', c_est, 'c_est_a_mot', c_mot, 'cible_id', cible, 'echeance', ech,
                    'en_retard_jours', case when ech is not null and ech < now() - interval '1 day'
                                            then ((now() at time zone 'Europe/Paris')::date - (ech at time zone 'Europe/Paris')::date) end);
  end loop;
  return ret || jsonb_build_object('regle', 'sans_date', 'titre', 'Fixer le prochain point', 'bouton', 'Fixer un point', 'type', 'point_suivi',
                                   'c_est_a', 'nous', 'c_est_a_mot', 'nous');
end $$;

-- §12 La fiche d'une demande (une seule adresse : #demande/DOS-…) -------------------------------------------------

create or replace function public._bo_demarche_json(x public.demarches_famille, p_famille boolean) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', x.id, 'besoin_id', x.besoin_id, 'ordre', x.ordre,
    'libelle', case when p_famille then coalesce(x.libelle_famille, x.libelle) else x.libelle end,
    'comment_faire', x.comment_faire, 'a_dire', x.a_dire, 'ne_rien_noter', x.ne_rien_noter, 'question', x.question,
    'options', case when cardinality(x.options) > 0 then to_jsonb(x.options) end, 'reponse', x.reponse, 'etat', x.etat, 'bloque_motif', x.bloque_motif,
    'guichet', x.guichet, 'lien', x.lien, 'bonne_nouvelle', x.bonne_nouvelle, 'coche_le', x.coche_le, 'coche_source', x.coche_source,
    'coche_par', case when not p_famille then _bo_prenom(x.coche_par) end,
    'fiche', (select jsonb_build_object('cle', f.cle, 'titre', f.titre, 'lien', f.lien_officiel) from fiches_demarches f where f.cle = x.fiche_cle and (f.actif or not p_famille)),
    'service', (select jsonb_build_object('id', s.id, 'nom', s.nom, 'telephone', s.telephone, 'site', s.site, 'adresse', s.adresse, 'horaires', s.horaires,
                                          'a_apporter', to_jsonb(s.a_apporter)) from services_exterieurs s where s.id = x.service_id and (s.actif or not p_famille)),
    'visible_famille', case when not p_famille then x.visible_famille end)) $$;

create or replace function public._bo_acc_json(a public.accompagnement, p_niveau text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(case when p_niveau = 'complet' then jsonb_build_object(
      'id', a.id, 'besoin_id', a.besoin_id, 'type', a.type, 'libelle', a.libelle, 'detail', a.detail, 'libelle_famille', a.libelle_famille,
      'visible_famille', a.visible_famille, 'etat', a.etat, 'condition', a.condition,
      'responsable', case when a.responsable_id is not null then jsonb_build_object('id', a.responsable_id, 'prenom', _bo_prenom(a.responsable_id)) end,
      'echeance', a.echeance, 'creneau', a.creneau, 'question', a.question, 'fiche_cle', a.fiche_cle,
      'service', (select jsonb_build_object('id', s.id, 'nom', s.nom) from services_exterieurs s where s.id = a.service_id),
      'niveau_orientation', a.niveau_orientation, 'retour_prevu_le', a.retour_prevu_le,
      'pole_relais', a.pole_relais, 'pole_relais_nom', (select nom from poles where id = a.pole_relais), 'relais_statut', a.relais_statut,
      'relais_reponse', a.relais_reponse, 'relais_motif', a.relais_motif, 'lieu', a.lieu, 'rdv_le', a.rdv_le,
      'exceptionnel_motif', a.exceptionnel_motif, 'personnes', a.personnes, 'duree_min', a.duree_min, 'resultat', a.resultat,
      'compte_rendu', a.compte_rendu, 'fait_le', a.fait_le, 'fait_par', _bo_prenom(a.fait_par), 'proposee', a.proposee,
      'en_retard', a.etat = 'a_faire' and a.echeance < now() and a.type <> 'relais')
    else jsonb_build_object('id', a.id, 'besoin_id', a.besoin_id, 'type', a.type, 'libelle', a.libelle, 'etat', a.etat,
      'responsable', case when a.responsable_id is not null then jsonb_build_object('id', a.responsable_id, 'prenom', _bo_prenom(a.responsable_id)) end,
      'echeance', a.echeance, 'pole_relais', a.pole_relais, 'relais_statut', a.relais_statut, 'fait_le', a.fait_le) end) $$;

-- {dit} : ce que la famille a écrit, en une phrase (phrases écrites par le pôle, jamais une liste de cases)
create or replace function public._bo_dit(p_demande uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; g text; typ text; bes text[]; lieu text; dt date; t text; objet text; n int;
begin
  select * into d from demandes where id = p_demande;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select phrase into objet from phrases_famille where guide_cle = g and option = '__objet__';
  select string_agg(coalesce(p.phrase, lower(o)), ' et ') into typ
    from jsonb_array_elements_text(case when jsonb_typeof(d.reponses->'type') = 'array' then d.reponses->'type' else '[]' end) o
    left join phrases_famille p on p.guide_cle = g and p.option = o;
  select array_agg(coalesce(p.phrase, lower(o))) into bes
    from jsonb_array_elements_text(case when jsonb_typeof(d.reponses->'besoin') = 'array' then d.reponses->'besoin' else '[]' end) o
    left join phrases_famille p on p.guide_cle = g and p.option = o;
  select coalesce(p.phrase, d.reponses->>'lieu') into lieu from (select 1) z left join phrases_famille p on p.guide_cle = g and p.option = d.reponses->>'lieu';
  begin dt := nullif(d.reponses->>'date', '')::date; exception when others then dt := null; end;
  t := 'Vous nous avez écrit pour ' || coalesce(typ, objet, 'votre demande')
       || coalesce(' du ' || _bo_date_mots(dt), '') || coalesce(', ' || lieu, '') || '.';
  n := coalesce(cardinality(bes), 0);
  if n > 0 then
    t := t || ' Vous avez besoin de ' || case when n = 1 then bes[1]
                                              when n = 2 then bes[1] || ' et ' || bes[2]
                                              when n = 3 then bes[1] || ', ' || bes[2] || ' et ' || bes[3]
                                              else bes[1] || ', ' || bes[2] || ', ' || bes[3] || ', et de ' || (n - 3) ||
                                                   case when n - 3 = 1 then ' autre chose' else ' autres choses' end || ' que j''ai bien notées' end || '.';
  end if;
  return t;
end $$;

create or replace function public.fiche_demande(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; niv text; complet boolean; res jsonb; pr profils;
begin
  select * into d from demandes where id = p_demande;
  niv := niveau_demande(p_demande);
  if d.id is null or niv not in ('complet','supervision','resume') then raise exception 'Demande introuvable.'; end if;
  complet := niv = 'complet';
  select * into pr from profils where id = d.auteur_id;
  res := jsonb_build_object(
    'niveau', niv,
    'demande', jsonb_strip_nulls(jsonb_build_object('id', d.id, 'numero', d.numero, 'motif', coalesce(d.motif, d.objet), 'service_id', d.service_id,
        'pole_id', d.pole_id, 'pole_nom', (select nom from poles where id = d.pole_id), 'urgente', coalesce(d.urgente, false), 'sante', coalesce(d.sante, false),
        'deuil', _est_deuil(d), 'deuil_dossier_id', case when _est_deuil(d) then (select id from deuil_dossiers where demande_id = d.id) end,
        'created_at', d.created_at, 'statut', d.statut, 'issue', d.issue, 'premiere_reponse_le', d.premiere_reponse_le,
        'objectif_h', _bo_objectif_h(d), 'canal_prefere', d.canal_prefere, 'creneau_prefere', case when complet then d.creneau_prefere end)),
    'personne', jsonb_strip_nulls(jsonb_build_object('prenom', _bo_prenom(d.auteur_id), 'profil_id', case when complet then d.auteur_id end,
        'ville', case when complet then pr.ville end,
        'aine', case when complet then coalesce(pr.date_naissance <= current_date - interval '60 years', false) end,
        'pour', case when complet and d.pour_personne_id is not null then (select initcap(split_part(coalesce(x.prenom, ''), ' ', 1)) from personnes x where x.id = d.pour_personne_id) end)),
    'pastilles', jsonb_build_object(
        'prefere_appel', d.canal_prefere = 'appel' or exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id
                           and not coalesce(m.interne, false) and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)'),
        'coche_elle_meme', exists (select 1 from demarches_famille x where x.demande_id = d.id and x.coche_source = 'famille'),
        'partage_poles', pr.consentement_poles_le is not null or _bo_accord(d.id, 'partage_pole')),
    'prochaine', prochaine_chose(p_demande),
    'besoins', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', b.id, 'cle', b.cle, 'libelle', b.libelle, 'sous_titre', b.sous_titre, 'etat', b.etat, 'regle_quand', b.regle_quand,
        'a_savoir', case when complet then b.a_savoir end, 'a_la_maison', b.a_la_maison, 'resultat', b.resultat,
        'progression', (select jsonb_build_object('faites', count(*) filter (where etat = 'fait'), 'total', count(*))
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null),
        'demarches', case when complet then (select coalesce(jsonb_agg(_bo_demarche_json(x, false) order by x.ordre), '[]')
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null) end,
        'accompagnement', (select coalesce(jsonb_agg(_bo_acc_json(a, niv) order by (a.etat = 'fait'), a.echeance nulls last), '[]')
                          from accompagnement a where a.besoin_id = b.id and a.etat <> 'annule'),
        'annonces', case when complet then (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'nature', n.nature, 'etat', n.etat, 'publiee_le', n.publiee_le)), '[]')
                          from annonces_bonne_nouvelle n where n.demande_id = d.id and b.a_la_maison) end)) order by b.ordre), '[]')
        from demande_besoins b where b.demande_id = d.id),
    'hors_besoin', (select coalesce(jsonb_agg(_bo_acc_json(a, niv) order by a.echeance nulls last), '[]')
                      from accompagnement a where a.demande_id = d.id and a.besoin_id is null and a.etat <> 'annule'),
    'chronologie', chronologie_demande(p_demande, 3));
  if complet then
    res := res || jsonb_build_object(
      'dit', _bo_dit(p_demande),
      'reponses', d.reponses,
      'description', d.description,
      'points', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'le', s.le, 'resultat', s.resultat, 'essai', s.essai, 'duree_min', s.duree_min,
                    'phrase', s.phrase, 'aide', s.aide, 'par', _bo_prenom(s.par), 'prochain_point_le', s.prochain_point_le) order by s.le desc), '[]')
                 from (select * from points_suivi where demande_id = d.id order by le desc limit 5) s),
      'accords', (select coalesce(jsonb_agg(jsonb_build_object('objet', a.objet, 'precision', a.precision, 'moyen', a.moyen, 'donne_le', a.donne_le)), '[]')
                    from demande_accords a where a.demande_id = d.id and a.retire_le is null),
      'bilan', (select to_jsonb(b) - 'foyer_id' - 'corrections' from bilans_demande b where b.demande_id = d.id));
  else
    res := res || jsonb_build_object('echanges', 'Les échanges avec la famille sont lus seulement par le pôle qui suit.');
  end if;
  return res;
end $$;

-- La chronologie : l'équipe voit tout ; le bureau voit les types seulement ; la famille ce qui la concerne
create or replace function public.chronologie_demande(p_demande uuid, p_limite int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare niv text := niveau_demande(p_demande);
begin
  if niv = 'aucun' then raise exception 'Demande introuvable.'; end if;
  return (select coalesce(jsonb_agg(z.j order by z.le desc), '[]') from (
    select j.le, jsonb_strip_nulls(jsonb_build_object('le', j.le, 'type', j.type, 'acteur', j.acteur,
             'qui', case when niv = 'complet' or (niv = 'famille' and j.acteur = 'equipe') then _bo_prenom(j.acteur_id) end,
             'resume', case when niv in ('complet','famille') then j.resume
                            else case j.type when 'message_envoye' then 'Message envoyé à la famille' when 'reponse_famille' then 'La famille a écrit'
                                             when 'point' then 'Point de suivi' when 'point_manque' then 'Appel sans réponse' when 'demarche' then 'Une démarche a avancé'
                                             when 'relais' then 'Relais entre pôles' when 'orientation' then 'Orientation vers un service' when 'besoin' then 'Besoin noté'
                                             when 'annonce' then 'Annonce aux membres' when 'bilan' then 'Bilan de clôture' when 'avis' then 'Avis de la famille'
                                             when 'prise' then 'Demande prise' when 'confiee' then 'Demande confiée' when 'recue' then 'Demande reçue'
                                             when 'etat' then 'État changé' when 'plan' then 'Plan validé' else 'Action de l''équipe' end end,
             'objet_id', case when niv = 'complet' then j.objet_id end)) as j
      from demande_journal j
     where j.demande_id = p_demande and (niv <> 'famille' or j.visible_famille)
     order by j.le desc limit greatest(1, least(coalesce(p_limite, 50), 500))) z);
end $$;

-- §13 La liste des demandes et « Ma journée » ------------------------------------------------------------------

create or replace function public._bo_groupe(p_regle text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_regle when 'urgence_sans_contact' then 'urgent' when 'point_du_jour' then 'points_du_jour'
                      when 'famille_bloquee' then 'bloquees' when 'famille_a_repondu' then 'ont_avance' when 'famille_a_avance' then 'ont_avance'
                      when 'sans_referent' then 'a_prendre' when 'attente_relais' then 'plus_tard' when 'attente_organisme' then 'plus_tard'
                      when 'attente_famille' then 'plus_tard' when 'tache_a_venir' then 'plus_tard' when 'terminee' then 'terminees' else 'a_nous' end $$;

create or replace function public.liste_demandes(p_vue text default 'a_moi', p_filtres jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); bureau boolean; r record; pc jsonb; ligne jsonb; g text; lignes jsonb := '{}'; ordre text[];
        titres jsonb; out jsonb := '[]'; k text; mes_poles text[]; n_ouvertes int := 0; n_bloquees int := 0; n_retard int := 0;
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  select coalesce(array_agg(pole_id), '{}') into mes_poles from pole_membres where profil_id = moi and fonction <> 'jeune_releve';
  if p_vue not in ('a_moi','mon_pole','a_prendre','toutes','terminees') then raise exception 'Vue inconnue.'; end if;
  if p_vue = 'toutes' and not bureau then p_vue := 'mon_pole'; end if;
  for r in
    select d.* from demandes d
     where case p_vue
             when 'a_moi' then d.statut not in ('resolue','close') and (d.referent_id = moi or exists (select 1 from accompagnement a where a.demande_id = d.id
                                and a.etat = 'a_faire' and a.responsable_id = moi))
             when 'mon_pole' then d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
             when 'a_prendre' then d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
             when 'toutes' then d.statut not in ('resolue','close')
             else d.statut in ('resolue','close') and d.updated_at > now() - interval '90 days'
                  and (d.pole_id = any(mes_poles) or d.referent_id = moi or bureau) end
       and (nullif(p_filtres->>'pole', '') is null or d.pole_id = p_filtres->>'pole')
       and (nullif(p_filtres->>'service_id', '') is null or d.service_id = p_filtres->>'service_id')
     order by d.created_at
  loop
    continue when niveau_demande(r.id) not in ('complet','supervision','resume');
    pc := prochaine_chose(r.id);
    continue when nullif(p_filtres->>'c_est_a', '') is not null and pc->>'c_est_a' is distinct from p_filtres->>'c_est_a';
    continue when coalesce((p_filtres->>'en_retard')::boolean, false) and coalesce((pc->>'en_retard_jours')::int, 0) = 0;
    g := _bo_groupe(pc->>'regle');
    ligne := jsonb_strip_nulls(jsonb_build_object('demande_id', r.id, 'numero', r.numero, 'prenom', _bo_prenom(r.auteur_id),
      'pour', case when r.pour_personne_id is not null and niveau_demande(r.id) = 'complet'
                   then (select initcap(split_part(coalesce(x.prenom, ''), ' ', 1)) from personnes x where x.id = r.pour_personne_id) end,
      'motif', coalesce(r.motif, r.objet), 'ville', case when niveau_demande(r.id) = 'complet' then (select ville from profils where id = r.auteur_id) end,
      'pole_id', r.pole_id, 'pole_nom', (select nom from poles where id = r.pole_id), 'etat', pc->>'etat', 'etat_mot', pc->>'etat_mot',
      'suivie_par', pc->'suivie_par', 'c_est_a', pc->>'c_est_a', 'c_est_a_mot', pc->>'c_est_a_mot', 'elle_doit', pc->'elle_doit',
      'prochaine', jsonb_build_object('regle', pc->>'regle', 'type', pc->>'type', 'titre', pc->>'titre', 'raison', pc->>'raison',
                                      'bouton', pc->>'bouton', 'cible_id', pc->>'cible_id', 'echeance', pc->>'echeance'),
      'urgent', (pc->>'urgent')::boolean, 'en_retard_jours', (pc->>'en_retard_jours')::int, 'groupe', g, 'cree_le', r.created_at));
    lignes := jsonb_set(lignes, array[g], coalesce(lignes->g, '[]') || ligne);
    if g <> 'terminees' then n_ouvertes := n_ouvertes + 1; end if;
    if g = 'bloquees' then n_bloquees := n_bloquees + 1; end if;
    if coalesce((pc->>'en_retard_jours')::int, 0) > 0 then n_retard := n_retard + 1; end if;
  end loop;
  ordre := array['urgent','points_du_jour','bloquees','ont_avance','a_nous','plus_tard','a_prendre','terminees'];
  titres := jsonb_build_object(
    'urgent', jsonb_build_array('Urgent', 'Toujours en premier.'),
    'points_du_jour', jsonb_build_array('Points de suivi à faire aujourd''hui', 'Ses réponses cochent ses démarches.'),
    'bloquees', jsonb_build_array('Familles bloquées', 'Une aide à donner : expliquer, orienter, mobiliser.'),
    'ont_avance', jsonb_build_array('Familles qui ont avancé', 'Elles ont coché une étape ou écrit depuis le dernier point.'),
    'a_nous', jsonb_build_array('À nous d''agir', 'Une chose à faire pour l''équipe.'),
    'plus_tard', jsonb_build_array('Elles avancent, prochain point plus tard', 'C''est à la famille ou à un service. Rien à faire avant la date.'),
    'a_prendre', jsonb_build_array('À prendre', 'Personne ne suit encore.'),
    'terminees', jsonb_build_array('Terminées', 'Réglées ou fermées depuis 90 jours.'));
  foreach k in array ordre loop
    if lignes ? k then
      out := out || jsonb_build_object('cle', k, 'titre', titres->k->>0, 'aide', titres->k->>1, 'nombre', jsonb_array_length(lignes->k), 'lignes', lignes->k);
    end if;
  end loop;
  return jsonb_build_object('vue', p_vue,
    'compteurs', jsonb_build_object(
      'a_moi', (select count(*) from demandes d where d.statut not in ('resolue','close') and (d.referent_id = moi
                  or exists (select 1 from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.responsable_id = moi))),
      'mon_pole', (select count(*) from demandes d where d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
                     and (not coalesce(d.sante, false) or d.referent_id = moi or dirige_le_pole(d.pole_id))),
      'a_prendre', (select count(*) from demandes d where d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
                     and (not coalesce(d.sante, false) or dirige_le_pole(d.pole_id))),
      'toutes', case when bureau then (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)) end),
    'groupes', out,
    'resume', jsonb_build_object('ouvertes', n_ouvertes, 'bloquees', n_bloquees, 'en_retard', n_retard));
end $$;

create or replace function public.ma_journee()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); l_moi jsonb; l_prendre jsonb; rdv jsonb; maison jsonb; bureau boolean; g jsonb; groupes jsonb := '[]';
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  l_moi := liste_demandes('a_moi', '{}');
  l_prendre := liste_demandes('a_prendre', '{}');
  select coalesce(jsonb_agg(jsonb_build_object('accompagnement_id', a.id, 'demande_id', a.demande_id, 'numero', d.numero, 'type', 'rdv',
           'titre', a.libelle, 'prenom', _bo_prenom(d.auteur_id), 'quand', coalesce(a.rdv_le, a.echeance), 'lieu', a.lieu,
           'heure', _bo_heure_mots(coalesce(a.rdv_le, a.echeance))) order by coalesce(a.rdv_le, a.echeance)), '[]') into rdv
    from accompagnement a join demandes d on d.id = a.demande_id
   where a.responsable_id = moi and a.etat = 'a_faire' and a.type in ('rdv','appel','deplacement')
     and (coalesce(a.rdv_le, a.echeance) at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date;
  select coalesce(jsonb_agg(z), '[]') into maison from (
    select jsonb_build_object('type', 'mobiliser', 'genre', 'annonce', 'annonce_id', n.id, 'demande_id', n.demande_id, 'numero', d.numero,
             'prenom', _bo_prenom(d.auteur_id), 'nature', n.nature, 'etat', n.etat,
             'titre', _bo_prenom(d.auteur_id) || ' a coché « Annoncer aux membres »', 'bouton', case when n.etat = 'validee' then 'Publier' else 'Relire avec elle' end) z
      from annonces_bonne_nouvelle n join demandes d on d.id = n.demande_id
     where n.etat in ('demandee','a_relire','validee') and (d.referent_id = moi or (n.etat = 'validee' and (dirige_le_pole(d.pole_id) or dirige_le_pole('communication'))))
    union all
    select jsonb_build_object('type', 'relais', 'genre', 'relais', 'accompagnement_id', (x->>'id')::uuid, 'demande_id', (x->>'demande_id')::uuid,
             'numero', x->>'numero', 'titre', x->>'libelle', 'raison', 'Demandé par le pôle ' || coalesce(x->>'pole_origine_nom', ''),
             'demande_par', x->>'demande_par', 'quand', x->>'echeance', 'relais_statut', x->>'relais_statut',
             'bouton', case when x->>'relais_statut' = 'envoye' then 'Accepter' else 'Répondre' end)
      from jsonb_array_elements(relais_recus()) x) y;
  -- les groupes de la journée, dans l'ordre fixe
  for g in select * from jsonb_array_elements(l_moi->'groupes') loop
    continue when g->>'cle' in ('plus_tard','terminees','a_prendre');
    groupes := groupes || g;
  end loop;
  if jsonb_array_length(rdv) > 0 then
    groupes := jsonb_build_array(jsonb_build_object('cle', 'heure_fixe', 'titre', 'À heure fixe', 'aide', 'Rendez-vous du jour, par heure.', 'nombre', jsonb_array_length(rdv), 'items', rdv)) || groupes;
  end if;
  if jsonb_array_length(maison) > 0 then
    groupes := groupes || jsonb_build_object('cle', 'pour_la_maison', 'titre', 'Pour la maison', 'aide', 'Annonces à relire, relais des autres pôles.', 'nombre', jsonb_array_length(maison), 'items', maison);
  end if;
  for g in select * from jsonb_array_elements(l_prendre->'groupes') loop
    groupes := groupes || g;
  end loop;
  -- l'urgent toujours en premier
  select coalesce(jsonb_agg(x order by (x->>'cle' <> 'urgent')), '[]') into groupes from jsonb_array_elements(groupes) x;
  return jsonb_build_object(
    'prenom', _bo_prenom(moi), 'jour', _bo_date_mots((now() at time zone 'Europe/Paris')::date),
    'groupes', groupes,
    'plus_tard', jsonb_build_object('nombre', (select count(*) from accompagnement a join demandes d on d.id = a.demande_id
                    where a.responsable_id = moi and a.etat = 'a_faire' and a.echeance > _bo_fin_du_jour() and a.echeance <= now() + interval '7 days'
                      and d.statut not in ('resolue','close')),
                  'prochaines', (select coalesce(jsonb_agg(jsonb_build_object('libelle', z.libelle, 'echeance', z.echeance, 'numero', z.numero)), '[]') from (
                      select a.libelle, a.echeance, d.numero from accompagnement a join demandes d on d.id = a.demande_id
                       where a.responsable_id = moi and a.etat = 'a_faire' and a.echeance > _bo_fin_du_jour() and d.statut not in ('resolue','close')
                       order by a.echeance limit 5) z)),
    'bureau', case when bureau then jsonb_build_object(
        'a_repartir', (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)
                         and (d.pole_id is null or d.referent_id is null) and d.created_at < now() - interval '24 hours'),
        'nouveaux_inscrits', (select count(*) from profils p where p.charte_signee_le is not null and p.accueilli_le is null
                                and p.efface_le is null and p.sortie_le is null)) end,
    'arrivees', (select count(*) from jsonb_array_elements(arrivees_recentes()) x where not coalesce((x->>'coucou_fait')::boolean, false)),
    'engagement', (select jsonb_build_object('minutes', coalesce(sum(t.minutes), 0), 'familles', count(distinct t.demande_id),
                     'points', (select count(*) from points_suivi s where s.par = moi and s.le >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'))
                     from temps_donne t where t.profil_id = moi and t.statut in ('compte','valide')
                      and t.le >= date_trunc('month', now() at time zone 'Europe/Paris')::date));
end $$;

-- §14 L'espace de la famille ------------------------------------------------------------------------------------
create or replace function public.espace_demande(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; g text; objet text; proch accompagnement; c text;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_famille_demande(p_demande) then raise exception 'Demande introuvable.'; end if;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select phrase into objet from phrases_famille where guide_cle = g and option = '__objet__';
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' and a.visible_famille
   order by a.echeance limit 1;
  c := case when d.statut in ('resolue','close') then null
            when exists (select 1 from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' and a.visible_famille)
                 and not exists (select 1 from demarches_famille x where x.demande_id = d.id and x.etat in ('a_faire','en_cours','bloque') and x.annule_le is null)
              then 'Nous attendons la réponse de notre pôle ' || coalesce((select p.nom from accompagnement a join poles p on p.id = a.pole_relais
                     where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' limit 1), '')
            when exists (select 1 from demarches_famille x where x.demande_id = d.id and x.visible_famille and x.etat in ('a_faire','en_cours','bloque') and x.annule_le is null)
              then 'À vous de jouer'
            else 'Nous nous en occupons' end;
  return jsonb_strip_nulls(jsonb_build_object(
    'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'titre', coalesce(initcap(left(objet, 1)) || substr(objet, 2), coalesce(d.motif, d.objet)),
        'pole_nom', (select nom from poles where id = d.pole_id), 'statut', d.statut,
        'etat_mot', case when d.statut in ('resolue','close') then _bo_etat_mot(d)
                         when d.referent_id is not null then coalesce(_bo_prenom(d.referent_id), 'Quelqu''un') || ' vous accompagne'
                         else 'Reçue. Quelqu''un de la maison vous répond d''ici le ' || _bo_jour_mots(
                              case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                                   else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end) || '.' end,
        'c_est_a', c, 'accompagnant', _bo_prenom(d.referent_id),
        'prochain_point', case when proch.id is not null then jsonb_build_object('le', proch.echeance, 'mots', _bo_jour_mots(proch.echeance), 'creneau', proch.creneau) end),
    'besoins', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'libelle', coalesce(b.libelle_famille, b.libelle), 'sous_titre', b.sous_titre,
          'a_savoir', b.a_savoir, 'a_la_maison', b.a_la_maison, 'etat', b.etat,
          'progression', (select jsonb_build_object('faites', count(*) filter (where etat = 'fait'), 'total', count(*))
                            from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.visible_famille),
          'demarches', (select coalesce(jsonb_agg(_bo_demarche_json(x, true) || jsonb_strip_nulls(jsonb_build_object('annonce',
                            (select jsonb_build_object('id', n.id, 'etat', n.etat) from annonces_bonne_nouvelle n where n.demande_id = d.id and n.nature = x.bonne_nouvelle)))
                          order by x.ordre), '[]')
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.visible_famille))) order by b.ordre), '[]')
        from demande_besoins b where b.demande_id = d.id),
    'accompagnement', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'type', a.type, 'libelle', a.libelle_famille, 'etat', a.etat,
          'quand', case when a.etat = 'fait' then a.fait_le else a.echeance end,
          'mots', case when a.etat = 'fait' then 'le ' || _bo_jour_mots(a.fait_le) else 'd''ici le ' || _bo_jour_mots(a.echeance) end)
          order by (a.etat = 'fait'), a.echeance), '[]')
        from accompagnement a where a.demande_id = d.id and a.visible_famille and a.libelle_famille is not null and a.etat in ('a_faire','fait')),
    'annonces', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', n.id, 'nature', n.nature, 'etat', n.etat, 'niveau', n.niveau, 'texte', n.texte,
          'titre', n.titre, 'date_evenement', n.date_evenement, 'heure', n.heure, 'lieu_large', n.lieu_large, 'publiee_le', n.publiee_le))), '[]')
        from annonces_bonne_nouvelle n where n.demande_id = d.id),
    'bilan', (select jsonb_strip_nulls(jsonb_build_object('resultat', b.resultat, 'phrase', b.phrase, 'avis', b.avis, 'avis_le', b.avis_le,
          'avis_a_donner', b.avis is null and b.avis_demande_le is not null, 'deuil', b.deuil)) from bilans_demande b where b.demande_id = d.id),
    'temoignage', (select jsonb_build_object('id', t.id, 'statut', t.statut, 'forme', t.forme, 'texte', t.texte_famille)
                     from temoignages t where t.demande_id = d.id and t.statut <> 'retire' order by t.cree_le desc limit 1),
    'chronologie', chronologie_demande(p_demande, 8)));
end $$;

-- Une seule adresse par demande : #demande/DOS-2026-0001 → l'identifiant (si la personne a le droit de la voir)
create or replace function public.demande_par_numero(p_numero text)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select d.id from demandes d where upper(d.numero) = upper(btrim(p_numero))
     and niveau_demande(d.id) in ('complet','supervision','resume','famille') limit 1 $$;

-- §15 La réponse unique à la famille : des blocs écrits à l'avance, remplis avec la demande, relus par un humain ----
-- Modèles repris de 04-REDACTION.md (rédactrice, 27/12/2026). Statut « propose » : le pôle les valide (marquer_revu).
-- Conventions : {variable} se remplit tout seul ; [à compléter] reste à écrire par la personne qui envoie.

create table if not exists public.modeles_reponse_blocs (
  modele_cle text not null references public.modeles_reponse(cle) on delete cascade,
  ordre smallint not null,
  bloc text not null check (bloc in ('salutation','ouverture','dit','nous_faisons','vous_faites','prochain_contact','corps','signature')),
  titre text not null check (char_length(titre) <= 80),
  texte text not null check (char_length(texte) <= 1000),
  si_vide text not null default 'completer' check (si_vide in ('completer','masquer')),
  primary key (modele_cle, ordre)
);

insert into public.modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, source, statut)
select v.cle, null, null, v.etape, v.titre, v.texte, 'Repris de 04-REDACTION.md (rédactrice relation familles, 27/12/2026). Relu pour le socle le 28/12/2026.', 'propose'
from (values
  ('bo:accuse', 'accueil', 'Accusé de réception', 'M1'),
  ('bo:appelez-moi', 'accueil', '« Appelez-moi plutôt » : je vous appelle', 'M2a'),
  ('bo:recapitulatif', 'solution', 'Récapitulatif après l''appel', 'M2c'),
  ('bo:pas-joint', 'suivi', 'Je vous ai appelée : pas de réponse', 'M2d'),
  ('bo:document', 'pieces', 'Demander un document', 'M3'),
  ('bo:relance-douce', 'suivi', 'Relance douce', 'M4a'),
  ('bo:relance-2', 'suivi', 'Deuxième relance', 'M4b'),
  ('bo:orientation', 'solution', 'Orientation vers un service', 'M5'),
  ('bo:relais', 'solution', 'Relais vers un autre pôle', 'M6'),
  ('bo:bonne-nouvelle', 'suivi', 'Bonne nouvelle, démarche aboutie', 'M7'),
  ('bo:cloture', 'cloture', 'Clôture, avec demande d''avis', 'M8'),
  ('bo:sans-nouvelles', 'cloture', 'Clôture sans nouvelles', 'M9'),
  ('bo:hors-champ', 'tri', 'Hors de notre champ, avec bienveillance', 'M10')
) v(cle, etape, titre, texte)
on conflict (cle) do nothing;

insert into public.modeles_reponse_blocs (modele_cle, ordre, bloc, titre, texte, si_vide)
select v.m, v.o, v.b, v.t, v.x, v.s from (values
  -- M1 Accusé de réception
  ('bo:accuse', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:accuse', 2, 'ouverture', 'Ouverture', '{ouverture}', 'masquer'),
  ('bo:accuse', 3, 'corps', 'Qui vous accompagne', 'Je m''appelle {referent}, du pôle {pole}, et c''est moi qui vous accompagne.', 'completer'),
  ('bo:accuse', 4, 'dit', 'Ce que vous nous avez dit', '{dit}', 'masquer'),
  ('bo:accuse', 5, 'nous_faisons', 'Comment on vous accompagne', 'De notre côté : {nous_faisons}.', 'masquer'),
  ('bo:accuse', 6, 'prochain_contact', 'Prochain contact', 'Je reviens vers vous {prochain_contact}. Si vous préférez en parler de vive voix, répondez « Appelez-moi ».', 'completer'),
  ('bo:accuse', 7, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M2a « Appelez-moi plutôt »
  ('bo:appelez-moi', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:appelez-moi', 2, 'corps', 'Je vous appelle', 'Bien sûr, je vous appelle : ce sera plus simple de vive voix.', 'completer'),
  ('bo:appelez-moi', 3, 'prochain_contact', 'Prochain contact', 'Je vous téléphone {prochain_contact}. Si ce moment ne vous va pas, répondez simplement avec le jour et l''heure qui vous arrangent.', 'completer'),
  ('bo:appelez-moi', 4, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M2c Récapitulatif après l'appel
  ('bo:recapitulatif', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:recapitulatif', 2, 'ouverture', 'Ouverture', 'Merci pour notre échange de {jour_appel}. {ouverture}', 'completer'),
  ('bo:recapitulatif', 3, 'dit', 'Ce que vous nous avez dit', 'J''ai bien noté : {dit_court}.', 'masquer'),
  ('bo:recapitulatif', 4, 'nous_faisons', 'Comment on vous accompagne', 'De notre côté : {nous_faisons}.', 'masquer'),
  ('bo:recapitulatif', 5, 'vous_faites', 'Vos démarches', 'De votre côté : {vous_faites}. Cochez vos étapes dans votre espace.', 'masquer'),
  ('bo:recapitulatif', 6, 'prochain_contact', 'Prochain contact', 'Je vous rappelle {prochain_contact}, pour faire le point.', 'completer'),
  ('bo:recapitulatif', 7, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M2d Pas de réponse (message écrit court)
  ('bo:pas-joint', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:pas-joint', 2, 'corps', 'L''appel', 'J''ai essayé de vous appeler pour {objet}.', 'completer'),
  ('bo:pas-joint', 3, 'prochain_contact', 'Prochain contact', 'Je réessaie {prochain_contact}. Si un autre moment vous arrange, répondez avec le jour et l''heure. En attendant, vous pouvez cocher vos étapes dans votre espace.', 'completer'),
  ('bo:pas-joint', 4, 'signature', 'Signature', '{referent}', 'completer'),
  -- M3 Demander un document
  ('bo:document', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:document', 2, 'corps', 'Le document', 'Pour avancer sur {objet}, il nous faut {document}. {document_pourquoi}', 'completer'),
  ('bo:document', 3, 'corps', 'Comment l''envoyer', 'Le plus simple : une photo nette, à la lumière, envoyée depuis votre espace. Avant la photo, cachez les numéros personnels qui y figurent : nous n''en avons pas besoin.', 'completer'),
  ('bo:document', 4, 'corps', 'Si vous ne l''avez pas', 'Si vous ne l''avez pas, dites-le-moi : on trouve une solution ensemble.', 'completer'),
  ('bo:document', 5, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M4a Relance douce
  ('bo:relance-douce', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:relance-douce', 2, 'vous_faites', 'Vos démarches', 'Je prends de vos nouvelles pour {objet}. Il restait de votre côté : {vous_faites_1}.', 'completer'),
  ('bo:relance-douce', 3, 'corps', 'Si quelque chose coince', 'Si quelque chose coince, dites-le-moi, même en un mot. On peut aussi en parler au téléphone.', 'completer'),
  ('bo:relance-douce', 4, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M4b Deuxième relance
  ('bo:relance-2', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:relance-2', 2, 'corps', 'Où en êtes-vous', 'Je reviens vers vous pour {objet}, sans vouloir vous déranger. Dites-moi simplement où vous en êtes, en touchant une réponse : C''est fait, J''ai besoin d''aide, ou Ce n''est plus utile.', 'completer'),
  ('bo:relance-2', 3, 'prochain_contact', 'Prochain contact', 'Sans nouvelles, je vous appelle {prochain_contact}.', 'completer'),
  ('bo:relance-2', 4, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M5 Orientation
  ('bo:orientation', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:orientation', 2, 'corps', 'Le bon endroit', 'Pour {objet}, le bon endroit est {service}.', 'completer'),
  ('bo:orientation', 3, 'corps', 'Où et quand', 'Adresse : {service_adresse}. Ouvert {service_horaires}. {service_tel}', 'masquer'),
  ('bo:orientation', 4, 'corps', 'À emporter', 'À emporter : {a_emporter}.', 'masquer'),
  ('bo:orientation', 5, 'corps', 'Ce qu''on peut faire', 'Si vous voulez, je relis avec vous ce qu''il faut préparer, au téléphone.', 'completer'),
  ('bo:orientation', 6, 'prochain_contact', 'Prochain contact', 'Je vous appelle {prochain_contact} pour savoir comment ça s''est passé.', 'completer'),
  ('bo:orientation', 7, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M6 Relais vers un autre pôle
  ('bo:relais', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:relais', 2, 'corps', 'Le relais', 'Pour {objet_relais}, nous avons demandé l''aide de notre pôle {autre_pole}, qui connaît bien ce sujet.', 'completer'),
  ('bo:relais', 3, 'corps', 'Rien à répéter', 'Vous n''avez rien à répéter : ce qu''il faut savoir lui a été transmis.', 'completer'),
  ('bo:relais', 4, 'prochain_contact', 'Prochain contact', 'Je reviens vers vous avec sa réponse d''ici {date_relais}. Je reste avec vous pour {ce_que_je_garde}.', 'completer'),
  ('bo:relais', 5, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M7 Bonne nouvelle
  ('bo:bonne-nouvelle', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:bonne-nouvelle', 2, 'corps', 'La bonne nouvelle', 'Bonne nouvelle : {resultat}.', 'completer'),
  ('bo:bonne-nouvelle', 3, 'vous_faites', 'Ce qui reste', '{reste}', 'completer'),
  ('bo:bonne-nouvelle', 4, 'prochain_contact', 'Prochain contact', 'Je vous rappelle {prochain_contact}.', 'masquer'),
  ('bo:bonne-nouvelle', 5, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M8 Clôture
  ('bo:cloture', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:cloture', 2, 'corps', 'C''est réglé', 'Pour {objet}, c''est réglé : {resultat}.', 'completer'),
  ('bo:cloture', 3, 'corps', 'Votre avis', 'Merci pour votre confiance. Une dernière question : notre aide vous a-t-elle servi ? Touchez votre réponse dans votre espace : Oui, beaucoup. Un peu. Pas vraiment.', 'completer'),
  ('bo:cloture', 4, 'corps', 'La porte reste ouverte', 'Si le besoin revient, écrivez-moi : on reprend là où on s''était arrêtés.', 'completer'),
  ('bo:cloture', 5, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M9 Sans nouvelles
  ('bo:sans-nouvelles', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:sans-nouvelles', 2, 'corps', 'Pas de nouvelles', 'Je n''ai pas eu de nouvelles depuis le {date_dernier_echange} pour {objet}. J''espère que c''est bon signe.', 'completer'),
  ('bo:sans-nouvelles', 3, 'corps', 'La demande se ferme', 'Je ferme la demande pour l''instant. Un simple message suffit pour la rouvrir : on reprendra là où on s''était arrêtés.', 'completer'),
  ('bo:sans-nouvelles', 4, 'corps', 'Prenez soin de vous', 'Prenez soin de vous et de la famille.', 'completer'),
  ('bo:sans-nouvelles', 5, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer'),
  -- M10 Hors de notre champ
  ('bo:hors-champ', 1, 'salutation', 'Salutation', 'Bonjour {appel},', 'completer'),
  ('bo:hors-champ', 2, 'corps', 'Merci', 'Merci de nous avoir fait confiance pour {objet}.', 'completer'),
  ('bo:hors-champ', 3, 'corps', 'Ce qu''on ne peut pas', 'Là-dessus, nous ne pouvons pas {ce_qu_on_ne_peut_pas} : {raison_simple}.', 'completer'),
  ('bo:hors-champ', 4, 'corps', 'Ce qu''on peut', 'Mais voici ce que nous pouvons faire : {alternative}.', 'completer'),
  ('bo:hors-champ', 5, 'corps', 'La porte reste ouverte', 'Je reste disponible, et la porte de la maison reste ouverte.', 'completer'),
  ('bo:hors-champ', 6, 'signature', 'Signature', '{referent}, pôle {pole}, Diémé Kunda', 'completer')
) v(m, o, b, t, x, s)
where exists (select 1 from public.modeles_reponse where cle = v.m)
on conflict (modele_cle, ordre) do nothing;

-- Les variables d'une demande (sans IA : tirées des données ; une valeur vide reste vide)
create or replace function public._bo_variables(p_demande uuid, p_options jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; pr profils; g text; v jsonb; proch accompagnement; nf text; vf text; vf1 text; s services_exterieurs; dernier timestamptz;
        rel accompagnement; appel_le timestamptz; ou text;
begin
  select * into d from demandes where id = p_demande;
  select * into pr from profils where id = d.auteur_id;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' order by a.echeance limit 1;
  -- « De notre côté » : je vous envoie le guide, les fiches, les pistes ; puis ce que font les pôles et la maison (3 au plus)
  select concat_ws(', et ',
           'je vous envoie ' || string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t in ('expliquer','orienter')),
           string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t not in ('expliquer','orienter')))
    into nf from (
    select coalesce(a.libelle_famille, a.libelle) l, a.type t from accompagnement a
     where a.demande_id = d.id and a.etat = 'a_faire' and a.visible_famille and a.type <> 'point_suivi'
     order by (a.type in ('expliquer','orienter')) desc, a.echeance nulls last limit 3) z;
  nf := nullif(nf, '');
  select string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', '), min(z.l) filter (where z.r = 1) into vf, vf1 from (
    select coalesce(x.libelle_famille, x.libelle) l, row_number() over (order by b.ordre, x.ordre) r from demarches_famille x join demande_besoins b on b.id = x.besoin_id
     where x.demande_id = d.id and x.visible_famille and x.annule_le is null and x.etat in ('a_faire','en_cours','bloque') order by b.ordre, x.ordre limit 3) z;
  if nullif(p_options->>'service_id', '') is not null then
    select * into s from services_exterieurs where id::text = p_options->>'service_id' and actif;
  end if;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' order by a.cree_le desc limit 1;
  select max(le) into appel_le from points_suivi where demande_id = d.id and resultat = 'jointe';
  select greatest(max(m.created_at), (select max(le) from points_suivi where demande_id = d.id and resultat = 'jointe')) into dernier
    from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false);
  ou := case when proch.creneau is not null then proch.creneau
             when proch.echeance is null then null
             when extract(hour from proch.echeance at time zone 'Europe/Paris') >= 16 then 'en fin d''après-midi'
             when extract(hour from proch.echeance at time zone 'Europe/Paris') < 12 then 'dans la matinée'
             else 'en début d''après-midi' end;
  v := jsonb_build_object(
    -- forme d'adresse : le prénom ; dès 60 ans, le référent choisit (« Madame » ou « Monsieur » + nom) : jamais « Tonton » ni « Tata » par l'outil
    'appel', case when pr.date_naissance is not null and pr.date_naissance <= current_date - interval '60 years' then null else _bo_prenom(d.auteur_id) end,
    'referent', coalesce(_bo_prenom(coalesce(d.referent_id, auth.uid())), null),
    'pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = d.pole_id),
    'objet', coalesce((select phrase from phrases_famille where guide_cle = g and option = '__objet__'), 'votre demande'),
    'ouverture', (select phrase from phrases_famille where guide_cle = g and option = '__ouverture__'),
    'dit', _bo_dit(p_demande),
    'dit_court', lower(left(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), 1)) || substr(regexp_replace(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), '\.$', ''), 2),
    'nous_faisons', nf, 'vous_faites', vf, 'vous_faites_1', lower(left(vf1, 1)) || substr(vf1, 2),
    'prochain_contact', case when proch.echeance is not null then 'le ' || _bo_jour_mots(proch.echeance) || coalesce(', ' || ou, '') end,
    'jour_appel', case when appel_le is null then null when (appel_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date
                       then 'ce ' || case when extract(hour from appel_le at time zone 'Europe/Paris') >= 18 then 'soir' else 'jour' end
                       else _bo_jour_mots(appel_le) end,
    'service', s.nom, 'service_adresse', s.adresse, 'service_horaires', s.horaires,
    'service_tel', case when s.telephone is not null then 'Téléphone : ' || s.telephone || '.' end,
    'a_emporter', case when cardinality(s.a_apporter) > 0 then array_to_string(s.a_apporter[1:4], ', ') end,
    'autre_pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = rel.pole_relais),
    'objet_relais', (select lower(left(coalesce(b.libelle_famille, b.libelle), 1)) || substr(coalesce(b.libelle_famille, b.libelle), 2)
                       from demande_besoins b where b.id = rel.besoin_id),
    'date_relais', case when rel.echeance is not null then 'le ' || _bo_jour_mots(rel.echeance) end,
    'ce_que_je_garde', 'tout le reste',
    'reste', case when vf1 is null then 'Vous n''avez plus rien à faire.' else 'Il vous reste seulement : ' || lower(left(vf1, 1)) || substr(vf1, 2) || '.' end,
    'date_dernier_echange', _bo_date_mots((coalesce(dernier, d.created_at) at time zone 'Europe/Paris')::date),
    'responsable_pole', (select _bo_prenom(m.profil_id) from pole_membres m where m.pole_id = d.pole_id and m.fonction = 'responsable' limit 1));
  -- ce que la personne qui envoie a choisi ou écrit (document, résultat, raison…) l'emporte
  return v || coalesce(p_options - 'service_id', '{}');
end $$;

-- Composer : les blocs remplis, le texte, ce qui reste à compléter, le compte de mots et l'heure d'envoi
create or replace function public.composer_reponse(p_demande uuid, p_modele text, p_options jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; v jsonb; b record; t text; blocs jsonb := '[]'; texte text := ''; vide boolean; var text; nb int; mots int; m modeles_reponse;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  select * into m from modeles_reponse where cle = p_modele and actif;
  if m.cle is null or not exists (select 1 from modeles_reponse_blocs where modele_cle = p_modele) then raise exception 'Modèle introuvable.'; end if;
  v := _bo_variables(p_demande, p_options);
  for b in select * from modeles_reponse_blocs where modele_cle = p_modele order by ordre loop
    t := b.texte; vide := false;
    for var in select (regexp_matches(b.texte, '\{([a-z_0-9]+)\}', 'g'))[1] loop
      if coalesce(btrim(v->>var), '') = '' then
        if b.si_vide = 'masquer' then vide := true; end if;
        t := replace(t, '{' || var || '}', '[à compléter]');
      else
        t := replace(t, '{' || var || '}', v->>var);
      end if;
    end loop;
    t := btrim(regexp_replace(t, '\s{2,}', ' ', 'g'));
    if vide then
      blocs := blocs || jsonb_build_object('ordre', b.ordre, 'bloc', b.bloc, 'titre', b.titre, 'texte', null, 'vide', true);
    else
      blocs := blocs || jsonb_build_object('ordre', b.ordre, 'bloc', b.bloc, 'titre', b.titre, 'texte', t, 'vide', false);
      texte := texte || case when texte = '' then '' else E'\n' end || t;
    end if;
  end loop;
  nb := (select count(*) from regexp_matches(texte, '\[[^\]]*\]', 'g'));
  mots := coalesce(array_length(regexp_split_to_array(btrim(texte), '\s+'), 1), 0);
  return jsonb_build_object('modele', p_modele, 'titre', m.titre, 'statut_modele', m.statut, 'blocs', blocs, 'texte', texte,
    'a_completer', nb, 'mots', mots, 'secondes', round(mots / 2.4), 'trop_long', mots > 120,
    'nuit', _bo_nuit(now()) and not (_est_deuil(d) or coalesce(d.urgente, false)),
    'aine_sans_forme', (v->>'appel') is null,
    'en_meme_temps', jsonb_build_object(
       'expliquer_a_envoyer', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'libelle', coalesce(a.libelle_famille, a.libelle))), '[]')
                                 from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type in ('expliquer','orienter')),
       'prochain_point', (select jsonb_build_object('id', a.id, 'le', a.echeance, 'mots', _bo_jour_mots(a.echeance)) from accompagnement a
                           where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' order by a.echeance limit 1)));
end $$;

-- Envoyer : le SEUL chemin pour écrire à la famille. Le texte relu part tel quel ; rien ne part avec un [à compléter].
create or replace function public.envoyer_reponse(p_demande uuid, p_texte text, p_modele text default null, p_faire uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid; a uuid;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if p_texte is null or char_length(btrim(p_texte)) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(p_texte) > 4000 then raise exception 'Le message est trop long.'; end if;
  if p_texte ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(p_texte);
  insert into demande_messages (demande_id, contenu, interne) values (p_demande, btrim(p_texte), false) returning id into v;
  perform _bo_premiere_reponse(p_demande);
  -- « En même temps » : le guide, les fiches, les pistes envoyées passent à « Envoyé » (visibles dans son espace)
  foreach a in array coalesce(p_faire, '{}') loop
    if exists (select 1 from accompagnement where id = a and demande_id = p_demande and etat = 'a_faire' and type in ('expliquer','orienter')) then
      perform faire_accompagnement(a, jsonb_build_object('resultat', 'fait'));
    end if;
  end loop;
  return v;
end $$;

-- §16 La clôture par le bilan -------------------------------------------------------------------------------------

-- Les chiffres d'une demande, calculés (on compte ce que la famille a mené avec notre aide, jamais à sa place)
create or replace function public.chiffres_demande(p_demande uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d demandes; r jsonb;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or niveau_demande(p_demande) not in ('complet') then raise exception 'Demande introuvable.'; end if;
  select jsonb_build_object(
    'demarches_abouties', (select count(*) filter (where etat = 'fait') from demarches_famille where demande_id = d.id and annule_le is null),
    'demarches_total', (select count(*) from demarches_famille where demande_id = d.id and annule_le is null),
    'guides_envoyes', (select count(*) from accompagnement where demande_id = d.id and type = 'expliquer' and etat = 'fait'),
    'orientations', (select count(*) from accompagnement where demande_id = d.id and type = 'orienter' and etat = 'fait'),
    'orientations_vers', (select coalesce(jsonb_agg(distinct coalesce(s.nom, a.libelle)), '[]') from accompagnement a left join services_exterieurs s on s.id = a.service_id
                            where a.demande_id = d.id and a.type = 'orienter' and a.etat = 'fait'),
    'points_suivi', (select count(*) from points_suivi where demande_id = d.id and resultat = 'jointe'),
    'points_minutes', (select coalesce(sum(duree_min), 0) from points_suivi where demande_id = d.id),
    'appels_manques', (select count(*) from points_suivi where demande_id = d.id and resultat <> 'jointe'),
    'relais', (select count(*) from accompagnement where demande_id = d.id and type = 'relais' and etat = 'fait'),
    'relais_poles', (select coalesce(jsonb_agg(distinct p.nom), '[]') from accompagnement a join poles p on p.id = a.pole_relais
                       where a.demande_id = d.id and a.type = 'relais' and a.etat = 'fait'),
    'personnes_mobilisees', (select coalesce(sum(coalesce(personnes, 1)), 0) from accompagnement where demande_id = d.id and type = 'mobiliser' and etat = 'fait'),
    'membres_presents', (select count(*) from inscriptions i join annonces_bonne_nouvelle n on n.evenement_id = i.evenement_id
                           where n.demande_id = d.id and i.annulee_le is null),
    'annonces', (select count(*) from annonces_bonne_nouvelle where demande_id = d.id and etat = 'publiee'),
    'minutes', (select coalesce(sum(minutes), 0) from temps_donne where demande_id = d.id and statut in ('compte','valide') and not paye),
    'benevoles', (select count(distinct profil_id) from temps_donne where demande_id = d.id),
    'premiere_reponse_h', case when d.premiere_reponse_le is not null then round(extract(epoch from d.premiere_reponse_le - d.created_at) / 3600.0, 1) end,
    'objectif_h', _bo_objectif_h(d)) into r;
  return r;
end $$;

-- Terminer avec le bilan : résultat par besoin, chiffres, personnes aidées, une phrase ; la famille donne son avis en 3 boutons
-- p : { besoins: [{id, resultat, note}], personnes_aidees, phrase, retenu, histoire, corrections: {…}, issue (si fermée) }
create or replace function public.clore_avec_bilan(p_demande uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; x jsonb; n_ok int; n_or int; n_pb int; n_ko int; n_tot int; res text; iss text; ch jsonb; v uuid; foyer uuid;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if not (coalesce(d.referent_id = auth.uid(), false) or dirige_le_pole(d.pole_id)) then   -- vérification du 28/12 : sans référent, la direction seule
    raise exception 'Le bilan est rempli par la personne qui suit la demande, ou la direction du pôle.'; end if;
  if exists (select 1 from bilans_demande where demande_id = p_demande) then raise exception 'Le bilan de cette demande est déjà fait.'; end if;
  perform _bo_garde_texte(p->>'phrase'); perform _bo_garde_texte(p->>'retenu');
  for x in select * from jsonb_array_elements(coalesce(p->'besoins', '[]')) loop
    perform _bo_garde_texte(x->>'note');
    update demande_besoins set resultat = x->>'resultat', resultat_note = left(nullif(btrim(x->>'note'), ''), 300),
           etat = case x->>'resultat' when 'oriente_ailleurs' then 'oriente' when 'plus_besoin' then 'abandonne'
                                      when 'pas_abouti' then 'abandonne' else 'regle' end,
           regle_le = coalesce(regle_le, now())
     where id = (x->>'id')::uuid and demande_id = p_demande;
  end loop;
  if exists (select 1 from demande_besoins where demande_id = p_demande and resultat is null) then
    raise exception 'Choisissez un résultat pour chaque besoin.'; end if;
  select count(*) filter (where resultat in ('abouti_aide','fait_seule','regle')), count(*) filter (where resultat = 'oriente_ailleurs'),
         count(*) filter (where resultat = 'plus_besoin'), count(*) filter (where resultat = 'pas_abouti'), count(*)
    into n_ok, n_or, n_pb, n_ko, n_tot from demande_besoins where demande_id = p_demande;
  -- vérification du 28/12 : la raison de fermeture se choisit seulement quand la demande ne se règle pas
  if nullif(p->>'issue', '') is not null and p->>'issue' not in ('sans_nouvelles','annulee','hors_champ') then
    raise exception 'Raison de fermeture inconnue : sans nouvelles, annulée par la famille ou hors de notre champ.'; end if;
  res := case when n_tot = 0 and nullif(p->>'issue', '') is null then 'regle'      -- deuil (aucun besoin : le dossier de deuil a sa page)
              when n_tot - n_pb = 0 then 'plus_besoin'
              when n_ko = 0 and n_ok = 0 then 'confie'
              when n_ko = 0 then 'regle'
              when n_ok + n_or > 0 then 'en_partie'
              else 'pas_abouti' end;
  iss := case when res in ('regle','en_partie') then 'reglee' when res = 'confie' then 'orientee'
              else coalesce(nullif(p->>'issue', ''), case when res = 'plus_besoin' then 'annulee' else 'hors_champ' end) end;
  if iss = 'sans_nouvelles' and (_est_deuil(d) or coalesce(d.sante, false) or coalesce(d.urgente, false)) then
    raise exception 'Jamais de fermeture « sans nouvelles » pour un deuil, la santé ou une urgence.'; end if;
  ch := chiffres_demande(p_demande);
  select coalesce(pr.foyer_parent_id, pr.id) into foyer from profils pr where pr.id = d.auteur_id;
  insert into bilans_demande (demande_id, foyer_id, pole_id, service_id, motif_cle, deuil, sante, clos_par, resultat, issue, chiffres, chiffres_corriges,
                              corrections, personnes_aidees, phrase, ce_qu_on_retient, histoire_proposee, premiere_reponse_h, avis_demande_le)
  values (p_demande, foyer, d.pole_id, d.service_id, coalesce(d.motif, d.objet), _est_deuil(d), coalesce(d.sante, false), auth.uid(), res, iss, ch,
          coalesce(p->'corrections', 'null') <> 'null', nullif(p->'corrections', 'null'), nullif(p->>'personnes_aidees', '')::smallint,
          left(nullif(btrim(p->>'phrase'), ''), 300), left(nullif(btrim(p->>'retenu'), ''), 300), coalesce((p->>'histoire')::boolean, false),
          (ch->>'premiere_reponse_h')::numeric,
          case when _est_deuil(d) then null else now() end)   -- deuil : l'avis se demande après les 40 jours (dossier de deuil)
  returning id into v;
  perform set_config('dk.bilan', p_demande::text, true);
  update demandes set statut = case when iss in ('reglee','orientee') then 'resolue'::statut_demande else 'close'::statut_demande end, issue = iss
   where id = p_demande;
  perform set_config('dk.bilan', '', true);
  update accompagnement set etat = 'annule' where demande_id = p_demande and etat in ('propose','si_besoin','a_faire') and type <> 'relais';
  perform _bo_noter(p_demande, 'bilan', 'bilan', 'Bilan : ' || case res when 'regle' then 'réglée' when 'en_partie' then 'réglée en partie'
                     when 'confie' then 'confiée à un service' when 'plus_besoin' then 'plus besoin' else 'pas aboutie' end, true, v);
  return jsonb_build_object('bilan_id', v, 'resultat', res, 'issue', iss, 'chiffres', ch);
end $$;

-- Garde : quand bo_cloture_par_bilan = 'oui', l'équipe ne termine plus une demande sans bilan (la famille, elle, peut toujours dire « C'est réglé »)
create or replace function public._bo_trg_cloture() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.statut in ('resolue','close') and old.statut not in ('resolue','close')
     and coalesce((select valeur from reglages where cle = 'bo_cloture_par_bilan'), 'non') = 'oui'
     and coalesce(current_setting('dk.bilan', true), '') <> new.id::text
     and coalesce(current_setting('dk.systeme', true), '') <> '1'
     and auth.uid() is not null and auth.uid() is distinct from new.auteur_id and not _est_famille_demande(new.id)
     and not exists (select 1 from bilans_demande where demande_id = new.id) then
    raise exception using message = 'Une demande se termine par le bilan : « Terminer avec le bilan ».', hint = 'dk_bilan_requis';
  end if;
  return new;
end $$;
drop trigger if exists bo_cloture_bilan on public.demandes;
create trigger bo_cloture_bilan before update of statut on public.demandes for each row execute function public._bo_trg_cloture();

-- L'avis de la famille, en 3 boutons (codes de avis_mission pour les additionner)
create or replace function public.donner_avis_demande(p_demande uuid, p_avis text, p_mot text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare b bilans_demande; d demandes; dir uuid[];
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_famille_demande(p_demande) then raise exception 'Demande introuvable.'; end if;
  if p_avis not in ('content','moyen','pas_content') then raise exception 'Réponse inconnue.'; end if;
  select * into b from bilans_demande where demande_id = p_demande;
  if b.id is null or b.avis_demande_le is null then raise exception 'Votre avis sera demandé à la fin de la demande.'; end if;
  perform _bo_garde_texte(p_mot);
  update bilans_demande set avis = p_avis, avis_le = now(), avis_mot = left(nullif(btrim(p_mot), ''), 600) where id = b.id;
  perform _bo_noter(p_demande, 'avis', 'avis:' || p_avis, 'Avis de la famille : ' || case p_avis when 'content' then 'oui, beaucoup' when 'moyen' then 'un peu' else 'pas vraiment' end,
                    true, b.id, 'famille');
  if p_avis = 'pas_content' then
    -- un avis négatif devient une occasion de réparer : la direction du pôle rappelle sous 7 jours
    select array_agg(profil_id) into dir from pole_membres where pole_id = d.pole_id and fonction in ('responsable','adjoint');
    insert into accompagnement (demande_id, type, libelle, visible_famille, libelle_famille, etat, responsable_id, echeance, question, cree_par)
    select p_demande, 'point_suivi', 'Rappeler la famille : son avis est « Pas vraiment »', true,
           'La direction du pôle vous appelle pour comprendre', 'a_faire', coalesce(dir[1], d.referent_id),
           (((now() at time zone 'Europe/Paris')::date + 7)::timestamp + interval '18 hours') at time zone 'Europe/Paris',
           'Qu''est-ce qu''on aurait dû faire autrement ?', null
     where coalesce(dir[1], d.referent_id) is not null
       and not exists (select 1 from accompagnement a where a.demande_id = p_demande and a.libelle like 'Rappeler la famille : son avis%');
    perform notifier(coalesce(dir, array[d.referent_id]), 'demande.avis', 'Une famille a répondu « Pas vraiment »', 'À rappeler sous 7 jours.',
                     '/admin#demande/' || d.numero, 'avis-non:' || d.id, 1::smallint, coalesce(d.sante, false));
  end if;
end $$;

-- Le témoignage, avec accord (jamais publié sans relecture et validation de la famille)
create or replace function public.temoigner(p_demande uuid, p_texte text, p_publier boolean default false, p_prenom boolean default false)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid; b uuid;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_famille_demande(p_demande) then raise exception 'Demande introuvable.'; end if;
  if est_mineur(auth.uid()) then raise exception 'Un témoignage est donné par un adulte de la famille.'; end if;
  if _est_deuil(d) and p_publier and exists (select 1 from deuil_dossiers x where x.demande_id = d.id and x.clos_le is null) then
    raise exception 'Pour un deuil, rien n''est publié avant la fin des 40 jours.'; end if;
  perform _bo_garde_texte(p_texte);
  select id into b from bilans_demande where demande_id = p_demande;
  insert into temoignages (bilan_id, demande_id, auteur_id, texte_famille, forme, accord_publication_le, statut)
  values (b, p_demande, auth.uid(), btrim(p_texte), case when p_prenom and p_publier then 'prenom' else 'anonyme' end,
          case when p_publier then now() end, case when p_publier then 'propose' else 'interne' end)
  returning id into v;
  perform _bo_noter(p_demande, 'temoignage', 'temoignage:' || v, 'La famille a laissé un mot' || case when p_publier then ', publiable' else '' end, true, v, 'famille');
  return v;
end $$;

create or replace function public.retirer_temoignage(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t temoignages;
begin
  select * into t from temoignages where id = p_id;
  if t.id is null or not (coalesce(t.auteur_id = auth.uid(), false) or coalesce(_est_famille_demande(t.demande_id), false)) then raise exception 'Témoignage introuvable.'; end if;
  update temoignages set statut = 'retire', retire_le = now(), accord_publication_le = null where id = p_id;
end $$;

-- §17 « Mon engagement » : temps donné, frais avancés, valorisation au SMIC du jour ----------------------------------
-- Les heures se comptent toutes seules à chaque geste noté (points, réponses écrites, tâches, permanence décès) ;
-- on ajoute à la main le bureau, la permanence, le forum. Les frais : la personne et voit_finances() seulement.
-- Aucun reçu fiscal. Les heures payées et les frais ne sont jamais valorisés.

create or replace function public._bo_valeur(p_minutes numeric, p_le date) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_minutes, 0) / 60.0 * coalesce(_bo_taux_au(p_le), 0) $$;   -- arrondi au total, pas ligne à ligne

-- Exercice en cours (table exercices ; à défaut, depuis l'ouverture le 4/10/2026)
create or replace function public._bo_exercice() returns table (debut date, fin date, libelle text)
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(e.debut, date '2026-10-04'), coalesce(e.fin, date '2027-12-31'), coalesce(e.libelle, 'Exercice 2026-2027')
    from (select 1) z left join lateral (select * from exercices where debut <= current_date and fin >= current_date and clos_le is null
                                          order by debut desc limit 1) e on true $$;

-- Ajouter des heures (réunion du bureau, permanence, préparation du forum, autre) : à valider par la direction du pôle ou la trésorerie
create or replace function public.ajouter_heures(p_nature text, p_minutes int, p_le date default null, p_libelle text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if auth.uid() is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  if p_nature not in ('bureau','permanence','forum','permanence_deces','accompagnement','autre') then raise exception 'Nature inconnue.'; end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 720 then raise exception 'Entre 5 minutes et 12 heures.'; end if;
  if coalesce(p_le, current_date) > current_date or coalesce(p_le, current_date) < current_date - 120 then
    raise exception 'La date doit être passée, depuis moins de 4 mois.'; end if;
  if coalesce(p_le, current_date) < (select min(valable_du) from valorisation_taux) then
    raise exception 'La maison est ouverte depuis le 4 octobre 2026 : choisissez une date après.'; end if;
  perform _bo_garde_texte(p_libelle);
  insert into temps_donne (profil_id, le, minutes, nature, libelle, source, statut)
  values (auth.uid(), coalesce(p_le, (now() at time zone 'Europe/Paris')::date), p_minutes, p_nature,
          coalesce(nullif(btrim(p_libelle), ''), case p_nature when 'bureau' then 'Réunion du bureau' when 'permanence' then 'Permanence'
                    when 'forum' then 'Préparation du forum' when 'permanence_deces' then 'Permanence décès' else 'Autre' end),
          'manuel', 'a_valider')
  returning id into v;
  return v;
end $$;

-- Peut valider le temps d'une personne : la trésorerie et la présidence (voit_finances), ou la direction d'un pôle de la personne ; jamais soi-même
create or replace function public._bo_peut_valider_temps(p_profil uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_profil is distinct from auth.uid() and not est_mineur(auth.uid())
     and (voit_finances() or exists (select 1 from pole_membres m where m.profil_id = p_profil and dirige_le_pole(m.pole_id))) $$;

create or replace function public.valider_heures(p_ids uuid[], p_ok boolean default true)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0; t temps_donne;
begin
  for t in select * from temps_donne where id = any(coalesce(p_ids, '{}')) and statut = 'a_valider' loop
    continue when not _bo_peut_valider_temps(t.profil_id);
    continue when t.nature in ('bureau','forum') and not voit_finances();    -- le temps du bureau : trésorerie et présidence
    update temps_donne set statut = case when p_ok then 'valide' else 'refuse' end, valide_par = auth.uid(), valide_le = now() where id = t.id;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.retirer_heures(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from temps_donne where id = p_id and profil_id = auth.uid() and source = 'manuel' and statut = 'a_valider';
  if not found then raise exception 'Seules vos heures pas encore validées se retirent.'; end if;
end $$;

-- Frais avancés : « Une photo du ticket suffit. Vous seule et la trésorerie voyez ces montants. »
create or replace function public.declarer_frais(p_montant numeric, p_libelle text, p_le date default null, p_justificatif text default null,
                                                 p_demande uuid default null, p_nature text default 'autre', p_pole text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_pole text;
begin
  if auth.uid() is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  if p_montant is null or p_montant <= 0 or p_montant > 2000 then raise exception 'Montant entre 0,01 € et 2 000 €.'; end if;
  if p_demande is not null and not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  perform _bo_garde_texte(p_libelle);
  if p_justificatif is not null and p_justificatif !~ ('^' || auth.uid()::text || '/') then
    raise exception 'Le justificatif doit être déposé dans votre dossier.'; end if;
  if coalesce(p_nature, 'autre') not in ('transport','impression','fournitures','repas','telephone','autre') then raise exception 'Nature inconnue.'; end if;
  -- le pôle du frais : celui donné, sinon celui de la demande, sinon le premier pôle de la personne (sert au budget du lot Finances)
  v_pole := coalesce((select id from poles where id = p_pole), (select pole_id from demandes where id = p_demande),
                     (select pole_id from pole_membres where profil_id = auth.uid() and fonction <> 'jeune_releve' order by pole_id limit 1));
  insert into frais_avances (profil_id, le, montant, libelle, justificatif, demande_id, nature, pole_id)
  values (auth.uid(), coalesce(p_le, (now() at time zone 'Europe/Paris')::date), round(p_montant, 2), btrim(p_libelle), p_justificatif, p_demande,
          coalesce(p_nature, 'autre'), v_pole)
  returning id into v;
  perform notifier(array(select id from profils where fonction_bureau in ('tresorier','tresorier_adjoint')), 'finances.frais', 'Un frais à valider',
                   null, '/admin#finances/benevolat', 'frais:' || v, 0::smallint, true);
  return v;
end $$;

-- Vérification du 28/12 : le seuil du double accord est celui des Finances (réglage seuil_double_accord, 150 € par défaut,
-- aussi lu par fin1) ; les deux accords viennent de la présidence ET de la trésorerie, jamais deux fois du même côté.
create or replace function public._bo_seuil_frais() returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select case when valeur ~ '^[0-9]+([.,][0-9]+)?$' then replace(valeur, ',', '.')::numeric end
                     from reglages where cle = 'seuil_double_accord'), 150) $$;
create or replace function public._bo_cote_argent(p uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when fonction_bureau in ('president','vice_president') then 'presidence'
              when fonction_bureau in ('tresorier','tresorier_adjoint') then 'tresorerie' end from profils where id = p $$;

-- Décider d'un frais (trésorerie et présidence, jamais pour soi) : valider, refuser, demander le ticket, marquer remboursé
create or replace function public.decider_frais(p_id uuid, p_decision text, p_motif text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare f frais_avances;
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  select * into f from frais_avances where id = p_id;
  if f.id is null then raise exception 'Frais introuvable.'; end if;
  if f.profil_id = auth.uid() then raise exception 'On ne décide pas de ses propres frais.'; end if;
  if p_decision not in ('valide','refuse','ticket_demande','rembourse') then raise exception 'Décision inconnue.'; end if;
  if p_decision = 'rembourse' and f.statut <> 'valide' then raise exception 'Validez le frais avant de le marquer remboursé.'; end if;
  -- vérification du 28/12 : « Pas de pièce, pas de paiement » (08-FINANCES) ; 150 € ou plus : deux accords de deux personnes différentes
  if p_decision = 'rembourse' and f.justificatif is null then
    raise exception 'Pas de pièce, pas de remboursement : demandez d''abord le ticket.'; end if;
  if f.statut in ('rembourse','refuse') then raise exception 'Ce frais est déjà réglé.'; end if;
  perform _bo_garde_texte(p_motif);
  if p_decision = 'valide' and f.montant >= _bo_seuil_frais() then
    if f.accord1_par is null then
      update frais_avances set accord1_par = auth.uid(), accord1_le = now(), motif = left(nullif(btrim(p_motif), ''), 200) where id = p_id;
      perform notifier(array(select id from profils where _bo_cote_argent(id) is distinct from _bo_cote_argent(auth.uid())
                               and _bo_cote_argent(id) is not null and id <> f.profil_id),
                       'finances.frais', 'Un frais attend un second accord', null, '/admin#finances/benevolat', 'frais-accord2:' || p_id, 0::smallint, true);
      return;
    elsif f.accord1_par = auth.uid() or _bo_cote_argent(f.accord1_par) is not distinct from _bo_cote_argent(auth.uid()) then
      raise exception 'À partir de % €, il faut deux accords d''une autre personne : la présidence et la trésorerie, jamais deux fois du même côté.',
        replace(to_char(_bo_seuil_frais(), 'FM99990.##'), '.', ',');
    end if;
  end if;
  update frais_avances set statut = p_decision, decide_par = auth.uid(), decide_le = now(), motif = left(nullif(btrim(p_motif), ''), 200),
         rembourse_le = case when p_decision = 'rembourse' then (now() at time zone 'Europe/Paris')::date else rembourse_le end
   where id = p_id;
  perform notifier(array[f.profil_id], 'finances.frais_decision',
    case p_decision when 'valide' then 'Votre frais est validé' when 'rembourse' then 'Votre frais est remboursé'
                    when 'ticket_demande' then 'La trésorerie demande le ticket' else 'Votre frais n''est pas retenu' end,
    null, '/espace#engagement', 'frais-decision:' || p_id || ':' || p_decision, 0::smallint, true);
end $$;

-- Changer le taux (trésorerie et présidence) : un nouveau taux s'applique à partir de sa date, jamais en arrière
create or replace function public.regler_taux(p_du date, p_taux numeric, p_source text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  if p_taux is null or p_taux <= 0 or p_taux > 100 then raise exception 'Taux horaire invalide.'; end if;
  if p_du < (select max(valable_du) from valorisation_taux) then raise exception 'Un nouveau taux part d''une date postérieure au dernier.'; end if;
  -- vérification du 28/12 : un taux déjà en vigueur ne se réécrit pas (la valorisation des heures passées ne bouge jamais)
  if p_du <= current_date and exists (select 1 from valorisation_taux where valable_du = p_du) then
    raise exception 'Ce taux est déjà en vigueur : il ne se change pas en arrière. Saisissez le nouveau taux à sa date de départ.'; end if;
  if nullif(btrim(p_source), '') is null then raise exception 'Indiquez la source du taux (décret, Service-Public.fr).'; end if;
  insert into valorisation_taux (valable_du, taux_horaire, source) values (p_du, round(p_taux, 2), btrim(p_source))
  on conflict (valable_du) do update set taux_horaire = excluded.taux_horaire, source = excluded.source, saisi_par = auth.uid(), saisi_le = now();
end $$;

-- Mon engagement (ce que j'ai donné ; pas de classement entre bénévoles)
create or replace function public.mon_engagement(p_mois date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); m0 date := date_trunc('month', coalesce(p_mois, (now() at time zone 'Europe/Paris')::date))::date; ex record; depuis date;
begin
  if moi is null then raise exception 'Non connecté.'; end if;
  select * into ex from _bo_exercice();
  select least(coalesce(min(le), current_date), ex.debut) into depuis from temps_donne where profil_id = moi;
  return jsonb_build_object(
    'prenom', _bo_prenom(moi),
    'taux', _bo_taux_au(current_date),
    'mois', (select jsonb_build_object('debut', m0, 'minutes', coalesce(sum(minutes), 0), 'valeur', round(coalesce(sum(_bo_valeur(minutes, le)), 0), 2))
               from temps_donne where profil_id = moi and statut in ('compte','valide') and not paye and le >= m0 and le < (m0 + interval '1 month')::date),
    'exercice', (select jsonb_build_object('libelle', ex.libelle, 'debut', ex.debut, 'minutes', coalesce(sum(minutes), 0), 'valeur', round(coalesce(sum(_bo_valeur(minutes, le)), 0), 2))
                   from temps_donne where profil_id = moi and statut in ('compte','valide') and not paye and le between ex.debut and ex.fin),
    'compteurs', jsonb_build_object(
       'depuis', depuis,
       'familles', (select count(distinct x) from (select demande_id x from temps_donne where profil_id = moi and demande_id is not null
                                                   union select demande_id from points_suivi where par = moi) z),
       'appels', (select count(*) from points_suivi where par = moi),
       'points_suivi', (select count(*) from points_suivi where par = moi and resultat = 'jointe')),
    'pointage', (select coalesce(jsonb_agg(z order by z->>'le' desc), '[]') from (
        select jsonb_build_object('libelle', libelle, 'nature', nature, 'minutes', sum(minutes), 'le', max(le), 'source', 'auto', 'statut', statut, 'lignes', count(*)) z
          from temps_donne where profil_id = moi and source = 'auto' and le >= m0 and le < (m0 + interval '1 month')::date group by libelle, nature, statut
        union all
        select jsonb_build_object('id', id, 'libelle', libelle, 'nature', nature, 'minutes', minutes, 'le', le, 'source', 'manuel', 'statut', statut)
          from temps_donne where profil_id = moi and source = 'manuel' and le >= m0 and le < (m0 + interval '1 month')::date) y),
    'frais', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'le', le, 'montant', montant, 'libelle', libelle, 'statut', statut, 'nature', nature,
                       'justificatif', justificatif is not null, 'rembourse_le', rembourse_le, 'motif', motif) order by le desc), '[]')
                from frais_avances where profil_id = moi and le > current_date - 365),
    'du', (select coalesce(sum(montant), 0) from frais_avances where profil_id = moi and statut in ('en_attente','ticket_demande','valide')),
    'a_valider', (select count(*) from temps_donne t where t.statut = 'a_valider' and _bo_peut_valider_temps(t.profil_id)));
end $$;

-- Attestation de bénévolat : la personne elle-même, ou la trésorerie et la présidence (heures et missions, sans montant)
create or replace function public.attestation_benevolat(p_profil uuid default null, p_du date default null, p_au date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p uuid := coalesce(p_profil, auth.uid()); ex record; du date; au date;
begin
  if p is distinct from auth.uid() and not voit_finances() then raise exception 'Réservé à la personne et à la trésorerie.'; end if;
  select * into ex from _bo_exercice();
  du := coalesce(p_du, ex.debut); au := coalesce(p_au, current_date);
  return jsonb_build_object('profil_id', p, 'nom', nom_affiche(p), 'du', du, 'au', au,
    'minutes', (select coalesce(sum(minutes), 0) from temps_donne where profil_id = p and statut in ('compte','valide') and not paye and le between du and au),
    'par_nature', (select coalesce(jsonb_object_agg(nature, m), '{}') from (select nature, sum(minutes) m from temps_donne
                     where profil_id = p and statut in ('compte','valide') and not paye and le between du and au group by nature) z),
    'poles', (select coalesce(jsonb_agg(distinct po.nom), '[]') from pole_membres m join poles po on po.id = m.pole_id where m.profil_id = p),
    'signataire', (select nom_affiche(id) from profils where fonction_bureau = 'president' limit 1),
    'mention', 'Ce n''est ni un salaire ni un reçu fiscal.');
end $$;

-- Finances : bénévolat et frais (trésorerie et présidence)
create or replace function public.finances_benevolat(p_du date default null, p_au date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare ex record; du date; au date; m0 date := date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date; total numeric;
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  select * into ex from _bo_exercice();
  du := coalesce(p_du, ex.debut); au := coalesce(p_au, ex.fin);
  select round(coalesce(sum(_bo_valeur(minutes, le)), 0), 2) into total from temps_donne where statut in ('compte','valide') and not paye and le between du and au;
  return jsonb_build_object('du', du, 'au', au, 'exercice', ex.libelle, 'taux', _bo_taux_au(current_date),
    'minutes', (select coalesce(sum(minutes), 0) from temps_donne where statut in ('compte','valide') and not paye and le between du and au),
    'valeur', total,
    'personnes', (select count(distinct profil_id) from temps_donne where statut in ('compte','valide') and le between du and au),
    'dont_bureau', (select count(distinct t.profil_id) from temps_donne t join profils p on p.id = t.profil_id
                     where t.statut in ('compte','valide') and t.le between du and au and p.fonction_bureau is not null),
    'equipe', (select coalesce(jsonb_agg(z order by (z->>'minutes_exercice')::int desc), '[]') from (
        select jsonb_build_object('profil_id', t.profil_id, 'nom', nom_affiche(t.profil_id), 'fonction', coalesce(p.fonction_bureau,
                   (select m.fonction::text from pole_membres m where m.profil_id = t.profil_id order by (m.fonction::text = 'responsable') desc limit 1)),
                 'pole', coalesce(case when p.fonction_bureau is not null then 'Bureau' end,
                   (select po.nom from pole_membres m join poles po on po.id = m.pole_id where m.profil_id = t.profil_id limit 1)),
                 'minutes_mois', coalesce(sum(t.minutes) filter (where t.le >= m0 and t.statut in ('compte','valide')), 0),
                 'minutes_exercice', coalesce(sum(t.minutes) filter (where t.statut in ('compte','valide')), 0),
                 'valeur', round(coalesce(sum(_bo_valeur(t.minutes, t.le)) filter (where t.statut in ('compte','valide') and not t.paye), 0), 2),
                 'a_valider', count(*) filter (where t.statut = 'a_valider'),
                 'a_valider_ids', coalesce(jsonb_agg(t.id) filter (where t.statut = 'a_valider'), '[]')) z
          from temps_donne t join profils p on p.id = t.profil_id where t.le between du and au
         group by t.profil_id, p.fonction_bureau) y),
    'par_pole', (select coalesce(jsonb_agg(jsonb_build_object('pole', pole, 'minutes', m) order by m desc), '[]') from (
        select coalesce(case when p.fonction_bureau is not null then 'Bureau' end,
                        (select po.nom from pole_membres mm join poles po on po.id = mm.pole_id where mm.profil_id = t.profil_id limit 1), 'Autres') pole,
               sum(t.minutes) m
          from temps_donne t join profils p on p.id = t.profil_id where t.statut in ('compte','valide') and t.le between du and au group by 1) z),
    'comptes', jsonb_build_object('864', total, '875', total,
        'note', 'Contributions volontaires en nature, au pied du compte de résultat. Le résultat ne change pas. À trancher avec le trésorier avant le 31/12/2027 : en comptes 864 et 875, ou seulement en annexe.'),
    'frais', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nom', nom_affiche(f.profil_id), 'profil_id', f.profil_id, 'le', f.le, 'montant', f.montant,
                       'libelle', f.libelle, 'justificatif', f.justificatif, 'statut', f.statut, 'nature', f.nature, 'pole_id', f.pole_id,
                       'demande_id', f.demande_id, 'depense_id', f.depense_id,
                       'deux_accords', f.montant >= _bo_seuil_frais(),
                       'premier_accord', case when f.accord1_par is not null then jsonb_build_object('id', f.accord1_par, 'prenom', _bo_prenom(f.accord1_par), 'le', f.accord1_le) end)
                       order by f.le), '[]')
                from frais_avances f where f.statut in ('en_attente','ticket_demande','valide')),
    'frais_a_rembourser', (select coalesce(sum(montant), 0) from frais_avances where statut in ('en_attente','ticket_demande','valide')),
    'methode', 'Temps déclaré par tranches, heures pointées et validées, forfaits pour les réponses écrites (' || _bo_reglage_int('bo_forfait_message_min', 5)
               || ' min) et les appels de la permanence (' || _bo_reglage_int('bo_forfait_appel_joint_min', 15) || ' min). Valorisé au SMIC horaire brut en vigueur à la date de l''action ('
               || (select string_agg(replace(to_char(taux_horaire, 'FM990.00'), '.', ',') || ' € depuis le ' || to_char(valable_du, 'DD/MM/YYYY'), ', ' order by valable_du) from valorisation_taux)
               || '). Les heures rémunérées et les frais ne sont jamais valorisés. Aucun reçu fiscal.');
end $$;

-- §18 Annonces « bonne nouvelle » : la famille coche, relit et choisit ; l'annonce va aux membres (Actualités + Agenda), jamais au public ----

create or replace function public._bo_annonce_texte(n public.annonces_bonne_nouvelle) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'titre', left(case n.nature when 'presentations' then 'Une demande en mariage dans la famille'
                                when 'date_mariage' then coalesce(n.prenoms || ' se marient', 'Un mariage se prépare')
                                when 'mariage' then coalesce(n.prenoms || ' se sont mariés', 'Un mariage dans la famille')
                                when 'naissance' then coalesce('Bienvenue à ' || n.prenoms, 'Une naissance dans la famille')
                                when 'bapteme' then coalesce('Le baptême de ' || n.prenoms, 'Un baptême dans la famille')
                                else 'Une bonne nouvelle' end, 120),
    'texte', left(coalesce(n.famille_de, 'La famille') || ' a la joie d''annoncer '
                  || case n.nature when 'presentations' then 'la demande en mariage' || coalesce(' de ' || n.prenoms, '')
                                   when 'date_mariage' then 'le mariage' || coalesce(' de ' || n.prenoms, '')
                                   when 'mariage' then 'le mariage' || coalesce(' de ' || n.prenoms, '')
                                   when 'naissance' then 'la naissance' || coalesce(' de ' || n.prenoms, '')
                                   when 'bapteme' then 'le baptême' || coalesce(' de ' || n.prenoms, '')
                                   else 'une bonne nouvelle' end || '.'
                  || case when n.niveau = 'prenoms_village' and n.village is not null then ' Famille originaire de ' || n.village || '.' else '' end, 600)) $$;

-- La famille coche « Annoncer cette bonne nouvelle aux membres » (jamais coché d'avance : c'est elle qui appelle cette fonction)
create or replace function public.demander_annonce(p_demande uuid, p_nature text, p_demarche uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; v uuid;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_famille_demande(p_demande) then raise exception 'Demande introuvable.'; end if;
  if est_mineur(auth.uid()) then raise exception 'Une annonce est demandée par un adulte de la famille.'; end if;
  if _est_deuil(d) or coalesce(d.sante, false) then raise exception 'Cette demande a sa propre règle d''annonce.'; end if;
  if p_nature not in ('presentations','date_mariage','mariage','naissance','bapteme','resultat') then raise exception 'Annonce inconnue.'; end if;
  if p_demarche is not null and not exists (select 1 from demarches_famille where id = p_demarche and demande_id = p_demande) then
    raise exception 'Étape introuvable.'; end if;
  insert into annonces_bonne_nouvelle (demande_id, demarche_id, nature, famille_de, demandee_par)
  values (p_demande, p_demarche, p_nature, 'La famille de ' || coalesce(_bo_prenom(d.auteur_id), 'notre membre'), auth.uid())
  on conflict (demande_id, nature) do update set etat = case when annonces_bonne_nouvelle.etat = 'retiree' then 'demandee' else annonces_bonne_nouvelle.etat end,
                                                 retiree_le = null
  returning id into v;
  perform noter_accord(p_demande, 'annonce', 'espace', p_nature);
  perform _bo_noter(p_demande, 'annonce', 'annonce-demandee:' || v || ':' || to_char(now(), 'YYYYMMDD'), 'La famille veut annoncer une bonne nouvelle aux membres', true, v, 'famille');
  if d.referent_id is not null then
    perform _notifier_equipe(array[d.referent_id], d, 'demande.annonce', 'Une famille veut annoncer une bonne nouvelle', 'Texte à relire avec elle.',
                             'annonce:' || v, 1::smallint, false);
  end if;
  return v;
end $$;

-- Préparer le texte (l'équipe ou la famille) : prénoms, niveau d'information, date, lieu large. Le texte est un gabarit, sans IA.
create or replace function public.preparer_annonce(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare n annonces_bonne_nouvelle; fam boolean; t jsonb;
begin
  select * into n from annonces_bonne_nouvelle where id = p_id;
  if n.id is null then raise exception 'Annonce introuvable.'; end if;
  fam := _est_famille_demande(n.demande_id);
  if not (fam or _bo_equipe(n.demande_id)) then raise exception 'Annonce introuvable.'; end if;
  if fam and est_mineur(auth.uid()) then raise exception 'Une annonce est préparée par un adulte de la famille.'; end if;
  if n.etat in ('publiee') then raise exception 'L''annonce est déjà partie. Retirez-la pour la changer.'; end if;
  perform _bo_garde_texte(p->>'prenoms'); perform _bo_garde_texte(p->>'village'); perform _bo_garde_texte(p->>'lieu_large');
  perform _bo_garde_texte(p->>'texte'); perform _bo_garde_texte(p->>'famille_de');
  if coalesce(p->>'lieu_large', '') ~ '[0-9]{1,4}[ ,]+(bis |ter )?(rue|avenue|bd|boulevard|allée|allee|chemin|impasse|place|route)' then
    raise exception 'Pas d''adresse exacte : la ville ou le département suffit. La famille donne le lieu à ceux qui viennent.'; end if;
  update annonces_bonne_nouvelle set
    prenoms = coalesce(nullif(btrim(p->>'prenoms'), ''), prenoms),
    famille_de = coalesce(nullif(btrim(p->>'famille_de'), ''), famille_de),
    niveau = coalesce(nullif(p->>'niveau', ''), niveau),
    village = coalesce(nullif(btrim(p->>'village'), ''), village),
    date_evenement = coalesce(nullif(p->>'date_evenement', '')::date, date_evenement),
    heure = coalesce(nullif(btrim(p->>'heure'), ''), heure),
    lieu_large = coalesce(nullif(btrim(p->>'lieu_large'), ''), lieu_large),
    -- vérification du 28/12 : photos de mineurs visibles de leur famille seulement : jamais de photo pour une naissance, un baptême, un résultat
    photo_accord = case when nature in ('naissance','bapteme','resultat') then false else coalesce((p->>'photo_accord')::boolean, photo_accord) end,
    etat = 'a_relire', valide_famille_le = null
   where id = p_id returning * into n;
  t := _bo_annonce_texte(n);
  update annonces_bonne_nouvelle set titre = t->>'titre', texte = coalesce(nullif(btrim(p->>'texte'), ''), t->>'texte') where id = p_id returning * into n;
  return jsonb_build_object('id', n.id, 'etat', n.etat, 'titre', n.titre, 'texte', n.texte, 'niveau', n.niveau, 'date_evenement', n.date_evenement,
                            'heure', n.heure, 'lieu_large', n.lieu_large);
end $$;

-- La famille relit et valide (« J'ai relu : l'annoncer »)
create or replace function public.valider_annonce(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare n annonces_bonne_nouvelle; d demandes;
begin
  select * into n from annonces_bonne_nouvelle where id = p_id;
  if n.id is null or not _est_famille_demande(n.demande_id) then raise exception 'Annonce introuvable.'; end if;
  if est_mineur(auth.uid()) then raise exception 'Une annonce est validée par un adulte de la famille.'; end if;
  if n.etat <> 'a_relire' or n.texte is null then raise exception 'Le texte n''est pas encore prêt à relire.'; end if;
  update annonces_bonne_nouvelle set etat = 'validee', valide_famille_le = now() where id = p_id;
  select * into d from demandes where id = n.demande_id;
  perform _bo_noter(n.demande_id, 'annonce', 'annonce-validee:' || n.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 'La famille a relu et validé l''annonce', true, n.id, 'famille');
  perform notifier(array(select x from unnest(array[d.referent_id] || destinataires_pole('communication', false)) x where x is not null),
                   'demande.annonce_validee', 'Annonce validée par la famille', 'Elle peut partir aux membres.', '/admin#journee', 'annonce-validee:' || n.id, 1::smallint, false);
end $$;

-- Publier : une publication réservée aux membres (Actualités, rubrique « carnet ») et, s'il y a une date, un événement d'Agenda réservé aux membres
create or replace function public.publier_annonce(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare n annonces_bonne_nouvelle; d demandes; pub uuid; ev uuid; pole text; v_debut timestamptz;
begin
  select * into n from annonces_bonne_nouvelle where id = p_id for update;
  if n.id is null then raise exception 'Annonce introuvable.'; end if;
  select * into d from demandes where id = n.demande_id;
  if not (dirige_le_pole(d.pole_id) or dirige_le_pole('communication') or est_gouvernement()) then
    raise exception 'La direction du pôle ou la Communication publie l''annonce.'; end if;
  if n.etat <> 'validee' or n.valide_famille_le is null then raise exception 'La famille doit d''abord relire et valider le texte.'; end if;
  pole := case when dirige_le_pole('communication') and not dirige_le_pole(d.pole_id) then 'communication' else d.pole_id end;
  -- vérification du 28/12 : une annonce republiée reprend SA publication et SON événement (le lien qui interdit de les rendre publics ne se perd jamais)
  pub := n.publication_id;
  if pub is not null and exists (select 1 from publications where id = pub) then
    update publications set titre = n.titre, resume = left(n.texte, 280),
           contenu = n.texte || E'\n\nAnnoncé à la demande de la famille, qui a relu ce texte. Visible des membres seulement.',
           public = false, publie = true, publie_le = now() where id = pub;
  else
    insert into publications (titre, resume, contenu, public, publie, publie_le, pole_id, rubrique, auteur_id)
    values (n.titre, left(n.texte, 280), n.texte || E'\n\nAnnoncé à la demande de la famille, qui a relu ce texte. Visible des membres seulement.',
            false, true, now(), pole, 'carnet', auth.uid())
    returning id into pub;
  end if;
  ev := n.evenement_id;
  if n.date_evenement is not null and n.date_evenement >= current_date then
    v_debut := (n.date_evenement::timestamp + coalesce(case when n.heure ~ '^[0-9]{1,2}( ?h ?[0-9]{0,2})?$'
                 then make_interval(hours => split_part(replace(replace(n.heure, ' ', ''), 'h', ':'), ':', 1)::int,
                                    mins => coalesce(nullif(split_part(replace(replace(n.heure, ' ', ''), 'h', ':'), ':', 2), '')::int, 0)) end,
                 interval '15 hours')) at time zone 'Europe/Paris';
    if ev is not null and exists (select 1 from evenements where id = ev) then
      update evenements set titre = n.titre, accroche = left(n.texte, 200), description = n.texte || E'\n\nLa famille donne le lieu exact à ceux qui viennent.',
             lieu = n.lieu_large, debut = v_debut, public = false, statut = 'publie' where id = ev;
    else
      insert into evenements (titre, accroche, description, lieu, adresse, debut, public, inscriptions_ouvertes, pole_id, type, statut, cree_par)
      values (n.titre, left(n.texte, 200), n.texte || E'\n\nLa famille donne le lieu exact à ceux qui viennent.', n.lieu_large, null, v_debut,
              false, true, pole, 'evenement', 'publie', auth.uid())
      returning id into ev;
    end if;
  elsif ev is not null then
    update evenements set statut = 'brouillon' where id = ev;      -- plus de date : l'événement ne reste pas à l'Agenda
  end if;
  update annonces_bonne_nouvelle set etat = 'publiee', publication_id = pub, evenement_id = ev, publiee_par = auth.uid(), publiee_le = now() where id = p_id;
  perform _bo_noter(n.demande_id, 'annonce', 'annonce-publiee:' || n.id, 'Annoncé aux membres', true, n.id);
  return jsonb_build_object('publication_id', pub, 'evenement_id', ev);
end $$;

-- Retirer : la famille ou l'équipe, à tout moment ; la publication et l'événement disparaissent
create or replace function public.retirer_annonce(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare n annonces_bonne_nouvelle;
begin
  select * into n from annonces_bonne_nouvelle where id = p_id;
  if n.id is null or not (_est_famille_demande(n.demande_id) or _bo_equipe(n.demande_id) or dirige_le_pole('communication')) then
    raise exception 'Annonce introuvable.'; end if;
  update publications set publie = false where id = n.publication_id;
  update evenements set statut = 'brouillon' where id = n.evenement_id;
  update annonces_bonne_nouvelle set etat = 'retiree', retiree_le = now() where id = p_id;
  perform _bo_noter(n.demande_id, 'annonce', 'annonce-retiree:' || n.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 'Annonce retirée', true, n.id);
end $$;

-- Garde : une annonce de famille ne devient jamais publique (ni publication, ni événement)
create or replace function public._bo_trg_annonce_privee() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(new.public, false) and exists (select 1 from annonces_bonne_nouvelle n
       where (tg_table_name = 'publications' and n.publication_id = new.id) or (tg_table_name = 'evenements' and n.evenement_id = new.id)) then
    raise exception 'Une bonne nouvelle annoncée par une famille reste réservée aux membres.';
  end if;
  return new;
end $$;
drop trigger if exists bo_annonce_privee on public.publications;
create trigger bo_annonce_privee before update of public on public.publications for each row execute function public._bo_trg_annonce_privee();
drop trigger if exists bo_annonce_privee on public.evenements;
create trigger bo_annonce_privee before update of public on public.evenements for each row execute function public._bo_trg_annonce_privee();

-- §19 Arrivées : « X, famille Y, village Z, a rejoint la maison » (demande du président, 28/12, 1 h 31) ------------------
-- Décision du président (28/12, 2 h 23) : l'annonce d'arrivée n'est plus un choix. Tout membre adulte qui a rempli son
-- prénom et son nom est annoncé (prénom, nom, famille, village) ; plus de case « Annoncer mon arrivée ». Le téléphone et
-- l'e-mail ne figurent jamais sur la carte (ils restent au choix de la personne, dans le répertoire).
-- Jamais d'annonce d'un mineur, sauf auprès de sa propre famille. Membres connectés seulement, jamais le public.
-- Une notification par jour qui regroupe les arrivées, en journée. Cartes visibles 14 jours. Un coucou par personne.
-- Le gouvernement ne voit pas qui a dit coucou à qui.

-- L'arrivée = la signature de la charte (le compte devient membre). On se branche sur profils sans toucher aux déclencheurs existants.
create or replace function public._bo_trg_arrivee() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.charte_signee_le is not null and old.charte_signee_le is null then
    insert into arrivees (profil_id, arrive_le) values (new.id, new.charte_signee_le)
    on conflict (profil_id) do update set arrive_le = coalesce(arrivees.arrive_le, excluded.arrive_le), maj_le = now();
  end if;
  return null;
exception when others then
  raise log '_bo_trg_arrivee : %', sqlerrm;   -- une inscription n'échoue jamais à cause d'une carte d'accueil
  return null;
end $$;
drop trigger if exists zz_bo_arrivee on public.profils;
create trigger zz_bo_arrivee after update of charte_signee_le on public.profils for each row execute function public._bo_trg_arrivee();

-- Décision du 28/12 (2 h 23) : plus rien à régler. La fonction reste (même nom, même paramètre) pour ne casser aucun
-- écran en cours de construction : elle ignore ce qu'on lui envoie et renvoie l'état (toujours annoncé).
create or replace function public.regler_mon_arrivee(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Non connecté.'; end if;
  return mon_arrivee();
end $$;

create or replace function public.mon_arrivee()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('annoncer', true, 'montrer_nom', true, 'montrer_famille', true, 'montrer_village', true,
           'arrive_le', a.arrive_le, 'mineur', est_mineur(auth.uid()),
           'nom_rempli', exists (select 1 from profils z where z.id = auth.uid() and nullif(btrim(coalesce(z.prenom, '')), '') is not null
                                   and nullif(btrim(coalesce(z.nom, '')), '') is not null),
           'coucous_recus', (select count(*) from coucous c where c.a = auth.uid()))
    from (select 1) z left join arrivees a on a.profil_id = auth.uid()
   where auth.uid() is not null $$;

-- Cette arrivée est-elle visible pour un membre donné (lecteur explicite : sert aussi à la notification groupée)
create or replace function public._bo_arrivee_visible_pour(a public.arrivees, v uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select v is not null and a.profil_id <> v and a.arrive_le is not null
     and exists (select 1 from profils z where z.id = a.profil_id and nullif(btrim(coalesce(z.prenom, '')), '') is not null
                   and nullif(btrim(coalesce(z.nom, '')), '') is not null)     -- décision du 28/12 : annoncé dès que le nom est rempli
     and a.arrive_le > now() - interval '14 days'
     and exists (select 1 from profils l where l.id = v and l.charte_signee_le is not null)
     and _profil_actif(v) and _profil_actif(a.profil_id)
     and not exists (select 1 from blocages b where (b.profil_id = v and b.bloque_id = a.profil_id)
                                              or (b.profil_id = a.profil_id and b.bloque_id = v))
     -- un mineur n'est annoncé qu'à sa famille ; un mineur ne voit que les arrivées de sa famille
     and ((not est_mineur(a.profil_id) and not est_mineur(v))
          or exists (select 1 from profils x, profils y where x.id = v and y.id = a.profil_id
                       and (y.foyer_parent_id = x.id or x.foyer_parent_id = y.id
                            or (x.foyer_parent_id is not null and x.foyer_parent_id = y.foyer_parent_id)))
          or exists (select 1 from foyer_membres f1 join foyer_membres f2 on f2.foyer_id = f1.foyer_id
                      where f1.personne_id = (select id from personnes where profil_id = a.profil_id order by created_at limit 1)
                        and f2.personne_id = (select id from personnes where profil_id = v order by created_at limit 1))) $$;

create or replace function public._bo_arrivee_visible(a public.arrivees) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select _bo_arrivee_visible_pour(a, auth.uid()) $$;

-- Les cartes « a rejoint la maison » (14 jours)
create or replace function public.arrivees_recentes()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'profil_id', a.profil_id,
      'prenom', initcap(split_part(btrim(coalesce(p.prenom, '')), ' ', 1)),
      'nom', nullif(btrim(coalesce(nullif(p.nom_usage, ''), p.nom, '')), ''),
      'famille', nullif(btrim(coalesce(p.nom, '')), ''),
      'village', coalesce((select v.nom from villages v where v.id = p.village_id), nullif(btrim(p.village), '')),
      'arrive_le', a.arrive_le,
      'coucou_fait', exists (select 1 from coucous c where c.de = auth.uid() and c.a = a.profil_id),
      'peut_ecrire', porte_la_carte() and carte_valide(a.profil_id) and est_mineur(auth.uid()) = est_mineur(a.profil_id)))
      order by a.arrive_le desc), '[]')
    from arrivees a join profils p on p.id = a.profil_id
   where _bo_arrivee_visible(a) $$;

-- « Faire un coucou » : un salut en un toucher ; un seul par personne et par nouveau membre
create or replace function public.faire_coucou(p_profil uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_arr arrivees; c uuid;
begin
  select * into v_arr from arrivees where profil_id = p_profil;
  if v_arr.profil_id is null or not _bo_arrivee_visible(v_arr) then raise exception 'Cette personne n''est plus dans les nouvelles arrivées.'; end if;
  if exists (select 1 from coucous k where k.de = auth.uid() and k.a = p_profil) then raise exception 'Vous lui avez déjà fait coucou.'; end if;
  begin
    c := ouvrir_conversation(p_profil);
    insert into messages (canal_id, contenu) values (c, 'Coucou ! Bienvenue à la maison.');
  exception when others then
    c := null;          -- pas de messagerie possible (carte, âge, blocage) : le coucou reste, la personne le voit dans son espace
  end;
  insert into coucous (de, a, canal_id) values (auth.uid(), p_profil, c);
  if c is null then
    perform notifier(array[p_profil], 'membre.coucou', coalesce(_bo_prenom(auth.uid()), 'Un membre') || ' vous fait coucou',
                     'Bienvenue à la maison.', '/espace#arrivees', 'coucou:' || auth.uid() || ':' || p_profil, 0::smallint, false);
  end if;
  return jsonb_build_object('coucou', true, 'canal_id', c);
end $$;

-- Les coucous reçus (pour le nouveau membre seulement) : répondre ou ignorer
create or replace function public.mes_coucous()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('de', c.de, 'prenom', _bo_prenom(c.de), 'nom', nom_affiche(c.de), 'le', c.le, 'canal_id', c.canal_id)
                            order by c.le desc), '[]')
    from coucous c where c.a = auth.uid() and _profil_actif(c.de) $$;

-- La notification groupée du jour (tâche planifiée, en journée) : « 3 nouvelles personnes ont rejoint la maison »
drop function if exists public.notifier_arrivees();
create or replace function public.notifier_arrivees(p_maintenant timestamptz default now())
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0; jour text := to_char(p_maintenant at time zone 'Europe/Paris', 'YYYY-MM-DD'); ids uuid[]; k int; un text;
begin
  if _bo_nuit(p_maintenant) then return 0; end if;                          -- jamais entre 21 h et 8 h (règle L3)
  select coalesce(array_agg(a.profil_id), '{}') into ids from arrivees a join profils z on z.id = a.profil_id
   where a.notifiee_le is null and a.arrive_le is not null and a.arrive_le > now() - interval '14 days'
     and nullif(btrim(coalesce(z.prenom, '')), '') is not null and nullif(btrim(coalesce(z.nom, '')), '') is not null;  -- annoncé quand le nom est rempli
  if cardinality(ids) = 0 then return 0; end if;
  for r in select p.id from profils p where p.charte_signee_le is not null and p.efface_le is null and p.sortie_le is null and p.decede_le is null loop
    select count(*), min(initcap(split_part(btrim(coalesce(p.prenom, '')), ' ', 1))) into k, un
      from arrivees a join profils p on p.id = a.profil_id where a.profil_id = any(ids) and _bo_arrivee_visible_pour(a, r.id);
    if k > 0 then
      perform notifier(array[r.id], 'membre.arrivees',
        case when k = 1 then un || ' a rejoint la maison' else k || ' nouvelles personnes ont rejoint la maison' end,
        'Faites-leur un coucou, ou envoyez un message.', '/espace#arrivees', 'arrivees:' || jour, 0::smallint, false);
      n := n + 1;
    end if;
  end loop;
  update arrivees set notifiee_le = now() where profil_id = any(ids);
  return n;
end $$;

-- §20 La rubrique Bilan (« L'aide de la maison ») et « La maison en chiffres » --------------------------------------
-- On compte ce que les familles ont mené avec notre aide, jamais une démarche faite à leur place.
-- Interne : sous 3, « moins de 3 ». Public : sous 5, jamais publié ; figé le 1er du mois, jamais en direct.

create or replace function public._bo_masque(p numeric, p_seuil int) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case when p is null then null when p > 0 and p < p_seuil then jsonb_build_object('valeur', null, 'texte', 'moins de ' || p_seuil)
              else jsonb_build_object('valeur', p, 'texte', p::text) end $$;

-- Les chiffres bruts d'une période (fonction interne, jamais ouverte)
create or replace function public._bo_indicateurs(p_du date, p_au date, p_pole text default null)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with dem as (select d.* from demandes d where (p_pole is null or d.pole_id = p_pole)),
  foyer as (select d.id, coalesce(pr.foyer_parent_id, pr.id) f from dem d left join profils pr on pr.id = d.auteur_id)
  select jsonb_build_object(
    'demandes_recues', (select count(*) from dem where (created_at at time zone 'Europe/Paris')::date between p_du and p_au),
    'familles_accompagnees', (select count(distinct f.f) from foyer f where exists (select 1 from demande_journal j where j.demande_id = f.id
                               and j.acteur = 'equipe' and (j.le at time zone 'Europe/Paris')::date between p_du and p_au)),
    'familles_orientees', (select count(distinct f.f) from foyer f join accompagnement a on a.demande_id = f.id
                            where a.type = 'orienter' and a.etat = 'fait' and (a.fait_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'demarches_abouties', (select count(*) from demarches_famille x join dem d on d.id = x.demande_id
                            where x.etat = 'fait' and x.annule_le is null and (x.coche_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'demarches_suivies', (select count(*) from demarches_famille x join dem d on d.id = x.demande_id
                           where x.annule_le is null and x.etat <> 'plus_tard'
                             and ((x.etat = 'fait' and (x.coche_le at time zone 'Europe/Paris')::date between p_du and p_au)
                                  or (x.etat <> 'fait' and d.statut not in ('resolue','close') and (d.created_at at time zone 'Europe/Paris')::date <= p_au))),
    'familles_mobilisees', (select count(distinct x) from (
                              select i.profil_id x from inscriptions i join annonces_bonne_nouvelle n on n.evenement_id = i.evenement_id join dem d on d.id = n.demande_id
                               where i.annulee_le is null and (i.created_at at time zone 'Europe/Paris')::date between p_du and p_au
                              union
                              select pz.profil_id from deuil_presences pz where p_pole is null and (pz.le at time zone 'Europe/Paris')::date between p_du and p_au) z),
    'minutes', (select coalesce(sum(t.minutes), 0) from temps_donne t left join demandes d on d.id = t.demande_id
                 where t.statut in ('compte','valide') and not t.paye and t.le between p_du and p_au and (p_pole is null or d.pole_id = p_pole)),
    'valeur', (select round(coalesce(sum(_bo_valeur(t.minutes, t.le)), 0), 2) from temps_donne t left join demandes d on d.id = t.demande_id
                where t.statut in ('compte','valide') and not t.paye and t.le between p_du and p_au and (p_pole is null or d.pole_id = p_pole)),
    'benevoles', (select count(distinct t.profil_id) from temps_donne t left join demandes d on d.id = t.demande_id
                   where t.statut in ('compte','valide') and t.le between p_du and p_au and (p_pole is null or d.pole_id = p_pole)),
    'points_suivi', (select count(*) from points_suivi s join dem d on d.id = s.demande_id where s.resultat = 'jointe' and (s.le at time zone 'Europe/Paris')::date between p_du and p_au),
    'guides_envoyes', (select count(*) from accompagnement a join dem d on d.id = a.demande_id where a.type = 'expliquer' and a.etat = 'fait'
                        and (a.fait_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'annonces', (select count(*) from annonces_bonne_nouvelle n join dem d on d.id = n.demande_id where n.etat = 'publiee'
                  and (n.publiee_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'avis_content', (select count(*) from bilans_demande b where b.avis = 'content' and (p_pole is null or b.pole_id = p_pole) and (b.avis_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'avis_moyen', (select count(*) from bilans_demande b where b.avis = 'moyen' and (p_pole is null or b.pole_id = p_pole) and (b.avis_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'avis_total', (select count(*) from bilans_demande b where b.avis is not null and (p_pole is null or b.pole_id = p_pole) and (b.avis_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'bilans', (select count(*) from bilans_demande b where (p_pole is null or b.pole_id = p_pole) and (b.clos_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'abouties', (select count(*) from bilans_demande b where b.resultat in ('regle','en_partie','confie') and (p_pole is null or b.pole_id = p_pole)
                  and (b.clos_le at time zone 'Europe/Paris')::date between p_du and p_au),
    'terminees', (select count(*) from dem where statut in ('resolue','close') and (updated_at at time zone 'Europe/Paris')::date between p_du and p_au),
    'deuils', (select count(*) from dem where service_id = 'sante' and lower(btrim(coalesce(motif, ''))) = 'deuil' and (created_at at time zone 'Europe/Paris')::date between p_du and p_au),
    'nouveaux_membres', case when p_pole is null then (select count(*) from profils where efface_le is null
                          and (charte_signee_le at time zone 'Europe/Paris')::date between p_du and p_au) end,
    'premiere_reponse_mediane_h', (select round((percentile_cont(0.5) within group (order by extract(epoch from premiere_reponse_le - created_at) / 3600.0))::numeric, 1)
                                   from dem where premiere_reponse_le is not null and (created_at at time zone 'Europe/Paris')::date between p_du and p_au))
$$;

-- La rubrique Bilan : présidence et bureau (tous les pôles), direction d'un pôle (le sien). Les euros : voit_finances() seulement.
create or replace function public.bilan_maison(p_du date default null, p_au date default null, p_pole text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare bureau boolean := est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances();   -- la trésorerie fait partie du bureau
        du date; au date; i jsonb; s int := greatest(3, _bo_reglage_int('bo_seuil_interne', 3));
        poles jsonb; moins jsonb;
begin
  if auth.uid() is null then raise exception 'Non connecté.'; end if;
  if not bureau then
    if p_pole is null or not dirige_le_pole(p_pole) then
      select pole_id into p_pole from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint') limit 1;
      if p_pole is null then raise exception 'Réservé à la présidence, au bureau et aux directions de pôle. Vos chiffres sont dans « Mon engagement ».'; end if;
    end if;
  end if;
  du := coalesce(p_du, date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date);
  au := coalesce(p_au, (now() at time zone 'Europe/Paris')::date);
  i := _bo_indicateurs(du, au, p_pole);
  select coalesce(jsonb_agg(jsonb_build_object('pole', po.id, 'nom', po.nom,
            'minutes', (x->>'minutes')::int, 'familles', _bo_masque((x->>'familles_accompagnees')::int, s)) order by (x->>'minutes')::int desc), '[]')
    into poles
    from poles po, lateral (select _bo_indicateurs(du, au, po.id) x) z
   where (p_pole is null or po.id = p_pole) and ((x->>'minutes')::int > 0 or (x->>'familles_accompagnees')::int > 0);
  select coalesce(jsonb_agg(m), '[]') into moins from (
    select jsonb_build_object('genre', 'premiere_reponse', 'demande_id', d.id, 'numero', d.numero, 'pole', d.pole_id,
             'texte', 'Une famille a attendu ' || greatest(1, extract(day from coalesce(d.premiere_reponse_le, now()) - d.created_at)::int) || ' jours sa première réponse',
             'suivie_par', _bo_prenom(d.referent_id)) m
      from demandes d where (p_pole is null or d.pole_id = p_pole) and not coalesce(d.sante, false) and d.created_at > now() - interval '60 days'
       and coalesce(d.premiere_reponse_le, now()) - d.created_at > make_interval(hours => _bo_objectif_h(d) + 48)
    union all
    select jsonb_build_object('genre', 'bloquees', 'nombre', count(distinct x.demande_id), 'texte', count(distinct x.demande_id) || ' famille(s) bloquée(s) depuis plus de 7 jours')
      from demarches_famille x join demandes d on d.id = x.demande_id
     where x.etat = 'bloque' and x.annule_le is null and x.coche_le < now() - interval '7 days' and d.statut not in ('resolue','close')
       and (p_pole is null or d.pole_id = p_pole) having count(*) > 0
    union all
    select jsonb_build_object('genre', 'sans_bilan', 'nombre', count(*), 'texte', count(*) || ' demande(s) terminée(s) sans bilan')
      from demandes d where d.statut in ('resolue','close') and (p_pole is null or d.pole_id = p_pole) and d.updated_at > now() - interval '120 days'
       and not exists (select 1 from bilans_demande b where b.demande_id = d.id) having count(*) > 0
    union all
    select jsonb_build_object('genre', 'points_en_retard', 'nombre', count(*), 'texte', count(*) || ' point(s) de suivi en retard')
      from accompagnement a join demandes d on d.id = a.demande_id
     where a.type = 'point_suivi' and a.etat = 'a_faire' and a.echeance < now() - interval '1 day' and d.statut not in ('resolue','close')
       and (p_pole is null or d.pole_id = p_pole) having count(*) > 0
    union all
    select jsonb_build_object('genre', 'avis_negatif', 'nombre', count(*), 'texte', count(*) || ' famille(s) à rappeler : avis « Pas vraiment »')
      from bilans_demande b where b.avis = 'pas_content' and (p_pole is null or b.pole_id = p_pole) and b.avis_le > now() - interval '30 days' having count(*) > 0) y;
  return jsonb_build_object('du', du, 'au', au, 'pole', p_pole,
    'chiffres', jsonb_build_object(
      'familles_orientees', _bo_masque((i->>'familles_orientees')::int, s),
      'demarches_abouties', jsonb_build_object('n', (i->>'demarches_abouties')::int, 'sur', greatest((i->>'demarches_suivies')::int, (i->>'demarches_abouties')::int)),
      'familles_mobilisees', _bo_masque((i->>'familles_mobilisees')::int, s),
      'minutes', (i->>'minutes')::int,
      'valeur', case when voit_finances() then (i->>'valeur')::numeric end,
      'points_suivi', (i->>'points_suivi')::int, 'guides_envoyes', (i->>'guides_envoyes')::int, 'annonces', (i->>'annonces')::int,
      'avis', jsonb_build_object('content', (i->>'avis_content')::int, 'moyen', (i->>'avis_moyen')::int, 'total', (i->>'avis_total')::int),
      'familles_accompagnees', _bo_masque((i->>'familles_accompagnees')::int, s),
      'demandes_recues', (i->>'demandes_recues')::int,
      'nouveaux_membres', (i->>'nouveaux_membres')::int,
      'benevoles', (i->>'benevoles')::int,
      'premiere_reponse_mediane_h', (i->>'premiere_reponse_mediane_h')::numeric),
    'fiabilite', jsonb_build_object('bilans', (i->>'bilans')::int, 'terminees', (i->>'terminees')::int),
    'par_pole', poles,
    'moins_bien', moins);
end $$;

-- Figer un mois (le 1er de chaque mois, tâche planifiée ; rejouable)
create or replace function public.figer_impact(p_mois date)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare m date := date_trunc('month', p_mois)::date; i jsonb; k text; n int := 0; po record;
begin
  if auth.uid() is not null and not (est_gouvernement() or est_direction_bureau()) then raise exception 'Réservé au bureau.'; end if;
  if m >= date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date then raise exception 'Un mois se fige une fois terminé.'; end if;
  for po in select 'tous'::text as id union all select id from poles loop
    i := _bo_indicateurs(m, (m + interval '1 month' - interval '1 day')::date, case when po.id = 'tous' then null else po.id end);
    for k in select jsonb_object_keys(i) loop
      continue when i->>k is null;
      insert into impact_mois (mois, pole_id, indicateur, valeur, financier) values (m, po.id, k, (i->>k)::numeric, k = 'valeur')
      on conflict (mois, pole_id, indicateur) do update set valeur = excluded.valeur, fige_le = now();
      n := n + 1;
    end loop;
  end loop;
  -- comptes « distincts » (familles, bénévoles) : cumulés depuis l'ouverture et depuis le 1er janvier, figés avec le mois
  i := _bo_indicateurs(date '2026-10-04', (m + interval '1 month' - interval '1 day')::date, null);
  insert into impact_mois (mois, pole_id, indicateur, valeur)
  select m, 'tous', 'cumul:' || k2, (i->>k2)::numeric from unnest(array['familles_accompagnees','familles_orientees','familles_mobilisees','benevoles']) k2
  on conflict (mois, pole_id, indicateur) do update set valeur = excluded.valeur, fige_le = now();
  i := _bo_indicateurs(greatest(date_trunc('year', m)::date, date '2026-10-04'), (m + interval '1 month' - interval '1 day')::date, null);
  insert into impact_mois (mois, pole_id, indicateur, valeur)
  select m, 'tous', 'annee:' || k2, (i->>k2)::numeric from unnest(array['familles_accompagnees','familles_orientees','familles_mobilisees','benevoles']) k2
  on conflict (mois, pole_id, indicateur) do update set valeur = excluded.valeur, fige_le = now();
  -- ce qu'on nous demande le plus (par service), à l'échelle de la maison
  insert into impact_mois (mois, pole_id, indicateur, valeur)
  select m, 'tous', 'service:' || coalesce(service_id, 'autre'), count(*) from demandes
   where (created_at at time zone 'Europe/Paris')::date >= m and (created_at at time zone 'Europe/Paris')::date < (m + interval '1 month')::date
   group by service_id
  on conflict (mois, pole_id, indicateur) do update set valeur = excluded.valeur, fige_le = now();
  return n;
end $$;

-- La page publique : seulement des agrégats figés, seuil de 5, arrondis, sans aucun nom ni ville
create or replace function public.maison_en_chiffres()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s int := greatest(5, _bo_reglage_int('bo_seuil_public', 5)); a date := date_trunc('year', (now() at time zone 'Europe/Paris')::date)::date;
  function_result jsonb;
begin
  with t as (select indicateur, sum(valeur) v from impact_mois where pole_id = 'tous' group by indicateur),
       an as (select indicateur, sum(valeur) v from impact_mois where pole_id = 'tous' and mois >= a group by indicateur),
       dernier as (select max(mois) m from impact_mois where pole_id = 'tous'),
       g as (select indicateur, v from t where indicateur not in ('familles_accompagnees','familles_orientees','familles_mobilisees','benevoles')
             union all
             select substr(indicateur, 7), valeur from impact_mois, dernier where pole_id = 'tous' and mois = dernier.m and indicateur like 'cumul:%')
  select jsonb_build_object(
    'mis_a_jour_le', (select max(fige_le) from impact_mois),
    'jusqu_au', (select (max(mois) + interval '1 month' - interval '1 day')::date from impact_mois),
    'depuis', date '2026-10-04',
    'familles_accompagnees', (select case when v >= s then v end from g where indicateur = 'familles_accompagnees'),
    'familles_orientees', (select case when v >= s then v end from g where indicateur = 'familles_orientees'),
    'demarches_abouties_sur_10', (select case when sum(v) filter (where indicateur = 'demarches_suivies') >= s
                                       then round(10 * sum(v) filter (where indicateur = 'demarches_abouties') / nullif(sum(v) filter (where indicateur = 'demarches_suivies'), 0)) end
                                    from g where indicateur in ('demarches_abouties','demarches_suivies')),
    'familles_mobilisees', (select case when v >= s then v end from g where indicateur = 'familles_mobilisees'),
    'heures', (select case when v / 60 >= s then round(v / 600.0) * 10 end from g where indicateur = 'minutes'),
    'benevoles', (select case when v >= s then v end from g where indicateur = 'benevoles'),
    'valeur_euros', (select case when v >= 100 then round(v / 100.0) * 100 end from g where indicateur = 'valeur'),
    'satisfaction_sur_10', (select case when sum(v) filter (where indicateur = 'avis_total') >= 10
                                 then round(10 * sum(v) filter (where indicateur = 'avis_content') / nullif(sum(v) filter (where indicateur = 'avis_total'), 0)) end
                              from g where indicateur in ('avis_content','avis_total')),
    'deuils_annee', (select case when v >= s then v end from an where indicateur = 'deuils'),
    'nouveaux_membres_annee', (select case when v >= s then v end from an where indicateur = 'nouveaux_membres'),
    'demandes_les_plus_frequentes', (select coalesce(jsonb_agg(z.nom order by z.v desc), '[]') from (
        select coalesce(sv.nom, 'Autres') nom, g.v from g left join services sv on sv.id = substr(g.indicateur, 9)
         where g.indicateur like 'service:%' and g.v >= s and not coalesce(sv.confidentiel, false) order by g.v desc limit 4) z),
    'temoignage', (select jsonb_build_object('texte', t2.texte_publie, 'forme', t2.forme) from temoignages t2
                    where t2.statut = 'publie' and t2.texte_publie is not null
                      and not exists (select 1 from demandes dx where dx.id = t2.demande_id and (coalesce(dx.sante, false) or _est_deuil(dx)))
                      and not exists (select 1 from bilans_demande bx where bx.id = t2.bilan_id and (bx.sante or bx.deuil))
                    order by t2.publie_le desc limit 1),
    'methode', 'Chiffres tirés de l''application de la maison, sans aucun nom ni ville. Mis à jour le 1er de chaque mois. Un nombre sous '
               || s || ' n''est jamais publié. On compte les démarches menées par les familles avec notre aide, jamais à leur place. Le temps offert est compté au SMIC horaire brut. Aucun reçu fiscal n''est délivré.')
  into function_result;
  return function_result;
end $$;

-- Tâches planifiées (si l'extension cron est là) : figer le mois écoulé le 1er ; notifier les arrivées à 11 h (heure de Paris)
do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname in ('dk-impact-mois', 'dk-arrivees');
    perform cron.schedule('dk-impact-mois', '37 3 1 * *',
      $$select public.figer_impact(((now() at time zone 'Europe/Paris')::date - interval '1 month')::date)$$);
    perform cron.schedule('dk-arrivees', '23 9,10 * * *',
      $$select public.notifier_arrivees() where extract(hour from now() at time zone 'Europe/Paris') = 11$$);
  end if;
end $cron$;

-- Les mois déjà écoulés depuis l'ouverture sont figés une fois (aucune donnée personnelle)
do $rattrapage$
declare m date := date '2026-10-01';
begin
  while m < date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date loop
    if not exists (select 1 from impact_mois where mois = m) then perform figer_impact(m); end if;
    m := (m + interval '1 month')::date;
  end loop;
end $rattrapage$;

-- §21 Les droits (RLS) par rôle ------------------------------------------------------------------------------------
-- Président, bureau, responsable de pôle, bénévole, avocate, trésorerie, famille, mineur, gouvernement, anonyme.
-- Règle d'or : la base décide ; l'écran suit. On lit les tables (select) selon le rôle ; on écrit seulement par les fonctions.
-- Le gouvernement (et le bureau) ne lit aucune table de demande en direct : il passe par fiche_demande() en lecture restreinte.

do $rls$
declare t text;
begin
  foreach t in array array['bo_types','besoins_modeles','demarches_modeles','accompagnement_modeles','phrases_famille','regles_prochaine_chose',
                           'modeles_reponse_blocs','demande_besoins','demarches_famille','accompagnement','points_suivi','demande_accords',
                           'demande_journal','bilans_demande','temoignages','valorisation_taux','temps_donne','frais_avances','impact_mois',
                           'annonces_bonne_nouvelle','arrivees','coucous'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  -- les modèles se modifient dans « Réglages de la maison » par la direction du pôle (ou le gouvernement)
  foreach t in array array['besoins_modeles','demarches_modeles','accompagnement_modeles','phrases_famille','modeles_reponse_blocs'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
  revoke all on sequence public.demande_journal_id_seq from public, anon, authenticated;
end $rls$;

-- Référentiels : l'équipe lit ; le code couleur est lu par tout compte connecté
drop policy if exists r_bo_types on public.bo_types;
create policy r_bo_types on public.bo_types for select to authenticated using (true);
drop policy if exists r_regles_prochaine_chose on public.regles_prochaine_chose;
create policy r_regles_prochaine_chose on public.regles_prochaine_chose for select to authenticated using (_est_equipe());

drop policy if exists r_besoins_modeles on public.besoins_modeles;
create policy r_besoins_modeles on public.besoins_modeles for select to authenticated using (_est_equipe());
drop policy if exists w_besoins_modeles on public.besoins_modeles;
create policy w_besoins_modeles on public.besoins_modeles for all to authenticated
  using (_gere_contenu(_pole_du_guide(guide_cle))) with check (_gere_contenu(_pole_du_guide(guide_cle)));
drop policy if exists r_demarches_modeles on public.demarches_modeles;
create policy r_demarches_modeles on public.demarches_modeles for select to authenticated using (_est_equipe());
drop policy if exists w_demarches_modeles on public.demarches_modeles;
create policy w_demarches_modeles on public.demarches_modeles for all to authenticated
  using (_gere_contenu(_pole_du_guide((select b.guide_cle from besoins_modeles b where b.cle = besoin_cle))))
  with check (_gere_contenu(_pole_du_guide((select b.guide_cle from besoins_modeles b where b.cle = besoin_cle))) and not _libelle_interdit(coalesce(question, '') || ' ' || libelle));
drop policy if exists r_accompagnement_modeles on public.accompagnement_modeles;
create policy r_accompagnement_modeles on public.accompagnement_modeles for select to authenticated using (_est_equipe());
drop policy if exists w_accompagnement_modeles on public.accompagnement_modeles;
create policy w_accompagnement_modeles on public.accompagnement_modeles for all to authenticated
  using (_gere_contenu(_pole_du_guide((select b.guide_cle from besoins_modeles b where b.cle = besoin_cle))))
  with check (_gere_contenu(_pole_du_guide((select b.guide_cle from besoins_modeles b where b.cle = besoin_cle))));
drop policy if exists r_phrases_famille on public.phrases_famille;
create policy r_phrases_famille on public.phrases_famille for select to authenticated using (_est_equipe());
drop policy if exists w_phrases_famille on public.phrases_famille;
create policy w_phrases_famille on public.phrases_famille for all to authenticated
  using (_gere_contenu(_pole_du_guide(guide_cle))) with check (_gere_contenu(_pole_du_guide(guide_cle)));
drop policy if exists r_modeles_reponse_blocs on public.modeles_reponse_blocs;
create policy r_modeles_reponse_blocs on public.modeles_reponse_blocs for select to authenticated using (_est_equipe());
drop policy if exists w_modeles_reponse_blocs on public.modeles_reponse_blocs;
create policy w_modeles_reponse_blocs on public.modeles_reponse_blocs for all to authenticated
  using (_gere_contenu((select m.pole_id from modeles_reponse m where m.cle = modele_cle)))
  with check (_gere_contenu((select m.pole_id from modeles_reponse m where m.cle = modele_cle)) and not _message_interdit(texte));

-- Vérification du 28/12 : lu par une politique (le pôle qui reçoit un relais ne lit pas la demande elle-même), donc ouvert aux comptes connectés
create or replace function public._bo_demande_sante(p_demande uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sante from demandes where id = p_demande), false) $$;

-- Le travail sur une demande : le pôle qui suit (référent en poste, membres hors jeune relève ; santé : référent et direction de Solidarité) ; la famille
drop policy if exists r_demande_besoins on public.demande_besoins;
create policy r_demande_besoins on public.demande_besoins for select to authenticated
  using (peut_repondre_demande(demande_id) or _est_famille_demande(demande_id));
drop policy if exists r_demarches_famille on public.demarches_famille;
create policy r_demarches_famille on public.demarches_famille for select to authenticated
  using (peut_repondre_demande(demande_id) or (visible_famille and _est_famille_demande(demande_id)));
drop policy if exists r_accompagnement on public.accompagnement;
create policy r_accompagnement on public.accompagnement for select to authenticated
  using (peut_repondre_demande(demande_id)
         or (type = 'relais' and relais_statut is not null and (relais_profil_id = auth.uid() or (relais_profil_id is null and est_equipe_pole(pole_relais)))
             and not _bo_demande_sante(demande_id)));
drop policy if exists r_points_suivi on public.points_suivi;
create policy r_points_suivi on public.points_suivi for select to authenticated using (peut_repondre_demande(demande_id));
drop policy if exists r_demande_accords on public.demande_accords;
create policy r_demande_accords on public.demande_accords for select to authenticated
  using (peut_repondre_demande(demande_id) or _est_famille_demande(demande_id));
drop policy if exists r_demande_journal on public.demande_journal;
create policy r_demande_journal on public.demande_journal for select to authenticated
  using (peut_repondre_demande(demande_id) or (visible_famille and _est_famille_demande(demande_id)));
drop policy if exists r_bilans_demande on public.bilans_demande;
create policy r_bilans_demande on public.bilans_demande for select to authenticated using (demande_id is not null and peut_repondre_demande(demande_id));
drop policy if exists r_temoignages on public.temoignages;
create policy r_temoignages on public.temoignages for select to authenticated
  using (auteur_id = auth.uid() or (demande_id is not null and peut_repondre_demande(demande_id))
         or (statut in ('valide_famille','publie') and dirige_le_pole('communication')));
drop policy if exists r_annonces on public.annonces_bonne_nouvelle;
create policy r_annonces on public.annonces_bonne_nouvelle for select to authenticated
  using (peut_repondre_demande(demande_id) or _est_famille_demande(demande_id)
         or (etat in ('validee','publiee') and dirige_le_pole('communication')));

-- Engagement : chacun ses heures ; la direction de son pôle pour valider ; montants des frais : la personne et voit_finances() seulement
drop policy if exists r_valorisation_taux on public.valorisation_taux;
create policy r_valorisation_taux on public.valorisation_taux for select to authenticated using (est_equipe_bo());
drop policy if exists r_temps_donne on public.temps_donne;
create policy r_temps_donne on public.temps_donne for select to authenticated
  using (profil_id = auth.uid() or voit_finances() or _bo_peut_valider_temps(profil_id));
drop policy if exists r_frais_avances on public.frais_avances;
create policy r_frais_avances on public.frais_avances for select to authenticated using (profil_id = auth.uid() or voit_finances());
drop policy if exists r_impact_mois on public.impact_mois;
create policy r_impact_mois on public.impact_mois for select to authenticated
  using ((est_gouvernement() or est_direction_bureau() or est_secretariat()) and (not financier or voit_finances()));

-- Arrivées et coucous : à soi seulement (le gouvernement ne voit pas qui a dit coucou à qui)
drop policy if exists r_arrivees on public.arrivees;
create policy r_arrivees on public.arrivees for select to authenticated using (profil_id = auth.uid());
drop policy if exists r_coucous on public.coucous;
create policy r_coucous on public.coucous for select to authenticated using (de = auth.uid() or a = auth.uid());

-- Fonctions : fermées au public et aux visiteurs ; ouvertes aux comptes connectés pour les RPC ; les outils internes restent fermés
do $fn$
declare f record;
  rpc text[] := array['generer_besoins','cocher_demarche','repondre_demarche','ajouter_demarche','retirer_demarche','ajouter_besoin','changer_etat_besoin',
    'prendre_demande','confier_demande','valider_plan','ajouter_accompagnement','modifier_accompagnement','faire_accompagnement','annuler_accompagnement',
    'noter_accord','passer_relais','repondre_relais_pole','relais_recus','orienter','faire_le_point','prochaine_chose','fiche_demande',
    'chronologie_demande','liste_demandes','ma_journee','espace_demande','composer_reponse','envoyer_reponse','chiffres_demande','clore_avec_bilan',
    'donner_avis_demande','temoigner','retirer_temoignage','ajouter_heures','valider_heures','retirer_heures','declarer_frais','decider_frais',
    'regler_taux','mon_engagement','attestation_benevolat','finances_benevolat','demander_annonce','preparer_annonce','valider_annonce',
    'publier_annonce','retirer_annonce','regler_mon_arrivee','mon_arrivee','arrivees_recentes','faire_coucou','mes_coucous','bilan_maison',
    'figer_impact','maison_en_chiffres','_bo_peut_valider_temps','_bo_demande_sante','demande_par_numero'];
begin
  for f in select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname = any(rpc) or p.proname like '\_bo\_%' or p.proname = 'notifier_arrivees') loop
    execute format('revoke all on function %s from public, anon', f.oid::regprocedure);
    if f.proname = any(rpc) then
      execute format('grant execute on function %s to authenticated', f.oid::regprocedure);
    else
      execute format('revoke all on function %s from authenticated', f.oid::regprocedure);
    end if;
  end loop;
  grant execute on function public.maison_en_chiffres() to anon;     -- la seule chose ouverte au visiteur
end $fn$;

-- §22 Les demandes ouvertes reçoivent leurs besoins (une fois ; le deuil garde son dossier) ---------------------------
select public.generer_besoins(d.id) from public.demandes d
 where d.statut not in ('resolue','close') and not exists (select 1 from public.demande_besoins b where b.demande_id = d.id);

-- =====================================================================================================
-- CONTRÔLES (bloquants, dans la transaction : un seul échec et rien n'est écrit)
-- =====================================================================================================
do $controles$
declare n int; t text; manquants text;
  tables text[] := array['bo_types','besoins_modeles','demarches_modeles','accompagnement_modeles','phrases_famille','regles_prochaine_chose',
                         'modeles_reponse_blocs','demande_besoins','demarches_famille','accompagnement','points_suivi','demande_accords',
                         'demande_journal','bilans_demande','temoignages','valorisation_taux','temps_donne','frais_avances','impact_mois',
                         'annonces_bonne_nouvelle','arrivees','coucous'];
begin
  -- C1 : RLS active partout, rien pour le visiteur, aucune écriture directe sur les tables du travail
  select string_agg(c.relname, ', ') into manquants from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any(tables) and not c.relrowsecurity;
  if manquants is not null then raise exception 'C1 RLS absente : %', manquants; end if;
  select count(*) into n from information_schema.role_table_grants where table_schema = 'public' and table_name = any(tables) and grantee in ('anon','PUBLIC');
  if n > 0 then raise exception 'C1 droits visiteur sur les nouvelles tables : %', n; end if;
  select count(*) into n from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'
     and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')
     and table_name = any(array['demande_besoins','demarches_famille','accompagnement','points_suivi','demande_accords','demande_journal','bilans_demande',
                                'temoignages','valorisation_taux','temps_donne','frais_avances','impact_mois','annonces_bonne_nouvelle','arrivees','coucous',
                                'bo_types','regles_prochaine_chose']);
  if n > 0 then raise exception 'C1 écriture directe possible sur une table du travail : %', n; end if;

  -- C2 : toutes les fonctions SECURITY DEFINER du socle ont un search_path fixé
  select string_agg(p.proname, ', ') into manquants from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and (p.proname like '\_bo\_%' or p.proname in ('generer_besoins','prochaine_chose','fiche_demande','liste_demandes','ma_journee','espace_demande',
          'faire_le_point','composer_reponse','envoyer_reponse','clore_avec_bilan','mon_engagement','finances_benevolat','bilan_maison','maison_en_chiffres',
          'publier_annonce','faire_coucou','notifier_arrivees','arrivees_recentes'))
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  if manquants is not null then raise exception 'C2 search_path non fixé : %', manquants; end if;

  -- C3 : le visiteur n'exécute que maison_en_chiffres() ; les outils internes sont fermés aux comptes connectés
  select string_agg(p.proname, ', ') into manquants from pg_proc p where p.pronamespace = 'public'::regnamespace
     and (p.proname like '\_bo\_%' or p.proname in ('generer_besoins','prochaine_chose','fiche_demande','liste_demandes','ma_journee','espace_demande',
          'faire_le_point','envoyer_reponse','clore_avec_bilan','mon_engagement','finances_benevolat','bilan_maison','faire_coucou','notifier_arrivees',
          'arrivees_recentes','decider_frais','figer_impact','publier_annonce'))
     and has_function_privilege('anon', p.oid, 'execute');
  if manquants is not null then raise exception 'C3 exécutable par le visiteur : %', manquants; end if;
  if not has_function_privilege('anon', 'public.maison_en_chiffres()', 'execute') then raise exception 'C3 maison_en_chiffres fermée au public'; end if;
  select string_agg(p.proname, ', ') into manquants from pg_proc p where p.pronamespace = 'public'::regnamespace
     and (p.proname like '\_bo\_%' and p.proname not in ('_bo_peut_valider_temps','_bo_demande_sante') or p.proname = 'notifier_arrivees')
     and has_function_privilege('authenticated', p.oid, 'execute');
  if manquants is not null then raise exception 'C3 outils internes ouverts : %', manquants; end if;

  -- C4 : la valorisation au SMIC du jour (12,51 € depuis le 01/12/2026 ; 12,31 € avant)
  if public._bo_taux_au(date '2026-12-15') <> 12.51 or public._bo_taux_au(date '2026-11-15') <> 12.31 then raise exception 'C4 taux de valorisation'; end if;

  -- C5 : le guide mariage (si le guide existe) : 4 besoins, 18 démarches, jamais de question sur la religion, jamais de dot chiffrée
  if exists (select 1 from guides where cle = 'famille:mariage') then
    select count(*) into n from besoins_modeles where guide_cle = 'famille:mariage';
    if n <> 4 then raise exception 'C5 besoins du guide mariage : %', n; end if;
    select count(*) into n from demarches_modeles d join besoins_modeles b on b.cle = d.besoin_cle where b.guide_cle = 'famille:mariage';
    if n <> 18 then raise exception 'C5 démarches du guide mariage : %', n; end if;
    select count(*) into n from demarches_modeles where question ~* 'relig' or array_to_string(options, ' ') ~* 'relig';
    if n > 0 then raise exception 'C5 une question parle de religion'; end if;
    select count(*) into n from demarches_modeles where (coalesce(comment_faire, '') || coalesce(libelle, '')) ~* 'dot[^a-z].*([0-9]|€|euro|cfa)';
    if n > 0 then raise exception 'C5 un montant de dot dans un modèle'; end if;
    if not exists (select 1 from guides g, jsonb_array_elements(g.questions) q where g.cle = 'famille:mariage' and q->>'id' = 'besoin'
                   and (q->'options') ? 'Préparer la demande en mariage') then raise exception 'C5 option « Préparer la demande en mariage » absente'; end if;
  end if;

  -- C6 : les modèles de réponse ont tous leurs blocs, une signature, et aucun mot interdit
  select count(distinct modele_cle) into n from modeles_reponse_blocs where modele_cle like 'bo:%';
  if n <> 13 then raise exception 'C6 modèles de réponse : %', n; end if;
  select count(*) into n from modeles_reponse m where m.cle like 'bo:%' and not exists (select 1 from modeles_reponse_blocs b where b.modele_cle = m.cle and b.bloc = 'signature');
  if n > 0 then raise exception 'C6 modèle sans signature'; end if;
  select count(*) into n from modeles_reponse_blocs where _message_interdit(texte) or texte ~* '(tonton|tata|kassoumay)';
  if n > 0 then raise exception 'C6 mot interdit dans un modèle'; end if;

  -- C7 : la table de règles donne toujours une prochaine chose ; le code couleur a ses 8 types
  if not exists (select 1 from regles_prochaine_chose where code = 'sans_date' and actif) then raise exception 'C7 règle de repli absente'; end if;
  select count(*) into n from bo_types; if n <> 8 then raise exception 'C7 code couleur : %', n; end if;

  -- C8 : les déclencheurs sont posés
  foreach t in array array['demandes:zz_bo_besoins','demandes:zz_bo_demande','demandes:bo_cloture_bilan','demande_messages:zz_bo_message',
                           'demarches_famille:zz_bo_demarche','permanence_appels:zz_bo_permanence','profils:zz_bo_arrivee',
                           'publications:bo_annonce_privee','evenements:bo_annonce_privee',
                           'demande_messages:zz_bo_message_garde','demandes:bo_demande_garde'] loop
    if not exists (select 1 from pg_trigger where not tgisinternal and tgrelid = ('public.' || split_part(t, ':', 1))::regclass and tgname = split_part(t, ':', 2)) then
      raise exception 'C8 déclencheur absent : %', t; end if;
  end loop;

  -- C9 : aucune annonce de famille publique ; toute demande ouverte (hors deuil) a au moins un besoin
  select count(*) into n from annonces_bonne_nouvelle a left join publications p on p.id = a.publication_id left join evenements e on e.id = a.evenement_id
   where coalesce(p.public, false) or coalesce(e.public, false);
  if n > 0 then raise exception 'C9 annonce publique : %', n; end if;
  select count(*) into n from demandes d where d.statut not in ('resolue','close') and not _est_deuil(d)
     and not exists (select 1 from demande_besoins b where b.demande_id = d.id);
  if n > 0 then raise exception 'C9 demandes ouvertes sans besoin : %', n; end if;

  -- C10 : la clôture « bilan seulement » est un réglage (non par défaut : les écrans actuels continuent de clore)
  if not exists (select 1 from reglages where cle = 'bo_cloture_par_bilan') then raise exception 'C10 réglage bo_cloture_par_bilan absent'; end if;
  if not exists (select 1 from reglages where cle = 'bo_envoi_par_reponse') then raise exception 'C10 réglage bo_envoi_par_reponse absent'; end if;

  -- C11 (vérification du 28/12) : les gardes d'écriture directe tournent avec les droits de la personne (pas security definer)
  if exists (select 1 from pg_proc where proname in ('_bo_trg_message_garde','_bo_trg_demande_garde') and pronamespace = 'public'::regnamespace and prosecdef) then
    raise exception 'C11 garde d''écriture directe en security definer : elle ne verrait plus l''écran'; end if;

  raise notice 'bo1_socle : contrôles C1 à C11 conformes.';
end $controles$;

commit;

-- =====================================================================================================
-- Requêtes de contrôle à lancer APRÈS (lecture seule, en production)
-- =====================================================================================================
-- select count(*) from demande_besoins;                                   -- les besoins des demandes ouvertes
-- select d.numero, b.libelle, b.etat from demandes d join demande_besoins b on b.demande_id = d.id order by d.numero, b.ordre;
-- select jobname, schedule from cron.job where jobname in ('dk-impact-mois','dk-arrivees');
-- select valeur from reglages where cle = 'bo_cloture_par_bilan';        -- 'non' tant que les nouveaux écrans ne sont pas en ligne
-- set role anon; select public.maison_en_chiffres(); reset role;         -- seule fonction du socle ouverte au visiteur
-- set role anon; select * from public.demande_besoins; reset role;      -- doit être refusé

-- =====================================================================================================
-- RETOUR ARRIÈRE (à lancer d'un bloc, après sauvegarde ; n'efface que ce que ce fichier a créé)
-- =====================================================================================================
-- begin;
-- do $$ begin if to_regclass('cron.job') is not null then
--   perform cron.unschedule(jobid) from cron.job where jobname in ('dk-impact-mois','dk-arrivees'); end if; end $$;
-- drop trigger if exists zz_bo_besoins on public.demandes;
-- drop trigger if exists zz_bo_demande on public.demandes;
-- drop trigger if exists bo_cloture_bilan on public.demandes;
-- drop trigger if exists zz_bo_message on public.demande_messages;
-- drop trigger if exists zz_bo_permanence on public.permanence_appels;
-- drop trigger if exists zz_bo_arrivee on public.profils;
-- drop trigger if exists bo_annonce_privee on public.publications;
-- drop trigger if exists bo_annonce_privee on public.evenements;
-- drop trigger if exists zz_bo_message_garde on public.demande_messages;
-- drop trigger if exists bo_demande_garde on public.demandes;
-- do $$ declare f record; begin
--   for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '\_bo\_%' or p.proname in (
--     'generer_besoins','cocher_demarche','repondre_demarche','ajouter_demarche','retirer_demarche','ajouter_besoin','changer_etat_besoin',
--     'prendre_demande','confier_demande','valider_plan','ajouter_accompagnement','modifier_accompagnement','faire_accompagnement','annuler_accompagnement',
--     'noter_accord','passer_relais','repondre_relais_pole','relais_recus','orienter','faire_le_point','prochaine_chose','fiche_demande',
--     'chronologie_demande','liste_demandes','ma_journee','espace_demande','composer_reponse','envoyer_reponse','chiffres_demande','clore_avec_bilan',
--     'donner_avis_demande','temoigner','retirer_temoignage','ajouter_heures','valider_heures','retirer_heures','declarer_frais','decider_frais',
--     'regler_taux','mon_engagement','attestation_benevolat','finances_benevolat','demander_annonce','preparer_annonce','valider_annonce',
--     'publier_annonce','retirer_annonce','regler_mon_arrivee','mon_arrivee','arrivees_recentes','faire_coucou','mes_coucous','notifier_arrivees',
--     'bilan_maison','figer_impact','maison_en_chiffres','demande_par_numero')) loop
--     execute format('drop function %s cascade', f.oid::regprocedure); end loop; end $$;
-- drop table if exists public.coucous, public.arrivees, public.annonces_bonne_nouvelle, public.impact_mois, public.frais_avances, public.temps_donne,
--   public.valorisation_taux, public.temoignages, public.bilans_demande, public.demande_journal, public.demande_accords, public.points_suivi,
--   public.accompagnement, public.demarches_famille, public.demande_besoins, public.modeles_reponse_blocs, public.regles_prochaine_chose,
--   public.phrases_famille, public.accompagnement_modeles, public.demarches_modeles, public.besoins_modeles, public.bo_types cascade;
-- delete from public.modeles_reponse where cle like 'bo:%';
-- alter table public.demandes drop constraint if exists demandes_issue_check, drop constraint if exists demandes_canal_prefere_check,
--   drop constraint if exists demandes_creneau_prefere_check,
--   drop column if exists issue, drop column if exists premiere_reponse_le, drop column if exists canal_prefere, drop column if exists creneau_prefere;
-- delete from public.reglages where cle like 'bo\_%';
-- -- guide mariage : retirer l'option ajoutée
-- update public.guides g set questions = (select jsonb_agg(case when q->>'id' = 'besoin'
--          then jsonb_set(q, '{options}', (q->'options') - 'Préparer la demande en mariage') else q end order by o)
--          from jsonb_array_elements(g.questions) with ordinality t(q, o)) where g.cle = 'famille:mariage';
-- -- parcours mariage : remettre les textes d'avant
-- update public.parcours set objectif = 'Que le dossier de mairie soit compris et l’organisation lancée.',
--   critere_cloture = 'Dossier de mairie déposé ou daté, aides de la maison confirmées.', solution_famille = null where cle = 'famille:mariage';
-- update public.parcours_etapes set titre_equipe = 'Proposer la solution et agir : fiches, services disponibles, rendez-vous, accompagnant, actions de la maison',
--   titre_famille = 'Ce que nous vous proposons' where parcours_cle = 'famille:mariage' and code = 'solution';
-- update public.parcours_etapes set titre_equipe = 'Vérifier que les démarches avancent' where parcours_cle = 'famille:mariage' and code = 'suivi';
-- update public.actions_types set actif = true, statut = 'propose' where cle = 'famille:mariage#06';
-- update public.actions_types set libelle = 'Proposer : Point d’organisation avec le pôle',
--   payload = payload || '{"libelle": "Point d’organisation avec le pôle"}' where cle = 'famille:mariage#07';
-- update public.actions_types set libelle = 'Informer la famille et les anciens',
--   payload = payload || '{"libelle": "Informer la famille et les anciens", "libelle_famille": "Informer la famille et les anciens"}' where cle = 'famille:mariage#08';
-- update public.actions_types set payload = jsonb_set(payload, '{critere}', '"Dossier de mairie déposé ou daté, aides de la maison confirmées."') where cle = 'famille:mariage#11';
-- commit;
-- Les publications et événements créés par des annonces restent (réservés aux membres) : les retirer à la main si besoin.
