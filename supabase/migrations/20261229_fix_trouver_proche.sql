-- =====================================================================================================================
--  DIÉMÉ KUNDA : fix_trouver_proche.sql — FUITE P57-1 / P55-1 (« Payer pour un proche » montrait les finances de n'importe qui)
--  Règle de la maison : les cotisations et paiements d'une personne ne sont visibles que d'elle, de la trésorerie et de la présidence.
--  Idempotent (rejouable), begin/commit, gardes md5 sur chaque fonction remplacée (version production du 29/12 OU version de ce lot).
--  Indépendant de coffre_pieces.sql, adresse_postale.sql et referentiels.sql (aucune fonction ni table commune) : s'applique avant ou après.
--  Retour arrière exact : fix_trouver_proche.retour_arriere.sql. Tests : fix_trouver_proche_tests.sql.
--
--  ORDRE DE MISE EN PRODUCTION : déployer D'ABORD le front (branche fix-proche : Paiements.tsx + app/api/paiement/route.ts, qui lisent
--  les deux formes de réponse), PUIS ce SQL. Les deux fonctions renvoient désormais { erreur } au lieu de lever une exception quand la
--  personne n'est pas trouvée (sinon l'essai raté serait annulé avec la transaction et ne compterait pas dans la limite).
--
--  1. trouver_proche(numero, nom) :
--     - lien de famille réel (même foyer, conjoint marié/en union, parent/enfant, frère/sœur, grand-parent/petit-enfant, enfant mineur
--       rattaché au compte) : prénom + initiale, carte à régler oui/non, cotisation possible / à régler oui/non, montants, échéancier en
--       place oui/non. AUCUNE date, pas de « senior » (le montant suffit).
--     - sinon : prénom + initiale + carte à régler oui/non + tarif de la carte. Rien d'autre (ni cotisation, ni senior, ni plan, ni dates,
--       ni suspension : « carte à régler » vaut non si elle est suspendue ou sans charte).
--     - chaque recherche réussie est inscrite au journal (objet profil, sans montant ni date).
--  2. Limite : 10 essais par heure et par compte, ratés compris, partagée entre trouver_proche et ouvrir_paiement_pour
--     (table essais_proche : compte + heure, RLS sans règle, aucun accès par l'API).
--  3. _proche : numéro tolérant (« 61 », « 0061 », « dk-2026-61 », « DK 2026 0061 »), nom sans accent ni casse (déjà),
--     un seul message d'échec, que la personne existe ou non.
--  4. ouvrir_paiement_pour : même limite ; la cotisation ne se paie que pour un proche de la famille ; aucun message ne donne de date
--     ni d'état (suspension, charte) à quelqu'un qui n'est pas de la famille.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public.trouver_proche(text,text)', 'a3d993c02b4ea1d56af549e9f5db4f10', '883d4d705bcfb233389abfb41af214f9'),
      ('public._proche(text,text)', 'a0fbb42237ae629a04103dfae44894ae', '0fe9c9509e5c073ef5c52469a4982e9d'),
      ('public.ouvrir_paiement_pour(text,text,objet_paiement,integer)', '1f8ec6e6fab454d948fad81e5fe26c01', '68f2d424073fda273a378639276d89b9')
    ) v(sig, avant, apres) loop
    if to_regprocedure(r.sig) is null then raise exception 'fix_trouver_proche : % introuvable. Relire avant d''appliquer.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and h <> r.apres then
      raise exception 'fix_trouver_proche : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regprocedure('public._personne_de(uuid)') is null or to_regprocedure('public.carte_valide(uuid)') is null
     or to_regprocedure('public._senior_par_age(profils)') is null or to_regprocedure('public._montant_reglage(text)') is null
     or to_regprocedure('public.fin_carte(date)') is null or to_regprocedure('public.nom_affiche(uuid)') is null
     or to_regprocedure('public._norm_nom(text)') is null or to_regclass('public.journal') is null
     or to_regclass('public.liens') is null or to_regclass('public.foyer_membres') is null then
    raise exception 'fix_trouver_proche : fonctions ou tables attendues absentes. Relire.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Compteur d'essais (aucune donnée sensible : un compte, une heure)
create table if not exists public.essais_proche (
  profil_id uuid not null references public.profils(id) on delete cascade,
  le timestamptz not null default now()
);
create index if not exists essais_proche_profil_le_idx on public.essais_proche (profil_id, le);
alter table public.essais_proche enable row level security;      -- aucune règle : personne ne lit ni n'écrit par l'API
revoke all on public.essais_proche from public, anon, authenticated;
comment on table public.essais_proche is 'Payer pour un proche : heure de chaque essai de recherche (10 par heure et par compte). Rien d''autre. Purgé après un jour.';

create or replace function public._essai_proche() returns void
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
revoke all on function public._essai_proche() from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. Lien de famille réel entre deux comptes (payeur, bénéficiaire)
create or replace function public._lien_famille_paiement(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with x as (select _personne_de(a) as pa, _personne_de(b) as pb)
  select coalesce((select a is not null and b is not null and a <> b and (
       -- enfant mineur rattaché au compte d'un parent
       exists (select 1 from profils p where (p.id = a and p.foyer_parent_id = b) or (p.id = b and p.foyer_parent_id = a))
    or (pa is not null and pb is not null and (
         -- même foyer
         exists (select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id where f.personne_id = pa and g.personne_id = pb)
         -- conjoint (mariage ou union, pas séparés ni divorcés)
      or exists (select 1 from liens l where l.type = 'conjoint' and coalesce(l.qualite, 'mariage') in ('mariage', 'union')
                   and ((l.de_id = pa and l.vers_id = pb) or (l.de_id = pb and l.vers_id = pa)))
         -- parent / enfant
      or exists (select 1 from liens l where l.type = 'parent' and ((l.de_id = pa and l.vers_id = pb) or (l.de_id = pb and l.vers_id = pa)))
         -- frère / sœur (un parent en commun)
      or exists (select 1 from liens l1 join liens l2 on l2.de_id = l1.de_id and l2.type = 'parent'
                  where l1.type = 'parent' and l1.vers_id = pa and l2.vers_id = pb)
         -- grand-parent / petit-enfant
      or exists (select 1 from liens l2 join liens l1 on l1.de_id = l2.vers_id and l1.type = 'parent'
                  where l2.type = 'parent' and ((l2.de_id = pa and l1.vers_id = pb) or (l2.de_id = pb and l1.vers_id = pa))))))
    from x), false);
$$;
revoke all on function public._lien_famille_paiement(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. _proche : numéro tolérant, un seul message d'échec
create or replace function public._proche(p_numero text, p_nom text)
 RETURNS profils
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b profils; g text[]; annee int; rang int; n int;
  echec constant text := 'Aucun membre ne correspond à ce numéro et ce nom. Vérifiez le numéro sur sa carte.';
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if _norm_nom(p_nom) = '' then raise exception '%', echec; end if;
  select * into b from profils where upper(numero_membre) = upper(btrim(coalesce(p_numero, '')));
  if b.id is null and upper(coalesce(p_numero, '')) ~ '^\s*(DK)?[\s._/-]*[0-9]+([\s._/-]+[0-9]+)?\s*$' then
    -- « 61 », « 0061 », « dk-2026-61 », « DK 2026 0061 », « DK20260061 »
    g := array(select m[1] from regexp_matches(p_numero, '[0-9]+', 'g') m);
    if array_length(g, 1) = 2 and length(g[1]) = 4 and length(g[2]) <= 6 then annee := g[1]::int; rang := g[2]::int;
    elsif array_length(g, 1) = 1 and length(g[1]) <= 4 then rang := g[1]::int;
    elsif array_length(g, 1) = 1 and length(g[1]) between 8 and 10 then annee := left(g[1], 4)::int; rang := substr(g[1], 5)::int;
    end if;
    if rang > 0 then
      select count(*) into n from profils x
       where x.numero_membre ~ '^DK-[0-9]{4}-[0-9]{1,6}$' and split_part(x.numero_membre, '-', 3)::int = rang
         and (annee is null or split_part(x.numero_membre, '-', 2)::int = annee) and _norm_nom(x.nom) = _norm_nom(p_nom);
      if n = 1 then
        select * into b from profils x
         where x.numero_membre ~ '^DK-[0-9]{4}-[0-9]{1,6}$' and split_part(x.numero_membre, '-', 3)::int = rang
           and (annee is null or split_part(x.numero_membre, '-', 2)::int = annee) and _norm_nom(x.nom) = _norm_nom(p_nom);
      end if;
    end if;
  end if;
  if b.id is null or _norm_nom(b.nom) = '' or _norm_nom(b.nom) <> _norm_nom(p_nom) then
    raise exception '%', echec;
  end if;
  if b.id = auth.uid() then raise exception 'C’est votre propre numéro : payez depuis votre carte, plus haut.'; end if;
  return b;
end $function$;

-- ---------------------------------------------------------------- 4. trouver_proche : ce qu'il faut pour payer, selon le lien
create or replace function public.trouver_proche(p_numero text, p_nom text)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b profils; lien boolean; carte_reglee boolean; cotis boolean;
begin
  perform _essai_proche();                 -- compte AVANT la recherche : les essais ratés comptent aussi
  begin
    b := _proche(p_numero, p_nom);
  exception when raise_exception then
    return jsonb_build_object('erreur', sqlerrm);   -- pas d'exception : l'essai reste compté
  end;
  lien := _lien_famille_paiement(auth.uid(), b.id);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'recherche « payer pour un proche »', 'profil', b.id::text,
          jsonb_build_object('lien_famille', lien));
  carte_reglee := b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date);
  if not lien then
    return jsonb_build_object('prenom', b.prenom, 'initiale', left(coalesce(b.nom, ''), 1), 'numero', b.numero_membre, 'lien', false,
      'carte_a_regler', not carte_reglee and b.statut is distinct from 'suspendue' and b.charte_signee_le is not null,
      'tarif_carte', _montant_reglage('tarif_carte'));
  end if;
  cotis := carte_valide(b.id);
  return jsonb_build_object('prenom', b.prenom, 'initiale', left(coalesce(b.nom, ''), 1), 'numero', b.numero_membre, 'lien', true,
    'charte', b.charte_signee_le is not null, 'suspendue', b.statut = 'suspendue',
    'carte_a_regler', not carte_reglee, 'tarif_carte', _montant_reglage('tarif_carte'),
    'cotisation_possible', cotis,
    'cotisation_a_regler', cotis and coalesce(b.cotisation_a_jour_jusquau < current_date, true),
    'tarif_cotisation', case when cotis then _montant_reglage(case when _senior_par_age(b) then 'tarif_senior' else 'tarif_cotisation' end) end,
    'plan_actif', cotis and exists (select 1 from paiements_en_ligne where profil_id = b.id and echeances > 1 and statut = 'paye'
                                     and coalesce(fin_echeancier, current_date) >= current_date));
end $function$;

-- ---------------------------------------------------------------- 5. ouvrir_paiement_pour : même limite, cotisation réservée à la famille
create or replace function public.ouvrir_paiement_pour(p_numero text, p_nom text, p_objet objet_paiement, p_echeances integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare b profils; moi profils; m numeric; lib text; obj objet_paiement := p_objet; n int := coalesce(p_echeances, 1); nouvel paiements_en_ligne; email text;
  lien boolean;
begin
  perform _essai_proche();                 -- même compteur que trouver_proche, essais ratés compris
  begin
    b := _proche(p_numero, p_nom);
    lien := _lien_famille_paiement(auth.uid(), b.id);
    select * into moi from profils where id = auth.uid();
    if moi.charte_signee_le is null then raise exception 'Signez d’abord la charte pour payer depuis votre espace.'; end if;
    if not lien and (b.statut = 'suspendue' or b.charte_signee_le is null) then
      raise exception 'Rien à régler en ligne pour cette personne : voyez avec la trésorerie.';
    end if;
    if b.statut = 'suspendue' then raise exception 'La carte de cette personne est suspendue : prenez contact avec le bureau.'; end if;
    if b.charte_signee_le is null then raise exception 'Cette personne doit d’abord signer la charte (l’accueil peut l’aider).'; end if;
    if n not in (1, 12) then raise exception 'Choix de paiement inconnu.'; end if;
    if n > 1 then n := mois_jusqu_a_decembre(); end if;
    if obj = 'carte' then
      if n <> 1 then raise exception 'La carte se règle en une fois.'; end if;
      if b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date) then
        raise exception 'Sa carte est déjà réglée. Le renouvellement ouvre le 1er octobre.';
      end if;
      m := _montant_reglage('tarif_carte'); lib := _libelle_carte();
    elsif obj in ('cotisation_mensuelle', 'cotisation_senior') then
      if not lien then
        raise exception 'La cotisation se règle en ligne seulement pour un proche de votre famille (même foyer, conjoint, parent, enfant, frère ou sœur, grand-parent). Sinon, voyez avec la trésorerie.';
      end if;
      if not carte_valide(b.id) then raise exception 'Sa carte n’est pas encore active : payez d’abord sa carte.'; end if;
      obj := case when _senior_par_age(b) then 'cotisation_senior' else 'cotisation_mensuelle' end;
      m := _montant_reglage(case when obj = 'cotisation_senior' then 'tarif_senior' else 'tarif_cotisation' end);
      lib := case when obj = 'cotisation_senior' then 'Cotisation senior Diémé Kunda' else 'Cotisation mensuelle Diémé Kunda' end;
      if n > 1 and exists (select 1 from paiements_en_ligne where profil_id = b.id and echeances > 1 and statut = 'paye'
                           and coalesce(fin_echeancier, current_date) >= current_date) then
        raise exception 'Sa cotisation par carte est déjà en place.';
      end if;
    else
      raise exception 'Ce paiement ne se fait pas pour un proche.';
    end if;
    if m is null or m <= 0 then raise exception 'Le montant n’est pas encore réglé dans les réglages.'; end if;
    insert into paiements_en_ligne (profil_id, payeur_id, pour_libelle, objet, montant, echeances)
    values (b.id, moi.id, btrim(coalesce(b.prenom, '') || ' ' || coalesce(b.nom, '')), obj, m, n) returning * into nouvel;
    select u.email into email from auth.users u where u.id = moi.id;
    return jsonb_build_object('id', nouvel.id, 'montant', m, 'echeances', n,
      'libelle', lib || ' pour ' || coalesce(b.prenom, '') || ' ' || left(coalesce(b.nom, ''), 1) || '.',
      'prenom', moi.prenom, 'nom', moi.nom, 'email', email);
  exception when raise_exception then
    return jsonb_build_object('erreur', sqlerrm);   -- message écrit pour les familles ; l'essai reste compté
  end;
end $function$;

-- Droits (create or replace les garde ; on les redit) : rien pour anon
revoke all on function public.trouver_proche(text, text) from public, anon;
revoke all on function public.ouvrir_paiement_pour(text, text, objet_paiement, integer) from public, anon;
revoke all on function public._proche(text, text) from public, anon, authenticated;
grant execute on function public.trouver_proche(text, text) to authenticated, service_role;
grant execute on function public.ouvrir_paiement_pour(text, text, objet_paiement, integer) to authenticated, service_role;

commit;
