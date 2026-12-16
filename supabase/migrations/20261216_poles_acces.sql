-- Accès par niveau : adhérent · bénévole · membre de pôle · responsable de pôle · bureau · administrateur.
-- Chaque pôle reçoit les informations utiles des fiches, seulement avec l'accord de la famille.
-- Responsable et adjoint : noms ; autres membres du pôle : chiffres seulement.

alter table profils add column if not exists consentement_poles_le timestamptz;

-- Une personne de l'arbre est partageable si son propre compte, ou le membre qui l'a saisie, a donné l'accord
create or replace function _personne_partageable(x personnes) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select not x.efface and not x.decede and exists(
    select 1 from profils p where p.consentement_poles_le is not null and p.statut is distinct from 'suspendue'
       and p.id = coalesce(x.profil_id, x.cree_par))
$$;

create or replace function _age(d date, a int) returns int
language sql immutable set search_path = pg_temp as $$
  select case when d is not null then extract(year from age(current_date, d))::int
              when a is not null then extract(year from current_date)::int - a end
$$;

-- Mes accès : ce que la personne connectée peut ouvrir
create or replace function mes_acces() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'role', p.role, 'gouvernement', p.role in ('gouvernement','admin'), 'admin', p.role = 'admin',
    'benevole', coalesce(p.benevole, false), 'intervenant', coalesce(p.intervenant, false),
    'consentement_poles', p.consentement_poles_le is not null,
    'poles', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'nom', o.nom, 'fonction', m.fonction,
                         'dirige', m.fonction in ('responsable','adjoint')) order by o.ordre)
                        from pole_membres m join poles o on o.id = m.pole_id where m.profil_id = p.id), '[]'::jsonb))
  from profils p where p.id = auth.uid()
$$;

-- Tableau d'un pôle
create or replace function vue_pole(p_pole text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare noms boolean; res jsonb; lst jsonb := '[]'::jsonb; chiffres jsonb := '{}'::jsonb; dem jsonb;
begin
  if not exists(select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  if not (est_du_pole(p_pole) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  noms := dirige_le_pole(p_pole) or est_gouvernement();

  select jsonb_build_object(
      'nouvelles', count(*) filter (where statut = 'nouvelle'),
      'en_cours', count(*) filter (where statut in ('prise_en_charge','en_cours')),
      'urgentes', count(*) filter (where urgente and statut not in ('resolue','close')),
      'total', count(*))
    into dem from demandes where pole_id = p_pole;

  -- Fiches de l'arbre partagées (personnes) + contact du membre référent du foyer
  drop table if exists _fiches;
  create temp table _fiches on commit drop as
    select x.id, x.prenom, coalesce(x.nom_usage, x.nom) as nom, x.nom as nom_naissance,
           _age(x.date_naissance, x.annee_naissance) as age, x.activite, x.metier, x.logement,
           x.classe, x.etablissement, x.besoins_codes, coalesce(x.ville, r.ville) as ville, x.pays_residence,
           v.nom as village, r.id as referent_id,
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
    if noms then select coalesce(jsonb_agg(jsonb_build_object('prenom', prenom, 'nom', nom, 'age', age, 'classe', classe,
                    'etablissement', etablissement, 'besoins', besoins_codes, 'ville', ville,
                    'referent', referent, 'referent_tel', referent_tel) order by cardinality(besoins_codes) desc, age), '[]')
                 into lst from _fiches
                where age < 26 and (cardinality(besoins_codes) > 0 or classe is not null or activite in ('scolarise','etudiant'));
    end if;

  elsif p_pole = 'solidarite' then
    select jsonb_build_object(
        'aines_65', count(*) filter (where age >= 65),
        'retraites', count(*) filter (where activite = 'retraite'),
        'au_pays', count(*) filter (where age >= 65 and pays_residence is not null and pays_residence <> 'France'))
      into chiffres from _fiches;
    if noms then select coalesce(jsonb_agg(jsonb_build_object('prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'ville', ville, 'pays', pays_residence, 'referent', referent, 'referent_tel', referent_tel) order by age desc), '[]')
                 into lst from _fiches where age >= 65 or activite = 'retraite';
    end if;

  elsif p_pole = 'juridique' then
    select jsonb_build_object(
        'retraites', count(*) filter (where activite = 'retraite'),
        'proprietaires', count(*) filter (where logement = 'proprietaire'),
        'locataires', count(*) filter (where logement = 'locataire'),
        'heberges', count(*) filter (where logement = 'heberge'))
      into chiffres from _fiches;
    if noms then select coalesce(jsonb_agg(jsonb_build_object('prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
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
    if noms then select coalesce(jsonb_agg(jsonb_build_object('prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'metier', metier, 'besoins', besoins_codes, 'ville', ville, 'referent', referent, 'referent_tel', referent_tel)), '[]')
                 into lst from _fiches where activite = 'recherche_emploi' or 'stage_alternance' = any(besoins_codes);
    end if;

  elsif p_pole in ('culture','village') then
    chiffres := jsonb_build_object(
      'villages', (select coalesce(jsonb_object_agg(village, n), '{}') from (
          select village, count(*) n from _fiches where village is not null group by village order by 2 desc limit 40) z),
      'villages_a_valider', (select count(*) from villages where not valide),
      'langues', (select coalesce(jsonb_object_agg(c, n), '{}') from (
          select c, count(*) n from profils p, unnest(p.langues_codes) c where p.consentement_poles_le is not null group by c) z),
      'defunts_registre', (select count(*) from personnes where decede and visibilite <> 'foyer'));

  else  -- communication, finances : chiffres d'ensemble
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
end $$;

revoke all on function _personne_partageable(personnes), mes_acces(), vue_pole(text) from public, anon;
grant execute on function mes_acces(), vue_pole(text) to authenticated;
