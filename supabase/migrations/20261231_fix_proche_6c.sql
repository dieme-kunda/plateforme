-- =====================================================================================================================
--  DIÉMÉ KUNDA : fix_proche_6c.sql (31/12/2026) — fix_proche_6b (87c9eafa) COMPLÉTÉ : (1) la règle en ENSEMBLE pour les lectures
--  (GET /personnes, mes_enfants, mise à jour sans filtre : temps de la production, pas 10 fois plus) ; (2) « compte actif » AUTOUR du
--  corps de 6b, qui devient _famille_reelle_corps sans changer un caractère (prosrc 322cf4d2) ; (3) Q2 : corriger_identite_membre,
--  l'acte du secrétariat (adulte : direct, tracé, la personne prévenue ; enfant : proposition aux parents) ; (4) l'appelant technique
--  (_appelant : session_user et rôle du jeton) remplace « auth.uid() vide = système » dans les gardes. Remplace 6b (jamais en ligne).
--  Ce qui suit est l'en-tête de 6b, toujours valable.
--  fix_proche_6b.sql (31/12/2026) — RÈGLE UNIQUE D'ACCÈS aux fiches de famille. Remplace fix_proche_6 (jamais mis en
--  ligne) : il en reprend tout, et ferme tous les autres chemins. À mettre en production SEUL, sur la production du 30/12 (étape 3
--  comprise). Idempotent (rejouable), begin/commit, gardes md5 (fonctions, dépendances, politiques, déclencheurs) : s'arrête sans
--  rien toucher si un objet n'est pas celui attendu. Retour : fix_proche_6c.retour_arriere.sql. Tests : fix_proche_6c_tests.sql et
--  fix_proche_6c_tests.sh (vraie API). Audit en lecture seule, à lancer AVANT : audit_completer_proche.sql (version 6b).
--
--  Le principe (voir rapports/LOT-FIX-PROCHE-6B.md) : quelques fonctions centrales décident, et toutes les fonctions, politiques et
--  déclencheurs qui écrivent dans personnes, liens, foyers, foyer_membres, profils et le stockage des photos les appellent :
--    _famille_reelle(p)            la personne, son créateur, son parent ou tuteur relié, ses enfants (pour leurs parents sans
--                                  compte), son foyer, son parent de rattachement. Jamais le seul rôle au bureau.
--    _peut_modifier_identite(p)    prénom, sexe, naissance, décès, visibilité en direct (= famille réelle) ;
--    _peut_consentir_pour(p)       accords, photo, réunion de fiches (pour un mineur : un de ses parents, en personne) ;
--    _peut_gerer_liens(p) / _peut_toucher_lien(de, vers, type) / _peut_gerer_foyer(foyer, personne) ;
--    _peut_retirer_fiche(p) / _peut_voir_naissance(p) / _peut_modifier_profil(id) / _fusion_permise(g, a).
--  _gere_personne_famille devient un renvoi vers _famille_reelle. gere_personne (avec son raccourci du gouvernement) n'est plus appelée
--  par aucune écriture de ce périmètre.
--
--  Fermé (vérification VERIF-FIX-PROCHE-6) : B1 décès basculé ; B2 parenté fabriquée ou démontée (ajouter_parent, liens, foyers,
--  modifier_lien, changer_parent_rattachement) ; B3 greffe par réunion de fiches (fusionner_personnes, proposer_fusion, repondre_fusion,
--  demander_rattachement) ; B4 trancher sa propre proposition ; S1 retirer_personne ; S2 photo et accord inventé ; S3 profils ; S4 date
--  exacte d'un mineur ; S5 ajouter_proche ; M1 parent ou tuteur relié ; M2 notifications regroupées ; M3 modifier_personne rend les
--  propositions ; et le contournement « poser un compte sur la fiche » (personnes_controler).
--  Non touché (décision du président) : corriger_date_naissance (S6).
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';

do $garde$
declare r record; h text;
begin
  -- 1. fonctions modifiées : version de production (30/12, étape 3 comprise), ou celle de ce lot (rejeu). fix_proche_6 ou 6b : refusés.
  for r in select * from (values
      ('public._gere_personne_famille(uuid)', '003f4385472b3d9dcf47ed4ccf9f9887', '0f7fbdc5c3af7549dd8001160646f091'),
      ('public._peut_completer(uuid)', '4d0479568c1abff79d1cf423bbe218dc', 'c1156da20351c4fb3165764999575790'),
      ('public.modifier_personne(uuid,jsonb,boolean)', '661295ae7e65595ba4aa1a2bc9715d7e', 'beb8e7a82a936f04b12d7754a5f706e7'),
      ('public._proches_garde()', 'e3074a489745c267ef413ae4720e4a70', 'c3f0cea7c63c8aa0203b259ddccfc227'),
      ('public.repondre_desaccord(uuid,text,text)', '151fa1f0247035726825201724ea32f4', 'e6aeed0a2cb7124fedd99eccef9423ac'),
      ('public.personnes_controler()', 'e3560dcb978ad37d393cb0f6783b184e', '1f09ab122204fe856f4d958785ec1a8c'),
      ('public._proches_retrait()', 'ca4acbbb6d6e1555dc8e1a545af95865', 'db05fa7a880e0be80a635da360b9cbfd'),
      ('public.retirer_personne(uuid)', '6539464948a7b940a6c04146ce0104df', '461317f66a034005e38cb70a8cfbbeba'),
      ('public.definir_photo(uuid,text,boolean)', '9b087183160cfe9bac035a90ce8e11b2', 'b10949ff9e0dffe24d9217f6ac2aa862'),
      ('public.ajouter_parent(uuid,text,jsonb,text,boolean)', 'e2c14cc3818455743c9d0452718a1a4b', 'deb9dee3ed255fdd4e43c434210f2784'),
      ('public.ajouter_proche(uuid,text,jsonb,uuid)', 'b4e2c3513dd703005531d4ce70a8d269', '32494467cde47bb4a223096ed5f3117e'),
      ('public.relier_personnes(uuid,uuid,type_lien_personne,text)', 'fbc857c7125e70df4179f72c9d5525ff', 'a401613e7282ad9903127345a76f6b17'),
      ('public.modifier_lien(uuid,text)', '4c1a50343745e97ecd439948094e3ebd', 'feff3960ff594b44e8ae8f092d4274fb'),
      ('public.proposer_fusion(uuid,uuid)', '9eef434351251ab1be5dcb6f97b7e775', '4b566f89d8decc29a3b5b41e4732adda'),
      ('public.fusionner_personnes(uuid,uuid)', '738eebf967a793989980682728e809ae', 'b111e7e4c2c82aaa08d4fa2266ec4cb8'),
      ('public.repondre_fusion(uuid,boolean)', '7f7a56a1e9f1b7e3d82ed23a4648ec91', '939c1bee9b0d8750426979221010bc1c'),
      ('public.demander_rattachement(relation_rattachement,text,uuid,uuid,text)', '35b21bf582b48a0931aa059b53c44715', '0342ad4a6d0dc2ac88c78812a23d3346'),
      ('public.fiche_proche(uuid)', '6cce6085beb58026f3107bb2f4c26a1d', '43406c755e6b770b99c2bf9bef11d338'),
      ('public.personne_json(uuid)', '8fbcabde2ca74b570d35b38266441bc7', '30a6acd2861a6540c1946b441968d697'),
      ('public.noeud_json(uuid,integer)', 'ccd40d2b49227a9b6c0fb6843f575562', '77ea11754cc3d27a5f24425ca0fbfb97'),
      ('public.signaler_deces(uuid,date,text)', 'bb2e9c10d55be847ec4550c6ba7eebeb', 'b928137dd6974dd833aeb1f23ace148e'),
      ('public.declarer_deces_membre(uuid,date,integer,boolean)', 'ddb4a5343d0722589c4fac65b76f23bf', '81c3a18901326b8ee8899534ccc70200'),
      ('public.changer_parent_rattachement(uuid,uuid,text)', '0ba6ea2753f0dcf0a21fac08608c7940', 'bdf56adebdf84e76880ff5a2e6787116'),
      ('public.mes_enfants()', 'f4b2515719d63b80cb64c8086e9dedee', '6c5e1b92f4049a75d294fcf3cb7b3ce0'),
      ('public.c_est_moi(uuid)', 'bd039489f1160c6eaca0fac0d1ecf5d6', '90ba44dd114cc62813604dfa654adedf'),
      ('public.est_secretariat()', '082b322be24e7d2805896a8b7d6a2094', 'a01238c1c846925cbe2892a7fa5381f0')
    ) v(sig, prod, lot) loop
    if to_regprocedure(r.sig) is null then raise exception 'fix_proche_6c : % introuvable. Rien n''est appliqué.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h not in (r.prod, r.lot) then
      raise exception 'fix_proche_6c : % n''est pas la version attendue (md5 %). Rien n''est appliqué (fix_proche_6 ou 6b doivent d''abord être retirés).', r.sig, h;
    end if;
  end loop;
  -- 2. nouvelles fonctions : absentes, ou déjà celles de ce lot
  for r in select * from (values
      ('public._mineur_valeurs(date,integer,boolean)', '48e0aca68bde5cb82dcfa303e1d8b92a'),
      ('public._est_mineur_fiche(uuid)', 'f54ce3f411ef7e0d2e3ac5f2c119f800'),
      ('public._famille_reelle(uuid)', '05c20c2984417fbdcfb3e5eeb85955fa'),
      ('public._decide_pour_mineur(uuid,uuid)', 'c60d1c9c28c29534047061542e3c5572'),
      ('public._valideur_mineur(uuid,uuid)', '5919bb69349a898d43ef097067b5ff6d'),
      ('public._peut_modifier_identite(uuid)', '62267f1674953a8d04808c39f5149990'),
      ('public._peut_consentir_pour(uuid)', 'c511bca49125f409ff7f6246d3b66730'),
      ('public._peut_gerer_liens(uuid)', 'a1476f4765c53a12f9f82c87c6f28d0c'),
      ('public._peut_toucher_lien(uuid,uuid,type_lien_personne)', '96fdf310b5225d7c3e97a9dce374b6c7'),
      ('public._peut_gerer_foyer(uuid,uuid)', '2e6d0810f5a0975860cf42415668d643'),
      ('public._peut_retirer_fiche(uuid)', '88459b9663626b9d2be3d154d1ccfe35'),
      ('public._peut_voir_naissance(uuid)', '377158879a7e320e3030ede3fc2de2c1'),
      ('public._peut_modifier_profil(uuid)', '4a280be17799e5fe4533ef8cbab71974'),
      ('public._fusion_sans_greffe(uuid,uuid)', '50d5c3f43f800096d25196f727ad9ba3'),
      ('public._fusion_permise(uuid,uuid)', '233cfe8f576447e43449e717539baa9a'),
      ('public._a_parent_avec_compte(uuid)', 'a78d263d096196ad219b87a382330824'),
      ('public._profils_accords_garde()', 'fecceaabbad2d508a79c6b213e7cf20e'),
      ('public._appelant()', 'ac9919269f1d3e7fe3fc6120779abda3'),
      ('public._compte_actif()', '19a5e381318440396a29b00a6a19c5fb'),
      ('public._famille_reelle_corps(uuid)', '0ba2377b5946aa26622b12c4b3109b17'),
      ('public._mes_fiches()', 'e59f95261d583a998d00bece515b39e0'),
      ('public._mon_foyer_fiches()', '22adf569a031797c6792801493b173cb'),
      ('public.corriger_identite_membre(uuid,jsonb,text)', '5fb9572e013e6ea56c7f1f1c3eb7ab6e'),
      ('public._peut_corriger_adultes()', '947330550607ed13ed421ca2ea79a719'),
      ('public._fusion_greffe_soi(uuid,uuid,uuid)', '85c52badcb0bb3075a43adc3b5a6efac'),
      ('public._proches_valeur_vue(text,jsonb,boolean)', '41e984a477123d6cd523896863a17749')
    ) v(sig, lot) loop
    if to_regprocedure(r.sig) is not null and md5(pg_get_functiondef(r.sig::regprocedure)) <> r.lot then
      raise exception 'fix_proche_6c : % existe déjà dans une autre version (fix_proche_6 ou 6b ?). Rien n''est appliqué.', r.sig;
    end if;
  end loop;
  -- 3. fonctions non modifiées dont ce lot dépend : version de production
  for r in select * from (values
      ('public.completer_proche(uuid,jsonb)', array['5fd98f76aacc3a741c48012580992284']),
      ('public._ecrire_personne(uuid,jsonb)', array['680482cfb414970deb9931775c783e57']),
      ('public._creer_personne(jsonb,text)', array['59780a8fa897a341a34a8833048b0605']),
      ('public.meme_foyer(uuid)', array['1d04636a999a3ded7743506701158198']),
      ('public._parente_proche(uuid,uuid)', array['09ddf568aa804dd82feda7c901ae3f15']),
      ('public.est_mineur(uuid)', array['4a1f561e6a991cf014dd15295ef8ab56']),
      ('public.ma_personne()', array['a2f2780f69f6354a2eaa818cde0048d8']),
      ('public.est_gouvernement()', array['a3b816a196cdecb8f61c1b6ed3f53746']),
      ('public._arbitre_fiches()', array['92a052afa842af351c351ca4f11cf4d7']),
      ('public._arbitres_fiches()', array['9ecd8011c9b0f0274387142591fcc0b3']),
      ('public._proches_valeur_txt(text,jsonb)', array['4a37d90afaef57c13dab69e3e8f6829f']),
      ('public._proches_groupe(personnes,text)', array['a10ba197f7761a335a751e73806d872f']),
      ('public._proches_groupes()', array['5673761e21fa0fe3543ad7efe27b9834']),
      ('public._proches_change_valeur(jsonb,jsonb)', array['ae929ef83d41f8642fa6f9bef0629832']),
      ('public._fusionner(uuid,uuid)', array['b1c004b36c479f307cd9731580e62a06']),
      ('public._proches_reunir_parents(uuid,uuid)', array['5875dd5c05de37de9c3cc397b20451b7']),
      ('public.personne_mineure(uuid)', array['70b37021b6ce6873b1c78eea5631db67']),
      ('public._exiger_membre_adulte()', array['5f21fb0042966add3b5f5843ea2b1bb1']),
      ('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)', array['e52212c66ad009ec9d9111d11eaa9bde']),
      ('public._notif_trier()', array['2171320db772e6fb3d0debae2953af0c', '8b6741d2875298e0fd47dacc5571185a']),
      ('public.niveau_personne(uuid)', array['79c9e8d57f8fcc93cfda25ce08c3f69a']),
      ('public._personne_du_chemin(text)', array['e0a1b1466c98375ae129abb673334cdf']),
      ('public._reporter_dossier(uuid,uuid)', array['b62e832fc2839abe2071e8fbee1b9152']),
      ('public.nom_affiche(uuid)', array['e3f080fa680ed2acd55bce96e5714c94'])
    ) v(sig, acceptes) loop
    -- (_notif_trier : la production, ou la version de deuil.sql b82e3568 : 6c s'applique avant ou après deuil)
    if to_regprocedure(r.sig) is null or not (md5(pg_get_functiondef(r.sig::regprocedure)) = any (r.acceptes)) then
      raise exception 'fix_proche_6c : % a changé depuis la production attendue. Rien n''est appliqué.', r.sig;
    end if;
  end loop;
  -- 4. politiques touchées : production, ou ce lot
  for r in select * from (values
      ('public.personnes', 'u_personnes', 'fa726df75278dc02964f9cb897c5bea8', '8dffff2f4fa33df1fb622981dace1b10'),
      ('public.personnes', 'd_personnes', '04f31896281c3c5b7aafd6199d4c422d', 'cb8de26999f3ba523834394dc46aefc0'),
      ('public.personnes', 'i_personnes', '02ed935f5f21d6ecfabd7e73c288400f', '1768d1999eee503be8c323ba930ce7a9'),
      ('public.personnes', 'r_personnes', 'baab4fa75d38ac541734969264470756', '0571a0cb3516ae9143c694f643d186be'),
      ('public.liens', 'i_liens', 'd71ff51af65806a49dfa18d16caa7324', '47ecd2751b779ee6a31658d8db37a010'),
      ('public.liens', 'd_liens', 'b9b72936b6a3e736db304a90b7c88210', 'cecedce4c92f47ce4d120b7ada9171cc'),
      ('public.foyer_membres', 'd_foyer_membres', 'c5c01067ed891e01e3f5ced7d3493365', 'ee0ac6d24a80b04e0ca8cc1bcffacf53'),
      ('public.foyers', 'w_foyers', 'a358d8c15c3ad49410fd18a420fb54e8', 'b23266712ac1086812a1294ecec168da'),
      ('public.profils', 'u_profils', 'c0ad8ea772a4172fc32f1a3dfaee936f', 'a371dac8fa97fe4b9e65a56feba756f1'),
      ('public.profils', 'u_profils_secretariat', 'aedbb2af7a6b24f61e0e0922bb322477', 'absente'),
      ('storage.objects', 'photos_depot', '978d92768cbe972c72ad8f37ca1390e3', 'e010d3d66eda4a92f502e45dd47019f3'),
      ('storage.objects', 'photos_maj', 'bf0d4b9849c706e0dbd8b597eb30d2d8', '2c77a48d83797c283b43ce4d3174d0ff'),
      ('storage.objects', 'photos_suppression', '4bcd5ae79e1c44276f7eabb9661fbba9', 'cd1bba79446b22f8fdd851fe2082045c')
    ) v(tbl, pol, prod, lot) loop
    select md5(p.polcmd::text || '|' || p.polroles::regrole[]::text || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) into h from pg_policy p where p.polrelid = r.tbl::regclass and p.polname = r.pol;
    if coalesce(h, 'absente') not in (r.prod, r.lot) then
      raise exception 'fix_proche_6c : politique %.% inattendue (%). Rien n''est appliqué.', r.tbl, r.pol, coalesce(h, 'absente');
    end if;
  end loop;
  -- 5. les déclencheurs de garde existent et sont actifs
  if (select count(*) from pg_trigger where tgrelid = 'public.personnes'::regclass and tgenabled = 'O'
        and (tgname, tgfoid) in (('zz_proches_garde', 'public._proches_garde()'::regprocedure), ('personnes_controler', 'public.personnes_controler()'::regprocedure),
                                 ('zz_proches_retrait', 'public._proches_retrait()'::regprocedure))) <> 3 then
    raise exception 'fix_proche_6c : un déclencheur de garde de personnes manque ou est désactivé. Rien n''est appliqué.';
  end if;
  if exists(select 1 from pg_trigger where tgrelid = 'public.profils'::regclass and tgname = 'zz_profils_accords'
              and tgfoid <> coalesce(to_regprocedure('public._profils_accords_garde()'), 0)) then
    raise exception 'fix_proche_6c : un autre déclencheur zz_profils_accords existe. Rien n''est appliqué.';
  end if;
end $garde$;

-- ===================================================================================================================== 
--  1. RÈGLE UNIQUE D'ACCÈS : les fonctions centrales de décision (aucun raccourci « gouvernement » ni « secrétariat »)
-- =====================================================================================================================
-- fix_proche_6c : l'APPELANT technique, fondé sur session_user et sur le rôle du jeton (jamais sur « auth.uid() vide »)
-- planificateur (postgres sans jeton : tâches, migrations) ; auth ; stockage ; service (clé service) ; utilisateur (jeton authenticated
-- avec sub) ; visiteur (jeton anon) ; inconnu (tout le reste : refusé). « postgres avec un jeton » vaut l'utilisateur du jeton (tests).
CREATE OR REPLACE FUNCTION public._appelant()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with j as (select nullif(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb as c)
  select case
    when session_user in ('postgres','supabase_admin') and (select c from j) is null then 'planificateur'
    when session_user = 'supabase_auth_admin' then 'auth'
    when session_user = 'supabase_storage_admin' then 'stockage'
    when session_user in ('authenticator','postgres','supabase_admin') and (select c->>'role' from j) = 'service_role' then 'service'
    when session_user in ('authenticator','postgres','supabase_admin') and (select c->>'role' from j) = 'authenticated'
         and nullif((select c->>'sub' from j), '') is not null then 'utilisateur'
    when session_user in ('authenticator','postgres','supabase_admin') and (select c->>'role' from j) = 'anon' then 'visiteur'
    else 'inconnu' end;
$function$;

-- fix_proche_6c (revue B6) : un compte suspendu, sorti, décédé ou effacé n'a de pouvoir sur personne
CREATE OR REPLACE FUNCTION public._compte_actif()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and exists(select 1 from profils where id = auth.uid() and statut is distinct from 'suspendue'
                                             and sortie_le is null and decede_le is null and efface_le is null);
$function$;

-- Mineur selon les valeurs d'une fiche (mêmes règles que personne_mineure, SANS le décès)
CREATE OR REPLACE FUNCTION public._mineur_valeurs(p_date date, p_annee integer, p_declare boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when p_date is not null then p_date > current_date - interval '18 years'
              when p_annee is not null then p_annee >= extract(year from current_date)::int - 18
              else coalesce(p_declare, false) end;
$function$;

-- La fiche est-elle celle d'un mineur ? (compte : son profil ; sans compte : ses valeurs). Un décès ne lève jamais la protection.
CREATE OR REPLACE FUNCTION public._est_mineur_fiche(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select case when x.profil_id is not null then est_mineur(x.profil_id)
                               else _mineur_valeurs(x.date_naissance, x.annee_naissance, x.mineur_declare) end
                     from personnes x where x.id = p), false);
$function$;

-- (fait) Cette fiche a-t-elle un parent ou tuteur relié qui a un compte actif et majeur ?
CREATE OR REPLACE FUNCTION public._a_parent_avec_compte(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists(select 1 from liens l join personnes y on y.id = l.de_id join profils pr on pr.id = y.profil_id
                 where l.vers_id = p and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
                   and pr.decede_le is null and pr.efface_le is null and not est_mineur(pr.id));
$function$;

-- LE CORPS de la règle (texte de fix_proche_6b, inchangé ; seul le nom change : on l'appelle par _famille_reelle, qui ajoute « actif »).
-- L'auteur est-il la famille réelle de cette fiche ? Jamais un rôle au bureau à lui seul.
-- Pour un MINEUR qui a un parent ou tuteur avec un compte, la famille réelle, ce sont ses parents (et tuteurs) seulement ; le
-- créateur, le foyer et les autres adultes du foyer ne le sont qu'à défaut (document REGLE-UNIQUE-ACCES § 2, ligne FR).
CREATE OR REPLACE FUNCTION public._famille_reelle_corps(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and exists(
    select 1 from personnes x where x.id = p and (
         -- la personne elle-même
         x.profil_id = auth.uid()
         -- fiche sans compte qu'il a créée (pour un mineur : seulement s'il n'a aucun parent avec un compte)
      or (x.profil_id is null and x.cree_par = auth.uid() and not (_est_mineur_fiche(x.id) and _a_parent_avec_compte(x.id)))
         -- ses propres parents sans compte (fiche partagée entre frères et sœurs)
      or (x.profil_id is null and exists(select 1 from liens l where l.de_id = x.id and l.type = 'parent' and l.vers_id = ma_personne()))
         -- son enfant : parent (naissance, adoption) ou tuteur relié par un lien (fiche sans compte ou mineur membre)
      or ((x.profil_id is null or est_mineur(x.profil_id)) and not est_mineur(auth.uid()) and exists(
            select 1 from liens l where l.vers_id = x.id and l.type = 'parent'
               and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle') and l.de_id = ma_personne()))
         -- foyer qu'il tient (titulaire ou conjoint) : fiche sans compte ou mineur membre (un mineur : à défaut de parent avec compte)
      or ((x.profil_id is null or est_mineur(x.profil_id)) and not est_mineur(auth.uid())
          and not (_est_mineur_fiche(x.id) and _a_parent_avec_compte(x.id)) and exists(
            select 1 from foyer_membres f join foyer_membres moi on moi.foyer_id = f.foyer_id
             where f.personne_id = x.id and moi.personne_id = ma_personne() and moi.role in ('responsable','conjoint')))
         -- adulte du même foyer : fiche sans compte (un mineur : à défaut de parent avec compte)
      or (x.profil_id is null and not est_mineur(auth.uid()) and not (_est_mineur_fiche(x.id) and _a_parent_avec_compte(x.id)) and exists(
            select 1 from foyer_membres a join foyer_membres b on b.foyer_id = a.foyer_id
             where a.personne_id = x.id and b.personne_id = ma_personne()))
         -- mineur membre rattaché à son compte
      or (x.profil_id is not null and est_mineur(x.profil_id)
          and exists(select 1 from profils pr where pr.id = x.profil_id and pr.foyer_parent_id = auth.uid()))));
$function$;
-- fix_proche_6c : la règle appliquée = le CORPS de fix_proche_6b (inchangé, ci-dessus) ENTOURÉ de « compte actif »
CREATE OR REPLACE FUNCTION public._famille_reelle(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select _compte_actif() and coalesce(_famille_reelle_corps(p), false);
$function$;


-- Ce compte décide-t-il pour ce mineur ? Parent ou tuteur relié ; parent de rattachement ; à défaut de tout parent ou tuteur
-- avec un compte actif, le titulaire (ou conjoint) de son foyer ; à défaut de parent avec compte ET de foyer, le créateur de la fiche.
CREATE OR REPLACE FUNCTION public._decide_pour_mineur(p_profil uuid, p_personne uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select p_profil is not null and not est_mineur(p_profil) and (
       exists(select 1 from liens l join personnes y on y.id = l.de_id
               where l.vers_id = p_personne and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
                 and y.profil_id = p_profil)
    or exists(select 1 from personnes x join profils pr on pr.id = x.profil_id
               where x.id = p_personne and est_mineur(pr.id) and pr.foyer_parent_id = p_profil)
    or (not exists(select 1 from liens l join personnes y on y.id = l.de_id join profils pr on pr.id = y.profil_id
                    where l.vers_id = p_personne and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
                      and pr.decede_le is null and pr.efface_le is null)
        and exists(select 1 from foyer_membres f join foyer_membres m on m.foyer_id = f.foyer_id join personnes y on y.id = m.personne_id
                    where f.personne_id = p_personne and m.role in ('responsable','conjoint') and y.profil_id = p_profil))
    or (not exists(select 1 from liens l join personnes y on y.id = l.de_id join profils pr on pr.id = y.profil_id
                    where l.vers_id = p_personne and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
                      and pr.decede_le is null and pr.efface_le is null)
        and not exists(select 1 from foyer_membres f where f.personne_id = p_personne)
        and exists(select 1 from personnes x where x.id = p_personne and x.profil_id is null and x.cree_par = p_profil)));
$function$;

-- Qui valide une proposition sur un mineur : un parent ou tuteur adulte avec un compte actif (autre que l'auteur) ; à défaut, le
-- responsable (ou conjoint) de son foyer ; à défaut, le créateur s'il décide pour lui ; sinon personne (la maison tranche).
-- fix_proche_6c : seulement un compte actif (un parent sorti ou suspendu ne bloque plus la proposition : la maison tranche).
CREATE OR REPLACE FUNCTION public._valideur_mineur(p_personne uuid, p_sauf uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select z.id from (
    select pr.id, 1 rang from liens l join personnes y on y.id = l.de_id join profils pr on pr.id = y.profil_id
     where l.vers_id = p_personne and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')
       and pr.decede_le is null and pr.efface_le is null and pr.sortie_le is null and pr.statut is distinct from 'suspendue' and not est_mineur(pr.id)
    union all
    select pr.id, 2 from foyer_membres f join foyer_membres m on m.foyer_id = f.foyer_id join personnes y on y.id = m.personne_id
      join profils pr on pr.id = y.profil_id
     where f.personne_id = p_personne and m.role in ('responsable','conjoint')
       and pr.decede_le is null and pr.efface_le is null and pr.sortie_le is null and pr.statut is distinct from 'suspendue' and not est_mineur(pr.id)
       and _decide_pour_mineur(pr.id, p_personne)
    union all
    select pr.id, 3 from personnes x join profils pr on pr.id = x.cree_par
     where x.id = p_personne and pr.decede_le is null and pr.efface_le is null and pr.sortie_le is null and pr.statut is distinct from 'suspendue' and _decide_pour_mineur(pr.id, p_personne)) z
   where z.id is distinct from p_sauf
   order by z.rang, z.id
   limit 1;
$function$;

-- Changer directement le prénom, le sexe, la naissance, le décès d'une fiche : sa famille réelle ; et, pour un ADULTE seulement, le
-- secrétariat (décision du président, 31/12). Pour un enfant, le secrétariat propose aux parents (garde _proches_garde).
CREATE OR REPLACE FUNCTION public._peut_modifier_identite(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(_famille_reelle(p), false)
      or (auth.uid() is not null and est_secretariat() and _compte_actif() and exists(select 1 from personnes x where x.id = p) and not _est_mineur_fiche(p));
$function$;

-- Donner un accord pour la personne (la montrer aux membres, son origine, sa photo), ou confirmer une réunion de fiches :
-- pour un mineur, un de ceux qui décident pour lui (l'accord vient du parent lui-même) ; sinon sa famille réelle.
CREATE OR REPLACE FUNCTION public._peut_consentir_pour(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and coalesce(_famille_reelle(p), false)
     and (not _est_mineur_fiche(p) or coalesce(_decide_pour_mineur(auth.uid(), p), false));
$function$;

-- Créer un lien de parenté ou de couple, ou ajouter quelqu'un, autour de cette fiche (exigé aux DEUX bouts d'un lien).
CREATE OR REPLACE FUNCTION public._peut_gerer_liens(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and not est_mineur(auth.uid()) and coalesce(_famille_reelle(p), false);
$function$;

-- Retirer ou requalifier un lien existant : famille réelle des deux bouts ; ou son propre couple ; ou son propre lien de parent.
-- Le lien d'un AUTRE parent qui a un compte n'est jamais retiré ni requalifié par quelqu'un d'autre (il n'est la famille réelle de
-- personne d'autre que lui).
CREATE OR REPLACE FUNCTION public._peut_toucher_lien(p_de uuid, p_vers uuid, p_type type_lien_personne)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and not est_mineur(auth.uid()) and (
       (coalesce(_famille_reelle(p_de), false) and coalesce(_famille_reelle(p_vers), false))
    or (p_type = 'conjoint' and ma_personne() in (p_de, p_vers))
    or (p_type = 'parent' and p_de = ma_personne()));
$function$;

-- Modifier un foyer (le foyer lui-même, ou y retirer une personne) : un adulte qui le tient, famille réelle de la personne.
CREATE OR REPLACE FUNCTION public._peut_gerer_foyer(p_foyer uuid, p_personne uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and not est_mineur(auth.uid())
     and exists(select 1 from foyer_membres m where m.foyer_id = p_foyer and m.personne_id = ma_personne() and m.role in ('responsable','conjoint'))
     and (p_personne is null or p_personne = ma_personne() or coalesce(_famille_reelle(p_personne), false));
$function$;

-- Retirer une fiche du registre : une fiche sans compte qu'il a créée lui-même, de sa famille réelle, et non partagée. Jamais la fiche
-- d'une autre personne (décision du président, 31/12) ; plus de passe-droit du bureau.
CREATE OR REPLACE FUNCTION public._peut_retirer_fiche(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(_famille_reelle(p), false)
     and exists(select 1 from personnes x where x.id = p and x.profil_id is null and x.cree_par = auth.uid())
     and not exists(select 1 from notes_personne where personne_id = p)
     and not exists(select 1 from rapports_suivi where personne_id = p)
     and not exists(select 1 from demandes where pour_personne_id = p or beneficiaire_id = p)
     and not exists(select 1 from inscription_personnes where personne_id = p)
     and not exists(select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id join personnes y on y.id = g.personne_id
                     where f.personne_id = p and g.role in ('responsable','conjoint') and y.profil_id is not null and y.profil_id <> auth.uid())
     and not exists(select 1 from liens l join personnes y on y.id = case when l.de_id = p then l.vers_id else l.de_id end
                     where (l.de_id = p or l.vers_id = p) and y.profil_id is not null and y.profil_id <> auth.uid());
$function$;

-- Voir la fiche entière d'un mineur (date exacte, photo, coordonnées, école) : sa famille réelle et son foyer. Les autres, gouvernement
-- compris, voient le prénom, le nom et l'année seulement (décision du président, 31/12). Une fiche majeure : sans objet (vrai).
CREATE OR REPLACE FUNCTION public._peut_voir_naissance(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select not _est_mineur_fiche(p) or coalesce(_famille_reelle(p), false) or meme_foyer(p);
$function$;

-- Modifier directement un profil par l'API : le sien, ou celui du mineur rattaché à son compte. Le bureau (secrétariat compris) corrige
-- l'identité d'un membre par ses outils du back-office (route serveur « membre-aide », corriger_date_naissance), jamais par un PATCH :
-- sans droit de lecture sur les autres profils, la seule mise à jour directe possible était le PATCH SANS filtre (S3).
CREATE OR REPLACE FUNCTION public._peut_modifier_profil(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and (p_id = auth.uid()
    or exists(select 1 from profils pr where pr.id = p_id and pr.foyer_parent_id = auth.uid() and est_mineur(pr.id)));
$function$;

-- (fait) Réunir « a » dans « g » ne greffe rien sur « g » : aucun lien, aucun foyer, aucun dossier en plus, et ni son sexe,
-- ni sa naissance, ni son décès, ni sa photo ne changent.
CREATE OR REPLACE FUNCTION public._fusion_sans_greffe(g uuid, a uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select g is not null and a is not null and g <> a
    and exists(select 1 from personnes x join personnes y on y.id = a where x.id = g
                 and (y.sexe is null or y.sexe is not distinct from x.sexe)
                 and (y.date_naissance is null or y.date_naissance is not distinct from x.date_naissance)
                 and (y.annee_naissance is null or y.annee_naissance is not distinct from x.annee_naissance)
                 and (not coalesce(y.decede, false) or coalesce(x.decede, false))
                 and (y.photo_path is null or x.photo_path is not null))
    and not exists(select 1 from liens l where a in (l.de_id, l.vers_id) and g not in (l.de_id, l.vers_id)
                     and not exists(select 1 from liens m where m.type = l.type and (
                           (l.type = 'conjoint' and g in (m.de_id, m.vers_id)
                              and (case when l.de_id = a then l.vers_id else l.de_id end) in (m.de_id, m.vers_id))
                        or (l.type = 'parent' and l.de_id = a and m.de_id = g and m.vers_id = l.vers_id)
                        or (l.type = 'parent' and l.vers_id = a and m.vers_id = g and m.de_id = l.de_id))))
    and not exists(select 1 from foyer_membres f where f.personne_id = a
                     and not exists(select 1 from foyer_membres h where h.personne_id = g and h.foyer_id = f.foyer_id))
    and not exists(select 1 from demandes d where d.pour_personne_id = a or d.beneficiaire_id = a)
    and not exists(select 1 from suivi_referents where personne_id = a)
    and not exists(select 1 from rapports_suivi where personne_id = a)
    and not exists(select 1 from recommandations where personne_id = a)
    and not exists(select 1 from inscription_personnes where personne_id = a)
    and not exists(select 1 from presences where personne_id = a)
    and not exists(select 1 from notes_personne where personne_id = a)
    and not exists(select 1 from demandes_rattachement where personne_locale_id = a);
$function$;

-- Réunir deux fiches : sans greffe, ou par quelqu'un qui peut donner l'accord pour les deux (parent pour une fiche de mineur).
CREATE OR REPLACE FUNCTION public._fusion_permise(g uuid, a uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(_fusion_sans_greffe(g, a), false) or (coalesce(_peut_consentir_pour(g), false) and coalesce(_peut_consentir_pour(a), false));
$function$;

-- fix_proche_6c (revue B3) : la même règle EN ENSEMBLE, pour les lectures et les politiques de liste. On calcule une fois par requête
-- les candidats (ma famille proche : soi, fiches créées, mes parents, mes enfants, mon foyer, mineurs rattachés : ils couvrent chacune
-- des branches du corps), puis le corps n'est appliqué qu'à eux. Résultat identique à « x : _famille_reelle(x) » (test d'équivalence).
CREATE OR REPLACE FUNCTION public._mes_fiches()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with moi as (select auth.uid() as u, ma_personne() as m where _compte_actif()),
  cand as (
    select x.id from personnes x, moi where x.profil_id = moi.u
    union select x.id from personnes x, moi where x.cree_par = moi.u and x.profil_id is null
    union select l.de_id from liens l, moi where l.vers_id = moi.m and l.type = 'parent'
    union select l.vers_id from liens l, moi where l.de_id = moi.m and l.type = 'parent'
    union select f.personne_id from foyer_membres f join foyer_membres me on me.foyer_id = f.foyer_id, moi where me.personne_id = moi.m
    union select x.id from personnes x join profils pr on pr.id = x.profil_id, moi where pr.foyer_parent_id = moi.u)
  select id from cand where coalesce(_famille_reelle_corps(id), false);
$function$;

-- Le secrétariat actif corrige directement les ADULTES (même règle que _peut_modifier_identite ; calculée une fois par requête)
CREATE OR REPLACE FUNCTION public._peut_corriger_adultes()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and est_secretariat() and _compte_actif();
$function$;

-- Lecture en plus de la famille réelle : les fiches de mon foyer (compte actif), et toujours ma propre fiche (un compte suspendu ou
-- sorti garde la lecture de ses propres données, rien d'autre : revue B6)
CREATE OR REPLACE FUNCTION public._mon_foyer_fiches()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select f.personne_id from foyer_membres f join foyer_membres me on me.foyer_id = f.foyer_id where me.personne_id = ma_personne() and _compte_actif()
  union select x.id from personnes x where x.profil_id = auth.uid();
$function$;

-- fix_proche_6c (B1) : « se greffer » = réunir à SA propre fiche une fiche qu'il a créée, ou dont il a posé un lien, alors que cela greffe
-- quelque chose (liens, foyer, identité) : jamais permis, quel que soit le chemin (proposer_fusion, repondre_fusion, c_est_moi)
CREATE OR REPLACE FUNCTION public._fusion_greffe_soi(g uuid, a uuid, p_auteur uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select p_auteur is not null and exists(select 1 from personnes x where x.id = g and x.profil_id = p_auteur)
     and (exists(select 1 from personnes y where y.id = a and y.cree_par = p_auteur)
          or exists(select 1 from liens l where a in (l.de_id, l.vers_id) and l.cree_par = p_auteur))
     and not coalesce(_fusion_sans_greffe(g, a), false);
$function$;

-- fix_proche_6c (B3) : la valeur d'une proposition, telle que l'auteur peut la voir (l'enfant d'une autre famille : l'année seulement ;
-- ni sexe, ni village, ni décès)
CREATE OR REPLACE FUNCTION public._proches_valeur_vue(p_champ text, p_valeur jsonb, p_voit boolean)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when p_voit then _proches_valeur_txt(p_champ, p_valeur)
              when p_champ = 'naissance' then 'né(e) en ' || coalesce(extract(year from nullif(p_valeur->>'date_naissance', '')::date)::int,
                                                                   nullif(p_valeur->>'annee_naissance', '')::int)::text
              when p_champ in ('prenom','nom','nom_usage') then _proches_valeur_txt(p_champ, p_valeur) end;
$function$;

-- Compatibilité : l'ancien nom renvoie à la règle unique (même décision partout, lectures comprises)
CREATE OR REPLACE FUNCTION public._gere_personne_famille(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- fix_proche_6b : renvoi vers _famille_reelle (règle unique d'accès)
  select coalesce(_famille_reelle(p), false);
$function$;

-- Les accords d'un membre (image, annuaire, nouvelles, téléphone ou courriel visibles, partage avec les pôles, côté mère) ne se donnent
-- qu'à lui-même, ou à son parent de rattachement s'il est mineur. Seul le retrait des nouvelles (lien de désabonnement) reste ouvert.
CREATE OR REPLACE FUNCTION public._profils_accords_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- fix_proche_6c (S3) : par l'API directe (PATCH /profils), ces colonnes ne changent pour personne, gouvernement compris
  if coalesce(current_setting('request.path', true), '') like '/profils%' and coalesce(current_setting('dk.systeme', true), '0') <> '1' and (
       new.role, new.fonction_bureau, new.statut, new.formule, new.carte_valide_jusquau, new.cotisation_a_jour_jusquau, new.numero_membre,
       new.carte_jeton, new.intervenant, new.benevole, new.foyer_parent_id, new.decede_le, new.efface_le, new.sortie_le, new.sortie_type)
     is distinct from (old.role, old.fonction_bureau, old.statut, old.formule, old.carte_valide_jusquau, old.cotisation_a_jour_jusquau, old.numero_membre,
       old.carte_jeton, old.intervenant, old.benevole, old.foyer_parent_id, old.decede_le, old.efface_le, old.sortie_le, old.sortie_type) then
    raise exception 'Le rôle, la carte, la cotisation et le statut ne se changent pas ici.' using errcode = '42501';
  end if;
  -- fix_proche_6c : l'appelant technique (planificateur, auth, clé service) et non « auth.uid() vide »
  if coalesce(current_setting('dk.systeme', true), '0') = '1' or _appelant() in ('planificateur','auth','service')
     or (_appelant() = 'utilisateur' and (new.id = auth.uid() or (est_mineur(new.id) and old.foyer_parent_id = auth.uid()))) then
    return new;
  end if;
  if new.consentement_rgpd is distinct from old.consentement_rgpd or new.consentement_image is distinct from old.consentement_image
     or new.visible_annuaire is distinct from old.visible_annuaire or new.telephone_visible is distinct from old.telephone_visible
     or new.email_visible is distinct from old.email_visible or new.consentement_poles_le is distinct from old.consentement_poles_le
     or new.afficher_cote_mere is distinct from old.afficher_cote_mere
     or (new.consentement_nouvelles is distinct from old.consentement_nouvelles and coalesce(new.consentement_nouvelles, false)) then
    raise exception 'Les accords d’un membre n’appartiennent qu’à lui.' using errcode = '42501';
  end if;
  return new;
end $function$;

-- =====================================================================================================================
--  2. LES FONCTIONS QUI ÉCRIVENT : elles appellent les décisions centrales
-- =====================================================================================================================
CREATE OR REPLACE FUNCTION public._peut_completer(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select auth.uid() is not null and _compte_actif() and a_signe_charte() and not est_mineur(auth.uid())   -- fix_proche_6c : compte actif
     and exists(select 1 from personnes x where x.id = p and x.profil_id is null and not x.efface)
     and (_famille_reelle(p) or meme_foyer(p) or _parente_proche(ma_personne(), p) or (est_secretariat() and _compte_actif()));   -- fix_proche_6b : règle unique ; secrétariat : adultes en direct, enfants en proposition
$function$;

-- modifier_personne rend maintenant ce qui est devenu une proposition (M3) : changement du type rendu
do $mp$ begin
  if (select prorettype from pg_proc where oid = to_regprocedure('public.modifier_personne(uuid,jsonb,boolean)')) = 'void'::regtype then
    drop function public.modifier_personne(uuid, jsonb, boolean);
  end if;
end $mp$;

CREATE OR REPLACE FUNCTION public.modifier_personne(p_id uuid, p_donnees jsonb, p_mineur_declare boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare tenus text[];
begin
  -- fix_proche_6b : règle unique (la personne, sa famille réelle) ; rend ce qui est devenu une proposition (M3)
  if auth.uid() is null or not _peut_modifier_identite(p_id) then raise exception 'Vous ne pouvez pas modifier cette fiche.'; end if;
  if p_mineur_declare is not null then p_donnees := coalesce(p_donnees, '{}'::jsonb) || jsonb_build_object('mineur_declare', p_mineur_declare); end if;
  perform set_config('dk.desaccords', '', true);
  perform _ecrire_personne(p_id, p_donnees - 'au_foyer');
  tenus := coalesce(string_to_array(nullif(current_setting('dk.desaccords', true), ''), ','), '{}');
  perform set_config('dk.desaccords', '', true);
  return jsonb_build_object('en_desaccord', to_jsonb(tenus), 'mineur', _est_mineur_fiche(p_id));
end $function$;

CREATE OR REPLACE FUNCTION public._proches_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare g text; o jsonb; n jsonb; auteur uuid; moi uuid := auth.uid(); tenus text[] := '{}'; did uuid; st text; trouve boolean;
        directe boolean; mineur boolean; majeur boolean := false; valideur uuid; v_nom text; e text; ident boolean;
begin
  if coalesce(current_setting('dk.systeme', true), '0') = '1' or coalesce(current_setting('dk.arbitrage', true), '0') = '1' then return new; end if;
  -- fix_proche_6c (revue B1) : l'appelant technique, jamais « auth.uid() vide = système » (vide aussi pour le visiteur)
  if _appelant() <> 'utilisateur' then
    if _appelant() in ('planificateur','auth','service') then return new; end if;
    raise exception 'Les fiches de famille ne se modifient pas par ce chemin.' using errcode = '42501';
  end if;
  -- fiche d'un membre : il est seul maître (personnes_controler protège déjà son identité)
  if moi is null or old.profil_id is not null or new.profil_id is not null or old.efface or new.efface then return new; end if;
  -- fix_proche_6b : règle unique (famille réelle) ; un décès ne lève jamais la protection d'un mineur (B1)
  directe := _peut_modifier_identite(old.id);
  mineur := _mineur_valeurs(old.date_naissance, old.annee_naissance, old.mineur_declare);

  -- fix_proche_6b (S2) : montrer la personne aux membres, donner un accord, poser sa photo : celui qui décide pour elle
  if ((new.visibilite is distinct from old.visibilite and new.visibilite <> 'foyer' and not coalesce(new.decede, false))
      or (new.visibilite_consentie_le is distinct from old.visibilite_consentie_le and new.visibilite_consentie_le is not null)
      or (new.origine_consentie_le is distinct from old.origine_consentie_le and new.origine_consentie_le is not null)
      or (new.photo_path is distinct from old.photo_path and new.photo_path is not null))
     and not _peut_consentir_pour(old.id) then
    raise exception '%', case when mineur then 'Pour un enfant, c’est un de ses parents qui donne cet accord (visibilité, origine, photo).'
                         else 'Seule la famille de cette personne peut donner cet accord.' end using errcode = '42501';
  end if;

  ident := new.prenom is distinct from old.prenom or new.sexe is distinct from old.sexe or new.date_naissance is distinct from old.date_naissance
        or new.annee_naissance is distinct from old.annee_naissance or new.mineur_declare is distinct from old.mineur_declare
        or _proches_groupe(new, 'deces') is distinct from _proches_groupe(old, 'deces');
  if ident then
    -- prénom, sexe, naissance, décès : la famille réelle en direct ; la famille élargie propose ; personne d'autre
    -- (le secrétariat corrige un adulte en direct ; pour un enfant, il propose aux parents : décision du président, 31/12)
    if not (directe or (_compte_actif() and coalesce(_parente_proche(ma_personne(), old.id), false)) or (mineur and est_secretariat() and _compte_actif())) then
      raise exception 'Seule la famille de cette personne peut changer son prénom, son sexe, sa naissance ou son décès.' using errcode = '42501';
    end if;
    if mineur then
      -- le passage à la majorité n'est jamais direct ; la famille élargie propose ; un parent décide
      majeur := not _mineur_valeurs(new.date_naissance, new.annee_naissance, new.mineur_declare);
      if majeur and _proches_groupe(old, 'naissance') = _proches_groupe(new, 'naissance') then
        raise exception 'Pour un enfant, c’est sa date de naissance qui dit s’il est majeur : proposez-la à ses parents.' using errcode = '42501';
      end if;
      v_nom := coalesce(_nom_personne(old.id), 'un enfant de votre famille');
      e := case old.sexe when 'F' then 'e' when 'M' then '' else '(e)' end;
      foreach g in array array['prenom','sexe','naissance','deces'] loop
        o := _proches_groupe(old, g); n := _proches_groupe(new, g);
        if o = n then continue; end if;
        if directe and not (g = 'naissance' and majeur) then continue; end if;   -- famille réelle : direct (sauf majorité)
        new := jsonb_populate_record(new, o);                                    -- la valeur actuelle reste
        if g = 'naissance' then new.mineur_declare := old.mineur_declare; end if;
        valideur := _valideur_mineur(old.id, moi);
        st := case when valideur is null then 'a_trancher' else 'ouvert' end;
        insert into personnes_desaccords (personne_id, champ, actuel, propose, auteur_actuel, propose_par, statut)
        values (old.id, g, o, n, valideur, moi, st)
        on conflict (personne_id, champ, propose_par) where statut in ('ouvert','a_trancher')
        do update set propose = excluded.propose, actuel = excluded.actuel, auteur_actuel = excluded.auteur_actuel,
                      statut = excluded.statut, created_at = now()
        returning id into did;
        tenus := tenus || g;
        if st = 'ouvert' then
          perform notifier(array[valideur], 'famille.desaccord',
            coalesce(_proches_prenom(moi), 'Un proche') || ' propose une correction pour votre enfant',
            'Pour ' || v_nom || ' : ' || _proches_libelle(g)
              || case when g = 'naissance' and majeur then '. Avec cette correction, ' || coalesce(initcap(lower(old.prenom)), 'votre enfant')
                        || ' ne serait plus compté' || e || ' comme mineur' || e || '.' else '.' end
              || ' Rien ne change sans l’accord d’un parent : acceptez ou refusez dans « Ma famille ».',
            '/espace#famille/proposition-' || did, 'desaccord:' || did, 1::smallint);   -- (M2) une ligne par proposition
        else
          perform notifier(_arbitres_fiches(), 'famille.a_trancher', 'Une fiche de mineur est à vérifier',
            'Une correction (' || _proches_libelle(g) || ') de la fiche d’un mineur attend une décision : aucun parent ne peut la valider. '
              || 'Tranchez dans le back-office, Ma journée.',
            '/admin#journee', 'a-trancher:' || did, 1::smallint);
        end if;
      end loop;
    elsif not directe and _proches_groupe(new, 'deces') is distinct from _proches_groupe(old, 'deces') then
      -- adulte : poser ou annuler un décès hors de la famille réelle devient une proposition (B1)
      o := _proches_groupe(old, 'deces'); n := _proches_groupe(new, 'deces');
      new := jsonb_populate_record(new, o);
      trouve := null; auteur := null;
      select s.auteur_id, true into auteur, trouve from personnes_saisies s where s.personne_id = old.id and s.champ = 'deces';
      if not coalesce(trouve, false) then auteur := old.cree_par; end if;
      if auteur is not distinct from moi or not exists(select 1 from profils where id = auteur and decede_le is null and efface_le is null) then
        auteur := null;
      end if;
      st := case when auteur is null then 'a_trancher' else 'ouvert' end;
      insert into personnes_desaccords (personne_id, champ, actuel, propose, auteur_actuel, propose_par, statut)
      values (old.id, 'deces', o, n, auteur, moi, st)
      on conflict (personne_id, champ, propose_par) where statut in ('ouvert','a_trancher')
      do update set propose = excluded.propose, actuel = excluded.actuel, auteur_actuel = excluded.auteur_actuel,
                    statut = excluded.statut, created_at = now()
      returning id into did;
      tenus := tenus || 'deces'::text;
      if st = 'ouvert' then
        perform notifier(array[auteur], 'famille.desaccord', coalesce(_proches_prenom(moi), 'Un proche') || ' propose une autre information',
          'Pour ' || coalesce(_nom_personne(old.id), 'une fiche de votre famille') || ' : ' || _proches_libelle('deces')
            || '. Gardez la vôtre ou prenez la sienne dans « Ma famille ».',
          '/espace#famille/proposition-' || did, 'desaccord:' || did, 1::smallint);
      else
        perform notifier(_arbitres_fiches(), 'famille.a_trancher', 'Une fiche de famille est à vérifier',
          'Deux versions pour ' || _proches_libelle('deces') || ' d’une fiche : tranchez dans le back-office, Ma journée.',
          '/admin#journee', 'a-trancher:' || did, 1::smallint);
      end if;
    end if;
  end if;

  -- fix_proche_6b : le gouvernement et le secrétariat ne corrigent directement que leur propre famille réelle ; ailleurs, ils
  -- proposent comme tout le monde (plus de raccourci du rôle)
  -- fix_proche_6c (M3) : plus de passe-droit du rôle ; seul le secrétariat (actif) corrige un ADULTE directement (Q2)
  if not (directe and not mineur and _peut_corriger_adultes() and not _famille_reelle(old.id)) then
    foreach g in array _proches_groupes() loop
      o := _proches_groupe(old, g); n := _proches_groupe(new, g);
      if o = n or (not _proches_change_valeur(o, n) and (directe or not mineur)) then continue; end if;   -- fix_proche_6c (M1)
      trouve := null; auteur := null;
      select s.auteur_id, true into auteur, trouve from personnes_saisies s where s.personne_id = old.id and s.champ = g;
      if not coalesce(trouve, false) then auteur := old.cree_par; end if;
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
          '/espace#famille/proposition-' || did, 'desaccord:' || did, 1::smallint);
      else
        perform notifier(_arbitres_fiches(), 'famille.a_trancher', 'Une fiche de famille est à vérifier',
          'Deux versions pour ' || _proches_libelle(g) || ' d’une fiche : tranchez dans le back-office, Ma journée.',
          '/admin#journee', 'a-trancher:' || did, 1::smallint);
      end if;
    end loop;
  end if;
  if cardinality(tenus) > 0 then
    insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
    values (old.id, moi, nom_affiche(moi), 'proposition', tenus);
    perform set_config('dk.desaccords', concat_ws(',', nullif(current_setting('dk.desaccords', true), ''), array_to_string(tenus, ',')), true);
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.repondre_desaccord(p_id uuid, p_choix text, p_motif text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d personnes_desaccords; r personnes; arb boolean; moi uuid := auth.uid(); res text; v_nom text;
        pr personnes; majeur boolean := false; parent_moi boolean; parent_prop boolean;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  -- fix_proche_6c (revue B6) : un compte suspendu, sorti ou décédé ne décide plus pour personne
  if not _compte_actif() then raise exception 'Votre compte ne permet plus de répondre pour la famille.'; end if;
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
  -- fix_proche_6b (B4) : celui qui a proposé ne tranche jamais sa propre proposition (ni « prendre », ni « garder »)
  if moi is not distinct from d.propose_par then
    raise exception 'Vous avez fait cette proposition : c’est à un parent, ou à la maison, d’y répondre. Vous pouvez la retirer.';
  end if;

  -- fix_proche_6 : prénom, sexe ou naissance d'un mineur : un parent (ou tuteur) décide ; la maison seulement si aucun ne le peut ;
  -- le refus d'un parent est définitif. fix_proche_6b : aussi le décès, et un décès ne lève plus la protection (B1)
  if d.champ in ('prenom','sexe','naissance','deces')
     and _mineur_valeurs(r.date_naissance, r.annee_naissance, r.mineur_declare) then
    pr := jsonb_populate_record(r, d.propose);
    majeur := d.champ = 'naissance' and not _mineur_valeurs(pr.date_naissance, pr.annee_naissance, pr.mineur_declare);
    parent_moi := _decide_pour_mineur(moi, r.id);
    parent_prop := _decide_pour_mineur(d.propose_par, r.id);
    if p_choix = 'prendre' and not (parent_moi or (parent_prop and not majeur)
         or (arb and d.statut = 'a_trancher' and _valideur_mineur(r.id, d.propose_par) is null)) then
      raise exception '%', case when majeur
        then 'Avec cette correction, ' || coalesce(initcap(lower(r.prenom)), 'cet enfant') || ' ne serait plus compté comme mineur : seul un parent peut l’accepter.'
        else 'Pour un enfant, seul un parent peut accepter cette correction.' end;
    end if;
    if p_choix = 'garder' and parent_moi and moi is not distinct from d.auteur_actuel and d.statut = 'ouvert' and (majeur or not parent_prop) then
      update personnes_desaccords set statut = 'gardee', decide_par = moi, decide_le = now(), motif = left(nullif(btrim(p_motif), ''), 300) where id = d.id;
      insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs) values (r.id, moi, nom_affiche(moi), 'gardee', array[d.champ]);
      perform notifier(array[d.propose_par], 'famille.desaccord_regle', 'La fiche garde sa première version',
        'Pour ' || v_nom || ' (' || _proches_libelle(d.champ) || '), un parent a gardé la version actuelle.',
        '/espace#famille/proposition-' || d.id, 'desaccord-regle:' || d.id, 1::smallint);   -- (M2) une ligne par décision
      return 'gardee';
    end if;
  end if;

  if moi is not distinct from d.auteur_actuel and d.statut = 'ouvert' then
    if p_choix = 'garder' then
      -- deux avis différents : la fiche reste « à vérifier », la maison tranche
      update personnes_desaccords set statut = 'a_trancher', decide_par = moi, decide_le = now(), motif = left(nullif(btrim(p_motif), ''), 300) where id = d.id;
      insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs) values (r.id, moi, nom_affiche(moi), 'gardee', array[d.champ]);
      perform notifier(array[d.propose_par], 'famille.desaccord_garde', coalesce(_proches_prenom(moi), 'Un proche') || ' garde sa version',
        'Pour ' || v_nom || ' (' || _proches_libelle(d.champ) || '), la fiche reste « à vérifier » : le pôle Culture ou le secrétariat tranchera.',
        '/espace#famille/proposition-' || d.id, 'desaccord-garde:' || d.id, 1::smallint);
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
    '/espace#famille/proposition-' || d.id, 'desaccord-regle:' || d.id, 1::smallint);
  return case when res = 'acceptee' then 'acceptee' when p_choix = 'prendre' then 'tranchee' else 'gardee' end;
end $function$;

CREATE OR REPLACE FUNCTION public.personnes_controler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('dk.systeme', true), '0') <> '1' then
    -- (le passage à NULL reste permis : c'est l'action ON DELETE SET NULL des clés étrangères)
    -- fix_proche_6b (A12) : le compte, le créateur et l'effacement d'une fiche ne changent que par les procédures de la maison
    -- (dk.systeme), pour tout le monde : sinon « poser un compte » sautait la garde des mineurs
    if new.profil_id is not null then new.profil_id := old.profil_id; end if;
    -- fix_proche_6c (S1) : ni retiré (le passage à NULL n'est permis qu'à l'action de clé étrangère, un niveau de déclencheur plus bas)
    if new.profil_id is null and old.profil_id is not null and pg_trigger_depth() < 2 then new.profil_id := old.profil_id; end if;
    if new.cree_par is not null then new.cree_par := old.cree_par; end if;
    new.efface := old.efface;
    if old.profil_id is not null then
      -- l'identité d'un membre se modifie depuis sa fiche (profils), pas ici
      new.prenom := old.prenom; new.nom := old.nom; new.date_naissance := old.date_naissance;
      -- ses choix (visibilité, origine) n'appartiennent qu'à lui, ou à son parent s'il est mineur
      if old.profil_id is distinct from auth.uid()
         and not (est_mineur(old.profil_id) and _peut_consentir_pour(old.id)) then   -- fix_proche_6b : règle unique
        new.visibilite := old.visibilite; new.visibilite_consentie_le := old.visibilite_consentie_le;
        new.origine := old.origine; new.origine_precision := old.origine_precision;
        new.origine_consentie_le := old.origine_consentie_le;
      end if;
    end if;
  end if;
  if new.date_naissance is not null then
    if new.date_naissance > current_date then raise exception 'La date de naissance est dans le futur.'; end if;
    new.annee_naissance := extract(year from new.date_naissance)::int;
  end if;
  if new.date_deces is not null then
    new.decede := true; new.annee_deces := extract(year from new.date_deces)::int;
  end if;
  if new.annee_deces is not null then new.decede := true; end if;
  if new.visibilite = 'foyer' then new.visibilite_consentie_le := null; end if;
  if new.visibilite = 'membres' and not new.decede and new.visibilite_consentie_le is null then
    if new.profil_id is not null then
      new.visibilite_consentie_le := now();          -- le membre choisit pour lui-même
    else
      raise exception 'Pour montrer une personne vivante à la famille, il faut son accord (ou celui de son parent).';
    end if;
  end if;
  if new.origine is null then new.origine_precision := null; new.origine_consentie_le := null; end if;
  if new.origine is not null and new.origine_consentie_le is null then
    raise exception 'L''origine ne s''enregistre qu''avec l''accord explicite de la personne.';
  end if;
  new.updated_at := now();
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public._proches_retrait()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare autres text;
begin
  if coalesce(current_setting('dk.systeme', true), '0') = '1' or old.profil_id is not null then return old; end if;
  -- fix_proche_6c (revue B1) : l'appelant technique, jamais « auth.uid() vide »
  if _appelant() in ('planificateur','auth','service') then return old; end if;
  if _appelant() <> 'utilisateur' then raise exception 'Une fiche ne se retire pas par ce chemin.' using errcode = '42501'; end if;
  -- fix_proche_6b (S1) : plus de passe-droit du bureau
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
end $function$;

CREATE OR REPLACE FUNCTION public.retirer_personne(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- fix_proche_6b (S1) : la famille réelle seulement, et une fiche partagée ne s'efface pas (plus de passe-droit du bureau)
  if auth.uid() is null or not _famille_reelle(p_id) then raise exception 'Vous ne pouvez pas retirer cette fiche.'; end if;
  if exists(select 1 from personnes where id = p_id and profil_id is not null) then
    raise exception 'Un membre ne se retire pas du registre : il supprime son compte.';
  end if;
  if not _peut_retirer_fiche(p_id) then
    raise exception 'Cette fiche est partagée (autre parent, suivi de la maison ou inscription) : elle ne peut pas être effacée. Retirez-la de votre foyer, ou écrivez au bureau si elle est fausse.';
  end if;
  delete from personnes where id = p_id;
end $function$;

CREATE OR REPLACE FUNCTION public.definir_photo(p_personne uuid, p_chemin text, p_accord_parents boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare mineur boolean := _est_mineur_fiche(p_personne);
begin
  -- fix_proche_6b (S2) : la famille réelle ; pour un mineur, un de ses parents, dont l'accord ne s'invente pas
  if auth.uid() is null or not _famille_reelle(p_personne) then raise exception 'Vous ne pouvez pas changer la photo de cette personne.'; end if;
  if p_chemin is not null then
    if _personne_du_chemin(p_chemin) is distinct from p_personne then raise exception 'Photo invalide.'; end if;
    if mineur and not _peut_consentir_pour(p_personne) then
      raise exception 'La photo d’un enfant mineur est posée par un de ses parents : son accord ne se donne pas à sa place.';
    end if;
    if mineur and not coalesce(p_accord_parents, false) then
      raise exception 'Pour la photo d’un enfant, cochez la case : en tant que parent, vous autorisez cette photo pour la famille.';
    end if;
  end if;
  update personnes set photo_path = p_chemin where id = p_personne;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_chemin is null then 'retirer_photo' else 'definir_photo' end, 'personne', p_personne::text,
          jsonb_build_object('mineur', mineur, 'accord_deux_parents', coalesce(p_accord_parents, false)));
end $function$;

CREATE OR REPLACE FUNCTION public.ajouter_parent(p_pour uuid, p_sexe text, p_donnees jsonb, p_qualite text DEFAULT 'naissance'::text, p_mineur_declare boolean DEFAULT NULL::boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare cible uuid; p uuid;
begin
  perform _exiger_membre_adulte();
  if p_mineur_declare is not null then p_donnees := coalesce(p_donnees, '{}'::jsonb) || jsonb_build_object('mineur_declare', p_mineur_declare); end if;
  cible := coalesce(p_pour, _ma_personne_assuree());
  if not _peut_gerer_liens(cible) then raise exception 'Vous ne pouvez pas modifier cette fiche.'; end if;
  if p_sexe not in ('F','M') then raise exception 'Indiquez père (M) ou mère (F).'; end if;
  if coalesce(p_qualite, 'naissance') = 'naissance' and exists(
       select 1 from liens l join personnes x on x.id = l.de_id
        where l.vers_id = cible and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance' and x.sexe = p_sexe) then
    raise exception 'Ce parent est déjà renseigné : modifiez sa fiche.';
  end if;
  p := _creer_personne(p_donnees, p_sexe);
  insert into liens (de_id, vers_id, type, qualite) values (p, cible, 'parent', coalesce(p_qualite, 'naissance'));
  return p;
end $function$;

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
  if depuis <> moi and not (_peut_completer(depuis) or (x.profil_id is not null and est_mineur(x.profil_id) and _peut_gerer_liens(depuis))) then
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
          and y.profil_id is not null and y.profil_id <> auth.uid() and not _peut_gerer_liens(y.id)) then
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

  -- fix_proche_6c (B1, B2) : autour d'une autre fiche, seulement sa famille réelle ; la famille élargie et le secrétariat ne font
  -- que proposer (« Compléter »). Contrôle placé juste avant l'écriture : les refus plus précis ci-dessus gardent leur message.
  if depuis <> moi and not _peut_gerer_liens(depuis) then
    raise exception 'Vous ajoutez des proches autour de vous, ou autour d’une fiche de votre famille proche. Pour une autre fiche, proposez la correction à sa famille (« Compléter »).';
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

CREATE OR REPLACE FUNCTION public.relier_personnes(p_de uuid, p_vers uuid, p_type type_lien_personne, p_qualite text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r uuid;
begin
  perform _exiger_membre_adulte();
  -- fix_proche_3 : gérer les deux fiches pour de vrai ; le rôle gouvernement n'ouvre pas ce droit
  if not (_peut_gerer_liens(p_de) and _peut_gerer_liens(p_vers)) then   -- fix_proche_6b : règle unique
    raise exception 'Pour relier votre fiche à celle d''un autre membre, envoyez une demande de rattachement.';
  end if;
  insert into liens (de_id, vers_id, type, qualite) values (p_de, p_vers, p_type, p_qualite) returning id into r;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.modifier_lien(p_lien uuid, p_qualite text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare l liens;
begin
  perform _exiger_membre_adulte();
  select * into l from liens where id = p_lien;
  -- fix_proche_6b (B2) : règle unique ; le lien d'un autre parent avec compte ne se requalifie jamais à sa place
  if l.id is null or not _peut_toucher_lien(l.de_id, l.vers_id, l.type) then raise exception 'Lien introuvable.'; end if;
  if l.type = 'conjoint' and p_qualite not in ('mariage','union','separes','divorces') then raise exception 'Situation inconnue.'; end if;
  if l.type = 'parent' and p_qualite not in ('naissance','adoption','tutelle','confie','alliance') then raise exception 'Lien inconnu.'; end if;
  update liens set qualite = p_qualite where id = p_lien;
end $function$;

CREATE OR REPLACE FUNCTION public.proposer_fusion(p_nouvelle uuid, p_existante uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n personnes; e personnes;
begin
  perform _exiger_membre_adulte();
  select * into n from personnes where id = p_nouvelle;
  select * into e from personnes where id = p_existante;
  -- fix_proche_6b (B3) : on ne propose de réunir qu'une fiche de sa famille réelle
  if n.id is null or e.id is null or n.id = e.id or not _famille_reelle(n.id) or n.profil_id is not null then
    raise exception 'Fiche introuvable.';
  end if;
  if not _ressemble(e, n.prenom, n.nom, _annee_de(n)) then raise exception 'Ces deux fiches ne se ressemblent pas assez.'; end if;
  -- fix_proche_6c (B1) : se réunir soi-même à une fiche que l'on a créée ou reliée soi-même = se greffer : refusé
  if _fusion_greffe_soi(e.id, n.id, auth.uid()) then raise exception 'Fiche introuvable.'; end if;
  -- réunion directe seulement si elle ne greffe rien, ou si l'auteur peut donner l'accord pour les deux fiches (parent d'un mineur)
  if e.profil_id is null and _fusion_permise(e.id, n.id) then
    perform _fusionner(e.id, n.id); return 'fusionnee';
  end if;
  -- sinon : proposition à la famille de la fiche existante (pour un mineur, à un de ses parents)
  insert into propositions_fusion (fiche_nouvelle, fiche_existante, propose_par, cible)
  values (n.id, e.id, auth.uid(), coalesce(e.profil_id, case when _est_mineur_fiche(e.id) then _valideur_mineur(e.id, auth.uid()) end, e.cree_par))
  on conflict (fiche_nouvelle, fiche_existante) do nothing;
  return 'proposee';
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
  -- fix_proche_6b (B3) : depuis le bureau, seulement une réunion qui ne greffe rien (sinon c'est la famille qui confirme)
  if not _fusion_permise(p_garder, p_absorber) then
    raise exception 'Le bureau ne peut pas réunir ces deux fiches : la réunion ajouterait des liens, un foyer ou un dossier à une fiche de famille, ou changerait son sexe, sa naissance, son décès ou sa photo. Seule sa famille peut la confirmer, depuis « Ma famille ».';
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
  -- fix_proche_6c (B1) : on ne confirme jamais sa propre proposition, ni une greffe de soi-même
  if p_accepte and (f.propose_par is not distinct from auth.uid()
       or _fusion_greffe_soi(f.fiche_existante, f.fiche_nouvelle, f.propose_par) or _fusion_greffe_soi(f.fiche_existante, f.fiche_nouvelle, auth.uid())) then
    raise exception 'Cette proposition doit être confirmée par une autre personne de la famille.';
  end if;
  if p_accepte then
    -- fix_proche_3 : qui a créé la fiche absorbée, et la fiche gardée est-elle celle d'un membre ? (avant que _fusionner l'efface)
    select profil_id into m from personnes where id = f.fiche_existante;
    select cree_par into createur from personnes where id = f.fiche_nouvelle;
    -- fix_proche_4 : vers la fiche d'un membre qui a un compte, seul ce membre consent (il a dit « c'est moi », ou il accepte) ;
    -- le bureau peut refuser, pas accepter à sa place
    if m is not null and m is distinct from f.propose_par and m is distinct from auth.uid() then
      raise exception 'Cette fiche est celle d’un membre qui a son compte : lui seul peut confirmer que c’est la même personne.';
    end if;
    -- fix_proche_6b (B3) : le bureau ne confirme pas à la place de la famille une réunion qui greffe des liens ou un foyer ;
    -- pour la fiche d'un mineur, seul un de ses parents confirme
    if f.cible is distinct from auth.uid() and not _fusion_permise(f.fiche_existante, f.fiche_nouvelle) then
      raise exception 'Réunir ces deux fiches ajouterait des liens, un foyer ou un dossier à une fiche de famille : seule cette famille peut le confirmer (la proposition lui reste adressée).';
    end if;
    if f.cible is not distinct from auth.uid() and m is null and _est_mineur_fiche(f.fiche_existante) and not _peut_consentir_pour(f.fiche_existante) then
      raise exception 'Pour un enfant, seul un de ses parents peut confirmer que c’est la même personne.';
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
  -- fix_proche_6b (B3) : la fiche provisoire sera réunie à la fiche de la cible : seule sa famille (un parent pour un mineur) la désigne
  if p_personne_locale is not null and not (_peut_consentir_pour(p_personne_locale)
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

CREATE OR REPLACE FUNCTION public.fiche_proche(p uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare x personnes; niv text; peut boolean; gere boolean; moi uuid; complet boolean; arb boolean; res jsonb; mineur boolean; voit boolean;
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
  gere := _famille_reelle(x.id) or meme_foyer(x.id);   -- fix_proche_6b : règle unique (plus de raccourci du gouvernement)
  mineur := personne_mineure(x.id);
  -- un mineur : pour l'arbitre, le prénom seul (il n'est visible que de sa famille)
  -- fix_proche_6c (B3) : l'enfant d'une autre famille : prénom, nom, année, pour tous (famille élargie, secrétariat, arbitres, gouvernement)
  voit := _peut_voir_naissance(x.id);
  complet := gere or coalesce(x.profil_id = auth.uid(), false) or (voit and (peut or (arb and x.profil_id is null and not mineur)));
  if not complet and not voit and (peut or arb or niv <> 'masque') then
    res := jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'annee_naissance', x.annee_naissance,
                              'mineur', true, 'decede', x.decede);
  elsif not complet and arb and niv = 'masque' then
    res := jsonb_build_object('id', x.id, 'prenom', x.prenom, 'mineur', mineur, 'decede', x.decede);
  elsif complet then
    res := jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
      -- la date exacte d'un mineur reste à ses parents et à son foyer ; la famille voit l'année
      'date_naissance', case when _peut_voir_naissance(x.id) then x.date_naissance end, 'annee_naissance', x.annee_naissance,   -- fix_proche_6c (B4)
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
      'ajouter', x.id = moi or _peut_gerer_liens(x.id),   -- fix_proche_6c (B2)
      -- mêmes règles que signaler_deces : foyer, fiche gérée, ou lien direct (parent, enfant, conjoint)
      'signaler_deces', not x.decede and x.id <> coalesce(moi, x.id) and not est_mineur(auth.uid()) and (gere or exists(
          select 1 from liens l where l.type in ('parent','conjoint')
             and ((l.de_id = x.id and l.vers_id = moi) or (l.vers_id = x.id and l.de_id = moi)))),
      'trancher', arb),
    'historique', case when complet or (arb and voit) then coalesce((select jsonb_agg(jsonb_build_object('action', h.action,
        'par', case when h.auteur_id = auth.uid() then 'vous' else _proches_prenom(h.auteur_id, h.auteur_nom) end,
        'le', h.le, 'champs', to_jsonb(h.champs)) order by h.id)
        from personnes_historique h where h.personne_id = x.id), '[]'::jsonb) else '[]'::jsonb end,
    'desaccords', case when complet or arb or peut then coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'champ', d.champ,
        'libelle', _proches_libelle(d.champ), 'actuel', _proches_valeur_vue(d.champ, d.actuel, voit), 'propose', _proches_valeur_vue(d.champ, d.propose, voit),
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
end $function$;

CREATE OR REPLACE FUNCTION public.personne_json(p uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when not _peut_voir_naissance(x.id) then   -- fix_proche_6b : enfant hors de sa famille : prénom, nom, année
           jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'annee_naissance', x.annee_naissance,
             'decede', x.decede, 'mineur', true, 'est_membre', x.profil_id is not null, 'modifiable', false)
         else jsonb_build_object('id', x.id, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
           'date_naissance', case when _peut_voir_naissance(x.id) then x.date_naissance end, 'annee_naissance', x.annee_naissance,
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
           'modifiable', _peut_modifier_identite(x.id), 'photo', x.photo_path) end
    from personnes x left join villages v on v.id = x.village_id left join villages v2 on v2.id = x.village2_id
   where x.id = p;
$function$;

CREATE OR REPLACE FUNCTION public.noeud_json(p uuid, g integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare x personnes; niv text; vnom text;
begin
  niv := niveau_personne(p);
  select * into x from personnes where id = p;
  vnom := _village_visible(x.village_id, null, x.profil_id, gere_personne(x.id));
  if niv = 'complet' then
    return personne_json(p) - 'origine' - 'origine_precision' || jsonb_build_object('generation', g, 'niveau', niv);
  elsif niv = 'defunt' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
             'date_naissance', case when _peut_voir_naissance(p) then x.date_naissance end, 'annee_naissance', x.annee_naissance,
             'date_deces', x.date_deces, 'annee_deces', x.annee_deces, 'decede', true,
             'village', vnom, 'annee_arrivee_france', x.annee_arrivee_france, 'est_membre', x.profil_id is not null, 'photo', case when _peut_voir_naissance(p) then x.photo_path end);
  elsif niv = 'membres' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'nom', x.nom, 'nom_usage', x.nom_usage, 'sexe', x.sexe,
             'annee_naissance', x.annee_naissance, 'decede', false, 'village', vnom,
             'annee_arrivee_france', x.annee_arrivee_france, 'est_membre', x.profil_id is not null, 'photo', case when _peut_voir_naissance(p) then x.photo_path end);
  elsif niv = 'mineur' then
    return jsonb_build_object('id', p, 'generation', g, 'niveau', niv, 'prenom', x.prenom, 'mineur', true);
  end if;
  return jsonb_build_object('id', p, 'generation', g, 'niveau', 'masque', 'masque', true);
end $function$;

CREATE OR REPLACE FUNCTION public.signaler_deces(p_personne uuid, p_date date DEFAULT NULL::date, p_message text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r uuid; x personnes; dest uuid[];
begin
  perform _exiger_membre_adulte();
  select * into x from personnes where id = p_personne;
  if x.id is null or x.efface then raise exception 'Fiche introuvable.'; end if;
  if x.decede then return null; end if;
  if not (_famille_reelle(p_personne) or meme_foyer(p_personne) or exists(   -- fix_proche_6b : règle unique
            select 1 from liens l where l.type in ('parent','conjoint')
               and ((l.de_id = p_personne and l.vers_id = ma_personne()) or (l.vers_id = p_personne and l.de_id = ma_personne())))) then
    raise exception 'Seul un proche (foyer, parent, enfant, conjoint) peut signaler un décès. Sinon, appelez la maison.';
  end if;
  if p_date is not null and p_date > current_date then raise exception 'La date est dans le futur.'; end if;
  select id into r from deces_signales where personne_id = p_personne and statut = 'a_confirmer';
  if r is not null then return r; end if;
  insert into deces_signales (personne_id, signale_par, date_deces, message)
  values (p_personne, auth.uid(), p_date, nullif(btrim(coalesce(p_message, '')), '')) returning id into r;
  -- si la personne n'est pas membre et que je gère sa fiche, je l'inscris moi-même comme avant (modifier_personne) ;
  -- ici on prévient le bureau et la Solidarité, qui appellent la famille
  select array_agg(distinct p.id) into dest from profils p
   where _profil_actif(p.id) and (p.role in ('gouvernement','admin') or p.fonction_bureau in ('president','vice_president','secretaire','secretaire_adjoint')
          or exists(select 1 from pole_membres m where m.profil_id = p.id and m.pole_id = 'solidarite' and m.fonction in ('responsable','adjoint')));
  perform notifier(dest, 'deces.signale', 'Un décès est signalé', 'Un proche signale un décès : appelez la famille et confirmez dans le back-office.',
                   '/admin#deces', 'deces:' || r, 2::smallint, true);
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.declarer_deces_membre(p_personne uuid, p_date date DEFAULT NULL::date, p_annee integer DEFAULT NULL::integer, p_garder_prive boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x personnes; pr profils; prev text; enfants uuid[]; nb_insc int := 0; nb_dem int := 0; lib jsonb; dest uuid[];
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau() or dirige_le_pole('solidarite')) then
    raise exception 'Réservé au bureau et à la direction du pôle Solidarité.';
  end if;
  select * into x from personnes where id = p_personne;
  if x.id is null or x.efface then raise exception 'Fiche introuvable.'; end if;
  -- fix_proche_6b (B1) : pour une fiche sans compte ou un mineur, la famille réelle déclare, ou la maison confirme un décès
  -- qu'un proche a signalé ; un mineur décédé reste privé à son foyer
  if (x.profil_id is null or _est_mineur_fiche(x.id)) and not _famille_reelle(x.id)
     and not exists(select 1 from deces_signales s where s.personne_id = x.id and s.statut = 'a_confirmer') then
    raise exception 'Pour cette fiche, un proche signale d’abord le décès depuis « Ma famille » ; la maison le confirme ensuite.';
  end if;
  if _est_mineur_fiche(x.id) then p_garder_prive := true; end if;
  if p_date is not null and p_date > current_date then raise exception 'La date est dans le futur.'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update personnes set decede = true, date_deces = coalesce(p_date, date_deces),
         annee_deces = coalesce(extract(year from p_date)::int, p_annee, annee_deces, extract(year from current_date)::int),
         visibilite = case when p_garder_prive then 'foyer'::visibilite_personne else 'membres'::visibilite_personne end
   where id = p_personne;
  update deces_signales set statut = 'confirme', traite_par = auth.uid(), traite_le = now()
   where personne_id = p_personne and statut = 'a_confirmer';
  if x.profil_id is not null then
    select * into pr from profils where id = x.profil_id;
    update profils set decede_le = coalesce(p_date, current_date), sortie_le = coalesce(sortie_le, now()), sortie_type = coalesce(sortie_type, 'deces'),
           visible_annuaire = false, telephone_visible = false, consentement_nouvelles = false,
           role = 'membre', fonction_bureau = null
     where id = x.profil_id;
    delete from pole_membres where profil_id = x.profil_id;
    delete from abonnements_push where profil_id = x.profil_id;
    delete from canal_membres m using canaux k where k.id = m.canal_id and m.profil_id = x.profil_id and k.type <> 'prive';
    delete from suivi_referents where profil_id = x.profil_id;
    lib := _liberer_dossiers(x.profil_id, null, 'nous a quittés');
    -- ses inscriptions à venir non payées sont annulées ; les payées restent pour remboursement à la famille
    update inscriptions i set annulee_le = now() from evenements e
     where e.id = i.evenement_id and i.profil_id = x.profil_id and i.annulee_le is null and i.paye_le is null and e.debut > now();
    get diagnostics nb_insc = row_count;
    -- ses demandes en cours : une note interne prévient l'équipe (aucune relance ne partira plus vers lui)
    insert into demande_messages (demande_id, contenu, interne)
    select d.id, 'Le membre qui a fait cette demande nous a quittés. Prendre contact avec sa famille avant toute suite.', true
      from demandes d where d.auteur_id = x.profil_id and d.statut not in ('resolue','close');
    get diagnostics nb_dem = row_count;
    -- ses enfants mineurs rattachés gardent leur carte ; le bureau leur trouve un autre parent de rattachement
    select array_agg(id) into enfants from profils where foyer_parent_id = x.profil_id;
    select array_agg(distinct p.id) into dest from profils p
     where _profil_actif(p.id) and (p.role in ('gouvernement','admin') or p.fonction_bureau in ('tresorier','tresorier_adjoint'));
    if pr.virement_permanent_le is not null or enfants is not null then
      perform notifier(dest, 'deces.suites', 'Suites d’un décès à régler',
        concat_ws(' ', case when pr.virement_permanent_le is not null then 'Un virement permanent est à arrêter avec la famille.' end,
                       case when enfants is not null then cardinality(enfants) || ' enfant(s) mineur(s) à rattacher à un autre parent.' end),
        '/admin#membres', 'deces-suites:' || x.profil_id, 2::smallint, true);
    end if;
  end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'déclaration de décès', 'personne', p_personne::text,
          jsonb_build_object('membre', x.profil_id is not null));
  return jsonb_build_object('ok', true, 'membre', x.profil_id is not null, 'inscriptions_annulees', nb_insc,
                            'demandes_signalees', nb_dem, 'dossiers', coalesce(lib, '{}'::jsonb), 'enfants_a_rattacher', coalesce(cardinality(enfants), 0));
end $function$;

CREATE OR REPLACE FUNCTION public.changer_parent_rattachement(p_mineur uuid, p_parent uuid, p_motif text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare prev text;
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if not est_mineur(p_mineur) then raise exception 'Cette personne est majeure : elle gère son compte seule.'; end if;
  if p_parent is not null and (est_mineur(p_parent) or not _profil_actif(p_parent)) then
    raise exception 'Le parent de rattachement doit être un membre majeur actif.'; end if;
  -- fix_proche_6b (B2) : jamais une parenté créée par le bureau : un parent ou tuteur relié, ou le titulaire de son foyer
  if p_parent is not null and not _decide_pour_mineur(p_parent, (select id from personnes where profil_id = p_mineur order by created_at limit 1)) then
    raise exception 'Le parent de rattachement doit être un parent ou un tuteur de l’enfant (lien dans « Ma famille »), ou le titulaire de son foyer.';
  end if;
  if length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif (10 caractères au moins).'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set foyer_parent_id = p_parent where id = p_mineur;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'changement de parent de rattachement', 'profils', p_mineur::text,
          jsonb_build_object('motif', btrim(p_motif)));
end $function$;

CREATE OR REPLACE FUNCTION public.mes_enfants()
 RETURNS TABLE(id uuid, prenom text, nom text, age integer, classe text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select x.id, x.prenom, x.nom,
         case when x.date_naissance is not null then extract(year from age(x.date_naissance))::int
              when x.annee_naissance is not null then (extract(year from current_date)::int - x.annee_naissance) end,
         x.classe
    from personnes x
   where auth.uid() is not null and not coalesce(x.efface, false) and not coalesce(x.decede, false) and x.profil_id is distinct from auth.uid()
     and x.id in (select _mes_fiches())   -- fix_proche_6c : en ensemble ; fix_proche_6b : ses enfants, pas tous les enfants de la maison pour le gouvernement
     and (x.date_naissance > current_date - interval '18 years' or x.annee_naissance > extract(year from current_date)::int - 18
          or exists (select 1 from foyer_membres f where f.personne_id = x.id and f.role = 'enfant'))
   order by x.date_naissance desc nulls last, x.prenom;
$function$;


-- fix_proche_6c (Q2, décision du président) : le secrétariat corrige l'identité d'un membre ADULTE par cet acte, avec motif, trace au
-- journal (noms de champs seulement) et message à la personne. Pour un enfant : rien n'est changé, une proposition part à ses parents.
-- La date de naissance passe par corriger_date_naissance (inchangée, S6).
CREATE OR REPLACE FUNCTION public.corriger_identite_membre(p_profil uuid, p_champs jsonb, p_motif text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare pr profils; inconnus text; champs text[]; dest uuid[]; x uuid;
begin
  if _appelant() <> 'utilisateur' or not (est_secretariat() and _compte_actif()) then
    raise exception 'Réservé au secrétariat.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif (10 caractères au moins).'; end if;
  p_champs := coalesce(p_champs, '{}'::jsonb);
  select string_agg(k, ', ') into inconnus from jsonb_object_keys(p_champs) k where k not in ('prenom','nom','nom_usage','sexe');
  if inconnus is not null then
    raise exception 'Ce champ ne se corrige pas ici : %. La date de naissance passe par « Corriger la date de naissance ».', inconnus;
  end if;
  select array_agg(k order by k) into champs from jsonb_object_keys(p_champs) k;
  if champs is null then raise exception 'Rien à corriger.'; end if;
  if p_champs ? 'prenom' and coalesce(btrim(p_champs->>'prenom'), '') = '' then raise exception 'Le prénom ne peut pas être vide.'; end if;
  if p_champs ? 'sexe' and coalesce(p_champs->>'sexe', '') not in ('F','M') then raise exception 'Indiquez F ou M.'; end if;
  select * into pr from profils where id = p_profil;
  if pr.id is null or pr.efface_le is not null then raise exception 'Membre introuvable.'; end if;
  if pr.date_naissance is null then
    raise exception 'Sans date de naissance, la fiche ne se corrige pas ici : posez d’abord la date (« Corriger la date de naissance »).';
  end if;
  x := (select id from personnes where profil_id = pr.id order by created_at limit 1);
  if est_mineur(pr.id) then
    -- un enfant : jamais directement ; ses parents (rattachement, parents reliés) reçoivent la proposition et corrigent eux-mêmes
    select array_agg(distinct z) into dest from (
      select pr.foyer_parent_id as z
      union select y.profil_id from liens l join personnes y on y.id = l.de_id
       where l.vers_id = x and l.type = 'parent' and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')) q
     where z is not null and z <> auth.uid();
    perform notifier(dest, 'famille.correction_proposee', 'Le secrétariat propose une correction pour votre enfant',
      'Correction proposée (' || array_to_string(champs, ', ') || ') : regardez sa fiche dans « Ma famille », et corrigez-la vous-même si c’est juste.',
      '/espace#famille', 'correction:' || pr.id || ':' || txid_current(), 1::smallint);
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'correction d''identité proposée aux parents', 'profils', pr.id::text,
            jsonb_build_object('champs', to_jsonb(champs), 'motif', left(btrim(p_motif), 300)));
    return 'proposee';
  end if;
  update profils set prenom = case when p_champs ? 'prenom' then btrim(p_champs->>'prenom') else prenom end,
         nom = case when p_champs ? 'nom' then nullif(btrim(p_champs->>'nom'), '') else nom end,
         nom_usage = case when p_champs ? 'nom_usage' then nullif(btrim(p_champs->>'nom_usage'), '') else nom_usage end
   where id = pr.id;
  if p_champs ? 'sexe' and x is not null then update personnes set sexe = p_champs->>'sexe' where id = x; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'correction d''identité par le secrétariat', 'profils', pr.id::text,
          jsonb_build_object('champs', to_jsonb(champs), 'motif', left(btrim(p_motif), 300)));
  perform notifier(array[pr.id], 'compte.identite_corrigee', 'Le secrétariat a corrigé votre fiche',
    'Champs corrigés : ' || array_to_string(champs, ', ') || '. Si ce n’est pas juste, écrivez à la maison.',
    '/espace#moi', 'identite:' || pr.id || ':' || txid_current(), 1::smallint);
  return 'corrigee';
end $function$;


CREATE OR REPLACE FUNCTION public.c_est_moi(p_fiche uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  -- fix_proche_6c (B1) : « c'est moi » sur une fiche que l'on a créée ou reliée soi-même = se greffer : refusé
  if _fusion_greffe_soi(moi, p_fiche, auth.uid()) then raise exception 'Cette fiche ne correspond pas à votre nom ou à votre date de naissance.'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.est_secretariat()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- fix_proche_6c (S2) : compte actif
  select exists(select 1 from profils where id = auth.uid() and fonction_bureau in ('secretaire','secretaire_adjoint')
                 and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null);
$function$;
-- =====================================================================================================================
--  3. ÉCRITURES DIRECTES PAR L'API : les mêmes décisions
-- =====================================================================================================================
-- fix_proche_6c : lecture et écriture directes EN ENSEMBLE (même décision que _peut_modifier_identite / _famille_reelle, calculée une fois)
alter policy r_personnes on public.personnes using (((id IN (SELECT _mes_fiches() AS _mes_fiches)) OR (id IN (SELECT _mon_foyer_fiches() AS _mon_foyer_fiches))));
alter policy u_personnes on public.personnes
  using (((id IN (SELECT _mes_fiches() AS _mes_fiches)) OR ((SELECT _peut_corriger_adultes() AS _peut_corriger_adultes) AND (NOT _est_mineur_fiche(id)))))
  with check (((id IN (SELECT _mes_fiches() AS _mes_fiches)) OR ((SELECT _peut_corriger_adultes() AS _peut_corriger_adultes) AND (NOT _est_mineur_fiche(id)))));
alter policy d_personnes on public.personnes using (((id IN (SELECT _mes_fiches() AS _mes_fiches)) AND _peut_retirer_fiche(id)));
alter policy i_personnes on public.personnes with check (((SELECT est_gouvernement() AS est_gouvernement) AND (profil_id IS NULL) AND (cree_par = (SELECT auth.uid() AS uid))));
alter policy i_liens on public.liens with check (_peut_gerer_liens(de_id) AND _peut_gerer_liens(vers_id));
alter policy d_liens on public.liens using (_peut_toucher_lien(de_id, vers_id, type));
alter policy d_foyer_membres on public.foyer_membres using (_peut_gerer_foyer(foyer_id, personne_id));
alter policy w_foyers on public.foyers using (_peut_gerer_foyer(id, NULL::uuid)) with check (_peut_gerer_foyer(id, NULL::uuid));
alter policy u_profils on public.profils using (((id = (SELECT auth.uid() AS uid)) OR _peut_modifier_profil(id)));   -- (style de perf : le cas courant, son propre profil, sans appel par ligne)
drop policy if exists u_profils_secretariat on public.profils;
drop trigger if exists zz_profils_accords on public.profils;
create trigger zz_profils_accords before update on public.profils for each row execute function public._profils_accords_garde();
alter policy photos_depot on storage.objects with check ((bucket_id = 'photos'::text) AND _peut_consentir_pour(_personne_du_chemin(name)));
alter policy photos_maj on storage.objects using ((bucket_id = 'photos'::text) AND _peut_consentir_pour(_personne_du_chemin(name)));
alter policy photos_suppression on storage.objects using ((bucket_id = 'photos'::text) AND _famille_reelle(_personne_du_chemin(name)));

-- droits : outils internes jamais appelables par l'API, sauf les décisions dont les politiques ont besoin (elles ne rendent qu'un
-- vrai/faux sur l'auteur lui-même)
revoke all on function public._a_parent_avec_compte(uuid), public._profils_accords_garde() from public, anon, authenticated;
revoke all on function public._mineur_valeurs(date,integer,boolean), public._est_mineur_fiche(uuid), public._decide_pour_mineur(uuid,uuid),
  public._valideur_mineur(uuid,uuid), public._fusion_sans_greffe(uuid,uuid), public._fusion_permise(uuid,uuid), public._peut_voir_naissance(uuid),
  public._famille_reelle(uuid), public._peut_modifier_identite(uuid), public._peut_consentir_pour(uuid), public._peut_gerer_liens(uuid),
  public._peut_toucher_lien(uuid,uuid,type_lien_personne), public._peut_gerer_foyer(uuid,uuid), public._peut_retirer_fiche(uuid),
  public._peut_modifier_profil(uuid) from public, anon, authenticated;
grant execute on function public._mineur_valeurs(date,integer,boolean), public._est_mineur_fiche(uuid), public._decide_pour_mineur(uuid,uuid),
  public._valideur_mineur(uuid,uuid), public._fusion_sans_greffe(uuid,uuid), public._fusion_permise(uuid,uuid), public._peut_voir_naissance(uuid),
  public._famille_reelle(uuid), public._peut_modifier_identite(uuid), public._peut_consentir_pour(uuid), public._peut_gerer_liens(uuid),
  public._peut_toucher_lien(uuid,uuid,type_lien_personne), public._peut_gerer_foyer(uuid,uuid), public._peut_retirer_fiche(uuid),
  public._peut_modifier_profil(uuid) to service_role;
grant execute on function public._famille_reelle(uuid), public._peut_modifier_identite(uuid), public._peut_consentir_pour(uuid),
  public._peut_gerer_liens(uuid), public._peut_toucher_lien(uuid,uuid,type_lien_personne), public._peut_gerer_foyer(uuid,uuid),
  public._peut_retirer_fiche(uuid), public._peut_modifier_profil(uuid) to authenticated;
-- modifier_personne a été recréée (type rendu) : mêmes droits qu'en production
revoke all on function public.modifier_personne(uuid,jsonb,boolean) from public, anon;
grant execute on function public.modifier_personne(uuid,jsonb,boolean) to authenticated, service_role;

revoke all on function public._appelant(), public._compte_actif(), public._famille_reelle_corps(uuid), public._mes_fiches(),
  public._mon_foyer_fiches(), public._peut_corriger_adultes(), public.corriger_identite_membre(uuid,jsonb,text),
  public._fusion_greffe_soi(uuid,uuid,uuid), public._proches_valeur_vue(text,jsonb,boolean) from public, anon, authenticated;
grant execute on function public._appelant(), public._compte_actif(), public._famille_reelle_corps(uuid), public._mes_fiches(),
  public._mon_foyer_fiches(), public._peut_corriger_adultes(), public.corriger_identite_membre(uuid,jsonb,text),
  public._fusion_greffe_soi(uuid,uuid,uuid), public._proches_valeur_vue(text,jsonb,boolean) to service_role;
-- les politiques en ont besoin (vrai/faux ou liste sur l'auteur lui-même) ; l'acte du secrétariat
grant execute on function public._mes_fiches(), public._mon_foyer_fiches(), public._peut_corriger_adultes(), public._est_mineur_fiche(uuid),
  public.corriger_identite_membre(uuid,jsonb,text) to authenticated;

do $fin$
declare r record; h text;
begin
  for r in select * from (values
      ('public._gere_personne_famille(uuid)', '0f7fbdc5c3af7549dd8001160646f091'),
      ('public._peut_completer(uuid)', 'c1156da20351c4fb3165764999575790'),
      ('public.modifier_personne(uuid,jsonb,boolean)', 'beb8e7a82a936f04b12d7754a5f706e7'),
      ('public._proches_garde()', 'c3f0cea7c63c8aa0203b259ddccfc227'),
      ('public.repondre_desaccord(uuid,text,text)', 'e6aeed0a2cb7124fedd99eccef9423ac'),
      ('public.personnes_controler()', '1f09ab122204fe856f4d958785ec1a8c'),
      ('public._proches_retrait()', 'db05fa7a880e0be80a635da360b9cbfd'),
      ('public.retirer_personne(uuid)', '461317f66a034005e38cb70a8cfbbeba'),
      ('public.definir_photo(uuid,text,boolean)', 'b10949ff9e0dffe24d9217f6ac2aa862'),
      ('public.ajouter_parent(uuid,text,jsonb,text,boolean)', 'deb9dee3ed255fdd4e43c434210f2784'),
      ('public.ajouter_proche(uuid,text,jsonb,uuid)', '32494467cde47bb4a223096ed5f3117e'),
      ('public.relier_personnes(uuid,uuid,type_lien_personne,text)', 'a401613e7282ad9903127345a76f6b17'),
      ('public.modifier_lien(uuid,text)', 'feff3960ff594b44e8ae8f092d4274fb'),
      ('public.proposer_fusion(uuid,uuid)', '4b566f89d8decc29a3b5b41e4732adda'),
      ('public.fusionner_personnes(uuid,uuid)', 'b111e7e4c2c82aaa08d4fa2266ec4cb8'),
      ('public.repondre_fusion(uuid,boolean)', '939c1bee9b0d8750426979221010bc1c'),
      ('public.demander_rattachement(relation_rattachement,text,uuid,uuid,text)', '0342ad4a6d0dc2ac88c78812a23d3346'),
      ('public.fiche_proche(uuid)', '43406c755e6b770b99c2bf9bef11d338'),
      ('public.personne_json(uuid)', '30a6acd2861a6540c1946b441968d697'),
      ('public.noeud_json(uuid,integer)', '77ea11754cc3d27a5f24425ca0fbfb97'),
      ('public.signaler_deces(uuid,date,text)', 'b928137dd6974dd833aeb1f23ace148e'),
      ('public.declarer_deces_membre(uuid,date,integer,boolean)', '81c3a18901326b8ee8899534ccc70200'),
      ('public.changer_parent_rattachement(uuid,uuid,text)', 'bdf56adebdf84e76880ff5a2e6787116'),
      ('public.mes_enfants()', '6c5e1b92f4049a75d294fcf3cb7b3ce0'),
      ('public.c_est_moi(uuid)', '90ba44dd114cc62813604dfa654adedf'),
      ('public.est_secretariat()', 'a01238c1c846925cbe2892a7fa5381f0'),
      ('public._mineur_valeurs(date,integer,boolean)', '48e0aca68bde5cb82dcfa303e1d8b92a'),
      ('public._est_mineur_fiche(uuid)', 'f54ce3f411ef7e0d2e3ac5f2c119f800'),
      ('public._famille_reelle(uuid)', '05c20c2984417fbdcfb3e5eeb85955fa'),
      ('public._decide_pour_mineur(uuid,uuid)', 'c60d1c9c28c29534047061542e3c5572'),
      ('public._valideur_mineur(uuid,uuid)', '5919bb69349a898d43ef097067b5ff6d'),
      ('public._peut_modifier_identite(uuid)', '62267f1674953a8d04808c39f5149990'),
      ('public._peut_consentir_pour(uuid)', 'c511bca49125f409ff7f6246d3b66730'),
      ('public._peut_gerer_liens(uuid)', 'a1476f4765c53a12f9f82c87c6f28d0c'),
      ('public._peut_toucher_lien(uuid,uuid,type_lien_personne)', '96fdf310b5225d7c3e97a9dce374b6c7'),
      ('public._peut_gerer_foyer(uuid,uuid)', '2e6d0810f5a0975860cf42415668d643'),
      ('public._peut_retirer_fiche(uuid)', '88459b9663626b9d2be3d154d1ccfe35'),
      ('public._peut_voir_naissance(uuid)', '377158879a7e320e3030ede3fc2de2c1'),
      ('public._peut_modifier_profil(uuid)', '4a280be17799e5fe4533ef8cbab71974'),
      ('public._fusion_sans_greffe(uuid,uuid)', '50d5c3f43f800096d25196f727ad9ba3'),
      ('public._fusion_permise(uuid,uuid)', '233cfe8f576447e43449e717539baa9a'),
      ('public._a_parent_avec_compte(uuid)', 'a78d263d096196ad219b87a382330824'),
      ('public._profils_accords_garde()', 'fecceaabbad2d508a79c6b213e7cf20e'),
      ('public._appelant()', 'ac9919269f1d3e7fe3fc6120779abda3'),
      ('public._compte_actif()', '19a5e381318440396a29b00a6a19c5fb'),
      ('public._famille_reelle_corps(uuid)', '0ba2377b5946aa26622b12c4b3109b17'),
      ('public._mes_fiches()', 'e59f95261d583a998d00bece515b39e0'),
      ('public._mon_foyer_fiches()', '22adf569a031797c6792801493b173cb'),
      ('public.corriger_identite_membre(uuid,jsonb,text)', '5fb9572e013e6ea56c7f1f1c3eb7ab6e'),
      ('public._peut_corriger_adultes()', '947330550607ed13ed421ca2ea79a719'),
      ('public._fusion_greffe_soi(uuid,uuid,uuid)', '85c52badcb0bb3075a43adc3b5a6efac'),
      ('public._proches_valeur_vue(text,jsonb,boolean)', '41e984a477123d6cd523896863a17749')
    ) v(sig, attendu) loop
    continue when r.attendu = 'a_calculer';
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.attendu then raise exception 'fix_proche_6c : % écrite avec le md5 % (attendu %) : annulé.', r.sig, h, r.attendu; end if;
  end loop;
  for r in select * from (values
      ('public.personnes', 'u_personnes', '8dffff2f4fa33df1fb622981dace1b10'),
      ('public.personnes', 'd_personnes', 'cb8de26999f3ba523834394dc46aefc0'),
      ('public.personnes', 'i_personnes', '1768d1999eee503be8c323ba930ce7a9'),
      ('public.personnes', 'r_personnes', '0571a0cb3516ae9143c694f643d186be'),
      ('public.liens', 'i_liens', '47ecd2751b779ee6a31658d8db37a010'),
      ('public.liens', 'd_liens', 'cecedce4c92f47ce4d120b7ada9171cc'),
      ('public.foyer_membres', 'd_foyer_membres', 'ee0ac6d24a80b04e0ca8cc1bcffacf53'),
      ('public.foyers', 'w_foyers', 'b23266712ac1086812a1294ecec168da'),
      ('public.profils', 'u_profils', 'a371dac8fa97fe4b9e65a56feba756f1'),
      ('public.profils', 'u_profils_secretariat', 'absente'),
      ('storage.objects', 'photos_depot', 'e010d3d66eda4a92f502e45dd47019f3'),
      ('storage.objects', 'photos_maj', '2c77a48d83797c283b43ce4d3174d0ff'),
      ('storage.objects', 'photos_suppression', 'cd1bba79446b22f8fdd851fe2082045c')
    ) v(tbl, pol, attendu) loop
    continue when r.attendu = 'a_calculer';
    select md5(p.polcmd::text || '|' || p.polroles::regrole[]::text || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) into h from pg_policy p where p.polrelid = r.tbl::regclass and p.polname = r.pol;
    if coalesce(h, 'absente') <> r.attendu then raise exception 'fix_proche_6c : politique %.% (%) : annulé.', r.tbl, r.pol, coalesce(h, 'absente'); end if;
  end loop;
  if md5((select prosrc from pg_proc where oid = 'public._famille_reelle_corps(uuid)'::regprocedure)) not like '322cf4d2%' then
    raise exception 'fix_proche_6c : le corps de la règle n''est plus celui de fix_proche_6b : annulé.';
  end if;
  if has_function_privilege('anon', 'public._famille_reelle(uuid)', 'execute') or has_function_privilege('authenticated', 'public._famille_reelle_corps(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._fusion_sans_greffe(uuid,uuid)', 'execute') or has_function_privilege('authenticated', 'public._appelant()', 'execute')
     or has_function_privilege('anon', 'public.corriger_identite_membre(uuid,jsonb,text)', 'execute') or has_function_privilege('anon', 'public.modifier_personne(uuid,jsonb,boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.modifier_personne(uuid,jsonb,boolean)', 'execute') then
    raise exception 'fix_proche_6c : droits inattendus : annulé.';
  end if;
  raise notice 'fix_proche_6c : appliqué (règle unique d''accès : la famille réelle décide, en ensemble pour les lectures ; compte actif ; acte du secrétariat).';
end $fin$;

commit;
