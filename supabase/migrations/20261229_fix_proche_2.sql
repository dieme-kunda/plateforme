-- =====================================================================================================================
--  DIÉMÉ KUNDA : fix_proche_2.sql — 2e correctif « Payer pour un proche » (après fix_trouver_proche.sql, branche fix-proche-2)
--  Idempotent, begin/commit, gardes md5 (version issue de fix_trouver_proche.sql / production OU version de ce lot).
--  Indépendant de coffre_pieces.sql, adresse_postale.sql, referentiels.sql. Retour arrière : fix_proche_2.retour_arriere.sql.
--  ORDRE : front d'abord (FicheActivite.tsx appelle je_paie_prix_cotisant, et retombe sur l'ancienne fonction tant qu'elle manque), puis ce SQL.
--
--  A. Se fabriquer un lien de famille (démontré) : ajouter_proche, depuis la fiche d'un parent éloigné (non membre), écrivait un lien
--     « parent » partant de la fiche d'un AUTRE membre (p_avec : parent en commun / autre parent ; ou les parents de la fiche pour
--     un frère ou une sœur) ; relier_personnes(fiche créée, moi, 'parent', 'adoption') faisait de ce membre un « grand-parent ».
--     - Source : ajouter_proche refuse, depuis une fiche qui n'est pas la mienne, d'écrire un lien sur la fiche d'un autre membre
--       que je ne gère pas. relier_personnes exige déjà gere_personne des deux côtés (inchangé, vérifié par les tests).
--     - Défense en profondeur : _lien_famille_paiement ne compte pas un lien créé par le payeur qui touche la fiche d'un autre
--       membre (fiche que le payeur n'a pas créée), sauf si ce membre est déjà relié au payeur par un lien qu'il n'a pas écrit,
--       par un rattachement accepté ou par le foyer. Les liens « alliance » et « confié » ne comptent pas comme parent ou fratrie.
--  B. carte_valide(uuid), paie_prix_cotisant(uuid) et _profil_actif(uuid) (suspension) répondaient pour n'importe quel id :
--     plus appelables par anon/authenticated (toutes les fonctions qui s'en servent sont security definer) ; versions « à moi »
--     sans paramètre : ma_carte_valide(), je_paie_prix_cotisant().
--  Mineurs : ouvrir_paiement_pour contrôle l'objet et les échéances avant tout ; un seul message hors famille pour suspendu / sans
--     charte / déjà réglé ; payeur mineur, suspendu, sorti ou effacé refusé (aussi pour trouver_proche, dans _essai_proche).
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public.ajouter_proche(uuid,text,jsonb,uuid)', 'cdf7e7f98a05d00c142e5000e983fcf0', 'e933d779084827ed5c9a26c9702fc8df'),
      ('public._lien_famille_paiement(uuid,uuid)', 'bbe1645c5300709f76e5cfb02503a4a2', '790719a1ae18729ecbdd657deeac2a57'),
      ('public._essai_proche()', 'ba3f2519dff316b4166721c99f373253', 'ba5cd2cbbe6d738047a3bafb5d18f33c'),
      ('public.ouvrir_paiement_pour(text,text,objet_paiement,integer)', '68f2d424073fda273a378639276d89b9', 'f3381e93b2253e698d0c56cb929a45df'),
      ('public.trouver_proche(text,text)', '883d4d705bcfb233389abfb41af214f9', '883d4d705bcfb233389abfb41af214f9'),
      ('public.relier_personnes(uuid,uuid,type_lien_personne,text)', 'fdf89707db956fc5622c6a9b92b14e40', 'fdf89707db956fc5622c6a9b92b14e40'),
      ('public.carte_valide(uuid)', '3290634bd794876a76220a81a6d8cca8', '3290634bd794876a76220a81a6d8cca8'),
      ('public.paie_prix_cotisant(uuid)', '9b4a6664f8ab75cc20d1672026a64b7c', '9b4a6664f8ab75cc20d1672026a64b7c'),
      ('public._profil_actif(uuid)', '9f95ef11f6498c8ce4c652970c545d83', '9f95ef11f6498c8ce4c652970c545d83')
    ) v(sig, avant, apres) loop
    if to_regprocedure(r.sig) is null then raise exception 'fix_proche_2 : % introuvable (fix_trouver_proche.sql appliqué ?). Relire.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and h <> r.apres then
      raise exception 'fix_proche_2 : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  -- Aucune règle RLS, vue ou fonction « invoker » ne doit dépendre des 3 fonctions fermées (sinon la révocation casserait une lecture)
  if exists (select 1 from pg_policy where (coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''))
               ~ '(carte_valide|paie_prix_cotisant|_profil_actif)\(')
     or exists (select 1 from pg_class c where c.relkind in ('v', 'm') and pg_get_viewdef(c.oid) ~ '(carte_valide|paie_prix_cotisant|_profil_actif)\(')
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname not in ('pg_catalog', 'information_schema') and p.prokind = 'f' and not p.prosecdef
                   and p.proname not in ('carte_valide', 'paie_prix_cotisant', '_profil_actif')
                   and pg_get_functiondef(p.oid) ~ '(carte_valide|paie_prix_cotisant|_profil_actif)\(') then
    raise exception 'fix_proche_2 : une règle, une vue ou une fonction non « security definer » utilise carte_valide / paie_prix_cotisant / _profil_actif. Relire.';
  end if;
end $$;

-- ---------------------------------------------------------------- A1. ajouter_proche : pas de lien écrit sur la fiche d'un autre membre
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

  -- fix_proche_2 : depuis une fiche qui n'est pas la mienne, aucun lien n'est écrit sur la fiche d'un AUTRE membre
  -- (parent en commun, autre parent, parents de la fiche) : sinon on se fabrique une parenté avec n'importe qui.
  if depuis <> moi and exists (
       select 1 from personnes y
        where y.id in (select p_avec where p_lien in ('enfant', 'demi_frere_soeur')
                       union all select unnest(parents) where p_lien = 'frere_soeur')
          and y.profil_id is not null and y.profil_id <> auth.uid() and not gere_personne(y.id)) then
    raise exception '%', case when p_lien = 'enfant'
      then 'L’autre parent a son compte : c’est à lui ou à elle de rattacher cet enfant. Ajoutez l’enfant sans choisir l’autre parent.'
      else 'Ce parent a son compte : c’est à lui ou à elle d’ajouter ses enfants. Vous pouvez lui envoyer une demande de rattachement.' end;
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

-- ---------------------------------------------------------------- A2. Lien fiable pour le paiement (défense en profondeur)
create or replace function public._lien_fiable_paiement(l liens, a uuid, pa uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select l.cree_par is distinct from a
      or pa in (l.de_id, l.vers_id)
      or not exists (
           select 1 from personnes y
            where y.id in (l.de_id, l.vers_id) and y.profil_id is not null and y.profil_id <> a
              and y.cree_par is distinct from a                                    -- pas une fiche que le payeur a créée puis réclamée
              and not exists (select 1 from liens d where d.cree_par is distinct from a
                                and ((d.de_id = y.id and d.vers_id = pa) or (d.de_id = pa and d.vers_id = y.id)))
              and not exists (select 1 from demandes_rattachement r where r.statut = 'acceptee'
                                and ((r.demandeur_id = a and r.cible_id = y.profil_id) or (r.demandeur_id = y.profil_id and r.cible_id = a)))
              and not exists (select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
                               where f.personne_id = y.id and g.personne_id = pa));
$$;
revoke all on function public._lien_fiable_paiement(liens, uuid, uuid) from public, anon, authenticated;

create or replace function public._lien_famille_paiement(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with x as (select _personne_de(a) as pa, _personne_de(b) as pb),
  -- liens utilisables : parent (naissance, adoption, tutelle ; pas alliance ni confié) et conjoint (mariage, union), fiables.
  -- Chaque lien d'un chemin ci-dessous touche le payeur ou le bénéficiaire : on ne regarde que ceux-là.
  l as (select k.* from liens k, x
         where (k.de_id in (x.pa, x.pb) or k.vers_id in (x.pa, x.pb))
           and ((k.type = 'parent' and coalesce(k.qualite, 'naissance') in ('naissance', 'adoption', 'tutelle'))
             or (k.type = 'conjoint' and coalesce(k.qualite, 'mariage') in ('mariage', 'union')))
           and _lien_fiable_paiement(k, a, x.pa))
  select coalesce((select a is not null and b is not null and a <> b and (
       -- enfant mineur rattaché au compte d'un parent
       exists (select 1 from profils p where (p.id = a and p.foyer_parent_id = b) or (p.id = b and p.foyer_parent_id = a))
    or (pa is not null and pb is not null and (
         -- même foyer
         exists (select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id where f.personne_id = pa and g.personne_id = pb)
         -- conjoint
      or exists (select 1 from l where l.type = 'conjoint' and ((l.de_id = pa and l.vers_id = pb) or (l.de_id = pb and l.vers_id = pa)))
         -- parent / enfant
      or exists (select 1 from l where l.type = 'parent' and ((l.de_id = pa and l.vers_id = pb) or (l.de_id = pb and l.vers_id = pa)))
         -- frère / sœur (un parent en commun)
      or exists (select 1 from l l1 join l l2 on l2.de_id = l1.de_id and l2.type = 'parent'
                  where l1.type = 'parent' and l1.vers_id = pa and l2.vers_id = pb)
         -- grand-parent / petit-enfant
      or exists (select 1 from l l2 join l l1 on l1.de_id = l2.vers_id and l1.type = 'parent'
                  where l2.type = 'parent' and ((l2.de_id = pa and l1.vers_id = pb) or (l2.de_id = pb and l1.vers_id = pa))))))
    from x), false);
$$;
revoke all on function public._lien_famille_paiement(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- Mineur : payeur mineur, suspendu, sorti ou effacé refusé
create or replace function public._essai_proche() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if est_mineur(auth.uid()) or not _profil_actif(auth.uid()) then
    raise exception 'Payer pour un proche est réservé aux membres majeurs dont la carte n’est pas suspendue.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('essais_proche:' || auth.uid()::text, 0));
  delete from essais_proche where profil_id = auth.uid() and le < now() - interval '1 day';
  select count(*) into n from essais_proche where profil_id = auth.uid() and le > now() - interval '1 hour';
  if n >= 10 then
    raise exception 'Vous avez fait 10 recherches en une heure : par sécurité, attendez une heure avant de réessayer. La trésorerie peut aussi vous aider.';
  end if;
  insert into essais_proche (profil_id) values (auth.uid());
end $$;
revoke all on function public._essai_proche() from public, anon, authenticated;

-- ---------------------------------------------------------------- Mineurs : ouvrir_paiement_pour
create or replace function public.ouvrir_paiement_pour(p_numero text, p_nom text, p_objet objet_paiement, p_echeances integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare b profils; moi profils; m numeric; lib text; obj objet_paiement := p_objet; n int := coalesce(p_echeances, 1); nouvel paiements_en_ligne; email text;
  lien boolean;
begin
  perform _essai_proche();                 -- même compteur que trouver_proche, essais ratés compris ; payeur majeur et actif
  begin
    -- 1. Ce qui est demandé (avant de regarder la personne)
    if obj is null or obj not in ('carte', 'cotisation_mensuelle', 'cotisation_senior') then raise exception 'Ce paiement ne se fait pas pour un proche.'; end if;
    if n not in (1, 12) then raise exception 'Choix de paiement inconnu.'; end if;
    if obj = 'carte' and n <> 1 then raise exception 'La carte se règle en une fois.'; end if;
    select * into moi from profils where id = auth.uid();
    if moi.charte_signee_le is null then raise exception 'Signez d’abord la charte pour payer depuis votre espace.'; end if;
    -- 2. La personne et le lien
    b := _proche(p_numero, p_nom);
    lien := _lien_famille_paiement(auth.uid(), b.id);
    if obj <> 'carte' and not lien then
      raise exception 'La cotisation se règle en ligne seulement pour un proche de votre famille (même foyer, conjoint, parent, enfant, frère ou sœur, grand-parent). Sinon, voyez avec la trésorerie.';
    end if;
    -- 3. Son état : hors famille, un seul message (suspendue, sans charte ou carte déjà réglée)
    if not lien and (b.statut = 'suspendue' or b.charte_signee_le is null
                     or (b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date))) then
      raise exception 'Rien à régler en ligne pour cette personne : voyez avec la trésorerie.';
    end if;
    if b.statut = 'suspendue' then raise exception 'La carte de cette personne est suspendue : prenez contact avec le bureau.'; end if;
    if b.charte_signee_le is null then raise exception 'Cette personne doit d’abord signer la charte (l’accueil peut l’aider).'; end if;
    if n > 1 then n := mois_jusqu_a_decembre(); end if;
    if obj = 'carte' then
      if b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date) then
        raise exception 'Sa carte est déjà réglée. Le renouvellement ouvre le 1er octobre.';
      end if;
      m := _montant_reglage('tarif_carte'); lib := _libelle_carte();
    else
      if not carte_valide(b.id) then raise exception 'Sa carte n’est pas encore active : payez d’abord sa carte.'; end if;
      obj := case when _senior_par_age(b) then 'cotisation_senior' else 'cotisation_mensuelle' end;
      m := _montant_reglage(case when obj = 'cotisation_senior' then 'tarif_senior' else 'tarif_cotisation' end);
      lib := case when obj = 'cotisation_senior' then 'Cotisation senior Diémé Kunda' else 'Cotisation mensuelle Diémé Kunda' end;
      if n > 1 and exists (select 1 from paiements_en_ligne where profil_id = b.id and echeances > 1 and statut = 'paye'
                           and coalesce(fin_echeancier, current_date) >= current_date) then
        raise exception 'Sa cotisation par carte est déjà en place.';
      end if;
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

-- ---------------------------------------------------------------- B. État de carte / cotisation d'un autre : fermé ; versions « à moi »
create or replace function public.ma_carte_valide() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and carte_valide(auth.uid());
$$;
create or replace function public.je_paie_prix_cotisant() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and paie_prix_cotisant(auth.uid());
$$;
revoke all on function public.ma_carte_valide() from public, anon;
revoke all on function public.je_paie_prix_cotisant() from public, anon;
grant execute on function public.ma_carte_valide() to authenticated, service_role;
grant execute on function public.je_paie_prix_cotisant() to authenticated, service_role;

revoke all on function public.carte_valide(uuid) from public, anon, authenticated;
revoke all on function public.paie_prix_cotisant(uuid) from public, anon, authenticated;
revoke all on function public._profil_actif(uuid) from public, anon, authenticated;
grant execute on function public.carte_valide(uuid) to service_role;
grant execute on function public.paie_prix_cotisant(uuid) to service_role;
grant execute on function public._profil_actif(uuid) to service_role;

-- Droits des fonctions remplacées (create or replace les garde ; on les redit)
revoke all on function public.ouvrir_paiement_pour(text, text, objet_paiement, integer) from public, anon;
grant execute on function public.ouvrir_paiement_pour(text, text, objet_paiement, integer) to authenticated, service_role;
revoke all on function public.ajouter_proche(uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.ajouter_proche(uuid, text, jsonb, uuid) to authenticated, service_role;

commit;
