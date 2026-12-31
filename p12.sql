-- =====================================================================================================================
--  fromager_apres_fp6c.sql (v2) : fromager.sql (6a5fe1bd) REBASÉ sur fix_proche_6c ; v2 : B-1 de VERIF-ETAPE5 (lien « cousin »). À appliquer À LA PLACE de fromager.sql quand
--  fix_proche_6c est en production. Seules différences avec fromager.sql : les gardes md5 de ajouter_proche, ajouter_parent et
--  definir_photo attendent les versions de fix_proche_6c ; ces trois fonctions appellent les décisions centrales (_peut_gerer_liens,
--  _famille_reelle, _peut_consentir_pour) au lieu de gere_personne. fromager.sql lui-même est refusé par sa garde après 6b.
--  Retour : fromager_apres_fp6c.retour_arriere.sql (remet les versions de fix_proche_6c, jamais celles d'avant).
-- =====================================================================================================================
-- =====================================================================================================================
--  DIÉMÉ KUNDA : fromager.sql — vague 5 (P17, P27, P13) : le fromager dit la vraie filiation. Après fix_proche_5.
--  Idempotent, begin/commit, gardes md5. Retour : fromager.retour_arriere.sql. Tests : fromager_tests.sql (+ fix_proche_*_tests).
--  1. arbre, enfants_du_conjoint : l'enfant d'une COÉPOUSE (son autre parent est en union avec mon conjoint) n'est plus relié à moi
--     (« lien virtuel ») ; enfants_du_conjoint dit « coepouse » et « autre_parent_prenom » (« Enfant de Famara et Diarra »).
--     L'enfant de mon conjoint né d'une union passée (séparés, divorcés) reste « notre enfant » (décision du 28/12).
--  2. Parent sans sexe (« Je préfère ne pas répondre ») : ajouter_proche / ajouter_parent refusent un 3e parent avec un message clair
--     (« Deux parents sont déjà reliés à vous dans le fromager : Famara et Sira… ») ; ajouter_frere_soeur trouve les parents sans sexe.
--  3. ma_fiche_famille : fratrie « par » (parents en commun) → « Demi-sœur (par Famara) ».
--  4. Rattachement : mes_rattachements dit qui c'est (« deja » : la fiche déjà dans mon fromager, « enfants_communs », « sexe ») ;
--     _notif_rattachement accorde (« Elle dit que vous êtes son conjoint ») ; _proches_fusion : une seule notification par
--     confirmation (plus de « Votre fiche est reliée » en double) et les enfants avec compte sont prévenus (« Votre mère … a rejoint la maison »).
--  5. Nouvelles fonctions : ecrire_a_personne (« Écrire » depuis une fiche, règles de la messagerie) ; sexes_a_completer / preciser_sexe
--     (Homme ou Femme, demandé une fois, jamais remplacé) ; déclencheur zz_proches_majorite_avis (naissance qui fait passer les 18 ans :
--     historique avant → après, avis au secrétariat et à l'autre parent) ; « Mes racines » : table racines (RLS, sans accès direct),
--     racines_lire / racines_enregistrer / racines_effacer, stats_pays_famille (bureau, agrégé, rien sous 5) ; l'ancienne réponse
--     « origine » (Joola / Autre) est sauvegardée (racines_origine_migree), recopiée en note, puis effacée (0 fiche le 30/12).
--  6. Suite (vague 5, P02/P07) : definir_photo (l'accord d'UN parent suffit, texte juste) ; ajouter_proche : liens grand_parent, oncle_tante,
--     cousin (rien n'est écrit sur la fiche d'un parent qui a son compte) et « qui voit » choisi à l'ajout (foyer = ma famille, membres =
--     registre, avec accord ; un mineur reste toujours dans sa famille) ; arbre : les cousins avec « Oncles et tantes ».
--  7. Vérification de 7eb8c49 : B1 preciser_sexe sans NULL ; B2 « Mes racines » protégées du bureau (_gere_personne_famille) ; B3 fratrie
--     sans les liens alliance/conjoint ; S1 demi-frère jamais deviné ; S3 statistiques : seulement les racines saisies par la personne,
--     arrondies à 5 ; S4 mineur : jamais « les membres » ; S5 alertes de majorité jamais regroupées ; M1 retour sans perte (racines
--     gardées) ; M2 pays en liste fermée ; M6 « déjà dans votre fromager » aussi strict que la réunion ; M8 accords.
--  8. Corrections du 30/12 (soir) : B2 les racines d'un MINEUR sans compte ne sont tenues que par son parent (naissance, adoption,
--     tutelle) ; B3 la fratrie ne se calcule que par les parents de naissance ou d'adoption (tuteur, enfant confié, alliance : jamais).
-- =====================================================================================================================
begin;
do $$
declare r record; h text;
begin
  -- md5 acceptés : version de la copie (intégration du 30/12, après fix_proche_5) et version de ce lot (rejeu)
  for r in select * from (values
      ('public.arbre(uuid,integer,boolean)', array['abd522dbc250faa072676f8685438cdc', '2338725fa7aca5631064b8ab33f571f5']),
      ('public.enfants_du_conjoint()', array['23c00a5a8b203f2d4a6a7c4565c507eb', 'ad1ee8dea01b51ce5b06410b2cbd43fe']),
      ('public.ma_fiche_famille()', array['a71576755a1fce6f7f68714416f28f1d', '752d92782c8253ac34b9f28bc36a1824']),
      ('public.ajouter_proche(uuid,text,jsonb,uuid)', array['32494467cde47bb4a223096ed5f3117e', '4f18d4901485b8bc38bb4aa4a6c39cac']),
      ('public.ajouter_parent(uuid,text,jsonb,text,boolean)', array['deb9dee3ed255fdd4e43c434210f2784', '60af3f16acb253f36723d94af7beb514']),
      ('public.ajouter_frere_soeur(jsonb,boolean,boolean,boolean)', array['c82acd2e5eec3005b16310d676d449dd', '6df23f9adf66c4b8345e9645a5c275c3']),
      ('public._notif_rattachement()', array['68d8efd02b3c1e8fc5a19f482653e3fc', 'e38a33500ead5c1d3b4d7d8cf5ccb3cc']),
      ('public._proches_fusion()', array['87eca9210ba1306bd42c720c893dcd14', '123e4afa63649cb7c0c5daaee7ffdf23']),
      ('public.mes_rattachements()', array['6727e1863a38f243d3f7aa685fb183a0', 'f8361c33205010c2b6938b03277d9871']),
      ('public.definir_photo(uuid,text,boolean)', array['b10949ff9e0dffe24d9217f6ac2aa862', '77edc570818f2e2569a167f7da501e8a'])
    ) v(sig, acceptes) loop
    if to_regprocedure(r.sig) is null then raise exception 'fromager : % introuvable. Relire.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if not (h = any (r.acceptes)) then raise exception 'fromager : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h; end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- public.arbre(uuid,integer,boolean)
CREATE OR REPLACE FUNCTION public.arbre(p_personne uuid DEFAULT NULL::uuid, p_generations integer DEFAULT 3, p_collateraux boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    -- fromager (vague 5, P02/P07) : avec « Oncles et tantes », leurs enfants (mes cousins) ; niveau_personne garde les règles (mineurs…)
    cous as (select l.vers_id id, c.g - 1 g from coll c join liens l on l.de_id = c.id and l.type = 'parent' and l.qualite is distinct from 'alliance'
              where p_collateraux and c.g = 1),
    tous as (select id, g from asc_ union select id, g from desc_ union select id, g from coll union select id, g from autres union select id, g from cous
             union select id, g from asc_c union select id, g from coll_c union select id, g from enf_c),
    conj as (select case when l.de_id = t.id then l.vers_id else l.de_id end id, t.g
               from liens l join tous t on t.id in (l.de_id, l.vers_id) where l.type = 'conjoint'),
    noeuds as (select distinct on (id) id, g from (select * from tous union all select * from conj) x
                order by id, abs(g), g),
    -- lien virtuel : l'enfant de mon conjoint qui n'est pas le mien est relié à moi (qualité « conjoint »)
    -- fromager (vague 5, P17-1) : pas de lien virtuel vers l'enfant d'une COÉPOUSE (ou d'un coépoux) : son autre parent de naissance
    -- est lui aussi en union (mariage, union) avec mon conjoint. Il n'est pas mon enfant : il reste rattaché à ses vrais parents.
    virtuels as (select racine de, e.id vers from enf_c e
                  where e.id <> racine and not exists(select 1 from liens m where m.de_id = racine and m.vers_id = e.id and m.type = 'parent')
                    and not exists(select 1 from liens a join conj_r c on c.id <> a.de_id
                                     join liens u on u.type = 'conjoint' and coalesce(u.qualite, 'mariage') in ('mariage','union')
                                                 and ((u.de_id = c.id and u.vers_id = a.de_id) or (u.vers_id = c.id and u.de_id = a.de_id))
                                    where a.vers_id = e.id and a.type = 'parent' and coalesce(a.qualite, 'naissance') = 'naissance'
                                      and a.de_id <> racine
                                      and exists(select 1 from liens b where b.de_id = c.id and b.vers_id = e.id and b.type = 'parent')))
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
end $function$;

-- ---------------------------------------------------------------- public.enfants_du_conjoint()
CREATE OR REPLACE FUNCTION public.enfants_du_conjoint()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare moi uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  moi := ma_personne();
  if moi is null then return '[]'::jsonb; end if;
  -- fromager (vague 5, P17-1) : l'enfant d'une coépouse (son autre parent est en union avec mon conjoint) n'est pas « notre enfant » :
  -- « coepouse » et « autre_parent_prenom » permettent d'écrire « Enfant de Famara et Diarra ».
  return coalesce((select jsonb_agg(noeud_json(e.id, -1) || jsonb_build_object('du_conjoint', true, 'parent_id', e.parent_id,
             'parent_prenom', initcap(lower((select prenom from personnes where id = e.parent_id))),
             'autre_parent_prenom', (select initcap(lower(x.prenom)) from liens a join personnes x on x.id = a.de_id
                                      where a.vers_id = e.id and a.type = 'parent' and coalesce(a.qualite, 'naissance') = 'naissance'
                                        and a.de_id <> e.parent_id and niveau_personne(x.id) <> 'masque' limit 1),
             'coepouse', exists(select 1 from liens a join liens u on u.type = 'conjoint' and coalesce(u.qualite, 'mariage') in ('mariage','union')
                                           and ((u.de_id = e.parent_id and u.vers_id = a.de_id) or (u.vers_id = e.parent_id and u.de_id = a.de_id))
                                 where a.vers_id = e.id and a.type = 'parent' and coalesce(a.qualite, 'naissance') = 'naissance'
                                   and a.de_id <> e.parent_id and a.de_id <> moi))
             order by e.annee nulls last)
    from (select distinct on (l2.vers_id) l2.vers_id id, c.cid parent_id, y.annee_naissance annee
            from (select case when l.de_id = moi then l.vers_id else l.de_id end cid from liens l
                   where l.type = 'conjoint' and moi in (l.de_id, l.vers_id) and coalesce(l.qualite, 'mariage') in ('mariage','union')) c
            join liens l2 on l2.de_id = c.cid and l2.type = 'parent' and l2.qualite is distinct from 'alliance'
            join personnes y on y.id = l2.vers_id
           where l2.vers_id <> moi
             and not exists(select 1 from liens m where m.de_id = moi and m.vers_id = l2.vers_id and m.type = 'parent')) e
   where niveau_personne(e.id) <> 'masque'), '[]'::jsonb);
end $function$;

-- ---------------------------------------------------------------- public.ma_fiche_famille()
CREATE OR REPLACE FUNCTION public.ma_fiche_famille()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare moi uuid; f uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  moi := _ma_personne_assuree();
  select foyer_id into f from foyer_membres where personne_id = moi order by (role in ('responsable','conjoint')) desc limit 1;
  return jsonb_build_object(
    'moi', personne_json(moi),
    'parents', coalesce((select jsonb_agg(noeud_json(l.de_id, 1) || jsonb_build_object('qualite', l.qualite) order by x.sexe desc)
                 from liens l join personnes x on x.id = l.de_id where l.vers_id = moi and l.type = 'parent'), '[]'::jsonb),
    'grands_parents', coalesce((select jsonb_agg(noeud_json(g.de_id, 2) || jsonb_build_object('enfant_id', l.de_id))
                 from liens l join liens g on g.vers_id = l.de_id and g.type = 'parent'
                where l.vers_id = moi and l.type = 'parent'), '[]'::jsonb),
    'conjoints', coalesce((select jsonb_agg(noeud_json(case when l.de_id = moi then l.vers_id else l.de_id end, 0)
                                            || jsonb_build_object('lien_id', l.id, 'qualite', l.qualite))
                 from liens l where l.type = 'conjoint' and moi in (l.de_id, l.vers_id)), '[]'::jsonb),
    'enfants', coalesce((select jsonb_agg(noeud_json(l.vers_id, -1) || jsonb_build_object('qualite', l.qualite)
                                          order by x.annee_naissance nulls last, x.date_naissance)
                 from liens l join personnes x on x.id = l.vers_id where l.de_id = moi and l.type = 'parent'), '[]'::jsonb),
    -- fromager (vague 5, P17-4) : « par » = le ou les parents en commun (« Demi-sœur (par Famara) »)
    'fratrie', coalesce((select jsonb_agg(noeud_json(s.id, 0) || jsonb_build_object('demi', s.communs < s.mes_parents, 'par', s.par)
                                          order by s.annee nulls last)
                 from (select l2.vers_id id, count(*) communs, max(y.annee_naissance) annee,
                              string_agg(distinct initcap(lower(pp.prenom)), ' et ') filter (where niveau_personne(pp.id) <> 'masque') par,
                              (select count(*) from liens where vers_id = moi and type = 'parent' and coalesce(qualite, 'naissance') in ('naissance','adoption')) mes_parents
                         from liens l1 join liens l2 on l2.de_id = l1.de_id and l2.type = 'parent' and l2.vers_id <> moi and coalesce(l2.qualite, 'naissance') in ('naissance','adoption')
                         join personnes y on y.id = l2.vers_id
                         join personnes pp on pp.id = l1.de_id
                        where l1.vers_id = moi and l1.type = 'parent' and coalesce(l1.qualite, 'naissance') in ('naissance','adoption') group by l2.vers_id) s), '[]'::jsonb),
    'foyer', case when f is null then null else jsonb_build_object('id', f,
               'membres', (select jsonb_agg(jsonb_build_object('role', fm.role) || noeud_json(fm.personne_id, 0)
                                            order by fm.role, x.annee_naissance)
                             from foyer_membres fm join personnes x on x.id = fm.personne_id where fm.foyer_id = f)) end,
    'rattachements', mes_rattachements());
end $function$;

-- ---------------------------------------------------------------- public.ajouter_proche(uuid,text,jsonb,uuid)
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
  if depuis <> moi and not (_peut_completer(depuis) or (x.profil_id is not null and est_mineur(x.profil_id) and _peut_gerer_liens(depuis))) then   -- fix_proche_6b (S5)
    if x.profil_id is not null then
      raise exception '% a son compte : c’est à lui d’ajouter sa famille. Vous pouvez lui envoyer une demande de rattachement.', coalesce(_proches_prenom(x.profil_id), 'Cette personne');
    end if;
    raise exception 'Vous ajoutez des proches autour de vous, ou autour d’une fiche de votre famille proche.';
  end if;
  if p_lien not in ('pere','mere','enfant','conjoint','frere_soeur','demi_frere_soeur','grand_parent','oncle_tante','cousin') then raise exception 'Lien inconnu.'; end if;
  q := nullif(p_donnees->>'qualite', '');
  d := _proches_donnees(p_donnees - 'qualite' - 'visibilite', array['prenom','nom','sexe','date_naissance','annee_naissance','village_id',
                                                     'decede','annee_deces','date_deces','mineur_declare']);
  if coalesce(btrim(d->>'prenom'), '') = '' then raise exception 'Il nous manque le prénom.'; end if;
  dec := coalesce((d->>'decede')::boolean, false) or nullif(d->>'annee_deces', '') is not null or nullif(d->>'date_deces', '') is not null;
  sx := case p_lien when 'pere' then 'M' when 'mere' then 'F' else nullif(d->>'sexe', '') end;
  -- Sans date ni année, on demande si la personne a moins de 18 ans (sauf un parent, forcément majeur, ou un défunt)
  if not dec and p_lien not in ('pere','mere','grand_parent') and nullif(d->>'date_naissance', '') is null and nullif(d->>'annee_naissance', '') is null
     and nullif(d->>'mineur_declare', '') is null then
    raise exception 'Dites-nous si cette personne a moins de 18 ans : sans date de naissance, c’est ce qui protège les mineurs.';
  end if;
  -- Contrôles du lien, avant toute écriture
  if p_lien in ('pere','mere') then
    -- fromager (vague 5, P17-2/P17-3) : deux parents de naissance déjà reliés (même sans sexe renseigné) : message clair, avant le contrôle brut
    if coalesce(null::text, 'naissance') = 'naissance' and (select count(*) from liens l where l.vers_id = depuis and l.type = 'parent'
          and coalesce(l.qualite, 'naissance') = 'naissance') >= 2 then
      raise exception '%', 'Deux parents sont déjà reliés à ' || case when depuis = _ma_personne_assuree() then 'vous' else coalesce(initcap(lower((select prenom from personnes where id = depuis))), 'cette personne') end
        || ' dans le fromager : ' || coalesce((select string_agg(coalesce(initcap(lower(pp.prenom)), 'fiche privée'), ' et ') from liens l join personnes pp on pp.id = l.de_id
                                       where l.vers_id = depuis and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance'), '')
        || '. Si l’un d’eux n’est pas le bon, ouvrez sa fiche pour le corriger.';
    end if;
end if;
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
  -- fromager (vague 5, P02/P07) : grand-parent (parent d'un de mes parents), oncle ou tante (enfant de mes grands-parents),
  -- cousin ou cousine (enfant d'un oncle ou d'une tante). p_avec = le parent, le parent, l'oncle ou la tante.
  elsif p_lien = 'grand_parent' then
    if p_avec is null or not exists(select 1 from liens where de_id = p_avec and vers_id = depuis and type = 'parent') then
      raise exception 'Choisissez de quel parent c’est le père ou la mère.';
    end if;
    if (select count(*) from liens where vers_id = p_avec and type = 'parent' and coalesce(qualite, 'naissance') = 'naissance') >= 2 then
      raise exception '% a déjà ses deux parents dans le fromager : complétez leur fiche.', coalesce(initcap(lower((select prenom from personnes where id = p_avec))), 'Ce parent');
    end if;
    -- un parent qui a son compte tient lui-même ses racines (même depuis ma propre fiche)
    if exists(select 1 from personnes y where y.id = p_avec and y.profil_id is not null and y.profil_id <> auth.uid()) and not _peut_gerer_liens(p_avec) then
      raise exception 'Ce parent a son compte : c’est à lui ou à elle d’ajouter ses parents, depuis son espace (« Ma famille » › « Ajouter un proche »).';
    end if;
  elsif p_lien = 'oncle_tante' then
    if p_avec is null or not exists(select 1 from liens where de_id = p_avec and vers_id = depuis and type = 'parent') then
      raise exception 'Choisissez de quel côté : le frère ou la sœur de votre père, ou de votre mère.';
    end if;
    parents := array(select l.de_id from liens l where l.vers_id = p_avec and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance');
    if cardinality(parents) = 0 then
      raise exception 'Ajoutez d’abord les parents de % (vos grands-parents, le prénom suffit) : un oncle ou une tante se rattache à eux.',
        coalesce(initcap(lower((select prenom from personnes where id = p_avec))), 'ce parent');
    end if;
  elsif p_lien = 'cousin' then
    if p_avec is null or not exists(select 1 from liens g
         join liens pp on pp.de_id = g.de_id and pp.type = 'parent' and coalesce(pp.qualite, 'naissance') = 'naissance' and pp.vers_id <> p_avec
         join liens m on m.de_id = pp.vers_id and m.vers_id = depuis and m.type = 'parent'
        where g.vers_id = p_avec and g.type = 'parent' and coalesce(g.qualite, 'naissance') = 'naissance') then
      raise exception 'Choisissez l’oncle ou la tante dont c’est l’enfant (ajoutez-le d’abord s’il n’est pas dans le fromager).';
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
        where y.id in (select p_avec where p_lien in ('enfant', 'demi_frere_soeur', 'grand_parent', 'cousin')
                       union all select unnest(parents) where p_lien in ('frere_soeur', 'oncle_tante'))
          and y.profil_id is not null and y.profil_id <> auth.uid() and not _peut_gerer_liens(y.id)) then
    raise exception '%', case
      when p_lien = 'grand_parent' then
        'Ce parent a son compte : c’est à lui ou à elle d’ajouter ses parents, depuis son espace (« Ma famille » › « Ajouter un proche »).'
      when p_lien in ('oncle_tante', 'cousin') then
        'Ce membre a son compte : c’est à lui ou à elle d’ajouter cette personne à sa famille, depuis son espace. Vous pouvez aussi lui envoyer une demande de rattachement.'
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

  -- fromager_apres_fp6c v2 (B-1 de VERIF-ETAPE5) : un lien écrit sur une fiche TIERCE (l'oncle ou la tante d'un cousin, l'autre parent,
  -- le parent commun, les parents d'un oncle…) : jamais sur la fiche d'un mineur dont on n'est pas la famille réelle, d'où que l'on parte ;
  -- pour un cousin, toujours la famille réelle de son parent (l'oncle ou la tante)
  if exists(select 1 from personnes y
             where y.id in (select p_avec where p_lien in ('enfant', 'demi_frere_soeur', 'grand_parent', 'cousin')
                            union all select unnest(parents) where p_lien in ('frere_soeur', 'oncle_tante'))
               and not _peut_gerer_liens(y.id) and (p_lien = 'cousin' or _est_mineur_fiche(y.id))) then
    raise exception 'Ce lien toucherait la fiche d’une personne dont vous n’êtes pas la famille proche : c’est à sa famille de l’ajouter. Vous pouvez lui envoyer une demande de rattachement.';
  end if;
  -- cousin : des années cohérentes (l'enfant naît au moins 12 ans après son parent)
  if p_lien = 'cousin' and exists(select 1 from personnes y where y.id = p_avec
        and coalesce(extract(year from y.date_naissance)::int, y.annee_naissance) is not null
        and coalesce(extract(year from nullif(d->>'date_naissance', '')::date)::int, nullif(d->>'annee_naissance', '')::int)
            < coalesce(extract(year from y.date_naissance)::int, y.annee_naissance) + 12) then
    raise exception 'Les années ne vont pas : un enfant naît au moins 12 ans après son parent. Vérifiez l’année.';
  end if;
  -- fix_proche_6c (B1, B2) : autour d'une autre fiche, seulement sa famille réelle (contrôle juste avant l'écriture)
  if depuis <> moi and not _peut_gerer_liens(depuis) then
    raise exception 'Vous ajoutez des proches autour de vous, ou autour d’une fiche de votre famille proche. Pour une autre fiche, proposez la correction à sa famille (« Compléter »).';
  end if;
  insert into personnes (prenom, nom, sexe, date_naissance, annee_naissance, village_id, decede, date_deces, annee_deces,
                         mineur_declare, visibilite, cree_par, visibilite_consentie_le)
  values (btrim(d->>'prenom'), nullif(btrim(coalesce(d->>'nom', '')), ''), sx,
          nullif(d->>'date_naissance', '')::date, nullif(d->>'annee_naissance', '')::int, nullif(d->>'village_id', '')::int,
          dec, nullif(d->>'date_deces', '')::date, nullif(d->>'annee_deces', '')::int,
          case when p_lien in ('pere','mere','grand_parent') then false else nullif(d->>'mineur_declare', '')::boolean end,
          -- un défunt est montré au registre de la famille par défaut (règle existante), un vivant reste dans sa famille
          -- fromager (vague 5, P02/P07) : « qui voit » choisi à l'ajout ; « foyer » = ma famille (foyer et famille proche, dans le fromager),
          -- « membres » = le registre de la famille (tous les membres). Un mineur reste toujours dans sa famille.
          case when p_donnees->>'visibilite' = 'foyer' then 'foyer'::visibilite_personne
               when p_donnees->>'visibilite' = 'membres' and (dec or not (
                      coalesce(nullif(d->>'date_naissance', '')::date > current_date - interval '18 years', false)
                   or coalesce(nullif(d->>'annee_naissance', '')::int >= extract(year from current_date)::int - 18, false)
                   or (nullif(d->>'date_naissance', '') is null and nullif(d->>'annee_naissance', '') is null and coalesce(nullif(d->>'mineur_declare', '')::boolean, false))))
                 then 'membres'::visibilite_personne
               when dec then 'membres'::visibilite_personne else 'foyer'::visibilite_personne end,
          auth.uid(),
          -- « Tous les membres » choisi à l'ajout : la personne qui ajoute confirme l'accord de la personne (case à cocher de l'écran)
          case when not dec and p_donnees->>'visibilite' = 'membres' then now() end)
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
  elsif p_lien in ('frere_soeur', 'oncle_tante') then
    insert into liens (de_id, vers_id, type, qualite) select u, p, 'parent', 'naissance' from unnest(parents) u;
  elsif p_lien = 'grand_parent' then
    insert into liens (de_id, vers_id, type, qualite) values (p, p_avec, 'parent', 'naissance');
  else
    insert into liens (de_id, vers_id, type, qualite) values (p_avec, p, 'parent', 'naissance');
  end if;
  return p;
end $function$;

-- ---------------------------------------------------------------- public.ajouter_parent(uuid,text,jsonb,text,boolean)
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
  if not _peut_gerer_liens(cible) then raise exception 'Vous ne pouvez pas modifier cette fiche.'; end if;   -- fix_proche_6b (B2)
  if p_sexe not in ('F','M') then raise exception 'Indiquez père (M) ou mère (F).'; end if;
  -- fromager (vague 5, P17-2/P17-3) : deux parents de naissance déjà reliés (même sans sexe renseigné) : message clair, avant le contrôle brut
  if coalesce(p_qualite, 'naissance') = 'naissance' and (select count(*) from liens l where l.vers_id = cible and l.type = 'parent'
        and coalesce(l.qualite, 'naissance') = 'naissance') >= 2 then
    raise exception '%', 'Deux parents sont déjà reliés à ' || case when cible = _ma_personne_assuree() then 'vous' else coalesce(initcap(lower((select prenom from personnes where id = cible))), 'cette personne') end
      || ' dans le fromager : ' || coalesce((select string_agg(coalesce(initcap(lower(pp.prenom)), 'fiche privée'), ' et ') from liens l join personnes pp on pp.id = l.de_id
                                     where l.vers_id = cible and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance'), '')
      || '. Si l’un d’eux n’est pas le bon, ouvrez sa fiche pour le corriger.';
  end if;
  if coalesce(p_qualite, 'naissance') = 'naissance' and exists(
       select 1 from liens l join personnes x on x.id = l.de_id
        where l.vers_id = cible and l.type = 'parent' and coalesce(l.qualite, 'naissance') = 'naissance' and x.sexe = p_sexe) then
    raise exception 'Ce parent est déjà renseigné : modifiez sa fiche.';
  end if;
  p := _creer_personne(p_donnees, p_sexe);
  insert into liens (de_id, vers_id, type, qualite) values (p, cible, 'parent', coalesce(p_qualite, 'naissance'));
  return p;
end $function$;

-- ---------------------------------------------------------------- public.ajouter_frere_soeur(jsonb,boolean,boolean,boolean)
CREATE OR REPLACE FUNCTION public.ajouter_frere_soeur(p_donnees jsonb, p_meme_pere boolean DEFAULT true, p_meme_mere boolean DEFAULT true, p_mineur_declare boolean DEFAULT NULL::boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare moi uuid; pere uuid; mere uuid; p uuid;
begin
  perform _exiger_membre_adulte();
  if p_mineur_declare is not null then p_donnees := coalesce(p_donnees, '{}'::jsonb) || jsonb_build_object('mineur_declare', p_mineur_declare); end if;
  moi := _ma_personne_assuree();
  select l.de_id into pere from liens l join personnes x on x.id = l.de_id
   where l.vers_id = moi and l.type = 'parent' and x.sexe = 'M' order by coalesce(l.qualite,'naissance') = 'naissance' desc limit 1;
  select l.de_id into mere from liens l join personnes x on x.id = l.de_id
   where l.vers_id = moi and l.type = 'parent' and x.sexe = 'F' order by coalesce(l.qualite,'naissance') = 'naissance' desc limit 1;
  -- fromager (vague 5, P17-2) : un parent sans sexe renseigné compte. Frère ou sœur (« même père » ET « même mère ») : rattaché
  -- à tous mes parents de naissance. Demi-frère (un seul des deux) : jamais deviné (vérification S1) : on demande le parent en commun.
  if ((p_meme_pere and pere is null) or (p_meme_mere and mere is null))
     and exists(select 1 from liens l join personnes x on x.id = l.de_id where l.vers_id = moi and l.type = 'parent'
                  and x.sexe is null and coalesce(l.qualite, 'naissance') = 'naissance') then
    if not (p_meme_pere and p_meme_mere) then
      raise exception 'Un de vos parents n’a pas encore « homme » ou « femme » sur sa fiche : ajoutez ce demi-frère ou cette demi-sœur par « Ajouter un proche » › « Un demi-frère ou une demi-sœur », en touchant le parent en commun.';
    end if;
    for p in select l.de_id from liens l join personnes x on x.id = l.de_id
              where l.vers_id = moi and l.type = 'parent' and x.sexe is null and coalesce(l.qualite, 'naissance') = 'naissance'
              order by l.de_id loop
      if pere is null then pere := p; elsif mere is null and p is distinct from pere then mere := p; end if;
    end loop;
    p := null;
  end if;
  if (p_meme_pere and pere is null) or (p_meme_mere and mere is null) or not (p_meme_pere or p_meme_mere) then
    raise exception 'Renseignez d''abord votre père ou votre mère : la fratrie se rattache à eux.';
  end if;
  p := _creer_personne(p_donnees, nullif(p_donnees->>'sexe', ''));
  if p_meme_pere then insert into liens (de_id, vers_id, type, qualite) values (pere, p, 'parent', 'naissance'); end if;
  if p_meme_mere then insert into liens (de_id, vers_id, type, qualite) values (mere, p, 'parent', 'naissance'); end if;
  return p;
end $function$;

-- ---------------------------------------------------------------- public._notif_rattachement()
CREATE OR REPLACE FUNCTION public._notif_rattachement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rel text; sc text; sd text;
begin
  begin
    -- fromager (vague 5, P27) : accords au sexe connu (« Elle dit que vous êtes son conjoint »), plus de « Il ou elle »
    sc := (select sexe from personnes where profil_id = new.cible_id limit 1);
    sd := (select sexe from personnes where profil_id = new.demandeur_id limit 1);
    rel := case new.relation::text
             when 'parent' then case sc when 'M' then 'son père' when 'F' then 'sa mère' else 'son parent' end
             when 'enfant' then case sc when 'M' then 'son fils' when 'F' then 'sa fille' else 'son enfant' end
             when 'conjoint' then case sc when 'F' then 'sa conjointe' else 'son conjoint' end
             else case sc when 'M' then 'son frère' when 'F' then 'sa sœur' else 'son frère ou sa sœur' end end;
    if tg_op = 'INSERT' and new.statut = 'en_attente' then
      perform notifier(array[new.cible_id], 'famille.rattachement', nom_affiche(new.demandeur_id) || ' attend votre confirmation',
        case sd when 'F' then 'Elle' when 'M' then 'Il' else coalesce(_proches_prenom(new.demandeur_id), 'Ce membre') end
        || ' dit que vous êtes ' || rel || '. Confirmez ou refusez sur votre accueil.', '/espace#famille',
        'ratt:' || new.id, 1::smallint);
    elsif tg_op = 'UPDATE' and old.statut = 'en_attente' and new.statut in ('acceptee', 'refusee') then
      perform notifier(array[new.demandeur_id], 'famille.rattachement_reponse',
        case when new.statut = 'acceptee' then nom_affiche(new.cible_id) || ' a confirmé le lien' else 'Votre demande de lien n’a pas été confirmée' end,   -- fix_proche_3 : pas de nom sans accord
        case when new.statut = 'acceptee' then 'Vos fiches sont reliées : c’est bien vous, votre fromager est à jour.' else null end, '/espace#famille',
        'ratt-r:' || new.id, 1::smallint);
    end if;
  exception when others then raise log '_notif_rattachement : %', sqlerrm;
  end;
  return null;
end $function$;

-- ---------------------------------------------------------------- public._proches_fusion()
CREATE OR REPLACE FUNCTION public._proches_fusion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    -- fromager (vague 5, P27-5) : une seule notification par confirmation. Pendant un rattachement confirmé par ce membre,
    -- « … a confirmé le lien » (_notif_rattachement) suffit : pas de « Votre fiche est reliée » en plus.
    if auth.uid() is distinct from g.profil_id and not exists(select 1 from demandes_rattachement r
         where r.demandeur_id = g.profil_id and r.cible_id = auth.uid()
           and (r.statut = 'en_attente' or (r.statut = 'acceptee' and r.repondu_le = now()))) then
      perform notifier(array[g.profil_id], 'famille.reliee_ok', 'Votre fiche est reliée',
        coalesce(_proches_prenom(auth.uid()), 'La famille') || ' a confirmé : c’est bien vous. Votre fromager est à jour.',
        '/espace#famille', 'reliee-ok:' || new.gardee, 1::smallint);
    end if;
    perform notifier(contrib, 'famille.reclamee',
      coalesce(_proches_prenom(g.profil_id), 'Un proche') || ' a retrouvé sa fiche',
      'La fiche que vous aviez complétée est maintenant reliée à son compte : il tient lui-même ses informations. Merci d’avoir fait grandir le fromager.',
      '/espace#famille', 'reclamee:' || new.gardee, 1::smallint);
    -- fromager (vague 5, P27-6) : ses enfants qui ont un compte sont prévenus que leur parent a rejoint la maison
    perform notifier(array(select distinct x.profil_id from liens l join personnes x on x.id = l.vers_id
                            where l.de_id in (new.gardee, new.absorbee) and l.type = 'parent' and x.profil_id is not null and not x.efface
                              and x.profil_id <> g.profil_id and x.profil_id is distinct from auth.uid()),
      'famille.parent_rejoint',
      case g.sexe when 'F' then 'Votre mère ' when 'M' then 'Votre père ' else 'Votre parent ' end
        || coalesce(_proches_prenom(g.profil_id), '') || ' a rejoint la maison',
      'Sa fiche est maintenant reliée à son compte : ' || case g.sexe when 'F' then 'elle' when 'M' then 'il' else 'cette personne' end
        || ' la tient ' || case g.sexe when 'F' then 'elle' when 'M' then 'lui' else 'elle' end || '-même. Vous pouvez lui écrire depuis le répertoire.',
      '/espace#famille', 'parent-rejoint:' || new.gardee, 1::smallint);
  end if;
  return null;
end $function$;

-- ---------------------------------------------------------------- public.mes_rattachements()
CREATE OR REPLACE FUNCTION public.mes_rattachements()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    -- fromager (vague 5, P27-2) : la demande dit qui c'est. « deja » = la fiche, sans compte, que J'AI déjà dans mon fromager pour
    -- cette personne (même prénom, même nom ; reliée à moi) ; « enfants_communs » = ses enfants qui sont aussi les miens ;
    -- « sexe » du demandeur, pour les accords. Rien de plus sur le demandeur tant que la demande n'est pas acceptée.
    'recues', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'de', nom_affiche(d.demandeur_id),
                 'relation', d.relation, 'message', d.message, 'statut', d.statut, 'le', d.created_at,
                 'sexe', (select x.sexe from personnes x where x.profil_id = d.demandeur_id limit 1),
                 'prenom', _proches_prenom(d.demandeur_id),
                 'deja', dj.j, 'enfants_communs', coalesce(dj.enfants, 0)) order by d.created_at desc)
              from demandes_rattachement d
              left join lateral (
                select jsonb_build_object('id', y.id, 'prenom', initcap(lower(y.prenom)), 'ajoutee_le', y.created_at::date) j,
                       (select count(*) from liens e join liens e2 on e2.vers_id = e.vers_id and e2.type = 'parent'
                                and e2.de_id = (select id from personnes where profil_id = auth.uid() limit 1)
                         where e.de_id = y.id and e.type = 'parent')::int enfants
                  from personnes y
                 where d.statut = 'en_attente' and y.profil_id is null and not y.efface
                   and (select id from personnes where profil_id = auth.uid() limit 1) is not null
                   and exists(select 1 from liens l where (select id from personnes where profil_id = auth.uid() limit 1) in (l.de_id, l.vers_id)
                                and y.id in (l.de_id, l.vers_id))
                   and _proches_meme_personne(y, (select pr from profils pr where pr.id = d.demandeur_id), false)
                   -- parent, enfant, frère ou sœur : la réunion réelle exige aussi prénom, nom et année proches (_ressemble) : même règle ici
                   and (d.relation::text = 'conjoint' or (select _ressemble(y, pr.prenom, coalesce(nullif(pr.nom, ''), pr.nom_usage), extract(year from pr.date_naissance)::int)
                                                            from profils pr where pr.id = d.demandeur_id))
                 order by y.created_at limit 1) dj on true
             where d.cible_id = auth.uid()), '[]'::jsonb),
    -- fix_proche_3 : le nom n'est donné qu'une fois la demande acceptée ; les demandes non remises ont la même forme
    'envoyees', coalesce((select jsonb_agg(e.j order by e.le desc) from (
                 select d.created_at as le, jsonb_build_object('id', d.id, 'vers', case when d.statut = 'acceptee' then nom_affiche(d.cible_id) end,
                        'relation', d.relation, 'statut', d.statut, 'le', d.created_at) as j
                   from demandes_rattachement d where d.demandeur_id = auth.uid()
                 union all
                 select n.created_at, jsonb_build_object('id', n.id, 'vers', null, 'relation', n.relation, 'statut', n.statut, 'le', n.created_at)
                   from rattachements_non_remis n where n.demandeur_id = auth.uid()) e), '[]'::jsonb));
$function$;

-- ---------------------------------------------------------------- public.definir_photo(uuid,text,boolean)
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
      -- décision du président (30/12, 15 h 59) : l'accord d'UN parent suffit
      raise exception 'Pour la photo d’un enfant, cochez la case : en tant que parent, vous autorisez cette photo pour la famille.';
    end if;
  end if;
  update personnes set photo_path = p_chemin where id = p_personne;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_chemin is null then 'retirer_photo' else 'definir_photo' end, 'personne', p_personne::text,
          jsonb_build_object('mineur', mineur, 'accord_parent', coalesce(p_accord_parents, false)));
end $function$;

-- ---------------------------------------------------------------- 5. « Écrire » depuis la fiche d'un proche qui a un compte (P17-7)
-- Nouvelle fonction : la fiche ne donne jamais l'identifiant du compte ; on passe par la fiche, vue par qui la regarde.
-- Toutes les règles de la messagerie restent celles d'ouvrir_conversation (carte, charte, mineurs, blocages, limite du jour).
create or replace function public.ecrire_a_personne(p_personne uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Charte non signée'; end if;
  -- la même visibilité que le fromager (arbre, fiche_proche) : une fiche privée ne s'ouvre pas
  if p_personne is null or niveau_personne(p_personne) = 'masque' then raise exception 'Conversation impossible'; end if;
  select profil_id into pr from personnes where id = p_personne and not efface;
  if pr is null then raise exception 'Cette personne n’a pas encore de compte : écrivez-lui par téléphone, ou invitez-la à rejoindre la maison.'; end if;
  return ouvrir_conversation(pr);
end $$;
revoke all on function public.ecrire_a_personne(uuid) from public, anon;
grant execute on function public.ecrire_a_personne(uuid) to authenticated;

-- ---------------------------------------------------------------- 6. Sexe : « Homme » ou « Femme » (décision du président, 30/12)
-- Les fiches sans sexe (ancien « Je préfère ne pas répondre », fiches de proches) : demandé UNE fois, sur l'accueil, à la personne
-- elle-même, et pour une fiche de proche à celle qui l'a créée. On ne remplace jamais un sexe déjà renseigné.
create or replace function public.sexes_a_completer() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare moi uuid;
begin
  if auth.uid() is null or not a_signe_charte() then return jsonb_build_object('moi', false, 'proches', '[]'::jsonb); end if;
  moi := ma_personne();
  return jsonb_build_object(
    'moi', moi is not null and exists(select 1 from personnes where id = moi and sexe is null),
    'proches', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'prenom', initcap(lower(x.prenom)), 'nom', x.nom) order by x.created_at)
       from personnes x where x.cree_par = auth.uid() and x.profil_id is null and not x.efface and x.sexe is null
         and coalesce(btrim(x.prenom), '') <> '' and x.id is distinct from moi), '[]'::jsonb));
end $$;
create or replace function public.preciser_sexe(p_personne uuid, p_sexe text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare x personnes;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  if p_sexe not in ('F','M') then raise exception 'Choisissez « Une femme » ou « Un homme ».'; end if;
  select * into x from personnes where id = p_personne and not efface;
  if x.id is null then raise exception 'Fiche introuvable.'; end if;
  -- vérification B1 : contrôle sans NULL (une fiche sans compte n'est réglée que par ceux qui la tiennent : créateur, parent, foyer)
  if not (x.profil_id is not distinct from auth.uid() or (x.profil_id is null and coalesce(_gere_personne_famille(x.id), false))) then
    raise exception 'Seule la personne, ou celle qui a créé sa fiche, précise cette information.';
  end if;
  if x.sexe is not null then return; end if;   -- jamais de remplacement en silence
  update personnes set sexe = p_sexe where id = x.id;
end $$;
revoke all on function public.sexes_a_completer() from public, anon;
revoke all on function public.preciser_sexe(uuid, text) from public, anon;
grant execute on function public.sexes_a_completer() to authenticated;
grant execute on function public.preciser_sexe(uuid, text) to authenticated;

-- ---------------------------------------------------------------- 7. Date de naissance d'une fiche qui fait passer les 18 ans (P43-3)
-- Aucune bascule silencieuse : l'écran demande une confirmation explicite ; la base prévient le secrétariat et l'autre parent
-- (s'il a un compte), et garde l'ancienne et la nouvelle valeur dans l'historique de la fiche.
create or replace function public._proches_majorite_avis() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare avant boolean; apres boolean; qui text; prenom text; dest uuid[]; e text;
begin
  if auth.uid() is null or coalesce(current_setting('dk.systeme', true), '') = '1' then return null; end if;
  if new.profil_id is not null or new.decede then return null; end if;   -- un membre : _profils_majorite_garde s'en charge
  if new.date_naissance is not distinct from old.date_naissance and new.annee_naissance is not distinct from old.annee_naissance
     and new.mineur_declare is not distinct from old.mineur_declare then return null; end if;
  avant := old.date_naissance > current_date - interval '18 years'
        or (old.date_naissance is null and old.annee_naissance >= extract(year from current_date)::int - 18)
        or (old.date_naissance is null and old.annee_naissance is null and coalesce(old.mineur_declare, false));
  apres := new.date_naissance > current_date - interval '18 years'
        or (new.date_naissance is null and new.annee_naissance >= extract(year from current_date)::int - 18)
        or (new.date_naissance is null and new.annee_naissance is null and coalesce(new.mineur_declare, false));
  if coalesce(avant, false) = coalesce(apres, false) then return null; end if;
  qui := coalesce(_proches_prenom(auth.uid()), 'Un membre');
  prenom := coalesce(initcap(lower(new.prenom)), 'Un enfant');
  e := case new.sexe when 'F' then 'e' when 'M' then '' else '(e)' end;
  insert into personnes_historique (personne_id, auteur_id, auteur_nom, action, champs)
  values (new.id, auth.uid(), nom_affiche(auth.uid()), 'correction',
          array['naissance : ' || coalesce(to_char(old.date_naissance, 'YYYY'), old.annee_naissance::text, 'inconnue')   -- fix_proche_6c (B3) : l'année seulement
                || ' → ' || coalesce(to_char(new.date_naissance, 'YYYY'), new.annee_naissance::text, 'inconnue')
                || case when coalesce(apres, false) then ' (devient mineur)' else ' (devient majeur)' end]);
  dest := array(select distinct x from (
            select p.id x from profils p where p.fonction_bureau in ('secretaire','secretaire_adjoint')
            union select y.profil_id from liens l join personnes y on y.id = l.de_id
             where l.vers_id = new.id and l.type = 'parent' and y.profil_id is not null) z where x is distinct from auth.uid());
  perform notifier(dest, 'famille.majorite_changee',
    prenom || case when coalesce(apres, false) then ' est maintenant compté' || e || ' comme mineur' || e else ' n’est plus compté' || e || ' comme mineur' || e end,
    qui || ' a corrigé sa date de naissance. Les protections des mineurs ' || case when coalesce(apres, false) then 's’appliquent désormais' else 'ne s’appliquent plus' end
      || '. Si c’est une erreur, écrivez à la maison.',
    -- vérification S5 : une adresse par fiche : deux corrections ne se regroupent jamais en une seule ligne (« Kémo (2) … Awa »)
    '/espace#famille/' || new.id, 'majorite:' || new.id || ':' || coalesce(apres, false)::text, 1::smallint);
  return null;
exception when others then raise log '_proches_majorite_avis : %', sqlerrm; return null;
end $$;
drop trigger if exists zz_proches_majorite_avis on public.personnes;
create trigger zz_proches_majorite_avis after update of date_naissance, annee_naissance, mineur_declare on public.personnes
  for each row execute function public._proches_majorite_avis();
revoke all on function public._proches_majorite_avis() from public, anon, authenticated;

-- ---------------------------------------------------------------- 8. « Mes racines » (décision du président, 30/12)
-- Remplace « Son origine : Joola / Autre » (Joola n'est pas un pays). Facultatif, pour chacun et pour les fiches de proches :
-- pays de naissance, pays d'où vient le père, pays d'où vient la mère (+ village ou région au Sénégal, facultatif).
-- Ce n'est PAS la nationalité administrative : aucune pièce, aucun statut. Visibilité au choix : moi seul / ma famille / les membres
-- (défaut : ma famille). Consentement explicite à la saisie (texte « à valider par Maître Afula »). Statistiques du bureau : agrégées,
-- anonymes, rien sous 5 personnes. Table sans accès direct (RLS sans politique) : tout passe par les fonctions ci-dessous.
create table if not exists public.racines (
  personne_id uuid primary key references public.personnes(id) on delete cascade,
  ne_pays text, pere_pays text, mere_pays text,
  village_id int,
  visibilite text not null default 'famille' check (visibilite in ('moi','famille','membres')),
  consentement_le timestamptz not null default now(),
  maj_par uuid, maj_le timestamptz not null default now(),
  check (coalesce(length(ne_pays), 0) <= 60 and coalesce(length(pere_pays), 0) <= 60 and coalesce(length(mere_pays), 0) <= 60)
);
alter table public.racines enable row level security;
revoke all on public.racines from public, anon, authenticated;

-- L'ancienne réponse « origine » (Joola / Autre) : gardée telle quelle dans une table de sauvegarde (pour le retour), recopiée dans
-- les notes de la fiche (« Ancienne réponse… »), puis effacée de la fiche. Production et bac : 0 fiche concernée le 30/12.
create table if not exists public.racines_origine_migree (personne_id uuid primary key, origine text, origine_precision text,
  origine_consentie_le timestamptz, notes_avant text, le timestamptz not null default now());
alter table public.racines_origine_migree enable row level security;
revoke all on public.racines_origine_migree from public, anon, authenticated;
do $$
declare n int;
begin
  perform set_config('dk.systeme', '1', true);
  insert into racines_origine_migree (personne_id, origine, origine_precision, origine_consentie_le, notes_avant)
    select id, origine, origine_precision, origine_consentie_le, notes from personnes where origine is not null
    on conflict (personne_id) do nothing;
  update personnes set notes = concat_ws(E'\n', nullif(notes, ''),
           'Ancienne réponse « origine » : ' || case when origine = 'joola' then 'joola' else coalesce(nullif(origine_precision, ''), 'autre') end
           || ' (à reporter dans « Mes racines » si la personne le souhaite).'),
         origine = null, origine_precision = null, origine_consentie_le = null
   where origine is not null;
  get diagnostics n = row_count;
  perform set_config('dk.systeme', '', true);
  raise notice 'fromager : % ancienne(s) réponse(s) « origine » reportée(s) en note', n;
end $$;

create or replace function public._racines_liste_pays() returns text[]
language sql immutable set search_path = public, pg_temp as $$ select array['Afghanistan', 'Afrique du Sud', 'Albanie', 'Algérie', 'Allemagne', 'Andorre', 'Angola', 'Antigua-et-Barbuda', 'Arabie saoudite', 'Argentine', 'Arménie', 'Australie', 'Autriche', 'Azerbaïdjan', 'Bahamas', 'Bahreïn', 'Bangladesh', 'Barbade', 'Belgique', 'Belize', 'Bhoutan', 'Birmanie', 'Biélorussie', 'Bolivie', 'Bosnie-Herzégovine', 'Botswana', 'Brunei', 'Brésil', 'Bulgarie', 'Burkina Faso', 'Burundi', 'Bénin', 'Cambodge', 'Cameroun', 'Canada', 'Cap-Vert', 'Centrafrique', 'Chili', 'Chine', 'Chypre', 'Colombie', 'Comores', 'Congo', 'Congo (RD)', 'Corée du Nord', 'Corée du Sud', 'Costa Rica', 'Croatie', 'Cuba', 'Côte d’Ivoire', 'Danemark', 'Djibouti', 'Dominique', 'Espagne', 'Estonie', 'Eswatini', 'Fidji', 'Finlande', 'France', 'Gabon', 'Gambie', 'Ghana', 'Grenade', 'Grèce', 'Guatemala', 'Guinée', 'Guinée équatoriale', 'Guinée-Bissau', 'Guyana', 'Géorgie', 'Haïti', 'Honduras', 'Hongrie', 'Inde', 'Indonésie', 'Irak', 'Iran', 'Irlande', 'Islande', 'Israël', 'Italie', 'Jamaïque', 'Japon', 'Jordanie', 'Kazakhstan', 'Kenya', 'Kirghizistan', 'Kiribati', 'Kosovo', 'Koweït', 'Laos', 'Lesotho', 'Lettonie', 'Liban', 'Liberia', 'Libye', 'Liechtenstein', 'Lituanie', 'Luxembourg', 'Macédoine du Nord', 'Madagascar', 'Malaisie', 'Malawi', 'Maldives', 'Mali', 'Malte', 'Maroc', 'Maurice', 'Mauritanie', 'Mexique', 'Moldavie', 'Monaco', 'Mongolie', 'Monténégro', 'Mozambique', 'Namibie', 'Nicaragua', 'Niger', 'Nigeria', 'Norvège', 'Nouvelle-Zélande', 'Népal', 'Oman', 'Ouganda', 'Ouzbékistan', 'Pakistan', 'Palestine', 'Panama', 'Papouasie-Nouvelle-Guinée', 'Paraguay', 'Pays-Bas', 'Philippines', 'Pologne', 'Portugal', 'Pérou', 'Qatar', 'Roumanie', 'Royaume-Uni', 'Russie', 'Rwanda', 'Saint-Marin', 'Sainte-Lucie', 'Salvador', 'Samoa', 'Serbie', 'Seychelles', 'Sierra Leone', 'Singapour', 'Slovaquie', 'Slovénie', 'Somalie', 'Soudan', 'Soudan du Sud', 'Sri Lanka', 'Suisse', 'Suriname', 'Suède', 'Syrie', 'São Tomé-et-Principe', 'Sénégal', 'Tadjikistan', 'Tanzanie', 'Tchad', 'Tchéquie', 'Thaïlande', 'Timor oriental', 'Togo', 'Tonga', 'Trinité-et-Tobago', 'Tunisie', 'Turkménistan', 'Turquie', 'Ukraine', 'Uruguay', 'Vanuatu', 'Vatican', 'Venezuela', 'Viêt Nam', 'Yémen', 'Zambie', 'Zimbabwe', 'Égypte', 'Émirats arabes unis', 'Équateur', 'Érythrée', 'États-Unis', 'Éthiopie']::text[] $$;
create or replace function public._racines_pays(p text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  p := nullif(btrim(coalesce(p, '')), '');
  if p is null then return null; end if;
  if length(p) > 60 then raise exception 'Le nom du pays doit tenir en 60 caractères.'; end if;
  if lower(p) ~ '(joola|jola|diola|djola|dyola|jóola)' then
    raise exception 'Joola n’est pas un pays : choisissez le pays (Sénégal, Gambie, Guinée-Bissau…). Le village se précise à part.';
  end if;
  -- vérification M2 : liste fermée (la même que l'écran, lib/pays.ts) : jamais de texte libre
  if not (p = any (_racines_liste_pays())) then raise exception 'Choisissez le pays dans la liste.'; end if;
  return p;
end $$;
-- Ma famille : moi, ma fiche, ce que je gère, mon foyer, ou une personne à 3 liens de parenté au plus (comme le fromager)
create or replace function public._meme_famille(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with recursive m as (select ma_personne() id),
  r(id, n) as (select id, 0 from m where id is not null
               union select case when l.de_id = r.id then l.vers_id else l.de_id end, r.n + 1
                 from liens l join r on r.id in (l.de_id, l.vers_id) where r.n < 3)
  -- vérification B2 : jamais gere_personne (vrai pour tout le gouvernement) : la famille, et elle seule
  select p = (select id from m) or coalesce(_gere_personne_famille(p), false) or meme_foyer(p) or exists(select 1 from r where r.id = p);
$$;
create or replace function public._racines_gere(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from personnes x where x.id = p and not x.efface
                  -- la personne elle-même ; pour une fiche sans compte, ceux qui la tiennent (créateur, parent, foyer) : jamais le bureau
                  -- (correction B2, 30/12) : pour un MINEUR sans compte, seulement son parent (naissance, adoption, tutelle) : ni le créateur
                  -- de sa fiche, ni le foyer, ni la parenté ne fixent la visibilité ou l'accord à sa place
                  and (x.profil_id is not distinct from auth.uid()
                       or (x.profil_id is null and not personne_mineure(p) and coalesce(_gere_personne_famille(p), false))
                       or (x.profil_id is null and personne_mineure(p) and exists(
                             select 1 from liens l where l.vers_id = p and l.type = 'parent' and l.de_id = ma_personne()
                                and coalesce(l.qualite, 'naissance') in ('naissance','adoption','tutelle')))));
$$;
create or replace function public.racines_lire(p_personne uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p uuid; r racines; g boolean;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  p := coalesce(p_personne, ma_personne());
  if p is null then return null; end if;
  g := _racines_gere(p);
  select * into r from racines where personne_id = p;
  -- une fiche privée reste privée ; un membre (compte) qui choisit « les membres » est lu de tous les membres
  if not g and niveau_personne(p) = 'masque'
     and not (r.visibilite = 'membres' and not personne_mineure(p) and exists(select 1 from personnes where id = p and profil_id is not null)) then return null; end if;
  if r.personne_id is null then return case when g then jsonb_build_object('vide', true, 'modifiable', true) end; end if;
  -- un mineur : « les membres » vaut « ma famille » (vérification S4)
  if not (g or (r.visibilite in ('famille','membres') and _meme_famille(p)) or (r.visibilite = 'membres' and not personne_mineure(p))) then return null; end if;
  return jsonb_build_object('ne_pays', r.ne_pays, 'pere_pays', r.pere_pays, 'mere_pays', r.mere_pays,
    'village_id', r.village_id, 'village', (select nom from villages where id = r.village_id),
    'visibilite', case when g then r.visibilite end, 'modifiable', g, 'vide', false);
end $$;
create or replace function public.racines_enregistrer(p_personne uuid, p_ne_pays text, p_pere_pays text, p_mere_pays text,
  p_village_id int default null, p_visibilite text default 'famille', p_consentement boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p uuid; a text; b text; c text;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres ayant signé la charte'; end if;
  p := coalesce(p_personne, ma_personne());
  if p is null or not _racines_gere(p) then raise exception 'Seule la personne, ou la famille qui tient sa fiche, renseigne ses racines.'; end if;
  if not coalesce(p_consentement, false) then raise exception 'Cochez la case d’accord : ces informations sont facultatives.'; end if;
  if coalesce(p_visibilite, 'famille') not in ('moi','famille','membres') then raise exception 'Choisissez qui voit ces informations.'; end if;
  if p_visibilite = 'membres' and personne_mineure(p) then raise exception 'Pour un mineur, ces informations restent dans sa famille.'; end if;
  a := _racines_pays(p_ne_pays); b := _racines_pays(p_pere_pays); c := _racines_pays(p_mere_pays);
  if a is null and b is null and c is null and p_village_id is null then delete from racines where personne_id = p; return; end if;
  if p_village_id is not null and not exists(select 1 from villages where id = p_village_id) then raise exception 'Village inconnu.'; end if;
  insert into racines (personne_id, ne_pays, pere_pays, mere_pays, village_id, visibilite, consentement_le, maj_par, maj_le)
  values (p, a, b, c, p_village_id, coalesce(p_visibilite, 'famille'), now(), auth.uid(), now())
  on conflict (personne_id) do update set ne_pays = excluded.ne_pays, pere_pays = excluded.pere_pays, mere_pays = excluded.mere_pays,
    village_id = excluded.village_id, visibilite = excluded.visibilite, consentement_le = now(), maj_par = auth.uid(), maj_le = now();
end $$;
create or replace function public.racines_effacer(p_personne uuid default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  p := coalesce(p_personne, ma_personne());
  if p is null or not _racines_gere(p) then raise exception 'Seule la personne, ou la famille qui tient sa fiche, efface ses racines.'; end if;
  delete from racines where personne_id = p;
end $$;
-- « Les pays de la famille » (bureau) : nombres seulement, jamais de nom, rien sous 5 personnes
create or replace function public.stats_pays_famille() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- vérification S3 : seulement les racines saisies par la personne elle-même (compte, maj_par = son compte) : une fiche inventée
-- ne compte jamais ; nombres arrondis à 5 vers le bas, rien sous 5.
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  return jsonb_build_object(
    'pays', coalesce((select jsonb_agg(jsonb_build_object('pays', pays, 'personnes', (n / 5) * 5) order by n desc, pays) from (
        select pays, count(distinct personne_id) n from (
          select r.personne_id, unnest(array[r.ne_pays, r.pere_pays, r.mere_pays]) pays
            from racines r join personnes x on x.id = r.personne_id and not x.efface and x.profil_id is not null and r.maj_par = x.profil_id) u
         where pays is not null group by pays) s where n >= 5), '[]'::jsonb),
    'familles_plusieurs_pays', (select case when count(*) >= 5 then (count(*) / 5) * 5 end from (
        select fm.foyer_id from foyer_membres fm join racines r on r.personne_id = fm.personne_id
          join personnes x on x.id = r.personne_id and x.profil_id is not null and r.maj_par = x.profil_id
          cross join lateral unnest(array[r.ne_pays, r.pere_pays, r.mere_pays]) u(pays) where u.pays is not null
         group by fm.foyer_id having count(distinct u.pays) >= 2) f),
    'seuil', 5, 'arrondi', 5);
end $$;
revoke all on function public._racines_liste_pays(), public._racines_pays(text), public._meme_famille(uuid), public._racines_gere(uuid) from public, anon, authenticated;
revoke all on function public.racines_lire(uuid), public.racines_enregistrer(uuid,text,text,text,int,text,boolean), public.racines_effacer(uuid), public.stats_pays_famille() from public, anon;
grant execute on function public.racines_lire(uuid), public.racines_enregistrer(uuid,text,text,text,int,text,boolean), public.racines_effacer(uuid), public.stats_pays_famille() to authenticated;

do $$ begin
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('arbre','enfants_du_conjoint','ma_fiche_famille','ajouter_proche','ajouter_parent','ajouter_frere_soeur','_notif_rattachement','_proches_fusion','mes_rattachements','definir_photo')) <> 10 then
    raise exception 'fromager : fonctions manquantes après application.'; end if;
  raise notice 'fromager : 10 fonctions à jour';
end $$;
commit;
