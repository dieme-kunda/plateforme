-- =====================================================================
--  Diémé Kunda : « Mes proches dans le fromager » (demande du président, 28/12, 3 h 05)
--  Fichier : famille_proches.sql (hors dépôt). Une seule transaction, rejouable.
--
--  « Il faut que je puisse, dans ma famille, remplir à la place de mes frères et sœurs
--    ou de mes parents leurs infos. Mon frère ne s'inscrira peut-être jamais, mais il
--    faut quand même qu'il soit dans mon arbre. Ou peut-être que son fils s'inscrira. »
--
--  Ce que ce fichier ajoute (rien n'est retiré) :
--   1. La famille proche d'une fiche : même foyer, lien direct (parent, enfant, conjoint actuel),
--      parenté de sang jusqu'au 3e degré (parents, grands-parents, arrière-grands-parents,
--      enfants, petits-enfants, frères et sœurs, oncles et tantes, neveux et nièces), et les
--      alliés proches (beaux-parents, beaux-frères et belles-sœurs, gendres et brus).
--      Les cousins (4e degré) n'en font pas partie : à décider par le président.
--   2. ajouter_proche : ajouter un proche sans compte autour de soi OU autour d'une fiche de sa
--      famille proche (« Ajouter son enfant », « Ajouter ses parents »…). Informations minimales :
--      prénom, nom, sexe, naissance (facultative), village, vivant ou décédé. Jamais de téléphone,
--      d'e-mail, de santé, de religion, de nationalité ni de statut.
--   3. completer_proche : toute la famille proche complète ou corrige une fiche SANS compte.
--      Une valeur notée par quelqu'un d'autre ne se remplace pas en silence : elle devient une
--      proposition (personnes_desaccords), la fiche est « à vérifier », l'auteur de la valeur
--      garde la sienne ou prend l'autre ; à défaut, le pôle Culture ou le secrétariat tranche.
--      Cette garde vaut pour TOUS les chemins d'écriture (modifier_personne compris), par un
--      déclencheur.
--   4. L'historique visible de la famille : « ajoutée par John, corrigée par Mamy » (noms des
--      champs seulement, jamais les valeurs).
--   5. Le jour où le proche s'inscrit (ou son fils) : fiches_a_reclamer propose la fiche par nom,
--      année et village ; c_est_moi (inchangé) la relie avec son accord ; son historique suit ;
--      les désaccords se ferment (il devient seul maître de ses informations) ; ceux qui l'avaient
--      complétée sont prévenus.
--   6. Le fromager montre la famille proche (niveau « membres », « mineur » ou « défunt » :
--      jamais de coordonnées). Un mineur n'est visible que de sa famille proche (prénom seul).
--      Un proche sans compte n'entre jamais au répertoire (repertoire() lit profils, inchangé).
--
--  VÉRIFICATION INDÉPENDANTE DU 28/12 (décisions par défaut du coordinateur, § 6, § 7, § 7 ter) :
--   cousins germains : voient l'arbre (sauf les mineurs), ne modifient rien ; « C'est moi » toujours confirmé par
--   qui tient la fiche ; effacement d'un compte : fiches complétées par d'autres confiées au dernier contributeur ;
--   le pôle Culture et le secrétariat ne lisent que les fiches à trancher (un mineur : prénom seul) ;
--   fiches réunies (réclamation confirmée, lien confirmé) : un seul père et une seule mère de naissance, réunis AVANT.
--  FONCTIONS REDÉFINIES (à signaler) : c_est_moi(uuid), repondre_fusion(uuid, boolean) et _effacer_fiches_de(uuid) (§ 7 ter),
--  arbre(uuid, int, boolean) (§ 7 bis : famille du conjoint, enfants du conjoint)
--  et niveau_personne(uuid) — reprise mot pour mot de la version
--  en production (20261216_famille_arbre_repertoire.sql) avec UNE branche ajoutée : la famille
--  proche voit la fiche au niveau « membres » / « mineur » / « défunt ». Aucune autre fonction
--  existante n'est remplacée. Lecteurs touchés : arbre, noeud_json, photo_visible, repertoire
--  (colonne « fromager »), qui ne font que montrer davantage à la famille proche.
--
--  Compatibilité : bo1_socle.sql (md5 08ec37c1…), fin1_droits_double_accord.sql et
--  v9_demo_inscriptions_essai.sql ne touchent ni personnes, ni liens, ni niveau_personne :
--  l'ordre d'application est libre (vérifié dans les deux sens, deux fois).
--  Retour arrière : famille_proches.retour_arriere.sql.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0. CONTRÔLES D'ENTRÉE : la base attendue est bien là
-- ---------------------------------------------------------------------
do $$
declare manque text;
begin
  select string_agg(t, ', ') into manque from unnest(array['personnes','liens','foyer_membres','personnes_fusionnees',
      'propositions_fusion','villages','profils','notifications','pole_membres']) t
   where to_regclass('public.' || t) is null;
  if manque is not null then raise exception 'famille_proches : tables absentes (%).', manque; end if;
  select string_agg(f, ', ') into manque from unnest(array['gere_personne','meme_foyer','ma_personne','personne_mineure',
      'est_mineur','a_signe_charte','est_gouvernement','est_secretariat','est_equipe_pole','notifier','nom_affiche',
      '_nom_personne','_village_visible','photo_visible','noeud_json','fiches_qui_me_ressemblent','c_est_moi',
      '_fusionner','_ma_personne_assuree','_mon_foyer','_exiger_membre_adulte']) f
   where not exists(select 1 from pg_proc where proname = f and pronamespace = 'public'::regnamespace);
  if manque is not null then raise exception 'famille_proches : fonctions absentes (%).', manque; end if;
  if not exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'personnes' and column_name = 'mineur_declare') then
    raise exception 'famille_proches : personnes.mineur_declare absente (L4 attendu).';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. TABLES : historique, auteur de chaque valeur, désaccords
-- ---------------------------------------------------------------------
create table if not exists public.personnes_historique (
  id bigserial primary key,
  personne_id uuid not null references public.personnes(id) on delete cascade,
  auteur_id uuid references public.profils(id) on delete set null,
  auteur_nom text check (char_length(auteur_nom) <= 160),
  action text not null check (action in ('ajout','correction','proposition','acceptee','gardee','tranchee','reclamation')),
  champs text[] not null default '{}',                 -- noms des champs seulement, jamais les valeurs
  le timestamptz not null default now()
);
create index if not exists personnes_historique_personne_idx on public.personnes_historique(personne_id, id);
-- vérification du 28/12 : « confiee » (la fiche passe au dernier proche qui l'a complétée quand son auteur quitte la maison)
alter table public.personnes_historique drop constraint if exists personnes_historique_action_check;
alter table public.personnes_historique add constraint personnes_historique_action_check
  check (action in ('ajout','correction','proposition','acceptee','gardee','tranchee','reclamation','confiee'));
comment on table public.personnes_historique is 'Qui a ajouté ou corrigé une fiche de la famille, et quand (noms des champs seulement). Lu par fiche_proche().';

create table if not exists public.personnes_saisies (
  personne_id uuid not null references public.personnes(id) on delete cascade,
  champ text not null check (champ in ('prenom','nom','nom_usage','sexe','naissance','village','deces')),
  auteur_id uuid references public.profils(id) on delete set null,
  le timestamptz not null default now(),
  primary key (personne_id, champ)
);
comment on table public.personnes_saisies is 'Auteur de la valeur actuelle de chaque champ d''une fiche sans compte (à défaut : celui qui a ajouté la fiche).';

create table if not exists public.personnes_desaccords (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  champ text not null check (champ in ('prenom','nom','nom_usage','sexe','naissance','village','deces')),
  actuel jsonb not null,
  propose jsonb not null,
  auteur_actuel uuid references public.profils(id) on delete set null,
  propose_par uuid references public.profils(id) on delete set null,
  statut text not null default 'ouvert' check (statut in ('ouvert','a_trancher','acceptee','gardee','tranchee','retiree','close')),
  decide_par uuid references public.profils(id) on delete set null,
  decide_le timestamptz,
  motif text check (char_length(motif) <= 300),
  created_at timestamptz not null default now()
);
create unique index if not exists personnes_desaccords_un_ouvert
  on public.personnes_desaccords(personne_id, champ, propose_par) where statut in ('ouvert','a_trancher');
create index if not exists personnes_desaccords_personne_idx on public.personnes_desaccords(personne_id) where statut in ('ouvert','a_trancher');
comment on table public.personnes_desaccords is 'Deux versions d''une même information sur une fiche de la famille : rien n''est remplacé en silence. Réglé par l''auteur de la valeur, ou tranché par le pôle Culture ou le secrétariat.';

-- Lecture et écriture uniquement par les fonctions ci-dessous
alter table public.personnes_historique enable row level security;
alter table public.personnes_saisies enable row level security;
alter table public.personnes_desaccords enable row level security;
revoke all on public.personnes_historique, public.personnes_saisies, public.personnes_desaccords from public, anon, authenticated;
revoke all on sequence public.personnes_historique_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. OUTILS INTERNES
-- ---------------------------------------------------------------------
create or replace function public._proches_groupes() returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select array['prenom','nom','nom_usage','sexe','naissance','village','deces'];
$$;

-- Valeur d'un groupe de champs (la naissance et le décès vont ensemble)
create or replace function public._proches_groupe(x public.personnes, g text) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case g
    when 'prenom' then jsonb_build_object('prenom', x.prenom)
    when 'nom' then jsonb_build_object('nom', x.nom)
    when 'nom_usage' then jsonb_build_object('nom_usage', x.nom_usage)
    when 'sexe' then jsonb_build_object('sexe', x.sexe)
    when 'naissance' then jsonb_build_object('date_naissance', x.date_naissance, 'annee_naissance', x.annee_naissance)
    when 'village' then jsonb_build_object('village_id', x.village_id)
    when 'deces' then jsonb_build_object('decede', x.decede, 'date_deces', x.date_deces, 'annee_deces', x.annee_deces)
  end;
$$;

-- Une valeur déjà notée change (remplir un champ vide n'est pas un désaccord)
create or replace function public._proches_change_valeur(o jsonb, n jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select exists(select 1 from jsonb_each(o) e where jsonb_typeof(e.value) <> 'null' and e.value is distinct from n->e.key);
$$;

-- Texte lisible d'une valeur (désaccords)
create or replace function public._proches_valeur_txt(g text, v jsonb) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case g
    when 'sexe' then case v->>'sexe' when 'F' then 'une femme' when 'M' then 'un homme' else 'non précisé' end
    when 'naissance' then case when v->>'date_naissance' is not null then 'né(e) le ' || to_char((v->>'date_naissance')::date, 'DD/MM/YYYY')
                               when v->>'annee_naissance' is not null then 'né(e) en ' || (v->>'annee_naissance') else 'non précisée' end
    when 'village' then coalesce((select nom from villages where id = (v->>'village_id')::int), 'non précisé')
    when 'deces' then case when coalesce((v->>'decede')::boolean, false)
                           then 'décédé(e)' || coalesce(' en ' || coalesce(v->>'annee_deces', extract(year from (v->>'date_deces')::date)::text), '')
                           else 'en vie' end
    else coalesce(nullif(v->>g, ''), 'vide')
  end;
$$;

create or replace function public._proches_libelle(g text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case g when 'prenom' then 'le prénom' when 'nom' then 'le nom' when 'nom_usage' then 'le nom d’épouse'
    when 'sexe' then 'le sexe' when 'naissance' then 'la naissance' when 'village' then 'le village'
    when 'deces' then 'en vie ou décédé' when 'photo' then 'la photo' else g end;
$$;

-- Prénom seul de qui a écrit (« ajoutée par John »)
create or replace function public._proches_prenom(p uuid, repli text default null) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select nullif(initcap(lower(split_part(btrim(prenom), ' ', 1))), '') from profils where id = p),
                  nullif(split_part(coalesce(repli, ''), ' ', 1), ''), 'La maison');
$$;

-- Parenté de sang : un ancêtre commun à au plus « maxi » degrés (les deux distances additionnées).
-- Le lien d'alliance (enfant du conjoint) ne compte pas comme du sang.
create or replace function public._sang(a uuid, b uuid, maxi int) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with recursive
    aa(id, d) as (select a, 0
                  union select l.de_id, aa.d + 1 from liens l join aa on l.vers_id = aa.id
                         where l.type = 'parent' and l.qualite is distinct from 'alliance' and aa.d < maxi),
    bb(id, d) as (select b, 0
                  union select l.de_id, bb.d + 1 from liens l join bb on l.vers_id = bb.id
                         where l.type = 'parent' and l.qualite is distinct from 'alliance' and bb.d < maxi)
  select a is not null and b is not null and exists(select 1 from aa join bb on aa.id = bb.id where aa.d + bb.d <= maxi);
$$;

-- Famille proche : même personne, lien direct (parent, enfant, conjoint actuel), même foyer,
-- sang jusqu'au 3e degré, ou allié proche (sang au 2e degré du conjoint actuel, dans les deux sens).
create or replace function public._parente_proche(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select a is not null and b is not null and (
       a = b
    or exists(select 1 from liens l where ((l.de_id = a and l.vers_id = b) or (l.de_id = b and l.vers_id = a))
                and (l.type = 'parent' or coalesce(l.qualite, 'mariage') in ('mariage','union')))
    or exists(select 1 from foyer_membres x join foyer_membres y on y.foyer_id = x.foyer_id
               where x.personne_id = a and y.personne_id = b)
    or _sang(a, b, 3)
    or exists(select 1 from liens c where c.type = 'conjoint' and coalesce(c.qualite, 'mariage') in ('mariage','union')
                and a in (c.de_id, c.vers_id) and _sang(case when c.de_id = a then c.vers_id else c.de_id end, b, 2))
    or exists(select 1 from liens c where c.type = 'conjoint' and coalesce(c.qualite, 'mariage') in ('mariage','union')
                and b in (c.de_id, c.vers_id) and _sang(a, case when c.de_id = b then c.vers_id else c.de_id end, 2)));
$$;

-- Puis-je compléter cette fiche ? Fiche SANS compte, et je suis un adulte de sa famille proche
-- (ou je la gère déjà : créateur, parents partagés, foyer ; le gouvernement aussi).
create or replace function public._peut_completer(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and a_signe_charte() and not est_mineur(auth.uid())
     and exists(select 1 from personnes x where x.id = p and x.profil_id is null and not x.efface)
     and (gere_personne(p) or meme_foyer(p) or _parente_proche(ma_personne(), p));
$$;

-- Qui tranche un désaccord : le pôle Culture & Patrimoine, le secrétariat, le gouvernement
create or replace function public._arbitre_fiches() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (est_gouvernement() or est_secretariat() or est_equipe_pole('culture'));
$$;

create or replace function public._arbitres_fiches() returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct id), '{}') from (
    select profil_id id from pole_membres where pole_id = 'culture' and fonction <> 'jeune_releve'
    union select id from profils where fonction_bureau in ('secretaire','secretaire_adjoint')) z;
$$;

-- Données d'un proche : liste blanche. Jamais de coordonnées ni d'information sensible.
create or replace function public._proches_donnees(d jsonb, permis text[]) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare k text; an int; dn date;
begin
  d := coalesce(d, '{}'::jsonb);
  if jsonb_typeof(d) <> 'object' then raise exception 'Informations illisibles.'; end if;
  for k in select jsonb_object_keys(d) loop
    if k in ('telephone','email','ville','adresse','pays_residence') then
      raise exception 'Le téléphone, l’e-mail et l’adresse d’un proche ne se notent pas ici : seule la personne peut les donner, avec son accord.';
    elsif k in ('origine','origine_precision','religion','nationalite','sante','statut','besoins_codes','handicap','logement','notes') then
      raise exception 'Cette information n’est jamais demandée pour un proche.';
    elsif not (k = any(permis)) then
      raise exception 'Champ inconnu : %', k;
    end if;
  end loop;
  if d ? 'sexe' and nullif(d->>'sexe', '') is not null and d->>'sexe' not in ('F','M') then raise exception 'Indiquez une femme ou un homme.'; end if;
  if nullif(d->>'date_naissance', '') is not null then
    begin dn := (d->>'date_naissance')::date; exception when others then raise exception 'La date de naissance est illisible.'; end;
    if dn > current_date then raise exception 'La date de naissance est dans le futur.'; end if;
  end if;
  if nullif(d->>'annee_naissance', '') is not null then
    begin an := (d->>'annee_naissance')::int; exception when others then raise exception 'L’année de naissance est illisible.'; end;
    if an < 1850 or an > extract(year from current_date)::int then raise exception 'L’année de naissance n’est pas possible.'; end if;
  end if;
  if nullif(d->>'annee_deces', '') is not null and nullif(d->>'annee_naissance', '') is not null
     and (d->>'annee_deces')::int < (d->>'annee_naissance')::int then
    raise exception 'L’année du décès est avant l’année de naissance.';
  end if;
  if nullif(d->>'village_id', '') is not null and not exists(select 1 from villages where id = (d->>'village_id')::int) then
    raise exception 'Village inconnu : choisissez-le dans la liste.';
  end if;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- 3. LA GARDE : une valeur notée par un autre ne se remplace pas en silence
--    (avant écriture, après personnes_controler : ordre alphabétique des déclencheurs)
-- ---------------------------------------------------------------------
create or replace function public._proches_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare g text; o jsonb; n jsonb; auteur uuid; moi uuid := auth.uid(); tenus text[] := '{}'; did uuid; st text; trouve boolean;
begin
  if coalesce(current_setting('dk.systeme', true), '0') = '1' or coalesce(current_setting('dk.arbitrage', true), '0') = '1' then return new; end if;
  -- fiche d'un membre : il est seul maître (personnes_controler protège déjà son identité)
  if moi is null or old.profil_id is not null or new.profil_id is not null or old.efface or new.efface then return new; end if;
  -- le gouvernement et le secrétariat corrigent directement (et tranchent)
  if est_gouvernement() or est_secretariat() then return new; end if;
  foreach g in array _proches_groupes() loop
    o := _proches_groupe(old, g); n := _proches_groupe(new, g);
    if o = n or not _proches_change_valeur(o, n) then continue; end if;
    select s.auteur_id, true into auteur, trouve from personnes_saisies s where s.personne_id = old.id and s.champ = g;
    if not coalesce(trouve, false) then auteur := old.cree_par; end if;
    trouve := null;
    if auteur is not distinct from moi then continue; end if;
    new := jsonb_populate_record(new, o);           -- la valeur actuelle reste
    st := case when auteur is null or not exists(select 1 from profils where id = auteur and decede_le is null and efface_le is null)
               then 'a_trancher' else 'ouvert' end;
    insert into personnes_desaccords (personne_id, champ, actuel, propose, auteur_actuel, propose_par, statut)
    values (old.id, g, o, n, auteur, moi, st)
    on conflict (personne_id, champ, propose_par) where statut in ('ouvert','a_trancher')
    do update set propose = excluded.propose, actuel = excluded.actuel, created_at = now()
    returning id into did;
    tenus := tenus || g;
    if st = 'ouvert' then
      perform notifier(array[auteur], 'famille.desaccord',
        coalesce(_proches_prenom(moi), 'Un proche') || ' propose une autre information',
        'Pour ' || coalesce(_nom_personne(old.id), 'une fiche de votre famille') || ' : ' || _proches_libelle(g)
          || '. Gardez la vôtre ou prenez la sienne dans « Ma famille ».',
        '/espace#famille', 'desaccord:' || did, 1::smallint);
    else
      perform notifier(_arbitres_fiches(), 'famille.a_trancher', 'Une fiche de famille est à vérifier',
        'Deux versions pour ' || _proches_libelle(g) || ' d’une fiche : tranchez dans le back-office, Ma journée.',
        '/admin#journee', 'a-trancher:' || did, 1::smallint);
    end if;
  end loop;
  if cardinality(tenus) > 0 then
    insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
    values (old.id, moi, nom_affiche(moi), 'proposition', tenus);
    perform set_config('dk.desaccords', concat_ws(',', nullif(current_setting('dk.desaccords', true), ''), array_to_string(tenus, ',')), true);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. LA TRACE : qui a ajouté, qui a corrigé (après écriture)
-- ---------------------------------------------------------------------
create or replace function public._proches_trace() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare g text; v_champs text[] := '{}'; v_suivis text[] := '{}'; moi uuid := auth.uid(); dernier personnes_historique;
begin
  if coalesce(current_setting('dk.systeme', true), '0') = '1' then return null; end if;
  if new.profil_id is not null or new.efface then return null; end if;
  if tg_op = 'INSERT' then
    foreach g in array _proches_groupes() loop
      if g <> 'deces' and exists(select 1 from jsonb_each(_proches_groupe(new, g)) e where jsonb_typeof(e.value) <> 'null') then v_champs := v_champs || g; end if;
    end loop;
    if new.decede then v_champs := v_champs || 'deces'::text; end if;
    insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
    values (new.id, coalesce(moi, new.cree_par), nom_affiche(coalesce(moi, new.cree_par)), 'ajout', v_champs);
    insert into personnes_saisies (personne_id, champ, auteur_id)
    select new.id, c, coalesce(moi, new.cree_par) from unnest(v_champs) c on conflict do nothing;
    return null;
  end if;
  if coalesce(current_setting('dk.arbitrage', true), '0') = '1' then return null; end if;  -- l'arbitrage écrit sa propre trace
  foreach g in array _proches_groupes() loop
    if _proches_groupe(old, g) is distinct from _proches_groupe(new, g) then v_suivis := v_suivis || g; end if;
  end loop;
  v_champs := v_suivis;
  if old.photo_path is distinct from new.photo_path then v_champs := v_champs || 'photo'::text; end if;
  if cardinality(v_champs) = 0 then return null; end if;
  if moi is not null then
    insert into personnes_saisies (personne_id, champ, auteur_id, le)
    select new.id, c, moi, now() from unnest(v_suivis) c
    on conflict (personne_id, champ) do update set auteur_id = excluded.auteur_id, le = excluded.le;
  end if;
  -- même personne, même transaction (ajout puis compléments) : une seule ligne
  select * into dernier from personnes_historique where personne_id = new.id order by id desc limit 1;
  if dernier.id is not null and dernier.auteur_id is not distinct from moi and dernier.le = now() and dernier.action in ('ajout','correction') then
    update personnes_historique set champs = array(select distinct c from unnest(dernier.champs || v_champs) c order by c) where id = dernier.id;
  else
    insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
    values (new.id, moi, case when moi is null then 'La maison' else nom_affiche(moi) end, 'correction', v_champs);
  end if;
  return null;
end $$;

-- Une fiche que d'autres ont aussi complétée ne s'efface pas en silence par celui qui l'avait ajoutée
-- (retirer_personne, suppression directe). Les chemins du système (fusion, effacement d'un compte) passent.
create or replace function public._proches_retrait() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare autres text;
begin
  if coalesce(current_setting('dk.systeme', true), '0') = '1' or auth.uid() is null or old.profil_id is not null then return old; end if;
  if est_gouvernement() or est_secretariat() then return old; end if;
  -- ont complété : ceux qui ont ajouté ou corrigé, et l'auteur d'une valeur encore en place (pas l'arbitre)
  select string_agg(distinct _proches_prenom(z.a), ', ') into autres from (
    select h.auteur_id a from personnes_historique h
     where h.personne_id = old.id and h.action in ('ajout','correction') and h.auteur_id is not null and h.auteur_id <> auth.uid()
    union select s.auteur_id from personnes_saisies s
     where s.personne_id = old.id and s.auteur_id is not null and s.auteur_id <> auth.uid()) z;
  if autres is not null then
    raise exception 'Cette fiche a aussi été complétée par % : elle ne s’efface pas. Corrigez-la, ou écrivez au bureau si elle est fausse.', autres;
  end if;
  return old;
end $$;

drop trigger if exists zz_proches_garde on public.personnes;
create trigger zz_proches_garde before update on public.personnes
  for each row execute function public._proches_garde();
drop trigger if exists zz_proches_retrait on public.personnes;
create trigger zz_proches_retrait before delete on public.personnes
  for each row execute function public._proches_retrait();
drop trigger if exists zz_proches_trace on public.personnes;
create trigger zz_proches_trace after insert or update on public.personnes
  for each row execute function public._proches_trace();

-- ---------------------------------------------------------------------
-- 5. LA RÉCLAMATION : quand deux fiches n'en font plus qu'une (c_est_moi, repondre_fusion, bureau)
--    _fusionner note la fusion AVANT d'effacer la fiche absorbée : on y lit encore son auteur.
-- ---------------------------------------------------------------------
create or replace function public._proches_fusion() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a personnes; g personnes; contrib uuid[];
begin
  select * into a from personnes where id = new.absorbee;
  select * into g from personnes where id = new.gardee;
  if g.id is null then return null; end if;
  update personnes_historique set personne_id = new.gardee where personne_id = new.absorbee;
  insert into personnes_saisies (personne_id, champ, auteur_id, le)
    select new.gardee, champ, auteur_id, le from personnes_saisies where personne_id = new.absorbee on conflict do nothing;
  delete from personnes_saisies where personne_id = new.absorbee;
  update personnes_desaccords d set statut = 'close', decide_le = now()
   where d.personne_id = new.absorbee and d.statut in ('ouvert','a_trancher')
     and exists(select 1 from personnes_desaccords e where e.personne_id = new.gardee and e.champ = d.champ
                  and e.propose_par is not distinct from d.propose_par and e.statut in ('ouvert','a_trancher'));
  update personnes_desaccords set personne_id = new.gardee where personne_id = new.absorbee;
  if g.profil_id is not null and a.id is not null and a.profil_id is null then
    -- La personne a retrouvé sa fiche : elle tient désormais seule ses informations
    update personnes_desaccords set statut = 'close', decide_le = now(), decide_par = g.profil_id
     where personne_id = new.gardee and statut in ('ouvert','a_trancher');
    insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
    values (new.gardee, g.profil_id, nom_affiche(g.profil_id), 'reclamation', '{}');
    -- ceux qui l'avaient ajoutée ou complétée sont prévenus (l'auteur de la fiche l'est déjà par c_est_moi)
    contrib := array(select distinct h.auteur_id from personnes_historique h
                      where h.personne_id = new.gardee and h.auteur_id is not null
                        and h.action in ('ajout','correction','proposition','acceptee')
                        and h.auteur_id <> g.profil_id and h.auteur_id is distinct from a.cree_par);
    -- celui qui a réclamé sa fiche est prévenu quand un autre a confirmé (avant : aucune notification, écran « en attente »)
    if auth.uid() is distinct from g.profil_id then
      perform notifier(array[g.profil_id], 'famille.reliee_ok', 'Votre fiche est reliée',
        coalesce(_proches_prenom(auth.uid()), 'La famille') || ' a confirmé : c’est bien vous. Votre fromager est à jour.',
        '/espace#famille', 'reliee-ok:' || new.gardee, 1::smallint);
    end if;
    perform notifier(contrib, 'famille.reclamee',
      coalesce(_proches_prenom(g.profil_id), 'Un proche') || ' a retrouvé sa fiche',
      'La fiche que vous aviez complétée est maintenant reliée à son compte : il tient lui-même ses informations. Merci d’avoir fait grandir le fromager.',
      '/espace#famille', 'reclamee:' || new.gardee, 1::smallint);
  end if;
  return null;
end $$;
drop trigger if exists zz_proches_fusion on public.personnes_fusionnees;
create trigger zz_proches_fusion after insert on public.personnes_fusionnees
  for each row execute function public._proches_fusion();

-- ---------------------------------------------------------------------
-- 6. FONCTION REDÉFINIE : niveau_personne (une branche ajoutée, marquée « famille_proches »)
-- ---------------------------------------------------------------------
create or replace function public.niveau_personne(p uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x personnes; adulte boolean; lien_direct boolean;
begin
  select * into x from personnes where id = p;
  if x.id is null then return 'masque'; end if;
  if voit_personne(p) then return 'complet'; end if;
  if x.efface then return 'masque'; end if;
  adulte := auth.uid() is not null and a_signe_charte() and not est_mineur(auth.uid());
  -- famille_proches (28/12) : la famille proche voit la fiche dans le fromager, sans coordonnées ;
  -- un mineur n'y montre que son prénom, un défunt ses dates et son village.
  if adulte and _parente_proche(ma_personne(), p) then
    if x.decede then return 'defunt'; end if;
    return case when personne_mineure(p) then 'mineur' else 'membres' end;
  end if;
  -- vérification du 28/12 (décision 1) : les cousins germains (sang au 4e degré) voient l'arbre, sans rien modifier
  -- (_peut_completer reste au 3e degré). Un mineur leur reste caché : il n'est visible que de sa famille proche.
  if adulte and not personne_mineure(p) and _sang(ma_personne(), p, 4) then
    return case when x.decede then 'defunt' else 'membres' end;
  end if;
  -- deux membres reliés après confirmation se voient au niveau « membres »
  lien_direct := x.profil_id is not null and exists(select 1 from liens l where
                   (l.de_id = p and l.vers_id = ma_personne()) or (l.vers_id = p and l.de_id = ma_personne()));
  if x.decede and x.visibilite = 'membres' and a_signe_charte() then return 'defunt'; end if;
  if (x.visibilite = 'membres' or lien_direct) and adulte then
    return case when personne_mineure(p) then 'mineur' else 'membres' end;
  end if;
  return 'masque';
end $$;

-- ---------------------------------------------------------------------
-- 7. RPC : ajouter un proche, compléter, lire une fiche, régler un désaccord, réclamer
-- ---------------------------------------------------------------------
-- p_lien : pere | mere | enfant | conjoint | frere_soeur | demi_frere_soeur, autour de p_depuis (null = moi).
-- p_avec : pour un enfant, son autre parent (conjoint de p_depuis) ; pour un demi-frère, le parent commun.
create or replace function public.ajouter_proche(p_depuis uuid, p_lien text, p_donnees jsonb, p_avec uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; depuis uuid; d jsonb; p uuid; x personnes; sx text; q text; dec boolean; parents uuid[]; f uuid;
begin
  perform _exiger_membre_adulte();
  moi := _ma_personne_assuree();
  depuis := coalesce(p_depuis, moi);
  select * into x from personnes where id = depuis;
  if x.id is null or x.efface then raise exception 'Fiche introuvable.'; end if;
  if depuis <> moi and not (_peut_completer(depuis) or (x.profil_id is not null and est_mineur(x.profil_id) and gere_personne(depuis))) then
    if x.profil_id is not null then
      raise exception '% a son compte : c’est à lui d’ajouter sa famille. Vous pouvez lui envoyer une demande de rattachement.', coalesce(_proches_prenom(x.profil_id), 'Cette personne');
    end if;
    raise exception 'Vous ajoutez des proches autour de vous, ou autour d’une fiche de votre famille proche.';
  end if;
  if p_lien not in ('pere','mere','enfant','conjoint','frere_soeur','demi_frere_soeur') then raise exception 'Lien inconnu.'; end if;
  q := nullif(p_donnees->>'qualite', '');
  d := _proches_donnees(p_donnees - 'qualite', array['prenom','nom','sexe','date_naissance','annee_naissance','village_id',
                                                     'decede','annee_deces','date_deces','mineur_declare']);
  if coalesce(btrim(d->>'prenom'), '') = '' then raise exception 'Il nous manque le prénom.'; end if;
  dec := coalesce((d->>'decede')::boolean, false) or nullif(d->>'annee_deces', '') is not null or nullif(d->>'date_deces', '') is not null;
  sx := case p_lien when 'pere' then 'M' when 'mere' then 'F' else nullif(d->>'sexe', '') end;
  -- Sans date ni année, on demande si la personne a moins de 18 ans (sauf un parent, forcément majeur, ou un défunt)
  if not dec and p_lien not in ('pere','mere') and nullif(d->>'date_naissance', '') is null and nullif(d->>'annee_naissance', '') is null
     and nullif(d->>'mineur_declare', '') is null then
    raise exception 'Dites-nous si cette personne a moins de 18 ans : sans date de naissance, c’est ce qui protège les mineurs.';
  end if;
  -- Contrôles du lien, avant toute écriture
  if p_lien in ('pere','mere') and exists(select 1 from liens l join personnes y on y.id = l.de_id
       where l.vers_id = depuis and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance' and y.sexe = sx) then
    raise exception '% est déjà dans le fromager : complétez sa fiche.', case when sx = 'M' then 'Son père' else 'Sa mère' end;
  end if;
  if p_lien = 'frere_soeur' then
    parents := array(select l.de_id from liens l where l.vers_id = depuis and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance');
    if cardinality(parents) = 0 then
      raise exception 'Ajoutez d’abord son père ou sa mère (le prénom suffit) : les frères et sœurs se rattachent à leurs parents.';
    end if;
  elsif p_lien = 'demi_frere_soeur' then
    if p_avec is null or not exists(select 1 from liens where de_id = p_avec and vers_id = depuis and type = 'parent') then
      raise exception 'Choisissez le parent en commun.';
    end if;
  elsif p_lien = 'enfant' and p_avec is not null and not exists(select 1 from liens where type = 'conjoint'
          and ((de_id = depuis and vers_id = p_avec) or (de_id = p_avec and vers_id = depuis))) then
    raise exception 'L’autre parent doit d’abord être dans le fromager comme conjoint.';
  elsif p_lien = 'conjoint' and q is not null and q not in ('mariage','union','separes','divorces') then
    raise exception 'Situation du couple inconnue.';
  end if;

  insert into personnes (prenom, nom, sexe, date_naissance, annee_naissance, village_id, decede, date_deces, annee_deces,
                         mineur_declare, visibilite, cree_par)
  values (btrim(d->>'prenom'), nullif(btrim(coalesce(d->>'nom', '')), ''), sx,
          nullif(d->>'date_naissance', '')::date, nullif(d->>'annee_naissance', '')::int, nullif(d->>'village_id', '')::int,
          dec, nullif(d->>'date_deces', '')::date, nullif(d->>'annee_deces', '')::int,
          case when p_lien in ('pere','mere') then false else nullif(d->>'mineur_declare', '')::boolean end,
          -- un défunt est montré au registre de la famille par défaut (règle existante), un vivant reste dans sa famille
          case when dec then 'membres'::visibilite_personne else 'foyer'::visibilite_personne end,
          auth.uid())
  returning id into p;

  if p_lien in ('pere','mere') then
    insert into liens (de_id, vers_id, type, qualite) values (p, depuis, 'parent', 'naissance');
  elsif p_lien = 'enfant' then
    insert into liens (de_id, vers_id, type, qualite) values (depuis, p, 'parent', 'naissance');
    if p_avec is not null then insert into liens (de_id, vers_id, type, qualite) values (p_avec, p, 'parent', 'naissance'); end if;
    if depuis = moi and not dec and personne_mineure(p) then
      f := _mon_foyer(true);
      insert into foyer_membres (foyer_id, personne_id, role) values (f, p, 'enfant') on conflict do nothing;
    end if;
  elsif p_lien = 'conjoint' then
    insert into liens (de_id, vers_id, type, qualite) values (depuis, p, 'conjoint', coalesce(q, 'mariage'));
    if depuis = moi and not dec and coalesce(q, 'mariage') in ('mariage','union') then
      f := _mon_foyer(true);
      insert into foyer_membres (foyer_id, personne_id, role) values (f, p, 'conjoint') on conflict do nothing;
    end if;
  elsif p_lien = 'frere_soeur' then
    insert into liens (de_id, vers_id, type, qualite) select u, p, 'parent', 'naissance' from unnest(parents) u;
  else
    insert into liens (de_id, vers_id, type, qualite) values (p_avec, p, 'parent', 'naissance');
  end if;
  return p;
end $$;

-- Compléter ou corriger une fiche sans compte. Renvoie ce qui est enregistré et ce qui part en proposition.
create or replace function public.completer_proche(p_id uuid, p_donnees jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d jsonb; avant personnes; apres personnes; g text; faits text[] := '{}'; tenus text[];
begin
  perform _exiger_membre_adulte();
  select * into avant from personnes where id = p_id;
  if avant.id is null or avant.efface then raise exception 'Fiche introuvable.'; end if;
  if avant.profil_id is not null then raise exception 'Cette personne a son compte : elle tient elle-même sa fiche.'; end if;
  if not _peut_completer(p_id) then raise exception 'Seule la famille proche de cette personne peut compléter sa fiche.'; end if;
  d := _proches_donnees(p_donnees, array['prenom','nom','nom_usage','sexe','date_naissance','annee_naissance','village_id',
                                          'decede','annee_deces','date_deces']);
  if coalesce((d->>'decede')::boolean, false) and not avant.decede and not est_gouvernement() then
    raise exception 'Pour un décès, touchez « Signaler un décès » : la maison appelle la famille, puis l’inscrit.';
  end if;
  perform set_config('dk.desaccords', '', true);
  update personnes set
    prenom = case when d ? 'prenom' then coalesce(nullif(btrim(d->>'prenom'), ''), prenom) else prenom end,
    nom = case when d ? 'nom' then nullif(btrim(d->>'nom'), '') else nom end,
    nom_usage = case when d ? 'nom_usage' then nullif(btrim(d->>'nom_usage'), '') else nom_usage end,
    sexe = case when d ? 'sexe' then nullif(d->>'sexe', '') else sexe end,
    date_naissance = case when d ? 'date_naissance' then nullif(d->>'date_naissance', '')::date else date_naissance end,
    annee_naissance = case when d ? 'annee_naissance' then nullif(d->>'annee_naissance', '')::int else annee_naissance end,
    village_id = case when d ? 'village_id' then nullif(d->>'village_id', '')::int else village_id end,
    decede = case when d ? 'decede' then coalesce((d->>'decede')::boolean, false) else decede end,
    date_deces = case when d ? 'date_deces' then nullif(d->>'date_deces', '')::date
                      when d ? 'decede' and not coalesce((d->>'decede')::boolean, false) then null else date_deces end,
    annee_deces = case when d ? 'annee_deces' then nullif(d->>'annee_deces', '')::int
                       when d ? 'decede' and not coalesce((d->>'decede')::boolean, false) then null else annee_deces end
  where id = p_id;
  select * into apres from personnes where id = p_id;
  foreach g in array _proches_groupes() loop
    if _proches_groupe(avant, g) is distinct from _proches_groupe(apres, g) then faits := faits || g; end if;
  end loop;
  tenus := coalesce(string_to_array(nullif(current_setting('dk.desaccords', true), ''), ','), '{}');
  perform set_config('dk.desaccords', '', true);
  return jsonb_build_object('enregistres', to_jsonb(faits), 'en_desaccord', to_jsonb(tenus),
    'a_verifier', exists(select 1 from personnes_desaccords where personne_id = p_id and statut in ('ouvert','a_trancher')));
end $$;

-- Lire une fiche de la famille : ce que je peux voir, ce que je peux faire, qui l'a remplie, ce qui est à vérifier
create or replace function public.fiche_proche(p uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x personnes; niv text; peut boolean; gere boolean; moi uuid; complet boolean; arb boolean; res jsonb; mineur boolean;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  select * into x from personnes where id = coalesce((select gardee from personnes_fusionnees where absorbee = p), p);
  if x.id is null then raise exception 'Cette fiche n’est pas visible.'; end if;
  -- vérification du 28/12 : le pôle Culture et le secrétariat ne lisent que les fiches qu'ils ont à trancher
  -- (un désaccord ouvert), jamais n'importe quelle fiche d'une famille
  arb := _arbitre_fiches() and exists(select 1 from personnes_desaccords d where d.personne_id = x.id and d.statut in ('ouvert','a_trancher'));
  niv := niveau_personne(x.id);
  if niv = 'masque' and not arb then raise exception 'Cette fiche n’est pas visible.'; end if;
  moi := ma_personne();
  peut := _peut_completer(x.id);
  gere := gere_personne(x.id) or meme_foyer(x.id);
  mineur := personne_mineure(x.id);
  -- un mineur : pour l'arbitre, le prénom seul (il n'est visible que de sa famille)
  complet := peut or gere or coalesce(x.profil_id = auth.uid(), false) or (arb and x.profil_id is null and not mineur);
  if not complet and arb and niv = 'masque' then
    res := jsonb_build_object('id', x.id, 'prenom', x.prenom, 'mineur', mineur, 'decede', x.decede);
  elsif complet then
    res := jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
      -- la date exacte d'un mineur reste à ses parents et à son foyer ; la famille voit l'année
      'date_naissance', case when gere or not mineur then x.date_naissance end, 'annee_naissance', x.annee_naissance,
      'village_id', x.village_id, 'village', _village_visible(x.village_id, null, x.profil_id, peut or gere),
      'decede', x.decede, 'date_deces', x.date_deces, 'annee_deces', x.annee_deces,
      'photo', case when photo_visible(x.id) then x.photo_path end);
  else
    res := noeud_json(x.id, 0) - 'generation';
  end if;
  return res || jsonb_build_object(
    'id', x.id, 'niveau', niv, 'mineur', mineur, 'compte', x.profil_id is not null, 'moi', x.id = moi,
    -- l'enfant de mon conjoint (actuel) : « Notre enfant », pour ses parents seulement (jamais pour les autres membres)
    'notre_enfant', moi is not null and not exists(select 1 from liens m where m.de_id = moi and m.vers_id = x.id and m.type = 'parent' and m.qualite is distinct from 'alliance')
       and exists(select 1 from liens c join liens e on e.de_id = case when c.de_id = moi then c.vers_id else c.de_id end and e.vers_id = x.id and e.type = 'parent'
                   where c.type = 'conjoint' and moi in (c.de_id, c.vers_id) and coalesce(c.qualite, 'mariage') in ('mariage','union')),
    'ajoute_par', case when x.profil_id is null and x.cree_par is not null then _proches_prenom(x.cree_par) end,
    'droits', jsonb_build_object(
      'completer', peut,
      'ajouter', x.id = moi or peut or (x.profil_id is not null and est_mineur(x.profil_id) and gere_personne(x.id)),
      -- mêmes règles que signaler_deces : foyer, fiche gérée, ou lien direct (parent, enfant, conjoint)
      'signaler_deces', not x.decede and x.id <> coalesce(moi, x.id) and not est_mineur(auth.uid()) and (gere or exists(
          select 1 from liens l where l.type in ('parent','conjoint')
             and ((l.de_id = x.id and l.vers_id = moi) or (l.vers_id = x.id and l.de_id = moi)))),
      'trancher', arb),
    'historique', case when complet or arb then coalesce((select jsonb_agg(jsonb_build_object('action', h.action,
        'par', case when h.auteur_id = auth.uid() then 'vous' else _proches_prenom(h.auteur_id, h.auteur_nom) end,
        'le', h.le, 'champs', to_jsonb(h.champs)) order by h.id)
        from personnes_historique h where h.personne_id = x.id), '[]'::jsonb) else '[]'::jsonb end,
    'desaccords', case when complet or arb then coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'champ', d.champ,
        'libelle', _proches_libelle(d.champ), 'actuel', _proches_valeur_txt(d.champ, d.actuel), 'propose', _proches_valeur_txt(d.champ, d.propose),
        'actuel_par', case when d.auteur_actuel = auth.uid() then 'vous' else _proches_prenom(d.auteur_actuel) end,
        'propose_par', case when d.propose_par = auth.uid() then 'vous' else _proches_prenom(d.propose_par) end,
        'statut', d.statut, 'a_moi', d.auteur_actuel = auth.uid() and d.statut = 'ouvert', 'de_moi', d.propose_par = auth.uid(),
        'le', d.created_at) order by d.created_at)
        from personnes_desaccords d where d.personne_id = x.id and d.statut in ('ouvert','a_trancher')), '[]'::jsonb) else '[]'::jsonb end,
    'a_verifier', exists(select 1 from personnes_desaccords where personne_id = x.id and statut in ('ouvert','a_trancher')),
    -- pour « Ajouter ses parents », « Ajouter son enfant (avec …) », « demi-frère (parent commun) »
    'parents', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'sexe', y.sexe, 'prenom', initcap(lower(y.prenom))) order by y.sexe desc)
        from liens l join personnes y on y.id = l.de_id
       where l.vers_id = x.id and l.type = 'parent' and l.qualite is distinct from 'alliance' and niveau_personne(y.id) <> 'masque'), '[]'::jsonb),
    'conjoints', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'prenom', initcap(lower(y.prenom)), 'sexe', y.sexe))
        from liens l join personnes y on y.id = case when l.de_id = x.id then l.vers_id else l.de_id end
       where l.type = 'conjoint' and x.id in (l.de_id, l.vers_id) and niveau_personne(y.id) <> 'masque'), '[]'::jsonb));
end $$;

-- Régler un désaccord : l'auteur garde ou prend ; celui qui propose retire ; le pôle Culture ou le secrétariat tranche
create or replace function public.repondre_desaccord(p_id uuid, p_choix text, p_motif text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare d personnes_desaccords; r personnes; arb boolean; moi uuid := auth.uid(); res text; v_nom text;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  select * into d from personnes_desaccords where id = p_id for update;
  if d.id is null then raise exception 'Désaccord introuvable.'; end if;
  arb := _arbitre_fiches();
  if not (arb or moi in (d.auteur_actuel, d.propose_par)) then raise exception 'Désaccord introuvable.'; end if;
  if d.statut not in ('ouvert','a_trancher') then raise exception 'Ce désaccord est déjà réglé.'; end if;
  if p_choix not in ('prendre','garder','retirer') then raise exception 'Choix inconnu.'; end if;
  select * into r from personnes where id = d.personne_id for update;
  if r.profil_id is not null then raise exception 'Cette personne tient maintenant elle-même sa fiche.'; end if;
  v_nom := coalesce(_nom_personne(r.id), 'une fiche de votre famille');

  if p_choix = 'retirer' then
    if moi is distinct from d.propose_par then raise exception 'Seule la personne qui a proposé peut retirer sa proposition.'; end if;
    update personnes_desaccords set statut = 'retiree', decide_par = moi, decide_le = now() where id = d.id;
    return 'retiree';
  end if;

  if moi is not distinct from d.auteur_actuel and d.statut = 'ouvert' then
    if p_choix = 'garder' then
      -- deux avis différents : la fiche reste « à vérifier », la maison tranche
      update personnes_desaccords set statut = 'a_trancher', decide_par = moi, decide_le = now(), motif = left(nullif(btrim(p_motif), ''), 300) where id = d.id;
      insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs) values (r.id, moi, nom_affiche(moi), 'gardee', array[d.champ]);
      perform notifier(array[d.propose_par], 'famille.desaccord_garde', coalesce(_proches_prenom(moi), 'Un proche') || ' garde sa version',
        'Pour ' || v_nom || ' (' || _proches_libelle(d.champ) || '), la fiche reste « à vérifier » : le pôle Culture ou le secrétariat tranchera.',
        '/espace#famille', 'desaccord-garde:' || d.id, 1::smallint);
      perform notifier(_arbitres_fiches(), 'famille.a_trancher', 'Une fiche de famille est à vérifier',
        'Deux proches ne sont pas d’accord sur ' || _proches_libelle(d.champ) || ' d’une fiche : tranchez dans le back-office, Ma journée.',
        '/admin#journee', 'a-trancher:' || d.id, 1::smallint);
      return 'a_trancher';
    end if;
    res := 'acceptee';
  elsif arb then
    res := 'tranchee';
  elsif d.statut = 'a_trancher' then
    raise exception 'La maison (pôle Culture ou secrétariat) va trancher : vous serez prévenu.';
  else
    raise exception 'C’est à % de répondre : sinon, le pôle Culture ou le secrétariat tranchera.', coalesce(_proches_prenom(d.auteur_actuel), 'la personne qui a rempli la fiche');
  end if;

  if p_choix = 'prendre' then
    r := jsonb_populate_record(r, d.propose);
    perform set_config('dk.arbitrage', '1', true);
    update personnes set prenom = coalesce(r.prenom, prenom), nom = r.nom, nom_usage = r.nom_usage, sexe = r.sexe,
           date_naissance = r.date_naissance, annee_naissance = r.annee_naissance, village_id = r.village_id,
           decede = coalesce(r.decede, false), date_deces = r.date_deces, annee_deces = r.annee_deces
     where id = r.id;
    perform set_config('dk.arbitrage', '', true);
    insert into personnes_saisies (personne_id, champ, auteur_id, le) values (r.id, d.champ, d.propose_par, now())
    on conflict (personne_id, champ) do update set auteur_id = excluded.auteur_id, le = excluded.le;
  end if;
  update personnes_desaccords set statut = case when res = 'acceptee' then 'acceptee' when p_choix = 'prendre' then 'tranchee' else 'gardee' end,
         decide_par = moi, decide_le = now(), motif = left(nullif(btrim(p_motif), ''), 300) where id = d.id;
  -- une autre proposition sur le même champ n'a plus d'objet si la valeur vient de changer
  insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
  values (r.id, moi, nom_affiche(moi), case when res = 'acceptee' then 'acceptee' else 'tranchee' end, array[d.champ]);
  perform notifier(array_remove(array[d.propose_par, case when res = 'tranchee' then d.auteur_actuel end], null),
    'famille.desaccord_regle',
    case when p_choix = 'prendre' then 'Votre proposition est retenue' else 'La fiche garde sa première version' end,
    'Pour ' || v_nom || ' (' || _proches_libelle(d.champ) || ')' || case when res = 'tranchee' then ', la maison a tranché.' else '.' end,
    '/espace#famille', 'desaccord-regle:' || d.id, 1::smallint);
  return case when res = 'acceptee' then 'acceptee' when p_choix = 'prendre' then 'tranchee' else 'gardee' end;
end $$;

-- Ce que j'ai à régler dans ma famille (ou ce que j'attends)
create or replace function public.mes_desaccords()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'personne_id', d.personne_id, 'personne', _nom_personne(d.personne_id),
           'champ', d.champ, 'libelle', _proches_libelle(d.champ),
           'actuel', _proches_valeur_txt(d.champ, d.actuel), 'propose', _proches_valeur_txt(d.champ, d.propose),
           'actuel_par', case when d.auteur_actuel = auth.uid() then 'vous' else _proches_prenom(d.auteur_actuel) end,
           'propose_par', case when d.propose_par = auth.uid() then 'vous' else _proches_prenom(d.propose_par) end,
           'statut', d.statut, 'a_moi', d.auteur_actuel = auth.uid() and d.statut = 'ouvert', 'de_moi', d.propose_par = auth.uid(),
           'le', d.created_at) order by d.created_at), '[]'::jsonb)
    from personnes_desaccords d
   where auth.uid() is not null and d.statut in ('ouvert','a_trancher')
     and (d.auteur_actuel = auth.uid() or d.propose_par = auth.uid());
$$;

-- Pour le pôle Culture, le secrétariat et le gouvernement : les fiches à vérifier
create or replace function public.desaccords_a_trancher()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not _arbitre_fiches() then raise exception 'Réservé au pôle Culture, au secrétariat et au gouvernement.'; end if;
  -- vérification du 28/12 : un mineur n'est nommé que par son prénom (il n'est visible que de sa famille)
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'personne_id', d.personne_id,
           'personne', case when personne_mineure(d.personne_id) then (select initcap(lower(prenom)) from personnes where id = d.personne_id)
                            else _nom_personne(d.personne_id) end,
           'champ', d.champ, 'libelle', _proches_libelle(d.champ),
           'actuel', _proches_valeur_txt(d.champ, d.actuel), 'propose', _proches_valeur_txt(d.champ, d.propose),
           'actuel_par', _proches_prenom(d.auteur_actuel), 'propose_par', _proches_prenom(d.propose_par),
           'statut', d.statut, 'le', d.created_at, 'motif', d.motif) order by (d.statut = 'a_trancher') desc, d.created_at)
    from personnes_desaccords d where d.statut in ('ouvert','a_trancher')), '[]'::jsonb);
end $$;

-- Le jour où le proche s'inscrit : fiches_a_reclamer, voir § 7 bis (nom, année, village ; « en attente » ; une seule confirmation).

-- ---------------------------------------------------------------------
-- 7 bis. INSCRIPTION PAR LE MARIAGE (retours du président, 28/12, 3 h 54, inscription de Leslie)
--   a) Une confirmation suffit : quand un lien entre deux membres est confirmé (repondre_rattachement), les fiches
--      que chacun avait déjà saisies pour l'autre (John avait ajouté « Leslie » comme conjointe) sont réunies avec
--      le vrai compte. Avant : Leslie apparaissait deux fois chez John, et « Est-ce bien vous ? » revenait sans fin.
--   b) « Oui, c'est moi » : la fiche n'est plus reproposée ; elle reste visible comme « en attente de confirmation ».
--      Quand l'autre confirme, la personne est prévenue (avant : la fusion effaçait la proposition avant sa mise
--      à jour, aucune notification ne partait, l'écran restait « en attente »).
--   c) Le fromager montre la famille du conjoint (ses parents, sa fratrie) et les enfants du conjoint, même nés
--      d'une autre union : « vu qu'on est mariés, ses enfants sont mes enfants ». Lien virtuel (rien n'est écrit),
--      qualité « conjoint » ; il disparaît si le couple se sépare.
--   FONCTION REDÉFINIE (à signaler) : arbre(uuid, int, boolean) — version de production reprise, avec la famille
--   du conjoint, les enfants du conjoint et la qualité « alliance » / « conjoint » désormais renvoyée.
-- ---------------------------------------------------------------------

-- Deux fiches pour la même personne autour d'un lien confirmé : même prénom, et même nom (de naissance ou d'usage)
-- ou une seule fiche possible (le seul conjoint sans compte). L'année n'empêche pas : on se trompe souvent.
create or replace function public._proches_meme_personne(x public.personnes, pr public.profils, seul boolean) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select x.profil_id is null and not x.efface and _norm_nom(x.prenom) <> '' and _norm_nom(x.prenom) = _norm_nom(pr.prenom)
     and (seul or _norm_nom(pr.nom) in (_norm_nom(x.nom), _norm_nom(x.nom_usage))
               or (coalesce(pr.nom_usage, '') <> '' and _norm_nom(pr.nom_usage) in (_norm_nom(x.nom), _norm_nom(x.nom_usage))));
$$;

-- a) Lien confirmé : réunir les fiches saisies de part et d'autre
create or replace function public._proches_rattachement_confirme() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare dp uuid; cp uuid; pd profils; pc profils; x personnes; n int;
begin
  if not (tg_op = 'UPDATE' and old.statut = 'en_attente' and new.statut = 'acceptee') then return null; end if;
  select * into pd from profils where id = new.demandeur_id;
  select * into pc from profils where id = new.cible_id;
  select id into dp from personnes where profil_id = new.demandeur_id;
  select id into cp from personnes where profil_id = new.cible_id;
  if dp is null or cp is null then return null; end if;
  if new.relation = 'conjoint' then
    -- chez la cible, les conjoints sans compte qui sont le demandeur ; chez le demandeur, ceux qui sont la cible
    select count(*) into n from liens l join personnes y on y.id = case when l.de_id = cp then l.vers_id else l.de_id end
     where l.type = 'conjoint' and cp in (l.de_id, l.vers_id) and y.profil_id is null and y.id <> dp and not y.efface;
    for x in select y.* from liens l join personnes y on y.id = case when l.de_id = cp then l.vers_id else l.de_id end
              where l.type = 'conjoint' and cp in (l.de_id, l.vers_id) and y.id <> dp loop
      if _proches_meme_personne(x, pd, n = 1) then perform _proches_reunir_parents(dp, x.id); perform _fusionner(dp, x.id); end if;
    end loop;
    select count(*) into n from liens l join personnes y on y.id = case when l.de_id = dp then l.vers_id else l.de_id end
     where l.type = 'conjoint' and dp in (l.de_id, l.vers_id) and y.profil_id is null and y.id <> cp and not y.efface;
    for x in select y.* from liens l join personnes y on y.id = case when l.de_id = dp then l.vers_id else l.de_id end
              where l.type = 'conjoint' and dp in (l.de_id, l.vers_id) and y.id <> cp loop
      if _proches_meme_personne(x, pc, n = 1) then perform _proches_reunir_parents(cp, x.id); perform _fusionner(cp, x.id); end if;
    end loop;
  else
    -- parent, enfant, frère ou sœur : la fiche du demandeur saisie par la cible (lien direct), même prénom et même nom
    for x in select y.* from liens l join personnes y on y.id = case when l.de_id = cp then l.vers_id else l.de_id end
              where cp in (l.de_id, l.vers_id) and y.id not in (dp, cp) loop
      if _proches_meme_personne(x, pd, false) and _ressemble(x, pd.prenom, coalesce(nullif(pd.nom, ''), pd.nom_usage), extract(year from pd.date_naissance)::int) then
        perform _proches_reunir_parents(dp, x.id); perform _fusionner(dp, x.id);
      end if;
    end loop;
  end if;
  -- foyers restés vides après la réunion
  delete from foyers f where not exists(select 1 from foyer_membres m where m.foyer_id = f.id)
     and (f.cree_par in (new.demandeur_id, new.cible_id));
  return null;
end $$;
drop trigger if exists zz_proches_rattachement on public.demandes_rattachement;
create trigger zz_proches_rattachement after update of statut on public.demandes_rattachement
  for each row execute function public._proches_rattachement_confirme();

-- b) Le jour où l'on s'inscrit : la fiche « en attente » ne se repropose plus ; celles qu'un lien en attente
--    réunira d'office ne sont pas proposées du tout (une seule confirmation pour l'autre).
drop function if exists public.fiches_a_reclamer();
create or replace function public.fiches_a_reclamer()
returns table(id uuid, nom text, annee int, village text, meme_village boolean, ajoute_par text, comme text, en_attente boolean, attend text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.nom, f.annee, _village_visible(x.village_id, null, null, false),
         x.village_id is not null and x.village_id in (pr.village_id, pr.village2_id),
         f.ajoute_par, f.comme, pf.id is not null, case when pf.id is not null then _proches_prenom(pf.cible) end
    from fiches_qui_me_ressemblent() f
    join personnes x on x.id = f.id
    cross join lateral (select village_id, village2_id from profils where profils.id = auth.uid()) pr
    left join lateral (select p2.id, p2.cible from propositions_fusion p2
                        where p2.fiche_nouvelle = x.id and p2.propose_par = auth.uid() and p2.statut = 'en_attente' limit 1) pf on true
   where not exists(select 1 from demandes_rattachement d where d.statut = 'en_attente'
                      and ((d.demandeur_id = auth.uid() and d.cible_id = x.cree_par) or (d.cible_id = auth.uid() and d.demandeur_id = x.cree_par)))
   order by pf.id is not null, 5 desc, x.created_at;
$$;

-- c) Les enfants de mon conjoint (actuel) qui ne sont pas les miens : « sous notre responsabilité »
create or replace function public.enfants_du_conjoint()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  moi := ma_personne();
  if moi is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(noeud_json(e.id, -1) || jsonb_build_object('du_conjoint', true, 'parent_id', e.parent_id,
             'parent_prenom', initcap(lower((select prenom from personnes where id = e.parent_id))))
             order by e.annee nulls last)
    from (select distinct on (l2.vers_id) l2.vers_id id, c.cid parent_id, y.annee_naissance annee
            from (select case when l.de_id = moi then l.vers_id else l.de_id end cid from liens l
                   where l.type = 'conjoint' and moi in (l.de_id, l.vers_id) and coalesce(l.qualite, 'mariage') in ('mariage','union')) c
            join liens l2 on l2.de_id = c.cid and l2.type = 'parent' and l2.qualite is distinct from 'alliance'
            join personnes y on y.id = l2.vers_id
           where l2.vers_id <> moi
             and not exists(select 1 from liens m where m.de_id = moi and m.vers_id = l2.vers_id and m.type = 'parent')) e
   where niveau_personne(e.id) <> 'masque'), '[]'::jsonb);
end $$;

-- FONCTION REDÉFINIE : arbre — famille du conjoint, enfants du conjoint (lien virtuel « conjoint »), alliance montrée
create or replace function public.arbre(p_personne uuid default null, p_generations int default 3, p_collateraux boolean default true)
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
      union select l.de_id, a.g + 1 from liens l join asc_ a on l.vers_id = a.id where l.type = 'parent' and l.qualite is distinct from 'alliance' and a.g < n),
    desc_(id, g) as (
      select racine, 0
      union select l.vers_id, d.g - 1 from liens l join desc_ d on l.de_id = d.id where l.type = 'parent' and d.g > -n),
    coll as (   -- fratrie toujours ; oncles, tantes, grands-oncles si p_collateraux
      select l.vers_id id, a.g - 1 g from asc_ a join liens l on l.de_id = a.id and l.type = 'parent' and l.qualite is distinct from 'alliance'
       where a.g = 1 or (p_collateraux and a.g >= 2)),
    autres as (
      select l.de_id id, c.g + 1 g from coll c join liens l on l.vers_id = c.id and l.type = 'parent' and l.qualite is distinct from 'alliance'),
    -- famille_proches (28/12, 3 h 54) : le conjoint actuel, sa famille (parents, grands-parents, fratrie) et ses enfants
    conj_r as (select case when l.de_id = racine then l.vers_id else l.de_id end id from liens l
                where l.type = 'conjoint' and racine in (l.de_id, l.vers_id) and coalesce(l.qualite, 'mariage') in ('mariage','union')),
    asc_c(id, g) as (
      select id, 0 from conj_r
      union select l.de_id, a.g + 1 from liens l join asc_c a on l.vers_id = a.id where l.type = 'parent' and l.qualite is distinct from 'alliance' and a.g < n),
    coll_c as (select l.vers_id id, 0 g from asc_c a join liens l on l.de_id = a.id and l.type = 'parent' and l.qualite is distinct from 'alliance' where a.g = 1),
    enf_c as (select l.vers_id id, -1 g from conj_r c join liens l on l.de_id = c.id and l.type = 'parent'),
    tous as (select id, g from asc_ union select id, g from desc_ union select id, g from coll union select id, g from autres
             union select id, g from asc_c union select id, g from coll_c union select id, g from enf_c),
    conj as (select case when l.de_id = t.id then l.vers_id else l.de_id end id, t.g
               from liens l join tous t on t.id in (l.de_id, l.vers_id) where l.type = 'conjoint'),
    noeuds as (select distinct on (id) id, g from (select * from tous union all select * from conj) x
                order by id, abs(g), g),
    -- lien virtuel : l'enfant de mon conjoint qui n'est pas le mien est relié à moi (qualité « conjoint »)
    virtuels as (select racine de, e.id vers from enf_c e
                  where e.id <> racine and not exists(select 1 from liens m where m.de_id = racine and m.vers_id = e.id and m.type = 'parent'))
  select jsonb_build_object(
           'racine', racine, 'generations', n,
           'noeuds', (select jsonb_agg(noeud_json(id, g) order by g desc) from noeuds),
           'liens', coalesce((select jsonb_agg(z) from (
               select jsonb_build_object('de', l.de_id, 'vers', l.vers_id, 'type', l.type,
                        -- « alliance » (enfant de mon conjoint) est désormais montrée ; les autres qualités, à qui voit la fiche
                        'qualite', case when l.qualite = 'alliance' then 'alliance' when voit_personne(l.vers_id) then l.qualite end) z
                 from liens l where l.de_id in (select id from noeuds) and l.vers_id in (select id from noeuds)
               union all
               select jsonb_build_object('de', v.de, 'vers', v.vers, 'type', 'parent', 'qualite', 'conjoint') from virtuels v
                where v.vers in (select id from noeuds) and niveau_personne(v.vers) <> 'masque') q), '[]'::jsonb))
    into res;
  return res;
end $$;

-- ---------------------------------------------------------------------
-- 7 ter. VÉRIFICATION INDÉPENDANTE DU 28/12 : trois fonctions redéfinies de plus (à signaler)
--   a) c_est_moi : « Oui, c'est moi » attend TOUJOURS la confirmation de la personne qui tient la fiche
--      (titulaire du foyer, sinon celle qui l'a ajoutée, sinon le dernier proche qui l'a complétée).
--      Avant : une fiche hors foyer se reliait d'office à quiconque portait le même nom et une année proche ;
--      avec famille_proches, la relier ouvre toute la famille proche (fiches, mineurs) : un homonyme ne doit
--      jamais y entrer seul. L'inscription n'attend pas (ligne « en attente », retours du président, 3 h 54).
--      Copie de la version en production, seul le choix « sensible » change ; le reste (journal, notification) est repris.
--   b) _effacer_fiches_de (effacement d'un compte, décision 3) : une fiche que le membre avait ajoutée et que
--      d'autres ont complétée est CONFIÉE au dernier proche qui y a contribué (compte actif) au lieu d'être effacée.
--      Celles que personne d'autre n'a touchées sont effacées comme avant. Son nom quitte l'historique des fiches.
--   c) repondre_fusion : une ligne ajoutée, un seul père et une seule mère de naissance réunis AVANT la fusion
--      (ce que c_est_moi faisait avant de relier d'office ; sans cela, le lien vers la mère était perdu).
-- ---------------------------------------------------------------------
create or replace function public.c_est_moi(p_fiche uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid; ajoute uuid; x personnes; garant uuid; cible uuid;
begin
  perform _exiger_membre_adulte();
  if (select identite_modifiee_le from profils where id = auth.uid()) > now() - interval '7 days' then
    raise exception 'Vous venez de modifier votre nom ou votre date de naissance : pour protéger les fiches de la famille, le bureau rattachera cette fiche avec vous. Écrivez à la maison.';
  end if;
  if not exists(select 1 from fiches_qui_me_ressemblent() f where f.id = p_fiche) then
    raise exception 'Cette fiche ne correspond pas à votre nom ou à votre date de naissance.';
  end if;
  select * into x from personnes where id = p_fiche;
  ajoute := x.cree_par;
  moi := _ma_personne_assuree();
  -- membre qui « tient » la fiche : titulaire ou conjoint du foyer où elle se trouve, sinon son créateur
  select y.profil_id into garant from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
    join personnes y on y.id = g.personne_id
   where f.personne_id = p_fiche and g.role in ('responsable','conjoint') and y.profil_id is not null and y.profil_id <> auth.uid()
   order by g.role = 'responsable' desc limit 1;
  -- famille_proches : toujours une confirmation ; le créateur parti ou décédé, le dernier proche qui l'a complétée
  cible := coalesce(garant,
    case when exists(select 1 from profils where id = ajoute and efface_le is null and decede_le is null) then ajoute end,
    (select h.auteur_id from personnes_historique h join profils pr on pr.id = h.auteur_id and pr.efface_le is null and pr.decede_le is null
      where h.personne_id = p_fiche and h.auteur_id <> auth.uid() and h.action in ('ajout','correction','proposition','acceptee')
      order by h.le desc, h.id desc limit 1),
    ajoute);
  -- Intégration (L6) : le déclencheur zz_notif_fusion ne double pas la notification « se reconnaît dans une fiche »
  perform set_config('dk.c_est_moi', '1', true);
  insert into propositions_fusion (fiche_nouvelle, fiche_existante, propose_par, cible)
  values (p_fiche, moi, auth.uid(), cible)
  on conflict (fiche_nouvelle, fiche_existante) do nothing;
  perform set_config('dk.c_est_moi', '', true);
  perform notifier(array[cible], 'fiche.c_est_moi', nom_affiche(auth.uid()) || ' se reconnaît dans une fiche',
    'Confirmez dans « Ma famille » que la fiche « ' || coalesce(_nom_personne(p_fiche), '') || ' » est bien cette personne. Sinon, refusez.',
    '/espace#famille', 'c-est-moi:' || p_fiche || ':' || auth.uid(), 1::smallint, false);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'c_est_moi_propose', 'personne', moi::text,
          jsonb_build_object('fiche_ajoutee_par', nom_affiche(ajoute)));
  return 'proposee';
end $$;

-- c) Réunir deux fiches de la même personne : d'abord un seul père et une seule mère de naissance, comme c_est_moi
--    le faisait avant de relier (sinon le lien vers la mère est refusé : « déjà deux parents de naissance »).
--    On garde le parent qui a un compte, sinon celui de la fiche réunie (la famille). Jamais deux comptes réunis.
create or replace function public._proches_reunir_parents(garder uuid, absorber uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare sx text; pg_ uuid; pa uuid; cg uuid; ca uuid;
begin
  if garder is null or absorber is null or garder = absorber then return; end if;
  foreach sx in array array['M','F'] loop
    select l.de_id into pg_ from liens l join personnes y on y.id = l.de_id
     where l.vers_id = garder and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance' and y.sexe = sx limit 1;
    select l.de_id into pa from liens l join personnes y on y.id = l.de_id
     where l.vers_id = absorber and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance' and y.sexe = sx limit 1;
    if pg_ is not null and pa is not null and pg_ <> pa then
      select profil_id into cg from personnes where id = pg_;
      select profil_id into ca from personnes where id = pa;
      if cg is not null and ca is not null then null;
      elsif cg is not null then perform _fusionner(pg_, pa);
      else perform _fusionner(pa, pg_);
      end if;
    end if;
    pg_ := null; pa := null;
  end loop;
end $$;

-- repondre_fusion (production) : une seule ligne ajoutée, _proches_reunir_parents avant _fusionner
create or replace function public.repondre_fusion(p_id uuid, p_accepte boolean)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare f propositions_fusion;
begin
  select * into f from propositions_fusion where id = p_id for update;
  if f.id is null or (f.cible is distinct from auth.uid() and not est_gouvernement()) then raise exception 'Proposition introuvable.'; end if;
  if f.statut <> 'en_attente' then raise exception 'Cette proposition a déjà reçu une réponse.'; end if;
  if p_accepte then
    perform _proches_reunir_parents(f.fiche_existante, f.fiche_nouvelle);   -- famille_proches (vérification du 28/12)
    perform _fusionner(f.fiche_existante, f.fiche_nouvelle);
    update propositions_fusion set statut = case when f.cible = auth.uid() then 'acceptee' else 'tranchee' end, repondu_le = now() where id = f.id;
    return 'fusionnee';
  end if;
  update propositions_fusion set statut = case when f.cible = auth.uid() then 'refusee' else 'tranchee' end, repondu_le = now() where id = f.id;
  return 'refusee';
end $$;

create or replace function public._effacer_fiches_de(p uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  -- famille_proches (décision 3) : les fiches complétées par d'autres sont confiées au dernier contributeur actif
  for r in
    select x.id, (select h.auteur_id from personnes_historique h join profils pr on pr.id = h.auteur_id
                   where h.personne_id = x.id and h.auteur_id <> p and pr.efface_le is null and pr.decede_le is null
                     and h.action in ('ajout','correction','proposition','acceptee')
                   order by h.le desc, h.id desc limit 1) as relais
      from personnes x
     where x.cree_par = p and x.profil_id is null and not x.efface
  loop
    continue when r.relais is null;
    update personnes set cree_par = r.relais where id = r.id;
    update personnes_saisies set auteur_id = r.relais where personne_id = r.id and auteur_id = p;
    update personnes_desaccords set auteur_actuel = r.relais where personne_id = r.id and auteur_actuel = p and statut in ('ouvert','a_trancher');
    insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
    values (r.id, r.relais, nom_affiche(r.relais), 'confiee', '{}');
  end loop;
  -- ses propositions encore ouvertes sont retirées ; s'il tenait une valeur discutée, la maison tranche
  update personnes_desaccords set statut = 'retiree', decide_le = now() where propose_par = p and statut in ('ouvert','a_trancher');
  update personnes_desaccords set statut = 'a_trancher' where auteur_actuel = p and statut = 'ouvert';
  -- son nom quitte l'historique des fiches de la famille (la ligne reste : « Ancien membre »)
  update personnes_historique set auteur_nom = 'Ancien membre' where auteur_id = p;

  -- (production, inchangé) les autres fiches qu'il avait ajoutées
  delete from personnes x where x.cree_par = p and x.profil_id is null and not x.decede
     and not exists(select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
                     join personnes y on y.id = g.personne_id
                    where f.personne_id = x.id and g.role in ('responsable','conjoint')
                      and y.profil_id is not null and y.profil_id <> p)
     and not exists(select 1 from liens l join personnes y on y.id = case when l.de_id = x.id then l.vers_id else l.de_id end
                    where (l.de_id = x.id or l.vers_id = x.id) and y.profil_id is not null and y.profil_id <> p)
     and not exists(select 1 from demandes d where d.pour_personne_id = x.id or d.beneficiaire_id = x.id)
     and not exists(select 1 from notes_personne n where n.personne_id = x.id);
  update personnes set prenom = null, nom = null, nom_usage = null, sexe = null, date_naissance = null, annee_naissance = null,
         lieu_naissance = null, pays_naissance = null, pays_residence = null, annee_arrivee_france = null,
         origine = null, origine_precision = null, telephone = null, email = null, ville = null, activite = null, metier = null,
         logement = null, classe = null, etablissement = null, besoins_codes = '{}', village_id = null, village2_id = null,
         village2_type = null, notes = null, photo_path = null, mineur_declare = null,
         visibilite = 'foyer', efface = true, profil_id = null
   where profil_id = p;
end $$;

-- ---------------------------------------------------------------------
-- 8. DROITS
-- ---------------------------------------------------------------------
revoke all on function public._proches_groupes(), public._proches_groupe(public.personnes, text), public._proches_change_valeur(jsonb, jsonb),
  public._proches_valeur_txt(text, jsonb), public._proches_libelle(text), public._proches_prenom(uuid, text),
  public._sang(uuid, uuid, int), public._parente_proche(uuid, uuid), public._peut_completer(uuid),
  public._arbitre_fiches(), public._arbitres_fiches(), public._proches_donnees(jsonb, text[]),
  public._proches_garde(), public._proches_trace(), public._proches_fusion(), public._proches_retrait(),
  public._proches_meme_personne(public.personnes, public.profils, boolean), public._proches_rattachement_confirme(),
  public._proches_reunir_parents(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.ajouter_proche(uuid, text, jsonb, uuid), public.completer_proche(uuid, jsonb), public.fiche_proche(uuid),
  public.repondre_desaccord(uuid, text, text), public.mes_desaccords(), public.desaccords_a_trancher(), public.fiches_a_reclamer(),
  public.enfants_du_conjoint()
  from public, anon;
grant execute on function public.ajouter_proche(uuid, text, jsonb, uuid), public.completer_proche(uuid, jsonb), public.fiche_proche(uuid),
  public.repondre_desaccord(uuid, text, text), public.mes_desaccords(), public.desaccords_a_trancher(), public.fiches_a_reclamer(),
  public.enfants_du_conjoint()
  to authenticated;
-- arbre garde ses droits d'avant (create or replace ne les change pas)
-- niveau_personne garde ses droits d'avant (create or replace ne les change pas)

-- ---------------------------------------------------------------------
-- 9. REPRISE DE L'EXISTANT : chaque fiche sans compte reçoit sa ligne « ajoutée par » (rejouable)
-- ---------------------------------------------------------------------
insert into public.personnes_historique (personne_id, auteur_id, auteur_nom, action, champs, le)
select x.id, x.cree_par, case when x.cree_par is null then 'La maison' else nom_affiche(x.cree_par) end, 'ajout',
       array_remove(array[case when x.prenom is not null then 'prenom' end, case when x.nom is not null then 'nom' end,
                          case when x.nom_usage is not null then 'nom_usage' end, case when x.sexe is not null then 'sexe' end,
                          case when x.date_naissance is not null or x.annee_naissance is not null then 'naissance' end,
                          case when x.village_id is not null then 'village' end, case when x.decede then 'deces' end], null),
       coalesce(x.created_at, now())
  from public.personnes x
 where x.profil_id is null and not x.efface
   and not exists(select 1 from public.personnes_historique h where h.personne_id = x.id);

-- ---------------------------------------------------------------------
-- 10. CONTRÔLES DE SORTIE (une erreur annule toute la transaction)
-- ---------------------------------------------------------------------
do $$
declare n int;
begin
  select count(*) into n from pg_trigger where tgrelid = 'public.personnes'::regclass and tgname in ('zz_proches_garde','zz_proches_trace','zz_proches_retrait') and not tgisinternal;
  if n <> 3 then raise exception 'CONTRÔLE : déclencheurs de la garde et de la trace absents (%).', n; end if;
  if not exists(select 1 from pg_trigger where tgrelid = 'public.personnes_fusionnees'::regclass and tgname = 'zz_proches_fusion') then
    raise exception 'CONTRÔLE : déclencheur de réclamation absent.'; end if;
  -- la garde passe après personnes_controler (ordre alphabétique des déclencheurs BEFORE)
  if (select min(tgname) from pg_trigger where tgrelid = 'public.personnes'::regclass and not tgisinternal
        and tgname in ('personnes_controler','zz_proches_garde')) <> 'personnes_controler' then
    raise exception 'CONTRÔLE : ordre des déclencheurs inattendu.'; end if;
  if position('_parente_proche' in pg_get_functiondef('public.niveau_personne(uuid)'::regprocedure)) = 0 then
    raise exception 'CONTRÔLE : niveau_personne n''a pas sa branche famille proche.'; end if;
  if has_function_privilege('anon', 'public.ajouter_proche(uuid, text, jsonb, uuid)', 'execute')
     or has_function_privilege('anon', 'public.fiche_proche(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._parente_proche(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._peut_completer(uuid)', 'execute') then
    raise exception 'CONTRÔLE : droits trop larges.'; end if;
  if not has_function_privilege('authenticated', 'public.ajouter_proche(uuid, text, jsonb, uuid)', 'execute') then
    raise exception 'CONTRÔLE : ajouter_proche fermé aux membres.'; end if;
  if has_table_privilege('authenticated', 'public.personnes_desaccords', 'select')
     or has_table_privilege('anon', 'public.personnes_historique', 'select') then
    raise exception 'CONTRÔLE : tables lisibles en direct.'; end if;
  if exists(select 1 from public.personnes x where x.profil_id is null and not x.efface
              and not exists(select 1 from public.personnes_historique h where h.personne_id = x.id)) then
    raise exception 'CONTRÔLE : des fiches sans compte n''ont pas leur ligne « ajoutée par ».'; end if;
  -- le répertoire ne lit que les comptes : un proche ajouté n'y entre jamais
  if position('from profils p' in pg_get_functiondef((select oid from pg_proc where proname = 'repertoire' and pronamespace = 'public'::regnamespace limit 1))) = 0 then
    raise exception 'CONTRÔLE : repertoire() ne lit plus profils : vérifier qu''un proche sans compte n''y entre pas.'; end if;
  if not exists(select 1 from pg_trigger where tgrelid = 'public.demandes_rattachement'::regclass and tgname = 'zz_proches_rattachement') then
    raise exception 'CONTRÔLE : réunion des fiches à la confirmation d''un lien absente.'; end if;
  if position('virtuels' in pg_get_functiondef('public.arbre(uuid, integer, boolean)'::regprocedure)) = 0 then
    raise exception 'CONTRÔLE : arbre n''a pas les enfants du conjoint.'; end if;
  -- vérification du 28/12
  if position('_sang(ma_personne(), p, 4)' in pg_get_functiondef('public.niveau_personne(uuid)'::regprocedure)) = 0 then
    raise exception 'CONTRÔLE : niveau_personne sans la lecture des cousins germains.'; end if;
  if position('toujours une confirmation' in pg_get_functiondef('public.c_est_moi(uuid)'::regprocedure)) = 0 then
    raise exception 'CONTRÔLE : c_est_moi relie encore sans confirmation.'; end if;
  if position('relais' in pg_get_functiondef('public._effacer_fiches_de(uuid)'::regprocedure)) = 0 then
    raise exception 'CONTRÔLE : _effacer_fiches_de efface encore les fiches complétées par d''autres.'; end if;
  if position('_proches_reunir_parents' in pg_get_functiondef('public.repondre_fusion(uuid, boolean)'::regprocedure)) = 0 then
    raise exception 'CONTRÔLE : repondre_fusion ne réunit pas les parents avant la fusion.'; end if;
  if has_function_privilege('authenticated', 'public._proches_reunir_parents(uuid, uuid)', 'execute') then
    raise exception 'CONTRÔLE : _proches_reunir_parents ouvert aux membres.'; end if;
  if has_function_privilege('anon', 'public.c_est_moi(uuid)', 'execute') or has_function_privilege('authenticated', 'public._effacer_fiches_de(uuid)', 'execute') then
    raise exception 'CONTRÔLE : droits de c_est_moi ou de _effacer_fiches_de trop larges.'; end if;
  raise notice 'famille_proches : contrôles OK.';
end $$;

commit;
