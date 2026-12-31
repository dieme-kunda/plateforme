-- =====================================================================================================================
--  moteur_m1a.sql — Lot M1a du moteur des demandes : « A3 réduit » (MOTEUR-DEMANDES-CONCEPTION v2, § 6.2 ; REGLE-UNIQUE-ACCES S2, S3).
--  L'ancien référent (sorti de l'équipe du pôle) et la jeune relève ne lisent plus aucune demande :
--    - niveau_demande : le référent n'a le niveau « complet » que s'il est EN POSTE (_referent_en_poste), santé comprise ;
--    - peut_voir_demande : l'équipe du pôle hors jeune relève (est_equipe_pole + compte actif) au lieu de est_du_pole ;
--    - vue_pole : la jeune relève ne compte aucune demande (le reste de la vue est inchangé).
--  Les appelants (chronologie_demande, chiffres_demande, demande_par_numero, fiche_demande, liste_demandes…) suivent sans
--  être réécrits : ils passent tous par niveau_demande. espace_demande passe par _est_famille_demande (déjà fermé).
--  CE LOT NE SE DÉFAIT PAS (il fermerait de nouveau S2 et S3) : son retour arrière est écrit mais ne doit pas être joué.
--  Une transaction ; garde md5 sur l'état de départ (production + étape 4 + 6c + paquet 5) ; rejouable (« déjà appliqué »).
-- =====================================================================================================================

-- Empreinte courte d'une fonction (tous ses surcharges, concaténées dans l'ordre des signatures)
create or replace function pg_temp.emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;

-- Garde : état de départ exact, ou déjà appliqué ; tout autre état arrête sans rien toucher.
do $garde$ begin if (pg_temp.emp('niveau_demande') = '31b1cef9' and pg_temp.emp('peut_voir_demande') = '3bc03a61'
        and pg_temp.emp('vue_pole') = 'b2701656') then raise exception 'moteur_m1a : déjà appliqué, arrêt (mise en ligne attendue sur état neuf)'; end if; end $garde$;
do $$
declare e text := ''; f record;
begin
  for f in select * from (values
      ('niveau_demande', 'd8b83757', '31b1cef9'), ('peut_voir_demande', '9302f561', '3bc03a61'), ('vue_pole', '037953b2', 'b2701656'),
      ('_referent_en_poste', '72e71eaa,53d0d8b0', '72e71eaa,53d0d8b0'), ('chronologie_demande', '20c39ac5', '20c39ac5'),
      ('chiffres_demande', '4e64f2b6', '4e64f2b6'), ('demande_par_numero', '4afecf6c', '4afecf6c'), ('espace_demande', 'b59616fa', 'b59616fa'),
      ('est_equipe_pole', '9a175ded', '9a175ded'), ('dirige_le_pole', '53266605', '53266605'), ('est_gouvernement', 'a3b816a1', 'a3b816a1'))
    as t(nom, depart, cible) loop
    if pg_temp.emp(f.nom) not in (f.depart, f.cible) then e := e || format(' %s=%s (attendu %s)', f.nom, pg_temp.emp(f.nom), f.depart); end if;
  end loop;
  if e <> '' then raise exception 'moteur_m1a : état inattendu, rien n''est appliqué :%', e; end if;
end $$;
CREATE OR REPLACE FUNCTION public.niveau_demande(p_demande uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x demandes;
begin
  if auth.uid() is null then return 'aucun'; end if;
  select * into x from demandes where id = p_demande;
  if x.id is null then return 'aucun'; end if;
  if x.auteur_id = auth.uid() then return 'famille'; end if;
  if coalesce(x.sante, false) then
    -- B2 (V5) : une demande santé n'existe que pour la Solidarité habilitée (référent, direction du pôle).
    -- Plus de niveau 'confidentiel' pour le gouvernement ni la présidence : ni ligne, ni compteur, ni numéro.
    -- (moteur M1a, S2) un ancien référent sorti du pôle n'est plus « en poste » : il ne lit plus rien
    if _referent_en_poste(x.referent_id, x.pole_id, true) or dirige_le_pole(x.pole_id) then return 'complet'; end if;
    return 'aucun';
  end if;
  if _referent_en_poste(x.referent_id, x.pole_id, x.sante)   -- (moteur M1a, S2) référent encore dans l'équipe du pôle (ou présidence qui a pris)
     or exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve') then
    return 'complet';
  end if;
  if est_gouvernement() or est_direction_bureau() then return 'supervision'; end if;
  if est_secretariat() then return 'resume'; end if;            -- la jeune relève ne voit pas les dossiers
  if x.pour_personne_id is not null and est_referent_de(x.pour_personne_id) then return 'famille'; end if;
  return 'aucun';
end $function$;

CREATE OR REPLACE FUNCTION public.peut_voir_demande(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(select 1 from demandes x where x.id = d and (
      x.auteur_id = auth.uid()
   or (x.sante and (_referent_en_poste(x.referent_id, x.pole_id, true) or dirige_le_pole(x.pole_id)))
   -- (moteur M1a, S2 et S3) équipe du pôle HORS jeune relève, compte actif ; référent en poste ; gouvernement (supervision)
   or (not x.sante and ((est_equipe_pole(x.pole_id) and _profil_actif(auth.uid()))
                        or _referent_en_poste(x.referent_id, x.pole_id, false) or est_gouvernement()))));
$function$;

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
     and (not coalesce(demandes.sante, false) or dirige_le_pole(demandes.pole_id) or demandes.referent_id = auth.uid())
     and (est_gouvernement() or est_equipe_pole(p_pole));   -- (moteur M1a, S3) la jeune relève ne compte aucune demande   -- B2 (V5) : santé comptée pour la Solidarité habilitée seulement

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
end $function$;

do $$ begin
  if pg_temp.emp('niveau_demande') <> '31b1cef9' or pg_temp.emp('peut_voir_demande') <> '3bc03a61' or pg_temp.emp('vue_pole') <> 'b2701656' then
    raise exception 'moteur_m1a : empreintes finales inattendues (%, %, %)', pg_temp.emp('niveau_demande'), pg_temp.emp('peut_voir_demande'), pg_temp.emp('vue_pole');
  end if;
  raise notice 'moteur_m1a : appliqué (niveau_demande 31b1cef9, peut_voir_demande 3bc03a61, vue_pole b2701656).';
end $$;
