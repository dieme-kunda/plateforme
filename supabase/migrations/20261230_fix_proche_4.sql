-- =====================================================================================================================
--  DIÉMÉ KUNDA : fix_proche_4.sql — 4e correctif « Payer pour un proche » (après fix_trouver_proche, fix_proche_2, fix_proche_3 ;
--  AVANT carte_renouvellement.sql, qui ne touche aucune fonction de ce lot). Branche fix-proche-4.
--  Idempotent, begin/commit, gardes md5 (version de fix_proche_3 / production OU version de ce lot). Retour : fix_proche_4.retour_arriere.sql.
--
--  E1-bis : réclamations faites AVANT le 3e correctif (aucune trace de consentement) : frère, sœur, demi-frère refusés quand le parent
--     commun avait réclamé sa fiche. Rattrapage idempotent de consentements_fiches à partir des réunions passées
--     (personnes_fusionnees sur la fiche d'un membre) × l'accord du membre (journal « c_est_moi_propose » du membre, ou liens repris
--     posés par le membre lui-même = c'est lui qui a accepté) × le créateur (historique « ajout », sinon journal de création).
--  R2 : (a) fusionner_personnes (bureau) refuse une fiche gardée qui a un compte ; _fusionner ne recopie plus un foyer sur la fiche
--     d'un membre sans son accord dans l'opération ; (b) repondre_fusion vers la fiche d'un membre : seul ce membre consent (le bureau
--     peut refuser, pas accepter à sa place) ; les liens repris par une réunion gardent leur auteur d'origine (liens_controler).
--  R1-bis : demander_rattachement dure au moins 40 ms (+ 0 à 10 ms au hasard) sur tous les chemins : plus de différence mesurable.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public._fusionner(uuid,uuid)', 'b232ca176513d03228a64e29fbce0dc4', 'e0ed6fe6783d7f1a414a6c2ae9f45b97'),
      ('public.liens_controler()', '5394522e342f6f94c16be46117a00652', '5598df9ca163658f9f7d87a3c266dd9c'),
      ('public.fusionner_personnes(uuid,uuid)', '112b00cab41bdf47e1ce27e14bb9cb3a', '738eebf967a793989980682728e809ae'),
      ('public.repondre_fusion(uuid,boolean)', '13fbf8e26ed2e524b4a10dd312cec5d2', '7f7a56a1e9f1b7e3d82ed23a4648ec91'),
      ('public.demander_rattachement(relation_rattachement,text,uuid,uuid,text)', '704d65b117aea6c0f6ee06c8d2806273', '35b21bf582b48a0931aa059b53c44715'),
      ('public._lien_fiable_paiement(liens,uuid,uuid)', 'bf3d5f036646b38f45f64f172b887231', 'bf3d5f036646b38f45f64f172b887231'),
      ('public._consentement_paiement(uuid,uuid,personnes)', '1c5526506567f0ff9d12aa4969a71e8a', '1c5526506567f0ff9d12aa4969a71e8a')
    ) v(sig, avant, apres) loop
    if to_regprocedure(r.sig) is null then raise exception 'fix_proche_4 : % introuvable (fix_trouver_proche, fix_proche_2 puis fix_proche_3 appliqués ?). Relire.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and h <> r.apres then
      raise exception 'fix_proche_4 : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regclass('public.consentements_fiches') is null or to_regclass('public.personnes_fusionnees') is null
     or to_regclass('public.personnes_historique') is null then
    raise exception 'fix_proche_4 : tables attendues absentes (consentements_fiches, personnes_fusionnees, personnes_historique). Relire.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. R2 : réunions de fiches
CREATE OR REPLACE FUNCTION public.liens_controler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  -- fix_proche_4 : pendant une réunion de fiches (_fusionner pose dk.liens_auteur_garde), le lien repris garde son auteur d'origine
  if tg_op = 'INSERT' then
    new.cree_par := case when coalesce(current_setting('dk.liens_auteur_garde', true), '') = '1' and new.cree_par is not null then new.cree_par
                         else coalesce(auth.uid(), new.cree_par) end;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public._fusionner(garder uuid, absorber uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare prev text; l liens; a personnes; gv personnes; mineur boolean; g0 personnes; prev_auteur text;
begin
  if garder = absorber then return; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  select * into a from personnes where id = absorber;
  select * into g0 from personnes where id = garder;
  mineur := personne_mineure(garder) or personne_mineure(absorber);
  prev_auteur := current_setting('dk.liens_auteur_garde', true);
  perform set_config('dk.liens_auteur_garde', '1', true);      -- fix_proche_4 : les liens repris gardent leur auteur
  for l in select * from liens where de_id = absorber or vers_id = absorber loop
    begin
      delete from liens where id = l.id;
      if l.de_id = absorber and l.vers_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (garder, l.vers_id, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      elsif l.vers_id = absorber and l.de_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (l.de_id, garder, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      end if;
    exception when others then
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
      values (auth.uid(), coalesce(nom_affiche(auth.uid()), 'système'), 'lien non repris (fusion)', 'personnes', garder::text,
              jsonb_build_object('de', l.de_id, 'vers', l.vers_id, 'type', l.type, 'erreur', left(sqlerrm, 200)));
    end;
  end loop;
  perform set_config('dk.liens_auteur_garde', coalesce(prev_auteur, ''), true);
  -- fix_proche_4 : l'appartenance à un foyer n'est recopiée sur la fiche d'un membre qui a un compte que si c'est lui qui
  -- consent dans cette opération (il accepte, ou il a dit « c'est moi ») ; sinon rien n'est recopié, et on le note.
  if g0.profil_id is null or g0.profil_id = auth.uid()
     or g0.profil_id::text = coalesce(current_setting('dk.fusion_consentie', true), '') then
    insert into foyer_membres (foyer_id, personne_id, role)
      select foyer_id, garder, role from foyer_membres where personne_id = absorber on conflict do nothing;
  elsif exists (select 1 from foyer_membres where personne_id = absorber) then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), coalesce(nom_affiche(auth.uid()), 'système'), 'foyer non repris (fusion)', 'personnes', garder::text,
            jsonb_build_object('raison', 'fiche d''un membre : son accord est nécessaire'));
  end if;
  update personnes pg set
    sexe = coalesce(pg.sexe, a.sexe), village_id = coalesce(pg.village_id, a.village_id),
    lieu_naissance = coalesce(pg.lieu_naissance, a.lieu_naissance), pays_naissance = coalesce(pg.pays_naissance, a.pays_naissance),
    annee_arrivee_france = coalesce(pg.annee_arrivee_france, a.annee_arrivee_france),
    annee_naissance = case when mineur then greatest(pg.annee_naissance, a.annee_naissance)
                           else coalesce(pg.annee_naissance, a.annee_naissance) end,
    date_naissance = case when mineur then greatest(pg.date_naissance, a.date_naissance)
                          else coalesce(pg.date_naissance, a.date_naissance) end,
    mineur_declare = mineur or coalesce(pg.mineur_declare, false) or coalesce(a.mineur_declare, false),
    photo_path = coalesce(pg.photo_path, a.photo_path),
    visibilite = case when pg.visibilite = 'foyer' or a.visibilite = 'foyer' then 'foyer'::visibilite_personne
                      else coalesce(pg.visibilite, a.visibilite) end,
    decede = coalesce(pg.decede, false) or coalesce(a.decede, false),
    date_deces = coalesce(pg.date_deces, a.date_deces), annee_deces = coalesce(pg.annee_deces, a.annee_deces),
    nom = coalesce(pg.nom, a.nom), nom_usage = coalesce(pg.nom_usage, a.nom_usage),
    telephone = coalesce(pg.telephone, a.telephone), email = coalesce(pg.email, a.email), ville = coalesce(pg.ville, a.ville),
    pays_residence = coalesce(pg.pays_residence, a.pays_residence),
    activite = coalesce(pg.activite, a.activite), metier = coalesce(pg.metier, a.metier), logement = coalesce(pg.logement, a.logement),
    classe = coalesce(pg.classe, a.classe), etablissement = coalesce(pg.etablissement, a.etablissement),
    besoins_codes = case when cardinality(pg.besoins_codes) = 0 then a.besoins_codes else pg.besoins_codes end,
    village2_id = coalesce(pg.village2_id, a.village2_id), village2_type = coalesce(pg.village2_type, a.village2_type),
    notes = coalesce(pg.notes, a.notes)
   where pg.id = garder;
  select * into gv from personnes where id = garder;
  if gv.profil_id is not null then
    update profils pr set
      date_naissance = coalesce(pr.date_naissance, gv.date_naissance),
      telephone = coalesce(nullif(pr.telephone, ''), gv.telephone),
      ville = coalesce(nullif(pr.ville, ''), gv.ville),
      metier = coalesce(nullif(pr.metier, ''), gv.metier),
      nom_usage = coalesce(pr.nom_usage, gv.nom_usage),
      activite = coalesce(pr.activite, gv.activite),
      logement = coalesce(pr.logement, gv.logement),
      village_id = coalesce(pr.village_id, gv.village_id),
      village2_id = coalesce(pr.village2_id, gv.village2_id),
      village2_type = coalesce(pr.village2_type, gv.village2_type)
     where pr.id = gv.profil_id;
  end if;
  perform _reporter_dossier(garder, absorber);
  update personnes_fusionnees set gardee = garder where gardee = absorber;
  insert into personnes_fusionnees (absorbee, gardee) values (absorber, garder)
  on conflict (absorbee) do update set gardee = excluded.gardee, le = now();
  delete from personnes where id = absorber;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
end $function$;

CREATE OR REPLACE FUNCTION public.fusionner_personnes(p_garder uuid, p_absorber uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au gouvernement'; end if;
  if exists(select 1 from personnes where id = p_absorber and profil_id is not null) then
    raise exception 'La fiche absorbée ne doit pas être celle d''un membre.';
  end if;
  -- fix_proche_4 : le bureau ne réunit que des fiches sans compte ; un membre confirme lui-même (« C'est moi »)
  if exists(select 1 from personnes where id = p_garder and profil_id is not null) then
    raise exception 'Cette fiche est celle d''un membre qui a son compte : lui seul peut confirmer que c''est la même personne (« C''est moi » dans « Ma famille »).';
  end if;
  perform _fusionner(p_garder, p_absorber);
end $function$;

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
    -- fix_proche_4 : vers la fiche d'un membre qui a un compte, seul ce membre consent (il a dit « c'est moi », ou il accepte) ;
    -- le bureau peut refuser, pas accepter à sa place
    if m is not null and m is distinct from f.propose_par and m is distinct from auth.uid() then
      raise exception 'Cette fiche est celle d’un membre qui a son compte : lui seul peut confirmer que c’est la même personne.';
    end if;
    if m is not null then perform set_config('dk.fusion_consentie', m::text, true); end if;
    perform _proches_reunir_parents(f.fiche_existante, f.fiche_nouvelle);   -- famille_proches (vérification du 28/12)
    perform _fusionner(f.fiche_existante, f.fiche_nouvelle);
    perform set_config('dk.fusion_consentie', '', true);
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

-- ---------------------------------------------------------------- 2. R1-bis : même durée sur tous les chemins
create or replace function public._attendre_minimum(t0 timestamptz, p_ms integer default 40) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare reste double precision;
begin
  reste := p_ms / 1000.0 + random() * 0.010 - extract(epoch from clock_timestamp() - t0);
  if reste > 0 then perform pg_sleep(reste); end if;
end $$;
revoke all on function public._attendre_minimum(timestamptz, integer) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.demander_rattachement(p_relation relation_rattachement, p_numero_membre text DEFAULT NULL::text, p_cible uuid DEFAULT NULL::uuid, p_personne_locale uuid DEFAULT NULL::uuid, p_message text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c profils; r uuid; ref text; t0 timestamptz := clock_timestamp();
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
    perform _attendre_minimum(t0);    -- fix_proche_4 : même durée que l'envoi réel
    return r;
  end if;
  select id into r from demandes_rattachement where demandeur_id = auth.uid() and cible_id = c.id and statut = 'en_attente';
  if r is not null then perform _attendre_minimum(t0); return r; end if;
  insert into demandes_rattachement (demandeur_id, cible_id, relation, personne_locale_id, message)
  values (auth.uid(), c.id, p_relation, p_personne_locale, left(p_message, 300)) returning id into r;
  perform _attendre_minimum(t0);
  return r;
end $function$;

-- ---------------------------------------------------------------- 3. E1-bis : rattrapage des consentements des réclamations passées
create or replace function public._rattraper_consentements() returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  with reunions as (
    select f.absorbee, f.gardee, f.le, g.profil_id as membre,
           (select l.cree_par from liens l where l.created_at = f.le and f.gardee in (l.de_id, l.vers_id)
             order by l.cree_par = g.profil_id desc limit 1) as accepte_par
      from personnes_fusionnees f
      join personnes g on g.id = f.gardee and g.profil_id is not null
  ),
  consenties as (            -- le membre a dit « c'est moi », ou c'est lui qui a accepté la réunion
    select u.* from reunions u
     where u.accepte_par = u.membre
        or exists (select 1 from journal j where j.acteur_id = u.membre and j.action = 'c_est_moi_propose'
                     and j.objet_id = u.gardee::text and j.le <= u.le)
  ),
  createurs as (
    select c.membre, c.accepte_par, h.auteur_id as createur
      from consenties c join personnes_historique h on h.personne_id = c.gardee and h.action = 'ajout'
     where h.auteur_id is not null and h.auteur_id <> c.membre
    union
    select c.membre, c.accepte_par, j.acteur_id
      from consenties c join journal j on j.objet = 'personnes' and j.action = 'création' and j.objet_id = c.absorbee::text
     where j.acteur_id is not null and j.acteur_id <> c.membre
  )
  insert into consentements_fiches (membre_id, createur_id, accepte_par, propose_par)
  select distinct k.membre, k.createur, k.accepte_par, null::uuid
    from createurs k
   where exists (select 1 from profils p where p.id = k.membre)
     and not exists (select 1 from consentements_fiches x where x.membre_id = k.membre
                       and x.createur_id is not distinct from k.createur and x.accepte_par is not distinct from k.accepte_par);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._rattraper_consentements() from public, anon, authenticated;

do $$ declare n integer; begin n := public._rattraper_consentements(); raise notice 'fix_proche_4 : % consentement(s) rattrapé(s)', n; end $$;

-- Droits (create or replace les garde ; on les redit)
revoke all on function public.fusionner_personnes(uuid, uuid) from public, anon;
grant execute on function public.fusionner_personnes(uuid, uuid) to authenticated, service_role;
revoke all on function public.repondre_fusion(uuid, boolean) from public, anon;
grant execute on function public.repondre_fusion(uuid, boolean) to authenticated, service_role;
revoke all on function public.demander_rattachement(relation_rattachement, text, uuid, uuid, text) from public, anon;
grant execute on function public.demander_rattachement(relation_rattachement, text, uuid, uuid, text) to authenticated, service_role;

commit;
