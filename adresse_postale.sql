-- =====================================================================================================================
--  DIÉMÉ KUNDA : adresse_postale.sql — ADRESSE POSTALE COMPLÈTE des membres + DIPLÔME OU FORMATION (décisions du président, 29/12/2026)
--  NON APPLIQUÉ EN PRODUCTION. Branche front : referentiels. Idempotent (rejouable), begin/commit, gardes md5 sur chaque fonction remplacée.
--  Prérequis : l'état de production du 29/12 (famille_proches, backoffice_dossier, urgent_26_12…), PUIS demandes_defauts.sql,
--  messagerie_defauts.sql et coffre_pieces.sql. Une fonction commune avec coffre_pieces.sql : mes_donnees(). Ordre décidé (29/12) :
--  coffre_pieces.sql D'ABORD, adresse_postale.sql ENSUITE (la garde md5 l'impose). Retours arrière dans l'ordre inverse :
--  adresse_postale.retour_arriere.sql d'abord (remet la mes_donnees du coffre), puis coffre_pieces.retour_arriere.sql.
--  Indépendant de referentiels.sql (aucune fonction commune).
--  Retour arrière exact : adresse_postale.retour_arriere.sql (fonctions d'avant à l'octet près ; efface les adresses et les formations).
--
--  1. ADRESSE POSTALE (adulte, avec son accord explicite).
--     Choix : une TABLE À PART (adresses_postales), pas des colonnes de profils, pour trois raisons vérifiées dans la base :
--       a. le journal de profils (journaliser) garde la valeur d'origine de chaque champ modifié dans journal_masque (« rien n'est
--          perdu ») : une adresse dans profils y resterait après le retrait de l'accord, alors que le retrait doit l'EFFACER ;
--       b. la lecture directe de profils est ouverte au parent d'un mineur et des fonctions renvoient la ligne entière (mes_donnees,
--          _proche) : rien de tout cela ne touche une table à part ;
--       c. aucune règle RLS : personne ne lit ni n'écrit la table par l'API ; tout passe par 5 fonctions (search_path fixé, rien pour anon).
--     - La personne : mon_adresse_postale(), enregistrer_mon_adresse(… , p_accord) (refusé sans accord coché, refusé pour un mineur),
--       retirer_mon_adresse() (supprime la ligne : l'adresse n'existe plus nulle part).
--     - L'équipe : adresse_postale_existe(personne) (sans l'adresse, non journalisé) et adresse_postale_de(personne) (l'adresse ;
--       CHAQUE lecture est inscrite au journal : « consultation », objet adresse_postale, sans l'adresse elle-même).
--       Qui : la personne ; gouvernement, direction du bureau, secrétariat ; trésorerie (reçus de dons) ; le référent qui la suit
--       ou la direction d'une demande ouverte qui la concerne ou qu'elle a déposée ; un pôle qui traite une de ses demandes au niveau « complet ».
--       PAS : le répertoire, les autres membres, sa famille, un pôle qui n'a que le « partage avec les pôles ».
--     - Effacement : retrait de l'accord, compte effacé (efface_le) ou sortie de la maison (sortie_le) → la ligne est supprimée.
--     - Le journal note l'accord, la modification et le retrait (sans l'adresse) : preuve du consentement.
--     - Pas d'adresse pour un proche sans compte : _proches_donnees le refuse déjà (« seule la personne peut la donner, avec son accord »).
--     - mes_donnees (droit d'accès) renvoie l'adresse et le nombre de lectures par l'équipe.
--  2. DIPLÔME OU FORMATION (adulte, facultatif) : profils.formation et personnes.formation (160 caractères au plus).
--     - Écriture : la personne (profils, comme le métier) ; pour un proche, _ecrire_personne (modifier_personne, ajout d'un proche).
--       Recopie profils → personnes par un déclencheur dédié (zz_formation_vers_personne), sans toucher _profils_vers_personne_v3.
--     - Lecture : la personne et sa famille qui gère la fiche (personne_json, _gere_personne_famille, jamais le gouvernement par ce biais) ;
--       les membres des pôles Éducation & Jeunesse et Entrepreneuriat (hors « jeune relève ») : vue_pole (listes de ces 2 pôles)
--       et dossier_personne. Jamais le répertoire. Le journal ne garde que le nom du champ (_journal_epure).
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes : chaque fonction remplacée est celle attendue (avant ou après ce lot)
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public._ecrire_personne(uuid,jsonb)', '3fac0f12aa8c8cabf25c95b1f76e132f', '680482cfb414970deb9931775c783e57'),
      ('public.personne_json(uuid)', 'dcfb9ee6083e662e45b6a602865fd17c', '8fbcabde2ca74b570d35b38266441bc7'),
      ('public.dossier_personne(uuid,uuid)', '33b3e2ec0bdc40069196f2b76d98e8c2', 'cf5fbcd8dd6f7aad6066a07e5cb739bb'),
      ('public.vue_pole(text)', '908bb679cd188d3376b13742d785155d', '037953b2b6b1fc61fc18921387e14aaa'),
      ('public._journal_epure(text,jsonb)', 'fc30bd57f0e50d5ab5ca851f90a349b7', '07b51d87c43c7bebe8c9ae3d20e94d40'),
      ('public.mes_donnees()', '08565f5173e19a360642b3e91a2e5815', '855f575811f6d9d74d730e172011c268')) v(sig, avant, apres) loop   -- avant : version de coffre_pieces.sql
    if to_regprocedure(r.sig) is null then raise exception 'adresse_postale : % introuvable. Relire avant d''appliquer.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and h <> r.apres then
      raise exception 'adresse_postale : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regprocedure('public._gere_personne_famille(uuid)') is null or to_regprocedure('public._suit_personne(uuid)') is null
     or to_regprocedure('public._demandes_de_personne(uuid)') is null or to_regprocedure('public.niveau_demande(uuid)') is null then
    raise exception 'adresse_postale : fonctions de droits absentes (famille_proches, backoffice_dossier). Relire.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Diplôme ou formation : colonnes
alter table public.profils add column if not exists formation text;
alter table public.personnes add column if not exists formation text;
alter table public.profils drop constraint if exists profils_formation_chk;
alter table public.profils add constraint profils_formation_chk check (char_length(formation) <= 160);
alter table public.personnes drop constraint if exists personnes_formation_check;
alter table public.personnes add constraint personnes_formation_check check (char_length(formation) <= 160);
comment on column public.profils.formation is 'Diplôme ou formation (adulte, facultatif). Vu par la personne et les pôles Éducation et Entrepreneuriat. Jamais au répertoire.';
comment on column public.personnes.formation is 'Diplôme ou formation (adulte, facultatif). Vu par la famille qui gère la fiche et les pôles Éducation et Entrepreneuriat.';

-- Recopie profils → personnes (la fiche lue par les pôles), seulement quand la formation change
create or replace function public._formation_vers_personne() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text;
begin
  if tg_op = 'INSERT' and new.formation is null then return null; end if;
  if tg_op = 'UPDATE' and new.formation is not distinct from old.formation then return null; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update personnes set formation = new.formation where profil_id = new.id and formation is distinct from new.formation;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return null;
end $$;
revoke all on function public._formation_vers_personne() from public, anon, authenticated;
drop trigger if exists zz_formation_vers_personne on public.profils;
create trigger zz_formation_vers_personne after insert or update of formation on public.profils
  for each row execute function public._formation_vers_personne();

-- Qui voit le diplôme ou la formation d'un autre : un membre actif des pôles Éducation ou Entrepreneuriat (hors jeune relève).
-- p_pole : ce pôle-là seulement (vue_pole) ; null : l'un des deux (dossier_personne).
create or replace function public._voit_formation(p_pole text default null) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and _profil_actif(auth.uid()) and exists(
    select 1 from pole_membres m where m.profil_id = auth.uid() and m.fonction <> 'jeune_releve'
       and m.pole_id in ('education','entrepreneuriat') and (p_pole is null or m.pole_id = p_pole));
$$;
revoke all on function public._voit_formation(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. Adresse postale : table à part, sans aucune règle RLS (tout passe par les fonctions)
create table if not exists public.adresses_postales (
  profil_id   uuid primary key references public.profils(id) on delete cascade,
  adresse     text not null check (char_length(btrim(adresse)) between 3 and 200),
  complement  text check (char_length(complement) <= 120),
  code_postal text check (code_postal ~ '^[0-9A-Za-z][0-9A-Za-z -]{1,9}$'),
  ville       text not null check (char_length(btrim(ville)) between 1 and 80),
  pays        text not null default 'France' check (char_length(btrim(pays)) between 2 and 60),
  accord_le   timestamptz not null default now(),
  accord_texte text not null,
  maj_le      timestamptz not null default now()
);
alter table public.adresses_postales enable row level security;
alter table public.adresses_postales force row level security;
revoke all on table public.adresses_postales from public, anon, authenticated;
comment on table public.adresses_postales is 'Adresse postale complète d''un membre adulte, avec son accord (accord_le, accord_texte). Aucune règle RLS : lecture et écriture par les fonctions mon_adresse_postale, enregistrer_mon_adresse, retirer_mon_adresse, adresse_postale_existe, adresse_postale_de (journalisée). Supprimée au retrait de l''accord, à l''effacement du compte ou à la sortie.';

-- Qui, dans l'équipe, peut lire l'adresse d'une personne (fiche personnes.id d'un membre)
create or replace function public._voit_adresse(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists(select 1 from personnes x where x.id = p and x.profil_id is not null and not coalesce(x.efface, false))
     and (
          exists(select 1 from personnes x where x.id = p and x.profil_id = auth.uid())
       or est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances()
       -- (vérification finale, I1) le référent durable de la personne ; au titre d'une demande, seulement tant qu'elle est OUVERTE
       or est_referent_de(p)
       or exists(select 1 from _demandes_de_personne(p) d
                  where d.statut not in ('resolue','close')
                    and (d.referent_id = auth.uid() or dirige_le_pole(d.pole_id) or niveau_demande(d.id) = 'complet'))
       -- la personne qui traite une demande ouverte qu'elle a déposée (même pour un proche) : référent ou direction du pôle
       or exists(select 1 from demandes d join personnes x on x.profil_id = d.auteur_id
                  where x.id = p and d.statut not in ('resolue','close') and (d.referent_id = auth.uid() or dirige_le_pole(d.pole_id))));
$$;
revoke all on function public._voit_adresse(uuid) from public, anon, authenticated;

create or replace function public._adresse_json(a public.adresses_postales) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case when a.profil_id is null then null else jsonb_build_object(
    'adresse', a.adresse, 'complement', a.complement, 'code_postal', a.code_postal, 'ville', a.ville, 'pays', a.pays,
    'accord_le', a.accord_le, 'modifiee_le', a.maj_le) end;
$$;
revoke all on function public._adresse_json(public.adresses_postales) from public, anon, authenticated;

-- La personne : lire son adresse
create or replace function public.mon_adresse_postale() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a adresses_postales;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  select * into a from adresses_postales where profil_id = auth.uid();
  return _adresse_json(a);
end $$;

-- La personne : donner ou corriger son adresse (accord explicite obligatoire, adulte seulement)
create or replace function public.enregistrer_mon_adresse(p_adresse text, p_complement text, p_code_postal text, p_ville text,
                                                          p_pays text, p_accord boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); a adresses_postales; nouveau boolean;
        adr text := nullif(btrim(regexp_replace(coalesce(p_adresse, ''), '\s+', ' ', 'g')), '');
        cpl text := nullif(btrim(regexp_replace(coalesce(p_complement, ''), '\s+', ' ', 'g')), '');
        cp text := nullif(upper(btrim(coalesce(p_code_postal, ''))), '');
        vil text := nullif(btrim(regexp_replace(coalesce(p_ville, ''), '\s+', ' ', 'g')), '');
        pay text := coalesce(nullif(btrim(coalesce(p_pays, '')), ''), 'France');
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  if not exists(select 1 from profils where id = moi and efface_le is null and sortie_le is null) then
    raise exception 'Votre compte n’est plus actif.';
  end if;
  if est_mineur(moi) then raise exception 'L’adresse d’un mineur est celle de son foyer : c’est son parent qui la donne, depuis son propre espace.'; end if;
  if not coalesce(p_accord, false) then raise exception 'Cochez la case d’accord pour que la maison garde votre adresse postale.'; end if;
  if adr is null or char_length(adr) < 3 then raise exception 'Écrivez votre adresse : numéro et rue.'; end if;
  if char_length(adr) > 200 then raise exception 'L’adresse doit tenir en 200 caractères.'; end if;
  if cpl is not null and char_length(cpl) > 120 then raise exception 'Le complément doit tenir en 120 caractères.'; end if;
  if vil is null then raise exception 'Écrivez la ville.'; end if;
  if char_length(vil) > 80 then raise exception 'La ville doit tenir en 80 caractères.'; end if;
  if char_length(pay) > 60 then raise exception 'Le pays doit tenir en 60 caractères.'; end if;
  if lower(pay) = 'france' then
    pay := 'France';
    if cp is null or cp !~ '^[0-9]{5}$' then raise exception 'En France, le code postal a 5 chiffres.'; end if;
  elsif cp is not null and cp !~ '^[0-9A-Z][0-9A-Z -]{1,9}$' then
    raise exception 'Le code postal semble incomplet.';
  end if;
  nouveau := not exists(select 1 from adresses_postales where profil_id = moi);
  insert into adresses_postales (profil_id, adresse, complement, code_postal, ville, pays, accord_le, accord_texte, maj_le)
  values (moi, adr, cpl, cp, vil, pay, now(), 'J’accepte que Diémé Kunda garde mon adresse postale pour m’écrire par courrier. Elle n’est jamais dans le répertoire ni montrée aux autres membres. Je peux retirer mon accord à tout moment : l’adresse est alors effacée.', now())
  on conflict (profil_id) do update set adresse = excluded.adresse, complement = excluded.complement, code_postal = excluded.code_postal,
     ville = excluded.ville, pays = excluded.pays, accord_texte = excluded.accord_texte, maj_le = now()
  returning * into a;
  -- preuve de l'accord, sans l'adresse
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details, personne_id)
  values (moi, nom_affiche(moi), case when nouveau then 'accord' else 'modification' end, 'adresse_postale', moi::text,
          jsonb_build_object('accord', true), (select id from personnes where profil_id = moi limit 1));
  return _adresse_json(a);
end $$;

-- La personne : retirer son accord (l'adresse est supprimée)
create or replace function public.retirer_mon_adresse() returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); n int;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  delete from adresses_postales where profil_id = moi;
  get diagnostics n = row_count;
  if n > 0 then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details, personne_id)
    values (moi, nom_affiche(moi), 'retrait', 'adresse_postale', moi::text, jsonb_build_object('accord', false, 'adresse_effacee', true),
            (select id from personnes where profil_id = moi limit 1));
  end if;
  return n > 0;
end $$;

-- L'équipe : la personne a-t-elle donné une adresse ? (sans l'adresse ; rien n'est journalisé)
create or replace function public.adresse_postale_existe(p_personne uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare prof uuid;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if not _voit_adresse(p_personne) then return jsonb_build_object('peut_voir', false, 'existe', null); end if;
  select profil_id into prof from personnes where id = p_personne;
  return jsonb_build_object('peut_voir', true, 'existe', exists(select 1 from adresses_postales where profil_id = prof));
end $$;

-- L'équipe : lire l'adresse (chaque lecture est inscrite au journal, sans l'adresse)
create or replace function public.adresse_postale_de(p_personne uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare prof uuid; a adresses_postales;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if not _voit_adresse(p_personne) then raise exception 'Adresse non accessible.'; end if;
  select profil_id into prof from personnes where id = p_personne;
  select * into a from adresses_postales where profil_id = prof;
  if prof is distinct from auth.uid() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details, personne_id)
    values (auth.uid(), nom_affiche(auth.uid()), 'consultation', 'adresse_postale', prof::text,
            jsonb_build_object('trouvee', a.profil_id is not null), p_personne);
  end if;
  return _adresse_json(a);
end $$;

revoke all on function public.mon_adresse_postale() from public, anon;
revoke all on function public.enregistrer_mon_adresse(text, text, text, text, text, boolean) from public, anon;
revoke all on function public.retirer_mon_adresse() from public, anon;
revoke all on function public.adresse_postale_existe(uuid) from public, anon;
revoke all on function public.adresse_postale_de(uuid) from public, anon;
grant execute on function public.mon_adresse_postale() to authenticated;
grant execute on function public.enregistrer_mon_adresse(text, text, text, text, text, boolean) to authenticated;
grant execute on function public.retirer_mon_adresse() to authenticated;
grant execute on function public.adresse_postale_existe(uuid) to authenticated;
grant execute on function public.adresse_postale_de(uuid) to authenticated;

-- Effacement du compte ou sortie de la maison : l'adresse est supprimée
create or replace function public._adresse_effacer_profil() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (new.efface_le is not null and old.efface_le is null) or (new.sortie_le is not null and old.sortie_le is null) then
    delete from adresses_postales where profil_id = new.id;
  end if;
  return null;
end $$;
revoke all on function public._adresse_effacer_profil() from public, anon, authenticated;
drop trigger if exists zz_adresse_effacer on public.profils;
create trigger zz_adresse_effacer after update of efface_le, sortie_le on public.profils
  for each row execute function public._adresse_effacer_profil();

-- ---------------------------------------------------------------- 3. Fonctions remplacées (formation ; mes_donnees : adresse)
-- public._ecrire_personne(uuid,jsonb)
CREATE OR REPLACE FUNCTION public._ecrire_personne(p uuid, d jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare inconnus text;
begin
  d := coalesce(d, '{}'::jsonb);
  select string_agg(k, ', ') into inconnus from jsonb_object_keys(d) k
   where k not in ('prenom','nom','sexe','date_naissance','annee_naissance','lieu_naissance','pays_naissance',
                   'village_id','pays_residence','annee_arrivee_france','decede','date_deces','annee_deces',
                   'origine','origine_precision','consentement_origine','visibilite','consentement_personne','au_foyer',
                   'nom_usage','telephone','email','ville','activite','metier','logement','classe','etablissement',
                   'besoins_codes','village2_id','village2_type','notes','mineur_declare','formation');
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
    origine_consentie_le = case when coalesce((d->>'consentement_origine')::boolean, false) then now() else origine_consentie_le end,
    visibilite = case when d ? 'visibilite' then (d->>'visibilite')::visibilite_personne else visibilite end,
    visibilite_consentie_le = case when coalesce((d->>'consentement_personne')::boolean, false) then now() else visibilite_consentie_le end,
    nom_usage = case when d ? 'nom_usage' then nullif(btrim(d->>'nom_usage'), '') else nom_usage end,
    telephone = case when d ? 'telephone' then nullif(btrim(d->>'telephone'), '') else telephone end,
    email = case when d ? 'email' then nullif(lower(btrim(d->>'email')), '') else email end,
    ville = case when d ? 'ville' then nullif(btrim(d->>'ville'), '') else ville end,
    activite = case when d ? 'activite' then nullif(d->>'activite', '') else activite end,
    metier = case when d ? 'metier' then nullif(btrim(d->>'metier'), '') else metier end,
    formation = case when d ? 'formation' then nullif(left(btrim(d->>'formation'), 160), '') else formation end,   -- adresse_postale.sql
    logement = case when d ? 'logement' then nullif(d->>'logement', '') else logement end,
    classe = case when d ? 'classe' then nullif(btrim(d->>'classe'), '') else classe end,
    etablissement = case when d ? 'etablissement' then nullif(btrim(d->>'etablissement'), '') else etablissement end,
    besoins_codes = case when d ? 'besoins_codes' then coalesce(array(select jsonb_array_elements_text(d->'besoins_codes')), '{}') else besoins_codes end,
    village2_id = case when d ? 'village2_id' then nullif(d->>'village2_id', '')::int else village2_id end,
    village2_type = case when d ? 'village2_type' then nullif(d->>'village2_type', '') else village2_type end,
    notes = case when d ? 'notes' then nullif(btrim(d->>'notes'), '') else notes end,
    mineur_declare = case when d ? 'mineur_declare' then nullif(d->>'mineur_declare', '')::boolean else mineur_declare end
  where id = p;
end $function$
;

-- public.personne_json(uuid)
CREATE OR REPLACE FUNCTION public.personne_json(p uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
           'date_naissance', x.date_naissance, 'annee_naissance', x.annee_naissance,
           'lieu_naissance', x.lieu_naissance, 'pays_naissance', x.pays_naissance,
           'village_id', x.village_id, 'village', _village_visible(x.village_id, null, x.profil_id, gere_personne(x.id)), 'village2_id', x.village2_id, 'village2', _village_visible(x.village2_id, null, x.profil_id, gere_personne(x.id)), 'village2_type', x.village2_type,
           'pays_residence', x.pays_residence, 'ville', x.ville,
           'annee_arrivee_france', x.annee_arrivee_france, 'decede', x.decede,
           'date_deces', x.date_deces, 'annee_deces', x.annee_deces,
           'origine', x.origine, 'origine_precision', x.origine_precision,
           'telephone', x.telephone, 'email', x.email, 'activite', x.activite, 'metier', x.metier, 'formation', case when _gere_personne_famille(x.id) then x.formation end, 'logement', x.logement,
           'classe', x.classe, 'etablissement', x.etablissement, 'besoins_codes', x.besoins_codes, 'notes', x.notes,
           'cote_mere', cote_mere(x.id),
           'visibilite', x.visibilite, 'est_membre', x.profil_id is not null,
           'mineur', personne_mineure(x.id), 'mineur_declare', x.mineur_declare,
           'modifiable', gere_personne(x.id), 'photo', x.photo_path)
    from personnes x left join villages v on v.id = x.village_id left join villages v2 on v2.id = x.village2_id
   where x.id = p;
$function$
;

-- public.dossier_personne(uuid,uuid)
CREATE OR REPLACE FUNCTION public.dossier_personne(p_personne uuid DEFAULT NULL::uuid, p_profil uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  pid uuid := coalesce(p_personne, _personne_de(p_profil));
  x personnes; pr profils;
  registre boolean; finances boolean; contact boolean; sante boolean; commission boolean;
  v_dem jsonb; v_pour jsonb; v_foyer jsonb; v_act jsonb; v_fin jsonb; v_suivi jsonb; v_notes jsonb;
  v_eng jsonb; v_avenir jsonb; v_chrono jsonb; v_ident jsonb; v_journal jsonb;
begin
  if pid is null or not peut_ouvrir_dossier(pid) then raise exception 'Dossier introuvable ou non accessible.'; end if;
  select * into x from personnes where id = pid;
  if x.profil_id is not null then select * into pr from profils where id = x.profil_id; end if;

  registre   := est_gouvernement() or est_direction_bureau() or est_secretariat();
  finances   := voit_finances();
  contact    := _voit_contact(pid);
  sante      := _voit_sante(pid);
  commission := _est_commission();

  -- Trace de consultation (RGPD : qui a ouvert quel dossier)
  if not exists (select 1 from journal j where j.acteur_id = auth.uid() and j.action = 'consultation'
                   and j.objet = 'dossier_personne' and j.objet_id = pid::text and j.le > now() - interval '30 minutes') then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'consultation', 'dossier_personne', pid::text, null);
  end if;

  -- Identité utile
  v_ident := jsonb_strip_nulls(jsonb_build_object(
    'personne_id', x.id, 'profil_id', x.profil_id, 'est_membre', x.profil_id is not null,
    'prenom', coalesce(pr.prenom, x.prenom), 'nom', coalesce(pr.nom, x.nom), 'nom_usage', coalesce(pr.nom_usage, x.nom_usage),
    'age', _age(coalesce(pr.date_naissance, x.date_naissance), x.annee_naissance),
    'mineur', case when x.profil_id is not null then est_mineur(x.profil_id) else coalesce(x.mineur_declare, false) end,
    'ville', coalesce(pr.ville, x.ville), 'pays', coalesce(pr.pays, x.pays_residence),
    'village', _village_visible(coalesce(pr.village_id, x.village_id), null, x.profil_id, registre),
    'numero_membre', pr.numero_membre,
    'membre_depuis', case when registre then pr.charte_signee_le end,
    'carte', case when x.profil_id is not null then jsonb_build_object('statut', pr.statut, 'valide', carte_valide(pr.id)) end,
    'activite', x.activite, 'classe', x.classe, 'etablissement', x.etablissement,
    'formation', case when _voit_formation(null) then x.formation end,   -- adresse_postale.sql : pôles Éducation et Entrepreneuriat seulement
    'besoins', case when sante then to_jsonb(x.besoins_codes) else to_jsonb(array_remove(coalesce(x.besoins_codes, '{}'), 'handicap')) end,
    'photo', case when photo_visible(pid) then x.photo_path end,   -- M1 (V5) : chemin seulement à qui peut voir la photo
    'telephone', case when contact then nullif(btrim(coalesce(pr.telephone, x.telephone)), '') end,
    'email', case when contact then coalesce(pr.email, x.email) end,
    'decede', case when x.decede then true end,
    'saisi_par', case when x.profil_id is null and registre then nom_affiche(x.cree_par) end,
    'consentement_poles', case when x.profil_id is not null then pr.consentement_poles_le is not null end
  ));

  -- Ses dossiers (demandes), du plus récent au plus ancien, avec le fil quand l'appelant traite la demande
  select coalesce(jsonb_agg(_demande_json(d, n.niv, true) order by (d.statut in ('resolue','close')), d.created_at desc), '[]'::jsonb)
    into v_dem
    from demandes d cross join lateral (select niveau_demande(d.id) as niv) n
   where d.id in (select dd.id from _demandes_de_personne(pid) dd)
     and n.niv in ('resume','supervision','complet');   -- B2 : plus de ligne « confidentiel »

  -- Demandes qu'il a faites pour des proches (résumé seulement, lien vers le dossier du proche)
  if x.profil_id is not null then
    select coalesce(jsonb_agg(_demande_json(d, n.niv, false) order by d.created_at desc), '[]'::jsonb)
      into v_pour
      from demandes d cross join lateral (select niveau_demande(d.id) as niv) n
     where d.auteur_id = x.profil_id and d.beneficiaire_id is distinct from pid
       and n.niv in ('resume','supervision','complet');
  end if;

  -- Foyer(s) : registre, ou pôle qui traite une de ses demandes, ou direction de pôle si partage consenti (D2).
  -- Le rôle dans le foyer (responsable, conjoint, enfant…) est donné ; le lien d'alliance « Par le mariage »
  -- (profils.lien) ne l'est jamais (D6).
  if registre or contact or _personne_partageable(x) then
    select coalesce(jsonb_agg(jsonb_build_object(
             'foyer_id', f.foyer_id, 'mon_role', f.role,
             'membres', (select coalesce(jsonb_agg(jsonb_build_object(
                            'personne_id', y.id, 'prenom', y.prenom, 'nom', coalesce(y.nom_usage, y.nom), 'role', g.role,
                            'age', _age(y.date_naissance, y.annee_naissance), 'est_membre', y.profil_id is not null,
                            'ouvrable', peut_ouvrir_dossier(y.id),
                            'dossiers_ouverts', (select count(*) from _demandes_de_personne(y.id) dd
                                                  where dd.statut not in ('resolue','close') and niveau_demande(dd.id) <> 'aucun'))
                          order by g.role, y.date_naissance nulls last), '[]'::jsonb)
                         from foyer_membres g join personnes y on y.id = g.personne_id
                        where g.foyer_id = f.foyer_id and y.id <> pid and not coalesce(y.efface, false) and not coalesce(y.decede, false)))), '[]'::jsonb)
      into v_foyer from foyer_membres f where f.personne_id = pid;
  end if;

  -- Activités : par activité, seulement si l'appelant est au registre ou organise l'activité. « Payé » : finances seulement.
  select coalesce(jsonb_agg(a order by a->>'le' desc), '[]'::jsonb) into v_act from (
    select jsonb_strip_nulls(jsonb_build_object('evenement_id', e.id, 'titre', e.titre, 'le', e.debut, 'pole_id', e.pole_id,
             'present', i.pointe_le is not null, 'annulee', i.annulee_le is not null,
             'paye', case when finances then i.paye_le is not null end, 'prix', case when finances then i.prix_applique end)) a
      from inscriptions i join evenements e on e.id = i.evenement_id
     where x.profil_id is not null and i.profil_id = x.profil_id and not i.essai /* v9_demo_inscriptions_essai */ and (registre or peut_gerer_evenement(e.id))
    union all
    select jsonb_build_object('evenement_id', e.id, 'titre', e.titre, 'le', e.debut, 'pole_id', e.pole_id,
             'present', exists(select 1 from presences ps where ps.inscription_id = i.id and ps.personne_id = pid and ps.present),
             'annulee', i.annulee_le is not null, 'inscrit_par', nom_affiche(i.profil_id))
      from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id join evenements e on e.id = i.evenement_id
     where ip.personne_id = pid and not i.essai /* v9_demo_inscriptions_essai */ and (registre or peut_gerer_evenement(e.id))
     limit 200) t;

  -- Finances : trésorerie, président, vice-président
  if finances and x.profil_id is not null then
    v_fin := jsonb_build_object(
      'formule', pr.formule, 'carte_jusquau', pr.carte_valide_jusquau, 'cotisation_jusquau', pr.cotisation_a_jour_jusquau,
      'cotisation_a_jour', coalesce(pr.cotisation_a_jour_jusquau >= current_date, false),
      'virement_permanent_le', pr.virement_permanent_le,
      'paiements', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'numero_recu', p.numero_recu, 'objet', p.objet, 'montant', p.montant,
                       'moyen', p.moyen, 'sens', p.sens, 'le', p.created_at, 'depose', p.depose_en_banque_le is not null) order by p.created_at desc), '[]'::jsonb)
                      from (select * from paiements where profil_id = x.profil_id order by created_at desc limit 100) p),
      'en_ligne', (select coalesce(jsonb_agg(jsonb_build_object('objet', o.objet, 'montant', o.montant, 'statut', o.statut,
                       'echeances', o.echeances, 'fin_echeancier', o.fin_echeancier, 'le', o.created_at, 'pour', o.pour_libelle) order by o.created_at desc), '[]'::jsonb)
                      from (select * from paiements_en_ligne where (profil_id = x.profil_id or payeur_id = x.profil_id) order by created_at desc limit 50) o));
  end if;

  -- Fonds d'avenir : la commission seulement (titre et statut ; le détail reste dans l'écran Fonds d'avenir)
  if commission and x.profil_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'numero', a.numero, 'titre', a.titre, 'statut', a.statut, 'depose_le', a.depose_le)
                              order by a.created_at desc), '[]'::jsonb)
      into v_avenir from dossiers_avenir a where a.profil_id = x.profil_id and a.statut <> 'brouillon';
  end if;

  -- Rapports de suivi (référents, intervenants) : texte si auteur, référent de la personne, ou pôle qui traite la demande liée
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', r.id, 'le', r.created_at, 'type', r.type, 'etat', r.etat, 'auteur', r.auteur_nom,
           'demande_id', r.demande_id, 'prochaine_le', r.prochaine_le,
           'fait', case when lis then r.fait end, 'pas_fait', case when lis then r.pas_fait end, 'texte', case when lis then r.texte end))
           order by r.created_at desc), '[]'::jsonb)
    into v_suivi
    from rapports_suivi r
    cross join lateral (select (r.auteur_id = auth.uid() or est_referent_de(pid)
                                or (r.demande_id is not null and niveau_demande(r.demande_id) = 'complet')) as lis) l
   where r.personne_id = pid
     and (lis or (r.demande_id is null and (registre or _suit_personne(pid)))
              or (r.demande_id is not null and niveau_demande(r.demande_id) in ('supervision','complet')));

  -- Notes internes (celles de mes pôles, ou du secrétariat si j'y ai droit)
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'le', n.created_at, 'pole_id', n.pole_id, 'auteur', nom_affiche(n.auteur_id),
           'texte', n.texte, 'sensible', n.sensible, 'demande_id', n.demande_id) order by n.created_at desc), '[]'::jsonb)
    into v_notes from notes_personne n where n.personne_id = pid and voit_note_personne(n);

  -- Engagements dans la maison (bureau, pôles, accompagnements)
  if x.profil_id is not null then
    v_eng := jsonb_strip_nulls(jsonb_build_object(
      'fonction_bureau', pr.fonction_bureau,
      'poles', (select jsonb_agg(jsonb_build_object('pole_id', m.pole_id, 'fonction', m.fonction)) from pole_membres m where m.profil_id = x.profil_id),
      'benevole', case when pr.benevole then true end, 'intervenant', case when pr.intervenant then true end,
      'accompagnateur', (select a.actif from accompagnateurs a where a.profil_id = x.profil_id),
      'sorties_accompagnees', (select count(*) from accompagnements a where a.profil_id = x.profil_id and a.statut = 'retenu')));
  end if;

  -- Journal de la fiche (registre seulement)
  -- B1 (V5) : jamais le lien d'alliance ni pere / mere / conjoint / jeton de carte (_journal_epure, aussi appliquée
  -- à la source par journaliser) ; les champs financiers (noms seulement) seulement pour voit_finances().
  if registre and x.profil_id is not null then
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('le', j.le, 'qui', j.acteur_nom, 'action', j.action, 'objet', j.objet,
                              'details', nullif(case when finances then _journal_epure(j.objet, j.details)
                                                     else _journal_epure(j.objet, j.details) - 'finances_modifiees' end, '{}'::jsonb)))
                              order by j.le desc), '[]'::jsonb)
      into v_journal from (select * from journal where objet = 'profils' and objet_id = x.profil_id::text order by le desc limit 50) j;
  end if;

  -- Chronologie : tout ce qui précède, à plat, du plus récent au plus ancien (150 lignes)
  select coalesce(jsonb_agg(e order by e->>'le' desc), '[]'::jsonb) into v_chrono from (
    select e from (
      select jsonb_build_object('le', pr.charte_signee_le, 'type', 'inscription', 'texte', 'Entrée dans la maison (charte signée)') e
       where registre and pr.charte_signee_le is not null
      union all
      select jsonb_build_object('le', d->>'created_at', 'type', 'dossier', 'ref', d->>'id',
               'texte', 'Dossier ' || (d->>'numero') || ' ouvert : ' || coalesce(d->>'service', 'demande') || coalesce(' (' || (d->>'pole') || ')', ''))
        from jsonb_array_elements(v_dem) d
      union all
      select jsonb_build_object('le', d->>'updated_at', 'type', 'dossier_clos', 'ref', d->>'id',
               'texte', 'Dossier ' || (d->>'numero') || case when d->>'statut' = 'resolue' then ' résolu' else ' clos' end)
        from jsonb_array_elements(v_dem) d where d->>'statut' in ('resolue','close')
      union all
      select jsonb_build_object('le', m->>'le', 'type', case when (m->>'interne')::boolean then 'note_demande' else 'echange' end, 'ref', d->>'id',
               'texte', (d->>'numero') || ' · ' || case when (m->>'interne')::boolean then 'note interne de ' || coalesce(m->>'qui', 'l’équipe')
                                                     when m->>'de' = 'famille' then 'message de la famille'
                                                     when m->>'de' = 'systeme' then left(m->>'texte', 80)
                                                     else 'réponse de ' || coalesce(m->>'qui', 'l’équipe') end)
        from jsonb_array_elements(v_dem) d, jsonb_array_elements(coalesce(d->'fil', '[]'::jsonb)) m
      union all
      select jsonb_build_object('le', pc->>'le', 'type', 'piece', 'ref', d->>'id',
               'texte', (d->>'numero') || ' · pièce ' || coalesce(pc->>'libelle', pc->>'nature') || ' : ' || (pc->>'etat'))
        from jsonb_array_elements(v_dem) d, jsonb_array_elements(coalesce(d->'pieces', '[]'::jsonb)) pc
      union all
      select jsonb_build_object('le', a->>'le', 'type', 'activite', 'ref', a->>'evenement_id',
               'texte', a->>'titre' || case when (a->>'annulee')::boolean then ' (inscription annulée)' when (a->>'present')::boolean then ' (présent)' else '' end)
        from jsonb_array_elements(v_act) a where (a->>'le')::timestamptz <= now()
      union all
      select jsonb_build_object('le', p->>'le', 'type', 'paiement', 'ref', p->>'id',
               'texte', 'Reçu ' || (p->>'numero_recu') || ' · ' || (p->>'objet') || ' · ' || (p->>'montant') || ' €')
        from jsonb_array_elements(coalesce(v_fin->'paiements', '[]'::jsonb)) p
      union all
      select jsonb_build_object('le', r->>'le', 'type', 'rapport', 'ref', r->>'id', 'texte', 'Rapport de suivi de ' || coalesce(r->>'auteur', 'un référent'))
        from jsonb_array_elements(v_suivi) r
      union all
      select jsonb_build_object('le', n->>'le', 'type', 'note', 'ref', n->>'id', 'texte', 'Note de ' || coalesce(n->>'auteur', 'l’équipe'))
        from jsonb_array_elements(v_notes) n
    ) t where e->>'le' is not null
    order by e->>'le' desc limit 150) z;

  return jsonb_strip_nulls(jsonb_build_object(
    -- 'supervision' : voit le RÉSUMÉ des demandes de tous les pôles (jamais leur contenu, D1)
    --                 le contenu d'une demande se lit seulement quand son 'niveau' vaut 'complet'
    -- 'peut_encaisser' : droit d'encaisser (est_tresorerie), distinct de 'finances' (lecture, D3)
    'droits', jsonb_build_object('registre', registre, 'finances', finances, 'contact', contact, 'sante', sante,
                                 'commission', commission, 'supervision', est_gouvernement() or est_direction_bureau(),
                                 'peut_noter', registre or exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.fonction <> 'jeune_releve'),
                                 'peut_encaisser', est_tresorerie()),
    'identite', v_ident,
    'dossiers', v_dem,
    'demandes_pour_proches', v_pour,
    'foyers', v_foyer,
    'activites', v_act,
    'finances', v_fin,
    'avenir', v_avenir,
    'suivi', v_suivi,
    'notes', v_notes,
    'engagements', v_eng,
    'journal', v_journal,
    'chronologie', v_chrono));
end $function$
;

-- public.vue_pole(text)
CREATE OR REPLACE FUNCTION public.vue_pole(p_pole text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare noms boolean; sante boolean; vf boolean; res jsonb; lst jsonb := '[]'::jsonb; chiffres jsonb := '{}'::jsonb; dem jsonb;
begin
  if not exists(select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  if not (est_du_pole(p_pole) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  noms := dirige_le_pole(p_pole) or est_gouvernement();
  vf := _voit_formation(p_pole);   -- adresse_postale.sql : diplôme ou formation, pôles Éducation et Entrepreneuriat seulement
  sante := dirige_le_pole('solidarite');   -- D4 : handicap pour la direction du pôle Solidarité seulement (avant : + gouvernement)

  select jsonb_build_object(
      'nouvelles', count(*) filter (where statut = 'nouvelle'),
      'en_cours', count(*) filter (where statut in ('prise_en_charge','en_cours')),
      'urgentes', count(*) filter (where urgente and statut not in ('resolue','close')),
      'total', count(*))
    into dem from demandes where pole_id = p_pole
     and (not coalesce(demandes.sante, false) or dirige_le_pole(demandes.pole_id) or demandes.referent_id = auth.uid());   -- B2 (V5) : santé comptée pour la Solidarité habilitée seulement

  drop table if exists _fiches;
  create temp table _fiches on commit drop as
    select x.id, x.prenom, coalesce(x.nom_usage, x.nom) as nom, x.nom as nom_naissance,
           _age(x.date_naissance, x.annee_naissance) as age, x.activite, x.metier, x.logement,
           x.classe, x.etablissement, x.formation,
           case when sante then x.besoins_codes else array_remove(x.besoins_codes, 'handicap') end as besoins_codes,
           coalesce(x.ville, r.ville) as ville, x.pays_residence,
           case when v.valide and v.ecarte_le is null then v.nom end as village, r.id as referent_id,
           trim(coalesce(r.prenom,'') || ' ' || coalesce(r.nom,'')) as referent, r.telephone as referent_tel,
           (x.profil_id is not null) as est_membre
      from personnes x
      join profils r on r.id = coalesce(x.profil_id, x.cree_par)
      left join villages v on v.id = x.village_id
     where _personne_partageable(x);

  if p_pole = 'education' then
    select jsonb_build_object(
        'jeunes', count(*) filter (where age < 26),
        'scolarises', count(*) filter (where activite in ('scolarise','etudiant') or classe is not null),
        'soutien_scolaire', count(*) filter (where 'soutien_scolaire' = any(besoins_codes)),
        'orientation', count(*) filter (where 'orientation' = any(besoins_codes)),
        'stage_alternance', count(*) filter (where 'stage_alternance' = any(besoins_codes)),
        'activites', count(*) filter (where 'activites' = any(besoins_codes)),
        'garde', count(*) filter (where 'garde' = any(besoins_codes)))
      into chiffres from _fiches;
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'classe', classe,
                    'etablissement', etablissement, 'formation', case when vf then formation end, 'besoins', besoins_codes, 'ville', ville,
                    'referent', referent, 'referent_tel', referent_tel) order by cardinality(besoins_codes) desc, age), '[]')
                 into lst from _fiches
                where age < 26 and (cardinality(besoins_codes) > 0 or classe is not null or activite in ('scolarise','etudiant'));
    end if;

  elsif p_pole = 'solidarite' then
    select jsonb_build_object(
        'aines_65', count(*) filter (where age >= 65),
        'retraites', count(*) filter (where activite = 'retraite'),
        'au_pays', count(*) filter (where age >= 65 and pays_residence is not null and pays_residence <> 'France'),
        'handicap', case when sante then count(*) filter (where 'handicap' = any(besoins_codes)) end)
      into chiffres from _fiches;
    chiffres := jsonb_strip_nulls(chiffres);   -- V5 : 'handicap' ABSENT (et non null) hors direction Solidarité, comme le dit le contrat §4.3
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'ville', ville, 'pays', pays_residence, 'besoins', besoins_codes, 'referent', referent, 'referent_tel', referent_tel) order by age desc), '[]')
                 into lst from _fiches where age >= 65 or activite = 'retraite' or 'handicap' = any(besoins_codes);
    end if;

  elsif p_pole = 'juridique' then
    select jsonb_build_object(
        'retraites', count(*) filter (where activite = 'retraite'),
        'proprietaires', count(*) filter (where logement = 'proprietaire'),
        'locataires', count(*) filter (where logement = 'locataire'),
        'heberges', count(*) filter (where logement = 'heberge'))
      into chiffres from _fiches;
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'metier', metier, 'logement', logement, 'ville', ville, 'referent', referent, 'referent_tel', referent_tel)
                    order by age desc nulls last), '[]')
                 into lst from _fiches where activite = 'retraite' or logement is not null;
    end if;

  elsif p_pole = 'entrepreneuriat' then
    select jsonb_build_object(
        'recherche_emploi', count(*) filter (where activite = 'recherche_emploi'),
        'stage_alternance', count(*) filter (where 'stage_alternance' = any(besoins_codes)),
        'en_activite', count(*) filter (where activite = 'en_activite'))
      into chiffres from _fiches;
    chiffres := chiffres || jsonb_build_object('competences',
      (select coalesce(jsonb_object_agg(c, n), '{}') from (
         select c, count(*) n from profils p, unnest(p.competences_codes) c
          where p.consentement_poles_le is not null group by c) z));
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'metier', metier, 'formation', case when vf then formation end, 'besoins', besoins_codes, 'ville', ville, 'referent', referent, 'referent_tel', referent_tel)), '[]')
                 into lst from _fiches where activite = 'recherche_emploi' or 'stage_alternance' = any(besoins_codes);
    end if;

  elsif p_pole in ('culture','village') then
    chiffres := jsonb_build_object(
      'villages', (select coalesce(jsonb_object_agg(village, n), '{}') from (
          select village, count(*) n from _fiches where village is not null group by village order by 2 desc limit 40) z),
      'villages_a_valider', (select count(*) from villages where not valide and ecarte_le is null),
      'langues', (select coalesce(jsonb_object_agg(c, n), '{}') from (
          select c, count(*) n from profils p, unnest(p.langues_codes) c join ref_langues rl on rl.code = c and rl.valide and not rl.sensible and rl.ecartee_le is null where p.consentement_poles_le is not null group by c) z),
      'defunts_registre', (select count(*) from personnes where decede and visibilite <> 'foyer'));

  else
    chiffres := jsonb_build_object(
      'inscrits', (select count(*) from profils where charte_signee_le is not null),
      'cartes_actives', (select count(*) from profils where carte_valide(id)),
      'inscrits_30j', (select count(*) from profils where charte_signee_le > now() - interval '30 days'),
      'familles_accord_poles', (select count(*) from profils where consentement_poles_le is not null));
  end if;

  res := jsonb_build_object('pole', p_pole, 'noms', noms, 'demandes', dem, 'chiffres', chiffres,
                            'liste', case when noms then lst else null end,
                            'familles_accord', (select count(*) from profils where consentement_poles_le is not null));
  return res;
end $function$
;

-- public._journal_epure(text,jsonb)
CREATE OR REPLACE FUNCTION public._journal_epure(p_objet text, d jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when d is null or jsonb_typeof(d) <> 'object' then d else
    (d - array['lien','pere','mere','conjoint','carte_jeton',
               'formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
               'paye_le','paye_note','prix_applique',
               'telephone','email','date_naissance','ville','pays','departement','prenom','nom','nom_usage','village','village2',
               'parrain','enfants','fratrie','langues','langues_codes','competences','competences_codes','metier','formation','activite',
               'logement','disponibilites','disponibilites_codes','apport','apport_codes','annee_arrivee_parents',
               'charte_signature','contact_urgence_nom','contact_urgence_tel','remarque','motif','payeur_nom']
       -- note libre d'un paiement (peut nommer qui a payé) : mise à part aussi
       - case when p_objet = 'paiements' then array['note'] else '{}'::text[] end)
    || case when d ?| array['lien','pere','mere','conjoint'] then '{"famille_modifiee": true}'::jsonb else '{}'::jsonb end
    || case when d ? 'carte_jeton' then '{"nouveau_qr": true}'::jsonb else '{}'::jsonb end
    || coalesce((select jsonb_build_object('finances_modifiees',
                    coalesce(d->'finances_modifiees', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
                              'paye_le','paye_note','prix_applique')
                 having count(*) > 0), '{}'::jsonb)
    || coalesce((select jsonb_build_object('champs_modifies', coalesce(d->'champs_modifies', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('telephone','email','date_naissance','ville','pays','departement','prenom','nom','nom_usage','village','village2',
                              'parrain','enfants','fratrie','langues','langues_codes','competences','competences_codes','metier','formation','activite',
                              'logement','disponibilites','disponibilites_codes','apport','apport_codes','annee_arrivee_parents',
                              'charte_signature','contact_urgence_nom','contact_urgence_tel','remarque','payeur_nom')
                     or (k = 'note' and p_objet = 'paiements')
                 having count(*) > 0), '{}'::jsonb)
    -- le motif d'une suspension de carte ou d'une clôture de cagnotte est rédigé par le bureau : il reste lisible
    -- (celui d'une décision du Fonds d'avenir, qui peut décrire la situation d'une famille, est mis à part)
    || case when d ? 'motif' and p_objet in ('profils','cagnottes') then jsonb_build_object('motif', d->'motif') else '{}'::jsonb end
  end;
$function$
;

-- public.mes_donnees() : (ordre décidé le 29/12) part de la version laissée par coffre_pieces.sql (précisions et aperçus du
-- coffre dans « Mes données ») et y ajoute l'adresse postale et le nombre de lectures par l'équipe
CREATE OR REPLACE FUNCTION public.mes_donnees()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (coffre_pieces) vérification 2, M2 : l'export rend aussi les précisions de la famille et les aperçus des numéros du coffre
declare moi uuid := auth.uid(); p profils; ma_fiche uuid; res jsonb; extra jsonb;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  select * into p from profils where id = moi;
  select id into ma_fiche from personnes where profil_id = moi limit 1;
  res := jsonb_build_object(
    'exporte_le', now(),
    'responsable', 'Diémé Kunda, organisation familiale (association loi 1901, RNA W952016533) — contactdiemekunda@gmail.com',
    'compte', (to_jsonb(p) - array['charte_signature','carte_jeton','saisie_aidee_par','foyer_parent_id'])
              || jsonb_build_object('charte_signee', p.charte_signee_le is not null,
                                    'compte_cree_par_un_proche', p.foyer_parent_id is not null,
                                    'fiche_saisie_avec_aide', p.saisie_aidee_par is not null),
    -- adresse_postale.sql : l'adresse postale et le nombre de lectures par l'équipe
    'adresse_postale', (select jsonb_build_object('adresse', a.adresse, 'complement', a.complement, 'code_postal', a.code_postal,
                                 'ville', a.ville, 'pays', a.pays, 'accord_le', a.accord_le, 'modifiee_le', a.maj_le,
                                 'lectures_par_l_equipe', (select count(*) from journal j where j.objet = 'adresse_postale'
                                                            and j.action = 'consultation' and j.objet_id = moi::text))
                          from adresses_postales a where a.profil_id = moi),
    'consentements', jsonb_build_object('donnees', p.consentement_rgpd, 'repertoire', p.visible_annuaire, 'telephone_visible', p.telephone_visible,
                                        'photos', p.consentement_image, 'nouvelles_par_email', p.consentement_nouvelles,
                                        'partage_poles_depuis', p.consentement_poles_le),
    'personnes_que_je_gere', coalesce((select jsonb_agg(to_jsonb(x) - array['photo_path','notes'] order by x.created_at)
                                         from personnes x where (x.cree_par = moi or x.profil_id = moi) and not coalesce(x.efface, false)), '[]'::jsonb),
    'foyers', coalesce((select jsonb_agg(jsonb_build_object('foyer', fm.foyer_id, 'personne', fm.personne_id, 'role', fm.role))
                          from foyer_membres fm where fm.foyer_id in (select foyer_id from foyer_membres where personne_id = ma_fiche)), '[]'::jsonb),
    'demandes', coalesce((select jsonb_agg(jsonb_build_object(
                   'numero', d.numero, 'service', d.service_id, 'objet', d.objet, 'description', d.description, 'statut', d.statut,
                   'precisions', (select x.texte from demande_precisions x where x.demande_id = d.id),
                   'numeros_au_coffre', coalesce((select jsonb_agg(jsonb_build_object('apercu', c.apercu, 'le', c.cree_le) order by c.cree_le)
                                                    from coffre_numeros c where c.demande_id = d.id), '[]'::jsonb),
                   'deposee_le', d.created_at, 'mise_a_jour_le', d.updated_at,
                   'messages', coalesce((select jsonb_agg(jsonb_build_object('le', m.created_at, 'de_moi', m.auteur_id = moi, 'texte', m.contenu) order by m.created_at)
                                           from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)), '[]'::jsonb),
                   'documents_envoyes', coalesce((select jsonb_agg(jsonb_build_object('nom', pc.nom_fichier, 'le', pc.created_at, 'etat', pc.etat))
                                                    from demande_pieces pc where pc.demande_id = d.id and pc.chemin is not null and pc.fichier_efface_le is null), '[]'::jsonb))
                   order by d.created_at) from demandes d where d.auteur_id = moi), '[]'::jsonb),
    'notes_de_l_equipe', jsonb_build_object(
        'nombre', (select count(*) from notes_personne n where n.personne_id = ma_fiche)
                  + (select count(*) from rapports_suivi r where r.personne_id = ma_fiche),
        'explication', 'Les notes et rapports de suivi écrits par l’équipe vous sont communiqués sur demande (« Demander une copie complète »), après relecture par le secrétariat, pour protéger les autres personnes qui y sont citées.'),
    'inscriptions', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'date', e.debut, 'personnes', i.nb_personnes,
                                                                  'entree_pointee', i.pointe_le is not null, 'annulee_le', i.annulee_le) order by e.debut desc)
                                from inscriptions i join evenements e on e.id = i.evenement_id where i.profil_id = moi), '[]'::jsonb),
    'presences', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'seance', pr.seance, 'present', pr.present) order by pr.seance)
                             from presences pr join inscriptions i on i.id = pr.inscription_id join evenements e on e.id = pr.evenement_id
                            where i.profil_id = moi), '[]'::jsonb),
    'accompagnements', coalesce((select jsonb_agg(jsonb_build_object('activite', e.titre, 'statut', a.statut))
                                   from accompagnements a join evenements e on e.id = a.evenement_id where a.profil_id = moi), '[]'::jsonb),
    'paiements', coalesce((select jsonb_agg(jsonb_build_object('recu', x.numero_recu, 'objet', x.objet, 'montant', x.montant, 'moyen', x.moyen,
                                                               'sens', x.sens, 'le', x.created_at) order by x.created_at desc)
                             from paiements x where x.profil_id = moi), '[]'::jsonb),
    'fonds_avenir', coalesce((select jsonb_agg(jsonb_build_object('numero', a.numero, 'statut', a.statut))
                                from dossiers_avenir a where a.profil_id = moi), '[]'::jsonb),
    'appareils_notifications', coalesce((select jsonb_agg(jsonb_build_object('appareil', a.appareil, 'depuis', a.created_at, 'dernier_envoi', a.dernier_envoi))
                                           from abonnements_push a where a.profil_id = moi), '[]'::jsonb),
    'notifications_gardees', (select count(*) from notifications n where n.profil_id = moi),
    'reglages_notifications', (select to_jsonb(r) - 'jeton_desabonnement' from reglages_notif r where r.profil_id = moi),
    -- Durées décidées par le président (D15, 27/12)
    'durees_de_conservation', jsonb_build_object(
       'compte', 'tant que vous êtes membre, puis anonymisé 3 ans après votre dernière connexion (nous vous prévenons 3 mois avant)',
       'demandes', 'visibles 2 ans après leur clôture, puis le contenu est effacé (seuls restent le service et les dates)',
       'documents_envoyes', 'effacés 6 mois après la clôture de la demande',
       'coffre_des_demandes', 'documents protégés, numéros et précisions effacés 30 jours après la fin de la demande ; journal des ouvertures gardé 12 mois',
       'adresse_postale', 'gardée jusqu’au retrait de votre accord, à l’effacement de votre compte ou à votre sortie de la maison ; chaque lecture par l’équipe est notée au journal',
       'inscriptions', 'téléphone, e-mail des visiteurs, contact d’urgence et remarque effacés 3 mois après l’activité',
       'notifications', 'effacées 90 jours après lecture, 1 an au plus',
       'paiements', 'reçus gardés 10 ans (obligation comptable)',
       'journal', 'aucune valeur personnelle ; journal technique 13 mois, journal du bureau 5 ans ; originaux mis à part 3 ans'));
  -- Compléments selon les lots appliqués (L4 cas limites, L9 gouvernance) : une seule fonction mes_donnees, la plus complète
  if to_regclass('public.demandes_suppression_compte') is not null then
    execute 'select to_jsonb(s) - ''traite_par'' from demandes_suppression_compte s where s.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('suppression_du_compte', extra);
  end if;
  if to_regclass('public.blocages') is not null then
    execute 'select count(*) from blocages b where b.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('membres_bloques', extra);
  end if;
  if to_regclass('public.demandes_rgpd') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(r) - ''traitee_par''), ''[]'') from demandes_rgpd r where r.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('demandes_sur_mes_donnees', extra);
  end if;
  if to_regclass('public.qualites_membre') is not null then
    execute 'select to_jsonb(q) from qualites_membre q where q.profil_id = $1' into extra using moi;
    res := res || jsonb_build_object('qualite', extra);
  end if;
  if to_regclass('public.ag_presences') is not null and to_regclass('public.assemblees') is not null then
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''assemblee'', a.titre, ''date'', a.date_ag)), ''[]'') from assemblees a
              where exists (select 1 from ag_presences x where x.assemblee_id = a.id and x.profil_id = $1)' into extra using moi;
    res := res || jsonb_build_object('assemblees', extra);
  end if;
  -- Intégration L2b : besoins déclarés et rendez-vous avec l'avocate (sans aucun détail d'affaire : il n'y en a pas en base)
  if to_regprocedure('public.mes_besoins()') is not null then
    execute 'select public.mes_besoins()' into extra;
    res := res || jsonb_build_object('besoins_declares', extra);
  end if;
  if to_regprocedure('public.mes_demandes_avocate()') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(x) - ''id''), ''[]'') from public.mes_demandes_avocate() x' into extra;
    res := res || jsonb_build_object('rendez_vous_avocate', extra);
  end if;
  return res;
exception when undefined_column or undefined_table then
  -- un lot postérieur a changé une table : on rend au moins l'essentiel plutôt qu'une erreur
  raise log 'mes_donnees : %', sqlerrm;
  return coalesce(res, jsonb_build_object('exporte_le', now(), 'compte', to_jsonb(p) - array['charte_signature','carte_jeton']));
end $function$
;

commit;
