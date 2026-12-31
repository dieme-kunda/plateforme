-- =====================================================================================================================
--  moteur_m1.sql — Lot M1 du moteur des demandes (MOTEUR-DEMANDES-CONCEPTION v2, § 2, § 5, § 6.2). Contrat : 06-parcours/MOTEUR-API.md.
--    colonnes demandes.moteur / niveau_urgence / objectif_reponse_le ; tables demande_aides, demande_dossier, demande_aide_etapes,
--    demande_cartes, moteur_differes, demande_ouvertures (RLS, aucune écriture par l'API) ; colonnes de demande_pieces et demande_messages ;
--    une seule décision de lecture (_moteur_niveau, _moteur_peut, _moteur_mes_demandes) ; gardes B1 (a0_moteur_garde_demande,
--    demande_messages_b1_moteur_garde) et gardes des anciens écrivains ; vieux moteur éteint (B2) et M10 ; dépôt (deposer_aide, B4, B6,
--    carte par aide, décès et P1 sans carte) ; pièces → lignes (« Pièce d'identité ») ; barre (barre_aide, zz_moteur_barre) ; actes de
--    l'équipe ; urgence et promesse par aide ; nuit (moteur_differes) ; tâche dk-moteur (escalade B3, réponses de 8 h, cache) ;
--    coffre_purger par aide (M5) ; Q6 (ouvrir_demande_sante) ; politique i_demandes (deuil sans carte).
--  Corrections après la vérification (VERIF-MOTEUR § 3.2) : tâche de relais par aide (accompagnement.aide_id, demande_aides.pole_id,
--    _moteur_mes_relais, relais_recus) ; passage de main jamais refusé pour la barre ; chemin des pièces opaque et G7 élargi ;
--    escalade au pôle de l'aide en heures de contact ; _moteur_fenetre STABLE.
--  Corrections après VERIF-MOTEUR-2 (CORRECTIONS-VERIF-MOTEUR-2.md) : C1 message de fin par issue (_moteur_texte_fin, apercu_cloture,
--    refus s'il reste une accolade) ; C2 contact_demande pour le pôle relais, tracé ; C3 proposition de relais à la famille (carte relais) ;
--    C4 message sur un fil terminé notifié à l'accompagnante en poste, sinon à la direction (_notif_demande_message) ; C5 G7, un nom par pôle.
--  Prérequis : production + étape 4 + 6c + paquet 5, puis M1a et M0. Une transaction ; garde md5 ; rejouable ; retour : moteur_m1.retour_arriere.sql.
-- =====================================================================================================================
create or replace function pg_temp.emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
create or replace function pg_temp.pol(t text, n text) returns text language sql as $$
  select coalesce((select left(md5(coalesce(qual,'')||'|'||coalesce(with_check,'')),8) from pg_policies where schemaname = 'public' and tablename = t and policyname = n), 'absente') $$;
create temp table _depart (nom text primary key, emp text) on commit drop;
create temp table _cible (nom text primary key, emp text) on commit drop;
create temp table _lus (nom text primary key, emp text) on commit drop;
create temp table _pol (nom text primary key, emp text) on commit drop;
insert into _depart values
      ('_ajuster_statut_parcours','2bf1d11c'),
      ('_bo_trg_besoins','8e3be959'),
      ('_bo_trg_message','52c32db1'),
      ('_demandes_controle','cd3d8bbe'),
      ('_initialiser_parcours','79910641'),
      ('_notif_demande_message','2ab803db'),
      ('_parcours_message_equipe','b686576b'),
      ('_parcours_message_famille','e3d88dd6'),
      ('_piece_recue','689f330b'),
      ('annuler_prise','6d256932'),
      ('appliquer_actions','b73d4ada'),
      ('clore_avec_bilan','f947ddd6'),
      ('coffre_purger','5827dba9'),
      ('contact_demande','3ee11fb3'),
      ('mes_a_traiter','5372ce78'),
      ('relais_recus','e473d509'),
      ('relancer_dossiers','26dcf855'),
      ('reorienter_demande','3e51034c');
insert into _cible values
      ('_ajuster_statut_parcours','afb171aa'),
      ('_bo_trg_besoins','54b945de'),
      ('_bo_trg_message','a53213c1'),
      ('_demandes_controle','23224fe7'),
      ('_initialiser_parcours','2dcb20cf'),
      ('_moteur_aide_pour','2fcb9bed'),
      ('_moteur_appliquer_appel','52e53e87'),
      ('_moteur_appliquer_compose','fb815f67'),
      ('_moteur_creer_aide','8a07970a'),
      ('_moteur_date_mots','cb7e8ffb'),
      ('_moteur_de_nuit','4cb24a77'),
      ('_moteur_demander_lignes','39cfa7f6'),
      ('_moteur_differer','fd0c5322'),
      ('_moteur_etapes','4ac307e1'),
      ('_moteur_fenetre','c78a6dbe'),
      ('_moteur_fiche','ddb6c45a'),
      ('_moteur_garde_libre','7dbffb30'),
      ('_moteur_heure_mots','c9f60137'),
      ('_moteur_heures_contact','10f50dfb'),
      ('_moteur_hors_heures','81349960'),
      ('_moteur_jour_mots','71112fe0'),
      ('_moteur_jour_ouvre','b53bcd4e'),
      ('_moteur_lignes_effets','263a29d3'),
      ('_moteur_mdp_donne','1f0d4e4a'),
      ('_moteur_mes_demandes','a87274a8'),
      ('_moteur_mes_relais','b98bc72d'),
      ('_moteur_message','65073339'),
      ('_moteur_message_recue','b922db75'),
      ('_moteur_nature_piece','aaf48e4c'),
      ('_moteur_niveau','13fadd34'),
      ('_moteur_objectif','e801dd9e'),
      ('_moteur_ouverture','f65fc1b4'),
      ('_moteur_ouvre','31f5b40b'),
      ('_moteur_ouvrir_relais','abeb36dd'),
      ('_moteur_peut','bd9a1b47'),
      ('_moteur_peut_aide','f0931a7f'),
      ('_moteur_plus_heures','d3a3c93d'),
      ('_moteur_pole_affiche','1245e1d7'),
      ('_moteur_pole_nom','c0ed0a07'),
      ('_moteur_poser_prochaine','c2a7ba22'),
      ('_moteur_prenom','9513d551'),
      ('_moteur_prochaine','b7da72da'),
      ('_moteur_proposer_relais','39d44301'),
      ('_moteur_recalculer','0d85d494'),
      ('_moteur_recalculer_demande','1fd3d51e'),
      ('_moteur_referent_actif','15465126'),
      ('_moteur_refus','1095d0cd'),
      ('_moteur_relais_ouvert','10673b2b'),
      ('_moteur_remplir','d423e427'),
      ('_moteur_reponses','4ff7f144'),
      ('_moteur_statut','88ee64e0'),
      ('_moteur_texte_compose','3a5653f9'),
      ('_moteur_texte_fin','5104a356'),
      ('_moteur_texte_urgent','3179bf2b'),
      ('_moteur_trg_api_message','8c8c99e6'),
      ('_moteur_trg_barre','bd2ec1df'),
      ('_moteur_trg_garde_demande','9da98086'),
      ('_moteur_trg_garde_message','c4ae1de7'),
      ('_moteur_trg_message','6cb9b7c4'),
      ('_moteur_trg_piece','fd1c3673'),
      ('_moteur_trg_piece_controle','7d679359'),
      ('_moteur_trg_relais_fin','043f8a0b'),
      ('_moteur_tuile','531c7b98'),
      ('_moteur_verifier_preuve','54c0bebd'),
      ('_notif_demande_message','9f1ba19c'),
      ('_parcours_message_equipe','ce5bb3c9'),
      ('_parcours_message_famille','9fec453c'),
      ('_piece_recue','872e3848'),
      ('accuser_reception','a65e8182'),
      ('ajouter_aide','c104d570'),
      ('annuler_differe','25b28f48'),
      ('annuler_prise','532345fc'),
      ('apercu_cloture','f7e7750d'),
      ('appliquer_actions','6fe18a1c'),
      ('barre_aide','a732911f'),
      ('changer_variante','3a402666'),
      ('clore_avec_bilan','8c0e4998'),
      ('cloturer_aide','59f6be33'),
      ('coffre_purger','4a31540e'),
      ('contact_demande','4efcde54'),
      ('deposer_aide','b37f661c'),
      ('donner_avis','efe05903'),
      ('envoyer_carte','82c21bd9'),
      ('envoyer_message_compose','d1faf57f'),
      ('envoyer_premier_retour','7baa2d3a'),
      ('espace_moteur','02ed91bd'),
      ('famille_c_est_fait','b4e24d56'),
      ('franchir_etape','2d858195'),
      ('ma_journee_moteur','9553a6b2'),
      ('mes_a_traiter','34bc8c6b'),
      ('moteur_tache','83aa16dd'),
      ('noter_appel','03956e11'),
      ('noter_ligne','09131e42'),
      ('ouvrir_demande_sante','2ef8b814'),
      ('piece_a_refaire','9ca46f36'),
      ('ranger_piece','7f0d214c'),
      ('regler_urgence','2ae5aa91'),
      ('relais_recus','600d8aa8'),
      ('relancer_dossiers','c7439609'),
      ('reorienter_demande','37c3802d'),
      ('repondre_carte','b199fa49');
insert into _lus values
      ('_appelant','ac991926'),
      ('_bo_garde_texte','e4311208'),
      ('_bo_nuit','f694fa57'),
      ('_bo_promet_objet','d2bdbcde'),
      ('_bo_trg_demande_garde','ea18e99e'),
      ('_coffre_question_interdite','f9cc5954'),
      ('_coffre_responsable','ba97e9f1'),
      ('_coffre_trg_demande_garde','91297c94'),
      ('_demandes_dossier','ccd02b51'),
      ('_demandes_referent_controle','b106a453'),
      ('_deuil_a_la_demande','2960d081'),
      ('_famille_demande','92ef5202'),
      ('_famille_reelle','05c20c29'),
      ('_notif_demande_creee','9eafce7d'),
      ('_referent_en_poste','72e71eaa,53d0d8b0'),
      ('attribuer_referent','a5c3d746'),
      ('coffre_acces','0d406877'),
      ('envoyer_reponse','8d0c1782'),
      ('envoyer_reponses_differees','05b78d77'),
      ('niveau_demande','31b1cef9'),
      ('peut_voir_demande','3bc03a61'),
      ('prendre_demande','54c78863'),
      ('router_demande','98927b3a');
insert into _pol values
      ('d_demande_pieces','15921d69'),
      ('i_demande_messages','f9c48d4b'),
      ('i_demande_pieces','4d5beab4'),
      ('r_demande_messages','680bd632'),
      ('r_demande_pieces','bfac85a7'),
      ('r_demandes','3d4f06b0'),
      ('u_demandes','a99f73d2');

do $garde$ begin if (to_regclass('public.demande_aides') is not null and not exists (select 1 from _cible c where pg_temp.emp(c.nom) <> c.emp)
        and pg_temp.pol('demandes', 'i_demandes') = '6222b87b') then raise exception 'moteur_m1 : déjà appliqué, arrêt (mise en ligne attendue sur état neuf)'; end if; end $garde$;
do $$
declare e text := '';
begin
  if to_regclass('public.demande_aides') is not null then
    if exists (select 1 from _cible c where pg_temp.emp(c.nom) <> c.emp) then
      e := ' moteur présent mais différent : ' || (select string_agg(c.nom || '=' || pg_temp.emp(c.nom), ', ') from _cible c where pg_temp.emp(c.nom) <> c.emp);
    end if;
  else
    if to_regclass('public.fiches_route') is null then e := e || ' M0 absent ;'; end if;
    e := e || coalesce((select ' modifiées ailleurs : ' || string_agg(d.nom || '=' || pg_temp.emp(d.nom), ', ') from _depart d where pg_temp.emp(d.nom) <> d.emp) || ' ;', '');
    if exists (select 1 from _cible c where c.nom not in (select nom from _depart) and pg_temp.emp(c.nom) <> 'absente') then e := e || ' fonctions du moteur déjà présentes ;'; end if;
    if pg_temp.pol('demandes', 'i_demandes') <> 'f717891d' then e := e || ' politique i_demandes modifiée ;'; end if;
    if exists (select 1 from cron.job where jobname = 'dk-moteur') then e := e || ' tâche dk-moteur déjà là ;'; end if;
  end if;
  e := e || coalesce((select ' fonctions lues modifiées : ' || string_agg(l.nom || '=' || pg_temp.emp(l.nom), ', ') from _lus l where pg_temp.emp(l.nom) <> l.emp) || ' ;', '');
  e := e || coalesce((select ' politiques lues modifiées : ' || string_agg(p.nom, ', ') from _pol p
                       where pg_temp.pol(case when p.nom like '%pieces' then 'demande_pieces' when p.nom like '%messages' then 'demande_messages' else 'demandes' end, p.nom) <> p.emp) || ' ;', '');
  if e <> '' then raise exception 'moteur_m1 : état inattendu, rien n''est appliqué :%', e; end if;
end $$;
-- =================================================================================================== A. Colonnes et tables
alter table public.demandes
  add column moteur              smallint not null default 1 check (moteur in (1,2)),
  add column niveau_urgence      text check (niveau_urgence in ('rouge','orange','vert')),
  add column objectif_reponse_le timestamptz;
create index demandes_moteur_ouvertes on public.demandes (beneficiaire_id) where moteur = 2 and statut not in ('resolue','close');

create table public.demande_aides (
  id                  uuid primary key default gen_random_uuid(),
  demande_id          uuid not null references public.demandes(id) on delete cascade,
  fiche_cle           text not null,
  fiche_version       integer not null,
  variante            text,
  tuile_id            text not null,
  pole_id             text not null references public.poles(id),   -- pôle de l'aide (fiche, sinon service de la tuile) : relais s'il diffère du fil
  titre               text not null check (char_length(titre) <= 120),
  titre_min           text check (char_length(titre_min) <= 80),
  a_preciser          boolean not null default false,
  etat                text not null default 'recue' check (etat in ('recue','en_cours','terminee')),
  issue               text check (issue in ('reglee','confiee','plus_besoin','pas_abouti','suite')),
  reponses_depot      jsonb not null default '{}',
  reponses_cibles     jsonb not null default '{}',
  niveau_urgence      text not null default 'vert' check (niveau_urgence in ('rouge','orange','vert')),
  objectif_reponse_le timestamptz not null,
  objectif_mots       text check (char_length(objectif_mots) <= 80),
  premiere_reponse_le timestamptz,
  escalade_direction_le  timestamptz,
  escalade_presidence_le timestamptz,
  liste_envoyee_le    timestamptz,
  pct                 smallint check (pct between 0 and 100),
  pct_phrase          text check (char_length(pct_phrase) <= 160),
  segments            jsonb,
  tour                text check (tour in ('vous','nous','organisme','fini')),
  tour_texte          text check (char_length(tour_texte) <= 200),
  prochaine_action    text check (char_length(prochaine_action) <= 200),
  prochaine_qui       text check (prochaine_qui in ('vous','nous')),
  prochaine_le        date,
  attente_de          text check (char_length(attente_de) <= 80),
  terminee_le         timestamptz,
  phrase_fin          text check (char_length(phrase_fin) <= 300),
  avis                text check (avis in ('oui','un_peu','pas_vraiment')),
  suite_de            uuid references public.demande_aides(id),
  ajoutee_par         uuid,
  ajoutee_le          timestamptz not null default now(),
  maj_le              timestamptz not null default now(),
  foreign key (fiche_cle, fiche_version) references public.fiches_route (cle, version)
);
-- Deux MIN dans le même fil sont permises (Retraite et Impôts) ; deux L1 ouvertes, non (M1 de la revue)
create unique index demande_aides_une_ouverte on public.demande_aides (demande_id, tuile_id, fiche_cle) where etat <> 'terminee';
create index demande_aides_demande on public.demande_aides (demande_id);
create index demande_aides_urgences on public.demande_aides (objectif_reponse_le) where premiere_reponse_le is null and etat <> 'terminee';

create table public.demande_dossier (
  aide_id    uuid not null references public.demande_aides(id) on delete cascade,
  ligne_id   text not null,
  nom        text not null check (char_length(nom) <= 300),
  va         text not null check (va in ('M','S','aucun')),
  m_ou_s     boolean not null default false,
  compte     boolean not null default false,
  nature     text not null default 'autre',
  exige      boolean not null default false,
  demandee   boolean not null default false,
  dans_liste boolean not null default false,
  etat       text not null default 'attendue' check (etat in ('attendue','recue','a_refaire','faite_famille','notee','sans_objet')),
  piece_id   uuid references public.demande_pieces(id) on delete set null,
  raison     text check (raison in ('illisible','coupee','trop_ancienne','pas_le_bon')),
  maj_le     timestamptz not null default now(),
  primary key (aide_id, ligne_id)
);

create table public.demande_aide_etapes (
  aide_id     uuid not null references public.demande_aides(id) on delete cascade,
  etape_id    text not null,
  faite_le    timestamptz not null default now(),
  preuve_type text not null check (preuve_type in ('depot','message','appel_joint','compte_rendu','dossier','piece','ligne','reponse_oui','rdv_passe','reprise','cloture')),
  preuve_ref  uuid,
  par         uuid,
  primary key (aide_id, etape_id)
);

create table public.demande_cartes (
  id          uuid primary key default gen_random_uuid(),
  demande_id  uuid not null references public.demandes(id) on delete cascade,
  aide_id     uuid references public.demande_aides(id) on delete cascade,
  message_id  uuid references public.demande_messages(id) on delete set null,
  genre       text not null check (genre in ('question','confirmation','rdv','avis','relais')),   -- relais : proposition à la famille (C3)
  ref         text check (char_length(ref) <= 80),
  etape       text check (char_length(etape) <= 80),
  texte       text not null check (char_length(texte) <= 400),
  choix       text[] not null default '{}',
  ordre       smallint not null default 1,
  visible     boolean not null default false,
  reponse     text check (char_length(reponse) <= 500),
  repondue_le timestamptz,
  creee_le    timestamptz not null default now());
create unique index demande_cartes_une_visible on public.demande_cartes (demande_id) where visible and repondue_le is null;
create index demande_cartes_demande on public.demande_cartes (demande_id, ordre);

create table public.moteur_differes (
  id         uuid primary key default gen_random_uuid(),
  aide_id    uuid not null unique references public.demande_aides(id) on delete cascade,   -- une réponse programmée PAR AIDE
  demande_id uuid not null references public.demandes(id) on delete cascade,
  auteur_id  uuid not null,
  acte       text not null check (acte in ('premier_retour','compose','compte_rendu')),
  charge     jsonb not null,
  part_le    timestamptz not null,
  cree_le    timestamptz not null default now());

create table public.demande_ouvertures (
  demande_id uuid not null references public.demandes(id) on delete cascade,
  profil_id  uuid not null,
  le         timestamptz not null default now(),
  primary key (demande_id, profil_id));

alter table public.demande_pieces
  add column aide_id   uuid references public.demande_aides(id) on delete set null,
  add column ligne_id  text,
  add column remplacee boolean not null default false;
-- Tâche de relais (conception § 2.1, m5, MD46) : l'existant accompagnement.type = 'relais', lié à UNE aide
alter table public.accompagnement
  add column aide_id uuid references public.demande_aides(id) on delete cascade;
create unique index accompagnement_relais_aide on public.accompagnement (aide_id) where aide_id is not null and type = 'relais' and etat = 'a_faire';
alter table public.demande_messages
  add column aide_id uuid references public.demande_aides(id) on delete set null,
  add column genre   text not null default 'message' check (genre in ('message','famille','accuse','compte_rendu','auto','fin')),
  add column blocs   text[] not null default '{}';

alter table public.demande_aides        enable row level security;
alter table public.demande_dossier      enable row level security;
alter table public.demande_aide_etapes  enable row level security;
alter table public.demande_cartes       enable row level security;
alter table public.moteur_differes      enable row level security;
alter table public.demande_ouvertures   enable row level security;
revoke all on public.demande_aides, public.demande_dossier, public.demande_aide_etapes, public.demande_cartes,
              public.moteur_differes, public.demande_ouvertures from anon, authenticated, public;
grant select on public.demande_aides, public.demande_dossier, public.demande_aide_etapes, public.demande_cartes to authenticated;

-- =================================================================================================== B. Une seule décision de lecture
create or replace function public._moteur_niveau(d uuid) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
-- famille | suivi | equipe | presidence_sante | supervision | resume | aucun. S'appuie sur _referent_en_poste (A3 réduit, M1a).
declare x public.demandes; moi uuid := auth.uid();
begin
  if moi is null then return 'aucun'; end if;
  select * into x from public.demandes where id = d;
  if x.id is null then return 'aucun'; end if;
  if x.auteur_id = moi then return 'famille'; end if;
  if not coalesce(x.sante, false) and moi = any(public._famille_demande(d)) then return 'famille'; end if;
  if not public._profil_actif(moi) then return 'aucun'; end if;
  if coalesce(x.sante, false) then
    if public._referent_en_poste(x.referent_id, x.pole_id, true) or public.dirige_le_pole(x.pole_id) then return 'suivi'; end if;
    -- Q6 (décision du président) : la présidence ouvre une demande de santé avec l'accord santé de la famille, et la famille le voit
    if public.est_presidence() and x.accord_sante_le is not null
       and exists (select 1 from public.demande_ouvertures o where o.demande_id = d and o.profil_id = moi) then return 'presidence_sante'; end if;
    return 'aucun';
  end if;
  if public._referent_en_poste(x.referent_id, x.pole_id, false) or public.dirige_le_pole(x.pole_id) then return 'suivi'; end if;
  if exists (select 1 from public.pole_membres m where m.profil_id = moi and m.pole_id = x.pole_id and m.fonction in ('responsable','adjoint','charge_mission')) then
    return 'equipe'; end if;
  if public.est_gouvernement() or public.est_presidence() then return 'supervision'; end if;
  if public.est_secretariat() then return 'resume'; end if;
  return 'aucun';
end $$;

create or replace function public._moteur_peut(d uuid, p_action text) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare n text := public._moteur_niveau(d); x public.demandes;
begin
  select * into x from public.demandes where id = d;
  if x.id is null or x.moteur <> 2 then return false; end if;
  return case p_action
    when 'lire'      then n <> 'aucun'
    when 'repondre'  then n = 'suivi' or (n = 'equipe' and x.referent_id is null)
    when 'clore'     then n = 'suivi'
    when 'descendre' then public.dirige_le_pole(x.pole_id) and public._profil_actif(auth.uid())
    when 'famille'   then n = 'famille'
    else false end;
end $$;

-- Les demandes du moteur que l'appelant peut lire (forme en ensemble, pour les politiques)
create or replace function public._moteur_mes_demandes() returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select d.id from public.demandes d
   where d.moteur = 2 and auth.uid() is not null
     and public._moteur_niveau(d.id) in ('famille','suivi','equipe','presidence_sante');
$$;

-- Relais (§ 2.1, m5) : le pôle de l'aide lit et traite CETTE aide seulement, tant que la tâche est ouverte, que l'aide n'est pas
-- terminée et que la personne est dans l'équipe du pôle (responsable, adjoint, chargé ; compte actif) ; jamais la santé, jamais la
-- famille elle-même, jamais un relais nominatif (l'avocate garde son bloc à part). Sortie du pôle = plus rien, tout de suite.
create or replace function public._moteur_mes_relais() returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select a.id from public.accompagnement r
    join public.demande_aides a on a.id = r.aide_id
    join public.demandes d on d.id = a.demande_id
   where auth.uid() is not null and r.type = 'relais' and r.etat = 'a_faire' and r.relais_statut in ('envoye','accepte') and r.relais_profil_id is null
     and r.pole_relais = a.pole_id and a.etat <> 'terminee' and d.moteur = 2 and not coalesce(d.sante, false)
     and d.auteur_id is distinct from auth.uid() and not (auth.uid() = any(coalesce(public._famille_demande(d.id), '{}')))
     and public._profil_actif(auth.uid())
     and exists (select 1 from public.pole_membres m where m.profil_id = auth.uid() and m.pole_id = r.pole_relais
                   and m.fonction in ('responsable','adjoint','charge_mission'));
$$;
create or replace function public._moteur_relais_ouvert(p_aide uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select p_aide in (select public._moteur_mes_relais());
$$;
-- Les actes sur une aide : ceux du fil (_moteur_peut), ou lire et répondre pour le pôle relais de CETTE aide. Clore reste au fil.
create or replace function public._moteur_peut_aide(p_aide uuid, p_action text) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare d uuid;
begin
  select demande_id into d from public.demande_aides where id = p_aide;
  if d is null then return false; end if;
  if public._moteur_peut(d, p_action) then return true; end if;
  return p_action in ('lire', 'repondre') and public._moteur_relais_ouvert(p_aide);
end $$;

create policy r_demande_aides on public.demande_aides for select to authenticated
  using (demande_id in (select public._moteur_mes_demandes()) or id in (select public._moteur_mes_relais()));
create policy r_demande_dossier on public.demande_dossier for select to authenticated
  using (aide_id in (select a.id from public.demande_aides a where a.demande_id in (select public._moteur_mes_demandes()))
         or aide_id in (select public._moteur_mes_relais()));
create policy r_demande_aide_etapes on public.demande_aide_etapes for select to authenticated
  using (aide_id in (select a.id from public.demande_aides a where a.demande_id in (select public._moteur_mes_demandes()))
         or aide_id in (select public._moteur_mes_relais()));
create policy r_demande_cartes on public.demande_cartes for select to authenticated
  using (demande_id in (select public._moteur_mes_demandes()) or aide_id in (select public._moteur_mes_relais()));

-- =================================================================================================== C. Outils : temps, textes, fiches
create or replace function public._moteur_ouvre(p date) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select extract(isodow from p) < 6 and not exists (select 1 from public.jours_feries j where j.jour = p);
$$;

-- La fenêtre de contact, calculée depuis le seul réglage de la production (_bo_nuit : 21 h – 8 h)
create or replace function public._moteur_fenetre(out debut int, out fin int)
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select min(h) filter (where not public._bo_nuit((('2027-01-05 ' || h || ':30')::timestamp at time zone 'Europe/Paris'))),
         max(h) filter (where not public._bo_nuit((('2027-01-05 ' || h || ':30')::timestamp at time zone 'Europe/Paris'))) + 1
    from generate_series(0, 23) h;
$$;

create or replace function public._moteur_jour_mots(p timestamptz) returns text
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select (array['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'])[extract(isodow from p at time zone 'Europe/Paris')::int]
         || ' ' || extract(day from p at time zone 'Europe/Paris')::int || case when extract(day from p at time zone 'Europe/Paris') = 1 then 'er' else '' end
         || ' ' || (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from p at time zone 'Europe/Paris')::int];
$$;
create or replace function public._moteur_heure_mots(p timestamptz) returns text
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select extract(hour from p at time zone 'Europe/Paris')::int || ' h'
         || case when extract(minute from p at time zone 'Europe/Paris') > 0 then lpad(extract(minute from p at time zone 'Europe/Paris')::int::text, 2, '0') else '' end;
$$;
create or replace function public._moteur_date_mots(p date) returns text
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select public._moteur_jour_mots((p::timestamp + interval '12 hours') at time zone 'Europe/Paris');
$$;

-- Prochaine ouverture (jour ouvré, heure de début) à partir de t ; t lui-même s'il est dans la fenêtre d'un jour ouvré
create or replace function public._moteur_ouverture(t timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare f record; l timestamp := t at time zone 'Europe/Paris'; dj date := (t at time zone 'Europe/Paris')::date;
begin
  select * into f from public._moteur_fenetre();
  if public._moteur_ouvre(dj) and extract(hour from l) >= f.debut and extract(hour from l) < f.fin then return t; end if;
  if not (public._moteur_ouvre(dj) and extract(hour from l) < f.debut) then
    dj := dj + 1;
    while not public._moteur_ouvre(dj) loop dj := dj + 1; end loop;
  end if;
  return (dj::timestamp + make_interval(hours => f.debut)) at time zone 'Europe/Paris';
end $$;

-- Hors heures de contact : la nuit, le week-end ou un jour férié (pour texte_nuit)
create or replace function public._moteur_hors_heures(t timestamptz default now()) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select public._moteur_ouverture(t) <> t;
$$;

-- Ajouter des heures de contact (les heures de nuit, les week-ends et les jours fériés ne comptent pas)
create or replace function public._moteur_plus_heures(t timestamptz, p interval) returns timestamptz
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare f record; cur timestamptz := public._moteur_ouverture(t); reste interval := p; fin_jour timestamptz; n int := 0;
begin
  select * into f from public._moteur_fenetre();
  loop
    n := n + 1; exit when n > 60;
    fin_jour := ((cur at time zone 'Europe/Paris')::date::timestamp + make_interval(hours => f.fin)) at time zone 'Europe/Paris';
    if cur + reste <= fin_jour then return cur + reste; end if;
    reste := reste - (fin_jour - cur);
    cur := public._moteur_ouverture(fin_jour);
  end loop;
  return cur + reste;
end $$;

-- Heures de contact écoulées entre deux instants (nuit, week-end et jours fériés exclus) : durée affichée de l'escalade
create or replace function public._moteur_heures_contact(p_de timestamptz, p_a timestamptz) returns int
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare f record; cur timestamptz := public._moteur_ouverture(p_de); fin_jour timestamptz; total interval := interval '0'; n int := 0;
begin
  if p_a <= p_de then return 0; end if;
  select * into f from public._moteur_fenetre();
  while cur < p_a loop
    n := n + 1; exit when n > 400;
    fin_jour := ((cur at time zone 'Europe/Paris')::date::timestamp + make_interval(hours => f.fin)) at time zone 'Europe/Paris';
    total := total + (least(fin_jour, p_a) - cur);
    cur := public._moteur_ouverture(fin_jour);
  end loop;
  return floor(extract(epoch from total) / 3600)::int;
end $$;

-- La promesse d'une aide : une seule fonction pour le calcul et pour les mots (§ 2.7, m3)
create or replace function public._moteur_objectif(p_cree timestamptz, p_niveau text, out le timestamptz, out mots text)
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare f record; l timestamp := p_cree at time zone 'Europe/Paris'; dj date := (p_cree at time zone 'Europe/Paris')::date;
        seuil int; dans_jour boolean; base timestamptz; n int; dbase date;
begin
  select * into f from public._moteur_fenetre();
  seuil := f.fin - 4;   -- fin des contacts moins 4 heures (17 h)
  dans_jour := public._moteur_ouvre(dj) and extract(hour from l) >= f.debut and extract(hour from l) < seuil;
  if p_niveau = 'rouge' then
    if dans_jour then le := p_cree + interval '4 hours'; mots := 'dans les 4 heures'; return; end if;
    le := public._moteur_ouverture(p_cree + interval '1 second');
    if public._moteur_ouverture(p_cree) = p_cree and not dans_jour then   -- entre 17 h et 21 h un jour ouvré : demain
      le := public._moteur_ouverture(((dj + 1)::timestamp) at time zone 'Europe/Paris');
    end if;
    dbase := (le at time zone 'Europe/Paris')::date;
    mots := case when dbase = dj then 'ce matin dès ' || public._moteur_heure_mots(le)
                 when dbase = dj + 1 then 'demain matin dès ' || public._moteur_heure_mots(le)
                 else split_part(public._moteur_jour_mots(le), ' ', 1) || ' matin dès ' || public._moteur_heure_mots(le) end;
    return;
  end if;
  n := case when p_niveau = 'orange' then 1 else 2 end;
  base := case when dans_jour then p_cree
               when public._moteur_ouverture(p_cree) = p_cree then public._moteur_ouverture(((dj + 1)::timestamp) at time zone 'Europe/Paris')
               else public._moteur_ouverture(p_cree) end;
  dbase := (base at time zone 'Europe/Paris')::date;
  for i in 1 .. n loop
    dbase := dbase + 1;
    while not public._moteur_ouvre(dbase) loop dbase := dbase + 1; end loop;
  end loop;
  le := (dbase::timestamp + ((base at time zone 'Europe/Paris') - (base at time zone 'Europe/Paris')::date)) at time zone 'Europe/Paris';
  if extract(minute from le at time zone 'Europe/Paris') > 0 or extract(second from le at time zone 'Europe/Paris') > 0 then
    le := date_trunc('hour', le) + interval '1 hour'; end if;
  mots := public._moteur_jour_mots(le) || ' à ' || public._moteur_heure_mots(le);
end $$;

-- Un samedi, un dimanche ou un jour férié est ramené au jour ouvré suivant
create or replace function public._moteur_jour_ouvre(p date) returns date
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare d date := p;
begin
  while not public._moteur_ouvre(d) loop d := d + 1; end loop;
  return d;
end $$;

-- Mots d'urgence (repris de demandes_v2, relu) : mots entiers, tournures négatives simples retirées
create or replace function public._moteur_texte_urgent(p text) returns boolean
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(regexp_replace(lower(p),
           '(n[’'']?\s*(est|ai|a|y a)?\s*pas|pas|jamais|aucune?|sans|rien à voir avec)\s+(eu\s+|reçu\s+|de\s+|d[’'']|un\s+|une\s+|du\s+|le\s+|la\s+|les\s+|l[’''])*(commissaire de justice|huissiers?|expulsions?|tribunal|audiences?|assignations?|commandement de payer|coupures?|saisies?)',
           ' ', 'g')
         ~ '\m(commissaire de justice|commissaire|huissiers?|expuls\w*|tribunal|audiences?|assignation|assigné|commandement de payer|coupures? (d[’'']|de )?(eau|électricité|gaz|courant)|saisies?)\M', false)
$$;

-- Mot de passe donné (repris de demandes_v2, relu)
create or replace function public._moteur_mdp_donne(p text) returns boolean
language plpgsql immutable set search_path = pg_catalog, public, pg_temp as $function$
declare m text; mots text[]; w text; avant text; i int;
        stop text[] := array['bloqué','bloque','oublié','oublie','oubliée','perdu','perdue','faux','fausse','incorrect','incorrecte','expiré','expire','refusé','refuse',
                             'changé','change','le','la','les','mon','ma','mes','son','sa','ses','pas','plus','trop','toujours','encore','celui','quoi','même','vide','nouveau',
                             'ancien','bon','mauvais','correct','juste','dessus','introuvable','inconnu','ok','caf','ameli','impôts','impots','pour','sur','dans','avec',
                             'de','du','des','au','aux','et','ou','ne','n''est','qui','que','depuis','était','etait','marche','fonctionne','compte','site','mais','donc',
                             'aussi','ici','svp','merci','car','parce','est','sont','avait','avais','oublier','retrouver','changer','refaire','créer','creer','mettre',
                             'banque','retraite','ants','france','travail','connexion','application','appli','internet','ligne','espace','temporaire','provisoire'];
begin
  if p is null then return false; end if;
  for m in select (regexp_matches(lower(p), '(?:mots?[ -]+de[ -]+passe|\mmdp\M|password|code secret|code confidentiel|code d[’'']acc[eè]s)((?:[^.,;?!\n]|\.(?=\S)){0,60})', 'g'))[1] loop
    mots := regexp_split_to_array(btrim(regexp_replace(m, '([:=])', ' \1 ', 'g')), '[[:space:]«»"()]+');
    avant := '';
    for i in 1 .. coalesce(array_length(mots, 1), 0) loop
      w := mots[i];
      if w = '' then continue; end if;
      if w ~ '\.(fr|gouv|com)' then avant := w; continue; end if;
      if char_length(w) >= 6 and w ~ '[0-9]' and w ~ '[a-zà-ÿ]' then return true; end if;
      if (avant = '' or avant in ('est', ':', '=', 'c''est', 'c’est', 'voici', 'sera', 'reste')) and w ~ '^[0-9]{4,}$' then return true; end if;
      if (avant = '' or avant in ('est', ':', '=', 'c''est', 'c’est', 'voici', 'sera', 'reste')) and char_length(w) >= 4 and not (w = any(stop))
         and w !~ '^(bloqu|oubli|perdu|chang|expir|refus|incorrect|marche|fonction)' and w ~ '^[[:alnum:]!@#$%&*_-]+$' then return true; end if;
      avant := w;
    end loop;
  end loop;
  return false;
end $function$;

create or replace function public._moteur_refus(p_message text, p_hint text default 'dk_refus') returns void
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin raise exception using message = p_message, hint = p_hint, errcode = case when p_hint = 'dk_refus' then '42501' else 'P0001' end; end $$;

-- Texte libre de la famille ou de l'équipe : gardes de la production, plus mot de passe donné
create or replace function public._moteur_garde_libre(p text) returns void
language plpgsql stable set search_path = pg_catalog, public, pg_temp as $$
begin
  if p is null or btrim(p) = '' then return; end if;
  if public._moteur_mdp_donne(p) then
    raise exception using message = 'Ne donnez jamais un mot de passe ni un code : la maison ne le demande jamais. Retirez-le, puis envoyez.', hint = 'dk_texte_interdit';
  end if;
  perform public._bo_garde_texte(p);
end $$;

-- La fiche publiée d'une aide (les aides ouvertes lisent la version publiée, § 1.6)
create or replace function public._moteur_fiche(p_cle text) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select contenu from public.fiches_route where cle = p_cle and statut = 'publiee';
$$;

-- Les étapes de la variante d'une aide (copie_de : la variante citée)
create or replace function public._moteur_etapes(p_aide uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce((select v->'etapes' from jsonb_array_elements(f->'variantes') v where v->>'id' = a.variante),
                  f #> '{variantes,0,etapes}')
    from public.demande_aides a cross join lateral (select public._moteur_fiche(a.fiche_cle) as f) x
   where a.id = p_aide;
$$;

-- Remplit les champs que le moteur connaît ; laisse les autres (repérés par la suite)
create or replace function public._moteur_remplir(p_texte text, p_champs jsonb) returns text
language plpgsql immutable set search_path = pg_catalog, public, pg_temp as $$
declare r text := p_texte; k text; v text;
begin
  if r is null then return null; end if;
  for k, v in select key, value from jsonb_each_text(coalesce(p_champs, '{}')) loop
    if v is not null then r := replace(r, '{' || k || '}', v); end if;
  end loop;
  return r;
end $$;

-- Message dans le fil. p_systeme : message automatique (auteur vide) ; p_notif : notification habituelle de la production.
create or replace function public._moteur_message(p_demande uuid, p_aide uuid, p_contenu text, p_genre text,
                                                  p_blocs text[] default '{}', p_systeme boolean default false, p_notif boolean default true) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v uuid := gen_random_uuid(); c1 text := current_setting('request.jwt.claims', true); c2 text := current_setting('request.jwt.claim.sub', true);
        sn text := current_setting('dk.sans_notif', true);
begin
  if p_systeme then
    perform set_config('request.jwt.claims', '', true);
    if nullif(c2, '') is not null then perform set_config('request.jwt.claim.sub', '', true); end if;
  end if;
  if not p_notif then perform set_config('dk.sans_notif', '1', true); end if;
  perform set_config('moteur.genre', p_genre, true);
  insert into public.demande_messages (id, demande_id, contenu, interne, aide_id, genre, blocs)
  values (v, p_demande, p_contenu, false, p_aide, p_genre, coalesce(p_blocs, '{}'));
  perform set_config('moteur.genre', '', true);
  perform set_config('request.jwt.claims', coalesce(c1, ''), true);
  if nullif(c2, '') is not null then perform set_config('request.jwt.claim.sub', c2, true); end if;
  perform set_config('dk.sans_notif', coalesce(sn, ''), true);
  return v;
end $$;

-- Un seul nom affiché par pôle (C5) : celui du catalogue publié (« Juridique & droits »), sinon celui de la table poles
create or replace function public._moteur_pole_nom(p_pole text) returns text
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce((select p->>'affiche' from public.catalogue_aides c, jsonb_array_elements(c.contenu->'poles') p
                    where c.statut = 'publiee' and p->>'id' = p_pole limit 1), (select nom from public.poles where id = p_pole));
$$;
-- L'accompagnante d'un fil est-elle encore en poste ? (dans l'équipe du pôle, hors relève, compte actif ; ou la présidence qui a pris
-- un fil ordinaire). Sert aux notifications, qui ne vont jamais à une ancienne accompagnante (MD46, C4).
create or replace function public._moteur_referent_actif(p_ref uuid, p_pole text, p_sante boolean) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select p_ref is not null and public._profil_actif(p_ref)
     and (exists (select 1 from public.pole_membres m where m.profil_id = p_ref and m.pole_id = p_pole and m.fonction <> 'jeune_releve')
          or (not coalesce(p_sante, true) and exists (select 1 from public.profils x where x.id = p_ref and x.fonction_bureau in ('president','vice_president'))));
$$;

create or replace function public._moteur_prenom(p uuid) returns text
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select nullif(btrim(prenom), '') from public.profils where id = p;
$$;
-- =================================================================================================== D. La barre et le recalcul
create or replace function public.barre_aide(p_aide uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
-- segments = étapes de la variante ; poids = palier − palier précédent ; fait(dossier) = lignes qui comptent, demandées dans la liste,
-- reçues (ou « C'est fait », ou notées) / lignes qui comptent demandées dans la liste ; 1 si la liste est envoyée sans ligne qui compte.
declare a public.demande_aides; f jsonb; et jsonb; prev int := 0; pal int; fait numeric; total numeric := 0; segs jsonb := '[]'; n_l int; n_ok int;
begin
  select * into a from public.demande_aides where id = p_aide;
  if a.id is null then return null; end if;
  f := public._moteur_fiche(a.fiche_cle);
  if not coalesce((f->>'barre')::boolean, true) then return jsonb_build_object('pct', null, 'segments', null); end if;
  for et in select * from jsonb_array_elements(public._moteur_etapes(p_aide)) loop
    pal := (et->>'palier')::int;
    if exists (select 1 from public.demande_aide_etapes s where s.aide_id = p_aide and s.etape_id = et->>'id') then fait := 1;
    elsif et->>'tranche' = 'dossier' then
      select count(*), count(*) filter (where etat in ('recue','faite_famille','notee')) into n_l, n_ok
        from public.demande_dossier where aide_id = p_aide and compte and dans_liste;
      fait := case when a.liste_envoyee_le is null then 0 when n_l = 0 then 1 else n_ok::numeric / n_l end;
    else fait := 0; end if;
    total := total + (pal - prev) * fait;
    segs := segs || jsonb_build_object('id', et->>'id', 'nom', et->>'nom', 'de', prev, 'a', pal, 'fait', round(fait, 2));
    prev := pal;
  end loop;
  return jsonb_build_object('pct', round(total)::int, 'segments', segs);
end $$;

-- Recalcule une aide (barre, tour) puis la demande (niveau le plus grave, promesse la plus proche, statut dérivé)
create or replace function public._moteur_recalculer(p_aide uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; b jsonb; phrase text; tt text; d public.demandes; v_statut public.statut_demande; ref text;
begin
  select * into a from public.demande_aides where id = p_aide for update;
  if a.id is null then return; end if;
  b := public.barre_aide(p_aide);
  select 'Un papier est à refaire : ' || lower(left(dd.nom, 80)) || ' (' || case dd.raison when 'illisible' then 'illisible' when 'coupee' then 'coupé'
            when 'trop_ancienne' then 'trop ancien' when 'pas_le_bon' then 'ce n''est pas le bon papier' else 'à refaire' end || ').'
    into phrase from public.demande_dossier dd where dd.aide_id = p_aide and dd.etat = 'a_refaire' order by dd.maj_le desc limit 1;
  if phrase is null and coalesce(current_setting('moteur.recul', true), '') = 'variante' then
    phrase := 'Votre demande suit maintenant le chemin « ' || coalesce((select v->>'titre' from jsonb_array_elements(public._moteur_fiche(a.fiche_cle)->'variantes') v where v->>'id' = a.variante), a.variante) || ' ».';
    phrase := replace(phrase, 'Parcours « ', ''); phrase := replace(phrase, ' » ».', ' ».');
  end if;
  tt := case when a.etat = 'terminee' then 'fini'
             when a.premiere_reponse_le is null then 'nous'
             else coalesce(a.prochaine_qui, 'nous') end;
  -- une aide qui a passé la main (issue « suite ») garde sa barre telle quelle : notre part sur CETTE aide (une barre par aide)
  if a.etat = 'terminee' and a.issue = 'suite' then b := jsonb_build_object('pct', a.pct, 'segments', a.segments); end if;
  update public.demande_aides set
    pct = (b->>'pct')::int, segments = nullif(b->'segments', 'null'::jsonb), pct_phrase = phrase,
    tour = tt,
    tour_texte = case when tt = 'fini' then 'Terminée le ' || public._moteur_jour_mots(coalesce(a.terminee_le, now()))
                      when a.premiere_reponse_le is null then 'C''est à nous · réponse ' || case when a.niveau_urgence = 'rouge' then '' else 'd''ici ' end || coalesce(a.objectif_mots, '')
                      else 'C''est à ' || tt || coalesce(' · avant le ' || public._moteur_date_mots(a.prochaine_le), '') end,
    maj_le = now()
   where id = p_aide;
  perform public._moteur_recalculer_demande(a.demande_id);
end $$;

create or replace function public._moteur_statut(p_demande uuid) returns public.statut_demande
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select case when not exists (select 1 from public.demande_aides where demande_id = p_demande) then null
              when not exists (select 1 from public.demande_aides where demande_id = p_demande and etat <> 'terminee') then 'resolue'
              when exists (select 1 from public.demande_aides where demande_id = p_demande and etat <> 'recue') then 'en_cours'
              else 'nouvelle' end::public.statut_demande;
$$;

create or replace function public._moteur_recalculer_demande(p_demande uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_niv text; v_obj timestamptz; v_st public.statut_demande; prev text := current_setting('dk.bilan', true);
begin
  select case max(case niveau_urgence when 'rouge' then 3 when 'orange' then 2 else 1 end) when 3 then 'rouge' when 2 then 'orange' when 1 then 'vert' end,
         min(objectif_reponse_le) filter (where premiere_reponse_le is null)
    into v_niv, v_obj from public.demande_aides where demande_id = p_demande and etat <> 'terminee';
  v_st := public._moteur_statut(p_demande);
  perform set_config('dk.bilan', p_demande::text, true);   -- la demande que le moteur clôt : le choix et la phrase SONT le bilan
  perform set_config('moteur.recalcul', '1', true);
  update public.demandes set niveau_urgence = v_niv, objectif_reponse_le = v_obj, urgente = coalesce(v_niv = 'rouge', false),
         statut = coalesce(v_st, statut)
   where id = p_demande and moteur = 2
     and (niveau_urgence is distinct from v_niv or objectif_reponse_le is distinct from v_obj or urgente is distinct from coalesce(v_niv = 'rouge', false)
          or statut is distinct from coalesce(v_st, statut));
  perform set_config('moteur.recalcul', '', true);
  perform set_config('dk.bilan', coalesce(prev, ''), true);
end $$;

-- La barre ne recule que par « À refaire » ou un changement de variante, chacun avec sa phrase (§ 2.4, MD42)
create or replace function public._moteur_trg_barre() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.pct is not null and old.pct is not null and new.pct < old.pct
     and coalesce(current_setting('moteur.recul', true), '') not in ('a_refaire', 'variante') then
    raise exception using message = 'La barre ne recule pas sans raison (« À refaire » ou changement de chemin).', hint = 'dk_refus';
  end if;
  return new;
end $$;
create trigger zz_moteur_barre before update of pct on public.demande_aides for each row execute function public._moteur_trg_barre();

-- Fin d'une aide (clôture, passage de main, fin du fil) : sa tâche de relais est fermée (m5)
create or replace function public._moteur_trg_relais_fin() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.accompagnement set etat = 'fait', relais_statut = 'fait', resultat = coalesce(resultat, 'fait'), fait_le = now()
   where aide_id = new.id and type = 'relais' and etat = 'a_faire';
  return null;
end $$;
create trigger zz_moteur_relais_fin after update of etat on public.demande_aides for each row
  when (new.etat = 'terminee' and old.etat is distinct from 'terminee') execute function public._moteur_trg_relais_fin();

-- =================================================================================================== E. Gardes des tables existantes (B1)
create or replace function public._moteur_trg_garde_demande() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
-- Appel direct par l'API : pas de moteur = 2, pas d'urgence ni de promesse forgées, pas de demande directe sur un service du catalogue
-- (seuls l'adhésion et le deuil restent permis : MD32). Pour une demande du moteur, l'état est toujours dérivé des aides (MD31).
begin
  if tg_op = 'INSERT' then
    if current_user = 'authenticated' then
      if new.moteur = 2 then
        raise exception using message = 'Une demande passe par le dépôt (deposer_aide).', hint = 'dk_refus', errcode = '42501'; end if;
      new.niveau_urgence := null; new.objectif_reponse_le := null;
      if not (coalesce(new.service_id, '') = 'adhesion'
              or (coalesce(new.service_id, '') = 'sante' and lower(btrim(coalesce(new.motif, ''))) = 'deuil')) then
        raise exception using message = 'La demande n''est pas partie : choisissez l''aide dans la liste (« Faire une demande »).', hint = 'dk_refus', errcode = '42501';
      end if;
    end if;
    return new;
  end if;
  if current_user = 'authenticated' then
    new.moteur := old.moteur; new.niveau_urgence := old.niveau_urgence; new.objectif_reponse_le := old.objectif_reponse_le;
    if old.moteur = 2 then
      new.urgente := old.urgente; new.pole_id := old.pole_id; new.service_id := old.service_id; new.close_le := old.close_le;
    end if;
  elsif old.moteur = 2 and coalesce(current_setting('moteur.recalcul', true), '') <> '1' then
    -- prendre_demande, attribuer_referent, envoyer_reponse… : leur changement d'état est ignoré sans erreur ; le moteur seul le recalcule
    new.moteur := old.moteur; new.niveau_urgence := old.niveau_urgence; new.objectif_reponse_le := old.objectif_reponse_le; new.urgente := old.urgente;
  end if;
  if old.moteur = 2 then
    new.statut := coalesce(public._moteur_statut(new.id), old.statut);
  end if;
  return new;
end $$;
-- À l'insertion, après _demandes_controle (ses messages, par exemple la carte, restent ceux de la production) ; à la mise à jour, en premier.
create trigger demandes_a_controle_zmoteur before insert on public.demandes for each row execute function public._moteur_trg_garde_demande();
create trigger a0_moteur_garde_demande before update on public.demandes for each row execute function public._moteur_trg_garde_demande();

create or replace function public._moteur_trg_garde_message() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
-- genre et blocs ne se forgent pas par l'API ; un aide_id appartient à la même demande (MD33)
declare fam boolean;
begin
  if new.aide_id is not null and not exists (select 1 from public.demande_aides a where a.id = new.aide_id and a.demande_id = new.demande_id) then
    raise exception using message = 'Ce message ne concerne pas cette demande.', hint = 'dk_refus', errcode = '42501';
  end if;
  fam := new.auteur_id is not null and (new.auteur_id = (select auteur_id from public.demandes where id = new.demande_id)
                                        or new.auteur_id = any(public._famille_demande(new.demande_id)));
  if coalesce(current_setting('moteur.api', true), '') = '1' then
    new.genre := case when fam then 'famille' else 'message' end;
    new.blocs := '{}';
  elsif fam then
    new.genre := 'famille';
  end if;
  return new;
end $$;
-- La garde doit savoir si l'insertion vient de l'API : un déclencheur INVOKER, placé avant, le note (current_user = authenticated)
create or replace function public._moteur_trg_api_message() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  perform set_config('moteur.api', case when current_user = 'authenticated' then '1' else '' end, true);
  return new;
end $$;
create trigger demande_messages_b0_moteur_api before insert on public.demande_messages for each row execute function public._moteur_trg_api_message();
create trigger demande_messages_b1_moteur_garde before insert on public.demande_messages for each row execute function public._moteur_trg_garde_message();

-- Premier vrai contact : « En cours », étape d'échange, promesse tenue, accompagnante (§ 2.3). « Bien reçu » ne compte jamais.
create or replace function public._moteur_trg_message() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare d public.demandes; a record; et text; rl public.accompagnement;
begin
  -- un message de la famille sur une aide relayée : le pôle relais est prévenu (le titre de l'aide, jamais le message)
  if new.genre = 'famille' and new.aide_id is not null and not coalesce(new.interne, false) then
    select * into rl from public.accompagnement where aide_id = new.aide_id and type = 'relais' and etat = 'a_faire' and relais_statut in ('envoye','accepte');
    if rl.id is not null then
      select * into d from public.demandes where id = new.demande_id;
      perform public.notifier(case when rl.relais_statut = 'accepte' and rl.responsable_id is not null then array[rl.responsable_id]
                                   else public.destinataires_pole(rl.pole_relais, false) end,
        'demande.relais', coalesce(d.numero || ' · ', '') || 'Message de la famille : ' || (select titre from public.demande_aides where id = new.aide_id),
        null, '/admin#demande/' || d.numero, 'moteur:relais:message:' || new.id, 1::smallint, false);
    end if;
    return null;
  end if;
  if coalesce(new.interne, false) or new.genre not in ('message', 'compte_rendu') or new.auteur_id is null then return null; end if;
  select * into d from public.demandes where id = new.demande_id;
  if d.id is null or d.moteur <> 2 or new.auteur_id = d.auteur_id or new.auteur_id = any(public._famille_demande(d.id)) then return null; end if;
  for a in select * from public.demande_aides x where x.demande_id = d.id and x.etat = 'recue' and (new.aide_id is null or x.id = new.aide_id) loop
    update public.demande_aides set etat = 'en_cours', premiere_reponse_le = coalesce(premiere_reponse_le, new.created_at) where id = a.id;
    select e->>'id' into et from jsonb_array_elements(public._moteur_etapes(a.id)) e
     where e->>'tranche' = 'echange' and (e->'preuve') ? (case when new.genre = 'compte_rendu' then 'compte_rendu' else 'message' end) limit 1;
    if et is null and new.genre = 'compte_rendu' then
      select e->>'id' into et from jsonb_array_elements(public._moteur_etapes(a.id)) e where e->>'tranche' = 'echange' and (e->'preuve') ? 'appel_joint' limit 1;
    end if;
    if et is not null then
      insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, preuve_ref, par)
      values (a.id, et, case when new.genre = 'compte_rendu' then 'compte_rendu' else 'message' end, new.id, new.auteur_id) on conflict do nothing;
    end if;
    perform public._moteur_recalculer(a.id);
  end loop;
  -- la personne de l'équipe qui répond en premier devient l'accompagnante si elle est du pôle (règle de hotfix_en_cours, inchangée)
  if d.referent_id is null and exists (select 1 from public.pole_membres m where m.profil_id = new.auteur_id and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve')
     and (not coalesce(d.sante, false) or exists (select 1 from public.pole_membres m where m.profil_id = new.auteur_id and m.pole_id = d.pole_id and m.fonction in ('responsable','adjoint'))) then
    update public.demandes set referent_id = new.auteur_id where id = d.id and referent_id is null;
  end if;
  return null;
end $$;
create trigger zz_moteur_message after insert on public.demande_messages for each row execute function public._moteur_trg_message();
-- =================================================================================================== F. Pièces → lignes (§ 2.5)
create or replace function public._moteur_nature_piece(p text) returns text
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select case when p in ('identite','rib','justificatif','courrier','etat_civil') then p
              when p in ('contrat','preuve') then 'justificatif' else 'autre' end;
$$;

create or replace function public._moteur_trg_piece_controle() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare d public.demandes; a public.demande_aides; l public.demande_dossier; ext text; dep text; f jsonb;
begin
  select * into d from public.demandes where id = new.demande_id;
  if d.id is null or d.moteur <> 2 then
    if new.aide_id is not null or new.ligne_id is not null then
      raise exception using message = 'Cette pièce ne peut pas être rangée ici.', hint = 'dk_refus', errcode = '42501'; end if;
    return new;
  end if;
  new.remplacee := false;
  -- Chemin de stockage TOUJOURS opaque (correction C de la vérification) : demandes/<demande>/<uuid>[.ext], jamais dérivé du nom du
  -- fichier d'origine (qui peut dire le type de pièce ou la nationalité). Le nom affiché reste dans nom_fichier, contrôlé par G7.
  if new.chemin is not null and new.chemin !~ ('^demandes/' || new.demande_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,5})?$') then
    raise exception using message = 'Le fichier n''est pas parti : son chemin doit être un identifiant neutre (demandes/<demande>/<uuid>.ext), jamais le nom du fichier.', hint = 'dk_invalide';
  end if;
  -- G7 : un nom qui dit le séjour, la nationalité ou une pièce d'identité hors de sa ligne ne passe jamais
  -- (sur une ligne d'identité, le nom envoyé n'est pas gardé : il est remplacé par « Pièce d'identité » plus bas)
  if lower(translate(case when new.ligne_id is not null and exists (select 1 from public.demande_dossier x where x.aide_id = new.aide_id and x.ligne_id = new.ligne_id and x.nature = 'identite')
                          then '' else coalesce(new.nom_fichier, '') || ' ' || coalesce(new.libelle, '') end, 'éèêëàâçîïôûùÉÈÊÀÇÎÔ', 'eeeeaaciiouuEEEACIO'))
     ~ '(s[eé]jour|recepiss|nationalit|consula|naturalis|apatride|asile|ofpra|passeport|passport|carte.?(d.?)?identite|carte.?(de.?)?resident|\mcni\M|\mvisa\M|\mtds\M|\maps\M)' then
    raise exception using message = 'Ce nom de fichier ne passe pas (titre de séjour, nationalité ou pièce d''identité). La maison ne garde jamais ces papiers ; une pièce d''identité ne s''envoie que sur sa ligne, quand le service l''exige.', hint = 'dk_refus', errcode = '42501';
  end if;
  if new.aide_id is null and new.ligne_id is not null then
    raise exception using message = 'Choisissez l''aide de ce papier.', hint = 'dk_invalide'; end if;
  if new.aide_id is not null then
    select * into a from public.demande_aides where id = new.aide_id;
    if a.id is null or a.demande_id <> new.demande_id then
      raise exception using message = 'Ce papier ne concerne pas cette demande.', hint = 'dk_refus', errcode = '42501'; end if;
    if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée : elle ne reçoit plus de papier.', hint = 'dk_refus', errcode = '42501'; end if;
  end if;
  if new.ligne_id is not null then
    select * into l from public.demande_dossier where aide_id = new.aide_id and ligne_id = new.ligne_id;
    f := public._moteur_fiche(a.fiche_cle);
    dep := f #>> '{depot,piece,ligne}';
    if l.aide_id is null then raise exception using message = 'Ce papier n''est pas dans la liste de cette aide.', hint = 'dk_refus', errcode = '42501'; end if;
    if not l.demandee then raise exception using message = 'Ce papier n''a pas été demandé.', hint = 'dk_refus', errcode = '42501'; end if;
    if l.va <> 'M' and not l.m_ou_s and l.ligne_id is distinct from dep then
      raise exception using message = 'Ce papier se donne directement au service : touchez « C''est fait » quand c''est fait.', hint = 'dk_refus', errcode = '42501'; end if;
    if l.nature in ('identite','rib') and not l.exige then
      raise exception using message = 'Le service n''exige pas ce papier : la maison ne le garde pas.', hint = 'dk_refus', errcode = '42501'; end if;
    new.confidentiel := true;
    new.nature := public._moteur_nature_piece(l.nature);
    if l.nature = 'identite' then
      -- règle D1 (M6) : jamais le type de pièce ni la nationalité ; le chemin est opaque (plus haut), le fichier s'appelle « Pièce d'identité »
      ext := substring(new.chemin from '\.([a-z0-9]{1,5})$');
      new.nom_fichier := 'Pièce d''identité' || coalesce('.' || lower(ext), '');
      new.libelle := 'Pièce d''identité';
    end if;
  end if;
  return new;
end $$;
create trigger zz_moteur_piece_controle before insert on public.demande_pieces for each row execute function public._moteur_trg_piece_controle();

-- Franchit les étapes que les lignes reçues prouvent ; dossier complet : étape Dossier et message, une fois
create or replace function public._moteur_lignes_effets(p_aide uuid, p_ligne text default null) returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; et jsonb; n_l int; n_ok int; deja boolean;
begin
  select * into a from public.demande_aides where id = p_aide;
  for et in select * from jsonb_array_elements(public._moteur_etapes(p_aide)) loop
    if p_ligne is not null and ((et->'preuve') ? ('ligne:' || p_ligne)
          or exists (select 1 from jsonb_array_elements(public._moteur_fiche(a.fiche_cle)->'dossier') l where l->>'id' = p_ligne and l->>'preuve_de' = et->>'id'))
       and exists (select 1 from public.demande_dossier where aide_id = p_aide and ligne_id = p_ligne and etat in ('recue','faite_famille','notee')) then
      insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, par) values (p_aide, et->>'id', 'ligne', auth.uid()) on conflict do nothing;
    end if;
    if et->>'tranche' = 'dossier' and a.liste_envoyee_le is not null and (et->'preuve') ? 'dossier' then
      select count(*), count(*) filter (where etat in ('recue','faite_famille','notee')) into n_l, n_ok from public.demande_dossier where aide_id = p_aide and compte and dans_liste;
      if n_l > 0 and n_ok = n_l then
        select exists (select 1 from public.demande_aide_etapes where aide_id = p_aide and etape_id = et->>'id') into deja;
        if not deja then
          insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, par) values (p_aide, et->>'id', 'dossier', auth.uid());
          perform public._moteur_message(a.demande_id, p_aide, 'Merci, nous avons tous les papiers pour « ' || a.titre || ' ». C''est à nous maintenant.', 'auto', '{}', true, true);
          update public.demande_aides set prochaine_qui = 'nous' where id = p_aide;
        end if;
      end if;
    end if;
  end loop;
end $$;

create or replace function public._moteur_trg_piece() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; d public.demandes; dest uuid[];
begin
  if new.aide_id is null or new.ligne_id is null then return null; end if;
  select * into a from public.demande_aides where id = new.aide_id for update;   -- deux pièces simultanées : la dernière fait foi
  update public.demande_pieces set remplacee = true where aide_id = new.aide_id and ligne_id = new.ligne_id and id <> new.id and not remplacee;
  update public.demande_dossier set etat = 'recue', piece_id = new.id, raison = null, maj_le = now() where aide_id = new.aide_id and ligne_id = new.ligne_id;
  perform public._moteur_lignes_effets(new.aide_id, new.ligne_id);
  perform public._moteur_recalculer(new.aide_id);
  -- « Pièce reçue » : à l'accompagnante et à la direction du pôle qui ont signé l'engagement (MD20), jamais à un chargé qui ne suit pas
  select * into d from public.demandes where id = new.demande_id;
  if auth.uid() is not null and auth.uid() = any(public._famille_demande(d.id) || d.auteur_id) then
    select coalesce(array_agg(distinct x), '{}') into dest from (
      select d.referent_id as x where d.referent_id is not null
        and exists (select 1 from public.pole_membres pm where pm.profil_id = d.referent_id and pm.pole_id = d.pole_id and pm.fonction <> 'jeune_releve')
      union select m.profil_id from public.pole_membres m where m.pole_id = d.pole_id and m.fonction in ('responsable','adjoint')) z
     where exists (select 1 from public.engagements_confidentialite e where e.profil_id = z.x and e.version = public._coffre_version());
    perform public.notifier(dest, 'demande.piece_recue',
      case when d.sante then 'Une demande confidentielle a du nouveau' else coalesce(d.numero || ' · ', '') || 'Pièce reçue' end,
      case when d.sante then null else a.titre end, '/admin#demande/' || d.numero, 'piece:' || new.id || ':recue', 1::smallint, coalesce(d.sante, false));
  end if;
  return null;
end $$;
create trigger zz_moteur_piece after insert on public.demande_pieces for each row execute function public._moteur_trg_piece();

-- =================================================================================================== G. Dépôt (famille)
create or replace function public._moteur_tuile(p_tuile text) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select t from public.catalogue_aides c, jsonb_array_elements(c.contenu->'poles') p, jsonb_array_elements(p->'tuiles') t
   where c.statut = 'publiee' and t->>'id' = p_tuile limit 1;
$$;
create or replace function public._moteur_pole_affiche(p_tuile text) returns text
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select p->>'affiche' from public.catalogue_aides c, jsonb_array_elements(c.contenu->'poles') p, jsonb_array_elements(p->'tuiles') t
   where c.statut = 'publiee' and t->>'id' = p_tuile limit 1;
$$;

-- Contrôle des réponses contre la fiche (MD13) ; rend le niveau d'urgence qu'elles donnent
create or replace function public._moteur_reponses(p_fiche jsonb, p_tuile jsonb, p_reponses jsonb) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare k text; v jsonb; q jsonb; niv int := 1; r jsonb; ch text; urg jsonb := p_fiche #> '{depot,est_ce_urgent}';
begin
  if p_reponses is null or jsonb_typeof(p_reponses) <> 'object' then
    raise exception using message = 'Réponses illisibles.', hint = 'dk_invalide'; end if;
  for k, v in select key, value from jsonb_each(p_reponses) loop
    if k = 'urgent' and coalesce((p_tuile->>'question_urgente')::boolean, false) and urg is not null then
      if jsonb_typeof(v) <> 'string' or not exists (select 1 from jsonb_array_elements_text(urg->'choix') c where c = v #>> '{}') then
        raise exception using message = 'Réponse hors des choix proposés.', hint = 'dk_invalide'; end if;
      if v #>> '{}' = urg->'choix'->>0 then niv := greatest(niv, case urg->>'niveau_si_oui' when 'rouge' then 3 when 'orange' then 2 else 1 end); end if;
      continue;
    end if;
    select x into q from jsonb_array_elements(p_fiche #> '{depot,questions}') x where x->>'id' = k;
    if q is null then raise exception using message = 'Une réponse ne correspond à aucune question.', hint = 'dk_invalide'; end if;
    if q ? 'si' and not exists (select 1 from jsonb_array_elements_text(q #> '{si,valeurs}') sv
                                 where sv = coalesce(p_reponses ->> (q #>> '{si,question}'), p_reponses #>> array[q #>> '{si,question}', 'choix'])) then
      raise exception using message = 'Une réponse porte sur une question qui ne se pose pas.', hint = 'dk_invalide'; end if;
    if jsonb_typeof(q->'choix') = 'array' and jsonb_array_length(q->'choix') > 0 then
      for ch in select case when jsonb_typeof(v) = 'array' then x #>> '{}' when jsonb_typeof(v) = 'object' then v->>'choix' else v #>> '{}' end
                  from (select * from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else jsonb_build_array(v) end)) z(x) loop
        if not exists (select 1 from jsonb_array_elements_text(q->'choix') c where c = ch) then
          raise exception using message = 'Réponse hors des choix proposés.', hint = 'dk_invalide'; end if;
      end loop;
      if jsonb_typeof(v) = 'array' and not coalesce((q->>'plusieurs')::boolean, false) then
        raise exception using message = 'Une seule réponse pour cette question.', hint = 'dk_invalide'; end if;
      if jsonb_typeof(v) = 'object' then
        if (v->>'choix') !~ '\{date\}' or (v->>'date') !~ '^\d{4}-\d{2}-\d{2}$' or (select count(*) from jsonb_object_keys(v)) <> 2 then
          raise exception using message = 'Date illisible.', hint = 'dk_invalide'; end if;
        perform (v->>'date')::date;
      end if;
    else
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 300 then
        raise exception using message = 'Réponse trop longue (300 caractères au plus).', hint = 'dk_invalide'; end if;
      perform public._moteur_garde_libre(v #>> '{}');
      if public._moteur_texte_urgent(v #>> '{}') then niv := greatest(niv, 3); end if;
    end if;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_fiche #> '{urgence,regles}', '[]')) loop
    if exists (select 1 from jsonb_array_elements_text(r #> '{si,valeurs}') sv
                where sv = p_reponses ->> (r #>> '{si,question}') or sv = p_reponses #>> array[r #>> '{si,question}', 'choix']
                   or (jsonb_typeof(p_reponses -> (r #>> '{si,question}')) = 'array' and (p_reponses -> (r #>> '{si,question}')) ? sv)) then
      niv := greatest(niv, case r->>'niveau' when 'rouge' then 3 when 'orange' then 2 else 1 end);
    end if;
  end loop;
  return case niv when 3 then 'rouge' when 2 then 'orange' else 'vert' end;
end $$;

-- Crée une aide dans une demande (dépôt ou ajout) : lignes, étape Reçue, urgence et promesse propres à l'aide
create or replace function public._moteur_creer_aide(p_demande uuid, p_tuile jsonb, p_fiche text, p_variante text, p_titre_min text, p_a_preciser boolean,
                                                    p_reponses jsonb, p_niveau text, p_par uuid, p_suite_de uuid default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare f jsonb; v_id uuid := gen_random_uuid(); var text := p_variante; o record; l jsonb; titre text; dep text; v_pole text;
begin
  select contenu into f from public.fiches_route where cle = p_fiche and statut = 'publiee';
  -- le pôle de l'aide : celui de la fiche (J1, J2 : Juridique), sinon celui du service de la tuile (MIN), sinon celui du fil
  v_pole := coalesce((select pole_id from public.fiches_route where cle = p_fiche and statut = 'publiee'),
                     (select pole_id from public.services where id = p_tuile->>'service'), (select pole_id from public.demandes where id = p_demande));
  if f is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if var is not null and not exists (select 1 from jsonb_array_elements(f->'variantes') v where v->>'id' = var) then var := null; end if;
  if var is null then
    select v->>'id' into var from jsonb_array_elements(f->'variantes') with ordinality o(v, n)
     where not v ? 'si' or exists (select 1 from jsonb_array_elements_text(v #> '{si,valeurs}') sv where sv = p_reponses ->> (v #>> '{si,question}'))
     order by (v ? 'si') desc, n limit 1;
    if var is null then var := f #>> '{variantes,0,id}'; end if;
    -- une variante sans condition reste la première de la fiche si aucune condition n'est remplie
    if not exists (select 1 from jsonb_array_elements(f->'variantes') v where v->>'id' = var and v ? 'si') then var := f #>> '{variantes,0,id}'; end if;
  end if;
  select * into o from public._moteur_objectif(public._dk_maintenant(), p_niveau);
  titre := coalesce(nullif(btrim(p_titre_min), ''), f->>'titre', p_tuile->>'titre');
  dep := f #>> '{depot,piece,ligne}';
  insert into public.demande_aides (id, demande_id, fiche_cle, fiche_version, variante, tuile_id, pole_id, titre, titre_min, a_preciser, reponses_depot,
                                    niveau_urgence, objectif_reponse_le, objectif_mots, ajoutee_par, suite_de)
  values (v_id, p_demande, p_fiche, (select version from public.fiches_route where cle = p_fiche and statut = 'publiee'), var, p_tuile->>'id', v_pole, left(titre, 120),
          left(p_titre_min, 80), coalesce(p_a_preciser, false), coalesce(p_reponses, '{}'), p_niveau, o.le, left(o.mots, 80), p_par, p_suite_de);
  for l in select * from jsonb_array_elements(coalesce(f->'dossier', '[]')) loop
    insert into public.demande_dossier (aide_id, ligne_id, nom, va, m_ou_s, compte, nature, exige, demandee, dans_liste)
    values (v_id, l->>'id', left(l->>'nom', 300), coalesce(l->>'va', 'S'), coalesce((l->>'m_si_maison_depose')::boolean, false),
            coalesce((l->>'compte')::boolean, (l->>'obligatoire')::boolean, false), coalesce(l->>'nature', 'autre'),
            coalesce((l->>'exige_par_service')::boolean, false), coalesce((l->>'id') = dep, false), coalesce((l->>'id') = dep, false));
  end loop;
  insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, par)
  select v_id, e->>'id', 'depot', p_par from jsonb_array_elements(public._moteur_etapes(v_id)) e where e->>'id' = 'recue';
  perform public._moteur_recalculer(v_id);
  return v_id;   -- le relais (autre pôle) est ouvert par l'appelant : dépôt de la famille = accord ; ajout par l'équipe = proposition (C3)
end $$;

-- Une aide d'un autre pôle que le fil : le fil reste au pôle de la première aide et à la même accompagnante (« une accompagnante,
-- un fil ») ; le pôle de l'aide reçoit une tâche de relais (accompagnement.type = 'relais', aide_id) qui lui ouvre CETTE aide seulement,
-- et la notification. Jamais pour la santé. Fermée à la fin de l'aide (zz_moteur_relais_fin) ; la sortie du pôle retire l'accès tout de suite.
-- N'est appelée qu'avec l'accord de la famille (C3) : son propre dépôt, sa réponse « D'accord », ou son accord déjà donné à ce pôle.
create or replace function public._moteur_ouvrir_relais(p_aide uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; d public.demandes; v uuid;
begin
  select * into a from public.demande_aides where id = p_aide;
  select * into d from public.demandes where id = a.demande_id;
  if a.id is null or d.moteur <> 2 or coalesce(d.sante, false) or a.pole_id = d.pole_id or a.etat = 'terminee' then return null; end if;
  select id into v from public.accompagnement where aide_id = a.id and type = 'relais' and etat = 'a_faire';
  if v is not null then return v; end if;
  insert into public.accompagnement (demande_id, type, libelle, visible_famille, etat, echeance, pole_relais, relais_statut, cree_par, aide_id)
  values (d.id, 'relais', left('Aide « ' || a.titre || ' »', 200), false, 'a_faire', a.objectif_reponse_le, a.pole_id, 'envoye',
          case when d.referent_id is not null and exists (select 1 from public.profils where id = d.referent_id) then d.referent_id end, a.id)
  returning id into v;
  perform public.notifier(public.destinataires_pole(a.pole_id, false), 'demande.relais',
    coalesce(d.numero || ' · ', '') || 'Relais : ' || a.titre, null, '/admin#demande/' || d.numero, 'moteur:relais:' || v,
    (case when a.niveau_urgence = 'rouge' then 2 else 1 end)::smallint, false);
  insert into public.demande_journal (demande_id, type, cle, resume, acteur, visible_famille)
  values (d.id, 'relais', 'moteur:relais:' || v, left('Relais au pôle ' || coalesce(public._moteur_pole_nom(a.pole_id), a.pole_id) || ' pour « ' || a.titre || ' »', 200),
          'systeme', false) on conflict do nothing;
  return v;
end $$;

-- Proposition à la famille (C3) : une aide d'un autre pôle ajoutée par l'équipe (ou un passage de main vers un pôle sans accord) ne
-- s'ouvre à ce pôle qu'après « D'accord ». Carte « relais » (une visible à la fois), réponse de l'autrice ou de l'auteur du fil seulement.
create or replace function public._moteur_proposer_relais(p_aide uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; d public.demandes; v uuid; nom text;
begin
  select * into a from public.demande_aides where id = p_aide;
  select * into d from public.demandes where id = a.demande_id;
  if a.id is null or d.moteur <> 2 or coalesce(d.sante, false) or a.pole_id = d.pole_id or a.etat = 'terminee' then return null; end if;
  if exists (select 1 from public.accompagnement where aide_id = a.id and type = 'relais' and etat = 'a_faire') then return null; end if;
  select id into v from public.demande_cartes where aide_id = a.id and genre = 'relais' and repondue_le is null;
  if v is not null then return v; end if;
  nom := coalesce(public._moteur_pole_nom(a.pole_id), a.pole_id);
  insert into public.demande_cartes (demande_id, aide_id, genre, ref, texte, choix, ordre, visible)
  values (d.id, a.id, 'relais', 'relais:' || a.pole_id,
          left('Nous vous proposons que le pôle ' || nom || ' vous aide aussi pour « ' || a.titre || ' » : il ne verra que cette demande-là, pas le reste de votre suivi. Vous êtes d''accord ?', 400),
          array['D''accord', 'Pas maintenant'], (select coalesce(max(ordre), 0) + 1 from public.demande_cartes where demande_id = d.id),
          not exists (select 1 from public.demande_cartes where demande_id = d.id and visible and repondue_le is null))
  returning id into v;
  insert into public.demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille)
  values (d.id, 'relais', 'moteur:relais:propose:' || v, left('Relais au pôle ' || nom || ' proposé à la famille pour « ' || a.titre || ' »', 200), auth.uid(), 'equipe', false)
  on conflict do nothing;
  return v;
end $$;

-- Le message automatique de l'étape Reçue, avec la promesse calculée (le texte du niveau si la fiche en donne un)
create or replace function public._moteur_message_recue(p_aide uuid) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; et jsonb; t text; pole text;
begin
  select * into a from public.demande_aides where id = p_aide;
  select e into et from jsonb_array_elements(public._moteur_etapes(p_aide)) e where e->>'id' = 'recue';
  -- un seul nom par pôle (C5) ; une aide d'un autre pôle sans relais ouvert (proposition en attente) reste au pôle du fil (C3)
  pole := coalesce(public._moteur_pole_nom(case when exists (select 1 from public.accompagnement r where r.aide_id = a.id and r.type = 'relais' and r.etat = 'a_faire')
                                                 then a.pole_id else (select pole_id from public.demandes where id = a.demande_id) end), 'concerné');
  t := coalesce(et #>> array['messages', a.niveau_urgence], case when a.niveau_urgence = 'rouge' then null else et->>'message' end);
  if t is null and a.niveau_urgence = 'rouge' then
    t := 'C''est prioritaire. Une personne du pôle {pole} vous appelle {objectif}.';
  end if;
  t := public._moteur_remplir(coalesce(t, 'Votre demande « {aide} » est bien arrivée au pôle {pole}. Une personne vous répond d''ici {objectif}.'),
         jsonb_build_object('objectif', a.objectif_mots, 'pole', pole, 'aide', a.titre,
                            'jour', public._moteur_jour_mots(a.objectif_reponse_le), 'heure', public._moteur_heure_mots(a.objectif_reponse_le)));
  if t ~ '\{[^}]*\}' then
    t := public._moteur_remplir('Votre demande « {aide} » est bien arrivée au pôle {pole}. Une personne vous répond ' ||
           case when a.niveau_urgence = 'rouge' then '{objectif}.' else 'd''ici {objectif}.' end,
           jsonb_build_object('objectif', a.objectif_mots, 'pole', pole, 'aide', a.titre));
  end if;
  return t;
end $$;

create or replace function public.deposer_aide(p_tuile text, p_choix_tri int default null, p_reponses jsonb default '{}', p_mots text default null,
                                               p_pour uuid default null, p_contact jsonb default null, p_accord_sante boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare moi uuid := auth.uid(); t jsonb; ch jsonb; v_fiche text; v_titre_min text; v_var text; v_prec boolean := false; f jsonb; svc public.services;
        sante boolean; niv text; benef uuid; d public.demandes; v_dem uuid; v_aide uuid; rejoint boolean := false; msg text; dest uuid[]; o record; acc text;
begin
  if moi is null or not public._compte_actif() then raise exception using message = 'Connectez-vous.', hint = 'dk_refus', errcode = '42501'; end if;
  t := public._moteur_tuile(p_tuile);
  if t is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if t ? 'circuit' then raise exception using message = 'Pour un décès, utilisez « Déclarer un décès ».', hint = 'dk_refus', errcode = '42501'; end if;
  if t ? 'orientation' then raise exception using message = 'Cette carte donne des adresses utiles : il n''y a rien à envoyer.', hint = 'dk_refus', errcode = '42501'; end if;
  if t ? 'tri' then
    if p_choix_tri is null or p_choix_tri < 0 or p_choix_tri >= jsonb_array_length(t #> '{tri,choix}') then
      raise exception using message = 'Choisissez une réponse à « ' || coalesce(t #>> '{tri,question}', 'C''est pour') || ' ».', hint = 'dk_invalide'; end if;
    ch := t #> array['tri', 'choix', p_choix_tri::text];
    v_fiche := ch->>'fiche'; v_titre_min := ch->>'titre_min'; v_var := ch->>'variante'; v_prec := coalesce((ch->>'a_preciser')::boolean, false);
  else
    v_fiche := t->>'fiche'; v_titre_min := t->>'titre_min';
  end if;
  f := public._moteur_fiche(v_fiche);
  if f is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  select * into svc from public.services where id = t->>'service';
  sante := coalesce(svc.confidentiel, false);   -- B4 : la santé se décide par la tuile et son service, jamais par la fiche
  -- La carte, pour chaque aide, d'après le catalogue. Les mots ne lèvent jamais la carte (MD40).
  if not public.porte_la_carte() and not coalesce((t->>'sans_carte')::boolean, false) then
    raise exception using message = 'Cette aide s''ouvre avec la carte de membre. Les urgences (commissaire ou tribunal, pas de toit ce soir, hospitalisation, décès) restent ouvertes sans carte.', hint = 'dk_carte', errcode = '42501';
  end if;
  if p_pour is not null and not (public._famille_reelle(p_pour) or public.est_referent_de(p_pour)) then
    raise exception using message = 'Vous ne pouvez pas faire cette demande pour cette personne.', hint = 'dk_refus', errcode = '42501'; end if;
  if sante and not coalesce(p_accord_sante, false) then
    raise exception using message = 'Cochez d''abord la case d''accord : les personnes du pôle Solidarité qui suivent votre demande liront vos réponses.', hint = 'dk_invalide'; end if;
  if char_length(p_mots) > 2000 then raise exception using message = 'Votre message est trop long (2 000 caractères au plus).', hint = 'dk_invalide'; end if;
  perform public._moteur_garde_libre(p_mots);
  if p_contact is not null and (jsonb_typeof(p_contact) <> 'object' or coalesce(p_contact->>'canal', 'appel') not in ('appel','message')
                                or char_length(p_contact->>'creneau') > 60) then
    raise exception using message = 'Préférence de contact illisible.', hint = 'dk_invalide'; end if;
  perform public._moteur_garde_libre(p_contact->>'creneau');
  niv := public._moteur_reponses(f, t, coalesce(p_reponses, '{}'));
  if coalesce(t->>'urgence', '') = 'rouge' or (f #>> '{urgence,defaut}') = 'rouge' or public._moteur_texte_urgent(p_mots) then niv := 'rouge';
  elsif (coalesce(t->>'urgence', '') = 'orange' or (f #>> '{urgence,defaut}') = 'orange') and niv = 'vert' then niv := 'orange'; end if;
  benef := coalesce(p_pour, public._personne_de(moi));
  -- Rejoindre un fil ouvert (B6) : même bénéficiaire, auteur du fil, niveau famille ; jamais pour la santé (B4)
  if not sante then
    select * into d from public.demandes x
     where x.moteur = 2 and not coalesce(x.sante, false) and x.statut not in ('resolue','close') and x.beneficiaire_id is not distinct from benef
       and benef is not null and x.auteur_id = moi and public._moteur_niveau(x.id) = 'famille'
     order by x.created_at desc limit 1 for update;
  end if;
  if d.id is not null then
    if exists (select 1 from public.demande_aides a where a.demande_id = d.id and a.tuile_id = t->>'id' and a.fiche_cle = v_fiche and a.etat <> 'terminee') then
      raise exception using message = 'Vous avez déjà cette demande en cours (' || d.numero || '). Écrivez-y : la même personne vous répond.', hint = 'dk_deja';
    end if;
    v_dem := d.id; rejoint := true;
  else
    insert into public.demandes (service_id, objet, motif, pour_personne_id, moteur, urgente, accord_sante_le, canal_prefere, creneau_prefere, reponses)
    values (svc.id, left(coalesce(nullif(btrim(v_titre_min), ''), f->>'titre', t->>'titre'), 200), left(coalesce(nullif(btrim(v_titre_min), ''), f->>'titre', t->>'titre'), 80),
            p_pour, 2, niv = 'rouge', case when sante then now() end, p_contact->>'canal', p_contact->>'creneau', '{}')
    returning * into d;
    v_dem := d.id;
  end if;
  begin
    v_aide := public._moteur_creer_aide(v_dem, t, v_fiche, v_var, v_titre_min, v_prec, coalesce(p_reponses, '{}'), niv, moi);
  exception when unique_violation then
    raise exception using message = 'Vous avez déjà cette demande en cours. Écrivez-y : la même personne vous répond.', hint = 'dk_deja';
  end;
  -- le dépôt par la famille elle-même vaut accord pour le pôle de cette aide (C3) : relais s'il diffère du fil
  perform public._moteur_ouvrir_relais(v_aide);
  if nullif(btrim(p_mots), '') is not null then
    perform public._moteur_message(v_dem, v_aide, btrim(p_mots), 'famille', '{}', false, false);
  end if;
  msg := public._moteur_message_recue(v_aide);
  if rejoint then
    msg := 'Votre demande « ' || (select titre from public.demande_aides where id = v_aide) || ' » rejoint votre suivi'
           || coalesce(' avec ' || public._moteur_prenom(d.referent_id), '') || '. ' || msg;
    -- « Nouvelle aide dans DOS-… » : accompagnante et direction du pôle, sans nom (type existant de _notif_demande_creee)
    select coalesce(array_agg(distinct x), '{}') into dest from (select d.referent_id as x where d.referent_id is not null
       union select unnest(public.destinataires_pole(d.pole_id, false))) z where x is not null;
    perform public._notifier_equipe(dest, d, 'demande.nouvelle', coalesce(d.numero || ' · ', '') || 'Nouvelle aide : ' || (select titre from public.demande_aides where id = v_aide),
      null, 'aide:' || v_aide || ':nouvelle', (case when niv = 'rouge' then 2 else 1 end)::smallint, false);
  end if;
  perform public._moteur_message(v_dem, v_aide, msg, 'auto', '{}', true, false);
  select * into o from public._moteur_objectif(public._dk_maintenant(), niv);
  return (select jsonb_build_object('demande_id', v_dem, 'numero', (select numero from public.demandes where id = v_dem), 'aide_id', a.id, 'rejoint', rejoint,
             'fiche', a.fiche_cle, 'variante', a.variante, 'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le,
             'objectif_mots', a.objectif_mots, 'depot_ligne', f #>> '{depot,piece,ligne}', 'message', msg)
            from public.demande_aides a where a.id = v_aide);
end $$;

create or replace function public.repondre_carte(p_carte uuid, p_reponse text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare c public.demande_cartes; nxt public.demande_cartes; et jsonb; ok_preuve text; rel text;
begin
  select * into c from public.demande_cartes where id = p_carte for update;
  if c.id is null or not public._moteur_peut(c.demande_id, 'famille') then
    raise exception using message = 'Cette question n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if c.repondue_le is not null then raise exception using message = 'Vous avez déjà répondu.', hint = 'dk_deja'; end if;
  if not c.visible then raise exception using message = 'Répondez d''abord à la question affichée.', hint = 'dk_invalide'; end if;
  -- la proposition de relais (C3) : seule la personne qui a fait la demande donne son accord
  if c.genre = 'relais' and auth.uid() is distinct from (select auteur_id from public.demandes where id = c.demande_id) then
    raise exception using message = 'Seule la personne qui a fait la demande répond à cette proposition.', hint = 'dk_refus', errcode = '42501'; end if;
  p_reponse := btrim(coalesce(p_reponse, ''));
  if cardinality(c.choix) > 0 then
    if not p_reponse = any(c.choix) then raise exception using message = 'Réponse hors des choix proposés.', hint = 'dk_invalide'; end if;
  else
    if p_reponse = '' or char_length(p_reponse) > 500 then raise exception using message = 'Écrivez votre réponse (500 caractères au plus).', hint = 'dk_invalide'; end if;
    perform public._moteur_garde_libre(p_reponse);
  end if;
  update public.demande_cartes set reponse = p_reponse, repondue_le = now(), visible = false where id = c.id;
  if c.genre = 'question' and c.aide_id is not null and c.ref is not null then
    update public.demande_aides set reponses_cibles = reponses_cibles || jsonb_build_object(c.ref, p_reponse) where id = c.aide_id;
  elsif c.genre = 'avis' and c.aide_id is not null then
    update public.demande_aides set avis = case p_reponse when 'Oui' then 'oui' when 'Un peu' then 'un_peu' else 'pas_vraiment' end where id = c.aide_id and avis is null;
  elsif c.genre in ('confirmation','rdv') and c.etape is not null and p_reponse = c.choix[1] then
    select e into et from jsonb_array_elements(public._moteur_etapes(c.aide_id)) e where e->>'id' = c.etape;
    ok_preuve := case when c.genre = 'rdv' and (et->'preuve') ? 'rdv_passe' then 'rdv_passe' when (et->'preuve') ? 'reponse_oui' then 'reponse_oui' end;
    if ok_preuve is not null then
      insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, preuve_ref, par) values (c.aide_id, c.etape, ok_preuve, c.id, auth.uid()) on conflict do nothing;
    end if;
  end if;
  if c.genre = 'relais' then
    if p_reponse = c.choix[1] then
      rel := case when public._moteur_ouvrir_relais(c.aide_id) is not null then 'ouvert' end;
      insert into public.demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille)
      values (c.demande_id, 'relais', 'moteur:relais:accord:' || c.id, left('La famille a donné son accord : relais au pôle ' || coalesce(public._moteur_pole_nom(split_part(c.ref, ':', 2)), '') || ' pour « ' || coalesce((select titre from public.demande_aides where id = c.aide_id), '') || ' »', 200),
              auth.uid(), 'famille', false) on conflict do nothing;
    else
      rel := 'pas_maintenant';
      insert into public.demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille)
      values (c.demande_id, 'relais', 'moteur:relais:refus:' || c.id, left('La famille préfère attendre (« Pas maintenant ») : rien n''est partagé avec le pôle ' || coalesce(public._moteur_pole_nom(split_part(c.ref, ':', 2)), ''), 200),
              auth.uid(), 'famille', false) on conflict do nothing;
      perform public.notifier(array_remove(array[(select referent_id from public.demandes where id = c.demande_id)], null), 'demande.relais',
        coalesce((select numero from public.demandes where id = c.demande_id) || ' · ', '') || 'Relais : la famille préfère attendre',
        null, '/admin#demande/' || (select numero from public.demandes where id = c.demande_id), 'moteur:relais:refus:' || c.id, 1::smallint, false);
    end if;
  end if;
  -- la carte suivante devient visible (une seule à la fois)
  select * into nxt from public.demande_cartes where demande_id = c.demande_id and repondue_le is null and not visible order by ordre, creee_le limit 1;
  if nxt.id is not null then update public.demande_cartes set visible = true where id = nxt.id; end if;
  if c.aide_id is not null then perform public._moteur_recalculer(c.aide_id); end if;
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'relais', rel)) || jsonb_build_object('prochaine_carte', case when nxt.id is null then null else
           jsonb_build_object('id', nxt.id, 'aide_id', nxt.aide_id, 'genre', nxt.genre, 'texte', nxt.texte, 'choix', to_jsonb(nxt.choix)) end);
end $$;

create or replace function public.famille_c_est_fait(p_aide uuid, p_ligne text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; l public.demande_dossier;
begin
  select * into a from public.demande_aides where id = p_aide for update;
  if a.id is null or not public._moteur_peut(a.demande_id, 'famille') then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  select * into l from public.demande_dossier where aide_id = p_aide and ligne_id = p_ligne;
  if l.aide_id is null or not l.demandee or not (l.va = 'S' or l.m_ou_s) or l.etat not in ('attendue','a_refaire') then
    raise exception using message = 'Ce papier ne se coche pas ici.', hint = 'dk_refus', errcode = '42501'; end if;
  update public.demande_dossier set etat = 'faite_famille', raison = null, maj_le = now() where aide_id = p_aide and ligne_id = p_ligne;
  perform public._moteur_lignes_effets(p_aide, p_ligne);
  perform public._moteur_recalculer(p_aide);
  return jsonb_build_object('ok', true, 'pct', (select pct from public.demande_aides where id = p_aide));
end $$;

create or replace function public.donner_avis(p_aide uuid, p_avis text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides;
begin
  select * into a from public.demande_aides where id = p_aide for update;
  if a.id is null or not public._moteur_peut(a.demande_id, 'famille') then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if a.etat <> 'terminee' then raise exception using message = 'L''avis se donne à la fin.', hint = 'dk_invalide'; end if;
  if a.avis is not null then raise exception using message = 'Vous avez déjà donné votre avis. Merci.', hint = 'dk_deja'; end if;
  if p_avis not in ('oui','un_peu','pas_vraiment') then raise exception using message = 'Avis illisible.', hint = 'dk_invalide'; end if;
  update public.demande_aides set avis = p_avis where id = p_aide;
  update public.demande_cartes set reponse = case p_avis when 'oui' then 'Oui' when 'un_peu' then 'Un peu' else 'Pas vraiment' end, repondue_le = now(), visible = false
   where aide_id = p_aide and genre = 'avis' and repondue_le is null;
  return jsonb_build_object('ok', true);
end $$;
-- =================================================================================================== H. Équipe : contrôles communs
-- Verrouille la demande puis relit ; rend l'aide ; refuse si l'appelant ne peut pas répondre (le fil, ou le pôle relais de CETTE aide)
create or replace function public._moteur_aide_pour(p_aide uuid, p_action text default 'repondre') returns public.demande_aides
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; d uuid;
begin
  select demande_id into d from public.demande_aides where id = p_aide;
  if d is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  perform 1 from public.demandes where id = d for update;
  select * into a from public.demande_aides where id = p_aide for update;
  if not public._moteur_peut_aide(p_aide, p_action) then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  return a;
end $$;

-- La prochaine étape, obligatoire : action, à qui, date (≥ aujourd'hui, ramenée au jour ouvré)
create or replace function public._moteur_prochaine(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_le date;
begin
  if p is null or jsonb_typeof(p) <> 'object' or coalesce(btrim(p->>'action'), '') = '' or char_length(p->>'action') > 200
     or coalesce(p->>'qui', '') not in ('vous','nous') or coalesce(p->>'le', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using message = 'La prochaine étape est obligatoire : quoi, à qui (vous ou nous), avant quelle date.', hint = 'dk_invalide'; end if;
  v_le := (p->>'le')::date;
  if v_le < (now() at time zone 'Europe/Paris')::date then raise exception using message = 'La date de la prochaine étape est passée.', hint = 'dk_invalide'; end if;
  perform public._moteur_garde_libre(p->>'action');
  return jsonb_build_object('action', btrim(p->>'action'), 'qui', p->>'qui', 'le', public._moteur_jour_ouvre(v_le));
end $$;

-- Texte final composé par le navigateur : aucun champ, aucun crochet, aucune promesse de pièce, gardes de la production
create or replace function public._moteur_texte_compose(p text) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  p := btrim(coalesce(p, ''));
  if char_length(p) < 2 or char_length(p) > 4000 then raise exception using message = 'Le message est vide ou trop long (4 000 caractères au plus).', hint = 'dk_invalide'; end if;
  if p ~ '[{}]' then raise exception using message = 'Il reste un champ à remplir dans le message ({…}).', hint = 'dk_invalide'; end if;
  if regexp_replace(p, '\[[^\]]*\]\(', '', 'g') ~ '\[[^\]]*\]' then raise exception using message = 'Il reste un crochet […] dans le message.', hint = 'dk_invalide'; end if;
  if public._bo_promet_objet(p) then raise exception using message = 'Le message annonce une pièce jointe : retirez la phrase, ou joignez le papier dans le fil.', hint = 'dk_invalide'; end if;
  if public._coffre_question_interdite(p) then raise exception using message = 'Cette question ne se pose jamais : mot de passe ou code, religion, nationalité.', hint = 'dk_texte_interdit'; end if;
  perform public._moteur_garde_libre(p);
  return p;
end $$;

-- La nuit (21 h – 8 h), pour une aide qui n'est pas rouge : l'acte est rangé et part à 8 h avec ses effets (§ 2.8)
create or replace function public._moteur_differer(a public.demande_aides, p_acte text, p_charge jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare x public.moteur_differes; v_part timestamptz; f record; d public.demandes;
begin
  select * into x from public.moteur_differes where aide_id = a.id for update;
  select * into d from public.demandes where id = a.demande_id;
  if x.id is not null and x.auteur_id <> auth.uid() and d.referent_id is distinct from auth.uid() then
    raise exception using message = 'Une réponse part déjà à 8 h pour cette aide.', hint = 'dk_deja'; end if;
  select * into f from public._moteur_fenetre();
  v_part := (((public._dk_maintenant() at time zone 'Europe/Paris') + case when extract(hour from public._dk_maintenant() at time zone 'Europe/Paris') >= f.debut then interval '1 day' else interval '0' end)::date::timestamp
             + make_interval(hours => f.debut)) at time zone 'Europe/Paris';
  delete from public.moteur_differes where aide_id = a.id;
  insert into public.moteur_differes (aide_id, demande_id, auteur_id, acte, charge, part_le) values (a.id, a.demande_id, auth.uid(), p_acte, p_charge, v_part);
  return jsonb_build_object('programme', true, 'part_le', v_part);
end $$;
create or replace function public._moteur_de_nuit(a public.demande_aides) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select public._bo_nuit(public._dk_maintenant()) and a.niveau_urgence <> 'rouge' and coalesce(current_setting('moteur.a_8h', true), '') <> '1';
$$;

create or replace function public._moteur_poser_prochaine(p_aide uuid, pr jsonb) returns void
language sql security definer set search_path = pg_catalog, public, pg_temp as $$
  update public.demande_aides set prochaine_action = pr->>'action', prochaine_qui = pr->>'qui', prochaine_le = (pr->>'le')::date where id = p_aide;
$$;

-- Demander des lignes (envoi de la liste : la première fois, les autres lignes qui comptent passent « sans objet »)
create or replace function public._moteur_demander_lignes(p_aide uuid, p_lignes text[], p_liste boolean) returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; x text;
begin
  select * into a from public.demande_aides where id = p_aide;
  foreach x in array coalesce(p_lignes, '{}') loop
    if not exists (select 1 from public.demande_dossier where aide_id = p_aide and ligne_id = x) then
      raise exception using message = 'Ce papier n''est pas dans la liste de cette aide.', hint = 'dk_invalide'; end if;
  end loop;
  update public.demande_dossier set demandee = true, dans_liste = dans_liste or a.liste_envoyee_le is null,
         etat = case when etat = 'sans_objet' then 'attendue' else etat end, maj_le = now()
   where aide_id = p_aide and ligne_id = any(coalesce(p_lignes, '{}'));
  if p_liste and a.liste_envoyee_le is null then
    update public.demande_dossier set etat = 'sans_objet', maj_le = now()
     where aide_id = p_aide and compte and not demandee and etat = 'attendue';
    update public.demande_aides set liste_envoyee_le = now() where id = p_aide;
  end if;
end $$;

-- =================================================================================================== I. Équipe : les actes
create or replace function public.envoyer_premier_retour(p_aide uuid, p_texte text, p_cartes text[] default '{}', p_prochaine jsonb default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; f jsonb; c text; pr jsonb; t text; m uuid; o int := 0; cj jsonb;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  f := public._moteur_fiche(a.fiche_cle);
  t := public._moteur_texte_compose(p_texte);
  pr := public._moteur_prochaine(p_prochaine);
  if cardinality(coalesce(p_cartes, '{}')) > 3 or (select count(*) <> count(distinct u) from unnest(coalesce(p_cartes, '{}')) u) then
    raise exception using message = 'Trois cartes au plus, sans doublon.', hint = 'dk_invalide'; end if;
  foreach c in array coalesce(p_cartes, '{}') loop
    if not exists (select 1 from jsonb_array_elements(coalesce(f #> '{premier_retour,cartes}', '[]')) x where x->>'id' = c) then
      raise exception using message = 'Cette carte n''est pas dans la fiche.', hint = 'dk_invalide'; end if;
  end loop;
  if public._moteur_de_nuit(a) then
    return public._moteur_differer(a, 'premier_retour', jsonb_build_object('texte', t, 'cartes', to_jsonb(coalesce(p_cartes, '{}')), 'prochaine', pr));
  end if;
  m := public._moteur_message(a.demande_id, a.id, t, 'message', array['premier_retour']);
  foreach c in array coalesce(p_cartes, '{}') loop
    select x into cj from jsonb_array_elements(f #> '{premier_retour,cartes}') x where x->>'id' = c;
    o := o + 1;
    insert into public.demande_cartes (demande_id, aide_id, message_id, genre, ref, texte, choix, ordre, visible)
    values (a.demande_id, a.id, m, 'question', c, left(cj->>'texte', 400),
            coalesce((select array_agg(z) from jsonb_array_elements_text(case when jsonb_typeof(cj->'choix') = 'array' then cj->'choix' else '[]' end) z), '{}'),
            (select coalesce(max(ordre), 0) + 1 from public.demande_cartes where demande_id = a.demande_id), false);
  end loop;
  update public.demande_cartes set visible = true
   where id = (select id from public.demande_cartes where demande_id = a.demande_id and repondue_le is null and not visible order by ordre, creee_le limit 1)
     and not exists (select 1 from public.demande_cartes where demande_id = a.demande_id and visible and repondue_le is null);
  perform public._moteur_poser_prochaine(a.id, pr);
  perform public._moteur_recalculer(a.id);
  return jsonb_build_object('message_id', m, 'pct', (select pct from public.demande_aides where id = a.id), 'prochaine_le', pr->>'le');
end $$;

-- Vérifie une preuve pour une étape de la variante de l'aide ; rend le type retenu
create or replace function public._moteur_verifier_preuve(a public.demande_aides, p_etape text, p_type text, p_ref uuid, p_ligne text) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare et jsonb; permis text[]; ok boolean := false;
begin
  select e into et from jsonb_array_elements(public._moteur_etapes(a.id)) e where e->>'id' = p_etape;
  if et is null then raise exception using message = 'Cette étape n''est pas dans le chemin de cette aide.', hint = 'dk_invalide'; end if;
  select array_agg(split_part(z, ':', 1)) into permis from jsonb_array_elements_text(coalesce(et->'preuve', '[]')) z;
  if p_type is null or not p_type = any(coalesce(permis, '{}')) or p_type in ('depot', 'cloture') then
    raise exception using message = 'Cette preuve n''est pas permise pour cette étape.', hint = 'dk_invalide'; end if;
  if p_type in ('message', 'appel_joint') and et->>'tranche' <> 'echange' then
    raise exception using message = 'Un message n''est pas une preuve pour cette étape.', hint = 'dk_invalide'; end if;
  ok := case p_type
    when 'piece' then exists (select 1 from public.demande_pieces p where p.id = p_ref and p.demande_id = a.demande_id and (p.aide_id is null or p.aide_id = a.id)
                                and p.chemin is not null and p.fichier_efface_le is null)
    when 'ligne' then (et->'preuve') ? ('ligne:' || p_ligne)
                      and exists (select 1 from public.demande_dossier l where l.aide_id = a.id and l.ligne_id = p_ligne and l.etat in ('recue','faite_famille','notee'))
    when 'reponse_oui' then exists (select 1 from public.demande_cartes c where c.id = p_ref and c.aide_id = a.id and c.genre in ('confirmation','rdv') and c.reponse = c.choix[1])
    when 'rdv_passe' then exists (select 1 from public.demande_cartes c where c.id = p_ref and c.aide_id = a.id and c.genre = 'rdv' and c.reponse = c.choix[1])
    when 'compte_rendu' then exists (select 1 from public.demande_messages m where m.id = p_ref and m.aide_id = a.id and m.genre = 'compte_rendu')
    when 'appel_joint' then exists (select 1 from public.demande_messages m where m.id = p_ref and m.aide_id = a.id and m.genre = 'compte_rendu')
    when 'message' then exists (select 1 from public.demande_messages m where m.id = p_ref and m.demande_id = a.demande_id and m.genre in ('message','compte_rendu')
                                  and not coalesce(m.interne, false) and m.auteur_id is not null and not (m.auteur_id = any(public._famille_demande(a.demande_id) || (select auteur_id from public.demandes where id = a.demande_id))))
    when 'dossier' then not exists (select 1 from public.demande_dossier l where l.aide_id = a.id and l.compte and l.dans_liste and l.etat not in ('recue','faite_famille','notee'))
                        and a.liste_envoyee_le is not null
    else false end;
  if not ok then raise exception using message = 'Cette preuve ne convient pas (elle n''appartient pas à cette aide, ou elle n''est pas encore là).', hint = 'dk_invalide'; end if;
  return p_type;
end $$;

create or replace function public.franchir_etape(p_aide uuid, p_etape text, p_preuve_type text, p_preuve_ref uuid default null, p_ligne text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; ty text;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  ty := public._moteur_verifier_preuve(a, p_etape, p_preuve_type, p_preuve_ref, p_ligne);
  insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, preuve_ref, par) values (a.id, p_etape, ty, p_preuve_ref, auth.uid()) on conflict do nothing;
  perform public._moteur_recalculer(a.id);
  return jsonb_build_object('pct', (select pct from public.demande_aides where id = a.id));
end $$;

create or replace function public._moteur_appliquer_compose(a public.demande_aides, c jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare m uuid; f jsonb := public._moteur_fiche(a.fiche_cle); b text; et text;
begin
  m := public._moteur_message(a.demande_id, a.id, c->>'texte', 'message', (select array_agg(z) from jsonb_array_elements_text(c->'blocs') z));
  if jsonb_array_length(coalesce(c->'lignes', '[]')) > 0 then
    perform public._moteur_demander_lignes(a.id, (select array_agg(z) from jsonb_array_elements_text(c->'lignes') z), true);
  end if;
  for b in select jsonb_array_elements_text(c->'blocs') loop
    select x->>'etape' into et from jsonb_array_elements(f->'blocs') x where x->>'id' = b and x->>'famille' = 'c_est_fait';
    if et is not null then
      perform public._moteur_verifier_preuve(a, et, c #>> '{preuve,type}', nullif(c #>> '{preuve,ref}', '')::uuid, c #>> '{preuve,ligne}');
      insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, preuve_ref, par)
      values (a.id, et, c #>> '{preuve,type}', nullif(c #>> '{preuve,ref}', '')::uuid, auth.uid()) on conflict do nothing;
    end if;
  end loop;
  perform public._moteur_poser_prochaine(a.id, c->'prochaine');
  perform public._moteur_recalculer(a.id);
  return m;
end $$;

create or replace function public.envoyer_message_compose(p_aide uuid, p_blocs text[], p_texte text, p_prochaine jsonb, p_preuve jsonb default null, p_lignes text[] default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; f jsonb; b text; bj jsonb; t text; pr jsonb; ch jsonb; m uuid; manque boolean := false;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  f := public._moteur_fiche(a.fiche_cle);
  if cardinality(coalesce(p_blocs, '{}')) = 0 or cardinality(p_blocs) > 12 or (select count(*) <> count(distinct u) from unnest(p_blocs) u) then
    raise exception using message = 'Choisissez au moins une réponse prête, sans doublon.', hint = 'dk_invalide'; end if;
  foreach b in array p_blocs loop
    select x into bj from jsonb_array_elements(f->'blocs') x where x->>'id' = b;
    if bj is null then raise exception using message = 'Cette réponse prête n''est pas dans la fiche de cette aide.', hint = 'dk_invalide'; end if;
    if bj ? 'attente_relecture' then raise exception using message = 'Cette réponse attend la relecture de l''avocate : elle ne peut pas encore être envoyée.', hint = 'dk_invalide'; end if;
    if bj->>'famille' = 'il_vous_manque' then manque := true; end if;
    if bj->>'famille' = 'c_est_fait' and bj->>'etape' is not null then
      perform public._moteur_verifier_preuve(a, bj->>'etape', p_preuve->>'type', nullif(p_preuve->>'ref', '')::uuid, p_preuve->>'ligne');
    end if;
  end loop;
  if manque and cardinality(coalesce(p_lignes, '{}')) = 0 then raise exception using message = '« Il vous manque » : cochez les papiers demandés.', hint = 'dk_invalide'; end if;
  if cardinality(coalesce(p_lignes, '{}')) > 0 and not exists (select 1 from public.demande_dossier where aide_id = a.id and ligne_id = any(p_lignes)) then
    raise exception using message = 'Ce papier n''est pas dans la liste de cette aide.', hint = 'dk_invalide'; end if;
  t := public._moteur_texte_compose(p_texte);
  pr := public._moteur_prochaine(p_prochaine);
  ch := jsonb_build_object('blocs', to_jsonb(p_blocs), 'texte', t, 'prochaine', pr, 'preuve', p_preuve, 'lignes', to_jsonb(coalesce(p_lignes, '{}')));
  if public._moteur_de_nuit(a) then return public._moteur_differer(a, 'compose', ch); end if;
  m := public._moteur_appliquer_compose(a, ch);
  return jsonb_build_object('message_id', m, 'pct', (select pct from public.demande_aides where id = a.id), 'prochaine_le', pr->>'le');
end $$;

create or replace function public._moteur_appliquer_appel(a public.demande_aides, c jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare m uuid; et text; x text;
begin
  m := public._moteur_message(a.demande_id, a.id, c->>'texte', 'compte_rendu', array['compte_rendu']);
  select e->>'id' into et from jsonb_array_elements(public._moteur_etapes(a.id)) e
   where e->>'tranche' = 'echange' and ((e->'preuve') ? 'compte_rendu' or (e->'preuve') ? 'appel_joint') order by (e->>'palier')::int desc limit 1;
  if et is not null then
    insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, preuve_ref, par) values (a.id, et, 'compte_rendu', m, auth.uid()) on conflict do nothing;
  end if;
  perform public._moteur_demander_lignes(a.id, (select array_agg(z) from jsonb_array_elements_text(coalesce(c->'lignes', '[]')) z), true);
  for x in select jsonb_array_elements_text(coalesce(c->'notees', '[]')) loop
    update public.demande_dossier set etat = 'notee', demandee = true, maj_le = now() where aide_id = a.id and ligne_id = x;
    perform public._moteur_lignes_effets(a.id, x);
  end loop;
  perform public._moteur_lignes_effets(a.id, null);
  perform public._moteur_poser_prochaine(a.id, c->'prochaine');
  perform public._moteur_recalculer(a.id);
  return m;
end $$;

create or replace function public.noter_appel(p_aide uuid, p_joint boolean, p_compte_rendu jsonb default null, p_lignes text[] default null,
                                              p_prochaine jsonb default null, p_notees text[] default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; pr jsonb; t text; m uuid; x text;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  if not coalesce(p_joint, false) then
    m := public._moteur_message(a.demande_id, a.id,
           coalesce(public._moteur_prenom(auth.uid()), 'Votre accompagnante') || ' a essayé de vous appeler aujourd''hui à '
           || public._moteur_heure_mots(now()) || '. Elle vous rappellera ; vous pouvez aussi répondre ici.', 'auto', '{}', false, true);
    return jsonb_build_object('message_id', m, 'pct', a.pct);
  end if;
  if p_compte_rendu is null or coalesce(btrim(p_compte_rendu->>'dit'), '') = '' then
    raise exception using message = 'Le compte rendu a trois lignes : ce qu''on s''est dit, ce que vous faites, ce que nous faisons.', hint = 'dk_invalide'; end if;
  if char_length(p_compte_rendu->>'dit') > 300 or char_length(p_compte_rendu->>'famille') > 300 or char_length(p_compte_rendu->>'nous') > 300 then
    raise exception using message = 'Chaque ligne du compte rendu fait 300 caractères au plus.', hint = 'dk_invalide'; end if;
  t := 'Ce qu''on s''est dit : ' || btrim(p_compte_rendu->>'dit')
       || coalesce(E'\nCe que vous faites : ' || nullif(btrim(p_compte_rendu->>'famille'), ''), '')
       || coalesce(E'\nCe que nous faisons : ' || nullif(btrim(p_compte_rendu->>'nous'), ''), '');
  t := public._moteur_texte_compose(t);
  pr := public._moteur_prochaine(p_prochaine);
  foreach x in array coalesce(p_lignes, '{}') || coalesce(p_notees, '{}') loop
    if not exists (select 1 from public.demande_dossier where aide_id = a.id and ligne_id = x) then
      raise exception using message = 'Ce papier n''est pas dans la liste de cette aide.', hint = 'dk_invalide'; end if;
  end loop;
  foreach x in array coalesce(p_notees, '{}') loop
    if (select va from public.demande_dossier where aide_id = a.id and ligne_id = x) <> 'aucun' then
      raise exception using message = 'Seul un renseignement « sans papier » se note à l''appel.', hint = 'dk_invalide'; end if;
  end loop;
  if public._moteur_de_nuit(a) then
    return public._moteur_differer(a, 'compte_rendu', jsonb_build_object('texte', t, 'prochaine', pr, 'lignes', to_jsonb(coalesce(p_lignes, '{}')), 'notees', to_jsonb(coalesce(p_notees, '{}'))));
  end if;
  m := public._moteur_appliquer_appel(a, jsonb_build_object('texte', t, 'prochaine', pr, 'lignes', to_jsonb(coalesce(p_lignes, '{}')), 'notees', to_jsonb(coalesce(p_notees, '{}'))));
  return jsonb_build_object('message_id', m, 'pct', (select pct from public.demande_aides where id = a.id));
end $$;

create or replace function public.noter_ligne(p_aide uuid, p_ligne text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; l public.demande_dossier;
begin
  a := public._moteur_aide_pour(p_aide);
  select * into l from public.demande_dossier where aide_id = a.id and ligne_id = p_ligne;
  if l.aide_id is null or l.va <> 'aucun' or not l.demandee or l.etat not in ('attendue','a_refaire') then
    raise exception using message = 'Seul un renseignement « sans papier », demandé, se note ici.', hint = 'dk_invalide'; end if;
  update public.demande_dossier set etat = 'notee', maj_le = now() where aide_id = a.id and ligne_id = p_ligne;
  insert into public.demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille)
  values (a.demande_id, 'demarche', 'ligne:' || a.id || ':' || p_ligne, 'Vu avec la personne : ' || left(l.nom, 150), auth.uid(), 'equipe', false) on conflict do nothing;
  perform public._moteur_lignes_effets(a.id, p_ligne);
  perform public._moteur_recalculer(a.id);
  return jsonb_build_object('pct', (select pct from public.demande_aides where id = a.id));
end $$;

create or replace function public.accuser_reception(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare m uuid;
begin
  perform 1 from public.demandes where id = p_demande for update;
  if not (public._moteur_peut(p_demande, 'repondre') or public._moteur_niveau(p_demande) = 'equipe') then
    raise exception using message = 'Cette demande n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  m := public._moteur_message(p_demande, null, 'Bien reçu. Une personne du pôle regarde votre demande et revient vers vous.', 'accuse', '{}', false, true);
  return jsonb_build_object('message_id', m);
end $$;

create or replace function public.envoyer_carte(p_aide uuid, p_genre text, p_texte text, p_etape text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; v uuid := gen_random_uuid(); t text;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  if p_genre not in ('confirmation','rdv') then raise exception using message = 'Carte de confirmation ou de rendez-vous seulement.', hint = 'dk_invalide'; end if;
  t := btrim(coalesce(p_texte, ''));
  if t = '' or char_length(t) > 400 then raise exception using message = 'La question de la carte fait 400 caractères au plus.', hint = 'dk_invalide'; end if;
  perform public._moteur_texte_compose(t);
  if p_etape is not null and not exists (select 1 from jsonb_array_elements(public._moteur_etapes(a.id)) e where e->>'id' = p_etape
                                            and ((e->'preuve') ? 'reponse_oui' or (p_genre = 'rdv' and (e->'preuve') ? 'rdv_passe'))) then
    raise exception using message = 'Cette étape ne se prouve pas par une réponse de la famille.', hint = 'dk_invalide'; end if;
  insert into public.demande_cartes (id, demande_id, aide_id, genre, ref, etape, texte, choix, ordre, visible)
  values (v, a.demande_id, a.id, p_genre, null, p_etape, t, case when p_genre = 'rdv' then array['Oui, c''est fait','Pas encore'] else array['Oui','Pas encore'] end,
          (select coalesce(max(ordre), 0) + 1 from public.demande_cartes where demande_id = a.demande_id),
          not exists (select 1 from public.demande_cartes where demande_id = a.demande_id and visible and repondue_le is null));
  return jsonb_build_object('carte_id', v);
end $$;

create or replace function public.piece_a_refaire(p_aide uuid, p_ligne text, p_raison text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; l public.demande_dossier; r jsonb;
begin
  a := public._moteur_aide_pour(p_aide);
  if p_raison not in ('illisible','coupee','trop_ancienne','pas_le_bon') then raise exception using message = 'Raison illisible.', hint = 'dk_invalide'; end if;
  select * into l from public.demande_dossier where aide_id = a.id and ligne_id = p_ligne;
  if l.aide_id is null or l.etat not in ('recue','faite_famille') then raise exception using message = 'Ce papier n''est pas reçu.', hint = 'dk_invalide'; end if;
  update public.demande_dossier set etat = 'a_refaire', raison = p_raison, maj_le = now() where aide_id = a.id and ligne_id = p_ligne;
  -- les étapes que ce papier prouvait ne sont plus acquises (dossier complet s'il compte ; étape prouvée par cette ligne)
  delete from public.demande_aide_etapes s where s.aide_id = a.id
     and ((s.preuve_type = 'dossier' and l.compte)
          or (s.preuve_type = 'ligne' and exists (select 1 from jsonb_array_elements(public._moteur_etapes(a.id)) e where e->>'id' = s.etape_id
                and ((e->'preuve') ? ('ligne:' || p_ligne)
                     or exists (select 1 from jsonb_array_elements(public._moteur_fiche(a.fiche_cle)->'dossier') x where x->>'id' = p_ligne and x->>'preuve_de' = s.etape_id)))));
  perform set_config('moteur.recul', 'a_refaire', true);
  perform public._moteur_recalculer(a.id);
  perform set_config('moteur.recul', '', true);
  select jsonb_build_object('pct', pct, 'pct_phrase', pct_phrase) into r from public.demande_aides where id = a.id;
  perform public._moteur_message(a.demande_id, a.id, r->>'pct_phrase', 'auto', '{}', true, true);
  return r;
end $$;

create or replace function public.ranger_piece(p_piece uuid, p_aide uuid, p_ligne text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; p public.demande_pieces; l public.demande_dossier;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  select * into p from public.demande_pieces where id = p_piece for update;
  if p.id is null or p.demande_id <> a.demande_id or p.ligne_id is not null or p.chemin is null then
    raise exception using message = 'Cette pièce ne peut pas être rangée ici.', hint = 'dk_refus', errcode = '42501'; end if;
  -- le chemin d'une pièce du moteur est toujours opaque (contrôlé au dépôt) : rien à déplacer ; sinon, on refuse
  if p.chemin !~ ('^demandes/' || p.demande_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,5})?$') then
    raise exception using message = 'Cette pièce ne peut pas être rangée : renvoyez la photo depuis la ligne.', hint = 'dk_refus', errcode = '42501'; end if;
  if p.confidentiel and not public.coffre_acces(a.demande_id) then
    raise exception using message = 'Il faut le droit au coffre (engagement signé) pour ranger cette pièce.', hint = 'dk_refus', errcode = '42501'; end if;
  select * into l from public.demande_dossier where aide_id = a.id and ligne_id = p_ligne;
  if l.aide_id is null or not l.demandee or (l.va <> 'M' and not l.m_ou_s) or (l.nature in ('identite','rib') and not l.exige) then
    raise exception using message = 'Ce papier ne va pas sur cette ligne.', hint = 'dk_refus', errcode = '42501'; end if;
  update public.demande_pieces set aide_id = a.id, ligne_id = p_ligne, confidentiel = true, nature = public._moteur_nature_piece(l.nature),
         nom_fichier = case when l.nature = 'identite' then 'Pièce d''identité' || coalesce('.' || substring(chemin from '\.([a-z0-9]{1,5})$'), '') else nom_fichier end,
         libelle = case when l.nature = 'identite' then 'Pièce d''identité' else libelle end
   where id = p.id;
  update public.demande_pieces set remplacee = true where aide_id = a.id and ligne_id = p_ligne and id <> p.id;
  update public.demande_dossier set etat = 'recue', piece_id = p.id, raison = null, maj_le = now() where aide_id = a.id and ligne_id = p_ligne;
  perform public._moteur_lignes_effets(a.id, p_ligne);
  perform public._moteur_recalculer(a.id);
  return jsonb_build_object('pct', (select pct from public.demande_aides where id = a.id));
end $$;

create or replace function public.changer_variante(p_aide uuid, p_variante text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; r jsonb;
begin
  a := public._moteur_aide_pour(p_aide);
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est terminée.', hint = 'dk_refus', errcode = '42501'; end if;
  if not exists (select 1 from jsonb_array_elements(public._moteur_fiche(a.fiche_cle)->'variantes') v where v->>'id' = p_variante) or p_variante = a.variante then
    raise exception using message = 'Ce chemin n''existe pas pour cette aide.', hint = 'dk_invalide'; end if;
  update public.demande_aides set variante = p_variante where id = a.id;
  perform set_config('moteur.recul', 'variante', true);
  perform public._moteur_recalculer(a.id);
  perform set_config('moteur.recul', '', true);
  select jsonb_build_object('pct', pct, 'pct_phrase', pct_phrase) into r from public.demande_aides where id = a.id;
  perform public._moteur_message(a.demande_id, a.id, r->>'pct_phrase', 'auto', '{}', true, true);
  return r;
end $$;

create or replace function public.ajouter_aide(p_demande uuid, p_tuile text, p_choix_tri int default null, p_depuis_aide uuid default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare d public.demandes; t jsonb; ch jsonb; v_fiche text; v_titre text; v_var text; f jsonb; svc public.services; dep public.demande_aides; pm jsonb;
        v_aide uuid; niv text; entree text; pal_entree int; pal_dep int; e jsonb; q jsonb; o int; rel text;
begin
  select * into d from public.demandes where id = p_demande for update;
  if d.id is null or not public._moteur_peut(p_demande, 'repondre') then raise exception using message = 'Cette demande n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if p_depuis_aide is not null then
    select * into dep from public.demande_aides where id = p_depuis_aide and demande_id = p_demande for update;
    if dep.id is null or dep.etat = 'terminee' then raise exception using message = 'L''aide de départ n''est pas ouverte.', hint = 'dk_invalide'; end if;
    select x into pm from jsonb_array_elements(coalesce(public._moteur_fiche(dep.fiche_cle)->'passage_main', '[]')) x
     where x #>> '{vers,entree}' is not null and x #>> '{vers,fiche}' is not null limit 1;
    if pm is null then raise exception using message = 'Cette aide ne passe la main à aucune autre fiche avec une étape d''entrée.', hint = 'dk_invalide'; end if;
    v_fiche := pm #>> '{vers,fiche}'; t := jsonb_build_object('id', dep.tuile_id, 'titre', dep.titre);
    select * into svc from public.services where id = d.service_id;
  else
    t := public._moteur_tuile(p_tuile);
    if t is null or t ? 'circuit' or t ? 'orientation' then raise exception using message = 'Cette aide ne s''ajoute pas ici.', hint = 'dk_invalide'; end if;
    if t ? 'tri' then
      if p_choix_tri is null or p_choix_tri < 0 or p_choix_tri >= jsonb_array_length(t #> '{tri,choix}') then
        raise exception using message = 'Choisissez une réponse au tri.', hint = 'dk_invalide'; end if;
      ch := t #> array['tri', 'choix', p_choix_tri::text];
      v_fiche := ch->>'fiche'; v_titre := ch->>'titre_min'; v_var := ch->>'variante';
    else v_fiche := t->>'fiche'; v_titre := t->>'titre_min'; end if;
    select * into svc from public.services where id = t->>'service';
    -- B4 : jamais une aide de santé dans un fil ordinaire, ni une aide ordinaire dans une demande de santé (MD8, MD37)
    if coalesce(svc.confidentiel, false) <> coalesce(d.sante, false) then
      raise exception using message = case when coalesce(d.sante, false) then 'Une demande de santé ne reçoit que des aides de santé.'
                                           else 'Une aide de santé a toujours sa propre demande, confidentielle : la famille la dépose elle-même.' end, hint = 'dk_refus', errcode = '42501';
    end if;
    if not public.carte_valide(d.auteur_id) and not coalesce((t->>'sans_carte')::boolean, false) then
      raise exception using message = 'Cette aide demande la carte de membre de la famille.', hint = 'dk_carte', errcode = '42501'; end if;
  end if;
  f := public._moteur_fiche(v_fiche);
  if f is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  niv := coalesce(f #>> '{urgence,defaut}', 'vert');
  if coalesce(t->>'urgence', '') = 'rouge' then niv := 'rouge'; end if;
  begin
    v_aide := public._moteur_creer_aide(p_demande, t, v_fiche, v_var, v_titre, false, '{}', niv, auth.uid(), p_depuis_aide);
  exception when unique_violation then
    raise exception using message = 'Cette aide est déjà ouverte dans ce fil.', hint = 'dk_deja';
  end;
  if p_depuis_aide is not null then
    -- passage J1 ou L4 → J2 : étapes faites jusqu'à l'entrée (preuve « reprise »). Une barre PAR AIDE : le passage n'est jamais refusé
    -- pour cause de barre ; la barre de l'aide de départ est figée (notre part sur cette aide), la suivante a la sienne (correction P).
    entree := pm #>> '{vers,entree}';
    select (x->>'palier')::int into pal_entree from jsonb_array_elements(public._moteur_etapes(v_aide)) x where x->>'id' = entree;
    if pal_entree is null then raise exception using message = 'L''étape d''entrée n''existe pas dans la fiche suivante.', hint = 'dk_invalide'; end if;
    for e in select x from jsonb_array_elements(public._moteur_etapes(v_aide)) x where (x->>'palier')::int <= pal_entree loop
      insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, preuve_ref, par) values (v_aide, e->>'id', 'reprise', dep.id, auth.uid()) on conflict do nothing;
    end loop;
    -- la liste des papiers n'est réputée envoyée que si l'entrée est au-delà de l'étape Dossier (J1 → J2 « Dossier prêt ») ; L4 → J2
    -- « Situation comprise » laisse la tranche Dossier à faire (sinon la barre de J2 compterait un dossier qui n'existe pas)
    update public.demande_aides set etat = 'en_cours', premiere_reponse_le = coalesce(dep.premiere_reponse_le, now()),
           liste_envoyee_le = case when exists (select 1 from jsonb_array_elements(public._moteur_etapes(v_aide)) x
                                                 where x->>'tranche' = 'dossier' and (x->>'palier')::int <= pal_entree) then now() end,
           niveau_urgence = case when dep.niveau_urgence = 'rouge' or niveau_urgence = 'rouge' then 'rouge' else niveau_urgence end,
           objectif_reponse_le = least(objectif_reponse_le, dep.objectif_reponse_le), prochaine_action = dep.prochaine_action, prochaine_qui = dep.prochaine_qui, prochaine_le = dep.prochaine_le
     where id = v_aide;
    update public.demande_aides set etat = 'terminee', issue = 'suite', terminee_le = now() where id = dep.id;
    perform public._moteur_recalculer(dep.id);
    if pm ? 'message' then perform public._moteur_message(p_demande, v_aide, pm->>'message', 'auto', '{}', false, true); end if;
  else
    -- la famille reçoit les questions de la fiche, en cartes (une visible à la fois)
    for q in select x from jsonb_array_elements(coalesce(f #> '{depot,questions}', '[]')) x where not x ? 'si' loop
      insert into public.demande_cartes (demande_id, aide_id, genre, ref, texte, choix, ordre, visible)
      values (p_demande, v_aide, 'question', 'depot:' || (q->>'id'), left(replace(q->>'texte', '{date}', '…'), 400),
              coalesce((select array_agg(z) from jsonb_array_elements_text(case when jsonb_typeof(q->'choix') = 'array' then q->'choix' else '[]' end) z where z !~ '\{'), '{}'),
              (select coalesce(max(ordre), 0) + 1 from public.demande_cartes where demande_id = p_demande),
              not exists (select 1 from public.demande_cartes where demande_id = p_demande and visible and repondue_le is null));
    end loop;
    perform public._moteur_message(p_demande, v_aide, public._moteur_message_recue(v_aide), 'auto', '{}', true, true);
  end if;
  perform public._moteur_recalculer(v_aide);
  -- une aide d'un autre pôle que le fil, ajoutée par l'équipe : PROPOSITION à la famille (C3) ; sauf passage de main vers le pôle à qui
  -- la famille a déjà donné son accord pour l'aide de départ (relais ouvert sur l'aide de départ, même pôle) : relais tout de suite
  if (select pole_id from public.demande_aides where id = v_aide) is distinct from d.pole_id and not coalesce(d.sante, false) then
    if p_depuis_aide is not null and exists (select 1 from public.accompagnement r where r.aide_id = p_depuis_aide and r.type = 'relais'
                                               and r.pole_relais = (select pole_id from public.demande_aides where id = v_aide)) then
      rel := case when public._moteur_ouvrir_relais(v_aide) is not null then 'ouvert' end;
    else
      rel := case when public._moteur_proposer_relais(v_aide) is not null then 'propose' end;
    end if;
  end if;
  return (select jsonb_build_object('aide_id', id, 'niveau_urgence', niveau_urgence, 'objectif_mots', objectif_mots, 'pct', pct, 'relais', rel) from public.demande_aides where id = v_aide);
end $$;

create or replace function public.regler_urgence(p_aide uuid, p_niveau text, p_raison text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; rang_old int; rang_new int; o record;
begin
  a := public._moteur_aide_pour(p_aide);
  if p_niveau not in ('rouge','orange','vert') then raise exception using message = 'Niveau illisible.', hint = 'dk_invalide'; end if;
  if coalesce(btrim(p_raison), '') = '' or char_length(p_raison) > 200 then raise exception using message = 'Donnez la raison (200 caractères au plus).', hint = 'dk_invalide'; end if;
  perform public._moteur_garde_libre(p_raison);
  rang_old := case a.niveau_urgence when 'rouge' then 3 when 'orange' then 2 else 1 end;
  rang_new := case p_niveau when 'rouge' then 3 when 'orange' then 2 else 1 end;
  if rang_new < rang_old and not public._moteur_peut(a.demande_id, 'descendre') then
    raise exception using message = 'Seule la direction du pôle descend une urgence.', hint = 'dk_refus', errcode = '42501'; end if;
  if rang_new > rang_old and a.premiere_reponse_le is null then
    select * into o from public._moteur_objectif(public._dk_maintenant(), p_niveau);
    update public.demande_aides set niveau_urgence = p_niveau, objectif_reponse_le = least(objectif_reponse_le, o.le),
           objectif_mots = case when o.le < objectif_reponse_le then left(o.mots, 80) else objectif_mots end where id = a.id;
  else
    update public.demande_aides set niveau_urgence = p_niveau where id = a.id;   -- la promesse ne repart jamais à zéro
  end if;
  insert into public.demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille)
  values (a.demande_id, 'etat', 'urgence:' || a.id || ':' || gen_random_uuid(),
          left('Urgence ' || a.niveau_urgence || ' → ' || p_niveau || ' : ' || btrim(p_raison), 200), auth.uid(), 'equipe', false);
  perform public._moteur_recalculer(a.id);
  return (select jsonb_build_object('niveau_urgence', niveau_urgence, 'objectif_le', objectif_reponse_le) from public.demande_aides where id = a.id);
end $$;

create or replace function public.annuler_differe(p_aide uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare x public.moteur_differes; a public.demande_aides;
begin
  a := public._moteur_aide_pour(p_aide);
  select * into x from public.moteur_differes where aide_id = a.id for update;
  if x.id is null then raise exception using message = 'Aucune réponse programmée pour cette aide.', hint = 'dk_invalide'; end if;
  if x.auteur_id <> auth.uid() and (select referent_id from public.demandes where id = a.demande_id) is distinct from auth.uid() then
    raise exception using message = 'Seule la personne qui l''a écrite, ou l''accompagnante, l''annule.', hint = 'dk_refus', errcode = '42501'; end if;
  delete from public.moteur_differes where id = x.id;
  return jsonb_build_object('ok', true);
end $$;

-- Le message de fin (C1) : composé ici seulement, pour cloturer_aide ET apercu_cloture (même chemin de code). Le texte de la fiche pour
-- CETTE issue, sinon le texte commun de la même issue (MIN), jamais celui d'une autre issue ; champs : {phrase} {prenom} {aide} ;
-- s'il reste une accolade ou s'il n'y a aucun texte : refus clair, jamais de repli sur la phrase seule. N'écrit rien.
create or replace function public._moteur_texte_fin(a public.demande_aides, p_issue text, p_phrase text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare ph text; g text; src text := 'fiche'; t text; pr text;
begin
  if a.etat = 'terminee' then raise exception using message = 'Cette aide est déjà terminée.', hint = 'dk_deja'; end if;
  if p_issue is null or p_issue not in ('reglee','confiee','plus_besoin','pas_abouti') then
    raise exception using message = 'Choisissez comment l''aide se termine.', hint = 'dk_invalide'; end if;
  ph := btrim(coalesce(p_phrase, ''));
  if ph = '' or char_length(ph) > 300 then raise exception using message = 'Écrivez la phrase de fin (300 caractères au plus).', hint = 'dk_invalide'; end if;
  ph := public._moteur_texte_compose(ph);
  g := public._moteur_fiche(a.fiche_cle) #>> array['cloture', 'messages', p_issue];
  if a.fiche_cle = 'MIN' then src := 'commun'; end if;   -- MIN est le texte commun
  if g is null then g := public._moteur_fiche('MIN') #>> array['cloture', 'messages', p_issue]; src := 'commun'; end if;
  if g is null then
    raise exception using message = 'Le message de fin de cette aide n''est pas prêt (aucun texte pour cette issue). La clôture n''est pas faite : prévenez l''équipe technique.', hint = 'dk_invalide';
  end if;
  pr := (select nullif(btrim(prenom), '') from public.profils where id = (select auteur_id from public.demandes where id = a.demande_id));
  if pr is null then g := regexp_replace(g, '\s*\{prenom\}', '', 'g'); end if;
  t := public._moteur_remplir(g, jsonb_build_object('phrase', rtrim(ph, '.'), 'aide', a.titre, 'prenom', pr));
  if t is null or t ~ '[{}]' then
    raise exception using message = 'Le message de fin de cette aide n''est pas prêt (un champ reste à remplir : ' || coalesce(substring(t from '\{[^}]*\}'), '?') || '). La clôture n''est pas faite : prévenez l''équipe technique.', hint = 'dk_invalide';
  end if;
  return jsonb_build_object('texte', t, 'source', src);
end $$;

-- L'aperçu de la feuille « Terminer » : mêmes droits, mêmes contrôles, même composition que cloturer_aide, sans rien écrire (C1)
create or replace function public.apercu_cloture(p_aide uuid, p_issue text, p_phrase text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides;
begin
  select * into a from public.demande_aides where id = p_aide;
  if a.id is null or not public._moteur_peut_aide(p_aide, 'clore') then
    raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  return public._moteur_texte_fin(a, p_issue, p_phrase);
end $$;

create or replace function public.cloturer_aide(p_aide uuid, p_issue text, p_phrase text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.demande_aides; t text; ph text;
begin
  a := public._moteur_aide_pour(p_aide, 'clore');
  t := public._moteur_texte_fin(a, p_issue, p_phrase)->>'texte';   -- refuse ici, avant toute écriture
  ph := public._moteur_texte_compose(btrim(p_phrase));
  delete from public.moteur_differes where aide_id = a.id;
  if p_issue in ('reglee','confiee') then
    insert into public.demande_aide_etapes (aide_id, etape_id, preuve_type, par)
    select a.id, e->>'id', 'cloture', auth.uid() from jsonb_array_elements(public._moteur_etapes(a.id)) e where e->>'tranche' = 'terminee' or e->>'id' = 'terminee'
    on conflict do nothing;
  end if;
  perform public._moteur_message(a.demande_id, a.id, t, 'fin', '{}', false, true);
  update public.demande_aides set etat = 'terminee', issue = p_issue, phrase_fin = ph, terminee_le = now(), prochaine_action = null, prochaine_qui = null, prochaine_le = null
   where id = a.id;
  update public.demande_cartes set visible = false where aide_id = a.id and repondue_le is null and genre <> 'avis';
  insert into public.demande_cartes (demande_id, aide_id, genre, ref, texte, choix, ordre, visible)
  values (a.demande_id, a.id, 'avis', 'avis', 'Ça vous a aidé ?', array['Oui','Un peu','Pas vraiment'],
          (select coalesce(max(ordre), 0) + 1 from public.demande_cartes where demande_id = a.demande_id),
          not exists (select 1 from public.demande_cartes where demande_id = a.demande_id and visible and repondue_le is null));
  perform public._moteur_recalculer(a.id);
  return jsonb_build_object('pct', (select pct from public.demande_aides where id = a.id), 'demande_statut', (select statut from public.demandes where id = a.demande_id),
                            'texte', t);
end $$;

-- Q6 (décision du président) : la présidence ouvre une demande de santé, avec l'accord santé, et la famille le voit
create or replace function public.ouvrir_demande_sante(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare d public.demandes; v timestamptz := now();
begin
  select * into d from public.demandes where id = p_demande for update;
  if d.id is null or d.moteur <> 2 or not coalesce(d.sante, false) or not public.est_presidence() then
    raise exception using message = 'Cette demande n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if d.accord_sante_le is null then raise exception using message = 'Cette demande attend l''accord santé de la famille.', hint = 'dk_refus', errcode = '42501'; end if;
  insert into public.demande_ouvertures (demande_id, profil_id, le) values (p_demande, auth.uid(), v) on conflict (demande_id, profil_id) do nothing;
  insert into public.demande_journal (demande_id, type, cle, resume, acteur_id, acteur, visible_famille)
  values (p_demande, 'etat', 'presidence:' || auth.uid() || ':' || gen_random_uuid(),
          'La présidence a ouvert votre demande le ' || public._moteur_jour_mots(v) || ' à ' || public._moteur_heure_mots(v) || '.', auth.uid(), 'equipe', true);
  return jsonb_build_object('ok', true, 'ouverte_le', (select le from public.demande_ouvertures where demande_id = p_demande and profil_id = auth.uid()));
end $$;
CREATE OR REPLACE FUNCTION public._demandes_controle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fin date; st statut_carte; num text; rep jsonb;
begin
  if tg_op <> 'INSERT' or auth.uid() is null then return new; end if;
  if not a_signe_charte() then
    raise exception 'La demande n’est pas partie : la charte n’est pas encore signée. Signez-la depuis votre espace, ou appelez-nous.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  -- carte_renouvellement : « Adhésion & carte » reste ouvert sans carte valable (c'est justement pour l'activer ou la renouveler)
  -- (moteur M1) le moteur contrôle la carte aide par aide, d'après le catalogue ; un décès s'ouvre sans carte (décision 2)
  if not porte_la_carte() and not (new.pour_personne_id is null and _service_ouvert_sans_carte(new.service_id))
     and new.moteur is distinct from 2 and not (new.service_id = 'sante' and lower(btrim(coalesce(new.motif, ''))) = 'deuil') then
    select carte_valide_jusquau, statut into fin, st from profils where id = auth.uid();
    raise exception '%', case
        when st = 'suspendue' then 'La demande n’est pas partie : votre carte est suspendue. Le service « Adhésion & carte » reste ouvert pour en parler avec la trésorerie.'
        when fin is not null and fin < (now() at time zone 'Europe/Paris')::date
        then 'La demande n’est pas partie : votre carte a expiré le ' || to_char(fin, 'DD/MM/YYYY') || '. Les demandes s’ouvrent avec une carte valable. Renouvelez-la depuis Mes paiements, ou demandez à être rappelé : le service « Adhésion & carte » reste ouvert.'
        else 'La demande n’est pas partie : votre carte de membre n’est pas encore active. Les demandes s’ouvrent avec une carte valable. Activez-la depuis Mes paiements, ou demandez à être rappelé : le service « Adhésion & carte » reste ouvert.' end
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if new.pour_personne_id is not null and not (est_referent_de(new.pour_personne_id) or gere_personne(new.pour_personne_id)) then
    raise exception 'La demande n’est pas partie : vous ne suivez pas encore cette personne dans votre famille. Faites la demande « pour moi » et précisez pour qui, ou demandez à être ajouté à son suivi.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if new.pour_personne_id is not null and exists (select 1 from services s where s.id = new.service_id and coalesce(s.confidentiel, false))
     and lower(btrim(coalesce(new.motif, ''))) <> 'deuil'
     and exists (select 1 from personnes x where x.id = new.pour_personne_id and x.profil_id is not null and x.profil_id <> auth.uid())
     and not gere_personne(new.pour_personne_id)
     and not exists (select 1 from suivi_referents r where r.personne_id = new.pour_personne_id and r.profil_id = auth.uid() and r.sante_partagee) then
    raise exception 'La demande n’est pas partie : pour une demande de santé, la personne doit d’abord accepter que vous suiviez aussi sa santé (Moi › Une personne m’aide). Vous pouvez faire la demande « pour moi » et l’appeler ensemble.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  rep := case when jsonb_typeof(new.reponses) = 'object' then new.reponses - 'pour_qui' - 'accord_personne' - 'annonce' else new.reponses end;
  if exists (select 1 from services s where s.id = new.service_id and coalesce(s.confidentiel, false))
     and new.accord_sante_le is null
     and lower(btrim(coalesce(new.motif, ''))) <> 'deuil'
     and exists (select 1 from guides g where g.service_id = new.service_id and g.accord is not null
                    and (new.motif is null or g.motif = new.motif))
     and (case when jsonb_typeof(rep) = 'object'
               then exists (select 1 from jsonb_each(rep) e
                             where e.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb, 'false'::jsonb))
               else rep is not null and rep not in ('null'::jsonb, '[]'::jsonb) end) then
    raise exception 'La demande n’est pas partie : cochez d’abord la case d’accord (les personnes du pôle Solidarité qui suivent votre demande liront vos réponses).'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  -- Pas de demande en double (même besoin, même personne, encore ouverte), pas de rafale. Un deuil n'est jamais bloqué.
  if not est_equipe_bo() and lower(btrim(coalesce(new.motif, ''))) <> 'deuil' then
    select d.numero into num from demandes d
     where d.auteur_id = auth.uid() and d.service_id = new.service_id
       and coalesce(d.motif, '') = coalesce(new.motif, '')
       and d.pour_personne_id is not distinct from new.pour_personne_id
       and d.statut not in ('resolue','close') and d.created_at > now() - interval '30 days'
     order by d.created_at desc limit 1;
    if found then
      raise exception 'Vous avez déjà une demande en cours pour cela (dossier %). Écrivez-y depuis « Mes demandes » : la même équipe vous répond.', coalesce(num, 'en cours')
        using errcode = '42501', hint = 'dk_demande_refusee';
    end if;
    if (select count(*) from demandes where auteur_id = auth.uid() and created_at > now() - interval '24 hours') >= 10 then
      raise exception 'Vous avez déjà envoyé 10 demandes aujourd’hui. Pour une urgence, appelez la maison.'
        using errcode = '42501', hint = 'dk_demande_refusee';
    end if;
  end if;
  -- Un deuil est urgent d'office
  if lower(btrim(coalesce(new.motif, ''))) = 'deuil' and new.service_id = 'sante' then new.urgente := true; end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public._initialiser_parcours(d uuid, p_depart timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x demandes; v_cle text;
begin
  if exists (select 1 from public.demandes z where z.id = d and z.moteur = 2) then return; end if;   -- (moteur M1, B2) le moteur a son propre suivi
  select * into x from demandes where id = d;
  if x.id is null or exists (select 1 from demande_parcours where demande_id = d) then return; end if;
  v_cle := _parcours_de_demande(d);
  insert into demande_parcours (demande_id, parcours_cle, etape_ordre, attendu_de, echeance_le)
  values (d, v_cle, 1, coalesce((select attendu_de from parcours_etapes where parcours_cle = v_cle and ordre = 1), 'equipe'),
          _echeance_etape(v_cle, 1::smallint, x.urgente, coalesce(p_depart, x.created_at, now())))
  on conflict (demande_id) do nothing;
end $function$;

CREATE OR REPLACE FUNCTION public.relancer_dossiers()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n_init int := 0; n_eq int := 0; n_fam int := 0; n_int int := 0; n_rev int := 0; n_vide int := 0; dest uuid[]; v_delai interval;
        v_depart timestamptz; v_pole text; v_cycle text; v_titre text; v_h int; v_jour text := to_char(now() at time zone 'Europe/Paris', 'YYYYMMDD');
begin
  begin
    select nullif(btrim(valeur), '')::timestamptz into v_depart from reglages where cle = 'relances_depart';
  exception when others then v_depart := null;
  end;
  if v_depart is null then return jsonb_build_object('actif', false); end if;
  begin perform _expirer_a_trier(); exception when others then raise log '_expirer_a_trier : %', sqlerrm; end;

  -- 1. toute demande ouverte a une échéance
  for r in select x.id from demandes x where x.statut not in ('resolue','close') and x.moteur = 1   -- (moteur M1, B2)
             and not exists (select 1 from demande_parcours dp where dp.demande_id = x.id) loop
    perform _initialiser_parcours(r.id); n_init := n_init + 1;
  end loop;

  -- 2. pôle sans personne pour répondre : UNE alerte par jour et par pôle, au bureau qui peut nommer ou réorienter
  for r in select x.pole_id, count(*) as n, min(x.created_at) as plus_ancien,
                  (array_agg(x.numero order by x.created_at))[1] as numero, bool_or(coalesce(x.urgente, false)) as urgente
             from demandes x where x.statut not in ('resolue','close') and x.referent_id is null and not _pole_a_une_equipe(x.pole_id)
            group by x.pole_id loop
    perform notifier(_alerte_bureau(), 'dossier.pole_vide',
      'Pôle ' || coalesce((select nom from poles where id = r.pole_id), r.pole_id) || ' : personne pour répondre à '
        || case when r.n > 1 then r.n || ' demandes' else coalesce(r.numero, '1 demande') end
        || ' (' || greatest(0, extract(day from now() - r.plus_ancien)::int) || ' j)' || case when r.urgente then ' · URGENT' else '' end,
      'Nommez une personne dans Équipe, ou réorientez la demande vers un pôle qui peut répondre.', '/admin#equipe',
      'pole-vide:' || r.pole_id || ':' || v_jour, (case when r.urgente then 2 else 1 end)::smallint, false);
    n_vide := n_vide + 1;
  end loop;

  -- 3. dossiers en retard (échéance effective : jamais avant « départ + délai de l'étape ») ; pôles vides exclus (alerte ci-dessus)
  for r in select dp.*, x.pole_id, x.referent_id, x.sante, x.urgente, x.objet, x.numero, x.motif, x.created_at as recue_le
             from demande_parcours dp join demandes x on x.id = dp.demande_id
            where x.statut not in ('resolue','close') and dp.echeance_le is not null and x.moteur = 1   -- (moteur M1, MD48)
              and greatest(dp.echeance_le, v_depart + _delai_etape(dp.parcours_cle, dp.etape_ordre, x.urgente)) < now()
              and (x.referent_id is not null or _pole_a_une_equipe(x.pole_id))
              -- (demandes_defauts) une demande dont le plan d'accompagnement a une prochaine tâche datée à venir suit ce plan
              -- (prochaine_chose, Ma journée) : l'ancien parcours ne la relance plus « en retard » (fausse relance du 31/12 pour un appel le 12/01)
              and not exists (select 1 from accompagnement a where a.demande_id = x.id and a.etat = 'a_faire' and a.echeance >= now()) loop
    v_delai := _delai_etape(r.parcours_cle, r.etape_ordre, r.urgente);
    v_pole  := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    v_cycle := r.demande_id || ':' || r.etape_ordre || ':' || floor(extract(epoch from r.echeance_le))::bigint;
    v_h := greatest(1, floor(extract(epoch from now() - coalesce(r.maj_le, r.recue_le)) / 3600)::int);
    v_titre := coalesce(r.numero || ' · ', '') || case when r.sante then 'demande confidentielle' else coalesce(r.motif, left(r.objet, 60)) end
               || ' : en attente depuis ' || case when v_h < 48 then v_h || ' h' else (v_h / 24) || ' j' end
               || case when r.urgente then ' · URGENT' else '' end;
    if r.attendu_de = 'equipe' then
      if r.relances = 0 then
        dest := case when r.referent_id is not null then array[r.referent_id] else destinataires_pole(v_pole, coalesce(r.sante, false)) end;
        perform notifier(dest, 'dossier.en_retard', v_titre, null,
                         '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'relance:' || v_cycle || ':1', (case when r.urgente then 2 else 1 end)::smallint, coalesce(r.sante, false));
      elsif r.relances between 1 and 3
            and r.derniere_relance_le < now() - (case when r.relances = 1 then interval '24 hours' else interval '48 hours' end) then
        dest := _direction_pole(v_pole);
        if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
        perform notifier(dest, 'dossier.remontee', 'Retard dans votre pôle · ' || v_titre,
                         case when r.sante then null else 'Rien n’a bougé depuis l’échéance. Reprenez ou réattribuez le dossier.' end,
                         '/admin#pole/' || r.pole_id || '/' || r.demande_id,
                         'relance:' || v_cycle || ':' || (r.relances + 1), 2::smallint, coalesce(r.sante, false));
      else continue;
      end if;
      update demande_parcours set relances = relances + 1, derniere_relance_le = now(),
             remontee_le = case when relances >= 1 then coalesce(remontee_le, now()) else remontee_le end
       where demande_id = r.demande_id;
      n_eq := n_eq + 1;
    elsif r.attendu_de = 'famille' and r.relances < 3 then
      if r.relances = 0 or r.derniere_relance_le < now() - v_delai then
        if r.relances <= 1 then
          perform notifier(_famille_demande(r.demande_id), 'demande.rappel', 'La maison attend votre réponse',
                           case when r.sante then null else 'Regardez « Ce que vous devez faire » dans votre demande' || coalesce(' ' || r.numero, '') || '.' end,
                           _url_famille_demande(r.demande_id), 'rappel:' || v_cycle || ':' || (r.relances + 1), 1::smallint, coalesce(r.sante, false));
        end if;
        if r.relances >= 1 then
          dest := case when r.referent_id is not null then array[r.referent_id] else destinataires_pole(v_pole, coalesce(r.sante, false)) end;
          perform notifier(dest, 'dossier.sans_nouvelles',
                           coalesce(r.numero || ' · ', '') || case when r.relances = 1 then 'La famille n’a pas répondu : appelez-la' else 'Sans nouvelles : appeler ou clore (réponse type prête)' end,
                           null, '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'sans-nouvelles:' || v_cycle || ':' || r.relances, 1::smallint, coalesce(r.sante, false));
        end if;
        update demande_parcours set relances = relances + 1, derniere_relance_le = now() where demande_id = r.demande_id;
        n_fam := n_fam + 1;
      end if;
    end if;
  end loop;

  -- 4. tâches internes en retard ; au plus 3 rappels à la direction
  for r in select t.*, x.pole_id, x.sante, x.numero from taches_internes t join demandes x on x.id = t.demande_id
            where t.statut = 'a_faire' and x.statut not in ('resolue','close') and t.relances <= 3
              and greatest(t.echeance, v_depart + interval '24 hours') < now() loop
    v_pole  := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    v_cycle := r.id || ':' || floor(extract(epoch from r.echeance))::bigint || ':' || left(r.responsable_id::text, 8);
    v_titre := coalesce(r.numero || ' · ', '') || case when r.sante then 'Une tâche confidentielle est en retard' else 'Tâche en retard : ' || left(r.libelle, 80) end;
    if r.relances = 0 then
      perform notifier(array[r.responsable_id], 'tache.en_retard', v_titre, null,
                       '/admin#pole/' || r.pole_id || '/' || r.demande_id || '#tache-' || r.id, 'tache-retard:' || v_cycle || ':1', 1::smallint, coalesce(r.sante, false));
    elsif r.relances between 1 and 3
          and r.derniere_relance_le < now() - (case when r.relances = 1 then interval '24 hours' else interval '48 hours' end) then
      dest := _direction_pole(v_pole);
      if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
      perform notifier(dest, 'tache.remontee', 'Retard dans votre pôle · ' || v_titre,
                       case when r.sante then null else 'Responsable : ' || nom_affiche(r.responsable_id) end,
                       '/admin#pole/' || r.pole_id || '/' || r.demande_id || '#tache-' || r.id, 'tache-retard:' || v_cycle || ':' || (r.relances + 1), 2::smallint, coalesce(r.sante, false));
    else continue;
    end if;
    update taches_internes set relances = relances + 1, derniere_relance_le = now(),
           remontee_le = case when relances >= 1 then coalesce(remontee_le, now()) else remontee_le end where id = r.id;
    n_int := n_int + 1;
  end loop;

  -- 5. contenus à revoir : un rappel par semaine et par pôle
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
  return jsonb_build_object('actif', true, 'depart', v_depart, 'initialises', n_init, 'poles_vides', n_vide, 'relances_equipe', n_eq,
                            'rappels_famille', n_fam, 'taches_internes', n_int, 'poles_a_revoir', n_rev);
end $function$;

CREATE OR REPLACE FUNCTION public._bo_trg_besoins()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.moteur = 2 then return null; end if;   -- (moteur M1)
  begin
    perform generer_besoins(new.id);
  exception when others then
    raise log 'generer_besoins(%) : %', new.id, sqlerrm;   -- une demande ne doit jamais être refusée à cause du socle
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._parcours_message_equipe()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (select 1 from public.demandes z where z.id = new.demande_id and z.moteur = 2) then return null; end if;   -- (moteur M1)
  begin
    if coalesce(new.interne, false) or coalesce(current_setting('dk.dans_actions', true), '') = '1' then return null; end if;
    if auth.uid() is null or auth.uid() = any(_famille_demande(new.demande_id)) or not peut_repondre_demande(new.demande_id) then return null; end if;
    update demande_parcours dp set relances = 0, derniere_relance_le = null, remontee_le = null,
           echeance_le = _echeance_etape(dp.parcours_cle, dp.etape_ordre, (select x.urgente from demandes x where x.id = new.demande_id), now()),
           maj_le = now(), maj_par = auth.uid()
     where dp.demande_id = new.demande_id and dp.attendu_de = 'equipe';
  exception when others then raise log '_parcours_message_equipe : %', sqlerrm;
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._parcours_message_famille()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (select 1 from public.demandes z where z.id = new.demande_id and z.moteur = 2) then return null; end if;   -- (moteur M1)
  if not coalesce(new.interne, false) and _est_famille_demande(new.demande_id) and not peut_repondre_demande(new.demande_id) then
    perform _famille_a_agi(new.demande_id);
  end if;
  return null;
exception when others then
  raise log '_parcours_message_famille : %', sqlerrm; return null;
end $function$;

CREATE OR REPLACE FUNCTION public._ajuster_statut_parcours()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.moteur = 2 then return null; end if;   -- (moteur M1)
  begin
    if new.statut in ('resolue','close') and old.statut not in ('resolue','close') then
      update demande_parcours set echeance_le = null, relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now()
       where demande_id = new.id;
      update taches_internes set statut = 'annule' where demande_id = new.id and statut = 'a_faire';
    elsif new.statut not in ('resolue','close') and old.statut in ('resolue','close') then
      update demande_parcours dp set attendu_de = 'equipe', echeance_le = _echeance_etape(dp.parcours_cle, dp.etape_ordre, new.urgente, now()),
             relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now()
       where dp.demande_id = new.id;
    end if;
  exception when others then raise log '_ajuster_statut_parcours : %', sqlerrm;
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._piece_recue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x demande_pieces; y demande_pieces; d demandes; lib text;
begin
  if exists (select 1 from public.demandes z where z.id = new.demande_id and z.moteur = 2) then return null; end if;   -- (moteur M1)
  begin
    if new.chemin is null or new.etat <> 'recue' then return null; end if;
    select * into x from demande_pieces
     where demande_id = new.demande_id and nature = new.nature and etat = 'demandee' and id <> new.id
     order by created_at, id limit 1 for update skip locked;
    if x.id is not null then
      update demande_pieces set etat = 'recue' where id = x.id;
      if new.libelle is null and x.libelle is not null then update demande_pieces set libelle = x.libelle where id = new.id; end if;
      update taches_famille set piece_id = new.id where piece_id = x.id and annulee_le is null;
    else
      select * into y from demande_pieces where demande_id = new.demande_id and nature = new.nature and etat = 'a_refaire'
         and id <> new.id order by created_at desc limit 1;
      if y.id is not null then
        update taches_famille set piece_id = new.id where piece_id = y.id and annulee_le is null;
        if new.libelle is null and y.libelle is not null then update demande_pieces set libelle = y.libelle where id = new.id; end if;
      end if;
    end if;
    select * into d from demandes where id = new.demande_id;
    if auth.uid() is not null and auth.uid() = any(_famille_demande(d.id)) and not traite_demande(d.id) then
      perform _famille_a_agi(d.id);
      lib := coalesce(new.libelle, x.libelle, y.libelle, case new.nature when 'cv' then 'CV' when 'lettre' then 'Lettre de motivation'
               when 'identite' then 'Pièce d’identité' when 'etat_civil' then 'Acte d’état civil' when 'justificatif' then 'Justificatif'
               when 'photo' then 'Photo' when 'courrier' then 'Courrier' else 'Pièce' end);
      -- (hotfix_en_cours) la notification mène à la fiche de la demande (#demande/DOS-…, qui montre maintenant les pièces), et non
      -- plus à l'ancien écran « Mon pôle ». Mêmes destinataires, même texte, même clé ; marquer_demande_lue la reconnaît.
      perform notifier(case when d.referent_id is not null then array[d.referent_id]
                            else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end,
        'demande.piece_recue',
        case when d.sante then 'Une demande confidentielle a du nouveau' else coalesce(d.numero || ' · ', '') || 'Pièce reçue' end,
        case when d.sante then null else lib || ' · ' || left(d.objet, 100) end,
        case when d.numero is not null then '/admin#demande/' || d.numero
             when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end,
        'piece:' || new.id || ':recue', 1::smallint, coalesce(d.sante, false));
    end if;
  exception when others then raise log '_piece_recue : %', sqlerrm;
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._bo_trg_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d demandes; equipe boolean; m int;
begin
  if new.genre in ('accuse', 'auto') then return null; end if;   -- (moteur M1, M8) « Bien reçu » et les messages automatiques ne tiennent jamais la promesse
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
end $function$;

CREATE OR REPLACE FUNCTION public.reorienter_demande(p_demande uuid, p_service text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes; s services; prev text := current_setting('dk.systeme', true); v_pole_nom text;
begin
  if exists (select 1 from public.demandes z where z.id = p_demande and z.moteur = 2) then raise exception using message = 'Cette demande suit le nouveau moteur : ouvrez sa fiche.', hint = 'dk_refus', errcode = '42501'; end if;   -- (moteur M1, B1)
  select * into d from demandes where id = p_demande;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  if not (est_gouvernement() or est_direction_bureau() or est_secretariat() or dirige_le_pole(d.pole_id)) then
    raise exception 'Réservé au bureau, au secrétariat et à la direction du pôle.'; end if;
  select * into s from services where id = p_service;
  if s.id is null or s.id = 'rappel' then raise exception 'Service inconnu.'; end if;
  if coalesce(d.sante, false) or coalesce(s.confidentiel, false) then
    raise exception 'Une demande confidentielle ne se réoriente pas : voyez avec la direction du pôle Solidarité.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if d.service_id = p_service then return; end if;
  select nom into v_pole_nom from poles where id = s.pole_id;
  -- D1 (nominations faites) : pas de pôle relais ; on ne confie pas une demande à un pôle où personne ne peut répondre
  if not exists (select 1 from pole_membres m where m.pole_id = s.pole_id and m.fonction in ('responsable','adjoint','charge_mission')) then
    raise exception 'Le pôle % n’a encore personne pour répondre : nommez d’abord un responsable (Équipe), ou choisissez un autre service.', coalesce(v_pole_nom, s.pole_id);
  end if;
  perform set_config('dk.systeme', '1', true);
  perform set_config('dk.notif_famille_muette', '1', true);
  update demandes set service_id = s.id, pole_id = s.pole_id, referent_id = null,
         statut = case when statut = 'prise_en_charge' then 'nouvelle' else statut end
   where id = d.id;
  perform set_config('dk.notif_famille_muette', '0', true);
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  -- Nouveau parcours (motif du nouveau service, sinon message libre), échéance à partir de maintenant, compteurs à zéro ;
  -- les tâches internes de l'ancien pôle sont annulées (il ne lit plus la demande).
  delete from demande_parcours where demande_id = d.id;
  update taches_internes set statut = 'annule' where demande_id = d.id and statut = 'a_faire';
  perform _initialiser_parcours(d.id, now());
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'reorientation', 'demandes', d.id::text,
          jsonb_build_object('numero', d.numero, 'de', d.pole_id, 'vers', s.pole_id));
  select * into d from demandes where id = p_demande;
  perform _notifier_equipe(destinataires_pole(d.pole_id, false), d, 'demande.nouvelle',
    coalesce(d.numero || ' · ', '') || 'Demande confiée à votre pôle' || coalesce(' : ' || s.nom, ''), left(d.objet, 140),
    'demande:' || d.id || ':reorientee:' || d.pole_id, (case when d.urgente then 2 else 1 end)::smallint, false);
  perform notifier(_famille_demande(d.id), 'demande.reorientee', 'Votre demande est confiée au pôle ' || coalesce(v_pole_nom, ''),
    'C’est la bonne équipe pour vous répondre' || coalesce(' (' || d.numero || ')', '') || '.', _url_famille_demande(d.id),
    'demande:' || d.id || ':reorientee-famille:' || d.pole_id, 1::smallint, false);
end $function$;

CREATE OR REPLACE FUNCTION public.clore_avec_bilan(p_demande uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d demandes; x jsonb; n_ok int; n_or int; n_pb int; n_ko int; n_tot int; res text; iss text; ch jsonb; v uuid; foyer uuid;
begin
  if exists (select 1 from public.demandes z where z.id = p_demande and z.moteur = 2) then raise exception using message = 'Cette demande suit le nouveau moteur : ouvrez sa fiche.', hint = 'dk_refus', errcode = '42501'; end if;   -- (moteur M1, B1)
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
end $function$;

CREATE OR REPLACE FUNCTION public.appliquer_actions(p_demande uuid, p_actions text[], p_message text, p_taches jsonb DEFAULT '[]'::jsonb, p_etape smallint DEFAULT NULL::smallint, p_services uuid[] DEFAULT '{}'::uuid[], p_internes jsonb DEFAULT '[]'::jsonb, p_renvoyer text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes; v_cle text; a actions_types; f fiches_demarches; s services_exterieurs; k text; t jsonb; o jsonb;
        v_piece uuid; v_msg uuid; v_ordre smallint; n_t int := 0; n_p int := 0; n_i int := 0; v_clore boolean := false;
        v_max smallint; v_next smallint; v_cand smallint; v_cour smallint; v_attend boolean := false; v_dispo jsonb; v_ids uuid[];
        v_sid uuid; v_ech timestamptz; v_genre text; v_lib text; v_libf text; v_att text;
begin
  if exists (select 1 from public.demandes z where z.id = p_demande and z.moteur = 2) then raise exception using message = 'Cette demande suit le nouveau moteur : ouvrez sa fiche.', hint = 'dk_refus', errcode = '42501'; end if;   -- (moteur M1, B1)
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  select * into d from demandes where id = p_demande for update;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  p_message := btrim(coalesce(p_message, ''));
  if char_length(p_message) < 10 then raise exception 'Relisez et écrivez le message à la famille avant d’envoyer.'; end if;
  if char_length(p_message) > 4000 then raise exception 'Message trop long (4 000 caractères au plus).'; end if;
  if p_message ~ '\{[a-z_]+\}' then raise exception 'Le message contient encore un champ à remplir entre accolades.'; end if;
  if p_message ~ ':\s*\.' or p_message ~ '[^.]\.\.(?!\.)' then raise exception 'Relisez la ponctuation du message (« :. » ou « .. »).'; end if;

  perform _initialiser_parcours(p_demande);
  v_cle := _parcours_de_demande(p_demande);
  v_dispo := services_disponibles(p_demande);
  select coalesce(max(ordre), 0) into v_ordre from taches_famille where demande_id = p_demande;
  select dp.etape_ordre into v_cour from demande_parcours dp where dp.demande_id = p_demande;

  foreach k in array coalesce(p_actions, '{}'::text[]) loop
    select * into a from actions_types where cle = k and parcours_cle = v_cle and actif;
    if a.cle is null then raise exception 'Action inconnue ou pas encore validée par le pôle : %', k; end if;
    if a.type in ('demander_piece','envoyer_fiche','orienter') and not (k = any(coalesce(p_renvoyer, '{}'::text[])))
       and exists (select 1 from taches_famille x where x.demande_id = p_demande and x.action_cle = k and x.annulee_le is null and x.faite_le is null) then
      raise exception 'Déjà envoyé à la famille et pas encore fait : %. Cochez « Renvoyer quand même » si c’est voulu.', a.libelle;
    end if;
    if a.payload->>'condition' = 'accord_annonce' and not _accord_annonce(p_demande) then
      raise exception 'La famille n’a pas encore dit oui à l’annonce du décès : rien n’est annoncé sans son accord.';
    end if;
    select x into o from jsonb_array_elements(case when jsonb_typeof(p_internes) = 'array' then p_internes else '[]'::jsonb end) x
     where x->>'action' = k limit 1;
    v_ech := greatest(coalesce((o->>'echeance')::timestamptz,
                               now() + make_interval(hours => coalesce(case when d.urgente then (a.payload->>'delai_urgent_heures')::int
                                                                            else (a.payload->>'delai_heures')::int end, 48))),
                      now() + interval '2 hours');
    v_ordre := v_ordre + 1;
    if a.type in ('demander_piece','question','proposer_rdv','proposer_accompagnant','envoyer_fiche','orienter') then v_attend := true; end if;
    if a.type = 'demander_piece' then
      if coalesce(d.sante, false) then raise exception 'Aucune pièce n’est demandée dans une demande Solidarité confidentielle.'; end if;
      v_piece := demander_piece(p_demande, a.payload->>'nature', a.payload->>'libelle');
      insert into taches_famille (demande_id, type, libelle, detail, piece_id, action_cle, ordre)
      values (p_demande, 'piece', left('Envoyer : ' || (a.payload->>'libelle'), 300), nullif(a.payload->>'consigne_famille', ''), v_piece, a.cle, v_ordre);
      n_p := n_p + 1; n_t := n_t + 1;
    elsif a.type = 'envoyer_fiche' then
      select * into f from fiches_demarches where cle = a.payload->>'fiche' and actif;
      if f.cle is null then raise exception 'Cette fiche n’est pas encore validée.'; end if;
      insert into taches_famille (demande_id, type, libelle, detail, lien, fiche_cle, action_cle, ordre)
      values (p_demande, 'fiche', left(f.titre, 300), f.a_garder, f.lien_officiel, f.cle, a.cle, v_ordre);
      n_t := n_t + 1;
    elsif a.type = 'orienter' then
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
    end if;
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
            case when t->>'echeance' ~ '^\d{4}-\d{2}-\d{2}$' then greatest((t->>'echeance')::date, current_date) end, v_ordre);
    n_t := n_t + 1; v_attend := true;
  end loop;

  -- Le message relu par un humain ; la famille est notifiée par _notif_demande_message (une seule notification).
  perform set_config('dk.dans_actions', '1', true);
  insert into demande_messages (demande_id, contenu, interne) values (p_demande, p_message, false) returning id into v_msg;
  perform set_config('dk.notif_famille_muette', '1', true);
  update demandes set referent_id = coalesce(referent_id, auth.uid()),
         statut = case when v_clore then 'resolue'::statut_demande
                       when statut in ('nouvelle','prise_en_charge') then 'en_cours'::statut_demande else statut end
   where id = p_demande;
  perform set_config('dk.notif_famille_muette', '0', true);
  perform set_config('dk.dans_actions', '0', true);

  -- Étape suivante, qui attend quoi, et nouvelle échéance : le dossier ne dort jamais.
  select max(ordre) into v_max from parcours_etapes where parcours_cle = v_cle;
  select max(a2.etape_ordre) into v_cand from actions_types a2
   where a2.cle = any(coalesce(p_actions, '{}'::text[])) and a2.parcours_cle = v_cle and a2.type not in ('message','ranger_motif');
  v_cand := greatest(coalesce(v_cand, v_cour, 1), coalesce(v_cour, 1));
  if p_etape is not null and p_etape between 1 and v_max then v_next := p_etape;
  elsif v_clore then v_next := v_max;
  else
    select e.attendu_de into v_att from parcours_etapes e where e.parcours_cle = v_cle and e.ordre = v_cand;
    if v_att = 'famille' then
      v_next := v_cand;                                                   -- on attend déjà la famille : on y reste
    elsif v_attend and exists (select 1 from parcours_etapes e where e.parcours_cle = v_cle and e.ordre = v_cand + 1 and e.attendu_de = 'famille') then
      v_next := v_cand + 1;                                               -- on vient de lui demander quelque chose
    else
      select min(e.ordre) into v_next from parcours_etapes e
       where e.parcours_cle = v_cle and e.ordre > v_cand and e.attendu_de <> 'famille';
      v_next := least(coalesce(v_next, v_cand + 1), v_max);               -- rien n'est demandé : on saute l'étape « famille »
    end if;
  end if;
  update demande_parcours dp set
         etape_ordre = greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre)),
         attendu_de = case when v_clore then 'equipe' else coalesce((select e.attendu_de from parcours_etapes e where e.parcours_cle = v_cle
                              and e.ordre = greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre))), dp.attendu_de) end,
         echeance_le = case when v_clore then null
                            else _echeance_etape(v_cle, greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre))::smallint, d.urgente, now()) end,
         relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now(), maj_par = auth.uid()
   where dp.demande_id = p_demande;
  return jsonb_build_object('message_id', v_msg, 'taches_famille', n_t, 'pieces', n_p, 'taches_internes', n_i, 'cloture', v_clore, 'etape', v_next);
end $function$;

CREATE OR REPLACE FUNCTION public.annuler_prise(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) « Annuler » juste après « Je m'en occupe » : seulement par la même personne, dans les 10 minutes, et si rien n'a été
-- fait depuis (aucun point, aucun message, aucune tâche faite). La demande revient comme avant (référent, état, tâches).
-- (presidence_prendre) la présidence annule sa prise comme l'équipe du pôle ; l'annulation est aussi au journal
declare d demandes; p prises_demande; t jsonb; v_presidence boolean := false;
begin
  if exists (select 1 from public.demandes z where z.id = p_demande and z.moteur = 2) then raise exception using message = 'Cette demande suit le nouveau moteur : ouvrez sa fiche.', hint = 'dk_refus', errcode = '42501'; end if;   -- (moteur M1, B1)
  select * into d from demandes where id = p_demande for update;
  if d.id is null or niveau_demande(p_demande) = 'aucun' then raise exception 'Demande introuvable.'; end if;
  if not est_equipe_pole(d.pole_id) then
    if not est_presidence() then raise exception 'Seule la personne qui a pris la demande peut annuler sa prise.'; end if;
    v_presidence := true;
  end if;
  select * into p from prises_demande where demande_id = p_demande and par = auth.uid() and annulee_le is null order by le desc limit 1;
  if p.id is null or d.referent_id is distinct from auth.uid() or p.le < now() - interval '10 minutes' then
    raise exception 'Trop tard pour annuler : confiez plutôt la demande à quelqu''un d''autre.'; end if;
  if exists (select 1 from points_suivi where demande_id = p_demande and le >= p.le)
     or exists (select 1 from demande_messages m where m.demande_id = p_demande and m.created_at >= p.le and m.auteur_id = auth.uid())
     or exists (select 1 from accompagnement a where a.demande_id = p_demande and a.fait_le >= p.le) then
    raise exception 'Vous avez déjà commencé : confiez plutôt la demande à quelqu''un d''autre.'; end if;
  update demandes set referent_id = p.ancien_referent,
         statut = case when statut = 'prise_en_charge' and p.ancien_statut = 'nouvelle' then 'nouvelle' else statut end
   where id = p_demande;
  for t in select * from jsonb_array_elements(p.taches) loop
    update accompagnement set responsable_id = nullif(t->>'responsable_id', '')::uuid, echeance = nullif(t->>'echeance', '')::timestamptz
     where id = (t->>'id')::uuid and responsable_id = auth.uid() and etat in ('propose','si_besoin');
  end loop;
  delete from demande_journal where demande_id = p_demande and type in ('prise','confiee') and le >= p.le
     and cle like 'referent:' || auth.uid() || ':%';
  update prises_demande set annulee_le = now() where id = p.id;
  if v_presidence then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'prise_presidence_annulee', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', 'présidence'));
  end if;
  return prochaine_chose(p_demande);
end $function$;

CREATE OR REPLACE FUNCTION public.mes_a_traiter()
 RETURNS TABLE(type text, titre text, pole_id text, depuis timestamp with time zone, en_retard boolean, qui text, url text, bouton text, personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid, urgente boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (tresorerie) « Instruire » : seulement à qui conduit les étapes ; « Voter » : seulement après « audition tenue », jamais à un
  -- membre déporté ; argent à valider (dépenses, remboursements, versements du Fonds), dépôts en retard, paiements en ligne.
  with moi as (
    select p.id, p.fonction_bureau, est_gouvernement() as gouv, est_secretariat() as secr, _est_commission() as comm, _est_permanence() as perm,
           _place_argent(p.id) as pl, _avenir_pilote() as pilote
      from profils p where p.id = auth.uid()
  ), lignes as (
    select 'demande'::text as type,
           coalesce(d.numero || ' · ', '') || coalesce(s.nom || ' : ', '') || left(d.objet, 100) as titre,
           d.pole_id, d.created_at as depuis,
           coalesce((select dp.echeance_le < now() from demande_parcours dp where dp.demande_id = d.id and dp.echeance_le is not null),
                    case when d.urgente then d.created_at < now() - interval '1 day' else _jours_ouvres(d.created_at) > 3 end) as en_retard,
           coalesce(nom_affiche(d.referent_id), 'Personne') as qui,
           case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end as url,
           case when d.referent_id is null then 'Prendre en charge' else 'Ouvrir' end as bouton,
           d.id as demande_id, null::uuid as lp, coalesce(d.urgente, false) as urgente
      from demandes d left join services s on s.id = d.service_id
     where d.statut not in ('resolue','close') and (d.statut = 'nouvelle' or d.referent_id is null) and traite_demande(d.id) and d.moteur = 1   -- (moteur M1, M10)
    union all
    select 'demande_reponse', coalesce(d.numero || ' · ', '') || 'Réponse attendue : ' || left(d.objet, 90), d.pole_id, m.created_at, true,
           coalesce(nom_affiche(d.referent_id), 'Personne'),
           case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end,
           'Répondre', d.id, null::uuid, coalesce(d.urgente, false)
      from demandes d
      cross join lateral (select x.auteur_id, x.created_at from demande_messages x
                           where x.demande_id = d.id and not coalesce(x.interne, false)
                           order by x.created_at desc limit 1) m
     where d.statut not in ('resolue','close') and d.statut <> 'nouvelle' and d.referent_id is not null and d.moteur = 1   -- (moteur M1, M10)
       and traite_demande(d.id) and m.created_at < now() - case when d.urgente then interval '4 hours' else interval '2 days' end
       and m.auteur_id = any(_famille_demande(d.id))
    union all
    -- Permanence décès : un deuil urgent sans personne en main et pas encore appelé (la permanence ne lit pas la demande)
    select 'deces_permanence', coalesce(d.numero || ' · ', '') || 'Décès signalé : appelez la famille', 'solidarite', d.created_at,
           d.created_at < now() - interval '30 minutes', 'Permanence décès', '/admin', 'Appeler la famille', d.id, null::uuid, true
      from demandes d cross join moi
     where moi.perm and _est_deuil(d) and d.statut not in ('resolue','close') and d.created_at > now() - interval '3 days'
       and d.referent_id is null and not traite_demande(d.id)
       and not exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint)
    union all
    select 'cagnotte_sortie', 'Sortie d’argent à valider : ' || c.titre || ' (' || to_char(s.montant, 'FM999999990.00') || ' €)',
           'finances', s.demande_le, s.demande_le < now() - interval '1 day',
           'Demandée par ' || coalesce(nom_affiche(s.demande_par), 'un membre'), '/admin#finances/cagnottes', 'Valider', null::uuid, null::uuid, false
      from cagnotte_sorties s join cagnottes c on c.id = s.cagnotte_id cross join moi
     where s.statut = 'a_valider' and s.demande_par is distinct from moi.id
       and s.president_par is distinct from moi.id and s.tresorier_par is distinct from moi.id
       and ((moi.fonction_bureau in ('president','vice_president') and s.president_par is null)
         or (moi.fonction_bureau in ('tresorier','tresorier_adjoint') and s.tresorier_par is null))
    union all
    select 'mot_joola', 'Mot joola à vérifier : « ' || left(w.mot, 60) || ' »', 'culture', w.created_at,
           w.created_at < now() - interval '7 days', coalesce('Proposé par ' || nom_affiche(w.propose_par), ''), '/admin#mots', 'Vérifier', null::uuid, null::uuid, false
      from mots_joola w where w.statut in ('propose','a_verifier') and gere_mots_joola()

    -- (les ressources proposées ne sont plus ici : elles se trient en lot, a_trier() / trier_a_trier())
    union all
    select 'avenir_depose', 'Dossier du Fonds d’avenir à instruire : ' || coalesce(a.numero, ''), null::text,
           coalesce(a.depose_le, a.updated_at), coalesce(a.depose_le, a.updated_at) < now() - interval '7 days',
           'Commission', '/admin#avenir', 'Instruire', null::uuid, null::uuid, false
      from dossiers_avenir a cross join moi
     where moi.comm and moi.pilote and a.statut = 'depose' and a.profil_id <> moi.id and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */
    union all
    select 'avenir_vote', 'Vote attendu : dossier ' || coalesce(a.numero, ''), null::text, a.updated_at, false,
           'Commission', '/admin#avenir', 'Voter', null::uuid, null::uuid, false
      from dossiers_avenir a cross join moi
     where moi.comm and a.statut in ('instruction','audition','deliberation','reporte') and a.profil_id <> moi.id and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */
       and a.audition_tenue_le is not null   -- (tresorerie) le vote s'ouvre à « audition tenue », pas à l'heure prévue
       and not exists (select 1 from votes_avenir v where v.dossier_id = a.id and v.votant = moi.id)
    union all
    -- (tresorerie) argent qui attend MON accord : dépenses, remboursements de reçus, versements du Fonds d'avenir
    select 'argent_a_valider', 'Dépense à valider : ' || left(de.libelle, 80) || ' (' || replace(to_char(de.montant, 'FM999999990.00'), '.', ',') || ' €)',
           'finances', de.created_at, de.created_at < now() - interval '2 days',
           case when de.double_accord then 'Deux accords : présidence et trésorerie' else 'Un accord suffit' end,
           '/admin#finances/depenses/a_valider', 'Voir et accorder', null::uuid, null::uuid, false
      from depenses de cross join moi
     where moi.pl is not null and de.valide_le is null and de.annule_le is null and de.saisi_par is distinct from moi.id
       and (not de.double_accord or (moi.pl = 'presidence' and de.accord_presidence is null) or (moi.pl = 'tresorerie' and de.accord_tresorerie is null))
    union all
    select 'argent_a_valider', 'Remboursement à accorder : ' || replace(to_char(ra.montant, 'FM999999990.00'), '.', ',') || ' €', 'finances', ra.propose_le,
           ra.propose_le < now() - interval '2 days', 'Deux accords : présidence et trésorerie', '/admin#finances/registre', 'Voir et accorder',
           null::uuid, null::uuid, false
      from remboursements_attente ra cross join moi
     where moi.pl is not null and ra.statut = 'a_decider' and ra.propose_par is distinct from moi.id
       and ((moi.pl = 'presidence' and ra.accord_presidence is null) or (moi.pl = 'tresorerie' and ra.accord_tresorerie is null))
    union all
    -- (tresorerie, 6e passage avenir) un versement qui ne pourra jamais être validé (décision à confirmer, préparé sans contrat
    -- contresigné, référence supposée) n'est pas proposé « à valider » : il est proposé « à annuler », et le lien ouvre le dossier
    select 'argent_a_valider',
           case when x.a_annuler then 'Versement du Fonds d’avenir à annuler : ' else 'Versement du Fonds d’avenir à valider : ' end
             || coalesce(da.numero, '') || ' (' || replace(to_char(v.montant, 'FM999999990.00'), '.', ',') || ' €)',
           'finances', v.prepare_le, v.prepare_le < now() - interval '2 days',
           case when x.a_annuler then 'Préparé par ' || coalesce(nom_affiche(v.prepare_par), 'la trésorerie') || ' sans contrat signé ni facture reçue : à annuler, puis à préparer de nouveau après la signature'
                else 'Préparé par ' || coalesce(nom_affiche(v.prepare_par), 'la trésorerie') end,
           '/admin#avenir/' || da.id, case when x.a_annuler then 'Ouvrir et annuler' else 'Vérifier la facture et valider' end, null::uuid, null::uuid, false
      from versements_avenir v join dossiers_avenir da on da.id = v.dossier_id cross join moi
      cross join lateral (select da.decision_a_confirmer or _avenir_reference_douteuse(v.reference)
                                 or not exists (select 1 from avenir_contrats c where c.dossier_id = v.dossier_id and c.annule_le is null
                                                  and c.contresigne_le is not null and c.contresigne_le <= v.prepare_le) as a_annuler) x
     where moi.pl is not null and v.valide_le is null and v.annule_le is null and v.prepare_par <> moi.id and _place_argent(v.prepare_par) is distinct from moi.pl
       and da.profil_id <> moi.id and _avenir_motif_deport(da.id, moi.id) is null
    union all
    -- (tresorerie) espèces et chèques pas déposés depuis plus de 7 jours (les miens ; tous pour la trésorerie)
    select 'especes_a_deposer', 'Espèces et chèques à déposer depuis plus de 7 jours : ' || count(*) || ' reçu(s), '
             || replace(to_char(sum(x.montant), 'FM999999990.00'), '.', ',') || ' €',
           'finances', min(x.created_at), true, case when moi.pl = 'tresorerie' then 'Toutes les caisses' else 'Votre caisse' end,
           '/admin#finances/depots', 'Préparer le dépôt', null::uuid, null::uuid, false
      from paiements x cross join moi
     where x.sens = 'encaissement' and x.moyen in ('especes','cheque') and x.depose_en_banque_le is null
       and (x.created_at at time zone 'Europe/Paris')::date < (now() at time zone 'Europe/Paris')::date - 7
       and (x.encaisse_par = moi.id or moi.pl = 'tresorerie')
     group by moi.pl
    union all
    -- (tresorerie) paiement en ligne arrivé en double, et paiements en ligne pas aboutis (trésorerie)
    select 'paiement_double', 'Payé deux fois : reçu ' || coalesce(e.numero_recu, '') || ' (déjà ' || e.double_de || ')', 'finances', e.paye_le,
           e.paye_le < now() - interval '3 days', 'À rembourser ou à garder en avoir', '/admin#finances/helloasso', 'Traiter',
           null::uuid, null::uuid, false
      from paiements_en_ligne e cross join moi
     where moi.pl = 'tresorerie' and e.double_de is not null and e.double_traite_le is null
    union all
    select 'paiements_en_ligne', 'Paiements en ligne commencés, pas confirmés : ' || count(*), 'finances', min(e.created_at), false,
           'À vérifier, à relancer dans l’espace', '/admin#finances/helloasso', 'Voir', null::uuid, null::uuid, false
      from paiements_en_ligne e cross join moi
     where moi.pl = 'tresorerie' and e.statut = 'en_attente' and e.created_at < now() - interval '2 days' and e.created_at > now() - interval '60 days'
       and e.relance_le is null
     group by moi.pl
    union all
    select 'accompagnement', 'Accompagnateur à décider : ' || nom_affiche(ac.profil_id) || ' · ' || left(e.titre, 60),
           e.pole_id, ac.created_at, e.debut < now() + interval '3 days', 'Organisateurs',
           '/admin#pole/' || coalesce(e.pole_id, '') || '/activites/' || e.id, 'Décider', null::uuid, null::uuid, false
      from accompagnements ac join evenements e on e.id = ac.evenement_id
     where ac.statut = 'volontaire' and e.debut > now() and e.statut = 'publie' and peut_gerer_evenement(e.id)
    union all
    -- Bureau A2 : le nouvel inscrit ouvre son dossier ; « Accueilli » ferme la ligne pour tout le bureau
    select 'nouvel_inscrit', 'Nouvel inscrit : ' || nom_affiche(p.id) || coalesce(' · ' || p.numero_membre, ''), null::text,
           p.charte_signee_le, false, null::text, '/admin#dossier/m/' || p.id, 'Ouvrir le dossier', null::uuid, p.id, false
      from profils p cross join moi
     where (moi.secr or moi.fonction_bureau = 'president') and p.id <> moi.id
       and p.charte_signee_le > now() - interval '14 days' and p.accueilli_le is null
    union all
    select 'village', 'Village à valider : ' || v.nom, 'village', v.created_at, v.created_at < now() - interval '7 days',
           coalesce('Proposé par ' || nom_affiche(v.propose_par), ''), '/admin#villages', 'Valider', null::uuid, null::uuid, false
      from villages v cross join moi
     where not v.valide and v.ecarte_le is null and (moi.gouv or moi.secr)
    union all
    select 'pole_sans_direction',
           'Pôle ' || o.nom || ' sans responsable ni adjoint'
             || case when count(d.id) > 0 then ' : ' || count(d.id) || ' demande(s) en attente' else ' : nommez-en un' end,
           o.id, coalesce(min(d.created_at), now()), true, 'Personne', '/admin#equipe', 'Nommer', null::uuid, null::uuid, false
      from poles o cross join moi
      left join demandes d on d.pole_id = o.id and d.statut not in ('resolue','close') and not coalesce(d.sante, false)
     where moi.gouv
       and not exists (select 1 from pole_membres m where m.pole_id = o.id and m.fonction in ('responsable','adjoint'))
     group by o.id, o.nom
    having count(d.id) > 0 or o.id = 'solidarite'
  )
  select l.type, l.titre, l.pole_id, l.depuis, coalesce(l.en_retard, false), l.qui, l.url, l.bouton,
         case when l.type = 'deces_permanence' then null else coalesce(d.beneficiaire_id, _personne_de(l.lp)) end,
         case when l.type = 'deces_permanence' then null else coalesce(d.auteur_id, l.lp) end,
         case when l.type = 'deces_permanence' then null
              else nullif(initcap(split_part(btrim(coalesce(x.prenom, (select pp.prenom from profils pp where pp.id = l.lp), '')), ' ', 1)), '') end,
         case when l.type <> 'deces_permanence' and d.pour_personne_id is not null and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)
              then nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), '') end,
         l.demande_id, coalesce(l.urgente, false)
    from lignes l
    left join demandes d on d.id = l.demande_id
    left join personnes x on x.id = d.beneficiaire_id
   order by coalesce(l.urgente, false) desc, coalesce(l.en_retard, false) desc, l.depuis asc nulls last;
$function$;

CREATE OR REPLACE FUNCTION public.coffre_purger()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n int := 0; m int; r record; prev text;
begin
  for r in select d.* from demandes d
            where d.statut in ('resolue','close') and _coffre_fin_prevue(d) <= now()
              and (exists (select 1 from coffre_numeros c where c.demande_id = d.id)
                   or exists (select 1 from demande_pieces p where p.demande_id = d.id and p.confidentiel)
                   or exists (select 1 from demande_precisions x where x.demande_id = d.id)) loop
    insert into coffre_journal (demande_id, piece_id, action, objet)
      select r.id, p.id, 'effacement_auto', left(coalesce(p.libelle, p.nom_fichier, 'Pièce'), 200)
        from demande_pieces p where p.demande_id = r.id and p.confidentiel;
    insert into coffre_journal (demande_id, numero_id, action, objet)
      select r.id, c.id, 'effacement_auto', c.apercu from coffre_numeros c where c.demande_id = r.id;
    insert into coffre_fichiers_a_detruire (chemin, raison)
      select p.chemin, 'demande close depuis le délai du coffre' from demande_pieces p
       where p.demande_id = r.id and p.confidentiel and p.chemin is not null and p.fichier_efface_le is null
    on conflict (chemin) do nothing;
    delete from demande_pieces p where p.demande_id = r.id and p.confidentiel;
    get diagnostics m = row_count; n := n + m;
    delete from coffre_numeros c where c.demande_id = r.id;
    get diagnostics m = row_count; n := n + m;
    -- (vérification 2, E5, décision du président) les PRÉCISIONS partent avec le reste ; la description garde une mention datée
    if exists (select 1 from demande_precisions x where x.demande_id = r.id) then
      insert into coffre_journal (demande_id, action, objet) values (r.id, 'effacement_auto', 'Précisions écrites par la famille');
      delete from demande_precisions x where x.demande_id = r.id;
      get diagnostics m = row_count; n := n + m;
      prev := current_setting('dk.systeme', true);
      perform set_config('dk.systeme', '1', true);   -- router_demande ne laisse changer la description qu'au système
      perform set_config('dk.coffre_horodatage', '1', true);
      update demandes set description = '[Précisions effacées le ' || to_char(now() at time zone 'Europe/Paris', 'DD/MM/YYYY')
                                        || ', ' || greatest(extract(day from now() - coalesce(r.close_le, r.updated_at))::int, 0) || ' jours après la fin de la demande]'
       where id = r.id;
      perform set_config('dk.systeme', coalesce(prev, ''), true);
      perform set_config('dk.coffre_horodatage', '', true);
    end if;
  end loop;
  -- (moteur M1, M5) une pièce dont l'aide est terminée depuis 30 jours est effacée, même si le fil reste ouvert (juridique compris) ;
  -- une aide continuée (J1 → J2, suite_de) attend la fin de la suivante. Une pièce effacée n'est jamais reproposée.
  for r in select p.id as piece_id, p.demande_id, p.chemin, p.libelle, p.nom_fichier from demande_pieces p join demande_aides a on a.id = p.aide_id
            where a.etat = 'terminee' and a.terminee_le <= now() - interval '30 days'
              and not exists (select 1 from demande_aides s where s.suite_de = a.id and (s.etat <> 'terminee' or s.terminee_le > now() - interval '30 days')) loop
    insert into coffre_journal (demande_id, piece_id, action, objet) values (r.demande_id, r.piece_id, 'effacement_auto', left(coalesce(r.libelle, r.nom_fichier, 'Pièce'), 200));
    if r.chemin is not null then
      insert into coffre_fichiers_a_detruire (chemin, raison) values (r.chemin, 'aide terminée depuis 30 jours') on conflict (chemin) do nothing;
    end if;
    delete from demande_pieces where id = r.piece_id;
    n := n + 1;
  end loop;
  delete from coffre_journal where cree_le < now() - interval '12 months';
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.relais_recus()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'demande_id', a.demande_id, 'numero', d.numero, 'prenom', _bo_prenom(d.auteur_id),
      -- (moteur M1, relais) une tâche liée à une aide porte le titre de CETTE aide, jamais l'objet du fil (qui dit la première aide)
      'motif', case when a.aide_id is not null then (select x.titre from demande_aides x where x.id = a.aide_id) else coalesce(d.motif, d.objet) end, 'aide_id', a.aide_id,
      'pole_origine', d.pole_id, 'pole_origine_nom', (select nom from poles where id = d.pole_id), 'pole_relais', a.pole_relais,
      'besoin', (select libelle from demande_besoins where id = a.besoin_id), 'libelle', a.libelle, 'question', a.question,
      'echeance', a.echeance, 'relais_statut', a.relais_statut, 'responsable_id', a.responsable_id,
      'responsable', _bo_prenom(a.responsable_id), 'demande_par', _bo_prenom(a.cree_par)) order by a.echeance), '[]'::jsonb)
    from accompagnement a join demandes d on d.id = a.demande_id
   where a.type = 'relais' and a.etat = 'a_faire' and a.relais_statut in ('envoye','accepte') and not coalesce(d.sante, false)
     and (a.relais_profil_id = auth.uid() or (a.relais_profil_id is null and est_equipe_pole(a.pole_relais))) $function$;

CREATE OR REPLACE FUNCTION public.contact_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb;
begin
  if not traite_demande(p_demande) then
    -- (moteur M1, C2) le pôle relais d'une aide de cette demande, tant que la tâche est ouverte : prénom et téléphone de l'auteur, tracé
    -- comme contact_permanence_deces. La fonction n'est plus STABLE : elle écrit cette trace.
    if exists (select 1 from demande_aides a where a.demande_id = p_demande and a.id in (select _moteur_mes_relais())) then
      select jsonb_build_object('prenom', nullif(btrim(p.prenom), ''), 'telephone', nullif(btrim(p.telephone), ''))
        into r from demandes d join profils p on p.id = d.auteur_id where d.id = p_demande;
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
      values (auth.uid(), nom_affiche(auth.uid()), 'contact_relais', 'demandes', p_demande::text,
              jsonb_build_object('numero', (select numero from demandes where id = p_demande)));
      return r;
    end if;
    raise exception 'Réservé à ceux qui traitent cette demande.';
  end if;
  select jsonb_build_object('nom', trim(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'')), 'telephone', nullif(btrim(p.telephone), ''),
                            'email', p.email, 'ville', p.ville)
    into r from demandes d join profils p on p.id = d.auteur_id where d.id = p_demande;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public._notif_demande_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes; cote text; dest uuid[]; extrait text;
begin
  begin
    if coalesce(current_setting('dk.sans_notif', true), '') = '1' then return null; end if;
    select * into d from demandes where id = new.demande_id;
    if d.id is null then return null; end if;
    cote := case when auth.uid() is null or (auth.uid() = d.referent_id and auth.uid() <> d.auteur_id)
                      or traite_demande(d.id) then 'equipe'
                 when auth.uid() = any(_famille_demande(d.id)) then 'famille' else 'autre' end;
    extrait := case when d.sante then null else left(new.contenu, 140) end;
    -- D1 : sans référent et sans équipe dans le pôle, le message part au bureau (destinataires_pole) :
    -- le bureau est prévenu, mais ne reçoit pas le texte de la famille.
    if d.referent_id is null and not exists (select 1 from pole_membres m where m.pole_id = d.pole_id
                                               and m.fonction in ('responsable','adjoint','charge_mission')) then
      extrait := null;
    end if;
    if coalesce(new.interne, false) then
      if cote = 'equipe' then
        select coalesce(array_agg(m.profil_id), '{}') into dest from pole_membres m
         where m.pole_id = d.pole_id and m.fonction in ('responsable','adjoint');
        if d.referent_id is not null then dest := array_append(dest, d.referent_id); end if;
        perform _notifier_equipe(dest, d, 'demande.note',
          case when d.sante then 'Une demande confidentielle a du nouveau' else 'Note interne : ' || left(d.objet, 60) end,
          extrait, 'demande-msg:' || new.id, 1::smallint, coalesce(d.sante, false));
      end if;
    elsif cote = 'famille' then
      -- (moteur M1, C4) une demande du moteur : l'accompagnante si elle est encore en poste, sinon la direction du pôle (fil terminé compris)
      dest := case when d.referent_id is not null and (d.moteur is distinct from 2 or _moteur_referent_actif(d.referent_id, d.pole_id, d.sante)) then array[d.referent_id]
                   else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end;
      perform _notifier_equipe(dest, d, 'demande.message',
        case when d.sante then 'Une demande confidentielle a du nouveau' else 'Nouveau message de la famille' end,
        extrait, 'demande-msg:' || new.id, (case when d.urgente then 2 else 1 end)::smallint, coalesce(d.sante, false));
    elsif cote = 'equipe' then
      perform notifier(_famille_demande(d.id), 'demande.message',
        case when d.sante then 'Du nouveau sur votre demande' else 'Réponse à votre demande' end,
        extrait, _url_famille_demande(d.id), 'demande-msg:' || new.id, 1::smallint, coalesce(d.sante, false));
    end if;
  exception when others then raise log '_notif_demande_message : %', sqlerrm;
  end;
  return null;
end $function$;
-- =================================================================================================== N. Le deuil s'ouvre sans carte (décision 2, MD10)
drop policy i_demandes on public.demandes;
create policy i_demandes on public.demandes for insert with check (((( SELECT auth.uid() AS uid) IS NOT NULL) AND ( SELECT a_signe_charte() AS a_signe_charte) AND (( SELECT porte_la_carte() AS porte_la_carte) OR ((pour_personne_id IS NULL) AND _service_ouvert_sans_carte(service_id)) OR ((service_id = 'sante'::text) AND (lower(btrim(COALESCE(motif, ''::text))) = 'deuil'::text))) AND ((pour_personne_id IS NULL) OR est_referent_de(pour_personne_id) OR gere_personne(pour_personne_id))));
-- =================================================================================================== J. Lecture : espace_moteur, Ma journée
create or replace function public.espace_moteur(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare d public.demandes; n text := public._moteur_niveau(p_demande); r jsonb; complet boolean; equipe boolean; rel uuid[];
begin
  select * into d from public.demandes where id = p_demande;
  -- le pôle relais d'une aide (hors fil) : CETTE aide seulement (§ 2.1, m5) ; un membre du gouvernement qui est aussi du pôle relais l'a aussi
  if d.id is not null and d.moteur = 2 and n not in ('famille', 'suivi', 'equipe', 'presidence_sante') then
    select array_agg(a.id) into rel from public.demande_aides a where a.demande_id = d.id and a.id in (select public._moteur_mes_relais());
  end if;
  if rel is not null then
    r := jsonb_build_object(
      'niveau', 'relais', 'nuit', public._moteur_hors_heures(public._dk_maintenant()),
      'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'sante', false,
          'pole', (select public._moteur_pole_nom(a.pole_id) from public.demande_aides a where a.id = rel[1]),
          'accompagnante', public._moteur_prenom(d.referent_id),
          'prenom', (select prenom from public.personnes where id = d.beneficiaire_id),
          'canal_prefere', d.canal_prefere, 'creneau_prefere', d.creneau_prefere),
      'aides', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', a.id, 'fiche', a.fiche_cle, 'titre', a.titre, 'tuile', a.tuile_id, 'variante', a.variante, 'etat', a.etat, 'relais', true,
          'barre', a.pct is not null, 'pct', a.pct, 'pct_phrase', a.pct_phrase, 'segments', a.segments, 'tour', a.tour, 'tour_texte', a.tour_texte,
          'prochaine', case when a.prochaine_action is not null then jsonb_build_object('action', a.prochaine_action, 'qui', a.prochaine_qui, 'le', a.prochaine_le) end,
          'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le, 'objectif_mots', a.objectif_mots, 'premiere_reponse_le', a.premiere_reponse_le,
          'a_preciser', a.a_preciser, 'reponses_depot', a.reponses_depot, 'reponses_cibles', a.reponses_cibles,
          'dossier', (select coalesce(jsonb_agg(jsonb_build_object('ligne', l.ligne_id, 'nom', l.nom, 'va', l.va, 'm_ou_s', l.m_ou_s, 'compte', l.compte,
                         'demandee', l.demandee, 'dans_liste', l.dans_liste, 'etat', l.etat, 'raison', l.raison, 'identite', l.nature = 'identite') order by l.ligne_id), '[]')
                        from public.demande_dossier l where l.aide_id = a.id),
          'etapes_faites', (select coalesce(jsonb_agg(jsonb_build_object('etape', s.etape_id, 'le', s.faite_le, 'preuve', s.preuve_type) order by s.faite_le), '[]')
                              from public.demande_aide_etapes s where s.aide_id = a.id),
          'differe', (select jsonb_build_object('part_le', x.part_le, 'par', public._moteur_prenom(x.auteur_id), 'acte', x.acte)
                        from public.moteur_differes x where x.aide_id = a.id))) order by a.ajoutee_le), '[]')
                 from public.demande_aides a where a.id = any(rel)),
      'carte', (select jsonb_build_object('id', c.id, 'aide_id', c.aide_id, 'genre', c.genre, 'texte', c.texte, 'choix', to_jsonb(c.choix))
                  from public.demande_cartes c where c.demande_id = d.id and c.aide_id = any(rel) and c.visible and c.repondue_le is null limit 1),
      'messages', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'le', m.created_at, 'genre', m.genre, 'aide_id', m.aide_id,
                      'auteur', case when m.auteur_id is null then null when m.genre = 'famille' then 'famille' else coalesce(public._moteur_prenom(m.auteur_id), 'L''équipe') end,
                      'texte', m.contenu)) order by m.created_at), '[]')
                     from public.demande_messages m where m.demande_id = d.id and m.aide_id = any(rel) and not coalesce(m.interne, false)));
    return (select jsonb_object_agg(k, v) from jsonb_each(r) e(k, v) where v <> 'null'::jsonb);
  end if;
  if d.id is null or d.moteur <> 2 or n = 'aucun' then raise exception using message = 'Cette demande n''existe pas.', hint = 'dk_refus', errcode = '42501'; end if;
  if n in ('supervision', 'resume') then
    return jsonb_build_object('niveau', n, 'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'sante', d.sante),
      'aides', (select coalesce(jsonb_agg(jsonb_build_object('fiche', a.fiche_cle, 'titre', case when d.sante then 'Demande confidentielle' else a.titre end,
                   'etat', a.etat, 'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le, 'premiere_reponse_le', a.premiere_reponse_le) order by a.ajoutee_le), '[]')
                  from public.demande_aides a where a.demande_id = d.id));
  end if;
  equipe := n in ('suivi', 'equipe', 'presidence_sante');
  complet := n in ('suivi', 'famille');
  r := jsonb_build_object(
    'niveau', n, 'nuit', public._moteur_hors_heures(public._dk_maintenant()),
    'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'sante', d.sante,
        'pole', public._moteur_pole_nom(d.pole_id),   -- le pôle du fil, sous son seul nom (C5)
        'accompagnante', public._moteur_prenom(d.referent_id),
        'ouverte_par_presidence_le', (select max(le) from public.demande_ouvertures o where o.demande_id = d.id),
        'niveau_urgence', d.niveau_urgence, 'objectif_le', d.objectif_reponse_le),
    'aides', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', a.id, 'fiche', a.fiche_cle, 'titre', a.titre, 'tuile', a.tuile_id, 'variante', a.variante, 'etat', a.etat, 'issue', a.issue,
        'barre', a.pct is not null, 'pct', a.pct, 'pct_phrase', a.pct_phrase, 'segments', a.segments, 'tour', a.tour, 'tour_texte', a.tour_texte,
        'prochaine', case when a.prochaine_action is not null then jsonb_build_object('action', a.prochaine_action, 'qui', a.prochaine_qui, 'le', a.prochaine_le) end,
        'niveau_urgence', a.niveau_urgence, 'objectif_le', a.objectif_reponse_le, 'objectif_mots', a.objectif_mots, 'premiere_reponse_le', a.premiere_reponse_le,
        'a_preciser', a.a_preciser, 'terminee_le', a.terminee_le, 'avis', a.avis, 'suite_de', a.suite_de, 'reponses_depot', case when complet or equipe then a.reponses_depot end,
        'reponses_cibles', case when complet or equipe then a.reponses_cibles end,
        'dossier', (select coalesce(jsonb_agg(jsonb_build_object('ligne', l.ligne_id, 'nom', l.nom, 'va', l.va, 'm_ou_s', l.m_ou_s, 'compte', l.compte,
                       'demandee', l.demandee, 'dans_liste', l.dans_liste, 'etat', l.etat, 'raison', l.raison, 'identite', l.nature = 'identite') order by l.ligne_id), '[]')
                      from public.demande_dossier l where l.aide_id = a.id),
        'etapes_faites', (select coalesce(jsonb_agg(jsonb_build_object('etape', s.etape_id, 'le', s.faite_le, 'preuve', s.preuve_type) order by s.faite_le), '[]')
                            from public.demande_aide_etapes s where s.aide_id = a.id),
        'differe', case when equipe then (select jsonb_build_object('part_le', x.part_le, 'par', public._moteur_prenom(x.auteur_id), 'acte', x.acte)
                                            from public.moteur_differes x where x.aide_id = a.id) end,
        -- l'accompagnante voit qu'une aide est suivie en relais par un autre pôle, et par qui si la tâche est acceptée
        'relais', case when equipe and a.pole_id <> d.pole_id then coalesce(
                      (select jsonb_build_object('pole', public._moteur_pole_nom(r.pole_relais), 'statut', r.relais_statut, 'par', public._moteur_prenom(r.responsable_id))
                         from public.accompagnement r where r.aide_id = a.id and r.type = 'relais' and r.etat = 'a_faire'),
                      (select jsonb_build_object('pole', public._moteur_pole_nom(a.pole_id), 'statut', case when c.repondue_le is null then 'propose' else 'pas_maintenant' end)
                         from public.demande_cartes c where c.aide_id = a.id and c.genre = 'relais' and (c.repondue_le is null or c.reponse <> c.choix[1])
                        order by c.creee_le desc limit 1)) end)) order by a.ajoutee_le), '[]')
               from public.demande_aides a where a.demande_id = d.id),
    'carte', (select jsonb_build_object('id', c.id, 'aide_id', c.aide_id, 'genre', c.genre, 'texte', c.texte, 'choix', to_jsonb(c.choix))
                from public.demande_cartes c where c.demande_id = d.id and c.visible and c.repondue_le is null limit 1),
    'cartes_en_attente', (select count(*) from public.demande_cartes c where c.demande_id = d.id and c.repondue_le is null and not c.visible),
    'coffre', jsonb_build_object('nombre', (select count(*) from public.demande_pieces p where p.demande_id = d.id and p.confidentiel and p.chemin is not null)),
    'messages', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'le', m.created_at, 'genre', m.genre, 'aide_id', m.aide_id,
                    'auteur', case when m.auteur_id is null then null when m.genre = 'famille' then 'famille' else coalesce(public._moteur_prenom(m.auteur_id), 'L''équipe') end,
                    'texte', m.contenu)) order by m.created_at), '[]')
                   from public.demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)),
    'pieces', case when public.coffre_acces(d.id) or n = 'famille' then
                (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'aide_id', p.aide_id, 'ligne', p.ligne_id, 'nom', p.nom_fichier, 'libelle', p.libelle,
                    'le', p.created_at, 'remplacee', p.remplacee, 'confidentiel', p.confidentiel)) order by p.created_at), '[]')
                   from public.demande_pieces p where p.demande_id = d.id and p.chemin is not null) end);
  return (select jsonb_object_agg(k, v) from jsonb_each(r) e(k, v) where v <> 'null'::jsonb);
end $$;

create or replace function public.ma_journee_moteur() returns setof jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare a record; n text; dir boolean; quoi text; dern record;
begin
  if auth.uid() is null or not public._profil_actif(auth.uid()) then return; end if;
  for a in select x.*, d.numero, d.referent_id, d.pole_id, d.sante, d.beneficiaire_id from public.demande_aides x join public.demandes d on d.id = x.demande_id
            where d.moteur = 2 and x.etat <> 'terminee'
              and (d.referent_id = auth.uid() or exists (select 1 from public.pole_membres m where m.profil_id = auth.uid() and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve'))
            order by x.objectif_reponse_le loop
    n := public._moteur_niveau(a.demande_id);
    if n not in ('suivi', 'equipe') then continue; end if;
    if n = 'equipe' and a.referent_id is not null then continue; end if;   -- une demande suivie par quelqu'un d'autre n'apparaît pas
    dir := public.dirige_le_pole(a.pole_id);
    select m.created_at, m.genre into dern from public.demande_messages m where m.demande_id = a.demande_id and not coalesce(m.interne, false)
     order by m.created_at desc limit 1;
    quoi := case when exists (select 1 from public.moteur_differes z where z.aide_id = a.id) then 'programme'
                 when a.premiere_reponse_le is null then 'rappeler'
                 when dern.genre = 'famille' then 'repondre'
                 when dir and a.prochaine_le is not null and public._moteur_plus_heures(a.prochaine_le::timestamp at time zone 'Europe/Paris', interval '13 hours') < now() then 'rien_n_a_bouge'
                 else null end;
    if quoi is null then continue; end if;
    return next jsonb_strip_nulls(jsonb_build_object('demande_id', a.demande_id, 'numero', a.numero, 'aide_id', a.id,
      'titre', case when a.sante and not dir and a.referent_id is distinct from auth.uid() then 'Demande confidentielle' else a.titre end,
      'prenom', case when n = 'suivi' then (select prenom from public.personnes where id = a.beneficiaire_id) end,
      'quoi', quoi, 'depuis', coalesce(case when quoi = 'repondre' then dern.created_at end, a.ajoutee_le), 'urgence', a.niveau_urgence,
      'objectif_le', a.objectif_reponse_le, 'en_retard', a.premiere_reponse_le is null and a.objectif_reponse_le < now(), 'url', '/admin#demande/' || a.numero));
  end loop;
  -- les aides que mon pôle suit en relais (hors de mon fil) : CETTE aide, à rappeler ou à répondre
  for a in select x.*, d.numero from public.demande_aides x join public.demandes d on d.id = x.demande_id
            where x.id in (select public._moteur_mes_relais()) and public._moteur_niveau(x.demande_id) not in ('suivi', 'equipe', 'famille')
            order by x.objectif_reponse_le loop
    select m.created_at, m.genre into dern from public.demande_messages m where m.demande_id = a.demande_id and m.aide_id = a.id and not coalesce(m.interne, false)
     order by m.created_at desc limit 1;
    quoi := case when exists (select 1 from public.moteur_differes z where z.aide_id = a.id) then 'programme'
                 when a.premiere_reponse_le is null then 'rappeler'
                 when dern.genre = 'famille' then 'repondre' else null end;
    if quoi is null then continue; end if;
    return next jsonb_strip_nulls(jsonb_build_object('demande_id', a.demande_id, 'numero', a.numero, 'aide_id', a.id, 'titre', a.titre, 'relais', true,
      'quoi', quoi, 'depuis', coalesce(case when quoi = 'repondre' then dern.created_at end, a.ajoutee_le), 'urgence', a.niveau_urgence,
      'objectif_le', a.objectif_reponse_le, 'en_retard', a.premiere_reponse_le is null and a.objectif_reponse_le < now(), 'url', '/admin#demande/' || a.numero));
  end loop;
end $$;

-- =================================================================================================== K. La tâche dk-moteur
create or replace function public.moteur_tache() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r record; n_dir int := 0; n_pres int := 0; n_env int := 0; n_aband int := 0; n_cache int := 0; dest uuid[]; pole text; duree text; a public.demande_aides; m uuid;
        ouvert boolean; c1 text; ok boolean; maintenant timestamptz;
begin
  if public._appelant() <> 'planificateur' then raise exception using message = 'Réservé à la tâche planifiée.', hint = 'dk_refus', errcode = '42501'; end if;
  maintenant := public._dk_maintenant();
  ouvert := public._moteur_ouverture(maintenant) = maintenant;   -- jour ouvré, entre 8 h et 21 h
  -- 1. Escalade (B3) : aide rouge sans premier contact, 2 h puis 4 h (heures de contact) après sa promesse
  if ouvert then
    for r in select x.*, d.numero, d.pole_id as pole_fil, d.referent_id, d.sante,
                    (select a2.id from public.accompagnement a2 where a2.aide_id = x.id and a2.type = 'relais' and a2.etat = 'a_faire') as relais_id
               from public.demande_aides x join public.demandes d on d.id = x.demande_id
              where d.moteur = 2 and x.etat <> 'terminee' and x.niveau_urgence = 'rouge' and x.premiere_reponse_le is null loop
      -- le pôle nommé est celui de l'aide ; avec un relais, c'est lui qui doit appeler, et il reçoit l'escalade (mineurs 5 et 6)
      pole := coalesce(public._moteur_pole_nom(r.pole_id), public._moteur_pole_affiche(r.tuile_id));
      duree := greatest(1, public._moteur_heures_contact(greatest(r.objectif_reponse_le, r.ajoutee_le), maintenant)) || ' h';
      if r.escalade_direction_le is null and public._moteur_plus_heures(r.objectif_reponse_le, interval '2 hours') <= maintenant then
        select coalesce(array_agg(distinct x), '{}') into dest from (select m.profil_id as x from public.pole_membres m where m.pole_id = r.pole_fil and m.fonction in ('responsable','adjoint')
                                                                     union select m.profil_id from public.pole_membres m where m.profil_id = r.referent_id and m.pole_id = r.pole_fil and m.fonction <> 'jeune_releve'
                                                                     union select m.profil_id from public.pole_membres m where r.relais_id is not null and m.pole_id = r.pole_id and m.fonction in ('responsable','adjoint')) z where x is not null;
        perform public.notifier(dest, 'dossier.remontee',
          case when r.sante then 'Une demande confidentielle urgente attend un appel' else coalesce(r.numero || ' · ', '') || 'Urgence : personne n''a encore appelé (' || duree || ')' end,
          null, '/admin#demande/' || r.numero, 'moteur:escalade:dir:' || r.id, 2::smallint, coalesce(r.sante, false));
        update public.demande_aides set escalade_direction_le = now() where id = r.id;
        n_dir := n_dir + 1;
      end if;
      if r.escalade_presidence_le is null and public._moteur_plus_heures(r.objectif_reponse_le, interval '4 hours') <= maintenant then
        select coalesce(array_agg(p.id), '{}') into dest from public.profils p
         where p.fonction_bureau in ('president','vice_president') and p.statut is distinct from 'suspendue' and p.sortie_le is null and p.decede_le is null and p.efface_le is null;
        perform public.notifier(dest, 'dossier.remontee', 'Une urgence du pôle ' || pole || ' attend un appel depuis ' || duree, null, '/admin',
          'moteur:escalade:pres:' || r.id, 2::smallint, false);
        update public.demande_aides set escalade_presidence_le = now() where id = r.id;
        n_pres := n_pres + 1;
      end if;
    end loop;
  end if;
  -- 2. Réponses relues la nuit : à 8 h, message et effets ensemble, au nom de l'auteur, droits revérifiés (§ 2.8, R17)
  for r in select * from public.moteur_differes where part_le <= maintenant order by part_le loop
    c1 := current_setting('request.jwt.claims', true);
    perform set_config('request.jwt.claims', json_build_object('sub', r.auteur_id, 'role', 'authenticated')::text, true);
    perform set_config('moteur.a_8h', '1', true);
    begin
      ok := public._moteur_peut_aide(r.aide_id, 'repondre');
      if ok then
        select * into a from public.demande_aides where id = r.aide_id for update;
        if a.etat = 'terminee' then ok := false; end if;
      end if;
      if ok then
        if r.acte = 'compose' then m := public._moteur_appliquer_compose(a, r.charge);
        elsif r.acte = 'compte_rendu' then m := public._moteur_appliquer_appel(a, r.charge);
        else
          perform set_config('request.jwt.claims', coalesce(c1, ''), true);
          perform set_config('request.jwt.claims', json_build_object('sub', r.auteur_id, 'role', 'authenticated')::text, true);
          m := (public.envoyer_premier_retour(r.aide_id, r.charge->>'texte', (select array_agg(z) from jsonb_array_elements_text(r.charge->'cartes') z), r.charge->'prochaine')->>'message_id')::uuid;
        end if;
        n_env := n_env + 1;
      else
        perform public.notifier(array[r.auteur_id], 'demande.note', 'Votre réponse programmée n''est pas partie', 'Vous ne pouvez plus répondre pour cette aide.',
          '/admin', 'moteur:differe:abandon:' || r.id, 1::smallint, true);
        n_aband := n_aband + 1;
      end if;
      delete from public.moteur_differes where id = r.id;
    exception when others then
      raise log 'moteur_tache : réponse programmée % : %', r.id, sqlerrm;
      perform set_config('request.jwt.claims', '', true);
      perform public.notifier(array[r.auteur_id], 'demande.note', 'Votre réponse programmée n''est pas partie', left(sqlerrm, 200), '/admin', 'moteur:differe:erreur:' || r.id, 1::smallint, true);
      delete from public.moteur_differes where id = r.id;
      n_aband := n_aband + 1;
    end;
    perform set_config('moteur.a_8h', '', true);
    perform set_config('request.jwt.claims', coalesce(c1, ''), true);
  end loop;
  -- 3. Relais : une tâche acceptée par quelqu'un qui n'est plus dans l'équipe du pôle revient au pôle (MD46, m5)
  for r in select a2.*, d.numero, x.titre from public.accompagnement a2 join public.demande_aides x on x.id = a2.aide_id join public.demandes d on d.id = a2.demande_id
            where a2.type = 'relais' and a2.etat = 'a_faire' and a2.relais_statut = 'accepte' and a2.responsable_id is not null
              and not exists (select 1 from public.pole_membres m where m.profil_id = a2.responsable_id and m.pole_id = a2.pole_relais
                                and m.fonction in ('responsable','adjoint','charge_mission')) loop
    update public.accompagnement set relais_statut = 'envoye', responsable_id = null where id = r.id;
    perform public.notifier(public.destinataires_pole(r.pole_relais, false), 'demande.relais', coalesce(r.numero || ' · ', '') || 'Relais à reprendre : ' || r.titre,
      null, '/admin#demande/' || r.numero, 'moteur:relais:reprise:' || r.id || ':' || extract(epoch from now())::bigint, 1::smallint, false);
  end loop;
  -- 4. Contrôle du cache de la barre (R8, MD42)
  for r in select x.id, x.pct from public.demande_aides x join public.demandes d on d.id = x.demande_id where d.moteur = 2 and x.etat <> 'terminee' loop
    if r.pct is distinct from (public.barre_aide(r.id)->>'pct')::int then
      raise log 'moteur_tache : barre recalculée pour %', r.id;
      perform set_config('moteur.recul', 'variante', true);
      perform public._moteur_recalculer(r.id);
      perform set_config('moteur.recul', '', true);
      n_cache := n_cache + 1;
    end if;
  end loop;
  return jsonb_build_object('escalade_direction', n_dir, 'escalade_presidence', n_pres, 'reponses_8h', n_env, 'abandonnees', n_aband, 'cache', n_cache);
end $$;

-- =================================================================================================== L. Droits
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname like '\_moteur\_%' or p.proname in ('barre_aide','deposer_aide','repondre_carte','famille_c_est_fait','donner_avis','espace_moteur',
                 'ma_journee_moteur','envoyer_premier_retour','envoyer_message_compose','noter_appel','noter_ligne','accuser_reception','envoyer_carte',
                 'franchir_etape','piece_a_refaire','ranger_piece','changer_variante','ajouter_aide','regler_urgence','annuler_differe','cloturer_aide','apercu_cloture',
                 'ouvrir_demande_sante','moteur_tache'))
            and p.proname not in ('_moteur_lit_catalogue','_moteur_marqueurs','_moteur_textes','_moteur_contient','_moteur_texte_envoyable') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end $$;
grant execute on function public.deposer_aide(text, int, jsonb, text, uuid, jsonb, boolean), public.repondre_carte(uuid, text),
  public.famille_c_est_fait(uuid, text), public.donner_avis(uuid, text), public.espace_moteur(uuid), public.ma_journee_moteur(),
  public.envoyer_premier_retour(uuid, text, text[], jsonb), public.envoyer_message_compose(uuid, text[], text, jsonb, jsonb, text[]),
  public.noter_appel(uuid, boolean, jsonb, text[], jsonb, text[]), public.noter_ligne(uuid, text), public.accuser_reception(uuid),
  public.envoyer_carte(uuid, text, text, text), public.franchir_etape(uuid, text, text, uuid, text), public.piece_a_refaire(uuid, text, text),
  public.ranger_piece(uuid, uuid, text), public.changer_variante(uuid, text), public.ajouter_aide(uuid, text, int, uuid),
  public.regler_urgence(uuid, text, text), public.annuler_differe(uuid), public.cloturer_aide(uuid, text, text), public.apercu_cloture(uuid, text, text), public.ouvrir_demande_sante(uuid)
  to authenticated;
-- lues par les politiques (évaluées pour authenticated) et par les déclencheurs invoqués par l'API
grant execute on function public._moteur_mes_demandes(), public._moteur_mes_relais() to authenticated;
grant execute on function public._moteur_trg_api_message(), public._moteur_trg_garde_demande(), public._moteur_trg_barre() to authenticated;

-- =================================================================================================== M. La tâche planifiée
select cron.schedule('dk-moteur', '*/15 * * * *', 'select public.moteur_tache()');

do $$ begin
  if exists (select 1 from _cible c where pg_temp.emp(c.nom) <> c.emp) or pg_temp.pol('demandes', 'i_demandes') <> '6222b87b' then
    raise exception 'moteur_m1 : empreintes finales inattendues : %', (select string_agg(c.nom || '=' || pg_temp.emp(c.nom), ', ') from _cible c where pg_temp.emp(c.nom) <> c.emp);
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.oid in (select oid from pg_proc where proname in (select nom from _cible))
               and has_function_privilege('anon', p.oid, 'execute')) then raise exception 'moteur_m1 : une fonction du moteur est ouverte au visiteur'; end if;
  raise notice 'moteur_m1 : appliqué (% fonctions nouvelles, % modifiées, 6 tables, tâche dk-moteur).', (select count(*) from _cible where nom not in (select nom from _depart)), (select count(*) from _depart);
end $$;
