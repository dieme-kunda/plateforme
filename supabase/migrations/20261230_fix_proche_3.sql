-- =====================================================================================================================
--  DIÉMÉ KUNDA : fix_proche_3.sql — 3e correctif « Payer pour un proche » (après fix_trouver_proche.sql PUIS fix_proche_2.sql)
--  Idempotent, begin/commit, gardes md5 (version de fix_proche_2 / production OU version de ce lot). Branche fix-proche-3.
--  Indépendant de coffre_pieces, adresse_postale, referentiels, qui_fait_quoi, avenir_documents. Retour : fix_proche_3.retour_arriere.sql.
--  ORDRE : front d'abord (Famille.tsx affiche « Demande envoyée » quand le nom n'est pas donné), puis ce SQL.
--
--  E1 (régression du 2e correctif) : après une vraie réclamation (c_est_moi puis repondre_fusion), le créateur ne pouvait plus payer
--     la cotisation (frère, demi-frère, petit-enfant). repondre_fusion garde maintenant la trace du consentement du membre
--     (table consentements_fiches : membre, créateur de la fiche absorbée, qui a accepté) ; _lien_fiable_paiement la lit.
--  R2 : un membre du gouvernement pouvait se déclarer parent de n'importe qui (gere_personne vaut vrai partout pour lui).
--     - relier_personnes et la règle RLS d'écriture de liens exigent la gestion des deux fiches SANS le raccourci du rôle
--       (_gere_personne_famille) ; foyer_membres n'est plus modifiable par l'API (seulement par les fonctions ; le gouvernement
--       garde la suppression). ajouter_proche : même règle pour le contrôle du 2e correctif.
--     - _lien_fiable_paiement ne fait plus confiance d'office à un lien posé par le payeur qui touche sa propre fiche : un lien
--       auto-déclaré vers la fiche d'un autre membre ne compte que si ce membre y a consenti (rattachement accepté, réclamation,
--       lien qu'il a lui-même posé vers le payeur, fiche créée par le payeur, même foyer).
--  R1 : demander_rattachement / mes_rattachements révélaient le nom complet et l'état du compte (suspendu, mineur, sans charte…).
--     - Même réponse quel que soit l'état : une cible injoignable ou inconnue reçoit une demande « en attente » qui ne part jamais
--       (table rattachements_non_remis), annulable comme les autres.
--     - Aucun nom avant acceptation (mes_rattachements, notification de refus) ; la règle RLS ne montre plus la cible au demandeur.
--     - Chaque demande compte dans la limite de 10 essais par heure de trouver_proche (annuler ne rend pas l'essai).
--  Messages d'ajouter_proche : ce que fait concrètement l'autre parent ; « Vous êtes son parent : … depuis votre propre fiche ».
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public.ajouter_proche(uuid,text,jsonb,uuid)', 'e933d779084827ed5c9a26c9702fc8df', 'b4e2c3513dd703005531d4ce70a8d269'),
      ('public._lien_fiable_paiement(liens,uuid,uuid)', '9f4fc7801896808a73e0c8706be874d5', 'bf3d5f036646b38f45f64f172b887231'),
      ('public._essai_proche()', 'ba5cd2cbbe6d738047a3bafb5d18f33c', '3b8e0d129802458aa7ea8ef44f07a035'),
      ('public.relier_personnes(uuid,uuid,type_lien_personne,text)', 'fdf89707db956fc5622c6a9b92b14e40', 'fbc857c7125e70df4179f72c9d5525ff'),
      ('public.repondre_fusion(uuid,boolean)', '879e7060206f4614e92f5824173161cc', '13fbf8e26ed2e524b4a10dd312cec5d2'),
      ('public.demander_rattachement(relation_rattachement,text,uuid,uuid,text)', 'cf2510757452aa86e68217f0856eebc9', '704d65b117aea6c0f6ee06c8d2806273'),
      ('public.mes_rattachements()', 'c0fe1a774dd8386accbfb745b495883c', '6727e1863a38f243d3f7aa685fb183a0'),
      ('public.annuler_rattachement(uuid)', '95c83a35054faaa42618e4fd2a2b84e1', 'd9f059a24e1d919936d29796194555ea'),
      ('public._notif_rattachement()', 'daf5cc77f9887fd6c540527a9cb4ce82', '68d8efd02b3c1e8fc5a19f482653e3fc'),
      ('public._lien_famille_paiement(uuid,uuid)', '790719a1ae18729ecbdd657deeac2a57', '790719a1ae18729ecbdd657deeac2a57'),
      ('public.trouver_proche(text,text)', '883d4d705bcfb233389abfb41af214f9', '883d4d705bcfb233389abfb41af214f9'),
      ('public.ouvrir_paiement_pour(text,text,objet_paiement,integer)', 'f3381e93b2253e698d0c56cb929a45df', 'f3381e93b2253e698d0c56cb929a45df'),
      ('public._gere_personne_famille(uuid)', '003f4385472b3d9dcf47ed4ccf9f9887', '003f4385472b3d9dcf47ed4ccf9f9887')
    ) v(sig, avant, apres) loop
    if to_regprocedure(r.sig) is null then raise exception 'fix_proche_3 : % introuvable (fix_trouver_proche puis fix_proche_2 appliqués ?). Relire.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and h <> r.apres then
      raise exception 'fix_proche_3 : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  -- Règles RLS remplacées : celles d'avant (production) ou celles de ce lot
  if not exists (select 1 from pg_policy where polrelid = 'public.liens'::regclass and polname = 'i_liens'
                   and pg_get_expr(polwithcheck, polrelid) in ('(gere_personne(de_id) AND gere_personne(vers_id))',
                                                               '(_gere_personne_famille(de_id) AND _gere_personne_famille(vers_id))'))
     or not exists (select 1 from pg_policy where polrelid = 'public.demandes_rattachement'::regclass and polname = 'r_rattachements'
                   and pg_get_expr(polqual, polrelid) in ('((demandeur_id = auth.uid()) OR (cible_id = auth.uid()) OR est_gouvernement())',
                                                          '((cible_id = auth.uid()) OR est_gouvernement())'))
     or not exists (select 1 from pg_policy where polrelid = 'public.foyer_membres'::regclass and polname in ('w_foyer_membres', 'd_foyer_membres')) then
    raise exception 'fix_proche_3 : règles RLS de liens / demandes_rattachement / foyer_membres inattendues. Relire.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Tables (aucune donnée sensible ; aucune lecture par l'API)
create table if not exists public.consentements_fiches (
  id bigserial primary key,
  membre_id uuid not null references public.profils(id) on delete cascade,     -- le membre qui a dit « c'est moi » / confirmé
  createur_id uuid,                                                             -- qui avait créé la fiche réclamée
  accepte_par uuid,                                                             -- qui a accepté la réunion des fiches
  propose_par uuid,
  le timestamptz not null default now()
);
create index if not exists consentements_fiches_membre_idx on public.consentements_fiches (membre_id);
alter table public.consentements_fiches enable row level security;
revoke all on public.consentements_fiches from public, anon, authenticated;
revoke all on sequence public.consentements_fiches_id_seq from public, anon, authenticated;
comment on table public.consentements_fiches is 'Réclamation de fiche acceptée (c_est_moi + repondre_fusion) : preuve du consentement du membre, lue par _lien_fiable_paiement.';

create table if not exists public.rattachements_non_remis (
  id uuid primary key default gen_random_uuid(),
  demandeur_id uuid not null references public.profils(id) on delete cascade,
  cible_ref text not null,                    -- id du compte injoignable, ou numéro tapé inconnu (pour ne pas doubler)
  relation relation_rattachement not null,
  statut text not null default 'en_attente' check (statut in ('en_attente', 'annulee')),
  created_at timestamptz not null default now(),
  repondu_le timestamptz
);
create index if not exists rattachements_non_remis_demandeur_idx on public.rattachements_non_remis (demandeur_id, statut);
alter table public.rattachements_non_remis enable row level security;
revoke all on public.rattachements_non_remis from public, anon, authenticated;
comment on table public.rattachements_non_remis is 'Demande de rattachement vers un compte injoignable ou inconnu : montrée « en attente » au demandeur, jamais remise (même réponse qu''une vraie demande).';

-- Date d'application de ce lot (une seule ligne, posée à la 1re application) : les liens posés AVANT gardent la règle du 2e correctif
create table if not exists public.correctif_proche_3 (applique_le timestamptz not null);
alter table public.correctif_proche_3 enable row level security;
revoke all on public.correctif_proche_3 from public, anon, authenticated;
insert into public.correctif_proche_3 (applique_le) select now() where not exists (select 1 from public.correctif_proche_3);

-- ---------------------------------------------------------------- 2. Compteur d'essais commun (trouver_proche, ouvrir_paiement_pour, demander_rattachement)
create or replace function public._essai_compte() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('essais_proche:' || auth.uid()::text, 0));
  delete from essais_proche where profil_id = auth.uid() and le < now() - interval '1 day';
  select count(*) into n from essais_proche where profil_id = auth.uid() and le > now() - interval '1 hour';
  if n >= 10 then
    raise exception 'Vous avez fait 10 recherches en une heure : par sécurité, attendez une heure avant de réessayer. La trésorerie peut aussi vous aider.';
  end if;
  insert into essais_proche (profil_id) values (auth.uid());
end $$;
revoke all on function public._essai_compte() from public, anon, authenticated;

create or replace function public._essai_proche() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if est_mineur(auth.uid()) or not _profil_actif(auth.uid()) then
    raise exception 'Payer pour un proche est réservé aux membres majeurs dont la carte n’est pas suspendue.';
  end if;
  perform _essai_compte();
end $$;
revoke all on function public._essai_proche() from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. E1 + R2 : lien fiable pour le paiement
create or replace function public._consentement_paiement(a uuid, pa uuid, y personnes) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select y.cree_par = a                                                              -- fiche créée par le payeur
      or exists (select 1 from consentements_fiches c where c.membre_id = y.profil_id and a in (c.createur_id, c.accepte_par))
      or exists (select 1 from demandes_rattachement r where r.statut = 'acceptee'
                   and ((r.demandeur_id = a and r.cible_id = y.profil_id) or (r.demandeur_id = y.profil_id and r.cible_id = a)))
      or exists (select 1 from liens d where d.cree_par is distinct from a               -- lien posé par quelqu'un d'autre que le payeur
                   and ((d.de_id = y.id and d.vers_id = pa) or (d.de_id = pa and d.vers_id = y.id)))
      or exists (select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
                  where f.personne_id = y.id and g.personne_id = pa);
$$;
revoke all on function public._consentement_paiement(uuid, uuid, personnes) from public, anon, authenticated;

create or replace function public._lien_fiable_paiement(l liens, a uuid, pa uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- Un lien posé par le payeur (y compris sur sa propre fiche) ne compte que s'il ne touche aucune fiche d'un autre membre
  -- qui n'y a pas consenti. Liens posés avant ce lot : règle du 2e correctif (un lien sur la fiche du payeur compte), et un lien
  -- repris par une réunion de fiches sur la fiche d'un membre (réclamation faite avant ce lot) compte aussi.
  with c as (select applique_le from correctif_proche_3 limit 1)
  select l.cree_par is distinct from a
      or (l.created_at < (select applique_le from c) and pa in (l.de_id, l.vers_id))
      or not exists (
           select 1 from personnes y
            where y.id in (l.de_id, l.vers_id) and y.id is distinct from pa
              and y.profil_id is not null and y.profil_id <> a
              and not _consentement_paiement(a, pa, y)
              and not (l.created_at < (select applique_le from c)
                       and exists (select 1 from personnes_fusionnees f where f.gardee = y.id and f.le = l.created_at)));
$$;
revoke all on function public._lien_fiable_paiement(liens, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4. R2 : relier_personnes, règles RLS de liens et foyer_membres
create or replace function public.relier_personnes(p_de uuid, p_vers uuid, p_type type_lien_personne, p_qualite text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r uuid;
begin
  perform _exiger_membre_adulte();
  -- fix_proche_3 : gérer les deux fiches pour de vrai ; le rôle gouvernement n'ouvre pas ce droit
  if not (_gere_personne_famille(p_de) and _gere_personne_famille(p_vers)) then
    raise exception 'Pour relier votre fiche à celle d''un autre membre, envoyez une demande de rattachement.';
  end if;
  insert into liens (de_id, vers_id, type, qualite) values (p_de, p_vers, p_type, p_qualite) returning id into r;
  return r;
end $function$;

drop policy if exists i_liens on public.liens;
create policy i_liens on public.liens for insert with check (_gere_personne_famille(de_id) and _gere_personne_famille(vers_id));

drop policy if exists w_foyer_membres on public.foyer_membres;
drop policy if exists d_foyer_membres on public.foyer_membres;
create policy d_foyer_membres on public.foyer_membres for delete using (est_gouvernement());   -- ajouter / déplacer : par les fonctions seulement

-- ---------------------------------------------------------------- 5. ajouter_proche (messages ; contrôle sans le raccourci du rôle)
CREATE OR REPLACE FUNCTION public.ajouter_proche(p_depuis uuid, p_lien text, p_donnees jsonb, p_avec uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  -- fix_proche_2 / fix_proche_3 : depuis une fiche qui n'est pas la mienne, aucun lien n'est écrit sur la fiche d'un AUTRE membre
  -- (parent en commun, autre parent, parents de la fiche) : sinon on se fabrique une parenté avec n'importe qui.
  -- Le rôle gouvernement n'ouvre pas ce droit (_gere_personne_famille, sans le raccourci de gere_personne).
  if depuis <> moi and exists (
       select 1 from personnes y
        where y.id in (select p_avec where p_lien in ('enfant', 'demi_frere_soeur')
                       union all select unnest(parents) where p_lien = 'frere_soeur')
          and y.profil_id is not null and y.profil_id <> auth.uid() and not _gere_personne_famille(y.id)) then
    raise exception '%', case
      when p_lien = 'enfant' then
        'L’autre parent a son compte : vous ne pouvez pas le relier à cet enfant à sa place. Ajoutez l’enfant sans choisir l’autre parent. '
        || 'Ensuite, l’autre parent l’ajoute depuis son espace : « Ma famille » › « Ajouter un proche » › « Mon enfant ». '
        || 'La fiche que vous avez créée lui sera proposée (« Une fiche presque pareille existe déjà ») et vous confirmerez que c’est la même personne.'
      when exists (select 1 from liens l where l.de_id = moi and l.vers_id = depuis and l.type = 'parent') then
        'Vous êtes son parent : ajoutez ce frère ou cette sœur depuis votre propre fiche, comme votre enfant : '
        || '« Ma famille » › « Ajouter un proche » › « Mon enfant », en choisissant l’autre parent.'
      else 'Ce parent a son compte : c’est à lui ou à elle d’ajouter ses enfants, depuis son espace (« Ma famille » › « Ajouter un proche »). '
        || 'Vous pouvez aussi lui envoyer une demande de rattachement.' end;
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
end $function$;

-- ---------------------------------------------------------------- 6. E1 : repondre_fusion garde le consentement
CREATE OR REPLACE FUNCTION public.repondre_fusion(p_id uuid, p_accepte boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare f propositions_fusion; m uuid; createur uuid;
begin
  select * into f from propositions_fusion where id = p_id for update;
  if f.id is null or (f.cible is distinct from auth.uid() and not est_gouvernement()) then raise exception 'Proposition introuvable.'; end if;
  if f.statut <> 'en_attente' then raise exception 'Cette proposition a déjà reçu une réponse.'; end if;
  if p_accepte then
    -- fix_proche_3 : qui a créé la fiche absorbée, et la fiche gardée est-elle celle d'un membre ? (avant que _fusionner l'efface)
    select profil_id into m from personnes where id = f.fiche_existante;
    select cree_par into createur from personnes where id = f.fiche_nouvelle;
    perform _proches_reunir_parents(f.fiche_existante, f.fiche_nouvelle);   -- famille_proches (vérification du 28/12)
    perform _fusionner(f.fiche_existante, f.fiche_nouvelle);
    update propositions_fusion set statut = case when f.cible = auth.uid() then 'acceptee' else 'tranchee' end, repondu_le = now() where id = f.id;
    -- Trace du consentement du membre (il a dit « c'est moi », ou il a confirmé lui-même la proposition) : les liens que le
    -- créateur avait posés sur cette fiche comptent pour « payer pour un proche » (_lien_fiable_paiement).
    if m is not null and (m = f.propose_par or m = auth.uid()) then
      insert into consentements_fiches (membre_id, createur_id, accepte_par, propose_par)
      values (m, createur, auth.uid(), f.propose_par);
    end if;
    return 'fusionnee';
  end if;
  update propositions_fusion set statut = case when f.cible = auth.uid() then 'refusee' else 'tranchee' end, repondu_le = now() where id = f.id;
  return 'refusee';
end $function$;

-- ---------------------------------------------------------------- 7. R1 : rattachement sans oracle
create or replace function public.demander_rattachement(p_relation relation_rattachement, p_numero_membre text DEFAULT NULL::text, p_cible uuid DEFAULT NULL::uuid, p_personne_locale uuid DEFAULT NULL::uuid, p_message text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c profils; r uuid; ref text;
begin
  perform _exiger_membre_adulte();
  perform _ma_personne_assuree();
  if p_personne_locale is not null and not (gere_personne(p_personne_locale)
       and exists(select 1 from personnes where id = p_personne_locale and profil_id is null)) then
    raise exception 'La fiche provisoire indiquée ne vous appartient pas.';
  end if;
  if (select count(*) from demandes_rattachement where demandeur_id = auth.uid() and statut = 'en_attente')
     + (select count(*) from rattachements_non_remis where demandeur_id = auth.uid() and statut = 'en_attente') >= 10 then
    raise exception 'Trop de demandes en attente.';
  end if;
  perform _essai_compte();          -- fix_proche_3 : 10 essais par heure, partagés avec « payer pour un proche » ; jamais rendus
  if p_cible is not null then
    select * into c from profils where id = p_cible; ref := 'id:' || p_cible::text;
  else
    select * into c from profils where numero_membre = upper(btrim(coalesce(p_numero_membre, '')));
    ref := 'num:' || upper(btrim(coalesce(p_numero_membre, '')));
  end if;
  -- même réponse dans tous les cas : une cible injoignable ou inconnue reçoit une demande « en attente » qui ne part jamais
  if c.id is null or c.id = auth.uid() or c.charte_signee_le is null or c.date_naissance is null
     or est_mineur(c.id) or c.foyer_parent_id is not null or c.statut = 'suspendue' then
    ref := coalesce('id:' || c.id::text, ref);
    select id into r from rattachements_non_remis where demandeur_id = auth.uid() and cible_ref = ref and statut = 'en_attente';
    if r is null then
      insert into rattachements_non_remis (demandeur_id, cible_ref, relation) values (auth.uid(), ref, p_relation) returning id into r;
    end if;
    return r;
  end if;
  select id into r from demandes_rattachement where demandeur_id = auth.uid() and cible_id = c.id and statut = 'en_attente';
  if r is not null then return r; end if;
  insert into demandes_rattachement (demandeur_id, cible_id, relation, personne_locale_id, message)
  values (auth.uid(), c.id, p_relation, p_personne_locale, left(p_message, 300)) returning id into r;
  return r;
end $function$;

create or replace function public.mes_rattachements()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'recues', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'de', nom_affiche(d.demandeur_id),
                 'relation', d.relation, 'message', d.message, 'statut', d.statut, 'le', d.created_at) order by d.created_at desc)
              from demandes_rattachement d where d.cible_id = auth.uid()), '[]'::jsonb),
    -- fix_proche_3 : le nom n'est donné qu'une fois la demande acceptée ; les demandes non remises ont la même forme
    'envoyees', coalesce((select jsonb_agg(e.j order by e.le desc) from (
                 select d.created_at as le, jsonb_build_object('id', d.id, 'vers', case when d.statut = 'acceptee' then nom_affiche(d.cible_id) end,
                        'relation', d.relation, 'statut', d.statut, 'le', d.created_at) as j
                   from demandes_rattachement d where d.demandeur_id = auth.uid()
                 union all
                 select n.created_at, jsonb_build_object('id', n.id, 'vers', null, 'relation', n.relation, 'statut', n.statut, 'le', n.created_at)
                   from rattachements_non_remis n where n.demandeur_id = auth.uid()) e), '[]'::jsonb));
$function$;

create or replace function public.annuler_rattachement(p_demande uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  update demandes_rattachement set statut = 'annulee', repondu_le = now()
   where id = p_demande and demandeur_id = auth.uid() and statut = 'en_attente';
  if found then return; end if;
  update rattachements_non_remis set statut = 'annulee', repondu_le = now()       -- fix_proche_3
   where id = p_demande and demandeur_id = auth.uid() and statut = 'en_attente';
  if not found then raise exception 'Demande introuvable.'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public._notif_rattachement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rel text;
begin
  begin
    rel := case new.relation::text when 'parent' then 'son père ou sa mère' when 'enfant' then 'son fils ou sa fille'
                                   when 'conjoint' then 'son conjoint' else 'son frère ou sa sœur' end;
    if tg_op = 'INSERT' and new.statut = 'en_attente' then
      perform notifier(array[new.cible_id], 'famille.rattachement', nom_affiche(new.demandeur_id) || ' veut relier sa fiche à la vôtre',
        'Il ou elle dit que vous êtes ' || rel || '. Confirmez ou refusez dans « Ma famille ».', '/espace#famille',
        'ratt:' || new.id, 1::smallint);
    elsif tg_op = 'UPDATE' and old.statut = 'en_attente' and new.statut in ('acceptee', 'refusee') then
      perform notifier(array[new.demandeur_id], 'famille.rattachement_reponse',
        case when new.statut = 'acceptee' then nom_affiche(new.cible_id) || ' a confirmé le lien' else 'Votre demande de lien n’a pas été confirmée' end,   -- fix_proche_3 : pas de nom sans accord
        case when new.statut = 'acceptee' then 'Vos fiches sont reliées : votre fromager est à jour.' else null end, '/espace#famille',
        'ratt-r:' || new.id, 1::smallint);
    end if;
  exception when others then raise log '_notif_rattachement : %', sqlerrm;
  end;
  return null;
end $function$;

drop policy if exists r_rattachements on public.demandes_rattachement;
create policy r_rattachements on public.demandes_rattachement for select using (cible_id = auth.uid() or est_gouvernement());

-- Droits (create or replace les garde ; on les redit)
revoke all on function public.relier_personnes(uuid, uuid, type_lien_personne, text) from public, anon;
grant execute on function public.relier_personnes(uuid, uuid, type_lien_personne, text) to authenticated, service_role;
revoke all on function public.repondre_fusion(uuid, boolean) from public, anon;
grant execute on function public.repondre_fusion(uuid, boolean) to authenticated, service_role;
revoke all on function public.demander_rattachement(relation_rattachement, text, uuid, uuid, text) from public, anon;
grant execute on function public.demander_rattachement(relation_rattachement, text, uuid, uuid, text) to authenticated, service_role;
revoke all on function public.mes_rattachements() from public, anon;
grant execute on function public.mes_rattachements() to authenticated, service_role;
revoke all on function public.annuler_rattachement(uuid) from public, anon;
grant execute on function public.annuler_rattachement(uuid) to authenticated, service_role;
revoke all on function public.ajouter_proche(uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.ajouter_proche(uuid, text, jsonb, uuid) to authenticated, service_role;

commit;
