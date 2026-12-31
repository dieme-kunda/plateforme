-- =====================================================================================================================
--  moteur_m0.sql — Lot M0 du moteur des demandes : le catalogue des fiches (MOTEUR-DEMANDES-CONCEPTION v2, § 1, § 6.2).
--    - tables fiches_route, catalogue_aides, fiches_publications (RLS ; aucune écriture par l'API) ;
--    - un seul validateur, en SQL : _fiche_erreurs (V1–V17, V21, V23, V24, V25 : palier qui dit un résultat) et _catalogue_erreurs (V1, V4, V6, V17, V22),
--      appelés par les déclencheurs zz_fiche_controle et zz_catalogue_controle ; format : catalogue/FORMAT-NOTES.md ;
--    - publier_fiche, publier_catalogue (planificateur seulement), fiche_famille, fiche_equipe, catalogue_depot ;
--    - le service « logement » (pôle Solidarité) ; « Fonder un foyer » et « Papiers français » inactifs (parcours, guides).
--  Base : production + étape 4 + 6c + paquet 5 (+ M1a, indépendant). Une transaction ; garde ; rejouable ; retour : moteur_m0.retour_arriere.sql.
-- =====================================================================================================================
create or replace function pg_temp.emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
create temp table _cible (nom text primary key, emp text) on commit drop;
insert into _cible values
      ('_catalogue_erreurs','903a302a'),
      ('_catalogue_trg_controle','0ad84923'),
      ('_fiche_erreurs','859380c2'),
      ('_fiche_trg_controle','908bc7fc'),
      ('_moteur_contient','71b95e26'),
      ('_moteur_lit_catalogue','77f39fb1'),
      ('_moteur_marqueurs','87f6b6fa'),
      ('_moteur_texte_envoyable','b0b12d8e'),
      ('_moteur_textes','d139f268'),
      ('catalogue_depot','65b8be83'),
      ('fiche_equipe','7bc6725a'),
      ('fiche_famille','d14231bd'),
      ('publier_catalogue','4fa8b56b'),
      ('publier_fiche','1804b404');

do $garde$ begin if (to_regclass('public.fiches_route') is not null
        and not exists (select 1 from _cible c where pg_temp.emp(c.nom) <> c.emp)) then raise exception 'moteur_m0 : déjà appliqué, arrêt (mise en ligne attendue sur état neuf)'; end if; end $garde$;
do $$
declare e text := '';
begin
  if to_regclass('public.fiches_route') is not null then
    if exists (select 1 from _cible c where pg_temp.emp(c.nom) <> c.emp) then
      e := e || ' catalogue présent mais différent :' || (select string_agg(c.nom || '=' || pg_temp.emp(c.nom), ', ') from _cible c where pg_temp.emp(c.nom) <> c.emp);
    end if;
  else
    if (select count(*) from public.poles) <> 8 then e := e || ' 8 pôles attendus ;'; end if;
    if exists (select 1 from public.services where id = 'logement') then e := e || ' service logement déjà là ;'; end if;
    if (select count(*) from public.parcours where cle in ('famille:fonder_un_foyer','demarches:papiers') and actif) <> 2 then e := e || ' parcours foyer/papiers non actifs ;'; end if;
    if (select count(*) from public.guides where cle in ('famille:fonder_un_foyer','demarches:papiers') and actif) <> 2 then e := e || ' guides foyer/papiers non actifs ;'; end if;
    if exists (select 1 from _cible c where pg_temp.emp(c.nom) <> 'absente') then e := e || ' fonctions du catalogue déjà présentes ;'; end if;
    if pg_temp.emp('_appelant') <> 'ac991926' or pg_temp.emp('_bo_garde_texte') <> 'e4311208' or pg_temp.emp('_bo_promet_objet') <> 'd2bdbcde'
       or pg_temp.emp('_coffre_question_interdite') <> 'f9cc5954' or pg_temp.emp('porte_la_carte') <> 'f760c7ac' or pg_temp.emp('est_presidence') <> '49e09e9c' then
      e := e || ' fonctions lues modifiées ;'; end if;
  end if;
  if e <> '' then raise exception 'moteur_m0 : état inattendu, rien n''est appliqué :%', e; end if;
end $$;
-- ------------------------------------------------------------------------------------------------ 1. Service logement
insert into public.services (id, nom, description, pole_id, confidentiel, ordre, ouvert_sans_carte)
values ('logement', 'Logement', 'Logement social, logement privé, loyers en retard, pas de toit ce soir', 'solidarite', false, 2, false);

-- « Fonder un foyer » et « Papiers français » sortent des demandes (conception § 3.2) : parcours et guides inactifs
update public.parcours set actif = false where cle in ('famille:fonder_un_foyer', 'demarches:papiers');
update public.guides   set actif = false where cle in ('famille:fonder_un_foyer', 'demarches:papiers');

-- ------------------------------------------------------------------------------------------------ 2. Tables du catalogue
create table public.fiches_route (
  cle         text     not null check (cle ~ '^(MIN|MIN_SANTE|[A-Z]{1,3}[0-9]{1,2})$'),
  version     integer  not null check (version >= 1),
  statut      text     not null default 'publiee' check (statut in ('publiee','remplacee','retiree')),
  pole_id     text     references public.poles(id),
  sante       boolean  not null default false,
  barre       boolean  not null default true,
  contenu     jsonb    not null,
  empreinte   text     not null,
  source      jsonb,
  publiee_le  timestamptz not null default now(),
  note        text check (char_length(note) <= 300),
  primary key (cle, version),
  check (pole_id is not null or cle = 'MIN')
);
create unique index fiches_route_publiee on public.fiches_route (cle) where statut = 'publiee';

create table public.catalogue_aides (
  version    integer primary key check (version >= 1),
  statut     text not null default 'publiee' check (statut in ('publiee','remplacee')),
  contenu    jsonb not null,
  empreinte  text not null,
  publiee_le timestamptz not null default now(),
  note       text check (char_length(note) <= 300));
create unique index catalogue_aides_publie on public.catalogue_aides ((true)) where statut = 'publiee';

create table public.fiches_publications (
  id bigint generated always as identity primary key,
  objet text not null check (objet in ('fiche','catalogue')),
  cle text, de integer, vers integer not null, note text, le timestamptz not null default now());

alter table public.fiches_route        enable row level security;
alter table public.catalogue_aides     enable row level security;
alter table public.fiches_publications enable row level security;   -- aucune politique : équipe technique seulement
revoke all on public.fiches_route, public.catalogue_aides, public.fiches_publications from anon, authenticated, public;
grant select on public.fiches_route, public.catalogue_aides to authenticated;

-- ------------------------------------------------------------------------------------------------ 3. Qui lit le catalogue
create or replace function public._moteur_lit_catalogue() returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  -- équipe des pôles HORS relève, compte actif ; présidence ; gouvernement (correction m1 de la revue, MD52)
  select auth.uid() is not null and public._profil_actif(auth.uid()) and (
         exists (select 1 from public.pole_membres m where m.profil_id = auth.uid()
                  and m.fonction in ('responsable','adjoint','charge_mission'))
      or public.est_presidence() or public.est_gouvernement());
$$;
create policy r_fiches_route    on public.fiches_route    for select to authenticated using ((select public._moteur_lit_catalogue()));
create policy r_catalogue_aides on public.catalogue_aides for select to authenticated using (true);

-- ------------------------------------------------------------------------------------------------ 4. Outils du validateur
-- Marqueurs de domaine (V12) : copie qui fait foi de catalogue/marqueurs.yaml.
create or replace function public._moteur_marqueurs() returns table (domaine text, mot text)
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select d, m from (values
    ('logement','HLM'),('logement','logement social'),('logement','FSL'),('logement','fonds de solidarité pour le logement'),
    ('logement','bailleur'),('logement','bailleur social'),('logement','DALO'),('logement','DAHO'),('logement','Visale'),
    ('logement','SIAO'),('logement','ADIL'),('logement','quittance'),('logement','Action Logement'),('logement','DossierFacile'),
    ('caf','CAF'),('caf','Caf'),('caf','allocations familiales'),('caf','prime d''activité'),('caf','RSA'),('caf','complément familial'),
    ('caf','prime de naissance'),('caf','allocataire'),('caf','trop-perçu'),
    ('juridique','commandement de payer'),('juridique','assignation'),('juridique','commissaire de justice'),('juridique','huissier'),
    ('juridique','injonction de payer'),('juridique','aide juridictionnelle'),('juridique','juge de l''exécution'),
    ('juridique','saisie-attribution'),('juridique','Point-justice'),('juridique','Maître Afula'),('juridique','audience'),
    ('juridique','tribunal'),('juridique','expulsion'),('juridique','saisie'),
    ('deuil','capitaine'),('deuil','défunt'),('deuil','défunte'),('deuil','inhumation'),('deuil','pompes funèbres'),('deuil','pompe funèbre'),
    ('deuil','rapatriement du corps'),('deuil','rapatriement'),('deuil','obsèques'),('deuil','40 jours'),('deuil','acte de décès'),
    ('deuil','enterrement'),('deuil','condoléances'),('deuil','deuil'),('deuil','décès'),
    ('mariage','acte de mariage'),('mariage','dot'),('mariage','salle des fêtes'),('mariage','fiançailles'),('mariage','mariage'),
    ('mariage','publication des bans'),('mariage','mariage coutumier'),
    ('naissance','baptême'),('naissance','déclaration de naissance'),('naissance','nouveau-né'),
    ('sante','certificat médical'),('sante','MDPH'),('sante','hospitalisation'),('sante','ordonnance médicale'),('sante','carte Vitale'),
    ('sante','C2S'),('sante','ameli'),('sante','complémentaire santé'),('sante','APA'),('sante','médecin traitant'),('sante','carte d''accord'),
    ('emploi','France Travail'),('emploi','entretien d''embauche'),('emploi','prud''hommes'),('emploi','licenciement'),('emploi','CV'),
    ('scolarite','harcèlement scolaire'),('scolarite','CIO'),('scolarite','Parcoursup'),('scolarite','inscription scolaire'),
    ('retraite','retraite'),('retraite','réversion'),('retraite','ASPA'),('retraite','certificat de vie'),('retraite','Carsat'),
    ('impots','impots.gouv'),('energie','chèque énergie')) v(d, m);
$$;

-- Toutes les chaînes d'un document, avec leur chemin ; les clés de premier niveau de p_exclure sont sautées.
create or replace function public._moteur_textes(c jsonb, p_exclure text[] default '{}') returns table (chemin text, texte text)
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  with recursive w(chemin, v) as (
    select e.key, e.value from jsonb_each(case when jsonb_typeof(c) = 'object' then c else '{}'::jsonb end) e
     where not (e.key = any(coalesce(p_exclure, '{}')))
    union all
    select w.chemin || x.k, x.v from w cross join lateral (
        select '.' || e.key as k, e.value as v from jsonb_each(case when jsonb_typeof(w.v) = 'object' then w.v else '{}'::jsonb end) e
        union all
        select '[' || (o.n - 1) || ']', o.value from jsonb_array_elements(case when jsonb_typeof(w.v) = 'array' then w.v else '[]'::jsonb end)
               with ordinality o(value, n)) x)
  select chemin, v #>> '{}' from w where jsonb_typeof(v) = 'string';
$$;

-- Un mot ou une expression, mot entier, liens retirés ; un sigle (tout en majuscules, ou « Caf ») respecte la casse.
create or replace function public._moteur_contient(p_texte text, p_mot text) returns boolean
language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select case when p_mot = upper(p_mot) or p_mot = 'Caf'
              then regexp_replace(coalesce(p_texte, ''), 'https?://\S+', ' ', 'g')
                   ~ ('(^|[^[:alnum:]_])' || regexp_replace(p_mot, '([.()+*?\[\]{}^$|\\])', '\\\1', 'g') || '($|[^[:alnum:]_])')
              else lower(regexp_replace(coalesce(p_texte, ''), 'https?://\S+', ' ', 'g'))
                   ~ ('(^|[^[:alnum:]_])' || regexp_replace(lower(p_mot), '([.()+*?\[\]{}^$|\\])', '\\\1', 'g') || '($|[^[:alnum:]_])') end;
$$;

-- null si le texte passe les gardes de l'envoi de la production (V23, M9), sinon la raison.
create or replace function public._moteur_texte_envoyable(p text) returns text
language plpgsql stable set search_path = pg_catalog, public, pg_temp as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  begin perform public._bo_garde_texte(p); exception when others then return 'garde : ' || sqlerrm; end;
  begin if public._bo_promet_objet(p) then return 'promet une pièce jointe (« je vous envoie… »)'; end if; exception when others then return sqlerrm; end;
  begin if public._coffre_question_interdite(p) then return 'question interdite'; end if; exception when others then return sqlerrm; end;
  return null;
end $$;

-- ------------------------------------------------------------------------------------------------ 5. Le validateur des fiches
create or replace function public._fiche_erreurs(c jsonb) returns text[]
language plpgsql stable set search_path = pg_catalog, public, pg_temp as $f$
declare
  e text[] := '{}';
  cle text := c->>'cle'; barre boolean; sante boolean; minimale boolean;
  q jsonb; v jsonb; et jsonb; l jsonb; b jsonb; a jsonb; p jsonb; x text; t record;
  etapes_ids text[] := '{}'; lignes_ids text[]; actions_ids text[]; passages_ids text[]; questions_ids text[];
  prev int; pal int; tr text; rang int; rang_prev int; ech_max int; a_dossier boolean; nb int; compte_hors_depot boolean; une_compte boolean;
  ligne_depot text := c #>> '{depot,piece,ligne}';
  natures text[] := array['identite','rib','justificatif','courrier','contrat','preuve','etat_civil','formulaire','information','medical','autre'];
  familles text[] := array['premier_contact','il_vous_manque','voici_le_lien','rendez_vous','c_est_fait','rappel','prochaine','info','alerte','relais','trouve','fin'];
  gestes text[] := array['maison','personne_se_connecte','personne_se_connecte_puis_maison','personne_signe','personne_appelle_115','personne_accepte_accord','geste_legal'];
  champs text[] := array['prenom','accompagnante','pole','objectif','jour','heure','lieu','date','liste','lignes_manquantes','action.lien',
                         'prochaine.action','prochaine.qui','prochaine.le','foyer.taille','organisme','rappel_le','aide','phrase'];
  interdits text[] := array['nationalité','titre de séjour','récépissé de titre','pays de naissance','religion','guide religieux',
                            'mot de passe','code secret','code pin','code confidentiel','dot','première déclaration en France'];
  cles_connues text := '^(L[1-7]|D0|C[1-6]|S[1-3]|R[1-5]|I[1-3]|H[12]|E[12]|K1|J[1-8]|FA[0-8]|P[1-4]|CU[0-2]|M[12]|F([1-9]|1[01])|BQ[0-9]|AS[0-9]|AT[0-9]|PA0|CE0|MIN|MIN_SANTE)$';
  autorises text[];
  preuves_tranche jsonb := '{"recue":["depot"],"echange":["message","appel_joint","compte_rendu"],"dossier":["dossier","compte_rendu","ligne"],
                             "demarches":["piece","ligne","reponse_oui","rdv_passe","compte_rendu"],"terminee":["cloture"]}';
  ordre_tranche jsonb := '{"recue":1,"echange":2,"dossier":3,"demarches":4,"terminee":5}';
  envoyes jsonb;
begin
  if c is null or jsonb_typeof(c) <> 'object' then return array['V1 : la fiche n''est pas un objet JSON']; end if;
  minimale := cle in ('MIN','MIN_SANTE');
  -- ---------------------------------------------------------------- V1 schéma
  if cle is null or cle !~ '^(MIN|MIN_SANTE|[A-Z]{1,3}[0-9]{1,2})$' then e := array_append(e, 'V1 : clé absente ou mal formée'::text); end if;
  if coalesce(c->>'schema', '') <> '1' then e := array_append(e, 'V1 : schema doit valoir 1'::text); end if;
  if jsonb_typeof(c->'titre') is distinct from 'string' and not (minimale and jsonb_typeof(c->'titre') = 'null') then
    e := array_append(e, 'V1 : titre absent'::text);
  elsif char_length(c->>'titre') > 80 then e := array_append(e, 'V1 : titre de plus de 80 caractères'::text); end if;
  if char_length(c->>'phrase') > 300 then e := array_append(e, 'V1 : phrase de plus de 300 caractères'::text); end if;
  if c->>'pole' is null then
    if cle is distinct from 'MIN' then e := array_append(e, 'V1 : pôle absent (seule MIN prend le pôle de la tuile)'::text); end if;
  elsif not exists (select 1 from public.poles where id = c->>'pole') then e := array_append(e, ('V1 : pôle inconnu : ' || (c->>'pole'))::text); end if;
  if coalesce(c->>'domaine', '') = '' then e := array_append(e, 'V1 : domaine absent'::text); end if;
  if jsonb_typeof(c->'sante') is distinct from 'boolean' then e := array_append(e, 'V1 : sante doit être vrai ou faux'::text); end if;
  if jsonb_typeof(c->'barre') is distinct from 'boolean' then e := array_append(e, 'V1 : barre doit être vrai ou faux'::text); end if;
  barre := coalesce((c->>'barre')::boolean, true); sante := coalesce((c->>'sante')::boolean, false);
  if coalesce(c #>> '{urgence,defaut}', '') not in ('rouge','orange','vert') then e := array_append(e, 'V1 : urgence.defaut doit être rouge, orange ou vert'::text); end if;
  if jsonb_typeof(c->'depot') is distinct from 'object' then e := array_append(e, 'V1 : depot absent'::text); end if;
  if jsonb_typeof(c #> '{depot,questions}') is distinct from 'array' then e := array_append(e, 'V1 : depot.questions doit être une liste'::text); end if;
  if jsonb_typeof(c->'variantes') is distinct from 'array' or jsonb_array_length(c->'variantes') = 0 then e := array_append(e, 'V1 : au moins une variante'::text); end if;
  if jsonb_typeof(c->'dossier') is distinct from 'array' then e := array_append(e, 'V1 : dossier doit être une liste (vide permise)'::text); end if;
  if jsonb_typeof(c->'blocs') is distinct from 'array' then e := array_append(e, 'V1 : blocs doit être une liste'::text); end if;
  if cle = 'MIN_SANTE' and jsonb_typeof(c #> '{accord_sante,texte}') is distinct from 'string' then
    e := array_append(e, 'V1 : MIN_SANTE exige accord_sante.texte'::text); end if;
  if cle = 'MIN_SANTE' and not sante then e := array_append(e, 'V1 : MIN_SANTE doit avoir sante: true'::text); end if;
  if cardinality(e) > 0 then return e; end if;   -- la suite suppose la structure

  for q in select * from jsonb_array_elements(c #> '{depot,questions}') loop
    if coalesce(q->>'id', '') = '' or jsonb_typeof(q->'texte') is distinct from 'string' then e := array_append(e, 'V1 : une question du dépôt sans id ou sans texte'::text);
    elsif char_length(q->>'texte') > 300 then e := array_append(e, ('V1 : question ' || (q->>'id') || ' trop longue')::text); end if;
    if jsonb_typeof(q->'choix') = 'array' and exists (select 1 from jsonb_array_elements(q->'choix') z where jsonb_typeof(z) <> 'string' or char_length(z #>> '{}') > 200) then
      e := array_append(e, ('V1 : question ' || coalesce(q->>'id','?') || ' : choix non textuel ou trop long')::text); end if;
  end loop;
  for v in select * from jsonb_array_elements(c->'variantes') loop
    if coalesce(v->>'id', '') = '' or jsonb_typeof(v->'etapes') is distinct from 'array' or jsonb_array_length(v->'etapes') = 0 then
      e := array_append(e, 'V1 : une variante sans id ou sans étapes'::text); continue; end if;
    for et in select * from jsonb_array_elements(v->'etapes') loop
      if coalesce(et->>'id', '') = '' or coalesce(et->>'nom', '') = '' then e := array_append(e, ('V1 : variante ' || (v->>'id') || ' : étape sans id ou sans nom')::text); end if;
      etapes_ids := etapes_ids || coalesce(et->>'id', '');
      if et ? 'preuve' and jsonb_typeof(et->'preuve') <> 'array' then e := array_append(e, ('V1 : étape ' || coalesce(et->>'id','?') || ' : preuve doit être une liste')::text); end if;
    end loop;
  end loop;
  for l in select * from jsonb_array_elements(c->'dossier') loop
    if coalesce(l->>'id', '') = '' or coalesce(l->>'nom', '') = '' then e := array_append(e, 'V1 : une ligne du dossier sans id ou sans nom'::text); end if;
    if not coalesce(l->>'nature', 'autre') = any(natures) then e := array_append(e, ('V1 : ligne ' || coalesce(l->>'id','?') || ' : nature inconnue ' || (l->>'nature'))::text); end if;
    if l ? 'va' and not (l->>'va') = any(array['M','S','aucun']) then e := array_append(e, ('V1 : ligne ' || coalesce(l->>'id','?') || ' : va doit être M, S ou aucun')::text); end if;
    if jsonb_typeof(l->'obligatoire') is distinct from 'boolean' then e := array_append(e, ('V1 : ligne ' || coalesce(l->>'id','?') || ' : obligatoire doit être vrai ou faux')::text); end if;
  end loop;
  for b in select * from jsonb_array_elements(c->'blocs') loop
    if coalesce(b->>'id', '') = '' then e := array_append(e, 'V1 : un bloc sans id'::text); end if;
    if not coalesce(b->>'famille', '') = any(familles) then e := array_append(e, ('V1 : bloc ' || coalesce(b->>'id','?') || ' : famille inconnue ' || coalesce(b->>'famille','(vide)'))::text); end if;
    if jsonb_typeof(b->'texte') is distinct from 'string' or btrim(b->>'texte') = '' then e := array_append(e, ('V1 : bloc ' || coalesce(b->>'id','?') || ' sans texte')::text);
    elsif char_length(b->>'texte') > 1200 then e := array_append(e, ('V1 : bloc ' || (b->>'id') || ' : texte de plus de 1 200 caractères')::text); end if;
    if b ? 'texte_nuit' and (jsonb_typeof(b->'texte_nuit') is distinct from 'string' or char_length(b->>'texte_nuit') > 1200 or btrim(b->>'texte_nuit') = '') then
      e := array_append(e, ('V1 : bloc ' || coalesce(b->>'id','?') || ' : texte_nuit vide ou trop long')::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V2, V3
  if jsonb_array_length(c #> '{depot,questions}') > 3 then e := array_append(e, 'V2 : plus de 3 questions au dépôt'::text); end if;
  for q in select * from jsonb_array_elements(c #> '{depot,questions}') loop
    if jsonb_typeof(q->'choix') = 'array' and jsonb_array_length(q->'choix') > 0 then
      if not exists (select 1 from jsonb_array_elements_text(q->'choix') z where z ~* '^je ne sais (pas|plus)') and not coalesce((q->>'facultative')::boolean, false) then
        e := array_append(e, ('V2 : question ' || (q->>'id') || ' sans « Je ne sais pas »')::text); end if;
    elsif not coalesce((q->>'facultative')::boolean, false) and not coalesce((q #>> '{saisie,facultative}')::boolean, false) then
      e := array_append(e, ('V2 : question ' || (q->>'id') || ' à saisie non facultative')::text);
    end if;
  end loop;
  if jsonb_array_length(coalesce(c #> '{premier_retour,cartes}', '[]')) > 3 then e := array_append(e, 'V3 : plus de 3 cartes au premier retour'::text); end if;

  -- ---------------------------------------------------------------- V4 ids uniques
  select array_agg(z->>'id') into questions_ids from jsonb_array_elements(c #> '{depot,questions}') z;
  select array_agg(z->>'id') into lignes_ids from jsonb_array_elements(c->'dossier') z;
  select array_agg(z->>'id') into actions_ids from jsonb_array_elements(coalesce(c->'actions','[]')) z;
  select array_agg(z->>'id') into passages_ids from jsonb_array_elements(coalesce(c->'passage_main','[]')) z where z ? 'id';
  for t in select 'questions' as quoi, questions_ids as l
           union all select 'lignes', lignes_ids union all select 'actions', actions_ids
           union all select 'blocs', (select array_agg(z->>'id') from jsonb_array_elements(c->'blocs') z)
           union all select 'variantes', (select array_agg(z->>'id') from jsonb_array_elements(c->'variantes') z)
           union all select 'cartes', (select array_agg(y.z->>'id') from (select jsonb_array_elements(coalesce(c #> '{premier_retour,cartes}','[]')) z
                                        union all select jsonb_array_elements(coalesce(c #> '{premier_retour,a_l_appel}','[]'))) y)
           union all select 'passages', passages_ids loop
    if (select count(u) <> count(distinct u) from unnest(coalesce(t.l, '{}')) u) then e := array_append(e, ('V4 : id en double dans ' || t.quoi)::text); end if;
  end loop;
  for v in select * from jsonb_array_elements(c->'variantes') loop
    if (select count(*) <> count(distinct z->>'id') from jsonb_array_elements(v->'etapes') z) then e := array_append(e, ('V4 : étape en double dans la variante ' || (v->>'id'))::text); end if;
  end loop;
  questions_ids := coalesce(questions_ids, '{}'); lignes_ids := coalesce(lignes_ids, '{}'); actions_ids := coalesce(actions_ids, '{}'); passages_ids := coalesce(passages_ids, '{}');

  -- ---------------------------------------------------------------- V5 références internes
  if ligne_depot is not null and not ligne_depot = any(lignes_ids) then e := array_append(e, ('V5 : la pièce du dépôt cite une ligne absente : ' || ligne_depot)::text); end if;
  for p in select * from jsonb_array_elements(coalesce(c #> '{urgence,regles}', '[]')) loop
    if coalesce(p->>'niveau', '') not in ('rouge','orange','vert') then e := array_append(e, 'V1 : une règle d''urgence sans niveau valide'::text); end if;
    if p #>> '{si,question}' is not null and not (p #>> '{si,question}') = any(questions_ids) then e := array_append(e, ('V5 : règle d''urgence vers une question absente : ' || (p #>> '{si,question}'))::text); end if;
  end loop;
  for q in select * from jsonb_array_elements(c #> '{depot,questions}') loop
    if q #>> '{si,question}' is not null and not (q #>> '{si,question}') = any(questions_ids) then e := array_append(e, ('V5 : question ' || (q->>'id') || ' : condition vers une question absente')::text); end if;
  end loop;
  for v in select * from jsonb_array_elements(c->'variantes') loop
    if v #>> '{si,question}' is not null and not (v #>> '{si,question}') = any(questions_ids) then e := array_append(e, ('V5 : variante ' || (v->>'id') || ' : condition vers une question absente')::text); end if;
    for et in select * from jsonb_array_elements(v->'etapes') loop
      for x in select jsonb_array_elements_text(coalesce(et->'preuve', '[]')) loop
        if x like 'ligne:%' and not substr(x, 7) = any(lignes_ids) then e := array_append(e, ('V5 : étape ' || (et->>'id') || ' : preuve vers une ligne absente ' || x)::text); end if;
      end loop;
      if et->>'action' is not null and not (et->>'action') = any(actions_ids) then e := array_append(e, ('V5 : étape ' || (et->>'id') || ' : action absente')::text); end if;
    end loop;
  end loop;
  for l in select * from jsonb_array_elements(c->'dossier') loop
    if l->>'preuve_de' is not null and not (l->>'preuve_de') = any(etapes_ids) then e := array_append(e, ('V5 : ligne ' || (l->>'id') || ' : preuve_de vers une étape absente')::text); end if;
  end loop;
  for b in select * from jsonb_array_elements(c->'blocs') loop
    if b->>'etape' is not null and not (b->>'etape') = any(etapes_ids) then e := array_append(e, ('V5 : bloc ' || (b->>'id') || ' : étape absente ' || (b->>'etape'))::text); end if;
    if b->>'action' is not null and not (b->>'action') = any(actions_ids) then e := array_append(e, ('V5 : bloc ' || (b->>'id') || ' : action absente ' || (b->>'action'))::text); end if;
    if b->>'passage' is not null and not (b->>'passage') = any(passages_ids) then e := array_append(e, ('V5 : bloc ' || (b->>'id') || ' : passage absent ' || (b->>'passage'))::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V6 renvois vers une autre fiche
  for x in select y.z from (
      select jsonb_array_elements(coalesce(c->'passage_main','[]')) #>> '{vers,fiche}' as z
      union all select jsonb_array_elements_text(coalesce(p2 #> '{vers,fiches}', '[]')) from jsonb_array_elements(coalesce(c->'passage_main','[]')) p2
      union all select jsonb_array_elements(coalesce(c #> '{premier_retour,a_l_appel}','[]'))->>'ouvre') y where y.z is not null loop
    if x !~ cles_connues and not exists (select 1 from public.fiches_route r where r.cle = x and r.statut = 'publiee') then
      e := array_append(e, ('V6 : renvoi vers une clé inconnue : ' || x)::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V7, V8 barre
  -- (arbitrage du 31/12) une ligne qui compte sans étape Dossier ne pèse rien dans la barre : ce n'est pas un refus
  compte_hors_depot := exists (select 1 from jsonb_array_elements(c->'dossier') z
                                where coalesce((z->>'compte')::boolean, (z->>'obligatoire')::boolean, false) and (z->>'id') is distinct from ligne_depot);
  une_compte := exists (select 1 from jsonb_array_elements(c->'dossier') z where coalesce((z->>'compte')::boolean, (z->>'obligatoire')::boolean, false));
  for l in select * from jsonb_array_elements(c->'dossier') loop
    if l ? 'compte' and (l->>'compte')::boolean is distinct from coalesce((l->>'obligatoire')::boolean, false) then
      e := array_append(e, ('V7 : ligne ' || (l->>'id') || ' : compte doit suivre obligatoire')::text); end if;
  end loop;
  for v in select * from jsonb_array_elements(c->'variantes') loop
    if not barre then
      if exists (select 1 from jsonb_array_elements(v->'etapes') z where z ? 'palier' or z ? 'tranche') then
        e := array_append(e, ('V8 : fiche sans barre avec des paliers (variante ' || (v->>'id') || ')')::text); end if;
      continue;
    end if;
    prev := 0; rang_prev := 0; ech_max := null; a_dossier := false; nb := jsonb_array_length(v->'etapes');
    for et in select * from jsonb_array_elements(v->'etapes') loop
      if jsonb_typeof(et->'palier') is distinct from 'number' or et->>'tranche' is null or not (ordre_tranche ? (et->>'tranche')) then
        e := array_append(e, format('V7 : %s/%s sans palier ou sans tranche valide', v->>'id', et->>'id')::text); continue; end if;
      pal := (et->>'palier')::int; tr := et->>'tranche'; rang := (ordre_tranche->>tr)::int;
      if pal <= prev then e := array_append(e, format('V7 : %s/%s palier non croissant', v->>'id', et->>'id')::text); end if;
      if rang < rang_prev then e := array_append(e, format('V7 : %s/%s tranche dans le désordre', v->>'id', et->>'id')::text); end if;
      if tr = 'echange' then
        if pal > 20 then e := array_append(e, format('V7 : %s/%s hors de la tranche Échange (≤ 20)', v->>'id', et->>'id')::text); end if;
        ech_max := pal;
      elsif tr = 'dossier' then
        a_dossier := true;
        if pal <> 50 then e := array_append(e, format('V7 : %s/%s : la tranche Dossier finit à 50', v->>'id', et->>'id')::text); end if;
      elsif tr = 'demarches' then
        if pal > 90 or pal <= (case when a_dossier then 50 else 20 end) then
          e := array_append(e, format('V7 : %s/%s hors de la tranche Démarches (%s–90)', v->>'id', et->>'id', case when a_dossier then 50 else 20 end)::text); end if;
      end if;
      for x in select jsonb_array_elements_text(coalesce(et->'preuve', '[]')) loop
        if not (split_part(x, ':', 1) = any(array['depot','message','appel_joint','compte_rendu','dossier','piece','ligne','reponse_oui','rdv_passe','cloture'])) then
          e := array_append(e, format('V7 : %s/%s preuve inconnue %s', v->>'id', et->>'id', x)::text);
        elsif not (preuves_tranche->tr) ? split_part(x, ':', 1) then
          e := array_append(e, format('V7 : %s/%s la preuve « %s » n''est pas permise dans la tranche %s', v->>'id', et->>'id', x, tr)::text);
        end if;
      end loop;
      if jsonb_array_length(coalesce(et->'preuve', '[]')) = 0 then e := array_append(e, format('V7 : %s/%s sans preuve', v->>'id', et->>'id')::text); end if;
      prev := pal; rang_prev := rang;
    end loop;
    if (v #>> '{etapes,0,id}') is distinct from 'recue' or (v #>> '{etapes,0,palier}') is distinct from '10' then
      e := array_append(e, format('V7 : %s doit commencer par « recue » à 10', v->>'id')::text); end if;
    if (v->'etapes'->(nb - 1)->>'id') is distinct from 'terminee' or (v->'etapes'->(nb - 1)->>'palier') is distinct from '100' then
      e := array_append(e, format('V7 : %s doit finir par « terminee » à 100', v->>'id')::text); end if;
    if ech_max is not null and ech_max <> 20 then e := array_append(e, format('V7 : %s : la tranche Échange finit à 20', v->>'id')::text); end if;
    if a_dossier and not une_compte then e := array_append(e, format('V7 : %s : étape Dossier sans aucune ligne qui compte', v->>'id')::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V9, V10, V24 dossier et coffre
  for l in select * from jsonb_array_elements(c->'dossier') loop
    if (l->>'nature') in ('identite','rib')
       and (coalesce(l->>'va', 'S') = 'M' or coalesce((l->>'m_si_maison_depose')::boolean, false) or (l->>'id') = ligne_depot)
       and not coalesce((l->>'exige_par_service')::boolean, false) then
      e := array_append(e, ('V9 : ligne ' || (l->>'id') || ' : identité ou RIB au coffre sans exige_par_service')::text); end if;
    if (select bool_or(public._moteur_contient(coalesce(l->>'nom','') || ' ' || coalesce(l->>'pourquoi','') || ' ' || coalesce(l->>'nature',''), w))
          from unnest(array['titre de séjour','récépissé de titre','nationalité','titre de sejour']) w) then
      e := array_append(e, ('V9 : ligne ' || (l->>'id') || ' : titre de séjour, récépissé ou nationalité interdit au dossier')::text); end if;
    if (l->>'nature') = 'medical' and not sante then e := array_append(e, ('V10 : ligne ' || (l->>'id') || ' : pièce médicale dans une fiche hors santé')::text); end if;
    if coalesce((l->>'obligatoire')::boolean, false) and (not l ? 'va' or not (l->>'va') = any(array['M','S','aucun'])) then
      e := array_append(e, ('V24 : ligne obligatoire ' || (l->>'id') || ' sans moyen d''être cochée (va M, S ou aucun)')::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V11 questions interdites
  for t in select y.chemin, y.texte from public._moteur_textes(jsonb_build_object(
              'depot', jsonb_build_object('questions', c #> '{depot,questions}'),
              'premier_retour', jsonb_build_object('cartes', coalesce(c #> '{premier_retour,cartes}','[]'), 'a_l_appel', coalesce(c #> '{premier_retour,a_l_appel}','[]')),
              'dossier', (select coalesce(jsonb_agg(jsonb_build_object('nom', z->'nom', 'pourquoi', z->'pourquoi')), '[]') from jsonb_array_elements(c->'dossier') z))) y loop
    for x in select w from unnest(interdits) w where public._moteur_contient(t.texte, w)
                and not (t.chemin like 'dossier%' and w in ('titre de séjour','récépissé de titre','nationalité')) loop   -- V9 s'en charge
      e := array_append(e, ('V11 : question interdite (« ' || x || ' ») dans ' || t.chemin)::text);
    end loop;
  end loop;

  -- ---------------------------------------------------------------- V12 fuites vers un autre domaine
  select coalesce(array_agg(lower(z)), '{}') into autorises from jsonb_array_elements_text(coalesce(c->'mots_autorises', '[]')) z;
  for t in select m.domaine, m.mot, tx.chemin from public._moteur_marqueurs() m
             cross join lateral (select y.chemin from public._moteur_textes(c, array['passage_main','source','import','mots_autorises',
                 'mots_autorises_raisons','relecture','entete_md','cle','domaine','a_verifier','notes_equipe','mots_a_expliquer_source','relecture_afula']) y
                 where public._moteur_contient(y.texte, m.mot) limit 1) tx
            where m.domaine <> coalesce(c->>'domaine', '') and not lower(m.mot) = any(autorises) loop
    e := array_append(e, format('V12 : marqueur du domaine %s (« %s ») dans %s', t.domaine, t.mot, t.chemin)::text);
  end loop;

  -- ---------------------------------------------------------------- V13 champs ; V23 gardes de l'envoi (mêmes textes)
  envoyes := jsonb_build_object(
    'blocs', (select coalesce(jsonb_agg(jsonb_build_object('texte', z->'texte', 'texte_nuit', z->'texte_nuit')), '[]') from jsonb_array_elements(c->'blocs') z),
    'etapes', (select coalesce(jsonb_agg(jsonb_build_object('message', et2->'message', 'messages', et2->'messages')), '[]')
                 from jsonb_array_elements(c->'variantes') v2, jsonb_array_elements(v2->'etapes') et2),
    'cloture', c #> '{cloture,messages}',
    'cartes', (select coalesce(jsonb_agg(jsonb_build_object('texte', z->'texte', 'choix', z->'choix')), '[]') from jsonb_array_elements(coalesce(c #> '{premier_retour,cartes}','[]')) z),
    'passages', (select coalesce(jsonb_agg(z->'message'), '[]') from jsonb_array_elements(coalesce(c->'passage_main','[]')) z where z ? 'message'));
  for t in select y.chemin, y.texte from public._moteur_textes(envoyes || jsonb_build_object(
              'depot', c->'depot', 'premier_retour', c #> '{premier_retour,a_l_appel}', 'appel', c #> '{appel,dit}', 'accord', c->'accord_sante')) y loop
    for x in select m[1] from regexp_matches(t.texte, '\{([^{}]*)\}', 'g') m loop
      if not (x = any(champs) or x like '?%') then e := array_append(e, ('V13 : champ hors liste fermée {' || x || '} dans ' || t.chemin)::text); end if;
    end loop;
    if regexp_replace(t.texte, '\[[^\]]*\]\(', '', 'g') ~ '\[[^\]]*\]' then e := array_append(e, ('V13 : crochet [...] restant dans ' || t.chemin)::text); end if;
  end loop;
  for t in select y.chemin, y.texte from public._moteur_textes(envoyes) y loop
    x := public._moteur_texte_envoyable(t.texte);
    if x is not null then e := array_append(e, ('V23 : ' || t.chemin || ' serait refusé à l''envoi : ' || left(x, 120))::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V14 blocs (grisés compris)
  if not minimale and (jsonb_array_length(c->'blocs') < 6 or jsonb_array_length(c->'blocs') > 12) then
    e := array_append(e, ('V14 : ' || jsonb_array_length(c->'blocs') || ' blocs (il en faut de 6 à 12)')::text); end if;
  if not exists (select 1 from jsonb_array_elements(c->'blocs') z where z->>'famille' = 'prochaine') then e := array_append(e, 'V14 : aucun bloc « prochaine »'::text); end if;

  -- ---------------------------------------------------------------- V15, V16 actions
  for a in select * from jsonb_array_elements(coalesce(c->'actions', '[]')) loop
    if a::text ~ 'https?://' and a::text !~* '(v[ée]rifi[ée]e?s?( par la source)? le|consult[ée]e?s? le|"verifie_le": *"[0-9]{4}-)' then
      e := array_append(e, ('V15 : action ' || coalesce(a->>'id','?') || ' : lien sans date de vérification')::text); end if;
    if not coalesce(a->>'qui', '') = any(gestes) then e := array_append(e, ('V16 : action ' || coalesce(a->>'id','?') || ' : qui hors liste des gestes (' || coalesce(a->>'qui','vide') || ')')::text); end if;
  end loop;
  for b in select * from jsonb_array_elements(c->'blocs') loop
    if coalesce(b->>'texte', '') || coalesce(b->>'texte_nuit', '') ~ 'https?://' and b->>'action' is null then
      e := array_append(e, ('V15 : bloc ' || (b->>'id') || ' : lien qui ne vient d''aucune action de la fiche')::text); end if;
  end loop;

  -- ---------------------------------------------------------------- V17 sans carte
  if coalesce((c->>'sans_carte')::boolean, false) and cle not in ('J1','J2','L5') then
    e := array_append(e, 'V17 : sans_carte réservé à J1, J2 et L5 (P1 et le décès passent par leur tuile)'::text); end if;

  -- ---------------------------------------------------------------- V21 passage avec étape d'entrée
  for p in select * from jsonb_array_elements(coalesce(c->'passage_main','[]')) loop
    if p #>> '{vers,entree}' is null then continue; end if;
    x := coalesce(p->>'a_l_etape', p->>'depuis_etape');
    if x is not null and not x = any(etapes_ids) then e := array_append(e, ('V5 : passage : étape de départ absente ' || x)::text); continue; end if;
    v := null;
    select r.contenu into v from public.fiches_route r where r.cle = p #>> '{vers,fiche}' and r.statut = 'publiee';
    if v is not null then
      pal := null;
      select (z->>'palier')::int into pal from jsonb_array_elements(v #> '{variantes,0,etapes}') z where z->>'id' = p #>> '{vers,entree}';
      if not exists (select 1 from jsonb_array_elements(v #> '{variantes,0,etapes}') z where z->>'id' = p #>> '{vers,entree}') then
        e := array_append(e, ('V21 : l''étape d''entrée ' || (p #>> '{vers,entree}') || ' n''existe pas dans ' || (p #>> '{vers,fiche}'))::text);
      end if;   -- (correction P) une barre par aide : l'entrée peut être plus basse que l'étape de départ, ce n'est plus un refus
    end if;
  end loop;

  -- ---------------------------------------------------------------- V26 message de fin PAR ISSUE (VERIF-MOTEUR-2, C1)
  -- cloture.messages.<reglee|confiee|plus_besoin|pas_abouti> ; {phrase} obligatoire ; champs permis : {phrase} {prenom} {aide} (ce que
  -- cloturer_aide remplit sûrement) ; l'ancien cloture.message (un texte pour toutes les issues) et message_etape sont refusés ; MIN, texte
  -- commun, donne les 4 issues. Une fiche sans message pour une issue prend celui de MIN pour CETTE issue.
  if jsonb_typeof(c->'cloture') = 'object' and (c->'cloture' ? 'message' or c->'cloture' ? 'message_etape') then
    e := array_append(e, 'V26 : cloture.message ou cloture.message_etape (un texte pour toutes les issues) : écrire cloture.messages.<issue> (reglee, confiee, plus_besoin, pas_abouti)'::text);
  end if;
  if c #> '{cloture,messages}' is not null then
    if jsonb_typeof(c #> '{cloture,messages}') <> 'object' then
      e := array_append(e, 'V26 : cloture.messages doit associer une issue à un texte'::text);
    else
      for x, v in select key, value from jsonb_each(c #> '{cloture,messages}') loop
        if not x = any(array['reglee','confiee','plus_besoin','pas_abouti']) then
          e := array_append(e, ('V26 : message de fin pour une issue inconnue : ' || x)::text);
        elsif jsonb_typeof(v) <> 'string' or btrim(v #>> '{}') = '' then
          e := array_append(e, ('V26 : message de fin « ' || x || ' » vide')::text);
        else
          if (v #>> '{}') !~ '\{phrase\}' then e := array_append(e, ('V26 : message de fin « ' || x || ' » sans {phrase}')::text); end if;
          if regexp_replace(v #>> '{}', '\{(phrase|prenom|aide)\}', '', 'g') ~ '[{}]' then
            e := array_append(e, ('V26 : message de fin « ' || x || ' » : champ hors liste ({phrase}, {prenom}, {aide} seulement)')::text); end if;
        end if;
      end loop;
    end if;
  end if;
  if cle = 'MIN' and (select count(*) from jsonb_object_keys(case when jsonb_typeof(c #> '{cloture,messages}') = 'object' then c #> '{cloture,messages}' else '{}'::jsonb end) k
                       where k in ('reglee','confiee','plus_besoin','pas_abouti')) <> 4 then
    e := array_append(e, 'V26 : MIN (texte commun) doit donner le message de fin des 4 issues'::text);
  end if;

  -- ---------------------------------------------------------------- V25 un palier dit ce que NOUS faisons, jamais un résultat obtenu
  for v in select * from jsonb_array_elements(c->'variantes') loop
    for et in select * from jsonb_array_elements(v->'etapes') loop
      if lower(translate(coalesce(et->>'nom', ''), 'éèêëàâçîïôûùÉÈÊÀÇÎÔ', 'eeeeaaciiouuEEEACIO'))
         ~ '(\m(obtenue?s?|trouvee?s?|accordee?s?|acceptee?s?|renouvelee?s?|gagnee?s?|reussie?s?|aboutie?s?|resolue?s?|relogee?s?|reglee?s?)\M|\mmise? a l.abri\M)' then
        e := array_append(e, ('V25 : étape ' || coalesce(et->>'id', '?') || ' (« ' || (et->>'nom') || ' ») dit un résultat obtenu : nommer ce que nous faisons')::text);
      end if;
    end loop;
  end loop;

  return e;
end $f$;

-- ------------------------------------------------------------------------------------------------ 6. Validateur du catalogue
create or replace function public._catalogue_erreurs(c jsonb) returns text[]
language plpgsql stable set search_path = pg_catalog, public, pg_temp as $f$
declare e text[] := '{}'; po jsonb; ti jsonb; ch jsonb; f record; fiches text[]; svc public.services; ids text[] := '{}'; n int;
begin
  if c is null or jsonb_typeof(c->'poles') is distinct from 'array' then return array['V1 : le catalogue doit avoir une liste « poles »']; end if;
  for po in select * from jsonb_array_elements(c->'poles') loop
    if coalesce(po->>'id','') = '' or coalesce(po->>'affiche','') = '' or jsonb_typeof(po->'tuiles') is distinct from 'array' then
      e := array_append(e, 'V1 : un pôle sans id, sans nom affiché ou sans tuiles'::text); continue; end if;
    for ti in select * from jsonb_array_elements(po->'tuiles') loop
      if coalesce(ti->>'id','') = '' or coalesce(ti->>'titre','') = '' then e := array_append(e, 'V1 : une tuile sans id ou sans titre'::text); continue; end if;
      if ti->>'id' = any(ids) then e := array_append(e, ('V4 : tuile en double ' || (ti->>'id'))::text); end if;
      ids := ids || (ti->>'id');
      n := (ti ? 'fiche')::int + (ti ? 'tri')::int + (ti ? 'circuit')::int + (ti ? 'orientation')::int;
      if n <> 1 then e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : un seul de fiche, tri, circuit, orientation')::text); continue; end if;
      svc := null;
      select * into svc from public.services where id = ti->>'service';
      if svc.id is null and not ti ? 'orientation' then e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : service inconnu ' || coalesce(ti->>'service','(vide)'))::text); continue; end if;
      fiches := '{}';
      if ti ? 'fiche' then fiches := array[ti->>'fiche'];
      elsif ti ? 'tri' then
        if jsonb_typeof(ti #> '{tri,choix}') is distinct from 'array' or jsonb_array_length(ti #> '{tri,choix}') = 0 then
          e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : tri sans choix')::text); end if;
        for ch in select * from jsonb_array_elements(coalesce(ti #> '{tri,choix}','[]')) loop
          if coalesce(ch->>'texte','') = '' or coalesce(ch->>'fiche','') = '' then e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : choix sans texte ou sans fiche')::text); end if;
          if ch->>'fiche' in ('MIN','MIN_SANTE') and coalesce(ch->>'titre_min','') = '' then e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : choix MIN sans titre_min')::text); end if;
          fiches := fiches || (ch->>'fiche');
        end loop;
      elsif ti ? 'circuit' then
        if ti->>'circuit' <> 'deuil' or ti->>'service' <> 'sante' then e := array_append(e, ('V22 : tuile ' || (ti->>'id') || ' : circuit inconnu (seul « deuil », service sante)')::text); end if;
      end if;
      if ti->>'fiche' in ('MIN','MIN_SANTE') and coalesce(ti->>'titre_min','') = '' then e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : MIN sans titre_min')::text); end if;
      for f in select u as cle, r.sante, r.contenu from unnest(fiches) u left join public.fiches_route r on r.cle = u and r.statut = 'publiee' loop
        if f.contenu is null then e := array_append(e, ('V6 : tuile ' || (ti->>'id') || ' : fiche non publiée ' || f.cle)::text); continue; end if;
        if coalesce(svc.confidentiel, false) and not (coalesce((ti->>'sante')::boolean, false) and f.sante) then
          e := array_append(e, ('V22 : tuile ' || (ti->>'id') || ' : service confidentiel, il faut sante: true et une fiche de santé')::text); end if;
        if f.sante and not coalesce(svc.confidentiel, false) then e := array_append(e, ('V22 : tuile ' || (ti->>'id') || ' : fiche de santé sous un service non confidentiel')::text); end if;
        if coalesce((ti->>'sans_carte')::boolean, false) and not (f.cle in ('J1','J2','L5') or (f.cle = 'MIN_SANTE' and ti->>'aide' = 'P1')) then
          e := array_append(e, ('V17 : tuile ' || (ti->>'id') || ' : sans carte interdit pour ' || f.cle)::text); end if;
      end loop;
      if coalesce((ti->>'sante')::boolean, false) and not coalesce(svc.confidentiel, false) then
        e := array_append(e, ('V22 : tuile ' || (ti->>'id') || ' : sante: true sur un service non confidentiel')::text); end if;
      if coalesce((ti->>'question_urgente')::boolean, false) and coalesce(ti->>'fiche','') <> 'MIN' then
        e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : question_urgente seulement avec MIN')::text); end if;
      if ti->>'urgence' is not null and ti->>'urgence' not in ('rouge','orange') then e := array_append(e, ('V1 : tuile ' || (ti->>'id') || ' : urgence rouge ou orange')::text); end if;
    end loop;
  end loop;
  return e;
end $f$;

-- ------------------------------------------------------------------------------------------------ 7. Déclencheurs de contrôle
create or replace function public._fiche_trg_controle() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare er text[];
begin
  if tg_op = 'UPDATE' then
    if new.contenu is distinct from old.contenu or new.cle <> old.cle or new.version <> old.version or new.empreinte <> old.empreinte then
      raise exception using message = 'Une fiche publiée ne se modifie pas : publiez une nouvelle version.', hint = 'dk_refus';
    end if;
    return new;
  end if;
  new.empreinte := md5(new.contenu::text);
  new.cle := new.contenu->>'cle';
  new.pole_id := new.contenu->>'pole';
  new.sante := coalesce((new.contenu->>'sante')::boolean, false);
  new.barre := coalesce((new.contenu->>'barre')::boolean, true);
  new.source := new.contenu->'source';
  er := public._fiche_erreurs(new.contenu);
  if cardinality(er) > 0 then
    raise exception using message = 'Fiche ' || coalesce(new.cle, '?') || ' refusée : ' || array_to_string(er, ' | '), hint = 'dk_invalide';
  end if;
  return new;
end $$;
create trigger zz_fiche_controle before insert or update on public.fiches_route for each row execute function public._fiche_trg_controle();

create or replace function public._catalogue_trg_controle() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare er text[];
begin
  if tg_op = 'UPDATE' then
    if new.contenu is distinct from old.contenu or new.version <> old.version then
      raise exception using message = 'Un catalogue publié ne se modifie pas : publiez une nouvelle version.', hint = 'dk_refus';
    end if;
    return new;
  end if;
  new.empreinte := md5(new.contenu::text);
  er := public._catalogue_erreurs(new.contenu);
  if cardinality(er) > 0 then
    raise exception using message = 'Catalogue refusé : ' || array_to_string(er, ' | '), hint = 'dk_invalide';
  end if;
  return new;
end $$;
create trigger zz_catalogue_controle before insert or update on public.catalogue_aides for each row execute function public._catalogue_trg_controle();

-- ------------------------------------------------------------------------------------------------ 8. Publication (planificateur seulement)
create or replace function public.publier_fiche(p_contenu jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_cle text := p_contenu->>'cle'; v_actuelle public.fiches_route; v_vers int; v_retires text[];
begin
  if public._appelant() <> 'planificateur' then
    raise exception using message = 'Publication réservée à l''équipe technique (fichier de données).', hint = 'dk_refus';
  end if;
  select * into v_actuelle from public.fiches_route where cle = v_cle and statut = 'publiee' for update;
  if v_actuelle.cle is not null and v_actuelle.empreinte = md5(p_contenu::text) then
    return jsonb_build_object('cle', v_cle, 'version', v_actuelle.version, 'deja', true);
  end if;
  -- Pendant le test, une correction garde les ids employés par une aide ouverte (lignes, étapes, variantes)
  if v_actuelle.cle is not null and to_regclass('public.demande_aides') is not null then
    execute $q$
      select array_agg(distinct x) from (
        select 'variante ' || a.variante as x from public.demande_aides a where a.fiche_cle = $1 and a.etat <> 'terminee' and a.variante is not null
           and not exists (select 1 from jsonb_array_elements($2->'variantes') v where v->>'id' = a.variante)
        union all
        select 'ligne ' || d.ligne_id from public.demande_dossier d join public.demande_aides a on a.id = d.aide_id
         where a.fiche_cle = $1 and a.etat <> 'terminee' and not exists (select 1 from jsonb_array_elements($2->'dossier') l where l->>'id' = d.ligne_id)
        union all
        select 'étape ' || s.etape_id from public.demande_aide_etapes s join public.demande_aides a on a.id = s.aide_id
         where a.fiche_cle = $1 and a.etat <> 'terminee'
           and not exists (select 1 from jsonb_array_elements($2->'variantes') v, jsonb_array_elements(v->'etapes') t where t->>'id' = s.etape_id)) z
    $q$ into v_retires using v_cle, p_contenu;
    if v_retires is not null then
      raise exception using message = 'Fiche ' || v_cle || ' refusée : elle retire des ids employés par une aide ouverte (' || array_to_string(v_retires, ', ') || ').', hint = 'dk_invalide';
    end if;
  end if;
  v_vers := coalesce((select max(version) from public.fiches_route where cle = v_cle), 0) + 1;
  update public.fiches_route set statut = 'remplacee' where cle = v_cle and statut = 'publiee';
  insert into public.fiches_route (cle, version, contenu, empreinte, note) values (v_cle, v_vers, p_contenu, '', left(p_note, 300));
  insert into public.fiches_publications (objet, cle, de, vers, note) values ('fiche', v_cle, v_actuelle.version, v_vers, left(p_note, 300));
  return jsonb_build_object('cle', v_cle, 'version', v_vers);
end $$;

create or replace function public.publier_catalogue(p_contenu jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_actuel public.catalogue_aides; v_vers int;
begin
  if public._appelant() <> 'planificateur' then
    raise exception using message = 'Publication réservée à l''équipe technique (fichier de données).', hint = 'dk_refus';
  end if;
  select * into v_actuel from public.catalogue_aides where statut = 'publiee' for update;
  if v_actuel.version is not null and v_actuel.empreinte = md5(p_contenu::text) then
    return jsonb_build_object('version', v_actuel.version, 'deja', true);
  end if;
  v_vers := coalesce((select max(version) from public.catalogue_aides), 0) + 1;
  update public.catalogue_aides set statut = 'remplacee' where statut = 'publiee';
  insert into public.catalogue_aides (version, contenu, empreinte, note) values (v_vers, p_contenu, '', left(p_note, 300));
  insert into public.fiches_publications (objet, de, vers, note) values ('catalogue', v_actuel.version, v_vers, left(p_note, 300));
  return jsonb_build_object('version', v_vers);
end $$;

-- ------------------------------------------------------------------------------------------------ 9. Lecture
create or replace function public.fiche_famille(p_cle text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare c jsonb;
begin
  if auth.uid() is null then raise exception using message = 'Connectez-vous.', hint = 'dk_refus'; end if;
  select contenu into c from public.fiches_route where cle = p_cle and statut = 'publiee';
  if c is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus'; end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'cle', c->>'cle', 'titre', c->'titre', 'phrase', c->'phrase', 'sante', c->'sante', 'barre', c->'barre',
    'depot', jsonb_strip_nulls(jsonb_build_object(
        'questions', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q->'id', 'texte', q->'texte', 'choix', q->'choix',
                         'plusieurs', q->'plusieurs', 'saisie', q->'saisie', 'facultative', q->'facultative', 'si', q->'si'))), '[]')
                        from jsonb_array_elements(c #> '{depot,questions}') q),
        'piece', case when c #> '{depot,piece}' ? 'ligne' or c #> '{depot,piece}' ? 'texte'
                      then jsonb_strip_nulls(jsonb_build_object('texte', c #> '{depot,piece,texte}', 'ligne', c #> '{depot,piece,ligne}',
                               'facultative', c #> '{depot,piece,facultative}', 'plusieurs_pages', c #> '{depot,piece,plusieurs_pages}')) end,
        'est_ce_urgent', c #> '{depot,est_ce_urgent}', 'saisie_libre', c #> '{depot,saisie_libre}',
        'ecran_fin', c #> '{depot,ecran_fin,texte}')),
    'accord_sante', c->'accord_sante',
    'etapes', (select jsonb_object_agg(v->>'id', (select jsonb_agg(jsonb_build_object('id', t->'id', 'nom', t->'nom')) from jsonb_array_elements(v->'etapes') t))
                 from jsonb_array_elements(c->'variantes') v)));
end $$;

create or replace function public.fiche_equipe(p_cle text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare c jsonb;
begin
  if not public._moteur_lit_catalogue() then raise exception using message = 'Réservé à l''équipe des pôles.', hint = 'dk_refus'; end if;
  select contenu into c from public.fiches_route where cle = p_cle and statut = 'publiee';
  if c is null then raise exception using message = 'Cette aide n''existe pas.', hint = 'dk_refus'; end if;
  return c - 'import' - 'source';
end $$;

create or replace function public.catalogue_depot() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare c jsonb; v int; carte boolean;
begin
  if auth.uid() is null then raise exception using message = 'Connectez-vous.', hint = 'dk_refus'; end if;
  select contenu, version into c, v from public.catalogue_aides where statut = 'publiee';
  if c is null then return jsonb_build_object('version', null, 'carte_valide', public.porte_la_carte(), 'poles', '[]'::jsonb); end if;
  carte := public.porte_la_carte();
  return jsonb_build_object('version', v, 'carte_valide', carte, 'poles', (
    select coalesce(jsonb_agg(jsonb_build_object('id', po->'id', 'affiche', po->'affiche', 'tuiles', (
      select coalesce(jsonb_agg(
        (ti - 'tri') || jsonb_build_object(
          'sante', coalesce((ti->>'sante')::boolean, false), 'sans_carte', coalesce((ti->>'sans_carte')::boolean, false),
          'question_urgente', coalesce((ti->>'question_urgente')::boolean, false),
          'ouverte', carte or coalesce((ti->>'sans_carte')::boolean, false),
          'tri', case when ti ? 'tri' then jsonb_build_object('question', ti #> '{tri,question}', 'choix', (
                   select jsonb_agg((ch - 'a_preciser') || jsonb_build_object('index', o.n - 1, 'ouverte', carte or coalesce((ti->>'sans_carte')::boolean, false)) order by o.n)
                     from jsonb_array_elements(ti #> '{tri,choix}') with ordinality o(ch, n))) end) order by tn), '[]')
        from jsonb_array_elements(po->'tuiles') with ordinality tt(ti, tn))) order by pn), '[]')
      from jsonb_array_elements(c->'poles') with ordinality pp(po, pn)));
end $$;

-- ------------------------------------------------------------------------------------------------ 10. Droits
revoke all on function public._moteur_lit_catalogue(), public._moteur_marqueurs(), public._moteur_textes(jsonb, text[]),
  public._moteur_contient(text, text), public._moteur_texte_envoyable(text), public._fiche_erreurs(jsonb), public._catalogue_erreurs(jsonb),
  public._fiche_trg_controle(), public._catalogue_trg_controle(), public.publier_fiche(jsonb, text), public.publier_catalogue(jsonb, text),
  public.fiche_famille(text), public.fiche_equipe(text), public.catalogue_depot() from public, anon, authenticated, service_role;
grant execute on function public.fiche_famille(text), public.fiche_equipe(text), public.catalogue_depot() to authenticated;
-- _moteur_lit_catalogue est lue par la politique r_fiches_route (évaluée pour authenticated)
grant execute on function public._moteur_lit_catalogue() to authenticated;

do $$ begin
  if exists (select 1 from _cible c where pg_temp.emp(c.nom) <> c.emp) then
    raise exception 'moteur_m0 : empreintes finales inattendues : %', (select string_agg(c.nom || '=' || pg_temp.emp(c.nom), ', ') from _cible c where pg_temp.emp(c.nom) <> c.emp);
  end if;
  raise notice 'moteur_m0 : appliqué (% fonctions, 3 tables, service logement, 2 parcours inactifs).', (select count(*) from _cible);
end $$;
