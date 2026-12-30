-- =====================================================================================================================
--  DIÉMÉ KUNDA : fix_proche_5.sql — 5e correctif « Payer pour un proche » (après fix_proche_4 ; AVANT carte_renouvellement,
--  ne touche pas ouvrir_paiement_pour). Idempotent, begin/commit, gardes md5. Retour : fix_proche_5.retour_arriere.sql.
--  1. _rattraper_consentements, plus strict ET correctif (il retire ce qu'il avait produit à tort, lignes propose_par vides) :
--     - seulement les réunions d'AVANT le 3e correctif (ensuite repondre_fusion enregistre l'accord lui-même) ;
--     - « c'est moi » ne vaut que pour LA réunion qu'il a déclenchée : notification « c-est-moi:<fiche absorbée>:<membre> », ou
--       journal du membre sur sa fiche suivi de cette réunion-là sans autre réunion entre les deux ET relié à la fiche absorbée
--       (details->>'fiche_ajoutee_par' = nom du créateur de la fiche absorbée) ; par le journal, l'exception « bureau créateur »
--       ne s'applique JAMAIS (révision R5-1 : un leurre du bureau réuni après un « c'est moi » refusé ne vaut pas accord) ;
--     - créateur = auteur de la création de la fiche ABSORBÉE seulement (journal) ;
--     - l'acceptant est connu (auteur unique des liens repris) ; un compte du bureau (gouvernement, admin) qui accepte pour un
--       autre que lui-même ne donne jamais d'accord ; le membre qui accepte lui-même, oui.
--  2. _fusionner : une fiche qui a un compte n'est jamais absorbée (refus clair, quel que soit l'appelant) ; repondre_rattachement
--     « frère/sœur » : deux parents avec compte = deux personnes, rien n'est réuni ni croisé ; si la fiche saisie par le demandeur
--     a entre-temps un compte, la demande est close (« annulee », rend 'a_refaire') et le demandeur prévenu, sans erreur brute.
--  3. fiches_a_reclamer rend aussi « foyer » (responsable du foyer de la fiche) pour l'écran « Oui, c'est moi ».
-- =====================================================================================================================
begin;

do $$
declare r record; h text;
begin
  -- md5 acceptés : avant (fix_proche_4), 1re version du 5 (f93df01a, commit bd45750), version révisée (R5-1)
  for r in select * from (values
      ('public._rattraper_consentements()', array['96b1200308466791bf3ce6acd6cbcdc0', 'de6dcc4394399924ff737145c0fd848f', '7e3d8d96b7c4903ced5de4997d90dac3']),
      ('public._fusionner(uuid,uuid)', array['e0ed6fe6783d7f1a414a6c2ae9f45b97', 'b1c004b36c479f307cd9731580e62a06']),
      ('public.repondre_rattachement(uuid,boolean)', array['c5298c91279e2a4159eb576e0a83fea1', '53790fb435d3f91ecb8e525c491299ba', '8762826cd5222dffc3e28303f783ff83']),
      ('public.fiches_a_reclamer()', array['c7c4e2dc9ff35fdb433b608a07047cf8', 'bb117521cb75cfec788dc173458ba893']),
      ('public.repondre_fusion(uuid,boolean)', array['7f7a56a1e9f1b7e3d82ed23a4648ec91'])
    ) v(sig, acceptes) loop
    if to_regprocedure(r.sig) is null then raise exception 'fix_proche_5 : % introuvable (fix_proche_1 à 4 appliqués ?). Relire.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if not (h = any (r.acceptes)) then
      raise exception 'fix_proche_5 : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 1. Rattrapage strict et correctif
create or replace function public._rattraper_consentements() returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare n integer; n_retire integer;
begin
  create temporary table _consent_attendus on commit drop as
  with reunions as (
    select f.absorbee, f.gardee, f.le, g.profil_id as membre,
           (select case when count(distinct l.cree_par) = 1 then min(l.cree_par::text)::uuid end
              from liens l where l.created_at = f.le and f.gardee in (l.de_id, l.vers_id)) as accepte_par,
           (select j.acteur_id from journal j where j.objet = 'personnes' and j.action = 'création' and j.objet_id = f.absorbee::text
             order by j.le limit 1) as createur
      from personnes_fusionnees f
      join personnes g on g.id = f.gardee and g.profil_id is not null
     where f.le < (select applique_le from correctif_proche_3 limit 1)
  ),
  avec_cest_moi as (
    select u.*,
           -- voie 1 : la notification « c-est-moi:<fiche absorbée>:<membre> », reliée à la fiche elle-même
           exists (select 1 from notifications nt where nt.cle = 'c-est-moi:' || u.absorbee::text || ':' || u.membre::text) as cest_moi_notif,
           -- voie 2 (secours) : le journal du membre sur sa fiche, suivi de CETTE réunion sans autre réunion entre les deux, ET relié
           -- à la fiche absorbée : « fiche_ajoutee_par » du journal = le créateur de la fiche absorbée (fix_proche_5, R5-1)
           exists (select 1 from journal j where j.acteur_id = u.membre and j.action = 'c_est_moi_propose' and j.objet_id = u.gardee::text
                     and j.le <= u.le
                     and u.createur is not null and j.details->>'fiche_ajoutee_par' = nom_affiche(u.createur)
                     and not exists (select 1 from personnes_fusionnees f2 where f2.gardee = u.gardee
                                       and f2.le >= j.le and f2.le < u.le)) as cest_moi_journal,
           exists (select 1 from profils b where b.id = u.accepte_par and b.role in ('gouvernement', 'admin')) as bureau_accepte
      from reunions u
  )
  select distinct a.membre, a.createur, a.accepte_par
    from avec_cest_moi a
   where a.createur is not null and a.createur <> a.membre and a.accepte_par is not null
     and exists (select 1 from profils p where p.id = a.membre)
     and (a.accepte_par = a.membre                                                   -- le membre a accepté lui-même
          or (a.cest_moi_notif                                                       -- « c'est moi » pour CETTE fiche (notification)
              and not (a.accepte_par <> a.createur and a.bureau_accepte))             -- et pas le bureau qui tranche pour un autre
          or (a.cest_moi_journal                                                     -- « c'est moi » par le journal seulement :
              and not a.bureau_accepte));                                            -- jamais d'exception « bureau créateur »
  -- correctif : ce qu'un rattrapage plus large avait produit à tort disparaît (seulement les lignes de rattrapage : propose_par vide)
  delete from consentements_fiches c
   where c.propose_par is null
     and not exists (select 1 from _consent_attendus e where e.membre = c.membre_id
                       and e.createur is not distinct from c.createur_id and e.accepte_par is not distinct from c.accepte_par);
  get diagnostics n_retire = row_count;
  insert into consentements_fiches (membre_id, createur_id, accepte_par, propose_par)
  select e.membre, e.createur, e.accepte_par, null::uuid from _consent_attendus e
   where not exists (select 1 from consentements_fiches x where x.membre_id = e.membre
                       and x.createur_id is not distinct from e.createur and x.accepte_par is not distinct from e.accepte_par);
  get diagnostics n = row_count;
  if n_retire > 0 then raise notice 'rattrapage : % consentement(s) retiré(s) (produits à tort)', n_retire; end if;
  drop table _consent_attendus;
  return n;
end $$;
revoke all on function public._rattraper_consentements() from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. Aucune fiche avec compte n'est absorbée
CREATE OR REPLACE FUNCTION public._fusionner(garder uuid, absorber uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare prev text; l liens; a personnes; gv personnes; mineur boolean; g0 personnes; prev_auteur text;
begin
  if garder = absorber then return; end if;
  -- fix_proche_5 : une fiche qui a un compte n'est jamais absorbée, quel que soit l'appelant
  if exists (select 1 from personnes where id = absorber and profil_id is not null) then
    raise exception 'Une fiche qui a un compte ne peut pas être réunie dans une autre : la personne garde sa fiche.';
  end if;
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

CREATE OR REPLACE FUNCTION public.repondre_rattachement(p_demande uuid, p_accepte boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d demandes_rattachement; dp uuid; cp uuid; loc uuid; s text; pd uuid; pc uuid; fd uuid; fc uuid;
begin
  select * into d from demandes_rattachement where id = p_demande for update;
  -- seule la personne visée confirme (ni le demandeur, ni le gouvernement à sa place)
  if d.id is null or d.cible_id is distinct from auth.uid() then raise exception 'Demande introuvable.'; end if;
  if d.statut <> 'en_attente' then raise exception 'Cette demande a déjà reçu une réponse.'; end if;
  if not p_accepte then
    update demandes_rattachement set statut = 'refusee', repondu_le = now() where id = d.id;
    return 'refusee';
  end if;
  select id into dp from personnes where profil_id = d.demandeur_id;
  cp := _ma_personne_assuree();
  loc := d.personne_locale_id;
  -- fix_proche_5 (révision) : la fiche saisie par le demandeur a entre-temps un compte (celui d'un autre membre) : elle ne sera
  -- jamais réunie. Pas d'erreur brute : la demande est close proprement (annulée) et le demandeur est invité à en refaire une,
  -- qui reliera les deux fiches sans passer par cette fiche-là.
  if loc is not null and loc <> cp and exists (select 1 from personnes where id = loc and profil_id is not null) then
    update demandes_rattachement set statut = 'annulee', repondu_le = now() where id = d.id;
    perform notifier(array[d.demandeur_id], 'famille.rattachement_reponse', 'Votre demande de lien est à refaire',
      'La fiche que vous aviez saisie pour cette personne a changé entre-temps. Envoyez-lui une nouvelle demande depuis « Ma famille ».',
      '/espace#famille', 'ratt-r:' || d.id, 1::smallint);
    return 'a_refaire';
  end if;
  if d.relation = 'parent' then
    -- doublon probable : le parent de même sexe saisi à la main par le demandeur
    if loc is null then
      select l.de_id into loc from liens l join personnes x on x.id = l.de_id
       where l.vers_id = dp and l.type = 'parent' and x.profil_id is null
         and x.sexe is not distinct from (select sexe from personnes where id = cp) limit 1;
    end if;
    if loc is not null then perform _fusionner(cp, loc); end if;
    insert into liens (de_id, vers_id, type, qualite) values (cp, dp, 'parent', 'naissance') on conflict do nothing;
  elsif d.relation = 'enfant' then
    if loc is not null then perform _fusionner(cp, loc); end if;
    insert into liens (de_id, vers_id, type, qualite) values (dp, cp, 'parent', 'naissance') on conflict do nothing;
  elsif d.relation = 'conjoint' then
    if loc is not null then perform _fusionner(cp, loc); end if;
    if not exists(select 1 from liens where type = 'conjoint' and least(de_id, vers_id) = least(dp, cp)
                    and greatest(de_id, vers_id) = greatest(dp, cp)) then
      insert into liens (de_id, vers_id, type, qualite) values (dp, cp, 'conjoint', 'mariage');
    end if;
    -- un seul foyer pour le couple
    select foyer_id into fd from foyer_membres where personne_id = dp and role in ('responsable','conjoint');
    select foyer_id into fc from foyer_membres where personne_id = cp and role in ('responsable','conjoint');
    if fd is null then
      insert into foyers (cree_par) values (d.demandeur_id) returning id into fd;
      insert into foyer_membres (foyer_id, personne_id, role) values (fd, dp, 'responsable');
    end if;
    if fc is not null and fc <> fd then
      delete from foyer_membres where foyer_id = fc and personne_id = cp;
      insert into foyer_membres (foyer_id, personne_id, role)
        select fd, personne_id, role from foyer_membres where foyer_id = fc and role not in ('responsable','conjoint')
        on conflict do nothing;
      delete from foyers where id = fc and not exists(select 1 from foyer_membres where foyer_id = fc and role in ('responsable','conjoint'));
    end if;
    delete from foyer_membres where foyer_id = fd and personne_id = cp;
    insert into foyer_membres (foyer_id, personne_id, role) values (fd, cp, 'conjoint');
  elsif d.relation = 'frere_soeur' then
    if loc is not null then perform _fusionner(cp, loc); end if;
    foreach s in array array['M','F'] loop
      select l.de_id into pd from liens l join personnes x on x.id = l.de_id where l.vers_id = dp and l.type = 'parent' and x.sexe = s limit 1;
      select l.de_id into pc from liens l join personnes x on x.id = l.de_id where l.vers_id = cp and l.type = 'parent' and x.sexe = s limit 1;
      if pd is not null and pc is not null and pd <> pc then
        -- même parent saisi deux fois : on garde la fiche du membre, sinon celle de la personne qui confirme
        -- fix_proche_5 : deux fiches avec compte = deux personnes différentes : on ne réunit rien et on ne croise pas ce parent
        if (select profil_id from personnes where id = pd) is not null and (select profil_id from personnes where id = pc) is not null then
          pd := null; pc := null;
        elsif (select profil_id from personnes where id = pd) is not null then perform _fusionner(pd, pc); pc := pd;
        else perform _fusionner(pc, pd); pd := pc; end if;
      end if;
      if pd is not null then insert into liens (de_id, vers_id, type, qualite) values (pd, cp, 'parent', 'naissance') on conflict do nothing; end if;
      if pc is not null then insert into liens (de_id, vers_id, type, qualite) values (pc, dp, 'parent', 'naissance') on conflict do nothing; end if;
      pd := null; pc := null;
    end loop;
  end if;
  update demandes_rattachement set statut = 'acceptee', repondu_le = now() where id = d.id;
  return 'acceptee';
end $function$;

-- ---------------------------------------------------------------- 3. Écran « Oui, c'est moi » : le foyer qu'on rejoint
drop function if exists public.fiches_a_reclamer();
CREATE OR REPLACE FUNCTION public.fiches_a_reclamer()
 RETURNS TABLE(id uuid, nom text, annee integer, village text, meme_village boolean, ajoute_par text, comme text, en_attente boolean, attend text, foyer text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select f.id, f.nom, f.annee, _village_visible(x.village_id, null, null, false),
         x.village_id is not null and x.village_id in (pr.village_id, pr.village2_id),
         f.ajoute_par, f.comme, pf.id is not null, case when pf.id is not null then _proches_prenom(pf.cible) end,
         -- fix_proche_5 : si la fiche est dans un foyer, le nom de son responsable (« Vous rejoindrez le foyer de … »)
         (select coalesce(nom_affiche(y.profil_id), nullif(btrim(coalesce(y.prenom, '') || ' ' || coalesce(y.nom, '')), ''))
            from foyer_membres fm join foyer_membres g on g.foyer_id = fm.foyer_id and g.role = 'responsable'
            join personnes y on y.id = g.personne_id
           where fm.personne_id = x.id and y.id <> x.id limit 1)
    from fiches_qui_me_ressemblent() f
    join personnes x on x.id = f.id
    cross join lateral (select village_id, village2_id from profils where profils.id = auth.uid()) pr
    left join lateral (select p2.id, p2.cible from propositions_fusion p2
                        where p2.fiche_nouvelle = x.id and p2.propose_par = auth.uid() and p2.statut = 'en_attente' limit 1) pf on true
   where not exists(select 1 from demandes_rattachement d where d.statut = 'en_attente'
                      and ((d.demandeur_id = auth.uid() and d.cible_id = x.cree_par) or (d.cible_id = auth.uid() and d.demandeur_id = x.cree_par)))
   order by pf.id is not null, 5 desc, x.created_at;
$function$;
revoke all on function public.fiches_a_reclamer() from public, anon;
grant execute on function public.fiches_a_reclamer() to authenticated, service_role;

do $$ declare n integer; begin n := public._rattraper_consentements(); raise notice 'fix_proche_5 : % consentement(s) rattrapé(s)', n; end $$;

revoke all on function public.repondre_rattachement(uuid, boolean) from public, anon;
grant execute on function public.repondre_rattachement(uuid, boolean) to authenticated, service_role;

commit;
